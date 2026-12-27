// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v21 2: ucak gemisi (kategori carrier, ates
// bicimi carrier). Hava grubunun menzil icinde ucak gibi saldirmasi, SAM ve karsilama onlemesi, uzaktan "Uçak gemisi hava
// saldırısı", geminin deniz hedefi olarak hasar almasi, plan, sunucu, notr esdegerlik ve eski oturum. Kartlar ve sayilar
// oyun dengesidir, gercek silah verisi yoktur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simulateBattle, outcomeOf, CARRIER_WING } from '../../shared/combat.js';
import { STRIKE_CATEGORIES, strikePlan, canStrikeWith, canIntercept, INTERCEPT_KM } from '../../shared/strike.js';
import { normalizeUnitType } from '../../shared/schema.js';
import { UNIT_CATEGORIES, unitCategory, defaultScores, combatValue } from '../../shared/units.js';
import { repairableOf } from '../../shared/combat-factors.js';
import { tallyReports } from '../../shared/casualty.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { scenarios } from '../yardimcilar/savas-senaryo.js';

const ROOT = new URL('../../', import.meta.url);
const src = (rel) => readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

const KM = 111.19; // ekvatorda bir boylam derecesi
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const lines = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
const unit = (itemId, km, spec, extra = {}) => ({
  itemId, title: itemId, factionId: `f${itemId[0]}`, lat: 0, lng: km / KM, lines: lines(spec), ...extra,
});
const unitOf = (r, itemId) => r.sides.flatMap((s) => s.units).find((u) => u.itemId === itemId);
const lineOf = (r, itemId, typeId) => unitOf(r, itemId).lines.find((l) => l.typeId === typeId);
const TYPES = [
  card('cv', 'carrier'), card('cv0', 'carrier', { command: 0 }), card('cv100', 'carrier', { command: 100 }),
  card('tank', 'tank'), card('inf', 'infantry'), card('sam', 'sam'), card('aa', 'aa_gun'), card('radar', 'radar'),
  card('jet', 'fighter'), card('ms', 'missile_ship'), card('kam', 'loitering_munition'),
];
const battle = (A, B, opts = {}) => simulateBattle({
  sides: [{ key: 'A', posture: 'attack', units: A }, { key: 'B', posture: opts.postureB || 'defend', units: B }],
  unitTypes: opts.types || TYPES, rounds: opts.rounds ?? 6, seed: opts.seed ?? 1, ...(opts.balance ? { balance: opts.balance } : {}),
});
const strike = (A, B, opts = {}) => simulateBattle({
  mode: 'strike', approach: opts.approach || 'standoff',
  sides: [{ key: 'A', posture: 'attack', units: A }, { key: 'B', posture: 'defend', units: B }],
  unitTypes: opts.types || TYPES, rounds: opts.rounds ?? 1, seed: opts.seed ?? 1, ...(opts.balance ? { balance: opts.balance } : {}),
});
const wingOf = (r, itemId = 'a0') => (r.carrier || []).find((x) => x.itemId === itemId);
const avg = (n, fn) => { let sum = 0; for (let i = 1; i <= n; i++) sum += fn(i); return sum / n; };
const NAKED = { tank: 20, inf: 200 };
const DEFENDED = { tank: 20, inf: 200, sam: 6, aa: 6, radar: 1 };

// ---------------------------------------------------------------- kategori

