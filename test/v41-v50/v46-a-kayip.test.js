// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 Y1 ve O11: aracin, ucagin ve geminin murettebati (rapor,
// bilanco, ulke, esir defteri), yitirilen techizatin yorgunlugu, cevrilen birlikler, birakilan esirin birligine donmesi. Butun sayilar oyun verisidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { army, country, delegate, track, unit } from '../yardimcilar/v41-s-ortak.js';
import { applyOp } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { collectChronicle } from '../../server/chronicle.js';
import { renderBattle } from '../../server/chronicle-render.js';
import { simulateBattle } from '../../shared/combat.js';
import { casualtiesOf } from '../../shared/combat-factors.js';
import { newsText, prisonersOf } from '../../shared/civil.js';
import { reportTotal, tallyReports, tallyText } from '../../shared/casualty.js';
import { GEAR_TIRE, applyLosses, warLoad, weightOf } from '../../shared/army.js';
import { CREW, crewLoss, crewOf } from '../../shared/crew.js';
import { encircled } from '../../shared/encircle.js';
import { prisonerHomes } from '../../shared/prisoners.js';
import { warLosses } from '../../shared/war-impact.js';
import { worldInputs } from '../../shared/world-inputs.js';
import { filterStateFor } from '../../shared/visibility.js';
import { UNIT_CATEGORIES, combatValue, defaultScores } from '../../shared/units.js';

const people = (x) => x.killed + x.wounded + x.captured;
const item = (c, id) => c.s.items.find((it) => it.id === id);
// Turkiye ve Suriye savasta; kuvvetler: { kategori: sayi }
function field(A, B, { km = 2, rounds = 12, seed = 5 } = {}) {
  const c = country('middle');
  country('middle', { id: 'SYR', c });
  const a = army(c, 'TUR', 'Kuzey');
  const b = army(c, 'SYR', 'Guney');
  c.act('faction:relation', { a, b, relation: 'hostile' });
  const types = {};
  const typeOf = (k) => (types[k] ||= c.act('unitType:create', { unitType: { name: k, category: k } }).data.unitType.id);
  const put = (f, lng, forces, extra = {}) => c.act('item:create', { item: { type: 'marker', layerId: c.s.layers[0].id, title: `Kol ${lng}`, factionId: f, geometry: { type: 'Point', coordinates: [lng, 39] },
    forces: Object.entries(forces).map(([k, count]) => ({ typeId: typeOf(k), count })), ...extra } }).data.item.id;
  const at = put(a, 35, A);
  const bt = put(b, 35 + km / 86.4, B);
  const fight = () => applyOp(c.s, c.admin, { kind: 'battle:simulate', sideA: [at], sideB: [bt], rounds, seed }, { simulate: simulateBattle }).data.battle;
  return { c, a, b, at, bt, put, typeOf, fight };
}
const linesOf = (r, i) => r.sides[i].units.flatMap((u) => u.lines);

test('murettebat tablosu: her aracin, ucagin, geminin sayisi var; piyade sinifinda bir kisi, insansizda sifir', () => {
  for (const c of UNIT_CATEGORIES) {
    if (c.targetClass === 'infantry') assert.equal(crewOf(c.key), 1, c.key);
    else assert.ok(Number.isInteger(CREW[c.key]), c.key);
  }
  assert.equal(crewOf('yok'), 0);
  assert.deepEqual(casualtiesOf('drone', 40, 1, 16), { captured: 12 }, 'insansiz arac ele gecer, kimse olmez');
  for (const [lost, share, damaged] of [[10, 0, 4], [1, 1, 0], [275, 0.4, 110], [7, 0.9, 3]]) {
    const x = casualtiesOf('tank', lost, share, damaged);
    const same = casualtiesOf('infantry', (lost - damaged) * 4, share);
    assert.deepEqual(x.crew, same, 'olu, yarali ve esir payi piyadeninkiyle ayni');
  }
  assert.equal('crew' in casualtiesOf('tank', 4, 1, 4), false, 'hepsi onarilacaksa murettebat kaybi yok');
});

