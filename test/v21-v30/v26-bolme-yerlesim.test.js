// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v26 2: bolme yerlesimi. Parcalar var olan
// ikonlardan ve birbirinden en az parca araligi kadar uzak durur; halka doluysa disa kayar; sunucu yetkili, pencere onizlemesi
// sunucunun yazdigiyla ayni; gizli ikondan kacinilmaz (delegeye yeni bilgi gitmez). Sayilar oyun puanidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import * as US from '../../shared/units-split.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const LAT = 31;
const at = (lng = 34.75, lat = LAT) => ({ type: 'Point', coordinates: [lng, lat] });
const ser = (s) => JSON.stringify(s);
const KM = 15.5;
const dLng = (km, lat = LAT) => km / (111.32 * Math.cos((lat * Math.PI) / 180));
// iki nokta arasi km (yerel esdikdortgen; yerlesimin kullandigi olcu)
const km = (p, q) => {
  const lat = (p[1] + q[1]) / 2;
  let d = q[0] - p[0];
  d -= 360 * Math.round(d / 360);
  return Math.hypot(d * 111.32 * Math.cos((lat * Math.PI) / 180), (q[1] - p[1]) * 111.32);
};
const minPair = (pts) => {
  let m = Infinity;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) m = Math.min(m, km(pts[i], pts[j]));
  return m;
};

function world() {
  const admin = makeProfile({ username: 'kriz', role: 'admin', passHash: HASH });
  const s = newSessionData({ name: 'Deneme', admin });
  const run = (kind, payload = {}, who = admin) => applyOp(s, who, { kind, ...payload }, { passHash: HASH });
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
  const layerOf = (it) => s.layers.find((l) => l.id === it.layerId);
  const stamp = (id) => US.unitStamp(get(id), layerOf(get(id)));
  const total = () => s.items.reduce((n, it) => n + (it.forces || []).reduce((m, x) => m + x.count, 0), 0);
  const markers = () => s.items.filter((it) => it.type === 'marker').map((it) => it.geometry.coordinates);
  return { s, admin, run, own, foe, layer, open, fa, fb, inf, mk, get, stamp, total, markers };
}
const TEN = [{ count: 10, pattern: '{ad} {n}', mode: 'equal' }];
const THIRTY_THREE = [{ count: 32, pattern: '{ad} {n}', mode: 'number', value: 300 }, { count: 1, pattern: '{ad} {n}', mode: 'number', value: 400 }];
const splitOp = (w, id, rows, extra = {}) => ({ id, rows, rest: 'main', keep: 'command', command: { level: 'division' }, spreadKm: KM, expect: w.stamp(id), ...extra });

// ---------------------------------------------------------------- 2.1 yerlesim cekirdegi

test('2.1: bos yerde yerlesim bugunku halkalarla bayt bayt ayni (geriye uyum)', () => {
  for (const [c, n, k] of [[[35, 33], 10, 15.5], [[35, 33], 200, 5], [[179.99, 0], 30, 50], [[10, 84], 40, 2000], [[0, 0], 0, 5]]) {
    const r = US.placeParts(c, n, k);
    assert.deepEqual(r.spots, US.ringPositions(c, n, k), String(c));
    assert.deepEqual([r.shifted, r.unplaced], [false, 0]);
  }
});

test('2.1: dolu ilk halka atlanir, parcalar disa kayar; engellerin sirasi sonucu degistirmez (deterministik)', () => {
  const c = [35, 33];
  const ring1 = US.ringPositions(c, 6, 10);
  const r = US.placeParts(c, 6, 10, ring1);
  assert.equal(r.spots.length, 6);
  for (const p of r.spots) for (const q of [c, ...ring1]) assert.ok(km(p, q) >= 10 * 0.99, `${p} ${q} ${km(p, q)}`);
  assert.ok(minPair(r.spots) >= 9.9);
  assert.equal(r.shifted, true);
  assert.deepEqual(US.placeParts(c, 6, 10, [...ring1].reverse()), r);
  assert.deepEqual(US.placeParts(c, 6, 10, ring1), r);
});

