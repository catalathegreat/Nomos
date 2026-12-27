// v3 duzeltme turu [S] testleri (docs/denetim/DUZELTME-v3.md): katman degisince gorunurluk 'inherit' olur
// (SPEC-v3 7, S Y-2), canli pid'in kilidi yasina bakilmadan korunur (S Y-1), katman silinince ulke degisikligi
// katmansiz kalir (S Y-5), GET /api/info (M Y1 / T1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { acquireDataLock, isStaleLock, probeOwner, LOCK_FILE, LOCK_STALE_MS } from '../../server/lock.js';
import { lanAddresses, lanUrls, publicUrlFromEnv } from '../../server/routes.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { bariyer, bariyerler } from '../yardimcilar/bekle.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const tmpDir = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const ENTRY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'index.js');
const view = (s, p) => filterStateFor(buildFullState(s), p);

function opsSetup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'V3 düzeltme', admin });
  const d = makeProfile({ username: 'd', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(d);
  const pub = applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const hid = applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  return { s, admin, d, pub, hid };
}

const mk = (s, P, item) => applyOp(s, P, { kind: 'item:create', item: { type: 'marker', geometry: pt(), ...item } }).data.item;
const itemOf = (s, id) => s.items.find((i) => i.id === id);

async function withServer(fn) {
  const dataDir = tmpDir('nomos-v3fix-');
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    srv,
    base,
    async http(method, url, body, token) {
      const headers = { Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
    },
    connect(token) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
        const c = { sock, msgs: [] };
        sock.onAny((event, data) => c.msgs.push({ event, data }));
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        c.opOk = async (kind, payload) => {
          const r = await c.op(kind, payload);
          assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
          return r.data;
        };
        c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
        c.patches = (from = 0) => c.msgs.slice(from).filter((m) => m.event === 'patch').map((m) => m.data);
        sock.once('state', () => resolve(c));
        sock.once('connect_error', reject);
        socks.push(sock);
      });
    },
  };
  try {
    await fn(api);
  } finally {
    for (const so of socks) so.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function adminAndDelegate(api) {
  const created = await api.http('POST', '/api/sessions', { name: 'Taşıma', adminUsername: 'masa', adminPassword: 'gizli123' });
  assert.equal(created.status, 201);
  const A = await api.connect(created.data.token);
  await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: true });
  const dl = await api.http('POST', '/api/login', { code: created.data.code, username: 'dela', password: 'pw-dela' });
  const D = await api.connect(dl.data.token);
  return { A, D };
}

// Yamalarda bu kimlik icin remove geldi mi?
const removedIn = (patches, key, id) => patches.some((p) => p[key] && p[key].remove.includes(id));
const upsertedIn = (patches, key, id) => patches.some((p) => p[key] && p[key].upsert.some((x) => (x.id || x.code) === id));

// ---------------------------------------------------------------- SPEC-v3 7: katman degisince inherit

test('v3fix-7: item:create gorunurluk gelmezse inherit; delegenin notu yine yalniz kendisine', () => {
  const { s, admin, d, pub } = opsSetup();
  assert.equal(mk(s, admin, { layerId: pub.id }).visibility.mode, 'inherit');
  assert.equal(mk(s, admin, { layerId: pub.id, visibility: { mode: 'admin' } }).visibility.mode, 'admin');
  const note = mk(s, d, { layerId: pub.id, visibility: { mode: 'public' } });
  const raw = itemOf(s, note.id).visibility;
  assert.equal(raw.mode, 'custom');
  assert.deepEqual(raw.allowedProfiles, [d.id]);
});

