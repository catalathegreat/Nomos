// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar soyut oyun puanidir. SPEC-v46 savas motoru:
// gorulen pay (Y10), gercekci savas (O8, O9), tesise yan hasar (Y11), yeni komitenin dengesi (O10), rapor nedenleri (SA-17), catismaya ozel
// saat ve hava (SA-18). Anahtarlar 0 iken eski motorla bayt esitligi test/v8-esdeger.test.js ve genel-savas.test.js'te de sinanir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { simulateBattle } from '../../shared/combat.js';
import { UNIT_CATEGORIES, defaultScores } from '../../shared/units.js';
import { BALANCE_DEFAULTS, NEW_SESSION_BALANCE, storedBalance, normalizeBattle } from '../../shared/schema.js';
import { strikePlan, canStrikeWith } from '../../shared/strike.js';
import { facilityDamage, SIDE_SMALL_UNITS } from '../../shared/facility-damage.js';
import { closeAssault, reachFactor, AT_MAX_KM } from '../../shared/combat-real.js';
import { upgradeSession, newSessionData, makeProfile, applyOp } from '../../server/ops.js';
import { createWarRunner } from '../../server/war-runner.js';
import { terrainForBattle } from '../../server/battle-terrain.js';
import { civilianEstimate, newsText } from '../../shared/civil.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { v45Rules } from '../yardimcilar/eski-denge.js';

const KM = 1 / 111.19;
const card = (id, category, scores = {}, extra = {}) => ({ id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, ...extra });
const TYPES = UNIT_CATEGORIES.map((c) => card(c.key, c.key));
const unit = (itemId, rows, km = 0, extra = {}) => ({
  itemId, title: itemId, factionId: itemId[0] === 'a' ? 'A' : 'B', lat: 40 + km * KM, lng: 30, lines: Object.entries(rows).map(([typeId, count]) => ({ typeId, count })), ...extra,
});
function fight(a, b, o = {}) {
  return simulateBattle({
    sides: [{ key: 'A', posture: o.pa || 'attack', units: a }, { key: 'B', posture: o.pb || 'defend', units: b }], unitTypes: o.types || TYPES,
    factions: [{ id: 'A', name: 'Kuzey' }, { id: 'B', name: 'Güney' }], terrain: o.terrain || {}, rounds: o.rounds || 6, seed: o.seed ?? 1,
    conditions: { time: 'day', weather: 'clear' }, balance: { ...NEW_SESSION_BALANCE, ...(o.balance || {}) }, ...(o.mode ? { mode: o.mode, approach: 'standoff' } : {}),
  });
}
const lostOf = (r, i, typeId = null) => r.sides[i].units.filter((u) => !u.role).reduce((n, u) => n + u.lines.reduce((m, l) => m + (!typeId || l.typeId === typeId ? l.lost : 0), 0), 0);
const mean = (n, f) => { let x = 0; for (let s = 1; s <= n; s++) x += f(s * 7919); return x / n; };
const split = (id, type, total, n, km = 0) => Array.from({ length: n }, (_, i) => unit(`${id}${i}`, { [type]: total / n }, km));
const city = { 'a|b': { available: true, distanceKm: 1, losClear: true, urbanA: true, urbanB: true, elevA: 0, elevB: 0 } };
const OLD = { spotShare: 0, realWar: 0 };

// ---------------------------------------------------------------- anahtarlar

test('O10: yeni komite gercekci ayarlarla dogar; eski kayit ve alani olmayan dosya eski kurallarla acilir', () => {
  const admin = makeProfile({ username: 'masa', displayName: 'Masa', role: 'admin', passHash: 'x' });
  const s = newSessionData({ name: 'Yeni', admin });
  for (const [k, v] of Object.entries({ woundedReturn: 0.6, repairDays: 30, seaBlocks: 1, airSuperiority: 1, combinedArms: 1, cohesion: 1, spotShare: 1, realWar: 1 })) {
    assert.equal(s.balance[k], v, k);
    assert.equal(BALANCE_DEFAULTS[k], 0, `${k}: alani olmayan kaydin anlami 0`);
  }
  const old = v45Rules(JSON.parse(JSON.stringify(s)));
  const was = JSON.stringify(old.balance);
  assert.equal(JSON.stringify(upgradeSession(old, () => {}).balance), was, 'eski komitenin dengesi acilista degismez');
});

