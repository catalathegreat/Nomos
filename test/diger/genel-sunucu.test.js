// Genel denetim 8 Kasim 2026 sunucu duzeltmeleri (docs/denetim/genel-2026-11-08/sunucu.md ve diger raporlarin sunucu
// maddeleri): oturum acma/ice aktarma siniri ve tavani, govde siniri, delege op sikligi ve kotasi, session:update
// atomikligi, bozuk dosyadan kurtarma, profil basina yayin, metin alanina nesne, fsync ve .bak, gunluk fields,
// gzip statik, yerel dinlemede Wi-Fi adresi, baslatici tunel gozetimi ve kapanis kodu, engines.
// Her sunucu os.tmpdir() altinda gecici veri klasoruyle 127.0.0.1'de acilir; tunel acilmaz (sahte surec).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { stripJs } from '../../server/strip-comments.js';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { io as ioc } from 'socket.io-client';
import { startServer, startupLines } from '../../server/index.js';
import {
  applyOp, newSessionData, makeProfile, OpError,
} from '../../server/ops.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { OP_RATE_MAX } from '../../server/realtime.js';
import { renameWithRetry, writeFileSynced } from '../../server/db.js';
import { seedLayers, LIMITS } from '../../shared/schema.js';
import { createTunnelSupervisor, shutdownWithTimeout } from '../../tools/baslat/baslat.mjs';
import { bariyer, bariyerler, kosulBekle } from '../yardimcilar/bekle.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
// n koordinat ciftli kapali halka (son nokta ilkinin aynisi)
const ring = (n) => {
  const pts = [];
  for (let i = 0; i < n - 1; i++) {
    const a = (2 * Math.PI * i) / (n - 1);
    pts.push([35 + Math.cos(a) * 0.5, 34 + Math.sin(a) * 0.5]);
  }
  pts.push(pts[0]);
  return { type: 'Polygon', coordinates: [pts] };
};

// ---------------------------------------------------------------- yardimcilar

