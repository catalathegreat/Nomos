// Nomos: kurgusal Model BM kriz haritasi. SPEC-v40 bolum 1: sunucu dusmez, duserse ayni adreste yeniden acilir, bilgisayar uyumaz.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { startServer } from '../../server/index.js';
import { createSiteSupervisor } from '../../tools/baslat/site-bekcisi.mjs';
import { uyanikKomutu, uyanikTut } from '../../tools/baslat/uyanik.mjs';
import { createTunnelSupervisor } from '../../tools/baslat/baslat.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'zm-v40-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
  return d;
};
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
async function kadar(fn, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await bekle(50); }
  throw new Error('zaman asimi');
}
const saglikli = async (port) => { try { return (await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; } };

function yarimYukseltme(port, yol) {
  return new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1', () => {
      s.write(`GET ${yol} HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n\r\n`, () => {
        setTimeout(() => { s.resetAndDestroy(); resolve(); }, 15);
      });
    });
    s.on('error', () => resolve());
  });
}

test('1.1: yarida koparilan yukseltme istegi sunucuyu dusurmez; kutuphaneler yamali surumde', async (t) => {
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: tmp(t), quiet: true, backupIntervalMs: 0, localBackup: false });
  t.after(() => srv.close());
  const yakalanan = [];
  const dinle = (e) => yakalanan.push(e);
  process.on('uncaughtException', dinle);
  t.after(() => process.off('uncaughtException', dinle));
  for (let i = 0; i < 4; i++) for (const yol of ['/baska', '/socket.io/?EIO=4&transport=websocket']) await yarimYukseltme(srv.port, yol);
  await bekle(300);
  assert.deepEqual(yakalanan, []);
  assert.equal(await saglikli(srv.port), true);
  // Kendi sigortamiz engine.io'nun isleyicisinden once
  const ilk = srv.server.listeners('upgrade')[0];
  const sahte = new EventEmitter();
  ilk({}, sahte);
  assert.doesNotThrow(() => sahte.emit('error', new Error('ECONNRESET')));
  const req = createRequire(import.meta.url);
  const surum = (p) => req(path.join(ROOT, 'node_modules', p, 'package.json')).version.split('.').map(Number);
  const enAz = (v, w) => v[0] > w[0] || (v[0] === w[0] && (v[1] > w[1] || (v[1] === w[1] && v[2] >= w[2])));
  assert.ok(enAz(surum('engine.io'), [6, 6, 13]));
  assert.ok(enAz(surum('ws'), [8, 23, 0]));
});

async function bosPort() {
  return new Promise((r) => { const x = net.createServer(); x.listen(0, '127.0.0.1', () => { const { port } = x.address(); x.close(() => r(port)); }); });
}

test('1.2: sunucu sureci oldurulunce ayni portta kendiliginden acilir; ortam tasinir; kapanis temiz', { timeout: 90000 }, async (t) => {
  const dataDir = tmp(t);
  const eski = { ...process.env };
  t.after(() => { for (const k of ['NOMOS_PUBLIC_URL', 'HOST', 'NOMOS_BACKUP_DIR']) if (eski[k] === undefined) delete process.env[k]; else process.env[k] = eski[k]; });
  process.env.HOST = '127.0.0.1';
  process.env.NOMOS_BACKUP_DIR = 'off';
  const olay = [];
  const site = createSiteSupervisor({ dataDir, ports: [await bosPort()], restartDelaysMs: [100], onCrash: (r) => olay.push(['dustu', r]), onRestored: () => olay.push(['acildi']) });
  t.after(() => site.close());
  const { ready, failed } = await site.start();
  assert.equal(failed, undefined);
  assert.match(ready.folderLine, /Yedek|yedek/);
  site.setEnv({ NOMOS_PUBLIC_URL: 'https://ornek.trycloudflare.com' });
  const adres = async () => (await (await fetch(`http://127.0.0.1:${ready.port}/api/info`)).json()).publicUrl;
  assert.equal(await kadar(adres), 'https://ornek.trycloudflare.com');
  const ilkPid = site.child.pid;
  site.child.kill('SIGKILL');
  await kadar(() => olay.some((o) => o[0] === 'acildi'), 40000);
  assert.equal(olay[0][0], 'dustu');
  assert.notEqual(site.child.pid, ilkPid);
  assert.equal(site.port, ready.port);
  assert.equal(await saglikli(ready.port), true);
  assert.equal(await adres(), 'https://ornek.trycloudflare.com');
  assert.equal(await site.close(), 0);
  assert.equal(await saglikli(ready.port), false);
  assert.equal(fs.existsSync(path.join(dataDir, '.lock')), false, 'kilit birakildi');
});

