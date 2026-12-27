// SPEC-v11 "ilerleme" kolu: temasa ilerleme (karar 1-4) ve savas konum/cografya duzeltmeleri (savas.md S-1...S-10).
// Kurgusal Model BM kriz oyunu: birlik kartlari oyun puanidir, gercek dunya silah verisi yoktur.
// Bolumler: saf plan (shared/advance.js), arazi (server/terrain.js pathWater, S-7, waterKm), motor notlari (S-2, S-8, S-9,
// S-10), sunucu (battle:simulate { advance }, battle:apply, isci yolu), animasyon (fxTimeline / fxView), canli sunucuda
// delege gorunurlugu, istemci kaynak denetimi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { io as ioc } from 'socket.io-client';
import {
  planAdvance, pointShortOf, pathSamples, waterRun, waterBlocks, classifyUnit, nearestOpposingKm, silentAt,
  advanceOutlook, advanceNotes, seaNotes,
  ADVANCE_MIN_KM, ADVANCE_MAX_KM, ADVANCE_MARGIN_KM, ADVANCE_WATER_KM, ADVANCE_WATER_APPROX_KM, ADVANCE_CONTACT_KM,
} from '../../shared/advance.js';
import { haversineKm } from '../../shared/strike.js';
import { simulateBattle, CONTACT_KM } from '../../shared/combat.js';
import { simulateBattle as oldSimulate } from '../fixtures/engine-2026-11-09/combat.js';
import { defaultScores } from '../../shared/units.js';
import { fxTimeline, fxView, fxRoundMs, FX_MARCH_MS } from '../../shared/battlefx.js';
import { normalizeBattle } from '../../shared/schema.js';
import { createTerrain, PATH_ZOOM } from '../../server/terrain.js';
import { applyOp, newSessionData, makeProfile, battleSides, battleInput, OpError } from '../../server/ops.js';
import { createWarRunner, checkAdvancePaths } from '../../server/war-runner.js';
import { terrainForBattle } from '../../server/realtime.js';
import { startServer } from '../../server/index.js';
import { bariyer } from '../yardimcilar/bekle.js';
import { v45Rules } from '../yardimcilar/eski-denge.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const KM = 111.19; // ekvatorda bir derece (km)
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

const card = (id, category, over = {}) => ({
  id, name: id, category, scores: defaultScores(category), multiplier: 1, rangeKm: null, targets: null, ...over,
});
const TYPES = [
  card('inf', 'infantry'), card('tank', 'tank'), card('how', 'artillery'), card('mortar', 'mortar'), card('ship', 'warship'),
  card('jet', 'fighter'), card('sam', 'sam'), card('hq', 'hq'),
];
const lines = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
// Ekvator uzerinde, dogu yonunde km kadar otede bir birim (north: kuzeye kayma, km)
const unit = (itemId, km, spec, extra = {}) => ({
  itemId, title: itemId, factionId: `f${itemId[0]}`, lat: (extra.north || 0) / KM, lng: km / KM, lines: lines(spec),
  ...(extra.fort ? { fort: extra.fort } : {}),
});
const sidesOf = (a, b, postureA = 'attack', postureB = 'defend') => [{ key: 'A', posture: postureA, units: a }, { key: 'B', posture: postureB, units: b }];
const plan = (a, b, opts = {}) => planAdvance({ sides: sidesOf(a, b, opts.postureA, opts.postureB), unitTypes: TYPES, blocked: opts.blocked, maxKm: opts.maxKm });
const gapOf = (p, id, other) => haversineKm(p.positions.get(id), p.positions.get(other));
const decimals = (v) => (String(v).split('.')[1] || '').length;

// ---------------------------------------------------------------- saf plan

test('plan: 25 km uzaktaki piyade 24 km ilerler, tam menzilde durur; ayni girdi ayni plan; koordinat 6 hane', () => {
  const p = plan([unit('a1', 0, { inf: 1000, tank: 30 })], [unit('b1', 25, { inf: 1000 })]);
  assert.equal(p.moves.length, 1);
  const m = p.moves[0];
  assert.equal(m.itemId, 'a1');
  assert.equal(m.targetId, 'b1');
  assert.ok(Math.abs(m.km - 24) < 0.1, `yol ${m.km}`);
  const gap = gapOf(p, 'a1', 'b1');
  // Hedef mesafe en kisa dogrudan menzil (piyade 1 km); ikon o menzilin icinde, en cok pay kadar iceride durur
  assert.ok(gap <= 1 && gap >= 1 - ADVANCE_MARGIN_KM - 0.001, `kalan ${gap}`);
  assert.ok(decimals(m.to.lat) <= 6 && decimals(m.to.lng) <= 6, 'koordinat 6 haneye yuvarlanir');
  assert.deepEqual(p.positions.get('b1'), { lat: 0, lng: 25 / KM }, 'savunan yerinde');
  assert.equal(p.stayed.length, 0);
  assert.equal(p.attacking, true);
  const again = plan([unit('a1', 0, { inf: 1000, tank: 30 })], [unit('b1', 25, { inf: 1000 })]);
  assert.deepEqual(again.moves, p.moves, 'belirlenimci');
});

test('plan: yalniz tank varsa hedef mesafe 3 km; en kisa menzil 0,5 km altina inmez', () => {
  const tanks = plan([unit('a1', 0, { tank: 30 })], [unit('b1', 40, { tank: 30 })]);
  const g = gapOf(tanks, 'a1', 'b1');
  assert.ok(g <= 3 && g > 2.9, `tank ${g}`);
  const knife = [card('knife', 'infantry', { rangeKm: 0.1 })];
  const p = planAdvance({ sides: sidesOf([unit('a1', 0, { knife: 50 })], [unit('b1', 20, { knife: 50 })]), unitTypes: knife });
  const near = haversineKm(p.positions.get('a1'), p.positions.get('b1'));
  assert.ok(near <= ADVANCE_MIN_KM && near > ADVANCE_MIN_KM - 0.03, `en az mesafe ${near}`);
});

test('plan: zaten menzildeki ikon oynamaz; menzil ile temas mesafesi arasindaki ikon ilerler', () => {
  const close = plan([unit('a1', 0, { inf: 500 })], [unit('b1', 0.8, { inf: 500 })]);
  assert.equal(close.moves.length, 0);
  const mid = plan([unit('a1', 0, { inf: 500 })], [unit('b1', 10, { inf: 500 })]);
  assert.equal(mid.moves.length, 1, '10 km temas mesafesinde ama tam menzilde degil');
  assert.ok(gapOf(mid, 'a1', 'b1') <= 1);
});

test('plan: yalniz Taarruzdaki kuvvet ilerler; iki Taarruz ortada bulusur; hic Taarruz yoksa plan bos', () => {
  const b = plan([unit('a1', 0, { inf: 500 })], [unit('b1', 60, { inf: 500 })], { postureA: 'defend', postureB: 'attack' });
  assert.deepEqual(b.moves.map((m) => m.itemId), ['b1']);
  const both = plan([unit('a1', 0, { inf: 500 })], [unit('b1', 60, { inf: 500 })], { postureA: 'attack', postureB: 'attack' });
  assert.equal(both.moves.length, 2);
  for (const m of both.moves) assert.ok(Math.abs(m.km - 29.5) < 0.1, `${m.itemId} ${m.km}`);
  assert.ok(gapOf(both, 'a1', 'b1') <= 1);
  for (const [pa, pb] of [['defend', 'defend'], ['defend', 'dug_in'], ['dug_in', 'dug_in']]) {
    const none = plan([unit('a1', 0, { inf: 500 })], [unit('b1', 60, { inf: 500 })], { postureA: pa, postureB: pb });
    assert.equal(none.moves.length, 0);
    assert.equal(none.stayed.length, 0);
    assert.equal(none.attacking, false);
  }
});

test('plan: tahkimatli ikon kalir (stayed fort), oteki ilerler; tahkimat capayi baskasina birakir', () => {
  const p = plan([unit('a1', 0, { inf: 500 }, { fort: 'trench' }), unit('a2', -10, { inf: 500 })], [unit('b1', 35, { inf: 500 })]);
  assert.deepEqual(p.moves.map((m) => m.itemId), ['a2']);
  assert.equal(p.stayed.length, 1);
  assert.equal(p.stayed[0].itemId, 'a1');
  assert.equal(p.stayed[0].reason, 'fort');
  assert.ok(gapOf(p, 'a2', 'b1') <= 1);
  assert.deepEqual(p.positions.get('a1'), { lat: 0, lng: 0 });
  // Zaten menzildeki tahkimatli ikon icin neden yazilmaz (ilerlemesi gerekmiyordu)
  const near = plan([unit('a1', 0, { inf: 500 }, { fort: 'network' })], [unit('b1', 0.5, { inf: 500 })]);
  assert.equal(near.stayed.length, 0);
});

test('plan: gemi satiri olan ikon, yalniz ucak, hava savunma ve karargah ikonu oynamaz', () => {
  const fixed = [
    unit('a1', 0, { ship: 4, inf: 200 }), unit('a2', 0, { jet: 12 }, { north: 5 }), unit('a3', 0, { sam: 6 }, { north: 10 }),
    unit('a4', 0, { hq: 1 }, { north: 15 }),
  ];
  const p = plan(fixed, [unit('b1', 80, { inf: 500 })]);
  assert.equal(p.moves.length, 0);
  // Inceleme M-6: gemi satiri yuzunden sabit kalan dogrudan atisli ikon nedeniyle yazilir; ucak, hava savunma, karargah yazilmaz
  assert.deepEqual(p.stayed.map((x) => [x.itemId, x.reason]), [['a1', 'ship']]);
  const types = new Map(TYPES.map((u) => [u.id, u]));
  assert.equal(classifyUnit(fixed[0], types).kind, 'fixed');
  assert.equal(classifyUnit(fixed[1], types).kind, 'fixed');
  assert.equal(classifyUnit(unit('x', 0, { inf: 1, how: 1 }), types).kind, 'manoeuvre');
  assert.equal(classifyUnit(unit('x', 0, { how: 1, mortar: 2 }), types).kind, 'support');
  assert.equal(classifyUnit(unit('x', 0, { how: 1, mortar: 2 }), types).indirect, 7, 'en kisa dolayli menzil');
  assert.equal(classifyUnit(unit('x', 0, { inf: 0, how: 3 }), types).kind, 'support', 'sayisi 0 satir sayilmaz');
});

test('plan: destek ikonu menzili yetiyorsa kalir, yetmiyorsa en kisa dolayli menzilinin yuzde 90\'ina gelir', () => {
  const stays = plan([unit('a1', 0, { how: 12 })], [unit('b1', 28, { inf: 500 })]);
  assert.equal(stays.moves.length, 0, 'obus 30 km, hedef 28 km');
  const comes = plan([unit('a1', 0, { how: 12 })], [unit('b1', 120, { inf: 500 })]);
  assert.equal(comes.moves.length, 1);
  assert.ok(Math.abs(gapOf(comes, 'a1', 'b1') - 27) < 0.05, `kalan ${gapOf(comes, 'a1', 'b1')}`);
  // Manevra ikonu ilerleyince topcu yeni yerdeki hedefe gore degil, karsi ikonlara gore yaklasir
  const mixed = plan([unit('a1', 0, { inf: 500 }), unit('a2', -40, { how: 12, mortar: 20 })], [unit('b1', 50, { inf: 500 })]);
  assert.deepEqual(mixed.moves.map((m) => m.itemId).sort(), ['a1', 'a2']);
  assert.ok(Math.abs(gapOf(mixed, 'a2', 'b1') - 6.3) < 0.05, 'havan 7 km: yuzde 90');
  // Savunmadaki kuvvetin topcusu yerinde kalir
  const defend = plan([unit('a1', 0, { inf: 500 })], [unit('b1', 60, { inf: 500 }), unit('b2', 200, { how: 12 })]);
  assert.deepEqual(defend.moves.map((m) => m.itemId), ['a1']);
});

