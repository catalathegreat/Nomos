// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v39 asama 1, sunucu: fx:update, gov:loan, gov:model,
// gov:update kur tohumlamasi ve loans/model yamasi, session:update icindeki fx reddi, yetki, reddedilen istegin oturumu bayt bayt
// ayni birakmasi ve her yazimin tek geri al adimi olmasi. Butun kurlar ve tutarlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile, OP_KINDS } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory, historyClass } from '../../server/undo.js';
import { seedRate } from '../../shared/currencies.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ser = (s) => JSON.stringify(s);
const TAB = 'sekmeAnahtari_v39sun01';

function scene({ date = '2026-03-01' } = {}) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Kur Krizi', admin });
  const d1 = makeProfile({ username: 'turkiye', displayName: 'Türkiye Heyeti', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const obs = makeProfile({ username: 'basin', displayName: 'Basın', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d1, obs);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { by = admin, ctx = {} } = {}) => {
    const before = by.role === 'admin' ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    if (before) history.record(s, { profile: by, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = () => act('history:undo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  const redo = () => act('history:redo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  if (date) act('session:update', { patch: { settings: { gameDate: date } } });
  return { s, admin, d1, obs, act, undo, redo };
}

function rejects(s, fn, re) {
  const before = ser(s);
  let err = null;
  try { fn(); } catch (e) { err = e; }
  assert.ok(err, 'islem reddedilmeliydi');
  assert.ok(typeof err.message === 'string' && typeof err.messageEn === 'string' && err.message && err.messageEn, 'iki dilli hata');
  assert.notEqual(err.message, err.messageEn);
  assert.ok(!/\u2014/.test(err.message + err.messageEn), 'em dash yok');
  if (re) assert.match(`${err.message} | ${err.messageEn}`, re);
  assert.equal(ser(s), before, 'reddedilen islem oturumu degistirmez');
  return err;
}

// Turkiye karti: TRY, kur 40 (yeni denge), kasa 10 Mn
function turkey(ctx, extra = {}) {
  ctx.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { budget: 10_000_000, inflation: 20, interestRate: 45, gdp: 1.2e12 }, baseIncome: 5e6, baseExpense: 4e6, ...extra } });
  ctx.act('fx:update', { rates: { TRY: 40 } });
  ctx.act('fx:update', { rebase: 'TRY' });
  return ctx.s.govs.TUR;
}

// ---------------------------------------------------------------- tablo ve yetki

test('yeni islemler kayitli, yalniz Kriz Masasi, geri al sinifi undo; delege ve gozlemci reddedilir', () => {
  for (const k of ['fx:update', 'gov:loan', 'gov:model']) {
    assert.ok(OP_KINDS.includes(k), k);
    assert.equal(historyClass(k), 'undo', k);
  }
  const c = scene();
  turkey(c);
  for (const by of [c.d1, c.obs]) {
    rejects(c.s, () => c.act('fx:update', { rates: { EUR: 0.9 } }, { by }));
    rejects(c.s, () => c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 5 } }, { by }));
    rejects(c.s, () => c.act('gov:model', { id: 'TUR', action: 'on' }, { by }));
  }
});

// ---------------------------------------------------------------- tohumlama (2.3.2)

