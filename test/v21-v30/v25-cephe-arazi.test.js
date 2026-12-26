// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 6.2 (kol 4): catismanin arazi on adimi. Sinananlar:
// yakin / uzak cift ayrimi (losReach), en yakin once sirasi ve sure kesimi, konum basina tek veri, planlanan konum, yardimci
// yokken bugunku yol, bekci: 8 senaryoda tam arazi ile rapor JSON'u bayt bayt ayni. Ag yok: dosemeler sahte fetch ile uretilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { createTerrain } from '../../server/terrain.js';
import { terrainForBattle, losReach } from '../../server/battle-terrain.js';
import { haversineKm, simulateBattle } from '../../shared/combat.js';
import { applyOp, newSessionData, makeProfile, battleSides, battleInput } from '../../server/ops.js';

// ---------------------------------------------------------------- sahte doseme (dag, deniz, ova)
function crc32(b) {
  let c = ~0;
  for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; }
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const heightAt = (lat, lng) => (lng > 36.6 ? -40 : 350 + 260 * Math.sin(lat * 60) * Math.cos(lng * 47) + 90 * Math.sin(lng * 210));
function tilePng(z, tx, ty) {
  const raw = Buffer.alloc((256 * 3 + 1) * 256);
  for (let y = 0; y < 256; y++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + (y + 0.5) / 256)) / 2 ** z))) * 180) / Math.PI;
    for (let x = 0; x < 256; x++) {
      const h = heightAt(lat, ((tx + (x + 0.5) / 256) / 2 ** z) * 360 - 180) + 32768;
      const o = y * 769 + 1 + x * 3;
      raw[o] = Math.floor(h / 256);
      raw[o + 1] = Math.floor(h % 256);
      raw[o + 2] = Math.floor((h % 1) * 256);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(256, 0);
  ihdr.writeUInt32BE(256, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const tiles = new Map();
const fetchImpl = async (url) => {
  const [, z, x, y] = /terrarium\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(url);
  if (!tiles.has(url)) tiles.set(url, tilePng(Number(z), Number(x), Number(y)));
  return { status: 200, arrayBuffer: async () => tiles.get(url) };
};
const countries = {
  type: 'FeatureCollection',
  features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[30, 30], [36.6, 30], [36.6, 40], [30, 40], [30, 30]]] } }],
};
const cities = [{ lat: 33.9, lng: 35.6 }];
const makeTerrain = (extra = {}) => createTerrain({ fetchImpl, countries, cities, ...extra });

// ---------------------------------------------------------------- losReach

const TYPES = [
  { id: 'inf', category: 'infantry' },
  { id: 'tank', category: 'tank', rangeKm: 22 },
  { id: 'how', category: 'artillery', rangeKm: 60 },
  { id: 'sam', category: 'sam', rangeKm: 90, targets: { infantry: 0, vehicle: 0, air: 1, sea: 0 } },
  { id: 'samg', category: 'sam', rangeKm: 70, targets: { infantry: 0, vehicle: 0.2, air: 1, sea: 0 } },
  { id: 'jet', category: 'fighter', rangeKm: 900 },
  { id: 'gun', category: 'aa_gun' },
];
const typeMap = new Map(TYPES.map((x) => [x.id, x]));
const item = (...rows) => ({ forces: rows.map(([typeId, count = 1]) => ({ typeId, count })) });

test('6.2: losReach: en az 15 km; dogrudan satirin menzili; yer onceligi olan hava savunma; oteki satirlar sayilmaz', () => {
  assert.equal(losReach(item(['inf']), typeMap), 15);
  assert.equal(losReach(item(['tank'], ['inf']), typeMap), 22);
  assert.equal(losReach(item(['tank', 0]), typeMap), 15, 'sayisi 0 satir sayilmaz');
  assert.equal(losReach(item(['how'], ['jet']), typeMap), 15, 'dolayli ates ve ucak gorus hatti istemez');
  assert.equal(losReach(item(['sam']), typeMap), 15, 'yalniz hava hedefi');
  assert.equal(losReach(item(['samg']), typeMap), 70, 'turun kendi onceligi okunur');
  assert.equal(losReach(item(['yok']), typeMap), 15);
  assert.equal(losReach({}, typeMap), 15);
  assert.equal(losReach(item(['ship']), new Map([['ship', { id: 'ship', category: 'warship', rangeKm: null }]])) >= 15, true, 'menzilsiz kart kategorinin menzili');
});

