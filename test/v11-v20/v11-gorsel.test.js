// SPEC-v11 karar 11: Gelismeler'e gorsel (gorselli bulten). Kurgusal Model BM kriz haritasi oyunu; zararsiz bir
// oyun aracinin dosya yukleme ve gorunurluk testleri. Tasarim: docs/denetim/analiz-2026-11-14/yetki.md bolum 5,
// bulgular GR-1...GR-11; ayrica genel.md G-5 (Gelismeler paneli gizliyken cizilmez) ve G-8 (bildirim metni).
// Her sunucu os.tmpdir() altinda gecici veri klasoruyle 127.0.0.1'de port 0'da acilir; ag kullanilmaz.
// Deneme gorselleri burada uretilir (gercek PNG: zlib ile; JPEG, GIF, WebP: yalniz dosya basi baytlari).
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
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import {
  normalizeBulletin, normalizeBulletins, BULLETIN_MEDIA_MAX, MEDIA_ID_RE, MEDIA_MIMES, mediaFileName, normalizeMedia,
} from '../../shared/bulletins.js';
import { viewOfBulletin } from '../../shared/visibility.js';
import {
  sniffImage, createMediaStore, mediaLimitsFromEnv, contentDisposition,
  MEDIA_MAX_BYTES, MEDIA_TOTAL_BYTES, MEDIA_IP_BYTES_PER_HOUR, MEDIA_ORPHAN_MS,
} from '../../server/media.js';
import { bariyer, kosulBekle } from '../yardimcilar/bekle.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const tmp = (p = 'nomos-gorsel-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Gercek ag istegi: istemci testleri globalThis.fetch'i sahte sunucuyla degistirir, sunucu testleri bunu kullanir
const netFetch = globalThis.fetch;
const ADMIN_PW = 'gorsel-sifre-26';
const DELEGE_PW = 'delege-26';
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

// ---------------------------------------------------------------- deneme gorselleri

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}