// Asama 2 (ana oturum karari K-A) ile bilincli guncellendi: kur yoksa kod her secildiginde tohumlanir; kodu baska kartin kullanip
// kullanmadigina bakilmaz (eski oturumda serbest metinle yazilmis kodlar da kur alir). Kart parasi degismeyen yazimda tohum yok.
test('gov:update kod secince baslangic kuru ayni islemde yazilir; kur yoksa kod baska kartta kullanilsa da tohumlanir (K-A); tek geri al', () => {
  const c = scene();
  const res = c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { gdp: 1 } } });
  assert.equal(res.changed.session, true, 'ayarlar da yayinlanir');
  assert.deepEqual(c.s.settings.fx, { rates: { TRY: { perUsd: seedRate('TRY') } }, auto: ['TRY'] });
  assert.deepEqual(res.data.fx, c.s.settings.fx);
  // Kriz Masasi kuru siler; ayni kart baska alani degistirince tohum yok (para secilmedi)
  c.act('fx:update', { rates: { TRY: null } });
  assert.equal('fx' in c.s.settings, false, 'bos tablo yazilmaz');
  c.act('gov:update', { id: 'TUR', patch: { econ: { gdp: 3 } } });
  assert.equal('fx' in c.s.settings, false);
  // K-A: baska bir kart ayni kodu secince kur yoksa yine tohumlanir
  c.act('gov:update', { id: 'CYN', patch: { currency: 'TRY', econ: { gdp: 2 } } });
  assert.deepEqual(c.s.settings.fx, { rates: { TRY: { perUsd: seedRate('TRY') } }, auto: ['TRY'] }, 'kod komitede kullanilsa da kur yoksa tohumlanir');
  c.act('fx:update', { rates: { TRY: null } });
  // seed'i olmayan kod (XDR) ve eski serbest ad yazilmaz
  c.act('gov:update', { id: 'PAN', patch: { currency: 'XDR', econ: { gdp: 4 } } });
  c.act('gov:update', { id: 'ZAF', patch: { currency: 'Rand', econ: { gdp: 5 } } });
  assert.equal('fx' in c.s.settings, false);
  // tek geri al adimi: kart ve kur birlikte
  const c2 = scene();
  const before = ser(c2.s);
  c2.act('gov:update', { id: 'ZAF', patch: { currency: 'ZAR', econ: { gdp: 1 } } });
  assert.equal(c2.s.settings.fx.rates.ZAR.perUsd, seedRate('ZAR'));
  c2.undo();
  assert.equal(ser({ ...c2.s, rev: 0, updatedAt: 0, log: [] }), ser({ ...JSON.parse(before), rev: 0, updatedAt: 0, log: [] }), 'kart ve kur birlikte geri');
  c2.redo();
  assert.equal(c2.s.settings.fx.rates.ZAR.perUsd, seedRate('ZAR'));
  assert.equal(c2.s.govs.ZAF.currency, 'ZAR');
});

// ---------------------------------------------------------------- fx:update

// Asama 2 ile bilincli guncellendi: K-B (dogrudan kur ve cift ayari kalibrasyondur: ref = yeni kur) ve kartlar r.changed.govs'a
// eklenmez (delege gorunumleri server/realtime.js kur farkindan yeniden uretilir; test/v39-gizlilik.test.js sinar).
test('fx:update: dogrudan kur kalibrasyon (K-B), sok ref/refAt/was yazar; cift ayari, yeni denge; kartlara yazilmaz', () => {
  const c = scene();
  turkey(c);
  assert.deepEqual(c.s.settings.fx.rates.TRY, { perUsd: 40, ref: 40, refAt: '2026-03-01', was: seedRate('TRY') });
  // sok -%20: 40 / 0,8 = 50; ref eski kurla hesaplanan referans
  const r = c.act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  assert.deepEqual(c.s.settings.fx.rates.TRY, { perUsd: 50, ref: 40, refAt: '2026-03-01', was: 40 });
  assert.deepEqual([...r.changed.govs], [], 'kartlara yazilmaz; delege kopyalari realtime kur farkindan');
  assert.equal(r.changed.session, true);
  assert.deepEqual(r.data.codes, ['TRY']);
  // cift ayari "1 EUR = 55 TRY": EUR oynar (perUsd(EUR) = 50 / 55)
  c.act('fx:update', { pair: { a: 'EUR', b: 'TRY', x: 55 } });
  assert.equal(c.s.settings.fx.rates.EUR.perUsd, Number((50 / 55).toPrecision(6)));
  assert.equal(c.s.settings.fx.rates.TRY.perUsd, 50, 'sabit taraf oynamaz');
  // A USD ise B oynar
  c.act('fx:update', { pair: { a: 'USD', b: 'ZAR', x: 18.4 } });
  assert.equal(c.s.settings.fx.rates.ZAR.perUsd, 18.4);
  // yeni denge: ref = perUsd
  c.act('fx:update', { rebase: 'TRY' });
  assert.equal(c.s.settings.fx.rates.TRY.ref, 50);
  // kurgusal para: ekle (kuruyla), kur yaz, kullanilirken silinemez, sonra silinir (kuru da gider)
  c.act('fx:update', { custom: { add: { code: 'QZB', name: 'Zorbi', symbol: 'Z', perUsd: 12 } } });
  assert.deepEqual(c.s.settings.fx.custom, [{ code: 'QZB', name: 'Zorbi', symbol: 'Z' }]);
  assert.equal(c.s.settings.fx.rates.QZB.perUsd, 12);
  c.act('gov:update', { id: 'ZAF', patch: { currency: 'QZB' } });
  rejects(c.s, () => c.act('fx:update', { custom: { remove: 'QZB' } }), /kullanılıyor|used/);
  c.act('gov:update', { id: 'ZAF', patch: { currency: 'ZAR' } });
  c.act('fx:update', { custom: { remove: 'QZB' } });
  assert.equal('custom' in c.s.settings.fx, false);
  assert.equal('QZB' in c.s.settings.fx.rates, false);
  // degismeyen istek salt okunur
  const before = ser(c.s);
  const ro = c.act('fx:update', { rates: { TRY: 50 } });
  assert.equal(ro.readOnly, true);
  assert.equal(ser(c.s), before);
  assert.equal(c.act('fx:update', { rates: { GBP: null } }).readOnly, true, 'olmayan kuru silmek degisiklik degil');
});

