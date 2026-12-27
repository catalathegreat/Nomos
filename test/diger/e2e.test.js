// Uctan uca: gercek sunucu (rastgele port, gecici veri dizini) + socket.io-client ile admin ve iki delege.
// Amac: gizli verinin delegeye HICBIR mesajda gitmedigini, yamalarin profil bazli dogru uretildigini dogrulamak.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { seedLayers } from '../../shared/schema.js';
import { bariyerler } from '../yardimcilar/bekle.js';

let srv;
let base;
let dataDir;
const clients = [];

// "Delegeye bir sey gitmedi" iddialari sabit bekleme yerine bariyerden sonra kurulur (test/bekle.js, plan 19)

async function http(method, url, body, token) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

// Bir istemci: tum gelen mesajlari kaydeder
function connect(token) {
  return new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    const c = { sock, msgs: [], waiters: [] };
    sock.onAny((event, data) => {
      c.msgs.push({ event, data, json: JSON.stringify(data) });
      c.waiters = c.waiters.filter((w) => {
        if (w.event === event && w.pred(data)) { clearTimeout(w.timer); w.resolve(data); return false; }
        return true;
      });
    });
    c.mark = () => c.msgs.length;
    c.since = (m) => c.msgs.slice(m);
    c.textSince = (m) => c.msgs.slice(m).map((x) => `${x.event}:${x.json}`).join('\n');
    // Isaretten sonra gelmis ya da gelecek ilk uygun mesaj
    c.waitFor = (event, pred = () => true, from = 0, ms = 3000) => {
      const found = c.msgs.slice(from).find((x) => x.event === event && pred(x.data));
      if (found) return Promise.resolve(found.data);
      return new Promise((res, rej) => {
        const w = { event, pred, resolve: res };
        w.timer = setTimeout(() => {
          c.waiters = c.waiters.filter((x) => x !== w);
          rej(new Error(`${event} beklenirken zaman asimi`));
        }, ms);
        c.waiters.push(w);
      });
    };
    c.op = (kind, payload = {}) => new Promise((res) => sock.emit('op', { kind, ...payload }, res));
    c.opOk = async (kind, payload) => {
      const r = await c.op(kind, payload);
      assert.equal(r.ok, true, `${kind} basarisiz: ${r.error} / ${r.errorEn}`);
      return r.data;
    };
    sock.on('connect', () => resolve(c));
    sock.on('connect_error', (e) => reject(e));
    clients.push(c);
  });
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-e2e-'));
  srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true });
  base = `http://127.0.0.1:${srv.port}`;
});

