// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v21 1: kamikaze IHA (kategori
// loitering_munition, ates bicimi kamikaze). Harcanma, savunmasiz ve korunan hedef, elektronik harp ve karsi tedbir,
// uzaktan "Kamikaze saldırısı", menzil siniri, plan, notr esdegerlik ve eski oturum. Kartlar ve sayilar oyun dengesidir,
// gercek silah verisi yoktur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simulateBattle, outcomeOf, KAMIKAZE_INTERCEPT, KAMIKAZE_JAM_LOSS } from '../../shared/combat.js';
import {
  STRIKE_CATEGORIES, strikePlan, DEFAULT_BALANCE, BALANCE_LIMITS as ENGINE_LIMITS, normalizeBalance as engineBalance, canStrikeWith,
} from '../../shared/strike.js';
import { BALANCE_DEFAULTS, BALANCE_LIMITS, BALANCE_OPTIONAL, normalizeBalance, storedBalance, normalizeUnitType } from '../../shared/schema.js';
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
  card('kam', 'loitering_munition'), card('kamcm', 'loitering_munition', { countermeasures: 100 }),
  card('kam0', 'loitering_munition', { countermeasures: 0 }),
  card('tank', 'tank'), card('inf', 'infantry'), card('sam', 'sam'), card('aa', 'aa_gun'), card('mp', 'manpads'),
  card('ew', 'ew', { jamming: 100 }), card('radar', 'radar'), card('art', 'artillery'),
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
const kamiOf = (r, typeId = 'kam') => (r.kamikaze || []).find((x) => x.typeId === typeId);
const avg = (n, fn) => { let sum = 0; for (let i = 1; i <= n; i++) sum += fn(i); return sum / n; };
const LAYERED = { tank: 20, inf: 200, sam: 4, aa: 6, mp: 10, ew: 2, radar: 1 };
const NAKED = { tank: 20, inf: 200 };

// ---------------------------------------------------------------- kategori

test('kategori: loitering_munition listenin sonunda, orkestrator tanimiyla birebir; uzaktan vurabilir', () => {
  // SPEC-v21 2: ardina yalniz ucak gemisi gelir (goreli sira; liste sonu varsayimi ucak gemisiyle kaldirildi)
  const keys = UNIT_CATEGORIES.map((c) => c.key);
  assert.equal(keys.indexOf('loitering_munition'), keys.indexOf('ew') + 1);
  assert.deepEqual(keys.slice(keys.indexOf('loitering_munition') + 1), ['carrier']);
  assert.deepEqual(keys.slice(keys.indexOf('hq'), keys.indexOf('hq') + 3), ['hq', 'logistics', 'ew'], 'eski sira kaymadi');
  const c = unitCategory('loitering_munition');
  assert.equal(c.label, 'Kamikaze İHA');
  assert.equal(c.labelEn, 'Kamikaze drone / loitering munition');
  assert.deepEqual([c.group, c.targetClass, c.fire, c.rangeKm], ['air', 'air', 'kamikaze', 100]);
  assert.deepEqual(c.attrs, ['health', 'damage', 'speed', 'accuracy', 'stealth', 'countermeasures']);
  assert.deepEqual(c.weights, { damage: 1.5, accuracy: 1.2, stealth: 1, countermeasures: 0.8, speed: 0.6, health: 0.5 });
  assert.deepEqual(c.targets, { infantry: 0.4, vehicle: 1, air: 0, sea: 0.7 });
  assert.ok(STRIKE_CATEGORIES.has('loitering_munition'));
  assert.equal(combatValue(card('k', 'loitering_munition')), 50);
  const u = normalizeUnitType({ name: 'K', category: 'loitering_munition', scores: { damage: 90, jamming: 40 } });
  assert.deepEqual(Object.keys(u.scores), c.attrs);
  assert.equal(u.rangeKm, 100);
  assert.equal(repairableOf('loitering_munition', 10), 0, 'harcanan muhimmat onarilmaz');
});

