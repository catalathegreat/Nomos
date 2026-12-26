// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v39 Asama 2, ana oturumun kararlari K-A..K-F:
// kur tohumlamasi (K-A), kur ayari ile kur sokunun ayrimi (K-B), para alanlarinin 1e21 siniri (K-C), olcum tavanlari (K-D,
// test/basarim/v39-zaman-basarim.test.js), resmi sabit kur baglari (K-E) ve borc kaleminin silinmesi (K-F). Butun kurlar ve tutarlar
// komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { seedRate, currencyByCode, CURRENCIES, PEGS, FX_PEG_SOURCE } from '../../shared/currencies.js';
import { normalizeGov, GOV_LIMITS, numberLimit } from '../../shared/gov.js';
import { calibrateRate, applyShock, depreciation, normalizeFx } from '../../shared/fx.js';
import { econView } from '../../shared/econ-link.js';
import { settleCard } from '../../shared/econ-time.js';
import { presetValues } from '../../shared/gov-units.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ser = (s) => JSON.stringify(s);
const TAB = 'sekmeAnahtari_v39kar01';
const D = '2026-03-01';

function scene({ date = D } = {}) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Kararlar', admin });
  const d1 = makeProfile({ username: 'turkiye', displayName: 'Türkiye Heyeti', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(d1);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { by = admin, ctx = {} } = {}) => {
    const before = by.role === 'admin' ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    if (before) history.record(s, { profile: by, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = () => act('history:undo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  if (date) act('session:update', { patch: { settings: { gameDate: date } } });
  return { s, admin, d1, act, undo };
}

function rejects(s, fn, re) {
  const before = ser(s);
  let err = null;
  try { fn(); } catch (e) { err = e; }
  assert.ok(err, 'islem reddedilmeliydi');
  assert.ok(err.message && err.messageEn && err.message !== err.messageEn, 'iki dilli hata');
  assert.ok(!/\u2014/.test(err.message + err.messageEn), 'em dash yok');
  if (re) assert.match(`${err.message} | ${err.messageEn}`, re);
  assert.equal(ser(s), before, 'reddedilen islem oturumu degistirmez');
  return err;
}

// ---------------------------------------------------------------- K-A

test('K-A: kart parasi kod secilince kur yoksa tohumlanir; kodu baska kartin kullanmasina bakilmaz; eski serbest ad koda cevrilince de', () => {
  const c = scene();
  // v38 kaydinda serbest metinle yazilmis "EUR" kodu (tohumlanmamis); baska bir kart EUR secince kur gelir
  c.s.govs = { FRA: normalizeGov({ id: 'FRA', currency: 'EUR', econ: { gdp: 1 } }) };
  c.act('gov:update', { id: 'DEU', patch: { currency: 'EUR', econ: { gdp: 2 } } });
  assert.equal(c.s.settings.fx.rates.EUR.perUsd, seedRate('EUR'), 'EUR baska kartta kullanilsa da kuru yoktu: tohumlandi');
  // Kriz Masasi kuru siler; ayni kod yeniden secilince (baska kart) yine tohumlanir
  c.act('fx:update', { rates: { EUR: null } });
  c.act('gov:update', { id: 'ITA', patch: { currency: 'EUR', econ: { gdp: 3 } } });
  assert.equal(c.s.settings.fx.rates.EUR.perUsd, seedRate('EUR'));
  // kur varsa dokunulmaz (Kriz Masasinin kuru kalir)
  c.act('fx:update', { rates: { EUR: 0.95 } });
  c.act('gov:update', { id: 'ESP', patch: { currency: 'EUR', econ: { gdp: 4 } } });
  assert.equal(c.s.settings.fx.rates.EUR.perUsd, 0.95);
  // eski serbest ad koda cevrilince ("Rand" -> ZAR) ayni kural
  c.act('gov:update', { id: 'ZAF', patch: { currency: 'Rand', econ: { gdp: 5 } } });
  assert.equal(c.s.settings.fx.rates.ZAR, undefined, 'serbest ad tohumlamaz');
  const r = c.act('gov:update', { id: 'ZAF', patch: { currency: 'ZAR' } });
  assert.equal(c.s.settings.fx.rates.ZAR.perUsd, seedRate('ZAR'));
  assert.equal(r.changed.session, true);
  // para degismeyen yazim tohumlamaz (silinen kur geri gelmez)
  c.act('fx:update', { rates: { ZAR: null } });
  c.act('gov:update', { id: 'ZAF', patch: { econ: { gdp: 6 } } });
  assert.equal(c.s.settings.fx.rates.ZAR, undefined);
  // tek geri al adimi: kart ve kur birlikte
  const before = ser({ govs: c.s.govs, settings: c.s.settings });
  c.act('gov:update', { id: 'ZAF', patch: { currency: 'BWP' } });
  assert.ok(c.s.settings.fx.rates.BWP);
  c.undo();
  assert.equal(ser({ govs: c.s.govs, settings: c.s.settings }), before);
});

test('K-A: borc kalemi parasi secilince kur yoksa tohumlanir (baska kartta kullanilsa da)', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { budget: 1e7 } } });
  c.s.govs = { ...c.s.govs, GBR: normalizeGov({ id: 'GBR', currency: 'GBP', econ: { gdp: 1 } }) };
  assert.equal(c.s.settings.fx.rates.GBP, undefined);
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'GBP', amount: 1000 } });
  assert.equal(c.s.settings.fx.rates.GBP.perUsd, seedRate('GBP'));
});