async function withServer(opts, fn) {
  const dataDir = opts.dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-genel-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base,
    srv,
    dataDir,
    async http(method, url, body, token, raw = false) {
      const headers = { Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : (raw ? body : JSON.stringify(body)) });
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
        c.events = (name, from = 0) => c.msgs.slice(from).filter((m) => m.event === name).map((m) => m.data);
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
    if (!opts.keepDir) fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

const newSession = (api, name = 'Genel') => api.http('POST', '/api/sessions', { name, adminUsername: 'masa', adminPassword: 'gizli123' });

function opsSetup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Genel', admin });
  s.layers = seedLayers();
  const d = makeProfile({ username: 'd', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(d);
  const L = Object.fromEntries(s.layers.map((l) => [l.nameEn, l.id]));
  return { s, admin, d, L };
}

const errOf = (fn) => {
  try { fn(); } catch (e) {
    assert.ok(e instanceof OpError, `OpError bekleniyordu: ${e && e.stack}`);
    assert.ok(e.message && e.messageEn && e.message !== e.messageEn, 'iki dilli olmali');
    return e;
  }
  assert.fail('hata bekleniyordu');
  return null;
};

function rawGet(port, url, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: url, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

// ---------------------------------------------------------------- 1: oturum acma / ice aktarma siniri ve tavan

test('genel-1: IP basina oturum acma siniri saatlik; gecersiz ice aktarma da sayilir', async () => {
  await withServer({ limits: { createPerHour: 3 } }, async (api) => {
    assert.equal((await newSession(api, 'a')).status, 201);
    // gecersiz iki ice aktarma: 400 ama sayaca yazilir
    for (let i = 0; i < 2; i++) assert.equal((await api.http('POST', '/api/sessions/import', { project: { format: 'yanlis' } })).status, 400);
    const r = await newSession(api, 'b');
    assert.equal(r.status, 429);
    assert.ok(r.data.error && r.data.errorEn && r.data.error !== r.data.errorEn);
    const imp = await api.http('POST', '/api/sessions/import', { project: { format: 'yanlis' } });
    assert.equal(imp.status, 429);
  });
});

test('genel-1: sunucu genelinde oturum tavani iki dilli 507 verir (acma ve ice aktarma)', async () => {
  await withServer({ limits: { maxSessions: 2, createPerHour: 50 } }, async (api) => {
    const first = await newSession(api, 'a');
    assert.equal(first.status, 201);
    assert.equal((await newSession(api, 'b')).status, 201);
    const r = await newSession(api, 'c');
    assert.equal(r.status, 507);
    assert.match(r.data.error, /oturum sınırına/);
    assert.match(r.data.errorEn, /session limit/);
    const exp = await api.http('GET', `/api/sessions/${first.data.sessionId}/export`, undefined, first.data.token);
    assert.equal(exp.status, 200);
    const imp = await api.http('POST', '/api/sessions/import', { project: exp.data });
    assert.equal(imp.status, 507);
    assert.equal(api.srv.db.count(), 2);
  });
});

// ---------------------------------------------------------------- 2: JSON govde siniri

test('genel-2: genel uclar 64 KB, ice aktarma buyuk govde alir; disa aktarma sinir asarsa iki dilli uyari tasir', async () => {
  await withServer({ limits: { importBytes: 300 * 1024, createPerHour: 50 } }, async (api) => {
    const big = 'x'.repeat(100 * 1024);
    const login = await api.http('POST', '/api/login', { code: 'ABCDEF', username: 'a', password: big });
    assert.equal(login.status, 413);
    assert.match(login.data.error, /64 KB/);
    assert.match(login.data.errorEn, /64 KB/);
    const nf = await api.http('POST', '/api/olmayan-uc', { pad: big });
    assert.equal(nf.status, 413);

    // 64 KB'yi asan gecerli proje dosyasi ice aktarmada kabul edilir (aciklama en fazla 20.000 karakter)
    const created = await newSession(api, 'kaynak');
    const A = await api.connect(created.data.token);
    const lid = (await A.opOk('layer:create', { layer: { name: 'K' } })).layer.id;
    for (let i = 0; i < 5; i++) {
      await A.opOk('item:create', { item: { type: 'marker', layerId: lid, title: `o${i}`, description: 'y'.repeat(19000), geometry: pt() } });
    }
    const exp = await api.http('GET', `/api/sessions/${created.data.sessionId}/export`, undefined, created.data.token);
    assert.equal(exp.status, 200);
    assert.equal(exp.data.tooLargeToImport, undefined);
    assert.ok(JSON.stringify(exp.data).length > 64 * 1024);
    const imp = await api.http('POST', '/api/sessions/import', { project: exp.data });
    assert.equal(imp.status, 201, JSON.stringify(imp.data));

    // Ice aktarma sinirini asan dosya: 413 sinirin kendisini soyler; disa aktarma uyari tasir
    // 10 x 19 KB icerik + ayni icerigin kriz turu kopyasi ~380 KB > 300 KB
    for (let i = 0; i < 5; i++) {
      await A.opOk('item:create', { item: { type: 'marker', layerId: lid, title: `b${i}`, description: 'z'.repeat(19000), geometry: pt() } });
    }
    await A.opOk('snapshot:create', { name: 'tur' });
    const exp2 = await api.http('GET', `/api/sessions/${created.data.sessionId}/export`, undefined, created.data.token);
    const w = exp2.data.tooLargeToImport;
    assert.ok(w && w.bytes > w.limit - 1024, JSON.stringify(w));
    assert.match(w.message, /geri yüklenemez/);
    assert.match(w.messageEn, /cannot be restored/);
    const imp2 = await api.http('POST', '/api/sessions/import', { project: exp2.data });
    assert.equal(imp2.status, 413);
    assert.match(imp2.data.error, /300 KB/);
  });
});

// ---------------------------------------------------------------- 3: delege op sikligi ve kotalar

test('genel-3: delege soketi OP_RATE_MAX op sonra iki dilli "cok hizli" reddi alir; Kriz Masasi sinirsiz', async () => {
  await withServer({}, async (api) => {
    const created = await newSession(api);
    const A = await api.connect(created.data.token);
    await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate', canEdit: true });
    const dl = await api.http('POST', '/api/login', { code: created.data.code, username: 'dela', password: 'pw-dela' });
    const D = await api.connect(dl.data.token);
    // SPEC-v13 G-4: reddedilen op profil butcesini tuketmez (soket basina ayri sayilir); sinir kabul edilen op ile sinanir
    const layer = (await A.opOk('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const replies = await Promise.all(Array.from({ length: OP_RATE_MAX + 5 }, (_, i) => D.op('item:create', { item: { type: 'marker', layerId: layer.id, title: `Ö${i}`, geometry: { type: 'Point', coordinates: [30, 40] } } })));
    const fast = replies.filter((r) => /hızlı/.test(r.error || ''));
    assert.equal(fast.length, 5);
    assert.match(fast[0].errorEn, /too fast/);
    assert.equal(replies.slice(0, OP_RATE_MAX).filter((r) => /hızlı/.test(r.error || '')).length, 0);
    const adminReplies = await Promise.all(Array.from({ length: OP_RATE_MAX + 10 }, () => A.op('item:delete', { id: 'i_yokyokyokyok' })));
    assert.equal(adminReplies.filter((r) => /hızlı/.test(r.error || '')).length, 0);
  });
});

test('genel-3: duzenleme izinli tarafa oge ya da nokta kotasi yok (14 Aralik); oge basina sinir Kriz Masasiyla ayni', () => {
  const { s, admin, d, L } = opsSetup();
  const layerId = L['Front Lines'];
  // eski taraf kotasi 600 ogeydi: 700 oge sorunsuz eklenir
  for (let i = 0; i < 700; i++) applyOp(s, d, { kind: 'item:create', item: { type: 'marker', layerId, geometry: pt() } });
  assert.equal(s.items.filter((it) => it.createdBy === d.id).length, 700);
  // eski sinirlar: oge basina 10 000, toplam 100 000 nokta. 12 x 12 000 = 144 000 nokta gecer
  for (let i = 0; i < 12; i++) applyOp(s, d, { kind: 'item:create', item: { type: 'polygon', layerId, geometry: ring(12000) } });
  const mine = s.items.find((it) => it.createdBy === d.id && it.type === 'polygon');
  assert.ok(applyOp(s, d, { kind: 'item:update', id: mine.id, patch: { geometry: ring(20000) } }).data.item, 'buyutme de serbest');
  // oge basina geometri siniri herkes icin ayni (LIMITS.coords, shared/schema.js)
  const dBig = errOf(() => applyOp(s, d, { kind: 'item:create', item: { type: 'polygon', layerId, geometry: ring(LIMITS.coords + 1) } }));
  const aBig = errOf(() => applyOp(s, admin, { kind: 'item:create', item: { type: 'polygon', layerId, geometry: ring(LIMITS.coords + 1) } }));
  assert.equal(dBig.messageEn, aBig.messageEn);
  assert.match(dBig.messageEn, /too large/);
  // kaynakta taraf kotasi kalmadi
  const ops = fs.readFileSync(path.join(ROOT, 'server', 'ops.js'), 'utf8');
  assert.doesNotMatch(ops, /DELEGATE_MAX_ITEMS|DELEGATE_TOTAL_COORDS|DELEGATE_ITEM_COORDS|checkDelegateQuota/);
});

// ---------------------------------------------------------------- 4 ve 9: session:update

test('genel-4: session:update gecersiz ayarla reddedilince ad yarim degismez', () => {
  const { s, admin } = opsSetup();
  const rev = s.rev;
  errOf(() => applyOp(s, admin, { kind: 'session:update', patch: { name: 'YARIM-DEGISEN-AD', settings: 'gecersiz' } }));
  assert.equal(s.name, 'Genel');
  assert.equal(s.rev, rev);
  errOf(() => applyOp(s, admin, { kind: 'session:update', patch: { name: '', nameEn: '', settings: { zoom: 3 } } }));
  assert.equal(s.settings.zoom, 6);
});

test('genel-9: session:update gunluk kaydina degisen alanlari yazar; proje dosyasi bunu tasir', () => {
  const { s, admin } = opsSetup();
  let r = applyOp(s, admin, { kind: 'session:update', patch: { settings: { gameDate: '2026-11-08', conditions: { time: 'night' } } } });
  assert.deepEqual([...r.log.fields].sort(), ['conditions', 'gameDate']);
  r = applyOp(s, admin, { kind: 'session:update', patch: { name: 'Yeni ad' } });
  assert.deepEqual(r.log.fields, ['name']);
  assert.equal('fields' in r, false);
  // ayni deger: kayit yok
  r = applyOp(s, admin, { kind: 'session:update', patch: { name: 'Yeni ad' } });
  assert.equal(r.readOnly, true);
  assert.equal(r.log, null);
  const project = { format: PROJECT_FORMAT, version: PROJECT_VERSION, ...JSON.parse(JSON.stringify(s)) };
  const back = sessionFromProject(project);
  assert.deepEqual(back.log.find((e) => e.action === 'session:update' && e.fields?.includes('name')).fields, ['name']);
});

// ---------------------------------------------------------------- 7: metin alanina nesne

test('genel-7: metin alanina bozuk nesne beklenmeyen TypeError yerine iki dilli OpError verir', () => {
  const { s, admin, d, L } = opsSetup();
  const evil = { toString: -1 };
  const item = applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: L['Front Lines'], geometry: pt(), editors: [d.id] } }).data.item;
  errOf(() => applyOp(s, admin, { kind: 'item:create', item: { type: 'marker', layerId: L['Front Lines'], title: evil, geometry: pt() } }));
  errOf(() => applyOp(s, admin, { kind: 'item:update', id: item.id, patch: { title: evil } }));
  errOf(() => applyOp(s, admin, { kind: 'item:update', id: item.id, patch: { layerId: evil } }));
  errOf(() => applyOp(s, admin, { kind: 'items:bulkUpdate', ids: [item.id], patch: { layerId: evil } }));
  errOf(() => applyOp(s, admin, { kind: 'country:update', code: 'LB', patch: { name: evil } }));
  errOf(() => applyOp(s, admin, { kind: 'item:create', item: { type: evil, layerId: L['Front Lines'], geometry: pt() } }));
  // delege de ayni iki dilli hatayi alir
  errOf(() => applyOp(s, d, { kind: 'item:update', id: item.id, patch: { title: evil } }));
  errOf(() => applyOp(s, d, { kind: 'item:create', item: { type: 'marker', layerId: L['Front Lines'], imageUrl: evil, geometry: pt() } }));
});

// ---------------------------------------------------------------- 5: bozuk oturum dosyasi

test('genel-5: bozuk oturum dosyasi kenara alinir, en yeni yedekten kurulur, Kriz Masasina iki dilli notice gider', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-genel-bozuk-'));
  let sid;
  let code;
  try {
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const created = await newSession(api, 'Bozulacak');
      sid = created.data.sessionId;
      code = created.data.code;
      const A = await api.connect(created.data.token);
      await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate' });
      const lid = (await A.opOk('layer:create', { layer: { name: 'K', visibility: { mode: 'public' } } })).layer.id;
      for (let i = 0; i < 5; i++) await A.opOk('item:create', { item: { type: 'marker', layerId: lid, title: `o${i}`, geometry: pt() } });
    }); // kapanista kayit + yedek
    const file = path.join(dataDir, 'sessions', `${sid}.json`);
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, text.slice(0, Math.floor(text.length / 2)));

    await withServer({ dataDir }, async (api) => {
      const s = api.srv.db.get(sid);
      assert.ok(s, 'oturum yedekten kurulmali');
      assert.equal(s.items.length, 5);
      assert.equal(s.code, code);
      const names = fs.readdirSync(path.join(dataDir, 'sessions'));
      assert.ok(names.some((n) => n.startsWith(`${sid}.json.bozuk-`)), names.join(','));
      // yeni dosya diske yazildi ve okunabilir
      const okunur = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).id === sid; } catch { return false; } };
      await kosulBekle(okunur, { ne: 'kurtarilan oturum dosyasi' });
      assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).id, sid);
      // jetonlar sifirlandi: sifreyle yeniden giris
      const al = await api.http('POST', '/api/login', { code, username: 'masa', password: 'gizli123' });
      assert.equal(al.status, 200);
      const A = await api.connect(al.data.token);
      await bariyer(A);
      const notes = A.events('notice');
      assert.equal(notes.length, 1);
      assert.equal(notes[0].code, 'sessionRecovered');
      assert.match(notes[0].message, /yedekten geri getirildi/);
      assert.match(notes[0].messageEn, /restored from the newest readable automatic backup/);
      const dl = await api.http('POST', '/api/login', { code, username: 'dela', password: 'pw-dela' });
      const D = await api.connect(dl.data.token);
      await bariyer(D);
      assert.equal(D.events('notice').length, 0, 'delegeye kurtarma bildirimi gitmemeli');
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- 6: profil basina yayin

