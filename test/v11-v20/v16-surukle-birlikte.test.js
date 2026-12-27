// Nomos: kurgusal Model BM kriz haritasi. SPEC-v16 3.2 (kol A2) birlikte surukleme: saf yardimcilar ve denetleyici
// (sahte harita, gercek store.js). Zararsiz arayuz kodu. Sinananlar: 4 piksel esigi, harita kaydirmasinin kapanip
// acilmasi, hayaletin bir kez cizilip yalniz transform ile oynamasi, asil ogelerin soluklasmasi, birakista TEK
// items:move (nudge yok), sifir farkta islem yok, enlem siniri ve dunya sarmasi, Esc / tekerlek iptali, tik yutma,
// cevrimdisi, dokunmatik, ret ve yolda bekleme.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { store, D, fresh, harness, DEL } from '../yardimcilar/v16-surukle-ortak.js';

test('saf: dragDelta fark, sifir, enlem siniri, dunya sarmasi, 6 ondalik', () => {
  const items = [{ geometry: { type: 'Point', coordinates: [1, 1] } }, { geometry: { type: 'Point', coordinates: [2, 2] } }];
  assert.deepEqual(D.dragDelta(items, { lng: 1, lat: 1 }, { lng: 3, lat: 2 }), { dLng: 2, dLat: 1 });
  assert.equal(D.dragDelta(items, { lng: 1, lat: 1 }, { lng: 1, lat: 1 }), null, 'sifir fark: islem yok');
  assert.equal(D.dragDelta(items, { lng: 1, lat: 1 }, { lng: 1 + 1e-8, lat: 1 }), null, '6 ondalikta sifir');
  assert.deepEqual(D.dragDelta(items, { lng: 0, lat: 0 }, { lng: 0, lat: 120 }), { dLng: 0, dLat: 83 }, 'grup 85 enlemde durur');
  assert.deepEqual(D.dragDelta(items, { lng: 0, lat: 0 }, { lng: 720.5, lat: 0 }), { dLng: 0.5, dLat: 0 }, 'iki dunya turu sarilir');
  assert.deepEqual(D.dragDelta(items, { lng: 0, lat: 0 }, { lng: 1.1234567, lat: 0 }), { dLng: 1.123457, dLat: 0 });
  assert.equal(D.dragDelta(items, null, { lng: 1, lat: 1 }), null);
});

