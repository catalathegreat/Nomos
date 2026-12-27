// Gelistirme plani 9 (buyuk haritada yalniz ekrandakini cizmek) ve 11 (toprak aktar penceresinde Veren ve Alan yan
// yana). Kurgusal Model BM kriz haritasi oyunu; savas mekanigi oyun dengesidir. Rapor: docs/build/plan-harita.md.
// Istemci modulleri tarayici icin yazilmis: '/shared/...' yolunu proje klasorune ceviren bir cozumleme kancasi ve
// ui.el icin kucuk bir sahte DOM ile Node'da yuklenir. Leaflet katmanlarinin haritaya eklenip cikmasi tarayicida
// olculdu (rapor); burada saf karar (cullPlan, itemBox) ve toprak aktar penceresinin durum makinesi sinanir.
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

const memory = new Map([['nomos.lang', 'tr']]);
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => { memory.set(k, String(v)); },
  removeItem: (k) => { memory.delete(k); },
};
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });

// ---------------------------------------------------------------- kucuk sahte DOM (ui.el ve pencere icerigi icin)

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
    this._value = null;
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) || this.className.split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
  }
  get value() { return this._value !== null ? this._value : (this.attrs.value ?? ''); }
  set value(v) { this._value = String(v); }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.replaceChildren(); if (v !== '') this.append(new FakeText(v)); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  dispatch(ev) { for (const fn of [...(this.listeners[ev] || [])]) fn({ target: this, currentTarget: this }); }
  append(...nodes) { for (const n of nodes) { n.parentNode = this; this.childNodes.push(n); } }
  replaceChildren(...nodes) { for (const n of this.childNodes) n.parentNode = null; this.childNodes = []; this.append(...nodes); }
  click() { if (!this.disabled) this.dispatch('click'); }
  focus() {}
  hasClass(c) { return this.className.split(' ').includes(c) || this.classList.contains(c); }
  // sinifa gore arama (yalniz testin kendi yardimcisi)
  all(c) {
    const out = [];
    const walk = (n) => { for (const k of n.children) { if (k.hasClass(c)) out.push(k); walk(k); } };
    walk(this);
    return out;
  }
  one(c) { return this.all(c)[0] || null; }
  inputs() {
    const out = [];
    const walk = (n) => { for (const k of n.children) { if (k.tagName === 'INPUT') out.push(k); walk(k); } };
    walk(this);
    return out;
  }
}
globalThis.Node = FakeNode;
globalThis.document = {
  documentElement: new FakeEl('html'),
  body: new FakeEl('body'),
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: () => null,
  addEventListener: () => {},
  removeEventListener: () => {},
};

const i18n = await import('../../shared/i18n.js');
const ui = await import('../../public/js/ui.js');
const render = await import('../../public/js/render.js');
const countries = await import('../../public/js/countries.js');
const { itemBox, boxHit, cullPlan, CULL_OVER } = render;
const { transferDialog, nextReceiverKey } = await import('../../public/js/countries-transfer.js');

async function inLang(lang, fn) {
  const prev = i18n.getLang();
  i18n.setLang(lang, { reload: false });
  try { return await fn(); } finally { i18n.setLang(prev, { reload: false }); }
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); };

// ================================================================ plan 9: ekran disi ayiklama

const pt = (x, y) => ({ type: 'Point', coordinates: [x, y] });

