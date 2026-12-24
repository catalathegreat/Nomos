// Statik dosyalarin gzip ya da br ile gonderimi (genel denetim, deneyim O-2): yeni bagimlilik yok, Node zlib.
// Yalniz metin turleri (js, mjs, css, json, geojson, svg, html), istemci Accept-Encoding'de gzip diyorsa ve dosya
// GZIP_MIN_BYTES'tan buyukse. Sikistirilmis hal bellekte tutulur; dosya degisince (mtime ya da boy) yeniden uretilir.
// Kosul uymazsa (Range istegi, buyuk dosya, nokta ile baslayan yol, bulunamayan dosya) express.static devralir.
// Her uygun turdeki yanit Vary: Accept-Encoding tasir (araci onbellekler iki hali karistirmasin).
// SPEC-v44 3.4: kod ve stil yorumsuz gider (strip-comments.js, yalniz shrink: true klasorlerde); saklama suresini cacheHeader yazar.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { STRIPPERS } from './strip-comments.js';
import { packCollection } from '../shared/ring-pack.js';

const gzip = promisify(zlib.gzip);
const brotli = promisify(zlib.brotliCompress);

export const GZIP_TYPES = new Set(['.js', '.mjs', '.css', '.json', '.geojson', '.svg', '.html']);
export const GZIP_MIN_BYTES = 1024;
export const GZIP_MAX_FILE = 32 * 1024 * 1024; // bundan buyuk dosya sikistirilmadan gider
const CACHE_MAX_BYTES = 64 * 1024 * 1024; // onbellekteki sikistirilmis toplam

const MIME = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.html': 'text/html; charset=utf-8',
};

// x.pack.json diye bir dosya yoktur: x.geojson'un kayipsiz kisa hali (shared/ring-pack.js)
const PACK = '.pack.json';
const packText = (text) => JSON.stringify(packCollection(JSON.parse(text)));

const acceptsGzip = (req) => /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
// Brotli %12 daha kucuk ama agir (ulke sinirlari 2,5 sn): ilk isteyen gzip alir, br arka planda hazirlanir, sonrakiler onu alir
// (Kriz Masasi girince delegelerinki hazir olur). Tarayicilar br'yi yalniz https ve localhost'ta kabul eder; tunel oyledir.
const acceptsBr = (req) => /\bbr\b/i.test(String(req.headers['accept-encoding'] || ''));

// Paylasilan onbellek (butun baglama noktalari): tam yol -> { mtimeMs, size, gz, etag }
const cache = new Map();
let cacheBytes = 0;
const pending = new Map(); // tam yol -> Promise (ayni dosyayi ayni anda iki kez sikistirma)

function remember(file, entry) {
  const old = cache.get(file);
  if (old) { cacheBytes -= old.gz.length; cache.delete(file); }
  cache.set(file, entry);
  cacheBytes += entry.gz.length;
  // En eski girdiler atilir (Map ekleme sirasi)
  for (const [k, v] of cache) {
    if (cacheBytes <= CACHE_MAX_BYTES || k === file) break;
    cache.delete(k);
    cacheBytes -= v.gz.length;
  }
}

const keyOf = (file, change, enc) => `${enc}:${file}${change === packText ? PACK : ''}`;
const ready = (key, st) => { const hit = cache.get(key); return hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size ? hit : null; };

async function compressed(file, st, change, enc = 'gzip') {
  const key = keyOf(file, change, enc);
  const hit = ready(key, st);
  if (hit) return hit;
  if (pending.has(key)) return pending.get(key);
  const p = (async () => {
    const raw = await fsp.readFile(file);
    const body = change ? Buffer.from(change(raw.toString('utf8'))) : raw;
    const gz = enc === 'br' ? await brotli(body, { params: { [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length } }) : await gzip(body, { level: 6 });
    const entry = { enc, mtimeMs: st.mtimeMs, size: st.size, gz, etag: `W/"${st.size.toString(16)}-${Math.round(st.mtimeMs).toString(16)}-${enc}2"` };
    remember(key, entry);
    return entry;
  })().finally(() => pending.delete(key));
  pending.set(key, p);
  return p;
}

// Istemcinin alabilecegi en kucuk HAZIR hal. br sirayla, birer birer hazirlanir: is parcaciklarini (disk, sifre) doldurmasin
let brQueue = Promise.resolve();
function bestFor(req, file, st, change) {
  if (acceptsBr(req)) {
    const key = keyOf(file, change, 'br');
    const hit = ready(key, st);
    if (hit) return Promise.resolve(hit);
    if (!pending.has(key)) {
      pending.set(key, null);
      brQueue = brQueue.then(() => { pending.delete(key); return compressed(file, st, change, 'br'); }).catch(() => {});
    }
  }
  return compressed(file, st, change);
}
// Testler: arka plandaki sikistirmalar bitince
export const brReady = () => brQueue;

// dir: express.static'e verilen klasorun aynisi; index: dizin isteginde verilecek dosya (or. 'index.html'); shrink: kendi
// kodumuz, yorumsuz gider; cacheHeader(res, file, st): Cache-Control degeri (static-stamp.js)
export function gzipStatic(dir, { index = null, shrink = false, cacheHeader = null } = {}) {
  const root = path.resolve(dir);
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') { next(); return; }
    let rel;
    try { rel = decodeURIComponent(req.path); } catch { next(); return; }
    if (rel.includes('\0')) { next(); return; }
    if (rel.endsWith('/')) {
      if (!index) { next(); return; }
      rel += index;
    }
    const ext = path.extname(rel).toLowerCase();
    if (!GZIP_TYPES.has(ext)) { next(); return; }
    res.vary('Accept-Encoding');
    if (!acceptsGzip(req) || req.headers.range) { next(); return; }
    // Nokta ile baslayan parca (gizli dosya) ve klasor disina cikis express.static'e birakilir (o reddeder)
    if (rel.split(/[\\/]/).some((seg) => seg.startsWith('.'))) { next(); return; }
    const pack = rel.endsWith(PACK);
    const file = path.join(root, pack ? `${rel.slice(0, -PACK.length)}.geojson` : rel);
    if (file !== root && !file.startsWith(root + path.sep)) { next(); return; }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile() || st.size < GZIP_MIN_BYTES || st.size > GZIP_MAX_FILE) { next(); return; }
      bestFor(req, file, st, pack ? packText : shrink ? STRIPPERS[ext] : null).then((entry) => {
        res.set('Content-Type', MIME[ext]);
        res.set('Content-Encoding', entry.enc);
        res.set('ETag', entry.etag);
        res.set('Last-Modified', new Date(st.mtimeMs).toUTCString());
        // Damgasiz adreste her dosya her acilista ETag ile denetlenir (304): guncellemeden sonra bir gun eskisi gorulmesin
        // (gece denetimi 12 / yayin D-1)
        res.set('Cache-Control', cacheHeader ? cacheHeader(res, file, st) : 'public, max-age=0');
        if (req.fresh) { res.status(304).end(); return; }
        res.set('Content-Length', String(entry.gz.length));
        if (req.method === 'HEAD') { res.end(); return; }
        res.end(entry.gz);
      }, () => next());
    });
  };
}
