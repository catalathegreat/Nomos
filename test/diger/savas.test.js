// Savas simulasyonu sunucu tarafi (docs/SPEC-v5.md 1 ve 4): veri modeli, yetki, sizinti, iliski denetimi, battle:apply,
// kriz turu / yedek / proje dosyasi tasima, realtime arazi on adimi. Motor ve arazi burada sahtedir (ctx.simulate,
// startServer({ war })): gercek motorun testi test/combat.test.js'te.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import {
  applyOp, newSessionData, makeProfile, upgradeSession, OP_KINDS, BATTLE_SIDE_MAX,
} from '../../server/ops.js';
import { buildFullState, terrainForBattle } from '../../server/realtime.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { filterStateFor, viewOfItem } from '../../shared/visibility.js';
import {
  normalizeFaction, normalizeUnitType, normalizeForces, normalizeRelations, normalizeBattle, normalizeItem, LIMITS,
} from '../../shared/schema.js';
import { relationKey } from '../../shared/units.js';
import { bariyer, bariyerler } from '../yardimcilar/bekle.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
// Yalniz zaman damgasi farki icin (updatedAt); yayin beklemeleri bariyerle (test/bekle.js, plan 19)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const WAR_OPS = [
  'faction:create', 'faction:update', 'faction:delete', 'faction:relation', 'unitType:create', 'unitType:update',
  'unitType:delete', 'battle:simulate', 'battle:strike', 'battle:apply', 'battle:delete',
];

