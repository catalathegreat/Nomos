// Nomos: /api/update/status otomatik guncelleme durumu ucu icin odaklanmis birim testleri.
// Sanderson ilkesi: her test tek bir davranisi belirtir, bagimlilik yok, harici servis yok.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../../server/index.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const SETUP_KEY = 'UPDATE-STATUS-TEST-KEY-2026';

const tmpDir = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));

async function withServer(fn, opts = {}) {
  const dataDir = opts.dataDir || tmpDir('nomos-update-');
  const savedEnv = { NODE_ENV: process.env.NODE_ENV, NOMOS_SETUP_KEY_LOCAL: process.env.NOMOS_SETUP_KEY_LOCAL };
  process.env.NODE_ENV = 'production';
  delete process.env.NOMOS_SETUP_KEY_LOCAL;
  try {
    const srv = await startServer({
      port: 0,
      host: '127.0.0.1',
      dataDir,
      quiet: true,
      backupIntervalMs: 0,
      setupKey: SETUP_KEY,
    });
    const base = `http://127.0.0.1:${srv.port}`;
    try {
      await fn({
        base,
        srv,
        dataDir,
        async http(method, url, body, headers = {}) {
          const h = { Accept: 'application/json', ...headers };
          if (body !== undefined) {
            h['Content-Type'] = 'application/json';
          }
          const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
          return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
        },
      });
    } finally {
      await srv.close();
      if (!opts.dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
    }
  } finally {
    if (savedEnv.NODE_ENV === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = savedEnv.NODE_ENV;
    if (savedEnv.NOMOS_SETUP_KEY_LOCAL === undefined) delete process.env.NOMOS_SETUP_KEY_LOCAL; else process.env.NOMOS_SETUP_KEY_LOCAL = savedEnv.NOMOS_SETUP_KEY_LOCAL;
  }
}

// ---------------------------------------------------------------- yetkisiz erisim

test('update: /api/update/status girissiz 403 dondurur', async () => {
  await withServer(async (api) => {
    const r = await api.http('GET', '/api/update/status');
    assert.equal(r.status, 403);
    assert.ok(r.data.error || r.data.errorEn);
  });
});

test('update: /api/update/status yanlis anahtar 403 dondurur', async () => {
  await withServer(async (api) => {
    const r = await api.http('GET', '/api/update/status', undefined, { 'x-nomos-setup-key': 'yanlis-anahtar' });
    assert.equal(r.status, 403);
  });
});

// ---------------------------------------------------------------- basarili yanıt

test('update: /api/update/status basarili yanıt verir ve aktive yoksa active false', async () => {
  await withServer(async (api) => {
    const r = await api.http('GET', '/api/update/status', undefined, { 'x-nomos-setup-key': SETUP_KEY });
    assert.equal(r.status, 200);
    assert.equal(r.data.active, false, 'komite yoksa active false olmali');
    assert.equal(r.data.loaded, 0);
    assert.equal(typeof r.data.buildId, 'string');
    assert.ok(r.data.buildId.length > 0);
  });
});

test('update: /api/update/status komite yuklendiginde active true', async () => {
  await withServer(async (api) => {
    const created = await api.http('POST', '/api/sessions', {
      name: 'Guncelleme Testi',
      adminUsername: 'masa',
      adminPassword: 'gizli123',
    }, { 'x-nomos-setup-key': SETUP_KEY });
    assert.equal(created.status, 201, 'oturum olusturulmali');

    const r = await api.http('GET', '/api/update/status', undefined, { 'x-nomos-setup-key': SETUP_KEY });
    assert.equal(r.status, 200);
    assert.equal(r.data.active, true, 'yuklenmis komite varsa active true olmali');
    assert.equal(r.data.loaded, 1);
  });
});

test('update: /api/update/status Cache-Control no-store', async () => {
  await withServer(async (api) => {
    const r = await api.http('GET', '/api/update/status', undefined, { 'x-nomos-setup-key': SETUP_KEY });
    assert.equal(r.status, 200);
    const cc = typeof r.headers?.get === 'function' ? r.headers.get('cache-control') : String(r.headers && r.headers['cache-control']);
    assert.ok(cc && cc.includes('no-store'), 'no-store olmali, cache-control=' + cc);
  });
});
