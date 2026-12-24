// SPEC-v27 2 bekcisi: 2a8b957'deki server/terrain.js dosyasinin donmus kopyasi. Degisenler yalniz import yollari ve ulke sorgusu
// onbelleginin kapatilmasi (`const known = undefined;`, her sorgu butun parcalarla): v27 kurali "cevap yalniz noktaya bagli".
// Yeni kod bununla bayt bayt ayni sonucu vermeli (test/v27-kiyi.test.js, test/v26-cephe-hiz.test.js). Degistirme.
// Arazi verisi (docs/SPEC-v5.md 2). Yukseklik AWS Terrarium dosemelerinden gelir (anahtarsiz, 8-bit RGB PNG), PNG burada
// node:zlib ile cozulur, yeni bagimlilik yok. Dosemeler <dataDir>/terrain-cache/ altina yazilir, sonra diskten okunur.
// Internet yoksa ve onbellekte yoksa pairTerrain available:false doner; motor duz arazi varsayar ve raporda not cikar.
// Su yukseklikten degil ulke poligonlarindan gelir (SPEC-v5 6): Eriha -250 m'de karadir, yukseklik kirpilmaz.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { haversineKm } from '../../../shared/combat.js';
import { pathSamples, waterRun, waterBlocks, ADVANCE_MAX_KM, ADVANCE_VIA_MAX } from '../../../shared/advance.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const PLACES_PATH = path.join(ROOT, 'public', 'data', 'places.json');
export const COUNTRIES_PATH = path.join(ROOT, 'public', 'data', 'countries-50m.geojson');

export const TILE_URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
export const TILE_ZOOM = 11; // ekvatorda piksel basina yaklasik 76 m; 2 km'lik puruzluluk halkasi icin yeterli
// Temasa ilerleme yol denetimi (SPEC-v11 karar 3): 300 km'lik yolda doseme sayisi patlamasin diye daha kaba yakinlik.
// Piksel ekvatorda yaklasik 0,6 km: 0,5 km'lik ornek adimiyla uyumlu, 2 km'lik su esigi icin yeterli
export const PATH_ZOOM = 8;
export const FETCH_TIMEOUT_MS = 8000;
export const PROFILE_POINTS = 24; // uc noktalar dahil; SPEC-v5 2
export const SIGHT_HEIGHT_M = 2; // gorus hatti iki uctan bu kadar yukaridan cizilir
// Ikon nokta degil birliktir (SPEC-v5 6): gorus tek hattan degil, iki ucun merkezi ve SIGHT_SPREAD_KM uzagindaki dort noktasi
// arasindaki 25 hattan olculur. Boylece ikonu 100 m oynatmak sonucu sicratmaz.
export const SIGHT_SPREAD_KM = 0.4;
// Tek hattin payi. Piksel 60-76 m ve yuzey modeli agaci, binayi da icerir: gercek dosemelerde ovada merkez hat bu kadar kesilir.
// LOS_NOISE_M'e kadar kesilen hat acik, LOS_BLOCK_M ustu kapali, arasi dogrusal. Dag sirti bunun cok ustunde kaldigi icin kapali kalir.
export const LOS_NOISE_M = 15;
export const LOS_BLOCK_M = 45;
// 25 hattin ortalamasi bu payi tutarsa gorus acik sayilir, en az LOS_PARTIAL_SHARE tutarsa kismi. losShare 0-1 olcegidir, 1 acik.
export const LOS_CLEAR_SHARE = 0.7;
export const LOS_PARTIAL_SHARE = 0.1;
export const URBAN_RADIUS_KM = 8;
export const URBAN_MIN_POP = 100000;
export const RUGGED_RADIUS_KM = 2;
// Yukseklik standart sapmasi bu degerde puruzluluk 1 olur: 2 km yaricapta 120 m sapma dik vadili dagliktir, ova 5 m altinda kalir
export const RUGGED_FULL_STD_M = 120;
const EARTH_RADIUS_KM = 6371;
const MAX_MERCATOR_LAT = 85.05; // dosemeler bu enlemde biter
const MAX_LAND_MEMO = 200000; // kiyi ciftinde ayni noktalar tekrar sorulur
const MAX_TILE_BYTES = 2 * 1024 * 1024;
const MAX_PARALLEL_DOWNLOADS = 8;
const MEMORY_TILES = 128; // cozulmus doseme 256 KB, ust sinir 32 MB
// Ag bir kez duserse bu sure boyunca yeni indirme denenmez: 400 ciftlik bir catisma her doseme icin 8 sn beklemesin
const OFFLINE_RETRY_MS = 30000;

// Disk onbellegi tavani (ogle turu, yayin denetimi O-4): terrain-cache/ eskiden sinirsiz buyurdu. Tavan asilinca en
// eski kullanilan dosyalar silinir, toplam tavanin %90'ina iner. Onbellek kullanici verisi degildir; silinen doseme
// gerekirse yeniden indirilir. Son kullanim dosyanin mtime'i: diskten her okumada guncellenir, boylece sira yeniden
// acilista da korunur. ZORBY_TERRAIN_CACHE_MB (en az 16, gecersizse varsayilan 512).
export const TERRAIN_CACHE_MB_DEFAULT = 512;
export const TERRAIN_CACHE_MB_MIN = 16;
export const TERRAIN_CACHE_LOW_WATER = 0.9;
const STALE_TMP_MS = 60 * 60 * 1000; // yarida kalmis .tmp yazimi (cokus) bu kadar eskiyse budamada silinir
export function terrainCacheBytesFromEnv(env = process.env) {
  const raw = String(env.ZORBY_TERRAIN_CACHE_MB ?? '').trim();
  const n = raw === '' ? NaN : Number(raw);
  const mb = Number.isFinite(n) && n > 0 ? Math.max(TERRAIN_CACHE_MB_MIN, n) : TERRAIN_CACHE_MB_DEFAULT;
  return Math.round(mb * 1024 * 1024);
}
const CACHE_FILE_RE = /^\d+-\d+-\d+\.png$/;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Yalniz 8-bit RGB ve RGBA, gecissiz PNG. Baska bicimde ya da bozuk dosyada null.
export function decodePng(buf) {
  if (!buf || buf.length < 33 || !buf.subarray(0, 8).equals(PNG_MAGIC)) return null;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat = [];
  for (let o = 8; o + 12 <= buf.length;) {
    const len = buf.readUInt32BE(o);
    const type = buf.toString('latin1', o + 4, o + 8);
    if (o + 12 + len > buf.length) return null;
    if (type === 'IHDR') {
      width = buf.readUInt32BE(o + 8);
      height = buf.readUInt32BE(o + 12);
      const depth = buf[o + 16];
      const colorType = buf[o + 17];
      const interlace = buf[o + 20];
      if (depth !== 8 || interlace !== 0 || (colorType !== 2 && colorType !== 6)) return null;
      if (!width || !height || width > 1024 || height > 1024) return null;
      channels = colorType === 2 ? 3 : 4;
    } else if (type === 'IDAT') {
      idat.push(buf.subarray(o + 8, o + 8 + len));
    } else if (type === 'IEND') {
      break;
    }
    o += 12 + len;
  }
  if (!channels || !idat.length) return null;
  const stride = width * channels;
  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * height });
  } catch { return null; }
  if (raw.length !== (stride + 1) * height) return null;
  const data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    if (filter > 4) return null;
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    const up = dst - stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? data[dst + i - channels] : 0;
      const b = y > 0 ? data[up + i] : 0;
      const c = y > 0 && i >= channels ? data[up + i - channels] : 0;
      let pred = 0;
      if (filter === 1) pred = a;
      else if (filter === 2) pred = b;
      else if (filter === 3) pred = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      data[dst + i] = (raw[src + i] + pred) & 255;
    }
  }
  return { width, height, channels, data };
}

