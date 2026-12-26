// My Maps ikon vekili: katalog disi id'ler disari istek yapmadan 404, onbellekten sunum, tek indirme,
// Google hata verirse onbellege yazmama, admin prefetch. Ag kullanilmaz: fetch enjekte edilir.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../../server/index.js';
import { createMyMaps, CATALOG_PATH } from '../../server/mymaps.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('sahte-png-govdesi')]);
const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
const GLYPH_COUNT = Object.keys(catalog.newerAll).length;
const OLDER_COUNT = Object.keys(catalog.older).length;

let srv;
let base;
let dataDir;
const calls = [];
let mode = 'png'; // png | fail | html | slow
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fakeFetch(url) {
  calls.push(String(url));
  if (mode === 'fail') return new Response('yok', { status: 500, headers: { 'content-type': 'text/plain' } });
  if (mode === 'html') return new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } });
  if (mode === 'olderFail' && String(url).includes('gstatic')) return new Response('yok', { status: 404 });
  if (mode === 'slow') await sleep(80);
  return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
}

const cacheFile = (set, id) => path.join(dataDir, 'icon-cache', set, `${id}.png`);

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-mymaps-'));
  srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, fetchImpl: fakeFetch });
  base = `http://127.0.0.1:${srv.port}`;
});

after(async () => {
  if (srv) await srv.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('katalog disi id: 404 ve disari hic istek yok', async () => {
  calls.length = 0;
  for (const url of ['/mymaps/glyph/99999.png', '/mymaps/glyph/abc.png', '/mymaps/older/1592.png', '/mymaps/glyph/1157.png',
    '/mymaps/other/1592.png', '/mymaps/glyph/1592.svg', '/mymaps/glyph/..%2F..%2Fsessions.png', '/mymaps/glyph/1592']) {
    const res = await fetch(base + url);
    assert.equal(res.status, 404, url);
  }
  const body = await (await fetch(`${base}/mymaps/glyph/99999.png`)).json();
  assert.equal(body.error, 'İkon bulunamadı');
  assert.equal(body.errorEn, 'Icon not found');
  assert.equal(calls.length, 0, 'gecersiz id icin dis istek yapilmamali');
});

test('onbellekte olan ikon diskten sunulur (ag yok)', async () => {
  calls.length = 0;
  fs.mkdirSync(path.dirname(cacheFile('glyph', '1592')), { recursive: true });
  fs.writeFileSync(cacheFile('glyph', '1592'), PNG);
  const res = await fetch(`${base}/mymaps/glyph/1592.png`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.match(res.headers.get('cache-control'), /max-age=604800/);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), PNG);
  assert.equal(calls.length, 0);
});

test('ilk istekte indirilir, onbellege yazilir, ikinci istek diskten', async () => {
  calls.length = 0;
  mode = 'png';
  const res = await fetch(`${base}/mymaps/older/1157.png`);
  assert.equal(res.status, 200);
  assert.deepEqual(calls, ['https://www.gstatic.com/mapspro/images/stock/1157-crisis-infestation-rodents.png']);
  assert.ok(fs.existsSync(cacheFile('older', '1157')));
  const again = await fetch(`${base}/mymaps/older/1157.png`);
  assert.equal(again.status, 200);
  assert.equal(calls.length, 1);
  const g = await fetch(`${base}/mymaps/glyph/1899.png`);
  assert.equal(g.status, 200);
  assert.equal(calls[1], 'https://mt.googleapis.com/vt/icon/name=icons/onion/1899-blank-shape_pin_4x.png&scale=4.0');
});

test('ayni id icin eszamanli isteklerde tek indirme', async () => {
  calls.length = 0;
  mode = 'slow';
  const all = await Promise.all(Array.from({ length: 6 }, () => fetch(`${base}/mymaps/glyph/1499.png`)));
  assert.ok(all.every((r) => r.status === 200));
  assert.equal(calls.length, 1);
  mode = 'png';
});

test('Google 200 + image/png vermezse 404 ve onbellege yazilmaz', async () => {
  mode = 'fail';
  assert.equal((await fetch(`${base}/mymaps/glyph/1500.png`)).status, 404);
  assert.ok(!fs.existsSync(cacheFile('glyph', '1500')));
  mode = 'html';
  assert.equal((await fetch(`${base}/mymaps/glyph/1500.png`)).status, 404);
  assert.ok(!fs.existsSync(cacheFile('glyph', '1500')));
  mode = 'png';
});

test('zaman asimi: yanit gelmezse null, onbellek bos', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-mymaps-to-'));
  try {
    const hanging = (url, opts) => new Promise((resolve, reject) => {
      opts.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
    const mm = createMyMaps({ dataDir: dir, fetchImpl: hanging, timeoutMs: 50 });
    const started = Date.now();
    assert.equal(await mm.get('glyph', '1592'), null);
    assert.ok(Date.now() - started < 2000);
    assert.ok(!fs.existsSync(path.join(dir, 'icon-cache', 'glyph', '1592.png')));
    assert.equal(await mm.get('glyph', '../../x'), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('POST /api/mymaps/prefetch: jetonsuz 401, admin { total, cached, failed }', async () => {
  const anon = await fetch(`${base}/api/mymaps/prefetch`, { method: 'POST' });
  assert.equal(anon.status, 401);
  const anonBody = await anon.json();
  assert.ok(anonBody.error && anonBody.errorEn);
  const bad = await fetch(`${base}/api/mymaps/prefetch`, { method: 'POST', headers: { Authorization: 'Bearer xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' } });
  assert.equal(bad.status, 401);

  const created = await fetch(`${base}/api/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'İkon testi', nameEn: 'Icon test', adminUsername: 'masa', adminPassword: 'gizli123' }),
  }).then((r) => r.json());
  calls.length = 0;
  mode = 'olderFail'; // yeni set iner, eski set (onbellekte olan 1157 haric) duser
  const res = await fetch(`${base}/api/mymaps/prefetch`, { method: 'POST', headers: { Authorization: `Bearer ${created.token}` } });
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.deepEqual(out, { total: GLYPH_COUNT + OLDER_COUNT, cached: GLYPH_COUNT + 1, failed: OLDER_COUNT - 1 });
  assert.equal(fs.readdirSync(path.join(dataDir, 'icon-cache', 'glyph')).filter((f) => f.endsWith('.png')).length, GLYPH_COUNT);
  assert.ok(calls.every((u) => u.startsWith('https://mt.googleapis.com/') || u.startsWith('https://www.gstatic.com/')));
  mode = 'png';
});
