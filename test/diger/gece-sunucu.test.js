// Gece turu 9 Kasim 2026 sunucu ve barindirma maddeleri (docs/denetim/gece-2026-11-09/KARARLAR.md "Sunucu ve
// barindirma" 1-17): kilit, kurulum anahtari, oturum tavanlari, arsiv sifre denetimi, disk, soket el sikismasi,
// Kriz Masasi sifresi, saglik, LAN, hata yakalayici, acilis uyarilari, yapi kimligi ve onbellek, isci bellegi,
// akisli disa aktarma, kucuk sizinti duzeltmeleri, CSP ve baslatici anahtari.
// Her sunucu os.tmpdir() altinda gecici veri klasoruyle 127.0.0.1'de port 0'da acilir; tunel acilmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { io as ioc } from 'socket.io-client';
import {
  startServer, startupLines, startupWarnings, CSP_POLICY, untrustedForwardWatcher, UNTRUSTED_FORWARD_WARNING,
} from '../../server/index.js';
import { LOCK_FILE } from '../../server/lock.js';
import { createDb } from '../../server/db.js';
import {
  applyOp, newSessionData, makeProfile, SESSION_MAX_ITEMS, SESSION_MAX_COORDS, IMPORT_MAX_ITEMS,
} from '../../server/ops.js';
import { createRoutes, noLanFromEnv, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { ADMIN_OP_RATE_MAX } from '../../server/realtime.js';
import { hashPassword, issueToken, resolveToken, revokeTokenHash } from '../../server/auth.js';
import { warHeapMbFromEnv, WAR_WORKER_HEAP_MB } from '../../server/war-runner.js';
import { ensureSetupKey, generateSetupKey, SETUP_KEY_FILE } from '../../tools/baslat/baslat.mjs';
import {
  APP_NAME, seedLayers, normalizeItem, normalizeLayer, normalizeCountryOverride, normalizeGroup,
} from '../../shared/schema.js';
import { viewOfItem, viewOfLayer, viewOfCountry } from '../../shared/visibility.js';
import { simulateBattle } from '../../shared/combat.js';
import { bariyer } from '../yardimcilar/bekle.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const tmp = (p = 'nomos-gece-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const bilingual = (data) => !!data && typeof data.error === 'string' && typeof data.errorEn === 'string'
  && data.error.length > 0 && data.errorEn.length > 0 && data.error !== data.errorEn;

// ---------------------------------------------------------------- yardimcilar

async function withServer(opts, fn) {
  const dataDir = opts.dataDir || tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base,
    srv,
    dataDir,
    async http(method, url, body, { token, headers = {}, raw = false } = {}) {
      const h = { Accept: 'application/json', ...headers };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      if (token) h.Authorization = `Bearer ${token}`;
      const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : (raw ? body : JSON.stringify(body)) });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text, headers: res.headers };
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

const ADMIN_PW = 'gizli-sifre-26';
const newSession = (api, name = 'Gece', extra = {}, headers = {}) => api.http('POST', '/api/sessions',
  { name, adminUsername: 'masa', adminPassword: ADMIN_PW, ...extra }, { headers });
const remote = { 'X-Forwarded-For': '203.0.113.9' }; // tunel/vekil arkasindan gelen istek (yerel sayilmaz)
const smallProject = () => ({
  format: PROJECT_FORMAT,
  version: PROJECT_VERSION,
  name: 'Ice',
  profiles: [{ username: 'masa', role: 'admin', passHash: FAKE_HASH }],
});

// ---------------------------------------------------------------- 1. kilit

test('gece-1: konteynerde cokmeden kalan, bu surecin pid ve makine adini tasiyan eski kilit sunucuyu durdurmaz', async () => {
  const dataDir = tmp('nomos-gece-kilit-');
  try {
    const lockFile = path.join(dataDir, LOCK_FILE);
    fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, host: os.hostname(), token: 'onceki-yasam', port: 3000 }));
    const old = new Date(Date.now() - 10 * 60 * 1000);
    fs.utimesSync(lockFile, old, old);
    const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
    try {
      const info = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
      assert.notEqual(info.token, 'onceki-yasam', 'kilit yeniden alindi');
      // Ayni surecte ikinci sunucu hala reddedilir (kilit bu surecte tutuluyor)
      await assert.rejects(startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 }),
        (e) => e.code === 'NOMOS_LOCKED');
    } finally {
      await srv.close();
    }
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- 2. kurulum anahtari

test('gece-2: kurulum anahtari yerel istege sorulmaz; tunelden gelen komite acma anahtar ister (govde ya da baslik)', async () => {
  await withServer({ setupKey: 'ANAH-TAR-2026' }, async (api) => {
    let info = await api.http('GET', '/api/info');
    assert.equal(info.data.setupKeyRequired, false, 'yerel istek anahtarsiz');
    info = await api.http('GET', '/api/info', undefined, { headers: remote });
    assert.equal(info.data.setupKeyRequired, true, 'tunelden gelen istek anahtar ister');

    assert.equal((await newSession(api, 'Yerel')).status, 201, 'kullanicinin kendi bilgisayari degismez');

    const none = await newSession(api, 'Uzak', {}, remote);
    assert.equal(none.status, 403);
    assert.ok(bilingual(none.data));
    assert.match(none.data.error, /kurulum anahtarı gerekli/);
    const wrong = await newSession(api, 'Uzak', { setupKey: 'YANLIS' }, remote);
    assert.equal(wrong.status, 403);
    assert.match(wrong.data.errorEn, /setup key is wrong/);
    assert.equal((await newSession(api, 'Uzak', { setupKey: ' ANAH-TAR-2026 ' }, remote)).status, 201, 'govdede anahtar');
    assert.equal((await newSession(api, 'Uzak2', {}, { ...remote, 'X-Nomos-Setup-Key': 'ANAH-TAR-2026' })).status, 201, 'baslikta anahtar');
    // Diger yonlendirme basliklari da yerel saymaz
    for (const h of [{ 'CF-Connecting-IP': '198.51.100.4' }, { Forwarded: 'for=198.51.100.4' }, { 'X-Real-IP': '198.51.100.4' }]) {
      assert.equal((await newSession(api, 'Uzak3', {}, h)).status, 403, JSON.stringify(h));
    }
  });
});

