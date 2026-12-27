// Nomos: kurgusal Model BM kriz haritasi. SPEC-v16 bolum 4 (kol B): sunumu uzaktan yonetme, istemci. Zararsiz
// arayuz kodu. Burada sinananlar: public/js/present-remote.js saf yardimcilari (yonga metni, sonuc bildirimi, pasif
// nedeni, alan sekmenin komut uygulamasi, yazdirma kipinin ekran sayilmamasi); present.js sonundaki uc dis islev (kart
// elle acilir ve kendiliginden kapanmaz, odak calinmaz, tek satir duyuru); modulun kurulumu (sahte DOM, v14-sunum-bulten
// kalibi): ust cubuk yongasi, sayi ve duyuru, bulten dugmesi yalniz herkese acik bultende, Kayitli gorunumler satirlari,
// taraf gozunde ve sunumda yonga yok, gelen komutun ack yaniti.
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

// v14 kalibina iki ek: insertBefore ve previousElementSibling
FakeEl.prototype.insertBefore = function insertBefore(n, ref) {
  if (n.parentNode) n.parentNode.removeChild(n);
  const i = this.childNodes.indexOf(ref);
  n.parentNode = this;
  if (i < 0) this.childNodes.push(n); else this.childNodes.splice(i, 0, n);
  return n;
};
Object.defineProperty(FakeEl.prototype, 'previousElementSibling', {
  get() { const sib = this.parentNode ? this.parentNode.children : []; const i = sib.indexOf(this); return i > 0 ? sib[i - 1] : null; },
});
let reduced = false;
globalThis.matchMedia = (q) => ({ matches: reduced && /reduce/.test(q), addEventListener() {}, removeEventListener() {} });
const topRight = new FakeEl('div');
topRight.id = 'topbar-right';
const invite = new FakeEl('div');
invite.id = 'invite-container';
topRight.append(invite);
body.append(topRight);

await import('../../shared/i18n.js');
const { store } = await import('../../public/js/store.js');
const present = await import('../../public/js/present.js');
const PR = await import('../../public/js/present-remote.js');
const { bulletinActionExtras } = await import('../../public/js/bulletin-actions.js');
const { viewsMenuExtras } = await import('../../public/js/homeview.js');

const ADMIN = { id: 'adm', role: 'admin', username: 'masa', displayName: 'Kriz Masası' };
const DEL = { id: 'p1', role: 'delegate', username: 'tr', displayName: 'Türkiye', groupIds: [] };
const T0 = Date.now() - 60 * 60 * 1000;
const PUB = { id: 'bn_pub', text: 'Herkese açık duyuru', createdAt: T0, updatedAt: T0, visibility: { mode: 'public' } };
const ADM = { id: 'bn_adm', text: 'GİZLİ masa notu', createdAt: T0 + 1, updatedAt: T0 + 1, visibility: { mode: 'admin' } };
const VIEWS = [{ id: 'vw_abc123', name: 'Gizli üs', lat: 33.5, lng: 35.5, zoom: 9 }];
store.setState({ session: { id: 's1', name: 'Komite', code: 'ABC123', settings: {}, views: VIEWS }, me: ADMIN, profiles: [ADMIN, DEL], bulletins: [PUB, ADM] });
present._setCardMsForTest(30);
present.initPresent({ store });

const card = () => document.querySelector('.present-card');
const calls = [];
const fakeMap = {
  getZoom: () => 5, getCenter: () => ({ lat: 10, lng: 20 }),
  setView: (c, z, o) => calls.push(['setView', c, z, o]),
  flyTo: (c, z) => calls.push(['flyTo', c, z]),
};

// ================================================================ saf yardimcilar

test('chipLabel, noScreenText, disabledReason: iki dilli metinler', () => {
  assert.equal(PR.chipLabel(0), 'Sunum ekranı yok');
  assert.equal(PR.chipLabel(1), 'Sunum ekranı');
  assert.equal(PR.chipLabel(3), '3 sunum ekranı');
  assert.equal(PR.chipLabel('bozuk'), 'Sunum ekranı yok');
  assert.match(PR.noScreenText(), /^Sunum ekranı yok\. Projeksiyondaki sekmede hesap menüsünden Sunum kipini açın\.$/);
  assert.equal(PR.disabledReason({ screens: 1, connected: true }), '');
  assert.equal(PR.disabledReason({ screens: 0, connected: true }), PR.noScreenText());
  assert.match(PR.disabledReason({ screens: 2, connected: false }), /^Bağlantı yok/);
  assert.match(PR.privacyWarnText(), /gizli bir öğeyi ele vermeyen bir yer seçin/);
  for (const s of [PR.chipLabel(0), PR.noScreenText(), PR.privacyWarnText()]) assert.equal(/\u2014/.test(s), false, 'uzun tire yok');
});

