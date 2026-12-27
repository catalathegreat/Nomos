// v19 okundu kolu: bulten okundu bilgisi (22 Kasim 2026 karari "okundu bilgisi ekle"). Kurgusal Model BM kriz
// haritasi; zararsiz egitim yazilimi. Bir taraf profili bulteni ekraninda gorunce sunucu o bulten icin profilin okuma
// zamanini kaydeder; Kriz Masasi kim okudu / kim okumadi bilgisini canli gorur; delegeler baskalarinin okumasini gormez.
// Sunucu testleri os.tmpdir() altinda gecici veri klasoruyle 127.0.0.1 port 0'da acilir. Istemci testleri sonda.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';
import { SOCKET_TOKEN_PARAM, buildFullState } from '../../server/realtime.js';
import { createBulletinReads } from '../../server/bulletin-reads.js';
import { filterStateFor, viewOfBulletin } from '../../shared/visibility.js';
import {
  normalizeBulletinReads, settleBulletinReads, dropBulletinReads, recordReads, readSummary, mergeBulletinReads,
  countsAsReader, READS_BATCH_MAX,
} from '../../shared/bulletin-reads.js';
import { bariyer, kosulBekle } from '../yardimcilar/bekle.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const tmp = (p = 'nomos-v19-okundu-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ADMIN_PW = 'gizli-sifre-19';

function pureSession() {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Okundu', admin });
  const d1 = makeProfile({ username: 'dela', role: 'delegate', passHash: FAKE_HASH, index: 1 });
  const d2 = makeProfile({ username: 'delb', role: 'delegate', passHash: FAKE_HASH, index: 2 });
  const obs = makeProfile({ username: 'izle', role: 'observer', passHash: FAKE_HASH, index: 3 });
  s.profiles.push(d1, d2, obs);
  return { s, admin, d1, d2, obs };
}
const add = (s, admin, text, visibility = { mode: 'public' }) => applyOp(s, admin, { kind: 'bulletin:add', text, visibility }).data.bulletin;
const byId = (s, id) => s.bulletins.find((b) => b.id === id);

// ================================================================ saf kurallar (shared/bulletin-reads.js)

test('recordReads: delege gordugu bultende zaman yazar; ayni surum ikinci kez yazilmaz; rev ve gunluk oynamaz', () => {
  const { s, admin, d1 } = pureSession();
  const b = add(s, admin, 'Genel kurul 14.00');
  const rev = s.rev;
  const logLen = s.log.length;
  const before = JSON.stringify(byId(s, b.id));
  const delta = recordReads(s, d1, [b.id], b.updatedAt + 5);
  assert.deepEqual(delta, { [b.id]: { [d1.id]: b.updatedAt + 5 } });
  assert.deepEqual(s.bulletinReads, { [b.id]: { [d1.id]: b.updatedAt + 5 } });
  assert.equal(recordReads(s, d1, [b.id], b.updatedAt + 99), null, 'ayni surum: yazilmaz');
  assert.equal(s.bulletinReads[b.id][d1.id], b.updatedAt + 5);
  assert.equal(s.rev, rev);
  assert.equal(s.log.length, logLen);
  assert.equal(JSON.stringify(byId(s, b.id)), before, 'bulten nesnesi degismez');
});

test('recordReads: Kriz Masasi, gozlemci, gizli bulten, bilinmeyen ve bicimsiz kimlik hicbir sey yazmaz', () => {
  const { s, admin, d1, d2, obs } = pureSession();
  const pub = add(s, admin, 'Herkese');
  const staffOnly = add(s, admin, 'Yalniz masa', { mode: 'admin' });
  const onlyB = add(s, admin, 'Yalniz B', { mode: 'custom', allowedProfiles: [d2.id], allowedGroups: [] });
  assert.equal(recordReads(s, admin, [pub.id]), null);
  assert.equal(recordReads(s, obs, [pub.id]), null);
  assert.equal(recordReads(s, d1, [staffOnly.id, onlyB.id, 'bn_yokyokyok', 7, null, { id: pub.id }]), null);
  assert.equal(Object.prototype.hasOwnProperty.call(s, 'bulletinReads'), false, 'alan dogmaz');
  assert.equal(recordReads(s, d1, 'bn_x'), null);
  assert.deepEqual(Object.keys(recordReads(s, d2, [onlyB.id]) || {}), [onlyB.id], 'gorebilen taraf yazar');
  assert.equal(countsAsReader(admin), false);
  assert.equal(countsAsReader(obs), false);
  assert.equal(countsAsReader(d1), true);
});

