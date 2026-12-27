// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v26 2.1 (gecis 2): bolme kumeleri ic ice
// gecmez. Bir aday, kendi merkezinden cok bir merkeze (gecis 3: birligi gorunen ikon ya da kume merkezi) yakinsa geriye
// konur; boyle aday kalmazsa bugunku kural. Dolu harita ve siralama kurali test/v26-bolme-kume3.test.js'te.
// Senaryo dogrulama raporundaki: 23 km arayla iki tumen, onerilen aralikla 10 ve 33 parca. Sayilar oyun puanidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import * as US from '../../shared/units-split.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const LAT = 31;
const LNG = 34.75;
const at = (lng = LNG, lat = LAT) => ({ type: 'Point', coordinates: [lng, lat] });
const dLng = (km, lat = LAT) => km / (111.32 * Math.cos((lat * Math.PI) / 180));
const km = (p, q) => {
  const lat = (p[1] + q[1]) / 2;
  let d = q[0] - p[0];
  d -= 360 * Math.round(d / 360);
  return Math.hypot(d * 111.32 * Math.cos((lat * Math.PI) / 180), (q[1] - p[1]) * 111.32);
};
const xy = (p) => [(p[0] - LNG) * 111.32 * Math.cos((LAT * Math.PI) / 180), (p[1] - LAT) * 111.32];
// dis bukey zarf (yerel duzlem) ve icinde mi
function hull(pts) {
  const P = pts.map(xy).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (arr) => {
    const h = [];
    for (const p of arr) {
      while (h.length >= 2 && cr(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
      h.push(p);
    }
    return h.slice(0, -1);
  };
  return [...half(P), ...half([...P].reverse())];
}
const inside = (h, p) => {
  const q = xy(p);
  return h.every((a, i) => {
    const b = h[(i + 1) % h.length];
    return (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) >= 0;
  });
};

function world() {
  const admin = makeProfile({ username: 'kriz', role: 'admin', passHash: HASH });
  const s = newSessionData({ name: 'Deneme', admin });
  const run = (kind, payload = {}) => applyOp(s, admin, { kind, ...payload }, { passHash: HASH });
  const mkP = (username) => {
    const { id } = run('profile:create', { username, password: 'abcd1234', canEdit: true }).data.profile;
    return s.profiles.find((p) => p.id === id);
  };
  const own = mkP('kuzey');
  const foe = mkP('guney');
  const layer = run('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const open = run('layer:create', { layer: { name: 'Acik', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Guney' } }).data.faction;
  run('faction:update', { id: fa.id, patch: { parties: { profiles: [own.id], groups: [] } } });
  run('faction:update', { id: fb.id, patch: { parties: { profiles: [foe.id], groups: [] } } });
  const inf = run('unitType:create', { unitType: { name: 'Asker', category: 'infantry' } }).data.unitType;
  const mk = (extra = {}) => run('item:create', { item: { type: 'marker', layerId: layer.id, geometry: at(), title: 'Birlik', factionId: fa.id, forces: [{ typeId: inf.id, count: 10000 }], ...extra } }).data.item;
  const get = (id) => s.items.find((it) => it.id === id);
  const layerOf = (id) => s.layers.find((l) => l.id === get(id).layerId);
  const split = (id, rows, spreadKm) => run('unit:split', { id, rows, rest: 'main', keep: 'command', command: { level: 'division' }, spreadKm, expect: US.unitStamp(get(id), layerOf(id)) }).data.ids;
  const total = () => s.items.reduce((n, it) => n + (it.forces || []).reduce((m, x) => m + x.count, 0), 0);
  return { s, run, own, foe, open, fa, fb, mk, get, split, total };
}
const TEN = [{ count: 10, pattern: '{ad} {n}', mode: 'equal', echelon: 'regiment' }];
const THIRTY_THREE = [{ count: 32, pattern: '{ad} {n}', mode: 'number', value: 300, echelon: 'platoon' }, { count: 1, pattern: '{ad} {n}', mode: 'number', value: 400 }];