test('itemBox: nokta, menzil cemberi, poligon, cok parcali, bozuk geometri', () => {
  assert.deepEqual(itemBox({ type: 'marker', geometry: pt(35.5, 33.9) }), [35.5, 33.9, 35.5, 33.9]);
  const c = itemBox({ type: 'circle', geometry: pt(0, 0), radiusKm: 111.2 });
  assert.ok(Math.abs(c[0] + 1) < 1e-9 && Math.abs(c[2] - 1) < 1e-9 && Math.abs(c[1] + 1) < 1e-9 && Math.abs(c[3] - 1) < 1e-9, 'ekvatorda 111,2 km = 1 derece');
  const north = itemBox({ type: 'circle', geometry: pt(10, 60), radiusKm: 111.2 });
  assert.ok(north[2] - 10 > 1.9, 'yuksek enlemde boylam payi genisler');
  const poly = { type: 'Polygon', coordinates: [[[1, 2], [5, 2], [5, 7], [1, 7], [1, 2]]] };
  assert.deepEqual(itemBox({ type: 'polygon', geometry: poly }), [1, 2, 5, 7]);
  const mp = { type: 'MultiPolygon', coordinates: [poly.coordinates, [[[-10, -3], [-8, -3], [-8, -1], [-10, -1], [-10, -3]]]] };
  assert.deepEqual(itemBox({ type: 'polygon', geometry: mp }), [-10, -3, 5, 7]);
  assert.deepEqual(itemBox({ type: 'line', geometry: { type: 'LineString', coordinates: [[0, 0], [3, -4]] } }), [0, -4, 3, 0]);
  assert.equal(itemBox({ type: 'marker', geometry: null }), null);
  assert.equal(itemBox({ type: 'marker', geometry: pt(Number.NaN, 1) }), null);
  assert.equal(itemBox({ type: 'polygon', geometry: { type: 'Polygon', coordinates: [] } }), null);
});

test('boxHit: kesisen, degen ve ayrik kutular', () => {
  assert.equal(boxHit([0, 0, 2, 2], [1, 1, 3, 3]), true);
  assert.equal(boxHit([0, 0, 1, 1], [1, 1, 2, 2]), true, 'kenara degen sayilir');
  assert.equal(boxHit([0, 0, 1, 1], [1.01, 0, 2, 1]), false);
  assert.equal(boxHit(null, [0, 0, 1, 1]), false);
});

// 1100 oge: 0..109 boylam, 0..9 enlem izgarasi. Gorunum [10,0,20,9] civari.
function grid(n = 1100) {
  const out = [];
  for (let i = 0; i < n; i++) out.push({ id: `i${i}`, box: [i % 110, Math.floor(i / 110), i % 110, Math.floor(i / 110)], onMap: false });
  return out;
}
const VIEW = { attachBox: [10, -1, 20, 10], keepBox: [5, -1, 25, 10] };

test(`cullPlan: ${CULL_OVER} ve daha az ogede hepsi cizilir (eski davranis)`, () => {
  const list = grid(CULL_OVER);
  const plan = cullPlan(list, VIEW);
  assert.equal(plan.attach.length, CULL_OVER);
  assert.equal(plan.detach.length, 0);
  // sayi sinirin altina inince onceden cikanlar geri gelir
  const back = cullPlan(grid(50).map((x) => ({ ...x, onMap: false })), VIEW);
  assert.equal(back.attach.length, 50);
});

test('cullPlan: 1100 ogede yalniz gorunum ve payi cizilir, ekran disindakiler cikar', () => {
  const list = grid();
  const plan = cullPlan(list, VIEW);
  assert.equal(plan.attach.length, 11 * 10, 'boylam 10..20, 10 sira');
  assert.ok(plan.attach.every((id) => { const x = Number(id.slice(1)) % 110; return x >= 10 && x <= 20; }));
  // hepsi cizili iken: keepBox disindakiler cikar, keepBox icindekiler kalir
  const drawn = list.map((x) => ({ ...x, onMap: true }));
  const p2 = cullPlan(drawn, VIEW);
  assert.equal(p2.attach.length, 0);
  assert.equal(p2.detach.length, 1100 - 21 * 10, 'boylam 5..25 kalir');
});

test('cullPlan: kenarda gidip gelme yok (cizili oge keepBox icinde kalir, cizili olmayan attachBox ister)', () => {
  const list = grid().map((x) => ({ ...x, onMap: x.box[0] === 22 }));
  const plan = cullPlan(list, VIEW);
  assert.ok(!plan.detach.some((id) => Number(id.slice(1)) % 110 === 22), 'keepBox icindeki cizili oge kalir');
  assert.ok(!plan.attach.some((id) => Number(id.slice(1)) % 110 === 23), 'attachBox disindaki cizilmeyen oge eklenmez');
});