test('resultText: k=n, k/n, yanit vermedi, bulunamadi, komut alamiyor, sunucu hatasi', () => {
  assert.deepEqual(PR.resultText({ ok: true, sent: 1, acked: 1, reasons: [] }, 'view'), { text: 'Sunum ekranı bu görünüme gitti', kind: 'info' });
  assert.equal(PR.resultText({ ok: true, sent: 1, acked: 1, reasons: [] }, 'bulletin').text, 'Bülten sunum ekranında açıldı');
  assert.equal(PR.resultText({ ok: true, sent: 1, acked: 1, reasons: [] }, 'clear').text, 'Sunum ekranındaki kart kapatıldı');
  assert.deepEqual(PR.resultText({ ok: true, sent: 2, acked: 1, reasons: ['timeout'] }), { text: '1/2 sunum ekranında uygulandı; 1 ekran yanıt vermedi', kind: 'warn' });
  assert.equal(PR.resultText({ ok: true, sent: 3, acked: 2, reasons: ['notFound'] }).text, '2/3 sunum ekranında uygulandı');
  assert.deepEqual(PR.resultText({ ok: true, sent: 1, acked: 0, reasons: ['timeout'] }), { text: 'Sunum ekranı yanıt vermedi; bağlantısı kopmuş olabilir', kind: 'error' });
  assert.match(PR.resultText({ ok: true, sent: 1, acked: 0, reasons: ['notFound'] }).text, /^Bülten sunum ekranında bulunamadı/);
  assert.match(PR.resultText({ ok: true, sent: 1, acked: 0, reasons: ['notActive'] }).text, /komut alamıyor/);
  assert.equal(PR.resultText({ ok: false, error: 'Açık sunum ekranı yok.', errorEn: 'No screen.' }).text, 'Açık sunum ekranı yok.');
  assert.equal(PR.resultText(undefined).kind, 'error');
});

test('applyCommand: sunum ekrani degilse notActive; gorunum, bulten ve kapat; gecersiz gorunum', () => {
  const log = [];
  const deps = (over = {}) => ({
    active: true, bulletins: [{ id: 'bn_pub' }],
    goTo: (v) => { log.push(['goTo', v]); return true; },
    showCard: (id) => { log.push(['show', id]); return id === 'bn_pub'; },
    closeCard: () => log.push(['close']),
    announce: (s) => log.push(['say', s]),
    ...over,
  });
  assert.deepEqual(PR.applyCommand({ kind: 'clear' }, deps({ active: false })), { ok: false, reason: 'notActive' });
  assert.deepEqual(log, [], 'pasif sekmede hicbir sey yapilmaz');
  assert.deepEqual(PR.applyCommand({ kind: 'view', view: { lat: 1, lng: 2, zoom: 6 } }, deps()), { ok: true });
  assert.deepEqual(log.splice(0), [['goTo', { lat: 1, lng: 2, zoom: 6 }], ['say', 'Harita yeni görünüme taşındı']]);
  assert.deepEqual(PR.applyCommand({ kind: 'view', view: { lat: 1, lng: 2 } }, deps()), { ok: false, reason: 'invalid' });
  assert.deepEqual(PR.applyCommand({ kind: 'bulletin', id: 'bn_adm' }, deps()), { ok: false, reason: 'notFound' });
  assert.deepEqual(PR.applyCommand({ kind: 'bulletin', id: 'bn_pub' }, deps()), { ok: true });
  assert.deepEqual(PR.applyCommand({ kind: 'clear' }, deps()), { ok: true });
  assert.deepEqual(log.splice(0), [['show', 'bn_pub'], ['close']]);
});

test('screenActive: yazdirmanin gecici sunum kipi ekran sayilmaz', () => {
  const st = { isPresenting: () => true };
  const b = new FakeEl('body');
  assert.equal(PR.screenActive(st, b), true);
  b.classList.add('zm-printing');
  assert.equal(PR.screenActive(st, b), false);
  assert.equal(PR.screenActive({ isPresenting: () => false }, new FakeEl('body')), false);
});

// ================================================================ present.js dis islevleri

