// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol K2, kusur 4: cokmeyen ama donan yerel sunucu. Bekci
// (tools/site-bekcisi.mjs) yanit vermeyen sureci kapatip ayni adreste yeniden acar; uyku ve yogun makine yanlis alarm vermez.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { fork } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { HANG_MS, HEALTH_EVERY_MS, HEALTH_TIMEOUT_MS, askHealth, createSiteSupervisor } from '../../tools/baslat/site-bekcisi.mjs';
import { donmaSiniri } from '../../tools/baslat/baslat.mjs';
import { WAR_WORKER_TIMEOUT_MS } from '../../server/war-runner.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
async function kadar(fn, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await bekle(50); }
  throw new Error('zaman asimi');
}

// Sahte surec ve sahte saat: yoklama basina gecen sure verilir. cevap(n): n'inci yoklamada yanit var mi, ya da { ok, ms }
function bekci(cevap, opt = {}) {
  const acilan = [];
  const olay = [];
  let now = 0;
  let n = 0;
  const forkImpl = () => {
    const p = new EventEmitter();
    Object.assign(p, { connected: true, pid: acilan.length + 1, gelen: [] });
    p.kill = () => { olay.push('olduruldu'); p.emit('exit', null, 'SIGKILL'); };
    p.send = (m) => { p.gelen.push(m.t); if (m.t === 'start') setImmediate(() => p.emit('message', { t: 'ready', port: 5, folderLine: '', notes: [] })); else if (m.t === 'ping') { if (opt.pong) setImmediate(() => p.emit('message', { t: 'pong', taken: null })); } else if (p.kapan || opt.kapanir) setImmediate(() => p.emit('exit', 0)); };
    acilan.push(p);
    return p;
  };
  const site = createSiteSupervisor({ dataDir: 'x', ports: [5], forkImpl, hangMs: 180000, healthEveryMs: 1, closeTimeoutMs: 20, pingTimeoutMs: opt.pong ? 60000 : 20, restartDelaysMs: [1], clock: () => now,
    healthImpl: async () => { const r = cevap(++n); now += r && r.ms ? r.ms : 20000; return r && typeof r === 'object' ? r.ok : r; },
    healthTimeoutMs: 10000, onHang: (ms) => olay.push(['dondu', ms]), onCrash: (why) => olay.push(['dustu', why]), onRestored: () => olay.push('acildi'), ...opt });
  return { site, acilan, olay, yoklama: () => n };
}

test('sinir: en uzun mesru hesaptan (120x120 cephe, 120 sn) uzun; yoklama araliklari ve ayar', () => {
  assert.ok(HANG_MS >= WAR_WORKER_TIMEOUT_MS + 60000);
  assert.ok(HEALTH_EVERY_MS + HEALTH_TIMEOUT_MS <= HANG_MS / 6, 'karar tek yoklamaya kalmaz');
  assert.deepEqual([undefined, '', 'x', '-1', '0', '45'].map((v) => donmaSiniri(v)), [null, null, null, null, 0, 45000]);
});

test('yanit hic gelmezse: once kaydedip kapanmasi istenir, cozulmezse oldurulur, ayni adreste acilir', async () => {
  const b = bekci((n) => n < 4 || n > 20); // dorduncu yoklamada donar
  await b.site.start();
  await kadar(() => b.olay.includes('acildi'));
  assert.deepEqual(b.olay, [['dondu', 180000], 'olduruldu', ['dustu', 'HUNG'], 'acildi']);
  assert.deepEqual(b.acilan[0].gelen, ['start', 'ping', 'close']); // once surecin kendisine sorulur
  assert.equal(b.acilan.length, 2);
  const c = bekci((n) => n > 12, { kapanir: true }); // son anda cozulur: kaydedip kendisi kapanir
  await c.site.start();
  await kadar(() => c.olay.includes('acildi'));
  assert.deepEqual(c.olay, [['dondu', 180000], ['dustu', 'HUNG'], 'acildi']);
  const d = bekci((n) => n > 12, { pong: true, kapanir: true }); // surec yasiyor ve port onun, ama site yanit vermiyor: yine yeniden acilir
  await d.site.start();
  await kadar(() => d.olay.includes('acildi'));
  assert.deepEqual(d.olay, [['dondu', 180000], ['dustu', 'HUNG'], 'acildi']);
  for (const x of [b, c, d]) { x.acilan.at(-1).kapan = true; await x.site.close(); }
  const was = b.yoklama();
  await bekle(30);
  assert.equal(b.yoklama(), was, 'kapanan site yoklanmaz');
});

