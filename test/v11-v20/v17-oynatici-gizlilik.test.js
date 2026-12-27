// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 B: tur okuma ucunun gizliligi, GERCEK sunucu ve GERCEK delege
// ve gozlemci jetonu/soketiyle. Zararsiz oyun yazilimi. Sinananlar: delege ve gozlemci var olan ve olmayan tur
// kimliginde AYNI 403 govdesi; jetonsuz ve adreste jetonla 401; baska komitenin Kriz Masasi 403; cikis yapilmis jeton 401;
// yanitta by yok; Cache-Control no-store; Kriz Masasi turu okurken ve listeyi gezerken delege ve gozlemci soketine HICBIR
// ileti gitmez (onAny) ve oturumun rev'i degismez; istemci oynaticisi sunucuya op olarak yalniz snapshot:list gonderir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { SOCKET_TOKEN_PARAM } from '../../server/realtime.js';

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
const url = (sid, rid) => `/api/sessions/${sid}/rounds/${rid}`;
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

async function committee(api, name) {
  const created = (await api.http('POST', '/api/sessions', { name, adminUsername: 'masa', adminPassword: ADMIN_PW })).data;
  const A = await api.connect(created.token);
  return { sid: created.sessionId, code: created.code, token: created.token, A };
}

test('delege ve gozlemci: var olan ve olmayan turda ayni 403; jetonsuz 401; adreste jeton 401; baska komite 403', async () => {
  await withServer({}, async (api) => {
    const k = await committee(api, 'Gizli komite');
    await k.A.opOk('profile:create', { username: 'del1', password: 'pw-del1', role: 'delegate' });
    await k.A.opOk('profile:create', { username: 'gozl', password: 'pw-gozl', role: 'observer' });
    const login = async (u) => (await api.http('POST', '/api/login', { code: k.code, username: u, password: `pw-${u}` })).data.token;
    const tD = await login('del1');
    const tO = await login('gozl');
    const r1 = (await k.A.opOk('snapshot:create', { name: 'GIZLI TUR ADI' })).snapshot;
    const bodies = [];
    for (const tok of [tD, tO]) {
      for (const rid of [r1.id, 'snap_yokyokyok', '..%2Fx']) {
        const r = await api.http('GET', url(k.sid, rid), undefined, { token: tok });
        assert.equal(r.status, 403, `${rid}: ${r.text}`);
        assert.equal(r.headers.get('cache-control'), 'no-store');
        assert.ok(!r.text.includes('GIZLI'));
        bodies.push(r.text);
      }
    }
    assert.equal(new Set(bodies).size, 1, 'her kimlikte ayni govde');
    const one = JSON.parse(bodies[0]);
    assert.ok(one.error && one.errorEn);
    // delege 429'a da 503'e de hic ulasmaz (rol denetimi once)
    for (let i = 0; i < 70; i++) assert.equal((await api.http('GET', url(k.sid, r1.id), undefined, { token: tD })).status, 403);
    // jetonsuz ve adreste jeton
    const none = await api.http('GET', url(k.sid, r1.id));
    assert.equal(none.status, 401);
    assert.ok(none.data.error && none.data.errorEn);
    assert.equal((await api.http('GET', `${url(k.sid, r1.id)}?token=${encodeURIComponent(k.token)}`)).status, 401);
    // baska komitenin Kriz Masasi: 403 (kendi komitesinin kimligiyle 404)
    const other = await committee(api, 'Öteki komite');
    const cross = await api.http('GET', url(k.sid, r1.id), undefined, { token: other.token });
    assert.equal(cross.status, 403);
    assert.equal((await api.http('GET', url(other.sid, r1.id), undefined, { token: other.token })).status, 404);
    // Kriz Masasi: 200, by yok
    const ok = await api.http('GET', url(k.sid, r1.id), undefined, { token: k.token });
    assert.equal(ok.status, 200);
    assert.ok(!('by' in ok.data.round));
    // cikis yapilmis jeton 401
    const logout = await api.http('POST', '/api/logout', {}, { token: tD });
    if (logout.status < 300) assert.equal((await api.http('GET', url(k.sid, r1.id), undefined, { token: tD })).status, 401);
  });
});

test('Kriz Masasi okurken ve listeyi gezerken delege ve gozlemci soketine hicbir ileti gitmez; rev degismez', async () => {
  await withServer({}, async (api) => {
    const k = await committee(api, 'Komite');
    const layer = (await k.A.opOk('layer:create', { layer: { name: 'Gizli katman', visibility: { mode: 'admin' } } })).layer;
    await k.A.opOk('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Gizli birlik', geometry: { type: 'Point', coordinates: [1, 1] } } });
    await k.A.opOk('profile:create', { username: 'del1', password: 'pw-del1', role: 'delegate' });
    await k.A.opOk('profile:create', { username: 'gozl', password: 'pw-gozl', role: 'observer' });
    const login = async (u) => (await api.http('POST', '/api/login', { code: k.code, username: u, password: `pw-${u}` })).data.token;
    const D = await api.connect(await login('del1'));
    const O = await api.connect(await login('gozl'));
    const rounds = [];
    for (const name of ['Tur 1', 'Tur 2', 'Tur 3']) rounds.push((await k.A.opOk('snapshot:create', { name })).snapshot);
    await new Promise((r) => { setTimeout(r, 300); });
    const d0 = D.msgs.length;
    const o0 = O.msgs.length;
    const rev0 = api.srv.db.get(k.sid).rev;
    // oynatici: liste + uc tur ileri geri + tekrar
    await k.A.opOk('snapshot:list', {});
    for (const rid of [rounds[0].id, rounds[1].id, rounds[2].id, rounds[1].id, rounds[0].id]) {
      const r = await api.http('GET', url(k.sid, rid), undefined, { token: k.token });
      assert.equal(r.status, 200);
    }
    await k.A.opOk('snapshot:list', {});
    await new Promise((r) => { setTimeout(r, 400); });
    assert.deepEqual(D.msgs.slice(d0), [], 'delege soketine ileti yok');
    assert.deepEqual(O.msgs.slice(o0), [], 'gozlemci soketine ileti yok');
    assert.equal(api.srv.db.get(k.sid).rev, rev0, 'rev degismedi');
  });
});

test('istemci oynaticisi sunucuya op olarak yalniz snapshot:list gonderir; jeton adrese yazilmaz', () => {
  const src = read('public/js/roundplay.js');
  const ops = [...src.matchAll(/\bop\(\s*'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(ops)], ['snapshot:list']);
  assert.doesNotMatch(src, /staffEmit|staffRequest|socket\.emit/);
  assert.match(src, /Authorization: `Bearer \$\{/);
  assert.doesNotMatch(src, /\?token=|zt=/);
  const entry = read('public/js/roundplay-entry.js');
  assert.doesNotMatch(entry, /\bop\(/);
});
