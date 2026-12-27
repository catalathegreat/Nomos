// Uzaktan vurus (docs/SPEC-v5.md 7): plan, motor kipi, sunucu islemi. Motor ve plan gercektir; arazi yoktur, duz sayilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { simulateBattle, CONTACT_KM } from '../../shared/combat.js';
import { strikePlan, kmToRoute, canStrikeWith, standoffHit, OBSERVER_KM, STRIKE_CATEGORIES, INTERCEPT_KM, SEAD_KM } from '../../shared/strike.js';
import { defaultScores } from '../../shared/units.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const KM = 111.19; // ekvatorda bir boylam derecesi
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const lines = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
const unit = (itemId, km, spec, role = null, north = 0) => ({
  itemId, title: itemId, factionId: `f${itemId}`, lat: north / KM, lng: km / KM, lines: lines(spec), ...(role ? { role } : {}),
});
const strikeRun = (a, b, unitTypes, opts = {}) => simulateBattle({
  mode: 'strike',
  sides: [{ key: 'A', posture: 'attack', units: a }, { key: 'B', posture: opts.posture || 'defend', units: b }],
  unitTypes, rounds: opts.rounds ?? 1, seed: opts.seed ?? 7,
});
const lineOf = (r, key, itemId, id) => r.sides.find((s) => s.key === key).units.find((u) => u.itemId === itemId)?.lines.find((l) => l.typeId === id);
const avg = (n, f) => { let s = 0; for (let i = 1; i <= n; i++) s += f(i); return s / n; };

test('gozcu mesafesi motorun temas mesafesiyle ayni', () => {
  assert.equal(OBSERVER_KM, CONTACT_KM);
});

test('vurabilen kategoriler: agir birlikler var, havan ve MANPADS yok', () => {
  for (const k of ['artillery', 'rocket_artillery', 'warship', 'missile_ship', 'fighter', 'bomber']) assert.ok(STRIKE_CATEGORIES.has(k), k);
  for (const k of ['mortar', 'manpads', 'aa_gun', 'sam', 'tank', 'infantry']) assert.equal(STRIKE_CATEGORIES.has(k), false, k);
  const types = [card('m', 'mortar'), card('h', 'artillery')];
  assert.equal(canStrikeWith({ forces: lines({ m: 5 }) }, types), false);
  assert.equal(canStrikeWith({ forces: lines({ m: 5, h: 1 }) }, types), true);
  assert.equal(canStrikeWith({ forces: lines({ h: 0 }) }, types), false);
});

test('ucus yolu olcusu: yanindan, ucunun otesinden, ekvator disinda', () => {
  const from = { lat: 0, lng: 0 };
  const to = { lat: 0, lng: 100 / KM };
  assert.ok(Math.abs(kmToRoute({ lat: 30 / KM, lng: 50 / KM }, from, to) - 30) < 0.1, 'yandan');
  assert.ok(Math.abs(kmToRoute({ lat: 0, lng: 130 / KM }, from, to) - 30) < 0.1, 'ucun otesi');
  assert.ok(Math.abs(kmToRoute({ lat: 0, lng: -20 / KM }, from, to) - 20) < 0.1, 'usten geride');
  assert.ok(kmToRoute({ lat: 40, lng: 30 }, { lat: 40, lng: 30 }, { lat: 40, lng: 30 }) < 1e-6, 'sifir uzunluk');
  const north = kmToRoute({ lat: 60.5, lng: 10 }, { lat: 60, lng: 9 }, { lat: 60, lng: 11 });
  assert.ok(Math.abs(north - 55.6) < 1, `60. enlem ${north}`);
  assert.ok(kmToRoute({ lat: 0, lng: 180 }, { lat: 0, lng: 179 }, { lat: 0, lng: -179 }) < 1, '180. boylam yolun ustunde');
  assert.ok(kmToRoute({ lat: 0, lng: 0 }, { lat: 0, lng: 179 }, { lat: 0, lng: -179 }) > 19000, 'dunyanin obur yani yolda degil');
  assert.ok(kmToRoute({ lat: 0, lng: 36 }, { lat: 0, lng: 395 }, { lat: 0, lng: 37 }) < 1, 'dunya kopyasi');
});

function mapFixture() {
  const types = [
    card('how', 'artillery', {}, { rangeKm: 30 }), card('jet', 'fighter', {}, { rangeKm: 500 }), card('inf', 'infantry'), card('rad', 'radar', {}, { rangeKm: 200 }),
    card('sam', 'sam', {}, { rangeKm: 60 }), card('mp', 'manpads', {}, { rangeKm: 5 }), card('ship', 'warship', {}, { rangeKm: 40 }), card('tank', 'tank'),
  ];
  const at = (km, north = 0) => ({ type: 'Point', coordinates: [km / KM, north / KM] });
  const it = (id, factionId, km, spec, north = 0) => ({ id, type: 'marker', factionId, geometry: at(km, north), forces: lines(spec) });
  const relations = { 'a|b': 'hostile', 'a|n': 'neutral', 'a|d': 'ally', 'a|c': 'hostile', 'b|n': 'ally' };
  return { types, it, relations };
}

test('plan: menzil satir bazinda, radar kalir, menzil disi vuran isaretlenir', () => {
  const { types, it, relations } = mapFixture();
  const items = [it('base', 'a', 0, { how: 5, jet: 4, inf: 100, rad: 1 }), it('far', 'a', -400, { how: 5 }), it('t', 'b', 100, { inf: 50 })];
  const plan = strikePlan({ items, unitTypes: types, relations, shooterIds: ['base', 'far'], targetId: 't' });
  assert.deepEqual(plan.shooters[0].rows.map((r) => r.typeId).sort(), ['jet', 'rad'], 'obus menzil disi, piyade vurmaz');
  assert.deepEqual(plan.shooters[0].strikeRows.map((r) => r.typeId), ['jet']);
  assert.equal(plan.shooters[1].outOfRange, true);
  assert.equal(plan.shooters[1].strikeRows.length, 0);
});

