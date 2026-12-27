// Nomos: kurgusal Model BM kriz haritasi. SPEC-v16 3.1 (kol A1) gizlilik: gercek sunucu ve gercek soketler.
// Zararsiz masa oyunu kodu. Delege soketi onAny ile butun iletileri toplar; gizli ogenin kimligi ve basligi hicbir
// iletide gecmez. items:move, items:delete ve items:bulkUpdate keepVisibility (K-1) sinanir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { bariyer } from '../yardimcilar/bekle.js';

const { startServer } = await import('../../server/index.js');
const { SOCKET_TOKEN_PARAM } = await import('../../server/realtime.js');
const TAB = 'sekmeAnahtari_0000163';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v16-coklu-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, b) => {
    const res = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    return res.json();
  };
  const connect = (token, tab) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: tab ? { token, tab } : { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.op = (kind, payload = {}) => new Promise((res, rej) => {
      sock.emit('op', { kind, ...payload }, (r) => { if (r && r.ok) res(r.data); else rej(Object.assign(new Error(r && r.error ? r.error : 'reddedildi'), { res: r })); });
    });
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

// Delege bu adimdan sonra ne aldi: bariyerden sonra yeni iletiler
async function since(D, from) {
  await bariyer(D);
  return D.msgs.slice(from);
}

test('canli gizlilik: items:move ve items:delete delegeye gizli ogeyi ele vermez; yalniz gizli oge degisince ileti yok', async () => {
  await withServer(async ({ post, connect }) => {
    const created = await post('/api/sessions', { name: 'Çoklu seçim gizlilik', adminUsername: 'masa', adminPassword: 'v16-coklu-gizli-1' });
    const A = await connect(created.token, TAB);
    await A.op('profile:create', { username: 'dela', password: 'pw-dela-1', role: 'delegate' });
    const login = await post('/api/login', { code: created.code, username: 'dela', password: 'pw-dela-1' });
    const D = await connect(login.token);
    const open = (await A.op('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const hid = (await A.op('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    const P = (await A.op('item:create', { item: { type: 'marker', layerId: open.id, title: 'Açık Tugay', geometry: pt(10, 10) } })).item;
    const H = (await A.op('item:create', { item: { type: 'marker', layerId: hid.id, title: 'GizliKarargahXyz', geometry: pt(11, 11) } })).item;
    await bariyer(D);

    // ikisi birlikte tasinir: delege yalniz acik ogenin yamasini alir
    let n = D.msgs.length;
    await A.op('items:move', { ids: [P.id, H.id], dLng: 1, dLat: 0, nudge: true });
    let got = await since(D, n);
    let raw = JSON.stringify(got);
    assert.ok(raw.includes(P.id), 'acik oge yamasi gelir');
    assert.ok(!raw.includes(H.id) && !raw.includes('GizliKarargahXyz'), 'gizli oge hicbir iletide yok');

    // yalniz gizli oge tasinir: delegeye hicbir ileti gitmez
    n = D.msgs.length;
    await A.op('items:move', { ids: [H.id], dLng: 0, dLat: 1 });
    got = await since(D, n);
    assert.deepEqual(got.map((m) => m.event), [], 'gizli oge tasininca delege hicbir ileti almaz');

    // gizli oge silinir: ileti yok; acik oge silinir: yama gelir
    n = D.msgs.length;
    await A.op('items:delete', { ids: [H.id] });
    got = await since(D, n);
    assert.deepEqual(got.map((m) => m.event), []);
    n = D.msgs.length;
    await A.op('items:delete', { ids: [P.id] });
    got = await since(D, n);
    assert.ok(JSON.stringify(got).includes(P.id));

    // delegenin denemesi genel admin hatasi; oturum degismez
    const Q = (await A.op('item:create', { item: { type: 'marker', layerId: open.id, title: 'Q', geometry: pt() } })).item;
    let err = null;
    try { await D.op('items:move', { ids: [Q.id], dLng: 1, dLat: 1 }); } catch (e) { err = e; }
    assert.ok(err && /yalnız Kriz Masası/.test(err.message));
    try { await D.op('items:delete', { ids: [Q.id] }); err = null; } catch (e) { err = e; }
    assert.ok(err && /yalnız Kriz Masası/.test(err.message));
  });
});

test('canli gizlilik (K-1): gizli oge herkese acik katmana keepVisibility ile tasininca delege hicbir ileti almaz; bayraksiz alir', async () => {
  await withServer(async ({ post, connect }) => {
    const created = await post('/api/sessions', { name: 'Katmana taşı gizlilik', adminUsername: 'masa', adminPassword: 'v16-coklu-gizli-2' });
    const A = await connect(created.token, TAB);
    await A.op('profile:create', { username: 'delb', password: 'pw-delb-1', role: 'delegate' });
    const login = await post('/api/login', { code: created.code, username: 'delb', password: 'pw-delb-1' });
    const D = await connect(login.token);
    const open = (await A.op('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const hid = (await A.op('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    const mk = async (title) => (await A.op('item:create', { item: { type: 'marker', layerId: hid.id, title, geometry: pt() } })).item;
    const g = [await mk('SirOgeBir'), await mk('SirOgeIki'), await mk('SirOgeUc')];
    await bariyer(D);

    let n = D.msgs.length;
    await A.op('items:bulkUpdate', { ids: g.map((x) => x.id), patch: { layerId: open.id }, keepVisibility: true });
    let got = await since(D, n);
    assert.deepEqual(got.map((m) => m.event), [], 'Gorunurlugu koru: delege hicbir ileti almaz');
    assert.ok(!JSON.stringify(got).includes('SirOge'));

    // ayni ogeler gizli katmana geri, sonra bayraksiz tasima: delege uc ogeyi gorur
    await A.op('items:bulkUpdate', { ids: g.map((x) => x.id), patch: { layerId: hid.id, visibility: { mode: 'inherit' } } });
    await bariyer(D);
    n = D.msgs.length;
    await A.op('items:bulkUpdate', { ids: g.map((x) => x.id), patch: { layerId: open.id } });
    got = await since(D, n);
    const raw = JSON.stringify(got);
    assert.ok(g.every((x) => raw.includes(x.id)), 'Katmaninkini kullan: uc oge delegeye acilir');
  });
});