test('plan: cok ikon; her capa bir ikon alir, ayni capaya gelenler yay dizilir ve hepsi tam menzilde', () => {
  const a = [unit('a1', 0, { inf: 500 }), unit('a2', -5, { inf: 500 }, { north: 8 }), unit('a3', -9, { inf: 500 }, { north: -6 })];
  const b = [unit('b1', 30, { inf: 500 }), unit('b2', 32, { inf: 500 }, { north: 20 })];
  const p = plan(a, b);
  assert.equal(p.moves.length, 3);
  const targets = new Set(p.moves.map((m) => m.targetId));
  assert.deepEqual([...targets].sort(), ['b1', 'b2'], 'iki capa da ikon aldi');
  for (const m of p.moves) assert.ok(haversineKm(m.to, p.positions.get(m.targetId)) <= 1 + 1e-9, `${m.itemId} tam menzilde`);
  // Sekiz ikon tek hedefe: hepsi capaya ayni uzaklikta, birbirinden ayri noktalarda
  const eight = Array.from({ length: 8 }, (_, i) => unit(`a${i}`, -i, { inf: 300 }, { north: i * 2 }));
  const one = plan(eight, [unit('b1', 30, { inf: 2000 })]);
  assert.equal(one.moves.length, 8);
  const spots = one.moves.map((m) => m.to);
  for (const s of spots) {
    const g = haversineKm(s, one.positions.get('b1'));
    assert.ok(g <= 1 && g > 0.95, `capaya ${g}`);
  }
  for (let i = 0; i < spots.length; i++) {
    for (let j = i + 1; j < spots.length; j++) assert.ok(haversineKm(spots[i], spots[j]) >= 0.45, `yuva ${i}/${j} ayri`);
  }
  // Kirk ikon tek hedefe: ust uste binen yuva yok
  const forty = Array.from({ length: 40 }, (_, i) => unit(`a${String(i).padStart(2, '0')}`, -i * 0.5, { inf: 100 }, { north: i }));
  const crowd = plan(forty, [unit('b1', 30, { inf: 5000 })]);
  assert.equal(crowd.moves.length, 40);
  const keys = new Set(crowd.moves.map((m) => `${m.to.lat},${m.to.lng}`));
  assert.equal(keys.size, 40, 'her ikon kendi noktasinda');
});

test('plan: 300 km siniri (stayed far, km ile); sinir parametreyle degisir', () => {
  const p = plan([unit('a1', 0, { inf: 500 })], [unit('b1', 430, { inf: 500 })]);
  assert.equal(p.moves.length, 0);
  assert.equal(p.stayed[0].reason, 'far');
  assert.equal(p.stayed[0].km, 430, 'km yukari yuvarlanir (inceleme M-6)');
  assert.equal(ADVANCE_MAX_KM, 300);
  const wide = plan([unit('a1', 0, { inf: 500 })], [unit('b1', 430, { inf: 500 })], { maxKm: 500 });
  assert.equal(wide.moves.length, 1);
});

test('plan: deniz engeli bildirilen ikon ilerlemez (stayed water), capa baskasina kalir', () => {
  const blocked = new Map([['a1', { waterKm: 11.5, endWater: false }]]);
  const p = plan([unit('a1', 0, { inf: 500 }), unit('a2', -20, { inf: 500 })], [unit('b1', 30, { inf: 500 })], { blocked });
  assert.deepEqual(p.moves.map((m) => m.itemId), ['a2']);
  const st = p.stayed.find((x) => x.itemId === 'a1');
  assert.equal(st.reason, 'water');
  assert.equal(st.waterKm, 11.5);
  // Nesne ve Set bicimi de kabul edilir (ctx duz JSON tasir)
  assert.equal(plan([unit('a1', 0, { inf: 5 })], [unit('b1', 30, { inf: 5 })], { blocked: { a1: { approx: true, waterKm: 9 } } }).stayed[0].approx, true);
  assert.equal(plan([unit('a1', 0, { inf: 5 })], [unit('b1', 30, { inf: 5 })], { blocked: new Set(['a1']) }).moves.length, 0);
  assert.equal(plan([unit('a1', 0, { inf: 5 })], [unit('b1', 30, { inf: 5 })], { blocked: { a1: { unchecked: true } } }).stayed[0].reason, 'unchecked');
});

test('plan: 180. meridyen ve dunya kopyasi; kisa yoldan gider, kendi kopyasinda kalir', () => {
  const a = { itemId: 'a1', lat: 10, lng: 179.9, lines: lines({ inf: 100 }) };
  const b = { itemId: 'b1', lat: 10, lng: -179.9, lines: lines({ inf: 100 }) };
  const p = planAdvance({ sides: sidesOf([a], [b]), unitTypes: TYPES });
  assert.equal(p.moves.length, 1);
  assert.ok(p.moves[0].km < 25, `kisa yol ${p.moves[0].km}`);
  assert.ok(p.moves[0].to.lng > 179.9 && p.moves[0].to.lng < 181, `kendi kopyasinda ${p.moves[0].to.lng}`);
  assert.ok(haversineKm(p.moves[0].to, b) <= 1);
  // 360 derece kaymis kopya: ikon kendi kopyasinda kalir
  const far = { itemId: 'a1', lat: 0, lng: 360, lines: lines({ inf: 100 }) };
  const q = planAdvance({ sides: sidesOf([far], [unit('b1', 25, { inf: 100 })]), unitTypes: TYPES });
  assert.ok(q.moves[0].to.lng > 360 && q.moves[0].to.lng < 360.3, `${q.moves[0].to.lng}`);
  const s = pointShortOf({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, 10);
  assert.ok(Math.abs(haversineKm(s, { lat: 0, lng: 1 }) - 10) < 0.001);
  assert.deepEqual(pointShortOf({ lat: 0, lng: 0 }, { lat: 0, lng: 0.01 }, 10), { lat: 0, lng: 0 }, 'zaten yakin');
});

test('plan: capa secimi; manevra yoksa destek, o da yoksa denizde olmayan ikon', () => {
  const guns = plan([unit('a1', 0, { inf: 500 })], [unit('b1', 60, { how: 12 })]);
  assert.equal(guns.moves[0].targetId, 'b1');
  assert.ok(gapOf(guns, 'a1', 'b1') <= 1);
  const base = plan([unit('a1', 0, { tank: 50 })], [unit('b1', 60, { jet: 12, sam: 4 })]);
  assert.equal(base.moves.length, 1, 'ucak ussune de yaklasilir');
  assert.ok(gapOf(base, 'a1', 'b1') <= 3);
  const fleet = plan([unit('a1', 0, { tank: 50 })], [unit('b1', 60, { ship: 5 })]);
  assert.equal(fleet.moves.length, 0, 'yalniz gemi varsa kara ikonu yaklasmaz');
});

test('plan: bozuk girdi cokmez; konumsuz birim atlanir', () => {
  assert.deepEqual(planAdvance().moves, []);
  assert.deepEqual(planAdvance({ sides: null }).moves, []);
  const p = planAdvance({ sides: sidesOf([{ itemId: 'a1', lat: NaN, lng: 0, lines: lines({ inf: 5 }) }], [unit('b1', 30, { inf: 5 })]), unitTypes: TYPES });
  assert.equal(p.moves.length, 0);
});

test('pencere yardimcilari: en yakin karsi ikon, sessiz kalacak ikon, su olcusu', () => {
  assert.equal(nearestOpposingKm(unit('a', 0, {}), []), null);
  const km = nearestOpposingKm(unit('a', 0, {}), [unit('b', 25, {}), unit('c', 12, {})]);
  assert.ok(Math.abs(km - 12) < 0.01);
  assert.equal(ADVANCE_CONTACT_KM, CONTACT_KM, 'pencere motorun temas sabitini soyler');
  assert.equal(silentAt(unit('a', 0, { inf: 100 }), 14, TYPES), false);
  assert.equal(silentAt(unit('a', 0, { inf: 100 }), 16, TYPES), true);
  assert.equal(silentAt(unit('a', 0, { inf: 100, how: 4 }), 16, TYPES), false, 'topcusu menzilde');
  assert.equal(silentAt(unit('a', 0, { inf: 100, mortar: 4 }), 16, TYPES), true);
  assert.equal(silentAt(unit('a', 0, { how: 4 }), 31, TYPES), true);
  assert.equal(silentAt(unit('a', 0, { jet: 4 }), 900, TYPES), false, 'ucak bu uyarinin disinda');
  assert.deepEqual(waterRun([false, true, true, true, false, true], 0.5), { waterKm: 1.5, endWater: true });
  assert.deepEqual(waterRun([false, false], 0.5), { waterKm: 0, endWater: false });
  assert.deepEqual(waterRun([true, true, true], 1), { waterKm: 2, endWater: true }, 'su yolun tamamindan uzun olamaz');
  assert.equal(waterBlocks({ waterKm: ADVANCE_WATER_KM, endWater: false }), false);
  assert.equal(waterBlocks({ waterKm: ADVANCE_WATER_KM + 0.1, endWater: false }), true);
  assert.equal(waterBlocks({ waterKm: 0, endWater: true }), true);
  assert.equal(waterBlocks({ waterKm: 4, endWater: false, approx: true }), false, 'poligonla yaklasik denetimde esik 5 km');
  assert.equal(waterBlocks({ waterKm: ADVANCE_WATER_APPROX_KM + 0.1, endWater: false, approx: true }), true);
  // Yaklasik denetimde kiyidaki varis noktasi poligonun disinda kalabilir: tek basina engel sayilmaz
  assert.equal(waterBlocks({ waterKm: 0.6, endWater: true, approx: true }), false);
  assert.equal(waterBlocks({ waterKm: 9, endWater: true, approx: true }), true);
  assert.equal(waterBlocks(null), false);
  const s = pathSamples({ lat: 0, lng: 0 }, { lat: 0, lng: 25 / KM });
  assert.ok(s.points.length === 51 || s.points.length === 52, `${s.points.length}`);
  assert.ok(s.stepKm <= 0.5 && s.stepKm > 0.48, `${s.stepKm}`);
  assert.ok(haversineKm(s.points[s.points.length - 1], { lat: 0, lng: 25 / KM }) < 0.001, 'son ornek varis noktasi');
  assert.equal(pathSamples({ lat: 0, lng: 0 }, { lat: 0, lng: 600 / KM }).points.length, 601, 'ornek sayisi sinirli (inceleme M-7: 300 km / 0,5 km + 1)');
});

// ---------------------------------------------------------------- arazi (sahte doseme, ag yok)

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function pngChunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}
const pixelLat = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
const pixelLng = (x, z) => (x / 2 ** z) * 360 - 180;
// Yukseklik fonksiyonundan Terrarium dosemesi (256 piksel, RGB, suzgecsiz satirlar)
function terrariumTile(z, tx, ty, heightAt) {
  const raw = Buffer.alloc((256 * 3 + 1) * 256);
  for (let py = 0; py < 256; py++) {
    const lat = pixelLat(ty + (py + 0.5) / 256, z);
    const row = py * (256 * 3 + 1) + 1;
    for (let px = 0; px < 256; px++) {
      const v = heightAt(lat, pixelLng(tx + (px + 0.5) / 256, z)) + 32768;
      raw[row + px * 3] = Math.floor(v / 256);
      raw[row + px * 3 + 1] = Math.floor(v % 256);
      raw[row + px * 3 + 2] = Math.floor((v % 1) * 256);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(256, 0);
  ihdr.writeUInt32BE(256, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
function fakeFetch(heightAt) {
  const urls = [];
  const fn = async (url) => {
    urls.push(url);
    const m = /\/terrarium\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(url);
    assert.ok(m, url);
    const buf = terrariumTile(Number(m[1]), Number(m[2]), Number(m[3]), heightAt);
    return { status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) };
  };
  fn.urls = urls;
  return fn;
}
const box = (w, s, e, n) => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } });
// Iki ulke, aralarinda 33,00 ile 33,13 boylamlari arasinda deniz (37. enlemde yaklasik 11,5 km)
const STRAIT = { type: 'FeatureCollection', features: [box(30, 30, 33, 40), box(33.13, 30, 36, 40)] };
const straitHeight = (lat, lng) => (lng > 33 && lng < 33.13 ? -40 : 120);
const at = (lng, lat = 37) => ({ lat, lng });

