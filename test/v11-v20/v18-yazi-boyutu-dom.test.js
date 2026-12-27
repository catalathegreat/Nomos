// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v18 bolum 6, K4: yazi boyutu penceresi ve
// tek sigdirma dongusu, sahte DOM ile davranis testleri (gercek store.js, ui.js, sessionclock.js ve textsize.js;
// test/v14-saat-istemci.test.js kalibi). Pencere: iki radiogroup, ok tuslari, aninda uygulama, "Varsayilana don",
// sunucuya istek yok. Sigdirma: her carpanda 8 basamak (v19 teknik; eskiden carpan 1'de 3), textsize yalniz ister.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

function memoryStorage() {
  const m = new Map();
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}
const local = memoryStorage();
local.setItem('nomos.lang', 'tr');
globalThis.localStorage = local;
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
// sunucuya giden her yol sayilir: fetch, XHR, sendBeacon, WebSocket (SPEC-v18 8.8)
const network = [];
globalThis.fetch = async (...a) => { network.push(['fetch', a[0]]); return { ok: true, status: 200, json: async () => ({}) }; };
globalThis.XMLHttpRequest = class { open(...a) { network.push(['xhr', a[1]]); } send() {} setRequestHeader() {} };
globalThis.WebSocket = class { constructor(u) { network.push(['ws', u]); } send() {} close() {} };
Object.defineProperty(globalThis, 'navigator', { value: { language: 'tr', sendBeacon: (u) => { network.push(['beacon', u]); return true; } }, configurable: true, writable: true });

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
      contains: (c) => cls.has(c) || String(this.className || '').split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
    this.className = '';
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
  dispatch(ev, extra = {}) {
    const e = { type: ev, target: this, key: '', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...extra };
    for (let x = this; x; x = x.parentNode) for (const fn of [...((x.listeners && x.listeners[ev]) || [])]) fn.call(x, e);
    return e;
  }
  click() { return this.dispatch('click'); }
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); } }
  after(n) { const p = this.parentNode; if (!p) return; if (n.parentNode) n.parentNode.removeChild(n); const i = p.childNodes.indexOf(this); n.parentNode = p; p.childNodes.splice(i + 1, 0, n); }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  replaceChildren(...nodes) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; this.append(...nodes); }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  closest(sel) { for (let x = this; x instanceof FakeEl; x = x.parentNode) if (sel.split(',').some((s) => matchOne(x, s.trim()))) return x; return null; }
  focus() { globalThis.document.activeElement = this; }
  blur() { if (globalThis.document.activeElement === this) globalThis.document.activeElement = globalThis.document.body; }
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
const docListeners = {};
globalThis.document = {
  documentElement: html,
  body,
  activeElement: null,
  visibilityState: 'visible',
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => body.all().find((n) => n.id === id) || null,
  querySelector: (sel) => body.querySelector(sel),
  addEventListener: (ev, fn) => { (docListeners[ev] ||= []).push(fn); },
  removeEventListener: (ev, fn) => { docListeners[ev] = (docListeners[ev] || []).filter((x) => x !== fn); },
};
document.activeElement = body;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

const topbar = new FakeEl('header'); topbar.id = 'topbar';
const sessionInfo = new FakeEl('div'); sessionInfo.id = 'session-info';
const topRight = new FakeEl('div'); topRight.id = 'topbar-right';
topbar.append(sessionInfo, topRight);
const mapWrap = new FakeEl('div'); mapWrap.id = 'map-wrap';
const modalRoot = new FakeEl('div'); modalRoot.id = 'modal-root';
body.append(topbar, mapWrap, modalRoot);

const rafQueue = [];
globalThis.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
const flushRaf = () => { while (rafQueue.length) rafQueue.shift()(); };
const observed = { resize: [], mutation: [] };
globalThis.ResizeObserver = class { constructor(fn) { this.fn = fn; } observe(node) { observed.resize.push({ node, fn: this.fn }); } disconnect() {} };
globalThis.MutationObserver = class { constructor(fn) { this.fn = fn; } observe(node, opts) { observed.mutation.push({ node, fn: this.fn, opts }); } disconnect() {} };

const { store } = await import('../../public/js/store.js');
const clock = await import('../../public/js/sessionclock.js');
const TS = await import('../../public/js/textsize.js');
const AM = await import('../../public/js/account-menu.js');
const i18n = await import('/shared/i18n.js');

const admin = { id: 'p_admin1', role: 'admin', name: 'Kriz Masası' };
const delegate = { id: 'p_del001', role: 'delegate', name: 'Delege' };
function sessionWith(me = admin) {
  store.setState({
    session: { id: 's_test01', name: 'Komite', settings: {}, timer: null },
    me, profiles: [admin, delegate], layers: [], items: [], groups: [], bulletins: [], log: [], online: [],
  });
}
const events = [];
for (const ev of ['labelScale', 'uiScale']) store.on(ev, (v) => events.push([ev, v]));
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

