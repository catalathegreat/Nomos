// Nomos: kurgusal Model BM kriz haritasi. SPEC-v16 3.2 (kol A2) testlerinin ortak duzenegi. Zararsiz test kodu.
// Dosya adi .test.js ile bitmez: npm test onu ayrica kosturmaz. Sahte harita (dogrusal izdusum: x = lng * 10,
// y = -lat * 10), kucuk sahte DOM, gercek store.js ve gercek multisel-drag.js denetleyicisi.
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
export const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
if (!globalThis.localStorage) {
  globalThis.localStorage = memoryStorage();
  globalThis.localStorage.setItem('nomos.lang', 'tr');
  globalThis.sessionStorage = memoryStorage();
  globalThis.window = globalThis;
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
}

// ---------------------------------------------------------------- kucuk sahte DOM
export class FakeEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attrs = {};
    this.style = {};
    this.className = '';
  }
  get classList() {
    const self = this;
    const list = () => String(self.className || '').split(/\s+/).filter(Boolean);
    return {
      add: (...c) => { self.className = [...new Set([...list(), ...c])].join(' '); },
      remove: (...c) => { self.className = list().filter((x) => !c.includes(x)).join(' '); },
      contains: (c) => list().includes(c),
      toggle: (c, on) => { const want = on === undefined ? !list().includes(c) : !!on; if (want) self.classList.add(c); else self.classList.remove(c); return want; },
    };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  appendChild(n) { n.parentNode = this; this.children.push(n); return n; }
  removeChild(n) { this.children = this.children.filter((x) => x !== n); n.parentNode = null; return n; }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  closest(sel) {
    const classes = sel.split(',').map((s) => s.trim()).filter((s) => s.startsWith('.')).map((s) => s.slice(1));
    for (let x = this; x; x = x.parentNode) if (x.classList && classes.some((c) => x.classList.contains(c))) return x;
    return null;
  }
}
if (!globalThis.document) {
  globalThis.document = {
    documentElement: new FakeEl('html'),
    body: new FakeEl('body'),
    createElement: (tag) => new FakeEl(tag),
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
  };
}
export const fakeDoc = {
  createElement: (tag) => new FakeEl(tag),
  createElementNS: (ns, tag) => new FakeEl(tag),
};

export const { store } = await import('../../public/js/store.js');
export const D = await import('../../public/js/multisel-drag.js');

// ---------------------------------------------------------------- durum
export const ADMIN = { id: 'p_admin', role: 'admin', username: 'km', displayName: 'Kriz Masası', groupIds: [] };
export const DEL = { id: 'p_del', role: 'delegate', username: 'taraf', displayName: 'Taraf', groupIds: [] };
const point = (x, y) => ({ type: 'Point', coordinates: [x, y] });
export function baseState(me = ADMIN, extraItems = []) {
  return {
    session: { id: 's_v16a2', rev: 1, name: 'Deneme' },
    me,
    profiles: [ADMIN, DEL],
    groups: [],
    layers: [
      { id: 'l_pub', name: 'Açık', order: 0, visibility: { mode: 'public' } },
      { id: 'l_kil', name: 'Kilitli', order: 1, locked: true, visibility: { mode: 'public' } },
      { id: 'l_gizle', name: 'Yerelde gizli', order: 2, visibility: { mode: 'public' } },
    ],
    items: [
      { id: 'i1', layerId: 'l_pub', type: 'marker', title: 'Bir', geometry: point(1, 1), visibility: { mode: 'inherit' } },
      { id: 'i2', layerId: 'l_pub', type: 'marker', title: 'İki', geometry: point(2, 2), visibility: { mode: 'inherit' } },
      { id: 'i3', layerId: 'l_pub', type: 'line', title: 'Üç', geometry: { type: 'LineString', coordinates: [[3, 3], [4, 4]] }, visibility: { mode: 'inherit' } },
      { id: 'big', layerId: 'l_pub', type: 'polygon', title: 'Büyük alan', geometry: { type: 'Polygon', coordinates: [[[0, 0], [30, 0], [30, 30], [0, 0]]] }, visibility: { mode: 'inherit' } },
      { id: 'c1', layerId: 'l_pub', type: 'circle', title: 'Menzil', radiusKm: 50, geometry: point(6, 6), visibility: { mode: 'inherit' } },
      { id: 'k1', layerId: 'l_kil', type: 'marker', title: 'Kilitli', geometry: point(2, 3), visibility: { mode: 'inherit' } },
      { id: 'g1', layerId: 'l_gizle', type: 'marker', title: 'Gizli katman', geometry: point(3, 2), visibility: { mode: 'inherit' } },
      ...extraItems,
    ],
    countries: {},
    palette: [],
  };
}
export function fresh(me = ADMIN, extraItems = []) {
  store.reset();
  store.setState(baseState(me, extraItems));
  store.hiddenLayers = new Set(['l_gizle']);
  store.connected = true;
  store.setTool('select');
}