test('anahtarlar 0 iken rapor anahtarsiz girdiyle bayt bayt ayni; neden ve karsi ates yazilmaz', () => {
  const b = { ...BALANCE_DEFAULTS };
  const bare = { ...b };
  delete bare.spotShare;
  delete bare.realWar;
  const a = [unit('a', { infantry: 900, tank: 20, fighter: 12, submarine: 2, artillery: 10 })];
  const foe = [unit('b', { infantry: 900, sam: 3, warship: 4, loitering_munition: 40, aa_gun: 6 }, 5)];
  const run = (balance, mode) => simulateBattle({
    sides: [{ key: 'A', posture: 'attack', units: a }, { key: 'B', posture: 'defend', units: foe }], unitTypes: TYPES, factions: [], rounds: mode ? 3 : 12, seed: 7, balance, ...(mode ? { mode, approach: 'close' } : {}),
  });
  for (const mode of [null, 'strike']) {
    const r = run(b, mode);
    assert.equal(JSON.stringify(r), JSON.stringify(run(bare, mode)));
    assert.equal('reasons' in r, false);
    if (mode) assert.equal(lostOf(r, 0, 'artillery'), 0, 'eski kural: topcu karsilik gormez');
  }
});

// ---------------------------------------------------------------- Y10

test('Y10: ucak ve denizalti kac ikona ya da ture bolunurse bolunsun sonuc ayni; zar kalktigi icin oynaklik da duser', () => {
  const loss = (x, y, kind, foe, balance = {}) => {
    let a = 0;
    let b = 0;
    const all = [];
    for (let s = 1; s <= 30; s++) {
      const r = fight(split('a', kind, 100, x), split('b', foe, 100, y, 1), { seed: s * 7919, pa: 'defend', balance });
      a += r.sides[0].lossPct / 30;
      b += r.sides[1].lossPct / 30;
      all.push(r.sides[0].lossPct);
    }
    return { a, b, spread: Math.max(...all) - Math.min(...all) };
  };
  for (const [kind, foe] of [['fighter', 'fighter'], ['submarine', 'warship']]) {
    const one = loss(1, 1, kind, foe);
    const ten = loss(10, 1, kind, foe);
    assert.ok(Math.abs(one.a - ten.a) < 3 && Math.abs(one.b - ten.b) < 3, `${kind}: tek ikon ${one.a.toFixed(1)}/${one.b.toFixed(1)}, on ikon ${ten.a.toFixed(1)}/${ten.b.toFixed(1)}`);
  }
  const was = loss(10, 1, 'fighter', 'fighter', OLD);
  assert.ok(was.a - was.b > 12, 'olcum eski kusuru goruyor: bolunen yan fazla kayip veriyordu');
  assert.ok(loss(1, 1, 'submarine', 'warship').spread < loss(1, 1, 'submarine', 'warship', OLD).spread);
  // ayni ikonda on ayri tur
  const many = Array.from({ length: 10 }, (_, i) => card(`f${i}`, 'fighter'));
  const r = mean(30, (seed) => fight([unit('a', Object.fromEntries(many.map((m) => [m.id, 10])))], [unit('b', { fighter: 100 }, 1)], { types: [...TYPES, ...many], seed, pa: 'defend' }).sides[0].lossPct);
  assert.ok(Math.abs(r - loss(1, 1, 'fighter', 'fighter').a) < 3);
});

