// Nomos: kurgusal Model BM kriz haritasi. SPEC-v16 3.3 (kol A3) istemci: multisel-copy.js (coklu Cogalt,
// Dokunarak ekle, durum satiri), draw.js yapistirma dali ve Ctrl+D, store.js multiAdd, shared/create-many.js; sahte DOM
// ve gercek store.js ile. Zararsiz arayuz kodu. Sahte DOM kalibi test/v16-coklu-secim-istemci.test.js ile ayni.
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
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = memoryStorage();
globalThis.localStorage.setItem('nomos.lang', 'tr');
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });

// ---------------------------------------------------------------- kucuk sahte DOM (v15-tur-sonu-akis kalibi)
class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.data = String(text); this.parentNode = null; }
  get textContent() { return this.data; }
}
function matchOne(n, sel) {
  const re = /([a-zA-Z][\w-]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g;
  let m;
  let any = false;
  while ((m = re.exec(sel))) {
    any = true;
    if (m[1] && n.tagName !== m[1].toUpperCase()) return false;
    if (m[2] && !n.classList.contains(m[2])) return false;
    if (m[3] && n.id !== m[3]) return false;
    if (m[4]) {
      const v = n.getAttribute(m[4]);
      if (v === null) return false;
      if (m[5] !== undefined && v !== m[5]) return false;
    }
  }
  return any;
}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = {};
    this.dataset = {};
    this.style = { setProperty() {} };
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.open = false;
    this.tabIndex = 0;
    this.id = '';
    this.value = '';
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
  get isConnected() { let x = this; while (x.parentNode) x = x.parentNode; return x === globalThis.document.body; }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get lastElementChild() { const c = this.children; return c[c.length - 1] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  set innerHTML(v) { this.childNodes = []; const s = String(v).replace(/<[^>]*>/g, ''); if (s) this.append(new FakeText(s)); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); }
  getAttribute(k) {
    if (k in this.attrs) return this.attrs[k];
    if (k.startsWith('data-')) { const d = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()); return d in this.dataset ? String(this.dataset[d]) : null; }
    return null;
  }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); } }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  // v19 teknik: coklu secim paneli artimli cizimi (satir yerinde yenilenir, sira insertBefore ile) icin
  get nextSibling() { const p = this.parentNode; return p ? p.childNodes[p.childNodes.indexOf(this) + 1] || null : null; }
  insertBefore(n, ref) { if (!ref) { this.append(n); return n; } if (n === ref) return n; if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.splice(this.childNodes.indexOf(ref), 0, n); return n; }
  replaceWith(n) { const p = this.parentNode; if (!p) return; const next = this.nextSibling; p.removeChild(this); p.insertBefore(n, next === n ? n.nextSibling : next); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  closest(sel) { for (let x = this; x instanceof FakeEl; x = x.parentNode) if (sel.split(',').some((p) => matchOne(x, p.trim()))) return x; return null; }
  focus() { globalThis.document.activeElement = this; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 }; }
  get offsetWidth() { return 10; }
  get offsetHeight() { return 10; }
  all() { const out = []; const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } }; walk(this); return out; }
  querySelectorAll(sel) { const parts = sel.split(',').map((s) => s.trim()); return this.all().filter((n) => parts.some((p) => matchOne(n, p))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  click() { return Promise.all((this.listeners.click || []).map((fn) => fn({ type: 'click', target: this, currentTarget: this, preventDefault() {}, stopPropagation() {} }))); }
}
globalThis.Node = FakeNode;
globalThis.Element = FakeEl;
const body = new FakeEl('body');
const docListeners = {};
const capListeners = {};
globalThis.document = {
  documentElement: new FakeEl('html'),
  body,
  activeElement: null,
  visibilityState: 'visible',
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => body.all().find((n) => n.id === id) || null,
  querySelector: (sel) => body.querySelector(sel),
  querySelectorAll: (sel) => body.querySelectorAll(sel),
  // yakalama evresi (capture) ayri tutulur: tarayicida belgede once o calisir (press() bunu taklit eder)
  addEventListener: (ev, fn, opt) => { ((opt === true || (opt && opt.capture)) ? capListeners : docListeners)[ev] ||= []; ((opt === true || (opt && opt.capture)) ? capListeners : docListeners)[ev].push(fn); },
  removeEventListener: (ev, fn) => { docListeners[ev] = (docListeners[ev] || []).filter((x) => x !== fn); },
};
document.activeElement = body;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.getSelection = () => ({ isCollapsed: true, toString: () => '' });
const modalRoot = new FakeEl('div'); modalRoot.id = 'modal-root';
const toastRoot = new FakeEl('div'); toastRoot.id = 'toast-root';
const panelEl = new FakeEl('div'); panelEl.id = 'multisel'; panelEl.hidden = true;
const mapEl = new FakeEl('div'); mapEl.id = 'map';
const mapWrap = new FakeEl('div'); mapWrap.id = 'map-wrap';
body.append(modalRoot, toastRoot, panelEl, mapEl, mapWrap);

globalThis.L = { latLng: (a, b) => (a && typeof a === 'object' ? { lat: a.lat, lng: a.lng } : { lat: a, lng: b }) };

const { store } = await import('../../public/js/store.js');
const MS = await import('../../public/js/multisel.js');
const MP = await import('../../public/js/panels/multisel-panel.js');
const MC = await import('../../public/js/multisel-copy.js');
const CMX = await import('../../shared/create-many.js');
const { CREATE_MANY_MAX } = await import('../../shared/move.js');

// ---------------------------------------------------------------- durum

const ADMIN = { id: 'p_admin', role: 'admin', username: 'km', displayName: 'Kriz Masası', groupIds: [] };
const ADMIN2 = { id: 'p_admin2', role: 'admin', username: 'km2', displayName: 'İkinci Masa', groupIds: [] };
const DEL = { id: 'p_del', role: 'delegate', username: 'taraf', displayName: 'Taraf', groupIds: ['g1'], canEdit: true };
const point = (x, y) => ({ type: 'Point', coordinates: [x, y] });
function baseState(me = ADMIN) {
  return {
    session: { id: 's_v16a3', rev: 1, name: 'Deneme' },
    me,
    profiles: [ADMIN, ADMIN2, DEL],
    groups: [{ id: 'g1', name: 'Grup' }],
    layers: [
      { id: 'l_pub', name: 'Açık', order: 0, visibility: { mode: 'public' } },
      { id: 'l_adm', name: 'Gizli', order: 1, visibility: { mode: 'admin' } },
    ],
    items: [
      { id: 'i1', layerId: 'l_pub', type: 'marker', title: 'Bir', geometry: point(1, 1), visibility: { mode: 'inherit' }, createdBy: 'p_admin', editors: ['p_del'], battles: 3, updatedAt: 5 },
      { id: 'i2', layerId: 'l_pub', type: 'marker', title: '', titleEn: 'Two', geometry: point(2, 2), visibility: { mode: 'admin' } },
      { id: 'i3', layerId: 'l_pub', type: 'line', title: 'Üç', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, visibility: { mode: 'inherit' } },
      { id: 'h1', layerId: 'l_adm', type: 'marker', title: 'Gizli', geometry: point(5, 5), visibility: { mode: 'inherit' } },
    ],
    countries: {},
    palette: [],
  };
}
function fresh(me = ADMIN) {
  store.reset();
  store.setState(baseState(me));
  store.connected = true;
}

// sahte ctx: islem kaydi, bildirim. items:createMany ve item:create yaniti once yamayi uygular (sunucu yamayi
// yanittan once yollar, realtime.js broadcast sonra ack)
const ops = [];
const toasts = [];
let seq = 0;
const fakeMap = {
  getContainer: () => mapEl,
  getCenter: () => ({ lat: 10, lng: 20 }),
  getBounds: () => ({ contains: () => true }),
  latLngToContainerPoint: (ll) => ({ x: ll.lng * 100, y: -ll.lat * 100, add([dx, dy]) { return { x: this.x + dx, y: this.y + dy }; } }),
  containerPointToLatLng: (p) => ({ lng: p.x / 100, lat: -p.y / 100 }),
};
const ui = await import('../../public/js/ui.js');
const ctx = {
  store,
  map: fakeMap,
  op: async (kind, payload) => {
    ops.push({ kind, ...payload });
    if (kind === 'items:createMany') {
      const made = payload.items.map((it) => ({ ...it, id: `n${++seq}` }));
      store.applyPatch({ items: { upsert: made } });
      return { ids: made.map((x) => x.id) };
    }
    if (kind === 'item:create') {
      const made = { ...payload.item, id: `n${++seq}` };
      store.applyPatch({ items: { upsert: [made] } });
      return { item: made };
    }
    return {};
  },
  ui: {
    ...ui,
    el: ui.el,
    toast: (msg, kind) => { toasts.push([msg, kind]); },
    guard: async (p, ok) => { try { const r = await p; if (ok) toasts.push([ok, 'ok']); return r; } catch (e) { toasts.push([e.message, 'error']); return undefined; } },
    modal: async () => true,
  },
};
fresh();
const D = await import('../../public/js/draw.js');
try { D.initDraw({ ...ctx, map: { ...fakeMap, on() {}, off() {}, dragging: { enable() {}, disable() {} } } }); } catch { /* arac cubugu yok */ }
MS.initMultiSel(ctx);
MP.initMultiSelPanel(ctx);
MC.initMultiSelCopy(ctx);

function keyEvent(k, extra = {}) {
  return { key: k, code: '', target: body, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, defaultPrevented: false, propagationStopped: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.propagationStopped = true; }, stopImmediatePropagation() { this.propagationStopped = true; }, ...extra };
}
// Belgeye kayitli butun keydown dinleyicileri sirayla (draw.js, multisel.js, multisel-copy.js); durdurulursa kesilir
function press(k, extra = {}) {
  const e = keyEvent(k, extra);
  for (const fn of [...(capListeners.keydown || []), ...(docListeners.keydown || [])]) { fn(e); if (e.propagationStopped) break; }
  return e;
}
const btn = (key) => panelEl.querySelectorAll('button').find((b) => b.dataset && b.dataset.mselKey === key) || null;
const reset = () => { ops.length = 0; toasts.length = 0; };