// ---------------------------------------------------------------- sahte harita ve denetleyici
export function harness({ touch = false, moveResult = true, preview = null, unpreview = null } = {}) {
  const container = new FakeEl('div');
  container.className = 'leaflet-container';
  const paneHost = new FakeEl('div');
  const panes = {};
  const counts = { dragDisable: 0, dragEnable: 0, bzDisable: 0, bzEnable: 0 };
  let dragOn = true;
  let bzOn = true;
  const map = {
    dragging: { enabled: () => dragOn, enable: () => { dragOn = true; counts.dragEnable++; }, disable: () => { dragOn = false; counts.dragDisable++; } },
    boxZoom: { enabled: () => bzOn, enable: () => { bzOn = true; counts.bzEnable++; }, disable: () => { bzOn = false; counts.bzDisable++; } },
    mouseEventToContainerPoint: (e) => ({ x: e.clientX, y: e.clientY }),
    containerPointToLatLng: (p) => ({ lng: p.x / 10, lat: -p.y / 10 }),
    latLngToLayerPoint: (ll) => ({ x: ll.lng * 10, y: -ll.lat * 10 }),
    getPane: (n) => panes[n] || null,
    createPane: (n) => { panes[n] = new FakeEl('div'); paneHost.appendChild(panes[n]); return panes[n]; },
  };
  // oge dugumleri: her ogeye bir etkilesimli dugum (isaretci ikonu gibi), harita kabinda
  const nodes = new Map();
  for (const it of store.raw.items) {
    const n = new FakeEl('div');
    n.className = 'leaflet-marker-icon leaflet-interactive';
    n.itemId = it.id;
    container.appendChild(n);
    nodes.set(it.id, n);
  }
  const countryPath = new FakeEl('path');
  countryPath.className = 'leaflet-interactive zm-country';
  container.appendChild(countryPath);
  const control = new FakeEl('div');
  control.className = 'leaflet-control-container';
  container.appendChild(control);
  const moves = [];
  const toasts = [];
  const announces = [];
  let focused = 0;
  let clock = 1000;
  let resolveMove = null;
  const api = D.createMultiSelDrag({
    map, store, container, doc: fakeDoc,
    move: (ids, delta) => {
      moves.push({ ids, ...delta });
      if (moveResult === 'hold') return new Promise((r) => { resolveMove = r; });
      return Promise.resolve(moveResult);
    },
    toast: (text, kind) => toasts.push({ text, kind }),
    announce: (text) => announces.push(text),
    itemAt: (node) => (node && node.itemId) || null,
    nodesOf: (id) => (nodes.has(id) ? [nodes.get(id)] : []),
    focus: () => { focused++; },
    isTouch: () => touch,
    offlineText: () => 'Bağlantı yok',
    now: () => clock,
    raf: (fn) => fn(),
    ...(preview ? { preview, unpreview } : {}), // SPEC-v33 3.5 iyimser yerlestirme (yoksa eski yol)
  });
  // olay yapicilari
  const ev = (type, target, x, y, extra = {}) => {
    const e = {
      type, target, clientX: x, clientY: y, button: 0, buttons: type === 'mouseup' ? 0 : 1,
      shiftKey: false, ctrlKey: false, altKey: false, metaKey: false,
      defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopImmediatePropagation() { this.stopped = true; },
      ...extra,
    };
    return e;
  };
  const down = (target, x, y, extra) => { const e = ev('mousedown', target, x, y, extra); api.onDown(e); return e; };
  const move = (x, y, extra) => { const e = ev('mousemove', container, x, y, extra); api.onMove(e); return e; };
  const up = (x, y, extra) => { const e = ev('mouseup', container, x, y, extra); api.onUp(e); return e; };
  const click = (target = container) => { const e = ev('click', target, 0, 0); api.onClick(e); return e; };
  const key = (k) => { const e = { key: k, defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; } }; api.onKey(e); return e; };
  // kap noktasi: lng, lat -> x, y
  const at = (lng, lat) => ({ x: lng * 10, y: -lat * 10 });
  return {
    api, map, container, panes, nodes, countryPath, control, counts, moves, toasts, announces,
    get focused() { return focused; },
    tick: (ms) => { clock += ms; },
    resolveMove: (v) => resolveMove && resolveMove(v),
    down, move, up, click, key, at,
    ghost: () => (panes[D.GHOST_PANE] ? panes[D.GHOST_PANE].children[0] || null : null),
    box: () => container.children.find((n) => n.classList.contains('zm-boxsel')) || null,
  };
}