test('tank, ucak ve top kaybi ulkede hissedilir: olenler nufustan duser, techizat yorar, onizleme uygulananla ayni', () => {
  for (const [k, n] of [['tank', 2000], ['fighter', 300], ['artillery', 600]]) {
    const w = field({ [k]: n }, { [k]: n });
    const r = w.fight();
    const before = w.c.view('TUR');
    const shown = w.c.act('battle:impact', { id: r.id }).data.rows;
    const done = w.c.act('battle:apply', { id: r.id }).data.battle;
    assert.deepEqual(done.impact, shown, k);
    const after = w.c.view('TUR');
    const line = linesOf(r, 0)[0];
    assert.equal(people(crewLoss(line)), (line.lost - (line.damaged || 0)) * crewOf(k), k);
    assert.equal(before.card.econ.population - after.card.econ.population, crewLoss(line).killed, k);
    assert.ok(after.calc.warFatigue > (before.calc.warFatigue || 0) && after.card.econ.gdpGrowth < before.card.econ.gdpGrowth, `${k}: ${after.calc.warFatigue}`);
    // techizatin payi: yalniz kisi sayilsaydi yorgunluk daha az olurdu
    const { by } = warLosses({ ...r, applied: true }, w.c.s, { index: worldInputs(w.c.s).index });
    const x = by.get('TUR');
    const lost = line.lost - (line.damaged || 0);
    assert.equal(x.won.gear || x.rest.gear, lost * weightOf(k), k);
  }
  const load = warLoad({ dead: 10, gear: 1000 }, 1e7);
  assert.ok(Math.abs(load - warLoad({ dead: 10 + 1000 * GEAR_TIRE }, 1e7)) < 1e-12);
});

test('eski rapor: crew alani yoksa arac kaybi ulkeye yazilmaz, bilanco eskisi gibi', () => {
  const w = field({ tank: 800 }, { tank: 800 });
  const r = w.fight();
  const old = JSON.parse(JSON.stringify(r), (k, v) => (k === 'crew' ? undefined : v));
  w.c.s.battles = w.c.s.battles.map((b) => (b.id === r.id ? old : b));
  assert.equal(w.c.act('battle:apply', { id: r.id }).data.battle.impact, undefined);
  const t = tallyReports(w.c.s.battles, { factions: w.c.s.factions });
  assert.equal(t.totals.personnel, 0);
  assert.equal('crew' in t.totals, false);
  assert.ok(t.totals.vehicles > 0);
});

test('bilanco: murettebat kisi kaybinin icinde, payi ayri; dusen raporun toplami ayni sonucu verir; metin iki dilde yazar', () => {
  const w = field({ tank: 900, infantry: 3000 }, { tank: 300, infantry: 2000 });
  const r = w.c.act('battle:apply', { id: w.fight().id }).data.battle;
  const t = tallyReports([r], { factions: w.c.s.factions });
  const b = t.rows.find((x) => x.factionId === w.b);
  const [inf, tank] = ['infantry', 'tank'].map((k) => linesOf(r, 1).find((l) => l.category === k));
  assert.equal(b.crew, people(crewLoss(tank)));
  assert.equal(b.personnel, inf.lost + b.crew);
  assert.equal(b.killed + b.wounded + b.captured, b.personnel);
  assert.equal(t.totals.crew, t.rows.reduce((n, x) => n + (x.crew || 0), 0));
  const total = reportTotal(r, { factions: w.c.s.factions });
  assert.deepEqual(tallyReports([total], { factions: w.c.s.factions }).rows, t.rows);
  const text = tallyText(t);
  assert.ok(text.includes('kişisi araç, uçak ve gemi mürettebatı') && text.includes('vehicle, aircraft and ship crew'), text);
});

test('ucak gemisinin hava grubu: dusen ucagin pilotu tarafina ve ulkesine yazilir; batan gemiyle giden ucak ikinci kez sayilmaz', () => {
  const w = field({ warship: 1 }, { sam: 40, radar: 4, infantry: 400 }, { km: 150 });
  const f = w.typeOf('fighter');
  const cv = w.typeOf('carrier');
  w.c.act('item:update', { id: w.at, patch: { forces: [{ typeId: cv, count: 2, embarked: [{ typeId: f, count: 60 }] }] } });
  const r = w.c.act('battle:apply', { id: w.fight().id }).data.battle;
  const deck = r.carrier.find((x) => x.side === 'A').embarked[0];
  assert.ok(deck.lost > 0, JSON.stringify(deck));
  assert.equal(people(crewLoss(deck)), deck.lost);
  const row = tallyReports([r], { factions: w.c.s.factions }).rows.find((x) => x.factionId === w.a);
  const ship = linesOf(r, 0)[0];
  assert.equal(row.crew, deck.lost + people(crewLoss(ship)));
  const got = r.impact.find((x) => x.owner === 'TUR');
  assert.equal((got.dead || 0) + (got.wounded || 0) + (got.captured || 0), row.crew);
});

