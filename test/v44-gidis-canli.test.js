// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 3.1, GERCEK sunucu: gidis hicbir soket iletisinde yoktur, yalniz
// GET /sessions/:sid/gov-track/:owner ile ve izleyiciye gore suzulmus gelir; diskte kalir. Sunucu os.tmpdir() altinda, port 0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../server/index.js';

const PASS = 'Deneme-1234';

test('gidişi okuma ucu: masa, delegasyon, rakip, gözlemci, yabancı; yeniden açılış', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zorby-v44-canli-'));
  const open = () => startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, mediaSweepMs: 0 });
  let srv = await open();
  const socks = [];
  const http = async (method, url, { token, body } = {}) => {
    const res = await fetch(`http://127.0.0.1:${srv.port}${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
    return { status: res.status, data: await res.json() };
  };
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(`http://127.0.0.1:${srv.port}`, { auth: { token, tab: `sekmeAnahtari_${socks.length}abcdefgh` }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { token, text: '' };
    sock.onAny((event, data) => { c.text += JSON.stringify(data) || ''; });
    c.ok = (kind, payload = {}) => new Promise((res, rej) => { sock.emit('op', { kind, ...payload }, (r) => (r.ok ? res(r.data) : rej(new Error(`${kind}: ${r.errorEn}`)))); });
    sock.once('state', (st) => { c.state = st; resolve(c); });
    sock.once('connect_error', reject);
  });
  try {
    const made = (await http('POST', '/api/sessions', { body: { name: 'V44', adminUsername: 'masa', adminPassword: PASS } })).data;
    const other = (await http('POST', '/api/sessions', { body: { name: 'Baska', adminUsername: 'masa', adminPassword: PASS } })).data;
    const desk = await connect(made.token);
    const sid = desk.state.session.id;
    const ids = {};
    for (const [username, role] of [['tr', 'delegate'], ['sy', 'delegate'], ['basin', 'observer']]) ids[username] = (await desk.ok('profile:create', { username, displayName: username, role, password: PASS })).profile.id;
    const login = async (username) => connect((await http('POST', '/api/login', { body: { code: made.code, username, password: PASS } })).data.token);
    const [tr, sy, press] = [await login('tr'), await login('sy'), await login('basin')];
    await desk.ok('session:update', { patch: { settings: { gameDate: '2026-01-15' } } });
    await desk.ok('gov:setup', { list: [{ id: 'TUR', kind: 'middle', size: 'm' }] });
    await desk.ok('gov:update', { id: 'TUR', patch: { secret: ['econ'], delegation: { profiles: [ids.tr], groups: [] } } });
    const ask = async (c, owner = 'TUR', s = sid) => http('GET', `/api/sessions/${s}/gov-track/${owner}`, { token: c && c.token });
    assert.deepEqual((await ask(desk)).data, { track: null });
    await desk.ok('session:update', { patch: { settings: { gameDate: '2026-03-10' } } });
    const full = (await ask(desk)).data.track;
    assert.equal(full.length, 4);
    assert.ok(full[1].includes('|'), 'masaya ham dizi');
    assert.deepEqual((await ask(tr)).data.track, full.map((r) => r.split('|')[0]));
    for (const c of [sy, press]) assert.deepEqual((await ask(c)).data.track, ['2026-01-15', '3,,,,', '3,,,,', '3,,,,']);
    assert.equal((await ask(null)).status, 401);
    assert.equal((await ask({ token: other.token })).status, 404);
    assert.equal((await ask(sy, 'DEU')).status, 404);
    for (const c of [desk, tr, sy, press]) assert.ok(!c.text.includes('"track"'), 'geçmiş soketten gitti');
    for (const x of socks.splice(0)) x.close();
    await srv.close();
    srv = await open();
    assert.deepEqual((await ask(desk)).data.track, full);
  } finally {
    for (const x of socks) x.close();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
