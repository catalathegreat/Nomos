// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v47 A6: pay onizlemesi hizlandi, sayilar ayni kaldi. Sure siniri
// test/basarim/v47-onizleme-basarim.test.js'te.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, box, cross, borderOf } from '../yardimcilar/v46-toprak-ortak.js';
import { baseOf, geomHasPoint } from '../../server/country-at.js';
import { landPoints } from '../../server/land-points.js';
import { publishedMap, ownerIn, pointOwners } from '../../server/land-owner.js';

// Kestirmesiz kural: butun kenarlara bakar, nokta +-360 ile de denenir
const ring = (r, x, y) => { let hit = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i]; const [xj, yj] = r[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit; } return hit; };
const plain = (g, x, y) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).some((p) => [x, x + 360, x - 360].some((lng) => ring(p[0], lng, y) && !p.slice(1).some((h) => ring(h, lng, y))));
let seed = 47;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

test('noktanın biçimin içinde olup olmadığı kestirmesiz kuralla aynı (ada, delik, 180 çizgisi)', () => {
  const base = baseOf('il');
  const wide = { type: 'MultiPolygon', coordinates: [box(170, -10, 190, 10).coordinates, [...box(-190, 20, -170, 30).coordinates, ...box(-185, 22, -178, 28).coordinates], [[[0, 0], [1, 0], [1, 1], [0, 0]]]] };
  let inside = 0;
  for (const g of [wide, base.get('ITA'), base.get('ZAF'), base.get('GRC'), base.get('FJI')]) {
    const xs = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((p) => p[0]).flat();
    for (let i = 0; i < 1500; i++) {
      const at = xs[Math.floor(rnd() * xs.length)];
      const [x, y] = [at[0] + (rnd() - 0.5) * 8 + (i % 7 ? 0 : i % 2 ? 360 : -360), at[1] + (rnd() - 0.5) * 8];
      const want = plain(g, x, y);
      inside += want;
      assert.equal(geomHasPoint(g, x, y), want, `${x},${y}`);
    }
  }
  assert.ok(inside > 1000);
  assert.equal(geomHasPoint({ type: 'MultiPolygon', coordinates: [] }, 0, 0), false);
});

test('bir kez bulunan sahipler tek tek sorulanla aynı; dünya boyunda parçada her ülke bütün toprağını verir', () => {
  const c = scene({ countries: ['TUR', 'SYR', 'IRQ'] });
  const id = c.state(cross(borderOf('TUR'), box(37.5, 34, 46, 43)));
  const map = publishedMap(c.s);
  for (const o of ['TUR', 'SYR', 'GRC']) {
    const p = landPoints(o);
    const [one, all] = [ownerIn(map, p.box), pointOwners(map, o, p)];
    for (let i = 0; i < p.x.length; i++) assert.equal(all.at(i), one(p.x[i], p.y[i]));
  }
  const { shares } = c.act('gov:land', { piece: box(-179.9, -85, 179.9, 85), into: 'SYR' }).data;
  const of = (k) => shares.find((x) => x.from === k);
  assert.ok(shares.length > 200 && !of('SYR'));
  for (const k of ['TUR', 'IRQ', id, 'BRA']) assert.ok(of(k).share.every((v) => v > 0.999), k);
});