test('plan: hava savunmasi yalniz ucak gidiyorsa, yol kapsaniyorsa ve dusmansa girer', () => {
  const { types, it, relations } = mapFixture();
  const items = [
    it('base', 'a', 0, { jet: 4 }), it('t', 'b', 100, { inf: 50 }),
    it('onroad', 'c', 50, { sam: 2, inf: 100 }, 40),
    it('beside', 'c', 50, { sam: 2 }, 80),
    it('neutral', 'n', 50, { sam: 2 }, 10),
    it('sameas', 'b', 180, { sam: 2 }),
    it('light', 'b', 50, { mp: 5 }, 4),
    it('radaronly', 'c', 50, { rad: 1 }, 10),
    it('ally', 'd', 50, { sam: 2 }, 10),
  ];
  const plan = strikePlan({ items, unitTypes: types, relations, shooterIds: ['base'], targetId: 't', approach: 'close' });
  assert.deepEqual(plan.defenders.map((d) => d.item.id).sort(), ['light', 'onroad', 'radaronly'], 'yolu kapsayan dusmanlar');
  const high = strikePlan({ items, unitTypes: types, relations, shooterIds: ['base'], targetId: 't' });
  assert.deepEqual(high.defenders.map((d) => d.item.id).sort(), ['onroad', 'radaronly'], 'yuksekten ucan ucaga MANPADS ulasamaz');
  assert.deepEqual(plan.defenders.find((d) => d.item.id === 'onroad').rows.map((r) => r.typeId), ['sam'], 'piyade girmez');
  const guns = strikePlan({ items: [it('base', 'a', 0, { how: 4 }), it('t', 'b', 20, { inf: 50 }), it('on', 'c', 10, { sam: 2 })], unitTypes: types, relations, shooterIds: ['base'], targetId: 't' });
  assert.equal(guns.defenders.length, 0, 'top atisinda hava savunmasi girmez');
});

test('plan: gozcu hedefe yakin dost birlik ya da hedefi kapsayan dost radar; ucak gozcu degil', () => {
  const { types, it, relations } = mapFixture();
  const items = [
    it('base', 'a', 0, { how: 5 }), it('t', 'b', 25, { inf: 50 }),
    it('near', 'a', 15, { inf: 10, jet: 2 }), it('allynear', 'd', 15, { inf: 10 }), it('neutralnear', 'n', 15, { inf: 10 }),
    it('radar', 'a', -100, { rad: 1, inf: 10 }), it('faraway', 'a', -100, { inf: 10 }),
  ];
  const plan = strikePlan({ items, unitTypes: types, relations, shooterIds: ['base'], targetId: 't' });
  const by = Object.fromEntries(plan.observers.map((o) => [o.item.id, o.rows.map((r) => r.typeId)]));
  assert.deepEqual(by, { near: ['inf'], allynear: ['inf'], radar: ['rad'] });
});

test('motor: topcu vurur, hedefin kara birlikleri karsilik vermez, kimse kirilmaz, kazanan yok', () => {
  const types = [card('how', 'artillery', {}, { rangeKm: 30 }), card('inf', 'infantry'), card('tank', 'tank')];
  const r = strikeRun([unit('a', 0, { how: 200 })], [unit('b', 5, { inf: 100, tank: 20 })], types, { rounds: 3 });
  assert.equal(r.mode, 'strike');
  assert.equal(lineOf(r, 'A', 'a', 'how').lost, 0);
  assert.ok(lineOf(r, 'B', 'b', 'inf').lost > 0);
  assert.equal(r.summary.winner, 'draw');
  assert.equal(r.sides.some((s) => s.broken), false, 'buyuk kayipta bile kirilma yok');
  assert.equal(r.roundsPlayed, 3);
  assert.match(r.summary.text, /uzaktan vurdu/);
  assert.match(r.summary.textEn, /struck/);
});

test('motor: ucak yol ustundeki SAM tarafindan vurulur, SAM vurulmaz; SAM yoksa kayip yok', () => {
  const types = [card('jet', 'fighter', { stealth: 0 }), card('inf', 'infantry'), card('sam', 'sam', { detection: 80 }, { rangeKm: 60 })];
  const run = (seed, screen) => strikeRun([unit('a', 0, { jet: 40 })], [unit('b', 100, { inf: 500 }), ...screen], types, { seed });
  const withSam = avg(40, (seed) => run(seed, [unit('s', 50, { sam: 20 }, 'screen', 40)]).sides[0].units[0].lines[0].lost);
  const without = avg(40, (seed) => run(seed, []).sides[0].units[0].lines[0].lost);
  assert.ok(withSam > 1, `SAM ateş etti: ${withSam}`);
  assert.equal(without, 0);
  const r = run(1, [unit('s', 50, { sam: 20 }, 'screen', 40)]);
  assert.equal(lineOf(r, 'B', 's', 'sam').lost, 0);
  assert.ok(r.notes.some((n) => n.tr.startsWith('Uçuş yolunda hava savunması')));
  assert.match(r.summary.text, /uçak düşürdü/);
  assert.equal(r.sides[1].label, 'b', 'yanin adi hedeften gelir');
});