export function elevationFromRgb(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}

// Cozulmus PNG'den metre cinsinden yukseklik dizisi
function elevationGrid(png) {
  const { width, height, channels, data } = png;
  const grid = new Float32Array(width * height);
  for (let i = 0; i < grid.length; i++) {
    const o = i * channels;
    grid[i] = elevationFromRgb(data[o], data[o + 1], data[o + 2]);
  }
  return { width, height, grid };
}

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;

// Buyuk daire uzerinde i / (PROFILE_POINTS - 1) oranlarinda noktalar lats / lngs dizilerine, o konumundan baslayarak yazilir;
// 180. meridyeni kesen cift de dogru yoldan gider.
// SPEC-v26 4.2: uzaklik ve uclarin trigonometrisi hat basina bir kez hesaplanir (eskiden her noktada). Islem sirasi ve
// carpim sirasi eskisiyle ayni: ((s1 * cos p1) * cos l1) + ...; sonuc bit bit ayni (test/v26-cephe-hiz.test.js)
function profileInto(a, b, lats, lngs, o) {
  const d = haversineKm(a, b) / EARTH_RADIUS_KM;
  if (d < 1e-9) {
    for (let i = 0; i < PROFILE_POINTS; i++) { lats[o + i] = a.lat; lngs[o + i] = a.lng; }
    return;
  }
  const p1 = rad(a.lat);
  const l1 = rad(a.lng);
  const p2 = rad(b.lat);
  const l2 = rad(b.lng);
  const sd = Math.sin(d);
  const cp1 = Math.cos(p1);
  const cp2 = Math.cos(p2);
  const cl1 = Math.cos(l1);
  const cl2 = Math.cos(l2);
  const sl1 = Math.sin(l1);
  const sl2 = Math.sin(l2);
  const sp1 = Math.sin(p1);
  const sp2 = Math.sin(p2);
  for (let i = 0; i < PROFILE_POINTS; i++) {
    const f = i / (PROFILE_POINTS - 1);
    const s1 = Math.sin((1 - f) * d) / sd;
    const s2 = Math.sin(f * d) / sd;
    const x = s1 * cp1 * cl1 + s2 * cp2 * cl2;
    const y = s1 * cp1 * sl1 + s2 * cp2 * sl2;
    const z = s1 * sp1 + s2 * sp2;
    lats[o + i] = deg(Math.atan2(z, Math.hypot(x, y)));
    lngs[o + i] = deg(Math.atan2(y, x));
  }
}

function offsetPoint(p, northKm, eastKm) {
  const lat = p.lat + deg(northKm / EARTH_RADIUS_KM);
  const lng = p.lng + deg(eastKm / (EARTH_RADIUS_KM * Math.max(0.01, Math.cos(rad(p.lat)))));
  return { lat, lng };
}

// Uc noktanin kendisi, RUGGED_RADIUS_KM'in yarisinda ve tamaminda sekizer yon. RING_OFFSETS: [kuzey km, dogu km]
const RING_OFFSETS = [[0, 0]];
for (const r of [RUGGED_RADIUS_KM / 2, RUGGED_RADIUS_KM]) {
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    RING_OFFSETS.push([r * Math.cos(angle), r * Math.sin(angle)]);
  }
}
const RING_SUM_SQ = RING_OFFSETS.reduce((s, [n]) => s + n * n, 0); // kuzey ve dogu icin ayni (halka simetrik)

function ringPoints(p) {
  return RING_OFFSETS.map(([north, east]) => (north === 0 && east === 0 ? p : offsetPoint(p, north, east)));
}
function ringInto(p, lats, lngs, o) {
  RING_OFFSETS.forEach(([north, east], i) => {
    const q = north === 0 && east === 0 ? p : offsetPoint(p, north, east);
    lats[o + i] = q.lat;
    lngs[o + i] = q.lng;
  });
}

// Halka yuksekliklerinin egimden arindirilmis sapmasi (analiz S-7): en kucuk kareler duzlemi cikarilir, kalan olculur.
// Duzgun bir yamac zaten yukseklik ustunlugunde sayilir; ayni egim engebe siperi olarak ikinci kez islemesin. Halka
// simetrik oldugu icin duzlemin egimi dogrudan toplamlardan gelir. values: ringPoints sirasiyla yukseklikler
function ruggedStdDev(values) {
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  let north = 0;
  let east = 0;
  values.forEach((v, i) => { north += v * RING_OFFSETS[i][0]; east += v * RING_OFFSETS[i][1]; });
  north /= RING_SUM_SQ;
  east /= RING_SUM_SQ;
  const rest = values.map((v, i) => v - mean - north * RING_OFFSETS[i][0] - east * RING_OFFSETS[i][1]);
  return Math.sqrt(rest.reduce((s, v) => s + v * v, 0) / rest.length);
}

// Ucun merkezi ve dort yandaki noktasi; ilk eleman hep ucun kendisi
function sightPoints(p) {
  const r = SIGHT_SPREAD_KM;
  return [p, offsetPoint(p, r, 0), offsetPoint(p, -r, 0), offsetPoint(p, 0, r), offsetPoint(p, 0, -r)];
}

// Iki ucu ayni kalan hattin yuzeyi en fazla kac metre astigi; 0 ve alti gorus acik demektir. surf: yuzey yukseklikleri,
// hat o konumundan baslayan PROFILE_POINTS deger
function lineBlockM(surf, o, distanceKm) {
  const last = PROFILE_POINTS - 1;
  const eyeA = surf[o] + SIGHT_HEIGHT_M;
  const eyeB = surf[o + last] + SIGHT_HEIGHT_M;
  let worst = -Infinity;
  for (let i = 1; i < last; i++) {
    const f = i / last;
    const d1 = distanceKm * f;
    const bulgeM = ((d1 * (distanceKm - d1)) / (2 * EARTH_RADIUS_KM)) * 1000; // dunya egriligi: nokta kirisin bu kadar ustunde
    worst = Math.max(worst, surf[o + i] + bulgeM - (eyeA + (eyeB - eyeA) * f));
  }
  return worst;
}

// Cift basina nokta: 25 hat x PROFILE_POINTS, sonra iki ucun halkasi
const PAIR_LINES = 25;
const PAIR_LINE_POINTS = PAIR_LINES * PROFILE_POINTS;
const PAIR_POINTS = PAIR_LINE_POINTS + 2 * RING_OFFSETS.length;

// SPEC-v26 4.3: buyuk catismada yakin ciftler iscilerde (server/terrain-worker.js). Bu kadar ciftten azinda isci acilmaz
// (acilis ~50 ms); kumenin kutusu bu kadar doseme asarsa (yaklasik 150 x 150 km) isci yolu kullanilmaz, ciftler ana is
// parcaciginda bugunku gibi hesaplanir. Isci sayisi cekirdek sayisindan, en cok PAIR_WORKERS_MAX.
export const PAIR_MANY_MIN = 1000;
export const PAIR_MANY_TILES = 64;
export const PAIR_WORKERS_MAX = 6;
const PAIR_CHUNK = 400; // isciye bir mesajda giden cift
const PAIR_MARGIN_KM = RUGGED_RADIUS_KM + SIGHT_SPREAD_KM + 1; // halka, gorus noktasi ve buyuk daire payi
export const TERRAIN_WORKER_URL = new URL('./terrain-worker.js', import.meta.url);
export function pairWorkerCount(parallel = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length) {
  return Math.max(1, Math.min(PAIR_WORKERS_MAX, parallel - 2));
}
const sharedGrids = new WeakMap(); // cozulmus doseme -> paylasilan kopyasi (ayni doseme her catismada yeniden kopyalanmaz)

