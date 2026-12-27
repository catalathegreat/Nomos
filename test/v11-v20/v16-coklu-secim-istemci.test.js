// Nomos: kurgusal Model BM kriz haritasi. SPEC-v16 3.1 (kol A1) istemci: multisel.js ve panels/multisel-panel.js
// sahte DOM'da (gercek store.js ile). Zararsiz arayuz kodu. Sinananlar: silme onayi metni (K-2), katmana tasima kitle
// genislemesi (K-1), Kaydir farki, sag tik satiri (A-1: delegede yok), Shift+tik yolu ve kilitli katman, klavye
// (Delete onayli, Ctrl+X once pano sonra silme), panel (baslik, tur dokumu, A-2 cokludan tekliye, odak, duyuru,
// registerMultiAction), katman paneli eslemesi, kaynak kancalari ve CSS kurallari.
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
  addEventListener: (ev, fn) => { (docListeners[ev] ||= []).push(fn); },
  removeEventListener: (ev, fn) => { docListeners[ev] = (docListeners[ev] || []).filter((x) => x !== fn); },
};
document.activeElement = body;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.getSelection = () => ({ isCollapsed: true, toString: () => '' });
const modalRoot = new FakeEl('div'); modalRoot.id = 'modal-root';
const toastRoot = new FakeEl('div'); toastRoot.id = 'toast-root';
const panelEl = new FakeEl('div'); panelEl.id = 'multisel'; panelEl.hidden = true;
const mapEl = new FakeEl('div'); mapEl.id = 'map';
body.append(modalRoot, toastRoot, panelEl, mapEl);

const { store } = await import('../../public/js/store.js');
const MS = await import('../../public/js/multisel.js');
const MP = await import('../../public/js/panels/multisel-panel.js');
const CM = await import('../../public/js/contextmenu.js');

// ---------------------------------------------------------------- durum

const ADMIN = { id: 'p_admin', role: 'admin', username: 'km', displayName: 'Kriz Masası', groupIds: [] };
const DEL = { id: 'p_del', role: 'delegate', username: 'taraf', displayName: 'Taraf', groupIds: ['g1'], canEdit: true };
const OBS = { id: 'p_obs', role: 'observer', username: 'izle', displayName: 'İzleyici', groupIds: [] };
const point = (x, y) => ({ type: 'Point', coordinates: [x, y] });
function baseState(me = ADMIN) {
  return {
    session: { id: 's_v16a1', rev: 1, name: 'Deneme' },
    me,
    profiles: [ADMIN, DEL, OBS],
    groups: [{ id: 'g1', name: 'Grup' }],
    layers: [
      { id: 'l_pub', name: 'Açık', order: 0, visibility: { mode: 'public' } },
      { id: 'l_kil', name: 'Kilitli', order: 1, locked: true, visibility: { mode: 'public' } },
      { id: 'l_adm', name: 'Gizli', order: 2, visibility: { mode: 'admin' } },
    ],
    items: [
      { id: 'i1', layerId: 'l_pub', type: 'marker', title: 'Bir', geometry: point(1, 1), visibility: { mode: 'inherit' } },
      { id: 'i2', layerId: 'l_pub', type: 'marker', title: 'İki', geometry: point(2, 2), visibility: { mode: 'inherit' } },
      { id: 'i3', layerId: 'l_pub', type: 'line', title: 'Üç', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, visibility: { mode: 'inherit' } },
      { id: 'k1', layerId: 'l_kil', type: 'marker', title: 'Kilitli', geometry: point(4, 4), visibility: { mode: 'inherit' } },
      { id: 'h1', layerId: 'l_adm', type: 'marker', title: 'Gizli', geometry: point(5, 5), visibility: { mode: 'inherit' } },
      { id: 'h2', layerId: 'l_adm', type: 'polygon', title: 'Gizli alan', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }, visibility: { mode: 'inherit' } },
    ],
    countries: {},
    palette: [{ id: 'pal1', name: 'Mavi', order: 0 }],
  };
}
function fresh(me = ADMIN) {
  store.reset();
  store.setState(baseState(me));
  store.connected = true;
}