test('v3fix-7: item:update layerId degisip visibility yoksa inherit; varsa o; katman ayniysa dokunulmaz', () => {
  const { s, admin, d, pub, hid } = opsSetup();
  const a = mk(s, admin, { layerId: pub.id, visibility: { mode: 'public' } });
  assert.ok(view(s, d).items.some((i) => i.id === a.id));
  // ayni katman, baska alan: elle verilmis gorunurluk korunur
  applyOp(s, admin, { kind: 'item:update', id: a.id, patch: { title: 'Birlik', layerId: pub.id } });
  assert.equal(itemOf(s, a.id).visibility.mode, 'public');
  // gizli katmana tasindi, gorunurluk gonderilmedi: inherit (= gizli), delege artik gormez
  applyOp(s, admin, { kind: 'item:update', id: a.id, patch: { layerId: hid.id } });
  const moved = itemOf(s, a.id);
  assert.equal(moved.layerId, hid.id);
  assert.deepEqual(moved.visibility, { mode: 'inherit', isPublic: false, allowedProfiles: [], allowedGroups: [] });
  assert.ok(!view(s, d).items.some((i) => i.id === a.id));
  // ayni istekte gorunurluk gonderilirse o kullanilir
  applyOp(s, admin, { kind: 'item:update', id: a.id, patch: { layerId: pub.id, visibility: { mode: 'admin' } } });
  assert.equal(itemOf(s, a.id).visibility.mode, 'admin');
  // 'visibility: undefined' gonderilmemis sayilir
  applyOp(s, admin, { kind: 'item:update', id: a.id, patch: { layerId: hid.id, visibility: undefined } });
  assert.equal(itemOf(s, a.id).visibility.mode, 'inherit');
});

test('v3fix-7: items:bulkUpdate layerId ile inherit; visibility de gelirse o; katmani ayni kalan ogeye dokunulmaz', () => {
  const { s, admin, pub, hid } = opsSetup();
  const a = mk(s, admin, { layerId: pub.id, visibility: { mode: 'public' } });
  const b = mk(s, admin, { layerId: hid.id, visibility: { mode: 'public' } }); // zaten hedef katmanda
  applyOp(s, admin, { kind: 'items:bulkUpdate', ids: [a.id, b.id], patch: { layerId: hid.id } });
  assert.equal(itemOf(s, a.id).visibility.mode, 'inherit');
  assert.equal(itemOf(s, b.id).visibility.mode, 'public');
  applyOp(s, admin, { kind: 'items:bulkUpdate', ids: [a.id, b.id], patch: { layerId: pub.id, visibility: { mode: 'admin' } } });
  assert.equal(itemOf(s, a.id).visibility.mode, 'admin');
  assert.equal(itemOf(s, b.id).visibility.mode, 'admin');
});

test('v3fix-7: country:update layerId degisince inherit; ilk kez katmanla acilan ulke de inherit', () => {
  const { s, admin, d, pub, hid } = opsSetup();
  applyOp(s, admin, { kind: 'country:update', code: 'RUS', patch: { name: 'Sınır', visibility: { mode: 'public' } } });
  assert.equal(s.countries.RUS.visibility.mode, 'public');
  applyOp(s, admin, { kind: 'country:update', code: 'RUS', patch: { name: 'Sınır 2' } });
  assert.equal(s.countries.RUS.visibility.mode, 'public', 'katman degismeyince gorunurluk korunur');
  applyOp(s, admin, { kind: 'country:update', code: 'RUS', patch: { layerId: hid.id } });
  assert.equal(s.countries.RUS.visibility.mode, 'inherit');
  assert.equal(view(s, d).countries.RUS, undefined);
  applyOp(s, admin, { kind: 'country:update', code: 'RUS', patch: { layerId: pub.id } });
  assert.equal(view(s, d).countries.RUS.name, 'Sınır 2');
  applyOp(s, admin, { kind: 'country:update', code: 'FRA', patch: { layerId: pub.id } });
  assert.equal(s.countries.FRA.visibility.mode, 'inherit');
  applyOp(s, admin, { kind: 'country:update', code: 'FRA', patch: { layerId: hid.id, visibility: { mode: 'public' } } });
  assert.equal(s.countries.FRA.visibility.mode, 'public');
});

