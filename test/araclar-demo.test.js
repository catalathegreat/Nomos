// Gelistirme plani 20: tools/seed_demo.mjs yalniz bos sunucuya ya da --zorla ile yazar.
// Betik ayri surecte kosar (sunucu bu surecte; senkron cagri olay dongusunu kilitler). Sahte sunucu her istegi kaydeder:
// reddedilen kosuda POST /api/sessions hic gelmemeli.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEED = path.join(ROOT, 'tools', 'seed_demo.mjs');

function seed(...args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [SEED, ...args], { cwd: ROOT, timeout: 30000 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, stdout, stderr });
    });
  });
}

// info: /api/info yaniti (null: 404). Diger her istek kaydedilir ve 500 ile doner (betik orada durur).
async function sahteSunucu(info) {
  const istekler = [];
  const srv = http.createServer((req, res) => {
    istekler.push(`${req.method} ${req.url}`);
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET' && req.url === '/api/info' && info) {
      res.end(JSON.stringify(info));
      return;
    }
    res.statusCode = req.url === '/api/info' ? 404 : 500;
    res.end(JSON.stringify({ error: 'sahte', errorEn: 'fake' }));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}`, istekler, kapat: () => new Promise((r) => srv.close(r)) };
}

const yazmayaKalkti = (istekler) => istekler.includes('POST /api/sessions');

test('seed_demo: komitesi olan sunucuya --zorla olmadan yazmaz', async () => {
  const s = await sahteSunucu({ name: 'Zorby Map', sessionCount: 2 });
  try {
    const r = await seed(s.url);
    assert.equal(r.code, 3, r.stderr);
    assert.match(r.stderr, /2 komite var/);
    assert.match(r.stderr, /has 2 committee/);
    assert.match(r.stderr, /--zorla/);
    assert.deepEqual(s.istekler, ['GET /api/info']);
  } finally { await s.kapat(); }
});

test('seed_demo: komite sayisini bildirmeyen sunucuya --zorla olmadan yazmaz', async () => {
  const s = await sahteSunucu({ name: 'Zorby Map', publicUrl: null, lan: [] });
  try {
    const r = await seed(`${s.url}/`);
    assert.equal(r.code, 3, r.stderr);
    assert.match(r.stderr, /bildirmiyor/);
    assert.match(r.stderr, /does not report/);
    assert.equal(yazmayaKalkti(s.istekler), false);
  } finally { await s.kapat(); }
});

test('seed_demo: Zorby Map olmayan ya da ulasilamayan sunucuya --zorla ile de yazmaz', async () => {
  const yabanci = await sahteSunucu({ name: 'Baska Uygulama', sessionCount: 0 });
  const bilgisiz = await sahteSunucu(null);
  try {
    for (const url of [yabanci.url, bilgisiz.url]) {
      const r = await seed(url, '--zorla');
      assert.equal(r.code, 3, r.stderr);
      assert.match(r.stderr, /Zorby Map sunucusu bulunamadı/);
      assert.match(r.stderr, /No Zorby Map server was found/);
    }
    assert.equal(yazmayaKalkti(yabanci.istekler) || yazmayaKalkti(bilgisiz.istekler), false);
  } finally { await yabanci.kapat(); await bilgisiz.kapat(); }
  // ulasilamayan sunucu: port tutulur ve her baglanti hemen kesilir. Port kapatilip bos birakilirsa paralel kosan baska bir
  // testin sunucusu ayni portu alabiliyordu; betik onu Zorby Map sanip yaziyordu (v27 kapanisi, tam kosuda bir kez)
  const kesen = net.createServer((sock) => { sock.destroy(); });
  await new Promise((ok) => { kesen.listen(0, '127.0.0.1', ok); });
  try {
    const r = await seed(`http://127.0.0.1:${kesen.address().port}`, '--zorla');
    assert.equal(r.code, 3, r.stderr);
  } finally { await new Promise((ok) => { kesen.close(ok); }); }
});

test('seed_demo: bos sunucuya, ya da dolu sunucuya --zorla ile yazmaya kalkar', async () => {
  const bos = await sahteSunucu({ name: 'Zorby Map', sessionCount: 0 });
  const dolu = await sahteSunucu({ name: 'Zorby Map', sessionCount: 5 });
  const bilgisiz = await sahteSunucu({ name: 'Zorby Map' });
  try {
    for (const [s, args] of [[bos, []], [dolu, ['--zorla']], [bilgisiz, ['--zorla']]]) {
      const r = await seed(...args, s.url); // bayrak adresten once de verilebilir
      assert.notEqual(r.code, 0, 'sahte sunucu 500 doner: betik hatayla durmali');
      assert.notEqual(r.code, 3, r.stderr);
      assert.ok(yazmayaKalkti(s.istekler), s.istekler.join(','));
    }
  } finally { await bos.kapat(); await dolu.kapat(); await bilgisiz.kapat(); }
});

test('seed_demo: gercek sunucuda demo kurulur, ikinci kosu --zorla olmadan reddedilir', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zorby-demo-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
  const base = `http://127.0.0.1:${srv.port}`;
  try {
    const info = await (await fetch(`${base}/api/info`)).json();
    // Sunucu komite sayisini bildiriyorsa bos sunucuya bayraksiz yazilir; bildirmiyorsa yalniz --zorla ile
    const sayiVar = typeof info.sessionCount === 'number';
    if (sayiVar) assert.equal(info.sessionCount, 0);
    const ilk = await seed(base, ...(sayiVar ? [] : ['--zorla']));
    assert.equal(ilk.code, 0, ilk.stderr);
    assert.match(ilk.stdout, /Demo oturumu hazir \/ Demo session ready: kod \/ code = [A-Z0-9]{8}$/m);
    assert.equal(srv.db.count(), 1);
    const s = [...srv.db.all()][0];
    assert.equal(s.name, 'Demo: Lübnan Krizi JCC');
    assert.ok(s.items.length > 5);
    assert.equal(s.settings.borderBase, 'il', 'SPEC-v29 2.2: demo komitesi il tabaninda baslar');
    const ikinci = await seed(base);
    assert.equal(ikinci.code, 3, ikinci.stderr);
    assert.match(ikinci.stderr, sayiVar ? /1 komite var/ : /bildirmiyor/);
    assert.equal(srv.db.count(), 1, 'ikinci demo yazilmamali');
  } finally {
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
