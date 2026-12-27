// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v36 asama 2B iki bagimsiz incelemenin duzeltmeleri:
// telefonda uzun bildirim kesilmez (uc satir, dokununca acilir), Baslangic karti ilk acilis karti kapaninca hemen gelir, hazir
// hukumet kartlari ilk gorevi tamamlamaz (pencere acilinca tamam), telefonda "Isaret aracini sec" sol paneli kapatir, kart
// gorunurken Komutanliklar tanitimi cizilmez (kart onun yerine), Savas'tan Taraflar'a giden dugme odagi kaybetmez, eslestirme
// seridi sonuc anlatir. Sahte DOM: v25-komutanlik-ortak.js sahnesi.
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ADMIN, ctx, dom, field, mapWrap, mk, modalRoot, setWorld, treeHost, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const ROOT = new URL('../../', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

// Sahte MutationObserver: izlenen dugum icin geri cagrilar elle tetiklenir (tarayicida cocuk eklenip cikinca)
const observers = [];
globalThis.MutationObserver = class {
  constructor(fn) { this.fn = fn; this.node = null; }
  observe(node) { this.node = node; observers.push(this); }
  disconnect() { const i = observers.indexOf(this); if (i >= 0) observers.splice(i, 1); this.node = null; }
};
const mutate = (node) => { for (const o of [...observers]) if (o.node === node) o.fn([]); };

if (!FakeEl.prototype.before) FakeEl.prototype.before = function b(...nodes) { for (const n of nodes) this.parentNode.insertBefore(n, this); };
if (!FakeEl.prototype.after) FakeEl.prototype.after = function a(...nodes) { for (const n of nodes.reverse()) this.parentNode.insertBefore(n, this.nextSibling); };

const UI = await import('../../public/js/ui.js');
const LP = await import('../../public/js/panels/layers.js');
const T = await import('../../public/js/panels/command-tree.js');
const SC = await import('../../public/js/panels/start-card.js');
const PM = await import('../../public/js/panels/party-match.js');
const { store } = await import('../../public/js/store.js');

const startCard = () => dom.body.querySelector('#start-tasks');
const taskDone = (key) => startCard().querySelectorAll('li.st-task').find((n) => n.dataset.task === key).classList.contains('done');
const SID = 's_k3';
const SESSION = { id: SID, rev: 1, name: 'Deneme', settings: { gameDate: '1982-06-01' } };

before(() => {
  setWorld();
  LP.init({});
  T.initCommandTree(ctx());
});

beforeEach(() => {
  for (const k of [SC.LS_START_TASKS, T.LS_INTRO, `nomos.startCard.${SID}`]) localStorage.removeItem(k);
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  dom.body.classList.remove('left-collapsed');
});

// ================================================================ bildirim (telefonda kesilmez)

test('bildirim: kisaltilmis metne ilk tik acar ve kapatmaz, ikinci tik kapatir; kisalmamis bildirimde tik kapatir', () => {
  setWorld();
  const node = UI.toast('Zahrani Rafinerisi eklendi: Lübnan aylık neti -1 Mn LBP -> +1,6 Mn LBP', 'info', 50, { action: { label: 'Haritada göster', onClick() {} } });
  const text = node.querySelector('.toast-text');
  text.scrollHeight = 96; text.clientHeight = 54; // telefonda uc satira kisaldi
  assert.equal(UI.toastClipped(node), true);
  fire(node, 'click');
  assert.ok(node.classList.contains('open'), 'acildi');
  assert.ok(dom.toasts.children.includes(node), 'ilk tik kapatmadi');
  assert.equal(UI.toastClipped(node), false, 'acik bildirim kisaltilmis sayilmaz');
  fire(node, 'click');
  assert.equal(dom.toasts.children.includes(node), false, 'ikinci tik kapatti');
  const short = UI.toast('Kaydedildi', 'ok', 50);
  const st = short.querySelector('.toast-text');
  st.scrollHeight = 20; st.clientHeight = 20; st.scrollWidth = 80; st.clientWidth = 200;
  fire(short, 'click');
  assert.equal(dom.toasts.children.includes(short), false, 'kisa bildirim tikla kapanir (eski davranis)');
  const err = UI.toast('Uzun hata', 'error', 50);
  const et = err.querySelector('.toast-text');
  et.scrollHeight = 200; et.clientHeight = 20;
  assert.equal(UI.toastClipped(err), false, 'hata bildirimi hic kisaltilmaz');
});

test('bildirim CSS: telefonda metin tek satira kesilmez; en cok uc satir, acilinca tam; eylem sagda; hata kurala girmez', () => {
  const shell = read('public/css/shell.css');
  const at = shell.indexOf('@media (max-width: 560px) {\n  .toast:not(.error)');
  assert.ok(at > 0, 'telefon bildirim blogu');
  const block = shell.slice(at, shell.indexOf('\n}\n', at));
  assert.doesNotMatch(block, /\.toast-text \{[^}]*white-space: nowrap/, 'metin tek satira zorlanmaz');
  assert.doesNotMatch(block, /text-overflow: ellipsis/, 'tek satir uc noktasi yok');
  assert.match(block, /\.toast:not\(\.error\) \.toast-text \{[^}]*-webkit-line-clamp: 3; line-clamp: 3;/);
  assert.match(block, /\.toast\.open:not\(\.error\) \.toast-text \{ display: block; overflow: visible; -webkit-line-clamp: none; line-clamp: none; \}/);
  assert.match(block, /\.toast:not\(\.error\) \{ display: flex; flex-wrap: wrap;/, 'uzun metin kendi satirina kirilir');
  assert.doesNotMatch(block, /flex-wrap: nowrap/, 'altlik bildirimi de kesilmez');
  const ui = read('public/js/ui.js');
  assert.match(ui, /if \(toastClipped\(node\)\) \{\n\s+node\.classList\.add\('open'\);/);
});

// ================================================================ Baslangic karti

test('kart: haritanin ustundeki kart kapatilinca paneldeki de gelmez (SPEC-v46 AR-13: tek kart)', () => {
  const first = new FakeEl('section');
  first.id = 'start-card';
  mapWrap.append(first);
  setWorld({ session: SESSION });
  SC.renderStartCard();
  assert.equal(startCard().hidden, true, 'ilk acilis karti varken beklemede');
  first.remove();
  SC.renderStartCard();
  assert.equal(startCard().hidden, false);
  localStorage.setItem(`nomos.startCard.${SID}`, 'closed');
  SC.renderStartCard();
  assert.equal(startCard().hidden, true);
});

test('kart: isaretler komitenin durumundan; hepsi tamam komitede hic cikmaz, goz onunde bitince "Hepsi tamam" der (SPEC-v46 AR-13)', () => {
  const unit = mk('a1', 14, { forces: [{ typeId: 't_inf', count: 10 }] });
  setWorld({ me: ADMIN, profiles: [ADMIN], factions: [], session: { ...SESSION, settings: {} }, govs: {}, items: [] });
  SC.renderStartCard();
  assert.deepEqual(['parties', 'countries', 'date', 'units'].map(taskDone), [false, false, false, false]);
  assert.ok(field(startCard(), 'start.parties'));
  const all = { me: ADMIN, session: SESSION, govs: { LBN: { id: 'LBN' } }, items: [unit] };
  store.setState({ ...store.raw, ...all, profiles: [ADMIN, { id: 'p1', role: 'delegate' }] });
  SC.renderStartCard();
  assert.equal(startCard().hidden, false);
  assert.match(startCard().textContent, /Hepsi tamam/);
  fire(field(startCard(), 'start.done'), 'click');
  localStorage.removeItem(SC.LS_START_TASKS);
  SC.renderStartCard();
  assert.equal(startCard().hidden, true, 'yeni tarayicida 0/4 demez: is bitmis');
});

test('kart: telefonda "Isaret aracini sec" sol paneli kapatir (harita ve arac gorunur); masada panel acik kalir', async () => {
  setWorld({ session: SESSION, govs: { LBN: { id: 'LBN' } }, items: [] });
  SC.renderStartCard();
  fire(field(startCard(), 'start.units'), 'click');
  assert.equal(dom.body.classList.contains('left-collapsed'), false, 'masa');
  await wait(5);
  globalThis.matchMedia = (q) => ({ matches: q === '(max-width: 720px)', addEventListener() {}, removeEventListener() {} });
  fire(field(startCard(), 'start.units'), 'click');
  assert.equal(dom.body.classList.contains('left-collapsed'), true, 'telefon: panel kapandi');
  await wait(5);
});

test('kart gorunurken Komutanliklar tanitimi cizilmez (kart onun yerine); kart kapaninca tanitim doner, "Komutanlik koy" hep durur', async () => {
  setWorld({ me: ADMIN, govs: {}, items: [mk('a1', 14, { forces: [{ typeId: 't_inf', count: 10 }] })] });
  SC.renderStartCard();
  T.drawTreeNow();
  assert.equal(SC.startCardVisible(), true);
  assert.equal(treeHost.querySelector('.cmd-intro'), null, 'iki tanitim ust uste yok');
  assert.ok(field(treeHost, 'tree.place'), 'Komutanlik koy (s28)');
  fire(field(startCard(), 'start.close'), 'click');
  assert.equal(SC.startCardVisible(), false);
  await wait(60); // agac kart kapaninca yeniden cizilir (schedule)
  assert.ok(treeHost.querySelector('.cmd-intro'), 'tanitim kendi yerinde');
  assert.ok(field(treeHost, 'tree.place'));
});

// ================================================================ Savas -> Taraflar odagi

test('Savas: "Taraflar sekmesi" dugmesi odagi Taraflar\'daki "Taraf ekle"ye, o yoksa sekme dugmesine verir', async () => {
  const W = await import('../../public/js/panels/war.js');
  const tabs = new FakeEl('div');
  tabs.id = 'left-tabs';
  const tabBtn = new FakeEl('button');
  tabBtn.dataset.tab = 'profiles';
  tabBtn.setAttribute('data-tab', 'profiles');
  tabs.append(tabBtn);
  const profiles = new FakeEl('div');
  profiles.id = 'panel-profiles';
  const add = new FakeEl('button');
  add.dataset.field = 'act.addProfile';
  add.setAttribute('data-field', 'act.addProfile');
  profiles.append(add);
  dom.body.append(tabs, profiles);
  assert.equal(W.partiesFocusTarget(), add);
  const pane = new FakeEl('div');
  pane.id = 'panel-war';
  dom.body.append(pane);
  setWorld({ relations: { 'f_blue|f_red': 'hostile', 'f_red|f_blue': 'hostile' } });
  W.initWarPanel();
  await wait(10);
  const go = field(pane, 'act.toParties');
  go.focus();
  fire(go, 'click');
  await wait(5);
  assert.equal(document.activeElement, add, 'odak Taraf ekle dugmesinde');
  add.remove();
  assert.equal(W.partiesFocusTarget(), tabBtn, 'Taraf ekle yoksa sekme dugmesi');
  for (const n of [tabs, profiles, pane]) n.remove();
});

// ================================================================ eslestirme seridi

test('eslestirme seridi: eslesen cift yokken de neyin eksik oldugunu ve sonucu soyler', async () => {
  const m = (rows, signIns, armies) => ({ rows, signIns, armies });
  const tr = PM.matchBannerText(m([{ profileId: '' }, { profileId: '' }], [{}, {}, {}], 2));
  assert.equal(tr, '2 ordunun girişi yok, 3 girişin ordusu yok: eşleştirince her taraf tek kartta toplanır.');
  assert.doesNotMatch(tr, /ayrı duruyor/, 'bulgu 12 cumlesi kalkti');
  const { setLang } = await import('../../shared/i18n.js');
  setLang('en', { reload: false });
  try {
    assert.equal(PM.matchBannerText(m([{ profileId: '' }], [{}], 1)), '1 army without a sign-in, 1 sign-in without an army: match them and each party sits on one card.');
  } finally { setLang('tr', { reload: false }); }
});