test('present.js: showBulletinCard karti elle acar, kendiliginden kapanmaz, odak calinmaz; gizli bulten acilmaz', async () => {
  assert.equal(present.showBulletinCard(PUB.id), false, 'sunum kapali');
  store.setPresenting(true);
  const focused = new FakeEl('button');
  body.append(focused);
  focused.focus();
  assert.equal(present.showBulletinCard(ADM.id), false, 'herkese acik degil: sunum listesinde yok');
  assert.equal(present.showBulletinCard('bn_yok'), false);
  assert.equal(card(), null);
  assert.equal(present.showBulletinCard(PUB.id), true);
  assert.ok(card());
  assert.match(card().textContent, /Herkese açık duyuru/);
  assert.equal(present.presentState().manual, true);
  assert.equal(document.activeElement, focused, 'odak yerinde');
  await wait(80);
  assert.ok(card(), 'kart sure dolunca kapanmadi');
  assert.equal(present.showBulletinCard(PUB.id), true, 'ayni kart: acik kalir');
  assert.equal(document.querySelectorAll('.present-card').length, 1);
  assert.equal(present.closeBulletinCard(), true);
  assert.equal(card(), null);
  assert.equal(present.closeBulletinCard(), false, 'kart yokken');
  // yazdirma: sunum acik olsa da kart acilmaz
  body.classList.add('zm-printing');
  assert.equal(present.showBulletinCard(PUB.id), false);
  body.classList.remove('zm-printing');
  focused.remove();
  store.setPresenting(false);
});

test('present.js: presentAnnounce tek satir; sunum kurulu degilse false', async () => {
  assert.equal(present.presentAnnounce('x'), false);
  store.setPresenting(true);
  const before = present.presentState().announced;
  assert.equal(present.presentAnnounce('Harita yeni görünüme taşındı'), true);
  await wait(50);
  assert.equal(document.getElementById('present-live').textContent, 'Harita yeni görünüme taşındı');
  assert.equal(present.presentState().announced, before + 1);
  store.setPresenting(false);
});

// ================================================================ modul kurulumu

test('initPresentRemote: store\'suz baglamda hicbir sey kurmaz', () => {
  assert.equal(PR.initPresentRemote({}), undefined);
  assert.equal(document.getElementById('present-remote'), null);
  assert.deepEqual(bulletinActionExtras(PUB, null), []);
});

test('yonga: Davet et\'in onunde; sayi, rozet, 0 ile pozitif arasinda tek duyuru; taraf gozunde ve sunumda yok', async () => {
  // v16 duzeltme R2-2: baglanti yokken yonga sayi soylemez; bu test bagli durumun metinlerini sinar
  PR._setStaffRequestForTest(async () => ({ ok: true, screens: 0 }));
  store.setConnected(true);
  PR.initPresentRemote({ store, map: fakeMap });
  const wrap = document.getElementById('present-remote');
  assert.ok(wrap);
  assert.equal(topRight.children.indexOf(wrap), topRight.children.indexOf(invite) - 1, 'Davet et onunde');
  const chip = wrap.querySelector('.pr-chip');
  assert.equal(chip.tagName, 'BUTTON');
  assert.equal(chip.getAttribute('aria-haspopup'), 'menu');
  assert.equal(wrap.querySelector('.pr-label').textContent, 'Sunum ekranı yok');
  assert.ok(chip.classList.contains('pr-none'));
  assert.equal(chip.title, PR.noScreenText());
  store.emit('present:screens', { data: { count: 2 } });
  assert.equal(wrap.querySelector('.pr-label').textContent, '2 sunum ekranı');
  assert.equal(wrap.querySelector('.pr-badge').textContent, '2');
  assert.equal(chip.classList.contains('pr-none'), false);
  const live = wrap.querySelector('.sr-only');
  assert.equal(live.getAttribute('role'), 'status');
  await wait(50);
  // ilk sayi (0) bilinmiyordu: ilk gelen sayi duyurulmaz; sonraki gecisler duyurulur
  store.emit('present:screens', { data: { count: 0 } });
  await wait(50);
  assert.equal(live.textContent, 'Sunum ekranı kalmadı');
  store.emit('present:screens', { data: { count: 1 } });
  await wait(50);
  assert.equal(live.textContent, 'Sunum ekranı bağlandı');
  live.textContent = '';
  store.emit('present:screens', { data: { count: 2 } });
  await wait(50);
  assert.equal(live.textContent, '', '1 -> 2 sessiz');
  store.setViewAs('p1');
  assert.equal(wrap.hidden, true, 'taraf gozunde yok');
  store.setViewAs(null);
  assert.equal(wrap.hidden, false);
  store.setPresenting(true);
  assert.equal(wrap.hidden, true, 'sunum sekmesinde yok');
  store.setPresenting(false);
  assert.equal(wrap.hidden, false);
});

