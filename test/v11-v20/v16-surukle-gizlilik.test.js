// Nomos: kurgusal Model BM kriz haritasi. SPEC-v16 3.2 (kol A2) gizlilik: grup surukleme yolunun gonderdigi yuk
// gercek sunucuya gercek soketle gider; delege soketi onAny ile butun iletileri toplar. Zararsiz masa oyunu kodu.
// Denetleyici (multisel-drag.js) sahte haritada surukletilir, move() yuku Kriz Masasi soketinden items:move olarak
// yollanir: yalniz gizli ogeler tasininca delege hicbir ileti almaz; acik ogeyle birlikte tasinca gizli oge hicbir
// iletide gecmez. Ayrica yukun bicimi: { ids, dLng, dLat }, nudge yok (Kaydir birlesmesine girmez, tek Geri al adimi).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { bariyer } from '../yardimcilar/bekle.js';
// ortak duzenek sahte fetch kurar: gercek fetch once saklanir (sunucuya HTTP istekleri onunla)
const realFetch = globalThis.fetch;
const { store, D, fakeDoc, FakeEl, ADMIN } = await import('../yardimcilar/v16-surukle-ortak.js');

const { startServer } = await import('../../server/index.js');
const { SOCKET_TOKEN_PARAM } = await import('../../server/realtime.js');
const TAB = 'sekmeAnahtari_0000a2a2';
const pt = (lng, lat) => ({ type: 'Point', coordinates: [lng, lat] });

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v16-surukle-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, b) => {
    const res = await realFetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    return res.json();
  };
  const connect = (token, tab) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: tab ? { token, tab } : { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, msgs: [], state: null };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.raw = (kind, payload = {}) => new Promise((res) => { sock.emit('op', { kind, ...payload }, (r) => res(r)); });
    c.op = async (kind, payload = {}) => {
      const r = await c.raw(kind, payload);
      if (r && r.ok) return r;
      throw Object.assign(new Error(r && r.error ? r.error : 'reddedildi'), { res: r });
    };
    sock.once('state', (s) => { c.state = s; resolve(c); });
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

// Kriz Masasi gorunumunu store.js'e yukler, sahte haritada denetleyiciyi kurar; move() yuku gercek sokete gider
function dragRig(A, sent) {
  const container = new FakeEl('div');
  const nodes = new Map();
  for (const it of store.raw.items) {
    const n = new FakeEl('div');
    n.className = 'leaflet-marker-icon';
    n.itemId = it.id;
    container.appendChild(n);
    nodes.set(it.id, n);
  }
  const panes = {};
  let dragOn = true;
  const map = {
    dragging: { enabled: () => dragOn, enable: () => { dragOn = true; }, disable: () => { dragOn = false; } },
    mouseEventToContainerPoint: (e) => ({ x: e.clientX, y: e.clientY }),
    containerPointToLatLng: (p) => ({ lng: p.x / 10, lat: -p.y / 10 }),
    latLngToLayerPoint: (ll) => ({ x: ll.lng * 10, y: -ll.lat * 10 }),
    getPane: (n) => panes[n] || null,
    createPane: (n) => { panes[n] = new FakeEl('div'); return panes[n]; },
  };
  const api = D.createMultiSelDrag({
    map, store, container, doc: fakeDoc,
    move: async (ids, delta) => {
      const payload = { ids, dLng: delta.dLng, dLat: delta.dLat };
      sent.push(payload);
      return (await A.raw('items:move', payload)).ok === true;
    },
    toast: () => {}, announce: () => {}, itemAt: (n) => (n && n.itemId) || null,
    nodesOf: (id) => (nodes.has(id) ? [nodes.get(id)] : []), focus: () => {}, isTouch: () => false,
    offlineText: () => '', raf: (fn) => fn(),
  });
  const ev = (type, x, y, target = container) => ({ type, target, clientX: x, clientY: y, button: 0, buttons: type === 'mouseup' ? 0 : 1, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, preventDefault() {}, stopImmediatePropagation() {} });
  return {
    async drag(id, from, to) {
      api.onDown(ev('mousedown', from.x, from.y, nodes.get(id)));
      api.onMove(ev('mousemove', (from.x + to.x) / 2, (from.y + to.y) / 2));
      api.onMove(ev('mousemove', to.x, to.y));
      api.onUp(ev('mouseup', to.x, to.y));
      for (let i = 0; i < 50 && api.pending; i++) await new Promise((r) => setTimeout(r, 10));
    },
  };
}

