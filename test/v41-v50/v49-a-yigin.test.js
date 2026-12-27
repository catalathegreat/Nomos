// v49 kol A, P-2: ayni yere varan ayni taraf birlikleri ekranda yan yana acilir; kayitli yer degismez, uzaktaki ve zaten okunan ikon
// yerinde kalir. Kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../yardimcilar/v25-komutanlik-ortak.js';

const { stackPlan } = await import('../../public/js/render.js');
const at = (id, x, y, km = 0, side = 'A') => ({ id, side, x, y, lat: 39 + km / 111, lng: 35, r: 18 });
const place = (list, plan) => list.map((u) => { const d = plan.get(u.id) || [0, 0]; return [u.x + d[0], u.y + d[1]]; });
const apart = (pts) => { let min = Infinity; pts.forEach((p, i) => pts.forEach((q, j) => { if (i < j) min = Math.min(min, Math.hypot(p[0] - q[0], p[1] - q[1])); })); return min; };

test('P-2: yarim kilometre arayla duran piyade ve tank yan yana; soldaki solda', () => {
  const two = [at('tank', 100.4, 100), at('piyade', 100, 101, 0.5)];
  const plan = stackPlan(two);
  const [tank, piyade] = place(two, plan);
  assert.ok(piyade[0] < tank[0]);
  assert.ok(apart([tank, piyade]) >= 31);
  for (const d of plan.values()) assert.ok(Math.hypot(...d) <= 18, 'kayma yarim ikonu asmaz');
});

test('her buyuklukte yigin: hepsi okunur aralikta, merkezin cevresinde', () => {
  for (const n of [2, 3, 5, 6, 7, 12, 25]) {
    const list = Array.from({ length: n }, (_, i) => at(`u${String(i).padStart(2, '0')}`, 200, 200));
    const pts = place(list, stackPlan(list));
    assert.ok(apart(pts) >= 31, `${n}: ${apart(pts)}`);
    assert.ok(Math.max(...pts.map((p) => Math.hypot(p[0] - 200, p[1] - 200))) <= 36 * Math.sqrt(n), `${n}: dagilma`);
  }
});

test('iki saldiran ve aralarinda kalan karsi birlik: ucu de okunur, ayni taraf yan yana', () => {
  const list = [at('piyade', 100, 100), at('savunan', 101, 100, 0.5, 'B'), at('tank', 102, 100, 0.2)];
  const pts = place(list, stackPlan(list));
  assert.ok(apart(pts) >= 31);
});

test('oteki taraf, 3 km otesi ve zaten okunan ikon acilmaz; sonuc girdinin sirasina bagli degil', () => {
  assert.equal(stackPlan([at('a', 100, 100), at('b', 100, 100, 0, 'B')]).size, 0);
  assert.equal(stackPlan([at('a', 100, 100), at('b', 101, 100, 5)]).size, 0);
  assert.equal(stackPlan([at('a', 100, 100), at('b', 120, 100, 1)]).size, 0);
  const list = ['c', 'a', 'd', 'b'].map((id) => at(id, 50, 50));
  assert.deepEqual([...stackPlan(list)].sort(), [...stackPlan([...list].reverse())].sort());
});

test('olcu: 3.000 dagilmis ikonda hesap bir kareyi doldurmaz', () => {
  const list = Array.from({ length: 3000 }, (_, i) => ({ id: `u${i}`, side: i % 4, x: (i * 7919) % 4000, y: (i * 104729) % 3000, lat: 30 + ((i * 104729) % 3000) / 150, lng: 20 + ((i * 7919) % 4000) / 100, r: 18 }));
  stackPlan(list);
  const t0 = performance.now();
  for (let i = 0; i < 10; i++) stackPlan(list);
  assert.ok((performance.now() - t0) / 10 < 40, `${(performance.now() - t0) / 10} ms`);
});
