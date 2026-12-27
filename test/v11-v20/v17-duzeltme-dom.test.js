// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 inceleme duzeltmeleri, sahte DOM ile davranis testleri (gercek
// store.js, api.js, present.js ve roundplay.js modulleri; v14-sunum-bulten.test.js kalibi). Zararsiz arayuz kodu.
// R4-1/R4-T1 sunum karti ve uzaktan komut, R4-T2 oynatici durum makinesi (yaris, 404 atlama, cikista iptal), R3-4 hata
// metni, R2-3 silinen tur, R2-1/R3-3 menu acikken tuslar, R2-2/R3-2 dar ekranda cekmece.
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
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ lan: ['http://10.0.0.5:3000'] }) });
globalThis.URL.createObjectURL = () => 'blob:test';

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
  // tarayicidaki gibi title ozelligi ozniteligi yansitir (panels/log.js b.title okur ve yazar; Y-5 d)
  get title() { return this.attrs.title ?? ''; }
  set title(v) { this.attrs.title = String(v); }
  // metin kutusunun degeri bos dizgiyle baslar (panels/log.js arama kutusu); oteki ogelerde eski davranis
  get value() {
    if (this._value !== undefined) return this._value;
    if ('value' in this.attrs) return this.attrs.value;
    return this.tagName === 'INPUT' || this.tagName === 'TEXTAREA' ? '' : undefined;
  }
  set value(v) { this._value = v; }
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

// matchMedia (R2-2): testler dar ekrani acip kapatir
let narrow = false;
globalThis.matchMedia = (q) => ({ matches: /max-width/.test(q) ? narrow : false, addEventListener() {}, removeEventListener() {} });

// Sahte soket (api.js connectSocket window.io kullanir): yalniz snapshot:list yanitlanir
let roundList = [];
const opLog = [];
globalThis.io = () => {
  const s = {
    connected: true,
    on() { return s; }, off() { return s; }, once() { return s; }, removeAllListeners() { return s; }, disconnect() { s.connected = false; },
    emit(ev, payload, cb) {
      if (ev !== 'op' || typeof cb !== 'function') return;
      opLog.push(payload.kind);
      if (payload.kind === 'snapshot:list') setTimeout(() => cb({ ok: true, data: { snapshots: roundList } }), 0);
      else setTimeout(() => cb({ ok: false, error: 'yok', errorEn: 'none' }), 0);
    },
  };
  return s;
};

// Sahte fetch: tur okuma ucu. replies[id] = { status, data, delay }
const replies = {};
const fetchLog = [];
globalThis.fetch = (url, opts = {}) => new Promise((resolve, reject) => {
  const m = /\/rounds\/([^/?]+)/.exec(String(url));
  const id = m ? decodeURIComponent(m[1]) : '';
  fetchLog.push(id);
  const r = replies[id] || { status: 404, data: { error: 'Bulunamadı', errorEn: 'Not found' } };
  const done = () => resolve({ ok: r.status === 200, status: r.status, json: async () => (r.status === 200 ? { round: { id, data: r.data } } : r.data) });
  const timer = setTimeout(done, r.delay || 0);
  if (opts.signal) opts.signal.addEventListener('abort', () => { clearTimeout(timer); const e = new Error('iptal'); e.name = 'AbortError'; reject(e); });
});

const { store } = await import('../../public/js/store.js');
const api = await import('../../public/js/api.js');
const present = await import('../../public/js/present.js');
const RP = await import('../../public/js/roundplay.js');
api.connectSocket('jeton');