// sahte ctx: islem kaydi, bildirim, modal yaniti
const ops = [];
const toasts = [];
let modalAnswer = true;
const modals = [];
const fakeMap = {
  getContainer: () => mapEl,
  getCenter: () => ({ lat: 10, lng: 20 }),
  latLngToContainerPoint: (ll) => ({ x: ll.lng * 100, y: -ll.lat * 100 }),
  containerPointToLatLng: (p) => ({ lng: p.x / 100, lat: -p.y / 100 }),
};
const ui = await import('../../public/js/ui.js');
const ctx = {
  store,
  map: fakeMap,
  op: async (kind, payload) => { ops.push({ kind, ...payload }); return { count: (payload.ids || []).length }; },
  ui: {
    ...ui,
    el: ui.el,
    toast: (msg, kind) => { toasts.push([msg, kind]); },
    guard: async (p, ok) => { try { const r = await p; if (ok) toasts.push([ok, 'ok']); return r; } catch (e) { toasts.push([e.message, 'error']); return undefined; } },
    modal: async (opts) => { modals.push(opts); return typeof modalAnswer === 'function' ? modalAnswer(opts) : modalAnswer; },
  },
};
fresh();
// draw.js pano islevleri modul duzeyindeki store'u kullanir: initDraw'u sahte haritayla cagir (arac cubugu kurulamazsa
// hata yutulur; store ilk satirda atanir)
const D = await import('../../public/js/draw.js');
try { D.initDraw({ ...ctx, map: { ...fakeMap, on() {}, off() {}, dragging: { enable() {}, disable() {} } } }); } catch { /* arac cubugu yok */ }
MS.initMultiSel(ctx);
MP.initMultiSelPanel(ctx);
const live = document.getElementById('zm-msel-live');

function key(k, extra = {}) {
  const e = { key: k, code: '', target: body, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra };
  MS.onMultiKey(e);
  return e;
}

// ---------------------------------------------------------------- saf yardimcilar

test('deletePlan: kucuk secimde "Sil" ve geri al metni; ilk bes ad ve kalan sayi; 6 MB ustunde dürüst metin (K-2)', () => {
  const items = Array.from({ length: 7 }, (_, i) => ({ id: `x${i}`, title: `Öğe ${i}` }));
  const p = MS.deletePlan(items);
  assert.equal(p.n, 7);
  assert.equal(p.question, '7 öğe silinsin mi?');
  assert.equal(p.note, 'Geri al (Ctrl+Z) ile geri getirebilirsiniz.');
  assert.equal(p.okLabel, 'Sil');
  assert.deepEqual(p.names, ['Öğe 0', 'Öğe 1', 'Öğe 2', 'Öğe 3', 'Öğe 4']);
  assert.equal(p.more, 've 2 öğe daha');
  assert.equal(p.permanent, false);
  const big = [{ id: 'b', title: 'Büyük', description: 'x'.repeat(MS.DELETE_UNDO_LIMIT_BYTES) }, { id: 'c', title: '' }];
  const q = MS.deletePlan(big);
  assert.equal(q.permanent, true);
  assert.equal(q.note, 'Bu seçim geri alma sırasına sığmayacak kadar büyük; silme geri alınamaz.');
  assert.equal(q.okLabel, 'Kalıcı olarak sil');
  assert.deepEqual(q.names, ['Büyük', 'Adsız öğe']);
  assert.equal(q.more, '');
  assert.equal(MS.deletePlan(items, { limitBytes: 10 }).permanent, true);
  // Turkce harfler bayt olarak sayilir
  assert.equal(MS.jsonBytes('ğ'), 4);
});

test('deletePlan (v16 duzeltme R1-1): 4-6 MB ASCII secim JSON olarak 6 MB altinda ama sunucu olcusuyle 8 MB ustunde: kalici', () => {
  const items = Array.from({ length: 250 }, (_, i) => ({ id: `i_${String(i).padStart(10, '0')}`, type: 'marker', title: `N${i}`, description: 'x'.repeat(18000) }));
  assert.ok(MS.jsonBytes(items) < MS.DELETE_UNDO_LIMIT_BYTES, 'JSON 6 MB altinda');
  const p = MS.deletePlan(items, { viewerCount: 3 });
  assert.equal(p.permanent, true, 'sunucu bu adimi siraya almaz (tooBig); onay geri alinabilir dememeli');
  assert.equal(p.okLabel, 'Kalıcı olarak sil');
  // ayni ogelerin yarisi sigar
  assert.equal(MS.deletePlan(items.slice(0, 100), { viewerCount: 3 }).permanent, false);
});

