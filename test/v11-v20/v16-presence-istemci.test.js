// SPEC-v16 bolum 5 (kol C): kriz ekibinde "kim duzenliyor", istemci modulu (public/js/presence.js). Kurgusal Model BM
// kriz haritasi ve masa oyunu; zararsiz arayuz kodu. Gercek store, sahte harita, sahte Leaflet ve sahte DOM ile:
// 250 ms geciktirilmis gonderim, tekli ve coklu secim (store.selectMany), 50 tavani, taraf gozu ve sunumda [],
// delege hicbir sey gondermez, baglanti kopunca kayitlar silinir ve ilk tam durumdan sonra secim yeniden gider,
// yonga metinleri ve konumu, ad textContent ile, renk yok, aria-hidden ve zm-noprint, silinmis ogede ve yerel gizli
// katmanda yonga yok, oge tasininca yonga izler, #presence-note satiri ve ayni metin yeniden yazilmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

// ---------------------------------------------------------------- sahte tarayici
function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = memStore();
globalThis.localStorage.setItem('nomos.lang', 'tr');
globalThis.sessionStorage = memStore();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) { super(); this.tagName = String(tag).toUpperCase(); this.childNodes = []; this.attrs = {}; this.style = {}; this.className = ''; this._text = ''; this.writes = 0; this.hidden = false; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  append(...n) { this.childNodes.push(...n); }
  set textContent(v) { this._text = String(v); this.writes++; this.childNodes = []; }
  get textContent() { return this._text + this.childNodes.map((c) => c.textContent || '').join(''); }
  set innerHTML(v) { throw new Error('innerHTML kullanilmamali'); }
  addEventListener() {}
  removeEventListener() {}
}
globalThis.Node = FakeNode;
const note = new FakeEl('div');
note.hidden = true;
note.attrs = { id: 'presence-note', role: 'status' };
globalThis.document = {
  documentElement: new FakeEl('html'), body: new FakeEl('body'), activeElement: null,
  createElement: (t) => new FakeEl(t), createTextNode: (t) => ({ textContent: String(t) }),
  getElementById: (id) => (id === 'presence-note' ? note : null), querySelector: () => null, addEventListener() {}, removeEventListener() {},
};

// sahte Leaflet: yalniz modulun kullandiklari
const FakeL = {
  divIcon: (o) => ({ options: o }),
  marker: (ll, o) => ({ ll, options: o, on() { return this; }, getElement() { return null; } }),
  layerGroup: () => ({ layers: [], addTo() { return this; }, addLayer(l) { this.layers.push(l); }, clearLayers() { this.layers = []; } }),
};
function fakeMap() {
  const panes = {};
  return { panes, getPane: (n) => panes[n], createPane: (n) => { panes[n] = { style: {} }; return panes[n]; } };
}
function fakeTimers() {
  const list = [];
  return {
    list,
    setTimer: (fn, ms) => { const h = { fn, ms, done: false }; list.push(h); return h; },
    clearTimer: (h) => { if (h) h.done = true; },
    run() { const due = list.filter((h) => !h.done); for (const h of due) { h.done = true; h.fn(); } return due.length; },
    pending() { return list.filter((h) => !h.done); },
  };
}

const { store } = await import('../../public/js/store.js');
const PR = await import('../../public/js/presence.js');