// Bir hattin gorus payi (0-1): gurultu sinirina kadar 1, kapanma sinirindan sonra 0
function lineOpenness(blockM) {
  return Math.max(0, Math.min(1, (LOS_BLOCK_M - blockM) / (LOS_BLOCK_M - LOS_NOISE_M)));
}

// ---------------------------------------------------------------- cift cekirdegi (SPEC-v26 4.2, 4.3)
// Saf islevler: ana is parcacigi (createTerrain pairTerrain) ve server/terrain-worker.js ayni kodu kosar.

// Ciftin uzakligi (raporda 2 hane)
export function pairDistanceKm(a, b) {
  return round(haversineKm(a, b), 2);
}

// Ciftin noktalari: 25 hat (a'nin bes gorus noktasindan b'ninkilere, PROFILE_POINTS'er nokta), sonra a'nin ve b'nin halkasi
export function pairPoints(a, b) {
  const lats = new Float64Array(PAIR_POINTS);
  const lngs = new Float64Array(PAIR_POINTS);
  const lineKm = new Float64Array(PAIR_LINES);
  const sb = sightPoints(b);
  let k = 0;
  for (const x of sightPoints(a)) {
    for (const y of sb) {
      lineKm[k] = haversineKm(x, y);
      profileInto(x, y, lats, lngs, k * PROFILE_POINTS);
      k += 1;
    }
  }
  ringInto(a, lats, lngs, PAIR_LINE_POINTS);
  ringInto(b, lats, lngs, PAIR_LINE_POINTS + RING_OFFSETS.length);
  return { lats, lngs, lineKm };
}

// Noktalarin doseme konumu (createTerrain locate ile ayni islem). firsts: dosemeler ilk gorulme sirasiyla [anahtar, x, y];
// anahtar x * 2^z + y
export function locateAll(lats, lngs, z) {
  const len = lats.length;
  const n = 2 ** z;
  const keys = new Float64Array(len);
  const us = new Float64Array(len);
  const vs = new Float64Array(len);
  const firsts = [];
  const seen = new Set();
  let lastKey = -1;
  for (let i = 0; i < len; i++) {
    const lat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lats[i]));
    const fx = ((((lngs[i] + 180) / 360) % 1) + 1) % 1 * n;
    const fy = ((1 - Math.asinh(Math.tan(rad(lat))) / Math.PI) / 2) * n;
    const x = Math.min(n - 1, Math.floor(fx));
    const y = Math.max(0, Math.min(n - 1, Math.floor(fy)));
    const key = x * n + y;
    keys[i] = key;
    us[i] = fx - x;
    vs[i] = fy - y;
    if (key === lastKey || seen.has(key)) continue;
    lastKey = key;
    seen.add(key);
    firsts.push([key, x, y]);
  }
  return { keys, us, vs, firsts };
}

// Yukseklikler (createTerrain sample ile ayni piksel). tileOf(anahtar) -> doseme ya da bos; bos dosemedeki nokta NaN ve missing
export function fillHeights({ keys, us, vs }, tileOf) {
  const len = keys.length;
  const heights = new Float64Array(len);
  let missing = false;
  let tile = null;
  let tileKey = -1;
  for (let i = 0; i < len; i++) {
    if (keys[i] !== tileKey) { tileKey = keys[i]; tile = tileOf(tileKey); }
    if (!tile) { missing = true; heights[i] = NaN; continue; }
    const px = Math.min(tile.width - 1, Math.floor(us[i] * tile.width));
    const py = Math.min(tile.height - 1, Math.floor(vs[i] * tile.height));
    heights[i] = tile.grid[py * tile.width + px];
  }
  return { heights, missing };
}

// Arazi verisi alinamayan cift (kentsel bilgisi yereldir, yine dolu). urban(p): kentsel mi
export function unavailableWith(a, b, distanceKm, urban) {
  return {
    available: false,
    distanceKm,
    elevA: null,
    elevB: null,
    slopeDeg: 0,
    losClear: true,
    losPartial: false,
    losShare: 1,
    ruggedA: 0,
    ruggedB: 0,
    urbanA: validPoint(a) ? urban(a) : false, // sehir listesi yereldir, ag yokken de bilinir
    urbanB: validPoint(b) ? urban(b) : false,
    waterA: false,
    waterB: false,
  };
}

// Ciftin sonucu. water(p, h): nokta su mu (ana is parcaciginda isWater: h <= 0 ve hicbir ulkenin icinde degil). water yalniz
// h <= 0 iken cagrilir ve cagri sirasi eskisiyle ayni (yuzeyler, waterA, waterB, merkez hattin suyu): ulke sorgusunun
// onbellegi (landMemo) ayni sirayla dolar. urban(p): kentsel mi
export function pairCore(a, b, distanceKm, { lats, lngs, lineKm }, heights, water, urban) {
  const at = (i) => ({ lat: lats[i], lng: lngs[i] });
  const wetAt = (p, h) => h <= 0 && water(p, h);
  const surfaces = new Float64Array(heights.length);
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i];
    surfaces[i] = h <= 0 && water(at(i), h) ? 0 : h; // surfaceAt
  }
  let sum = 0;
  for (let l = 0; l < PAIR_LINES; l++) sum += lineOpenness(lineBlockM(surfaces, l * PROFILE_POINTS, lineKm[l]));
  const open = sum / PAIR_LINES;
  const losClear = open >= LOS_CLEAR_SHARE;
  // ilk hat merkezden merkeze: ilk ve son noktasi a ile b
  const elevA = surfaces[0];
  const elevB = surfaces[PROFILE_POINTS - 1];
  const waterA = wetAt(a, heights[0]);
  const waterB = wetAt(b, heights[PROFILE_POINTS - 1]);
  const ringLen = RING_OFFSETS.length;
  const ringA = Array.from(surfaces.subarray(PAIR_LINE_POINTS, PAIR_LINE_POINTS + ringLen));
  const ringB = Array.from(surfaces.subarray(PAIR_LINE_POINTS + ringLen));
  const rugged = (part, wet) => (wet ? 0 : round(Math.min(1, ruggedStdDev(part) / RUGGED_FULL_STD_M), 2));
  const meters = distanceKm * 1000;
  // Merkez hattaki en uzun kesintisiz su (analiz S-6): motor kurali degismez, sunucu rapora "arada deniz var" notu duser
  const wet = Array.from({ length: PROFILE_POINTS }, (_, i) => wetAt(at(i), heights[i]));
  const { waterKm } = waterRun(wet, distanceKm / (PROFILE_POINTS - 1));
  return {
    available: true,
    distanceKm,
    elevA: Math.round(elevA),
    elevB: Math.round(elevB),
    slopeDeg: meters > 0 ? round(deg(Math.atan((elevB - elevA) / meters)), 2) : 0,
    losClear,
    losPartial: !losClear && open >= LOS_PARTIAL_SHARE,
    losShare: round(Math.min(1, open / LOS_CLEAR_SHARE), 2),
    ruggedA: rugged(ringA, waterA),
    ruggedB: rugged(ringB, waterB),
    urbanA: urban(a),
    urbanB: urban(b),
    waterA,
    waterB,
    waterKm,
  };
}

// Yalniz nufusu sinirin ustundeki sehirler; dosya okunamazsa kentsel bilgisi yok sayilir
function loadCities(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const iLat = raw.fields.indexOf('lat');
    const iLng = raw.fields.indexOf('lng');
    const iPop = raw.fields.indexOf('pop');
    return raw.rows
      .filter((r) => Number(r[iPop]) > URBAN_MIN_POP)
      .map((r) => ({ lat: Number(r[iLat]), lng: Number(r[iLng]) }));
  } catch (e) {
    console.warn(`[terrain] şehir listesi okunamadı (${file}): ${e.message}`);
    return [];
  }
}