test('kategori: carrier listenin sonunda, orkestrator tanimiyla birebir; uzaktan vurabilir, gemi onarilir', () => {
  const keys = UNIT_CATEGORIES.map((c) => c.key);
  assert.equal(keys.at(-1), 'carrier');
  assert.equal(keys.at(-2), 'loitering_munition', 'kamikaze IHA yerinde kaldi');
  const c = unitCategory('carrier');
  assert.equal(c.label, 'Uçak gemisi');
  assert.equal(c.labelEn, 'Aircraft carrier');
  assert.deepEqual([c.group, c.targetClass, c.fire, c.rangeKm], ['sea', 'sea', 'carrier', 600]);
  assert.deepEqual(c.attrs, ['health', 'armor', 'damage', 'detection', 'countermeasures', 'speed', 'command']);
  assert.deepEqual(c.weights, { health: 1.3, damage: 1.4, detection: 1.2, armor: 0.8, countermeasures: 0.9, speed: 0.4, command: 1.0 });
  assert.deepEqual(c.targets, { infantry: 0.5, vehicle: 0.8, air: 1, sea: 1 });
  assert.ok(STRIKE_CATEGORIES.has('carrier'));
  assert.equal(combatValue(card('c', 'carrier')), 50);
  const u = normalizeUnitType({ name: 'C', category: 'carrier', scores: { command: 90, stealth: 40 } });
  assert.deepEqual(Object.keys(u.scores), c.attrs);
  assert.equal(u.rangeKm, 600);
  assert.ok(repairableOf('carrier', 1) >= 0 && repairableOf('carrier', 10) > 0, 'gemi onarilabilir');
  assert.ok(canIntercept(c, 1), 'hava grubu ucusu karsilar');
});

// ---------------------------------------------------------------- hava grubu menzil icinde saldirir

test('hava grubu: menzildeki hedefe ucak gibi saldirir; menzil disinda saldirmaz, kartin menzili gecerli', () => {
  const r = battle([unit('a0', 0, { cv: 1 })], [unit('b0', 300, NAKED)]);
  const w = wingOf(r);
  assert.ok(w, 'rapor hava grubu satiri tasir');
  assert.equal(w.aircraft, CARRIER_WING.base + CARRIER_WING.perCommand * 50, 'komuta 50: hava grubu buyuklugu');
  assert.ok(w.flown > 0);
  assert.ok(w.inflicted > 0, `verdirilen ${w.inflicted}`);
  assert.ok(lineOf(r, 'b0', 'tank').lost + lineOf(r, 'b0', 'inf').lost > 0, 'hedef kayip verdi');
  assert.ok(r.replay.rounds.some((x) => x.shots.some((s) => s.from === 'a0' && s.to === 'b0' && s.fx === 'strike')), 'animasyonda hava saldirisi');
  assert.ok(r.notes.some((n) => n.tr.startsWith('Uçak gemisi hava saldırısı: a0 / cv hava grubu') && n.en.startsWith('Carrier air strike: a0 / cv air wing')));
  // Rapor tablosunda gemi satiri tek: hava grubu ayri satir olmaz, gemi kayip vermez
  assert.equal(unitOf(r, 'a0').lines.length, 1);
  assert.deepEqual([lineOf(r, 'a0', 'cv').before, lineOf(r, 'a0', 'cv').after], [1, 1]);
  assert.ok(unitOf(r, 'a0').ammoAfter < 100, 'hava grubu cephane harcar');

  const far = battle([unit('a0', 0, { cv: 1 })], [unit('b0', 700, NAKED)]);
  assert.equal(far.carrier, undefined);
  assert.equal(lineOf(far, 'b0', 'tank').lost, 0);
  assert.ok(far.notes.some((n) => /Menzil dışı kaldı: a0 \/ cv hava grubu/.test(n.tr) && /Out of range: a0 \/ cv air wing/.test(n.en)));
  const types = [card('cv', 'carrier', {}, { rangeKm: 800 }), ...TYPES.slice(1)];
  assert.ok(wingOf(battle([unit('a0', 0, { cv: 1 })], [unit('b0', 700, NAKED)], { types })).inflicted > 0, 'kartin menzili gecerli');
});

test('hava grubu: cephanesi biten gemide ucaklar kalkmaz; not iki dilli', () => {
  const r = battle([unit('a0', 0, { cv: 1 }, { ammo: 0 })], [unit('b0', 300, NAKED)], { balance: {} });
  assert.equal(r.carrier, undefined);
  assert.equal(lineOf(r, 'b0', 'tank').lost + lineOf(r, 'b0', 'inf').lost, 0);
  assert.ok(r.notes.some((n) => n.tr === 'Cephanesiz: a0 / cv hava grubu ateş edemedi, uçaklar kalkmadı.'
    && n.en === 'Out of ammunition: a0 / cv air wing could not fire, the aircraft stayed on the ground.'));
});

