// SPEC-v15 5 (kol C): acilis gorunumu ve kayitli gorunumler, istemci (public/js/homeview.js, map.js ilk gorunum,
// panels/profiles.js kancalari, views.css). Kurgusal Model BM kriz haritasi oyunu; zararsiz arayuz kodu. Denetim kucuk
// bir sahte DOM ve sahte Leaflet ile kurulur (v14-saat-istemci.test.js kalibi): dugmelerin kimde gorundugu, "Benim
// bolgem"in hedefi, sunum kisayolu, taraf menusu ve ayrinti satiri. Gercek tiklama ve olculer tarayicida
// (docs/denetim/paket2-2026-11-15/uygulama-c.md).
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
let reduceMotion = false;
globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q) ? reduceMotion : false, addEventListener() {}, removeEventListener() {} });

// ---------------------------------------------------------------- kucuk sahte DOM
class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.data = String(text); this.parentNode = null; }
  get textContent() { return this.data; }
}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.id = '';
    this.value = '';
    const cls = new Set();
    this.classList = {
      add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)),
      contains: (c) => cls.has(c) || String(this.className || '').split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
    this.className = '';
  }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  set innerHTML(v) { this.childNodes = []; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); } }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  focus() { globalThis.document.activeElement = this; }
  click() { for (const fn of this.listeners.click || []) fn({ currentTarget: this, target: this, stopPropagation() {}, preventDefault() {} }); }
  all() { const out = []; const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } }; walk(this); return out; }
  querySelectorAll() { return []; }
  querySelector() { return null; }
}
globalThis.Node = FakeNode;
const body = new FakeEl('body');
const docListeners = {};
globalThis.document = {
  documentElement: new FakeEl('html'),
  body,
  activeElement: body,
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => body.all().find((n) => n.id === id) || null,
  querySelector: (sel) => (sel === '.modal-backdrop' ? body.all().find((n) => n.classList.contains('modal-backdrop')) || null : null),
  addEventListener: (ev, fn) => { (docListeners[ev] ||= []).push(fn); },
  removeEventListener: (ev, fn) => { docListeners[ev] = (docListeners[ev] || []).filter((x) => x !== fn); },
};
const toastRoot = new FakeEl('div'); toastRoot.id = 'toast-root';
body.append(toastRoot);
const keydown = (key, extra = {}) => {
  const e = { key, repeat: false, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, target: body, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra };
  for (const fn of docListeners.keydown || []) fn(e);
  return e;
};

// ---------------------------------------------------------------- sahte Leaflet ve harita
const corner = new FakeEl('div'); // .leaflet-bottom.leaflet-right
body.append(corner);
globalThis.L = {
  DomEvent: { disableClickPropagation() {}, disableScrollPropagation() {} },
  Control: { extend(proto) { return class { constructor() { this.options = proto.options; } addTo(map) { corner.append(proto.onAdd(map)); map.controls.push(this.options.position); return this; } }; } },
};
const calls = [];
const map = {
  controls: [],
  c: { lat: 34.1234567, lng: 35.7654321 }, z: 7.5,
  getCenter() { return this.c; }, getZoom() { return this.z; },
  flyTo(ll, z, o) { calls.push(['fly', ll, z, o]); }, setView(ll, z, o) { calls.push(['set', ll, z, o]); },
};

const { store } = await import('../../public/js/store.js');
const hv = await import('../../public/js/homeview.js');

const HV = { lat: 33.8938, lng: 35.5018, zoom: 9 };
const admin = { id: 'p_admin1', role: 'admin', username: 'masa', displayName: 'Kriz Masası', groupIds: [] };
const lubnan = { id: 'p_lubnan', role: 'delegate', username: 'lubnan', displayName: 'Lübnan', groupIds: [], homeView: HV };
const israil = { id: 'p_israil', role: 'delegate', username: 'israil', displayName: 'İsrail', groupIds: [] };
const VIEWS = [
  { id: 'v_aaaaaaaaaaaa', name: 'Beyrut', lat: 33.9, lng: 35.5, zoom: 10 },
  { id: 'v_bbbbbbbbbbbb', name: 'Sayda', lat: 33.56, lng: 35.37, zoom: 11.5 },
];
function stateAs(me, { views = VIEWS, profiles = [admin, lubnan, israil] } = {}) {
  store.presenting = false;
  store.viewAsId = null;
  store.setState({
    session: { id: 's_test01', name: 'Komite', settings: {}, ...(me.role === 'admin' ? { views } : {}) },
    me, profiles: me.role === 'admin' ? profiles : [me], layers: [], items: [], groups: [], bulletins: [], log: [], online: [],
  });
}
const homeBtn = () => document.getElementById('zm-home-btn');
const viewsBtn = () => document.getElementById('zm-views-btn');
const ctl = () => corner.children[0];

