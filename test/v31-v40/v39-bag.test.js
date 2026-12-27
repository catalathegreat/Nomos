// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v39 4.1-4.5, 4.8, 5, 6.1: bagli ekonominin anlik
// katmani (shared/econ-link.js econView). Butun rakamlar komitenin kurgusudur; hicbir gercek ulkenin verisi ya da tahmini degildir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  econView, modelAnchors, rebaseCard, deriveFields, flowParts, whySum, whyValue, linkPhrase, linksFrom, linksTo, bandsOf, cashBand,
  LINKS, LINK_BY_ID, LINK_ORDER, TARGET_CAPS, RULES, BANDS, PINNABLE, WHY_TEXT, BAND_NAMES,
} from '../../shared/econ-link.js';
import { normalizeFx, applyShock } from '../../shared/fx.js';
import { ownerMonthly } from '../../shared/economy.js';

const deepFreeze = (o) => {
  if (o && typeof o === 'object') { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
};
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
const D = '2026-03-01';
const FX = deepFreeze(normalizeFx({ rates: { TRY: { perUsd: 40 }, EUR: { perUsd: 0.8 } } }));

const baseCard = () => ({
  id: 'TUR',
  currency: 'TRY',
  econ: {
    gdp: 1.2e12, gdpGrowth: 3, inflation: 20, interestRate: 45, population: 85e6, avgWage: 30000, budget: 5e10, exports: 2.5e11,
    imports: 3e11, tariff: 10, debtLimit: 6e11, debt: 4e11, laborForce: 35e6, employmentRate: 80, employed: 30e6, subsistence: 1.5e6,
    unemployed: 3.5e6,
  },
  welfare: { socialServices: 'moderate', education: 'moderate', corruption: 'moderate', stability: 'moderate' },
  health: { infantMortality: 1, sanitation: 'moderate', cleanWater: 'high', malnutrition: 'low', epidemicRisk: 'low' },
  baseIncome: 2e10,
  baseExpense: 1.9e10,
});
const open = (card, ctx) => ({ ...card, model: modelAnchors(card, ctx) });
const linkV = (v, k, id) => {
  const r = v.why[k];
  const l = r && r.links.find((x) => x.id === id);
  return l ? l.v : undefined;
};
const FIELD_KEYS = (c) => ['econ', 'welfare', 'health', 'people'].flatMap((s) => Object.keys(c[s] || {}).map((k) => `${s}.${k}`));
const fieldOf = (c, k) => { const [s, key] = k.split('.'); return c[s] ? c[s][key] : undefined; };

// ---------------------------------------------------------------- tablo ve metin

// Asama 4 (butun alanlar bagli) ile bilincli guncellendi: 17 bag -> 40, 5 derece kurali -> 15. SPEC-v40 bolum 2: 40 -> 50 (B50 yalniz
// tarih ilerleyince, ay basinda kuru kaydirir; anlik sirada yazmaz). SPEC-v41: 50 -> 71 (savas, ordu, politika, ulkeler arasi baglar).
// SPEC-v42: 71 -> 80 (hazir olaylar ve darbe girisimi). SPEC-v43: 80 -> 81 (acilistaki acik yeni borcla)
// SPEC-v46: 81 -> 91 (yikim, odeyememe, borc orani, destek, dunya talebi, enerji, imalat, multeci, tesis, deflasyon); kur reel faizi ve istikrari da okur (B50)
// SPEC-v49: 91 -> 92 (GSYIH'si girilmemis ulkede dis ticaretin olcegi)
test('LINKS: B1-B92 tek tabloda, sira dongusuz (sonraki bag oncekinin surucusunu yazmaz)', () => {
  assert.deepEqual(LINKS.map((l) => l.id), Array.from({ length: 92 }, (_, i) => `B${i + 1}`));
  assert.deepEqual([...LINK_ORDER].sort(), LINKS.map((l) => l.id).sort());
  assert.equal(new Set(LINK_ORDER).size, LINK_ORDER.length);
  for (let i = 0; i < LINK_ORDER.length; i++) {
    for (let j = i + 1; j < LINK_ORDER.length; j++) {
      const early = LINK_BY_ID[LINK_ORDER[i]];
      const late = LINK_BY_ID[LINK_ORDER[j]];
      if (late.when === 'T') continue;
      for (const t of late.to) assert.ok(!early.from.includes(t), `${late.id} ${t} yazar, ${early.id} onu okur`);
    }
  }
  assert.ok(LINKS.filter((l) => l.always).map((l) => l.id).join() === 'B1,B2,B70', 'model kapaliyken yalniz borc kimlikleri (B1, B2) ve alacak faizi (B70)');
  assert.deepEqual(linksTo('econ.inflation'), ['B3', 'B8', 'B20', 'B21', 'B42', 'B46', 'B48', 'B53', 'B65', 'B72', 'B73', 'B79', 'B83']);
  assert.deepEqual(linksFrom('econ.interestRate'), ['B8', 'B9', 'B16', 'B45', 'B48', 'B50']);
});

test('metinler: her bagin TR ve EN cumlesi, kesme isareti, uzun cizgi ve yasak sozcuk yok', () => {
  const texts = [];
  for (const l of LINKS) {
    for (const p of [l.up, l.down, l.note].filter(Boolean)) {
      assert.ok(p.label && p.labelEn, l.id);
      texts.push(p.label, p.labelEn);
    }
  }
  for (const p of [...Object.values(WHY_TEXT), ...Object.values(BAND_NAMES)]) texts.push(p.label, p.labelEn);
  for (const s of texts) {
    assert.ok(!/[\u2014\u2013]/.test(s), `uzun cizgi: ${s}`);
    assert.ok(!/'/.test(s), `kesme isareti: ${s}`);
    assert.ok(!/\b(tur|turu|round|faction)\b/iu.test(s), `yasak sozcuk: ${s}`);
  }
  assert.deepEqual(linkPhrase('B3', 20), { label: 'Kur %20 değer kaybetti', labelEn: 'Currency lost 20% of its value' });
  assert.deepEqual(linkPhrase('B8', -5.25), { label: 'Faiz 5,25 puan düştü', labelEn: 'Interest rate down 5.25 points' });
  assert.equal(linkPhrase('B99', 1), null);
});

// ---------------------------------------------------------------- katman 1: turetilmis alanlar

test('turetilmis alanlar: yalniz kartta bossa; formuller', () => {
  assert.deepEqual(deriveFields({ people: { age0to14: 25, age15to64: 65 } }), { 'people.age65plus': 10 });
  assert.deepEqual(deriveFields({ people: { age0to14: 60, age15to64: 65 } }), {}, 'eksi pay uydurulmaz');
  assert.deepEqual(deriveFields({ people: { age0to14: 25, age15to64: '65-70' } }), {}, 'metin pay sayi degil');
  assert.deepEqual(deriveFields({ econ: { laborForce: 1000, unemployed: 100, subsistence: 50 } }),
    { 'econ.employed': 850, 'econ.employmentRate': 85 });
  assert.deepEqual(deriveFields({ econ: { laborForce: 1000, employed: 800 } }), { 'econ.unemployed': 200, 'econ.employmentRate': 80 },
    'gecimlik yoksa 0 sayilir');
  assert.deepEqual(deriveFields({ econ: { laborForce: 1000, employed: 800, unemployed: 100, employmentRate: 70 } }), {}, 'elle deger kazanir');
  assert.deepEqual(deriveFields({ econ: { laborForce: 1000, employed: 'cok' } }), {});
  assert.deepEqual(deriveFields({ econ: { population: 1e6 }, people: { age0to14: 20, age15to64: 70 } }),
    { 'people.age65plus': 10, 'econ.dependents': 300000 });
  assert.deepEqual(deriveFields({ econ: { population: 1e6, dependents: 'bilinmiyor' }, people: { age0to14: 20, age65plus: 10 } }),
    { 'people.age15to64': 70 });
});

test('turetilmis alan etkin kartta gorunur, dokumu "hesaplanan"; girdi degismez', () => {
  const card = deepFreeze({ id: 'TUR', econ: { laborForce: 1000, unemployed: 100 } });
  const v = econView(card, { fx: FX, gameDate: D });
  assert.equal(v.card.econ.employed, 900);
  assert.equal(v.card.econ.employmentRate, 90);
  assert.deepEqual(v.derived, ['econ.employed', 'econ.employmentRate']);
  assert.equal(v.why['econ.employed'].derived, true);
  assert.equal(card.econ.employed, undefined);
  const plain = deepFreeze({ id: 'TUR', econ: { gdp: 5 } });
  assert.equal(econView(plain, { fx: FX }).card, plain, 'uygulanacak sey yoksa ayni nesne');
});

// ---------------------------------------------------------------- model kapali: yalniz B1, B2 ve turetmeler

test('model kapali: bag payi yok, borc kimlikleri calisir, aylik net ownerMonthly ile ayni', () => {
  const card = baseCard();
  card.loans = [{ k: 'a1b9', cur: 'EUR', amount: 2500000, rate: 3.5 }, { k: 'd7q2', cur: 'USD', amount: 100000, rate: 6 }];
  const v = econView(deepFreeze(card), { fx: FX, gameDate: D });
  assert.deepEqual(v.skip, {});
  for (const r of Object.values(v.why)) assert.equal(r.links.length, 0);
  assert.equal(v.card.econ.inflation, 20);
  assert.equal(v.loans[0].local, 2500000 * 40 / 0.8);
  assert.equal(v.loans[1].local, 4000000);
  assert.ok(near(v.money.parts.fxi, (2500000 * 0.035 / 12) * 50 + 20000));
  assert.equal(v.money.parts.int, 0);
  assert.equal(v.calc.totalDebt, 4e11 + 125e6 + 4e6);
  assert.ok(near(v.calc.foreignShare, (129e6 / (4e11 + 129e6)) * 100));
  // kalemsiz kart: ownerMonthly ile bit bit ayni
  const state = { items: [
    { id: 'f1', type: 'marker', economy: { kind: 'mine', owner: 'TUR', income: 333.33, upkeep: 0.1 } },
    { id: 'f2', type: 'marker', status: 'damaged', economy: { kind: 'port', owner: 'TUR', income: 1e9 / 3, upkeep: 7.7 } },
  ], govs: { TUR: baseCard() } };
  const w = econView(state.govs.TUR, { fx: FX, gameDate: D, state });
  assert.equal(w.money.monthly, ownerMonthly(state, 'TUR'));
});

// ---------------------------------------------------------------- acilis: capa ilkesi

test('acilis: sonmemis sok yokken hicbir alan ve gosterge degismez, butun paylar sifir', () => {
  const card = baseCard();
  card.loans = [{ k: 'd7q2', cur: 'USD', amount: 100000, rate: 6 }];
  const ctx = { fx: FX, gameDate: D, contribs: [{ id: 'f1', section: 'econ', key: 'inflation', amount: 1, factor: 1 },
    { id: 'f2', section: 'welfare', key: 'stability', amount: -1, factor: 1 }] };
  const off = econView(card, ctx);
  const opened = open(card, ctx);
  assert.deepEqual(Object.keys(opened.model), ['v', 'since', 'anc', 'price']);
  assert.deepEqual(Object.keys(opened.model.anc), ['i', 'pi', 'tar', 'gdp', 'stab', 'cor', 'wage', 'exp', 'n', 'lv', 'b']);
  assert.equal(opened.model.anc.pi, 21, 'capa etkin deger (taban + tesis)');
  assert.equal(opened.model.anc.stab, 2);
  const on = econView(opened, ctx);
  for (const k of FIELD_KEYS(on.card)) assert.equal(fieldOf(on.card, k), fieldOf(off.card, k), k);
  for (const r of Object.values(on.why)) for (const l of r.links) assert.equal(Math.abs(l.v), 0, `${l.id} payi sifir`);
  for (const k of ['tradeBalance', 'unemploymentRate', 'totalDebt', 'debtRatio', 'debtLimitUse', 'gdpPerCapita', 'realRate']) {
    assert.equal(on.calc[k], off.calc[k], k);
  }
  assert.equal(on.calc.purchasingPower, 1);
  for (const v of Object.values(on.eq)) assert.equal(v, 0);
  // fark yalniz ic borc faizi (4.2 bilgi satiri)
  assert.equal(on.money.parts.int, 4e11 * 45 / 1200);
  assert.ok(near(on.money.monthly, off.money.monthly - on.money.parts.int));
});

test('acilis: sonmemis kur soku varsa B3-B5 payi hemen gorunur, kalici B10 sifir', () => {
  const fx = applyShock(FX, 'TRY', -20, D);
  const ctx = { fx, gameDate: D };
  const on = econView(open(baseCard(), ctx), ctx);
  assert.equal(linkV(on, 'econ.inflation', 'B3'), 6);
  assert.equal(linkV(on, 'econ.gdpGrowth', 'B10'), 0);
  assert.ok(near(on.card.econ.exports, 2.5e11 * 1.08));
});

// ---------------------------------------------------------------- 4.8 kullanicinin ornegi

test('4.8: kur 40 -> 50: yerel borc 5.000.000, aylik faiz 25.000, enflasyon +6, ihracat x1,08, ithalat x0,94', () => {
  const card = baseCard();
  card.loans = [{ k: 'd7q2', cur: 'USD', amount: 100000, rate: 6, due: '2031-03-01', from: 'IMF', note: 'Liman kredisi' }];
  const ctx0 = { fx: FX, gameDate: D };
  const opened = deepFreeze(open(card, ctx0));
  const before = econView(opened, ctx0);
  assert.equal(before.loans[0].local, 4000000);
  assert.equal(before.loans[0].monthly, 20000);
  const fx = applyShock(FX, 'TRY', -20, D);
  assert.equal(fx.rates.TRY.perUsd, 50);
  const v = econView(opened, { fx, gameDate: D });
  assert.equal(v.loans[0].local, 5000000);
  assert.equal(v.loans[0].monthly, 25000);
  assert.equal(v.money.parts.fxi, 25000);
  assert.equal(v.dep, 20);
  assert.equal(linkV(v, 'econ.inflation', 'B3'), 6);
  assert.equal(v.card.econ.inflation, 26);
  assert.ok(near(v.card.econ.exports / opened.econ.exports, 1.08));
  assert.ok(near(v.card.econ.imports / opened.econ.imports, 0.94));
  assert.ok(v.calc.debtRatio > before.calc.debtRatio, 'borc/GSYIH artar');
  // enflasyon 10'u asiyor: buyume B10 ile duser, issizlik B13 ile artar
  assert.ok(near(linkV(v, 'econ.gdpGrowth', 'B10'), -0.3));
  assert.ok(linkV(v, 'econ.unemployed', 'B13') > 0);
  assert.ok(v.calc.unemploymentRate > before.calc.unemploymentRate);
  // genel kural d / (100 - d): yerel karsilik +%25
  assert.ok(near(v.loans[0].local / before.loans[0].local - 1, 20 / 80));
  // 180 gun sonra sok payi yariya yakin
  const later = econView(opened, { fx, gameDate: '2026-08-28' });
  assert.ok(Math.abs(later.dep - 10.557) < 1e-3);
  assert.ok(near(linkV(later, 'econ.inflation', 'B3'), 0.3 * later.dep));
});

// ---------------------------------------------------------------- bag degerleri ve tavanlar (LINKS'ten tablo gudumlu)

// Karti capadan saptirip tek bagin payini okur
function scenario(mut, fx = FX) {
  const ctx = { fx, gameDate: D };
  const opened = open(baseCard(), ctx);
  const card = structuredClone(opened);
  mut(card);
  return econView(card, ctx);
}

test('toplamsal baglar: pay = kirp(k x surucu farki, tavan); deger LINKS tablosundan', () => {
  const cases = [
    ['B8', 'econ.inflation', [-80, -5, 0, 5, 80], (c, d) => { c.econ.interestRate += d; }],
    ['B9', 'econ.gdpGrowth', [-80, -5, 5, 80], (c, d) => { c.econ.interestRate += d; }],
    ['B11', 'econ.gdpGrowth', [-2, -1, 1, 2], (c, d) => { c.welfare.stability = ['none', 'inadequate', 'low', 'moderate', 'high', 'veryHigh'][3 + d]; }],
    ['B12', 'econ.gdpGrowth', [-2, 1, 2], (c, d) => { c.welfare.corruption = ['none', 'inadequate', 'low', 'moderate', 'high', 'veryHigh'][3 + d]; }],
  ];
  for (const [id, target, ds, mut] of cases) {
    const l = LINK_BY_ID[id];
    for (const d of ds) {
      const v = scenario((c) => { mut(c, d); });
      const want = Math.max(-l.cap, Math.min(l.cap, l.k * d));
      assert.ok(near(linkV(v, target, id), want), `${id} d=${d}`);
    }
  }
  // B3: kur soku (dep 50 -> 15; dep 90 -> 27; deger kazanci -100 -> -30)
  for (const [pct, dep] of [[-50, 50], [-90, 90], [100, -100], [-5, 5]]) { // sok -v %: dep = v (6 anlamli basamak yuvarlamasi icinde)
    const fx = applyShock(FX, 'TRY', pct, D);
    const v = econView(open(baseCard(), { fx: FX, gameDate: D }), { fx, gameDate: D });
    assert.ok(Math.abs(v.dep - dep) < 1e-3, `dep ${v.dep}`);
    assert.ok(near(linkV(v, 'econ.inflation', 'B3'), Math.max(-30, Math.min(30, 0.3 * v.dep))));
  }
  // B10: h(pi) - h(anc.pi); 10 altindaki kisim sayilmaz
  for (const [pi0, pi1] of [[20, 30], [5, 8], [5, 25], [300, 900]]) {
    const ctx = { fx: FX, gameDate: D };
    const c0 = baseCard(); c0.econ.inflation = pi0;
    const o = open(c0, ctx); o.econ.inflation = pi1;
    const v = econView(o, ctx);
    const want = Math.max(-5, Math.min(5, -0.05 * (Math.max(0, pi1 - 10) - Math.max(0, pi0 - 10))));
    assert.ok(near(linkV(v, 'econ.gdpGrowth', 'B10'), want), `B10 ${pi0}->${pi1}`);
  }
  // B17: kotulesen - iyilesen basamak x 0,1, tavan 2
  const v17 = scenario((c) => { c.health.malnutrition = 'veryHigh'; c.health.sanitation = 'low'; c.health.cleanWater = 'veryHigh'; });
  assert.ok(near(linkV(v17, 'health.infantMortality', 'B17'), 0.1 * (3 + 1 - 1)));
});

test('carpanli baglar: B4, B5, B6 carpan araliklari; B14 olcek 0,25..4', () => {
  for (const pct of [-20, -90, 50, 900]) {
    const fx = applyShock(FX, 'TRY', pct, D);
    const v = econView(open(baseCard(), { fx: FX, gameDate: D }), { fx, gameDate: D });
    const m4 = Math.max(0.5, Math.min(2, 1 + 0.004 * v.dep));
    const m5 = Math.max(0.5, Math.min(1.5, 1 - 0.003 * v.dep));
    assert.ok(near(v.card.econ.exports, 2.5e11 * m4), `B4 ${pct}`);
    assert.ok(near(v.card.econ.imports, 3e11 * m5), `B5 ${pct}`);
  }
  for (const dt of [-200, -40, 10, 200]) {
    const v = scenario((c) => { c.econ.tariff += dt; });
    assert.ok(near(v.card.econ.imports, 3e11 * Math.max(0.5, Math.min(1.5, 1 - 0.005 * dt))), `B6 ${dt}`);
  }
  for (const [g, s] of [[2.4e12, 2], [1e14, 4], [1e9, 0.25]]) {
    const v = scenario((c) => { c.econ.gdp = g; });
    assert.equal(v.money.parts.inc, 2e10 * s, `B14 gelir ${g}`);
    assert.ok(near(v.card.econ.exports, 2.5e11 * s));
    assert.ok(near(linkV(v, 'econ.exports', 'B14'), 2.5e11 * (s - 1)));
  }
});

test('hedef toplam tavanlari: enflasyon +-40, buyume +-8; alan araligi kirpmasi', () => {
  const fx = applyShock(FX, 'TRY', -90, D); // dep 90 -> B3 27
  const v = econView((() => { const o = open(baseCard(), { fx: FX, gameDate: D }); o.econ.interestRate -= 100; return o; })(), { fx, gameDate: D });
  const r = v.why['econ.inflation'];
  // SPEC-v40 E-06: capanin altindaki reel faiz ayrica iter (B48 15, tavan)
  assert.ok(near(linkV(v, 'econ.inflation', 'B3') + linkV(v, 'econ.inflation', 'B8') + linkV(v, 'econ.inflation', 'B48'), 57));
  assert.ok(near(r.cap, -17));
  assert.ok(near(v.card.econ.inflation, 20 + TARGET_CAPS['econ.inflation']));
  const g = scenario((c) => { c.econ.interestRate -= 100; c.welfare.stability = 'veryHigh'; c.welfare.corruption = 'none'; c.econ.inflation = 0; });
  const rg = g.why['econ.gdpGrowth'];
  // B9 +5 (tavan), B10: enflasyon 0 + B8 15 + B48 15 = 30 -> -0,05 x (20 - 10) = -0,5, B11 +1, B12 +0,9
  assert.ok(near(rg.links.reduce((n, l) => n + l.v, 0), 5 - 0.5 + 1 + 0.9));
  assert.equal(rg.cap, undefined, '6,4 < 8: tavan yok');
  const g2 = scenario((c) => { c.econ.interestRate += 100; c.welfare.stability = 'none'; c.welfare.corruption = 'veryHigh'; c.econ.inflation = 500; });
  assert.ok(near(g2.card.econ.gdpGrowth, 3 - 8), 'buyume tavani -8');
  // -5 (B9) - 5 (B10) - 1,5 (B11) - 0,6 (B12) = -12,1 -> -8
  assert.ok(near(g2.why['econ.gdpGrowth'].cap, 12.1 - 8));
  // alan araligi: enflasyon en az -100
  const lo = scenario((c) => { c.econ.inflation = -95; c.econ.interestRate += 100; });
  assert.equal(lo.card.econ.inflation, -100);
  assert.ok(near(lo.why['econ.inflation'].clip, 10));
});

test('B13: buyume paylari -> issizlik, calisan ve istihdam orani ayni farkla', () => {
  const v = scenario((c) => { c.econ.interestRate += 10; }); // B9 -1,5, enflasyon -2,5 (B10 -> +0,125)
  const g = v.why['econ.gdpGrowth'].links.reduce((n, l) => n + l.v, 0);
  const du = -0.4 * g;
  const dU = Math.round(35e6 * du / 100);
  assert.equal(linkV(v, 'econ.unemployed', 'B13'), dU);
  assert.equal(linkV(v, 'econ.employed', 'B13'), -dU);
  assert.ok(near(v.card.econ.employmentRate, 80 - (dU / 35e6) * 100));
  assert.ok(near(v.calc.unemploymentRate - 10, (dU / 35e6) * 100));
  // tavan +-10 puan: buyume paylari en cok 8 oldugundan 3,2 puanda kalir
  const big = scenario((c) => { c.econ.interestRate += 100; c.welfare.stability = 'none'; c.welfare.corruption = 'veryHigh'; c.econ.inflation = 500; });
  assert.equal(linkV(big, 'econ.unemployed', 'B13'), Math.round(35e6 * 3.2 / 100));
});

test('para akisi: B7 gumruk geliri, B15 fiyat, B16 ic faiz (ortalama faiz 0..100 kirpilir)', () => {
  const v = scenario((c) => { c.econ.tariff += 20; c.model.price = 1.5; });
  const imp = 3e11 * 0.9;
  assert.ok(near(v.money.parts.tar, 0.2 * imp / 12));
  assert.equal(v.money.parts.exp, 1.9e10 * 1.5);
  // SPEC-v40 E-06: politika faizi ic borca aylar icinde gecer (model.debtRate); anlik faiz borcun ortalama faizidir
  const jump = scenario((c) => { c.econ.interestRate = 250; });
  assert.equal(jump.money.parts.int, 4e11 * 45 / 1200, 'faiz degisince borcun faizi o an degismez');
  const hi = scenario((c) => { c.econ.interestRate = 250; c.model.debtRate = 250; });
  assert.equal(hi.money.parts.int, 4e11 * 100 / 1200);
  const neg = scenario((c) => { c.econ.interestRate = -5; c.model.debtRate = -5; });
  assert.equal(neg.money.parts.int, 0);
  const huge = scenario((c) => { c.econ.tariff += 500; });
  assert.ok(near(huge.money.parts.tar, huge.card.econ.imports / 12), 'gumruk geliri ithalat/12 ile sinirli');
  assert.ok(near(v.money.monthly, v.money.parts.inc - v.money.parts.exp + v.money.parts.fac + v.money.parts.tar - v.money.parts.int - v.money.parts.fxi));
});

// ---------------------------------------------------------------- pin, noData

test('pin: sabit alana bag payi uygulanmaz, surucu olarak etkin degeriyle okunur', () => {
  const v = scenario((c) => { c.econ.interestRate += 10; c.model.pin = ['econ.inflation']; });
  const r = v.why['econ.inflation'];
  assert.equal(r.pinned, true);
  assert.equal(r.links.length, 0);
  assert.ok(near(r.held.find((l) => l.id === 'B8').v, -2.5));
  assert.equal(v.card.econ.inflation, 20);
  assert.equal(linkV(v, 'econ.gdpGrowth', 'B10'), 0, 'B10 sabit enflasyonu okur');
  assert.ok(PINNABLE.includes('econ.inflation'));
});

test('noData: surucu ya da hedef yoksa bag atlanir, deger uydurulmaz', () => {
  const v = scenario((c) => { delete c.econ.interestRate; delete c.econ.gdp; delete c.health.infantMortality; c.currency = 'Rand'; });
  for (const id of ['B3', 'B4', 'B5', 'B8', 'B9', 'B14', 'B16', 'B17']) assert.equal(v.skip[id], 'noData', id);
  assert.equal(v.card.econ.inflation, 20);
  const w = econView({ ...baseCard(), currency: 'Rand', loans: [{ k: 'a', cur: 'USD', amount: 5, rate: 1 }], model: { v: 1, anc: {} } }, { fx: FX, gameDate: D });
  assert.equal(w.loans[0].local, null, 'eski ad: doviz kalemi kapali');
  assert.equal(w.calc.debtMissing, 1);
  assert.equal(w.money.parts.fxi, 0);
  const x = econView({ ...baseCard(), loans: [{ k: 'b', cur: 'XDR', amount: 5, rate: 1 }] }, { fx: FX, gameDate: D });
  assert.equal(x.calc.debtMissing, 1, 'kuru eksik kalem toplam disinda');
  assert.equal(x.calc.totalDebt, 4e11);
});

// ---------------------------------------------------------------- dokum

test('Neden?: her satirin toplami ekrandaki degere esit (zengin senaryo)', () => {
  const fx = applyShock(FX, 'TRY', -35, D);
  const ctx = { fx, gameDate: D, contribs: [
    { id: 'f1', section: 'econ', key: 'inflation', amount: 1.3, factor: 1 },
    { id: 'f2', section: 'econ', key: 'exports', amount: 2e9, factor: 0.5 },
    { id: 'f3', section: 'welfare', key: 'stability', amount: 2, factor: 1 },
    { id: 'f4', section: 'health', key: 'infantMortality', amount: 0.4, factor: 1 },
    { id: 'f5', section: 'econ', key: 'unemployed', amount: 100000, factor: 1 },
  ] };
  const card = open(baseCard(), { fx: FX, gameDate: D, contribs: ctx.contribs });
  card.econ.interestRate = 30;
  card.econ.tariff = 0;
  card.welfare.corruption = 'high';
  card.health.malnutrition = 'high';
  card.model.off = { 'welfare.stability': 2, 'health.malnutrition': -1 };
  card.model.price = 1.2;
  delete card.econ.employmentRate;
  const v = econView(deepFreeze(card), ctx);
  assert.ok(Object.keys(v.why).length >= 10);
  for (const [k, r] of Object.entries(v.why)) {
    assert.ok(near(whySum(r), whyValue(r), 1e-9), `${k}: ${whySum(r)} != ${whyValue(r)}`);
    assert.equal(r.value, fieldOf(v.card, k), `${k} ekrandaki deger`);
  }
  assert.equal(v.card.welfare.stability, 'veryHigh', 'taban 3 + tesis 2 + kayma 2 = 7 -> 5');
  assert.equal(v.why['welfare.stability'].clip, -2);
});

test('derece kaymasi ve derece hedefleri (R1-R16); bant sinirlari', () => {
  assert.deepEqual(bandsOf({ inflation: 10, unemploymentRate: 7.0001, budget: 1, monthly: 0, wage: 0.9, interestToIncome: 50 }),
    { inf: 0, un: 1, cash: 0, wage: 0, debt: 2 });
  assert.deepEqual(bandsOf({ inflation: 151, unemploymentRate: 26, budget: -1, monthly: -1, wage: 0.59, interestToIncome: 51 }),
    { inf: 4, un: 3, cash: 2, wage: 3, debt: 3 });
  assert.deepEqual(bandsOf({}), { inf: null, un: null, cash: null, wage: null, debt: null });
  assert.equal(cashBand(1200, -100), 0);
  assert.equal(cashBand(1199, -100), 1);
  assert.equal(cashBand(300, -100), 1);
  assert.equal(cashBand(299, -100), 2);
  assert.deepEqual(BANDS.inf, [10, 25, 60, 150]);
  // enflasyon 20 -> 70: d_inf 2; R1 -1, R2 +1
  const v = scenario((c) => { c.econ.inflation = 70; });
  assert.equal(v.eq['welfare.stability'], -1);
  assert.equal(v.eq['health.malnutrition'], 1);
  assert.deepEqual(v.eqWhy['welfare.stability'], ['inf']);
  // kasa eksi: d_cash 2 (capa 0): R3 -2, R4 -1, R1 -1
  const rich = baseCard();
  rich.econ.budget = 1e13;
  const k0 = open(rich, { fx: FX, gameDate: D });
  assert.equal(k0.model.anc.b.cash, 0);
  k0.econ.budget = -1;
  const k = econView(k0, { fx: FX, gameDate: D });
  assert.equal(k.eq['welfare.socialServices'], -2);
  assert.equal(k.eq['welfare.education'], -1);
  assert.equal(k.eq['welfare.stability'], -2, 'kasa bandinin agirligi 1');
  assert.equal(cashBand(-1, 100), 1, 'kasa eksi ama kapaniyor');
  // su ve kent sagligi kotulesirse salgin riski (R5)
  const e = scenario((c) => { c.health.sanitation = 'inadequate'; c.health.cleanWater = 'moderate'; });
  assert.equal(e.eq['health.epidemicRisk'], 1, 'kotulesme 2 + 1 = 3 -> tr(1,5) = 1');
  assert.deepEqual(RULES.map((r) => r.id), Array.from({ length: 16 }, (_, i) => `R${i + 1}`)); // R16: SPEC-v41 5.3
  // hedefi olmayan derece kurala girmez
  const n = scenario((c) => { delete c.welfare.education; });
  assert.ok(!('welfare.education' in n.eq));
});

test('hesaplanan gostergeler: borc, tavan, faiz/gelir, bu yil odenecek, kisi basi, reel faiz, alim gucu', () => {
  const card = baseCard();
  card.econ.debtDue = 1e9;
  card.loans = [
    { k: 'a', cur: 'USD', amount: 1e6, rate: 12, due: '2026-12-01' },
    { k: 'b', cur: 'TRY', amount: 5e7, rate: 0, due: '2027-03-01' },
    { k: 'c', cur: 'EUR', amount: 1e6, due: '2026-02-01' },
  ];
  const v = econView(open(card, { fx: FX, gameDate: D }), { fx: FX, gameDate: D });
  const local = 4e7 + 5e7 + 5e7;
  assert.equal(v.calc.totalDebt, 4e11 + local);
  assert.ok(near(v.calc.debtRatio, (4e11 + local) / 1.2e12 * 100));
  assert.ok(near(v.calc.debtLimitUse, (4e11 + local) / 6e11 * 100));
  assert.ok(near(v.calc.foreignShare, 9e7 / (4e11 + local) * 100));
  const fxi = 1e6 * 0.12 / 12 * 40;
  assert.equal(v.calc.extInterest, fxi);
  assert.ok(near(v.calc.interestToIncome, (fxi + 1.5e10) / 2e10 * 100));
  // SPEC-v40 D-04: yalniz anapara (faiz ayri satir); E-10: kaleme bolunmemis pay yenilenir
  assert.ok(near(v.calc.dueThisYear, 1e9 + 4e7), 'pencere: oyun tarihi <= vade < +365 gun');
  assert.equal(v.calc.renewThisYear, 1e9);
  assert.ok(near(v.calc.gdpPerCapita, 1.2e12 / 85e6));
  assert.ok(near(v.calc.gdpPerCapitaUsd, 1.2e12 / 85e6 / 40));
  assert.equal(v.calc.realRate, 25);
  const w = scenario((c) => { c.econ.avgWage = 33000; c.model.price = 1.1; });
  assert.ok(near(w.calc.purchasingPower, 1));
  // kalemsiz kart: bu yil odenecek elle girilen deger
  const plain = econView({ ...baseCard(), econ: { ...baseCard().econ, debtDue: 7 } }, { fx: FX, gameDate: D });
  assert.equal(plain.calc.dueThisYear, 7);
});

test('flowParts: model kapali kartta gelir ve gider aynen; acikta olcek ve fiyat', () => {
  const flow = { model: true, bi: 100, be: 50, facs: [3, -1], facSum: 2, sOn: true, ancGdp: 1000, gdpFac: 0, tau: 10, imp: { base: 1200, mul: 1, scaled: true }, int: 4 };
  const p = flowParts(flow, 2000, 2, 1);
  assert.equal(p.inc, 200);
  assert.equal(p.exp, 100);
  assert.equal(p.tar, 20);
  assert.equal(p.monthly, 200 - 100 + 3 - 1 + 20 - 4 - 1);
  const q = flowParts({ ...flow, model: false }, 2000, 2, 0);
  assert.equal(q.monthly, 100 - 50 + 3 - 1);
});

test('Yeni denge: ekrandaki degerler tabana yazilir, ekran degismez, kayma ve fiyat sifirlanir', () => {
  const fx = applyShock(FX, 'TRY', -20, D);
  const ctx = { fx, gameDate: D, contribs: [{ id: 'f1', section: 'econ', key: 'inflation', amount: 2, factor: 1 }] };
  const card = open(baseCard(), { fx: FX, gameDate: D, contribs: ctx.contribs });
  card.econ.interestRate = 50;
  card.econ.gdp = 1.5e12;
  card.model.off = { 'welfare.stability': -1 };
  card.model.price = 1.25;
  card.model.pin = ['econ.imports'];
  const before = econView(card, ctx);
  const next = rebaseCard(deepFreeze(card), ctx);
  const after = econView(next, ctx);
  for (const k of FIELD_KEYS(before.card)) {
    const a = fieldOf(before.card, k);
    const b = fieldOf(after.card, k);
    assert.ok(typeof a === 'number' ? near(a, b, 1e-9) : a === b, `${k}: ${a} -> ${b}`);
  }
  assert.equal(next.model.price, 1);
  assert.equal(next.model.off, undefined);
  assert.equal(next.baseExpense, 1.9e10 * 1.25);
  assert.equal(next.welfare.stability, 'low');
  assert.equal(next.model.anc.gdp, 1.5e12);
  assert.deepEqual(next.model.pin, ['econ.imports']);
  assert.equal(next.model.since, D);
  assert.ok(near(linkV(after, 'econ.inflation', 'B3'), 6), 'gecici kur soku tabana yazilmaz, sonmeye devam eder');
  for (const r of Object.values(after.why)) for (const l of r.links) if (!['B3', 'B4', 'B5'].includes(l.id)) assert.ok(Math.abs(l.v) < 1e-6, `${l.id} ${l.v}`);
});
