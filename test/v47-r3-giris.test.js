// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birlesik v47'nin capraz sinamasi: dogrulama surerken degisen giris
// (docs/denetim/v47-2026-12-19/capraz-r3.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startServer } from '../server/index.js';

const { io } = createRequire(import.meta.url)('socket.io-client');

test('giris dogrulanirken sifre degisirse ya da giris silinirse eski sifre acik bir giris birakmaz', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zorby-r3-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, setupKey: '', setupKeyLocal: true, localBackup: false });
  const base = `http://127.0.0.1:${srv.port}`;
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const real = crypto.scrypt;
  let s;
  try {
    const PW = 'deneme-sifre-47';
    const c = await (await post('/api/sessions', { name: 'Giris', adminUsername: 'masa', adminPassword: PW })).json();
    s = io(base, { auth: { token: c.token, tab: 'sekmeAnahtari_v47r31' }, query: { zt: c.token }, transports: ['websocket'], reconnection: false });
    await new Promise((r, j) => { s.on('state', r); s.on('connect_error', j); });
    const op = (kind, p) => new Promise((r) => s.emit('op', { kind, ...p }, r));
    for (const [name, change] of [['sifre', (id) => op('profile:update', { id, patch: { password: 'yeni-sifre-47' } })], ['silinen', (id) => op('profile:delete', { id })]]) {
      const { id } = (await op('profile:create', { username: name, password: PW, role: 'delegate' })).data.profile;
      let release;
      const held = new Promise((r) => { release = r; });
      let started;
      const begun = new Promise((r) => { started = r; });
      crypto.scrypt = (pw, salt, n, o, done) => { crypto.scrypt = real; started(); return real(pw, salt, n, o, (...x) => { held.then(() => done(...x)); }); };
      const login = post('/api/login', { code: c.code, username: name, password: PW });
      await begun;
      assert.equal((await change(id)).ok, true);
      release();
      assert.equal((await login).status, 401, name);
      assert.equal((await post('/api/login', { code: c.code, username: name, password: PW })).status, 401);
    }
  } finally {
    crypto.scrypt = real;
    if (s) s.close();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
