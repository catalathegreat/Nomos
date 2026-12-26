// SPEC-v7 4: catisma hesabi isci is parcaciginda (server/war-worker.js, server/war-runner.js). Kurgusal MUN kriz oyunu:
// motor girdisi ops.js battleInput / strikeInput ile kurulur, isciye gider; handler ayni girdiyi taze durumla yeniden kurar,
// farkliysa "Harita degisti" reddi. Zaman asimi, cokme, oturum basina tek hesap, sahte motorun isciyi atlamasi ve en buyuk
// izinli catismada ana is parcaciginin olay dongusunun serbest kalmasi (setInterval sapmasi) burada olculur.
// Sunucu acilmaz, veri klasoru kullanilmaz: yavas, coken ve donen motorlar gecici klasorde birer modul.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  applyOp, newSessionData, makeProfile, battleSides, battleInput, strikeSides, strikeInput, OpError,
} from '../../server/ops.js';
import {
  createWarRunner, runInWorker, readyReport, stableJson, WAR_WORKER_TIMEOUT_MS, COMBAT_ENGINE_URL, ADVANCE_PATH_WAIT_MS,
} from '../../server/war-runner.js';
import { TERRAIN_WAIT_MS } from '../../server/realtime.js';
import { simulateBattle } from '../../shared/combat.js';
import { BATTLE_ITEMS_LEGACY } from '../../shared/battle-limits.js';
import { UNIT_CATEGORIES } from '../../shared/units.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });

// ---------------------------------------------------------------- gecici motor modulleri

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v7-isci-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));
function engineModule(name, src) {
  const file = path.join(TMP, `${name}.mjs`);
  fs.writeFileSync(file, src);
  return pathToFileURL(file).href;
}
const REAL = COMBAT_ENGINE_URL.href;
// Gercek motoru ms kadar bekledikten sonra calistirir (isci mesgulken ana is parcacigi ne yapiyor gormek icin)
const slowEngine = (ms) => engineModule(`slow${ms}`, `import { simulateBattle as real } from ${JSON.stringify(REAL)};
export function simulateBattle(input) { const end = Date.now() + ${ms}; while (Date.now() < end); return real(input); }\n`);
const LOOP = engineModule('loop', 'export function simulateBattle() { for (;;) {} }\n');
const EXIT = engineModule('exit', 'export function simulateBattle() { process.exit(7); }\n');
const THROW = engineModule('throw', "export function simulateBattle() { throw new Error('motor bozuk'); }\n");
const HOG = engineModule('hog', 'export function simulateBattle() { const a = []; for (;;) a.push(new Array(1e5).fill(1)); }\n');
const NOFN = engineModule('nofn', 'export const x = 1;\n');

// prepare'in onPhase('compute') bildirimi: motor girdisi kurulup isci baslarken gelir. Sabit bekleme yerine bu olay
// beklenir (plan 19).
function hesapAsamasi() {
  let resolve;
  const started = new Promise((r) => { resolve = r; });
  return { started, onPhase: (phase) => { if (phase === 'compute') resolve(); } };
}

// ---------------------------------------------------------------- oturum