test('v3fix-7 (canli): public oge gizli katmana tasininca delegeye remove gider (item:update ve items:bulkUpdate)', async () => {
  await withServer(async (api) => {
    const { A, D } = await adminAndDelegate(api);
    const pub = (await A.opOk('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const hid = (await A.opOk('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    const a = (await A.opOk('item:create', { item: { type: 'marker', layerId: pub.id, geometry: pt(), title: 'A', visibility: { mode: 'public' } } })).item;
    const b = (await A.opOk('item:create', { item: { type: 'marker', layerId: pub.id, geometry: pt(), title: 'B', visibility: { mode: 'public' } } })).item;
    const c = (await A.opOk('item:create', { item: { type: 'marker', layerId: hid.id, geometry: pt(), title: 'C' } })).item;
    await bariyer(D);
    assert.ok(upsertedIn(D.patches(), 'items', a.id) && upsertedIn(D.patches(), 'items', b.id));
    assert.ok(!upsertedIn(D.patches(), 'items', c.id));

    let m = D.msgs.length;
    const upd = await A.opOk('item:update', { id: a.id, patch: { layerId: hid.id } });
    assert.equal(upd.item.visibility.mode, 'inherit');
    await bariyer(D);
    assert.ok(removedIn(D.patches(m), 'items', a.id), 'item:update sonrasi delegeye remove gitmeli');

    m = D.msgs.length;
    await A.opOk('items:bulkUpdate', { ids: [b.id], patch: { layerId: hid.id } });
    await bariyer(D);
    assert.ok(removedIn(D.patches(m), 'items', b.id), 'items:bulkUpdate sonrasi delegeye remove gitmeli');

    // ters yon: gizli katmandaki inherit oge acik katmana tasininca delege alir
    m = D.msgs.length;
    await A.opOk('items:bulkUpdate', { ids: [c.id], patch: { layerId: pub.id } });
    await bariyer(D);
    assert.ok(upsertedIn(D.patches(m), 'items', c.id));
  });
});

// ---------------------------------------------------------------- S Y-5: katman silinince ulke kalir

test('v3fix-Y5: tasima hedefsiz layer:delete ogeleri siler, ulke degisikligini katmansiz birakir', () => {
  const { s, admin, d, pub } = opsSetup();
  const it = mk(s, admin, { layerId: pub.id });
  const geom = { type: 'Polygon', coordinates: [[[30, 50], [40, 50], [40, 60], [30, 50]]] };
  applyOp(s, admin, { kind: 'country:update', code: 'RUS', patch: { layerId: pub.id, name: 'Düzenlenmiş Rusya', geometry: geom } });
  applyOp(s, admin, { kind: 'country:update', code: 'UKR', patch: { layerId: pub.id, name: 'Açık Ukrayna', visibility: { mode: 'public' } } });
  assert.ok(view(s, d).countries.RUS);
  const res = applyOp(s, admin, { kind: 'layer:delete', id: pub.id });
  assert.equal(itemOf(s, it.id), undefined);
  assert.equal(s.countries.RUS.layerId, '');
  assert.equal(s.countries.RUS.name, 'Düzenlenmiş Rusya');
  assert.deepEqual(s.countries.RUS.geometry.coordinates, geom.coordinates);
  assert.ok(res.changed.countries.has('RUS'));
  // inherit + katmansiz = yalniz Kriz Masasi; elle public yapilmis olan acik kalir
  assert.equal(view(s, d).countries.RUS, undefined);
  assert.equal(view(s, d).countries.UKR.name, 'Açık Ukrayna');
  assert.ok(view(s, admin).countries.RUS);
});

test('v3fix-Y5 (canli): katman silinince delege inherit ulkeyi remove ile kaybeder, admin katmansiz alir', async () => {
  await withServer(async (api) => {
    const { A, D } = await adminAndDelegate(api);
    const pub = (await A.opOk('layer:create', { layer: { name: 'Sınırlar', visibility: { mode: 'public' } } })).layer;
    await A.opOk('country:update', { code: 'SYR', patch: { layerId: pub.id, name: 'Suriye' } });
    await bariyer(D);
    assert.ok(upsertedIn(D.patches(), 'countries', 'SYR'));
    const ma = A.msgs.length;
    const md = D.msgs.length;
    await A.opOk('layer:delete', { id: pub.id });
    await bariyerler(A, D);
    const aUp = A.patches(ma).flatMap((p) => (p.countries ? p.countries.upsert : [])).find((c) => c.code === 'SYR');
    assert.ok(aUp, 'admin ulkeyi yama ile almali');
    assert.equal(aUp.layerId, '');
    const dGot = D.patches(md).some((p) => p.countries && p.countries.remove.includes('SYR'))
      || D.msgs.slice(md).some((x) => x.event === 'state' && !x.data.countries.SYR);
    assert.ok(dGot, 'delege ulkeyi kaybetmeli');
  });
});

// ---------------------------------------------------------------- S Y-1: canli pid'in kilidi

function sleeper() {
  return spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
}
async function killWait(ch) {
  ch.kill('SIGKILL');
  await new Promise((r) => (ch.exitCode !== null || ch.signalCode ? r() : ch.once('exit', r)));
}

test('v3fix-Y1: ayni bilgisayarda pid yasiyorsa kilit yasi ne olursa olsun bayat sayilmaz', () => {
  const host = os.hostname();
  const live = process.ppid; // calistigi bilinen baska bir surec
  const never = () => { throw new Error('yoklama gerekmemeliydi'); };
  for (const age of [10, LOCK_STALE_MS + 1, 24 * 3600 * 1000]) {
    assert.equal(isStaleLock({ info: { pid: live, host }, age }, { probe: never }), false, `port yok, yas ${age}`);
  }
  // eski kilit + port: yalniz baglanti reddi ya da baska program bayat sayilir; gecikme/Nomos canli
  const info = { pid: live, host, port: 3961 };
  const old = LOCK_STALE_MS + 60000;
  assert.equal(isStaleLock({ info, age: old }, { probe: () => 'nomos' }), false);
  assert.equal(isStaleLock({ info, age: old }, { probe: () => 'unknown' }), false);
  assert.equal(isStaleLock({ info, age: old }, { probe: () => 'refused' }), true);
  assert.equal(isStaleLock({ info, age: old }, { probe: () => 'other' }), true);
  // taze kilitte yoklama yapilmaz
  assert.equal(isStaleLock({ info, age: 1000 }, { probe: never }), false);
  // olmus pid her yasta bayat; baska bilgisayar yalniz tazelikle
  assert.equal(isStaleLock({ info: { pid: 999999999, host }, age: 10 }), true);
  assert.equal(isStaleLock({ info: { pid: live, host: 'baska-pc' }, age: 10 }), false);
  assert.equal(isStaleLock({ info: { pid: live, host: 'baska-pc' }, age: old }), true);
});

// Gercek sunucu ayri surecte (spawnSync bu surecin dongusunu durdurur; bu surecteki sunucu yanit veremezdi)
async function serverProcess(dataDir) {
  const env = { ...process.env, NOMOS_DATA_DIR: dataDir, PORT: '0', HOST: '127.0.0.1' };
  const p = spawn(process.execPath, [ENTRY], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const port = await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`sunucu acilmadi: ${out}`)), 15000);
    p.stdout.on('data', (b) => {
      out += b;
      const m = /localhost:(\d+)/.exec(out);
      if (m) { clearTimeout(timer); resolve(Number(m[1])); }
    });
    p.once('exit', (c) => { clearTimeout(timer); reject(new Error(`sunucu cikti: ${c} ${out}`)); });
  });
  p.removeAllListeners('exit');
  return { p, port };
}