test('Y10: gorulmeyen ucaga dusen ates yerdeki hedefe kayar, baska hedef yoksa bosa gider; hic gorulmeyen ucak ates almaz', () => {
  const ghost = card('ghost', 'fighter', { stealth: 100 });
  const r = fight([unit('a', { ghost: 40 })], [unit('b', { sam: 6, infantry: 500 }, 5)], { types: [...TYPES, ghost] });
  assert.equal(lostOf(r, 0), 0, 'kesfin cok ustundeki gizlilik');
  assert.ok(r.notes.some((n) => n.tr.startsWith('Gizli uçuş')));
  const seen = fight([unit('a', { fighter: 40 })], [unit('b', { sam: 6, infantry: 500 }, 5)]);
  assert.ok(lostOf(seen, 0) > 0);
  const note = seen.notes.find((n) => n.tr.startsWith('Hava savunması gördü'));
  assert.match(note.tr, /ortalama %\d+ kadarı tespit edildi\.$/);
  assert.match(note.en, /on average \d+% of the a \/ fighter sorties were detected\.$/);
});

// ---------------------------------------------------------------- O8

test('SA-08: piyade sehirde yakindan tanka isler, acikta ancak kalabalikken; uzakta ve tanksavarda kural degismez', () => {
  const tanks = (n, o) => mean(40, (seed) => lostOf(fight([unit('a', { infantry: n })], [unit('b', { tank: 10 }, 1)], { ...o, seed }), 1));
  const town = tanks(1000, { terrain: city });
  assert.ok(town >= 2 && town <= 3.5, `1.000 piyade sehirde 10 tankin ${town.toFixed(2)} tanesini durdurur`);
  assert.ok(tanks(1000, {}) < 0.6, 'acikta tank ustun kalir');
  assert.ok(tanks(1000, { terrain: city, balance: OLD }) < 0.2);
  const v = { dist: 1, urbanS: false, urbanT: false, ruggedS: 0, ruggedT: 0 };
  assert.equal(closeAssault(6, 50, { ...v, dist: AT_MAX_KM }), 1);
  assert.equal(closeAssault(100, 50, { ...v, urbanT: true }), 1, 'ATGM zaten deler');
  assert.ok(closeAssault(6, 50, { ...v, ruggedT: 1 }) > closeAssault(6, 50, { ...v, ruggedT: 0.4 }));
});

test('CU-05: menzil siniri kademeli: ikonu iki metre kaydirmak kaybi oynatmaz', () => {
  const at = (km, balance) => fight([unit('a', { infantry: 2000 })], [unit('b', { infantry: 2000 }, km)], { seed: 3, balance }).sides[1].lossPct;
  assert.ok(Math.abs(at(0.999) - at(1.001)) <= 1);
  assert.ok(at(0.999, OLD) - at(1.001, OLD) > 5, 'olcum eski ucurumu goruyor');
  assert.deepEqual([reachFactor(0.5, 1), reachFactor(5, 1)], [1, 0.6]);
  assert.ok(Math.abs(reachFactor(1, 1) - 0.8) < 1e-9);
});

test('SA-09: 4 batarya ve 12 ucaksavar 100 IHA\'lik dalganin yarisindan cogunu dusurur; iki savunma da doyar', () => {
  const list = JSON.parse(fs.readFileSync(new URL('../../public/data/katalog.json', import.meta.url), 'utf8')).records;
  const pick = (cat, re) => list.find((u) => u.category === cat && re.test(u.id));
  const [shahed, gepard, patriot] = [pick('loitering_munition', /shahed-136/), pick('aa_gun', /gepard/), pick('sam', /patriot-pac-3/)];
  const down = (n, balance) => fight([unit('a', { [shahed.id]: n })], [unit('b', { tank: 50, [gepard.id]: 12, [patriot.id]: 4 }, 50)], { types: [...TYPES, shahed, gepard, patriot], rounds: 1, mode: 'strike', balance }).kamikaze[0].downed;
  assert.ok(down(100) > 50, `dusurulen ${down(100)}`);
  assert.ok(down(100, OLD) < 30);
  assert.ok(down(400) / 400 < down(100) / 100, 'dalga buyudukce pay azalir');
});