// Ulke poligonlari: her parca kendi kutusuyla, nokta sorgusu once kutuya bakar. Dosya okunamazsa null.
function loadCountries(file) {
  try {
    return indexCountries(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (e) {
    console.warn(`[terrain] ülke sınırları okunamadı (${file}): ${e.message}`);
    return null;
  }
}

function indexCountries(geo) {
  const parts = [];
  for (const f of geo.features) {
    const g = f.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const rings of polys) {
      let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of rings[0]) {
        w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y);
      }
      parts.push({ w, s, e, n, rings });
    }
  }
  return parts;
}

// Cift-tek kurali: butun halkalar birlikte sayilir, ic halka (gol, baska ulke) kendiliginden duser
function insidePart(rings, x, y) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

const validPoint = (p) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90;

// SPEC-v26 4.2: kentsel sorgusu icin sehirler enleme gore sirali. Iki nokta arasindaki buyuk daire uzakligi enlem farkinin
// yayindan kisa olamaz (haversine'de h >= sin^2(dLat / 2)): enlem farki URBAN_RADIUS_KM yayini (ve 0,01 derece yuvarlama payini)
// asan sehir zaten disarida kalir. Bandin icindekiler eskisi gibi haversineKm ile olculur, sonuc butun listeyi taramakla ayni.
// Enlemi gecersiz sehir (sayi degil ya da |enlem| > 90) her sorguda ayrica olculur (eskisi gibi; NaN hicbir zaman tutmaz).
const URBAN_LAT_PAD = deg(URBAN_RADIUS_KM / EARTH_RADIUS_KM) + 0.01;
export function urbanIndex(cities) {
  const list = Array.isArray(cities) ? cities : [];
  const ok = list.filter((c) => c && Number.isFinite(c.lat) && Math.abs(c.lat) <= 90).sort((x, y) => x.lat - y.lat);
  const odd = list.filter((c) => !(c && Number.isFinite(c.lat) && Math.abs(c.lat) <= 90));
  const lats = Float64Array.from(ok, (c) => c.lat);
  return (p) => {
    const lo = p.lat - URBAN_LAT_PAD;
    const hi = p.lat + URBAN_LAT_PAD;
    let l = 0;
    let r = lats.length;
    while (l < r) {
      const m = (l + r) >>> 1;
      if (lats[m] < lo) l = m + 1; else r = m;
    }
    for (let i = l; i < lats.length && lats[i] <= hi; i++) if (haversineKm(p, ok[i]) <= URBAN_RADIUS_KM) return true;
    for (const c of odd) if (c && haversineKm(p, c) <= URBAN_RADIUS_KM) return true;
    return false;
  };
}

// ---------------------------------------------------------------- kara uzerinden dolasma (SPEC-v12 3.2)
// Duz yolu denizle kesilen ikon icin kaba izgarada en kisa kara yolu (A*). Saf ve belirlenimci: ayni girdi ayni yol.
//   from, to: { lat, lng } (to, from'un dunya kopyasinda olmali); wet(p): nokta su mu (esitlemeli; sunucu yukseklik
//   dosemelerinden ya da ulke poligonundan kurar, test sahte fonksiyon verir).
// Izgara from noktasina oturur (dugum araligi cellKm), arama kutusu iki ucun cevresinde, yol uzunlugu maxKm ile
// sinirlidir. Dugum kuruysa gecilir; iki komsu dugum arasindaki kenar, ceyrek noktalarindan biri suysa kapalidir
// (ornek araligi 2 km'nin altinda: kenarda 2 km'den uzun su gozden kacmaz). Bulunan yol sadelestirilir: aradaki duz
// parca ilerleme kuralini (waterBlocks: 2 km, yaklasik denetimde 5 km) gecen dugumler atilir.
// Donen { via: [{ lat, lng }], km } ya da null (yol yok, sinir asildi, sure ya da dugum butcesi bitti, ara nokta cok).
export const ROUTE_CELL_KM = 5;
export const ROUTE_MAX_EXPAND = 6000; // acilan en cok dugum (belirlenimci butce)
export const ROUTE_WAIT_MS = 4000; // arama kutusunun dosemeleri icin en cok bekleme
export const ROUTE_BUDGET_MS = 1500; // tek aramanin islemci suresi tavani (ana is parcacigi bundan uzun tutulmaz)
const ROUTE_MAX_TILES = 96; // kutu bundan cok doseme isterse yalniz ulke poligonuna bakilir
const KM_PER_DEG = (Math.PI * EARTH_RADIUS_KM) / 180;
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export function landPath(from, to, wet, {
  maxKm = ADVANCE_MAX_KM, cellKm = ROUTE_CELL_KM, approx = false, viaMax = ADVANCE_VIA_MAX, maxExpand = ROUTE_MAX_EXPAND,
  shouldStop = null,
} = {}) {
  if (!validPoint(from) || !validPoint(to) || typeof wet !== 'function' || !(cellKm > 0) || !(maxKm > 0)) return null;
  const direct = haversineKm(from, to);
  if (!(direct > 0) || direct >= maxKm) return null;
  const isWet = (p) => wet(p) === true;
  // Parca ilerleme kuralini geciyor mu (duz yol denetimiyle ayni olcu). last: varis parcasi (varis suda mi bakilir)
  const legOk = (p, q, last) => {
    const { points, stepKm } = pathSamples(p, q);
    const run = waterRun(points.map(isWet), stepKm);
    return !waterBlocks({ waterKm: run.waterKm, endWater: last && run.endWater, approx });
  };
  if (!approx && isWet(to)) return null; // varis denizde: dolasmak bir sey degistirmez
  const midLat = Math.max(-80, Math.min(80, (from.lat + to.lat) / 2));
  const dLat = cellKm / KM_PER_DEG;
  const dLng = cellKm / (KM_PER_DEG * Math.cos(rad(midLat)));
  const ti = (to.lng - from.lng) / dLng;
  const tj = (to.lat - from.lat) / dLat;
  // Uzunlugu maxKm'yi asmayan her yol, odaklari iki uc olan elipsin icindedir: kutu o elipsi kaplar
  const pad = Math.ceil((Math.min(maxKm / 2, Math.sqrt(Math.max(0, maxKm * maxKm - direct * direct)) / 2) + 2 * cellKm) / cellKm);
  const i0 = Math.floor(Math.min(0, ti)) - pad;
  const j0 = Math.floor(Math.min(0, tj)) - pad;
  const width = Math.ceil(Math.max(0, ti)) + pad - i0 + 1;
  const height = Math.ceil(Math.max(0, tj)) + pad - j0 + 1;
  const count = width * height;
  if (!(count > 0) || count > 250000) return null;
  const GOAL = count;
  const idx = (i, j) => (j - j0) * width + (i - i0);
  const pointOf = (n) => (n === GOAL ? to : { lat: from.lat + (j0 + Math.floor(n / width)) * dLat, lng: from.lng + (i0 + (n % width)) * dLng });
  const START = idx(0, 0);
  const state = new Int8Array(count); // 0 bilinmiyor, 1 kuru, 2 su (ya da harita disi)
  const dry = (n) => {
    if (n === START) return true; // cikis noktasi kiyida suya dusmus olabilir
    if (!state[n]) {
      const p = pointOf(n);
      state[n] = Math.abs(p.lat) <= MAX_MERCATOR_LAT && !isWet(p) ? 1 : 2;
    }
    return state[n] === 1;
  };
  const edges = new Map(); // kenar -> acik mi (iki uctan da sorulur)
  const open = (a, b) => {
    const key = a < b ? a * count + b : b * count + a;
    let ok = edges.get(key);
    if (ok === undefined) {
      const p = pointOf(a);
      const q = pointOf(b);
      ok = true;
      for (let k = 1; k <= 3 && ok; k++) ok = !isWet({ lat: p.lat + ((q.lat - p.lat) * k) / 4, lng: p.lng + ((q.lng - p.lng) * k) / 4 });
      edges.set(key, ok);
    }
    return ok;
  };
  // Varis izgaranin disinda bir noktadir: cevresindeki dort dugumden ince denetimle baglanir
  const fi = Math.floor(ti);
  const fj = Math.floor(tj);
  const nearGoal = new Set([idx(fi, fj), idx(fi + 1, fj), idx(fi, fj + 1), idx(fi + 1, fj + 1)]);
  const g = new Float64Array(count + 1).fill(Infinity);
  const parent = new Int32Array(count + 1).fill(-1);
  const closed = new Uint8Array(count + 1);
  // Ikili yigin: once f, esitlikte eklenme sirasi (belirlenimci)
  const heap = [];
  let seq = 0;
  const less = (x, y) => x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]);
  const push = (f, n) => {
    const e = [f, seq++, n];
    let k = heap.push(e) - 1;
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (!less(e, heap[up])) break;
      heap[k] = heap[up];
      k = up;
    }
    heap[k] = e;
  };
  const pop = () => {
    const top = heap[0];
    const e = heap.pop();
    if (heap.length) {
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && less(heap[c + 1], heap[c])) c += 1;
        if (!less(heap[c], e)) break;
        heap[k] = heap[c];
        k = c;
      }
      heap[k] = e;
    }
    return top;
  };
  const relax = (n, cost, via, at) => {
    if (cost >= g[n]) return;
    const f = cost + (n === GOAL ? 0 : haversineKm(at, to));
    if (f > maxKm) return;
    g[n] = cost;
    parent[n] = via;
    push(f, n);
  };
  g[START] = 0;
  push(direct, START);
  let expanded = 0;
  let found = false;
  while (heap.length) {
    const [, , n] = pop();
    if (closed[n]) continue;
    closed[n] = 1;
    if (n === GOAL) { found = true; break; }
    expanded += 1;
    if (expanded > maxExpand || (shouldStop && expanded % 128 === 0 && shouldStop())) return null;
    const p = pointOf(n);
    if (nearGoal.has(n) && legOk(p, to, true)) relax(GOAL, g[n] + haversineKm(p, to), n, to);
    const i = i0 + (n % width);
    const j = j0 + Math.floor(n / width);
    for (const [di, dj] of NEIGHBOURS) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < i0 || nj < j0 || ni >= i0 + width || nj >= j0 + height) continue;
      const m = idx(ni, nj);
      if (closed[m] || !dry(m) || !open(n, m)) continue;
      const q = pointOf(m);
      relax(m, g[n] + haversineKm(p, q), n, q);
    }
  }
  if (!found) return null;
  const chain = [];
  for (let n = GOAL; n !== -1; n = parent[n]) chain.push(pointOf(n));
  chain.reverse();
  // Sadelestirme: duz parcasi kurali gecen dugumler atilir (ipi germek). Komsu dugumler arasi zaten denetlendi
  const kept = [chain[0]];
  for (let a = 0; a < chain.length - 1;) {
    let b = a + 1;
    while (b < chain.length - 1 && legOk(chain[a], chain[b + 1], b + 1 === chain.length - 1)) b += 1;
    kept.push(chain[b]);
    a = b;
  }
  const via = kept.slice(1, -1).map((p) => ({ lat: round(p.lat, 6), lng: round(p.lng, 6) }));
  if (!via.length || via.length > viaMax) return null;
  const all = [from, ...via, to];
  let km = 0;
  for (let k = 1; k < all.length; k++) km += haversineKm(all[k - 1], all[k]);
  if (km > maxKm) return null;
  return { via, km: round(km, 2) };
}

