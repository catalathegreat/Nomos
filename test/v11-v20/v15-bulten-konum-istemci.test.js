// SPEC-v15 bolum 6 (kol D): bulten konumu, istemci. Kurgusal Model BM kriz haritasi ve masa oyunu; zararsiz arayuz
// kodu. Burada sinananlar: bulletin-place.js saf yardimcilari (anchorInView, fmtPlace, placeAt, hiddenParties,
// placeWarnings, shiftedCenter) ve showAnchor (sahte harita ve Leaflet ile: map:reveal, goToView, halka, hareket
// azaltma); updates-place.js cizimleri; Gelismeler paneli (sahte DOM): "Bultene ilistir" olayi taslaga yazar,
// iskeletin compose kurali konumu silmez, yayin istegine yalniz dolu alan girer, duzenlemede bag korunur, kart dugmesi
// yalniz gidilecek yer varsa cikar, Kriz Masasinda sarkan bag notu; sunum karti yongasi; kaynak sozlesmeleri.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const PUBLIC = Object.freeze({ id: '\u0000public-viewer', role: 'observer', groupIds: [] });

// ---------------------------------------------------------------- sahte DOM (test/v14-bulten-sabit.test.js kalibi)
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
    this.checked = false;
    this.className = '';
    this.value = '';
    this.focused = 0;
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c),
      contains: (c) => cls.has(c) || this.className.split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
  }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  set innerHTML(v) { this.childNodes = []; this.html = v; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener() {}
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); n.parentNode = this; this.childNodes.push(n); } }
  prepend(...nodes) { for (const n of nodes) { n.parentNode = this; this.childNodes.unshift(n); } }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  closest() { return null; }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  focus() { this.focused++; globalThis.document.activeElement = this; }
  blur() {}
  scrollIntoView() {}
  querySelectorAll(sel) {
    const out = [];
    const want = sel.split(',').map((x) => x.trim());
    const match = (n) => want.some((w) => (w === '[data-zm-write]' ? !!n.dataset.zmWrite : w.startsWith('.') ? n.className.split(' ').includes(w.slice(1)) : n.tagName === w.toUpperCase()));
    const walk = (n) => { for (const c of n.children) { if (match(c)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  all() {
    const out = [];
    const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } };
    walk(this);
    return out;
  }
}
function memStore() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
const local = memStore();
local.setItem('nomos.lang', 'tr');
globalThis.localStorage = local;
globalThis.sessionStorage = memStore();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.Node = FakeNode;
let reduceMotion = false;
let narrowScreen = false;
globalThis.matchMedia = (q) => ({ matches: /reduce/.test(q) ? reduceMotion : /max-width/.test(q) ? narrowScreen : false, addEventListener() {}, removeEventListener() {} });
const roots = new Map();
globalThis.document = {
  documentElement: new FakeEl('html'),
  body: new FakeEl('body'),
  activeElement: null,
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => roots.get(id) || null,
  querySelector: () => null,
  addEventListener: () => {},
  removeEventListener: () => {},
};

const BP = await import('../../public/js/bulletin-place.js');
const UP = await import('../../public/js/panels/updates-place.js');
const { store } = await import('../../public/js/store.js');

// ---------------------------------------------------------------- sahte harita
function fakeMap({ zoom = 5, center = { lat: 30, lng: 30 } } = {}) {
  const calls = [];
  const handlers = {};
  const container = new FakeEl('div');
  const map = {
    calls, container,
    getCenter: () => center,
    getZoom: () => zoom,
    flyTo: (ll, z, o) => calls.push(['flyTo', ll, z, o]),
    setView: (ll, z, o) => calls.push(['setView', ll, z, o]),
    once: (ev, fn) => { handlers[ev] = fn; },
    fire: (ev) => { const fn = handlers[ev]; delete handlers[ev]; if (fn) fn(); },
    project: ([lat, lng]) => ({ x: lng * 10, y: -lat * 10 }),
    unproject: ({ x, y }) => ({ lat: -y / 10, lng: x / 10 }),
    getContainer: () => container,
  };
  return map;
}
function fakeLeaflet() {
  const made = [];
  return {
    made,
    divIcon: (o) => ({ options: o }),
    marker: (ll, o) => {
      const node = new FakeEl('div');
      const m = { ll, o, node, removed: false, added: null, addTo(map) { m.added = map; return m; }, getElement: () => node, remove() { m.removed = true; } };
      made.push(m);
      return m;
    },
  };
}

// ---------------------------------------------------------------- oturum
function pureSession() {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Konum', admin });
  const d1 = makeProfile({ username: 'dela', role: 'delegate', passHash: FAKE_HASH });
  const d2 = makeProfile({ username: 'delb', role: 'delegate', passHash: FAKE_HASH });
  s.profiles.push(d1, d2);
  const open = applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const mk = (title, visibility) => applyOp(s, admin, {
    kind: 'item:create', item: { type: 'marker', layerId: open.id, title, geometry: { type: 'Point', coordinates: [36, 33] }, ...(visibility ? { visibility } : {}) },
  }).data.item;
  return { s, admin, d1, d2, open, mk };
}

// ================================================================ saf yardimcilar

test('anchorInView: koordinat her zaman; oge yalniz gorunumde varsa; bagsiz null', () => {
  const view = { itemsById: new Map([['it_abcdef12', { id: 'it_abcdef12' }]]) };
  assert.deepEqual(BP.anchorInView({ place: { lat: 33, lng: 36, zoom: 7.5 } }, view), { kind: 'place', place: { lat: 33, lng: 36, zoom: 7.5 } });
  assert.deepEqual(BP.anchorInView({ itemId: 'it_abcdef12' }, view), { kind: 'item', item: { id: 'it_abcdef12' } });
  assert.equal(BP.anchorInView({ itemId: 'it_yokyok123' }, view), null);
  assert.equal(BP.anchorInView({ text: 'x' }, view), null);
  assert.equal(BP.anchorInView(null, view), null);
});

test('fmtPlace ve placeAt: kesirli yakinlik (7.5) ve aralik disi yakinlik gecerli konuma doner (K-4)', () => {
  assert.equal(BP.fmtPlace({ lat: 33.5, lng: 36.25 }), '33.5000, 36.2500');
  assert.equal(BP.fmtPlace(null), '');
  assert.deepEqual(BP.placeAt({ lat: 33.512471, lng: 36.276521 }, fakeMap({ zoom: 7.5 })), { lat: 33.5125, lng: 36.2765, zoom: 7.5 });
  assert.deepEqual(BP.placeAt({ lat: 89, lng: 190 }, fakeMap({ zoom: 20.5 })), { lat: 85, lng: -170, zoom: 20 });
  assert.deepEqual(BP.placeAt({ lat: 1, lng: 2 }, fakeMap({ zoom: 0.5 })).zoom, 2);
  assert.deepEqual(BP.placeAt({ lat: 1, lng: 2 }, null), { lat: 1, lng: 2 }, 'harita yoksa yakinliksiz');
  assert.equal(BP.placeAt({ lat: NaN, lng: 2 }, fakeMap()), null);
  assert.deepEqual(BP.placeFromMap(fakeMap({ zoom: 7.3, center: { lat: 10, lng: 20 } })), { lat: 10, lng: 20, zoom: 7.5 });
});

test('hiddenParties ve placeWarnings: herkese acik bulten + gizli oge; secili taraflar; K-18 harita merkezi cumlesi', async () => {
  const { s, d1, d2, mk, open } = pureSession();
  const secret = mk('GIZLI', { mode: 'admin' });
  const shown = mk('ACIK');
  const onlyD1 = mk('A_ICIN', { mode: 'custom', allowedProfiles: [d1.id] });
  const profiles = s.profiles;
  const pub = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
  assert.deepEqual(BP.hiddenParties(pub, secret, open, profiles, PUBLIC), { readers: 2, hidden: 2, isPublic: true, seenByPublic: false });
  assert.deepEqual(BP.hiddenParties(pub, shown, open, profiles, PUBLIC), { readers: 2, hidden: 0, isPublic: true, seenByPublic: true });
  assert.equal(BP.hiddenParties({ mode: 'custom', allowedProfiles: [d1.id], allowedGroups: [] }, onlyD1, open, profiles, PUBLIC).hidden, 0);
  assert.equal(BP.hiddenParties({ mode: 'admin' }, secret, open, profiles, PUBLIC).readers, 0);
  const w = BP.placeWarnings({ vis: pub, itemId: secret.id, item: secret, layer: open, profiles, publicViewer: PUBLIC });
  assert.deepEqual(w, ['Bu bülteni gören 2 taraf bağlı öğeyi göremiyor; onlarda Haritada göster çıkmaz.', 'Sunum ekranında da çıkmaz.']);
  assert.deepEqual(BP.placeWarnings({ vis: pub, itemId: shown.id, item: shown, layer: open, profiles, publicViewer: PUBLIC }), []);
  assert.deepEqual(BP.placeWarnings({ vis: { mode: 'admin' }, itemId: secret.id, item: secret, layer: open, profiles, publicViewer: PUBLIC }), [], 'yalniz Kriz Masasi: uyari yok');
  assert.deepEqual(BP.placeWarnings({ vis: pub, itemId: 'it_silindi1', item: null, profiles }), ['Bağlı öğe artık yok; kimsede Haritada göster çıkmaz.']);
  // K-18: harita merkezi secili gizli ogenin ustunde
  const centre = BP.placeWarnings({ vis: pub, place: { lat: 1, lng: 2 }, centreItem: secret, centreLayer: open, profiles, publicViewer: PUBLIC });
  assert.deepEqual(centre, ['Harita merkezi seçili gizli öğenin üstünde; bu konum bülteni gören herkese gider.']);
  assert.deepEqual(BP.placeWarnings({ vis: pub, place: { lat: 1, lng: 2 }, centreItem: shown, centreLayer: open, profiles, publicViewer: PUBLIC }), []);
  assert.deepEqual(BP.placeWarnings({ vis: pub, place: { lat: 1, lng: 2 }, centreItem: null, profiles, publicViewer: PUBLIC }), []);
  // Ingilizce
  const { setLang } = await import('../../shared/i18n.js');
  setLang('en', { reload: false });
  try {
    const en = BP.placeWarnings({ vis: pub, place: { lat: 1, lng: 2 }, centreItem: secret, centreLayer: open, profiles, publicViewer: PUBLIC });
    assert.deepEqual(en, ['The map centre is on the selected hidden item; this location goes to everyone who sees the bulletin.']);
  } finally { setLang('tr', { reload: false }); }
});

test('shiftedCenter: yuzen panel dolgusu kadar kaydirir; dolgu yoksa nokta kendisi', () => {
  const map = fakeMap();
  assert.deepEqual(BP.shiftedCenter(map, { lat: 10, lng: 20 }, 8, null), { lat: 10, lng: 20 });
  assert.deepEqual(BP.shiftedCenter(map, { lat: 10, lng: 20 }, 8, { left: 0, right: 0, top: 0, bottom: 0 }), { lat: 10, lng: 20 });
  // sag panel 300 px: merkez 150 px saga (nokta gorunen alanin ortasina gelir)
  assert.deepEqual(BP.shiftedCenter(map, { lat: 10, lng: 20 }, 8, { left: 0, right: 300, top: 0, bottom: 0 }), { lat: 10, lng: 35 });
});

test('showAnchor koordinat: once map:reveal, en az 8 yakinlik, varista notr halka (kagitta yok, aria-hidden); tek halka', async () => {
  const map = fakeMap({ zoom: 5 });
  const L = fakeLeaflet();
  const events = [];
  const toasts = [];
  const ok = BP.showAnchor({ place: { lat: 33.5, lng: 36.3 } }, { view: { itemsById: new Map() }, map, emit: (e) => events.push(e), toast: (m) => toasts.push(m), Leaflet: L });
  assert.equal(ok, true);
  assert.deepEqual(events, ['map:reveal']);
  assert.deepEqual(map.calls[0].slice(0, 3), ['flyTo', [33.5, 36.3], 8]);
  assert.equal(L.made.length, 0, 'halka varistan once yok');
  map.fire('moveend');
  assert.equal(L.made.length, 1);
  assert.deepEqual(L.made[0].ll, [33.5, 36.3]);
  assert.match(L.made[0].o.icon.options.className, /\bzm-place-ring\b/);
  assert.match(L.made[0].o.icon.options.className, /\bzm-noprint\b/);
  assert.equal(L.made[0].o.interactive, false);
  assert.equal(L.made[0].o.keyboard, false);
  assert.equal(L.made[0].node.getAttribute('aria-hidden'), 'true');
  assert.deepEqual(toasts, ['Harita bültenin yerine gitti']);
  // yazilmis yakinlik korunur; ikinci gidiste onceki halka kalkar
  map.calls.length = 0;
  BP.showAnchor({ place: { lat: 1, lng: 2, zoom: 12.5 } }, { view: {}, map, Leaflet: L });
  assert.deepEqual(map.calls[0].slice(0, 3), ['flyTo', [1, 2], 12.5]);
  map.fire('moveend');
  assert.equal(L.made[0].removed, true);
  assert.equal(L.made.length, 2);
  // yakin harita (zoom 11) uzaklasmaz
  const near = fakeMap({ zoom: 11 });
  BP.showAnchor({ place: { lat: 1, lng: 2 } }, { view: {}, map: near, Leaflet: L });
  assert.equal(near.calls[0][2], 11);
});

test('showAnchor hareket azaltma: ucus yok (setView); dar ekranda odak harita kabina', () => {
  reduceMotion = true;
  try {
    const map = fakeMap();
    BP.showAnchor({ place: { lat: 1, lng: 2 } }, { view: {}, map, narrow: true, Leaflet: fakeLeaflet() });
    assert.equal(map.calls[0][0], 'setView');
    assert.equal(map.calls[0][3].animate, false);
    assert.equal(map.container.focused, 1, 'odak harita kabinda');
  } finally { reduceMotion = false; }
  const wide = fakeMap();
  BP.showAnchor({ place: { lat: 1, lng: 2 } }, { view: {}, map: wide, narrow: false, Leaflet: fakeLeaflet() });
  assert.equal(wide.container.focused, 0, 'genis ekranda odak dugmede kalir');
  const css = read('public/css/bulletin-place.css');
  const rm = css.indexOf('@media (prefers-reduced-motion: reduce)');
  assert.ok(rm > 0 && css.indexOf('animation: none', rm) > rm, 'hareket azaltmada halka duragan');
  assert.match(css, /@media print \{[^}]*\.zm-place-ring/);
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(css), false, 'sabit renk yok, yalniz tema tokenlari');
});