test('SA-10: taarruz eden daha cok kaybeder ama daha cok kayip verdirir; iki yan da savunmadaysa catisma yavaslar', () => {
  const army = { infantry: 1000, tank: 40, artillery: 20, atgm: 60 };
  const run = (pa, pb) => { let a = 0; let b = 0; for (let s = 1; s <= 30; s++) { const r = fight([unit('a', army)], [unit('b', army, 5)], { pa, pb, seed: s * 31 }); a += r.sides[0].lossPct / 30; b += r.sides[1].lossPct / 30; } return [a, b]; };
  const still = run('defend', 'defend');
  const go = run('attack', 'defend');
  assert.ok(go[0] > go[1], 'esit kuvvette savunan ustun');
  assert.ok(go[1] - still[1] > 5 && go[0] - still[0] > 5, `taarruz ${go.map((x) => x.toFixed(1))}, savunma ${still.map((x) => x.toFixed(1))}`);
});

// ---------------------------------------------------------------- O9

test('SA-13: tam cephaneli birligin ilk alti adimi degismez, uzun catismada ates soner; eksik cephaneyle baslayan erken zayiflar', () => {
  const army = { artillery: 60, infantry: 3000 };
  const pct = (rounds, ammoUse, extra = {}) => fight([unit('a', army, 0, extra)], [unit('b', army, 14)], { rounds, pa: 'defend', balance: { ammoUse, cohesion: 0 } }).sides.map((s) => s.lossPct);
  assert.deepEqual(pct(6, 1), pct(6, 0), 'alti adim ayni');
  const [long] = pct(14, 1);
  assert.ok(long < pct(14, 0)[0], 'on dort adimda cephane yetmez');
  assert.ok(pct(6, 1, { ammo: 50 })[1] < pct(6, 1)[1], 'yarim cephaneli yan daha az vurur');
  const r = fight([unit('a', army)], [unit('b', army, 14)], { rounds: 14, pa: 'defend', balance: { cohesion: 0 } });
  const note = r.notes.find((n) => n.tr.startsWith('Cephane yetişmedi'));
  assert.ok(note && /adımdan sonra/.test(note.tr) && /from step \d+ on/.test(note.en));
});

const item = (id, factionId, km, forces, extra = {}) => ({ id, type: 'marker', title: id, factionId, geometry: { type: 'Point', coordinates: [30, 40 + km * KM] }, forces: Object.entries(forces).map(([typeId, count]) => ({ typeId, count })), ...extra });
const plan = (items, o = {}) => strikePlan({ items, unitTypes: TYPES, relations: { 'A|B': 'hostile', 'A|C': 'neutral' }, shooterIds: ['a'], targetId: 'b', balance: { ...NEW_SESSION_BALANCE, ...(o.balance || {}) } });

test('SA-07: karsi ates plani: hedef ve 15 km icindeki dostlari; uzaktaki, cephanesiz, menzili yetmeyen ve tarafsiz girmez', () => {
  const items = [
    item('a', 'A', 0, { artillery: 20 }), item('b', 'B', 20, { artillery: 10, infantry: 100 }), item('near', 'B', 24, { rocket_artillery: 4, tank: 5 }),
    item('far', 'B', 40, { rocket_artillery: 4 }), item('dry', 'B', 21, { artillery: 9 }, { ammo: 0 }), item('short', 'B', 22, { mortar: 9 }), item('eye', 'B', 18, { radar: 1 }), item('third', 'C', 21, { artillery: 9 }),
  ];
  const p = plan(items);
  assert.deepEqual(p.counters.map((x) => x.id), ['b', 'near']);
  assert.deepEqual(p.defenders.map((x) => [x.item.id, x.rows.map((r) => r.typeId), x.counterOnly]), [['near', ['rocket_artillery'], true], ['eye', ['radar'], true]]);
  assert.equal('counters' in plan(items, { balance: OLD }), false);
  assert.deepEqual(plan(items, { balance: OLD }).defenders, [], 'eski kuralda kimse cevap vermez');
  // ucakla vurana topcu cevap vermez
  assert.equal('counters' in plan([item('a', 'A', 0, { bomber: 4 }), ...items.slice(1)]), false);
});

