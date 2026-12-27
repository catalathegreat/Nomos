// SPEC-v12 bolum 3 madde 7, 8, 9 (kol: gorsel2). Kurgusal Model BM kriz haritasi oyunu; zararsiz bir oyun aracinin
// dosya yukleme, yedekleme ve gorunurluk testleri.
//   madde 7: gorsel yedegi (sikistirmasiz ZIP) indirme ve yeni komitede geri yukleme
//   madde 8: fotograf ust bilgisini (konum, cihaz) yuklemeden once silme
//   madde 9: tek yuklemenin toplam sure tavani
// Her sunucu os.tmpdir() altinda gecici veri klasoruyle 127.0.0.1'de port 0'da acilir; ag kullanilmaz.
// Deneme fotograflari test/fixtures/v12-gorsel2 altinda (PIL ile uretildi: Exif + GPS + XMP + IPTC + ICC + yorum).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { registerHooks } from 'node:module';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { SOCKET_TOKEN_PARAM, buildFullState } from '../../server/realtime.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { MEDIA_ID_RE, mediaFileName, normalizeMedia } from '../../shared/bulletins.js';
import { viewOfBulletin } from '../../shared/visibility.js';
import { mediaLimitsFromEnv, MEDIA_UPLOAD_MAX_MS, createMediaStore, sniffImage } from '../../server/media.js';
import { stripMetadata, isMetadataFree, crc32, tiffOrientation } from '../../shared/photometa.js';
import {
  zipLocalHeader, zipCentral, zipLayout, parseManifest, verifyArchive, ArchiveError, ARCHIVE_FORMAT, ARCHIVE_VERSION,
  MANIFEST_NAME, originalEntryName, previewEntryName, crc32 as zipCrc32,
} from '../../server/media-archive.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const fixture = (name) => fs.readFileSync(new URL(`../fixtures/v12-gorsel2/${name}`, import.meta.url));
const tmp = (p = 'nomos-gorsel2-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const netFetch = globalThis.fetch;
const ADMIN_PW = 'gorsel2-sifre-26';
const DELEGE_PW = 'delege-26';
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

// ---------------------------------------------------------------- deneme gorselleri ve ayristiricilar

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}
function png(w = 8, h = 6, seed = 1) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = (x * 31 + seed * 17) & 255;
      raw[o + 1] = (y * 47 + seed * 5) & 255;
      raw[o + 2] = (x * y + seed) & 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
const webpLike = (n = 32) => Buffer.concat([Buffer.from('RIFF', 'latin1'), Buffer.from([n + 4, 0, 0, 0]), Buffer.from('WEBP', 'latin1'), Buffer.alloc(n, 9)]);
const gifLike = (n = 32) => Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.alloc(n, 7)]);

// JPEG'in SOS oncesi bolumleri ve SOS'un yeri (uygulamadan bagimsiz, yalin okuyucu)
function jpegParts(buf) {
  assert.equal(buf[0], 0xff);
  assert.equal(buf[1], 0xd8);
  const segs = [];
  let pos = 2;
  for (;;) {
    assert.equal(buf[pos], 0xff, `isaretci bekleniyordu: ${pos}`);
    const marker = buf[pos + 1];
    if (marker === 0xda) return { segs, sos: pos };
    const len = buf.readUInt16BE(pos + 2);
    segs.push({ marker, data: buf.subarray(pos + 4, pos + 2 + len), raw: buf.subarray(pos, pos + 2 + len) });
    pos += 2 + len;
  }
}
function pngChunks(buf) {
  const out = [];
  let pos = 8;
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const raw = buf.subarray(pos, pos + 12 + len);
    out.push({ type, data: buf.subarray(pos + 8, pos + 8 + len), raw, crcOk: (zlib.crc32(buf.subarray(pos + 4, pos + 8 + len)) >>> 0) === buf.readUInt32BE(pos + 8 + len) });
    pos += 12 + len;
  }
  return out;
}
const hasText = (buf, text) => Buffer.from(buf).includes(Buffer.from(text, 'latin1'));

// Arsiv okuyucu (uygulamadan bagimsiz): merkez dizinden { name, method, crc, size, data }
function unzip(buf) {
  const end = buf.length - 22;
  assert.equal(buf.readUInt32LE(end), 0x06054b50, 'bitis kaydi');
  const count = buf.readUInt16LE(end + 10);
  let pos = buf.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(pos), 0x02014b50, 'merkez dizin kaydi');
    const method = buf.readUInt16LE(pos + 10);
    const crc = buf.readUInt32LE(pos + 16);
    const size = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const offset = buf.readUInt32LE(pos + 42);
    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
    assert.equal(buf.readUInt32LE(offset), 0x04034b50, 'yerel baslik');
    const dataAt = offset + 30 + buf.readUInt16LE(offset + 26) + buf.readUInt16LE(offset + 28);
    out.push({ name, method, crc, size, packed: buf.readUInt32LE(pos + 20), data: buf.subarray(dataAt, dataAt + size) });
    pos += 46 + nameLen;
  }
  return out;
}

// Deneme arsivi: files [{ name, data, crc?, size?, method?, flags? }] (crc ve size verilirse basliga O yazilir)
function zipOf(files, { tail = Buffer.alloc(0) } = {}) {
  const now = Date.UTC(2026, 10, 15, 9, 0, 0);
  const metas = files.map((f) => ({ name: f.name, size: f.data.length, crc: f.crc ?? zipCrc32(f.data) }));
  const { entries } = zipLayout(metas);
  const parts = [];
  files.forEach((f, i) => {
    const h = zipLocalHeader(f.name, f.size ?? f.data.length, entries[i].crc, now);
    if (f.method !== undefined) h.writeUInt16LE(f.method, 8);
    if (f.flags !== undefined) h.writeUInt16LE(f.flags, 6);
    parts.push(h, f.data);
  });
  const centralAt = parts.reduce((n, p) => n + p.length, 0);
  parts.push(zipCentral(entries.map((e, i) => ({ ...e, size: files[i].size ?? e.size })), now, centralAt), tail);
  return Buffer.concat(parts);
}
const MID = (n) => `md_${String(n).padStart(16, 'a')}`;
// Gecerli manifest + dosyalar. items: [{ id, buf, mime, preview?, name? }], bulletins: [{ id, media, text }]
function archiveOf(items, bulletins, { manifestPatch = (m) => m, extra = [], mutate = (files) => files } = {}) {
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
  const media = items.map((it) => ({
    id: it.id, mime: it.mime || 'image/png', name: it.name || 'foto.png', bytes: it.buf.length, sha256: sha(it.buf), w: 8, h: 6,
    ...(it.preview ? { preview: { mime: 'image/webp', bytes: it.preview.length, sha256: sha(it.preview) } } : {}),
  }));
  const manifest = manifestPatch({
    format: ARCHIVE_FORMAT, version: ARCHIVE_VERSION, exportedAt: 1, app: 'Nomos', media,
    bulletins: bulletins.map((b) => ({ id: b.id, media: b.media, text: b.text !== false, createdAt: b.createdAt || 1000, updatedAt: b.updatedAt || 1000, visibility: b.visibility || { mode: 'public' } })),
  });
  const files = [{ name: MANIFEST_NAME, data: Buffer.from(JSON.stringify(manifest)) }];
  for (const it of items) {
    files.push({ name: `gorseller/${it.id}.${ext[it.mime || 'image/png']}`, data: it.buf });
    if (it.preview) files.push({ name: `kucuk/${it.id}.webp`, data: it.preview });
  }
  return zipOf(mutate([...files, ...extra]));
}

// ---------------------------------------------------------------- sunucu yardimcilari

