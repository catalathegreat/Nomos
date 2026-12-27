// Nomos: kurgusal Model BM kriz haritasi. SPEC-v16 3.2 (kol A2) kutu secimi: saf yardimcilar ve denetleyici
// (sahte harita, gercek store.js). Zararsiz arayuz kodu. Sinananlar: Shift+surukle bos harita ve ulke ustunde baslar,
// oge ustunde baslamaz; tamamen icindeki ogeler; kilitli ve yerelde gizli katman disarida; var olan secime ekler;
// 500 tavani; Esc iptali; birakis tiki yutulur; 4 piksel esigi; boxZoom yalniz Kriz Masasi + Sec aracinda kapali.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { store, D, fresh, harness, DEL, read } from '../yardimcilar/v16-surukle-ortak.js';

const shift = { shiftKey: true };

test('saf: boxRect, boxDegrees, boxSelection, boxableItems', () => {
  assert.deepEqual(D.boxRect({ x: 30, y: 5 }, { x: 10, y: 25 }), { left: 10, top: 5, width: 20, height: 20 });
  const map = { containerPointToLatLng: (p) => ({ lng: p.x / 10, lat: -p.y / 10 }) };
  assert.deepEqual(D.boxDegrees(map, { x: 40, y: -40 }, { x: 10, y: -10 }), [1, 1, 4, 4]);
  assert.deepEqual(D.boxSelection(['a', 'b'], ['b', 'c', 'd']), ['a', 'b', 'c', 'd']);
  fresh();
  const ids = D.boxableItems(store.view(), (l) => store.isLayerShown(l)).map((it) => it.id);
  assert.ok(ids.includes('i1') && ids.includes('big'));
  assert.ok(!ids.includes('k1'), 'kilitli katman disarida');
  assert.ok(!ids.includes('g1'), 'yerelde gizlenen katman disarida');
});

test('saf: pressKind karar tablosu', () => {
  const base = { canMulti: true, touch: false, onUi: false, itemId: null, inMulti: false };
  const e = (x = {}) => ({ button: 0, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...x });
  assert.equal(D.pressKind(e(shift), base), 'box', 'Shift bos haritada kutu');
  assert.equal(D.pressKind(e(shift), { ...base, itemId: 'i1' }), null, 'Shift oge ustunde kutu degil (toggle kalir)');
  assert.equal(D.pressKind(e(shift), { ...base, itemId: 'i1', inMulti: true }), null);
  assert.equal(D.pressKind(e(), { ...base, itemId: 'i1', inMulti: true }), 'drag');
  assert.equal(D.pressKind(e(), { ...base, itemId: 'i1', inMulti: false }), null);
  assert.equal(D.pressKind(e(), base), null, 'Shift siz bos harita: kaydirma bugunku gibi');
  assert.equal(D.pressKind(e({ ...shift, button: 2 }), base), null, 'sag tus');
  assert.equal(D.pressKind(e({ ...shift, ctrlKey: true }), base), null);
  assert.equal(D.pressKind(e({ ...shift, altKey: true }), base), null, 'Alt+surukle cetvelin');
  assert.equal(D.pressKind(e(shift), { ...base, touch: true }), null, 'dokunmatikte kapali');
  assert.equal(D.pressKind(e(shift), { ...base, onUi: true }), null, 'denetim dugmesi ustunde');
  assert.equal(D.pressKind(e(shift), { ...base, canMulti: false }), null, 'delege, taraf gozu, sunum, baska arac');
});

test('kutu: tamamen icindekiler secilir; buyuk alan, kilitli ve gizli katman disarida; tik yutulur', () => {
  fresh();
  const h = harness();
  const a = h.at(0.5, 4.5);
  const b = h.at(4.5, 0.5);
  const d = h.down(h.container, a.x, a.y, shift);
  assert.equal(d.defaultPrevented, true, 'metin secimi baslamaz');
  assert.equal(h.counts.dragDisable, 0, 'kutu harita kaydirmasini kapatmaz (Shift zaten kaydirmaz)');
  h.move(a.x + 2, a.y + 2);
  assert.equal(h.box(), null, '4 pikselin altinda kutu yok');
  h.move(b.x, b.y);
  const box = h.box();
  assert.ok(box, 'kutu cizildi');
  assert.deepEqual([box.style.left, box.style.top, box.style.width, box.style.height], ['5px', '-45px', '40px', '40px']);
  assert.ok(h.container.classList.contains('zm-boxsel-active'));
  h.up(b.x, b.y);
  assert.equal(h.box(), null, 'kutu kalkti');
  assert.ok(!h.container.classList.contains('zm-boxsel-active'));
  assert.deepEqual([...store.multi].sort(), ['i1', 'i2', 'i3']);
  assert.equal(store.selection, null);
  const c1 = h.click();
  assert.equal(c1.stopped, true, 'birakistan sonraki tik yutulur (harita / ulke tiki tetiklenmez)');
  const c2 = h.click();
  assert.equal(c2.stopped, false, 'yalniz bir kez');
});