test('hava grubu: komuta buyuklugu, hasar vurus gucunu belirler', () => {
  const run = (id) => battle([unit('a0', 0, { [id]: 1 })], [unit('b0', 300, NAKED)]);
  assert.ok(wingOf(run('cv100')).aircraft > wingOf(run('cv')).aircraft && wingOf(run('cv')).aircraft > wingOf(run('cv0')).aircraft);
  assert.ok(wingOf(run('cv100')).inflicted > wingOf(run('cv0')).inflicted);
  const dmg = (v) => avg(6, (seed) => {
    const types = [card('x', 'carrier', { damage: v }), card('tank', 'tank'), card('inf', 'infantry')];
    return wingOf(battle([unit('a0', 0, { x: 1 })], [unit('b0', 300, NAKED)], { types, seed })).inflicted;
  });
  assert.ok(dmg(100) > dmg(0), `hasar 100: ${dmg(100)} / 0: ${dmg(0)}`);
});

// ---------------------------------------------------------------- SAM onlemesi

test('SAM ve ucaksavar hava grubunu onler: ucak duser, verdirilen kayip azalir; gemi batmaz', () => {
  const naked = avg(8, (seed) => wingOf(battle([unit('a0', 0, { cv: 1 })], [unit('b0', 300, NAKED)], { seed })).inflicted);
  const runs = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => battle([unit('a0', 0, { cv: 1 })], [unit('b0', 300, DEFENDED)], { seed }));
  const lost = runs.reduce((n, r) => n + wingOf(r).lost, 0);
  const defended = avg(8, (i) => wingOf(runs[i - 1]).inflicted);
  assert.ok(lost > 0, 'hava savunmasi ucak dusurdu');
  assert.ok(defended < naked, `savunmali ${defended} / savunmasiz ${naked}`);
  const r = runs.find((x) => wingOf(x).lost > 0);
  assert.ok(wingOf(r).lost <= wingOf(r).aircraft);
  // Hava grubunun kaybi soyuttur: gemi sayisi, kayip orani, yok edilme ve bilanco degismez
  assert.deepEqual([lineOf(r, 'a0', 'cv').after, lineOf(r, 'a0', 'cv').lost], [1, 0]);
  assert.equal(r.sides[0].lossPct, 0);
  assert.equal(r.sides[0].wiped, false);
  assert.equal(r.replay.ends.some((e) => e.itemId === 'a0'), false);
  // Adim gunlugu hava grubunun kaybini ayri adla yazar
  const log = r.roundsLog.flatMap((x) => x.events);
  assert.ok(log.some((e) => /^a0 \/ cv hava grubu: \d+ uçak düştü \(başlıca /.test(e.tr) && /^a0 \/ cv air wing: \d+ aircraft lost \(mainly /.test(e.en)));
  // Not: dusen ucak sayisi
  assert.ok(r.notes.some((n) => n.tr.includes(`hava savunması ve karşılama ${wingOf(r).lost} uçağı düşürdü`)));
});

test('karsilama: dusman savas ucaklari hava grubuyla it dalasina girer; hava grubu dusman ucagini da vurur', () => {
  const r = battle([unit('a0', 0, { cv: 1 })], [unit('b0', 300, { tank: 10 }), unit('b1', 320, { jet: 8 })]);
  const jets = lineOf(r, 'b1', 'jet');
  assert.ok(jets.lost > 0, 'hava grubu onceligi hava 1: dusman ucagini vurdu');
});

// ---------------------------------------------------------------- gemi deniz hedefi

test('gemi buyuk bir deniz hedefidir: fuze gemisi onu vurur, can puani dayanikliligi belirler, hasar onarilabilir', () => {
  const hit = (health) => {
    const types = [card('cv', 'carrier', { health }), card('ms', 'missile_ship')];
    return avg(10, (seed) => lineOf(battle([unit('a0', 0, { cv: 4 })], [unit('b0', 100, { ms: 12 })], { types, seed, rounds: 6 }), 'a0', 'cv').lost);
  };
  const weak = hit(0);
  const strong = hit(100);
  assert.ok(weak > 0, `can 0: ${weak}`);
  assert.ok(strong < weak, `can 100: ${strong} / can 0: ${weak}`);
  // Uzaktan vurusun hedefi olan gemi: hava grubu hedefte havalanmaz, gemi vurulur
  const r = strike([unit('a0', 0, { ms: 30 })], [unit('b0', 100, { cv: 4 })], { rounds: 3 });
  assert.equal(r.carrier, undefined, 'hedefin hava grubu ucmaz');
  assert.equal(unitOf(r, 'b0').lines.length, 1);
  const sunk = avg(10, (seed) => lineOf(strike([unit('a0', 0, { ms: 30 })], [unit('b0', 100, { cv: 4 })], { rounds: 3, seed }), 'b0', 'cv').lost);
  assert.ok(sunk > 0.5, `uzaktan vurulan gemi ${sunk}`);
});

test('batan gemi: ikon yok edilir (havadaki hava grubu sonucu degistirmez); ucaklari gemiyle gider, sonraki adimda ucmaz', () => {
  const types = [card('cvw', 'carrier', { health: 0, armor: 0 }), card('ms', 'missile_ship'), card('tank', 'tank')];
  let sunk = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const r = battle([unit('a0', 0, { cvw: 1 })], [unit('b0', 100, { ms: 6 })], { types, seed, postureB: 'attack' });
    if (lineOf(r, 'a0', 'cvw').after !== 0) continue;
    sunk += 1;
    assert.equal(r.sides[0].wiped, true, `tohum ${seed}: gemisi batan yan yok edildi`);
    assert.ok(r.replay.ends.some((e) => e.itemId === 'a0' && e.fate === 'destroyed'));
  }
  assert.ok(sunk >= 3, `batan ${sunk}`);
  // Iki gemiden biri ilk adimda batarsa hava grubu yariya iner: ucak sayisi kalan gemiyle sinirli
  const two = [card('cvw', 'carrier', { health: 0, armor: 0 }), card('tank', 'tank'), card('ms', 'missile_ship')];
  const r = battle([unit('a0', 0, { cvw: 2 })], [unit('b0', 100, { ms: 3, tank: 5 })], { types: two, seed: 2, rounds: 6, postureB: 'attack' });
  const w = wingOf(r);
  assert.ok(lineOf(r, 'a0', 'cvw').after < 2 && r.roundsPlayed > 1, 'senaryo: gemi catisma bitmeden batti');
  assert.ok(w.withShip >= 11, `batan gemiyle giden ucak ${w.withShip}`);
  assert.ok(w.lost + w.withShip <= w.aircraft);
  assert.ok(w.lost <= 2, 'batan gemiyle giden ucak dusurulmus sayilmaz');
  assert.ok(r.notes.some((n) => n.tr.includes('uçak batan gemiyle birlikte gitti') && n.en.includes('went down with the sunken ship')));
  assert.ok(r.roundsLog.every((x) => x.events.every((e) => !/hava grubu: 1[0-9] uçak/.test(e.tr))), 'gunluk gemiyle gideni dusurulme yazmaz');
});