// Gercek, acilabilir PNG (RGB, 8 bit). seed icerigi (ve ozeti) degistirir.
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
// Yalniz dosya basi dogru (sunucu sihirli bayta bakar, cozmez)
const jpegLike = (n = 64, seed = 1) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]), Buffer.alloc(n, seed)]);
const gifLike = (n = 32) => Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.alloc(n, 7)]);
const webpLike = (n = 32) => Buffer.concat([Buffer.from('RIFF', 'latin1'), Buffer.from([n + 4, 0, 0, 0]), Buffer.from('WEBP', 'latin1'), Buffer.alloc(n, 9)]);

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
    // Ham govdeyle gorsel yukleme. Doner: { status, data, headers }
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
    // Gorsel istegi. Doner: { status, buf, headers, text }
    async media(sid, mid, token, { query = '', headers = {} } = {}) {
      const h = { ...headers };
      if (token) h.Authorization = `Bearer ${token}`;
      const res = await netFetch(`${base}/api/sessions/${sid}/media/${mid}${query}`, { headers: h });
      const buf = Buffer.from(await res.arrayBuffer());
      return { status: res.status, buf, headers: res.headers, text: buf.toString('utf8') };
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
        c.patches = () => c.msgs.filter((m) => m.event === 'patch').map((m) => m.data);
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

// Komite: Kriz Masasi, iki delege (dela, delb), bir gozlemci. Doner: kimlikler, jetonlar ve acik Kriz Masasi soketi.
async function committee(api, name = 'Görsel Komitesi') {
  const created = await api.http('POST', '/api/sessions', { name, adminUsername: 'masa', adminPassword: ADMIN_PW });
  assert.equal(created.status, 201, created.text);
  const { sessionId: sid, code, token: adminToken } = created.data;
  const admin = await api.connect(adminToken);
  const pa = (await admin.ok('profile:create', { username: 'dela', password: DELEGE_PW, role: 'delegate' })).profile;
  const pb = (await admin.ok('profile:create', { username: 'delb', password: DELEGE_PW, role: 'delegate' })).profile;
  const po = (await admin.ok('profile:create', { username: 'gozcu', password: DELEGE_PW, role: 'observer' })).profile;
  const login = async (username) => {
    const r = await api.http('POST', '/api/login', { code, username, password: DELEGE_PW });
    assert.equal(r.status, 200, r.text);
    return r.data.token;
  };
  return {
    sid, code, admin, adminToken, pa, pb, po,
    tokA: await login('dela'), tokB: await login('delb'), tokO: await login('gozcu'),
  };
}

async function uploaded(api, c, buf, opts) {
  const r = await api.upload(c.sid, c.adminToken, buf, opts);
  assert.equal(r.status, 201, r.text);
  return r.data.media;
}

function pureSession() {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Saf', admin });
  const d1 = makeProfile({ username: 'dela', role: 'delegate', passHash: FAKE_HASH });
  const d2 = makeProfile({ username: 'delb', role: 'delegate', passHash: FAKE_HASH });
  s.profiles.push(d1, d2);
  return { s, admin, d1, d2 };
}
const MID = (n) => `md_${String(n).padStart(16, 'a')}`;
const metaOf = (id, extra = {}) => ({ id, mime: 'image/png', bytes: 1234, name: 'foto.png', w: 800, h: 600, ...extra });

// ================================================================ GR-1: ortak modul (shared/bulletins.js)

test('GR-1: normalizeBulletin media alanini korur; yalniz gorselden olusan bulten gecerli, ikisi de bossa atilir', () => {
  const base = { id: 'bn_abcdef123456', createdAt: 10, updatedAt: 20, visibility: { mode: 'public' } };
  const withMedia = normalizeBulletin({ ...base, text: 'Liman', media: [metaOf(MID(1)), metaOf(MID(2), { mime: 'image/jpeg', name: 'b.jpg', preview: { bytes: 99, mime: 'image/webp' } })] });
  assert.deepEqual(withMedia.media.map((m) => m.id), [MID(1), MID(2)]);
  assert.deepEqual(withMedia.media[1], { id: MID(2), mime: 'image/jpeg', bytes: 1234, name: 'b.jpg', w: 800, h: 600, preview: { bytes: 99, mime: 'image/webp' } });
  assert.equal('preview' in withMedia.media[0], false);
  const onlyMedia = normalizeBulletin({ ...base, text: '   ', media: [metaOf(MID(1))] });
  assert.ok(onlyMedia, 'metinsiz ama gorselli bulten gecerli');
  assert.equal(onlyMedia.text, '');
  assert.equal(normalizeBulletin({ ...base, text: '', media: [] }), null, 'ikisi de bos');
  assert.equal(normalizeBulletin({ ...base, text: '' }), null);
  assert.equal(normalizeBulletin({ ...base, text: '', media: [{ id: 'md_../etc', mime: 'image/png', bytes: 1 }] }), null, 'bozuk kimlik gorsel sayilmaz');
});

test('GR-1: gorseli olmayan bultenin ciktisi bugunkuyle bayt bayt ayni (media alani yazilmaz)', () => {
  const raw = { id: 'bn_abcdef123456', text: ' Eski bülten ', createdAt: 10, updatedAt: 20, visibility: { mode: 'custom', allowedProfiles: ['p_aaaaaaaaaaaa'], allowedGroups: [] } };
  const out = normalizeBulletin(raw);
  // master a360ee8'deki normalizeBulletin'in ayni girdiye verdigi dizge (gorunurluk normalizeVisibility bicimiyle)
  assert.equal(JSON.stringify(out),
    '{"id":"bn_abcdef123456","text":"Eski bülten","createdAt":10,"updatedAt":20,"visibility":{"mode":"custom","isPublic":false,"allowedProfiles":["p_aaaaaaaaaaaa"],"allowedGroups":[]}}');
  assert.equal(JSON.stringify(normalizeBulletin({ ...raw, media: [] })), JSON.stringify(out), 'bos dizi de alan yazmaz');
  assert.equal(JSON.stringify(normalizeBulletin({ ...raw, media: 'x' })), JSON.stringify(out));
  // medyali bultende alan sona eklenir: bastaki anahtar sirasi ayni
  assert.deepEqual(Object.keys(normalizeBulletin({ ...raw, media: [metaOf(MID(1))] })), ['id', 'text', 'createdAt', 'updatedAt', 'visibility', 'media']);
});

test('GR-1: media listesi dogrulanir: en cok 4, tekrar yok, tur listesi, bozuk kayit atilir, ad temizlenir', () => {
  assert.equal(BULLETIN_MEDIA_MAX, 4);
  assert.deepEqual(MEDIA_MIMES, ['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
  assert.ok(MEDIA_ID_RE.test(MID(1)));
  for (const bad of ['md_kisa', 'md_AAAAAAAAAAAAAAAA', 'md_aaaaaaaaaaaa/..', '../md_aaaaaaaaaaaaaaaa', 'bn_aaaaaaaaaaaaaaaa', '']) {
    assert.equal(MEDIA_ID_RE.test(bad), false, bad);
  }
  const b = normalizeBulletin({
    id: 'bn_abcdef123456', text: 'x', createdAt: 1,
    media: [
      metaOf(MID(1)), metaOf(MID(1)), // tekrar
      metaOf(MID(2), { mime: 'image/svg+xml' }), // tur listede yok
      metaOf(MID(3), { bytes: -5 }), // gecersiz boyut
      null, 'md_aaaaaaaaaaaaaaaa', { id: 'md_bozuk' },
      metaOf(MID(4), { w: 99999999, h: -1, name: '..\\..\\gizli<script>.HTML' }),
      metaOf(MID(5)), metaOf(MID(6)), metaOf(MID(7)), metaOf(MID(8)),
    ],
  });
  assert.deepEqual(b.media.map((m) => m.id), [MID(1), MID(4), MID(5), MID(6)], 'gecerli ilk dort');
  assert.equal(b.media[1].w, 0, 'gecersiz olcu 0 (bilinmiyor)');
  assert.equal(b.media[1].h, 0);
  assert.equal(b.media[1].name, 'gizliscript.png', 'ad temizlenir, uzanti turden gelir');
  assert.equal(normalizeMedia(metaOf('md_x')), null);
});

test('GR-1: mediaFileName: uzanti her zaman turden; yol, denetim karakteri ve tirnak atilir; 120 karakter', () => {
  assert.equal(mediaFileName('rapor.html', 'image/png'), 'rapor.png');
  assert.equal(mediaFileName('Liman Fotoğrafı.JPEG', 'image/jpeg'), 'Liman Fotoğrafı.jpg');
  assert.equal(mediaFileName('../../etc/passwd', 'image/gif'), 'passwd.gif');
  assert.equal(mediaFileName('C:\\Users\\x\\a.b.c.png', 'image/webp'), 'a.b.c.webp');
  assert.equal(mediaFileName('a\r\nSet-Cookie: x="1"', 'image/png'), 'aSet-Cookie x=1.png');
  assert.equal(mediaFileName('', 'image/png'), 'gorsel.png');
  assert.equal(mediaFileName('...', 'image/png'), 'gorsel.png');
  assert.equal(mediaFileName(undefined, 'image/jpeg'), 'gorsel.jpg');
  const long = mediaFileName('x'.repeat(500), 'image/png');
  assert.equal(long.length, 120);
  assert.ok(long.endsWith('.png'));
});

test('GR-1: normalizeBulletins medyali bultenleri tasir (sunucu her yuklemede cagirir)', () => {
  const list = normalizeBulletins([
    { id: 'bn_aaaaaa111111', text: '', createdAt: 1, media: [metaOf(MID(1))] },
    { id: 'bn_aaaaaa222222', text: 'yalniz metin', createdAt: 2 },
    { id: 'bn_aaaaaa333333', text: '', createdAt: 3 },
  ]);
  assert.deepEqual(list.map((b) => b.id), ['bn_aaaaaa111111', 'bn_aaaaaa222222']);
  assert.equal(list[0].media.length, 1);
  assert.equal('media' in list[1], false);
});

// ================================================================ viewOfBulletin (shared/visibility.js)

test('viewOfBulletin: delegeye media gider, gorunurluk gitmez; gorselsiz bultenin delege kopyasi bugunkuyle ayni', () => {
  const { admin, d1, d2 } = pureSession();
  const plain = { id: 'bn_aaaaaa111111', text: 'metin', createdAt: 1, updatedAt: 2, visibility: { mode: 'public', allowedProfiles: [], allowedGroups: [] } };
  assert.equal(JSON.stringify(viewOfBulletin(d1, plain)), '{"id":"bn_aaaaaa111111","text":"metin","createdAt":1,"updatedAt":2}');
  const withMedia = { ...plain, visibility: { mode: 'custom', allowedProfiles: [d1.id], allowedGroups: [] }, media: [metaOf(MID(1))] };
  const v = viewOfBulletin(d1, withMedia);
  assert.deepEqual(Object.keys(v), ['id', 'text', 'createdAt', 'updatedAt', 'media']);
  assert.deepEqual(v.media, [metaOf(MID(1))]);
  assert.equal(JSON.stringify(v).includes(d1.id), false, 'gorunurluk listesi delegeye gitmez');
  assert.equal(viewOfBulletin(d2, withMedia), null, 'listede olmayan taraf gormez');
  assert.equal(viewOfBulletin(admin, withMedia), withMedia, 'Kriz Masasi oldugu gibi gorur');
});

// ================================================================ sihirli bayt tablosu (server/media.js)

test('sihirli bayt: PNG, JPEG, GIF, WebP kabul; SVG, HTML, HEIC, BMP, TIFF, PDF ve bas kismi taklit eden metin ret', () => {
  assert.equal(sniffImage(png()), 'image/png');
  assert.equal(sniffImage(jpegLike()), 'image/jpeg');
  assert.equal(sniffImage(gifLike()), 'image/gif');
  assert.equal(sniffImage(Buffer.concat([Buffer.from('GIF87a', 'latin1'), Buffer.from([1, 0, 1, 0, 0x80, 0, 0]), Buffer.alloc(20)])), 'image/gif');
  assert.equal(sniffImage(webpLike()), 'image/webp');
  const no = (buf, why) => assert.equal(sniffImage(buf), null, why);
  no(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'svg');
  no(Buffer.from('<?xml version="1.0"?><svg/>'), 'xml svg');
  no(Buffer.from('<!doctype html><html><script>alert(1)</script>'), 'html');
  no(Buffer.from('GIF89a<html><script>alert(1)</script></html>'), 'GIF89a ile baslayan HTML');
  no(Buffer.from('GIF89a'), 'yalniz imza: govde yok');
  no(Buffer.concat([Buffer.from('GIF87a', 'latin1'), Buffer.alloc(20)]), 'olcusu sifir GIF');
  no(Buffer.from('\x89PNG gibi ama degil, uzantisi png olan metin'), 'png uzantili metin');
  no(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic', 'latin1'), Buffer.alloc(16)]), 'heic');
  no(Buffer.concat([Buffer.from('BM', 'latin1'), Buffer.alloc(30)]), 'bmp');
  no(Buffer.concat([Buffer.from([0x49, 0x49, 0x2a, 0x00]), Buffer.alloc(30)]), 'tiff');
  no(Buffer.from('%PDF-1.7 ....................'), 'pdf');
  no(Buffer.concat([Buffer.from('RIFF', 'latin1'), Buffer.from([4, 0, 0, 0]), Buffer.from('WAVE', 'latin1'), Buffer.alloc(20)]), 'RIFF ama WebP degil');
  no(Buffer.alloc(0), 'bos');
  no(Buffer.from([0xff, 0xd8]), 'cok kisa');
  no('metin', 'tampon degil');
  no(null, 'null');
});

test('sinirlar: varsayilan 15 MB / 300 MB / 200 MB-saat; NOMOS_MEDIA_MAX_MB ve NOMOS_MEDIA_TOTAL_MB okunur, gecersiz deger varsayilan', () => {
  assert.equal(MEDIA_MAX_BYTES, 15 * 1024 * 1024);
  assert.equal(MEDIA_TOTAL_BYTES, 300 * 1024 * 1024);
  assert.equal(MEDIA_IP_BYTES_PER_HOUR, 200 * 1024 * 1024);
  assert.equal(MEDIA_ORPHAN_MS, 24 * 60 * 60 * 1000);
  assert.deepEqual(mediaLimitsFromEnv({}), { mediaBytes: MEDIA_MAX_BYTES, mediaTotalBytes: MEDIA_TOTAL_BYTES, mediaUploadMaxMs: 180000 });
  assert.deepEqual(mediaLimitsFromEnv({ NOMOS_MEDIA_MAX_MB: '5', NOMOS_MEDIA_TOTAL_MB: ' 50 ' }), { mediaBytes: 5 * 1024 * 1024, mediaTotalBytes: 50 * 1024 * 1024, mediaUploadMaxMs: 180000 });
  for (const bad of ['', '0', '-3', 'abc', '1e9', '99999']) {
    assert.deepEqual(mediaLimitsFromEnv({ NOMOS_MEDIA_MAX_MB: bad, NOMOS_MEDIA_TOTAL_MB: bad }), { mediaBytes: MEDIA_MAX_BYTES, mediaTotalBytes: MEDIA_TOTAL_BYTES, mediaUploadMaxMs: 180000 }, bad);
  }
});

test('Content-Disposition: inline; indirmede ASCII yedek ad + UTF-8 kodlu ad; tirnak, yeni satir ve yol sizmaz', () => {
  assert.equal(contentDisposition('a.png', false), 'inline');
  assert.equal(contentDisposition('rapor.png', true), 'attachment; filename="rapor.png"; filename*=UTF-8\'\'rapor.png');
  const tr = contentDisposition('Liman Fotoğrafı.jpg', true);
  assert.equal(tr, 'attachment; filename="Liman Fotografi.jpg"; filename*=UTF-8\'\'Liman%20Foto%C4%9Fraf%C4%B1.jpg');
  const evil = contentDisposition('a"\r\nX-Evil: 1/../b.png', true);
  assert.equal(/[\r\n]/.test(evil), false);
  assert.equal(evil.split('"').length, 3, 'yalniz acan ve kapatan tirnak');
  assert.equal(evil.includes('..'), false);
  assert.match(contentDisposition('', true), /filename="gorsel"/);
});

// ================================================================ depo (server/media.js)

test('depo: orijinal bayt bayt yazilir; kucuk gorunum ayri dosya; stat ust bilgiyi diskteki dosyadan kurar', async () => {
  const dir = tmp();
  try {
    const store = createMediaStore(dir);
    const sid = 's_abcdef123456';
    const id = store.newId();
    assert.match(id, MEDIA_ID_RE);
    assert.notEqual(store.newId(), id);
    const buf = png(40, 30, 3);
    const meta = await store.write(sid, id, buf, { name: 'liman.png', w: 40, h: 30 });
    assert.deepEqual(meta, { id, mime: 'image/png', bytes: buf.length, name: 'liman.png', w: 40, h: 30 });
    assert.equal(sha(fs.readFileSync(path.join(dir, 'media', sid, id))), sha(buf), 'yeniden sikistirma yok');
    const small = webpLike(50);
    await store.writePreview(sid, id, small);
    const st = await store.stat(sid, [id, MID(9), 'md_../x', 5]);
    assert.deepEqual(Object.keys(st), [id]);
    assert.deepEqual(st[id], { id, mime: 'image/png', bytes: buf.length, name: 'liman.png', w: 40, h: 30, preview: { bytes: small.length, mime: 'image/webp' } });
    const o = await store.open(sid, id);
    assert.equal(o.mime, 'image/png');
    assert.equal(o.bytes, buf.length);
    const p = await store.open(sid, id, { preview: true });
    assert.equal(p.mime, 'image/webp');
    assert.equal(p.bytes, small.length);
    assert.equal(await store.open(sid, MID(9)), null);
    assert.equal(await store.open(sid, '../../x'), null, 'gecersiz kimlik yol kurmaz');
    assert.equal(await store.open('../x', id), null);
    assert.deepEqual(await store.usage(sid), { bytes: buf.length + small.length, files: 1 });
    // gecersiz icerik yazilmaz
    await assert.rejects(store.write(sid, store.newId(), Buffer.from('<svg/>'), {}));
    await assert.rejects(store.write(sid, 'md_bozuk', buf, {}));
    await assert.rejects(store.writePreview(sid, MID(9), small), 'orijinali olmayan kucuk gorunum yazilmaz');
    assert.equal(fs.readdirSync(path.join(dir, 'media', sid)).some((n) => n.endsWith('.tmp')), false, 'gecici dosya kalmaz');
    // silme: orijinal, kucuk gorunum ve ust bilgi birlikte gider
    assert.equal(await store.remove(sid, [id]), 1);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'media', sid)), []);
    assert.deepEqual(await store.usage(sid), { bytes: 0, files: 0 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('depo: supurme bagsiz ve 24 saatten eski dosyayi siler; bagli ya da yeni dosya kalir', async () => {
  const dir = tmp();
  try {
    const store = createMediaStore(dir);
    const sid = 's_abcdef123456';
    const [bound, oldOrphan, freshOrphan] = [store.newId(), store.newId(), store.newId()];
    for (const id of [bound, oldOrphan, freshOrphan]) await store.write(sid, id, png(4, 4, id.length), { name: 'a.png' });
    await store.writePreview(sid, oldOrphan, webpLike());
    const old = new Date(Date.now() - MEDIA_ORPHAN_MS - 60000);
    for (const id of [bound, oldOrphan]) for (const suf of ['', '.m']) fs.utimesSync(path.join(dir, 'media', sid, id + suf), old, old);
    fs.utimesSync(path.join(dir, 'media', sid, `${oldOrphan}.p`), old, old);
    fs.writeFileSync(path.join(dir, 'media', sid, `${bound}.123.abcd.tmp`), 'yarim');
    fs.utimesSync(path.join(dir, 'media', sid, `${bound}.123.abcd.tmp`), old, old);
    const removed = await store.sweep(sid, () => new Set([bound]));
    assert.deepEqual(removed, [oldOrphan]);
    const left = fs.readdirSync(path.join(dir, 'media', sid)).sort();
    assert.deepEqual(left, [bound, `${bound}.m`, freshOrphan, `${freshOrphan}.m`].sort(), 'eski gecici dosya da gider');
    assert.equal((await store.usage(sid)).files, 2);
    assert.deepEqual(await store.sweep('s_yokyokyokyok', () => new Set()), [], 'klasoru olmayan komite');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('depo: veri klasorunun kilidi kaybedilince yazma ve silme olmaz', async () => {
  const dir = tmp();
  try {
    let ok = true;
    const store = createMediaStore(dir, { canWrite: () => ok });
    const sid = 's_abcdef123456';
    const id = store.newId();
    await store.write(sid, id, png(), { name: 'a.png' });
    ok = false;
    await assert.rejects(store.write(sid, store.newId(), png(), {}), (e) => typeof e.messageEn === 'string' && e.messageEn.length > 0);
    await assert.rejects(store.writePreview(sid, id, webpLike()));
    assert.equal(await store.remove(sid, [id]), 0);
    const old = new Date(Date.now() - MEDIA_ORPHAN_MS - 60000);
    fs.utimesSync(path.join(dir, 'media', sid, id), old, old);
    assert.deepEqual(await store.sweep(sid, () => new Set()), []);
    assert.ok(fs.existsSync(path.join(dir, 'media', sid, id)), 'dosya yerinde');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ================================================================ soket islemleri (saf: applyOp + ctx.media)

test('bulletin:add: yalniz gorsel ve gorsel + not; ust bilgi ctx.media\'dan gelir (istemcinin soyledigine guvenilmez)', () => {
  const { s, admin, d1 } = pureSession();
  const ctx = { media: { [MID(1)]: metaOf(MID(1)), [MID(2)]: metaOf(MID(2), { mime: 'image/jpeg', name: 'b.jpg', preview: { bytes: 50, mime: 'image/webp' } }) } };
  const r1 = applyOp(s, admin, { kind: 'bulletin:add', text: '', visibility: { mode: 'public' }, media: [MID(1)] }, ctx);
  const b1 = r1.data.bulletin;
  assert.equal(b1.text, '');
  assert.deepEqual(b1.media, [metaOf(MID(1))]);
  const r2 = applyOp(s, admin, { kind: 'bulletin:add', text: 'Liman', visibility: { mode: 'admin' }, media: [{ id: MID(2), mime: 'image/png', bytes: 1, name: 'yalan.png' }] }, ctx);
  assert.deepEqual(r2.data.bulletin.media, [ctx.media[MID(2)]], 'nesne bicimi de kabul; alanlar sunucudan');
  // gunluk basligi bos kalmaz
  assert.ok(s.log.at(-2).title.length > 0, 'yalniz gorsel bultenin gunluk basligi');
  assert.notEqual(s.log.at(-2).title, s.log.at(-2).titleEn);
  // delege gorunumu
  assert.deepEqual(viewOfBulletin(d1, b1).media, [metaOf(MID(1))]);
  // oturum yeniden normallestirilince (her yukleme) medya durur
  assert.deepEqual(normalizeBulletins(JSON.parse(JSON.stringify(s.bulletins))), s.bulletins);
});

test('bulletin:add ret: metin de gorsel de yok; bilinmeyen, bozuk, tekrarli, baska bultene bagli kimlik; 5 gorsel; delege', () => {
  const { s, admin, d1 } = pureSession();
  const ctx = { media: Object.fromEntries([1, 2, 3, 4, 5].map((n) => [MID(n), metaOf(MID(n))])) };
  const bad = (op, re, who = admin, c = ctx) => assert.throws(() => applyOp(s, who, { kind: 'bulletin:add', visibility: { mode: 'public' }, ...op }, c), (e) => {
    assert.match(e.message, re);
    assert.ok(e.messageEn && e.messageEn !== e.message, 'iki dilli');
    return true;
  });
  bad({ text: '', media: [] }, /boş olamaz/);
  bad({ text: '   ' }, /boş olamaz/);
  bad({ text: '', media: [MID(9)] }, /Görsel bulunamadı/);
  bad({ text: 'x', media: [MID(1)] }, /Görsel bulunamadı/, admin, {});
  bad({ text: 'x', media: ['md_../../x'] }, /Geçersiz görsel/);
  bad({ text: 'x', media: 'md_aaaaaaaaaaaaaaaa' }, /Geçersiz görsel/);
  bad({ text: 'x', media: [MID(1), MID(1)] }, /Geçersiz görsel/);
  bad({ text: 'x', media: [MID(1), MID(2), MID(3), MID(4), MID(5)] }, /en fazla 4/);
  bad({ text: 'x', media: [MID(1)] }, /yalnız Kriz Masası/, d1);
  assert.equal((s.bulletins || []).length, 0);
  applyOp(s, admin, { kind: 'bulletin:add', text: 'ilk', visibility: { mode: 'public' }, media: [MID(1)] }, ctx);
  bad({ text: 'ikinci', media: [MID(1)] }, /başka bir bültene bağlı/);
});

test('bulletin:update: media tam sirali liste; cikan kimlikler removedMedia; updatedAt metin ya da gorsel degisince oynar, yalniz gorunurlukte oynamaz', async () => {
  const { s, admin } = pureSession();
  const ctx = { media: Object.fromEntries([1, 2, 3].map((n) => [MID(n), metaOf(MID(n))])) };
  const b = applyOp(s, admin, { kind: 'bulletin:add', text: 'not', visibility: { mode: 'public' }, media: [MID(1), MID(2)] }, ctx).data.bulletin;
  await wait(3);
  // yalniz gorunurluk: updatedAt ayni, removedMedia yok
  const r1 = applyOp(s, admin, { kind: 'bulletin:update', id: b.id, visibility: { mode: 'admin' } }, {});
  assert.equal(r1.data.bulletin.updatedAt, b.updatedAt);
  assert.equal(r1.removedMedia, undefined);
  assert.deepEqual(r1.data.bulletin.media, b.media);
  // ayni liste: degisiklik yok (salt okunur), ctx.media gerekmez (bagli gorsel kendi kaydindan)
  const same = applyOp(s, admin, { kind: 'bulletin:update', id: b.id, media: [MID(1), MID(2)] }, {});
  assert.equal(same.readOnly, true);
  // sira degisir + biri cikar + yenisi girer
  const r2 = applyOp(s, admin, { kind: 'bulletin:update', id: b.id, media: [MID(3), MID(1)] }, ctx);
  assert.deepEqual(r2.data.bulletin.media.map((m) => m.id), [MID(3), MID(1)]);
  assert.deepEqual(r2.removedMedia, [MID(2)]);
  assert.ok(r2.data.bulletin.updatedAt > b.updatedAt, 'gorsel listesi degisince updatedAt oynar');
  // metni bosalt: gorsel var, kabul
  const r3 = applyOp(s, admin, { kind: 'bulletin:update', id: b.id, text: '' }, {});
  assert.equal(r3.data.bulletin.text, '');
  // gorselleri de bosalt: ret, hicbir sey degismez
  assert.throws(() => applyOp(s, admin, { kind: 'bulletin:update', id: b.id, media: [] }, {}), /boş olamaz/);
  assert.equal(s.bulletins[0].media.length, 2);
  // metin geri gelirse gorseller bosaltilabilir; alan kalkar
  const r4 = applyOp(s, admin, { kind: 'bulletin:update', id: b.id, text: 'yalniz not', media: [] }, {});
  assert.equal('media' in r4.data.bulletin, false);
  assert.deepEqual(r4.removedMedia.sort(), [MID(1), MID(3)].sort());
  // baska bultene bagli kimlik duzenlemeyle de alinamaz
  const other = applyOp(s, admin, { kind: 'bulletin:add', text: 'oteki', visibility: { mode: 'public' }, media: [MID(2)] }, ctx).data.bulletin;
  assert.throws(() => applyOp(s, admin, { kind: 'bulletin:update', id: b.id, media: [MID(2)] }, ctx), /başka bir bültene bağlı/);
  // silme: butun gorseller removedMedia
  const del = applyOp(s, admin, { kind: 'bulletin:delete', id: other.id }, {});
  assert.deepEqual(del.removedMedia, [MID(2)]);
  const del2 = applyOp(s, admin, { kind: 'bulletin:delete', id: b.id }, {});
  assert.equal(del2.removedMedia, undefined, 'gorselsiz bultende alan yok');
});

test('GR-7: ice aktarilan projede media alani cikarilir; notsuz gorselli bulten duser', () => {
  const { s, admin } = pureSession();
  const ctx = { media: { [MID(1)]: metaOf(MID(1)), [MID(2)]: metaOf(MID(2)) } };
  applyOp(s, admin, { kind: 'bulletin:add', text: 'notlu', visibility: { mode: 'public' }, media: [MID(1)] }, ctx);
  applyOp(s, admin, { kind: 'bulletin:add', text: '', visibility: { mode: 'public' }, media: [MID(2)] }, ctx);
  applyOp(s, admin, { kind: 'bulletin:add', text: 'duz', visibility: { mode: 'public' } }, ctx);
  const { tokens, intelSalt, ...rest } = s;
  const project = JSON.parse(JSON.stringify({ format: PROJECT_FORMAT, version: PROJECT_VERSION, ...rest }));
  assert.equal(project.bulletins.length, 3);
  const out = sessionFromProject(project);
  assert.deepEqual(out.bulletins.map((b) => b.text), ['notlu', 'duz']);
  assert.equal(JSON.stringify(out.bulletins).includes('md_'), false, 'olu gorsel bagi kalmaz');
  assert.equal(out.bulletins.some((b) => 'media' in b), false);
});

// ================================================================ yukleme yolu (POST /api/sessions/:sid/media)

// Ham HTTP istegi: yalniz basliklar gider, govde HIC gonderilmez. Sunucu govdeyi beklemeden yanitlamali.
function headersOnly(base, pathName, headers) {
  return new Promise((resolve, reject) => {
    const u = new URL(base + pathName);
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers });
    const timer = setTimeout(() => { req.destroy(); reject(new Error('sunucu govdeyi bekliyor: yanit gelmedi')); }, 4000);
    req.on('response', (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { clearTimeout(timer); req.destroy(); resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }); });
    });
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    req.flushHeaders();
  });
}

test('yukleme: yalniz bu komitenin Kriz Masasi; jetonsuz 401, delege ve gozlemci 403, baska komitenin admini 403; yetkisiz istek govde okunmadan reddedilir', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api);
    const other = await api.http('POST', '/api/sessions', { name: 'Öteki', adminUsername: 'masa2', adminPassword: ADMIN_PW });
    const buf = png(8, 6, 1);
    assert.equal((await api.upload(c.sid, '', buf)).status, 401);
    assert.equal((await api.upload(c.sid, 'x'.repeat(40), buf)).status, 401);
    for (const tok of [c.tokA, c.tokO, other.data.token]) {
      const r = await api.upload(c.sid, tok, buf);
      assert.equal(r.status, 403, r.text);
      assert.ok(r.data.error && r.data.errorEn && r.data.error !== r.data.errorEn, 'iki dilli hata');
    }
    // Kriz Masasi baska komitenin adresine de yukleyemez
    assert.equal((await api.upload(other.data.sessionId, c.adminToken, buf)).status, 403);
    assert.equal(fs.existsSync(path.join(api.dataDir, 'media')), false, 'reddedilen yukleme diske hic dokunmaz');
    // govde gonderilmeden yanit: 15 MB bildiren ama tek bayt yollamayan delege 403'u hemen alir
    const big = String(10 * 1024 * 1024);
    const early = await headersOnly(api.base, `/api/sessions/${c.sid}/media`, { Authorization: `Bearer ${c.tokA}`, 'Content-Type': 'image/png', 'Content-Length': big });
    assert.equal(early.status, 403, early.text);
    const anon = await headersOnly(api.base, `/api/sessions/${c.sid}/media`, { 'Content-Type': 'image/png', 'Content-Length': big });
    assert.equal(anon.status, 401);
    // Kriz Masasi yukler
    const ok = await api.upload(c.sid, c.adminToken, buf, { name: 'liman fotoğrafı.PNG', size: '8,6' });
    assert.equal(ok.status, 201, ok.text);
    assert.match(ok.data.media.id, MEDIA_ID_RE);
    assert.deepEqual({ ...ok.data.media, id: '' }, { id: '', mime: 'image/png', bytes: buf.length, name: 'liman fotoğrafı.png', w: 8, h: 6 });
    assert.equal(sha(fs.readFileSync(path.join(api.dataDir, 'media', c.sid, ok.data.media.id))), sha(buf), 'diskteki dosya yuklenenle bayt bayt ayni');
  });
});

test('yukleme: tur ve boyut denetimi: yanlis tur 415, basligi png govdesi html/svg 415, HEIC 415, buyuk dosya 413, uzunluksuz 413, komite siniri 507', async () => {
  await withServer({ limits: { mediaBytes: 4096, mediaTotalBytes: 6000, mediaPreviewBytes: 600 } }, async (api) => {
    const c = await committee(api);
    const up = (buf, opts) => api.upload(c.sid, c.adminToken, buf, opts);
    // JSON govdesi genel ayristiricidan gecer (64 KB sinirli): bozuk JSON 400, gecerli JSON 415
    assert.equal((await up(Buffer.from('{"a":1}'), { type: 'application/json' })).status, 415);
    assert.equal((await up(Buffer.from('<svg/>'), { type: 'application/json' })).status, 400);
    for (const type of ['image/svg+xml', 'text/html', 'image/heic', 'application/octet-stream', 'image/bmp', 'multipart/form-data; boundary=x']) {
      const r = await up(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), { type });
      assert.equal(r.status, 415, `${type}: ${r.text}`);
      assert.ok(r.data.errorEn);
    }
    const html = Buffer.from('<!doctype html><html><script>alert(document.cookie)</script></html>');
    assert.equal((await up(html, { type: 'image/png' })).status, 415, 'basligi png, govdesi html');
    assert.equal((await up(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'), { type: 'image/png' })).status, 415);
    assert.equal((await up(Buffer.from('GIF89a<html><script>alert(1)</script></html>'), { type: 'image/gif' })).status, 415, 'GIF imzali HTML');
    assert.equal((await up(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypheic', 'latin1'), Buffer.alloc(16)]), { type: 'image/jpeg' })).status, 415, 'HEIC');
    assert.equal((await up(jpegLike(), { type: 'image/png' })).status, 415, 'tur baslikla uyusmuyor');
    assert.equal((await up(Buffer.alloc(0), { type: 'image/png' })).status, 400, 'bos govde');
    const big = await up(Buffer.concat([png(), Buffer.alloc(5000)]));
    assert.equal(big.status, 413, big.text);
    assert.match(big.data.error, /en fazla/);
    // Content-Length yok (parcali govde): okunmadan 413
    const chunked = await new Promise((resolve, reject) => {
      const u = new URL(`${api.base}/api/sessions/${c.sid}/media`);
      const req = http.request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { Authorization: `Bearer ${c.adminToken}`, 'Content-Type': 'image/png', 'Transfer-Encoding': 'chunked' } });
      req.on('response', (res) => { res.resume(); res.on('end', () => { req.destroy(); resolve(res.statusCode); }); });
      req.on('error', reject);
      req.flushHeaders();
    });
    assert.equal(chunked, 413);
    assert.equal(fs.existsSync(path.join(api.dataDir, 'media', c.sid)), false, 'hicbiri diske yazilmadi');
    // dort tur kabul
    const a = await up(png(20, 20, 2));
    assert.equal(a.status, 201, a.text);
    assert.equal((await up(jpegLike(100), { type: 'image/jpeg', name: 'a.jpg' })).data.media.mime, 'image/jpeg');
    assert.equal((await up(gifLike(100), { type: 'image/gif', name: 'a.gif' })).data.media.mime, 'image/gif');
    assert.equal((await up(webpLike(100), { type: 'image/webp', name: 'a.webp' })).data.media.mime, 'image/webp');
    // komite toplami (6000 bayt) dolunca 507, iki dilli
    let full = null;
    for (let i = 0; i < 6 && !full; i++) {
      const r = await up(Buffer.concat([png(4, 4, 30 + i), Buffer.alloc(1500, i)]));
      if (r.status !== 201) full = r;
    }
    assert.ok(full, 'sinir bir yerde dolmali');
    assert.equal(full.status, 507, full.text);
    assert.match(full.data.error, /görsel alanı doldu/);
    assert.match(full.data.errorEn, /image space is full/);
    const used = await api.srv.db.media.usage(c.sid);
    assert.ok(used.bytes <= 6000, `komite toplami asilmadi: ${used.bytes}`);
  });
});

test('yukleme: IP basina saatlik butce 429 (reddedilen yukleme butceden dusmez), eszamanli yukleme siniri 503 (Retry-After)', async () => {
  const buf = png(30, 30, 4);
  // butce: bir gorsel sigar, ikincisi sigmaz
  await withServer({ limits: { mediaIpBytesPerHour: Math.floor(buf.length * 1.5) } }, async (api) => {
    const c = await committee(api);
    // yetkisiz ve turu yanlis istekler butceyi tuketmez
    for (let i = 0; i < 5; i++) assert.equal((await api.upload(c.sid, c.tokA, buf)).status, 403);
    assert.equal((await api.upload(c.sid, c.adminToken, buf, { type: 'image/svg+xml' })).status, 415);
    assert.equal((await api.upload(c.sid, c.adminToken, buf)).status, 201);
    const r = await api.upload(c.sid, c.adminToken, buf);
    assert.equal(r.status, 429, r.text);
    assert.equal(r.headers.get('retry-after'), '3600');
    assert.ok(r.data.error && r.data.errorEn);
  });
  await withServer({ limits: { mediaParallel: 0 } }, async (api) => {
    const c = await committee(api);
    const r = await api.upload(c.sid, c.adminToken, png());
    assert.equal(r.status, 503, r.text);
    assert.ok(Number(r.headers.get('retry-after')) > 0);
  });
});

test('kucuk gorunum: X-Nomos-Media-Of ile ayri dosya; yalniz bagsiz gorsele ve bir kez; ?v=p onu, yoksa orijinali verir', async () => {
  await withServer({ limits: { mediaPreviewBytes: 400 } }, async (api) => {
    const c = await committee(api);
    const orig = png(40, 30, 5);
    const m = await uploaded(api, c, orig, { name: 'buyuk.png', size: '40,30' });
    const small = webpLike(80);
    const tooBig = await api.upload(c.sid, c.adminToken, webpLike(500), { type: 'image/webp', of: m.id });
    assert.equal(tooBig.status, 413, 'kucuk gorunum siniri ayri');
    assert.equal((await api.upload(c.sid, c.tokA, small, { type: 'image/webp', of: m.id })).status, 403);
    assert.equal((await api.upload(c.sid, c.adminToken, small, { type: 'image/webp', of: MID(7) })).status, 404, 'orijinali olmayan kimlik');
    assert.equal((await api.upload(c.sid, c.adminToken, small, { type: 'image/webp', of: '../../x' })).status, 404);
    // kucuk gorunum yokken ?v=p orijinali verir
    const before = await api.media(c.sid, m.id, c.adminToken, { query: '?v=p' });
    assert.equal(sha(before.buf), sha(orig));
    const p = await api.upload(c.sid, c.adminToken, small, { type: 'image/webp', of: m.id });
    assert.equal(p.status, 201, p.text);
    assert.deepEqual(p.data, { of: m.id, preview: { bytes: small.length, mime: 'image/webp' } });
    assert.equal((await api.upload(c.sid, c.adminToken, small, { type: 'image/webp', of: m.id })).status, 409, 'ikinci kez yazilmaz');
    const b = await c.admin.ok('bulletin:add', { text: 'Liman', visibility: { mode: 'public' }, media: [m.id] });
    assert.deepEqual(b.bulletin.media, [{ ...m, preview: { bytes: small.length, mime: 'image/webp' } }], 'ust bilgi diskten: kucuk gorunum dahil');
    const pv = await api.media(c.sid, m.id, c.tokA, { query: '?v=p' });
    assert.equal(pv.status, 200);
    assert.equal(pv.headers.get('content-type'), 'image/webp');
    assert.equal(sha(pv.buf), sha(small));
    assert.equal(pv.headers.get('etag'), `"${m.id}.p"`);
    // indirme her zaman orijinal (v=p verilse de)
    const dl = await api.media(c.sid, m.id, c.tokA, { query: '?v=p&dl=1' });
    assert.equal(sha(dl.buf), sha(orig));
    assert.equal(dl.headers.get('content-type'), 'image/png');
    // bultene baglandiktan sonra kucuk gorunum degistirilemez
    const m2 = await uploaded(api, c, png(10, 10, 6));
    await c.admin.ok('bulletin:add', { text: '', visibility: { mode: 'public' }, media: [m2.id] });
    assert.equal((await api.upload(c.sid, c.adminToken, small, { type: 'image/webp', of: m2.id })).status, 409);
  });
});

// ================================================================ sunum yolu (GET /api/sessions/:sid/media/:mid)

test('sunum: herkese acik bultenin gorselini delege ve gozlemci alir; indirilen dosyanin sha256 ozeti yuklenenle ayni', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api);
    const buf = Buffer.concat([png(64, 48, 9), Buffer.from('EXIF-benzeri-ek-veri-oldugu-gibi-kalir')]);
    const m = await uploaded(api, c, buf, { name: 'Liman Fotoğrafı.png', size: '64,48' });
    await c.admin.ok('bulletin:add', { text: 'Limanda hareketlilik', visibility: { mode: 'public' }, media: [m.id] });
    for (const tok of [c.adminToken, c.tokA, c.tokB, c.tokO]) {
      const r = await api.media(c.sid, m.id, tok);
      assert.equal(r.status, 200);
      assert.equal(r.buf.length, buf.length);
      assert.equal(sha(r.buf), sha(buf), 'yeniden sikistirma yok');
      const d = await api.media(c.sid, m.id, tok, { query: '?dl=1' });
      assert.equal(sha(d.buf), sha(buf));
      assert.equal(d.headers.get('content-disposition'), 'attachment; filename="Liman Fotografi.png"; filename*=UTF-8\'\'Liman%20Foto%C4%9Fraf%C4%B1.png');
    }
  });
});

test('sunum basliklari: sabit Content-Type, nosniff, yanita ozel CSP sandbox (genel CSP kapaliyken de), CORP, ETag ve 304, onbellek', async () => {
  await withServer({ csp: false }, async (api) => {
    const c = await committee(api);
    const buf = png(12, 12, 3);
    // adi html, turu png diye bildirilen ama gercekte PNG olan dosya: uzanti turden gelir
    const m = await uploaded(api, c, buf, { name: 'rapor.html' });
    assert.equal(m.name, 'rapor.png');
    await c.admin.ok('bulletin:add', { text: '', visibility: { mode: 'public' }, media: [m.id] });
    const r = await api.media(c.sid, m.id, c.tokA);
    assert.equal(r.headers.get('content-type'), 'image/png');
    assert.equal(r.headers.get('content-length'), String(buf.length));
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('content-security-policy'), "default-src 'none'; sandbox");
    assert.equal(r.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(r.headers.get('content-disposition'), 'inline');
    assert.equal(r.headers.get('cache-control'), 'private, no-cache');
    assert.equal(r.headers.get('etag'), `"${m.id}"`);
    const d = await api.media(c.sid, m.id, c.tokA, { query: '?dl=1' });
    assert.equal(d.headers.get('content-disposition'), 'attachment; filename="rapor.png"; filename*=UTF-8\'\'rapor.png');
    // kosullu istek: goren 304, gormeyen yine 404 (ETag varlik kahini olmaz)
    const again = await api.media(c.sid, m.id, c.tokA, { headers: { 'If-None-Match': `"${m.id}"` } });
    assert.equal(again.status, 304);
    assert.equal(again.buf.length, 0);
    assert.equal((await api.media(c.sid, m.id, c.tokA, { headers: { 'If-None-Match': '"baska"' } })).status, 200);
  });
  // genel CSP acikken de gorsel yaniti kendi (daha siki) politikasini tasir
  await withServer({ csp: true }, async (api) => {
    const c = await committee(api);
    const m = await uploaded(api, c, png(8, 8, 1));
    const r = await api.media(c.sid, m.id, c.adminToken);
    assert.equal(r.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  });
});

test('sunum suzmesi: secili taraflar bulteninde listede olmayan taraf 404 alir ve bu 404 var olmayan kimligin 404\'uyle ayni; gorunurluk daraltilinca ayni adres 404', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api);
    const buf = png(16, 16, 7);
    const m = await uploaded(api, c, buf, { name: 'gizli.png' });
    const b = (await c.admin.ok('bulletin:add', { text: 'Yalnız A', visibility: { mode: 'custom', allowedProfiles: [c.pa.id], allowedGroups: [] }, media: [m.id] })).bulletin;
    const seenByA = await api.media(c.sid, m.id, c.tokA);
    assert.equal(seenByA.status, 200);
    assert.equal(sha(seenByA.buf), sha(buf));
    const missing = await api.media(c.sid, MID(3), c.tokB);
    assert.equal(missing.status, 404);
    for (const tok of [c.tokB, c.tokO]) {
      for (const query of ['', '?v=p', '?dl=1']) {
        const r = await api.media(c.sid, m.id, tok, { query });
        assert.equal(r.status, 404, `gormeyen taraf ${query}`);
        assert.equal(r.text, missing.text, 'govde var olmayan kimlikle ayni');
        assert.equal(r.headers.get('content-type'), missing.headers.get('content-type'));
        assert.equal(r.headers.get('etag'), missing.headers.get('etag'), 'ETag de ayni (gorselin kimligini tasimaz)');
        assert.equal(String(r.headers.get('etag')).includes(m.id), false);
        assert.equal(r.headers.get('content-length'), missing.headers.get('content-length'));
        assert.equal(r.headers.get('content-disposition'), null);
        assert.equal(r.text.includes('gizli'), false, 'dosya adi sizmaz');
      }
      // kosullu istek de sizdirmaz
      assert.equal((await api.media(c.sid, m.id, tok, { headers: { 'If-None-Match': `"${m.id}"` } })).status, 404);
    }
    // gorunurluk yalniz Kriz Masasina daraltilir: A artik alamaz
    await c.admin.ok('bulletin:update', { id: b.id, visibility: { mode: 'admin' } });
    assert.equal((await api.media(c.sid, m.id, c.tokA)).status, 404);
    assert.equal((await api.media(c.sid, m.id, c.adminToken)).status, 200);
    // herkese acilir: gozlemci de alir
    await c.admin.ok('bulletin:update', { id: b.id, visibility: { mode: 'public' } });
    assert.equal((await api.media(c.sid, m.id, c.tokO)).status, 200);
    // bulten silinir: dosya da gider, herkes 404
    await c.admin.ok('bulletin:delete', { id: b.id });
    await kosulBekle(() => !fs.existsSync(path.join(api.dataDir, 'media', c.sid, m.id)), { ne: 'silinen bultenin dosyasi' });
    assert.equal((await api.media(c.sid, m.id, c.adminToken)).status, 404);
  });
});