sessionWith();
clock.initSessionClock();
flushRaf();
TS.initTextSize();
const watchersAfterInit = { resize: observed.resize.length, mutation: observed.mutation.length };

// sigdirma olcumu icin sahte ust cubuk: fitsFrom basamagindan itibaren sigar
const name = new FakeEl('span'); name.classList.add('session-name');
const text = new FakeEl('span'); text.classList.add('session-text');
name.append(text);
sessionInfo.append(name);
let fitsFrom = 0;
Object.defineProperty(sessionInfo, 'clientWidth', { get: () => 300, configurable: true });
Object.defineProperty(sessionInfo, 'scrollWidth', { get: () => (Number(topbar.dataset.clockFit || 0) >= fitsFrom ? 300 : 340), configurable: true });
name.getBoundingClientRect = () => ({ width: 200 });
Object.defineProperty(text, 'clientWidth', { get: () => 100, configurable: true });
Object.defineProperty(text, 'scrollWidth', { get: () => 100, configurable: true });

function resetScales() {
  html.removeAttribute('data-ui-scale');
  html.removeAttribute('data-label-scale');
  local.removeItem('nomos.uiScale');
  local.removeItem('nomos.labelScale');
  delete topbar.dataset.clockFit;
  delete topbar.dataset.clockClip;
  flushRaf();
}

// ================================================================ tek sigdirma dongusu

test('initTextSize kendi gozlemcisini kurmaz: gozlemci sayisi sessionclock kurulumundan sonra degismez', () => {
  assert.equal(watchersAfterInit.resize, 1);
  assert.equal(watchersAfterInit.mutation, 1);
  assert.equal(observed.resize[0].node, topbar);
  assert.equal(observed.mutation[0].node, sessionInfo);
});

// v19 teknik (SPEC-v18 10.5): carpan 1'de de ayni 8 basamak (eskiden 3'te kalip kirpiyordu); test/v19-ust-cubuk.test.js
test('carpan 1: ayni 8 basamakli merdiven (sigmazsa 8 + kirpma); ilk sigan basamak secilir', () => {
  resetScales();
  fitsFrom = 9;
  assert.deepEqual(clock.fitTopbar(), { level: 8, clip: true });
  assert.equal(topbar.dataset.clockFit, '8');
  assert.equal(topbar.dataset.clockClip, '1');
  fitsFrom = 2;
  assert.deepEqual(clock.fitTopbar(), { level: 2, clip: false });
  // '1' degeri ozniteligi olsa da carpan 1 sayilir; merdiven ayni
  html.setAttribute('data-ui-scale', '1');
  fitsFrom = 5;
  assert.deepEqual(clock.fitTopbar(), { level: 5, clip: false });
  resetScales();
});

test('carpan 1 degilken ayni dongu 8 basamaga uzar; ilk sigan basamak secilir; dar pencerede (720 alti) dongu yok', () => {
  resetScales();
  html.setAttribute('data-ui-scale', '1.3');
  try {
    fitsFrom = 5;
    assert.deepEqual(clock.fitTopbar(), { level: 5, clip: false });
    assert.equal(topbar.dataset.clockFit, '5');
    fitsFrom = 9;
    assert.deepEqual(clock.fitTopbar(), { level: 8, clip: true });
    assert.equal(topbar.dataset.clockFit, '8');
    assert.equal(topbar.dataset.clockClip, '1');
    fitsFrom = 0;
    assert.deepEqual(clock.fitTopbar(), { level: 0, clip: false });
    assert.equal('clockFit' in topbar.dataset, false);
    html.setAttribute('data-ui-scale', '1.15');
    fitsFrom = 4;
    assert.deepEqual(clock.fitTopbar(), { level: 4, clip: false });
    globalThis.innerWidth = 719;
    assert.equal(clock.fitTopbar(), null);
    assert.equal('clockFit' in topbar.dataset, false);
  } finally {
    globalThis.innerWidth = 1440;
    resetScales();
  }
});

// ================================================================ pencere

const dialog = () => modalRoot.querySelector('.modal');
const groups = () => dialog().querySelectorAll('[role="radiogroup"]');
const radios = (g) => g.querySelectorAll('[role="radio"]');
const checked = (g) => radios(g).filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.dataset.scale);
const footBtn = (label) => dialog().querySelectorAll('button').find((b) => b.textContent === label);
async function closeDialog() {
  const d = dialog();
  if (!d) return;
  footBtn('Kapat').click();
  await wait(0);
}

