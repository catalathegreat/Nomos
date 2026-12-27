// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v33 3.5: coklu tasimada ogeler birakis
// karesinde yeni yerlerine konur (iyimser, store degismez), hayalet ve soluklastirma ayni karede kalkar; sunucu
// reddederse ogeler eski yerine doner. Istemcinin tahmini sunucunun items:move hesabiyla birebir ayni (dunya sarmasi
// dahil). Denetleyici v16-surukle-ortak.js sahnesinde (sahte harita, gercek store.js ve multisel-drag.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { store, D, fresh, harness } from '../yardimcilar/v16-surukle-ortak.js';

const { registerMultiOps } = await import('../../server/items-multi.js');
const H = {};
registerMultiOps(H, {
  fail: (tr) => { throw new Error(tr); },
  setTitle: () => {},
  layerById: (s, id) => (s.layers || []).find((l) => l.id === id) || null,
});
function serverMove(items, delta) {
  const s = { layers: [{ id: 'l' }], items: items.map((x) => structuredClone({ ...x, layerId: 'l' })) };
  const r = { changed: { items: new Set() }, data: {} };
  H['items:move'].fn(s, null, { kind: 'items:move', ids: items.map((x) => x.id), ...delta }, r);
  return new Map(s.items.map((x) => [x.id, x.geometry]));
}

test('tahmin sunucuyla ayni: nokta, cizgi, alan, cok parcali alan; 180 sarmasi ve enlem', () => {
  const items = [
    { id: 'a', type: 'marker', geometry: { type: 'Point', coordinates: [178.5, 10.123456] } },
    { id: 'b', type: 'line', geometry: { type: 'LineString', coordinates: [[170, 1], [179.9, 2.5]] } },
    { id: 'c', type: 'polygon', geometry: { type: 'Polygon', coordinates: [[[175, 5], [179, 5], [179, 8], [175, 5]]] } },
    { id: 'd', type: 'polygon', geometry: { type: 'MultiPolygon', coordinates: [[[[1, 1], [2, 1], [2, 2], [1, 1]]], [[[3, 3], [4, 3], [4, 4], [3, 3]]]] } },
  ];
  for (const delta of [{ dLng: 3.25, dLat: -1.5 }, { dLng: -12.000001, dLat: 4.75 }, { dLng: 0.5, dLat: 0 }]) {
    const want = serverMove(items, delta);
    const got = new Map(D.movedGeometries(items, delta));
    for (const it of items) assert.deepEqual(got.get(it.id), want.get(it.id), `${it.id} ${JSON.stringify(delta)}`);
  }
  assert.deepEqual(D.movedGeometries([], { dLng: 1, dLat: 1 }), []);
  assert.deepEqual(D.movedGeometries(items, null), []);
});

function selectThree() {
  fresh();
  store.selectMany(['i1', 'i2', 'i3']);
}

test('birakis: once iyimser yerlestirme, ayni anda hayalet ve soluklastirma kalkar; basarida geri alma yok', async () => {
  selectThree();
  const previews = [];
  const reverts = [];
  const h = harness({
    moveResult: 'hold',
    preview: (moves) => { previews.push(moves); return moves.map((m) => m[0]); },
    unpreview: (ids) => reverts.push(ids),
  });
  const s = h.at(1, 1);
  h.down(h.nodes.get('i1'), s.x, s.y);
  h.move(s.x + 10, s.y - 5);
  h.move(s.x + 20, s.y - 10);
  assert.ok(h.ghost());
  h.up(s.x + 20, s.y - 10);
  // yanit gelmeden: ogeler yeni yerde, hayalet yok, soluklastirma yok
  assert.equal(previews.length, 1);
  assert.deepEqual(previews[0].map((m) => m[0]), ['i1', 'i2', 'i3']);
  assert.deepEqual(previews[0][0][1], { type: 'Point', coordinates: [3, 2] });
  assert.deepEqual(previews[0][2][1], { type: 'LineString', coordinates: [[5, 4], [6, 5]] });
  assert.equal(h.ghost(), null, 'hayalet birakis karesinde kalkti');
  for (const id of ['i1', 'i2', 'i3']) assert.ok(!h.nodes.get(id).classList.contains('zm-multi-moving'), `${id} soluk degil`);
  assert.deepEqual(h.moves, [{ ids: ['i1', 'i2', 'i3'], dLng: 2, dLat: 1 }], 'tek items:move');
  assert.equal(h.api.pending, true, 'yanit beklenirken yeni surukleme baslamaz');
  h.resolveMove(true);
  await new Promise((r) => setImmediate(r));
  assert.equal(h.api.pending, false);
  assert.deepEqual(reverts, [], 'basari: geri alma yok');
  assert.equal(h.map.dragging.enabled(), true);
});

test('ret: iyimser yerlestirilen ogeler eski yerine doner (unpreview), hayalet yeniden cikmaz', async () => {
  selectThree();
  const reverts = [];
  const h = harness({ moveResult: 'hold', preview: (moves) => moves.map((m) => m[0]), unpreview: (ids) => reverts.push(ids) });
  const s = h.at(1, 1);
  h.down(h.nodes.get('i1'), s.x, s.y);
  h.move(s.x + 30, s.y);
  h.up(s.x + 30, s.y);
  h.resolveMove(false);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(reverts, [['i1', 'i2', 'i3']]);
  assert.equal(h.ghost(), null);
  assert.equal(h.api.pending, false);
});

test('cizili hic oge yoksa (preview bos) eski yol: hayalet yanita kadar bekleme durumunda kalir', async () => {
  selectThree();
  const h = harness({ moveResult: 'hold', preview: () => [], unpreview: () => { throw new Error('cagrilmamali'); } });
  const s = h.at(1, 1);
  h.down(h.nodes.get('i1'), s.x, s.y);
  h.move(s.x + 30, s.y);
  h.up(s.x + 30, s.y);
  assert.ok(h.ghost(), 'hayalet duruyor');
  assert.ok(h.ghost().classList.contains('zm-multi-ghost-pending'));
  h.resolveMove(false);
  await new Promise((r) => setImmediate(r));
  assert.equal(h.ghost(), null);
});