test('sunum: kimlik yalniz Authorization basliginda (adresteki jeton islemez); bagsiz dosyayi yalniz Kriz Masasi alir; baska komite ve yol disi denemeler 404', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api);
    const other = await api.http('POST', '/api/sessions', { name: 'Öteki', adminUsername: 'masa2', adminPassword: ADMIN_PW });
    const buf = png(8, 8, 2);
    const m = await uploaded(api, c, buf);
    // jetonsuz ve adresinde jeton olan istek 401
    assert.equal((await api.media(c.sid, m.id, '')).status, 401);
    assert.equal((await api.media(c.sid, m.id, '', { query: `?token=${c.adminToken}` })).status, 401);
    assert.equal((await api.media(c.sid, m.id, '', { query: `?zt=${c.adminToken}` })).status, 401);
    // henuz yayinlanmamis (bagsiz) dosya: Kriz Masasi alir, delege ve gozlemci 404
    assert.equal(sha((await api.media(c.sid, m.id, c.adminToken)).buf), sha(buf));
    assert.equal((await api.media(c.sid, m.id, c.tokA)).status, 404);
    assert.equal((await api.media(c.sid, m.id, c.tokO)).status, 404);
    // baska komitenin Kriz Masasi: adresi bilse de 404
    assert.equal((await api.media(c.sid, m.id, other.data.token)).status, 404);
    assert.equal((await api.media(other.data.sessionId, m.id, other.data.token)).status, 404);
    assert.equal((await api.media(other.data.sessionId, m.id, c.adminToken)).status, 404);
    // yol disina cikma denemeleri (ham istek: fetch adresi kendisi duzeltir)
    const raw = (p) => new Promise((resolve, reject) => {
      const u = new URL(api.base);
      const req = http.request({ host: u.hostname, port: u.port, path: p, method: 'GET', headers: { Authorization: `Bearer ${c.adminToken}` } });
      req.on('response', (res) => { const ch = []; res.on('data', (x) => ch.push(x)); res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(ch).toString('utf8') })); });
      req.on('error', reject);
      req.end();
    });
    const sessionFile = `..%2F..%2Fsessions%2F${c.sid}.json`;
    for (const p of [
      `/api/sessions/${c.sid}/media/${sessionFile}`,
      `/api/sessions/${c.sid}/media/..%2f${m.id}`,
      `/api/sessions/${c.sid}/media/%2e%2e%2f%2e%2e%2fsessions%2f${c.sid}.json`,
      `/api/sessions/${c.sid}/media/../../sessions/${c.sid}.json`,
      `/api/sessions/${c.sid}/media/${m.id}.m`,
      `/api/sessions/${c.sid}/media/${m.id}%00.png`,
      `/api/sessions/..%2F${c.sid}/media/${m.id}`,
      `/api/sessions/${c.sid}/media/${m.id.toUpperCase()}`,
    ]) {
      const r = await raw(p);
      assert.ok(r.status === 404 || r.status === 400, `${p}: ${r.status}`);
      assert.equal(r.text.includes('passHash'), false, `${p}: oturum dosyasi sizmadi`);
      assert.equal(r.text.includes('scrypt$'), false);
    }
  });
});

