// SPEC-v3 [S] testleri: bos baslangic, katmansiz ulke degisikligi, otomatik yedek (backup:list/backup:restore),
// veri klasoru kilidi, session.savedAt (yalniz Kriz Masasina).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { applyOp, newSessionData, makeProfile, sessionMeta, upgradeSession } from '../../server/ops.js';
import { createDb } from '../../server/db.js';
import {
  createBackups, backupsToKeep, backupIdOf, timeOfBackupId, BACKUP_KEEP_ALL_MS, BACKUP_MAX_AGE_MS,
} from '../../server/backup.js';
import { acquireDataLock, isStaleLock, LOCK_FILE, LOCK_STALE_MS } from '../../server/lock.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { bariyer, kosulBekle } from '../yardimcilar/bekle.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const tmpDir = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const HOUR = 3600 * 1000;

function opsSetup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'V3', admin });
  const d = makeProfile({ username: 'd', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(d);
  return { s, admin, d };
}

const view = (s, p) => filterStateFor(buildFullState(s), p);

async function withServer(fn, opts = {}) {
  const dataDir = opts.dataDir || tmpDir('nomos-v3-');
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    srv,
    dataDir,
    async http(method, url, body, token) {
      const headers = { Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, data: await res.json().catch(() => null) };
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
    for (const s of socks) s.disconnect();
    await srv.close();
    if (!opts.dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function adminAndDelegate(api) {
  const created = await api.http('POST', '/api/sessions', { name: 'Uzun Kriz', adminUsername: 'masa', adminPassword: 'gizli123' });
  assert.equal(created.status, 201);
  const A = await api.connect(created.data.token);
  await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: true });
  const dl = await api.http('POST', '/api/login', { code: created.data.code, username: 'dela', password: 'pw-dela' });
  const D = await api.connect(dl.data.token);
  return { ...created.data, A, D };
}

// ---------------------------------------------------------------- madde 2: bos baslangic

test('v3-2: yeni oturum bos acilir (katman, oge, ulke yok)', () => {
  const { s } = opsSetup();
  assert.deepEqual(s.layers, []);
  assert.deepEqual(s.items, []);
  assert.deepEqual(s.countries, {});
});

test('v3-2: katman yokken ulke degisikligi yapilabilir; katmansiz inherit yalniz Kriz Masasi', () => {
  const { s, admin, d } = opsSetup();
  const res = applyOp(s, admin, { kind: 'country:update', code: 'ukr', patch: { name: 'Gizli Sınır' } });
  assert.equal(res.data.country.layerId, '');
  assert.equal(res.data.country.visibility.mode, 'inherit');
  assert.ok(!JSON.stringify(view(s, d)).includes('Gizli Sınır'), 'katmansiz inherit delegeye gitmemeli');
  assert.ok(view(s, admin).countries.UKR);
  // Herkese yayinla: delege gorur, bos katman kimligi katman listesine girmez
  applyOp(s, admin, { kind: 'country:update', code: 'UKR', patch: { visibility: { mode: 'public' } } });
  const v = view(s, d);
  assert.equal(v.countries.UKR.name, 'Gizli Sınır');
  assert.deepEqual(v.layers, []);
});

test('v3-2: ulke katmana baglanir, layerId "" ile katmandan cikar; olmayan katman reddedilir', () => {
  const { s, admin } = opsSetup();
  const layer = applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Sınırlar', visibility: { mode: 'public' } } }).data.layer;
  applyOp(s, admin, { kind: 'country:update', code: 'RUS', patch: { layerId: layer.id } });
  assert.equal(s.countries.RUS.layerId, layer.id);
  applyOp(s, admin, { kind: 'country:update', code: 'RUS', patch: { layerId: '' } });
  assert.equal(s.countries.RUS.layerId, '');
  assert.throws(() => applyOp(s, admin, { kind: 'country:update', code: 'RUS', patch: { layerId: 'l_yokyokyok001' } }), /Katman bulunamadı/);
  assert.throws(() => applyOp(s, admin, { kind: 'country:update', code: 'RUS', patch: { layerId: 5 } }), /Katman bulunamadı/);
  assert.equal(s.countries.RUS.layerId, '');
});

test('v3-2: katmansiz ulke kriz turu, eski dosya yukleme ve tazelemede korunur', () => {
  const { s, admin } = opsSetup();
  applyOp(s, admin, { kind: 'country:update', code: 'CAN', patch: { name: 'Kanada', visibility: { mode: 'public' } } });
  const snap = applyOp(s, admin, { kind: 'snapshot:create', name: 'Tur 1' }).data.snapshot;
  applyOp(s, admin, { kind: 'country:reset', code: 'CAN' });
  assert.equal(s.countries.CAN, undefined);
  applyOp(s, admin, { kind: 'snapshot:restore', id: snap.id });
  assert.equal(s.countries.CAN.name, 'Kanada');
  assert.equal(s.countries.CAN.layerId, '');
  const copy = upgradeSession(JSON.parse(JSON.stringify(s)), () => {});
  assert.equal(copy.countries.CAN.layerId, '');
});

test('v3-1: sunucu yeni *En alani uretmez (katman ve ulke tek kutu)', () => {
  const { s, admin } = opsSetup();
  const l = applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Katman 1', nameEn: '' } }).data.layer;
  assert.equal(l.name, 'Katman 1');
  assert.equal(l.nameEn, '');
  const c = applyOp(s, admin, { kind: 'country:update', code: 'FRA', patch: { name: 'Fransa', description: 'not' } }).data.country;
  assert.equal(c.nameEn, '');
  assert.equal(c.descriptionEn, '');
  // eski istemcinin gonderdigi *En yine kabul edilir
  const c2 = applyOp(s, admin, { kind: 'country:update', code: 'FRA', patch: { nameEn: 'France' } }).data.country;
  assert.equal(c2.nameEn, 'France');
});

// ---------------------------------------------------------------- madde 5: savedAt

test('v3-5: savedAt yalniz admin meta\'sinda; filterStateFor delegeden siler', () => {
  const { s, admin, d } = opsSetup();
  s.savedAt = 1234;
  assert.equal(sessionMeta(s).savedAt, undefined);
  assert.equal(sessionMeta(s, { admin: true }).savedAt, 1234);
  assert.equal(view(s, admin).session.savedAt, 1234);
  assert.equal('savedAt' in view(s, d).session, false);
});

test('v3-5: db her yazimda savedAt koyar, dinleyiciyi cagirir; yuklemede korunur', async () => {
  const dir = tmpDir('nomos-v3db-');
  try {
    const db = createDb(dir);
    db.load();
    const calls = [];
    db.onSaved((id, at) => calls.push([id, at]));
    const { s, admin } = opsSetup();
    const t0 = Date.now();
    db.add(s);
    await db.flush();
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], s.id);
    assert.ok(s.savedAt >= t0 && s.savedAt === calls[0][1]);
    applyOp(s, admin, { kind: 'layer:create', layer: { name: 'A' } });
    db.save(s.id);
    await db.flush();
    assert.equal(calls.length, 2);
    const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'sessions', `${s.id}.json`), 'utf8'));
    assert.equal(onDisk.savedAt, s.savedAt);
    const db2 = createDb(dir);
    db2.load();
    assert.equal(db2.get(s.id).savedAt, s.savedAt);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v3-5: admin her kayitta { session: { savedAt } } yamasi alir; delege savedAt gormez', async () => {
  await withServer(async (api) => {
    const { A, D } = await adminAndDelegate(api);
    assert.ok(Number.isFinite(A.state().session.savedAt) && A.state().session.savedAt > 0);
    assert.equal('savedAt' in D.state().session, false);
    const ma = A.msgs.length;
    const md = D.msgs.length;
    await A.opOk('layer:create', { layer: { name: 'Herkese', visibility: { mode: 'public' } } });
    // Diske yazim kendi zamanlayicisiyla biter: kayit yamasini bekle, sonra delegenin o ana kadarki mesajlarini topla
    const saved = await kosulBekle(() => {
      const list = A.patches(ma).filter((p) => p.session && Number.isFinite(p.session.savedAt));
      return list.length ? list : null;
    }, { ne: 'admin kayit yamasi' });
    await bariyer(D);
    assert.ok(saved.length >= 1, 'admin kayit yamasi almadi');
    assert.equal(saved[0].rev, undefined, 'kayit yamasi rev tasimamali');
    assert.ok(!JSON.stringify(D.msgs.slice(md)).includes('savedAt'), 'delegeye savedAt sizdi');
  });
});

