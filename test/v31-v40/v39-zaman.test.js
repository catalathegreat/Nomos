// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v39 4.4, 4.6, 4.8, 14 (5, 8, 9, 10, 16): oyun tarihi
// ilerleyince bagli ekonomi (shared/econ-time.js settleCard). Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settleCard, usesEconTime, monthSteps, LAST_MAX } from '../../shared/econ-time.js';
import { econView, modelAnchors } from '../../shared/econ-link.js';
import { normalizeFx, applyShock } from '../../shared/fx.js';
import { settleAmount, ownerMonthly } from '../../shared/economy.js';

const deepFreeze = (o) => {
  if (o && typeof o === 'object') { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
};
const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-300);
const D = '2026-03-01';
const FX = deepFreeze(normalizeFx({ rates: { TRY: { perUsd: 40 }, EUR: { perUsd: 0.8 } } }));
const open = (card, ctx) => ({ ...card, model: modelAnchors(card, ctx) });
const addDays = (d, n) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

// Bir kez ilerlet: sonuc karti dondurur (atlama ya da bos islemde karti aynen)
function step(card, to, ctx = {}) {
  const r = settleCard(card, { fx: FX, ...ctx, to });
  return r && r.card ? r.card : card;
}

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
  loans: [
    { k: 'd7q2', cur: 'USD', amount: 100000, rate: 6 },
    { k: 'a1b9', cur: 'EUR', amount: 2500000, rate: 3.5, due: '2026-03-27' },
    { k: 'x9x9', cur: 'XDR', amount: 1000, rate: 2 },
  ],
  settledThrough: D,
});

// ---------------------------------------------------------------- yol ayrimi ve sinirlar

test('yol ayrimi: kalemsiz, model kapali kart settleCard kullanmaz; kullanirsa bugunku islemeyle ayni', () => {
  const plain = { id: 'TUR', econ: { budget: 1000 }, baseIncome: 1000.37, baseExpense: 333.1, settledThrough: D, settleCarry: 0.25 };
  assert.equal(usesEconTime(plain), false);
  assert.equal(usesEconTime({ ...plain, loans: [{ k: 'a', cur: 'USD', amount: 1 }] }), true);
  assert.equal(usesEconTime({ ...plain, loans: [] }), false);
  assert.equal(usesEconTime({ ...plain, model: { v: 1, anc: {} } }), true);
  assert.equal(usesEconTime({ ...plain, model: { v: 2 } }), false);
  // altin karsilastirma: ayni tutar, satir ve artik (SPEC 14.8)
  const state = { items: [{ id: 'f1', type: 'marker', economy: { kind: 'mine', owner: 'TUR', income: 77.7, upkeep: 1.1 } }], govs: { TUR: plain } };
  for (const to of ['2026-03-02', '2026-03-17', '2026-04-01', '2026-07-19', '2029-02-28']) {
    const want = settleAmount(ownerMonthly(state, 'TUR'), D, to, plain.settleCarry);
    const r = settleCard(deepFreeze(plain), { to, fx: FX, state });
    assert.equal(r.amount, want.amount, to);
    assert.equal(r.carry, want.carry, to);
    assert.equal(r.card.econ.budget, 1000 + want.amount);
    const row = r.card.ledger.at(-1);
    assert.deepEqual({ date: row.date, amount: row.amount, days: row.days }, { date: to, amount: want.amount, days: r.days });
  }
});

// Asama 2 (K-C) ile bilincli guncellendi: para siniri (SPEC-v43: 1e21)
test('sinirlar: islenmemis kart, geri giden tarih, 3660 gun tavani, 1e21 siniri', () => {
  const card = deepFreeze(richCard());
  assert.equal(settleCard({ ...card, settledThrough: undefined }, { to: '2026-04-01', fx: FX }), null);
  assert.equal(settleCard(card, { to: D, fx: FX }), null);
  assert.equal(settleCard(card, { to: '2026-02-01', fx: FX }), null, 'tarih geri: degisiklik yok');
  assert.equal(settleCard(card, { to: 'bozuk', fx: FX }), null);
  assert.deepEqual(settleCard(card, { to: addDays(D, 3661), fx: FX }), { skip: 'days' });
  assert.ok(settleCard(card, { to: addDays(D, 3660), fx: FX }).card);
  const big = open({ ...richCard(), econ: { ...richCard().econ, gdp: 9.9e20, gdpGrowth: 50 } }, { fx: FX, gameDate: D });
  assert.deepEqual(settleCard(big, { to: '2027-03-01', fx: FX }), { skip: 'limit' });
  const cash = { ...richCard(), econ: { budget: 9.99e20 }, baseIncome: 1e20 };
  assert.deepEqual(settleCard(cash, { to: '2026-04-01', fx: FX }), { skip: 'limit' });
});

