// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v33 3.6: etiket cakisma cozumu.
// - placeCollisions uzamsal izgaraya gecti; cikti eski dogrusal algoritmayla (v33-carpisma-referans.js) birebir ayni:
//   rastgele sahnelerde (ikon sekilleri, sabit rozetler, kose yerli seviye rozetleri ve ikinci gecis, adlar, kaydirilabilir
//   ulke adlari, sahipsiz adaylar, avoid) hide, shifts ve spots ayni.
// - 1.000 isaretli sahnede sure (Node).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setWorld } from '../yardimcilar/v25-komutanlik-ortak.js';
import { placeCollisionsRef } from '../yardimcilar/v33-carpisma-referans.js';

const ROOT = new URL('../../', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
let R;
before(async () => {
  setWorld();
  R = await import('../../public/js/render.js');
});

// tohumlu sozde rastgele (mulberry32)
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Sahne: n isaret (ikon + kucuk rozet + seviye rozeti + ad), birkac sahipsiz yer adi ve ulke adi. W x H piksel.
function scene(seed, n, W = 1600, H = 900) {
  const r = rng(seed);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const cands = [];
  let k = 0;
  const node = () => ({ id: `n${k++}` });
  const rect = (x, y, w, h) => ({ left: x, top: y, right: x + w, bottom: y + h });
  for (let i = 0; i < n; i++) {
    const owner = r() < 0.05 ? null : `o${Math.floor(r() * n * 0.8)}`; // ara sira ayni sahip (bolunmus birlik), ara sira sahipsiz
    const size = pick([20, 28, 36, 36, 48]);
    // kumelenme: yarisi birkac sicak noktada
    const hot = r() < 0.5;
    const x = hot ? W * pick([0.25, 0.45, 0.7]) + (r() - 0.5) * W * 0.1 : r() * W;
    const y = hot ? H * pick([0.33, 0.6]) + (r() - 0.5) * H * 0.13 : r() * H;
    const ic = rect(x - size / 2, y - size / 2, size, size);
    const kind = pick(['circle', 'point', 'diamond', 'square', 'pin', 'none', 'circle']);
    const visible = r() > 0.03;
    cands.push({ node: node(), rect: visible ? ic : null, owner, fixed: true, shape: visible ? R.iconShape(kind, ic) : undefined });
    if (r() < 0.3) cands.push({ node: node(), rect: rect(ic.right - 8, ic.top - 4, 10, 10), owner, fixed: true });
    if (r() < 0.6) {
      const bw = pick([14, 18, 26]);
      const bh = 10;
      const spots = R.badgeSpots(ic, bw, bh, { hq: r() < 0.15, hqX: r() < 0.5 ? null : size * 0.45, s: 1 });
      const c = { node: node(), rect: spots[0].rect, owner, fixed: r() < 0.05, spots };
      if (r() < 0.5) c.avoid = [rect(x - 30, ic.bottom + 1, 60, 12)];
      cands.push(c);
    }
    if (r() < 0.8) cands.push({ node: node(), rect: rect(x - 30 - r() * 20, ic.bottom + 1, 60 + r() * 40, 12), owner, fixed: r() < 0.02 });
  }
  for (let i = 0; i < n / 10; i++) {
    const x = r() * W;
    const y = r() * H;
    const w = 40 + r() * 120;
    const h = 14 + r() * 10;
    const room = r() * 40;
    const dy0 = r() < 0.3 ? pick([-14, 14]) : 0;
    cands.push({ node: node(), rect: rect(x, y, w, h), owner: null, fixed: false, shiftable: true, dy0, alts: [-h, h, -2 * h, 2 * h].filter((d) => Math.abs(d) <= room).map(Math.round) });
  }
  for (let i = 0; i < n / 8; i++) cands.push({ node: node(), rect: r() < 0.1 ? null : rect(r() * W, r() * H, 30 + r() * 50, 12), owner: null, fixed: false });
  return cands;
}
// Kaotik sahne: gercek geometriden bagimsiz rastgele kutular, sekiller (ic dikdortgen + yaricap), kose yerleri (home, late),
// sahipler ve avoid; kucuk alanda. Her kural dalini (sekil payi, strays uzakligi, ikinci gecis) sinirda zorlar.
function chaos(seed, n, W = 220, H = 160) {
  const r = rng(seed * 7919);
  const cands = [];
  let k = 0;
  const box = () => {
    const w = r() * 30;
    const h = r() * 20;
    const x = r() * W;
    const y = r() * H;
    return { left: x, top: y, right: x + w, bottom: y + h };
  };
  for (let i = 0; i < n; i++) {
    const owner = r() < 0.15 ? null : `o${Math.floor(r() * n * 0.5)}`;
    const c = { node: { id: `c${k++}` }, rect: r() < 0.05 ? null : box(), owner, fixed: r() < 0.3 };
    if (c.rect && r() < 0.5) {
      const b = c.rect;
      const ix = b.left + r() * (b.right - b.left);
      const iy = b.top + r() * (b.bottom - b.top);
      c.shape = { left: ix, right: ix + r() * 6, top: iy, bottom: iy + r() * 6, rr: r() < 0.2 ? 0 : r() * 14 };
    }
    if (c.rect && r() < 0.35) {
      const home = r() < 0.8 ? [c.rect.left + r() * 30, c.rect.top + r() * 30] : null;
      c.spots = Array.from({ length: 1 + Math.floor(r() * 4) }, (_, j) => ({ pos: `p${j}`, rect: box(), ...(home && j ? { home } : {}), ...(j > 1 && r() < 0.6 ? { late: true } : {}) }));
      c.rect = c.spots[0].rect;
      delete c.shape;
    }
    if (r() < 0.2) c.avoid = [box()];
    if (!c.spots && r() < 0.15) { c.shiftable = true; c.dy0 = r() < 0.5 ? 0 : 7; c.alts = [-9, 9, -18, 18].filter(() => r() < 0.7); }
    cands.push(c);
  }
  return cands;
}

test('3.6: kaotik sahnelerde de birebir ayni (300 sahne; varsayilan ve 3 px hucre)', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const base = chaos(seed, 10 + (seed % 90));
    const a = ids(placeCollisionsRef(structuredClone(base)));
    assert.deepEqual(ids(R.placeCollisions(structuredClone(base))), a, `kaotik ${seed}`);
    assert.deepEqual(ids(R.placeCollisions(structuredClone(base), 3)), a, `kaotik ${seed}, 3 px hucre`);
  }
});