test('kutu: ulke ustunde baslar, oge ustunde baslamaz, denetim dugmesinde baslamaz', () => {
  fresh();
  const h = harness();
  h.down(h.countryPath, 0, 0, shift);
  assert.equal(h.api.state.kind, 'box', 'ulke ustunde kutu');
  h.key('Escape');
  h.up(0, 0);
  h.down(h.nodes.get('i1'), 10, -10, shift);
  assert.equal(h.api.state, null, 'oge ustunde Shift+basma kutu baslatmaz');
  h.down(h.control, 0, 0, shift);
  assert.equal(h.api.state, null);
});

test('kutu: var olan secime ekler; tek oge tekli secim; bos kutu secimi bozmaz', () => {
  fresh();
  let h = harness();
  store.select({ kind: 'item', id: 'i1' });
  let a = h.at(1.5, 4.5);
  let b = h.at(4.5, 1.5);
  h.down(h.container, a.x, a.y, shift); h.move(b.x, b.y); h.up(b.x, b.y);
  assert.deepEqual([...store.multi], ['i1', 'i2', 'i3'], 'tekli secim + kutu');

  fresh();
  h = harness();
  a = h.at(0.5, 1.5); b = h.at(1.5, 0.5);
  h.down(h.container, a.x, a.y, shift); h.move(b.x, b.y); h.up(b.x, b.y);
  assert.deepEqual(store.selection, { kind: 'item', id: 'i1' }, 'kutuda tek oge: tekli secim');
  assert.equal(store.multi.length, 0);

  store.selectMany(['i1', 'i2']);
  a = h.at(50, 50); b = h.at(55, 45);
  h.down(h.container, a.x, a.y, shift); h.move(b.x, b.y); h.up(b.x, b.y);
  assert.deepEqual([...store.multi], ['i1', 'i2'], 'bos kutu secimi degistirmez');
});

test('kutu: menzil merkezi kurali, buyuk alan tamamen icindeyse secilir', () => {
  fresh();
  const h = harness();
  const a = h.at(-1, 31);
  const b = h.at(31, -1);
  h.down(h.container, a.x, a.y, shift); h.move(b.x, b.y); h.up(b.x, b.y);
  assert.ok(store.multi.includes('big') && store.multi.includes('c1'));
  assert.ok(!store.multi.includes('k1') && !store.multi.includes('g1'));
});

test('kutu: 500 tavani asilinca iki dilli bildirim ve duyuru, tavana kadar secilir', () => {
  const extra = [];
  for (let i = 0; i < 520; i++) extra.push({ id: `m${i}`, layerId: 'l_pub', type: 'marker', title: `M${i}`, geometry: { type: 'Point', coordinates: [100 + (i % 20) * 0.1, 10 + Math.floor(i / 20) * 0.1] }, visibility: { mode: 'inherit' } });
  fresh(undefined, extra);
  const h = harness();
  const a = h.at(99, 20);
  const b = h.at(103, 9);
  h.down(h.container, a.x, a.y, shift); h.move(b.x, b.y); h.up(b.x, b.y);
  assert.equal(store.multi.length, 500);
  assert.equal(h.toasts.length, 1);
  assert.equal(h.toasts[0].kind, 'warn');
  assert.match(h.toasts[0].text, /En fazla 500 öğe seçilebilir/);
  assert.deepEqual(h.announces, [h.toasts[0].text]);
});