// ---------------------------------------------------------------- sira ve sure

const mk = (id, lat, lng, rows = [['inf', 10]]) => ({ id, type: 'marker', title: id, geometry: { type: 'Point', coordinates: [lng, lat] }, forces: rows.map(([typeId, count]) => ({ typeId, count })) });
const km = (x, y) => haversineKm({ lat: x.geometry.coordinates[1], lng: x.geometry.coordinates[0] }, { lat: y.geometry.coordinates[1], lng: y.geometry.coordinates[0] });

test('6.2: yakin ciftler en yakin once pairTerrain ile, uzaklar farPair ile; konum basina tek pointTerrain; yakin ciftlerin noktasi sorulmaz', async () => {
  const a = [mk('a1', 33.9, 35), mk('a2', 33.9, 35.05), mk('a3', 33.9, 34)];
  const b = [mk('b1', 33.9, 35.1), mk('b2', 33.9, 35.2), mk('b3', 33.9, 36.5), mk('b4', 33.9, 36.5)];
  const asked = [];
  const points = [];
  const far = [];
  const helpers = {
    unitTypes: TYPES,
    pointTerrain: async (p) => { points.push(p); return { ok: true, at: p.lng }; },
    farPair: (p, q, pa, pb) => { far.push([p.lng, q.lng]); return { available: true, pa: pa.at, pb: pb.at, far: true }; },
  };
  const pairTerrain = async (p, q) => { asked.push([p.lng, q.lng]); return { available: true, near: true }; };
  const out = await terrainForBattle({ a, b }, pairTerrain, 5000, helpers);
  assert.equal(Object.keys(out).length, 12, 'hicbir cift eksik degil');
  const near = a.flatMap((x) => b.map((y) => [km(x, y), x, y])).filter(([d]) => d <= 15).sort((x, y) => x[0] - y[0]);
  assert.deepEqual(asked, near.map(([, x, y]) => [x.geometry.coordinates[0], y.geometry.coordinates[0]]), 'en yakin once');
  assert.equal(far.length, 12 - near.length);
  for (const [k, v] of Object.entries(out)) {
    const [x, y] = k.split('|');
    const d = km(a.find((i) => i.id === x), b.find((i) => i.id === y));
    assert.equal(v.near === true, d <= 15, `${k} ${d}`);
    if (v.far) assert.deepEqual([v.pa, v.pb], [a.find((i) => i.id === x).geometry.coordinates[0], b.find((i) => i.id === y).geometry.coordinates[0]], 'uclar dogru yonde');
  }
  assert.equal(points.length, new Set(points.map((p) => `${p.lat},${p.lng}`)).size, 'konum basina bir kez (b3 ile b4 ayni yerde)');
});

test('6.2: menzil iki ikonun buyugudur; menzil disi bir tik uzaktaki cift uzak sayilir', async () => {
  const a = [mk('t', 33.9, 35, [['tank', 3]]), mk('p', 33.9, 35)];
  const b = [mk('x', 33.9, 35 + 21.9 / 92.3), mk('y', 33.9, 35 + 23 / 92.3)];
  const got = {};
  await terrainForBattle({ a, b }, async () => null, 2000, {
    unitTypes: TYPES, pointTerrain: async () => ({ ok: true }),
    farPair: (p, q) => { got[`${p.lng}|${q.lng}`] = (got[`${p.lng}|${q.lng}`] || 0) + 1; return {}; },
  });
  assert.equal(Object.values(got).reduce((n, v) => n + v, 0), 3, 'tank-x yakin; tank-y, piyade-x, piyade-y uzak');
});