// Her satirin yarisini kaybeden sahte motor. lossOf(line) ile degistirilir.
function fakeSimulate(lossOf = (line) => Math.floor(line.count / 2)) {
  const calls = [];
  const fn = (input) => {
    calls.push(input);
    return {
      id: 'b_motordenid',
      seed: input.seed,
      rounds: input.rounds,
      sides: input.sides.map((side) => ({
        key: side.key,
        posture: side.posture,
        factions: [],
        units: side.units.map((u) => ({
          itemId: u.itemId,
          title: u.title,
          lines: u.lines.map((l) => ({ typeId: l.typeId, name: 'x', category: 'tank', before: l.count, after: l.count - lossOf(l, u), lost: lossOf(l, u) })),
        })),
      })),
      summary: { winner: 'A', text: 'Sonuç', textEn: 'Result' },
      notes: [{ tr: 'Motor notu', en: 'Engine note' }],
      roundsLog: [{ round: 1, events: [{ tr: 'Tur olayı', en: 'Round event' }] }],
      applied: false,
    };
  };
  fn.calls = calls;
  return fn;
}

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Savaş', admin });
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const obs = makeProfile({ username: 'gozlem', displayName: 'Gözlemci', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d, obs);
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const layer = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'İsrail Ordusu', color: '#2563eb' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Lübnan Ordusu', color: '#c2410c' } }).data.faction;
  const tank = run('unitType:create', { unitType: { name: 'Leopard 2A4', category: 'tank', scores: { armor: 83, damage: 71 }, multiplier: 1.4 } }).data.unitType;
  const inf = run('unitType:create', { unitType: { name: 'Milis Bölüğü', category: 'militia', scores: { health: 37 } } }).data.unitType;
  const mk = (extra) => run('item:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(), ...extra } }).data.item;
  const armyA = mk({ title: 'A Ordusu', factionId: fa.id, forcesHidden: true, forces: [{ typeId: tank.id, count: 50 }, { typeId: inf.id, count: 500 }] });
  const armyB = mk({ title: 'B Ordusu', factionId: fb.id, forcesHidden: true, forces: [{ typeId: inf.id, count: 1000 }], geometry: pt(35.6, 33.8) });
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const sim = (ctx = { simulate: fakeSimulate() }, payload = {}) => run('battle:simulate', { sideA: [armyA.id], sideB: [armyB.id], ...payload }, ctx);
  return { s, admin, d, obs, run, layer, fa, fb, tank, inf, mk, armyA, armyB, sim };
}

const itemOf = (s, id) => s.items.find((i) => i.id === id);
const viewOf = (s, p) => filterStateFor(buildFullState(s), p);

// ---------------------------------------------------------------- sema

test('normalizeFaction: tek ad kutusu, renk, sira; bilinmeyen alan atilir', () => {
  const f = normalizeFaction({ name: '  Lübnan Ordusu ', color: '#ABC', nameEn: 'x', description: 'Not', extra: 1 }, 3);
  assert.deepEqual(Object.keys(f).sort(), ['color', 'description', 'id', 'name', 'order']);
  assert.equal(f.name, 'Lübnan Ordusu');
  assert.equal(f.color, '#aabbcc');
  assert.equal(f.order, 3);
  assert.match(f.id, /^f_/);
});

test('normalizeUnitType: puanlar kategoriyle sinirli, sinirlar uygulanir, hedefler null ya da tam', () => {
  const u = normalizeUnitType({
    name: 'F-16', category: 'fighter', scores: { stealth: 140, maneuver: -5, armor: 90 }, multiplier: 9, rangeKm: 99999, notes: 'n'.repeat(5000),
  });
  assert.equal(u.scores.stealth, 100);
  assert.equal(u.scores.maneuver, 0);
  assert.equal(u.scores.damage, 50, 'eksik puan 50');
  assert.equal('armor' in u.scores, false, 'ucagin zirh puani yok');
  assert.equal(u.multiplier, LIMITS.multiplierMax);
  assert.equal(u.rangeKm, LIMITS.rangeKm);
  assert.equal(u.targets, null);
  assert.equal(u.notes.length, LIMITS.notes);
  assert.equal(normalizeUnitType({ category: 'tank' }).rangeKm, 3, 'menzil yoksa kategori varsayilani');
  assert.equal(normalizeUnitType({ category: 'tank', multiplier: 0 }).multiplier, LIMITS.multiplierMin);
  const t = normalizeUnitType({ category: 'tank', targets: { air: 2, infantry: 0.25 } });
  assert.deepEqual(t.targets, { infantry: 0.25, vehicle: 1, air: 1, sea: 0 });
  assert.throws(() => normalizeUnitType({ category: 'lazer' }), (e) => /kategori/.test(e.message) && /category/.test(e.messageEn));
});

test('normalizeForces: gecersiz satir atlanir, ayni tur toplanir, sayi tam ve sinirli, en fazla 60 satir', () => {
  const a = 'u_aaaaaaaa';
  const b = 'u_bbbbbbbb';
  assert.deepEqual(normalizeForces([
    { typeId: a, count: 10.9 }, null, { typeId: 'bozuk', count: 1 }, { typeId: b, count: -4 }, { typeId: a, count: 5 },
  ]), [{ typeId: a, count: 15 }, { typeId: b, count: 0 }]);
  assert.deepEqual(normalizeForces([{ typeId: a, count: 9e9 }, { typeId: a, count: 9e9 }]), [{ typeId: a, count: LIMITS.forceCount }]);
  assert.equal(normalizeForces(Array.from({ length: 80 }, (_, i) => ({ typeId: `u_aaaaaa${String(i).padStart(2, '0')}`, count: 1 }))).length, LIMITS.forceLines);
  assert.deepEqual(normalizeForces('x'), []);
});

test('normalizeRelations: anahtar sirasiz, tarafsiz saklanmaz, gecersiz ve olmayan faction atilir', () => {
  const a = 'f_aaaaaaaa';
  const b = 'f_bbbbbbbb';
  assert.deepEqual(normalizeRelations({ [`${b}|${a}`]: 'hostile' }), { [`${a}|${b}`]: 'hostile' });
  assert.deepEqual(normalizeRelations({ [`${a}|${b}`]: 'neutral', [`${a}|${a}`]: 'ally', x: 'ally', [`${a}|f_cccccccc`]: 'dusman' }), {});
  assert.deepEqual(normalizeRelations({ [`${a}|${b}`]: 'ally' }, new Set([a])), {});
});

test('normalizeBattle: bicimsiz rapor null; duz JSON, prototip anahtari atilir, uygulandi bilgisi korunur', () => {
  assert.equal(normalizeBattle({ sides: [{}] }), null);
  assert.equal(normalizeBattle(null), null);
  const b = normalizeBattle(JSON.parse('{"sides":[{},{}],"__proto__":{"x":1},"ek":"kalir","applied":true,"notes":3}'));
  assert.equal(b.x, undefined);
  assert.equal(Object.getPrototypeOf(b), Object.prototype);
  assert.equal(b.ek, 'kalir');
  assert.equal(b.applied, true);
  assert.deepEqual(b.notes, []);
  assert.match(b.id, /^b_/);
});

test('normalizeItem: savas alanlari yalniz ikonda; bossa alan yazilmaz', () => {
  const base = { layerId: 'l_aaaaaaaa', geometry: pt() };
  const plain = normalizeItem({ ...base, type: 'marker' });
  for (const k of ['factionId', 'forces', 'forcesHidden']) assert.equal(k in plain, false, k);
  const full = normalizeItem({ ...base, type: 'marker', factionId: 'f_aaaaaaaa', forces: [{ typeId: 'u_aaaaaaaa', count: 3 }], forcesHidden: true });
  assert.equal(full.factionId, 'f_aaaaaaaa');
  assert.equal(full.forcesHidden, true);
  const label = normalizeItem({ ...base, type: 'label', factionId: 'f_aaaaaaaa', forces: [{ typeId: 'u_aaaaaaaa', count: 3 }] });
  assert.equal('forces' in label, false);
  const again = normalizeItem(full);
  assert.deepEqual(again.forces, full.forces, 'normalize kararli');
});

// ---------------------------------------------------------------- op'lar

test('yeni op listesi tam ve yeni oturum bos savas alanlariyla baslar', () => {
  for (const k of WAR_OPS) assert.ok(OP_KINDS.includes(k), k);
  const s = newSessionData({ name: 'x' });
  assert.deepEqual([s.factions, s.relations, s.unitTypes, s.battles], [[], {}, [], []]);
});

test('yetki: delege ve gozlemci hicbir savas op\'unu calistiramaz, hic bir sey degismez', () => {
  const { s, d, obs, fa, fb, tank, armyA, armyB } = setup();
  const rev = s.rev;
  const payloads = {
    'faction:create': { faction: { name: 'X' } },
    'faction:update': { id: fa.id, patch: { name: 'X' } },
    'faction:delete': { id: fa.id },
    'faction:relation': { a: fa.id, b: fb.id, relation: 'ally' },
    'unitType:create': { unitType: { name: 'X', category: 'tank' } },
    'unitType:update': { id: tank.id, patch: { name: 'X' } },
    'unitType:delete': { id: tank.id },
    'battle:simulate': { sideA: [armyA.id], sideB: [armyB.id] },
    'battle:strike': { shooters: [armyA.id], target: armyB.id },
    'battle:apply': { id: 'b_yokkimlik' },
    'battle:delete': { id: 'b_yokkimlik' },
  };
  for (const P of [d, obs]) {
    for (const kind of WAR_OPS) {
      assert.throws(() => applyOp(s, P, { kind, ...payloads[kind] }, { simulate: fakeSimulate() }),
        (e) => e.name === 'OpError' && !!e.messageEn, `${P.role} ${kind}`);
    }
  }
  assert.equal(s.rev, rev);
  assert.equal(s.factions.length, 2);
  assert.equal(s.battles.length, 0);
});

test('yetki: delege ve editor oge op\'larinda savas alanlarini yazamaz', () => {
  const { s, admin, d, layer, fa, tank, armyA } = setup();
  // delege olusturma: alanlar atilir
  const own = applyOp(s, d, { kind: 'item:create', item: { type: 'marker', layerId: layer.id, geometry: pt(), title: 'Not', factionId: fa.id, forces: [{ typeId: tank.id, count: 9 }], forcesHidden: true } }).data.item;
  const raw = itemOf(s, own.id);
  for (const k of ['factionId', 'forces', 'forcesHidden']) assert.equal(k in raw, false, k);
  // editor: yalniz savas alani gonderirse reddedilir, baska alanla gelirse savas alani yok sayilir
  applyOp(s, admin, { kind: 'item:update', id: armyA.id, patch: { editors: [d.id] } });
  assert.throws(() => applyOp(s, d, { kind: 'item:update', id: armyA.id, patch: { forces: [] } }), /yetkiniz yok/);
  assert.throws(() => applyOp(s, d, { kind: 'item:update', id: armyA.id, patch: { factionId: '' } }), /yetkiniz yok/);
  applyOp(s, d, { kind: 'item:update', id: armyA.id, patch: { title: 'Yeni ad', forces: [], factionId: '', forcesHidden: false } });
  const now = itemOf(s, armyA.id);
  assert.equal(now.title, 'Yeni ad');
  assert.equal(now.forces.length, 2, 'editor birlikleri silemedi');
  assert.equal(now.factionId, fa.id);
  assert.equal(now.forcesHidden, true, 'delege listeyi acamaz');
});

test('item:update (admin): faction, birlik, gorunurluk; gecersiz bag ve ikon olmayan oge iki dilli hata', () => {
  const { s, run, fb, tank, armyA, layer } = setup();
  const id = armyA.id;
  run('item:update', { id, patch: { factionId: fb.id, forces: [{ typeId: tank.id, count: '12' }], forcesHidden: true } });
  assert.equal(itemOf(s, id).factionId, fb.id);
  assert.deepEqual(itemOf(s, id).forces, [{ typeId: tank.id, count: 12 }]);
  assert.equal(itemOf(s, id).forcesHidden, true);
  run('item:update', { id, patch: { factionId: null, forces: [], forcesHidden: false } });
  for (const k of ['factionId', 'forces', 'forcesHidden']) assert.equal(k in itemOf(s, id), false, k);
  const bilingual = (e) => e.name === 'OpError' && e.messageEn !== e.message;
  assert.throws(() => run('item:update', { id, patch: { factionId: 'f_yokkimlik' } }), bilingual);
  assert.throws(() => run('item:update', { id, patch: { forces: [{ typeId: 'u_yokkimlik', count: 1 }] } }), bilingual);
  assert.throws(() => run('item:update', { id, patch: { forces: 'x' } }), bilingual);
  assert.throws(() => run('item:update', { id, patch: { forces: Array.from({ length: 61 }, () => ({ typeId: tank.id, count: 1 })) } }), /en fazla 60/);
  run('item:update', { id, patch: { forces: [{ typeId: tank.id, count: 99999999 }] } });
  assert.equal(itemOf(s, id).forces[0].count, LIMITS.forceCount);
  const poly = run('item:create', { item: { type: 'label', layerId: layer.id, geometry: pt(), title: 'L' } }).data.item;
  assert.throws(() => run('item:update', { id: poly.id, patch: { forces: [{ typeId: tank.id, count: 1 }] } }), /yalnız ikonlara/);
});

test('faction: olustur, guncelle, sinir; ad bossa kurulur, gecersiz renk reddedilir', () => {
  const { s, run, fa } = setup();
  const blank = run('faction:create', { faction: {} }).data.faction;
  assert.equal(blank.name, 'Taraf 3');
  assert.equal(blank.order, 2);
  run('faction:update', { id: fa.id, patch: { name: '', color: '#123456', description: 'Yeni' } });
  const f = s.factions.find((x) => x.id === fa.id);
  assert.equal(f.name, fa.name, 'bos ad eski adi silmez');
  assert.equal(f.color, '#123456');
  assert.throws(() => run('faction:update', { id: fa.id, patch: { color: 'kirmizi' } }), /Geçersiz renk/);
  assert.throws(() => run('faction:update', { id: 'f_yokkimlik', patch: {} }), /bulunamadı/);
  assert.throws(() => run('faction:create', { faction: { name: 'x'.repeat(LIMITS.name + 1) } }), /en fazla/);
  assert.throws(() => run('faction:create', {}), /eksik/);
  while (s.factions.length < LIMITS.factions) run('faction:create', { faction: { name: 'F' } });
  assert.throws(() => run('faction:create', { faction: { name: 'Fazla' } }), (e) => /100/.test(e.message) && /100/.test(e.messageEn));
});

test('faction:delete: ogelerin bagi bosalir (updatedAt degismez), iliskileri silinir, ogeler ve birlikler kalir', () => {
  const { s, run, fa, fb, armyA } = setup();
  const third = run('faction:create', { faction: { name: 'Üçüncü' } }).data.faction;
  run('faction:relation', { a: fb.id, b: third.id, relation: 'ally' });
  const stamp = itemOf(s, armyA.id).updatedAt;
  const res = run('faction:delete', { id: fa.id });
  assert.equal(res.data.count, 1);
  assert.ok(res.changed.items.has(armyA.id));
  assert.equal(res.changed.relations, true);
  const it = itemOf(s, armyA.id);
  assert.equal('factionId' in it, false);
  assert.equal(it.forces.length, 2);
  assert.equal(it.updatedAt, stamp);
  assert.deepEqual(s.relations, { [relationKey(fb.id, third.id)]: 'ally' });
});

test('faction:relation: sirasiz, tarafsiz silinir, degismeyen deger rev artirmaz, gecersizler reddedilir', () => {
  const { s, run, fa, fb } = setup();
  const key = relationKey(fa.id, fb.id);
  assert.equal(s.relations[key], 'hostile');
  run('faction:relation', { a: fb.id, b: fa.id, relation: 'ceasefire' });
  assert.equal(s.relations[key], 'ceasefire');
  const rev = s.rev;
  assert.equal(run('faction:relation', { a: fa.id, b: fb.id, relation: 'ceasefire' }).readOnly, true);
  assert.equal(s.rev, rev);
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'neutral' });
  assert.equal(key in s.relations, false);
  assert.throws(() => run('faction:relation', { a: fa.id, b: fa.id, relation: 'ally' }), /kendisiyle/);
  assert.throws(() => run('faction:relation', { a: fa.id, b: fb.id, relation: 'dusman' }), /Geçersiz ilişki/);
  assert.throws(() => run('faction:relation', { a: fa.id, b: 'f_yokkimlik', relation: 'ally' }), /bulunamadı/);
});