test('menu satiri: herkes icin (Kriz Masasi, delege, taraf gozu, onizleme) "Yazı boyutu…"; ipucu yalniz varsayilan disinda', async () => {
  resetScales();
  for (const info of [{ admin: true }, { admin: false }, { admin: true, viewing: true }, { admin: false, presenting: false, connected: false }]) {
    const rows = AM.accountMenuRows('view', info).filter((r) => r && r.label === 'Yazı boyutu…');
    assert.equal(rows.length, 1, JSON.stringify(info));
    assert.equal(rows[0].icon, 'label');
    assert.equal(rows[0].hint, undefined);
    assert.match(rows[0].title, /Yalnız bu tarayıcıda/);
  }
  TS.setUiScale('1.15');
  assert.equal(AM.accountMenuRows('view', {}).find((r) => r.label === 'Yazı boyutu…').hint, 'Büyük');
  TS.setLabelScale('1.5');
  assert.equal(AM.accountMenuRows('view', {}).find((r) => r.label === 'Yazı boyutu…').hint, 'Daha büyük');
  resetScales();
  // satir pencereyi acar
  AM.accountMenuRows('view', {}).find((r) => r.label === 'Yazı boyutu…').onClick();
  await wait(5);
  assert.ok(dialog(), 'pencere acildi');
  await closeDialog();
});

test('pencere: iki radiogroup, ucer secenek, tek aria-checked, tek tabindex=0; etiketler ve aciklama', async () => {
  resetScales();
  local.setItem('nomos.labelScale', '1.25');
  html.setAttribute('data-label-scale', '1.25');
  TS.openTextSizeDialog();
  try {
    const d = dialog();
    assert.ok(d);
    assert.equal(d.querySelector('h3').textContent, 'Yazı boyutu');
    const [g1, g2] = groups();
    assert.equal(groups().length, 2);
    for (const g of [g1, g2]) {
      assert.equal(radios(g).length, 3);
      const lab = document.getElementById(g.getAttribute('aria-labelledby'));
      assert.ok(lab, 'aria-labelledby gecerli');
      assert.equal(radios(g).filter((b) => b.getAttribute('tabindex') === '0').length, 1);
    }
    assert.equal(document.getElementById(g1.getAttribute('aria-labelledby')).textContent, 'Arayüz yazısı');
    assert.equal(document.getElementById(g2.getAttribute('aria-labelledby')).textContent, 'Harita etiketleri');
    assert.deepEqual(radios(g1).map((b) => b.textContent), ['Normal', 'Büyük', 'Daha büyük']);
    assert.deepEqual(checked(g1), ['1']);
    assert.deepEqual(checked(g2), ['1.25']);
    assert.equal(radios(g2).find((b) => b.dataset.scale === '1.25').getAttribute('tabindex'), '0');
    const all = d.textContent;
    assert.match(all, /Yalnız bu tarayıcıda geçerlidir/);
    assert.match(all, /Ctrl \+ ya da Cmd \+/);
    assert.match(all, /Sunum kipinde/);
    assert.ok(footBtn('Varsayılana dön'));
    assert.ok(footBtn('Kapat'));
  } finally {
    await closeDialog();
    resetScales();
  }
});

test('secim aninda uygulanir ve saklanir: html ozniteligi, localStorage, store olayi; arayuz secimi sigdirmayi ister', async () => {
  resetScales();
  events.length = 0;
  network.length = 0;
  TS.openTextSizeDialog();
  try {
    const [g1, g2] = groups();
    rafQueue.length = 0;
    radios(g1).find((b) => b.dataset.scale === '1.3').click();
    assert.equal(html.getAttribute('data-ui-scale'), '1.3');
    assert.equal(local.getItem('nomos.uiScale'), '1.3');
    assert.deepEqual(checked(g1), ['1.3']);
    assert.deepEqual(events, [['uiScale', '1.3']]);
    assert.equal(rafQueue.length, 1, 'tek sigdirma istegi (sessionclock dongusu)');
    fitsFrom = 4;
    flushRaf();
    assert.equal(topbar.dataset.clockFit, '4', 'istenen olcum 7 basamakli merdivenle kostu');
    radios(g2).find((b) => b.dataset.scale === '1.5').click();
    assert.equal(html.getAttribute('data-label-scale'), '1.5');
    assert.equal(local.getItem('nomos.labelScale'), '1.5');
    assert.deepEqual(events.at(-1), ['labelScale', '1.5']);
    assert.equal(rafQueue.length, 0, 'etiket secimi ust cubugu olcmez');
    // ayni secime yeniden basmak olay yaymaz
    const n = events.length;
    radios(g2).find((b) => b.dataset.scale === '1.5').click();
    assert.equal(events.length, n);
    // 1'e donus ozniteligi kaldirir (K-5: varsayilanda hicbir etiket kurali eslesmez)
    radios(g2).find((b) => b.dataset.scale === '1').click();
    assert.equal(html.getAttribute('data-label-scale'), null);
    assert.equal(local.getItem('nomos.labelScale'), '1');
    assert.deepEqual(network, [], 'sunucuya istek yok');
  } finally {
    await closeDialog();
    fitsFrom = 0;
    resetScales();
  }
});