test('SA-07: cevap vuranlara kayip verdirir ama vuran ustun kalir; radar cevabi guclendirir; ozet ve not soyler', () => {
  const strike = (more, balance) => (seed) => fight([unit('a', { artillery: 100 })], [unit('b', { artillery: 100 }, 20), ...more], { mode: 'strike', rounds: 3, seed, balance });
  const blind = strike([]);
  const eyes = strike([unit('b2', { radar: 1 }, 22, { role: 'screen' })]);
  const [mine, theirs, seen] = [mean(20, (s) => lostOf(blind(s), 0)), mean(20, (s) => lostOf(blind(s), 1)), mean(20, (s) => lostOf(eyes(s), 0))];
  assert.ok(mine > 5 && mine < theirs, `vuran ${mine.toFixed(1)}, vurulan ${theirs.toFixed(1)}`);
  assert.ok(seen > mine * 1.6, `radarla ${seen.toFixed(1)}`);
  assert.equal(mean(5, (s) => lostOf(strike([], OLD)(s), 0)), 0);
  const r = blind(7919);
  assert.match(r.summary.text, / Karşı ateş vuran birliklere \d+ kayıp verdirdi\.$/);
  assert.doesNotMatch(r.summary.text, /uçak düşürdü/, 'kaybedilen obus ucak sayilmaz');
  assert.ok(r.notes.some((n) => /^Karşı ateş: b menzilindeki Kuzey birliklerine cevap verdi; vuranı gören radar olmadığı için yarı güçle\.$/.test(n.tr)));
});

test('SA-16: helikopter, IHA ve denizalti yakindaki denizaltiyi bulur; denizalti uzaktan yalniz gemi ve birliksiz hedef vurur', () => {
  const sunk = (rows, balance, km = 10) => mean(30, (seed) => lostOf(fight([unit('a', rows)], [unit('b', { submarine: 6 }, km)], { seed, balance }), 1));
  for (const rows of [{ helicopter: 24 }, { drone: 24 }, { submarine: 6 }]) {
    assert.ok(sunk(rows) > 0.2, JSON.stringify(rows));
    assert.equal(sunk(rows, OLD), 0);
  }
  assert.equal(sunk({ drone: 24 }, undefined, 60), 0, 'av mesafesinin disinda');
  const bal = { realWar: 1 };
  assert.equal(canStrikeWith({ forces: [{ typeId: 'submarine', count: 2 }] }, TYPES, bal), true);
  assert.equal(canStrikeWith({ forces: [{ typeId: 'submarine', count: 2 }] }, TYPES), false, 'eski komitede vuramaz');
  const sub = item('a', 'A', 0, { submarine: 2 });
  assert.equal(plan([sub, item('b', 'B', 20, { warship: 3 })]).shooters[0].strikeRows.length, 1);
  assert.equal(plan([sub, item('b', 'B', 20, {})]).shooters[0].strikeRows.length, 1, 'birliksiz tesis ya da sehir');
  const land = plan([sub, item('b', 'B', 20, { tank: 30 })]).shooters[0];
  assert.deepEqual([land.strikeRows.length, land.seaOnly, land.outOfRange], [0, true, false]);
});

// ---------------------------------------------------------------- Y11 ve SA-05, sunucu yolu

