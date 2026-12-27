// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v19 teknik kolu: ust cubukta komite adi
// (SPEC-v18 10.5, YOL-HARITASI "Teknik saglik" madde 7). Tek sigdirma dongusu sessionclock.js'te kalir (K4):
// 1) carpan 1'de de merdiven 8 basamaga uzar ve ad esigi 140 px (1280 px'te geri sayim acikken ad 86-132 px'e iniyordu);
// 2) 720 px altinda (telefon, dar pencere) ad tek satirda 110 px'e sigmiyorsa ust cubugun ikinci satirina iner
//    (html[data-name-line]); karar tek satir duzeninde olculur, ikinci satir acikken salinim olmaz;
// 3) 720 px ve ustunde ayni ikinci satir son caredir: 8 basamak adi 110 px'e cikaramazsa.
// Sahte DOM: test/v18-yazi-boyutu-dom.test.js kalibi. Tarayici olcumleri: docs/denetim/v19-2026-11-22/uygulama-teknik.md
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
globalThis.innerWidth = 1280;
globalThis.innerHeight = 900;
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
    this.id = '';
    this.value = '';
    const cls = new Set();
    this.classList = {
      add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)),
      contains: (c) => cls.has(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
  }
  get isConnected() { let x = this; while (x.parentNode) x = x.parentNode; return x === globalThis.document.body; }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); }
  getAttribute(k) {
    if (k in this.attrs) return this.attrs[k];
    if (k.startsWith('data-')) { const d = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()); return d in this.dataset ? String(this.dataset[d]) : null; }
    return null;
  }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) {
    delete this.attrs[k];
    if (k.startsWith('data-')) delete this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())];
  }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); } }
  after(n) { const p = this.parentNode; if (!p) return; if (n.parentNode) n.parentNode.removeChild(n); const i = p.childNodes.indexOf(this); n.parentNode = p; p.childNodes.splice(i + 1, 0, n); }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  replaceChildren(...nodes) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; this.append(...nodes); }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  closest(sel) { for (let x = this; x instanceof FakeEl; x = x.parentNode) if (sel.split(',').some((s) => matchOne(x, s.trim()))) return x; return null; }
  focus() { globalThis.document.activeElement = this; }
  getClientRects() { return this.hidden ? [] : [1]; }
  getBoundingClientRect() { return { left: 900, top: 8, right: 1000, bottom: 40, width: this.hidden ? 0 : 100, height: this.hidden ? 0 : 32 }; }
  all() { const out = []; const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } }; walk(this); return out; }
  querySelectorAll(sel) { const parts = sel.split(',').map((s) => s.trim()); return this.all().filter((n) => parts.some((p) => matchOne(n, p))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
globalThis.Node = FakeNode;
globalThis.Element = FakeEl;
const body = new FakeEl('body');
const html = new FakeEl('html');
globalThis.document = {
  documentElement: html,
  body,
  activeElement: null,
  visibilityState: 'visible',
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => body.all().find((n) => n.id === id) || null,
  querySelector: (sel) => body.querySelector(sel),
  addEventListener: () => {},
  removeEventListener: () => {},
};
document.activeElement = body;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

const topbar = new FakeEl('header'); topbar.id = 'topbar';
const sessionInfo = new FakeEl('div'); sessionInfo.id = 'session-info';
const topRight = new FakeEl('div'); topRight.id = 'topbar-right';
topbar.append(sessionInfo, topRight);
const mapWrap = new FakeEl('div'); mapWrap.id = 'map-wrap';
body.append(topbar, mapWrap);

const rafQueue = [];
globalThis.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
const flushRaf = () => { while (rafQueue.length) rafQueue.shift()(); };
const observed = { resize: [], mutation: [] };
globalThis.ResizeObserver = class { constructor(fn) { this.fn = fn; } observe(node) { observed.resize.push({ node, fn: this.fn }); } disconnect() {} };
globalThis.MutationObserver = class { constructor(fn) { this.fn = fn; } observe(node, opts) { observed.mutation.push({ node, fn: this.fn, opts }); } disconnect() {} };

const { store } = await import('../../public/js/store.js');
const clock = await import('../../public/js/sessionclock.js');

const admin = { id: 'p_admin1', role: 'admin', name: 'Kriz Masası' };
store.setState({
  session: { id: 's_test19', name: 'Komite', settings: {}, timer: null },
  me: admin, profiles: [admin], layers: [], items: [], groups: [], bulletins: [], log: [], online: [],
});
clock.initSessionClock();
flushRaf();

// Olculebilir sahte ust cubuk. Masaustu: fitsFrom basamagindan itibaren #session-info tasmaz; ad genisligi basamaga gore
// (nameAt). Telefon: ad tek satirda phoneName px, ikinci satirdayken (html[data-name-line]) 330 px.
const name = new FakeEl('span'); name.classList.add('session-name');
const text = new FakeEl('span'); text.classList.add('session-text');
name.append(text);
sessionInfo.append(name);
const sim = { fitsFrom: 0, nameAt: () => 200, truncated: true, phoneName: 48, measures: [] };
const level = () => Number(topbar.dataset.clockFit || 0);
const lineOn = () => html.getAttribute('data-name-line') === '1';
Object.defineProperty(sessionInfo, 'clientWidth', { get: () => 300, configurable: true });
Object.defineProperty(sessionInfo, 'scrollWidth', { get: () => (level() >= sim.fitsFrom ? 300 : 340), configurable: true });
name.getBoundingClientRect = () => {
  const w = lineOn() ? 330 : globalThis.innerWidth < clock.CLOCK_BAR_MIN_PX ? sim.phoneName : sim.nameAt(level());
  sim.measures.push({ level: level(), line: lineOn(), w });
  return { width: w };
};
Object.defineProperty(text, 'clientWidth', { get: () => 100, configurable: true });
Object.defineProperty(text, 'scrollWidth', { get: () => (sim.truncated ? 180 : 100), configurable: true });

function reset() {
  globalThis.innerWidth = 1280;
  html.removeAttribute('data-ui-scale');
  html.removeAttribute('data-name-line');
  delete topbar.dataset.clockFit;
  delete topbar.dataset.clockClip;
  Object.assign(sim, { fitsFrom: 0, nameAt: () => 200, truncated: true, phoneName: 48 });
  sim.measures.length = 0;
  flushRaf();
}

// ================================================================ masaustu: carpan 1'de de 8 basamak, ad esigi 140

test('esikler: ad en az 140 px (masaustu), telefonda 110 px; carpan 1 ile buyutulmus ayni merdiveni kullanir (8)', () => {
  assert.equal(clock.TOPBAR_NAME_MIN_PX, 140);
  assert.equal(clock.TOPBAR_NAME_MIN_PHONE_PX, 110);
  assert.equal(clock.TOPBAR_FIT_MAX, 8);
  assert.equal(clock.TOPBAR_FIT_MAX_SCALED, clock.TOPBAR_FIT_MAX, 'iki ust sinir ayni (geriye uyum icin ad korunur)');
  assert.equal(clock.CLOCK_BAR_MIN_PX, 720);
});

test('carpan 1: tasma suruyorsa merdiven 3te durmaz, 4-8 basamaklarina cikar; hicbiri yetmezse 8 + kirpma', () => {
  reset();
  sim.fitsFrom = 5;
  assert.deepEqual(clock.fitTopbar(), { level: 5, clip: false });
  assert.equal(topbar.dataset.clockFit, '5');
  sim.fitsFrom = 99;
  assert.deepEqual(clock.fitTopbar(), { level: 8, clip: true });
  assert.equal(topbar.dataset.clockFit, '8');
  assert.equal(topbar.dataset.clockClip, '1');
  sim.fitsFrom = 0;
  assert.deepEqual(clock.fitTopbar(), { level: 0, clip: false });
  assert.equal('clockFit' in topbar.dataset, false);
  assert.equal('clockClip' in topbar.dataset, false);
  reset();
});

test('carpan 1: tasma yok ama ad 140 px altinda ve kirpik ise bir sonraki basamak denenir (1280, geri sayim acik)', () => {
  reset();
  // olculen ornek: 1280 px, geri sayim 1:30:00, ad 132 px (basamak 3); basamak 6'da 186 px
  sim.nameAt = (l) => (l >= 6 ? 186 : l >= 3 ? 132 : 90);
  assert.deepEqual(clock.fitTopbar(), { level: 6, clip: false });
  // tam 140 yeter; adin tamami gorunuyorsa genislik sorulmaz
  sim.nameAt = (l) => (l >= 4 ? 140 : 120);
  assert.deepEqual(clock.fitTopbar(), { level: 4, clip: false });
  sim.nameAt = () => 60;
  sim.truncated = false;
  assert.deepEqual(clock.fitTopbar(), { level: 0, clip: false });
  reset();
});

test('masaustu: merdiven adi 110 px ve ustune cikarabiliyorsa ikinci satir yok (oznitelik kalkar)', () => {
  reset();
  html.dataset.nameLine = '1';
  assert.equal(lineOn(), true);
  sim.fitsFrom = 99;
  sim.nameAt = () => 121; // olculen: 720 px, carpan 1, 1:30:00 -> 8 basamakta 121 px
  assert.deepEqual(clock.fitTopbar(), { level: 8, clip: true });
  assert.equal(lineOn(), false);
  reset();
});

test('masaustu son care: 8 basamak da adi 110 px altinda birakirsa ikinci satir, merdiven adsiz ilk satirla yeniden secilir', () => {
  reset();
  globalThis.innerWidth = 760;
  // olculen: 760 px, 1,3, 1:30:00 -> 8 basamakta ad 98 px; ad ilk satirdan cikinca kalan yongalar 2. basamakta sigar
  sim.nameAt = () => 98;
  const plain = Object.getOwnPropertyDescriptor(sessionInfo, 'scrollWidth');
  Object.defineProperty(sessionInfo, 'scrollWidth', { get: () => (lineOn() && level() >= 2 ? 300 : 340), configurable: true });
  try {
    assert.deepEqual(clock.fitTopbar(), { level: 2, clip: false, nameLine: true });
    assert.equal(lineOn(), true);
    assert.equal(topbar.dataset.clockFit, '2');
    assert.equal('clockClip' in topbar.dataset, false);
    // ikinci olcum ayni sonucu verir (salinim yok); once tek satir duzeni denenir
    sim.measures.length = 0;
    assert.deepEqual(clock.fitTopbar(), { level: 2, clip: false, nameLine: true });
    assert.equal(sim.measures[0].line, false, 'ilk olcum ikinci satir kapaliyken');
  } finally {
    Object.defineProperty(sessionInfo, 'scrollWidth', plain);
    reset();
  }
});

// ================================================================ telefon: ad ikinci satira

test('telefon (375): ad tek satirda 110 px altinda ve kirpik -> ikinci satir; yonga basamaklari kalkar', () => {
  reset();
  topbar.dataset.clockFit = '3';
  topbar.dataset.clockClip = '1';
  globalThis.innerWidth = 375;
  sim.phoneName = 48;
  assert.deepEqual(clock.fitTopbar(), { level: 0, clip: false, nameLine: true });
  assert.equal(lineOn(), true);
  assert.equal('clockFit' in topbar.dataset, false);
  assert.equal('clockClip' in topbar.dataset, false);
  reset();
});

test('telefon: karar tek satir duzeninde olculur; ikinci satir acikken yeniden olcum salinmaz', () => {
  reset();
  globalThis.innerWidth = 375;
  sim.phoneName = 48;
  clock.fitTopbar();
  assert.equal(lineOn(), true);
  sim.measures.length = 0;
  // ResizeObserver ikinci satirin actigi boy degisimini bildirir: ayni sonuc, ayni oznitelik
  const ro = observed.resize.find((o) => o.node === topbar);
  assert.ok(ro, 'ResizeObserver #topbar uzerinde (tek gozlemci)');
  ro.fn();
  flushRaf();
  assert.equal(lineOn(), true);
  assert.equal(sim.measures.length, 0, '1. gecis U-1: genislik ve ad ayni, yeniden olcum yok');
  // ad degisince karar yeniden verilir; olcum tek satir duzeninde
  text.textContent = 'Yeni ad';
  ro.fn();
  flushRaf();
  assert.equal(lineOn(), true);
  assert.ok(sim.measures.length >= 1);
  assert.ok(sim.measures.every((m) => m.line === false), 'olcum tek satir duzeninde (oznitelik olcerken kalkik)');
  text.textContent = '';
  reset();
});

test('telefon (1. gecis U-1): her yamada kok ozniteligine dokunulmaz; yalniz genislik, carpan ya da ad degisince olculur', () => {
  reset();
  globalThis.innerWidth = 412;
  sim.phoneName = 48;
  clock.fitTopbar();
  assert.equal(lineOn(), true);
  // kok dataset yazimlari sayilir (her yazim butun belgenin stilini gecersizler, zorunlu yerlesim)
  let writes = 0;
  const real = html.dataset;
  html.dataset = new Proxy(real, {
    set(t, k, v) { writes++; t[k] = v; return true; },
    deleteProperty(t, k) { writes++; delete t[k]; return true; },
  });
  try {
    sim.measures.length = 0;
    const mo = observed.mutation.find((o) => o.node === sessionInfo);
    assert.ok(mo, 'MutationObserver #session-info uzerinde');
    for (let i = 0; i < 20; i++) { mo.fn(); flushRaf(); }
    assert.equal(writes, 0, 'yirmi yamada oznitelik yazimi yok');
    assert.equal(sim.measures.length, 0, 'yirmi yamada olcum yok');
    assert.equal(lineOn(), true);
    // genislik degisti: yeniden karar
    globalThis.innerWidth = 390;
    mo.fn(); flushRaf();
    assert.ok(sim.measures.length >= 1, 'genislik degisince olculur');
    assert.equal(lineOn(), true);
    // carpan degisti: yeniden karar
    sim.measures.length = 0;
    html.setAttribute('data-ui-scale', '1.3');
    real.uiScale = '1.3';
    mo.fn(); flushRaf();
    assert.ok(sim.measures.length >= 1, 'carpan degisince olculur');
    // oznitelik disaridan kalkmissa (or. masaustune gecip donus) karar yeniden verilir
    delete real.uiScale;
    delete real.nameLine;
    sim.measures.length = 0;
    mo.fn(); flushRaf();
    assert.equal(lineOn(), true);
  } finally {
    html.dataset = real;
    reset();
  }
});

test('telefon: ad 110 px ve ustu ya da adin tamami gorunuyorsa ikinci satir yok (delege, kisa ad, genis telefon)', () => {
  reset();
  globalThis.innerWidth = 600;
  sim.phoneName = 110;
  assert.equal(clock.fitTopbar(), null);
  assert.equal(lineOn(), false);
  globalThis.innerWidth = 375;
  sim.phoneName = 70;
  sim.truncated = false;
  assert.equal(clock.fitTopbar(), null);
  assert.equal(lineOn(), false);
  // ad yoksa (giris ekrani, sunum) hicbir sey yapilmaz
  sim.truncated = true;
  name.remove();
  try {
    assert.equal(clock.fitTopbar(), null);
    assert.equal(lineOn(), false);
  } finally {
    sessionInfo.append(name);
    reset();
  }
});

test('telefon: 719 px ikinci satir kurali gecerli, 720 px masaustu merdiveni', () => {
  reset();
  sim.phoneName = 57;
  globalThis.innerWidth = 719;
  assert.deepEqual(clock.fitTopbar(), { level: 0, clip: false, nameLine: true });
  globalThis.innerWidth = 720;
  sim.nameAt = () => 150;
  assert.deepEqual(clock.fitTopbar(), { level: 0, clip: false });
  assert.equal(lineOn(), false);
  reset();
});

// ================================================================ CSS sozlesmesi

test('shell.css: ikinci satir yalniz html[data-name-line="1"] ile; cubuk ve izgara --topbar-h ile birlikte uzar, ad ilk satirin akisindan cikar', () => {
  const css = read('public/css/shell.css');
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => l.includes('data-name-line'));
  assert.ok(rules.length >= 5);
  for (const l of rules) assert.match(l.trim(), /^:root\[data-name-line="1"\]/, 'her kural oznitelikle baslar');
  assert.match(css, /:root\[data-name-line="1"\] \{ --zm-name-line-h: calc\(26px \* var\(--ui-scale, 1\)\); --topbar-h: calc\(56px \+ var\(--zm-name-line-h\)\); \}/);
  // telefon ust cubugu 52 px (base.css 720 px kurali ile ayni medya)
  assert.match(css, /@media \(max-width: 720px\) \{\n {2}:root\[data-name-line="1"\] \{ --topbar-h: calc\(52px \+ var\(--zm-name-line-h\)\); \}\n\}/);
  // ilk satir ayni dikey ortada: ikinci satir alt dolguda
  assert.match(css, /:root\[data-name-line="1"\] #topbar \{ padding-bottom: var\(--zm-name-line-h\); \}/);
  const name = css.match(/:root\[data-name-line="1"\] #topbar \.session-name \{([^}]*)\}/);
  assert.ok(name);
  assert.match(name[1], /position: absolute;/);
  assert.match(name[1], /top: calc\(var\(--topbar-h\) - var\(--zm-name-line-h\)\);/);
  assert.match(name[1], /max-width: none;/);
  // sarma ya da display: contents yok (320 px'te ilk satir sariyordu, olculdu)
  assert.doesNotMatch(rules.join('\n'), /flex-wrap|display: contents/);
  // telefonda geri sayim kutusu ust cubugun altinda: uzayan cubugun da altinda kalir
  assert.match(css, /:root\[data-name-line="1"\] \.tb-clock-pop, :root\[data-name-line="1"\] \.tb-clock-pop\.is-anchored \{ top: calc\(var\(--topbar-h\) \+ 4px\) !important; \}/);
});

test('shell.css: 360 px altinda ad ikinci satirdayken ilk satirin bosluklari daralir (320 px kayit durumu ile Geri Al ust uste biniyordu)', () => {
  const css = read('public/css/shell.css');
  const m = css.match(/@media \(max-width: 359\.98px\) \{\n([^}]*\}[^}]*\})\n\}/);
  assert.ok(m, '360 px alti kurali');
  assert.match(m[1], /:root\[data-name-line="1"\] #topbar \{ gap: 2px; \}/);
  assert.match(m[1], /:root\[data-name-line="1"\] #session-info \{ padding-left: 0; \}/);
  // dokunma hedefleri kuculmez
  assert.doesNotMatch(m[1], /min-width|width:|height:/);
});

test('sessionclock.js: ikinci satir kendi gozlemcisini kurmaz; tek ResizeObserver ve tek MutationObserver', () => {
  const src = read('public/js/sessionclock.js');
  assert.equal((src.match(/new ResizeObserver\(/g) || []).length, 1);
  assert.equal((src.match(/new MutationObserver\(/g) || []).length, 1);
  assert.equal(observed.resize.filter((o) => o.node === topbar).length, 1);
});
