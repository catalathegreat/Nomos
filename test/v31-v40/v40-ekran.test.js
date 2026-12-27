// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v40 bolum 5, ekran: D-08 (okunmamis bulten Dunya
// listesinin ustunde, sonradan giren delege), D-02 (ulke penceresi acikken Ctrl+Z ve Ctrl+Y), D-05 (haritadaki gorunurluk ile ulke
// durumunun kime acik oldugu ayri yazar). D-01: test/v39-arayuz.test.js 4.2, 7.2. Islemler GERCEK sunucu kurallarindan gecer.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { FakeEl, fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, field, modalBox, modalRoot, net, store, ui, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const docKeys = [];
document.addEventListener = (ev, fn) => { if (ev === 'keydown') docKeys.push(fn); };
document.removeEventListener = (ev, fn) => { const i = docKeys.indexOf(fn); if (i >= 0) docKeys.splice(i, 1); };

const body = dom.body;
const byId = (id, tag = 'div') => { const n = new FakeEl(tag); n.id = id; body.append(n); return n; };
const pane = byId('panel-updates');
const badge = byId('left-tab-updates-badge', 'span');
byId('left-tab-updates', 'button');
byId('screen-app');
byId('topbar-right');

const watcher = { inst: null };
globalThis.IntersectionObserver = class {
  constructor(cb) { this.cb = cb; this.targets = new Set(); watcher.inst = this; }
  observe(n) { this.targets.add(n); }
  disconnect() { this.targets.clear(); }
};
const R = await import('../../public/js/bulletin-reads.js');
R.READ_TIMING.dwellMs = 30;
R.READ_TIMING.tickMs = 10;
const U = await import('../../public/js/updates.js');
const panel = await import('../../public/js/panels/updates.js');
const W = await import('../../public/js/world-panel.js');
const GD = await import('../../public/js/gov-dialog.js');
const GC = await import('../../public/js/panels/gov-card.js');
const undo = await import('../../public/js/undo.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState, captureState } = await import('../../server/realtime.js');
const { createHistory, captureHistory } = await import('../../server/undo.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'sekmeAnahtari_v40ekr01';
let S; let masa; let d1; let obs; let eye; let hist; let clock = 1000;
const run = (kind, payload = {}) => {
  const before = captureHistory(S, captureState(S));
  const ctx = { passHash: HASH, ...(kind.startsWith('history:') ? { history: hist.forTab(S, masa, TAB) } : {}) };
  const res = applyOp(S, masa, { kind, ...payload }, ctx);
  hist.record(S, { profile: masa, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
  return res;
};
const act = (kind, payload) => run(kind, payload).data;
const sync = () => {
  const full = buildFullState(S);
  const me = eye || masa;
  store.setState({ ...filterStateFor(full, me), ...(eye ? {} : { profiles: full.profiles }) });
};
const unread = () => Number(badge.textContent || 0);
// bolumlerin paneldeki sirasi
const order = () => pane.children.map((n) => (n.classList.contains('wld-section') ? 'dunya' : n.classList.contains('upd-feed-section') ? 'bulten' : '')).filter(Boolean);
const settle = () => wait(90);
let started = false;

beforeEach(async () => {
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  eye = null;
  hist = createHistory();
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Ekran', admin: masa });
  d1 = makeProfile({ username: 'turkiye', displayName: 'Türkiye', role: 'delegate', passHash: HASH });
  obs = makeProfile({ username: 'basin', displayName: 'Basın', role: 'observer', passHash: HASH });
  S.profiles.push(d1, obs);
  act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } });
  net.sent.length = 0;
  net.answer = (kind, data) => {
    if (kind === undefined) return {};
    try { const r = run(kind, data); sync(); store.setHistory(hist.info(S, masa, TAB)); return r.data || {}; } catch (e) { return { error: e.message, errorEn: e.messageEn || e.message }; }
  };
  pane.hidden = false;
  U.resetSeenMemory();
});

function start() {
  sync();
  store.setConnected(true);
  if (started) return;
  started = true;
  panel.initUpdatesPanel();
  W.initWorldPanel({ store });
}
const read = (card) => watcher.inst.cb([{ target: card, isIntersecting: true, intersectionRatio: 1 }]);
const cards = () => pane.querySelectorAll('.upd-bulletin');
const leave = () => { pane.hidden = true; store.emit('leftTab', 'layers'); };
const back = () => { pane.hidden = false; store.emit('leftTab', 'updates'); };

test('D-08: sonradan giren delege bekleyen bultenleri okunmamis gorur, akis ustte; okurken yer degismez, panel kapanip acilinca eski sira; okunan yeniden okunmamis olmaz', async () => {
  act('gov:update', { id: 'GRC', patch: { econ: { gdp: 5 } } });
  const b1 = act('bulletin:add', { text: 'BIRINCI', visibility: { mode: 'public' } }).bulletin;
  act('bulletin:add', { text: 'IKINCI', visibility: { mode: 'public' } });
  eye = d1;
  start();
  await settle();
  W.paint();
  assert.equal(unread(), 2, 'hic acmadigi iki bulten okunmamis');
  assert.deepEqual(order(), ['bulten', 'dunya']);
  assert.match(pane.querySelector('.upd-summary').textContent, /2 okunmamış bülten/);
  assert.equal(pane.querySelectorAll('.upd-row').length, 0, 'haritanin o anki hali sel olmaz');
  // ilkini okur: sayi duser, kart ve yonga yerinde kalir
  const first = cards().find((n) => n.textContent.includes('BIRINCI'));
  read(first);
  await settle();
  assert.equal(unread(), 1);
  assert.ok(cards().includes(first), 'akis bastan kurulmadi');
  assert.match(first.textContent, /Yeni/);
  // ikincisini de okur: hicbir sey yer degistirmez (arada bir yama gelse de)
  read(cards().find((n) => n.textContent.includes('IKINCI')));
  await settle();
  assert.equal(unread(), 0);
  sync();
  await settle();
  assert.deepEqual(order(), ['bulten', 'dunya'], 'okurken yer degismez');
  leave();
  back();
  await settle();
  assert.deepEqual(order(), ['dunya', 'bulten'], 'okununca eski sira');
  assert.doesNotMatch(cards().map((n) => n.textContent).join(' '), /Yeni/);
  // ayni tarayicida yeniden giris: okunmus kalir
  const rec = JSON.parse(localStorage.getItem(U.seenKey(S.id, d1.id)));
  assert.equal(U.computeUpdates(store.view(), rec).count, 0);
  assert.ok(rec.e[`b:${b1.id}`]);
  // panel kapaliyken yeni bulten: acilinca ustte
  leave();
  act('bulletin:add', { text: 'UCUNCU', visibility: { mode: 'public' } });
  sync();
  await settle();
  back();
  await settle();
  assert.deepEqual(order(), ['bulten', 'dunya']);
  // sunucuya okundu bildirimi bugunku gibi gider
  assert.ok(net.sent.some((x) => Array.isArray(x.ids) && x.ids.includes(b1.id)));
});

test('D-08: delege Dunya listesine bakarken bulten gelirse akis uste cikar; akis zaten ekrandaysa tasinmaz; Kriz Masasinda sira hic degismez', async () => {
  act('gov:update', { id: 'GRC', patch: { econ: { gdp: 5 } } });
  eye = d1;
  start();
  await settle();
  leave(); back();
  await settle();
  W.paint();
  assert.deepEqual(order(), ['dunya', 'bulten']);
  const sec = pane.querySelector('.upd-feed-section');
  pane.getBoundingClientRect = () => ({ top: 0, bottom: 700 });
  sec.getBoundingClientRect = () => ({ top: 300, bottom: 600 });
  act('bulletin:add', { text: 'EKRANDA', visibility: { mode: 'public' } });
  sync();
  await settle();
  assert.equal(unread(), 1);
  assert.deepEqual(order(), ['dunya', 'bulten'], 'akis gorunuyordu');
  sec.getBoundingClientRect = () => ({ top: 900, bottom: 1200 });
  act('bulletin:add', { text: 'ASAGIDA', visibility: { mode: 'public' } });
  sync();
  await settle();
  assert.deepEqual(order(), ['bulten', 'dunya']);
  // gozlemci: ayni kural, okudukca duser, sunucuya bildirim gitmez
  eye = obs;
  sync();
  store.emit('viewAs');
  await settle();
  W.paint();
  assert.equal(unread(), 2);
  assert.deepEqual(order(), ['bulten', 'dunya']);
  net.sent.length = 0;
  for (const n of cards()) read(n);
  await settle();
  assert.equal(unread(), 0);
  assert.equal(net.sent.length, 0);
  // Kriz Masasi
  eye = null;
  sync();
  store.emit('viewAs');
  await settle();
  W.paint();
  assert.equal(unread(), 0, 'masa kendi bultenlerini okunmamis gormez');
  assert.deepEqual(order(), ['dunya', 'bulten']);
});

// ---------------------------------------------------------------- D-02

const press = (key, target = document.body, more = {}) => {
  let prevented = false;
  const e = { key, ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target, defaultPrevented: false, preventDefault() { prevented = true; this.defaultPrevented = true; }, ...more };
  for (const fn of [...docKeys]) fn(e);
  return prevented;
};
const kinds = () => net.sent.map((x) => x.kind).filter(Boolean);

test('D-02: ulke penceresi acikken Ctrl+Z geri, Ctrl+Y ileri alir; bekleyen yazim once gider; yazi kutusunda ve onay penceresinde karismaz', async () => {
  act('gov:update', { id: 'GRC', patch: { currency: 'EUR', econ: { gdp: 1e9, budget: 5e6, interestRate: 5 } } });
  start();
  hist = createHistory(); // sira bos: ilk hamle pencereden
  store.setHistory({ undo: 0, redo: 0 });
  undo.initUndo();
  await GD.govDialogReady();
  GD.openGovDialog('GRC');
  await wait(20);
  const box = () => modalBox();
  assert.equal(box().querySelector('.gov-modal').dataset.undo, '1');
  net.sent.length = 0;
  fire(field(box(), 'gov.step.econ.interestRate.up') || field(box(), 'gov.lever.econ.interestRate.up') || box().querySelectorAll('button').find((b) => /interestRate.*up$/.test(b.dataset.field || '')), 'click');
  assert.equal(press('z'), true);
  await wait(60);
  assert.deepEqual(kinds(), ['gov:update', 'history:undo'], 'once bekleyen yazim, sonra geri alma');
  assert.equal(S.govs.GRC.econ.interestRate, 5);
  press('y');
  await wait(30);
  assert.ok(S.govs.GRC.econ.interestRate > 5, 'ileri alindi');
  press('z', document.body, { ctrlKey: false, metaKey: true });
  await wait(30);
  assert.equal(S.govs.GRC.econ.interestRate, 5, 'Mac: Cmd');
  press('y');
  await wait(30);
  // yazi kutusu: kutunun kendi geri almasi
  net.sent.length = 0;
  const input = new FakeEl('input');
  box().querySelector('.gov-panel').append(input);
  assert.equal(press('z', input), false);
  const sel = new FakeEl('select');
  box().querySelector('.gov-panel').append(sel);
  // ustte onay penceresi: calismaz
  const asked = ui.confirmBox('Emin misiniz?');
  await wait(5);
  assert.equal(press('z'), false);
  fire(modalBox().querySelectorAll('button').find((b) => b.textContent === 'Vazgeç'), 'click');
  await asked;
  await wait(5);
  assert.deepEqual(kinds(), []);
  assert.equal(press('z', sel), true, 'acilir secim yazi kutusu degil');
  await wait(30);
  assert.deepEqual(kinds(), ['history:undo']);
  // siradan pencere: bugunku gibi kapali
  GD.closeGovDialog();
  await wait(5);
  ui.modal({ title: 'Baska', body: 'x' });
  await wait(5);
  assert.equal(press('z'), false);
});

// ---------------------------------------------------------------- D-05

test('D-05: ulke durumunu kim okur: herkes, gizli bolum, gizli devlet; kartta ve olusturma yazisinda', () => {
  start();
  const h = {};
  assert.match(GC.govSection('GRC', h).textContent, /Ülke durumunu herkes okur\./);
  act('gov:update', { id: 'GRC', patch: { econ: { gdp: 5 }, secret: ['econ', 'health'] } });
  sync();
  const who = (id) => GC.govSection(id, h).querySelector('[data-part="audience"]').textContent;
  assert.equal(who('GRC'), 'Ülke durumunu herkes okur; gizli bölümleri (Ekonomi, Sağlık) yalnız delegasyonu görür.');
  const hid = act('layer:create', { layer: { name: 'Kapalı', visibility: { mode: 'admin' } } }).layer;
  const SQ = { type: 'Polygon', coordinates: [[[20, -25], [24, -25], [24, -21], [20, -21], [20, -25]]] };
  const st = act('item:create', { item: { type: 'polygon', kind: 'state', layerId: hid.id, geometry: SQ, title: 'Gizli devlet' } }).item;
  act('gov:update', { id: st.id, patch: { econ: { gdp: 5 } } });
  sync();
  assert.equal(who(st.id), 'Ülke durumunu yalnız bu ülkeyi haritada görenler okur.');
  act('item:update', { id: st.id, patch: { visibility: { mode: 'public' } } });
  sync();
  assert.equal(who(st.id), 'Ülke durumunu herkes okur.');
  // delegede bu satir yok
  eye = d1;
  sync();
  assert.equal(GC.govSection('GRC', h).querySelector('[data-part="audience"]'), null);
});
