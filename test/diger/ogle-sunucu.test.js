// Ogle turu sunucu kolu (docs/build/ogle-sunucu.md): D-4 soket paket tavani ve jeton basina el sikisma siniri,
// D-6 istihbarat sirri yedekte, arazi onbellegi tavani (yayin O-4).
// Her sunucu os.tmpdir() altinda gecici veri klasoruyle 127.0.0.1'de port 0'da acilir; tunel acilmaz, ag kullanilmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { io as ioc } from 'socket.io-client';
import {
  startServer, startupWarnings, socketMaxBytesFromEnv, SOCKET_MAX_MB_DEFAULT, CLIENT_IMPORT_MAX_CHARS,
  SOCKET_ENVELOPE_BYTES,
} from '../../server/index.js';
import {
  socketAllowRequest, SOCKET_CONNECT_MAX, SOCKET_CONNECT_WINDOW_MS, SOCKET_CONNECT_LIMITED, SOCKET_TOKEN_PARAM,
} from '../../server/realtime.js';
import { issueToken } from '../../server/auth.js';
import {
  createTerrain, terrainCacheBytesFromEnv, TERRAIN_CACHE_MB_DEFAULT, TERRAIN_CACHE_MB_MIN, TILE_ZOOM,
} from '../../server/terrain.js';
import { bariyer, kosulBekle } from '../yardimcilar/bekle.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = (p = 'nomos-ogle-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const ADMIN_PW = 'gizli-sifre-26';

