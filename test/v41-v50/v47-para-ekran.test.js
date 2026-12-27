// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v47 B1, B3, B4, ekran: "Başka ülkeye para ver" penceresi iki kasayi sunucunun
// hesabiyla gosterir ve tek islem yollar; dis destek ayari; defter ve gidis metinleri. GERCEK sunucu kurallari; sahte olan yalniz soket ve sayfadir.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';

const GD = await import('../../public/js/gov-dialog.js');
const M = await import('../../public/js/gov-model.js');
const { trendSummary } = await import('../../public/js/gov-trend.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor, HIDDEN_OWNER } = await import('../../shared/visibility.js');
const { FILL_CASH } = await import('../../shared/gov-real.js');

const NAMES = { TUR: 'Türkiye', SYR: 'Suriye', UKR: 'Ukrayna' };
GD.setGovNames({ nameOf: (c) => NAMES[c] || c, both: () => null, choices: () => [] });
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, masa), profiles: st.profiles }); };
const at = (f) => field(modalBox(), f);

beforeEach(async () => {
  for (let i = 0; i < 4 && modalRoot.childNodes.length; i++) { GD.closeGovDialog(); await wait(5); }
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Para', admin: masa });
  net.sent.length = 0;
  net.answer = (kind, data) => { const r = act(kind, data); sync(); return r || {}; };
  act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  act('gov:setup', { list: [['TUR', FILL_CASH], ['SYR', false], ['UKR', true]].map(([id, fill]) => ({ id, kind: 'real', fill })) });
  sync();
  await GD.govDialogReady();
});

test('pencere: ulke secilmeden gonderilmez; iki kasa once ve sonra, bos kasa notu; borc secilince faiz ve vade; tek gov:pay', async () => {
  GD.openGovDialog('TUR');
  await wait(30);
  fire(at('gov.pay'), 'click');
  for (let i = 0; i < 40 && !at('gov.pay.ok'); i++) await wait(10);
  assert.equal(at('gov.pay.ok').disabled, true);
  const sel = at('gov.pay.other');
  sel.value = 'SYR';
  fire(sel, 'change');
  assert.equal(at('gov.pay.ok').disabled, false);
  const rows = () => modalBox().querySelectorAll('.gov-pay-row').map((r) => r.textContent);
  assert.match(rows()[0], /Türkiye-₺.* → ₺/);
  assert.match(rows()[1], /Suriye\+.*boş → /);
  assert.ok(modalBox().querySelector('[data-part="opens"]'));
  assert.equal(at('gov.pay.rate.5'), null);
  fire(at('gov.pay.mode.loan'), 'click');
  fire(at('gov.pay.cur.USD'), 'click');
  fire(at('gov.pay.rate.5'), 'click');
  fire(at('gov.pay.due.1'), 'click');
  fire(at('gov.pay.amount.0'), 'click');
  // yon cevrilince kasasi bos veren borca yazar
  fire(at('gov.pay.swap'), 'click');
  assert.ok(modalBox().querySelector('[data-short="debt"]'));
  fire(at('gov.pay.swap'), 'click');
  const before = S.govs.TUR.econ.budget;
  fire(at('gov.pay.ok'), 'click');
  await wait(20);
  const sent = net.sent.filter((x) => (x.kind || x[0]) === 'gov:pay');
  assert.equal(sent.length, 1);
  const L = S.govs.SYR.loans.at(-1);
  assert.deepEqual([L.cur, L.rate, L.due, L.lender], ['USD', 5, '2027-03-01', 'TUR']);
  assert.ok(S.govs.TUR.econ.budget < before && S.govs.SYR.econ.budget > 0);
});

