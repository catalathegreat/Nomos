// Aksam 9 Kas inceleme duzeltmeleri, istemci grubu (ISTEMCI-1..7). Kurgusal Model BM kriz haritasi oyunu.
// Bulgular: docs/denetim/aksam-2026-11-09/inceleme-*.md. Saf hesap (public/js/updates.js), Gelismeler paneli
// (public/js/panels/updates.js, sahte DOM + sahte soket) ve tur karsilastirmasi alan etiketleri (public/js/panels/log.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { normalizeCountryOverride } from '../../shared/schema.js';
import {
  snapshotSeen, computeUpdates, markSeen, loadSeen, saveSeen, saveSeenMerged, mergeSeen, seenKey, resetSeenMemory, SEEN_MAX,
} from '../../public/js/updates.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const view = (items = [], countries = {}, bulletins = []) => ({ items, countries, bulletins });
const it = (id, updatedAt, title = id) => ({ id, updatedAt, title });
const pt = () => ({ type: 'Point', coordinates: [30, 40] });

function pureSession() {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Saf', admin });
  const d1 = makeProfile({ username: 'dela', role: 'delegate', passHash: FAKE_HASH });
  s.profiles.push(d1);
  return { s, admin, d1 };
}

// Ayni milisaniyede iki yazim olmasin (updatedAt = Date.now())
function nextMs() {
  const t0 = Date.now();
  while (Date.now() <= t0 + 1) { /* bekle */ }
}

// ================================================================ ISTEMCI-1: damga geriye giderse de "Degisti"

test('ISTEMCI-1: tur geri yuklenince eski updatedAt geri gelir; oge ve ulke "Degisti" listesine girer', () => {
  const { s, admin } = pureSession();
  const lid = applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Katman', nameEn: 'Layer' } }).data.layer.id;
  const a = applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: lid, title: 'Alfa', geometry: pt() } }).data.item;
  s.countries.TUR = normalizeCountryOverride({ code: 'TUR', name: 'Anadolu', layerId: '' });
  const round = applyOp(s, admin, { kind: 'snapshot:create', name: 'Tur 1' }).data.snapshot;
  nextMs();
  applyOp(s, admin, { kind: 'item:update', id: a.id, patch: { geometry: { type: 'Point', coordinates: [35, 45] } } });
  applyOp(s, admin, { kind: 'country:update', code: 'TUR', patch: { name: 'Anadolu 2' } });
  const before = buildFullState(s);
  const seen = snapshotSeen(before, 100); // "Tumunu okundu say"
  assert.equal(computeUpdates(before, seen).count, 0);
  applyOp(s, admin, { kind: 'snapshot:restore', id: round.id });
  const after = buildFullState(s);
  const itemAfter = after.items.find((x) => x.id === a.id);
  assert.deepEqual(itemAfter.geometry.coordinates, [30, 40], 'oge eski konumuna dondu');
  assert.ok(itemAfter.updatedAt < seen.e[`i:${a.id}`][0], 'damga geriye gitti (keepTimes)');
  const u = computeUpdates(after, seen);
  const rows = Object.fromEntries(u.map.map((r) => [r.key, r.status]));
  assert.equal(rows[`i:${a.id}`], 'changed', 'geri yuklenen oge listede');
  assert.equal(rows['c:TUR'], 'changed', 'geri yuklenen ulke listede');
  // okundu sayilinca (kucuk damga yazilir) satir duser; ayni damga "degisti" degildir
  const s2 = markSeen(seen, after, [`i:${a.id}`, 'c:TUR'], 200);
  assert.equal(computeUpdates(after, s2).count, 0);
  // saf: buyuk ve kucuk damga ikisi de degisiklik
  const seenV = snapshotSeen(view([it('i_x', 50)]));
  assert.deepEqual(computeUpdates(view([it('i_x', 40)]), seenV).map.map((r) => r.status), ['changed']);
  assert.deepEqual(computeUpdates(view([it('i_x', 60)]), seenV).map.map((r) => r.status), ['changed']);
  assert.equal(computeUpdates(view([it('i_x', 50)]), seenV).count, 0);
});