test('cullPlan: secili, duzenlenen, menudeki oge (pinned) ekran disinda da cizilir; kutusu olmayan hep cizilir', () => {
  const list = grid();
  list[1099] = { ...list[1099], onMap: true }; // ekran disi ama secili ve cizili
  list[500] = { ...list[500], box: null };
  const plan = cullPlan(list, { ...VIEW, pinned: new Set(['i0', 'i1099']) });
  assert.ok(plan.attach.includes('i0'), 'secili oge eklenir');
  assert.ok(!plan.detach.includes('i1099'), 'cizili secili oge cikmaz');
  assert.ok(plan.attach.includes('i500'), 'kutusuz (bozuk geometri) oge cizilir');
});

test('cullPlan: kaydirma surerken (moveOnly) yalniz eklenir, cikarma kaydirma bitince', () => {
  const list = grid().map((x) => ({ ...x, onMap: x.box[0] < 5 }));
  const during = cullPlan(list, { ...VIEW, moveOnly: true });
  assert.equal(during.detach.length, 0);
  assert.ok(during.attach.length > 0);
  const after = cullPlan(list, VIEW);
  assert.ok(after.detach.length > 0);
});

test('cullPlan: gorunum kutusu yoksa (harita henuz kurulmadi) hepsi cizilir', () => {
  const plan = cullPlan(grid(), {});
  assert.equal(plan.attach.length, 1100);
});

test('render.js: ayiklama gorunurluk kumesine dokunmaz (store.view ogeleri), secim/duzenleme/menu pinlenir', () => {
  const src = fs.readFileSync(new URL('public/js/render.js', ROOT), 'utf8');
  // cizim kumesi yine visibleItems() = store.view().items (savas sisi ve view-as orada suzulur)
  assert.match(src, /function visibleItems\(\) \{\s*const v = store\.view\(\);/);
  const pinned = src.slice(src.indexOf('function pinnedIds()'), src.indexOf('// Tek oge (yeni kurulan)'));
  for (const k of ['selectedId', 'editingId', 'menuPinId', 'pendingSend']) assert.ok(pinned.includes(k), k);
  assert.match(src, /map\.on\('moveend resize', \(\) => cullNow\(\)\)/); // SPEC-v33 3.8: zoomend'i moveend izler
  assert.match(src, /map\.on\('move', onMapMove\)/);
  // toplu ekleme parca parca (uzaklastirmada uzun gorev olmasin); kuyruktaki cikarma calismadan once yeniden bakar
  const queue = src.slice(src.indexOf('function runCullQueue()'), src.indexOf('let cullQueued = false;'));
  assert.match(queue, /performance\.now\(\) - start < CULL_BUDGET_MS/);
  assert.match(queue, /!pinned\.has\(id\) && !\(keep && e\.box && boxHit\(e\.box, keep\)\)/);
  // kaydirma ara gecisi (yalniz ekleme) suren kuyrugu silmez: yoksa bekleyen cikarmalar kaybolur (tarayicida bulundu)
  const now = src.slice(src.indexOf('function cullNow('), src.indexOf('function runCullQueue()'));
  assert.match(now, /if \(moveOnly && cullPending\(\)\) return;/);
});

// ================================================================ plan 11: toprak aktar penceresi

test('nextReceiverKey: istenen, onceki, ilk; veren kendisine toprak veremez', () => {
  const keys = ['country:SYR', 'country:ISR', 'new'];
  assert.equal(nextReceiverKey(null, keys, 'country:LBN'), 'country:SYR');
  assert.equal(nextReceiverKey('country:ISR', keys, 'country:LBN'), 'country:ISR', 'onceki secim korunur');
  assert.equal(nextReceiverKey('country:ISR', keys, 'country:LBN', 'country:SYR'), 'country:SYR', 'yon cevirmede eski veren');
  assert.equal(nextReceiverKey('country:SYR', keys, 'country:SYR'), 'country:ISR', 'yeni veren alan olamaz');
  assert.equal(nextReceiverKey('x', ['new'], 'country:LBN'), 'new');
  assert.equal(nextReceiverKey('new', keys, 'country:LBN'), 'new', 'yeni devlet secimi korunur');
});

const LBN = { kind: 'country', id: 'LBN', name: 'Lübnan', geom: { type: 'Polygon', coordinates: [] } };
const SYR = { kind: 'country', id: 'SYR', name: 'Suriye', geom: { type: 'Polygon', coordinates: [] } };
const ISR = { kind: 'country', id: 'ISR', name: 'İsrail', geom: { type: 'Polygon', coordinates: [] } };
const STATE = { kind: 'item', id: 'it_state', name: 'Kuzey Devleti', geom: null, item: { kind: 'state' } };
const ALL = [LBN, SYR, ISR, STATE];
const piece = (id) => ({ type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]], id });
function stateFor(g) {
  const receivers = ALL.filter((s) => s.id !== g.id).map((s, i) => ({ ...s, contact: i < 2 ? 10 - i : 0, dist: i < 2 ? 0 : 40 + i }));
  return { cut: { piece: piece(g.id), rest: null, area: 2.5e8, whole: false }, receivers };
}

