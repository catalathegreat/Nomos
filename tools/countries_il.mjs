// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v29 2.1 taban verisi.
// Ulke = illerinin birlesimi (dissolve). Girdi, il dosyalarinin (tools/admin1_data.mjs) uretildigi ayni inceltilmis ve
// yuvarlanmis koordinatlardir; birlesimden sonra ek yuvarlama ya da inceltme yapilmaz, dis kenar koseleri il koseleridir.
// Ozellikler, ulke listesi ve sirasi public/data/countries-50m.geojson'dan gelir.
// Taban sahiplik: il, kodunun ulkesine (ilk 3 harf) aittir. Istisnalar yalniz SPEC tablosundakiler (BASE_OWNER_*),
// public/data/admin1/owners.json'a yazilir ve ulke birlesimine yansir.
//
// Uretim tools/admin1_data.mjs icinden, il dosyalariyla ayni komutla yapilir. Bu dosya ayrica olcum aracidir; depodaki
// uretilmis dosyalari okur, ham veri gerektirmez:
//   node tools/countries_il.mjs --measure all|TUR,SYR [--diff] [--json CIKTI.json]
// --measure: ulke basina bosluk / tasma (km2), komsu ulkeler arasi ortusme ve bosluk, nokta, dis halka, gzip, SHA-256.
// --diff: 50m'ye gore icerik farklari (ulke ulke kazanilan ve kaybedilen km2, ozel yerler).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';

// Yetim birimler (50m'de ulkesi yok) ev sahibine; null: hicbir ulkeye katilmaz (Spratly bugunku gibi haritada yok)
export const BASE_OWNER_UNITS = Object.freeze({
  KAB: 'KAZ', ESB: 'CYP', WSB: 'CYP', USG: 'CUB', GIB: 'GBR', UMI: 'USA', CLP: 'FRA', CSI: 'AUS', PGA: null,
});
// Il duzeyinde istisna yok: Kudus ili (ISR-3058) il verisinin kararini alir ve tamamiyla ISR'de kalir (duzeltme 3;
// Dogu Kudus, yani 50m PSX ile ilin kesisimi, olculen 130,9 km2, yeni tabanda ISR'de gorunur). Liste yetimler disinda bos.
export const BASE_OWNER_PROVINCES = Object.freeze({});
export const OWNERS_RULE = 'Il, kodunun ulkesine (ilk 3 harf) aittir; provinces bu kuralin istisnalaridir, null: hicbir ulke. '
  + 'A province belongs to the country of its code prefix; provinces lists the exceptions, null: no country. SPEC-v29 2.1';

const A3_FILE = /^[A-Z]{3}\.json$/;
const polysOf = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function fail(code, tr, en) {
  const e = new Error(`${tr}\n${en}`);
  e.code = code;
  return e;
}