test('denetim: sag altta, yazdirmada gizli; delegede yalniz "Benim bolgem" (acilis varsa), Kriz Masasinda kayitli gorunumler', () => {
  stateAs(lubnan);
  hv.initHomeView({ map });
  assert.deepEqual(map.controls, ['bottomright']);
  assert.ok(ctl().classList.contains('zm-views-ctl') && ctl().classList.contains('zm-noprint') && ctl().classList.contains('leaflet-bar'));
  assert.equal(homeBtn().tagName, 'BUTTON');
  assert.equal(homeBtn().getAttribute('aria-label'), 'Benim bölgem');
  assert.equal(viewsBtn().getAttribute('aria-label'), 'Kayıtlı görünümler');
  assert.equal(viewsBtn().getAttribute('aria-haspopup'), 'menu');
  assert.equal(homeBtn().hidden, false);
  assert.equal(viewsBtn().hidden, true, 'delege kayitli gorunum menusu gormez');
  assert.equal(ctl().hidden, false);
  // acilisi olmayan delege: denetim tumden gizli
  stateAs(israil);
  assert.equal(homeBtn().hidden, true);
  assert.equal(ctl().hidden, true);
  // Kriz Masasi: menu var, "Benim bolgem" yok
  stateAs(admin);
  assert.equal(homeBtn().hidden, true);
  assert.equal(viewsBtn().hidden, false);
  // Kriz Masasi Lubnan gozuyle bakar: "Benim bolgem" bakilan tarafin acilisi
  store.setViewAs(lubnan.id);
  assert.equal(homeBtn().hidden, false);
  store.setViewAs(israil.id);
  assert.equal(homeBtn().hidden, true);
  store.setViewAs(null);
  // sunumda denetim gizli
  store.setPresenting(true);
  assert.equal(viewsBtn().hidden, true);
  assert.equal(ctl().hidden, true);
  store.setPresenting(false);
  assert.equal(viewsBtn().hidden, false);
});

test('"Benim bolgem": acilis gorunumune ucar, map:reveal yayar; hareket azaltmada ucus yok', () => {
  stateAs(lubnan);
  let reveals = 0;
  const off = store.on('map:reveal', () => { reveals++; });
  calls.length = 0;
  homeBtn().click();
  assert.deepEqual(calls.pop(), ['fly', [HV.lat, HV.lng], HV.zoom, { duration: 0.8 }]);
  assert.equal(reveals, 1);
  reduceMotion = true;
  homeBtn().click();
  assert.deepEqual(calls.pop(), ['set', [HV.lat, HV.lng], HV.zoom, { animate: false }]);
  reduceMotion = false;
  off();
});

test('sunum: 1-9 ilk dokuz kayitli gorunume gider; pencere acikken, tekrarda, metin kutusunda ve sunum disinda gitmez', () => {
  stateAs(admin);
  calls.length = 0;
  keydown('1');
  assert.equal(calls.length, 0, 'sunum disinda calismaz');
  store.setPresenting(true);
  let e = keydown('2');
  assert.deepEqual(calls.pop(), ['fly', [33.56, 35.37], 11.5, { duration: 0.8 }]);
  assert.equal(e.defaultPrevented, true);
  keydown('3');
  assert.equal(calls.length, 0, 'olmayan gorunum sessiz');
  keydown('1', { repeat: true });
  keydown('1', { ctrlKey: true });
  const input = new FakeEl('input');
  keydown('1', { target: input });
  assert.equal(calls.length, 0);
  body.classList.add('modal-open');
  keydown('1');
  assert.equal(calls.length, 0, 'pencere acikken calismaz');
  body.classList.remove('modal-open');
  e = keydown('1');
  assert.deepEqual(calls.pop(), ['fly', [33.9, 35.5], 10, { duration: 0.8 }]);
  store.setPresenting(false);
});