test('DELETE: yalniz Kriz Masasi ve yalniz bagsiz dosya; bagli gorsel 409, delege 403', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api);
    const del = (mid, token, sid = c.sid) => api.http('DELETE', `/api/sessions/${sid}/media/${mid}`, undefined, { token });
    const m1 = await uploaded(api, c, png(8, 8, 1));
    const m2 = await uploaded(api, c, png(8, 8, 2));
    await c.admin.ok('bulletin:add', { text: 'bagli', visibility: { mode: 'public' }, media: [m2.id] });
    assert.equal((await del(m1.id, '')).status, 401);
    assert.equal((await del(m1.id, c.tokA)).status, 403);
    assert.equal((await del(m1.id, c.tokO)).status, 403);
    assert.equal((await del('md_..%2F..', c.adminToken)).status, 404);
    const bound = await del(m2.id, c.adminToken);
    assert.equal(bound.status, 409, bound.text);
    assert.ok(bound.data.errorEn);
    assert.ok(fs.existsSync(path.join(api.dataDir, 'media', c.sid, m2.id)));
    const ok = await del(m1.id, c.adminToken);
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.data, { ok: true, removed: 1 });
    assert.equal(fs.existsSync(path.join(api.dataDir, 'media', c.sid, m1.id)), false);
    assert.deepEqual((await del(m1.id, c.adminToken)).data, { ok: true, removed: 0 }, 'ikinci silme zararsiz');
  });
});

