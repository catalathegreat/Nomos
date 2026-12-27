// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v25 5.4, 9.9, 11.3, 11.4 gercek sunucuyla: delegenin
// komutanlik agaci yamayla gider, gizli hazirlik hicbir ileti dogurmaz, dusmanin bagi hicbir yoldan sizmaz, alti islem masanindir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { revealPlan, revealScope, pruneLinks, treeLosses } from '../../shared/command.js';
import { unitStamp } from '../../shared/units-split.js';
import { bariyer } from '../yardimcilar/bekle.js';

const SECRET = new Set(['visibility', 'allowedProfiles', 'allowedGroups', 'editors', 'createdBy', 'linked', 'pending', 'intelSalt', 'savedAt', 'factionId', 'forces',
  'forcesHidden', 'fort', 'ammo', 'cutOff', 'siege', 'veterancy', 'repairs', 'intel', 'command', 'commandId', 'intelSeed', 'forcesFor', 'parties']);
const SECRET_TOP = ['factions', 'relations', 'unitTypes', 'battles', 'balance', 'prepared', 'views'];
const secretPath = (v, at = '') => {
  if (!v || typeof v !== 'object') return null;
  for (const [k, x] of Object.entries(v)) {
    if (!Array.isArray(v) && SECRET.has(k)) return `${at}.${k}`;
    const r = secretPath(x, `${at}.${k}`);
    if (r) return r;
  }
  return null;
};
const pt = (lng = 35, lat = 33) => ({ type: 'Point', coordinates: [lng, lat] });
const byId = (list) => (list || []).map((x) => JSON.stringify(x)).sort();

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v25-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, body) => (await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token, tab: 'sekme-anahtari-1234' }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, msgs: [], st: null };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    sock.on('state', (st) => { c.st = structuredClone(st); });
    sock.on('patch', (p) => {
      for (const k of ['items', 'layers', 'palette', 'groups', 'commands']) {
        if (!p[k]) continue;
        const list = (c.st[k] || []).filter((x) => !(p[k].remove || []).includes(x.id));
        for (const x of p[k].upsert || []) { const i = list.findIndex((y) => y.id === x.id); if (i >= 0) list[i] = x; else list.push(x); }
        c.st[k] = list;
      }
      if (p.session) c.st.session = { ...c.st.session, ...p.session };
    });
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    c.ok = async (kind, payload) => {
      const r = await c.op(kind, payload);
      assert.equal(r.ok, true, `${kind}: ${r.error}`);
      return r.data;
    };
    // bariyerden bu yana gelen iletiler (son bilinen yere kadar)
    c.fresh = async () => { await bariyer(c); const out = c.msgs.slice(c.mark || 0); c.mark = c.msgs.length; return out; };
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
  });
  try {
    const made = await post('/api/sessions', { name: 'Sis', adminUsername: 'masa', adminPassword: 'gizli123' });
    const A = await connect(made.token);
    const s = () => srv.db.get(made.sessionId);
    const prof = async (username, extra = {}) => {
      const p = (await A.ok('profile:create', { username, password: 'abcd-1234', ...extra })).profile;
      const login = await post('/api/login', { code: made.code, username, password: 'abcd-1234' });
      return { ...p, token: login.token };
    };
    const own = await prof('kuzey', { canEdit: true });
    const own2 = await prof('kuzey2');
    const foe = await prof('guney');
    const obs = await prof('gozlem', { role: 'observer' });
    const loose = await prof('bagsiz');
    const gizli = (await A.ok('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer.id;
    const fa = (await A.ok('faction:create', { faction: { name: 'Kuzey' } })).faction.id;
    const fb = (await A.ok('faction:create', { faction: { name: 'Guney' } })).faction.id;
    await A.ok('faction:update', { id: fa, patch: { parties: { profiles: [own.id], groups: [] } } });
    await A.ok('faction:update', { id: fb, patch: { parties: { profiles: [foe.id, obs.id], groups: [] } } });
    await A.ok('faction:relation', { a: fa, b: fb, relation: 'hostile' });
    const inf = (await A.ok('unitType:create', { unitType: { name: 'Asker', category: 'infantry' } })).unitType.id;
    const vis = (...ids) => ({ mode: 'custom', allowedProfiles: ids, allowedGroups: [] });
    const mk = async (extra = {}) => (await A.ok('item:create', { item: { type: 'marker', layerId: gizli, geometry: pt(), title: 'Birlik', factionId: fa, forces: [{ typeId: inf, count: 100 }], visibility: vis(own.id, own2.id), ...extra } })).item.id;
    const cmd = (extra = {}) => mk({ title: 'Komutanlik', forces: [], command: { level: 'army' }, ...extra });
    const C = {};
    for (const p of [own, own2, foe, obs, loose]) C[p.username] = await connect(p.token);
    const stamp = (id) => { const it = s().items.find((x) => x.id === id); return unitStamp(it, s().layers.find((l) => l.id === it.layerId)); };
    const settle = async () => { for (const c of Object.values(C)) await c.fresh(); };
    const checkAll = () => {
      for (const [name, c] of Object.entries(C)) {
        for (const m of c.msgs) {
          if (m.event !== 'state' && m.event !== 'patch' && m.event !== 'battlefx') continue;
          assert.equal(secretPath(m.data), null, `${name} ${m.event}`);
          for (const k of SECRET_TOP) assert.equal(m.data[k], undefined, `${name} ${m.event} ${k}`);
        }
      }
    };
    const mirror = () => {
      for (const [name, c] of Object.entries(C)) {
        const want = filterStateFor(buildFullState(s()), s().profiles.find((p) => p.username === name));
        for (const k of ['items', 'layers', 'commands']) assert.deepEqual(byId(c.st[k]), byId(want[k]), `${name} ${k}`);
      }
    };
    await settle();
    await fn({ srv, A, C, s, own, own2, foe, obs, loose, gizli, fa, fb, inf, vis, mk, cmd, stamp, settle, checkAll, mirror, connect, post, code: made.code });
    checkAll();
    assert.equal(pruneLinks(s().items), s().items);
  } finally {
    for (const x of socks) x.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('11.3: agac yamayla gider; kimin ne alacagi; gizli komutanlik araya takilinca ve gizli birlik baglaninca delegeye HIC ileti gitmez', () => withServer(async (w) => {
  const { A, C } = w;
  const ordu = await w.cmd({ title: 'Ordu' });
  const u1 = await w.mk();
  const u2 = await w.mk();
  await w.settle();
  await A.ok('command:assign', { ids: [u1, u2], commandId: ordu });
  const got = await C.kuzey.fresh();
  assert.equal(got.length, 1);
  assert.deepEqual(got[0].data.commands, { upsert: [{ id: ordu, level: 'army', parent: null, units: [u1, u2] }], remove: [] });
  assert.equal('items' in got[0].data, false, 'oge kopyasi degismedi');
  for (const n of ['kuzey2', 'guney', 'gozlem', 'bagsiz']) assert.deepEqual(await C[n].fresh(), [], n);
  // gizli hazirlik
  const gizli = await w.cmd({ title: 'Gizli komutanlik', visibility: { mode: 'admin' } });
  const gb = await w.mk({ title: 'Gizli birlik', visibility: { mode: 'admin' } });
  await A.ok('command:assign', { ids: [gizli], commandId: ordu });
  await A.ok('command:assign', { ids: [u2], commandId: gizli });
  await A.ok('command:assign', { ids: [gb], commandId: ordu });
  await A.ok('item:update', { id: gizli, patch: { command: { level: 'corps' } } });
  await A.ok('command:dissolve', { id: gizli, children: 'parent' });
  await A.ok('unit:split', { id: gb, rows: [{ count: 3, mode: 'equal' }], rest: 'main', keep: 'command', command: { level: 'army' }, spreadKm: 5, expect: w.stamp(gb) });
  for (const n of Object.keys(C)) assert.deepEqual(await C[n].fresh(), [], n);
  // taraf girisi degisince (yalniz party:link) agac guncellenir
  await A.ok('party:link', { links: [{ factionId: w.fa, profileIds: [w.own2.id] }] });
  const linked = await C.kuzey2.fresh();
  assert.deepEqual(linked.map((m) => [m.event, Object.keys(m.data).sort()]), [['patch', ['commands', 'items', 'rev']]]);
  assert.deepEqual(linked[0].data.commands.upsert, [{ id: ordu, level: 'army', parent: null, units: [u1, u2] }]);
  // SPEC-v44 2.5: gordugu ogelerden yalniz artik kendi tarafinin olanlar "ours" isaretiyle yeniden gelir
  assert.ok(linked[0].data.items.upsert.every((it) => it.ours === true) && [u1, u2].every((id) => linked[0].data.items.upsert.some((it) => it.id === id)));
  for (const n of ['kuzey', 'guney', 'gozlem', 'bagsiz']) assert.deepEqual(await C[n].fresh(), [], n);
  await A.ok('faction:update', { id: w.fa, patch: { parties: { profiles: [w.own.id], groups: [] } } });
  assert.deepEqual((await C.kuzey2.fresh())[0].data.commands, { upsert: [], remove: [ordu] });
  // seviye, gorunurluk, silme
  await A.ok('item:update', { id: ordu, patch: { command: { level: 'custom', levelText: 'Cephe' } } });
  const lvl = await C.kuzey.fresh();
  assert.deepEqual([lvl.length, lvl[0].data.commands.upsert[0].levelText, 'items' in lvl[0].data], [1, 'Cephe', false]);
  await A.ok('item:update', { id: u1, patch: { visibility: { mode: 'admin' } } });
  assert.deepEqual((await C.kuzey.fresh())[0].data.commands.upsert[0].units, [u2]);
  await A.ok('item:delete', { id: ordu });
  assert.deepEqual((await C.kuzey.fresh())[0].data.commands, { upsert: [], remove: [ordu] });
  w.mirror();
}));

test('11.3, 5.3f: cok adimli hazirlik; uyari cikar ve beklenen iki yama yazilidir', () => withServer(async (w) => {
  const { A, C } = w;
  const acik = await w.cmd();
  const u = await w.mk();
  await A.ok('command:assign', { ids: [u], commandId: acik });
  const gizli = await w.cmd({ visibility: { mode: 'admin' } });
  await w.settle();
  assert.deepEqual(treeLosses(w.s(), [u], gizli), [u]);
  await A.ok('command:assign', { ids: [u], commandId: gizli });
  const first = await C.kuzey.fresh();
  assert.deepEqual(first.map((m) => m.data.commands), [{ upsert: [{ id: acik, level: 'army', parent: null, units: [] }], remove: [] }], 'birinci yama: agactan duser');
  await A.ok('command:assign', { ids: [gizli], commandId: acik });
  const second = await C.kuzey.fresh();
  assert.deepEqual(second.map((m) => m.data.commands), [{ upsert: [{ id: acik, level: 'army', parent: null, units: [u] }], remove: [] }], 'ikinci yama: en yakin gorunen uste doner');
  assert.deepEqual(await C.guney.fresh(), []);
  w.mirror();
}));

test('11.3: yeni komutanlik ve "goster" yalniz kendi tarafina; herkese acik katmanda bile dusmana hicbir sey gitmez; isaret kalkar', () => withServer(async (w) => {
  const { A, C } = w;
  const acik = (await A.ok('layer:create', { layer: { name: 'Acik', visibility: { mode: 'public' } } })).layer.id;
  const u = await w.mk({ visibility: { mode: 'admin' }, forcesHidden: true });
  await w.settle();
  const r = await A.ok('command:create', { reqId: 'req-1234-abcd', item: { type: 'marker', layerId: acik, geometry: pt(36, 34), factionId: w.fa, icon: { key: 'zm:hq' } }, level: 'army', title: '1. Ordu', members: [u] });
  for (const n of ['guney', 'gozlem', 'bagsiz', 'kuzey2']) assert.deepEqual(await C[n].fresh(), [], n);
  const got = await C.kuzey.fresh();
  assert.deepEqual([got.length, got[0].data.items.upsert.map((x) => x.id), got[0].data.commands.upsert[0].units], [1, [r.id], []]);
  const again = await A.ok('command:create', { reqId: 'req-1234-abcd', item: { type: 'marker', layerId: acik, geometry: pt(36, 34), factionId: w.fa }, level: 'army' });
  assert.deepEqual([again.id, again.replay], [r.id, true]);
  const scope = revealScope('command:assign', { ids: [u], commandId: r.id });
  const key = revealPlan(w.s(), scope, { strength: true }).key;
  await A.ok('command:assign', { ids: [u], commandId: r.id, reveal: { key, strength: true } });
  const opened = await C.kuzey.fresh();
  assert.equal(opened.length, 1);
  assert.deepEqual([opened[0].data.items.upsert[0].forcesView, opened[0].data.commands.upsert[0].units], [[{ name: 'Asker', category: 'infantry', count: 100 }], [u]]);
  // forcesFor: gizli listedeki sayi degisince yalniz kendi tarafina yama, ortak updatedAt oynamaz
  await A.ok('item:update', { id: u, patch: { visibility: w.vis(w.own.id, w.foe.id) } });
  await w.settle();
  const t = w.s().items.find((x) => x.id === u).updatedAt;
  await A.ok('item:update', { id: u, patch: { forces: [{ typeId: w.inf, count: 60 }] } });
  assert.equal(w.s().items.find((x) => x.id === u).updatedAt, t);
  const p = await C.kuzey.fresh();
  assert.deepEqual([p.length, p[0].data.items.upsert[0].forcesView[0].count, p[0].data.items.upsert[0].updatedAt], [1, 60, t]);
  assert.deepEqual(await C.guney.fresh(), [], 'ikonu goren dusmana hicbir sey');
  assert.equal('forcesView' in C.guney.st.items.find((x) => x.id === u), false);
  w.mirror();
}));

test('11.4: delege ve gozlemci soketinden alti islem reddedilir; masaya acik; delegenin yaniti bag tasimaz', () => withServer(async (w) => {
  const c = await w.cmd();
  const u = await w.mk();
  const before = JSON.stringify(w.s().items);
  const ops = { 'unit:split': { id: u, rows: [{ count: 2, mode: 'equal' }], keep: 'command', command: { level: 'army' }, spreadKm: 5, expect: w.stamp(u) }, 'unit:merge': { ids: [c, u], into: c, expect: [c, u].map((id) => ({ id, key: w.stamp(id) })) },
    'command:create': { itemId: u, level: 'army' }, 'command:assign': { ids: [u], commandId: c }, 'command:dissolve': { id: c, children: 'free' }, 'command:setFaction': { id: c, factionId: w.fb, expect: [{ id: c, key: w.stamp(c) }] } };
  for (const n of ['kuzey', 'gozlem']) {
    for (const [kind, payload] of Object.entries(ops)) {
      const r = await w.C[n].op(kind, payload);
      assert.deepEqual([r.ok, r.error, 'data' in r], [false, 'Bu işlem yalnız Kriz Masası (admin) içindir', false], `${n} ${kind}`);
    }
  }
  assert.equal(JSON.stringify(w.s().items), before);
  const mine = await w.C.kuzey.ok('item:create', { item: { type: 'marker', layerId: w.gizli, geometry: pt(), title: 'delege', command: { level: 'army' }, commandId: c } });
  assert.equal(secretPath(mine), null);
  await w.A.ok('item:update', { id: mine.item.id, patch: { factionId: w.fa } });
  await w.A.ok('command:create', { itemId: mine.item.id, level: 'corps' });
  const del = await w.C.kuzey.op('item:delete', { id: mine.item.id });
  assert.deepEqual([del.ok, del.error], [false, 'Bu öğeyi yalnız Kriz Masası silebilir']);
}));

test('9.9: catisma oynarken sonuc yazilidir (SPEC-v46 O17): ikonu hemen bolunur, birlesir', () => withServer(async (w) => {
  const { A } = w;
  const c = await w.cmd();
  const a = await w.mk({ forces: [{ typeId: w.inf, count: 500 }], geometry: pt(35, 33) });
  const far = await w.mk();
  const b = await w.mk({ factionId: w.fb, forces: [{ typeId: w.inf, count: 400 }], geometry: pt(35.005, 33) });
  await A.ok('command:assign', { ids: [a], commandId: c });
  const sim = await A.op('battle:simulate', { sideA: [a], sideB: [b], rounds: 2, seed: 5 });
  assert.equal(sim.ok, true, sim.error);
  const id = sim.data.report ? sim.data.report.id : w.s().battles[w.s().battles.length - 1].id;
  await A.ok('battle:apply', { id, play: true });
  const split = (x) => ({ id: x, rows: [{ count: 2, mode: 'equal' }], keep: 'command', command: { level: 'army' }, spreadKm: 5, expect: w.stamp(x) });
  await A.ok('unit:merge', { ids: [a, far], into: far, expect: [a, far].map((x) => ({ id: x, key: w.stamp(x) })) });
  await A.ok('unit:split', split(far));
}));

test('11.3, 11.5: yeniden baglanan tam durum = yama sonucu; cikartilan, dosyadan ve kayit noktasindan donen agac; rastgele ayna', () => withServer(async (w) => {
  const { A, C } = w;
  let seed = 77;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const pick = (l) => l[rnd(l.length)];
  const ids = [];
  for (let i = 0; i < 8; i++) ids.push(await (i % 2 ? w.mk : w.cmd)({ factionId: pick([w.fa, w.fa, w.fb]), visibility: pick([w.vis(w.own.id), w.vis(w.foe.id), { mode: 'admin' }, { mode: 'public' }]) }));
  const snap = (await A.ok('snapshot:create', { name: 'k' })).snapshot.id;
  let ok = 0;
  for (let step = 0; step < 120; step++) {
    const live = w.s().items.map((x) => x.id);
    const cmds = w.s().items.filter((x) => x.command).map((x) => x.id);
    const id = pick(live);
    const roll = rnd(12);
    const r = await (roll < 4 ? A.op('command:assign', { ids: [id, pick(live)], commandId: rnd(6) ? pick(cmds) : null })
      : roll < 6 ? A.op('item:update', { id, patch: { visibility: pick([w.vis(w.own.id, w.own2.id), w.vis(w.foe.id), { mode: 'admin' }, { mode: 'public' }]) } })
        : roll < 7 ? A.op('item:update', { id, patch: { factionId: pick([w.fa, w.fb, null]) } })
          : roll < 8 ? A.op('item:update', { id, patch: { command: { level: pick(['army', 'corps']) } } })
            : roll < 9 ? A.op('faction:update', { id: w.fa, patch: { parties: { profiles: rnd(2) ? [w.own.id] : [w.own.id, w.own2.id], groups: [] } } })
              : roll < 10 ? A.op('unit:split', { id, rows: [{ count: 2, mode: 'equal' }], rest: 'main', keep: pick(['command', 'first']), command: { level: 'army' }, spreadKm: 5, expect: w.stamp(id) })
                : roll < 11 ? A.op('command:dissolve', { id: pick(cmds), children: pick(['parent', 'free']), removeItem: !rnd(3) })
                  : A.op('layer:update', { id: w.gizli, patch: { visibility: pick([{ mode: 'admin' }, { mode: 'public' }]) } }));
    if (r.ok) ok++;
    assert.equal(pruneLinks(w.s().items), w.s().items, `adim ${step}`);
    if (step % 30 === 29) { await w.settle(); w.mirror(); }
  }
  assert.ok(ok > 60, `${ok}`);
  await A.ok('snapshot:restore', { id: snap });
  await w.settle();
  w.mirror();
  for (const p of [w.own, w.foe, w.obs]) {
    const again = await w.connect(p.token);
    assert.deepEqual(byId(again.st.commands), byId(C[p.username].st.commands), p.username);
    assert.deepEqual(byId(again.st.items), byId(C[p.username].st.items), p.username);
  }
}));
