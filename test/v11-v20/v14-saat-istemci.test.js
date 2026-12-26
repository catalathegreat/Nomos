// SPEC-v14 2.3 ve 2.4, kol D2: oturum saati ve geri sayim istemcisi (public/js/sessionclock.js, api.js clockSample).
// Kurgusal Model BM kriz haritasi oyunu; zararsiz arayuz kodu. Saf yardimcilar dogrudan, yonga ve acilir kutu kucuk bir
// sahte DOM ile sinanir (v13-arayuz.test.js kalibi). Tarayicidaki hali raporda (docs/denetim/paket1-2026-11-15/uygulama-d2.md).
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
  return {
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
    this.writes = 0;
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
  set textContent(v) { this.writes++; this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  set innerHTML(v) { this.childNodes = []; const s = String(v).replace(/<[^>]*>/g, ''); if (s) this.append(new FakeText(s)); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); }
  getAttribute(k) {
    if (k in this.attrs) return this.attrs[k];
    // tarayicidaki gibi data-* ozniteligi dataset'ten okunur (offline.js data-zm-write)
    if (k.startsWith('data-')) { const d = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()); return d in this.dataset ? String(this.dataset[d]) : null; }
    return null;
  }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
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
  addEventListener: (ev, fn) => { (docListeners[ev] ||= []).push(fn); },
  removeEventListener: (ev, fn) => { docListeners[ev] = (docListeners[ev] || []).filter((x) => x !== fn); },
};
document.activeElement = body;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

// uygulama kabugu: ust cubuk ve harita kutusu
const topbar = new FakeEl('header'); topbar.id = 'topbar';
const sessionInfo = new FakeEl('div'); sessionInfo.id = 'session-info';
const topRight = new FakeEl('div'); topRight.id = 'topbar-right';
topbar.append(sessionInfo, topRight);
const mapWrap = new FakeEl('div'); mapWrap.id = 'map-wrap';
const toastRoot = new FakeEl('div'); toastRoot.id = 'toast-root';
body.append(topbar, mapWrap, toastRoot);

// v14 kapanis: ust cubuga sigdirmanin (R3-1) DOM tarafi icin sahte kare kuyrugu ve gozlemciler. Modul ilk kurulusta
// (watchTopbar) bunlari gorur; kareler yalniz flushRaf ile isler.
const rafQueue = [];
globalThis.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
const flushRaf = () => { while (rafQueue.length) rafQueue.shift()(); };
const observed = { resize: [], mutation: [] };
globalThis.ResizeObserver = class { constructor(fn) { this.fn = fn; } observe(node) { observed.resize.push({ node, fn: this.fn }); } disconnect() {} };
globalThis.MutationObserver = class { constructor(fn) { this.fn = fn; } observe(node, opts) { observed.mutation.push({ node, fn: this.fn, opts }); } disconnect() {} };

const { store, isMetaPatch } = await import('../../public/js/store.js');
const api = await import('../../public/js/api.js');
const clock = await import('../../public/js/sessionclock.js');
const slots = await import('../../public/js/present-slots.js');

const MIN = 60000;
const T0 = Date.UTC(2026, 10, 15, 11, 5, 0); // sunucu saati: 11:05 UTC (salon UTC+3: 14:05)
const admin = { id: 'p_admin1', role: 'admin', name: 'Kriz Masası' };
const delegate = { id: 'p_del001', role: 'delegate', name: 'Delege' };
function sessionWith(timer, me = admin) {
  store.setState({
    session: { id: 's_test01', name: 'Komite', settings: {}, timer: timer === undefined ? null : timer },
    me, profiles: [admin, delegate], layers: [], items: [], groups: [], bulletins: [], log: [], online: [],
  });
}
const timerAt = (id, minutes, label = 'Kriz güncellemesine', startedAt = T0) => ({ id, label, startedAt, endsAt: startedAt + minutes * MIN, durationMs: minutes * MIN });
const chip = () => document.getElementById('tb-clock');
const float = () => mapWrap.querySelector('.tb-clock-float');
const live = () => document.getElementById('clock-live');

// ================================================================ saf yardimcilar

test('fmtClock: salonun saat dilimi farkiyla SS:DD, gece yarisi donusu ve eksi fark', () => {
  assert.equal(clock.fmtClock(T0, 180), '14:05');
  assert.equal(clock.fmtClock(T0, 0), '11:05');
  assert.equal(clock.fmtClock(Date.UTC(2026, 10, 15, 22, 30), 180), '01:30');
  assert.equal(clock.fmtClock(Date.UTC(2026, 10, 15, 2, 7), -300), '21:07');
  assert.equal(clock.fmtClock(Date.UTC(2026, 10, 15, 4, 0), 330), '09:30');
  assert.equal(clock.fmtClock(NaN, 0), '--:--');
});

test('fmtRemaining: yukari yuvarlanan saniye, 60 dakika ve ustu S:DD:SS, sifir ve eksi 00:00', () => {
  assert.equal(clock.fmtRemaining(10 * MIN), '10:00');
  assert.equal(clock.fmtRemaining(10 * MIN - 1), '10:00');
  assert.equal(clock.fmtRemaining(10 * MIN - 1000), '09:59');
  assert.equal(clock.fmtRemaining(59 * MIN + 59000), '59:59');
  assert.equal(clock.fmtRemaining(60 * MIN), '1:00:00');
  assert.equal(clock.fmtRemaining(65 * MIN + 9000), '1:05:09');
  assert.equal(clock.fmtRemaining(1), '00:01');
  assert.equal(clock.fmtRemaining(0), '00:00');
  assert.equal(clock.fmtRemaining(-5000), '00:00');
  assert.equal(clock.fmtRemaining(NaN), '00:00');
});

