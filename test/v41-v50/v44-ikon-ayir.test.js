// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 1.7, D-19: catismadan sonra ust uste binen karsi taraf
// birlikleri ekranda itilir; kayitli yer degismez, ayni taraf ve uzaktaki birlik yerinde kalir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../yardimcilar/v25-komutanlik-ortak.js';

const { apartPlan } = await import('../../public/js/render.js');
const at = (id, side, x, y, km = 0) => ({ id, side, x, y, lat: 39 + km / 111, lng: 35, r: 18 });

test('karsi iki ikon birbirinden uzaklasir, tam ust uste binenler yan yana acilir', () => {
  const p = apartPlan([at('a', 'A', 100, 100), at('b', 'B', 106, 100, 3)]);
  assert.deepEqual([...p], [['a', [-13, 0]], ['b', [13, 0]]]);
  const q = apartPlan([at('a', 'A', 100, 100), at('b', 'B', 100, 100)]);
  assert.deepEqual([q.get('a'), q.get('b')], [[-16, 0], [16, 0]]);
});

test('ayni taraf, uzak birlik (kucuk olcek) ve zaten ayrik ikon yerinde kalir; kayma yarim ikonu asmaz', () => {
  assert.equal(apartPlan([at('a', 'A', 100, 100), at('b', 'A', 101, 100)]).size, 0);
  assert.equal(apartPlan([at('a', 'A', 100, 100), at('b', 'B', 101, 100, 40)]).size, 0);
  assert.equal(apartPlan([at('a', 'A', 100, 100), at('b', 'B', 140, 100, 3)]).size, 0);
  const front = apartPlan(Array.from({ length: 80 }, (_, i) => at(`u${String(i).padStart(2, '0')}`, i % 2 ? 'A' : 'B', 100 + (i >> 1) * 9, i % 2 ? 100 : 108, i % 2 ? 0 : 2)));
  assert.equal(front.size, 80);
  for (const [id, [dx, dy]] of front) {
    assert.ok(Math.hypot(dx, dy) <= 18, id);
    assert.equal(Math.sign(dy), Number(id.slice(1)) % 2 ? -1 : 1, 'cephe iki yana acilir');
  }
});