test('gece-2: yanlis kurulum anahtari olusturma sinirlayicisina sayilir', async () => {
  await withServer({ setupKey: 'ANAH-TAR-2026', limits: { createPerHour: 3 } }, async (api) => {
    for (let i = 0; i < 3; i++) assert.equal((await newSession(api, 'X', { setupKey: `yanlis${i}` }, remote)).status, 403);
    const blocked = await newSession(api, 'X', { setupKey: 'ANAH-TAR-2026' }, remote);
    assert.equal(blocked.status, 429);
    assert.ok(blocked.headers.get('retry-after'));
  });
});

test('gece-2: ice aktarmada anahtar yalniz baslikta ve govde ayristirilmadan once denetlenir', async () => {
  await withServer({ setupKey: 'ANAH-TAR-2026' }, async (api) => {
    // Bozuk JSON: govde ayristirilsaydi 400 "Gecersiz JSON" donerdi; anahtar once denetlendigi icin 403
    const early = await api.http('POST', '/api/sessions/import', '{bozuk', { headers: remote, raw: true });
    assert.equal(early.status, 403);
    assert.ok(bilingual(early.data));
    // Govdedeki setupKey ice aktarmada sayilmaz (baslik sozlesmesi)
    const inBody = await api.http('POST', '/api/sessions/import', { setupKey: 'ANAH-TAR-2026', project: smallProject() }, { headers: remote });
    assert.equal(inBody.status, 403);
    const ok = await api.http('POST', '/api/sessions/import', { project: smallProject() }, { headers: { ...remote, 'X-Nomos-Setup-Key': 'ANAH-TAR-2026' } });
    assert.equal(ok.status, 201, JSON.stringify(ok.data));
    // Yerel ice aktarma anahtarsiz
    assert.equal((await api.http('POST', '/api/sessions/import', { project: smallProject() })).status, 201);
  });
});

test('gece-2: anahtar verilmezse NOMOS_SETUP_KEY her istekte okunur (baslatici tuneli acarken sonradan yazar)', async () => {
  const saved = process.env.NOMOS_SETUP_KEY;
  delete process.env.NOMOS_SETUP_KEY;
  try {
    await withServer({}, async (api) => {
      assert.equal((await api.http('GET', '/api/info', undefined, { headers: remote })).data.setupKeyRequired, false);
      assert.equal((await newSession(api, 'Acik', {}, remote)).status, 201, 'anahtar yokken bugunku davranis');
      process.env.NOMOS_SETUP_KEY = 'SONRADAN-1';
      assert.equal((await api.http('GET', '/api/info', undefined, { headers: remote })).data.setupKeyRequired, true);
      assert.equal((await newSession(api, 'Kapali', {}, remote)).status, 403);
      assert.equal((await newSession(api, 'Kapali', { setupKey: 'SONRADAN-1' }, remote)).status, 201);
    });
  } finally {
    if (saved === undefined) delete process.env.NOMOS_SETUP_KEY; else process.env.NOMOS_SETUP_KEY = saved;
  }
});

