// SPEC-v23: ikinci yedek sunucuda. Bekci (testler ve elle verilmis veri klasoru gercek ev klasorune yazmaz), uctan uca
// geri yukleme, gizlilik (delege ve uzaktaki Kriz Masasi yolu gormez), bildirim, arsiv/silme oncesi, kapanis, istemci.
// Kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi.
// Ev klasoru bu dosyada bastan gecici bir klasore cevrilir (os.homedir() ortamdan okur): gercek ev klasorune dokunulmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { io as ioc } from 'socket.io-client';
import { tmpDir, sil, yaz, oturum, bekle, zipOku, A } from '../yardimcilar/v23-ortak.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EV = tmpDir('ev');
for (const k of ['USERPROFILE', 'HOME', 'LOCALAPPDATA', 'APPDATA', 'XDG_DATA_HOME', 'XDG_STATE_HOME']) process.env[k] = EV;
for (const k of ['NOMOS_BACKUP_DIR', 'NOMOS_DATA_DIR', 'NODE_ENV', 'NOMOS_SETUP_KEY', 'OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) delete process.env[k];
assert.equal(os.homedir(), EV, 'bekci: ev klasoru gecici');
process.on('exit', () => { try { sil(EV); } catch { /* yok */ } });

const { startServer } = await import('../../server/index.js');
const { listBackups, hasCommittees } = await import('../../server/local-backup-core.js');
const { restoreBackup } = await import('../../server/local-backup-restore.js');
const { runInWorker } = await import('../../server/local-backup.js');
const EV_YEDEK = path.join(EV, process.platform === 'linux' ? 'zorby-map-yedekler' : 'Nomos Yedekleri');
const SIFRE = 'yedek-sifre-23';

// Once sunucular kapanir, sonra klasor silinir (t.after kayit sirasiyla calisir)
const acilan = new WeakMap();
const kur = (t, ad) => {
  const k = tmpDir(ad);
  t.after(async () => {
    for (const s of acilan.get(t) || []) await s.kapat();
    sil(k);
  });
  return { k, data: path.join(k, 'NomosMap', 'data'), dir: path.join(k, 'yedek') };
};

async function ac(t, opts) {
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, setupKey: '', ...opts });
  const socks = [];
  let kapali = false;
  const base = `http://127.0.0.1:${srv.port}`;
  const s = {
    srv, base,
    async istek(method, url, { token, body, headers = {}, ham = false } = {}) {
      const h = { Accept: 'application/json', ...headers };
      if (token) h.Authorization = `Bearer ${token}`;
      if (body !== undefined && !ham) h['Content-Type'] = 'application/json';
      const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : ham ? body : JSON.stringify(body) });
      const buf = Buffer.from(await res.arrayBuffer());
      let data = null;
      try { data = JSON.parse(buf.toString('utf8')); } catch { /* JSON degil */ }
      return { status: res.status, data, buf, text: buf.toString('utf8') };
    },
    async komite(name = 'Yedek Komitesi') {
      const r = await s.istek('POST', '/api/sessions', { body: { name, adminUsername: 'masa', adminPassword: SIFRE } });
      assert.equal(r.status, 201, r.text);
      return r.data;
    },
    baglan(token, tab = '') {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token, ...(tab ? { tab } : {}) }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
        socks.push(sock);
        const c = { sock, msgs: [] };
        sock.onAny((event, data) => c.msgs.push({ event, data }));
        c.op = async (kind, payload = {}) => {
          const r = await new Promise((done) => sock.emit('op', { kind, ...payload }, done));
          assert.equal(r.ok, true, `${kind}: ${r.error}`);
          return r.data;
        };
        c.durum = () => [...c.msgs].reverse().find((m) => m.event === 'state').data;
        c.bildirim = () => c.msgs.filter((m) => m.event === 'notice').map((m) => m.data);
        sock.once('state', () => resolve(c));
        sock.once('connect_error', reject);
      });
    },
    async kapat() {
      if (kapali) return null;
      kapali = true;
      for (const x of socks) x.disconnect();
      return srv.close();
    },
  };
  acilan.set(t, [...(acilan.get(t) || []), s]);
  return s;
}

const SEKME = 'abcdefghij0123456789ab';
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63606060000000040001f61738550000000049454e44ae426082', 'hex');

// ---------------------------------------------------------------- bekci