test('unitType: olustur, kismi puan guncelle, kategori degisince puanlar yeni kategoriye uyar, sinir', () => {
  const { s, run, tank } = setup();
  assert.equal(tank.scores.armor, 83);
  assert.equal(tank.multiplier, 1.4);
  const u = run('unitType:update', { id: tank.id, patch: { scores: { armor: 10 }, rangeKm: 4 } }).data.unitType;
  assert.equal(u.scores.armor, 10);
  assert.equal(u.scores.damage, 71, 'diger puan korunur');
  assert.equal(u.rangeKm, 4);
  const moved = run('unitType:update', { id: tank.id, patch: { category: 'fighter' } }).data.unitType;
  assert.equal(moved.category, 'fighter');
  assert.equal('armor' in moved.scores, false);
  assert.equal(moved.scores.damage, 71);
  assert.throws(() => run('unitType:update', { id: tank.id, patch: { category: 'lazer' } }), (e) => e.name === 'OpError' && /category/.test(e.messageEn));
  assert.equal(s.unitTypes.find((x) => x.id === tank.id).category, 'fighter', 'hatali yama yazilmadi');
  assert.equal(run('unitType:create', { unitType: { category: 'radar' } }).data.unitType.name, 'Radar');
  assert.throws(() => run('unitType:create', { unitType: { name: 'x', category: 'tank', notes: 'n'.repeat(LIMITS.notes + 1) } }), /en fazla/);
  while (s.unitTypes.length < LIMITS.unitTypes) run('unitType:create', { unitType: { name: 'U', category: 'tank' } });
  assert.throws(() => run('unitType:create', { unitType: { name: 'Fazla', category: 'tank' } }), /500/);
});

test('unitType:delete: kullaniliyorsa iki dilli hatayla reddedilir ve kac ogede kullanildigini soyler', () => {
  const { s, run, tank, inf, armyA, armyB } = setup();
  assert.throws(() => run('unitType:delete', { id: inf.id }), (e) => /2 öğede/.test(e.message) && /2 items/.test(e.messageEn));
  assert.throws(() => run('unitType:delete', { id: tank.id }), (e) => /1 öğede/.test(e.message) && /1 item;/.test(e.messageEn) && /that item/.test(e.messageEn));
  assert.equal(s.unitTypes.length, 2);
  run('item:update', { id: armyA.id, patch: { forces: [{ typeId: inf.id, count: 1 }] } });
  run('unitType:delete', { id: tank.id });
  assert.equal(s.unitTypes.length, 1);
  assert.throws(() => run('unitType:delete', { id: tank.id }), /bulunamadı/);
  assert.equal(itemOf(s, armyB.id).forces[0].typeId, inf.id);
});

// ---------------------------------------------------------------- sizinti

test('sizinti: delege ve gozlemci durumunda savas listeleri ve oge alanlari yok; serilestirilmis metinde de yok', () => {
  const { s, d, obs, sim, armyA, tank } = setup();
  sim();
  for (const P of [d, obs]) {
    const v = viewOf(s, P);
    for (const k of ['factions', 'relations', 'unitTypes', 'battles']) assert.equal(k in v, false, k);
    const it = v.items.find((x) => x.id === armyA.id);
    assert.ok(it, 'oge gorunuyor');
    for (const k of ['factionId', 'forces', 'forcesHidden', 'forcesView']) assert.equal(k in it, false, k);
    const text = JSON.stringify(v);
    for (const secret of ['İsrail Ordusu', 'Lübnan Ordusu', 'Leopard 2A4', tank.id, 'Motor notu']) assert.equal(text.includes(secret), false, secret);
  }
  const adminView = viewOf(s, s.profiles[0]);
  assert.equal(adminView.factions.length, 2);
  assert.equal(adminView.unitTypes.length, 2);
  assert.equal(adminView.battles.length, 1);
  assert.equal(Object.keys(adminView.relations).length, 1);
  assert.equal(adminView.items.find((x) => x.id === armyA.id).forces.length, 2);
});

test('ikonu goren taraf birlikleri gorur: varsayilan acik, eski kayit da acik, gizlenince gitmez, ikon gizliyse gitmez', () => {
  const { s, d, obs, run, mk, fa, tank } = setup();
  const it = mk({ title: 'Yeni Tugay', factionId: fa.id, forces: [{ typeId: tank.id, count: 12 }] });
  for (const P of [d, obs]) {
    assert.deepEqual(viewOf(s, P).items.find((x) => x.id === it.id).forcesView, [{ name: 'Leopard 2A4', category: 'tank', count: 12 }], P.role);
  }
  const raw = itemOf(s, it.id);
  raw.forcesVisible = false; // eski surumun yazdigi kayit
  const old = viewOf(s, d).items.find((x) => x.id === it.id);
  assert.equal(old.forcesView.length, 1);
  assert.equal('forcesVisible' in old, false);
  delete raw.forcesVisible;
  run('item:update', { id: it.id, patch: { forcesHidden: true } });
  assert.equal('forcesView' in viewOf(s, d).items.find((x) => x.id === it.id), false);
  run('item:update', { id: it.id, patch: { forcesHidden: false, visibility: { mode: 'admin' } } });
  assert.equal(viewOf(s, d).items.some((x) => x.id === it.id), false);
});