const ADMIN = { id: 'p_admin', role: 'admin', username: 'km', displayName: 'Kriz Masası', groupIds: [] };
const ADMIN2 = { id: 'p_ayse', role: 'admin', username: 'ayse', displayName: 'Ayşe', groupIds: [], color: '#ff0000' };
const ADMIN3 = { id: 'p_can', role: 'admin', username: 'can', displayName: '', groupIds: [] };
const XSS = { id: 'p_xss', role: 'admin', username: 'x', displayName: '<img src=x onerror=1>', groupIds: [] };
const DEL = { id: 'p_del', role: 'delegate', username: 'taraf', displayName: 'Taraf', groupIds: [], canEdit: true };
const point = (x, y) => ({ type: 'Point', coordinates: [x, y] });
function baseState(me = ADMIN, extraItems = []) {
  const items = [];
  for (let i = 0; i < 60; i++) items.push({ id: `i${i}`, layerId: 'l_pub', type: 'marker', title: `Öğe ${i}`, geometry: point(i % 30, 1 + (i % 7)), visibility: { mode: 'inherit' } });
  items.push({ id: 'h1', layerId: 'l_adm', type: 'marker', title: 'Gizli', geometry: point(5, 5), visibility: { mode: 'inherit' } });
  items.push({ id: 't1', layerId: 'l_pub', type: 'label', title: 'Metin', style: { fontSize: 20 }, geometry: point(6, 6), visibility: { mode: 'inherit' } });
  items.push({ id: 'c1', layerId: 'l_pub', type: 'circle', radiusKm: 30, geometry: point(7, 7), visibility: { mode: 'inherit' } });
  return {
    session: { id: 's_v16c', rev: 1, name: 'Deneme' },
    me,
    profiles: [ADMIN, ADMIN2, ADMIN3, XSS, DEL],
    groups: [],
    layers: [
      { id: 'l_pub', name: 'Açık', order: 0, visibility: { mode: 'public' } },
      { id: 'l_adm', name: 'Gizli', order: 1, visibility: { mode: 'admin' } },
    ],
    items: [...items, ...extraItems],
    countries: {},
    palette: [],
  };
}

// Her test temiz store ve yeni modul denetleyicisi
function setup({ me = ADMIN, connected = true } = {}) {
  store.reset();
  store.setConnected(false);
  store.setState(baseState(me));
  if (connected) store.setConnected(true);
  const sent = [];
  const emit = (ev, p) => sent.push([ev, p]);
  const timers = fakeTimers();
  const map = fakeMap();
  note.textContent = '';
  note.hidden = true;
  note.writes = 0;
  // ctx.api main.js'teki gibi REST yardimcilari (soket gondermez); gonderim opts.emit ile gozlenir
  const ctl = PR.createPresenceClient({ store, map, api: { get() {} } }, { L: FakeL, doc: globalThis.document, setTimer: timers.setTimer, clearTimer: timers.clearTimer, emit });
  return { ctl, sent, timers, map, done: () => ctl.destroy() };
}
const upd = (data) => store.emit('presence:update', { data, ack: undefined });
const snap = (data) => store.emit('presence:snapshot', { data, ack: undefined });
const chips = (ctl) => ctl.group.layers;
const chipFor = (ctl, id) => ctl.group.layers.find((m) => m.zmPresenceId === id);
const chipText = (m) => m.options.icon.options.html.childNodes.find((n) => n.className === 'zm-presence-name').textContent;

test('initPresence: bos baglamda hicbir sey yapmaz (iskelet sozlesmesi); kendi bolmesini acar', () => {
  assert.equal(PR.initPresence({}), undefined);
  assert.equal(PR.initPresence(undefined), undefined);
  const { map, done } = setup();
  assert.ok(map.panes.zPresence);
  assert.equal(map.panes.zPresence.style.zIndex, '640');
  assert.equal(map.panes.zPresence.style.pointerEvents, 'none');
  done();
});

test('gonderim: acilista bagliysa secim zorla gider; secim 250 ms geciktirilir; ayni secim yeniden gitmez', () => {
  const { sent, timers, done } = setup();
  assert.equal(sent.length, 0, 'gecikmeden once gitmez');
  assert.equal(timers.pending()[0].ms, 250);
  timers.run();
  assert.deepEqual(sent, [['presence:select', { ids: [] }]], 'acilista bos secim de bildirilir (sunucu anlik goruntuyle yanitlar)');
  store.select({ kind: 'item', id: 'i1' });
  store.select({ kind: 'item', id: 'i2' });
  assert.equal(timers.pending().length, 1, 'tek bekleyen gonderim');
  timers.run();
  assert.deepEqual(sent.pop(), ['presence:select', { ids: ['i2'] }]);
  store.select({ kind: 'item', id: 'i2' });
  store.emit('selection', { kind: 'item', id: 'i2' });
  timers.run();
  assert.equal(sent.length, 1, 'ayni secim yeniden gitmez');
  // ulke secimi oge degil: bos
  store.select({ kind: 'country', id: 'TR' });
  timers.run();
  assert.deepEqual(sent.pop(), ['presence:select', { ids: [] }]);
  done();
});