function scene({ lng = 35, lat = 39 } = {}) {
  const admin = makeProfile({ username: 'masa', displayName: 'Masa', role: 'admin', passHash: 'x' });
  const s = newSessionData({ name: 'Savaş', admin });
  const act = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const layer = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer.id;
  const [fa, fb] = ['Kuzey', 'Güney'].map((name) => act('faction:create', { faction: { name } }).data.faction.id);
  act('faction:relation', { a: fa, b: fb, relation: 'hostile' });
  const types = Object.fromEntries(['infantry', 'artillery', 'tank', 'submarine'].map((c) => [c, act('unitType:create', { unitType: { name: c, category: c } }).data.unitType.id]));
  const put = (title, km, rows, f, extra = {}) => act('item:create', { item: { type: 'marker', layerId: layer, title, ...(f ? { factionId: f } : {}), geometry: { type: 'Point', coordinates: [lng + km * KM / Math.cos((lat * Math.PI) / 180), lat] }, forces: Object.entries(rows).map(([k, count]) => ({ typeId: types[k], count })), ...extra } }).data.item.id;
  const places = [{ name: 'Testkent', nameTr: 'Testkent', lat, lng, pop: 2000000 }];
  const runner = createWarRunner();
  const go = async (op) => {
    const ctx = { civil: { civilianEstimate, newsText, places } };
    await runner.prepare({ s, sid: 'x', op, ctx, war: { simulateBattle, worker: false, pairTerrain: async (p, q) => ({ available: true, distanceKm: Math.hypot(p.lat - q.lat, p.lng - q.lng) * 111, losClear: true, elevA: 0, elevB: 0 }) }, terrainForBattle });
    return applyOp(s, admin, op, ctx).data.battle;
  };
  return { s, admin, act, put, go, fa, fb, types };
}
const plant = { economy: { kind: 'factory', owner: 'BWA' } };

test('Y11: tesise yan hasar ayni atesin dogrudan hasarinin en cok yarisi; buyuk catisma bile yan tesisi yikmaz, kucuk catisma dokunmaz', async () => {
  const k = scene();
  const gun = k.put('Top', -20, { artillery: 60 }, k.fa);
  const foe = k.put('Birlik', 0, { infantry: 3000 }, k.fb);
  const works = k.put('Fabrika', 0.8, {}, null, plant);
  const of = (r) => ((r.facilities || []).find((x) => x.itemId === works) || { damage: 0 }).damage;
  const strike = (target) => k.go({ kind: 'battle:strike', shooters: [gun], target, salvos: 3, seed: 5 });
  const direct = of(await strike(works));
  const side = of(await strike(foe));
  assert.ok(direct >= 40 && side > 5 && side * 2 <= direct, `dogrudan ${direct}, yan ${side}`);
  const near = k.put('Tugay', -1, { infantry: 20000, tank: 500, artillery: 500 }, k.fa);
  assert.ok(of(await k.go({ kind: 'battle:simulate', sideA: [near], sideB: [foe], rounds: 6, seed: 5 })) <= 50);
  const [x, y] = [k.put('Manga', -0.5, { tank: 10 }, k.fa), k.put('Manga 2', 0.5, { tank: 10 }, k.fb)];
  const small = await k.go({ kind: 'battle:simulate', sideA: [x], sideB: [y], rounds: 6, seed: 5 });
  assert.ok(of(small) < 30, `10 tanka 10 tank: ${of(small)}`);
  // denge carpani buyutulse de SIDE_SMALL_UNITS altindaki catisma yok edemez
  const huge = { ...small, replay: { rounds: [{ shots: [{ from: x, to: y, fx: 'shell', power: 5, dmg: 1e6 }] }], ends: [] } };
  const rows = (report) => facilityDamage({ report, items: k.s.items, unitTypes: k.s.unitTypes, balance: { realWar: 1, facilityDamage: 3 } })[0].damage;
  assert.equal(rows(huge), 59);
  const line = huge.sides[0].units[0].lines[0];
  assert.equal(rows({ ...huge, sides: [{ ...huge.sides[0], units: [{ ...huge.sides[0].units[0], lines: [{ ...line, before: SIDE_SMALL_UNITS }] }] }, huge.sides[1]] }), 100);
});