test('fx:update dogrulama: reddedilen her istek oturumu bayt bayt ayni birakir', () => {
  const c = scene();
  turkey(c);
  rejects(c.s, () => c.act('fx:update', {}), /eksik|missing/);
  rejects(c.s, () => c.act('fx:update', { rates: 'x' }));
  rejects(c.s, () => c.act('fx:update', { rates: {} }));
  rejects(c.s, () => c.act('fx:update', { rates: { USD: 2 } }), /taban|base/);
  rejects(c.s, () => c.act('fx:update', { rates: { QQQ: 2 } }), /kodu|code/);
  rejects(c.s, () => c.act('fx:update', { rates: { try: 2 } }));
  for (const v of [0, -1, 1e-7, 2e9, '40', NaN, true]) rejects(c.s, () => c.act('fx:update', { rates: { TRY: v } }));
  rejects(c.s, () => c.act('fx:update', { shock: { code: 'USD', pct: -10 } }), /taban|base/);
  rejects(c.s, () => c.act('fx:update', { shock: { code: 'TRY', pct: -100 } }));
  rejects(c.s, () => c.act('fx:update', { shock: { code: 'TRY', pct: 0 } }));
  rejects(c.s, () => c.act('fx:update', { shock: { code: 'GBP', pct: -10 } }), /kur yok|no rate/);
  rejects(c.s, () => c.act('fx:update', { pair: { a: 'EUR', b: 'EUR', x: 1 } }));
  rejects(c.s, () => c.act('fx:update', { pair: { a: 'EUR', b: 'GBP', x: 1 } }), /GBP/);
  rejects(c.s, () => c.act('fx:update', { pair: { a: 'EUR', b: 'TRY', x: -1 } }));
  rejects(c.s, () => c.act('fx:update', { rebase: 'GBP' }), /kur yok|no rate/);
  rejects(c.s, () => c.act('fx:update', { custom: { add: { code: 'EUR', name: 'Sahte' } } }), /gerçek|real/);
  rejects(c.s, () => c.act('fx:update', { custom: { add: { code: 'QZB', name: '  ' } } }));
  rejects(c.s, () => c.act('fx:update', { custom: { add: { code: 'qzb', name: 'Zorbi' } } }));
  rejects(c.s, () => c.act('fx:update', { custom: { remove: 'QZB' } }), /bulunamadı|not found/);
  // bileşik istekte son parca hataliysa onceki parcalar da yazilmaz
  rejects(c.s, () => c.act('fx:update', { rates: { EUR: 0.9 }, shock: { code: 'USD', pct: 5 } }));
});

