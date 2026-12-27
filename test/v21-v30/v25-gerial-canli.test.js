// SPEC-v25 9 canli: iki masa, kendi tarafinin delegesi ve dusman delegesi gercek soketle (kurgusal Model BM kriz haritasi; zararsiz
// egitim yazilimi). Gecici veri klasoru, 127.0.0.1 port 0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { buildFullState } from '../../server/realtime.js';
import { startServer } from '../../server/index.js';
import { filterStateFor } from '../../shared/visibility.js';
import { unitStamp } from '../../shared/units-split.js';
import { canon, byId } from '../yardimcilar/v25-gerial-gercek-ortak.js';
import { checkLinks, ser, pt, TAB, TAB2 } from '../yardimcilar/v25-gerial-ortak.js';
import { bariyer } from '../yardimcilar/bekle.js';

const PW = 'Cok-Gizli-Sifre-9173';

async function live(fn) {
  const dataDir = fs.mkdtempSync(path.join(process.env.NOMOS_TEST_TMP || os.tmpdir(), 'nomos-v25-gerial-'));
  const open = () => startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, mediaSweepMs: 0 });
  let srv = await open();
  const socks = [];
  const x = {
    get srv() { return srv; },
    post: async (url, body) => (await fetch(`http://127.0.0.1:${srv.port}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ser(body) })).json(),
    connect: (token, tab) => new Promise((resolve, reject) => {
      const sock = ioc(`http://127.0.0.1:${srv.port}`, { auth: { token, tab }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
      socks.push(sock);
      const c = { sock, msgs: [], state: null };
      sock.onAny((event, ...data) => c.msgs.push({ event, data }));
      c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
      c.ok = async (kind, payload) => { const r = await c.op(kind, payload); assert.equal(r.ok, true, `${kind}: ${r.error}`); return r.data; };
      sock.once('state', (st) => { c.state = st; resolve(c); });
      sock.once('connect_error', reject);
    }),
    async restart() {
      for (const k of socks.splice(0)) k.disconnect();
      await srv.close();
      srv = await open();
    },
  };
  try { return await fn(x); } finally {
    for (const k of socks) k.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}
const sent = (c) => c.msgs.filter((m) => m.event === 'patch' || m.event === 'state');
const tidy = (items, commands) => ({ items: byId(items).map(canon), commands: byId(commands).map((r) => canon({ ...r, units: [...r.units].sort() })) });

// Delegenin son tam durumuna yamalar uygulanmis hali (yalniz items ve commands)
function mirror(c) {
  const st = { items: new Map((c.state.items || []).map((i) => [i.id, i])), commands: new Map((c.state.commands || []).map((i) => [i.id, i])) };
  for (const m of sent(c)) {
    for (const k of ['items', 'commands']) {
      const p = m.data[0][k];
      if (m.event === 'state') { st[k] = new Map((p || []).map((i) => [i.id, i])); continue; }
      for (const i of (p && p.upsert) || []) st[k].set(i.id, i);
      for (const id of (p && p.remove) || []) st[k].delete(id);
    }
  }
  return tidy([...st.items.values()], [...st.commands.values()]);
}
function full(srv, sid, username) {
  const s = srv.db.get(sid);
  const v = filterStateFor(buildFullState(s), s.profiles.find((p) => p.username === username));
  return JSON.parse(ser(tidy(v.items || [], v.commands || [])));
}