// ---------------------------------------------------------------- saf yardimcilar

test('createManyProblem: 500 ustu ve 4 MB ustu istek iki dilli neden ve sayiyla; sinirda null', () => {
  const small = [{ type: 'marker', title: 'a' }];
  assert.equal(CMX.createManyProblem(small, 'duplicate'), null);
  assert.equal(CMX.CREATE_MANY_MAX_BYTES, 4 * 1024 * 1024);
  const many = Array.from({ length: CREATE_MANY_MAX + 1 }, () => ({ type: 'marker' }));
  const p1 = CMX.createManyProblem(many, 'duplicate');
  assert.match(p1.tr, /en fazla 500 öğe çoğaltılabilir; seçimde 501 öğe var/);
  assert.match(p1.en, /At most 500 items can be duplicated at once; the selection has 501 items/);
  const p2 = CMX.createManyProblem(many, 'paste');
  assert.match(p2.tr, /yapıştırılabilir; panoda 501 öğe var/);
  assert.match(p2.en, /pasted at once; the clipboard has 501 items/);
  const big = [{ type: 'polygon', description: 'ş'.repeat(2_200_000) }];
  assert.ok(CMX.createManyBytes(big) > CMX.CREATE_MANY_MAX_BYTES, 'UTF-8 bayt sayilir');
  const p3 = CMX.createManyProblem(big, 'paste');
  assert.match(p3.tr, /Pano tek seferde yapıştırılamayacak kadar büyük \(4,2 MB; sınır 4 MB\)/);
  assert.match(p3.en, /The clipboard is too large to paste at once \(4\.2 MB; the limit is 4 MB\)/);
  const p4 = CMX.createManyProblem(big, 'duplicate');
  assert.match(p4.tr, /Seçim tek seferde çoğaltılamayacak kadar büyük/);
  for (const p of [p1, p2, p3, p4]) assert.equal(/\u2014/.test(p.tr + p.en), false, 'uzun tire yok');
});

