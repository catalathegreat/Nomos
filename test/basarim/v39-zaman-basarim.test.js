// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v39 kabul 16 (basarim, saf islev duzeyinde): 600 kart
// (her biri bagli ekonomi acik, 20 borc kalemi) icin 3660 gunluk tek ilerletme 1 sn altinda. test/v39-zaman.test.js'ten tasindi
// (v39 Asama 1 incelemesi): paralel takimin yuku duvar saatini sisirir (v34 dersi); bu dosya npm test'in ikinci, seri asamasinda
// kosar (test/basarim/olcum.js). Karar duvar saatiyle; CPU ve doluluk yalniz hata metninde. Butun rakamlar komitenin kurgusudur.
// SPEC-v39 Asama 2 (ana oturum karari K-D): SPEC senaryosu 1 sn altinda kalir; en kotu durum (her kartin parasinda sonen kur soku)
// icin tavan 2 sn. Ayrica sunucu yolu (oyun tarihi ilerletme: settlePlan -> settleCard, normalize, damga, yazim) ayni iki tavanla ve
// kur degisikliginde 600 bagli kartin delege gorunumlerinin yeniden uretimi 100 ms altinda (kabul 16 ikinci cumle).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settleCard } from '../../shared/econ-time.js';
import { modelAnchors } from '../../shared/econ-link.js';
import { normalizeFx, applyShock } from '../../shared/fx.js';
import { normalizeGov } from '../../shared/gov.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { captureState, computeViewerPatches } from '../../server/realtime.js';
import { cpuAnlik, doluluk, isParcacigiMs, bekle, PENCERE_BEKLEME_MS } from './olcum.js';

const D = '2026-03-01';
const FX = normalizeFx({ rates: { TRY: { perUsd: 40 }, EUR: { perUsd: 0.8 } } });
const open = (card, ctx) => ({ ...card, model: modelAnchors(card, ctx) });
const addDays = (d, n) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

// test/v39-zaman.test.js richCard ile ayni kart
const richCard = () => ({
  id: 'TUR',
  currency: 'TRY',
  econ: {
    gdp: 1.2e12, gdpGrowth: 3, inflation: 20, interestRate: 45, population: 85e6, avgWage: 30000, budget: 5e11, exports: 2.5e11,
    imports: 3e11, tariff: 10, debt: 4e11, laborForce: 35e6, employed: 30e6, subsistence: 1.5e6, unemployed: 3.5e6, popGrowth: 1.5,
  },
  welfare: { socialServices: 'moderate', education: 'moderate', corruption: 'moderate', stability: 'moderate' },
  health: { infantMortality: 1, sanitation: 'moderate', cleanWater: 'high', malnutrition: 'low', epidemicRisk: 'low' },
  baseIncome: 3.2e10,
  baseExpense: 1.9e10,
  settledThrough: D,
});

// SPEC 14.16 sozlesmesi 1 sn. En kotu durum (butun kartlarin parasinda sonen bir kur soku: gorunum her ay yeniden hesaplanir):
// karar K-D ile tavan 2 sn (olculen deger raporda). Kur degisikliginde gorunum yeniden uretimi 100 ms.
export const KABUL16_MS = 1000;
export const EN_KOTU_MS = 2000;
export const GORUNUM_MS = 100;

