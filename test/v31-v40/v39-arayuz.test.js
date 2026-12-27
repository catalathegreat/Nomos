// Nomos: kurgusal Model BM kriz haritasi. SPEC-v39 Asama 2, U2 (kart ekranlari): para secici (7.5), kurulum (7.1), kaldirac seridi
// ve onizleme (6.5, 7.2), aylik net dokumu (4.5), bagli ekonomi seridi (4.2), borc panosu ve pencereleri (5, 7.4), Neden? sayfasi (6.1),
// yeni kadranlar ve uyarilar (7.2), delege ve gozlemci salt okunur (7.7, 7.8), telefon (7.9). GERCEK sunucu kurallariyla
// (server/ops.js applyOp); sahte olan yalniz soket ve sayfadir. Butun kurlar, tutarlar ve katsayilar komitenin kurgusudur; hicbir gercek
// ulkenin verisi degildir. Zararsiz egitim yazilimi testi.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const M = await import('../../public/js/gov-model.js');
const W = await import('../../public/js/gov-why.js');
const LN = await import('../../public/js/gov-loans.js');
const P = await import('../../public/js/currency-picker.js');
const { econView } = await import('../../shared/econ-link.js');
const { seedRate } = await import('../../shared/currencies.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState, captureState } = await import('../../server/realtime.js');
const { createHistory, captureHistory } = await import('../../server/undo.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const NAMES = { BWA: 'Botsvana', ZAF: 'Güney Afrika', TUR: 'Türkiye', PRK: 'Kuzey Kore', DEU: 'Almanya' };
GD.setGovNames({ nameOf: (c) => NAMES[c] || c, choices: () => [] });
const opened = [];
GD.setFxOpener((code) => opened.push(code));

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let viewer = null;
let A = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => {
  const st = buildFullState(S);
  const me = viewer ? S.profiles.find((p) => p.id === viewer) : masa;
  store.setState({ ...filterStateFor(st, me), ...(viewer ? {} : { profiles: st.profiles }) });
};
const sent = (prefix = '') => net.sent.filter((x) => x.kind.startsWith(prefix));
const box = () => modalBox();
const inDialog = (f) => field(box(), f);
const click = (n, props = {}) => { assert.ok(n, 'dugum yok'); fire(n, 'click', props); };
const typeIn = (f, text) => { const n = inDialog(f); assert.ok(n, f); n.value = text; fire(n, 'input'); return n; };
const closeAll = async () => { GD.closeGovDialog(); await wait(5); modalRoot.replaceChildren(); };
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const gov = (id = 'TUR') => (S.govs || {})[id] || null;
const sp = (v) => String(v).replace(/[\u00a0\u202f]/g, ' '); // Intl kisa yazimi NBSP koyar
const ROOT = () => modalRoot.children[0] ? modalRoot.children[0].querySelector('.gov-modal') : null; // ulke durumu penceresi
const inGov = (f) => field(ROOT(), f);

// 4.8 kurgusal ornegi: TRY 40, model acik, enflasyon 20, faiz 10, 100.000 USD %6 kalem
function tryCard({ model = true, loan = true } = {}) {
  act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  act('gov:update', { id: 'TUR', patch: {
    currency: 'TRY', baseIncome: 2e9, baseExpense: 1.8e9,
    econ: { budget: 5e9, gdp: 1.2e12, gdpGrowth: 3, inflation: 20, interestRate: 10, tariff: 10, exports: 2e11, imports: 2.2e11, debt: 2e10, debtLimit: 6e11, laborForce: 3e7, unemployed: 3e6 },
    welfare: { stability: 'moderate', corruption: 'moderate' },
  } });
  act('fx:update', { rates: { TRY: 40 } });
  act('fx:update', { rebase: 'TRY' });
  if (loan) act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 100000, rate: 6, from: 'IMF' } });
  if (model) act('gov:model', { id: 'TUR', action: 'on' });
  sync();
}

beforeEach(async () => {
  await closeAll();
  await GD.govDialogReady();
  viewer = null;
  opened.length = 0;
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } });
  A = act('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'ukuzey', password: 'Cok-Gizli-9173' }, faction: {} });
  store.reset();
  sync();
  store.setConnected(true);
  store.setTool('select');
  net.sent.length = 0;
  net.answer = (kind, data) => {
    try {
      const r = applyOp(S, viewer ? S.profiles.find((p) => p.id === viewer) : masa, { kind, ...data }, { passHash: HASH });
      sync();
      return r.data || {};
    } catch (e) {
      return { error: e.message, errorEn: e.messageEn || e.message };
    }
  };
});

// ---------------------------------------------------------------- saf

test('saf: simge onde, kod ve ad arkada; kur yazimi 1 den buyuk yonde; kur notu ayristirma; vade metni', () => {
  assert.equal(sp(M.moneyText(12e6, '₺')), '₺12 Mn');
  assert.equal(sp(M.moneyText(12e6, 'R')), 'R12 Mn', 'tek buyuk harfli simge onde');
  assert.equal(M.signedMoney(-25000, '₺'), '-₺25.000');
  assert.equal(sp(M.moneyText(12e6, 'Pula')), '12 Mn Pula', 'eski ad arkada');
  assert.equal(sp(M.moneyText(12e6, 'USD')), '12 Mn USD', 'kod arkada');
  assert.equal(sp(M.moneyText(12e6, 'kr')), '12 Mn kr', 'kucuk harfli simge arkada');
  assert.equal(M.pairText(40, '₺'), '1 $ = 40 ₺');
  assert.equal(M.pairText(0.881, '€'), '1 € = 1,135 $');
  assert.deepEqual(M.parseFxNote('1 ZAR = 0.054 USD'), { a: 'ZAR', b: 'USD', x: 0.054 });
  assert.equal(M.parseFxNote('Rand serbest'), null);
  assert.equal(M.dueText('2033-06-30', '2026-03-01'), '30/06/2033 (7 yıl)');
  assert.equal(M.addYears('2026-03-01', 10), '2036-03-01');
  // K-C: para alani 1e21'e kadar okunur, oteki sayilar 1e15
  assert.equal(M.parseUnitInput('econ', 'gdp', '2e16').error ? 'x' : 'ok', 'x', 'bilimsel yazim sayi degil');
  assert.equal(M.parseUnitInput('econ', 'gdp', '25000', { scale: 'T' }).value, 2.5e16, 'buyuk sayida kayma yok');
  assert.ok(M.parseUnitInput('econ', 'population', '2000', { scale: 'T' }).error, 'kisi 1e15 alti');
});