// Sahte modal: eylemleri elle tiklatir, onOpen'a birincil dugmeyi verir
function harness({ givers = [{ ...LBN, overlap: 2e9 }, { ...SYR, overlap: 1e8 }], compute, ...rest } = {}) {
  const primary = new FakeEl('button');
  const h = { primary, pieces: [], calls: [] };
  h.ui = {
    el: ui.el,
    modal: (opts) => new Promise((resolve) => {
      h.opts = opts;
      h.resolve = resolve;
      opts.onOpen?.({ box: { querySelector: (sel) => (sel === '.modal-foot .btn.primary' ? primary : null) } });
    }),
  };
  h.click = async (label) => {
    const a = h.opts.actions.find((x) => x.label === label);
    const r = a.onClick ? await a.onClick() : undefined;
    if (r === false) return false;
    h.resolve(r !== undefined && r !== true ? r : a.value);
    return r;
  };
  const comp = compute || (async (g) => { h.calls.push(g.id); return stateFor(g); });
  h.result = transferDialog({
    ui: h.ui, givers, first: givers[0], initial: stateFor(givers[0]), compute: comp,
    onPiece: (p) => h.pieces.push(p ? p.id : null), ...rest,
  });
  h.body = () => h.opts.body;
  h.giverCard = () => h.body().one('zm-tr-giver').one('zm-tr-side-name').textContent;
  h.recvCard = () => h.body().one('zm-tr-receiver').one('zm-tr-side-name').textContent;
  h.giverRadios = () => h.body().one('zm-tr-col-giver').inputs();
  h.recvRadios = () => h.body().one('zm-tr-col-receiver').inputs().filter((x) => x.attrs.type === 'radio');
  h.swap = () => h.body().one('zm-tr-swap');
  h.pick = (radio) => { radio.checked = true; radio.dispatch('change'); };
  return h;
}

test('toprak aktar: Veren ve Alan yan yana; baslangic vereni secili taraf, alan sinir komsusu', async () => {
  const h = harness();
  await settle();
  const body = h.body();
  const pair = body.one('zm-tr-pair');
  assert.ok(pair, 'ust serit');
  assert.deepEqual(pair.children.map((c) => (c.hasClass('zm-tr-side') ? c.one('zm-tr-side-label').textContent : 'swap')), ['Veren', 'swap', 'Alan']);
  assert.equal(h.giverCard(), 'Lübnan');
  assert.equal(h.recvCard(), 'Suriye', 'ilk sinir komsusu');
  assert.ok(body.one('zm-tr-cols'), 'iki sutun');
  assert.deepEqual(h.giverRadios().map((r) => r.value), ['country:LBN', 'country:SYR']);
  assert.equal(h.giverRadios()[0].checked, true);
  assert.ok(!h.recvRadios().some((r) => r.value === 'country:LBN'), 'veren Alan listesinde yok');
  assert.equal(h.recvRadios().at(-1).value, 'new', 'yeni devlet en sonda');
  assert.equal(h.primary.disabled, false);
  assert.deepEqual(h.pieces, [null, 'LBN'], 'onizleme verenin parcasi');
  assert.deepEqual(h.calls, [], 'baslangic hesabi tekrar yapilmaz');
  await h.click('Vazgeç');
  assert.equal(await h.result, null);
});