test('sizinti: liste gizli degilse delegeye yalniz forcesView { name, category, count } gider', () => {
  const { s, d, run, armyA, tank, inf } = setup();
  run('item:update', { id: armyA.id, patch: { forcesHidden: false, forces: [{ typeId: tank.id, count: 50 }, { typeId: inf.id, count: 0 }] } });
  const it = viewOf(s, d).items.find((x) => x.id === armyA.id);
  assert.deepEqual(it.forcesView, [{ name: 'Leopard 2A4', category: 'tank', count: 50 }]);
  for (const k of ['factionId', 'forces', 'forcesHidden']) assert.equal(k in it, false, k);
  const text = JSON.stringify(it);
  for (const k of ['scores', 'multiplier', 'rangeKm', 'typeId', tank.id]) assert.equal(text.includes(k), false, k);
  // gorunmeyen ogenin birlikleri gitmez
  run('item:update', { id: armyA.id, patch: { visibility: { mode: 'admin' } } });
  assert.equal(viewOf(s, d).items.some((x) => x.id === armyA.id), false);
  // tek oge yolu ayni sonucu verir; birlik turu verilmezse ozet kurulmaz ama gizli alan yine gitmez
  run('item:update', { id: armyA.id, patch: { visibility: { mode: 'public' } } });
  const layer = s.layers[0];
  assert.deepEqual(viewOfItem(d, itemOf(s, armyA.id), layer, s.unitTypes).forcesView, it.forcesView);
  const bare = viewOfItem(d, itemOf(s, armyA.id), layer);
  assert.equal('forcesView' in bare, false);
  assert.equal('forces' in bare, false);
});

test('sizinti: "delege gozuyle bak" admin tam durumundan ayni suzmeyi uretir', () => {
  const { s, admin, d, run, armyA, armyB } = setup();
  run('item:update', { id: armyA.id, patch: { forcesHidden: false } });
  const raw = filterStateFor(buildFullState(s), admin); // istemcide store.raw budur
  const asDelegate = filterStateFor(raw, d);
  for (const k of ['factions', 'relations', 'unitTypes', 'battles']) assert.equal(k in asDelegate, false, k);
  assert.deepEqual(asDelegate.items.find((x) => x.id === armyA.id).forcesView.map((x) => x.name), ['Leopard 2A4', 'Milis Bölüğü']);
  const b = asDelegate.items.find((x) => x.id === armyB.id);
  for (const k of ['factionId', 'forces', 'forcesHidden', 'forcesView']) assert.equal(k in b, false, k);
});

test('item:update: yalniz gizli savas alani degisince updatedAt sabit; gorunen alan ya da acik liste degisince ilerler', async () => {
  const { s, run, armyA, tank, fb } = setup();
  const stamp = itemOf(s, armyA.id).updatedAt;
  await sleep(3);
  run('item:update', { id: armyA.id, patch: { factionId: fb.id, forces: [{ typeId: tank.id, count: 7 }] } });
  assert.equal(itemOf(s, armyA.id).updatedAt, stamp);
  await sleep(3);
  run('item:update', { id: armyA.id, patch: { forcesHidden: false } });
  assert.ok(itemOf(s, armyA.id).updatedAt > stamp, 'liste acildi');
  const open = itemOf(s, armyA.id).updatedAt;
  await sleep(3);
  run('item:update', { id: armyA.id, patch: { forces: [{ typeId: tank.id, count: 6 }] } });
  assert.ok(itemOf(s, armyA.id).updatedAt > open, 'acik listenin sayisi degisti');
});

// ---------------------------------------------------------------- catisma

test('battle:simulate: motor girdisi SPEC-v5 bicimde, rapor oturuma yazilir, id ve zaman sunucudan', () => {
  const { s, sim, armyA, armyB, fa, tank, inf } = setup();
  const simulate = fakeSimulate();
  const terrain = { [`${armyA.id}|${armyB.id}`]: { available: true, losClear: true } };
  const res = sim({ simulate, terrain }, { postureA: 'dug_in', postureB: 'bilinmeyen', rounds: 99, seed: 1234.7 });
  const input = simulate.calls[0];
  assert.deepEqual(input.sides.map((x) => [x.key, x.posture]), [['A', 'dug_in'], ['B', 'defend']]);
  assert.deepEqual(input.sides[0].units[0], {
    itemId: armyA.id, title: 'A Ordusu', factionId: fa.id, lat: 33.9, lng: 35.5, lines: [{ typeId: tank.id, count: 50 }, { typeId: inf.id, count: 500 }],
  });
  assert.equal(input.rounds, 20);
  assert.equal(input.seed, 1234);
  assert.equal(input.terrain, terrain);
  assert.equal(input.unitTypes, s.unitTypes);
  const b = res.data.battle;
  assert.equal(s.battles[0], b);
  assert.ok(res.changed.battles.has(b.id));
  assert.equal(b.applied, false);
  assert.ok(b.createdAt > 0);
  assert.equal(sim({ simulate }).data.battle.id !== b.id, true, 'ayni motor kimligi yeniden kullanilmaz');
  const dflt = simulate.calls[1];
  assert.equal(dflt.rounds, 6);
  assert.equal(dflt.sides[0].posture, 'attack');
  assert.ok(Number.isInteger(dflt.seed) && dflt.seed >= 0);
});

test('battle:simulate: faction ya da birlik yoksa, oge yoksa, ayni oge iki yandaysa iki dilli hata; rev artmaz', () => {
  const { s, run, sim, mk, armyA, armyB, fa, tank, layer } = setup();
  const rev = () => s.rev;
  const r0 = rev();
  const fails = (payload, re) => assert.throws(() => sim(undefined, payload), (e) => e.name === 'OpError' && re.test(e.message) && e.messageEn !== e.message);
  fails({ sideA: [] }, /en az bir öğe/);
  fails({ sideB: 'x' }, /en az bir öğe/);
  fails({ sideA: ['i_yokkimlik'] }, /bulunamadı/);
  fails({ sideB: [armyA.id] }, /iki yanda/);
  fails({ sideA: Array.from({ length: BATTLE_SIDE_MAX + 1 }, (_, i) => `i_${i}`) }, /en fazla/);
  assert.equal(rev(), r0);
  const noFaction = mk({ title: 'Bağsız', forces: [{ typeId: tank.id, count: 1 }] });
  const noUnits = mk({ title: 'Boş', factionId: fa.id });
  const zero = mk({ title: 'Sıfır', factionId: fa.id, forces: [{ typeId: tank.id, count: 0 }] });
  const label = run('item:create', { item: { type: 'label', layerId: layer.id, geometry: pt(), title: 'Yazı' } }).data.item;
  fails({ sideA: [noFaction.id] }, /"Bağsız" öğesinin tarafı yok/);
  fails({ sideA: [noUnits.id] }, /"Boş" öğesinde birlik yok/);
  fails({ sideA: [zero.id] }, /"Sıfır" öğesinde birlik yok/);
  fails({ sideA: [label.id] }, /ikon değil/);
  assert.throws(() => run('battle:simulate', { sideA: [armyA.id], sideB: [armyB.id] }, {}), /Savaş motoru/);
  assert.throws(() => run('battle:simulate', { sideA: [armyA.id], sideB: [armyB.id] }, { simulate: () => ({ sides: [] }) }), /geçerli bir rapor/);
  assert.equal(s.battles.length, 0);
});

test('battle:simulate iliski denetimi: dusman degilse iliski adiyla hata; force ile rapora not dusulur', () => {
  const { s, run, sim, mk, fa, fb, tank, armyA } = setup();
  const simulate = fakeSimulate();
  for (const [relation, tr, en] of [['ceasefire', /ateşkes var/, /ceasefire/], ['ally', /dost/, /allies/], ['neutral', /tarafsız/, /neutral/]]) {
    run('faction:relation', { a: fa.id, b: fb.id, relation });
    assert.throws(() => sim({ simulate }), (e) => tr.test(e.message) && en.test(e.messageEn) && e.message.includes('Lübnan Ordusu'), relation);
    assert.throws(() => sim({ simulate }, { force: 'evet' }), tr, 'yalniz true zorlar');
    const b = sim({ simulate }, { force: true }).data.battle;
    assert.ok(tr.test(b.notes[0].tr) && en.test(b.notes[0].en) && /Zorlanarak/.test(b.notes[0].tr), 'not rapor basinda');
    assert.equal(b.notes[1].tr, 'Motor notu');
  }
  assert.equal(simulate.calls.length, 3);
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  assert.equal(sim({ simulate }).data.battle.notes.length, 1, 'dusmanda not yok');
  const same = mk({ title: 'Aynı', factionId: fa.id, forces: [{ typeId: tank.id, count: 2 }] });
  assert.throws(() => run('battle:simulate', { sideA: [armyA.id], sideB: [same.id] }, { simulate }), /iki yanda birden/);
  // karsi yanda birden fazla faction: her cift denetlenir
  const third = run('faction:create', { faction: { name: 'Üçüncü' } }).data.faction;
  const other = mk({ title: 'Üçüncü birlik', factionId: third.id, forces: [{ typeId: tank.id, count: 2 }] });
  assert.throws(() => sim({ simulate }, { sideB: [s.items[1].id, other.id] }), /Üçüncü/);
  assert.equal(s.battles.length, 4);
});