// ---------------------------------------------------------------- madde 5: otomatik yedek

test('v3-5: yedek kimligi zamana gider-gelir; gecersiz kimlik NaN', () => {
  const ms0 = Date.UTC(2026, 10, 2, 14, 32, 5, 7);
  assert.equal(backupIdOf(ms0), '20261102-143205-007');
  assert.equal(timeOfBackupId('20261102-143205-007'), ms0);
  for (const bad of ['../x', '20261102-143205', '20261332-143205-007', 'abc', '', null]) {
    assert.ok(Number.isNaN(timeOfBackupId(bad)), String(bad));
  }
});

test('v3-5: saklama kurali: 24 saat hepsi, 7 gune kadar saatlik en yeni, daha eskisi yok', () => {
  const now = Date.UTC(2026, 10, 9, 12, 0, 0, 0);
  const ids = [];
  // 8 gun boyunca 10 dakikada bir
  for (let ms = now - 8 * 24 * HOUR; ms <= now; ms += 10 * 60 * 1000) ids.push(backupIdOf(ms));
  const keep = backupsToKeep(ids, now);
  const times = [...keep].map(timeOfBackupId);
  const recent = times.filter((ms) => now - ms <= BACKUP_KEEP_ALL_MS);
  const older = times.filter((ms) => now - ms > BACKUP_KEEP_ALL_MS);
  assert.equal(recent.length, 24 * 6 + 1);
  assert.ok(older.every((ms) => now - ms <= BACKUP_MAX_AGE_MS));
  // eski bolumde her saatten tek yedek ve o saatin en yenisi
  const hours = new Map();
  for (const ms of older) {
    const h = Math.floor(ms / HOUR);
    assert.ok(!hours.has(h), 'ayni saatten iki yedek');
    hours.set(h, ms);
  }
  for (const [h, ms] of hours) assert.equal(ms, h * HOUR + 50 * 60 * 1000);
  assert.ok(hours.size >= 6 * 24 - 1 && hours.size <= 6 * 24 + 1, String(hours.size));
  assert.ok(keep.size <= 24 * 6 + 1 + 6 * 24 + 1);
});

