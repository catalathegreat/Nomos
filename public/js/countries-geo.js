// Zorby Map: kurgusal Model BM kriz haritasi. Ulke katmaninin saf geometri islemleri (bol, birlestir, denetim) ve
// geometri iscisi (v19: public/js/countries.js'ten tasindi). Zararsiz arayuz kodu.
import { yieldToBrowser } from './render.js';
import { asset } from './asset.js';
import { t, getLang } from '/shared/i18n.js';

const MAX_POSITIONS = 200000;

const bboxCache = new WeakMap();
export function bboxOf(geom) {
  let b = bboxCache.get(geom);
  if (!b) { b = turf.bbox(geom); bboxCache.set(geom, b); }
  return b;
}

// ---- GEO-PURE START (saf geometri islemleri; turf global)

// Kendi (cevrilmis) geometri hatamiz; turf'un Ingilizce hatasindan ayirt edilir
export function geoFail(message) {
  const e = new Error(message);
  e.zmLocalized = true;
  return e;
}

// Kullaniciya gosterilecek hata metni: turf/Geoman'in kendi hatasi iki dilli genel metne doner
export function geoErrorText(e) {
  if (e && e.zmLocalized) return e.message;
  if (e) console.error('[countries] geometri islemi', e);
  return t('Geometri işlemi yapılamadı: sınır geçersiz ya da kendini kesiyor olabilir.', 'The geometry operation failed: the border may be invalid or self-intersecting.');
}

export function polygonsOf(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  if (geom.type === 'GeometryCollection') return geom.geometries.flatMap(polygonsOf);
  if (geom.type === 'Feature') return polygonsOf(geom.geometry);
  return [];
}

function cleanPoly(rings) {
  if (!Array.isArray(rings) || !rings.length || !Array.isArray(rings[0]) || rings[0].length < 4) return null;
  const out = rings.filter((r) => Array.isArray(r) && r.length >= 4);
  try {
    if (turf.area(turf.polygon([out[0]])) < 1) return null; // 1 m2 altindaki kirintilar
  } catch {
    return null;
  }
  return out;
}

export function fromPolygons(list) {
  const cleaned = list.map(cleanPoly).filter(Boolean);
  if (!cleaned.length) return null;
  return cleaned.length === 1 ? { type: 'Polygon', coordinates: cleaned[0] } : { type: 'MultiPolygon', coordinates: cleaned };
}

export function countPositions(c) {
  if (!Array.isArray(c)) return 0;
  if (typeof c[0] === 'number') return 1;
  let n = 0;
  for (const x of c) n += countPositions(x);
  return n;
}

function bboxCenterLng(geom) {
  const b = turf.bbox(geom);
  return (b[0] + b[2]) / 2;
}

export function shiftLng(c, d) {
  if (typeof c[0] === 'number') return [c[0] + d, c[1]];
  return c.map((x) => shiftLng(x, d));
}

// Antimeridyen: geometriyi referans boylama en yakin 360 derece kopyasina tasir
export function alignLngs(geom, refLng) {
  const k = Math.round((refLng - bboxCenterLng(geom)) / 360);
  if (!k) return geom;
  return { type: geom.type, coordinates: shiftLng(geom.coordinates, k * 360) };
}

// Noktanin cizginin hangi yaninda oldugu (en yakin parca, duzlemsel, enlem olcekli)
function sideOf(pt, coords) {
  const k = Math.cos((pt[1] * Math.PI) / 180) || 1e-6;
  const px = pt[0] * k;
  const py = pt[1];
  let best = Infinity;
  let sign = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const ax = coords[i][0] * k; const ay = coords[i][1];
    const bx = coords[i + 1][0] * k; const by = coords[i + 1][1];
    const dx = bx - ax; const dy = by - ay;
    const l2 = dx * dx + dy * dy || 1e-12;
    const u = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
    const qx = ax + u * dx; const qy = ay + u * dy;
    const d2 = (px - qx) ** 2 + (py - qy) ** 2;
    if (d2 < best) {
      best = d2;
      sign = dx * (py - ay) - dy * (px - ax);
    }
  }
  return sign;
}

// label: t() ile cozulmus ad
export function checkSize(geom, label) {
  if (!geom) throw geoFail(t('{label}: geçerli bir alan kalmadı', '{label}: no valid area left', { label }));
  if (countPositions(geom.coordinates) > MAX_POSITIONS) {
    throw geoFail(t('{label}: geometri çok büyük (en fazla {max} nokta)', '{label}: geometry is too large (at most {max} points)', { label, max: MAX_POSITIONS }));
  }
  return geom;
}