test('toprak aktar: Veren degisince parca, onizleme ve Alan listesi yeniden hesaplanir', async () => {
  const h = harness();
  await settle();
  h.pick(h.recvRadios().find((r) => r.value === 'country:ISR'));
  assert.equal(h.recvCard(), 'İsrail');
  h.pick(h.giverRadios()[1]);
  assert.equal(h.giverCard(), 'Suriye');
  assert.equal(h.recvCard(), '…', 'hesaplanirken');
  assert.equal(h.primary.disabled, true, 'hesaplanirken Aktar kapali');
  await settle();
  assert.deepEqual(h.calls, ['SYR']);
  assert.equal(h.recvCard(), 'İsrail', 'onceki alan secimi korunur');
  assert.ok(!h.recvRadios().some((r) => r.value === 'country:SYR'), 'yeni veren Alan listesinde yok');
  assert.ok(h.recvRadios().some((r) => r.value === 'country:LBN'), 'eski veren artik alan olabilir');
  assert.equal(h.pieces.at(-1), 'SYR');
  // geri donus onbellekten: yeniden hesap yok
  h.pick(h.giverRadios()[0]);
  await settle();
  assert.deepEqual(h.calls, ['SYR']);
  assert.equal(h.giverCard(), 'Lübnan');
  const r = await h.click('Aktar');
  assert.equal(r.giver.id, 'LBN');
  assert.equal(r.target.id, 'ISR');
  assert.equal(r.cut.piece.id, 'LBN', 'kesim secili verenin');
  assert.equal((await h.result).target.id, 'ISR');
});

test('toprak aktar: ⇄ yonu cevirir (alan cizimle ortusuyorsa); ortusmuyorsa kapali', async () => {
  const h = harness();
  await settle();
  assert.equal(h.recvCard(), 'Suriye');
  assert.equal(h.swap().disabled, false, 'Suriye de cizimle ortusuyor');
  h.swap().click();
  await settle();
  assert.equal(h.giverCard(), 'Suriye');
  assert.equal(h.recvCard(), 'Lübnan', 'eski veren alan oldu');
  assert.equal(h.giverRadios()[1].checked, true);
  h.pick(h.recvRadios().find((r) => r.value === 'country:ISR'));
  assert.equal(h.swap().disabled, true, 'İsrail cizimle ortusmuyor: veren olamaz');
  h.pick(h.recvRadios().find((r) => r.value === 'new'));
  assert.equal(h.swap().disabled, true, 'yeni devlet veren olamaz');
  const r = await h.click('Aktar');
  assert.equal(r.giver.id, 'SYR');
  assert.equal(r.target, null, 'yeni devlet');
  assert.equal(r.newName, 'Yeni ülke'); // SPEC-v46 3: haritada kurulan devlet her ekranda ülkedir
});

test('toprak aktar: yeni devlet adi Alan kartinda; suzgecte gizli taraf aktarilmaz', async () => {
  const h = harness();
  await settle();
  h.pick(h.recvRadios().find((r) => r.value === 'new'));
  const nameIn = h.body().one('zm-tr-newname').inputs()[0];
  assert.equal(h.body().one('zm-tr-newname').hidden, false);
  nameIn.value = 'Bekaa Cumhuriyeti';
  nameIn.dispatch('input');
  assert.equal(h.recvCard(), 'Bekaa Cumhuriyeti');
  // suzgec: secili satir gizlenirse ilk gorunen secilir
  h.pick(h.recvRadios().find((r) => r.value === 'country:ISR'));
  const search = h.body().one('zm-tr-search');
  search.value = 'kuzey';
  search.dispatch('input');
  assert.equal(h.recvCard(), 'Kuzey Devleti', 'gizlenen İsrail yerine gorunen ilk taraf');
  const r = await h.click('Aktar');
  assert.equal(r.target.id, 'it_state');
});