test('motor: yol ustundeki savunma bombayi iptal etmez; yalniz yolun ortasini kapsayan SAM da ates eder', () => {
  const types = [card('jet', 'fighter', { stealth: 0 }), card('inf', 'infantry'), card('sam', 'sam', { detection: 80 }, { rangeKm: 60 })];
  const run = (seed) => strikeRun([unit('a', 0, { jet: 40 })], [unit('b', 200, { inf: 500 }), unit('s', 130, { sam: 20 }, 'screen', 30)], types, { seed });
  assert.ok(avg(30, (seed) => lineOf(run(seed), 'B', 'b', 'inf').lost) > 5, 'bomba dustu');
  const mid = (seed) => strikeRun([unit('a', 0, { jet: 40 })], [unit('b', 400, { inf: 500 }), unit('s', 200, { sam: 20 }, 'screen', 30)], types, { seed });
  assert.ok(avg(30, (seed) => mid(seed).sides[0].units[0].lines[0].lost) > 1, 'ussu ve hedefi kapsamayan SAM yolu kapsiyor');
});

test('motor: hedef bitince salvolar durur, yok edildi isareti hedefe bakar, kayip orani savunmayi saymaz', () => {
  const types = [card('jet', 'fighter', { stealth: 0 }), card('inf', 'infantry'), card('sam', 'sam', { detection: 90 }, { rangeKm: 60 }), card('parked', 'fighter')];
  const r = strikeRun([unit('a', 0, { jet: 200 })], [unit('b', 100, { inf: 5 }), unit('s', 50, { sam: 20 }, 'screen', 20)], types, { rounds: 3, seed: 2 });
  assert.equal(r.roundsPlayed, 1, 'hedef ilk salvoda bitti');
  assert.equal(r.sides[1].wiped, true);
  assert.equal(r.sides[1].lossPct, 100, 'SAM orana girmez');
  assert.equal(r.sides[1].units.find((u) => u.itemId === 's').role, 'screen');
  assert.equal(r.sides[1].factions.some((f) => f.id === 'fs'), false);
});

test('motor: kimse ates etmeyen vurusta hafif silah notu yok, vuran ucak gozcu degil, yerdeki ucak baskini bozmaz', () => {
  const types = [card('jet', 'fighter', { stealth: 0 }), card('how', 'artillery', {}, { rangeKm: 200 }), card('inf', 'infantry'), card('parked', 'fighter')];
  for (let seed = 1; seed <= 40; seed++) {
    const r = strikeRun([unit('a', 0, { jet: 20 })], [unit('b', 100, { inf: 200 })], types, { seed });
    assert.equal(r.notes.some((n) => /hafif silah/.test(n.tr)), false);
  }
  const hit = (km) => avg(40, (seed) => lineOf(strikeRun([unit('a', 0, { how: 40 }), unit('j', km, { jet: 5 })], [unit('b', 100, { inf: 500 })], types, { seed }), 'B', 'b', 'inf').lost);
  const only = avg(40, (seed) => lineOf(strikeRun([unit('a', 0, { how: 40 })], [unit('b', 100, { inf: 500 })], types, { seed }), 'B', 'b', 'inf').lost);
  assert.ok(hit(95) >= only, 'ucak hedefi vurur ama');
  const guns = strikeRun([unit('a', 0, { how: 40 }), unit('j', 95, { jet: 5 })], [unit('b', 100, { inf: 500 })], types, { seed: 3 });
  assert.ok(guns.notes.some((n) => n.tr.startsWith('Gözcüsüz ateş')), 'topcu gozcusuz kaldi');
  const stealthy = [card('jet', 'fighter', { stealth: 100 }), ...types.slice(1)];
  const seenByParked = strikeRun([unit('a', 0, { jet: 20 })], [unit('b', 100, { inf: 200, parked: 10 })], stealthy, { seed: 1 });
  assert.equal(seenByParked.notes.some((n) => n.tr.startsWith('Hava savunması gördü')), false);
});

test('motor: yol menzil disinda kalan savunma ates etmez, raporda gorunmez', () => {
  const types = [card('jet', 'fighter', { stealth: 0 }), card('inf', 'infantry'), card('sam', 'sam', { detection: 80 }, { rangeKm: 30 })];
  const r = strikeRun([unit('a', 0, { jet: 40 })], [unit('b', 100, { inf: 500 }), unit('s', 50, { sam: 20 }, 'screen', 200)], types);
  assert.equal(r.sides[0].units[0].lines[0].lost, 0);
  assert.equal(r.sides[1].units.some((u) => u.itemId === 's'), false);
});

test('motor: gizlilik ucus yolunda da gecerli, gorulmeyen ucak vurulmaz', () => {
  const types = [card('jet', 'fighter', { stealth: 100 }), card('inf', 'infantry'), card('sam', 'sam', { detection: 50 }, { rangeKm: 60 })];
  const lost = avg(40, (seed) => strikeRun([unit('a', 0, { jet: 40 })], [unit('b', 100, { inf: 500 }), unit('s', 50, { sam: 20 }, 'screen', 10)], types, { seed }).sides[0].units[0].lines[0].lost);
  assert.equal(lost, 0);
});

