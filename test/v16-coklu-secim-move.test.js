// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v16 3.1 (kol A1): shared/move.js saf islevleri. Zararsiz kod.
// Sinananlar: shiftGeometry (her geometri turu, 6 ondalik, girdi degismez), groupBounds, clampMoveDelta, worldDelta
// (dunya sarmasi), itemsInBox (SPEC 3.2 kutu kurali, -360/0/+360 denemesi), fnv1a32 ve nudgeMergeKey.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  shiftGeometry, groupBounds, geometryBounds, clampMoveDelta, worldDelta, itemsInBox, fnv1a32, nudgeMergeKey, round6,
  MULTI_MAX, NUDGE_PX,
} from '../shared/move.js';

const pt = (x, y) => ({ type: 'Point', coordinates: [x, y] });

test('shiftGeometry: Point, LineString, Polygon, MultiPolygon, MultiLineString; 6 ondalik; girdi degismez', () => {
  const p = pt(10.1234567, 20);
  const sp = shiftGeometry(p, 0.1, -0.2);
  assert.deepEqual(sp, { type: 'Point', coordinates: [10.223457, 19.8] });
  assert.deepEqual(p.coordinates, [10.1234567, 20], 'girdi degismez');
  assert.notEqual(sp, p);
  const line = { type: 'LineString', coordinates: [[0, 0], [1, 1]] };
  assert.deepEqual(shiftGeometry(line, 1, 2).coordinates, [[1, 2], [2, 3]]);
  const poly = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] };
  assert.deepEqual(shiftGeometry(poly, -1, 0.5).coordinates, [[[-1, 0.5], [0, 0.5], [0, 1.5], [-1, 0.5]]]);
  const mp = { type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]], [[[5, 5], [6, 5], [6, 6], [5, 5]]]] };
  const smp = shiftGeometry(mp, 1, 1);
  assert.deepEqual(smp.coordinates[1][0][2], [7, 7]);
  assert.equal(smp.type, 'MultiPolygon');
  const ml = { type: 'MultiLineString', coordinates: [[[0, 0], [1, 1]], [[2, 2], [3, 3]]] };
  assert.deepEqual(shiftGeometry(ml, 0, -1).coordinates[1], [[2, 1], [3, 2]]);
  // kayan nokta: 0.1 + 0.2 6 ondaliga yuvarlanir
  assert.deepEqual(shiftGeometry(pt(0.1, 0), 0.2, 0).coordinates, [0.3, 0]);
  assert.equal(round6(1.00000049), 1);
  assert.equal(shiftGeometry(null, 1, 1), null);
});

test('groupBounds ve geometryBounds: butun koordinatlar; bos girdide null', () => {
  assert.deepEqual(geometryBounds(pt(3, 4)), [3, 4, 3, 4]);
  const items = [
    { geometry: pt(1, 2) },
    { geometry: { type: 'LineString', coordinates: [[-5, 10], [7, -3]] } },
    { geometry: null },
  ];
  assert.deepEqual(groupBounds(items), [-5, -3, 7, 10]);
  assert.equal(groupBounds([]), null);
  assert.equal(groupBounds(null), null);
});

test('clampMoveDelta: grup +-85 icinde kalir, sekil bozulmaz; disaridaki grup geri donebilir', () => {
  const b = [0, 70, 10, 80];
  assert.deepEqual(clampMoveDelta(b, 3, 10), { dLng: 3, dLat: 5 });
  assert.deepEqual(clampMoveDelta(b, 0, -200), { dLng: 0, dLat: -155 });
  assert.deepEqual(clampMoveDelta(b, 0, 2), { dLng: 0, dLat: 2 });
  // zaten 88'de olan grup kuzeye gidemez, guneye gidebilir
  assert.deepEqual(clampMoveDelta([0, 80, 1, 88], 0, 1), { dLng: 0, dLat: 0 });
  assert.deepEqual(clampMoveDelta([0, 80, 1, 88], 0, -4), { dLng: 0, dLat: -4 });
  assert.deepEqual(clampMoveDelta(null, 1, 2), { dLng: 1, dLat: 2 });
});

test('worldDelta: ortak merkez -180..180e gelir (179 + 5 -> -176), grup bolunmez', () => {
  assert.equal(worldDelta([179, 0, 179, 0], 5), 5 - 360);
  assert.equal(179 + worldDelta([179, 0, 179, 0], 5), -176);
  assert.equal(worldDelta([10, 0, 20, 0], 5), 5);
  assert.equal(worldDelta([-179, 0, -179, 0], -5), -5 + 360);
  // tarih cizgisini kesen cizgi: merkez 180 civari, iki uc birlikte kayar
  const d = worldDelta([170, 0, 190, 0], 2);
  assert.equal(d, 2 - 360);
  assert.equal(worldDelta(null, 7), 7);
});

test('itemsInBox: tamamen icindeki secilir, kesisen secilmez; nokta icinde; -360/+360 denemesi', () => {
  const items = [
    { id: 'a', geometry: pt(1, 1) },
    { id: 'b', geometry: { type: 'Polygon', coordinates: [[[0, 0], [20, 0], [20, 20], [0, 0]]] } },
    { id: 'c', geometry: { type: 'LineString', coordinates: [[2, 2], [3, 3]] } },
    { id: 'd', geometry: pt(361, 1) },
    { id: 'e', geometry: pt(-359, 2) },
    { id: 'f', geometry: pt(50, 50) },
  ];
  assert.deepEqual(itemsInBox(items, [0, 0, 5, 5]), ['a', 'c', 'd', 'e']);
  assert.deepEqual(itemsInBox(items, [-1, -1, 25, 25]), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(itemsInBox(items, [0, 0, NaN, 5]), []);
  assert.deepEqual(itemsInBox(null, [0, 0, 1, 1]), []);
});

test('fnv1a32 ve nudgeMergeKey: bilinen ozet, sira ve tekrar fark etmez, uzun listede kisa kalir', () => {
  assert.equal(fnv1a32(''), '811c9dc5');
  assert.equal(fnv1a32('a'), 'e40c292c');
  assert.equal(fnv1a32('foobar'), 'bf9cf968');
  assert.equal(nudgeMergeKey(['b', 'a', 'a']), nudgeMergeKey(['a', 'b']));
  assert.notEqual(nudgeMergeKey(['a', 'b']), nudgeMergeKey(['a', 'c']));
  assert.match(nudgeMergeKey(['a', 'b']), /^items:move\|nudge\|2\|[0-9a-f]{8}$/);
  const many = Array.from({ length: MULTI_MAX }, (_, i) => `i_${String(i).padStart(12, '0')}`);
  assert.ok(nudgeMergeKey(many).length < 40);
  assert.equal(NUDGE_PX, 40);
});