test('recordReads: grup uzerinden gorunen bulten sayilir; tek olayda en cok READS_BATCH_MAX kimlik', () => {
  const { s, admin, d1 } = pureSession();
  const g = applyOp(s, admin, { kind: 'group:create', group: { name: 'Blok' } }).data.group;
  applyOp(s, admin, { kind: 'profile:update', id: d1.id, patch: { groupIds: [g.id] } });
  const me = s.profiles.find((p) => p.id === d1.id);
  const b = add(s, admin, 'Blok bulteni', { mode: 'custom', allowedProfiles: [], allowedGroups: [g.id] });
  assert.ok(recordReads(s, me, [b.id]));
  const ids = [];
  for (let i = 0; i < READS_BATCH_MAX + 5; i++) ids.push(add(s, admin, `b${i}`).id);
  const delta = recordReads(s, me, ids);
  assert.equal(Object.keys(delta).length, READS_BATCH_MAX);
});

test('surum: metin degisince okuma eskir ("onceki surum"), yeniden gorunce tazelenir; gorunurluk ve sabitleme eskitmez', async () => {
  const { s, admin, d1, d2 } = pureSession();
  const b = add(s, admin, 'Ilk metin');
  recordReads(s, d1, [b.id], b.updatedAt + 1);
  recordReads(s, d2, [b.id], b.updatedAt + 1);
  applyOp(s, admin, { kind: 'bulletin:pin', id: b.id });
  applyOp(s, admin, { kind: 'bulletin:update', id: b.id, visibility: { mode: 'public' } });
  let sum = readSummary(byId(s, b.id), s.profiles, s.bulletinReads);
  assert.deepEqual([sum.total, sum.read, sum.stale], [2, 2, 0], 'sabitleme ve gorunurluk okumayi eskitmez');
  await new Promise((r) => setTimeout(r, 3));
  applyOp(s, admin, { kind: 'bulletin:update', id: b.id, text: 'Duzeltilmis metin' });
  const nb = byId(s, b.id);
  assert.ok(nb.updatedAt > b.updatedAt);
  sum = readSummary(nb, s.profiles, s.bulletinReads);
  assert.deepEqual([sum.total, sum.read, sum.stale], [2, 0, 2]);
  assert.deepEqual(sum.rows.map((r) => r.state), ['stale', 'stale']);
  const delta = recordReads(s, d1, [b.id], nb.updatedAt + 10);
  assert.deepEqual(delta, { [b.id]: { [d1.id]: nb.updatedAt + 10 } });
  sum = readSummary(nb, s.profiles, s.bulletinReads);
  assert.deepEqual([sum.read, sum.stale], [1, 1]);
  // saat geri kaymissa en az updatedAt yazilir: okuma yeni surumden eski gorunmez
  recordReads(s, d2, [b.id], nb.updatedAt - 1000);
  assert.equal(s.bulletinReads[b.id][d2.id], nb.updatedAt);
  assert.equal(readSummary(nb, s.profiles, s.bulletinReads).read, 2);
});

test('readSummary: payda yalniz bulteni bugun goren delegeler; Kriz Masasi ve gozlemci sayilmaz; profil sirasi korunur', () => {
  const { s, admin, d1, d2 } = pureSession();
  const pub = add(s, admin, 'Herkese');
  const onlyA = add(s, admin, 'A', { mode: 'custom', allowedProfiles: [d1.id], allowedGroups: [] });
  const staffOnly = add(s, admin, 'Masa', { mode: 'admin' });
  recordReads(s, d2, [pub.id], pub.updatedAt + 3);
  let sum = readSummary(byId(s, pub.id), s.profiles, s.bulletinReads);
  assert.equal(sum.total, 2);
  assert.equal(sum.read, 1);
  assert.deepEqual(sum.rows.map((r) => [r.id, r.state]), [[d1.id, 'unread'], [d2.id, 'read']]);
  assert.equal(sum.rows[1].at, pub.updatedAt + 3);
  assert.equal(readSummary(byId(s, onlyA.id), s.profiles, s.bulletinReads).total, 1);
  assert.equal(readSummary(byId(s, staffOnly.id), s.profiles, s.bulletinReads).total, 0);
  // gorunurluk daralinca okuma silinmez, yalniz sayilmaz; geri genisleyince yine gorunur
  applyOp(s, admin, { kind: 'bulletin:update', id: pub.id, visibility: { mode: 'custom', allowedProfiles: [d1.id], allowedGroups: [] } });
  sum = readSummary(byId(s, pub.id), s.profiles, s.bulletinReads);
  assert.deepEqual([sum.total, sum.read], [1, 0]);
  assert.equal(s.bulletinReads[pub.id][d2.id], pub.updatedAt + 3);
  applyOp(s, admin, { kind: 'bulletin:update', id: pub.id, visibility: { mode: 'public' } });
  assert.equal(readSummary(byId(s, pub.id), s.profiles, s.bulletinReads).read, 1);
  assert.equal(readSummary(null, s.profiles, s.bulletinReads).total, 0);
});