test('motor: uzaktan atis MANPADS menzilinin disinda kalir, isabet duser; yakindan tam isabet, MANPADS ates eder; SAM ikisinde de', () => {
  const types = [card('jet', 'fighter', { stealth: 0 }), card('inf', 'infantry'), card('mp', 'manpads', { detection: 90 }), card('sam', 'sam', { detection: 90 }, { rangeKm: 60 })];
  const run = (seed, approach, target) => simulateBattle({
    mode: 'strike', approach, rounds: 1, seed, unitTypes: types,
    sides: [{ key: 'A', posture: 'attack', units: [unit('a', 0, { jet: 100 })] }, { key: 'B', posture: 'defend', units: [unit('b', 200, target)] }],
  });
  const jets = (approach, target) => avg(60, (seed) => run(seed, approach, target).sides[0].units[0].lines[0].lost);
  const hit = (approach) => avg(60, (seed) => lineOf(run(seed, approach, { inf: 2000 }), 'B', 'b', 'inf').lost);
  assert.equal(jets('standoff', { inf: 500, mp: 40 }), 0, 'uzaktan: MANPADS ulasamaz');
  assert.ok(jets('close', { inf: 500, mp: 40 }) > 1, 'yakindan: MANPADS ates eder');
  assert.ok(jets('standoff', { inf: 500, sam: 40 }) > 1, 'uzaktan: 60 km SAM 40 km uzaga ulasir');
  const r = run(1, 'standoff', { inf: 500, mp: 40 });
  assert.ok(r.notes.some((n) => n.tr.startsWith('Uzaktan atış')));
  assert.ok(r.notes.some((n) => n.tr.startsWith('Ulaşamadı')));
  assert.ok(r.replay.rounds[0].shots.some((s) => s.fx === 'strike' && s.far));
  assert.equal(run(1, 'close', { inf: 500 }).replay.rounds[0].shots.some((s) => s.far), false);
});

test('motor: uzaktan atisin etkisi ucagin isabet puaniyla orantili, 100 puanda kayip yok', () => {
  assert.deepEqual([0, 50, 100, 150, -5].map((v) => Math.round(standoffHit(v) * 100)), [60, 80, 100, 100, 60]);
  const ratioAt = (accuracy) => {
    // Radar ikisinde de goruyor: baskin bonusu oran disinda kalsin, fark yalniz uzaktan atistan gelsin
    const types = [card('jet', 'fighter', { stealth: 0, accuracy }), card('inf', 'infantry'), card('rad', 'radar', { detection: 100 }, { rangeKm: 400 })];
    const hit = (approach) => avg(200, (seed) => lineOf(simulateBattle({
      mode: 'strike', approach, rounds: 1, seed, unitTypes: types,
      sides: [{ key: 'A', posture: 'attack', units: [unit('a', 0, { jet: 100 })] }, { key: 'B', posture: 'defend', units: [unit('b', 200, { inf: 5000 }), unit('r', 200, { rad: 2 }, 'screen')] }],
    }), 'B', 'b', 'inf').lost);
    return hit('standoff') / hit('close');
  };
  for (const [accuracy, want] of [[0, 0.6], [50, 0.8], [100, 1]]) {
    const ratio = ratioAt(accuracy);
    assert.ok(Math.abs(ratio - want) < 0.05, `isabet ${accuracy}: ${ratio}`);
  }
  const noteOf = (accuracy) => strikeRun([unit('a', 0, { jet: 10 })], [unit('b', 200, { inf: 500 })], [card('jet', 'fighter', { accuracy }), card('inf', 'infantry')]).notes.map((n) => n.tr).find((x) => x.startsWith('Uzaktan atış'));
  assert.match(noteOf(50), /%20 düştü/);
  assert.match(noteOf(100), /etkisi düşmedi/);
});

const air = (a, b, types, opts = {}) => simulateBattle({
  mode: 'strike', approach: opts.approach, rounds: opts.rounds ?? 1, seed: opts.seed ?? 7, unitTypes: types,
  sides: [{ key: 'A', posture: 'attack', units: a }, { key: 'B', posture: 'defend', units: b }],
});

test('plan: onleme ucagi yolu kapsiyorsa kalkar, menzil en cok 200 km, bombardiman ucagi ve top atisinda kalkmaz', () => {
  const { types, it, relations } = mapFixture();
  const list = [card('bomb', 'bomber'), ...types];
  const items = [
    it('base', 'a', 0, { jet: 4 }), it('t', 'b', 100, { inf: 50 }),
    it('yakin', 'c', 50, { jet: 10 }, 150), it('uzak', 'c', 50, { jet: 10 }, 300), it('bomba', 'c', 50, { bomb: 10 }, 100), it('tarafsiz', 'n', 50, { jet: 10 }, 50),
  ];
  const plan = strikePlan({ items, unitTypes: list, relations, shooterIds: ['base'], targetId: 't' });
  assert.deepEqual(plan.defenders.map((d) => d.item.id), ['yakin']);
  assert.equal(plan.defenders[0].fighters, true);
  assert.equal(INTERCEPT_KM, 200);
  const guns = strikePlan({ items: [it('base', 'a', 0, { how: 4 }), it('t', 'b', 20, { inf: 50 }), it('yakin', 'c', 10, { jet: 10 })], unitTypes: list, relations, shooterIds: ['base'], targetId: 't' });
  assert.equal(guns.defenders.length, 0);
});

test('motor: onleme ucagi korumasiz bombardiman ucagini vurur, eskort karsilik verir, ikisi de kayip verir, hava ustunlugu yazar', () => {
  const types = [card('bomb', 'bomber', { stealth: 0 }), card('jet', 'fighter', { stealth: 0 }), card('cap', 'fighter', { stealth: 0 }), card('inf', 'infantry'), card('rad', 'radar', { detection: 90 }, { rangeKm: 400 })];
  const raid = (seed, spec) => air([unit('a', 0, spec)], [unit('b', 300, { inf: 2000 }), unit('c', 150, { cap: 50, rad: 1 }, 'screen', 20)], types, { seed, rounds: 2 });
  const bombs = avg(40, (seed) => lineOf(raid(seed, { bomb: 50 }), 'A', 'a', 'bomb').lost);
  assert.ok(bombs > 3, `onleme bombardimani vurdu: ${bombs}`);
  const capAlone = avg(40, (seed) => lineOf(raid(seed, { bomb: 50 }), 'B', 'c', 'cap').lost);
  assert.equal(capAlone, 0, 'bombardiman ucagi havaya ates etmez');
  const capEscort = avg(40, (seed) => lineOf(raid(seed, { bomb: 50, jet: 50 }), 'B', 'c', 'cap').lost);
  assert.ok(capEscort > 1, `eskort karsilik verdi: ${capEscort}`);
  const escorted = avg(40, (seed) => lineOf(raid(seed, { bomb: 50, jet: 50 }), 'A', 'a', 'bomb').lost);
  assert.ok(escorted < bombs, `eskort bombardimani korudu: ${bombs} -> ${escorted}`);
  const r = raid(1, { bomb: 50, jet: 200 });
  assert.ok(r.notes.some((n) => n.tr.startsWith('Önleme: c / cap')));
  assert.ok(r.notes.some((n) => n.tr.startsWith('Hava üstünlüğü')));
  assert.match(r.summary.text, /önleme uçakları|Karşılamaya çıkan/);
  assert.ok(r.replay.rounds[0].shots.some((s) => s.fx === 'intercept'));
});


