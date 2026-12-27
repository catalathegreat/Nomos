// Aksam turu sunucu kolu (docs/SPEC-v9.md 3, docs/build/aksam-sunucu.md): bostaki komiteyi bellekten cikarma
// (NOMOS_IDLE_UNLOAD_MIN). Kurgusal Model BM kriz haritasi; zararsiz bir oyun sunucusunun bellek yonetimi.
// Her sunucu os.tmpdir() altinda gecici veri klasoruyle 127.0.0.1'de port 0'da acilir; tunel acilmaz, ag kullanilmaz.
// Bos sure testte beklenmez: db.unloadIdle(simdi + N dakika) taramayi o ana gore yapar; zamanlayici kapali (idleSweepMs 0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer, startupWarnings, startupLines } from '../../server/index.js';
import {
  createDb, idleUnloadMinFromEnv, IDLE_UNLOAD_MIN_DEFAULT, IDLE_UNLOAD_MIN_MIN, IDLE_UNLOAD_MIN_MAX,
} from '../../server/db.js';
import { SOCKET_TOKEN_PARAM } from '../../server/realtime.js';
import { newSessionData } from '../../server/ops.js';
import { hashPasswordSync, issueToken } from '../../server/auth.js';
import { kosulBekle } from '../yardimcilar/bekle.js';

