// Son duzeltme turu [S] testleri (docs/denetim/DUZELTME-son.md): birlikte yayin baglari sunucuda kalici
// (`linked` alani + publish:linked, D V-3) ve kilidini kaybeden sunucunun diske yazmayi birakip Kriz Masasini
// uyarmasi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';
import { createDb } from '../../server/db.js';
import { createBackups } from '../../server/backup.js';
import { acquireDataLock, LOCK_FILE } from '../../server/lock.js';
import { buildFullState, lockLostWarning } from '../../server/realtime.js';
import { normalizeLinked, LINKED_MAX } from '../../shared/schema.js';
import { filterStateFor } from '../../shared/visibility.js';
import { bariyer, bariyerler, kosulBekle } from '../yardimcilar/bekle.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const tmpDir = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const square = (x = 35, y = 33) => ({
  type: 'Polygon', coordinates: [[[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1], [x, y]]],
});

function opsSetup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Son tur', admin });
  const d = makeProfile({ username: 'd', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(d);
  const pub = applyOp(s, admin, { kind: 'layer:create', layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  return { s, admin, d, pub };
}

// Bolme sonrasi tipik kume: iki ulke degisikligi + bir bolge (hepsi yalniz Kriz Masasinda), karsilikli bagli
function splitSetup() {
  const o = opsSetup();
  const { s, admin, pub } = o;
  const adminVis = { mode: 'admin' };
  applyOp(s, admin, { kind: 'country:update', code: 'CY', patch: { name: 'Kıbrıs', visibility: adminVis } });
  applyOp(s, admin, { kind: 'country:update', code: 'TR', patch: { name: 'Türkiye', visibility: adminVis } });
  const area = applyOp(s, admin, {
    kind: 'item:create', item: { type: 'polygon', layerId: pub.id, title: 'Ayrılan bölge', geometry: square(), visibility: adminVis },
  }).data.item;
  const link = (self, others) => others.filter((x) => !(x.kind === self.kind && x.id === self.id));
  const all = [{ kind: 'country', id: 'CY' }, { kind: 'country', id: 'TR' }, { kind: 'item', id: area.id }];
  applyOp(s, admin, { kind: 'country:update', code: 'CY', patch: { linked: link(all[0], all) } });
  applyOp(s, admin, { kind: 'country:update', code: 'TR', patch: { linked: link(all[1], all) } });
  applyOp(s, admin, { kind: 'item:update', id: area.id, patch: { linked: link(all[2], all) } });
  return { ...o, area, all };
}

const view = (s, p) => filterStateFor(buildFullState(s), p);

// ---------------------------------------------------------------- linked alani

test('son-V3: normalizeLinked gecersizleri atar, tekrari teke indirir, ulke kodunu buyutur, kendine bagi ve 50 ustunu keser', () => {
  const out = normalizeLinked([
    { kind: 'country', id: 'cy' },
    { kind: 'country', id: 'CY' },
    { kind: 'item', id: 'i_abcdef123456' },
    { kind: 'item', id: 'i_abcdef123456' },
    { kind: 'layer', id: 'l_abcdef123456' },
    { kind: 'item', id: '<script>' },
    { kind: 'country', id: 'TOOLONGCODE' },
    { kind: 'country', id: 'TR' },
    null,
    'CY',
    { kind: 'item' },
  ], { kind: 'country', id: 'TR' });
  assert.deepEqual(out, [{ kind: 'country', id: 'CY' }, { kind: 'item', id: 'i_abcdef123456' }]);
  assert.deepEqual(normalizeLinked('CY'), []);
  assert.deepEqual(normalizeLinked(undefined), []);
  const many = Array.from({ length: 80 }, (_, i) => ({ kind: 'item', id: `i_aaaaaa${String(i).padStart(6, '0')}` }));
  assert.equal(LINKED_MAX, 50);
  assert.equal(normalizeLinked(many).length, 50);
});

test('son-V3: country:update ve item:update linked alanini yazar, [] ile siler; bag yoksa alan hic yok', () => {
  const { s, admin, area } = splitSetup();
  assert.deepEqual(s.countries.CY.linked, [{ kind: 'country', id: 'TR' }, { kind: 'item', id: area.id }]);
  assert.deepEqual(s.items.find((i) => i.id === area.id).linked, [{ kind: 'country', id: 'CY' }, { kind: 'country', id: 'TR' }]);
  // Baska bir alanin guncellenmesi bagi silmez
  applyOp(s, admin, { kind: 'country:update', code: 'CY', patch: { name: 'Kıbrıs (yeni)' } });
  assert.equal(s.countries.CY.linked.length, 2);
  applyOp(s, admin, { kind: 'item:update', id: area.id, patch: { title: 'Bölge (yeni)' } });
  assert.equal(s.items.find((i) => i.id === area.id).linked.length, 2);
  // Silme
  applyOp(s, admin, { kind: 'country:update', code: 'CY', patch: { linked: [] } });
  assert.equal('linked' in s.countries.CY, false);
  applyOp(s, admin, { kind: 'item:update', id: area.id, patch: { linked: null } });
  assert.equal('linked' in s.items.find((i) => i.id === area.id), false);
  // Bagsiz yeni varlikta alan yok (eski bicim degismedi)
  const plain = applyOp(s, admin, { kind: 'country:update', code: 'GR', patch: { name: 'Yunanistan' } }).data.country;
  assert.equal('linked' in plain, false);
});

test('son-V3: delege linked yazamaz (item:create ve item:update yok sayilir)', () => {
  const { s, d, pub, area } = splitSetup();
  const mine = applyOp(s, d, {
    kind: 'item:create',
    item: { type: 'polygon', layerId: pub.id, geometry: square(10, 10), linked: [{ kind: 'item', id: area.id }] },
  }).data.item;
  const raw = s.items.find((i) => i.id === mine.id);
  assert.equal('linked' in raw, false);
  applyOp(s, d, { kind: 'item:update', id: mine.id, patch: { title: 'not', linked: [{ kind: 'country', id: 'CY' }] } });
  assert.equal('linked' in s.items.find((i) => i.id === mine.id), false);
});

test('son-V3: delegeye giden durumda linked SILINIR (gorunur olsa bile); admin gorur', () => {
  const { s, admin, d, area } = splitSetup();
  applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'CY', visibility: { mode: 'public' } });
  const dv = view(s, d);
  assert.ok(dv.countries.CY && dv.countries.TR, 'yayinlanan ulkeler delegeye gider');
  assert.ok(dv.items.some((i) => i.id === area.id));
  assert.equal('linked' in dv.countries.CY, false);
  assert.equal('linked' in dv.countries.TR, false);
  assert.equal(dv.items.every((i) => !('linked' in i)), true);
  assert.equal(JSON.stringify(dv).includes('"linked"'), false);
  const av = view(s, admin);
  assert.equal(av.countries.CY.linked.length, 2);
});

test('son-V3: linked diskte kalir: kaydet, yeniden yukle (upgradeSession) ve alan aynen geri gelir', async () => {
  const dir = tmpDir('nomos-son-db-');
  try {
    const { s, area } = splitSetup();
    const db = createDb(dir);
    db.load();
    db.add(s);
    await db.flush();
    const db2 = createDb(dir);
    assert.equal(db2.load(), 1);
    const back = db2.get(s.id);
    assert.deepEqual(back.countries.CY.linked, s.countries.CY.linked);
    assert.deepEqual(back.items.find((i) => i.id === area.id).linked, s.items.find((i) => i.id === area.id).linked);
    // Elle bozulmus bag yuklemede ayiklanir
    const raw = JSON.parse(JSON.stringify(back));
    raw.countries.CY.linked = [{ kind: 'country', id: 'CY' }, { kind: 'x', id: 1 }, { kind: 'country', id: 'tr' }];
    upgradeSession(raw, () => {});
    assert.deepEqual(raw.countries.CY.linked, [{ kind: 'country', id: 'TR' }]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- publish:linked

test('son-V3: publish:linked varligi ve baglilari tek islemde acar: tek rev, tek gunluk kaydi', () => {
  const { s, admin, d, area } = splitSetup();
  const rev0 = s.rev;
  const log0 = s.log.length;
  const res = applyOp(s, admin, { kind: 'publish:linked', entityKind: 'country', id: 'CY', visibility: { mode: 'public' } });
  assert.equal(s.rev, rev0 + 1);
  assert.equal(s.log.length, log0 + 1);
  assert.equal(s.log.at(-1).action, 'publish:linked');
  assert.equal(s.log.at(-1).target, 'CY');
  assert.deepEqual([...res.changed.countries].sort(), ['CY', 'TR']);
  assert.deepEqual([...res.changed.items], [area.id]);
  assert.equal(res.data.count, 3);
  assert.equal(res.data.skipped, 0);
  assert.deepEqual(res.data.published.map((x) => `${x.kind}:${x.id}`), ['country:CY', 'country:TR', `item:${area.id}`]);
  for (const ent of [s.countries.CY, s.countries.TR, s.items.find((i) => i.id === area.id)]) {
    assert.equal(ent.visibility.mode, 'public');
  }
  // Baglar korunur
  assert.equal(s.countries.CY.linked.length, 2);
  // Delege uc varligi da gorur
  const dv = view(s, d);
  assert.ok(dv.countries.CY && dv.countries.TR && dv.items.some((i) => i.id === area.id));
});

test('son-V3: publish:linked ogeden de calisir; yok olan bag atlanir; zaten acik olan yeniden yazilmaz', () => {
  const { s, admin, area } = splitSetup();
  applyOp(s, admin, { kind: 'country:reset', code: 'TR' }); // bagli ulke degisikligi silindi
  applyOp(s, admin, { kind: 'country:update', code: 'CY', patch: { visibility: { mode: 'public' } } });
  const cyAt = s.countries.CY.updatedAt;
  const res = applyOp(s, admin, { kind: 'publish:linked', entityKind: 'item', id: area.id, visibility: { mode: 'public' } });
  assert.equal(res.data.skipped, 1);
  assert.deepEqual([...res.changed.items], [area.id]);
  assert.equal(res.changed.countries.size, 0, 'CY zaten acikti');
  assert.equal(s.countries.CY.updatedAt, cyAt);
  // Hepsi zaten acik: hicbir sey degismez, rev artmaz
  const rev = s.rev;
  const again = applyOp(s, admin, { kind: 'publish:linked', entityKind: 'item', id: area.id, visibility: { mode: 'public' } });
  assert.equal(again.readOnly, true);
  assert.equal(s.rev, rev);
});

test('son-V3: publish:linked { kind: "country"|"item", id, visibility } ezilmis bicimi de kabul edilir (istemci op yardimcisi)', () => {
  const { s, admin, area } = splitSetup();
  // api.js op(kind, payload) = { kind, ...payload }: payload.kind op adini ezer
  const res = applyOp(s, admin, { ...{ kind: 'publish:linked' }, ...{ kind: 'country', id: 'TR', visibility: { mode: 'public' } } });
  assert.equal(s.log.at(-1).action, 'publish:linked');
  assert.deepEqual([...res.changed.countries].sort(), ['CY', 'TR']);
  assert.equal(s.items.find((i) => i.id === area.id).visibility.mode, 'public');
  const res2 = applyOp(s, admin, { kind: 'item', id: area.id, visibility: { mode: 'admin' } });
  assert.equal(res2.data.count, 3);
  assert.equal(s.countries.CY.visibility.mode, 'admin');
});

test('son-V3: publish:linked yalniz admin; eksik/yanlis girdi iki dilli hata, durum degismez', () => {
  const { s, admin, d, area } = splitSetup();
  const before = JSON.stringify({ c: s.countries, i: s.items, rev: s.rev });
  const err = (P, op) => {
    try { applyOp(s, P, op); } catch (e) { return [e.message, e.messageEn]; }
    return null;
  };
  assert.deepEqual(err(d, { kind: 'publish:linked', entityKind: 'country', id: 'CY', visibility: { mode: 'public' } }),
    ['Bu işlem yalnız Kriz Masası (admin) içindir', 'This operation is for the Crisis Staff (admin) only']);
  assert.deepEqual(err(d, { kind: 'country', id: 'CY', visibility: { mode: 'public' } }),
    ['Bu işlem yalnız Kriz Masası (admin) içindir', 'This operation is for the Crisis Staff (admin) only']);
  assert.deepEqual(err(admin, { kind: 'publish:linked', entityKind: 'layer', id: 'x', visibility: { mode: 'public' } }),
    ['Yayınlanacak varlık türü geçersiz', 'The kind of entity to publish is invalid']);
  assert.deepEqual(err(admin, { kind: 'publish:linked', entityKind: 'country', id: 'CY' }),
    ['Görünürlük bilgisi eksik', 'Visibility data is missing']);
  assert.deepEqual(err(admin, { kind: 'publish:linked', entityKind: 'country', id: 'FR', visibility: { mode: 'public' } }),
    ['Ülke değişikliği bulunamadı', 'Country change not found']);
  assert.deepEqual(err(admin, { kind: 'publish:linked', entityKind: 'item', id: 'i_yokyokyokyok', visibility: { mode: 'public' } }),
    ['Öğe bulunamadı', 'Item not found']);
  assert.equal(JSON.stringify({ c: s.countries, i: s.items, rev: s.rev }), before);
  assert.ok(area);
});

// ---------------------------------------------------------------- canli sunucu

async function withServer(fn, opts = {}) {
  const dataDir = tmpDir('nomos-son-');
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, ...opts });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    srv,
    base,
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
    for (const so of socks) so.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function adminAndDelegate(api) {
  const created = await api.http('POST', '/api/sessions', { name: 'Son tur', adminUsername: 'masa', adminPassword: 'gizli123' });
  assert.equal(created.status, 201);
  const A = await api.connect(created.data.token);
  await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: true });
  const dl = await api.http('POST', '/api/login', { code: created.data.code, username: 'dela', password: 'pw-dela' });
  const D = await api.connect(dl.data.token);
  return { A, D, adminToken: created.data.token, delegateToken: dl.data.token, sid: created.data.sessionId };
}

test('son-V3 (soket): publish:linked delegeye TEK yama ile gider; yamada linked yok; admin linked gorur', async () => {
  await withServer(async (api) => {
    const { A, D } = await adminAndDelegate(api);
    const layer = (await A.opOk('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    await A.opOk('country:update', { code: 'CY', patch: { name: 'Kıbrıs', visibility: { mode: 'admin' } } });
    await A.opOk('country:update', { code: 'TR', patch: { name: 'Türkiye', visibility: { mode: 'admin' } } });
    const area = (await A.opOk('item:create', {
      item: { type: 'polygon', layerId: layer.id, geometry: square(), visibility: { mode: 'admin' } },
    })).item;
    await A.opOk('country:update', { code: 'CY', patch: { linked: [{ kind: 'country', id: 'TR' }, { kind: 'item', id: area.id }] } });
    await bariyerler(A, D);
    const dFrom = D.msgs.length;
    const aFrom = A.msgs.length;
    // Istemcinin gercek cagrisi: op('publish:linked', { kind, id, visibility }) -> { kind: 'country', ... }
    const data = await A.opOk('publish:linked', { kind: 'country', id: 'CY', visibility: { mode: 'public', allowedProfiles: [], allowedGroups: [] } });
    assert.equal(data.count, 3);
    await bariyerler(A, D);
    const dp = D.patches(dFrom);
    assert.equal(dp.length, 1, 'delegeye tek yama');
    assert.deepEqual(dp[0].countries.upsert.map((c) => c.code).sort(), ['CY', 'TR']);
    assert.deepEqual(dp[0].items.upsert.map((i) => i.id), [area.id]);
    assert.equal(JSON.stringify(dp[0]).includes('"linked"'), false);
    const ap = A.patches(aFrom).filter((p) => Number.isFinite(p.rev));
    assert.equal(ap.length, 1, 'admine tek yama');
    assert.equal(ap[0].countries.upsert.find((c) => c.code === 'CY').linked.length, 2);
    // Sayfa yenilenince (yeni baglanti) bag admin durumunda yine var, delegede yok
    const A2 = await api.connect(A.sock.auth.token);
    assert.equal(A2.state().countries.CY.linked.length, 2);
    const D2 = await api.connect(D.sock.auth.token);
    assert.equal(JSON.stringify(D2.state()).includes('"linked"'), false);
  });
});

// ---------------------------------------------------------------- kilit kaybi

test('son-kilit: kilit baska jetona gecince check() false, onLost bir kez; release yabanci kilidi silmez', async () => {
  const dir = tmpDir('nomos-son-lock-');
  try {
    const lock = acquireDataLock(dir, { heartbeatMs: 50 });
    const file = path.join(dir, LOCK_FILE);
    assert.equal(lock.check(), true);
    assert.equal(lock.isLost(), false);
    const calls = [];
    lock.onLost((x) => calls.push(x));
    // Gecici bozuk okuma (yarim yazim) sahipligi degistirmez
    const mine = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, '{yarim');
    assert.equal(lock.check(), true);
    fs.writeFileSync(file, mine);
    // Elle silinen kilit yeniden olusturulur
    fs.unlinkSync(file);
    assert.equal(lock.check(), true);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).token, JSON.parse(mine).token);
    // Baska sunucu
    const foreign = { pid: process.pid + 7, host: os.hostname(), token: 'baska', port: 3999, addr: '127.0.0.1' };
    fs.writeFileSync(file, JSON.stringify(foreign));
    // yoklama (heartbeat) kendiliginden bulur: check() cagrilmadan kaybin isaretlenmesini bekle
    await kosulBekle(() => lock.isLost(), { ne: 'kilit yoklamasi' });
    assert.equal(lock.isLost(), true);
    assert.equal(lock.check(), false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].port, 3999);
    assert.equal(lock.lostInfo().pid, foreign.pid);
    // Kilit "geri gelse" bile kayip kalicidir
    fs.writeFileSync(file, mine);
    assert.equal(lock.check(), false);
    // Sonradan kaydolan dinleyici hemen cagrilir
    let late = 0;
    lock.onLost(() => { late++; });
    assert.equal(late, 1);
    fs.writeFileSync(file, JSON.stringify(foreign));
    lock.release();
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).token, 'baska', 'yabanci kilit silinmez');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('son-kilit: canWrite false iken db ve yedek diske yazmaz', async () => {
  const dir = tmpDir('nomos-son-cw-');
  try {
    let ok = true;
    const db = createDb(dir, { canWrite: () => ok });
    db.load();
    const { s } = opsSetup();
    db.add(s);
    await db.flush();
    const file = path.join(dir, 'sessions', `${s.id}.json`);
    const first = fs.readFileSync(file, 'utf8');
    const bk = createBackups({ dataDir: dir, db, intervalMs: 0, canWrite: () => ok });
    ok = false;
    s.name = 'Yazılmamalı';
    s.rev += 1;
    db.save(s.id);
    await db.flush();
    assert.equal(fs.readFileSync(file, 'utf8'), first);
    assert.equal(await bk.runOnce(), 0);
    assert.equal(fs.existsSync(path.join(dir, 'backups', s.id)), false);
    ok = true;
    assert.equal(await bk.runOnce(), 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('son-kilit (soket): kilit baska sunucuya gecince oturum dosyasi yazilmaz, Kriz Masasi iki dilli uyari alir, delege almaz', async () => {
  await withServer(async (api) => {
    const { A, D, sid } = await adminAndDelegate(api);
    await A.opOk('country:update', { code: 'CY', patch: { name: 'Önce' } });
    await api.srv.db.flush();
    const sessFile = path.join(api.dataDir, 'sessions', `${sid}.json`);
    assert.ok(fs.readFileSync(sessFile, 'utf8').includes('Önce'));
    const lockFile = path.join(api.dataDir, LOCK_FILE);
    const info = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
    fs.writeFileSync(lockFile, JSON.stringify({ ...info, pid: info.pid + 1, token: 'ikinci-sunucu', port: 3999 }));
    const aFrom = A.msgs.length;
    const dFrom = D.msgs.length;
    const before = fs.readFileSync(sessFile, 'utf8');
    await A.opOk('country:update', { code: 'CY', patch: { name: 'Sonra' } });
    // Yazim denemesi kilidi kaybedince uyari gelir; bekleyen yazimlar bitince dosyaya bakilir, delegenin mesajlari bariyerle
    await kosulBekle(() => A.patches(aFrom).some((p) => p.session && p.session.lockLost), { ne: 'kilit uyarisi' });
    await api.srv.db.flush();
    await bariyerler(A, D);
    assert.equal(fs.readFileSync(sessFile, 'utf8'), before, 'oturum dosyasi degismemeli');
    assert.equal(api.srv.lock.isLost(), true);
    const warn = A.patches(aFrom).map((p) => p.session && p.session.lockLost).filter(Boolean);
    assert.equal(warn.length, 1, 'Kriz Masasina bir uyari');
    assert.match(warn[0].message, /Bu sunucu artık veri klasörünün sahibi değil/);
    assert.match(warn[0].messageEn, /This server no longer owns the data folder/);
    assert.match(warn[0].message, /port 3999/);
    assert.equal(warn[0].port, 3999);
    assert.equal(D.patches(dFrom).some((p) => p.session && 'lockLost' in p.session), false, 'delegeye uyari gitmez');
    // Yeniden baglanan Kriz Masasi uyariyi tam durumda gorur; delege gormez
    const A2 = await api.connect(A.sock.auth.token);
    assert.match(A2.state().session.lockLost.message, /veri klasörünün sahibi değil/);
    const D2 = await api.connect(D.sock.auth.token);
    assert.equal('lockLost' in D2.state().session, false);
    // Otomatik yedek de alinmaz
    assert.equal(await api.srv.backups.runOnce(), 0);
    // Kapanista yabanci kilit silinmez (withServer kapatir); dosyayi geri koymaya gerek yok
  });
});

test('son-kilit: kilit yoklamasi (heartbeat) yazim olmadan da kaybi bulur ve uyarir', async () => {
  await withServer(async (api) => {
    const { A } = await adminAndDelegate(api);
    // Bekleyen yazim kalmasin: kaybi yazim degil yoklama bulmali
    await api.srv.db.flush();
    const lockFile = path.join(api.dataDir, LOCK_FILE);
    const info = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
    const from = A.msgs.length;
    fs.writeFileSync(lockFile, JSON.stringify({ ...info, token: 'baska', host: 'baska-pc' }));
    await kosulBekle(() => A.patches(from).some((p) => p.session && p.session.lockLost), { ne: 'yoklama uyarisi' });
    await bariyer(A);
    const warn = A.patches(from).map((p) => p.session && p.session.lockLost).filter(Boolean);
    assert.equal(warn.length, 1);
    assert.match(warn[0].messageEn, /Other server: baska-pc/);
    assert.ok(fs.existsSync(lockFile));
  }, { lockHeartbeatMs: 100 });
});

test('son-kilit: lockLostWarning bilgi yoksa yer bilgisini eklemez', () => {
  const w = lockLostWarning({});
  assert.equal(w.port, 0);
  assert.equal(w.message.includes('Diğer sunucu:'), false);
  assert.equal(w.messageEn.includes('Other server:'), false);
  assert.ok(Number.isFinite(w.at));
});