// ================================================================ ISTEMCI-3: en yeni `at` damgali kayit okunur

function memStore() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}

test('ISTEMCI-3: localStorage dolunca yeni kayit sessionStorage\'a gider; yenilemede eski localStorage kaydi secilmez', () => {
  resetSeenMemory();
  const key = seenKey('s_kota0001', 'p_kota0001');
  const v0 = view([it('i_a', 1)]);
  const local = memStore();
  const session = memStore();
  saveSeen(key, snapshotSeen(v0, 10), { local, session });
  // localStorage dolar: okunur ama yazilamaz
  const full = { getItem: local.getItem, setItem() { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; } };
  const v1 = view([it('i_a', 1), it('i_b', 5)]);
  const rec = markSeen(loadSeen(key, { local: full, session }), v1, ['i:i_b'], 20);
  assert.equal(saveSeen(key, rec, { local: full, session }), true);
  assert.ok('i:i_b' in JSON.parse(session.getItem(key)).e, 'yeni kayit sessionStorage\'da');
  resetSeenMemory(); // sayfa yenilendi
  const loaded = loadSeen(key, { local: full, session });
  assert.equal(loaded.at, 20, 'en yeni kayit');
  assert.equal(computeUpdates(v1, loaded).count, 0, 'okundu sayilan satir geri gelmez');
  // esit ya da eksik `at`: once localStorage (eski davranis)
  const l2 = memStore();
  const s2 = memStore();
  l2.setItem(key, JSON.stringify({ v: 1, e: { 'i:l': [1, ''] } }));
  s2.setItem(key, JSON.stringify({ v: 1, e: { 'i:s': [1, ''] } }));
  assert.ok('i:l' in loadSeen(key, { local: l2, session: s2 }).e);
});

// ================================================================ ISTEMCI-6: iki sekme birbirinin isaretini ezmez

test('ISTEMCI-6: ayni profil iki sekmede; A "Tumunu okundu say", B tek satir: ikisinin isareti de kalir', () => {
  resetSeenMemory();
  const key = seenKey('s_sekme001', 'p_sekme001');
  const stores = { local: memStore(), session: memStore() };
  const v0 = view([it('i_a', 1)]);
  saveSeen(key, snapshotSeen(v0, 10), stores);
  // iki sekme ayni kaydi okur; sonra b ve c gelir
  const tabA = loadSeen(key, stores);
  const tabB = loadSeen(key, stores);
  const v1 = view([it('i_a', 1), it('i_b', 5), it('i_c', 6)]);
  const a2 = saveSeenMerged(key, tabA, snapshotSeen(v1, 20), stores); // A: Tumunu okundu say
  assert.equal(computeUpdates(v1, a2).count, 0);
  saveSeenMerged(key, tabB, markSeen(tabB, v1, ['i:i_b'], 30), stores); // B: tek satira "Haritada goster"
  resetSeenMemory(); // yenileme
  assert.deepEqual(computeUpdates(v1, loadSeen(key, stores)).map.map((r) => r.key), [], 'A\'nin isareti kaybolmadi');
  // bu sekmenin sildigi (artik gorunmeyen, okundu sayilan) anahtar depodan geri gelmez
  const base = snapshotSeen(view([it('i_a', 1), it('i_g', 2, 'Giden')]), 40);
  const stored = { ...base, at: 41 };
  const gone = view([it('i_a', 1)]);
  const merged = mergeSeen(base, markSeen(base, gone, ['i:i_g'], 50), stored);
  assert.equal('i:i_g' in merged.e, false);
  assert.equal(computeUpdates(gone, merged).count, 0);
  // geri yuklemeden sonra okundu sayilan kucuk damga, depodaki eski buyuk damgaya yenilmez (ISTEMCI-1 ile uyum)
  const hi = snapshotSeen(view([it('i_r', 900)]), 60);
  const restored = view([it('i_r', 100)]);
  const m2 = mergeSeen(hi, markSeen(hi, restored, ['i:i_r'], 70), { ...hi, at: 61 });
  assert.equal(m2.e['i:i_r'][0], 100);
  assert.equal(computeUpdates(restored, m2).count, 0);
  // oteki sekmenin yeni ekledigi anahtar korunur; floor ve at buyuk olan
  const other = { ...snapshotSeen(view([it('i_a', 1), it('i_o', 7)]), 90), floor: 3 };
  const m3 = mergeSeen(base, { ...base, at: 80 }, other);
  assert.ok('i:i_o' in m3.e);
  assert.equal(m3.floor, 3);
  assert.equal(m3.at, 90);
  assert.ok(Object.keys(m3.e).length <= SEEN_MAX);
  // panel yazmadan once birlestirir
  assert.match(read('public/js/panels/updates.js'), /seen = \(key && saveSeenMerged\(key, seen, next\)\) \|\| next;/);
});