// SPEC-v46 K7: yeni sinir sunucunun sakladigi 6 haneye burada yuvarlanir ve kirintisi kalmaz; yoksa sonraki il aktarma o kirintiyi ayiklayip
// "yeni parca" sayar ve butun ulkeyi reddederdi. Yalniz degisen parcalar (bases'te olmayan kosesi olan) kendisiyle birlestirilir ve 0,05 km2 altindaki
// parca ile deliklerden arinir; dokunulmayan adalar ve kucuk adaciklar aynen kalir. Hesap yapilamazsa sinir oldugu gibi doner
export function settleBorder(geom, ...bases) {
  const CRUMB = 5e4;
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  const key = (c) => `${r6(c[0])},${r6(c[1])}`;
  const known = new Set(bases.flatMap(polygonsOf).flatMap((p) => p.flatMap((r) => r.map(key))));
  const tidy = (ring) => ring.map((c) => [r6(c[0]), r6(c[1])]).filter((c, i, a) => !i || c[0] !== a[i - 1][0] || c[1] !== a[i - 1][1]);
  const fresh = (ring) => ring.some((c) => !known.has(key(c)));
  const tiny = (ring) => turf.area(turf.polygon([ring])) < CRUMB && fresh(ring);
  const parts = polygonsOf(geom).map((p) => p.map(tidy).filter((r) => r.length >= 4)).filter((p) => p.length);
  const same = parts.filter((p) => !p.some(fresh));
  const cut = parts.filter((p) => p.some(fresh));
  if (!cut.length) return geom;
  try {
    const u = turf.union(turf.featureCollection([cut[0], ...cut].map((p) => turf.polygon(p)))); // turf en az iki geometri ister
    const clean = polygonsOf(u.geometry).filter((p) => !tiny(p[0])).map((p) => p.filter((r, i) => !i || !tiny(r)).map(tidy));
    return fromPolygons([...clean, ...same]) || geom;
  } catch {
    return geom;
  }
}

// Poligonu cizgiyle ikiye boler. { keep, leave }: keep buyuk taraf (+ dokunulmayan adalar), leave ayrilan taraf.
export function splitGeometry(polyGeom, lineGeom) {
  if (!polyGeom || (polyGeom.type !== 'Polygon' && polyGeom.type !== 'MultiPolygon')) throw geoFail(t('Bölünecek alan poligon değil', 'The area to split is not a polygon'));
  if (!lineGeom || lineGeom.type !== 'LineString' || lineGeom.coordinates.length < 2) throw geoFail(t('Bölme çizgisi en az iki noktalı olmalı', 'The split line needs at least two points'));
  const line = alignLngs(lineGeom, bboxCenterLng(polyGeom));
  const polyF = turf.feature(polyGeom);
  const lineF = turf.feature(line);
  const before = polygonsOf(polyGeom).length;
  const cut = turf.buffer(lineF, 0.01, { units: 'kilometers' });
  const diff = turf.difference(turf.featureCollection([polyF, cut]));
  if (!diff) throw geoFail(t('Çizgi bölgenin tamamını kaplıyor', 'The line covers the whole area'));
  const pieces = polygonsOf(diff.geometry);
  if (pieces.length <= before) throw geoFail(t('Çizgi bölgeyi baştan sona kesmeli: iki ucu da sınırın dışında olmalı.', 'The line must cut the area from end to end: both ends must lie outside the border.'));
  const near = turf.buffer(lineF, 0.03, { units: 'kilometers' });
  const left = [];
  const right = [];
  for (const p of pieces) {
    const pf = turf.polygon(p);
    if (!turf.booleanIntersects(pf, near)) continue; // kesilmeyen adalar ulkede kalir
    const pt = turf.pointOnFeature(pf).geometry.coordinates;
    (sideOf(pt, line.coordinates) > 0 ? left : right).push(p);
  }
  if (!left.length || !right.length) throw geoFail(t('Bölme sonucunda iki ayrı parça çıkmadı; çizgiyi sınırın dışından dışına çizin.', 'The split did not produce two separate parts; draw the line from outside the border to outside.'));
  const areaOf = (list) => list.reduce((a, p) => a + turf.area(turf.polygon(p)), 0);
  const leavePieces = areaOf(left) >= areaOf(right) ? right : left;
  const leaveRaw = fromPolygons(leavePieces);
  let keep = null;
  let leave = null;
  try {
    // bosluksuz ortak sinir: ayrilan taraf kesim seridini de alir, kalan taraf onun tumleyeni
    const grown = turf.buffer(turf.feature(leaveRaw), 0.025, { units: 'kilometers' });
    const inter = turf.intersect(turf.featureCollection([polyF, grown]));
    leave = inter ? fromPolygons(polygonsOf(inter.geometry)) : null;
    const rest = leave ? turf.difference(turf.featureCollection([polyF, turf.feature(leave)])) : null;
    keep = rest ? fromPolygons(polygonsOf(rest.geometry)) : null;
  } catch (e) {
    keep = null;
    leave = null;
  }
  if (!keep || !leave) {
    leave = leaveRaw;
    const leaveSet = new Set(leavePieces);
    keep = fromPolygons(pieces.filter((p) => !leaveSet.has(p)));
  }
  return { keep: checkSize(settleBorder(keep, polyGeom), t('Kalan bölge', 'Remaining area')), leave: checkSize(settleBorder(leave, polyGeom), t('Ayrılan bölge', 'Separated area')) };
}