test('takvim ayi alt adimlari', () => {
  assert.deepEqual(monthSteps('2026-03-15', '2026-05-10').map((s) => [s.a, s.b, s.d, s.dim, s.ms, s.crosses]), [
    ['2026-03-15', '2026-04-01', 17, 31, '2026-03-01', true],
    ['2026-04-01', '2026-05-01', 30, 30, '2026-04-01', true],
    ['2026-05-01', '2026-05-10', 9, 31, '2026-05-01', false],
  ]);
  assert.deepEqual(monthSteps('2026-01-31', '2026-03-01').map((s) => [s.dim, s.dimB]), [[31, 28], [28, 31]], 'son gun yeni aya ait');
  assert.deepEqual(monthSteps('2026-12-31', '2027-01-01').map((s) => [s.a, s.b, s.d, s.crosses]), [['2026-12-31', '2027-01-01', 1, true]]);
  assert.equal(monthSteps(D, addDays(D, 3660)).length, 121);
});

// ---------------------------------------------------------------- borc kalemleri

test('dis faiz gun gun; ay toplami aylik faize esit; kuru eksik kalem skippedLoans', () => {
  // tam bir takvim ayi (1-31 Mart): gun bolusturmesi bugunku kasa islemesiyle ayni (gun kendi ayinin gun sayisina bolunur)
  const F0 = '2026-02-28';
  const card = deepFreeze({ id: 'TUR', currency: 'TRY', econ: { budget: 0 }, settledThrough: F0,
    loans: [{ k: 'd7q2', cur: 'USD', amount: 100000, rate: 6 }, { k: 'x9x9', cur: 'XDR', amount: 1000, rate: 2 }] });
  const month = settleCard(card, { to: '2026-03-31', fx: FX });
  assert.equal(month.amount, -20000);
  assert.equal(month.card.econ.budget, -20000);
  assert.deepEqual(month.card.ledger.at(-1), { date: '2026-03-31', amount: -20000, days: 31, src: { fxi: 20000 } });
  assert.deepEqual(month.skippedLoans, ['x9x9']);
  assert.equal(month.card.loans.length, 2, 'kuru eksik kalem silinmez');
  let c = card;
  for (let i = 1; i <= 31; i++) c = step(c, addDays(F0, i));
  assert.equal(c.econ.budget, -20000, 'gun gun toplam ayni');
  assert.equal(c.settleCarry, undefined);
  assert.equal(c.ledger.length, 31);
  // 1 Mart -> 1 Nisan: 30 Mart gunu + 1 Nisan gunu
  assert.equal(settleCard({ ...card, settledThrough: D }, { to: '2026-04-01', fx: FX }).amount, -Math.round(20000 * (30 / 31 + 1 / 30)));
});

test('vade: anapara o anki kurla kasadan duser, kalem silinir; vadeden sonra faiz yok', () => {
  const fx = applyShock(FX, 'TRY', -20, D); // 50
  const card = deepFreeze({ id: 'TUR', currency: 'TRY', econ: { budget: 1e7 }, settledThrough: D,
    loans: [{ k: 'd7q2', cur: 'USD', amount: 100000, rate: 6, due: '2026-03-15' }] });
  const r = settleCard(card, { to: '2026-04-01', fx });
  const interest = Math.round(25000 * 14 / 31);
  assert.equal(r.amount, -interest);
  assert.equal(r.card.loans, undefined, 'son kalem silinince alan yazilmaz');
  assert.deepEqual(r.card.ledger, [
    { date: '2026-03-15', amount: -5000000, loan: { k: 'd7q2', kind: 'due', cur: 'USD', amt: 100000, perUsd: 50 } },
    { date: '2026-04-01', amount: -interest, days: 31, src: { fxi: interest } },
  ]);
  assert.equal(r.card.econ.budget, 1e7 - 5000000 - interest);
  // gun gun ayni
  let c = card;
  for (let i = 1; i <= 31; i++) c = settleCard(c, { to: addDays(D, i), fx }).card;
  assert.equal(c.econ.budget, r.card.econ.budget);
  assert.equal(c.loans, undefined);
});

