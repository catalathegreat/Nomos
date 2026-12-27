// SPEC-v14 bolum 3.4: sunumda bulten karti ve serit (C kolu). Kurgusal Model BM kriz haritasi oyunu; zararsiz arayuz kodu.
// Kaynak yalniz sunumun herkese acik suzgecinden gecen liste (store.view().bulletins); gizli bulten karta, seride ya da
// DOM'a hic girmez. Istemci modulleri kucuk bir sahte DOM ile Node'da yuklenir (v13-arayuz.test.js kalibi).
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

const i18n = await import('../../shared/i18n.js');
const { store } = await import('../../public/js/store.js');
const present = await import('../../public/js/present.js');

const ADMIN = { id: 'adm', role: 'admin', username: 'masa', displayName: 'Kriz Masası' };
const DEL = { id: 'p1', role: 'delegate', username: 'tr', displayName: 'Türkiye', groupIds: [] };
const PUB = { mode: 'public' };
const T0 = Date.now() - 60 * 60 * 1000;
let seq = 0;
function bul(text, vis = PUB, extra = {}) {
  seq++;
  const at = T0 + seq * 1000;
  return { id: `b${seq}`, text, createdAt: at, updatedAt: at, visibility: vis, ...extra };
}
function baseState(bulletins = []) {
  return {
    session: { id: 's1', name: 'Komite', code: 'ABC123', settings: {} },
    me: ADMIN,
    profiles: [ADMIN, DEL],
    bulletins,
  };
}
const card = () => document.querySelector('.present-card');
const strip = () => document.querySelector('.present-strip');
const upsert = (...list) => store.applyPatch({ bulletins: { upsert: list } });
const removeB = (...ids) => store.applyPatch({ bulletins: { remove: ids } });
function key(k) {
  const e = { key: k, defaultPrevented: false, propagationStopped: false };
  e.preventDefault = () => { e.defaultPrevented = true; };
  e.stopPropagation = () => { e.propagationStopped = true; };
  for (const l of docListeners.filter((x) => x.ev === 'keydown' && x.capture)) { l.fn(e); if (e.propagationStopped) return e; }
  if (!e.defaultPrevented && store.isPresenting()) { e.preventDefault(); store.setPresenting(false); }
  return e;
}

// ================================================================ saf kararlar

test('cardDuration: 8-20 sn metin uzunluguna gore; gorselli bultende en az 12 sn; kuyrukta 8 sn (gorselde 12)', () => {
  assert.equal(present.cardDuration({ text: '' }), 8000);
  assert.equal(present.cardDuration({ text: 'x'.repeat(100) }), 11500);
  assert.equal(present.cardDuration({ text: 'x'.repeat(2000) }), 20000);
  assert.equal(present.cardDuration({ text: 'kısa', media: [{ id: 'm1' }] }), 12000);
  assert.equal(present.cardDuration({ text: 'x'.repeat(400), media: [{ id: 'm1' }] }), 20000);
  assert.equal(present.cardDuration({ text: 'x'.repeat(400) }, { queued: true }), 8000);
  assert.equal(present.cardDuration({ text: 'x'.repeat(400), media: [{ id: 'm' }] }, { queued: true }), 12000);
  assert.equal(present.cardDuration(null), 8000);
});

test('diffPublic: ilk gecis kart uretmez; yeni kimlik eklenir (createdAt artan); metin duzenlemesi edited; cikan removed', () => {
  const a = { id: 'a', createdAt: 1, updatedAt: 1 };
  const b = { id: 'b', createdAt: 2, updatedAt: 2 };
  const c = { id: 'c', createdAt: 3, updatedAt: 3 };
  const first = present.diffPublic(null, [a, b], { now: 100, initial: true });
  assert.deepEqual(first.added, []);
  assert.equal(first.known.get('a').arrivedAt, 0, 'sayfa acilisinda var olan: varis yok sayilir');
  const next = present.diffPublic(first.known, [c, { ...a, updatedAt: 9 }], { now: 200 });
  assert.deepEqual(next.added, ['c']);
  assert.deepEqual(next.edited, ['a']);
  assert.deepEqual(next.removed, ['b']);
  assert.equal(next.known.get('c').arrivedAt, 200);
  assert.equal(next.known.get('a').arrivedAt, 0);
  // sira createdAt artan
  const d = { id: 'd', createdAt: 5, updatedAt: 5 };
  const e = { id: 'e', createdAt: 4, updatedAt: 4 };
  assert.deepEqual(present.diffPublic(next.known, [c, a, d, e], { now: 300 }).added, ['e', 'd']);
  // sabitleme (pinned) yeni kimlik ya da duzenleme sayilmaz
  const pin = present.diffPublic(next.known, [c, { ...a, updatedAt: 9, pinned: true }], { now: 300 });
  assert.deepEqual([pin.added, pin.edited, pin.removed], [[], [], []]);
});

