// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Tek bir GeoJSON dosyasini
// public/data/admin1/ klasorune boler: ulke bazinda il dosyalari ve index.json.
//
//   node tools/split-admin1.mjs --geojson public/data/countries-carthagerome.json --out public/data/admin1
//
// Cikti: public/data/admin1/<ULKE>.json (her ulkenin illeri), public/data/admin1/index.json
// Il kimlikleri <ULKE>-<SIRA> (shared/admin1.js PROVINCE_CODE_RE ile uyumlu).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = path.join(ROOT, 'public', 'data', 'admin1');

function argOf(argv, name, def) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def;
}

function loadJson(file, what) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    const err = new Error(`${what} dosyasi okunamadi / could not read ${what}: ${file}: ${e.message}`);
    err.code = 'ZM_SPLIT_JSON';
    throw err;
  }
}

const clean = (v) => (typeof v === 'string' ? v.trim() : '');
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const polysOf = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

function validGeom(g) {
  if (!g || !g.type || !Array.isArray(g.coordinates)) return false;
  if (g.type === 'Polygon') return g.coordinates.every((r) => Array.isArray(r) && r.length >= 4);
  if (g.type === 'MultiPolygon') return g.coordinates.every((poly) => Array.isArray(poly) && poly.every((r) => Array.isArray(r) && r.length >= 4));
  return false;
}

// Ulke kodu: features[].id (TUR-2229 -> TUR) ya da properties.code (SRI -> SRI)
// Ilk 3 ASCII buyuk harf alinir, digerleri kirpilir (WES1 -> WES, ÚST -> UST, PÄR -> PAR)
function countryCodeOf(f) {
  const p = f.properties && isObj(f.properties) ? f.properties : {};
  const idCode = typeof f.id === 'string' && f.id ? f.id : '';
  const pCode = clean(p.code);
  const raw = (idCode && idCode.length >= 3) ? idCode : pCode;
  if (!raw) return '';
  const ascii = raw.toUpperCase().replace(/[^A-Z]/g, '');
  return (ascii + 'XXX').slice(0, 3);
}

export function splitAdmin1(argv = process.argv.slice(2), { log = console.log, root = ROOT } = {}) {
  const geojsonPath = argOf(argv, '--geojson', '');
  const outDir = argOf(argv, '--out', DEFAULT_OUT);

  if (!geojsonPath) throw new Error('--geojson gerekli / --geojson is required');

  const gj = loadJson(geojsonPath, 'GeoJSON');
  if (!gj || gj.type !== 'FeatureCollection' || !Array.isArray(gj.features)) {
    throw new Error('GeoJSON bir FeatureCollection olmali / GeoJSON must be a FeatureCollection');
  }

  const byCountry = new Map(); // countryCode -> Feature[]
  const errors = [];
  let featureNo = 0;

  for (const f of gj.features) {
    featureNo++;
    if (!f || !isObj(f)) { errors.push(`Ozellik #${featureNo}: nesne degil`); continue; }
    if (!validGeom(f.geometry)) { errors.push(`Ozellik #${featureNo}: gecersiz geometri`); continue; }

    const p = f.properties && isObj(f.properties) ? f.properties : {};
    const name = clean(p.name);
    if (!name) { errors.push(`Ozellik #${featureNo}: adi bos`); continue; }

    const cc = countryCodeOf(f);
    if (!cc) { errors.push(`Ozellik #${featureNo} ('${name}'): ulke kodu bulunamadi`); continue; }

    const list = byCountry.get(cc) || [];
    list.push(f);
    byCountry.set(cc, list);
  }

  if (errors.length) {
    throw new Error(`Ithal durduruldu, ${errors.length} sorun:\n${errors.join('\n')}`);
  }

  fs.mkdirSync(outDir, { recursive: true });

  // Eski dosyalari temizle
  for (const f of fs.readdirSync(outDir).filter((x) => /^[A-Z]{3}\.json$/.test(x))) fs.unlinkSync(path.join(outDir, f));

  const sizes = new Map();
  let provincesTotal = 0;

  for (const [cc, features] of [...byCountry.entries()].sort()) {
    // Eski dosyada varsa temizle
    const outFeatures = [];
    const seqByCode = new Map();
    for (const f of features) {
      const p = f.properties || {};
      const n = (seqByCode.get(cc) || 0) + 1;
      seqByCode.set(cc, n);
      const pid = `${cc}-${n.toString().padStart(4, '0')}`;
      const cleanStr = (v) => (typeof v === 'string' ? v.trim() : '');
      outFeatures.push({
        type: 'Feature',
        id: pid,
        properties: {
          adm0: cc,
          name: cleanStr(p.name) || pid,
          nameTr: cleanStr(p.nameTr) || cleanStr(p.name) || pid,
          nameEn: cleanStr(p.nameEn) || cleanStr(p.name) || pid,
          type: cleanStr(p.type) || 'Territory',
          typeEn: cleanStr(p.typeEn) || 'Territory',
        },
        geometry: f.geometry,
      });
    }
    const outFc = { type: 'FeatureCollection', adm0: cc, features: outFeatures };
    const text = JSON.stringify(outFc);
    fs.writeFileSync(path.join(outDir, `${cc}.json`), text);
    sizes.set(cc, Buffer.byteLength(text));
    provincesTotal += outFeatures.length;
  }

  const index = {
    source: `Imported map set: ${path.basename(geojsonPath)}`,
    license: 'owner-supplied',
    tolerance: 0,
    precision: 6,
    countries: Object.fromEntries([...sizes.entries()].map(([k, v]) => [k, { n: byCountry.get(k).length, bytes: v }])),
  };
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index));

  log(`set: ${byCountry.size} ulke/country, ${provincesTotal} il/province -> ${outDir}`);
  return { outDir, countries: byCountry.size, provinces: provincesTotal, sizes };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { splitAdmin1(); } catch (e) { console.error(e && e.message ? e.message : e); process.exit(1); }
}