const terrainRec = () => ({
  available: true, distanceKm: 5, elevA: 120, elevB: 340, slopeDeg: 2.3, losClear: false, losPartial: true, losShare: 0.7,
  ruggedA: 0.4, ruggedB: 0.2, urbanA: true, urbanB: false, waterA: false, waterB: false,
});
const pairTerrain = async () => terrainRec();
// realtime.js terrainForBattle'in esi (anahtar "<A ogesi>|<B ogesi>")
async function terrainFor({ a, b }, fn) {
  const out = {};
  for (const x of a) {
    for (const y of b) {
      out[`${x.id}|${y.id}`] = await fn({ lat: x.geometry.coordinates[1], lng: x.geometry.coordinates[0] },
        { lat: y.geometry.coordinates[1], lng: y.geometry.coordinates[0] });
    }
  }
  return out;
}

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'İşçi', admin });
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const layer = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey', color: '#2563eb' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Güney', color: '#c2410c' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const tank = run('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).data.unitType;
  const inf = run('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const art = run('unitType:create', { unitType: { name: 'Obüs', category: 'artillery', rangeKm: 30 } }).data.unitType;
  const mk = (extra) => run('item:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(), ...extra } }).data.item;
  const armyA = mk({ title: 'A', factionId: fa.id, forces: [{ typeId: tank.id, count: 60 }, { typeId: inf.id, count: 900 }] });
  const armyB = mk({ title: 'B', factionId: fb.id, forces: [{ typeId: inf.id, count: 1200 }], geometry: pt(35.55, 33.88) });
  const guns = mk({ title: 'Toplar', factionId: fa.id, forces: [{ typeId: art.id, count: 24 }], geometry: pt(35.4, 33.95) });
  const op = (extra = {}) => ({ kind: 'battle:simulate', sideA: [armyA.id], sideB: [armyB.id], rounds: 6, ...extra });
  return { s, admin, run, layer, fa, fb, tank, inf, art, mk, armyA, armyB, guns, op };
}

const realWar = (extra = {}) => ({ simulateBattle, pairTerrain, ...extra });
const changed = (e) => e instanceof OpError && /Harita değişti/.test(e.message) && /map changed/.test(e.messageEn);
const busyErr = (e) => e instanceof OpError && /hesaplanıyor/.test(e.message) && /being calculated/.test(e.messageEn);

// ---------------------------------------------------------------- readyReport

test('readyReport: ayni girdi hazir raporu verir, anahtar sirasi onemsiz, farkli girdi iki dilli red', () => {
  const input = { sides: [{ key: 'A', units: [{ itemId: 'i1', lat: 1, lng: 2 }] }], seed: 5 };
  const report = { id: 'b1', notes: [] };
  const sim = readyReport(input, report);
  assert.equal(sim({ seed: 5, sides: [{ units: [{ lng: 2, lat: 1, itemId: 'i1' }], key: 'A' }] }), report, 'ilk cagri raporun kendisi');
  const again = sim(structuredClone(input));
  assert.deepEqual(again, report);
  assert.notEqual(again, report, 'ikinci cagri kopya (storeReport raporu yerinde degistirir)');
  assert.throws(() => sim({ ...input, seed: 6 }), changed);
  assert.throws(() => sim({ ...input, sides: [{ key: 'A', units: [{ itemId: 'i1', lat: 1.0001, lng: 2 }] }] }), changed);
  assert.equal(stableJson({ b: 1, a: [1, { d: undefined, c: 2 }] }), '{"a":[1,{"c":2}],"b":1}');
});

// ---------------------------------------------------------------- isci ve dogrudan motor

test('isci: sonuc dogrudan simulateBattle ile birebir ayni (catisma ve uzaktan vurus)', async () => {
  const { s, op, guns, armyB } = setup();
  const bop = op({ seed: 777, rounds: 8 });
  const bsides = battleSides(s, bop);
  const binput = battleInput(s, bop, bsides, { terrain: await terrainFor(bsides, pairTerrain) });
  assert.deepStrictEqual(await runInWorker(binput), simulateBattle(binput));

  const sop = { kind: 'battle:strike', shooters: [guns.id], target: armyB.id, salvos: 2, seed: 99 };
  const ssides = strikeSides(s, sop);
  const sinput = strikeInput(s, sop, ssides, { terrain: await terrainFor(ssides, pairTerrain) });
  assert.deepStrictEqual(await runInWorker(sinput), simulateBattle(sinput));
});

test('prepare + applyOp: gercek motor isciye gider, tohum op\'a yazilir, saklanan rapor dogrudan motorla ayni', async () => {
  const { s, admin, op } = setup();
  const runner = createWarRunner();
  const phases = [];
  const o = op();
  assert.equal('seed' in o, false);
  const ctx = {};
  await runner.prepare({ s, sid: 'oturum1', op: o, ctx, war: () => Promise.resolve(realWar()), terrainForBattle: terrainFor, onPhase: (p) => phases.push(p) });
  assert.deepEqual(phases, ['compute']);
  assert.ok(Number.isInteger(o.seed) && o.seed >= 0, 'tohum sabitlendi');
  assert.notEqual(ctx.simulate, simulateBattle, 'handler isci sonucunu kullanir');
  assert.equal(Object.keys(ctx.terrain).length, 1);
  // Handler'in kuracagi girdi (taze durum, ayni op ve ctx) dogrudan motora verilince ayni rapor
  const direct = simulateBattle(battleInput(s, o, battleSides(s, o), ctx));
  const res = applyOp(s, admin, o, ctx);
  const stored = res.data.battle;
  assert.equal(stored.seed, direct.seed);
  assert.deepEqual(stored.sides, direct.sides);
  assert.deepEqual(stored.summary, direct.summary);
  assert.deepEqual(stored.replay, direct.replay);
  assert.equal(s.battles.length, 1);
  assert.equal(runner.isBusy('oturum1'), false);
});

test('uzaktan vurus: isciden gelen rapor saklanir', async () => {
  const { s, admin, guns, armyB } = setup();
  const runner = createWarRunner();
  const o = { kind: 'battle:strike', shooters: [guns.id], target: armyB.id, salvos: 2 };
  const ctx = {};
  await runner.prepare({ s, sid: 'v', op: o, ctx, war: realWar(), terrainForBattle: terrainFor });
  const direct = simulateBattle(strikeInput(s, o, strikeSides(s, o), ctx));
  const res = applyOp(s, admin, o, ctx);
  assert.equal(res.data.battle.strike.target, armyB.id);
  assert.deepEqual(res.data.battle.sides, direct.sides);
});

test('harita degisti: hesap surerken oge tasinirsa handler iki dilli reddeder, durum degismez', async () => {
  const { s, admin, run, op, armyB } = setup();
  const runner = createWarRunner();
  const o = op({ seed: 3 });
  const ctx = {};
  const computing = hesapAsamasi();
  const pending = runner.prepare({ s, sid: 'x', op: o, ctx, war: realWar({ worker: slowEngine(400) }), terrainForBattle: terrainFor, onPhase: computing.onPhase });
  // Isci calisirken ana is parcacigi baska op isler: motor girdisi kurulup isci basladiktan sonra (plan 19)
  await computing.started;
  assert.equal(runner.isBusy('x'), true);
  run('item:update', { id: armyB.id, patch: { geometry: pt(35.56, 33.88) } });
  await pending;
  const before = s.battles.length;
  const rev = s.rev;
  assert.throws(() => applyOp(s, admin, o, ctx), changed);
  assert.equal(s.battles.length, before);
  assert.equal(s.rev, rev);

  // Birlik sayisi ya da denge degisince de red
  const o2 = op({ seed: 4 });
  const ctx2 = {};
  await runner.prepare({ s, sid: 'x', op: o2, ctx: ctx2, war: realWar(), terrainForBattle: terrainFor });
  s.balance = { ...(s.balance || {}), lossRate: 1.7 };
  assert.throws(() => applyOp(s, admin, o2, ctx2), changed);
});

test('oturum basina tek hesap: ikinci istek iki dilli "hesaplaniyor", baska oturum etkilenmez', async () => {
  const { s, op } = setup();
  const other = setup();
  const runner = createWarRunner();
  const war = realWar({ worker: slowEngine(300) });
  const first = runner.prepare({ s, sid: 'A', op: op({ seed: 1 }), ctx: {}, war, terrainForBattle: terrainFor });
  await assert.rejects(runner.prepare({ s, sid: 'A', op: op({ seed: 2 }), ctx: {}, war, terrainForBattle: terrainFor }), busyErr);
  const otherCtx = {};
  await Promise.all([first, runner.prepare({ s: other.s, sid: 'B', op: other.op({ seed: 2 }), ctx: otherCtx, war, terrainForBattle: terrainFor })]);
  assert.equal(typeof otherCtx.simulate, 'function');
  // Bitince yine hesaplanir; gecersiz istek mesgul kilidini almaz
  await assert.rejects(runner.prepare({ s, sid: 'A', op: op({ sideB: [] }), ctx: {}, war, terrainForBattle: terrainFor }), /en az bir/);
  await runner.prepare({ s, sid: 'A', op: op({ seed: 3 }), ctx: {}, war: realWar(), terrainForBattle: terrainFor });
  assert.equal(runner.isBusy('A'), false);
});

test('zaman asimi: isci durdurulur, iki dilli hata, sonraki hesap yeni isciyle calisir', async () => {
  const { s, op } = setup();
  const runner = createWarRunner({ timeoutMs: 400 });
  assert.equal(WAR_WORKER_TIMEOUT_MS, 120000);
  const t0 = Date.now();
  await assert.rejects(
    runner.prepare({ s, sid: 'z', op: op({ seed: 1 }), ctx: {}, war: realWar({ worker: LOOP }), terrainForBattle: terrainFor }),
    (e) => e instanceof OpError && /saniyeyi aştı/.test(e.message) && /took longer/.test(e.messageEn),
  );
  assert.ok(Date.now() - t0 < 5000);
  assert.equal(runner.isBusy('z'), false, 'kilit birakildi');
  const ctx = {};
  await runner.prepare({ s, sid: 'z', op: op({ seed: 1 }), ctx, war: realWar(), terrainForBattle: terrainFor });
  assert.equal(typeof ctx.simulate, 'function');
});

test('cokme: isci kapanir ya da bellegi tasar ya da motor hata verir; iki dilli hata, sunucu ayakta, sonraki hesap calisir', async () => {
  const { s, op } = setup();
  const sides = battleSides(s, op({ seed: 1 }));
  const input = battleInput(s, op({ seed: 1 }), sides, {});
  const crashed = (e) => e instanceof OpError && /çöktü/.test(e.message) && /crashed/.test(e.messageEn);
  const failed = (e) => e instanceof OpError && /hesaplayamadı/.test(e.message) && /could not calculate/.test(e.messageEn);
  await assert.rejects(runInWorker(input, { engineUrl: EXIT }), crashed);
  await assert.rejects(runInWorker(input, { engineUrl: HOG, heapMb: 32, timeoutMs: 20000 }), crashed);
  await assert.rejects(runInWorker(input, { engineUrl: THROW }), failed);
  await assert.rejects(runInWorker(input, { engineUrl: NOFN }), failed);
  await assert.rejects(runInWorker(input, { engineUrl: pathToFileURL(path.join(TMP, 'yok.mjs')).href }), failed);
  assert.deepStrictEqual(await runInWorker(input), simulateBattle(input), 'ayni surecte sonraki hesap');
});

test('sahte motor isciyi atlar (startServer({ war }) bugunku gibi); worker:false gercek motoru da ana is parcaciginda tutar', async () => {
  const { s, op } = setup();
  const runner = createWarRunner();
  const fake = () => ({});
  const o = op();
  const ctx = {};
  await runner.prepare({ s, sid: 'f', op: o, ctx, war: { simulateBattle: fake, pairTerrain }, terrainForBattle: terrainFor });
  assert.equal(ctx.simulate, fake);
  assert.equal('seed' in o, false, 'sahte yolda op degismez');
  assert.equal(Object.keys(ctx.terrain).length, 1);
  const ctx2 = {};
  await runner.prepare({ s, sid: 'f', op: op(), ctx: ctx2, war: realWar({ worker: false }), terrainForBattle: terrainFor });
  assert.equal(ctx2.simulate, simulateBattle);
  // pairTerrain yoksa arazi yok
  const ctx3 = {};
  await runner.prepare({ s, sid: 'f', op: op(), ctx: ctx3, war: { simulateBattle: fake }, terrainForBattle: terrainFor });
  assert.equal(ctx3.terrain, undefined);
});

test('motor yuklenemezse ctx.simulate bos kalir (handler "Savas motoru kullanilamiyor" der)', async () => {
  const { s, admin, op } = setup();
  const runner = createWarRunner();
  const ctx = {};
  const orig = console.error;
  console.error = () => {};
  try {
    await runner.prepare({ s, sid: 'n', op: op(), ctx, war: () => Promise.reject(new Error('yok')), terrainForBattle: terrainFor });
  } finally { console.error = orig; }
  assert.equal(ctx.simulate, undefined);
  assert.throws(() => applyOp(s, admin, op(), ctx), (e) => /kullanılamıyor/.test(e.message) && /not available/.test(e.messageEn));
  assert.equal(runner.isBusy('n'), false);
});

test('close(): suren hesap durdurulur, bekleyen istek iki dilli hatayla doner', async () => {
  const { s, op } = setup();
  const runner = createWarRunner();
  const computing = hesapAsamasi();
  const pending = runner.prepare({ s, sid: 'c', op: op({ seed: 1 }), ctx: {}, war: realWar({ worker: LOOP }), terrainForBattle: terrainFor, onPhase: computing.onPhase });
  await computing.started;
  runner.close();
  await assert.rejects(pending, (e) => e instanceof OpError && /kapanıyor/.test(e.message) && /shutting down/.test(e.messageEn));
  assert.equal(runner.isBusy('c'), false);
});

test('istemci: dugme "Arazi inceleniyor…" sonra "Hesaplanıyor…" der (battle:phase), dinleme birakilir', () => {
  const src = fs.readFileSync(new URL('../../public/js/battle.js', import.meta.url), 'utf8');
  assert.match(src, /t\('Hesaplanıyor…', 'Calculating…'\)/);
  assert.match(src, /store\.on\('battle:phase'/);
  assert.equal((src.match(/const stopLabel = busyLabel\(simBtn\);/g) || []).length, 2, 'catisma ve uzaktan vurus pencereleri');
  assert.equal((src.match(/finally \{\s*stopLabel\(\);\s*\}/g) || []).length, 2);
  assert.equal((src.match(/'Arazi inceleniyor…'/g) || []).length, 1, 'arazi metni tek yerde (busyLabel)');
});

test('istemci yaniti sunucunun en uzun yolundan uzun bekler (v24: hesap tavani 120 sn)', () => {
  const src = fs.readFileSync(new URL('../../public/js/battle.js', import.meta.url), 'utf8');
  const wait = Number((/const BATTLE_WAIT_MS = (\d+);/.exec(src) || [])[1]);
  const longest = ADVANCE_PATH_WAIT_MS + TERRAIN_WAIT_MS + WAR_WORKER_TIMEOUT_MS;
  assert.ok(wait >= longest + 10000, `istemci ${wait} ms, sunucu en cok ${longest} ms`);
  assert.equal((src.match(/timeoutMs: BATTLE_WAIT_MS/g) || []).length, 2, 'catisma ve uzaktan vurus');
  assert.equal(/op\('battle:(simulate|strike)'[^)]*timeoutMs: \d/.test(src), false);
});

// ---------------------------------------------------------------- olcum: en buyuk izinli catisma

function biggest() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Büyük', admin });
  const run = (kind, payload = {}) => applyOp(s, admin, { kind, ...payload });
  const layer = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey', color: '#2563eb' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Güney', color: '#c2410c' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  // 60 satir (LIMITS.forceLines), butun kategoriler, buyuk sayilar, 20 adim (BATTLE_ROUNDS_MAX)
  const types = Array.from({ length: 60 }, (_, i) => run('unitType:create', {
    unitType: { name: `Tür ${i}`, category: UNIT_CATEGORIES[i % UNIT_CATEGORIES.length].key },
  }).data.unitType);
  const mk = (f, k, side) => run('item:create', { item: {
    type: 'marker', layerId: layer.id, title: `${side}${k}`, factionId: f.id,
    geometry: pt(35.5 + (side === 'B' ? 0.05 : 0) + k * 0.001, 33.9 + k * 0.001),
    forces: types.map((ty, i) => ({ typeId: ty.id, count: 1000000 + i * 1000 })),
  } }).data.item;
  const A = [];
  const B = [];
  for (let k = 0; k < BATTLE_ITEMS_LEGACY; k++) { // SPEC-v25 11.10: en buyuk olcum 40 x 60 satirda kalir (120 ogede satir tavani 1800)
    A.push(mk(fa, k, 'A'));
    B.push(mk(fb, k, 'B'));
  }
  return { s, admin, op: { kind: 'battle:simulate', sideA: A.map((x) => x.id), sideB: B.map((x) => x.id), rounds: 20, seed: 20261108 } };
}

test('olcum: en buyuk izinli catismada olay dongusu serbest, sonuc dogrudan simulateBattle ile birebir ayni', { timeout: 240000 }, async (t) => {
  const { s, admin, op } = biggest();
  // Olcum sureyi degil olay dongusunu sinar: yanlar en buyuk, adim 4 (isci saniyelerce mesgul kalsin yeter, kosu kisa kalsin).
  // v24 hizlandirmasindan sonra 20 adimin tamami bu makinede yuk altinda ~25 sn (oncesi ~235 sn; docs/denetim/v24-2026-11-24/hiz.md)
  op.rounds = 4;
  const runner = createWarRunner();
  const ctx = {};
  const STEP = 10;
  let last = performance.now();
  let maxLag = 0;
  let ticks = 0;
  const iv = setInterval(() => {
    const now = performance.now();
    maxLag = Math.max(maxLag, now - last - STEP);
    last = now;
    ticks++;
  }, STEP);
  const t0 = performance.now();
  try {
    await runner.prepare({ s, sid: 'buyuk', op, ctx, war: realWar(), terrainForBattle: terrainFor });
  } finally {
    clearInterval(iv);
  }
  const workerMs = performance.now() - t0;
  const fresh = battleInput(s, op, battleSides(s, op), ctx);
  const fromWorker = ctx.simulate(fresh);
  const t1 = performance.now();
  const direct = simulateBattle(fresh);
  const directMs = performance.now() - t1;
  t.diagnostic(`isci ${Math.round(workerMs)} ms, ${ticks} tik, en buyuk setInterval sapmasi ${Math.round(maxLag)} ms; dogrudan motor ${Math.round(directMs)} ms (ana is parcacigi bu sure kilitli)`);
  assert.deepStrictEqual(fromWorker, direct, 'isci ve dogrudan motor birebir ayni');
  // Motor ana is parcaciginda kossaydi sapma hesabin suresi kadar, tik 1-2 olurdu. Sinir sureye orantili: paralel test dosyalari
  // CPU'yu paylasirken isletim sisteminin gecikmesi testi dusurmesin
  const limit = Math.max(250, workerMs / 4);
  assert.ok(maxLag < limit, `olay dongusu serbest kalmali (sapma ${Math.round(maxLag)} ms, sinir ${Math.round(limit)} ms)`);
  assert.ok(ticks > workerMs / STEP / 10, `zamanlayici hesap boyunca calisti (${ticks} tik)`);
  const res = applyOp(s, admin, op, ctx);
  assert.equal(res.data.battle.sides.length, 2);
});
