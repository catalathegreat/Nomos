// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Ozel harita seti ithal aaci (SPEC-v29 1).
// Tek komutla bir sahibin GeoJSON dosyasini public/data/maps/<set-id>/ klasorune cevirir:
//   manifest.json, countries.geojson, admin1/XXX.json, admin1/index.json (istege bagli places.json).
//   node tools/import-mapset.mjs --geojson kart.geojson --province-prop adi --owner-prop sahip
//                             --owners owners.json --set carthagerome
// Sahibi (ulke/devlet) kodlari X ile baslayan uc harflidir (XRO, XCA) ve modern ISO kodlariyla cakismaz.
// Il kimlikleri <sahip>-1, <sahip>-2 ... bicimindedir (shared/admin1.js PROVINCE_CODE_RE) ve girdinin ayni
// sirasinda numaralandirildigi icin tekrar calistirildiginda ayni kalir.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';
import { PROVINCE_CODE_RE } from '../../shared/admin1.js';
import { dissolve } from './countries_il.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_MAPS_DIR = 'public/data/maps';
const LAND_MASKS = Object.freeze(['modern', 'countries']);
const PROVINCE_TYPE = { name: 'Province', nameEn: 'Province' };
const MIN_GAP_DEG = 0.0005; // ~55 m: bu altindaki komsu il bosluklari raporla
const OVERLAP_MIN_KM2 = 0.0001;

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const clean = (v) => (typeof v === 'string' ? v.trim() : '');
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const polysOf = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

function fail(code, tr, en) {
  const e = new Error(`${tr}\n${en}`);
  e.code = code;
  return e;
}

function argOf(argv, name, def) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def;
}

// owner-prop degerini 3 harflik ASCII owner koduna cevirir (WES1 -> WES, ÚST -> UST)
function sanitizeCode(v) {
  if (!v || typeof v !== 'string') return '';
  return (v.toUpperCase().replace(/[^A-Z]/g, '') + 'XXX').slice(0, 3);
}

// ------------------------------------------------------------------ yukleme ve dogrulama

function loadJson(file, what) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    throw fail('ZM_IMP_JSON', `${what} dosyasi okunamadi / could not read ${what}: ${file}`, `Could not read ${what}: ${file}: ${e.message}`);
  }
}

function validGeom(g) {
  if (!g || !g.type || !Array.isArray(g.coordinates)) return false;
  if (g.type === 'Polygon') return g.coordinates.every((r) => Array.isArray(r) && r.length >= 4);
  if (g.type === 'MultiPolygon') return g.coordinates.every((poly) => Array.isArray(poly) && poly.every((r) => Array.isArray(r) && r.length >= 4));
  return false;
}

// owners tablosu: { <anahtar-ya-da-ad>: { code, name, nameTr, mapcolor } }
// Donus: Map(girdi-degeri -> { code, name, nameTr, mapcolor })
function buildOwnerLookup(owners) {
  const byKey = new Map();   // owners tablosundaki anahtar (code)
  const byName = new Map();  // entries[name] ya da entries[nameTr]
  for (const [key, v] of Object.entries(owners)) {
    if (!isObj(v) || !v.code || !/^[A-Z]{3}$/.test(String(v.code))) {
      throw fail('ZM_IMP_OWNER', `Owners tablosunda gecersiz girdi: ${key} -> ${JSON.stringify(v)}`,
        `Invalid owner entry in owners table: ${key} -> ${JSON.stringify(v)}`);
    }
    const entry = { code: String(v.code), name: clean(v.name) || key, nameTr: clean(v.nameTr) || clean(v.name) || key, mapcolor: Number(v.mapcolor) || 1, continent: clean(v.continent) };
    byKey.set(key, entry);
    byKey.set(entry.code, entry);
    const nm = clean(v.name);
    if (nm) byName.set(nm.toUpperCase(), entry);
    const nmTr = clean(v.nameTr);
    if (nmTr) byName.set(nmTr.toUpperCase(), entry);
  }
  return { byKey, byName };
}

function resolveOwner(raw, lookup) {
  const v = clean(raw);
  if (!v) return null;
  if (lookup.byKey.has(v)) return lookup.byKey.get(v);
  return lookup.byName.get(v.toUpperCase()) || null;
}

// ------------------------------------------------------------------ ana isleme

