// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. v49 kol P (docs/denetim/v49-2026-12-19/kol-p.md):
// tarih ilerletme, kur ve delege yamasi hizlandirmasi hicbir sayiyi degistirmez. Ozetler hizlandirmadan onceki surumden (85053037) alindi. Buyuk
// kosu 300 tohumdu; burada kucuk komiteler var. Bir oyun kurali BILEREK degisince ozetler yeniden yazilir:
//   node test/v49-p-esdeger.test.js yaz        (baska agactan: ... yaz C:/yol/agac)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { load, play, rng } from '../yardimcilar/v49-p-esdeger-ortak.js';
import { geomHasPoint, partsOf } from '../../server/country-at.js';

const FILE = new URL('../fixtures/v49-p-esdeger.json', import.meta.url);
const SEEDS = [1, 2, 3, 4, 7, 8, 9, 10, 11, 14, 15, 16, 17, 18, 21, 22, 23, 24, 25, 28]; // 1-12 kart
const MAJOR = Number(process.versions.node.split('.')[0]);
const line = (r) => r.steps.map((x) => `${x.kind} ${x.sum}`);

if (process.argv[2] === 'yaz') {
  const m = await load(process.argv[3] ? pathToFileURL(`${process.argv[3]}/`) : undefined);
  const rows = SEEDS.map((seed) => `${JSON.stringify(String(seed))}: ${JSON.stringify(line(play(m, seed)))}`);
  fs.writeFileSync(FILE, `{\n"node": ${MAJOR},\n${rows.join(',\n')}\n}\n`);
  process.exit(0);
}

test('rastgele komiteler: tarih, olay, kur, yaptirim, borc, geri al; kayit, yanit ve izleyicilerin kopyalari hizlandirmadan onceki surumle ayni', async (t) => {
  const want = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  if (want.node !== MAJOR) { t.skip(`ozetler Node ${want.node} ile yazildi: us almanin son basamagi surume bagli olabilir`); return; }
  const m = await load();
  const kinds = new Map();
  for (const seed of SEEDS) {
    const r = play(m, seed);
    assert.deepEqual(line(r), want[seed], `tohum ${seed}, ${r.count} kart`);
    for (const x of r.steps) kinds.set(x.kind, (kinds.get(x.kind) || 0) + 1);
  }
  for (const [k, n] of [['session:update', 100], ['gov:crisis', 10], ['fx:update', 15], ['gov:tie', 8], ['gov:loan', 50], ['history:undo', 25], ['history:redo', 5]]) assert.ok(kinds.get(k) >= n, `${k} ${kinds.get(k)}`);
});

test('noktanin ulkesi enlem satirindan aranir: cok parcali bicimde butun parcalara sormakla ayni', () => {
  const r = rng(49);
  const naive = (rings, x, y) => rings.every((ring, i) => {
    let hit = false;
    for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
      const [[px, py], [qx, qy]] = [ring[k], ring[j]];
      if (py > y !== qy > y && x < ((qx - px) * (y - py)) / (qy - py) + px) hit = !hit;
    }
    return i ? !hit : hit;
  });
  const island = () => {
    const [cx, cy, size, n] = [r() * 360 - 180, r() * 170 - 85, 0.1 + r() * 9, 3 + Math.floor(r() * 9)];
    const ring = Array.from({ length: n }, (_, i) => [cx + size * Math.cos((i / n) * 2 * Math.PI), cy + (size / 2) * Math.sin((i / n) * 2 * Math.PI)]);
    return [[...ring, ring[0]]];
  };
  let inside = 0;
  for (let k = 0; k < 40; k++) {
    const g = { type: 'MultiPolygon', coordinates: Array.from({ length: 1 + k * 2 }, island) };
    assert.equal(!!partsOf(g).rows, g.coordinates.length > 8);
    for (let i = 0; i < 400; i++) {
      const p = g.coordinates[Math.floor(r() * g.coordinates.length)][0];
      const [vx, vy] = p[Math.floor(r() * p.length)];
      const [x, y] = i % 4 ? [vx + r() * 4 - 2, i % 8 === 1 ? Math.round(vy) : vy + r() * 3 - 1.5] : [vx, vy];
      const want = [x, x + 360, x - 360].some((lng) => g.coordinates.some((rings) => naive(rings, lng, y)));
      assert.equal(geomHasPoint(g, x, y), want, `${k} ${x} ${y}`);
      if (want) inside++;
    }
  }
  assert.ok(inside > 1500, `${inside}`);
  // ucu bucagi olmayan bozuk kutu satir actirmaz
  const wild = { type: 'MultiPolygon', coordinates: Array.from({ length: 9 }, () => [[[0, -1e15], [1e15, 1e15], [-1e15, 1e15], [0, -1e15]]]) };
  assert.equal(geomHasPoint(wild, 1, 5), true);
  assert.ok(partsOf(wild).rows.size < 200);
});