test('planCards: yalniz sunum acikken ve yazdirma yokken; tek yamada 3\'ten fazla yeni bultende hic kart yok', () => {
  assert.deepEqual(present.planCards(['a'], { presenting: true, printing: false }), ['a']);
  assert.deepEqual(present.planCards(['a', 'b', 'c'], { presenting: true, printing: false }), ['a', 'b', 'c']);
  assert.deepEqual(present.planCards(['a', 'b', 'c', 'd'], { presenting: true, printing: false }), []);
  assert.deepEqual(present.planCards(['a'], { presenting: false, printing: false }), []);
  assert.deepEqual(present.planCards(['a'], { presenting: true, printing: true }), []);
  assert.deepEqual(present.planCards([], { presenting: true, printing: false }), []);
});

test('catchUpCard: son 10 dakikada gelmis, gosterilmemis en yeni bulten; sayfa acilisindakiler ve eskiler degil', () => {
  const now = 10 * 60 * 1000 + 5000;
  const known = new Map([['old', { arrivedAt: 0 }], ['b1', { arrivedAt: 4000 }], ['b2', { arrivedAt: 6000 }], ['b3', { arrivedAt: 7000 }]]);
  const list = [{ id: 'old', createdAt: 9 }, { id: 'b1', createdAt: 1 }, { id: 'b2', createdAt: 2 }, { id: 'b3', createdAt: 3 }];
  assert.equal(present.catchUpCard(known, list, new Set(), now), 'b3');
  assert.equal(present.catchUpCard(known, list, new Set(['b3']), now), 'b2');
  // b1 10 dakikadan eski
  assert.equal(present.catchUpCard(known, list, new Set(['b3', 'b2']), now), null);
  assert.equal(present.catchUpCard(known, [{ id: 'old', createdAt: 9 }], new Set(), now), null);
});

test('stripBulletin: en yeni herkese acik ve sabit olmayan; hepsi sabitse yok', () => {
  const list = [{ id: 'a', createdAt: 1 }, { id: 'b', createdAt: 3, pinned: true }, { id: 'c', createdAt: 2 }];
  assert.equal(present.stripBulletin(list).id, 'c');
  assert.equal(present.stripBulletin([{ id: 'b', createdAt: 3, pinned: true }]), null);
  assert.equal(present.stripBulletin([]), null);
  assert.equal(present.stripBulletin(undefined), null);
});

// ================================================================ sizinti

const pubOld = bul('Herkese açık eski bülten');
const adminB = bul('GİZLİ yalnız masa', { mode: 'admin' });
const customB = bul('GİZLİ taraf bülteni', { mode: 'custom', allowedProfiles: ['p1'] });
const inheritB = bul('GİZLİ miras', { mode: 'inherit' });
const brokenB = bul('GİZLİ bozuk', 'bozuk');
store.setState(baseState([pubOld, adminB, customB, inheritB, brokenB]));
present.initPresent({ store });

test('kaynak: sunumda store.view().bulletins yalniz public; visibility alani yok; sunum disi izleme ayni tek kimligi verir', () => {
  const outside = present.presentSource();
  assert.deepEqual(outside.map((b) => b.id), [pubOld.id]);
  assert.equal('visibility' in outside[0], false);
  store.setPresenting(true);
  const inside = present.presentSource();
  assert.deepEqual(inside.map((b) => b.id), [pubOld.id]);
  assert.equal('visibility' in inside[0], false);
  // sayfa acilisinda var olan bulten kart olmaz, serit onu gosterir
  assert.equal(card(), null);
  assert.ok(strip());
  assert.match(strip().textContent, /Herkese açık eski bülten/);
  assert.doesNotMatch(body.textContent, /GİZLİ/);
  store.setPresenting(false);
  // taraf gozuyle bakarken izlenmez
  store.setViewAs('p1');
  assert.equal(present.presentSource(), null);
  store.setViewAs(null);
});

