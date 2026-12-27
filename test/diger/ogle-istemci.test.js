// Ogle turu istemci maddeleri (9 Kas 2026; rapor docs/build/ogle-istemci.md). Kurgusal Model BM kriz haritasi oyunu;
// savas mekanigi soyut oyun puanidir.
//   1. Haritada sarsilmis birlik rozeti (render.js); sunum kipi ve "taraf gozuyle bak" kipinde gorunmez.
//   2. Baglanti yokken sol paneldeki Harita, Taraflar, Gecmis sekmelerinin yazan dugmeleri pasif (offline.js).
//   3. Ozellikler panelinde yazmayan dugmeler ("Haritada goster") baglanti yokken acik kalir.
//   4. "Ben kimim" karti delegenin ilk girisinde kendiliginden bir kez acilir (shell.js).
// Istemci modulleri tarayici icin yazilmis: '/shared/...' yolunu proje klasorune ceviren cozumleme kancasi, depolama
// taslagi ve kucuk bir sahte DOM ile Node'da yuklenir (gece-istemci.test.js ile ayni kalip). Leaflet isteyen cizim
// burada sinanmaz; rozetin HTML'i ve karar yardimcilari sinanir.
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
// satir sonu CRLF de olabilir (depoda karisik): kaynak sozlesmeleri LF uzerinden sinanir
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

function memoryStorage() {
  const m = new Map();
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}
// erisimi atan depo (gizli pencere, engelli site verisi)
const throwingStorage = {
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('SecurityError'); },
  removeItem() { throw new Error('SecurityError'); },
};

