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
import { haversineKm } from '../shared/combat.js';
import { pathSamples, waterRun, waterBlocks, ADVANCE_MAX_KM, ADVANCE_VIA_MAX } from '../shared/advance.js';
import { monoNow } from './clock.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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
const MAX_TILE_BYTES = 2 * 1024 * 1024;
const MAX_PARALLEL_DOWNLOADS = 8;
const MEMORY_TILES = 128; // cozulmus doseme 256 KB, ust sinir 32 MB
// SPEC-v27 2.9: bellekten (MEMORY_TILES) dusen cozulmus dosemelerin yedegi. Doseme yine bugunku gibi diskten ya da agdan istenir;
// gelen baytlar yedektekiyle ayniysa (SHA-256) PNG yeniden cozulmez, yedekteki doseme kullanilir. Istek sirasi ve sonuc degismez,
// yalniz cozum isi kalkar. En cok bu kadar doseme (2.3'teki tek kutunun ust siniri, 64 MB); bu kadar sure kullanilmazsa bosaltilir
const SPARE_TILES = 256;
const SPARE_IDLE_MS = 30000;
// SPEC-v27 2.9 (dogrulama gecis 3): yedegin ust siniri bayt olarak (256 tam doseme, 64 MB). Yedek dolunca en eski tam doseme,
// dosyasi diskte biliniyorsa ve plani varsa, planin piksellerine sikistirilir (yaklasik 12 KB + piksel basina 4 bayt); yoksa birakilir
const TILE_GRID_BYTES = 256 * 256 * 4;
const SPARE_BYTES = SPARE_TILES * TILE_GRID_BYTES;
// Plan: genis kumenin ciftlerinin okuyacagi pikseller, doseme basina 256 x 256 bitlik harita (8 KB). En cok PLAN_MAX_TILES doseme
// (16 MB); ciftler PLAN_CHUNK'lik parcalarla arazi yardimcilarinda (yoksa ana is parcaciginda, parca parca) islenir
const PLAN_SIDE = 256;
const PLAN_WORDS = (PLAN_SIDE * PLAN_SIDE) / 32;
const PLAN_MAX_TILES = 2048;
const PLAN_CHUNK = 256;
const PLAN_MAIN_SLICE = 32; // SPEC-v27 2.9.2: yardimci yokken ana is parcacigindaki plan dilimi (cift)
const PLAN_MAX_PAIRS = 200000; // plani gelmis cift kaydi (yeniden planlanmasin); dolunca bosalir
// Diskteki dosemenin mtime'i en cok bu aralikla yazilir (son kullanim zamani; budamanin yeniden acilistaki sirasi)
const TOUCH_FLUSH_MS = 250;
// Diskli sunucuda arazi yardimcisi (PNG cozumu ve genis kumenin plani) isci sayisi ve is kalmayinca kapanma suresi. Her isci ayri
// V8 yigini (bos haliyle yaklasik 17 MB): sayi bellekle sinirli
const HELPER_WORKERS = Math.max(0, Math.min(4, (typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length) - 2));
const HELPER_IDLE_MS = 5000;
const HELPER_MIN_LOADS = 16;
// Yardimcilarin yigini: kucuk genc kusak sik temizlenir, cozumun gecici tamponlari (inflate cikisi, PNG kopyasi) birikmez
const HELPER_LIMITS = Object.freeze({ maxYoungGenerationSizeMb: 4, maxOldGenerationSizeMb: 96 });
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
// scratch (istege bagli): yeniden kullanilan cikis dizisi (cozum iscisi); her satir tamamen yazilir, sonuc ayni
export function decodePng(buf, scratch = null) {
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
    raw = zlib.inflateSync(idat.length === 1 ? idat[0] : Buffer.concat(idat), { maxOutputLength: (stride + 1) * height });
  } catch { return null; }
  if (raw.length !== (stride + 1) * height) return null;
  const data = scratch && scratch.length >= stride * height ? scratch.subarray(0, stride * height) : new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    if (filter > 4) return null;
    unfilterRow(filter, raw, y * (stride + 1) + 1, data, y * stride, y > 0 ? y * stride - stride : -1, stride, channels);
  }
  return { width, height, channels, data };
}