// ---------------------------------------------------------------- uzaktan saldiri

test('uzaktan: yalniz ucak gemisi vurursa "Uçak gemisi hava saldırısı"; ozet, attack alani, dusen ucak', () => {
  const r = strike([unit('a0', 0, { cv: 1 })], [unit('b0', 300, NAKED)]);
  assert.equal(r.mode, 'strike');
  assert.equal(r.attack, 'carrier');
  assert.equal(outcomeOf(r), 'strike');
  assert.match(r.summary.text, /^a0, b0 hedefine uçak gemisi hava saldırısı yaptı: hedefte \d+ birlik kaybı\./);
  assert.match(r.summary.textEn, /^a0 made a carrier air strike on b0: \d+ units lost at the target\./);
  assert.ok(wingOf(r).inflicted > 0);
  assert.deepEqual([lineOf(r, 'a0', 'cv').before, lineOf(r, 'a0', 'cv').after], [1, 1]);
  assert.ok(r.replay.rounds[0].shots.some((x) => x.from === 'a0' && x.to === 'b0' && x.fx === 'strike'));
  // Ucus yolundaki SAM ucak dusurur; ozet dusen ucagi yazar, gemi yine batmaz
  const sam = strike([unit('a0', 0, { cv: 1 })], [unit('b0', 300, NAKED), unit('s0', 150, { sam: 12, radar: 1 }, { role: 'screen' })], { rounds: 3 });
  assert.ok(wingOf(sam).lost > 0, 'SAM hava grubundan ucak dusurdu');
  assert.match(sam.summary.text, /Hava savunması \d+ uçak düşürdü\./);
  assert.equal(lineOf(sam, 'a0', 'cv').after, 1);
  // Karisik vuran (topcu + ucak gemisi): eski fiil, attack alani yok
  const mixed = strike([unit('a0', 0, { cv: 1, ms: 4 })], [unit('b0', 100, NAKED)]);
  assert.equal(mixed.attack, undefined);
  assert.match(mixed.summary.text, /hedefini uzaktan vurdu/);
});