test('SA-05: sehir savasinda sivil kayip catismanin buyuklugunu izler; kirda dogrudan ates eski kurali izler', async () => {
  const civ = async (n, o = {}, balance = null) => {
    const k = scene(o);
    if (balance) k.act('session:balance', { patch: balance });
    const [a, b] = [k.put('A', -0.5, { infantry: n }, k.fa), k.put('B', 0.5, { infantry: n }, k.fb)];
    return ((await k.go({ kind: 'battle:simulate', sideA: [a], sideB: [b], rounds: 6, seed: 5 })).civilians || []).reduce((x, c) => x + c.casualties, 0);
  };
  const [small, big] = [await civ(100), await civ(10000)];
  assert.ok(big >= 150 && big <= 600, `10.000'e 10.000: ${big} sivil`);
  assert.ok(small >= 3 && big > small * 20, `100'e 100: ${small}`);
  assert.ok(await civ(10000, {}, { realWar: 0 }) < 20, 'eski kural: tavanda');
});

// ---------------------------------------------------------------- SA-17, SA-18, gizlilik

test('SA-17: rapor en cok uc neden yazar; islemeyen silah, eriyen sinif, belirleyici birlik ve sayi; iki dilli, kisa cizgili', () => {
  const r = fight([unit('a', { infantry: 20000 })], [unit('b', { infantry: 4000, tank: 300 }, 2)], { rounds: 12 });
  const text = r.reasons.map((x) => x.tr).join(' ');
  assert.ok(r.reasons.length > 0 && r.reasons.length <= 3);
  assert.match(text, /Güney piyade gücünün (tamamını|%\d+ kadarını) yitirdi; ayakta kalan başlıca birlik 29\d tank\./);
  assert.match(r.reasons.map((x) => x.en).join(' '), /Güney lost (all|\d+%) of its infantry; the main force left standing is 29\d tank\./);
  const armor = fight([unit('a', { infantry: 20000 })], [unit('b', { tank: 300 }, 2)], { rounds: 6 });
  assert.match(armor.reasons[0].tr, /^Kuzey piyadesi Güney zırhına işleyemedi: 300 zırhlının kaybı %\d\./);
  for (const x of [...r.reasons, ...armor.reasons]) assert.doesNotMatch(x.tr + x.en, /—|undefined|NaN|tur\b|round|faction/);
  assert.deepEqual(normalizeBattle(r).reasons, r.reasons, 'kayitta kalir');
  assert.equal('reasons' in fight([unit('a', { artillery: 9 })], [unit('b', { infantry: 100 }, 10)], { mode: 'strike', rounds: 1 }), false);
});

test('SA-18: saat ve hava yalniz o catisma icin; komiteninki degismez, secim raporda kalir; secimsiz istek eskisi gibi', async () => {
  const k = scene();
  const [a, b] = [k.put('A', -0.5, { infantry: 900 }, k.fa), k.put('B', 0.5, { infantry: 900 }, k.fb)];
  const op = { kind: 'battle:simulate', sideA: [a], sideB: [b], rounds: 6, seed: 5 };
  const day = await k.go({ ...op });
  const night = await k.go({ ...op, conditions: { time: 'night', weather: 'fog' } });
  assert.deepEqual(night.conditions, { time: 'night', weather: 'fog' });
  assert.equal(night.ownConditions, true);
  assert.equal('ownConditions' in day, false);
  assert.deepEqual(day.conditions, { time: 'day', weather: 'clear' });
  assert.ok(night.sides[1].lossPct < day.sides[1].lossPct);
  assert.notEqual((k.s.settings.conditions || {}).time, 'night');
  assert.deepEqual((await k.go({ ...op, conditions: { time: 'uydurma' } })).conditions, { time: 'day', weather: 'clear' }, 'gecersiz deger acik gunduz');
});

