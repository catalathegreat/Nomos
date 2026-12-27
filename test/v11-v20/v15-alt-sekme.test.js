// SPEC-v15 7, kol E: telefonda alt sekme cubugu (public/js/bottombar.js, public/css/bottombar.css). Kurgusal Model BM
// kriz haritasi oyunu; zararsiz arayuz kodu. Saf yardimcilar dogrudan, cubuk kucuk bir sahte DOM ile sinanir
// (v14-saat-istemci.test.js kalibi). CSS sozlesmeleri dosya metninden; izgara satir dizisi base.css ile karsilastirilir
// (base degisirse bu test duser). Tarayicidaki hali docs/denetim/paket2-2026-11-15/uygulama-e.md.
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
// "#a .b" gibi iki parcali secici: son parca dugume, ilk parca bir atasina uyar
function matchSel(n, sel) {
  const parts = sel.trim().split(/\s+/);
  if (!matchOne(n, parts[parts.length - 1])) return false;
  if (parts.length === 1) return true;
  for (let x = n.parentNode; x instanceof FakeEl; x = x.parentNode) if (matchOne(x, parts[0])) return true;
  return false;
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
    this.id = '';
    this.type = '';
    this.scrollTop = 0;
    this.isContentEditable = false;
    const cls = new Set();
    this.classList = {
      add: (...c) => { c.forEach((x) => cls.add(x)); this.onClass(); },
      remove: (...c) => { c.forEach((x) => cls.delete(x)); this.onClass(); },
      contains: (c) => cls.has(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); this.onClass(); return want; },
    };
  }
  onClass() { if (this === globalThis.document?.body) queueMicrotask(() => mutations.forEach((m) => m.fn([]))); }
  set className(v) { for (const c of String(v).split(/\s+/).filter(Boolean)) this.classList.add(c); }
  get className() { return ''; }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  set innerHTML(v) { this.childNodes = []; const s = String(v).replace(/<[^>]*>/g, ''); if (s) this.append(new FakeText(s)); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); if (k === 'type') this.type = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  click() { for (const fn of this.listeners.click || []) fn({ type: 'click', currentTarget: this, target: this, preventDefault() {} }); }
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); } }
  after(n) { const p = this.parentNode; if (!p) return; if (n.parentNode) n.parentNode.removeChild(n); const i = p.childNodes.indexOf(this); n.parentNode = p; p.childNodes.splice(i + 1, 0, n); }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  closest(sel) { for (let x = this; x instanceof FakeEl; x = x.parentNode) if (sel.split(',').some((s) => matchOne(x, s.trim()))) return x; return null; }
  all() { const out = []; const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } }; walk(this); return out; }
  querySelectorAll(sel) { const parts = sel.split(',').map((s) => s.trim()); return this.all().filter((n) => parts.some((p) => matchSel(n, p))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
globalThis.Node = FakeNode;
globalThis.Element = FakeEl;
const mutations = [];
globalThis.MutationObserver = class { constructor(fn) { this.fn = fn; } observe(node, opts) { mutations.push({ node, fn: this.fn, opts }); } disconnect() {} };
const body = new FakeEl('body');
const docListeners = {};
globalThis.document = {
  documentElement: new FakeEl('html'),
  body,
  activeElement: body,
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => body.all().find((n) => n.id === id) || null,
  querySelector: (sel) => body.querySelector(sel),
  querySelectorAll: (sel) => body.querySelectorAll(sel),
  addEventListener: (ev, fn) => { (docListeners[ev] ||= []).push(fn); },
  removeEventListener: (ev, fn) => { docListeners[ev] = (docListeners[ev] || []).filter((x) => x !== fn); },
};
let coarse = true;
globalThis.matchMedia = (q) => ({ media: q, get matches() { return /pointer:\s*coarse/.test(q) ? coarse : false; }, addEventListener() {}, removeEventListener() {} });
const fire = (ev, target) => { for (const fn of docListeners[ev] || []) fn({ type: ev, target }); };

// uygulama kabugu: #screen-app icinde ust cubuk, calisma alani (sol sekmeler, Gelismeler paneli), durum cubugu
const mk = (tag, id, cls) => { const n = new FakeEl(tag); if (id) n.id = id; if (cls) n.classList.add(cls); return n; };
const screenApp = mk('div', 'screen-app');
const topbar = mk('header', 'topbar');
const workspace = mk('div', 'workspace');
const leftPanel = mk('aside', 'left-panel');
const leftTabs = mk('div', 'left-tabs');
const tabLayers = mk('button', 'left-tab-layers', 'tab'); tabLayers.dataset.tab = 'layers'; tabLayers.setAttribute('data-tab', 'layers'); tabLayers.classList.add('active');
const tabUpdates = mk('button', 'left-tab-updates', 'tab'); tabUpdates.dataset.tab = 'updates'; tabUpdates.setAttribute('data-tab', 'updates');
const tabBadge = mk('span', 'left-tab-updates-badge', 'tab-badge'); tabBadge.textContent = '7';
tabUpdates.append(tabBadge);
leftTabs.append(tabLayers, tabUpdates);
const panelUpdates = mk('div', 'panel-updates', 'left-pane');
leftPanel.append(leftTabs, panelUpdates);
workspace.append(leftPanel, mk('div', 'map-wrap'));
const statusbar = mk('footer', 'statusbar');
screenApp.append(topbar, workspace, statusbar);
body.append(screenApp, mk('div', 'toast-root'));
body.classList.add('left-collapsed');

const { store } = await import('../../public/js/store.js');
const { setLang } = await import('/shared/i18n.js');
const { TITLE_COUNT_MAX } = await import('../../public/js/doctitle.js');
const bb = await import('../../public/js/bottombar.js');
const { barVisibleFor, bottomBarCurrent, badgeText, parseBadge, ariaLabelFor, isTextEntry, initBottomBar } = bb;

const admin = { id: 'p_admin1', role: 'admin', name: 'Kriz Masası' };
const delegate = { id: 'p_del001', role: 'delegate', name: 'Delege' };
const observer = { id: 'p_obs001', role: 'observer', name: 'Gözlemci' };
function sessionAs(me) {
  store.setState({
    session: { id: 's_test01', name: 'Komite', settings: {} },
    me, profiles: [admin, delegate, observer], layers: [], items: [], groups: [], bulletins: [], log: [], online: [],
  });
}
const nav = () => document.getElementById('zm-bottombar');
const btn = (key) => nav().querySelector(`[data-bb="${key}"]`);
const badge = () => nav().querySelector('.zm-bb-badge');

// ---------------------------------------------------------------- saf yardimcilar

test('barVisibleFor: yalniz delege ve gozlemci; Kriz Masasi ve taraf gozu yok', () => {
  assert.equal(barVisibleFor('delegate', false), true);
  assert.equal(barVisibleFor('observer', false), true);
  assert.equal(barVisibleFor('admin', false), false);
  assert.equal(barVisibleFor('admin', true), false, 'Kriz Masasi taraf gozuyle bakarken');
  assert.equal(barVisibleFor('delegate', true), false, 'gozuyle bakma kipi cubugu kapatir');
  assert.equal(barVisibleFor(undefined, false), false, 'rol bilinmiyorsa cubuk yok');
  assert.equal(barVisibleFor('', false), false);
});

test('bottomBarCurrent: cekmece acik ve Gelismeler etkinse updates, oteki her durumda map', () => {
  assert.equal(bottomBarCurrent({ collapsed: true, tab: 'layers' }), 'map');
  assert.equal(bottomBarCurrent({ collapsed: true, tab: 'updates' }), 'map');
  assert.equal(bottomBarCurrent({ collapsed: false, tab: 'layers' }), 'map');
  assert.equal(bottomBarCurrent({ collapsed: false, tab: 'updates' }), 'updates');
  assert.equal(bottomBarCurrent({ collapsed: false, tab: 'log' }), 'map', 'bilinmeyen sekme');
  assert.equal(bottomBarCurrent({}), 'map');
});

test('badgeText: doctitle.js ile ayni 99 siniri; sifir, negatif ve sayi olmayan bos', () => {
  assert.equal(TITLE_COUNT_MAX, 99);
  assert.equal(badgeText(0), '');
  assert.equal(badgeText(1), '1');
  assert.equal(badgeText(99), '99');
  assert.equal(badgeText(100), '99+');
  assert.equal(badgeText(5000), '99+');
  assert.equal(badgeText(2.7), '2');
  for (const bad of [-1, NaN, Infinity, null, undefined, '3', {}]) assert.equal(badgeText(bad), '', `sayi degil: ${String(bad)}`);
  // ucuncu bir 99 yazilmaz: sinir doctitle.js'ten ice aktarilir
  const src = read('public/js/bottombar.js');
  assert.match(src, /import \{[^}]*TITLE_COUNT_MAX[^}]*\} from '\.\/doctitle\.js'/);
  assert.doesNotMatch(src, /\b99\b/);
});