test('battles: en fazla 50 rapor, en eski duser ve degisen olarak isaretlenir', () => {
  const { s, sim } = setup();
  const simulate = fakeSimulate();
  const first = sim({ simulate }).data.battle.id;
  let last;
  for (let i = 0; i < LIMITS.battles; i++) last = sim({ simulate });
  assert.equal(s.battles.length, LIMITS.battles);
  assert.equal(s.battles.some((b) => b.id === first), false);
  assert.ok(last.changed.battles.has(first));
});

test('battle:apply: kalan sayilar yazilir, sifir satir kalkar, kayip orani status belirler, rapor uygulandi olur', () => {
  const { s, run, sim, armyA, armyB, tank, inf } = setup();
  const simulate = fakeSimulate((l, u) => {
    if (u.itemId === armyB.id) return 100; // %10 kayip, status degismez
    return l.typeId === tank.id ? l.count : 100; // tank satiri yok olur; 550 -> 400: %27
  });
  const { battle } = sim({ simulate }).data;
  assert.deepEqual(s.items.find((i) => i.id === armyA.id).forces, [{ typeId: tank.id, count: 50 }, { typeId: inf.id, count: 500 }], 'simulasyon haritaya dokunmaz');
  const res = run('battle:apply', { id: battle.id });
  assert.deepEqual(itemOf(s, armyA.id).forces, [{ typeId: inf.id, count: 400 }]);
  assert.deepEqual(itemOf(s, armyB.id).forces, [{ typeId: inf.id, count: 900 }]);
  assert.equal(itemOf(s, armyA.id).status, 'active');
  assert.equal(itemOf(s, armyB.id).status, 'active');
  assert.equal(res.data.count, 2);
  assert.ok(res.changed.items.has(armyA.id) && res.changed.battles.has(battle.id));
  const saved = s.battles.find((b) => b.id === battle.id);
  assert.equal(saved.applied, true);
  assert.ok(saved.appliedAt > 0);
  assert.equal(battle.applied, false, 'rapor nesnesi yerinde degismedi');
});

test('battle:apply: %30 ustu kayip damaged, tam kayip destroyed ve birlikler kalkar; destroyed geri donmez', () => {
  const { s, run, sim, armyA, armyB, inf } = setup();
  const simulate = fakeSimulate((l, u) => (u.itemId === armyA.id ? l.count : Math.ceil(l.count * 0.31)));
  run('battle:apply', { id: sim({ simulate }).data.battle.id });
  assert.equal(itemOf(s, armyA.id).status, 'destroyed');
  assert.equal('forces' in itemOf(s, armyA.id), false);
  assert.equal(itemOf(s, armyB.id).status, 'damaged');
  assert.deepEqual(itemOf(s, armyB.id).forces, [{ typeId: inf.id, count: 690 }]);
  // tam olarak %30: damaged olmaz
  run('item:update', { id: armyB.id, patch: { status: 'active', forces: [{ typeId: inf.id, count: 100 }] } });
  run('item:update', { id: armyA.id, patch: { status: 'destroyed', forces: [{ typeId: inf.id, count: 100 }] } });
  const exact = fakeSimulate((l) => Math.floor(l.count * 0.3) + 0);
  run('battle:apply', { id: sim({ simulate: exact }).data.battle.id });
  assert.equal(itemOf(s, armyB.id).status, 'active');
  // kayip %50: damaged, ama destroyed ogenin durumu degismez
  const half = fakeSimulate((l) => Math.floor(l.count / 2));
  run('battle:apply', { id: sim({ simulate: half }).data.battle.id });
  assert.equal(itemOf(s, armyB.id).status, 'damaged');
  assert.equal(itemOf(s, armyA.id).status, 'destroyed');
});

test('battle:apply: ayni rapor iki kez uygulanamaz, ikinci deneme hicbir sey degistirmez', () => {
  const { s, run, sim, armyA } = setup();
  const { battle } = sim().data;
  run('battle:apply', { id: battle.id });
  const forces = structuredClone(itemOf(s, armyA.id).forces);
  const rev = s.rev;
  assert.throws(() => run('battle:apply', { id: battle.id }), (e) => /zaten uygulandı/.test(e.message) && /already/.test(e.messageEn));
  assert.deepEqual(itemOf(s, armyA.id).forces, forces);
  assert.equal(s.rev, rev);
  assert.throws(() => run('battle:apply', { id: 'b_yokkimlik' }), /bulunamadı/);
});

test('battle:apply: oge ya da sayi rapordan sonra degistiyse uyariyla reddedilir, yarim yazim olmaz', () => {
  const { s, run, sim, armyA, armyB, tank, inf } = setup();
  const stale = (e) => /rapordan sonra değişti/.test(e.message) && /changed after the report/.test(e.messageEn);
  const check = (mutate, undo) => {
    const { battle } = sim().data;
    mutate();
    const before = structuredClone(s.items);
    assert.throws(() => run('battle:apply', { id: battle.id }), stale);
    assert.deepEqual(s.items, before);
    assert.equal(s.battles.find((b) => b.id === battle.id).applied, false);
    undo();
  };
  const original = structuredClone(itemOf(s, armyB.id).forces);
  check(() => run('item:update', { id: armyB.id, patch: { forces: [{ typeId: inf.id, count: 999 }] } }),
    () => run('item:update', { id: armyB.id, patch: { forces: original } }));
  check(() => run('item:update', { id: armyB.id, patch: { forces: [...original, { typeId: tank.id, count: 1 }] } }),
    () => run('item:update', { id: armyB.id, patch: { forces: original } }));
  const geo = structuredClone(itemOf(s, armyB.id).geometry);
  check(() => run('item:update', { id: armyB.id, patch: { geometry: pt(36, 34) } }),
    () => run('item:update', { id: armyB.id, patch: { geometry: geo } }));
  // ad ya da aciklama degisikligi sonucu etkilemez
  const { battle } = sim().data;
  run('item:update', { id: armyA.id, patch: { title: 'Yeni ad' } });
  run('battle:apply', { id: battle.id });
  // baska rapor uygulandiktan sonra eski rapor bayattir
  const first = sim().data.battle;
  const second = sim().data.battle;
  run('battle:apply', { id: first.id });
  assert.throws(() => run('battle:apply', { id: second.id }), stale);
  // silinmis oge
  const third = sim().data.battle;
  run('item:delete', { id: armyB.id });
  assert.throws(() => run('battle:apply', { id: third.id }), /silinmiş/);
});

test('battle:delete: rapor silinir, haritaya dokunmaz; tanimsiz rapor hata', () => {
  const { s, run, sim, armyA } = setup();
  const { battle } = sim().data;
  const res = run('battle:delete', { id: battle.id });
  assert.equal(s.battles.length, 0);
  assert.ok(res.changed.battles.has(battle.id));
  assert.equal(itemOf(s, armyA.id).forces.length, 2);
  assert.throws(() => run('battle:delete', { id: battle.id }), /bulunamadı/);
});