// Son dogrulama Y-3: deleteSelection deletePlan'a HAM ogeleri ve delege/gozlemci sayisini verir. Olcu sinirin tam
// kiyisina ayarlanir: gorebilen payi (oge basina taraf basina 40) sayilmazsa onay yanlis soz verir.
test('deleteSelection kablosu (Y-3): onay sunucu olcusunu ham ogeler ve gorebilen taraf sayisiyla hesaplar', async () => {
  const { deleteStepBytes, UNDO_STEP_BYTES } = await import('../../shared/move.js');
  fresh();
  const viewers = store.raw.profiles.filter((p) => p.role !== 'admin').length;
  assert.equal(viewers, 2);
  // iki oge: gorebilen payi olmadan tavanin 80 bayt alti, payla (2 oge x 2 taraf x 40 = 160) 80 bayt ustu
  const set = (len1) => {
    store.applyPatch({ items: { upsert: [
      { ...store.rawItem('i1'), description: 'x'.repeat(2_000_000) },
      { ...store.rawItem('i2'), description: 'x'.repeat(len1) },
    ] } });
    return ['i1', 'i2'].map((id) => store.rawItem(id));
  };
  let len = 2_000_000;
  const gap = UNDO_STEP_BYTES - 80 - deleteStepBytes(set(len), 0);
  assert.equal(gap % 2, 0, 'karakter basina 2 bayt');
  len += gap / 2;
  const raws = set(len);
  assert.equal(deleteStepBytes(raws, 0), UNDO_STEP_BYTES - 80);
  assert.equal(deleteStepBytes(raws, viewers), UNDO_STEP_BYTES + 80);
  assert.ok(MS.jsonBytes(raws) < MS.DELETE_UNDO_LIMIT_BYTES, 'JSON kurali tek basina yakalamaz');
  store.selectMany(['i1', 'i2']);
  modals.length = 0; ops.length = 0;
  modalAnswer = false;
  assert.equal(await MS.deleteSelection(), false);
  assert.equal(modals.length, 1);
  assert.equal(modals[0].actions[1].label, 'Kalıcı olarak sil', 'gorebilen payi sayildi');
  assert.deepEqual(ops, [], 'vazgecince islem gitmez');
  // 81 karakter kisalt (162 bayt): payla birlikte de tavanin altinda, onay geri alinabilir der
  set(len - 81);
  store.selectMany(['i1', 'i2']);
  modals.length = 0;
  assert.equal(await MS.deleteSelection(), false);
  assert.equal(modals[0].actions[1].label, 'Sil');
  modalAnswer = true;
  fresh();
});

test('widenedCount: gizli ogeler acik katmana -> genisler; gizliye ya da ayni kitleye tasima genislemez (K-1)', () => {
  fresh();
  const v = store.view();
  const raw = (id) => store.rawItem(id);
  const L = (id) => store.rawLayer(id);
  const profiles = store.raw.profiles;
  assert.equal(MS.widenedCount([raw('h1'), raw('h2')], v.layersById, L('l_pub'), profiles), 2);
  assert.equal(MS.widenedCount([raw('i1'), raw('i2')], v.layersById, L('l_adm'), profiles), 0, 'daraltma onay istemez');
  assert.equal(MS.widenedCount([raw('i1')], v.layersById, L('l_kil'), profiles), 0, 'ayni kitle');
  assert.equal(MS.widenedCount([raw('h1')], v.layersById, L('l_adm'), profiles), 0, 'ayni katman');
  const custom = { ...raw('h1'), visibility: { mode: 'custom', allowedProfiles: ['p_del'], allowedGroups: [] } };
  assert.equal(MS.widenedCount([custom], v.layersById, L('l_pub'), profiles), 1, 'gozlemci yeni gorur');
  assert.equal(MS.widenedCount([custom], v.layersById, L('l_pub'), [ADMIN, DEL]), 0, 'delege zaten goruyordu');
  assert.equal(MS.widenedCount([raw('h1')], v.layersById, L('l_pub'), [ADMIN]), 0, 'taraf yoksa genisleme yok');
});