test('parseBadge: sol sekme rozetinin metninden sayi', () => {
  assert.equal(parseBadge(''), 0);
  assert.equal(parseBadge('7'), 7);
  assert.equal(parseBadge(' 12 '), 12);
  assert.equal(parseBadge('99+'), 100);
  assert.equal(parseBadge(null), 0);
  assert.equal(parseBadge('abc'), 0);
});

test('ariaLabelFor: panel rozetinin ekran okuyucu metniyle birebir bicim (TR ve EN)', () => {
  setLang('tr', { reload: false });
  assert.equal(ariaLabelFor(0), 'Gelişmeler');
  assert.equal(ariaLabelFor(3), 'Gelişmeler: 3 okunmamış');
  assert.equal(ariaLabelFor(150), 'Gelişmeler: 150 okunmamış', 'etiket gercek sayiyi soyler (paintBadge gibi)');
  setLang('en', { reload: false });
  assert.equal(ariaLabelFor(0), 'Updates');
  assert.equal(ariaLabelFor(3), 'Updates: 3 unread');
  setLang('tr', { reload: false });
  // ayni kalip updates.js paintBadge icinde (updates.js'e dokunulmaz; bicim kaynak metniyle karsilastirilir)
  const upd = read('public/js/panels/updates.js');
  const mine = read('public/js/bottombar.js');
  const tpl = "t('{text}: {n} okunmamış', '{text}: {n} unread'";
  assert.ok(upd.includes(tpl), 'updates.js kalibi degisti');
  assert.ok(mine.includes(tpl), 'bottombar.js ayni kalibi kullanmali');
  assert.ok(upd.includes("t('Gelişmeler', 'Updates')") && mine.includes("t('Gelişmeler', 'Updates')"));
});