test('motor: onleme 200 km\'den kalkar, ates etmeden vurulan onleme ucagi tabloda, vuranin gemisi onleme ucagina ates etmez', () => {
  const types = [card('jet', 'fighter', { stealth: 0 }), card('cap', 'fighter', { stealth: 0 }), card('inf', 'infantry'), card('rad', 'radar', { detection: 90 }, { rangeKm: 800 }), card('ship', 'warship', {}, { rangeKm: 400 })];
  const far = avg(60, (seed) => lineOf(air([unit('a', 0, { jet: 40 })], [unit('b', 300, { inf: 500 }), unit('c', 150, { cap: 30 }, 'screen', 240), unit('r', 150, { rad: 1 }, 'screen')], types, { seed }), 'A', 'a', 'jet').lost);
  assert.equal(far, 0, '240 km uzaktaki onleme ucagi kalkmaz');
  let hidden = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const r = air([unit('a', 0, { jet: 40 })], [unit('b', 300, { inf: 500 }), unit('c', 150, { cap: 30 }, 'screen', 20), unit('r', 150, { rad: 1 }, 'screen')], types, { seed });
    const fromLog = r.roundsLog.flatMap((x) => x.events).some((e) => e.tr.startsWith('c / cap'));
    const inTable = r.sides[1].units.some((u) => u.itemId === 'c');
    if (fromLog && !inTable) hidden += 1;
  }
  assert.equal(hidden, 0, 'kaybi olan onleme ucagi tabloda');
  const ship = avg(60, (seed) => lineOf(air([unit('a', 0, { ship: 40 })], [unit('b', 300, { inf: 500 }), unit('c', 150, { cap: 30 }, 'screen', 20)], types, { seed }), 'B', 'c', 'cap')?.lost || 0);
  assert.equal(ship, 0);
});

test('motor: onleme baskisi eskortsuz vurusu zayiflatir, eskort once onleme ucagina ates eder, it dalasi simetrik, hava ustunlugu dogru yana', () => {
  const types = [card('bomb', 'bomber', { stealth: 0 }), card('jet', 'fighter', { stealth: 0 }), card('cap', 'fighter', { stealth: 0 }), card('inf', 'infantry'), card('rad', 'radar', { detection: 90 }, { rangeKm: 800 })];
  const raid = (seed, a, capN, rounds = 1) => air([unit('a', 0, a)], [unit('b', 300, { inf: 5000 }), unit('c', 150, { cap: capN }, 'screen', 20), unit('r', 150, { rad: 1 }, 'screen')], types, { seed, rounds });
  const ground = (capN) => avg(60, (seed) => lineOf(raid(seed, { bomb: 50 }, capN), 'B', 'b', 'inf').lost);
  assert.ok(ground(200) < ground(0) * 0.75, `baski: ${ground(0)} -> ${ground(200)}`);
  assert.ok(ground(1) > ground(0) * 0.97, `tek onleme ucagi filoyu durdurmaz: ${ground(0)} -> ${ground(1)}`);
  // Ulasamadigi ucusa baski yok
  const reach = (seed, capN) => air([unit('a', 0, { bomb: 50 })], [unit('b', 300, { inf: 5000 }), unit('c', 150, { cap: capN }, 'screen', 260), unit('r', 150, { rad: 1 }, 'screen')], types, { seed });
  const farCap = avg(60, (seed) => lineOf(reach(seed, 300), 'B', 'b', 'inf').lost);
  assert.ok(farCap > ground(0) * 0.97, `menzil disi onleme baski yapmaz: ${farCap}`);
  assert.ok(raid(1, { bomb: 50 }, 200).notes.some((n) => n.tr.startsWith('Önleme baskısı')));
  const capLoss = avg(60, (seed) => lineOf(raid(seed, { jet: 50 }, 50), 'B', 'c', 'cap')?.lost || 0);
  assert.ok(capLoss > 5, `eskort once havaya: ${capLoss}`);
  // Tek onleme ucagi eskortun yere atesini cekmez
  const escortGround = (capN) => avg(60, (seed) => lineOf(raid(seed, { jet: 40 }, capN), 'B', 'b', 'inf').lost);
  assert.ok(escortGround(1) > escortGround(0) * 0.7, `tek onleme: ${escortGround(0)} -> ${escortGround(1)}`);
  // Yerde neredeyse hedef yokken iki filo yalniz birbirine ates eder: kayiplar birbirine yakin olmali
  const duel = (seed) => air([unit('a', 0, { jet: 50 })], [unit('b', 300, { inf: 1 }), unit('c', 150, { cap: 50 }, 'screen', 20), unit('r', 150, { rad: 1 }, 'screen')], types, { seed, rounds: 3 });
  const a = avg(100, (seed) => lineOf(duel(seed), 'A', 'a', 'jet').lost);
  const b = avg(100, (seed) => lineOf(duel(seed), 'B', 'c', 'cap')?.lost || 0);
  assert.ok(Math.abs(a - b) / Math.max(a, b) < 0.2, `it dalasi: ${a} / ${b}`);
  const lone = air([unit('a', 0, { jet: 1 })], [unit('b', 300, { inf: 10 }), { ...unit('c', 150, { cap: 1 }, 'screen', 20), factionId: 'fdiger' }, unit('r', 150, { rad: 1 }, 'screen')], types, { rounds: 3 });
  const note = lone.notes.find((n) => n.tr.startsWith('Hava üstünlüğü'));
  if (note && !note.tr.includes('kimse')) {
    const left = (key, id, type) => lineOf(lone, key, id, type)?.after || 0;
    assert.ok(note.tr.includes(' c ') ? left('B', 'c', 'cap') > 0 : left('A', 'a', 'jet') > 0, note.tr);
  }
});

