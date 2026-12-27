// Gelistirme plani 19: test/bekle.js yardimcilarinin kendisi. Bariyerin dayandigi iki varsayim burada sinanir:
// (1) bariyer dondugunde sunucunun o ana kadar bu sokete yayinladigi her mesaj gelmistir (sira ayni baglantida korunur),
// (2) bariyer istegi reddedilir ve oturumu degistirmez (rev, gunluk, yayin yok).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { bariyer, bariyerler, kosulBekle, BARIYER_OP } from '../yardimcilar/bekle.js';

test('bariyer: onceki yayinlar bariyerden once gelir; istek reddedilir, oturum degismez', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-bekle-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, body) => (await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
  });
  try {
    const created = await post('/api/sessions', { name: 'Bekle', adminUsername: 'masa', adminPassword: 'gizli123' });
    const A = await connect(created.token);
    const layer = (await A.op('layer:create', { layer: { name: 'Acik', visibility: { mode: 'public' } } })).data.layer;
    await A.op('profile:create', { username: 'dela', password: 'pw-dela-1', role: 'delegate' });
    const login = await post('/api/login', { code: created.code, username: 'dela', password: 'pw-dela-1' });
    const D = await connect(login.token);
    const s = srv.db.get(created.sessionId);

    // (2) red, rev ve gunluk ayni, kimseye mesaj yok
    const rev = s.rev;
    const logLen = s.log.length;
    const [ma, md] = [A.msgs.length, D.msgs.length];
    const ra = await bariyer(A);
    const rd = await bariyer(D);
    for (const r of [ra, rd]) {
      assert.equal(r.ok, false);
      assert.equal(r.errorEn, 'Unknown operation');
    }
    assert.equal(BARIYER_OP.startsWith('test:'), true);
    assert.equal(s.rev, rev);
    assert.equal(s.log.length, logLen);
    await bariyerler(A, D);
    assert.equal(D.msgs.length, md, 'bariyer delegeye mesaj uretmez');
    assert.equal(A.msgs.slice(ma).filter((m) => m.event === 'patch' && Number.isFinite(m.data.rev)).length, 0, 'bariyer yayin uretmez');

    // (1) acik oge ekle, ack'ten hemen sonra bariyer: delegenin yamasi bariyerden once gelmis olmali (her turda)
    for (let i = 0; i < 25; i++) {
      const from = D.msgs.length;
      const it = (await A.op('item:create', { item: { type: 'marker', layerId: layer.id, title: `o${i}`, geometry: { type: 'Point', coordinates: [35, 33] } } })).data.item;
      await bariyer(D);
      assert.ok(D.msgs.slice(from).some((m) => m.event === 'patch' && m.data.items?.upsert?.some((x) => x.id === it.id)), `tur ${i}: yama bariyerden sonra geldi`);
    }
  } finally {
    for (const sk of socks) sk.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('kosulBekle: kosul saglaninca degeri doner, saglanmazsa aciklamali hatayla duser', async () => {
  let n = 0;
  const v = await kosulBekle(() => (++n >= 3 ? 'tamam' : null), { aralik: 1 });
  assert.equal(v, 'tamam');
  assert.equal(n, 3);
  assert.equal(await kosulBekle(async () => 7), 7);
  await assert.rejects(kosulBekle(() => false, { ms: 20, aralik: 2, ne: 'olmayan olay' }), /olmayan olay 20 ms icinde saglanmadi/);
});
