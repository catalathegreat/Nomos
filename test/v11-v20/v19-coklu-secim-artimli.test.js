// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v19 teknik kolu: coklu secim paneli artimli
// cizim (SPEC-v18 10.5, YOL-HARITASI "Teknik saglik" madde 7). 500 oge seciliyken secili bir ogenin kendisi degisince
// panel 500 satiri bastan kuruyordu (tarayicida 12-24 ms, Kaydir'da 83-103 ms; uygulama-teknik.md). Artik satirlar
// ogeye anahtarli ve kalici: yalniz imzasi (tur + ad) degisen satir yeniden kurulur, liste kabi ve kaydirma yerinde,
// ust bloklar yalniz metinleri degisince kurulur (harita panelinin artimli cizimiyle ayni desen, layers.js).
// Sahte DOM: test/v18-panel-sahte-dom.js (insertBefore, replaceWith, odak duzeltmesi, yapisal dokum).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { installFakeDom, FakeEl, serialize } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
// Dugum kimligi karsilastirmasi: assert.equal hata iletisinde 3000 dugumluk sahte agaci dokup dakikalarca surer
function same(a, b, msg = 'ayni dugum degil') { assert.ok(a === b, msg); }
function differ(a, b, msg = 'ayni dugum') { assert.ok(a !== b, msg); }
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

const { body } = installFakeDom();
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
const panelEl = new FakeEl('div'); panelEl.id = 'multisel'; panelEl.hidden = true;
const mapEl = new FakeEl('div'); mapEl.id = 'map';
const modalRoot = new FakeEl('div'); modalRoot.id = 'modal-root';
body.append(panelEl, mapEl, modalRoot);

// olcum kancasi: performance.measure cagrilari sayilir
const measures = [];
const realMeasure = performance.measure.bind(performance);
performance.measure = (name, opts) => { measures.push(name); return realMeasure(name, opts); };
// kurulan eleman sayisi
let created = 0;
const realCreate = document.createElement;
document.createElement = (tag) => { created++; return realCreate(tag); };

const { store } = await import('../../public/js/store.js');
const MP = await import('../../public/js/panels/multisel-panel.js');

const ADMIN = { id: 'p_admin', role: 'admin', username: 'km', displayName: 'Kriz Masası', groupIds: [] };
const N = 600;
const ids = Array.from({ length: N }, (_, i) => `i${String(i).padStart(4, '0')}`);
function fresh() {
  store.reset();
  store.setState({
    session: { id: 's_v19ms', rev: 1, name: 'Deneme' },
    me: ADMIN,
    profiles: [ADMIN],
    groups: [],
    layers: [
      { id: 'l_a', name: 'Birinci', order: 0, visibility: { mode: 'public' } },
      { id: 'l_b', name: 'İkinci', order: 1, visibility: { mode: 'public' } },
    ],
    items: ids.map((id, i) => ({
      id, layerId: 'l_a', type: i % 7 === 0 ? 'line' : 'marker', title: `Öğe ${i}`,
      geometry: i % 7 === 0 ? { type: 'LineString', coordinates: [[i * 0.01, 1], [i * 0.01, 2]] } : { type: 'Point', coordinates: [i * 0.01, 1] },
      visibility: { mode: 'inherit' },
    })),
    countries: {},
    palette: [],
  });
  store.connected = true;
}
const ctx = { store, op: async () => ({}), map: null };
fresh();
MP.initMultiSelPanel(ctx);

const sel = ids.slice(0, 500);
const rows = () => panelEl.querySelectorAll('.zm-msel-row');
const rowIds = () => rows().map((r) => r.dataset.id);
const ul = () => panelEl.querySelector('.zm-msel-rows');
const raw = (id) => store.rawItem(id);
const patch = (items) => store.applyPatch({ items: { upsert: items } });
function select500() {
  store.selectMany([]);
  fresh();
  store.selectMany(sel);
  assert.equal(rows().length, 500);
}

test('secili bir ogenin adi degisince yalniz o satir yeniden kurulur; 499 satir, liste kabi ve details ayni dugum', () => {
  select500();
  const before = rows();
  const list = ul();
  const details = panelEl.querySelector('details.zm-msel-list');
  created = 0;
  patch([{ ...raw(sel[100]), title: 'Yeni ad' }]);
  const after = rows();
  assert.equal(after.length, 500);
  same(ul(), list, 'liste kabi ayni');
  same(panelEl.querySelector('details.zm-msel-list'), details, 'details ayni');
  let kept = 0;
  for (let i = 0; i < 500; i++) if (after[i] === before[i]) kept++;
  assert.equal(kept, 499);
  differ(after[100], before[100]);
  assert.equal(after[100].querySelector('.zm-msel-row-name').textContent, 'Yeni ad');
  assert.equal(after[100].dataset.id, sel[100]);
  assert.deepEqual(rowIds(), sel, 'sira secim sirasi');
  // tek satir: li + 2 span + 2 dugme; ust bloklar metinleri degismedigi icin kurulmaz
  assert.ok(created <= 5, `kurulan eleman ${created}`);
});

