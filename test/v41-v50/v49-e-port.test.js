// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol E, T-2 (ayni portta baska program) ve T-10 (yazilamayan klasor).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fork, execFileSync } from 'node:child_process';
import os from 'node:os';
import { portTakenBy } from '../../server/own-port.js';
import { startServer } from '../../server/index.js';
import { folderProblem } from '../../server/data-home.js';
import { createSiteSupervisor } from '../../tools/baslat/site-bekcisi.mjs';
import { createTunnelSupervisor, tunelHedefi } from '../../tools/baslat/baslat.mjs';
import { ROOT, baslatici, kadar, tmp } from '../yardimcilar/v49-e-ortak.js';

const bosPort = async () => { const s = net.createServer(); await new Promise((r) => s.listen(0, '0.0.0.0', r)); const { port } = s.address(); await new Promise((r) => s.close(r)); return port; };
// Oteki program: HTTP konusan ya da hic yanit vermeyen
async function baska(t, host, port = 0, sessiz = false) {
  const s = sessiz ? net.createServer(() => {}) : http.createServer((q, r) => r.end('BASKA PROGRAM'));
  const acik = new Set();
  s.on('connection', (c) => { acik.add(c); c.on('error', () => {}); });
  await new Promise((resolve, reject) => { s.once('error', reject); s.listen(port, host, resolve); });
  t.after(() => { for (const c of acik) c.destroy(); return new Promise((r) => s.close(r)); });
  return s.address().port;
}
const ipv6 = await new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.listen(0, '::1', () => s.close(() => r(true))); });
const WIN = process.platform === 'win32'; // 127.0.0.1 doluyken 0.0.0.0 dinlemek yalniz burada kabul edilir

for (const host of ['127.0.0.1', '::1']) {
  const skip = host === '::1' ? !ipv6 : !WIN;
  test(`${host} adresinde baska program varken port bizim sayilmaz`, { skip }, async (t) => {
    for (const sessiz of [false, true]) {
      const port = await baska(t, host, 0, sessiz);
      const s = http.createServer();
      await new Promise((resolve, reject) => { s.once('error', reject); s.listen(port, '0.0.0.0', resolve); });
      assert.equal(await portTakenBy(s, { acceptMs: 300 }), host);
      assert.equal(s.listenerCount('connection'), http.createServer().listenerCount('connection'), 'dinleyici kalmadi');
      await new Promise((r) => { s.close(r); s.closeAllConnections(); });
    }
  });

  test(`baslatici: ${host} adresindeki programin portunu atlar, adres kendi sitemizi gosterir`, { skip }, async (t) => {
    const p1 = await baska(t, host);
    const p2 = await bosPort();
    const dir = tmp(t);
    // ayni surec, iki port: NOMOS_PORT tek port aldigi icin liste bekciden verilir
    const site = createSiteSupervisor({ dataDir: dir, ports: [p1, p2], hangMs: 0, forkImpl: () => fork(path.join(ROOT, 'tools/site-sureci.mjs'), [], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }) });
    const r = await site.start();
    try {
      assert.equal(r.ready && r.ready.port, p2, JSON.stringify(r));
      for (const a of ['localhost', '127.0.0.1']) assert.equal((await (await fetch(`http://${a}:${p2}/api/health`)).json()).name, 'Nomos');
    } finally { assert.equal(await site.close(), 0); }
    // tek port secenegi varsa acilmaz ve nedenini yazar
    const b = baslatici(t, tmp(t), { NOMOS_PORT: String(p1) });
    assert.equal(await b.cikis, 1, b.out());
    assert.match(b.out(), new RegExp(`Boş port bulunamadı \\(${p1}\\)`));
    assert.match(b.out(), new RegExp(`No free port found \\(${p1}\\)`));
    assert.doesNotMatch(b.out(), /ÖNEMLİ/);
  });
}

test('port bizimse: yogun dongude de bizim sayilir; yeniden acilan site ayni portta kalir ve denetim onu durdurmaz', async () => {
  const s = http.createServer();
  await new Promise((r) => s.listen(0, '0.0.0.0', r));
  const mesgul = setInterval(() => { const e = performance.now() + 60; while (performance.now() < e); }, 1);
  try { for (let i = 0; i < 5; i++) assert.equal(await portTakenBy(s), null); } finally { clearInterval(mesgul); }
  await new Promise((r) => s.close(r));
  // bekci: ilk acilista denetim istenir, ayni portta yeniden acmada istenmez (adres dagitilmis)
  const gelen = [];
  const site = createSiteSupervisor({ dataDir: 'x', ports: [5, 6], hangMs: 0, restartDelaysMs: [1],
    forkImpl: () => { const p = new EventEmitter(); Object.assign(p, { connected: true, kill() {}, send(m) { gelen.push(m); if (m.t === 'start') setImmediate(() => p.emit('message', { t: 'ready', port: 5 })); else setImmediate(() => p.emit('exit', 0)); } }); return p; } });
  await site.start();
  site.child.emit('exit', 1);
  await kadar(() => gelen.length === 2);
  assert.deepEqual(gelen.map((m) => [m.ports, m.again === true]), [[[5, 6], false], [[5], true]]);
  await site.close();
});