// public/data/admin1 klasorundeki ulke dosyalari: Map(A3 -> FeatureCollection), A3 sirali
export function loadAdmin1Dir(dir) {
  const d = dir instanceof URL ? fileURLToPath(dir) : dir;
  const out = new Map();
  for (const f of fs.readdirSync(d).filter((x) => A3_FILE.test(x)).sort()) {
    out.set(f.slice(0, 3), JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')));
  }
  return out;
}

// Ilin taban sahibi: istisna varsa o (null olabilir), yoksa kod oneki
export function ownerOfBase(code, owners) {
  const p = owners && owners.provinces;
  if (p && has(p, code)) return p[code];
  return String(code).slice(0, 3);
}

// owners.json icerigi. files: Map(A3 -> il FeatureCollection), countryCodes: 50m ulke kodlari (sirali dizi)
export function baseOwners(files, countryCodes) {
  const codes = new Set(countryCodes);
  const missing = countryCodes.filter((c) => !files.has(c) || !files.get(c).features.length);
  if (missing.length) {
    throw fail('ZM_IL_MISSING', `Il verisi olmayan ulke var, uretim durdu: ${missing.join(', ')}`,
      `Countries without province data, generation stopped: ${missing.join(', ')}`);
  }
  const orphans = [...files.keys()].filter((a) => !codes.has(a) && !has(BASE_OWNER_UNITS, a));
  if (orphans.length) {
    throw fail('ZM_IL_ORPHAN', `Ulkesi ve taban sahibi olmayan il birimi var, uretim durdu: ${orphans.join(', ')}`,
      `Province units with no country and no base owner, generation stopped: ${orphans.join(', ')}`);
  }
  const provinces = {};
  const set = (id, owner) => {
    if (owner !== null && !codes.has(owner)) {
      throw fail('ZM_IL_OWNER', `Taban sahibi ulke listesinde yok: ${id} -> ${owner}`, `Base owner is not a country: ${id} -> ${owner}`);
    }
    provinces[id] = owner;
  };
  for (const [unit, host] of Object.entries(BASE_OWNER_UNITS)) {
    if (!files.has(unit) || codes.has(unit)) continue;
    for (const f of files.get(unit).features) set(f.id, host);
  }
  for (const [id, owner] of Object.entries(BASE_OWNER_PROVINCES)) {
    const fc = files.get(id.slice(0, 3));
    if (fc && fc.features.some((f) => f.id === id)) set(id, owner);
  }
  const sorted = {};
  for (const k of Object.keys(provinces).sort()) sorted[k] = provinces[k];
  return { rule: OWNERS_RULE, units: { ...BASE_OWNER_UNITS }, provinces: sorted };
}

// Sahibe gore iller: Map(A3 -> [il Feature]) (il kodu sirali)
export function provincesByOwner(files, owners) {
  const by = new Map();
  for (const fc of files.values()) {
    for (const p of fc.features) {
      const o = ownerOfBase(p.id, owners);
      if (!o) continue;
      if (!by.has(o)) by.set(o, []);
      by.get(o).push(p);
    }
  }
  for (const list of by.values()) list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return by;
}

// Illerin birlesimi. Koordinatlar oldugu gibi kalir (ek yuvarlama yok).
export function dissolve(features) {
  // tek il de birlesimden gecer (kendisiyle; turf.union en az iki geometri ister). Ham halkasi kendini kesen ya da parcalari
  // ortusen tek illi ulke (FRO, PCN) boylece il aktarmanin polyclip ciktisiyla ayni temsile gelir; il gidip geri gelince
  // ulke birebir doner (v29 dogrulama 4 K-1). Obur tek illi ulkelerde sonuc ham geometriyle aynidir.
  const list = features.length === 1 ? [features[0], features[0]] : features;
  const u = turf.union(turf.featureCollection(list.map((f) => ({ type: 'Feature', properties: {}, geometry: f.geometry }))));
  if (!u || !u.geometry) return null;
  const ps = polysOf(u.geometry);
  if (!ps.length) return null;
  return ps.length === 1 ? { type: 'Polygon', coordinates: ps[0] } : { type: 'MultiPolygon', coordinates: ps };
}

// countries-il FeatureCollection: 50m ulke listesi, sirasi ve ozellikleri; geometri illerin birlesimi
export function buildCountriesIl(files, countries50m, owners) {
  const by = provincesByOwner(files, owners);
  const features = countries50m.features.map((c) => {
    const ps = by.get(c.id) || [];
    const geometry = ps.length ? dissolve(ps) : null;
    if (!geometry) throw fail('ZM_IL_MISSING', `Ulkenin il birlesimi bos: ${c.id}`, `Province union is empty: ${c.id}`);
    return { type: 'Feature', id: c.id, properties: c.properties, geometry };
  });
  return { type: 'FeatureCollection', features };
}

export const countriesIlText = (fc) => JSON.stringify(fc);

// ------------------------------------------------------------------ olcum

const km2 = (g) => turf.area(g) / 1e6;
const feat = (geometry) => ({ type: 'Feature', properties: {}, geometry });

function bboxOf(g) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const poly of polysOf(g)) for (const r of poly) for (const [x, y] of r) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}
const bboxHit = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const grow = (b, d) => [b[0] - d, b[1] - d, b[2] + d, b[3] + d];

// g'yi kutuya kirpar (kutunun icindeki her seyle islem ayni kalir, buyuk ulkede hiz icin)
function clip(g, box) {
  const c = turf.bboxClip(feat(g), box).geometry;
  const ps = polysOf(c).map((poly) => poly.filter((r) => r.length >= 4)).filter((poly) => poly.length);
  if (!ps.length) return null;
  return ps.length === 1 ? { type: 'Polygon', coordinates: ps[0] } : { type: 'MultiPolygon', coordinates: ps };
}