// Iki alani birlestirir (antimeridyen hizalamasi ile)
export function mergeGeometries(a, b) {
  if (!a || !b) throw geoFail(t('Birleştirilecek geometri eksik', 'Geometry to merge is missing'));
  const bb = alignLngs(b, bboxCenterLng(a));
  const u = turf.union(turf.featureCollection([turf.feature(a), turf.feature(bb)]));
  if (!u) throw geoFail(t('Birleştirme sonucu boş', 'The merge result is empty'));
  return checkSize(fromPolygons(polygonsOf(u.geometry)), t('Birleşik bölge', 'Merged area'));
}

// Duzenlenmis sinirin temel gecerlilik denetimi
export function validatePolygonGeometry(geom) {
  const g = fromPolygons(polygonsOf(geom));
  if (!g) throw geoFail(t('Sınır geçersiz: alan kalmadı', 'Invalid border: no area left'));
  return checkSize(g, t('Sınır', 'Border'));
}

// ---- GEO-PURE END

// ---------------------------------------------------------------- geometri iscisi (D Y-7)
//
// Bol ve Birlestir'de tek bir turf islemi (difference/union) Rusya'da 0,6-0,7 sn surer ve parcalanamaz.
// Bu islemler ayri bir iscide (Web Worker) calisir; sayfa bu sirada tepki verir, "Hesaplaniyor…" gostergesi doner.
// Isci yukaridaki saf islevlerin kendisinden kurulur (tek kaynak); kurulamazsa ana iste calisir.

const GEO_FNS = [geoFail, polygonsOf, cleanPoly, fromPolygons, countPositions, bboxCenterLng, shiftLng, alignLngs, sideOf, checkSize, settleBorder, splitGeometry, mergeGeometries];
const GEO_LOCAL = { split: splitGeometry, merge: mergeGeometries };
let geoWorker = null;
let geoWorkerBroken = false;
let geoSeq = 0;
const geoWaits = new Map(); // id -> { resolve, reject, fallback }

function geoWorkerSource() {
  return [
    `importScripts(${JSON.stringify(`${location.origin}${asset('/vendor/turf/turf.min.js')}`)});`,
    `const MAX_POSITIONS = ${MAX_POSITIONS};`,
    'let LANG = "tr";',
    'function t(tr, en, vars) { let s = LANG === "en" ? (en ?? tr) : (tr ?? en); if (vars) s = s.replace(/\\{(\\w+)\\}/g, (m, k) => (k in vars ? String(vars[k]) : m)); return s; }',
    ...GEO_FNS.map((f) => f.toString()),
    'const OPS = { split: splitGeometry, merge: mergeGeometries };',
    'self.onmessage = (e) => {',
    '  const { id, op, args, lang } = e.data;',
    '  LANG = lang;',
    '  try { self.postMessage({ id, ok: true, result: OPS[op](...args) }); }',
    '  catch (err) { self.postMessage({ id, ok: false, message: String((err && err.message) || err), localized: !!(err && err.zmLocalized) }); }',
    '};',
  ].join('\n');
}

function dropGeoWorker() {
  geoWorkerBroken = true;
  if (geoWorker) geoWorker.terminate();
  geoWorker = null;
  const waits = [...geoWaits.values()];
  geoWaits.clear();
  for (const w of waits) w.fallback();
}

function getGeoWorker() {
  if (geoWorker || geoWorkerBroken || typeof Worker !== 'function') return geoWorker;
  try {
    const url = URL.createObjectURL(new Blob([geoWorkerSource()], { type: 'text/javascript' }));
    geoWorker = new Worker(url);
    geoWorker.onmessage = (e) => {
      const d = e.data || {};
      const w = geoWaits.get(d.id);
      if (!w) return;
      geoWaits.delete(d.id);
      if (d.ok) { w.resolve(d.result); return; }
      const err = new Error(d.message);
      if (d.localized) err.zmLocalized = true;
      w.reject(err);
    };
    geoWorker.onerror = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      console.error('[countries] geometri iscisi calismadi; islem ana iste yapilacak', e && e.message);
      dropGeoWorker();
    };
  } catch (e) {
    console.error('[countries] geometri iscisi kurulamadi', e);
    geoWorker = null;
    geoWorkerBroken = true;
  }
  return geoWorker;
}

// op: 'split' | 'merge'. Sonuc ya da hata, dogrudan cagrinin verecegiyle ayni (hata metni etkin dilde).
export function runGeo(op, args) {
  const local = () => GEO_LOCAL[op](...args);
  const w = getGeoWorker();
  if (!w) return yieldToBrowser().then(local);
  return new Promise((resolve, reject) => {
    const id = ++geoSeq;
    geoWaits.set(id, {
      resolve, reject,
      fallback: () => { yieldToBrowser().then(local).then(resolve, reject); },
    });
    w.postMessage({ id, op, args, lang: getLang() });
  });
}