test('canli: geri al ve ileri al delege agacini yamayla dogru tutar, dusmana hicbir ileti gitmez; sunucu kapanip acilinca da', async () => {
  await live(async (x) => {
    const c = await x.post('/api/sessions', { name: 'Geri al', adminUsername: 'masa', adminPassword: 'gizli1234' });
    let A = await x.connect(c.token, TAB);
    await A.ok('profile:create', { username: 'masa2', password: 'gizli12345', role: 'admin', displayName: 'Masa 2' });
    const k = await A.ok('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'kuzey', password: PW }, faction: {} });
    await A.ok('party:create', { name: 'Güney', color: '#f97316', account: { username: 'guney', password: PW }, faction: {} });
    const layer = (await A.ok('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    const type = (await A.ok('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } })).unitType.id;
    const vis = { mode: 'custom', allowedProfiles: [k.profile.id], allowedGroups: [] };
    const unit = async (title, visibility) => (await A.ok('item:create', {
      item: { type: 'marker', layerId: layer.id, geometry: pt(), title, factionId: k.faction.id, forces: [{ typeId: type, count: 1000 }], visibility },
    })).item.id;
    const u = [await unit('B1', vis), await unit('B2', vis), await unit('Gizli', { mode: 'admin' })];
    const login = async (username, password = PW) => x.connect((await x.post('/api/login', { code: c.code, username, password })).token, TAB2);
    let B = await login('masa2', 'gizli12345');
    let D = await login('kuzey');
    let E = await login('guney');
    const session = () => x.srv.db.get(c.sessionId);
    const settle = async () => { for (const v of [A, B, D, E]) await bariyer(v); };
    const check = async (what) => {
      await settle();
      assert.deepEqual(JSON.parse(ser(mirror(D))), full(x.srv, c.sessionId, 'kuzey'), what);
      assert.equal(sent(E).length, 0, `${what}: dusmana ileti gitti`);
      checkLinks(session(), what);
    };
    const units = () => { const row = mirror(D).commands[0]; return row ? row.units : null; };
    await settle();
    const hq = (await A.ok('command:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(), title: 'HQ', factionId: k.faction.id }, level: 'army', members: u })).id;
    E.msgs.length = 0;
    await check('kur');
    assert.deepEqual(units(), [u[0], u[1]].sort());
    let h = (await A.ok('history:undo')).history;
    assert.equal(h.skippedCount, 0);
    await check('kurmayi geri al');
    assert.equal(units(), null);
    await A.ok('history:redo');
    await check('kurmayi ileri al');
    // gizli birligin bagini geri almak ve ileri almak delegeye HICBIR ileti yollamaz (5.4b)
    await A.ok('command:assign', { ids: [u[2]], commandId: null });
    await settle();
    const quiet = sent(D).length;
    for (const dir of ['undo', 'redo', 'undo']) assert.equal((await A.ok(`history:${dir}`)).history.skippedCount, 0);
    await check('gizli birligin bagi');
    assert.equal(sent(D).length, quiet, 'delegeye ileti gitmez');
    // Masa 2 bir birligi alir; Masa 1 komutanligi silip geri getirir
    await B.ok('command:assign', { ids: [u[1]], commandId: null });
    await check('Masa 2 cozer');
    await A.ok('item:delete', { id: hq });
    await check('sil');
    h = (await A.ok('history:undo')).history;
    assert.equal(h.skippedCount, 0);
    await check('silmeyi geri al');
    assert.deepEqual(units(), [u[0]]);
    // bolme: delege parcalari gorur, geri alinca tek ikon
    const stamp = (id) => { const i = session().items.find((y) => y.id === id); return unitStamp(i, session().layers.find((l) => l.id === i.layerId)); };
    await A.ok('unit:split', { id: u[0], rows: [{ count: 5, pattern: '{ad} {n}', mode: 'equal' }], rest: 'main', keep: 'command', command: { level: 'division' }, spreadKm: 5, expect: stamp(u[0]) });
    await check('bol');
    assert.equal(mirror(D).items.length, 8);
    await A.ok('history:undo');
    await check('bolmeyi geri al');
    assert.equal(mirror(D).items.length, 3);
    // kapan, ac: gecmis diskten
    await x.restart();
    A = await x.connect((await x.post('/api/login', { code: c.code, username: 'masa', password: 'gizli1234' })).token, TAB);
    B = await login('masa2', 'gizli12345');
    D = await login('kuzey');
    E = await login('guney');
    await settle();
    E.msgs.length = 0;
    assert.equal((await A.ok('history:redo')).history.skippedCount, 0);
    await check('yeniden acilinca bolmeyi ileri al');
    assert.equal(mirror(D).items.length, 8);
    await A.ok('history:undo');
    await check('yeniden acilinca bolmeyi geri al');
    // Masa 2'nin cozdugu bag adimdan dustu, komutanlik ve kalan birlikler birlikte geri alinir
    h = (await A.ok('history:undo')).history;
    assert.equal(h.step.action, 'command:create');
    await check('kurmayi geri al (yeniden acilinca)');
    assert.equal(units(), null);
    assert.equal((await D.op('history:undo')).ok, false, 'delege geri alamaz');
  });
});

test('canli 9.9: catisma oynarken sonuc zaten yazili (SPEC-v46 O17): ikonu bolunur ve geri alinir; geri al bagi korur', async () => {
  await live(async (x) => {
    const c = await x.post('/api/sessions', { name: 'Canlı vuruş', adminUsername: 'masa', adminPassword: 'gizli1234' });
    const A = await x.connect(c.token, TAB);
    const layer = (await A.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const fa = (await A.ok('faction:create', { faction: { name: 'Mavi' } })).faction;
    const fb = (await A.ok('faction:create', { faction: { name: 'Kızıl' } })).faction;
    await A.ok('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
    const how = (await A.ok('unitType:create', { unitType: { name: 'Obüs', category: 'artillery', rangeKm: 40 } })).unitType;
    const inf = (await A.ok('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } })).unitType;
    const mk = async (title, factionId, typeId, count, lng) => (await A.ok('item:create', { item: { type: 'marker', title, layerId: layer.id, factionId, forces: [{ typeId, count }], geometry: pt(lng, 33) } })).item.id;
    const gun = await mk('Batarya', fa.id, how.id, 50, 35);
    const tgt = await mk('Hedef', fb.id, inf.id, 500, 35.2);
    const far = await mk('Uzak', fb.id, inf.id, 400, 36);
    const hq = (await A.ok('command:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(37, 33), title: 'HQ', factionId: fb.id }, level: 'army', members: [far] })).id;
    const session = () => x.srv.db.get(c.sessionId);
    const it = (id) => session().items.find((y) => y.id === id);
    const stamp = (id) => unitStamp(it(id), session().layers.find((l) => l.id === it(id).layerId));
    const split = (id) => ({ id, rows: [{ count: 2, pattern: '{ad} {n}', mode: 'equal' }], rest: 'main', keep: 'command', command: { level: 'army' }, spreadKm: 5, expect: stamp(id) });
    const report = (await A.ok('battle:strike', { shooters: [gun], target: tgt, seed: 3, salvos: 2 })).battle;
    await A.ok('command:assign', { ids: [tgt], commandId: hq });
    assert.ok((await A.ok('battle:apply', { id: report.id, play: true })).durationMs > 0);
    const was = ser(session().items);
    await A.ok('unit:split', split(tgt));
    assert.notEqual(ser(session().items), was);
    await A.ok('history:undo');
    assert.equal(ser(session().items), was);
    // 9.3: catisma sonucu yazildi, arada bag degisir, geri alinca bag kalir ve sayi doner
    const lost = it(tgt).forces[0].count;
    assert.ok(lost < 500);
    const B = await x.connect(c.token, TAB2);
    await B.ok('command:assign', { ids: [tgt], commandId: null });
    const h = (await A.ok('history:undo')).history;
    assert.deepEqual([h.step.action, h.skippedCount, it(tgt).forces[0].count, it(tgt).commandId], ['battle:apply', 0, 500, undefined]);
    await B.ok('history:undo');
    assert.equal(it(tgt).commandId, hq);
    assert.equal((await A.ok('history:redo')).history.skippedCount, 0);
    assert.deepEqual([it(tgt).forces[0].count, it(tgt).commandId], [lost, hq]);
    checkLinks(session());
  });
});