// ---------------------------------------------------------------- K-B

test('K-B: kuru belirle (rates) ve cift ayari kalibrasyondur: ref yeni kura cekilir, ekonomiye sok yansimaz; yalniz shock soktur', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { inflation: 20, interestRate: 45, gdp: 1.2e12, exports: 1e11, imports: 2e11 } } });
  const seeded = seedRate('TRY');
  // tohumdan sonra senaryo kuru (inceleme B): sok sayilmaz
  c.act('fx:update', { rates: { TRY: 40 } });
  assert.deepEqual(c.s.settings.fx.rates.TRY, { perUsd: 40, ref: 40, refAt: D, was: seeded });
  assert.equal(depreciation(c.s.settings.fx, 'TRY', D), 0, 'deger kaybi yok');
  c.act('gov:model', { id: 'TUR', action: 'on' });
  const view0 = econView(c.s.govs.TUR, { fx: c.s.settings.fx, gameDate: D, state: c.s });
  assert.equal(view0.card.econ.inflation, 20, 'acilista enflasyon ayni');
  // kur ayari: 40 -> 50 (sessiz): enflasyon, ihracat, ithalat degismez
  c.act('fx:update', { rates: { TRY: 50 } });
  assert.deepEqual(c.s.settings.fx.rates.TRY, { perUsd: 50, ref: 50, refAt: D, was: 40 });
  const v1 = econView(c.s.govs.TUR, { fx: c.s.settings.fx, gameDate: D, state: c.s });
  assert.equal(v1.card.econ.inflation, 20);
  assert.equal(v1.card.econ.exports, 1e11);
  assert.equal(v1.card.econ.imports, 2e11);
  // kur soku -%20: 50 -> 62,5; enflasyon +6 puan (B3), ihracat x1,08 (B4), ithalat x0,94 (B5)
  c.act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  assert.deepEqual(c.s.settings.fx.rates.TRY, { perUsd: 62.5, ref: 50, refAt: D, was: 50 });
  const v2 = econView(c.s.govs.TUR, { fx: c.s.settings.fx, gameDate: D, state: c.s });
  assert.equal(v2.card.econ.inflation, 26);
  assert.ok(Math.abs(v2.card.econ.exports - 1.08e11) < 1);
  assert.ok(Math.abs(v2.card.econ.imports - 1.88e11) < 1);
  // sonmekte olan soktan sonra kur ayari sok payini da bitirir (ref = yeni kur)
  c.act('fx:update', { rates: { TRY: 60 } });
  assert.equal(depreciation(c.s.settings.fx, 'TRY', D), 0);
  assert.equal(econView(c.s.govs.TUR, { fx: c.s.settings.fx, gameDate: D, state: c.s }).card.econ.inflation, 20);
  // cift ayari "1 TRY = 0,02 USD" da kalibrasyondur: TRY oynar (perUsd = 1 / 0,02 = 50), sok yok
  c.act('fx:update', { pair: { a: 'TRY', b: 'USD', x: 0.02 } });
  assert.deepEqual(c.s.settings.fx.rates.TRY, { perUsd: 50, ref: 50, refAt: D, was: 60 });
  assert.equal(depreciation(c.s.settings.fx, 'TRY', D), 0);
});