test('6.2: sure yetmezse yalniz en uzak yakin ciftler duz kalir; uzak ciftler yine gelir', async () => {
  const a = Array.from({ length: 6 }, (_, i) => mk(`a${i}`, 33.9 + i * 0.01, 35));
  const b = [...Array.from({ length: 6 }, (_, i) => mk(`b${i}`, 33.9 + i * 0.01, 35.05)), mk('uzak', 33.9, 36.4)];
  let calls = 0;
  const out = await terrainForBattle({ a, b }, async () => { calls += 1; await new Promise((r) => { setTimeout(r, 40); }); return { near: true }; }, 100, {
    unitTypes: TYPES, pointTerrain: async () => ({ ok: true }), farPair: () => ({ far: true }),
  });
  assert.ok(calls < 36, `${calls}`);
  const near = a.flatMap((x) => b.slice(0, 6).map((y) => [km(x, y), `${x.id}|${y.id}`])).sort((x, y) => x[0] - y[0]);
  const done = near.filter(([, k]) => out[k]).length;
  assert.ok(done > 0 && done < near.length);
  assert.ok(near.slice(0, Math.max(0, done - 8)).every(([, k]) => out[k]), 'kalanlar listenin sonundan (8 es zamanli isci payi)');
  for (const x of a) assert.equal(out[`${x.id}|uzak`].far, true);
});

test('6.2: nokta verisi gelmezse ya da hata verirse cift listede kalir ya da duz sayilir, firlatmaz; yetismeyen nokta bosta kalir', async () => {
  const a = [mk('a1', 33.9, 35)];
  const b = [mk('b1', 33.9, 36.4), mk('b2', 34.9, 36.4)];
  const out = await terrainForBattle({ a, b }, async () => null, 300, {
    unitTypes: TYPES,
    pointTerrain: async (p) => { if (p.lat > 34) throw new Error('ag yok'); return { ok: true }; },
    farPair: (p, q, pa, pb) => ({ ok: [pa.ok, pb.ok] }),
  });
  assert.deepEqual(out['a1|b1'].ok, [true, true]);
  assert.equal('a1|b2' in out, false, 'noktasi alinamayan cift motorda duz arazi');
  const slow = await terrainForBattle({ a, b }, async () => null, 60, { unitTypes: TYPES, pointTerrain: () => new Promise(() => {}), farPair: () => ({}) });
  assert.deepEqual(slow, {});
});

test('6.2: planlanan konum esas alinir (uzaktan yaklasan ikon yakin cifttir)', async () => {
  const a = [mk('a1', 33.9, 34)];
  const b = [mk('b1', 33.9, 35)];
  const asked = [];
  const plan = { positions: new Map([['a1', { lat: 33.9, lng: 34.99 }]]) };
  await terrainForBattle({ a, b, plan }, async (p) => { asked.push(p.lng); return {}; }, 1000, { unitTypes: TYPES, pointTerrain: async () => ({ ok: true }), farPair: () => ({}) });
  assert.deepEqual(asked, [34.99]);
});

test('6.2: yardimci yoksa bugunku yol: butun ciftler pairTerrain ile, A sirasiyla', async () => {
  const a = [mk('a1', 33.9, 35), mk('a2', 33.9, 34)];
  const b = [mk('b1', 33.9, 36), mk('b2', 33.9, 35.1)];
  const asked = [];
  const out = await terrainForBattle({ a, b }, async (p, q) => { asked.push([p.lng, q.lng]); return { n: 1 }; }, 1000, null);
  assert.deepEqual(asked, [[35, 36], [35, 35.1], [34, 36], [34, 35.1]]);
  assert.equal(Object.keys(out).length, 4);
});

// ---------------------------------------------------------------- gercek arazi modulu