test('toprak aktar: eski hesap yeni secimi ezmez; hata pencerede gorunur, Aktar kapali kalir', async () => {
  let release;
  const slow = new Promise((r) => { release = r; });
  const h = harness({
    givers: [{ ...LBN, overlap: 2e9 }, { ...SYR, overlap: 1e8 }, { ...ISR, overlap: 5e7 }],
    compute: async (g) => {
      if (g.id === 'SYR') { await slow; return stateFor(g); }
      if (g.id === 'ISR') throw new Error('Geometri işlemi yapılamadı');
      return stateFor(g);
    },
  });
  await settle();
  h.pick(h.giverRadios()[1]); // SYR, yavas
  await tick();
  assert.equal(await h.click('Aktar'), false, 'hesaplanirken aktarilmaz');
  h.pick(h.giverRadios()[0]); // LBN, onbellekte
  await settle();
  release();
  await settle();
  assert.equal(h.giverCard(), 'Lübnan', 'gec gelen Suriye hesabi secimi degistirmez');
  assert.equal(h.pieces.at(-1), 'LBN');
  h.pick(h.giverRadios()[2]); // ISR, hata
  await settle();
  const status = h.body().one('zm-tr-status');
  assert.equal(status.hidden, false);
  assert.match(status.textContent, /Geometri işlemi yapılamadı/);
  assert.equal(h.primary.disabled, true);
  assert.equal(await h.click('Aktar'), false);
  h.pick(h.giverRadios()[0]);
  await settle();
  assert.equal(status.hidden, true);
  assert.equal(h.primary.disabled, false);
  await h.click('Vazgeç');
});

test('toprak aktar: secili taraf cizimle ortusmuyorsa Alan olarak onerilir ve not gosterilir', async () => {
  const h = harness({
    givers: [{ ...LBN, overlap: 2e9 }],
    preferReceiver: 'country:ISR',
    notice: 'Seçili İsrail çizimle örtüşmüyor',
  });
  await settle();
  assert.equal(h.giverCard(), 'Lübnan');
  assert.equal(h.recvCard(), 'İsrail', 'secili taraf alan');
  assert.match(h.body().one('zm-tr-auto').textContent, /örtüşmüyor/);
  await h.click('Vazgeç');
});

test('toprak aktar penceresi iki dilli (EN)', async () => {
  await inLang('en', async () => {
    const h = harness();
    await settle();
    const labels = h.body().all('zm-tr-side-label').map((n) => n.textContent);
    assert.deepEqual(labels, ['Giver', 'Receiver']);
    assert.equal(h.opts.title, 'Transfer territory');
    assert.deepEqual(h.opts.actions.map((a) => a.label), ['Cancel', 'Transfer']);
    assert.equal(h.swap().attrs['aria-label'], 'Swap direction');
    assert.match(h.body().one('zm-tr-lead').textContent, /Who should receive the territory of Lübnan/);
    await h.click('Cancel');
  });
});

test('toprak aktar kaydi hala tek country:batch; eski "hangi ulke" penceresi kalkti', () => {
  // v19: countries.js bolundu; toprak aktarma akisi ve kaydi countries-transfer.js'te, sendPlan countries-draft.js'te.
  // Olumsuz iddia (eski pencere islevleri yok) butun countries dosyalarinin birlesimine bakar.
  const readSrc = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');
  const src = readSrc('public/js/countries-transfer.js');
  const draftSrc = readSrc('public/js/countries-draft.js');
  const allSrc = ['countries', 'countries-core', 'countries-geo', 'countries-draft', 'countries-labels', 'countries-border',
    'countries-transfer', 'countries-splitmerge', 'countries-capitals'].map((n) => readSrc(`public/js/${n}.js`)).join('\n');
  const flow = src.slice(src.indexOf('export async function transferWithPolygon'), src.indexOf('// ---------------------------------------------------------------- toprak aktarin kaydi'));
  assert.match(flow, /transferDialog\(/);
  assert.match(flow, /applyTransfer\(answer\.giver, answer\.cut, answer\.target, res, answer\.newName, answer\.share\)/);
  assert.ok(!/ctx\.op\(/.test(flow), 'akis dogrudan op gondermez');
  const apply = src.slice(src.indexOf('async function applyTransfer'), src.indexOf('// Islemin sonucu yayin bekliyor mu'));
  assert.match(apply, /sendPlan\(plan,/);
  assert.ok(!/ctx\.op\(/.test(apply));
  const send = draftSrc.slice(draftSrc.indexOf('async function sendPlan'), draftSrc.indexOf('async function sendPlan') + 1500);
  assert.match(send, /country:batch/);
  assert.ok(!/function askGiver|function askReceiver/.test(allSrc));
});
