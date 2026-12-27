// SPEC-v15 3 (kol A): tur sonu penceresinin akisi. Kurgusal Model BM kriz haritasi oyunu; zararsiz arayuz ve sunucu
// kodu. Iki bolum:
// 1) Pencere (public/js/roundend.js openRoundEnd) kucuk bir sahte DOM ile (v14-saat-istemci kalibi): kim acar, ilk odak,
//    varsayilan isaretler, pasif adimlar ve nedenleri, baglanti yokken "Uygula", ilk hatada durma, "(Yapildi)",
//    "Kalanlari uygula", bulten taslagi en son ve iki dilli. Sunucu cagrilari enjekte edilen sahte op ile.
// 2) Gercek sunucu (os.tmpdir() altinda gecici veri klasoru, 127.0.0.1 port 0): planSteps + runSteps gercek soket
//    op'uyla; tur ilerletmeden once kaydedilir (geri yuklenince eski tarih), delegeye tur basligi ya da karsilastirma
//    gitmez, tek session:update tek geri al adimidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { io as ioc } from 'socket.io-client';
import { bariyer } from '../yardimcilar/bekle.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = memoryStorage();
globalThis.localStorage.setItem('nomos.lang', 'tr');
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;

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
    this.checked = false;
    this.tabIndex = 0;
    this.id = '';
    this.value = '';
    this.className = '';
  }
  get classList() {
    const self = this;
    const list = () => String(self.className || '').split(/\s+/).filter(Boolean);
    return {
      add: (...c) => { self.className = [...new Set([...list(), ...c])].join(' '); },
      remove: (...c) => { self.className = list().filter((x) => !c.includes(x)).join(' '); },
      contains: (c) => list().includes(c),
      toggle: (c, on) => { const want = on === undefined ? !list().includes(c) : !!on; if (want) self.classList.add(c); else self.classList.remove(c); return want; },
    };
  }
  get isConnected() { let x = this; while (x.parentNode) x = x.parentNode; return x === globalThis.document.body; }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get lastElementChild() { const c = this.children; return c[c.length - 1] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  set innerHTML(v) { this.childNodes = []; const s = String(v).replace(/<[^>]*>/g, ''); if (s) this.append(new FakeText(s)); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); }
  getAttribute(k) {
    if (k in this.attrs) return this.attrs[k];
    if (k.startsWith('data-')) { const d = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()); return d in this.dataset ? String(this.dataset[d]) : null; }
    return null;
  }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.childNodes.push(n); } }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  focus() { globalThis.document.activeElement = this; }
  select() { this.selected = true; }
  all() { const out = []; const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } }; walk(this); return out; }
  querySelectorAll(sel) { const parts = sel.split(',').map((s) => s.trim()); return this.all().filter((n) => parts.some((p) => matchOne(n, p))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  fire(ev) { return Promise.all((this.listeners[ev] || []).map((fn) => fn({ type: ev, target: this, preventDefault() {}, stopPropagation() {} }))); }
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
const modalRoot = new FakeEl('div'); modalRoot.id = 'modal-root';
const toastRoot = new FakeEl('div'); toastRoot.id = 'toast-root';
body.append(modalRoot, toastRoot);

const { store } = await import('../../public/js/store.js');
const RE = await import('../../public/js/roundend.js');

const admin = { id: 'p_admin1', role: 'admin', name: 'Kriz Masası' };
const delegate = { id: 'p_del001', role: 'delegate', name: 'Delege' };
function sessionWith({ gameDate = '2026-11-16', conditions, me = admin } = {}) {
  store.viewAsId = null;
  store.presenting = false;
  store.setState({
    session: { id: 's_test01', name: 'Komite', settings: { ...(gameDate ? { gameDate } : {}), ...(conditions ? { conditions } : {}) } },
    me, profiles: [admin, delegate], layers: [], items: [], groups: [], bulletins: [], log: [], online: [],
  });
  store.connected = true;
}
const ROUNDS = [
  { id: 'n_r1', name: 'Tur 1 sonu', nameEn: '', createdAt: 100 },
  { id: 'n_r2', name: 'Tur 2 sonu', nameEn: '', createdAt: 200 },
];
const CMP = { from: { id: 'n_r2', name: 'Tur 2 sonu' }, to: { id: 'n_new', name: 'Kayıt 3' }, items: { added: { total: 2 } }, battles: { total: 1 } };

function fakeOp(script = {}) {
  const calls = [];
  const fn = async (kind, payload) => {
    calls.push({ kind, payload });
    const h = script[kind];
    if (typeof h === 'function') return h(payload);
    if (h instanceof Error) throw h;
    if (h !== undefined) return h;
    if (kind === 'snapshot:create') return { snapshot: { id: 'n_new', name: payload.name, createdAt: 300 } };
    if (kind === 'snapshot:compare') return { compare: CMP };
    if (kind === 'session:update') {
      Object.assign(store.raw.session.settings, payload.patch.settings);
      return {};
    }
    return {};
  };
  fn.calls = calls;
  return fn;
}

// Pencereyi acar, ilk cizimi bekler; { done (Promise), box, steps, apply, cancel }
async function openWin(deps) {
  const done = RE.openRoundEnd(deps);
  await wait(50);
  // odak zamanlayiciyla gelir: yuklu makinede 50 ms yetmiyor (sure asilirsa iddialar gercek hatayi soyler)
  for (let i = 0; i < 40 && modalRoot.lastElementChild && document.activeElement !== modalRoot.querySelector('input.re-name'); i++) await wait(25);
  const backdrop = modalRoot.lastElementChild;
  if (!backdrop) return { done, box: null };
  const box = backdrop.querySelector('.modal');
  const steps = box.querySelectorAll('fieldset.re-step');
  const step = (n) => {
    const s = steps[n - 1];
    return { box: s, cb: s.querySelector('input.re-cb'), status: s.querySelector('p.re-status'), title: s.querySelector('span.re-step-title'), body: s.querySelector('div.re-step-body') };
  };
  const btns = box.querySelectorAll('button.btn');
  return {
    done, box, step,
    apply: btns.find((b) => b.classList.contains('primary')),
    cancel: btns.find((b) => !b.classList.contains('primary') && !b.classList.contains('sm')),
    name: box.querySelector('input.re-name'),
    days: box.querySelector('input.re-days'),
    preview: box.querySelector('p.re-preview'),
    reason: box.querySelector('p.re-reason'),
    time: box.querySelector('select.re-time'),
  };
}
const isOpen = () => modalRoot.children.length > 0;
const composed = [];
store.on('bulletin:compose', (text) => composed.push(text));

// ================================================================ pencere

test('pencere: Kriz Masasi acar; ilk odak ad kutusu; varsayilan isaretler; onizleme; Enter dinleyicisi yok', async () => {
  sessionWith();
  const op = fakeOp();
  const w = await openWin({ op, listRounds: async () => ROUNDS });
  assert.ok(w.box, 'pencere acildi');
  assert.equal(document.activeElement, w.name, 'ilk odak ad kutusu (K-7), onay kutusu degil');
  assert.equal(w.name.value, 'Kayıt 3');
  assert.deepEqual([1, 2, 3, 4].map((n) => w.step(n).cb.checked), [true, true, false, true]);
  assert.deepEqual([1, 2, 3, 4].map((n) => w.step(n).cb.disabled), [false, false, false, false]);
  assert.equal(w.preview.textContent, '16/11/2026 → 17/11/2026');
  assert.equal(w.preview.getAttribute('aria-live'), 'polite');
  assert.equal(w.apply.textContent, 'Uygula');
  assert.equal(w.apply.disabled, false);
  assert.equal(w.box.querySelector('select.re-from').value, 'n_r2', 'onceki tur');
  assert.ok(!(w.name.listeners.keydown || []).length, 'Enter Uygula yapmaz: ad kutusunda tus dinleyicisi yok');
  assert.ok(!document.querySelector('form'), 'form yok (Enter gondermez)');
  await w.cancel.fire('click');
  assert.equal(await w.done !== undefined, true);
  assert.equal(isOpen(), false);
  assert.equal(op.calls.length, 0, 'vazgecince hicbir islem gitmez');
});

test('pencere: hizli dugmeler gun sayisini oyun tarihinden yazar (SPEC-v46 AR-17); adim kapaliyken pasif', async () => {
  sessionWith();
  const w = await openWin({ op: fakeOp(), listRounds: async () => ROUNDS });
  const quick = w.box.querySelectorAll('button.btn.sm');
  assert.deepEqual(quick.map((b) => b.textContent), ['+1 gün', '+1 hafta', '+1 ay', '+3 ay']);
  const after = [];
  for (const b of quick) { await b.fire('click'); after.push([w.days.value, w.preview.textContent.slice(-10)]); }
  assert.deepEqual(after, [['1', '17/11/2026'], ['7', '23/11/2026'], ['30', '16/12/2026'], ['92', '16/02/2027']]);
  w.step(2).cb.checked = false;
  await w.step(2).cb.fire('change');
  assert.ok(quick.every((b) => b.disabled));
  await w.cancel.fire('click');
});

test('pencere: varsayilanlarla uygula; sira, tek session:update, pencere kapanir, iki dilli taslak en son', async () => {
  sessionWith();
  composed.length = 0;
  const op = fakeOp();
  const w = await openWin({ op, listRounds: async () => ROUNDS });
  await w.apply.fire('click');
  const st = await w.done;
  assert.equal(isOpen(), false);
  assert.deepEqual(op.calls.map((c) => c.kind), ['snapshot:create', 'snapshot:compare', 'session:update']);
  assert.deepEqual(op.calls[0].payload, { name: 'Kayıt 3', nameEn: 'Save point 3' });
  assert.deepEqual(op.calls[1].payload, { from: 'n_r2', to: 'n_new' });
  assert.deepEqual(op.calls[2].payload, { patch: { settings: { gameDate: '2026-11-17' } } });
  assert.equal(st.finished, true);
  assert.equal(composed.length, 1, 'bulten kutusuna bir kez, store.emit ile');
  const [tr, en] = composed[0].split('\n\n');
  assert.ok(tr.startsWith('Oyun tarihi: 17/11/2026 · Gündüz · Açık\nKayıt karşılaştırması ("Tur 2 sonu" → "Kayıt 3")'), tr);
  assert.ok(en.startsWith('Game date: 17/11/2026 · Day · Clear\nSave point comparison'), en);
  const msgs = toastRoot.all().filter((n) => n.classList.contains('toast')).map((n) => n.textContent);
  // son dogrulama Y-3: fiil "alindi", cift tirnak, bildirim turu tanimli ('ok')
  assert.ok(msgs.some((m) => m.includes('Tamamlandı: "Kayıt 3" kayıt noktası alındı, tarih 17/11/2026.')), msgs.join(' | '));
  const done = toastRoot.all().filter((n) => n.classList.contains('toast') && n.textContent.startsWith('Tamamlandı:'));
  assert.equal(done.length, 1);
  assert.equal(done[0].classList.contains('ok'), true, 'tanimli bildirim turu');
  assert.equal(done[0].classList.contains('success'), false);
});

test('pencere: saat ve hava secilince adim 3 kendiliginden isaretlenir; 2+3 tek session:update', async () => {
  sessionWith();
  const op = fakeOp();
  const w = await openWin({ op, listRounds: async () => ROUNDS });
  w.step(1).cb.checked = false; await w.step(1).cb.fire('change');
  w.step(4).cb.checked = false; await w.step(4).cb.fire('change');
  w.time.value = 'night';
  await w.time.fire('change');
  assert.equal(w.step(3).cb.checked, true);
  await w.apply.fire('click');
  await w.done;
  assert.deepEqual(op.calls.map((c) => c.kind), ['session:update']);
  assert.deepEqual(op.calls[0].payload.patch.settings, { gameDate: '2026-11-17', conditions: { time: 'night', weather: 'clear' } });
});

test('pencere: ilk hatada durur; biten adim isaretli + pasif + "(Yapildi)" + status satiri; "Kalanlari uygula"', async () => {
  sessionWith();
  composed.length = 0;
  let fail = true;
  const op = fakeOp({ 'snapshot:compare': () => { if (fail) throw new Error('Bu kriz turunun dosyası yok'); return { compare: CMP }; } });
  const w = await openWin({ op, listRounds: async () => ROUNDS });
  await w.apply.fire('click');
  assert.equal(isOpen(), true, 'pencere acik kalir');
  const s1 = w.step(1);
  assert.equal(s1.cb.checked, true, 'biten adim isaretli kalir (K-8)');
  assert.equal(s1.cb.disabled, true);
  assert.ok(s1.title.textContent.includes('(Yapıldı)'), s1.title.textContent);
  assert.equal(s1.status.getAttribute('role'), 'status');
  assert.equal(s1.status.textContent, 'Bu adım yapıldı.');
  assert.equal(s1.box.dataset.state, 'done');
  const s4 = w.step(4);
  assert.equal(s4.box.dataset.state, 'error');
  assert.equal(s4.status.textContent, 'Bu kriz turunun dosyası yok');
  assert.equal(w.step(2).box.dataset.state, 'on', 'tarih adimi calismadi');
  assert.equal(store.raw.session.settings.gameDate, '2026-11-16');
  assert.equal(w.apply.textContent, 'Kalanları uygula');
  assert.equal(composed.length, 0);
  fail = false;
  await w.apply.fire('click');
  await w.done;
  assert.deepEqual(op.calls.map((c) => c.kind), ['snapshot:create', 'snapshot:compare', 'snapshot:compare', 'session:update']);
  assert.equal(composed.length, 1);
});

test('pencere: vazgecilirse yapilan adimlar bildirimde; bulten taslagi konmaz', async () => {
  sessionWith();
  composed.length = 0;
  const op = fakeOp({ 'session:update': new Error('Reddedildi') });
  const w = await openWin({ op, listRounds: async () => ROUNDS });
  await w.apply.fire('click');
  assert.equal(isOpen(), true);
  await w.cancel.fire('click');
  await w.done;
  assert.equal(composed.length, 0, 'kapatma vazgecmedir');
  const msgs = toastRoot.all().filter((n) => n.classList.contains('toast')).map((n) => n.textContent);
  assert.ok(msgs.some((m) => m.startsWith('Yarım kaldı:')), msgs.join(' | '));
});

test('pencere: zaman asimi + liste yok -> belirsiz bildirim, tarih calismaz, adim 1 kilitli', async () => {
  sessionWith();
  let listOk = true;
  const timeout = Object.assign(new Error('Sunucu yanıt vermedi'), { code: 'timeout' });
  const op = fakeOp({ 'snapshot:create': timeout });
  const w = await openWin({ op, listRounds: async () => { if (!listOk) throw timeout; return ROUNDS; } });
  listOk = false;
  await w.apply.fire('click');
  assert.equal(isOpen(), true);
  assert.equal(w.step(1).status.textContent, RE.UNKNOWN_TEXT.tr);
  assert.equal(w.step(1).cb.disabled, true, 'listeyle cozulmeden yeniden gonderilmez');
  assert.deepEqual(op.calls.map((c) => c.kind), ['snapshot:create']);
  const msgs = toastRoot.all().filter((n) => n.classList.contains('toast')).map((n) => n.textContent);
  assert.ok(msgs.some((m) => m.includes(RE.UNKNOWN_TEXT.tr)));
  await w.cancel.fire('click');
  await w.done;
});

test('pencere: tarih yoksa adim 2 pasif ve nedeni yazili; onceki tur yoksa adim 4 pasif', async () => {
  sessionWith({ gameDate: '' });
  const w = await openWin({ op: fakeOp(), listRounds: async () => [] });
  const s2 = w.step(2);
  assert.equal(s2.cb.checked, false);
  assert.equal(s2.cb.disabled, true);
  const note = s2.body.querySelectorAll('p.re-note').find((n) => !n.hidden);
  assert.equal(note.textContent, 'Oyun tarihi yok. Tarihi üstteki tarih yongasından ekleyin.');
  assert.equal(w.days.disabled, true);
  const s4 = w.step(4);
  assert.equal(s4.cb.checked, false);
  assert.equal(s4.cb.disabled, true);
  assert.ok(s4.body.textContent.includes('Karşılaştırılacak önceki kayıt yok.'));
  assert.equal(w.name.value, 'Kayıt 1');
  // baska sekme tarihi eklerse adim acilir (canli onizleme)
  store.raw.session.settings.gameDate = '2026-01-31';
  store.emit('change', { full: true });
  assert.equal(s2.cb.disabled, false);
  assert.equal(w.days.disabled, true, 'kutu isaretsizken alanlar pasif');
  s2.cb.checked = true; await s2.cb.fire('change');
  assert.equal(w.days.disabled, false);
  assert.equal(w.preview.textContent, '31/01/2026 → 01/02/2026');
  await w.cancel.fire('click');
  await w.done;
});

test('pencere: gecersiz gun sayisi aria-invalid ve hata satiri; Uygula hicbir islem gondermez', async () => {
  sessionWith();
  const op = fakeOp();
  const w = await openWin({ op, listRounds: async () => ROUNDS });
  for (const v of ['0', '-1', '2.5', '400', 'abc']) {
    w.days.value = v;
    await w.days.fire('input');
    assert.equal(w.days.getAttribute('aria-invalid'), 'true', v);
    assert.ok(w.days.getAttribute('aria-describedby'));
  }
  await w.apply.fire('click');
  assert.equal(op.calls.length, 0);
  assert.equal(isOpen(), true);
  assert.equal(w.step(2).box.dataset.state, 'error');
  await w.cancel.fire('click');
  await w.done;
});

test('pencere: hicbir adim yoksa Uygula pasif ve "En az bir adım seçin"; baglanti yokken pasif, gelince acilir', async () => {
  sessionWith();
  const w = await openWin({ op: fakeOp(), listRounds: async () => ROUNDS });
  for (const n of [1, 2, 4]) { w.step(n).cb.checked = false; await w.step(n).cb.fire('change'); }
  assert.equal(w.apply.disabled, true);
  assert.equal(w.reason.textContent, 'En az bir adım seçin');
  w.step(1).cb.checked = true; await w.step(1).cb.fire('change');
  assert.equal(w.apply.disabled, false);
  store.connected = false;
  store.emit('connection', false);
  assert.equal(w.apply.disabled, true);
  assert.ok(w.reason.textContent.startsWith('Bağlantı yok'));
  store.connected = true;
  store.emit('connection', true);
  assert.equal(w.apply.disabled, false);
  assert.equal(w.reason.hidden, true);
  await w.cancel.fire('click');
  await w.done;
});

test('pencere: delege, taraf gozu ve sunumda acilmaz; ikinci kez ust uste acilmaz', async () => {
  sessionWith({ me: delegate });
  assert.equal(await RE.openRoundEnd({ op: fakeOp(), listRounds: async () => ROUNDS }), null);
  assert.equal(isOpen(), false);
  sessionWith();
  store.viewAsId = delegate.id;
  assert.equal(await RE.openRoundEnd({ op: fakeOp(), listRounds: async () => ROUNDS }), null);
  sessionWith();
  store.presenting = true;
  assert.equal(await RE.openRoundEnd({ op: fakeOp(), listRounds: async () => ROUNDS }), null);
  assert.equal(isOpen(), false);
  sessionWith();
  const w = await openWin({ op: fakeOp(), listRounds: async () => ROUNDS });
  assert.equal(await RE.openRoundEnd({ op: fakeOp(), listRounds: async () => ROUNDS }), null, 'acikken ikincisi acilmaz');
  assert.equal(modalRoot.children.length, 1);
  // acikken taraf gozune gecilirse Uygula pasif
  store.viewAsId = delegate.id;
  store.emit('viewAs', delegate.id);
  assert.equal(w.apply.disabled, true);
  store.viewAsId = null;
  await w.cancel.fire('click');
  await w.done;
});

// ================================================================ inceleme duzeltmeleri (v15-duzeltme.md)

test('inceleme R3-1/R3-2/R3-3: gecersiz gun sayisinda odak gun kutusunda; hata tek yerde; "Uygula" kalir; duzeltince hata kalkar', async () => {
  sessionWith();
  const op = fakeOp();
  const w = await openWin({ op, listRounds: async () => ROUNDS });
  w.days.value = '999';
  await w.days.fire('input');
  await w.apply.fire('click');
  await wait(20);
  assert.equal(document.activeElement, w.days, 'odak hatali alanda, fieldset ya da body degil (R3-1)');
  const s2 = w.step(2);
  assert.equal(s2.box.dataset.state, 'error');
  assert.equal(s2.box.getAttribute('aria-invalid'), null, 'odak alamayan fieldset aria-invalid tasimaz');
  const errLine = s2.body.querySelector('p.re-error');
  assert.equal(errLine.hidden, false);
  assert.equal(errLine.textContent, 'Gün sayısı 1 ile 365 arasında bir tam sayı olmalı');
  assert.equal(s2.status.textContent, '', 'ayni cumle durum satirinda ikinci kez yazilmaz (R3-3)');
  assert.equal(w.apply.textContent, 'Uygula', 'hicbir adim yapilmadi: "Kalanlari uygula" degil (R3-3)');
  // deger duzeltilince adimin hata durumu kalkar (R3-2)
  w.days.value = '3';
  await w.days.fire('input');
  assert.notEqual(s2.box.dataset.state, 'error');
  assert.equal(s2.status.textContent, '');
  assert.equal(errLine.hidden, true);
  assert.equal(w.preview.textContent, '16/11/2026 → 19/11/2026');
  assert.equal(op.calls.length, 0);
  // sunucu hatasi ise duzenlemeyle silinmez: durum satiri kalir
  await w.cancel.fire('click');
  await w.done;
  const op2 = fakeOp({ 'snapshot:compare': new Error('Bu kriz turunun dosyası yok') });
  const w2 = await openWin({ op: op2, listRounds: async () => ROUNDS });
  await w2.apply.fire('click');
  assert.equal(w2.step(4).status.textContent, 'Bu kriz turunun dosyası yok');
  w2.name.value = 'Baska ad';
  await w2.name.fire('input');
  assert.equal(w2.step(4).status.textContent, 'Bu kriz turunun dosyası yok', 'sunucu hatasi kalir');
  assert.equal(w2.apply.textContent, 'Kalanları uygula');
  await w2.cancel.fire('click');
  await w2.done;
});

test('inceleme R2-3: pencere acikken oyun tarihi baska sekmede degisirse hicbir adim calismaz; ikinci basista yeni tarihten ilerler', async () => {
  sessionWith();
  composed.length = 0;
  const op = fakeOp();
  const w = await openWin({ op, listRounds: async () => ROUNDS });
  // ikinci Kriz Masasi sekmesinin tur sonu tarihi ilerletti
  store.raw.session.settings.gameDate = '2026-11-17';
  store.emit('change', { session: true });
  await w.apply.fire('click');
  assert.equal(op.calls.length, 0, 'tur kaydedilmedi, tarih ilerlemedi');
  assert.equal(isOpen(), true);
  assert.equal(w.step(2).status.textContent,
    'Oyun tarihi pencere açıldıktan sonra değişti (17/11/2026). Önizlemeye bakın; yine de ilerletmek için yeniden uygulayın.');
  assert.equal(w.apply.textContent, 'Uygula');
  assert.equal(w.preview.textContent, '17/11/2026 → 18/11/2026');
  await w.apply.fire('click');
  await w.done;
  assert.deepEqual(op.calls.map((c) => c.kind), ['snapshot:create', 'snapshot:compare', 'session:update']);
  assert.deepEqual(op.calls[2].payload, { patch: { settings: { gameDate: '2026-11-18' } } });
  assert.equal(composed.length, 1);
});

test('dogrulama Y-1: araya giren gun hatasi tarih uyarisini yutmaz; onay kutusu degisince yerel hata kalkar', async () => {
  sessionWith();
  composed.length = 0;
  const op = fakeOp();
  const w = await openWin({ op, listRounds: async () => ROUNDS });
  store.raw.session.settings.gameDate = '2026-11-17';
  store.emit('change', { session: true });
  w.days.value = '999';
  await w.days.fire('input');
  await w.apply.fire('click');
  await wait(20);
  assert.equal(w.step(2).box.dataset.state, 'error', 'gun hatasi');
  // onay kutusu degisimi de yerel hatayi temizler (F24)
  w.step(3).cb.checked = true;
  await w.step(3).cb.fire('change');
  assert.equal(w.step(2).box.dataset.state, 'on', 'baska bir adimin kutusu degisince eski yerel hata durmaz');
  w.step(3).cb.checked = false;
  await w.step(3).cb.fire('change');
  w.days.value = '1';
  await w.days.fire('input');
  await w.apply.fire('click');
  await wait(20);
  assert.equal(op.calls.length, 0, 'gun hatasindan sonra da tarih uyarisi verilir, hicbir adim calismaz');
  assert.equal(w.step(2).status.textContent,
    'Oyun tarihi pencere açıldıktan sonra değişti (17/11/2026). Önizlemeye bakın; yine de ilerletmek için yeniden uygulayın.');
  assert.equal(document.activeElement, w.step(2).cb, 'tarih uyarisinda odak adim 2 kutusunda (F14)');
  await w.apply.fire('click');
  await w.done;
  assert.deepEqual(op.calls[2].payload, { patch: { settings: { gameDate: '2026-11-18' } } });
});

test('inceleme R2-3 kalani: tarih uyarisinda tur listesi yeniden okunur; dokunulmamis ad ve onceki tur tazelenir', async () => {
  sessionWith();
  composed.length = 0;
  const op = fakeOp();
  const later = [...ROUNDS, { id: 'n_r3', name: 'Tur 3 sonu', nameEn: '', createdAt: 250 }];
  let listCalls = 0;
  const listRounds = async () => (listCalls++ === 0 ? ROUNDS : later);
  const w = await openWin({ op, listRounds });
  const from = w.box.querySelector('select.re-from');
  assert.equal(w.name.value, 'Kayıt 3');
  assert.equal(from.value, 'n_r2');
  // oteki sekme "Tur 3 sonu"yu kaydetti ve tarihi ilerletti
  store.raw.session.settings.gameDate = '2026-11-17';
  store.emit('change', { session: true });
  await w.apply.fire('click');
  await wait(30);
  assert.equal(op.calls.length, 0);
  assert.equal(w.name.value, 'Kayıt 4', 'ayni adla ikinci tur kaydedilmesin: oneri tazelendi');
  assert.equal(from.value, 'n_r3', 'onceki tur da oteki sekmenin kaydettigi tur');
  assert.deepEqual(from.children.map((o) => o.getAttribute('value')), ['n_r3', 'n_r2', 'n_r1']);
  await w.apply.fire('click');
  await w.done;
  assert.equal(op.calls[0].payload.name, 'Kayıt 4');
  assert.deepEqual(op.calls[1].payload, { from: 'n_r3', to: 'n_new' });

  // Kriz Masasi adi ve onceki turu kendi sectiyse dokunulmaz
  sessionWith();
  const op2 = fakeOp();
  listCalls = 0;
  const w2 = await openWin({ op: op2, listRounds });
  const from2 = w2.box.querySelector('select.re-from');
  w2.name.value = 'Ateskes turu';
  await w2.name.fire('input');
  from2.value = 'n_r1';
  await from2.fire('change');
  store.raw.session.settings.gameDate = '2026-11-17';
  store.emit('change', { session: true });
  await w2.apply.fire('click');
  await wait(30);
  assert.equal(w2.name.value, 'Ateskes turu');
  assert.equal(from2.value, 'n_r1');
  await w2.cancel.fire('click');
  await w2.done;
});

test('inceleme R2-3/R3-3 saf: planSteps expectedDate; applyLabel yalniz yapilan isi sayar', () => {
  const form = { save: { on: true, name: 'Tur 3 sonu' }, date: { on: true, days: '1' }, cond: { on: false }, compare: { on: false } };
  const changed = RE.planSteps(form, { gameDate: '2026-11-17', expectedDate: '2026-11-16' });
  assert.equal(changed.tasks.length, 0);
  assert.equal(changed.error.step, 2);
  assert.equal(changed.error.vars.date, '17/11/2026');
  assert.equal(RE.planSteps(form, { gameDate: '2026-11-16', expectedDate: '2026-11-16' }).error, null);
  assert.equal(RE.planSteps(form, { gameDate: '2026-11-16' }).error, null, 'expectedDate verilmezse eski davranis');
  // tarih adimi kapaliyken denetlenmez
  assert.equal(RE.planSteps({ ...form, date: { on: false } }, { gameDate: '2026-11-17', expectedDate: '2026-11-16' }).error, null);
  const st = { ...RE.initialState(), error: { step: 2, message: 'x', local: true } };
  assert.equal(RE.applyLabel(st).tr, 'Uygula');
  assert.equal(RE.applyLabel({ ...RE.initialState(), unknown: true }).tr, 'Kalanları uygula');
  assert.equal(RE.applyLabel({ ...RE.initialState(), done: { 1: true }, error: { step: 4, message: 'y' } }).tr, 'Kalanları uygula');
});

test('inceleme R2-5/R3-5: adim 4 notu gorunurlugu secicideki adla soyler ("Sadece Kriz Masası" / "Crisis Staff only")', async () => {
  sessionWith();
  const w = await openWin({ op: fakeOp(), listRounds: async () => ROUNDS });
  assert.ok(w.step(4).body.textContent.includes("görünürlük 'Sadece Kriz Masası' ile başlar"), w.step(4).body.textContent);
  assert.equal(w.step(4).body.textContent.includes('Yalnız Kriz Masası'), false);
  await w.cancel.fire('click');
  await w.done;
  const src = fs.readFileSync(new URL('public/js/roundend.js', ROOT), 'utf8');
  assert.ok(src.includes("visibility starts as 'Crisis Staff only'"));
  const upd = fs.readFileSync(new URL('public/js/panels/updates.js', ROOT), 'utf8');
  assert.ok(upd.includes("admin: () => t('Sadece Kriz Masası', 'Crisis Staff only')"), 'secicideki ad');
});

// ================================================================ gercek sunucu

const { startServer } = await import('../../server/index.js');
const { SOCKET_TOKEN_PARAM } = await import('../../server/realtime.js');
const TAB = 'sekmeAnahtari_0000151';

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v15-tursonu-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, b) => {
    const res = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    return res.json();
  };
  const connect = (token, tab) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: tab ? { token, tab } : { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    // istemci api.js op() gibi: basari data, hata Error
    c.op = (kind, payload = {}) => new Promise((res, rej) => {
      sock.emit('op', { kind, ...payload }, (r) => { if (r && r.ok) res(r.data); else rej(new Error(r && r.error ? r.error : 'reddedildi')); });
    });
    c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
  });
  try {
    await fn({ post, connect });
  } finally {
    for (const s of socks) { s.removeAllListeners(); s.disconnect(); }
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('canli: tur sonu akisi; tur ilerletmeden once kaydedilir; delegeye tur/karsilastirma gitmez; Ctrl+Z yalniz tarih', async () => {
  await withServer(async ({ post, connect }) => {
    const created = await post('/api/sessions', { name: 'Tur sonu', adminUsername: 'masa', adminPassword: 'v15-tur-sonu-1' });
    const A = await connect(created.token, TAB);
    await A.op('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate' });
    const login = await post('/api/login', { code: created.code, username: 'dela', password: 'pw-dela' });
    const D = await connect(login.token);
    await A.op('session:update', { patch: { settings: { gameDate: '2026-11-16' } } });
    const r1 = await A.op('snapshot:create', { name: 'Tur 1 sonu', nameEn: '' });
    const list0 = (await A.op('snapshot:list', {})).snapshots;
    assert.equal(RE.compareChoices(list0).defaultId, r1.snapshot.id);
    await bariyer(D);
    const d0 = D.msgs.length;

    const form = {
      save: { on: true, name: `Tur ${RE.roundNumberFor(list0)} sonu` },
      date: { on: true, days: '1' },
      cond: { on: true, time: 'night', weather: 'rain' },
      compare: { on: true, fromId: RE.compareChoices(list0).defaultId },
    };
    const plan = RE.planSteps(form, { gameDate: A.state().session.settings.gameDate || '2026-11-16' }, RE.initialState());
    assert.equal(plan.error, null);
    const st = await RE.runSteps(plan.tasks, RE.initialState(), {
      op: A.op, listRounds: async () => (await A.op('snapshot:list', {})).snapshots, knownIds: new Set(list0.map((x) => x.id)),
    });
    assert.equal(st.finished, true, JSON.stringify(st.error));
    assert.equal(st.cmp.from.id, r1.snapshot.id);
    assert.equal(st.cmp.to.id, st.savedId, 'karsilastirma yeni turla');
    assert.equal(st.cmp.to.name, 'Tur 2 sonu');
    const text = RE.roundEndBulletinText(st.cmp, { gameDate: '2026-11-17', conditions: { time: 'night', weather: 'rain' } });
    assert.ok(text.startsWith('Oyun tarihi: 17/11/2026 · Gece · Yağmurlu\n'));

    // delege: yalniz oturum ayari yamasi; tur basligi, karsilastirma ya da gunluk yok
    await bariyer(D);
    const dm = D.msgs.slice(d0);
    const raw = JSON.stringify(dm);
    assert.ok(!raw.includes('Tur 2 sonu'), 'tur adi delegeye gitmez');
    assert.ok(!raw.includes(st.savedId), 'tur kimligi delegeye gitmez');
    assert.ok(!dm.some((m) => m.data && m.data.log && m.data.log.length), 'gunluk gitmez');
    const sess = dm.filter((m) => m.event === 'patch' && m.data.session).map((m) => m.data.session);
    assert.ok(sess.some((s) => s.settings && s.settings.gameDate === '2026-11-17' && s.settings.conditions.time === 'night'));
    assert.equal(dm.filter((m) => m.event === 'patch' && m.data.session && m.data.session.settings).length, 1, 'tek yayin');

    // Ctrl+Z: tek adimda tarih ve kosullar birlikte geri; tur listesi aynen
    const before = (await A.op('snapshot:list', {})).snapshots.length;
    await A.op('history:undo', {});
    const after = (await A.op('snapshot:list', {})).snapshots.length;
    assert.equal(after, before);
    await bariyer(A);
    const s = A.state();
    const last = [...A.msgs].reverse().find((m) => m.event === 'patch' && m.data.session && m.data.session.settings)?.data.session.settings;
    assert.equal(last.gameDate, '2026-11-16');
    assert.notEqual((last.conditions || {}).time, 'night', 'kosullar da ayni adimda geri (once hic yoktu)');
    assert.ok(s);

    // ileri al, sonra yeni turu geri yukle: tur ilerletmeden once kaydedildigi icin eski tarih gelir
    await A.op('history:redo', {});
    await A.op('snapshot:restore', { id: st.savedId });
    await bariyer(A);
    const restored = [...A.msgs].reverse().find((m) => (m.event === 'patch' && m.data.session && m.data.session.settings) || m.event === 'state');
    const settings = restored.event === 'state' ? restored.data.session.settings : restored.data.session.settings;
    assert.equal(settings.gameDate, '2026-11-16', '"Tur 2 sonu" geri yuklenince 2. turun tarihi gelir');
  });
});