test('coklu secim: selectMany kumesi gider; 50 ile kesilir; tekliye donus de gider', () => {
  const { sent, timers, done } = setup();
  timers.run();
  sent.length = 0;
  store.selectMany(['i1', 'i2', 'i3']);
  timers.run();
  assert.deepEqual(sent.pop(), ['presence:select', { ids: ['i1', 'i2', 'i3'] }]);
  const all = Array.from({ length: 60 }, (_, i) => `i${i}`);
  store.selectMany(all);
  assert.equal(store.multi.length, 60);
  timers.run();
  const ids = sent.pop()[1].ids;
  assert.equal(ids.length, 50);
  assert.deepEqual(ids, all.slice(0, 50));
  store.select({ kind: 'item', id: 'i9' });
  timers.run();
  assert.deepEqual(sent.pop(), ['presence:select', { ids: ['i9'] }]);
  store.select(null);
  timers.run();
  assert.deepEqual(sent.pop(), ['presence:select', { ids: [] }]);
  done();
});

test('taraf gozunde ve sunumda [] gider; yonga ve satir gosterilmez', () => {
  const { ctl, sent, timers, done } = setup();
  timers.run();
  store.select({ kind: 'item', id: 'i1' });
  timers.run();
  upd({ key: 'kA', profileId: 'p_ayse', ids: ['i1', 'i2'] });
  assert.equal(chips(ctl).length, 2);
  assert.ok(note.textContent.length > 0);
  store.setViewAs('p_del');
  timers.run();
  assert.deepEqual(sent.pop(), ['presence:select', { ids: [] }]);
  assert.equal(chips(ctl).length, 0, 'taraf gozunde yonga yok');
  assert.equal(note.textContent, '');
  assert.equal(note.hidden, true);
  // kayitlar saklanir: kipten cikinca yonga geri gelir
  store.setViewAs(null);
  assert.equal(chips(ctl).length, 2);
  // sunum: zorla [] gider
  store.setPresenting(true);
  timers.run();
  assert.deepEqual(sent.pop(), ['presence:select', { ids: [] }]);
  assert.equal(chips(ctl).length, 0, 'sunumda yonga yok');
  // sunumdan cikis zorla yollanir (ayni [] olsa da): sunucu kacirilanlar icin anlik goruntu verir
  const n = sent.length;
  store.setPresenting(false);
  timers.run();
  assert.equal(sent.length, n + 1);
  assert.deepEqual(sent.pop(), ['presence:select', { ids: [] }]);
  done();
});

test('delege ve gozlemci istemcisi hicbir sey gondermez ve yonga cizmez', () => {
  for (const me of [DEL, { ...DEL, id: 'p_obs', role: 'observer' }]) {
    const { ctl, sent, timers, done } = setup({ me });
    store.select({ kind: 'item', id: 'i1' });
    timers.run();
    store.setConnected(false);
    store.setConnected(true);
    store.setState(baseState(me));
    timers.run();
    upd({ key: 'kA', profileId: 'p_ayse', ids: ['i1'] });
    assert.deepEqual(sent, []);
    assert.equal(chips(ctl).length, 0);
    assert.equal(note.textContent, '');
    done();
  }
});

test('baglanti: kopunca kayitlar silinir; ilk tam durumdan sonra secim zorla yeniden gider; bagli degilken gonderilmez', () => {
  const { ctl, sent, timers, done } = setup();
  timers.run();
  store.select({ kind: 'item', id: 'i4' });
  timers.run();
  snap({ you: 'kBen', entries: [{ key: 'kA', profileId: 'p_ayse', ids: ['i1'] }, { key: 'kBen', profileId: 'p_admin', ids: ['i2'] }] });
  assert.equal(ctl.myKey, 'kBen');
  assert.equal(chips(ctl).length, 1, 'kendi anahtari atlanir');
  sent.length = 0;
  store.setConnected(false);
  assert.equal(chips(ctl).length, 0, 'bayat yonga kalmaz');
  assert.equal(ctl.remote.size, 0);
  store.select({ kind: 'item', id: 'i5' });
  timers.run();
  assert.deepEqual(sent, [], 'bagli degilken gonderilmez');
  store.setConnected(true);
  timers.run();
  assert.deepEqual(sent, [], 'tam durumdan once gonderilmez (soket sunucuda henuz hazir degil)');
  store.setState(baseState());
  timers.run();
  assert.deepEqual(sent, [['presence:select', { ids: ['i5'] }]], 'secim korunur ve yeniden gider');
  // ayni baglantida sonraki tam durum (taraf gozu vb.) yeniden zorlamaz
  store.emit('change', { full: true });
  timers.run();
  assert.equal(sent.length, 1);
  done();
});

