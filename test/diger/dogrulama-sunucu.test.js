// Gece dogrulamasi sonrasi sunucu duzeltmeleri (docs/denetim/gece-2026-11-09/dogrulama-guvenlik.md): O-1 oturum
// tavanlari (ulke sekilleri, kayit sayilari, metin hacmi), O-2 disa aktarma yuvasi, O-3 kurulum anahtarinin yerel
// muafiyeti, D-1 soket jetonu parametresi (zt) ve gercek polling, D-2 oturum basina Kriz Masasi op sikligi, D-4 ornek
// ve kisa anahtar, D-5 yayinda NOMOS_SOCKET_AUTH=0, D-7 CSP gorselleri, D-8 yapi kimligi, D-3 Caddy erisim gunlugu.
// Kurgusal Model BM kriz oyunu; sunucular os.tmpdir() altinda gecici veri klasoruyle 127.0.0.1'de port 0'da acilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { io as ioc } from 'socket.io-client';
import {
  startServer, startupWarnings, socketAuthFromEnv, makeBuildId, CSP_POLICY,
} from '../../server/index.js';
import { LOCK_FILE } from '../../server/lock.js';
import {
  applyOp, newSessionData, makeProfile, SESSION_MAX_COORDS, SESSION_MAX_COUNTRIES, SESSION_MAX_LAYERS,
  SESSION_MAX_PROFILES, SESSION_MAX_GROUPS, SESSION_MAX_TEXT, sessionSize,
} from '../../server/ops.js';
import {
  FORWARD_HEADERS, setupKeyLocalAllowed, SAMPLE_SETUP_KEY, isSampleSetupKey, EXPORT_PARALLEL, EXPORT_IDLE_MS,
  maxStoredFromEnv, MAX_STORED,
} from '../../server/routes.js';
import { ADMIN_OP_RATE_MAX, SOCKET_TOKEN_PARAM } from '../../server/realtime.js';
import { seedLayers } from '../../shared/schema.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const tmp = (p = 'nomos-dogrulama-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const bilingualErr = (e, tr, en) => tr.test(e.message) && en.test(e.messageEn) && e.message !== e.messageEn;
const bilingual = (data) => !!data && typeof data.error === 'string' && typeof data.errorEn === 'string'
  && data.error.length > 0 && data.errorEn.length > 0 && data.error !== data.errorEn;

async function withServer(opts, fn) {
  const dataDir = tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base,
    srv,
    async http(method, url, body, { token, headers = {} } = {}) {
      const h = { Accept: 'application/json', ...headers };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      if (token) h.Authorization = `Bearer ${token}`;
      const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text, headers: res.headers };
    },
    connect(token, extra = {}) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, {
          auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true, ...extra,
        });
        const c = { sock, msgs: [] };
        sock.onAny((event, data) => c.msgs.push({ event, data }));
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        sock.once('state', () => resolve(c));
        sock.once('connect_error', reject);
        socks.push(sock);
      });
    },
  };
  try {
    await fn(api);
  } finally {
    for (const s of socks) s.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

const ADMIN_PW = 'gizli-sifre-26';
const newSession = (api, name = 'Dogrulama', extra = {}, headers = {}) => api.http('POST', '/api/sessions',
  { name, adminUsername: 'masa', adminPassword: ADMIN_PW, ...extra }, { headers });

// ---------------------------------------------------------------- O-1 oturum tavanlari

function capSession() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Tavan', admin });
  s.layers = seedLayers();
  return { s, admin, layerId: s.layers[0].id };
}
// n noktali kapali halka (ilk ve son nokta ayni)
const ring = (n) => {
  const pts = [];
  for (let i = 0; i < n - 1; i++) pts.push([30 + Math.cos(i) * 2, 35 + Math.sin(i) * 2]);
  pts.push(pts[0]);
  return pts;
};
const poly = (n) => ({ type: 'Polygon', coordinates: [ring(n)] });
// Toplam nokta tavaninin "kalan" kadar altina kadar dolgu ogesi (ayni nokta dizisi paylasilir, bellek kucuk kalir)
function fillCoords(s, layerId, leave) {
  const per = 150000;
  const shared = Array(per).fill([35, 33]);
  let total = sessionSize(s).coords;
  let i = 0;
  while (total + per <= SESSION_MAX_COORDS - leave) {
    s.items.push({ id: `i_dolgu${String(i++).padStart(6, '0')}`, type: 'line', layerId, geometry: { type: 'LineString', coordinates: shared } });
    total += per;
  }
  const rest = SESSION_MAX_COORDS - leave - total;
  if (rest >= 2) s.items.push({ id: 'i_kalan000001', type: 'line', layerId, geometry: { type: 'LineString', coordinates: Array(rest).fill([35, 33]) } });
}