const ids = (out) => ({
  hide: out.hide.map(([n, on]) => [n.id, on]),
  shifts: out.shifts.map(([n, a, b]) => [n.id, a, b]),
  spots: out.spots.map(([n, p]) => [n.id, p]),
});

test('3.6: izgarali placeCollisions eski dogrusal algoritmayla birebir ayni (rastgele 200 sahne, 5-1.000 isaret)', () => {
  let total = 0;
  for (let seed = 1; seed <= 200; seed++) {
    // 1-120: genis alan; 121-180: yogun kucuk alan (sinir durumlari: kose yeri komsuya yakin, sekil payi); 181-200: 1.000 isaret
    const n = seed <= 180 ? 5 + (seed * 7) % 300 : 1000;
    const base = seed > 120 && seed <= 180 ? scene(seed, 20 + (seed % 60) * 3, 260 + (seed % 5) * 60, 180 + (seed % 4) * 40) : scene(seed, n);
    const a = ids(placeCollisionsRef(structuredClone(base)));
    const b = ids(R.placeCollisions(structuredClone(base)));
    assert.deepEqual(b, a, `sahne ${seed} (${n} isaret)`);
    // kucuk hucre: sorgu kutusu hucreden buyuk, sinir hatasi (yaricap payi, uzaklik sorgusu) hucreye gizlenmez
    if (seed > 120) assert.deepEqual(ids(R.placeCollisions(structuredClone(base), 3)), a, `sahne ${seed}, 3 px hucre`);
    total += a.hide.length;
  }
  assert.ok(total > 50000, `yeterince aday sinandi: ${total}`);
});

test('3.6: 1.000 isaret, 1.600x900: izgara dogrusal taramadan hizli (Node)', () => {
  const base = scene(4242, 1000);
  const time = (fn) => {
    const runs = [];
    for (let i = 0; i < 7; i++) {
      const c = structuredClone(base);
      const t0 = performance.now();
      fn(c);
      runs.push(performance.now() - t0);
    }
    return runs.sort((x, y) => x - y)[3];
  };
  const ref = time(placeCollisionsRef);
  const grid = time(R.placeCollisions);
  console.log(`placeCollisions 1.000 isaret: dogrusal ${ref.toFixed(1)} ms, izgara ${grid.toFixed(1)} ms`);
  assert.ok(grid < ref, `izgara ${grid.toFixed(1)} ms, dogrusal ${ref.toFixed(1)} ms`);
});

test('3.6: statik: referans kopya render.js eski surumunun aynisi (yalniz ad degisti)', () => {
  const ref = read('test/v33-carpisma-referans.js');
  assert.match(ref, /export function placeCollisionsRef\(cands\) \{\n  const placed = \[\];/);
  assert.match(ref, /return placed\.some\(\(p\) => p\.shape && p\.owner !== c\.owner && d2\(mid\(p\.shape\), m\) <= own\);/);
});