test('saf: uyarilar (borc tavani, faiz / gelir, kuru eksik kalem, kur yok) ve kadranlar (Borç / GSYİH, Kur)', () => {
  const w = M.statusWarnings({ econ: {} }, null, [], { calc: { debtLimitUse: 112, interestToIncome: 30, debtMissing: 2 }, fxNote: { kind: 'noRate', code: 'KPW' } });
  assert.deepEqual(w.map((x) => [x.key, x.tone]), [['fx', 'warn'], ['debtLimit', 'bad'], ['interest', 'bad'], ['debtMissing', 'warn']]);
  assert.equal(w[0].text, 'KPW için kur yok: kuru belirleyin');
  assert.equal(w[1].text, 'Borç tavanı aşıldı: kullanım %112');
  assert.equal(w[2].text, 'Faiz yükü gelirin %30 kadarı');
  assert.equal(M.debtWarnings({ debtLimitUse: 85, interestToIncome: 12 }).map((x) => x.tone).join(), 'warn,warn');
  assert.deepEqual(M.debtWarnings({ debtLimitUse: 50, interestToIncome: 5 }), []);
  const d = M.headlineDials({ econ: {} }, M.summaryOf({ econ: {} }), {}, { calc: { debtRatio: 58.2, foreignShare: 48 }, fx: { code: 'TRY', perUsd: 50, was: 40, sym: '₺' } });
  assert.deepEqual(d.map((x) => x.key), ['debtRatio', 'fx']);
  assert.equal(d[0].text, '%58,2');
  assert.equal(d[0].tone, 'good');
  assert.equal(d[1].text, '1 $ = 50 ₺');
  assert.equal(d[1].sub.text, 'TRY %20 değer kaybetti');
  assert.equal(M.headlineDials({ econ: {} }, M.summaryOf({ econ: {} }), {}, { fx: { code: 'KPW', perUsd: null } })[0].text, 'kur yok');
  // kalem varken "Bu yıl ödenecek" hesaplanan satirdir
  const g = M.ECON_GROUPS.find((x) => x.key === 'debt');
  const miss = M.groupMissing(g, { econ: {}, loans: [{ k: 'a1b2', cur: 'USD', amount: 1 }] }, { calc: { dueThisYear: 120 } });
  assert.deepEqual(miss, { missing: ['debt', 'debtLimit'], derived: [{ key: 'debtDue', value: 120 }] });
});

test('saf: kasa defteri satiri: borc islemi (tutar ve kur) ve tarih ilerlemesinin kalemleri', () => {
  const sym = (c) => ({ USD: '$', TRY: '₺' }[c] || c);
  assert.equal(sp(M.ledgerText({ amount: 4e6, loan: { k: 'a1b2', kind: 'take', cur: 'USD', amt: 100000, perUsd: 40 } }, { currency: '₺', symOf: sym })), 'Borç alındı: $100.000 (kur 40)'); // SPEC-v39 Asama 4 incelemesi: bir milyonun alti tam yazilir ("B" Bin mi milyar mi belli degildi)
  assert.equal(M.ledgerText({ amount: -1e6, loan: { k: 'a1b2', kind: 'due', cur: 'USD', amt: 25000, perUsd: 40 } }, { symOf: sym }), 'Vadesi gelen borç ödendi: $25.000 (kur 40)');
  assert.equal(sp(M.ledgerText({ date: '2026-03-31', amount: 1e6, days: 31, src: { inc: 2e6, exp: 9e5, fxi: 25000 } }, { currency: '₺' })),
    'Gelir ve giderler (31 gün): gelir +₺2 Mn, gider -₺900.000, dış faiz -₺25.000');
  assert.equal(M.ledgerText({ amount: 5, note: 'Yardım' }), 'Yardım');
});

test('saf: kurulum yamasi ~40 alani tutarli doldurur; kur yoksa USD olcegi; ince ayar; K-C siniri', () => {
  const p = M.setupPatch({ kind: 'fragile', size: 's', currency: 'TRY', perUsd: 40 });
  const n = ['econ', 'welfare', 'health', 'people'].reduce((s, k) => s + Object.keys(p[k]).length, 0) + 2;
  assert.ok(n >= 40, `alan sayisi ${n}`);
  assert.equal(p.econ.population, 5e6);
  assert.equal(p.econ.gdp, 5e6 * 1000 * 40, 'nufus x kisi basi USD x kur');
  assert.equal(p.econ.employed + p.econ.unemployed + p.econ.subsistence, p.econ.laborForce);
  assert.deepEqual(p.model, { on: true });
  assert.equal(p.currency, 'TRY');
  const v = M.setupView(M.setupPatch({ kind: 'rich', size: 'l', tune: { inflation: 7, unemp: 9, debtRatio: 120, stability: 'low' } }));
  assert.deepEqual([v.inflation, v.unemp, v.debtRatio, v.stability], [7, 9, 120, 'low']);
  // cok yuksek degerli parada buyuk ve zengin ulke kart sinirina sigar (SPEC-v43: 1e21); sigmayan kurda USD olcegi
  const irr = M.setupPatch({ kind: 'rich', size: 'l', currency: 'IRR', perUsd: 1374100 });
  assert.equal(irr.econ.gdp, 7.42e18);
  assert.equal(M.setupPatch({ kind: 'rich', size: 'l', currency: 'IRR', perUsd: 1e9 }).econ.gdp, 5.4e12);
});