test('motor: gorulmeden ates eden onleme ucagi daha cok vurur; hedef ikonun ucaklari kalkmaz', () => {
  const types = (stealth) => [card('bomb', 'bomber', { stealth: 0 }), card('cap', 'fighter', { stealth }), card('inf', 'infantry'), card('rad', 'radar', { detection: 90 }, { rangeKm: 400 })];
  const hit = (stealth) => avg(100, (seed) => lineOf(air([unit('a', 0, { bomb: 50 })], [unit('b', 300, { inf: 500 }), unit('c', 150, { cap: 30, rad: 1 }, 'screen', 20)], types(stealth), { seed }), 'A', 'a', 'bomb').lost);
  assert.ok(hit(100) >= hit(0) * 0.95, 'gizlilik onleme ucagini kotulestirmez');
  const parked = air([unit('a', 0, { bomb: 50 })], [unit('b', 300, { cap: 30 })], types(0));
  assert.equal(lineOf(parked, 'A', 'a', 'bomb').lost, 0, 'yerdeki ucak kalkmaz');
});

test('motor: radar avi ates radar ve SAM\'a gider, radar duserse sonraki salvoda SAM kor kalir', () => {
  const types = [card('jet', 'fighter', { stealth: 60 }), card('inf', 'infantry'), card('sam', 'sam', { detection: 0 }, { rangeKm: 50 }), card('rad', 'radar', { detection: 90, health: 0 }, { rangeKm: 200 })];
  const target = { inf: 500, sam: 10, rad: 2 };
  const run = (seed, approach) => air([unit('a', 0, { jet: 60 })], [unit('b', 300, target)], types, { seed, approach });
  const rad = (approach) => avg(60, (seed) => lineOf(run(seed, approach), 'B', 'b', 'rad').lost);
  assert.ok(rad('sead') > rad('standoff') * 1.2, `radar avi: ${rad('standoff')} -> ${rad('sead')}`);
  // Once radar: 20 SAM'in yaninda bile radar cogunlukla duser
  const crowded = [...types.slice(0, 3), card('rad', 'radar', { detection: 90, health: 0 }, { rangeKm: 200 })];
  const radarDown = avg(100, (seed) => (lineOf(air([unit('a', 0, { jet: 20 })], [unit('b', 300, { sam: 20, rad: 1 })], crowded, { seed, approach: 'sead' }), 'B', 'b', 'rad').lost ? 1 : 0));
  assert.ok(radarDown > 0.5, `radar once: ${radarDown}`);
  // Radar ve SAM yoksa radar avi uzaktan atistan zayif
  const plain = [card('jet', 'fighter', { stealth: 60 }), card('inf', 'infantry')];
  const ground = (approach) => avg(60, (seed) => lineOf(air([unit('a', 0, { jet: 60 })], [unit('b', 300, { inf: 2000 })], plain, { seed, approach }), 'B', 'b', 'inf').lost);
  assert.ok(ground('sead') < ground('standoff') * 0.6, `bos hedef: ${ground('standoff')} -> ${ground('sead')}`);
  assert.ok(air([unit('a', 0, { jet: 60 })], [unit('b', 300, { inf: 2000 })], plain, { approach: 'sead' }).notes.some((n) => n.tr.includes('hedefte radar ya da SAM yok')));
  const inf = (approach) => avg(60, (seed) => lineOf(run(seed, approach), 'B', 'b', 'inf').lost);
  assert.ok(inf('sead') < inf('standoff') * 0.5, `piyadeye ates azaldi: ${inf('standoff')} -> ${inf('sead')}`);
  assert.equal(avg(40, (seed) => run(seed, 'sead').sides[0].units[0].lines[0].lost), 0, 'SAM menzili 70 km uzaga yetmez');
  assert.equal(SEAD_KM, 70);
  assert.ok(run(1, 'sead').notes.some((n) => n.tr.startsWith('Radar avı')));
  const again = run(1, 'sead').replay.rounds[0].shots.find((s) => s.fx === 'strike');
  assert.equal(again.far, 70);
});

test('motor: SAM ucagi goremezse rapor nedenini yazar', () => {
  const types = [card('jet', 'fighter', { stealth: 100 }), card('inf', 'infantry'), card('sam', 'sam', { detection: 50 }, { rangeKm: 60 })];
  const r = strikeRun([unit('a', 0, { jet: 20 })], [unit('b', 100, { inf: 200 }), unit('s', 80, { sam: 10 }, 'screen')], types);
  assert.ok(r.notes.some((n) => n.tr.startsWith('Görmedi: s / sam')), JSON.stringify(r.notes));
});