test('esir murettebat deftere ve bultene girer; yalniz arac kaybeden kirilan yanda da esirleri alan taraf yazilir; binlik ayraci', () => {
  const w = field({ tank: 3000 }, { tank: 600 }, { rounds: 20 });
  const r = w.fight();
  assert.ok(r.sides[1].broken, 'Guney kirildi');
  const taken = linesOf(r, 1).reduce((n, l) => n + crewLoss(l).captured, 0);
  assert.ok(taken > 0);
  assert.equal(r.sides[1].captor, w.a);
  assert.equal(prisonersOf(r), taken);
  w.c.act('battle:apply', { id: r.id });
  assert.deepEqual(w.c.s.factions.find((f) => f.id === w.a).held, [{ factionId: w.b, count: taken }]);
  const big = { ...r, sides: [{ ...r.sides[0] }, { ...r.sides[1], units: [{ lines: [{ category: 'infantry', captured: 1082 }] }] }] };
  assert.match(newsText({ report: big }).tr, /1\.082 kişi esir alındı\.$/);
  assert.match(newsText({ report: big }).en, /1,082 people were taken prisoner\.$/);
});

test('kronoloji: catismanin satirinda taraf basina asker ve arac kaybi', () => {
  const w = field({ tank: 900, infantry: 3000 }, { tank: 300, infantry: 2000 });
  w.c.act('battle:apply', { id: w.fight().id });
  const m = collectChronicle(w.c.s, { scope: 'all', lang: 'tr' });
  assert.equal(m.battles[0].losses.length, 2);
  const line = (lang) => renderBattle(m.battles[0], { lang }).replace(/<[^>]+>/g, '');
  assert.match(line('tr'), /Kayıp: Kuzey [\d.]+ asker, [\d.]+ araç; Guney [\d.]+ asker/);
  assert.match(line('en'), /Losses: Kuzey personnel [\d,]+, vehicles [\d,]+; Guney personnel/);
  assert.equal(JSON.stringify(collectChronicle(w.c.s, { scope: 'public', lang: 'tr' })).includes('losses'), false);
});

// ---------------------------------------------------------------- esirlerin donusu

test('birakilan esir geldigi birligin iyilesenler listesine yazilir, tek geri al adimi; defterden yalniz birakilan duser', () => {
  const w = field({ infantry: 30000, tank: 300 }, { infantry: 4000 });
  const r = w.fight();
  w.c.act('battle:apply', { id: r.id });
  const held = () => (w.c.s.factions.find((f) => f.id === w.a).held || [{ count: 0 }])[0].count;
  const n = held();
  assert.ok(n > 100, `esir: ${n}`);
  const other = w.put(w.b, 36, { infantry: 9000 });
  const homes = prisonerHomes(w.c.s, w.a, w.b);
  assert.deepEqual(homes.map((h) => [h.id, h.from]), [[w.bt, n], [other, 0]], 'once geldigi birlik');
  const healing = () => (item(w.c, w.bt).recovering || []).reduce((sum, x) => sum + x.count, 0);
  const was0 = healing();
  const h = track(w.c);
  const before = JSON.stringify([w.c.s.items, w.c.s.factions]);
  w.c.act('faction:prisoners', { id: w.a, factionId: w.b, count: n - 60, to: w.bt });
  assert.equal(held(), n - 60);
  assert.equal(healing() - was0, 60); // savasin yaralilari da ayni listede
  h.undo();
  assert.equal(JSON.stringify([w.c.s.items, w.c.s.factions]), before, 'ikisi birden geri geldi');
  w.c.act('faction:prisoners', { id: w.a, factionId: w.b, count: 0, to: w.bt });
  const was = (item(w.c, w.bt).forces || []).reduce((sum, x) => sum + x.count, 0);
  const all = healing();
  assert.equal(all, was0 + n);
  w.c.s.settings.gameDate = '2027-01-01'; // yaralilarin iyilesme gunu gecti
  w.c.act('item:recover', { id: w.bt });
  assert.equal(item(w.c, w.bt).forces.reduce((sum, x) => sum + x.count, 0), was + all, 'birlige dondu');
});