// ---------------------------------------------------------------- para secici (7.5)

test('7.5: para birimi dugmesi seciciyi acar; ad, ulke adi ve simgeyle arama; sahip ulkenin parasi onerilir; secim tek gov:update, kur ayni islemde tohumlanir', async () => {
  act('gov:update', { id: 'ZAF', patch: { econ: { gdp: 5e11 } } });
  sync();
  GD.openGovDialog('ZAF', { tab: 'econ' });
  assert.equal(inDialog('gov.currency').tagName, 'BUTTON', 'kutu degil dugme');
  assert.match(inDialog('gov.currency').textContent, /Para birimi seçin/);
  click(inDialog('gov.currency'));
  await wait(20);
  assert.ok(box().querySelector('.modal.gov-cur-modal'));
  // bos sorguda Onerilen grubu sahip ulkenin parasi
  const first = box().querySelector('.gov-cur-group .gov-cur-opt');
  assert.equal(first.dataset.field, 'gov.currency.opt.ZAR');
  assert.match(first.textContent, /ZAR.*R.*Güney Afrika randı.*ZAF/);
  assert.match(first.querySelector('.gov-cur-rate').textContent, /1 \$ = .* R \(başlangıç\)/);
  const top = (q) => { typeIn('gov.currency.search', q); return box().querySelector('.gov-cur-opt').dataset.field; };
  assert.equal(top('rand'), 'gov.currency.opt.ZAR');
  assert.equal(top('south africa'), 'gov.currency.opt.ZAR');
  assert.equal(top('Güney Afrika'), 'gov.currency.opt.ZAR');
  assert.equal(top('₺'), 'gov.currency.opt.TRY');
  assert.equal(top('Almanya'), 'gov.currency.opt.EUR', 'ulke adiyla (haritanin adi)');
  typeIn('gov.currency.search', 'rand');
  net.sent.length = 0;
  click(inDialog('gov.currency.opt.ZAR'));
  await wait(20);
  assert.deepEqual(sent('gov:'), [{ kind: 'gov:update', id: 'ZAF', patch: { currency: 'ZAR' } }]);
  assert.equal(gov('ZAF').currency, 'ZAR');
  assert.equal(S.settings.fx.rates.ZAR.perUsd, seedRate('ZAR'), 'karar K-A: kur ayni islemde');
  // dugme ad, kod, simge ve kuru yazar (Asama 4: sekme basinda tek denetim; ayri cip kalkti)
  assert.match(inGov('gov.currency').textContent, /Güney Afrika randı \(ZAR\) R · 1 \$ = .* R/);
});

test('2.6, 7.5: eski serbest ad: "listeden seç" cipi ve secicide benimseme; serbest ad yolu (Enter) eski davranis; kurgusal para olusturma', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { gdp: 1e9 } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'econ' });
  assert.match(inDialog('gov.currency').textContent, /Pula \(listede olmayan ad\)/);
  assert.equal(inDialog('gov.currency.adopt').textContent, 'listeden seç: BWP?');
  click(inDialog('gov.currency'));
  await wait(20);
  assert.match(box().querySelector('.gov-cur-legacy').textContent, /Kayıtlı ad: Pula \(kur yok\)/);
  assert.equal(inDialog('gov.currency.adopt').textContent, 'Botsvana pulası (BWP) yap');
  net.sent.length = 0;
  click(inDialog('gov.currency.adopt'));
  await wait(20);
  assert.deepEqual(sent('gov:'), [{ kind: 'gov:update', id: 'BWA', patch: { currency: 'BWP' } }]);
  assert.ok(S.settings.fx.rates.BWP, 'eski ad koda cevrilince de tohumlanir (K-A)');
  // serbest ad: Enter (listede olmayan yazi) eski yol
  click(inGov('gov.currency'));
  await wait(20);
  const q = typeIn('gov.currency.search', 'Zorbi parası');
  net.sent.length = 0;
  fire(q, 'keydown', { key: 'Enter' });
  await wait(20);
  assert.deepEqual(sent('gov:'), [{ kind: 'gov:update', id: 'BWA', patch: { currency: 'Zorbi parası' } }]);
  // kurgusal para: ad, kod onerisi, "1 $ =" hazir cipi; olustur ve sec tek gov:update (Asama 3 ile bilincli guncellendi: eskiden iki islem)
  click(inGov('gov.currency'));
  await wait(20);
  click(inDialog('gov.currency.new'));
  typeIn('gov.currency.new.name', 'Zorbi');
  assert.equal(inDialog('gov.currency.new.code').value, 'QZO');
  click(inDialog('gov.currency.new.rate.3'));
  assert.equal(inDialog('gov.currency.new.rate').textContent, '100');
  net.sent.length = 0;
  click(inDialog('gov.currency.new.ok'));
  await wait(30);
  assert.deepEqual(net.sent, [{ kind: 'gov:update', id: 'BWA', patch: { currency: 'QZO' }, customCurrency: { code: 'QZO', name: 'Zorbi', nameEn: 'Zorbi', perUsd: 100 } }]);
  assert.equal(gov('BWA').currency, 'QZO');
  assert.equal(S.settings.fx.rates.QZO.perUsd, 100);
});

