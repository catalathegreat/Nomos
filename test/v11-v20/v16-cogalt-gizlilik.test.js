// Nomos: kurgusal Model BM kriz haritasi. SPEC-v16 3.3 (kol A3) gizlilik: items:createMany gercek sunucu ve
// gercek soketlerle. Zararsiz masa oyunu kodu. Delege ve gozlemci soketi onAny ile butun iletileri toplar: gizli
// ogelerin kopyalari gizli kalir (kimlik ve baslik hicbir iletide gecmez), herkese acik kopyalar tek yamada gelir,
// delegenin items:createMany denemesi genel admin hatasi alir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { bariyer } from '../yardimcilar/bekle.js';

const { startServer } = await import('../../server/index.js');
const { SOCKET_TOKEN_PARAM } = await import('../../server/realtime.js');
const TAB = 'sekmeAnahtari_0000173';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v16-cogalt-'));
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

async function since(C, from) {
  await bariyer(C);
  return C.msgs.slice(from);
}

test('canli gizlilik: gizli ogelerin kopyalari gizli kalir; acik kopyalar delegeye ve gozlemciye tek yamada gelir', async () => {
  await withServer(async ({ post, connect }) => {
    const created = await post('/api/sessions', { name: 'Çoğalt gizlilik', adminUsername: 'masa', adminPassword: 'v16-cogalt-gizli-1' });
    const A = await connect(created.token, TAB);
    await A.op('profile:create', { username: 'dela', password: 'pw-dela-1', role: 'delegate', canEdit: true });
    await A.op('profile:create', { username: 'izle', password: 'pw-izle-1', role: 'observer' });
    const D = await connect((await post('/api/login', { code: created.code, username: 'dela', password: 'pw-dela-1' })).token);
    const O = await connect((await post('/api/login', { code: created.code, username: 'izle', password: 'pw-izle-1' })).token);
    const open = (await A.op('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const hid = (await A.op('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    await bariyer(D);
    await bariyer(O);

    // Cogalt bicimi: kaynakla ayni katman ve ayni gorunurluk (cleanItemCopy keepSharing). Uc kopya: iki acik, bir gizli
    // katmanda, bir de acik katmanda ama "Sadece Kriz Masasi" gorunurluklu.
    const copies = [
      { type: 'marker', layerId: open.id, title: 'Açık Tugay (kopya)', geometry: pt(10, 10) },
      { type: 'marker', layerId: hid.id, title: 'GizliKatmanKopyaXyz', geometry: pt(11, 11) },
      { type: 'marker', layerId: open.id, title: 'SadeceMasaKopyaXyz', visibility: { mode: 'admin' }, geometry: pt(12, 12) },
      { type: 'line', layerId: open.id, title: 'Açık Hat (kopya)', geometry: { type: 'LineString', coordinates: [[1, 1], [2, 2]] } },
    ];
    let nD = D.msgs.length;
    let nO = O.msgs.length;
    const { ids } = await A.op('items:createMany', { items: copies });
    assert.equal(ids.length, 4);
    for (const [C, n, who] of [[D, nD, 'delege'], [O, nO, 'gozlemci']]) {
      const got = await since(C, n);
      const raw = JSON.stringify(got);
      const withItems = got.filter((m) => m.data && m.data.items);
      assert.equal(withItems.length, 1, `${who}: acik kopyalar tek yamada`);
      assert.ok(raw.includes(ids[0]) && raw.includes(ids[3]), `${who}: acik kopyalar gelir`);
      assert.ok(!raw.includes(ids[1]) && !raw.includes(ids[2]), `${who}: gizli kopyalarin kimligi yok`);
      assert.ok(!raw.includes('GizliKatmanKopyaXyz') && !raw.includes('SadeceMasaKopyaXyz'), `${who}: gizli baslik yok`);
    }

    // yalniz gizli kopyalar: delegeye ve gozlemciye hicbir ileti gitmez
    nD = D.msgs.length;
    nO = O.msgs.length;
    await A.op('items:createMany', { items: [copies[1], copies[2]] });
    assert.deepEqual((await since(D, nD)).map((m) => m.event), [], 'delege hicbir ileti almaz');
    assert.deepEqual((await since(O, nO)).map((m) => m.event), [], 'gozlemci hicbir ileti almaz');

    // delegenin ve gozlemcinin denemesi genel admin hatasi; Kriz Masasina yama gitmez (oturum degismedi)
    const nA = A.msgs.length;
    for (const C of [D, O]) {
      let err = null;
      try { await C.op('items:createMany', { items: [copies[0], copies[3]] }); } catch (e) { err = e; }
      assert.ok(err && /yalnız Kriz Masası/.test(err.message), 'genel admin hatasi');
    }
    const gotA = await since(A, nA);
    assert.equal(gotA.filter((m) => m.data && m.data.items).length, 0, 'reddedilen istek oturumu degistirmedi');
  });
});
