// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v39 Asama 2, zaman katmaninin sunucu yolu (4.6, 4.5):
// oyun tarihi ilerleyince bagli ekonomisi acik ya da borc kalemli kart shared/econ-time.js settleCard'dan gecer (kasa, kalem faizi ve
// vadesi, GSYIH, fiyat, dereceler); oteki kartlar bugunku yoldan (kabul 8, altin test). Tarih, kartlar, kasa, defter ve kalemler tek
// geri al adimi; tarih geri giderken degisiklik yok; 3660 gun tavani; kuru eksik kalem; ownerMonthly'nin model ve kalem dali.
// Olcum (kabul 16) test/basarim/v39-zaman-basarim.test.js'te. Butun kurlar ve tutarlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { ownerMonthly, settleAmount, pending, isLinkedCard } from '../../shared/economy.js';
import { econView } from '../../shared/econ-link.js';
import { settleTogether } from '../../shared/econ-time.js';
import { normalizeGov } from '../../shared/gov.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ser = (s) => JSON.stringify(s);
const TAB = 'sekmeAnahtari_v39zsn01';
const pt = (lng = 30, lat = 39) => ({ type: 'Point', coordinates: [lng, lat] });

function scene(date = '2026-02-28') {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Zaman', admin });
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { ctx = {} } = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = () => act('history:undo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  const setDate = (d) => act('session:update', { patch: { settings: { gameDate: d } } });
  setDate(date);
  const layer = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const facility = (economy) => act('item:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(), title: 'Tesis', economy } }).data.item;
  return { s, admin, act, undo, setDate, facility };
}

// SPEC 4.8: TRY, kur 40, 100.000 USD %6, model acik
function turkey(c, { model = true, extra = {} } = {}) {
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { budget: 1e7, inflation: 20, interestRate: 45, gdp: 1.2e12, gdpGrowth: 3 }, baseIncome: 5e6, baseExpense: 4e6, ...extra } });
  c.act('fx:update', { rates: { TRY: 40 } });
  const k = c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 100000, rate: 6 } }).data.k;
  if (model) c.act('gov:model', { id: 'TUR', action: 'on' });
  return k;
}

test('4.8: tarih +1 takvim ayi: kasadan dis faiz duser, defter satirinda src.fxi 25.000; kalem kartta kalir; settleCard ile ayni sonuc', () => {
  const c = scene();
  turkey(c);
  c.act('fx:update', { shock: { code: 'TRY', pct: -20 } }); // 40 -> 50
  const card0 = c.s.govs.TUR;
  // SPEC-v40 E-08: kur ay basinda (1 Mart) enflasyon farkiyla kayar; ekonomi 28 Subat'ta acildi, bir gunluk fark. Faiz o ayin kuruyla.
  const fx0 = c.s.settings.fx;
  const want = settleTogether([{ id: 'TUR', card: card0, contribs: null, facilityNets: [] }], { to: '2026-03-31', fx: fx0 }).results.get('TUR');
  const r = c.setDate('2026-03-31');
  const rate = c.s.settings.fx.rates.TRY.perUsd;
  assert.ok(rate > 50 && rate < 50.04, `kur ${rate}`);
  const card = c.s.govs.TUR;
  const row = card.ledger.at(-1);
  assert.ok(Math.abs(row.src.fxi - 500 * rate) <= 1, 'dis faiz 100.000 x %6 / 12 x kur');
  assert.equal(row.date, '2026-03-31');
  assert.equal(row.days, 31);
  assert.deepEqual(r.data.settle.settled, [{ id: 'TUR', amount: row.amount, days: 31 }]);
  assert.equal(card.econ.budget, 1e7 + row.amount);
  assert.deepEqual(card.loans.map((l) => l.amount), [100000], 'vadesiz kalem kalir');
  assert.equal(card.settledThrough, '2026-03-31');
  const { updatedAt: _a, ...got } = card; // eslint-disable-line no-unused-vars
  const { updatedAt: _b, ...exp } = normalizeGov(want.card, 'TUR'); // eslint-disable-line no-unused-vars
  assert.deepEqual(got, exp, 'sunucu settleTogether sonucunu yazar');
  assert.ok(card.econ.gdp > 1.2e12, 'model acik: GSYIH buyur');
  assert.ok(card.model.price > 1, 'fiyat endeksi buyur');
  assert.equal(card.model.last.date, '2026-03-31', 'tarih ilerleme ozeti');
});

test('tarih ilerletme tek geri al adimi: tarih, kartlar, kasa, defter, kalemler (vade) birlikte doner', () => {
  const c = scene();
  turkey(c);
  const k = c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 1000, rate: 5, due: '2026-03-15' } }).data.k;
  const before = ser({ govs: c.s.govs, settings: c.s.settings });
  c.setDate('2026-03-31');
  const card = c.s.govs.TUR;
  assert.ok(!card.loans.some((l) => l.k === k), 'vadesi gelen kalem silindi');
  const due = card.ledger.find((x) => x.loan && x.loan.kind === 'due');
  const perUsd = c.s.settings.fx.rates.TRY.perUsd; // 1 Mart'ta enflasyon farkiyla kaymis kur (SPEC-v40 E-08)
  assert.ok(perUsd > 40 && perUsd < 40.03);
  assert.deepEqual(due, { date: '2026-03-15', amount: -Math.round(1000 * perUsd), loan: { k, kind: 'due', cur: 'USD', amt: 1000, perUsd } });
  c.undo();
  assert.equal(ser({ govs: c.s.govs, settings: c.s.settings }), before, 'geri al hepsini birlikte dondurur');
});

