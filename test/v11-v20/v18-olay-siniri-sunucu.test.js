// Nomos: kurgusal Model BM kriz haritasi. SPEC-v18 bolum 4 (K2): olay sikligi siniri GERCEK sunucu ve soketlerle.
// Zararsiz sunucu kodu; "sel" ve "kesme" sunucunun kendini korumasiyla ilgili teknik terimlerdir.
// Sabitleme testi (engine paketinin data alani), ham zm:limit paketleri (K-1), yumusak ve sert kademe, ad alanina
// katilmamis baglanti (U-1), pong govdesi (K-2), Kriz Masasi esigi, tekrar bekletmesi, buyuk alani duzenleyen delege
// (U-10), sinir kapali iken bugunku davranis, acilis uyarilari.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Server } from 'socket.io';
import { io as ioc, Manager } from 'socket.io-client';
import { Decoder } from 'socket.io-parser';
import { startServer, startupWarnings } from '../../server/index.js';
import { SOCKET_TOKEN_PARAM, SOCKET_CONNECT_LIMITED } from '../../server/realtime.js';
import { LIMIT_TEXTS } from '../../server/event-limit.js';
import { kosulBekle } from '../yardimcilar/bekle.js';

const netFetch = globalThis.fetch;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v18-olay-'));
const ADMIN_PW = 'gizli-sifre-18k2';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Kucuk esikler: testler hizli ve kesin (SPEC tablosunun oranlari korunur)
const SMALL = {
  soft: 20, hard: 40, softBytes: 200_000, hardBytes: 400_000,
  adminSoft: 200, adminHard: 400, adminSoftBytes: 2_000_000, adminHardBytes: 4_000_000,
  destroyMs: 50,
};