test('yonga: tek kisi, kendi oteki sekmen, birden cok kisi; ad textContent ile; renk yok; aria-hidden ve zm-noprint', () => {
  const { ctl, timers, done } = setup();
  timers.run();
  snap({ you: 'kBen', entries: [] });
  upd({ key: 'kA', profileId: 'p_ayse', ids: ['i1', 'i2'] });
  upd({ key: 'kTab', profileId: 'p_admin', ids: ['i2', 'i3'] });
  upd({ key: 'kX', profileId: 'p_xss', ids: ['i7'] });
  upd({ key: 'kC', profileId: 'p_can', ids: ['i8'] });
  assert.equal(chipText(chipFor(ctl, 'i1')), 'Ayşe düzenliyor');
  assert.equal(chipText(chipFor(ctl, 'i2')), '2 kişi düzenliyor');
  assert.equal(chipText(chipFor(ctl, 'i3')), 'Siz (başka sekme)');
  assert.equal(chipText(chipFor(ctl, 'i7')), '<img src=x onerror=1> düzenliyor', 'ad duz metin');
  assert.equal(chipText(chipFor(ctl, 'i8')), 'can düzenliyor', 'gorunen ad bossa kullanici adi');
  const m = chipFor(ctl, 'i2');
  const icon = m.options.icon.options;
  assert.match(icon.className, /\bzm-presence-chip\b/);
  assert.match(icon.className, /\bzm-noprint\b/);
  assert.deepEqual(icon.iconSize, [0, 0]);
  const pill = icon.html;
  assert.equal(pill.getAttribute('aria-hidden'), 'true');
  assert.equal(pill.childNodes.find((n) => n.className === 'zm-presence-count').textContent, '2');
  assert.equal(JSON.stringify(pill.style).includes('#ff0000'), false, 'profil rengi kullanilmaz');
  assert.equal(pill.style.color, undefined);
  assert.equal(pill.style.background, undefined);
  assert.equal(m.options.pane, 'zPresence');
  assert.equal(m.options.interactive, false);
  assert.equal(m.options.keyboard, false);
  // kayit bosalinca yonga kalkar
  upd({ key: 'kA', profileId: 'p_ayse', ids: [] });
  assert.equal(chipFor(ctl, 'i1'), undefined);
  assert.equal(chipText(chipFor(ctl, 'i2')), 'Siz (başka sekme)');
  done();
});

test('yonga: silinmis oge, Kriz Masasi olmayan profil, yerel gizli katman ve bozuk ileti cizilmez; kendi yankisi atlanir', () => {
  const { ctl, timers, done } = setup();
  timers.run();
  snap({ you: 'kBen', entries: [] });
  upd({ key: 'kA', profileId: 'p_ayse', ids: ['i1', 'yok_1'] });
  assert.deepEqual(chips(ctl).map((m) => m.zmPresenceId), ['i1']);
  upd({ key: 'kD', profileId: 'p_del', ids: ['i2'] });
  upd({ key: 'kY', profileId: 'p_bilinmeyen', ids: ['i3'] });
  upd({ key: 'kBen', profileId: 'p_admin', ids: ['i4'] });
  for (const bad of [null, {}, { key: 5, profileId: 'p_ayse', ids: ['i5'] }, { key: 'kB', profileId: 'p_ayse', ids: 'i5' }, { key: 'kB', profileId: 'p_ayse', ids: [5] }]) upd(bad);
  assert.deepEqual(chips(ctl).map((m) => m.zmPresenceId), ['i1']);
  // oge silindi
  const st = baseState();
  st.items = st.items.filter((i) => i.id !== 'i1');
  store.setState(st);
  assert.equal(chips(ctl).length, 0);
  // yerel gizli katman
  store.setState(baseState());
  assert.equal(chips(ctl).length, 1);
  store.setLayerShown('l_pub', false);
  assert.equal(chips(ctl).length, 0);
  store.setLayerShown('l_pub', true);
  assert.equal(chips(ctl).length, 1);
  done();
});