test('timerState: none, running, expired (tam sinirda), stale (15 dakika sonra)', () => {
  const tm = timerAt('tm_aaaaaa', 10);
  assert.deepEqual(clock.timerState(null, T0), { kind: 'none', remainingMs: 0 });
  assert.equal(clock.timerState({ id: 'x' }, T0).kind, 'none');
  assert.deepEqual(clock.timerState(tm, T0), { kind: 'running', remainingMs: 10 * MIN });
  assert.equal(clock.timerState(tm, tm.endsAt - 1).kind, 'running');
  assert.deepEqual(clock.timerState(tm, tm.endsAt), { kind: 'expired', remainingMs: 0 });
  assert.equal(clock.timerState(tm, tm.endsAt + 15 * MIN - 1).kind, 'expired');
  assert.equal(clock.timerState(tm, tm.endsAt + 15 * MIN).kind, 'stale');
});

test('clockOffset: en kucuk gecikmeli ornek, 5 sn ustu ve bozuk ornek atilir, ornek yoksa null', () => {
  const a = clock.clockOffset([
    { now: 1000000, tz: 180, p0: 100, p1: 400 },
    { now: 1000500, tz: 180, p0: 700, p1: 760 },
    { now: 1001000, tz: 180, p0: 1200, p1: 1500 },
  ]);
  assert.deepEqual(a, { server: 1000500, perf: 730, rtt: 60, tz: 180 });
  assert.equal(clock.clockOffset([{ now: 5, tz: 0, p0: 0, p1: 6000 }]), null);
  assert.equal(clock.clockOffset([{ now: 'x', tz: 0, p0: 0, p1: 10 }, null, { now: 5, p0: 10, p1: 5 }]), null);
  assert.equal(clock.clockOffset([]), null);
  assert.equal(clock.clockOffset(undefined), null);
  // tz gelmezse yerel fark kullanilir
  const b = clock.clockOffset([{ now: 9, p0: 0, p1: 2 }]);
  assert.equal(b.tz, -new Date(9).getTimezoneOffset());
});

test('nextTickDelay: geri sayimda bitise hizali bir sonraki saniye, yalniz saatte bir sonraki dakika sinirina', () => {
  // bitis 250 ms evresinde: simdi ...000 ise ilk saniye siniri 250 ms sonra
  assert.equal(clock.nextTickDelay(T0, true, T0 + 10 * MIN + 250), 250);
  assert.equal(clock.nextTickDelay(T0 + 250, true, T0 + 10 * MIN + 250), 1000);
  assert.equal(clock.nextTickDelay(T0 + 900, true, T0 + 10 * MIN), 100);
  // dakika siniri saniye sinirindan once gelirse o (saat rakami gec kalmasin)
  assert.equal(clock.nextTickDelay(T0 + 59900, true, T0 + 10 * MIN + 500), 100);
  // yalniz saat: bir sonraki dakika
  assert.equal(clock.nextTickDelay(T0, false), 60000);
  assert.equal(clock.nextTickDelay(T0 + 59000, false), 1000);
  for (const n of [0, 1, 999, 59999, 123456789]) {
    const d = clock.nextTickDelay(n, true, 777);
    assert.ok(d > 0 && d <= 1000, `${n}: ${d}`);
  }
});

test('parseMinutes: yalniz 1 ile ust sinir arasinda tam sayi', () => {
  assert.equal(clock.parseMinutes('10', 180), 10);
  assert.equal(clock.parseMinutes(' 7 ', 180), 7);
  assert.equal(clock.parseMinutes('180', 180), 180);
  for (const bad of ['0', '181', '1.5', '1,5', 'abc', '', '-3', '1e2']) assert.equal(clock.parseMinutes(bad, 180), null, bad);
});

test('ClockAnnouncer: acilista dolmus olan duyurulmaz; kuruldu, doldu (bir kez), durduruldu; uzatip yeniden dolunca yeniden', () => {
  const tm = timerAt('tm_bbbbbb', 1);
  // sayfa acilisinda zaten dolmus: duyuru yok
  let an = new clock.ClockAnnouncer();
  assert.equal(an.observe(tm, tm.endsAt + 5000), '');
  assert.equal(an.observe(tm, tm.endsAt + 6000), '');
  // acilista calisiyor: kuruldu duyurulmaz (zaten vardi), dolunca bir kez
  an = new clock.ClockAnnouncer();
  assert.equal(an.observe(tm, T0), '');
  assert.equal(an.observe(tm, tm.endsAt - 1000), '');
  assert.equal(an.observe(tm, tm.endsAt + 5), 'Süre doldu: Kriz güncellemesine');
  assert.equal(an.observe(tm, tm.endsAt + 1005), '');
  // uzatma: ayni id, yeni bitis. Uzatma duyurulmaz, yeniden dolunca duyurulur
  const ext = { ...tm, startedAt: tm.endsAt + 2000, endsAt: tm.endsAt + 2000 + MIN };
  assert.equal(an.observe(ext, tm.endsAt + 2000), '');
  assert.equal(an.observe(ext, ext.endsAt + 1), 'Süre doldu: Kriz güncellemesine');
  // durduruldu
  assert.equal(an.observe(null, ext.endsAt + 2000), 'Geri sayım durduruldu');
  assert.equal(an.observe(null, ext.endsAt + 3000), '');
  // yeni kurulum (bos etiket varsayilan metni alir)
  const fresh = { ...timerAt('tm_cccccc', 10, ''), startedAt: T0 + 5 * MIN, endsAt: T0 + 15 * MIN };
  assert.equal(an.observe(fresh, T0 + 5 * MIN), 'Geri sayım başladı: Geri sayım, 10 dakika');
  assert.equal(an.observe(fresh, T0 + 5 * MIN + 1000), '');
  // ilk gozlem bos oturum, sonra kurulum: duyurulur
  an = new clock.ClockAnnouncer();
  assert.equal(an.observe(null, T0), '');
  assert.equal(an.observe(tm, T0), 'Geri sayım başladı: Kriz güncellemesine, 1 dakika');
});

