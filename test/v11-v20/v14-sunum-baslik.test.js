// SPEC-v14 bolum 3.1, 3.2, 3.5, 3.6, 3.7: sunum basligi, saat yuvasi, QR paneli, Esc sirasi ve yazdirma iliskisi
// (C kolu). Kurgusal Model BM kriz haritasi oyunu; zararsiz arayuz kodu. Istemci modulleri kucuk bir sahte DOM ile Node'da
// yuklenir (v13-arayuz.test.js kalibi). Tarayicidaki olcumler raporda (docs/denetim/paket1-2026-11-15/uygulama-c.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { qrDecode } from '../yardimcilar/qr-cozucu.js';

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
globalThis.location = { origin: 'http://localhost:3000', hostname: 'localhost', search: '', pathname: '/' };
let infoReply = { lan: ['http://10.0.0.5:3000'] };
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => infoReply });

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
      const v = m[4].startsWith('data-') ? n.dataset[m[4].slice(5)] ?? n.getAttribute(m[4]) : n.getAttribute(m[4]);
      if (v === null || v === undefined) return false;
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
    const props = {};
    this.style = { setProperty: (k, v) => { props[k] = v; }, removeProperty: (k) => { delete props[k]; }, getPropertyValue: (k) => props[k] || '', props };
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.id = '';
    this.html = '';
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
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '' && v !== null && v !== undefined) this.append(new FakeText(v)); }
  set innerHTML(v) { this.html = String(v); this.textContent = String(v).replace(/<[^>]*>/g, ''); }
  get innerHTML() { return this.html; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); } }
  prepend(...nodes) { const list = nodes.filter((n) => n !== null && n !== undefined); for (const n of list) { if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; } this.childNodes.unshift(...list); }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  closest(sel) { for (let x = this; x instanceof FakeEl; x = x.parentNode) if (sel.split(',').some((s) => matchOne(x, s.trim()))) return x; return null; }
  focus() { globalThis.document.activeElement = this; }
  blur() { if (globalThis.document.activeElement === this) globalThis.document.activeElement = globalThis.document.body; }
  get offsetHeight() { return 40; }
  get offsetWidth() { return 300; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  all() { const out = []; const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } }; walk(this); return out; }
  querySelectorAll(sel) { const parts = sel.split(',').map((s) => s.trim()); return this.all().filter((n) => parts.some((p) => matchOne(n, p))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
globalThis.Node = FakeNode;
globalThis.Element = FakeEl;
const body = new FakeEl('body');
const docListeners = [];
globalThis.document = {
  documentElement: new FakeEl('html'),
  body,
  activeElement: null,
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => body.all().find((n) => n.id === id) || null,
  querySelector: (sel) => body.querySelector(sel),
  querySelectorAll: (sel) => body.querySelectorAll(sel),
  addEventListener: (ev, fn, opts) => { docListeners.push({ ev, fn, capture: opts === true || !!(opts && opts.capture) }); },
  removeEventListener: (ev, fn, opts) => {
    const capture = opts === true || !!(opts && opts.capture);
    const i = docListeners.findIndex((l) => l.ev === ev && l.fn === fn && l.capture === capture);
    if (i >= 0) docListeners.splice(i, 1);
  },
};
document.activeElement = body;
const wrap = new FakeEl('div');
wrap.id = 'map-wrap';
body.append(wrap);

// Esc: once yakalama asamasi (present.js), sonra kabarcik (main.js installPresentKeys esdegeri)
function key(k, extra = {}) {
  const e = { key: k, defaultPrevented: false, propagationStopped: false, ...extra };
  e.preventDefault = () => { e.defaultPrevented = true; };
  e.stopPropagation = () => { e.propagationStopped = true; };
  e.stopImmediatePropagation = () => { e.propagationStopped = true; };
  for (const l of docListeners.filter((x) => x.ev === 'keydown' && x.capture)) { l.fn(e); if (e.propagationStopped) return e; }
  for (const l of docListeners.filter((x) => x.ev === 'keydown' && !x.capture)) { if (e.propagationStopped) break; l.fn(e); }
  return e;
}

const i18n = await import('../../shared/i18n.js');
const { store } = await import('../../public/js/store.js');
const slots = await import('../../public/js/present-slots.js');
const present = await import('../../public/js/present.js');
const { presentExitFocus } = await import('../../public/js/shell.js');

function inLang(lang, fn) {
  const prev = i18n.getLang();
  i18n.setLang(lang, { reload: false });
  try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
}

const ADMIN = { id: 'adm', role: 'admin', username: 'masa', displayName: 'Kriz Masası' };
function baseState(extra = {}) {
  return {
    session: { id: 's1', name: 'Güvenlik Konseyi', nameEn: 'Security Council', code: 'ABC123', settings: { gameDate: '2027-01-15', conditions: { time: 'night', weather: 'clear' } } },
    me: ADMIN,
    profiles: [ADMIN],
    bulletins: [],
    ...extra,
  };
}
store.setState(baseState());
present.initPresent({ store });

// main.js renderPresenting ve installPresentKeys esdegeri (o dosya Node'da yuklenmez): odak ve Esc davranisi ayni
// yardimcilarla. present.js dinleyicisi once kaydedildi (main.js'te moduller wireStore'dan once baslatilir).
let presentOpener = null;
const focusLog = [];
store.on('presenting', (on) => {
  let exit = document.getElementById('present-exit');
  if (!on) {
    const target = presentExitFocus({ active: document.activeElement, body: document.body, exitBox: exit, opener: presentOpener, fallback: null });
    if (exit) exit.remove();
    focusLog.push(target);
    if (target) target.focus();
    presentOpener = null;
    return;
  }
  const active = document.activeElement;
  presentOpener = active && active !== document.body ? active : null;
  exit = new FakeEl('div');
  exit.id = 'present-exit';
  const b = new FakeEl('button');
  exit.append(b);
  wrap.append(exit);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || !store.isPresenting()) return;
  if (document.querySelector('.modal-backdrop')) return;
  e.preventDefault();
  store.setPresenting(false);
});

const opener = new FakeEl('button');
opener.id = 'opener';
body.append(opener);
function openPresent() { opener.focus(); store.setPresenting(true); }

// ================================================================ baslik

test('presentHeadParts: ad, tarih ve kosullar; bos ad ve tarihte parcalar yok; EN dilinde kosul adlari', () => {
  const raw = baseState();
  const tr = inLang('tr', () => present.presentHeadParts(raw));
  assert.deepEqual(tr, { name: 'Güvenlik Konseyi', date: '15/01/2027', cond: 'Gece' });
  const en = inLang('en', () => present.presentHeadParts(raw));
  assert.equal(en.name, 'Security Council');
  assert.equal(en.cond, 'Night');
  const empty = present.presentHeadParts({ session: { name: '', settings: {} } });
  assert.deepEqual(empty, { name: '', date: '', cond: '' });
  // tarih yoksa kosullar da yazilmaz (tarih cipi ile ayni)
  assert.equal(present.presentHeadParts({ session: { name: 'X', settings: { conditions: { time: 'night' } } } }).cond, '');
  assert.deepEqual(present.presentHeadParts(null), { name: '', date: '', cond: '' });
});

test('sunum acilinca #present-head: komite adi, tarih, olcek ve QR dugmesi; .zm-noprint; kapaninca DOM\'dan kalkar', () => {
  openPresent();
  const head = document.getElementById('present-head');
  assert.ok(head, 'baslik kuruldu');
  assert.equal(head.parentNode, wrap);
  assert.ok(head.classList.contains('zm-noprint'));
  assert.equal(head.getAttribute('role'), 'region');
  assert.match(head.textContent, /Güvenlik Konseyi/);
  assert.match(head.textContent, /15\/01\/2027/);
  assert.match(head.textContent, /Gece/);
  const radios = head.querySelectorAll('[role="radio"]');
  assert.deepEqual(radios.map((r) => r.textContent), ['1x', '1,5x', '2x']);
  assert.equal(head.querySelector('[role="radiogroup"]').getAttribute('aria-label'), 'Etiket ve ikon boyutu');
  const qr = head.querySelector('.present-qr-btn');
  assert.equal(qr.getAttribute('aria-expanded'), 'false');
  assert.equal(qr.getAttribute('aria-controls'), 'present-qr');
  const panel = document.getElementById('present-qr');
  assert.ok(panel && panel.hidden, 'QR paneli kapali baslar');
  assert.ok(panel.classList.contains('zm-noprint'));
  // denetimler #present-exit disinda (SPEC 3.1)
  const exit = document.getElementById('present-exit');
  assert.equal(exit.contains(qr), false);
  // ad degisince baslik yenilenir
  store.applyPatch({ session: { ...store.raw.session, name: 'Ekonomi Komitesi' } });
  assert.match(document.getElementById('present-head').textContent, /Ekonomi Komitesi/);
  store.setPresenting(false);
  assert.equal(document.getElementById('present-head'), null);
  assert.equal(document.getElementById('present-qr'), null);
  assert.equal(wrap.getAttribute('data-present-scale'), null);
  store.applyPatch({ session: { ...store.raw.session, name: 'Güvenlik Konseyi' } });
});

test('olcek dugmeleri: secim #map-wrap data-present-scale ve tercih olarak yazilir, presentScale olayi yayilir, ok tuslari gezdirir', () => {
  local.removeItem('nomos.presentScale');
  const seen = [];
  const off = store.on('presentScale', (v) => seen.push(v));
  openPresent();
  assert.equal(wrap.getAttribute('data-present-scale'), '1');
  const radios = document.getElementById('present-head').querySelectorAll('[role="radio"]');
  assert.equal(radios[0].getAttribute('aria-checked'), 'true');
  assert.equal(radios[0].getAttribute('tabindex'), '0');
  assert.equal(radios[2].getAttribute('tabindex'), '-1');
  radios[2].listeners.click[0]({ preventDefault() {} });
  assert.equal(wrap.getAttribute('data-present-scale'), '2');
  assert.equal(local.getItem('nomos.presentScale'), '2');
  assert.equal(radios[2].getAttribute('aria-checked'), 'true');
  assert.equal(radios[0].getAttribute('aria-checked'), 'false');
  assert.deepEqual(seen, ['2']);
  // ok tusu: 2x'ten sola 1,5x
  const group = document.getElementById('present-head').querySelector('[role="radiogroup"]');
  radios[2].focus();
  const ev = { key: 'ArrowLeft', target: radios[2], preventDefault() { this.done = true; } };
  group.listeners.keydown[0](ev);
  assert.equal(wrap.getAttribute('data-present-scale'), '1.5');
  assert.equal(document.activeElement, radios[1]);
  assert.ok(ev.done);
  store.setPresenting(false);
  // tercih hatirlanir
  openPresent();
  assert.equal(wrap.getAttribute('data-present-scale'), '1.5');
  store.setPresenting(false);
  off();
  local.removeItem('nomos.presentScale');
});

test('kapanista odak "2x" dugmesindeyse once blur, sonra DOM\'dan kaldirma: odak sunumu acan ogeye doner (govdede kalmaz)', () => {
  openPresent();
  const two = document.getElementById('present-head').querySelectorAll('[role="radio"]')[2];
  two.focus();
  focusLog.length = 0;
  const e = key('Escape');
  assert.equal(store.isPresenting(), false, 'Esc sunumdan cikti');
  assert.ok(e.defaultPrevented);
  assert.equal(focusLog[0], opener, 'presentExitFocus acan ogeyi verdi');
  assert.equal(document.activeElement, opener);
  assert.notEqual(document.activeElement, body);
});

test('kapanista odak QR panelindeyse de acan ogeye doner', async () => {
  openPresent();
  const btn = document.getElementById('present-head').querySelector('.present-qr-btn');
  btn.listeners.click[0]({});
  await wait(5);
  btn.focus();
  focusLog.length = 0;
  key('Escape'); // panel kapanir
  assert.equal(store.isPresenting(), true);
  key('Escape'); // sunum kapanir
  assert.equal(store.isPresenting(), false);
  assert.equal(document.activeElement, opener);
});

// ================================================================ saat yuvasi

test('saat yuvasi: saglayici yokken gizli; sonradan kaydedilen saglayici acik sunumda yuvayi doldurur; mount ve unmount birer kez', () => {
  openPresent();
  const slot = document.getElementById('present-head').querySelector('.present-slot');
  assert.ok(slot, 'yuva var');
  assert.equal(slot.dataset.slot, 'clock');
  assert.equal(slot.hidden, true, 'saglayici yok: gizli');
  const calls = { mount: 0, unmount: 0, el: null };
  slots.registerPresentSlot('clock', {
    mount(el) { calls.mount++; calls.el = el; el.textContent = '09:41'; },
    unmount() { calls.unmount++; },
  });
  assert.equal(calls.mount, 1);
  assert.equal(calls.el, slot);
  assert.equal(slot.hidden, false);
  assert.match(document.getElementById('present-head').textContent, /09:41/);
  // ayni sunumda ikinci baslik yenilemesi yeniden mount etmez
  store.applyPatch({ session: { ...store.raw.session } });
  assert.equal(calls.mount, 1);
  store.setPresenting(false);
  assert.equal(calls.unmount, 1);
  assert.equal(calls.mount, 1);
  // ikinci sunum: kayitli saglayici acilista bir kez daha
  openPresent();
  assert.equal(calls.mount, 2);
  store.setPresenting(false);
  assert.equal(calls.unmount, 2);
  // present.js saat icin setInterval ya da role="timer" kurmaz
  const src = read('public/js/present.js');
  assert.doesNotMatch(src, /setInterval\(/);
  assert.doesNotMatch(src, /role[^\n]{0,8}timer/);
});

// ================================================================ QR paneli

// Paneldeki QR'i bagimsiz cozucuyle (test/qr-cozucu.js, shared/qr.js'i ice aktarmaz) geri okur: sessiz bolge 4 modul.
function decodePanelQr(panel) {
  const box = panel.querySelector('.present-qr-code');
  assert.ok(box, 'panelde QR kutusu var');
  const svg = box.innerHTML;
  const n = Number(/viewBox="0 0 (\d+) \1"/.exec(svg)[1]);
  const d = /<path[^>]* d="([^"]*)"/.exec(svg)[1];
  const size = n - 8;
  const mods = new Uint8Array(size * size);
  for (const m of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) {
    for (let k = 0; k < Number(m[3]); k++) mods[(Number(m[2]) - 4) * size + Number(m[1]) - 4 + k] = 1;
  }
  return qrDecode(mods, size);
}