test('oge silinince rapor ayakta kalir; rapor oge adini kendisi tasir', () => {
  const { s, run, sim, armyA } = setup();
  const { battle } = sim().data;
  run('item:delete', { id: armyA.id });
  assert.equal(s.battles[0].id, battle.id);
  assert.equal(s.battles[0].sides[0].units[0].title, 'A Ordusu');
});

// ---------------------------------------------------------------- tasima

test('kriz turu: savas verisi anlik goruntuye girer, geri yuklemede doner; tur gunlugu oturumdan tamamlanir', () => {
  const { s, run, sim, fa, fb, tank, armyA } = setup();
  const { battle } = sim().data;
  const snap = run('snapshot:create', { name: 'T1' }).data.snapshot;
  const stored = s.snapshots.find((n) => n.id === snap.id).data;
  assert.equal(stored.factions.length, 2);
  assert.equal(stored.unitTypes.length, 2);
  assert.equal(Object.keys(stored.relations).length, 1);
  assert.equal(stored.battles[0].id, battle.id);
  assert.equal('roundsLog' in stored.battles[0], false, 'tur gunlugu anlik goruntuyu sisirmez');
  run('battle:apply', { id: battle.id });
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'ceasefire' });
  run('item:update', { id: armyA.id, patch: { forces: [] } });
  run('unitType:delete', { id: tank.id });
  run('faction:create', { faction: { name: 'Sonradan' } });
  const res = run('snapshot:restore', { id: snap.id });
  assert.equal(res.broad, true);
  assert.equal(s.factions.length, 2);
  assert.equal(s.relations[relationKey(fa.id, fb.id)], 'hostile');
  assert.equal(s.unitTypes.length, 2);
  assert.deepEqual(itemOf(s, armyA.id).forces.map((x) => x.count), [50, 500]);
  const back = s.battles.find((b) => b.id === battle.id);
  assert.equal(back.applied, false, 'tura donunce rapor uygulanmamis haline doner');
  assert.equal(back.roundsLog.length, 1, 'gunluk oturumdaki rapordan alindi');
  run('battle:apply', { id: battle.id });
  assert.equal(itemOf(s, armyA.id).forces.length, 2);
});

test('eski kriz turu ve yedek (savas alani yok): bugunku savas verisi korunur, olmayan baglar temizlenir', () => {
  const { s, admin, run, fa, armyA } = setup();
  const data = structuredClone({ layers: s.layers, items: s.items, countries: s.countries, palette: s.palette });
  run('battle:simulate', { sideA: [armyA.id], sideB: [s.items[1].id] }, { simulate: fakeSimulate() });
  applyOp(s, admin, { kind: 'backup:restore', id: '20261107-120000-000' }, { backup: { id: '20261107-120000-000', createdAt: 1, data } });
  assert.equal(s.factions.length, 2);
  assert.equal(s.unitTypes.length, 2);
  assert.equal(s.battles.length, 1);
  assert.equal(Object.keys(s.relations).length, 1);
  assert.equal(itemOf(s, armyA.id).factionId, fa.id);
  // faction ve tur silindikten sonra eski kayit geri yuklenirse baglar sarkmaz
  const lone = { layers: data.layers, countries: {}, items: data.items };
  run('item:update', { id: armyA.id, patch: { forces: [] } });
  run('item:update', { id: s.items[1].id, patch: { forces: [] } });
  for (const u of [...s.unitTypes]) run('unitType:delete', { id: u.id });
  run('faction:delete', { id: fa.id });
  applyOp(s, admin, { kind: 'backup:restore', id: '20261107-120000-000' }, { backup: { id: '20261107-120000-000', createdAt: 1, data: lone } });
  assert.equal('factionId' in itemOf(s, armyA.id), false);
  assert.equal('forces' in itemOf(s, armyA.id), false);
});

test('yedek geri yukleme: kayit savas verisi tasiyorsa onu koyar', () => {
  const { s, admin, run, sim, fb, armyA } = setup();
  sim();
  const data = structuredClone({
    layers: s.layers, items: s.items, countries: s.countries, palette: s.palette, factions: s.factions, relations: s.relations, unitTypes: s.unitTypes, battles: s.battles,
  });
  run('battle:delete', { id: s.battles[0].id });
  run('faction:delete', { id: fb.id });
  applyOp(s, admin, { kind: 'backup:restore', id: '20261107-120000-000' }, { backup: { id: '20261107-120000-000', createdAt: 1, data } });
  assert.equal(s.factions.length, 2);
  assert.equal(s.battles.length, 1);
  assert.equal(s.battles[0].roundsLog.length, 1);
  assert.equal(Object.keys(s.relations).length, 1);
  assert.equal(itemOf(s, armyA.id).forces.length, 2);
});

test('eski oturum: savas alanlari yoksa bos listelerle yuklenir; bozuk kayitlar atlanir, sarkan baglar temizlenir', () => {
  const old = {
    id: 's_eskioturum', name: 'Eski', profiles: [], layers: [], snapshots: [], log: [], tokens: [], groups: [], countries: {},
    items: [{ id: 'i_eskioge01', type: 'marker', layerId: 'l_aaaaaaaa', geometry: pt() }],
  };
  upgradeSession(old, () => {});
  assert.deepEqual([old.factions, old.relations, old.unitTypes, old.battles], [[], {}, [], []]);
  assert.equal(old.items.length, 1);
  const warned = [];
  const mixed = {
    id: 's_karisikolan', name: 'K', profiles: [], layers: [], snapshots: [], log: [], tokens: [], groups: [], countries: {},
    factions: [{ id: 'f_aaaaaaaa', name: 'A' }, 'bozuk', { id: 'f_aaaaaaaa', name: 'Kopya' }],
    unitTypes: [{ id: 'u_aaaaaaaa', category: 'tank', name: 'T' }, { id: 'u_bbbbbbbb', category: 'lazer' }],
    relations: { 'f_aaaaaaaa|f_yokkimlik': 'hostile' },
    battles: [{ sides: 'x' }, { id: 'b_iyirapor1', sides: [{}, {}] }],
    items: [{
      id: 'i_eskioge01', type: 'marker', layerId: 'l_aaaaaaaa', geometry: pt(), factionId: 'f_yokkimlik',
      forces: [{ typeId: 'u_aaaaaaaa', count: 1 }, { typeId: 'u_bbbbbbbb', count: 2 }],
    }],
  };
  upgradeSession(mixed, (m) => warned.push(m));
  assert.deepEqual(mixed.factions.map((f) => f.name), ['A']);
  assert.deepEqual(mixed.unitTypes.map((u) => u.id), ['u_aaaaaaaa']);
  assert.deepEqual(mixed.relations, {});
  assert.deepEqual(mixed.battles.map((b) => b.id), ['b_iyirapor1']);
  assert.equal('factionId' in mixed.items[0], false);
  assert.deepEqual(mixed.items[0].forces, [{ typeId: 'u_aaaaaaaa', count: 1 }]);
  assert.ok(warned.some((m) => /birlik/.test(m)), 'bozuk kayit bildirildi');
});

test('proje dosyasi: savas verisi tasinir; eski dosya bos listelerle acilir; anlik goruntu de tasir', () => {
  const { s, run, sim, armyA } = setup();
  sim();
  run('snapshot:create', { name: 'T1' });
  const { tokens, ...rest } = structuredClone(s);
  const project = { format: PROJECT_FORMAT, version: PROJECT_VERSION, ...rest };
  const imported = sessionFromProject(project);
  assert.equal(imported.factions.length, 2);
  assert.equal(imported.unitTypes.length, 2);
  assert.equal(imported.battles.length, 1);
  assert.deepEqual(imported.relations, s.relations);
  const it = imported.items.find((i) => i.id === armyA.id);
  assert.equal(it.forces.length, 2);
  assert.equal(it.factionId, armyA.factionId);
  assert.equal(imported.snapshots[0].data.factions.length, 2);
  const legacy = structuredClone(project);
  for (const k of ['factions', 'relations', 'unitTypes', 'battles']) {
    delete legacy[k];
    delete legacy.snapshots[0].data[k];
  }
  for (const i of legacy.items) { delete i.factionId; delete i.forces; }
  const old = sessionFromProject(legacy);
  assert.deepEqual([old.factions, old.relations, old.unitTypes, old.battles], [[], {}, [], []]);
  assert.equal('factions' in old.snapshots[0].data, false, 'eski tur bugunku veriyi ezmesin');
  assert.equal('relations' in old.snapshots[0].data, false);
});