// ---------------------------------------------------------------- harcanma

test('harcanma: firlatilan her muhimmat sayidan duser (isabet, dusurulme, karistirma); rapor spent yazar, kayip orani saymaz', () => {
  const r = battle([unit('a0', 0, { kam: 30 })], [unit('b0', 40, LAYERED)]);
  const k = kamiOf(r);
  assert.equal(k.sent, 30, 'alti adimda hepsi firlatildi');
  assert.equal(k.downed + k.jammed + k.hit, k.sent);
  assert.ok(k.downed > 0 && k.hit > 0);
  const line = lineOf(r, 'a0', 'kam');
  assert.deepEqual([line.before, line.after, line.lost, line.spent], [30, 0, 30, 30]);
  assert.equal(line.damaged, undefined, 'harcanan muhimmat onarilabilir sayilmaz');
  assert.equal(r.sides[0].lossPct, 0, 'harcama kayip orani degil');
  assert.equal(r.sides[0].wiped, false, 'muhimmati biten yan yok edilmis sayilmaz');
  assert.equal(r.replay.ends.some((e) => e.itemId === 'a0'), false, 'harita sonucu yok');
  // Dalga kalan adimlara bolunur: iki adimlik catismada yarisi, sonra kalani
  const two = battle([unit('a0', 0, { kam: 9 })], [unit('b0', 40, NAKED)], { rounds: 1 });
  assert.equal(kamiOf(two).sent, 9, 'tek adimda hepsi');
  const brk = battle([unit('a0', 0, { kam: 12, inf: 5 })], [unit('b0', 10, { inf: 3000 })], { rounds: 6 });
  const kb = kamiOf(brk);
  const lb = lineOf(brk, 'a0', 'kam');
  // Duzeltme M-2: yerdeki muhimmat da vurulabilir; harcanan (spent) firlatilandir, kalani yerde vurulan kayiptir
  assert.equal(lb.spent, kb.sent, 'spent firlatilan sayidir');
  assert.ok(lb.after > 0 && lb.after <= lb.before - kb.sent, 'catisma erken bittiyse kalan muhimmat ikonda kalir');
});

test('menzil: muhimmat menzil disindaki dusmana firlatilmaz, rapor menzil disi notunu yazar', () => {
  const r = battle([unit('a0', 0, { kam: 10 })], [unit('b0', 150, NAKED)]);
  assert.equal(r.kamikaze, undefined);
  assert.equal(lineOf(r, 'a0', 'kam').after, 10);
  assert.ok(r.notes.some((n) => /Menzil dışı kaldı: a0 \/ kam/.test(n.tr) && /Out of range: a0 \/ kam/.test(n.en)));
  const types = [card('kam', 'loitering_munition', {}, { rangeKm: 200 }), ...TYPES.slice(1)];
  assert.equal(kamiOf(battle([unit('a0', 0, { kam: 10 })], [unit('b0', 150, NAKED)], { types })).sent, 10, 'kartin menzili gecerli');
});

// ---------------------------------------------------------------- hasar