test('QR paneli: dugme aria-expanded; QR joinInfo ag adresini ve komite kodunu tasir, baska bir sey tasimaz', async () => {
  infoReply = { lan: ['http://10.0.0.5:3000'] };
  openPresent();
  const btn = document.getElementById('present-head').querySelector('.present-qr-btn');
  btn.listeners.click[0]({});
  const panel = document.getElementById('present-qr');
  assert.equal(panel.hidden, false);
  assert.equal(btn.getAttribute('aria-expanded'), 'true');
  await wait(5);
  // birlesik halde qrMarkup gercek QR cizer: not yok, adres yazili, QR cozulunce ayni adres cikar
  assert.doesNotMatch(panel.textContent, /QR hazırlanamadı/);
  assert.match(panel.textContent, /http:\/\/10\.0\.0\.5:3000\/\?code=ABC123/);
  assert.doesNotMatch(panel.textContent, /localhost/);
  let q = decodePanelQr(panel);
  assert.equal(q.ok, true, q.reason);
  assert.equal(q.text, 'http://10.0.0.5:3000/?code=ABC123', 'QR yalniz adres ve komite kodunu tasir');
  assert.equal(panel.querySelector('.present-qr-code').getAttribute('role'), 'img');
  // kod degisince acik panel tazelenir (yazi da QR da)
  store.applyPatch({ session: { ...store.raw.session, code: 'XYZ789' } });
  await wait(5);
  assert.match(panel.textContent, /code=XYZ789/);
  q = decodePanelQr(panel);
  assert.equal(q.text, 'http://10.0.0.5:3000/?code=XYZ789');
  // Esc paneli kapatir, sunum surer
  const e = key('Escape');
  assert.ok(e.defaultPrevented && e.propagationStopped);
  assert.equal(panel.hidden, true);
  assert.equal(btn.getAttribute('aria-expanded'), 'false');
  assert.equal(store.isPresenting(), true);
  store.setPresenting(false);
  // her sunum kapali baslar
  openPresent();
  assert.equal(document.getElementById('present-qr').hidden, true);
  store.setPresenting(false);
  store.applyPatch({ session: { ...store.raw.session, code: 'ABC123' } });
});

