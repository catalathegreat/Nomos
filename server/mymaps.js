// Google My Maps ikon vekili (docs/SPEC-v2.md C2). Yalniz public/data/mymaps-catalog.json'daki id'ler
// kabul edilir; baska adres asla cekilmez. Ilk istekte Google'dan alinir, <dataDir>/icon-cache/ altina
// yazilir, sonra diskten verilir. Internet yoksa ve onbellekte yoksa 404 (istemci yedek olarak pin cizer).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CATALOG_PATH = path.join(ROOT, 'public', 'data', 'mymaps-catalog.json');

export const FETCH_TIMEOUT_MS = 8000;
export const PREFETCH_CONCURRENCY = 6;
const MAX_BYTES = 2 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ID_RE = /^\d{1,5}$/;
const NAME_RE = /^[A-Za-z0-9_.-]{1,80}$/;

// set: 'glyph' (yeni set, beyaz sembol) | 'older' (eski set, tam renkli)
export const SETS = {
  glyph: {
    key: 'newerAll',
    url: (id, name) => `https://mt.googleapis.com/vt/icon/name=icons/onion/${id}-${name}.png&scale=4.0`,
  },
  older: {
    key: 'older',
    url: (id, name) => `https://www.gstatic.com/mapspro/images/stock/${id}-${name}.png`,
  },
};

function loadCatalog(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const out = {};
    for (const [set, def] of Object.entries(SETS)) {
      const src = raw && raw[def.key] && typeof raw[def.key] === 'object' ? raw[def.key] : {};
      const m = new Map();
      for (const [id, name] of Object.entries(src)) {
        if (ID_RE.test(id) && typeof name === 'string' && NAME_RE.test(name)) m.set(id, name);
      }
      out[set] = m;
    }
    return out;
  } catch (e) {
    console.warn(`[mymaps] katalog okunamadı (${file}): ${e.message}`);
    return { glyph: new Map(), older: new Map() };
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function renameWithRetry(tmp, file) {
  const RETRY = new Set(['EPERM', 'EBUSY', 'EACCES']);
  for (let i = 0; i < 6; i++) {
    try { await fsp.rename(tmp, file); return; } catch (e) {
      if (!RETRY.has(e.code)) throw e;
      await sleep(20 * 2 ** i);
    }
  }
  await fsp.copyFile(tmp, file);
  await fsp.unlink(tmp).catch(() => {});
}

// fetchImpl: test icin enjekte edilebilir (varsayilan global fetch)
export function createMyMaps({ dataDir, catalogPath = CATALOG_PATH, fetchImpl, timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  const doFetch = fetchImpl || ((...a) => globalThis.fetch(...a));
  const catalog = loadCatalog(catalogPath);
  const cacheDir = path.join(path.resolve(dataDir), 'icon-cache');
  const inflight = new Map(); // `${set}/${id}` -> Promise<Buffer|null>
  let prefetching = null;

  const fileOf = (set, id) => path.join(cacheDir, set, `${id}.png`);

  function known(set, id) {
    return Object.prototype.hasOwnProperty.call(SETS, set) && typeof id === 'string' && ID_RE.test(id)
      && catalog[set].has(id);
  }

  async function readCached(set, id) {
    try {
      const buf = await fsp.readFile(fileOf(set, id));
      return buf.length >= PNG_MAGIC.length ? buf : null;
    } catch { return null; }
  }

  async function download(set, id) {
    const url = SETS[set].url(id, catalog[set].get(id));
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await doFetch(url, { signal: ctrl.signal, headers: { Accept: 'image/png' } });
      const type = String((res.headers && res.headers.get && res.headers.get('content-type')) || '').toLowerCase();
      if (res.status !== 200 || !type.startsWith('image/png')) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_BYTES || buf.length < PNG_MAGIC.length || !buf.subarray(0, 8).equals(PNG_MAGIC)) return null;
      const file = fileOf(set, id);
      await fsp.mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      try { await fsp.writeFile(tmp, buf); await renameWithRetry(tmp, file); } catch (e) {
        await fsp.unlink(tmp).catch(() => {});
        throw e;
      }
      return buf;
    } catch {
      return null; // ag yok, zaman asimi, yazma hatasi: onbellege yazilmaz
    } finally {
      clearTimeout(timer);
    }
  }

  // Onbellekte varsa diskten, yoksa indirir. Ayni id icin ayni anda tek indirme.
  async function get(set, id) {
    if (!known(set, id)) return null;
    const cached = await readCached(set, id);
    if (cached) return cached;
    const k = `${set}/${id}`;
    if (inflight.has(k)) return inflight.get(k);
    const p = download(set, id).finally(() => inflight.delete(k));
    inflight.set(k, p);
    return p;
  }

  // Tum katalogu PREFETCH_CONCURRENCY eszamanli indirir. Ayni anda tek prefetch calisir.
  function prefetchAll() {
    if (prefetching) return prefetching;
    const jobs = [];
    for (const set of Object.keys(SETS)) for (const id of catalog[set].keys()) jobs.push([set, id]);
    let cached = 0;
    let failed = 0;
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const [set, id] = jobs[next++];
        const buf = await get(set, id);
        if (buf) cached++; else failed++;
      }
    };
    prefetching = Promise.all(Array.from({ length: Math.min(PREFETCH_CONCURRENCY, jobs.length || 1) }, worker))
      .then(() => ({ total: jobs.length, cached, failed }))
      .finally(() => { prefetching = null; });
    return prefetching;
  }

  // GET /mymaps/glyph/:id.png ve /mymaps/older/:id.png
  function router() {
    const r = express.Router();
    r.get('/:set/:file', (req, res, next) => {
      const { set } = req.params;
      const m = /^(\d{1,5})\.png$/.exec(req.params.file);
      const id = m ? m[1] : '';
      const notFound = () => {
        res.set('Cache-Control', 'no-store');
        res.status(404).json({ error: 'İkon bulunamadı', errorEn: 'Icon not found' });
      };
      if (!known(set, id)) { notFound(); return; }
      get(set, id).then((buf) => {
        if (!buf) { notFound(); return; }
        res.set('Cache-Control', 'public, max-age=604800');
        res.type('image/png').send(buf);
      }).catch(next);
    });
    return r;
  }

  return { router, get, prefetchAll, known, cacheDir, catalog };
}
