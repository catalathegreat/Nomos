// SPEC-v13 bolum 2.1 (sunucu kolu) regresyon testleri. Kurgusal Model BM kriz haritasi ve masa oyunu: birlik puanlarini
// kullanici yazar, gercek dunya silah verisi yoktur. Zararsiz bir oyun aracinin kendi kalite denetiminde bulunan
// kusurlarin (docs/denetim/analiz-2026-11-15b/) duzeltme testleri. Her test analizcinin ozgun senaryosunu kurar.
// Canli sunucular os.tmpdir() altinda, 127.0.0.1 port 0'da acilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { io as ioc } from 'socket.io-client';
import { startServer, createShutdown, forwardedHttps, HSTS_VALUE } from '../../server/index.js';
import { createDb, renameWithRetry } from '../../server/db.js';
import { createRoundStore } from '../../server/snapshots.js';
import { lanUrls } from '../../server/routes.js';
import { socketCapsFromEnv, socketLimitError, SOCKETS_PER_TOKEN, SOCKETS_PER_PROFILE, SOCKETS_PER_IP } from '../../server/realtime.js';
import { makeProfile, newSessionData } from '../../server/ops.js';
import { registerHooks } from 'node:module';

// Istemci modulleri tarayici icin yazilmis ('/shared/...' yolu): gece-istemci.test.js ile ayni cozumleme kancasi.
// Istemci testleri dosyanin sonunda ve modulleri kendi icinde yukler (soket testleri bittikten sonra window kurulur).
const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
async function clientModules() {
  if (!globalThis.window) globalThis.window = globalThis;
  const [shell, store, api] = await Promise.all([import('../../public/js/shell.js'), import('../../public/js/store.js'), import('../../public/js/api.js')]);
  return { saveStatusKind: shell.saveStatusKind, isMetaPatch: store.isMetaPatch, socketLimitWait: api.socketLimitWait };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const src = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), `nomos-v13-${p}-`));
const PUBLIC_VIS = { mode: 'public' };
const until = async (fn, ms = 5000, step = 20) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(step);
  }
  return false;
};

// Diskteki oturum dosyasi icin en kucuk gecerli oturum
function sessionDoc(id, extra = {}) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' });
  const s = newSessionData({ name: 'Test', admin });
  return { ...s, id, code: 'ABC123', ...extra };
}