test('plan: ucak gemisi vurucu (menzil, ucus yolundaki SAM), savunmada karsilama; cephane 0 hava grubunu durdurur', () => {
  const types = [card('cv', 'carrier'), card('tank', 'tank'), card('sam', 'sam'), card('jet', 'fighter')]
    .map((c) => ({ ...c, rangeKm: c.rangeKm ?? unitCategory(c.category).rangeKm }));
  const pt = (km) => ({ type: 'Point', coordinates: [km / KM, 0] });
  const items = [
    { id: 'a', factionId: 'fa', geometry: pt(0), forces: [{ typeId: 'cv', count: 1 }] },
    { id: 'b', factionId: 'fb', geometry: pt(300), forces: [{ typeId: 'tank', count: 5 }] },
    { id: 'g', factionId: 'fb', geometry: pt(150), forces: [{ typeId: 'sam', count: 3 }] },
  ];
  const relations = { 'fa|fb': 'hostile' };
  const plan = strikePlan({ items, unitTypes: types, relations, shooterIds: ['a'], targetId: 'b' });
  assert.deepEqual(plan.shooters[0].strikeRows, [{ typeId: 'cv', count: 1 }]);
  assert.deepEqual(plan.defenders.map((d) => d.item.id), ['g'], 'ucus yolundaki SAM motora gider');
  assert.equal(canStrikeWith(items[0], types), true);
  const far = strikePlan({ items: [...items, { id: 'x', factionId: 'fb', geometry: pt(700), forces: [{ typeId: 'tank', count: 1 }] }],
    unitTypes: types, relations, shooterIds: ['a'], targetId: 'x' });
  assert.equal(far.shooters[0].outOfRange, true);
  const dry = strikePlan({ items: [{ ...items[0], ammo: 0 }, ...items.slice(1)], unitTypes: types, relations, shooterIds: ['a'], targetId: 'b' });
  assert.equal(dry.shooters[0].dry, true, 'cephanesiz gemide ucak kalkmaz');
  // Savunmada: dusman ucak gemisi ucusu karsilama mesafesinde karsilar (savas ucagi gibi)
  const jets = [
    { id: 'j', factionId: 'fa', geometry: pt(0), forces: [{ typeId: 'jet', count: 4 }] },
    { id: 'b', factionId: 'fb', geometry: pt(300), forces: [{ typeId: 'tank', count: 5 }] },
    { id: 'c', factionId: 'fb', geometry: pt(150 + 0), forces: [{ typeId: 'cv', count: 1 }] },
    { id: 'c2', factionId: 'fb', geometry: { type: 'Point', coordinates: [150 / KM, (INTERCEPT_KM + 60) / KM] }, forces: [{ typeId: 'cv', count: 1 }] },
  ];
  const cap = strikePlan({ items: jets, unitTypes: types, relations, shooterIds: ['j'], targetId: 'b' });
  assert.deepEqual(cap.defenders.map((d) => [d.item.id, d.fighters]), [['c', true]], 'karsilama mesafesi disindaki gemi kalkmaz');
});