test('K-B: borc yuku (B1, B2) her durumda guncel kurla; saf islev calibrateRate ilk yazimda yalniz perUsd', () => {
  const fx0 = normalizeFx({ rates: { TRY: { perUsd: 40 } } });
  const card = { id: 'TUR', currency: 'TRY', loans: [{ k: 'abcd', cur: 'USD', amount: 100000, rate: 6 }] };
  const a = econView(card, { fx: calibrateRate(fx0, 'TRY', 50, D), gameDate: D });
  const b = econView(card, { fx: applyShock(fx0, 'TRY', -20, D), gameDate: D });
  assert.equal(a.loans[0].local, 5_000_000);
  assert.equal(b.loans[0].local, 5_000_000);
  assert.equal(a.calc.extInterest, 25_000);
  assert.equal(b.calc.extInterest, 25_000);
  assert.deepEqual(calibrateRate(null, 'EUR', 0.9, D), { rates: { EUR: { perUsd: 0.9 } } });
  assert.equal(calibrateRate(fx0, 'USD', 2, D), null);
  assert.equal(calibrateRate(fx0, 'TRY', 0, D), null);
});

// ---------------------------------------------------------------- K-C

test('K-C: para alanlari 1e21e kadar (SPEC-v43: 1e18den yukseldi, Iran riyali) yazilir (GSYIH, kasa, borc kalemi, defter, taban gelir/gider); oteki turler 1e15te kalir', () => {
  assert.equal(GOV_LIMITS.money, 1e21);
  assert.equal(GOV_LIMITS.number, 1e15);
  assert.equal(numberLimit('money'), 1e21);
  assert.equal(numberLimit('percent'), 1e15);
  const g = normalizeGov({
    id: 'IDN', currency: 'IDR',
    econ: { gdp: 2.5e16, budget: -3e16, debt: 9.9e20, debtLimit: 1e21, population: 2e15, inflation: 2e15 },
    baseIncome: 2e15, baseExpense: 1.9e15,
    loans: [{ k: 'abcd', cur: 'IDR', amount: 5e17 }],
    ledger: [{ date: D, amount: 4e16, src: { inc: 2e16, fxi: 3e15 } }, { date: D, amount: 1e21 }],
    model: { v: 1, anc: { gdp: 2.5e16, wage: 5e15, i: 2e15 } },
    prev: { 'econ.gdp': 2e16 },
  });
  assert.deepEqual(g.econ, { gdp: 2.5e16, budget: -3e16, debt: 9.9e20 }, 'kisi ve yuzde 1e15te kalir; para 1e21 haric');
  assert.equal(g.baseIncome, 2e15);
  assert.equal(g.baseExpense, 1.9e15);
  assert.deepEqual(g.loans, [{ k: 'abcd', cur: 'IDR', amount: 5e17 }]);
  assert.deepEqual(g.ledger, [{ date: D, amount: 4e16, src: { inc: 2e16, fxi: 3e15 } }]);
  assert.deepEqual(g.model.anc, { gdp: 2.5e16, wage: 5e15 });
  assert.deepEqual(g.prev, { 'econ.gdp': 2e16 });
  // eski kayit (1e15 altinda) bayt bayt ayni
  const old = { id: 'BWA', currency: 'Pula', econ: { gdp: 1.9e8, budget: 1.2e7 }, baseIncome: 5, ledger: [{ date: D, amount: 3, days: 2 }] };
  assert.equal(ser(normalizeGov(old)), ser(old));
});