test('bulk:import: dis dosyanin faction ve birlik baglari alinmaz', () => {
  const { s, run, fa, tank, layer } = setup();
  const res = run('bulk:import', {
    items: [{ type: 'marker', layerId: layer.id, geometry: pt(), title: 'Dış', factionId: fa.id, forces: [{ typeId: tank.id, count: 1 }], forcesHidden: true }],
  });
  assert.equal(res.data.items, 1);
  const it = s.items.find((x) => x.title === 'Dış');
  for (const k of ['factionId', 'forces', 'forcesHidden']) assert.equal(k in it, false, k);
});

// ---------------------------------------------------------------- arazi on adimi

test('terrainForBattle: her karsilikli cift, A ogesi once; hata ve zaman asimi cifti atlar', async () => {
  const it = (id, lng, lat) => ({ id, geometry: pt(lng, lat) });
  const a = [it('i_a', 35, 33), it('i_b', 36, 34)];
  const b = [it('i_c', 37, 35)];
  const seen = [];
  const out = await terrainForBattle({ a, b }, async (p, q) => { seen.push([p, q]); return { available: true, distanceKm: 1 }; });
  assert.deepEqual(Object.keys(out).sort(), ['i_a|i_c', 'i_b|i_c']);
  assert.deepEqual(seen[0], [{ lat: 33, lng: 35 }, { lat: 35, lng: 37 }]);
  const partial = await terrainForBattle({ a, b }, async (p) => {
    if (p.lat === 33) throw new Error('ag yok');
    return { available: true };
  });
  assert.deepEqual(Object.keys(partial), ['i_b|i_c']);
  const started = Date.now();
  const late = await terrainForBattle({ a, b }, () => new Promise(() => {}), 30);
  assert.deepEqual(late, {});
  assert.ok(Date.now() - started < 2000);
});

// ---------------------------------------------------------------- canli