async function withServer(opts, fn) {
  const dataDir = tmp();
  const lines = [];
  const eventLimits = opts.eventLimits === undefined ? undefined
    : opts.eventLimits && typeof opts.eventLimits === 'object' ? { ...opts.eventLimits, log: (l) => lines.push(l) } : opts.eventLimits;
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, ...opts, eventLimits, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base, srv, lines,
    async http(method, url, body, { token } = {}) {
      const h = { Accept: 'application/json' };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      if (token) h.Authorization = `Bearer ${token}`;
      const res = await netFetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text };
    },
    connect(token, extra = {}) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true, ...extra });
        socks.push(sock);
        const c = { sock, msgs: [], reasons: [] };
        sock.onAny((event, data) => c.msgs.push({ event, data }));
        sock.on('disconnect', (reason) => c.reasons.push(reason));
        // kesilen sokette ack hic gelmez: test asili kalmasin diye zaman asimi ({ code: 'testTimeout' })
        c.op = (kind, payload = {}, ms = 8000) => new Promise((r) => {
          sock.timeout(ms).emit('op', { kind, ...payload }, (err, res) => r(err ? { ok: false, code: 'testTimeout' } : res));
        });
        c.ok = async (kind, payload) => {
          const r = await c.op(kind, payload);
          assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
          return r.data;
        };
        c.notices = () => c.msgs.filter((m) => m.event === 'limit:notice').map((m) => m.data);
        // ham engine.io mesaji: socket.io kodlayicisini atlar (ornek '2["zm:limit"]' -> cerceve '42["zm:limit"]')
        c.raw = (data) => sock.io.engine.send(data);
        sock.once('state', () => resolve(c));
        sock.once('connect_error', reject);
      });
    },
    // Ad alanina HIC katilmayan engine.io baglantisi (U-1)
    bare(token) {
      return new Promise((resolve, reject) => {
        const m = new Manager(base, { query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, autoConnect: false });
        m.open((err) => {
          if (err) { reject(err); return; }
          const eng = m.engine;
          const b = { m, eng, closed: false };
          eng.on('close', () => { b.closed = true; });
          socks.push({ removeAllListeners() {}, disconnect() { try { m.engine && m.engine.close(); } catch { /* kapali */ } } });
          resolve(b);
        });
      });
    },
    async alive() {
      const r = await api.http('GET', '/api/info');
      return r.status === 200;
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

// Komite, Kriz Masasi soketi ve iki delege jetonu
async function setup(api, { canEdit = false } = {}) {
  const created = (await api.http('POST', '/api/sessions', { name: 'Sınır Komitesi', adminUsername: 'masa', adminPassword: ADMIN_PW })).data;
  const A = await api.connect(created.token);
  const layer = (await A.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
  const d1 = (await A.ok('profile:create', { username: 'lubnan', password: 'pw-lubnan', role: 'delegate', canEdit })).profile;
  const d2 = (await A.ok('profile:create', { username: 'israil', password: 'pw-israil', role: 'delegate' })).profile;
  const login = async (u) => (await api.http('POST', '/api/login', { code: created.code, username: u, password: `pw-${u}` })).data.token;
  return { created, A, layer, d1, d2, tD1: await login('lubnan'), tD2: await login('israil'), login };
}

// ---------------------------------------------------------------- sabitleme

test('sabitleme: engine "packet" olayinda data degistirmek socket.io ayristiricisina gecer (kurulu engine.io / socket.io)', async () => {
  // Bu test belgelenmemis bir davranisi tutar (server/event-limit.js basi). engine.io ya da socket.io guncellenip
  // onPacket once emit('packet', p) sonra emit('data', p.data) yapmazsa bu test duser: o zaman etkisizlestirme
  // calismaz, sinir yalniz duraklatma + kesmeye geri doner (tasarim raporu bolum 7).
  const server = http.createServer();
  const io = new Server(server);
  const seen = [];
  io.engine.on('connection', (conn) => {
    conn.on('packet', (p) => {
      if (p.type === 'message' && typeof p.data === 'string' && p.data.startsWith('2["once"')) p.data = '2["sonra",7]';
    });
  });
  io.on('connection', (s) => {
    s.on('once', (...a) => seen.push(['once', ...a]));
    s.on('sonra', (...a) => seen.push(['sonra', ...a]));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const sock = ioc(`http://127.0.0.1:${server.address().port}`, { transports: ['websocket'], reconnection: false, forceNew: true });
  try {
    await new Promise((r, j) => { sock.once('connect', r); sock.once('connect_error', j); });
    sock.emit('once', { buyuk: 'x'.repeat(1000) });
    await kosulBekle(() => seen.length > 0, { ne: 'sabitleme olayi' });
    assert.deepEqual(seen, [['sonra', 7]], 'degistirilen data ayristirildi, ozgun paket isleyiciye ulasmadi');
  } finally {
    sock.disconnect();
    await new Promise((r) => io.close(() => r()));
  }
});

// ---------------------------------------------------------------- K-1: ham zm:limit paketleri

test('K-1: ham 42["zm:limit"], 42["zm:limit",5], 421["zm:limit"] ve onaysiz presence:select seli sunucuyu dusurmez', async () => {
  await withServer({ eventLimits: { ...SMALL, hard: 100000, hardBytes: 1e9 } }, async (api) => {
    const { tD1, A } = await setup(api);
    const D = await api.connect(tD1);
    D.raw('2["zm:limit"]');
    D.raw('2["zm:limit",5]');
    D.raw('2["zm:limit",{"a":1},"x"]');
    D.raw('21["zm:limit"]');
    // ack'siz sel yumusak kademeye girer: etkisizlestirilen paketler ack'siz zm:limit olur
    for (let i = 0; i < 300; i++) D.sock.emit('presence:select', { ids: [`i_${i}`] });
    await kosulBekle(() => D.notices().length === 1, { ne: 'yumusak uyari' });
    assert.equal(await api.alive(), true, 'sunucu ayakta');
    assert.equal(D.sock.connected, true, 'yumusak kademede baglanti acik');
    assert.equal((await A.op('session:info')).ok, true, 'Kriz Masasi islemi calisiyor');
  });
});

test('K-1: istemcinin dogrudan gonderdigi ack\'li zm:limit yalniz rateLimited hatasi alir', async () => {
  await withServer({ eventLimits: SMALL }, async (api) => {
    const { tD1 } = await setup(api);
    const D = await api.connect(tD1);
    const r = await Promise.race([new Promise((res) => D.sock.emit('zm:limit', res)), sleep(3000).then(() => ({ yanit: 'yok' }))]);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'rateLimited');
    assert.equal(r.error, LIMIT_TEXTS.rateLimited[0]);
    assert.equal(r.errorEn, LIMIT_TEXTS.rateLimited[1]);
    assert.ok(r.retryMs >= 1000);
    assert.equal(D.sock.connected, true);
  });
});

// ---------------------------------------------------------------- yumusak ve sert kademe

test('yumusak kademe: esigi asan ack\'li istekler rateLimited ile doner, tek uyari, gunlukte tek satir, soket bagli, bilinmeyen olay da sayilir', async () => {
  await withServer({ eventLimits: { ...SMALL, hard: 100 } }, async (api) => {
    const { tD1, d1, created } = await setup(api);
    const D = await api.connect(tD1);
    // sayaca el sikismadan bu yana birkac paket girdi (CONNECT); bilinmeyen olay adlari da sayilir
    for (let i = 0; i < 10; i++) D.sock.emit('zzz:bilinmeyen', { i });
    const replies = await Promise.all(Array.from({ length: 30 }, () => D.op('test:bariyer')));
    const limited = replies.filter((r) => r.code === 'rateLimited');
    const normal = replies.filter((r) => r.code !== 'rateLimited');
    assert.ok(limited.length >= 18 && limited.length <= 22, `etkisizlesen ${limited.length}`);
    assert.ok(normal.length >= 8, `islenen ${normal.length}`);
    assert.ok(normal.every((r) => r.ok === false && typeof r.error === 'string'), 'islenenler olagan op hatasi (bilinmeyen tur)');
    for (const r of limited) {
      assert.equal(r.error, LIMIT_TEXTS.rateLimited[0]);
      assert.ok(r.retryMs >= 1000 && r.retryMs <= 10000);
    }
    await kosulBekle(() => D.notices().length >= 1, { ne: 'yumusak uyari' });
    const notices = D.notices();
    assert.equal(notices.length, 1, 'pencere basina tek uyari');
    assert.deepEqual(Object.keys(notices[0]).sort(), ['error', 'errorEn', 'level', 'retryMs'], 'yalniz sabit metin ve sayi');
    assert.equal(notices[0].level, 'soft');
    const raw = JSON.stringify(notices[0]);
    for (const secret of [created.sessionId, d1.id, 'lubnan', 'Sınır Komitesi']) assert.equal(raw.includes(secret), false, `uyari ${secret} tasimaz`);
    assert.equal(D.sock.connected, true);
    const soft = api.lines.filter((l) => l.includes('yumuşak kademe'));
    assert.equal(soft.length, 1, api.lines.join('\n'));
    assert.ok(soft[0].includes(`komite ${created.sessionId} profil ${d1.id} ip 127.0.0.1`), soft[0]);
  });
});

test('sert kademe: sel yapan delege limit:notice hard alir, io server disconnect ile kesilir; oteki kullanicilar etkilenmez', async () => {
  await withServer({ eventLimits: SMALL }, async (api) => {
    const { tD1, tD2, A, d1 } = await setup(api);
    const D = await api.connect(tD1);
    const D2 = await api.connect(tD2);
    for (let i = 0; i < 200; i++) D.sock.emit('presence:select', { ids: ['x'.repeat(100)] });
    await kosulBekle(() => D.reasons.length > 0, { ne: 'kesme' });
    assert.deepEqual(D.reasons, ['io server disconnect']);
    const hard = D.notices().filter((n) => n.level === 'hard');
    assert.equal(hard.length, 1, 'sert uyari kesmeden once ulasti');
    assert.equal(hard[0].error, LIMIT_TEXTS.hard[0]);
    assert.equal(hard[0].errorEn, LIMIT_TEXTS.hard[1]);
    assert.ok(api.lines.some((l) => l.includes(`profil ${d1.id}`) && l.includes('sert kademe')), api.lines.join('\n'));
    assert.equal(D2.sock.connected, true, 'oteki delege bagli');
    assert.equal((await A.op('session:info')).ok, true);
    assert.equal(api.srv.eventLimiter.counts().hard, 1);
  });
});

test('U-1: ad alanina katilmamis baglantinin gecersiz ad alani CONNECT seli kesilir', async () => {
  await withServer({ eventLimits: SMALL }, async (api) => {
    const { tD1, A } = await setup(api);
    const b = await api.bare(tD1);
    for (let i = 0; i < 2000 && !b.closed; i++) b.eng.send(`0/zz${i},${JSON.stringify({ p: 'x'.repeat(200) })}`);
    await kosulBekle(() => b.closed, { ne: 'katilmamis baglanti kesildi' });
    assert.ok(api.srv.eventLimiter.counts().hard >= 1);
    assert.equal(await api.alive(), true);
    assert.equal((await A.op('session:info')).ok, true);
  });
});

test('K-2: pong ve noop govdesi sayilir; buyuk pong seli kesilir', async () => {
  await withServer({ eventLimits: SMALL }, async (api) => {
    const { tD1 } = await setup(api);
    for (const type of ['pong', 'noop']) {
      const D = await api.connect(tD1);
      for (let i = 0; i < 20 && D.sock.connected; i++) {
        D.sock.io.engine._sendPacket(type, 'p'.repeat(60_000));
        await sleep(5);
      }
      await kosulBekle(() => D.reasons.length > 0, { ne: `${type} seli kesildi` });
      assert.deepEqual(D.reasons, ['io server disconnect'], type);
    }
  });
});

test('K-2: 23,8 MB\'lik pong cercevesi varsayilan esiklerle ilk pakette kesilir, sunucu ayakta', async () => {
  await withServer({}, async (api) => {
    const { tD1, A } = await setup(api);
    const D = await api.connect(tD1);
    const big = 'P'.repeat(23_800_000);
    let sent = 0;
    for (let i = 0; i < 20 && D.sock.connected && D.reasons.length === 0; i++) {
      D.sock.io.engine._sendPacket('pong', big);
      sent++;
      await Promise.race([kosulBekle(() => D.reasons.length > 0, { ms: 1500 }).catch(() => null), sleep(400)]);
    }
    await kosulBekle(() => D.reasons.length > 0, { ms: 5000, ne: 'buyuk pong kesildi' });
    assert.ok(sent <= 2, `kesilmeden once giden ${sent}`);
    assert.equal(api.srv.eventLimiter.counts().hard, 1);
    assert.equal((await A.op('session:info')).ok, true);
  });
});

test('buyuk message paketi: delege sert bayt esigini asan paket JSON.parse edilmeden kesilir', async () => {
  const add = Decoder.prototype.add;
  let parsedBig = 0;
  Decoder.prototype.add = function (obj) {
    if (typeof obj === 'string' && obj.length > 300_000) parsedBig++;
    return add.call(this, obj);
  };
  try {
    await withServer({ eventLimits: SMALL }, async (api) => {
      const { tD1 } = await setup(api);
      const D = await api.connect(tD1);
      D.sock.emit('op', { kind: 'item:update', id: 'i_yok', patch: { description: 'd'.repeat(500_000) } });
      await kosulBekle(() => D.reasons.length > 0, { ne: 'buyuk paket kesildi' });
      assert.equal(parsedBig, 0, 'buyuk paket socket.io ayristiricisina ulasmadi');
    });
  } finally {
    Decoder.prototype.add = add;
  }
});

// ---------------------------------------------------------------- Kriz Masasi

test('Kriz Masasi: delege esiklerini asan paralel islemler ve buyuk paket kesilmez, uyari yok (tembel rol bakisi)', async () => {
  await withServer({ eventLimits: SMALL }, async (api) => {
    const { A, layer } = await setup(api);
    const replies = await Promise.all(Array.from({ length: 150 }, () => A.op('session:info')));
    assert.equal(replies.filter((r) => r.ok).length, 150, 'delege yumusak esiginin (20) 7 kati paralel islem kesilmez');
    const big = await A.op('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Büyük', description: 'b'.repeat(500_000), geometry: { type: 'Point', coordinates: [30, 40] } } });
    assert.equal(big.ok, true, 'delege sert bayt esigini (400 KB) asan tek paket islendi');
    assert.equal(A.sock.connected, true);
    assert.equal(A.notices().length, 0);
    assert.equal(api.lines.length, 0, 'gunlukte satir yok');
    assert.ok(api.srv.eventLimiter.counts().roleLookups >= 1);
  });
});

// ---------------------------------------------------------------- duzeltme (inceleme 2026-11-16, S-1 / S-2)

// Baglanmayan soket test asili kalmasin diye: state gelirse istemci, gelmezse null
const tryConnect = (api, token, ms = 4000) => Promise.race([api.connect(token).catch(() => null), sleep(ms).then(() => null)]);

test('S-1 / U-1: buyuk ice aktarmadan hemen sonra Kriz Masasinin yeni sekmesi ayni jetonla baglanir, calisan sekme kesilmez', async () => {
  await withServer({ eventLimits: SMALL }, async (api) => {
    const { created, A, layer } = await setup(api);
    // delege jeton sert bayt esigini (2 x 400 KB) asan, Kriz Masasi esiginin (2 MB) altinda tek ice aktarma
    const big = await A.op('item:create', { item: { type: 'marker', layerId: layer.id, title: 'İçe aktarma', description: 'b'.repeat(900_000), geometry: { type: 'Point', coordinates: [30, 40] } } });
    assert.equal(big.ok, true);
    const B = await tryConnect(api, created.token);
    assert.ok(B, 'yeni sekme baglandi (durum geldi)');
    const C = await tryConnect(api, created.token);
    assert.ok(C, 'ucuncu sekme de baglandi');
    assert.equal(A.sock.connected, true, 'calisan sekme kesilmedi');
    assert.equal((await B.op('session:info')).ok, true);
    assert.equal(api.lines.length, 0, api.lines.join('\n'));
    assert.equal(api.srv.eventLimiter.counts().hard, 0);
  });
});

test('S-2 sabitleme: polling govdesine sikistirilmis paket seli cozulmeden kesilir (kurulu engine.io), sunucu ayakta', async () => {
  await withServer({ eventLimits: SMALL }, async (api) => {
    const { tD1, tD2, A } = await setup(api);
    let seen = 0;
    api.srv.io.engine.on('connection', (conn) => conn.on('packet', () => { seen++; }));
    const q = `EIO=4&transport=polling&${SOCKET_TOKEN_PARAM}=${tD1}`;
    const hs = await netFetch(`${api.base}/socket.io/?${q}`);
    const txt = await hs.text();
    assert.equal(hs.status, 200, txt);
    const sid = JSON.parse(txt.slice(1)).sid;
    // 200 000 noop paketi tek govdede (delege sert esigi 40)
    const body = Array(200_000).fill('6').join('\x1e');
    const res = await netFetch(`${api.base}/socket.io/?${q}&sid=${sid}`, { method: 'POST', body, headers: { 'Content-Type': 'text/plain;charset=UTF-8' } });
    await res.text();
    await kosulBekle(() => api.srv.eventLimiter.counts().hard >= 1, { ne: 'polling baglantisi kesildi' });
    assert.equal(seen, 0, `govde cozulmedi (motorun gordugu paket ${seen})`);
    // kesilen polling baglantisinin kapanis paketi bir sonraki GET ile gider (yoksa engine.io 30 sn bekler)
    const closing = await netFetch(`${api.base}/socket.io/?${q}&sid=${sid}`);
    assert.match(await closing.text(), /1/, 'kapanis paketi');
    assert.ok(api.lines.some((l) => l.includes('yoklama gövdesinde çok paket')), api.lines.join('\n'));
    assert.equal(await api.alive(), true);
    assert.equal((await A.op('session:info')).ok, true);
    // olagan polling govdesi (birkac paket) cozulur
    const hs2 = await netFetch(`${api.base}/socket.io/?EIO=4&transport=polling&${SOCKET_TOKEN_PARAM}=${tD2}`);
    const sid2 = JSON.parse((await hs2.text()).slice(1)).sid;
    const before = seen;
    const r2 = await netFetch(`${api.base}/socket.io/?EIO=4&transport=polling&sid=${sid2}`, { method: 'POST', body: ['6', '6', '6', '1'].join('\x1e'), headers: { 'Content-Type': 'text/plain;charset=UTF-8' } });
    assert.equal(await r2.text(), 'ok');
    assert.equal(seen - before, 3, 'kucuk govde olagan yoldan (sondaki kapanis paketi baglantiyi hemen kapatir)');
  });
});

test('V-1: kesilen polling baglantisina GET gelmeden ayni sid ile gonderilen sonraki govdeler cozulmez (kurulu engine.io)', async () => {
  await withServer({ eventLimits: SMALL }, async (api) => {
    const { tD1, A } = await setup(api);
    // Kapanmakta olan baglantida engine.io Socket paketi sessizce atar ('packet' olayi yok) ama govdeyi yine de cozer;
    // bu yuzden cozulen paketler tasiyicinin kendi 'packet' olayindan sayilir.
    let seen = 0;
    api.srv.io.engine.on('connection', (conn) => conn.transport.on('packet', () => { seen++; }));
    const q = `EIO=4&transport=polling&${SOCKET_TOKEN_PARAM}=${tD1}`;
    const hs = await netFetch(`${api.base}/socket.io/?${q}`);
    const txt = await hs.text();
    assert.equal(hs.status, 200, txt);
    const sid = JSON.parse(txt.slice(1)).sid;
    const post = async (body) => {
      const res = await netFetch(`${api.base}/socket.io/?${q}&sid=${sid}`, { method: 'POST', body, headers: { 'Content-Type': 'text/plain;charset=UTF-8' } });
      return { status: res.status, text: await res.text() };
    };
    const flood = Array(200_000).fill('6').join('\x1e');
    await post(flood);
    await kosulBekle(() => api.srv.eventLimiter.counts().hard >= 1, { ne: 'polling baglantisi kesildi' });
    assert.equal(seen, 0, 'ilk govde cozulmedi');
    // bekleyen GET yok: engine.io kapanisi closeTimeout (30 sn) boyunca erteler, sid hala gecerli
    const r2 = await post(flood);
    assert.equal(r2.status, 200, `ayni sid hala kabul ediliyor (${r2.status} ${r2.text})`);
    await post(flood);
    await post(['6', '6', '6'].join('\x1e'));
    assert.equal(seen, 0, `kesmeden sonraki govdeler cozulmedi (motorun gordugu paket ${seen})`);
    assert.equal(api.lines.filter((l) => l.includes('yoklama gövdesinde çok paket')).length, 1, api.lines.join('\n'));
    assert.equal(api.srv.eventLimiter.counts().hard, 1);
    const closing = await netFetch(`${api.base}/socket.io/?${q}&sid=${sid}`);
    assert.match(await closing.text(), /1/, 'kapanis paketi bir sonraki GET ile gider');
    assert.equal(await api.alive(), true);
    assert.equal((await A.op('session:info')).ok, true);
  });
});

// ---------------------------------------------------------------- tekrar bekletmesi

test('tekrar: ayni jeton 3 kez kesilince el sikisma bekletilir (iki dilli, auth gecmez), sure dolunca baglanir', async () => {
  await withServer({ eventLimits: { ...SMALL, cooldownMs: 1500 } }, async (api) => {
    const { tD1 } = await setup(api);
    for (let k = 0; k < 3; k++) {
      const D = await api.connect(tD1);
      for (let i = 0; i < 100 && D.sock.connected; i++) D.sock.emit('zzz', i);
      await kosulBekle(() => D.reasons.length > 0, { ne: `kesme ${k + 1}` });
    }
    const res = await netFetch(`${api.base}/socket.io/?EIO=4&transport=polling&${SOCKET_TOKEN_PARAM}=${tD1}`);
    const body = await res.text();
    assert.equal(res.status, 403);
    assert.ok(body.includes(JSON.stringify(SOCKET_CONNECT_LIMITED).slice(1, -1)), body);
    assert.doesNotMatch(body, /auth/i, 'istemci oturumu kapatmaz');
    await assert.rejects(api.connect(tD1), 'websocket el sikismasi da reddedilir');
    await sleep(1600);
    const again = await api.connect(tD1);
    assert.equal(again.sock.connected, true, 'bekleme bitince baglanir');
    assert.ok(api.lines.some((l) => l.includes('3 kesme')), api.lines.join('\n'));
  });
});

// ---------------------------------------------------------------- U-10: buyuk alan

test('U-10: duzenleme yetkili delege 2 MB\'lik alani 10 sn icinde alti kez duzenler: kesilmez (varsayilan esikler)', async () => {
  await withServer({}, async (api) => {
    // (14 Aralik: delegeye ozel nokta siniri kaldirildi, testin konusu degisiklik degil) 2 MB'lik alan Kriz Masasinin ice
    // aktardigi ve delegeyi duzenleyen yaptigi bir kiyi seridi. Delege nokta sayisini artirmadan kose duzeltir.
    const { tD1, layer, A, d1 } = await setup(api, { canEdit: true });
    const D = await api.connect(tD1);
    const ring = (shift) => {
      const pts = [];
      const n = 95_000;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        pts.push([+(30 + Math.cos(a) * 2 + shift).toFixed(6), +(40 + Math.sin(a) * 2).toFixed(6)]);
      }
      pts.push(pts[0]);
      return { type: 'Polygon', coordinates: [pts] };
    };
    const geo = ring(0);
    assert.ok(JSON.stringify(geo).length > 2_000_000, `alan ${JSON.stringify(geo).length} karakter`);
    const item = (await A.ok('item:create', { item: { type: 'polygon', layerId: layer.id, title: 'Kıyı', geometry: geo, editors: [d1.id] } })).item;
    assert.deepEqual(item.editors, [d1.id]);
    const codes = [];
    const t0 = Date.now();
    for (let k = 1; k <= 6; k++) {
      const r = await D.op('item:update', { id: item.id, patch: { geometry: ring(k * 0.001) } });
      codes.push(r.ok ? 'ok' : r.code || 'hata');
    }
    assert.ok(Date.now() - t0 < 10_000, 'alti duzenleme 10 sn icinde');
    assert.equal(D.sock.connected, true, `kesilmedi (${codes.join(',')})`);
    assert.deepEqual(D.reasons, []);
    assert.equal(D.notices().filter((n) => n.level === 'hard').length, 0);
    // ilk ucu (3 x 2,05 MB = 6,2 MB) yumusak bayt esiginin (8 MB) altinda islenir; dorduncusu 8 MB'i asar ve pencere
    // bosalana kadar yumusak kademe (islenmez, rateLimited, baglanti acik). Sert bayt esigi (16 MB) hic asilmaz.
    assert.deepEqual(codes, ['ok', 'ok', 'ok', 'rateLimited', 'rateLimited', 'rateLimited']);
    assert.equal(D.notices().filter((n) => n.level === 'soft').length, 1, 'tek yumusak uyari');
  });
});