// ================================================================ soket (bulletin:add / update / delete + dosyalar)

test('soket: delege gorselli bulten gonderemez; var olmayan ve baska bultene bagli kimlik reddedilir; delegeye media gider, gorunurluk gitmez', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api);
    const a = await api.connect(c.tokA);
    const b = await api.connect(c.tokB);
    const m1 = await uploaded(api, c, png(20, 10, 1), { name: 'bir.png', size: '20,10' });
    const m2 = await uploaded(api, c, jpegLike(200, 3), { type: 'image/jpeg', name: 'iki.jpg', size: '30,20' });
    // delege
    const r = await a.op('bulletin:add', { text: 'delege', visibility: { mode: 'public' }, media: [m1.id] });
    assert.equal(r.ok, false);
    assert.match(r.error, /yalnız Kriz Masası/);
    // var olmayan kimlik ve bozuk kimlik
    for (const media of [[MID(5)], ['md_../../x'], [m1.id, m1.id], [{ id: MID(6) }]]) {
      const bad = await c.admin.op('bulletin:add', { text: 'x', visibility: { mode: 'public' }, media });
      assert.equal(bad.ok, false, JSON.stringify(media));
      assert.ok(bad.error && bad.errorEn);
    }
    assert.equal((c.admin.state().bulletins || []).length, 0);
    // yalniz A'ya: gorsel + not
    const nb = (await c.admin.ok('bulletin:add', { text: 'Liman', visibility: { mode: 'custom', allowedProfiles: [c.pa.id], allowedGroups: [] }, media: [m1.id, m2.id] })).bulletin;
    assert.deepEqual(nb.media.map((m) => [m.id, m.mime, m.name, m.w, m.h]), [[m1.id, 'image/png', 'bir.png', 20, 10], [m2.id, 'image/jpeg', 'iki.jpg', 30, 20]]);
    await bariyer(a);
    await bariyer(b);
    const got = a.patches().flatMap((p) => (p.bulletins && p.bulletins.upsert) || []);
    assert.equal(got.length, 1);
    assert.deepEqual(Object.keys(got[0]), ['id', 'text', 'createdAt', 'updatedAt', 'media']);
    assert.deepEqual(got[0].media, nb.media);
    assert.equal(JSON.stringify(a.patches()).includes(c.pa.id), false, 'gorunurluk listesi delegeye gitmez');
    assert.equal(b.patches().some((p) => p.bulletins), false, 'listede olmayan tarafa hicbir sey gitmez');
    assert.equal(JSON.stringify(b.msgs).includes(m1.id), false, 'gorsel kimligi gormeyen tarafa sizmaz');
    // ayni gorsel ikinci bultene baglanamaz
    const dup = await c.admin.op('bulletin:add', { text: 'ikinci', visibility: { mode: 'public' }, media: [m1.id] });
    assert.equal(dup.ok, false);
    assert.match(dup.error, /başka bir bültene bağlı/);
    // yeni baglanan delege tam durumda gorseli gorur; gormeyen tarafin durumunda bulten yok
    const a2 = await api.connect(c.tokA);
    assert.deepEqual(a2.state().bulletins.map((x) => x.media.map((m) => m.id)), [[m1.id, m2.id]]);
    const b2 = await api.connect(c.tokB);
    assert.equal((b2.state().bulletins || []).length, 0);
    assert.equal(JSON.stringify(b2.state()).includes('md_'), false);
  });
});