const tmp = (p = 'nomos-aksam-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const ADMIN_PW = 'aksam-sifre-26';
const DELEGE_PW = 'delege-26';
const IDLE = 30;
const later = (min = IDLE + 1) => Date.now() + min * 60 * 1000;
const pt = (lng, lat = 39) => ({ type: 'Point', coordinates: [lng, lat] });

async function withServer(opts, fn) {
  const dataDir = opts.dataDir || tmp();
  const srv = await startServer({
    port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, idleUnloadMin: IDLE, idleSweepMs: 0, ...opts, dataDir,
  });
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
        sock.once('state', () => resolve(c));
        sock.once('connect_error', reject);
      });
    },
    // Soketi kapatir ve sunucunun onu odadan dusurmesini bekler
    async drop(c, sid) {
      if (c.sock.connected) {
        await new Promise((resolve) => { c.sock.once('disconnect', () => resolve()); c.sock.disconnect(); });
      }
      await kosulBekle(() => srv.realtime.onlineList(sid).length === 0, { ne: 'soket odadan dusmesi' });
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

// Icerikli bir komite: katman, ogeler, taraf, birlik turu, delege profili ve iki jeton (Kriz Masasi + delege).
// Doner: { sid, code, adminToken, delegeToken, name }. Butun soketler kapali, bekleyen kayit yok.
async function fill(api, name = 'Akşam Komitesi') {
  const created = await api.http('POST', '/api/sessions', { name, adminUsername: 'masa', adminPassword: ADMIN_PW });
  assert.equal(created.status, 201, created.text);
  const { sessionId: sid, code, token: adminToken } = created.data;
  const admin = await api.connect(adminToken);
  const layer = (await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
  await admin.ok('profile:create', { username: 'delege', password: DELEGE_PW, role: 'delegate', canEdit: true });
  const fa = (await admin.ok('faction:create', { faction: { name: 'Kuzey' } })).faction;
  const tank = (await admin.ok('unitType:create', { unitType: { name: 'Tank', category: 'tank' } })).unitType;
  for (let i = 0; i < 5; i++) {
    await admin.ok('item:create', {
      item: { type: 'marker', layerId: layer.id, title: `Birlik ${i}`, factionId: fa.id, geometry: pt(30 + i), forces: [{ typeId: tank.id, count: 10 + i }] },
    });
  }
  const logged = await api.http('POST', '/api/login', { code, username: 'delege', password: DELEGE_PW });
  assert.equal(logged.status, 200, logged.text);
  await api.drop(admin, sid);
  await api.srv.db.flush();
  return { sid, code, adminToken, delegeToken: logged.data.token, name, layerId: layer.id };
}

// Bellekten cikarir; cikan nesneyi (son hali) doner
async function unload(api, sid, min) {
  const { db } = api.srv;
  const before = db.get(sid);
  assert.ok(before, 'komite bellekte olmali');
  const n = await db.unloadIdle(later(min));
  assert.equal(n, 1, 'komite bellekten cikmali');
  assert.equal(db.isLoaded(sid), false);
  return before;
}

// Yeniden yuklenen nesne cikandan farkli bir nesne ama icerigi birebir ayni
function assertSame(db, sid, before) {
  assert.equal(db.isLoaded(sid), true, 'komite yeniden yuklenmeli');
  const after = db.get(sid);
  assert.notEqual(after, before, 'diskten yeni nesne');
  assert.deepStrictEqual(after, before);
  assert.equal(JSON.stringify(after), JSON.stringify(before), 'anahtar sirasi dahil ayni');
  assert.equal(after.savedBytes, before.savedBytes, 'sayilamaz savedBytes ayni');
}

// ================================================================ ortam degiskeni ve kapali kip

test('aksam-sunucu: NOMOS_IDLE_UNLOAD_MIN okunur; 0/bos kapali, aralik 5-1440, gecersiz kapali ve iki dilli uyari', () => {
  assert.equal(IDLE_UNLOAD_MIN_DEFAULT, 0);
  assert.equal(idleUnloadMinFromEnv({}), 0, 'kod varsayilani kapali');
  assert.equal(idleUnloadMinFromEnv({ NOMOS_IDLE_UNLOAD_MIN: '' }), 0);
  assert.equal(idleUnloadMinFromEnv({ NOMOS_IDLE_UNLOAD_MIN: '0' }), 0);
  assert.equal(idleUnloadMinFromEnv({ NOMOS_IDLE_UNLOAD_MIN: ' 30 ' }), 30);
  assert.equal(idleUnloadMinFromEnv({ NOMOS_IDLE_UNLOAD_MIN: '2' }), IDLE_UNLOAD_MIN_MIN);
  assert.equal(idleUnloadMinFromEnv({ NOMOS_IDLE_UNLOAD_MIN: '99999' }), IDLE_UNLOAD_MIN_MAX);
  for (const bad of ['-5', 'abc', 'NaN', 'Infinity']) assert.equal(idleUnloadMinFromEnv({ NOMOS_IDLE_UNLOAD_MIN: bad }), 0, bad);

  const warn = (v) => startupWarnings({ NOMOS_IDLE_UNLOAD_MIN: v }).filter((l) => l.includes('NOMOS_IDLE_UNLOAD_MIN'));
  for (const ok of ['', '0', '5', '30', '1440']) assert.deepEqual(warn(ok), [], ok);
  const bad = warn('abc');
  assert.equal(bad.length, 2);
  assert.match(bad[0], /UYARI: .*geçersiz/);
  assert.match(bad[1], /WARNING: .*invalid/);
  const low = warn('2');
  assert.equal(low.length, 2);
  assert.match(low[0], /UYARI: .*5 dakika/);
  assert.match(low[1], /WARNING: .*5 minutes/);

  // Acilis metni: kapaliyken bugunku satirlar, acikken iki dilli tek satir eklenir
  const off = startupLines({ host: '127.0.0.1', port: 1, backupIntervalMs: 0 });
  assert.deepEqual(startupLines({ host: '127.0.0.1', port: 1, backupIntervalMs: 0, idleUnloadMin: 0 }), off);
  const on = startupLines({ host: '127.0.0.1', port: 1, backupIntervalMs: 0, idleUnloadMin: 30 });
  assert.equal(on.length, off.length + 1);
  assert.match(on[1], /30 dakikadır .* bellekten çıkarılır.* \/ .*30 minutes is unloaded from memory/);
});

test('aksam-sunucu: kapaliyken (0) hicbir komite cikmaz, tarama ve zamanlayici yok, sayim bugunku gibi', async () => {
  await withServer({ idleUnloadMin: 0, idleSweepMs: undefined }, async (api) => {
    const { db } = api.srv;
    const a = await fill(api, 'Bir');
    const s = db.get(a.sid);
    assert.equal(db.idleUnloadMin, 0);
    assert.equal(await db.unloadIdle(later(100000)), 0);
    assert.equal(db.get(a.sid), s, 'ayni nesne bellekte');
    assert.deepEqual(db.idleStats(), { loaded: 1, unloaded: 0 });
    assert.equal(db.count(), 1);
    assert.deepEqual([...db.all()], [s]);
    assert.equal(db.resolveToken(a.adminToken).session, s);
  });
});

// ================================================================ cikar ve her erisim yoluyla geri yukle

test('aksam-sunucu: cikarilan komite kodla arama, giris, jeton (REST), soket ve disa aktarmayla birebir geri yuklenir', async () => {
  await withServer({}, async (api) => {
    const { db } = api.srv;
    const a = await fill(api);
    assert.deepEqual(db.idleStats(), { loaded: 1, unloaded: 0 });

    // N dakika dolmadan cikmaz
    assert.equal(await db.unloadIdle(Date.now() + (IDLE - 1) * 60 * 1000), 0);
    assert.equal(db.isLoaded(a.sid), true);

    // 1. Kodla arama (giris ekrani)
    let before = await unload(api, a.sid);
    assert.deepEqual(db.idleStats(), { loaded: 0, unloaded: 1 });
    assert.equal(db.count(), 1, 'tavan sayimi cikarilmisi da sayar');
    assert.deepEqual([...db.all()], [], 'all() yalniz bellektekiler');
    const look = await api.http('GET', `/api/lookup?code=${a.code}`);
    assert.equal(look.status, 200);
    assert.equal(look.data.sessionId, a.sid);
    assertSame(db, a.sid, before);

    // 2. Giris (kod + kullanici adi + sifre)
    before = await unload(api, a.sid);
    const logged = await api.http('POST', '/api/login', { code: a.code, username: 'delege', password: DELEGE_PW });
    assert.equal(logged.status, 200, logged.text);
    // giris jetonu ekledi: icerik, eklenen jeton disinda ayni
    const afterLogin = db.get(a.sid);
    assert.deepStrictEqual({ ...afterLogin, tokens: afterLogin.tokens.slice(0, -1) }, { ...before });
    await db.flush();

    // 3. Gecersiz jeton komiteyi yuklemez; gecerli jeton (REST) yukler
    before = await unload(api, a.sid);
    assert.equal((await api.http('GET', '/api/auth/check', undefined, { token: 'x'.repeat(43) })).status, 401);
    assert.equal(db.isLoaded(a.sid), false, 'gecersiz jeton yuklemedi');
    assert.equal((await api.http('GET', '/api/auth/check', undefined, { token: a.adminToken })).status, 200);
    assertSame(db, a.sid, before);

    // 4. Soket (delege): el sikisma jetonu cozer, durum gelir
    before = await unload(api, a.sid);
    const del = await api.connect(a.delegeToken);
    assert.ok(del.state(), 'delege durumu aldi');
    assertSame(db, a.sid, before);
    // bagli soket varken cikmaz
    assert.equal(await db.unloadIdle(later(10 * IDLE)), 0, 'bagli soket varken cikmaz');
    await api.drop(del, a.sid);

    // 5. REST disa aktarma (Kriz Masasi)
    before = await unload(api, a.sid, 12 * IDLE);
    const exp = await api.http('GET', `/api/sessions/${a.sid}/export`, undefined, { token: a.adminToken });
    assert.equal(exp.status, 200, exp.text.slice(0, 200));
    assert.equal(exp.data.items.length, 5);
    assertSame(db, a.sid, before);
  });
});

test('aksam-sunucu: degisen komite cikmadan once yedeklenir; periyodik yedek cikarilmisi atlar, yedek op\'u geri yukler', async () => {
  await withServer({}, async (api) => {
    const { db, backups } = api.srv;
    const a = await fill(api);
    const listBackups = () => { try { return fs.readdirSync(path.join(api.dataDir, 'backups', a.sid)).filter((n) => n.endsWith('.json')); } catch { return []; } };
    assert.equal(listBackups().length, 0);
    const before = await unload(api, a.sid);
    const made = listBackups();
    assert.equal(made.length, 1, 'cikarmadan once yedek alindi');
    const doc = JSON.parse(fs.readFileSync(path.join(api.dataDir, 'backups', a.sid, made[0]), 'utf8'));
    assert.equal(doc.rev, before.rev, 'yedek son rev');
    assert.equal(doc.data.items.length, 5);

    // Periyodik yedek cikarilmis komiteyi yuklemez ve atlar (degismedi)
    assert.equal(await backups.runOnce(), 0);
    assert.equal(db.isLoaded(a.sid), false);
    assert.equal(listBackups().length, 1);

    // Ikinci cikarma degisiklik yoksa yeni yedek yazmaz
    const admin = await api.connect(a.adminToken);
    assertSame(db, a.sid, before);
    const list = await admin.ok('backup:list');
    assert.equal(list.backups.length, 1, 'yedek listesi soket op\'uyla okunur');
    await api.drop(admin, a.sid);
    await unload(api, a.sid, 4 * IDLE);
    assert.equal(listBackups().length, 1, 'degismeyen komite icin yeni yedek yok');
  });
});

test('aksam-sunucu: cikarilan komite arsivlenir ve geri getirilir; ikinci komite silinir (cope); veri silinmez', async () => {
  await withServer({}, async (api) => {
    const { db } = api.srv;
    const a = await fill(api, 'Arşivlenecek');
    const b = await fill(api, 'Silinecek');
    assert.equal(await db.unloadIdle(later()), 2, 'ikisi de cikar');
    assert.equal(db.isLoaded(a.sid), false);
    assert.equal(db.isLoaded(b.sid), false);
    assert.deepEqual(db.idleStats(), { loaded: 0, unloaded: 2 });

    // Arsiv: Kriz Masasi baglanir (yeniden yukleme), arsivler
    const adminA = await api.connect(a.adminToken);
    assert.equal(db.isLoaded(a.sid), true);
    await adminA.ok('session:archive');
    await kosulBekle(() => !db.isLoaded(a.sid) && db.count() === 1, { ne: 'arsivleme' });
    assert.ok(fs.existsSync(path.join(api.dataDir, 'archive', a.sid, `${a.sid}.json`)));
    assert.equal(db.get(a.sid), null, 'arsivdeki komite bellekte ya da hafif kayitta degil');
    // Arsivden geri getirme (cikarilmis kayitla cakismaz)
    const back = await api.http('POST', '/api/sessions/unarchive', { code: a.code, username: 'masa', password: ADMIN_PW });
    assert.equal(back.status, 200, back.text);
    assert.equal(db.get(a.sid).items.length, 5);

    // Silme: cikarilmis komite once yuklenir, sonra cope tasinir
    const adminB = await api.connect(b.adminToken);
    await adminB.ok('session:delete', { confirm: b.name });
    await kosulBekle(() => !db.isLoaded(b.sid) && db.count() === 1, { ne: 'silme' });
    const trash = fs.readdirSync(path.join(api.dataDir, 'trash')).filter((n) => n.startsWith(`${b.sid}-`));
    assert.equal(trash.length, 1);
    assert.ok(fs.existsSync(path.join(api.dataDir, 'trash', trash[0], `${b.sid}.json`)), 'dosya copte duruyor');
    assert.equal(db.resolveToken(b.adminToken), null, 'silinen komitenin jetonu cozulmez');
  });
});

// ================================================================ cikarilmaz: soket, bekleyen kayit, catisma, tur yazimi

test('aksam-sunucu: suren catisma hesabi varken (soket kopsa da) cikmaz; hesap bitince cikar', async () => {
  let release;
  let called = false;
  const gate = new Promise((r) => { release = r; });
  const war = () => { called = true; return gate; };
  await withServer({ war }, async (api) => {
    const { db } = api.srv;
    const created = await api.http('POST', '/api/sessions', { name: 'Çatışma', adminUsername: 'masa', adminPassword: ADMIN_PW });
    const sid = created.data.sessionId;
    const admin = await api.connect(created.data.token);
    const layer = (await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const fa = (await admin.ok('faction:create', { faction: { name: 'Kuzey' } })).faction;
    const fb = (await admin.ok('faction:create', { faction: { name: 'Güney' } })).faction;
    await admin.ok('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
    const tank = (await admin.ok('unitType:create', { unitType: { name: 'Tank', category: 'tank' } })).unitType;
    const mk = async (title, factionId, lng) => (await admin.ok('item:create', {
      item: { type: 'marker', layerId: layer.id, title, factionId, geometry: pt(lng), forces: [{ typeId: tank.id, count: 20 }] },
    })).item;
    const x = await mk('A', fa.id, 35.5);
    const y = await mk('B', fb.id, 35.6);
    const pending = admin.op('battle:simulate', { sideA: [x.id], sideB: [y.id], rounds: 3 });
    await kosulBekle(() => called, { ne: 'catisma hesabi baslamasi' });
    await api.drop(admin, sid);
    await db.flush();
    assert.equal(await db.unloadIdle(later()), 0, 'catisma suruyor');
    assert.equal(db.isLoaded(sid), true);
    release(null); // motor yuklenemedi gibi: op iki dilli hatayla biter, hesap biter
    void pending; // soket koptu: ack gelmez, hesap sunucuda biter
    // Her deneme saati ileri alir: hesap surerken yapilan tarama bos sureyi o andan yeniden baslatir
    let step = 2;
    await kosulBekle(async () => (await db.unloadIdle(later(IDLE * (step += 2)))) === 1, { ne: 'hesap bitince cikarma' });
    assert.equal(db.isLoaded(sid), false);
  });
});

// db duzeyi: dogrudan createDb ile (realtime yok). Komite acilis yolundan yuklenir.
async function withDb(opts, fn) {
  const dataDir = tmp('nomos-aksam-db-');
  try {
    const seed = createDb(dataDir);
    seed.load();
    const admin = {
      id: 'p_masa000001', username: 'masa', passHash: hashPasswordSync(ADMIN_PW), role: 'admin', displayName: 'Kriz Masası',
    };
    const s = newSessionData({ name: 'Db Komitesi', admin });
    s.layers.push({ id: 'l_katman00001', name: 'Katman', nameEn: '', order: 0, visibility: { mode: 'public' } });
    for (let i = 0; i < 3; i++) {
      s.items.push({ id: `i_oge0000000${i}`, type: 'marker', layerId: 'l_katman00001', title: `Öğe ${i}`, geometry: pt(30 + i) });
    }
    const token = issueToken(s, admin.id);
    seed.add(s);
    await seed.flush();
    const db = createDb(dataDir, { idleUnloadMin: IDLE, ...opts });
    db.load();
    await fn({ db, sid: s.id, code: s.code, token, dataDir });
    await db.stopIdleUnload();
    await db.flush();
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('aksam-sunucu: bekleyen kayit, suren kriz turu yazimi, kilit kaybi ya da tasima varken cikmaz', async () => {
  let canWrite = true;
  await withDb({ canWrite: () => canWrite }, async ({ db, sid }) => {
    const s = db.get(sid);
    // Bekleyen kayit (300 ms'lik zamanlayici)
    s.name = 'Değişti';
    db.save(sid);
    assert.equal(await db.unloadIdle(later()), 0, 'bekleyen kayit varken cikmaz');
    await db.flush();
    // Suren kriz turu yazimi
    const writing = db.snapshots.write(sid, { id: 'n_tur00000001', name: 'Tur', createdAt: Date.now(), by: '', data: { items: [] } });
    assert.equal(await db.unloadIdle(later()), 0, 'tur yazimi suruyor');
    await writing;
    // Kilit kaybi: diske yazilamaz, bellekte kalir
    canWrite = false;
    assert.equal(await db.unloadIdle(later()), 0, 'kilit kaybinda cikmaz');
    canWrite = true;
    // Tasima (arsiv) basladiysa cikmaz
    const archiving = db.archive(sid);
    assert.equal(await db.unloadIdle(later()), 0, 'tasima suruyor');
    await archiving;
    assert.equal(db.get(sid), null);
    assert.deepEqual(db.idleStats(), { loaded: 0, unloaded: 0 });
  });
});

test('aksam-sunucu: son hal diske yazilamazsa komite bellekte kalir; yazim duzelince cikar ve icerik ayni', async () => {
  let failWrite = false;
  await withDb({ faults: { sessionWrite: () => { if (failWrite) throw new Error('disk dolu (benzetim)'); } } }, async ({ db, sid }) => {
    const s = db.get(sid);
    s.items[0].title = 'Kaydedilmemiş değişiklik';
    failWrite = true;
    assert.equal(await db.unloadIdle(later()), 0, 'yazim dustu, bellekte kaldi');
    assert.equal(db.get(sid), s);
    failWrite = false;
    assert.equal(await db.unloadIdle(later()), 1);
    db.get(sid);
    assertSame(db, sid, s);
    assert.equal(db.get(sid).items[0].title, 'Kaydedilmemiş değişiklik', 'son hal diskten geldi');
  });
});

test('aksam-sunucu: yaris: cikarma yazimi surerken gelen erisim ya da degisiklik cikarmayi iptal eder', async () => {
  await withDb({}, async ({ db, sid, code, token }) => {
    const s = db.get(sid);
    // Kodla arama (giris basladi): yazim beklenirken
    let p = db.unloadIdle(later());
    assert.equal(db.getByCode(code), s);
    assert.equal(await p, 0, 'erisim cikarmayi iptal etti');
    assert.equal(db.get(sid), s);
    // Jeton cozumu
    p = db.unloadIdle(later());
    assert.equal(db.resolveToken(token).session, s);
    assert.equal(await p, 0);
    // Degisiklik (op sonrasi kayit)
    p = db.unloadIdle(later());
    s.rev++;
    db.save(sid);
    assert.equal(await p, 0, 'yeni kayit cikarmayi iptal etti');
    await db.flush();
    // Ayni anda iki tarama: tek cikarma
    const [n1, n2] = await Promise.all([db.unloadIdle(later()), db.unloadIdle(later())]);
    assert.deepEqual([n1, n2], [1, 1], 'ikinci cagri ayni taramayi bekler');
    assert.deepEqual(db.idleStats(), { loaded: 0, unloaded: 1 });
    // Cikarma bittikten hemen sonra erisim: yeniden yuklenir, icerik ayni
    db.get(sid);
    assertSame(db, sid, s);
  });
});

test('aksam-sunucu: dosya okunamazsa hafif kayit kalir; bozuksa acilistaki gibi kenara alinip yedekten kurulur', async () => {
  await withDb({}, async ({ db, sid, code, token, dataDir }) => {
    const before = db.get(sid);
    assert.equal(await db.unloadIdle(later()), 1);
    const file = path.join(dataDir, 'sessions', `${sid}.json`);
    const aside = `${file}.test-kenar`;
    // Okunamayan dosya: komite cikarilmis kalir, hicbir sey tasinmaz ya da silinmez
    fs.renameSync(file, aside);
    assert.equal(db.getByCode(code), null);
    assert.equal(db.resolveToken(token), null);
    assert.deepEqual(db.idleStats(), { loaded: 0, unloaded: 1 });
    assert.equal(db.count(), 1);
    fs.renameSync(aside, file);
    db.get(sid);
    assertSame(db, sid, before);
    assert.equal(db.resolveToken(token).session.id, sid);

    // Bozuk dosya: acilis yolu (recover) en yeni otomatik yedekten kurar; bozuk dosya silinmez
    const backupDir = path.join(dataDir, 'backups', sid);
    fs.mkdirSync(backupDir, { recursive: true });
    const doc = {
      format: 'zorby-map-backup', version: 1, createdAt: Date.now(), itemCount: before.items.length, rev: before.rev, sessionId: sid,
      session: { name: before.name, nameEn: before.nameEn, code: before.code, createdAt: before.createdAt, settings: before.settings, profiles: before.profiles, groups: before.groups, snapshots: [], intelSalt: before.intelSalt },
      data: { layers: before.layers, items: before.items, countries: {}, palette: [], factions: [], relations: {}, unitTypes: [], battles: [], balance: null },
    };
    fs.writeFileSync(path.join(backupDir, '20261109-120000-000.json'), JSON.stringify(doc));
    assert.equal(await db.unloadIdle(later(4 * IDLE)), 1);
    fs.writeFileSync(file, '{ bozuk');
    const back = db.getByCode(code);
    assert.ok(back, 'yedekten kuruldu');
    assert.equal(back.items.length, 3);
    assert.equal(back.code, code, 'katilim kodu korunur');
    assert.ok(db.recovery(sid), 'Kriz Masasina kurtarma bildirimi');
    assert.ok(fs.readdirSync(path.join(dataDir, 'sessions')).some((n) => n.startsWith(`${sid}.json.bozuk-`)), 'bozuk dosya kenarda');
  });
});

// ================================================================ tavan ve yeniden baslatma

test('aksam-sunucu: oturum tavani bellekteki + cikarilmis komiteleri sayar', async () => {
  await withServer({ limits: { maxSessions: 2 } }, async (api) => {
    const { db } = api.srv;
    await fill(api, 'Bir');
    await fill(api, 'İki');
    assert.equal(await db.unloadIdle(later()), 2);
    assert.deepEqual(db.idleStats(), { loaded: 0, unloaded: 2 });
    assert.equal(db.count(), 2);
    const third = await api.http('POST', '/api/sessions', { name: 'Üç', adminUsername: 'masa', adminPassword: ADMIN_PW });
    assert.equal(third.status, 507, third.text);
    assert.match(third.data.error, /oturum sınırına/);
    const info = await api.http('GET', '/api/info');
    assert.equal(info.data.sessionCount, 2, 'yerel bilgi ucunda toplam');
  });
});

test('aksam-sunucu: cikarilmis komite sunucu yeniden baslayinca diskten acilir; icerik ve jetonlar ayni', async () => {
  const dataDir = tmp();
  let before;
  let a;
  try {
    await withServer({ dataDir, keepDir: true }, async (api) => {
      a = await fill(api);
      before = await unload(api, a.sid);
    });
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const { db } = api.srv;
      assert.deepEqual(db.idleStats(), { loaded: 1, unloaded: 0 }, 'acilista yuklendi');
      assert.deepStrictEqual(db.get(a.sid), before);
      assert.equal((await api.http('GET', '/api/auth/check', undefined, { token: a.delegeToken })).status, 200);
      const del = await api.connect(a.delegeToken);
      assert.equal(del.state().items.length, 5);
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ================================================================ aksam birlesmesi: kollarin kesisimi

test('aksam birlesmesi: bulten, yarali kaydi ve yeni denge anahtarlari olan komite cikip birebir geri yuklenir; delege yalniz gordugu bulteni alir', async () => {
  await withServer({}, async (api) => {
    const { db } = api.srv;
    const a = await fill(api);
    const admin = await api.connect(a.adminToken);
    const s0 = db.get(a.sid);
    const item = s0.items.find((x) => x.type === 'marker');
    const typeId = s0.unitTypes[0].id;
    await admin.ok('bulletin:add', { text: 'Limanda patlama', visibility: { mode: 'public' } });
    await admin.ok('bulletin:add', { text: 'Yalniz masa', visibility: { mode: 'admin' } });
    await admin.ok('item:update', { id: item.id, patch: { recovering: [{ typeId, count: 3 }] } });
    await admin.ok('session:balance', { patch: { airSuperiority: 1, woundedReturn: 0.5 } });
    await api.drop(admin, a.sid);
    await db.flush();
    const s1 = db.get(a.sid);
    assert.equal(s1.bulletins.length, 2);
    assert.deepEqual(s1.items.find((x) => x.id === item.id).recovering, [{ typeId, count: 3 }]);

    const before = await unload(api, a.sid);
    const del = await api.connect(a.delegeToken);
    assertSame(db, a.sid, before);
    const st = del.state();
    assert.deepEqual(st.bulletins.map((b) => b.text), ['Limanda patlama'], 'delege yalniz herkese acik bulteni gorur');
    assert.equal('visibility' in st.bulletins[0], false);
    assert.equal(st.items.some((x) => 'recovering' in x), false, 'recovering delegeye gitmez');
    await api.drop(del, a.sid);
  });
});