test('nudgeDelta: ekranda 40 piksel karsiligi; yatayda dLat 0, dikeyde dLng 0; grup +-85 icinde', () => {
  assert.deepEqual(MS.nudgeDelta(fakeMap, 'right'), { dLng: 0.4, dLat: 0 });
  assert.deepEqual(MS.nudgeDelta(fakeMap, 'left'), { dLng: -0.4, dLat: 0 });
  assert.deepEqual(MS.nudgeDelta(fakeMap, 'up'), { dLng: 0, dLat: 0.4 });
  assert.deepEqual(MS.nudgeDelta(fakeMap, 'down'), { dLng: 0, dLat: -0.4 });
  assert.deepEqual(MS.nudgeDelta(fakeMap, 'up', [{ geometry: point(0, 84.9) }]), { dLng: 0, dLat: 0.1 });
  assert.equal(MS.nudgeDelta(fakeMap, 'yan'), null);
  assert.equal(MS.nudgeDelta(null, 'up'), null);
});

// ---------------------------------------------------------------- secim yollari

test('Shift+tik yolu (multi:toggle): uc oge, birini cikarma; kilitli katman eklenmez ve bildirim; delegede hicbir sey', () => {
  fresh();
  toasts.length = 0;
  store.select({ kind: 'item', id: 'i1' });
  store.emit('multi:toggle', { id: 'i2' });
  store.emit('multi:toggle', { id: 'h1' });
  assert.deepEqual(store.multi, ['i1', 'i2', 'h1']);
  store.emit('multi:toggle', { id: 'i2' });
  assert.deepEqual(store.multi, ['i1', 'h1']);
  store.emit('multi:toggle', { id: 'k1' });
  assert.deepEqual(store.multi, ['i1', 'h1']);
  assert.ok(toasts.some(([m]) => m === 'Kilitli katmandaki öğe seçime eklenmez'));
  fresh(DEL);
  store.select({ kind: 'item', id: 'i1' });
  store.emit('multi:toggle', { id: 'i2' });
  assert.deepEqual(store.multi, []);
  assert.deepEqual(store.selection, { kind: 'item', id: 'i1' }, 'delegede tekli secim degismez');
});

test('sag tik satiri (A-1): delege, taraf gozu, sunum ve baska aracta yok; Kriz Masasinda Secime ekle / Secimden cikar', async () => {
  fresh(DEL);
  assert.deepEqual(MS.menuRows({ kind: 'item', id: 'i1' }), []);
  assert.deepEqual(CM.extraRows('item', 'i1', null).filter((r) => r.label), [], 'delege menusune hicbir satir sizmaz');
  fresh();
  const rows = MS.menuRows({ kind: 'item', id: 'i1' });
  assert.equal(rows[1].label, 'Seçime ekle');
  assert.deepEqual(MS.menuRows({ kind: 'country', id: 'TUR' }), []);
  assert.deepEqual(MS.menuRows({ kind: 'map', id: null }), []);
  assert.equal(MS.menuRows({ kind: 'item', id: 'k1' })[1].disabled, true, 'kilitli oge pasif');
  // uzun basma ayni satiri verir: tikla
  store.select({ kind: 'item', id: 'i2' });
  await rows[1].onClick();
  assert.deepEqual(store.multi, ['i2', 'i1']);
  assert.equal(MS.menuRows({ kind: 'item', id: 'i1' })[1].label, 'Seçimden çıkar');
  assert.ok(CM.extraRows('item', 'i1', null).some((r) => r.label === 'Seçimden çıkar'), 'kayit contextmenu.js uzerinden');
  store.setTool('marker');
  assert.deepEqual(MS.menuRows({ kind: 'item', id: 'i1' }), []);
  store.setTool('select');
  store.setViewAs('p_del');
  assert.deepEqual(MS.menuRows({ kind: 'item', id: 'i1' }), []);
  store.setViewAs(null);
});

// ---------------------------------------------------------------- klavye ve eylemler

test('Delete: onay penceresi (sayi, adlar, Vazgec ilk), onayla items:delete; vazgecince istek yok; sonra odak haritada ve duyuru', async () => {
  fresh();
  store.selectMany(['i1', 'i2', 'h1']);
  ops.length = 0;
  modals.length = 0;
  modalAnswer = false;
  key('Delete');
  await wait(5);
  assert.equal(modals.length, 1);
  assert.equal(ops.length, 0, 'vazgecince silme yok');
  const m = modals[0];
  assert.equal(m.actions[0].label, 'Vazgeç');
  assert.equal(m.actions[1].label, 'Sil');
  assert.equal(m.actions[1].kind, 'danger');
  const txt = m.body.textContent;
  assert.ok(txt.includes('3 öğe silinsin mi?') && txt.includes('Bir') && txt.includes('Geri al (Ctrl+Z)'));
  modalAnswer = true;
  document.activeElement = body;
  key('Delete');
  await wait(50);
  assert.deepEqual(ops.map((o) => o.kind), ['items:delete']);
  assert.deepEqual(ops[0].ids, ['i1', 'i2', 'h1']);
  assert.equal(store.hasMulti(), false, 'silmeden sonra secim temizlenir');
  assert.equal(document.activeElement, mapEl, 'odak haritaya doner (K-17)');
  for (let i = 0; i < 50 && live.textContent !== '3 öğe silindi'; i++) await wait(10); // duyuru 30 ms sonra yazilir; yuk altinda gecikir
  assert.equal(live.textContent, '3 öğe silindi');
});