// SPEC-v27 2.9: PNG satir filtresinin cozumu, filtre basina ayri dongu. Sonuc eski tek dongunun (her baytta a, b, c ve filtre
// karari) bayt bayt aynisi: soldaki komsu a (satirin ilk pikselinde 0), ustteki b (ilk satirda 0), sol ustteki c; tahmin ve
// & 255 ayni ifadeler. Genis kumede ayni dosemeler yeniden cozulur (bellekteki 128 dosemelik LRU): cozum suresi arazi adiminin
// cogunu tutuyordu. up < 0: ilk satir
function unfilterRow(filter, raw, src, data, dst, up, stride, channels) {
  if (filter === 0 || (filter === 2 && up < 0)) {
    data.set(raw.subarray(src, src + stride), dst);
  } else if (filter === 1 || (filter === 4 && up < 0)) { // ilk satirda Paeth soldakidir (b = c = 0)
    for (let i = 0; i < channels; i++) data[dst + i] = raw[src + i];
    for (let i = channels; i < stride; i++) data[dst + i] = (raw[src + i] + data[dst + i - channels]) & 255;
  } else if (filter === 2) {
    for (let i = 0; i < stride; i++) data[dst + i] = (raw[src + i] + data[up + i]) & 255;
  } else if (filter === 3) {
    if (up < 0) {
      for (let i = 0; i < channels; i++) data[dst + i] = raw[src + i];
      for (let i = channels; i < stride; i++) data[dst + i] = (raw[src + i] + (data[dst + i - channels] >> 1)) & 255;
    } else {
      for (let i = 0; i < channels; i++) data[dst + i] = (raw[src + i] + (data[up + i] >> 1)) & 255;
      for (let i = channels; i < stride; i++) data[dst + i] = (raw[src + i] + ((data[dst + i - channels] + data[up + i]) >> 1)) & 255;
    }
  } else {
    for (let i = 0; i < channels; i++) { // a = c = 0: tahmin b
      data[dst + i] = (raw[src + i] + data[up + i]) & 255;
    }
    for (let i = channels; i < stride; i++) { // p = a + b - c: p - a = b - c, p - b = a - c, p - c = (a - c) + (b - c)
      const a = data[dst + i - channels];
      const b = data[up + i];
      const c = data[up + i - channels];
      const da = b - c;
      const db = a - c;
      const dc = da + db;
      const pa = da < 0 ? -da : da;
      const pb = db < 0 ? -db : db;
      const pc = dc < 0 ? -dc : dc;
      data[dst + i] = (raw[src + i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
    }
  }
}

export function elevationFromRgb(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}

// PNG baytlarindan { width, height, grid } ya da null (bozuk). Ana is parcacigi ve cozum iscisi ayni islevi kosar
export function decodeTile(buf, scratch = null) {
  const png = decodePng(buf, scratch);
  return png ? elevationGrid(png) : null;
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
// SPEC-v27 2.3: kutup yakininda doseme kucuktur (81 enlemde yaklasik 3 km): kutu PAIR_MANY_TILES'i asarsa en cok bu kadar
// doseme (81 enlemde yaklasik 49 x 49 km; catisma boyunca en cok 64 MB paylasilan kopya) ve her yonde PAIR_MANY_KM'lik alan
export const PAIR_MANY_TILES_MAX = 256;
export const PAIR_MANY_KM = 120;
export const PAIR_WORKERS_MAX = 6;
const PAIR_CHUNK = 400; // isciye bir mesajda giden cift
const PAIR_CHUNKS_PER_WORKER = 4; // SPEC-v27 2.9: kucuk kumede parca kuculur (sure dolunca yoldaki parcalar kucuk kalsin)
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

// Yukseklikler (createTerrain sample ile ayni piksel). tileOf(anahtar) -> doseme ya da bos; bos dosemedeki nokta NaN ve missing.
// SPEC-v27 2.9: sikistirilmis dosemede (grid null) bulunmayan piksel NaN ve need'e (anahtar kumesi) girer: cagiran o dosemenin
// tamini alip yeniden doldurur
export function fillHeights({ keys, us, vs }, tileOf) {
  const len = keys.length;
  const heights = new Float64Array(len);
  let missing = false;
  let need = null;
  let tile = null;
  let tileKey = -1;
  for (let i = 0; i < len; i++) {
    if (keys[i] !== tileKey) { tileKey = keys[i]; tile = tileOf(tileKey); }
    if (!tile) { missing = true; heights[i] = NaN; continue; }
    const px = Math.min(tile.width - 1, Math.floor(us[i] * tile.width));
    const py = Math.min(tile.height - 1, Math.floor(vs[i] * tile.height));
    if (tile.grid) {
      heights[i] = tile.grid[py * tile.width + px];
    } else {
      const h = compactAt(tile, py * tile.width + px);
      if (h === undefined) { (need || (need = new Set())).add(tileKey); heights[i] = NaN; } else heights[i] = h;
    }
  }
  return { heights, missing, need };
}

// ---------------------------------------------------------------- plan ve sikistirilmis doseme (SPEC-v27 2.9, gecis 3)
// 32 bitlik sozcukte 1 olan bit sayisi
function popcount(v) {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

// Ciftlerin okuyacagi pikseller (saf islev; isci ve ana is parcacigi ayni kodu kosar). pos: Float64Array [aLat, aLng, bLat, bLng]
// x k. Donen { keys: Float64Array (doseme anahtari, locateAll gibi x * 2^z + y), bits: Int32Array (doseme basina PLAN_WORDS
// sozcuk; bit py * 256 + px) }. Piksel fillHeights'in 256 x 256 dosemedeki pikseliyle ayni; gecersiz noktali cift atlanir
export function planBits(pos, z) {
  const tiles = new Map();
  for (let k = 0; k + 3 < pos.length; k += 4) {
    const a = { lat: pos[k], lng: pos[k + 1] };
    const b = { lat: pos[k + 2], lng: pos[k + 3] };
    if (!validPoint(a) || !validPoint(b)) continue;
    const pts = pairPoints(a, b);
    const { keys, us, vs } = locateAll(pts.lats, pts.lngs, z);
    let key = -1;
    let bits = null;
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] !== key) {
        key = keys[i];
        bits = tiles.get(key);
        if (!bits) { bits = new Int32Array(PLAN_WORDS); tiles.set(key, bits); }
      }
      const px = Math.min(PLAN_SIDE - 1, Math.floor(us[i] * PLAN_SIDE));
      const py = Math.min(PLAN_SIDE - 1, Math.floor(vs[i] * PLAN_SIDE));
      const idx = py * PLAN_SIDE + px;
      bits[idx >> 5] |= 1 << (idx & 31);
    }
  }
  const keys = Float64Array.from(tiles.keys());
  const bits = new Int32Array(keys.length * PLAN_WORDS);
  let j = 0;
  for (const b of tiles.values()) bits.set(b, PLAN_WORDS * j++);
  return { keys, bits };
}

// Tam dosemenin plandaki pikselleri: { width, height, grid: null, bits (planin o anki kopyasi), rank (sozcukten onceki bit sayisi),
// vals (piksel sirasiyla Float32: izgaradaki degerin aynisi) }. Yalniz 256 x 256 doseme
export function compactTile(tile, plan) {
  const bits = new Int32Array(plan);
  const rank = new Uint16Array(PLAN_WORDS); // en cok 65.504 (son sozcukten once)
  let n = 0;
  for (let w = 0; w < PLAN_WORDS; w++) { rank[w] = n; n += popcount(bits[w]); }
  const vals = new Float32Array(n);
  let j = 0;
  for (let w = 0; w < PLAN_WORDS; w++) {
    for (let v = bits[w]; v; v &= v - 1) vals[j++] = tile.grid[(w << 5) + 31 - Math.clz32(v & -v)];
  }
  return { width: tile.width, height: tile.height, grid: null, bits, rank, vals };
}

// Sikistirilmis dosemede piksel i'nin yuksekligi; planda yoksa undefined
function compactAt(tile, i) {
  const w = i >> 5;
  const bit = 1 << (i & 31);
  const word = tile.bits[w];
  if (!(word & bit)) return undefined;
  return tile.vals[tile.rank[w] + popcount(word & (bit - 1))];
}
const compactBytes = (c) => c.bits.byteLength + c.rank.byteLength + c.vals.byteLength;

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

// Ciftin sonucu. water(p, h): nokta su mu (isWater: h <= 0 ve hicbir ulkenin icinde degil). water yalniz h <= 0 iken cagrilir;
// cevabi yalniz noktaya bagli oldugu icin (SPEC-v27 2.1) cagri sirasi sonucu etkilemez. urban(p): kentsel mi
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

// ---------------------------------------------------------------- ulke sorgusu (SPEC-v27 2.1)
// Ulke poligonlari duz dizilerde (iscilere paylasilan bellekle gider): coords [x0, y0, x1, y1, ...], rings halka baslangiclari
// (kose sirasiyla, son eleman toplam kose), parts parca basina ilk halka (son eleman toplam halka), boxes parca basina
// [bati, guney, dogu, kuzey] (dis halkanin kutusu). Nokta sorgusunun cevabi yalniz noktaya baglidir: once kutu, sonra cift-tek
// kurali (butun halkalar birlikte sayilir, ic halka kendiliginden duser). Eski onbellek (0,001 derecelik hucreye ilk gelen
// noktanin cevabi) yok; hiz icin LAND_CELL_DEG'lik izgara hucresi (asagida landLookup).
// Hucre yaklasik 3,5 km: Bogaz gibi girintili kiyida hucre basina kalan kenar az, hucre kurmak (adaylarin butun kenarlari bir kez)
// ucuz. Ikinin kuvveti: hucre sinirlari (k * LAND_CELL_DEG - 180) kesin hesaplanir
export const LAND_CELL_DEG = 1 / 32;
const LAND_EPS = 1e-9; // hucre payi (derece): kesisim noktasinin yuvarlama hatasi 1e-12'nin altinda
const LAND_COLS = 360 / LAND_CELL_DEG;
const LAND_ROWS = 180 / LAND_CELL_DEG;
const MAX_LAND_CELLS = 20000; // kurulan hucre ust siniri; dolunca bosaltilir (hucre saf islevdir, cevap degismez)

// GeoJSON -> duz diziler. Bicim hatasi (geometrisiz ozellik, bos parca) eskisi gibi hata firlatir
export function flattenCountries(geo) {
  const list = [];
  let nv = 0;
  let nr = 0;
  for (const f of geo.features) {
    const g = f.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const rings of polys) {
      let w = Infinity;
      let s = Infinity;
      let e = -Infinity;
      let n = -Infinity;
      const outer = rings[0];
      for (let i = 0; i < outer.length; i++) {
        const x = outer[i][0];
        const y = outer[i][1];
        w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y);
      }
      list.push([w, s, e, n, rings]);
      nr += rings.length;
      for (let i = 0; i < rings.length; i++) nv += rings[i].length;
    }
  }
  const coords = new Float64Array(2 * nv);
  const rings = new Int32Array(nr + 1);
  const parts = new Int32Array(list.length + 1);
  const boxes = new Float64Array(4 * list.length);
  let v = 0;
  let r = 0;
  for (let k = 0; k < list.length; k++) {
    const rs = list[k][4];
    for (let j = 0; j < 4; j++) boxes[4 * k + j] = list[k][j];
    parts[k] = r;
    for (let q = 0; q < rs.length; q++) {
      const ring = rs[q];
      rings[r++] = v;
      for (let i = 0; i < ring.length; i++) { coords[2 * v] = ring[i][0]; coords[2 * v + 1] = ring[i][1]; v += 1; }
    }
  }
  rings[r] = v;
  parts[list.length] = r;
  return { coords, rings, parts, boxes };
}