test('canli: tur kaydi reddedilince (gecersiz ad) tarih degismez, ikinci basista kalanlar calisir', async () => {
  await withServer(async ({ post, connect }) => {
    const created = await post('/api/sessions', { name: 'Tur sonu 2', adminUsername: 'masa', adminPassword: 'v15-tur-sonu-2' });
    const A = await connect(created.token, TAB);
    await A.op('session:update', { patch: { settings: { gameDate: '2026-12-31' } } });
    let bad = true;
    const op = (kind, payload) => (kind === 'snapshot:create' && bad ? A.op(kind, { ...payload, name: { kotu: 1 } }) : A.op(kind, payload));
    const form = { save: { on: true, name: 'Tur 1 sonu' }, date: { on: true, days: '1' }, cond: { on: false }, compare: { on: false } };
    let st = await RE.runSteps(RE.planSteps(form, { gameDate: '2026-12-31' }, RE.initialState()).tasks, RE.initialState(), { op, listRounds: async () => [], knownIds: new Set() });
    assert.equal(st.error.step, 1);
    assert.ok(st.error.message.length > 0);
    await bariyer(A);
    assert.equal((await A.op('snapshot:list', {})).snapshots.length, 0);
    const settingsNow = () => [...A.msgs].reverse().find((m) => m.event === 'patch' && m.data.session && m.data.session.settings)?.data.session.settings;
    assert.equal(settingsNow().gameDate, '2026-12-31', 'tur yokken tarih ilerlemez');
    bad = false;
    st = await RE.runSteps(RE.planSteps(form, { gameDate: '2026-12-31' }, st).tasks, st, { op, listRounds: async () => [], knownIds: new Set() });
    assert.equal(st.finished, true);
    await bariyer(A);
    assert.equal(settingsNow().gameDate, '2027-01-01', 'yil sonu');
    assert.equal((await A.op('snapshot:list', {})).snapshots.length, 1);
  });
});