test('clockSrText: dakikada bir degisen gorunmez metin', () => {
  const tm = timerAt('tm_dddddd', 10);
  assert.equal(clock.clockSrText(T0, 180, null, false), 'Saat 14:05.');
  assert.equal(clock.clockSrText(T0, 180, tm, false), 'Saat 14:05. Kriz güncellemesine: 10 dakika kaldı.');
  assert.equal(clock.clockSrText(T0 + 9 * MIN + 30000, 180, tm, false), 'Saat 14:14. Kriz güncellemesine: 1 dakika kaldı.');
  assert.equal(clock.clockSrText(tm.endsAt + 1000, 180, tm, false), 'Saat 14:15. Kriz güncellemesine: süre doldu.');
  // stale: delege yalniz saati duyar, Kriz Masasi "doldu"yu
  assert.equal(clock.clockSrText(tm.endsAt + 20 * MIN, 180, tm, false), 'Saat 14:35.');
  assert.equal(clock.clockSrText(tm.endsAt + 20 * MIN, 180, tm, true), 'Saat 14:35. Kriz güncellemesine: süre doldu.');
});

// ================================================================ api.js clockSample

test('clockSample: soket yokken offline hatasi; yanit { now, tz, p0, p1 }; yanit gelmezse zaman asimi', async () => {
  await assert.rejects(api.clockSample(), (e) => e.code === 'offline');
  let answer = true;
  const asked = [];
  globalThis.io = () => {
    const sock = {
      connected: true, auth: {}, io: { opts: {} },
      on() { return sock; },
      emit(ev, ack) { asked.push(ev); if (ev === 'clock' && answer) setTimeout(() => ack({ now: 123456, tz: 180 }), 5); },
      removeAllListeners() {}, disconnect() { sock.connected = false; },
    };
    return sock;
  };
  api.connectSocket('jeton');
  const s = await api.clockSample();
  assert.equal(s.now, 123456);
  assert.equal(s.tz, 180);
  assert.ok(Number.isFinite(s.p0) && s.p1 >= s.p0);
  assert.deepEqual(asked, ['clock']);
  answer = false;
  await assert.rejects(api.clockSample({ timeoutMs: 30 }), (e) => e.code === 'timeout');
  api.disconnectSocket();
});

// ================================================================ yonga, yuzen yonga, sunum yuvasi