test('isTextEntry: metin kutulari evet, dugme ve secim kutulari hayir', () => {
  const inp = (type) => { const n = new FakeEl('input'); if (type !== undefined) n.setAttribute('type', type); return n; };
  assert.equal(isTextEntry(new FakeEl('textarea')), true);
  assert.equal(isTextEntry(new FakeEl('select')), true);
  const ce = new FakeEl('div'); ce.isContentEditable = true;
  assert.equal(isTextEntry(ce), true);
  for (const ty of [undefined, 'text', 'search', 'number', 'email', 'password', 'url', 'tel', 'date']) assert.equal(isTextEntry(inp(ty)), true, `input ${ty}`);
  for (const ty of ['checkbox', 'radio', 'button', 'range', 'color', 'file', 'submit', 'reset', 'image', 'hidden']) assert.equal(isTextEntry(inp(ty)), false, `input ${ty}`);
  assert.equal(isTextEntry(new FakeEl('button')), false);
  assert.equal(isTextEntry(new FakeEl('div')), false);
  assert.equal(isTextEntry(null), false);
  assert.equal(isTextEntry(undefined), false);
});

// ---------------------------------------------------------------- cubuk (sahte DOM)

test('initBottomBar: Kriz Masasinda hicbir sey eklenmez', () => {
  sessionAs(admin);
  initBottomBar({});
  assert.equal(nav(), null);
  assert.equal(body.classList.contains('zm-bb'), false);
  assert.equal(screenApp.children.length, 3);
});