after(async () => {
  for (const c of clients) c.sock.disconnect();
  if (srv) await srv.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('uctan uca savas sisi', async (tc) => {
  // ---- kurulum
  const noName = await http('POST', '/api/sessions', { name: '', nameEn: '', adminUsername: 'masa', adminPassword: 'gizli123' });
  assert.equal(noName.status, 400);
  assert.equal(noName.data.error, 'Oturum adı gerekli');
  assert.equal(noName.data.errorEn, 'A session name is required');
  const created = await http('POST', '/api/sessions', {
    name: 'Lübnan Krizi', nameEn: 'Lebanon Crisis', adminUsername: 'masa', adminPassword: 'gizli123',
    adminDisplayName: 'Kriz Masası', adminDisplayNameEn: 'Crisis Staff',
  });
  assert.equal(created.status, 201);
  const { code, token: adminToken, sessionId } = created.data;
  assert.match(code, /^[A-Z0-9]{8}$/); // 22 Kasim 2026 (R-3): yeni komitede 8 karakter
  assert.equal(created.data.sessionName, 'Lübnan Krizi');
  assert.equal(created.data.sessionNameEn, 'Lebanon Crisis');
  assert.equal(created.data.profile.displayNameEn, 'Crisis Staff');
  const look = (await http('GET', `/api/lookup?code=${code.toLowerCase()}`)).data;
  assert.equal(look.name, 'Lübnan Krizi');
  assert.equal(look.nameEn, 'Lebanon Crisis');
  const missing = await http('GET', '/api/nope');
  assert.equal(missing.status, 404);
  assert.ok(missing.data.error && missing.data.errorEn);

  const A = await connect(adminToken);
  const st0 = await A.waitFor('state');
  assert.equal(st0.me.role, 'admin');
  // SPEC-v3 2: yeni oturum bos acilir, hazir katman yok
  assert.equal(st0.layers.length, 0);
  assert.deepEqual(st0.items, []);
  assert.deepEqual(st0.countries, {});
  assert.equal(st0.session.nameEn, 'Lebanon Crisis');
  assert.deepEqual(st0.palette, []);
  const L = {};
  for (const l of seedLayers()) {
    L[l.name] = (await A.opOk('layer:create', { layer: { name: l.name, nameEn: l.nameEn, visibility: l.visibility } })).layer.id;
  }

  const g = (await A.opOk('group:create', { group: { name: 'Kabine A' } })).group;
  const p1 = (await A.opOk('profile:create', { username: 'delege1', password: 'sifre111', displayName: 'Delege Bir', role: 'delegate', groupIds: [g.id] })).profile;
  const p2 = (await A.opOk('profile:create', { username: 'delege2', password: 'sifre222', displayName: 'Delege İki', role: 'delegate' })).profile;
  assert.equal(p1.passHash, undefined);

  const bad = await http('POST', '/api/login', { code, username: 'delege1', password: 'yanlis' });
  assert.equal(bad.status, 401);
  assert.match(bad.data.error, /şifre hatalı/);
  assert.match(bad.data.errorEn, /password is incorrect/);
  const l1 = await http('POST', '/api/login', { code: code.toLowerCase(), username: 'DELEGE1', password: 'sifre111' });
  assert.equal(l1.status, 200);
  assert.equal(l1.data.sessionNameEn, 'Lebanon Crisis');
  const l2 = await http('POST', '/api/login', { code, username: 'delege2', password: 'sifre222' });
  assert.equal(l2.status, 200);

  const D1 = await connect(l1.data.token);
  const D2 = await connect(l2.data.token);
  const s1 = await D1.waitFor('state');
  const s2 = await D2.waitFor('state');
  for (const s of [s1, s2]) {
    assert.equal(s.profiles.length, 1);
    assert.deepEqual(s.log, []);
    assert.deepEqual(s.online, []);
  }
  assert.deepEqual(s1.groups.map((x) => x.name), ['Kabine A']);
  assert.deepEqual(s2.groups, []);
  // Baslangicta delege gizli katman adlarini gormez
  assert.ok(!s1.layers.some((l) => l.name === 'Gizli Operasyonlar' || l.name === 'Askeri Birlikler'));
  // Admin cevrimici listesini alir
  await A.waitFor('patch', (p) => Array.isArray(p.online) && p.online.includes(p1.id) && p.online.includes(p2.id));

  await tc.test('admin gizli oge ekler: delegeye hicbir mesajda gitmez', async () => {
    const m1 = D1.mark(); const m2 = D2.mark(); const ma = A.mark();
    const item = (await A.opOk('item:create', { item: { type: 'marker', layerId: L['Gizli Operasyonlar'], title: 'GIZLI_ALFA_123', geometry: { type: 'Point', coordinates: [35.5, 33.9] } } })).item;
    await A.waitFor('patch', (p) => p.items && p.items.upsert.some((i) => i.id === item.id), ma);
    const logPatch = A.since(ma).find((x) => x.event === 'patch' && x.data.log);
    assert.equal(logPatch.data.log[0].title, 'GIZLI_ALFA_123');
    await bariyerler(D1, D2);
    for (const [D, m] of [[D1, m1], [D2, m2]]) {
      const txt = D.textSince(m);
      assert.ok(!txt.includes('GIZLI_ALFA_123'), txt);
      assert.ok(!txt.includes(item.id), txt);
      assert.equal(D.since(m).length, 0, 'delegeye hic mesaj gitmemeli');
    }
    tc.secret = item;
  });

  const secret = tc.secret;

  await tc.test('custom ile acinca upsert (+ katman), kapatinca remove', async () => {
    let m1 = D1.mark(); let m2 = D2.mark();
    await A.opOk('item:update', { id: secret.id, patch: { visibility: { mode: 'custom', allowedProfiles: [p1.id] } } });
    const up = await D1.waitFor('patch', (p) => p.items && p.items.upsert.some((i) => i.id === secret.id), m1);
    const it = up.items.upsert.find((i) => i.id === secret.id);
    assert.equal(it.title, 'GIZLI_ALFA_123');
    assert.equal(it.visibility, undefined);
    assert.equal(it.editors, undefined);
    assert.equal(it.createdBy, undefined);
    assert.equal(it.canEdit, false);
    const lay = up.layers.upsert.find((l) => l.id === L['Gizli Operasyonlar']);
    assert.ok(lay, 'katman da gorunur olmali');
    assert.equal(lay.visibility, undefined);
    assert.equal(up.log, undefined);
    await bariyerler(D2);
    assert.ok(!D2.textSince(m2).includes(secret.id));

    m1 = D1.mark(); m2 = D2.mark();
    await A.opOk('item:update', { id: secret.id, patch: { visibility: { mode: 'admin' } } });
    const rm = await D1.waitFor('patch', (p) => p.items && p.items.remove.includes(secret.id), m1);
    assert.ok(rm.layers.remove.includes(L['Gizli Operasyonlar']));
    assert.ok(!JSON.stringify(rm).includes('GIZLI_ALFA_123'));
    await bariyerler(D2);
    assert.equal(D2.since(m2).length, 0);
  });

  let unit = null;
  await tc.test('layer:applyVisibility sonrasi dogru state', async () => {
    unit = (await A.opOk('item:create', { item: { type: 'marker', layerId: L['Askeri Birlikler'], title: 'ZIRHLI_TUGAY', visibility: { mode: 'admin' }, geometry: { type: 'Point', coordinates: [35.8, 34.1] } } })).item;
    const m1 = D1.mark(); const m2 = D2.mark();
    const res = await A.opOk('layer:applyVisibility', { id: L['Askeri Birlikler'], visibility: { mode: 'custom', allowedGroups: [g.id] }, resetItems: true });
    assert.equal(res.count, 1);
    const st1 = await D1.waitFor('state', () => true, m1);
    assert.ok(st1.items.some((i) => i.id === unit.id && i.title === 'ZIRHLI_TUGAY'));
    assert.ok(st1.layers.some((l) => l.id === L['Askeri Birlikler']));
    assert.ok(!st1.items.some((i) => i.id === secret.id));
    // Gece D-2: D2 icin hicbir sey degismedi; tam durum da gitmez (masadaki gizli hazirlik ve zamani sizmaz)
    await bariyerler(D2);
    assert.ok(!D2.since(m2).some((x) => x.event === 'state'), 'D2 durumu degismedi, state gitmemeli');
    assert.ok(!D2.textSince(m2).includes('Askeri Birlikler'));
    assert.ok(!D2.textSince(m2).includes('ZIRHLI_TUGAY'));
    assert.ok(!D2.textSince(m2).includes('GIZLI_ALFA_123'));
  });

  await tc.test('ulke degisikligi gizliligi', async () => {
    let m1 = D1.mark(); let m2 = D2.mark();
    await A.opOk('country:update', { code: 'LBN', patch: { name: 'GIZLI_ILHAK_X', hidden: true, visibility: { mode: 'admin' } } });
    await bariyerler(D1, D2);
    assert.equal(D1.since(m1).length, 0);
    assert.equal(D2.since(m2).length, 0);

    m1 = D1.mark(); m2 = D2.mark();
    await A.opOk('country:update', { code: 'LBN', patch: { visibility: { mode: 'public' } } });
    const c1 = await D1.waitFor('patch', (p) => p.countries && p.countries.upsert.some((c) => c.code === 'LBN'), m1);
    assert.equal(c1.countries.upsert[0].name, 'GIZLI_ILHAK_X');
    assert.equal(c1.countries.upsert[0].visibility, undefined);
    await D2.waitFor('patch', (p) => p.countries && p.countries.upsert.some((c) => c.code === 'LBN'), m2);

    m1 = D1.mark(); m2 = D2.mark();
    await A.opOk('country:update', { code: 'LBN', patch: { visibility: { mode: 'custom', allowedProfiles: [p1.id] } } });
    await D2.waitFor('patch', (p) => p.countries && p.countries.remove.includes('LBN'), m2);
    // v49 D-1: D1 zaten goruyordu, kopyasi ayni kaldi: ileti gitmez ("Degisti" haberi cikmaz)
    await bariyerler(D1);
    assert.equal(D1.since(m1).length, 0);
  });

  await tc.test('renk etiketleri: gizli etiket adi delegeye sizmaz (state ve patch)', async () => {
    let m1 = D1.mark(); let m2 = D2.mark(); let ma = A.mark();
    const priv = (await A.opOk('palette:create', { entry: { name: 'GIZLI_FRAKSIYON', nameEn: 'SECRET_FACTION', color: '#facc15' } })).entry;
    await A.waitFor('patch', (p) => p.palette && p.palette.upsert.some((c) => c.id === priv.id), ma);
    await bariyerler(D1, D2);
    assert.equal(D1.since(m1).length, 0, 'gizli etiket olusunca delegeye mesaj gitmemeli');
    assert.equal(D2.since(m2).length, 0);

    m1 = D1.mark(); m2 = D2.mark();
    const pub = (await A.opOk('palette:create', { entry: { name: 'ACIK_UNIFIL', public: true, color: '#3b82f6' } })).entry;
    await D1.waitFor('patch', (p) => p.palette && p.palette.upsert.some((c) => c.id === pub.id), m1);
    await D2.waitFor('patch', (p) => p.palette && p.palette.upsert.some((c) => c.id === pub.id), m2);

    // yalniz D1'in gordugu birlik gizli etikete baglanir: etiket D1'e gider, D2'ye gitmez
    m1 = D1.mark(); m2 = D2.mark();
    const bu = await A.opOk('items:bulkUpdate', { ids: [unit.id], patch: { style: { paletteId: priv.id }, icon: { paletteId: priv.id } } });
    assert.equal(bu.count, 1);
    const up = await D1.waitFor('patch', (p) => p.palette && p.palette.upsert.some((c) => c.id === priv.id), m1);
    assert.ok(up.items.upsert.some((i) => i.id === unit.id && i.icon.paletteId === priv.id && i.style.paletteId === priv.id));
    await bariyerler(D2);
    assert.ok(!D2.textSince(m2).includes('GIZLI_FRAKSIYON'));
    assert.ok(!D2.textSince(m2).includes(priv.id));

    // tam state de ayni kurala uyar (geniş islem: katman gorunurlugu). SPEC-v40 5 (S-2): delegenin gordugunu degistirmeyen genis
    // islemde durum gitmez; katman once kapanir, sonra acilir ki gorunum gercekten degissin
    await A.opOk('layer:update', { id: L['Cephe Hatları'], patch: { visibility: { mode: 'admin' } } });
    await bariyerler(D1, D2);
    m1 = D1.mark(); m2 = D2.mark();
    await A.opOk('layer:update', { id: L['Cephe Hatları'], patch: { visibility: { mode: 'public' } } });
    const fs1 = await D1.waitFor('state', () => true, m1);
    const fs2 = await D2.waitFor('state', () => true, m2);
    assert.deepEqual(fs1.palette.map((c) => c.id).sort(), [priv.id, pub.id].sort());
    assert.deepEqual(fs2.palette.map((c) => c.id), [pub.id]);
    assert.ok(!JSON.stringify(fs2).includes('GIZLI_FRAKSIYON'));

    // birlik D1'den gizlenince etiket de geri cekilir
    m1 = D1.mark(); m2 = D2.mark();
    await A.opOk('item:update', { id: unit.id, patch: { visibility: { mode: 'admin' } } });
    const rm = await D1.waitFor('patch', (p) => p.palette && p.palette.remove.includes(priv.id), m1);
    assert.ok(rm.items.remove.includes(unit.id));
    assert.ok(!JSON.stringify(rm).includes('GIZLI_FRAKSIYON'));

    // etiket silinince bagli oge son rengini korur; delegelere hicbir sey gitmez
    m1 = D1.mark(); m2 = D2.mark(); ma = A.mark();
    await A.opOk('palette:delete', { id: priv.id });
    const ap = await A.waitFor('patch', (p) => p.palette && p.palette.remove.includes(priv.id), ma);
    const u2 = ap.items.upsert.find((i) => i.id === unit.id);
    assert.equal(u2.icon.paletteId, '');
    assert.equal(u2.icon.color, '#facc15');
    await bariyerler(D1, D2);
    assert.equal(D1.since(m1).length, 0);
    assert.equal(D2.since(m2).length, 0);

    const denied = await D1.op('palette:create', { entry: { name: 'x' } });
    assert.equal(denied.ok, false);
    assert.match(denied.errorEn, /Crisis Staff/);
  });

  await tc.test('delege kisitlari ve delege olusturmasi', async () => {
    const denied = await D1.op('layer:create', { layer: { name: 'X' } });
    assert.equal(denied.ok, false);
    assert.match(denied.error, /Kriz Masası/);
    assert.equal(denied.errorEn, 'This operation is for the Crisis Staff (admin) only');
    const noEdit = await D2.op('item:create', { item: { type: 'marker', layerId: L['Siyasi Sınırlar'], geometry: { type: 'Point', coordinates: [35, 33] } } });
    assert.equal(noEdit.ok, false);
    const hiddenProbe = await D2.op('item:update', { id: secret.id, patch: { title: 'x' } });
    assert.equal(hiddenProbe.ok, false);
    assert.match(hiddenProbe.error, /bulunamadı/);
    assert.equal(hiddenProbe.errorEn, 'Item not found');

    let m2 = D2.mark();
    await A.opOk('profile:update', { id: p2.id, patch: { canEdit: true } });
    const st = await D2.waitFor('state', () => true, m2);
    assert.equal(st.me.canEdit, true);

    const m1 = D1.mark(); const ma = A.mark();
    m2 = D2.mark();
    const r = await D2.opOk('item:create', { item: { type: 'polygon', layerId: L['Siyasi Sınırlar'], title: 'D2_DIREKTIF', visibility: { mode: 'public' },
      geometry: { type: 'Polygon', coordinates: [[[35, 33], [36, 33], [36, 34], [35, 33]]] } } });
    assert.equal(r.item.visibility, undefined);
    assert.equal(r.item.mine, true);
    assert.equal(r.item.canEdit, true);
    const ap = await A.waitFor('patch', (p) => p.items && p.items.upsert.some((i) => i.title === 'D2_DIREKTIF'), ma);
    const raw = ap.items.upsert.find((i) => i.title === 'D2_DIREKTIF');
    assert.equal(raw.createdBy, p2.id);
    assert.equal(raw.visibility.mode, 'custom');
    assert.deepEqual(raw.visibility.allowedProfiles, [p2.id]);
    await D2.waitFor('patch', (p) => p.items && p.items.upsert.some((i) => i.id === raw.id), m2);
    await bariyerler(D1);
    assert.ok(!D1.textSince(m1).includes('D2_DIREKTIF'));
    const upd = await D2.opOk('item:update', { id: raw.id, patch: { title: 'D2_DIREKTIF_V2', visibility: { mode: 'public' } } });
    assert.equal(upd.item.title, 'D2_DIREKTIF_V2');
    await bariyerler(D1);
    assert.ok(!D1.textSince(m1).includes('D2_DIREKTIF'));
    await D2.opOk('item:delete', { id: raw.id });
  });

  await tc.test('delege mesajlarinda gunluk, cevrimici, baska profil ve sifre ozeti yok', () => {
    for (const [D, other] of [[D1, ['Delege İki', 'delege2', p2.id]], [D2, ['Delege Bir', 'delege1', p1.id, 'Kabine A']]]) {
      const txt = D.textSince(0);
      assert.ok(!txt.includes('passHash'));
      assert.ok(!txt.includes('scrypt$'));
      for (const s of other) assert.ok(!txt.includes(s), `sizinti: ${s}`);
      for (const m of D.msgs) {
        if (m.event === 'patch') {
          assert.equal(m.data.log, undefined);
          assert.equal(m.data.online, undefined);
        }
        if (m.event === 'state') {
          assert.deepEqual(m.data.log, []);
          assert.deepEqual(m.data.online, []);
          assert.equal(m.data.profiles.length, 1);
        }
      }
    }
  });

  await tc.test('proje disa/ice aktarma', async () => {
    const forbidden = await http('GET', `/api/sessions/${sessionId}/export`, undefined, l1.data.token);
    assert.equal(forbidden.status, 403);
    const ex = await http('GET', `/api/sessions/${sessionId}/export`, undefined, adminToken);
    assert.equal(ex.status, 200);
    assert.equal(ex.data.format, 'zorby-map-project');
    assert.equal(ex.data.version, 1);
    assert.equal(ex.data.tokens, undefined);
    assert.equal(ex.data.nameEn, 'Lebanon Crisis');
    assert.ok(Array.isArray(ex.data.palette));
    assert.match(ex.data.profiles[0].passHash, /^scrypt\$/);
    assert.ok(ex.data.items.some((i) => i.id === secret.id));
    const im = await http('POST', '/api/sessions/import', { project: ex.data });
    assert.equal(im.status, 201);
    assert.notEqual(im.data.code, code);
    assert.notEqual(im.data.sessionId, sessionId);
    assert.equal(im.data.nameEn, 'Lebanon Crisis');
    const li = await http('POST', '/api/login', { code: im.data.code, username: 'masa', password: 'gizli123' });
    assert.equal(li.status, 200);
    const noAdmin = await http('POST', '/api/sessions/import', { project: { ...ex.data, profiles: ex.data.profiles.filter((p) => p.role !== 'admin') } });
    assert.equal(noAdmin.status, 400);
    const wrongFmt = await http('POST', '/api/sessions/import', { project: { format: 'x', version: 1 } });
    assert.equal(wrongFmt.status, 400);
    assert.equal(wrongFmt.data.errorEn, 'This is not a Nomos project file');
  });

  await tc.test('kicked akisi: sifre degisimi ve profil silme', async () => {
    const dropped = new Promise((r) => D2.sock.on('disconnect', r));
    const ma = A.mark();
    await A.opOk('profile:update', { id: p2.id, patch: { password: 'yenisifre9' } });
    const k = await D2.waitFor('kicked');
    assert.match(k.reason, /Şifre/);
    assert.match(k.reasonEn, /password/);
    await dropped;
    await A.waitFor('patch', (p) => Array.isArray(p.online) && !p.online.includes(p2.id), ma);
    // Gece 6: gecersiz jeton engine.io el sikismasinda reddedilir; nedeni /api/auth/check soyler
    await assert.rejects(connect(l2.data.token), /websocket error|auth/);
    assert.equal((await http('GET', '/api/auth/check', undefined, l2.data.token)).status, 401);
    const relog = await http('POST', '/api/login', { code, username: 'delege2', password: 'yenisifre9' });
    assert.equal(relog.status, 200);

    const dropped1 = new Promise((r) => D1.sock.on('disconnect', r));
    await A.opOk('profile:delete', { id: p1.id });
    await D1.waitFor('kicked');
    await dropped1;
    await assert.rejects(connect(l1.data.token), /websocket error|auth/);
    assert.equal((await http('GET', '/api/auth/check', undefined, l1.data.token)).status, 401);
  });

  await tc.test('logout jetonu siler ve soketi koparir; veri diske yazilir ve yeniden yuklenir', async () => {
    const tmp = await http('POST', '/api/login', { code, username: 'masa', password: 'gizli123' });
    const A2 = await connect(tmp.data.token);
    await A2.waitFor('state');
    const gone = new Promise((r) => A2.sock.on('disconnect', r));
    const ok = await http('GET', '/api/auth/check', undefined, tmp.data.token);
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.data, { ok: true });
    assert.deepEqual((await http('POST', '/api/logout', {}, tmp.data.token)).data, { ok: true });
    await gone;
    await assert.rejects(connect(tmp.data.token), /websocket error|auth/);
    const bad = await http('GET', '/api/auth/check', undefined, tmp.data.token);
    assert.equal(bad.status, 401);
    assert.ok(bad.data.error && bad.data.errorEn && bad.data.error !== bad.data.errorEn);

    await srv.db.flush();
    const file = path.join(dataDir, 'sessions', `${sessionId}.json`);
    const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(disk.items.some((i) => i.id === secret.id));
    assert.ok(disk.tokens.every((x) => /^[0-9a-f]{64}$/.test(x.hash) && !('token' in x)));
    assert.ok(!fs.readdirSync(path.join(dataDir, 'sessions')).some((f) => f.endsWith('.tmp')));

    for (const c of clients) c.sock.disconnect();
    await srv.close();
    srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true });
    base = `http://127.0.0.1:${srv.port}`;
    const again = await connect(adminToken);
    const st = await again.waitFor('state');
    assert.ok(st.items.some((i) => i.id === secret.id));
    assert.equal(st.countries.LBN.name, 'GIZLI_ILHAK_X');
    assert.equal(st.session.nameEn, 'Lebanon Crisis');
    assert.ok(st.palette.some((c) => c.name === 'ACIK_UNIFIL'), 'palet diske yazilip yeniden yuklenir');
  });
});
