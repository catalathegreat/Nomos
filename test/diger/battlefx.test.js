// Catisma animasyonu (docs/SPEC-v5.md 8): motor kaydi, zaman cizelgesi, savas sisi suzgeci, canli yayin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { simulateBattle } from '../../shared/combat.js';
import { fxTimeline, fxView, fxRoundMs } from '../../shared/battlefx.js';
import { defaultScores } from '../../shared/units.js';

const KM = 111.19;
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const lines = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
const unit = (itemId, km, spec) => ({ itemId, title: itemId, factionId: `f${itemId}`, lat: 0, lng: km / KM, lines: lines(spec) });
const fight = (a, b, unitTypes, opts = {}) => simulateBattle({
  sides: [{ key: 'A', posture: 'attack', units: a }, { key: 'B', posture: 'defend', units: b }], unitTypes, rounds: opts.rounds ?? 6, seed: opts.seed ?? 7,
});
const marker = (id, km) => ({ id, geometry: { type: 'Point', coordinates: [km / KM, 0] } });

test('motor kaydi: efekt turu, 1-5 guc, tur sayisi, rapordaki sonuclar ayni', () => {
  const types = [card('inf', 'infantry'), card('tank', 'tank'), card('how', 'artillery', {}, { rangeKm: 40 }), card('jet', 'fighter'), card('sam', 'sam', { detection: 90 })];
  const r = fight([unit('a', 0, { inf: 100, tank: 10, how: 5, jet: 5 })], [unit('b', 3, { inf: 300, sam: 5 })], types);
  assert.equal(r.replay.rounds.length, r.roundsPlayed);
  const shots = r.replay.rounds.flatMap((x) => x.shots);
  const kinds = new Set(shots.map((x) => x.fx));
  for (const k of ['tracer', 'cannon', 'shell', 'strike', 'missile']) assert.ok(kinds.has(k), k);
  for (const s of shots) assert.ok(Number.isInteger(s.power) && s.power >= 1 && s.power <= 5, `${s.power}`);
  assert.ok(shots.some((s) => s.fx === 'missile' && s.air), 'SAM ucaga');
  assert.equal(JSON.stringify(r.replay).includes('count'), false);
  const again = fight([unit('a', 0, { inf: 100, tank: 10, how: 5, jet: 5 })], [unit('b', 3, { inf: 300, sam: 5 })], types);
  assert.deepEqual(again.replay, r.replay, 'belirlenimci');
});

test('motor kaydi: yok edilen ve kirilan birlik, kirpma siniri', () => {
  const types = [card('inf', 'infantry'), card('tank', 'tank')];
  const gone = fight([unit('a', 0, { tank: 200 })], [unit('b', 2, { inf: 2 })], types);
  assert.ok(gone.replay.ends.some((e) => e.itemId === 'b' && e.fate === 'destroyed'));
  const broke = fight([unit('a', 0, { inf: 5000 })], [unit('b', 2, { inf: 2000 })], types, { rounds: 20 });
  assert.ok(broke.replay.ends.some((e) => e.itemId === 'b'), 'B bitti ya da kirildi');
  const many = Array.from({ length: 40 }, (_, i) => unit(`u${i}`, i * 0.1, { inf: 50 }));
  const foes = Array.from({ length: 40 }, (_, i) => unit(`v${i}`, 2 + i * 0.1, { inf: 50 }));
  const big = fight(many, foes, types, { rounds: 20 });
  const total = big.replay.rounds.reduce((n, x) => n + x.shots.length, 0);
  assert.ok(total <= 150, `${total}`);
  const seyirci = fight([unit('a', 0, { inf: 500 }), unit('bak', -400, { inf: 10 })], [unit('b', 2, { inf: 100 })], types, { rounds: 20 });
  assert.equal(seyirci.replay.ends.some((e) => e.itemId === 'bak'), false, 'ates etmeyen ikon sonuc tasimaz');
});

test('motor kaydi: guc mutlak olcekte, baska catisma gucu degistirmez; dusen ucak kaydi', () => {
  const types = [card('inf', 'infantry'), card('tank', 'tank'), card('jet', 'fighter', { stealth: 0 }), card('sam', 'sam', { detection: 90 })];
  const alone = fight([unit('a', 0, { inf: 100 })], [unit('b', 2, { inf: 100 })], types, { rounds: 1 });
  const crowd = fight([unit('a', 0, { inf: 100 }), unit('t', 500, { tank: 3000 })], [unit('b', 2, { inf: 100 }), unit('u', 501, { inf: 3000 })], types, { rounds: 1 });
  const powerOf = (r) => r.replay.rounds[0].shots.find((s) => s.from === 'a' && s.to === 'b').power;
  assert.equal(powerOf(crowd), powerOf(alone));
  const air = fight([unit('a', 0, { jet: 200 })], [unit('b', 5, { sam: 200, inf: 100 })], types, { rounds: 3 });
  assert.ok(air.replay.rounds.some((r) => (r.downs || []).includes('a')), 'dusen ucagin ussu');
});