export function importMapset(argv = process.argv.slice(2), { log = console.log, root = ROOT } = {}) {
  const geojsonPath = argOf(argv, '--geojson', '');
  const provinceProp = argOf(argv, '--province-prop', '');
  const ownerProp = argOf(argv, '--owner-prop', '');
  const ownersPath = argOf(argv, '--owners', '');
  const setId = argOf(argv, '--set', '');
  const outDir = argOf(argv, '--out', path.join(root, DEFAULT_MAPS_DIR, setId));
  const manifestPath = argOf(argv, '--manifest', '');
  const placesPath = argOf(argv, '--places', '');
  const autoOwners = argv.includes('--auto-owners');

  if (!geojsonPath) throw fail('ZM_IMP_ARG', '--geojson gerekli / --geojson is required');
  if (!provinceProp) throw fail('ZM_IMP_ARG', '--province-prop gerekli / --province-prop is required');
  if (!ownerProp) throw fail('ZM_IMP_ARG', '--owner-prop gerekli / --owner-prop is required');
  if (!autoOwners && !ownersPath) throw fail('ZM_IMP_ARG', '--owners gerekli (ya da --auto-owners kullanin) / --owners is required (or use --auto-owners)');
  if (!setId) throw fail('ZM_IMP_ARG', '--set gerekli / --set is required');
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(setId)) throw fail('ZM_IMP_SET', `Gecersiz set kimligi: ${setId}`,
    `Invalid set id: ${setId} (lowercase letters, digits, hyphens)`);

  const gj = loadJson(geojsonPath, 'GeoJSON');
  if (!gj || gj.type !== 'FeatureCollection' || !Array.isArray(gj.features)) {
    throw fail('ZM_IMP_GEOJSON', 'GeoJSON bir FeatureCollection olmali / GeoJSON must be a FeatureCollection');
  }
  let ownersRaw;
  if (autoOwners) {
    // Her benzersiz owner-prop degerini kendi sahibi yap (ayrica ayrica iller icin).
    // Kodun ilk 3 harfi buyuk harfe cevrilerek, non-ASCII karakterler cikarilarak owner kodu olur.
    const unique = new Set();
    for (const f of gj.features) {
      const p = f && isObj(f) ? f.properties : {};
      const v = clean(p[ownerProp]);
      if (v) unique.add(v.slice(0, 3).toUpperCase());
    }
    const seen = new Set();
    ownersRaw = {};
    const nonX = [];
    const collisions = new Map(); // sanitized -> [original, ...]
    for (const v of [...unique].sort()) {
      const s = sanitizeCode(v);
      if (!collisions.has(s)) collisions.set(s, []);
      collisions.get(s).push(v);
      if (!seen.has(s)) {
        seen.add(s);
        ownersRaw[s] = { code: s, name: v, nameTr: v, mapcolor: 1 };
        if (!/^X/.test(s)) nonX.push(s);
      }
    }
    const collisionCount = [...collisions.values()].filter((arr) => arr.length > 1).length;
    if (collisionCount) {
      console.warn(`UYARI: ${collisionCount} farkli prefix tek sancilasma koda dustu / ${collisionCount} distinct prefixes collided into the same sanitized code`);
    }
    if (nonX.length) {
      console.warn(`UYARI: ${nonX.length} owner kodu X ile baslamiyor (modern ISO kodlariyla carpisabilir): ${nonX.slice(0, 10).join(', ')}${nonX.length > 10 ? ' ...' : ''}`);
      console.warn(`WARNING: ${nonX.length} owner codes do not start with X (may collide with modern ISO codes): ${nonX.slice(0, 10).join(', ')}${nonX.length > 10 ? ' ...' : ''}`);
    }
  } else {
    ownersRaw = loadJson(ownersPath, 'owners');
  }
  if (!isObj(ownersRaw)) throw fail('ZM_IMP_OWNERS', 'Owners dosyasi bir nesne olmali / owners file must be an object');
  const lookup = buildOwnerLookup(ownersRaw);

  const outAdmin1 = path.join(outDir, 'admin1');
  fs.mkdirSync(outAdmin1, { recursive: true });

  // Eski set dosyalarini temizle (tekrar calistirildiginda eski caliskanlari kaldir)
  for (const f of fs.readdirSync(outAdmin1).filter((x) => /^[A-Z]{3}\.json$/.test(x))) fs.unlinkSync(path.join(outAdmin1, f));

  const provinceIdSeq = new Map(); // owner code -> sonraki sira no
  const admin1Files = new Map();   // owner code -> FeatureCollection
  const allProvinceFeatures = [];  // { owner, feature, index }
  const seenIds = new Set();
  const errors = [];
  let featureNo = 0;

  for (const f of gj.features) {
    featureNo++;
    if (!f || !isObj(f)) { errors.push(`Ozellik #${featureNo}: nesne degil / feature #${featureNo}: not an object`); continue; }
    if (!validGeom(f.geometry)) { errors.push(`Ozellik #${featureNo}: gecersiz veya bos geometri / feature #${featureNo}: invalid or empty geometry`); continue; }

    const p = f.properties && isObj(f.properties) ? f.properties : {};
    const name = clean(p[provinceProp]);
    if (!name) { errors.push(`Ozellik #${featureNo}: '${provinceProp}' adi bos / feature #${featureNo}: '${provinceProp}' name is empty`); continue; }

    const ownerRaw = p[ownerProp];
    // Auto-owners modunde owner-prop degeri ayni sanitize kuralina tabi tutulur (WES1 -> WES, ÚST -> UST)
    const ownerKey = autoOwners ? sanitizeCode(ownerRaw) : ownerRaw;
    const owner = resolveOwner(ownerKey, lookup);
    if (!owner) {
      const rawText = ownerRaw === undefined ? '<alan yok / field missing>' : String(ownerRaw);
      const propsHint = p && isObj(p) ? Object.keys(p).slice(0, 8).join(', ') : '';
      errors.push(`Ozellik #${featureNo} ('${name}'): '${ownerProp}' degeri '${rawText}' owners tablosunda yok / feature #${featureNo} ('${name}'): '${ownerProp}' value '${rawText}' not in owners table${propsHint ? ` (ozellikler/props: ${propsHint})` : ''}`); continue;
    }

    const seq = (provinceIdSeq.get(owner.code) || 0) + 1;
    provinceIdSeq.set(owner.code, seq);
    const id = `${owner.code}-${seq}`;
    if (!PROVINCE_CODE_RE.test(id)) { errors.push(`Ozellik #${featureNo}: uretilen il kimligi gecersiz: ${id} / feature #${featureNo}: generated province id invalid: ${id}`); continue; }
    if (seenIds.has(id)) { errors.push(`Ozellik #${featureNo}: tekrarlanan il kimligi: ${id} / feature #${featureNo}: duplicate province id: ${id}`); continue; }
    seenIds.add(id);

    const props = {
      name,
      nameTr: clean(p.nameTr) || name,
      nameEn: clean(p.nameEn) || name,
      type: clean(p.type) || PROVINCE_TYPE.name,
      typeEn: clean(p.typeEn) || PROVINCE_TYPE.nameEn,
    };
    const pf = { type: 'Feature', id, properties: { ...props, adm0: owner.code }, geometry: f.geometry };
    allProvinceFeatures.push({ owner: owner.code, feature: pf, name });

    let fc = admin1Files.get(owner.code);
    if (!fc) { fc = { type: 'FeatureCollection', adm0: owner.code, features: [] }; admin1Files.set(owner.code, fc); }
    fc.features.push(pf);
  }

  if (errors.length) {
    const msg = errors.join('\n');
    throw fail('ZM_IMP_FEATURE', `Ithal durduruldu, ${errors.length} sorun:\n${msg}`, `Import stopped, ${errors.length} problems:\n${msg}`);
  }

  // Her sahibe ait admin1 dosyasini yaz (sirala: il kimligine gore)
  const sizes = new Map();
  for (const [code, fc] of [...admin1Files.entries()].sort()) {
    fc.features.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const text = JSON.stringify(fc);
    fs.writeFileSync(path.join(outAdmin1, `${code}.json`), text);
    sizes.set(code, Buffer.byteLength(text));
  }
  const index = {
    source: `Imported map set: ${setId}`,
    license: 'owner-supplied',
    tolerance: 0,
    precision: 6,
    countries: Object.fromEntries([...sizes.entries()].map(([k, v]) => [k, { n: admin1Files.get(k).features.length, bytes: v }])),
  };
  fs.writeFileSync(path.join(outAdmin1, 'index.json'), JSON.stringify(index));

  // countries.geojson: her sahibin illerinin birlesimi (dissolve)
  const byOwner = new Map();
  for (const { owner, feature } of allProvinceFeatures) {
    if (!byOwner.has(owner)) byOwner.set(owner, []);
    byOwner.get(owner).push(feature);
  }
  const countries = [];
  for (const [code, features] of [...byOwner.entries()].sort()) {
    const owner = lookup.byKey.get(code) || lookup.byName.get(code.toUpperCase()) || { code, name: code, nameTr: code, mapcolor: 1 };
    const geometry = dissolve(features);
    if (!geometry) throw fail('ZM_IMP_DISSOLVE', `Sahip ${code} icin ulke birlesimi olusturulamadi / Could not dissolve country for owner ${code}`);
    countries.push({
      type: 'Feature',
      id: code,
      properties: {
        code, iso: code,
        name: owner.name, nameTr: owner.nameTr, nameLong: clean(owner.nameLong) || owner.name,
        continent: clean(owner.continent) || 'Asia',
        mapcolor: Number(owner.mapcolor) || 1,
      },
      geometry,
    });
  }
  const countriesFc = { type: 'FeatureCollection', source: `Imported: ${setId}`, features: countries };
  fs.writeFileSync(path.join(outDir, 'countries.geojson'), JSON.stringify(countriesFc));

  // places.json (istege bagli)
  if (placesPath) {
    const places = loadJson(placesPath, 'places');
    if (!places || !Array.isArray(places.features)) throw fail('ZM_IMP_PLACES', 'places.json bir FeatureCollection olmali / places.json must be a FeatureCollection');
    fs.writeFileSync(path.join(outDir, 'places.json'), JSON.stringify(places));
  }

  // manifest.json
  const allCoords = [];
  for (const f of allProvinceFeatures) for (const poly of polysOf(f.feature.geometry)) for (const ring of poly) for (const c of ring) allCoords.push(c);
  let center = [33.5, 35.7]; let zoom = 6;
  if (allCoords.length) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of allCoords) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    center = [(y0 + y1) / 2, (x0 + x1) / 2];
    const span = Math.max(x1 - x0, y1 - y0);
    zoom = span > 40 ? 3 : span > 20 ? 4 : span > 10 ? 5 : span > 5 ? 6 : span > 2 ? 7 : 8;
  }
  let manifest = { id: setId, name: setId, nameEn: setId, center, zoom, source: 'import-mapset.mjs', landMask: 'modern' };
  if (manifestPath) {
    const m = loadJson(manifestPath, 'manifest');
    manifest = { ...manifest, ...m, id: setId, center: m.center || center, zoom: m.zoom !== undefined ? m.zoom : zoom, landMask: m.landMask || 'modern' };
    if (!LAND_MASKS.includes(manifest.landMask)) throw fail('ZM_IMP_MANIFEST', `landMask 'modern' ya da 'countries' olmali / landMask must be 'modern' or 'countries'`);
  }
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest));

  // Komsuluk denetimi: farkli sahibe ait iller arasi ortusme ve dar bosluk
  const flat = allProvinceFeatures.map((x) => x.feature);
  const boxes = flat.map((f) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const poly of polysOf(f.geometry)) for (const ring of poly) for (const [x, y] of ring) {
      if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
    }
    return [x0, y0, x1, y1];
  });
  const overlaps = []; const narrowGaps = [];
  for (let i = 0; i < flat.length; i++) {
    for (let j = i + 1; j < flat.length; j++) {
      if (flat[i].properties.adm0 === flat[j].properties.adm0) continue;
      const b1 = boxes[i]; const b2 = boxes[j];
      if (b1[0] > b2[2] || b1[2] < b2[0] || b1[1] > b2[3] || b1[3] < b2[1]) continue;
      const inter = turf.intersect(turf.featureCollection([{ type: 'Feature', properties: {}, geometry: flat[i].geometry }, { type: 'Feature', properties: {}, geometry: flat[j].geometry }]));
      if (inter && inter.geometry) {
        const km2 = turf.area(inter) / 1e6;
        if (km2 > OVERLAP_MIN_KM2) overlaps.push({ a: flat[i].id, b: flat[j].id, km2: Number(km2.toFixed(4)) });
      }
      // Yaklasik mesafe: kutular arasi mesafe (derece)
      const dx = Math.max(0, b1[0] - b2[2], b2[0] - b1[2]);
      const dy = Math.max(0, b1[1] - b2[3], b2[1] - b1[3]);
      const dist = Math.hypot(dx, dy);
      if (dist > 0 && dist < MIN_GAP_DEG) narrowGaps.push({ a: flat[i].id, b: flat[j].id, deg: Number(dist.toFixed(6)) });
    }
  }
  overlaps.sort((x, y) => y.km2 - x.km2 || (x.a < y.a ? -1 : 1));
  narrowGaps.sort((x, y) => x.deg - y.deg || (x.a < y.a ? -1 : 1));

  const total = [...sizes.values()].reduce((a, b) => a + b, 0);
  log(`set/set: ${setId} -> ${outDir}`);
  log(`il/province: ${flat.length}, ulke/countries: ${countries.length}, admin1 dosya/admin1 files: ${admin1Files.size}, toplam/total: ${total} B`);
  if (overlaps.length) {
    log(`ortusme/overlap ${overlaps.length} cift:`);
    for (const o of overlaps.slice(0, 20)) log(`  ${o.a}-${o.b} ${o.km2} km2`);
  }
  if (narrowGaps.length) {
    log(`dar bosluk/narrow gap ${narrowGaps.length} cift (<${MIN_GAP_DEG} deg):`);
    for (const g of narrowGaps.slice(0, 20)) log(`  ${g.a}-${g.b} ${g.deg} deg`);
  }
  if (!overlaps.length && !narrowGaps.length) log('komsuluk denetimi temiz / neighbour check clean: ortusme veya dar bosluk yok');
  return { outDir, setId, countries: countries.length, provinces: flat.length, overlaps, narrowGaps };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { importMapset(); } catch (e) { console.error(e && e.message ? e.message : e); process.exit(1); }
}