test('canli gizlilik: gizli ogeler grup halinde surukletilince delege hicbir ileti almaz; karisik grupta gizli oge hicbir iletide yok', async () => {
  await withServer(async ({ post, connect }) => {
    const created = await post('/api/sessions', { name: 'Grup sürükleme gizlilik', adminUsername: 'masa', adminPassword: 'v16-surukle-gizli-1' });
    const A = await connect(created.token, TAB);
    await A.op('profile:create', { username: 'dels', password: 'pw-dels-1', role: 'delegate' });
    const login = await post('/api/login', { code: created.code, username: 'dels', password: 'pw-dels-1' });
    const Dl = await connect(login.token);
    const open = (await A.op('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).data.layer;
    const hid = (await A.op('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).data.layer;
    const mk = async (layerId, title, lng, lat) => (await A.op('item:create', { item: { type: 'marker', layerId, title, geometry: pt(lng, lat) } })).data.item;
    const H1 = await mk(hid.id, 'SurukGizliBir', 1, 1);
    const H2 = await mk(hid.id, 'SurukGizliIki', 2, 2);
    const P = await mk(open.id, 'Açık Birlik', 3, 3);
    await bariyer(Dl);

    // Kriz Masasinin gorunumu store.js'te (gercek tam durum)
    const A2 = await connect(created.token, `${TAB}b`);
    store.reset();
    store.setState(A2.state);
    store.connected = true;
    store.setTool('select');
    assert.equal(store.isAdmin(), true);
    await bariyer(Dl);

    const sent = [];
    const rig = dragRig(A, sent);
    store.selectMany([H1.id, H2.id]);
    assert.equal(store.multi.length, 2);
    let n = Dl.msgs.length;
    await rig.drag(H1.id, { x: 10, y: -10 }, { x: 30, y: -20 });
    await bariyer(Dl);
    assert.deepEqual(sent, [{ ids: [H1.id, H2.id], dLng: 2, dLat: 1 }], 'yuk { ids, dLng, dLat }; nudge yok');
    assert.deepEqual(Dl.msgs.slice(n).map((m) => m.event), [], 'yalniz gizli ogeler tasininca delege hicbir ileti almaz');

    // sunucu gercekten tasidi: Kriz Masasina yama geldi
    await bariyer(A);
    const moved = A.msgs.filter((m) => m.event === 'patch').map((m) => JSON.stringify(m.data)).join('');
    assert.ok(moved.includes(H1.id) && moved.includes(H2.id));

    // karisik grup: acik oge delegeye gider, gizli ogeler hicbir iletide yok
    store.selectMany([H1.id, H2.id, P.id]);
    n = Dl.msgs.length;
    await rig.drag(P.id, { x: 30, y: -30 }, { x: 40, y: -30 });
    await bariyer(Dl);
    const raw = JSON.stringify(Dl.msgs.slice(n));
    assert.ok(raw.includes(P.id), 'acik ogenin yamasi gelir');
    assert.ok(!raw.includes(H1.id) && !raw.includes(H2.id) && !raw.includes('SurukGizli'), 'gizli ogeler hicbir iletide yok');
    assert.equal(sent.length, 2);
    assert.equal('nudge' in sent[1], false);
    assert.equal(ADMIN.role, 'admin');
  });
});