test('Kaydir ya da konum yamasi (500 upsert, ad ve tur ayni) hicbir satiri kurmaz; kaydirma konumu korunur', () => {
  select500();
  const before = rows();
  ul().scrollTop = 400;
  created = 0;
  patch(sel.map((id) => {
    const it = raw(id);
    const g = it.geometry.type === 'Point' ? { type: 'Point', coordinates: [it.geometry.coordinates[0] + 0.1, 1] } : it.geometry;
    return { ...it, geometry: g };
  }));
  assert.equal(created, 0, 'hic eleman kurulmadi');
  const after = rows();
  for (let i = 0; i < 500; i++) same(after[i], before[i]);
  assert.equal(ul().scrollTop, 400, 'liste basa sicramadi');
});

test('ust bloklar: ozet ve eylem alt yazilari degisince guncellenir (gorunurluk, durum, katman)', () => {
  select500();
  const vis = () => panelEl.querySelector('[data-msel-key="vis"] .zm-msel-btn-sub').textContent;
  const lay = () => panelEl.querySelector('[data-msel-key="layer"] .zm-msel-btn-sub').textContent;
  const st = () => panelEl.querySelector('[data-msel-key="status"] .zm-msel-btn-sub').textContent;
  assert.equal(vis(), 'Katman gibi'); // SPEC-v28 6
  assert.equal(lay(), 'Birinci');
  patch([{ ...raw(sel[3]), visibility: { mode: 'admin' }, layerId: 'l_b', status: 'planned' }]);
  assert.equal(vis(), 'Karışık');
  assert.equal(lay(), 'Karışık');
  assert.equal(st(), 'Karışık');
  patch([{ ...raw(sel[3]), visibility: { mode: 'inherit' }, layerId: 'l_a', status: 'active' }]);
  assert.equal(vis(), 'Katman gibi');
  assert.equal(lay(), 'Birinci');
  assert.equal(panelEl.querySelector('.zm-msel-title').textContent, '500 öğe seçili');
  // yapi ayni: #multisel > :not(.zm-msel-head) kurali (multisel.css) icin dogrudan cocuk sirasi
  assert.deepEqual(panelEl.children.map((n) => n.className.split(' ')[0]), ['zm-msel-head', 'zm-msel-units', 'zm-unit-actions', 'zm-upkeep', 'zm-msel-bulk', 'zm-msel-nudges', 'zm-msel-list']);
});

test('secim degisince: kalan satirlar ayni dugum, cikan satir kalkar, eklenen gelir; sira secim sirasi', () => {
  select500();
  const before = new Map(rows().map((r) => [r.dataset.id, r]));
  const next = [...sel.slice(1, 300), ids[550], ...sel.slice(300)];
  store.selectMany(next);
  assert.deepEqual(rowIds(), store.selectedItemIds());
  const after = rows();
  assert.equal(after.length, 500);
  assert.ok(!after.some((r) => r.dataset.id === sel[0]));
  for (const r of after) if (before.has(r.dataset.id)) same(r, before.get(r.dataset.id), `${r.dataset.id} yeniden kuruldu`);
});

test('secili oge silinince satiri kalkar (secim dogrulamasi), digerleri yerinde', () => {
  select500();
  const before = rows();
  store.applyPatch({ items: { remove: [sel[10]] } });
  const after = rows();
  assert.equal(after.length, 499);
  assert.ok(!after.some((r) => r.dataset.id === sel[10]));
  same(after[0], before[0]);
  same(after[498], before[499]);
});

test('esdegerlik: artimli yamalardan sonra panel, ayni durumdan bos panele tam cizimle yapisal olarak ayni', () => {
  select500();
  patch([{ ...raw(sel[7]), title: 'Bir' }, { ...raw(sel[8]), visibility: { mode: 'admin' } }]);
  patch([{ ...raw(sel[499]), title: '' }]);
  store.selectMany([...sel.slice(0, 250), ids[599], ...sel.slice(250, 499)]);
  const incremental = serialize(panelEl);
  // ayni durum, bos panel: secim temizlenip ayni kume yeniden secilir
  const keep = store.selectedItemIds();
  store.selectMany([]);
  assert.equal(panelEl.hidden, true);
  store.selectMany(keep);
  assert.equal(serialize(panelEl), incremental);
});