async function freePort() {
  const tmp = http.createServer();
  await new Promise((r) => tmp.listen(0, '127.0.0.1', r));
  const port = tmp.address().port;
  await new Promise((r) => tmp.close(r));
  return port;
}

test('v3fix-Y1: probeOwner gercek portlarda nomos / other / refused ayirir', async () => {
  const dataDir = tmpDir('nomos-v3fixprobe-');
  const { p, port } = await serverProcess(dataDir);
  try {
    assert.equal(probeOwner(port, '127.0.0.1'), 'nomos');
    assert.equal(probeOwner(port, '0.0.0.0'), 'nomos');
  } finally {
    await killWait(p);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  assert.equal(probeOwner(port, '127.0.0.1'), 'refused');
  const child = spawn(process.execPath, ['-e',
    "const s=require('http').createServer((q,r)=>{r.writeHead(404);r.end('x')});s.listen(0,'127.0.0.1',()=>console.log(s.address().port))"],
  { stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    const op = await new Promise((resolve) => child.stdout.once('data', (b) => resolve(Number(String(b).trim()))));
    assert.equal(probeOwner(op, '127.0.0.1'), 'other');
  } finally {
    await killWait(child);
  }
});

test('v3fix-Y1: canli pid + eski kilit: port 0 ise alinmaz; kayitli portta kimse yoksa (pid baska programda) alinir', async () => {
  const dataDir = tmpDir('nomos-v3fixlock-');
  const lockFile = path.join(dataDir, LOCK_FILE);
  const old = new Date(Date.now() - 6 * 60 * 1000);
  const ch = sleeper();
  try {
    await new Promise((r) => ch.once('spawn', r));
    fs.writeFileSync(lockFile, JSON.stringify({ pid: ch.pid, host: os.hostname(), token: 'x', port: 0 }));
    fs.utimesSync(lockFile, old, old);
    assert.throws(() => acquireDataLock(dataDir), (e) => e.code === 'NOMOS_LOCKED');
    const port = await freePort();
    fs.writeFileSync(lockFile, JSON.stringify({ pid: ch.pid, host: os.hostname(), token: 'x', port, addr: '127.0.0.1' }));
    fs.utimesSync(lockFile, old, old);
    const l = acquireDataLock(dataDir);
    assert.notEqual(JSON.parse(fs.readFileSync(lockFile, 'utf8')).token, 'x');
    l.release();
  } finally {
    await killWait(ch);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('v3fix-Y1: gercek iki surec: ilk sunucunun kilidi 6 dakika geriye alininca ikinci yine acilmaz', async () => {
  const dataDir = tmpDir('nomos-v3fixproc-');
  const env = { ...process.env, NOMOS_DATA_DIR: dataDir, PORT: '0', HOST: '127.0.0.1' };
  const { p: first } = await serverProcess(dataDir);
  try {
    const lockFile = path.join(dataDir, LOCK_FILE);
    const info = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
    assert.equal(info.pid, first.pid);
    assert.equal(info.addr, '127.0.0.1');
    assert.ok(info.port > 0);
    const old = new Date(Date.now() - 6 * 60 * 1000);
    fs.utimesSync(lockFile, old, old);
    const second = await new Promise((resolve) => {
      const p = spawn(process.execPath, [ENTRY], { env, stdio: ['ignore', 'pipe', 'pipe'] });
      let err = '';
      p.stderr.on('data', (b) => { err += b; });
      const timer = setTimeout(() => { p.kill('SIGKILL'); resolve({ code: 'timeout', err }); }, 15000);
      p.on('exit', (code) => { clearTimeout(timer); resolve({ code, err }); });
    });
    assert.equal(second.code, 1, `ikinci sunucu acilmamaliydi: ${second.err}`);
    assert.match(second.err, /Nomos zaten çalışıyor/);
    assert.equal(JSON.parse(fs.readFileSync(lockFile, 'utf8')).token, info.token, 'kilit ilk sunucuda kalmali');
  } finally {
    await killWait(first);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- M Y1 / T1: GET /api/info

test('v3fix-T1: lanUrls ve publicUrlFromEnv', () => {
  const all = lanAddresses().map((a) => `http://${a.address}:3961`);
  assert.deepEqual(lanUrls('0.0.0.0', 3961), [...new Set(all)]);
  assert.deepEqual(lanUrls('::', 3961), [...new Set(all)]);
  assert.deepEqual(lanUrls('127.0.0.1', 3961), []);
  assert.deepEqual(lanUrls('localhost', 3961), []);
  assert.deepEqual(lanUrls('10.255.255.254', 3961), lanAddresses().some((a) => a.address === '10.255.255.254') ? ['http://10.255.255.254:3961'] : []);
  assert.deepEqual(lanUrls('0.0.0.0', 0), []);
  assert.equal(publicUrlFromEnv({}), '');
  assert.equal(publicUrlFromEnv({ NOMOS_PUBLIC_URL: 'https://abc.trycloudflare.com/' }), 'https://abc.trycloudflare.com');
  assert.equal(publicUrlFromEnv({ NOMOS_PUBLIC_URL: '  http://x.example:8080  ' }), 'http://x.example:8080');
  assert.equal(publicUrlFromEnv({ NOMOS_PUBLIC_URL: 'javascript:alert(1)' }), '');
  assert.equal(publicUrlFromEnv({ NOMOS_PUBLIC_URL: 'ftp://x' }), '');
});

test('v3fix-T1: GET /api/info girissiz { name, publicUrl, lan }; publicUrl her istekte okunur', async () => {
  const saved = process.env.NOMOS_PUBLIC_URL;
  delete process.env.NOMOS_PUBLIC_URL;
  try {
    await withServer(async (api) => {
      let r = await api.http('GET', '/api/info');
      assert.equal(r.status, 200);
      assert.deepEqual(Object.keys(r.data).sort(), ['buildId', 'lan', 'name', 'publicUrl', 'sessionCount', 'setupKeyRequired'], 'komite sayisi yalniz yerel istege');
      const viaTunnel = { data: await (await fetch(`${api.base}/api/info`, { headers: { 'X-Forwarded-For': '203.0.113.7' } })).json() };
      assert.equal('sessionCount' in viaTunnel.data, false, 'tunel ya da vekil arkasindan komite sayisi gorunmez');
      assert.equal(r.data.name, 'Nomos');
      assert.equal(r.data.publicUrl, '');
      assert.deepEqual(r.data.lan, [], '127.0.0.1 sunucusu Wi-Fi adresi vermez');
      assert.equal(r.headers.get('cache-control'), 'no-store');
      process.env.NOMOS_PUBLIC_URL = 'https://ornek-tunel.trycloudflare.com';
      r = await api.http('GET', '/api/info');
      assert.equal(r.data.publicUrl, 'https://ornek-tunel.trycloudflare.com');
    });
  } finally {
    if (saved === undefined) delete process.env.NOMOS_PUBLIC_URL; else process.env.NOMOS_PUBLIC_URL = saved;
  }
});

test('v3fix-T1: 0.0.0.0 sunucusu /api/info.lan ile gercek portlu Wi-Fi adreslerini verir', async () => {
  const dataDir = tmpDir('nomos-v3fixinfo-');
  const srv = await startServer({ port: 0, host: '0.0.0.0', dataDir, quiet: true, backupIntervalMs: 0 });
  try {
    const r = await fetch(`http://127.0.0.1:${srv.port}/api/info`).then((x) => x.json());
    const want = [...new Set(lanAddresses().map((a) => `http://${a.address}:${srv.port}`))];
    assert.deepEqual(r.lan, want);
    for (const u of r.lan) assert.ok(!u.includes('localhost') && !u.includes('127.0.0.1'));
  } finally {
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- SPEC-v3 7: katman silinip icerigi tasininca

test('v3fix-7: layer:delete moveItemsTo tasinan oge ve ulkeyi yeni katmanin gorunurlugune dondurur', () => {
  const { s, admin, d, pub, hid } = opsSetup();
  const it = mk(s, admin, { layerId: pub.id, visibility: { mode: 'public' } });
  applyOp(s, admin, { kind: 'country:update', code: 'UKR', patch: { layerId: pub.id, name: 'Açık Ukrayna', visibility: { mode: 'public' } } });
  assert.ok(view(s, d).items.some((i) => i.id === it.id));
  applyOp(s, admin, { kind: 'layer:delete', id: pub.id, moveItemsTo: hid.id });
  assert.equal(itemOf(s, it.id).layerId, hid.id);
  assert.equal(itemOf(s, it.id).visibility.mode, 'inherit');
  assert.equal(s.countries.UKR.visibility.mode, 'inherit');
  assert.ok(!view(s, d).items.some((i) => i.id === it.id), 'gizli katmana tasinan oge delegeye gorunmemeli');
  assert.ok(!view(s, d).countries.UKR, 'gizli katmana tasinan ulke degisikligi delegeye gorunmemeli');
});