test('uzaktan: savunmadaki ucak gemisinin hava grubu ucusu karsilar, rapor tablosunda gorunur', () => {
  const r = strike([unit('a0', 0, { jet: 6 })], [unit('b0', 300, NAKED), unit('c0', 150, { cv: 1 }, { role: 'screen' })], { rounds: 3 });
  assert.ok(unitOf(r, 'c0'), 'karsilayan gemi tabloda');
  assert.ok(r.notes.some((n) => n.tr.startsWith('Önleme: c0 / cv hava grubu uçakları karşılamaya çıktı.')));
  assert.ok(lineOf(r, 'a0', 'jet').lost > 0, 'hava grubu ucak dusurdu');
});

// ---------------------------------------------------------------- kamikaze ile birlikte

test('kamikaze: geminin yakin savunmasi yalniz kendini korur; menzildeki hava grubu karsilama mesafesinde onler', () => {
  const down = (B) => (battle([unit('a0', 0, { kam: 30 })], B).kamikaze || [])[0].downed;
  assert.equal(down([unit('b0', 40, { tank: 20 }), unit('b1', 480, { cv: 1 })]), 0, 'uzak gemi 40 km\'deki tanki korumaz');
  assert.ok(down([unit('b0', 40, { cv: 1 })]) > 0, 'gemi kendisine dalan muhimmati onler');
  // Hava grubu savas ucagi gibi: dalganin yoluna karsilama mesafesindeyse (150 km) onler, disindaysa (250 km) onlemez
  const side = (km) => ({ ...unit('b1', 40, { cv: 1 }), lat: km / KM });
  assert.ok(down([unit('b0', 40, { tank: 20 }), side(150)]) > 0, 'hava grubu karsilama mesafesinde onledi');
  assert.equal(down([unit('b0', 40, { tank: 20 }), side(250)]), 0, 'karsilama mesafesi disinda onlemez');
});

// ---------------------------------------------------------------- sunucu

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Uçak gemisi', admin });
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const cv = run('unitType:create', { unitType: { name: 'Doğu Gemisi', category: 'carrier' } }).data.unitType;
  const tank = run('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).data.unitType;
  const sam = run('unitType:create', { unitType: { name: 'SAM', category: 'sam' } }).data.unitType;
  const mk = (extra, km) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: { type: 'Point', coordinates: [35 + km / 92.2, 33.9] }, ...extra } }).data.item;
  return { s, run, fa, fb, cv, tank, sam, mk };
}

test('sunucu: uzaktan "Uçak gemisi hava saldırısı"; uygulaninca gemi yerinde, hedef kayip verir, bilancoda hava grubu yok', () => {
  const { s, run, fa, fb, cv, tank, sam, mk } = setup();
  const ship = mk({ title: 'Görev Grubu', factionId: fa.id, forces: [{ typeId: cv.id, count: 1 }] }, 0);
  const armor = mk({ title: 'Zirhli Bolük', factionId: fb.id, forces: [{ typeId: tank.id, count: 10 }, { typeId: sam.id, count: 2 }] }, 300);
  const report = run('battle:strike', { shooters: [ship.id], target: armor.id, seed: 7, salvos: 3 }, { simulate: simulateBattle }).data.battle;
  assert.equal(report.attack, 'carrier');
  assert.match(report.summary.text, /uçak gemisi hava saldırısı yaptı/);
  assert.equal(report.carrier[0].itemId, ship.id);
  run('battle:apply', { id: report.id });
  const after = s.items.find((x) => x.id === ship.id);
  assert.deepEqual(after.forces, [{ typeId: cv.id, count: 1 }], 'gemi harcanmaz, hava grubunun kaybi soyut');
  assert.notEqual(after.status, 'destroyed');
  assert.notEqual(after.status, 'damaged');
  assert.ok(after.ammo < 100, 'hava grubu cephane harcadi');
  const hit = s.items.find((x) => x.id === armor.id);
  assert.ok(hit.forces.find((x) => x.typeId === tank.id).count < 10);
  const tally = tallyReports(s.battles, { factions: s.factions });
  assert.equal(tally.rows.some((x) => x.factionId === fa.id), false, 'hava grubunun kaybi bilancoda yok');
});