test('initBottomBar: delegede nav #statusbar ardina eklenir; iki dugme, etiketler, aria, ilk rozet sol sekmeden', () => {
  sessionAs(delegate);
  initBottomBar({});
  const n = nav();
  assert.ok(n, 'cubuk eklendi');
  assert.equal(n.tagName, 'NAV');
  assert.equal(n.parentNode, screenApp);
  assert.equal(screenApp.children[screenApp.children.indexOf(statusbar) + 1], n, '#statusbar ardinda (izgara 8. satir)');
  assert.ok(n.classList.contains('zm-bottombar') && n.classList.contains('zm-noprint'));
  assert.equal(n.getAttribute('aria-label'), 'Görünüm geçişi');
  assert.equal(n.getAttribute('role'), null, 'tablist degil');
  assert.equal(body.classList.contains('zm-bb'), true);
  const buttons = n.querySelectorAll('button');
  assert.equal(buttons.length, 2);
  assert.deepEqual(buttons.map((b) => b.getAttribute('data-bb')), ['map', 'updates']);
  for (const b of buttons) assert.equal(b.getAttribute('type'), 'button');
  assert.match(btn('map').textContent, /Harita/);
  assert.match(btn('updates').textContent, /Gelişmeler/);
  assert.equal(btn('updates').getAttribute('aria-controls'), 'left-panel');
  assert.equal(btn('map').getAttribute('aria-controls'), null);
  assert.equal(btn('map').getAttribute('aria-current'), 'true', 'cekmece kapali: Harita su anki');
  assert.equal(btn('updates').getAttribute('aria-current'), null);
  // ilk boyama: sol sekme rozeti "7"
  assert.equal(badge().textContent, '7');
  assert.equal(badge().hidden, false);
  assert.equal(badge().getAttribute('aria-hidden'), 'true');
  assert.equal(btn('updates').getAttribute('aria-label'), 'Gelişmeler: 7 okunmamış');
  // ikinci cagri ikinci cubuk eklemez
  initBottomBar({});
  assert.equal(screenApp.querySelectorAll('.zm-bottombar').length, 1);
});

test('rozet store "unreadCount" olayindan: sayi, 99+, sifirda gizli; etiket ayni bicim', () => {
  store.emit('unreadCount', 3);
  assert.equal(badge().textContent, '3');
  assert.equal(badge().hidden, false);
  assert.equal(btn('updates').getAttribute('aria-label'), 'Gelişmeler: 3 okunmamış');
  store.emit('unreadCount', 140);
  assert.equal(badge().textContent, '99+');
  assert.equal(btn('updates').getAttribute('aria-label'), 'Gelişmeler: 140 okunmamış');
  store.emit('unreadCount', 0);
  assert.equal(badge().hidden, true);
  assert.equal(badge().textContent, '');
  assert.equal(btn('updates').getAttribute('aria-label'), 'Gelişmeler');
});

test('Gelismeler dokunusu openLeftTab("updates") yayar; Harita dokunusu cekmeceyi kapatir', async () => {
  const seen = [];
  const off = store.on('openLeftTab', (k) => seen.push(k));
  btn('updates').click();
  assert.deepEqual(seen, ['updates']);
  // main.js'in yapacagini taklit et: cekmece acilir, sekme degisir
  body.classList.remove('left-collapsed');
  store.emit('leftTab', 'updates');
  await wait(0);
  assert.equal(btn('updates').getAttribute('aria-current'), 'true');
  assert.equal(btn('map').getAttribute('aria-current'), null);
  // zaten su anki Gelismeler'e yeniden dokunmak paneli en uste kaydirir, olay yaymaz
  panelUpdates.scrollTop = 300;
  btn('updates').click();
  assert.equal(panelUpdates.scrollTop, 0);
  assert.deepEqual(seen, ['updates']);
  btn('map').click();
  assert.equal(body.classList.contains('left-collapsed'), true);
  await wait(0);
  assert.equal(btn('map').getAttribute('aria-current'), 'true');
  assert.equal(btn('updates').getAttribute('aria-current'), null);
  if (typeof off === 'function') off();
});