test('2.6: kur notu "1 A = x B" ise "kura uygula" (fx:update pair, kalibrasyon)', async () => {
  act('gov:update', { id: 'ZAF', patch: { currency: 'ZAR', currencyNote: '1 ZAR = 0.05 USD' } });
  sync();
  GD.openGovDialog('ZAF', { tab: 'econ' });
  net.sent.length = 0;
  click(inDialog('gov.currencyNote.apply'));
  await wait(20);
  assert.deepEqual(net.sent, [{ kind: 'fx:update', pair: { a: 'ZAR', b: 'USD', x: 0.05 }, forGov: 'ZAF' }]);
  assert.equal(S.settings.fx.rates.ZAR.perUsd, 20);
});

// ---------------------------------------------------------------- kurulum (7.1)

test('7.1: kurulum uc tik (para onerisi, tip x buyukluk, Bitti) tek islem (SPEC-v42: gov:setup) ve tek geri al adimi; ince ayar; kart bagli ekonomiyle dogar', async () => {
  GD.openGovDialog('TUR');
  assert.match(box().querySelector('.gov-setup-cur-text').textContent, /^Türk lirası \(TRY\) ₺ · 1 \$ = .* ₺$/);
  assert.equal(box().querySelectorAll('input').length, 0, 'yazi kutusu yok');
  click(inDialog('gov.profile.rich'));
  click(inDialog('gov.setup.size.l'));
  assert.equal(inDialog('gov.setup.size.l').getAttribute('aria-pressed'), 'true');
  const infl = () => box().querySelector('[data-tune="inflation"] .gov-setup-val').textContent;
  assert.equal(infl(), '%2,5');
  click(inDialog('gov.setup.tune.inflation.up'));
  assert.equal(infl(), '%3');
  click(inDialog('gov.setup.tune.stability.down'));
  assert.equal(net.sent.length, 0, 'secimler yazilmaz');
  click(inDialog('gov.setup.done'));
  await wait(30);
  const ops = sent('gov:');
  assert.equal(ops.length, 1, 'tek islem');
  assert.deepEqual(ops[0], { kind: 'gov:setup', list: [{ id: 'TUR', kind: 'rich', size: 'l', currency: 'TRY', tune: { inflation: 3, stability: 'moderate' } }] });
  assert.equal(gov().currency, 'TRY');
  assert.equal(gov().econ.population, 120e6);
  assert.equal(gov().econ.inflation, 3);
  assert.equal(gov().welfare.stability, 'moderate');
  assert.equal(gov().model.v, 1);
  assert.equal(S.settings.fx.rates.TRY.perUsd, seedRate('TRY'));
  assert.ok(box().querySelector('[data-stat="stability"]'), 'Durum ekrani');
  assert.ok(inDialog('gov.model.rebase') && inDialog('gov.model.off'), 'bagli ekonomi acik');
  // tek geri al adimi: kart, model ve kur birlikte gider
  const admin = makeProfile({ username: 'masa2', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  const s2 = newSessionData({ name: 'Geri al', admin });
  const history = createHistory();
  const TAB = 'sekmeAnahtari_v39u2_01';
  const { kind, ...payload } = ops[0];
  const before = captureHistory(s2, captureState(s2));
  const res = applyOp(s2, admin, { kind, ...payload }, {});
  history.record(s2, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: 1_000_000 });
  assert.ok(s2.govs.TUR && s2.settings.fx);
  applyOp(s2, admin, { kind: 'history:undo' }, { history: history.forTab(s2, admin, TAB) });
  assert.ok(!s2.govs || !s2.govs.TUR, 'kart gitti');
  assert.ok(!s2.settings.fx, 'tohumlanan kur da gitti');
});

test('7.1: "Değiştir" kurulumun parasini secer (karta yazmaz); devlet ogesinde kurgusal para onerisi', async () => {
  GD.openGovDialog('BWA');
  click(inDialog('gov.setup.cur'));
  await wait(20);
  assert.equal(box().querySelector('.gov-cur-opt').dataset.field, 'gov.currency.opt.BWP');
  click(inDialog('gov.currency.opt.USD'));
  await wait(20);
  assert.equal(net.sent.length, 0);
  assert.match(box().querySelector('.gov-setup-cur-text').textContent, /^ABD doları \(USD\) \$/);
  click(inDialog('gov.setup.done'));
  await wait(30);
  assert.equal(gov('BWA').currency, 'USD');
});

// ---------------------------------------------------------------- Durum: kadranlar, kaldirac, net, model, borc (7.2, 7.4)

test('7.2: yeni kadranlar (Borç / GSYİH, Kur), simgeli para, aylik net dokumu, bagli ekonomi seridi; delege ve rakipte kaldirac yok', async () => {
  tryCard();
  GD.openGovDialog('TUR');
  const stat = (k) => box().querySelector(`[data-stat="${k}"]`);
  assert.equal(stat('fx').querySelector('.gov-dial-val').textContent, '1 $ = 40 ₺');
  assert.equal(stat('debtRatio').querySelector('.gov-dial-val').textContent, '%1,7', '(20 Mr + 100 Bin $ x 40) / 1,2 Tn');
  assert.equal(sp(stat('budget').querySelector('.gov-dial-val').textContent), '₺5 Mr');
  const netNode = box().querySelector('.gov-net');
  assert.deepEqual(netNode.querySelectorAll('.gov-net-item').map((n) => n.dataset.part), ['inc', 'exp', 'int', 'fxi'], 'gumruk capada: pay yok');
  assert.equal(sp(netNode.querySelector('[data-part="fxi"]').textContent), 'Dış borç faizi-₺20.000');
  const total = econView(gov(), { fx: S.settings.fx, gameDate: '2026-03-01', state: S }).money.monthly;
  assert.equal(netNode.querySelector('.gov-net-total').textContent, M.signedMoney(total, '₺'));
  assert.ok(inDialog('gov.model.rebase'));
  // delegasyon: kaldirac, hazir cip, kalem, model seridi yok; kadranlar, net ve borc panosu salt okunur
  act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [A.profile.id], groups: [] } } });
  await closeAll();
  viewer = A.profile.id;
  sync();
  GD.openGovDialog('TUR');
  await wait(10);
  for (const sel of ['.gov-levers', '.gov-model', '.gov-step', '.gov-preset', 'input', '[data-field="gov.loans.take"]']) assert.equal(box().querySelector(sel), null, `delegede yok: ${sel}`);
  assert.ok(box().querySelector('.gov-net'), 'delegasyon aylik net dokumunu gorur');
  assert.ok(box().querySelector('.gov-loan'), 'borc kalemi salt okunur');
  assert.equal(box().querySelector('[data-stat="fx"] .gov-dial-val').textContent, '1 $ = 40 ₺');
});

