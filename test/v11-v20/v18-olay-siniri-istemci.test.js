// Nomos: kurgusal Model BM kriz haritasi. SPEC-v18 bolum 4 (K2): olay sikligi sinirinin istemci tarafi. Zararsiz
// arayuz kodu. api.js limit:notice bildirimi (iki dilli, aria-live kokune, 30 sn tekrar bastirma), op() hata kodu
// (U-11), pendingwrites rateLimited yeniden denemesi (K-7: baglanti acikken zamanlayiciyla, err.retryMs) ve GERCEK
// sunucuyla uctan uca: yumusak kademede dusen metin yazimi baglanti kopmadan retryMs + 1 sn icinde sunucuya ulasir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { io as ioc } from 'socket.io-client';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const netFetch = globalThis.fetch;
const memory = new Map([['nomos.lang', 'tr']]);
const storage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => { memory.set(k, String(v)); },
  removeItem: (k) => { memory.delete(k); },
};
globalThis.localStorage = storage;
globalThis.sessionStorage = storage;
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};

// ---------------------------------------------------------------- en kucuk sahte DOM (ui.toast icin)
class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.textContent = String(text); }
}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.className = '';
    this.parentNode = null;
    const cls = new Set();
    this.classList = { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener() {}
  append(...nodes) { for (const n of nodes) { n.parentNode = this; this.children.push(n); } }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this); this.parentNode = null; }
  get textContent() { return this.children.map((c) => c.textContent).join(''); }
}
globalThis.Node = FakeNode;
const toastRoot = new FakeEl('div');
toastRoot.setAttribute('aria-live', 'polite');
globalThis.document = {
  documentElement: new FakeEl('html'),
  body: new FakeEl('body'),
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => (id === 'toast-root' ? toastRoot : null),
  addEventListener() {},
  removeEventListener() {},
};