test('QR paneli: yalniz bu bilgisayar (local) ise QR yerine iki dilli not', async () => {
  infoReply = { lan: [] };
  openPresent();
  document.getElementById('present-head').querySelector('.present-qr-btn').listeners.click[0]({});
  await wait(5);
  const panel = document.getElementById('present-qr');
  assert.match(panel.textContent, /telefonlar/);
  assert.doesNotMatch(panel.textContent, /QR hazırlanamadı/);
  assert.equal(panel.querySelector('.present-qr-code'), null, 'yalniz bu bilgisayar: QR cizilmez');
  store.setPresenting(false);
  infoReply = { lan: ['http://10.0.0.5:3000'] };
});

test('QR paneli: qrPanelContent <svg ile baslamayan dizgiyi basmaz', () => {
  const ok = present.qrPanelContent({ url: 'http://a/?code=1', show: true, svg: '<svg viewBox="0 0 10 10"></svg>' });
  assert.equal(ok.svg, '<svg viewBox="0 0 10 10"></svg>');
  assert.equal(ok.note, '');
  const bad = present.qrPanelContent({ url: 'http://a/?code=1', show: true, svg: '<img src=x onerror=alert(1)>' });
  assert.equal(bad.svg, '');
  assert.match(bad.note, /QR hazırlanamadı/);
  const local = present.qrPanelContent({ url: 'http://localhost:3000/?code=1', show: false, svg: '<svg></svg>' });
  assert.equal(local.svg, '', 'policy show yanlis: QR cizilmez');
  const en = inLang('en', () => present.qrPanelContent({ url: 'u', show: true, svg: '' }));
  assert.match(en.note, /could not be prepared/);
});