test('O-1: ulke degisikliginin sekli ve taslak sekli nokta tavanina sayilir; kucultme gecer', () => {
  const { s, admin, layerId } = capSession();
  fillCoords(s, layerId, 100);
  assert.equal(sessionSize(s).coords, SESSION_MAX_COORDS - 100);
  const tooBig = (e) => bilingualErr(e, /3000000 nokta/, /3000000 points/);
  // Yeni (uydurma kodlu) ulke kaydi 200 noktali sekille tavani asar
  assert.throws(() => applyOp(s, admin, { kind: 'country:update', code: 'ZZ00', patch: { geometry: poly(200) } }), tooBig);
  assert.equal(s.countries.ZZ00, undefined, 'reddedilen kayit eklenmedi');
  // 60 noktalik sekil sigar, taslaga 60 nokta daha sigmaz
  applyOp(s, admin, { kind: 'country:update', code: 'ZZ00', patch: { geometry: poly(60) } });
  assert.equal(sessionSize(s).coords, SESSION_MAX_COORDS - 40);
  assert.throws(() => applyOp(s, admin, { kind: 'country:update', code: 'ZZ00', patch: { pending: { geometry: poly(60) } } }), tooBig);
  // Ulke noktalari oge tavanini da etkiler: kalan 40 noktaya 50 noktalik cizgi sigmaz
  const line = { type: 'LineString', coordinates: ring(50).slice(0, 50) };
  assert.throws(() => applyOp(s, admin, { kind: 'item:create', item: { type: 'line', layerId, geometry: line } }), tooBig);
  // Kucultme ve yalniz ad degisikligi her zaman gecer
  applyOp(s, admin, { kind: 'country:update', code: 'ZZ00', patch: { name: 'Uydurma' } });
  applyOp(s, admin, { kind: 'country:update', code: 'ZZ00', patch: { geometry: poly(10) } });
  assert.equal(sessionSize(s).coords, SESSION_MAX_COORDS - 90);
  applyOp(s, admin, { kind: 'country:update', code: 'ZZ00', patch: { pending: { geometry: poly(60) } } });
  assert.equal(sessionSize(s).coords, SESSION_MAX_COORDS - 30, 'taslak sekli de sayildi');
});

test('O-1: ulke degisikligi, katman, profil ve grup sayisina tavan; var olani duzenlemek gecer', () => {
  const { s, admin } = capSession();
  for (let i = s.layers.length; i < SESSION_MAX_LAYERS; i++) s.layers.push({ ...s.layers[0], id: `l_dolgu${String(i).padStart(5, '0')}`, order: i + 10 });
  assert.throws(() => applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Fazla' } }),
    (e) => bilingualErr(e, new RegExp(`en fazla ${SESSION_MAX_LAYERS} katman`), new RegExp(`at most ${SESSION_MAX_LAYERS} layers`)));
  assert.throws(() => applyOp(s, admin, { kind: 'bulk:import', layers: [{ id: 'x', name: 'Fazla' }], items: [] }), /katman/);
  applyOp(s, admin, { kind: 'layer:update', id: s.layers[1].id, patch: { name: 'Yeniden adlandi' } });

  for (let i = s.profiles.length; i < SESSION_MAX_PROFILES; i++) {
    s.profiles.push(makeProfile({ username: `taraf${i}`, displayName: `T${i}`, role: 'delegate', passHash: FAKE_HASH }));
  }
  assert.throws(() => applyOp(s, admin, { kind: 'profile:create', username: 'fazla', password: 'abcd', role: 'delegate' }),
    (e) => bilingualErr(e, /en fazla 1000 giriş/, /at most 1000 sign-ins/));

  for (let i = s.groups.length; i < SESSION_MAX_GROUPS; i++) s.groups.push({ id: `g_dolgu${String(i).padStart(5, '0')}`, name: `G${i}`, nameEn: '' });
  assert.throws(() => applyOp(s, admin, { kind: 'group:create', group: { name: 'Fazla' } }),
    (e) => bilingualErr(e, /en fazla 1000 grup/, /at most 1000 groups/));

  for (let i = 0; i < SESSION_MAX_COUNTRIES - 1; i++) s.countries[`Q${String(i).padStart(4, '0')}`] = { code: `Q${i}`, layerId: '' };
  applyOp(s, admin, { kind: 'country:update', code: 'TR', patch: { name: 'Türkiye (kriz)' } });
  assert.throws(() => applyOp(s, admin, { kind: 'country:update', code: 'ZZ01', patch: { name: 'Uydurma' } }),
    (e) => bilingualErr(e, /en fazla 2000 ülke değişikliği/, /at most 2000 country changes/));
  applyOp(s, admin, { kind: 'country:update', code: 'TR', patch: { name: 'Türkiye' } });
});