function twoDivisions(gapKm, spreadKm, sevenFirst) {
  const w = world();
  const a = w.mk({ title: '3. Tümen' });
  const b = w.mk({ title: '7. Tümen', geometry: at(LNG + dLng(gapKm)) });
  let ia;
  let ib;
  if (sevenFirst) { ib = w.split(b.id, THIRTY_THREE, spreadKm); ia = w.split(a.id, TEN, spreadKm); } else { ia = w.split(a.id, TEN, spreadKm); ib = w.split(b.id, THIRTY_THREE, spreadKm); }
  const pos = (id) => w.get(id).geometry.coordinates;
  return { w, ca: pos(a.id), cb: pos(b.id), A: ia.map(pos), B: ib.map(pos) };
}

for (const [gap, K, sevenFirst] of [[23, 15.3, false], [23, 15.3, true], [23, 15.5, false], [23, 15.5, true], [40, 15.3, false], [40, 15.3, true]]) {
  test(`2.1 kume: ${gap} km arayla iki tumen, ${String(K).replace('.', ',')} km aralik, ${sevenFirst ? '7. Tümen' : '3. Tümen'} once: kumeler ic ice girmez`, () => {
    const { w, ca, cb, A, B } = twoDivisions(gap, K, sevenFirst);
    assert.deepEqual([A.length, B.length], [10, 33]);
    assert.equal(w.total(), 20000, 'sayi korunur');
    // her parca kendi merkezine obur tumenin merkezinden yakin
    for (const p of A) assert.ok(km(p, ca) <= km(p, cb), `3. Tümen parcasi ${p}: kendi ${km(p, ca).toFixed(1)} / obur ${km(p, cb).toFixed(1)}`);
    for (const p of B) assert.ok(km(p, cb) <= km(p, ca), `7. Tümen parcasi ${p}: kendi ${km(p, cb).toFixed(1)} / obur ${km(p, ca).toFixed(1)}`);
    // hicbir parca obur kumenin dis bukey zarfinda degil
    const hA = hull([ca, ...A]);
    const hB = hull([cb, ...B]);
    assert.equal(A.filter((p) => inside(hB, p)).length, 0, '3. Tümen parcasi 7. Tümen zarfinda');
    assert.equal(B.filter((p) => inside(hA, p)).length, 0, '7. Tümen parcasi 3. Tümen zarfinda');
    // ust uste ikon yok (v26 kol 2 kurali surer)
    const all = [ca, cb, ...A, ...B];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) assert.ok(km(all[i], all[j]) >= K * 0.99, `${all[i]} ~ ${all[j]}`);
  });
}

test('2.1 kume: tek komsu birlik dogudaysa parcalar ortay dikmenin batisinda kalir; engellerin sirasi sonucu degistirmez', () => {
  const c = [35, 33];
  const east = [c[0] + dLng(30, 33), c[1]];
  const north = [c[0], c[1] + 45 / 111.32];
  const r = US.placeParts(c, 10, 10, [east, north], [], [], { units: [east, north] });
  assert.equal(r.spots.length, 10);
  for (const p of r.spots) assert.ok(km(p, c) <= km(p, east) && km(p, c) <= km(p, north), `${p}`);
  assert.deepEqual(US.placeParts(c, 10, 10, [north, east], [], [], { units: [north, east] }), r);
});