const ADMIN = { id: 'p_admin0000', role: 'admin', username: 'masa', displayName: 'Kriz Masası' };
const LAYER = { id: 'l_aaaaaaaa', name: 'K', order: 0, visibility: { mode: 'public', isPublic: true, allowedProfiles: [], allowedGroups: [] } };
const pt = (x, y) => ({ type: 'Point', coordinates: [x, y] });
const item = (id, title) => ({ id, type: 'marker', layerId: LAYER.id, title, geometry: pt(30, 40), visibility: { mode: 'inherit' }, createdAt: 1000, updatedAt: 1000 });
const PUB = { mode: 'public' };
const T0 = Date.now() - 60 * 60 * 1000;
const bul = (id, n) => ({ id, text: `Bülten ${id}`, createdAt: T0 + n * 1000, updatedAt: T0 + n * 1000, visibility: PUB });
function liveState(extra = {}) {
  return {
    session: { id: 's_duzeltme', name: 'Komite', code: 'ABC123', settings: { gameDate: '2031-05-01' } }, me: ADMIN, profiles: [ADMIN], groups: [],
    layers: [LAYER], items: [item('i_canli0001', 'Canlı')], countries: {}, bulletins: [], log: [], online: [], ...extra,
  };
}
const round = (id, n, extra = {}) => ({ id, name: `Tur ${n} sonu`, nameEn: `Round ${n} end`, createdAt: T0 + n * 100, itemCount: 1, ...extra });
const roundData = (title, gameDate) => ({ layers: [LAYER], items: [item('i_tur00001', title)], countries: {}, gameDate });
const flush = (ms = 0) => new Promise((r) => { setTimeout(r, ms); });
const player = () => document.getElementById('round-player');
function key(k, target = body) {
  const e = { key: k, target, defaultPrevented: false, propagationStopped: false };
  e.preventDefault = () => { e.defaultPrevented = true; };
  e.stopPropagation = () => { e.propagationStopped = true; };
  for (const l of docListeners.filter((x) => x.ev === 'keydown' && x.capture)) { l.fn(e); if (e.propagationStopped) return e; }
  return e;
}
const shownTitle = () => (store.view().items[0] || {}).title;

// ================================================================ R4-1, R4-T1: sunum karti onizlemede beklenir

store.setState(liveState({ bulletins: [bul('b_eski00001', 0)] }));
present.initPresent({ store });
present._setCardMsForTest(600000);

test('R4-1, R4-T1: uzaktan bulten komutu onizlemeyi kapatinca bekleyen kart kaybolmaz, istenen kart bir kez acilir', async () => {
  store.setPresenting(true);
  try { await remoteCardFlow(); } finally { store.setPreview(null); store.setPresenting(false); }
});

async function remoteCardFlow() {
  const A = bul('b_aaaaaaa1', 1);
  const B = bul('b_bbbbbbb1', 2);
  store.applyPatch({ bulletins: { upsert: [A] } });
  store.applyPatch({ bulletins: { upsert: [B] } });
  assert.equal(present.presentState().cardId, A.id, 'A acik');
  assert.deepEqual(present.presentState().queue, [B.id]);
  // onizleme: acik kart kuyrugun basina doner, kart ve serit beklenir
  store.setPreview({ key: 'n_round0001', data: roundData('T', '2031-03-01') });
  assert.equal(present.presentState().cardId, '');
  assert.deepEqual(present.presentState().queue, [A.id, B.id]);
  // onizleme surerken gelen bulten de beklenir
  const C2 = bul('b_ccccccc1', 3);
  store.applyPatch({ bulletins: { upsert: [C2] } });
  assert.equal(present.presentState().cardId, '');
  // uzaktan "B'yi goster": onizleme kapanir, B elle acilir; A ve C sirayla bekler
  assert.equal(present.showBulletinCard(B.id), true);
  assert.equal(store.isPreviewing(), false);
  assert.equal(present.presentState().cardId, B.id);
  assert.equal(present.presentState().manual, true);
  assert.deepEqual(present.presentState().queue, [A.id, C2.id]);
  // B kapaninca A acilir (kaybolmadi), B ikinci kez acilmaz
  present.closeBulletinCard();
  assert.equal(present.presentState().cardId, A.id);
  present.closeBulletinCard();
  assert.equal(present.presentState().cardId, C2.id);
  present.closeBulletinCard();
  assert.equal(present.presentState().cardId, '');
  // onizlemede olmayan kimlik: onizleme yine kapanir, bekleyen kart acilir
  const D = bul('b_ddddddd1', 4);
  store.applyPatch({ bulletins: { upsert: [D] } });
  present.closeBulletinCard();
  store.setPreview({ key: 'n_round0001', data: roundData('T', '2031-03-01') });
  store.applyPatch({ bulletins: { upsert: [bul('b_eeeeeee1', 5)] } });
  assert.equal(present.showBulletinCard('b_yokyok001'), false);
  assert.equal(store.isPreviewing(), false);
  assert.equal(present.presentState().cardId, 'b_eeeeeee1');
  present.closeBulletinCard();
}

// ================================================================ R4-T2 ve oynatici bulgulari: durum makinesi