test('zaman cizelgesi: tur suresi siniri, konumsuz oge duser, kaydi olmayan rapor oynamaz', () => {
  assert.equal(fxRoundMs(1), 2600);
  assert.equal(fxRoundMs(6), 2600);
  assert.equal(fxRoundMs(20), 900);
  assert.equal(fxTimeline({ id: 'x' }, []), null);
  assert.equal(fxTimeline({ id: 'x', replay: { rounds: [{ shots: [] }], ends: [] } }, []), null, 'atissiz rapor oynamaz');
  const report = { id: 'r', replay: { rounds: [{ shots: [{ from: 'a', to: 'b', fx: 'shell', power: 2 }, { from: 'a', to: 'yok', fx: 'shell', power: 1 }] }], ends: [{ itemId: 'yok', fate: 'destroyed' }] } };
  const fx = fxTimeline(report, [marker('a', 0), marker('b', 10)]);
  assert.equal(fx.rounds[0].shots.length, 1);
  assert.equal(fx.ends.length, 0);
  assert.equal(fx.durationMs, 2600);
});

test('savas sisi: gizli ikon sayisi atis satirlarindan okunmaz, sira kalkar, dusen ucak gizliyse gitmez', () => {
  const shots = ['g1', 'g2', 'g3'].map((id, i) => ({ from: id, to: 'acik', fx: 'shell', power: i + 1 }));
  const report = { id: 'r', replay: { rounds: [{ shots: [...shots, { from: 'acik', to: 'g1', fx: 'tracer', power: 2 }], downs: ['g1', 'acik'] }], ends: [] } };
  const items = [marker('g1', 0), marker('g2', 1), marker('g3', 2), marker('acik', 10)];
  const view = fxView(fxTimeline(report, items), (id) => id === 'acik');
  const gelen = view.rounds[0].shots.filter((x) => x.fx === 'shell');
  assert.equal(gelen.length, 1, 'uc gizli ikon tek satir');
  assert.equal(gelen[0].power, 3);
  assert.equal(view.rounds[0].downs.length, 1);
  const full = fxView(fxTimeline(report, items), () => true, { keepIds: true });
  assert.equal(full.rounds[0].shots.length, 4, 'Kriz Masasi birlesmez');
});

test('savas sisi: gizli ucun konumu gitmez, iki ucu gizli atis gitmez, gorecek sey yoksa olay yok', () => {
  const report = {
    id: 'r', mode: 'strike',
    replay: {
      rounds: [{ shots: [{ from: 'gizli', to: 'acik', fx: 'shell', power: 3 }, { from: 'acik', to: 'gizli', fx: 'tracer', power: 1 }, { from: 'gizli', to: 'gizli2', fx: 'shell', power: 5 }] }],
      ends: [{ itemId: 'gizli', fate: 'destroyed' }, { itemId: 'acik', fate: 'broken' }],
    },
  };
  const fx = fxTimeline(report, [marker('gizli', 0), marker('gizli2', 5), marker('acik', 10)]);
  const view = fxView(fx, (id) => id === 'acik');
  assert.equal(view.rounds[0].shots.length, 2);
  const fall = view.rounds[0].shots.find((x) => x.fx === 'shell');
  const out = view.rounds[0].shots.find((x) => x.fx === 'tracer');
  assert.equal(fall.from, null);
  assert.deepEqual(fall.to, fx.rounds[0].shots[0].to);
  assert.equal(out.to, null);
  assert.equal(view.ends.length, 1);
  const text = JSON.stringify(view);
  for (const leak of ['gizli', 'Id', 'reportId', 'itemId']) assert.equal(text.includes(leak), false, leak);
  assert.equal('focus' in view, false);
  assert.equal(fxView(fx, () => false), null);
  assert.ok(fxView(fx, () => true, { keepIds: true }).rounds[0].shots[0].fromId);
});

const once = (socket, name, ms = 3000) => new Promise((resolve) => {
  const timer = setTimeout(() => resolve(null), ms);
  socket.once(name, (v) => { clearTimeout(timer); resolve(v); });
});
const opOf = (socket) => (kind, payload = {}) => new Promise((resolve) => socket.emit('op', { kind, ...payload }, resolve));
const login = async (base, code, username, password) => (await fetch(`${base}/api/login`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, username, password }),
})).json();
const connect = async (base, token) => {
  const socket = ioc(base, { auth: { token, tab: 'sekme-battlefx-0001' }, query: { zt: token }, transports: ['websocket'] });
  const state = await once(socket, 'state');
  return { socket, state, op: opOf(socket) };
};