const i18n = await import('../../shared/i18n.js');
const api = await import('../../public/js/api.js');
const { store } = await import('../../public/js/store.js');
const pw = await import('../../public/js/pendingwrites.js');
const { startServer } = await import('../../server/index.js');
const { LIMIT_TEXTS } = await import('../../server/event-limit.js');
const { kosulBekle } = await import('../yardimcilar/bekle.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Sahte socket.io istemcisi: dinleyicileri saklar, emit'i kaydeder
function fakeIo() {
  const handlers = {};
  const sock = {
    connected: true, emitted: [], io: { opts: {} },
    on(ev, fn) { handlers[ev] = fn; },
    removeAllListeners() {},
    disconnect() { this.connected = false; },
    emit(ev, payload, ack) { this.emitted.push({ ev, payload }); if (typeof ack === 'function' && sock.reply) sock.reply(ev, payload, ack); },
  };
  globalThis.io = (o) => { sock.auth = o.auth; return sock; };
  return { sock, handlers };
}
const toasts = () => toastRoot.children.map((n) => ({ text: n.children[0].textContent, cls: n.className, role: n.getAttribute('role') }));

// ---------------------------------------------------------------- api.js

test('api: limit:notice iki dilli uyari bildirimi gosterir (status, aria-live kok); yumusak 30 sn icinde tekrarlanmaz, sert her seferinde', async () => {
  const { handlers } = fakeIo();
  const seen = [];
  const off = store.on('limitNotice', (d) => seen.push(d));
  try {
    api.connectSocket('jeton-limit-0123456789');
    assert.equal(typeof handlers['limit:notice'], 'function', 'dinleyici kurulu');
    toastRoot.children = [];
    const [softTr, softEn] = LIMIT_TEXTS.soft;
    handlers['limit:notice']({ level: 'soft', error: softTr, errorEn: softEn, retryMs: 4000 });
    await kosulBekle(() => toastRoot.children.length === 1, { ne: 'yumusak bildirim' });
    assert.deepEqual(toasts()[0], { text: softTr, cls: 'toast warn', role: 'status' }, 'uyari, role status (acil degil)');
    assert.equal(toastRoot.getAttribute('aria-live'), 'polite');
    handlers['limit:notice']({ level: 'soft', error: softTr, errorEn: softEn, retryMs: 4000 });
    await sleep(20);
    assert.equal(toastRoot.children.length, 1, 'ayni sekmede 30 sn icinde ikinci yumusak bildirim yok');
    // sert: Ingilizce arayuzde Ingilizce metin, bastirma yok
    i18n.setLang('en', { reload: false });
    const [hardTr, hardEn] = LIMIT_TEXTS.hard;
    handlers['limit:notice']({ level: 'hard', error: hardTr, errorEn: hardEn, retryMs: 0 });
    await kosulBekle(() => toastRoot.children.length === 2, { ne: 'sert bildirim' });
    assert.equal(toasts()[1].text, hardEn);
    assert.equal(toasts()[1].cls, 'toast warn');
    // sunucu metni yoksa istemcinin kendi iki dilli metni
    handlers['limit:notice']({ level: 'hard' });
    await kosulBekle(() => toastRoot.children.length === 3, { ne: 'yedek metin' });
    assert.match(toasts()[2].text, /connection/i);
    assert.doesNotMatch(toasts()[2].text, /—/);
    assert.deepEqual(seen.map((s) => s.level), ['soft', 'hard', 'hard'], 'store olayi gosterilen her bildirimde');
  } finally {
    i18n.setLang('tr', { reload: false });
    off();
    api.disconnectSocket();
    delete globalThis.io;
    toastRoot.children = [];
  }
});

test('api: op() ret yanitindaki code ve retryMs hataya gecer (U-11); kodsuz retlerde code yok', async () => {
  const { sock } = fakeIo();
  try {
    api.connectSocket('jeton-op-0123456789abc');
    sock.reply = (ev, payload, ack) => {
      if (payload.kind === 'a') ack({ ok: false, code: 'rateLimited', error: LIMIT_TEXTS.rateLimited[0], errorEn: LIMIT_TEXTS.rateLimited[1], retryMs: 3200 });
      else if (payload.kind === 'b') ack({ ok: false, error: 'Geçersiz işlem', errorEn: 'Invalid operation' });
      else ack({ ok: true, data: { x: 1 } });
    };
    await assert.rejects(api.op('a'), (e) => e.code === 'rateLimited' && e.retryMs === 3200 && e.message === LIMIT_TEXTS.rateLimited[0]);
    await assert.rejects(api.op('b'), (e) => e.code === undefined && e.retryMs === undefined && e.message === 'Geçersiz işlem');
    assert.deepEqual(await api.op('c'), { x: 1 });
    assert.equal(pw.isRetryable(await api.op('a').catch((e) => e)), true, 'rateLimited yeniden denenebilir');
  } finally {
    api.disconnectSocket();
    delete globalThis.io;
  }
});

// ---------------------------------------------------------------- pendingwrites

const rateErr = (retryMs) => Object.assign(new Error(LIMIT_TEXTS.rateLimited[0]), { code: 'rateLimited', ...(retryMs === undefined ? {} : { retryMs }) });

test('pendingwrites: rateLimited saklanir ve baglanti acikken err.retryMs sonra zamanlayiciyla yeniden denenir (K-7)', async () => {
  assert.equal(pw.isRetryable(rateErr(100)), true);
  assert.equal(pw.isRetryable(Object.assign(new Error('x'), { code: 'offline' })), true, 'eski kodlar aynen');
  assert.equal(pw.isRetryable(Object.assign(new Error('x'), { code: 'timeout' })), true);
  assert.equal(pw.isRetryable(new Error('reddedildi')), false);
  let server = '';
  const attempts = [];
  let fail = 1;
  const q = pw.createWriteQueue({ isConnected: () => true, delay: 5 });
  q.schedule('k', { value: 'yeni not', read: () => server, send: async (v) => { attempts.push(Date.now()); if (fail-- > 0) throw rateErr(150); server = v; } });
  await kosulBekle(() => attempts.length === 1, { ne: 'ilk deneme' });
  await sleep(10);
  assert.equal(q.isUnsent('k'), true, 'dusen yazim kaybolmadi');
  await sleep(60);
  assert.equal(attempts.length, 1, 'retryMs dolmadan yeniden denenmez');
  await kosulBekle(() => server === 'yeni not', { ne: 'yeniden deneme', ms: 2000 });
  const gap = attempts[1] - attempts[0];
  assert.ok(gap >= 140 && gap <= 1150, `bekleme ${gap} ms (retryMs 150, en cok retryMs + 1 sn)`);
  assert.deepEqual(q.counts(), { waiting: 0, unsent: 0 });
});

test('pendingwrites: retryMs yoksa timeout ile ayni bekleme (delay x 6); baglanti yoksa zamanlayici kurulmaz, yeniden baglantiya kalir', async () => {
  let server = '';
  const attempts = [];
  let fail = 1;
  const q = pw.createWriteQueue({ isConnected: () => true, delay: 20 });
  q.schedule('k', { value: 'v', read: () => server, send: async (v) => { attempts.push(Date.now()); if (fail-- > 0) throw rateErr(); server = v; } });
  await kosulBekle(() => server === 'v', { ne: 'varsayilan bekleme', ms: 2000 });
  assert.ok(attempts[1] - attempts[0] >= 110, `bekleme ${attempts[1] - attempts[0]} ms (delay x 6 = 120)`);
  let connected = true;
  const sent = [];
  const q2 = pw.createWriteQueue({ isConnected: () => connected, delay: 5 });
  q2.schedule('k', { value: 'w', read: () => '', send: async (v) => { sent.push(v); connected = false; throw rateErr(30); } });
  await kosulBekle(() => sent.length === 1, { ne: 'gonderim' });
  await sleep(100);
  assert.equal(sent.length, 1, 'baglanti yokken zamanlayici yok');
  assert.equal(q2.isUnsent('k'), true, 'yeniden baglantida retryAll ile gider');
});

// ---------------------------------------------------------------- gercek sunucuyla uctan uca (K-7)

test('uctan uca: yumusak kademede dusen metin yazimi baglanti kopmadan retryMs + 1 sn icinde sunucuya ulasir', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v18-olay-ist-'));
  const srv = await startServer({
    port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, dataDir,
    eventLimits: { windowMs: 2000, soft: 20, hard: 400, adminSoft: 20, adminHard: 400, log: () => {} },
  });
  const base = `http://127.0.0.1:${srv.port}`;
  const post = async (url, body) => (await netFetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  let sock = null;
  try {
    const created = await post('/api/sessions', { name: 'Yazım', adminUsername: 'masa', adminPassword: 'gizli-sifre-18k2' });
    globalThis.io = (o) => { sock = ioc(base, { ...o, forceNew: true, reconnection: false }); return sock; };
    let connects = 0;
    const offConn = store.on('connection', (c) => { if (c) connects++; });
    api.connectSocket(created.token);
    await kosulBekle(() => sock && sock.connected, { ne: 'baglanti' });
    const layer = (await api.op('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const item = (await api.op('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Not', geometry: { type: 'Point', coordinates: [30, 40] } } })).item;
    const firstId = sock.id;
    let serverVal = '';
    const errs = [];
    let okAt = 0;
    const q = pw.createWriteQueue({ isConnected: () => store.connected, delay: 5 });
    // sel: ayni sekmeden ack'siz olaylar yumusak esigi doldurur
    for (let i = 0; i < 40; i++) api.staffEmit('zzz:sel', { i });
    q.schedule(`item:${item.id}|description`, {
      value: 'yumuşak kademede yazılan not',
      read: () => serverVal,
      send: async (v) => {
        try {
          await api.op('item:update', { id: item.id, patch: { description: v } });
        } catch (e) { errs.push({ code: e.code, retryMs: e.retryMs, at: Date.now() }); throw e; }
        serverVal = v;
        okAt = Date.now();
      },
    });
    await kosulBekle(() => okAt > 0, { ms: 6000, ne: 'yazim sunucuya ulasti' });
    assert.ok(errs.length >= 1 && errs[0].code === 'rateLimited', JSON.stringify(errs));
    assert.ok(errs[0].retryMs >= 1000 && errs[0].retryMs <= 2000, `retryMs ${errs[0].retryMs}`);
    const last = errs.at(-1);
    assert.ok(okAt - last.at <= last.retryMs + 1000, `son retten ${okAt - last.at} ms sonra (retryMs ${last.retryMs})`);
    assert.equal(sock.id, firstId, 'ayni baglanti (kopma yok)');
    assert.equal(connects, 1, 'yeniden baglanma olmadi');
    assert.equal(srv.db.get(created.sessionId).items.find((i) => i.id === item.id).description, 'yumuşak kademede yazılan not');
    assert.equal(srv.eventLimiter.counts().hard, 0);
    offConn();
  } finally {
    api.disconnectSocket();
    delete globalThis.io;
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