test('esir: baska tarafin, piyadesi olmayan ya da esiri artiran secim reddedilir; birliksiz birakma eskisi gibi', () => {
  const w = field({ infantry: 30000, tank: 300 }, { infantry: 4000 });
  w.c.act('battle:apply', { id: w.fight().id });
  const tanks = w.put(w.b, 36.5, { tank: 50 });
  const n = w.c.s.factions.find((f) => f.id === w.a).held[0].count;
  for (const [to, count] of [[w.at, 0], [tanks, 0], ['yok', 0], [w.bt, n + 5]]) {
    assert.throws(() => w.c.act('faction:prisoners', { id: w.a, factionId: w.b, count, to }), /Esirler bu birliğe dönemez/);
  }
  assert.equal(w.c.s.factions.find((f) => f.id === w.a).held[0].count, n, 'red hicbir sey yazmadi');
  w.c.act('faction:prisoners', { id: w.a, factionId: w.b, count: 0 });
  assert.equal(w.c.s.factions.find((f) => f.id === w.a).held, undefined);
});

// ---------------------------------------------------------------- cevrilen birlikler

const KM = 1 / 111.19;
function ring({ foes, friends = [], self = 1000, size = 5000 }) {
  const c = country('middle');
  const a = army(c, 'TUR', 'Kusatan');
  const b = army(c, 'SYR', 'Kusatilan');
  c.act('faction:relation', { a, b, relation: 'hostile' });
  const at = ([x, y]) => [35 + (x * KM) / Math.cos((39 * Math.PI) / 180), 39 + y * KM];
  const me = unit(c, b, self, at([0, 0]));
  const near = friends.map((p) => unit(c, b, self, at(p)));
  const by = foes.map((p) => unit(c, a, size, at(p)));
  return { c, a, b, me, near, by, at, map: () => encircled(c.s) };
}

test('cevrilme: 30 km icinde uc yonde daha guclu dusman; iki yonde, uzakta, zayifken ya da dusman degilken yok', () => {
  const three = ring({ foes: [[0, 10], [12, 0], [0, -14]] });
  assert.deepEqual([...three.map()], [[three.me, three.by]], 'yakin dusman once');
  assert.equal(ring({ foes: [[0, 10], [12, 0]] }).map().size, 0);
  assert.equal(ring({ foes: [[0, 10], [12, 0], [0, -40]] }).map().size, 0);
  assert.equal(ring({ foes: [[0, 10], [12, 0], [0, -14]], self: 50000 }).map().size, 0, 'daha guclu birlik cevrilmis sayilmaz');
  three.c.act('faction:relation', { a: three.a, b: three.b, relation: 'ceasefire' });
  assert.equal(three.map().size, 0);
});

test('cevrilme: disarida dost varsa yol aciktir; birlikte cevrilen dostlar cep olur; planlanan ve imha edilen sayilmaz', () => {
  const foes = [[0, 12], [14, 0], [0, -14], [-14, 0]];
  const pocket = ring({ foes, friends: [[2, 2]] });
  assert.deepEqual([...pocket.map().keys()].sort(), [pocket.me, ...pocket.near].sort());
  const open = ring({ foes: [[0, 10], [12, 0], [0, -14]], friends: [[-20, 0]] });
  assert.equal(open.map().size, 0, 'batidaki dost cevrilmemis');
  pocket.c.act('items:bulkUpdate', { ids: pocket.by.slice(0, 2), patch: { status: 'planned' } });
  assert.equal(pocket.map().size, 0);
});

test('ikmali kesmek toplu ve tek geri al adimi; delegenin kopyasinda iz yok', () => {
  const w = ring({ foes: [[0, 12], [14, 0], [0, -14], [-14, 0]], friends: [[2, 2]] });
  const who = delegate(w.c, 'suriye');
  w.c.act('layer:update', { id: w.c.s.layers[0].id, patch: { visibility: { mode: 'public' } } });
  const seen = () => JSON.stringify(filterStateFor(buildFullState(w.c.s), who).items);
  const before = seen();
  const h = track(w.c);
  w.c.act('items:bulkUpdate', { ids: [w.me, ...w.near], patch: { cutOff: true } });
  assert.ok([w.me, ...w.near].every((id) => item(w.c, id).cutOff === true));
  assert.equal(seen(), before);
  h.undo();
  assert.ok([w.me, ...w.near].every((id) => !item(w.c, id).cutOff));
});

test('yeni milis karti duzenli piyadenin altinda dogar', () => {
  const value = (k) => combatValue({ category: k, scores: defaultScores(k) });
  assert.equal(value('militia'), 38);
  assert.equal(value('infantry'), 50);
});

test('kayipsiz kart: techizat yalniz yorgunluga girer, nufusa dokunmaz', () => {
  const c = country('middle');
  const g = c.s.govs.TUR;
  const next = applyLosses(g, { dead: 0, gear: 50000 }, { date: c.s.settings.gameDate });
  assert.equal(next.econ, g.econ);
  assert.notEqual(next, g);
});