test('bekci: startServer({ dataDir }) ve NOMOS_DATA_DIR ikinci yedek yazmaz; ev klasorunde hicbir sey olusmaz', async (t) => {
  const { data } = kur(t, 'bekci');
  for (const env of [false, true]) {
    if (env) process.env.NOMOS_DATA_DIR = data;
    try {
      const s = await ac(t, env ? {} : { dataDir: data });
      assert.equal(s.srv.localBackup.enabled, false);
      assert.equal(s.srv.localBackup.reason, 'explicit-data');
      await s.komite(`Bekci ${env}`);
      await s.kapat();
    } finally { delete process.env.NOMOS_DATA_DIR; }
  }
  assert.deepEqual(fs.readdirSync(EV), [], 'ev klasoru bos');
});

test('bekci: ayri surecte server/index.js (NOMOS_DATA_DIR) ev klasorune yazmaz, pencereye kapali oldugunu yazar', async (t) => {
  const { data, k } = kur(t, 'bekcisurec');
  yaz(data, `sessions/${A}.json`, oturum(A));
  const ev = path.join(k, 'ev');
  fs.mkdirSync(ev);
  const p = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    env: { ...process.env, NOMOS_DATA_DIR: data, PORT: '0', HOST: '127.0.0.1', USERPROFILE: ev, HOME: ev, LOCALAPPDATA: ev, XDG_DATA_HOME: ev }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  t.after(() => { if (p.exitCode === null) p.kill(); });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  await bekle(() => /http:\/\/localhost/.test(out) && /Yedek klasörü/.test(out), 15000);
  assert.match(out, /Yedek klasörü \/ Backup folder: kapalı \/ off \(NOMOS_DATA_DIR\)/);
  const bitti = new Promise((r) => p.once('exit', r));
  p.kill();
  await bitti;
  assert.deepEqual(fs.readdirSync(ev), []);
});