async function withServer(opts, fn) {
  const dataDir = tmp('srv');
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, ...opts });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    srv,
    base,
    dataDir,
    async http(method, url, body, headers = {}) {
      const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
    },
    // Soket: { sock, state, msgs, op } ya da hata (connect_error)
    connect(token, { extra = {} } = {}) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true, ...extra });
        const c = { sock, msgs: [] };
        sock.onAny((event, data) => c.msgs.push({ event, data }));
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        c.opOk = async (kind, payload) => {
          const r = await c.op(kind, payload);
          assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
          return r.data;
        };
        c.patches = () => c.msgs.filter((m) => m.event === 'patch').map((m) => m.data);
        sock.once('state', (st) => { c.state = st; resolve(c); });
        sock.once('connect_error', (e) => { sock.close(); reject(e); });
        socks.push(sock);
      });
    },
    async committee() {
      const created = await api.http('POST', '/api/sessions', { name: 'V13', adminUsername: 'masa', adminPassword: 'gizli-sifre-1' });
      assert.equal(created.status, 201);
      return created.data;
    },
    async login(code, username, password) {
      const r = await api.http('POST', '/api/login', { code, username, password });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      return r.data.token;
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

const epermError = () => Object.assign(new Error('EPERM: operation not permitted, rename (test)'), { code: 'EPERM' });

// ================================================================ I-2: yazim kuyrugu birlesir, dusen yazim yeniden denenir

test('I-2: disk yavas duserken 10 degisiklik tek bekleyen yazimda birlesir; disk duzelince son hal bir kez yazilir', async () => {
  const dir = tmp('i2');
  let broken = true;
  let attempts = 0;
  const db = createDb(dir, {
    saveDelayMs: 20,
    retryDelaysMs: [60, 60, 60],
    faults: { sessionWrite: async () => { attempts++; if (broken) { await sleep(150); throw epermError(); } } },
  });
  const errs = [];
  const oe = console.error;
  console.error = (...a) => errs.push(a.join(' '));
  try {
    db.load();
    const s = sessionDoc('s_kuyruk01');
    db.add(s);
    await sleep(250); // ilk yazim (bozuk) dustu
    let saved = 0;
    db.onSaved(() => { saved++; });
    for (let i = 0; i < 10; i++) {
      s.layers = [...s.layers, { id: `l_${i}`, name: `Hata-${i}` }];
      db.save(s.id);
      await sleep(40);
    }
    const whileBroken = attempts;
    // 10 degisiklik x 40 ms = 400 ms; her deneme 150 ms + 60 ms bekleme: en cok ~4 deneme, op basina bir yazim degil
    assert.ok(whileBroken <= 6, `bozuk diskte deneme sayisi sinirli: ${whileBroken}`);
    broken = false;
    // yeni save() olmadan: yeniden deneme son hali yazar
    assert.ok(await until(() => saved > 0, 3000), 'disk duzelince kendiliginden yazildi');
    await sleep(300);
    assert.equal(saved, 1, 'son hal tek kez yazildi');
    const disk = JSON.parse(fs.readFileSync(path.join(dir, 'sessions', `${s.id}.json`), 'utf8'));
    assert.equal(disk.layers.at(-1).name, 'Hata-9');
    assert.equal(db.saveError(s.id), null);
    assert.equal(db.writeFailures(), 0);
  } finally {
    console.error = oe;
    await db.flush({ final: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('I-2: yavas (basarili) diskte yazim surerken gelen degisiklikler tek bekleyen yazimda birlesir', async () => {
  const dir = tmp('i2y');
  let slow = false;
  const db = createDb(dir, { saveDelayMs: 20, faults: { sessionWrite: async () => { if (slow) await sleep(200); } } });
  try {
    db.load();
    const s = sessionDoc('s_yavas0001');
    db.add(s);
    await db.flush();
    let saved = 0;
    db.onSaved(() => { saved++; });
    slow = true;
    for (let i = 0; i < 10; i++) { s.name = `Y${i}`; db.save(s.id); await sleep(40); }
    await db.flush();
    // 10 degisiklik x 40 ms, her yazim 200 ms: suren + en cok bir bekleyen; eskiden 10 yazim zincire eklenirdi
    assert.ok(saved <= 4, `yazim sayisi: ${saved}`);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'sessions', `${s.id}.json`), 'utf8')).name, 'Y9');
  } finally {
    await db.flush({ final: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('I-1/I-2: kayit hatasi dinleyicisi ilk dususte bir kez { since, lastSavedAt }, duzelince null alir; deneme araliklari artar', async () => {
  const dir = tmp('i1');
  let broken = false;
  const times = [];
  const db = createDb(dir, {
    saveDelayMs: 10,
    retryDelaysMs: [40, 80, 160],
    faults: { sessionWrite: () => { if (broken) { times.push(Date.now()); throw epermError(); } } },
  });
  const oe = console.error;
  console.error = () => {};
  try {
    db.load();
    const s = sessionDoc('s_hata0001');
    db.add(s);
    await db.flush();
    const lastGood = s.savedAt;
    assert.ok(lastGood > 0);
    const events = [];
    db.onSaveError((id, info) => events.push({ id, info }));
    broken = true;
    s.name = 'Değişti';
    db.save(s.id);
    assert.ok(await until(() => times.length >= 4, 2000), 'yeniden deneniyor');
    assert.equal(events.length, 1, 'ilk dususte bir kez');
    assert.equal(events[0].info.lastSavedAt, lastGood);
    assert.ok(events[0].info.since >= lastGood);
    assert.deepEqual(db.saveError(s.id), events[0].info);
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    assert.ok(gaps[0] >= 35 && gaps[1] >= 75 && gaps[2] >= 150, `artan aralik: ${gaps}`);
    // yazim dustugu surece yeni degisiklik yeniden deneme zamanlayicisini bozmaz (op basina yazim yok)
    const before = times.length;
    for (let i = 0; i < 5; i++) { db.save(s.id); await sleep(30); }
    assert.ok(times.length - before <= 2, `degisiklik basina deneme yok: ${times.length - before}`);
    broken = false;
    assert.ok(await until(() => events.length === 2, 2000), 'duzelince null');
    assert.equal(events[1].info, null);
    assert.equal(db.saveError(s.id), null);
    // oturum dosyasina saveError yazilmaz
    assert.equal(fs.readFileSync(path.join(dir, 'sessions', `${s.id}.json`), 'utf8').includes('saveError'), false);
  } finally {
    console.error = oe;
    await db.flush({ final: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('I-2: kapanista (flush final) dusen disk bekleme sinirini asmaz ve yazilmamis komite sayisini doner', async () => {
  const dir = tmp('i2f');
  let broken = false;
  const db = createDb(dir, {
    saveDelayMs: 10,
    retryDelaysMs: [30],
    faults: { sessionWrite: async () => { if (broken) { await sleep(700); throw epermError(); } } },
  });
  const oe = console.error;
  console.error = () => {};
  try {
    db.load();
    const s = sessionDoc('s_kapanis1');
    db.add(s);
    await db.flush();
    broken = true;
    for (let i = 0; i < 8; i++) { s.name = `N${i}`; db.save(s.id); await sleep(15); }
    const t0 = Date.now();
    const unsaved = await db.flush({ final: true, timeoutMs: 300 });
    const ms = Date.now() - t0;
    assert.ok(ms < 600, `flush sinirda bitti: ${ms} ms`);
    assert.equal(unsaved, 1);
    // kapanistan sonra yeni zamanlayici kurulmaz
    await sleep(1600);
    broken = false;
    db.save(s.id);
    await sleep(100);
    assert.notEqual(JSON.parse(fs.readFileSync(path.join(dir, 'sessions', `${s.id}.json`), 'utf8')).name, 'N7');
  } finally {
    console.error = oe;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ================================================================ I-1: Kriz Masasi yazim hatasini gorur (canli)

test('I-1: yazim dusunce yalniz Kriz Masasi saveError yamasi alir; delege ve gozlemci almaz; sonradan baglanan Kriz Masasi tam durumda alir; duzelince null', async () => {
  let broken = false;
  const oe = console.error;
  console.error = () => {};
  try {
    await withServer({ dbOptions: { saveDelayMs: 10, retryDelaysMs: [80], faults: { sessionWrite: () => { if (broken) throw epermError(); } } } }, async (api) => {
      const c = await api.committee();
      const A = await api.connect(c.token);
      await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: false });
      await A.opOk('profile:create', { username: 'gozl', password: 'pw-gozl', role: 'observer' });
      const D = await api.connect(await api.login(c.code, 'dela', 'pw-dela'));
      const O = await api.connect(await api.login(c.code, 'gozl', 'pw-gozl'));
      await api.srv.db.flush();
      const lastGood = api.srv.db.get(c.sessionId).savedAt;
      broken = true;
      await A.opOk('layer:create', { layer: { name: 'Hata-0', visibility: PUBLIC_VIS } });
      assert.ok(await until(() => A.patches().some((p) => p.session && p.session.saveError)), 'Kriz Masasi yama aldi');
      const pe = A.patches().find((p) => p.session && p.session.saveError);
      assert.deepEqual(Object.keys(pe), ['session']);
      assert.deepEqual(Object.keys(pe.session), ['saveError']);
      assert.equal(pe.session.saveError.lastSavedAt, lastGood);
      assert.ok(Number.isFinite(pe.session.saveError.since));
      // sonradan baglanan Kriz Masasi tam durumda alir; delege ve gozlemcinin hicbir mesajinda yok
      const A2 = await api.connect(await api.login(c.code, 'masa', 'gizli-sifre-1'));
      assert.equal(A2.state.session.saveError.lastSavedAt, lastGood);
      const D2 = await api.connect(await api.login(c.code, 'dela', 'pw-dela'));
      assert.equal('saveError' in D2.state.session, false);
      for (const x of [D, O, D2]) assert.equal(JSON.stringify(x.msgs).includes('saveError'), false);
      broken = false;
      assert.ok(await until(() => A.patches().some((p) => p.session && p.session.saveError === null), 3000), 'duzelince null');
      assert.ok(A.patches().some((p) => p.session && p.session.savedAt > lastGood), 'yeni kayit saati');
      const file = path.join(api.dataDir, 'sessions', `${c.sessionId}.json`);
      const disk = fs.readFileSync(file, 'utf8');
      assert.equal(disk.includes('Hata-0'), true, 'son hal diskte');
      assert.equal(disk.includes('saveError'), false, 'alan dosyaya yazilmaz');
      for (const x of [D, O, D2]) assert.equal(JSON.stringify(x.msgs).includes('saveError'), false);
    });
  } finally {
    console.error = oe;
  }
});

// ================================================================ I-4: .bak kurtarma ve son care yolu

test('I-4: bozuk oturum dosyasi, yedekten yeni ve gecerli .bak varsa ondan kurulur, konsola yazilir; basarili yazimdan sonra .bak silinir', async () => {
  const dir = tmp('i4');
  const id = 's_bakkurt01';
  const sessions = path.join(dir, 'sessions');
  fs.mkdirSync(sessions, { recursive: true });
  const t0 = Date.now() - 20 * 60 * 1000;
  // otomatik yedek: yalniz "Yedekte-var"
  const bdir = path.join(dir, 'backups', id);
  fs.mkdirSync(bdir, { recursive: true });
  const base = sessionDoc(id, { layers: [{ id: 'l_a', name: 'Yedekte-var', order: 0, visibility: PUBLIC_VIS }] });
  fs.writeFileSync(path.join(bdir, '20261115-100000-000.json'), JSON.stringify({
    format: 'zorby-map-backup', sessionId: id, createdAt: t0, rev: 1,
    session: { name: base.name, code: base.code, profiles: base.profiles, settings: base.settings },
    data: { layers: base.layers, items: [], countries: {} },
  }));
  // .bak: Sonra-1..3 (yedekten 10 dakika yeni)
  const bak = sessionDoc(id, { savedAt: t0 + 10 * 60 * 1000, layers: ['Yedekte-var', 'Sonra-1', 'Sonra-2', 'Sonra-3'].map((n, i) => ({ id: `l_${i}`, name: n, order: i, visibility: PUBLIC_VIS })) });
  fs.writeFileSync(path.join(sessions, `${id}.json.bak`), JSON.stringify(bak));
  // ana dosya yarida kesilmis
  fs.writeFileSync(path.join(sessions, `${id}.json`), JSON.stringify(bak).slice(0, 200));
  const logs = [];
  const oe = console.error;
  const ow = console.warn;
  console.error = (...a) => logs.push(a.join(' '));
  console.warn = () => {};
  const db = createDb(dir);
  try {
    db.load();
    const s = db.get(id);
    assert.ok(s, 'kuruldu');
    assert.deepEqual(s.layers.map((l) => l.name), ['Yedekte-var', 'Sonra-1', 'Sonra-2', 'Sonra-3']);
    assert.ok(logs.some((l) => l.includes('.bak')), 'konsol .bak dosyasindan soz eder');
    assert.equal(db.recovery(id).code, 'sessionRecovered');
    assert.equal(db.recovery(id).source, 'bak');
    await db.flush();
    assert.ok(await until(() => !fs.existsSync(path.join(sessions, `${id}.json.bak`)), 2000), 'basarili yazimdan sonra .bak silindi');
    const disk = JSON.parse(fs.readFileSync(path.join(sessions, `${id}.json`), 'utf8'));
    assert.equal(disk.layers.length, 4);
  } finally {
    console.error = oe;
    console.warn = ow;
    await db.flush({ final: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('I-4: .bak otomatik yedekten eskiyse ya da baska komitenin ise kullanilmaz (yedek esas)', async () => {
  const dir = tmp('i4b');
  const id = 's_bakeski01';
  const sessions = path.join(dir, 'sessions');
  fs.mkdirSync(sessions, { recursive: true });
  const now = Date.now();
  const bdir = path.join(dir, 'backups', id);
  fs.mkdirSync(bdir, { recursive: true });
  const base = sessionDoc(id, { layers: [{ id: 'l_y', name: 'Yeni-yedek', order: 0, visibility: PUBLIC_VIS }] });
  fs.writeFileSync(path.join(bdir, '20261115-120000-000.json'), JSON.stringify({
    format: 'zorby-map-backup', sessionId: id, createdAt: now - 60 * 1000, rev: 1,
    session: { name: base.name, code: base.code, profiles: base.profiles, settings: base.settings },
    data: { layers: base.layers, items: [], countries: {} },
  }));
  fs.writeFileSync(path.join(sessions, `${id}.json.bak`), JSON.stringify(sessionDoc(id, { savedAt: now - 3600 * 1000, layers: [{ id: 'l_e', name: 'Eski-bak', order: 0 }] })));
  fs.writeFileSync(path.join(sessions, `${id}.json`), '{ yarim');
  const oe = console.error;
  const ow = console.warn;
  console.error = () => {};
  console.warn = () => {};
  const db = createDb(dir);
  try {
    db.load();
    assert.deepEqual(db.get(id).layers.map((l) => l.name), ['Yeni-yedek']);
    assert.notEqual(db.recovery(id).source, 'bak');
  } finally {
    console.error = oe;
    console.warn = ow;
    await db.flush({ final: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('I-4: son care yolu ana dosyanin ustune dogrudan kopyalamaz; tasima tutmazsa hata firlar, ana dosya ve .bak dokunulmaz', { timeout: 30000 }, async () => {
  const dir = tmp('i4c');
  const file = path.join(dir, 'ana.json');
  const tmpf = path.join(dir, 'ana.json.tmp');
  fs.writeFileSync(file, '{"eski":true}');
  fs.writeFileSync(tmpf, '{"yeni":true}');
  fs.chmodSync(file, 0o444); // Windows: salt okunur ozniteligi (rename ve kopya EPERM)
  try {
    if (process.platform === 'win32') {
      await assert.rejects(renameWithRetry(tmpf, file));
      assert.equal(fs.readFileSync(file, 'utf8'), '{"eski":true}');
      assert.equal(fs.existsSync(`${file}.bak`), false, 'son care .bak kopyasi birakmaz');
      assert.equal(fs.existsSync(`${tmpf}.2`), false, 'ikinci gecici dosya temizlendi');
    }
    // kaynak: dogrudan kopya yok, ikinci gecici ad + rename var (db.js ve snapshots.js)
    for (const rel of ['server/db.js', 'server/snapshots.js']) {
      const code = src(rel);
      assert.equal(/copyFile(Sync)?\(tmp, file\)/.test(code), false, `${rel}: ana dosyanin ustune dogrudan kopya yok`);
      assert.ok(/copyFile(Sync)?\(tmp, second\)/.test(code), `${rel}: ikinci gecici ada kopya`);
    }
  } finally {
    fs.chmodSync(file, 0o666);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('I-4: kriz turu dosyasi bozuksa .bak kopyasi okunur; basarili yazim ve silme .bak birakmaz', async () => {
  const dir = tmp('i4r');
  const rounds = createRoundStore(dir);
  const sid = 's_turbak001';
  const ow = console.warn;
  console.warn = () => {};
  try {
    await rounds.write(sid, { id: 'n_tur00001', name: 'Tur', data: { items: [{ id: 'x' }] } });
    const file = rounds.fileOf(sid, 'n_tur00001');
    fs.copyFileSync(file, `${file}.bak`);
    fs.writeFileSync(file, '{ yarim');
    assert.equal((await rounds.read(sid, 'n_tur00001')).data.items[0].id, 'x');
    assert.equal(rounds.readSync(sid, 'n_tur00001').data.items[0].id, 'x');
    await rounds.write(sid, { id: 'n_tur00001', name: 'Tur 2', data: { items: [] } });
    assert.equal(fs.existsSync(`${file}.bak`), false);
    fs.copyFileSync(file, `${file}.bak`);
    await rounds.remove(sid, 'n_tur00001');
    assert.equal(await rounds.read(sid, 'n_tur00001'), null, 'silinen tur .bak ile geri gelmez');
  } finally {
    console.warn = ow;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ================================================================ I-7: ikinci sinyal kaydi kesmez

test('I-7: kapanis surerken ikinci sinyal kaydi kesmez ("Kaydediliyor, bekleyin"), ucuncu sinyal 1 koduyla zorla cikar', { timeout: 15000 }, async () => {
  const logs = [];
  const exits = [];
  let release;
  const srv = { close: () => new Promise((r) => { release = r; }) };
  const stop = createShutdown(srv, { exit: (c) => exits.push(c), log: (m) => logs.push(m), warn: (m) => logs.push(m), timeoutMs: 5000 });
  const first = stop('SIGINT');
  await stop('SIGINT');
  assert.deepEqual(exits, [], 'ikinci sinyal cikmadi');
  assert.ok(logs.some((l) => l.includes('Kaydediliyor, lütfen bekleyin') && l.includes('Saving, please wait')));
  release({ unsaved: 0 });
  await first;
  assert.deepEqual(exits, [0], 'kayit bitince 0');

  // ucuncu sinyal: zorla, 1 koduyla; kapanis sonra bitse de ikinci kez cikilmaz
  const exits2 = [];
  let release2;
  const stop2 = createShutdown({ close: () => new Promise((r) => { release2 = r; }) }, { exit: (c) => exits2.push(c), log: () => {}, warn: () => {}, timeoutMs: 5000 });
  const p = stop2('SIGINT');
  await stop2('SIGINT');
  await stop2('SIGINT');
  assert.deepEqual(exits2, [1]);
  release2({ unsaved: 0 });
  await p;
  assert.deepEqual(exits2, [1]);

  // diske yazilamadan kapanis: 1 koduyla ve iki dilli neden
  const exits3 = [];
  const logs3 = [];
  await createShutdown({ close: async () => ({ unsaved: 1 }) }, { exit: (c) => exits3.push(c), log: () => {}, warn: (m) => logs3.push(m), timeoutMs: 5000 })('SIGTERM');
  assert.deepEqual(exits3, [1]);
  assert.ok(logs3.some((l) => l.includes('Diske yazılamadı') && l.includes('Could not write to disk')));
});

test('I-7: srv.close ikinci cagride ilkini bekler (eskiden hemen donup sureci kayit bitmeden kapatiyordu)', { timeout: 30000 }, async () => {
  await withServer({ dbOptions: { saveDelayMs: 10, faults: { sessionWrite: () => sleep(200) } } }, async (api) => {
    const c = await api.committee();
    const A = await api.connect(c.token);
    await A.opOk('layer:create', { layer: { name: 'Son-katman', visibility: PUBLIC_VIS } });
    const p1 = api.srv.close();
    const t0 = Date.now();
    const r2 = await api.srv.close();
    assert.ok(Date.now() - t0 >= 100, 'ikinci cagri kaydi bekledi');
    assert.deepEqual(r2, await p1);
    assert.equal(r2.unsaved, 0);
    const disk = fs.readFileSync(path.join(api.dataDir, 'sessions', `${c.sessionId}.json`), 'utf8');
    assert.ok(disk.includes('Son-katman'));
  });
});

// ================================================================ G-1 / I-3: soket tavani

test('G-1: varsayilan tavanlar 6/sinirsiz/ag toplami (14 Ara 2026: tarafa kisi siniri yok); ortam degiskenleri; ret metni "auth" tasimaz ve iki dilli', () => {
  assert.deepEqual([SOCKETS_PER_TOKEN, SOCKETS_PER_PROFILE, SOCKETS_PER_IP], [6, Infinity, 300]);
  // kod-soket duzeltme 1. gecis (S-1): perIpTotal yigin butcesinden turer, test/kod-soket-duzeltme.test.js sinar
  const three = (c) => ({ perToken: c.perToken, perProfile: c.perProfile, perIp: c.perIp });
  const net = socketCapsFromEnv({}).perIpTotal;
  assert.ok(net >= 300, String(net));
  assert.deepEqual(three(socketCapsFromEnv({})), { perToken: 6, perProfile: Infinity, perIp: net });
  assert.deepEqual(three(socketCapsFromEnv({ NOMOS_SOCKETS_PER_TOKEN: '3', NOMOS_SOCKETS_PER_PROFILE: '20', NOMOS_SOCKETS_PER_IP: '50' })), { perToken: 3, perProfile: 20, perIp: 50 });
  assert.deepEqual(three(socketCapsFromEnv({ NOMOS_SOCKETS_PER_TOKEN: '0', NOMOS_SOCKETS_PER_PROFILE: 'x', NOMOS_SOCKETS_PER_IP: '-2' })), { perToken: 6, perProfile: Infinity, perIp: net });
  for (const scope of ['token', 'profile', 'ip']) {
    const e = socketLimitError(scope, 5);
    assert.equal(/auth/i.test(e.message), false, scope);
    assert.equal(e.data.code, 'socketLimit');
    assert.ok(e.data.error && e.data.errorEn && e.data.error !== e.data.errorEn);
  }
});

test('G-1: ayni jetonla 7. soket iki dilli socketLimit ile reddedilir (oturum kapanmaz); biri kapaninca yeni soket girer', async () => {
  await withServer({}, async (api) => {
    const c = await api.committee();
    const A = await api.connect(c.token);
    await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: false });
    const tk = await api.login(c.code, 'dela', 'pw-dela');
    const six = [];
    for (let i = 0; i < 6; i++) six.push(await api.connect(tk));
    const err = await api.connect(tk).then(() => null, (e) => e);
    assert.ok(err, '7. soket reddedildi');
    assert.equal(err.data.code, 'socketLimit');
    assert.equal(err.data.scope, 'token');
    assert.equal(/auth/i.test(err.message), false, 'istemci oturumu kapatmaz');
    // jeton hala gecerli
    const chk = await api.http('GET', '/api/auth/check', undefined, { Authorization: `Bearer ${tk}` });
    assert.equal(chk.status, 200);
    six[0].sock.disconnect();
    assert.ok(await until(async () => (await api.connect(tk).then((x) => { x.sock.disconnect(); return true; }, () => false))), 'yer acilinca baglanir');
  });
});

test('G-1: profil ve IP tavani (ortam ayariyla kucultulmus); sayac kopan soketleri birakir', async () => {
  await withServer({ socketCaps: { perToken: 6, perProfile: 4, perIp: 7 } }, async (api) => {
    const c = await api.committee();
    const A = await api.connect(c.token);
    await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: false });
    const t1 = await api.login(c.code, 'dela', 'pw-dela');
    const t2 = await api.login(c.code, 'dela', 'pw-dela');
    const t3 = await api.login(c.code, 'dela', 'pw-dela');
    const s = [await api.connect(t1), await api.connect(t1), await api.connect(t2), await api.connect(t2)];
    const e1 = await api.connect(t3).then(() => null, (e) => e);
    assert.equal(e1 && e1.data.scope, 'profile');
    // IP: Kriz Masasi 1 + delege 4 + 2 = 7
    const A2 = await api.connect(c.token);
    const A3 = await api.connect(c.token);
    const e2 = await api.connect(c.token).then(() => null, (e) => e);
    assert.equal(e2 && e2.data.scope, 'ip');
    for (const x of [...s, A2, A3]) x.sock.disconnect();
    assert.ok(await until(() => Object.values(api.srv.realtime.socketCounts()).every((v) => v <= 1)), 'sayaclar birakildi');
    const again = await api.connect(t3);
    assert.ok(again.state);
  });
});

// ================================================================ G-1 / I-3: suzulmus tam durum onbellegi

test('G-1/I-3: onbellek suzmeyi profil basina korur: gizli oge yalniz izinli profile gider; ayni profilin 2. soketi durumu yeniden kurmaz; rev degisince eski kopya gitmez', async () => {
  await withServer({}, async (api) => {
    const c = await api.committee();
    const A = await api.connect(c.token);
    const pa = (await A.opOk('profile:create', { username: 'taraf_a', password: 'pw-a', role: 'delegate', canEdit: false })).profile;
    await A.opOk('profile:create', { username: 'taraf_b', password: 'pw-b', role: 'delegate', canEdit: false });
    const layer = (await A.opOk('layer:create', { layer: { name: 'Açık', visibility: PUBLIC_VIS } })).layer;
    await A.opOk('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Herkese açık', geometry: { type: 'Point', coordinates: [30, 40] } } });
    const secret = (await A.opOk('item:create', { item: { type: 'marker', layerId: layer.id, title: 'GIZLI-A-OGESI', geometry: { type: 'Point', coordinates: [31, 41] }, visibility: { mode: 'custom', allowedProfiles: [pa.id], allowedGroups: [] } } })).item;
    const ta = await api.login(c.code, 'taraf_a', 'pw-a');
    const tb = await api.login(c.code, 'taraf_b', 'pw-b');
    const titles = (st) => st.items.map((i) => i.title).sort();
    const builds0 = api.srv.realtime.stateBuilds();
    // sira karisik: B, A, B, A (onbellek A'nin kopyasini B'ye vermemeli, tersi de)
    const B1 = await api.connect(tb);
    const A1 = await api.connect(ta);
    const B2 = await api.connect(tb);
    const A2 = await api.connect(ta);
    for (const x of [A1, A2]) assert.deepEqual(titles(x.state), ['GIZLI-A-OGESI', 'Herkese açık']);
    for (const x of [B1, B2]) {
      assert.deepEqual(titles(x.state), ['Herkese açık']);
      assert.equal(JSON.stringify(x.state).includes(secret.id), false, 'gizli kimlik B kopyasinda yok');
      assert.equal(x.state.me.username, 'taraf_b');
      assert.deepEqual(x.state.profiles.map((p) => p.username), ['taraf_b']);
    }
    assert.equal(A1.state.me.username, 'taraf_a');
    assert.equal(api.srv.realtime.stateBuilds() - builds0, 2, 'iki profil, iki kurulum (2. soketler onbellekten)');
    for (const x of [A1, A2, B1, B2]) {
      assert.equal('savedAt' in x.state.session, false);
      assert.equal('intelSalt' in x.state.session, false);
      assert.deepEqual(x.state.online, []);
      assert.deepEqual(x.state.log, []);
    }
    // Kriz Masasi ("Gozuyle bak" istemcide): araya giren Kriz Masasi baglantisi delege kopyasini bozmaz, tersi de
    const K = await api.connect(await api.login(c.code, 'masa', 'gizli-sifre-1'));
    assert.deepEqual(titles(K.state), ['GIZLI-A-OGESI', 'Herkese açık']);
    assert.ok(K.state.session.intelSalt && Number.isFinite(K.state.session.savedAt));
    assert.ok(K.state.online.length >= 1, 'Kriz Masasinin cevrimici listesi gonderimde eklenir');
    assert.ok(K.state.profiles.length >= 3 && K.state.log.length > 0);
    const B3 = await api.connect(tb);
    assert.deepEqual(titles(B3.state), ['Herkese açık']);
    assert.deepEqual(B3.state.log, []);
    // rev degisince: eski kopya gitmez
    await A.opOk('item:update', { id: secret.id, patch: { title: 'GIZLI-A-YENI' } });
    const A3 = await api.connect(ta);
    const B4 = await api.connect(tb);
    assert.deepEqual(titles(A3.state), ['GIZLI-A-YENI', 'Herkese açık']);
    assert.deepEqual(titles(B4.state), ['Herkese açık']);
    // profil degisince (B'ye izin verilir): onbellek duser, B gizli ogeyi alir
    await A.opOk('item:update', { id: secret.id, patch: { visibility: { mode: 'public' } } });
    const B5 = await api.connect(tb);
    assert.deepEqual(titles(B5.state), ['GIZLI-A-YENI', 'Herkese açık']);
    // Kriz Masasinin kayit saati onbellekte bayatlamaz: giris rev degistirmeden kaydeder, savedAt ilerler
    await api.srv.db.flush();
    const K2 = await api.connect(await api.login(c.code, 'masa', 'gizli-sifre-1'));
    const kTok = await api.login(c.code, 'masa', 'gizli-sifre-1');
    await sleep(20);
    await api.srv.db.flush();
    const K3 = await api.connect(kTok);
    assert.equal(K3.state.session.rev, K2.state.session.rev, 'rev ayni (onbellek kaydi gecerli)');
    assert.ok(K3.state.session.savedAt > K2.state.session.savedAt);
    assert.equal(K3.state.session.savedAt, api.srv.db.get(c.sessionId).savedAt);
  });
});

test('G-1/I-3: rol degisince (delege -> Kriz Masasi -> delege) onbellek profil imzasiyla duser', async () => {
  await withServer({}, async (api) => {
    const c = await api.committee();
    const A = await api.connect(c.token);
    const p = (await A.opOk('profile:create', { username: 'taraf_c', password: 'pw-c', role: 'delegate', canEdit: false })).profile;
    const layer = (await A.opOk('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    await A.opOk('item:create', { item: { type: 'marker', layerId: layer.id, title: 'MASA-OZEL', geometry: { type: 'Point', coordinates: [30, 40] } } });
    const tc = await api.login(c.code, 'taraf_c', 'pw-c');
    const C1 = await api.connect(tc);
    assert.equal(JSON.stringify(C1.state).includes('MASA-OZEL'), false);
    await A.opOk('profile:update', { id: p.id, patch: { role: 'admin' } });
    const tc2 = await api.login(c.code, 'taraf_c', 'pw-c');
    const C2 = await api.connect(tc2);
    assert.equal(JSON.stringify(C2.state).includes('MASA-OZEL'), true);
    await A.opOk('profile:update', { id: p.id, patch: { role: 'delegate' } });
    const tc3 = await api.login(c.code, 'taraf_c', 'pw-c');
    const C3 = await api.connect(tc3);
    assert.equal(JSON.stringify(C3.state).includes('MASA-OZEL'), false);
  });
});

// ================================================================ G-2: basarili giris sayilir

test('G-2: ayni IP ve hesap icin dakikada basarili giris tavani asilinca iki dilli 429; baska hesap etkilenmez; kurbanin jetonu dusmez', async () => {
  await withServer({ limits: { loginOkPerMinute: 5 } }, async (api) => {
    const c = await api.committee();
    const A = await api.connect(c.token);
    await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: false });
    await A.opOk('profile:create', { username: 'delb', password: 'pw-delb', role: 'delegate', canEdit: false });
    const victim = await api.login(c.code, 'delb', 'pw-delb');
    for (let i = 0; i < 5; i++) await api.login(c.code, 'dela', 'pw-dela');
    const r = await api.http('POST', '/api/login', { code: c.code, username: 'dela', password: 'pw-dela' });
    assert.equal(r.status, 429);
    assert.ok(r.data.error && r.data.errorEn);
    assert.ok(Number(r.headers.get('retry-after')) >= 1);
    // baska hesap ayni IP'den girebilir
    await api.login(c.code, 'delb', 'pw-delb');
    const chk = await api.http('GET', '/api/auth/check', undefined, { Authorization: `Bearer ${victim}` });
    assert.equal(chk.status, 200);
    // ayni anda gelen girisler (16 paralel) tavani asamaz: suren dogrulama da yer tutar
    await A.opOk('profile:create', { username: 'delc', password: 'pw-delc', role: 'delegate', canEdit: false });
    const par = await Promise.all(Array.from({ length: 16 }, () => api.http('POST', '/api/login', { code: c.code, username: 'delc', password: 'pw-delc' })));
    assert.equal(par.filter((x) => x.status === 200).length, 5);
    assert.equal(par.filter((x) => x.status === 429).length, 11);
  });
});

// ================================================================ G-4: reddedilen op soket basina sayilir

test('G-4: ayni profilin birinci soketi 60 gecersiz op gonderse de ikinci soketin gercek islemi kabul edilir; asan soket kendi penceresinde durur', async () => {
  await withServer({}, async (api) => {
    const c = await api.committee();
    const A = await api.connect(c.token);
    await A.opOk('profile:create', { username: 'savunma_bakani', password: 'pw-sav', role: 'delegate', canEdit: true });
    const layer = (await A.opOk('layer:create', { layer: { name: 'Açık', visibility: PUBLIC_VIS } })).layer;
    const tk = await api.login(c.code, 'savunma_bakani', 'pw-sav');
    const S1 = await api.connect(tk);
    const S2 = await api.connect(tk);
    const rr = [];
    for (let i = 0; i < 60; i++) rr.push(await S1.op('faction:create', { faction: { name: `F${i}` } }));
    assert.equal(rr.every((r) => !r.ok), true);
    assert.ok(rr.slice(30).every((r) => /geçersiz işlem/.test(r.error) && /invalid actions/.test(r.errorEn)), 'soket kendi penceresinde durdu');
    const ok = await S2.op('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Gerçek', geometry: { type: 'Point', coordinates: [30, 40] } } });
    assert.equal(ok.ok, true, `${ok.error}`);
    // kabul edilen op'larin profil sayaci aynen: 50 kabul, 51. reddedilir
    let accepted = 1;
    let last;
    for (let i = 0; i < 55; i++) {
      last = await S2.op('item:create', { item: { type: 'marker', layerId: layer.id, title: `K${i}`, geometry: { type: 'Point', coordinates: [30, 40] } } });
      if (!last.ok) break;
      accepted++;
    }
    assert.equal(accepted, 50);
    assert.match(last.error, /Çok hızlı/);
  });
});

// ================================================================ G-5: HSTS ve baslatici

test('G-5: Strict-Transport-Security yalniz X-Forwarded-Proto: https ile; baslatici NOMOS_CSP verilmemisse 1 yapar, verilmisse dokunmaz', async () => {
  assert.equal(forwardedHttps({ headers: { 'x-forwarded-proto': 'https' } }), true);
  assert.equal(forwardedHttps({ headers: { 'x-forwarded-proto': 'https, http' } }), true);
  assert.equal(forwardedHttps({ headers: { 'x-forwarded-proto': 'http' } }), false);
  assert.equal(forwardedHttps({ headers: {} }), false);
  await withServer({}, async (api) => {
    const plain = await fetch(`${api.base}/api/health`);
    assert.equal(plain.headers.get('strict-transport-security'), null);
    const viaTunnel = await fetch(`${api.base}/api/health`, { headers: { 'X-Forwarded-Proto': 'https' } });
    assert.equal(viaTunnel.headers.get('strict-transport-security'), HSTS_VALUE);
  });
  const code = src('tools/baslat.mjs');
  assert.match(code, /if \(String\(process\.env\.NOMOS_CSP \?\? ''\)\.trim\(\) === ''\) process\.env\.NOMOS_CSP = '1';/);
  // node server/index.js varsayilani degismez
  assert.match(src('server/index.js'), /csp = envOn\(process\.env\.NOMOS_CSP\)/);
});

// ================================================================ G-6: /api/info yerel ag adresi

function rawGet(port, pathname, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, headers }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve(JSON.parse(body)));
    });
    req.on('error', reject);
    req.end();
  });
}

test('G-6: /api/info yerel ag adreslerini yalniz yerel istege verir (tunel basligi tasiyan istek bos liste alir)', async () => {
  await withServer({ host: '0.0.0.0' }, async (api) => {
    const port = api.srv.port;
    const local = await rawGet(port, '/api/info', { Host: `localhost:${port}` });
    assert.deepEqual(local.lan, lanUrls('0.0.0.0', port));
    const remote = await rawGet(port, '/api/info', { Host: 'ornek.trycloudflare.com', 'X-Forwarded-For': '203.0.113.5' });
    assert.deepEqual(remote.lan, []);
    assert.equal('sessionCount' in remote, false);
    const foreignHost = await rawGet(port, '/api/info', { Host: 'ornek.example' });
    assert.deepEqual(foreignHost.lan, []);
  });
});

// ================================================================ istemci: kayit yongasi ve soket tavani

test('I-1 istemci: kayit yongasinin turu diskError (cevrimdisi ve kilit once gelir); saveError yamasi meta sayilir', async () => {
  const { saveStatusKind, isMetaPatch } = await clientModules();
  assert.equal(saveStatusKind({ connected: true, saveError: true }), 'diskError');
  assert.equal(saveStatusKind({ connected: true, saveError: true, saving: true }), 'diskError');
  assert.equal(saveStatusKind({ connected: false, saveError: true }), 'offline');
  assert.equal(saveStatusKind({ connected: true, lockLost: true, saveError: true }), 'lock');
  assert.equal(saveStatusKind({ connected: true }), 'saved');
  assert.equal(isMetaPatch({ session: { saveError: { since: 1, lastSavedAt: 0 } } }), true);
  assert.equal(isMetaPatch({ session: { saveError: null } }), true);
  const main = src('public/js/main-topbar.js');
  assert.ok(main.includes("t('Diske yazılamıyor · son kayıt {time}', 'Cannot write to disk · last saved {time}'"));
  // v13 duzeltme RA-4: durum duyurusu dugmede degil, ayri gorunmez canli bolgede (test/v13-duzeltme.test.js)
  assert.ok(main.includes("el('span#save-live.sr-only', { role: 'status' })"));
});

test('G-1 istemci: socketLimit reddi oturumu kapatmaz, bekleme artar ve 2 dakikayi asmaz', async () => {
  const { socketLimitWait } = await clientModules();
  const mid = () => 0.5;
  assert.equal(socketLimitWait(1, 15000, mid), 15000);
  assert.equal(socketLimitWait(2, 15000, mid), 30000);
  assert.equal(socketLimitWait(3, 15000, mid), 60000);
  assert.equal(socketLimitWait(9, 15000, mid), 120000);
  assert.ok(socketLimitWait(1, 15000, () => 0) >= 12000 && socketLimitWait(1, 15000, () => 0.999) <= 18000);
  const api = src('public/js/api.js');
  const i = api.indexOf("err.data.code === 'socketLimit'");
  const j = api.indexOf('/auth/i.test(err.message)');
  assert.ok(i > 0 && j > i, 'tavan reddi oturum kapatma denetiminden once ele alinir');
});

// ================================================================ I-5: belge

test('I-5 ve G-1 belgesi: kilavuz ve BENİ OKU kurulum anahtarinin yalniz internet adresiyle soruldugunu soyler; yeni ortam degiskenleri tabloda', () => {
  const env = src('docs/tr/ORTAM-DEGISKENLERI.md') + '\n' + src('docs/en/ENVIRONMENT.md');
  const manual = src('docs/tr/KILAVUZ.md') + '\n' + src('docs/en/MANUAL.md');
  const beniPath = new URL('../BENİ OKU.txt', import.meta.url);
  const beni = fs.existsSync(beniPath) ? fs.readFileSync(beniPath, 'utf8') : '';
  for (const v of ['NOMOS_SOCKETS_PER_TOKEN', 'NOMOS_SOCKETS_PER_PROFILE', 'NOMOS_SOCKETS_PER_IP']) {
    assert.equal(env.split(v).length - 1 >= 2, true, `${v} TR ve EN tabloda`);
  }
  assert.ok(manual.includes('İnternet adresi yoksa kurulum anahtarı da yoktur'));
  assert.ok(manual.includes('Without an internet address there is no setup key'));
  if (beni) {
    assert.ok(beni.includes('İnternet adresi yoksa kurulum anahtarı da yoktur'));
    assert.ok(beni.includes('Without an internet address there is no setup key'));
  }
});
