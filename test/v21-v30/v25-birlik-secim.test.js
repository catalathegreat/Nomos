// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 7.1, 7.2, 7.4, 8.4, 8.5 kol 2: secim arayuzu.
// Sinananlar: multisel.js (kaydirma kuyrugu, silme onayi), multisel-drag.js (kutu kipe gider), unit-actions.js (gorunenler, tarafin
// hepsi, odak, sonraki/onceki, dugmeler, sag tik), multisel-copy.js durum cubugu, multisel-panel.js duzeni, pick.js halka, gezinme
// ve liste. Sahte DOM: v18-panel-sahte-dom.js; Leaflet yerine kucuk sahte harita (1 derece = 100 piksel).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { installFakeDom, FakeEl, fire } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const wait = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });

const { body } = installFakeDom();
Object.defineProperty(FakeEl.prototype, 'lastElementChild', { get() { const c = this.children; return c[c.length - 1] || null; }, configurable: true });
FakeEl.prototype.click = function click() { fire(this, 'click'); };
const docOn = { capture: {}, bubble: {} };
document.addEventListener = (ev, fn, opt) => { const s = opt === true ? docOn.capture : docOn.bubble; (s[ev] ||= []).push(fn); };
document.removeEventListener = (ev, fn, opt) => { const s = opt === true ? docOn.capture : docOn.bubble; s[ev] = (s[ev] || []).filter((x) => x !== fn); };
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
globalThis.getSelection = () => ({ isCollapsed: true });
for (const id of ['map-wrap', 'map', 'modal-root', 'screen-app', 'multisel', 'right-panel']) { const n = new FakeEl('div'); n.id = id; n.hidden = id === 'multisel'; body.append(n); }
const wrap = document.getElementById('map-wrap');
const mapEl = document.getElementById('map');
const panelEl = document.getElementById('multisel');

// ---------------------------------------------------------------- sahte harita
const layers = [];
class Ring {
  constructor(at, o) { this.at = at; this.options = o; }
  addTo() { layers.push(this); return this; }
  remove() { layers.splice(layers.indexOf(this), 1); return this; }
  setLatLng(at) { this.at = at; return this; }
}
const boundsOf = (pts) => {
  const b = { w: Infinity, e: -Infinity, s: Infinity, n: -Infinity };
  const grow = (lat, lng) => { b.w = Math.min(b.w, lng); b.e = Math.max(b.e, lng); b.s = Math.min(b.s, lat); b.n = Math.max(b.n, lat); };
  for (const p of pts) grow(p[0], p[1]);
  return { b, extend(o) { if (o.b) { grow(o.b.s, o.b.w); grow(o.b.n, o.b.e); } else if (Array.isArray(o)) grow(o[0], o[1]); else grow(o.lat, o.lng); return this; }, isValid: () => b.w <= b.e };
};
globalThis.L = {
  circleMarker: (at, o) => new Ring(at, o),
  latLng: (a, b) => (Array.isArray(a) ? { lat: a[0], lng: a[1] } : { lat: a, lng: b }),
  latLngBounds: (a = [], b = null) => boundsOf(b ? [a, b] : a),
  point: (x, y) => ({ x, y, add(o) { return { x: x + o.x, y: y + o.y }; } }),
  Marker: class {}, Circle: class {},
  marker: () => ({ on() { return this; }, off() { return this; }, bindTooltip() { return this; }, addTo() { return this; }, remove() { return this; }, getElement: () => null, setZIndexOffset() {}, setIcon() {}, dragging: { enable() {}, disable() {} } }),
  layerGroup: () => ({ addTo() { return this; }, remove() {}, clearLayers() {} }),
  polyline: () => ({ on() { return this; }, addTo() { return this; }, remove() {}, bindTooltip() { return this; }, setStyle() {}, getElement: () => null }),
  divIcon: (o) => ({ options: o }),
  DomEvent: { stopPropagation() {} },
};
const calls = [];
const panes = {};
let view = { west: -10, east: 10, south: -10, north: 10 };
globalThis.turf = { bbox: (g) => [Math.min(...g.coordinates.map((c) => c[0])), Math.min(...g.coordinates.map((c) => c[1])), Math.max(...g.coordinates.map((c) => c[0])), Math.max(...g.coordinates.map((c) => c[1]))] };
const map = {
  _loaded: false, wrapLatLng: (x) => x, getMaxZoom: () => 18, getSize: () => ({ x: 0, y: 0 }),
  getContainer: () => mapEl,
  getCenter: () => ({ lat: 0, lng: 0 }),
  getZoom: () => 6,
  getBounds: () => ({ getWest: () => view.west, getEast: () => view.east, getSouth: () => view.south, getNorth: () => view.north }),
  latLngToContainerPoint: (ll) => ({ x: ll.lng * 100, y: -ll.lat * 100 }),
  containerPointToLatLng: (p) => ({ lat: -p.y / 100, lng: p.x / 100 }),
  getPane: (n) => panes[n],
  createPane: (n) => { panes[n] = new FakeEl('div'); return panes[n]; },
  flyToBounds: (b, o) => calls.push(['flyToBounds', b.b, o]),
  flyTo: (c, z) => calls.push(['flyTo', c, z]),
  project: (ll) => ({ x: ll.lng, y: ll.lat, add(o) { return { x: ll.lng + o.x, y: ll.lat + o.y }; } }),
  unproject: (p) => ({ lat: p.y, lng: p.x }),
  panInside: (ll, o) => calls.push(['panInside', ll, o]),
  on() { return this; }, off() {}, fire() {},
};