test('2.1: yer yoksa parcalar yine konur (en acik yerler), uyari sayisi doner; cok uzak uyarisi', () => {
  const c = [35, 33];
  // her yer dolu: sik izgara
  const grid = [];
  for (let x = -60; x <= 60; x++) for (let y = -60; y <= 60; y++) grid.push([c[0] + dLng(x * 3, 33), c[1] + (y * 3) / 111.32]);
  const r = US.placeParts(c, 10, 10, grid);
  assert.equal(r.spots.length, 10);
  assert.equal(r.unplaced, 10);
  assert.deepEqual(US.placeParts(c, 10, 10, grid), r, 'deterministik');
  // yalniz yakin cevre dolu: disa kayar ve "uzak" sayilir
  const near = grid.filter((p) => km(p, c) < 45);
  const f = US.placeParts(c, 6, 10, near);
  assert.equal(f.unplaced, 0);
  assert.ok(f.farKm > 2 * f.plainKm, `${f.farKm} / ${f.plainKm}`);
  for (const p of f.spots) for (const q of near) assert.ok(km(p, q) >= 9.9);
});

// ---------------------------------------------------------------- 2.2 sunucu: kullanicinin ornegi

test('2.2: 23 km arayla iki 10.000\'lik tumen 15,5 km aralikla 10 x 1.000 ve 32 x 300 + 1 x 400: hicbir ikon ciftinin arasi araliktan az degil', () => {
  const w = world();
  const a = w.mk({ title: '3. Tümen' });
  const b = w.mk({ title: '7. Tümen', geometry: at(34.75 + dLng(23)) });
  const ra = w.run('unit:split', splitOp(w, a.id, TEN));
  const rb = w.run('unit:split', splitOp(w, b.id, THIRTY_THREE));
  assert.deepEqual([ra.data.ids.length, rb.data.ids.length], [10, 33]);
  assert.equal(w.total(), 20000, 'sayi korunur');
  const pts = w.markers();
  assert.equal(pts.length, 45);
  // iki merkez 23 km: araliktan uzak; parcalar her ikondan en az 15,5 km
  const parts = [...ra.data.ids, ...rb.data.ids].map((id) => w.get(id).geometry.coordinates);
  for (const p of parts) for (const q of pts) if (p !== q) assert.ok(km(p, q) >= KM * 0.99, `${p} ~ ${q}: ${km(p, q).toFixed(2)} km`);
  // sunucunun yazdigi, ayni durumda onizlemenin hesapladigiyla ayni (deterministik)
  const again = world();
  const a2 = again.mk({ title: '3. Tümen' });
  again.mk({ title: '7. Tümen', geometry: at(34.75 + dLng(23)) });
  const pre = US.splitItem(again.get(a2.id), splitOp(again, a2.id, TEN), again.s.unitTypes, { around: again.s });
  assert.deepEqual(pre.parts.map((p) => p.geometry.coordinates), ra.data.ids.map((id) => w.get(id).geometry.coordinates));
});

test('2.2: son bilinen konum isareti ve baska katmandaki isaret de engeldir; cizgi ve alan engel degil', () => {
  const w = world();
  const u = w.mk();
  const plain = US.ringPositions(u.geometry.coordinates, 6, KM);
  w.run('item:create', { item: { type: 'marker', layerId: w.open.id, geometry: at(...plain[0]), title: 'Kasaba' } });
  w.s.lastSeen = [{ id: 'ls_aaaaaaa', itemId: 'i_yokyokyok', for: { profiles: [], groups: [] }, at: 1, view: { geometry: at(...plain[1]), icon: {}, title: 'x', titleEn: '', status: 'active' } }];
  w.run('item:create', { item: { type: 'line', layerId: w.open.id, geometry: { type: 'LineString', coordinates: [plain[2], plain[3]] }, title: 'Yol' } });
  const r = w.run('unit:split', splitOp(w, u.id, [{ count: 6, pattern: '{ad} {n}', mode: 'equal' }]));
  const got = r.data.ids.map((id) => w.get(id).geometry.coordinates);
  for (const p of got) assert.ok(km(p, plain[0]) >= KM * 0.99 && km(p, plain[1]) >= KM * 0.99, String(p));
  assert.ok(got.some((p) => km(p, plain[2]) < 1), 'cizginin ucu engel degil');
});