test('bulten dugmesi yalniz herkese acik bultende; ekran yokken aria-disabled ve neden title\'da', () => {
  store.emit('present:screens', { data: { count: 0 } });
  assert.deepEqual(bulletinActionExtras(ADM, null), [], 'Kriz Masasina ozel bultende dugme yok');
  assert.deepEqual(bulletinActionExtras({ id: 'bn_x', text: 'x' }, null), [], 'gorunurluk alani yok: herkese acik degil');
  const [btn] = bulletinActionExtras(PUB, null);
  assert.ok(btn.classList.contains('pr-bulletin-btn'));
  assert.equal(btn.getAttribute('aria-label'), 'Sunumda göster');
  assert.equal(btn.getAttribute('aria-disabled'), 'true');
  assert.match(btn.title, /^Sunumda göster: /);
  body.append(btn);
  store.setConnected(true);
  store.emit('present:screens', { data: { count: 1 } });
  assert.equal(btn.getAttribute('aria-disabled'), 'false', 'var olan dugme sayiyla tazelenir');
  assert.equal(btn.title, 'Sunumda göster');
  store.setViewAs('p1');
  assert.deepEqual(bulletinActionExtras(PUB, null), [], 'taraf gozunde yok');
  store.setViewAs(null);
  btn.remove();
});

test('Kayitli gorunumler satirlari: "Sunuma gonder" bolumu; ekran yokken pasif ve nedeni yazili; ad yalniz menude', () => {
  store.emit('present:screens', { data: { count: 1 } });
  let rows = viewsMenuExtras(VIEWS);
  assert.deepEqual(rows[0], { sep: true });
  assert.equal(rows[1].section, 'Sunuma gönder');
  const item = rows.find((r) => r.label === 'Gizli üs');
  assert.equal(item.disabled, false);
  store.emit('present:screens', { data: { count: 0 } });
  rows = viewsMenuExtras(VIEWS);
  assert.ok(rows.some((r) => r.note === PR.noScreenText()), 'neden gorunur satir');
  assert.equal(rows.find((r) => r.label === 'Gizli üs').disabled, true);
  assert.deepEqual(viewsMenuExtras([]), [], 'liste bossa bolum yok');
  store.setViewAs('p1');
  assert.deepEqual(viewsMenuExtras(VIEWS), [], 'taraf gozunde yok');
  store.setViewAs(null);
});

test('yonga menusu: gizlilik uyarisi gorunur satir; ekran yokken iki eylem pasif', () => {
  store.emit('present:screens', { data: { count: 0 } });
  let items = PR.chipMenuItems();
  const iSend = items.findIndex((x) => x.label === 'Şu anki görünümümü gönder');
  assert.ok(iSend > 0);
  assert.equal(items[iSend + 1].note, PR.privacyWarnText(), 'uyari maddenin hemen altinda');
  assert.equal(items[iSend].disabled, true);
  assert.equal(items.find((x) => x.label === 'Kartı kapat').disabled, true);
  assert.ok(items.some((x) => x.note === PR.noScreenText()));
  store.emit('present:screens', { data: { count: 1 } });
  items = PR.chipMenuItems();
  assert.equal(items.find((x) => x.label === 'Şu anki görünümümü gönder').disabled, false);
  assert.equal(items.some((x) => x.note === PR.noScreenText()), false);
});

test('gelen komut: sunum sekmesinde uygulanir ve ack { ok: true }; sunum disinda notActive; hareket azaltmada ucus yok', async () => {
  const acks = [];
  const ack = (r) => acks.push(r);
  store.emit('present:command', { data: { kind: 'view', view: { lat: 3, lng: 4, zoom: 7 } }, ack });
  assert.deepEqual(acks.pop(), { ok: false, reason: 'notActive' });
  assert.equal(calls.length, 0);
  store.setPresenting(true);
  store.emit('present:command', { data: { kind: 'view', view: { lat: 3, lng: 4, zoom: 7 } }, ack });
  assert.deepEqual(acks.pop(), { ok: true });
  assert.deepEqual(calls.pop(), ['flyTo', [3, 4], 7]);
  reduced = true;
  store.emit('present:command', { data: { kind: 'view', view: { lat: 5, lng: 6, zoom: 8 } }, ack });
  reduced = false;
  assert.deepEqual(acks.pop(), { ok: true });
  assert.equal(calls.pop()[0], 'setView', 'hareket azaltma tercihinde dogrudan konum');
  store.emit('present:command', { data: { kind: 'bulletin', id: ADM.id }, ack });
  assert.deepEqual(acks.pop(), { ok: false, reason: 'notFound' });
  assert.doesNotMatch(body.textContent, /GİZLİ/);
  store.emit('present:command', { data: { kind: 'bulletin', id: PUB.id }, ack });
  assert.deepEqual(acks.pop(), { ok: true });
  assert.ok(card());
  store.emit('present:command', { data: { kind: 'clear' }, ack });
  assert.deepEqual(acks.pop(), { ok: true });
  assert.equal(card(), null);
  store.emit('present:command', { data: null, ack });
  assert.deepEqual(acks.pop(), { ok: false, reason: 'invalid' });
  store.emit('present:command', { data: { kind: 'clear' } }); // ack'siz: hata firlamaz
  store.setPresenting(false);
});