async function openPlayer(rounds, data) {
  RP.closeRoundPlayer(); // onceki test yarida kaldiysa
  roundList = rounds;
  for (const k of Object.keys(replies)) delete replies[k];
  Object.assign(replies, data);
  fetchLog.length = 0;
  store.setState(liveState());
  await RP.openRoundPlayer({ store });
  await flush(200);
}

test('R4-T2: hizli Sonraki yarisinda gec gelen eski yanit yeni adimi ezmez', async () => {
  await openPlayer([round('n_tur000001', 1), round('n_tur000002', 2), round('n_tur000003', 3)], {
    n_tur000001: { status: 200, data: roundData('Bir', '2031-03-01') },
    n_tur000002: { status: 200, data: roundData('İki', '2031-03-02'), delay: 400 },
    n_tur000003: { status: 200, data: roundData('Üç', '2031-03-03') },
  });
  assert.equal(shownTitle(), 'Bir');
  key('ArrowRight'); // tur 2 (yavas); on yukleme de tur 2 icin calisiyor olabilir
  await flush(160);
  key('ArrowRight'); // tur 3
  await flush(700);
  assert.equal(RP.roundPlayerState().keys[RP.roundPlayerState().idx], 'n_tur000003');
  assert.equal(shownTitle(), 'Üç', 'eski yanit (tur 2) yeni adimi ezmedi');
  RP.closeRoundPlayer();
});

test('R4-T2: silinmis ya da bozuk tur (404) atlanir ve bildirilir; cikista suren istek gosterime yazmaz', async () => {
  await openPlayer([round('n_tur000001', 1), round('n_tur000002', 2), round('n_tur000003', 3)], {
    n_tur000001: { status: 200, data: roundData('Bir') },
    n_tur000002: { status: 404, data: { error: 'Bulunamadı', errorEn: 'Not found' } },
    n_tur000003: { status: 200, data: roundData('Üç'), delay: 100 },
  });
  try {
    key('ArrowRight');
    await flush(500);
    assert.deepEqual(RP.roundPlayerState().bad, ['n_tur000002']);
    assert.match(RP.roundPlayerState().msg, /atlandı/);
    assert.equal(shownTitle(), 'Üç');
  } finally {
    RP.closeRoundPlayer();
  }
  // cikista suren istek: yanit gelince onizleme yeniden acilmaz
  await openPlayer([round('n_tur000001', 1), round('n_tur000002', 2)], {
    n_tur000001: { status: 200, data: roundData('Bir') },
    n_tur000002: { status: 200, data: roundData('İki'), delay: 300 },
  });
  key('ArrowRight');
  await flush(200);
  RP.closeRoundPlayer();
  await flush(400);
  assert.equal(store.isPreviewing(), false);
  assert.equal(shownTitle(), 'Canlı');
});

test('R3-4: yuklenemeyen adimda serit "yuklenemedi, harita degismedi" der; Yeniden dene basarili olunca duzelir', async () => {
  await openPlayer([round('n_tur000001', 1), round('n_tur000002', 2)], {
    n_tur000001: { status: 200, data: roundData('Bir') },
    n_tur000002: { status: 500, data: { error: 'Deneme hatası', errorEn: 'Test error' } },
  });
  key('ArrowRight');
  await flush(250);
  const st = RP.roundPlayerState();
  assert.match(st.text, /^Tur 2 sonu \(2\/2\), salt okunur önizleme: yüklenemedi, harita değişmedi$/);
  assert.equal(shownTitle(), 'Bir', 'harita onceki turda');
  replies.n_tur000002 = { status: 200, data: roundData('İki') };
  player().querySelector('.zm-rp-retry').listeners.click[0]({});
  await flush(250);
  assert.equal(RP.roundPlayerState().text, 'Tur 2 sonu (2/2), salt okunur önizleme');
  assert.equal(shownTitle(), 'İki');
  RP.closeRoundPlayer();
});