test('session:update icindeki fx reddedilir; oteki ayarlar fx tablosunu bozmaz', () => {
  const c = scene();
  turkey(c);
  rejects(c.s, () => c.act('session:update', { patch: { settings: { fx: { rates: { TRY: { perUsd: 1 } } } } } }), /Kurlar|Exchange rates/);
  rejects(c.s, () => c.act('session:update', { patch: { settings: { fx: null } } }));
  const fx = ser(c.s.settings.fx);
  c.act('session:update', { patch: { settings: { zoom: 3, gameDate: '2026-03-02' } } });
  assert.equal(ser(c.s.settings.fx), fx);
  const keys = Object.keys(c.s.settings);
  assert.ok(keys.indexOf('fx') > keys.indexOf('gameDate'));
});

test('fx:update tek geri al adimi; geri al tabloyu ve oturum alanini birlikte dondurur', () => {
  const c = scene();
  turkey(c);
  const before = ser(c.s.settings);
  c.act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  c.undo();
  assert.equal(ser(c.s.settings), before);
  c.redo();
  assert.equal(c.s.settings.fx.rates.TRY.perUsd, 50);
});

// ---------------------------------------------------------------- gov:loan

test('gov:loan take: SPEC 4.8 ornegi; yerel karsilik kasaya, defter satiri; kur degisince kalem degismez', () => {
  const c = scene();
  turkey(c);
  const res = c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 100000, rate: 6, due: '2031-03-01', from: 'IMF', note: 'Liman kredisi' } });
  const card = c.s.govs.TUR;
  const k = res.data.k;
  assert.match(k, /^[a-z0-9]{4}$/);
  assert.deepEqual(card.loans, [{ k, cur: 'USD', amount: 100000, rate: 6, due: '2031-03-01', from: 'IMF', note: 'Liman kredisi' }]);
  assert.equal(card.econ.budget, 10_000_000 + 4_000_000, '100.000 USD x 40 = 4.000.000');
  assert.deepEqual(card.ledger.at(-1), { date: '2026-03-01', amount: 4_000_000, loan: { k, kind: 'take', cur: 'USD', amt: 100000, perUsd: 40 } });
  assert.deepEqual(res.data.gov, card);
  assert.deepEqual(res.fields || [], [], 'alan listesi gunluge yazilir, cikisa gitmez');
  // kur sokunda karta tek bayt yazilmaz
  const cardText = ser(c.s.govs.TUR);
  const r2 = c.act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  assert.equal(ser(c.s.govs.TUR), cardText);
  assert.deepEqual([...r2.changed.govs], [], 'Asama 2: kart degismedigi icin changed.govs bos');
  // EUR kalem: kalem parasi ilk kez kullaniliyor, kuru yok -> tohumlanir (ayni islem)
  assert.equal(c.s.settings.fx.rates.EUR, undefined);
  c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'EUR', amount: 1000 } });
  assert.equal(c.s.settings.fx.rates.EUR.perUsd, seedRate('EUR'));
  assert.equal(c.s.govs.TUR.ledger.at(-1).amount, Math.round(((1000 * 50) / seedRate('EUR')) * 100) / 100);
});