test('yonga konumu: isaretin ikonunun ustu, metin etiketinin ustu, daire merkezinin ustu; oge tasininca izler', () => {
  const { ctl, timers, done } = setup();
  timers.run();
  upd({ key: 'kA', profileId: 'p_ayse', ids: ['i1', 't1', 'c1'] });
  const mk = chipFor(ctl, 'i1');
  assert.deepEqual(mk.ll, [1 + (1 % 7), 1]);
  const upOf = (m) => Number(/calc\(-100% - (\d+)px\)/.exec(m.options.icon.options.html.style.transform)[1]);
  const anchor = PR.chipAnchor(store.view().itemsById.get('i1'));
  assert.ok(anchor.up >= 18, `isaret ${anchor.up}`);
  assert.equal(upOf(mk), anchor.up);
  assert.ok(upOf(chipFor(ctl, 't1')) >= 15, 'metin 20 px: yarisinin ustu');
  assert.ok(upOf(chipFor(ctl, 'c1')) >= 8);
  // oge tasindi: yonga yeni noktada
  const st = baseState();
  st.items.find((i) => i.id === 'i1').geometry = point(20, 40);
  store.setState(st);
  assert.deepEqual(chipFor(ctl, 'i1').ll, [40, 20]);
  // degismeyen durumda yongalar yeniden kurulmaz
  const before = chipFor(ctl, 'i1');
  store.emit('change', { meta: true });
  assert.equal(chipFor(ctl, 'i1'), before);
  assert.equal(PR.chipAnchor({ type: 'marker', geometry: { type: 'Point', coordinates: ['x', 1] } }), null);
  assert.equal(PR.chipAnchor(null), null);
  done();
});

test('#presence-note: secili oge baskasinda da seciliyse tek satir; coklu secim; ayni metin yeniden yazilmaz', () => {
  const { timers, done } = setup();
  timers.run();
  upd({ key: 'kA', profileId: 'p_ayse', ids: ['i1', 'i2'] });
  assert.equal(note.textContent, '');
  assert.equal(note.hidden, true);
  store.select({ kind: 'item', id: 'i1' });
  assert.equal(note.textContent, 'Bu öğe Ayşe tarafından da düzenleniyor; son kaydeden geçerli olur.');
  assert.equal(note.hidden, false);
  const w = note.writes;
  store.emit('change', { meta: true });
  upd({ key: 'kA', profileId: 'p_ayse', ids: ['i1', 'i2', 'i3'] });
  assert.equal(note.writes, w, 'ayni metin DOM\'a yeniden yazilmaz');
  store.selectMany(['i3', 'i30']);
  assert.equal(note.textContent, 'Seçili öğelerden bazıları Ayşe tarafından da düzenleniyor; son kaydeden geçerli olur.');
  store.selectMany(['i30', 'i31']);
  assert.equal(note.textContent, '');
  assert.equal(note.hidden, true);
  store.select({ kind: 'item', id: 'i2' });
  upd({ key: 'kTab', profileId: 'p_admin', ids: ['i2'] });
  assert.equal(note.textContent, 'Bu öğe Ayşe ve başka bir sekmeniz tarafından da düzenleniyor; son kaydeden geçerli olur.');
  done();
});

test('kaynak: secim sozlesmesi store.selectedItemIds; innerHTML yok; CSS sabit renk yok, yakinlik esikleri ve satir', () => {
  const src = read('public/js/presence.js');
  assert.equal(/innerHTML/.test(src), false);
  // main.js ctx.api REST yardimcilaridir (soketi yok): gonderim api.js staffEmit ile (tarayicida bulunan hata)
  assert.match(src, /import \{ staffEmit \} from '\.\/api\.js';/);
  assert.equal(/ctx\.api|api\.staffEmit/.test(src), false);
  // v19 main.js bolmesi: ctx main-common.js'te; api orada da api.js'in REST yardimcisi
  assert.match(read('public/js/main-common.js'), /const ctx = \{ map: null, store, op, api, ui \};/);
  assert.match(read('public/js/main-common.js'), /import \{ api, op \} from '\.\/api\.js';/);
  assert.match(read('public/js/main-app.js'), /import \{ api, connectSocket/);
  assert.match(src, /store\.selectedItemIds\(\)/);
  assert.match(src, /'multiSelection'/);
  const css = read('public/css/presence.css');
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css.replace(/url\("data:[^"]*"\)/g, '')), false, 'sabit renk yok');
  assert.match(css, /\.zm-z-verylow \.zm-presence-chip/);
  assert.match(css, /\.zm-z-low [^{]*\.zm-presence-name/);
  assert.match(css, /\.insp-presence/);
});