test('soket: yalniz gorunurluk degisince delegeye yama gitmez; gorsel listesi degisince updatedAt oynar; cikarilan ve silinen bultenin dosyalari diskten kalkar', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api);
    const a = await api.connect(c.tokA);
    const dir = path.join(api.dataDir, 'media', c.sid);
    const [m1, m2, m3] = [await uploaded(api, c, png(8, 8, 1)), await uploaded(api, c, png(8, 8, 2)), await uploaded(api, c, png(8, 8, 3))];
    await api.upload(c.sid, c.adminToken, webpLike(40), { type: 'image/webp', of: m1.id });
    const nb = (await c.admin.ok('bulletin:add', { text: '', visibility: { mode: 'public' }, media: [m1.id, m2.id] })).bulletin;
    assert.equal(nb.text, '', 'yalniz gorselden olusan bulten');
    await bariyer(a);
    const n0 = a.patches().length;
    // yalniz gorunurluk: A hala goruyor, kopyasi ayni -> yama yok, updatedAt ayni
    const v = (await c.admin.ok('bulletin:update', { id: nb.id, visibility: { mode: 'custom', allowedProfiles: [c.pa.id], allowedGroups: [] } })).bulletin;
    assert.equal(v.updatedAt, nb.updatedAt);
    await bariyer(a);
    assert.equal(a.patches().length, n0, 'yalniz gorunurluk degisince goren delegeye yama gitmez');
    // gorsel listesi degisir: m1 cikar, m3 girer
    await wait(3);
    const u = (await c.admin.ok('bulletin:update', { id: nb.id, media: [m3.id, m2.id] })).bulletin;
    assert.ok(u.updatedAt > nb.updatedAt, 'gorsel degisince updatedAt oynar');
    assert.deepEqual(u.media.map((m) => m.id), [m3.id, m2.id]);
    await bariyer(a);
    const last = a.patches().at(-1).bulletins.upsert[0];
    assert.deepEqual(last.media.map((m) => m.id), [m3.id, m2.id]);
    await kosulBekle(() => !fs.existsSync(path.join(dir, m1.id)), { ne: 'cikarilan gorselin dosyasi' });
    assert.deepEqual(fs.readdirSync(dir).filter((n) => n.startsWith(m1.id)), [], 'orijinal, kucuk gorunum ve ust bilgi birlikte gider');
    assert.ok(fs.existsSync(path.join(dir, m2.id)) && fs.existsSync(path.join(dir, m3.id)));
    assert.equal((await api.media(c.sid, m1.id, c.adminToken)).status, 404);
    // bulten silinir: kalan iki dosya da gider
    await c.admin.ok('bulletin:delete', { id: nb.id });
    await kosulBekle(() => fs.readdirSync(dir).length === 0, { ne: 'silinen bultenin dosyalari' });
    assert.deepEqual(await api.srv.db.media.usage(c.sid), { bytes: 0, files: 0 });
  });
});

// ================================================================ yasam dongusu

test('GR-6: gorsel baytlari oturum dosyasina, yedege ve soket durumuna girmez (boyut gorselle buyumez)', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api);
    const before = async () => {
      await api.srv.db.flush();
      return fs.statSync(path.join(api.dataDir, 'sessions', `${c.sid}.json`)).size;
    };
    const size0 = await before();
    // 200 KB'lik gorsel (sikismayan icerik)
    const big = Buffer.concat([png(8, 8, 1), crypto.randomBytes(200 * 1024)]);
    const m = await uploaded(api, c, big, { name: 'buyuk.png', size: '8,8' });
    const nb = (await c.admin.ok('bulletin:add', { text: 'Büyük görsel', visibility: { mode: 'public' }, media: [m.id] })).bulletin;
    const size1 = await before();
    assert.ok(size1 - size0 < 2000, `oturum dosyasi ${size1 - size0} bayt buyudu`);
    const stored = JSON.parse(fs.readFileSync(path.join(api.dataDir, 'sessions', `${c.sid}.json`), 'utf8'));
    assert.deepEqual(stored.bulletins[0].media, nb.media, 'oturum dosyasinda yalniz ust bilgi');
    assert.ok(JSON.stringify(nb.media[0]).length < 250, 'bultendeki gorsel kaydi kucuk');
    // yedek
    assert.equal(await api.srv.backups.runOnce(), 1);
    const bdir = path.join(api.dataDir, 'backups', c.sid);
    const files = fs.readdirSync(bdir);
    assert.ok(files.length >= 1);
    for (const f of files) {
      const st = fs.statSync(path.join(bdir, f));
      assert.ok(st.size < 50 * 1024, `yedek ${f} ${st.size} bayt`);
      assert.equal(fs.readFileSync(path.join(bdir, f), 'utf8').includes(m.id), true, 'yedek gorselin kimligini (ust bilgi) tasir');
    }
    // soket durumu
    const fresh = await api.connect(c.tokA);
    assert.ok(JSON.stringify(fresh.state()).length < 100 * 1024, 'tam durum gorsel baytini tasimaz');
    // proje disa aktarma: baytlar yok; ice aktarilan komitede media alani yok
    const exp = await api.http('GET', `/api/sessions/${c.sid}/export`, undefined, { token: c.adminToken });
    assert.equal(exp.status, 200);
    assert.ok(exp.text.length < 100 * 1024, 'proje dosyasi gorsel baytini tasimaz');
    const imp = await api.http('POST', '/api/sessions/import', { project: exp.data });
    assert.equal(imp.status, 201, imp.text);
    const copy = api.srv.db.get(imp.data.sessionId);
    assert.deepEqual(copy.bulletins.map((b) => [b.text, 'media' in b]), [['Büyük görsel', false]]);
  });
});

test('GR-5: arsivle ve geri getir: gorseller komiteyle gider ve doner; sil: gorseller cop klasorunde', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api, 'Arşiv Görsel');
    const buf = png(24, 24, 8);
    const m = await uploaded(api, c, buf, { name: 'arsiv.png' });
    await api.upload(c.sid, c.adminToken, webpLike(60), { type: 'image/webp', of: m.id });
    await c.admin.ok('bulletin:add', { text: 'Arşivlenecek', visibility: { mode: 'public' }, media: [m.id] });
    const live = path.join(api.dataDir, 'media', c.sid);
    assert.deepEqual(fs.readdirSync(live).sort(), [m.id, `${m.id}.m`, `${m.id}.p`].sort());
    await c.admin.ok('session:archive');
    const arch = path.join(api.dataDir, 'archive', c.sid, 'media');
    await kosulBekle(() => fs.existsSync(arch), { ne: 'arsivdeki gorsel klasoru' });
    assert.equal(fs.existsSync(live), false, 'gorseller media/ altinda sahipsiz kalmaz');
    assert.equal(sha(fs.readFileSync(path.join(arch, m.id))), sha(buf));
    // arsivdeyken eski jetonla gorsel alinamaz
    assert.equal((await api.media(c.sid, m.id, c.adminToken)).status, 401);
    const back = await api.http('POST', '/api/sessions/unarchive', { code: c.code, username: 'masa', password: ADMIN_PW });
    assert.equal(back.status, 200, back.text);
    assert.deepEqual(fs.readdirSync(live).sort(), [m.id, `${m.id}.m`, `${m.id}.p`].sort(), 'geri gelen komite gorselleriyle doner');
    assert.equal(fs.existsSync(arch), false);
    const got = await api.media(c.sid, m.id, back.data.token);
    assert.equal(sha(got.buf), sha(buf));
    assert.equal((await api.srv.db.media.usage(c.sid)).files, 1, 'kullanim sayaci tasimadan sonra yeniden kurulur');
    // sil: cop klasorune
    const admin2 = await api.connect(back.data.token);
    const r = await admin2.ok('session:delete', { confirm: 'Arşiv Görsel' });
    assert.equal(r.deleted, true);
    const trashMedia = path.join(api.dataDir, r.dir, 'media');
    await kosulBekle(() => fs.existsSync(trashMedia), { ne: 'coptaki gorsel klasoru' });
    assert.equal(sha(fs.readFileSync(path.join(trashMedia, m.id))), sha(buf));
    assert.equal(fs.existsSync(live), false, 'silinen komitenin gorselleri sunucunun canli klasorunde kalmaz');
  });
});

test('supurme (sunucu): yayinlanmayan ve 24 saatten eski yukleme silinir; bultene bagli ve yeni yukleme kalir', async () => {
  await withServer({ mediaSweepMs: 0 }, async (api) => {
    const c = await committee(api);
    const bound = await uploaded(api, c, png(8, 8, 1));
    const oldOrphan = await uploaded(api, c, png(8, 8, 2));
    const fresh = await uploaded(api, c, png(8, 8, 3));
    await c.admin.ok('bulletin:add', { text: 'bagli', visibility: { mode: 'admin' }, media: [bound.id] });
    const dir = path.join(api.dataDir, 'media', c.sid);
    const old = new Date(Date.now() - MEDIA_ORPHAN_MS - 60000);
    for (const id of [bound.id, oldOrphan.id]) for (const suf of ['', '.m']) fs.utimesSync(path.join(dir, id + suf), old, old);
    assert.equal(await api.srv.sweepMedia(), 1);
    assert.deepEqual(fs.readdirSync(dir).filter((n) => MEDIA_ID_RE.test(n)).sort(), [bound.id, fresh.id].sort());
    assert.equal(await api.srv.sweepMedia(), 0);
    assert.equal((await api.media(c.sid, bound.id, c.adminToken)).status, 200);
  });
});

// ================================================================ istemci (sahte DOM, sahte soket, sahte fetch)
// Gelismeler paneli ve public/js/mediabox.js: yazma kutusu, kart, bildirim, cevrimdisi yer tutucu, blob adresinin
// birakilmasi; genel.md G-5 (gizli panel bastan cizilmez) ve G-8 (bildirim metni).

class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.data = String(text); this.parentNode = null; }
  get textContent() { return this.data; }
}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.className = '';
    this.value = '';
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c),
      contains: (c) => cls.has(c) || this.className.split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
  }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener() {}
  append(...nodes) { for (const n of nodes) { n.parentNode = this; this.childNodes.push(n); } }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  closest() { return null; }
  focus() {}
  scrollIntoView() {}
  has(c) { return this.className.split(' ').includes(c) || this.classList.contains(c); }
  querySelectorAll(sel) {
    const out = [];
    const want = sel.split(',').map((x) => x.trim());
    const match = (n) => want.some((w) => (w === '[data-zm-write]' ? !!n.dataset.zmWrite : w.startsWith('.') ? n.className.split(' ').includes(w.slice(1)) : n.tagName === w.toUpperCase()));
    const walk = (n) => { for (const c of n.children) { if (match(c)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  all() {
    const out = [];
    const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } };
    walk(this);
    return out;
  }
}

function memStore() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}

// Sahte sunucu (fetch): yukleme, gorsel sunumu, silme ve sinir bilgisi. calls: [{ method, url }]
function fakeMediaServer() {
  const srv = {
    calls: [], files: new Map(), seq: 0, uploadGate: null, offline: false, missing: new Set(),
    meta(id, extra = {}) { return { id, mime: 'image/png', bytes: 1234, name: 'foto.png', w: 800, h: 600, ...extra }; },
  };
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  srv.fetch = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    const u = String(url);
    srv.calls.push({ method, url: u });
    if (srv.offline) throw new TypeError('Failed to fetch');
    const m = /^\/api\/sessions\/[^/]+\/media(?:\/([^?]+))?(\?.*)?$/.exec(u);
    if (!m) return json(404, { error: 'yok', errorEn: 'none' });
    const [, mid, query = ''] = m;
    if (method === 'GET' && !mid) return json(200, { maxBytes: 5000, totalBytes: 100000, perBulletin: 4, usedBytes: 0, files: 0 });
    if (method === 'POST') {
      if (srv.uploadGate) await srv.uploadGate;
      const of = init.headers['X-Nomos-Media-Of'];
      if (of) return json(201, { of, preview: { bytes: 10, mime: 'image/webp' } });
      const id = MID(++srv.seq + 40);
      const name = decodeURIComponent(init.headers['X-Nomos-Media-Name'] || '');
      const head = srv.meta(id, { bytes: init.body.size, name: mediaFileName(name, init.body.type), mime: init.body.type, w: 0, h: 0 });
      srv.files.set(id, head);
      return json(201, { media: head });
    }
    if (method === 'DELETE') { srv.files.delete(mid); return json(200, { ok: true, removed: 1 }); }
    if (srv.missing.has(mid)) return json(404, { error: 'Görsel bulunamadı', errorEn: 'Image not found' });
    return new Response(new Blob([`bayt-${mid}${query}`], { type: 'image/png' }), { status: 200, headers: { 'Content-Type': 'image/png' } });
  };
  return srv;
}

