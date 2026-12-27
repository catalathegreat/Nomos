// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v24 taraf arayuzu testlerinin sahte DOM'u ve soketi
// (test/v24-taraf-arayuz.test.js). Islemler GERCEK sunucu kurallarindan (server/ops.js applyOp) gecer; sahte olan yalniz
// soket ve sayfadir. Dosya adi .test.js ile bitmez.
import { registerHooks } from 'node:module';

export const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const storage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
};
globalThis.localStorage = storage();
globalThis.localStorage.setItem('nomos.lang', 'tr');
globalThis.sessionStorage = storage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.location = { origin: 'http://127.0.0.1:1', hostname: '127.0.0.1', search: '', pathname: '/' };
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });

class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.data = String(text); this.parentNode = null; }
  get textContent() { return this.data; }
}
const camel = (k) => k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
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
      if (v === null || (m[5] !== undefined && v !== m[5])) return false;
    }
  }
  return any;
}
const docListeners = {};
export class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    Object.assign(this, { tagName: String(tag).toUpperCase(), childNodes: [], parentNode: null, attrs: {}, dataset: {}, listeners: {}, hidden: false, disabled: false, checked: false, open: false, tabIndex: 0, id: '', value: '', className: '' });
    this.style = { setProperty(k, v) { this[k] = v; } };
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c),
      contains: (c) => cls.has(c) || String(this.className || '').split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
  }
  get isConnected() { let x = this; while (x.parentNode) x = x.parentNode; return x === globalThis.document.body; }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get lastElementChild() { const c = this.children; return c[c.length - 1] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(v); }
  set innerHTML(v) { this.childNodes = []; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'value' || k === 'id') this[k] = String(v); }
  getAttribute(k) {
    if (k.startsWith('data-')) { const v = this.dataset[camel(k.slice(5))]; return v === undefined ? null : v; }
    return k in this.attrs ? this.attrs[k] : null;
  }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  // kabarcik: ogeden govdeye, keydown ise belgeye
  fire(type, extra = {}) {
    const e = { type, target: this, defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...extra };
    for (let n = this; n && !e.stopped; n = n.parentNode) { e.currentTarget = n; for (const fn of [...(n.listeners[type] || [])]) fn(e); }
    if (type === 'keydown' && !e.stopped) for (const fn of [...(docListeners.keydown || [])]) fn(e);
    return e;
  }
  click() { if (!this.disabled) this.fire('click'); }
  append(...nodes) {
    for (const n of nodes) {
      if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar');
      const x = n instanceof FakeNode ? n : new FakeText(n);
      if (x.parentNode) x.parentNode.removeChild(x);
      x.parentNode = this;
      this.childNodes.push(x);
    }
  }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  matches() { return false; }
  closest(sel) { for (let x = this; x instanceof FakeEl; x = x.parentNode) if (sel.split(',').some((s) => (s.trim() === '[hidden]' ? x.hidden : matchOne(x, s.trim())))) return x; return null; }
  focus() { if (!this.disabled) globalThis.document.activeElement = this; }
  blur() { if (globalThis.document.activeElement === this) globalThis.document.activeElement = globalThis.document.body; }
  select() {}
  scrollIntoView() {}
  getClientRects() { return this.closest('[hidden]') ? [] : [1]; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  get offsetWidth() { return 0; }
  get offsetHeight() { return 0; }
  all() { const out = []; const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } }; walk(this); return out; }
  // yalniz tek oge secicisi (virgullu liste olur, ata secicisi olmaz)
  querySelectorAll(sel) { const parts = sel.split(',').map((s) => s.trim()); return this.all().filter((n) => parts.some((p) => matchOne(n, p))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
globalThis.Node = FakeNode;
globalThis.Element = FakeEl;
globalThis.HTMLInputElement = FakeEl;
export const body = new FakeEl('body');
globalThis.document = {
  documentElement: new FakeEl('html'), body, activeElement: body,
  createElement: (tag) => new FakeEl(tag), createTextNode: (text) => new FakeText(text),
  getElementById: (id) => body.all().find((n) => n.id === id) || null,
  querySelector: (sel) => body.querySelector(sel), querySelectorAll: (sel) => body.querySelectorAll(sel),
  addEventListener: (ev, fn) => { (docListeners[ev] ||= []).push(fn); },
  removeEventListener: (ev, fn) => { docListeners[ev] = (docListeners[ev] || []).filter((x) => x !== fn); },
};
for (const id of ['modal-root', 'toast-root', 'panel-profiles']) { const n = new FakeEl('div'); n.id = id; body.append(n); }
export const byId = (id) => document.getElementById(id);

// ---------------------------------------------------------------- soket ve sunucu kurallari
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

// s oturum, admin Kriz Masasi, calls istemcinin yolladigi islemler, online cevrimici girisler.
// answer(op) -> 'ok' | 'silent' (yazilir, yanit kaybolur) | 'slow' (yazilir, yanit release() ile) | 'refuse' (yazilmaz, ret)
export const W = { s: null, admin: null, calls: [], answer: null, online: [], release: null };
export const sock = {
  connected: true, on() {}, off() {}, io: { on() {}, off() {}, opts: {} }, disconnect() {}, removeAllListeners() {},
  emit(ev, payload, cb) {
    if (ev !== 'op') return;
    W.calls.push(structuredClone(payload));
    const mode = W.answer ? W.answer(payload) : 'ok';
    let out;
    if (mode === 'refuse') out = { ok: false, error: 'koptu', errorEn: 'cut' };
    else {
      try {
        const r = apply(payload);
        sync();
        out = { ok: true, data: r.data };
      } catch (e) { out = { ok: false, error: e.message, errorEn: e.messageEn || e.message }; }
    }
    if (mode === 'silent') return;
    const done = () => cb(out);
    if (mode === 'slow') W.release = done; else queueMicrotask(done);
  },
};
globalThis.io = () => sock;
export const apply = (payload) => applyOp(W.s, W.admin, payload, { passHash: HASH });
export const { store } = await import('../../public/js/store.js');
const api = await import('../../public/js/api.js');
api.connectSocket('jeton');

export function sync() {
  store.setState({ ...filterStateFor(buildFullState(W.s), W.admin), online: W.online });
}
export function world() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  Object.assign(W, { s: newSessionData({ name: 'Taraf', admin }), admin, calls: [], answer: null, online: [], release: null });
  sock.connected = true;
  byId('modal-root').childNodes = [];
  byId('toast-root').childNodes = [];
  for (const n of body.querySelectorAll('.menu-pop')) n.remove();
  document.activeElement = body;
  sync();
  store.setConnected(true);
  store.setViewAs(null);
}
// Hazirlik islemi: istemciden gecmez, calls'a yazilmaz
export function op(kind, payload) {
  const r = apply({ kind, ...payload });
  sync();
  return r.data;
}