test('2.1 kume: komsuya yakin olmayan aday kalmazsa merkeze en az yaklasan adaylar, esitlikte halka sirasi (gecis 3)', () => {
  const c = [35, 33];
  const ring1 = US.ringPositions(c, 6, 10);
  // ilk halka dolu birlikler: disaridaki her aday bir birlige merkezden yakin (hepsi ayni sinifta)
  const r = US.placeParts(c, 6, 10, ring1, [], [], { units: ring1 });
  const gain = (p) => km(p, c) - Math.min(...ring1.map((q) => km(p, q)));
  const L = US.placeRingLimit(6);
  const want = US.ringPositions(c, 3 * L * (L + 1), 10)
    .map((p, i) => ({ p, i, g: Math.round(gain(p) * 1000) }))
    .filter((x) => x.i >= 6 && x.i < 18 && ring1.every((q) => km(x.p, q) >= 10 * (1 - US.PLACE_SLACK)))
    .sort((a, b) => a.g - b.g || a.i - b.i).slice(0, 6).map((x) => x.p);
  assert.deepEqual(sorted(r.spots), sorted(want));
  // ikinci halkanin ara noktalari (30 derece kaymis), bir birligin tam arkasindakiler degil
  assert.deepEqual(sorted(r.spots), sorted(US.ringPositions(c, 18, 10).slice(6).filter((_, i) => i % 2 === 1)));
});

test('2.1 kume: gizli ikon adayi sona atmaz (bosluk ikonu ele vermez)', () => {
  const c = [35, 33];
  const plain = US.ringPositions(c, 10, 10);
  const hidden = [c[0] + dLng(30, 33), c[1]];
  const r = US.placeParts(c, 10, 10, [], [hidden]);
  assert.deepEqual(r.spots, plain);
});

// ---------------------------------------------------------------- kume uyeligi ve gizlilik

const sorted = (pts) => pts.map((p) => p.join(',')).sort();
const posOf = (w, ids) => ids.map((id) => w.get(id).geometry.coordinates);

test('2.1 kume: yalniz masanin gordugu birlikte obur kumenin parcalari kin (engel, merkez degil), merkezi avoid', () => {
  const w = world();
  const a = w.mk({ title: '3. Tümen' });
  const b = w.mk({ title: '7. Tümen', geometry: at(LNG + dLng(23)) });
  const ia = w.split(a.id, TEN, 15.3);
  const o = US.splitObstacles(w.s, w.get(b.id));
  assert.deepEqual(sorted(o.kin), sorted(posOf(w, ia)));
  assert.deepEqual(o.avoid, [w.get(a.id).geometry.coordinates]);
  assert.deepEqual(o.secret, []);
});

test('2.1 kume: herkese acik birlikte sunum ekrani bagi goremez; hicbir isaret kin olmaz (karar gizli bag ele vermez)', () => {
  const w = world();
  const a = w.mk({ title: '3. Tümen', layerId: w.open.id });
  const b = w.mk({ title: '7. Tümen', layerId: w.open.id, geometry: at(LNG + dLng(23)) });
  const ia = w.split(a.id, TEN, 15.3);
  const o = US.splitObstacles(w.s, w.get(b.id));
  assert.deepEqual(o.kin, []);
  assert.deepEqual(sorted(o.avoid), sorted([w.get(a.id).geometry.coordinates, ...posOf(w, ia)]));
  // bagi gorunmeyen parcalar kume degil: birligi gorunen her parca birlik merkezidir (gecis 3)
  assert.deepEqual(o.hubs, []);
  assert.deepEqual(sorted(o.units), sorted(posOf(w, ia)));
  const pre = US.splitItem(w.get(b.id), { rows: THIRTY_THREE, rest: 'main', keep: 'command', command: { level: 'division' }, spreadKm: 15.3 }, w.s.unitTypes, { around: w.s });
  const r = US.placeParts(w.get(b.id).geometry.coordinates, 33, 15.3, o.avoid, o.secret, o.kin, { units: o.units, hubs: o.hubs });
  assert.deepEqual(pre.parts.map((p) => p.geometry.coordinates), r.spots);
});