let client = null;
async function browser() {
  if (client) return client;
  const local = memStore();
  local.setItem('nomos.lang', 'tr');
  local.setItem('nomos.auth', JSON.stringify({ token: 'jeton-'.padEnd(30, 'x') }));
  globalThis.localStorage = local;
  globalThis.sessionStorage = memStore();
  globalThis.window = globalThis;
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  globalThis.Node = FakeNode;
  const roots = new Map();
  globalThis.document = {
    documentElement: new FakeEl('html'),
    body: new FakeEl('body'),
    activeElement: null,
    createElement: (tag) => new FakeEl(tag),
    createTextNode: (text) => new FakeText(text),
    getElementById: (id) => roots.get(id) || null,
    querySelector: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const root = new FakeEl('div');
  const toasts = new FakeEl('div');
  const badge = new FakeEl('span');
  roots.set('panel-updates', root);
  roots.set('toast-root', toasts);
  roots.set('left-tab-updates-badge', badge);
  const srv = fakeMediaServer();
  globalThis.fetch = (...a) => srv.fetch(...a);
  // blob adreslerinin birakilmasini izle
  const revoked = [];
  const realRevoke = URL.revokeObjectURL.bind(URL);
  URL.revokeObjectURL = (u) => { revoked.push(u); realRevoke(u); };
  const { store } = await import('../../public/js/store.js');
  const i18n = await import('../../shared/i18n.js');
  const api = await import('../../public/js/api.js');
  const panel = await import('../../public/js/panels/updates.js');
  const box = await import('../../public/js/mediabox.js');
  const { s, admin, d1, d2 } = pureSession();
  let rev = 100;
  const sent = [];
  // Sunucu sirasi (server/realtime.js): once yama, sonra ack. ctx.media sahte sunucudaki yuklemelerden.
  globalThis.io = () => {
    const sock = {
      connected: true, auth: {},
      on() { return sock; },
      emit(ev, payload, ack) {
        if (ev !== 'op') return;
        sent.push(payload);
        let res;
        try {
          res = applyOp(s, admin, payload, { media: Object.fromEntries(srv.files) });
        } catch (e) { setTimeout(() => ack({ ok: false, error: e.message, errorEn: e.messageEn }), 5); return; }
        setTimeout(() => {
          const up = res.data.bulletin ? [res.data.bulletin] : [];
          store.applyPatch({ rev: ++rev, bulletins: { upsert: up, remove: up.length ? [] : [payload.id] } });
          setTimeout(() => ack({ ok: true, data: res.data }), 10);
        }, 5);
      },
      removeAllListeners() {}, disconnect() { sock.connected = false; },
    };
    return sock;
  };
  client = {
    store, roots, root, toasts, badge, srv, revoked, i18n, api, panel, box, s, admin, d1, d2, sent,
    nextRev: () => ++rev,
    toastTexts: () => toasts.children.map((n) => n.children[0] ? n.children[0].textContent : n.textContent),
    byClass: (c) => root.all().filter((n) => n.has(c)),
    button: (text) => root.all().find((n) => n.tagName === 'BUTTON' && (n.textContent.trim() === text || n.getAttribute('title') === text)),
    click: (node) => node.listeners.click[0]({ preventDefault() {}, stopPropagation() {} }),
  };
  return client;
}

const pngFile = (name, bytes = 300, type = 'image/png') => new File([Buffer.alloc(bytes, 1)], name, { type });

test('istemci: yazma kutusu gorselle bos metni yayinlar; yukleme surerken yayin kapali; G-8 bildirim metni gorunurlugu soyler', async () => {
  const c = await browser();
  const { store, srv, s, admin } = c;
  store.setState({ ...buildFullState(s), me: { ...admin } });
  c.api.connectSocket('jeton');
  store.setConnected(true);
  c.panel.initUpdatesPanel();
  store.setState({ ...buildFullState(s), me: { ...admin } });
  await wait(80);
  const input = c.byClass('upd-file')[0];
  assert.ok(input, 'dosya secici');
  assert.equal(input.getAttribute('accept'), 'image/png,image/jpeg,image/webp,image/gif');
  assert.ok(c.button('Görsel ekle'), 'Gorsel ekle dugmesi');
  assert.equal(c.button('Görsel ekle').dataset.zmWrite, '1', 'baglanti yokken kapanan yazan denetim');
  const submitBtn = () => c.byClass('upd-submit')[0];
  // on denetim: tur ve boyut (sunucuya gitmeden iki dilli hata)
  input.files = [pngFile('belge.svg', 50, 'image/svg+xml'), pngFile('dev.png', 9000)];
  input.listeners.change.forEach((fn) => fn());
  await wait(30);
  assert.equal(c.byClass('upd-attach-item').length, 0);
  assert.ok(c.toastTexts().some((x) => x.includes('belge.svg') && x.includes('yalnız PNG, JPEG, WebP ve GIF')), JSON.stringify(c.toastTexts()));
  assert.ok(c.toastTexts().some((x) => x.includes('dev.png') && x.includes('en fazla')), 'boyut siniri sunucudan (5000 bayt)');
  assert.equal(srv.calls.some((x) => x.method === 'POST'), false, 'uymayan dosya yuklenmez');
  // yukleme: surerken dugme kapali ve nedenini soyler
  let open;
  srv.uploadGate = new Promise((r) => { open = r; });
  input.files = [pngFile('Liman Fotoğrafı.png')];
  input.listeners.change.forEach((fn) => fn());
  await wait(40);
  assert.equal(c.byClass('upd-attach-item').length, 1);
  assert.match(c.byClass('upd-attach-item')[0].textContent, /Liman Fotoğrafı\.png.*Yükleniyor/);
  assert.equal(submitBtn().disabled, true, 'yukleme surerken yayin kapali');
  assert.equal(submitBtn().textContent, 'Görsel yükleniyor…');
  assert.equal(c.byClass('upd-exif-note')[0].hidden, false, 'ust bilgi (EXIF) uyarisi gorsel eklenince gorunur');
  assert.match(c.byClass('upd-exif-note')[0].textContent, /çekim yeri ve cihaz bilgisi/);
  // not yazili olsa da yukleme bitmeden gonderilmez (gorselsiz yarim bulten cikmasin)
  const areaNow = c.root.all().find((n) => n.tagName === 'TEXTAREA');
  areaNow.value = 'Not hazır, görsel yolda';
  c.click(submitBtn());
  await wait(20);
  assert.equal(c.sent.length, 0, 'yukleme bitmeden op gitmez');
  assert.ok(c.toastTexts().some((x) => /yükleme bitince yayınlayabilirsiniz/.test(x)));
  areaNow.value = '';
  open();
  srv.uploadGate = null;
  await wait(60);
  assert.match(c.byClass('upd-attach-item')[0].textContent, /Yüklendi/);
  assert.equal(submitBtn().disabled, false);
  assert.equal(submitBtn().textContent, 'Sadece Kriz Masası için kaydet');
  // metin bos, gorsel var: yayinlanir. Varsayilan gorunurluk "Sadece Kriz Masasi": bildirim "yayinlandi" DEMEZ (G-8)
  c.click(submitBtn());
  await wait(120);
  assert.equal(c.sent.length, 1);
  assert.equal(c.sent[0].kind, 'bulletin:add');
  assert.equal(c.sent[0].text, '');
  assert.deepEqual(c.sent[0].media, [MID(41)]);
  assert.ok(c.toastTexts().includes('Bülten kaydedildi (yalnız Kriz Masası görür)'), JSON.stringify(c.toastTexts()));
  assert.equal(c.toastTexts().some((x) => /yayınlandı/.test(x)), false, 'Kriz Masasina ozel bulten "yayinlandi" demez');
  assert.equal(c.toastTexts().some((x) => x.startsWith('Yeni bülten')), false, 'kendi gorselli bultenine bildirim yok');
  assert.equal(srv.calls.some((x) => x.method === 'DELETE'), false, 'yayinlanan gorsel sunucudan silinmez');
  assert.equal(c.byClass('upd-attach-item').length, 0, 'kutu bosaldi');
  assert.equal(s.bulletins.at(-1).media[0].id, MID(41));
  // karttaki gorsel: dugme, alt metni (not yok: "Bülten görseli 1/1, saat")
  const thumb = c.byClass('upd-media-btn')[0];
  assert.ok(thumb, 'kartta gorsel dugmesi');
  assert.match(thumb.getAttribute('aria-label'), /^Görseli büyüt: Bülten görseli 1\/1, /);
  assert.match(thumb.children[0].getAttribute('alt'), /^Bülten görseli 1\/1, /);
  // "Herkes" ve "Secili taraflar" bildirimleri; gorselsiz bultende istek eskisiyle ayni (media alani yok)
  const sel = () => root(c).find((n) => n.tagName === 'SELECT' && n.className.includes('upd-vis'));
  const area = () => root(c).find((n) => n.tagName === 'TEXTAREA');
  sel().value = 'public';
  sel().listeners.change.forEach((fn) => fn({ target: sel() }));
  area().value = 'Herkese not';
  area().listeners.input.forEach((fn) => fn());
  c.click(submitBtn());
  await wait(120);
  assert.equal('media' in c.sent[1], false, 'gorselsiz bultende media alani gitmez');
  assert.ok(c.toastTexts().includes('Bülten herkese yayınlandı'));
  c.i18n.setLang('en', { reload: false });
  try {
    sel().value = 'public';
    sel().listeners.change.forEach((fn) => fn({ target: sel() }));
    area().value = 'For everyone';
    area().listeners.input.forEach((fn) => fn());
    c.click(submitBtn());
    await wait(120);
    assert.ok(c.toastTexts().includes('Bulletin published to everyone'));
    area().value = 'Staff only';
    area().listeners.input.forEach((fn) => fn());
    c.click(submitBtn());
    await wait(120);
    assert.ok(c.toastTexts().includes('Bulletin saved (only the Crisis Staff can see it)'));
  } finally {
    c.i18n.setLang('tr', { reload: false });
  }
  // Vazgec: yuklenip yayinlanmayan gorsel sunucudan da silinir
  input.files = [pngFile('vazgec.png')];
  input.listeners.change.forEach((fn) => fn());
  await wait(60);
  assert.equal(c.byClass('upd-attach-item').length, 1);
  const lastId = [...srv.files.keys()].at(-1);
  c.click(c.button('Vazgeç'));
  await wait(30);
  assert.ok(srv.calls.some((x) => x.method === 'DELETE' && x.url.endsWith(`/media/${lastId}`)), 'Vazgec DELETE cagirir');
  assert.equal(c.byClass('upd-attach-item').length, 0);
});

const root = (c) => c.root.all();

test('istemci: kart gorseli fetch + blob ile gelir (jeton adreste degil); alt metni; "Yeni bülten: 2 görsel"; 404 ve cevrimdisi yer tutucu; bulten kalkinca blob birakilir', async () => {
  const c = await browser();
  const { store, srv, s, admin, d1 } = c;
  c.box.resetMedia();
  // delege gorunumu: iki gorselli notlu bulten
  const ctx = { media: { [MID(1)]: metaOf(MID(1), { preview: { bytes: 50, mime: 'image/webp' } }), [MID(2)]: metaOf(MID(2)), [MID(3)]: metaOf(MID(3)), [MID(4)]: metaOf(MID(4)), [MID(5)]: metaOf(MID(5)) } };
  const b1 = applyOp(s, admin, { kind: 'bulletin:add', text: 'Limanda hareketlilik', visibility: { mode: 'public' }, media: [MID(1), MID(2)] }, ctx).data.bulletin;
  const delegateState = () => {
    const full = buildFullState(s);
    return { ...full, bulletins: full.bulletins.map((b) => viewOfBulletin(d1, b)).filter(Boolean), me: { ...d1 } };
  };
  srv.calls.length = 0;
  store.setState(delegateState());
  store.emit('viewAs');
  await wait(120);
  const cards = () => c.byClass('upd-media-btn');
  const mine = () => cards().filter((n) => [MID(1), MID(2)].includes(n.dataset.mediaId));
  assert.equal(mine().length, 2);
  assert.equal(c.byClass('upd-file').length, 0, 'delegede yukleme alani yok');
  assert.equal(c.button('Görsel ekle'), undefined);
  for (const n of mine()) {
    assert.equal(n.tagName, 'BUTTON');
    assert.equal(n.getAttribute('aria-label'), 'Görseli büyüt: Limanda hareketlilik');
    const img = n.children.find((x) => x.tagName === 'IMG');
    assert.equal(img.getAttribute('alt'), 'Limanda hareketlilik', 'alt notun basi');
    assert.equal(img.hidden, false, 'gorsel yuklendi');
    assert.match(String(img.src), /^blob:/, 'blob adresi (jeton adreste degil)');
  }
  const got = srv.calls.filter((x) => x.method === 'GET' && /\/media\/md_/.test(x.url)).map((x) => x.url);
  assert.ok(got.some((u) => u.endsWith(`/media/${MID(1)}?v=p`)), 'kucuk gorunumu olan gorselde ?v=p istenir');
  assert.ok(got.some((u) => u.endsWith(`/media/${MID(2)}`)), 'kucuk gorunumu olmayanda orijinal');
  assert.equal(got.some((u) => /token|zt=|jeton/.test(u)), false, 'jeton adrese yazilmaz');
  const url1 = String(mine()[0].children[0].src);
  // yeniden cizimde ayni blob kullanilir, ikinci istek yok
  const n0 = srv.calls.length;
  store.applyPatch({ rev: c.nextRev(), bulletins: { upsert: [], remove: [] } });
  await wait(80);
  assert.equal(String(mine()[0].children[0].src), url1);
  assert.equal(srv.calls.length, n0, 'onbellekteki gorsel yeniden istenmez');
  // yalniz gorselden olusan yeni bulten: bildirim "Yeni bülten: 2 görsel", alt "Bülten görseli 1/2, ..."
  const b2 = applyOp(s, admin, { kind: 'bulletin:add', text: '', visibility: { mode: 'public' }, media: [MID(3), MID(4)] }, ctx).data.bulletin;
  srv.missing.add(MID(4));
  store.applyPatch({ rev: c.nextRev(), bulletins: { upsert: [viewOfBulletin(d1, b2)], remove: [] } });
  await wait(120);
  assert.ok(c.toastTexts().includes('Yeni bülten: 2 görsel'), JSON.stringify(c.toastTexts()));
  const n3 = cards().find((n) => n.dataset.mediaId === MID(3));
  assert.match(n3.getAttribute('aria-label'), /^Görseli büyüt: Bülten görseli 1\/2, /);
  const n4 = cards().find((n) => n.dataset.mediaId === MID(4));
  assert.match(n4.textContent, /Bu görsel artık sunucuda yok/, 'dosyasi olmayan gorsel yer tutucu gosterir');
  assert.equal(n4.children[0].hidden, true);
  c.i18n.setLang('en', { reload: false });
  try {
    assert.equal(c.box.bulletinToastText({ text: '', media: [{}, {}] }), 'New bulletin: 2 images');
    assert.equal(c.box.bulletinToastText({ text: '', media: [{}] }), 'New bulletin: 1 image');
    assert.equal(c.box.fmtBytes(1258291), '1.2 MB');
  } finally {
    c.i18n.setLang('tr', { reload: false });
  }
  assert.equal(c.box.fmtBytes(1258291), '1,2 MB');
  assert.equal(c.box.fmtBytes(2048), '2 KB');
  // cevrimdisi: yuklenmis gorsel gorunmeye devam eder; yeni gorsel yer tutucu, baglanti gelince kendiliginden yuklenir
  store.setConnected(false);
  srv.offline = true;
  const b3 = applyOp(s, admin, { kind: 'bulletin:add', text: 'Çevrimdışı gelen', visibility: { mode: 'public' }, media: [MID(5)] }, ctx).data.bulletin;
  store.applyPatch({ rev: c.nextRev(), bulletins: { upsert: [viewOfBulletin(d1, b3)], remove: [] } });
  await wait(100);
  const n5 = () => cards().find((n) => n.dataset.mediaId === MID(5));
  assert.match(n5().textContent, /Bağlantı yok: görsel bağlantı gelince yüklenir/);
  assert.equal(String(mine()[0].children[0].src), url1, 'yuklenmis blob cevrimdisi da gorunur');
  srv.offline = false;
  store.setConnected(true);
  await wait(120);
  assert.equal(n5().children[0].hidden, false, 'baglanti gelince kendiliginden yuklendi');
  assert.match(String(n5().children[0].src), /^blob:/);
  // bulten akistan kalkinca blob adresleri birakilir
  c.revoked.length = 0;
  store.applyPatch({ rev: c.nextRev(), bulletins: { upsert: [], remove: [b1.id] } });
  await wait(100);
  assert.equal(mine().length, 0);
  assert.ok(c.revoked.includes(url1), 'kalkan bultenin blob adresi birakildi');
  assert.equal(c.revoked.includes(String(n5().children[0].src)), false, 'duran bultenin adresi birakilmaz');
});

test('genel.md G-5: Gelismeler paneli gizliyken akis bastan cizilmez; rozet ve bildirim guncel kalir; sekme acilinca bir kez cizilir', async () => {
  const c = await browser();
  const { store, s, admin, d1 } = c;
  const feed = () => c.byClass('upd-bulletin').length;
  await wait(60);
  const before = feed();
  const first = c.root.all()[0];
  const unreadBefore = c.byClass('unread').length;
  const badgeBefore = c.badge.hidden ? 0 : Number(c.badge.textContent);
  assert.equal(badgeBefore, unreadBefore, 'rozet okunmamis bulten sayisi (haritada yenilik yok)');
  c.root.hidden = true; // main.js selectTab: baska sekme acik
  const nb = applyOp(s, admin, { kind: 'bulletin:add', text: 'Gizliyken gelen', visibility: { mode: 'public' } }, {}).data.bulletin;
  store.applyPatch({ rev: c.nextRev(), bulletins: { upsert: [viewOfBulletin(d1, nb)], remove: [] } });
  await wait(100);
  assert.equal(feed(), before, 'gizli panelde akis yeniden kurulmadi');
  assert.equal(c.root.all()[0], first, 'dugumler oldugu gibi');
  assert.equal(c.root.textContent.includes('Gizliyken gelen'), false);
  assert.equal(c.badge.hidden, false, 'sekme rozeti guncel');
  assert.equal(c.badge.textContent, String(badgeBefore + 1));
  assert.ok(c.toastTexts().includes('Yeni bülten: Gizliyken gelen'), 'bildirim gizliyken de cikar');
  // baska sekmenin olayi cizdirmez
  store.emit('leftTab', 'layers');
  await wait(20);
  assert.equal(c.root.textContent.includes('Gizliyken gelen'), false);
  // sekme acilir
  c.root.hidden = false;
  store.emit('leftTab', 'updates');
  await wait(20);
  assert.equal(feed(), before + 1, 'sekme acilinca cizildi');
  assert.equal(c.root.textContent.includes('Gizliyken gelen'), true);
  assert.equal(c.byClass('unread').length, unreadBefore + 1, 'okunmamis isareti');
  // kirli degilken sekme olayi yeniden cizmez
  const node = c.byClass('upd-bulletin')[0];
  store.emit('leftTab', 'updates');
  assert.equal(c.byClass('upd-bulletin')[0], node);
});

test('istemci kaynak: gorsel adresinde jeton yok, innerHTML yok, yeni metinler iki dilli, yeni sabit renk yok', () => {
  const box = read('public/js/mediabox.js');
  const api = read('public/js/api.js');
  const panel = read('public/js/panels/updates.js');
  const css = read('public/css/panels.css');
  assert.equal(/innerHTML|insertAdjacentHTML|document\.write/.test(box), false, 'kullanici icerigi HTML olarak basilmaz');
  assert.equal(/[?&](token|zt)=/.test(box + api.slice(api.indexOf('bulten gorselleri'))), false, 'jeton adrese yazilmaz');
  assert.match(api, /Authorization: `Bearer \$\{token\}`/);
  assert.match(box, /URL\.createObjectURL/);
  assert.match(box, /URL\.revokeObjectURL/);
  // gorunur metinler t('tr', 'en') ile
  for (const tr of ['Orijinali indir ({size})', 'Görseli büyüt: {alt}', 'Bu görsel artık sunucuda yok', 'Bağlantı yok: görsel bağlantı gelince yüklenir']) {
    assert.ok(box.includes(`t('${tr}', '`), tr);
  }
  for (const tr of ['Görsel ekle', 'Bülten herkese yayınlandı', 'Bülten kaydedildi (yalnız Kriz Masası görür)']) {
    assert.ok(panel.includes(`t('${tr}', '`), tr);
  }
  // delege icin eylem alani yok: yukleme dugmesi yalniz canWrite() dalinda kurulur
  assert.match(panel, /if \(!canWrite\(\)\) \{ textArea = null;[^\n]+return composerBox; \}\n[\s\S]+upd-attach-btn/);
  // yeni CSS'te sabit renk yok (tokenlar)
  const mine = css.slice(css.indexOf('gorselli bulten (SPEC-v11'), css.indexOf('Taraflar */'));
  assert.ok(mine.length > 500);
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(mine), false, 'yeni kurallarda sabit renk yok');
});

