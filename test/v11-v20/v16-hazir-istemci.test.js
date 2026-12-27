// SPEC-v16 6 (kol D): hazir kriz guncellemeleri, istemci. Kurgusal Model BM kriz haritasi ve masa oyunu; zararsiz
// arayuz kodu. Burada: mergeComposed paket kipinde 'blocked'; yayin onayi metni (publishSummary: sayilar, atlananlar,
// K-14 bag uyarisi, K-21 tur eki, son satir); K-16 odak hedefi; D-1 bolum yalniz Kriz Masasinda; sahte DOM ile
// Gelismeler paneli: "Yeni hazir guncelleme" kutuyu paket kipine alir, kaydetmek bulletin:add GONDERMEZ (K-8), serit,
// resetDraft kipi temizler, "Hazir olarak sakla" taslagi pakete cevirir, meta yamada bolum yenilenir (K-10, D-2),
// kendi yayini yeni bulten bildirimi uretmez (K-13), satir kalkinca odak (K-16).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

// ---------------------------------------------------------------- sahte DOM (test/v15-bulten-konum-istemci.test.js kalibi)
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
    this.focused = 0;
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c),
      contains: (c) => cls.has(c) || this.className.split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
  }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get lastElementChild() { return this.children.at(-1) || null; }
  get isConnected() { let x = this; while (x.parentNode) x = x.parentNode; return x === globalThis.document.body || x.isRoot === true; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  set innerHTML(v) { this.childNodes = []; this.html = v; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener() {}
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); n.parentNode = this; this.childNodes.push(n); } }
  prepend(...nodes) { for (const n of nodes) { n.parentNode = this; this.childNodes.unshift(n); } }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  closest() { return null; }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  focus() { this.focused++; globalThis.document.activeElement = this; }
  blur() {}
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
function memStore() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
const local = memStore();
local.setItem('nomos.lang', 'tr');
globalThis.localStorage = local;
globalThis.sessionStorage = memStore();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.Node = FakeNode;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
const roots = new Map();
const body = new FakeEl('body');
globalThis.document = {
  documentElement: new FakeEl('html'),
  body,
  activeElement: null,
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => roots.get(id) || null,
  querySelector: () => null,
  addEventListener: () => {},
  removeEventListener: () => {},
};
const mount = (id, tag = 'div') => { const n = new FakeEl(tag); body.append(n); roots.set(id, n); return n; };

const { mergeComposed } = await import('../../public/js/compose-draft.js');
const { store, isMetaPatch } = await import('../../public/js/store.js');
const P = await import('../../public/js/panels/prepared.js');