test('O-1: oge ve ulke metinlerinin toplam boyutuna tavan; yalniz buyuyen metin reddedilir', () => {
  const { s, admin, layerId } = capSession();
  const big = 'x'.repeat(20000);
  const per = 2 * big.length;
  let total = 0;
  let i = 0;
  while (total + per <= SESSION_MAX_TEXT - 10000) {
    s.items.push({ id: `i_metin${String(i++).padStart(6, '0')}`, type: 'marker', layerId, description: big, descriptionEn: big, geometry: { type: 'Point', coordinates: [0, 0] } });
    total += per;
  }
  // Kalan tam 10000 karakter olsun (tek aciklama alani LIMITS.description = 20000 ile kirpilir)
  const rem = SESSION_MAX_TEXT - 10000 - total;
  s.items.push({ id: 'i_metinkalan1', type: 'marker', layerId, description: big.slice(0, Math.ceil(rem / 2)), descriptionEn: big.slice(0, Math.floor(rem / 2)), geometry: { type: 'Point', coordinates: [0, 0] } });
  total += rem;
  const left = SESSION_MAX_TEXT - total;
  assert.equal(left, 10000);
  assert.equal(sessionSize(s).text, total);
  const tooMuch = (e) => bilingualErr(e, new RegExp(`${SESSION_MAX_TEXT} karakter`), new RegExp(`${SESSION_MAX_TEXT} characters`));
  const it = applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId, title: 'Kisa', geometry: { type: 'Point', coordinates: [1, 1] } } }).data.item;
  assert.throws(() => applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId, description: 'y'.repeat(left), geometry: { type: 'Point', coordinates: [1, 1] } } }), tooMuch);
  assert.throws(() => applyOp(s, admin, { kind: 'item:update', id: it.id, patch: { description: 'y'.repeat(left) } }), tooMuch);
  assert.throws(() => applyOp(s, admin, { kind: 'bulk:import', items: [{ type: 'marker', layerId, description: 'y'.repeat(left), geometry: { type: 'Point', coordinates: [1, 1] } }] }), tooMuch);
  assert.throws(() => applyOp(s, admin, { kind: 'country:update', code: 'TR', patch: { description: 'y'.repeat(left) } }), tooMuch);
  // Kisaltma, ayni boyda degisiklik ve silme gecer
  applyOp(s, admin, { kind: 'item:update', id: it.id, patch: { title: 'Kis' } });
  applyOp(s, admin, { kind: 'item:update', id: s.items[0].id, patch: { description: 'kisa' } });
  applyOp(s, admin, { kind: 'item:update', id: it.id, patch: { description: 'y'.repeat(left) } });
});

// ---------------------------------------------------------------- O-2 disa aktarma yuvasi

// Okumayan istemci: istegi gonderir, soketi duraklatir (cekirdek tamponu dolunca sunucunun yazmasi durur)
function stalledExport(base, sid, token) {
  const { port } = new URL(base);
  const sock = net.connect(Number(port), '127.0.0.1');
  let got = 0;
  let firstChunk = null;
  const first = new Promise((resolve) => { firstChunk = resolve; });
  let paused = false;
  sock.on('data', (d) => {
    got += d.length;
    firstChunk();
    if (!paused) { paused = true; sock.pause(); } // yalniz bir kez: sonra resume() okumaya doner
  });
  sock.on('error', () => {});
  const closed = new Promise((resolve) => sock.once('close', resolve));
  sock.write(`GET /api/sessions/${sid}/export HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer ${token}\r\nConnection: close\r\n\r\n`);
  return { sock, first, closed, bytes: () => got };
}