test('showAnchor oge: render.focusItem ve varista nabiz; gorunumde olmayan ogede hicbir sey yapmaz', async () => {
  const map = fakeMap();
  const calls = [];
  const render = { focusItem: (id) => calls.push(['focus', id]), pulseItem: (id) => calls.push(['pulse', id]) };
  const events = [];
  const view = { itemsById: new Map([['it_abcdef12', { id: 'it_abcdef12' }]]) };
  assert.equal(BP.showAnchor({ itemId: 'it_abcdef12' }, { view, map, render, emit: (e) => events.push(e) }), true);
  assert.deepEqual(events, ['map:reveal']);
  assert.deepEqual(calls, [['focus', 'it_abcdef12']]);
  map.fire('moveend');
  await wait(90);
  assert.deepEqual(calls.at(-1), ['pulse', 'it_abcdef12']);
  const none = [];
  assert.equal(BP.showAnchor({ itemId: 'it_yokyok123' }, { view, map, render, emit: (e) => none.push(e) }), false);
  assert.deepEqual(none, [], 'gidilecek yer yoksa map:reveal de yok');
});

// ================================================================ updates-place.js

test('placeButton / staleNote / renderPlaceRow: iki dilli metinler, aria-label dolu; bag yokken kart dugmesi yok', () => {
  const view = { itemsById: new Map([['it_abcdef12', { id: 'it_abcdef12' }]]) };
  assert.equal(UP.placeButton({ id: 'bn_x', text: 'x' }, view, () => {}), null);
  assert.equal(UP.placeButton({ id: 'bn_x', itemId: 'it_yokyok123' }, view, () => {}), null);
  let shown = null;
  const btn = UP.placeButton({ id: 'bn_x', place: { lat: 1, lng: 2 } }, view, (b) => { shown = b.id; });
  assert.equal(btn.textContent.trim(), 'Haritada göster');
  assert.equal(btn.getAttribute('aria-label'), 'Bülteni haritada göster');
  assert.ok(btn.className.includes('upd-place-btn'));
  btn.listeners.click[0]();
  assert.equal(shown, 'bn_x');
  assert.equal(UP.staleNote({ itemId: 'it_abcdef12' }, { items: [{ id: 'it_abcdef12' }] }), null);
  assert.equal(UP.staleNote({ itemId: 'it_abcdef12' }, { items: [] }).textContent, 'Bağlı öğe artık yok');
  assert.equal(UP.staleNote({ place: { lat: 1, lng: 2 } }, { items: [] }), null);
  const host = new FakeEl('div');
  UP.renderPlaceRow(host, { place: null, itemId: null, canLink: false, warnings: [] });
  const btns = host.all().filter((n) => n.tagName === 'BUTTON');
  assert.deepEqual(btns.map((b) => b.textContent.trim()), ['Harita merkezini kullan', 'Seçili öğeyi bağla']);
  assert.equal(btns[1].disabled, true);
  assert.equal(btns[1].getAttribute('title'), 'Önce haritada bir öğe seçin');
  UP.renderPlaceRow(host, { place: { lat: 33.5, lng: 36.25, zoom: 7.5 }, canShow: true, warnings: ['Bir uyarı.'] });
  assert.ok(host.textContent.includes('Konum: 33.5000, 36.2500'));
  const remove = host.all().find((n) => n.className.includes('upd-place-remove'));
  assert.equal(remove.getAttribute('aria-label'), 'Konumu kaldır');
  const warn = host.all().find((n) => n.className.includes('upd-place-warn'));
  assert.equal(warn.getAttribute('role'), 'status');
  assert.equal(warn.textContent, 'Uyarı: Bir uyarı.');
  // kaldir dugmesi yonga ile ayni grupta: dar panelde tek basina alt satira dusmez (R3-8; dogrulama Y-3 F23)
  const group = host.all().find((n) => n.className.includes('upd-place-chipgroup'));
  assert.ok(group, 'yonga grubu');
  assert.equal(remove.parentNode, group);
  assert.ok(group.all().some((n) => n.className.includes('upd-place-chip-text')));
  assert.equal(host.all().find((n) => n.className.includes('upd-place-show')).parentNode, group.parentNode, '"Haritada goster" grubun disinda, ayni satirda');
  // uyari satiri (canli bolge) yeniden cizimde ayni dugum kalir; yalniz metni degisir (R3-9; dogrulama Y-3 F22)
  UP.renderPlaceRow(host, { place: { lat: 33.5, lng: 36.25, zoom: 7.5 }, canShow: true, warnings: ['Bir uyarı.'] });
  assert.equal(host.all().find((n) => n.className.includes('upd-place-warn')), warn, 'ayni uyari dugumu');
  assert.equal(host.all().filter((n) => n.className.includes('upd-place-warn')).length, 1);
  UP.renderPlaceRow(host, { place: null, itemId: null, canLink: true, warnings: [] });
  assert.equal(host.all().find((n) => n.className.includes('upd-place-warn')), warn, 'konum kalkinca da dugum yerinde');
  assert.equal(warn.hidden, true);
  assert.equal(warn.textContent, '');
});