function world() {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Hazır', admin });
  const d1 = makeProfile({ username: 'lubnan', role: 'delegate', passHash: FAKE_HASH, displayName: 'Lübnan' });
  const d2 = makeProfile({ username: 'israil', role: 'delegate', passHash: FAKE_HASH, displayName: 'İsrail' });
  s.profiles.push(d1, d2);
  const run = (kind, payload = {}) => applyOp(s, admin, { kind, ...payload });
  const hid = run('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const mk = (title, x = {}) => run('item:create', { item: { type: 'marker', layerId: hid.id, title, geometry: { type: 'Point', coordinates: [35.5, 33.8] }, ...x } }).data.item;
  return { s, admin, d1, d2, run, hid, mk };
}

test('mergeComposed: hazir guncelleme duzenlenirken disaridan metin karismaz; paket yamasi meta yamadir', () => {
  assert.equal(mergeComposed({ preparedId: 'pr_abcdefgh', text: 'paket notu' }, 'rapor', 2000).action, 'blocked');
  assert.equal(mergeComposed({ preparedId: null, text: '' }, 'rapor', 2000).action, 'set');
  assert.equal(isMetaPatch({ rev: 3, session: { prepared: [] } }), true, 'harita ve oteki paneller yeniden cizilmez');
});

test('publishSummary: sayilar, zaten acik, atlananlar, bag uyarisi (K-14), tur eki (K-21), son satir, engeller', () => {
  const { s, d1, mk, hid } = world();
  const a = mk('Gizli A', { visibility: { mode: 'admin' } });
  const st = buildFullState(s);
  const pkg = {
    id: 'pr_abcdefgh', text: 'Limanda patlama', visibility: { mode: 'custom', allowedProfiles: [d1.id], allowedGroups: [] },
    media: [{ id: 'md_aaaaaaaaaaaa', mime: 'image/png', bytes: 1, name: 'a.png', w: 1, h: 1 }], itemId: a.id,
    reveal: { layers: [hid.id], items: ['itm_silindi99'] }, saveRound: true, roundName: 'Sabah turu',
  };
  const sum = P.publishSummary(st, pkg);
  const text = sum.lines.map((l) => l.text).join('\n');
  assert.match(text, /^Limanda patlama/);
  assert.match(text, /1 görsel/);
  assert.match(text, /Kimler görecek: Lübnan/);
  assert.match(text, /Haritada açılacak: 1 katman/);
  assert.match(text, /Artık olmayan 1 şey atlanacak\./);
  assert.match(text, /Açılan katmanlarda kendi görünürlüğü olan 1 öğe gizli kalacak\./);
  assert.match(text, /Bağlı öğe bu kitleye gizli kalacak; bülten haritada yer göstermeden gider\./);
  assert.match(text, /Önce kayıt noktası alınacak: Sabah turu\. Bu kayda dönmek açılan öğeleri yeniden gizler; bülten kalır\./);
  assert.equal(sum.lines.at(-1).text, 'Yayın geri alınamaz. Bülteni sonra silebilir, öğeleri elle gizleyebilirsiniz.');
  assert.equal(sum.blocked, null);
  assert.equal(text.includes('—'), false, 'uzun tire yok');
  // engeller sunucuyla ayni metin
  assert.equal(P.publishSummary(st, { id: 'pr_x', text: '', visibility: { mode: 'public' } }).blocked, 'Bülten boş olamaz: bir not yazın ya da görsel ekleyin');
  assert.match(P.publishSummary(st, { id: 'pr_x', text: 'x', reveal: { items: [a.id] } }).blocked, /Yalnız Kriz Masasına görünen/);
  assert.match(P.publishSummary(st, { id: 'pr_x', text: 'x', visibility: { mode: 'custom', allowedProfiles: ['p_silindi12'], allowedGroups: [] } }).blocked, /artık yok/);
  // duzenlenen paket uyarisi
  assert.match(P.publishSummary(st, { id: 'pr_x', text: 'x', visibility: { mode: 'public' } }, { editing: true }).lines.map((l) => l.text).join(), /kaydedilmemiş değişiklikler yayına girmez/);
});

test('focusAfterRemoval (K-16): sonraki, yoksa onceki, liste bosaldiysa null', () => {
  assert.equal(P.focusAfterRemoval(['a', 'b', 'c'], 'b'), 'c');
  assert.equal(P.focusAfterRemoval(['a', 'b', 'c'], 'c'), 'b');
  assert.equal(P.focusAfterRemoval(['a'], 'a'), null);
});

test('buildPreparedSection (D-1): delegede, taraf gozunde ve sunumda null; Kriz Masasinda bolum', () => {
  const { s, admin, d1 } = world();
  store.setState({ ...buildFullState(s), me: { ...d1 } });
  assert.equal(P.buildPreparedSection(), null, 'delege');
  store.setState({ ...buildFullState(s), me: { ...admin } });
  assert.ok(P.buildPreparedSection(), 'Kriz Masasi');
  store.setViewAs(d1.id);
  assert.equal(P.buildPreparedSection(), null, 'taraf gozu');
  store.setViewAs(null);
  store.setPresenting(true);
  assert.equal(P.buildPreparedSection(), null, 'sunum');
  store.setPresenting(false);
  assert.ok(P.buildPreparedSection());
});

// ================================================================ Gelismeler paneli (sahte DOM)

function fakeSocketFactory(onOp) {
  return () => {
    const sock = {
      connected: true, auth: {},
      on() { return sock; },
      emit(ev, payload, ack) { if (ev === 'op') onOp(payload, ack); },
      removeAllListeners() {},
      disconnect() { sock.connected = false; },
    };
    return sock;
  };
}

test('panel: yeni paket kutuyu paket kipine alir, kaydetmek yayinlamaz (K-8); Hazir olarak sakla; meta yamada bolum yenilenir; kendi yayini bildirim uretmez', async () => {
  const root = mount('panel-updates');
  const toasts = mount('toast-root');
  const modalRoot = mount('modal-root');
  mount('left-tab-updates-badge', 'span');
  mount('left-tab-updates', 'button');
  const { s, admin, d1, mk } = world();
  const secret = mk('Gizli birlik', { visibility: { mode: 'admin' } });
  let rev = 100;
  const sent = [];
  let holdAck = false; // yayinda yama ack'ten once gelir (K-13)
  globalThis.io = fakeSocketFactory((payload, ack) => {
    sent.push(payload);
    let res;
    try { res = applyOp(s, admin, payload, {}); } catch (e) { ack({ ok: false, error: e.message, errorEn: e.messageEn }); return; }
    setTimeout(() => {
      if (!res.readOnly) {
        const patch = { rev: ++rev };
        if (res.changed.prepared) patch.session = { prepared: s.prepared || [] };
        if (res.changed.bulletins.size) patch.bulletins = { upsert: s.bulletins.filter((b) => res.changed.bulletins.has(b.id)), remove: [] };
        if (res.changed.items.size) patch.items = { upsert: s.items.filter((i) => res.changed.items.has(i.id)), remove: [] };
        store.applyPatch(patch);
      }
      setTimeout(() => ack({ ok: true, data: res.data }), holdAck ? 30 : 5);
    }, 5);
  });
  const api = await import('../../public/js/api.js');
  const panel = await import('../../public/js/panels/updates.js');
  store.setState({ ...buildFullState(s), me: { ...admin } });
  api.connectSocket('jeton');
  store.setConnected(true);
  panel.initUpdatesPanel();
  store.setState({ ...buildFullState(s), me: { ...admin } });
  await wait(80);
  const byCls = (c, from = root) => from.all().find((n) => n.className.split(' ').includes(c));
  const allCls = (c, from = root) => from.all().filter((n) => n.className.split(' ').includes(c));
  const click = (n) => n.listeners.click[0]();
  const textArea = () => root.all().find((n) => n.tagName === 'TEXTAREA');
  const rows = () => allCls('prep-row');
  assert.ok(byCls('prep-section'), 'bolum Kriz Masasinda');
  assert.equal(rows().length, 0);
  assert.match(byCls('prep-help').textContent, /Oturumdan önce bülten/);
  assert.equal(byCls('prep-strip').hidden, true, 'serit normal kipte gizli');

  // 1) Yeni hazir guncelleme -> paket kipi
  click(byCls('prep-new'));
  await wait(60);
  assert.deepEqual(sent, [], 'SPEC-v46 AR-23: kayit ilk kaydetmede dogar');
  assert.equal(byCls('prep-strip').hidden, false, 'serit gorunur');
  assert.match(byCls('prep-strip').textContent, /Hazır güncelleme düzenleniyor; kaydetmek yayınlamaz\./);
  assert.equal(byCls('upd-submit').textContent, 'Hazır güncellemeyi kaydet');
  assert.equal(byCls('prep-keep').hidden, true, 'paket kipinde "Hazir olarak sakla" yok');
  // gorunurluk Herkes, metin, kaydet: bulletin:add gitmez
  const vis = root.all().find((n) => n.tagName === 'SELECT');
  vis.value = 'public';
  vis.listeners.change[0]();
  textArea().value = 'Limanda patlama';
  textArea().listeners.input[0]();
  assert.equal(byCls('upd-submit').textContent, 'Hazır güncellemeyi kaydet', 'gorunurluk Herkes olsa da yayin demez');
  click(byCls('upd-submit'));
  await wait(80);
  assert.deepEqual(sent.map((x) => x.kind), ['prepared:save']);
  assert.equal(rows().length, 1, 'meta yamada bolum yenilendi (K-10)');
  assert.equal(sent.some((x) => x.kind === 'bulletin:add'), false, 'K-8: paket kipinde bulten yayinlanmaz');
  assert.equal(s.bulletins, undefined, 'sunucuda bulten yok');
  assert.equal(s.prepared[0].text, 'Limanda patlama');
  assert.equal(s.prepared[0].visibility.mode, 'public');
  assert.equal(byCls('prep-strip').hidden, true, 'resetDraft kipi temizledi');
  assert.equal(byCls('upd-submit').textContent, 'Sadece Kriz Masası için kaydet', 'secici Kriz Masasina dondu');
  // vazgecilen yeni paketten kayit kalmaz
  click(byCls('prep-new'));
  await wait(40);
  click(allCls('btn').find((n) => n.textContent === 'Vazgeç'));
  await wait(40);
  assert.deepEqual([sent.length, rows().length, byCls('prep-strip').hidden], [1, 1, true]);

  // 2) Hazir olarak sakla: normal taslak pakete doner
  textArea().value = 'Taslak not';
  textArea().listeners.input[0]();
  assert.equal(byCls('prep-keep').hidden, false);
  click(byCls('prep-keep'));
  await wait(80);
  assert.equal(sent.at(-1).kind, 'prepared:save');
  assert.equal(sent.at(-1).text, 'Taslak not');
  assert.equal(sent.some((x) => x.kind === 'bulletin:add'), false);
  assert.equal(rows().length, 2);
  assert.equal(textArea().value, '', 'kutu bosaldi');

  // 3) Duzenle -> disaridan gelen metin pakete karismaz
  click(byCls('prep-edit', rows()[0]));
  await wait(50);
  assert.equal(textArea().value, 'Limanda patlama');
  store.emit('bulletin:compose', 'Rapor metni');
  await wait(20);
  assert.equal(textArea().value, 'Limanda patlama', 'metin karismadi');
  click(allCls('btn').find((n) => n.textContent === 'Vazgeç'));
  await wait(20);
  assert.equal(textArea().value, 'Rapor metni', 'bekleyen metin duzenleme bitince kutuya');
  click(allCls('btn').find((n) => n.textContent === 'Vazgeç'));
  await wait(20);

  // 4) yukari/asagi: uc dugmeler pasif, tasima sonrasi odak ayni dugmede
  assert.equal(byCls('prep-up', rows()[0]).disabled, true);
  assert.equal(byCls('prep-down', rows()[1]).disabled, true);
  const secondId = rows()[1].dataset.id;
  click(byCls('prep-up', rows()[1]));
  await wait(60);
  assert.equal(rows()[0].dataset.id, secondId);
  assert.equal(globalThis.document.activeElement, byCls('prep-down', rows()[0]), 'uca gelen satirda odak oteki oka');

  // 5) yayin: ayarlar yerine dogrudan sunucuya oge ekle, onay penceresi, kendi yayini bildirim uretmez
  applyOp(s, admin, { kind: 'prepared:update', id: s.prepared[1].id, reveal: { items: [secret.id] } });
  store.applyPatch({ rev: ++rev, session: { prepared: s.prepared } });
  await wait(20);
  holdAck = true;
  const nToast = toasts.children.length;
  click(byCls('prep-publish', rows()[1]));
  await wait(20);
  const dlg = modalRoot.all();
  const lines = dlg.filter((n) => n.className.split(' ').includes('prep-line')).map((n) => n.textContent);
  assert.ok(lines.some((l) => /Haritada açılacak: 1 öğe/.test(l)), lines.join('|'));
  assert.equal(lines.at(-1), 'Yayın geri alınamaz. Bülteni sonra silebilir, öğeleri elle gizleyebilirsiniz.');
  const buttons = dlg.filter((n) => n.tagName === 'BUTTON' && n.className.split(' ').includes('btn'));
  assert.deepEqual(buttons.map((b) => b.textContent), ['Vazgeç', 'Yayınla'], 'Vazgec ilk dugme');
  click(buttons[1]);
  await wait(120);
  assert.equal(sent.at(-1).kind, 'prepared:publish');
  assert.equal(s.bulletins.length, 1);
  assert.equal(s.items.find((i) => i.id === secret.id).visibility.mode, 'public');
  assert.equal(rows().length, 1, 'paket listeden kalkti');
  const newToasts = toasts.children.slice(nToast).map((n) => n.textContent);
  assert.equal(newToasts.some((x) => /Yeni bülten/.test(x)), false, `K-13: kendi yayini bildirim degil (${newToasts.join(' | ')})`);
  assert.ok(newToasts.some((x) => /Hazır güncelleme yayınlandı; açılan: 1 öğe/.test(x)));
  assert.equal(globalThis.document.activeElement, byCls('prep-publish', rows()[0]), 'K-16: odak kalan satirin Yayinla dugmesine');
  holdAck = false;

  // 6) sil: liste bosalinca odak "Yeni hazir guncelleme"
  click(byCls('prep-delete', rows()[0]));
  await wait(20);
  click(modalRoot.all().find((n) => n.tagName === 'BUTTON' && n.textContent === 'Sil'));
  await wait(80);
  assert.equal(rows().length, 0);
  assert.equal(globalThis.document.activeElement, byCls('prep-new'), 'K-16: liste bos, odak Yeni dugmesinde');

  // 7) v16 duzeltme R4-1: kutu X surumunde; baska sekme notu degistirir (Y); Ayarlar Y'den kaydeder. Kutunun
  // bekcisi X'te kalmali: kutu kaydi "baska sekmede degisti" ile reddedilir, B'nin notu ezilmez.
  applyOp(s, admin, { kind: 'prepared:save', text: 'A metni' });
  store.applyPatch({ rev: ++rev, session: { prepared: s.prepared } });
  await wait(20);
  click(byCls('prep-edit', rows()[0]));
  await wait(60);
  const pid = s.prepared[0].id;
  applyOp(s, admin, { kind: 'prepared:update', id: pid, ifUpdatedAt: s.prepared[0].updatedAt, text: 'B sekmesinin metni' });
  store.applyPatch({ rev: ++rev, session: { prepared: s.prepared } });
  await wait(20);
  click(byCls('prep-settings', rows()[0]));
  await wait(20);
  click(modalRoot.all().find((n) => n.tagName === 'BUTTON' && n.textContent === 'Kaydet'));
  await wait(80);
  assert.equal(sent.at(-1).kind, 'prepared:update', 'ayarlar kaydedildi');
  textArea().value = 'A sekmesinin metni';
  textArea().listeners.input[0]();
  click(byCls('upd-submit'));
  await wait(80);
  assert.equal(s.prepared[0].text, 'B sekmesinin metni', 'R4-1: baska sekmenin notu sessizce ezilmedi');
  assert.equal(byCls('prep-strip').hidden, false, 'ret sonrasi kutu paket kipinde kalir');

  // 8) v16 duzeltme R4-6: paket kipindeyken bulten "Duzenle": "Yazma kutusunda" yongasi hemen kalkar
  const chipText = () => allCls('prep-chip', rows()[0]).map((n) => n.textContent).join('|');
  assert.match(chipText(), /Yazma kutusunda/);
  click(root.all().find((n) => n.tagName === 'BUTTON' && n.getAttribute('aria-label') === 'Düzenle'));
  assert.doesNotMatch(chipText(), /Yazma kutusunda/, 'R4-6: yonga ayni anda kalkti');
  click(allCls('btn').find((n) => n.textContent === 'Vazgeç'));
  await wait(20);

  // 9) R4-7 (N39): duzenlenen paket baska sekmede silinince kutu normal kipe doner
  click(byCls('prep-edit', rows()[0]));
  await wait(40);
  assert.equal(byCls('prep-strip').hidden, false);
  applyOp(s, admin, { kind: 'prepared:delete', id: pid });
  store.applyPatch({ rev: ++rev, session: { prepared: s.prepared || [] } });
  await wait(40);
  assert.equal(byCls('prep-strip').hidden, true, 'N39: sahipsiz paket kipi kapandi');
  assert.equal(byCls('upd-submit').textContent === 'Hazır güncellemeyi kaydet', false);
  void d1;
});

test('kaynak sozlesmeleri: submit ilk satirda preparedId dalina ayrilir; resetDraft, submitLabel, composerOpen preparedId okur', () => {
  const src = read('public/js/panels/updates.js');
  const body = src.slice(src.indexOf('async function submit() {'));
  const firstLine = body.split('\n').slice(1).find((l) => l.trim() && !l.trim().startsWith('//'));
  assert.match(firstLine, /if \(draft\.preparedId\) return submitPrepared\(\);/);
  const sp = src.slice(src.indexOf('async function submitPrepared() {'), src.indexOf('async function keepAsPrepared() {'));
  assert.equal(sp.includes("'bulletin:add'"), false, 'paket dalinda bulletin:add yok');
  assert.match(src.slice(src.indexOf('function resetDraft() {'), src.indexOf('const composerOpen')), /draft\.preparedId = null;/);
  assert.match(src.slice(src.indexOf('function submitLabel() {')).split('\n')[2], /draft\.preparedId/);
  assert.match(src, /const composerOpen = \(\) => composerFocus \|\| !!draft\.preparedId/);
});