test('duplicateCopies: tekli Cogalt kurali (baslik eki, cleanItemCopy keepSharing), ayni fark ve grup +-85 icinde', () => {
  fresh();
  const srcs = ['i1', 'i2', 'i3'].map((id) => store.rawItem(id));
  const out = MC.duplicateCopies(srcs, 0.24, -0.24);
  assert.equal(out.length, 3);
  assert.deepEqual(out.map((x) => x.title), ['Bir (kopya)', 'Two (kopya)', 'Üç (kopya)']);
  // SPEC-v48 A2: ek uygulamanindir, iki dilde yazilir; ada dokunulmaz
  assert.deepEqual(out.map((x) => x.titleEn), ['Bir (copy)', 'Two (copy)', 'Üç (copy)']);
  assert.ok(out.every((x) => !('id' in x) && !('updatedAt' in x) && !('createdBy' in x)), 'kimlik, sahiplik ve zaman alanlari atilir');
  assert.equal(out[0].battles, undefined, 'savas gecmisi atilir');
  assert.deepEqual(out[0].editors, ['p_del'], 'duzenleyiciler korunur (keepSharing)');
  assert.deepEqual(out[1].visibility, { mode: 'admin' }, 'gizli ogenin kopyasi gizli kalir');
  assert.equal(out[0].layerId, 'l_pub');
  assert.deepEqual(out[0].geometry.coordinates, [1.24, 0.76]);
  assert.deepEqual(out[2].geometry.coordinates, [[0.24, -0.24], [1.24, 0.76]]);
  const north = MC.duplicateCopies([{ type: 'marker', title: 'K', geometry: point(0, 84.9) }], 0, 1);
  assert.equal(north[0].geometry.coordinates[1], 85, 'grup kuzey sinirinda kirpilir');
  const long = MC.duplicateCopies([{ type: 'marker', title: 'x'.repeat(199), geometry: point(0, 0) }], 0, 0);
  assert.equal(long[0].title.length, 200, 'baslik 200 karakterde kesilir (tekli Cogalt ile ayni)');
  assert.equal(srcs[0].title, 'Bir', 'kaynak degismez');
});

