// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v50 kol B: guc onizlemesinin soket yuzu (battle:preview). Yalniz
// Kriz Masasi; delegeye yanit yok; oturum, gunluk, geri alma ve bekleyen catisma degismez. Gercek sunucu, gecici klasor, agsiz arazi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { KM, land } from '../yardimcilar/v44-savas-ortak.js';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v50b-'));
process.env.NOMOS_DATA_DIR = path.join(DIR, 'veri');
process.env.NOMOS_BACKUP_DIR = path.join(DIR, 'yedek');
const { startServer } = await import('../../server/index.js');

const ask = (socket, event, body) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`${event} yanitsiz`)), 15000);
  socket.emit(event, body, (r) => { clearTimeout(timer); resolve(r); });
});

test('battle:preview: masa oran alir, delege alamaz; hicbir sey yazilmaz; ust uste sorularda sonuncusu gecerli', async () => {
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: process.env.NOMOS_DATA_DIR, quiet: true, backupIntervalMs: 0, war: land(() => false) });
  const base = `http://127.0.0.1:${srv.port}`;
  const post = async (url, body) => (await fetch(`${base}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const sockets = [];
  const connect = async (token) => {
    const socket = ioc(base, { auth: { token, tab: `sekme-v50-guc-${sockets.length}` }, query: { zt: token }, transports: ['websocket'] });
    sockets.push(socket);
    await new Promise((resolve) => { socket.once('state', resolve); });
    return socket;
  };
  try {
    const pass = `${Math.random().toString(36).slice(2)}-Deneme-9`;
    const created = await post('/api/sessions', { name: 'Guc', adminUsername: 'masa', adminPassword: pass, adminDisplayName: 'Masa' });
    const desk = await connect(created.token);
    const op = async (kind, payload) => { const r = await ask(desk, 'op', { kind, ...payload }); assert.ok(r.ok, kind); return r.data; };
    const layer = (await op('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer.id;
    const fa = (await op('faction:create', { faction: { name: 'Kuzey' } })).faction.id;
    const fb = (await op('faction:create', { faction: { name: 'Güney' } })).faction.id;
    const inf = (await op('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } })).unitType.id;
    const put = async (title, factionId, km, count) => (await op('item:create', { item: { type: 'marker', title, layerId: layer, factionId, forces: [{ typeId: inf, count }], geometry: { type: 'Point', coordinates: [35 + km * KM, 39] } } })).item.id;
    const a = await put('A', fa, 0, 1000);
    const b = await put('B', fb, 3, 1000);
    await op('profile:create', { username: 'delege', displayName: 'Delege', password: pass, role: 'delegate' });
    const del = await connect((await post('/api/login', { code: created.code, username: 'delege', password: pass })).token);
    await new Promise((r) => { setTimeout(r, 300); }); // profil acilisinin yamasi ve cevrimici listesi yatissin
    const heard = [];
    const now = () => { const { rev, items, battles, log, snapshots, settings, relations } = srv.db.get(created.sessionId); return JSON.stringify({ rev, items, battles, log, snapshots, settings, relations }); };
    const was = now();
    desk.onAny((ev) => { heard.push(`masa ${ev}`); });
    del.onAny((ev) => { heard.push(`delege ${ev}`); });
    const q = { sideA: [a], sideB: [b], postureA: 'attack', postureB: 'defend', rounds: 6 }; // taraflar dusman degil: yine sorulabilir
    assert.deepEqual(await ask(del, 'battle:preview', { op: q }), { ok: false });
    const open = await ask(desk, 'battle:preview', { op: q });
    assert.equal(open.ok, true);
    assert.equal(open.terrain, true);
    const burst = await Promise.all(['defend', 'attack', 'dug_in'].map((postureB) => ask(desk, 'battle:preview', { op: { ...q, postureB } })));
    assert.ok(burst[2].ok && burst[2].ratio < open.ratio, JSON.stringify(burst));
    for (const bad of [null, {}, { op: 5 }, { op: {} }, { op: { ...q, sideA: 'x' } }, { op: { ...q, sideB: [a] } }]) assert.deepEqual(await ask(desk, 'battle:preview', bad), { ok: false });
    assert.ok(now() === was, 'oturum yazilmaz');
    assert.deepEqual(heard, [], 'kimseye yayin yok');
    await op('faction:relation', { a: fa, b: fb, relation: 'hostile' });
    const [sim] = await Promise.all([ask(desk, 'op', { kind: 'battle:simulate', ...q, seed: 3 }), ask(desk, 'battle:preview', { op: q })]);
    assert.ok(sim.ok, 'onizleme surerken simule edilebilir');
  } finally {
    for (const s of sockets) s.close();
    await srv.close();
    fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5 });
  }
});