test('sunum acikken gizli bulten yamasi kart acmaz ve metni DOM\'da hic gecmez; public bulten kart acar; admin\'e cevrilince kart hemen kapanir', () => {
  store.setPresenting(true);
  const hidden = bul('GİZLİ yeni yayın', { mode: 'admin' });
  upsert(hidden);
  assert.equal(card(), null);
  assert.doesNotMatch(body.textContent, /GİZLİ/);
  const pub = bul('Ateşkes ilan edildi');
  upsert(pub);
  assert.ok(card(), 'kart acildi');
  assert.match(card().textContent, /Ateşkes ilan edildi/);
  assert.match(card().textContent, /Kriz bülteni/);
  assert.ok(card().classList.contains('zm-noprint'));
  assert.equal(card().getAttribute('role'), 'region');
  assert.equal(present.presentState().cardId, pub.id);
  // serit de yeni bulteni gosterir
  assert.match(strip().textContent, /Ateşkes ilan edildi/);
  // gizlenince kart hemen kapanir, serit onceki herkese acik bultene doner
  upsert({ ...pub, visibility: { mode: 'admin' } });
  assert.equal(card(), null);
  assert.match(strip().textContent, /Herkese açık eski bülten/);
  assert.doesNotMatch(body.textContent, /Ateşkes/);
  // sonradan herkese acilan bulten kart olur
  upsert({ ...hidden, visibility: PUB });
  assert.ok(card());
  assert.match(card().textContent, /GİZLİ yeni yayın/);
  key('Escape');
  // silinen bulten acik karti kapatir
  const gone = bul('Silinecek');
  upsert(gone);
  assert.ok(card());
  removeB(gone.id);
  assert.equal(card(), null);
  store.setPresenting(false);
});

test('metin duzenlemesi ve sabitleme kart acmaz; acik kartin metni yerinde yenilenir', () => {
  store.setPresenting(true);
  const b = bul('İlk metin');
  upsert(b);
  assert.match(card().textContent, /İlk metin/);
  upsert({ ...b, text: 'Düzeltilmiş metin', updatedAt: b.updatedAt + 5000 });
  assert.match(card().textContent, /Düzeltilmiş metin/);
  assert.match(card().textContent, /düzenlendi/);
  key('Escape');
  assert.equal(card(), null);
  upsert({ ...b, text: 'Yine düzeltildi', updatedAt: b.updatedAt + 9000 });
  assert.equal(card(), null, 'duzenleme kart acmaz');
  upsert({ ...b, text: 'Yine düzeltildi', updatedAt: b.updatedAt + 9000, pinned: true });
  assert.equal(card(), null, 'sabitleme kart acmaz');
  store.setPresenting(false);
});

test('kuyruk: en cok 3 bekler, sira createdAt artan; tek yamada 3\'ten fazla yeni bultende kart yok, yalniz serit', () => {
  store.setPresenting(true);
  const a = bul('Kuyruk A'); const b = bul('Kuyruk B'); const c = bul('Kuyruk C');
  upsert(c, a, b);
  assert.match(card().textContent, /Kuyruk A/);
  assert.deepEqual(present.presentState().queue, [b.id, c.id]);
  assert.match(strip().textContent, /Kuyruk C/);
  key('Escape');
  assert.match(card().textContent, /Kuyruk B/);
  key('Escape');
  assert.match(card().textContent, /Kuyruk C/);
  key('Escape');
  assert.equal(card(), null);
  const many = [bul('Toplu 1'), bul('Toplu 2'), bul('Toplu 3'), bul('Toplu 4')];
  upsert(...many);
  assert.equal(card(), null, 'toplu geri yukleme: kart yagmuru yok');
  assert.match(strip().textContent, /Toplu 4/);
  store.setPresenting(false);
});