test('6.5, 7.2: kaldirac onizlemesi degistirmeden once etkiyi yazar; adim tek gov:update; kur soku cipleri birlesir (600 ms) ve tek fx:update', async () => {
  tryCard();
  GD.openGovDialog('TUR');
  const up = inDialog('gov.lever.interestRate.up');
  // Asama 4 (bilincli degisiklik): en etkili uc sonuc once, fazlasi "ve n değer daha"; beklenen metin motordan (katsayi yazili degil)
  const at = (card, fx = S.settings.fx) => econView(card, { fx, gameDate: '2026-03-01', state: S });
  const effects = M.viewEffects(at(gov()), at({ ...gov(), econ: { ...gov().econ, interestRate: 10.25 } }), '₺', { self: 'econ.interestRate' });
  assert.equal(up.title, `Faiz oranı +0,25 puan: ${M.effectsText(effects).text}`);
  assert.ok(effects.rows.some((r) => r.key === 'econ.inflation' && /^-/.test(r.text)), 'faiz artinca enflasyon duser');
  for (const r of effects.rows.slice(0, 3)) assert.ok(box().querySelector('[data-lever="interestRate"] .gov-lever-prev').textContent.includes(`${r.name} ${r.text}`), r.name);
  const shock = inDialog('gov.lever.fx.-20');
  assert.match(shock.title, /^TRY -%20: /);
  assert.match(shock.title, /dış borç yükü \+%25/, '4.8: d / (100 - d); en etkili sonuc');
  net.sent.length = 0;
  click(up);
  await wait(700);
  assert.deepEqual(sent('gov:'), [{ kind: 'gov:update', id: 'TUR', set: { 'econ.interestRate': 10.25 } }]); // SPEC-v40 BR-01: yalniz degisen alan gider
  assert.equal(gov().econ.interestRate, 10.25);
  net.sent.length = 0;
  click(inDialog('gov.lever.fx.-10'));
  click(inDialog('gov.lever.fx.-10'));
  await wait(50);
  assert.equal(sent('fx:').length, 0, 'beklemede');
  await wait(700);
  assert.deepEqual(sent('fx:'), [{ kind: 'fx:update', shock: { code: 'TRY', pct: -19 } }]);
  assert.equal(S.settings.fx.rates.TRY.perUsd, Number((40 / 0.81).toPrecision(6)));
  // "Kuru belirle": kur tahtasi (U3) acilir; pencere kapanir
  click(inGov('gov.lever.fx.set'));
  assert.deepEqual(opened, ['TRY']);
});

test('5, 7.4: borc panosu: toplam, oran, dovizli pay, kalem karti (para cipi, yerel karsilik, faiz, vade); kur -%20 ile yerel karsilik 5 Mn ve aylik faiz 25 Bin (4.8)', async () => {
  tryCard();
  act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  sync();
  GD.openGovDialog('TUR');
  const board = box().querySelector('.gov-debt');
  assert.ok(board);
  const k = gov().loans[0].k;
  const card = board.querySelector(`[data-loan="${k}"]`);
  assert.equal(card.querySelector('.gov-cur-chip').textContent, 'USD');
  assert.equal(sp(card.querySelector('.gov-loan-amount').textContent), '$100.000');
  assert.equal(sp(card.querySelector('.gov-loan-local').textContent), '≈ ₺5 Mn');
  assert.equal(card.querySelector('.gov-loan-int').textContent, 'aylık faiz ≈ ₺25.000');
  assert.match(card.querySelector('.gov-loan-title').textContent, /^IMF$/);
  assert.match(sp(board.querySelector('.gov-debt-sum').textContent), /Toplam ₺20 Mr.*GSYİH oranı %2 \(iyi\).*dövizli pay %0/);
  assert.match(sp(board.querySelector('.gov-debt-limit-text').textContent), /tavan ₺600 Mr \(kullanım %3, iyi\)/);
  assert.ok(field(board, 'gov.debt.step.econ.debt.up'), 'kaleme bolunmemis borcun adimlayicisi');
});

test('v40 birlesik: ucret kaldiraci ekrandaki ucreti yazar (aylarca fiyatlarla endekslenen taban degil)', async () => {
  tryCard();
  act('gov:update', { id: 'TUR', patch: { econ: { ...gov().econ, minWage: 10000 } } });
  act('session:update', { patch: { settings: { gameDate: '2027-03-01' } } });
  act('gov:update', { id: 'TUR', patch: { econ: { ...gov().econ, inflation: 45 } } });
  act('session:update', { patch: { settings: { gameDate: '2028-03-01' } } });
  sync();
  const shown = econView({ ...S.govs.TUR, id: 'TUR' }, { fx: S.settings.fx, gameDate: S.settings.gameDate, state: S }).card.econ.minWage;
  assert.ok(shown > 11000, `endekslendi: ${shown}`);
  GD.openGovDialog('TUR');
  await wait(10);
  const lever = sp(box().querySelector('[data-lever="minWage"] .gov-lever-val').textContent);
  assert.ok(lever.startsWith(M.moneyText(shown, '₺')), `${lever} / ${M.moneyText(shown, '₺')}`);
});