test('R2-3: baska sekmede silinen tur, ondan ayrilinca listeden ve sayidan duser', async () => {
  await openPlayer([round('n_tur000001', 1), round('n_tur000002', 2), round('n_tur000003', 3)], {
    n_tur000001: { status: 200, data: roundData('Bir') },
    n_tur000002: { status: 200, data: roundData('İki') },
    n_tur000003: { status: 200, data: roundData('Üç') },
  });
  key('ArrowRight');
  await flush(250);
  assert.equal(shownTitle(), 'İki');
  // ikinci sekme tur 2'yi sildi: gunluk satiri gelir, liste yenilenir
  roundList = [round('n_tur000001', 1), round('n_tur000003', 3)];
  store.applyPatch({ rev: 5, log: [{ t: Date.now() + 1000, action: 'snapshot:delete', target: 'n_tur000002' }] });
  await flush(50);
  assert.deepEqual(RP.roundPlayerState().keys, ['n_tur000001', 'n_tur000002', 'n_tur000003', 'now'], 'gosterilirken kalir');
  assert.match(RP.roundPlayerState().msg, /silindi/);
  key('ArrowRight');
  await flush(250);
  assert.deepEqual(RP.roundPlayerState().keys, ['n_tur000001', 'n_tur000003', 'now'], 'ayrilinca duser');
  assert.match(RP.roundPlayerState().text, /\(2\/2\)/);
  const opts = player().querySelector('select').childNodes.map((o) => o.value ?? o.getAttribute('value'));
  assert.deepEqual(opts, ['n_tur000001', 'n_tur000003', 'now']);
  // tura geri don yayini (tam durum, d.log yok) listeyi tazeler
  roundList = [round('n_tur000001', 1)];
  store.setState(liveState());
  await flush(50);
  assert.deepEqual(RP.roundPlayerState().keys.filter((k) => k !== 'n_tur000003'), ['n_tur000001', 'now']);
  RP.closeRoundPlayer();
});

test('R2-1, R3-3: acik sag tik ya da hesap menusunde Esc, Home ve End oynaticiyi oynatmaz; menu kapaninca calisir', async () => {
  await openPlayer([round('n_tur000001', 1), round('n_tur000002', 2)], {
    n_tur000001: { status: 200, data: roundData('Bir') },
    n_tur000002: { status: 200, data: roundData('İki') },
  });
  for (const cls of ['zm-cmenu', 'menu-pop']) {
    const menu = document.createElement('div');
    menu.classList.add(cls);
    body.append(menu);
    const e1 = key('Escape');
    const e2 = key('End');
    assert.equal(RP.roundPlayerState().open, true, `${cls}: Esc oynaticiyi kapatmadi`);
    assert.equal(e1.defaultPrevented || e2.defaultPrevented, false, `${cls}: tus menunun`);
    assert.equal(RP.roundPlayerState().idx, 0);
    menu.remove();
  }
  // sekme listesindeki ok tusu sekmenin
  const tab = document.createElement('button');
  tab.setAttribute('role', 'tab');
  body.append(tab);
  key('ArrowRight', tab);
  assert.equal(RP.roundPlayerState().idx, 0);
  tab.remove();
  key('Escape');
  assert.equal(RP.roundPlayerState().open, false);
});

test('R2-2, R3-2: dar ekranda oynatici acilinca sol cekmece kapanir, odak seritte; cikista cekmece geri acilir', async () => {
  narrow = true;
  body.classList.remove('left-collapsed');
  try {
    await openPlayer([round('n_tur000001', 1)], { n_tur000001: { status: 200, data: roundData('Bir') } });
    assert.equal(body.classList.contains('left-collapsed'), true);
    assert.ok(player().contains(document.activeElement), 'odak seritte');
    RP.closeRoundPlayer();
    assert.equal(body.classList.contains('left-collapsed'), false);
    // kullanici cekmeceyi zaten kapattiysa oynatici acmaz
    body.classList.add('left-collapsed');
    await openPlayer([round('n_tur000001', 1)], { n_tur000001: { status: 200, data: roundData('Bir') } });
    RP.closeRoundPlayer();
    assert.equal(body.classList.contains('left-collapsed'), true);
    // genis ekranda dokunulmaz
    narrow = false;
    body.classList.remove('left-collapsed');
    await openPlayer([round('n_tur000001', 1)], { n_tur000001: { status: 200, data: roundData('Bir') } });
    assert.equal(body.classList.contains('left-collapsed'), false);
    RP.closeRoundPlayer();
  } finally {
    narrow = false;
  }
});

// ================================================================ pencere ici hatalar