test('savunmasiz hedef: kamikaze buyuk hasar verir, zirhli hedefe agirlik verir', () => {
  const r = battle([unit('a0', 0, { kam: 40 })], [unit('b0', 40, NAKED)]);
  const k = kamiOf(r);
  assert.equal(k.downed, 0);
  assert.equal(k.hit, 40);
  const tank = lineOf(r, 'b0', 'tank');
  assert.ok(tank.lost / tank.before >= 0.4, `tank kaybi ${tank.lost}/${tank.before}`);
  assert.ok(k.inflicted >= 20, `verdirilen ${k.inflicted}`);
  assert.equal(r.summary.winner, 'A');
  assert.ok(r.notes[0].tr.startsWith('Kamikaze saldırısı: a0 / kam 40 kamikaze İHA gönderdi; hava savunması hiçbirini düşüremedi'));
  assert.ok(r.notes[0].en.startsWith('Kamikaze attack: a0 / kam sent 40 kamikaze drones; air defense shot none down'));
  // Zirh: tanka gelen etki 100 zirhli tankta bile buyuk kalir (delme ATGM'ye yakin)
  const heavy = [card('kam', 'loitering_munition'), card('tank', 'tank', { armor: 100 })];
  const hr = battle([unit('a0', 0, { kam: 40 })], [unit('b0', 40, { tank: 20 })], { types: heavy });
  assert.ok(lineOf(hr, 'b0', 'tank').lost >= 6, `100 zirhli tank kaybi ${lineOf(hr, 'b0', 'tank').lost}`);
});

test('katmanli savunma: SAM + ucaksavar + MANPADS + elektronik harp altinda cogu dusurulur, hasar kucuk kalir', () => {
  const naked = kamiOf(battle([unit('a0', 0, { kam: 40 })], [unit('b0', 40, NAKED)]));
  const r = battle([unit('a0', 0, { kam: 40 })], [unit('b0', 40, LAYERED)]);
  const k = kamiOf(r);
  assert.ok(k.downed / k.sent >= 0.6, `dusurulen ${k.downed}/${k.sent}`);
  assert.ok(k.jammed > 0, 'elektronik harp sag kalanlari karistirdi');
  assert.ok(k.inflicted <= naked.inflicted * 0.35, `verdirilen ${k.inflicted} / savunmasiz ${naked.inflicted}`);
  assert.ok(r.notes[0].tr.includes('elektronik harp') && r.notes[0].en.includes('electronic warfare'));
  // Hava savunmasi kamikazeye ates etti: catismaya girdi, cephane harcadi
  assert.ok(unitOf(r, 'b0').ammoAfter < 100, 'savunma cephane harcadi');
});

test('kisa menzilli savunma kamikazeye karsi elemani basina SAM\'dan verimli; denge kamikazeDefense olcekler', () => {
  const down = (spec, balance) => kamiOf(battle([unit('a0', 0, { kam: 30 })], [unit('b0', 40, { tank: 20, radar: 1, ...spec })], { balance })).downed;
  assert.ok(KAMIKAZE_INTERCEPT.aa_gun > KAMIKAZE_INTERCEPT.sam && KAMIKAZE_INTERCEPT.sam < KAMIKAZE_INTERCEPT.aa_gun);
  assert.ok(down({ aa: 4 }) > down({ sam: 4 }), `ucaksavar ${down({ aa: 4 })} > SAM ${down({ sam: 4 })}`);
  assert.ok(down({ sam: 4 }) > 0, 'SAM de onler');
  assert.equal(down({ aa: 4 }, { ...DEFAULT_BALANCE, kamikazeDefense: 0 }), 0, 'kamikazeDefense 0: hic onlemez');
  assert.ok(down({ aa: 4 }, { ...DEFAULT_BALANCE, kamikazeDefense: 2 }) > down({ aa: 4 }));
  // Menzil disindaki SAM yolu kapsamaz
  const far = battle([unit('a0', 0, { kam: 30 })], [unit('b0', 40, { tank: 20 }), unit('b1', 140, { sam: 10, radar: 1 })]);
  assert.equal(kamiOf(far).downed, 0);
});