// ================================================================ ISTEMCI-7: bilincli kabul (davranis sabitlenir)

test('ISTEMCI-7 (kabul): tavandan dusen oge degisince yine listelenir ve sayilir; etiket "Yeni" kalir (kayit ayiramaz)', () => {
  const items = Array.from({ length: SEEN_MAX + 1 }, (_, i) => it(`i_o${i}`, 1000 + i));
  const seen = snapshotSeen(view(items));
  assert.equal(seen.floor, 1000);
  assert.equal('i:i_o0' in seen.e, false);
  const changed = view(items.map((x) => (x.id === 'i_o0' ? { ...x, updatedAt: 99999 } : x)));
  const u = computeUpdates(changed, seen);
  assert.deepEqual(u.map.map((r) => [r.key, r.status]), [['i:i_o0', 'new']]);
  assert.equal(u.count, 1);
  assert.match(read('public/js/updates.js'), /ISTEMCI-7, bilincli kabul/);
});

// ================================================================ ISTEMCI-5: karsilastirma alan etiketleri iki dilli

const WAR_AND_RECORD_KEYS = ['ammo', 'veterancy', 'battles', 'repairs', 'recovering', 'shaken', 'fort', 'cutOff', 'intel',
  'factionId', 'forces', 'forcesHidden', 'editors', 'createdBy', 'createdAt', 'type', 'kind', 'arrowHead', 'linked', 'pending',
  'draftOnly', 'code'];

// ================================================================ tarayici: sahte DOM ve sahte soket (panel testleri)