test('serit tiklaninca kart elle acilir ve kendiliginden kapanmaz; otomatik kart sure sonunda kapanir, serit kalir', async () => {
  present._setCardMsForTest(30);
  store.setPresenting(true);
  const b = bul('Süreli kart');
  upsert(b);
  assert.ok(card());
  await wait(70);
  assert.equal(card(), null, 'sure doldu');
  assert.match(strip().textContent, /Süreli kart/);
  assert.equal(strip().tagName, 'BUTTON');
  assert.match(strip().getAttribute('aria-label'), /Son bülteni büyüt: Süreli kart/);
  strip().listeners.click[0]({});
  assert.ok(card());
  assert.equal(present.presentState().manual, true);
  await wait(70);
  assert.ok(card(), 'elle acilan kart kendiliginden kapanmaz');
  strip().listeners.click[0]({});
  assert.equal(card(), null, 'serite yeniden tiklama kapatir');
  // kapat dugmesi
  strip().listeners.click[0]({});
  card().querySelector('.present-card-x').listeners.click[0]({});
  assert.equal(card(), null);
  store.setPresenting(false);
  present._setCardMsForTest(null);
});

test('son 10 dakika: sunum disinda yayinlanan public bulten sunum acilinca kart olur, bir kez; gizli olan olmaz', () => {
  const b = bul('Arada yayınlandı');
  const h = bul('GİZLİ arada', { mode: 'admin' });
  upsert(b, h);
  store.setPresenting(true);
  assert.ok(card());
  assert.match(card().textContent, /Arada yayınlandı/);
  store.setPresenting(false);
  store.setPresenting(true);
  assert.equal(card(), null, 'gosterilen bulten ikinci kez kart olmaz');
  assert.doesNotMatch(body.textContent, /GİZLİ/);
  store.setPresenting(false);
});

test('yazdirma: zm-printing varken kart acilmaz ve bulten gosterildi sayilmaz; gercek sunumda son 10 dakika karti gelir', () => {
  body.classList.add('zm-printing');
  store.setPresenting(true);
  const b = bul('Yazdırma sırasında');
  upsert(b);
  assert.equal(card(), null);
  assert.equal(strip(), null);
  store.setPresenting(false);
  body.classList.remove('zm-printing');
  store.setPresenting(true);
  assert.ok(card());
  assert.match(card().textContent, /Yazdırma sırasında/);
  key('Escape');
  store.setPresenting(false);
});

test('Esc sirasi: once kart, sonra QR paneli, sonra sunumdan cikis', async () => {
  store.setPresenting(true);
  document.getElementById('present-head').querySelector('.present-qr-btn').listeners.click[0]({});
  await wait(5);
  upsert(bul('Esc sırası'));
  assert.ok(card());
  let e = key('Escape');
  assert.ok(e.defaultPrevented && e.propagationStopped);
  assert.equal(card(), null);
  assert.equal(document.getElementById('present-qr').hidden, false);
  assert.equal(store.isPresenting(), true);
  e = key('Escape');
  assert.equal(document.getElementById('present-qr').hidden, true);
  assert.equal(store.isPresenting(), true);
  e = key('Escape');
  assert.equal(store.isPresenting(), false);
});