test('gov:loan record ve repay: kayit kasaya dokunmaz; kismi ve tam odeme o anki kurla; kasa yetmezse uyarir, engellemez', () => {
  const c = scene();
  turkey(c, { econ: { budget: 1_000_000 } });
  const rec = c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 50000, rate: 3.5 } });
  assert.equal(c.s.govs.TUR.econ.budget, 1_000_000);
  assert.equal('ledger' in c.s.govs.TUR, false, 'kayit defter satiri yazmaz');
  const k = rec.data.k;
  c.act('fx:update', { shock: { code: 'TRY', pct: -20 } }); // 50
  const p1 = c.act('gov:loan', { id: 'TUR', action: 'repay', k, amount: 10000 });
  assert.equal(c.s.govs.TUR.loans[0].amount, 40000);
  assert.equal(c.s.govs.TUR.econ.budget, 1_000_000 - 500_000);
  assert.deepEqual(c.s.govs.TUR.ledger.at(-1), { date: '2026-03-01', amount: -500_000, loan: { k, kind: 'repay', cur: 'USD', amt: 10000, perUsd: 50 } });
  assert.equal(p1.data.warn, undefined);
  // tam odeme: kalan 40.000 x 50 = 2 Mn; kasa 0,5 Mn -> eksiye duser, uyari
  const p2 = c.act('gov:loan', { id: 'TUR', action: 'repay', k });
  assert.equal('loans' in c.s.govs.TUR, false, 'son kalem odenince alan kalkar');
  assert.equal(c.s.govs.TUR.econ.budget, -1_500_000);
  assert.equal(p2.data.warn, 'treasury');
});

test('gov:loan dogrulama: kur yokken take reddi, kart parasi eski ad, tutar ve faiz sinirlari, 40 kalem; oturum bayt bayt ayni', () => {
  const c = scene();
  turkey(c);
  rejects(c.s, () => c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'XDR', amount: 5 } }), /XDR/);
  rejects(c.s, () => c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'QQQ', amount: 5 } }));
  rejects(c.s, () => c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 0 } }));
  rejects(c.s, () => c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 1e21 } })); // K-C: para siniri (SPEC-v43: 1e21)
  rejects(c.s, () => c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 5, rate: 101 } }));
  rejects(c.s, () => c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 5, due: '2031-02-30' } }));
  rejects(c.s, () => c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 5, from: 5 } }));
  rejects(c.s, () => c.act('gov:loan', { id: 'TUR', action: 'steal', loan: { cur: 'USD', amount: 5 } }));
  rejects(c.s, () => c.act('gov:loan', { id: 'BWA', action: 'record', loan: { cur: 'USD', amount: 5 } }), /bulunamadı|not found/);
  rejects(c.s, () => c.act('gov:loan', { id: 'TUR', action: 'repay', k: 'zzzz' }), /bulunamadı|not found/);
  // eski serbest ad: take reddedilir, record kabul edilir (senaryo kurulumu)
  c.act('gov:update', { id: 'ZAF', patch: { currency: 'Rand', econ: { budget: 1 } } });
  rejects(c.s, () => c.act('gov:loan', { id: 'ZAF', action: 'take', loan: { cur: 'USD', amount: 5 } }), /listeden|from the list/);
  const k = c.act('gov:loan', { id: 'ZAF', action: 'record', loan: { cur: 'USD', amount: 5 } }).data.k;
  rejects(c.s, () => c.act('gov:loan', { id: 'ZAF', action: 'repay', k }), /listeden|from the list/);
  rejects(c.s, () => c.act('gov:loan', { id: 'ZAF', action: 'repay', k, amount: 6 }), /büyük|greater/);
  for (let i = 1; i < 40; i++) c.act('gov:loan', { id: 'ZAF', action: 'record', loan: { cur: 'USD', amount: i } });
  assert.equal(c.s.govs.ZAF.loans.length, 40);
  assert.equal(new Set(c.s.govs.ZAF.loans.map((l) => l.k)).size, 40, 'kimlikler benzersiz');
  rejects(c.s, () => c.act('gov:loan', { id: 'ZAF', action: 'record', loan: { cur: 'USD', amount: 1 } }), /40/);
});

test('gov:loan tek geri al adimi: kalem, kasa, defter ve tohumlanan kur birlikte geri gelir', () => {
  const c = scene();
  turkey(c);
  const before = ser({ govs: c.s.govs, settings: c.s.settings });
  c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'GBP', amount: 1000, rate: 5 } });
  assert.ok(c.s.settings.fx.rates.GBP);
  c.undo();
  assert.equal(ser({ govs: c.s.govs, settings: c.s.settings }), before);
});