test('sinir bilgisi: GET /api/sessions/:sid/media yalniz Kriz Masasina sinirlari ve kullanimi verir; delege ve baska komite 403', async () => {
  await withServer({ limits: { mediaBytes: 7777, mediaTotalBytes: 99999 } }, async (api) => {
    const c = await committee(api);
    const other = await api.http('POST', '/api/sessions', { name: 'Öteki', adminUsername: 'masa2', adminPassword: ADMIN_PW });
    const info = (token, sid = c.sid) => api.http('GET', `/api/sessions/${sid}/media`, undefined, { token });
    assert.deepEqual((await info(c.adminToken)).data, { maxBytes: 7777, totalBytes: 99999, perBulletin: 4, usedBytes: 0, files: 0 });
    const buf = png(8, 8, 1);
    await uploaded(api, c, buf);
    const after = await info(c.adminToken);
    assert.equal(after.data.usedBytes, buf.length);
    assert.equal(after.data.files, 1);
    assert.equal(after.headers.get('cache-control'), 'no-store');
    assert.equal((await info('')).status, 401);
    assert.equal((await info(c.tokA)).status, 403);
    assert.equal((await info(c.tokO)).status, 403);
    assert.equal((await info(other.data.token)).status, 403);
    assert.equal((await info(c.adminToken, other.data.sessionId)).status, 403);
  });
});