test('6.2: pointTerrain ve farPair pairTerrain ile ayni uc verisini verir; ag yoksa available false', async () => {
  const T = makeTerrain();
  const p = { lat: 33.9, lng: 35.6 };
  const q = { lat: 33.4, lng: 36.9 };
  const full = await T.pairTerrain(p, q);
  const far = T.farPair(p, q, await T.pointTerrain(p), await T.pointTerrain(q));
  for (const k of ['available', 'distanceKm', 'elevA', 'elevB', 'slopeDeg', 'ruggedA', 'ruggedB', 'urbanA', 'urbanB', 'waterA', 'waterB']) assert.deepEqual(far[k], full[k], k);
  assert.equal(far.urbanA, true);
  assert.equal(far.waterB, true);
  assert.equal(far.waterKm, 0);
  assert.equal(far.available, true);
  const off = createTerrain({ fetchImpl: async () => { throw new Error('ag yok'); }, countries, cities });
  const po = await off.pointTerrain(p);
  assert.equal(po.ok, false);
  const fo = off.farPair(p, q, po, await off.pointTerrain(q));
  assert.equal(fo.available, false);
  assert.equal(fo.urbanA, true, 'sehir listesi yereldir');
  assert.equal((await T.pointTerrain({ lat: NaN, lng: 1 })).ok, false);
});

// ---------------------------------------------------------------- bekci: rapor esitligi

function scene({ nA, nB, gap, spread, rows, types, posture, balance, conditions, rounds = 5, seed }) {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: 'x' });
  const s = newSessionData({ name: 'Deneme', admin });
  const run = (kind, payload = {}) => applyOp(s, admin, { kind, ...payload }).data;
  const layer = run('layer:create', { layer: { name: 'A', visibility: { mode: 'public' } } }).layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey', color: '#2563eb' } }).faction;
  const fb = run('faction:create', { faction: { name: 'Güney', color: '#c2410c' } }).faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  if (balance) s.balance = { ...s.balance, ...balance };
  if (conditions) s.settings = { ...s.settings, conditions };
  const tys = types.map((x, i) => run('unitType:create', { unitType: { name: `Tür ${i}`, ...x } }).unitType);
  const make = (f, k, side) => run('item:create', { item: {
    type: 'marker', layerId: layer.id, title: `${side}${k}`, factionId: f.id,
    geometry: { type: 'Point', coordinates: [34.9 + (side === 'B' ? gap : 0) + (k % 3) * spread, 33.7 + Math.floor(k / 3) * spread * 0.8] },
    forces: rows(k, side).map(([i, count]) => ({ typeId: tys[i].id, count })),
  } }).item;
  const A = Array.from({ length: nA }, (_, k) => make(fa, k, 'A'));
  const B = Array.from({ length: nB }, (_, k) => make(fb, k, 'B'));
  return { s, op: { sideA: A.map((x) => x.id), sideB: B.map((x) => x.id), rounds, seed, ...(posture || {}) } };
}