test('canli yayin: herkes kendi gorunumunu alir, delegeye sir gitmez, oynatma durumu degistirmez, sonra uygulanir', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-fx-'));
  const war = { simulateBattle, pairTerrain: async () => null };
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, war });
  const base = `http://127.0.0.1:${srv.port}`;
  const sockets = [];
  try {
    const created = await (await fetch(`${base}/api/sessions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Fx', adminUsername: 'masa', adminPassword: 'test-sifre-2026', adminDisplayName: 'Masa' }),
    })).json();
    const admin = await connect(base, created.token);
    sockets.push(admin.socket);
    const ok = async (kind, payload) => {
      const res = await admin.op(kind, payload);
      assert.ok(res.ok, `${kind}: ${JSON.stringify(res)}`);
      return res.data;
    };
    const open = (await ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const closed = (await ok('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    const fa = (await ok('faction:create', { faction: { name: 'GizliOrdu', color: '#2563eb' } })).faction;
    const fb = (await ok('faction:create', { faction: { name: 'Hedef Ordu', color: '#c2410c' } })).faction;
    await ok('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
    const how = (await ok('unitType:create', { unitType: { name: 'SirliObus', category: 'artillery', rangeKm: 40 } })).unitType;
    const inf = (await ok('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } })).unitType;
    const mk = async (title, layerId, factionId, km, forces) => (await ok('item:create', {
      item: { type: 'marker', title, layerId, factionId, forces, geometry: { type: 'Point', coordinates: [35 + km / KM, 33] } },
    })).item;
    const hidden = await mk('GizliBatarya', closed.id, fa.id, 0, [{ typeId: how.id, count: 50 }]);
    const shown = await mk('Açık Hedef', open.id, fb.id, 20, [{ typeId: inf.id, count: 500 }]);
    await ok('profile:create', { username: 'delege', displayName: 'Delege', password: 'test-sifre-2026', role: 'delegate' });
    const code = created.code;
    const delegate = await connect(base, (await login(base, code, 'delege', 'test-sifre-2026')).token);
    sockets.push(delegate.socket);

    const report = (await ok('battle:strike', { shooters: [hidden.id], target: shown.id, seed: 3, salvos: 2 })).battle;
    assert.ok(report.replay.rounds.length >= 1);
    const fromAdmin = once(admin.socket, 'battlefx');
    const fromDelegate = once(delegate.socket, 'battlefx');
    const order = [];
    for (const ev of ['patch', 'battlefx']) delegate.socket.on(ev, () => order.push(ev));
    const firstPatch = once(delegate.socket, 'patch');
    assert.equal((await delegate.op('battle:apply', { id: report.id, play: true })).ok, false);
    const played = await ok('battle:apply', { id: report.id, play: true }); // SPEC-v46 O17: kayit hemen, animasyon ayni islemle
    assert.ok(played.durationMs > 0);
    assert.equal(srv.db.get(admin.state.session.id).battles[0].applied, true, 'sekme kapansa da sonuc yazili');
    const [viewA, viewD] = await Promise.all([fromAdmin, fromDelegate]);
    assert.equal(viewA.rounds[0].shots[0].fromId, hidden.id);
    assert.ok(viewA.rounds[0].shots[0].from);
    assert.equal(viewD.rounds[0].shots[0].from, null, 'gizli batarya konumu gitmedi');
    assert.ok(viewD.rounds[0].shots[0].to);
    const text = JSON.stringify(viewD);
    for (const leak of [hidden.id, shown.id, 'GizliBatarya', 'GizliOrdu', 'SirliObus', fa.id, report.id, '"count"']) {
      assert.equal(text.includes(leak), false, leak);
    }
    await firstPatch;
    assert.deepEqual(order.slice(0, 2), ['battlefx', 'patch'], 'animasyon yamadan once: ekran eski hali tutar');
    const left = srv.db.get(admin.state.session.id).items.find((x) => x.id === shown.id).forces[0].count;
    assert.ok(left < 500);
    // Geri al beklemez; olmamis catismanin animasyonu izleyenlerde durur
    const stopped = once(delegate.socket, 'battlefx:stop');
    await ok('history:undo', {});
    assert.notEqual(await stopped, null, 'durdurma olayi geldi');
    assert.equal(srv.db.get(admin.state.session.id).battles[0].applied, false);
    await ok('item:update', { id: shown.id, patch: { editors: [delegate.state.me.id] } });
    await ok('battle:apply', { id: report.id, play: true });
    assert.equal((await delegate.op('item:update', { id: shown.id, patch: { title: 'Hedef 2' } })).ok, true, 'sonuc yazili: oynayan ikon kilitli degil');
    const gone = await admin.op('battle:apply', { id: report.id, play: true });
    assert.equal(gone.ok, false, 'uygulanmis rapor yeniden uygulanmaz ve oynatilmaz');
  } finally {
    for (const s of sockets) s.close();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