test('ekran okuyucu: kart basina tek duyuru; okundu kaydi (nomos.updatesSeen.*) sunum boyunca degismez', async () => {
  const before = [...local.map.entries()].filter(([k]) => k.startsWith('nomos.updatesSeen')).map((x) => x.join('='));
  store.setPresenting(true);
  const live = document.getElementById('present-live');
  assert.ok(live);
  assert.equal(live.getAttribute('role'), 'status');
  const b = bul('Duyurulacak bülten');
  upsert(b);
  await wait(80);
  assert.match(live.textContent, /Yeni bülten: Duyurulacak bülten/);
  const writes = present.presentState().announced;
  upsert({ ...b, text: 'Duyurulacak bülten düzeltildi', updatedAt: b.updatedAt + 1 });
  await wait(80);
  assert.equal(present.presentState().announced, writes, 'duzenleme yeniden duyurulmaz');
  key('Escape');
  store.setPresenting(false);
  const after = [...local.map.entries()].filter(([k]) => k.startsWith('nomos.updatesSeen')).map((x) => x.join('='));
  assert.deepEqual(after, before);
  const src = fs.readFileSync(new URL('public/js/present.js', ROOT), 'utf8');
  assert.doesNotMatch(src, /markSeen|saveSeen|seenKey|updatesSeen/);
  assert.doesNotMatch(src, /store\.raw\.bulletins/, 'ham liste okunmaz');
  assert.doesNotMatch(src, /openViewer|mediaGrid|thumb\(/, 'kartta Orijinali indir yok');
});

test('gorselli bulten: kartta img loadMedia ile, alt metin dolu; tiklanabilir dugme ya da indirme yok', async () => {
  store.setPresenting(true);
  const b = bul('Görselli', PUB, { media: [{ id: 'm1', mime: 'image/png', w: 10, h: 10 }] });
  upsert(b);
  const img = card().querySelector('img');
  assert.ok(img, 'img var');
  assert.equal(img.getAttribute('alt') || img.alt, 'Görselli');
  assert.equal(card().querySelectorAll('button').length, 1, 'yalniz kapat dugmesi');
  key('Escape');
  store.setPresenting(false);
});

test('delege istemcisinde sunum ogesi hic kurulmaz', () => {
  store.setState({ ...baseState([pubOld]), me: DEL });
  store.setPresenting(true);
  assert.equal(store.isPresenting(), false);
  assert.equal(document.getElementById('present-head'), null);
  assert.equal(strip(), null);
});

// ================================================================ v14 inceleme duzeltmeleri (docs/denetim/paket1-2026-11-15/v14-duzeltme.md)

test('R2-1: taraf gozundeyken gelen bulten gozden cikinca "son 10 dakika" karti olmaz; cikistan sonra gelen olur', () => {
  store.setState(baseState([pubOld]));
  store.setViewAs('p1');
  upsert(bul('Taraf gözündeyken geldi'));
  store.setViewAs(null);
  store.setPresenting(true);
  assert.equal(card(), null, 'varis saati bilinmiyor: cikis ani varis sayilmaz');
  store.setPresenting(false);
  // kontrol: gozden cikistan sonra gelen bulten yine kart olur
  const after = bul('Gözden çıktıktan sonra geldi');
  upsert(after);
  store.setPresenting(true);
  assert.equal(present.presentState().cardId, after.id);
  key('Escape');
  store.setPresenting(false);
});

test('R4-3: setViewAs sunumu presenting olayi yaymadan kapatir; baslik ve QR paneli DOM\'dan kalkar', () => {
  store.setPresenting(true);
  assert.ok(document.getElementById('present-head'));
  store.setViewAs('p1');
  assert.equal(store.isPresenting(), false);
  assert.equal(document.getElementById('present-head'), null);
  assert.equal(document.getElementById('present-qr'), null);
  store.setViewAs(null);
});

test('R4-3: kapanis zamanlayicilari temizler; eski bosta zamanlayicisi yeniden acilan sunumu erken soluklastirmaz', async () => {
  present._setIdleMsForTest(60);
  store.setPresenting(true);
  await wait(30);
  store.setPresenting(false);
  store.setPresenting(true);
  await wait(45); // ilk sayac (60 ms) dolmus olurdu, ikinci (30 + 60 ms) henuz degil
  assert.equal(wrap.classList.contains('present-idle'), false);
  await wait(40);
  assert.equal(wrap.classList.contains('present-idle'), true, 'kendi sayaci dolunca soluklasir');
  store.setPresenting(false);
  present._setIdleMsForTest(3000);
});

test('R4-3: QR paneli adres beklenirken kapatilirsa gec gelen yanit paneli doldurmaz', async () => {
  store.setPresenting(true);
  const btn = document.getElementById('present-head').querySelector('.present-qr-btn');
  btn.listeners.click[0]({});
  btn.listeners.click[0]({});
  const panel = document.getElementById('present-qr');
  assert.equal(panel.hidden, true);
  await wait(20);
  assert.equal(panel.textContent, '', 'kapali panel bos kalir');
  assert.equal(present.presentState().qrOpen, false);
  btn.listeners.click[0]({});
  await wait(20);
  assert.match(panel.textContent, /Haritaya katılın/);
  key('Escape');
  store.setPresenting(false);
});

test('R4-3: fare kartin ustundeyken sayac durur, kart sure dolsa da acik kalir', async () => {
  present._setCardMsForTest(30);
  store.setPresenting(true);
  upsert(bul('Üstünde durulan kart'));
  assert.ok(card());
  card().listeners.mouseenter[0]({});
  await wait(70);
  assert.ok(card(), 'duraklatilmis kart kapanmaz');
  key('Escape');
  assert.equal(card(), null);
  store.setPresenting(false);
  present._setCardMsForTest(null);
});

test('R3-11: baslik ve QR paneli harita kabinin basinda, haritadan once (Tab sirasinda once)', () => {
  const map = new FakeEl('div');
  map.id = 'map';
  wrap.append(map);
  try {
    store.setPresenting(true);
    assert.equal(wrap.children[0].id, 'present-head');
    assert.equal(wrap.children[1].id, 'present-qr');
    assert.ok(wrap.children.indexOf(map) > 1);
  } finally {
    store.setPresenting(false);
    map.remove();
  }
});

test('R3-7: uzun metin kucuk punto sinifi alir; sigmayan kartta "Devamı Gelişmeler panelinde" notu', async () => {
  store.setPresenting(true);
  try {
  upsert(bul('k'.repeat(present.CARD_LONG_CHARS + 1)));
  const c = card();
  assert.ok(c.querySelector('.present-card-text').classList.contains('is-long'));
  c.scrollHeight = 900;
  c.clientHeight = 500;
  await wait(5);
  assert.match(c.querySelector('.present-card-more').textContent, /Devamı Gelişmeler panelinde/);
  key('Escape');
  upsert(bul('Kısa bülten'));
  assert.equal(card().querySelector('.present-card-text').classList.contains('is-long'), false);
  await wait(5);
  assert.equal(card().querySelector('.present-card-more'), null, 'sigan kartta not yok');
  } finally {
    if (card()) key('Escape');
    store.setPresenting(false);
  }
});

test('R3-12: metinli ve cok gorselli bultende gorsel alt metni bulten metnini tekrarlamaz; tek gorselde eskisi gibi', () => {
  const b = { text: 'Dört görselli', createdAt: T0, media: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] };
  assert.equal(present.cardImageAlt(b, 0, 4), 'Bülten görseli 1/4');
  assert.equal(present.cardImageAlt(b, 3, 4), 'Bülten görseli 4/4');
  assert.equal(present.cardImageAlt({ text: 'Tek görsel', media: [{ id: 'a' }] }, 0, 1), 'Tek görsel');
  i18n.setLang('en', { reload: false });
  try { assert.equal(present.cardImageAlt(b, 1, 4), 'Bulletin image 2 of 4'); } finally { i18n.setLang('tr', { reload: false }); }
  store.setPresenting(true);
  upsert(bul('Dört görselli kart', PUB, { media: ['m1', 'm2', 'm3', 'm4'].map((id) => ({ id, mime: 'image/png', w: 10, h: 10 })) }));
  try {
    const alts = card().querySelectorAll('img').map((i) => i.getAttribute('alt') || i.alt);
    assert.deepEqual(alts, ['Bülten görseli 1/4', 'Bülten görseli 2/4', 'Bülten görseli 3/4', 'Bülten görseli 4/4']);
  } finally {
    if (card()) key('Escape');
    store.setPresenting(false);
  }
});

test('R4-11: serit kalkinca kendi ResizeObserver\'i kesilir; gelip gitmekle gozlemci birikmez', () => {
  const live = new Set();
  const prev = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class { constructor() { live.add(this); } observe() {} disconnect() { live.delete(this); } };
  try {
    const only = bul('Şerit bülteni');
    store.setState(baseState([only]));
    store.setPresenting(true);
    assert.ok(strip());
    const base = live.size;
    for (let i = 0; i < 4; i++) {
      upsert({ ...only, pinned: true });
      assert.equal(strip(), null);
      upsert({ ...only, pinned: false });
      assert.ok(strip());
    }
    assert.equal(live.size, base, 'gozlemci sayisi sabit');
    store.setPresenting(false);
    assert.equal(live.size, 0, 'kapanista hepsi kesilir');
  } finally {
    globalThis.ResizeObserver = prev;
  }
});