test('kaynak: yeni dosyalarda her t( iki argumanli; em dash yok; contextmenu satiri yalniz Kriz Masasi dalinda', () => {
  for (const f of ['public/js/bulletin-place.js', 'public/js/panels/updates-place.js']) {
    const src = read(f);
    assert.equal(src.includes('—'), false, `${f}: em dash`);
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) assert.equal(m[2], ',', `${f}: tek dilli t('${m[1]}')`);
  }
  const cm = read('public/js/contextmenu.js');
  const rows = [...cm.matchAll(/Bültene iliştir', 'Attach to a bulletin'/g)];
  assert.equal(rows.length, 2);
  // SPEC-v28 3: satirlar "Diger ›" alt menusunde; ikisi de Kriz Masasi olmayan dal donduktan sonra kurulur
  for (const [fn, gate] of [['mapRows', 'if (!isFullAdmin()) return plainMapRows(latlng, code);'], ['itemRows', 'if (!admin) {']]) {
    const start = cm.indexOf(`export function ${fn}(`);
    const body = cm.slice(start, cm.indexOf('\n}\n', start));
    const at = body.indexOf("Bültene iliştir', 'Attach to a bulletin'");
    assert.ok(at > 0 && body.indexOf(gate) > 0 && body.indexOf(gate) < at, `${fn}: satir Kriz Masasi dalinda`);
    if (fn === 'itemRows') assert.match(body.slice(body.indexOf(gate), at), /return rows;/);
  }
  assert.match(cm, /placeAt\(latlng, map\)/, 'sag tik ham getZoom gondermez');
  assert.equal(/getZoom\(\)\s*\}\s*\}\)/.test(cm), false);
});