// Buyuk oturum: eski bicimde (icerik baslikta) 16 tur, her biri ~2 MB (disk yazimi yok, ayni metin paylasilir)
function bloat(srv, sid) {
  const s = srv.db.get(sid);
  const blob = 'z'.repeat(2 * 1024 * 1024);
  for (let i = 0; i < 16; i++) {
    s.snapshots.push({ id: `n_buyuk${String(i).padStart(5, '0')}`, name: `Tur ${i}`, nameEn: '', createdAt: i + 1, by: '', data: { items: [], layers: [], notes: blob } });
  }
}

test('O-2: okumayan istemci yuvayi yalniz kendi komitesi icin tutar ve ilerleme olmazsa baglantisi kesilir', async () => {
  assert.equal(EXPORT_PARALLEL, 1); // son dogrulama O-1: bellek; oturum basi kural genel sinir 2 iken sinanir
  assert.equal(EXPORT_IDLE_MS, 60000);
  await withServer({ limits: { exportIdleMs: 800, exportParallel: 2 } }, async (api) => {
    const a = (await newSession(api, 'A')).data;
    const b = (await newSession(api, 'B')).data;
    bloat(api.srv, a.sessionId);
    const slow = stalledExport(api.base, a.sessionId, a.token);
    await slow.first;
    // Yavas indirme suruyor: ayni komitenin ikinci disa aktarmasi 503, baska komiteninki 200
    const same = await api.http('GET', `/api/sessions/${a.sessionId}/export`, undefined, { token: a.token });
    assert.equal(same.status, 503);
    assert.ok(bilingual(same.data));
    assert.match(same.data.error, /Bu komitenin proje dosyası/);
    assert.equal(same.headers.get('retry-after'), '10');
    const other = await api.http('GET', `/api/sessions/${b.sessionId}/export`, undefined, { token: b.token });
    assert.equal(other.status, 200, 'baska komite yedegini indirebilir');
    JSON.parse(other.text);
    // Ilerleme yok: sunucu yuvayi birakir (istemci hala duraklatilmis, hicbir sey okumadi)
    const t0 = Date.now();
    let again = null;
    while (!again && Date.now() - t0 < 15000) {
      const r = await api.http('GET', `/api/sessions/${a.sessionId}/export`, undefined, { token: a.token });
      if (r.status === 200) again = r;
      else await new Promise((res) => { setTimeout(res, 100); });
    }
    assert.ok(again, 'zaman asimi yuvayi birakti');
    assert.equal(JSON.parse(again.text).snapshots.length, 16);
    // Duraklatilan istemci okumaya donunce yalniz cekirdek tamponundakini alir: baglanti sunucuda kesilmisti
    slow.sock.resume();
    await slow.closed;
    assert.ok(slow.bytes() < Buffer.byteLength(again.text), `dosyanin tamami gitmedi (${slow.bytes()} bayt)`);
  });
});

test('son dogrulama O-2: yavas ama okuyan istemcinin indirmesi bekci penceresinden uzun surse de kesilmez', async () => {
  await withServer({ limits: { exportIdleMs: 1000 } }, async (api) => {
    const a = (await newSession(api, 'A')).data;
    bloat(api.srv, a.sessionId);
    api.srv.db.get(a.sessionId).snapshots.splice(4); // 4 tur x 2 MB: test kisa kalsin
    // Yavas okuyucu: her veri parcasindan sonra 60 ms durur (ilerleme var, ama ~2 MB'lik tek parcanin tamamen bosalmasi
    // bekci penceresinden uzun surer)
    const { port } = new URL(api.base);
    const sock = net.connect(Number(port), '127.0.0.1');
    let got = 0;
    sock.on('data', (d) => {
      got += d.length;
      sock.pause();
      setTimeout(() => sock.resume(), 60);
    });
    sock.on('error', () => {});
    const closed = new Promise((resolve) => sock.once('close', resolve));
    const t0 = Date.now();
    sock.write(`GET /api/sessions/${a.sessionId}/export HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer ${a.token}\r\nConnection: close\r\n\r\n`);
    await closed;
    const ms = Date.now() - t0;
    const full = await api.http('GET', `/api/sessions/${a.sessionId}/export`, undefined, { token: a.token });
    assert.equal(full.status, 200);
    const body = Buffer.byteLength(full.text);
    assert.ok(ms > 1000, `indirme bekci penceresinden uzun surmeli (${ms} ms)`);
    assert.ok(got >= body, `dosyanin tamami gitti (${got} / ${body} bayt govde, ${ms} ms)`);
  });
});