const realError = console.error; // sahte haritada cizilemeyen cizgi ve ikon katalogu uyarilari susar
console.error = (...a) => { if (!/^\[(render|colorpicker|icons)\]/.test(String(a[0]))) realError(...a); };
const { store } = await import('../../public/js/store.js');
const ui = await import('../../public/js/ui.js');
const MS = await import('../../public/js/multisel.js');
const MD = await import('../../public/js/multisel-drag.js');
const MC = await import('../../public/js/multisel-copy.js');
const MP = await import('../../public/js/panels/multisel-panel.js');
const UA = await import('../../public/js/unit-actions.js');
const P = await import('../../public/js/pick.js');
const R = await import('../../public/js/render.js');
const { MULTI_MAX } = await import('../../shared/move.js');

const ADMIN = { id: 'p_admin', role: 'admin', username: 'km', displayName: 'Kriz Masası', groupIds: [] };
const DEL = { id: 'p_del', role: 'delegate', username: 'taraf', displayName: 'Taraf', groupIds: [], canEdit: true };
const at = (x, y) => ({ type: 'Point', coordinates: [x, y] });
const TYPES = [
  { id: 't_p', name: 'Piyade', category: 'infantry', scores: {}, multiplier: 1 },
  { id: 't_t', name: 'Tank', category: 'tank', scores: {}, multiplier: 1 },
  { id: 't_o', name: 'Obüs', category: 'artillery', scores: {}, multiplier: 1 },
  { id: 't_h', name: 'Havan', category: 'mortar', scores: {}, multiplier: 1 },
  { id: 't_s', name: 'Süvari', category: 'infantry', scores: {}, multiplier: 1 },
];
const u = (id, x, y, more = {}) => ({ id, layerId: 'l_pub', type: 'marker', title: id, icon: { key: 'zm:infantry' }, geometry: at(x, y), visibility: { mode: 'inherit' }, factionId: 'f1', forces: [{ typeId: 't_p', count: 10 }], ...more });
function state(me = ADMIN, extra = {}) {
  return {
    session: { id: 's_v25b', rev: 1, name: 'Deneme' }, me, profiles: [ADMIN, DEL], groups: [],
    layers: [{ id: 'l_pub', name: 'Açık', order: 0, visibility: { mode: 'public' } }, { id: 'l_kil', name: 'Kilitli', order: 1, locked: true, visibility: { mode: 'public' } }, { id: 'l_giz', name: 'Gizli', order: 2, visibility: { mode: 'public' } }],
    items: [
      u('a3', 3, 1), u('a1', -5, 2), u('a2', 1, 0), u('b1', 4, 4, { factionId: 'f2' }), u('kil', 2, 2, { layerId: 'l_kil' }), u('uzak', 60, 1), u('giz', 0, 3, { layerId: 'l_giz' }),
      { id: 'bos', layerId: 'l_pub', type: 'marker', title: 'bos', geometry: at(-0.5, 1), visibility: { mode: 'inherit' } },
      { id: 'cizgi', layerId: 'l_pub', type: 'line', title: 'cizgi', geometry: { type: 'LineString', coordinates: [[0, 0], [2, 2]] }, visibility: { mode: 'inherit' } },
    ],
    countries: {}, palette: [], factions: [{ id: 'f1', name: 'Mavi', order: 0 }, { id: 'f2', name: 'Kırmızı', order: 1 }, { id: 'f3', name: 'Boş', order: 2 }], relations: {}, unitTypes: TYPES, ...extra,
  };
}
const ops = [];
const toasts = [];
const said = [];
let opGate = null; // verilirse islemler bu sozu bekler
function fresh(me = ADMIN, extra = {}) {
  store.reset();
  store.hiddenFor = '';
  localStorage.removeItem('nomos.hiddenLayers.s_v25b');
  store.setState(state(me, extra));
  store.connected = true;
  ops.length = 0; toasts.length = 0; calls.length = 0; said.length = 0;
  view = { west: -10, east: 10, south: -10, north: 10 };
}
const ctx = {
  store, map,
  op: async (kind, data) => { ops.push({ kind, ...data }); if (opGate) await opGate; return { ids: [] }; },
  ui: { ...ui, toast: (m, k) => toasts.push([m, k]), guard: async (p, ok) => { try { const r = await p; if (ok) toasts.push([ok, 'ok']); return r === undefined ? {} : r; } catch { return undefined; } } },
};
store.on('multi:announce', (x) => said.push(x));
fresh();
R.initRender(ctx);
MS.initMultiSel(ctx);
MP.initMultiSelPanel(ctx);
MC.initMultiSelCopy(ctx);
UA.initUnitActions(ctx);
P.initPick(ctx);
const key = (k, target = body) => {
  const e = { key: k, target, defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, stopImmediatePropagation() { this.stopped = true; } };
  for (const fn of docOn.capture.keydown || []) { fn(e); if (e.stopped) return e; }
  for (const fn of docOn.bubble.keydown || []) { fn(e); if (e.stopped) return e; }
  return e;
};
const byText = (root, text) => root.querySelectorAll('button').find((b) => b.textContent.includes(text));