test('init: #tb-clock #session-info ardina; delegede duz metin, Kriz Masasinda dugme; geri sayim yokken yuzen yonga yok', () => {
  clock.setClockAnchor({ server: T0, perf: performance.now(), tz: 180 });
  sessionWith(null, delegate);
  clock.initSessionClock();
  clock.initSessionClock(); // ikinci cagri ikinci yonga kurmaz
  assert.equal(topbar.children.filter((n) => n.id === 'tb-clock').length, 1);
  assert.equal(topbar.children.indexOf(chip()), topbar.children.indexOf(sessionInfo) + 1);
  clock.stepClock(T0);
  assert.equal(chip().querySelector('button'), null);
  assert.ok(chip().querySelector('.tb-clock'));
  assert.equal(chip().querySelector('.tb-clock').tagName, 'SPAN');
  assert.equal(chip().querySelector('.tb-clock-time').textContent, '14:05');
  assert.equal(chip().querySelector('.tb-clock-time').getAttribute('aria-hidden'), 'true');
  assert.equal(chip().querySelector('.sr-only').textContent, 'Saat 14:05.');
  assert.equal(float().hidden, true, 'geri sayim yokken telefonda hicbir sey yok');
  assert.ok(float().classList.contains('zm-noprint'));
  assert.ok(live(), 'tek canli bolge');
  assert.equal(document.body.querySelectorAll('#clock-live').length, 1);
  assert.equal(live().getAttribute('role'), 'status');
  assert.equal(document.body.all().some((n) => n.getAttribute('role') === 'timer'), false);

  sessionWith(null, admin);
  clock.stepClock(T0);
  const btn = chip().querySelector('.tb-clock');
  assert.equal(btn.tagName, 'BUTTON');
  assert.equal(btn.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(btn.getAttribute('aria-expanded'), 'false');
});

test('geri sayim yamasi meta sayilir ama yonga guncellenir (d.full || d.session); saniye adiminda yalniz degisen dugum yazilir', () => {
  sessionWith(null, delegate);
  clock.stepClock(T0);
  const tm = timerAt('tm_eeeeee', 10);
  store.applyPatch({ rev: 3, session: { timer: tm, rev: 3 } });
  clock.stepClock(T0);
  const left = chip().querySelector('.tb-clock-left');
  const time = chip().querySelector('.tb-clock-time');
  assert.ok(left, 'geri sayim gorundu');
  assert.equal(left.textContent, '10:00');
  assert.equal(chip().querySelector('.tb-clock-label').textContent, 'Kriz güncellemesine');
  assert.equal(float().hidden, false);
  assert.equal(float().querySelector('.tb-clock-left').textContent, '10:00');
  const tw = time.writes;
  const lw = left.writes;
  const sr = chip().querySelector('.sr-only');
  const sw = sr.writes;
  clock.stepClock(T0 + 1000);
  assert.equal(chip().querySelector('.tb-clock-left'), left, 'dugum kimligi ayni');
  assert.equal(left.textContent, '09:59');
  assert.equal(left.writes, lw + 1);
  assert.equal(time.writes, tw, 'saat degismedi, yazilmadi');
  assert.equal(sr.writes, sw, 'gorunmez metin dakikada bir');
  assert.equal(left.getAttribute('aria-hidden'), 'true');
  // durdurma: anahtar null gelir, yonga ve yuzen yonga geri sayimi birakir
  store.applyPatch({ rev: 4, session: { timer: null, rev: 4 } });
  clock.stepClock(T0 + 2000);
  assert.equal(chip().querySelector('.tb-clock-left'), null);
  assert.equal(float().hidden, true);
  assert.equal(live().textContent, 'Geri sayım durduruldu');
});

test('sifir ani: ters renk sinifi ve "Süre doldu"; 15 dakika sonra delege yalniz saate, Kriz Masasi "doldu"da kalir', () => {
  const tm = timerAt('tm_ffffff', 1);
  sessionWith(tm, delegate);
  clock.stepClock(T0 + 30000);
  clock.stepClock(tm.endsAt + 3);
  const c = chip().querySelector('.tb-clock');
  assert.ok(c.classList.contains('expired'));
  assert.equal(chip().querySelector('.tb-clock-left').textContent, 'Süre doldu');
  assert.ok(float().querySelector('.tb-clock').classList.contains('expired'));
  assert.equal(live().textContent, 'Süre doldu: Kriz güncellemesine');
  clock.stepClock(tm.endsAt + 15 * MIN + 10);
  assert.equal(chip().querySelector('.tb-clock-left'), null, 'delege: yalniz saat');
  assert.equal(float().hidden, true);
  sessionWith(tm, admin);
  clock.stepClock(tm.endsAt + 15 * MIN + 20);
  assert.equal(chip().querySelector('.tb-clock-left').textContent, 'Süre doldu', 'Kriz Masasi kaldirabilsin diye kalir');
  assert.equal(float().hidden, false);
});

test('sunum yuvasi: registerPresentSlot("clock") kayitli; mount yuvayi doldurur, unmount bosaltir; sunumda stale yalniz saat', () => {
  const slot = slots.presentSlot('clock');
  assert.ok(slot, 'saglayici kayitli');
  const tm = timerAt('tm_gggggg', 10);
  sessionWith(tm, admin);
  const host = new FakeEl('div');
  body.append(host);
  slot.mount(host);
  clock.stepClock(T0);
  assert.equal(host.querySelector('.tb-clock-left').textContent, '10:00');
  assert.equal(host.querySelector('.tb-clock-time').textContent, '14:05');
  assert.equal(host.querySelector('button'), null, 'sunumda dugme yok');
  clock.stepClock(tm.endsAt + 16 * MIN);
  assert.equal(host.querySelector('.tb-clock-left'), null, 'sunum herkese acik: 15 dk sonra yalniz saat');
  slot.unmount();
  assert.equal(host.children.length, 0);
  host.remove();
});

// ================================================================ acilir kutu

test('openTimerPanel: delege, taraf gozu ve sunumda hicbir sey yapmaz; Kriz Masasinda kutu acilir, Esc kapatir', () => {
  sessionWith(null, delegate);
  clock.openTimerPanel();
  assert.equal(document.body.querySelector('.tb-clock-pop'), null);
  sessionWith(null, admin);
  store.setViewAs(delegate.id);
  clock.openTimerPanel();
  assert.equal(document.body.querySelector('.tb-clock-pop'), null, 'taraf gozu');
  store.setViewAs(null);
  store.setPresenting(true);
  clock.openTimerPanel();
  assert.equal(document.body.querySelector('.tb-clock-pop'), null, 'sunum');
  store.setPresenting(false);
  clock.openTimerPanel();
  const pop = document.body.querySelector('.tb-clock-pop');
  assert.ok(pop);
  assert.equal(pop.getAttribute('role'), 'dialog');
  assert.ok(pop.classList.contains('zm-noprint'));
  const text = pop.textContent;
  assert.match(text, /Herkes görür: delegeler ve sunum ekranı\./);
  for (const m of ['5 dk', '10 dk', '15 dk', '20 dk', 'Başlat']) assert.ok(text.includes(m), m);
  const label = pop.querySelector('input.tb-clock-label-in');
  assert.equal(label.getAttribute('maxlength') ?? String(label.maxLength), '80');
  (docListeners.keydown || []).forEach((fn) => fn({ key: 'Escape', stopPropagation() {}, preventDefault() {} }));
  assert.equal(document.body.querySelector('.tb-clock-pop'), null);
});

test('acilir kutu: hazir sure op gonderir; baglanti yokken yazan dugmeler pasif; calisirken +1, +5, Durdur; dolmusken Kaldir', async () => {
  const sent = [];
  globalThis.io = () => {
    const sock = {
      connected: true, auth: {}, io: { opts: {} },
      on() { return sock; },
      emit(ev, payload, ack) {
        if (ev === 'clock') payload({ now: T0, tz: 180 });
        if (ev === 'op') { sent.push(payload); ack({ ok: true, data: {} }); }
      },
      removeAllListeners() {}, disconnect() { sock.connected = false; },
    };
    return sock;
  };
  sessionWith(null, admin);
  api.connectSocket('jeton');
  store.setConnected(true);
  clock.openTimerPanel();
  let pop = document.body.querySelector('.tb-clock-pop');
  pop.querySelector('input.tb-clock-label-in').value = '  Ara  ';
  const btn = (txt) => pop.querySelectorAll('button').find((b) => b.textContent === txt);
  btn('10 dk').listeners.click[0]({ preventDefault() {} });
  await wait(5);
  assert.deepEqual(sent.at(-1), { kind: 'session:timer', action: 'start', minutes: 10, label: 'Ara' });
  // ozel dakika: gecersiz deger istek gondermez, hata gosterir
  const custom = pop.querySelector('input.tb-clock-min');
  custom.value = '0';
  btn('Başlat').listeners.click[0]({ preventDefault() {} });
  await wait(5);
  assert.equal(sent.length, 1);
  assert.equal(pop.querySelector('.tb-clock-err').hidden, false);
  custom.value = '25';
  btn('Başlat').listeners.click[0]({ preventDefault() {} });
  await wait(5);
  assert.equal(sent.at(-1).minutes, 25);
  // baglanti yok: yazan dugmeler pasif ve data-zm-write tasir
  store.setConnected(false);
  const writes = pop.querySelectorAll('button').filter((b) => b.dataset.zmWrite);
  assert.ok(writes.length >= 5);
  assert.ok(writes.every((b) => b.disabled));
  store.setConnected(true);
  assert.ok(writes.every((b) => !b.disabled));
  // calisan geri sayim
  const tm = timerAt('tm_hhhhhh', 10);
  store.applyPatch({ rev: 9, session: { timer: tm } });
  clock.stepClock(T0);
  pop = document.body.querySelector('.tb-clock-pop');
  assert.ok(btn('+1 dk') && btn('+5 dk') && btn('Durdur'), pop.textContent);
  btn('+1 dk').listeners.click[0]({ preventDefault() {} });
  await wait(5);
  assert.deepEqual(sent.at(-1), { kind: 'session:timer', action: 'extend', minutes: 1 });
  btn('Durdur').listeners.click[0]({ preventDefault() {} });
  await wait(5);
  assert.deepEqual(sent.at(-1), { kind: 'session:timer', action: 'stop' });
  // dolmus
  clock.stepClock(tm.endsAt + 1000);
  pop = document.body.querySelector('.tb-clock-pop');
  assert.ok(btn('Kaldır'), pop.textContent);
  assert.match(pop.textContent, /Süre doldu/);
  clock.closeTimerPanel();
  api.disconnectSocket();
});

// ================================================================ kaynak sozlesmeleri

test('kaynak: setInterval yok, role="timer" yok, !d.meta kosulu yok; openTimerPanel disa acik; arayuz metinleri t( ile', () => {
  const src = read('public/js/sessionclock.js');
  assert.doesNotMatch(src, /setInterval/);
  assert.doesNotMatch(src, /role[^\n]{0,6}timer/);
  assert.doesNotMatch(src, /!d\.meta/);
  assert.match(src, /d\.full \|\| d\.session/);
  assert.match(src, /export function openTimerPanel\(/);
  assert.match(src, /registerPresentSlot\('clock'/);
  assert.equal(typeof clock.openTimerPanel, 'function');
  // Turkce harfli tirnakli metin yalniz t( icinde
  for (const line of src.split('\n')) {
    if (/^\s*\/\//.test(line)) continue;
    const m = line.match(/'[^']*[ğüşıöçĞÜŞİÖÇ][^']*'/g) || [];
    for (const s of m) assert.ok(new RegExp(`t\\(\\s*${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(line), `t( disinda: ${s}`);
  }
  const css = read('public/css/shell.css');
  assert.match(css, /#tb-clock/);
  assert.match(css, /\.tb-clock\.is-float/);
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*tb-clock/);
  assert.doesNotMatch(css.slice(css.indexOf('#tb-clock')), /#[0-9a-fA-F]{3,6}\b/, 'sabit renk yok');
  assert.equal(isMetaPatch({ rev: 3, session: { timer: { id: 'tm_abcdef', endsAt: 1 } } }), true);
});

// ================================================================ v14 inceleme duzeltmeleri (docs/denetim/paket1-2026-11-15/v14-duzeltme.md)

test('R4-1: geri sayim yamasi onChange yoluyla yongayi gunceller (stepClock elle cagrilmadan)', () => {
  clock.setClockAnchor({ server: T0, perf: performance.now(), tz: 180 });
  sessionWith(null, delegate);
  assert.equal(chip().querySelector('.tb-clock-left'), null);
  const tm = timerAt('tm_r41aaa', 10, 'Ara', clock.serverNow());
  store.applyPatch({ rev: 5, session: { timer: tm, rev: 5 } });
  const left = chip().querySelector('.tb-clock-left');
  assert.ok(left, 'yalniz geri sayim tasiyan (meta) yama yongaya ulasti');
  assert.match(left.textContent, /^(10:00|09:5\d)$/);
  assert.equal(float().hidden, false);
  store.applyPatch({ rev: 6, session: { timer: null, rev: 6 } });
  assert.equal(chip().querySelector('.tb-clock-left'), null, 'durdurma da elle adim olmadan');
});

test('R4-2: tek zamanlayici zinciri: art arda degisiklik, gorunurluk ve sunum olaylarindan sonra bekleyen tek runStep', () => {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const pending = new Map();
  globalThis.setTimeout = (fn, ms, ...a) => { const id = realSet(() => { pending.delete(id); fn(...a); }, ms); pending.set(id, fn); return id; };
  globalThis.clearTimeout = (id) => { pending.delete(id); realClear(id); };
  try {
    sessionWith(timerAt('tm_r42aaa', 10, 'Ara', clock.serverNow()), admin);
    for (let i = 0; i < 4; i++) store.applyPatch({ session: { timer: timerAt(`tm_r42b${i}x`, 10 + i, 'Ara', clock.serverNow()) } });
    for (let i = 0; i < 3; i++) (docListeners.visibilitychange || []).forEach((fn) => fn());
    store.setPresenting(true);
    store.setPresenting(false);
    const steps = [...pending.values()].filter((f) => f.name === 'runStep');
    assert.equal(steps.length, 1, `bekleyen runStep sayisi ${steps.length}`);
  } finally {
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
  }
});

test('R4-7: kutu kapaninca belge dinleyicileri (pointerdown, keydown) kaldirilir', () => {
  sessionWith(null, admin);
  const kd = () => (docListeners.keydown || []).length;
  const pd = () => (docListeners.pointerdown || []).length;
  const k0 = kd();
  const p0 = pd();
  clock.openTimerPanel();
  assert.ok(document.body.querySelector('.tb-clock-pop'));
  assert.equal(kd(), k0 + 1);
  assert.equal(pd(), p0 + 1);
  clock.closeTimerPanel();
  assert.equal(kd(), k0);
  assert.equal(pd(), p0);
});

test('R4-7: esitleme korumasi: baglanti ve gorunurluk ayni anda esitleme baslatsa da yalniz uc saat ornegi istenir', async () => {
  // onceki testlerden kalan esitleme (soket yokken ilk ornekte biter) once sonlansin
  api.disconnectSocket();
  await wait(600);
  let asked = 0;
  globalThis.io = () => {
    const sock = {
      connected: true, auth: {}, io: { opts: {} },
      on() { return sock; },
      emit(ev, ack) { if (ev === 'clock') { asked++; setTimeout(() => ack({ now: T0, tz: 180 }), 2); } },
      removeAllListeners() {}, disconnect() { sock.connected = false; },
    };
    return sock;
  };
  api.connectSocket('jeton');
  store.setConnected(false);
  store.setConnected(true);
  (docListeners.visibilitychange || []).forEach((fn) => fn());
  (docListeners.visibilitychange || []).forEach((fn) => fn());
  await wait(800);
  assert.equal(asked, 3);
  api.disconnectSocket();
  store.setConnected(false);
});

test('R2-2: acik bir pencere (.modal-backdrop) varken Esc geri sayim kutusuna degil pencereye kalir', () => {
  sessionWith(null, admin);
  clock.openTimerPanel();
  const backdrop = new FakeEl('div');
  backdrop.classList.add('modal-backdrop');
  body.append(backdrop);
  const esc = () => { const e = { key: 'Escape', stopped: false, prevented: false, stopPropagation() { e.stopped = true; }, preventDefault() { e.prevented = true; } }; (docListeners.keydown || []).slice().forEach((fn) => fn(e)); return e; };
  try {
    const e = esc();
    assert.ok(document.body.querySelector('.tb-clock-pop'), 'kutu acik kaldi');
    assert.equal(e.stopped || e.prevented, false, 'olay pencereye birakildi');
  } finally {
    backdrop.remove();
  }
  esc();
  assert.equal(document.body.querySelector('.tb-clock-pop'), null);
});

test('R3-8: odak kutudan cikinca (Tab ya da pencere) kutu kapanir; govdeye duserse yongaya doner; tarayici penceresi odagi kaybi kapatmaz', async () => {
  sessionWith(timerAt('tm_r38aaa', 10, 'Ara', clock.serverNow()), admin);
  const out = new FakeEl('button');
  topRight.append(out);
  clock.openTimerPanel();
  await wait(5);
  let pop = document.body.querySelector('.tb-clock-pop');
  assert.ok(pop.contains(document.activeElement), 'acilista odak kutuda');
  out.focus();
  pop.listeners.focusout[0]({});
  await wait(5);
  assert.equal(document.body.querySelector('.tb-clock-pop'), null, 'Tab ile cikinca kapandi');
  assert.equal(document.activeElement, out, 'odak gittigi yerde kalir');
  // govdeye dusen odak yongaya doner
  clock.openTimerPanel();
  await wait(5);
  pop = document.body.querySelector('.tb-clock-pop');
  document.activeElement = body;
  pop.listeners.focusout[0]({});
  await wait(5);
  assert.equal(document.body.querySelector('.tb-clock-pop'), null);
  assert.ok(chip().contains(document.activeElement), 'odak yongada');
  // tarayici penceresi odagi kaybederse focusout gelir ama activeElement kutuda kalir: kutu acik kalir
  clock.openTimerPanel();
  await wait(5);
  pop = document.body.querySelector('.tb-clock-pop');
  assert.ok(pop.contains(document.activeElement));
  pop.listeners.focusout[0]({});
  await wait(5);
  assert.ok(document.body.querySelector('.tb-clock-pop'));
  // odak yongaya donerse (yonga tiklamasi ac/kapa yapar) focusout kutuyu kapatmaz
  chip().querySelector('.tb-clock').focus();
  pop.listeners.focusout[0]({});
  await wait(5);
  assert.ok(document.body.querySelector('.tb-clock-pop'));
  clock.closeTimerPanel();
  out.remove();
});

test('R3-14: delege yongasinin adi Kriz Masasininkiyle ayni aileden (Oturum saati)', () => {
  sessionWith(null, delegate);
  clock.stepClock(T0);
  assert.match(chip().querySelector('.tb-clock').title, /^Oturum saati \(salonun saati\)/);
  sessionWith(null, admin);
  clock.stepClock(T0);
  assert.match(chip().querySelector('.tb-clock').title, /^Oturum saati ve geri sayım/);
});

test('R3-1: ust cubuga sigdirma: ilk sigan duzey; hicbiri sigmazsa en sikisik duzey ve kirpma; CSS duzeyleri', () => {
  assert.deepEqual(clock.pickFitLevel(() => true), { level: 0, clip: false });
  assert.deepEqual(clock.pickFitLevel((l) => l >= 2), { level: 2, clip: false });
  assert.deepEqual(clock.pickFitLevel(() => false), { level: clock.TOPBAR_FIT_MAX, clip: true });
  const seen = [];
  clock.pickFitLevel((l) => { seen.push(l); return l === 1; });
  assert.deepEqual(seen, [0, 1], 'sigan duzeyde durur');
  // v19 teknik: esik 120'den 140 px'e (SPEC-v18 10.5; test/v19-ust-cubuk.test.js)
  assert.equal(clock.TOPBAR_NAME_MIN_PX, 140);
  const css = read('public/css/shell.css');
  assert.match(css, /#topbar:is\(\[data-clock-fit="1"\], \[data-clock-fit="2"\], \[data-clock-fit="3"\]\) #tb-clock \.tb-clock-label \{ display: none; \}/);
  assert.match(css, /\.save-status:not\(\.offline\) \.save-text/, 'baglanti yok yazisi gizlenmez');
  assert.match(css, /#topbar\[data-clock-clip="1"\] #session-info \{ overflow: hidden; \}/);
  const src = read('public/js/sessionclock.js');
  assert.match(src, /new ResizeObserver\(scheduleFit\)/);
  assert.match(src, /new MutationObserver\(scheduleFit\)/);
});

test('R3-13: dolmus yongada "Süre doldu" es aralikli yazi tipiyle yazilmaz', () => {
  const css = read('public/css/shell.css');
  assert.match(css, /\.tb-clock\.expired \.tb-clock-left \{ font-family: var\(--font-ui\); \}/);
});

// ---------------------------------------------------------------- v14 kapanis (docs/denetim/paket1-2026-11-15/README.md)
// Son dogrulamanin (v14-son-dogrulama.md) yeni bulgulari Y-1, Y-2 ve testsiz kalan R3-1 DOM tarafi (F19-F21).

test('kapanis Y-1: kutunun odaklanamayan yerine tiklamak kutuyu kapatmaz; kutu tabindex -1 tasir', async () => {
  sessionWith(timerAt('tm_y1aaaa', 10, 'Ara', clock.serverNow()), admin);
  clock.openTimerPanel();
  await wait(5);
  const pop = document.body.querySelector('.tb-clock-pop');
  assert.equal(pop.getAttribute('tabindex'), '-1', 'tiklama odagi kutunun kendisine verir');
  const title = pop.querySelector('.tb-clock-pop-title');
  assert.ok(title);
  // odak kutuya gitmeyen tarayici: odaklanamayan basliga basilinca odak govdeye duser
  (docListeners.pointerdown || []).slice().forEach((fn) => fn({ target: title }));
  document.activeElement = body;
  pop.listeners.focusout[0]({});
  await wait(5);
  assert.ok(document.body.querySelector('.tb-clock-pop'), 'kutu acik kaldi');
  clock.closeTimerPanel();
  // isaretci izi yeni acilan kutuya tasinmaz: govdeye dusen odak (son dugmeden Tab) yine kapatir
  clock.openTimerPanel();
  await wait(5);
  const again = document.body.querySelector('.tb-clock-pop');
  document.activeElement = body;
  again.listeners.focusout[0]({});
  await wait(5);
  assert.equal(document.body.querySelector('.tb-clock-pop'), null);
});

test('kapanis Y-2: kutu data-focus-return ile yonga kabini gosterir; ui.focusReturnTarget kapanan kutunun yerine yongayi bulur', async () => {
  const ui = await import('../../public/js/ui.js');
  sessionWith(timerAt('tm_y2aaaa', 10, 'Ara', clock.serverNow()), admin);
  clock.openTimerPanel();
  await wait(5);
  const pop = document.body.querySelector('.tb-clock-pop');
  const inner = document.activeElement;
  assert.ok(pop.contains(inner));
  const id = ui.focusReturnId(inner);
  assert.equal(id, 'tb-clock');
  clock.closeTimerPanel();
  assert.equal(inner.isConnected, false);
  assert.equal(ui.focusReturnTarget(id), chip().querySelector('.tb-clock'), 'ust cubuktaki yonga dugmesi');
  // kutunun disindaki oge icin donus kabi yok; bozuk ya da bilinmeyen kimlik hicbir yere goturmez
  assert.equal(ui.focusReturnId(chip().querySelector('.tb-clock')), '');
  assert.equal(ui.focusReturnId(null), '');
  assert.equal(ui.focusReturnTarget('yok-boyle-kap'), null);
  assert.equal(ui.focusReturnTarget(''), null);
  // delege yongasi dugme degildir: donus hedefi olmaz
  sessionWith(timerAt('tm_y2bbbb', 10, 'Ara', clock.serverNow()), delegate);
  clock.stepClock(clock.serverNow());
  assert.equal(ui.focusReturnTarget('tb-clock'), null);
  // yuzen yonga kabinin da kimligi var (telefonda kutu oradan acilir)
  assert.equal(float().id, 'tb-clock-float');
});

test('kapanis R3-1: fitTopbar olcerek duzey secer, ad esigini uygular; yonga yeniden kurulunca ve gozlemciler tetiklenince yeniden olcer', () => {
  sessionWith(timerAt('tm_fit001', 75, 'Uzun bir etiket', clock.serverNow()), admin);
  clock.stepClock(clock.serverNow());
  flushRaf();
  const name = new FakeEl('span'); name.classList.add('session-name');
  const text = new FakeEl('span'); text.classList.add('session-text');
  name.append(text);
  sessionInfo.append(name);
  let fitsFrom = 2;
  let nameWidth = 200;
  let truncated = false;
  Object.defineProperty(sessionInfo, 'clientWidth', { get: () => 300, configurable: true });
  Object.defineProperty(sessionInfo, 'scrollWidth', { get: () => (Number(topbar.dataset.clockFit || 0) >= fitsFrom ? 300 : 340), configurable: true });
  name.getBoundingClientRect = () => ({ width: nameWidth });
  Object.defineProperty(text, 'clientWidth', { get: () => 100, configurable: true });
  Object.defineProperty(text, 'scrollWidth', { get: () => (truncated ? 180 : 100), configurable: true });
  try {
    assert.deepEqual(clock.fitTopbar(), { level: 2, clip: false });
    assert.equal(topbar.dataset.clockFit, '2');
    assert.equal('clockClip' in topbar.dataset, false);
    fitsFrom = 0;
    assert.deepEqual(clock.fitTopbar(), { level: 0, clip: false });
    assert.equal('clockFit' in topbar.dataset, false, 'sigiyorsa sikistirma yok');
    // v19 teknik: carpan 1'de de merdiven 8 basamak (test/v19-ust-cubuk.test.js)
    fitsFrom = 9;
    assert.deepEqual(clock.fitTopbar(), { level: clock.TOPBAR_FIT_MAX, clip: true });
    assert.equal(topbar.dataset.clockFit, String(clock.TOPBAR_FIT_MAX));
    assert.equal(topbar.dataset.clockClip, '1');
    // ad esigi: tasma yok ama ad esigin altinda ve kirpik ise sigmis sayilmaz; adin tamami gorunuyorsa sayilir
    fitsFrom = 0;
    nameWidth = 60; truncated = true;
    // v19 teknik: 8 basamak da adi 110 px'e cikaramazsa ad ikinci satira iner (test/v19-ust-cubuk.test.js)
    assert.deepEqual(clock.fitTopbar(), { level: clock.TOPBAR_FIT_MAX, clip: true, nameLine: true });
    assert.equal(document.documentElement.dataset.nameLine, '1');
    truncated = false;
    assert.deepEqual(clock.fitTopbar(), { level: 0, clip: false });
    nameWidth = clock.TOPBAR_NAME_MIN_PX; truncated = true;
    assert.deepEqual(clock.fitTopbar(), { level: 0, clip: false });
    assert.equal('clockClip' in topbar.dataset, false);
    // gozlemciler: ust cubugun boyu ve #session-info icerigi izlenir; art arda tetik tek karede birlesir
    const ro = observed.resize.find((o) => o.node === topbar);
    const mo = observed.mutation.find((o) => o.node === sessionInfo);
    assert.ok(ro, 'ResizeObserver #topbar uzerinde');
    assert.ok(mo, 'MutationObserver #session-info uzerinde');
    assert.deepEqual(mo.opts, { childList: true, subtree: true, characterData: true });
    nameWidth = 200; truncated = false; fitsFrom = 1;
    ro.fn(); ro.fn(); mo.fn();
    assert.equal(rafQueue.length, 1, 'tek kare');
    flushRaf();
    assert.equal(topbar.dataset.clockFit, '1');
    // yonga yeniden kurulunca (geri sayim durdu) yeniden olculur
    fitsFrom = 3;
    sessionWith(null, admin);
    clock.stepClock(clock.serverNow());
    assert.equal(rafQueue.length, 1, 'yeniden kurulan yonga olcum ister');
    flushRaf();
    assert.equal(topbar.dataset.clockFit, '3');
    // telefonda ust cubukta yonga yok: sikistirma isaretleri kalkar
    globalThis.innerWidth = 390;
    assert.equal(clock.fitTopbar(), null);
    assert.equal('clockFit' in topbar.dataset, false);
    // kapanis karari: esik 720 px. 560-720 arasi dar ust cubukta yonga komite adini 18-65 px'e indiriyordu (olculdu);
    // o aralikta da telefon duzeni gecerli (yonga ust cubukta yok, geri sayim yuzen yongada)
    assert.equal(clock.CLOCK_BAR_MIN_PX, 720);
    globalThis.innerWidth = 719;
    assert.equal(clock.fitTopbar(), null);
    globalThis.innerWidth = 720;
    assert.deepEqual(clock.fitTopbar(), { level: 3, clip: false });
    const css = read('public/css/shell.css');
    assert.match(css, /@media \(max-width: 719\.98px\) \{\n {2}#tb-clock \{ display: none; \}\n {2}#map-wrap > \.tb-clock-float:not\(\[hidden\]\) \{/);
    assert.doesNotMatch(css, /@media \(max-width: 559\.98px\) \{\n {2}#tb-clock \{ display: none; \}/);
  } finally {
    globalThis.innerWidth = 1440;
    name.remove();
    delete sessionInfo.clientWidth;
    delete sessionInfo.scrollWidth;
    delete topbar.dataset.clockFit;
    delete topbar.dataset.clockClip;
    flushRaf();
  }
});