test('sunucu: menzil disindaki hedefe ucak gemisi saldirisi reddedilir (iki dilli)', () => {
  const { run, fa, fb, cv, tank, mk } = setup();
  const ship = mk({ title: 'Görev Grubu', factionId: fa.id, forces: [{ typeId: cv.id, count: 1 }] }, 0);
  const far = mk({ title: 'Uzak', factionId: fb.id, forces: [{ typeId: tank.id, count: 5 }] }, 700);
  assert.throws(() => run('battle:strike', { shooters: [ship.id], target: far.id }, { simulate: simulateBattle }),
    (e) => /menzil dışında/.test(e.message) && /out of range/.test(e.messageEn));
});

// ---------------------------------------------------------------- notr esdegerlik ve eski oturum

const withoutCarrier = UNIT_CATEGORIES.filter((c) => c.key !== 'carrier');

test('notr: ucak gemisiz senaryoda rapor yeni alan tasimaz', () => {
  for (const input of scenarios(150, withoutCarrier)) {
    const r = simulateBattle(structuredClone(input));
    assert.equal('carrier' in r, false);
    assert.notEqual(r.attack, 'carrier');
  }
});

test('rastgele: ucak gemili senaryolar cokmez; tablo satirlari girdiyle ayni, hava grubu sayilari tutarli', () => {
  let seen = 0;
  for (const input of scenarios(250)) {
    const r = simulateBattle(structuredClone(input));
    for (const [i, side] of r.sides.entries()) {
      for (const u of side.units) {
        const raw = input.sides[i].units.find((x) => x.itemId === u.itemId);
        assert.equal(u.lines.length, raw.lines.length, 'hava grubu tabloya satir eklemez');
      }
    }
    for (const w of r.carrier || []) {
      seen += 1;
      assert.ok(Number.isInteger(w.aircraft) && w.aircraft > 0);
      assert.ok(w.lost >= 0 && w.lost <= w.aircraft);
      assert.ok(w.inflicted >= 0);
    }
  }
  assert.ok(seen > 5, `hava grubu satiri ${seen}`);
});

test('eski rapor: carrier alani olmayan rapor eski kuralla okunur', () => {
  const report = { sides: [{ units: [{ lines: [{ lost: 3 }] }], lossPct: 10 }, { units: [{ lines: [{ lost: 1 }] }], lossPct: 5 }], summary: { winner: 'draw' } };
  assert.equal(outcomeOf(report), 'stalemate');
});

// ---------------------------------------------------------------- arayuz kaynaklari

test('arayuz: rapor hava grubu tablosu, saldiri adi, kategori aciklamasi, uzaktan vurus metni', () => {
  const battleSrc = src('public/js/battle.js');
  assert.match(battleSrc, /function carrierBlock\(report\)/);
  assert.match(battleSrc, /t\('Uçak gemisi hava saldırısı', 'Carrier air strike'\)/);
  assert.match(battleSrc, /report\.attack === 'carrier'/);
  assert.match(battleSrc, /fire === 'carrier'/);
  assert.match(src('public/js/panels/war.js'), /if \(cat\.fire === 'carrier'\)/);
});