test('pathWater: yolda deniz, varis suda, kara yolu; kaba yakinlik (8) kullanir', async () => {
  const fetchImpl = fakeFetch(straitHeight);
  const ter = createTerrain({ fetchImpl, cities: [], countries: STRAIT });
  const across = await ter.pathWater(at(32.9), at(33.25));
  assert.equal(across.approx, false);
  assert.equal(across.endWater, false);
  assert.ok(across.waterKm > 10.5 && across.waterKm < 12.6, `karsi kiyi: ${across.waterKm}`);
  assert.ok(Math.abs(across.distanceKm - haversineKm(at(32.9), at(33.25))) < 0.01);
  assert.equal(waterBlocks(across), true);
  const wet = await ter.pathWater(at(32.9), at(33.06));
  assert.equal(wet.endWater, true, 'varis noktasi denizde');
  assert.equal(waterBlocks(wet), true);
  const dry = await ter.pathWater(at(32.5), at(32.9));
  assert.deepEqual({ waterKm: dry.waterKm, endWater: dry.endWater }, { waterKm: 0, endWater: false });
  assert.equal(waterBlocks(dry), false);
  assert.ok(fetchImpl.urls.length > 0 && fetchImpl.urls.every((u) => u.includes(`/terrarium/${PATH_ZOOM}/`)), 'yol denetimi yakinlik 8');
  assert.equal(PATH_ZOOM, 8);
  assert.equal(await ter.pathWater({ lat: NaN, lng: 0 }, at(33)), null, 'gecersiz nokta');
});

test('pathWater: ag yokken yalniz ulke poligonu (approx), esik 5 km; poligon da yoksa null', async () => {
  const down = async () => { throw new Error('ag yok'); };
  const ter = createTerrain({ fetchImpl: down, cities: [], countries: STRAIT });
  const across = await ter.pathWater(at(32.9), at(33.25));
  assert.equal(across.approx, true);
  assert.ok(across.waterKm > 10.5 && across.waterKm < 12.6, `${across.waterKm}`);
  assert.equal(waterBlocks(across), true, '11 km su yaklasik denetimde de engel');
  // Istenirse dogrudan yaklasik denetim: ag hic denenmez
  const fetchImpl = fakeFetch(straitHeight);
  const fast = createTerrain({ fetchImpl, cities: [], countries: STRAIT });
  const res = await fast.pathWater(at(32.9), at(33.25), { approx: true });
  assert.equal(res.approx, true);
  assert.equal(fetchImpl.urls.length, 0);
  const none = createTerrain({ fetchImpl: down, cities: [], countriesPath: path.join(os.tmpdir(), 'nomos-yok-boyle-dosya.geojson') });
  assert.equal(await none.pathWater(at(32.9), at(33.25)), null, 'ne yukseklik ne poligon: denetlenemedi');
});

test('S-7: duzgun yamac engebe sayilmaz, gercek engebe sayilir; S-6: arazi kaydi aradaki suyu tasir (waterKm)', async () => {
  // 5 km'de 500 m inen kusursuz duz yamac (analizdeki G4b): eskiden ruggedA/B 0,91 cikiyordu
  const slope = (lat) => 800 - (lat - 37) * 111.19 * 100;
  const smooth = createTerrain({ fetchImpl: fakeFetch(slope), cities: [], countries: { type: 'FeatureCollection', features: [box(30, 30, 40, 40)] } });
  const r = await smooth.pairTerrain(at(33, 37), at(33, 37.045));
  assert.equal(r.available, true);
  assert.ok(Math.abs(r.elevA - r.elevB) > 400, 'yamac yukseklik farkinda duruyor');
  assert.ok(r.ruggedA <= 0.08 && r.ruggedB <= 0.08, `duz yamac engebe degil: ${r.ruggedA} / ${r.ruggedB}`);
  assert.equal(r.waterKm, 0);
  // Tepeli arazi: egim cikarilinca da sapma kalir
  const hills = (lat, lng) => 600 + 180 * Math.sin(lat * 700) * Math.cos(lng * 700);
  const rough = createTerrain({ fetchImpl: fakeFetch(hills), cities: [], countries: { type: 'FeatureCollection', features: [box(30, 30, 40, 40)] } });
  const q = await rough.pairTerrain(at(33, 37), at(33, 37.045));
  assert.ok(q.ruggedA >= 0.3 || q.ruggedB >= 0.3, `tepeli arazi engebeli: ${q.ruggedA} / ${q.ruggedB}`);
  // Karsi kiyilardaki iki nokta: kayit aradaki suyu km olarak tasir, uclar karada
  const sea = createTerrain({ fetchImpl: fakeFetch(straitHeight), cities: [], countries: STRAIT });
  const w = await sea.pairTerrain(at(32.99), at(33.14));
  assert.equal(w.waterA, false);
  assert.equal(w.waterB, false);
  assert.ok(w.waterKm > 9 && w.waterKm <= w.distanceKm, `aradaki su ${w.waterKm} / ${w.distanceKm}`);
});

// ---------------------------------------------------------------- motor notlari (S-2, S-8, S-9, S-10)

const battle = (a, b, extra = {}) => simulateBattle({
  sides: sidesOf(a, b, extra.postureA, extra.postureB), unitTypes: TYPES, factions: [{ id: 'fa', name: 'Kuzey' }, { id: 'fb', name: 'Güney' }],
  terrain: extra.terrain || {}, rounds: extra.rounds || 4, seed: extra.seed ?? 7,
});
const rangeNotes = (r) => r.notes.filter((n) => n.tr.startsWith('Menzil dışı kaldı'));
const lost = (r, i) => r.sides[i].units.reduce((n, u) => n + u.lines.reduce((m, l) => m + (l.before - l.after), 0), 0);

test('S-2: "Menzil disi kaldi" notu mesafeyi ve ne yapilacagini soyler (iki dilli)', () => {
  const r = battle([unit('a1', 0, { inf: 1000 })], [unit('b1', 25, { inf: 1000 })]);
  assert.equal(lost(r, 0) + lost(r, 1), 0, '25 km: temas yok, motor kurali degismedi');
  const notes = rangeNotes(r);
  assert.equal(notes.length, 2, 'yan basina tek not');
  const n = notes[0];
  assert.ok(n.tr.includes('a1 / inf (menzil 1 km, en yakın karşı ikon 25 km)'), n.tr);
  assert.ok(n.tr.includes(`en çok ${CONTACT_KM} km'den (temas mesafesi)`), n.tr);
  assert.ok(n.tr.includes('"Birlikleri temas mesafesine yaklaştır"'), n.tr);
  assert.ok(n.en.includes('a1 / inf (range 1 km, nearest opposing icon 25 km)'), n.en);
  assert.ok(n.en.includes('"Move units into contact"'), n.en);
  // Yalniz dolayli atisli satir menzil disindaysa ogut temas mesafesinden soz etmez
  const guns = battle([unit('a1', 0, { how: 12 })], [unit('b1', 60, { how: 12 })]);
  const g = rangeNotes(guns)[0];
  assert.ok(g.tr.includes('menziline kadar yaklaştırın') && !g.tr.includes('temas mesafesi'), g.tr);
});

test('S-8: arazi kaydinin yuvarlanmis mesafesi temas esigini cevirmez; bilerek farkli mesafe gecerli kalir', () => {
  // Gercek mesafe 15,004 km: temas disi. Arazi kaydi 2 haneye yuvarlar (15): eskiden ayni ikonlar ag varken catisiyordu
  const a = [unit('a1', 0, { inf: 1000 })];
  const b = [unit('b1', 15.004, { inf: 1000 })];
  const real = haversineKm(a[0], b[0]);
  assert.ok(real > CONTACT_KM && Math.round(real * 100) / 100 === 15, `kurulum: ${real}`);
  const rec = { available: true, distanceKm: 15, losClear: true, losPartial: false, losShare: 1, elevA: 100, elevB: 100, slopeDeg: 0, ruggedA: 0, ruggedB: 0 };
  const bare = battle(a, b);
  const withRec = battle(a, b, { terrain: { 'a1|b1': rec } });
  assert.equal(lost(bare, 0) + lost(bare, 1), 0);
  assert.equal(lost(withRec, 0) + lost(withRec, 1), 0, 'arazi kaydi olunca da temas disi');
  // 14,996 km: iki durumda da temasta
  const near = [unit('b1', 14.996, { inf: 1000 })];
  assert.ok(lost(battle(a, near), 1) > 0);
  assert.ok(lost(battle(a, near, { terrain: { 'a1|b1': rec } }), 1) > 0);
  // Kayit konumdan bilerek farkliysa (elle verilmis girdi, eski fikstur) kayittaki mesafe kullanilir
  const far = [unit('b1', 40, { inf: 1000 })];
  assert.equal(lost(battle(a, far), 1), 0);
  assert.ok(lost(battle(a, far, { terrain: { 'a1|b1': { ...rec, distanceKm: 0.8 } } }), 1) > 0, 'kayit 0,8 km diyor');
});

test('S-9: uzak ikon kalabaligi not sinirini doldurmaz; "Yedek" ve "Durus" notlari kalir', () => {
  const many = Array.from({ length: 16 }, (_, i) => unit(`a${String(i).padStart(2, '0')}`, -40 - i, { inf: 100, tank: 10, mortar: 5 }, { north: i }));
  const front = unit('af', 9, { inf: 900 });
  const r = battle([front, ...many], [unit('b1', 10, { inf: 1000 })], { postureA: 'attack', postureB: 'dug_in', rounds: 3 });
  const notes = rangeNotes(r);
  assert.equal(notes.length, 1, 'A yani icin tek toplu not');
  assert.ok(notes[0].tr.includes('48 satır hiç ateş edemedi'), notes[0].tr);
  assert.ok(notes[0].tr.includes(' ve 42 diğer)'), `adlarin kalani sayi olarak: ${notes[0].tr}`);
  assert.ok(notes[0].en.includes('48 lines of'), notes[0].en);
  assert.ok(r.notes.some((n) => n.tr.startsWith('Yedek')), 'Yedek notu listede');
  assert.ok(r.notes.some((n) => n.tr.startsWith('Duruş')), 'Durus notu listede');
  assert.ok(r.notes.length < 20, `not listesi kisa kaldi: ${r.notes.length}`);
});

test('S-10: arazi kismen eksikse not kac ciftin duz sayildigini soyler; hepsi eksikse eski cumle', () => {
  const rec = { available: true, losClear: true, losPartial: false, losShare: 1, elevA: 100, elevB: 100, slopeDeg: 0, ruggedA: 0, ruggedB: 0 };
  const a = [unit('a1', 0, { inf: 500 }), unit('a2', 0, { inf: 500 }, { north: 2 })];
  const b = [unit('b1', 5, { inf: 500 }), unit('b2', 5, { inf: 500 }, { north: 2 })];
  const flat = (r) => r.notes.find((n) => n.tr.startsWith('Arazi verisi alınamadı'));
  const part = flat(battle(a, b, { terrain: { 'a1|b1': rec, 'a1|b2': rec, 'a2|b1': rec } }));
  assert.equal(part.tr, 'Arazi verisi alınamadı: 4 ikon çiftinden 1 çift için düz arazi varsayıldı.');
  assert.equal(part.en, 'No terrain data: flat ground was assumed for 1 of 4 icon pairs.');
  const none = flat(battle(a, b));
  assert.equal(none.tr, 'Arazi verisi alınamadı: düz arazi varsayıldı.');
  assert.equal(none.en, 'No terrain data: flat ground was assumed.');
  assert.equal(flat(battle(a, b, { terrain: { 'a1|b1': rec, 'a1|b2': rec, 'a2|b1': rec, 'a2|b2': rec } })), undefined);
});