test('2.3: onizleme damgasi (expectSpots): tutarsa yazar, tutmazsa iki dilli ret ve oturum ayni; yoksa eski istemci gibi', () => {
  const w = world();
  const u = w.mk();
  const other = w.mk({ title: 'Komsu', geometry: at(34.75 + dLng(KM), LAT) });
  const plan = US.splitItem(w.get(u.id), splitOp(w, u.id, TEN), w.s.unitTypes, { open: US.openNames(w.s, w.get(u.id)), around: w.s });
  const key = US.spotsStamp(plan);
  // komsu tasinirsa damga tutmaz
  w.run('item:update', { id: other.id, patch: { geometry: at(34.75 - dLng(KM), LAT) } });
  const before = ser(w.s);
  assert.throws(() => w.run('unit:split', splitOp(w, u.id, TEN, { expectSpots: key })), (e) => /Çevredeki ikonlar bu arada değişti/.test(e.message) && /Nearby icons changed/.test(e.messageEn));
  assert.equal(ser(w.s), before);
  const plan2 = US.splitItem(w.get(u.id), splitOp(w, u.id, TEN), w.s.unitTypes, { open: US.openNames(w.s, w.get(u.id)), around: w.s });
  const r = w.run('unit:split', splitOp(w, u.id, TEN, { expectSpots: US.spotsStamp(plan2) }));
  assert.deepEqual(r.data.ids.map((id) => w.get(id).geometry.coordinates), plan2.parts.map((p) => p.geometry.coordinates), 'sunucu onizlemenin konumlarini yazar');
  const v = w.mk({ geometry: at(36, LAT) });
  assert.equal(w.run('unit:split', splitOp(w, v.id, TEN)).data.ids.length, 10, 'damgasiz istek kabul');
});

// ---------------------------------------------------------------- 2.4 gizlilik

test('2.4: parcalari goren bir girisin goremedigi ikondan kacinilmaz (bosluk ikonu ele vermez); masaya uyari', () => {
  const w = world();
  // herkese acik birlik; yaninda yalniz masanin gordugu gizli ikon
  const u = w.mk({ layerId: w.open.id });
  const plain = US.ringPositions(u.geometry.coordinates, 10, KM);
  w.run('item:create', { item: { type: 'marker', layerId: w.layer.id, geometry: at(...plain[0]), title: 'Gizli', factionId: w.fb.id } });
  const pre = US.splitItem(w.get(u.id), splitOp(w, u.id, TEN), w.s.unitTypes, { around: w.s });
  assert.deepEqual(pre.parts.map((p) => p.geometry.coordinates), plain, 'gizli ikon yokmus gibi');
  assert.deepEqual(pre.notes.map((x) => x.key), ['secret']);
  assert.match(pre.notes[0].tr, /1 parça/);
  assert.match(pre.notes[0].en, /1 part/);
  const r = w.run('unit:split', splitOp(w, u.id, TEN));
  assert.deepEqual(r.data.ids.map((id) => w.get(id).geometry.coordinates), plain);
  // ayni gizli ikon, yalniz masanin gordugu bir birlik bolunurken engeldir
  const v = w.mk({ geometry: at(36, LAT) });
  const plain2 = US.ringPositions(v.geometry.coordinates, 10, KM);
  w.run('item:create', { item: { type: 'marker', layerId: w.layer.id, geometry: at(...plain2[0]), title: 'Gizli 2' } });
  const r2 = w.run('unit:split', splitOp(w, v.id, TEN));
  for (const id of r2.data.ids) assert.ok(km(w.get(id).geometry.coordinates, plain2[0]) >= KM * 0.99);
});

test('2.4: kendi tarafina acik birlik: tarafin gordugu ikondan kacinir, karsi tarafin gizli ikonundan kacinmaz', () => {
  const w = world();
  const u = w.mk({ layerId: w.layer.id, visibility: { mode: 'custom', allowedProfiles: [w.own.id], allowedGroups: [] } });
  const plain = US.ringPositions(u.geometry.coordinates, 10, KM);
  w.run('item:create', { item: { type: 'marker', layerId: w.layer.id, geometry: at(...plain[0]), title: 'Bizim', visibility: { mode: 'custom', allowedProfiles: [w.own.id], allowedGroups: [] } } });
  w.run('item:create', { item: { type: 'marker', layerId: w.layer.id, geometry: at(...plain[3]), title: 'Onlarin', visibility: { mode: 'custom', allowedProfiles: [w.foe.id], allowedGroups: [] } } });
  const r = w.run('unit:split', splitOp(w, u.id, TEN));
  const got = r.data.ids.map((id) => w.get(id).geometry.coordinates);
  for (const p of got) assert.ok(km(p, plain[0]) >= KM * 0.99, 'gordugu ikon');
  assert.ok(got.some((p) => km(p, plain[3]) < 0.01), 'goremedigi ikonun yeri bos birakilmaz');
});
