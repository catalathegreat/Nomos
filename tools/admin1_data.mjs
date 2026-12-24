// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Il / vilayet (admin-1) veri hatti.
// Natural Earth 10m admin-1 (kamu mali) ham dosyasini ulke basina inceltilmis kucuk dosyalara boler:
//   public/data/admin1/<ADM0_A3>.json  (FeatureCollection; uygulama yalniz acilan ulkeyi tembel yukler)
//   public/data/admin1/index.json      (ulke -> il sayisi; uygulamanin ilk yuklemesine girmez)
//   public/data/admin1/owners.json     (SPEC-v29: taban sahiplik istisnalari, tools/countries_il.mjs)
//   public/data/countries-il.geojson   (SPEC-v29: ulke = illerinin birlesimi; liste, sira ve ozellikler 50m'den)
// Kullanim:
//   node tools/admin1_data.mjs [--raw raw/ne_10m_admin_1_states_provinces.geojson] [--out public/data/admin1]
//                              [--tolerance 0.01] [--precision 3] [--measure TUR,RUS,USA|all]
//                              [--countries public/data/countries-50m.geojson] [--countries-out public/data/countries-il.geojson]
// --countries ve --countries-out verilmezse --out klasorunun ust klasorundeki countries-50m.geojson okunur ve
// countries-il.geojson yazilir. --measure ayrica ulke basina il birlesimi bosluk/tasma olcumunu yazar (all: hepsi).
// Inceltme topolojiyi korur (komsu illerin ortak siniri tek yay olarak bir kez inceltilir: aralik ya da ust uste
// binme olusmaz). Yeni npm bagimliligi yoktur. Ayni girdi ayni ciktiyi verir (tekrar uretilebilir).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { baseOwners, buildCountriesIl, countriesIlText, measureCountry, provincesByOwner } from './countries_il.mjs';

export const DEFAULT_RAW = 'raw/ne_10m_admin_1_states_provinces.geojson';
export const DEFAULT_OUT = 'public/data/admin1';
export const DEFAULT_TOLERANCE = 0.01; // derece; olcum: docs/denetim/v19-2026-11-22/uygulama-il.md
export const DEFAULT_PRECISION = 3; // ondalik basamak (0,001 derece ~ 110 m)
// Kucuk il (Malta, Singapur ilceleri) tolerans yuzunden yok olmasin: ilin tolerans tavani alaninin karekokunun bu kati
export const SMALL_FACTOR = 0.08;
export const MIN_TOLERANCE = 0.0005;
export const SOURCE = 'Natural Earth 10m admin-1 states/provinces (public domain, naturalearthdata.com)';

// type_en -> Turkce tur adi. Listede olmayan tur Ingilizce adiyla kalir.
export const TYPE_TR = {
  Province: 'İl', State: 'Eyalet', Region: 'Bölge', District: 'Bölge', County: 'Kontluk', Department: 'Departman',
  'Commune|Municipality': 'Belediye', Municipality: 'Belediye', Prefecture: 'Prefektörlük',
  'Metropolitan department': 'Departman', 'Statistical Region': 'İstatistik bölgesi', Governorate: 'Valilik',
  Parish: 'Bucak', 'Unitary Authority': 'Üniter idare', 'Autonomous Community': 'Özerk topluluk', Canton: 'Kanton',
  'Metropolitan Borough': 'Metropol ilçesi', 'Highly Urbanized City': 'Büyükşehir', City: 'Şehir', Republic: 'Cumhuriyet',
  'Autonomous Province': 'Özerk il', 'Autonomous Region': 'Özerk bölge', 'Autonomous Republic': 'Özerk cumhuriyet',
  Territory: 'Bölge', 'Federal District': 'Federal bölge', 'Capital District': 'Başkent bölgesi', Emirate: 'Emirlik',
  'London Borough': 'Londra ilçesi', 'Administrative County': 'İdari kontluk', 'Unitary District': 'Üniter bölge',
  'Urban county': 'Kent kontluğu', 'Special Municipality': 'Özel belediye', 'Capital City': 'Başkent',
  'Independent City': 'Bağımsız şehir', Division: 'Bölüm', Zone: 'Bölge', Area: 'Alan', Island: 'Ada',
  'Island council': 'Ada meclisi', Dependency: 'Bağımlı bölge', Voivodeship: 'Voyvodalık', Oblast: 'Oblast',
};