// Asama 2 (K-F) ile bilincli guncellendi: null yama kalemleri silmez, reddedilir (silme gov:loan remove ile; v39-kararlar sinar)
test('gov:update loans yamasi: var olan kalemin faizi, vadesi, alacaklisi degisir; para ve tutar degismez; yeni kalem eklenmez', () => {
  const c = scene();
  turkey(c);
  const k = c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 100, rate: 5 } }).data.k;
  c.act('gov:update', { id: 'TUR', patch: { loans: [{ k, cur: 'USD', amount: 100, rate: 7, due: '2030-01-01', from: 'Eurobond' }] } });
  assert.deepEqual(c.s.govs.TUR.loans, [{ k, cur: 'USD', amount: 100, rate: 7, due: '2030-01-01', from: 'Eurobond' }]);
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: [{ k, cur: 'USD', amount: 50 }] } }), /tutar|amount/);
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: [{ k, cur: 'EUR', amount: 100 }] } }));
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: [{ k: 'yeni', cur: 'USD', amount: 100 }] } }));
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: 'x' } }));
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: null } }), /silinemez|cannot be deleted/);
  assert.equal(c.s.govs.TUR.loans.length, 1, 'K-F: null kalemleri silmez');
});

// ---------------------------------------------------------------- gov:model

test('gov:model on: capalar etkin degerler, price 1, since oyun tarihi; ekranda deger degismez; ikinci on salt okunur', () => {
  const c = scene();
  turkey(c, { welfare: { stability: 'moderate', corruption: 'low' }, health: { sanitation: 'high' } });
  const base = ser({ ...c.s.govs.TUR, updatedAt: 0 });
  const r = c.act('gov:model', { id: 'TUR', action: 'on' });
  const m = c.s.govs.TUR.model;
  assert.equal(m.v, 1);
  assert.equal(m.since, '2026-03-01');
  assert.equal(m.price, 1);
  assert.equal(m.anc.i, 45);
  assert.equal(m.anc.pi, 20);
  assert.equal(m.anc.gdp, 1.2e12);
  assert.equal(m.anc.stab, 3);
  assert.equal(m.anc.cor, 2);
  assert.deepEqual(m.anc.lv, { 'health.sanitation': 4 });
  assert.equal(m.anc.b.inf, 1);
  assert.deepEqual(r.fields || [], []);
  const { model: _m, ...rest } = c.s.govs.TUR;
  assert.equal(ser({ ...rest, updatedAt: 0 }), base, 'acilis kartin baska alanina dokunmaz');
  assert.equal(c.act('gov:model', { id: 'TUR', action: 'on' }).readOnly, true);
  // anahtar sirasi: model ledger'dan sonra, notes'tan once
  c.act('gov:update', { id: 'TUR', patch: { notes: 'Not' } });
  const keys = Object.keys(c.s.govs.TUR);
  assert.ok(keys.indexOf('model') < keys.indexOf('notes'));
});

