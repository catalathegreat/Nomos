// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 B: tur okuma ucu GET /api/sessions/:sid/rounds/:rid, GERCEK
// sunucuyla. Zararsiz oyun yazilimi. Sinananlar: 200 govdesi (by yok, oyun tarihi ve kosullar korunur), no-store ve
// ETag/304 yok (K-5), gzip, eski bicimli turda hamda olmayan anahtar yanitta yok (U-1), .bak geri donusu (U-5), 404
// (bilinmeyen, gecersiz bicim, dosyasi silinmis, silinen tur), 413 dosya acilmadan (K-6, U-6), 429, 503 + Retry-After,
// okuma hicbir sey yazmaz (rev, savedAt, gunluk, tur dosyasinin mtime'i), 2000 ogeli turda sure olcumu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { SOCKET_TOKEN_PARAM } from '../../server/realtime.js';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const netFetch = globalThis.fetch;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v17-oyn-'));
const ADMIN_PW = 'gizli-sifre-17b';
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

async function withServer(opts, fn) {
  const dataDir = opts.dataDir || tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base, srv, dataDir,
    async http(method, url, body, { token, headers = {} } = {}) {
      const hd = { Accept: 'application/json', ...headers };
      if (body !== undefined) hd['Content-Type'] = 'application/json';
      if (token) hd.Authorization = `Bearer ${token}`;
      const res = await netFetch(base + url, { method, headers: hd, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text, headers: res.headers };
    },
    // ham bayt (gzip acilmadan)
    raw(url, token) {
      return new Promise((resolve, reject) => {
        const req = http.get(base + url, { headers: { Authorization: `Bearer ${token}`, 'Accept-Encoding': 'gzip' } }, (res) => {
          const parts = [];
          res.on('data', (c) => parts.push(c));
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
        });
        req.on('error', reject);
      });
    },
    connect(token) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
        socks.push(sock);
        const c = { sock, msgs: [] };
        sock.onAny((event, data) => c.msgs.push({ event, data }));
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        c.opOk = async (kind, payload) => {
          const r = await c.op(kind, payload);
          assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
          return r.data;
        };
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
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function setup(api) {
  const created = (await api.http('POST', '/api/sessions', { name: 'Oynatıcı', adminUsername: 'masa', adminPassword: ADMIN_PW })).data;
  const sid = created.sessionId;
  const A = await api.connect(created.token);
  const layer = (await A.opOk('layer:create', { layer: { name: 'Açık katman', visibility: { mode: 'public' } } })).layer;
  const item = (await A.opOk('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Birlik', geometry: { type: 'Point', coordinates: [35.5, 33.8] } } })).item;
  await A.opOk('session:update', { patch: { settings: { gameDate: '2027-01-15', conditions: { time: 'night', weather: 'rain' } } } });
  const r1 = (await A.opOk('snapshot:create', { name: 'Tur 1 sonu' })).snapshot;
  return { sid, token: created.token, A, layer, item, r1 };
}
const roundFile = (api, sid, rid) => path.join(api.dataDir, 'snapshots', sid, `${rid}.json`);
const url = (sid, rid) => `/api/sessions/${sid}/rounds/${rid}`;

test('200: govde, by yok, tarih ve kosullar korunur; no-store, ETag yok; gzip acilinca ayni govde', async () => {
  await withServer({}, async (api) => {
    const { sid, token, item, r1 } = await setup(api);
    const r = await api.http('GET', url(sid, r1.id), undefined, { token });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('etag'), null, 'ETag yok (K-5)');
    const { round } = r.data;
    assert.deepEqual(Object.keys(round).sort(), ['createdAt', 'data', 'id', 'itemCount', 'name', 'nameEn']);
    assert.equal(round.id, r1.id);
    assert.equal(round.name, 'Tur 1 sonu');
    assert.equal(round.itemCount, 1);
    assert.equal(round.data.items[0].id, item.id);
    assert.equal(round.data.gameDate, '2027-01-15');
    assert.deepEqual(round.data.conditions, { time: 'night', weather: 'rain' });
    assert.ok(!r.text.includes('"by"'), 'kaydeden profil kimligi yok');
    // If-None-Match 304 donmez
    const again = await api.http('GET', url(sid, r1.id), undefined, { token, headers: { 'If-None-Match': '*' } });
    assert.equal(again.status, 200);
    // gzip: ham bayt sikistirilmis, acilinca ayni govde
    const raw = await api.raw(url(sid, r1.id), token);
    assert.equal(raw.headers['content-encoding'], 'gzip');
    assert.equal(raw.headers.etag, undefined);
    assert.deepEqual(JSON.parse(zlib.gunzipSync(raw.body).toString('utf8')), r.data);
  });
});