test('taraf menusu ve ayrinti: Kriz Masasi profiline yok; acilissiz tarafta yalniz "acilis yap"; iki dilli metinler', () => {
  stateAs(admin);
  assert.deepEqual(hv.homeViewMenuItems(admin), []);
  assert.equal(hv.homeViewDetailRow(admin), null);
  const none = hv.homeViewMenuItems(israil).filter(Boolean);
  assert.deepEqual(none.map((x) => x.label || x.section), ['Açılış görünümü', 'Bu görünümü açılış yap']);
  const some = hv.homeViewMenuItems(lubnan).filter(Boolean);
  assert.deepEqual(some.map((x) => x.label || x.section), ['Açılış görünümü', 'Bu görünümü açılış yap', 'Açılış görünümüne git', 'Açılış görünümünü kaldır']);
  // baglanti yokken yazan satirlar pasif, "git" acik
  store.connected = false;
  const off = hv.homeViewMenuItems(lubnan).filter(Boolean);
  assert.equal(off[1].disabled, true);
  assert.equal(off[2].disabled, undefined);
  assert.equal(off[3].disabled, true);
  store.connected = true;
  // "git" bakilan tarafin acilisina ucar
  calls.length = 0;
  some[2].onClick();
  assert.deepEqual(calls.pop(), ['fly', [HV.lat, HV.lng], HV.zoom, { duration: 0.8 }]);
  const row = hv.homeViewDetailRow({ ...lubnan, homeView: { ...HV, zoom: 7.5 } });
  assert.match(row.textContent, /Açılış görünümü/);
  assert.match(row.textContent, /Atandı \(yakınlık 7,5\)/);
  assert.match(row.textContent, /gizli bir öğeyi ele vermeyen/);
  assert.match(hv.homeViewDetailRow(israil).textContent, /Yok, oturumun açılışı kullanılır/);
  // delegenin kendi oturumunda menu satiri yok
  stateAs(lubnan);
  assert.deepEqual(hv.homeViewMenuItems(israil), []);
});

test('oturum surerken acilis degisirse harita kaymaz, bir kez bildirim cikar; kaldirilinca bildirim yok', () => {
  stateAs({ ...israil });
  calls.length = 0;
  const before = toastRoot.children.length;
  stateAs({ ...israil, homeView: HV });
  assert.equal(calls.length, 0, 'harita kaymadi');
  assert.equal(toastRoot.children.length, before + 1);
  assert.match(toastRoot.children.at(-1).textContent, /Benim bölgem/);
  stateAs({ ...israil, homeView: HV });
  assert.equal(toastRoot.children.length, before + 1, 'ayni acilis: yeni bildirim yok');
  stateAs({ ...israil });
  assert.equal(toastRoot.children.length, before + 1, 'kaldirilinca bildirim yok');
  assert.equal(homeBtn().hidden, true);
});