test('screenDelta: ekranda 24 piksel saga ve asagi (o anki olcekte piksel -> derece)', () => {
  assert.deepEqual(MC.screenDelta(fakeMap), { dLng: 0.24, dLat: -0.24 });
  assert.equal(MC.DUP_STEP_PX, 24);
  assert.equal(MC.screenDelta(null), null);
});

// ---------------------------------------------------------------- store.multiAdd

test('store.setMultiAdd: yalniz Kriz Masasi Sec aracinda acilir; her degisimde multiAdd olayi', () => {
  fresh();
  const seen = [];
  const off = store.on('multiAdd', (v) => seen.push(v));
  store.setMultiAdd(true);
  assert.equal(store.multiAdd, true);
  store.setMultiAdd(true);
  store.setMultiAdd(false);
  assert.deepEqual(seen, [true, false], 'yalniz deger degisince');
  fresh(DEL);
  store.setMultiAdd(true);
  assert.equal(store.multiAdd, false, 'delege acamaz');
  fresh();
  store.setTool('marker');
  store.setMultiAdd(true);
  assert.equal(store.multiAdd, false, 'Sec araci disinda acilmaz');
  off();
});

test('multiAdd kapanir: reset, taraf gozu, sunum, arac degisimi, rol dususu (tam durum ve yama)', () => {
  const on = () => { store.setMultiAdd(true); assert.equal(store.multiAdd, true); };
  fresh(); on(); store.reset(); assert.equal(store.multiAdd, false, 'reset');
  fresh(); on(); store.setViewAs('p_del'); assert.equal(store.multiAdd, false, 'taraf gozu');
  fresh(); on(); store.setPresenting(true); assert.equal(store.multiAdd, false, 'sunum');
  fresh(); on(); store.setTool('marker'); assert.equal(store.multiAdd, false, 'arac degisimi');
  fresh(); on(); store.setState(baseState({ ...ADMIN, role: 'delegate' })); assert.equal(store.multiAdd, false, 'rol dususu (tam durum)');
  fresh(); on();
  const seen = [];
  const off = store.on('multiAdd', (v) => seen.push(v));
  store.applyPatch({ profiles: { upsert: [{ ...ADMIN, role: 'delegate' }] } });
  assert.equal(store.multiAdd, false, 'rol dususu (yama)');
  assert.deepEqual(seen, [false], 'kapanis olayi yayilir');
  off();
});