test('saf: thinPoints ve ghostShapes (nokta, menzil halkasi, kapali alan, seyreltilmis cizgi)', () => {
  const pts = Array.from({ length: 1000 }, (_, i) => [i, 0]);
  const thin = D.thinPoints(pts, 200);
  assert.equal(thin.length, 200);
  assert.deepEqual(thin[0], [0, 0]);
  assert.deepEqual(thin[199], [999, 0]);
  assert.equal(D.thinPoints(pts.slice(0, 5), 200).length, 5);
  const project = ([lng, lat]) => ({ x: lng * 10, y: -lat * 10 });
  const shapes = D.ghostShapes([
    { type: 'marker', geometry: { type: 'Point', coordinates: [1, 2] } },
    { type: 'circle', radiusKm: 111.2, geometry: { type: 'Point', coordinates: [0, 0] } },
    { type: 'polygon', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
    { type: 'line', geometry: { type: 'LineString', coordinates: pts } },
    { type: 'polygon', geometry: { type: 'MultiPolygon', coordinates: [[[[0, 0], [2, 0], [2, 2], [0, 0]]], [[[5, 5], [6, 5], [6, 6], [5, 5]]]] } },
  ], project);
  assert.deepEqual(shapes[0], { kind: 'dot', x: 10, y: -20 });
  assert.deepEqual(shapes[1], { kind: 'dot', x: 0, y: 0 });
  assert.deepEqual(shapes[2], { kind: 'ring', x: 0, y: 0, r: 10 });
  assert.equal(shapes[3].kind, 'path');
  assert.equal(shapes[3].d, 'M0 0L10 0L10 -10L0 0Z');
  assert.equal(shapes[4].closed, false);
  assert.equal((shapes[4].d.match(/[ML]/g) || []).length, 200, 'cizgi en fazla 200 nokta');
  assert.equal((shapes[5].d.match(/Z/g) || []).length, 2, 'cok parcali alan iki halka');
});

function selectTwo() {
  fresh();
  store.selectMany(['i1', 'i2']);
}

test('surukle: 4 pikselden sonra baslar, hayalet bir kez cizilir ve yalniz transform ile oynar; birakista tek items:move', async () => {
  selectTwo();
  const h = harness();
  const s = h.at(1, 1);
  const d = h.down(h.nodes.get('i1'), s.x, s.y);
  // v16 duzeltme R3-1: surukleme basisi tarayicinin metin secimini ve yerel surukle-birakmasini engeller (eskiden false)
  assert.equal(d.defaultPrevented, true);
  assert.equal(h.map.dragging.enabled(), false, 'harita kaydirmasi basista kapanir (Leaflet basisindan once)');
  h.move(s.x + 2, s.y + 2);
  assert.equal(h.ghost(), null, '4 pikselin altinda hayalet yok');
  h.move(s.x + 10, s.y - 5);
  const g = h.ghost();
  assert.ok(g, 'hayalet cizildi');
  assert.equal(g.tagName, 'SVG');
  assert.equal(g.getAttribute('class'), 'zm-multi-ghost');
  assert.equal(g.children.length, 2, 'iki ogeye iki nokta');
  assert.equal(h.panes[D.GHOST_PANE].style.zIndex, String(D.GHOST_PANE_Z));
  assert.equal(h.panes[D.GHOST_PANE].style.pointerEvents, 'none');
  assert.equal(g.style.transform, 'translate3d(10px, -5px, 0)');
  assert.ok(h.nodes.get('i1').classList.contains('zm-multi-moving') && h.nodes.get('i2').classList.contains('zm-multi-moving'));
  assert.ok(!h.nodes.get('i3').classList.contains('zm-multi-moving'), 'secim disindaki oge soluklasmaz');
  h.move(s.x + 20, s.y - 10);
  assert.equal(h.ghost(), g, 'ayni hayalet: yeniden cizim yok');
  assert.equal(g.children.length, 2);
  assert.equal(g.style.transform, 'translate3d(20px, -10px, 0)');
  h.up(s.x + 20, s.y - 10);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(h.moves, [{ ids: ['i1', 'i2'], dLng: 2, dLat: 1 }], 'tek items:move, nudge yok');
  assert.equal(h.ghost(), null, 'hayalet kalkti');
  assert.ok(!h.nodes.get('i1').classList.contains('zm-multi-moving'));
  assert.equal(h.map.dragging.enabled(), true, 'harita kaydirmasi geri acildi');
  assert.equal(h.focused, 1, 'odak haritaya (Ctrl+Z hemen calisir)');
  assert.equal(h.click().stopped, true, 'suruklemeden sonraki tik yutulur (secim tekliye inmez)');
  assert.equal(h.click().stopped, false, 'yalniz bir kez');
  assert.deepEqual([...store.multi], ['i1', 'i2'], 'secim korunur');
});

test('surukle: 4 pikselin altinda normal tik; tik yutulmaz, islem yok, kaydirma geri acilir', () => {
  selectTwo();
  const h = harness();
  h.down(h.nodes.get('i1'), 10, -10);
  h.move(13, -10);
  h.up(13, -10);
  assert.equal(h.moves.length, 0);
  assert.equal(h.map.dragging.enabled(), true);
  assert.equal(h.click(h.nodes.get('i1')).stopped, false);
});

test('surukle: geri donup ayni yere birakmak islem gondermez', async () => {
  selectTwo();
  const h = harness();
  h.down(h.nodes.get('i1'), 10, -10);
  h.move(40, -10);
  h.move(10, -10);
  h.up(10, -10);
  await new Promise((r) => setImmediate(r));
  assert.equal(h.moves.length, 0);
  assert.equal(h.ghost(), null);
  assert.equal(h.map.dragging.enabled(), true);
});

test('surukle: Esc iptal eder (secim kalir, Esc yutulur), birakis tiki yutulur; tekerlek iptal eder', async () => {
  selectTwo();
  const h = harness();
  h.down(h.nodes.get('i1'), 10, -10);
  h.move(40, -10);
  const k = h.key('Escape');
  assert.equal(k.stopped, true, 'Esc draw.js dalina gitmez (coklu secim temizlenmez)');
  assert.equal(h.ghost(), null);
  assert.ok(!h.nodes.get('i1').classList.contains('zm-multi-moving'));
  assert.equal(h.map.dragging.enabled(), true);
  h.move(60, -10);
  assert.equal(h.ghost(), null, 'iptalden sonra hayalet geri gelmez');
  h.up(60, -10);
  await new Promise((r) => setImmediate(r));
  assert.equal(h.moves.length, 0);
  assert.equal(h.click().stopped, true);
  assert.deepEqual([...store.multi], ['i1', 'i2']);

  h.down(h.nodes.get('i2'), 20, -20);
  h.move(50, -20);
  assert.ok(h.ghost());
  h.api.onWheel();
  assert.equal(h.ghost(), null, 'tekerlek iptal eder');
  h.up(50, -20);
  await new Promise((r) => setImmediate(r));
  assert.equal(h.moves.length, 0);
});

test('surukle: cevrimdisi baslamaz ve nedeni soylenir', async () => {
  selectTwo();
  store.connected = false;
  const h = harness();
  h.down(h.nodes.get('i1'), 10, -10);
  h.move(40, -10);
  assert.equal(h.ghost(), null);
  assert.equal(h.toasts.length, 1);
  assert.equal(h.toasts[0].text, 'Bağlantı yok');
  assert.equal(h.map.dragging.enabled(), true);
  h.move(50, -10);
  assert.equal(h.toasts.length, 1, 'bildirim bir kez');
  h.up(50, -10);
  await new Promise((r) => setImmediate(r));
  assert.equal(h.moves.length, 0);
  assert.equal(h.click().stopped, true, 'birakis tiki yine yutulur');
});

test('surukle: dokunmatik, Shift, secim disi oge, tekli secim ve delege baslatmaz', () => {
  selectTwo();
  let h = harness({ touch: true });
  h.down(h.nodes.get('i1'), 10, -10);
  assert.equal(h.api.state, null, 'dokunmatik');
  assert.equal(h.map.dragging.enabled(), true);
  h = harness();
  h.down(h.nodes.get('i1'), 10, -10, { shiftKey: true });
  assert.equal(h.api.state, null, 'Shift oge ustunde toggle olarak kalir');
  h.down(h.nodes.get('i3'), 30, -30);
  assert.equal(h.api.state, null, 'secim disindaki oge: bugunku tik');
  fresh();
  store.select({ kind: 'item', id: 'i1' });
  h = harness();
  h.down(h.nodes.get('i1'), 10, -10);
  assert.equal(h.api.state, null, 'tekli secim: Geoman / isaretci suruklemesi degismez');
  assert.equal(h.counts.dragDisable, 0);
  fresh(DEL);
  h = harness();
  h.down(h.nodes.get('i1'), 10, -10);
  assert.equal(h.api.state, null, 'delege');
});

test('surukle: ret ya da zaman asimi; hayalet kalkar, ogeler yerinde (store degismez)', async () => {
  selectTwo();
  const before = JSON.stringify(store.raw.items);
  const h = harness({ moveResult: false });
  h.down(h.nodes.get('i1'), 10, -10);
  h.move(40, -40);
  h.up(40, -40);
  await new Promise((r) => setImmediate(r));
  assert.equal(h.moves.length, 1);
  assert.equal(h.ghost(), null);
  assert.ok(!h.nodes.get('i1').classList.contains('zm-multi-moving'));
  assert.equal(JSON.stringify(store.raw.items), before);
  assert.equal(h.focused, 0);
});

test('surukle: yanit beklenirken hayalet bekleme sinifinda kalir, yeni basis baslamaz', async () => {
  selectTwo();
  const h = harness({ moveResult: 'hold' });
  h.down(h.nodes.get('i1'), 10, -10);
  h.move(40, -40);
  h.up(40, -40);
  const g = h.ghost();
  assert.ok(g && g.classList.contains('zm-multi-ghost-pending'));
  assert.equal(h.api.pending, true);
  h.down(h.nodes.get('i2'), 20, -20);
  assert.equal(h.api.state, null, 'yolda islem varken yeni surukleme yok');
  h.resolveMove(true);
  await new Promise((r) => setImmediate(r));
  assert.equal(h.ghost(), null);
  assert.equal(h.api.pending, false);
  assert.equal(h.moves.length, 1);
});

test('surukle: 500 ogede hayalet bir kez kurulur; fare hareketi DOM dugumu eklemez', () => {
  const extra = [];
  for (let i = 0; i < 500; i++) extra.push({ id: `m${i}`, layerId: 'l_pub', type: 'marker', title: `M${i}`, geometry: { type: 'Point', coordinates: [100 + (i % 25) * 0.1, 10 + Math.floor(i / 25) * 0.1] }, visibility: { mode: 'inherit' } });
  fresh(undefined, extra);
  store.selectMany(extra.map((x) => x.id));
  assert.equal(store.multi.length, 500);
  const h = harness();
  h.down(h.nodes.get('m0'), 1000, -100);
  h.move(1010, -100);
  const g = h.ghost();
  assert.equal(g.children.length, 500);
  for (let i = 0; i < 200; i++) h.move(1010 + i, -100 + i);
  assert.equal(h.ghost(), g);
  assert.equal(g.children.length, 500);
  assert.equal(g.style.transform, 'translate3d(209px, 199px, 0)');
  h.key('Escape');
});