test('7.4: "Yeni borç al" yazi yazmadan (cip ve adimlayici) tek gov:loan; "Öde" %25; faiz adimi tek gov:update (yalniz o alan); "Kaydı sil" kasaya dokunmaz', async () => {
  tryCard({ loan: false });
  GD.openGovDialog('TUR');
  click(inDialog('gov.loans.take'));
  await wait(10);
  assert.ok(box().querySelector('.modal.gov-loan-modal'));
  assert.equal(box().querySelectorAll('input').length, 0, 'yazi kutusu yok');
  // varsayilan: USD, GSYIH'nin %5'i, %5 faiz, 10 yil; onizleme kurla
  assert.equal(inDialog('gov.loan.cur.USD').getAttribute('aria-pressed'), 'true');
  click(inDialog('gov.loan.cur.TRY'));
  assert.match(sp(box().querySelector('.gov-loan-preview').textContent), /Kasaya ₺[\d,.]+ Mr girer; aylık faiz/, 'kendi parasinda "1 TRY = 1 TRY" yazmaz (v40 birlesik)');
  click(inDialog('gov.loan.cur.USD'));
  click(inDialog('gov.loan.amount.0'));
  click(inDialog('gov.loan.rate.1'));
  click(inDialog('gov.loan.due.5'));
  click(inDialog('gov.loan.from.0'));
  const amt = 1.2e12 * 0.02 / 40;
  assert.match(sp(box().querySelector('.gov-loan-preview').textContent), /Kasaya ₺24 Mr girer \(1 USD = 40 TRY\)/);
  const before = gov().econ.budget;
  net.sent.length = 0;
  click(inDialog('gov.loan.ok'));
  await wait(30);
  assert.deepEqual(sent('gov:'), [{ kind: 'gov:loan', id: 'TUR', action: 'take', loan: { cur: 'USD', amount: amt, rate: 5, due: '2031-03-01', from: 'IMF' } }]);
  assert.equal(gov().econ.budget, before + amt * 40);
  assert.equal(gov().ledger.at(-1).loan.kind, 'take');
  const k = gov().loans[0].k;
  // faiz adimi: 600 ms sonra tek gov:update, yalniz kalemin faizi (K-F: kalem silinmez)
  net.sent.length = 0;
  click(inGov(`gov.loans.${k}.rate.up`));
  click(inGov(`gov.loans.${k}.rate.up`));
  await wait(700);
  assert.deepEqual(sent('gov:'), [{ kind: 'gov:update', id: 'TUR', set: { [`loans.${gov().loans[0].k}.rate`]: 5.5 } }]); // SPEC-v40 BR-01: yalniz degisen alan gider
  assert.equal(gov().loans[0].rate, 5.5);
  // Ode %25
  click(inGov(`gov.loans.${k}.repay`));
  await wait(10);
  click(inDialog('gov.repay.25'));
  assert.match(sp(box().querySelector('.gov-loan-preview').textContent), /Kasadan ₺6 Mr düşer/);
  net.sent.length = 0;
  click(inDialog('gov.repay.ok'));
  await wait(30);
  assert.deepEqual(sent('gov:'), [{ kind: 'gov:loan', id: 'TUR', action: 'repay', k, amount: amt * 0.25 }]);
  assert.equal(gov().loans[0].amount, amt * 0.75);
  // Kaydi sil: onay; kasa ve defter degismez
  const budget = gov().econ.budget;
  const rows = gov().ledger.length;
  click(inGov(`gov.loans.${k}.remove`));
  await wait(10);
  assert.match(box().textContent, /Kaydı sil: kasaya dokunmaz/);
  net.sent.length = 0;
  click(box().querySelector('.btn.danger'));
  await wait(30);
  assert.deepEqual(sent('gov:'), [{ kind: 'gov:loan', id: 'TUR', action: 'remove', k }]);
  assert.equal(gov().loans, undefined);
  assert.equal(gov().econ.budget, budget);
  assert.equal(gov().ledger.length, rows);
});

test('7.4, 2.3.2: kur yoksa "Yeni borç al" pasif ve "kur belirle" kur tahtasini acar; uyari; kalem "kur yok, toplama girmedi"', async () => {
  act('gov:update', { id: 'PRK', patch: { currency: 'KPW', econ: { gdp: 1e9, budget: 1e6 } } });
  act('gov:loan', { id: 'PRK', action: 'record', loan: { cur: 'USD', amount: 1000, rate: 2 } });
  sync();
  assert.equal(S.settings && S.settings.fx && S.settings.fx.rates && S.settings.fx.rates.KPW, undefined, 'KPW icin baslangic kuru yok');
  GD.openGovDialog('PRK');
  assert.match(box().querySelector('.gov-alerts').textContent, /KPW için kur yok: kuru belirleyin/);
  assert.equal(box().querySelector('[data-stat="fx"] .gov-dial-val').textContent, 'kur yok');
  assert.match(box().querySelector('.gov-loan-norate').textContent, /kur yok: toplama girmedi/);
  click(inDialog('gov.loans.take'));
  await wait(10);
  assert.equal(inDialog('gov.loan.ok').disabled, true);
  assert.match(box().querySelector('.gov-loan-preview').textContent, /Kur yok: KPW/);
  click(inDialog('gov.loan.fx'));
  await wait(10);
  assert.deepEqual(opened, ['KPW'], 'kur tahtasi KPW ile');
});

