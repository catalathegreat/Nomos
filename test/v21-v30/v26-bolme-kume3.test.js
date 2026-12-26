// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v26 2.1a (dogrulama gecis 3): bolme kumeleri
// dolu haritada da ic ice girmez ve kume kurali parcalari "uzak" sinirinin disina itmez. Merkez yalniz birligi gorunen ikon
// (birlik merkezi) ve gorunen bir kumenin ana ikonudur (kume merkezi); birliksiz ikon yalniz engeldir. Sayilar oyun puanidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import * as US from '../../shared/units-split.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const KPD = 111.32;
const at = (lng, lat) => ({ type: 'Point', coordinates: [lng, lat] });
const dLng = (km, lat) => km / (KPD * Math.cos((lat * Math.PI) / 180));
const km = (p, q) => {
  const lat = (p[1] + q[1]) / 2;
  let d = q[0] - p[0];
  d -= 360 * Math.round(d / 360);
  return Math.hypot(d * KPD * Math.cos((lat * Math.PI) / 180), (q[1] - p[1]) * KPD);
};
function hull(pts, o) {
  const xy = (p) => [(p[0] - o[0]) * KPD * Math.cos((o[1] * Math.PI) / 180), (p[1] - o[1]) * KPD];
  const P = pts.map(xy).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (O, a, b) => (a[0] - O[0]) * (b[1] - O[1]) - (a[1] - O[1]) * (b[0] - O[0]);
  const half = (arr) => {
    const h = [];
    for (const p of arr) {
      while (h.length >= 2 && cr(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
      h.push(p);
    }
    return h.slice(0, -1);
  };
  const H = [...half(P), ...half([...P].reverse())];
  return (p) => {
    if (H.length < 3) return false;
    const q = xy(p);
    return H.every((a, i) => { const b = H[(i + 1) % H.length]; return (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) >= 0; });
  };
}

function world() {
  const admin = makeProfile({ username: 'kriz', role: 'admin', passHash: HASH });
  const s = newSessionData({ name: 'Deneme', admin });
  const run = (kind, payload = {}) => applyOp(s, admin, { kind, ...payload }, { passHash: HASH });
  const ownId = run('profile:create', { username: 'kuzey', password: 'abcd1234', canEdit: true }).data.profile.id;
  const own = s.profiles.find((p) => p.id === ownId);
  const layer = run('layer:create', { layer: { name: 'Masa', visibility: { mode: 'admin' } } }).data.layer;
  const open = run('layer:create', { layer: { name: 'Acik', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey' } }).data.faction;
  run('faction:update', { id: fa.id, patch: { parties: { profiles: [own.id], groups: [] } } });
  const inf = run('unitType:create', { unitType: { name: 'Asker', category: 'infantry' } }).data.unitType;
  const get = (id) => s.items.find((it) => it.id === id);
  const layerOf = (id) => s.layers.find((l) => l.id === get(id).layerId);
  // birlik (birligi olan ikon) ya da yalniz isaret (birliksiz ikon)
  const unit = (title, lng, lat, count = 10000, extra = {}) => run('item:create', { item: { type: 'marker', layerId: layer.id, geometry: at(lng, lat), title, factionId: fa.id, forces: [{ typeId: inf.id, count }], ...extra } }).data.item.id;
  const mark = (title, lng, lat, extra = {}) => run('item:create', { item: { type: 'marker', layerId: layer.id, geometry: at(lng, lat), title, ...extra } }).data.item.id;
  const op = (id, n, spreadKm) => ({ id, rows: [{ count: n, pattern: '{ad} {n}', mode: 'equal' }], rest: 'main', keep: 'command', command: { level: 'division' }, spreadKm, expect: US.unitStamp(get(id), layerOf(id)) });
  const preview = (id, n, spreadKm) => US.splitItem(get(id), op(id, n, spreadKm), s.unitTypes, { around: s });
  const split = (id, n, spreadKm) => {
    const notes = preview(id, n, spreadKm).notes.map((x) => x.key);
    const ids = run('unit:split', op(id, n, spreadKm)).data.ids;
    return { id, n, K: spreadKm, notes, head: get(id).geometry.coordinates, parts: ids.map((x) => get(x).geometry.coordinates) };
  };
  return { s, run, own, layer, open, fa, inf, get, unit, mark, split, preview };
}

// ---------------------------------------------------------------- dogrulamanin senaryosu: demo komitesinin cevresi

// tools/seed_demo.mjs'in on isareti (konum ve birlikli olup olmadigi ayni). Birliksiz alti isaret yalniz engeldir
function demoMarks(w) {
  w.mark('Beyrut (Başkent)', 35.5018, 33.8938);
  w.mark('UNIFIL Karargâhı', 35.1955, 33.1103);
  w.mark('3. Zırhlı Tugay (Gizli Yığınak)', 35.62, 33.32, { icon: { key: 'zm:armor', echelon: 'brigade' } });
  w.mark('Radwan Kuvvetleri', 35.40, 33.25, { icon: { key: 'zm:special_forces', echelon: 'battalion' } });
  w.mark('Amal Milis Hücresi', 35.33, 33.38);
  w.mark('Darbe Planlama Evi', 35.51, 33.87);
  w.unit('A Ordusu', 35.59, 33.10, 620);
  w.unit('A Ordusu Topçusu', 35.60, 32.98, 10);
  w.unit('A Ordusu Hava Unsuru', 35.22, 32.70, 9);
  w.unit('B Ordusu', 35.59, 33.127, 1076);
}

function twoDivisions(gap, K, sevenFirst) {
  const w = world();
  demoMarks(w);
  const lat = 33.2;
  const a = w.unit('3. Tümen', 35.30, lat);
  const b = w.unit('7. Tümen', Math.round((35.30 + dLng(gap, lat)) * 1e6) / 1e6, lat);
  const out = sevenFirst ? [w.split(b, 33, K), w.split(a, 10, K)] : [w.split(a, 10, K), w.split(b, 33, K)];
  return { w, out };
}

for (const [gap, K, sevenFirst] of [[23, 15.3, false], [23, 15.3, true], [23, 15.5, false], [23, 15.5, true], [40, 15.3, false], [40, 15.3, true]]) {
  test(`2.1a demo cevresi: ${gap} km arayla iki tumen, ${String(K).replace('.', ',')} km, ${sevenFirst ? '7. Tümen' : '3. Tümen'} once: zarfa giren parca yok, uzak uyarisi yok`, () => {
    const { w, out } = twoDivisions(gap, K, sevenFirst);
    const [x, y] = out;
    assert.deepEqual([x.parts.length + y.parts.length], [43]);
    const hx = hull([x.head, ...x.parts], x.head);
    const hy = hull([y.head, ...y.parts], y.head);
    assert.equal(x.parts.filter(hy).length, 0, 'ilk bolunenin parcasi ikincinin zarfinda');
    assert.equal(y.parts.filter(hx).length, 0, 'ikinci bolunenin parcasi ilkinin zarfinda');
    for (const c of out) {
      assert.ok(!c.notes.includes('far'), `uzak uyarisi: ${c.notes}`);
      const plain = US.ringsFor(c.n) * c.K;
      const far = Math.max(...c.parts.map((p) => km(p, c.head)));
      assert.ok(far <= 2 * plain * 1.01, `en uzak ${far.toFixed(1)} km, bos yerde ${plain.toFixed(1)} km`);
    }
    // ust uste ikon yok (2.1 surer)
    const markers = w.s.items.filter((it) => it.type === 'marker').map((it) => it.geometry.coordinates);
    for (const c of out) for (const p of c.parts) for (const q of markers) if (p !== q) assert.ok(km(p, q) >= c.K * 0.985, `${p} ~ ${q}`);
  });
}

// ---------------------------------------------------------------- yan etki: kume kurali parcayi uzaga atmaz

test('2.1a kardes tumenler (ordu icinde 20 km, demo cevresi): kume kurali parcayi uzak sinirinin disina itmez', () => {
  const w = world();
  demoMarks(w);
  const lat = 32.6;
  const lng = 35.8;
  const pt = (dx, dy) => [Math.round((lng + dLng(dx, lat)) * 1e6) / 1e6, Math.round((lat + dy / KPD) * 1e6) / 1e6];
  const hq = w.unit('Kuzey Ordusu', lng, lat, 2000);
  const ks = [[0, 20], [20, 0], [0, -20], [-20, 0], [20, 20]].map(([dx, dy], i) => w.unit(`K${i + 1} Tümen`, ...pt(dx, dy)));
  w.unit('Büyük Kolordu', ...pt(25, -25), 20000);
  w.run('command:create', { itemId: hq, level: 'army', members: ks });
  const out = ks.map((id) => w.split(id, 10, 15.4));
  const k2 = out[1];
  const far = Math.max(...k2.parts.map((p) => km(p, k2.head)));
  assert.ok(far <= 2 * 2 * 15.4 * 1.01, `K2 en uzak ${far.toFixed(1)} km`);
  assert.ok(!k2.notes.includes('far'), String(k2.notes));
  assert.equal(w.s.items.filter((it) => it.forces).reduce((n, it) => n + it.forces.reduce((m, r) => m + r.count, 0), 0), 52000 + 20000 + 620 + 10 + 9 + 1076, 'sayi korunur');
});

// ---------------------------------------------------------------- kuralin kendisi: siralama ozelligi

// Rastgele sahnelerde placeParts'in sirasi SPEC-v26 2.1a'daki gibi mi: sinir icinde once serbest, sonra birlik merkezine,
// en son kume merkezine giren adaylar; sinir disina ancak sinir icindeki her bos aday dolunca gecilir, orada halka sirasi.
function scene(rnd) {
  const lat = -60 + rnd() * 120;
  const c = [Math.round((-170 + rnd() * 340) * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6];
  const K = 2 + rnd() * 28;
  const n = 1 + Math.floor(rnd() * 60);
  const off = (r, a) => [c[0] + dLng(r * Math.cos(a), lat), c[1] + (r * Math.sin(a)) / KPD];
  const R = (US.ringsFor(n) + 3) * K;
  const units = Array.from({ length: Math.floor(rnd() * 7) }, () => off(K + rnd() * 2 * R, rnd() * 2 * Math.PI));
  const hubs = Array.from({ length: Math.floor(rnd() * 4) }, () => off(K + rnd() * 2 * R, rnd() * 2 * Math.PI));
  const kin = hubs.flatMap((h) => US.ringPositions(h, 6 + Math.floor(rnd() * 13), K));
  const plain = Array.from({ length: Math.floor(rnd() * 9) }, () => off(rnd() * 2 * R, rnd() * 2 * Math.PI));
  return { c, K, n, avoid: [...units, ...hubs, ...plain], kin, units, hubs };
}

test('2.1a siralama: sinir icinde serbest < birlik merkezi < kume merkezi; sinir disi ancak sinir ici dolunca, halka sirasiyla', () => {
  let seed = 2611;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let outer = 0;
  let tiered = 0;
  for (let k = 0; k < 300; k++) {
    const sc = scene(rnd);
    const { c, K, n } = sc;
    const r = US.placeParts(c, n, K, sc.avoid, [], sc.kin, { units: sc.units, hubs: sc.hubs });
    assert.equal(r.spots.length, n);
    const L = US.placeRingLimit(n);
    const all = US.ringPositions(c, 3 * L * (L + 1), K);
    const B = Math.max(1, 2 * US.ringsFor(n) - 1);
    const cos = Math.max(0.05, Math.cos((c[1] * Math.PI) / 180));
    const loc = (p) => { let d = p[0] - c[0]; d -= 360 * Math.round(d / 360); return [d * KPD * cos, (p[1] - c[1]) * KPD]; };
    const blocks = [...sc.avoid, ...sc.kin].map(loc);
    const H = sc.hubs.map(loc);
    const U = sc.units.map(loc);
    const near = (S, p) => S.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < Math.hypot(...p) * 0.99);
    let ring = 1;
    let end = 6;
    const info = all.map((x, i) => {
      if (i >= end) { ring++; end += 6 * ring; }
      const p = loc(x);
      const blocked = blocks.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < K * 0.99);
      return { ring, blocked, tier: near(H, p) ? 2 : near(U, p) ? 1 : 0 };
    });
    const key = (x) => x.join(',');
    const idx = new Map(all.map((x, i) => [key(x), i]));
    const picked = new Set(r.spots.map((x) => idx.get(key(x))));
    assert.equal(picked.size, n, 'parcalar ayri adaylarda');
    if (r.unplaced) continue;
    const open = info.map((x, i) => ({ ...x, i })).filter((x) => !x.blocked);
    for (const x of open) {
      if (!picked.has(x.i)) continue;
      if (x.ring <= B) {
        // sinir icinde daha dusuk sinifli bos aday atlanmaz; serbestler halka sirasiyla
        for (const y of open) if (y.ring <= B && (y.tier < x.tier || (y.tier === 0 && x.tier === 0 && y.i < x.i))) assert.ok(picked.has(y.i), `sahne ${k}: aday ${y.i} (sinif ${y.tier}) atlandi, ${x.i} (sinif ${x.tier}) secildi`);
        if (x.tier) tiered++;
      } else {
        outer++;
        for (const y of open) if (y.ring <= B || y.ring < x.ring) assert.ok(picked.has(y.i), `sahne ${k}: sinir disi ${x.i} (halka ${x.ring}) secildi, ${y.i} (halka ${y.ring}) bos`);
      }
    }
  }
  assert.ok(outer > 20 && tiered > 100, `ozellik sinandi: sinir disi ${outer}, sinifli ${tiered}`);
});

test('2.1a: engellerin, merkezlerin ve kume parcalarinin sirasi sonucu degistirmez (deterministik)', () => {
  let seed = 77;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let k = 0; k < 40; k++) {
    const sc = scene(rnd);
    const a = US.placeParts(sc.c, sc.n, sc.K, sc.avoid, [], sc.kin, { units: sc.units, hubs: sc.hubs });
    const rev = (v) => [...v].reverse();
    const b = US.placeParts(sc.c, sc.n, sc.K, rev(sc.avoid), [], rev(sc.kin), { units: rev(sc.units), hubs: rev(sc.hubs) });
    assert.deepEqual(b, a);
  }
});

// ---------------------------------------------------------------- merkez kimdir

test('2.1a: birliksiz ikon (kasaba, yer adi) merkez degil, yalniz engel; ayni yerde birlik merkezdir', () => {
  const lat = 31;
  const c = [34.75, lat];
  const east = [Math.round((c[0] + dLng(30, lat)) * 1e6) / 1e6, lat];
  const kasaba = world();
  const u1 = kasaba.unit('Birlik', ...c);
  kasaba.mark('Kasaba', ...east);
  const r1 = kasaba.split(u1, 10, 10);
  // yalniz engel: halka sirasi, yalniz kasabaya araliktan yakin adaylar atlanir
  const L = US.placeRingLimit(10);
  const plain = US.ringPositions(c, 3 * L * (L + 1), 10).filter((p) => km(p, east) >= 10 * 0.99).slice(0, 10);
  assert.deepEqual(r1.parts, plain);
  const tabur = world();
  const u2 = tabur.unit('Birlik', ...c);
  tabur.unit('Tabur', ...east, 500);
  const r2 = tabur.split(u2, 10, 10);
  for (const p of r2.parts) assert.ok(km(p, c) <= km(p, east), `${p}: kendi ${km(p, c).toFixed(1)} / tabur ${km(p, east).toFixed(1)}`);
  const o = US.splitObstacles(tabur.s, tabur.get(u2));
  assert.deepEqual(o.units, [tabur.s.items.find((it) => it.title === 'Tabur').geometry.coordinates]);
  assert.deepEqual(o.hubs, []);
});

test('2.1a: kume merkezi, parcalari kin sayilan komutanliktir; birlik merkezi degildir', () => {
  const w = world();
  const lat = 31;
  const a = w.unit('3. Tümen', 34.75, lat);
  const b = w.unit('7. Tümen', Math.round((34.75 + dLng(23, lat)) * 1e6) / 1e6, lat);
  // dokuz parca 1.000'er, ana ikon 1.000 ile kalir: birligi gorunen bir kume merkezi
  const layer = w.s.layers.find((l) => l.id === w.get(a).layerId);
  w.run('unit:split', { id: a, rows: [{ count: 9, pattern: '{ad} {n}', mode: 'number', value: 1000 }], rest: 'main', keep: 'command', command: { level: 'division' }, spreadKm: 15.3, expect: US.unitStamp(w.get(a), layer) });
  assert.equal(w.get(a).forces[0].count, 1000);
  const o = US.splitObstacles(w.s, w.get(b));
  assert.deepEqual(o.hubs, [w.get(a).geometry.coordinates]);
  assert.deepEqual(o.units, [], 'kume merkezi ikinci kez birlik merkezi sayilmaz');
  assert.equal(o.kin.length, 9);
});

test('2.1a gizlilik: parcalari gorecek bir giris ikonun birligini goremiyorsa ikon birlik merkezi sayilmaz', () => {
  const lat = 31;
  const c = [34.75, lat];
  const east = [Math.round((c[0] + dLng(30, lat)) * 1e6) / 1e6, lat];
  const run = (hidden, layerKey) => {
    const w = world();
    const u = w.unit('Birlik', ...c, 10000, { layerId: w[layerKey].id });
    w.unit('Komsu', ...east, 500, { layerId: w.open.id, ...(hidden ? { forcesHidden: true } : {}) });
    const o = US.splitObstacles(w.s, w.get(u));
    return { units: o.units.length, avoid: o.avoid.length, parts: w.split(u, 10, 10).parts };
  };
  // herkese acik birlik: sunum ekrani komsunun gizli birligini goremez, komsu yalniz engeldir
  const pubHidden = run(true, 'open');
  const pubMark = (() => {
    const w = world();
    const u = w.unit('Birlik', ...c, 10000, { layerId: w.open.id });
    w.mark('Komsu', ...east, { layerId: w.open.id });
    return w.split(u, 10, 10).parts;
  })();
  assert.deepEqual([pubHidden.units, pubHidden.avoid], [0, 1]);
  assert.deepEqual(pubHidden.parts, pubMark, 'gizli birlik ile birliksiz ikon ayni yerlesimi verir');
  // birligi acik komsu herkese acik birlikte merkezdir; yalniz masanin gordugu birlikte gizli birlik de merkezdir
  assert.equal(run(false, 'open').units, 1);
  assert.equal(run(true, 'layer').units, 1);
});

// ---------------------------------------------------------------- 2.5 uyari esigi

test('2.5: en uzak parca tam iki kat uzaktaysa (koordinat yuvarlamasi) "uzak" uyarisi cikmaz; asinca cikar', () => {
  const at2 = US.placeNotes({ shifted: true, unplaced: 0, plainKm: 30.6, farKm: 61.2 + 1e-7 });
  assert.deepEqual(at2.map((x) => x.key), ['shifted']);
  const over = US.placeNotes({ shifted: true, unplaced: 0, plainKm: 30.6, farKm: 76.5 });
  assert.deepEqual(over.map((x) => x.key), ['far']);
});

test('2.5: "boş yer bulunamadı" uyarısı en uzak parçanın uzaklığını da söyler (iki dil, dile göre sayı biçimi)', () => {
  const [note] = US.placeNotes({ shifted: true, unplaced: 3, plainKm: 20, farKm: 125.64 });
  assert.equal(note.key, 'full');
  assert.equal(note.tr, '3 parça için boş yer bulunamadı; bunlar komşu ikonların yakınına düşer (en uzak parça merkezden 125,6 km). Aralığı küçültün ya da birliği daha boş bir yere taşıyıp yeniden bölün.');
  assert.equal(note.en, 'No free spot was found for 3 parts; they land close to nearby icons (the farthest part is 125.6 km from the centre). Reduce the distance, or move the unit to emptier ground and split again.');
  const [one] = US.placeNotes({ shifted: true, unplaced: 1, plainKm: 20, farKm: 40 });
  assert.match(one.en, /^No free spot was found for 1 part; it lands close to nearby icons \(the farthest part is 40 km from the centre\)\./);
});