// ---------------------------------------------------------------- 8.5 kaydirma

test('8.5: nudgeSelection tek ogede de calisir; px verilir; kilitli ve baglantisiz false; sonuc { n, km }', async () => {
  fresh();
  store.select({ kind: 'item', id: 'a1' });
  const r = await MS.nudgeSelection('right', { px: 10 });
  assert.deepEqual(ops, [{ kind: 'items:move', ids: ['a1'], dLng: 0.1, dLat: 0, nudge: true }]);
  assert.equal(r.n, 1);
  assert.ok(r.km > 11 && r.km < 11.2, String(r.km));
  ops.length = 0;
  await MS.nudgeSelection('up', { px: 40 });
  assert.deepEqual(ops[0], { kind: 'items:move', ids: ['a1'], dLng: 0, dLat: 0.4, nudge: true });
  store.select({ kind: 'item', id: 'kil' });
  ops.length = 0;
  assert.equal(await MS.nudgeSelection('up'), false, 'kilitli katman');
  store.select(null);
  assert.equal(await MS.nudgeSelection('up'), false, 'secim yok');
  store.select({ kind: 'item', id: 'a1' });
  store.connected = false;
  assert.equal(await MS.nudgeSelection('up'), false);
  assert.deepEqual(ops, []);
  fresh(DEL);
  store.select({ kind: 'item', id: 'a1' });
  assert.equal(await MS.nudgeSelection('up'), false, 'delege');
});

test('8.5: yoldaki islem bitmeden yenisi gitmez; ayni secimin basislari tek islemde toplanir; baska secim karismaz', async () => {
  fresh();
  store.selectMany(['a1', 'a2']);
  let open;
  opGate = new Promise((r) => { open = r; });
  const first = MS.nudgeSelection('right', { px: 10 });
  const rest = [MS.nudgeSelection('right', { px: 10 }), MS.nudgeSelection('right', { px: 40 }), MS.nudgeSelection('up', { px: 10 })];
  store.select({ kind: 'item', id: 'a3' });
  const other = MS.nudgeSelection('left', { px: 10 });
  await wait();
  assert.equal(ops.length, 1, 'ilk islem yolda');
  open();
  opGate = null;
  const [r1, r2, r3, r4, r5] = await Promise.all([first, ...rest, other]);
  assert.deepEqual(ops.map((o) => [o.ids.join(), o.dLng, o.dLat, o.nudge]), [['a1,a2', 0.1, 0, true], ['a1,a2', 0.5, 0.1, true], ['a3', -0.1, 0, true]]);
  assert.deepEqual([r1.n, r2.n, r5.n], [2, 2, 1]);
  assert.deepEqual([r2, r3], [r3, r4], 'toplanan basislar ayni sonucu alir');
});

test('8.5: kuyruktaki kaydirma enlem sinirini gonderim anindaki konuma gore uygular', async () => {
  fresh();
  store.applyPatch({ items: { upsert: [{ ...store.rawItem('a1'), geometry: at(0, 84.8) }] } });
  store.selectMany(['a1', 'a2']);
  let open;
  opGate = new Promise((r) => { open = r; });
  const a = MS.nudgeSelection('right', { px: 10 });
  const b = MS.nudgeSelection('up', { px: 10 });
  const c = MS.nudgeSelection('up', { px: 40 });
  store.applyPatch({ items: { upsert: [{ ...store.rawItem('a1'), geometry: at(0, 84.9) }] } });
  open();
  opGate = null;
  await Promise.all([a, b, c]);
  assert.deepEqual(ops.map((o) => o.dLat), [0, 0.1]);
});

test('8.5: basarisiz kaydirma kuyrugu tikamaz', async () => {
  fresh();
  store.select({ kind: 'item', id: 'a1' });
  opGate = Promise.reject(new Error('ret'));
  opGate.catch(() => {});
  const a = MS.nudgeSelection('right');
  assert.equal(await a, false);
  opGate = null;
  assert.ok(await MS.nudgeSelection('right'));
});

// ---------------------------------------------------------------- 5.15 silme onayi