// Sahte surec: gercek sunucu acmadan bekci kurallari
function sahteBekci(opt, davranis) {
  const acilan = [];
  const forkImpl = () => {
    const p = new EventEmitter();
    p.connected = true;
    p.pid = acilan.length + 1;
    p.kill = () => p.emit('exit', null, 'SIGKILL');
    p.send = (m, cb) => { p.gelen = [...(p.gelen || []), m]; if (cb) cb(); setImmediate(() => davranis(p, m, acilan.length)); };
    acilan.push(p);
    return p;
  };
  return { acilan, site: createSiteSupervisor({ dataDir: 'x', ports: [1, 2], forkImpl, ...opt }) };
}

test('1.2: ilk acilis hatasi yeniden denenmez; sonraki cokmelerde bekleme artar, saglam kalinca sifirlanir, port sabit', async () => {
  const a = sahteBekci({}, (p, m) => { if (m.t === 'start') { p.emit('message', { t: 'failed', code: 'NOMOS_LOCKED', message: 'acik', messageEn: 'open', lockPort: 3000 }); p.emit('exit', 1); } });
  const r = await a.site.start();
  assert.equal(r.failed.code, 'NOMOS_LOCKED');
  assert.equal(r.failed.lockPort, 3000);
  await bekle(20);
  assert.equal(a.acilan.length, 1);

  const beklemeler = [];
  const b = sahteBekci({ restartDelaysMs: [1, 2, 3], stableMs: 100000, onCrash: (_r, w) => beklemeler.push(w) }, (p, m, n) => {
    if (m.t !== 'start') return;
    if (n === 3) { p.emit('message', { t: 'failed', code: 'EADDRINUSE' }); p.emit('exit', 1); return; } // port henuz bosalmadi: yine denenir
    p.emit('message', { t: 'ready', port: 2, folderLine: '', notes: [] });
    if (n < 5) setImmediate(() => p.emit('exit', 1));
  });
  assert.equal((await b.site.start()).ready.port, 2);
  await kadar(() => b.acilan.length === 5);
  await bekle(20);
  assert.deepEqual(beklemeler, [1, 2, 3, 3]);
  assert.deepEqual(b.acilan.map((p) => p.gelen[0].ports), [[1, 2], [2], [2], [2], [2]]);

  const c = sahteBekci({ restartDelaysMs: [1, 50], stableMs: 0, onCrash: (_r, w) => assert.equal(w, 1) }, (p, m, n) => {
    if (m.t === 'close') { p.emit('exit', 0); return; }
    p.emit('message', { t: 'ready', port: 7, folderLine: '', notes: [] });
    if (n < 4) setImmediate(() => p.emit('exit', 1));
  });
  await c.site.start();
  await kadar(() => c.acilan.length === 4);
  assert.equal(await c.site.close(), 0);
  await bekle(20);
  assert.equal(c.acilan.length, 4, 'kapatilan site yeniden acilmaz');
});

test('1.2 birlesik: yeniden acilirken takilan surec oldurulup yeniden denenir, sure uzar; ilk acilista sinir yok', async () => {
  const olen = [];
  const a = sahteBekci({ restartDelaysMs: [1], startTimeoutMs: 40, onCrash: (r) => olen.push([r, Date.now()]) }, (p, m, n) => {
    if (m.t === 'close') { p.emit('exit', 0); return; }
    if (n === 2 || n === 3) return; // takildi: ne hazir ne kapali
    setTimeout(() => p.emit('message', { t: 'ready', port: 2, folderLine: '', notes: [] }), n === 1 ? 100 : 0);
    if (n === 1) setTimeout(() => p.emit('exit', 1), 120);
  });
  assert.equal((await a.site.start()).ready.port, 2, 'ilk acilis siniri asabilir');
  await kadar(() => a.acilan.length === 4, 5000);
  await bekle(80);
  assert.deepEqual(olen.map((o) => o[0]), [1, 'TIMEOUT', 'TIMEOUT']);
  assert.ok(olen[2][1] - olen[1][1] >= 75, 'ikinci takilmada sure iki kat');
  assert.equal(a.acilan.length, 4, 'hazir olan surec sinirla oldurulmez');
  assert.equal(await a.site.close(), 0);
});