function areaOf(fn) {
  const r = fn();
  return r && r.geometry ? km2(r) : 0;
}

export function diffKm2(a, b) {
  if (!a) return 0;
  if (!b) return km2(feat(a));
  return areaOf(() => turf.difference(turf.featureCollection([feat(a), feat(b)])));
}

export function interKm2(a, b, box) {
  const ca = box ? clip(a, box) : a; const cb = box ? clip(b, box) : b;
  if (!ca || !cb) return 0;
  return areaOf(() => turf.intersect(turf.featureCollection([feat(ca), feat(cb)])));
}

export function geomStats(g) {
  let points = 0; let outer = 0; let holes = 0;
  for (const poly of polysOf(g)) { outer++; holes += poly.length - 1; for (const r of poly) points += r.length; }
  return { points, outer, holes };
}

export function fileStats(buf) {
  const fc = JSON.parse(buf.toString('utf8'));
  const s = { bytes: buf.length, gzip: zlib.gzipSync(buf, { level: 9 }).length, sha256: crypto.createHash('sha256').update(buf).digest('hex'), points: 0, outer: 0, holes: 0, countries: fc.features.length };
  for (const f of fc.features) { const g = geomStats(f.geometry); s.points += g.points; s.outer += g.outer; s.holes += g.holes; }
  return s;
}

// Il kenar parcalari izgarasi: bir nokta bir il kenarinin ustunde mi (1e-9 derece)
function edgeGrid(provinces, cell = 0.05) {
  const grid = new Map();
  for (const p of provinces) for (const poly of polysOf(p.geometry)) for (const r of poly) for (let i = 1; i < r.length; i++) {
    const a = r[i - 1]; const b = r[i];
    const x0 = Math.floor(Math.min(a[0], b[0]) / cell); const x1 = Math.floor(Math.max(a[0], b[0]) / cell);
    const y0 = Math.floor(Math.min(a[1], b[1]) / cell); const y1 = Math.floor(Math.max(a[1], b[1]) / cell);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = `${x},${y}`;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push([a, b]);
    }
  }
  return (q) => {
    for (const [a, b] of grid.get(`${Math.floor(q[0] / cell)},${Math.floor(q[1] / cell)}`) || []) {
      const dx = b[0] - a[0]; const dy = b[1] - a[1]; const l = dx * dx + dy * dy;
      const t = l ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l)) : 0;
      if (Math.hypot(a[0] + t * dx - q[0], a[1] + t * dy - q[1]) < 1e-9) return true;
    }
    return false;
  };
}

// Ulke basina, birlesimden bagimsiz islemlerle:
//   tasma  = her il icin (il - ulke) alanlari toplami
//   bosluk = ulke - il1 - il2 - ... (ardisik fark) kalan alan
//   koseler: il kosesi mi; degilse bir il kenarinin ustunde mi (ilin kendi kenarlarinin kesisim noktasi) ya da hicbiri
//   ilAlanFarki = ulke alani - il alanlari toplami (il verisinin kendi ic ortusmesi ya da kendini kesen halka; bilgi)
export function measureCountry(country, provinces) {
  const C = country.geometry;
  let over = 0; let sum = 0;
  let rest = C;
  for (const p of provinces) {
    const box = grow(bboxOf(p.geometry), 0.01);
    const cc = clip(C, box);
    over += diffKm2(p.geometry, cc);
    sum += km2(p);
    if (rest) {
      const d = turf.difference(turf.featureCollection([feat(rest), feat(p.geometry)]));
      rest = d && d.geometry ? d.geometry : null;
    }
  }
  const area = km2(country);
  const gap = rest ? km2(feat(rest)) : 0;
  const keys = new Set();
  for (const p of provinces) for (const poly of polysOf(p.geometry)) for (const r of poly) for (const q of r) keys.add(`${q[0]},${q[1]}`);
  const onEdge = edgeGrid(provinces);
  let crossings = 0; let stray = 0;
  for (const poly of polysOf(C)) for (const r of poly) for (const q of r) {
    if (keys.has(`${q[0]},${q[1]}`)) continue;
    if (onEdge(q)) crossings++; else stray++;
  }
  return { id: country.id, provinces: provinces.length, area, gap, over, crossings, stray, ilAreaDelta: area - sum, ...geomStats(C) };
}