test('U-1: eski bicimli turda (palet, faction, birlik turu, iliski, denge, oyun tarihi yok) yanitta bu anahtarlar yok', async () => {
  await withServer({}, async (api) => {
    const { sid, token, r1 } = await setup(api);
    const file = roundFile(api, sid, r1.id);
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    const { layers, items, countries } = doc.data;
    doc.data = { layers, items, countries };
    fs.writeFileSync(file, JSON.stringify(doc));
    const r = await api.http('GET', url(sid, r1.id), undefined, { token });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(Object.keys(r.data.round.data).sort(), ['countries', 'items', 'layers']);
    for (const k of ['palette', 'factions', 'unitTypes', 'relations', 'balance', 'gameDate', 'battles', 'conditions']) {
      assert.equal(k in r.data.round.data, false, k);
    }
  });
});

test('U-5: ana dosya yokken .bak ile 200; ikisi de yokken 404 "dosyasi yok"; bilinmeyen ve gecersiz kimlik 404; silinen tur 404', async () => {
  await withServer({}, async (api) => {
    const { sid, token, A, r1 } = await setup(api);
    const file = roundFile(api, sid, r1.id);
    fs.renameSync(file, `${file}.bak`);
    const bak = await api.http('GET', url(sid, r1.id), undefined, { token });
    assert.equal(bak.status, 200, bak.text);
    fs.rmSync(`${file}.bak`);
    const gone = await api.http('GET', url(sid, r1.id), undefined, { token });
    assert.equal(gone.status, 404);
    assert.match(gone.data.error, /dosyası yok ya da bozuk/);
    assert.ok(gone.data.errorEn);
    const unknown = await api.http('GET', url(sid, 'snap_yokyokyok'), undefined, { token });
    assert.equal(unknown.status, 404);
    assert.deepEqual(unknown.data, { error: 'Kayıt noktası bulunamadı', errorEn: 'Save point not found' });
    const bad = await api.http('GET', url(sid, '..%2F..%2Fsessions'), undefined, { token });
    assert.equal(bad.status, 404);
    const r2 = (await A.opOk('snapshot:create', { name: 'Tur 2' })).snapshot;
    assert.equal((await api.http('GET', url(sid, r2.id), undefined, { token })).status, 200);
    await A.opOk('snapshot:delete', { id: r2.id });
    assert.equal((await api.http('GET', url(sid, r2.id), undefined, { token })).status, 404);
  });
});

test('K-6, U-6: boyut siniri dosya acilmadan basliktaki bytes ile (413); varsayilan lim.importBytes', async () => {
  await withServer({ limits: { importBytes: 300 } }, async (api) => {
    const { sid, token, r1 } = await setup(api);
    // dosya silinse bile 413: sinir baslikla, dosya acilmadan denetlenir
    fs.rmSync(roundFile(api, sid, r1.id));
    const r = await api.http('GET', url(sid, r1.id), undefined, { token });
    assert.equal(r.status, 413, r.text);
    assert.match(r.data.error, /çok büyük/);
    assert.match(r.data.errorEn, /too large/);
  });
  await withServer({ limits: { roundReadBytes: 300 } }, async (api) => {
    const { sid, token, r1 } = await setup(api);
    assert.equal((await api.http('GET', url(sid, r1.id), undefined, { token })).status, 413);
  });
});

test('429: dakikada roundReadPerMin istek; Retry-After; iki dilli', async () => {
  await withServer({ limits: { roundReadPerMin: 3 } }, async (api) => {
    const { sid, token, r1 } = await setup(api);
    for (let i = 0; i < 3; i++) assert.equal((await api.http('GET', url(sid, r1.id), undefined, { token })).status, 200);
    const r = await api.http('GET', url(sid, r1.id), undefined, { token });
    assert.equal(r.status, 429);
    assert.ok(Number(r.headers.get('retry-after')) >= 1);
    assert.ok(r.data.error && r.data.errorEn);
  });
});

test('503: roundReadParallel dolu iken Retry-After 2; bitince yeniden', async () => {
  await withServer({ limits: { roundReadParallel: 1 } }, async (api) => {
    const { sid, token, r1 } = await setup(api);
    // ilk okumayi yavaslat: db.snapshots.read'i bir sure beklet
    const db = api.srv.db;
    assert.ok(db && db.snapshots, 'startServer db dondurur');
    const orig = db.snapshots.read;
    let release;
    const gate = new Promise((r) => { release = r; });
    // v34: ikinci istek, ilki okumaya girdikten sonra gider (sabit bekleme yukte yetmiyordu: ikinci istek kapida kalirdi)
    let entered;
    const inRead = new Promise((r) => { entered = r; });
    db.snapshots.read = async (...args) => { entered(); await gate; return orig.apply(db.snapshots, args); };
    try {
      const first = api.http('GET', url(sid, r1.id), undefined, { token });
      await inRead;
      const second = await api.http('GET', url(sid, r1.id), undefined, { token });
      assert.equal(second.status, 503);
      assert.equal(second.headers.get('retry-after'), '2');
      assert.ok(second.data.error && second.data.errorEn);
      release();
      assert.equal((await first).status, 200);
    } finally {
      db.snapshots.read = orig;
    }
    assert.equal((await api.http('GET', url(sid, r1.id), undefined, { token })).status, 200);
  });
});