test('klavye: ok tuslari secimi gezdirir ve uygular, Home ve End uclara gider, odak secilene tasinir', async () => {
  resetScales();
  TS.openTextSizeDialog();
  try {
    const [g1, g2] = groups();
    let e = radios(g1)[0].dispatch('keydown', { key: 'ArrowRight' });
    assert.ok(e.defaultPrevented);
    assert.equal(html.getAttribute('data-ui-scale'), '1.15');
    assert.equal(document.activeElement, radios(g1)[1]);
    radios(g1)[1].dispatch('keydown', { key: 'ArrowDown' });
    assert.equal(html.getAttribute('data-ui-scale'), '1.3');
    radios(g1)[2].dispatch('keydown', { key: 'ArrowRight' });
    assert.equal(html.getAttribute('data-ui-scale'), '1.3', 'uctan sarmaz');
    radios(g1)[2].dispatch('keydown', { key: 'Home' });
    assert.equal(html.getAttribute('data-ui-scale'), null);
    assert.deepEqual(checked(g1), ['1']);
    radios(g2)[0].dispatch('keydown', { key: 'End' });
    assert.equal(html.getAttribute('data-label-scale'), '1.5');
    radios(g2)[2].dispatch('keydown', { key: 'ArrowLeft' });
    assert.equal(html.getAttribute('data-label-scale'), '1.25');
    assert.equal(radios(g2)[1].getAttribute('tabindex'), '0');
    assert.equal(radios(g2)[2].getAttribute('tabindex'), '-1');
    e = radios(g2)[1].dispatch('keydown', { key: 'a' });
    assert.equal(e.defaultPrevented, false, 'oteki tuslar pencereye kalir');
  } finally {
    await closeDialog();
    resetScales();
  }
});

test('"Varsayılana dön" iki tercihi 1 yapar, oznitelikleri kaldirir, pencere acik kalir', async () => {
  resetScales();
  TS.setUiScale('1.3');
  TS.setLabelScale('1.25');
  TS.openTextSizeDialog();
  try {
    footBtn('Varsayılana dön').click();
    await wait(0);
    assert.ok(dialog(), 'pencere acik');
    assert.equal(html.getAttribute('data-ui-scale'), null);
    assert.equal(html.getAttribute('data-label-scale'), null);
    assert.equal(local.getItem('nomos.uiScale'), '1');
    assert.equal(local.getItem('nomos.labelScale'), '1');
    const [g1, g2] = groups();
    assert.deepEqual(checked(g1), ['1']);
    assert.deepEqual(checked(g2), ['1']);
  } finally {
    await closeDialog();
    resetScales();
  }
});

test('depo kapali: secim o sayfada gecerli, hata gosterilmez', async () => {
  resetScales();
  const saved = globalThis.localStorage;
  globalThis.localStorage = { getItem() { throw new Error('kapali'); }, setItem() { throw new Error('kapali'); }, removeItem() {} };
  try {
    assert.doesNotThrow(() => TS.setUiScale('1.15'));
    assert.equal(html.getAttribute('data-ui-scale'), '1.15');
    assert.deepEqual(TS.currentScales(), { ui: '1.15', label: '1' });
  } finally {
    globalThis.localStorage = saved;
    resetScales();
  }
});

test('EN: pencere ve satir Ingilizce', async () => {
  resetScales();
  i18n.setLang('en', { reload: false });
  try {
    assert.ok(AM.accountMenuRows('view', {}).some((r) => r.label === 'Text size…'));
    TS.openTextSizeDialog();
    assert.equal(dialog().querySelector('h3').textContent, 'Text size');
    const [g1] = groups();
    assert.deepEqual(radios(g1).map((b) => b.textContent), ['Normal', 'Large', 'Larger']);
    assert.match(dialog().textContent, /Ctrl \+ or Cmd \+/);
    assert.ok(dialog().querySelectorAll('button').some((b) => b.textContent === 'Reset to default'));
    dialog().querySelectorAll('button').find((b) => b.textContent === 'Close').click();
    await wait(0);
  } finally {
    i18n.setLang('tr', { reload: false });
    resetScales();
  }
});