// ---------------------------------------------------------------- kapali

test('sinir kapali (eventLimits false): bugunku davranis, zm:limit isleyicisi ve motor kancasi yok, sel kesilmez', async () => {
  await withServer({ eventLimits: false }, async (api) => {
    assert.equal(api.srv.eventLimiter, null);
    const { tD1 } = await setup(api);
    const D = await api.connect(tD1);
    let acked = false;
    D.sock.emit('zm:limit', () => { acked = true; });
    for (let i = 0; i < 600; i++) D.sock.emit('zzz', { i });
    const r = await D.op('test:bariyer');
    assert.equal(r.ok, false);
    assert.notEqual(r.code, 'rateLimited');
    await sleep(50);
    assert.equal(acked, false, 'zm:limit isleyicisi yok');
    assert.equal(D.sock.connected, true);
    assert.equal(D.notices().length, 0);
    assert.equal(api.srv.io.engine.listenerCount('connection'), 2, 'yalniz socket.io kendi dinleyicisi ve tel yazicisi (state-wire.js wireFrames)');
  });
});

test('NOMOS_EVENT_LIMIT_SCALE=0 ortamda siniri kapatir; nesne verilmisse ortam okunmaz', async () => {
  const saved = process.env.NOMOS_EVENT_LIMIT_SCALE;
  process.env.NOMOS_EVENT_LIMIT_SCALE = '0';
  try {
    await withServer({}, async (api) => { assert.equal(api.srv.eventLimiter, null); });
    await withServer({ eventLimits: SMALL }, async (api) => { assert.ok(api.srv.eventLimiter); });
    process.env.NOMOS_EVENT_LIMIT_SCALE = '3';
    await withServer({}, async (api) => { assert.equal(api.srv.eventLimiter.options.soft, 750); });
  } finally {
    if (saved === undefined) delete process.env.NOMOS_EVENT_LIMIT_SCALE; else process.env.NOMOS_EVENT_LIMIT_SCALE = saved;
  }
});

test('acilis uyarilari: NOMOS_EVENT_LIMIT_SCALE 0, gecersiz ve aralik disi iki dilli uyari; bos ve gecerli deger sessiz', () => {
  const w = (v) => startupWarnings(v === undefined ? {} : { NOMOS_EVENT_LIMIT_SCALE: v }).filter((l) => l.includes('NOMOS_EVENT_LIMIT_SCALE'));
  assert.deepEqual(w(undefined), []);
  assert.deepEqual(w('1'), []);
  assert.deepEqual(w('20'), []);
  for (const v of ['0', 'abc', '50']) {
    const lines = w(v);
    assert.equal(lines.length, 2, v);
    assert.match(lines[0], /UYARI/);
    assert.match(lines[1], /WARNING/);
    for (const l of lines) assert.doesNotMatch(l, /—/);
  }
  assert.match(w('0')[0], /kapalı/);
});