test('genel-6: ayni profilin soketleri genis yayinda ayni tam durumu, yamada ayni paketi alir; cikan soket almaz', async () => {
  await withServer({}, async (api) => {
    const created = await newSession(api);
    const A = await api.connect(created.data.token);
    await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate' });
    await A.opOk('profile:create', { username: 'delb', password: 'pw-delb', role: 'delegate' });
    const lid = (await A.opOk('layer:create', { layer: { name: 'K', visibility: { mode: 'public' } } })).layer.id;
    const tok = async (u) => (await api.http('POST', '/api/login', { code: created.data.code, username: u, password: `pw-${u}` })).data.token;
    const ta = await tok('dela');
    const D1 = await api.connect(ta);
    const D2 = await api.connect(ta);
    const E = await api.connect(await tok('delb'));
    const [m1, m2, me] = [D1.msgs.length, D2.msgs.length, E.msgs.length];
    // genis yayin: katman gorunurlugu
    await A.opOk('layer:update', { id: lid, patch: { visibility: { mode: 'admin' } } });
    await A.opOk('layer:update', { id: lid, patch: { visibility: { mode: 'public' } } });
    await A.opOk('item:create', { item: { type: 'marker', layerId: lid, title: 'acik', geometry: pt() } });
    await bariyerler(D1, D2, E);
    const s1 = D1.msgs.slice(m1);
    const s2 = D2.msgs.slice(m2);
    assert.ok(s1.some((m) => m.event === 'state') && s1.some((m) => m.event === 'patch'));
    assert.deepEqual(s1, s2);
    // baska profil kendi suzulmus durumunu alir (ayni sayac degil, kendi sayaci)
    const eStates = E.msgs.slice(me).filter((m) => m.event === 'state');
    assert.ok(eStates.length >= 1);
    assert.equal(eStates[0].data.me.username, 'delb');
    // cikan soket artik almaz, kalan alir
    // sunucu soketi listeden ve odadan cikarana kadar (A, D1, E kalir)
    const sockets = () => api.srv.io.of('/').sockets.size;
    D2.sock.disconnect();
    await kosulBekle(() => sockets() === 3, { ne: 'sunucuda soketin kopmasi' });
    const n2 = D2.msgs.length;
    const k1 = D1.msgs.length;
    await A.opOk('item:create', { item: { type: 'marker', layerId: lid, title: 'acik2', geometry: pt() } });
    await bariyer(D1);
    assert.equal(D2.msgs.length, n2);
    assert.equal(D1.events('patch', k1).length, 1);
    // atilan profil (silinen) odadan cikar: yama almaz
    const dId = A.state().profiles.find((p) => p.username === 'dela').id;
    await A.opOk('profile:delete', { id: dId });
    // atilan soket "kicked" alir ve sunucu onu koparir
    await kosulBekle(() => D1.events('kicked').length > 0 && sockets() === 2, { ne: 'atilan soketin kopmasi' });
    const k2 = D1.msgs.length;
    await A.opOk('item:create', { item: { type: 'marker', layerId: lid, title: 'acik3', geometry: pt() } });
    await bariyer(A);
    assert.equal(D1.events('patch', k2).length, 0);
  });
});