const local = memoryStorage();
local.setItem('nomos.lang', 'tr');
globalThis.localStorage = local;
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });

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
    this.checked = false;
    this.className = '';
    this.value = '';
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c),
      contains: (c) => cls.has(c) || this.className.split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
  }
  get type() { return this.attrs.type || ''; }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  append(...nodes) { for (const n of nodes) { n.parentNode = this; this.childNodes.push(n); } }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  closest() { return null; }
  focus() {}
  blur() {}
  // yalniz bu testin ihtiyaci: '[data-zm-write]' ve etiket listesi ('button, select, input')
  querySelectorAll(sel) {
    const out = [];
    const want = sel.split(',').map((s) => s.trim());
    const match = (n) => want.some((w) => (w === '[data-zm-write]' ? !!n.dataset.zmWrite : n.tagName === w.toUpperCase()));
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
globalThis.Node = FakeNode;
const panelRoots = new Map();
globalThis.document = {
  documentElement: new FakeEl('html'),
  body: new FakeEl('body'),
  activeElement: null,
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => panelRoots.get(id) || null,
  querySelector: () => null,
  addEventListener: () => {},
  removeEventListener: () => {},
};

const i18n = await import('../../shared/i18n.js');
const { store } = await import('../../public/js/store.js');
const render = await import('../../public/js/render.js');
const offline = await import('../../public/js/offline.js');
const shell = await import('../../public/js/shell.js');
const inspector = await import('../../public/js/panels/inspector.js');

function inLang(lang, fn) {
  const prev = i18n.getLang();
  i18n.setLang(lang, { reload: false });
  try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
}

const vis = (mode, extra = {}) => ({ mode, allowedProfiles: [], allowedGroups: [], ...extra });
function adminState() {
  return {
    session: { id: 'S-ogle', code: 'OGLE01' },
    me: { id: 'adm', role: 'admin', username: 'kriz' },
    profiles: [
      { id: 'adm', role: 'admin', username: 'kriz' },
      { id: 'd1', role: 'delegate', username: 'del', groupIds: ['g1'] },
    ],
    groups: [{ id: 'g1', name: 'Kabine', color: '#334155' }],
    layers: [{ id: 'Lpub', order: 0, visibility: vis('public') }],
    items: [
      // herkese acik, sarsilmis birlik: Kriz Masasi rozeti gorur; sunumda ve delege gozuyle gorunmez
      { id: 'u-shaken', layerId: 'Lpub', type: 'marker', visibility: { mode: 'inherit' }, shaken: true, fort: 'trench', geometry: { type: 'Point', coordinates: [0, 0] } },
      { id: 'u-calm', layerId: 'Lpub', type: 'marker', visibility: { mode: 'inherit' }, geometry: { type: 'Point', coordinates: [1, 1] } },
    ],
    countries: {},
  };
}

// ================================================================ 1. sarsilmis birlik rozeti

test('1: sarsilmis birlik ikonunda sol alt rozet; ipucu ve aria iki dilli, renk degil sekil', () => {
  const item = { id: 'u', type: 'marker', shaken: true };
  assert.equal(render.showShakenBadge(item), true);
  const html = inLang('tr', () => render.markerBadgesHtml(item));
  assert.match(html, /class="zm-shaken-badge"/);
  assert.match(html, /role="img" aria-label="Sarsılmış: sonraki çatışmada ateşi %10 düşük"/);
  assert.match(html, /<svg [^>]*aria-hidden="true"/, 'cizim ekran okuyucuya ikinci kez okunmaz');
  assert.doesNotMatch(html, /fill="#|stroke="#/, 'renk CSS\'te ve notr (beyaz/koyu), anlam tasimaz');
  const en = inLang('en', () => render.markerBadgesHtml(item));
  assert.match(en, /aria-label="Shaken: fires 10% less in the next battle"/);
  assert.deepEqual(inLang('tr', () => render.tooltipLines(item)), ['Sarsılmış: sonraki çatışmada ateşi %10 düşük']);
  // Ozellikler panelindeki metinle ayni bilgi: %10 dusuk ates (forces.js shakenHint)
  assert.match(read('public/js/panels/forces.js'), /A shaken unit fires 10% less/);
});

test('1: sarsilmamis, sarsilmisligi kaldirilmis ya da ikon olmayan ogede rozet yok; tahkimatla birlikte iki rozet', () => {
  for (const it of [{ type: 'marker' }, { type: 'marker', shaken: false }, { type: 'polygon', shaken: true }, null]) {
    assert.equal(render.showShakenBadge(it), false, JSON.stringify(it));
    if (it) assert.doesNotMatch(render.markerBadgesHtml(it), /zm-shaken-badge/);
  }
  assert.equal(render.showShakenBadge({ type: 'marker', shaken: 'true' }), false, 'yalniz gercek true');
  const both = render.markerBadgesHtml({ type: 'marker', shaken: true, fort: 'network' });
  assert.match(both, /zm-fort-badge zm-fort-network/);
  assert.match(both, /zm-shaken-badge/);
  const lines = inLang('tr', () => render.tooltipLines({ type: 'marker', shaken: true, fort: 'network' }));
  assert.deepEqual(lines, ['Savunma ağında', 'Sarsılmış: sonraki çatışmada ateşi %10 düşük']);
  // eski ipucu davranisi korunur: yalniz tahkimat
  assert.deepEqual(inLang('tr', () => render.tooltipLines({ type: 'marker', fort: 'trench' })), ['Siperde']);
  assert.deepEqual(render.tooltipLines({ type: 'marker' }), []);
});

test('1: sunum kipi ve "taraf gozuyle bak": suzulmus gorunumde alan yok, secretHidden ham ogede de rozeti kapatir', () => {
  store.setState(adminState());
  const own = store.view().itemsById.get('u-shaken');
  assert.equal(own.shaken, true, 'Kriz Masasinin kendi gorunumu');
  assert.equal(store.isViewingAs(), false);
  assert.match(render.markerBadgesHtml(own, { secretHidden: store.isViewingAs() }), /zm-shaken-badge/);

  store.setPresenting(true);
  assert.equal(store.isViewingAs(), true, 'sunum kipi de baska goz kipidir');
  const pres = store.view().itemsById.get('u-shaken');
  assert.ok(pres, 'herkese acik birlik projeksiyonda gorunur');
  assert.equal('shaken' in pres, false, 'savas sirri sunumda suzulur');
  assert.equal('fort' in pres, false);
  assert.doesNotMatch(render.markerBadgesHtml(pres, { secretHidden: store.isViewingAs() }), /zm-shaken-badge/);
  // ham oge yanlislikla cizilse bile sunumda rozet yok
  assert.doesNotMatch(render.markerBadgesHtml(store.rawItem('u-shaken'), { secretHidden: store.isViewingAs() }), /zm-shaken-badge/);
  assert.equal(render.tooltipLines(store.rawItem('u-shaken'), { secretHidden: true }).some((x) => /Sarsılmış|Shaken/.test(x)), false);
  assert.deepEqual(render.tooltipLines(pres, { secretHidden: true }), render.tooltipLines({ type: 'marker', fort: 'trench' }),
    'sunumda yalniz herkese giden tahkimat gorunumu (fortView) kalir, sarsilma yok');
  store.setPresenting(false);

  store.setViewAs('d1');
  const del = store.view().itemsById.get('u-shaken');
  assert.equal('shaken' in del, false, 'delege gozuyle bakista alan yok');
  assert.doesNotMatch(render.markerBadgesHtml(store.rawItem('u-shaken'), { secretHidden: store.isViewingAs() }), /zm-shaken-badge/);
  store.setViewAs(null);
  assert.equal(store.view().itemsById.get('u-shaken').shaken, true, 'kendi gorunume donunce rozet geri gelir');
});

test('1: kaynak sozlesmesi: ikon ve ipucu yardimcidan cizilir; sunumda CSS de gizler; ipucu Ozelliklerle tutarli', () => {
  const src = read('public/js/render.js');
  // SPEC-v14 3.3: ikon boyutu ve capasi da verilir (sunum olceginde rozet kokeni); gizli rozet karari ayni yardimcidan
  assert.match(src, /icon\.options\.html \+= markerBadgesHtml\(item, \{ secretHidden: secretHiddenNow\(\)(, w, h, ax, ay)? \}\);/);
  assert.match(src, /const lines = tooltipLines\(item, \{ secretHidden: secretHiddenNow\(\) \}\);/);
  assert.match(src, /return !!\(store && typeof store\.isViewingAs === 'function' && store\.isViewingAs\(\)\);/);
  const base = read('public/css/base.css');
  assert.match(base, /body\.presenting \.zm-shaken-badge \{ display: none !important; \}/);
  const map = read('public/css/map.css');
  assert.match(map, /\.zm-shaken-badge \{\n  position: absolute;\n  left: -8px;\n  bottom: -4px;/, 'sol alt: sag alt tahkimatin, ust kenar birlik buyuklugunun');
  assert.match(map, /\.zm-shaken-badge \.zm-shaken-ring \{ fill: #f8fafc; stroke: #0f172a;/, 'tahkimat rozetiyle ayni notr cizim');
});

// ================================================================ 2. sol panel: yazan dugmeler baglanti yokken pasif

function fakeControl(tag = 'button', { disabled = false, write = true, type = '' } = {}) {
  const n = new FakeEl(tag);
  if (type) n.setAttribute('type', type);
  n.disabled = disabled;
  if (write) offline.markWrite(n);
  return n;
}

test('2: offline.js: yalniz burada kapatilan denetim geri acilir; zaten kapali olana dokunulmaz', () => {
  const save = fakeControl();
  const missing = fakeControl('button', { disabled: true }); // dosyasi olmayan turun Geri don dugmesi
  const box = new FakeEl('div');
  box.append(save, missing, fakeControl('button', { write: false }));
  assert.equal(offline.syncOfflineControls(box, false), 1);
  assert.equal(save.disabled, true);
  assert.equal(save.dataset.zmOffline, '1');
  assert.equal(missing.dataset.zmOffline, undefined);
  assert.equal(box.children[2].disabled, false, 'isaretsiz (yazmayan) denetim acik');
  assert.equal(offline.syncOfflineControls(box, false), 0, 'ikinci cagri bir sey degistirmez');
  assert.equal(offline.syncOfflineControls(box, true), 1);
  assert.equal(save.disabled, false);
  assert.equal(save.dataset.zmOffline, undefined);
  assert.equal(missing.disabled, true, 'baglanti gelince de kapali kalir');
  assert.equal(offline.syncOfflineControls(null, false), 0);
  assert.equal(offline.markWrite(null), null);
});

test('2: acilir menu: yazan satir baglanti yokken pasif ve iki dilli ipucu; bagliyken ayni satir', () => {
  const it = { label: 'Sil', onClick: () => {} };
  assert.equal(offline.offlineMenuItem(it, true), it);
  const off = inLang('tr', () => offline.offlineMenuItem(it, false));
  assert.equal(off.disabled, true);
  assert.equal(off.onClick, it.onClick);
  assert.match(off.title, /^Bağlantı yok: bu işlem bağlantı gelince açılır\.$/);
  assert.match(inLang('en', () => offline.offlineWriteText()), /^Offline: this action comes back when the connection returns\.$/);
  assert.equal(offline.offlineMenuItem(false, false), false, 'kosullu satir (false) aynen gecer');
  assert.equal(it.disabled, undefined, 'asil nesne degismez');
});

test('2: Taraflar sekmesi: baglanti yokken ekleme, renk, grup, yetki ve silme pasif; menu ve satir acik; baglanti gelince geri', async () => {
  const root = new FakeEl('div');
  panelRoots.set('panel-profiles', root);
  const profiles = await import('../../public/js/panels/profiles.js');
  const st = adminState();
  st.profiles[1].canEdit = false;
  st.profiles.push({ id: 'd2', role: 'delegate', username: 'del2' }); // grupsuz: grup satirinda "+ uye" listesi cikar
  store.setState(st);
  store.setConnected(false);
  profiles.init();
  const all = root.all();
  const writes = all.filter((n) => n.dataset.zmWrite);
  assert.ok(writes.length >= 4, `yazan denetimler: ${writes.length}`);
  for (const n of writes) assert.equal(n.disabled, true, `${n.tagName} ${n.textContent}`);
  const text = (n) => n.textContent.trim();
  assert.ok(writes.some((n) => text(n) === 'Taraf ekle'), 'Taraf ekle');
  assert.ok(writes.some((n) => text(n) === 'Grup'), '+ Grup');
  assert.ok(writes.some((n) => n.getAttribute('aria-label') === 'Grup rengi'));
  assert.ok(writes.some((n) => n.getAttribute('aria-label') === 'Grubu sil'));
  assert.ok(writes.some((n) => n.getAttribute('aria-label') === 'Kabine grubuna giriş ekle'));
  const menus = all.filter((n) => n.classList.contains('more-btn'));
  assert.ok(menus.length >= 2);
  for (const m of menus) assert.equal(m.disabled, false, 'menu dugmesi acik: icinde yazmayan satirlar var');
  store.setConnected(true);
  for (const n of writes) assert.equal(n.disabled, false, `baglanti gelince acilir: ${text(n)}`);
  store.setConnected(false);
  for (const n of writes) assert.equal(n.disabled, true);
  store.setConnected(true);
});

test('2: kaynak sozlesmesi: Harita, Renkler, Taraflar ve Gecmis cizimden sonra ve baglanti olayinda esitler', () => {
  const layers = read('public/js/panels/layers.js');
  assert.match(layers, /markSelection\(\);\n  syncOfflineControls\(root, store\.connected\);\n\}/);
  assert.match(layers, /store\.on\('connection', \(\) => syncOfflineControls\(root, store\.connected\)\);/);
  assert.match(layers, /addBtn = markWrite\(el\('button\.btn\.sm\.primary'/);
  assert.match(layers, /return markWrite\(el\(`button\.vis-badge/);
  assert.match(layers, /markWrite\(el\('button\.btn\.primary\.lg'.*Katman ekle/);
  // yazmayan satir menude acik kalir, yazanlar w() ile sarili
  assert.match(layers, /\n    \{ label: t\('Katmana yakınlaştır', 'Zoom to layer'\)/);
  // v38: "Renk etiketine bağla…" kalkti (renk etiketi kavrami arayuzde yok)
  for (const lbl of ['Yeniden adlandır', 'Kimler görebilir\\?', 'Yukarı taşı', 'Aşağı taşı', 'Katmanı sil…']) {
    assert.match(layers, new RegExp(`w\\(\\{ label: t\\('${lbl}'`), lbl);
  }
  assert.match(layers, /if \(!store\.connected\) return 'offline';/, 'surukle-birak baglanti yokken birakilamaz');
  assert.match(layers, /if \(!store\.connected\) \{ toast\(offlineWriteText\(\), 'warn'\); return; \}/, 'cift tikla yeniden adlandirma');
  // goz, daraltma ve arama yazmaz: isaretsiz
  assert.doesNotMatch(layers, /markWrite\(el\('button\.icon-btn\.(eye|caret)-btn'/);

  // v38: renk etiketi bolumu (panels/palette.js) tamamen kalkti
  assert.ok(!fs.existsSync(new URL('public/js/panels/palette.js', ROOT)), 'palette.js yok');

  const profiles = read('public/js/panels/profiles.js');
  assert.match(profiles, /\n    p\.role !== 'admin' && \{ label: t\('Bu tarafın gözüyle bak'/, 'gozuyle bak yazmaz, acik');
  // v24: satir party-tools.js headMenu'de, ayni sarmalayiciyla
  assert.ok(profiles.includes('...tools.headMenu(),'));
  const tools = read('public/js/panels/party-tools.js');
  assert.match(tools, /const w = \(item\) => offlineMenuItem\(item, store\.connected\);/);
  assert.match(tools, /w\(\{ label: t\('Toplu taraf ekle…'/);
  assert.match(profiles, /\n      \{\n        label: t\('Giriş bilgileri…'/, 'giris bilgileri yazmaz, acik');

  const log = read('public/js/panels/log.js');
  assert.match(log, /markWrite\(el\('button\.btn\.sm', \{ type: 'button', onclick: createSnapshot/);
  assert.match(log, /markWrite\(el\('button\.btn\.sm\.ghost', \{\n        type: 'button', title: t\('Haritayı bu yedeğe döndür'/);
  assert.match(log, /markWrite\(el\('button\.icon-btn\.danger', \{ type: 'button', title: t\('Sil', 'Delete'\)/);
  assert.match(log, /markWrite\(el\('button\.btn\.sm', \{\n        type: 'button', disabled: readOnly,/);
  assert.match(log, /store\.on\('connection', \(c\) => \{\n    syncOffline\(\);/);
  assert.doesNotMatch(log, /markWrite\(el\('button\.icon-btn', \{\n        type: 'button', title: t\('Listeyi yenile'/, 'liste yenileme yazmaz');

  const css = read('public/css/base.css');
  assert.match(css, /#left-panel \[data-zm-offline\] \{ opacity: 0\.5; cursor: not-allowed; \}/);
  // savas paneli birlesmede ayni kurala alindi (asagidaki test)
  assert.match(read('public/js/panels/war.js'), /from '\.\.\/offline\.js'/);
});

test('2: Savas paneli baglanti yokken: raporu acma, tur kartini acma ve haritada gosterme acik; digerleri kapanir', async () => {
  const war = await import('../../public/js/panels/war.js');
  const keep = war.warOfflineKeepsEnabled;
  assert.equal(keep(offline.markLocal(new FakeEl('button'))), true);
  for (const tag of ['button', 'select', 'textarea']) assert.equal(keep(new FakeEl(tag)), false, tag);
  assert.equal(keep(fakeControl('input', { write: false, type: 'number' })), false);
  const src = read('public/js/panels/war.js');
  assert.match(src, /markLocal\(el\('button\.war-battle-main'/);
  assert.match(src, /markLocal\(el\('button\.war-type-head'/);
  assert.match(src, /markLocal\(el\('button\.icon-btn', \{\n        type: 'button', title: t\('Haritada göster'/);
  assert.match(src, /lastSig = sig;\n  syncOffline\(\);/, 'her cizimden sonra esitlenir');
  assert.match(src, /store\.on\('connection', syncOffline\);/);
  // forces.js: Savas sekmesini acan dugme yazmaz
  assert.match(read('public/js/panels/forces.js'), /return markLocal\(el\('button\.btn\.sm', \{ type: 'button', onclick: \(\) => store\.emit\('openLeftTab', 'war'\) \}/);
});

// ================================================================ 3. Ozellikler: yazmayan dugmeler acik

test('3: Ozellikler paneli baglanti yokken: metin kutusu, kapat ve yazmayan (data-zm-local) dugme acik; digerleri kapanir', () => {
  const keep = inspector.offlineKeepsEnabled;
  const show = offline.markLocal(new FakeEl('button'));
  assert.equal(keep(show), true, 'Haritada goster');
  assert.equal(keep(new FakeEl('button')), false, 'Sil, Cogalt gibi isaretsiz dugme kapanir');
  const close = new FakeEl('button');
  close.className = 'icon-btn insp-close';
  assert.equal(keep(close), true);
  assert.equal(keep(new FakeEl('textarea')), true);
  for (const type of ['text', 'url', 'search']) assert.equal(keep(fakeControl('input', { write: false, type })), true, type);
  for (const type of ['checkbox', 'color', 'number']) assert.equal(keep(fakeControl('input', { write: false, type })), false, type);
  assert.equal(keep(new FakeEl('select')), false);
  // esitleme: yerel dugme hic kapanmaz, digeri kapanip geri acilir
  const del = new FakeEl('button');
  for (const offlineNow of [true, false]) {
    for (const n of [show, del]) if (!keep(n)) offline.setOfflineDisabled(n, offlineNow);
    assert.equal(show.disabled, false);
    assert.equal(del.disabled, offlineNow);
  }
});

test('3: kaynak sozlesmesi: Haritada goster, Gorseli yukle ve ulke menusu yerel; menude yazan satirlar pasif', () => {
  const insp = read('public/js/panels/inspector.js');
  const shows = insp.match(/markLocal\(btn\(t\('Haritada göster', 'Show on map'\)/g) || [];
  assert.equal(shows.length, 3, 'oge, salt okunur ulke paneli ve il eylemleri (v19)');
  assert.doesNotMatch(insp, /[^(]btn\(t\('Haritada göster'/, 'isaretsiz Haritada goster kalmadi');
  assert.match(insp, /markLocal\(btn\(t\('Görseli yükle', 'Load image'\)/);
  assert.match(insp, /markLocal\(moreBtn\);/);
  assert.match(insp, /offlineMenuItem\(\{ label: t\('Böl', 'Split'\)/);
  assert.match(insp, /offlineMenuItem\(\{ label: t\('Birleştir', 'Merge'\)/);
  assert.match(insp, /ov \? offlineMenuItem\(\{\n        label: t\('Değişiklikleri sıfırla'/);
  assert.match(insp, /\n      \{ label: t\('Haritada göster', 'Show on map'\), onClick: \(\) => focusCountry\(code\) \},/);
  assert.match(insp, /if \(offlineKeepsEnabled\(node\)\) continue;\n    setOfflineDisabled\(node, offline\);/);
  // Sil ve Cogalt yazar: isaretsiz kalir (baglanti yokken kapanir)
  assert.doesNotMatch(insp, /markLocal\(btn\(t\('(Sil|Çoğalt)'/);
});

// ================================================================ 4. ben kimim karti ilk giriste

const delegateRaw = (sessionId = 'S-1', id = 'd1', role = 'delegate') => ({ session: { id: sessionId }, me: { id, role, username: 'del' } });

test('4: delegenin ilk girisinde bir kez; komite + profil basina; Kriz Masasinda hic', () => {
  shell.resetWhoAmISeenMemory();
  const stores = { local: memoryStorage(), session: memoryStorage() };
  const raw = delegateRaw();
  assert.equal(shell.whoAmISeenKey('S-1', 'd1'), 'nomos.whoamiSeen.S-1.d1');
  assert.equal(shell.shouldAutoOpenWhoAmI(raw, stores), true);
  assert.equal(shell.markWhoAmISeen(raw, stores), true);
  assert.equal(stores.local.getItem('nomos.whoamiSeen.S-1.d1'), '1');
  shell.resetWhoAmISeenMemory(); // sayfa yenilendi
  assert.equal(shell.shouldAutoOpenWhoAmI(raw, stores), false, 'yenilemede tekrar acilmaz');
  assert.equal(shell.shouldAutoOpenWhoAmI(delegateRaw('S-2'), stores), true, 'baska komite');
  assert.equal(shell.shouldAutoOpenWhoAmI(delegateRaw('S-1', 'd2'), stores), true, 'ayni komitede baska taraf');
  assert.equal(shell.shouldAutoOpenWhoAmI(delegateRaw('S-1', 'adm', 'admin'), stores), false, 'Kriz Masasi');
  assert.equal(shell.shouldAutoOpenWhoAmI(delegateRaw('S-1', 'o1', 'observer'), stores), true, 'gozlemci de katilimci (menu ona da acik)');
  assert.equal(shell.shouldAutoOpenWhoAmI({ session: { id: 'S-1' } }, stores), false, 'kimlik yok');
  assert.equal(shell.shouldAutoOpenWhoAmI({ me: { id: 'd1', role: 'delegate' } }, stores), false, 'oturum kimligi yok');
});

test('4: localStorage atarsa sessionStorage yedegi; ikisi de atarsa ayni sayfada ikinci kez acilmaz, hata yok', () => {
  shell.resetWhoAmISeenMemory();
  const raw = delegateRaw('S-3');
  const sess = memoryStorage();
  const blocked = { local: throwingStorage, session: sess };
  assert.equal(shell.shouldAutoOpenWhoAmI(raw, blocked), true);
  assert.equal(shell.markWhoAmISeen(raw, blocked), true);
  assert.equal(sess.getItem('nomos.whoamiSeen.S-3.d1'), '1');
  shell.resetWhoAmISeenMemory();
  assert.equal(shell.shouldAutoOpenWhoAmI(raw, blocked), false, 'yenilemede yedek tutar');

  shell.resetWhoAmISeenMemory();
  const none = { local: throwingStorage, session: throwingStorage };
  const raw2 = delegateRaw('S-4');
  assert.equal(shell.shouldAutoOpenWhoAmI(raw2, none), true);
  assert.equal(shell.markWhoAmISeen(raw2, none), false, 'kalici yazim yok');
  assert.equal(shell.shouldAutoOpenWhoAmI(raw2, none), false, 'ayni sayfada bellek tutar');
  // depo nesnesi hic yoksa (eski tarayici) da calisir
  shell.resetWhoAmISeenMemory();
  assert.equal(shell.shouldAutoOpenWhoAmI(raw2, { local: null, session: null }), true);
  // varsayilan depolar: tarayicinin localStorage/sessionStorage'i
  shell.resetWhoAmISeenMemory();
  const raw3 = delegateRaw('S-5');
  assert.equal(shell.shouldAutoOpenWhoAmI(raw3), true);
  shell.markWhoAmISeen(raw3);
  assert.equal(globalThis.localStorage.getItem('nomos.whoamiSeen.S-5.d1'), '1');
  assert.equal(globalThis.sessionStorage.getItem('nomos.whoamiSeen.S-5.d1'), '1');
});

test('4: kaynak sozlesmesi: giris bitince planlanir, menuden acmak da sayilir, Kriz Masasi ve acik pencerede yok', () => {
  const main = read('public/js/main-app.js');
  assert.match(main, /store\.emit\('connection', store\.connected\);\n  scheduleAutoWhoAmI\(\);\n\}/);
  assert.match(main, /function scheduleAutoWhoAmI\(\) \{\n  if \(!shouldAutoOpenWhoAmI\(store\.raw\)\) return;/);
  assert.match(main, /if \(store\.isAdmin\(\) \|\| !shouldAutoOpenWhoAmI\(store\.raw\)\) return;/);
  assert.match(main, /if \(document\.querySelector\('\.modal-backdrop'\)\) return;/);
  assert.match(main, /if \(!w\) return;\n  \/\/ [^\n]*\n  markWhoAmISeen\(store\.raw\);/);
});
