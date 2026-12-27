// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol G: X-3 (donma bekcisi, portu sonradan baska program tutunca
// saglikli sureci kapatmaz; gercekten donani yine kapatip acar) ve X-4 (port yoklamasi yalniz dinlenen adrese gore).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fork } from 'node:child_process';
import { portTakenBy } from '../../server/own-port.js';
import { askHealth, createSiteSupervisor } from '../../tools/baslat/site-bekcisi.mjs';
import { ROOT, bekle, kadar, tmp } from '../yardimcilar/v49-e-ortak.js';

const WIN = process.platform === 'win32'; // 0.0.0.0 ile 127.0.0.1 ayni portu ayri ayri yalniz burada dinler
const lan = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal);
const dinle = (s, port, host) => new Promise((resolve, reject) => { s.once('error', reject); s.listen(port, host, () => resolve(s.address().port)); });
function baska(t) { // HTTP konusmayan program
  const acik = new Set();
  const s = net.createServer((c) => { acik.add(c); c.on('error', () => {}); });
  s.birak = () => { for (const c of acik) c.destroy(); return new Promise((r) => s.close(r)); };
  t.after(() => s.birak());
  return s;
}

test('X-3: portu sonradan baska program tutan saglikli site kapatilmaz, bir kez soylenir; surec donarsa yine kapatilip acilir', { skip: !WIN || !lan, timeout: 120000 }, async (t) => {
  const dir = tmp(t, 'nomos-v49g-');
  const eski = { ...process.env };
  t.after(() => { for (const k of ['HOST', 'NOMOS_BACKUP_DIR']) if (eski[k] === undefined) delete process.env[k]; else process.env[k] = eski[k]; });
  delete process.env.HOST;
  process.env.NOMOS_BACKUP_DIR = 'off';
  const kilit = path.join(dir, 'kilit.mjs');
  fs.writeFileSync(kilit, "process.on('message', (m) => { if (m && m.t === 'don') for (;;); });\n");
  const olay = [];
  const site = createSiteSupervisor({ dataDir: path.join(dir, 'veri'), ports: [0], restartDelaysMs: [100], hangMs: 1500, healthEveryMs: 200, healthTimeoutMs: 500, pingTimeoutMs: 5000, closeTimeoutMs: 1500,
    forkImpl: () => fork(path.join(ROOT, 'tools/site-sureci.mjs'), [], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], execArgv: ['--import', `data:text/javascript,import(${encodeURIComponent(JSON.stringify(new URL(`file:///${kilit.replace(/\\/g, '/')}`).href))})`] }),
    onTaken: (adres) => olay.push(`tutuldu ${adres}`), onHang: () => olay.push('dondu'), onCrash: (why) => olay.push(why), onRestored: () => olay.push('acildi') });
  t.after(() => site.close());
  const { ready, failed } = await site.start();
  assert.equal(failed, undefined);
  const saglik = async () => (await (await fetch(`http://${lan.address}:${ready.port}/api/health`)).json()).name;
  const pid = site.child.pid;
  const oteki = baska(t);
  await dinle(oteki, ready.port, '127.0.0.1');
  await kadar(() => olay.length > 0, 30000, 'bekci sustu');
  await bekle(6000); // sinirin birkac kati: ne kapatma ne ikinci uyari
  assert.deepEqual(olay, ['tutuldu 127.0.0.1']);
  assert.equal(site.child.pid, pid);
  assert.equal(await saglik(), 'Nomos');
  // port hala baskasinda, surec gercekten donuyor
  site.child.send({ t: 'don' });
  await kadar(() => olay.includes('acildi'));
  assert.deepEqual(olay.slice(1, 4), ['dondu', 'HUNG', 'acildi']);
  assert.notEqual(site.child.pid, pid);
  assert.equal(await saglik(), 'Nomos');
  await oteki.birak();
  assert.equal(await site.close(), 0);
});

test('X-3: portu tutan program tam yoklama sirasinda kapanirsa site kapatilmaz; portu kendisinde olan ama yanit vermeyen surec yine yeniden acilir', { timeout: 30000 }, async (t) => {
  const olay = [];
  let saglik = () => false;
  let sorulan = 0;
  let pid = 0;
  const site = createSiteSupervisor({ dataDir: 'yok', ports: [1], restartDelaysMs: [20], hangMs: 60, healthEveryMs: 10, healthTimeoutMs: 500, pingTimeoutMs: 500, closeTimeoutMs: 50,
    forkImpl: () => { // surecin yerine: hep yasiyor, portu kendisinde
      const p = Object.assign(new EventEmitter(), { pid: ++pid, connected: true, exitCode: null });
      p.send = (m) => {
        if (m.t === 'start') setImmediate(() => p.emit('message', { t: 'ready', port: 1 }));
        else if (m.t === 'ping') { olay.push('soruldu'); if (saglik.acilir) saglik = () => true; setImmediate(() => p.emit('message', { t: 'pong', taken: null })); }
        else if (m.t === 'close') setImmediate(() => p.emit('exit', 0, null));
      };
      p.kill = () => p.emit('exit', null, 'SIGKILL');
      return p;
    },
    healthImpl: async () => { sorulan++; return saglik(); }, onHang: () => olay.push('dondu'), onRestored: () => olay.push('acildi') });
  t.after(() => site.close());
  saglik.acilir = true; // oteki program surece sorulurken kapandi
  await site.start();
  await kadar(() => olay.length > 0, 10000, 'surece sorulmadi');
  const n = sorulan;
  await kadar(() => sorulan > n + 20, 10000, 'yoklama surmedi');
  assert.deepEqual([olay, pid], [['soruldu'], 1]);
  saglik = () => false; // port surecte, yanit yok: bugunku gibi yeniden acilir
  await kadar(() => olay.includes('acildi'), 10000, 'yeniden acilmadi');
  assert.deepEqual([olay.slice(0, 4), pid], [['soruldu', 'soruldu', 'dondu', 'acildi'], 2]);
});

test('X-3: portu tutan program web sunucusuysa da onun yaniti bizim sayilmaz', async (t) => {
  let body = 'BASKA PROGRAM';
  let code = 200;
  const s = http.createServer((q, r) => { r.statusCode = code; r.end(body); });
  t.after(() => { s.closeAllConnections(); s.close(); });
  const port = await dinle(s, 0, '127.0.0.1');
  assert.equal(await askHealth(port, 2000, '127.0.0.1'), false);
  body = 'x'.repeat(1e5);
  assert.equal(await askHealth(port, 2000, '127.0.0.1'), false);
  body = JSON.stringify({ ok: true, name: 'Nomos' });
  assert.equal(await askHealth(port, 2000, '127.0.0.1'), true);
  [code, body] = [503, '{}']; // kaydedemeyen sunucu da calisiyor
  assert.equal(await askHealth(port, 2000, '127.0.0.1'), true);
});

test('X-3: baslatici durumu iki dilde, adresiyle ve ne yapilacagiyla yazar', () => {
  const bas = fs.readFileSync(path.join(ROOT, 'tools/baslat.mjs'), 'utf8');
  const m = /onTaken: [\s\S]*?\n {4}\},/.exec(bas);
  assert.ok(m);
  assert.match(m[0], /UYARI: [\s\S]*O programı kapatın[\s\S]*WARNING: [\s\S]*Close that program/);
  assert.doesNotMatch(m[0], /[‘’“”—]/);
});

test('X-4: belirli bir ag adresini dinleyen sunucu yerel adreste baska program var diye portu dolu saymaz', { skip: !lan }, async (t) => {
  const oteki = baska(t);
  const port = await dinle(oteki, 0, '127.0.0.1');
  const sunucu = (host) => { const s = http.createServer(); t.after(() => { s.closeAllConnections(); s.close(); }); return dinle(s, port, host).then(() => s); };
  const s = await sunucu(lan.address);
  assert.equal(await portTakenBy(s, { acceptMs: 300 }), null);
  await new Promise((r) => { s.close(r); s.closeAllConnections(); });
  if (!WIN) return;
  const hepsi = await sunucu('0.0.0.0');
  assert.equal(await portTakenBy(hepsi, { acceptMs: 300 }), '127.0.0.1');
});