test('K-C: sunucu islemleri yuksek degerli parada gercek buyuklukleri kabul eder; ekonomi ve zaman katmani hesaplar', () => {
  const c = scene();
  c.act('gov:update', { id: 'IDN', patch: { currency: 'IDR', econ: { gdp: 2.5e16, gdpGrowth: 5, inflation: 3, budget: 5e15, population: 2.8e8 }, baseIncome: 2.3e14, baseExpense: 2e14 } });
  assert.equal(c.s.govs.IDN.econ.gdp, 2.5e16);
  c.act('gov:ledger', { id: 'IDN', amount: 5e16 });
  assert.equal(c.s.govs.IDN.econ.budget, 5.5e16);
  c.act('gov:loan', { id: 'IDN', action: 'take', loan: { cur: 'USD', amount: 2e9, rate: 4 } });
  assert.equal(c.s.govs.IDN.econ.budget, 5.5e16 + 2e9 * c.s.settings.fx.rates.IDR.perUsd, 'tohumlanan kur (6 anlamli basamak)');
  c.act('gov:update', { id: 'IDN', patch: { baseIncome: 2e15 } });
  assert.equal(c.s.govs.IDN.baseIncome, 2e15);
  rejects(c.s, () => c.act('gov:update', { id: 'IDN', patch: { baseIncome: 1e21 } }));
  c.act('gov:model', { id: 'IDN', action: 'on' });
  assert.equal(c.s.govs.IDN.model.anc.gdp, 2.5e16, 'capa yuksek GSYIH');
  const v = econView(c.s.govs.IDN, { fx: c.s.settings.fx, gameDate: D, state: c.s });
  assert.ok(v.calc.gdpPerCapitaUsd > 4000 && v.calc.gdpPerCapitaUsd < 6000, 'kisi basi USD hesaplanir');
  const r = settleCard(c.s.govs.IDN, { to: '2027-03-01', fx: c.s.settings.fx });
  assert.ok(r.card.econ.gdp > 2.5e16, 'GSYIH buyur (sinirda takilmaz)');
  // hazir cipler: IDR'de GSYIH hazirlari cip olur
  assert.equal(presetValues('econ.gdp', { econ: { population: 2.8e8 } }, { perUsd: seedRate('IDR') }).values.length, 3);
  assert.equal(presetValues('econ.inflation', {}).values.length, 5, 'para disi hazirlar degismez');
});

// ---------------------------------------------------------------- K-E

test('K-E: resmi sabit kur baglari (PAB = USD, BTN = INR, FKP/GIP/SHP = GBP) baglarin kaynak kuruyla tohumlanir; CUC ve SVC listede yok', () => {
  assert.equal(seedRate('PAB'), 1);
  assert.equal(seedRate('BTN'), seedRate('INR'));
  for (const k of ['FKP', 'GIP', 'SHP']) assert.equal(seedRate(k), seedRate('GBP'), k);
  assert.equal(seedRate('KYD'), 0.82, 'KYD kaynakta kendi satiriyla');
  assert.equal(currencyByCode('KYD').peg, undefined);
  assert.deepEqual(Object.keys(PEGS).sort(), ['BTN', 'FKP', 'GIP', 'PAB', 'SHP']);
  for (const [code, p] of Object.entries(PEGS)) {
    assert.deepEqual(currencyByCode(code).peg, p, code);
    assert.equal(p.ratio, 1);
  }
  assert.match(FX_PEG_SOURCE, /sabit/);
  assert.match(FX_PEG_SOURCE, /peg/);
  assert.equal(currencyByCode('CUC'), null);
  assert.equal(currencyByCode('SVC'), null);
  assert.equal(CURRENCIES.filter((x) => x.peg).length, 5, 'bag yalniz bu bes parada');
  // tohum sunucuda da: Panama PAB secince 1:1
  const c = scene();
  c.act('gov:update', { id: 'PAN', patch: { currency: 'PAB', econ: { gdp: 1 } } });
  assert.deepEqual(c.s.settings.fx.rates.PAB, { perUsd: 1 });
  c.act('gov:update', { id: 'BTN', patch: { currency: 'BTN', econ: { gdp: 1 } } });
  assert.equal(c.s.settings.fx.rates.BTN.perUsd, seedRate('INR'));
});

// ---------------------------------------------------------------- K-F