test('5.15: coklu silme onayi kopacak bagi sayar; geri al tusu modLabel', async () => {
  const p = MS.deletePlan([{ id: 'h', title: 'H' }], { all: [{ id: 'h' }, ...['x', 'y', 'z'].map((id) => ({ id, commandId: 'h' }))] });
  assert.equal(p.links, '3 birliğin bağı kalkacak.');
  assert.equal(p.note, 'Geri al (Ctrl+Z) ile geri getirebilirsiniz.');
  assert.equal(MS.deletePlan([{ id: 'h' }]).links, '');
  const items = [{ id: 'h' }, { id: 'x', commandId: 'h' }, { id: 'y', commandId: 'h' }, { id: 'z', commandId: 'q' }];
  assert.equal(MS.detachedCount(items, ['h', 'x']), 1, 'kendisi de silinen sayilmaz');
  assert.equal(MS.detachedCount(items, ['x']), 0);
  assert.match(read('public/js/multisel.js'), /all: store\.raw\.items, nameOf/);
  assert.match(read('public/js/multisel.js'), /plan\.links \? el\(/);
});

// ---------------------------------------------------------------- kutu

test('5.7, 7.4: Shift+surukle kutusu once kipe sorulur; kip almazsa bugunku secim', () => {
  const picked = [];
  let takes = true;
  const sel = [];
  const st = {
    canMultiSelect: () => true, hasMulti: () => false, isInMulti: () => false, selectedItemIds: () => [], isLayerShown: () => true, connected: true,
    view: () => ({ items: [u('a1', 1, -1)], layersById: new Map() }), selectMany: (ids) => { sel.push(ids); return {}; },
  };
  const api = MD.createMultiSelDrag({
    map: { ...map, mouseEventToContainerPoint: (e) => ({ x: e.x, y: e.y }), latLngToLayerPoint: () => ({ x: 0, y: 0 }) },
    store: st, container: mapEl, doc: document, toast() {}, announce() {}, itemAt: () => null, nodesOf: () => [], focus() {}, isTouch: () => false,
    move: async () => true, offlineText: () => '', pickBox: (ids) => { picked.push(ids); return takes; },
  });
  const drag = () => {
    const e = (x, y, more = {}) => ({ button: 0, buttons: 1, shiftKey: true, target: mapEl, x, y, preventDefault() {}, stopImmediatePropagation() {}, ...more });
    api.onDown(e(0, 0)); api.onMove(e(300, 300)); api.onUp(e(300, 300));
  };
  drag();
  assert.deepEqual([picked, sel], [[['a1']], []], 'kip aldi');
  takes = false;
  drag();
  assert.deepEqual(sel, [['a1']]);
  assert.match(read('public/js/multisel-drag.js'), /\n {4}pickBox,\n/);
});

// ---------------------------------------------------------------- unit-actions: secim

test('8.4 Ctrl+A: gorunen birlikler; tarafsiz, gizli katman ve ekran disi yok; kilitli sayilir ve bildirilir', () => {
  fresh();
  store.setLayerShown('l_giz', false);
  assert.equal(UA.selectVisibleUnits(), true);
  assert.deepEqual(new Set(store.multi), new Set(['a1', 'a2', 'a3', 'b1']));
  assert.deepEqual(toasts, [['4 birlik seçildi; 1 kilitli katmanda', 'warn']]);
  assert.equal(said.at(-1), '4 birlik seçildi; 1 kilitli katmanda');
  fresh();
  view = { west: 100, east: 110, south: -1, north: 1 };
  assert.equal(UA.selectVisibleUnits(), false);
  assert.deepEqual(toasts, [['Ekranda birlik yok', 'info']]);
  fresh();
  view = { west: 350, east: 366, south: -10, north: 10 };
  UA.selectVisibleUnits();
  assert.ok(store.multi.includes('a2') && store.multi.includes('a1'), 'dunya kopyasi');
  fresh(DEL);
  assert.equal(UA.selectVisibleUnits(), false, 'delege');
  assert.equal(store.hasMulti(), false);
});

test('7.1: tarafin butun birlikleri; tavan bildirilir', () => {
  fresh();
  assert.equal(UA.selectPartyUnits('f1'), true);
  assert.deepEqual(new Set(store.multi), new Set(['a1', 'a2', 'a3', 'uzak', 'giz']));
  assert.equal(UA.selectPartyUnits('f3'), false);
  assert.equal(toasts.at(-1)[0], 'Bu tarafın haritada birliği yok');
  fresh();
  store.applyPatch({ items: { upsert: Array.from({ length: MULTI_MAX + 5 }, (_, i) => u(`m${i}`, 0, 0, { factionId: 'f3' })) } });
  UA.selectPartyUnits('f3');
  assert.equal(store.multi.length, MULTI_MAX);
  assert.equal(toasts.at(-1)[0], '500 birlik seçildi; 5 sınır dışında');
  fresh();
  assert.equal(UA.selectPartyUnits('f2'), true, 'tek birlik tekli secimdir');
  assert.deepEqual(store.selection, { kind: 'item', id: 'b1' });
});

test('8.4 O: tekli ogede odaklanir ve secim degismez; cokluda hepsi sigar; delegede de calisir; bosken false', () => {
  fresh();
  assert.equal(UA.focusSelection(), false);
  store.select({ kind: 'item', id: 'a1' });
  assert.equal(UA.focusSelection(), true);
  assert.equal(calls.at(-1)[0], 'flyTo');
  store.selectMany(['a1', 'a3', 'cizgi']);
  assert.equal(UA.focusSelection(), true);
  assert.deepEqual(calls.at(-1).slice(0, 2), ['flyToBounds', { w: -5, e: 3, s: 0, n: 2 }]);
  assert.deepEqual(store.multi, ['a1', 'a3', 'cizgi']);
  fresh(DEL);
  store.select({ kind: 'item', id: 'a1' });
  assert.equal(UA.focusSelection(), true);
});

test('8.4 N: ekrandaki birlikler batidan doguya, sarar; Shift+N geri; secim disindan baslar; cokluda uctan', () => {
  fresh();
  const go = (d) => { assert.equal(UA.stepUnit(d), true); return store.selection.id; };
  // x: a1 -5, giz 0, a2 1, kil 2, a3 3, b1 4 (uzak 60 ekran disi; bos tarafsiz)
  assert.deepEqual([go(1), go(1), go(1), go(1), go(1), go(1), go(1)], ['a1', 'giz', 'a2', 'kil', 'a3', 'b1', 'a1']);
  assert.deepEqual([go(-1), go(-1)], ['b1', 'a3']);
  assert.match(said.at(-1), /^5 \/ 6: a3$/);
  store.select({ kind: 'item', id: 'bos' });
  assert.equal(go(1), 'giz', 'listede olmayan secimin dogusundaki ilk birlik');
  store.select({ kind: 'item', id: 'bos' });
  assert.equal(go(-1), 'a1');
  store.selectMany(['a2', 'a3']);
  assert.equal(go(1), 'b1');
  store.selectMany(['a2', 'a3']);
  assert.equal(go(-1), 'giz');
  assert.equal(calls.at(-1)[0], 'panInside');
  store.setLayerShown('l_giz', false);
  assert.equal(go(-1), 'a1', 'gizli katman gezilmez');
  view = { west: 100, east: 110, south: -1, north: 1 };
  assert.equal(UA.stepUnit(1), false);
});

test('8.4, 11.4: delegede N agactakileri, agac bossa gorunen butun isaretleri gezer; gozuyle bakta da', () => {
  fresh(DEL, { commands: [{ id: 'a2', level: 'army', parent: null, units: ['b1', 'yok'] }] });
  const go = () => { UA.stepUnit(1); return store.selection.id; };
  assert.deepEqual([go(), go(), go()], ['a2', 'b1', 'a2']);
  fresh(DEL);
  const all = [go(), go(), go(), go(), go(), go(), go()];
  assert.deepEqual(all, ['a1', 'bos', 'giz', 'a2', 'kil', 'a3', 'b1'], 'taraf alani olmadan butun isaretler');
  fresh();
  store.setViewAs('p_del');
  go();
  assert.ok(store.selection, 'gozuyle bak');
  store.setViewAs(null);
});

// ---------------------------------------------------------------- eylemler ve sag tik

test('7.2, 7.3: eylem yerlesimi: bilinen kimlikler birincil ve yan; tekli satir bol, bagla, saldir sirasinda; bilinmeyen order ile', () => {
  fresh();
  const mk = (id, order) => UA.registerUnitAction({ id, order, build: () => Object.assign(new FakeEl('button'), { textContent: id }) });
  const names = (l) => l.map((n) => n.textContent);
  for (const [id, o] of [['group', 1], ['strike', 2], ['attack', 999], ['attach', 500], ['x-yan', 300], ['x-ana', 50], ['command', 3]]) mk(id, o);
  const g = UA.unitActionGroups({ ids: ['a1', 'a2'], items: [store.rawItem('a1'), store.rawItem('a2')], place: 'multi' });
  assert.deepEqual(names(g.primary).map((x) => (/Birleştir/.test(x) ? 'merge' : x)), ['attack', 'merge', 'attach', 'x-ana']);
  assert.deepEqual(names(g.secondary), ['strike', 'command', 'group', 'x-yan']);
  const s = UA.unitActionGroups({ ids: ['a1'], items: [store.rawItem('a1')], place: 'single' });
  assert.deepEqual(names(s.primary).map((x) => (/Birliği böl/.test(x) ? 'split' : /İkiye böl/.test(x) ? 'splitHalf' : x)), ['split', 'splitHalf', 'attach', 'attack'], 'SPEC-v28 1.1: Ikiye bol bolmenin yaninda');
  assert.equal(g.primary.concat(g.secondary).some((n) => /İkiye böl/.test(n.textContent)), false, 'coklu panelde Ikiye bol yok');
  for (const id of ['group', 'strike', 'attack', 'attach', 'x-yan', 'x-ana', 'command']) UA.registerUnitAction({ id, order: 0, build: () => null });
});

test('4.2, 3.11: birlestirme uygunlugu: isaret ve birlik sayilir, taraf farki nedeniyle kapali; bolme yalniz birligi olan isarette', () => {
  fresh();
  const raw = (...ids) => ids.map((id) => store.rawItem(id));
  assert.deepEqual(UA.mergeCandidates(raw('a1', 'a2', 'cizgi', 'bos')), { ids: ['a1', 'a2'], problem: null });
  assert.equal(UA.mergeCandidates(raw('a1')).problem.tr, 'Birleştirmek için en az iki birlik seçin');
  assert.equal(UA.mergeCandidates(raw('a1', 'b1')).problem.tr, 'Yalnız aynı tarafın birlikleri birleşir');
  assert.equal(UA.canSplit(store.rawItem('a1')), true);
  assert.equal(UA.canSplit(store.rawItem('bos')), false);
  assert.equal(UA.canSplit({ ...store.rawItem('a1'), forces: [{ typeId: 't_p', count: 0 }] }), false);
  assert.equal(UA.canSplit(store.rawItem('cizgi')), false);
});

test('6.5, 7.1: sag tik: tek ikonda bol ve tarafin hepsi; secimin icinde baslik ve birlestir', () => {
  fresh();
  const rows = (id, ids) => UA.unitRows({ id, item: store.rawItem(id), latlng: null, ids, inSelection: ids.length > 1 });
  const labels = (list) => list.filter(Boolean).map((r) => r.head || r.label || '-');
  assert.deepEqual(labels(rows('a1', ['a1'])), ['Birliği böl…', 'İkiye böl', 'Bu tarafın bütün birliklerini seç']);
  // SPEC-v28 1.1: ikiye bolunemeyen birlikte satir sonuk, nedeni parantezde; anlik is yapan satir uc noktayla bitmez
  const one = UA.unitRows({ id: 'a1', item: { ...store.rawItem('a1'), forces: [{ typeId: store.rawItem('a1').forces[0].typeId, count: 1 }] }, ids: ['a1'], inSelection: false });
  const half = one.find((r) => /İkiye böl/.test(r.label || ''));
  assert.equal(half.disabled, true);
  assert.equal(half.label, 'İkiye böl (Her parçada en az 1 birim olmalı)');
  assert.equal(rows('a1', ['a1'])[1].hint, 'Shift+D');
  assert.deepEqual(labels(rows('bos', ['bos'])), []);
  assert.deepEqual(labels(rows('a1', ['a1', 'a2', 'cizgi'])), ['Seçili 2 birlik', 'Birlikleri birleştir…', 'Bu tarafın bütün birliklerini seç']);
  const bad = rows('a1', ['a1', 'b1']).find((r) => /birleştir/.test(r.label || ''));
  assert.equal(bad.disabled, true);
  assert.match(bad.label, /Yalnız aynı tarafın birlikleri birleşir/);
  rows('a1', ['a1']).find((r) => /bütün birliklerini/.test(r.label || '')).onClick();
  assert.equal(store.multi.length, 5);
  assert.match(read('public/js/unit-actions.js'), /registerItemRows\('units', unitRows\)/);
});

test('5.15: coklu Cogalt kaynak kimliklerini ve komite kimligini tasir (bag kopyalara eslenir)', async () => {
  fresh();
  store.selectMany(['a1', 'a2']);
  await MC.duplicateSelection();
  assert.deepEqual([ops[0].kind, ops[0].copyOf, ops[0].copySid], ['items:createMany', ['a1', 'a2'], 's_v25b']);
});

// ---------------------------------------------------------------- 7.1 cubuk

test('7.1: cubuk metni, Gorunen birlikleri sec, Tarafin hepsi, Temizle (kip acik kalir), Kapat; panel dugmesi "Çoklu seç"', async () => {
  fresh();
  store.setMultiAdd(true);
  const bar = wrap.querySelector('.zm-multi-addbar');
  assert.equal(bar.hidden, false);
  assert.ok(bar.textContent.includes('Çoklu seçim açık: birliklere tıklayarak ya da dokunarak ekleyin.'));
  assert.deepEqual(bar.querySelectorAll('button').map((b) => b.textContent), ['Görünen birlikleri seç', 'Tarafın hepsi ▾', 'Temizle', 'Kapat']);
  byText(bar, 'Görünen').click();
  assert.equal(store.multi.length, 5);
  byText(bar, 'Temizle').click();
  assert.equal(store.hasMulti(), false);
  assert.equal(store.multiAdd, true, 'kip acik');
  byText(bar, 'Tarafın hepsi').click();
  const menu = body.querySelector('.menu-pop');
  assert.deepEqual(menu.querySelectorAll('.menu-item').map((b) => b.textContent), ['Mavi, 6', 'Kırmızı, 1'], 'birligi olan taraflar, sayisiyla');
  menu.querySelectorAll('.menu-item')[0].click();
  await wait();
  assert.equal(store.multi.length, 5, 'kilitli katman disinda');
  const btn = panelEl.querySelector('[data-msel-key="multiadd"]');
  assert.ok(btn.textContent.startsWith('Çoklu seç'));
  assert.equal(btn.getAttribute('aria-pressed'), 'true');
  const e = key('Escape');
  assert.deepEqual([e.stopped, store.multiAdd, store.multi.length], [true, false, 5], 'Esc once kipi kapatir');
  store.setMultiAdd(true);
  byText(bar, 'Kapat').click();
  assert.deepEqual([store.multiAdd, bar.hidden], [false, true]);
  assert.equal(/Dokunarak ekle/.test(read('public/js/multisel-copy.js').replace(/\/\/[^\n]*/g, '')), false);
});

// ---------------------------------------------------------------- 7.2 panel

test('7.2: panel sirasi, birlik ozeti (ilk 4 tur, "tür daha", taraf, komutanlik), Odaklan, Onceki, Sonraki', () => {
  fresh();
  store.applyPatch({ items: { upsert: [
    { ...store.rawItem('a1'), forces: [{ typeId: 't_p', count: 1500 }, { typeId: 't_t', count: 40 }, { typeId: 't_o', count: 30 }, { typeId: 't_h', count: 20 }, { typeId: 't_s', count: 5 }], commandId: 'a3' },
    { ...store.rawItem('a3'), command: { level: 'army' } },
  ] } });
  store.selectMany(['a1', 'a2']);
  const sum = panelEl.querySelector('.zm-msel-units');
  assert.ok(sum, 'ozet');
  const txt = sum.textContent;
  for (const want of ['1.605', 'Piyade 1.510', 'Tank 40', 'Obüs 30', 'Havan 20', '1 tür daha', 'Mavi', 'Karışık']) assert.ok(txt.includes(want), `${want}: ${txt}`);
  assert.equal(txt.includes('Süvari'), false);
  assert.deepEqual(panelEl.children.map((n) => n.className.split(' ')[0]), ['zm-msel-head', 'zm-msel-units', 'zm-unit-actions', 'zm-upkeep', 'zm-msel-bulk', 'zm-msel-nudges', 'zm-msel-list']);
  const bulk = panelEl.querySelector('details.zm-msel-bulk');
  assert.equal(bulk.open, true, 'masaustunde ilk acilista acik');
  assert.equal(bulk.querySelector('summary').textContent, 'Daha fazla toplu eylem'); // SPEC-v28 5.4
  assert.ok(bulk.querySelector('.zm-msel-actions'), 'izgara details icinde');
  for (const [k, text] of [['focus-all', 'Odaklan'], ['prev', 'Önceki'], ['next', 'Sonraki']]) {
    const b = panelEl.querySelector(`.zm-msel-head [data-msel-key="${k}"]`);
    assert.ok(b && (b.textContent + (b.getAttribute('aria-label') || '')).includes(text), k);
  }
  calls.length = 0;
  panelEl.querySelector('[data-msel-key="focus-all"]').click();
  assert.equal(calls[0][0], 'flyToBounds');
  store.selectMany(['cizgi', 'bos']);
  assert.equal(panelEl.querySelector('.zm-msel-units').hidden, true, 'birlik yoksa ozet yok');
  store.selectMany(['a1', 'b1']);
  assert.ok(panelEl.querySelector('.zm-msel-units').textContent.includes('Karışık'));
  panelEl.querySelector('[data-msel-key="next"]').click();
  assert.equal(store.hasMulti(), false);
});

test('7.2: "Daha fazla toplu eylem" (v27 "Öteki toplu eylemler") son hali saklanir; telefonda ayri ve ilk acilista kapali; Birleştir farkli tarafta kapali ve nedeni yazar', () => {
  fresh();
  for (const k of ['nomos.mselBulk', 'nomos.mselBulk.narrow']) localStorage.removeItem(k);
  const bulkOf = () => panelEl.querySelector('details.zm-msel-bulk');
  const flip = (open) => { bulkOf().open = open; fire(bulkOf(), 'toggle'); };
  const again = () => { store.select(null); store.selectMany(['a1', 'a2']); return bulkOf().open; };
  assert.equal(again(), true);
  flip(false);
  assert.equal(again(), false, 'son hal');
  store.select(null);
  globalThis.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  assert.equal(again(), false, 'telefonda ilk acilista kapali');
  flip(true);
  assert.equal(again(), true);
  store.select(null);
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  assert.equal(again(), false, 'masaustunun kendi hali');
  for (const k of ['nomos.mselBulk', 'nomos.mselBulk.narrow']) localStorage.removeItem(k);
  const merge = panelEl.querySelector('[data-msel-key="unit-merge"]');
  assert.ok(merge && !merge.disabled);
  store.selectMany(['a1', 'b1']);
  const off = panelEl.querySelector('[data-msel-key="unit-merge"]');
  assert.equal(off.disabled, true);
  assert.ok(off.textContent.includes('Yalnız aynı tarafın birlikleri birleşir'), 'nedeni yazar');
});

test('7.2: savas ya da komutanlik yamasi paneli yeniler; ilgisiz yama yenilemez', () => {
  assert.equal(MP.touchesSelection({ war: true, items: {} }, ['a']), true);
  assert.equal(MP.touchesSelection({ commands: true, items: {} }, ['a']), true);
  assert.equal(MP.touchesSelection({ log: true, items: { upsert: ['z'], remove: [] } }, ['a']), false);
  fresh();
  store.selectMany(['a1', 'a2']);
  store.applyPatch({ unitTypes: { upsert: [{ ...TYPES[0], name: 'Hafif piyade' }] } });
  assert.ok(panelEl.querySelector('.zm-msel-units').textContent.includes('Hafif piyade'));
});

// ---------------------------------------------------------------- 7.4 pick

const bar = () => wrap.querySelector('.zm-pickbar');
const got = [];
P.registerPickMode('attack', {
  text: () => 'Hedef seçin',
  problem: (p, id) => (id === 'kil' ? 'Hedef aynı tarafta' : ''),
  onItem: (p, id, e) => got.push(['item', id, e && e.latlng]),
  candidates: () => ['b1', 'a3', 'kil', 'uzak', 'yok', 'giz'],
});
P.registerPickMode('attach', {
  text: () => 'Bağlanacak',
  onItem: (p, id) => store.setPick({ ...store.pick, ids: p.ids.includes(id) ? p.ids.filter((x) => x !== id) : [...p.ids, id] }),
  onEnter: (p, id) => got.push(['enter', id]),
  candidates: () => ['a1', 'a2'],
});

test('7.4: pickStep secimi degistirmeden ekrandaki uygun adaylari gezer, halka cizer ve okur; Enter onaylar', () => {
  fresh();
  store.selectMany(['a1', 'a2']);
  assert.equal(P.pickStep(1), false, 'kip yok');
  store.setPick({ mode: 'attack', ids: ['a1', 'a2'] });
  got.length = 0;
  assert.equal(P.pickConfirm(), false, 'vurgu yokken onaylanacak aday yok');
  assert.equal(P.pickStep(1), true);
  assert.deepEqual(store.multi, ['a1', 'a2']);
  assert.equal(layers.length, 1);
  assert.deepEqual(layers[0].at, [3, 0], 'en batidaki aday: giz');
  assert.ok(bar().textContent.includes('1 / 3: giz'), bar().textContent);
  P.pickStep(1);
  assert.deepEqual(layers.map((l) => l.at), [[1, 3]], 'a3; kil (gecersiz), uzak (ekran disi) gezilmez');
  P.pickStep(-1); P.pickStep(-1);
  assert.ok(bar().textContent.includes('3 / 3: b1'));
  assert.equal(UA.stepUnit(1), true, 'N pickte adaylari gezer');
  assert.deepEqual(store.multi, ['a1', 'a2']);
  P.pickStep(-1);
  assert.equal(P.pickConfirm(), true);
  assert.deepEqual(got.map((x) => x.slice(0, 2)), [['item', 'b1']]);
  assert.deepEqual(got[0][2], { lat: 4, lng: 4 });
  store.applyPatch({ items: { upsert: [{ ...store.rawItem('b1'), geometry: at(6, 6) }] } });
  assert.deepEqual(layers.map((l) => l.at), [[6, 6]], 'halka ogeyle tasinir');
  store.applyPatch({ items: { remove: ['b1'] } });
  assert.equal(layers.length, 0, 'silinen adayin halkasi kalkar');
  P.pickStep(1);
  store.setPick(null);
  assert.equal(layers.length, 0);
  store.setPick({ mode: 'attack', ids: ['a1'] });
  view = { west: 100, east: 110, south: -1, north: 1 };
  assert.equal(P.pickStep(1), true, 'ekranda aday yoksa hepsi gezilir');
  assert.equal(calls.at(-1)[0], 'panInside');
  store.setPick(null);
});

test('5.7, 7.4: bagla kipinde isaretliler halkayla; Enter onEnter (vurgulanan adayla)', () => {
  fresh();
  store.setPick({ mode: 'attach', commandId: 'a3', ids: ['a1'] });
  assert.deepEqual(layers.map((l) => l.at), [[2, -5]]);
  store.emit('pick:item', { id: 'a2', latlng: null });
  assert.equal(layers.length, 2);
  got.length = 0;
  P.pickStep(1);
  assert.equal(P.pickConfirm(), true);
  assert.deepEqual(got, [['enter', 'a1']]);
  store.setPick(null);
  assert.equal(layers.length, 0);
  P.registerPickMode('strike', { text: () => 'x' });
  store.setPick({ mode: 'strike', ids: ['a1'] });
  assert.equal(P.pickStep(1), false, 'adayi olmayan kip');
  assert.equal(P.openPickList(), false);
  assert.equal(byText(bar(), 'Listeden seç').hidden, true);
  store.setPick(null);
});

test('7.4: "Listeden seç": taraf baslikli, uzaklik sirali, aranir; secince tik gibi gecer ve pencere kapanir; bagla kipinde acik kalir', async () => {
  fresh();
  store.setPick({ mode: 'attack', ids: ['a1', 'a2'] });
  const btn = byText(bar(), 'Listeden seç');
  assert.equal(btn.hidden, false);
  got.length = 0;
  btn.click();
  await wait(40);
  const root = document.getElementById('modal-root');
  const box = () => root.querySelector('.modal');
  const rows = () => box().querySelectorAll('.zm-pick-list-row');
  assert.deepEqual(box().querySelectorAll('.zm-pick-list-head').map((n) => n.textContent), ['Mavi', 'Kırmızı']);
  assert.deepEqual(rows().map((r) => r.dataset.id), ['giz', 'a3', 'uzak', 'b1'], 'taraf icinde yakindan uzaga; gecersiz aday yok');
  assert.match(rows()[0].textContent, /km/);
  const q = box().querySelector('input[type="search"]');
  q.value = 'UZ';
  fire(q, 'input');
  assert.deepEqual(rows().map((r) => r.dataset.id), ['uzak']);
  q.value = 'zzz';
  fire(q, 'input');
  assert.equal(rows().length, 0);
  assert.ok(box().textContent.includes('Sonuç yok'));
  q.value = '';
  fire(q, 'input');
  rows()[1].click();
  await wait(5);
  assert.equal(box(), null, 'pencere kapandi');
  assert.deepEqual(got.map((x) => x.slice(0, 2)), [['item', 'a3']]);
  store.setPick(null);
  store.setPick({ mode: 'attach', commandId: 'a3' });
  P.openPickList();
  await wait(40);
  rows()[0].click();
  await wait(5);
  assert.ok(box(), 'acik kalir');
  assert.equal(store.pick.ids.length, 1);
  assert.deepEqual(rows().map((r) => r.getAttribute('aria-pressed')).sort(), ['false', 'true']);
  store.setPick(null);
  await wait(5);
  assert.equal(box(), null, 'kip kapaninca liste de kapanir');
});

test('kaynak: yeni metinler iki dilli, uzun tire ve kivrik tirnak yok, LF', () => {
  for (const f of ['unit-actions', 'pick', 'multisel', 'multisel-copy', 'multisel-drag', 'panels/multisel-panel']) {
    const src = fs.readFileSync(new URL(`public/js/${f}.js`, ROOT), 'utf8');
    assert.equal(src.includes('\r'), false, f);
    assert.equal(/[—‘’“”]/.test(src), false, f);
    for (const m of src.matchAll(/\bt\(('(?:[^'\\]|\\.)*')\s*\)/g)) assert.fail(`${f}: tek dilli metin ${m[1]}`);
  }
  assert.ok(R.itemNodes);
});