// ---------------------------------------------------------------- 8: fsync ve .bak

// SPEC-v13 I-4: son care yolu artik ana dosyanin ustune dogrudan kopyalamaz (yarim dosya riski); ikinci gecici ad +
// rename dener, o da tutmazsa hata firlar ve ana dosya oldugu gibi kalir (db yeniden dener, Kriz Masasi gorur)
test('genel-8: writeFileSynced yazar; rename hep EPERM verirse ana dosyaya dokunulmaz, hata firlar, .bak birakilmaz', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-genel-bak-'));
  const orig = fsp.rename;
  try {
    const file = path.join(dir, 's.json');
    const tmp = path.join(dir, 's.json.tmp');
    fs.writeFileSync(file, 'eski');
    await writeFileSynced(tmp, 'yeni');
    assert.equal(fs.readFileSync(tmp, 'utf8'), 'yeni');
    fsp.rename = async () => { const e = new Error('kilitli'); e.code = 'EPERM'; throw e; };
    await assert.rejects(renameWithRetry(tmp, file), /kilitli/);
    assert.equal(fs.readFileSync(file, 'utf8'), 'eski');
    assert.equal(fs.existsSync(`${file}.bak`), false);
    assert.equal(fs.existsSync(`${tmp}.2`), false);
  } finally {
    fsp.rename = orig;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- 10: gzip

test('genel-10: statik metin dosyalari Accept-Encoding gzip ise sikistirilir, Vary basligi var, ETag ile 304', async () => {
  await withServer({}, async (api) => {
    const file = fs.readFileSync(path.join(ROOT, 'shared', 'schema.js'));
    const gz = await rawGet(api.srv.port, '/shared/schema.js', { 'Accept-Encoding': 'gzip, deflate' });
    assert.equal(gz.status, 200);
    assert.equal(gz.headers['content-encoding'], 'gzip');
    assert.match(gz.headers.vary, /Accept-Encoding/i);
    assert.match(gz.headers['content-type'], /javascript/);
    assert.ok(gz.body.length < file.length);
    // SPEC-v44 3.4: kendi kodumuz yorumsuz gider (strip-comments.js; ayni kod oldugunu v44-yuk sinar)
    assert.ok(zlib.gunzipSync(gz.body).toString('utf8') === stripJs(file.toString('utf8')), 'yorumsuz ayni dosya');
    const again = await rawGet(api.srv.port, '/shared/schema.js', { 'Accept-Encoding': 'gzip', 'If-None-Match': gz.headers.etag });
    assert.equal(again.status, 304);
    const plain = await rawGet(api.srv.port, '/shared/schema.js');
    assert.equal(plain.status, 200);
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.match(plain.headers.vary || '', /Accept-Encoding/i);
    assert.deepEqual(plain.body, file);
    // dizin istegi index.html'i verir; gizli ya da klasor disi yol sikistirmaya girmez
    const idx = await rawGet(api.srv.port, '/', { 'Accept-Encoding': 'gzip' });
    assert.equal(idx.status, 200);
    assert.match(zlib.gunzipSync(idx.body).toString('utf8'), /<html/i);
    const esc = await rawGet(api.srv.port, '/shared/..%2Fpackage.json', { 'Accept-Encoding': 'gzip' });
    assert.notEqual(esc.headers['content-encoding'], 'gzip');
    assert.notEqual(esc.status, 200);
  });
});

// ---------------------------------------------------------------- 11: yerel dinlemede Wi-Fi adresi yok

test('genel-11: HOST=127.0.0.1 iken konsol Wi-Fi adresi yazmaz, /api/info lan bos', async () => {
  const lines = startupLines({ host: '127.0.0.1', port: 3000, backupIntervalMs: 600000 }).join('\n');
  const urls = lines.match(/http:\/\/[^\s)]+/g) || [];
  assert.deepEqual(urls, ['http://localhost:3000']);
  assert.match(lines, /10 dakikada/);
  assert.match(startupLines({ host: '127.0.0.1', port: 3000, backupIntervalMs: 0 }).join('\n'), /kapanışta/);
  await withServer({}, async (api) => {
    const info = await api.http('GET', '/api/info');
    assert.deepEqual(info.data.lan, []);
  });
});

// ---------------------------------------------------------------- 12: baslatici (sahte cloudflared)

function fakeSpawner() {
  const procs = [];
  const spawnImpl = () => {
    const p = new EventEmitter();
    p.stdout = new PassThrough();
    p.stderr = new PassThrough();
    p.killed = false;
    p.kill = () => { if (!p.killed) { p.killed = true; setImmediate(() => p.emit('exit', 1)); } };
    procs.push(p);
    return p;
  };
  return { procs, spawnImpl };
}

test('genel-12: tunel sonradan duserse iki dilli uyari, adres silinir, yeniden acilir; stop sonrasi denemez', async () => {
  const { procs, spawnImpl } = fakeSpawner();
  const logs = [];
  const urls = [];
  let downs = 0;
  const sup = createTunnelSupervisor({
    cloudflared: 'sahte-cloudflared',
    localUrl: 'http://localhost:1',
    spawnImpl,
    healthy: async () => true,
    retryDelaysMs: [20, 20],
    onUrl: (u, o) => urls.push([u, o.restored]),
    onDown: () => { downs++; },
    log: (tr, en) => logs.push([tr, en]),
  });
  const started = sup.start();
  procs[0].stderr.write('INF |  https://ilk-adres.trycloudflare.com  |\n');
  assert.equal(await started, 'https://ilk-adres.trycloudflare.com');
  assert.deepEqual(urls, [['https://ilk-adres.trycloudflare.com', false]]);
  // tunel duser
  procs[0].emit('exit', 1);
  assert.equal(downs, 1);
  assert.match(logs[0][0], /koptu/);
  assert.match(logs[0][1], /dropped/);
  await kosulBekle(() => procs.length >= 2, { ne: 'yeniden acilan tunel sureci' });
  assert.equal(procs.length, 2);
  procs[1].stdout.write('https://ikinci-adres.trycloudflare.com\n');
  await kosulBekle(() => urls.length >= 2, { ne: 'ikinci adres' });
  assert.deepEqual(urls[1], ['https://ikinci-adres.trycloudflare.com', true]);
  const exited = new Promise((r) => procs[1].once('exit', r));
  sup.stop();
  assert.equal(procs[1].killed, true);
  // Olmamasi gereken olay icin pencere: oldurulen surecin cikisi islendikten sonra yeniden deneme araliginin (20 ms)
  // birkac kati beklenir; burada beklenecek bir olay yok
  await exited;
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(procs.length, 2, 'stop sonrasi yeniden acilmamali');
  assert.equal(downs, 1);
});

test('genel-12: saglik denetimi gecmezse tunel surecini oldurur; denemeler biterse vazgecer', async () => {
  const { procs, spawnImpl } = fakeSpawner();
  const logs = [];
  let gaveUp = 0;
  const sup = createTunnelSupervisor({
    cloudflared: 'x', localUrl: 'http://localhost:1', spawnImpl, healthy: async () => false, retryDelaysMs: [5],
    log: (tr, en) => logs.push([tr, en]), onGiveUp: () => { gaveUp++; },
  });
  const started = sup.start();
  procs[0].stdout.write('https://a.trycloudflare.com');
  assert.equal(await started, null);
  assert.equal(procs[0].killed, true);
  sup.stop(); // v34: ilk acilis basarisizsa arka planda yeniden dener; burada durdurulur
  // canli tunel duser, tek yeniden deneme de basarisiz: vazgecilir
  const sup2 = createTunnelSupervisor({
    cloudflared: 'x', localUrl: 'http://localhost:1', spawnImpl, healthy: async () => true, retryDelaysMs: [5], urlTimeoutMs: 30,
    log: (tr, en) => logs.push([tr, en]), onGiveUp: () => { gaveUp++; },
  });
  const s2 = sup2.start();
  procs[1].stdout.write('https://b.trycloudflare.com');
  assert.equal(await s2, 'https://b.trycloudflare.com');
  procs[1].emit('exit', 0);
  await kosulBekle(() => gaveUp >= 1, { ne: 'vazgecme' });
  assert.equal(procs.length, 3);
  assert.equal(procs[2].killed, true, 'adres vermeyen yeni surec sure dolunca oldurulmeli');
  assert.equal(gaveUp, 1);
  assert.ok(logs.some(([tr, en]) => /yeniden açılamadı/.test(tr) && /could not be reopened/.test(en)));
  sup2.stop();
});

test('v34 tunel: cloudflared "Registered tunnel connection" deyince canli (yerel saglik denetimi beklenmez); her denemede http2', async () => {
  const { procs, spawnImpl } = fakeSpawner();
  const args = [];
  const sp = (cmd, a, o) => { args.push(a); return spawnImpl(cmd, a, o); };
  const urls = [];
  const sup = createTunnelSupervisor({
    cloudflared: 'x', localUrl: 'http://localhost:1', spawnImpl: sp, healthy: () => new Promise(() => {}), retryDelaysMs: [5, 5],
    onUrl: (u, o) => urls.push([u, o]), log: () => {},
  });
  const started = sup.start();
  procs[0].stderr.write('INF |  https://kurum-agi.trycloudflare.com  |\n');
  procs[0].stderr.write('INF Registered tunnel connection connIndex=0 location=ist03 protocol=http2\n');
  assert.equal(await started, 'https://kurum-agi.trycloudflare.com', 'saglik denetimi hic bitmese de canli');
  assert.deepEqual(args[0].slice(0, 4), ['tunnel', '--no-autoupdate', '--protocol', 'http2']);
  assert.deepEqual(urls[0][1], { restored: false, late: false });
  // tunel duser, yeniden acilis yine http2 ile (kurum aginda QUIC kapali); baglanti adresinden once gelse de canli
  procs[0].emit('exit', 1);
  await kosulBekle(() => procs.length >= 2, { ne: 'yeniden acilan tunel' });
  assert.deepEqual(args[1].slice(2, 4), ['--protocol', 'http2']);
  procs[1].stderr.write('INF Registered tunnel connection connIndex=0\n');
  procs[1].stderr.write('INF https://ikinci.trycloudflare.com\n');
  await kosulBekle(() => urls.length >= 2, { ne: 'ikinci adres' });
  assert.deepEqual(urls[1], ['https://ikinci.trycloudflare.com', { restored: true, late: false }]);
  sup.stop();
});

test('v34 tunel: ilk acilis basarisizsa site yerelde acik kalir, tunel arka planda denenir; gelen adres "gec" adrestir; cloudflared ciktisi kayda yazilir', async () => {
  const { procs, spawnImpl } = fakeSpawner();
  const urls = [];
  const logFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-tunel-')), 'tunel-son.log');
  const sup = createTunnelSupervisor({
    cloudflared: 'x', localUrl: 'http://localhost:1', spawnImpl, healthy: async () => false, retryDelaysMs: [5, 5], urlTimeoutMs: 40,
    onUrl: (u, o) => urls.push([u, o]), log: () => {}, logFile,
  });
  const started = sup.start();
  procs[0].stderr.write('ERR Failed to dial a quic connection\n');
  assert.equal(await started, null, 'adres gelmedi: null');
  assert.equal(procs[0].killed, true);
  await kosulBekle(() => procs.length >= 2, { ne: 'arka planda yeniden deneme' });
  procs[1].stderr.write('INF https://gec.trycloudflare.com\nINF Registered tunnel connection connIndex=0\n');
  await kosulBekle(() => urls.length >= 1, { ne: 'gec adres' });
  assert.deepEqual(urls[0], ['https://gec.trycloudflare.com', { restored: false, late: true }]);
  sup.stop();
  const kayit = fs.readFileSync(logFile, 'utf8');
  assert.match(kayit, /Failed to dial a quic connection/);
  assert.match(kayit, /cloudflared tunnel --no-autoupdate --protocol http2 --url http:\/\/localhost:1/);
  assert.doesNotMatch(kayit, /--protocol quic/);
  assert.equal((kayit.match(/--protocol http2/g) || []).length, 2, 'iki deneme de http2');
});

test('v34 tunel: kayit dosyasi veri klasorunun yaninda (komite dosyalarina karismaz)', async () => {
  const { tunnelLogFile } = await import('../../tools/baslat/baslat.mjs');
  assert.equal(tunnelLogFile(path.join('C:', 'X', 'NomosMap', 'data')), path.join(path.resolve(path.join('C:', 'X', 'NomosMap')), 'tunel-son.log'));
});

test('genel-12: kapanis zaman asiminda iki dilli uyari ve sifirdan farkli cikis kodu', async () => {
  const warns = [];
  const codes = [];
  const opts = { timeoutMs: 30, exit: (c) => codes.push(c), warn: (tr, en) => warns.push([tr, en]) };
  assert.equal(await shutdownWithTimeout({ close: () => new Promise(() => {}) }, opts), 1);
  assert.match(warns[0][0], /kaydedilemedi/);
  assert.match(warns[0][1], /could not be saved/);
  assert.equal(await shutdownWithTimeout({ close: async () => { throw new Error('disk'); } }, opts), 1);
  assert.equal(await shutdownWithTimeout({ close: async () => {} }, opts), 0);
  assert.deepEqual(codes, [1, 1, 0]);
});

// ---------------------------------------------------------------- 13: engines

test('genel-13: package.json engines testlerin istedigi Node surumuyle uyumlu', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.engines.node, '^22.15.0 || >=23.5.0');
  const mod = await import('node:module');
  assert.equal(typeof mod.registerHooks, 'function', 'testler registerHooks (Node 22.15 / 23.5) ister');
});
