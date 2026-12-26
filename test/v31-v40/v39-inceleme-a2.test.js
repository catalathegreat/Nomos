// Nomos: kurgusal Model BM kriz haritasi. SPEC-v39 Asama 2 bagimsiz inceleme: kullanici akisi uctan uca (Kriz Masasi Botsvana
// icin para secer, USD borc alir, kur soku verir, +1 ay ilerletir, sonucu "Neden?"de okur; hicbir yerde serbest metin yazmaz ya da birim
// tahmin etmez) ve incelemede bulunan baglanti hatalarinin bekcileri. GERCEK sunucu kurallariyla (server/ops.js applyOp); sahte olan
// yalniz soket ve sayfadir. Butun kurlar ve tutarlar komitenin kurgusudur; hicbir gercek ulkenin verisi degildir. Zararsiz test.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const { seedRate } = await import('../../shared/currencies.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const NAMES = { BWA: 'Botsvana', TUR: 'Türkiye' };
GD.setGovNames({ nameOf: (c) => NAMES[c] || c, choices: () => [] });
GD.setFxOpener(() => {});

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
const closeAll = async () => { GD.closeGovDialog(); await wait(5); modalRoot.replaceChildren(); };
const gov = (id = 'BWA') => (S.govs || {})[id] || null;
const sp = (v) => String(v).replace(/[  ]/g, ' ');
const ROOT = () => (modalRoot.children[0] ? modalRoot.children[0].querySelector('.gov-modal') : null);
const inGov = (f) => field(ROOT(), f);
// Kullanicinin yazi yazabilecegi kutular (dugme ve onay kutusu disi)
const textBoxes = (root) => root.querySelectorAll('input, textarea').filter((n) => !['checkbox', 'radio', 'range', 'button'].includes(String(n.getAttribute('type') || 'text')));

beforeEach(async () => {
  await closeAll();
  await GD.govDialogReady();
  viewer = null;
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } });
  A = act('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'ukuzey', password: 'Cok-Gizli-9173' }, faction: {} });
  act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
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

test('kullanici akisi: Botsvana para (BWP) secilir, USD borc alinir, kur soku, +1 ay, sonuc Neden? ve defterde; hic yazi yazilmaz', async () => {
  // 1. kurulum: sahip ulkenin parasi (pula) onerilir, kur baslangic kurundan; yazi kutusu yok
  GD.openGovDialog('BWA');
  assert.match(box().querySelector('.gov-setup-cur-text').textContent, /\(BWP\)/);
  assert.equal(textBoxes(box()).length, 0, 'kurulumda yazi kutusu yok');
  click(inDialog('gov.profile.middle'));
  click(inDialog('gov.setup.done'));
  await wait(30);
  assert.equal(gov().currency, 'BWP');
  assert.equal(S.settings.fx.rates.BWP.perUsd, seedRate('BWP'), 'K-A: kur ayni islemde tohumlandi');
  assert.equal(gov().model.v, 1, 'bagli ekonomi acik dogdu');
  // 2. Durum ekraninda "Borç" bolumunden "Yeni borç al": USD cipi, tutar cipi, faiz cipi; yazi yok
  click(inGov('gov.loans.take'));
  await wait(10);
  assert.ok(box().querySelector('.modal.gov-loan-modal'));
  assert.equal(textBoxes(box()).length, 0, 'borc penceresinde yazi kutusu yok');
  click(inDialog('gov.loan.cur.USD'));
  click(inDialog('gov.loan.amount.0'));
  click(inDialog('gov.loan.rate.1'));
  assert.match(sp(box().querySelector('.gov-loan-preview').textContent), /1 USD = [\d,.]+ BWP/, 'onizleme birimi ve kuru yazar');
  net.sent.length = 0;
  click(inDialog('gov.loan.ok'));
  await wait(30);
  assert.equal(sent('gov:loan').length, 1);
  assert.equal(gov().loans.length, 2, 'kurulumun dolar kalemi (SPEC-v42 2.5) ve yeni borc');
  const loan = gov().loans[1];
  assert.equal(loan.cur, 'USD');
  const { k } = loan;
  const local0 = loan.amount * S.settings.fx.rates.BWP.perUsd;
  // 3. kur soku: BWP -%20 (kaldirac cipi; 600 ms birlesir, tek fx:update)
  net.sent.length = 0;
  click(inGov('gov.lever.fx.-20'));
  await wait(700);
  assert.deepEqual(sent('fx:'), [{ kind: 'fx:update', shock: { code: 'BWP', pct: -20 } }]);
  const rate = S.settings.fx.rates.BWP;
  assert.ok(rate.ref > rate.perUsd * 0.7 && rate.perUsd > rate.ref, 'sok referansi eski kur');
  const loanCard = ROOT().querySelector(`[data-loan="${k}"] .gov-loan-local`);
  assert.ok(loanCard, 'yerel karsilik borc panosunda');
  // 4. +1 ay (Kriz Masasinin tarih ilerletmesi): dis faiz kasadan duser, defter satirinda kalemi yazar
  const before = gov().econ.budget;
  act('session:update', { patch: { settings: { gameDate: '2026-04-01' } } });
  sync();
  const row = gov().ledger.at(-1);
  assert.ok(row.src && row.src.fxi > 0, 'defterde dis faiz');
  assert.ok(gov().econ.budget !== before);
  assert.ok(gov().model.last, 'son ilerleme ozeti');
  // 5. Neden? enflasyonda kur sok payi okunur
  await wait(10);
  click(inGov('gov.why.econ.inflation'));
  await wait(10);
  assert.match(box().textContent, /Kur %[\d,]+ değer kaybetti/);
  assert.ok(local0 > 0);
});

test('K-A: borc kalemi parasinin oturumda kuru yoksa baslangic kuru vardir; "Borcu al" pasif kalmaz ve onizleme baslangic kuruyla', async () => {
  act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { gdp: 1.2e12, budget: 5e9 } } });
  sync();
  assert.equal(S.settings.fx.rates.EUR, undefined, 'EUR kuru oturumda yok');
  assert.ok(seedRate('EUR') > 0, 'EUR icin baslangic kuru var');
  GD.openGovDialog('TUR');
  click(inGov('gov.loans.take'));
  await wait(10);
  click(inDialog('gov.loan.cur.EUR'));
  assert.equal(inDialog('gov.loan.ok').disabled, false, 'sunucu EUR kurunu ayni islemde tohumlar (K-A): dugme pasif olmamali');
  assert.match(sp(box().querySelector('.gov-loan-preview').textContent), /1 EUR = [\d,.]+ TRY/);
  net.sent.length = 0;
  click(inDialog('gov.loan.ok'));
  await wait(30);
  assert.equal(gov('TUR').loans[0].cur, 'EUR');
  assert.equal(S.settings.fx.rates.EUR.perUsd, seedRate('EUR'), 'tohumlandi');
});