// dataDir yoksa disk onbellegi kullanilmaz. fetchImpl: test icin enjekte edilebilir (varsayilan global fetch).
// cities: test icin [{ lat, lng }] (varsayilan places.json'dan okunur). countries: test icin GeoJSON (varsayilan countries-50m).
export function createTerrain({
  dataDir, fetchImpl, timeoutMs = FETCH_TIMEOUT_MS, placesPath = PLACES_PATH, cities = null, zoom = TILE_ZOOM,
  countriesPath = COUNTRIES_PATH, countries = null, offlineRetryMs = OFFLINE_RETRY_MS, now = () => Date.now(),
  cacheMaxBytes, // disk onbellegi tavani (bayt); verilmezse ZORBY_TERRAIN_CACHE_MB (terrainCacheBytesFromEnv)
  memoryTiles = MEMORY_TILES, // bellekteki cozulmus doseme sayisi (testler kucultur: diskten okumayi zorlar)
} = {}) {
  const doFetch = fetchImpl || ((...args) => globalThis.fetch(...args));
  const cacheDir = dataDir ? path.join(path.resolve(dataDir), 'terrain-cache') : null;
  const cacheMax = Number.isFinite(cacheMaxBytes) && cacheMaxBytes > 0 ? cacheMaxBytes : terrainCacheBytesFromEnv();
  // Diskteki dosemeler: anahtar -> { size, used } (used: son kullanim, ms). Ilk yazimda klasor bir kez taranir.
  // Kayit nesnesi her dokunusta yenisiyle degisir: budama sirada beklerken dokunulan dosyayi silmez.
  const diskIndex = new Map();
  let diskTotal = 0;
  let scanned = null;
  let pruning = null;
  let pruneAgain = false;
  const memory = new Map(); // `${z}-${x}-${y}` -> { width, height, grid }; ekleme sirasi LRU
  const inflight = new Map(); // ayni doseme icin ayni anda tek yukleme
  let cityList = cities;
  let offlineUntil = 0;
  let active = 0;
  const queue = [];

  const cityPoints = () => {
    if (!cityList) cityList = loadCities(placesPath);
    return cityList;
  };
  let urbanOf = null;
  const isUrban = (p) => {
    if (!urbanOf) urbanOf = urbanIndex(cityPoints());
    return urbanOf(p);
  };

  let countryParts = countries ? indexCountries(countries) : undefined;
  const landMemo = new Map();

  function insideCountry(p) {
    if (countryParts === undefined) countryParts = loadCountries(countriesPath);
    if (!countryParts) return false;
    const key = `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;
    const known = undefined; // SPEC-v27 2 bekcisi: onbellek kapali (2a8b957: landMemo.get(key))
    if (known !== undefined) return known;
    const x = ((((p.lng + 180) % 360) + 360) % 360) - 180;
    const y = p.lat;
    const hit = countryParts.some((c) => x >= c.w && x <= c.e && y >= c.s && y <= c.n && insidePart(c.rings, x, y));
    if (landMemo.size >= MAX_LAND_MEMO) landMemo.clear();
    landMemo.set(key, hit);
    return hit;
  }

  // Su: hicbir ulkenin icinde olmayan nokta. Ustu 0 m'den yuksekse poligonun 1:50m'de kaybettigi kiyi ya da adacik sayilir,
  // bu yuzden yalniz 0 ve altindaki noktalar poligona sorulur: deniz dibi Terrarium'da 0 ya da eksi gelir
  const isWater = (p, h) => h <= 0 && !insideCountry(p);
  // Yuzey yuksekligi: deniz dibi gorus hattini ve puruzlulugu etkilemez, deniz seviyesi altindaki kara ise oldugu gibi kalir
  const surfaceAt = (p, h) => (isWater(p, h) ? 0 : h);

  const fileOf = (key) => path.join(cacheDir, `${key}.png`);

  async function withSlot(fn) {
    if (active >= MAX_PARALLEL_DOWNLOADS) await new Promise((r) => queue.push(r));
    active++;
    try { return await fn(); } finally {
      active--;
      if (queue.length) queue.shift()();
    }
  }

  // ---- disk onbellegi tavani (ogle turu O-4)
  function track(key, size, used) {
    const old = diskIndex.get(key);
    if (old) { diskTotal -= old.size; diskIndex.delete(key); } // sona tasinir: ayni milisaniyede esit used'da yeni kalir
    diskIndex.set(key, { size, used });
    diskTotal += size;
  }
  function untrack(key) {
    const old = diskIndex.get(key);
    if (!old) return;
    diskTotal -= old.size;
    diskIndex.delete(key);
  }
  // Klasoru bir kez tarar (dosya boyu ve mtime). Tarama surerken yazilan ya da okunan doseme zaten kayitlidir,
  // ustune yazilmaz. Cokusten kalmis eski .tmp dosyalari silinir.
  function scanCache() {
    if (!scanned) {
      scanned = (async () => {
        let names = [];
        try { names = await fsp.readdir(cacheDir); } catch { return; }
        const t = Date.now();
        for (const name of names) {
          const full = path.join(cacheDir, name);
          let st;
          try { st = await fsp.stat(full); } catch { continue; }
          if (!st.isFile()) continue;
          if (CACHE_FILE_RE.test(name)) {
            const key = name.slice(0, -4);
            if (!diskIndex.has(key)) track(key, st.size, st.mtimeMs);
          } else if (name.endsWith('.tmp') && t - st.mtimeMs > STALE_TMP_MS) {
            await fsp.unlink(full).catch(() => {});
          }
        }
      })();
    }
    return scanned;
  }
  // Toplam tavani asinca en eski kullanilanlar silinir (tavanin %90'ina kadar). Su an yuklenen ya da yazilan doseme
  // (inflight) silinmez; okuma ve yazma hep inflight icinde oldugu icin ayni dosyayi okuyan biri yarim kalmaz. Ayni anda
  // tek budama calisir; suren budama varken gelen istek bitince bir tur daha yaptirir. Silinemeyen dosya (Windows'ta
  // kilitli) kayitta kalir, sonraki budamada yeniden denenir.
  function pruneCache() {
    if (!cacheDir) return Promise.resolve();
    if (pruning) { pruneAgain = true; return pruning; }
    pruning = (async () => {
      do {
        pruneAgain = false;
        await scanCache();
        if (diskTotal <= cacheMax) continue;
        const target = cacheMax * TERRAIN_CACHE_LOW_WATER;
        const order = [...diskIndex].sort((a, b) => a[1].used - b[1].used);
        for (const [key, ent] of order) {
          if (diskTotal <= target) break;
          if (inflight.has(key) || diskIndex.get(key) !== ent) continue;
          try {
            await fsp.unlink(fileOf(key));
            if (diskIndex.get(key) === ent) untrack(key);
          } catch (e) {
            if (e && e.code === 'ENOENT' && diskIndex.get(key) === ent) untrack(key);
          }
        }
      } while (pruneAgain);
    })().finally(() => { pruning = null; });
    return pruning;
  }
  const afterWrite = () => {
    if (!scanned || diskTotal > cacheMax) pruneCache().catch(() => {});
  };

  async function readCached(key) {
    if (!cacheDir) return null;
    try {
      const buf = await fsp.readFile(fileOf(key));
      const png = decodePng(buf);
      if (!png) return null; // bozuk dosya indirilen yenisiyle ezilir
      // Son kullanim: bellekte ve dosyanin mtime'inda (yeniden acilista sira korunsun)
      const t = Date.now();
      track(key, buf.length, t);
      fsp.utimes(fileOf(key), t / 1000, t / 1000).catch(() => {});
      return elevationGrid(png);
    } catch { return null; }
  }

  async function writeCached(key, buf) {
    if (!cacheDir) return;
    const file = fileOf(key);
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      await fsp.mkdir(cacheDir, { recursive: true });
      await fsp.writeFile(tmp, buf);
      await fsp.rename(tmp, file);
    } catch {
      await fsp.unlink(tmp).catch(() => {}); // onbellek yazilamadi: doseme bellekte yine kullanilir
      return;
    }
    track(key, buf.length, Date.now());
    afterWrite();
  }

  async function download(key, z, x, y) {
    if (now() < offlineUntil) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await doFetch(TILE_URL(z, x, y), { signal: ctrl.signal, headers: { Accept: 'image/png' } });
      if (res.status !== 200) return null; // doseme yok: ag calisiyor, yalniz bu doseme kullanilamaz
      const buf = Buffer.from(await res.arrayBuffer());
      const png = buf.length <= MAX_TILE_BYTES ? decodePng(buf) : null;
      if (!png) return null;
      await writeCached(key, buf);
      return elevationGrid(png);
    } catch {
      offlineUntil = now() + offlineRetryMs;
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function remember(key, tile) {
    memory.delete(key);
    memory.set(key, tile);
    if (memory.size > memoryTiles) memory.delete(memory.keys().next().value);
  }

  function getTile(z, x, y) {
    const key = `${z}-${x}-${y}`;
    const hit = memory.get(key);
    if (hit) {
      remember(key, hit);
      return Promise.resolve(hit);
    }
    if (inflight.has(key)) return inflight.get(key);
    const p = (async () => {
      const tile = (await readCached(key)) || (await withSlot(() => download(key, z, x, y)));
      if (tile) remember(key, tile);
      return tile;
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  }

  function locate(p, z = zoom) {
    const n = 2 ** z;
    const lat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, p.lat));
    const fx = ((((p.lng + 180) / 360) % 1) + 1) % 1 * n;
    const fy = ((1 - Math.asinh(Math.tan(rad(lat))) / Math.PI) / 2) * n;
    const x = Math.min(n - 1, Math.floor(fx));
    const y = Math.max(0, Math.min(n - 1, Math.floor(fy)));
    return { x, y, u: fx - x, v: fy - y };
  }

  // Noktalarin yukseklikleri; verisi alinamayan nokta null. z: doseme yakinligi (yol denetimi daha kaba ister)
  async function sample(points, z = zoom) {
    const located = points.map((p) => locate(p, z));
    const tiles = new Map();
    for (const l of located) {
      const key = `${l.x}/${l.y}`;
      if (!tiles.has(key)) tiles.set(key, getTile(z, l.x, l.y));
    }
    const ready = new Map();
    await Promise.all([...tiles].map(async ([key, p]) => ready.set(key, await p)));
    return located.map((l) => {
      const tile = ready.get(`${l.x}/${l.y}`);
      if (!tile) return null;
      const px = Math.min(tile.width - 1, Math.floor(l.u * tile.width));
      const py = Math.min(tile.height - 1, Math.floor(l.v * tile.height));
      return tile.grid[py * tile.width + px];
    });
  }

  // SPEC-v26 4.2: sample'in cift icin bicimi (dizilerle). Dosemeler ilk gorulme sirasiyla getTile ile bir kez istenir ve
  // bekleme yapisi sample ile ayni (Promise.all, her doseme icin bir async adim): eszamanli islerin (uzak cift noktalari,
  // oteki ciftler) sirasi eskisiyle ayni kalir. Donen { heights: Float64Array, missing: bool }
  async function heightsOf(lats, lngs, z = zoom) {
    const loc = locateAll(lats, lngs, z);
    const tiles = new Map();
    for (const [key, x, y] of loc.firsts) tiles.set(key, getTile(z, x, y));
    const ready = new Map();
    await Promise.all([...tiles].map(async ([key, p]) => ready.set(key, await p)));
    return fillHeights(loc, (key) => ready.get(key));
  }

  async function elevation(p) {
    return validPoint(p) ? (await sample([p]))[0] : null;
  }

  const unavailable = (a, b, distanceKm) => unavailableWith(a, b, distanceKm, isUrban);

  // Yukseklik ve egim isaretli: slopeDeg > 0 ise b, a'dan yuksektir. Gecersiz noktada mesafe bilinmez (null), 0 degil.
  // SPEC-v26 4.2: noktalar dizilerde (pairPoints), hesap pairCore'da; sonuc ve ulke sorgusu sirasi eskisiyle bayt bayt ayni
  async function pairTerrain(a, b) {
    if (!validPoint(a) || !validPoint(b)) return unavailable(a, b, null);
    const distanceKm = pairDistanceKm(a, b);
    const pts = pairPoints(a, b);
    const { heights, missing } = await heightsOf(pts.lats, pts.lngs);
    if (missing) return unavailable(a, b, distanceKm);
    return pairCore(a, b, distanceKm, pts, heights, isWater, isUrban);
  }

  // SPEC-v26 4.3: cok cift birden. list: [[a, b], ...] (konumlar). Isci yolu kullanilamiyorsa (az cift, genis kutu, 180.
  // meridyen, kutup) HEMEN (beklemeden) null doner: cagiran ciftleri tek tek pairTerrain ile ister. Kullanilabiliyorsa
  // Promise: list ile ayni sirada sonuc ya da undefined (sure doldu ya da stop() dogru dondu). onResult(i, sonuc) her sonuc
  // hazir olunca cagrilir (sure dolunca o ana kadarkiler kalsin). Sonuclar pairTerrain ile bayt bayt aynidir.
  //   1. Kumenin kutusundaki dosemeler bir kez getTile ile istenir (alinamayanlar "yok" listesine).
  //   2. Ciftler PAIR_CHUNK'lik parcalarla, en yakin once iscilere dagitilir. Isci, dosemesi kumede olmayan ya da su sorgusu
  //      gereken (yuksekligi 0 ve alti) cifti null dondurur.
  //   3. null ciftler ana is parcaciginda, liste sirasiyla pairTerrain ile hesaplanir (ulke sorgusu onbellegi ayni sirayla
  //      dolar); her ciftten sonra olay dongusune nefes payi.
  function pairMany(list, { stop = () => false, onResult = () => {}, workers = pairWorkerCount(), minPairs = PAIR_MANY_MIN } = {}) {
    if (!Array.isArray(list) || list.length < minPairs) return null;
    let s = Infinity;
    let n = -Infinity;
    let w = Infinity;
    let e = -Infinity;
    for (const [a, b] of list) {
      for (const p of [a, b]) {
        if (!validPoint(p)) continue;
        s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lng); e = Math.max(e, p.lng);
      }
    }
    if (!(n >= s) || e - w > 10 || Math.max(Math.abs(s), Math.abs(n)) > 80 || w < -179 || e > 179) return null;
    const padLat = deg(PAIR_MARGIN_KM / EARTH_RADIUS_KM);
    const padLng = padLat / Math.cos(rad(Math.max(Math.abs(s), Math.abs(n)) + padLat));
    const nw = locate({ lat: n + padLat, lng: w - padLng });
    const se = locate({ lat: s - padLat, lng: e + padLng });
    if ((se.x - nw.x + 1) * (se.y - nw.y + 1) > PAIR_MANY_TILES || se.x < nw.x || se.y < nw.y) return null;
    const asked = [];
    for (let x = nw.x; x <= se.x; x++) for (let y = nw.y; y <= se.y; y++) asked.push(getTile(zoom, x, y).then((t) => [x * 2 ** zoom + y, t]));
    return runMany(list, asked, stop, onResult, workers);
  }

  async function runMany(list, asked, stop, onResult, workers) {
    const got = await Promise.all(asked);
    if (stop()) return new Array(list.length);
    const tiles = [];
    const missing = [];
    for (const [key, t] of got) {
      if (!t) { missing.push(key); continue; }
      let sab = sharedGrids.get(t);
      if (!sab) {
        sab = new SharedArrayBuffer(t.grid.byteLength);
        new Float32Array(sab).set(t.grid);
        sharedGrids.set(t, sab);
      }
      tiles.push([key, t.width, t.height, sab]);
    }
    const out = new Array(list.length);
    const later = [];
    const chunks = [];
    for (let i = 0; i < list.length; i += PAIR_CHUNK) chunks.push(i);
    const valid = list.map(([a, b]) => validPoint(a) && validPoint(b));
    const pool = [];
    try {
      const data = { zoom, cities: cityPoints(), tiles, missing };
      for (let k = 0; k < Math.min(workers, chunks.length); k++) pool.push(new Worker(TERRAIN_WORKER_URL, { workerData: data }));
      let next = 0;
      await Promise.all(pool.map((worker) => new Promise((resolve, reject) => {
        let at = -1;
        const send = () => {
          if (stop() || next >= chunks.length) { resolve(); return; }
          at = chunks[next++];
          const end = Math.min(list.length, at + PAIR_CHUNK);
          const pos = new Float64Array((end - at) * 4);
          for (let i = at; i < end; i++) {
            const [a, b] = valid[i] ? list[i] : [{ lat: 0, lng: 0 }, { lat: 0, lng: 0 }];
            pos.set([a.lat, a.lng, b.lat, b.lng], (i - at) * 4);
          }
          worker.postMessage({ id: at, pos }, [pos.buffer]);
        };
        worker.on('message', (m) => {
          if (m && Array.isArray(m.out) && m.id === at) {
            m.out.forEach((r, j) => {
              if (!r || !valid[at + j]) return;
              out[at + j] = r;
              onResult(at + j, r);
            });
          } else {
            reject(new Error((m && m.error) || 'arazi iscisi gecersiz yanit verdi'));
            return;
          }
          send();
        });
        worker.once('error', reject);
        worker.once('exit', (code) => { if (code !== 0) reject(new Error(`arazi iscisi kapandi (${code})`)); });
        send();
      })));
    } catch (err) {
      console.warn(`[terrain] arazi iscisi kullanilamadi, ciftler ana is parcaciginda: ${err.message}`);
    } finally {
      for (const worker of pool) worker.terminate().catch(() => {});
    }
    for (let i = 0; i < list.length; i++) if (out[i] === undefined) later.push(i);
    for (const i of later) {
      if (stop()) break;
      const [a, b] = list[i];
      try { out[i] = await pairTerrain(a, b); } catch (err) { console.warn(`[savas] arazi verisi alınamadı: ${err.message}`); }
      if (out[i] && !stop()) onResult(i, out[i]);
      await new Promise((resolve) => { setImmediate(resolve); });
    }
    return out;
  }

  // SPEC-v25 6.2: tek konumun kendi verisi (yukseklik, engebe, kentsel, su); cagiran konum basina bir kez sorar.
  // ok false: yukseklik alinamadi (kentsel bilgisi yereldir, yine dolu)
  async function pointTerrain(p) {
    if (!validPoint(p)) return { ok: false, urban: false };
    const ring = ringPoints(p);
    const heights = await sample(ring);
    if (heights.some((h) => h === null)) return { ok: false, urban: isUrban(p) };
    const surfaces = heights.map((h, i) => surfaceAt(ring[i], h));
    const water = isWater(p, heights[0]);
    return { ok: true, elev: surfaces[0], rugged: water ? 0 : round(Math.min(1, ruggedStdDev(surfaces) / RUGGED_FULL_STD_M), 2), urban: isUrban(p), water };
  }

  // SPEC-v25 6.2: gorus hatti motorda hicbir kurala girmeyen (dogrudan atis menzilinin disindaki) cift: yalniz iki ucun verisi.
  // pa, pb: pointTerrain sonuclari. Uc verisi pairTerrain ile birebir aynidir; waterKm 0 (sonlu) kalir: null olsaydi karadaki
  // gemi denetimi ve "arazi alinamadi" notu degisirdi
  function farPair(a, b, pa, pb) {
    if (!validPoint(a) || !validPoint(b)) return unavailable(a, b, null);
    const distanceKm = round(haversineKm(a, b), 2);
    if (!pa || !pb || !pa.ok || !pb.ok) return { ...unavailable(null, null, distanceKm), urbanA: !!(pa && pa.urban), urbanB: !!(pb && pb.urban) };
    const meters = distanceKm * 1000;
    return {
      available: true,
      distanceKm,
      elevA: Math.round(pa.elev),
      elevB: Math.round(pb.elev),
      slopeDeg: meters > 0 ? round(deg(Math.atan((pb.elev - pa.elev) / meters)), 2) : 0,
      losClear: true,
      losPartial: false,
      losShare: 1,
      ruggedA: pa.rugged,
      ruggedB: pb.rugged,
      urbanA: pa.urban,
      urbanB: pb.urban,
      waterA: pa.water,
      waterB: pb.water,
      waterKm: 0,
    };
  }

  // Temasa ilerleme yol denetimi (SPEC-v11 karar 3; savas.md 5.3): a'dan b'ye yol boyunca en uzun kesintisiz su ve
  // varis noktasinin su olup olmadigi. Donen { distanceKm, waterKm, endWater, approx }. Yukseklik alinamazsa (ag yok)
  // ya da approx istenirse yalniz ulke poligonuna bakilir ve approx: true doner (esik cagiranda yukselir). Ne yukseklik
  // ne poligon varsa null: denetim yapilamadi
  async function pathWater(a, b, { approx = false } = {}) {
    if (!validPoint(a) || !validPoint(b)) return null;
    const { points, stepKm } = pathSamples(a, b);
    let heights = approx ? null : await sample(points, PATH_ZOOM);
    if (heights && heights.some((h) => h === null)) heights = null;
    if (!heights) {
      if (countryParts === undefined) countryParts = loadCountries(countriesPath);
      if (!countryParts) return null;
    }
    const wet = points.map((p, i) => (heights ? isWater(p, heights[i]) : !insideCountry(p)));
    return { distanceKm: round(haversineKm(a, b), 2), ...waterRun(wet, stepKm), approx: !heights };
  }

  // Kutudaki butun dosemeler (yol aramasi icin, PATH_ZOOM). Biri bile alinamazsa ya da kutu cok buyukse null
  async function boxTiles(south, north, west, east) {
    const n = 2 ** PATH_ZOOM;
    const nw = locate({ lat: north, lng: west }, PATH_ZOOM);
    const se = locate({ lat: south, lng: east }, PATH_ZOOM);
    const cols = Math.min(n, Math.floor((east - west) / (360 / n)) + 2);
    const rows = se.y - nw.y + 1;
    if (!(rows > 0) || rows * cols > ROUTE_MAX_TILES) return null;
    const jobs = [];
    for (let c = 0; c < cols; c++) {
      const x = (nw.x + c) % n;
      for (let y = nw.y; y <= se.y; y++) jobs.push(getTile(PATH_ZOOM, x, y).then((tile) => [`${x}/${y}`, tile]));
    }
    const tiles = new Map(await Promise.all(jobs));
    return [...tiles.values()].every(Boolean) ? tiles : null;
  }

  // Kara uzerinden dolasan yol (SPEC-v12 3.2): a'dan b'ye duz yol denizle kesiliyorsa landPath ile aranir. Su olcusu
  // pathWater ile ayni: yukseklik dosemeleri (waitMs icinde alinabilirse) ve ulke poligonu; alinamazsa ya da approx
  // istenirse yalniz poligon (approx: true doner, esik cagiranda yukselir). budgetMs: arama suresi tavani.
  // Donen { via: [{ lat, lng }], km, approx } ya da null (yol yok ya da aranamadi)
  async function landRoute(a, b, { approx = false, maxKm = ADVANCE_MAX_KM, waitMs = ROUTE_WAIT_MS, budgetMs = ROUTE_BUDGET_MS, cellKm = ROUTE_CELL_KM } = {}) {
    if (!validPoint(a) || !validPoint(b)) return null;
    const to = { lat: b.lat, lng: a.lng + ((((b.lng - a.lng) % 360) + 540) % 360) - 180 };
    const direct = haversineKm(a, to);
    if (!(direct > 0) || direct >= maxKm) return null;
    let tiles = null;
    if (!approx && waitMs > 0) {
      const pad = maxKm / 2 + 2 * cellKm;
      const padLat = pad / KM_PER_DEG;
      const padLng = padLat / Math.max(0.15, Math.cos(rad(Math.max(Math.abs(a.lat), Math.abs(to.lat)))));
      let timer;
      try {
        tiles = await Promise.race([
          boxTiles(Math.min(a.lat, to.lat) - padLat, Math.max(a.lat, to.lat) + padLat, Math.min(a.lng, to.lng) - padLng, Math.max(a.lng, to.lng) + padLng),
          new Promise((resolve) => { timer = setTimeout(() => resolve(null), waitMs); }),
        ]);
      } catch { tiles = null; }
      clearTimeout(timer);
    }
    if (!tiles) {
      if (countryParts === undefined) countryParts = loadCountries(countriesPath);
      if (!countryParts) return null;
    }
    const wet = tiles
      ? (p) => {
        const l = locate(p, PATH_ZOOM);
        const tile = tiles.get(`${l.x}/${l.y}`);
        if (!tile) return true; // kutunun disi: gecilmez say
        const px = Math.min(tile.width - 1, Math.floor(l.u * tile.width));
        const py = Math.min(tile.height - 1, Math.floor(l.v * tile.height));
        return isWater(p, tile.grid[py * tile.width + px]);
      }
      : (p) => !insideCountry(p);
    const until = Date.now() + Math.max(0, budgetMs);
    const found = landPath(a, to, wet, { maxKm, cellKm, approx: !tiles, shouldStop: () => Date.now() > until });
    return found ? { ...found, approx: !tiles } : null;
  }

  // Catismanin bekledigi bicim: { "<itemA>|<itemB>": pairTerrain }. unitsA/unitsB: [{ itemId, lat, lng }]
  async function forBattle(unitsA, unitsB) {
    const out = {};
    await Promise.all(unitsA.flatMap((a) => unitsB.map(async (b) => {
      out[`${a.itemId}|${b.itemId}`] = await pairTerrain(a, b);
    })));
    return out;
  }

  // Onbellek durumu (testler ve tani): { bytes, files, maxBytes }; pruneCache suren budamayi bekletir
  const cacheStats = () => ({ bytes: diskTotal, files: diskIndex.size, maxBytes: cacheMax });

  return { pairTerrain, pairMany, pointTerrain, farPair, pathWater, landRoute, forBattle, elevation, pruneCache, cacheStats };
}

// Tek cift icin kisa yol. Sunucu kalici bir createTerrain tutar; bu cagri her seferinde yeni bellek acar.
export function pairTerrain(a, b, options = {}) {
  return createTerrain(options).pairTerrain(a, b);
}