// Komsu ulkeler: en az bir ortak kose. Ortusme: komsu ciftin kesisimi. Bosluk: dunya birlesiminin delikleri, illerin dunya
// birlesiminin delikleriyle karsilastirilir (ulkeler arasinda yeni delik = bosluk).
export function measureNeighbours(fc, provincesFlat) {
  const owner = new Map();
  const pairs = new Map();
  fc.features.forEach((f, i) => {
    for (const poly of polysOf(f.geometry)) for (const r of poly) for (const q of r) {
      const k = `${q[0]},${q[1]}`;
      const o = owner.get(k);
      if (o === undefined) owner.set(k, i);
      else if (o !== i) { const a = Math.min(o, i); const b = Math.max(o, i); pairs.set(`${a}|${b}`, [a, b]); }
    }
  });
  const boxes = fc.features.map((f) => bboxOf(f.geometry));
  const overlaps = [];
  let overlapTotal = 0;
  for (const [a, b] of pairs.values()) {
    const ba = boxes[a]; const bb = boxes[b];
    const box = grow([Math.max(ba[0], bb[0]), Math.max(ba[1], bb[1]), Math.min(ba[2], bb[2]), Math.min(ba[3], bb[3])], 0.01);
    const x = interKm2(fc.features[a].geometry, fc.features[b].geometry, box);
    overlapTotal += x;
    if (x > 0) overlaps.push({ a: fc.features[a].id, b: fc.features[b].id, km2: x });
  }
  const holesOf = (features) => {
    const u = turf.union(turf.featureCollection(features.map((f) => feat(f.geometry))));
    const hs = [];
    for (const poly of polysOf(u.geometry)) for (let i = 1; i < poly.length; i++) {
      const h = { type: 'Polygon', coordinates: [poly[i]] };
      hs.push({ km2: km2(feat(h)), at: turf.pointOnFeature(feat(h)).geometry.coordinates });
    }
    return { area: km2(u), holes: hs };
  };
  const wc = holesOf(fc.features);
  const wp = holesOf(provincesFlat);
  const sumC = fc.features.reduce((s, f) => s + km2(f), 0);
  const key = (h) => h.km2.toFixed(3);
  const provHoleKeys = new Map();
  for (const h of wp.holes) provHoleKeys.set(key(h), (provHoleKeys.get(key(h)) || 0) + 1);
  const newHoles = [];
  for (const h of wc.holes) {
    const n = provHoleKeys.get(key(h)) || 0;
    if (n > 0) provHoleKeys.set(key(h), n - 1); else newHoles.push(h);
  }
  return {
    neighbourPairs: pairs.size, overlaps, overlapTotal,
    worldArea: wc.area, provincesWorldArea: wp.area, sumCountryArea: sumC,
    worldHoles: wc.holes.length, provinceWorldHoles: wp.holes.length, newHoles,
    smallHoles: wc.holes.filter((h) => h.km2 < 1).sort((x, y) => x.km2 - y.km2),
  };
}

// 50m'ye gore icerik farki: ulke basina kazanilan (il - 50m) ve kaybedilen (50m - il); ulkeden ulkeye gecen alan
export function contentDiff(il, c50) {
  const by50 = new Map(c50.features.map((f) => [f.id, f.geometry]));
  const rows = [];
  for (const f of il.features) {
    const g50 = by50.get(f.id);
    rows.push({ id: f.id, nameTr: f.properties.nameTr, il: km2(f), m50: km2(feat(g50)), gained: diffKm2(f.geometry, g50), lost: diffKm2(g50, f.geometry) });
  }
  const b50 = c50.features.map((f) => bboxOf(f.geometry));
  const flows = [];
  il.features.forEach((a) => {
    const ba = bboxOf(a.geometry);
    c50.features.forEach((b, j) => {
      if (b.id === a.id || !bboxHit(ba, b50[j])) return;
      const bb = b50[j];
      const box = grow([Math.max(ba[0], bb[0]), Math.max(ba[1], bb[1]), Math.min(ba[2], bb[2]), Math.min(ba[3], bb[3])], 0.01);
      const x = interKm2(a.geometry, b.geometry, box);
      if (x >= 1) flows.push({ to: a.id, from: b.id, km2: x });
    });
  });
  flows.sort((x, y) => y.km2 - x.km2 || (x.to < y.to ? -1 : 1));
  return { rows, flows };
}