test('pencere: ulke secilmeden yon cevrilince de "Öteki ülkeyi seçin"; oteki masa kasayi oynatinca onizleme yenilenir; cift basis tek islem yollar', async () => {
  GD.openGovDialog('TUR');
  await wait(30);
  fire(at('gov.pay'), 'click');
  for (let i = 0; i < 40 && !at('gov.pay.ok'); i++) await wait(10);
  fire(at('gov.pay.swap'), 'click');
  assert.match(modalBox().querySelector('.gov-pay-preview').textContent, /^Öteki ülkeyi seçin\.$/);
  assert.equal(at('gov.pay.ok').disabled, true);
  fire(at('gov.pay.swap'), 'click');
  const sel = at('gov.pay.other');
  sel.value = 'SYR';
  fire(sel, 'change');
  const cash = () => modalBox().querySelector('.gov-pay-cash').textContent;
  const was = cash();
  act('gov:ledger', { id: 'TUR', amount: 3e13 });
  sync();
  store.emit('change', {});
  assert.notEqual(cash(), was);
  const ok = at('gov.pay.ok');
  fire(ok, 'click');
  fire(ok, 'click');
  await wait(30);
  assert.equal(net.sent.filter((x) => (x.kind || x[0]) === 'gov:pay').length, 1);
  assert.equal(S.govs.SYR.ledger.filter((r) => r.loan && r.loan.kind === 'got').length, 1);
});

test('yeni borc penceresinde cift basis tek islem yollar', async () => {
  GD.openGovDialog('TUR');
  await wait(30);
  fire(at('gov.loans.take'), 'click');
  for (let i = 0; i < 40 && !at('gov.loan.ok'); i++) await wait(10);
  const ok = at('gov.loan.ok');
  fire(ok, 'click');
  fire(ok, 'click');
  await wait(30);
  assert.equal(net.sent.filter((x) => (x.kind || x[0]) === 'gov:loan').length, 1);
});

test('dis destek: yalniz satiri olan ulkede; "Kapalı" tek islem, "Baştaki hâline dön" geri getirir', async () => {
  GD.openGovDialog('TUR');
  await wait(30);
  assert.equal(at('gov.aid'), null);
  GD.closeGovDialog();
  await wait(10);
  GD.openGovDialog('UKR');
  await wait(30);
  assert.match(modalBox().textContent, /Dış destek \(oyun değeri\): yılda GSYİH'nin %/);
  fire(at('gov.aid'), 'click');
  for (let i = 0; i < 40 && !at('gov.aid.0'); i++) await wait(10);
  fire(at('gov.aid.0'), 'click');
  await wait(20);
  assert.equal(S.govs.UKR.model.anc.aid, 0);
  // topragi alan ulkeye karisan 0 destek: baslangicta destegi olmayan ulkede satir cikmaz
  S.govs.TUR = { ...S.govs.TUR, model: { ...S.govs.TUR.model, anc: { ...S.govs.TUR.model.anc, aid: 0 } } };
  sync();
  fire(at('gov.aid'), 'click');
  for (let i = 0; i < 40 && !at('gov.aid.reset'); i++) await wait(10);
  fire(at('gov.aid.reset'), 'click');
  await wait(20);
  assert.equal('aid' in S.govs.UKR.model.anc, false);
  GD.closeGovDialog();
  await wait(10);
  GD.openGovDialog('TUR');
  await wait(30);
  assert.ok(at('gov.pay') && !at('gov.aid'));
});

test('metinler: defter satiri karsi ulkeyi yazar; rakibin kasasinin gidisi "yaklaşık" der, kendininki demez', () => {
  const row = (kind, who) => ({ amount: -5, loan: { k: 'hibe', kind, cur: 'USD', amt: 2e9, perUsd: 40, who } });
  const opt = { symOf: () => '$', nameOf: (id) => ({ SYR: 'Suriye', [HIDDEN_OWNER]: 'Gizli devlet' })[id] };
  assert.match(M.ledgerText(row('give', 'SYR'), opt), /Hibe verildi: Suriye, \$2\sMr\s\(kur 40\)/);
  assert.match(M.ledgerText(row('got', HIDDEN_OWNER), opt), /Hibe alındı: Gizli devlet/);
  assert.match(M.ledgerText(row('lend', 'SYR'), opt), /Borç verildi: Suriye/);
  assert.match(M.ledgerText(row('lend'), opt), /Borç verildi: \$2\sMr/);
  const series = [{ date: '2026-01-01', y: 2.1e12 }, { date: '2026-06-01', y: 1.4e12 }];
  assert.match(trendSummary(3, series, '₺', 'say'), /yaklaşık ₺2,1\sTn → yaklaşık ₺1,4\sTn/);
  assert.ok(!/yaklaşık|~/.test(trendSummary(3, series, '₺')));
  assert.ok(!/yaklaşık/.test(trendSummary(4, series, '₺', 'say')), 'GSYIH yuvarlanmaz');
});