const modalRoot = document.createElement('div');
modalRoot.id = 'modal-root';
body.append(modalRoot);
const toastRoot = document.createElement('div');
toastRoot.id = 'toast-root';
body.append(toastRoot);
const btnByText = (root, text) => root.querySelectorAll('button').find((b) => b.textContent === text);
const lastModal = () => modalRoot.querySelectorAll('.modal').at(-1) || null;
const closeModals = () => { for (const b of modalRoot.querySelectorAll('.modal-backdrop')) b.remove(); };

test('R3-11: kronoloji hatasi pencerenin icinde de (role=alert) gorunur; pencere acik kalir', async (t) => {
  t.after(closeModals);
  const CHR = await import('../../public/js/chronicle.js');
  CHR.initChronicle({ store });
  store.setState(liveState());
  store.setConnected(true);
  const env = {
    fetch: async () => ({ ok: false, status: 503, json: async () => ({ error: 'Sunucu başka kronolojiler hazırlıyor.', errorEn: 'Busy.' }) }),
    token: () => 't', sid: () => 's_duzeltme', download: () => assert.fail('indirilmemeli'), toast: () => null, tz: () => 'UTC',
  };
  const done = CHR.openChronicleDialog(env);
  await flush(0);
  const box = lastModal();
  assert.ok(box, 'pencere acik');
  btnByText(box, 'İndir').listeners.click[0]({});
  await flush(20);
  const err = box.querySelector('.zm-chron-error');
  assert.equal(err.hidden, false);
  assert.equal(err.getAttribute('role'), 'alert');
  assert.match(err.textContent, /Kronoloji indirilemedi: Sunucu başka kronolojiler hazırlıyor\./);
  assert.ok(modalRoot.querySelector('.modal'), 'pencere acik kaldi');
  btnByText(box, 'Vazgeç').listeners.click[0]({});
  assert.equal(await done, null);
});

test('R2-6: icerigi okunamayan tur (404) kaynak listesinde pasiflesir ve yeniden istenmez', async (t) => {
  t.after(closeModals);
  const TPL = await import('../../public/js/io/template.js');
  store.setState(liveState());
  let calls = 0;
  const deps = {
    op: async () => ({ snapshots: [round('n_tur000001', 1), round('n_tur000002', 2)] }),
    api: { exportTemplate: async () => { calls++; const e = new Error('Bu kriz turunun içeriği okunamadı'); e.status = 404; throw e; } },
    download: () => assert.fail('indirilmemeli'),
  };
  const done = TPL.exportTemplateDialog({ store }, deps);
  await flush(20);
  const box = lastModal();
  const select = box.querySelector('select');
  select.value = 'n_tur000002';
  box.querySelector('.zm-tpl-encrypt').checked = false;
  box.querySelector('.zm-tpl-encrypt').listeners.change.forEach((fn) => fn({}));
  btnByText(box, 'İndir').listeners.click[0]({});
  await flush(20);
  const opt = select.childNodes.find((o) => (o.value ?? o.getAttribute('value')) === 'n_tur000002');
  assert.equal(opt.disabled, true);
  assert.match(opt.textContent, /\(içerik okunamadı\)$/);
  assert.equal(calls, 1);
  // ikinci basis sunucuya gitmez, pencere icinde neden yazar
  btnByText(box, 'İndir').listeners.click[0]({});
  await flush(20);
  assert.equal(calls, 1);
  assert.match(box.querySelector('.form-error').textContent, /başka bir kaynak seçin/);
  btnByText(box, 'Vazgeç').listeners.click[0]({});
  assert.equal(await done, false);
});

// ================================================================ v17 son dogrulama Y-5: yasayan mutasyonlari sabitleyen davranislar