test('1.2 birlesik: cloudflared baslatilamazsa baslatici (ve site) dusmez, tunel yeniden denenir', async () => {
  const yakalanan = [];
  const dinle = (e) => yakalanan.push(e);
  process.on('uncaughtException', dinle);
  process.on('unhandledRejection', dinle);
  try {
    let n = 0;
    const adres = [];
    const tunel = createTunnelSupervisor({
      cloudflared: 'cf', localUrl: 'http://x', retryDelaysMs: [1, 1, 1, 1], log: () => {}, healthy: async () => false,
      onUrl: (u, b) => adres.push([u, b.late]),
      spawnImpl: () => {
        n++;
        if (n === 2) throw Object.assign(new Error('spawn UNKNOWN'), { code: 'UNKNOWN' });
        const p = new EventEmitter();
        p.kill = () => {};
        if (n === 3) setImmediate(() => p.emit('error', Object.assign(new Error('spawn cf EPERM'), { code: 'EPERM' })));
        else {
          p.stderr = new EventEmitter();
          setImmediate(() => {
            if (n === 1) { p.emit('error', new Error('spawn cf ENOENT')); return; }
            p.stderr.emit('data', 'https://a-b.trycloudflare.com\nINF Registered tunnel connection');
          });
        }
        return p;
      },
    });
    assert.equal(await tunel.start(), null);
    await kadar(() => adres.length, 3000);
    assert.equal(n, 4);
    assert.deepEqual(adres, [['https://a-b.trycloudflare.com', true]]);
    tunel.stop();
    assert.deepEqual(yakalanan, []);
  } finally {
    process.off('uncaughtException', dinle);
    process.off('unhandledRejection', dinle);
  }
});

test('1.2 birlesik: kapanis isleyicileri tunel beklenmeden once takilir', () => {
  const bas = fs.readFileSync(path.join(ROOT, 'tools/baslat.mjs'), 'utf8');
  const yer = (x) => { const i = bas.indexOf(x); assert.ok(i > 0, x); return i; };
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) assert.ok(yer(`process.on('${s}', shutdown)`) < yer(': await ensureCloudflared();'));
  assert.match(bas, /publicUrl = await tunnel\.start\(\);\s+if \(closing\) return;/);
});

test('1.3: uyku engeli yalniz baslatici yasarken; kapatilabilir; arac yoksa site calisir', () => {
  const ps = Buffer.from(uyanikKomutu(42, 'win32').args.at(-1), 'base64').toString('utf16le');
  assert.match(ps, /SetThreadExecutionState[\s\S]*Wait-Process -Id 42$/);
  assert.deepEqual(uyanikKomutu(42, 'darwin'), { cmd: 'caffeinate', args: ['-i', '-w', '42'] });
  assert.ok(uyanikKomutu(42, 'linux').args.includes('--pid=42'));
  let n = 0;
  const p = new EventEmitter();
  p.kill = () => { n++; };
  const u = uyanikTut({ env: {}, spawnImpl: () => p });
  assert.equal(u.active, true);
  u.stop();
  assert.equal(n, 1);
  assert.equal(uyanikTut({ env: { NOMOS_ALLOW_SLEEP: '1' }, spawnImpl: () => assert.fail('acilmamali') }).active, false);
  assert.equal(uyanikTut({ env: {}, spawnImpl: () => { throw new Error('yok'); } }).active, false);
  const bas = fs.readFileSync(path.join(ROOT, 'tools/baslat.mjs'), 'utf8');
  assert.ok(bas.indexOf('const uyanik = uyanikTut()') > bas.indexOf('await site.start()'));
  assert.match(bas, /uyanik\.stop\(\);\s+process\.exit\(await site\.close\(\)\)/);
});