test('4.8: +1 ay: kasadan 25.000 dis faiz duser, satirda src.fxi', () => {
  const card = richCard();
  card.loans = [{ k: 'd7q2', cur: 'USD', amount: 100000, rate: 6 }];
  const opened = open({ ...card, settledThrough: '2026-02-28' }, { fx: FX, gameDate: '2026-02-28' });
  const fx = applyShock(FX, 'TRY', -20, '2026-02-28');
  const r = settleCard(deepFreeze(opened), { to: '2026-03-31', fx }); // Mart ayinin tamami
  assert.equal(r.card.ledger.at(-1).src.fxi, 25000);
  assert.ok(r.card.model.price > 1, 'fiyat endeksi enflasyonla buyur');
  assert.ok(r.card.econ.gdp > opened.econ.gdp);
});

// ---------------------------------------------------------------- GSYIH, fiyat, nufus

// SPEC-v40 E-03: tavan (0,5..3) fiyattan arinmis buyumeye uygulanir
test('GSYIH carpani (kirp(1+g, 0,5, 3) x fiyat)^(d/365), fiyat (1 + kirp(pi, -50, 1000))^(d/365), nufus (1+pg)^(d/365)', () => {
  const mk = (g, pi, pg) => {
    const c = { id: 'TUR', currency: 'TRY', econ: { gdp: 1e12, gdpGrowth: g, inflation: pi, population: 1e7, laborForce: 4e6, subsistence: 'yok',
      popGrowth: pg }, settledThrough: D };
    return open(c, { fx: FX, gameDate: D });
  };
  for (const [g, pi, F, P] of [[3, 20, 1.03 * 1.2, 1.2], [500, 100, 3 * 2, 2], [-90, -80, 0.5 * 0.5, 0.5], [0, 2000, 11, 11]]) {
    const r = settleCard(mk(g, pi, 1.5), { to: '2027-03-01', fx: FX });
    assert.ok(rel(r.card.econ.gdp, 1e12 * F) < 1e-9, `gdp ${g} ${pi}`);
    assert.ok(rel(r.card.model.price, P) < 1e-9, `fiyat ${pi}`);
    assert.equal(r.card.econ.population, Math.round(1e7 * 1.015));
    assert.equal(r.card.econ.laborForce, Math.round(4e6 * 1.015));
    assert.equal(r.card.econ.subsistence, 'yok', 'metin kalir');
  }
  // model kapali: GSYIH, fiyat, nufus degismez
  const off = { id: 'TUR', econ: { gdp: 1e12, gdpGrowth: 3, population: 1e7, popGrowth: 2 }, loans: [{ k: 'a', cur: 'USD', amount: 1, rate: 0 }],
    currency: 'USD', settledThrough: D };
  const r = settleCard(off, { to: '2027-03-01', fx: FX });
  assert.equal(r.card.econ.gdp, 1e12);
  assert.equal(r.card.econ.population, 1e7);
  // egilim (prev) duser
  const p = mk(3, 20, 1.5);
  p.prev = { 'econ.gdp': 9e11, 'econ.population': 9e6, 'econ.gdpGrowth': 2 };
  assert.deepEqual(settleCard(p, { to: '2026-04-01', fx: FX }).card.prev, { 'econ.gdpGrowth': 2 });
});

// ---------------------------------------------------------------- derece kurallari

function levelCard() {
  const c = { id: 'TUR', currency: 'TRY', econ: { inflation: 5, budget: 1e9 }, baseIncome: 100, baseExpense: 50,
    welfare: { stability: 'moderate', socialServices: 'moderate', education: 'moderate' }, health: { malnutrition: 'low' }, settledThrough: D };
  const o = open(c, { fx: FX, gameDate: D });
  o.econ = { ...o.econ, inflation: 70 }; // bant 0 -> 3: R1 eq -1, R2 eq +1
  return o;
}