test('kaynak sozlesmeleri: map.js ilk gorunum, profiles.js kancalari, gunluk etiketleri, iki dilli metinler, CSS kurallari', () => {
  const map = read('public/js/map.js');
  assert.match(map, /chooseInitialView\(\{/);
  assert.match(map, /viewKey = viewStorageKey\(sessionId, me && me\.id\);/);
  assert.match(map, /legacy: adminMe \? lsGet\(legacyViewKey\(sessionId\), null\) : null/, 'eski anahtar yalniz Kriz Masasinda');
  assert.equal(/lsSet\(legacyViewKey/.test(map), false, 'eski anahtar yazilmaz');
  assert.match(map, /savedViewRecord\(viewFromMap\(mapRef\), appliedHomeSig\)/);
  const prof = read('public/js/panels/profiles.js');
  assert.match(prof, /\.\.\.homeViewMenuItems\(p\),/);
  assert.match(prof, /homeViewDetailRow\(p\)\);/);
  const log = read('public/js/panels/log.js');
  for (const k of ['profile:homeView', 'view:save', 'view:update', 'view:delete']) assert.match(log, new RegExp(`'${k}': \\['[^']+', '[^']+'\\]`), k);
  // her t( cagrisi iki metin alir; em dash yok
  const src = read('public/js/homeview.js');
  const single = src.match(/\bt\((['`])[^'`]*\1\s*\)/g) || [];
  assert.deepEqual(single, [], 'tek dilli t() yok');
  assert.equal(/—/.test(src), false, 'em dash yok');
  assert.match(src, /presentViewIndex\(e, \{/);
  assert.match(src, /document\.body\.classList\.contains\('modal-open'\)/);
  const css = read('public/css/views.css');
  assert.match(css, /@media \(max-width: 720px\) and \(max-height: 500px\) and \(pointer: coarse\) \{\s*#map-wrap \.leaflet-control-zoom \{ display: none; \}/);
  assert.match(css, /body\.presenting \.zm-views-ctl \{ display: none !important; \}/);
  for (const f of ['public/css/base.css', 'public/css/map.css']) assert.equal(/max-height: 500px\) and \(pointer: coarse\)[^}]*leaflet-control-zoom/.test(read(f)), false, `${f} K-12 kurali yok`);
});

// ================================================================ inceleme duzeltmeleri (v15-duzeltme.md)

test('inceleme R4-3 M31: Kriz Masasi profilinde homeView kalmis olsa da "Benim bolgem" cikmaz', () => {
  stateAs({ ...admin, homeView: HV });
  assert.equal(homeBtn().hidden, true);
  assert.equal(viewsBtn().hidden, false);
});

test('inceleme R4-3 M48: "Benim bolgem" delegenin kaydina acilis imzasini yazar (yenileyince yeniden atlanmaz); taraf gozu yazmaz', async () => {
  const M = await import('../../public/js/map.js');
  const { viewSig } = await import('../../shared/views.js');
  M.markHomeApplied('');
  stateAs(lubnan);
  homeBtn().click();
  assert.equal(M.appliedHomeSignature(), viewSig(HV));
  M.markHomeApplied('');
  stateAs(admin);
  store.setViewAs(lubnan.id);
  homeBtn().click();
  assert.equal(M.appliedHomeSignature(), '', 'Kriz Masasinin taraf gozu kayda dokunmaz');
  store.setViewAs(null);
});

test('inceleme R4-3 M45: initMap ilk gorunum argumanlari: isAdmin ve eski anahtar yalniz Kriz Masasinda, acilis yalniz delegede', async () => {
  const M = await import('../../public/js/map.js');
  const reads = [];
  const store0 = {
    'nomos.view.s_test01': { c: [1, 2], z: 5 },
    'nomos.view.s_test01.p_admin1': null,
  };
  const read = (k, d) => { reads.push(k); return k in store0 ? store0[k] : d; };
  const a = M.initialViewArgs({ sessionId: 's_test01', me: admin, settings: { zoom: 6 }, narrow: true, read });
  assert.equal(a.isAdmin, true);
  assert.deepEqual(a.legacy, { c: [1, 2], z: 5 }, 'Kriz Masasi eski anahtari yedek okur');
  assert.equal(a.narrow, true);
  assert.deepEqual(a.settings, { zoom: 6 });
  assert.ok(reads.includes('nomos.view.s_test01.p_admin1'));
  reads.length = 0;
  const d = M.initialViewArgs({ sessionId: 's_test01', me: lubnan, settings: {}, narrow: false, read });
  assert.equal(d.isAdmin, false);
  assert.equal(d.legacy, null);
  assert.deepEqual(d.homeView, HV);
  assert.equal(reads.includes('nomos.view.s_test01'), false, 'delege eski anahtari hic okumaz');
  // chooseInitialView ile: Kriz Masasi eski anahtardan, delege acilisindan acilir
  const { chooseInitialView } = await import('../../shared/views.js');
  assert.equal(chooseInitialView(a).source, 'legacy');
  assert.equal(chooseInitialView(d).source, 'home');
});

test('inceleme R3-10: kayitli gorunum menusu maddesinde tam ad title; kisayol rakami addan gorunmez ayiracla ayrilir', () => {
  const src = read('public/js/homeview.js');
  assert.match(src, /items\.push\(\{ label: v\.name, title: v\.name, icon: 'bookmark'/);
  const map = read('public/js/map.js');
  assert.match(map, /if \(it\.hint\) b\.append\(el\('span\.menu-hint', \{\}, el\('span\.sr-only', \{\}, ', '\), it\.hint\)\);/);
  assert.match(map, /title: it\.title \|\| undefined/);
});