test('motor: ucak yerdeki ucagi, topcu yerdeki ucagi vurur; yerdeki ucak ates etmez ve gizliligi islemez', () => {
  const types = [card('jet', 'fighter', { stealth: 0 }), card('how', 'artillery', {}, { rangeKm: 60 }), card('parked', 'fighter', { stealth: 100 })];
  const byAir = strikeRun([unit('a', 0, { jet: 100 })], [unit('b', 100, { parked: 100 })], types);
  assert.ok(lineOf(byAir, 'B', 'b', 'parked').lost > 0, 'ucak yerdeki ucagi vurdu');
  assert.equal(lineOf(byAir, 'A', 'a', 'jet').lost, 0, 'yerdeki ucak karsilik vermez');
  assert.ok(byAir.notes.some((n) => n.tr.startsWith('Yerde yakalandı')));
  const byGun = strikeRun([unit('a', 0, { how: 100 })], [unit('b', 30, { parked: 100 })], types);
  assert.ok(lineOf(byGun, 'B', 'b', 'parked').lost > 0, 'topcu yerdeki ucagi vurdu');
});

test('motor: hedefteki hava savunmasi ve gemi ucaga ates eder, topcuya etmez', () => {
  const types = [
    card('jet', 'fighter', { stealth: 0 }), card('how', 'artillery', {}, { rangeKm: 60 }), card('ship', 'warship', { detection: 80 }, { rangeKm: 40 }),
    card('mp', 'manpads', { detection: 80 }), card('parked', 'fighter'), card('inf', 'infantry'),
  ];
  const bySea = avg(40, (seed) => strikeRun([unit('a', 0, { jet: 40 })], [unit('b', 30, { ship: 20 })], types, { seed }).sides[0].units[0].lines[0].lost);
  assert.ok(bySea > 0, 'gemi ucaga');
  const guns = avg(40, (seed) => strikeRun([unit('a', 0, { how: 40 })], [unit('b', 30, { ship: 20, mp: 20 })], types, { seed }).sides[0].units[0].lines[0].lost);
  assert.equal(guns, 0, 'topcuya kimse ates etmez');
});

test('motor: gozcu dolayli atesi guclendirir, ates etmez, raporda yok', () => {
  const types = [card('how', 'artillery', {}, { rangeKm: 30 }), card('inf', 'infantry')];
  const hit = (extra) => avg(60, (seed) => lineOf(strikeRun([unit('a', 0, { how: 40 }), ...extra], [unit('b', 25, { inf: 500 })], types, { seed }), 'B', 'b', 'inf').lost);
  const blind = hit([]);
  const seen = hit([unit('o', 20, { inf: 10 }, 'observer')]);
  assert.ok(seen > blind * 2, `${blind} -> ${seen}`);
  const r = strikeRun([unit('a', 0, { how: 40 }), unit('o', 20, { inf: 10 }, 'observer')], [unit('b', 25, { inf: 500 })], types);
  assert.equal(r.sides[0].units.some((u) => u.itemId === 'o'), false);
  assert.equal(r.notes.some((n) => n.tr.startsWith('Yedek')), false);
});

test('motor: salvo arttikca kayip artar, normal catisma mode alani almaz', () => {
  const types = [card('how', 'artillery', {}, { rangeKm: 30 }), card('inf', 'infantry')];
  const loss = (rounds) => avg(40, (seed) => lineOf(strikeRun([unit('a', 0, { how: 40 })], [unit('b', 10, { inf: 2000 })], types, { seed, rounds }), 'B', 'b', 'inf').lost);
  assert.ok(loss(3) > loss(1) * 2);
  const plainReport = simulateBattle({ sides: [{ key: 'A', units: [unit('a', 0, { inf: 10 })] }, { key: 'B', units: [unit('b', 1, { inf: 10 })] }], unitTypes: types, seed: 1 });
  assert.equal('mode' in plainReport, false);
});

// ---------------------------------------------------------------- sunucu

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Vuruş', admin });
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(d);
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const layer = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey', color: '#2563eb' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Güney', color: '#c2410c' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const type = (name, category, extra = {}) => run('unitType:create', { unitType: { name, category, ...extra } }).data.unitType;
  const how = type('Obüs', 'artillery', { rangeKm: 30 });
  const mor = type('Havan', 'mortar', { rangeKm: 30 });
  const inf = type('Piyade', 'infantry');
  const jet = type('Jet', 'fighter', { scores: { stealth: 0 } });
  const sam = type('SAM', 'sam', { rangeKm: 60, scores: { detection: 90 } });
  const mk = (title, factionId, km, forces, north = 0) => run('item:create', {
    item: { type: 'marker', layerId: layer.id, title, factionId, forces, geometry: { type: 'Point', coordinates: [35 + km / KM, 33 + north / KM] } },
  }).data.item;
  const ctx = { simulate: simulateBattle };
  return { s, admin, d, run, fa, fb, how, mor, inf, jet, sam, mk, ctx };
}

test('battle:strike: yalniz menzildeki vurucu satirlar ates eder, diger satirlar yerinde kalir, rapor uygulanir', () => {
  const { s, run, fa, fb, how, inf, mk, ctx } = setup();
  const base = mk('Üs', fa.id, 0, [{ typeId: how.id, count: 200 }, { typeId: inf.id, count: 50 }]);
  const target = mk('Hedef', fb.id, 20, [{ typeId: inf.id, count: 500 }]);
  const res = run('battle:strike', { shooters: [base.id], target: target.id, seed: 3 }, ctx);
  const b = res.data.battle;
  assert.equal(b.mode, 'strike');
  assert.deepEqual(b.strike, { shooters: [base.id], target: target.id, posture: 'defend', salvos: 1, approach: 'standoff' });
  assert.equal(b.sides[0].units[0].lines.length, 1, 'piyade motora gitmedi');
  assert.equal(b.basis.find((x) => x.itemId === base.id).lines.length, 2, 'dayanak butun satirlar');
  const lost = b.sides[1].units[0].lines[0].lost;
  assert.ok(lost > 0);
  run('battle:apply', { id: b.id });
  const after = (id) => s.items.find((x) => x.id === id).forces;
  assert.equal(after(target.id)[0].count, 500 - lost);
  assert.deepEqual(after(base.id).map((x) => x.count), [200, 50], 'vuran kayip vermez, piyade oldugu gibi');
  assert.throws(() => run('battle:apply', { id: b.id }), /zaten uygulandı/);
});

