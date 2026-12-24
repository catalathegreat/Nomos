// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol E testlerinin ortak parcalari. Her sunucu gecici klasorle acilir.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { io } from 'socket.io-client';
import { startServer } from '../server/index.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SIFRE = 'deneme-1234';
export const TAB = 'abcdefghij0123456789';
export const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
export async function kadar(fn, ms = 60000, ne = '') {
  const end = performance.now() + ms;
  while (performance.now() < end) { const v = await fn(); if (v) return v; await bekle(25); }
  throw new Error(`zaman asimi ${ne}`);
}
const acik = new Map(); // gecici klasor -> orada acilan sunucular: klasor silinmeden once kapanirlar
export function tmp(t, ad = 'zorby-v49e-') {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), ad));
  acik.set(d, []);
  t.after(async () => {
    for (const srv of acik.get(d)) await srv.close();
    fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  return d;
}
export async function ac(t, dataDir, opt = {}) {
  const srv = await startServer({
    port: 0, host: '127.0.0.1', quiet: true, dataDir, backupIntervalMs: 0, mediaSweepMs: 0, idleSweepMs: 0, localBackup: false, setupKey: '', setupKeyLocal: true, ...opt,
  });
  acik.get(dataDir).push(srv);
  return { srv, dir: dataDir, base: `http://127.0.0.1:${srv.port}` };
}
export async function rest(base, p, { method = 'GET', body, token, headers = {}, raw } = {}) {
  const json = body !== undefined || raw !== undefined;
  const r = await fetch(base + p, {
    method, headers: { ...(json ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch { /* metin */ }
  return { status: r.status, j, text, headers: r.headers };
}
export async function komite(base, name = 'Deneme') {
  const r = await rest(base, '/api/sessions', { method: 'POST', body: { name, nameEn: name, adminUsername: 'masa', adminPassword: SIFRE } });
  if (r.status !== 201) throw new Error(`${r.status} ${r.text}`);
  return r.j;
}
export const giris = (base, code, username = 'masa') => rest(base, '/api/login', { method: 'POST', body: { code, username, password: SIFRE } });
export function bagla(t, base, token, tab = TAB) {
  const s = io(base, { auth: { token, tab }, query: { zt: token }, transports: ['websocket'], forceNew: true, reconnection: false });
  t.after(() => s.close());
  return new Promise((resolve, reject) => {
    s.once('state', (state) => resolve({ s, state }));
    s.once('connect_error', reject);
    setTimeout(() => reject(new Error('state gelmedi')), 20000).unref();
  });
}
export const op = (c, kind, p = {}) => new Promise((resolve) => { c.s.emit('op', { kind, ...p }, resolve); });
// Baslaticiyi gecici klasorle calistirir. Doner: { p, out(), cikis }
export function baslatici(t, dataDir, env = {}, file = 'tools/baslat.mjs') {
  const p = spawn(process.execPath, [file], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ZORBY_DATA_DIR: dataDir, ZORBY_BACKUP_DIR: path.join(dataDir, '..', `${path.basename(dataDir)}-yedek`), ZORBY_NO_TUNNEL: '1', ZORBY_NO_BROWSER: '1', ...env },
  });
  let text = '';
  p.stdout.on('data', (b) => { text += b; });
  p.stderr.on('data', (b) => { text += b; });
  const cikis = new Promise((r) => { p.on('exit', (code, sig) => r(code === null ? sig : code)); });
  t.after(async () => {
    if (p.exitCode === null) p.kill();
    await cikis;
    await bekle(300);
    fs.rmSync(path.join(dataDir, '..', `${path.basename(dataDir)}-yedek`), { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  return { p, out: () => text, cikis };
}