test('kutu: Esc iptal eder (secim degismez, Esc coklu secimi temizlemeye gitmez), tekerlek iptal eder', () => {
  fresh();
  const h = harness();
  store.selectMany(['i1', 'i2']);
  const a = h.at(2.5, 4.5);
  const b = h.at(4.5, 2.5);
  h.down(h.container, a.x, a.y, shift); h.move(b.x, b.y);
  const k = h.key('Escape');
  assert.equal(k.stopped, true, 'Esc yalniz kutuyu kapatir');
  assert.equal(h.box(), null);
  h.move(b.x + 5, b.y + 5);
  assert.equal(h.box(), null, 'iptalden sonra kutu geri gelmez');
  h.up(b.x, b.y);
  assert.deepEqual([...store.multi], ['i1', 'i2']);
  assert.equal(h.click().stopped, true, 'iptal edilen kutunun birakis tiki de yutulur');

  h.down(h.container, a.x, a.y, shift); h.move(b.x, b.y);
  h.api.onWheel();
  assert.equal(h.box(), null);
  h.up(b.x, b.y);
  assert.deepEqual([...store.multi], ['i1', 'i2']);
  // Esc kutu yokken bugunku gibi gecer
  const k2 = h.key('Escape');
  assert.equal(k2.stopped, false);
});

test('kutu: 4 pikselin altinda tik olarak kalir (yutulmaz)', () => {
  fresh();
  const h = harness();
  h.down(h.container, 0, 0, shift);
  h.move(2, 2);
  h.up(2, 2);
  assert.equal(store.multi.length, 0);
  assert.equal(h.click().stopped, false, 'Shift+tik bos haritada (A1: secimi korur) bugunku yoldan');
});

test('kutu: delege ve dokunmatikte baslamaz', () => {
  fresh(DEL);
  let h = harness();
  h.down(h.container, 0, 0, shift); h.move(40, 40); h.up(40, 40);
  assert.equal(h.box(), null);
  assert.equal(store.multi.length, 0);
  fresh();
  h = harness({ touch: true });
  h.down(h.container, 0, 0, shift); h.move(40, 40);
  assert.equal(h.box(), null);
  assert.equal(h.api.state, null);
});

test('boxZoom: Kriz Masasi + Sec araci iken kapali; baska arac, taraf gozu, sunum ve delegede ilk hali', () => {
  fresh();
  const h = harness();
  h.api.syncBoxZoom();
  assert.equal(h.map.boxZoom.enabled(), false, 'Kriz Masasi Sec araci');
  store.setTool('draw-marker');
  h.api.syncBoxZoom();
  assert.equal(h.map.boxZoom.enabled(), true, 'baska arac');
  store.setTool('select');
  h.api.syncBoxZoom();
  assert.equal(h.map.boxZoom.enabled(), false);
  store.setViewAs('p_del');
  h.api.syncBoxZoom();
  assert.equal(h.map.boxZoom.enabled(), true, 'taraf gozu');
  store.setViewAs(null);
  store.setPresenting(true);
  h.api.syncBoxZoom();
  assert.equal(h.map.boxZoom.enabled(), true, 'sunum');
  store.setPresenting(false);
  fresh(DEL);
  const h2 = harness();
  h2.api.syncBoxZoom();
  assert.equal(h2.map.boxZoom.enabled(), true, 'delege: Leaflet kutu yakinlastirmasi kalir');
  assert.equal(h2.counts.bzDisable, 0);
});

test('kaynak: render.js onItemClick toggle satirlari yerinde; itemIdOfNode yan etkisiz; CSS capasi ve tema degiskenleri', () => {
  const src = read('public/js/render.js');
  assert.match(src, /if \(e\.originalEvent && e\.originalEvent\.shiftKey && store\.canMultiSelect\(\)\) \{ store\.emit\('multi:toggle', \{ id \}\); return; \}/);
  const fn = src.slice(src.indexOf('export function itemIdOfNode'), src.indexOf('export function itemNodes'));
  assert.ok(fn.length > 0 && !/menuPinId/.test(fn), 'itemIdOfNode menuPinId yazmaz');
  const css = read('public/css/multisel.css');
  const a2 = css.slice(css.indexOf('/* SPEC-v16 A2:'), css.indexOf('/* ---- SPEC-v16 kol ayraci 1'));
  assert.match(a2, /\.zm-boxsel \{/);
  assert.match(a2, /\.zm-multi-ghost \{[^}]*transition: none/);
  assert.match(a2, /\.zm-multi-moving \{/);
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(a2.replace(/\/\*[\s\S]*?\*\//g, '')), false, 'sabit renk yok');
  const drag = read('public/js/multisel-drag.js');
  assert.equal(/—/.test(drag), false, 'uzun tire yok');
  for (const m of drag.matchAll(/\bt\(('(?:[^'\\]|\\.)*')\s*\)/g)) assert.fail(`tek dilli metin ${m[1]}`);
});