test('normalize/settle: bicimsiz satir, olmayan bulten ve profil atilir; bos alan silinir; alani olmayan oturuma eklenmez', () => {
  const { s, admin, d1 } = pureSession();
  const b = add(s, admin, 'Kalan');
  const raw = {
    [b.id]: { [d1.id]: 1700000000000.4, pr_yokyokyok: 5, x: 'dun', y: -3, z: Infinity },
    bn_silinmis1: { [d1.id]: 5 },
    'BOZUK KIMLIK': { [d1.id]: 5 },
    bn_dizi12345: [1, 2],
  };
  const out = normalizeBulletinReads(raw, { bulletinIds: new Set([b.id]), profileIds: new Set(s.profiles.map((p) => p.id)) });
  assert.deepEqual(out, { [b.id]: { [d1.id]: 1700000000000 } });
  assert.deepEqual(normalizeBulletinReads('cop'), {});
  assert.deepEqual(normalizeBulletinReads([1]), {});
  s.bulletinReads = raw;
  assert.equal(settleBulletinReads(s), 1);
  assert.deepEqual(s.bulletinReads, out);
  s.bulletinReads = { bn_silinmis1: { [d1.id]: 5 } };
  assert.equal(settleBulletinReads(s), 0);
  assert.equal(Object.prototype.hasOwnProperty.call(s, 'bulletinReads'), false);
  const { s: old } = pureSession();
  settleBulletinReads(old);
  assert.equal(Object.prototype.hasOwnProperty.call(old, 'bulletinReads'), false);
  assert.deepEqual(mergeBulletinReads({ a: { p: 1 } }, { a: { q: 2 }, b: { p: 3 }, c: 'x' }), { a: { p: 1, q: 2 }, b: { p: 3 } });
});

test('upgradeSession: diskten gelen okumalar korunur ve temizlenir (yeniden baslatmada kaybolmaz); eski kayit ayni kalir', () => {
  const { s, admin, d1 } = pureSession();
  const b = add(s, admin, 'Kalici');
  recordReads(s, d1, [b.id], b.updatedAt + 2);
  const disk = JSON.parse(JSON.stringify(s));
  disk.bulletinReads.bn_silinmis1 = { [d1.id]: 9 };
  disk.bulletinReads[b.id].pr_silinmis12 = 9;
  upgradeSession(disk, () => {});
  assert.deepEqual(disk.bulletinReads, { [b.id]: { [d1.id]: b.updatedAt + 2 } });
  const { s: plain } = pureSession();
  const copy = JSON.parse(JSON.stringify(plain));
  upgradeSession(copy, () => {});
  assert.equal(Object.prototype.hasOwnProperty.call(copy, 'bulletinReads'), false, 'eski oturuma alan eklenmez');
});

test('bulletin:delete bultenin okumalarini siler; son kayit gidince alan kalkar', () => {
  const { s, admin, d1 } = pureSession();
  const a = add(s, admin, 'A');
  const b = add(s, admin, 'B');
  recordReads(s, d1, [a.id, b.id]);
  applyOp(s, admin, { kind: 'bulletin:delete', id: a.id });
  assert.deepEqual(Object.keys(s.bulletinReads), [b.id]);
  applyOp(s, admin, { kind: 'bulletin:delete', id: b.id });
  assert.equal(Object.prototype.hasOwnProperty.call(s, 'bulletinReads'), false);
  assert.equal(dropBulletinReads(s, b.id), false);
});

test('profile:delete silinen profilin okumalarini hemen atar (bellek, dosya ve yedek tasimaz); son kayit gidince alan kalkar', () => {
  // 1. gecis G-2: eskiden yalniz bir sonraki yuklemede (upgradeSession) temizleniyordu
  const { s, admin, d1, d2 } = pureSession();
  const a = add(s, admin, 'A');
  recordReads(s, d1, [a.id]);
  recordReads(s, d2, [a.id]);
  applyOp(s, admin, { kind: 'profile:delete', id: d1.id });
  assert.deepEqual(Object.keys(s.bulletinReads[a.id]), [d2.id]);
  applyOp(s, admin, { kind: 'profile:delete', id: d2.id });
  assert.equal(Object.prototype.hasOwnProperty.call(s, 'bulletinReads'), false);
});