// Duz dizilerin paylasilan bellek kopyasi (iscilere kopyasiz gider)
function shareCountries(flat) {
  const share = (a) => {
    const out = new a.constructor(new SharedArrayBuffer(a.byteLength));
    out.set(a);
    return out;
  };
  return { coords: share(flat.coords), rings: share(flat.rings), parts: share(flat.parts), boxes: share(flat.boxes) };
}

// Ulke poligonlari: dosya okunamazsa null
function loadCountries(file) {
  try {
    return flattenCountries(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (e) {
    console.warn(`[terrain] ülke sınırları okunamadı (${file}): ${e.message}`);
    return null;
  }
}

// (x, y) -> herhangi bir parcanin icinde mi. x [-180, 180) boylam, y enlem. Sonuc butun parcalari kutu ve cift-tek kuraliyla
// taramakla bit bit aynidir (2a8b957 insideCountry'sinin onbelleksiz hali):
//   - Nokta LAND_CELL_DEG'lik hucresine bakar. Hucre, kutusu hucreye (LAND_EPS payiyla) degen parcalari tutar. Kutusu degmeyen
//     parcanin kutu denetimi hucredeki her noktada yanlistir.
//   - Bir kenarin bir noktadaki katkisi (yi > y) !== (yj > y) && x < kesisim. Kenar hucrenin enlem bandinin tamamen altinda ya
//     da ustundeyse katkisi her noktada 0; bandi iki yandan payla asiyor ve hucrenin tamamen dogusundaysa her noktada 1,
//     tamamen batisindaysa 0 (kesisim kenarin boylam araliginda kalir; yuvarlama hatasi paydan cok kucuk). Bunlarin teklik
//     toplami hucrede bir kez hesaplanir (base); kalan kenarlar (yerel) her noktada eskisi gibi, ayni ifadeyle sayilir.
//   - Kutu denetimi her noktada eskisi gibi. Hucresi kurulamayan nokta (enlem [-90, 90] disi, sayi olmayan) eskisi gibi butun
//     parcalarla. Hucreler istendikce, sirasindan bagimsiz kurulur: bir hucrenin icerigi yalniz hucreye ve veriye baglidir.
export function landLookup({ coords, rings, parts, boxes }) {
  const P = parts.length - 1;
  const cells = new Map();
  let lastKey = -1;
  let lastCell = null;
  const insidePart = (k, x, y) => {
    let inside = false;
    for (let r = parts[k]; r < parts[k + 1]; r++) {
      const a = rings[r];
      const b = rings[r + 1];
      for (let i = a, j = b - 1; i < b; j = i++) {
        const xi = coords[2 * i];
        const yi = coords[2 * i + 1];
        const xj = coords[2 * j];
        const yj = coords[2 * j + 1];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  };
  const inBox = (k, x, y) => x >= boxes[4 * k] && x <= boxes[4 * k + 2] && y >= boxes[4 * k + 1] && y <= boxes[4 * k + 3];
  const full = (x, y) => {
    for (let k = 0; k < P; k++) if (inBox(k, x, y) && insidePart(k, x, y)) return true;
    return false;
  };
  const build = (cx, cy) => {
    const x0 = cx * LAND_CELL_DEG - 180;
    const y0 = cy * LAND_CELL_DEG - 90;
    const lo = x0 - LAND_EPS;
    const hi = x0 + LAND_CELL_DEG + LAND_EPS;
    const bot = y0 - LAND_EPS;
    const top = y0 + LAND_CELL_DEG + LAND_EPS;
    const cand = [];
    const base = [];
    const offs = [0];
    const local = [];
    for (let k = 0; k < P; k++) {
      if (!(boxes[4 * k] <= hi && boxes[4 * k + 2] >= lo && boxes[4 * k + 1] <= top && boxes[4 * k + 3] >= bot)) continue;
      const start = local.length;
      let odd = 0;
      for (let r = parts[k]; r < parts[k + 1]; r++) {
        const a = rings[r];
        const b = rings[r + 1];
        for (let i = a, j = b - 1; i < b; j = i++) {
          const xi = coords[2 * i];
          const yi = coords[2 * i + 1];
          const xj = coords[2 * j];
          const yj = coords[2 * j + 1];
          if (Number.isFinite(xi) && Number.isFinite(yi) && Number.isFinite(xj) && Number.isFinite(yj)) {
            const yl = yi < yj ? yi : yj;
            const yh = yi < yj ? yj : yi;
            if (yh < bot || yl > top) continue; // bandin altinda ya da ustunde: katki 0
            if (yl < bot && yh > top) {
              if ((xi < xj ? xi : xj) > hi) { odd ^= 1; continue; } // hucrenin dogusunda: katki 1
              if ((xi < xj ? xj : xi) < lo) continue; // batisinda: katki 0
            }
          }
          local.push(xi, yi, xj, yj);
        }
      }
      if (!odd && local.length === start) continue; // bu hucrede hicbir noktayi icine almaz
      cand.push(k);
      base.push(odd);
      offs.push(local.length);
    }
    return { cand: Int32Array.from(cand), base: Uint8Array.from(base), offs: Int32Array.from(offs), local: Float64Array.from(local) };
  };
  return (x, y) => {
    if (!(y >= -90 && y <= 90) || !(x >= -180 && x <= 180)) return full(x, y);
    const cx = Math.min(LAND_COLS - 1, Math.floor((x + 180) / LAND_CELL_DEG));
    const cy = Math.min(LAND_ROWS - 1, Math.floor((y + 90) / LAND_CELL_DEG));
    const key = cy * LAND_COLS + cx;
    let cell = key === lastKey ? lastCell : cells.get(key); // ardisik noktalar cogu kez ayni hucrede
    if (!cell) {
      if (cells.size >= MAX_LAND_CELLS) cells.clear();
      cell = build(cx, cy);
      cells.set(key, cell);
    }
    lastKey = key;
    lastCell = cell;
    const { cand, base, offs, local } = cell;
    for (let m = 0; m < cand.length; m++) {
      if (!inBox(cand[m], x, y)) continue;
      let inside = base[m] === 1;
      for (let o = offs[m]; o < offs[m + 1]; o += 4) {
        const xi = local[o];
        const yi = local[o + 1];
        const xj = local[o + 2];
        const yj = local[o + 3];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) return true;
    }
    return false;
  };
}

// Nokta { lat, lng } -> ulkelerden birinin icinde mi (boylam [-180, 180) araligina cevrilir). flat yoksa (veri okunamadi) hep
// yanlis: su karari yalniz yukseklige kalir (eskisi gibi)
// a % 360 (JavaScript kalani) bit bit ayni, yaygin araliklarda kalan islemi olmadan: fmod kesindir; [0, 360) ve (-360, 0) icin
// sonuc a'nin kendisi, [360, 720) icin a - 360 (Sterbenz: fark kesin). Oteki degerler % ile
const mod360 = (a) => ((a >= 0 && a < 360) || (a < 0 && a > -360) ? a : a >= 360 && a < 720 ? a - 360 : a % 360);
export function countryInside(flat) {
  if (!flat) return () => false;
  const lookup = landLookup(flat);
  // ((((lng + 180) % 360) + 360) % 360) - 180 ile bit bit ayni (2a8b957 insideCountry)
  return (p) => lookup(mod360(mod360(p.lng + 180) + 360) - 180, p.lat);
}

// GeoJSON'dan ulke sorgusu (testler ve araclar icin)
export function countryLookup(geo) {
  return countryInside(flattenCountries(geo));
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
  countriesPath = COUNTRIES_PATH, countries = null, offlineRetryMs = OFFLINE_RETRY_MS, now = monoNow,
  cacheMaxBytes, // disk onbellegi tavani (bayt); verilmezse ZORBY_TERRAIN_CACHE_MB (terrainCacheBytesFromEnv)
  memoryTiles = MEMORY_TILES, // bellekteki cozulmus doseme sayisi (testler kucultur: diskten okumayi zorlar)
  spareIdleMs = SPARE_IDLE_MS, // SPEC-v27 2.9: yedek bu kadar kullanilmazsa bosalir (testler kisaltir)
  spareBytes: spareMax = SPARE_BYTES, // SPEC-v27 2.9: yedegin ust siniri, bayt (testler kucultur)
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
  // Yedek (SPEC-v27 2.9): bellekten dusen dosemeler, ekleme sirasi LRU, toplam spareMax bayt. spareFull tam dosemeler,
  // spareCompact plana sikistirilmislar (yalniz dosyasi diskte bilinen doseme)
  const spareFull = new Map();
  const spareCompact = new Map();
  let spareSize = 0;
  const sums = new WeakMap(); // cozulmus doseme -> kaynak baytlarinin SHA-256'si
  // Doseme -> diskteki dosyasinin boyu: doseme bu dosyadan okundu ya da bu baytlar dosyaya yazildi. terrain-cache'e yalniz bu
  // surec yazar ve yalniz pruneCache siler (kaydi da siler): kayittaki boy ayniysa dosya o baytlardir
  const onDisk = new WeakMap();
  const plan = new Map(); // `${z}-${x}-${y}` -> Int32Array(PLAN_WORDS): genis kumelerin okuyacagi pikseller
  const planned = new Set(); // plani plan'a eklenmis ciftler (planWide)
  const touching = new Map(); // anahtar -> dosyaya yazilacak son kullanim zamani (touchFile)
  let touchTimer = null;
  let spareUsed = 0;
  let spareTimer = null;
  let decodes = 0;
  let reads = 0;
  let refills = 0; // sikistirilmis dosemede piksel bulunamayip tamini isteyen doseme sayisi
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

  let countryParts = countries ? flattenCountries(countries) : undefined;
  let countryOf = null;
  let countryShared = null; // iscilere giden paylasilan kopya (bir kez)

  // SPEC-v27 2.1: cevap yalniz noktaya baglidir (sorgu sirasi ve onceki catismalar etkilemez)
  function insideCountry(p) {
    if (countryParts === undefined) countryParts = loadCountries(countriesPath);
    if (!countryParts) return false;
    if (!countryOf) countryOf = countryInside(countryParts);
    return countryOf(p);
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
      reads += 1;
      const tile = await gridOfAsync(key, buf);
      if (!tile) return null; // bozuk dosya indirilen yenisiyle ezilir
      // Son kullanim: bellekte ve dosyanin mtime'inda (yeniden acilista sira korunsun)
      const t = Date.now();
      track(key, buf.length, t);
      onDisk.set(tile, buf.length);
      touchFile(key, t);
      return tile;
    } catch { return null; }
  }

  // Dosyanin mtime'i (yeniden acilistaki budama sirasi). Surec icindeki sira diskIndex'teki zamandir ve hemen tazelenir; dosyaya
  // TOUCH_FLUSH_MS'de bir, dosya basina son kullanim zamani yazilir (genis kumede ayni dosemeye saniyede yuzlerce bakis olur)
  // SPEC-v27 2.9.2 (v27b dogrulama gecis 3, K2): dosyalar sirayla yazilir, ayni anda en cok bir utimes. Yuzlerce utimes'in ayni anda
  // kuyruga girmesi tek cekirdekte is parcacigi havuzunu ana is parcaciginin onune gecirir (olay dongusu 0,3-1,1 sn durur). Yazim
  // surerken gelen dokunus bir sonraki toplu yazima kalir: ayni dosyanin sonraki zamani oncekinden sonra yazilir
  function touchFile(key, t) {
    touching.set(key, t);
    if (!touchTimer) touchTimer = setTimeout(flushTouches, TOUCH_FLUSH_MS); // unref yok: surec bitmeden yazilir (tabandaki gibi)
  }
  async function flushTouches() {
    const all = [...touching];
    touching.clear();
    for (const [k, at] of all) await fsp.utimes(fileOf(k), at / 1000, at / 1000).catch(() => {});
    touchTimer = touching.size ? setTimeout(flushTouches, TOUCH_FLUSH_MS) : null;
  }

  // SPEC-v27 2.9: dosemenin dosyasi diskte ve dosemenin baytlari mi (kayittaki boy ayni). Oyleyse dosyayi yeniden okumak ayni
  // baytlari verir: okuma yerine yalniz kullanim zamani tazelenir (touchDisk)
  function diskHas(key, tile) {
    if (!cacheDir || !onDisk.has(tile)) return false;
    const ent = diskIndex.get(key);
    return !!ent && ent.size === onDisk.get(tile);
  }
  function touchDisk(key) {
    const t = Date.now();
    track(key, diskIndex.get(key).size, t);
    touchFile(key, t);
  }

  // Yazildiysa true
  async function writeCached(key, buf) {
    if (!cacheDir) return false;
    const file = fileOf(key);
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      await fsp.mkdir(cacheDir, { recursive: true });
      await fsp.writeFile(tmp, buf);
      await fsp.rename(tmp, file);
    } catch {
      await fsp.unlink(tmp).catch(() => {}); // onbellek yazilamadi: doseme bellekte yine kullanilir
      return false;
    }
    track(key, buf.length, Date.now());
    afterWrite();
    return true;
  }

  async function download(key, z, x, y) {
    if (now() < offlineUntil) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await doFetch(TILE_URL(z, x, y), { signal: ctrl.signal, headers: { Accept: 'image/png' } });
      if (res.status !== 200) return null; // doseme yok: ag calisiyor, yalniz bu doseme kullanilamaz
      const buf = Buffer.from(await res.arrayBuffer());
      const tile = buf.length > MAX_TILE_BYTES ? null : cacheDir ? await gridOfAsync(key, buf) : gridOf(key, buf);
      if (!tile) return null;
      if (await writeCached(key, buf)) onDisk.set(tile, buf.length);
      return tile;
    } catch {
      offlineUntil = now() + offlineRetryMs;
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // SPEC-v27 2.9: baytlardan doseme. Yedekte ayni anahtarli ve ayni baytli (SHA-256) doseme varsa o (PNG cozulmez), yoksa
  // decodePng + elevationGrid. Bozuk PNG null (eskisi gibi)
  function gridOf(key, buf) {
    const sum = crypto.createHash('sha256').update(buf).digest();
    const old = fromSpare(key, sum);
    if (old) return old;
    const tile = decodeTile(buf);
    if (!tile) return null;
    decodes += 1;
    sums.set(tile, sum);
    return tile;
  }
  function fromSpare(key, sum) {
    const old = spareFull.get(key);
    if (spareFull.has(key) || spareCompact.has(key)) { // yeni baytlar geldi: yedekteki kayit ya kullanilir ya atilir
      dropSpare(key);
      idleTouch();
    }
    return old && sums.get(old).equals(sum) ? old : null;
  }
  // SPEC-v27 2.9 (gecis 3): diskli sunucuda (cacheDir) PNG cozumu iscide (decodeTile ayni saf islev, sonuc ayni); ana is parcacigi
  // bu sirada ciftleri hesaplar. Isci yoksa ya da duserse burada. Diskte onbellek yoksa gridOf (tabandaki bekleme yapisi)
  async function gridOfAsync(key, buf) {
    const sum = crypto.createHash('sha256').update(buf).digest();
    const old = fromSpare(key, sum);
    if (old) return old;
    const tile = await decodeInPool(buf);
    if (!tile) return null;
    decodes += 1;
    sums.set(tile, sum);
    return tile;
  }
  // SPEC-v27 2.9 (gecis 3): arazi yardimcilari. Diskli sunucuda en cok HELPER_WORKERS kalici isci (her biri ayri V8 yigini), iki is:
  // PNG cozumu (decodeTile) ve genis kumenin plani (planBits). Isci bir anda tek is alir. Cozum bos ve acilisi bitmis isci varsa
  // ona, yoksa hemen ana is parcaciginda (cozum hicbir zaman kuyrukta beklemez); plan parcalari kuyrukta sirayla bos isciye. Isci
  // dusurse yoldaki is ana is parcaciginda yapilir ve yeni isci acilmaz. Is kalmayinca HELPER_IDLE_MS sonra isciler kapanir
  const helpers = [];
  const planQueue = []; // { pos, stop, add }
  let helperSeq = 0;
  let helperIdle = null;
  let helperBroken = false;
  let planOnMain = false;
  function helperStart() {
    if (helperBroken || HELPER_WORKERS < 1 || !cacheDir) return false;
    if (helperIdle) { clearTimeout(helperIdle); helperIdle = null; }
    try {
      while (helpers.length < HELPER_WORKERS) {
        const worker = new Worker(TERRAIN_WORKER_URL, { workerData: { zoom, cities: [], countries: null, decode: true }, resourceLimits: HELPER_LIMITS });
        const slot = { worker, ready: false, job: null };
        worker.on('message', (m) => {
          if (m && m.ready === true) { slot.ready = true; helperPump(); return; }
          const job = slot.job;
          if (!job || !m || m.id !== job.id) return;
          slot.job = null;
          worker.unref();
          job.done(m);
          helperPump();
        });
        const lost = () => {
          const i = helpers.indexOf(slot);
          if (i >= 0) helpers.splice(i, 1);
          helperBroken = true;
          const job = slot.job;
          slot.job = null;
          if (job) job.done(null); // yoldaki is ana is parcaciginda
          helperPump();
        };
        worker.on('error', lost);
        worker.on('exit', lost);
        worker.unref();
        helpers.push(slot);
      }
    } catch {
      helperBroken = true;
      return false;
    }
    return true;
  }
  function helperPost(slot, msg, transfer, done, wait) {
    const id = ++helperSeq;
    slot.job = { id, done };
    if (wait) slot.worker.ref(); // bekleyen cozum varken surec kapanmaz
    slot.worker.postMessage({ id, ...msg }, transfer);
  }
  // Bos isciye plan parcasi; hic isci kalmadiysa plan ana is parcaciginda
  function helperPump() {
    while (planQueue.length && planQueue[0].stop()) planQueue.shift();
    if (!helpers.length && planQueue.length) { planMain(); return; }
    for (const slot of helpers) {
      if (!slot.ready || slot.job || !planQueue.length) continue;
      const job = planQueue.shift();
      helperPost(slot, { plan: job.pos }, [job.pos.buffer], (m) => {
        if (m && m.keys instanceof Float64Array && m.bits instanceof Int32Array) job.add(m);
        else if (!job.stop()) job.add(planBits(job.copy, zoom));
      }, false);
      while (planQueue.length && planQueue[0].stop()) planQueue.shift();
    }
    if (!planQueue.length && !helpers.some((x) => x.job)) helperRest();
  }
  async function planMain() {
    if (planOnMain) return;
    planOnMain = true;
    try {
      while (planQueue.length) {
        const job = planQueue.shift();
        // SPEC-v27 2.9.2: ana is parcaciginda parca PLAN_MAIN_SLICE ciftlik dilimlerle, dilim basina bir olay dongusu adimi (tek
        // cekirdekte 256 ciftlik parca olay dongusunu 0,1 sn'den uzun tutuyordu). Bit haritalari OR ile birlesir: sonuc ayni. Parca
        // yalniz butun dilimleri bitince eklenir (yarida durursa parcanin ciftleri planlanmis sayilmaz, eskisi gibi)
        const parts = [];
        for (let at = 0; at < job.copy.length && !job.stop(); at += PLAN_MAIN_SLICE * 4) {
          parts.push(planBits(job.copy.subarray(at, at + PLAN_MAIN_SLICE * 4), zoom));
          await new Promise((resolve) => { setImmediate(resolve); });
        }
        if (job.stop()) continue;
        for (const m of parts) job.add(m);
      }
    } finally { planOnMain = false; }
  }
  function helperRest() {
    if (helperIdle || !helpers.length) return;
    helperIdle = setTimeout(() => {
      helperIdle = null;
      if (planQueue.length || helpers.some((x) => x.job)) return;
      for (const slot of helpers.splice(0)) {
        slot.worker.removeAllListeners('exit');
        slot.worker.removeAllListeners('error');
        slot.worker.on('error', () => {});
        slot.worker.terminate().catch(() => {});
      }
    }, HELPER_IDLE_MS);
    helperIdle.unref();
  }
  function decodeInPool(buf) {
    // Az doseme yukleniyorsa (kucuk catisma) yardimci acilmaz: ayni anda HELPER_MIN_LOADS'tan az yukleme ve plan yok
    if (!helpers.length && inflight.size < HELPER_MIN_LOADS && !planQueue.length) return decodeTile(buf);
    if (!helperStart()) return decodeTile(buf);
    const slot = helpers.find((x) => x.ready && !x.job);
    if (!slot) {
      if (!helpers.some((x) => x.job) && !planQueue.length) helperRest();
      return decodeTile(buf);
    }
    return new Promise((resolve) => {
      helperPost(slot, { png: buf }, [], (m) => {
        if (m && m.decoded === null) resolve(null);
        else if (m && m.decoded && m.decoded.grid instanceof Float32Array) resolve(m.decoded);
        else resolve(decodeTile(buf));
      }, true);
    });
  }

  function remember(key, tile) {
    memory.delete(key);
    memory.set(key, tile);
    if (memory.size > memoryTiles) {
      const out = memory.keys().next().value;
      const t = memory.get(out);
      memory.delete(out);
      keepSpare(out, t);
    }
  }

  // Bellekten dusen doseme yedege (tam haliyle, en yeni). Yedek spareMax bayti asarsa en eski tam doseme sikistirilir (dosyasi
  // diskte biliniyor ve plani var) ya da birakilir; tam doseme kalmadiysa en eski sikistirilmis birakilir. SPARE_IDLE_MS
  // kullanilmazsa yedek ve plan bosalir (catisma bitince bellek bugunku duzeyine iner; spareIdleMs)
  function keepSpare(key, tile) {
    if (!sums.has(tile)) return;
    dropSpare(key);
    spareFull.set(key, tile);
    spareSize += tile.grid.byteLength;
    while (spareSize > spareMax) {
      // Once en eski sikistirilabilir tam doseme sikistirilir; yoksa en eski tam doseme, o da yoksa en eski sikistirilmis birakilir.
      // Plansiz doseme (nokta sorgusu, yol denetimi) tam kalir, planlilar ona yer acar
      let k = null;
      for (const [key, t] of spareFull) {
        if (plan.has(key) && t.width === PLAN_SIDE && t.height === PLAN_SIDE && diskHas(key, t)) { k = key; break; }
      }
      if (k !== null) {
        const t = spareFull.get(k);
        dropSpare(k);
        const c = compactTile(t, plan.get(k));
        if (compactBytes(c) >= t.grid.byteLength) continue; // plan dosemenin tamamina yakin: tutmaya degmez
        onDisk.set(c, onDisk.get(t));
        spareCompact.set(k, c);
        spareSize += compactBytes(c);
        continue;
      }
      const oldest = spareFull.size ? spareFull.keys().next().value : spareCompact.keys().next().value;
      if (oldest === undefined) break;
      dropSpare(oldest);
    }
    idleTouch();
  }
  function dropSpare(key) {
    const t = spareFull.get(key);
    if (t) { spareFull.delete(key); spareSize -= t.grid.byteLength; }
    const c = spareCompact.get(key);
    if (c) { spareCompact.delete(key); spareSize -= compactBytes(c); }
  }
  function idleTouch() {
    spareUsed = performance.now();
    if (spareTimer) return;
    const sweep = () => {
      const idle = performance.now() - spareUsed;
      if (idle >= spareIdleMs || (!spareFull.size && !spareCompact.size && !plan.size)) {
        spareFull.clear();
        spareCompact.clear();
        spareSize = 0;
        plan.clear();
        planned.clear();
        spareTimer = null;
        return;
      }
      spareTimer = setTimeout(sweep, spareIdleMs - idle);
      spareTimer.unref();
    };
    spareTimer = setTimeout(sweep, spareIdleMs);
    spareTimer.unref();
  }

  // compact: sikistirilmis doseme de olur (yalniz heightsOf; eksik pikselde tamini ister). SPEC-v27 2.9: bellekte yoksa ve yedekteki
  // dosemenin dosyasi diskte biliniyorsa (diskHas) dosya okunmaz, yedekteki verilir ve kullanim zamani tazelenir. Ag istegi yalniz
  // diskte olmayan doseme icin: tabandaki gibi
  function getTile(z, x, y, compact = false) {
    const key = `${z}-${x}-${y}`;
    const ready = heldTile(key, compact);
    if (ready) return Promise.resolve(ready);
    if (inflight.has(key)) return inflight.get(key);
    const p = (async () => {
      const tile = (await readCached(key)) || (await withSlot(() => download(key, z, x, y)));
      if (tile) remember(key, tile);
      return tile;
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  }

  // Elde olan doseme (istek gerekmez) ya da undefined: bellekte, ya da yedekte ve dosyasi diskte biliniyor (getTile'in isabet yolu,
  // ayni yan etkiler: bellek sirasi, yedek sirasi, disk kullanim zamani)
  function heldTile(key, compact) {
    const hit = memory.get(key);
    if (hit) {
      remember(key, hit);
      return hit;
    }
    const full = spareFull.get(key);
    if (full && diskHas(key, full)) {
      dropSpare(key);
      idleTouch();
      touchDisk(key);
      remember(key, full);
      return full;
    }
    if (compact) {
      const c = spareCompact.get(key);
      if (c && diskHas(key, c)) {
        spareCompact.delete(key); // en yeni
        spareCompact.set(key, c);
        idleTouch();
        touchDisk(key);
        return c;
      }
    }
    return undefined;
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
  // SPEC-v27 2.9: sikistirilmis doseme kabul edilir (heightsOf gibi): pikseli onda olmayan noktanin dosemesi tam haliyle istenir
  async function sample(points, z = zoom) {
    const located = points.map((p) => locate(p, z));
    const tiles = new Map();
    for (const l of located) {
      const key = `${l.x}/${l.y}`;
      if (!tiles.has(key)) tiles.set(key, getTile(z, l.x, l.y, true));
    }
    const ready = new Map();
    await Promise.all([...tiles].map(async ([key, p]) => ready.set(key, await p)));
    let need = null;
    const read = () => located.map((l) => {
      const key = `${l.x}/${l.y}`;
      const tile = ready.get(key);
      if (!tile) return null;
      const px = Math.min(tile.width - 1, Math.floor(l.u * tile.width));
      const py = Math.min(tile.height - 1, Math.floor(l.v * tile.height));
      if (tile.grid) return tile.grid[py * tile.width + px];
      const h = compactAt(tile, py * tile.width + px);
      if (h === undefined) (need || (need = new Map())).set(key, l);
      return h;
    });
    const out = read();
    if (!need) return out;
    refills += need.size;
    await Promise.all([...need].map(async ([key, l]) => ready.set(key, await getTile(z, l.x, l.y))));
    for (const l of located) if (need.has(`${l.x}/${l.y}`)) learnAt(z, l.x, l.y, l.u, l.v);
    return read();
  }

  // SPEC-v26 4.2: sample'in cift icin bicimi (dizilerle). Dosemeler ilk gorulme sirasiyla getTile ile bir kez istenir ve
  // bekleme yapisi sample ile ayni (Promise.all, her doseme icin bir async adim): eszamanli islerin (uzak cift noktalari,
  // oteki ciftler) sirasi eskisiyle ayni kalir. Donen { heights: Float64Array, missing: bool }
  // SPEC-v27 2.9: sikistirilmis doseme kabul edilir; noktanin pikseli onda yoksa (plansiz nokta) o doseme tam haliyle istenir ve
  // yukseklikler yeniden doldurulur
  // Diskli sunucuda elde olan dosemeler beklenmeden alinir (heldTile), yalniz istenmesi gerekenler beklenir. Diskte onbellek yoksa
  // bekleme yapisi tabandaki gibi (her doseme bir async adim): ag istegi sirasi tabanla ayni kalir
  async function heightsOf(lats, lngs, z = zoom) {
    const loc = locateAll(lats, lngs, z);
    const ready = new Map();
    if (cacheDir) {
      const wait = [];
      for (const [key, x, y] of loc.firsts) {
        const t = heldTile(`${z}-${x}-${y}`, true);
        if (t) ready.set(key, t);
        else wait.push([key, getTile(z, x, y, true)]);
      }
      if (wait.length) await Promise.all(wait.map(async ([key, p]) => ready.set(key, await p)));
    } else {
      const tiles = new Map();
      for (const [key, x, y] of loc.firsts) tiles.set(key, getTile(z, x, y, true));
      await Promise.all([...tiles].map(async ([key, p]) => ready.set(key, await p)));
    }
    const got = fillHeights(loc, (key) => ready.get(key));
    if (!got.need || got.missing) return got;
    refills += got.need.size;
    await Promise.all(loc.firsts.filter(([key]) => got.need.has(key)).map(async ([key, x, y]) => ready.set(key, await getTile(z, x, y))));
    learn(loc, got.need, z);
    return fillHeights(loc, (key) => ready.get(key));
  }

  // Sikistirilmis dosemede bulunmayan pikseller plana eklenir: doseme yeniden sikistirilinca onlari da tutar (plan disinda okuyan
  // cift, plani gec gelen parca). Yalniz plani olan doseme (planWide'in kurdugu)
  function learn({ keys, us, vs }, need, z) {
    const n = 2 ** z;
    for (let i = 0; i < keys.length; i++) if (need.has(keys[i])) learnAt(z, Math.floor(keys[i] / n), keys[i] % n, us[i], vs[i]);
  }
  function learnAt(z, x, y, u, v) {
    const bits = plan.get(`${z}-${x}-${y}`);
    if (!bits) return;
    const idx = Math.min(PLAN_SIDE - 1, Math.floor(v * PLAN_SIDE)) * PLAN_SIDE + Math.min(PLAN_SIDE - 1, Math.floor(u * PLAN_SIDE));
    bits[idx >> 5] |= 1 << (idx & 31);
  }

  async function elevation(p) {
    return validPoint(p) ? (await sample([p]))[0] : null;
  }

  const unavailable = (a, b, distanceKm) => unavailableWith(a, b, distanceKm, isUrban);

  // Yukseklik ve egim isaretli: slopeDeg > 0 ise b, a'dan yuksektir. Gecersiz noktada mesafe bilinmez (null), 0 degil.
  // SPEC-v26 4.2: noktalar dizilerde (pairPoints), hesap pairCore'da; sonuc eskisiyle bayt bayt ayni
  async function pairTerrain(a, b) {
    if (!validPoint(a) || !validPoint(b)) return unavailable(a, b, null);
    const distanceKm = pairDistanceKm(a, b);
    const pts = pairPoints(a, b);
    const { heights, missing } = await heightsOf(pts.lats, pts.lngs);
    if (missing) return unavailable(a, b, distanceKm);
    return pairCore(a, b, distanceKm, pts, heights, isWater, isUrban);
  }

  // SPEC-v26 4.3, SPEC-v27 2.3: cok cift birden. list: [[a, b], ...] (konumlar). Isci yolu kullanilamiyorsa (az cift, genis
  // kutu) HEMEN (beklemeden) null doner: cagiran ciftleri tek tek pairTerrain ile ister (SPEC-v27 2.9: genis kume bugunku
  // seritlerde; hizi PNG cozucusu ve bellekten dusen dosemelerin yedegi getirir). Kullanilabiliyorsa Promise: list ile
  // ayni sirada sonuc ya da undefined (sure doldu ya da stop() dogru dondu). onResult(i, sonuc) isci parcalari sirasiyla cagrilir
  // (SPEC-v27 2.9: sure dolunca yalniz en uzak ciftler eksik kalir). Sonuclar pairTerrain ile bayt bayt aynidir. stats (istege bagli nesne):
  // doseme alanina kutunun doseme sayisi, isci ve ana alanlarina iscide ve ana is parcaciginda hesaplanan cift sayisi yazilir.
  //   1. Kumenin kutusundaki dosemeler bir kez getTile ile istenir (alinamayanlar "yok" listesine). Kutu 180. meridyeni
  //      kesebilir (boylamlar [0, 360) araligina cevrilerek olculur, doseme sutunu sarar); kutup yakininda dosemeler kucuk
  //      oldugu icin sinir PAIR_MANY_TILES ya da her yonde PAIR_MANY_KM'lik alan (PAIR_MANY_TILES_MAX'i asmadan).
  //   2. Ciftler en cok PAIR_CHUNK'lik parcalarla, en yakin once iscilere dagitilir. Isci su sorgusunu kendisi yapar (ulke verisi
  //      paylasilan bellekte ya da iscide okunur); dosemesi kumede olmayan cifti null dondurur.
  //   3. null ciftler ana is parcaciginda, liste sirasiyla pairTerrain ile hesaplanir; her ciftten sonra olay dongusune nefes payi.
  // head (istege bagli): listeden once bugunku yoldan hesaplanan ciftler; points: ayni catismada nokta sorgusu (pointTerrain)
  // yapilacak konumlar. Ikisi de yalniz genis kumenin planina girer
  function pairMany(list, { stop = () => false, onResult = () => {}, workers = pairWorkerCount(), minPairs = PAIR_MANY_MIN, stats = null, head = [], points = [] } = {}) {
    if (!Array.isArray(list) || !list.length) return null;
    // SPEC-v27 2.9 (gecis 3): isci yolunu kullanmayan kume bugunku seritlerde hesaplanir. Kutusu bellekteki ve yedekteki tam
    // dosemelere sigmiyorsa (doseme sayisi memoryTiles + spareMax / 256 KB'tan cok) ciftlerin okuyacagi pikseller planlanir
    const wide = (tiles) => {
      if (tiles > memoryTiles + spareMax / TILE_GRID_BYTES) {
        const spots = Array.isArray(points) ? points.map((p) => [p, p]) : []; // (p, p) ciftinin halkasi pointTerrain'in halkasi
        planWide([...(Array.isArray(head) ? head : []), ...list, ...spots], stop);
      }
      return null;
    };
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
    if (!(n >= s)) return null;
    if (e - w > 10) { // 180. meridyeni kesen (ya da 360 derece kaymis) kume: boylamlar [0, 360) araliginda
      w = Infinity;
      e = -Infinity;
      for (const [a, b] of list) {
        for (const p of [a, b]) {
          if (!validPoint(p)) continue;
          const u = ((p.lng % 360) + 360) % 360;
          w = Math.min(w, u); e = Math.max(e, u);
        }
      }
      if (e - w > 10) return wide(Infinity);
    }
    const top = Math.max(Math.abs(s), Math.abs(n));
    const padLat = deg(PAIR_MARGIN_KM / EARTH_RADIUS_KM);
    // 80 derecenin altinda 2a8b957 ile ayni ifade (kutu ve doseme sirasi ayni); kutba yakin offsetPoint gibi en az 0,01
    const padLng = padLat / Math.max(0.01, Math.cos(rad(Math.min(90, top + padLat))));
    const nw = locate({ lat: n + padLat, lng: w - padLng });
    const se = locate({ lat: s - padLat, lng: e + padLng });
    const cols = 2 ** zoom;
    const x1 = se.x < nw.x ? se.x + cols : se.x; // kutu doseme sutununu sariyor (180. meridyen)
    const count = (x1 - nw.x + 1) * (se.y - nw.y + 1);
    if (se.y < nw.y || x1 - nw.x + 1 > cols) return wide(Infinity);
    if (list.length < minPairs || count > PAIR_MANY_TILES_MAX) return wide(count);
    if (count > PAIR_MANY_TILES) {
      const kmLat = (n - s + 2 * padLat) * KM_PER_DEG;
      const kmLng = (e - w + 2 * padLng) * KM_PER_DEG * Math.max(0.01, Math.cos(rad(Math.min(90, top))));
      if (kmLat > PAIR_MANY_KM || kmLng > PAIR_MANY_KM) return wide(count);
    }
    if (stats) stats.doseme = count;
    const asked = [];
    for (let x = nw.x; x <= x1; x++) {
      const tx = x % cols;
      for (let y = nw.y; y <= se.y; y++) asked.push(getTile(zoom, tx, y).then((t) => [tx * cols + y, t]));
    }
    // SPEC-v27 2.3: isciler dosemeler beklenirken acilir (acilis ~70 ms dosemelerin yuklenmesiyle ust uste biner); dosemeler
    // hazir olunca ilk mesajla gider. Isci acilamazsa ciftler ana is parcaciginda
    const pool = [];
    let poolError = null;
    try {
      const data = { zoom, cities: cityPoints(), countries: countryForWorkers() };
      const count = Math.min(workers, Math.ceil(list.length / PAIR_CHUNK));
      for (let k = 0; k < count; k++) pool.push(new Worker(TERRAIN_WORKER_URL, { workerData: data }));
    } catch (err) {
      poolError = err;
    }
    return runMany(list, asked, stop, onResult, pool, poolError, stats);
  }

  // Iscilere giden ulke verisi: ana is parcaciginda okunduysa paylasilan kopyasi, okunmadiysa dosya yolu (isci kendisi okur, ana
  // is parcacigi beklemez), okunamadiysa yok
  function countryForWorkers() {
    if (countryParts === undefined) return { path: countriesPath };
    if (!countryParts) return null;
    if (!countryShared) countryShared = shareCountries(countryParts);
    return { flat: countryShared };
  }

  // SPEC-v27 2.9 (gecis 3): genis kumenin plani. Ciftler en yakindan uzaga PLAN_CHUNK'lik parcalarla arazi yardimcilarinda planBits
  // ile islenir, gelen bit haritalari plan'a eklenir (en cok PLAN_MAX_TILES doseme). Yardimci yoksa ana is parcaciginda, parca basina
  // bir olay dongusu adimiyla. Plan yalniz yedegin sikistirmasini besler: eksik ya da gec gelen plan sonucu degistirmez, o pikseller
  // tam dosemeden okunur. Diskte onbellek yoksa plan yok (sikistirma yalniz dosyasi diskte bilinen dosemede). stop() dogruysa kalan
  // parcalar atilir
  function planWide(all, stop) {
    if (!cacheDir) return;
    // Plani gelmis cift yeniden planlanmaz (ayni cephenin ardisik catismasi): cift anahtari dort koordinat
    const pairKey = ([a, b]) => `${a.lat},${a.lng},${b.lat},${b.lng}`;
    const list = [];
    const seen = new Set();
    for (const pair of all) {
      const k = validPoint(pair[0]) && validPoint(pair[1]) ? pairKey(pair) : null;
      if (k === null || planned.has(k) || seen.has(k)) continue;
      seen.add(k);
      list.push(pair);
    }
    if (!list.length) return;
    idleTouch();
    const n = 2 ** zoom;
    const add = ({ keys, bits }) => {
      for (let j = 0; j < keys.length; j++) {
        const key = `${zoom}-${Math.floor(keys[j] / n)}-${keys[j] % n}`;
        let into = plan.get(key);
        if (!into) {
          if (plan.size >= PLAN_MAX_TILES) continue;
          into = new Int32Array(PLAN_WORDS);
          plan.set(key, into);
        }
        const at = j * PLAN_WORDS;
        for (let w = 0; w < PLAN_WORDS; w++) into[w] |= bits[at + w];
      }
      idleTouch();
    };
    for (let k = 0; k < list.length; k += PLAN_CHUNK) {
      const end = Math.min(list.length, k + PLAN_CHUNK);
      const copy = new Float64Array((end - k) * 4);
      for (let i = k; i < end; i++) {
        const [a, b] = list[i];
        copy.set([a.lat, a.lng, b.lat, b.lng], (i - k) * 4);
      }
      const done = list.slice(k, end).map(pairKey);
      const into = (m) => {
        add(m);
        if (planned.size + done.length > PLAN_MAX_PAIRS) planned.clear(); // ust sinir: yeniden planlanir, sonuc degismez
        for (const d of done) planned.add(d);
      };
      planQueue.push({ pos: copy.slice(), copy, stop, add: into }); // pos isciye aktarilir; copy isci duserse ana is parcacigi icin
    }
    if (!helperStart()) { planMain(); return; }
    helperPump();
  }

  async function runMany(list, asked, stop, onResult, pool, poolError, stats) {
    // Acilan isci hata verirse (dosemeler beklenirken de) burada yakalanir; asagidaki dinleyiciler devralir
    const early = pool.map((worker) => new Promise((resolve) => {
      worker.once('error', (e) => resolve(e));
      worker.once('exit', (code) => resolve(code !== 0 ? new Error(`arazi iscisi kapandi (${code})`) : null));
    }));
    let got;
    try {
      got = await Promise.all(asked);
    } catch (err) {
      for (const worker of pool) worker.terminate().catch(() => {});
      throw err;
    }
    if (stop()) {
      for (const worker of pool) worker.terminate().catch(() => {});
      return new Array(list.length);
    }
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
    // SPEC-v27 2.9: parcalar isci basina en az PAIR_CHUNKS_PER_WORKER olacak kadar kucuk (en cok PAIR_CHUNK). Isciler parcalari
    // ayni anda hesaplar, biri otekinden once bitebilir: sonuclar parca sirasiyla yazilir (onek). Sure dolunca (stop) yalniz en
    // uzak ciftler eksik kalir; yoldaki parcalarin kaybi en cok isci sayisi kadar kucuk parca
    const size = Math.max(1, Math.min(PAIR_CHUNK, Math.ceil(list.length / (Math.max(1, pool.length) * PAIR_CHUNKS_PER_WORKER))));
    const chunks = [];
    for (let i = 0; i < list.length; i += size) chunks.push(i);
    const valid = list.map(([a, b]) => validPoint(a) && validPoint(b));
    const done = new Map(); // parca sirasi -> isciden gelen sonuclar (sirasi gelmemis)
    let head = 0;
    const write = (k, res) => {
      const at = chunks[k];
      res.forEach((r, j) => {
        if (!r || !valid[at + j]) return;
        out[at + j] = r;
        onResult(at + j, r);
      });
    };
    // Sirasi gelen parcalar; durunca yazilmaz. all: isci yolu bitti (hata), bekleyenlerin hepsi sirayla (eskisi gibi)
    const commit = (all) => {
      if (stop()) return;
      for (; head < chunks.length; head++) {
        if (done.has(head)) { write(head, done.get(head)); done.delete(head); } else if (!all) return;
      }
    };
    try {
      if (poolError) throw poolError;
      if (!pool.length) throw new Error('arazi iscisi yok');
      let next = 0;
      await Promise.all(pool.map((worker, w) => new Promise((resolve, reject) => {
        early[w].then((e) => { if (e) reject(e); });
        worker.postMessage({ tiles, missing });
        let k = -1;
        const send = () => {
          if (stop() || next >= chunks.length) { resolve(); return; }
          k = next++;
          const at = chunks[k];
          const end = Math.min(list.length, at + size);
          const pos = new Float64Array((end - at) * 4);
          for (let i = at; i < end; i++) {
            const [a, b] = valid[i] ? list[i] : [{ lat: 0, lng: 0 }, { lat: 0, lng: 0 }];
            pos.set([a.lat, a.lng, b.lat, b.lng], (i - at) * 4);
          }
          worker.postMessage({ id: at, pos }, [pos.buffer]);
        };
        worker.on('message', (m) => {
          if (m && Array.isArray(m.out) && k >= 0 && m.id === chunks[k]) {
            done.set(k, m.out);
            commit(false);
          } else {
            reject(new Error((m && m.error) || 'arazi iscisi gecersiz yanit verdi'));
            return;
          }
          send();
        });
        send();
      })));
    } catch (err) {
      console.warn(`[terrain] arazi iscisi kullanilamadi, ciftler ana is parcaciginda: ${err.message}`);
    } finally {
      for (const worker of pool) worker.terminate().catch(() => {});
    }
    commit(true);
    for (let i = 0; i < list.length; i++) if (out[i] === undefined) later.push(i);
    if (stats) { stats.isci = list.length - later.length; stats.ana = 0; }
    for (const i of later) {
      if (stop()) break;
      const [a, b] = list[i];
      try { out[i] = await pairTerrain(a, b); } catch (err) { console.warn(`[savas] arazi verisi alınamadı: ${err.message}`); }
      if (stats) stats.ana += 1;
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
    const until = monoNow() + Math.max(0, budgetMs);
    const found = landPath(a, to, wet, { maxKm, cellKm, approx: !tiles, shouldStop: () => monoNow() > until });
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

  // Onbellek durumu (testler ve tani): { bytes, files, maxBytes, tiles, spare, decodes }; pruneCache suren budamayi bekletir
  // SPEC-v27 2.9: tiles (bellekteki), spare (yedekteki doseme), decodes (cozulen PNG; yedekten gelen sayilmaz)
  // Gecis 3: spare tam ve sikistirilmis toplami, compact sikistirilmis, spareBytes yedegin bayti, reads diskten okunan dosya,
  // plan plani olan doseme, refills sikistirilmis dosemede eksik piksel yuzunden tami istenen doseme
  const cacheStats = () => ({
    bytes: diskTotal, files: diskIndex.size, maxBytes: cacheMax, tiles: memory.size, spare: spareFull.size + spareCompact.size,
    compact: spareCompact.size, spareBytes: spareSize, decodes, reads, refills, plan: plan.size,
  });

  return { pairTerrain, pairMany, pointTerrain, farPair, pathWater, landRoute, forBattle, elevation, pruneCache, cacheStats };
}

// Tek cift icin kisa yol. Sunucu kalici bir createTerrain tutar; bu cagri her seferinde yeni bellek acar.
export function pairTerrain(a, b, options = {}) {
  return createTerrain(options).pairTerrain(a, b);
}