// Ozel yerler: kutu icinde ulke il-tabaninda kimde, 50m'de kimde
export const SPECIAL_PLACES = [
  { tr: 'Fas-Cezayir (guney kutu)', box: [-7.53, 29.38, -3.56, 31.18], pairs: [['MAR', 'DZA'], ['DZA', 'MAR']] },
  { tr: 'Fas-Cezayir (kuzey kutu)', box: [-3.85, 31.35, -2.83, 32.04], pairs: [['MAR', 'DZA'], ['DZA', 'MAR']] },
  { tr: 'Demcok / Cumar', box: [78.84, 32.51, 79.62, 33.46], pairs: [['IND', 'CHN'], ['CHN', 'IND']] },
  { tr: 'Septe', box: [-5.45, 35.82, -5.24, 35.94], pairs: [['ESP', 'MAR'], ['MAR', 'ESP']] },
  { tr: 'Melilla', box: [-3.0, 35.25, -2.9, 35.33], pairs: [['ESP', 'MAR'], ['MAR', 'ESP']] },
  { tr: 'Kudus ili (ISR-3058, il verisinde ISR)', box: [34.8, 31.6, 35.35, 31.95], pairs: [['PSX', 'ISR'], ['ISR', 'PSX']] },
  { tr: 'Cebelitarik', box: [-5.4, 36.08, -5.32, 36.17], pairs: [['GBR', null], ['GBR', 'ESP'], ['ESP', 'GBR']] },
  { tr: 'Baykonur', box: [62.9, 45.4, 64.3, 46.3], pairs: [['KAZ', null]] },
  { tr: 'Akrotiri', box: [32.8, 34.55, 33.1, 34.72], pairs: [['CYP', null], ['CYP', 'CYN']] },
  { tr: 'Dhekelia', box: [33.6, 34.95, 33.95, 35.12], pairs: [['CYP', null], ['CYP', 'CYN'], ['CYN', 'CYP']] },
  { tr: 'Guantanamo', box: [-75.3, 19.85, -75.0, 20.05], pairs: [['CUB', null]] },
];

// pair [A, B]: A'nin il-tabaninda olup 50m'de B'de olan alan (B null: 50m'de A'da olmayan, B'nin yerine A'nin 50m'si)
export function specialPlaces(il, c50) {
  const gi = new Map(il.features.map((f) => [f.id, f.geometry]));
  const g5 = new Map(c50.features.map((f) => [f.id, f.geometry]));
  return SPECIAL_PLACES.map((s) => ({
    tr: s.tr,
    box: s.box,
    rows: s.pairs.map(([a, b]) => {
      const ca = clip(gi.get(a), s.box);
      if (b === null) {
        // A'nin il-tabaninda kazandigi: kutu icinde A_il - A_50
        const c5 = clip(g5.get(a), s.box);
        return { a, b: `${a} 50m disi`, km2: ca ? diffKm2(ca, c5) : 0 };
      }
      return { a, b, km2: interKm2(gi.get(a), g5.get(b), s.box) };
    }),
  }));
}

// ------------------------------------------------------------------ komut satiri

function argOf(argv, name, def) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def;
}

const f2 = (x) => (Number.isFinite(x) ? x.toFixed(4) : '-');