test('K-F: gov:update kalemi silemez, tutar ve parayi degistiremez; gecersiz faiz ve vade hata verir (sessizce dusmez)', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { budget: 1e6 } } });
  const k1 = c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 100, rate: 5 } }).data.k;
  const k2 = c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'EUR', amount: 200 } }).data.k;
  const L1 = { k: k1, cur: 'USD', amount: 100, rate: 5 };
  const L2 = { k: k2, cur: 'EUR', amount: 200 };
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: [L1] } }), /silinemez|cannot be deleted/);
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: [] } }), /silinemez|cannot be deleted/);
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: null } }), /silinemez|cannot be deleted/);
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: [L1, { ...L2, amount: 1 }] } }), /tutar|amount/);
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: [L1, { ...L2, cur: 'GBP' }] } }));
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: [L1, L1, L2] } }), /iki kez|twice/);
  for (const rate of [200, -1, '5', NaN]) {
    rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: [{ ...L1, rate }, L2] } }), /Faiz|interest/);
  }
  for (const due of ['2031-02-30', 'yarin', 5]) {
    rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: [L1, { ...L2, due }] } }), /Vade|due date/);
  }
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: [L1, { ...L2, note: 5 }] } }));
  // gecerli: faiz, vade, alacakli ve not; sira kartin sirasi (yamada ters verilse de)
  c.act('gov:update', { id: 'TUR', patch: { loans: [{ ...L2, rate: 3.5, due: '2030-01-01', from: 'Eurobond' }, { ...L1, rate: null, note: 'Liman' }] } });
  assert.deepEqual(c.s.govs.TUR.loans, [{ k: k1, cur: 'USD', amount: 100, note: 'Liman' }, { k: k2, cur: 'EUR', amount: 200, rate: 3.5, due: '2030-01-01', from: 'Eurobond' }]);
  // kalemsiz kartta null yama hicbir sey yazmaz
  c.act('gov:update', { id: 'ZAF', patch: { currency: 'ZAR' } });
  assert.equal(c.act('gov:update', { id: 'ZAF', patch: { loans: null } }).readOnly, true);
});

test('K-F: gov:loan remove ("Kaydı sil": kasaya dokunmaz) kalemi siler; defter ve kasa ayni; tek geri al; delege cagiramaz', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { budget: 1e6 } } });
  c.act('fx:update', { rates: { TRY: 40 } });
  const k1 = c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 100 } }).data.k;
  const k2 = c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 50 } }).data.k;
  const budget = c.s.govs.TUR.econ.budget;
  const ledger = ser(c.s.govs.TUR.ledger);
  rejects(c.s, () => c.act('gov:loan', { id: 'TUR', action: 'remove', k: k1 }, { by: c.d1 }));
  rejects(c.s, () => c.act('gov:loan', { id: 'TUR', action: 'remove', k: 'zzzz' }), /bulunamadı|not found/);
  rejects(c.s, () => c.act('gov:loan', { id: 'TUR', action: 'remove' }), /bulunamadı|not found/);
  const before = ser(c.s.govs);
  const r = c.act('gov:loan', { id: 'TUR', action: 'remove', k: k1 });
  assert.equal(r.data.k, k1);
  assert.deepEqual(c.s.govs.TUR.loans.map((l) => l.k), [k2]);
  assert.equal(c.s.govs.TUR.econ.budget, budget, 'kasa ayni');
  assert.equal(ser(c.s.govs.TUR.ledger), ledger, 'defter ayni');
  c.undo();
  assert.equal(ser(c.s.govs), before, 'tek geri al adimi');
  // kisa bicim { remove: k } ve son kalem silinince alan kalkar
  c.act('gov:loan', { id: 'TUR', remove: k1 });
  c.act('gov:loan', { id: 'TUR', action: 'remove', k: k2 });
  assert.equal('loans' in c.s.govs.TUR, false);
});

test('K-C ve K-A eski kayitla: v38 kart ve oturum bayt bayt ayni yuklenir', () => {
  const c = scene({ date: null });
  c.act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { gdp: 1.9e8, debt: 2.5e7 }, baseIncome: 10, baseExpense: 4 } });
  delete c.s.settings.fx;
  const text = ser(c.s);
  assert.equal(ser(upgradeSession(JSON.parse(text), () => {})), text);
});