test('S-6: deniz notlari; karsi kiyidaki kara ikonlari ve karadaki gemi (yalniz waterKm tasiyan kayitta)', () => {
  const rec = { available: true, distanceKm: 11.5, waterA: false, waterB: false, waterKm: 9.8 };
  const sides = sidesOf([unit('a1', 0, { inf: 500 }), unit('a2', 0, { ship: 4 })], [unit('b1', 11.5, { inf: 500 })]);
  const notes = seaNotes({ sides, unitTypes: TYPES, terrain: { 'a1|b1': rec, 'a2|b1': rec } });
  assert.equal(notes.length, 2);
  assert.ok(notes.every((n) => n.warn === true && n.tr && n.en));
  assert.ok(notes[0].tr.startsWith('Arada deniz var: a1 ile b1 (9,8 km su)'), notes[0].tr);
  assert.ok(notes[0].en.startsWith('Sea in between: a1 and b1 (9.8 km of water)'), notes[0].en);
  assert.ok(notes[1].tr.startsWith('Konum: a2 gemi satırı taşıyor ama karada görünüyor'), notes[1].tr);
  // Su kisa, uclardan biri suda ya da ikonlar temas disinda: "arada deniz" notu yok
  const none = (r) => seaNotes({ sides: sidesOf([unit('a1', 0, { inf: 5 })], [unit('b1', 11.5, { inf: 5 })]), unitTypes: TYPES, terrain: { 'a1|b1': r } });
  assert.equal(none({ ...rec, waterKm: 1.9 }).length, 0);
  assert.equal(none({ ...rec, waterB: true }).length, 0);
  assert.equal(none({ ...rec, distanceKm: 40 }).length, 0);
  // waterKm tasimayan (eski ya da elle verilmis) kayit hic not uretmez: eski raporlar ayni kalir
  const { waterKm, ...old } = rec;
  assert.equal(seaNotes({ sides, unitTypes: TYPES, terrain: { 'a1|b1': old, 'a2|b1': old } }).length, 0);
  assert.equal(seaNotes({ sides, unitTypes: TYPES, terrain: {} }).length, 0);
  assert.equal(seaNotes().length, 0);
  // Gemi denizdeyse not yok
  const afloat = seaNotes({ sides: sidesOf([unit('a2', 0, { ship: 4 })], [unit('b1', 11.5, { inf: 5 })]), unitTypes: TYPES, terrain: { 'a2|b1': { ...rec, waterA: true } } });
  assert.equal(afloat.length, 0);
});

// ---------------------------------------------------------------- sunucu: battle:simulate { advance }, battle:apply

const r6 = (v) => Math.round(v * 1e6) / 1e6;
const pt = (km, north = 0) => ({ type: 'Point', coordinates: [r6(km / KM), r6(north / KM)] });
const posOf = (it) => ({ lat: it.geometry.coordinates[1], lng: it.geometry.coordinates[0] });

function world() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = v45Rules(newSessionData({ name: 'İlerleme', admin })); // ilerleme, eski motorla ayni sayilara karsi sinanir
  const run = (kind, payload = {}, ctx = { simulate: simulateBattle }) => applyOp(s, admin, { kind, ...payload }, ctx);
  const layer = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey', color: '#2563eb' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Güney', color: '#c2410c' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const type = (name, category) => run('unitType:create', { unitType: { name, category } }).data.unitType;
  const inf = type('Piyade', 'infantry');
  const tank = type('Tank', 'tank');
  const how = type('Obüs', 'artillery');
  const mk = (title, faction, km, forces, extra = {}) => run('item:create', {
    item: { type: 'marker', layerId: layer.id, title, factionId: faction.id, geometry: pt(km, extra.north || 0), forces, ...(extra.fort ? { fort: extra.fort } : {}) },
  }).data.item;
  const live = (it) => s.items.find((x) => x.id === it.id);
  return { s, admin, run, layer, fa, fb, inf, tank, how, mk, live };
}
// 25 km arayla iki kara kuvveti (SPEC-v11 kabul senaryosu)
function duel(km = 25) {
  const w = world();
  const a = w.mk('A Ordusu', w.fa, 0, [{ typeId: w.inf.id, count: 1000 }, { typeId: w.tank.id, count: 30 }]);
  const b = w.mk('B Ordusu', w.fb, km, [{ typeId: w.inf.id, count: 1000 }]);
  const sim = (extra = {}, ctx) => w.run('battle:simulate', { sideA: [a.id], sideB: [b.id], rounds: 6, seed: 5, ...extra }, ctx);
  return { ...w, a, b, sim };
}
const lossOf = (rep, i) => rep.sides[i].units.reduce((n, u) => n + u.lines.reduce((m, l) => m + (l.before - l.after), 0), 0);
const stripped = (rep) => { const { id, createdAt, ...rest } = rep; return rest; };
const outOfRange = (rep) => rep.notes.filter((n) => n.tr.startsWith('Menzil dışı kaldı'));

test('sunucu: advance true ile tam catisma; rapor moves tasir, basis eski konumu tutar, ikon simulasyonda oynamaz', () => {
  const { s, a, b, sim, live } = duel(25);
  const empty = sim().data.battle;
  assert.equal(lossOf(empty, 0) + lossOf(empty, 1), 0, 'kutu kapaliyken 25 km bos rapor');
  assert.equal(outOfRange(empty).length, 2);
  const rep = sim({ advance: true }).data.battle;
  assert.equal(rep.advance, true);
  assert.equal(rep.moves.length, 1);
  const m = rep.moves[0];
  assert.equal(m.itemId, a.id);
  assert.equal(m.targetId, b.id);
  assert.deepEqual(m.from, a.geometry.coordinates, 'from: ikonun haritadaki yeri [lng, lat]');
  assert.ok(Math.abs(m.km - 24) < 0.1 && m.gapKm <= 1 && m.gapKm > 0.95, `${m.km} km, kalan ${m.gapKm}`);
  assert.ok(haversineKm({ lat: m.to[1], lng: m.to[0] }, posOf(b)) <= 1, 'varis noktasi tam menzilde');
  assert.equal('stayed' in rep, false);
  assert.ok(lossOf(rep, 0) > 0 && lossOf(rep, 1) > 0, 'iki yan da kayip verdi');
  assert.equal(outOfRange(rep).length, 0, 'menzil disi satir kalmadi');
  assert.notEqual(rep.summary.outcome, 'none');
  // Sunucu notu raporun basinda, iki dilli
  assert.match(rep.notes[0].tr, /^İlerleme: A Ordusu, 24 km ilerledi; B Ordusu ile arasında 0,9\d km kaldı\.$/);
  assert.match(rep.notes[0].en, /^Advance: A Ordusu moved 24 km and now stands 0\.9\d km from B Ordusu\.$/);
  // Dayanak eski konum: battle:apply "rapordan sonra tasindi mi" diye ona bakar
  const base = rep.basis.find((x) => x.itemId === a.id);
  assert.deepEqual([base.lng, base.lat], a.geometry.coordinates);
  assert.deepEqual(live(a).geometry, a.geometry, 'simulasyon ikonu oynatmaz');
  // Motor girdisi: ilerleyen ikon planlanan noktada, savunan yerinde
  const op = { kind: 'battle:simulate', sideA: [a.id], sideB: [b.id], rounds: 6, seed: 5, advance: true };
  const sides = battleSides(s, op, {});
  const input = battleInput(s, op, sides, {});
  assert.deepEqual([input.sides[0].units[0].lng, input.sides[0].units[0].lat], m.to);
  assert.deepEqual([input.sides[1].units[0].lng, input.sides[1].units[0].lat], b.geometry.coordinates);
});

test('esdegerlik: advance yok ya da true degilken rapor ve motor girdisi bugunkuyle birebir ayni', () => {
  for (const km of [12, 25]) {
    const { s, a, b, fa, fb, inf, tank, sim } = duel(km);
    const base = stripped(sim().data.battle);
    for (const key of ['advance', 'moves', 'stayed']) assert.equal(key in base, false, `${key} alani yok`);
    for (const advance of [false, 'true', 1, null, 'evet']) {
      assert.deepEqual(stripped(sim({ advance }).data.battle), base, `advance: ${JSON.stringify(advance)}`);
    }
    // Motor girdisi eski bicimde, ikonlarin kendi koordinatlariyla
    const op = { kind: 'battle:simulate', sideA: [a.id], sideB: [b.id], rounds: 6, seed: 5 };
    const sides = battleSides(s, op);
    assert.equal('plan' in sides, false, 'plan hic kurulmaz');
    assert.deepEqual(Object.keys(sides), ['a', 'b', 'notes']);
    const input = battleInput(s, op, sides, {});
    assert.deepEqual(Object.keys(input), ['sides', 'unitTypes', 'factions', 'terrain', 'rounds', 'seed', 'conditions', 'balance']);
    assert.deepEqual(input.sides, [
      { key: 'A', posture: 'attack', units: [{
        itemId: a.id, title: 'A Ordusu', factionId: fa.id, lat: a.geometry.coordinates[1], lng: a.geometry.coordinates[0],
        lines: [{ typeId: inf.id, count: 1000 }, { typeId: tank.id, count: 30 }],
      }] },
      { key: 'B', posture: 'defend', units: [{
        itemId: b.id, title: 'B Ordusu', factionId: fb.id, lat: b.geometry.coordinates[1], lng: b.geometry.coordinates[0],
        lines: [{ typeId: inf.id, count: 1000 }],
      }] },
    ]);
    assert.deepEqual(base.basis, input.sides.flatMap((x) => x.units).map((u) => ({ itemId: u.itemId, lat: u.lat, lng: u.lng, lines: u.lines })));
    // Ayni girdide 9 Kasim motoru (test/fixtures) ayni sayilari verir: formuller degismedi
    const old = oldSimulate(structuredClone(input));
    const counts = (rep) => rep.sides.map((x) => x.units.map((u) => u.lines.map((l) => [l.typeId, l.before, l.after])));
    assert.deepEqual(counts(base), counts(old), `${km} km: kayiplar eski motorla ayni`);
    assert.equal(base.summary.text, old.summary.text);
    if (km === 25) assert.equal(lossOf(base, 0) + lossOf(base, 1), 0, '25 km: bugunku bos rapor');
    else assert.ok(lossOf(base, 1) > 0, '12 km: temas atesi');
  }
});

test('battle:apply: ikonlar yeni yerine tasinir, baska ikona dokunulmaz, kayit iki dilli; ikinci uygulama reddedilir', () => {
  const { s, a, b, fa, inf, mk, run, sim, live } = duel(25);
  const bystander = mk('Seyirci', fa, -80, [{ typeId: inf.id, count: 10 }]);
  const rep = sim({ advance: true }).data.battle;
  const res = run('battle:apply', { id: rep.id });
  assert.equal(res.data.count, 2);
  assert.equal(res.data.moved, 1);
  assert.deepEqual(live(a).geometry, { type: 'Point', coordinates: rep.moves[0].to });
  assert.deepEqual(live(b).geometry, b.geometry, 'savunan yerinde');
  assert.deepEqual(live(bystander), bystander, 'catismada olmayan ikon ayni');
  assert.ok(live(a).updatedAt >= a.updatedAt);
  assert.equal(res.log.action, 'battle:apply');
  assert.equal(res.log.title, '2 öğe, 1 ikon ilerledi');
  assert.equal(res.log.titleEn, '2 items, 1 icon advanced');
  assert.deepEqual(s.log[s.log.length - 1], res.log);
  assert.equal(res.data.battle.applied, true);
  assert.throws(() => run('battle:apply', { id: rep.id }), (e) => e instanceof OpError && /zaten uygulandı/.test(e.message) && /already been applied/.test(e.messageEn));
  // Yuruyussuz rapor: yanit ve kayit eskisi gibi
  const plain = sim().data.battle;
  const again = run('battle:apply', { id: plain.id });
  assert.equal('moved' in again.data, false);
  assert.equal(again.log.title, '2 öğe');
  assert.equal(again.log.titleEn, '2 items');
  assert.deepEqual(live(a).geometry.coordinates, rep.moves[0].to, 'yuruyussuz rapor konumu degistirmez');
});

test('battle:apply: simulasyondan sonra elle tasinan ikonda rapor uygulanmaz (bugunku hata), konum yazilmaz', () => {
  const { a, run, sim, live } = duel(25);
  const rep = sim({ advance: true }).data.battle;
  run('item:update', { id: a.id, patch: { geometry: pt(3) } });
  assert.throws(() => run('battle:apply', { id: rep.id }), (e) => e instanceof OpError && /rapordan sonra değişti/.test(e.message) && /changed after the report/.test(e.messageEn));
  assert.deepEqual(live(a).geometry, pt(3));
});