test('elektronik harp: karsi tedbiri dusuk muhimmati cok, yuksek olani az karistirir', () => {
  const B = [unit('b0', 40, { tank: 20, ew: 2 })];
  const low = kamiOf(battle([unit('a0', 0, { kam0: 40 })], B), 'kam0');
  const high = kamiOf(battle([unit('a0', 0, { kamcm: 40 })], B), 'kamcm');
  assert.ok(Math.abs(low.jammed - 40 * KAMIKAZE_JAM_LOSS) <= 1, `karsi tedbir 0: ${low.jammed}`);
  assert.equal(high.jammed, 0, 'karsi tedbir 100: karistirilamaz');
  assert.ok(high.hit > low.hit && high.inflicted > low.inflicted);
  const ewFar = kamiOf(battle([unit('a0', 0, { kam0: 40 })], [unit('b0', 40, { tank: 20 }), unit('b1', 200, { ew: 2 })]), 'kam0');
  assert.equal(ewFar.jammed, 0, 'karistirma alani disinda etkisiz');
});

test('gizlilik: radarin goremedigi muhimmati SAM onleyemez; gozle goren ucaksavar yine onler', () => {
  const stealthy = [card('kam', 'loitering_munition', { stealth: 100 }), card('tank', 'tank'), card('sam', 'sam', { detection: 40 }),
    card('radar', 'radar', { detection: 40 }), card('aa', 'aa_gun', { detection: 40 })];
  const visible = stealthy.map((c) => (c.id === 'kam' ? card('kam', 'loitering_munition', { stealth: 0 }) : c));
  const sam = (types) => kamiOf(battle([unit('a0', 0, { kam: 30 })], [unit('b0', 40, { tank: 20, sam: 6, radar: 1 })], { types })).downed;
  assert.equal(sam(stealthy), 0);
  assert.ok(sam(visible) > 10);
});

// ---------------------------------------------------------------- uzaktan saldiri

test('uzaktan: yalniz kamikaze vurursa "Kamikaze saldırısı"; sayilar ozet ve notta, attack alani', () => {
  const r = strike([unit('a0', 0, { kam: 24 })], [unit('b0', 40, NAKED)]);
  assert.equal(r.mode, 'strike');
  assert.equal(r.attack, 'kamikaze');
  assert.equal(outcomeOf(r), 'strike');
  assert.match(r.summary.text, /^a0, b0 hedefine kamikaze saldırısı yaptı: hedefte \d+ birlik kaybı\. Kamikaze İHA: 24 gönderildi, 0 düşürüldü, 24 isabet etti\.$/);
  assert.match(r.summary.textEn, /^a0 made a kamikaze attack on b0: \d+ units lost at the target\. Kamikaze drones: 24 sent, 0 shot down, 24 hit\.$/);
  assert.equal(lineOf(r, 'a0', 'kam').spent, 24);
  assert.equal(r.sides[0].wiped, false);
  assert.ok(r.replay.rounds[0].shots.some((x) => x.from === 'a0' && x.to === 'b0' && x.fx === 'strike'));
  // Hepsi dusurulurse saldiri yine adini tasir
  const wall = strike([unit('a0', 0, { kam: 2 })], [unit('b0', 40, { tank: 5, aa: 30, radar: 1 })]);
  assert.match(wall.summary.text, /^Kamikaze saldırısı: b0 hedefine ulaşan kamikaze İHA olmadı\./);
  // Karisik vuran (topcu + kamikaze): eski fiil, kamikaze cumlesi eklenir, attack alani yok
  const mixed = strike([unit('a0', 0, { kam: 10, art: 6 })], [unit('b0', 25, NAKED)]);
  assert.equal(mixed.attack, undefined);
  assert.match(mixed.summary.text, /hedefini uzaktan vurdu: .* Kamikaze İHA: 10 gönderildi/);
  // Salvolara bolunur
  const salvos = strike([unit('a0', 0, { kam: 9 })], [unit('b0', 40, NAKED)], { rounds: 3 });
  assert.equal(kamiOf(salvos).sent, 9);
  assert.equal(salvos.roundsLog.length, 3);
});

