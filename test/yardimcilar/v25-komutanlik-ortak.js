// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 kol 3 testlerinin ortak sahnesi (test dosyasi
// degil, yardimci): sahte DOM (v18-panel-sahte-dom.js), kucuk sahte Leaflet, sahte soket. Soketin yaniti testin verdigi islevden gelir
// (varsayilan: bos basari). Durum dogrudan store.setState ile kurulur; gercek sunucu kurali isteyen testler answer'a applyOp verir.
import { registerHooks } from 'node:module';
import { installFakeDom, FakeEl } from './v18-panel-sahte-dom.js';

export const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

export const dom = installFakeDom();
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
globalThis.getSelection = () => ({ isCollapsed: true });
export const docCapture = {};
document.addEventListener = (ev, fn, opt) => { if (opt === true) (docCapture[ev] ||= []).push(fn); };
const byId = (id, tag = 'div') => { const n = new FakeEl(tag); n.id = id; dom.body.append(n); return n; };
export const modalRoot = byId('modal-root');
export const mapWrap = byId('map-wrap');
export const mapEl = byId('map');
export const treeHost = new FakeEl('div');
treeHost.id = 'command-tree-host';
treeHost.hidden = true;
dom.pane.insertBefore(treeHost, dom.host);
// modal() en ustteki pencereyi lastElementChild ile tanir; acilir menu dugme konumu okur
Object.defineProperty(FakeEl.prototype, 'lastElementChild', { get() { const c = this.children; return c[c.length - 1] || null; }, configurable: true });
Object.defineProperty(FakeEl.prototype, 'tabIndex', { get() { return Number(this.getAttribute('tabindex') ?? -1); }, set(v) { this.setAttribute('tabindex', String(v)); }, configurable: true });
Object.defineProperty(FakeEl.prototype, 'options', { get() { return this.querySelectorAll('option'); }, configurable: true });
FakeEl.prototype.getClientRects = function rects() { return [1]; };

// ---------------------------------------------------------------- sahte Leaflet
export const drawn = { lines: [], markers: [] };
class Layer {
  constructor(at, options) { this.at = at; this.options = options || {}; this.on_ = false; this.h = {}; this.dragging = { enable() {}, disable() {} }; }
  on(names, fn) { for (const n of names.split(' ')) (this.h[n] ||= []).push(fn); return this; }
  off(names, fn) { for (const n of names.split(' ')) this.h[n] = (this.h[n] || []).filter((x) => x !== fn); return this; }
  bindTooltip() { return this; }
  addTo() { this.on_ = true; return this; }
  remove() { this.on_ = false; return this; }
  bringToFront() { return this; }
  setLatLngs(v) { this.at = v; this.sets = (this.sets || 0) + 1; return this; }
  getElement() { return (this.el ||= new FakeEl('div')); }
  getLatLng() { return this.at; }
  setIcon() {}
  setZIndexOffset() {}
}
class Marker extends Layer {}
class Circle extends Layer {}
globalThis.L = {
  Marker, Circle,
  marker: (at, o) => { const m = new Marker(at, o); drawn.markers.push(m); return m; },
  polyline: (at, o) => { const m = new Layer(at, o); drawn.lines.push(m); return m; },
  layerGroup: () => ({ addTo() { return this; }, remove() {}, clearLayers() {} }),
  divIcon: (o) => ({ options: o }),
  latLng: (a, b) => (typeof a === 'object' ? a : { lat: a, lng: b }),
  point: (x, y) => ({ x, y }),
  DomEvent: { stopPropagation() {} },
};
const panes = {};
export const map = {
  _loaded: false, panned: [], on() { return this; }, off() {}, fire() {}, getZoom: () => 6, getMaxZoom: () => 18, getContainer: () => mapEl,
  getPane: (n) => panes[n], createPane: (n) => (panes[n] = new FakeEl('div')), getCenter: () => ({ lat: 10, lng: 20 }), getSize: () => ({ x: 1000, y: 800 }),
  // 1 derece = 10 piksel; merkez (10, 20) ekranin ortasinda
  latLngToContainerPoint: (p) => ({ x: 500 + (p.lng - 20) * 10, y: 400 - (p.lat - 10) * 10 }),
  containerPointToLatLng: (p) => ({ lat: 10 - (p.y - 400) / 10, lng: 20 + (p.x - 500) / 10 }),
  panBy(d) { this.panned.push(d); }, wrapLatLng: (x) => x,
};
export { panes };

// ---------------------------------------------------------------- sahte soket
// power: catisma penceresinin guc onizlemesi (v50; op degildir, sent'e girmez). (body) -> yanit; verilmezse { ok: false }
export const net = { sent: [], answer: null, power: null };
globalThis.io = () => ({
  connected: true, auth: {}, io: { opts: { query: {} } }, on() {}, close() {}, disconnect() {}, removeAllListeners() {},
  emit(ev, body, ack) {
    if (ev === 'battle:preview') { queueMicrotask(async () => { const r = net.power && await net.power(body); if (typeof ack === 'function') ack(r || { ok: false }); }); return; }
    const { kind, ...data } = body;
    net.sent.push({ kind, ...data });
    const r = net.answer ? net.answer(kind, data) : {};
    if (r === 'timeout') return;
    if (typeof ack === 'function') queueMicrotask(() => ack(r && r.error ? { ok: false, ...r } : { ok: true, data: r }));
  },
});