// ================================================================ sunum karti

test('sunum karti: yalniz "Konum" yongasi; bagsiz bultende yok; dugme yok', async () => {
  const P = await import('../../public/js/present.js');
  assert.equal(P.placeChip({ id: 'bn_x', text: 'x' }), null);
  const chip = P.placeChip({ id: 'bn_x', place: { lat: 1, lng: 2 } });
  assert.equal(chip.textContent, 'Konum');
  assert.ok(chip.className.includes('present-card-place'));
  assert.equal(chip.all().some((n) => n.tagName === 'BUTTON'), false);
  assert.ok(P.placeChip({ id: 'bn_x', itemId: 'it_abcdef12' }));
  // sunum suzgeci gizli ogeye bagda itemId'yi dusurur, yonga cikmaz
  const { s, admin, mk } = pureSession();
  const secret = mk('GIZLI', { mode: 'admin' });
  applyOp(s, admin, { kind: 'bulletin:add', text: 'x', visibility: { mode: 'public' }, itemId: secret.id });
  const pub = filterStateFor(buildFullState(s), PUBLIC).bulletins[0];
  assert.equal(P.placeChip(pub), null);
});

// ================================================================ Gelismeler paneli (sahte DOM)

function fakeSocketFactory(onOp) {
  return () => {
    const sock = {
      connected: true, auth: {},
      on() { return sock; },
      emit(ev, payload, ack) { if (ev === 'op') onOp(payload, ack); },
      removeAllListeners() {},
      disconnect() { sock.connected = false; },
    };
    return sock;
  };
}