test('battle:strike: otomatik SAM ucagi vurur, uygulanir, SAM ikonuna dokunulmaz, ikon degisince rapor reddedilir', () => {
  const { s, run, fa, fb, jet, inf, sam, mk, ctx } = setup();
  const base = mk('Üs', fa.id, 0, [{ typeId: jet.id, count: 60 }]);
  const target = mk('Hedef', fb.id, 100, [{ typeId: inf.id, count: 500 }]);
  const shield = mk('Kalkan', fb.id, 50, [{ typeId: sam.id, count: 30 }], 20);
  const b = run('battle:strike', { shooters: [base.id], target: target.id, seed: 5, salvos: 3 }, ctx).data.battle;
  assert.ok(b.sides[0].units[0].lines[0].lost > 0, 'SAM secilmeden ates etti');
  assert.ok(b.sides[1].units.some((u) => u.itemId === shield.id), 'ates eden raporda');
  assert.equal(b.basis.some((x) => x.itemId === shield.id), false);
  assert.equal(b.rounds, 3);
  run('battle:apply', { id: b.id });
  assert.equal(s.items.find((x) => x.id === shield.id).forces[0].count, 30);
  const again = run('battle:strike', { shooters: [base.id], target: target.id, seed: 6 }, ctx).data.battle;
  run('item:update', { id: target.id, patch: { forces: [{ typeId: inf.id, count: 400 }] } });
  assert.throws(() => run('battle:apply', { id: again.id }), /değişti/);
});

test('battle:strike: onleme ucagi kaybi ikonuna yazilir, ikon rapordan sonra degisirse reddedilir', () => {
  const { s, run, fa, fb, jet, inf, mk, ctx } = setup();
  const base = mk('Üs', fa.id, 0, [{ typeId: jet.id, count: 300 }]);
  const target = mk('Hedef', fb.id, 200, [{ typeId: inf.id, count: 500 }]);
  const cap = mk('Devriye', fb.id, 100, [{ typeId: jet.id, count: 200 }], 30);
  const b = run('battle:strike', { shooters: [base.id], target: target.id, seed: 2, salvos: 3 }, ctx).data.battle;
  assert.ok(b.basis.some((x) => x.itemId === cap.id));
  const line = b.sides[1].units.find((u) => u.itemId === cap.id).lines[0];
  assert.ok(line.lost > 0, 'onleme ucagi vuruldu');
  run('battle:apply', { id: b.id });
  assert.equal(s.items.find((x) => x.id === cap.id).forces[0].count, 200 - line.lost);
  const next = run('battle:strike', { shooters: [base.id], target: target.id, seed: 3 }, ctx).data.battle;
  run('item:update', { id: cap.id, patch: { forces: [{ typeId: jet.id, count: 1 }] } });
  assert.throws(() => run('battle:apply', { id: next.id }), /değişti/);
});

test('battle:strike dogrulama: iki dilli hatalar, salvo siniri, iliski, delege izni', () => {
  const { s, d, run, fa, fb, how, mor, inf, mk, ctx } = setup();
  const base = mk('Üs', fa.id, 0, [{ typeId: how.id, count: 5 }]);
  const mortar = mk('Havan', fa.id, 0, [{ typeId: mor.id, count: 5 }]);
  const target = mk('Hedef', fb.id, 20, [{ typeId: inf.id, count: 50 }]);
  const far = mk('Uzak', fb.id, 300, [{ typeId: inf.id, count: 50 }]);
  const own = mk('Kendi', fa.id, 10, [{ typeId: inf.id, count: 50 }]);
  const rival = mk('Rakip Topçu', fb.id, 5, [{ typeId: how.id, count: 5 }]);
  const bad = (payload, re) => assert.throws(() => run('battle:strike', payload, ctx), (e) => e.name === 'OpError' && !!e.messageEn && re.test(e.message));
  bad({ shooters: [], target: target.id }, /seçin/);
  bad({ shooters: [base.id] }, /seçin/);
  bad({ shooters: [base.id], target: base.id }, /kendini/);
  bad({ shooters: [mortar.id], target: target.id }, /uzaktan vurabilen/);
  bad({ shooters: [base.id], target: far.id }, /menzil dışında/);
  bad({ shooters: [base.id], target: own.id }, /iki yanda/);
  bad({ shooters: ['yok'], target: target.id }, /bulunamadı/);
  bad({ shooters: [base.id, rival.id], target: own.id }, /düşman taraflar/);
  assert.equal(run('battle:strike', { shooters: [base.id], target: target.id, salvos: 99 }, ctx).data.battle.rounds, 3);
  assert.equal(run('battle:strike', { shooters: [base.id], target: target.id, salvos: 0 }, ctx).data.battle.rounds, 1);
  const forced = run('battle:strike', { shooters: [base.id], target: own.id, force: true }, ctx).data.battle;
  assert.ok(forced.notes.some((n) => n.tr.startsWith('Zorlanarak')));
  const count = s.battles.length;
  assert.throws(() => applyOp(s, d, { kind: 'battle:strike', shooters: [base.id], target: target.id }, ctx), (e) => e.name === 'OpError');
  assert.equal(s.battles.length, count);
});