await import('../../shared/i18n.js');
export const { store } = await import('../../public/js/store.js');
const { connectSocket } = await import('../../public/js/api.js');
connectSocket('jeton');
export const ui = await import('../../public/js/ui.js');

// ---------------------------------------------------------------- durum
export const ADMIN = { id: 'p_admin', role: 'admin', username: 'km', displayName: 'Kriz Masası', groupIds: [] };
export const BLUE = { id: 'p_blue', role: 'delegate', username: 'mavi', displayName: 'Mavi Heyet', groupIds: [], canEdit: false };
export const RED = { id: 'p_red', role: 'delegate', username: 'kizil', displayName: 'Kızıl Heyet', groupIds: [], canEdit: false };
export const at = (x, y = 10) => ({ type: 'Point', coordinates: [x, y] });
export const mk = (id, x, more = {}) => ({
  id, layerId: 'l1', type: 'marker', title: id, icon: { key: 'zm:infantry' }, geometry: at(x), visibility: { mode: 'inherit' }, factionId: 'f_blue', ...more,
});
export const FACTIONS = [
  { id: 'f_blue', name: 'Mavi', color: '#2563eb', order: 0, parties: { profiles: ['p_blue'], groups: [] } },
  { id: 'f_red', name: 'Kızıl', color: '#7c2d12', order: 1, parties: { profiles: ['p_red'], groups: [] } },
];
export const TYPES = [{ id: 't_inf', name: 'Piyade', category: 'infantry', rangeKm: 5, attack: 1, defense: 1 }];

// Ornek: ordu > kolordu > a1; ordu > a2, a3; bagsiz b1; kizil ordu > r1
export function sampleItems() {
  return [
    mk('ordu', 10, { title: '1. Ordu', command: { level: 'army' } }),
    mk('kol', 12, { title: '1. Kolordu', command: { level: 'corps' }, commandId: 'ordu' }),
    mk('a1', 14, { title: 'Alfa 10', commandId: 'kol', forces: [{ typeId: 't_inf', count: 1000 }] }),
    mk('a2', 16, { title: 'Alfa 2', commandId: 'ordu', forces: [{ typeId: 't_inf', count: 500 }] }),
    mk('a3', 18, { title: 'Alfa 1', commandId: 'ordu' }),
    mk('b1', 20, { title: 'Bağsız' }),
    mk('r_ordu', 30, { title: 'Kızıl Ordu', command: { level: 'custom', levelText: 'Cephe grubu' }, factionId: 'f_red' }),
    mk('r1', 31, { title: 'Kızıl 1', factionId: 'f_red', commandId: 'r_ordu', forces: [{ typeId: 't_inf', count: 70 }] }),
  ];
}
export function setWorld({ me = ADMIN, items = sampleItems(), ...extra } = {}) {
  store.reset();
  store.setState({
    session: { id: 's_k3', rev: 1, name: 'Deneme' }, me, profiles: me.role === 'admin' ? [ADMIN, BLUE, RED] : [me], groups: [],
    layers: [{ id: 'l1', name: 'Açık', order: 0, visibility: { mode: 'public' } }, { id: 'l_kil', name: 'Kilitli', order: 1, locked: true, visibility: { mode: 'public' } }],
    items, countries: {}, palette: [], factions: me.role === 'admin' ? FACTIONS : [], unitTypes: me.role === 'admin' ? TYPES : [], relations: {}, ...extra,
  });
  store.setConnected(true);
  store.setTool('select');
  net.sent.length = 0;
  net.answer = null;
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
}
// Delegenin aldigi gorunum: ham alanlar yok, agac ayri liste
export function delegateWorld(me = BLUE, extra = {}) {
  const strip = ({ command, commandId, factionId, forces, visibility, ...it }) => it;
  const items = sampleItems().filter((i) => i.factionId === 'f_blue').map(strip);
  items.find((i) => i.id === 'a1').forcesView = [{ name: 'Piyade', category: 'infantry', count: 1000 }];
  items.find((i) => i.id === 'a2').forcesView = [{ name: 'Piyade', category: 'infantry', count: 480, approx: true }];
  setWorld({
    me, items,
    commands: [{ id: 'ordu', level: 'army', parent: null, units: ['a2', 'a3'] }, { id: 'kol', level: 'corps', parent: 'ordu', units: ['a1'] }], ...extra,
  });
}

export const wait = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });
export const field = (root, f) => root.querySelector(`[data-field="${f}"]`);
export const texts = (root, sel) => root.querySelectorAll(sel).map((n) => n.textContent);
export const modalBox = () => modalRoot.children[modalRoot.children.length - 1] || null;
export const menuNode = () => dom.body.querySelectorAll('.menu-pop').at(-1) || null;
export const ctx = () => ({ store, map, op: async () => ({}), ui });
export function seenOf(ev) { const list = []; const off = store.on(ev, (p) => list.push(p)); return { list, off }; }