async function withServer(opts, fn) {
  const dataDir = opts.dataDir || tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base,
    srv,
    dataDir,
    async http(method, url, body, { token } = {}) {
      const h = { Accept: 'application/json' };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      if (token) h.Authorization = `Bearer ${token}`;
      const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text };
    },
    // Testin kendi soketi (yeniden baglanma kapali, varsayilan); opts socket.io-client ayarlarini degistirir
    socket(token, opts = {}) {
      const sock = ioc(base, {
        auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true, ...opts,
      });
      socks.push(sock);
      return sock;
    },
    connect(token, opts = {}) {
      return new Promise((resolve, reject) => {
        const sock = api.socket(token, opts);
        const c = { sock, msgs: [] };
        sock.onAny((event, data) => c.msgs.push({ event, data }));
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        c.opOk = async (kind, payload) => {
          const r = await c.op(kind, payload);
          assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
          return r.data;
        };
        c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
        c.raw = () => JSON.stringify(c.msgs);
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

const newSession = (api, name = 'Ogle') => api.http('POST', '/api/sessions', { name, adminUsername: 'masa', adminPassword: ADMIN_PW });
const closeSock = (sock) => new Promise((resolve) => {
  if (!sock.connected) { resolve(); return; }
  sock.once('disconnect', () => resolve());
  sock.disconnect();
});
// Baglanma denemesi: 'connect' ya da 'connect_error' (mesajiyla)
const tryConnect = (api, token, opts = {}) => new Promise((resolve) => {
  const sock = api.socket(token, opts);
  sock.once('connect', () => resolve({ ok: true, sock }));
  sock.once('connect_error', (err) => resolve({ ok: false, sock, err }));
});

// ================================================================ D-4: soket paket tavani

test('ogle D-4: NOMOS_SOCKET_MAX_MB okunur; gecersiz deger varsayilana, uc degerler sinira doner', () => {
  assert.equal(SOCKET_MAX_MB_DEFAULT, 25);
  assert.equal(socketMaxBytesFromEnv({}), 25e6, 'varsayilan bugunku 25 MB');
  assert.equal(socketMaxBytesFromEnv({ NOMOS_SOCKET_MAX_MB: '' }), 25e6);
  assert.equal(socketMaxBytesFromEnv({ NOMOS_SOCKET_MAX_MB: '40' }), 40e6);
  assert.equal(socketMaxBytesFromEnv({ NOMOS_SOCKET_MAX_MB: ' 8 ' }), 8e6);
  for (const bad of ['0', '-5', 'abc', 'NaN', 'Infinity']) assert.equal(socketMaxBytesFromEnv({ NOMOS_SOCKET_MAX_MB: bad }), 25e6, bad);
  assert.equal(socketMaxBytesFromEnv({ NOMOS_SOCKET_MAX_MB: '0.2' }), 1e6, 'en az 1 MB');
  assert.equal(socketMaxBytesFromEnv({ NOMOS_SOCKET_MAX_MB: '5000' }), 200e6, 'en cok 200 MB');
});

test('ogle D-4: istemcinin ice aktarma siniri olcumle uyumlu; tavan onun altina inince acilista iki dilli uyari', () => {
  // public/js/io/kml.js MAX_BYTES (karakter) sunucudaki kopyayla ayni olmali: istemci siniri buyurse tavan da buyumeli
  const src = fs.readFileSync(path.join(ROOT, 'public', 'js', 'io', 'kml.js'), 'utf8');
  const m = /const MAX_BYTES = ([\d\s*]+);/.exec(src);
  assert.ok(m, 'kml.js MAX_BYTES bulunamadi');
  const clientCap = m[1].split('*').map((x) => Number(x.trim())).reduce((a, b) => a * b, 1);
  assert.equal(clientCap, CLIENT_IMPORT_MAX_CHARS);
  assert.ok(socketMaxBytesFromEnv({}) >= CLIENT_IMPORT_MAX_CHARS + SOCKET_ENVELOPE_BYTES, 'varsayilan tavan en buyuk ice aktarmayi tasir');

  const warn = (env) => startupWarnings(env).filter((l) => l.includes('NOMOS_SOCKET_MAX_MB'));
  assert.deepEqual(warn({}), []);
  assert.deepEqual(warn({ NOMOS_SOCKET_MAX_MB: '25' }), []);
  const low = warn({ NOMOS_SOCKET_MAX_MB: '8' });
  assert.equal(low.length, 2);
  assert.match(low[0], /UYARI: NOMOS_SOCKET_MAX_MB=8: .*içe aktarmaları/);
  assert.match(low[1], /WARNING: NOMOS_SOCKET_MAX_MB=8: .*imports/);
});

// Istemcinin gonderdigi bicimde ice aktarma: tam hassasiyetli koordinatlar (KML'deki gibi), JSON uzunlugu istemci
// sinirina (20 MiB karakter) kadar
function importAtClientCap(cap = CLIENT_IMPORT_MAX_CHARS) {
  const layers = [{ id: 'l_gecici000001', name: 'İçe Aktarılan', nameEn: '', order: 0, visibility: { mode: 'admin' } }];
  const items = [];
  let i = 0;
  const pt = () => { i++; return [28 + (i % 9973) * 1.2345678901234e-5, 41 + (i % 7919) * 9.876543210987e-6]; };
  for (let k = 0; k < 6; k++) {
    items.push({ type: 'line', layerId: layers[0].id, title: `Hat ${k}`, geometry: { type: 'LineString', coordinates: Array.from({ length: 100000 }, pt) } });
  }
  const payload = { layers, items };
  const last = items[items.length - 1].geometry.coordinates;
  let len = JSON.stringify(payload).length;
  while (len > cap - 64) {
    const pairLen = JSON.stringify(last[last.length - 1]).length + 1;
    last.splice(last.length - Math.ceil((len - (cap - 64)) / pairLen) - 1);
    len = JSON.stringify(payload).length;
  }
  return { payload, len };
}

test('ogle D-4: istemci sinirindaki ice aktarma (yaklasik 21 MB paket) varsayilan tavanla gecer', { timeout: 60000 }, async () => {
  const { payload, len } = importAtClientCap();
  assert.ok(len > 20e6 && len <= CLIENT_IMPORT_MAX_CHARS, `olcu: ${len}`);
  await withServer({}, async (api) => {
    const created = (await newSession(api)).data;
    const A = await api.connect(created.token);
    const res = await A.op('bulk:import', payload);
    assert.equal(res.ok, true, `${res.error} / ${res.errorEn}`);
    assert.equal(api.srv.db.get(created.sessionId).items.length, 6);
    assert.equal(A.sock.connected, true);
  });
});

test('ogle D-4: tavan ayari soket sunucusuna gecer; tavani asan paket baglantiyi kapatir, altindaki gecer', { timeout: 30000 }, async () => {
  await withServer({ socketMaxBytes: 1e6 }, async (api) => {
    const created = (await newSession(api)).data;
    const A = await api.connect(created.token);
    const lid = (await A.opOk('layer:create', { layer: { name: 'K' } })).layer.id;
    const line = (n) => ({ item: { type: 'line', layerId: lid, geometry: { type: 'LineString', coordinates: Array.from({ length: n }, (_, k) => [28 + k * 1e-6, 41 + k * 1e-6]) } } });
    const small = line(20000); // ~0,5 MB
    assert.ok(JSON.stringify(small).length < 0.9e6);
    await A.opOk('item:create', small);
    const big = line(60000); // ~1,5 MB
    assert.ok(JSON.stringify(big).length > 1.1e6);
    const dropped = new Promise((resolve) => A.sock.once('disconnect', () => resolve('kapandi')));
    const acked = new Promise((resolve) => A.sock.emit('op', { kind: 'item:create', ...big }, () => resolve('islendi')));
    assert.equal(await Promise.race([dropped, acked]), 'kapandi', 'tavani asan paket islenmemeli');
    assert.equal(api.srv.db.get(created.sessionId).items.length, 1, 'buyuk oge eklenmedi');
  });
});

// ================================================================ D-4: jeton basina el sikisma siniri

function fakeDb() {
  const session = { id: 's_aaaaaa', tokens: [], profiles: [{ id: 'p_masa', role: 'admin' }, { id: 'p_del', role: 'delegate' }] };
  return { session, db: { all: () => [session] } };
}
const req = (token) => ({ url: `/socket.io/?EIO=4&transport=websocket&${SOCKET_TOKEN_PARAM}=${encodeURIComponent(token)}` });
const ask = (allow, token) => new Promise((resolve) => allow(req(token), (msg, ok) => resolve({ ok, msg })));

test('ogle D-4: ayni jetonla dakikada en fazla 30 el sikisma; ret metni "auth" icermez, pencere bitince yine acilir', async () => {
  assert.equal(SOCKET_CONNECT_MAX, 30);
  assert.equal(SOCKET_CONNECT_WINDOW_MS, 60000);
  const { session, db } = fakeDb();
  const a = issueToken(session, 'p_masa');
  const b = issueToken(session, 'p_del');
  let t = 1000;
  const allow = socketAllowRequest(db, { now: () => t });
  for (let i = 0; i < 30; i++) assert.equal((await ask(allow, a)).ok, true, `deneme ${i + 1}`);
  const over = await ask(allow, a);
  assert.equal(over.ok, false);
  assert.equal(over.msg, SOCKET_CONNECT_LIMITED);
  // Istemci (public/js/api.js) connect_error'da /auth/i gorurse oturumu kapatir: bu ret onu tetiklememeli
  assert.doesNotMatch(over.msg, /auth/i);
  assert.match(over.msg, / \/ /, 'iki dilli');
  // baska jeton etkilenmez
  assert.equal((await ask(allow, b)).ok, true);
  // reddedilen denemeler pencereyi uzatmaz
  t += 30000;
  assert.equal((await ask(allow, a)).ok, false);
  t = 1000 + 60000;
  assert.equal((await ask(allow, a)).ok, true, 'pencere bitti');
  // gecersiz jeton yine "auth" ile reddedilir (istemci bunu oturum sonu sayar), sayaca yazilmaz
  const bad = await ask(allow, 'x'.repeat(43));
  assert.equal(bad.ok, false);
  assert.match(bad.msg, /^auth: /);
});

test('ogle D-4: gecersiz jetonlar sayac tablosunu doldurmaz; kapali el sikisma (gelistirme) sinirsiz', async () => {
  const { session, db } = fakeDb();
  const a = issueToken(session, 'p_masa');
  const allow = socketAllowRequest(db, { max: 2 });
  for (let i = 0; i < 50; i++) assert.equal((await ask(allow, `gecersiz-jeton-${String(i).padStart(10, '0')}`)).ok, false);
  assert.equal((await ask(allow, a)).ok, true);
  assert.equal((await ask(allow, a)).ok, true);
  assert.equal((await ask(allow, a)).ok, false);
  const open = socketAllowRequest(db, { enabled: false, max: 1 });
  for (let i = 0; i < 5; i++) assert.equal((await ask(open, a)).ok, true);
});

test('ogle D-4: gercek istemci: sinirda reddedilir ama oturum kapanmaz (auth/check 200), yeniden baglanma pencereden sonra baglar', { timeout: 30000 }, async () => {
  const windowMs = 4000;
  await withServer({ socketConnect: { max: 3, windowMs } }, async (api) => {
    const created = (await newSession(api)).data;
    const token = created.token;
    const tFirst = Date.now();
    // Kriz Masasi ikinci bir giris (ayni profil, baska jeton): siniri ayri sayilir
    const login = await api.http('POST', '/api/login', { code: created.code, username: 'masa', password: ADMIN_PW });
    assert.equal(login.status, 200);
    for (let i = 0; i < 3; i++) {
      const r = await tryConnect(api, token);
      assert.equal(r.ok, true, `baglanti ${i + 1}`);
      await closeSock(r.sock);
    }
    const blocked = await tryConnect(api, token);
    assert.equal(blocked.ok, false, 'dorduncu el sikisma reddedilir');
    assert.doesNotMatch(String(blocked.err && blocked.err.message), /auth/i, 'istemci oturumu kapatmaz');
    // Istemcinin connect_error yolu: /api/auth/check jetonu gecerli bulur (401 degil), oturum acik kalir
    const check = await api.http('GET', '/api/auth/check', undefined, { token });
    assert.equal(check.status, 200);
    const other = await tryConnect(api, login.data.token);
    assert.equal(other.ok, true, 'baska jeton etkilenmez');
    // Gercek istemcinin ayarlari: yeniden baglanma acik, websocket + polling. Pencere bitince kendiliginden baglanir.
    const t0 = Date.now();
    const again = api.socket(token, { reconnection: true, reconnectionDelay: 100, reconnectionDelayMax: 400, transports: ['websocket', 'polling'] });
    let errors = 0;
    again.on('connect_error', (err) => { errors++; assert.doesNotMatch(String(err.message), /auth/i); });
    await new Promise((resolve) => again.once('connect', resolve));
    assert.ok(Date.now() - t0 < windowMs + 5000);
    if (t0 - tFirst < windowMs - 500) assert.ok(errors >= 1, 'once reddedildi, sonra baglandi');
  });
});

test('ogle D-4: polling istekleri ve normal kullanim sinira sayilmaz (yalniz yeni el sikisma)', { timeout: 30000 }, async () => {
  await withServer({ socketConnect: { max: 1, windowMs: 60000 } }, async (api) => {
    const created = (await newSession(api)).data;
    const A = await api.connect(created.token, { transports: ['polling'] });
    // her op ayri bir polling POST'u, her yanit ayri bir GET: sid'li istekler allowRequest'e girmez
    const lid = (await A.opOk('layer:create', { layer: { name: 'K' } })).layer.id;
    for (let i = 0; i < 40; i++) await A.opOk('item:create', { item: { type: 'marker', layerId: lid, geometry: { type: 'Point', coordinates: [28 + i * 0.01, 41] } } });
    await bariyer(A);
    assert.equal(A.sock.connected, true);
    assert.equal(api.srv.db.get(created.sessionId).items.length, 40);
    // websocket'e yukseltme de el sikisma sayilmaz
    const B = await api.http('POST', '/api/login', { code: created.code, username: 'masa', password: ADMIN_PW });
    const up = await api.connect(B.data.token, { transports: ['polling', 'websocket'] });
    await kosulBekle(() => up.sock.io.engine && up.sock.io.engine.transport && up.sock.io.engine.transport.name === 'websocket', { ne: 'websocket yukseltmesi' });
    await up.opOk('item:create', { item: { type: 'marker', layerId: lid, geometry: { type: 'Point', coordinates: [30, 41] } } });
  });
});

// ================================================================ D-6: istihbarat sirri yedekte

test('ogle D-6: sir yedege yazilir; bozuk dosya yedekten kurulunca ayni sir doner; yedek hicbir yoldan delegeye gitmez', { timeout: 30000 }, async () => {
  const dataDir = tmp('nomos-ogle-sir-');
  let sid;
  let code;
  let salt;
  let backupId;
  try {
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const created = (await newSession(api, 'Sirli')).data;
      sid = created.sessionId;
      code = created.code;
      const A = await api.connect(created.token);
      await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate' });
      const lid = (await A.opOk('layer:create', { layer: { name: 'K', visibility: { mode: 'public' } } })).layer.id;
      await A.opOk('item:create', { item: { type: 'marker', layerId: lid, title: 'o', geometry: { type: 'Point', coordinates: [33, 37] } } });
      salt = A.state().session.intelSalt;
      assert.match(salt, /^[0-9a-f]{32}$/);
      assert.equal(api.srv.db.get(sid).intelSalt, salt);
      const made = await api.srv.backups.backupSession(api.srv.db.get(sid), { force: true });
      backupId = made.id;
      // Diskteki yedek sirri session kisminda tasir
      const raw = JSON.parse(fs.readFileSync(path.join(dataDir, 'backups', sid, `${backupId}.json`), 'utf8'));
      assert.equal(raw.session.intelSalt, salt);
      assert.equal(JSON.stringify(raw.data).includes(salt), false, 'data kismi (geri yukleme) sirsiz');
      // read() ve list() (backup:list / backup:restore'un kaynagi) sirri dondurmez
      assert.equal(JSON.stringify(await api.srv.backups.read(sid, backupId)).includes(salt), false);
      assert.equal(JSON.stringify(await api.srv.backups.list(sid)).includes(salt), false);
      const list = await A.opOk('backup:list', {});
      assert.equal(JSON.stringify(list).includes(salt), false);

      // Delege: yedek op'lari reddedilir, yanitlar ve aldigi butun mesajlar sirsiz
      const dl = await api.http('POST', '/api/login', { code, username: 'dela', password: 'pw-dela' });
      const D = await api.connect(dl.data.token);
      const dList = await D.op('backup:list', {});
      const dRestore = await D.op('backup:restore', { id: backupId });
      assert.equal(dList.ok, false);
      assert.equal(dRestore.ok, false);
      assert.equal(JSON.stringify([dList, dRestore]).includes(salt), false);
      // Kriz Masasi geri yukler: delegeye giden yama da sirsiz
      await A.opOk('backup:restore', { id: backupId });
      await bariyer(D);
      assert.equal(D.raw().includes(salt), false, 'delegeye giden hicbir mesajda sir yok');
      // REST: yedek klasoru statik olarak sunulmaz
      for (const url of [
        `/backups/${sid}/${backupId}.json`, `/data/../backups/${sid}/${backupId}.json`, `/api/sessions/${sid}/backups`,
        `/api/sessions/${sid}/backups/${backupId}`, `/shared/../../backups/${sid}/${backupId}.json`,
      ]) {
        for (const token of [dl.data.token, created.token]) {
          const r = await api.http('GET', url, undefined, { token });
          assert.notEqual(r.status, 200, url);
          assert.equal(r.text.includes(salt), false, url);
        }
      }
      // Proje dosyasi karari degismedi: sir proje dosyasina girmez
      const exp = await api.http('GET', `/api/sessions/${sid}/export`, undefined, { token: created.token });
      assert.equal(exp.status, 200);
      assert.equal(exp.text.includes(salt), false);
    });

    // Oturum dosyasi bozulur; yeniden acilista yedekten kurulur, sir ayni kalir
    const file = path.join(dataDir, 'sessions', `${sid}.json`);
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, text.slice(0, Math.floor(text.length / 2)));
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const s = api.srv.db.get(sid);
      assert.ok(s, 'oturum yedekten kurulmali');
      assert.equal(s.intelSalt, salt, 'tahmini sayilarin sirri degismedi');
      const al = await api.http('POST', '/api/login', { code, username: 'masa', password: ADMIN_PW });
      const A = await api.connect(al.data.token);
      assert.equal(A.state().session.intelSalt, salt, 'Kriz Masasi ayni sirri gorur');
      const dl = await api.http('POST', '/api/login', { code, username: 'dela', password: 'pw-dela' });
      const D = await api.connect(dl.data.token);
      await bariyer(D);
      assert.equal('intelSalt' in D.state().session, false);
      assert.equal(D.raw().includes(salt), false);
      // kurulan oturumun dosyasi sirri yeniden yazar (sonraki acilista da ayni)
      await kosulBekle(() => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).intelSalt === salt; } catch { return false; } }, { ne: 'kurulan oturum dosyasi' });
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('ogle D-6: sirri olmayan eski yedekten kurulan oturum yeni sir alir (bugunku davranis); bozuk sir yenilenir', { timeout: 30000 }, async () => {
  for (const variant of ['eski', 'bozuk']) {
    const dataDir = tmp('nomos-ogle-eskiyedek-');
    let sid;
    let salt;
    try {
      await withServer({ dataDir, keepDir: true }, async (api) => {
        const created = (await newSession(api, 'Eski')).data;
        sid = created.sessionId;
        salt = api.srv.db.get(sid).intelSalt;
        const made = await api.srv.backups.backupSession(api.srv.db.get(sid), { force: true });
        const bfile = path.join(dataDir, 'backups', sid, `${made.id}.json`);
        const raw = JSON.parse(fs.readFileSync(bfile, 'utf8'));
        if (variant === 'eski') delete raw.session.intelSalt; else raw.session.intelSalt = 'kisa';
        fs.writeFileSync(bfile, JSON.stringify(raw));
      });
      fs.writeFileSync(path.join(dataDir, 'sessions', `${sid}.json`), '{"bozuk":');
      await withServer({ dataDir, keepDir: true }, async (api) => {
        const s = api.srv.db.get(sid);
        assert.ok(s, variant);
        assert.match(s.intelSalt, /^[0-9a-f]{32}$/, variant);
        assert.notEqual(s.intelSalt, salt, variant);
      });
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }
});

// ================================================================ arazi onbellegi tavani

// Kucuk, gecerli Terrarium dosemesi (2x2 RGB): her doseme ayni boyda, tavan dosya sayisiyla hesaplanabilir
function tinyTile(h = 100) {
  const v = h + 32768;
  const px = [Math.floor(v / 256), Math.floor(v % 256), 0];
  const raw = Buffer.from([0, ...px, ...px, 0, ...px, ...px]);
  const crcTable = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  const crc = (buf) => { let c = ~0; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'latin1');
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const TILE = tinyTile();
function tileFetch(counter = { calls: 0 }) {
  return async () => {
    counter.calls++;
    await new Promise((r) => setTimeout(r, Math.random() * 5)); // yazimlar ic ice gecsin
    return { status: 200, arrayBuffer: async () => TILE.buffer.slice(TILE.byteOffset, TILE.byteOffset + TILE.length) };
  };
}
// Zoom 11'de ayri dosemelere dusen noktalar (doseme genisligi ~0,176 derece)
const spot = (i) => ({ lat: 37, lng: 30 + i * 0.2 });
const cacheDirOf = (dir) => path.join(dir, 'terrain-cache');
const pngs = (dir) => { try { return fs.readdirSync(cacheDirOf(dir)).filter((n) => n.endsWith('.png')).sort(); } catch { return []; } };
// Budama surerken readdir ile stat arasinda silinen dosya sayilmaz (ENOENT)
const bytesOnDisk = (dir) => pngs(dir).reduce((n, f) => {
  try { return n + fs.statSync(path.join(cacheDirOf(dir), f)).size; } catch { return n; }
}, 0);

test('ogle O-4: NOMOS_TERRAIN_CACHE_MB okunur (varsayilan 512, en az 16)', () => {
  const MiB = 1024 * 1024;
  assert.equal(TERRAIN_CACHE_MB_DEFAULT, 512);
  assert.equal(terrainCacheBytesFromEnv({}), 512 * MiB);
  assert.equal(terrainCacheBytesFromEnv({ NOMOS_TERRAIN_CACHE_MB: '2048' }), 2048 * MiB);
  assert.equal(terrainCacheBytesFromEnv({ NOMOS_TERRAIN_CACHE_MB: '4' }), TERRAIN_CACHE_MB_MIN * MiB);
  for (const bad of ['', '0', '-1', 'cok']) assert.equal(terrainCacheBytesFromEnv({ NOMOS_TERRAIN_CACHE_MB: bad }), 512 * MiB, bad);
  assert.equal(createTerrain({ cities: [] }).cacheStats().maxBytes, 512 * MiB);
  assert.equal(createTerrain({ cities: [], cacheMaxBytes: 1000 }).cacheStats().maxBytes, 1000);
});

test('ogle O-4: tavan asilinca en eski kullanilan dosemeler silinir, son kullanilan kalir; yeniden acilista sira korunur', async () => {
  const dir = tmp('nomos-ogle-arazi-');
  try {
    const size = TILE.length;
    const cap = Math.floor(size * 3.5);
    const t1 = createTerrain({ dataDir: dir, fetchImpl: tileFetch(), cities: [], cacheMaxBytes: cap });
    for (let i = 0; i < 3; i++) assert.ok(Math.abs((await t1.elevation(spot(i))) - 100) < 1);
    await t1.pruneCache();
    const names = pngs(dir);
    assert.equal(names.length, 3, 'tavan altinda hicbir sey silinmez');
    // dosya sirasi: 0 en eski, 2 en yeni (mtime elle ayarlanir: ayni milisaniyede yazilmis olabilirler)
    const keyOf = (i) => {
      const n = 2 ** TILE_ZOOM;
      const x = Math.floor(((spot(i).lng + 180) / 360) * n);
      return names.find((f) => f.split('-')[1] === String(x));
    };
    const old = Date.now() / 1000 - 3600;
    for (let i = 0; i < 3; i++) fs.utimesSync(path.join(cacheDirOf(dir), keyOf(i)), old + i * 60, old + i * 60);

    // Yeni acilis: 0'i diskten okur (en yeni olur), sonra 3 indirilir -> en eski kullanilan 1 silinir
    const counter = { calls: 0 };
    const t2 = createTerrain({ dataDir: dir, fetchImpl: tileFetch(counter), cities: [], cacheMaxBytes: cap });
    assert.ok(Math.abs((await t2.elevation(spot(0))) - 100) < 1);
    assert.equal(counter.calls, 0, 'onbellekten');
    await t2.elevation(spot(3));
    // budama yazimdan sonra kendiliginden baslar (pruneCache cagrilmadan)
    await kosulBekle(() => pngs(dir).length === 3, { ne: 'kendiliginden budama' });
    await t2.pruneCache(); // suren budamanin bitmesini bekler
    const after = pngs(dir);
    assert.equal(after.length, 3);
    assert.ok(after.includes(keyOf(0)), 'son kullanilan kaldi');
    assert.ok(!after.includes(keyOf(1)), 'en eski kullanilan silindi');
    assert.ok(after.includes(keyOf(2)));
    assert.equal(t2.cacheStats().bytes, bytesOnDisk(dir));
    assert.ok(bytesOnDisk(dir) <= cap);
    // okuma dosyanin mtime'ini da tazeledi: ucuncu acilis ayni sirayi gorur
    await kosulBekle(() => fs.statSync(path.join(cacheDirOf(dir), keyOf(0))).mtimeMs > (old + 120) * 1000 + 1000, { ne: 'mtime' });
    const t3 = createTerrain({ dataDir: dir, fetchImpl: tileFetch(), cities: [], cacheMaxBytes: cap });
    await t3.elevation(spot(4));
    await kosulBekle(() => pngs(dir).length === 3, { ne: 'kendiliginden budama' });
    await t3.pruneCache();
    const third = pngs(dir);
    assert.ok(third.includes(keyOf(0)), 'yeniden acilista da son kullanilan kalir');
    assert.ok(!third.includes(keyOf(2)), 'ucuncu acilista en eskisi 2');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ogle O-4: ayni surecte diskten yeniden okunan doseme son kullanilan sayilir (tarama sonrasi bellek sirasi)', async () => {
  const dir = tmp('nomos-ogle-arazi-lru-');
  try {
    const cap = Math.floor(TILE.length * 3.5);
    // bellek tek doseme tutar: ayni dosemeye ikinci bakis diskten okunur
    const ter = createTerrain({ dataDir: dir, fetchImpl: tileFetch(), cities: [], cacheMaxBytes: cap, memoryTiles: 1 });
    for (let i = 0; i < 3; i++) await ter.elevation(spot(i));
    await ter.pruneCache();
    const first = pngs(dir);
    assert.equal(first.length, 3);
    assert.equal(ter.cacheStats().files, 3);
    await ter.elevation(spot(0)); // diskten (bellekte 2 var)
    await ter.elevation(spot(3));
    await kosulBekle(() => pngs(dir).length === 3, { ne: 'kendiliginden budama' });
    await ter.pruneCache();
    const n = 2 ** TILE_ZOOM;
    const xOf = (i) => String(Math.floor(((spot(i).lng + 180) / 360) * n));
    const xs = pngs(dir).map((f) => f.split('-')[1]);
    assert.ok(xs.includes(xOf(0)), 'yeniden okunan kaldi');
    assert.ok(!xs.includes(xOf(1)), 'en uzun suredir kullanilmayan silindi');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ogle O-4: ayni anda bircok doseme yuklenirken budama yarisi: sonuclar dogru, disk tavanda, sayac diskle ayni', async () => {
  const dir = tmp('nomos-ogle-arazi-yaris-');
  try {
    const size = TILE.length;
    const cap = size * 4;
    const counter = { calls: 0 };
    const ter = createTerrain({ dataDir: dir, fetchImpl: tileFetch(counter), cities: [], cacheMaxBytes: cap });
    const pts = Array.from({ length: 24 }, (_, i) => spot(i));
    // iki tur: ikinci turda bir kismi bellekten, bir kismi diskten, silinenler yeniden indirilir
    for (let round = 0; round < 2; round++) {
      const hs = await Promise.all(pts.map((p) => ter.elevation(p)));
      for (const h of hs) assert.ok(Math.abs(h - 100) < 1, `yukseklik ${h}`);
    }
    await kosulBekle(() => bytesOnDisk(dir) <= cap, { ne: 'kendiliginden budama' });
    await ter.pruneCache();
    assert.ok(bytesOnDisk(dir) <= cap, `disk ${bytesOnDisk(dir)} > ${cap}`);
    assert.equal(ter.cacheStats().bytes, bytesOnDisk(dir));
    assert.equal(ter.cacheStats().files, pngs(dir).length);
    assert.equal(fs.readdirSync(cacheDirOf(dir)).filter((n) => n.endsWith('.tmp')).length, 0);
    // ayni klasoru acan ikinci bir ornek de bozulmadan calisir (silinen dosya yeniden indirilir)
    const other = createTerrain({ dataDir: dir, fetchImpl: tileFetch(), cities: [], cacheMaxBytes: cap });
    const hs = await Promise.all(pts.map((p) => other.elevation(p)));
    for (const h of hs) assert.ok(Math.abs(h - 100) < 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ogle O-4: acilista tavanin ustundeki onbellek ilk yazimda budanir; eski .tmp artiklari silinir, tazesi kalir', async () => {
  const dir = tmp('nomos-ogle-arazi-eski-');
  try {
    const cache = cacheDirOf(dir);
    fs.mkdirSync(cache, { recursive: true });
    const old = Date.now() / 1000 - 7200;
    for (let i = 0; i < 10; i++) {
      const f = path.join(cache, `${TILE_ZOOM}-${100 + i}-200.png`);
      fs.writeFileSync(f, TILE);
      fs.utimesSync(f, old + i, old + i);
    }
    const staleTmp = path.join(cache, `${TILE_ZOOM}-1-1.png.999.abcd.tmp`);
    const freshTmp = path.join(cache, `${TILE_ZOOM}-1-2.png.999.abce.tmp`);
    fs.writeFileSync(staleTmp, 'yarim');
    fs.utimesSync(staleTmp, old, old);
    fs.writeFileSync(freshTmp, 'yaziliyor');
    fs.writeFileSync(path.join(cache, 'beni-okuma.txt'), 'onbellek disi dosya');
    const cap = TILE.length * 5;
    const ter = createTerrain({ dataDir: dir, fetchImpl: tileFetch(), cities: [], cacheMaxBytes: cap });
    await ter.elevation(spot(0));
    await kosulBekle(() => bytesOnDisk(dir) <= cap, { ne: 'kendiliginden budama' });
    await ter.pruneCache();
    const left = pngs(dir);
    assert.ok(left.includes(`${TILE_ZOOM}-109-200.png`), 'en yeni eski dosya kaldi');
    assert.ok(!left.includes(`${TILE_ZOOM}-100-200.png`), 'en eskisi silindi');
    assert.equal(fs.existsSync(staleTmp), false, 'cokusten kalan .tmp silindi');
    assert.equal(fs.existsSync(freshTmp), true, 'suren yazimin .tmp dosyasina dokunulmaz');
    assert.equal(fs.existsSync(path.join(cache, 'beni-okuma.txt')), true, 'taninmayan dosyaya dokunulmaz');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
