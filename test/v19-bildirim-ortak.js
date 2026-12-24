// Zorby Map: kurgusal Model BM kriz haritasi. v19 bildirim kolu istemci testlerinin ortak sahte ortami (test dosyasi
// degil, yardimci); zararsiz arayuz test kodu. Sahte DOM (v18-panel-sahte-dom.js), sahte Web Audio, sahte Notification,
// sahte service worker kabi ve titresim. Gercek store.js, ui.js, panels/updates.js ve notify.js kullanilir.
import { registerHooks } from 'node:module';
import { installFakeDom, FakeEl } from './v18-panel-sahte-dom.js';

const ROOT = new URL('../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function installNotifyEnv({ secure = true, notification = true, worker = true, vibrate = true, ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0' } = {}) {
  const dom = installFakeDom();
  const { body } = dom;
  const panel = new FakeEl('div');
  panel.id = 'panel-updates';
  const modalRoot = new FakeEl('div');
  modalRoot.id = 'modal-root';
  body.append(panel, modalRoot);
  const doc = globalThis.document;
  const docListeners = {};
  doc.addEventListener = (ev, fn) => { (docListeners[ev] ||= []).push(fn); };
  doc.removeEventListener = (ev, fn) => { docListeners[ev] = (docListeners[ev] || []).filter((x) => x !== fn); };
  const page = { visible: true, focused: true };
  Object.defineProperty(doc, 'visibilityState', { get: () => (page.visible ? 'visible' : 'hidden'), configurable: true });
  Object.defineProperty(doc, 'hidden', { get: () => !page.visible, configurable: true });
  doc.hasFocus = () => page.focused;
  const winListeners = {};
  globalThis.addEventListener = (ev, fn) => { (winListeners[ev] ||= []).push(fn); };
  globalThis.focusCalls = 0;
  globalThis.focus = () => { globalThis.focusCalls++; };
  globalThis.isSecureContext = secure;
  globalThis.location = { ...globalThis.location, protocol: secure ? 'https:' : 'http:', hostname: secure ? 'ornek.trycloudflare.com' : '192.168.1.20' };

  // ---- Web Audio
  const audio = { contexts: [], oscillators: [], resumes: 0 };
  class FakeAudioContext {
    constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = { node: 'out' }; audio.contexts.push(this); }
    resume() { audio.resumes++; if (audio.allowResume !== false) this.state = 'running'; return Promise.resolve(); }
    createOscillator() {
      const o = { type: '', frequency: { value: 0, setValueAtTime(v) { o.frequency.value = v; } }, started: null, connect: (n) => n, start(t) { o.started = t; audio.oscillators.push(o); }, stop() {} };
      return o;
    }
    createGain() {
      const g = { gain: { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} }, connect: (n) => n };
      return g;
    }
  }
  globalThis.AudioContext = FakeAudioContext;
  delete globalThis.webkitAudioContext;

  // ---- Notification
  const notes = { page: [], asked: 0, answer: 'granted' };
  if (notification) {
    globalThis.Notification = class {
      constructor(title, opts) { this.title = title; this.opts = opts; this.closed = false; notes.page.push(this); }
      close() { this.closed = true; }
      static requestPermission() { notes.asked++; globalThis.Notification.permission = notes.answer; return Promise.resolve(notes.answer); }
    };
    globalThis.Notification.permission = 'default';
  } else {
    delete globalThis.Notification;
  }

  // ---- service worker kabi
  const sw = { registered: [], posted: [], regShown: [], listeners: {}, started: 0 };
  const reg = {
    active: { postMessage: (m) => { sw.posted.push(JSON.parse(JSON.stringify(m))); } },
    showNotification: async (title, opts) => { sw.regShown.push({ title, opts }); },
  };
  sw.reg = reg;
  const container = {
    register: async (url, opts) => { sw.registered.push([url, opts]); sw.ready = true; return reg; },
    getRegistration: async () => (sw.ready ? reg : undefined),
    addEventListener: (ev, fn) => { (sw.listeners[ev] ||= []).push(fn); },
    startMessages: () => { sw.started++; },
  };
  const vibs = [];
  const nav = { userAgent: ua, platform: /iPhone/.test(ua) ? 'iPhone' : 'Win32', maxTouchPoints: /iPhone/.test(ua) ? 5 : 0, language: 'tr', userActivation: { hasBeenActive: false } };
  if (worker && secure) nav.serviceWorker = container;
  if (vibrate) nav.vibrate = (p) => { vibs.push(p); return true; };
  // Web Locks (1. gecis A-1): tarayicilarda yalniz guvenli baglantida. ifAvailable anlami: tutulan kilit null verir.
  const held = new Set();
  const locks = {
    held,
    request(name, opts, cb) {
      if (held.has(name)) return Promise.resolve().then(() => cb(null));
      held.add(name);
      return Promise.resolve().then(() => cb({ name })).finally(() => held.delete(name));
    },
  };
  if (secure) nav.locks = locks;
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });

  const fireDoc = (ev, props = {}) => { for (const fn of [...(docListeners[ev] || [])]) fn({ type: ev, target: body, ...props }); };
  const fireWorker = (data) => { for (const fn of sw.listeners.message || []) fn({ data }); };
  return { ...dom, panel, modalRoot, docListeners, winListeners, page, audio, notes, sw, vibs, nav, fireDoc, fireWorker };
}

export const toastTexts = (toasts) => toasts.children.map((n) => n.textContent);