// ---------------------------------------------------------------- coklu Cogalt

test('Ctrl+D coklu secimde: tek items:createMany, kopyalar kayik, yeni kopyalar secili; tarayici yer imi engellenir', async () => {
  fresh();
  store.selectMany(['i1', 'i2', 'i3']);
  reset();
  const e = press('d', { ctrlKey: true });
  assert.equal(e.defaultPrevented, true);
  await wait(10);
  assert.deepEqual(ops.map((o) => o.kind), ['items:createMany']);
  assert.equal(ops[0].items.length, 3);
  assert.deepEqual(ops[0].items[0].geometry.coordinates, [1.24, 0.76]);
  assert.equal(store.multi.length, 3);
  assert.ok(store.multi.every((id) => /^n\d+$/.test(id)), 'yeni kopyalar secili');
  assert.ok(toasts.some(([m]) => m === '3 öğe çoğaltıldı'), JSON.stringify(toasts));
});

test('Ctrl+D tekli secimde eski yol (duplicateItem); delegede hicbir sey; yazi alaninda yok', async () => {
  // tekli secim: render.js duplicateItem yolu aynen (bu sahte ortamda render.js kurulmadigi icin kaynaktan bakilir)
  const dsrc = read('public/js/draw.js');
  assert.match(dsrc, /if \(store\.hasMulti\(\) && store\.canMultiSelect\(\)\) \{\n\s*e\.preventDefault\(\);\n\s*store\.emit\('multi:duplicate'\);\n\s*return;\n\s*\}\n\s*const item = selectedItem\(\);\n\s*if \(item && isFullAdmin\(\)\) \{\n\s*e\.preventDefault\(\);\n\s*duplicateItem\(item\.id\);/);
  fresh();
  store.selectMany(['i1', 'i2']);
  reset();
  const e = press('d', { ctrlKey: true, target: new FakeEl('input') });
  await wait(10);
  assert.equal(ops.length, 0, 'metin kutusunda kisayol yok');
  assert.equal(e.defaultPrevented, false);
  fresh(DEL);
  store.selectMany(['i1', 'i3']);
  reset();
  press('d', { ctrlKey: true });
  await wait(10);
  assert.equal(ops.length, 0, 'delege coklu cogaltamaz');
});

test('Cogalt: secim siniri 500 ile ayni, baglanti yokken gonderilmez', async () => {
  fresh();
  const extra = Array.from({ length: CREATE_MANY_MAX + 1 }, (_, i) => ({ id: `m${i}`, layerId: 'l_pub', type: 'marker', title: `M${i}`, geometry: point(i / 100, 1), visibility: { mode: 'inherit' } }));
  store.applyPatch({ items: { upsert: extra } });
  store.selectMany(extra.map((x) => x.id));
  reset();
  // v49 H-2: secilebilen her sey (500) cogaltilir
  await MC.duplicateSelection();
  assert.equal(ops[0].payload ? ops[0].payload.items.length : ops[0].items.length, CREATE_MANY_MAX);
  fresh();
  store.selectMany(['i1', 'i2']);
  store.connected = false;
  reset();
  assert.equal(await MC.duplicateSelection(), false);
  assert.equal(ops.length, 0);
  store.connected = true;
});

test('panel: Cogalt dugmesi tek items:createMany; Dokunarak ekle aria-pressed, durum satiri, Kapat ve Esc', async () => {
  fresh();
  store.selectMany(['i1', 'i3']);
  const dup = btn('duplicate');
  assert.ok(dup, 'Cogalt dugmesi panelde');
  assert.equal(dup.dataset.zmWrite, '1', 'cevrimdisi pasiflestirilir (markWrite)');
  assert.match(dup.textContent, /Çoğalt/);
  reset();
  await dup.click();
  await wait(10);
  assert.deepEqual(ops.map((o) => o.kind), ['items:createMany']);
  assert.equal(store.multi.length, 2);

  let add = btn('multiadd');
  assert.ok(add, 'Dokunarak ekle dugmesi panelde');
  assert.equal(add.getAttribute('aria-pressed'), 'false');
  assert.match(add.textContent, /Çoklu seç/); // SPEC-v25 7.1
  await add.click();
  assert.equal(store.multiAdd, true);
  add = btn('multiadd');
  assert.equal(add.getAttribute('aria-pressed'), 'true');
  const bar = document.querySelector('.zm-multi-addbar');
  assert.ok(bar && !bar.hidden, 'durum satiri gorunur');
  assert.equal(bar.getAttribute('role'), 'status');
  assert.equal(document.body.classList.contains('zm-multiadd-on'), true, 'R3-3: kip acikken govde sinifi (telefonda alt sayfa basliga iner)');
  assert.match(bar.textContent, /Çoklu seçim açık/);
  // Esc once kipi kapatir, secim kalir
  const e = press('Escape');
  assert.equal(store.multiAdd, false);
  assert.equal(e.propagationStopped, true);
  assert.equal(store.multi.length, 2, 'ilk Esc secimi silmez');
  assert.ok(bar.hidden, 'durum satiri gizlenir');
  assert.equal(btn('multiadd').getAttribute('aria-pressed'), 'false');
  // Kapat dugmesi
  store.setMultiAdd(true);
  assert.equal(bar.hidden, false);
  await bar.querySelector('.zm-multi-addbar-close').click();
  assert.equal(store.multiAdd, false);
  assert.equal(document.activeElement, btn('multiadd'), 'v16 duzeltme R3-5: Kapat sonrasi odak Dokunarak ekle dugmesine');
  assert.equal(document.body.classList.contains('zm-multiadd-on'), false, 'R3-3: govde sinifi kalkti');
  // kip kapaliyken Esc secimi temizler (A1 davranisi)
  press('Escape');
  assert.equal(store.hasMulti(), false);
});

test('dokunarak ekle: render.js multi:toggle yoluyla secime ekler ve cikarir; tekli secimde de kip acik kalir', () => {
  fresh();
  store.selectMany(['i1', 'i3']);
  store.setMultiAdd(true);
  store.emit('multi:toggle', { id: 'i2' });
  assert.deepEqual(store.multi, ['i1', 'i3', 'i2']);
  store.emit('multi:toggle', { id: 'i2' });
  assert.deepEqual(store.multi, ['i1', 'i3']);
  store.emit('multi:toggle', { id: 'i3' });
  assert.deepEqual(store.selection, { kind: 'item', id: 'i1' });
  assert.equal(store.multiAdd, true, 'secim teke inince kip kapanmaz (durum satirindan kapatilir)');
  assert.equal(document.querySelector('.zm-multi-addbar').hidden, false);
  store.setMultiAdd(false);
  const r = read('public/js/render.js');
  assert.match(r, /if \(store\.multiAdd === true && store\.canMultiSelect\(\)\) \{ store\.emit\('multi:toggle', \{ id \}\); return; \}/);
});

// ---------------------------------------------------------------- yapistirma

function setClip(items, by = 'p_admin') {
  localStorage.setItem('nomos.clipboard', JSON.stringify({ v: 1, at: Date.now() + (++seq), by, items }));
}
const clipItem = (title, x) => ({ type: 'marker', layerId: 'l_pub', title, geometry: point(x, 1) });

test('Kriz Masasi cok ogeli yapistirma: tek items:createMany, yapistirilanlar secili; tek oge eski yol', async () => {
  fresh();
  setClip([clipItem('A', 1), clipItem('B', 2), clipItem('C', 3)]);
  reset();
  const n = await D.pasteClipboard({ lat: 5, lng: 7 });
  assert.equal(n, 3);
  assert.deepEqual(ops.map((o) => o.kind), ['items:createMany']);
  assert.deepEqual(ops[0].items.map((x) => x.title), ['A', 'B', 'C']);
  assert.deepEqual(ops[0].items[1].geometry.coordinates, [7, 5], 'grup merkezi hedefe');
  assert.equal(store.multi.length, 3, 'yapistirilanlar secili');
  assert.ok(toasts.some(([m]) => m === '3 öğe yapıştırıldı'));
  setClip([clipItem('Tek', 1)]);
  reset();
  await D.pasteClipboard({ lat: 5, lng: 7 });
  assert.deepEqual(ops.map((o) => o.kind), ['item:create']);
  assert.equal(store.selection && store.selection.kind, 'item');
});

test('delege yapistirmasi degismez: her oge ayri item:create', async () => {
  fresh(DEL);
  setClip([clipItem('A', 1), clipItem('B', 2)], 'p_del');
  reset();
  const n = await D.pasteClipboard({ lat: 5, lng: 7 });
  assert.equal(n, 2);
  assert.deepEqual(ops.map((o) => o.kind), ['item:create', 'item:create']);
});

test('yapistirma 4 MB ya da 500 ustu: gonderilmez, sayili iki dilli neden', async () => {
  fresh();
  setClip([{ ...clipItem('Büyük', 1), description: 'ş'.repeat(1_200_000) }, { ...clipItem('Büyük 2', 2), description: 'ş'.repeat(1_200_000) }]);
  reset();
  assert.equal(await D.pasteClipboard({ lat: 5, lng: 7 }), 0);
  assert.equal(ops.length, 0);
  assert.ok(toasts.some(([m, k]) => /Pano tek seferde yapıştırılamayacak kadar büyük \(4,6 MB; sınır 4 MB\)/.test(m) && k === 'error'), JSON.stringify(toasts));
  setClip(Array.from({ length: CREATE_MANY_MAX + 5 }, (_, i) => clipItem(`P${i}`, i / 100)));
  reset();
  assert.equal(await D.pasteClipboard({ lat: 5, lng: 7 }), 0);
  assert.equal(ops.length, 0);
  assert.ok(toasts.some(([m]) => /en fazla 500 öğe yapıştırılabilir; panoda 505 öğe var/.test(m)));
});

// ---------------------------------------------------------------- kaynak ve CSS

test('kaynak: Gecmis etiketi ve adim metni; multisel.css A3 capasi altinda yalniz tema degiskenleri, Dokunarak ekle 44 px', () => {
  const log = read('public/js/panels/log.js');
  assert.match(log, /'items:createMany': \['öğe ekledi', 'added items'\]/);
  assert.match(log, /'items:createMany': \['\{x\} eklendi', '\{x\} added'\]/);
  const css = read('public/css/multisel.css');
  const a3 = css.slice(css.indexOf('/* SPEC-v16 A3:'));
  assert.ok(a3.length > 80, 'A3 kurallari capanin altinda');
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), false, 'sabit renk yok');
  assert.match(a3, /\.zm-msel-multiadd \{[^}]*min-height: 44px;/);
  assert.match(a3, /\.zm-multi-addbar \.btn \{[^}]*min-height: 44px;[^}]*min-width: 44px;/);
  for (const f of ['public/js/multisel-copy.js', 'shared/create-many.js']) {
    const src = read(f);
    assert.equal(/\u2014/.test(src), false, `${f}: uzun tire yok`);
    for (const m of src.matchAll(/\bt\(('(?:[^'\\]|\\.)*')\s*\)/g)) assert.fail(`${f}: tek dilli metin ${m[1]}`);
  }
  assert.match(read('public/js/multisel-copy.js').split('\n').find((l) => /export function initMultiSelCopy/.test(l)) ? read('public/js/multisel-copy.js') : '', /if \(!c \|\| !c\.store\) return;/);
});