test('bekci: testlerdeki, dumandaki ve araclardaki her startServer cagrisi veri klasoru verir; duman yedegi acikca ister', () => {
  const dosyalar = [...fs.readdirSync(path.join(ROOT, 'test')).map((f) => `test/${f}`), ...fs.readdirSync(path.join(ROOT, 'test', 'basarim')).map((f) => `test/basarim/${f}`), 'tools/duman/sunucu.mjs', 'tools/site-sureci.mjs', 'tools/seed_demo.mjs']
    .filter((f) => /\.(js|mjs)$/.test(f));
  let n = 0;
  for (const f of dosyalar) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const m of src.matchAll(/await startServer\((?!')/g)) {
      let i = m.index + m[0].length;
      for (let d = 1; d && i < src.length; i++) { if (src[i] === '(') d++; else if (src[i] === ')') d--; }
      const arg = src.slice(m.index + m[0].length, i - 1);
      n++;
      assert.ok(/dataDir/.test(arg) || f === 'test/v23-yedek-sunucu.test.js', `${f}: startServer(${arg.slice(0, 60)})`);
      if (f !== 'test/v23-yedek-sunucu.test.js' && f !== 'tools/site-sureci.mjs') assert.ok(!/defaultHome/.test(arg), f);
    }
  }
  assert.ok(n > 50, String(n));
  // duman sunucusu NOMOS_ ortamini siler ve yedegi yalniz --yedek ile acar
  const duman = fs.readFileSync(path.join(ROOT, 'tools/duman/sunucu.mjs'), 'utf8');
  assert.match(duman, /localBackup: yedek \? \{ dir: yedek, tickMs: 300, intervalMs: 300 \} : false/);
});

test('varsayilan yer: baslatici gibi acilinca ev klasorunde "Nomos Yedekleri" olusur; komite yokken olusmaz', async (t) => {
  const { data } = kur(t, 'varsayilan');
  t.after(() => sil(EV_YEDEK));
  const s = await ac(t, { dataDir: data, localBackup: { defaultHome: true, tickMs: 0 } });
  assert.deepEqual([s.srv.localBackup.enabled, s.srv.localBackup.dir], [true, EV_YEDEK]);
  await s.srv.localBackup.backup();
  assert.equal(fs.existsSync(EV_YEDEK), false, 'komite yok: klasor yok');
  await s.komite();
  await s.kapat();
  const l = await listBackups(EV_YEDEK, { onlyOwnNames: true });
  assert.deepEqual([l.length, l[0].counts.open], [1, 1], 'kapanista yedek');
  // ikinci acilis: degisiklik yoksa yeni dosya yok
  const s2 = await ac(t, { dataDir: data, localBackup: { defaultHome: true, tickMs: 0 } });
  assert.equal((await s2.srv.localBackup.backup()).reason, 'unchanged');
  assert.equal(s2.srv.localBackup.info().latest.name, l[0].name);
  await s2.kapat();
  assert.equal((await listBackups(EV_YEDEK)).length, 1);
});

test('acik/kapali: localBackup false, NODE_ENV=production ve NOMOS_BACKUP_DIR sunucuda; ic ice klasorle sunucu yine calisir', async (t) => {
  const { data, dir } = kur(t, 'ortam');
  const dene = async (env, opts = {}) => {
    Object.assign(process.env, env);
    try {
      const s = await ac(t, { dataDir: data, ...opts });
      const r = [s.srv.localBackup.enabled, s.srv.localBackup.reason, s.srv.localBackup.dir];
      await s.kapat();
      return r;
    } finally { for (const k of Object.keys(env)) delete process.env[k]; }
  };
  assert.deepEqual(await dene({ NOMOS_BACKUP_DIR: dir }), [true, '', dir]);
  assert.deepEqual(await dene({ NOMOS_BACKUP_DIR: dir }, { localBackup: false }), [false, 'off', null]);
  assert.deepEqual(await dene({ NODE_ENV: 'production' }, { localBackup: { defaultHome: true } }), [false, 'production', null]);
  assert.deepEqual(await dene({ NOMOS_BACKUP_DIR: 'kapali' }, { localBackup: { defaultHome: true } }), [false, 'off', null]);
  process.env.NOMOS_BACKUP_DIR = path.join(data, 'yedek');
  try {
    const s = await ac(t, { dataDir: data });
    assert.equal(s.srv.localBackup.reason, 'nested');
    const k = await s.komite();
    const r = await s.istek('GET', '/api/local-backup', { token: k.token });
    assert.deepEqual([r.data.enabled, r.data.misconfigured, r.data.dir], [false, true, undefined]);
    await s.kapat();
    assert.equal(fs.existsSync(path.join(data, 'yedek')), false);
  } finally { delete process.env.NOMOS_BACKUP_DIR; }
});

// ---------------------------------------------------------------- uctan uca

test('uctan uca: komite ac, yedek, veri klasorunu sil, geri yukle; ayni kod, kullanici, sifre, harita, gorsel, kayit noktasi', async (t) => {
  const { data, dir } = kur(t, 'uctan');
  const s = await ac(t, { dataDir: data, localBackup: { dir, tickMs: 0 } });
  const k = await s.komite('Uçtan Uca');
  const masa = await s.baglan(k.token, SEKME);
  await masa.op('profile:create', { username: 'delege', password: SIFRE, displayName: 'Delege', role: 'delegate' });
  const layerId = (await masa.op('layer:create', { layer: { name: 'Katman', visibility: { mode: 'public' } } })).layer.id;
  await masa.op('item:create', { item: { type: 'marker', layerId, title: 'Liman', geometry: { type: 'Point', coordinates: [35.5, 33.9] } } });
  const yukle = await s.istek('POST', `/api/sessions/${k.sessionId}/media`, {
    token: k.token, body: PNG, ham: true, headers: { 'Content-Type': 'image/png', 'X-Nomos-Media-Name': 'foto.png', 'X-Nomos-Media-Size': '1,1' },
  });
  assert.equal(yukle.status, 201, yukle.text);
  const mid = yukle.data.media.id;
  await masa.op('bulletin:add', { text: 'Görselli haber', media: [mid], visibility: { mode: 'public' } });
  await masa.op('snapshot:create', { name: 'Birinci kayıt' });
  await s.kapat();

  const l = await listBackups(dir, { onlyOwnNames: true });
  assert.ok(l.length >= 1);
  sil(path.dirname(data));
  assert.equal(hasCommittees(data), false);
  await restoreBackup({ file: l[0].file, dataDir: data });

  const s2 = await ac(t, { dataDir: data });
  // eski jeton gecersiz: herkes sifresiyle yeniden girer
  assert.equal((await s2.istek('GET', '/api/auth/check', { token: k.token })).status, 401);
  const giris = async (username) => {
    const r = await s2.istek('POST', '/api/login', { body: { code: k.code, username, password: SIFRE } });
    assert.equal(r.status, 200, r.text);
    return r.data.token;
  };
  const masaJeton = await giris('masa');
  const masa2 = await s2.baglan(masaJeton, SEKME);
  const st = masa2.durum();
  assert.equal(st.session.name, 'Uçtan Uca');
  assert.equal(st.session.code, k.code);
  assert.deepEqual(st.items.map((i) => i.title), ['Liman']);
  assert.equal(st.layers.find((x) => x.id === layerId).name, 'Katman');
  assert.equal(st.bulletins.length, 1);
  const kayitlar = (await masa2.op('snapshot:list')).snapshots;
  assert.deepEqual(kayitlar.map((x) => [x.name, !!x.missing]), [['Birinci kayıt', false]]);
  // geri alma gecmisi de gelir: ayni sekme Ctrl+Z ile yedekten onceki hamleyi geri alir
  await masa2.op('history:undo');
  assert.deepEqual((await s2.baglan(masaJeton)).durum().items, [], 'son hamle (Liman) geri alindi');
  // kayit noktasinin dosyasi da geldi
  await masa2.op('snapshot:restore', { id: kayitlar[0].id });
  const g = await s2.istek('GET', `/api/sessions/${k.sessionId}/media/${mid}`, { token: masaJeton });
  assert.equal(g.status, 200);
  assert.ok(g.buf.equals(PNG), 'gorsel baytlari ayni');
  const del = await s2.baglan(await giris('delege'));
  assert.deepEqual(del.durum().bulletins.map((b) => b.text), ['Görselli haber']);
  const yanlis = await s2.istek('POST', '/api/login', { body: { code: k.code, username: 'masa', password: 'baska-sifre' } });
  assert.equal(yanlis.status, 401);
});

// ---------------------------------------------------------------- gizlilik ve gorunurluk

// Host basligi ve yonlendirme basligiyla ham istek (fetch Host degistirtmez)
function hamIstek(port, token, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/local-backup', headers: { Authorization: `Bearer ${token}`, Host: `localhost:${port}`, ...headers } }, (res) => {
      let b = '';
      res.on('data', (d) => { b += d; });
      res.on('end', () => resolve({ status: res.statusCode, text: b, data: JSON.parse(b) }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('gizlilik: durum yalniz Kriz Masasina; klasor yolu yalniz sunucunun kendi bilgisayarindan; delege hicbir yoldan gormez', async (t) => {
  const { data, dir } = kur(t, 'gizlilik');
  const s = await ac(t, { dataDir: data, localBackup: { dir, tickMs: 0 } });
  const k = await s.komite();
  const masa = await s.baglan(k.token);
  await masa.op('profile:create', { username: 'delege', password: SIFRE, displayName: 'D', role: 'delegate' });
  await masa.op('profile:create', { username: 'gozlemci', password: SIFRE, displayName: 'G', role: 'observer' });
  assert.equal((await s.srv.localBackup.backup()).made, true);
  const port = s.srv.port;

  const yerel = await hamIstek(port, k.token);
  assert.equal(yerel.status, 200);
  assert.equal(yerel.data.dir, dir);
  assert.equal(yerel.data.local, true);
  assert.equal(yerel.data.lastAt, s.srv.localBackup.info().latest.createdAt);
  assert.deepEqual(Object.keys(yerel.data).sort(), ['dir', 'enabled', 'failed', 'lastAt', 'local', 'misconfigured']);

  for (const h of [{ 'X-Forwarded-For': '1.2.3.4' }, { 'CF-Connecting-IP': '1.2.3.4' }, { Host: 'ornek.trycloudflare.com' }, { Host: '192.168.1.5:3000' }]) {
    const r = await hamIstek(port, k.token, h);
    assert.equal(r.status, 200);
    assert.equal(r.data.local, false, JSON.stringify(h));
    assert.ok(!('dir' in r.data) && !r.text.includes(path.basename(path.dirname(dir))), JSON.stringify(h));
    assert.ok(r.data.lastAt > 0, 'uzaktaki Kriz Masasi zamani gorur');
  }
  process.env.NODE_ENV = 'production';
  try { assert.equal((await hamIstek(port, k.token)).data.local, false, 'yayinda hicbir istek yerel sayilmaz'); } finally { delete process.env.NODE_ENV; }

  for (const username of ['delege', 'gozlemci']) {
    const jeton = (await s.istek('POST', '/api/login', { body: { code: k.code, username, password: SIFRE } })).data.token;
    const r = await hamIstek(port, jeton);
    assert.equal(r.status, 403, username);
    assert.ok(r.data.error && r.data.errorEn && !r.text.includes('lastAt'));
    const c = await s.baglan(jeton);
    s.srv.realtime.notifyLocalBackup({ code: 'localBackupFailed', message: 'TR', messageEn: 'EN' });
    await masa.op('bulletin:add', { text: `Haber ${username}`, visibility: { mode: 'public' } });
    await bekle(() => c.msgs.some((m) => m.event === 'patch'));
    const hepsi = JSON.stringify(c.msgs);
    assert.ok(!/localBackup|lastAt|Nomos 20/.test(hepsi) && !hepsi.includes('nomos-v23'), username);
    assert.equal(c.bildirim().length, 0);
    s.srv.realtime.notifyLocalBackup(null);
  }
  assert.equal((await hamIstek(port, 'yok')).status, 401);
  // Kriz Masasinin soket cerceveleri de yol tasimaz
  assert.ok(!JSON.stringify(masa.msgs).includes(path.basename(path.dirname(dir))));
  // /api/info (girissiz) yedek bilgisi vermez
  const info = await s.istek('GET', '/api/info');
  assert.ok(!/backup|yedek/i.test(info.text));
});

test('bildirim: yedek alinamazsa bagli Kriz Masasina bir kez, sonradan baglanana bir kez; delegeye yok; duzelince sifirlanir', async (t) => {
  const { data, dir } = kur(t, 'bildirim');
  let dus = null;
  const run = (o) => (dus ? { promise: Promise.reject(dus), cancel() {} } : runInWorker(o));
  const s = await ac(t, { dataDir: data, localBackup: { dir, tickMs: 0, run } });
  const k = await s.komite();
  const masa = await s.baglan(k.token);
  await masa.op('profile:create', { username: 'ikinci', password: SIFRE, displayName: 'İkinci', role: 'admin' });
  await masa.op('profile:create', { username: 'delege', password: SIFRE, displayName: 'D', role: 'delegate' });
  const jeton = async (username) => (await s.istek('POST', '/api/login', { body: { code: k.code, username, password: SIFRE } })).data.token;
  const delege = await s.baglan(await jeton('delege'));
  await s.srv.localBackup.backup();
  assert.equal(masa.bildirim().length, 0);

  dus = Object.assign(new Error(`ENOSPC: no space left on device, write '${dir}'`), { code: 'ENOSPC' });
  for (let i = 0; i < 3; i++) await s.srv.localBackup.backup();
  await bekle(() => masa.bildirim().length > 0);
  const ikinci = await s.baglan(await jeton('ikinci'));
  await bekle(() => ikinci.bildirim().length > 0);
  const masaTekrar = await s.baglan(k.token);
  await masa.op('session:update', { patch: { settings: { zoom: 6 } } });
  assert.equal(masa.bildirim().length, 1, 'bir kez');
  assert.equal(ikinci.bildirim().length, 1);
  assert.equal(masaTekrar.bildirim().length, 0, 'ayni Kriz Masasi yeniden baglaninca yeniden gelmez');
  const n = masa.bildirim()[0];
  assert.equal(n.code, 'localBackupFailed');
  assert.match(n.message, /yer kalmadı/);
  assert.match(n.messageEn, /disk of this computer is full/);
  assert.ok(!JSON.stringify(n).includes('nomos-v23'));
  assert.equal(delege.bildirim().length, 0);
  const r = await hamIstek(s.srv.port, k.token);
  assert.match(r.data.failed.error, /yer kalmadı/);
  assert.ok(r.data.failed.errorEn && !r.text.includes('ENOSPC'));
  // duzelir, yeniden bozulur: yeniden bir kez
  dus = null;
  await masa.op('session:update', { patch: { settings: { zoom: 5 } } });
  assert.equal((await s.srv.localBackup.backup()).made, true);
  assert.equal((await hamIstek(s.srv.port, k.token)).data.failed, null);
  dus = Object.assign(new Error('x'), { code: 'EACCES' });
  await s.srv.localBackup.backup();
  await bekle(() => masa.bildirim().length === 2);
  dus = null;
});

// ---------------------------------------------------------------- zamanlama sunucuda

test('arsivleme ve silmeden once yedek alinir: yedekte komite hala acik; yedek dusse de islem surer', async (t) => {
  const { data, dir } = kur(t, 'tasima');
  let dus = null;
  const run = (o) => (dus ? { promise: Promise.reject(dus), cancel() {} } : runInWorker(o));
  const s = await ac(t, { dataDir: data, localBackup: { dir, tickMs: 0, run } });
  const a = await s.komite('Arşivlik');
  const b = await s.komite('Silinecek');
  const c = await s.komite('Yedeksiz');
  const ma = await s.baglan(a.token);
  await s.srv.localBackup.backup();
  await ma.op('session:update', { patch: { settings: { zoom: 5 } } });
  await ma.op('session:archive');
  const l1 = await listBackups(dir);
  assert.deepEqual(l1[0].committees.find((x) => x.id === a.sessionId).where, 'sessions');
  assert.equal(JSON.parse(zipOku(fs.readFileSync(l1[0].file))[`veri/sessions/${a.sessionId}.json`].data).settings.zoom, 5);
  const mb = await s.baglan(b.token);
  // son degisiklik (kayit beklemesinde) de yedekte: yedek once bekleyen kaydi yazdirir
  await mb.op('session:update', { patch: { settings: { zoom: 9 } } });
  await mb.op('session:delete', { confirm: 'Silinecek' });
  const l2 = await listBackups(dir);
  assert.ok(l2.length > l1.length);
  assert.equal(l2[0].committees.find((x) => x.id === b.sessionId).where, 'sessions');
  assert.equal(l2[0].committees.find((x) => x.id === a.sessionId).where, 'archive');
  const z = zipOku(fs.readFileSync(l2[0].file));
  assert.equal(JSON.parse(z[`veri/sessions/${b.sessionId}.json`].data).settings.zoom, 9);
  dus = Object.assign(new Error('x'), { code: 'EACCES' });
  const mc = await s.baglan(c.token);
  await mc.op('session:delete', { confirm: 'Yedeksiz' });
  assert.equal(fs.readdirSync(path.join(data, 'trash')).length, 2);
  dus = null;
});

test('kapanis: son degisiklik yedekte, yedek kilit birakilmadan once alinir', async (t) => {
  const { data, dir } = kur(t, 'kapanis');
  const kilitli = [];
  const run = (o) => { kilitli.push(fs.existsSync(path.join(data, '.lock'))); return runInWorker(o); };
  const s = await ac(t, { dataDir: data, localBackup: { dir, tickMs: 0, run } });
  const k = await s.komite();
  const masa = await s.baglan(k.token);
  await masa.op('session:update', { patch: { settings: { zoom: 3 } } });
  const r = await s.kapat();
  assert.equal(r.unsaved, 0);
  assert.equal(kilitli.at(-1), true);
  assert.equal(fs.existsSync(path.join(data, '.lock')), false);
  const l = await listBackups(dir);
  assert.equal(JSON.parse(zipOku(fs.readFileSync(l[0].file))[`veri/sessions/${k.sessionId}.json`].data).settings.zoom, 3);
});

test('kapanis siniri: yedek yetismezse kapanis en cok ~5 sn bekler ve veri kaydi etkilenmez', async (t) => {
  const { data, dir } = kur(t, 'sinir');
  let iptal = 0;
  const run = () => { let red; return { promise: new Promise((_, reject) => { red = reject; }), cancel() { iptal++; red(new Error('iptal')); } }; };
  const s = await ac(t, { dataDir: data, localBackup: { dir, tickMs: 0, run } });
  await s.komite();
  const t0 = Date.now();
  const r = await s.kapat();
  const ms = Date.now() - t0;
  assert.equal(r.unsaved, 0);
  assert.ok(ms >= 4500 && ms < 9000, `${ms} ms`);
  assert.equal(iptal, 1);
  assert.equal(fs.readdirSync(path.join(data, 'sessions')).length, 1);
});

// ---------------------------------------------------------------- baslatici (gercek surec)

async function bosPort() {
  for (let p = 3290; p <= 3299; p++) {
    const ok = await new Promise((r) => { const x = net.createServer(); x.once('error', () => r(false)); x.listen(p, '127.0.0.1', () => x.close(() => r(true))); });
    if (ok) return p;
  }
  throw new Error('3290-3299 dolu');
}

test('baslatici: pencerede tek satir iki dilli yedek klasoru; acilista yedek alinir', async (t) => {
  const { data, dir, k } = kur(t, 'baslat');
  yaz(data, `sessions/${A}.json`, oturum(A));
  const p = spawn(process.execPath, [path.join(ROOT, 'tools', 'baslat.mjs')], {
    env: {
      ...process.env, NOMOS_DATA_DIR: data, NOMOS_BACKUP_DIR: dir, NOMOS_PORT: String(await bosPort()), NOMOS_NO_TUNNEL: '1', NOMOS_NO_BROWSER: '1', HOST: '127.0.0.1',
      USERPROFILE: k, HOME: k, LOCALAPPDATA: k, XDG_DATA_HOME: k,
    },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  t.after(() => { if (p.exitCode === null) p.kill(); });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  await bekle(() => /ÖNEMLİ/.test(out), 20000);
  const satir = out.split(/\r?\n/).filter((x) => x.includes('Yedek klasörü / Backup folder:'));
  assert.equal(satir.length, 1, out);
  assert.ok(satir[0].includes(dir));
  const l = await bekle(async () => { const x = await listBackups(dir); return x.length ? x : null; }, 10000);
  assert.equal(l[0].counts.open, 1);
  const bitti = new Promise((r) => p.once('exit', r));
  p.kill();
  await bitti;
});

// ---------------------------------------------------------------- istemci

test('istemci: son yedek satiri yerelde ve uzakta farkli, yol yalniz gelirse; uyari ve ayar hatasi; kapaliyken satir yok', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/main-topbar.js'), 'utf8').replace(/\r\n/g, '\n');
  const govde = /export function localBackupLines\(b\) \{[\s\S]*?\n\}/.exec(src)[0].replace('export ', '');
  const yap = (dil) => new Function('t', 'savedWhen', `${govde}; return localBackupLines;`)((tr, en, v) => {
    let x = dil === 'en' ? en : tr;
    if (v) x = x.replace(/\{(\w+)\}/g, (m, kk) => String(v[kk]));
    return x;
  }, () => '14:30');
  const tr = yap('tr');
  const en = yap('en');
  const metin = (f, b) => f(b).map((l) => l.text);
  const acikB = { enabled: true, local: true, lastAt: 5, failed: null, misconfigured: false, dir: 'C:\\ev\\Nomos Yedekleri' };
  assert.deepEqual(metin(tr, acikB), ['Bu bilgisayardaki son yedek: 14:30', 'Yedek klasörü: C:\\ev\\Nomos Yedekleri']);
  assert.deepEqual(metin(en, acikB), ['Last backup on this computer: 14:30', 'Backup folder: C:\\ev\\Nomos Yedekleri']);
  const uzak = { ...acikB, local: false, dir: undefined };
  assert.deepEqual(metin(tr, uzak), ['Sunucu bilgisayarındaki son yedek: 14:30']);
  assert.deepEqual(metin(en, uzak), ['Last backup on the server computer: 14:30']);
  assert.deepEqual(metin(tr, { ...uzak, lastAt: 0 }), ['Sunucu bilgisayarında henüz yedek yok']);
  const dusuk = tr({ ...acikB, failed: { error: 'disk dolu', errorEn: 'disk full' } });
  assert.equal(dusuk[0].warn, true);
  assert.match(dusuk[0].text, /disk dolu/);
  assert.match(en({ ...acikB, failed: { error: 'disk dolu', errorEn: 'disk full' } })[0].text, /disk full/);
  assert.deepEqual(tr({ enabled: false, misconfigured: false }), []);
  assert.equal(tr({ enabled: false, misconfigured: true }).length, 1);
  assert.deepEqual(tr(null), []);
  // yalniz Kriz Masasinda ve taraf gozuyle bakarken degil; bildirim istemcide gosterilir
  assert.match(src, /const admin = store\.isAdmin\(\) && !store\.isViewingAs\(\);[\s\S]*const backupBox = admin \? el\('div\.save-info-backups'/);
  assert.match(fs.readFileSync(path.join(ROOT, 'public/js/main-app.js'), 'utf8'), /info\.code === 'sessionRecovered' \|\| info\.code === 'localBackupFailed'/);
  assert.ok(!/lock/i.test('localBackupFailed'), 'kilit seridi kurali bu kodu yakalamaz');
});