test('Ctrl+X: once panoya uc oge, sonra onaysiz items:delete; Ctrl+C yalniz pano; yazi alaninda kisayol yok', async () => {
  fresh();
  store.selectMany(['i1', 'i2', 'i3']);
  ops.length = 0;
  modals.length = 0;
  localStorage.removeItem('nomos.clipboard');
  const e0 = key('c', { ctrlKey: true, target: Object.assign(new FakeEl('input'), {}) });
  assert.equal(e0.defaultPrevented, false, 'metin kutusunda kisayol calismaz');
  assert.equal(localStorage.getItem('nomos.clipboard'), null);
  key('c', { ctrlKey: true });
  const clip = JSON.parse(localStorage.getItem('nomos.clipboard'));
  assert.equal(clip.items.length, 3);
  assert.equal(clip.v, 1);
  assert.equal(ops.length, 0);
  localStorage.removeItem('nomos.clipboard');
  key('x', { ctrlKey: true });
  await wait(20);
  assert.equal(JSON.parse(localStorage.getItem('nomos.clipboard')).items.length, 3, 'kesmeden once pano yazildi');
  assert.deepEqual(ops.map((o) => o.kind), ['items:delete']);
  assert.equal(modals.length, 0, 'kesme onaysiz');
});

test('Katmana tasi: kitle genisliyorsa uc dugmeli onay; Gorunurlugu koru keepVisibility, Katmaninkini kullan bayraksiz; daraltmada onay yok', async () => {
  fresh();
  store.selectMany(['h1', 'h2']);
  ops.length = 0;
  modals.length = 0;
  modalAnswer = 'keep';
  assert.equal(await MS.moveSelectionToLayer('l_pub'), true);
  assert.equal(modals.length, 1);
  assert.equal(modals[0].body.textContent, '2 öğe şu an göremeyen taraflara açılacak. Görünürlükleri korunsun mu?');
  assert.deepEqual(modals[0].actions.map((a) => a.label), ['Vazgeç', 'Katmanınkini kullan', 'Görünürlüğü koru']);
  assert.deepEqual(ops[0], { kind: 'items:bulkUpdate', ids: ['h1', 'h2'], patch: { layerId: 'l_pub' }, keepVisibility: true });
  modalAnswer = 'layer';
  await MS.moveSelectionToLayer('l_pub');
  assert.equal(ops[1].keepVisibility, undefined);
  modalAnswer = null;
  assert.equal(await MS.moveSelectionToLayer('l_pub'), false);
  assert.equal(ops.length, 2, 'Vazgec: istek yok');
  fresh();
  store.selectMany(['i1', 'i2']);
  modals.length = 0;
  await MS.moveSelectionToLayer('l_adm');
  assert.equal(modals.length, 0, 'kitle daraliyor: onay yok');
  assert.deepEqual(ops[2], { kind: 'items:bulkUpdate', ids: ['i1', 'i2'], patch: { layerId: 'l_adm' } });
  assert.equal(await MS.moveSelectionToLayer('l_kil'), false, 'kilitli hedef');
});

test('Kaydir: items:move nudge: true ve ekranda 40 piksel farki; baglanti yokken istek yok', async () => {
  fresh();
  store.selectMany(['i1', 'i2']);
  ops.length = 0;
  await MS.nudgeSelection('right');
  assert.deepEqual(ops[0], { kind: 'items:move', ids: ['i1', 'i2'], dLng: 0.4, dLat: 0, nudge: true });
  store.connected = false;
  await MS.nudgeSelection('up');
  assert.equal(ops.length, 1);
  store.connected = true;
});

// ---------------------------------------------------------------- panel