// ================================================================ Esc sirasi ve yazdirma

test('Esc: pencere acikken ve zm-printing varken present.js dokunmaz', async () => {
  openPresent();
  document.getElementById('present-head').querySelector('.present-qr-btn').listeners.click[0]({});
  await wait(5);
  const backdrop = new FakeEl('div');
  backdrop.className = 'modal-backdrop';
  body.append(backdrop);
  let e = key('Escape');
  assert.equal(document.getElementById('present-qr').hidden, false, 'pencere acik: panel kapanmaz');
  assert.equal(e.defaultPrevented, false);
  backdrop.remove();
  body.classList.add('zm-printing');
  e = key('Escape', {});
  // zm-printing: present.js tuketmez (yazdirma kendi Esc'ini isler); burada main.js esdegeri sunumdan cikar
  assert.equal(store.isPresenting(), false);
  body.classList.remove('zm-printing');
});

test('zm-printing varken sunum acilirsa baslik, QR ve serit kurulmaz', () => {
  body.classList.add('zm-printing');
  store.setPresenting(true);
  assert.equal(document.getElementById('present-head'), null);
  assert.equal(document.getElementById('present-qr'), null);
  assert.equal(document.querySelector('.present-strip'), null);
  store.setPresenting(false);
  body.classList.remove('zm-printing');
});