test('Y-5 e (R2-3b): tam durum yayini (kayda geri don, yeniden baglanti) oynaticinin kayit listesini tazeler', async () => {
  await openPlayer([round('n_tur000001', 1), round('n_tur000002', 2), round('n_tur000003', 3)], {
    n_tur000001: { status: 200, data: roundData('Bir') },
    n_tur000002: { status: 200, data: roundData('İki') },
    n_tur000003: { status: 200, data: roundData('Üç') },
    n_tur000004: { status: 200, data: roundData('Dört') },
  });
  try {
    assert.deepEqual(RP.roundPlayerState().keys, ['n_tur000001', 'n_tur000002', 'n_tur000003', 'now']);
    assert.match(RP.roundPlayerState().text, /\(1\/3\)/);
    // baska sekmede 2 silindi, 4 alindi; bu sekmeye gunluk satiri degil tam durum geldi (d.full, d.log yok)
    roundList = [round('n_tur000001', 1), round('n_tur000003', 3), round('n_tur000004', 4)];
    store.setState(liveState());
    await flush(50);
    assert.deepEqual(RP.roundPlayerState().keys, ['n_tur000001', 'n_tur000003', 'n_tur000004', 'now'], 'silinen duser, yeni eklenir');
    assert.match(RP.roundPlayerState().text, /^Tur 1 sonu \(1\/3\)/, 'sayi tazelendi, gosterilen kayit ayni');
    const opts = player().querySelector('select').childNodes.map((o) => o.value ?? o.getAttribute('value'));
    assert.deepEqual(opts, ['n_tur000001', 'n_tur000003', 'n_tur000004', 'now']);
    assert.equal(shownTitle(), 'Bir');
  } finally {
    RP.closeRoundPlayer();
  }
});

test('Y-5 d (R3-6): kayit yazma kilidinde Gecmis dugmelerinin title\'i nedeni soyler ve listede gorunur not var; kilit kalkinca geri doner', async () => {
  const RA = await import('../../public/js/round-actions.js');
  const LOG = await import('../../public/js/panels/log.js');
  const logRoot = document.createElement('div');
  logRoot.id = 'panel-log';
  body.append(logRoot);
  roundList = [round('n_tur000001', 1), round('n_tur000002', 2)];
  store.setState(liveState());
  store.setConnected(true);
  LOG.initLogPanel();
  await flush(60);
  const REASON = 'Kayıt önizlemesi açıkken kayıt noktaları değiştirilemez; önce oynatıcıdan çıkın.';
  const head = (text) => logRoot.querySelectorAll('button').find((b) => b.textContent.includes(text));
  const rowBtns = (label) => logRoot.querySelectorAll('.snap-row').map((r) => r.querySelectorAll('button').find((b) => b.getAttribute('aria-label') === label));
  const note = () => logRoot.querySelector('.zm-snap-locknote');
  const save = head('Kayıt noktası al');
  const end = head('Tarihi ilerlet…');
  assert.ok(save && end, 'baslik dugmeleri');
  const saveTitle = save.title;
  const endTitle = end.title;
  assert.match(saveTitle, /^Şimdiki durumu kaydet/);
  assert.match(endTitle, /^Tarihi ilerlet:/);
  assert.equal(rowBtns('Sil').length, 2, 'iki kayit satiri');
  assert.equal(note(), null);
  try {
    RA.setRoundWriteLock(true);
    await flush(10);
    for (const b of [head('Kayıt noktası al'), head('Tarihi ilerlet…')]) {
      assert.equal(b.disabled, true);
      assert.equal(b.title, REASON, 'baslik dugmesinin title\'i nedeni soyler');
    }
    for (const label of ['Kaydı yeniden adlandır', 'Bu kayda geri dön', 'Sil']) {
      for (const b of rowBtns(label)) {
        assert.equal(b.disabled, true, `${label} pasif`);
        assert.equal(b.title, REASON, `${label}: title nedeni soyler`);
        assert.equal(b.getAttribute('aria-label'), label, 'ad aria-label\'da kalir');
      }
    }
    for (const b of rowBtns('Karşılaştır')) {
      assert.equal(b.disabled, false, 'karsilastirma yazmaz, acik kalir');
      assert.equal(b.title, 'Karşılaştır');
    }
    assert.ok(note(), 'listenin ustunde gorunur not');
    assert.equal(note().hidden, false);
    assert.equal(note().textContent, REASON);
    const kids = logRoot.querySelector('.snap-list').children;
    assert.equal(kids[0], note(), 'not satirlardan once');
  } finally {
    RA.setRoundWriteLock(false);
  }
  await flush(10);
  assert.equal(head('Kayıt noktası al').title, saveTitle, 'kilit kalkinca olagan ad');
  assert.equal(head('Tarihi ilerlet…').title, endTitle);
  assert.equal(head('Kayıt noktası al').disabled, false);
  for (const [label, title] of [['Kaydı yeniden adlandır', 'Kaydı yeniden adlandır'], ['Bu kayda geri dön', 'Bu kayda geri dön'], ['Sil', 'Sil']]) {
    for (const b of rowBtns(label)) {
      assert.equal(b.disabled, false);
      assert.equal(b.title, title);
    }
  }
  assert.equal(note(), null, 'not kalkti');
});