test('panel: baslik, tur dokumu, eylemler, Kaydir dugmeleri; cokludan tekliye (A-2) ve bosa geciste gizlenir', async () => {
  fresh();
  assert.equal(panelEl.hidden, true);
  store.selectMany(['i1', 'i2', 'i3']);
  assert.equal(panelEl.hidden, false);
  assert.equal(panelEl.querySelector('.zm-msel-title').textContent, '3 öğe seçili');
  assert.equal(panelEl.querySelector('.zm-msel-kinds').textContent, '2 ikon, 1 çizgi');
  assert.equal(panelEl.getAttribute('aria-label'), 'Seçim paneli');
  const labels = panelEl.querySelectorAll('.zm-msel-btn-label').map((n) => n.textContent);
  // SPEC-v28 6; SPEC-v37 2.9: "Renk etiketi" yerine "Taraf"; v38: renk etiketi satirlari tamamen kalkti
  assert.deepEqual(labels, ['Kimler görebilir?', 'Durum', 'Taraf', 'Katmana taşı', 'Kopyala', 'Kes', 'Sil']);
  const nudges = panelEl.querySelectorAll('.zm-msel-nudge');
  assert.deepEqual(nudges.map((b) => b.getAttribute('aria-label')), ['Seçimi sola kaydır', 'Seçimi yukarı kaydır', 'Seçimi aşağı kaydır', 'Seçimi sağa kaydır']);
  assert.equal(panelEl.querySelectorAll('.zm-msel-row').length, 3);
  assert.equal(document.activeElement === body || !panelEl.contains(document.activeElement), true, 'panel acilinca odak calinmaz');
  await wait(40);
  assert.equal(live.textContent, '3 öğe seçili');
  // A-2: cokludan tekliye
  store.select({ kind: 'item', id: 'i1' });
  assert.equal(panelEl.hidden, true);
  await wait(40);
  assert.equal(live.textContent, 'Seçim temizlendi');
  store.selectMany(['i1', 'i2']);
  store.select(null);
  assert.equal(panelEl.hidden, true);
});

test('panel: Secimi temizle odagi haritaya verir; Secimden cikar; Kaydir basinca odak ayni dugmede kalir', async () => {
  fresh();
  store.selectMany(['i1', 'i2', 'i3']);
  const drop = panelEl.querySelectorAll('.zm-msel-drop')[1];
  await drop.click();
  assert.deepEqual(store.multi, ['i1', 'i3']);
  const right = panelEl.querySelectorAll('.zm-msel-nudge')[3];
  right.focus();
  ops.length = 0;
  await right.click();
  assert.equal(ops[0].kind, 'items:move');
  // sunucudan yama gelmis gibi: panel yeniden cizilir, odak ayni dugmeye doner
  store.applyPatch({ items: { upsert: [{ ...store.rawItem('i1'), geometry: point(1.4, 1) }] } });
  const again = panelEl.querySelectorAll('.zm-msel-nudge')[3];
  assert.equal(document.activeElement, again);
  await panelEl.querySelector('.zm-msel-clear').click();
  assert.equal(store.hasMulti(), false);
  assert.equal(document.activeElement, mapEl);
});