test('plan: kamikaze yolu kisa menzilli savunmayi ve elektronik harbi kapsar; cephane 0 kamikazeyi durdurmaz; menzil kontrolu', () => {
  const units = [
    card('kam', 'loitering_munition'), card('tank', 'tank'), card('aa', 'aa_gun'), card('ew', 'ew'), card('jet', 'fighter'),
  ].map((c) => ({ ...c, rangeKm: c.rangeKm ?? unitCategory(c.category).rangeKm }));
  const pt = (km) => ({ type: 'Point', coordinates: [km / KM, 0] });
  const items = [
    { id: 'a', factionId: 'fa', geometry: pt(0), forces: [{ typeId: 'kam', count: 10 }], ammo: 0 },
    { id: 'b', factionId: 'fb', geometry: pt(40), forces: [{ typeId: 'tank', count: 5 }] },
    { id: 'g', factionId: 'fb', geometry: pt(38), forces: [{ typeId: 'aa', count: 3 }, { typeId: 'ew', count: 1 }] },
    { id: 'j', factionId: 'fa', geometry: pt(0), forces: [{ typeId: 'jet', count: 4 }] },
  ];
  const relations = { 'fa|fb': 'hostile' };
  const plan = strikePlan({ items, unitTypes: units, relations, shooterIds: ['a'], targetId: 'b' });
  assert.deepEqual(plan.shooters[0].strikeRows, [{ typeId: 'kam', count: 10 }]);
  assert.equal(plan.shooters[0].dry, undefined, 'kamikaze cephane kullanmaz');
  assert.deepEqual(plan.defenders.map((d) => [d.item.id, d.rows.map((x) => x.typeId)]), [['g', ['aa', 'ew']]]);
  // Ucak uzaktan atarken ayni ucaksavar ulasamaz (eski kural)
  const jets = strikePlan({ items, unitTypes: units, relations, shooterIds: ['j'], targetId: 'b' });
  assert.deepEqual(jets.defenders, []);
  const far = strikePlan({ items: [...items, { id: 'x', factionId: 'fb', geometry: pt(140), forces: [{ typeId: 'tank', count: 1 }] }],
    unitTypes: units, relations, shooterIds: ['a'], targetId: 'x' });
  assert.equal(far.shooters[0].outOfRange, true);
  assert.equal(canStrikeWith(items[0], units), true);
});

// ---------------------------------------------------------------- sunucu: uzaktan saldiri, menzil reddi, kalicilik

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Kamikaze', admin });
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const kam = run('unitType:create', { unitType: { name: 'Gezgin', category: 'loitering_munition' } }).data.unitType;
  const tank = run('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).data.unitType;
  const mk = (extra, km) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: { type: 'Point', coordinates: [35 + km / 92.2, 33.9] }, ...extra } }).data.item;
  return { s, run, fa, fb, kam, tank, mk };
}

test('sunucu: uzaktan "Kamikaze saldırısı" raporu, uygulaninca harcanan muhimmat ikondan duser, ikon yok edilmis olmaz', () => {
  const { s, run, fa, fb, kam, tank, mk } = setup();
  const drones = mk({ title: 'Drone Bataryasi', factionId: fa.id, forces: [{ typeId: kam.id, count: 12 }] }, 0);
  const armor = mk({ title: 'Zirhli Bolük', factionId: fb.id, forces: [{ typeId: tank.id, count: 10 }] }, 50);
  const report = run('battle:strike', { shooters: [drones.id], target: armor.id, seed: 7 }, { simulate: simulateBattle }).data.battle;
  assert.equal(report.attack, 'kamikaze');
  assert.match(report.summary.text, /kamikaze saldırısı yaptı/);
  assert.ok(report.notes.some((n) => n.tr.startsWith('Kamikaze saldırısı: Drone Bataryasi / Gezgin 12 kamikaze İHA gönderdi')));
  assert.equal(report.kamikaze[0].sent, 12);
  run('battle:apply', { id: report.id });
  const after = s.items.find((x) => x.id === drones.id);
  assert.equal(after.forces, undefined, 'butun muhimmat harcandi');
  assert.notEqual(after.status, 'destroyed');
  assert.notEqual(after.status, 'damaged');
  const hit = s.items.find((x) => x.id === armor.id);
  assert.ok(hit.forces[0].count < 10);
  // Bilanco: harcanan muhimmat kayip degil; hedefin kaybi sayilir
  const tally = tallyReports(s.battles, { factions: s.factions });
  assert.equal(tally.rows.some((x) => x.factionId === fa.id), false, 'harcanan kamikaze bilancoda kayip degil');
  assert.ok(tally.rows.find((x) => x.factionId === fb.id).vehicles > 0);
});