test('panel: Bultene ilistir taslaga yazar (7.5 yakinlik); compose konumu silmez; yayin istegi place tasir; duzenlemede bag korunur; Konumu kaldir null yollar', async () => {
  const root = new FakeEl('div');
  const toasts = new FakeEl('div');
  roots.set('panel-updates', root);
  roots.set('toast-root', toasts);
  roots.set('left-tab-updates-badge', new FakeEl('span'));
  roots.set('left-tab-updates', new FakeEl('button'));
  const { s, admin, d1, mk } = pureSession();
  const secret = mk('GIZLI_OGE', { mode: 'admin' });
  const shown = mk('ACIK_OGE');
  let rev = 100;
  const sent = [];
  globalThis.io = fakeSocketFactory((payload, ack) => {
    sent.push(payload);
    let res;
    try { res = applyOp(s, admin, payload); } catch (e) { ack({ ok: false, error: e.message, errorEn: e.messageEn }); return; }
    setTimeout(() => {
      if (!res.readOnly) store.applyPatch({ rev: ++rev, bulletins: { upsert: [res.data.bulletin], remove: [] } });
      setTimeout(() => ack({ ok: true, data: res.data }), 5);
    }, 5);
  });
  const api = await import('../../public/js/api.js');
  const panel = await import('../../public/js/panels/updates.js');
  store.setState({ ...buildFullState(s), me: { ...admin } });
  api.connectSocket('jeton');
  store.setConnected(true);
  panel.initUpdatesPanel();
  store.setState({ ...buildFullState(s), me: { ...admin } });
  await wait(80);
  const tabs = [];
  store.on('openLeftTab', (k) => tabs.push(k));
  const chip = () => root.all().find((n) => n.className.includes('upd-place-chip'));
  const textArea = () => root.all().find((n) => n.tagName === 'TEXTAREA');
  const byCls = (c) => root.all().find((n) => n.className.split(' ').includes(c));
  assert.ok(byCls('upd-place-centre'), 'bag yokken "Harita merkezini kullan"');
  assert.equal(byCls('upd-place-link').disabled, true, 'secili oge yokken pasif');
  store.select({ kind: 'item', id: shown.id });
  await wait(10);
  assert.equal(byCls('upd-place-link').disabled, false, 'secim degisince tazelenir');
  store.select(null);

  // sag tik: kesirli yakinlik da hatasiz
  store.emit('bulletin:attach', { place: { lat: 33.512471, lng: 36.276521, zoom: 7.5 } });
  await wait(60);
  assert.deepEqual(tabs, ['updates']);
  assert.ok(chip() && chip().textContent.includes('Konum: 33.5125, 36.2765'), chip() && chip().textContent);
  assert.equal(byCls('upd-composer').classList.contains('is-collapsed'), false, 'kutu acik');
  // iskeletin compose kurali: konum duruyor, metin geliyor
  store.emit('bulletin:compose', 'Tur 3 özeti');
  await wait(60);
  assert.equal(textArea().value, 'Tur 3 özeti');
  assert.ok(chip() && chip().textContent.includes('Konum: 33.5125, 36.2765'), 'compose konumu silmedi');
  // herkese yayinla
  const vis = root.all().find((n) => n.tagName === 'SELECT');
  vis.value = 'public';
  vis.listeners.change[0]();
  root.all().find((n) => n.className.includes('upd-submit')).listeners.click[0]();
  await wait(80);
  const addOp = sent.find((x) => x.kind === 'bulletin:add');
  assert.deepEqual(addOp.place, { lat: 33.5125, lng: 36.2765, zoom: 7.5 });
  assert.equal('itemId' in addOp, false);
  assert.equal(chip(), undefined, 'yayindan sonra taslak bos');
  const b = s.bulletins[0];
  assert.deepEqual(b.place, { lat: 33.5125, lng: 36.2765, zoom: 7.5 });
  // kart: "Haritada goster"
  const card = () => root.all().find((n) => n.tagName === 'ARTICLE');
  assert.ok(card().all().some((n) => n.className.includes('upd-place-btn')));
  // konumsuz ekleme istegi bugunku gibi (alan yok)
  textArea().value = 'Konumsuz';
  textArea().listeners.input[0]();
  root.all().find((n) => n.className.includes('upd-submit')).listeners.click[0]();
  await wait(80);
  const plainOp = sent.filter((x) => x.kind === 'bulletin:add')[1];
  assert.equal('place' in plainOp || 'itemId' in plainOp, false);

  // duzenle: bag korunur, metin degisir
  const editBtn = card().all().find((n) => n.tagName === 'BUTTON' && n.getAttribute('aria-label') === 'Düzenle');
  const cards = () => root.all().filter((n) => n.tagName === 'ARTICLE');
  const cardOf = (text) => cards().find((n) => n.textContent.includes(text));
  cardOf('Tur 3').all().find((n) => n.tagName === 'BUTTON' && n.getAttribute('aria-label') === 'Düzenle').listeners.click[0]();
  void editBtn;
  await wait(20);
  assert.ok(chip() && chip().textContent.includes('Konum: 33.5125'), 'duzenlemede yonga');
  textArea().value = 'Tur 3 özeti (düzeltildi)';
  textArea().listeners.input[0]();
  root.all().find((n) => n.className.includes('upd-submit')).listeners.click[0]();
  await wait(80);
  const upd = sent.filter((x) => x.kind === 'bulletin:update').at(-1);
  assert.deepEqual(Object.keys(upd).filter((k) => k !== 'kind').sort(), ['id', 'ifStamp', 'text'], 'yalniz degisen alan gider (SPEC-v46 Y7)');
  assert.deepEqual(s.bulletins.find((x) => x.id === b.id).place, { lat: 33.5125, lng: 36.2765, zoom: 7.5 });
  // duzenle, "Konumu kaldir", kaydet: place null gider, alan silinir
  cardOf('düzeltildi').all().find((n) => n.tagName === 'BUTTON' && n.getAttribute('aria-label') === 'Düzenle').listeners.click[0]();
  await wait(20);
  byCls('upd-place-remove').listeners.click[0]();
  await wait(10);
  assert.equal(chip(), undefined);
  assert.equal(globalThis.document.activeElement, byCls('upd-place-centre'), 'odak "Harita merkezini kullan"da');
  root.all().find((n) => n.className.includes('upd-submit')).listeners.click[0]();
  await wait(80);
  assert.equal(sent.filter((x) => x.kind === 'bulletin:update').at(-1).place, null);
  assert.equal('place' in s.bulletins.find((x) => x.id === b.id), false);

  // oge bagi: herkese acik bulten + gizli oge -> uyari, yayin engellenmez
  store.emit('bulletin:attach', { itemId: secret.id });
  await wait(30);
  assert.ok(chip().textContent.includes('Öğe: GIZLI_OGE'));
  const v2 = root.all().find((n) => n.tagName === 'SELECT');
  v2.value = 'public';
  v2.listeners.change[0]();
  await wait(10);
  const warn = byCls('upd-place-warn');
  assert.equal(warn.hidden, false);
  assert.ok(warn.textContent.includes('Bu bülteni gören 2 taraf bağlı öğeyi göremiyor'), warn.textContent);
  assert.ok(warn.textContent.includes('Sunum ekranında da çıkmaz.'));
  textArea().value = 'Gizli üs';
  textArea().listeners.input[0]();
  root.all().find((n) => n.className.includes('upd-submit')).listeners.click[0]();
  await wait(80);
  const linkOp = sent.filter((x) => x.kind === 'bulletin:add').at(-1);
  assert.equal(linkOp.itemId, secret.id);
  assert.equal('place' in linkOp, false);
  const linked = s.bulletins.find((x) => x.text === 'Gizli üs');
  assert.equal(linked.itemId, secret.id);

  // taraf gozu: gizli ogede dugme yok, acik ogede var
  const shownB = applyOp(s, admin, { kind: 'bulletin:add', text: 'Açık üs', visibility: { mode: 'public' }, itemId: shown.id }).data.bulletin;
  store.applyPatch({ rev: ++rev, bulletins: { upsert: [shownB], remove: [] } });
  store.setViewAs(d1.id);
  await wait(80);
  assert.equal(cardOf('Gizli üs').all().some((n) => n.className.includes('upd-place-btn')), false, 'taraf gozunde gizli ogeye dugme yok');
  assert.ok(cardOf('Açık üs').all().some((n) => n.className.includes('upd-place-btn')), 'acik ogede dugme var');
  store.setViewAs(null);
  await wait(80);

  // oge silinir: Kriz Masasinda sarkan bag notu; delege gorunumunde dugme yok
  applyOp(s, admin, { kind: 'item:delete', id: shown.id });
  store.applyPatch({ rev: ++rev, items: { upsert: [], remove: [shown.id] } });
  await wait(80);
  assert.ok(cardOf('Açık üs').all().some((n) => n.className.includes('upd-place-stale') && n.textContent === 'Bağlı öğe artık yok'));
  assert.equal(cardOf('Açık üs').all().some((n) => n.className.includes('upd-place-btn')), false);
  // compose duzenleme surerken engellenir (iskelet), konum ilistirme duzenlenen bultene yazilir
  // inceleme R4-1: duzenleme surerken gelen hazir metin (tur sonu ozeti) kaybolmaz; duzenleme bozulmaz, Vazgec'ten
  // sonra kutuya taslak olarak konur
  cardOf('Gizli üs').all().find((n) => n.tagName === 'BUTTON' && n.getAttribute('aria-label') === 'Düzenle').listeners.click[0]();
  await wait(20);
  assert.equal(textArea().value, 'Gizli üs');
  store.emit('bulletin:compose', 'Bekleyen tur özeti');
  await wait(60);
  assert.equal(textArea().value, 'Gizli üs', 'duzenlenen bultenin metni degismedi');
  const cancel = byCls('upd-composer').all().find((n) => n.tagName === 'BUTTON' && n.textContent === 'Vazgeç');
  cancel.listeners.click[0]();
  await wait(80);
  assert.equal(textArea().value, 'Bekleyen tur özeti', 'bekleyen metin duzenleme bitince kutuda');
  assert.equal(sent.filter((x) => x.kind === 'bulletin:update' && x.text === 'Bekleyen tur özeti').length, 0, 'yayin yok');

  // SPEC-v46 Y7 (AL-01): duzenlenen bulteni oteki masa gizledi. Kutu guncel gorunurlugu gosterir, kaydetmek onu yeniden acmaz
  byCls('upd-composer').all().find((n) => n.tagName === 'TEXTAREA').value = '';
  const pub = applyOp(s, admin, { kind: 'bulletin:add', text: 'Açıklama', visibility: { mode: 'public' } }).data.bulletin;
  store.applyPatch({ rev: ++rev, bulletins: { upsert: [pub], remove: [] } });
  await wait(80);
  const editOf = (text) => cardOf(text).all().find((n) => n.tagName === 'BUTTON' && n.getAttribute('aria-label') === 'Düzenle').listeners.click[0]();
  const seeBox = () => byCls('upd-vis').all().find((o) => o.selected).getAttribute('value');
  const now = () => s.bulletins.find((x) => x.id === pub.id);
  const save = async () => { root.all().find((n) => n.className.includes('upd-submit')).listeners.click[0](); await wait(80); };
  editOf('Açıklama');
  await wait(20);
  assert.equal(seeBox(), 'public');
  const hide = applyOp(s, admin, { kind: 'bulletin:update', id: pub.id, visibility: { mode: 'admin' } }).data.bulletin;
  store.applyPatch({ rev: ++rev, bulletins: { upsert: [hide], remove: [] } });
  await wait(20);
  assert.equal(seeBox(), 'admin');
  textArea().value = 'Açıklama 2';
  textArea().listeners.input[0]();
  await save();
  assert.deepEqual([now().text, now().visibility.mode], ['Açıklama 2', 'admin']);
  // yama gec kaldi: sunucu reddeder, metin kutuda kalir; yama gelince kutu guncellenir ve ikinci kayit gecer
  applyOp(s, admin, { kind: 'bulletin:update', id: pub.id, visibility: { mode: 'public' } });
  store.applyPatch({ rev: ++rev, bulletins: { upsert: [now()], remove: [] } });
  await wait(80);
  editOf('Açıklama 2');
  await wait(20);
  applyOp(s, admin, { kind: 'bulletin:update', id: pub.id, visibility: { mode: 'admin' } });
  textArea().value = 'Açıklama 3';
  textArea().listeners.input[0]();
  await save();
  assert.deepEqual([now().text, now().visibility.mode, textArea().value], ['Açıklama 2', 'admin', 'Açıklama 3']);
  store.applyPatch({ rev: ++rev, bulletins: { upsert: [now()], remove: [] } });
  await wait(20);
  assert.equal(seeBox(), 'admin');
  await save();
  assert.deepEqual([now().text, now().visibility.mode], ['Açıklama 3', 'admin']);
  void filterStateFor;
});