test('v3-5: createBackups: degisiklik varsa yedek alir, yoksa almaz; listele, oku, buda; yeniden acilista cift yok', async () => {
  const dir = tmpDir('nomos-v3bk-');
  try {
    const { s, admin } = opsSetup();
    const sessions = [s];
    const db = { all: () => sessions.values() };
    let clock = Date.UTC(2026, 10, 2, 10, 0, 0, 0);
    const bk = createBackups({ dataDir: dir, db, intervalMs: 0, now: () => clock });
    const layer = applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Birlikler' } }).data.layer;
    applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: layer.id, title: 'A', geometry: pt() } });
    assert.equal(await bk.runOnce(), 1);
    assert.equal(await bk.runOnce(), 0, 'degisiklik yokken yedek alinmamali');
    clock += 10 * 60 * 1000;
    applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: layer.id, title: 'B', geometry: pt() } });
    assert.equal(await bk.runOnce(), 1);
    const list = await bk.list(s.id);
    assert.deepEqual(list.map((b) => b.itemCount), [2, 1]);
    assert.ok(list[0].createdAt > list[1].createdAt);
    const files = fs.readdirSync(path.join(dir, 'backups', s.id));
    assert.deepEqual(files.sort(), list.map((b) => `${b.id}.json`).sort());
    const one = await bk.read(s.id, list[1].id);
    assert.equal(one.data.items.length, 1);
    assert.equal(await bk.read(s.id, '../../x'), null);
    assert.equal(await bk.read('s_../x', list[1].id), null);
    // Yedekte giris jetonu, kriz turu icerigi ve gunluk yok (SPEC-v7 1.3: tur basliklari yedekte durur, icerik durmaz)
    const raw = fs.readFileSync(path.join(dir, 'backups', s.id, files[0]), 'utf8');
    for (const k of ['"tokens"', '"log"']) assert.ok(!raw.includes(k), k);
    assert.deepEqual(JSON.parse(raw).session.snapshots, []);
    // Yeniden acilis: ayni rev icin yeni yedek yok
    const bk2 = createBackups({ dataDir: dir, db, intervalMs: 0, now: () => clock + 1000 });
    assert.equal(await bk2.runOnce(), 0);
    // 8 gun sonra yeni yedek: en yeni 10 yedek yasina bakilmadan kalir (v49 T-9; eskiden bu ikisi silinirdi)
    clock += 8 * 24 * HOUR;
    applyOp(s, admin, { kind: 'session:update', patch: { name: 'Yeni ad' } });
    assert.equal(await bk2.runOnce(), 1);
    assert.equal((await bk2.list(s.id)).length, 3);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v3-5: backup:list ve backup:restore (socket): geri yukleme oncesi kriz turu, delege kapali, gecersiz kimlik', async () => {
  await withServer(async (api) => {
    const { A, D, sessionId } = await adminAndDelegate(api);
    const layer = (await A.opOk('layer:create', { layer: { name: 'Birlikler', visibility: { mode: 'public' } } })).layer;
    const it = (await A.opOk('item:create', { item: { type: 'marker', layerId: layer.id, title: 'YEDEKTEKI', geometry: pt() } })).item;
    await A.opOk('country:update', { code: 'UKR', patch: { name: 'Katmansız', visibility: { mode: 'public' } } });
    assert.equal(await api.srv.backups.runOnce(), 1);
    await A.opOk('item:delete', { id: it.id });
    await A.opOk('country:reset', { code: 'UKR' });

    const listed = (await A.opOk('backup:list')).backups;
    assert.equal(listed.length, 1);
    assert.deepEqual(Object.keys(listed[0]).sort(), ['createdAt', 'id', 'itemCount']);
    assert.equal(listed[0].itemCount, 1);

    const dl = await D.op('backup:list');
    assert.equal(dl.ok, false);
    assert.match(dl.error, /yalnız Kriz Masası/);
    assert.ok(dl.errorEn);
    const dr = await D.op('backup:restore', { id: listed[0].id });
    assert.equal(dr.ok, false);

    for (const bad of ['../../sessions/x', '20991231-235959-999', '', 5]) {
      const r = await A.op('backup:restore', { id: bad });
      assert.equal(r.ok, false, String(bad));
      assert.equal(r.error, 'Otomatik yedek bulunamadı');
      assert.equal(r.errorEn, 'Automatic backup not found');
    }

    const md = D.msgs.length;
    await A.opOk('backup:restore', { id: listed[0].id });
    await bariyer(D);
    const s = api.srv.db.get(sessionId);
    assert.ok(s.items.some((x) => x.id === it.id && x.title === 'YEDEKTEKI'));
    assert.equal(s.countries.UKR.layerId, '');
    const snaps = (await A.opOk('snapshot:list')).snapshots;
    assert.ok(snaps.some((n) => n.name.startsWith('Geri yükleme öncesi')), 'otomatik kriz turu yok');
    assert.equal(s.log[s.log.length - 1].action, 'backup:restore');
    // Delege yeni tam durumu alir (geri gelen acik oge ve ulke dahil)
    const st = D.msgs.slice(md).filter((m) => m.event === 'state').map((m) => m.data).pop();
    assert.ok(st && st.items.some((x) => x.id === it.id));
    assert.equal(st.countries.UKR.name, 'Katmansız');
  });
});

