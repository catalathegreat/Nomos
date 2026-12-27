// SPEC-v16 bolum 5 (kol C): kriz ekibinde "kim duzenliyor", gercek sunucu ve gercek soketler. Kurgusal Model BM kriz
// haritasi ve masa oyunu; zararsiz test kodu. Burada sinananlar: iki ayri Kriz Masasi hesabi arasinda presence:update,
// ayni hesabin oteki sekmesi, yeni baglanan sekmeye presence:snapshot, kopan sekmenin secimi duser, rolu dusen hesabin
// secimi duser ve sonraki olayi kimseye gitmez, 250 elemanli dizi bayat kayit birakmaz, var olmayan kimlik yayilmaz,
// olay rev artirmaz ve kimseye yama gondermez. Gizlilik: delege ve gozlemci soketi (onAny ile butun iletiler)
// hicbir presence olayi almaz; onlarin gonderdigi presence:select kimseye ulasmaz ve yanitsiz kalir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { io as ioc } from 'socket.io-client';
import { bariyer, kosulBekle } from '../yardimcilar/bekle.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const { startServer } = await import('../../server/index.js');
const { SOCKET_TOKEN_PARAM } = await import('../../server/realtime.js');

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v16-presence-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, b) => {
    const res = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    return res.json();
  };
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.op = (kind, payload = {}) => new Promise((res, rej) => {
      sock.emit('op', { kind, ...payload }, (r) => { if (r && r.ok) res(r.data); else rej(new Error(r && r.error ? r.error : 'reddedildi')); });
    });
    c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
    c.presence = () => c.msgs.filter((m) => String(m.event).startsWith('presence:'));
    c.updates = () => c.msgs.filter((m) => m.event === 'presence:update').map((m) => m.data);
    c.snapshot = () => c.msgs.find((m) => m.event === 'presence:snapshot')?.data;
    // ilk tam durum ve (Kriz Masasinda) anlik goruntu gelene kadar
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
  });
  try {
    await fn({ post, connect });
  } finally {
    for (const s of socks) { s.removeAllListeners(); s.disconnect(); }
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

// Kriz Masasi A, ikinci Kriz Masasi hesabi B, delege D, gozlemci O; gizli katmanda uc oge
async function kur({ post, connect }) {
  const created = await post('/api/sessions', { name: 'Kim duzenliyor', adminUsername: 'masa', adminPassword: 'v16-presence-A-1' });
  const A = await connect(created.token);
  await A.op('profile:create', { username: 'masa2', password: 'v16-presence-B-1', role: 'admin', displayName: 'İkinci Masa' });
  await A.op('profile:create', { username: 'dela', password: 'pw-dela-1', role: 'delegate' });
  await A.op('profile:create', { username: 'gozle', password: 'pw-gozle-1', role: 'observer' });
  const layer = (await A.op('layer:create', { layer: { name: 'Gizli plan', visibility: { mode: 'admin' } } })).layer;
  const items = [];
  for (let i = 0; i < 3; i++) {
    items.push((await A.op('item:create', { item: { type: 'marker', layerId: layer.id, title: `gizli${i}`, geometry: { type: 'Point', coordinates: [35 + i, 33] } } })).item.id);
  }
  const login = async (username, password) => (await post('/api/login', { code: created.code, username, password })).token;
  const tokB = await login('masa2', 'v16-presence-B-1');
  const B = await connect(tokB);
  const D = await connect(await login('dela', 'pw-dela-1'));
  const O = await connect(await login('gozle', 'pw-gozle-1'));
  await kosulBekle(() => A.snapshot() && B.snapshot(), { ne: 'anlik goruntu' });
  const profiles = B.state().profiles; // B hesaplar acildiktan sonra baglandi: tam liste
  const pid = (name) => profiles.find((p) => p.username === name).id;
  return { created, A, B, D, O, items, layer, tokA: created.token, tokB, pid, login };
}

test('canli: iki Kriz Masasi hesabi; secim oteki hesaba gider, gonderene donmez; delege ve gozlemci hicbir sey almaz', async () => {
  await withServer(async (h) => {
    const { A, B, D, O, items, pid } = await kur(h);
    assert.equal(D.snapshot(), undefined);
    assert.equal(O.snapshot(), undefined);
    const b0 = B.msgs.length;
    A.sock.emit('presence:select', { ids: [items[0]] });
    await bariyer(A);
    await bariyer(B);
    const ub = B.updates();
    assert.equal(ub.length, 1);
    assert.deepEqual(ub[0].ids, [items[0]]);
    assert.equal(ub[0].profileId, pid('masa'));
    assert.equal(ub[0].key, A.snapshot().you, 'anahtar A\'nin anlik goruntudeki anahtari');
    assert.notEqual(ub[0].key, A.sock.id);
    assert.ok(!JSON.stringify(ub[0]).includes('masa"'), 'ad gonderilmez');
    assert.equal(A.updates().length, 0, 'gonderen kendi yankisini almaz');
    // kayit saati ve cevrimici listesi yamalari kendi zamanlayicilariyla gelebilir; veri tasiyan yama olmamali
    const dataPatches = B.msgs.slice(b0).filter((m) => m.event === 'patch'
      && Object.keys(m.data).some((k) => !['online', 'session'].includes(k) || (k === 'session' && Object.keys(m.data.session).some((x) => x !== 'savedAt'))));
    assert.deepEqual(dataPatches, [], 'veri yamasi yok: rev artmaz');
    // delege ve gozlemci: hicbir presence olayi, secilen gizli kimlik hicbir iletide yok
    await bariyer(D);
    await bariyer(O);
    for (const X of [D, O]) {
      assert.equal(X.presence().length, 0);
      const raw = JSON.stringify(X.msgs);
      for (const id of items) assert.ok(!raw.includes(id), 'gizli oge kimligi gitmez');
    }
    // delege ve gozlemci presence:select gonderir: kimse almaz, yanit yok
    const a0 = A.msgs.length;
    const bb = B.msgs.length;
    let answered = 0;
    D.sock.emit('presence:select', { ids: items }, () => { answered++; });
    O.sock.emit('presence:select', { ids: items });
    D.sock.emit('presence:select', { ids: ['item_yok_000001'] });
    await bariyer(D);
    await bariyer(O);
    await bariyer(A);
    await bariyer(B);
    assert.equal(A.msgs.slice(a0).filter((m) => String(m.event).startsWith('presence:')).length, 0);
    assert.equal(B.msgs.slice(bb).filter((m) => String(m.event).startsWith('presence:')).length, 0);
    assert.equal(answered, 0, 'ack yok');
    assert.equal(D.presence().length + O.presence().length, 0);
  });
});

test('canli: ayni hesabin oteki sekmesi alir; yeni sekme anlik goruntu alir; kopan sekmenin secimi duser', async () => {
  await withServer(async (h) => {
    const { A, B, items, tokA, pid, connect } = { ...(await kur(h)), connect: h.connect };
    A.sock.emit('presence:select', { ids: [items[1], items[2]] });
    await bariyer(A);
    const A2 = await connect(tokA);
    await kosulBekle(() => A2.snapshot(), { ne: 'A2 anlik goruntu' });
    const snap = A2.snapshot();
    assert.notEqual(snap.you, A.snapshot().you);
    assert.deepEqual(snap.entries, [{ key: A.snapshot().you, profileId: pid('masa'), ids: [items[1], items[2]] }]);
    // A2 secer: A (ayni hesap) ve B alir
    A2.sock.emit('presence:select', { ids: [items[0]] });
    await bariyer(A2);
    await bariyer(A);
    await bariyer(B);
    assert.deepEqual(A.updates().pop(), { key: snap.you, profileId: pid('masa'), ids: [items[0]] });
    assert.deepEqual(B.updates().pop().ids, [items[0]]);
    // A2 kopar: oteki sekmeler bos secim alir
    A2.sock.disconnect();
    await kosulBekle(() => B.updates().some((u) => u.key === snap.you && u.ids.length === 0), { ne: 'kopma sonrasi bos secim' });
    await kosulBekle(() => A.updates().some((u) => u.key === snap.you && u.ids.length === 0), { ne: 'A bos secim' });
  });
});

test('canli: rolu dusen hesabin secimi oteki Kriz Masasinda bosalir; sonraki olayi kimseye gitmez', async () => {
  await withServer(async (h) => {
    const { A, B, items, pid } = await kur(h);
    B.sock.emit('presence:select', { ids: [items[0], items[1]] });
    await bariyer(B);
    await bariyer(A);
    const keyB = A.updates().pop().key;
    await A.op('profile:update', { id: pid('masa2'), patch: { role: 'delegate' } });
    await bariyer(A);
    assert.deepEqual(A.updates().pop(), { key: keyB, profileId: pid('masa2'), ids: [] });
    const a0 = A.msgs.length;
    B.sock.emit('presence:select', { ids: [items[2]] });
    await bariyer(B);
    await bariyer(A);
    assert.equal(A.msgs.slice(a0).filter((m) => String(m.event).startsWith('presence:')).length, 0);
  });
});

test('canli: 250 elemanli dizi bayat kayit birakmaz; var olmayan kimlik yayilmaz; op butcesi etkilenmez', async () => {
  await withServer(async (h) => {
    const { A, B, items } = await kur(h);
    A.sock.emit('presence:select', { ids: [items[0]] });
    const big = Array.from({ length: 250 }, (_, i) => (i === 120 ? items[2] : i === 200 ? items[1] : `item_yok${String(i).padStart(6, '0')}`));
    A.sock.emit('presence:select', { ids: big });
    await bariyer(A);
    await bariyer(B);
    assert.deepEqual(B.updates().pop().ids, [items[2], items[1]], 'yalniz var olan kimlikler, eski secim kalmadi');
    A.sock.emit('presence:select', { ids: Array.from({ length: 250 }, (_, i) => `item_yok${String(i).padStart(6, '0')}`) });
    await bariyer(A);
    await bariyer(B);
    assert.deepEqual(B.updates().pop().ids, []);
    for (const u of B.updates()) for (const id of u.ids) assert.ok(items.includes(id), id);
    // olaylar op degildir: hemen ardindan op kabul edilir
    const r = await A.op('layer:create', { layer: { name: 'Sonra' } });
    assert.ok(r.layer.id);
  });
});