test('4.2, 7.2: bagli ekonomi kapaliyken bilgi satiri ve [Aç] (tek gov:model); acikken Yeni denge; kapatma "Diğer işlemler"de ve onayli (SPEC-v40 D-01)', async () => {
  tryCard({ model: false });
  GD.openGovDialog('TUR');
  const strip = box().querySelector('.gov-model');
  assert.match(strip.textContent, /Bağlı ekonomi kapalı\. Açınca faiz, kur, gümrük ve dereceler birbirini etkiler/);
  assert.match(strip.textContent, /İç borç faizi ve ordunun gideri aylık nete girer: aylık net .* → .*Taban giderinize bunlar dahilse düşürün\./);
  net.sent.length = 0;
  click(inDialog('gov.model.on'));
  await wait(30);
  assert.deepEqual(net.sent, [{ kind: 'gov:model', id: 'TUR', action: 'on' }]);
  assert.equal(gov().model.v, 1);
  net.sent.length = 0;
  const off = inGov('gov.model.off');
  assert.ok(off.closest('.gov-more'), 'menude');
  assert.equal(off.textContent, 'Bağlı ekonomiyi kapat');
  const closers = ROOT().querySelectorAll('button').filter((b) => b.textContent === 'Kapat');
  assert.equal(closers.length, 1, 'pencerede tek "Kapat"');
  assert.ok(closers[0].closest('.modal-foot'));
  const answer = async (text) => {
    click(off);
    await wait(10);
    click(box().querySelectorAll('.modal-foot button').find((b) => b.textContent === text));
    await wait(30);
  };
  await answer('Vazgeç');
  assert.deepEqual(net.sent, [], 'onaysiz kapanmaz');
  assert.equal(gov().model.v, 1);
  await answer('Bağlı ekonomiyi kapat');
  assert.deepEqual(net.sent, [{ kind: 'gov:model', id: 'TUR', action: 'off' }]);
  assert.equal(gov().model, undefined);
});

// ---------------------------------------------------------------- Neden? (6.1)

test('6.1: Neden? satirlari (taban, kur sok payi, faiz payi) ve toplami ekrandaki deger; Sabitle tek gov:model; delegasyon sunucunun dokumunu salt okunur gorur', async () => {
  tryCard({ loan: false });
  act('gov:update', { id: 'TUR', patch: { econ: { ...gov().econ, interestRate: 15 } } });
  act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  sync();
  const ev = econView(gov(), { fx: S.settings.fx, gameDate: '2026-03-01', state: S });
  const row = ev.why['econ.inflation'];
  assert.ok(W.whyAddsUp(row), 'satir toplami = deger');
  const w = W.whyLines('econ.inflation', row, { currency: '₺' });
  assert.deepEqual(w.lines.map((l) => [l.text, l.shown]), [['Kriz Masası tabanı', '%20'], ['Kur %20 değer kaybetti', '+6,00 puan'], ['Faiz 5 puan yükseldi', '-1,25 puan']]);
  assert.equal(w.lines[1].note, 'geçici, 6 ayda yarıya iner');
  GD.openGovDialog('TUR');
  click(inDialog('gov.why.econ.inflation'));
  await wait(10);
  assert.ok(box().querySelector('.modal.gov-why-modal'));
  const lines = box().querySelectorAll('.gov-why-line').map((n) => n.textContent);
  assert.deepEqual(lines, ['Kriz Masası tabanı%20', 'Kur %20 değer kaybettigeçici, 6 ayda yarıya iner+6,00 puan', 'Faiz 5 puan yükseldi-1,25 puan', 'Ekrandaki değer%24,75']);
  assert.match(box().textContent, /Neyden etkilenir: Kur, Faiz oranı/);
  assert.match(box().textContent, /Neyi etkiler: .*GSYİH büyümesi/);
  net.sent.length = 0;
  click(inDialog('gov.pin.econ.inflation'));
  await wait(30);
  assert.deepEqual(net.sent, [{ kind: 'gov:model', id: 'TUR', action: 'pin', key: 'econ.inflation' }]);
  assert.deepEqual(gov().model.pin, ['econ.inflation']);
  // delegasyon: sunucunun why dokumu (model gitmez); Sabitle ve Yeni denge yok
  act('gov:model', { id: 'TUR', action: 'unpin', key: 'econ.inflation' });
  act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [A.profile.id], groups: [] } } });
  await closeAll();
  viewer = A.profile.id;
  sync();
  const dcard = store.view().govs.TUR;
  assert.equal(dcard.model, undefined, 'model delegeye gitmez');
  GD.openGovDialog('TUR');
  await wait(10);
  // inceleme A2: U1 viewOfGov delegasyona why gonderir (kosullu dal kaldirildi: dokum gelmezse test kirmizi olmali)
  assert.ok(dcard.why && dcard.why['econ.inflation'], 'delegasyon sunucunun Neden? dokumunu alir');
  click(inDialog('gov.why.econ.inflation'));
  await wait(10);
  assert.match(box().textContent, /Kur %20 değer kaybetti/);
  assert.equal(inDialog('gov.pin.econ.inflation'), null);
  assert.equal(inDialog('gov.model.rebase'), null);
});

test('7.8: gozlemci (oteki izleyici): Neden? dugmesi, kaldirac ve model yok; etkin degerler ve birimler var', async () => {
  tryCard();
  act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  viewer = A.profile.id;
  sync();
  GD.openGovDialog('TUR');
  await wait(10);
  assert.equal(box().querySelector('.gov-why-btn'), null);
  assert.equal(box().querySelector('.gov-levers'), null);
  assert.equal(box().querySelector('.gov-model'), null);
  assert.equal(box().querySelector('.gov-net'), null, 'aylik net yalniz delegasyona');
  assert.equal(box().querySelector('[data-stat="fx"] .gov-dial-val').textContent, '1 $ = 50 ₺');
});

test('3.3: bag payi olan alanda kalem gorulen degeri gosterir ve tabani geriye cozer', async () => {
  tryCard({ loan: false });
  act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  sync();
  GD.openGovDialog('TUR', { focus: 'gov.tile.growth' });
  click(inDialog('gov.row.edit.econ.inflation'));
  const b = inDialog('gov.row.exact.econ.inflation');
  assert.equal(b.value, '26', 'etkin deger: 20 + 6');
  b.value = '30';
  fire(b, 'input');
  assert.match(b.closest('.gov-exact').querySelector('.gov-echo').textContent, /taban %24 olarak yazılır/);
  fire(b, 'keydown', { key: 'Enter' }); // Asama 4: Enter yazar
  await wait(700);
  assert.equal(gov().econ.inflation, 24);
});

