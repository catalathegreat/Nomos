// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v39 Asama 2, gizlilik ve gorunum (9, kabul 11):
// viewOfGov sirasi redactGov -> etkiler -> econView -> model silinir; oteki izleyiciye model, Neden? dokumu ve defter gitmez; gizli
// ekonomide kalemler ve borc gostergeleri gitmez; gizli bolumdeki surucunun bagi noData olur; delegasyon why, money, calc ve last alir.
// server/realtime.js: kur ya da oyun tarihi degisince o parayi kullanan bagli kartlarin delege kopyasi gider, kullanmayanlar gitmez
// (geri al dahil). Butun kurlar ve tutarlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { filterStateFor, viewOfGov, govLinkContext } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';
import { econView, whySum, whyValue } from '../../shared/econ-link.js';
import { redactGov } from '../../shared/gov.js';
import { applyEffects } from '../../shared/effects.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'sekmeAnahtari_v39giz01';
const D = '2026-03-01';
const pt = (lng = 30, lat = 39) => ({ type: 'Point', coordinates: [lng, lat] });
const has = (v, key) => JSON.stringify(v).includes(`"${key}"`);

function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Gizlilik', admin });
  const d1 = makeProfile({ username: 'turkiye', displayName: 'Türkiye Heyeti', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const d2 = makeProfile({ username: 'yunanistan', displayName: 'Yunanistan Heyeti', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const obs = makeProfile({ username: 'basin', displayName: 'Basın', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d1, d2, obs);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { ctx = {} } = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = () => act('history:undo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  act('session:update', { patch: { settings: { gameDate: D } } });
  const layer = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const facility = (economy) => act('item:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(), title: 'Tesis', economy } }).data.item;
  const full = (by) => filterStateFor(buildFullState(s), by);
  const patches = (fn, who = [d1, d2]) => {
    const before = captureState(s);
    const res = fn();
    return computeViewerPatches(s, before, res, who.map((p) => [p, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]));
  };
  // Turkiye: TRY, kur 40 (kalibrasyon), 100.000 USD borc, model acik, delegasyon d1
  act('gov:update', { id: 'TUR', patch: {
    delegation: { profiles: [d1.id] }, currency: 'TRY',
    econ: { budget: 1e7, inflation: 20, interestRate: 45, gdp: 1.2e12, gdpGrowth: 3, laborForce: 3e7, unemployed: 3e6, debt: 4e11 },
    welfare: { stability: 'moderate' }, health: { infantMortality: 1, sanitation: 'moderate', cleanWater: 'high', malnutrition: 'low' },
    baseIncome: 5e6, baseExpense: 4e6,
  } });
  act('fx:update', { rates: { TRY: 40 } });
  act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 100000, rate: 6 } });
  act('gov:model', { id: 'TUR', action: 'on' });
  return { s, admin, d1, d2, obs, act, undo, facility, full, patches };
}

// SPEC-v40 E-04 ile bilincli guncellendi: ekonomisi ve defteri acik ulkede yalniz borc ve faiz toplamlari gider (dokum ve aylik net yok)
test('kabul 11: oteki izleyiciye model, why, money, last ve defter gitmez, calc yalniz borc toplamlari; etkin deger (kur soku payi dahil) gider', () => {
  const c = scene();
  c.act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  const admin = c.full(c.admin).govs.TUR;
  assert.equal(admin.model.v, 1, 'Kriz Masasi ham karti alir');
  assert.equal(admin.econ.inflation, 20, 'ham kart: taban');
  for (const who of [c.d2, c.obs, PUBLIC_VIEWER]) {
    const v = c.full(who).govs.TUR;
    for (const k of ['model', 'why', 'money', 'last', 'ledger', 'eff', 'anc']) assert.equal(has(v, k), false, `${who.username || 'sunum'}: ${k}`);
    assert.deepEqual(Object.keys(v.calc).sort(), ['debtRatio', 'dueThisYear', 'foreignShare', 'interestMonthly', 'totalDebt']);
    assert.equal(v.econ.inflation, 26, 'etkin deger: B3 +6 puan');
    assert.ok(Math.abs(v.econ.gdpGrowth - (3 - 0.3)) < 1e-9, 'B10: enflasyon 10u asti');
    assert.equal(v.econ.employed, undefined, 'turetilmis alan kopyaya yazilmaz (istemci turetir)');
    assert.deepEqual(v.loans.map((l) => l.amount), [100000], 'ekonomi gizli degil: kalemler gider');
  }
});

test('delegasyon why (satir toplami = deger), money, calc alir; model gitmez; tarih ilerleyince last', () => {
  const c = scene();
  c.act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  const v = c.full(c.d1).govs.TUR;
  assert.equal(has(v, 'model'), false);
  assert.equal(has(v, 'anc'), false, 'capalar gitmez');
  assert.equal(v.econ.inflation, 26);
  const row = v.why['econ.inflation'];
  assert.equal(row.base, 20);
  assert.deepEqual(row.links.map((l) => l.id), ['B3', 'B8', 'B48']);
  for (const [k, r] of Object.entries(v.why)) assert.ok(Math.abs(whySum(r) - whyValue(r)) < 1e-6, `${k}: satir toplami ekrandaki deger`);
  assert.equal(v.money.parts.fxi, 25000, 'dis faiz kurla');
  assert.equal(v.calc.totalDebt, 4e11 + 5e6);
  assert.equal(v.last, undefined, 'tarih ilerlemeden ozet yok');
  c.act('session:update', { patch: { settings: { gameDate: '2026-04-01' } } });
  const v2 = c.full(c.d1).govs.TUR;
  assert.equal(v2.last.date, '2026-04-01');
  assert.equal(has(c.full(c.d2).govs.TUR, 'last'), false, 'oteki izleyiciye ozet gitmez');
  assert.ok(Array.isArray(v2.ledger), 'delegasyon kendi defterini okur');
});

test('gizli ekonomi: kalemler, taban gelir/gider ve ondan turetilen toplamlar gitmez; gizli surucunun bagi noData', () => {
  const c = scene();
  // istikrar yukselir: B11 buyumeye +0,5 (Kriz Masasi ve delegasyon)
  c.act('gov:update', { id: 'TUR', patch: { welfare: { stability: 'high' } } });
  const ctx = { fx: c.s.settings.fx, gameDate: D, state: c.s };
  const adminView = econView(c.s.govs.TUR, ctx);
  assert.ok(Math.abs(adminView.card.econ.gdpGrowth - 3.5) < 1e-9);
  assert.ok(Math.abs(c.full(c.d1).govs.TUR.econ.gdpGrowth - 3.5) < 1e-9);
  // refah gizli: oteki izleyicide surucu yok, B11 payi yok (gizli bolumun izi bag payindan okunmaz)
  c.act('gov:update', { id: 'TUR', patch: { secret: ['welfare'] } });
  const other = c.full(c.d2).govs.TUR;
  assert.equal(other.welfare, undefined);
  assert.equal(other.econ.gdpGrowth, 3, 'B11 noData');
  assert.ok(Math.abs(c.full(c.d1).govs.TUR.econ.gdpGrowth - 3.5) < 1e-9, 'delegasyon gizli bolumu okur');
  // ekonomi gizli: kalemler, taban gelir/gider gitmez; saglik bolumunun bag payi (B17) ekonomiyle ya da onsuz ayni
  const healthOpen = c.full(c.d2).govs.TUR.health;
  c.act('gov:update', { id: 'TUR', patch: { secret: ['welfare', 'econ'] } });
  const hidden = c.full(c.d2).govs.TUR;
  for (const k of ['econ', 'loans', 'baseIncome', 'baseExpense', 'ledger', 'calc', 'money']) assert.equal(has(hidden, k), false, k);
  assert.deepEqual(hidden.health, healthOpen, 'gizli ekonomiyle ve onsuz ayni bag paylari');
  assert.equal(has(c.full(c.d1).govs.TUR, 'loans'), true, 'delegasyon kalemleri okur');
});

test('bagli olmayan kart bugunku yoldan: etkin deger, delegasyonda eff; why yok, turetilmis alan yazilmaz', () => {
  const c = scene();
  c.act('gov:update', { id: 'BWA', patch: { delegation: { profiles: [c.d2.id] }, currency: 'Pula', welfare: { stability: 'moderate' }, econ: { laborForce: 10, unemployed: 2 } } });
  c.facility({ kind: 'institution', owner: 'BWA', effects: [{ section: 'welfare', key: 'stability', amount: 1 }] });
  const card = c.s.govs.BWA;
  const del = c.full(c.d2).govs.BWA;
  const oth = c.full(c.d1).govs.BWA;
  assert.equal(oth.welfare.stability, 'high');
  assert.equal(has(oth, 'why'), false);
  assert.equal(oth.econ.employed, undefined);
  assert.ok(del.eff, 'delegasyon eff dokumunu alir (v36)');
  assert.equal(has(del, 'why'), false);
  const expect = applyEffects(redactGov(card, {}), [{ section: 'welfare', key: 'stability', amount: 1, item: 'x' }]).card;
  assert.equal(oth.welfare.stability, expect.welfare.stability);
});

test('realtime: kur soku o parayi kullanan bagli kartlarin delege kopyasini gonderir; kullanmayanlar gitmez; geri al da gonderir', () => {
  const c = scene();
  // ZAR'li bagli kart (TRY kullanmaz) ve TRY'li bagli olmayan kart
  c.act('gov:update', { id: 'ZAF', patch: { delegation: { profiles: [c.d2.id] }, currency: 'ZAR', econ: { inflation: 5, gdp: 1e9 } } });
  c.act('gov:model', { id: 'ZAF', action: 'on' });
  c.act('gov:update', { id: 'CYP', patch: { currency: 'TRY', econ: { inflation: 5 } } });
  const ps = c.patches(() => c.act('fx:update', { shock: { code: 'TRY', pct: -20 } }));
  for (const p of ps) {
    const ids = (p && p.govs && p.govs.upsert ? p.govs.upsert : []).map((g) => g.id);
    assert.deepEqual(ids, ['TUR'], 'yalniz TRY kullanan bagli kart');
  }
  assert.equal(ps[0].govs.upsert[0].econ.inflation, 26, 'yeni etkin deger');
  // geri al: changed.govs bos, kur farkindan yine gider
  const back = c.patches(() => c.undo());
  for (const p of back) assert.deepEqual(p.govs.upsert.map((g) => g.id), ['TUR']);
  assert.equal(back[1].govs.upsert[0].econ.inflation, 20);
  // kalem parasi: EUR kalemi olan karta EUR kuru degisince delegasyonuna ve (SPEC-v40 E-04: acik ekonominin borc toplamlari) oteki
  // izleyiciye gider; ikisi ayni toplami okur
  c.act('gov:loan', { id: 'ZAF', action: 'record', loan: { cur: 'EUR', amount: 10 } });
  const eur = c.patches(() => c.act('fx:update', { rates: { EUR: 0.5 } }));
  assert.equal(eur[0].govs.upsert[0].calc.totalDebt, (10 * 16.393) / 0.5, 'oteki izleyici ayni borc toplamini okur');
  assert.deepEqual(eur[1].govs.upsert.map((g) => g.id), ['ZAF'], 'delegasyon: borc yuku degisti');
  assert.equal(eur[1].govs.upsert[0].calc.totalDebt, (10 * 16.393) / 0.5);
  // hicbir bagli kartin kullanmadigi para: yama yok
  const none = c.patches(() => c.act('fx:update', { rates: { JPY: 150 } }));
  for (const p of none) assert.equal(p && p.govs, undefined);
});

test('realtime ve tam durum ayni gorunumu verir; gorunum onbellegi profiller arasinda paylasilir', () => {
  const c = scene();
  const ps = c.patches(() => c.act('fx:update', { shock: { code: 'TRY', pct: -10 } }));
  assert.deepEqual(ps[0].govs.upsert[0], c.full(c.d1).govs.TUR, 'delegasyon');
  assert.deepEqual(ps[1].govs.upsert[0], c.full(c.d2).govs.TUR, 'oteki izleyici');
  const ctx = { ...govLinkContext(c.s.settings, c.s.items), canSeeItem: () => true, effectsOf: () => null };
  const a = viewOfGov(c.d2, c.s.govs.TUR, ctx);
  const b = viewOfGov(c.obs, c.s.govs.TUR, ctx);
  assert.deepEqual(a, b);
  assert.notEqual(a, b, 'her izleyici kendi kopyasini alir');
  assert.equal(ctx.linkCache.size, 1, 'kart bir kez hesaplanir');
});