test('odak: satirdaki dugme odakliyken baska satir degisirse odak yerinde; kendi satiri kurulursa ayni dugmeye doner', () => {
  select500();
  const focusBtn = rows()[20].querySelector('.zm-msel-focus');
  focusBtn.focus();
  patch([{ ...raw(sel[21]), title: 'Komsu' }]);
  same(document.activeElement, focusBtn, 'ilgisiz satir: odak ayni dugumde');
  patch([{ ...raw(sel[20]), title: 'Kendisi' }]);
  differ(document.activeElement, focusBtn);
  assert.equal(document.activeElement.dataset.mselKey, `focus-${sel[20]}`, 'yeni satirin ayni dugmesi');
  assert.ok(document.activeElement.isConnected);
});

test('odak: Kaydir dugmesi odakliyken 500 upsert gelince dugme ayni dugum ve odakli kalir', () => {
  select500();
  const nudge = panelEl.querySelector('[data-msel-key="nudge-right"]');
  nudge.focus();
  patch(sel.map((id) => ({ ...raw(id), geometry: { type: 'Point', coordinates: [5, 5] } })));
  same(panelEl.querySelector('[data-msel-key="nudge-right"]'), nudge);
  same(document.activeElement, nudge);
});

test('ilgisiz yama ve ayni imza: panel cizilmez; cizimler zm-msel-render olcumunu yazar', () => {
  select500();
  measures.length = 0;
  created = 0;
  patch([{ ...raw(ids[590]), title: 'Başka' }]);
  assert.equal(created, 0);
  patch([{ ...raw(sel[0]), title: 'Değişti' }]);
  assert.ok(measures.includes('zm-msel-render'));
});

test('baglanti kopunca eylem dugmeleri pasif, gelince acik (ust bloklar kalici olsa da)', () => {
  select500();
  const copy = () => panelEl.querySelector('[data-msel-key="copy"]');
  store.connected = false;
  store.emit('connection', false);
  assert.equal(copy().disabled, true);
  patch([{ ...raw(sel[1]), title: 'Bağlantısız' }]);
  assert.equal(copy().disabled, true, 'yama sonrasi da pasif');
  store.connected = true;
  store.emit('connection', true);
  assert.equal(copy().disabled, false);
});

test('kaynak: satir imzasi tur ve ad; render tek giris, olcum kancasi; clear(root) yalniz secim bosalinca', () => {
  const src = read('public/js/panels/multisel-panel.js');
  assert.match(src, /const MEASURE = 'zm-msel-render';/);
  assert.match(src, /function rowSignature\(it\) \{\n {2}return `\$\{it\.type\}\\n\$\{itemTitle\(it\)\}`;\n\}/);
  assert.equal((src.match(/clear\(root\)/g) || []).length, 2, 'bos secim ve ilk kurulum');
});

test('saglayici dugumleri (registerMultiAction): Kaydir yamasi saglayiciyi cagirmaz; secim degisimi ve disaridan render(true) yeniler', () => {
  select500();
  let calls = 0;
  let pressed = 'false';
  const off = MP.registerMultiAction(({ ids: got }) => {
    calls++;
    const b = new FakeEl('button');
    b.dataset.mselKey = 'extra';
    b.setAttribute('aria-pressed', pressed);
    b.textContent = `Ek ${got.length}`;
    return b;
  });
  try {
    const extra = () => panelEl.querySelector('[data-msel-key="extra"]');
    assert.ok(extra(), 'saglayici dugumu eylem izgarasinda');
    same(extra().parentNode, panelEl.querySelector('.zm-msel-actions'));
    const first = extra();
    calls = 0;
    patch(sel.map((id) => ({ ...raw(id), geometry: { type: 'Point', coordinates: [7, 7] } })));
    assert.equal(calls, 0, 'Kaydir: saglayici cagrilmadi');
    same(extra(), first);
    pressed = 'true';
    MP.render(true);
    assert.equal(calls, 1, 'disaridan zorlanan cizim saglayiciyi cagirir');
    assert.equal(extra().getAttribute('aria-pressed'), 'true');
    store.selectMany(sel.slice(0, 499));
    assert.equal(extra().textContent, 'Ek 499', 'secim degisince saglayici yeni kimliklerle');
  } finally {
    off();
  }
  assert.equal(panelEl.querySelector('[data-msel-key="extra"]'), null, 'kayit silinince dugum kalkar');
});