test('v3-5: kapanista degisen oturumun yedegi alinir', async () => {
  const dataDir = tmpDir('nomos-v3close-');
  try {
    let sid;
    await withServer(async (api) => {
      const created = await api.http('POST', '/api/sessions', { name: 'Kapanış', adminUsername: 'masa', adminPassword: 'gizli123' });
      sid = created.data.sessionId;
      const A = await api.connect(created.data.token);
      await A.opOk('layer:create', { layer: { name: 'Bir' } });
    }, { dataDir });
    const files = fs.readdirSync(path.join(dataDir, 'backups', sid)).filter((f) => f.endsWith('.json'));
    assert.equal(files.length, 1);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- madde 5: veri klasoru kilidi

test('v3-5: ayni veri klasorunu ikinci sunucu acamaz; kapaninca kilit kalkar', async () => {
  const dataDir = tmpDir('nomos-v3lock-');
  try {
    const a = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
    const lockFile = path.join(dataDir, LOCK_FILE);
    const info = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
    assert.equal(info.pid, process.pid);
    assert.equal(info.port, a.port);
    await assert.rejects(
      startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 }),
      (e) => e.code === 'NOMOS_LOCKED' && /zaten çalışıyor/.test(e.message) && /already running/.test(e.messageEn)
        && e.message.includes(`localhost:${a.port}`),
    );
    await a.close();
    assert.equal(fs.existsSync(lockFile), false);
    const b = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
    await b.close();
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('v3-5: bayat kilit alinir (olmus pid, eski baska bilgisayar kilidi, bozuk dosya); taze baska bilgisayar kilidi alinmaz', () => {
  const dataDir = tmpDir('nomos-v3stale-');
  const lockFile = path.join(dataDir, LOCK_FILE);
  const old = new Date(Date.now() - LOCK_STALE_MS - 60000);
  try {
    // calismayan bir surecin pid'i
    const dead = spawnSync(process.execPath, ['-e', '0']).pid;
    fs.writeFileSync(lockFile, JSON.stringify({ pid: dead, host: os.hostname(), token: 'x' }));
    let l = acquireDataLock(dataDir);
    l.release();
    // baska bilgisayar, uzun suredir tazelenmemis
    fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, host: 'baska-pc', token: 'x' }));
    fs.utimesSync(lockFile, old, old);
    l = acquireDataLock(dataDir);
    l.release();
    // bozuk dosya (eski)
    fs.writeFileSync(lockFile, '{yarim');
    fs.utimesSync(lockFile, old, old);
    l = acquireDataLock(dataDir);
    l.release();
    // baska bilgisayar, taze: calisiyor say
    fs.writeFileSync(lockFile, JSON.stringify({ pid: 1, host: 'baska-pc', token: 'x', port: 3000 }));
    assert.throws(() => acquireDataLock(dataDir), (e) => e.code === 'NOMOS_LOCKED' && e.message.includes('localhost:3000'));
    // Bu surecin pid'i: kilit bu surecte tutuluyorsa canli, tutulmuyorsa onceki yasamdan kalmis (gece O-3)
    fs.unlinkSync(lockFile);
    l = acquireDataLock(dataDir);
    assert.equal(isStaleLock({ info: { pid: process.pid, host: os.hostname() }, age: 10 }, { file: lockFile }), false);
    l.release();
    assert.equal(isStaleLock({ info: { pid: process.pid, host: os.hostname() }, age: 10 }, { file: lockFile }), true);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('v3-5: gercek iki surec: ikinci "zaten calisiyor" der ve cikar; ilk surec oldurulunce kilit bayat sayilir', async () => {
  const dataDir = tmpDir('nomos-v3proc-');
  const env = { ...process.env, NOMOS_DATA_DIR: dataDir, PORT: '0', HOST: '127.0.0.1' };
  const first = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((resolve, reject) => {
      let out = '';
      const timer = setTimeout(() => reject(new Error(`ilk sunucu acilmadi: ${out}`)), 15000);
      first.stdout.on('data', (b) => {
        out += b;
        if (out.includes('localhost:')) { clearTimeout(timer); resolve(); }
      });
      first.on('exit', (c) => { clearTimeout(timer); reject(new Error(`ilk sunucu cikti: ${c} ${out}`)); });
    });
    const second = spawnSync(process.execPath, [path.join(ROOT, 'server', 'index.js')], { env, encoding: 'utf8', timeout: 15000 });
    assert.equal(second.status, 1);
    assert.match(second.stderr, /Nomos zaten çalışıyor/);
    assert.match(second.stderr, /already running/);
  } finally {
    first.removeAllListeners('exit');
    first.kill('SIGKILL');
    await new Promise((r) => (first.exitCode !== null || first.signalCode ? r() : first.once('exit', r)));
  }
  try {
    // Kill sonrasi kilit dosyasi kalir ama sahibi yok: yeni sunucu acilir
    const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
    await srv.close();
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