// inceleme R2-4: "Haritada goster" kosedeki lejanti tam bir sol sutun saymaz; yalniz merkez cizgisini kesen yuzen oge
// (tam boy sag panel, telefondaki alt sayfa, orta alttaki arac cubugu) dolgu olur. Olculer tarayicidan (390 ve 1440 px).
test('inceleme R2-4: crossingPadding kosedeki lejanti saymaz; merkez cizgisini kesen paneli sayar', () => {
  const R = (l, t, r, b) => ({ left: l, top: t, right: r, bottom: b, width: r - l, height: b - t });
  // telefon 390x844, delege: harita [0,52,390,766], lejant sol altta, cizim arac cubugu orta altta
  const phone = BP.crossingPadding(R(0, 52, 390, 766), [R(10, 627, 142, 669), R(159, 706, 232, 754)]);
  assert.deepEqual(phone, { top: 0, right: 0, bottom: 60, left: 0 }, 'lejant sol dolgu degil (eskiden 142 px)');
  // masaustu 1440x900: lejant sol altta, arac cubugu ustte ortada
  const desk = BP.crossingPadding(R(320, 56, 1440, 878), [R(330, 701, 513, 845), R(838, 68, 922, 114)]);
  assert.equal(desk.left, 0, 'eskiden 193 px');
  assert.equal(desk.top, 58);
  // tam boy sag panel ve telefondaki alt sayfa sayilir
  assert.equal(BP.crossingPadding(R(320, 56, 1440, 878), [R(1080, 56, 1440, 878)]).right, 360);
  assert.equal(BP.crossingPadding(R(0, 52, 390, 766), [R(0, 330, 390, 766)]).bottom, 436);
  // ust kenara yapisik ama dikey orta cizgiyi kesmeyen kose ogesi ust dolgu sayilmaz (dogrulama Y-3 F16c)
  assert.deepEqual(BP.crossingPadding(R(320, 56, 1440, 878), [R(330, 66, 520, 130)]), { top: 0, right: 0, bottom: 0, left: 0 });
  assert.deepEqual(BP.crossingPadding(R(0, 52, 390, 766), [R(250, 60, 380, 110)]), { top: 0, right: 0, bottom: 0, left: 0 });
  // harita disi, sifir boyut, bozuk girdi
  assert.deepEqual(BP.crossingPadding(R(0, 0, 400, 400), [R(500, 0, 600, 400), R(0, 0, 0, 0), null]), { top: 0, right: 0, bottom: 0, left: 0 });
  assert.deepEqual(BP.crossingPadding(null, []), { top: 0, right: 0, bottom: 0, left: 0 });
  // shiftedCenter ile: sol dolgu yok, yatay kayma yok
  const map = { project: ([lat, lng]) => ({ x: lng, y: -lat }), unproject: (p) => ({ lat: -p.y, lng: p.x }) };
  const c = BP.shiftedCenter(map, { lat: 0, lng: 0 }, 12, phone);
  assert.equal(c.lng, 0);
  // secici listesi render.js ile ayni (yeni yuzen oge eklenirse ikisi birlikte guncellenir)
  const render = fs.readFileSync(new URL('public/js/render.js', ROOT), 'utf8');
  assert.ok(render.includes(`const FOCUS_OVERLAYS = ${JSON.stringify(BP.PLACE_OVERLAYS).replace(/"/g, "'").replace(/,/g, ', ')};`));
  const upd = fs.readFileSync(new URL('public/js/panels/updates.js', ROOT), 'utf8');
  assert.ok(upd.includes('padding: () => placePadding(getMap()),'));
});
