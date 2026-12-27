// Gece denetimi 9 Kas istemci maddeleri (docs/denetim/gece-2026-11-09/KARARLAR.md "Istemci" 1-7, istemci.md;
// rapor docs/build/gece-istemci.md). Kurgusal Model BM kriz haritasi oyunu; savas mekanigi soyut oyun puanidir.
// Istemci modulleri tarayici icin yazilmis: '/shared/...' yolunu proje klasorune ceviren cozumleme kancasi,
// localStorage taslagi ve kucuk bir sahte DOM ile Node'da yuklenir (genel-istemci.test.js ile ayni kalip).
// Leaflet isteyen cizim ve panel kurulumu burada sinanmaz; tarayicida olculdu (rapor).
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

const memory = new Map();
memory.set('nomos.lang', 'tr');
const storage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => { memory.set(k, String(v)); },
  removeItem: (k) => { memory.delete(k); },
};
globalThis.localStorage = storage;
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
let fetchLog = [];
let fetchReply = () => ({ ok: true, status: 200, json: async () => ({}) });
globalThis.fetch = async (url, opts = {}) => { fetchLog.push({ url, opts }); return fetchReply(url, opts); };

// ---------------------------------------------------------------- kucuk sahte DOM (ui.js toast/modal icin)
class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.textContent = String(text); this.parentNode = null; }
}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.disabled = false;
    this.id = '';
    this.className = '';
    this.focusCount = 0;
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
  }
  get isConnected() { return true; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  dispatch(ev, extra = {}) { for (const fn of [...(this.listeners[ev] || [])]) fn({ target: this, currentTarget: this, ...extra }); }
  append(...nodes) {
    for (const n of nodes) {
      n.parentNode = this;
      this.childNodes.push(n);
      if (n instanceof FakeEl) this.children.push(n);
    }
  }
  remove() {
    const p = this.parentNode;
    if (!p) return;
    p.childNodes = p.childNodes.filter((x) => x !== this);
    p.children = p.children.filter((x) => x !== this);
    this.parentNode = null;
  }
  get lastElementChild() { return this.children[this.children.length - 1] || null; }
  querySelectorAll(sel) {
    const tags = sel.split(',').map((s) => s.trim().toUpperCase());
    const out = [];
    const walk = (n) => { for (const c of n.children) { if (tags.includes(c.tagName)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  click() { if (!this.disabled) this.dispatch('click'); }
  focus() { this.focusCount++; globalThis.document.activeElement = this; }
}
globalThis.Node = FakeNode;
const modalRoot = new FakeEl('div');
const toastRoot = new FakeEl('div');
const docListeners = new Map();
globalThis.document = {
  documentElement: new FakeEl('html'),
  body: new FakeEl('body'),
  activeElement: null,
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => (id === 'modal-root' ? modalRoot : id === 'toast-root' ? toastRoot : null),
  addEventListener: (ev, fn) => { if (!docListeners.has(ev)) docListeners.set(ev, []); docListeners.get(ev).push(fn); },
  removeEventListener: (ev, fn) => { docListeners.set(ev, (docListeners.get(ev) || []).filter((x) => x !== fn)); },
};
function pressKey(key, extra = {}) {
  const e = { key, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra };
  for (const fn of [...(docListeners.get('keydown') || [])]) fn(e);
  return e;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const i18n = await import('../../shared/i18n.js');
const ui = await import('../../public/js/ui.js');
const api = await import('../../public/js/api.js');
const storeMod = await import('../../public/js/store.js');
const { store } = storeMod;
const pw = await import('../../public/js/pendingwrites.js');
const shell = await import('../../public/js/shell.js');

// Sahte store: pendingwrites.retryOnReconnect icin olay yayici
function fakeStore() {
  const ls = new Map();
  return {
    connected: false,
    on(ev, fn) { if (!ls.has(ev)) ls.set(ev, new Set()); ls.get(ev).add(fn); return () => ls.get(ev).delete(fn); },
    emit(ev, p) { for (const fn of ls.get(ev) || []) fn(p); },
  };
}
const offlineErr = () => Object.assign(new Error('Sunucuya bağlı değil'), { code: 'offline' });
const timeoutErr = () => Object.assign(new Error('Sunucu yanıt vermedi'), { code: 'timeout' });

// ================================================================ 1. bekleyen yazim kuyrugu (Y1)

test('Y1 kuyruk: baglanti yokken yazilan metin kaybolmaz, baglanti gelince gonderilir', async () => {
  let connected = false;
  let server = 'eski';
  const sent = [];
  const counts = [];
  const q = pw.createWriteQueue({ isConnected: () => connected, onChange: (c) => counts.push(c), delay: 5 });
  q.schedule('item:a|description', { value: 'cevrimdisi not', read: () => server, send: async (v) => { sent.push(v); server = v; } });
  assert.equal(q.pendingValue('item:a|description'), 'cevrimdisi not', 'kutu bekleyen degeri gosterir');
  await sleep(20);
  assert.equal(sent.length, 0, 'baglanti yokken op denenmez');
  assert.equal(q.isUnsent('item:a|description'), true, 'yazim gonderilmedi olarak saklanir');
  assert.deepEqual(q.counts(), { waiting: 0, unsent: 1 });
  // blur -> flush: baglanti hala yok, yazim silinmez (eski hata: zamanlayici ateslenince yazim kayboluyordu)
  await q.flush('item:a|description');
  assert.equal(q.isUnsent('item:a|description'), true);
  connected = true;
  await q.retryAll();
  assert.deepEqual(sent, ['cevrimdisi not']);
  assert.equal(server, 'cevrimdisi not');
  assert.deepEqual(q.counts(), { waiting: 0, unsent: 0 });
  assert.deepEqual(counts.at(-1), { waiting: 0, unsent: 0 });
});

test('Y1 kuyruk: op baglanti hatasiyla reddedilirse yazim saklanir (api.js offline kodu)', async () => {
  let server = '';
  const sent = [];
  let fail = true;
  const q = pw.createWriteQueue({ isConnected: () => true, delay: 5 });
  q.schedule('k', { value: 'abc', read: () => server, send: async (v) => { if (fail) throw offlineErr(); sent.push(v); server = v; } });
  await sleep(20);
  assert.equal(q.isUnsent('k'), true);
  fail = false;
  await q.retryAll();
  assert.deepEqual(sent, ['abc']);
});

test('Y1 kuyruk: bu arada baskasi degistirdiyse uzerine yazilmaz, cakisma bildirilir', async () => {
  let connected = false;
  let server = 'ilk';
  const sent = [];
  const conflicts = [];
  const q = pw.createWriteQueue({ isConnected: () => connected, onConflict: (e, srv, why) => conflicts.push({ value: e.value, srv, why, label: e.label }), delay: 5 });
  q.schedule('k', { value: 'benim', read: () => server, send: async (v) => { sent.push(v); }, label: 'Açıklama' });
  await sleep(20);
  server = 'baskasinin'; // yeniden baglanti tam durumu baska bir degisiklik getirdi
  connected = true;
  await q.retryAll();
  assert.deepEqual(sent, [], 'sunucudaki baska deger ezilmez');
  assert.deepEqual(conflicts, [{ value: 'benim', srv: 'baskasinin', why: 'conflict', label: 'Açıklama' }]);
  assert.equal(q.has('k'), false);
});

test('Y1 kuyruk: zaman asimina ugrayan yazim aslinda uygulandiysa ikinci kez gonderilmez; silinen ogede "gone"', async () => {
  let server = 'eski';
  const sent = [];
  const conflicts = [];
  const q = pw.createWriteQueue({ isConnected: () => true, onConflict: (e, s, why) => conflicts.push(why), delay: 5 });
  q.schedule('k', { value: 'yeni', read: () => server, send: async (v) => { sent.push(v); server = v; throw timeoutErr(); } });
  await sleep(20);
  assert.equal(q.isUnsent('k'), true);
  await q.flush('k'); // bagli: sunucu degeriyle karsilastirir; deger zaten orada
  assert.deepEqual(sent, ['yeni']);
  assert.equal(q.has('k'), false);
  assert.deepEqual(conflicts, []);

  let alive = true;
  let connected = false;
  const q2 = pw.createWriteQueue({ isConnected: () => connected, onConflict: (e, s, why) => conflicts.push(why), delay: 5 });
  q2.schedule('k2', { value: 'x', read: () => (alive ? '' : undefined), send: async () => {} });
  await sleep(20);
  alive = false;
  connected = true;
  await q2.retryAll();
  assert.deepEqual(conflicts, ['gone']);
});

test('Y1 kuyruk: sunucunun reddettigi yazim saklanmaz, hata bildirilir', async () => {
  const errors = [];
  const q = pw.createWriteQueue({ isConnected: () => true, onError: (err) => errors.push(err.message), delay: 5 });
  q.schedule('k', { value: 'x', read: () => '', send: async () => { throw new Error('Geçersiz değer'); } });
  await sleep(20);
  assert.equal(q.has('k'), false);
  assert.deepEqual(errors, ['Geçersiz değer']);
});

test('Y1 kuyruk: gonderim surerken yeni harf yazilirsa son deger de gider, taban gonderilen deger olur', async () => {
  let server = '';
  const sent = [];
  let release;
  const q = pw.createWriteQueue({ isConnected: () => true, delay: 5 });
  const send = (v) => { sent.push(v); return new Promise((r) => { release = () => { server = v; r(); }; }); };
  q.schedule('k', { value: 'a', read: () => server, send });
  await sleep(15);
  assert.deepEqual(sent, ['a']);
  q.schedule('k', { value: 'ab', read: () => server, send });
  release();
  await sleep(1);
  assert.equal(q.has('k'), true, 'yeni yazim beklemede');
  await sleep(15);
  assert.deepEqual(sent, ['a', 'ab']);
  release();
  await sleep(1);
  assert.equal(q.has('k'), false);
});

test('Y1 karar tablosu ve yeniden deneme hata siniflari', () => {
  assert.equal(pw.retryDecision({ base: 'a', value: 'b' }, 'a'), 'send');
  assert.equal(pw.retryDecision({ base: 'a', value: 'b' }, 'b '), 'done', 'sondaki bosluk sayilmaz (sunucu kirpar)');
  assert.equal(pw.retryDecision({ base: 'a', value: 'b' }, 'c'), 'conflict');
  assert.equal(pw.retryDecision({ base: '', value: 'b' }, undefined), 'gone');
  assert.equal(pw.retryDecision({ base: undefined, value: 'b' }, ''), 'send', 'ilk kez acilan ulke degisikligi: bos taban');
  assert.equal(pw.isRetryable(offlineErr()), true);
  assert.equal(pw.isRetryable(timeoutErr()), true);
  assert.equal(pw.isRetryable(new Error('reddedildi')), false);
});

test('Y1 yeniden deneme ani: baglanti gelince tam durum beklenir, sonra denenir', async () => {
  const st = fakeStore();
  let calls = 0;
  const off = pw.retryOnReconnect(st, () => { calls++; }, { waitMs: 50 });
  st.connected = true;
  st.emit('connection', true);
  st.emit('change', { full: false, meta: true });
  assert.equal(calls, 0, 'meta yama beklenen tam durum degil');
  st.emit('change', { full: true });
  assert.equal(calls, 1);
  st.emit('change', { full: true });
  assert.equal(calls, 1, 'yalniz baglantidan sonraki ilk tam durum');
  // tam durum gelmezse zaman sonunda yine denenir
  st.emit('connection', false);
  st.emit('connection', true);
  await sleep(70);
  assert.equal(calls, 2);
  off();
});

test('Y1 ust cubuk: bekleyen ya da gonderilmeyen yazim varken "Kaydedildi" denmez', () => {
  assert.equal(shell.saveStatusKind({ connected: true, pending: { waiting: 0, unsent: 0 } }), 'saved');
  assert.equal(shell.saveStatusKind({ connected: true, pending: { waiting: 1, unsent: 0 } }), 'saving');
  assert.equal(shell.saveStatusKind({ connected: true, pending: { waiting: 0, unsent: 2 } }), 'saving');
  assert.equal(shell.saveStatusKind({ connected: true, saving: true }), 'saving');
  assert.equal(shell.saveStatusKind({ connected: false, pending: { waiting: 0, unsent: 2 } }), 'offline');
  assert.equal(shell.saveStatusKind({ connected: true, lockLost: true, pending: { waiting: 1, unsent: 0 } }), 'lock');
});

test('Y1 store: bekleyen yazim sayilari kaynak basina toplanir ve olay yayilir', () => {
  const seen = [];
  const off = store.on('pendingWrites', (s) => seen.push({ ...s }));
  store.setPending('inspector', { waiting: 1, unsent: 0 });
  store.setPending('draw', { waiting: 0, unsent: 2 });
  assert.deepEqual(store.pendingWrites, { waiting: 1, unsent: 2 });
  assert.equal(store.hasPendingWrites(), true);
  store.setPending('draw', { waiting: 0, unsent: 2 });
  assert.equal(seen.length, 2, 'ayni toplam yeniden yayilmaz');
  store.setPending('inspector', {});
  store.setPending('draw', {});
  assert.deepEqual(store.pendingWrites, { waiting: 0, unsent: 0 });
  assert.equal(store.hasPendingWrites(), false);
  off();
});

test('Y1 kaynak: metin kutulari kuyruga yazar, ust cubuk ve cizim araclari bekleyen yazimi bilir', () => {
  const insp = read('public/js/panels/inspector.js');
  assert.match(insp, /queue\.schedule\(key, \{ value: node\.value, read, send/);
  assert.match(insp, /retryOnReconnect\(store, \(\) => queue\.retryAll\(\)\)/);
  assert.match(insp, /singleField\(fkey, 'description'[^\n]*sendItemRaw\(id, patch\)/);
  assert.match(insp, /countryUpdateOp\(code, patch\)/);
  const main = read('public/js/main-topbar.js'); // v19: kayit durumu main-topbar.js, store dinleyicisi main-app.js
  assert.match(main, /saveStatusKind\(\{ connected: store\.connected/);
  assert.match(read('public/js/main-app.js'), /store\.on\('pendingWrites', \(\) => renderSaveStatus\(\)\)/);
  const draw = read('public/js/draw.js');
  assert.match(draw, /if \(e && e\.code === 'offline'\) \{ holdCreate\(partial, extra\); return null; \}/);
});

// ================================================================ 2. api.js: hata kodlari, kurulum anahtari, soket jetonu

test('api: baglanti yokken op "offline" koduyla reddedilir', async () => {
  await assert.rejects(api.op('item:update', { id: 'x', patch: {} }), (e) => e.code === 'offline');
});

test('api: soket jetonu auth.token ile birlikte sorguda zt olarak gider (t engine.io zaman damgasi); yenilenince ikisi de guncellenir', () => {
  let opts = null;
  const sock = { on() {}, removeAllListeners() {}, disconnect() {}, connected: false, io: { opts: {} } };
  globalThis.io = (o) => { opts = o; sock.auth = o.auth; sock.io.opts.query = { ...o.query }; return sock; };
  assert.equal(api.SOCKET_TOKEN_PARAM, 'zt');
  api.connectSocket('jeton-1');
  assert.equal(opts.auth.token, 'jeton-1');
  assert.equal(opts.query.zt, 'jeton-1');
  assert.equal('t' in opts.query, false, "jeton 't' ile gitmez (engine.io zaman damgasiyla carpisir)");
  api.updateSocketToken('jeton-2');
  assert.equal(sock.auth.token, 'jeton-2');
  assert.equal(sock.io.opts.query.zt, 'jeton-2');
  assert.equal('t' in sock.io.opts.query, false);
  api.disconnectSocket();
  delete globalThis.io;
});

test('api: soket hatasi auth demiyorsa /api/auth/check sorulur; yalniz 401 oturumu kapatir, sorgu seyrek (birlesim)', async () => {
  const handlers = {};
  const sock = { on(ev, fn) { handlers[ev] = fn; }, removeAllListeners() {}, disconnect() {}, connected: false, io: { opts: {} } };
  globalThis.io = (o) => { sock.auth = o.auth; return sock; };
  let failed = 0;
  const off = store.on('authFailed', () => { failed++; });
  const savedReply = fetchReply;
  try {
    // ag hatasi: jeton gecerli (200) -> oturum kapanmaz
    fetchLog = [];
    fetchReply = () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
    api.connectSocket('jeton-a');
    handlers.connect_error(new Error('websocket error'));
    await sleep(5);
    assert.equal(fetchLog.length, 1);
    assert.match(fetchLog[0].url, /\/api\/auth\/check$/);
    assert.equal(fetchLog[0].opts.headers.Authorization, 'Bearer jeton-a');
    assert.equal(failed, 0);
    // ayni baglantida 10 sn icinde ikinci hata yeniden sormaz
    handlers.connect_error(new Error('websocket error'));
    await sleep(5);
    assert.equal(fetchLog.length, 1);
    // jeton gecersiz (401) -> authFailed
    fetchLog = [];
    fetchReply = () => ({ ok: false, status: 401, json: async () => ({ error: 'x', errorEn: 'x' }) });
    api.connectSocket('jeton-b');
    handlers.connect_error(new Error('websocket error'));
    await sleep(5);
    assert.equal(fetchLog.length, 1);
    assert.equal(failed, 1);
    // sunucu acikca auth derse sorgusuz kapanir
    fetchLog = [];
    api.connectSocket('jeton-c');
    handlers.connect_error(new Error('auth: gecersiz'));
    assert.equal(fetchLog.length, 0);
    assert.equal(failed, 2);
  } finally {
    fetchReply = savedReply;
    off();
    api.disconnectSocket();
    delete globalThis.io;
  }
});

test('birlesim: kopyalanan oge sarsilmis baslamaz; her op turunun Gecmis etiketi var', async () => {
  const { CLIP_DROP } = await import('../../public/js/itemcopy.js');
  assert.ok(CLIP_DROP.includes('shaken'), 'CLIP_DROP shaken icermeli');
  assert.match(read('public/js/draw.js'), /return cleanItemCopy\(item\);/, 'pano itemcopy kuralini kullanir');
  const log = read('public/js/panels/log.js');
  const { OP_KINDS } = await import('../../server/ops.js');
  // her zaman salt okunur op'lar (r.readOnly = true, gecmise yazilmaz): etiket gerekmez. Yeni op eklenince ya etiket
  // ya da (yalniz okuyorsa) bu listeye.
  const readOnly = new Set(['session:archive', 'session:delete', 'session:info', 'snapshot:list', 'backup:list',
    'snapshot:compare', 'battle:impact', 'gov:land']); // SPEC-v46 2: toprak payinin onizlemesi; SPEC-v9 2.3: tur karsilastirmasi, SPEC-v41 2.2: ulkelere etkisi onizlemesi salt okunur
  const missing = OP_KINDS.filter((k) => !readOnly.has(k) && !log.includes(`'${k}':`));
  assert.deepEqual(missing, [], 'log.js ACTION_LABELS eksik op turleri');
});

test('api: kurulum anahtari komite acmada baslik ve govdede, ice aktarmada yalniz baslikta', async () => {
  assert.deepEqual(api.setupKeyHeaders(''), {});
  assert.deepEqual(api.setupKeyHeaders('  '), {});
  assert.deepEqual(api.setupKeyHeaders(' abc '), { 'X-Nomos-Setup-Key': 'abc' });
  fetchLog = [];
  fetchReply = () => ({ ok: true, status: 200, json: async () => ({ code: 'K7P2QX' }) });
  await api.api.createSession({ name: 'Komite' }, { setupKey: 'anahtar' });
  await api.api.createSession({ name: 'Komite' });
  await api.api.importProject({ format: 'zorby-map-project' }, { setupKey: 'anahtar' });
  const [withKey, without, imp] = fetchLog;
  assert.equal(withKey.opts.headers['X-Nomos-Setup-Key'], 'anahtar');
  assert.equal(JSON.parse(withKey.opts.body).setupKey, 'anahtar');
  assert.equal(without.opts.headers['X-Nomos-Setup-Key'], undefined, 'anahtar yoksa baslik yok (eski sunucu ve yerel kullanim)');
  assert.equal('setupKey' in JSON.parse(without.opts.body), false);
  assert.equal(imp.url, '/api/sessions/import');
  assert.equal(imp.opts.headers['X-Nomos-Setup-Key'], 'anahtar');
  assert.equal('setupKey' in JSON.parse(imp.opts.body), false);
  // 403: istemci alani gosterebilsin diye durum kodu hatada
  fetchReply = () => ({ ok: false, status: 403, json: async () => ({ error: 'Kurulum anahtarı gerekli', errorEn: 'Setup key required' }) });
  await assert.rejects(api.api.createSession({ name: 'K' }), (e) => e.status === 403 && /Kurulum/.test(e.message));
  fetchReply = () => ({ ok: true, status: 200, json: async () => ({}) });
});

test('kurulum anahtari: /api/info alani yoksa ya da istek basarisizsa alan gosterilmez (null/false)', async () => {
  fetchReply = () => ({ ok: true, status: 200, json: async () => ({ name: 'Nomos', buildId: '1.0.0-1', setupKeyRequired: true }) });
  const info = await shell.fetchServerInfo({ fresh: true });
  assert.equal(info.setupKeyRequired, true);
  fetchReply = () => ({ ok: true, status: 200, json: async () => ({ name: 'Nomos' }) });
  const old = await shell.fetchServerInfo({ fresh: true });
  assert.notEqual(old.setupKeyRequired, true, 'eski sunucu: alan yok');
  fetchReply = () => { throw new TypeError('Failed to fetch'); };
  assert.equal(await shell.fetchServerInfo({ fresh: true }), null);
  fetchReply = () => ({ ok: true, status: 200, json: async () => ({}) });
  const main = read('public/js/main-landing.js');
  assert.match(main, /info\.setupKeyRequired === true\) showSetupKey\(\)/);
  const proj = read('public/js/io/project.js');
  assert.match(proj, /if \(info && info\.setupKeyRequired === true\) keyRow\.hidden = false;/);
  assert.match(proj, /\{ setupKey: keyRow\.hidden \? '' : keyInput\.value \}/);
});

// ================================================================ 3. guncelleme bandi (O1)

test('O1: ilk gorulen buildId saklanir, yeniden baglanmada farkli kimlik bandi tetikler; alan yoksa hicbir sey', () => {
  assert.equal(storeMod.buildIdChanged('a', 'b'), true);
  assert.equal(storeMod.buildIdChanged('a', 'a'), false);
  assert.equal(storeMod.buildIdChanged('', 'b'), false);
  assert.equal(storeMod.buildIdChanged('a', undefined), false);
  const events = [];
  const off = store.on('buildChanged', (p) => events.push(p));
  const base = { session: { id: 's-build', code: 'AAAAAA' }, me: { id: 'p1', role: 'delegate', username: 'd' }, layers: [], items: [] };
  store.buildId = '';
  store.buildChanged = false;
  store.setState({ ...base });
  assert.equal(store.buildId, '', 'eski sunucu: kimlik yok');
  store.setState({ ...base, buildId: '1.0.0-100' });
  assert.equal(store.buildId, '1.0.0-100');
  store.setState({ ...base, buildId: '1.0.0-100' });
  assert.equal(store.buildChanged, false);
  store.setState({ ...base });
  assert.equal(store.buildChanged, false, 'kimliksiz durum degisiklik sayilmaz');
  store.setState({ ...base, buildId: '1.0.0-200' });
  assert.equal(store.buildChanged, true);
  assert.deepEqual(events, [{ from: '1.0.0-100', to: '1.0.0-200' }]);
  store.setState({ ...base, buildId: '1.0.0-300' });
  assert.equal(events.length, 1, 'bant bir kez');
  off();
});

// ================================================================ 4. gizli katman tercihi oturum basina (D5)

test('D5: gizli katmanlar oturum anahtarinda; eski tek liste yalniz okunur, var olmayan kimlikler atilir', () => {
  memory.set('nomos.hiddenLayers', JSON.stringify(['L1', 'Lbaska', 'L2']));
  const set = storeMod.loadHiddenFor('S1', ['L1', 'L2', 'L3'], storage);
  assert.deepEqual([...set].sort(), ['L1', 'L2'], 'eski listeden yalniz bu oturumun katmanlari');
  storeMod.saveHiddenFor('S1', set, storage);
  assert.equal(memory.get('nomos.hiddenLayers.S1'), JSON.stringify(['L1', 'L2']));
  assert.equal(memory.get('nomos.hiddenLayers'), JSON.stringify(['L1', 'Lbaska', 'L2']), 'eski anahtar silinmez, degismez');
  const again = storeMod.loadHiddenFor('S1', ['L2'], storage);
  assert.deepEqual([...again], ['L2'], 'silinen katman listeden duser');

  store.hiddenFor = '';
  store.setState({ session: { id: 'S9', code: 'BBBBBB' }, me: { id: 'p1', role: 'admin', username: 'a' }, layers: [{ id: 'X1', order: 0 }, { id: 'X2', order: 1 }], items: [] });
  store.setLayerShown('X1', false);
  assert.equal(memory.get('nomos.hiddenLayers.S9'), JSON.stringify(['X1']));
  assert.equal(memory.get('nomos.hiddenLayers'), JSON.stringify(['L1', 'Lbaska', 'L2']), 'tek liste bir daha yazilmaz');
  store.setLayerShown('X1', true);
  assert.equal(memory.has('nomos.hiddenLayers.S9'), false, 'bos liste anahtar birakmaz');
});

// ================================================================ 5. sunum kipi (istemci 7)

function adminState() {
  return {
    session: { id: 'S-pres', code: 'CCCCCC' },
    me: { id: 'adm', role: 'admin', username: 'kriz' },
    profiles: [{ id: 'adm', role: 'admin', username: 'kriz' }, { id: 'd1', role: 'delegate', username: 'del', groupIds: ['g1'] }],
    groups: [{ id: 'g1', name: 'Kabine' }],
    layers: [
      { id: 'Lpub', order: 0, visibility: { mode: 'public', allowedProfiles: [], allowedGroups: [] } },
      { id: 'Ladm', order: 1, visibility: { mode: 'admin', allowedProfiles: [], allowedGroups: [] } },
    ],
    items: [
      { id: 'i-pub', layerId: 'Lpub', type: 'marker', visibility: { mode: 'inherit' }, geometry: { type: 'Point', coordinates: [0, 0] } },
      { id: 'i-adm', layerId: 'Lpub', type: 'marker', visibility: { mode: 'admin', allowedProfiles: [], allowedGroups: [] }, geometry: { type: 'Point', coordinates: [1, 1] } },
      { id: 'i-grp', layerId: 'Lpub', type: 'marker', visibility: { mode: 'custom', allowedProfiles: [], allowedGroups: ['g1'] }, geometry: { type: 'Point', coordinates: [2, 2] } },
      { id: 'i-del', layerId: 'Lpub', type: 'marker', visibility: { mode: 'custom', allowedProfiles: ['d1'], allowedGroups: [] }, geometry: { type: 'Point', coordinates: [3, 3] } },
      { id: 'i-inh-adm', layerId: 'Ladm', type: 'marker', visibility: { mode: 'inherit' }, geometry: { type: 'Point', coordinates: [4, 4] } },
    ],
    countries: {
      FR: { code: 'FR', layerId: 'Lpub', visibility: { mode: 'inherit' }, name: 'Fransa' },
      DE: { code: 'DE', layerId: 'Lpub', visibility: { mode: 'admin', allowedProfiles: [], allowedGroups: [] }, name: 'Gizli' },
    },
  };
}

test('sunum kipi: gorunum yalniz herkese acik olanlar; duzenleme ve secim kapali; Esc/dugme ile cikinca tam gorunum', () => {
  store.setState(adminState());
  store.select({ kind: 'item', id: 'i-adm' });
  const events = [];
  const off = store.on('presenting', (v) => events.push(v));
  store.setPresenting(true);
  assert.equal(store.isPresenting(), true);
  assert.equal(store.isViewingAs(), true, 'baska goz kipi: duzenleme kapali');
  assert.equal(store.canAuthor(), false);
  assert.equal(store.selection, null, 'gizli ogenin secimi birakilir');
  const v = store.view();
  assert.deepEqual(v.items.map((i) => i.id).sort(), ['i-pub'], 'admin, grup, taraf ve admin katmanindan miras ogeler gizli');
  assert.deepEqual(Object.keys(v.countries), ['FR']);
  assert.equal(v.layers.some((l) => l.id === 'Ladm'), false);
  store.select({ kind: 'item', id: 'i-pub' });
  assert.equal(store.selection, null, 'sunumda secim yok');
  // yeni gizli oge yamasi projeksiyona cikmaz
  store.applyPatch({ items: { upsert: [{ id: 'i-new', layerId: 'Lpub', type: 'marker', visibility: { mode: 'admin', allowedProfiles: [], allowedGroups: [] }, geometry: { type: 'Point', coordinates: [5, 5] } }] } });
  assert.equal(store.view().items.some((i) => i.id === 'i-new'), false);
  store.setPresenting(false);
  assert.equal(store.isPresenting(), false);
  assert.equal(store.view().items.length, 6);
  assert.deepEqual(events, [true, false]);
  off();
  const main = read('public/js/main-app.js');
  assert.match(main, /e\.key !== 'Escape' \|\| e\.defaultPrevented \|\| !store\.isPresenting\(\)/);
  assert.match(main, /Sunumdan çık \(Esc\)/);
});

test('sunum kipi: yalniz Kriz Masasi acabilir; taraf gozuyle bakmaya gecince kapanir', () => {
  store.setState(adminState());
  store.setPresenting(true);
  store.setViewAs('d1');
  assert.equal(store.isPresenting(), false);
  assert.equal(store.viewAsId, 'd1');
  store.setViewAs(null);
  const st = adminState();
  st.me = { id: 'd1', role: 'delegate', username: 'del', groupIds: ['g1'] };
  store.setState(st);
  store.setPresenting(true);
  assert.equal(store.isPresenting(), false, 'delege sunum kipini acamaz');
});

// ================================================================ 6. ben kimim karti (istemci 7)

test('ben kimim: taraf, grup, duzenleme izni ve eklenen oge sayisi delegenin kendi durumundan; kota yok (14 Aralik)', () => {
  assert.equal(shell.DELEGATE_ITEM_QUOTA, undefined, 'istemcide oge kotasi kalmadi');
  const w = shell.whoAmI({
    me: { id: 'd1', role: 'delegate', username: 'lubnan', displayName: 'Lübnan', canEdit: true, groupIds: ['g1', 'g-yok'] },
    groups: [{ id: 'g1', name: 'Kabine A' }],
    items: [{ id: 'a', mine: true }, { id: 'b', mine: true }, { id: 'c' }],
    layers: [{ id: 'L1' }],
    countries: { FR: {} },
  });
  assert.deepEqual(w, {
    name: 'Lübnan', username: 'lubnan', role: 'delegate', groups: ['Kabine A'], canEdit: true,
    mine: 2, itemCount: 3, layerCount: 1, countryCount: 1, provinceCount: 0,
  });
  const obs = shell.whoAmI({ me: { id: 'o', role: 'observer', username: 'g', canEdit: true }, items: [] });
  assert.equal(obs.canEdit, false, 'gozlemci duzenleyemez');
  assert.equal(shell.whoAmI({ me: null }), null);
});

// ================================================================ 7. giris sekmesi (D1)

test('D1: donen delege "Katil" sekmesini gorur; son kart Kriz Masasiysa "Yeni oturum"', () => {
  assert.equal(shell.defaultLandingTab([{ role: 'delegate', lastUsed: 2 }, { role: 'admin', lastUsed: 1 }]), 'join');
  assert.equal(shell.defaultLandingTab([{ role: 'delegate', lastUsed: 1 }, { role: 'admin', lastUsed: 5 }]), 'create');
  assert.equal(shell.defaultLandingTab([{ role: 'observer' }]), 'join');
  assert.equal(shell.defaultLandingTab([{}]), 'join', 'rolu bilinmeyen eski kart delege sayilir');
  assert.equal(shell.defaultLandingTab([{ role: 'admin', lastUsed: 9 }], { code: true }), 'join', 'davet baglantisi');
  assert.equal(shell.defaultLandingTab([{ role: 'admin', lastUsed: 9 }], { prefill: true }), 'join');
  assert.equal(shell.defaultLandingTab([]), 'create');
});

// ================================================================ 8. erisilebilirlik (O3, D2, D6)

test('D6: hata bildirimi role="alert", digerleri role="status"', () => {
  ui.toast('Sunucuya bağlı değil', 'error', 10);
  ui.toast('Kaydedildi', 'ok', 10);
  const [err, ok] = toastRoot.children.slice(-2);
  assert.equal(err.attrs.role, 'alert');
  assert.equal(ok.attrs.role, 'status');
});

test('O3: pencere basligiyla adlandirilir, kutusuz pencerede odak pencereye girer, kapaninca acan ogeye doner', async () => {
  const opener = new FakeEl('button');
  document.activeElement = opener;
  const p = ui.modal({ title: 'Klavye kısayolları', body: 'liste' });
  const backdrop = modalRoot.lastElementChild;
  const box = backdrop.children[0];
  const h3 = box.children[0].children[0];
  assert.equal(box.attrs.role, 'dialog');
  assert.ok(h3.attrs.id && box.attrs['aria-labelledby'] === h3.attrs.id, 'aria-labelledby basliga bagli');
  await sleep(50);
  assert.equal(document.activeElement, box, 'kutu yokken odak pencerenin kendisinde');
  pressKey('Escape');
  assert.equal(await p, null);
  assert.equal(document.activeElement, opener, 'odak acan dugmeye dondu');
  assert.ok(opener.focusCount >= 1);
});

test('O3/D2: Tab dongusu ve sekme ok tuslari', () => {
  assert.equal(ui.trapTabIndex(2, 3, false), 0, 'son ogeden Tab: ilk oge');
  assert.equal(ui.trapTabIndex(0, 3, true), 2, 'ilk ogeden Shift+Tab: son oge');
  assert.equal(ui.trapTabIndex(1, 3, false), -1, 'aradaki oge: tarayici gecer');
  assert.equal(ui.trapTabIndex(-1, 3, false), 0, 'odak disarida: ilk oge');
  assert.equal(ui.trapTabIndex(-1, 3, true), 2);
  assert.equal(ui.trapTabIndex(0, 0, false), -1);
  assert.equal(ui.tabKeyIndex('ArrowRight', 0, 4), 1);
  assert.equal(ui.tabKeyIndex('ArrowRight', 3, 4), 0, 'sondan basa doner');
  assert.equal(ui.tabKeyIndex('ArrowLeft', 0, 4), 3);
  assert.equal(ui.tabKeyIndex('Home', 2, 4), 0);
  assert.equal(ui.tabKeyIndex('End', 0, 4), 3);
  assert.equal(ui.tabKeyIndex('Enter', 0, 4), -1);
  const main = read('public/js/main-app.js'); // v19: sol sekmeler main-app.js, giris sekmeleri main-landing.js
  assert.match(main, /'aria-controls': paneId, tabindex: '-1'/);
  assert.match(read('public/js/main-landing.js'), /'aria-controls': 'landing-tabpane'/);
  const layers = read('public/js/panels/layers.js');
  assert.equal((layers.match(/role: 'treeitem', 'aria-selected'/g) || []).length, 3, 'satirlar agac ogesi, aria-selected gecerli');
  assert.match(layers, /e\.key !== 'Enter' && e\.key !== ' '/);
});

test('D3: telefonda sol panel kabuk gosterilmeden once kapali; genisleyince kendiliginden acilir', () => {
  const main = read('public/js/main-app.js');
  const collapse = main.indexOf("if (isNarrow()) { document.body.classList.add('left-collapsed'); leftNarrowAuto = true; }");
  const show = main.indexOf("$('#screen-app').hidden = false;\n  watchNarrow();");
  assert.ok(collapse > 0 && show > collapse, 'sinif #screen-app gosterilmeden once eklenir');
  assert.match(main, /else if \(leftNarrowAuto\) \{ leftNarrowAuto = false; document\.body\.classList\.remove\('left-collapsed'\); \}/);
});

test('O4: baglanti yokken body.offline, iki dilli bant ve arac cubugu pasif', () => {
  const main = read('public/js/main-app.js');
  assert.match(main, /document\.body\.classList\.toggle\('offline', offline\)/);
  assert.match(main, /Sunucu bağlantısı yok, yeniden deneniyor/);
  assert.match(main, /No connection to the server, retrying/);
  const draw = read('public/js/draw.js');
  assert.match(draw, /return tool\.level !== 'all' && !store\.connected;/);
  assert.match(draw, /store\.on\('connection', syncToolbarOffline\)/);
  const insp = read('public/js/panels/inspector.js');
  assert.match(insp, /store\.on\('connection', \(\) => syncOffline\(\)\)/);
});

// ================================================================ gece duzeltme turu (dogrulama-tarayici.md O-1, D-1..D-3)

// Sahte soket: olay dinleyicileri, connect() sayaci; sunucu kapatinca 'disconnect' nedeni elle verilir
function fakeSocket() {
  const handlers = {};
  const sock = {
    connected: false, connects: 0, io: { opts: {} },
    on(ev, fn) { handlers[ev] = fn; },
    removeAllListeners() { for (const k of Object.keys(handlers)) delete handlers[k]; },
    disconnect() {},
    connect() { this.connects++; },
    fire(ev, arg) { if (handlers[ev]) handlers[ev](arg); },
  };
  globalThis.io = (o) => { sock.auth = o.auth; sock.io.opts.query = { ...o.query }; return sock; };
  return sock;
}

test('O-1: sunucu baglantiyi kapatinca (io server disconnect) /api/auth/check sorulur; 401 giris ekranina dondurur', async () => {
  const sock = fakeSocket();
  const failed = [];
  const off = store.on('authFailed', (info) => failed.push(info));
  const savedReply = fetchReply;
  try {
    fetchLog = [];
    fetchReply = () => ({ ok: false, status: 401, json: async () => ({ error: 'gecersiz', errorEn: 'invalid' }) });
    api.connectSocket('jeton-cikis');
    sock.fire('connect');
    assert.equal(store.connected, true);
    sock.fire('disconnect', 'io server disconnect');
    assert.equal(store.connected, false);
    await sleep(5);
    assert.equal(fetchLog.length, 1, 'oteki sekmede cikis: jeton sorulur');
    assert.match(fetchLog[0].url, /\/api\/auth\/check$/);
    assert.equal(fetchLog[0].opts.headers.Authorization, 'Bearer jeton-cikis');
    assert.equal(failed.length, 1, '401 -> authFailed (giris ekrani)');
    assert.equal(failed[0].serverClosed, true);
    assert.equal(sock.connects, 0, 'gecersiz jetonla yeniden baglanilmaz');
  } finally {
    fetchReply = savedReply;
    off();
    api.disconnectSocket();
    delete globalThis.io;
  }
});

test('O-1: sunucu kapatti ama jeton gecerli (200) ya da ag hatasi: socket.connect() ile yeniden baglanir; seyrek sorar', async () => {
  const sock = fakeSocket();
  let failed = 0;
  const off = store.on('authFailed', () => { failed++; });
  const savedReply = fetchReply;
  try {
    fetchLog = [];
    fetchReply = () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
    api.connectSocket('jeton-gecerli');
    sock.fire('disconnect', 'io server disconnect');
    await sleep(5);
    assert.equal(fetchLog.length, 1);
    assert.equal(sock.connects, 1, 'jeton gecerli: yeniden baglanir (bant sonsuza kadar kalmaz)');
    assert.equal(failed, 0);
    // 10 sn icinde ikinci kapanma hemen sormaz (dongu yok), zamanlayici kurar; kopunca zamanlayici temizlenir
    sock.fire('disconnect', 'io server disconnect');
    await sleep(5);
    assert.equal(fetchLog.length, 1, 'art arda kapanmada sorgu seyrek');
    assert.equal(sock.connects, 1);
    // ag hatasi (sunucu yanit vermiyor): oturum kapanmaz, socket.io dongusune birakilir
    fetchLog = [];
    const sock2 = fakeSocket();
    fetchReply = () => { throw new TypeError('Failed to fetch'); };
    api.connectSocket('jeton-ag');
    sock2.fire('disconnect', 'io server disconnect');
    await sleep(5);
    assert.equal(fetchLog.length, 1);
    assert.equal(failed, 0);
    assert.equal(sock2.connects, 1);
  } finally {
    fetchReply = savedReply;
    off();
    api.disconnectSocket();
    delete globalThis.io;
  }
});

test('O-1: istemcinin ya da agin kopardigi baglantida ve kicked sonrasinda sorgu ve yeniden baglanma yok', async () => {
  const sock = fakeSocket();
  let failed = 0;
  const kicked = [];
  const offA = store.on('authFailed', () => { failed++; });
  const offK = store.on('kicked', (i) => kicked.push(i));
  const savedReply = fetchReply;
  try {
    fetchLog = [];
    fetchReply = () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
    api.connectSocket('jeton-k');
    // ag kopmasi: socket.io kendisi yeniden dener, burada bir sey yapilmaz
    sock.fire('disconnect', 'transport close');
    sock.fire('disconnect', 'ping timeout');
    await sleep(5);
    assert.equal(fetchLog.length, 0);
    assert.equal(sock.connects, 0);
    // sunucu kicked gonderip kapatir (profil silindi): kabuk kapatir, api yeniden baglanmaz
    sock.fire('kicked', { reason: 'Profil silindi', reasonEn: 'Profile deleted' });
    assert.equal(kicked.length, 1);
    sock.fire('disconnect', 'io server disconnect');
    await sleep(5);
    assert.equal(fetchLog.length, 0, 'kicked sonrasi jeton sorulmaz');
    assert.equal(sock.connects, 0, 'kicked sonrasi yeniden baglanilmaz');
    assert.equal(failed, 0);
  } finally {
    fetchReply = savedReply;
    offA(); offK();
    api.disconnectSocket();
    delete globalThis.io;
  }
});

test('O-1: oturum kapanis bildirimi iki dilli; cikis nedeni ve gonderilemeyen yazim sayisi soylenir', () => {
  i18n.setLang('tr');
  assert.match(shell.authClosedText({ serverClosed: true }, 0), /başka bir sekmede ya da cihazda/);
  assert.match(shell.authClosedText('auth: x', 0), /Giriş süresi doldu/);
  assert.match(shell.authClosedText({ serverClosed: true }, 2), /Gönderilemeyen 2 değişiklik kaydedilmedi/);
  assert.doesNotMatch(shell.authClosedText(null, 0), /Gönderilemeyen/);
  i18n.setLang('en');
  assert.match(shell.authClosedText({ serverClosed: true }, 1), /signed out \(perhaps in another tab or on another device\).*1 unsent change/);
  i18n.setLang('tr');
  const main = read('public/js/main-app.js');
  assert.match(main, /store\.on\('authFailed', \(info\) => \{\n\s*const unsent = store\.pendingWrites\.unsent \+ store\.pendingWrites\.waiting;\n\s*store\.emit\('pendingWrites:discard'\);\n\s*toast\(authClosedText\(info, unsent\)/);
  assert.match(main, /bootUnsubs\.push\(store\.on\('kicked'/, 'acilista gelen kicked da giris ekranina dondurur');
});

test('son dogrulama D-1/D-2: kicked bildirimi gonderilemeyen yazimi sayar; kendi cikisimizda kicked yok sayilir', () => {
  i18n.setLang('tr');
  assert.equal(shell.kickedText(null, 0), 'Oturumunuz kapatıldı');
  assert.match(shell.kickedText({ reason: 'Çıkış yapıldı', reasonEn: 'Signed out' }, 0), /^Oturumunuz kapatıldı: Çıkış yapıldı$/);
  assert.match(shell.kickedText({ reason: 'Çıkış yapıldı', reasonEn: 'Signed out' }, 3), /Gönderilemeyen 3 değişiklik kaydedilmedi/);
  i18n.setLang('en');
  assert.match(shell.kickedText({ reason: 'Çıkış yapıldı', reasonEn: 'Signed out' }, 1), /^Your session was closed: Signed out 1 unsent change/);
  i18n.setLang('tr');
  const main = read('public/js/main-app.js');
  // ana 'kicked' dinleyicisi: once kendi cikis bayragi, sonra sayim, sonra atma
  assert.match(main, /store\.on\('kicked', \(info\) => \{\n(?:\s*\/\/[^\n]*\n)*\s*if \(loggingOut\) return;\n\s*const unsent = store\.pendingWrites\.unsent \+ store\.pendingWrites\.waiting;\n\s*store\.emit\('pendingWrites:discard'\);\n\s*toast\(kickedText\(info, unsent\)/);
  assert.match(main, /async function logout\(\) \{\n\s*loggingOut = true;/);
});

test('D-1: Cogalt sarsilmisligi ve savas gecmisini kopyalamaz; gorunurluk korunur, pano gorunurlugu atar', async () => {
  const ic = await import('../../public/js/itemcopy.js');
  const src = {
    id: 'i-b', layerId: 'L1', type: 'unit', title: 'B Ordusu', createdBy: 'p1', createdAt: 1, updatedAt: 2, canEdit: true, mine: true,
    visibility: { mode: 'custom', allowedProfiles: ['p2'], allowedGroups: [] }, editors: ['p2'], linked: 'g1',
    factionId: 'f1', forces: [{ type: 'inf', n: 100 }], fort: 'trench',
    shaken: true, battles: 1, ammo: 31, veterancy: 2, repairs: [{ at: 1 }], intel: { x: 1 }, cutOff: true, forcesView: [], fortView: 'x',
    geometry: { type: 'Point', coordinates: [1, 2] },
  };
  const dup = ic.cleanItemCopy(src, { keepSharing: true });
  for (const k of ['shaken', 'battles', 'ammo', 'veterancy', 'repairs', 'intel', 'cutOff', 'id', 'createdBy', 'createdAt', 'updatedAt', 'canEdit', 'mine', 'forcesView', 'fortView']) {
    assert.equal(k in dup, false, `Cogalt ${k} tasimaz`);
  }
  assert.deepEqual(dup.visibility, src.visibility, 'gizli ogenin kopyasi herkese acilmaz');
  assert.deepEqual(dup.editors, ['p2']);
  assert.equal(dup.factionId, 'f1');
  assert.deepEqual(dup.forces, src.forces, 'birlik bilesimi (tasarim) kalir');
  assert.equal(dup.fort, 'trench');
  assert.equal(src.shaken, true, 'kaynak degismez');
  const clip = ic.cleanItemCopy(src);
  for (const k of ['visibility', 'editors', 'linked', 'shaken', 'battles']) assert.equal(k in clip, false, `pano ${k} tasimaz`);
  // sunucunun savas alanlari: tasarim alanlari disindaki her biri gecmistir ve kopyaya gecmez
  const opsSrc = ['server/ops.js', 'server/ops-helpers.js', 'server/ops-war.js', 'server/ops-war-depth.js'].map(read).join('\n'); // SPEC-v18 7: ops.js bolundu
  const m = opsSrc.match(/const WAR_ITEM_FIELDS = \[([^\]]*)\]/);
  const serverWar = m[1].split(',').map((x) => x.trim().replace(/'/g, '')).filter(Boolean);
  const design = new Set(['factionId', 'forces', 'forcesHidden', 'fort', 'command', 'commandId', 'cover', 'payer']); // SPEC-v46 1: gideri kimin odedigi; SPEC-v25 5.15; SPEC-v44 1.7: numarali ad kopyada da oteki taraflara numarasiz gider
  assert.deepEqual(serverWar.filter((k) => !design.has(k)).sort(), [...ic.WAR_HISTORY_FIELDS].sort(), 'yeni savas gecmisi alani itemcopy.js listesine de');
  // Cogalt'in tek yolu (Ozellikler, Ctrl+D, sag tik) render.js duplicateItem: kural orada uygulanir
  const render = read('public/js/render.js');
  assert.match(render, /const copy = cleanItemCopy\(src, \{ keepSharing: true \}\);/);
  assert.match(read('public/js/draw.js'), /duplicateItem\(/);
  assert.match(read('public/js/contextmenu.js'), /duplicateItem/);
});

test('D-2: sunumdan cikinca odak sunumu acan ogeye (yoksa hesap menusu dugmesine) doner; baska ogedeyse oynatilmaz', () => {
  const body = { tag: 'body' };
  const opener = { isConnected: true };
  const fallback = { isConnected: true };
  const exitBtn = { isConnected: true };
  const exitBox = { contains: (x) => x === exitBtn };
  assert.equal(shell.presentExitFocus({ active: exitBtn, body, exitBox, opener, fallback }), opener, 'Esc/dugme: acan ogeye');
  assert.equal(shell.presentExitFocus({ active: body, body, exitBox, opener, fallback }), opener, 'BODY: acan ogeye');
  assert.equal(shell.presentExitFocus({ active: null, body, exitBox, opener, fallback }), opener);
  assert.equal(shell.presentExitFocus({ active: exitBtn, body, exitBox, opener: { isConnected: false }, fallback }), fallback, 'ust bar yeniden cizildi: hesap menusu');
  assert.equal(shell.presentExitFocus({ active: exitBtn, body, exitBox, opener: null, fallback: null }), null);
  assert.equal(shell.presentExitFocus({ active: { other: 1 }, body, exitBox, opener, fallback }), null, 'kullanici odagi tasidi');
  const main = read('public/js/main-app.js');
  assert.match(main, /const target = presentExitFocus\(\{ active: document\.activeElement, body: document\.body, exitBox: exit, opener, fallback: userBtn\(\) \}\);/);
  // hedef bir sonraki turda yeniden cozulur: 'viewAs' ust bari (hesap dugmesini) ayni adimda yeniden cizer (tarayicida
  // goruldu: ilk cozulen dugme sayfadan kalkiyordu, odak BODY'de kaliyordu)
  assert.match(main, /const now = presentExitFocus\(\{ active: document\.activeElement, body: document\.body, opener, fallback: userBtn\(\) \}\);/);
  assert.match(main, /if \(now\) now\.focus\(\{ preventScroll: true \}\);/);
  assert.match(main, /presentOpener = active && active !== document\.body \? active : null;/);
});

test('D-3: EN karargah terimi tek: harita etiketi ve Ozellikler paneli "command area" (TR "Komuta alani")', () => {
  const forces = read('public/js/panels/forces.js');
  const render = read('public/js/render.js');
  assert.doesNotMatch(forces, /Command reach/);
  assert.match(forces, /t\('Komuta alanı', 'Command area'\)/);
  assert.match(render, /t\('komuta alanı', 'command area'\)/);
});

test('1024 px: altlik dugmesi arac cubugunun ustune binmez (panel acikken cubuk satirinin altina iner)', () => {
  // Tarayicida olculdu (docs/build/gece-duzeltme-istemci.md): 1024 px, sol panel + Ozellikler acik iken cubuk 302-640,
  // dugme 616-652 ayni satirdaydi. Kural yalniz 721 px ve ustunde (dar ekranda cubuk altta).
  const css = read('public/css/map.css');
  const block = css.match(/@media \(min-width: 721px\) \{\n([\s\S]*?)\n\}/);
  assert.ok(block, '721 px ve ustu blogu');
  assert.match(block[1], /#map-wrap > #toolbar \{ max-width: calc\(100% - 120px\); \}/);
  assert.match(block[1], /#workspace\.zm-sf-right:not\(#zm-pad\) #map-wrap > #basemap-container \{ top: 66px; \}/);
  assert.match(block[1], /body\.offline #workspace\.zm-sf-right:not\(#zm-pad\) #map-wrap > #basemap-container \{ top: calc\(var\(--offline-h, 44px\) \+ 66px\); \}/);
  // 66 px: cubuk ust 12 + tarayicida olculen yukseklik 46 px + 8 px ara
  const top = Number(css.match(/#map-wrap > #toolbar \{\n\s*position: absolute;\n\s*top: (\d+)px;/)[1]);
  assert.ok(top + 46 < 66, 'dugme cubuk satirinin altinda baslar');
});