class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.data = String(text); this.parentNode = null; }
  get textContent() { return this.data; }
}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.className = '';
    this.value = '';
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c),
      contains: (c) => cls.has(c) || this.className.split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
  }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener() {}
  append(...nodes) { for (const n of nodes) { n.parentNode = this; this.childNodes.push(n); } }
  prepend(...nodes) { for (const n of nodes) { n.parentNode = this; this.childNodes.unshift(n); } }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  closest() { return null; }
  focus() {}
  scrollIntoView() {}
  querySelectorAll(sel) {
    const out = [];
    const want = sel.split(',').map((x) => x.trim());
    const match = (n) => want.some((w) => (w === '[data-zm-write]' ? !!n.dataset.zmWrite : w.startsWith('.') ? n.className.split(' ').includes(w.slice(1)) : n.tagName === w.toUpperCase()));
    const walk = (n) => { for (const c of n.children) { if (match(c)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  all() {
    const out = [];
    const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } };
    walk(this);
    return out;
  }
}

let client = null;
async function browser() {
  if (client) return client;
  const local = memStore();
  local.setItem('nomos.lang', 'tr');
  globalThis.localStorage = local;
  globalThis.sessionStorage = memStore();
  globalThis.window = globalThis;
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  globalThis.Node = FakeNode;
  const roots = new Map();
  globalThis.document = {
    documentElement: new FakeEl('html'),
    body: new FakeEl('body'),
    activeElement: null,
    createElement: (tag) => new FakeEl(tag),
    createTextNode: (text) => new FakeText(text),
    getElementById: (id) => roots.get(id) || null,
    querySelector: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const { store } = await import('../../public/js/store.js');
  client = { store, roots };
  return client;
}

test('ISTEMCI-5: tur karsilastirmasinda savas ve kayit alanlari TR+EN etiketli; bilinmeyen anahtar genel iki dilli bicimde', async () => {
  await browser();
  const i18n = await import('../../shared/i18n.js');
  const { cmpField } = await import('../../public/js/panels/log.js');
  i18n.setLang('tr', { reload: false });
  for (const k of WAR_AND_RECORD_KEYS) {
    const tr = cmpField(k);
    assert.notEqual(tr, k, `${k} cevrilmeden basildi`);
    assert.ok(tr.length > 0);
  }
  assert.equal(cmpField('ammo'), 'Cephane');
  assert.equal(cmpField('veterancy'), 'Deneyim');
  assert.equal(cmpField('zzYeniAlan'), 'alan "zzYeniAlan"');
  assert.equal(cmpField('constructor'), 'alan "constructor"', 'nesne prototipi etiket sayilmaz');
  i18n.setLang('en', { reload: false });
  try {
    assert.equal(cmpField('ammo'), 'Ammo');
    assert.equal(cmpField('cutOff'), 'Supply line cut');
    assert.equal(cmpField('zzYeniAlan'), 'field "zzYeniAlan"');
  } finally {
    i18n.setLang('tr', { reload: false });
  }
  // Gercek karsilastirma: catisma sonrasi ikona yazilan alanlar
  const { s, admin } = pureSession();
  const lid = applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Katman', nameEn: 'Layer' } }).data.layer.id;
  const a = applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: lid, title: 'Alfa', geometry: pt() } }).data.item;
  const r1 = applyOp(s, admin, { kind: 'snapshot:create', name: 'Tur 1' }).data.snapshot;
  const live = s.items.find((x) => x.id === a.id);
  Object.assign(live, { ammo: 80, veterancy: 1, battles: 1, shaken: true, cutOff: true, fort: 'trench' });
  const cmp = applyOp(s, admin, { kind: 'snapshot:compare', from: r1.id, to: 'current' }).data.compare;
  const fields = cmp.items.changed.rows[0].fields;
  assert.ok(fields.includes('ammo') && fields.includes('veterancy'));
  for (const f of fields) assert.notEqual(cmpField(f), f, `${f} ham anahtar`);
});

// ================================================================ ISTEMCI-2 ve ISTEMCI-4: Gelismeler paneli

function fakeSocketFactory(onOp) {
  return () => {
    const handlers = {};
    const sock = {
      connected: true,
      auth: {},
      on(ev, fn) { handlers[ev] = fn; return sock; },
      emit(ev, payload, ack) { if (ev === 'op') onOp(payload, ack); },
      removeAllListeners() {},
      disconnect() { sock.connected = false; },
    };
    return sock;
  };
}