test('battle:strike advance alanini yok sayar', () => {
  const { a, b, fa, how, mk, run, live } = duel(25);
  const guns = mk('Toplar', fa, 5, [{ typeId: how.id, count: 24 }]);
  const rep = run('battle:strike', { shooters: [guns.id], target: b.id, salvos: 2, seed: 3, advance: true }).data.battle;
  assert.equal(rep.mode, 'strike');
  for (const key of ['advance', 'moves', 'stayed']) assert.equal(key in rep, false, key);
  run('battle:apply', { id: rep.id });
  assert.deepEqual(live(guns).geometry, guns.geometry);
  assert.deepEqual(live(a).geometry, a.geometry);
});

test('ilerlemeyen ikon: tahkimat, 300 km siniri, Taarruz yok; rapor stayed ve uyari notu tasir (iki dilli)', () => {
  // Tahkimatli ikon kalir
  const w = world();
  const fortA = w.mk('Kale', w.fa, 0, [{ typeId: w.inf.id, count: 500 }], { fort: 'trench' });
  const b = w.mk('B Ordusu', w.fb, 30, [{ typeId: w.inf.id, count: 500 }]);
  const sim = (ids, extra = {}) => w.run('battle:simulate', { sideA: ids, sideB: [b.id], seed: 2, advance: true, ...extra }).data.battle;
  const fort = sim([fortA.id]);
  assert.equal(fort.advance, true);
  assert.equal('moves' in fort, false);
  assert.equal(fort.stayed.length, 1);
  assert.equal(fort.stayed[0].itemId, fortA.id);
  assert.equal(fort.stayed[0].reason, 'fort');
  const fortNote = fort.notes.find((n) => n.tr.startsWith('İlerlemedi: Kale tahkimatlı'));
  assert.ok(fortNote && fortNote.warn === true && fortNote.en.startsWith('Did not advance: Kale is fortified'), JSON.stringify(fort.notes.slice(0, 3)));
  assert.equal(lossOf(fort, 0) + lossOf(fort, 1), 0, 'kimse ilerlemedi: bos rapor nedeniyle birlikte');
  // 300 km siniri
  const farA = w.mk('Uzak', w.fa, -400, [{ typeId: w.inf.id, count: 500 }]);
  const far = sim([farA.id]);
  assert.equal(far.stayed[0].reason, 'far');
  assert.equal(far.stayed[0].km, 430);
  const farNote = far.notes.find((n) => n.warn === true);
  assert.ok(farNote.tr.includes('Uzak 430 km') && farNote.tr.includes('en çok 300 km') && farNote.tr.includes('elle taşıyın'), farNote.tr);
  assert.ok(farNote.en.includes('Uzak 430 km') && farNote.en.includes('at most 300 km'), farNote.en);
  // Kimse Taarruzda degil: plan bos, pencere ve rapor bunu soyler
  const idle = sim([farA.id], { postureA: 'defend', postureB: 'dug_in' });
  assert.equal(idle.advance, true, 'secim raporda kalir ("Yeniden simule et" korur)');
  assert.equal('moves' in idle, false);
  assert.equal('stayed' in idle, false);
  assert.ok(idle.notes[0].warn === true && idle.notes[0].tr.startsWith('İlerleme yapılmadı: yalnız Taarruz') && idle.notes[0].en.startsWith('No advance: only a force in the Attack posture'));
  // Tahkimatli ikon yerinde, oteki ilerler: catisma olur
  const freeA = w.mk('Serbest', w.fa, -5, [{ typeId: w.inf.id, count: 500 }]);
  const mixed = sim([fortA.id, freeA.id]);
  assert.deepEqual(mixed.moves.map((m) => m.itemId), [freeA.id]);
  assert.deepEqual(mixed.stayed.map((x) => x.itemId), [fortA.id]);
  assert.ok(lossOf(mixed, 1) > 0);
});

test('advanceNotes: cok ikon ozetlenir, deniz ve denetlenemeyen yol icin uyari, yaklasik denetim notu', () => {
  const name = (id) => `İkon ${id}`;
  const many = { attacking: true, stayed: [], moves: Array.from({ length: 8 }, (_, i) => ({ itemId: `a${i}`, targetId: 'b1', km: 20.5 + i, gapKm: 0.98 })) };
  const [sum] = advanceNotes(many, name);
  assert.ok(sum.tr.startsWith('İlerleme: 8 ikon karşı ikonlara ilerledi (İkon a0: 20,5 km, '), sum.tr);
  assert.ok(sum.tr.endsWith(' ve 2 tane daha).'), sum.tr);
  assert.ok(sum.en.startsWith('Advance: 8 icons moved up to the opposing icons (İkon a0: 20.5 km, ') && sum.en.endsWith(' and 2 more).'), sum.en);
  const wet = advanceNotes({
    attacking: true, moves: [],
    stayed: [{ itemId: 'a1', reason: 'water', targetId: 'b1', waterKm: 11.5 }, { itemId: 'a2', reason: 'unchecked', targetId: 'b1' }],
  }, name, { approx: true });
  assert.equal(wet.length, 3);
  assert.equal(wet[0].tr, 'İlerlemedi: arada deniz var (İkon a1 ile İkon b1 arası, yolda 12 km su). Çıkarma için ikonu elle karşı kıyıya taşıyın.');
  assert.equal(wet[0].en, 'Did not advance: there is sea in the way (between İkon a1 and İkon b1, 12 km of water on the way). For a landing, move the icon to the far shore by hand.');
  assert.ok(wet[0].warn && wet[1].warn);
  assert.ok(wet[1].tr.includes('İkon a2') && wet[1].tr.includes('denetlenemedi') && wet[1].en.includes('could not be checked'));
  assert.ok(wet[2].tr.includes('yaklaşık denetlendi') && wet[2].en.includes('approximate') && !wet[2].warn);
  assert.deepEqual(advanceNotes(null, name), []);
  assert.deepEqual(advanceNotes({ attacking: true, moves: [], stayed: [] }, name), [], 'herkes zaten menzilde: not yok');
});

// ---------------------------------------------------------------- sunucu: on adim (war-runner), deniz engeli, isci yolu

const flatRec = (p, q) => ({
  available: true, distanceKm: Math.round(haversineKm(p, q) * 100) / 100, elevA: 100, elevB: 100, slopeDeg: 0, losClear: true, losPartial: false,
  losShare: 1, ruggedA: 0, ruggedB: 0, urbanA: false, urbanB: false, waterA: false, waterB: false, waterKm: 0,
});

test('on adim: deniz engeline takilan ikon ilerlemez (stayed water, not); arazi planlanan konumlar icin istenir', async () => {
  const w = world();
  const a1 = w.mk('Kıyı Tugayı', w.fa, 0, [{ typeId: w.inf.id, count: 500 }]);
  const a2 = w.mk('İç Tugay', w.fa, -20, [{ typeId: w.inf.id, count: 500 }], { north: 10 });
  const b = w.mk('B Ordusu', w.fb, 30, [{ typeId: w.inf.id, count: 500 }]);
  const calls = { path: [], pair: [] };
  const war = {
    simulateBattle, worker: false,
    pairTerrain: async (p, q) => { calls.pair.push([p, q]); return flatRec(p, q); },
    // Kiyi Tugayi'nin onunde 11,5 km deniz var; oteki yol kara
    pathWater: async (from, to) => {
      calls.path.push({ from, to });
      return from.lng === a1.geometry.coordinates[0] && from.lat === a1.geometry.coordinates[1]
        ? { distanceKm: 29, waterKm: 11.5, endWater: false, approx: false } : { distanceKm: 40, waterKm: 0.5, endWater: false, approx: false };
    },
  };
  const op = { kind: 'battle:simulate', sideA: [a1.id, a2.id], sideB: [b.id], rounds: 4, seed: 4, advance: true };
  const ctx = {};
  const phases = [];
  await createWarRunner().prepare({ s: w.s, sid: 'deniz', op, ctx, war, terrainForBattle, onPhase: (p) => phases.push(p) });
  assert.deepEqual(ctx.advanceBlocked, { [a1.id]: { waterKm: 11.5, endWater: false } });
  assert.equal('advanceApprox' in ctx, false);
  assert.deepEqual(phases, ['compute']);
  // a1 takilinca plan yeniden kuruldu: a2'nin yeni yolu da denetlendi
  assert.ok(calls.path.length >= 3, `yol denetimi ${calls.path.length} kez`);
  const rep = applyOp(w.s, w.admin, op, ctx).data.battle;
  assert.deepEqual(rep.moves.map((m) => m.itemId), [a2.id]);
  assert.equal(rep.stayed.length, 1);
  assert.deepEqual({ itemId: rep.stayed[0].itemId, reason: rep.stayed[0].reason, waterKm: rep.stayed[0].waterKm }, { itemId: a1.id, reason: 'water', waterKm: 11.5 });
  const note = rep.notes.find((n) => n.tr.startsWith('İlerlemedi: arada deniz var'));
  assert.ok(note && note.warn === true, 'deniz notu uyari olarak');
  assert.ok(note.tr.includes('Kıyı Tugayı ile B Ordusu arası, yolda 12 km su') && note.tr.includes('elle karşı kıyıya taşıyın'), note.tr);
  assert.ok(note.en.includes('between Kıyı Tugayı and B Ordusu') && note.en.includes('far shore'), note.en);
  // Arazi: ilerleyen ikon planlanan noktasindan, takilan ikon kendi yerinden
  const to = { lat: rep.moves[0].to[1], lng: rep.moves[0].to[0] };
  assert.equal(calls.pair.length, 2);
  assert.ok(calls.pair.some(([p]) => p.lat === to.lat && p.lng === to.lng), 'a2 icin arazi varis noktasindan istendi');
  assert.ok(calls.pair.some(([p]) => p.lat === posOf(a1).lat && p.lng === posOf(a1).lng), 'a1 icin arazi kendi yerinden');
  assert.ok(calls.pair.every(([, q]) => q.lat === posOf(b).lat && q.lng === posOf(b).lng));
  assert.deepEqual(Object.keys(ctx.terrain).sort(), [`${a1.id}|${b.id}`, `${a2.id}|${b.id}`].sort());
  // advance istenmezse yol denetimi hic yapilmaz, arazi ikonlarin kendi yerinden istenir
  calls.path.length = 0;
  calls.pair.length = 0;
  const plain = { ...op, advance: false };
  const ctx2 = {};
  await createWarRunner().prepare({ s: w.s, sid: 'deniz', op: plain, ctx: ctx2, war, terrainForBattle });
  assert.equal(calls.path.length, 0);
  assert.equal('advanceBlocked' in ctx2, false);
  assert.ok(calls.pair.some(([p]) => p.lat === posOf(a2).lat && p.lng === posOf(a2).lng));
});

test('on adim: karsi kiyidaki kara ikonlari icin "arada deniz var" notu (motor kurali degismez, advance olmadan da)', async () => {
  const w = world();
  const a = w.mk('Batı Kıyısı', w.fa, 0, [{ typeId: w.inf.id, count: 500 }]);
  const b = w.mk('Doğu Kıyısı', w.fb, 11.5, [{ typeId: w.inf.id, count: 500 }]);
  const war = { simulateBattle, worker: false, pairTerrain: async (p, q) => ({ ...flatRec(p, q), waterKm: 9.8 }) };
  const op = { kind: 'battle:simulate', sideA: [a.id], sideB: [b.id], rounds: 4, seed: 4 };
  const ctx = {};
  await createWarRunner().prepare({ s: w.s, sid: 'kiyi', op, ctx, war, terrainForBattle });
  const rep = applyOp(w.s, w.admin, op, ctx).data.battle;
  assert.ok(lossOf(rep, 0) > 0 && lossOf(rep, 1) > 0, 'motor suyu engel saymaz: catisma oldu');
  assert.equal('advance' in rep, false);
  assert.ok(rep.notes[0].warn === true && rep.notes[0].tr.startsWith('Arada deniz var: Batı Kıyısı ile Doğu Kıyısı (9,8 km su)'), rep.notes[0].tr);
  assert.ok(rep.notes[0].en.startsWith('Sea in between: Batı Kıyısı and Doğu Kıyısı (9.8 km of water)'), rep.notes[0].en);
});