test('R1-R5 ay basinda bir basamak; ay basi gecilmezse kayma yok; +-2 de durur', () => {
  const c = deepFreeze(levelCard());
  assert.equal(settleCard(c, { to: '2026-03-31', fx: FX }).card.model.off, undefined, 'ay basi gecilmedi');
  const a = settleCard(c, { to: '2026-04-01', fx: FX }).card;
  assert.deepEqual(a.model.off, { 'welfare.stability': -1, 'health.malnutrition': 1 });
  const b = settleCard(a, { to: '2026-09-01', fx: FX }).card;
  assert.deepEqual(b.model.off, { 'welfare.stability': -1, 'health.malnutrition': 1 }, 'hedefte durur');
  // hedef -2: iki ayda ulasir, oteye gecmez
  const d = levelCard();
  d.econ.inflation = 500; // bant 4: d_inf 4 -> R1 -2, R2 +2
  d.econ.budget = -1; // kasa bandi 0 -> 2 (aylik net eksi)
  d.baseExpense = 200;
  const e1 = settleCard(d, { to: '2026-04-01', fx: FX }).card;
  assert.equal(e1.model.off['welfare.stability'], -1);
  assert.equal(e1.model.off['welfare.socialServices'], -1);
  const e2 = settleCard(e1, { to: '2026-05-01', fx: FX }).card;
  assert.equal(e2.model.off['welfare.stability'], -2);
  assert.equal(e2.model.off['welfare.socialServices'], -2);
  assert.equal(e2.model.off['welfare.education'], -1);
  const e9 = settleCard(e2, { to: '2027-05-01', fx: FX }).card;
  assert.equal(e9.model.off['welfare.stability'], -2);
  assert.equal(econView(e9, { fx: FX, gameDate: '2027-05-01' }).card.welfare.stability, 'inadequate');
  // ozet
  assert.equal(e1.model.last.date, '2026-04-01');
  assert.deepEqual(e1.model.last.d['welfare.stability'], ['moderate', 'low']);
});

// ---------------------------------------------------------------- 30 x 1 gun = 1 x 30 gun

function compare(a, b, label, n) {
  assert.ok(Math.abs(a.econ.budget - b.econ.budget) <= 1, `${label} kasa ${a.econ.budget} ${b.econ.budget}`);
  for (const k of ['gdp']) assert.ok(rel(a.econ[k], b.econ[k]) < 1e-6, `${label} ${k}: ${a.econ[k]} ${b.econ[k]}`);
  assert.ok(rel(a.model.price, b.model.price) < 1e-6, `${label} fiyat: ${a.model.price} ${b.model.price}`);
  for (const k of ['population', 'laborForce', 'employed', 'unemployed', 'subsistence']) {
    // kisi sayisi tam sayidir: gun gun islemede her gun en cok yarim kisilik yuvarlama farki
    assert.ok(Math.abs(a.econ[k] - b.econ[k]) <= n / 2 + 1, `${label} ${k}: ${a.econ[k]} ${b.econ[k]} (gunluk tam sayi yuvarlamasi)`);
  }
  assert.deepEqual(a.model.off, b.model.off, `${label} kaymalar`);
  assert.deepEqual(a.loans, b.loans, `${label} kalemler`);
  for (const s of ['welfare', 'health']) assert.deepEqual(a[s], b[s]);
}