export function measureMain(argv = process.argv.slice(2), { log = console.log, root = '.' } = {}) {
  const r = (p) => path.join(root, p);
  const ilBuf = fs.readFileSync(r('public/data/countries-il.geojson'));
  const c50Buf = fs.readFileSync(r('public/data/countries-50m.geojson'));
  const il = JSON.parse(ilBuf.toString('utf8'));
  const c50 = JSON.parse(c50Buf.toString('utf8'));
  const files = loadAdmin1Dir(r('public/data/admin1'));
  const owners = JSON.parse(fs.readFileSync(r('public/data/admin1/owners.json'), 'utf8'));
  const which = argOf(argv, '--measure', 'all');
  const want = which === 'all' ? null : new Set(which.split(',').map((x) => x.trim()).filter(Boolean));
  const result = { files: { il: fileStats(ilBuf), m50: fileStats(c50Buf) } };
  log(`countries-il: ${result.files.il.bytes} B, gzip ${result.files.il.gzip} B, nokta/points ${result.files.il.points}, dis halka/outer ${result.files.il.outer}, delik/holes ${result.files.il.holes}, sha256 ${result.files.il.sha256}`);
  log(`countries-50m: ${result.files.m50.bytes} B, gzip ${result.files.m50.gzip} B, nokta/points ${result.files.m50.points}, dis halka/outer ${result.files.m50.outer}, delik/holes ${result.files.m50.holes}`);
  const by = provincesByOwner(files, owners);
  const t0 = Date.now();
  result.countries = [];
  let maxGap = 0; let maxOver = 0; let crossings = 0; let stray = 0;
  for (const c of il.features) {
    if (want && !want.has(c.id)) continue;
    const m = measureCountry(c, by.get(c.id) || []);
    result.countries.push(m);
    maxGap = Math.max(maxGap, m.gap); maxOver = Math.max(maxOver, m.over); crossings += m.crossings; stray += m.stray;
  }
  log(`ulke/countries ${result.countries.length}: en buyuk bosluk/max gap ${f2(maxGap)} km2, en buyuk tasma/max overflow ${f2(maxOver)} km2, il kenari kesisim noktasi/province edge crossings ${crossings}, il kenari disinda nokta/stray vertices ${stray} (${Date.now() - t0} ms)`);
  for (const m of result.countries.filter((x) => x.gap >= 0.0001 || x.over >= 0.0001 || x.stray)) {
    log(`  ${m.id}: bosluk/gap ${f2(m.gap)} km2, tasma/overflow ${f2(m.over)} km2, kose/stray ${m.stray}`);
  }
  if (!want) {
    const t1 = Date.now();
    const flat = [...by.values()].flat();
    const n = measureNeighbours(il, flat);
    result.neighbours = n;
    log(`komsu cift/neighbour pairs ${n.neighbourPairs}: ortusme/overlap toplam ${f2(n.overlapTotal)} km2 (${n.overlaps.length} cift)`);
    for (const o of n.overlaps) log(`  ortusme/overlap ${o.a}-${o.b} ${f2(o.km2)} km2`);
    log(`dunya birlesimi/world union ${f2(n.worldArea)} km2, illerin/provinces ${f2(n.provincesWorldArea)} km2, ulke alanlari toplami/sum ${f2(n.sumCountryArea)} km2`);
    log(`dunya delikleri/world holes ${n.worldHoles} (iller/provinces ${n.provinceWorldHoles}), ulkeler arasi yeni bosluk/new gaps ${n.newHoles.length}`);
    for (const h of n.newHoles) log(`  bosluk/gap ${f2(h.km2)} km2 @ ${h.at.map((x) => x.toFixed(3)).join(',')}`);
    log(`(${Date.now() - t1} ms)`);
  }
  if (argv.includes('--diff')) {
    const t2 = Date.now();
    const d = contentDiff(il, c50);
    result.diff = d;
    result.special = specialPlaces(il, c50);
    log('icerik farki/content diff (50m -> il), kazanilan/gained ve kaybedilen/lost km2, en buyuk 40 net:');
    const rows = d.rows.slice().sort((a, b) => Math.abs(b.gained - b.lost) - Math.abs(a.gained - a.lost));
    for (const x of rows.slice(0, 40)) log(`  ${x.id} ${x.nameTr}: +${x.gained.toFixed(1)} -${x.lost.toFixed(1)} net ${(x.gained - x.lost).toFixed(1)} (50m ${x.m50.toFixed(0)}, il ${x.il.toFixed(0)})`);
    log('ulkeden ulkeye/country to country (il-tabaninda A, 50m de B), en buyuk 40:');
    for (const x of d.flows.slice(0, 40)) log(`  ${x.from} -> ${x.to} ${x.km2.toFixed(1)} km2`);
    for (const s of result.special) log(`ozel/special ${s.tr}: ${s.rows.map((x) => `${x.a}<-${x.b} ${x.km2.toFixed(2)}`).join('; ')}`);
    log(`(${Date.now() - t2} ms)`);
  }
  const out = argOf(argv, '--json', '');
  if (out) fs.writeFileSync(out, JSON.stringify(result, null, 1));
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    measureMain();
  } catch (e) {
    console.error(e && e.message ? e.message : e);
    process.exit(1);
  }
}