test('okuma hicbir sey yazmaz: rev, savedAt, gunluk, tur dosyasinin mtime i degismez', async () => {
  await withServer({}, async (api) => {
    const { sid, token, A, r1 } = await setup(api);
    // v34: kurulumun yazimlari (300 ms debounce) okumadan once biter. Sabit 300 ms bekleme debounce ile ayniydi; yukte
    // gecikmeli kayit okumalarin arasina dusup savedAt'i degistiriyordu (tam takimda ara sira dusme)
    assert.equal(await api.srv.db.flush(), 0, 'kurulumun yazimlari bitti');
    const before = await A.opOk('snapshot:list', {});
    const st0 = api.srv.db.get(sid);
    const rev0 = st0.rev;
    const saved0 = st0.savedAt;
    const log0 = (st0.log || []).length;
    const mtime0 = fs.statSync(roundFile(api, sid, r1.id)).mtimeMs;
    for (let i = 0; i < 3; i++) assert.equal((await api.http('GET', url(sid, r1.id), undefined, { token })).status, 200);
    // okuma komiteyi kirlettiyse zamanlayicisi beklenmeden simdi yazilir ve savedAt degisir (eski 200 ms bekleme 300 ms'lik
    // debounce'u hic yakalayamazdi)
    assert.equal(await api.srv.db.flush(), 0);
    const st1 = api.srv.db.get(sid);
    assert.equal(st1.rev, rev0);
    assert.equal(st1.savedAt, saved0);
    assert.equal((st1.log || []).length, log0);
    assert.equal(fs.statSync(roundFile(api, sid, r1.id)).mtimeMs, mtime0);
    assert.deepEqual(await A.opOk('snapshot:list', {}), before);
  });
});

test('olcum: 2000 ogeli turda sunucu suresi (okuma + temizlik + gzip) ve boyut', async () => {
  await withServer({}, async (api) => {
    const { sid, token, A, layer } = await setup(api);
    const items = [];
    for (let i = 0; i < 2000; i++) {
      const lng = (i % 100) * 0.3 - 15;
      const lat = Math.floor(i / 100) * 0.3 + 20;
      if (i % 4 === 0) {
        const ring = [];
        for (let k = 0; k < 40; k++) ring.push([lng + 0.1 * Math.cos(k / 6.4), lat + 0.1 * Math.sin(k / 6.4)]);
        ring.push(ring[0]);
        items.push({ type: 'polygon', layerId: layer.id, title: `Alan ${i}`, geometry: { type: 'Polygon', coordinates: [ring] } });
      } else if (i % 4 === 1) {
        const line = [];
        for (let k = 0; k < 20; k++) line.push([lng + k * 0.01, lat + (k % 2) * 0.01]);
        items.push({ type: 'line', layerId: layer.id, title: `Hat ${i}`, geometry: { type: 'LineString', coordinates: line } });
      } else {
        items.push({ type: 'marker', layerId: layer.id, title: `Nokta ${i}`, geometry: { type: 'Point', coordinates: [lng, lat] } });
      }
    }
    // tur dosyasi elle yazilir (2000 op yerine); baslik boyutu kucuk kalir, sinir asilmaz
    const big = (await A.opOk('snapshot:create', { name: 'Büyük tur' })).snapshot;
    const file = roundFile(api, sid, big.id);
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    const now = Date.now();
    doc.data.items = items.map((it, i) => ({ id: `itm_big${String(i).padStart(6, '0')}`, visibility: { mode: 'inherit' }, createdAt: now, updatedAt: now, ...it }));
    fs.writeFileSync(file, JSON.stringify(doc));
    const times = [];
    let bytes = 0;
    let zipped = 0;
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      const raw = await api.raw(url(sid, big.id), token);
      times.push(performance.now() - t0);
      assert.equal(raw.status, 200);
      zipped = raw.body.length;
      const body = zlib.gunzipSync(raw.body);
      bytes = body.length;
      if (i === 0) assert.equal(JSON.parse(body.toString('utf8')).round.data.items.length, 2000, 'temizlik ogeleri atmadi');
    }
    const best = Math.min(...times);
    console.log(`[olcum] 2000 ogeli tur: govde ${(bytes / 1048576).toFixed(2)} MB, gzip ${(zipped / 1048576).toFixed(2)} MB, sunucu yaniti en iyi ${best.toFixed(0)} ms, hepsi ${times.map((x) => x.toFixed(0)).join('/')} ms`);
    assert.ok(best < 3000, `ilk yukleme hedefi 3 sn: ${best}`);
  });
});