test('30 kez +1 gun ile bir kez +1 ay ayni sonucu verir (ay basi, vade, sonen sok, tesis)', () => {
  const fx = applyShock(FX, 'TRY', -25, '2026-03-10');
  const state = { items: [
    { id: 'f1', type: 'marker', economy: { kind: 'mine', owner: 'TUR', income: 1e8, upkeep: 2e7, effects: [{ section: 'econ', key: 'gdp', amount: 1e10 }] } },
    { id: 'f2', type: 'marker', economy: { kind: 'factory', owner: 'TUR', income: 0, upkeep: 3e7, effects: [{ section: 'econ', key: 'inflation', amount: 2 }] } },
  ] };
  const base = richCard();
  base.settledThrough = '2026-03-15';
  const o = open(base, { fx: FX, gameDate: '2026-03-15', state });
  o.econ.inflation = 80; // bant degisir: ay basinda kayma
  o.econ.interestRate = 40;
  o.econ.tariff = 15;
  const card = deepFreeze(o);
  const ctx = { fx, state };
  for (const [to, n] of [['2026-04-14', 30], ['2026-05-20', 66]]) {
    const once = settleCard(card, { ...ctx, to }).card;
    let daily = card;
    for (let i = 1; i <= n; i++) daily = settleCard(daily, { ...ctx, to: addDays('2026-03-15', i) }).card;
    compare(daily, once, `${n} gun`, n);
    // iki parca (ay sonu ve ay ortasi)
    const half = settleCard(settleCard(card, { ...ctx, to: '2026-04-01' }).card, { ...ctx, to }).card;
    compare(half, once, `${n} gun iki parca`, 2);
    assert.ok(once.model.off && once.model.off['welfare.stability'] < 0, 'ay basinda istikrar indi');
    assert.equal(once.loans.some((l) => l.k === 'a1b9'), false, 'vadesi gelen kalem kapandi');
  }
});

// ---------------------------------------------------------------- 10 yillik benzetim

test('10 yil sabit girdi: degerler sinirli, enflasyon isareti en cok bir kez degisir, kayma +-2 de durur', () => {
  for (const [shock, pi, i] of [[-30, 15, 40], [20, -2, 5], [-60, 40, 10], [0, 3, 3]]) {
    const fx = shock ? applyShock(FX, 'TRY', shock, D) : FX;
    const o = open(richCard(), { fx: FX, gameDate: D });
    o.econ.inflation = pi;
    o.econ.interestRate = i;
    let c = o;
    const signs = [];
    let to = D;
    for (let m = 0; m < 120; m++) {
      to = addDays(to, 31 - (m % 3));
      const r = settleCard(c, { to, fx });
      assert.ok(r && r.card, `${m}. ay islenmedi: ${JSON.stringify(r)}`);
      c = r.card;
      const v = econView(c, { fx, gameDate: to });
      const e = v.card.econ;
      for (const k of ['gdp', 'budget', 'population', 'inflation', 'gdpGrowth', 'unemployed']) {
        assert.ok(Number.isFinite(e[k]) && Math.abs(e[k]) < 1e15, `${k} ${e[k]}`);
      }
      assert.ok(c.model.price >= 1e-3 && c.model.price <= 1e9);
      for (const x of Object.values(c.model.off || {})) assert.ok(Math.abs(x) <= 2);
      const s = Math.sign(e.inflation);
      if (s && signs.at(-1) !== s) signs.push(s);
      assert.ok(Object.keys(c.model.last ? c.model.last.d : {}).length <= LAST_MAX);
    }
    assert.ok(signs.length <= 2, `enflasyon isareti ${signs.length - 1} kez degisti`);
  }
});

// ---------------------------------------------------------------- ozet ve girdi

test('model.last: tarih ve degisen alanlar (en cok 12); girdi degismez', () => {
  const card = deepFreeze(open(richCard(), { fx: FX, gameDate: D }));
  const before = JSON.stringify(card);
  const r = settleCard(card, { to: '2026-05-01', fx: FX });
  assert.equal(JSON.stringify(card), before);
  const last = r.card.model.last;
  assert.equal(last.date, '2026-05-01');
  assert.ok(Object.keys(last.d).length <= LAST_MAX);
  assert.deepEqual(last.d['econ.gdp'], [1.2e12, r.card.econ.gdp]);
  assert.deepEqual(last.d['econ.budget'], [5e11, r.card.econ.budget]);
  assert.deepEqual(Object.keys(last.d).slice(0, 3), ['econ.budget', 'econ.gdp', 'econ.population']);
  // anahtar sirasi SPEC 2.5
  const keys = Object.keys(r.card);
  const order = ['id', 'currency', 'econ', 'welfare', 'health', 'baseIncome', 'baseExpense', 'loans', 'settledThrough', 'settleCarry', 'ledger', 'model', 'track']; // track: SPEC-v44 3.1
  assert.deepEqual(keys, order.filter((k) => keys.includes(k)));
});

// ---------------------------------------------------------------- olcum

// SPEC 14.16 olcumu test/basarim/v39-zaman-basarim.test.js'te: npm test'in seri asamasi (paralel takimin yuku duvar saatini sisirir).