test('sunucu: menzil disindaki hedefe kamikaze saldirisi reddedilir (iki dilli)', () => {
  const { run, fa, fb, kam, tank, mk } = setup();
  const drones = mk({ title: 'Drone', factionId: fa.id, forces: [{ typeId: kam.id, count: 5 }] }, 0);
  const far = mk({ title: 'Uzak', factionId: fb.id, forces: [{ typeId: tank.id, count: 5 }] }, 160);
  assert.throws(() => run('battle:strike', { shooters: [drones.id], target: far.id }, { simulate: simulateBattle }),
    (e) => /menzil dışında/.test(e.message) && /out of range/.test(e.messageEn));
});

test('sunucu: catismada kamikaze ve karsi yan; kismi harcama uygulanir, kalan muhimmat ikonda kalir', () => {
  const { s, run, fa, fb, kam, tank, mk } = setup();
  const inf = run('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const a = mk({ title: 'A', factionId: fa.id, forces: [{ typeId: kam.id, count: 20 }, { typeId: inf.id, count: 30 }] }, 0);
  const b = mk({ title: 'B', factionId: fb.id, forces: [{ typeId: tank.id, count: 10 }] }, 8);
  const report = run('battle:simulate', { sideA: [a.id], sideB: [b.id], rounds: 6, seed: 3 }, { simulate: simulateBattle }).data.battle;
  const k = report.kamikaze[0];
  const line = report.sides[0].units[0].lines.find((l) => l.typeId === kam.id);
  assert.equal(line.spent, k.sent);
  run('battle:apply', { id: report.id });
  const row = (s.items.find((x) => x.id === a.id).forces || []).find((x) => x.typeId === kam.id);
  // kalan = once - harcanan - yerde vurulan (duzeltme M-2)
  assert.equal(row ? row.count : 0, line.after);
  assert.equal(line.after, 20 - k.sent - (line.lost - line.spent));
});

// ---------------------------------------------------------------- notr esdegerlik ve eski oturum

const withoutKamikaze = UNIT_CATEGORIES.filter((c) => c.key !== 'loitering_munition');

test('notr: kamikazesiz senaryoda yeni denge anahtari hicbir sey degistirmez; rapor yeni alan tasimaz', () => {
  for (const input of scenarios(150, withoutKamikaze)) {
    const a = structuredClone(input);
    a.balance = { ...DEFAULT_BALANCE };
    delete a.balance.kamikazeDefense;
    const b = structuredClone(input);
    b.balance = { ...DEFAULT_BALANCE, kamikazeDefense: 2.7 };
    const ra = simulateBattle(a);
    assert.deepEqual(simulateBattle(b), ra);
    assert.equal('kamikaze' in ra || 'attack' in ra, false);
    assert.equal(ra.sides.some((s) => s.units.some((u) => u.lines.some((l) => 'spent' in l))), false);
  }
});

test('rastgele: kamikazeli senaryolar cokmez, harcanan + kalan = once, sayilar tutarli', () => {
  let seen = 0;
  for (const input of scenarios(250)) {
    const r = simulateBattle(structuredClone(input));
    // Uretec ayni ikona ayni turu iki satir verebilir (sunucu birlestirir): ikon ve tur basina toplanir
    const sent = new Map();
    for (const k of r.kamikaze || []) {
      seen += 1;
      assert.equal(k.downed + k.jammed + k.hit, k.sent);
      const key = `${k.itemId}|${k.typeId}`;
      sent.set(key, (sent.get(key) || 0) + k.sent);
    }
    for (const [key, n] of sent) {
      const [itemId, typeId] = key.split('|');
      const own = unitOf(r, itemId).lines.filter((x) => x.typeId === typeId);
      assert.equal(own.reduce((m, l) => m + (l.spent || 0), 0), n);
      // duzeltme M-2: kalan fark yerde vurulan muhimmattir
      for (const l of own) assert.ok(l.before - l.after >= (l.spent || 0));
    }
  }
  assert.ok(seen > 5, `kamikaze satiri ${seen}`);
});

test('eski oturum: denge anahtari yoksa 1, varsayilanda dosyaya yazilmaz; motor ve sema ayni; eski rapor sonucu degismez', () => {
  assert.equal(DEFAULT_BALANCE.kamikazeDefense, 1);
  assert.equal(BALANCE_DEFAULTS.kamikazeDefense, 1);
  assert.deepEqual(ENGINE_LIMITS.kamikazeDefense, [0, 3]);
  assert.deepEqual(BALANCE_LIMITS.kamikazeDefense, [0, 3]);
  assert.ok(BALANCE_OPTIONAL.includes('kamikazeDefense'));
  assert.equal(normalizeBalance({}).kamikazeDefense, 1);
  assert.equal(engineBalance({ kamikazeDefense: 9 }).kamikazeDefense, 3);
  assert.equal('kamikazeDefense' in storedBalance({}), false);
  assert.equal(storedBalance({ kamikazeDefense: 0.5 }).kamikazeDefense, 0.5);
  const old = { lossRate: 1, airDefense: 1, standoffKm: 40, seadKm: 70, interceptKm: 200, trench: 0.25, network: 0.4, civilian: 1, ammoUse: 1 };
  assert.deepEqual(normalizeBalance(old), { ...BALANCE_DEFAULTS });
  // spent alani olmayan eski rapor: sonuc kategorisi eski kuralla
  const report = { sides: [{ units: [{ lines: [{ lost: 3 }] }], lossPct: 10 }, { units: [{ lines: [{ lost: 1 }] }], lossPct: 5 }], summary: { winner: 'draw' } };
  assert.equal(outcomeOf(report), 'stalemate');
  const spentOnly = { sides: [{ units: [{ lines: [{ lost: 3, spent: 3 }] }], lossPct: 0 }, { units: [{ lines: [{ lost: 0 }] }], lossPct: 0 }], summary: { winner: 'draw' } };
  assert.equal(outcomeOf(spentOnly), 'none', 'yalniz harcama: temas sonucsuz');
});

// ---------------------------------------------------------------- arayuz kaynaklari

test('arayuz: rapor kamikaze tablosu, harcandi hucresi, saldiri adi; denge satiri; ikon', () => {
  const battleSrc = src('public/js/battle.js');
  assert.match(battleSrc, /function kamikazeBlock\(report\)/);
  assert.match(battleSrc, /t\('Kamikaze saldırısı', 'Kamikaze attack'\)/);
  assert.match(battleSrc, /t\('\{n\} harcandı', '\{n\} spent'/);
  assert.match(battleSrc, /t\('Gönderilen', 'Sent'\), t\('Düşürülen', 'Shot down'\), t\('Karıştırılan', 'Jammed'\)/);
  assert.match(src('public/js/panels/war.js'), /\{ key: 'kamikazeDefense', tr: 'Kamikaze İHA önleme gücü', en: 'Kamikaze drone interception strength'/);
  assert.match(src('public/js/panels/war.js'), /strikeKindText\(b\)/);
  assert.match(src('public/js/icons.js'), /Z\('kamikaze', 'Kamikaze İHA', 'Kamikaze drone'/);
});