test('Y-5 a ve b (R4-2b, R4-2c): Gelismeler paneli kayit onizlemesinde canli durumu sayar; okundu kaydi canli ogelerden; onizlemede gelen bulten bildirilir', async () => {
  RP.closeRoundPlayer();
  store.setPreview(null);
  const panelRoot = document.createElement('div');
  panelRoot.id = 'panel-updates';
  body.append(panelRoot);
  const UP = await import('../../public/js/panels/updates.js');
  const counts = [];
  const offCount = store.on('unreadCount', (n) => counts.push(n));
  const now = Date.now();
  const fresh = (id, n, text) => ({ id, text, createdAt: now + n, updatedAt: now + n, visibility: PUB });
  store.setState(liveState({ bulletins: [fresh('b_ilk000001', 1, 'İlk bülten')] }));
  store.setConnected(true);
  UP.initUpdatesPanel();
  await flush(80);
  assert.equal(counts.at(-1), 0, 'ilk giriste her sey okunmus');
  const toastTexts = () => toastRoot.querySelectorAll('.toast').map((n) => n.textContent);
  const newToasts = (text) => toastTexts().filter((x) => x.includes(text)).length;
  const mapList = () => panelRoot.querySelector('.upd-list').textContent;
  try {
    // canli durumda yenilikler: iki bulten ve bir oge
    store.applyPatch({ rev: 10, bulletins: { upsert: [fresh('b_yeni00001', 2, 'Canlı bülten bir'), fresh('b_yeni00002', 3, 'Canlı bülten iki')] } });
    store.applyPatch({ rev: 11, items: { upsert: [{ ...item('i_yeni00001', 'Yeni canlı öğe'), createdAt: now, updatedAt: now }] } });
    await flush(80);
    const live = counts.at(-1);
    assert.ok(live >= 3, `canlida okunmamis var (${live})`);
    const liveList = mapList();
    assert.match(liveList, /Yeni canlı öğe/);

    // a) onizlemeye gir: kayitta farkli ogeler (i_tur00001) var, canli ogeler yok
    store.setPreview({ key: 'n_tur000001', data: roundData('Kayıttaki öğe', '2031-03-01') });
    assert.ok(store.view().items.some((i) => i.id === 'i_tur00001'), 'harita kaydi gosteriyor');
    await flush(80);
    assert.equal(counts.at(-1), live, 'rozet ve unreadCount canli duruma gore ayni');
    assert.equal(mapList(), liveList, '"Haritadaki yenilikler" canli duruma gore ayni');
    assert.doesNotMatch(mapList(), /Kayıttaki öğe/);

    // onizlemede "Tumunu okundu say": kayit canli ogelere gore yazilir
    const markBtn = panelRoot.querySelectorAll('button').find((b) => b.textContent.includes('Tümünü okundu say'));
    markBtn.listeners.click[0]({});
    await flush(80);
    assert.equal(counts.at(-1), 0, 'onizlemede okunmamis 0');

    // b) onizleme surerken gelen bulten: bildirim kaybolmaz, okunmamis sayisi bir artar
    store.applyPatch({ rev: 12, bulletins: { upsert: [fresh('b_onizle001', 4, 'Önizlemede gelen bülten')] } });
    await flush(80);
    assert.equal(newToasts('Önizlemede gelen bülten'), 1, 'onizlemede gelen bulten bildirildi');
    assert.equal(counts.at(-1), 1, 'onizlemede gelen bulten okunmamis');

    // onizlemeden cik: kayitta olmayan canli ogeler "yeni" diye geri gelmez; bulten ikinci kez bildirilmez
    store.setPreview(null);
    await flush(80);
    assert.equal(counts.at(-1), 1, 'yalniz onizlemede gelen bulten okunmamis');
    assert.equal(newToasts('Önizlemede gelen bülten'), 1, 'cikista ikinci bildirim yok');
    assert.doesNotMatch(mapList(), /Yeni canlı öğe/, 'canli oge okunmus kaldi');
    panelRoot.querySelectorAll('button').find((b) => b.textContent.includes('Tümünü okundu say')).listeners.click[0]({});
    await flush(80);
    assert.equal(counts.at(-1), 0);
  } finally {
    offCount();
    store.setPreview(null);
  }
});