test('tunel dogru porta kurulur: secilen port, IPv4 adresi; HOST elle verilmisse eskisi gibi', async () => {
  assert.equal(tunelHedefi(3001, undefined), 'http://127.0.0.1:3001');
  assert.equal(tunelHedefi(3001, '0.0.0.0'), 'http://127.0.0.1:3001');
  assert.equal(tunelHedefi(3001, '192.168.1.5'), 'http://localhost:3001');
  let args;
  const sahte = new EventEmitter();
  sahte.kill = () => {};
  const tn = createTunnelSupervisor({ cloudflared: 'yok', localUrl: tunelHedefi(3002, ''), spawnImpl: (c, a) => { args = a; return sahte; }, log: () => {} });
  const p = tn.start();
  assert.equal(args[args.indexOf('--url') + 1], 'http://127.0.0.1:3002');
  tn.stop();
  sahte.emit('exit', 0);
  await p;
});

test('yazilamayan klasor: iki dilli tek cumle, klasor yolu; baska hata ve port izni ayri', () => {
  for (const code of ['EPERM', 'EACCES', 'EROFS', 'ENOSPC']) {
    const f = folderProblem(Object.assign(new Error('x'), { code, syscall: 'open', path: path.join('a', 'b', '.lock') }), 'K:\\veri');
    assert.match(f.tr, /Veri klasörüne yazılamıyor.*boş yere.*virüs koruyucunun klasör korumasına.*K:\\veri/);
    assert.match(f.en, /data folder cannot be written to.*free disk space.*antivirus.*K:\\veri/);
    assert.equal(/diskte yer kalmamış/.test(f.tr), code === 'ENOSPC');
    assert.doesNotMatch(f.tr + f.en, /[‘’“”—]/);
  }
  assert.equal(folderProblem(Object.assign(new Error('x'), { code: 'EACCES', syscall: 'listen' }), 'K'), null);
  assert.equal(folderProblem(new TypeError('x'), 'K'), null);
});

test('baslatici ve npm start yazilamayan klasorde: yigin izi yok, cikis 1', { skip: !WIN }, async (t) => {
  const dir = tmp(t, 'nomos-v49e-Şehir-');
  const kim = os.userInfo().username;
  execFileSync('icacls', [dir, '/deny', `${kim}:(OI)(CI)(WD,AD)`], { stdio: 'ignore' });
  t.after(() => execFileSync('icacls', [dir, '/remove:d', kim, '/T', '/C'], { stdio: 'ignore' }));
  for (const [file, env] of [['tools/baslat.mjs', { NOMOS_PORT: String(await bosPort()) }], ['server/index.js', { PORT: String(await bosPort()) }]]) {
    const b = baslatici(t, dir, env, file);
    assert.equal(await b.cikis, 1, b.out());
    assert.match(b.out(), /Veri klasörüne yazılamıyor/);
    assert.match(b.out(), /The data folder cannot be written to/);
    assert.ok(b.out().includes(dir), b.out());
    assert.doesNotMatch(b.out(), /\n\s+at |EPERM|EACCES/);
  }
});

test('startServer: basarisiz dinleme kilidi ve soketi birakir, ayni klasorle sonraki port acilir', { skip: !ipv6 }, async (t) => {
  const port = await baska(t, '::1');
  const dir = tmp(t);
  const ayar = { host: '0.0.0.0', quiet: true, localBackup: false, backupIntervalMs: 0, mediaSweepMs: 0, warmMs: 0 };
  await assert.rejects(startServer({ ...ayar, dataDir: dir, port, ownPort: true }), { code: 'EADDRINUSE' });
  const bos = net.createServer(); // port hemen bosaldi
  await new Promise((resolve, reject) => { bos.once('error', reject); bos.listen(port, '0.0.0.0', resolve); });
  await new Promise((r) => bos.close(r));
  const srv = await startServer({ ...ayar, dataDir: dir, port: 0, ownPort: true });
  await srv.close();
  assert.ok(!fs.existsSync(path.join(dir, '.lock')));
});