test('aria-current body sinifini izler: cekmece baska yoldan acilip kapaninca (hamburger, map:reveal) guncellenir', async () => {
  // sekme updates iken cekmece hamburgerle acilir
  body.classList.remove('left-collapsed');
  await wait(0);
  assert.equal(btn('updates').getAttribute('aria-current'), 'true');
  // katman sekmesine gecis
  store.emit('leftTab', 'layers');
  assert.equal(btn('map').getAttribute('aria-current'), 'true', 'cekmece katman listesindeyken Harita su anki');
  store.emit('leftTab', 'updates');
  assert.equal(btn('updates').getAttribute('aria-current'), 'true');
  // map:reveal ya da haritaya dokunus cekmeceyi kapatir: main.js sinifi ekler
  body.classList.add('left-collapsed');
  await wait(0);
  assert.equal(btn('map').getAttribute('aria-current'), 'true');
  assert.ok(mutations.some((m) => m.node === body && m.opts.attributes && m.opts.attributeFilter.includes('class')));
});

test('dokunmatikte metin kutusu odaktayken body.zm-bb-typing; odak cikinca kalkar; farede hic eklenmez', async () => {
  const box = new FakeEl('input'); box.setAttribute('type', 'search');
  const other = new FakeEl('textarea');
  const check = new FakeEl('input'); check.setAttribute('type', 'checkbox');
  leftPanel.append(box, other, check);
  coarse = true;
  document.activeElement = box;
  fire('focusin', box);
  assert.equal(body.classList.contains('zm-bb-typing'), true);
  // iki kutu arasi gecis: odak cikip hemen digerine girer, cubuk titremez
  fire('focusout', box);
  document.activeElement = other;
  fire('focusin', other);
  await wait(5);
  assert.equal(body.classList.contains('zm-bb-typing'), true);
  // secim kutusuna gecis: cubuk geri gelir
  fire('focusout', other);
  document.activeElement = check;
  fire('focusin', check);
  await wait(5);
  assert.equal(body.classList.contains('zm-bb-typing'), false);
  fire('focusout', check);
  document.activeElement = body;
  await wait(5);
  assert.equal(body.classList.contains('zm-bb-typing'), false);
  // fare: dar pencerede bile cubuk gizlenmez
  coarse = false;
  document.activeElement = box;
  fire('focusin', box);
  assert.equal(body.classList.contains('zm-bb-typing'), false);
  fire('focusout', box);
  document.activeElement = body;
  await wait(5);
  coarse = true;
});

// ---------------------------------------------------------------- CSS ve kanca sozlesmeleri