test('ISTEMCI-2 ve ISTEMCI-4: kendi bultenine "Yeni bulten" bildirimi yok (yama ack\'ten once); secici yayin ve Vazgec sonrasi Sadece Kriz Masasi', async () => {
  const { store, roots } = await browser();
  const root = new FakeEl('div');
  const toasts = new FakeEl('div');
  roots.set('panel-updates', root);
  roots.set('toast-root', toasts);
  const { s, admin } = pureSession();
  const pub = applyOp(s, admin, { kind: 'bulletin:add', text: 'HERKESE ACIK', visibility: { mode: 'public' } }).data.bulletin;
  let rev = 100;
  const sent = [];
  // Sunucu sirasi (server/realtime.js): once yama (broadcast), sonra ack (reply)
  globalThis.io = fakeSocketFactory((payload, ack) => {
    sent.push(payload);
    const res = applyOp(s, admin, payload);
    setTimeout(() => {
      store.applyPatch({ rev: ++rev, bulletins: { upsert: [res.data.bulletin], remove: [] } });
      setTimeout(() => ack({ ok: true, data: res.data }), 20);
    }, 5);
  });
  const api = await import('../../public/js/api.js');
  const panel = await import('../../public/js/panels/updates.js');
  store.setState({ ...buildFullState(s), me: { ...admin } });
  api.connectSocket('jeton');
  store.setConnected(true);
  panel.initUpdatesPanel();
  // uygulamadaki gibi tam durum panelden sonra da gelir (bilinen bultenler burada kurulur)
  store.setState({ ...buildFullState(s), me: { ...admin } });
  await wait(80);
  const area = () => root.all().find((n) => n.tagName === 'TEXTAREA');
  const visSel = () => root.all().find((n) => n.tagName === 'SELECT' && n.className.includes('upd-vis'));
  const picked = () => { const o = visSel().children.find((x) => x.selected); return o && (o.value || o.getAttribute('value')); };
  const button = (text) => root.all().find((n) => n.tagName === 'BUTTON' && (n.textContent === text || n.getAttribute('title') === text));
  const toastTexts = () => toasts.children.map((n) => n.textContent);
  assert.equal(picked(), 'admin', 'baslangic secimi');
  // SPEC-v10 BM-3 ve BM-11: dugme varsayilan gorunurlugu soyler, yazma kutusu kapali baslar
  const composer = root.all().find((n) => n.classList && n.classList.contains('upd-composer'));
  assert.ok(button('Sadece Kriz Masası için kaydet'), 'varsayilan secimde dugme etiketi');
  assert.equal(composer.classList.contains('is-collapsed'), true, 'yazma kutusu kapali baslar');

  // ISTEMCI-2: "Herkes" ile kendi bultenini yayinla
  const sel = visSel();
  sel.value = 'public';
  sel.listeners.change.forEach((fn) => fn({ target: sel }));
  area().value = '  KENDI   BULTENIM ';
  area().listeners.input.forEach((fn) => fn());
  assert.equal(composer.classList.contains('is-collapsed'), false, 'metin varken kutu acik');
  // SPEC-v10 BM-3: dugme etiketi gorunurlugu soyler
  button('Herkese yayınla').listeners.click[0]();
  await wait(150);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].kind, 'bulletin:add');
  assert.equal(sent[0].visibility.mode, 'public');
  // SPEC-v11 (genel.md G-8): bildirim dugme etiketiyle ayni ayrimi soyler; "Herkes" secimi "herkese yayinlandi" der
  assert.ok(toastTexts().some((x) => x.includes('Bülten herkese yayınlandı')), 'yayin bildirimi');
  assert.equal(toastTexts().some((x) => x.startsWith('Yeni bülten')), false, `kendi bultenine bildirim yok: ${JSON.stringify(toastTexts())}`);
  const own = s.bulletins.find((b) => b.text === 'KENDI   BULTENIM');
  assert.ok(own);
  const unread = root.all().filter((n) => n.tagName === 'ARTICLE' && n.className.split(' ').includes('unread'));
  assert.equal(unread.length, 0, 'kendi bulteni okunmamis gorunmez');
  // ISTEMCI-4: yayindan sonra secici "Sadece Kriz Masasi"na doner
  assert.equal(picked(), 'admin', 'yayin sonrasi secim');
  assert.equal(composer.classList.contains('is-collapsed'), true, 'yayindan sonra kutu yeniden kapanir');

  // denetim: baska yerden (oteki Kriz Masasi cihazi) gelen bulten bildirilir
  const other = applyOp(s, admin, { kind: 'bulletin:add', text: 'BASKA CIHAZ', visibility: { mode: 'public' } }).data.bulletin;
  store.applyPatch({ rev: ++rev, bulletins: { upsert: [other], remove: [] } });
  assert.ok(toastTexts().some((x) => x === 'Yeni bülten: BASKA CIHAZ'), 'baskasinin bulteni bildirilir');

  // ISTEMCI-4: "Herkes" bultenini duzenlemeye basla, Vazgec: secici geri doner
  await wait(80);
  const editBtn = root.all().find((n) => n.tagName === 'BUTTON' && n.getAttribute('title') === 'Düzenle'
    && n.parentNode && n.parentNode.parentNode && n.parentNode.parentNode.textContent.includes(pub.text));
  assert.ok(editBtn, 'duzenle dugmesi');
  editBtn.listeners.click[0]();
  assert.equal(picked(), 'public', 'duzenlerken bultenin gorunurlugu');
  button('Vazgeç').listeners.click[0]();
  assert.equal(picked(), 'admin', 'Vazgec sonrasi secim');
  assert.equal(area().value, '');
});