test('vurus sunucuda: karadaki hedefe denizalti nedeniyle reddedilir; karsi atesin kaybi uygulaninca vuran ikondan duser; delege hicbirini gormez', async () => {
  const k = scene();
  const sub = k.put('Denizaltı', -20, { submarine: 2 }, k.fa);
  const foe = k.put('Birlik', 0, { artillery: 200 }, k.fb);
  await assert.rejects(() => k.go({ kind: 'battle:strike', shooters: [sub], target: foe, seed: 1 }), (e) => /denizaltı uzaktan yalnız gemiyi/.test(e.message) && /submarine only strikes ships/.test(e.messageEn));
  const gun = k.put('Top', -20, { artillery: 60 }, k.fa);
  const r = await k.go({ kind: 'battle:strike', shooters: [gun], target: foe, salvos: 3, seed: 1 });
  assert.ok(r.summary.text.includes('Karşı ateş') && r.summary.textEn.includes('Counter-fire'));
  for (const x of [r.news.tr, r.news.en]) assert.doesNotMatch(x, /Karşı ateş|Counter-fire/, 'bulten taslagi cevap vereni soylemez');
  const left = r.sides[0].units[0].lines[0].after;
  assert.ok(left < 60);
  k.act('battle:apply', { id: r.id });
  assert.equal(k.s.items.find((x) => x.id === gun).forces[0].count, left);
  // Delege raporu, nedenleri ve dengeyi hicbir yoldan gormez
  const p = makeProfile({ username: 'del', displayName: 'Delege', role: 'delegate', passHash: 'x' });
  k.s.profiles.push(p);
  const view = JSON.stringify(filterStateFor(structuredClone(buildFullState(k.s)), p));
  for (const word of ['reasons', 'realWar', 'spotShare', 'Karşı ateş']) assert.equal(view.includes(word), false, word);
});

test('yeni kurallar rastgele girdide saglam: sayilar tam ve sinir icinde, ayni tohum ayni rapor', () => {
  let h = 99;
  const R = () => { h = (h * 1103515245 + 12345) % 2147483648; return h / 2147483648; };
  const pick = (l) => l[Math.floor(R() * l.length)];
  const rows = () => Object.fromEntries(Array.from({ length: 1 + Math.floor(R() * 4) }, () => [pick(UNIT_CATEGORIES).key, pick([1, 4, 30, 800])]));
  for (let i = 0; i < 400; i++) {
    const mode = R() < 0.4 ? 'strike' : null;
    const a = [unit('a', rows()), unit('a2', rows(), R() * 5)];
    const b = [unit('b', rows(), R() * 40), unit('b2', rows(), R() * 60, mode ? { role: 'screen' } : {})];
    const o = { mode, rounds: mode ? 3 : 1 + Math.floor(R() * 20), seed: i, pa: pick(['attack', 'defend', 'dug_in']) };
    const r = fight(a, b, o);
    for (const l of r.sides.flatMap((s) => s.units).flatMap((u) => u.lines)) assert.ok(Number.isInteger(l.after) && l.after >= 0 && l.after <= l.before, JSON.stringify(l));
    if (i % 20 === 0) assert.deepEqual(fight(a, b, o), r);
  }
});

test('kaynak: denge ekraninda iki anahtar ve aciklamasi, rapor penceresinde neden ve tarih dugmesi; tercih kayitlari seyrek', () => {
  const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const war = read('public/js/panels/war.js');
  for (const k of ['realWar', 'spotShare']) assert.ok(war.includes(`key: '${k}'`) && war.includes(`  ${k}: [`) && new RegExp(`  ${k}: \\(\\) => (t\\(|\\[)`).test(war), k);
  const battle = read('public/js/battle.js');
  for (const x of ['reasonsBlock(report)', 'daysBlock(report)', 'conditions.node', 'counterText(plan)']) assert.ok(battle.includes(x), x);
  for (const p of ['public/js/battle-real.js', 'public/js/panels/score-hints.js', 'shared/combat-real.js', 'shared/combat-report.js']) assert.equal(read(p).includes('—'), false, p);
  assert.equal('realWar' in storedBalance({ realWar: 0 }), false);
});