const LAND = [{ category: 'infantry' }, { category: 'tank' }, { category: 'artillery', rangeKm: 40 }, { category: 'atgm' }, { category: 'rocket_artillery', rangeKm: 90 }];
const AIR = [{ category: 'fighter' }, { category: 'bomber' }, { category: 'sam', rangeKm: 60 }, { category: 'aa_gun', targets: { infantry: 0.4, vehicle: 0.2, air: 1, sea: 0 }, rangeKm: 18 }, { category: 'infantry' }, { category: 'radar' }];
const SEA = [{ category: 'warship' }, { category: 'missile_ship' }, { category: 'infantry' }, { category: 'carrier' }, { category: 'fighter' }];
const SCENES = [
  ['kara, cephe boyunca', { nA: 6, nB: 6, gap: 0.25, spread: 0.12, types: LAND, rows: (k) => [[0, 300], [1, 20], [2, 12], [k % 2 ? 3 : 4, 8]], seed: 1 }],
  ['kara, cok uzak destek', { nA: 5, nB: 5, gap: 0.8, spread: 0.2, types: LAND, rows: () => [[0, 200], [2, 18], [4, 10]], seed: 2 }],
  ['hava ve hava savunma', { nA: 5, nB: 6, gap: 0.6, spread: 0.15, types: AIR, rows: (k, side) => (side === 'A' ? [[0, 12], [1, 6], [4, 100]] : [[2, 4], [3, 12], [4, 200], [5, 2]]), seed: 3 }],
  ['hava savunmanin yer hedefi (18 km)', { nA: 4, nB: 4, gap: 0.17, spread: 0.06, types: AIR, rows: (k, side) => (side === 'A' ? [[4, 300]] : [[3, 20], [4, 50]]), seed: 4 }],
  ['deniz kurali acik', { nA: 5, nB: 5, gap: 1.6, spread: 0.2, types: SEA, balance: { seaBlocks: 1 }, rows: (k) => [[k % 2, 3], [2, 150]], seed: 5 }],
  ['ucak gemisi ve gemiler', { nA: 4, nB: 4, gap: 1.7, spread: 0.3, types: SEA, rows: (k, side) => (side === 'A' ? [[3, 1], [0, 2]] : [[1, 4], [4, 10], [2, 100]]), seed: 6 }],
  ['sis, gece, siper', { nA: 6, nB: 5, gap: 0.2, spread: 0.09, types: LAND, conditions: { time: 'night', weather: 'fog' }, rows: () => [[0, 400], [1, 10], [3, 8]], seed: 7 }],
  ['iki yan taarruz, karisik', { nA: 7, nB: 7, gap: 0.35, spread: 0.14, types: [...LAND, ...AIR.slice(0, 3)], posture: { postureA: 'attack', postureB: 'attack' }, rows: (k) => [[k % 8, 30], [0, 200], [(k + 3) % 8, 12]], seed: 8 }],
];

for (const [name, cfg] of SCENES) {
  test(`6.2 bekci: ${name}: uzak cift yolu ile tam arazi raporu bayt bayt ayni`, async () => {
    const { s, op } = scene(cfg);
    const sides = battleSides(s, op);
    const T = makeTerrain();
    let pairs = 0;
    const counted = (p, q) => { pairs += 1; return T.pairTerrain(p, q); };
    const full = await terrainForBattle(sides, T.pairTerrain, 120000, null);
    const fast = await terrainForBattle(sides, counted, 120000, { farPair: T.farPair, pointTerrain: T.pointTerrain, unitTypes: s.unitTypes });
    const total = sides.a.length * sides.b.length;
    assert.equal(Object.keys(full).length, total);
    assert.equal(Object.keys(fast).length, total);
    assert.ok(pairs < total, `bazi ciftler uzak yoldan gecti (${pairs}/${total})`);
    const report = (terrain) => JSON.stringify(simulateBattle(battleInput(s, op, sides, { terrain })));
    assert.equal(report(fast), report(full));
    assert.ok(Object.values(fast).some((x) => x.ruggedA > 0), 'senaryo engebelidir');
  });
}

test('6.2: 120 x 120 cift sayisi: uzak yol pairTerrain cagrisini yakin ciftlere indirir, olay dongusu tutulmaz', async () => {
  const a = Array.from({ length: 120 }, (_, k) => mk(`a${k}`, 33 + Math.floor(k / 11) * 0.15, 34 + (k % 11) * 0.15));
  const b = Array.from({ length: 120 }, (_, k) => mk(`b${k}`, 33 + Math.floor(k / 11) * 0.15, 36 + (k % 11) * 0.15));
  let near = 0;
  let worst = 0;
  let last = performance.now();
  const iv = setInterval(() => { const t = performance.now(); worst = Math.max(worst, t - last); last = t; }, 5);
  const out = await terrainForBattle({ a, b }, async () => { near += 1; return {}; }, 15000, { unitTypes: TYPES, pointTerrain: async () => ({ ok: true }), farPair: () => ({ available: true }) });
  clearInterval(iv);
  assert.equal(Object.keys(out).length, 14400);
  assert.ok(near < 2000, `${near}`);
  assert.ok(worst < 1500, `${Math.round(worst)} ms`);
});