// ------------------------------------------------------------------ kimlik

const A3 = /^[A-Z]{3}$/;
export const PROVINCE_ID_RE = /^[A-Z]{3}-[A-Z0-9]{1,4}$/;

// Kararli il kimligi (en fazla 8 karakter, sunucunun ulke kodu kuraliyla ayni alfabe):
//   adm1_code 'TUR-4839' ve on ek ulkeyle ayni, 1-4 basamak -> aynen
//   5+ basamak ('CZE-10368')                                -> 'CZE-Z' + 36 tabaninda sayi ('CZE-Z800')
//   diger ('GAZ+00?', on eki ulkeden farkli)                  -> 'PSX-X' + ulke icindeki sira (36 tabani)
// Ondalik kimlik harf icermez, Z ve X onekleri birbiriyle ve onunla cakismaz.
export function assignIds(rows) {
  const out = new Map(); // index -> id
  const odd = new Map(); // adm0 -> [{ i, code }]
  rows.forEach((r, i) => {
    const adm0 = r.adm0;
    const m = /^([A-Z]{3})-(\d+)$/.exec(r.adm1 || '');
    if (m && m[1] === adm0) {
      out.set(i, m[2].length <= 4 ? `${adm0}-${m[2]}` : `${adm0}-Z${Number(m[2]).toString(36).toUpperCase()}`);
    } else {
      if (!odd.has(adm0)) odd.set(adm0, []);
      odd.get(adm0).push({ i, code: String(r.adm1 || '') });
    }
  });
  for (const [adm0, list] of odd) {
    list.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : a.i - b.i));
    list.forEach((e, k) => out.set(e.i, `${adm0}-X${k.toString(36).toUpperCase()}`));
  }
  const seen = new Set();
  for (const [i, id] of out) {
    if (!PROVINCE_ID_RE.test(id)) throw new Error(`gecersiz il kimligi / invalid province id: ${id} (${rows[i].adm1})`);
    if (seen.has(id)) throw new Error(`il kimligi tekrarlandi / duplicate province id: ${id}`);
    seen.add(id);
  }
  return out;
}

// ------------------------------------------------------------------ geometri yardimcilari

function polygonsOf(g) {
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates];
  if (g.type === 'MultiPolygon') return g.coordinates;
  return [];
}

const keyOf = (c) => `${c[0]},${c[1]}`;

// Kapali halkanin acik hali: kapanis noktasi ve ardisik tekrarlar atilir
function openRing(ring) {
  const out = [];
  for (const c of ring) {
    const p = out[out.length - 1];
    if (p && p[0] === c[0] && p[1] === c[1]) continue;
    out.push([c[0], c[1]]);
  }
  if (out.length > 1) {
    const a = out[0]; const b = out[out.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) out.pop();
  }
  return out;
}

export function ringArea(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return a / 2;
}

function segDistSq(p, a, b) {
  const dx = b[0] - a[0]; const dy = b[1] - a[1];
  let x = a[0]; let y = a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 > 0) {
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
    x += t * dx; y += t * dy;
  }
  const ex = p[0] - x; const ey = p[1] - y;
  return ex * ex + ey * ey;
}

