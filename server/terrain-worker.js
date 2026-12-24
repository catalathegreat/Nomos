// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Cephe arazi iscisi (SPEC-v26 4.3, SPEC-v27 2.3). Buyuk
// catismanin yakin ciftlerinin gorus hatti hesabi ana is parcacigini tutmasin ve cekirdekler arasinda bolunsun diye burada kosar.
// workerData { zoom, cities: [{ lat, lng }], countries: { flat } (paylasilan bellekte duz ulke dizileri) | { path } (isci dosyayi
// kendisi okur) | null (veri yok) }. Ilk mesaj dosemeler: { tiles: [[anahtar, width, height, SharedArrayBuffer]], missing: [anahtar] }
// (isci dosemeler yuklenirken acilir).
// Ag ve oturum verisi yok; dosemeler ana is parcaciginin bellegindeki dosemelerin paylasilan kopyasidir.
// Mesaj: { id, pos: Float64Array [aLat, aLng, bLat, bLng] x k } -> { id, out: [sonuc | null] }. Sonuc pairTerrain ile bayt bayt
// aynidir (ayni saf cekirdek: server/terrain.js pairPoints, locateAll, fillHeights, pairCore; su sorgusu ayni countryInside).
// null: ana is parcacigi hesaplar (dosemesi kumede olmayan nokta).
// SPEC-v27 2.9 (gecis 3): { id, plan: Float64Array (ayni dizilim) } -> { id, keys, bits } (planBits; dosemesiz, ilk mesaj gerekmez);
// { id, png: Uint8Array } -> { id, decoded: { width, height, grid } | null (bozuk PNG) } (decodeTile).
import fs from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { pairDistanceKm, pairPoints, locateAll, fillHeights, pairCore, unavailableWith, urbanIndex, flattenCountries, countryInside, planBits, decodeTile } from './terrain.js';

const { zoom, cities, countries } = workerData;
const urban = urbanIndex(cities);
let tileMap = new Map();
const scratch = new Uint8Array(1024 * 1024 * 4); // PNG cozumunun yeniden kullanilan cikisi (en buyuk doseme 1024 x 1024 RGBA)
let gone = new Set();

// Ulke verisi ilk su sorgusunda (ana is parcacigindaki createTerrain gibi tembel). Dosya okunamazsa veri yok: su karari yalniz
// yukseklige kalir (ana is parcacigi da ayni dosyayi okuyamaz)
let inside = null;
function insideOf(p) {
  if (!inside) {
    let flat = null;
    if (countries && countries.flat) flat = countries.flat;
    else if (countries && countries.path) {
      try { flat = flattenCountries(JSON.parse(fs.readFileSync(countries.path, 'utf8'))); } catch { flat = null; }
    }
    inside = countryInside(flat);
  }
  return inside(p);
}
const water = (p, h) => h <= 0 && !insideOf(p); // ana is parcacigindaki isWater

function one(a, b) {
  const distanceKm = pairDistanceKm(a, b);
  const pts = pairPoints(a, b);
  const loc = locateAll(pts.lats, pts.lngs, zoom);
  let unknown = false;
  for (const [key] of loc.firsts) {
    if (gone.has(key)) return unavailableWith(a, b, distanceKm, urban); // dosemesi alinamadi: pairTerrain de boyle doner
    if (!tileMap.has(key)) unknown = true;
  }
  if (unknown) return null;
  const { heights } = fillHeights(loc, (key) => tileMap.get(key));
  return pairCore(a, b, distanceKm, pts, heights, water, urban);
}

parentPort.on('message', ({ id, pos, tiles, missing, plan, png }) => {
  if (png) { // SPEC-v27 2.9 (gecis 3): PNG cozumu (diskli sunucu)
    let decoded = null;
    try { decoded = decodeTile(Buffer.from(png.buffer, png.byteOffset, png.byteLength), scratch); } catch { decoded = undefined; }
    if (decoded) parentPort.postMessage({ id, decoded }, [decoded.grid.buffer]);
    else parentPort.postMessage({ id, decoded: decoded === null ? null : undefined });
    return;
  }
  if (plan) { // SPEC-v27 2.9 (gecis 3): genis kumenin plani, dosemesiz
    try {
      const { keys, bits } = planBits(plan, zoom);
      parentPort.postMessage({ id, keys, bits }, [keys.buffer, bits.buffer]);
    } catch (e) {
      parentPort.postMessage({ id, error: String((e && e.message) || e).slice(0, 300) });
    }
    return;
  }
  if (Array.isArray(tiles)) { // dosemeler (ilk mesaj)
    tileMap = new Map(tiles.map(([key, width, height, sab]) => [key, { width, height, grid: new Float32Array(sab) }]));
    gone = new Set(missing);
    return;
  }
  try {
    const out = [];
    for (let k = 0; k + 3 < pos.length; k += 4) out.push(one({ lat: pos[k], lng: pos[k + 1] }, { lat: pos[k + 2], lng: pos[k + 3] }));
    parentPort.postMessage({ id, out });
  } catch (e) {
    parentPort.postMessage({ id, error: String((e && e.message) || e).slice(0, 300) });
  }
});
// PNG cozum iscisi (workerData.decode): modul yuklendi, is alabilir
if (workerData.decode) parentPort.postMessage({ ready: true });