test('tarih geri giderken degisiklik yok; 3660 gun tavaninda kart atlanir (tarih) ya da islem reddedilir (gov:settle)', () => {
  const c = scene('2026-06-01');
  turkey(c);
  const cards = ser(c.s.govs);
  const r = c.setDate('2026-05-01');
  assert.equal(ser(c.s.govs), cards, 'tarih geri: kartlar ayni');
  assert.equal(r.data.settle, undefined);
  c.setDate('2026-06-01');
  assert.equal(ser(c.s.govs), cards, 'islenmis gune donmek de degistirmez');
  const far = c.setDate('2036-06-10');
  assert.deepEqual(far.data.settle.skipped, ['TUR'], '3660 gunu asan bagli kart atlanir');
  assert.equal(c.s.govs.TUR.settledThrough, '2026-06-01');
  let err = null;
  try { c.act('gov:settle', { through: '2036-06-10' }); } catch (e) { err = e; }
  assert.ok(err && /3660/.test(err.message) && /3660/.test(err.messageEn), 'elle islemede tum islem reddedilir');
});

test('kabul 8 (altin test): model kapali ve kalemsiz kart bugunku yoldan; tutar, satir ve artik settleAmount(ownerMonthly) ile ayni', () => {
  const c = scene('2026-01-31');
  c.act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 1000 }, baseIncome: 1000.37, baseExpense: 333.11 } });
  c.facility({ kind: 'mine', owner: 'BWA', income: 77.7, upkeep: 12 });
  let carry = 0;
  let budget = 1000;
  let from = '2026-01-31';
  for (const to of ['2026-02-03', '2026-02-28', '2026-03-17', '2026-05-01', '2027-01-09']) {
    const monthly = ownerMonthly(c.s, 'BWA');
    assert.equal(monthly, 1000.37 - 333.11 + 77.7 - 12);
    const want = settleAmount(monthly, from, to, carry);
    c.setDate(to);
    const card = c.s.govs.BWA;
    budget += want.amount;
    assert.equal(card.econ.budget, budget, to);
    assert.deepEqual(card.ledger.at(-1), { date: to, amount: want.amount, days: Math.round((Date.parse(to) - Date.parse(from)) / 864e5) }, `${to}: satirda src yok`);
    assert.equal(card.settleCarry, want.carry || undefined);
    ({ carry } = want);
    from = to;
  }
  assert.equal(isLinkedCard(c.s.govs.BWA), false);
});

test('kalemli kart (model kapali): dis faiz kasadan; gelir, gider ve tesis dokumu; kuru eksik kalem islenmez ve sonucta bildirilir', () => {
  const c = scene();
  turkey(c, { model: false });
  const kx = c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'XDR', amount: 500, rate: 10, due: '2026-03-10' } }).data.k;
  assert.equal(c.s.settings.fx.rates.XDR, undefined, 'XDR kaynakta yok: kur yok');
  const r = c.setDate('2026-03-31');
  const card = c.s.govs.TUR;
  const row = card.ledger.at(-1);
  // 31 gun = tam Mart: gelir 5 Mn, gider 4 Mn, dis faiz 500 USD x 40 = 20.000
  assert.deepEqual(row.src, { inc: 5e6, exp: 4e6, fxi: 20000 });
  assert.equal(row.amount, 5e6 - 4e6 - 20000);
  assert.deepEqual(r.data.settle.skippedLoans, [{ id: 'TUR', k: [kx] }]);
  assert.ok(card.loans.some((l) => l.k === kx), 'kuru eksik kalem vadede silinmez');
  // elle isleme (gov:settle) de ayni yoldan
  c.setDate('2026-04-30');
  assert.equal(c.s.govs.TUR.ledger.at(-1).src.fxi, 20000);
});

test('ownerMonthly: model ve kalem dali econView aylik netine esit; view verilmezse ya da kart bagli degilse bugunku formul', () => {
  const c = scene();
  turkey(c);
  c.facility({ kind: 'port', owner: 'TUR', income: 1000, upkeep: 100 });
  const card = c.s.govs.TUR;
  const v = econView(card, { fx: c.s.settings.fx, gameDate: c.s.settings.gameDate, state: c.s });
  assert.equal(ownerMonthly(c.s, 'TUR', econView), v.money.monthly);
  assert.equal(v.money.parts.fxi, 20000, 'dis faiz netten duser');
  assert.notEqual(v.money.monthly, 5e6 - 4e6 + 900, 'bagli kartin neti bugunku formulden farkli');
  assert.equal(ownerMonthly(c.s, 'TUR'), 5e6 - 4e6 + 900, 'view yok: bugunku formul');
  assert.equal(pending(c.s, 'TUR', '2026-03-31', econView).monthly, v.money.monthly);
  // bagli olmayan kart: view verilse de bugunku yol
  c.act('gov:update', { id: 'BWA', patch: { currency: 'Pula', baseIncome: 10, baseExpense: 4 } });
  assert.equal(ownerMonthly(c.s, 'BWA', econView), 6);
});