test('bottombar.css: izgara satir dizisi base.css + bir "auto"; base degisirse duser', () => {
  const base = read('public/css/base.css');
  const css = read('public/css/bottombar.css');
  const baseRows = base.match(/#screen-app\s*\{[^}]*grid-template-rows:\s*([^;]+);/);
  assert.ok(baseRows, 'base.css #screen-app grid-template-rows bulunamadi');
  const mine = css.match(/body\.zm-bb #screen-app\s*\{[^}]*grid-template-rows:\s*([^;]+);/);
  assert.ok(mine, 'bottombar.css izgara kurali bulunamadi');
  assert.equal(mine[1].trim(), `${baseRows[1].trim()} auto`);
  // base'de kabugun yedi satiri var; cubuk 8. satir
  for (let i = 1; i <= 7; i++) assert.match(base, new RegExp(`grid-row: ${i};`));
  assert.match(css, /grid-row:\s*8;/);
});

test('bottombar.css: esik 720, 56 ve 48 piksel, guvenli alan, degisken, bildirim, cekmece z, yazdirma, renk yok', () => {
  const css = read('public/css/bottombar.css');
  assert.match(css, /:root\s*\{\s*--zm-bottombar-h:\s*0px;\s*\}/);
  assert.match(css, /@media \(max-width: 720px\)/);
  assert.doesNotMatch(css, /719\.98|max-width: 719px/);
  assert.match(css, /min-height:\s*56px/);
  assert.match(css, /@media \(max-width: 720px\) and \(max-height: 500px\)[\s\S]*min-height:\s*48px/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  // SPEC-v33 3.1: :has yerine shell-flags.js sinifi
  assert.match(css, /body\.zm-bb\.zm-sf-app:not\(#zm-pad\) #toast-root\s*\{[^}]*var\(--zm-bottombar-h\)/);
  assert.match(css, /body\.zm-bb\.zm-sf-right:not\(#zm-pad\) #toast-root\s*\{[^}]*var\(--zm-bottombar-h\)/);
  assert.match(css, /body\.zm-bb:not\(\.left-collapsed\) #left-panel\s*\{\s*z-index:\s*1060;/, 'alt sayfanin (1050) ustunde (v25 gecis 3)');
  assert.match(css, /body\.zm-bb\.zm-bb-typing \.zm-bottombar\s*\{\s*display:\s*none;/);
  assert.match(css, /body\.zm-printing \.zm-bottombar/);
  assert.match(css, /@media print\s*\{\s*\.zm-bottombar\s*\{\s*display:\s*none !important;/);
  assert.match(css, /\[aria-current="true"\]/);
  assert.doesNotMatch(css, /position:\s*fixed/, 'cubuk sabit konumlu degil');
  // renk anlam tasimaz: sabit renk yok, yalniz tema tokenlari
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(css, /\brgba?\(|\bhsla?\(/);
  // yatay telefon kurali dikey kuraldan sonra gelir (ayni ozgullukte sonraki kazanir)
  assert.ok(css.lastIndexOf('min-height: 48px') > css.indexOf('min-height: 56px'));
});

test('kancalar: MODULES satiri ve css baglantisi (iskelette) yerinde; bottombar.js main.js ve updates.js\'e dokunmaz', () => {
  const main = read('public/js/main-panels.js');
  assert.match(main, /key: 'bottombar', path: '\.\/bottombar\.js', fn: 'initBottomBar'/);
  const html = read('public/index.html');
  const i = html.indexOf('/css/bottombar.css');
  assert.ok(i > 0 && i < html.indexOf('/css/print.css'), 'bottombar.css print.css\'ten once');
  const src = read('public/js/bottombar.js');
  assert.doesNotMatch(src, /from '\.\/main\.js'|from '\.\/panels\/updates\.js'/);
  assert.doesNotMatch(src, /pushState|replaceState/, 'history\'ye dokunulmaz');
  assert.match(src, /store\.emit\('openLeftTab', 'updates'\)/);
});

// inceleme R2-2: cubuk harita kurulduktan sonra eklenir; harita boyutu merkez korunarak (pan: true) bir kez alinir,
// yoksa ResizeObserver'in pan: false yolu merkezi yarim cubuk kuzeye kaydirip son gorunum kaydina yazardi
test('initBottomBar: cubuk eklenince harita boyutu merkez korunarak alinir (invalidateSize pan: true)', () => {
  sessionAs(delegate);
  const old = nav();
  if (old) old.parentNode.removeChild(old);
  body.classList.remove('zm-bb');
  const calls = [];
  const map = { invalidateSize(o) { calls.push({ o, bb: body.classList.contains('zm-bb') }); } };
  initBottomBar({ map });
  assert.ok(nav(), 'cubuk eklendi');
  assert.deepEqual(calls, [{ o: { pan: true }, bb: true }], 'sinif eklendikten sonra tek cagri, merkez korunur');
  // Kriz Masasinda cubuk yok, harita da oynatilmaz
  const n = nav(); n.parentNode.removeChild(n); body.classList.remove('zm-bb');
  sessionAs(admin);
  calls.length = 0;
  initBottomBar({ map });
  assert.equal(calls.length, 0);
});