test('O-2: sunucu genelinde ust sinir; dolunca baska komite de iki dilli 503', async () => {
  await withServer({ limits: { exportParallel: 1, exportIdleMs: 30000 } }, async (api) => {
    const a = (await newSession(api, 'A')).data;
    const b = (await newSession(api, 'B')).data;
    bloat(api.srv, a.sessionId);
    const slow = stalledExport(api.base, a.sessionId, a.token);
    await slow.first;
    const other = await api.http('GET', `/api/sessions/${b.sessionId}/export`, undefined, { token: b.token });
    assert.equal(other.status, 503);
    assert.ok(bilingual(other.data));
    assert.match(other.data.errorEn, /other project files/);
    slow.sock.destroy();
    await slow.closed;
    let ok = null;
    for (let i = 0; i < 50 && !ok; i++) {
      const r = await api.http('GET', `/api/sessions/${b.sessionId}/export`, undefined, { token: b.token });
      if (r.status === 200) ok = r;
      else await new Promise((res) => { setTimeout(res, 50); });
    }
    assert.ok(ok, 'istemci kapatinca yuva bosaldi');
  });
});

// ---------------------------------------------------------------- O-3 kurulum anahtarinin yerel muafiyeti

// fetch bos degerli basligi atabilir: ham http istegi
function rawPost(base, url, body, headers) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request(`${base}${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), ...headers },
    }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('error', reject);
    req.end(data);
  });
}

test('O-3: yonlendirme basliklari genis liste; bos degerli baslik da yerel saymaz', async () => {
  for (const h of ['true-client-ip', 'fly-client-ip', 'x-client-ip', 'x-cluster-client-ip', 'forwarded-for']) {
    assert.ok(FORWARD_HEADERS.includes(h), h);
  }
  await withServer({ setupKey: 'ANAH-TAR-2026-UZUN', setupKeyLocal: true }, async (api) => {
    const body = { name: 'Uzak', adminUsername: 'masa', adminPassword: ADMIN_PW };
    for (const [k, v] of [['True-Client-IP', '198.51.100.4'], ['Fly-Client-IP', '198.51.100.4'], ['X-Client-IP', '198.51.100.4'],
      ['X-Cluster-Client-IP', '198.51.100.4'], ['Forwarded-For', '198.51.100.4'], ['X-Forwarded-For', ''], ['X-Real-IP', '']]) {
      const r = await rawPost(api.base, '/api/sessions', body, { [k]: v });
      assert.equal(r.status, 403, `${k}: "${v}"`);
    }
    assert.equal((await rawPost(api.base, '/api/sessions', body, {})).status, 201, 'basliksiz loopback hala muaf');
  });
});

test('O-3: NODE_ENV=production ya da NOMOS_SETUP_KEY_LOCAL=0 iken yerel muafiyet yok', async () => {
  assert.equal(setupKeyLocalAllowed({}), true);
  assert.equal(setupKeyLocalAllowed({ NODE_ENV: 'production' }), false);
  assert.equal(setupKeyLocalAllowed({ NODE_ENV: 'production', NOMOS_SETUP_KEY_LOCAL: '1' }), false, 'yayinda acilamaz');
  for (const v of ['0', 'false', 'off', 'hayir']) assert.equal(setupKeyLocalAllowed({ NOMOS_SETUP_KEY_LOCAL: v }), false, v);
  assert.equal(setupKeyLocalAllowed({ NOMOS_SETUP_KEY_LOCAL: '1' }), true);

  const saved = { NODE_ENV: process.env.NODE_ENV, L: process.env.NOMOS_SETUP_KEY_LOCAL };
  const restore = () => {
    if (saved.NODE_ENV === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = saved.NODE_ENV;
    if (saved.L === undefined) delete process.env.NOMOS_SETUP_KEY_LOCAL; else process.env.NOMOS_SETUP_KEY_LOCAL = saved.L;
  };
  try {
    await withServer({ setupKey: 'ANAH-TAR-2026-UZUN' }, async (api) => {
      delete process.env.NODE_ENV;
      delete process.env.NOMOS_SETUP_KEY_LOCAL;
      assert.equal((await api.http('GET', '/api/info')).data.setupKeyRequired, false);
      assert.equal((await newSession(api, 'Yerel')).status, 201);
      process.env.NODE_ENV = 'production';
      assert.equal((await api.http('GET', '/api/info')).data.setupKeyRequired, true, 'yayinda yerel de anahtar ister');
      const r = await newSession(api, 'Yerel2');
      assert.equal(r.status, 403);
      assert.ok(bilingual(r.data));
      assert.equal((await newSession(api, 'Yerel3', { setupKey: 'ANAH-TAR-2026-UZUN' })).status, 201);
      delete process.env.NODE_ENV;
      process.env.NOMOS_SETUP_KEY_LOCAL = '0';
      assert.equal((await newSession(api, 'Yerel4')).status, 403);
    });
  } finally {
    restore();
  }
});

// ---------------------------------------------------------------- D-1 soket jetonu parametresi ve polling

test('D-1: jeton sorguda zt ile gider; gercek polling tasimasi baglanir, eski t parametresi jeton sayilmaz', async () => {
  assert.equal(SOCKET_TOKEN_PARAM, 'zt');
  await withServer({}, async (api) => {
    const created = (await newSession(api)).data;
    // Kitaplik polling isteklerine kendi 't' zaman damgasini ekler: jeton ezilmemeli
    const P = await api.connect(created.token, { transports: ['polling'] });
    assert.equal(P.sock.io.engine.transport.name, 'polling');
    const r = await P.op('layer:create', { layer: { name: 'Polling' } });
    assert.equal(r.ok, true, `${r.error}`);
    // Eski istemci bicimi (jeton t'de) el sikismasinda reddedilir
    const old = ioc(api.base, { auth: { token: created.token }, query: { t: created.token }, transports: ['polling'], reconnection: false, forceNew: true });
    const err = await new Promise((resolve) => { old.once('connect_error', resolve); old.once('connect', () => resolve(null)); });
    old.disconnect();
    assert.ok(err, 't parametresi jeton sayilmadi');
    // Varsayilan sira (websocket, sonra polling) de calisir
    const W = await api.connect(created.token, { transports: ['websocket', 'polling'] });
    assert.ok(W.sock.connected);
  });
});

// ---------------------------------------------------------------- D-2 Kriz Masasi op sikligi oturum basina

test('D-2: Kriz Masasi op sikligi butun admin profillerinde toplam; ikinci admin siniri katlayamaz', async () => {
  await withServer({}, async (api) => {
    const created = (await newSession(api)).data;
    const A = await api.connect(created.token);
    const made = await A.op('profile:create', { username: 'masa2', password: 'ikinci-sifre-26', role: 'admin' });
    assert.equal(made.ok, true, made.error);
    const login = await api.http('POST', '/api/login', { code: created.code, username: 'masa2', password: 'ikinci-sifre-26' });
    assert.equal(login.status, 200);
    const B = await api.connect(login.data.token);
    const half = Math.floor(ADMIN_OP_RATE_MAX / 2);
    // SPEC-v13 G-4: reddedilen op profil butcesini tuketmez; sinir kabul edilen (salt okunur) op ile sinanir
    const first = await Promise.all(Array.from({ length: half }, () => A.op('session:info')));
    const second = await Promise.all(Array.from({ length: ADMIN_OP_RATE_MAX - half + 7 }, () => B.op('session:info')));
    const fast = [...first, ...second].filter((r) => r && r.ok === false && /Çok hızlı/.test(r.error));
    assert.equal(fast.length, 7 + 1, 'profile:create dahil toplam sinirin ustundekiler reddedildi');
  });
});

// ---------------------------------------------------------------- D-4 / D-5 / O-3 acilis denetimleri

test('D-4: ornek kurulum anahtariyla sunucu iki dilli hatayla acilmaz, kilit birakmaz; kisa anahtar uyari alir', async () => {
  const env = fs.readFileSync(path.join(ROOT, 'deploy', 'ornek.env'), 'utf8');
  assert.match(env, new RegExp(`^NOMOS_SETUP_KEY=${SAMPLE_SETUP_KEY}\\s*$`, 'm'), 'sabit ornek.env ile ayni');
  assert.equal(isSampleSetupKey(` ${SAMPLE_SETUP_KEY} `), true);
  assert.equal(isSampleSetupKey('uzun-rastgele-bir-anahtar'), true, 'YAYIN.md Fly ornegi');
  const dataDir = tmp('nomos-dogrulama-ornek-');
  try {
    await assert.rejects(startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, dataDir, setupKey: SAMPLE_SETUP_KEY }),
      (e) => e.code === 'NOMOS_SETUP_KEY_SAMPLE' && /örnek değer/.test(e.message) && /sample value/.test(e.messageEn));
    assert.equal(fs.existsSync(path.join(dataDir, LOCK_FILE)), false, 'veri klasoru kilitlenmedi');
    const saved = process.env.NOMOS_SETUP_KEY;
    process.env.NOMOS_SETUP_KEY = SAMPLE_SETUP_KEY;
    try {
      await assert.rejects(startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, dataDir }),
        (e) => e.code === 'NOMOS_SETUP_KEY_SAMPLE');
    } finally {
      if (saved === undefined) delete process.env.NOMOS_SETUP_KEY; else process.env.NOMOS_SETUP_KEY = saved;
    }
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  const short = startupWarnings({ NOMOS_SETUP_KEY: 'kisa-anahtar' });
  assert.equal(short.length, 2);
  assert.match(short[0], /UYARI: NOMOS_SETUP_KEY 16 karakterden kısa/);
  assert.match(short[1], /WARNING: NOMOS_SETUP_KEY is shorter than 16/);
  assert.deepEqual(startupWarnings({ NOMOS_SETUP_KEY: 'Qm7x-Rt2p-Kw9z-Lb4n' }), []);
  assert.deepEqual(startupWarnings({ NODE_ENV: 'production', NOMOS_SETUP_KEY: 'Qm7x-Rt2p-Kw9z-Lb4n' }), []);
});

test('D-5: NODE_ENV=production iken NOMOS_SOCKET_AUTH=0 yok sayilir (uyariyla)', () => {
  assert.equal(socketAuthFromEnv({}), true);
  assert.equal(socketAuthFromEnv({ NOMOS_SOCKET_AUTH: '0' }), false, 'gelistirmede kapatilabilir');
  assert.equal(socketAuthFromEnv({ NOMOS_SOCKET_AUTH: '0', NODE_ENV: 'production' }), true);
  const w = startupWarnings({ NOMOS_SOCKET_AUTH: '0', NODE_ENV: 'production', NOMOS_SETUP_KEY: 'Qm7x-Rt2p-Kw9z-Lb4n' });
  assert.equal(w.length, 2);
  assert.match(w[0], /yok sayıldı/);
  assert.match(w[1], /ignored in production/);
});

// ---------------------------------------------------------------- D-7 CSP, D-8 yapi kimligi, D-3 Caddy gunlugu

test('D-7: CSP oge gorsellerine (https) izin verir; betik, baglanti ve cerceve yine ayni koken', async () => {
  const dir = (name) => CSP_POLICY.split(';').map((p) => p.trim()).find((p) => p.startsWith(`${name} `)) || '';
  const img = dir('img-src').split(/\s+/);
  assert.ok(img.includes('https:'), 'kullanicinin https gorsel adresi yuklenebilir');
  assert.equal(img.includes('http:'), false);
  assert.equal(img.includes('*'), false);
  assert.equal(dir('script-src'), "script-src 'self'");
  assert.equal(dir('connect-src'), "connect-src 'self'");
  assert.equal(dir('frame-ancestors'), "frame-ancestors 'self'");
  // Doseme sunuculari https oldugu icin img-src kapsaminda
  const mapJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'map.js'), 'utf8');
  const tiles = [...mapJs.matchAll(/['"`](https?:\/\/[^'"`]*\{z\}[^'"`]*)['"`]/g)].map((m) => m[1]);
  const esri = mapJs.match(/const ESRI = ['"`]([^'"`]+)['"`]/);
  assert.ok(esri, 'Esri kok adresi bulundu');
  tiles.push(esri[1]);
  assert.ok(tiles.length >= 3, `doseme adresleri bulundu: ${tiles.length}`);
  for (const u of tiles) assert.match(u, /^https:\/\//, u);
  await withServer({ csp: true }, async (api) => {
    assert.equal((await fetch(`${api.base}/js/main.js`)).headers.get('content-security-policy'), CSP_POLICY);
    // sayfada yalniz ice aktarma haritasinin ozeti eklenir (SPEC-v44 3.4; icerigiyle esligi gece-16'da)
    assert.equal((await fetch(`${api.base}/`)).headers.get('content-security-policy').replace(/ 'sha256-[^']+'/, ''), CSP_POLICY);
  });
});

test('D-8: yapi kimligi acilis zamanini tasimaz; ayni kodla yeniden baslatmada degismez', async () => {
  const id = makeBuildId();
  assert.match(id, /^\d+\.\d+\.\d+-[0-9a-f]{12}$/);
  assert.equal(makeBuildId(), id);
  let first = '';
  await withServer({}, async (api) => { first = (await api.http('GET', '/api/info')).data.buildId; });
  await new Promise((r) => { setTimeout(r, 20); });
  await withServer({}, async (api) => {
    assert.equal((await api.http('GET', '/api/info')).data.buildId, first, 'yeniden baslatmada ayni');
  });
  assert.equal(first, id);
});

test('D-3: Caddyfile erisim gunlugu yazmaz (jeton sorgu dizgisinde gider); YAYIN.md maskeleme notu tasir', () => {
  const caddy = fs.readFileSync(path.join(ROOT, 'deploy', 'Caddyfile'), 'utf8');
  const directives = caddy.split(/\r?\n/).filter((l) => !/^\s*#/.test(l));
  assert.equal(directives.some((l) => /^\s*log(\s|\{|$)/.test(l)), false, 'Caddy log yonergesi yok (erisim gunlugu kapali)');
  const yayin = fs.readFileSync(path.join(ROOT, 'docs', 'YAYIN.md'), 'utf8');
  assert.match(yayin, /erişim günlüğü/i);
  assert.match(yayin, /sorgu dizgisini maskeleyin/);
  assert.match(yayin, /NOMOS_SETUP_KEY_LOCAL/);
});

test('D-9: NOMOS_MAX_STORED=0 butun komite acmayi durdurmaz; varsayilana doner', () => {
  assert.equal(maxStoredFromEnv({ NOMOS_MAX_STORED: '0' }), MAX_STORED);
  assert.equal(maxStoredFromEnv({ NOMOS_MAX_STORED: '-3' }), MAX_STORED);
  assert.equal(maxStoredFromEnv({ NOMOS_MAX_STORED: '1' }), 1);
  assert.equal(maxStoredFromEnv({ NOMOS_MAX_STORED: '250' }), 250);
  assert.equal(maxStoredFromEnv({}), MAX_STORED);
});

test('S-1: Host basligi yerel ad degilse (DNS yeniden baglama) istek yerel sayilmaz', async () => {
  await withServer({ setupKey: 'ANAH-TAR-2026-UZUN', setupKeyLocal: true }, async (api) => {
    const body = { name: 'Yeniden', adminUsername: 'masa', adminPassword: ADMIN_PW };
    assert.equal((await rawPost(api.base, '/api/sessions', body, { Host: 'kotu.example:80' })).status, 403);
    assert.equal((await rawPost(api.base, '/api/sessions', body, { Host: `localhost:${api.srv.port}` })).status, 201);
    assert.equal((await rawPost(api.base, '/api/sessions', body, { Host: `127.0.0.1:${api.srv.port}` })).status, 201);
    assert.equal((await rawPost(api.base, '/api/sessions', body, { Host: `[::1]:${api.srv.port}` })).status, 201);
  });
});

test('Tarayici O-1: REST cikisi ayni jetonla bagli soketlere once iki dilli kicked gonderir', async () => {
  await withServer({}, async (api) => {
    const created = (await newSession(api)).data;
    const tab1 = await api.connect(created.token);
    const tab2 = await api.connect(created.token);
    const kicked = new Promise((resolve) => tab2.sock.once('kicked', resolve));
    const gone = new Promise((resolve) => tab2.sock.once('disconnect', resolve));
    assert.equal((await api.http('POST', '/api/logout', {}, { token: created.token })).status, 200);
    const info = await kicked;
    assert.ok(info.reason && info.reasonEn && info.reason !== info.reasonEn);
    assert.equal(await gone, 'io server disconnect');
    assert.ok(tab1.msgs.some((m) => m.event === 'kicked'));
  });
});