test('gece-2: baslatici anahtari bir kez uretir, veri klasorunde saklar; ortam degiskeni varsa onu kullanir', () => {
  const dir = tmp('nomos-gece-anahtar-');
  try {
    assert.match(generateSetupKey(), /^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/);
    const a = ensureSetupKey(dir, {});
    assert.equal(a.created, true);
    assert.equal(a.file, path.join(dir, SETUP_KEY_FILE));
    assert.ok(fs.readFileSync(a.file, 'utf8').includes(a.key));
    const b = ensureSetupKey(dir, {});
    assert.equal(b.created, false);
    assert.equal(b.key, a.key, 'sonraki acilista ayni anahtar');
    const c = ensureSetupKey(dir, { NOMOS_SETUP_KEY: ' ortamdan ' });
    assert.deepEqual([c.key, c.fromEnv, c.file], ['ortamdan', true, null]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('gece-2/11: acilis uyarilari iki dilli (TRUST_PROXY=true, anahtarsiz production, kapali soket jetonu)', () => {
  assert.deepEqual(startupWarnings({}), []);
  const tp = startupWarnings({ TRUST_PROXY: 'true' });
  assert.equal(tp.length, 2);
  assert.match(tp[0], /UYARI: TRUST_PROXY=true/);
  assert.match(tp[1], /WARNING: With TRUST_PROXY=true/);
  assert.deepEqual(startupWarnings({ TRUST_PROXY: '1' }), []);
  assert.equal(startupWarnings({ NODE_ENV: 'production' }).length, 2);
  assert.match(startupWarnings({ NODE_ENV: 'production' })[1], /NOMOS_SETUP_KEY is not set/);
  assert.deepEqual(startupWarnings({ NODE_ENV: 'production', NOMOS_SETUP_KEY: 'uzun-anahtar-2026-gece' }), []);
  assert.equal(startupWarnings({ NOMOS_SOCKET_AUTH: '0' }).length, 2);
});

test('D-6 sonrasi: TRUST_PROXY yokken yonlendirilmis istek bir kez iki dilli uyari yazar', () => {
  const lines = [];
  const watch = untrustedForwardWatcher((l) => lines.push(l));
  assert.equal(watch({ headers: { host: 'localhost:3000' } }), false);
  assert.equal(lines.length, 0);
  assert.equal(watch({ headers: { 'cf-connecting-ip': '203.0.113.9' } }), true);
  assert.deepEqual(lines, UNTRUSTED_FORWARD_WARNING);
  assert.match(lines[0], /UYARI: .*TRUST_PROXY=loopback/);
  assert.match(lines[1], /WARNING: .*TRUST_PROXY=loopback/);
  // Ikinci yonlendirilmis istek yeniden yazmaz
  assert.equal(watch({ headers: { 'x-forwarded-for': '203.0.113.10' } }), false);
  assert.equal(lines.length, 2);
  // Bos degerli baslik da yonlendirilmis sayilir (FORWARD_HEADERS kurali)
  const lines2 = [];
  assert.equal(untrustedForwardWatcher((l) => lines2.push(l))({ headers: { forwarded: '' } }), true);
});

// ---------------------------------------------------------------- 3. oturum tavanlari ve op sikligi

function capSession() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Tavan', admin });
  s.layers = seedLayers();
  return { s, admin, layerId: s.layers[0].id };
}
const marker = (layerId, title = 'M') => ({ type: 'marker', layerId, title, geometry: { type: 'Point', coordinates: [35, 33] } });

test('gece-3: oturum oge tavani Kriz Masasina da uygulanir; yalniz buyuten islem reddedilir', () => {
  const { s, admin, layerId } = capSession();
  for (let i = 0; i < SESSION_MAX_ITEMS - 1; i++) {
    s.items.push({ id: `i_dolgu${String(i).padStart(6, '0')}`, type: 'marker', layerId, geometry: { type: 'Point', coordinates: [0, 0] } });
  }
  const last = applyOp(s, admin, { kind: 'item:create', item: marker(layerId, 'Son') }).data.item;
  assert.equal(s.items.length, SESSION_MAX_ITEMS);
  assert.throws(() => applyOp(s, admin, { kind: 'item:create', item: marker(layerId) }),
    (e) => /en fazla 20000 öğe/.test(e.message) && /at most 20000 items/.test(e.messageEn));
  assert.throws(() => applyOp(s, admin, { kind: 'bulk:import', items: [marker(layerId)] }), /20000 öğe/);
  assert.equal(s.items.length, SESSION_MAX_ITEMS, 'reddedilen toplu ice aktarma hicbir sey eklemez');
  applyOp(s, admin, { kind: 'item:update', id: last.id, patch: { title: 'Degisti' } });
  applyOp(s, admin, { kind: 'item:delete', id: last.id });
  applyOp(s, admin, { kind: 'item:create', item: marker(layerId, 'Yeniden') });
});

test('gece-3: oturum koordinat tavani; buyuyen guncelleme reddedilir, kucultme ve silme gecer', () => {
  const { s, admin, layerId } = capSession();
  const small = applyOp(s, admin, { kind: 'item:create', item: { type: 'line', layerId, geometry: { type: 'LineString', coordinates: [[35, 33], [36, 34]] } } }).data.item;
  // Ayni nokta dizisini paylasan dolgu ogeleri (bellek kucuk kalir): toplam tam tavan
  const per = 150000;
  const shared = Array(per).fill([35, 33]);
  let total = 2;
  let i = 0;
  while (total + per <= SESSION_MAX_COORDS) {
    s.items.push({ id: `i_cizgi${String(i++).padStart(6, '0')}`, type: 'line', layerId, geometry: { type: 'LineString', coordinates: shared } });
    total += per;
  }
  const rest = SESSION_MAX_COORDS - total;
  if (rest >= 2) {
    s.items.push({ id: 'i_kalan000001', type: 'line', layerId, geometry: { type: 'LineString', coordinates: Array(rest).fill([35, 33]) } });
  }
  const line3 = { type: 'LineString', coordinates: [[35, 33], [36, 34], [37, 35]] };
  assert.throws(() => applyOp(s, admin, { kind: 'item:create', item: { type: 'line', layerId, geometry: line3 } }),
    (e) => /3000000 nokta/.test(e.message) && /3000000 points/.test(e.messageEn));
  assert.throws(() => applyOp(s, admin, { kind: 'item:update', id: small.id, patch: { geometry: line3 } }), /3000000 nokta/);
  applyOp(s, admin, { kind: 'item:update', id: small.id, patch: { title: 'Yalniz ad' } });
  assert.throws(() => applyOp(s, admin, { kind: 'item:create', item: marker(layerId) }), /3000000 nokta/, 'tek noktali isaret de buyutur');
  assert.throws(() => applyOp(s, admin, { kind: 'bulk:import', items: [marker(layerId)] }), /3000000 nokta/);
  applyOp(s, admin, { kind: 'item:delete', id: small.id });
  applyOp(s, admin, { kind: 'item:create', item: marker(layerId) });
});

test('gece-3: ornek KML dosyalari ve toplu ice aktarma tavanlarin cok altinda', () => {
  for (const name of ['lebanon.kml', 'algeria.kml']) {
    const text = fs.readFileSync(path.join(ROOT, 'ornekler', name), 'utf8');
    const placemarks = (text.match(/<Placemark\b/g) || []).length;
    let coords = 0;
    for (const m of text.matchAll(/<coordinates>([\s\S]*?)<\/coordinates>/g)) coords += m[1].trim().split(/\s+/).filter(Boolean).length;
    assert.ok(placemarks > 0 && coords > 0, name);
    assert.ok(placemarks * 10 < SESSION_MAX_ITEMS && placemarks <= IMPORT_MAX_ITEMS, `${name}: ${placemarks} oge`);
    assert.ok(coords * 10 < SESSION_MAX_COORDS, `${name}: ${coords} nokta`);
  }
});

test('gece-3: Kriz Masasina gevsek op sikligi siniri (10 sn de 600)', async () => {
  await withServer({}, async (api) => {
    const created = (await newSession(api)).data;
    const A = await api.connect(created.token);
    // SPEC-v13 G-4: reddedilen op profil butcesini tuketmez; sinir kabul edilen (salt okunur) op ile sinanir
    const replies = await Promise.all(Array.from({ length: ADMIN_OP_RATE_MAX + 5 }, () => A.op('session:info')));
    const fast = replies.filter((r) => r && r.ok === false && /Çok hızlı/.test(r.error));
    assert.equal(fast.length, 5, 'yalniz sinirin ustundekiler reddedildi');
    assert.ok(replies.slice(0, ADMIN_OP_RATE_MAX).every((r) => !/Çok hızlı/.test(r.error)));
    assert.match(fast[0].errorEn, /too fast/);
  });
});

// ---------------------------------------------------------------- 4. arsivden geri getirme

test('gece-4: arsiv meta.json Kriz Masasi ozetlerini tasir; yanlis sifre buyuk dosyayi okutmaz, dogru sifre eszamansiz okur', async () => {
  await withServer({}, async (api) => {
    const created = (await newSession(api, 'Arsiv')).data;
    const sid = created.sessionId;
    let A = await api.connect(created.token);
    await A.opOk('profile:create', { username: 'delege', password: 'abcd', role: 'delegate' });
    await A.opOk('session:archive', {});
    const metaFile = path.join(api.dataDir, 'archive', sid, 'meta.json');
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    assert.equal(meta.admins.length, 1, 'yalniz Kriz Masasi profilleri');
    assert.deepEqual(Object.keys(meta.admins[0]).sort(), ['passHash', 'role', 'username']);
    assert.equal(meta.admins[0].username, 'masa');
    assert.ok(!JSON.stringify(meta).includes('tokens'));

    let reads = 0;
    const realRead = api.srv.db.readArchivedAsync;
    api.srv.db.readArchivedAsync = async (id) => { reads++; return realRead(id); };
    api.srv.db.readArchived = () => { throw new Error('arsiv dosyasi eszamanli okunmamali'); };
    const body = (password) => ({ code: created.code, username: 'masa', password });
    for (let i = 0; i < 3; i++) {
      const bad = await api.http('POST', '/api/sessions/unarchive', body('yanlis-sifre'));
      assert.equal(bad.status, 401);
      assert.ok(bilingual(bad.data));
    }
    const delegateTry = await api.http('POST', '/api/sessions/unarchive', { code: created.code, username: 'delege', password: 'abcd' });
    assert.equal(delegateTry.status, 401, 'delege arsivi acamaz');
    assert.equal(reads, 0, 'yanlis bilgiyle buyuk dosya hic okunmadi');
    const good = await api.http('POST', '/api/sessions/unarchive', body(ADMIN_PW));
    assert.equal(good.status, 200, JSON.stringify(good.data));
    assert.equal(reads, 1);
    assert.ok(api.srv.db.get(sid));
    assert.equal(fs.existsSync(metaFile), false);

    // Eski arsiv (meta.json'da ozet yok): ilk denemede bir kez buyuk dosyadan cikarilip yazilir
    A = await api.connect(good.data.token);
    await A.opOk('session:archive', {});
    const m2 = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    delete m2.admins;
    fs.writeFileSync(metaFile, JSON.stringify(m2));
    reads = 0;
    assert.equal((await api.http('POST', '/api/sessions/unarchive', body('yanlis-sifre'))).status, 401);
    const m3 = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    assert.equal(m3.admins.length, 1, 'ozetler bir kez yazildi');
    assert.equal(m3.code, created.code);
    assert.equal(reads, 0);
    assert.equal((await api.http('POST', '/api/sessions/unarchive', body(ADMIN_PW))).status, 200);
  });
});

// ---------------------------------------------------------------- 5. disk

test('gece-5: bos yer az ise komite acma ve ice aktarma iki dilli 507', async () => {
  await withServer({ limits: { minFreeBytes: Number.MAX_SAFE_INTEGER } }, async (api) => {
    const r = await newSession(api);
    assert.equal(r.status, 507);
    assert.ok(bilingual(r.data));
    assert.match(r.data.error, /diskinde yer kalmadı/);
    const imp = await api.http('POST', '/api/sessions/import', { project: smallProject() });
    assert.equal(imp.status, 507);
  });
});

test('gece-5: arsiv + cop tavani yeni komiteyi durdurur, hicbir sey silinmez; acilista yeniden sayilir', async () => {
  const dataDir = tmp('nomos-gece-depo-');
  try {
    await withServer({ dataDir, keepDir: true, limits: { maxStored: 2 } }, async (api) => {
      const a = (await newSession(api, 'A')).data;
      await (await api.connect(a.token)).opOk('session:archive', {});
      const b = (await newSession(api, 'B')).data;
      await (await api.connect(b.token)).opOk('session:delete', { confirm: 'B' });
      assert.equal(api.srv.db.storedCount(), 2);
      const c = await newSession(api, 'C');
      assert.equal(c.status, 507);
      assert.match(c.data.errorEn, /archive and trash/);
      // Arsivden geri getirmek sayiyi dusurur
      assert.equal((await api.http('POST', '/api/sessions/unarchive', { code: a.code, username: 'masa', password: ADMIN_PW })).status, 200);
      assert.equal(api.srv.db.storedCount(), 1);
      assert.equal((await newSession(api, 'D')).status, 201);
    });
    assert.equal(fs.readdirSync(path.join(dataDir, 'trash')).length, 1, 'cop silinmedi');
    await withServer({ dataDir, keepDir: true }, async (api) => {
      assert.equal(api.srv.db.storedCount(), 1, 'acilista klasorlerden sayildi');
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- 6. soket el sikismasi

test('gece-6: jetonsuz ya da gecersiz jetonlu istek engine.io baglantisi acamaz', async () => {
  await withServer({}, async (api) => {
    const created = (await newSession(api)).data;
    const poll = (q) => fetch(`${api.base}/socket.io/?EIO=4&transport=polling${q}`);
    const none = await poll('');
    assert.equal(none.status, 403, 'jetonsuz el sikismasi reddedildi');
    assert.equal((await poll('&zt=uydurma-jeton-uydurma-jeton-123')).status, 403);
    // Eski parametre adi 't' artik jeton sayilmaz (engine.io polling zaman damgasiyla cakisiyordu, dogrulama D-1)
    assert.equal((await poll(`&t=${encodeURIComponent(created.token)}`)).status, 403);
    const ok = await poll(`&zt=${encodeURIComponent(created.token)}`);
    assert.equal(ok.status, 200);
    assert.ok((await ok.text()).startsWith('0{'), 'engine.io acilis paketi');
    // Yalniz auth.token ile (sorgu jetonu olmadan) baglanan istemci de reddedilir
    const sock = ioc(api.base, { auth: { token: created.token }, transports: ['websocket'], reconnection: false, forceNew: true });
    const err = await new Promise((resolve) => { sock.once('connect_error', resolve); sock.once('connect', () => resolve(null)); });
    sock.disconnect();
    assert.ok(err, 'sorgu jetonu olmadan baglanti acilmadi');
    // Jetonun gecerliligi REST'ten sorulabilir (istemci baglanti hatasinin nedenini ayirir)
    assert.equal((await api.http('GET', '/api/auth/check', undefined, { token: created.token })).status, 200);
    const bad = await api.http('GET', '/api/auth/check', undefined, { token: 'uydurma-jeton-uydurma-jeton-123' });
    assert.equal(bad.status, 401);
    assert.ok(bilingual(bad.data));
    assert.equal(bad.headers.get('cache-control'), 'no-store');
  });
});

test('gece-6: NOMOS_SOCKET_AUTH=0 (socketAuth false) yalniz gelistirme icin sorgu jetonunu istemez; io.use yine denetler', async () => {
  await withServer({ socketAuth: false }, async (api) => {
    const created = (await newSession(api)).data;
    const sock = ioc(api.base, { auth: { token: created.token }, transports: ['websocket'], reconnection: false, forceNew: true });
    const st = await new Promise((resolve, reject) => { sock.once('state', resolve); sock.once('connect_error', reject); });
    sock.disconnect();
    assert.ok(st.session);
    const bad = ioc(api.base, { auth: { token: 'yok' }, transports: ['websocket'], reconnection: false, forceNew: true });
    const err = await new Promise((resolve) => { bad.once('connect_error', resolve); bad.once('connect', () => resolve(null)); });
    bad.disconnect();
    assert.match(String(err && err.message), /auth/);
  });
});

// ---------------------------------------------------------------- 7. Kriz Masasi sifresi

test('gece-7: yeni Kriz Masasi sifresi en az 8; taraf sifresi 4; eski kisa sifre giriste gecerli', async () => {
  await withServer({}, async (api) => {
    const short = await api.http('POST', '/api/sessions', { name: 'Kisa', adminUsername: 'masa', adminPassword: 'abc1234' });
    assert.equal(short.status, 400);
    assert.ok(bilingual(short.data));
    assert.match(short.data.error, /Kriz Masası şifresi 8/);
    const created = (await newSession(api, 'Uzun')).data;
    const A = await api.connect(created.token);
    const me = A.state().me.id;
    const d = await A.opOk('profile:create', { username: 'taraf', password: 'abcd', role: 'delegate' });
    await A.opOk('profile:update', { id: d.profile.id, patch: { password: 'wxyz' } });
    const r = await A.op('profile:update', { id: me, patch: { password: 'kisa12' } });
    assert.equal(r.ok, false);
    assert.match(r.errorEn, /Crisis Staff password must be between 8/);
    const adminShort = await A.op('profile:create', { username: 'masa2', password: 'abcd123', role: 'admin' });
    assert.equal(adminShort.ok, false);
    // Eski komitedeki kisa Kriz Masasi sifresi (kayit uyumu)
    const s = api.srv.db.get(created.sessionId);
    s.profiles.find((p) => p.id === me).passHash = await hashPassword('abcd');
    const login = await api.http('POST', '/api/login', { code: created.code, username: 'masa', password: 'abcd' });
    assert.equal(login.status, 200);
  });
});

// ---------------------------------------------------------------- 8. saglik

test('gece-8: saglik ucu no-store; kilit kaybi ya da ust uste kayit hatasi 503, name korunur', async () => {
  await withServer({}, async (api) => {
    let h = await api.http('GET', '/api/health');
    assert.equal(h.status, 200);
    assert.deepEqual(h.data, { ok: true, name: APP_NAME });
    assert.equal(h.headers.get('cache-control'), 'no-store');
    const realFailures = api.srv.db.writeFailures;
    api.srv.db.writeFailures = () => 3;
    h = await api.http('GET', '/api/health');
    assert.equal(h.status, 503);
    assert.equal(h.data.name, APP_NAME);
    assert.equal(h.data.ok, false);
    assert.ok(bilingual(h.data));
    api.srv.db.writeFailures = realFailures;
    assert.equal((await api.http('GET', '/api/health')).status, 200);
    // Kilit baska bir sunucuya gecti
    fs.writeFileSync(path.join(api.dataDir, LOCK_FILE), JSON.stringify({ pid: process.pid + 7, host: os.hostname(), token: 'baska', port: 1 }));
    api.srv.lock.check();
    h = await api.http('GET', '/api/health');
    assert.equal(h.status, 503);
    assert.equal(h.data.name, APP_NAME);
    assert.match(h.data.errorEn, /not held by this server/);
  });
});

test('gece-8: db ust uste dusen kayitlari sayar, basarili kayit sifirlar', async () => {
  const dataDir = tmp('nomos-gece-kayit-');
  try {
    const db = createDb(dataDir);
    db.load();
    const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
    const s = db.add(newSessionData({ name: 'Kayit', admin }));
    await db.flush();
    assert.equal(db.writeFailures(), 0);
    const sessionsDir = path.join(dataDir, 'sessions');
    fs.rmSync(sessionsDir, { recursive: true, force: true });
    fs.writeFileSync(sessionsDir, 'klasor yerine dosya'); // yazim duser
    for (let i = 1; i <= 3; i++) {
      db.save(s.id);
      await db.flush();
      assert.equal(db.writeFailures(), i);
    }
    fs.rmSync(sessionsDir, { force: true });
    db.save(s.id);
    await db.flush();
    assert.equal(db.writeFailures(), 0);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- 9. LAN listesi

test('gece-9: NOMOS_NO_LAN=1 iken /api/info lan listesi bos ve acilis mesajinda Wi-Fi satiri yok', async () => {
  const saved = process.env.NOMOS_NO_LAN;
  const fakeDb = { all: () => [].values(), count: () => 0, root: null };
  const app = express();
  app.use('/api', createRoutes({ db: fakeDb, realtime: null, mymaps: null, bindHost: '0.0.0.0' }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    process.env.NOMOS_NO_LAN = '1';
    assert.equal(noLanFromEnv(), true);
    const info = await (await fetch(`http://127.0.0.1:${server.address().port}/api/info`)).json();
    assert.deepEqual(info.lan, []);
    const lines = startupLines({ host: '0.0.0.0', port: 3000, backupIntervalMs: 0 });
    assert.equal(lines.length, 2, 'yalniz yedek ve bu bilgisayar satiri');
    delete process.env.NOMOS_NO_LAN;
    assert.equal(noLanFromEnv(), false);
  } finally {
    server.close();
    if (saved === undefined) delete process.env.NOMOS_NO_LAN; else process.env.NOMOS_NO_LAN = saved;
  }
});

// ---------------------------------------------------------------- 10. hata yakalayici

test('gece-10: bozuk yuzde kodlamasi iki dilli 400, yigin izi ve dosya yolu yok', async () => {
  await withServer({}, async (api) => {
    const a = await api.http('GET', '/mymaps/glyph/%E0.png');
    assert.equal(a.status, 400);
    assert.match(a.headers.get('content-type'), /text\/plain/);
    assert.equal(a.text, 'Geçersiz istek / Bad request');
    for (const leak of ['URIError', 'at ', ROOT, 'node_modules']) assert.equal(a.text.includes(leak), false, leak);
    const b = await api.http('GET', '/api/sessions/%E0/export');
    assert.equal(b.status, 400);
    assert.deepEqual(b.data, { error: 'Geçersiz istek', errorEn: 'Bad request' });
  });
});

// ---------------------------------------------------------------- 12. yapi kimligi ve onbellek

test('gece-12: buildId /api/info ve tam durumun ust duzeyinde (delegede de); /vendor ve /data her acilista denetlenir', async () => {
  await withServer({}, async (api) => {
    assert.match(api.srv.buildId, /^\d+\.\d+\.\d+-[a-z0-9]+$/);
    const info = await api.http('GET', '/api/info');
    assert.equal(info.data.buildId, api.srv.buildId);
    const created = (await newSession(api)).data;
    const A = await api.connect(created.token);
    assert.equal(A.state().buildId, api.srv.buildId);
    await A.opOk('profile:create', { username: 'taraf', password: 'abcd', role: 'delegate' });
    const login = await api.http('POST', '/api/login', { code: created.code, username: 'taraf', password: 'abcd' });
    const D = await api.connect(login.data.token);
    assert.equal(D.state().buildId, api.srv.buildId);
    for (const url of ['/data/places.json', '/vendor/leaflet/leaflet.js', '/js/main.js']) {
      for (const enc of ['gzip', 'identity']) {
        const res = await fetch(api.base + url, { headers: { 'Accept-Encoding': enc } });
        await res.arrayBuffer();
        assert.equal(res.status, 200, url);
        assert.equal(res.headers.get('cache-control'), 'public, max-age=0', `${url} ${enc}`);
        assert.ok(res.headers.get('etag'), `${url} ${enc} etag`);
      }
    }
  });
});

// ---------------------------------------------------------------- 13. isci bellegi

test('gece-13: NOMOS_WAR_HEAP_MB savas iscisinin bellek tavanini verir; gecersiz deger varsayilana duser', () => {
  assert.equal(warHeapMbFromEnv({}), WAR_WORKER_HEAP_MB);
  assert.equal(warHeapMbFromEnv({ NOMOS_WAR_HEAP_MB: '384' }), 384);
  for (const bad of ['', 'abc', '10', '99999', '12.5']) assert.equal(warHeapMbFromEnv({ NOMOS_WAR_HEAP_MB: bad }), WAR_WORKER_HEAP_MB, bad);
});

// ---------------------------------------------------------------- 14. akisli disa aktarma

// Eski uygulamanin urettigi metin: butun dosya tek JSON.stringify (routes.js gece oncesi)
async function legacyExport(srv, sid, exportedAt) {
  const s = srv.db.get(sid);
  const { tokens, intelSalt, ...rest } = s;
  const rounds = [];
  for (const n of s.snapshots) {
    const data = n.data || (await srv.db.snapshots.read(sid, n.id))?.data;
    if (!data) continue;
    rounds.push({ id: n.id, name: n.name || '', nameEn: n.nameEn || '', createdAt: n.createdAt, by: n.by || '', ...(n.auto === true ? { auto: true } : {}), data });
  }
  rest.snapshots = rounds;
  return JSON.stringify({ format: PROJECT_FORMAT, version: PROJECT_VERSION, exportedAt, app: APP_NAME, ...rest });
}

test('gece-14: proje dosyasi akisla yazilir, eski bicimle bayt bayt ayni; ice aktarma ayni dosyayi okur', async () => {
  await withServer({}, async (api) => {
    const created = (await newSession(api, 'Akis')).data;
    const sid = created.sessionId;
    const A = await api.connect(created.token);
    const layerId = A.state().layers[0]?.id || (await A.opOk('layer:create', { layer: { name: 'K' } })).layer.id;
    for (let i = 0; i < 5; i++) await A.opOk('item:create', { item: marker(layerId, `Oge ${i} "tirnak" ğüş`) });
    for (let i = 0; i < 3; i++) await A.opOk('snapshot:create', { name: `Tur ${i}` });
    // Eski bicimde (icerigi baslikta tasiyan) tur da disa aktarilir
    const s = api.srv.db.get(sid);
    s.snapshots.push({ id: 'n_eskitur0001', name: 'Eski', nameEn: 'Old', createdAt: 5, by: '', data: { items: [], layers: [] } });
    // Bekleyen gecikmeli kayit once bitsin (SPEC-v11 G-1): kayit `savedAt` alanini degistirir; disa aktarma ile
    // asagidaki karsilastirma metni arasina girerse iki metin yalniz o alanda ayrisir (yuk altinda oluyordu).
    await api.srv.db.flush();
    const res = await api.http('GET', `/api/sessions/${sid}/export`, undefined, { token: created.token });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.match(res.headers.get('content-type'), /application\/json/);
    const parsed = JSON.parse(res.text);
    assert.equal(res.text, await legacyExport(api.srv, sid, parsed.exportedAt), 'bicim birebir ayni');
    assert.equal(parsed.snapshots.length, 4);
    assert.equal('tokens' in parsed || 'intelSalt' in parsed, false);
    const imp = await api.http('POST', '/api/sessions/import', { project: parsed });
    assert.equal(imp.status, 201, JSON.stringify(imp.data));
    const copy = api.srv.db.get(imp.data.sessionId);
    assert.equal(copy.items.length, s.items.length);
    assert.equal(copy.snapshots.length, 4);
  });
});

test('gece-14: siniri asan dosyada uyari basta ve bayt sayisi kesin; ayni anda ikinci disa aktarma 503', async () => {
  await withServer({ limits: { importBytes: 6000 } }, async (api) => {
    const created = (await newSession(api, 'Buyuk')).data;
    const sid = created.sessionId;
    const A = await api.connect(created.token);
    const layerId = (await A.opOk('layer:create', { layer: { name: 'K' } })).layer.id;
    for (let i = 0; i < 4; i++) await A.opOk('item:create', { item: { ...marker(layerId), description: 'x'.repeat(900) } });
    await A.opOk('snapshot:create', { name: 'Tur' });
    await api.srv.db.flush(); // G-1: yukaridaki testle ayni neden
    const res = await api.http('GET', `/api/sessions/${sid}/export`, undefined, { token: created.token });
    assert.equal(res.status, 200);
    assert.ok(res.text.startsWith('{"tooLargeToImport":'));
    const parsed = JSON.parse(res.text);
    const original = await legacyExport(api.srv, sid, parsed.exportedAt);
    assert.equal(parsed.tooLargeToImport.bytes, Buffer.byteLength(original));
    assert.equal(parsed.tooLargeToImport.limit, 6000);
    assert.ok(bilingual({ error: parsed.tooLargeToImport.message, errorEn: parsed.tooLargeToImport.messageEn }));
    assert.equal(res.text, `{"tooLargeToImport":${JSON.stringify(parsed.tooLargeToImport)},${original.slice(1)}`);
  });
  await withServer({ limits: { exportParallel: 0 } }, async (api) => {
    const created = (await newSession(api)).data;
    const res = await api.http('GET', `/api/sessions/${created.sessionId}/export`, undefined, { token: created.token });
    assert.equal(res.status, 503);
    assert.ok(bilingual(res.data));
    assert.equal(res.headers.get('retry-after'), '10');
  });
});

// ---------------------------------------------------------------- 15. kucukler

test('gece-15 D-1: oynayan catismada delegenin goremedigi ikon "bulunamadi" der (varlik kahini yok); gordugu serbest', async () => {
  const war = { simulateBattle, pairTerrain: async () => null };
  await withServer({ war }, async (api) => {
    const KM = 111.19;
    const created = (await newSession(api, 'Fx')).data;
    const A = await api.connect(created.token);
    const open = (await A.opOk('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const closed = (await A.opOk('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    const fa = (await A.opOk('faction:create', { faction: { name: 'A', color: '#2563eb' } })).faction;
    const fb = (await A.opOk('faction:create', { faction: { name: 'B', color: '#c2410c' } })).faction;
    await A.opOk('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
    const how = (await A.opOk('unitType:create', { unitType: { name: 'Obus', category: 'artillery', rangeKm: 40 } })).unitType;
    const inf = (await A.opOk('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } })).unitType;
    const mk = async (title, layer, factionId, km, forces) => (await A.opOk('item:create', {
      item: { type: 'marker', title, layerId: layer, factionId, forces, geometry: { type: 'Point', coordinates: [35 + km / KM, 33] } },
    })).item;
    const shooter = await mk('Batarya', closed.id, fa.id, 0, [{ typeId: how.id, count: 50 }]);
    const shown = await mk('Hedef', open.id, fb.id, 20, [{ typeId: inf.id, count: 500 }]);
    const p = await A.opOk('profile:create', { username: 'taraf', password: 'abcd', role: 'delegate', canEdit: true });
    await A.opOk('item:update', { id: shown.id, patch: { editors: [p.profile.id] } });
    const login = await api.http('POST', '/api/login', { code: created.code, username: 'taraf', password: 'abcd' });
    const D = await api.connect(login.data.token);
    const report = (await A.opOk('battle:strike', { shooters: [shooter.id], target: shown.id, seed: 3, salvos: 2 })).battle;
    await A.opOk('battle:apply', { id: report.id, play: true });
    const move = (id) => D.op('item:update', { id, patch: { title: 'Degisti' } });
    assert.equal((await move(shown.id)).ok, true, 'SPEC-v46 O17: sonuc yazili, gorunen ikon kilitli degil');
    await A.opOk('item:update', { id: shown.id, patch: { visibility: { mode: 'admin' }, editors: [] } });
    const hidden = await move(shown.id);
    assert.equal(hidden.ok, false);
    assert.equal(hidden.error, 'Öğe bulunamadı', 'gizlenen ikon "bulunamadi"');
    const ghost = await move(shooter.id);
    assert.equal(ghost.error, 'Öğe bulunamadı');
  });
});

test('gece-15 D-2: delegenin gorunumu degismeyen genis islemde tam durum gitmez', async () => {
  await withServer({}, async (api) => {
    const created = (await newSession(api)).data;
    const A = await api.connect(created.token);
    const secret = (await A.opOk('layer:create', { layer: { name: 'Hazirlik', visibility: { mode: 'admin' } } })).layer;
    await A.opOk('item:create', { item: marker(secret.id, 'GIZLI_BIRLIK') });
    await A.opOk('profile:create', { username: 'taraf', password: 'abcd', role: 'delegate' });
    const D = await api.connect((await api.http('POST', '/api/login', { code: created.code, username: 'taraf', password: 'abcd' })).data.token);
    const from = D.msgs.length;
    await A.opOk('layer:applyVisibility', { id: secret.id, visibility: { mode: 'admin' }, resetItems: true });
    await A.opOk('bulk:import', { items: [marker(secret.id, 'GIZLI_2')] });
    await bariyer(D);
    assert.deepEqual(D.msgs.slice(from).map((m) => m.event), [], 'delegeye hicbir sey gitmedi');
    // Gorunumu degisince yine gider
    await A.opOk('layer:applyVisibility', { id: secret.id, visibility: { mode: 'public' }, resetItems: true });
    await bariyer(D);
    const st = D.msgs.slice(from).find((m) => m.event === 'state');
    assert.ok(st && st.data.items.some((i) => i.title === 'GIZLI_BIRLIK'));
  });
});

test('gece-15 D-5: silme goc yedegini de cope tasir; yedek turu silinen komiteyi yeniden yazmaz', async () => {
  await withServer({}, async (api) => {
    const created = (await newSession(api, 'Silinecek')).data;
    const sid = created.sessionId;
    const mig = path.join(api.dataDir, 'migration-backup');
    fs.mkdirSync(mig, { recursive: true });
    fs.writeFileSync(path.join(mig, `${sid}-2026-01-01T00-00-00-000Z.json`), '{"eski":true}');
    fs.writeFileSync(path.join(mig, 's_baskakomite-2026-01-01T00-00-00-000Z.json'), '{}');
    const stale = api.srv.db.get(sid);
    const A = await api.connect(created.token);
    const res = await A.opOk('session:delete', { confirm: 'Silinecek' });
    const trashDir = path.join(api.dataDir, res.dir);
    assert.ok(fs.existsSync(path.join(trashDir, 'migration-backup', `${sid}-2026-01-01T00-00-00-000Z.json`)));
    assert.deepEqual(fs.readdirSync(mig), ['s_baskakomite-2026-01-01T00-00-00-000Z.json'], 'baska komitenin yedegi yerinde');
    assert.equal(await api.srv.backups.backupSession(stale, { force: true }), null);
    assert.equal(fs.existsSync(path.join(api.dataDir, 'backups', sid)), false, 'silinen komitenin yedek klasoru yeniden kurulmadi');
  });
});

test('gece-15 D-7: delegeye giden alan kumesi sabit listeyle karsilastirilir (yeni alan karar ister)', () => {
  // Yeni bir alan normalize ciktisina eklenince bu test duser: alan delegeye gitmeli mi? Gitmemeliyse
  // shared/visibility.js redaksiyonuna ekleyin; sonra asagidaki listeleri guncelleyin.
  const ITEM_FIELDS = ['ammo', 'arrowHead', 'battles', 'createdAt', 'createdBy', 'cutOff', 'description', 'descriptionEn', 'editors',
    'factionId', 'forces', 'forcesHidden', 'fort', 'geometry', 'icon', 'id', 'imageUrl', 'kind', 'layerId', 'linked', 'radiusKm',
    'status', 'style', 'title', 'titleEn', 'type', 'updatedAt', 'veterancy', 'visibility'];
  const ITEM_TO_DELEGATE = ['arrowHead', 'canEdit', 'createdAt', 'description', 'descriptionEn', 'forcesView', 'fortView', 'geometry',
    'icon', 'id', 'imageUrl', 'kind', 'layerId', 'mine', 'radiusKm', 'status', 'style', 'title', 'titleEn', 'type', 'updatedAt'];
  const rich = {
    id: 'i_abcdef12', layerId: 'l_abcdef12', title: 't', titleEn: 'te', description: 'd', descriptionEn: 'de',
    imageUrl: 'https://ornek.org/a.png', status: 'active', style: {}, icon: {}, visibility: { mode: 'public' },
    editors: ['p_abcdef12'], createdBy: 'p_abcdef12', createdAt: 1, factionId: 'f_abcdef12',
    forces: [{ typeId: 'u_abcdef12', count: 10 }], forcesHidden: true, fort: 'trench', ammo: 50, cutOff: true, veterancy: 2,
    battles: 3, linked: [{ kind: 'item', id: 'i_bbbbbb12' }],
  };
  const geo = {
    marker: { type: 'Point', coordinates: [1, 2] }, label: { type: 'Point', coordinates: [1, 2] }, circle: { type: 'Point', coordinates: [1, 2] },
    arrow: { type: 'LineString', coordinates: [[1, 2], [3, 4]] }, line: { type: 'LineString', coordinates: [[1, 2], [3, 4]] },
    polygon: { type: 'Polygon', coordinates: [[[1, 2], [3, 4], [5, 6], [1, 2]]] },
  };
  const delegate = { id: 'p_cccccc12', role: 'delegate', groupIds: [], canEdit: true };
  const layer = normalizeLayer({ id: 'l_abcdef12', visibility: { mode: 'public' } });
  for (const [type, geometry] of Object.entries(geo)) {
    const it = normalizeItem({ ...rich, type, geometry });
    for (const k of Object.keys(it)) assert.ok(ITEM_FIELDS.includes(k), `${type}: yeni oge alani "${k}"`);
    const view = viewOfItem(delegate, it, layer, [], 'tuz');
    for (const k of Object.keys(view)) assert.ok(ITEM_TO_DELEGATE.includes(k), `${type}: delegeye giden alan "${k}"`);
  }
  assert.deepEqual(Object.keys(layer).sort(), ['id', 'locked', 'name', 'nameEn', 'order', 'visibility']);
  assert.deepEqual(Object.keys(viewOfLayer(delegate, layer)).sort(), ['id', 'locked', 'name', 'nameEn', 'order']);
  const ov = normalizeCountryOverride({
    code: 'LBN', name: 'a', visibility: { mode: 'public' }, linked: [{ kind: 'item', id: 'i_bbbbbb12' }],
    capital: { name: 'B', lat: 1, lng: 2 }, pending: { name: 'x' },
  });
  assert.deepEqual(Object.keys(ov).sort(), ['capital', 'code', 'description', 'descriptionEn', 'geometry', 'hidden', 'layerId',
    'linked', 'name', 'nameEn', 'pending', 'style', 'updatedAt', 'visibility']);
  const cv = viewOfCountry(delegate, ov, null);
  for (const k of Object.keys(cv)) {
    assert.ok(['capital', 'code', 'description', 'descriptionEn', 'geometry', 'hidden', 'layerId', 'name', 'nameEn', 'style',
      'updatedAt', 'canEdit', 'mine'].includes(k), `ulke: delegeye giden alan "${k}"`);
  }
  assert.equal('pending' in cv || 'linked' in cv || 'visibility' in cv, false);
  assert.deepEqual(Object.keys(normalizeGroup({ name: 'g' })).sort(), ['color', 'id', 'name', 'nameEn']);
});

test('gece-15 D-8: jeton ozeti tablosu ekleme, silme ve dizinin yeniden kurulmasini izler', () => {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s1 = newSessionData({ name: 'Bir', admin });
  const s2 = newSessionData({ name: 'Iki', admin: makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH }) });
  const t1 = issueToken(s1, s1.profiles[0].id);
  assert.equal(resolveToken([s1, s2], t1).session, s1);
  const t2 = issueToken(s2, s2.profiles[0].id);
  const t3 = issueToken(s1, s1.profiles[0].id);
  assert.equal(resolveToken([s1, s2], t2).session, s2);
  assert.equal(resolveToken([s1, s2], t3).session, s1);
  revokeTokenHash(s1, resolveToken([s1, s2], t1).hash);
  assert.equal(resolveToken([s1, s2], t1), null);
  assert.ok(resolveToken([s1, s2], t3));
  s1.tokens = [];
  assert.equal(resolveToken([s1, s2], t3), null);
});

// ---------------------------------------------------------------- 16. CSP

test('gece-16: CSP yalniz acikken gider; sayfada satir ici betik yok', async () => {
  await withServer({ csp: true }, async (api) => {
    const res = await fetch(`${api.base}/`);
    const html = await res.text();
    // SPEC-v44 3.4: tek satir ici parca ice aktarma haritasi (calisan kod degil); politika yalniz onun ozetine izin verir
    const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([^<]*)<\/script>/gi)];
    assert.deepEqual(inline.map((m) => m[1].trim()), ['type="importmap"'], 'satir ici betik kalmadi');
    const hash = crypto.createHash('sha256').update(inline[0][2]).digest('base64');
    assert.equal(res.headers.get('content-security-policy'), CSP_POLICY.replace("script-src 'self'", `script-src 'self' 'sha256-${hash}'`));
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.ok(html.includes(`<script src="/v/${api.srv.buildId}/js/theme.js"></script>`));
    const theme = await fetch(`${api.base}/js/theme.js`);
    assert.equal(theme.status, 200);
    assert.equal(theme.headers.get('content-security-policy'), CSP_POLICY);
  });
  await withServer({ csp: false }, async (api) => {
    assert.equal((await fetch(`${api.base}/`)).headers.get('content-security-policy'), null);
  });
  // Doseme sunuculari img-src'nin https: kaynagi icinde (gece dogrulamasi D-7: oge gorselleri de https)
  for (const part of ["script-src 'self'", "worker-src 'self' blob:", "img-src 'self' data: blob: https:", "connect-src 'self'"]) {
    assert.ok(CSP_POLICY.includes(part), part);
  }
});