// Olcumu en cok bes pencerede yineler (sinir altinda kalan ilk olcum yeter), en kucugu doner. fn her denemede yeni girdi kurar
// (prep) ve yalniz isi olcer (run).
async function olc(label, max, prep, run) {
  let best = null;
  const denemeler = [];
  for (let i = 0; i <= PENCERE_BEKLEME_MS.length && !(best && best.ms < max); i++) {
    if (i) await bekle(PENCERE_BEKLEME_MS[i - 1]);
    const input = prep();
    const c0 = cpuAnlik();
    const k0 = isParcacigiMs();
    const t0 = performance.now();
    run(input);
    const ms = performance.now() - t0;
    const d = { ms: Math.round(ms), cpu: Math.round(isParcacigiMs() - k0), dolu: Math.round(doluluk(c0, cpuAnlik()) * 100) };
    denemeler.push(d);
    if (!best || d.ms < best.ms) best = d;
  }
  console.log(`# olcum (${label}): ${best.ms} ms`);
  assert.ok(best.ms < max, `${label}: ${best.ms} ms >= ${max} ms (denemeler: ${denemeler.map((x) => `${x.ms} ms, CPU ${x.cpu} ms, doluluk %${x.dolu}`).join('; ')})`);
}

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const keyOf = (i) => String.fromCharCode(65 + (Math.floor(i / 676) % 26), 65 + (Math.floor(i / 26) % 26), 65 + (i % 26));
// 600 bagli kartli oturum (kart basina 20 kalem); ilk kartin delegasyonu d1
function bigSession(fx) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Olcum', admin });
  const d1 = makeProfile({ username: 'heyet1', displayName: 'Heyet 1', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const d2 = makeProfile({ username: 'heyet2', displayName: 'Heyet 2', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(d1, d2);
  applyOp(s, admin, { kind: 'session:update', patch: { settings: { gameDate: D } } });
  s.settings = { ...s.settings, fx };
  const govs = {};
  for (let i = 0; i < 600; i++) {
    const c = richCard();
    c.id = keyOf(i);
    if (!i) c.delegation = { profiles: [d1.id], groups: [] };
    c.loans = loansOf();
    govs[c.id] = normalizeGov(open(c, { fx, gameDate: D }), c.id);
  }
  s.govs = govs;
  return { s, admin, d1, d2 };
}
const loansOf = () => Array.from({ length: 20 }, (_, j) => ({ k: `k${String(j).padStart(3, '0')}`, cur: j % 2 ? 'USD' : 'EUR', amount: 1e5 * (j + 1),
  rate: 1 + (j % 7), ...(j % 4 === 0 ? { due: addDays(D, 200 * (j + 1)) } : {}) }));

test('kabul 16: 600 kart, model acik, 20 kalem, 3660 gun tek ilerletme 1 sn altinda (saf islev); en kotu durum tavanin altinda', async () => {
  const cards = [];
  for (let i = 0; i < 600; i++) {
    const c = richCard();
    c.id = `K${String(i).padStart(2, '0')}`;
    c.loans = loansOf();
    cards.push(open(c, { fx: FX, gameDate: D }));
  }
  const to = addDays(D, 3660);
  for (const [label, fx, max] of [['SPEC 14.16', FX, KABUL16_MS], ['sonen kur soku, en kotu durum', applyShock(FX, 'TRY', -30, D), EN_KOTU_MS]]) {
    // Seri asamada da disaridan yuk olabilir: siniri asan olcum artan aralikla en cok bes kez yeniden yapilir, en kucugu alinir
    let best = null;
    const denemeler = [];
    for (let i = 0; i <= PENCERE_BEKLEME_MS.length && !(best && best.ms < max); i++) {
      if (i) await bekle(PENCERE_BEKLEME_MS[i - 1]);
      const c0 = cpuAnlik();
      const k0 = isParcacigiMs();
      const t0 = performance.now();
      let n = 0;
      for (const c of cards) { const r = settleCard(c, { to, fx, facilityNets: [1e6, -2e5], contribs: null }); if (r && r.card) n++; }
      const ms = performance.now() - t0;
      assert.equal(n, 600);
      const d = { ms: Math.round(ms), cpu: Math.round(isParcacigiMs() - k0), dolu: Math.round(doluluk(c0, cpuAnlik()) * 100) };
      denemeler.push(d);
      if (!best || d.ms < best.ms) best = d;
    }
    console.log(`# olcum (${label}): 600 kart x 3660 gun ${best.ms} ms`);
    assert.ok(best.ms < max, `${label}: ${best.ms} ms >= ${max} ms (denemeler: ${denemeler.map((x) => `${x.ms} ms, CPU ${x.cpu} ms, doluluk %${x.dolu}`).join('; ')})`);
  }
});

test('kabul 16 sunucu yolu: oyun tarihi 3660 gun ilerler, 600 bagli kart ayni islemde islenir; SPEC 1 sn, en kotu durum 2 sn', async () => {
  const to = addDays(D, 3660);
  for (const [label, fx, max] of [['sunucu, SPEC 14.16', FX, KABUL16_MS], ['sunucu, sonen kur soku', applyShock(FX, 'TRY', -30, D), EN_KOTU_MS]]) {
    await olc(label, max, () => bigSession(fx), ({ s, admin }) => {
      const r = applyOp(s, admin, { kind: 'session:update', patch: { settings: { gameDate: to } } });
      assert.equal(r.data.settle.settled.length, 600);
    });
  }
});

test('kabul 16: kur degisikliginde 600 bagli kartin delege gorunumleri 100 ms altinda yeniden uretilir', async () => {
  const view = { rev: 0, palette: null, layers: null, commands: null, listOrder: null };
  await olc('kur soku, gorunum yeniden uretimi', GORUNUM_MS, () => bigSession(FX), ({ s, admin, d1, d2 }) => {
    const before = captureState(s);
    const res = applyOp(s, admin, { kind: 'fx:update', shock: { code: 'TRY', pct: -20 } });
    const ps = computeViewerPatches(s, before, res, [[d1, view], [d2, view]]);
    assert.equal(ps[1].govs.upsert.length, 600);
  });
});