test('isci yolu: advance ile readyReport esitligi bozulmaz; arada ikon oynarsa "Harita degisti"', async () => {
  const { s, admin, a, b, run } = duel(25);
  const war = { simulateBattle, pairTerrain: async (p, q) => flatRec(p, q), pathWater: async () => ({ waterKm: 0, endWater: false, approx: false }) };
  const op = { kind: 'battle:simulate', sideA: [a.id], sideB: [b.id], rounds: 3, seed: 8, advance: true };
  const ctx = {};
  await createWarRunner().prepare({ s, sid: 'isci', op, ctx, war, terrainForBattle });
  const rep = applyOp(s, admin, op, ctx).data.battle;
  assert.equal(rep.moves.length, 1);
  assert.ok(lossOf(rep, 0) > 0 && lossOf(rep, 1) > 0);
  // Iscinin raporu ana is parcacigindaki motorla ayni girdiden ayni sonucu verir
  const direct = applyOp(s, admin, op, { simulate: simulateBattle, terrain: ctx.terrain, advanceBlocked: ctx.advanceBlocked }).data.battle;
  assert.deepEqual(stripped(direct), stripped(rep));
  // Arazi beklenirken ikon yana oynadi: varis noktasi (motor girdisi) degisti, handler iki dilli hatayla reddeder
  const ctx2 = {};
  await createWarRunner().prepare({ s, sid: 'isci', op, ctx: ctx2, war, terrainForBattle });
  run('item:update', { id: a.id, patch: { geometry: pt(0, 8) } });
  assert.throws(() => applyOp(s, admin, op, ctx2), (e) => e instanceof OpError && /Harita değişti/.test(e.message) && /map changed/.test(e.messageEn));
});

test('checkAdvancePaths: sure dolunca yaklasik denetim, hata ve veri yoklugunda ikon ilerlemez, plan yeniden denetlenir', async () => {
  const a = [unit('a1', 0, { inf: 5 }), unit('a2', -3, { inf: 5 }, { north: 2 }), unit('a3', -6, { inf: 5 }, { north: -2 })];
  const b = [unit('b1', 30, { inf: 5 })];
  const planOf = (blocked) => plan(a, b, { blocked });
  const clear = { waterKm: 0, endWater: false, approx: false };
  // Hepsi kara
  const ok = await checkAdvancePaths({ planOf, pathWater: async () => clear });
  assert.deepEqual(ok, { blocked: {}, approx: false });
  // Asili kalan ag: sure dolunca ayni yol yaklasik (poligon) denetlenir
  const seen = [];
  const slow = await checkAdvancePaths({
    planOf, waitMs: 30,
    pathWater: (from, to, opts) => {
      seen.push(!!(opts && opts.approx));
      return opts && opts.approx ? Promise.resolve({ waterKm: 3, endWater: false, approx: true }) : new Promise(() => {});
    },
  });
  assert.deepEqual(slow, { blocked: {}, approx: true }, '3 km su yaklasik denetimde engel degil (esik 5 km)');
  assert.ok(seen.includes(true));
  // Hata: yaklasik denetime duser; o da hata verirse ikon ilerlemez
  const thrown = await checkAdvancePaths({ planOf, pathWater: async () => { throw new Error('bozuk'); } });
  assert.deepEqual(Object.values(thrown.blocked), [{ unchecked: true }, { unchecked: true }, { unchecked: true }]);
  const none = await checkAdvancePaths({ planOf, pathWater: async () => null });
  assert.deepEqual(Object.keys(none.blocked).sort(), ['a1', 'a2', 'a3']);
  assert.equal(planOf(none.blocked).moves.length, 0);
  assert.deepEqual(planOf(none.blocked).stayed.map((x) => x.reason), ['unchecked', 'unchecked', 'unchecked']);
  // Ilk ikon denize takilir: yay yuvalari kayar, yeni yollar da denetlenir; sonuc planinda denetlenmemis yol kalmaz
  const checked = new Set();
  const wet = await checkAdvancePaths({
    planOf,
    pathWater: async (from, to) => {
      checked.add(`${to.lat},${to.lng}`);
      return from.lng === 0 && from.lat === 0 ? { waterKm: 8, endWater: false, approx: false } : clear;
    },
  });
  assert.deepEqual(wet.blocked, { a1: { waterKm: 8, endWater: false } });
  const final = planOf(wet.blocked);
  assert.deepEqual(final.moves.map((m) => m.itemId).sort(), ['a2', 'a3']);
  for (const m of final.moves) assert.ok(checked.has(`${m.to.lat},${m.to.lng}`), `${m.itemId} yolu denetlendi`);
  // Varis noktasi suda: engel
  const end = await checkAdvancePaths({ planOf, pathWater: async () => ({ waterKm: 0.4, endWater: true, approx: false }) });
  assert.equal(Object.keys(end.blocked).length, 3);
  assert.equal(end.blocked.a1.endWater, true);
});

test('normalizeBattle: bozuk moves ve stayed atilir, gecerli olan korunur; alani tasimayan rapor ayni kalir', () => {
  const base = { sides: [{}, {}], id: 'b1', createdAt: 5, notes: [], roundsLog: [] };
  const plain = normalizeBattle(base);
  for (const key of ['advance', 'moves', 'stayed']) assert.equal(key in plain, false);
  const good = { itemId: 'i1', from: [1, 2], to: [1.2, 2], km: 22.2, targetId: 'i2', gapKm: 0.98 };
  const n = normalizeBattle({
    ...base, advance: true,
    moves: [
      good, { ...good }, // ayni ikon iki kez: ilki kalir
      { itemId: 'i3', from: [1, 2], to: [999, 2], km: 1 }, { itemId: 'i4', from: 'x', to: [1, 2] }, { itemId: '', from: [1, 2], to: [1, 2] },
      { itemId: 'i5', from: [1, 2], to: [1, 95], km: 3 }, null, 7,
      { itemId: 'i6', from: [1, 2], to: [3, 4], km: -4, targetId: 9, ek: 'atilir' },
    ],
    stayed: [
      { itemId: 'i7', reason: 'water', km: 12, targetId: 'i2', waterKm: 11.5, approx: true, ek: 1 }, { itemId: 'i8', reason: 'uydurma' },
      { reason: 'fort' }, { itemId: 'i9', reason: 'far', km: 429 }, 'x',
    ],
  });
  assert.equal(n.advance, true);
  assert.deepEqual(n.moves, [good, { itemId: 'i6', from: [1, 2], to: [3, 4], km: 0 }]);
  assert.deepEqual(n.stayed, [
    { itemId: 'i7', reason: 'water', km: 12, targetId: 'i2', waterKm: 11.5, approx: true }, { itemId: 'i9', reason: 'far', km: 429 },
  ]);
  const bad = normalizeBattle({ ...base, advance: 'evet', moves: [{ itemId: 'i1' }], stayed: { a: 1 } });
  for (const key of ['advance', 'moves', 'stayed']) assert.equal(key in bad, false, `${key} atildi`);
  const long = normalizeBattle({ ...base, moves: Array.from({ length: 300 }, (_, i) => ({ itemId: `i${i}`, from: [0, 0], to: [0.1, 0], km: 11 })) });
  assert.equal(long.moves.length, 240, 'iki yan x 120 ikon (SPEC-v25 6.3)');
});

// ---------------------------------------------------------------- animasyon (fxTimeline / fxView)

const fxItem = (id, lng, lat = 0) => ({ id, geometry: { type: 'Point', coordinates: [lng, lat] } });
const fxReport = (extra = {}) => ({
  id: 'b_fx', mode: 'battle',
  replay: {
    rounds: [
      { shots: [{ from: 'a1', to: 'b1', fx: 'tracer', power: 2 }, { from: 'b1', to: 'a1', fx: 'tracer', power: 1 }], downs: [] },
      { shots: [{ from: 'a2', to: 'b1', fx: 'shell', power: 3 }] },
    ],
    ends: [{ itemId: 'b1', fate: 'broken' }],
  },
  ...extra,
});
const FX_ITEMS = [fxItem('a1', 0), fxItem('a2', -0.5), fxItem('b1', 0.25)];
const MOVE_A1 = { itemId: 'a1', from: [0, 0], to: [0.24, 0], km: 26.7, targetId: 'b1', gapKm: 0.98 };

test('fxTimeline: moves tasimayan raporda cikti eskisiyle birebir ayni (moves ve marchMs alani yok)', () => {
  const tl = fxTimeline(fxReport(), FX_ITEMS);
  assert.deepEqual(tl, {
    reportId: 'b_fx', mode: 'battle', roundMs: fxRoundMs(2), durationMs: fxRoundMs(2) * 2,
    rounds: [
      { shots: [
        { fromId: 'a1', toId: 'b1', from: [0, 0], to: [0, 0.25], fx: 'tracer', power: 2, air: false, far: 0 },
        { fromId: 'b1', toId: 'a1', from: [0, 0.25], to: [0, 0], fx: 'tracer', power: 1, air: false, far: 0 },
      ], downs: [] },
      { shots: [{ fromId: 'a2', toId: 'b1', from: [0, -0.5], to: [0, 0.25], fx: 'shell', power: 3, air: false, far: 0 }], downs: [] },
    ],
    ends: [{ itemId: 'b1', at: [0, 0.25], fate: 'broken' }],
  });
  const view = fxView(tl, () => true, { keepIds: true });
  assert.equal('moves' in view, false);
  assert.equal('marchMs' in view, false);
  assert.equal(view.durationMs, tl.durationMs);
  // Atis da yuruyus de yoksa rapor oynamaz (bugunku gibi)
  assert.equal(fxTimeline(fxReport({ replay: { rounds: [{ shots: [] }], ends: [] } }), FX_ITEMS), null);
  assert.equal(fxTimeline(fxReport({ moves: [{ itemId: 'yok', from: [0, 0], to: [1, 1] }, { itemId: 'a1', from: 'x', to: [1, 1] }] }), FX_ITEMS).moves, undefined, 'bozuk ya da silinmis ikonun yuruyusu atlanir');
});

test('fxTimeline: yuruyus cizelgede; ilerleyen ikonun atislari varis noktasindan, sure yuruyus kadar uzar', () => {
  const tl = fxTimeline(fxReport({ moves: [MOVE_A1] }), FX_ITEMS);
  assert.deepEqual(tl.moves, [{ itemId: 'a1', from: [0, 0], to: [0, 0.24] }], 'cizelge [lat, lng] tasir');
  assert.equal(tl.marchMs, FX_MARCH_MS);
  assert.equal(tl.durationMs, FX_MARCH_MS + fxRoundMs(2) * 2);
  assert.deepEqual(tl.rounds[0].shots[0].from, [0, 0.24], 'a1 varis noktasindan ates eder');
  assert.deepEqual(tl.rounds[0].shots[1].to, [0, 0.24], 'a1 varis noktasinda vurulur');
  assert.deepEqual(tl.rounds[1].shots[0].from, [0, -0.5], 'oynamayan ikon kendi yerinden');
  // Hic atis yok ama yuruyus var (deniz ya da menzil yuzunden ates acilmadi): yalniz yuruyus oynar
  const only = fxTimeline(fxReport({ replay: { rounds: [{ shots: [] }], ends: [] }, moves: [MOVE_A1] }), FX_ITEMS);
  assert.deepEqual(only, {
    reportId: 'b_fx', mode: 'battle', roundMs: fxRoundMs(1), durationMs: FX_MARCH_MS, rounds: [], ends: [],
    moves: [{ itemId: 'a1', from: [0, 0], to: [0, 0.24] }], marchMs: FX_MARCH_MS,
  });
  assert.deepEqual(fxTimeline({ id: 'b_fx', moves: [MOVE_A1] }, FX_ITEMS).moves.length, 1, 'animasyon kaydi olmayan raporda da');
});