test('Esc baska tus ya da sunum kapali: dokunulmaz', () => {
  const e = key('Escape');
  assert.equal(e.defaultPrevented, false);
  openPresent();
  const k = key('a');
  assert.equal(k.defaultPrevented, false);
  store.setPresenting(false);
});

// ================================================================ fare bostayken soluklasma

test('fare 3 sn hareketsiz: #map-wrap.present-idle; hareket geri getirir; zamanlayici tek setTimeout', async () => {
  present._setIdleMsForTest(30);
  openPresent();
  assert.equal(wrap.classList.contains('present-idle'), false);
  await wait(60);
  assert.equal(wrap.classList.contains('present-idle'), true);
  for (const l of docListeners.filter((x) => x.ev === 'pointermove')) l.fn({});
  assert.equal(wrap.classList.contains('present-idle'), false);
  store.setPresenting(false);
  await wait(60);
  assert.equal(wrap.classList.contains('present-idle'), false, 'kapanista sinif kalkar, zamanlayici durur');
  assert.equal(docListeners.filter((x) => x.ev === 'pointermove').length, 0, 'dinleyici kalkti');
  present._setIdleMsForTest(3000);
  const css = read('public/css/present.css').replace(/\s+/g, ' ');
  // QR paneli ve bilgi kismi soluklasma kuralinin disinda
  const idle = css.match(/#map-wrap\.present-idle [^{]*\{ opacity:[^}]*\}/);
  assert.ok(idle, 'soluklasma kurali');
  assert.doesNotMatch(idle[0], /present-qr\b|present-info|present-title|present-slot/);
  assert.match(idle[0], /present-controls/);
});

// ================================================================ i18n ve sahiplik

test('present.js: her t( cagrisinin iki dolu metni var; Turkce metinlerde Turkce harfler', () => {
  const src = read('public/js/present.js');
  const calls = [...src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'/g)];
  assert.ok(calls.length >= 15, `t cagrisi ${calls.length}`);
  for (const [, tr, en] of calls) { assert.ok(tr.trim() && en.trim(), `${tr} / ${en}`); }
  const bare = [...src.matchAll(/\bt\(\s*'[^']*'\s*\)/g)];
  assert.equal(bare.length, 0, 'tek argumanli t( yok');
  const all = calls.map((c) => c[1]).join(' ');
  assert.match(all, /[ıİşğüöç]/);
  assert.doesNotMatch(all, /Bulten|Baslik|Sunum basligi/);
});

test('main.js: present MODULES satiri yerinde, renderPresenting ve installPresentKeys degismedi', () => {
  const main = read('public/js/main-app.js'); // v19: MODULES main-panels.js, sunum kipi main-app.js
  assert.match(read('public/js/main-panels.js'), /\{ key: 'present', path: '\.\/present\.js', fn: 'initPresent', label: \['Sunum ekranı', 'Presentation screen'\] \},/);
  assert.match(main, /const target = presentExitFocus\(\{ active: document\.activeElement, body: document\.body, exitBox: exit, opener, fallback: userBtn\(\) \}\);/);
  assert.match(main, /if \(e\.key !== 'Escape' \|\| e\.defaultPrevented \|\| !store\.isPresenting\(\)\) return;/);
});