// Douglas-Peucker (yinelemeli, uc noktalar korunur). Uclari ayni (kapali dongu) yayda uzaklik noktaya olculur.
export function simplifyLine(pts, tol) {
  const n = pts.length;
  if (n <= 2 || !(tol > 0)) return pts.slice();
  const keep = new Uint8Array(n);
  keep[0] = 1; keep[n - 1] = 1;
  const tol2 = tol * tol;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let best = -1; let bestD = tol2;
    for (let i = s + 1; i < e; i++) {
      const d = segDistSq(pts[i], pts[s], pts[e]);
      if (d > bestD) { bestD = d; best = i; }
    }
    if (best > 0) { keep[best] = 1; stack.push([s, best], [best, e]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

// ------------------------------------------------------------------ topoloji koruyan inceltme
//
// Her halka dugumlerde (kavsak: ayni nokta farkli komsu ciftleriyle gecer) yaylara bolunur. Ayni yay (ileri ya da
// geri) bir kez inceltilir ve her iki il ayni sonucu kullanir. Kavsaksiz halka (ada) en kucuk anahtarli noktadan
// baslatilir: ayni halkayi tasiyan iki il (or. delik + ada) yine ayni sonucu alir.
// tolOf(featureIndex) ilin toleransidir; yay onu kullanan illerin en kucuk toleransiyla inceltilir.

export function simplifyTopology(geoms, tolOf) {
  // 1) halkalar ve kavsaklar
  const rings = []; // { f, p, r, pts }
  geoms.forEach((g, f) => {
    polygonsOf(g).forEach((poly, p) => {
      poly.forEach((ring, r) => {
        const pts = openRing(ring);
        if (pts.length >= 3) rings.push({ f, p, r, pts });
      });
    });
  });
  const pair = new Map(); // nokta anahtari -> ilk komsu cifti
  const junction = new Set();
  for (const ring of rings) {
    const { pts } = ring;
    const n = pts.length;
    ring.keys = pts.map(keyOf);
    for (let i = 0; i < n; i++) {
      const k = ring.keys[i];
      const a = ring.keys[(i + n - 1) % n]; const b = ring.keys[(i + 1) % n];
      const pr = a < b ? `${a}|${b}` : `${b}|${a}`;
      const prev = pair.get(k);
      if (prev === undefined) pair.set(k, pr);
      else if (prev !== pr) junction.add(k);
    }
  }
  // 2) yaylar ve kullanan illerin en kucuk toleransi
  const arcs = new Map(); // kanonik anahtar -> { pts, tol, out }
  const pieces = []; // ring -> [{ arc, rev }]
  for (const ring of rings) {
    const { pts, keys } = ring;
    const n = pts.length;
    let start = -1;
    for (let i = 0; i < n; i++) if (junction.has(keys[i])) { start = i; break; }
    const list = [];
    if (start < 0) {
      // kavsaksiz halka: en kucuk anahtardan basla, yonu de kanonik sec (ileri/geri)
      let m = 0;
      for (let i = 1; i < n; i++) if (keys[i] < keys[m]) m = i;
      const fwd = []; const bwd = [];
      for (let i = 0; i <= n; i++) { fwd.push(pts[(m + i) % n]); bwd.push(pts[(m - i + n * 2) % n]); }
      const fk = keyOf(fwd[1]); const bk = keyOf(bwd[1]);
      const rev = bk < fk;
      const seq = rev ? bwd : fwd;
      const ck = `L|${seq.map(keyOf).join(';')}`;
      let arc = arcs.get(ck);
      if (!arc) { arc = { pts: seq, tol: Infinity, out: null, loop: true }; arcs.set(ck, arc); }
      arc.tol = Math.min(arc.tol, tolOf(ring.f));
      list.push({ arc, rev });
    } else {
      let cur = [pts[start]];
      for (let s = 1; s <= n; s++) {
        const i = (start + s) % n;
        cur.push(pts[i]);
        if (junction.has(keys[i])) {
          const fk = cur.map(keyOf);
          const fwdKey = fk.join(';');
          const bwdKey = fk.slice().reverse().join(';');
          const rev = bwdKey < fwdKey;
          const ck = rev ? bwdKey : fwdKey;
          let arc = arcs.get(ck);
          if (!arc) { arc = { pts: rev ? cur.slice().reverse() : cur, tol: Infinity, out: null }; arcs.set(ck, arc); }
          arc.tol = Math.min(arc.tol, tolOf(ring.f));
          list.push({ arc, rev });
          cur = [pts[i]];
        }
      }
    }
    pieces.push(list);
  }
  // 3) her yay bir kez inceltilir
  for (const arc of arcs.values()) {
    if (arc.loop) {
      // kapali dongu: en uzak noktadan ikiye bolunur (DP ucu tek noktaya cokmesin)
      const p = arc.pts; const n = p.length - 1;
      let far = 1; let fd = -1;
      for (let i = 1; i < n; i++) {
        const dx = p[i][0] - p[0][0]; const dy = p[i][1] - p[0][1];
        const d = dx * dx + dy * dy;
        if (d > fd) { fd = d; far = i; }
      }
      const a = simplifyLine(p.slice(0, far + 1), arc.tol);
      const b = simplifyLine(p.slice(far), arc.tol);
      arc.out = a.concat(b.slice(1));
    } else {
      arc.out = simplifyLine(arc.pts, arc.tol);
    }
  }
  // 4) halkalar yeniden kurulur
  const result = geoms.map(() => new Map()); // f -> Map(p -> Map(r -> ring))
  rings.forEach((ring, idx) => {
    const out = [];
    for (const { arc, rev } of pieces[idx]) {
      const seq = rev ? arc.out.slice().reverse() : arc.out;
      for (let i = out.length ? 1 : 0; i < seq.length; i++) out.push(seq[i]);
    }
    const byP = result[ring.f];
    if (!byP.has(ring.p)) byP.set(ring.p, new Map());
    byP.get(ring.p).set(ring.r, out);
  });
  return result;
}

// ------------------------------------------------------------------ yuvarlama ve gecerlik

export function roundRing(ring, precision) {
  const f = 10 ** precision;
  const out = [];
  for (const c of ring) {
    const x = Math.round(c[0] * f) / f; const y = Math.round(c[1] * f) / f;
    const p = out[out.length - 1];
    if (p && p[0] === x && p[1] === y) continue;
    out.push([x, y]);
  }
  while (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
  return out;
}

function closeRing(r) {
  return r.length ? [...r, [r[0][0], r[0][1]]] : r;
}

// Yeniden kurulmus halkalardan gecerli geometri: dis halkasi cokmus (3 noktadan az ya da alani sifir) poligon dusar,
// cokmus delik dusar. Hicbir poligon kalmazsa null.
export function assembleGeometry(byP, precision) {
  const polys = [];
  const ps = [...byP.keys()].sort((a, b) => a - b);
  for (const p of ps) {
    const rs = byP.get(p);
    const outer = rs.get(0);
    if (!outer) continue;
    const o = roundRing(outer, precision);
    if (o.length < 3 || ringArea(o) === 0) continue;
    const poly = [closeRing(o)];
    for (const r of [...rs.keys()].sort((a, b) => a - b)) {
      if (r === 0) continue;
      const h = roundRing(rs.get(r), precision);
      if (h.length >= 3 && ringArea(h) !== 0) poly.push(closeRing(h));
    }
    polys.push(poly);
  }
  if (!polys.length) return null;
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}

function geomAreaDeg(g) {
  let a = 0;
  for (const poly of polygonsOf(g)) {
    poly.forEach((r, i) => { const x = Math.abs(ringArea(r)); a += i ? -x : x; });
  }
  return Math.max(0, a);
}

export function countPositions(g) {
  let n = 0;
  for (const poly of polygonsOf(g)) for (const r of poly) n += r.length;
  return n;
}

// ------------------------------------------------------------------ ana donusum

function cleanText(v) {
  return typeof v === 'string' ? v.trim() : '';
}

// Ozellikler: kimlik, adlar ve tur (yalniz gereken alanlar)
export function provinceProperties(p) {
  const name = cleanText(p.name) || cleanText(p.name_en) || cleanText(p.name_tr);
  const nameEn = cleanText(p.name_en) || name;
  const nameTr = cleanText(p.name_tr) || nameEn;
  const typeEn = cleanText(p.type_en);
  const local = cleanText(p.type);
  const type = p.adm0_a3 === 'TUR' && local === 'Il' ? 'İl' : (TYPE_TR[typeEn] || typeEn);
  return { name, nameTr, nameEn, type, typeEn };
}

// geojson: ham FeatureCollection. Donus: { files: Map(adm0 -> FeatureCollection), stats }
export function buildAdmin1(geojson, { tolerance = DEFAULT_TOLERANCE, precision = DEFAULT_PRECISION } = {}) {
  if (!geojson || !Array.isArray(geojson.features)) throw new Error('FeatureCollection bekleniyordu / expected a FeatureCollection');
  const src = geojson.features.filter((f) => f && f.geometry && f.properties && A3.test(String(f.properties.adm0_a3 || '')));
  const rows = src.map((f) => ({ adm0: f.properties.adm0_a3, adm1: f.properties.adm1_code }));
  const ids = assignIds(rows);
  const geoms = src.map((f) => f.geometry);
  const tols = geoms.map((g) => Math.max(MIN_TOLERANCE, Math.min(tolerance, Math.sqrt(geomAreaDeg(g)) * SMALL_FACTOR)));
  const simp = simplifyTopology(geoms, (f) => tols[f]);
  const files = new Map();
  let fallback = 0; let inPts = 0; let outPts = 0;
  src.forEach((f, i) => {
    let geom = assembleGeometry(simp[i], precision);
    if (!geom) {
      // inceltmede tamamen coken (cok kucuk) il ham sekliyle (yuvarlanarak) kalir: haritada delik olmasin
      fallback++;
      const byP = new Map();
      polygonsOf(f.geometry).forEach((poly, p) => byP.set(p, new Map(poly.map((r, k) => [k, openRing(r)]))));
      geom = assembleGeometry(byP, Math.max(precision, 5));
    }
    if (!geom) return;
    inPts += countPositions(f.geometry); outPts += countPositions(geom);
    const adm0 = f.properties.adm0_a3;
    if (!files.has(adm0)) files.set(adm0, []);
    files.get(adm0).push({ type: 'Feature', id: ids.get(i), properties: provinceProperties(f.properties), geometry: geom });
  });
  const out = new Map();
  for (const adm0 of [...files.keys()].sort()) {
    const list = files.get(adm0).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    out.set(adm0, { type: 'FeatureCollection', adm0, source: SOURCE, features: list });
  }
  return { files: out, stats: { features: src.length, countries: out.size, fallback, inPts, outPts, tolerance, precision } };
}

export function indexOf(files, sizes, { tolerance, precision }) {
  const countries = {};
  for (const [adm0, fc] of files) countries[adm0] = { n: fc.features.length, bytes: sizes.get(adm0) || 0 };
  return { source: SOURCE, license: 'public domain', tolerance, precision, countries };
}

// ------------------------------------------------------------------ olcum (--measure)
//
// Ulke sinirina (countries-50m) gore il dis sinirinin kaymasi: ulke halkasindaki her noktanin en yakin il sinir
// parcasina uzakligi (km). Ham il verisiyle de olculur: fark inceltmenin kattigi kaymadir.

function segIndex(geomList, cell) {
  const grid = new Map();
  for (const g of geomList) {
    for (const poly of polygonsOf(g)) {
      for (const ring of poly) {
        for (let i = 1; i < ring.length; i++) {
          const a = ring[i - 1]; const b = ring[i];
          const x0 = Math.floor(Math.min(a[0], b[0]) / cell); const x1 = Math.floor(Math.max(a[0], b[0]) / cell);
          const y0 = Math.floor(Math.min(a[1], b[1]) / cell); const y1 = Math.floor(Math.max(a[1], b[1]) / cell);
          for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
            const k = `${x},${y}`;
            if (!grid.has(k)) grid.set(k, []);
            grid.get(k).push([a, b]);
          }
        }
      }
    }
  }
  return grid;
}

function nearestKm(grid, cell, p, maxCells = 6) {
  const cx = Math.floor(p[0] / cell); const cy = Math.floor(p[1] / cell);
  const kx = Math.cos((p[1] * Math.PI) / 180);
  let best = Infinity;
  for (let r = 0; r <= maxCells; r++) {
    for (let x = cx - r; x <= cx + r; x++) for (let y = cy - r; y <= cy + r; y++) {
      if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== r) continue;
      const segs = grid.get(`${x},${y}`);
      if (!segs) continue;
      for (const [a, b] of segs) {
        const A = [(a[0] - p[0]) * kx, a[1] - p[1]]; const B = [(b[0] - p[0]) * kx, b[1] - p[1]];
        const d = segDistSq([0, 0], A, B);
        if (d < best) best = d;
      }
    }
    if (best < Infinity && Math.sqrt(best) < r * cell) break;
  }
  return best === Infinity ? Infinity : Math.sqrt(best) * 111.32;
}

export function measureShift(countryGeom, provinceGeoms, cell = 0.25) {
  const grid = segIndex(provinceGeoms, cell);
  const d = [];
  for (const poly of polygonsOf(countryGeom)) {
    for (const ring of poly) for (const p of ring) d.push(nearestKm(grid, cell, p));
  }
  const fin = d.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  const q = (k) => (fin.length ? fin[Math.min(fin.length - 1, Math.floor(k * fin.length))] : NaN);
  return { n: d.length, far: d.length - fin.length, median: q(0.5), p95: q(0.95), max: fin.length ? fin[fin.length - 1] : NaN };
}

// ------------------------------------------------------------------ komut satiri

function argOf(argv, name, def) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def;
}

export function main(argv = process.argv.slice(2), { log = console.log } = {}) {
  const rawPath = argOf(argv, '--raw', DEFAULT_RAW);
  const outDir = argOf(argv, '--out', DEFAULT_OUT);
  const tolerance = Number(argOf(argv, '--tolerance', DEFAULT_TOLERANCE));
  const precision = Number(argOf(argv, '--precision', DEFAULT_PRECISION));
  const measure = argOf(argv, '--measure', '');
  if (!fs.existsSync(rawPath)) {
    const e = new Error(
      `Ham il verisi bulunamadı: ${rawPath}. Natural Earth "Admin 1 - States, Provinces" (10m) GeoJSON dosyasını raw/ klasörüne koyun ya da --raw ile yolunu verin.\n`
      + `Raw province data not found: ${rawPath}. Put the Natural Earth "Admin 1 - States, Provinces" (10m) GeoJSON file in raw/ or pass its path with --raw.`);
    e.code = 'ZM_NO_RAW';
    throw e;
  }
  if (!(tolerance >= 0) || !(precision >= 1 && precision <= 7)) throw new Error('Geçersiz --tolerance / --precision değeri. Invalid --tolerance / --precision value.');
  const countriesPath = argOf(argv, '--countries', path.join(outDir, '..', 'countries-50m.geojson'));
  const countriesOut = argOf(argv, '--countries-out', path.join(outDir, '..', 'countries-il.geojson'));
  if (!fs.existsSync(countriesPath)) {
    const e = new Error(`Ülke listesi dosyası bulunamadı: ${countriesPath} (--countries).
Country list file not found: ${countriesPath} (--countries).`);
    e.code = 'ZM_NO_COUNTRIES';
    throw e;
  }
  const geojson = JSON.parse(fs.readFileSync(rawPath, 'utf8'));
  const { files, stats } = buildAdmin1(geojson, { tolerance, precision });
  // SPEC-v29 2.1: ulke = illerinin birlesimi; hicbir dosya yazilmadan once kurulur (eksik ulke ya da yetim birimde durur)
  const countries50m = JSON.parse(fs.readFileSync(countriesPath, 'utf8'));
  const owners = baseOwners(files, countries50m.features.map((f) => f.id));
  const countriesIl = buildCountriesIl(files, countries50m, owners);
  fs.mkdirSync(outDir, { recursive: true });
  // eski ulke dosyalari temizlenir: ulke listesi degisirse artik dosya kalmasin
  for (const f of fs.readdirSync(outDir)) if (/^[A-Z]{3}\.json$/.test(f) && !files.has(f.slice(0, 3))) fs.unlinkSync(path.join(outDir, f));
  const sizes = new Map();
  for (const [adm0, fc] of files) {
    const text = JSON.stringify(fc);
    fs.writeFileSync(path.join(outDir, `${adm0}.json`), text);
    sizes.set(adm0, Buffer.byteLength(text));
  }
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(indexOf(files, sizes, { tolerance, precision })));
  fs.writeFileSync(path.join(outDir, 'owners.json'), JSON.stringify(owners));
  const ilText = countriesIlText(countriesIl);
  fs.writeFileSync(countriesOut, ilText);
  const total = [...sizes.values()].reduce((a, b) => a + b, 0);
  const biggest = [...sizes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  log(`il/province: ${stats.features}, ulke/countries: ${stats.countries}, nokta/points: ${stats.inPts} -> ${stats.outPts}, yedek/fallback: ${stats.fallback}`);
  log(`toplam/total: ${total} B; en buyuk/largest: ${biggest.map(([k, v]) => `${k} ${v}`).join(', ')}`);
  log(`countries-il: ${countriesIl.features.length} ulke/countries, ${Buffer.byteLength(ilText)} B, istisna il/exception provinces ${Object.keys(owners.provinces).length}`);
  if (measure) {
    const ctry = JSON.parse(fs.readFileSync('public/data/countries-50m.geojson', 'utf8'));
    const byCode = new Map(ctry.features.map((f) => [f.id, f.geometry]));
    const list = measure === 'all' ? countries50m.features.map((f) => f.id) : measure.split(',').map((x) => x.trim()).filter(Boolean);
    const byOwner = provincesByOwner(files, owners);
    const ilBy = new Map(countriesIl.features.map((f) => [f.id, f]));
    for (const code of list) {
      // SPEC-v29: il birlesimi (countries-il) ile ulke poligonu arasi bosluk ve tasma
      if (ilBy.has(code)) {
        const m = measureCountry(ilBy.get(code), byOwner.get(code) || []);
        log(`${code}: countries-il bosluk/gap ${m.gap.toFixed(4)} km2, tasma/overflow ${m.over.toFixed(4)} km2, il kenari disinda kose/stray vertices ${m.stray}, nokta/points ${m.points}, dis halka/outer ${m.outer}`);
      }
      const cg = byCode.get(code);
      const fc = files.get(code);
      if (!cg || !fc) { log(`${code}: veri yok / no data`); continue; }
      const rawG = geojson.features.filter((f) => f.properties && f.properties.adm0_a3 === code).map((f) => f.geometry);
      const a = measureShift(cg, rawG);
      const b = measureShift(cg, fc.features.map((f) => f.geometry));
      const r = (x) => (Number.isFinite(x) ? x.toFixed(2) : '-');
      log(`${code}: ham/raw median ${r(a.median)} p95 ${r(a.p95)} max ${r(a.max)} km | inceltilmis/simplified median ${r(b.median)} p95 ${r(b.p95)} max ${r(b.max)} km | ${sizes.get(code)} B`);
    }
  }
  return { files, stats, sizes, total };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(e && e.message ? e.message : e);
    process.exit(1);
  }
}