test('4.6 adim 3: kuru eksik kalem tarihle islenmeyince (settle.skippedLoans) Kriz Masasi kisa uyari gorur', async () => {
  const GDT = await import('../../public/js/gamedate.js');
  act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { gdp: 1e9, budget: 1e6 } } });
  act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'KPW', amount: 1000, rate: 5 } });
  const r = act('session:update', { patch: { settings: { gameDate: '2026-04-01' } } });
  sync();
  assert.ok(r.settle && r.settle.skippedLoans && r.settle.skippedLoans.length === 1, 'sunucu kuru eksik kalemi bildirir');
  const text = await GDT.noticeSettleSkipped(r);
  assert.match(text, /Türkiye: 1 borç kaleminin faizi ve vadesi işlenmedi \(kur yok: KPW\)/);
});

test('4.5: kalemli kartta "Tüm veriler > Kasa" aylik neti ve kenar panelinin ozeti dis faizi de sayar (Durum ekraniyla ayni deger)', async () => {
  const M = await import('../../public/js/gov-model.js');
  act('gov:update', { id: 'TUR', patch: { currency: 'TRY', baseIncome: 2e6, baseExpense: 1e6, econ: { budget: 5e9 } } });
  act('fx:update', { rates: { TRY: 40 } });
  act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 100000, rate: 6 } });
  sync();
  // 100.000 x %6 / 12 = 500 USD = 20.000 TRY dis faiz; aylik net 1.000.000 - 20.000
  const sum = M.summaryOf(gov('TUR'), { state: store.raw, owner: 'TUR', gameDate: '2026-03-01', desk: true });
  assert.equal(sum.monthly, 980000, 'ozet (kenar paneli, Tüm veriler) dis faizi sayar');
  GD.openGovDialog('TUR');
  GD.selectTab('econ');
  const line = box().querySelectorAll('.gov-field.ro').find((n) => /Aylık net/.test(n.querySelector('.gov-label').textContent));
  assert.ok(line);
  assert.equal(line.querySelector('.gov-value').textContent, M.signedMoney(980000, '₺'));
});

test('4.6 adim 3: "Gelir ve giderleri şimdi işle" (gov:settle) kuru eksik kalemi de uyarir', async () => {
  const { dom } = await import('../yardimcilar/v25-komutanlik-ortak.js');
  act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { gdp: 1e9, budget: 1e6 } } });
  act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'KPW', amount: 1000, rate: 5 } });
  S.govs.TUR = { ...S.govs.TUR, settledThrough: '2026-02-01' }; // eski kayit: islenmis gun oyun tarihinin gerisinde
  sync();
  dom.toasts.replaceChildren();
  assert.equal(await GD.settleOwner('TUR'), true);
  await wait(20);
  const texts = dom.toasts.children.map((n) => n.textContent);
  assert.ok(texts.some((x) => /Türkiye: 1 borç kaleminin faizi ve vadesi işlenmedi \(kur yok: KPW\)/.test(x)), texts.join(' | '));
});