test('yanlis alarm yok: arada tek yanit, uykudan donus, tamamen dolu makine ve kapali denetim', async () => {
  const cases = {
    'uzun hesap: 170 saniye sessiz, sonra yanit': (n) => n % 9 === 0,
    'uyku: yoklama saatler surmus gorunur': (n) => (n % 7 === 0 ? { ok: false, ms: 8 * 3600e3 } : false),
    'dolu makine: bekcinin kendisi de gecikir': () => ({ ok: false, ms: 70000 }),
  };
  for (const [name, fn] of Object.entries(cases)) {
    const b = bekci(fn);
    await b.site.start();
    await kadar(() => b.yoklama() > 60);
    assert.deepEqual([b.olay, b.acilan.length], [[], 1], name);
    b.acilan[0].kapan = true;
    await b.site.close();
  }
  const off = bekci(() => false, { hangMs: 0 });
  await off.site.start();
  await bekle(30);
  assert.equal(off.yoklama(), 0);
  off.acilan[0].kapan = true;
  await off.site.close();
});

test('yoklama: her HTTP yaniti (kaydedemeyen sunucunun 503 u de) canli; baglanamama ve sessizlik degil', async (t) => {
  const srv = http.createServer((req, res) => { if (req.url === '/api/health' && !srv.sus) { res.statusCode = 503; res.end('{}'); } });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => { srv.closeAllConnections(); srv.close(); });
  const { port } = srv.address();
  assert.equal(await askHealth(port, 2000, '0.0.0.0'), true);
  srv.sus = true;
  assert.equal(await askHealth(port, 200, '127.0.0.1'), false);
  const bos = await new Promise((r) => { const x = net.createServer(); x.listen(0, '127.0.0.1', () => { const p = x.address().port; x.close(() => r(p)); }); });
  assert.equal(await askHealth(bos, 2000), false);
});

test('gercek donma: olay dongusu kilitlenen sunucu kapatilip ayni portta acilir, donmadan once yazilan komite yerinde', { timeout: 150000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zm-v49-donma-'));
  const eski = { ...process.env };
  t.after(() => {
    for (const k of ['HOST', 'NOMOS_BACKUP_DIR']) if (eski[k] === undefined) delete process.env[k]; else process.env[k] = eski[k];
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  process.env.HOST = '127.0.0.1';
  process.env.NOMOS_BACKUP_DIR = 'off';
  // Yapay donma: surec yasar, portu dinler gorunur, ama olay dongusu bir daha donmez
  const kilit = path.join(dir, 'kilit.mjs');
  fs.writeFileSync(kilit, "process.on('message', (m) => { if (m && m.t === 'don') for (;;); });\n");
  const veri = path.join(dir, 'veri');
  const olay = [];
  const site = createSiteSupervisor({ dataDir: veri, ports: [0], restartDelaysMs: [100], hangMs: 6000, healthEveryMs: 500, healthTimeoutMs: 1500, closeTimeoutMs: 1500, pingTimeoutMs: 3000,
    forkImpl: () => fork(path.join(ROOT, 'tools/site-sureci.mjs'), [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], execArgv: ['--import', `data:text/javascript,import(${encodeURIComponent(JSON.stringify(new URL(`file:///${kilit.replace(/\\/g, '/')}`).href))})`] }),
    onHang: () => olay.push('dondu'), onCrash: (why) => olay.push(why), onRestored: () => olay.push('acildi') });
  t.after(() => site.close());
  const { ready, failed } = await site.start();
  assert.equal(failed, undefined);
  const url = `http://127.0.0.1:${ready.port}`;
  const post = async (p, body) => { const r = await fetch(url + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return [r.status, await r.json()]; };
  const pw = `deneme-${Math.random().toString(36).slice(2)}`;
  const [st, made] = await post('/api/sessions', { name: 'Donma denemesi', adminUsername: 'masa', adminPassword: pw });
  assert.ok(st < 300, JSON.stringify(made));
  await bekle(1500); // saglikliyken alarm yok; kayit diskte
  assert.deepEqual(olay, []);
  const pid = site.child.pid;
  site.child.send({ t: 'don' });
  await kadar(() => olay.includes('acildi'));
  assert.deepEqual(olay, ['dondu', 'HUNG', 'acildi']);
  assert.notEqual(site.child.pid, pid);
  assert.equal(site.port, ready.port);
  const [back, login] = await post('/api/login', { code: made.code, username: 'masa', password: pw });
  assert.ok(back < 300 && login.token, 'komite ve girisi duruyor');
  assert.equal(await site.close(), 0);
  assert.equal(fs.existsSync(path.join(veri, '.lock')), false);
});

test('baslatici: iki platform ayni betigi calistirir; donma pencereye iki dilde yazilir', () => {
  const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  assert.match(read('Nomos Başlat.bat'), /node tools\\baslat\.mjs/);
  assert.match(read('tools/baslat-unix.sh'), /node tools\/baslat\.mjs/);
  const bas = read('tools/baslat.mjs');
  assert.match(bas, /onHang: [\s\S]{0,700}yanıt vermiyor \(donmuş\)[\s\S]{0,300}has not responded/);
  const env = read('docs/tr/ORTAM-DEGISKENLERI.md') + '\n' + read('docs/en/ENVIRONMENT.md');
  assert.equal((env.match(/`NOMOS_HANG_SECONDS`/g) || []).length, 2, 'TR ve EN ortam belgesi');
});