async function withServer(opts, fn) {
  const dataDir = opts.dataDir || tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base, srv, dataDir,
    async http(method, url, body, { token } = {}) {
      const h = { Accept: 'application/json' };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      if (token) h.Authorization = `Bearer ${token}`;
      const res = await netFetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text, headers: res.headers };
    },
    async upload(sid, token, buf, { type = 'image/png', name = 'foto.png', size = '8,6', of = '', headers = {} } = {}) {
      const h = { 'Content-Type': type, 'X-Nomos-Media-Name': encodeURIComponent(name), 'X-Nomos-Media-Size': size, ...headers };
      if (token) h.Authorization = `Bearer ${token}`;
      if (of) h['X-Nomos-Media-Of'] = of;
      const res = await netFetch(`${base}/api/sessions/${sid}/media`, { method: 'POST', headers: h, body: buf });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text, headers: res.headers };
    },
    async media(sid, mid, token, { query = '' } = {}) {
      const res = await netFetch(`${base}/api/sessions/${sid}/media/${mid}${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const buf = Buffer.from(await res.arrayBuffer());
      return { status: res.status, buf, headers: res.headers };
    },
    // Gorsel yedegi indirme. Doner: { status, buf, headers, data }
    async archive(sid, token) {
      const res = await netFetch(`${base}/api/sessions/${sid}/media-archive`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const buf = Buffer.from(await res.arrayBuffer());
      let data = null;
      try { data = JSON.parse(buf.toString('utf8')); } catch { data = null; }
      return { status: res.status, buf, headers: res.headers, data };
    },
    // Gorsel yedegi yukleme (geri yukleme). Doner: { status, data, text }
    async restore(sid, token, buf, { type = 'application/zip', headers = {} } = {}) {
      const h = { 'Content-Type': type, ...headers };
      if (token) h.Authorization = `Bearer ${token}`;
      const res = await netFetch(`${base}/api/sessions/${sid}/media-archive`, { method: 'POST', headers: h, body: buf });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text, headers: res.headers };
    },
    connect(token) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, {
          auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true,
        });
        socks.push(sock);
        const c = { sock, msgs: [] };
        sock.onAny((event, data) => c.msgs.push({ event, data }));
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        c.ok = async (kind, payload) => {
          const r = await c.op(kind, payload);
          assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
          return r.data;
        };
        c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
        c.states = () => c.msgs.filter((m) => m.event === 'state').length;
        sock.once('state', () => resolve(c));
        sock.once('connect_error', reject);
      });
    },
  };
  try {
    await fn(api);
  } finally {
    for (const s of socks) { s.removeAllListeners(); s.disconnect(); }
    await srv.close();
    if (!opts.keepDir) fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function committee(api, name = 'Görsel Komitesi') {
  const created = await api.http('POST', '/api/sessions', { name, adminUsername: 'masa', adminPassword: ADMIN_PW });
  assert.equal(created.status, 201, created.text);
  const { sessionId: sid, code, token: adminToken } = created.data;
  const admin = await api.connect(adminToken);
  const pa = (await admin.ok('profile:create', { username: 'dela', password: DELEGE_PW, role: 'delegate' })).profile;
  const pb = (await admin.ok('profile:create', { username: 'delb', password: DELEGE_PW, role: 'delegate' })).profile;
  const po = (await admin.ok('profile:create', { username: 'gozcu', password: DELEGE_PW, role: 'observer' })).profile;
  const login = async (username, pw = DELEGE_PW, c = code) => {
    const r = await api.http('POST', '/api/login', { code: c, username, password: pw });
    assert.equal(r.status, 200, r.text);
    return r.data.token;
  };
  return {
    sid, code, admin, adminToken, pa, pb, po, login,
    tokA: await login('dela'), tokB: await login('delb'), tokO: await login('gozcu'),
  };
}

async function uploaded(api, c, buf, opts) {
  const r = await api.upload(c.sid, c.adminToken, buf, opts);
  assert.equal(r.status, 201, r.text);
  return r.data.media;
}

const mediaFilesOf = (api, sid) => {
  const dir = path.join(api.dataDir, 'media', sid);
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
};

// ================================================================ madde 9: yukleme suresi tavani

test('madde 9: NOMOS_MEDIA_UPLOAD_MAX_S okunur (30-600 sn); varsayilan 180 sn; gecersiz ya da aralik disi deger varsayilana doner', () => {
  assert.equal(MEDIA_UPLOAD_MAX_MS, 180 * 1000);
  assert.equal(mediaLimitsFromEnv({}).mediaUploadMaxMs, 180000);
  assert.equal(mediaLimitsFromEnv({ NOMOS_MEDIA_UPLOAD_MAX_S: '30' }).mediaUploadMaxMs, 30000);
  assert.equal(mediaLimitsFromEnv({ NOMOS_MEDIA_UPLOAD_MAX_S: '600' }).mediaUploadMaxMs, 600000);
  assert.equal(mediaLimitsFromEnv({ NOMOS_MEDIA_UPLOAD_MAX_S: ' 240 ' }).mediaUploadMaxMs, 240000);
  for (const bad of ['29', '601', '0', '-5', 'abc', '1e2', '90.5', '']) {
    assert.equal(mediaLimitsFromEnv({ NOMOS_MEDIA_UPLOAD_MAX_S: bad }).mediaUploadMaxMs, 180000, `"${bad}" varsayilana doner`);
  }
  // oteki iki sinir bundan etkilenmez
  assert.equal(mediaLimitsFromEnv({ NOMOS_MEDIA_UPLOAD_MAX_S: '60', NOMOS_MEDIA_MAX_MB: '2' }).mediaBytes, 2 * 1024 * 1024);
});

// Govdeyi damla damla yollar: her adimda tek bayt (bosta kurali hic tetiklenmez). Doner: { status, data, ms }
function drip(base, pathName, headers, { everyMs = 60, first = Buffer.alloc(0), maxMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(base + pathName);
    const started = Date.now();
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers });
    let timer = null;
    const stop = () => { clearInterval(timer); clearTimeout(guard); };
    const guard = setTimeout(() => { stop(); req.destroy(); reject(new Error('sunucu yuklemeyi kesmedi')); }, maxMs);
    req.on('response', (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        stop();
        req.destroy();
        let data = null;
        try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { data = null; }
        resolve({ status: res.statusCode, data, ms: Date.now() - started });
      });
    });
    req.on('error', (e) => { stop(); if (!req.destroyed) reject(e); });
    req.write(first);
    timer = setInterval(() => { if (!req.destroyed && !req.writableEnded) req.write(Buffer.from([1])); }, everyMs);
  });
}

test('madde 9: damla damla gelen govde bosta kuralini asar ama toplam sure dolunca 408 alir ve yuva bosalir', async () => {
  // bosta kurali 400 ms, damla 60 ms'de bir: bosta kurali hic tetiklenmez. Toplam tavan 700 ms.
  await withServer({ limits: { mediaIdleMs: 400, mediaUploadMaxMs: 700, mediaParallel: 1, mediaParallelPerSession: 1 } }, async (api) => {
    const c = await committee(api);
    const head = { Authorization: `Bearer ${c.adminToken}`, 'Content-Type': 'image/png', 'Content-Length': '200000' };
    const r = await drip(api.base, `/api/sessions/${c.sid}/media`, head, { first: png(8, 6, 1).subarray(0, 20) });
    assert.equal(r.status, 408, JSON.stringify(r.data));
    assert.ok(r.ms >= 600 && r.ms < 4000, `tavan civarinda kesildi: ${r.ms} ms`);
    assert.match(r.data.error, /zaman aşımına uğradı/);
    assert.match(r.data.errorEn, /timed out/);
    // yuva birakildi: tek yuvali sunucuda hemen ardindan gelen yukleme gecer; yarim dosya diske yazilmadi
    await wait(50);
    assert.deepEqual(mediaFilesOf(api, c.sid), []);
    const ok = await api.upload(c.sid, c.adminToken, png(8, 6, 2));
    assert.equal(ok.status, 201, ok.text);
  });
  // bosta kurali aynen: hic bayt gelmezse toplam tavandan cok once keser
  await withServer({ limits: { mediaIdleMs: 250, mediaUploadMaxMs: 60000 } }, async (api) => {
    const c = await committee(api);
    const head = { Authorization: `Bearer ${c.adminToken}`, 'Content-Type': 'image/png', 'Content-Length': '200000' };
    const r = await drip(api.base, `/api/sessions/${c.sid}/media`, head, { everyMs: 60000, first: png().subarray(0, 20) });
    assert.equal(r.status, 408);
    assert.ok(r.ms < 3000, `bosta kurali kesti: ${r.ms} ms`);
  });
});

test('madde 9: sure tavani normal yuklemeyi kesmez; govde bitince sayac durur', async () => {
  await withServer({ limits: { mediaUploadMaxMs: 300 } }, async (api) => {
    const c = await committee(api);
    const m = await uploaded(api, c, png(40, 40, 3));
    await wait(450); // tavan gectikten sonra da yanit ve dosya yerinde
    const got = await api.media(c.sid, m.id, c.adminToken);
    assert.equal(got.status, 200);
    assert.equal(sha(got.buf), sha(png(40, 40, 3)));
  });
});

// ================================================================ madde 8: fotograf ust bilgisi (saf islev)

test('madde 8: JPEG: Exif, XMP, IPTC, yorum ve uretici bolumleri cikar; JFIF ve ICC kalir; goruntu verisi bayt bayt ayni', () => {
  const src = fixture('foto-yon1.jpg');
  const before = jpegParts(src);
  assert.ok(before.segs.some((s) => s.marker === 0xe1 && hasText(s.data, 'Exif')), 'deneme dosyasinda Exif var');
  for (const text of ['NomosCam', 'Deneme Model 7', 'GPSLatitude', 'Istanbul', 'cekim: liman', 'GoPro']) assert.ok(hasText(src, text), `kaynakta "${text}"`);
  const r = stripMetadata(src);
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.equal(r.type, 'jpeg');
  assert.equal(r.orientation, 1);
  const out = Buffer.from(r.bytes);
  const after = jpegParts(out);
  // goruntu verisi (SOS'tan sona) ve kalan bolumler bayt bayt ayni; yeniden sikistirma yok
  assert.equal(sha(out.subarray(after.sos)), sha(src.subarray(before.sos)), 'SOS sonrasi ayni');
  assert.deepEqual(after.segs.map((s) => s.marker.toString(16)), before.segs.filter((s) => ![0xe1, 0xed, 0xfe, 0xe6].includes(s.marker)).map((s) => s.marker.toString(16)));
  const keptBefore = before.segs.filter((s) => ![0xe1, 0xed, 0xfe, 0xe6].includes(s.marker));
  after.segs.forEach((s, i) => assert.equal(sha(s.raw), sha(keptBefore[i].raw), `bolum ${i} ayni`));
  assert.ok(after.segs.some((s) => s.marker === 0xe0 && hasText(s.data, 'JFIF')), 'JFIF kaldi');
  assert.ok(after.segs.some((s) => s.marker === 0xe2 && hasText(s.data, 'ICC_PROFILE')), 'ICC profili kaldi');
  assert.equal(after.segs.some((s) => s.marker === 0xe1), false, 'yon 1: Exif bolumu hic kalmaz');
  for (const text of ['Exif', 'NomosCam', 'Deneme Model 7', 'GPS', 'xmpmeta', 'Istanbul', 'Photoshop', 'cekim', 'GoPro', '2026:11:14']) {
    assert.equal(hasText(out, text), false, `ciktida "${text}" yok`);
  }
  assert.ok(out.length < src.length);
  assert.equal(sniffImage(out), 'image/jpeg', 'cikti gecerli JPEG basiyla baslar');
  assert.equal(out[out.length - 2], 0xff);
  assert.equal(out[out.length - 1], 0xd9);
  // ikinci gecis hicbir sey bulmaz: ayni nesne doner
  const again = stripMetadata(r.bytes);
  assert.equal(again.changed, false);
  assert.equal(again.bytes, r.bytes);
  assert.equal(isMetadataFree(src), false);
  assert.equal(isMetadataFree(out), true);
});

test('madde 8: JPEG yon bilgisi: Orientation 6 ise yalniz o etiketi tasiyan 36 baytlik Exif kalir (gorsel yan donmez), GPS gider', () => {
  const src = fixture('foto-yon6.jpg');
  const r = stripMetadata(src);
  assert.equal(r.orientation, 6);
  const out = Buffer.from(r.bytes);
  const after = jpegParts(out);
  const exif = after.segs.filter((s) => s.marker === 0xe1);
  assert.equal(exif.length, 1, 'tek Exif bolumu');
  assert.equal(exif[0].raw.length, 36);
  assert.equal(exif[0].data.toString('latin1', 0, 6), 'Exif\0\0');
  assert.equal(tiffOrientation(exif[0].data, 6, exif[0].data.length), 6, 'yon etiketi okunur');
  // TIFF'te tek kayit var: 0x0112
  assert.equal(exif[0].data.readUInt16BE(6 + 8), 1, 'dizinde tek kayit');
  assert.equal(exif[0].data.readUInt16BE(6 + 10), 0x0112);
  for (const text of ['NomosCam', 'GPS', 'xmpmeta', 'Istanbul', 'GoPro']) assert.equal(hasText(out, text), false, `ciktida "${text}" yok`);
  assert.equal(sha(out.subarray(after.sos)), sha(src.subarray(jpegParts(src).sos)));
  // Exif bolumu ilk bolumlerin arasinda, eski yerinde (APP0'dan sonra)
  assert.deepEqual(after.segs.slice(0, 2).map((s) => s.marker), [0xe0, 0xe1]);
  assert.equal(stripMetadata(out).changed, false, 'ayiklanmis dosya yeniden ayiklanmaz (yalniz yon etiketi temiz sayilir)');
  assert.equal(isMetadataFree(out), true);
});

test('madde 8: asamali (cok taramali) JPEG: taramalar aynen kalir, EOI sonrasindaki ek (hareketli fotograf verisi) atilir', () => {
  const src = fixture('foto-asamali.jpg');
  const trailer = Buffer.from('\0\0MotionPhoto_Data-GPS-41.0,28.9', 'latin1');
  assert.ok(src.subarray(src.length - trailer.length).equals(trailer), 'deneme dosyasinin sonunda ek var');
  const r = stripMetadata(src);
  assert.equal(r.ok, true);
  assert.equal(r.orientation, 3);
  const out = Buffer.from(r.bytes);
  const sosIn = jpegParts(src).sos;
  const sosOut = jpegParts(out).sos;
  const scans = src.subarray(sosIn, src.length - trailer.length);
  assert.ok(scans.subarray(4).includes(Buffer.from([0xff, 0xda])), 'birden cok tarama (SOS) var');
  assert.equal(sha(out.subarray(sosOut)), sha(scans), 'butun taramalar EOI dahil ayni');
  assert.equal(hasText(out, 'MotionPhoto'), false);
  assert.equal(out.readUInt16BE(out.length - 2), 0xffd9);
});

test('madde 8: PNG: eXIf, tEXt, zTXt, iTXt cikar; kalan parcalar sirasiyla ve CRC\'leriyle ayni; yon icin kucuk eXIf kalir', () => {
  const src = fixture('foto-yon6.png');
  const before = pngChunks(src);
  assert.ok(before.some((c) => c.type === 'eXIf') && before.some((c) => c.type === 'tEXt') && before.some((c) => c.type === 'iTXt') && before.some((c) => c.type === 'zTXt'), before.map((c) => c.type).join(','));
  const r = stripMetadata(src);
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.equal(r.type, 'png');
  assert.equal(r.orientation, 6);
  const out = Buffer.from(r.bytes);
  const after = pngChunks(out);
  assert.ok(after.every((c) => c.crcOk), 'her parcanin CRC\'si dogru');
  assert.deepEqual(after.map((c) => c.type), before.map((c) => c.type).filter((t) => !['tEXt', 'zTXt', 'iTXt', 'tIME'].includes(t)), 'sira korunur');
  for (const type of ['IHDR', 'iCCP', 'IDAT', 'IEND']) {
    assert.deepEqual(after.filter((c) => c.type === type).map((c) => sha(c.raw)), before.filter((c) => c.type === type).map((c) => sha(c.raw)), `${type} bayt bayt ayni`);
  }
  const exif = after.find((c) => c.type === 'eXIf');
  assert.equal(exif.data.length, 26);
  assert.equal(tiffOrientation(exif.data), 6);
  for (const text of ['NomosCam', 'GPS', 'xmpmeta', 'Software', 'liman']) assert.equal(hasText(out, text), false, `ciktida "${text}" yok`);
  assert.equal(sniffImage(out), 'image/png');
  assert.equal(isMetadataFree(out), true);
  // ust bilgisi olmayan PNG: ayni nesne, degisiklik yok
  const plain = fixture('duz.png');
  const p = stripMetadata(plain);
  assert.equal(p.ok, true);
  assert.equal(p.changed, false);
  assert.equal(p.bytes, plain);
});

test('madde 8: WebP ve GIF\'e dokunulmaz; bozuk ya da yarim dosya oldugu gibi kalir (ok false); crc32 zlib ile ayni', () => {
  for (const buf of [webpLike(64), gifLike(64), Buffer.from('<svg/>'), Buffer.alloc(0)]) {
    const r = stripMetadata(buf);
    assert.equal(r.ok, false);
    assert.equal(r.changed, false);
    assert.equal(r.bytes, buf);
    assert.equal(isMetadataFree(buf), false);
  }
  const jpg = fixture('foto-yon1.jpg');
  for (const cut of [3, 10, 40, 300]) {
    const half = jpg.subarray(0, cut);
    const r = stripMetadata(half);
    assert.equal(r.ok, false, `ilk ${cut} bayt`);
    assert.equal(r.bytes, half);
  }
  const pngHalf = fixture('foto-yon6.png').subarray(0, 100);
  assert.equal(stripMetadata(pngHalf).ok, false);
  // ArrayBuffer ve Uint8Array girdisi (tarayici)
  const ab = jpg.buffer.slice(jpg.byteOffset, jpg.byteOffset + jpg.length);
  assert.equal(sha(Buffer.from(stripMetadata(ab).bytes)), sha(Buffer.from(stripMetadata(jpg).bytes)));
  for (const s of ['', 'a', 'Nomos gorsel yedegi', 'x'.repeat(5000)]) assert.equal(crc32(Buffer.from(s)), zlib.crc32(Buffer.from(s)) >>> 0);
  assert.equal(crc32(Buffer.from('Map'), crc32(Buffer.from('Nomos '))), zlib.crc32(Buffer.from('Nomos')) >>> 0, 'parca parca');
});

test('madde 8 (sunucu): clean isareti yalniz yukleyen soylediyse VE dosyada ust bilgi kalmadiysa yazilir; delegeye de gider, eski kayit bicimi degismez', async () => {
  assert.deepEqual(normalizeMedia({ id: MID(1), mime: 'image/png', bytes: 5, name: 'a.png', w: 1, h: 1 }), { id: MID(1), mime: 'image/png', bytes: 5, name: 'a.png', w: 1, h: 1 }, 'alan yoksa yazilmaz');
  assert.equal(normalizeMedia({ id: MID(1), mime: 'image/png', bytes: 5, name: 'a.png', clean: true }).clean, true);
  assert.equal('clean' in normalizeMedia({ id: MID(1), mime: 'image/png', bytes: 5, name: 'a.png', clean: 'evet' }), false);
  await withServer({}, async (api) => {
    const c = await committee(api);
    const raw = fixture('foto-yon6.jpg');
    const stripped = Buffer.from(stripMetadata(raw).bytes);
    const flag = { 'X-Nomos-Media-Clean': '1' };
    const a = await uploaded(api, c, stripped, { type: 'image/jpeg', name: 'temiz.jpg', headers: flag });
    assert.equal(a.clean, true);
    // soze guvenilmez: ust bilgisi duran dosya "sildim" basligiyla gelse de isaret almaz
    const b = await uploaded(api, c, raw, { type: 'image/jpeg', name: 'ham.jpg', headers: flag });
    assert.equal('clean' in b, false);
    // baslik yoksa (kutu kapali) temiz dosya da isaret almaz: yanit SPEC-v11'deki ile ayni alanlar
    const plain = await uploaded(api, c, png(8, 6, 4), { name: 'duz.png' });
    assert.deepEqual(Object.keys(plain).sort(), ['bytes', 'h', 'id', 'mime', 'name', 'w']);
    assert.equal(sha(fs.readFileSync(path.join(api.dataDir, 'media', c.sid, b.id))), sha(raw), 'kutu kapaliyken dosya bayt bayt ayni saklanir');
    const made = await c.admin.ok('bulletin:add', { text: 'Liman', visibility: { mode: 'public' }, media: [a.id, b.id] });
    assert.deepEqual(made.bulletin.media.map((m) => m.clean === true), [true, false]);
    const dview = viewOfBulletin(c.pa, made.bulletin);
    assert.equal(dview.media[0].clean, true);
    assert.equal('visibility' in dview, false, 'delege kopyasinda gorunurluk yok');
    const got = await api.media(c.sid, a.id, c.tokA, { query: '?dl=1' });
    assert.equal(sha(got.buf), sha(stripped), 'delege ayiklanmis dosyayi indirir');
    assert.equal(hasText(got.buf, 'GPS'), false);
  });
});

// ================================================================ madde 7: gorsel yedegi (arsiv bicimi, saf)

test('madde 7: arsiv yazici: sikistirmasiz ZIP; yerel baslik, merkez dizin ve bitis kaydi tutarli; 4 GB ustu acik hata', () => {
  const a = Buffer.from('birinci dosya');
  const b = png(4, 4, 2);
  const zip = zipOf([{ name: 'manifest.json', data: a }, { name: 'gorseller/x.png', data: b }]);
  const got = unzip(zip);
  assert.deepEqual(got.map((e) => [e.name, e.method, e.size, e.packed]), [['manifest.json', 0, a.length, a.length], ['gorseller/x.png', 0, b.length, b.length]]);
  assert.equal(sha(got[1].data), sha(b));
  assert.equal(got[1].crc, zlib.crc32(b) >>> 0);
  assert.equal(zipLayout([{ name: 'a', size: 5, crc: 1 }, { name: 'bb', size: 7, crc: 2 }]).total, (30 + 1 + 5) + (30 + 2 + 7) + (46 + 1) + (46 + 2) + 22);
  // 4 GB siniri: 300 MB'lik komite tavaniyla pratikte asilmaz; asilirsa iki dilli acik hata (yarim arsiv yazilmaz)
  assert.throws(() => zipLayout([{ name: 'a', size: 0xfffffff0, crc: 0 }, { name: 'b', size: 64, crc: 0 }]), (e) => {
    assert.ok(e instanceof ArchiveError);
    assert.equal(e.status, 413);
    assert.match(e.message, /4 GB/);
    assert.match(e.messageEn, /4 GB/);
    return true;
  });
  assert.throws(() => zipLayout(Array.from({ length: 70000 }, (_, i) => ({ name: `f${i}`, size: 1, crc: 0 }))), ArchiveError);
});

test('madde 7: manifest dogrulamasi: kimlik deseni, tur listesi, ozet, sinirlar, tekrar ve bulten baglari', () => {
  const lim = { mediaBytes: 5000, mediaPreviewBytes: 600, mediaFiles: 10 };
  const good = () => ({
    format: ARCHIVE_FORMAT, version: 1, media: [{ id: MID(1), mime: 'image/png', name: 'a.png', bytes: 100, sha256: 'a'.repeat(64), w: 8, h: 6 }],
    bulletins: [{ id: 'b_abcdef12', media: [MID(1)], text: false, createdAt: 5, updatedAt: 6, visibility: { mode: 'custom', allowedProfiles: ['p_aaaaaaaa'], allowedGroups: [] } }],
  });
  const parse = (doc) => parseManifest(Buffer.from(JSON.stringify(doc)), lim);
  const ok = parse(good());
  assert.equal(ok.media.get(MID(1)).bytes, 100);
  assert.deepEqual(ok.bulletins[0], { id: 'b_abcdef12', media: [MID(1)], text: false, createdAt: 5, updatedAt: 6, visibility: { mode: 'custom', isPublic: false, allowedProfiles: ['p_aaaaaaaa'], allowedGroups: [] } });
  const bad = (patch, re = /listesi geçersiz|bozuk|sınırından büyük|sürümü/) => {
    const doc = good();
    patch(doc);
    assert.throws(() => parse(doc), (e) => e instanceof ArchiveError && re.test(e.message) && !!e.messageEn, JSON.stringify(doc).slice(0, 120));
  };
  for (const id of ['../../etc/passwd', 'md_../x', 'MD_AAAAAAAAAAAAAAAA', 'md_kisa', 'x'.repeat(40), '', 7, null]) bad((d) => { d.media[0].id = id; d.bulletins[0].media = [id]; });
  bad((d) => { d.media[0].mime = 'image/svg+xml'; });
  bad((d) => { d.media[0].mime = 'text/html'; });
  bad((d) => { d.media[0].sha256 = 'z'.repeat(64); });
  bad((d) => { d.media[0].bytes = 0; });
  bad((d) => { d.media[0].bytes = 1.5; });
  bad((d) => { d.media[0].bytes = 5001; }, /sınırından büyük/);
  bad((d) => { d.media[0].preview = { mime: 'image/webp', bytes: 601, sha256: 'b'.repeat(64) }; }, /sınırından büyük/);
  bad((d) => { d.media.push({ ...d.media[0] }); });
  bad((d) => { d.media = Array.from({ length: 11 }, (_, i) => ({ ...d.media[0], id: MID(i + 1) })); });
  bad((d) => { d.bulletins[0].media = [MID(2)]; });
  bad((d) => { d.bulletins[0].media = []; });
  bad((d) => { d.bulletins[0].id = '../b'; });
  bad((d) => { d.bulletins.push({ ...d.bulletins[0], id: 'b_ikinci12' }); });
  bad((d) => { d.format = 'zorby-map-project'; }, /bozuk/);
  bad((d) => { d.version = 2; }, /sürümü/);
  bad((d) => { delete d.media; });
  assert.throws(() => parseManifest(Buffer.from('{bozuk json'), lim), ArchiveError);
  // gorunurluk her zaman normallestirilir; bilinmeyen kip Kriz Masasina iner
  const odd = good();
  odd.bulletins[0].visibility = { mode: 'herkes' };
  assert.equal(parse(odd).bulletins[0].visibility.mode, 'admin');
});

// ================================================================ madde 7: gidis donus (sunucu)

async function exportProject(api, c) {
  const r = await api.http('GET', `/api/sessions/${c.sid}/export`, undefined, { token: c.adminToken });
  assert.equal(r.status, 200, r.text);
  return r.data;
}

test('madde 7 gidis donus: disa aktar, yeni komiteye ice aktar, gorsel yedegini yukle: gorseller GET ile gelir ve sha256 ozetleri esit', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api);
    const bufA = Buffer.concat([png(64, 48, 1), Buffer.alloc(0)]);
    const bufB = Buffer.from(stripMetadata(fixture('foto-yon6.jpg')).bytes);
    const bufC = png(20, 20, 3);
    const small = webpLike(120);
    const a = await uploaded(api, c, bufA, { name: 'Liman Fotoğrafı.png', size: '64,48' });
    const pv = await api.upload(c.sid, c.adminToken, small, { type: 'image/webp', of: a.id });
    assert.equal(pv.status, 201, pv.text);
    const b = await uploaded(api, c, bufB, { type: 'image/jpeg', name: 'iskele.jpg', size: '32,48', headers: { 'X-Nomos-Media-Clean': '1' } });
    const cc = await uploaded(api, c, bufC, { name: 'kroki.png', size: '20,20' });
    const orphan = await uploaded(api, c, png(5, 5, 9), { name: 'yayinlanmadi.png' });
    const b1 = (await c.admin.ok('bulletin:add', { text: 'Limanda hareketlilik', visibility: { mode: 'public' }, media: [a.id, b.id] })).bulletin;
    const b2 = (await c.admin.ok('bulletin:add', { text: '', visibility: { mode: 'custom', allowedProfiles: [c.pa.id], allowedGroups: [] }, media: [cc.id] })).bulletin;
    await wait(5); // ayri zaman damgasi: geri kurulan bulten zamanina gore yerine girer
    await c.admin.ok('bulletin:add', { text: 'Yalnız not', visibility: { mode: 'public' } });

    // ---- indirme
    const ar = await api.archive(c.sid, c.adminToken);
    assert.equal(ar.status, 200);
    assert.equal(ar.headers.get('content-type'), 'application/zip');
    assert.equal(Number(ar.headers.get('content-length')), ar.buf.length, 'boyut bastan bildirilir');
    assert.equal(ar.headers.get('cache-control'), 'no-store');
    assert.equal(ar.headers.get('x-content-type-options'), 'nosniff');
    assert.match(ar.headers.get('content-disposition'), /^attachment; filename="zorby-map-gorseller\.zip"$/);
    const files = unzip(ar.buf);
    assert.equal(files[0].name, 'manifest.json', 'manifest ilk dosya');
    assert.ok(files.every((f) => f.method === 0 && f.size === f.packed), 'sikistirma yok');
    assert.deepEqual(files.map((f) => f.name).slice(1).sort(), [
      `gorseller/${a.id}.png`, `gorseller/${b.id}.jpg`, `gorseller/${cc.id}.png`, `kucuk/${a.id}.webp`,
    ].sort(), 'yalniz bultene bagli gorseller ve kucuk gorunumler (yayinlanmamis yukleme yok)');
    assert.ok(files.every((f) => (zlib.crc32(f.data) >>> 0) === f.crc), 'CRC32');
    const manifest = JSON.parse(files[0].data.toString('utf8'));
    assert.equal(manifest.format, 'zorby-map-media');
    assert.equal(manifest.version, 1);
    assert.deepEqual(manifest.media.map((m) => [m.id, m.mime, m.name, m.bytes, m.sha256]), [
      [a.id, 'image/png', 'Liman Fotoğrafı.png', bufA.length, sha(bufA)],
      [b.id, 'image/jpeg', 'iskele.jpg', bufB.length, sha(bufB)],
      [cc.id, 'image/png', 'kroki.png', bufC.length, sha(bufC)],
    ]);
    assert.deepEqual(manifest.media[0].preview, { mime: 'image/webp', bytes: small.length, sha256: sha(small) });
    assert.equal(manifest.media[1].clean, true);
    assert.deepEqual(manifest.bulletins.map((x) => [x.id, x.media, x.text]), [[b1.id, [a.id, b.id], true], [b2.id, [cc.id], false]]);
    assert.equal(JSON.stringify(manifest).includes('Limanda hareketlilik'), false, 'bultenin notu yedekte durmaz');
    assert.equal(JSON.stringify(manifest).includes(orphan.id), false);
    assert.equal(sha(files.find((f) => f.name === `gorseller/${b.id}.jpg`).data), sha(bufB));

    // ---- yeni komite: proje dosyasindan
    const project = await exportProject(api, c);
    const imp = await api.http('POST', '/api/sessions/import', { project });
    assert.equal(imp.status, 201, imp.text);
    const sid2 = imp.data.sessionId;
    assert.notEqual(sid2, c.sid);
    const login2 = async (username, pw) => {
      const r = await api.http('POST', '/api/login', { code: imp.data.code, username, password: pw });
      assert.equal(r.status, 200, r.text);
      return r.data.token;
    };
    const admin2 = await login2('masa', ADMIN_PW);
    const tokA2 = await login2('dela', DELEGE_PW);
    const tokB2 = await login2('delb', DELEGE_PW);
    // yedek verilmeden: bugunku davranis (media alani yok, yalniz gorselden olusan bulten dusmus)
    const s2 = api.srv.db.get(sid2);
    assert.deepEqual(s2.bulletins.map((x) => x.text), ['Limanda hareketlilik', 'Yalnız not']);
    assert.equal(s2.bulletins.some((x) => 'media' in x), false);
    assert.equal((await api.media(sid2, a.id, admin2)).status, 404);
    const delegate2 = await api.connect(tokA2);
    const statesBefore = delegate2.states();

    // ---- geri yukleme
    const rs = await api.restore(sid2, admin2, ar.buf);
    assert.equal(rs.status, 200, rs.text);
    assert.deepEqual(rs.data, { ok: true, restored: 3, bulletins: 2, created: 1, already: 0, skipped: 0 });
    const after = api.srv.db.get(sid2).bulletins;
    assert.deepEqual(after.map((x) => [x.id, x.text, (x.media || []).map((m) => m.id)]), [
      [b1.id, 'Limanda hareketlilik', [a.id, b.id]],
      [b2.id, '', [cc.id]],
      [after[2].id, 'Yalnız not', []],
    ], 'baglar ve sira geri geldi; yalniz gorselden olusan bulten yerinde');
    const r1 = after[0];
    assert.equal(r1.updatedAt, b1.updatedAt, 'var olan bulten "duzenlendi" olmaz');
    assert.deepEqual(r1.media[0], { ...a, preview: { bytes: small.length, mime: 'image/webp' } });
    assert.equal(r1.media[1].clean, true, 'clean isareti sunucu yeniden dogrulayinca korunur');
    assert.deepEqual(after[1].visibility, { mode: 'custom', isPublic: false, allowedProfiles: [c.pa.id], allowedGroups: [] }, 'gorunurluk yedekten');
    assert.equal(after[1].createdAt, b2.createdAt);
    // gorseller GET ile gelir, ozetler esit (Kriz Masasi ve delege)
    for (const [m, buf] of [[a, bufA], [b, bufB], [cc, bufC]]) {
      const got = await api.media(sid2, m.id, admin2);
      assert.equal(got.status, 200);
      assert.equal(sha(got.buf), sha(buf), `${m.name} ozeti esit`);
    }
    assert.equal(sha((await api.media(sid2, a.id, tokA2, { query: '?v=p' })).buf), sha(small), 'kucuk gorunum de geri geldi');
    assert.equal(sha((await api.media(sid2, b.id, tokB2, { query: '?dl=1' })).buf), sha(bufB));
    // gorunurluk suzmesi aynen: secili taraflar bulteninin gorselini listede olmayan delege alamaz
    assert.equal((await api.media(sid2, cc.id, tokA2)).status, 200);
    assert.equal((await api.media(sid2, cc.id, tokB2)).status, 404);
    // bagli delegeye yeni durum gider; gorunurluk alani gitmez
    await wait(150);
    assert.ok(delegate2.states() > statesBefore, 'delege yeni durumu aldi');
    const dv = delegate2.state().bulletins;
    assert.deepEqual(dv.map((x) => (x.media || []).length), [2, 1, 0]);
    assert.equal(dv.some((x) => 'visibility' in x), false);
    assert.equal(JSON.stringify(delegate2.state()).includes('sha256'), false);
    // diskte: yeni komitenin klasorunde, gecici dosya kalmadi
    const names = mediaFilesOf(api, sid2);
    assert.ok(names.includes(a.id) && names.includes(`${a.id}.p`) && names.includes(b.id) && names.includes(cc.id), names.join(','));
    assert.equal(names.some((n) => n.endsWith('.tmp')), false);
    // ikinci kez yuklemek zararsiz: hepsi zaten yerinde
    const again = await api.restore(sid2, admin2, ar.buf);
    assert.deepEqual(again.data, { ok: true, restored: 0, bulletins: 0, created: 0, already: 3, skipped: 0 });
    // asil komiteye yuklemek de zararsiz
    const same = await api.restore(c.sid, c.adminToken, ar.buf);
    assert.deepEqual(same.data, { ok: true, restored: 0, bulletins: 0, created: 0, already: 3, skipped: 0 });
    // yeni komitenin kendi yedegi de ayni gorselleri tasir (ikinci tasima)
    const ar2 = await api.archive(sid2, admin2);
    assert.deepEqual(JSON.parse(unzip(ar2.buf)[0].data.toString('utf8')).media.map((m) => m.sha256), manifest.media.map((m) => m.sha256));
  });
});

test('SPEC-v40 5 (S-2): gorsel yedegi yalniz Kriz Masasinin gordugu bulteni geri getirdiyse delegeye hicbir ileti gitmez', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api);
    const a = await uploaded(api, c, png(12, 12, 4), { name: 'gizli.png', size: '12,12' });
    const b = (await c.admin.ok('bulletin:add', { text: '', visibility: { mode: 'admin' }, media: [a.id] })).bulletin;
    const ar = await api.archive(c.sid, c.adminToken);
    const delegate = await api.connect(c.tokA);
    await c.admin.ok('bulletin:delete', { id: b.id });
    const n = delegate.msgs.length;
    const rs = await api.restore(c.sid, c.adminToken, ar.buf);
    assert.equal(rs.data.created, 1, rs.text);
    await delegate.op('test:bariyer');
    assert.deepEqual(delegate.msgs.slice(n).map((m) => m.event), []);
  });
});

test('madde 7: ilgisiz komiteye yuklenen yedek: notu olan bultenin gorselleri atlanir, yalniz gorselden olusan bulten kurulur; taraf listesi temizlenir; yedegi olmayan komite 404', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api);
    const none = await api.archive(c.sid, c.adminToken);
    assert.equal(none.status, 404);
    assert.match(none.data.error, /yedeklenecek bülten görseli yok/);
    assert.ok(none.data.errorEn);
    const zip = archiveOf([{ id: MID(1), buf: png(8, 6, 1) }, { id: MID(2), buf: png(8, 6, 2) }], [
      { id: 'b_notlubulten', media: [MID(1)], text: true },
      { id: 'b_gorselbulten', media: [MID(2)], text: false, createdAt: 5000, updatedAt: 6000, visibility: { mode: 'custom', allowedProfiles: ['p_yabanci1', c.pb.id], allowedGroups: ['g_yabanci1'] } },
    ]);
    const r = await api.restore(c.sid, c.adminToken, zip);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.data, { ok: true, restored: 1, bulletins: 1, created: 1, already: 0, skipped: 1 });
    const s = api.srv.db.get(c.sid);
    assert.deepEqual(s.bulletins.map((b) => [b.id, b.text, b.createdAt, b.updatedAt, b.media.map((m) => m.id)]), [['b_gorselbulten', '', 5000, 6000, [MID(2)]]]);
    assert.deepEqual(s.bulletins[0].visibility, { mode: 'custom', isPublic: false, allowedProfiles: [c.pb.id], allowedGroups: [] }, 'bu komitede olmayan taraf ve grup listeden duser');
    assert.deepEqual(mediaFilesOf(api, c.sid), [MID(2), `${MID(2)}.m`], 'atlanan gorsel diske yazilmadi');
    assert.equal((await api.media(c.sid, MID(2), c.tokB)).status, 200);
    assert.equal((await api.media(c.sid, MID(2), c.tokA)).status, 404);
  });
});

// ================================================================ madde 7: bozuk arsiv retleri

test('madde 7 ret: yanlis CRC, tutmayan sha256, manifest disi dosya, yol disi ad, kimlik deseni disi ad, fazla boyut, HTML icerik, sikistirma, yarim dosya', async () => {
  await withServer({ limits: { mediaBytes: 4096, mediaPreviewBytes: 600, mediaTotalBytes: 9000 } }, async (api) => {
    const c = await committee(api);
    const img = png(8, 6, 1);
    const one = [{ id: MID(1), buf: img }];
    const bl = [{ id: 'b_gorselbulten', media: [MID(1)], text: false }];
    const html = Buffer.from('<!doctype html><html><script>alert(document.cookie)</script></html>');
    const cases = [
      ['yanlis CRC', archiveOf(one, bl, { mutate: (f) => { f[1] = { ...f[1], crc: 0x12345678 }; return f; } }), 400, /özeti tutmuyor/],
      ['manifest CRC', archiveOf(one, bl, { mutate: (f) => { f[0] = { ...f[0], crc: 1 }; return f; } }), 400, /özeti tutmuyor/],
      ['tutmayan sha256', archiveOf(one, bl, { manifestPatch: (m) => { m.media[0].sha256 = sha(Buffer.from('baska')); return m; } }), 400, /özeti tutmuyor/],
      ['icerik degismis', archiveOf(one, bl, { mutate: (f) => { f[1] = { ...f[1], data: png(8, 6, 2).subarray(0, img.length) }; return f; } }), 400, /özeti tutmuyor|görsel değil/],
      ['manifest disi dosya', archiveOf(one, bl, { extra: [{ name: `gorseller/${MID(9)}.png`, data: png(8, 6, 9) }] }), 400, /listede olmayan/],
      ['yol disi ad', archiveOf(one, bl, { extra: [{ name: '../../evil.png', data: png(8, 6, 9) }] }), 400, /listede olmayan/],
      ['mutlak ad', archiveOf(one, bl, { extra: [{ name: 'C:/Windows/x.png', data: png(8, 6, 9) }] }), 400, /listede olmayan/],
      ['ayni ad iki kez', archiveOf(one, bl, { extra: [{ name: `gorseller/${MID(1)}.png`, data: img }] }), 400, /listede olmayan/],
      ['uzantisi baska', archiveOf(one, bl, { mutate: (f) => { f[1] = { ...f[1], name: `gorseller/${MID(1)}.html` }; return f; } }), 400, /listede olmayan/],
      ['kimlik deseni disi', archiveOf([{ id: '../../../x', buf: img }], [{ id: 'b_gorselbulten', media: ['../../../x'], text: false }]), 400, /listesi geçersiz/],
      ['buyuk gorsel (manifest)', archiveOf([{ id: MID(1), buf: Buffer.concat([img, Buffer.alloc(5000)]) }], bl), 413, /sınırından büyük/],
      ['boyut alani yalan', archiveOf(one, bl, { mutate: (f) => { f[1] = { ...f[1], size: 0xfffffff0 }; return f; } }), 400, /özeti tutmuyor|bozuk/],
      ['HTML icerik', archiveOf([{ id: MID(1), buf: html }], bl), 400, /görsel değil/],
      ['GIF imzali HTML', archiveOf([{ id: MID(1), buf: Buffer.from('GIF89a<html><script>alert(1)</script></html>'), mime: 'image/gif' }], bl), 400, /görsel değil/],
      ['tur uyusmuyor', archiveOf([{ id: MID(1), buf: img, mime: 'image/jpeg' }], bl), 400, /görsel değil/],
      ['sikistirilmis', archiveOf(one, bl, { mutate: (f) => { f[1] = { ...f[1], method: 8 }; return f; } }), 400, /bozuk/],
      ['veri tanimlayici', archiveOf(one, bl, { mutate: (f) => { f[1] = { ...f[1], flags: 0x0808 }; return f; } }), 400, /bozuk/],
      ['sifreli', archiveOf(one, bl, { mutate: (f) => { f[1] = { ...f[1], flags: 0x0801 }; return f; } }), 400, /bozuk/],
      ['eksik gorsel', archiveOf(one, bl, { mutate: (f) => f.slice(0, 1) }), 400, /eksik/],
      ['manifest ilk degil', archiveOf(one, bl, { mutate: (f) => [f[1], f[0]] }), 400, /bozuk/],
      ['sonda ek', Buffer.concat([archiveOf(one, bl), Buffer.from('ek veri')]), 400, /bozuk/],
      ['yarim', archiveOf(one, bl).subarray(0, 120), 400, /bozuk/],
      ['zip degil', Buffer.concat([Buffer.from('PK'), crypto.randomBytes(300)]), 400, /bozuk/],
      ['baska format', archiveOf(one, bl, { manifestPatch: (m) => ({ ...m, format: 'baska' }) }), 400, /bozuk/],
      ['yeni surum', archiveOf(one, bl, { manifestPatch: (m) => ({ ...m, version: 2 }) }), 400, /sürümü/],
    ];
    for (const [label, zip, status, re] of cases) {
      const r = await api.restore(c.sid, c.adminToken, zip);
      assert.equal(r.status, status, `${label}: ${r.text}`);
      assert.match(r.data.error, re, label);
      assert.ok(r.data.errorEn && r.data.errorEn !== r.data.error, `${label}: iki dilli hata`);
    }
    // hicbiri iz birakmadi: gorsel dosyasi da gecici dosya da yok, bulten yok
    assert.deepEqual(mediaFilesOf(api, c.sid), []);
    assert.equal(api.srv.db.get(c.sid).bulletins, undefined);
    // govde okunmadan retler: tur, sikistirma basligi, bildirilen boyut
    assert.equal((await api.restore(c.sid, c.adminToken, archiveOf(one, bl), { type: 'application/octet-stream' })).status, 415);
    assert.equal((await api.restore(c.sid, c.adminToken, archiveOf(one, bl), { type: 'image/png' })).status, 415);
    assert.equal((await api.restore(c.sid, c.adminToken, zlib.gzipSync(archiveOf(one, bl)), { headers: { 'Content-Encoding': 'gzip' } })).status, 415);
    const huge = await new Promise((resolve, reject) => {
      const u = new URL(`${api.base}/api/sessions/${c.sid}/media-archive`);
      const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { Authorization: `Bearer ${c.adminToken}`, 'Content-Type': 'application/zip', 'Content-Length': String(50 * 1024 * 1024) } });
      req.on('response', (res) => { res.resume(); res.on('end', () => { req.destroy(); resolve(res.statusCode); }); });
      req.on('error', reject);
      req.flushHeaders();
    });
    assert.equal(huge, 413, 'komite tavanindan buyuk bildirilen govde okunmadan reddedilir');
    // komite tavani: gecerli ama sigmayan arsiv 507 ve yine iz yok
    const many = [1, 2, 3].map((n) => ({ id: MID(n), buf: Buffer.concat([png(8, 6, n), Buffer.alloc(3500, n)]) }));
    const full = await api.restore(c.sid, c.adminToken, archiveOf(many, many.map((m, i) => ({ id: `b_gorsel${i}aaaa`, media: [m.id], text: false }))));
    assert.equal(full.status, 507, full.text);
    assert.match(full.data.error, /görsel alanı doldu/);
    assert.deepEqual(mediaFilesOf(api, c.sid), []);
    // ayni sunucu gecerli arsivi kabul eder (retler yuvayi ya da butceyi kilitlemedi)
    const ok = await api.restore(c.sid, c.adminToken, archiveOf(one, bl));
    assert.equal(ok.status, 200, ok.text);
    assert.equal(ok.data.restored, 1);
    assert.equal(sha((await api.media(c.sid, MID(1), c.adminToken)).buf), sha(img));
  });
});

test('madde 7: dogrulayici bellege gorsel basina en cok bir dosya alir ve yalan boyut alaninda ayirma yapmaz (dosya uzerinden)', async () => {
  const dir = tmp();
  try {
    const img = png(8, 6, 1);
    const zip = archiveOf([{ id: MID(1), buf: img }], [{ id: 'b_gorselbulten', media: [MID(1)], text: false }], { mutate: (f) => { f[1] = { ...f[1], size: 0xfffffff0 }; return f; } });
    const file = path.join(dir, 'a.zip');
    fs.writeFileSync(file, zip);
    const fh = await fs.promises.open(file, 'r');
    try {
      const before = process.memoryUsage().arrayBuffers;
      await assert.rejects(verifyArchive(fh, zip.length, { mediaBytes: 4096, mediaPreviewBytes: 600, mediaFiles: 10 }, { sniff: sniffImage }), ArchiveError);
      assert.ok(process.memoryUsage().arrayBuffers - before < 64 * 1024 * 1024, '4 GB\'lik ayirma yapilmadi');
    } finally {
      await fh.close();
    }
    // depo: geri yukleme var olan dosyanin uzerine yazmaz
    const store = createMediaStore(dir);
    await store.restore('s_abcdef12', MID(1), img, { name: 'a.png' }, null);
    await assert.rejects(store.restore('s_abcdef12', MID(1), png(8, 6, 2), { name: 'b.png' }, null), (e) => e.code === 'EEXIST');
    assert.equal(sha(fs.readFileSync(store.fileOf('s_abcdef12', MID(1)))), sha(img));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ================================================================ madde 7: yetki

function headersOnly(base, pathName, method, headers) {
  return new Promise((resolve, reject) => {
    const u = new URL(base + pathName);
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method, headers });
    const timer = setTimeout(() => { req.destroy(); reject(new Error('sunucu govdeyi bekliyor: yanit gelmedi')); }, 4000);
    req.on('response', (res) => {
      res.resume();
      res.on('end', () => { clearTimeout(timer); req.destroy(); resolve(res.statusCode); });
    });
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    req.flushHeaders();
  });
}

test('madde 7 yetki: gorsel yedegini yalniz bu komitenin Kriz Masasi indirir ve yukler; delege ve gozlemci 403, jetonsuz 401, baska komitenin admini 403; govde okunmaz', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api);
    const other = await api.http('POST', '/api/sessions', { name: 'Öteki', adminUsername: 'masa2', adminPassword: ADMIN_PW });
    const m = await uploaded(api, c, png(8, 6, 1));
    await c.admin.ok('bulletin:add', { text: 'Herkese', visibility: { mode: 'public' }, media: [m.id] });
    const zip = archiveOf([{ id: MID(1), buf: png(8, 6, 5) }], [{ id: 'b_gorselbulten', media: [MID(1)], text: false }]);
    assert.equal((await api.archive(c.sid, '')).status, 401);
    assert.equal((await api.restore(c.sid, '', zip)).status, 401);
    for (const [who, tok] of [['delege', c.tokA], ['gozlemci', c.tokO], ['baska komitenin Kriz Masasi', other.data.token]]) {
      const g = await api.archive(c.sid, tok);
      assert.equal(g.status, 403, `${who} indiremez`);
      assert.ok(g.data.error && g.data.errorEn && g.data.error !== g.data.errorEn, 'iki dilli hata');
      assert.equal(g.buf.includes(Buffer.from('PK')), false, 'arsivden tek bayt gitmez');
      const p = await api.restore(c.sid, tok, zip);
      assert.equal(p.status, 403, `${who} yukleyemez`);
      assert.ok(p.data.error && p.data.errorEn);
    }
    // Kriz Masasi baska komitenin adresine de yukleyemez, indiremez
    assert.equal((await api.archive(other.data.sessionId, c.adminToken)).status, 403);
    assert.equal((await api.restore(other.data.sessionId, c.adminToken, zip)).status, 403);
    // jeton adreste islemez (kimlik yalniz Authorization basliginda)
    const viaQuery = await netFetch(`${api.base}/api/sessions/${c.sid}/media-archive?token=${c.adminToken}&zt=${c.adminToken}`);
    assert.equal(viaQuery.status, 401);
    // yetkisiz istek govde beklenmeden yanitlanir
    const big = String(200 * 1024 * 1024);
    assert.equal(await headersOnly(api.base, `/api/sessions/${c.sid}/media-archive`, 'POST', { Authorization: `Bearer ${c.tokA}`, 'Content-Type': 'application/zip', 'Content-Length': big }), 403);
    assert.equal(await headersOnly(api.base, `/api/sessions/${c.sid}/media-archive`, 'POST', { 'Content-Type': 'application/zip', 'Content-Length': big }), 401);
    // reddedilenler hicbir sey degistirmedi
    assert.deepEqual(api.srv.db.get(c.sid).bulletins.map((b) => b.media.map((x) => x.id)), [[m.id]]);
    assert.equal(mediaFilesOf(api, c.sid).includes(MID(1)), false);
    assert.equal((await api.archive(c.sid, c.adminToken)).status, 200);
  });
});

test('madde 7: geri yukleme suresi tavani ve bosta kurali: damla damla gelen arsiv 408 alir, gecici dosya silinir, yuva bosalir', async () => {
  await withServer({ limits: { mediaIdleMs: 400, mediaRestoreMaxMs: 700 } }, async (api) => {
    const c = await committee(api);
    const head = { Authorization: `Bearer ${c.adminToken}`, 'Content-Type': 'application/zip', 'Content-Length': '200000' };
    const r = await drip(api.base, `/api/sessions/${c.sid}/media-archive`, head, { first: Buffer.from('PK\u0003\u0004') });
    assert.equal(r.status, 408, JSON.stringify(r.data));
    assert.match(r.data.error, /zaman aşımına uğradı/);
    assert.ok(r.data.errorEn);
    await wait(120);
    assert.deepEqual(mediaFilesOf(api, c.sid), [], 'gecici dosya silindi');
    const ok = await api.restore(c.sid, c.adminToken, archiveOf([{ id: MID(1), buf: png(8, 6, 1) }], [{ id: 'b_gorselbulten', media: [MID(1)], text: false }]));
    assert.equal(ok.status, 200, ok.text);
  });
});

// ================================================================ madde 8: tarayici tarafi (dosya sarmalayici ve metinler)

test('madde 8: stripImageFile: JPEG ve PNG ayiklanmis yeni dosya olur (tur ve ad korunur), WebP/GIF/bozuk dosya ayni nesne kalir', async () => {
  const { stripImageFile } = await import('../../shared/photometa.js');
  const jpg = fixture('foto-yon6.jpg');
  const file = new File([jpg], 'liman.jpg', { type: 'image/jpeg' });
  const r = await stripImageFile(file);
  assert.equal(r.clean, true);
  assert.equal(r.changed, true);
  assert.notEqual(r.blob, file);
  assert.equal(r.blob.type, 'image/jpeg');
  assert.equal(r.blob.name, 'liman.jpg', 'File adi korunur');
  const out = Buffer.from(await r.blob.arrayBuffer());
  assert.equal(sha(out), sha(Buffer.from(stripMetadata(jpg).bytes)));
  assert.equal(hasText(out, 'GPS'), false);
  // zaten temiz dosya: ayni nesne, ama temiz sayilir
  const clean = new File([out], 'temiz.jpg', { type: 'image/jpeg' });
  const again = await stripImageFile(clean);
  assert.equal(again.blob, clean);
  assert.equal(again.clean, true);
  assert.equal(again.changed, false);
  for (const [buf, type] of [[webpLike(64), 'image/webp'], [Buffer.alloc(300, 1), 'image/png'], [jpg.subarray(0, 40), 'image/jpeg']]) {
    const f = new File([buf], 'x', { type });
    const s = await stripImageFile(f);
    assert.equal(s.blob, f, type);
    assert.equal(s.clean, false);
    assert.equal(s.changed, false);
  }
  // GIF baytlari JPEG gibi gelse de tur GIF'se dokunulmaz (tur ile icerik uyusmazligi: sunucu zaten reddeder)
  const lie = new File([jpg], 'x.gif', { type: 'image/gif' });
  assert.equal((await stripImageFile(lie)).blob, lie);
});

test('madde 8: istemci metinleri: kutu varsayilan acik ve tercihi try/catch ile saklanir; uyari ve indirme ipucu durumu soyler; yukleme isareti gider', () => {
  const upd = read('public/js/panels/updates.js');
  assert.match(upd, /Konum ve cihaz bilgisini sil/);
  assert.match(upd, /Remove location and device details/);
  assert.match(upd, /nomos\.mediaStrip/);
  assert.match(upd, /stripImageFile/);
  assert.match(upd, /WebP ve GIF/);
  const box = read('public/js/mediabox.js');
  assert.match(box, /görüntü kalitesi aynı, konum ve cihaz bilgisi silinmiş/i);
  assert.match(box, /m\.clean/);
  const api = read('public/js/api.js');
  assert.match(api, /X-Nomos-Media-Clean/);
});

test('madde 7: istemci: proje penceresinde "Görselleri de indir" ve "Görsel yedeğini yükle"; kimlik Authorization basliginda, adreste jeton yok', () => {
  const pj = read('public/js/io/project.js');
  assert.match(pj, /Görselleri de indir/);
  assert.match(pj, /Also download the images/);
  assert.match(pj, /Görsel yedeğini yükle/);
  assert.match(pj, /media-archive/);
  assert.match(pj, /Authorization: `Bearer \$\{/);
  assert.doesNotMatch(pj, /media-archive\?[^'"`]*(token|zt)=/);
});
