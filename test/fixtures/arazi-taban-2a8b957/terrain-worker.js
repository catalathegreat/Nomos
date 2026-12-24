// SPEC-v27 2 bekcisi: 2a8b957'deki server/terrain-worker.js dosyasinin donmus kopyasi (degismedi; ./terrain.js bu klasordeki kopya).
// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Cephe arazi iscisi (SPEC-v26 4.3). Buyuk catismanin
// yakin ciftlerinin gorus hatti hesabi ana is parcacigini tutmasin ve cekirdekler arasinda bolunsun diye burada kosar.
// workerData { zoom, cities: [{ lat, lng }], tiles: [[anahtar, width, height, SharedArrayBuffer]], missing: [anahtar] }.
// Disk, ag ve oturum verisi yok; dosemeler ana is parcaciginin bellegindeki dosemelerin paylasilan kopyasidir.
// Mesaj: { id, pos: Float64Array [aLat, aLng, bLat, bLng] x k } -> { id, out: [sonuc | null] }. Sonuc pairTerrain ile bayt bayt
// aynidir (ayni saf cekirdek: server/terrain.js pairPoints, locateAll, fillHeights, pairCore). null: ana is parcacigi hesaplar
// (dosemesi kumede olmayan nokta ya da su sorgusu gereken nokta, yani yuksekligi 0 ve alti: ulke sorgusunun onbellegi ana is
// parcacigindadir ve sirasi korunur).
import { parentPort, workerData } from 'node:worker_threads';
import { pairDistanceKm, pairPoints, locateAll, fillHeights, pairCore, unavailableWith, urbanIndex } from './terrain.js';

const { zoom, cities, tiles, missing } = workerData;
const urban = urbanIndex(cities);
const tileMap = new Map(tiles.map(([key, width, height, sab]) => [key, { width, height, grid: new Float32Array(sab) }]));
const gone = new Set(missing);
const MAIN = Symbol('ana');
const water = (p, h) => {
  if (h <= 0) throw MAIN;
  return false;
};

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
  for (let i = 0; i < heights.length; i++) if (heights[i] <= 0) return null;
  try {
    return pairCore(a, b, distanceKm, pts, heights, water, urban);
  } catch (e) {
    if (e === MAIN) return null;
    throw e;
  }
}

parentPort.on('message', ({ id, pos }) => {
  try {
    const out = [];
    for (let k = 0; k + 3 < pos.length; k += 4) out.push(one({ lat: pos[k], lng: pos[k + 1] }, { lat: pos[k + 2], lng: pos[k + 3] }));
    parentPort.postMessage({ id, out });
  } catch (e) {
    parentPort.postMessage({ id, error: String((e && e.message) || e).slice(0, 300) });
  }
});