test('klavye (v16 duzeltme R3-1, R3-6): sayfa metni seciliyken odak haritadaysa Ctrl+C ogeleri kopyalar; Ctrl+A haritada sayfa metnini secmez', () => {
  fresh();
  store.selectMany(['i1', 'i2']);
  const was = globalThis.getSelection;
  globalThis.getSelection = () => ({ isCollapsed: false, toString: () => 'Üst çubuk metni' });
  try {
    document.activeElement = body;
    assert.equal(key('c', { ctrlKey: true }).defaultPrevented, false, 'odak haritada degil: tarayici metni kopyalar');
    document.activeElement = mapEl;
    assert.equal(key('c', { ctrlKey: true }).defaultPrevented, true, 'odak haritada: ogeler kopyalanir');
  } finally {
    globalThis.getSelection = was;
  }
  const ca = (target) => {
    const e = { key: 'a', code: 'KeyA', target, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    MS.onSelectAllKey(e);
    return e;
  };
  document.activeElement = mapEl;
  assert.equal(ca(mapEl).defaultPrevented, true, 'haritada Ctrl+A yutulur');
  document.activeElement = body;
  assert.equal(ca(body).defaultPrevented, false, 'harita disinda tarayici davranisi');
  assert.deepEqual([...store.multi], ['i1', 'i2'], 'Ctrl+A secimi degistirmez (SPEC-v16 3.1: Ctrl+A yok)');
});

test('panel (v16 duzeltme R4-2): secimle ilgisiz yama paneli yeniden kurmaz; secili ogeye ya da katmanlara dokunan kurar', () => {
  assert.equal(MP.touchesSelection({ full: true }, ['a']), true);
  assert.equal(MP.touchesSelection({ meta: true, items: { upsert: ['a'] } }, ['a']), false);
  assert.equal(MP.touchesSelection({ items: { upsert: ['z'], remove: [] } }, ['a', 'b']), false);
  assert.equal(MP.touchesSelection({ items: { upsert: [], remove: ['b'] } }, ['a', 'b']), true);
  assert.equal(MP.touchesSelection({ items: { upsert: [], remove: [] }, layers: true }, ['a']), true);
  assert.equal(MP.touchesSelection({ items: { upsert: [], remove: [] }, log: true, online: true }, ['a']), false);
  fresh();
  store.selectMany(['i1', 'i2']);
  const row0 = panelEl.querySelectorAll('.zm-msel-row')[0];
  store.applyPatch({ items: { upsert: [{ ...store.rawItem('i3'), title: 'Başka öğe' }] } });
  assert.equal(panelEl.querySelectorAll('.zm-msel-row')[0], row0, 'ilgisiz yama: ayni satir dugumu');
  store.applyPatch({ items: { upsert: [{ ...store.rawItem('i1'), title: 'Yeni ad' }] } });
  assert.notEqual(panelEl.querySelectorAll('.zm-msel-row')[0], row0, 'secili oge degisti: yeniden cizildi');
  assert.equal(panelEl.querySelectorAll('.zm-msel-row-name')[0].textContent, 'Yeni ad');
  // R3-9: rolsuz div'in adi okunmaz; R3-13: kisayol alt yazilari isaretli, tus adi sag tik menusuyle ayni
  assert.equal(panelEl.getAttribute('role'), 'region');
  assert.deepEqual(panelEl.querySelectorAll('.zm-msel-kbd').map((n) => n.textContent), ['Ctrl+C', 'Ctrl+X', 'Del']);
});

test('panel: Durum ok/cizgi/metne yalniz anlamli durumlari uygular; registerMultiAction izgaraya dugum ekler', () => {
  fresh();
  const items = ['i1', 'i2', 'i3'].map((id) => store.rawItem(id));
  assert.deepEqual(MP.statusTargets(items, 'damaged'), { ids: ['i1', 'i2'], skipped: 1 });
  assert.deepEqual(MP.statusTargets(items, 'planned'), { ids: ['i1', 'i2', 'i3'], skipped: 0 });
  assert.equal(MP.kindSummary([{ type: 'polygon' }, { type: 'arrow' }, { type: 'arrow' }, { type: 'label' }]), '1 alan, 2 ok, 1 metin');
  store.selectMany(['i1', 'i2']);
  let seen = null;
  const off = MP.registerMultiAction(({ ids }) => { seen = ids; return ui.el('button.btn.sm.zm-msel-btn', { dataset: { mselKey: 'dup' } }, ui.el('span.zm-msel-btn-label', {}, 'Çoğalt')); });
  assert.deepEqual(seen, ['i1', 'i2']);
  assert.ok(panelEl.querySelectorAll('.zm-msel-btn-label').some((n) => n.textContent === 'Çoğalt'));
  off();
  assert.ok(!panelEl.querySelectorAll('.zm-msel-btn-label').some((n) => n.textContent === 'Çoğalt'));
  const errs = console.error;
  console.error = () => {};
  try {
    const off2 = MP.registerMultiAction(() => { throw new Error('bozuk'); });
    assert.equal(panelEl.hidden, false, 'hata atan saglayici paneli bozmaz');
    off2();
  } finally { console.error = errs; }
});

test('baska sekme secili ogelerden birini silince secim kendiliginden kuculur; panel sayisi duser', () => {
  fresh();
  store.selectMany(['i1', 'i2', 'i3']);
  store.applyPatch({ items: { remove: ['i2'] } });
  assert.deepEqual(store.multi, ['i1', 'i3']);
  assert.equal(panelEl.querySelector('.zm-msel-title').textContent, '2 öğe seçili');
  store.applyPatch({ items: { remove: ['i3'] } });
  assert.deepEqual(store.selection, { kind: 'item', id: 'i1' });
  assert.equal(panelEl.hidden, true);
});

// ---------------------------------------------------------------- kaynak kancalari ve CSS

test('kancalar: render.js Shift dali ve vurgu; draw.js Esc, bos harita, copyItems, kisayollar; countries.js; layers.js', () => {
  const r = read('public/js/render.js');
  assert.match(r, /store\.isInMulti\(id\)/, 'isSelected coklu secimi kapsar');
  assert.match(r, /e\.originalEvent\.shiftKey && store\.canMultiSelect\(\)\) \{ store\.emit\('multi:toggle', \{ id \}\); return; \}/);
  // SPEC-v18 5 (M1): pinnedIds artik coklu secimi eklemez (SPEC-v16 3.1 kurali degisti); vurgu attachEntry'de geri gelir
  assert.doesNotMatch(r, /\.\.\.\(\(store && store\.multi\) \|\| \[\]\)/, 'pinnedIds coklu secimi eklemez');
  assert.match(r, /store\.on\('multiSelection', \(\) => \{ applyMultiHighlight\(\);/);
  assert.equal(/multi:dragstart/.test(r), false, 'surukleme kancasi A2nin');
  const d = read('public/js/draw.js');
  assert.match(d, /if \(store\.hasMulti\(\)\) \{ store\.select\(null\); focusMapContainer\(\); return; \}/);
  assert.match(d, /if \(store\.selection \|\| store\.hasMulti\(\)\) store\.select\(null\);/);
  assert.match(d, /export function shortcutsBlocked\(e\)/);
  assert.match(d, /export function shortcutLetter\(e\)/);
  assert.match(d, /export function copyItems\(ids/);
  assert.match(read('public/js/shortcuts.js'), /Seç aracında öğeyi seçime ekle ya da seçimden çıkar/); // SPEC-v25 8.1: tek tablo
  // v19: countries.js bolundu; ulke tiklamasi (onCountryClick) countries-core.js'te
  assert.match(read('public/js/countries-core.js'), /e\.originalEvent\.shiftKey && store\.hasMulti\(\)\) return;/);
  const l = read('public/js/panels/layers.js');
  assert.match(l, /store\.on\('multiSelection', paintFromMulti\)/);
  assert.match(l, /onkeydown: \(e\) => \{ if \(pickKey\(e, key\)\) return;/);
});

test('draw.js shortcutList: coklu secim satirlari Kriz Masasi duzeyinde; copyItems tek ve coklu pano bicimi', async () => {
  fresh();
  const list = D.shortcutList();
  const rows = list.filter((x) => x.level === 'admin' && /seçim/i.test(x.label));
  assert.ok(rows.length >= 3, JSON.stringify(rows));
  localStorage.removeItem('nomos.clipboard');
  assert.equal(D.copyItems(['i1', 'h1'], { quiet: true }), true);
  assert.deepEqual(JSON.parse(localStorage.getItem('nomos.clipboard')).items.map((x) => x.title), ['Bir', 'Gizli']);
  assert.equal(D.copyItem('i2', { quiet: true }), true);
  assert.equal(JSON.parse(localStorage.getItem('nomos.clipboard')).items.length, 1);
  assert.equal(D.copyItems([], { quiet: true }), false);
});

test('layers.js pickedItemIds: yalniz oge anahtarlari', async () => {
  const LP = await import('../../public/js/panels/layers.js');
  assert.deepEqual(LP.pickedItemIds(new Set(['i:a', 'c:TUR', 'i:b'])), ['a', 'b']);
});

test('multisel.css: yalniz tema degiskenleri, sunumda gizli, Kaydir 44 px; yeni metinler iki dilli', () => {
  const css = read('public/css/multisel.css');
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), false, 'sabit renk yok');
  assert.match(css, /body\.presenting #multisel \{ display: none !important; \}/);
  assert.match(css, /\.zm-msel-nudge \{[^}]*min-width: 44px; min-height: 44px;/);
  for (const f of ['public/js/multisel.js', 'public/js/panels/multisel-panel.js']) {
    const src = read(f);
    assert.equal(/\u2014/.test(src), false, `${f}: uzun tire yok`);
    // her t(...) iki argumanli
    for (const m of src.matchAll(/\bt\(('(?:[^'\\]|\\.)*')\s*\)/g)) assert.fail(`${f}: tek dilli metin ${m[1]}`);
  }
});