test('fxView: gizli ikonun yuruyusu delegeye gitmez; yuruyus goremeyenin cizelgesinde yuruyus suresi de yok', () => {
  const tl = fxTimeline(fxReport({ moves: [MOVE_A1, { itemId: 'a2', from: [-0.5, 0], to: [0.23, 0.01], km: 81 }] }), FX_ITEMS);
  // a1 gizli: delege a2'nin yuruyusunu gorur, a1'inkini gormez; kimlik gitmez
  const part = fxView(tl, (id) => id !== 'a1');
  assert.deepEqual(part.moves, [{ from: [0, -0.5], to: [0.01, 0.23] }]);
  assert.equal(part.marchMs, FX_MARCH_MS);
  assert.equal(part.durationMs, tl.durationMs);
  const text = JSON.stringify(part);
  assert.equal(text.includes('a1') || text.includes('itemId') || text.includes('reportId'), false, 'kimlik sizmaz');
  assert.equal(text.includes('0.24'), false, 'gizli ikonun varis noktasi hicbir alanda yok');
  assert.equal(part.rounds[0].shots.some((x) => x.from === null && x.to), true, 'gizli ikonun atisi yalniz dusen mermi olarak');
  // a1 ve a2 gizli: yuruyus yok, bekleme suresi de yok (gizli ikonun ilerledigi sureden okunmasin)
  const blind = fxView(tl, (id) => id === 'b1');
  assert.equal('moves' in blind, false);
  assert.equal('marchMs' in blind, false);
  assert.equal(blind.durationMs, fxRoundMs(2) * 2);
  assert.equal(JSON.stringify(blind).includes('0.24'), false);
  // Yalniz yuruyus olan cizelge: hicbirini goremeyene hic gitmez
  const only = fxTimeline({ id: 'b_fx', moves: [MOVE_A1] }, FX_ITEMS);
  assert.equal(fxView(only, (id) => id === 'b1'), null);
  assert.equal(fxView(only, () => true).moves.length, 1);
  // Kriz Masasi kimlikleri alir; ikinci suzme ("Taraf gozuyle bak") ayni kurali uygular
  const admin = fxView(tl, () => true, { keepIds: true });
  assert.deepEqual(admin.moves.map((m) => m.itemId), ['a1', 'a2']);
  const again = fxView(admin, (id) => id !== 'a1');
  assert.deepEqual(again.moves, [{ from: [0, -0.5], to: [0.01, 0.23] }]);
  assert.equal(again.durationMs, tl.durationMs);
});

// ---------------------------------------------------------------- canli sunucu: delege gorunurlugu