test('gov:model off, pin, unpin, rebase; her biri tek geri al adimi; kapatma geri alininca model aynen doner', () => {
  const c = scene();
  turkey(c, { welfare: { stability: 'moderate' } });
  c.act('gov:model', { id: 'TUR', action: 'on' });
  const on = ser(c.s.govs.TUR.model);
  c.act('gov:model', { id: 'TUR', action: 'pin', key: 'econ.inflation' });
  assert.deepEqual(c.s.govs.TUR.model.pin, ['econ.inflation']);
  assert.equal(c.act('gov:model', { id: 'TUR', action: 'pin', key: 'econ.inflation' }).readOnly, true);
  rejects(c.s, () => c.act('gov:model', { id: 'TUR', action: 'pin', key: 'econ.ownership' }), /sabitlenemez|cannot be pinned/);
  rejects(c.s, () => c.act('gov:model', { id: 'TUR', action: 'pin' }));
  c.act('gov:model', { id: 'TUR', action: 'unpin', key: 'econ.inflation' });
  assert.equal(ser(c.s.govs.TUR.model), on);
  // kapat + geri al: model aynen
  c.act('gov:model', { id: 'TUR', action: 'off' });
  assert.equal('model' in c.s.govs.TUR, false);
  assert.equal(c.act('gov:model', { id: 'TUR', action: 'off' }).readOnly, true);
  c.undo();
  assert.equal(ser(c.s.govs.TUR.model), on, 'kapatma geri alininca model aynen doner');
  // rebase: fiyat endeksi ve kaymalar tabana; price 1, off silinir
  c.s.govs.TUR = { ...c.s.govs.TUR, model: { ...c.s.govs.TUR.model, price: 1.5, off: { 'welfare.stability': -1 } } };
  const before = ser(c.s.govs.TUR);
  c.act('gov:model', { id: 'TUR', action: 'rebase' });
  const t = c.s.govs.TUR;
  assert.equal(t.baseExpense, 6e6, '4 Mn x 1,5');
  assert.equal(t.welfare.stability, 'low', 'orta + (-1)');
  assert.equal(t.model.price, 1);
  assert.equal('off' in t.model, false);
  c.undo();
  assert.equal(ser(c.s.govs.TUR), before, 'yeni denge tek adimda geri alinir');
  rejects(c.s, () => c.act('gov:model', { id: 'TUR', action: 'zz' }));
  rejects(c.s, () => c.act('gov:model', { id: 'BWA', action: 'on' }), /bulunamadı|not found/);
  c.act('gov:model', { id: 'TUR', action: 'off' });
  rejects(c.s, () => c.act('gov:model', { id: 'TUR', action: 'rebase' }), /kapalı|off/);
});

test('gov:update yamasinda model { on: true }: kurulum tek islem ve tek geri al adimi; baska bicim reddedilir', () => {
  const c = scene();
  const before = ser(c.s);
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { inflation: 12, interestRate: 30 }, model: { on: true } } });
  const card = c.s.govs.TUR;
  assert.equal(card.model.anc.i, 30);
  assert.equal(card.model.anc.pi, 12);
  assert.ok(c.s.settings.fx.rates.TRY, 'ayni islemde kur tohumlandi');
  c.undo();
  assert.equal(ser({ ...c.s, rev: 0, updatedAt: 0, log: [] }), ser({ ...JSON.parse(before), rev: 0, updatedAt: 0, log: [] }), 'kart, model ve kur birlikte geri');
  c.act('gov:update', { id: 'TUR', patch: { econ: { inflation: 12 } } });
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { model: { on: false } } }));
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { model: { v: 1, anc: { i: 1 } } } }));
  rejects(c.s, () => c.act('gov:update', { id: 'BWA', patch: { model: { on: true } } }), /bulunamadı|not found/);
  // yalniz model yamasi var olan kartta modeli acar
  c.act('gov:update', { id: 'TUR', patch: { model: { on: true } } });
  assert.equal(c.s.govs.TUR.model.v, 1);
  assert.equal(c.act('gov:update', { id: 'TUR', patch: { model: { on: true } } }).readOnly, true);
});

test('yeni alanlarin hicbiri delege islem yoluyla yazilamaz; loans ve model yamadan sessizce dogmaz', () => {
  const c = scene();
  // eski istemci yamasinda bilinmeyen model bicimi hata verir; loans yeni kalem dogurmaz
  rejects(c.s, () => c.act('gov:update', { id: 'TUR', patch: { loans: [{ k: 'abcd', cur: 'USD', amount: 5 }] } }));
  c.act('gov:update', { id: 'TUR', patch: { econ: { gdp: 1 } } });
  assert.equal('loans' in c.s.govs.TUR, false);
  assert.equal('model' in c.s.govs.TUR, false);
});