test('2.1 kume: kendi tarafina acik birlik; taraf kendi agacini gorur (kin), karsi tarafin kumesinin bagini gormez (avoid)', () => {
  const w = world();
  const mine = (extra) => w.mk({ visibility: { mode: 'custom', allowedProfiles: [w.own.id], allowedGroups: [] }, ...extra });
  const a = mine({ title: '3. Tümen' });
  const b = mine({ title: '7. Tümen', geometry: at(LNG + dLng(23)) });
  const c = mine({ title: 'Karsi', factionId: w.fb.id, geometry: at(LNG, LAT + 40 / 111.32) });
  const ia = w.split(a.id, TEN, 15.3);
  const ic = w.split(c.id, TEN, 15.3);
  const o = US.splitObstacles(w.s, w.get(b.id));
  assert.deepEqual(sorted(o.kin), sorted(posOf(w, ia)), 'kendi tarafinin parcalari');
  assert.deepEqual(sorted(o.avoid), sorted([w.get(a.id).geometry.coordinates, w.get(c.id).geometry.coordinates, ...posOf(w, ic)]), 'karsi taraf');
});

test('2.1 kume: ayni komutanliga bagli kardes tumen ve ust komutanlik merkez sayilir; kendi eski parcalari kin', () => {
  const w = world();
  const army = w.run('item:create', { item: { type: 'marker', layerId: w.get(w.mk().id).layerId, geometry: at(LNG, LAT - 60 / 111.32), title: 'Kuzey Cephesi', factionId: w.fa.id, command: { level: 'army' } } }).data.item;
  const a = w.mk({ title: '3. Tümen' });
  const b = w.mk({ title: '7. Tümen', geometry: at(LNG + dLng(23)) });
  w.run('command:assign', { ids: [a.id, b.id], commandId: army.id });
  const before = US.splitObstacles(w.s, w.get(a.id));
  assert.ok(before.avoid.some((p) => p === w.get(b.id).geometry.coordinates), 'kardes tumen merkez');
  const ia = w.split(a.id, TEN, 15.3);
  const ib = w.split(b.id, THIRTY_THREE, 15.3);
  const o = US.splitObstacles(w.s, w.get(b.id));
  assert.ok(o.avoid.some((p) => p === w.get(a.id).geometry.coordinates), 'kardes tumen merkez');
  assert.ok(o.avoid.some((p) => p === army.geometry.coordinates), 'ust komutanlik merkez');
  assert.deepEqual(sorted(o.kin), sorted([...posOf(w, ia), ...posOf(w, ib)]), 'obur kumenin ve kendi eski parcalari');
  const A = posOf(w, ia);
  const B = posOf(w, ib);
  const ca = w.get(a.id).geometry.coordinates;
  const cb = w.get(b.id).geometry.coordinates;
  for (const p of A) assert.ok(km(p, ca) <= km(p, cb));
  for (const p of B) assert.ok(km(p, cb) <= km(p, ca));
});

test('2.1 kume: uzaktaki merkez de sayilir (en dis adayin iki kati); ic halkalar baska kumenin parcalariyla dolu', () => {
  const w = world();
  const u = w.mk({ title: 'Birlik' });
  const c = w.get(u.id).geometry.coordinates;
  const lay = w.get(u.id).layerId;
  const head = w.run('item:create', { item: { type: 'marker', layerId: lay, geometry: at(LNG - dLng(300), LAT), title: 'Uzak Kolordu', factionId: w.fa.id, command: { level: 'corps' } } }).data.item;
  // 1-5. halkalar baska bir kumenin parcalari (engel, merkez degil); bos yer yalniz 6. halkada
  const ids = US.ringPositions(c, 90, 10).map((p) => w.run('item:create', { item: { type: 'marker', layerId: lay, geometry: at(...p), title: 'Parca', factionId: w.fa.id } }).data.item.id);
  w.run('command:assign', { ids, commandId: head.id });
  // 100 km kuzeyde bagsiz bir birlik: en dis aday 60 km, parcalar ona merkezden yakin dusmemeli
  const north = [LNG, LAT + 100 / 111.32];
  w.mk({ geometry: at(...north), title: 'Tabur', layerId: lay });
  const got = posOf(w, w.split(u.id, [{ count: 6, pattern: '{ad} {n}', mode: 'equal' }], 10));
  assert.equal(got.length, 6);
  for (const p of got) assert.ok(km(p, c) <= km(p, north), `${p}: merkez ${km(p, c).toFixed(1)} / tabur ${km(p, north).toFixed(1)}`);
});