async function withServer({ war }, fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-savas-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, war });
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
    c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
    c.patches = (from = 0) => c.msgs.slice(from).filter((m) => m.event === 'patch').map((m) => m.data);
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
    socks.push(sock);
  });
  try {
    const created = await post('/api/sessions', { name: 'Canlı', adminUsername: 'masa', adminPassword: 'savas-sifre-1' });
    const admin = await connect(created.token);
    const layer = (await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    await admin.ok('profile:create', { username: 'delege', password: 'savas-sifre-2', role: 'delegate', canEdit: true });
    const logged = await post('/api/login', { code: created.code, username: 'delege', password: 'savas-sifre-2' });
    const delegate = await connect(logged.token);
    await fn({ srv, base, admin, delegate, layer, created, connect, post });
  } finally {
    for (const sock of socks) sock.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function buildArmies(admin, layer) {
  const fa = (await admin.ok('faction:create', { faction: { name: 'Gizli Ordu A' } })).faction;
  const fb = (await admin.ok('faction:create', { faction: { name: 'Gizli Ordu B' } })).faction;
  const tank = (await admin.ok('unitType:create', { unitType: { name: 'Gizli Tank', category: 'tank', scores: { armor: 77 } } })).unitType;
  const mk = async (title, factionId, lng) => (await admin.ok('item:create', {
    item: { type: 'marker', layerId: layer.id, title, factionId, geometry: pt(lng), forcesHidden: true, forces: [{ typeId: tank.id, count: 100 }] },
  })).item;
  const a = await mk('A', fa.id, 35);
  const b = await mk('B', fb.id, 35.2);
  await admin.ok('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  return { fa, fb, tank, a, b };
}

const noWar = (text) => {
  for (const secret of ['Gizli Ordu', 'Gizli Tank', 'factionId', '"forces"', 'forcesHidden', 'unitTypes', 'battles', 'relations']) {
    assert.equal(text.includes(secret), false, `${secret}: ${text.slice(0, 400)}`);
  }
};

test('canli: admin yamasi savas alanlarini tasir; delegeye hicbir yamada, durumda ya da yanitta gitmez', async () => {
  const simulate = fakeSimulate();
  const pairs = [];
  const pairTerrain = async (p, q) => { pairs.push([p, q]); return { available: true, distanceKm: 18, losClear: false }; };
  await withServer({ war: { simulateBattle: simulate, pairTerrain } }, async ({ admin, delegate, layer, base, connect, created }) => {
    const mark = admin.msgs.length;
    const { fa, fb, tank, a, b } = await buildArmies(admin, layer);
    await bariyer(admin);
    const ap = admin.patches(mark);
    assert.ok(ap.some((p) => p.factions?.upsert?.some((f) => f.id === fa.id)));
    assert.ok(ap.some((p) => p.unitTypes?.upsert?.some((u) => u.id === tank.id)));
    assert.ok(ap.some((p) => p.relations && Object.values(p.relations).includes('hostile')));
    assert.equal(admin.state().factions.length, 0, 'ilk durumda alan vardi');
    // arazi on adimi ve rapor
    const res = await admin.ok('battle:simulate', { sideA: [a.id], sideB: [b.id], seed: 5 });
    assert.equal(pairs.length, 1);
    assert.deepEqual(pairs[0][0], { lat: 33.9, lng: 35 });
    assert.deepEqual(simulate.calls[0].terrain, { [`${a.id}|${b.id}`]: { available: true, distanceKm: 18, losClear: false } });
    assert.equal(res.battle.applied, false);
    await bariyer(admin);
    assert.ok(admin.patches().some((p) => p.battles?.upsert?.some((x) => x.id === res.battle.id)));
    await admin.ok('battle:apply', { id: res.battle.id });
    await admin.ok('battle:delete', { id: res.battle.id });
    await admin.ok('faction:delete', { id: fb.id });
    await bariyerler(admin, delegate);
    assert.ok(admin.patches().some((p) => p.factions?.remove?.includes(fb.id)));
    assert.ok(admin.patches().some((p) => p.battles?.remove?.includes(res.battle.id)));
    // delegenin aldigi her sey
    noWar(JSON.stringify(delegate.msgs));
    // yeniden baglanan admin her seyi tam durumda alir, yeni delege almaz
    const again = await connect(admin.sock.auth.token);
    assert.equal(again.state().factions.length, 1);
    assert.equal(again.state().unitTypes.length, 1);
    assert.ok(base);
    assert.ok(created.code);
  });
});

test('canli: yalniz gizli savas degisikligi delegeye yama gondermez; acik liste forcesView tasir, tur degisince tazelenir', async () => {
  await withServer({ war: { simulateBattle: fakeSimulate() } }, async ({ admin, delegate, layer }) => {
    const { fb, tank, a } = await buildArmies(admin, layer);
    await bariyerler(admin, delegate);
    let mark = delegate.msgs.length;
    await admin.ok('item:update', { id: a.id, patch: { factionId: fb.id, forces: [{ typeId: tank.id, count: 80 }] } });
    await bariyer(delegate);
    assert.equal(delegate.patches(mark).length, 0, 'gormedigi degisiklik yama olmaz');
    await admin.ok('item:update', { id: a.id, patch: { forcesHidden: false } });
    await bariyer(delegate);
    const opened = delegate.patches(mark).flatMap((p) => p.items?.upsert || []).find((x) => x.id === a.id);
    assert.deepEqual(opened.forcesView, [{ name: 'Gizli Tank', category: 'tank', count: 80 }]);
    for (const k of ['factionId', 'forces', 'forcesHidden']) assert.equal(k in opened, false, k);
    mark = delegate.msgs.length;
    await admin.ok('unitType:update', { id: tank.id, patch: { name: 'Yeni Ad', scores: { armor: 11 } } });
    await bariyer(delegate);
    const renamed = delegate.patches(mark).flatMap((p) => p.items?.upsert || []).find((x) => x.id === a.id);
    assert.deepEqual(renamed.forcesView, [{ name: 'Yeni Ad', category: 'tank', count: 80 }]);
    assert.equal(JSON.stringify(delegate.patches(mark)).includes('armor'), false);
    // puan degisikligi ozetini degistirmez: yama yok
    mark = delegate.msgs.length;
    await admin.ok('unitType:update', { id: tank.id, patch: { scores: { armor: 12 } } });
    await bariyer(delegate);
    assert.equal(delegate.patches(mark).length, 0);
    await admin.ok('item:update', { id: a.id, patch: { forcesHidden: true } });
    await bariyer(delegate);
    const closed = delegate.patches(mark).flatMap((p) => p.items?.upsert || []).find((x) => x.id === a.id);
    assert.equal('forcesView' in closed, false);
  });
});

test('canli: delege catisma baslatamaz, ag isi yaptiramaz; ack gizli veri tasimaz; battle:apply status degisimi delegeye gider', async () => {
  let terrainCalls = 0;
  const simulate = fakeSimulate((l) => l.count);
  const pairTerrain = async () => { terrainCalls++; return { available: false }; };
  await withServer({ war: { simulateBattle: simulate, pairTerrain } }, async ({ admin, delegate, layer }) => {
    const { a, b } = await buildArmies(admin, layer);
    const denied = await delegate.op('battle:simulate', { sideA: [a.id], sideB: [b.id] });
    assert.equal(denied.ok, false);
    assert.match(denied.error, /yalnız Kriz Masası/);
    assert.ok(denied.errorEn);
    assert.equal(terrainCalls, 0);
    assert.equal(simulate.calls.length, 0);
    // delege kendi ogesini gunceller: ack'te savas alani yok
    const own = await delegate.ok('item:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(), title: 'Not', factionId: 'f_aaaaaaaa' } });
    assert.equal('factionId' in own.item, false);
    const res = await admin.ok('battle:simulate', { sideA: [a.id], sideB: [b.id] });
    const mark = delegate.msgs.length;
    await admin.ok('battle:apply', { id: res.battle.id });
    await bariyer(delegate);
    const items = delegate.patches(mark).flatMap((p) => p.items?.upsert || []);
    assert.deepEqual(items.map((x) => x.status), ['destroyed', 'destroyed']);
    noWar(JSON.stringify(delegate.msgs));
  });
});

test('canli: gecersiz catisma araziyi beklemez; arazi hatasi simulasyonu durdurmaz; motor yuklenemezse iki dilli hata', async () => {
  let terrainCalls = 0;
  const simulate = fakeSimulate();
  const pairTerrain = async () => { terrainCalls++; throw new Error('ag yok'); };
  await withServer({ war: { simulateBattle: simulate, pairTerrain } }, async ({ admin, layer }) => {
    const { a, b, fa, fb } = await buildArmies(admin, layer);
    await admin.ok('faction:relation', { a: fa.id, b: fb.id, relation: 'ceasefire' });
    const refused = await admin.op('battle:simulate', { sideA: [a.id], sideB: [b.id] });
    assert.equal(refused.ok, false);
    assert.match(refused.error, /ateşkes var/);
    assert.match(refused.errorEn, /ceasefire/);
    assert.equal(terrainCalls, 0, 'gecersiz istek ag beklemez');
    const forced = await admin.ok('battle:simulate', { sideA: [a.id], sideB: [b.id], force: true });
    assert.equal(terrainCalls, 1);
    assert.deepEqual(simulate.calls[0].terrain, {}, 'arazi yoksa motor duz arazi varsayar');
    assert.match(forced.battle.notes[0].tr, /ateşkes/);
  });
  const broken = () => Promise.reject(new Error('modul yok'));
  await withServer({ war: broken }, async ({ admin, layer }) => {
    const { a, b } = await buildArmies(admin, layer);
    const r = await admin.op('battle:simulate', { sideA: [a.id], sideB: [b.id] });
    assert.equal(r.ok, false);
    assert.match(r.error, /Savaş motoru/);
    assert.match(r.errorEn, /combat engine/);
  });
});

test('canli: proje dosyasi disa aktarilir, ice aktarilan oturum savas verisini tasir, diske yazilip geri okunur', async () => {
  await withServer({ war: { simulateBattle: fakeSimulate() } }, async ({ srv, base, admin, layer, created, post }) => {
    const { a, b } = await buildArmies(admin, layer);
    await admin.ok('battle:simulate', { sideA: [a.id], sideB: [b.id] });
    const res = await fetch(`${base}/api/sessions/${created.sessionId}/export`, { headers: { Authorization: `Bearer ${created.token}` } });
    const project = await res.json();
    assert.equal(project.factions.length, 2);
    assert.equal(project.unitTypes.length, 1);
    assert.equal(project.battles.length, 1);
    assert.equal(Object.keys(project.relations).length, 1);
    const imported = await post('/api/sessions/import', { project });
    const copy = srv.db.get(imported.sessionId);
    assert.equal(copy.factions.length, 2);
    assert.equal(copy.battles.length, 1);
    assert.equal(copy.items.find((i) => i.id === a.id).forces[0].count, 100);
    await srv.db.flush();
    const onDisk = JSON.parse(fs.readFileSync(path.join(srv.db.dir, `${created.sessionId}.json`), 'utf8'));
    assert.equal(onDisk.factions.length, 2);
    assert.equal(onDisk.battles.length, 1);
  });
});

test('canli: otomatik yedek savas verisini tasir', async () => {
  await withServer({ war: { simulateBattle: fakeSimulate() } }, async ({ srv, admin, layer, created }) => {
    const { a, b } = await buildArmies(admin, layer);
    await admin.ok('battle:simulate', { sideA: [a.id], sideB: [b.id] });
    const made = await srv.backups.backupSession(srv.db.get(created.sessionId), { force: true });
    const doc = await srv.backups.read(created.sessionId, made.id);
    assert.equal(doc.data.items.find((i) => i.id === a.id).forces[0].count, 100, 'oge birlikleri yedekte');
    assert.equal(doc.data.factions.length, 2);
    assert.equal(doc.data.unitTypes.length, 1);
    assert.equal(Object.keys(doc.data.relations).length, 1);
    assert.equal(doc.data.battles.length, 1);
  });
});

test('canli: yedege donus silinen faction, tur, iliski ve raporu geri getirir, sonra eklenen faction gider', async () => {
  await withServer({ war: { simulateBattle: fakeSimulate() } }, async ({ srv, admin, layer, created }) => {
    const { fa, tank, a, b } = await buildArmies(admin, layer);
    const report = (await admin.ok('battle:simulate', { sideA: [a.id], sideB: [b.id] })).battle;
    const made = await srv.backups.backupSession(srv.db.get(created.sessionId), { force: true });
    await admin.ok('battle:delete', { id: report.id });
    await admin.ok('item:update', { id: a.id, patch: { forces: [] } });
    await admin.ok('item:update', { id: b.id, patch: { forces: [] } });
    await admin.ok('unitType:delete', { id: tank.id });
    await admin.ok('faction:delete', { id: fa.id });
    await admin.ok('faction:create', { faction: { name: 'Yedekten sonra' } });
    await admin.ok('backup:restore', { id: made.id });
    const s = srv.db.get(created.sessionId);
    assert.deepEqual(s.factions.map((f) => f.name).sort(), ['Gizli Ordu A', 'Gizli Ordu B']);
    assert.deepEqual(s.unitTypes.map((u) => u.id), [tank.id]);
    assert.equal(Object.keys(s.relations).length, 1);
    assert.deepEqual(s.battles.map((x) => x.id), [report.id]);
    const back = s.items.find((i) => i.id === a.id);
    assert.equal(back.factionId, fa.id, 'faction bagi kalir');
    assert.deepEqual(back.forces, [{ typeId: tank.id, count: 100 }]);
  });
});