async function withServer(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v11-ilerleme-'));
  // Gercek motor, ana is parcaciginda (isci ayri testte); arazi ve yol denetimi yok (ag kullanilmaz)
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, war: { simulateBattle, worker: false } });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, body) => {
    const res = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    assert.ok(res.ok, `${url}: ${data.error}`);
    return data;
  };
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    c.ok = async (kind, payload) => {
      const r = await c.op(kind, payload);
      assert.equal(r.ok, true, `${kind}: ${r.error}`);
      return r.data;
    };
    c.since = (from, event) => c.msgs.slice(from).filter((m) => m.event === event).map((m) => m.data);
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
    socks.push(sock);
  });
  try {
    const created = await post('/api/sessions', { name: 'İlerleme canlı', adminUsername: 'masa', adminPassword: 'v11-sifre-123' });
    const admin = await connect(created.token);
    await admin.ok('profile:create', { username: 'delege', password: 'v11-sifre-456', role: 'delegate' });
    const logged = await post('/api/login', { code: created.code, username: 'delege', password: 'v11-sifre-456' });
    const delegate = await connect(logged.token);
    await fn({ srv, admin, delegate, created });
  } finally {
    for (const sock of socks) sock.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('canli: gizli ikonun yuruyusu delegeye sizmaz (animasyon, yama, yanit); gorunen ikonun yeni yeri gider', async () => {
  await withServer(async ({ srv, admin, delegate, created }) => {
    const open = (await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const closed = (await admin.ok('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    const fa = (await admin.ok('faction:create', { faction: { name: 'GizliOrdu' } })).faction;
    const fb = (await admin.ok('faction:create', { faction: { name: 'AçıkOrdu' } })).faction;
    await admin.ok('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
    const inf = (await admin.ok('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } })).unitType;
    const mk = async (title, layerId, factionId, km, north = 0) => (await admin.ok('item:create', {
      item: { type: 'marker', title, layerId, factionId, forces: [{ typeId: inf.id, count: 800 }], geometry: pt(km, north) },
    })).item;
    const hidden = await mk('GizliTugay', closed.id, fa.id, 0, 3);
    const shown = await mk('AçıkTugay', open.id, fa.id, -5, -6);
    const target = await mk('Hedef', open.id, fb.id, 25);
    const target2 = await mk('Hedef2', open.id, fb.id, 25, 80);

    // 1. Simulasyon: rapor yalniz Kriz Masasina; delegeye hicbir sey gitmez
    await bariyer(delegate); // kurulum yamalari (ikon olusturma) once gelsin
    let mark = delegate.msgs.length;
    const rep = (await admin.ok('battle:simulate', { sideA: [hidden.id, shown.id], sideB: [target.id], rounds: 3, seed: 6, advance: true })).battle;
    assert.deepEqual(rep.moves.map((m) => m.itemId).sort(), [hidden.id, shown.id].sort());
    const hiddenTo = rep.moves.find((m) => m.itemId === hidden.id).to;
    const shownTo = rep.moves.find((m) => m.itemId === shown.id).to;
    await bariyer(delegate);
    assert.equal(delegate.since(mark, 'patch').length + delegate.since(mark, 'state').length, 0, 'simulasyon delegeye yama gondermez');

    // 2. Oynatma: delege yalniz gorebildigi ikonun yuruyusunu alir
    mark = delegate.msgs.length;
    const markA = admin.msgs.length;
    const applied = await admin.ok('battle:apply', { id: rep.id, play: true }); // SPEC-v46 O17: kayit ve animasyon tek islem
    assert.ok(applied.durationMs > FX_MARCH_MS);
    await bariyer(delegate);
    const [viewA] = admin.since(markA, 'battlefx');
    const [viewD] = delegate.since(mark, 'battlefx');
    assert.equal(viewA.moves.length, 2);
    assert.deepEqual(viewA.moves.map((m) => m.itemId).sort(), [hidden.id, shown.id].sort());
    assert.deepEqual(viewD.moves, [{ from: [shown.geometry.coordinates[1], shown.geometry.coordinates[0]], to: [shownTo[1], shownTo[0]] }]);
    const fxText = JSON.stringify(viewD);
    for (const leak of [hidden.id, shown.id, target.id, rep.id, 'GizliTugay', String(hiddenTo[0]), String(hiddenTo[1])]) {
      assert.equal(fxText.includes(leak), false, `animasyonda sizinti: ${leak}`);
    }
    assert.equal((await delegate.op('battle:apply', { id: rep.id })).ok, false);

    // 3. Uygulama: gorunen ikonun yeni koordinati gider; gizli ikon icin yama yok
    assert.equal(applied.moved, 2);
    const patches = delegate.since(mark, 'patch');
    const upserts = patches.flatMap((p) => (p.items && p.items.upsert) || []);
    const moved = upserts.find((x) => x.id === shown.id);
    assert.ok(moved, 'gorunen ikon yamada');
    assert.deepEqual(moved.geometry.coordinates, shownTo, 'delege yeni koordinati alir');
    const patchText = JSON.stringify(patches);
    for (const leak of [hidden.id, 'GizliTugay', String(hiddenTo[0]), rep.id, 'ilerledi', 'advanced', '"moves"', '"battles"']) {
      assert.equal(patchText.includes(leak), false, `yamada sizinti: ${leak}`);
    }
    const all = JSON.stringify(delegate.msgs);
    assert.equal(all.includes(hidden.id) || all.includes('GizliTugay') || all.includes(String(hiddenTo[0])), false, 'gizli ikon hicbir mesajda yok');
    // Sunucudaki durum: iki ikon da tasindi; gunluk kaydi iki dilli ve yalniz Kriz Masasinda
    const s = srv.db.get(created.sessionId);
    assert.deepEqual(s.items.find((x) => x.id === hidden.id).geometry.coordinates, hiddenTo);
    assert.deepEqual(s.items.find((x) => x.id === shown.id).geometry.coordinates, shownTo);
    const entry = s.log[s.log.length - 1];
    assert.equal(entry.title, '3 öğe, 2 ikon ilerledi');
    assert.equal(entry.titleEn, '3 items, 2 icons advanced');

    // 4. Yalniz gizli ikon ilerlerse delegenin cizelgesinde yuruyus de yuruyus suresi de yok
    const far = await mk('GizliUzak', closed.id, fa.id, -20, 70);
    const rep2 = (await admin.ok('battle:simulate', { sideA: [far.id], sideB: [target2.id], rounds: 2, seed: 7, advance: true })).battle;
    assert.deepEqual(rep2.moves.map((m) => m.itemId), [far.id]);
    mark = delegate.msgs.length;
    const mark2 = admin.msgs.length;
    const played2 = await admin.ok('battle:apply', { id: rep2.id, play: true });
    await bariyer(delegate);
    const [adminView] = admin.since(mark2, 'battlefx');
    const [delegateView] = delegate.since(mark, 'battlefx');
    assert.equal(adminView.marchMs, FX_MARCH_MS);
    assert.equal(adminView.durationMs, played2.durationMs);
    assert.ok(delegateView, 'delege hedefe dusen atesi gorur');
    assert.equal('moves' in delegateView, false);
    assert.equal('marchMs' in delegateView, false);
    assert.equal(delegateView.durationMs, played2.durationMs - FX_MARCH_MS, 'bekleme suresi gizli yuruyusu ele vermez');
    const text2 = JSON.stringify(delegate.since(mark, 'patch'));
    assert.equal(text2.includes(far.id) || text2.includes('GizliUzak'), false, 'gizli ikonun tasinmasi delegeye yama gondermez');
  });
});

// ---------------------------------------------------------------- istemci (public/js/battle.js Node'da yuklenir)
// Bu bolum dosyanin SONUNDA durur: istemci modulleri window, localStorage ve sahte fetch ister. Testler sirayla kostugu
// icin bunlar canli sunucu testi bittikten sonra kurulur (o test gercek fetch kullanir).

let clientMods = null;
async function client() {
  if (clientMods) return clientMods;
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('/shared/')) return next(pathToFileURL(path.join(ROOT, specifier)).href, context);
      return next(specifier, context);
    },
  });
  const memory = new Map([['nomos.lang', 'tr']]);
  globalThis.localStorage = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => { memory.set(k, String(v)); },
    removeItem: (k) => { memory.delete(k); },
  };
  globalThis.window = globalThis;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const i18n = await import('../../shared/i18n.js');
  const { store } = await import('../../public/js/store.js');
  const battle = await import('../../public/js/battle.js');
  const inLang = (lang, fn) => {
    const prev = i18n.getLang();
    i18n.setLang(lang, { reload: false });
    try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
  };
  clientMods = { i18n, store, battle, inLang };
  return clientMods;
}

// Pencerenin gorecegi durum: 25 km arayla iki piyade ikonu, 40 km geride tahkimatli ikon, 60 km geride bir batarya
function clientWorld(store) {
  store.raw.unitTypes = [card('inf', 'infantry', { name: 'Piyade', rangeKm: 1 }), card('how', 'artillery', { name: 'Obüs', rangeKm: 30 })];
  store.raw.factions = [{ id: 'f_a', name: 'Kuzey' }, { id: 'f_b', name: 'Güney' }];
  const mk = (id, title, factionId, km, forces, extra = {}) => ({ id, type: 'marker', title, factionId, geometry: pt(km), forces, ...extra });
  store.raw.items = [
    mk('a1', 'A Ordusu', 'f_a', 0, [{ typeId: 'inf', count: 1000 }]),
    mk('a2', 'Kale', 'f_a', -40, [{ typeId: 'inf', count: 500 }], { fort: 'trench' }),
    mk('a3', 'Batarya', 'f_a', -60, [{ typeId: 'how', count: 12 }]),
    mk('b1', 'B Ordusu', 'f_b', 25, [{ typeId: 'inf', count: 1000 }]),
  ];
  const st = (a, extra = {}) => {
    const s = { a: new Set(a), b: new Set(['b1']), postureA: 'attack', postureB: 'defend', advance: true, ...extra };
    return s;
  };
  return { st };
}
function resetClient(store) {
  store.raw.unitTypes = [];
  store.raw.factions = [];
  store.raw.items = [];
}

test('istemci: kutu varsayilan isaretli, istek advance tasir; "Yeniden simule et" secimi korur', async () => {
  const { battle } = await client();
  assert.deepEqual(battle.advanceParams({ advance: true }), { advance: true });
  assert.deepEqual(battle.advanceParams({ advance: false }), {}, 'kutu kapaliyken alan hic gitmez (istek bugunkuyle ayni)');
  const sides = [{ key: 'A', posture: 'attack', units: [{ itemId: 'a1' }] }, { key: 'B', posture: 'defend', units: [{ itemId: 'b1' }] }];
  assert.equal(battle.paramsOf({ rounds: 6, sides, advance: true }).advance, true);
  assert.equal('advance' in battle.paramsOf({ rounds: 6, sides }), false, 'alani tasimayan eski rapor bugunku gibi kosar');
  assert.equal('advance' in battle.paramsOf({ rounds: 6, sides, advance: false }), false);
  const body = read('public/js/battle.js');
  assert.match(body, /advance: true, \/\/ SPEC-v11 karar 2/, 'pencere durumu isaretli baslar');
  assert.match(body, /advanceBox\.checked = st\.advance;/);
  assert.match(body, /\.\.\.advanceParams\(st\),/);
  assert.match(body, /t\('Birlikleri temas mesafesine yaklaştır', 'Move units into contact'\)/);
  assert.match(body, /t\('En yakın karşı ikon \{km\}', 'Nearest opposing icon \{km\}'/);
  assert.match(body, /t\('≈ \{km\} ilerler', 'advances ≈ \{km\}'/);
  assert.match(body, /el\('h4', \{\}, t\('İlerleme', 'Advance'\)\)/);
  // Motorun notundaki secenek adi pencere metniyle ayni (not ne yapilacagini bu adla soyler)
  const engine = read('shared/combat.js');
  assert.ok(engine.includes('"Birlikleri temas mesafesine yaklaştır"') && engine.includes('"Move units into contact"'));
  // Animasyon: yuruyus tuvalde cizilir, odak sinirina iki uc da girer, serit "Ilerleme" der
  const fx = read('public/js/battlefx.js');
  assert.match(fx, /function scheduleMarch\(view, t0, until\)/);
  assert.match(fx, /scheduleMarch\(run\.view, begin, run\.finishAt\);/);
  assert.match(fx, /t\('İlerleme', 'Advance'\)/);
  // SPEC-v12 3.2: dolasma yolunun ara noktalari (via) da odak sinirina girer
  assert.match(fx, /flatMap\(\(m\) => \[m\.from, m\.to, \.\.\.\(Array\.isArray\(m\.via\) \? m\.via : \[\]\)\]\)/);
});

test('istemci: pencere onizlemesi; mesafe, ilerleme cipi verisi, kapaliyken 15 km uyarisi, uzakta kalan ikon (iki dilli)', async () => {
  const { store, battle, inLang } = await client();
  const { st } = clientWorld(store);
  try {
    // Kutu acik: a1 24 km ilerler, tahkimatli Kale kalir ve ates edemez, batarya menziline gelir
    const on = st(['a1', 'a2', 'a3']);
    on.outlook = battle.battleOutlook(on);
    const a1 = on.outlook.units.get('a1');
    assert.ok(Math.abs(a1.nearKm - 25) < 0.01 && a1.move && Math.abs(a1.move.km - 24) < 0.1 && a1.afterKm <= 1 && !a1.silent);
    const a2 = on.outlook.units.get('a2');
    assert.ok(a2.stay && a2.stay.reason === 'fort' && a2.silent && Math.abs(a2.afterKm - 65) < 0.01);
    const a3 = on.outlook.units.get('a3');
    assert.ok(a3.move && Math.abs(a3.afterKm - 27) < 0.1 && !a3.silent, 'batarya menzilinin yuzde 90\'ina gelir');
    assert.equal(on.outlook.units.get('b1').move, null, 'savunan ilerlemez');
    const tr = inLang('tr', () => battle.advanceAdvice(on));
    assert.deepEqual(tr.map((x) => x.tone), ['info', 'warn']);
    assert.equal(tr[0].text, '2 ikon ilerleyecek, en uzun yol yaklaşık 58 km. Sonuçlar uygulanınca ikonlar haritada yeni yerlerine taşınır. Yolda deniz varsa ikon kara üzerinden dolaşır; yol bulunamazsa ilerlemez ve rapor nedenini yazar.'); // SPEC-v12 3.2
    assert.equal(tr[1].text, 'Bu ikonlar ilerlemeyecek ve ateş edemeyecek: Kale (65 km). Yalnız Taarruzdaki kuvvetin tahkimatsız kara ikonları ilerler; ötekileri elle taşıyın.');
    const en = inLang('en', () => battle.advanceAdvice(on));
    assert.equal(en[0].text, '2 icons will advance, the longest route about 58 km. When the results are applied the icons move to their new positions on the map. If there is sea on the way an icon goes around it over land; if no way is found it does not advance and the report says why.');
    assert.equal(en[1].text, 'These icons will not move up and will not fire: Kale (65 km). Only the unfortified ground icons of an attacking force advance; move the others by hand.');
    // Kutu kapali: 15 km'den uzak dogrudan atisli ikonlar ve menzili yetmeyen batarya icin uyari (S-2, S-5)
    const off = st(['a1', 'a2', 'a3'], { advance: false });
    off.outlook = battle.battleOutlook(off);
    assert.equal(off.outlook.plan.moves.length, 0);
    const warnTr = inLang('tr', () => battle.advanceAdvice(off));
    assert.equal(warnTr.length, 1);
    assert.equal(warnTr[0].tone, 'warn');
    assert.equal(warnTr[0].text, 'Bu ikonlar temas mesafesinin (15 km) ya da kendi menzilinin dışında, ateş edemeyecek: A Ordusu (25 km), Kale (65 km), Batarya (85 km), B Ordusu (25 km). İkonları yaklaştırın ya da "Birlikleri temas mesafesine yaklaştır" kutusunu işaretleyin.');
    const warnEn = inLang('en', () => battle.advanceAdvice(off));
    assert.equal(warnEn[0].text, 'These icons are beyond contact distance (15 km) or their own range and will not fire: A Ordusu (25 km), Kale (65 km), Batarya (85 km), B Ordusu (25 km). Move the icons closer or tick "Move units into contact".');
    // Kimse Taarruzda degil: pencere bunu soyler
    const idle = st(['a1'], { postureA: 'defend' });
    idle.outlook = battle.battleOutlook(idle);
    assert.equal(inLang('tr', () => battle.advanceAdvice(idle))[0].text, 'İlerleme yalnız Taarruz duruşundaki kuvvet için yapılır. Kuvvetlerden birinin duruşunu Taarruz yapın.');
    assert.equal(inLang('en', () => battle.advanceAdvice(idle))[0].text, 'Only a force in the Attack posture moves up. Set one of the forces to Attack.');
    // Zaten temasta: uyari da ozet de yok. Bos secim: hicbir sey
    store.raw.items.find((x) => x.id === 'a1').geometry = pt(24.5);
    const near = st(['a1']);
    near.outlook = battle.battleOutlook(near);
    assert.deepEqual(battle.advanceAdvice(near), []);
    assert.deepEqual(battle.advanceAdvice({ a: new Set(), b: new Set(['b1']), outlook: near.outlook }), []);
    // Plan girdisi motor girdisiyle ayni bicimde: tahkimat tasinir, sayisi 0 ya da turu silinmis satir sayilmaz
    assert.deepEqual(battle.advanceUnit({ id: 'x', geometry: pt(3), fort: 'network', forces: [{ typeId: 'inf', count: 5 }, { typeId: 'inf', count: 0 }, { typeId: 'yok', count: 9 }] }),
      { itemId: 'x', lat: 0, lng: pt(3).coordinates[0], lines: [{ typeId: 'inf', count: 5 }], fort: 'network' });
    assert.equal(battle.advanceUnit({ id: 'x', forces: [] }), null);
  } finally {
    resetClient(store);
  }
});

test('istemci: raporun "Ilerleme" bolumu; ilerleyen ve ilerlemeyen ikonlar nedenleriyle (iki dilli)', async () => {
  const { battle, inLang } = await client();
  const report = {
    advance: true,
    sides: [
      { key: 'A', units: [{ itemId: 'a1', title: 'A Ordusu' }, { itemId: 'a2', title: 'Kale' }, { itemId: 'a3', title: 'Kıyı' }, { itemId: 'a4', title: 'Uzak' }, { itemId: 'a5', title: 'Belirsiz' }] },
      { key: 'B', units: [{ itemId: 'b1', title: 'B Ordusu' }] },
    ],
    moves: [{ itemId: 'a1', from: [0, 0], to: [0.21, 0], km: 24, targetId: 'b1', gapKm: 0.98 }],
    stayed: [
      { itemId: 'a2', reason: 'fort', km: 40 }, { itemId: 'a3', reason: 'water', waterKm: 11.5, targetId: 'b1' },
      { itemId: 'a4', reason: 'far', km: 429 }, { itemId: 'a5', reason: 'unchecked' },
    ],
  };
  const tr = inLang('tr', () => battle.advanceRows(report));
  assert.deepEqual(tr.moves, [{ name: 'A Ordusu', km: '24 km', target: 'B Ordusu', gap: '0,98 km' }]);
  assert.deepEqual(tr.stayed, [
    { name: 'Kale', reason: 'tahkimatlı, yerinde kaldı' },
    { name: 'Kıyı', reason: 'arada deniz var (yolda 11,5 km su)' },
    { name: 'Uzak', reason: 'temas için 429 km ilerlemeliydi; sınır 300 km' },
    { name: 'Belirsiz', reason: 'yolda deniz olup olmadığı denetlenemedi' },
  ]);
  const en = inLang('en', () => battle.advanceRows(report));
  assert.deepEqual(en.moves, [{ name: 'A Ordusu', km: '24 km', target: 'B Ordusu', gap: '0.98 km' }]);
  assert.deepEqual(en.stayed.map((x) => x.reason), [
    'fortified, held its position', 'sea in the way (11.5 km of water on the route)',
    'needed to move 429 km to make contact; the limit is 300 km', 'the route could not be checked for sea',
  ]);
  assert.equal(battle.advanceRows({ sides: [] }), null, 'advance tasimayan raporda bolum yok');
  assert.deepEqual(battle.advanceRows({ advance: true, sides: [] }), { moves: [], stayed: [] });
  // Uyari notlari ayri kutuda, "Etkenler" listesinden ayiklanir
  const body = read('public/js/battle.js');
  assert.match(body, /\(report\.notes \|\| \[\]\)\.filter\(\(n\) => n && n\.warn === true\)/);
  assert.match(body, /\(report\.notes \|\| \[\]\)\.filter\(\(n\) => !\(n && n\.warn === true\)\)/);
  assert.match(body, /warningsBlock\(report\),\s+advanceBlock\(report, again\),/);
});

test('onizleme ile sunucu ayni plani kurar: advanceOutlook = planAdvance (kimin nereye gidecegi ayrismaz)', () => {
  const a = [unit('a1', 0, { inf: 500 }), unit('a2', -9, { inf: 300, mortar: 10 }, { north: 4 }), unit('a3', -50, { how: 12 }), unit('a4', -3, { inf: 100 }, { fort: 'trench' })];
  const b = [unit('b1', 30, { inf: 500 }), unit('b2', 34, { tank: 20 }, { north: 12 })];
  const look = advanceOutlook({ sides: sidesOf(a, b), unitTypes: TYPES });
  const server = plan(a, b);
  assert.deepEqual(look.plan.moves, server.moves);
  assert.deepEqual(look.plan.stayed, server.stayed);
  assert.equal(look.attacking, true);
  for (const m of server.moves) assert.deepEqual(look.units.get(m.itemId).move, m);
  assert.equal(look.units.get('a4').stay.reason, 'fort');
  assert.equal(look.units.get('a4').silent, true, 'tahkimatli ikon 33 km\'de: ates edemez');
  // advance false: plan yok, herkes bugunku yerinde degerlendirilir
  const off = advanceOutlook({ sides: sidesOf(a, b), unitTypes: TYPES, advance: false });
  assert.deepEqual(off.plan.moves, []);
  assert.equal(off.units.get('a1').silent, true);
  assert.equal(off.units.get('a3').silent, true, 'obus 80 km\'de menzil disi');
  assert.equal(off.units.get('a1').afterKm, off.units.get('a1').nearKm);
  assert.deepEqual(advanceOutlook().units.size, 0);
});