test('kaynak: kalici veri ve op yok; localStorage yok; arayuz metinleri t() ile', () => {
  const src = read('public/js/present-remote.js');
  assert.equal(/localStorage|sessionStorage/.test(src), false);
  assert.equal(/\bop\(/.test(src), false);
  assert.equal(/\u2014/.test(src), false);
  const srv = read('server/present-remote.js');
  assert.equal(/db\.save|\.rev\b|history|undo/.test(srv), false, 'oturuma, rev\'e ve geri almaya dokunmaz');
  assert.match(read('public/js/homeview.js'), /items\.push\(\.\.\.viewsMenuExtras\(list\)\);/);
});

// ================================================================ v16 duzeltme (docs/denetim/paket3a-2026-11-15/v16-duzeltme.md)

test('v16 duzeltme R2-4, R3-11: tam basarida birden cok ekranda sayi yazilir; yonganin erisilebilir adi sayiyi soyler', () => {
  assert.equal(PR.resultText({ ok: true, sent: 2, acked: 2, reasons: [] }).text, 'Sunum ekranları bu görünüme gitti (2/2)');
  assert.equal(PR.resultText({ ok: true, sent: 3, acked: 3, reasons: [] }, 'bulletin').text, 'Bülten sunum ekranlarında açıldı (3/3)');
  assert.equal(PR.resultText({ ok: true, sent: 1, acked: 1, reasons: [] }).text, 'Sunum ekranı bu görünüme gitti');
  assert.equal(PR.chipAriaLabel(1), '1 sunum ekranı bağlı');
  assert.equal(PR.chipAriaLabel(0), 'Sunum ekranı yok');
  assert.equal(PR.chipAriaLabel(2, { connected: false }), 'Sunum ekranı: bağlantı yok');
});

test('v16 duzeltme R2-2: baglanti kopunca sunum ekrani sayisi unutulur; yeniden baglaninca gelen sayi yazilir', () => {
  const wrap = document.getElementById('present-remote');
  const chip = wrap.querySelector('.pr-chip');
  store.emit('present:screens', { data: { count: 1 } });
  assert.equal(chip.getAttribute('aria-label'), '1 sunum ekranı bağlı');
  store.setConnected(false);
  assert.equal(wrap.querySelector('.pr-label').textContent, 'Sunum ekranı: bağlantı yok');
  assert.equal(wrap.querySelector('.pr-badge').textContent, '0');
  assert.ok(chip.classList.contains('pr-none'));
  assert.equal(PR.chipMenuItems().find((i) => i.label === 'Şu anki görünümümü gönder').disabled, true);
  store.setConnected(true);
  store.emit('present:screens', { data: { count: 1 } });
  assert.equal(wrap.querySelector('.pr-badge').textContent, '1');
});

test('v16 duzeltme R3-10: Kayitli gorunumler "Sunuma gonder" satirinin erisilebilir adi eylemi soyler', () => {
  store.emit('present:screens', { data: { count: 1 } });
  const rows = PR.viewsMenuRows(VIEWS);
  const row = rows.find((r) => r.label === 'Gizli üs');
  assert.equal(row.ariaLabel, 'Gizli üs: sunum ekranına gönder');
});

test('v16 duzeltme R4-7 (N13): her tam durumdan sonra sunum durumu yeniden bildirilir (yeni soket bayragi false baslatir)', async () => {
  const calls = [];
  PR._setStaffRequestForTest(async (ev, payload) => { calls.push([ev, payload]); return { ok: true, screens: 1 }; });
  store.setPresenting(true);
  await wait(400);
  calls.length = 0;
  // yeniden baglanti: ayni deger (on: true) olsa da tam durum zorla yeniden gonderir
  store.emit('change', { full: true });
  await wait(400);
  assert.deepEqual(calls, [['present:state', { on: true }]]);
  store.emit('change', { full: true });
  await wait(400);
  assert.equal(calls.length, 2, 'her tam durumda');
  store.setPresenting(false);
  await wait(400);
  PR._setStaffRequestForTest(null);
});