test('gizlilik: delegenin tam durumu ve bulten kopyasi okuma bilgisi tasimaz', () => {
  const { s, admin, d1, d2 } = pureSession();
  const b = add(s, admin, 'Gizli okumalar');
  recordReads(s, d1, [b.id]);
  recordReads(s, d2, [b.id]);
  const full = buildFullState(s);
  for (const p of [d1, d2, s.profiles.find((x) => x.role === 'observer')]) {
    const st = filterStateFor(full, p);
    const text = JSON.stringify(st);
    assert.equal(text.includes('bulletinReads'), false, p.username);
    assert.equal(text.includes(d2.id) && p.id !== d2.id, false, 'baska tarafin kimligi yok');
    assert.equal(Object.prototype.hasOwnProperty.call(st.session, 'bulletinReads'), false);
  }
  assert.deepEqual(Object.keys(viewOfBulletin(d1, byId(s, b.id))).sort(), ['createdAt', 'id', 'text', 'updatedAt']);
});

// ================================================================ canli sunucu

async function withServer(opts, fn) {
  const dataDir = opts.dataDir || tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base,
    srv,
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
        c.seen = (ids) => c.emitAck('bulletin:seen', { ids });
        c.emitAck = (ev, payload) => new Promise((r, j) => {
          const timer = setTimeout(() => j(new Error(`${ev}: yanit gelmedi`)), 3000);
          sock.emit(ev, payload, (res) => { clearTimeout(timer); r(res); });
        });
        c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
        c.since = (from) => c.msgs.slice(from);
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

async function setup(api) {
  const created = (await api.http('POST', '/api/sessions', { name: 'Okundu', adminUsername: 'masa', adminPassword: ADMIN_PW })).data;
  const A = await api.connect(created.token);
  const pa = (await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate' })).profile;
  const pb = (await A.opOk('profile:create', { username: 'delb', password: 'pw-delb', role: 'delegate' })).profile;
  await A.opOk('profile:create', { username: 'izle', password: 'pw-izle', role: 'observer' });
  const login = async (u) => (await api.http('POST', '/api/login', { code: created.code, username: u, password: `pw-${u}` })).data.token;
  const D = await api.connect(await login('dela'));
  const E = await api.connect(await login('delb'));
  const O = await api.connect(await login('izle'));
  return { created, A, D, E, O, pa, pb, login };
}

const readPatches = (c, from) => c.since(from).filter((m) => m.event === 'patch' && m.data && m.data.bulletinReads);

test('canli: delege gorunce Kriz Masasina rev siz okundu yamasi gider; delege, oteki delege ve gozlemci hicbir ileti almaz', async () => {
  await withServer({}, async (api) => {
    const { created, A, D, E, O, pa } = await setup(api);
    const b = (await A.opOk('bulletin:add', { text: 'Oturum 15.00', visibility: { mode: 'public' } })).bulletin;
    for (const c of [A, D, E, O]) await bariyer(c);
    const from = [A, D, E, O].map((c) => c.msgs.length);
    const rev = api.srv.db.get(created.sessionId).rev;
    assert.deepEqual(await D.seen([b.id]), { ok: true });
    for (const c of [A, D, E, O]) await bariyer(c);
    const got = readPatches(A, from[0]);
    assert.equal(got.length, 1);
    assert.deepEqual(Object.keys(got[0].data), ['bulletinReads'], 'yalniz okundu farki, rev yok');
    assert.deepEqual(Object.keys(got[0].data.bulletinReads), [b.id]);
    assert.deepEqual(Object.keys(got[0].data.bulletinReads[b.id]), [pa.id]);
    assert.ok(Number.isFinite(got[0].data.bulletinReads[b.id][pa.id]));
    assert.deepEqual(D.since(from[1]).map((m) => m.event), [], 'okuyan delegeye ileti yok');
    assert.deepEqual(E.since(from[2]).map((m) => m.event), [], 'oteki delegeye ileti yok');
    assert.deepEqual(O.since(from[3]).map((m) => m.event), [], 'gozlemciye ileti yok');
    assert.equal(api.srv.db.get(created.sessionId).rev, rev, 'rev artmaz');
    assert.equal(api.srv.db.get(created.sessionId).log.some((e) => e.action === 'bulletin:seen'), false, 'gunluge girmez');
    // ayni surum ikinci kez: yama yok
    const again = A.msgs.length;
    assert.deepEqual(await D.seen([b.id]), { ok: true });
    await bariyer(D); await bariyer(A);
    assert.equal(readPatches(A, again).length, 0);
  });
});

test('canli: gizli bulten, gozlemci ve Kriz Masasi okundu yazamaz; ack ayni ({ ok: true }), bicimsiz olay { ok: false }', async () => {
  await withServer({}, async (api) => {
    const { created, A, D, O } = await setup(api);
    const hidden = (await A.opOk('bulletin:add', { text: 'Yalniz masa', visibility: { mode: 'admin' } })).bulletin;
    const pub = (await A.opOk('bulletin:add', { text: 'Acik', visibility: { mode: 'public' } })).bulletin;
    await bariyer(A);
    const from = A.msgs.length;
    assert.deepEqual(await D.seen([hidden.id]), { ok: true }, 'gizli bulten: ayni yanit');
    assert.deepEqual(await D.seen(['bn_yokyokyok']), { ok: true }, 'olmayan bulten: ayni yanit');
    assert.deepEqual(await O.seen([pub.id]), { ok: true });
    assert.deepEqual(await A.seen([pub.id]), { ok: true });
    assert.deepEqual(await D.emitAck('bulletin:seen', 'cop'), { ok: false });
    assert.deepEqual(await D.emitAck('bulletin:seen', { ids: 'bn_x' }), { ok: false });
    await bariyer(A);
    assert.equal(readPatches(A, from).length, 0);
    assert.equal(Object.prototype.hasOwnProperty.call(api.srv.db.get(created.sessionId), 'bulletinReads'), false);
  });
});

test('canli: Kriz Masasinin tam durumu okumalari tasir (yeniden baglaninca guncel), delegeninki tasimaz; duzenlenince tazelenir', async () => {
  await withServer({}, async (api) => {
    const { created, A, D, E, pa, pb } = await setup(api);
    const b = (await A.opOk('bulletin:add', { text: 'Ilk', visibility: { mode: 'public' } })).bulletin;
    await bariyer(D);
    await D.seen([b.id]);
    await E.seen([b.id]);
    const A2 = await api.connect(created.token);
    const st = A2.state();
    assert.deepEqual(Object.keys(st.bulletinReads[b.id]).sort(), [pa.id, pb.id].sort());
    assert.equal(Object.prototype.hasOwnProperty.call(st.session, 'bulletinReads'), false);
    const D2 = await api.connect(await (async () => (await api.http('POST', '/api/login', { code: created.code, username: 'dela', password: 'pw-dela' })).data.token)());
    assert.equal(JSON.stringify(D2.state()).includes('bulletinReads'), false);
    const first = st.bulletinReads[b.id][pa.id];
    await new Promise((r) => setTimeout(r, 5));
    await A.opOk('bulletin:update', { id: b.id, text: 'Duzeltildi' });
    await bariyer(D);
    const from = A.msgs.length;
    await D.seen([b.id]);
    await bariyer(A);
    const got = readPatches(A, from);
    assert.equal(got.length, 1, 'yeni surum yeniden yazilir');
    assert.ok(got[0].data.bulletinReads[b.id][pa.id] > first);
  });
});

test('canli: okumalar diske yazilir ve sunucu yeniden acilinca geri gelir; proje dosyasina girmez', async () => {
  const dataDir = tmp();
  let created;
  let bid;
  let pa;
  try {
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const r = await setup(api);
      created = r.created;
      pa = r.pa;
      bid = (await r.A.opOk('bulletin:add', { text: 'Kalici', visibility: { mode: 'public' } })).bulletin.id;
      // once bultenin kendi kaydi diske insin: okundu yazimi ona yaslanmasin
      const sessFile = path.join(dataDir, 'sessions', `${created.sessionId}.json`);
      await kosulBekle(() => { try { return fs.readFileSync(sessFile, 'utf8').includes(bid); } catch { return false; } }, { ms: 5000, ne: 'bulten diskte' });
      await new Promise((res) => setTimeout(res, 400));
      await r.D.seen([bid]);
      // kapanis beklenmeden diske yazilir (kayit isaretlenir; sunucu cokse de son okumalar dosyada)
      const file = path.join(dataDir, 'sessions', `${created.sessionId}.json`);
      await kosulBekle(() => {
        try { const d = JSON.parse(fs.readFileSync(file, 'utf8')); return d.bulletinReads && d.bulletinReads[bid] && d.bulletinReads[bid][pa.id]; } catch { return false; }
      }, { ms: 5000, ne: 'okundu kaydi diskte' });
      const exp = await api.http('GET', `/api/sessions/${created.sessionId}/export`, undefined, { token: created.token });
      assert.equal(exp.status, 200);
      assert.equal(Object.prototype.hasOwnProperty.call(exp.data, 'bulletinReads'), false, 'proje dosyasinda yok');
      assert.ok(Array.isArray(exp.data.bulletins) && exp.data.bulletins.length === 1);
    });
    await withServer({ dataDir }, async (api) => {
      const s = api.srv.db.get(created.sessionId) || await kosulBekle(() => api.srv.db.get(created.sessionId), { ne: 'oturum' });
      assert.ok(s.bulletinReads && s.bulletinReads[bid] && Number.isFinite(s.bulletinReads[bid][pa.id]));
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('canli: bozuk oturum dosyasi yedekten kurulunca okumalar da gelir', async () => {
  const dataDir = tmp();
  let created;
  let bid;
  let pa;
  try {
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const r = await setup(api);
      created = r.created;
      pa = r.pa;
      bid = (await r.A.opOk('bulletin:add', { text: 'Yedekli', visibility: { mode: 'public' } })).bulletin.id;
      await r.D.seen([bid]);
    }); // kapanista kayit + yedek
    const file = path.join(dataDir, 'sessions', `${created.sessionId}.json`);
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, text.slice(0, Math.floor(text.length / 2)));
    try { fs.rmSync(`${file}.bak`, { force: true }); } catch { /* yok */ }
    await withServer({ dataDir }, async (api) => {
      const s = api.srv.db.get(created.sessionId);
      assert.ok(s, 'oturum yedekten kurulmali');
      assert.ok(s.bulletinReads && Number.isFinite(s.bulletinReads[bid][pa.id]));
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('olay isleyicisi: atilmis soket, kapanan komite ve silinmis profil yazamaz; ack bulten hakkinda bilgi vermez', () => {
  const { s, admin, d1 } = pureSession();
  const b = add(s, admin, 'Atilma denemesi');
  const saved = [];
  const sent = [];
  const db = { get: (id) => (id === s.id ? s : null), save: (id) => saved.push(id) };
  const closing = new Set();
  const reads = createBulletinReads({ db, adminSockets: () => [{ emit: (ev, data) => sent.push([ev, data]) }], closing });
  const fakeSocket = (data) => {
    const handlers = {};
    return { data, on: (ev, fn) => { handlers[ev] = fn; }, fire: (payload) => { let res; handlers['bulletin:seen'](payload, (x) => { res = x; }); return res; } };
  };
  const kicked = fakeSocket({ sessionId: s.id, profileId: d1.id, kicked: true });
  reads.connection(kicked);
  assert.deepEqual(kicked.fire({ ids: [b.id] }), { ok: false });
  const sock = fakeSocket({ sessionId: s.id, profileId: d1.id });
  reads.connection(sock);
  closing.add(s.id);
  assert.deepEqual(sock.fire({ ids: [b.id] }), { ok: true }, 'kapanan komite: ack ayni');
  closing.delete(s.id);
  const ghost = fakeSocket({ sessionId: s.id, profileId: 'p_yokyokyok' });
  reads.connection(ghost);
  assert.deepEqual(ghost.fire({ ids: [b.id] }), { ok: true }, 'olmayan profil: ack ayni');
  assert.equal(s.bulletinReads, undefined, 'hicbiri yazmadi');
  assert.deepEqual(saved, []);
  assert.deepEqual(sent, []);
  assert.deepEqual(sock.fire({ ids: [b.id] }), { ok: true });
  assert.ok(Number.isFinite(s.bulletinReads[b.id][d1.id]));
  assert.deepEqual(saved, [s.id]);
  assert.deepEqual(sent.map(([ev, data]) => [ev, Object.keys(data)]), [['patch', ['bulletinReads']]]);
});

// ================================================================ istemci (saf)

test('istemci izleyici: kart sure dolunca bir kez gonderilir; arka sekmede sayilmaz; cevrimdisi siraya doner; yeni surum yeniden', async () => {
  const { createReadTracker, entryCountsVisible, READ_TIMING } = await import('../../public/js/bulletin-reads.js');
  let clock = 1000;
  const sent = [];
  let fail = false;
  const tr = createReadTracker({ now: () => clock, dwellMs: 1500, send: async (ids) => { if (fail) throw new Error('offline'); sent.push(ids); } });
  assert.equal(READ_TIMING.dwellMs, 1500);
  tr.show('bn_aaaaaa1', 10);
  clock += 1000;
  await tr.tick();
  assert.deepEqual(sent, [], 'sure dolmadan gitmez');
  tr.show('bn_aaaaaa1', 10); // yeniden cizim: sure sifirlanmaz
  clock += 600;
  await tr.tick();
  assert.deepEqual(sent, [['bn_aaaaaa1']]);
  clock += 5000;
  await tr.tick();
  assert.equal(sent.length, 1, 'ayni surum bir kez');
  // hizla gecilen kart sayilmaz
  tr.show('bn_bbbbbb2', 5);
  clock += 400;
  tr.hide('bn_bbbbbb2');
  clock += 5000;
  await tr.tick();
  assert.equal(sent.length, 1);
  // arka sekme: sure durur, one gelince bastan sayar
  tr.show('bn_cccccc3', 1);
  tr.setActive(false);
  clock += 10000;
  await tr.tick();
  assert.equal(sent.length, 1);
  tr.setActive(true);
  clock += 1499;
  await tr.tick();
  assert.equal(sent.length, 1);
  clock += 1;
  // cevrimdisi: siraya doner, baglaninca gider
  fail = true;
  await tr.tick();
  assert.deepEqual(tr.queued(), ['bn_cccccc3']);
  fail = false;
  await tr.flush();
  assert.deepEqual(sent.at(-1), ['bn_cccccc3']);
  // duzenlenen bulten (yeni surum) yeniden gider; akistan cikan kart unutulur
  tr.show('bn_aaaaaa1', 20);
  tr.show('bn_dddddd4', 1);
  tr.retain(['bn_aaaaaa1']);
  clock += 2000;
  await tr.tick();
  assert.deepEqual(sent.at(-1), ['bn_aaaaaa1']);
  // gorunurluk olcutu
  assert.equal(entryCountsVisible({ isIntersecting: true, intersectionRatio: 0.6 }), true);
  assert.equal(entryCountsVisible({ isIntersecting: true, intersectionRatio: 0.2, rootBounds: { height: 800 }, intersectionRect: { height: 120 } }), false);
  assert.equal(entryCountsVisible({ isIntersecting: true, intersectionRatio: 0.2, rootBounds: { height: 800 }, intersectionRect: { height: 400 } }), true, 'uzun kart');
  assert.equal(entryCountsVisible({ isIntersecting: false, intersectionRatio: 1 }), false);
  assert.equal(entryCountsVisible(null), false);
});

test('istemci metinleri: ozet, satir durumu ve "Ben kimim" satiri iki dilli; gozlemciye satir yok', async () => {
  globalThis.localStorage = { getItem: (k) => (k === 'nomos.lang' ? 'tr' : null), setItem() {}, removeItem() {} };
  const m = await import('../../public/js/bulletin-reads.js');
  const { setLang } = await import('../../shared/i18n.js');
  const fmt = (at) => `@${at}`;
  for (const lang of ['tr', 'en']) {
    setLang(lang, { reload: false });
    const sum = m.readSummaryText({ total: 4, read: 3, stale: 0 });
    const stale = m.readSummaryText({ total: 4, read: 2, stale: 1 });
    assert.match(sum, lang === 'tr' ? /3\/4 taraf okudu/ : /3 of 4 parties have read it/);
    assert.match(stale, lang === 'tr' ? /1 taraf önceki sürümü okudu/ : /1 party read an earlier version/);
    assert.match(m.readRowStatus({ state: 'read', at: 5 }, fmt), lang === 'tr' ? /okudu · @5/ : /read · @5/);
    assert.match(m.readRowStatus({ state: 'stale', at: 5 }, fmt), lang === 'tr' ? /önceki sürümü okudu · @5/ : /read an earlier version · @5/);
    assert.match(m.readRowStatus({ state: 'unread' }, fmt), lang === 'tr' ? /okumadı/ : /not read/);
    assert.match(m.whoAmIReadsLine('delegate'), lang === 'tr' ? /Kriz Masası bültenleri hangi tarafın okuduğunu görür/ : /Crisis Staff sees which parties have read/);
  }
  setLang('tr', { reload: false });
  assert.equal(m.whoAmIReadsLine('observer'), null);
  assert.equal(m.whoAmIReadsLine('admin'), null);
  assert.equal(m.readRowName({ profile: { displayName: '', username: 'dela' } }), 'dela');
});

test('store: okundu yamasi meta sayilir (harita yeniden cizilmez), kayda iki duzeyde katilir, detail.bulletinReads isaretli', async () => {
  globalThis.localStorage = { getItem: (k) => (k === 'nomos.lang' ? 'tr' : null), setItem() {}, removeItem() {} };
  globalThis.sessionStorage = globalThis.localStorage;
  globalThis.window = globalThis;
  const { store, isMetaPatch } = await import('../../public/js/store.js');
  assert.equal(isMetaPatch({ bulletinReads: { bn_aaaaaa1: { p1: 1 } } }), true);
  const { s, admin } = pureSession();
  const b = add(s, admin, 'X');
  store.setState({ ...buildFullState(s), me: { ...admin }, bulletinReads: { [b.id]: { p1: 1 } } });
  const seen = [];
  const off = store.on('change', (d) => seen.push(d));
  store.applyPatch({ bulletinReads: { [b.id]: { p2: 2 } } });
  assert.deepEqual(store.raw.bulletinReads, { [b.id]: { p1: 1, p2: 2 } });
  const d = seen.at(-1);
  assert.equal(d.meta, true);
  assert.equal(d.bulletinReads, true);
  if (typeof off === 'function') off();
});

// ================================================================ Gelismeler paneli (sahte DOM)

test('panel: Kriz Masasi kartta "1/2 taraf okudu" gorur, yama gelince satir yerinde tazelenir; delege kartlari olcutle bildirir, satiri gormez', async () => {
  const { installFakeDom, FakeEl } = await import('../yardimcilar/v18-panel-sahte-dom.js');
  const { body } = installFakeDom();
  const ids = ['panel-updates', 'left-tab-updates-badge', 'left-tab-updates'];
  const roots = {};
  for (const id of ids) { const n = new FakeEl(id === 'left-tab-updates' ? 'button' : 'div'); n.id = id; body.append(n); roots[id] = n; }
  // sahte IntersectionObserver: testin istedigi anda kartlari "gorunur" yapar
  const io = { inst: null };
  globalThis.IntersectionObserver = class {
    constructor(cb) { this.cb = cb; this.targets = new Set(); io.inst = this; }
    observe(n) { this.targets.add(n); }
    unobserve(n) { this.targets.delete(n); }
    disconnect() { this.targets.clear(); }
  };
  const sent = [];
  globalThis.io = () => {
    const sock = {
      connected: true, auth: {}, io: { opts: {} },
      on() { return sock; }, once() { return sock; }, off() { return sock; },
      emit(ev, payload, ack) { if (ev === 'bulletin:seen') { sent.push(payload); if (typeof ack === 'function') ack({ ok: true }); } },
      removeAllListeners() {}, disconnect() { sock.connected = false; },
    };
    return sock;
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const { store } = await import('../../public/js/store.js');
  const api = await import('../../public/js/api.js');
  const reads = await import('../../public/js/bulletin-reads.js');
  reads.READ_TIMING.dwellMs = 30;
  reads.READ_TIMING.tickMs = 10;
  const panel = await import('../../public/js/panels/updates.js');
  const { s, admin, d1, d2 } = pureSession();
  const b = add(s, admin, 'OKUNACAK BULTEN');
  const hidden = add(s, admin, 'YALNIZ MASA', { mode: 'admin' });
  recordReads(s, d1, [b.id], b.updatedAt + 1);
  const adminState = () => ({ ...buildFullState(s), me: { ...admin }, bulletinReads: JSON.parse(JSON.stringify(s.bulletinReads)) });
  store.setState(adminState());
  api.connectSocket('jeton');
  store.setConnected(true);
  panel.initUpdatesPanel();
  store.setState(adminState());
  await wait(80);
  const root = roots['panel-updates'];
  const cardOf = (text) => root.all().find((n) => n.tagName === 'ARTICLE' && n.textContent.includes(text));
  const card = cardOf('OKUNACAK BULTEN');
  assert.ok(card, 'kart cizildi');
  assert.match(card.textContent, /1\/2 taraf okudu/);
  const host = card.all().find((n) => n.className.includes('upd-reads-host'));
  assert.equal(host.hidden, false);
  assert.match(host.textContent, /okumadı/);
  assert.match(host.textContent, /okudu · /);
  const hiddenHost = cardOf('YALNIZ MASA').all().find((n) => n.className.includes('upd-reads-host'));
  assert.equal(hiddenHost.hidden, true, 'gorebilen taraf yok: satir yok');
  // canli: delb okudu
  recordReads(s, d2, [b.id], b.updatedAt + 2);
  store.applyPatch({ bulletinReads: { [b.id]: { [d2.id]: b.updatedAt + 2 } } });
  await wait(60);
  assert.equal(cardOf('OKUNACAK BULTEN'), card, 'akis bastan kurulmadi (ayni kart)');
  assert.match(card.textContent, /2\/2 taraf okudu/);
  assert.equal(sent.length, 0, 'Kriz Masasi okundu yollamaz');
  // delege: kendi gorunumu, okundu satiri yok; kart gorunur olunca bildirilir
  const dview = filterStateFor(buildFullState(s), s.profiles.find((p) => p.id === d1.id));
  store.setState({ ...dview });
  await wait(80);
  const dcard = cardOf('OKUNACAK BULTEN');
  assert.ok(dcard);
  assert.equal(root.textContent.includes('taraf okudu'), false, 'delege okundu satirini gormez');
  assert.equal(root.all().some((n) => n.className.includes('upd-reads')), false);
  assert.ok(io.inst && io.inst.targets.has(dcard), 'delege karti izleniyor');
  io.inst.cb([{ target: dcard, isIntersecting: true, intersectionRatio: 1 }]);
  await wait(120);
  assert.deepEqual(sent, [{ ids: [b.id] }]);
  // gozlemci hicbir sey yollamaz
  const oview = filterStateFor(buildFullState(s), s.profiles.find((p) => p.role === 'observer'));
  store.setState({ ...oview });
  await wait(80);
  const ocard = cardOf('OKUNACAK BULTEN');
  if (io.inst) io.inst.cb([{ target: ocard, isIntersecting: true, intersectionRatio: 1 }]);
  await wait(120);
  assert.equal(sent.length, 1);
  api.disconnectSocket();
});