// ---------------------------------------------------------------- kaynak ve telefon (7.9)

test('kaynak: yeni dosyalar baglam notu, LF, em dash yok, her t( iki argumanli, yasak sozcuk yok, EN tek tirnakli dizgide kesme yok; telefon 44 px', () => {
  for (const f of ['public/js/gov-why.js', 'public/js/gov-loans.js', 'public/js/currency-picker.js', 'public/js/gov-setup.js', 'public/js/gov-dialog.js', 'public/js/gov-model.js', 'public/css/gov.css']) {
    const src = read(f);
    assert.match(src.split('\n')[0], /Nomos: kurgusal Model BM kriz haritasi\./, `${f}: baglam notu`);
    assert.equal(src.includes('\u2014'), false, `${f}: em dash`);
    assert.equal(src.includes('\r'), false, `${f}: LF`);
    if (!f.endsWith('.js')) continue;
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) assert.equal(m[2], ',', `${f}: tek dilli t('${m[1]}')`);
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'/g)) {
      assert.doesNotMatch(`${m[1]} ${m[2]}`, /fact[iıİI]on/iu, `${f}: yasak kok`);
      assert.doesNotMatch(m[2], /\b[Rr]ounds?\b/, `${f}: round`);
      assert.doesNotMatch(m[1], /(^|[^\p{L}])[Tt]ur(lar)?(ı|u|da|dan|a)?(?![\p{L}])/u, `${f}: tur`);
      assert.doesNotMatch(m[2], /\\'/, `${f}: EN tek tirnakli dizgide kesme: ${m[2]}`);
    }
  }
  const css = read('public/css/gov.css');
  const phone = css.slice(css.indexOf('@media (max-width: 720px)'));
  // Asama 3 ile bilincli guncellendi: ulke durumu ve borc, Neden?, para pencerelerinin BUTUN dugmeleri 44 px (s39 dumani tarayicida olcer)
  for (const sel of ['.gov-why-btn', '.gov-cur-opt', '.gov-modal .btn', ':is(.gov-loan-modal, .gov-why-modal, .gov-cur-modal) .btn']) {
    assert.ok(phone.includes(sel), `telefon: ${sel}`);
  }
  assert.match(phone, /\.gov-loans \{ grid-template-columns: minmax\(0, 1fr\); \}/, 'kalemler alt alta');
  assert.match(phone, /\.modal\.gov-why-modal \{[^}]*bottom: 0/, 'Neden? alt cekmece');
  assert.deepEqual(css.replace(/\/\*[\s\S]*?\*\//g, '').match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi) || [], [], 'yalniz tema belirtecleri');
});

test('saf: LN ve P yardimcilari (tutar cipleri GSYIH payi kurla; para cipleri; kurgusal kod onerisi; oneri baslangic kuru olan para)', () => {
  const fx = { rates: { TRY: { perUsd: 40 } } };
  assert.deepEqual(LN.amountChips(1.2e12, 'TRY', 'USD', fx), { values: [6e8, 1.5e9, 3e9], rel: true, by: 'gdp' });
  assert.deepEqual(LN.amountChips(undefined, 'TRY', 'USD', fx).rel, false);
  assert.deepEqual(LN.loanCurrencies('TRY'), ['TRY', 'USD', 'EUR', 'CNY', 'XDR']);
  assert.deepEqual(LN.loanCurrencies('USD'), ['USD', 'EUR', 'CNY', 'XDR']);
  assert.equal(P.suggestCode('Zorbi', null), 'QZO');
  assert.equal(P.suggestCode('Zorbi', { custom: [{ code: 'QZO', name: 'x' }] }), 'QZR');
  assert.equal(P.suggestedCurrency('TUR').code, 'TRY');
  assert.equal(P.rateBadge('KPW', null), 'kur yok');
  assert.equal(P.rateBadge('TRY', fx), '1 $ = 40 ₺');
  assert.equal(P.rateStep(1, 1), 1.05);
  assert.equal(P.rateStep(1, -1, true), 0.8);
});

test('6.2, 6.3: tarih ilerleyince Durum ekraninda son ilerlemenin ozeti; kasa defterinde dis faiz kalemi; Tüm veriler satirinda Neden?', async () => {
  tryCard();
  act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  act('session:update', { patch: { settings: { gameDate: '2026-04-01' } } });
  sync();
  assert.ok(gov().model.last, 'sunucu son ilerlemeyi yazdi (U1 settleCard dali)');
  GD.openGovDialog('TUR');
  const last = box().querySelector('.gov-last');
  assert.match(last.querySelector('.gov-block-title').textContent, /^Son tarih ilerlemesi \(01\/04\/2026\)$/);
  // Asama 3 ile bilincli guncellendi: kisa yazimda ayni gorunen iki sayi yerine son deger ve fark
  assert.match(sp(last.textContent), /GSYİH: ₺1,2 Tn \(\+₺[\d,]+ Mr\)/);
  assert.match(sp(last.textContent), /Kasa \(bütçe\): ₺5 Mr \([+-]₺[\d,]+ Mn\)/);
  GD.selectTab('econ');
  const row = gov().ledger.at(-1);
  assert.ok(row.src && row.src.fxi, 'defterde dis faiz');
  const ledgerText = box().querySelectorAll('[data-part="ledger"] td').map((n) => n.textContent).join(' | ');
  assert.match(sp(ledgerText), /Gelir ve giderler \(31 gün\): gelir \+₺.*dış faiz -₺25/);
  assert.ok(inDialog('gov.why.econ.inflation'), 'Tüm veriler satirinda Neden?');
});
