// SPEC-v8 2. asama motor testleri (docs/SPEC-v8.md 5): ihtiyat (reserve), karargah kategorisi (hq), kayip turleri (killed,
// wounded, captured) ve esirleri alan faction (captor). Kurgusal MUN kriz oyunu: kartlar oyun dengesi icindir, gercek silah
// verisi yoktur. Motor ve yardimcilar gercektir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateBattle, casualtiesOf, RESERVE_ROUND_DEFAULT, HQ_BREAKDOWN } from '../../shared/combat.js';
import { defaultScores, UNIT_CATEGORIES, unitCategory, combatValue } from '../../shared/units.js';
import { detections } from '../../shared/intel.js';
import { newsText, prisonersOf } from '../../shared/civil.js';
import { scenarios } from '../yardimcilar/savas-senaryo.js';
import { stripCasualties } from '../yardimcilar/savas-esdeger.js';

const KM = 111.19; // ekvatorda bir boylam derecesi
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const lines = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
const unit = (itemId, km, spec, extra = {}, north = 0) => ({
  itemId, title: itemId, factionId: `f${itemId[0]}`, lat: north / KM, lng: km / KM, lines: lines(spec), ...extra,
});
const unitOf = (r, itemId) => r.sides.flatMap((s) => s.units).find((u) => u.itemId === itemId);
const lineOf = (r, itemId, typeId) => unitOf(r, itemId).lines.find((l) => l.typeId === typeId);
const battle = (A, B, types, opts = {}) => simulateBattle({
  sides: [{ key: 'A', posture: opts.postureA || 'attack', units: A }, { key: 'B', posture: opts.postureB || 'defend', units: B }],
  unitTypes: types, rounds: opts.rounds ?? 6, seed: opts.seed ?? 1, ...opts.extra,
});
const firedBy = (r, itemId, round) => r.replay.rounds[round - 1].shots.some((s) => s.from === itemId);

// ---------------------------------------------------------------- ihtiyat

const rtypes = [card('inf', 'infantry'), card('tank', 'tank')];

test('ihtiyat: 1. turda ates etmez, hedef olmaz, kayip vermez; catisma girmeden biterse tabloda kayipsiz ve notu yazilir', () => {
  const r = battle([unit('a0', 0, { inf: 300 }), unit('a1', 0.5, { tank: 50 }, { reserve: true })], [unit('b0', 1, { inf: 300 })], rtypes, { rounds: 1 });
  const a1 = unitOf(r, 'a1');
  assert.equal(a1.joinedRound, 0);
  assert.equal(lineOf(r, 'a1', 'tank').lost, 0);
  assert.equal(firedBy(r, 'a1', 1), false, 'ihtiyat ates etmedi');
  assert.equal(r.replay.rounds[0].shots.some((s) => s.to === 'a1'), false, 'ihtiyata ates edilmedi');
  assert.ok(r.notes.some((n) => n.tr === 'İhtiyat: a1 çatışmaya girmedi.' && n.en === 'Reserve: a1 was never committed.'));
  // Gece dogrulamasi (tarayici D-4): girmeyen ihtiyat yalniz kendi notunda, Yedek notunda ikinci kez sayilmaz
  assert.ok(!r.notes.some((n) => n.tr.startsWith('Yedek: ')), JSON.stringify(r.notes));
  // reserveRound verilmedi: min(3, tur sayisi), en az 2 (gece dogrulamasi D-6)
  assert.equal(r.reserveRound, Math.max(2, Math.min(RESERVE_ROUND_DEFAULT, 1)));
});

test('ihtiyat: reserveRound gelince girer ve o turdan itibaren ates eder', () => {
  // A mevzide ve kalabalik: kaybi %25'e varmaz, kimse kirilmaz; ihtiyat tam 3. turda girer
  const r = battle([unit('a0', 0, { inf: 1000 }), unit('a1', 0.5, { tank: 50 }, { reserve: true })], [unit('b0', 1, { inf: 600 })], rtypes,
    { rounds: 4, postureA: 'dug_in', postureB: 'defend', extra: { reserveRound: 3 } });
  assert.equal(r.roundsPlayed, 4);
  assert.equal(unitOf(r, 'a1').joinedRound, 3);
  assert.equal(firedBy(r, 'a1', 1) || firedBy(r, 'a1', 2), false);
  assert.equal(firedBy(r, 'a1', 3), true);
  assert.ok(r.notes.some((n) => n.tr === 'İhtiyat: a1 3. adımda çatışmaya girdi.' && n.en === 'Reserve: a1 joined the battle at step 3.'));
  assert.equal(r.reserveRound, 3);
});

test('ihtiyat: yaninin kaybi %25i gecince reserveRound beklenmeden girer', () => {
  const r = battle([unit('a0', 0, { inf: 200 }), unit('a1', 0.5, { tank: 50 }, { reserve: true })], [unit('b0', 1, { inf: 900 })], rtypes,
    { rounds: 12, postureA: 'defend', postureB: 'attack', extra: { reserveRound: 12 } });
  const joined = unitOf(r, 'a1').joinedRound;
  assert.ok(joined >= 2 && joined < 12, `erken girdi: ${joined}`);
  // Girdigi turun basinda A'nin kaybi esikteydi: bir onceki tura kadarki tablo kaybi bunu gosterir (kaba denetim)
  assert.ok(r.roundsPlayed >= joined);
});

test('ihtiyat: catisma ihtiyat girmeden biterse oteki satirlar ihtiyatsiz catismayla ayni, kirilmaya etkisiz', () => {
  // A ilk turda kirilir: ihtiyat hic girmez
  const A = [unit('a0', 0, { inf: 100 })];
  const B = [unit('b0', 1, { inf: 5000 })];
  const plain = battle(A, B, rtypes, { rounds: 10, postureA: 'attack', postureB: 'defend', seed: 4, extra: { conditions: {} } });
  const withRes = battle([...A, unit('a1', 0.5, { tank: 50 }, { reserve: true })], B, rtypes, { rounds: 10, postureA: 'attack', postureB: 'defend', seed: 4, extra: { reserveRound: 10, conditions: {} } });
  assert.ok(plain.sides[0].broken, 'A kirilir');
  assert.equal(plain.roundsPlayed, 1);
  assert.equal(unitOf(withRes, 'a1').joinedRound, 0);
  assert.deepEqual(unitOf(withRes, 'a0').lines, unitOf(plain, 'a0').lines);
  assert.deepEqual(unitOf(withRes, 'b0').lines, unitOf(plain, 'b0').lines);
  assert.equal(withRes.sides[0].broken, plain.sides[0].broken);
  assert.equal(withRes.roundsPlayed, plain.roundsPlayed);
  assert.equal(withRes.sides[0].lossPct, plain.sides[0].lossPct, 'girmeyen ihtiyat kayip oranina sayilmaz');
  assert.equal(lineOf(withRes, 'a1', 'tank').lost, 0);
  assert.equal('withdrew' in unitOf(withRes, 'a1'), false, 'catismaya girmeyen ihtiyat cekilmis sayilmaz');
});

test('ihtiyat: ayni girdi ayni rapor; uzaktan vurusta yok sayilir', () => {
  const A = [unit('a0', 0, { inf: 400 }), unit('a1', 0.5, { tank: 30 }, { reserve: true })];
  const B = [unit('b0', 1, { inf: 500, tank: 10 })];
  assert.deepEqual(battle(A, B, rtypes, { rounds: 8, seed: 9 }), battle(A, B, rtypes, { rounds: 8, seed: 9 }));
  const types = [card('art', 'artillery', {}, { rangeKm: 40 }), card('inf', 'infantry')];
  const strike = (extra) => simulateBattle({
    mode: 'strike', approach: 'standoff',
    sides: [{ key: 'A', posture: 'attack', units: [unit('a0', 0, { art: 10 }, extra)] }, { key: 'B', posture: 'defend', units: [unit('b0', 20, { inf: 300 })] }],
    unitTypes: types, rounds: 1, seed: 3, conditions: {},
  });
  const r = strike({ reserve: true });
  assert.equal('joinedRound' in unitOf(r, 'a0'), false);
  assert.equal('reserveRound' in r, false);
  assert.deepEqual(r.sides, strike({}).sides);
});

// ---------------------------------------------------------------- karargah

test('karargah: kategori listenin sonunda, ates etmez, sensor degil, savas degeri komuta puanini katar', () => {
  // SPEC-v8 8: ikmal birligi karargahin arkasina, listenin sonuna eklendi; karargah eski kategorilerin hemen ardinda kalir.
  // SPEC-v9 1.3: elektronik harp ikmal birliginin arkasinda
  // SPEC-v21: ardindan yalniz sonradan eklenen kategoriler (kamikaze IHA, ucak gemisi)
  const keys = UNIT_CATEGORIES.map((c) => c.key).filter((k) => !['loitering_munition', 'carrier'].includes(k));
  assert.deepEqual(keys.slice(-3), ['hq', 'logistics', 'ew']);
  const cat = unitCategory('hq');
  assert.deepEqual(cat.attrs, ['health', 'defense', 'concealment', 'command']);
  assert.ok(Object.values(cat.targets).every((v) => v === 0));
  const low = combatValue(card('h', 'hq', { command: 0 }));
  const high = combatValue(card('h', 'hq', { command: 100 }));
  assert.ok(high > low);
  // Istihbarat taramasi karargahi sensor saymaz
  const types = [card('h', 'hq', { command: 100 }), card('tank', 'tank')];
  const icon = (id, f, km, spec) => ({ id, type: 'marker', factionId: f, geometry: { type: 'Point', coordinates: [km / KM, 0] }, forces: lines(spec) });
  const items = [icon('hq', 'f1', 0, { h: 1 }), icon('near', 'f2', 10, { tank: 5 })];
  assert.deepEqual(detections({ items, unitTypes: types, factions: [{ id: 'f1' }, { id: 'f2' }], relations: { 'f1|f2': 'hostile' } }), []);
});

test('karargah: kapsamdaki ikonun atesi komuta 100 de yaklasik %10 artar; kapsam disi ikon etkilenmez', () => {
  const run = (command, hqKm) => {
    const types = [card('h', 'hq', { command }, { rangeKm: hqKm }), card('inf', 'infantry')];
    // a0 yalniz karargah (ates etmez), a1 ates eder. B kalabalik: tek turda kayip neredeyse dogrusal
    const r = battle([unit('a0', 0, { h: 1 }, {}, 2), unit('a1', 0, { inf: 100000 })], [unit('b0', 1, { inf: 1000000 })], types, { rounds: 1, seed: 5 });
    return { lost: lineOf(r, 'b0', 'inf').lost, notes: r.notes };
  };
  const base = run(0, 50).lost;
  const boosted = run(100, 50);
  const ratio = boosted.lost / base;
  assert.ok(ratio > 1.08 && ratio < 1.105, `oran ${ratio}`);
  assert.ok(boosted.notes.some((n) => n.tr === 'Komuta: a0 komuta alanındaki 1 ikonun ateşi +%10.' && n.en === "Command: 1 icon in a0's command area fired 10% harder."), JSON.stringify(boosted.notes));
  // Komuta alani 1 km: a1 (2 km gunde) kapsam disinda, sonuc komuta puanindan bagimsiz ve not yok
  const out0 = run(0, 1);
  const out100 = run(100, 1);
  assert.equal(out100.lost, out0.lost);
  assert.equal(out100.notes.some((n) => n.tr.startsWith('Komuta')), false);
});

test('karargah: dusunce sonraki turlardan komuta kopuklugu; ates %8 az ve notu yazilir', () => {
  const types = [card('h', 'hq', { command: 100, health: 0, defense: 0, concealment: 0 }), card('inf', 'infantry'), card('tank', 'tank')];
  const A = (hq) => [unit('a0', 0, hq ? { h: 1 } : { inf: 0 }), unit('a1', 0, { inf: 500 })];
  const r = battle(A(true), [unit('b0', 1, { tank: 200 })], types, { rounds: 3, postureA: 'defend', postureB: 'attack', seed: 2 });
  assert.equal(lineOf(r, 'a0', 'h').after, 0, 'karargah dustu');
  const note = r.notes.find((n) => n.tr.startsWith('Komuta kopukluğu: a0 '));
  assert.ok(note, JSON.stringify(r.notes));
  assert.match(note.tr, /^Komuta kopukluğu: a0 1\. adımda düştü, komuta alanındaki ikonların ateşi %8 azaldı\.$/);
  assert.match(note.en, /^Command breakdown: a0 fell at step 1, icons in its command area fired 8% less\.$/);
  assert.equal(HQ_BREAKDOWN, 0.92);
});

test('karargah: kopukluk etkisi olculur: 2. turda a1in atesi kapsami hic olmayan esine gore tam %8 az', () => {
  // B yalniz arac vurur: a1 (piyade) hic kayip vermez, karargah 1. turda duser. Iki catisma yalniz karargahin a1'i kapsayip
  // kapsamadigiyla ayrilir (komuta 100: 1. turda a1 kapsamda %10 fazla, 2. turda %8 az); rastgele sayi sirasi ayni kalir.
  // Gece dogrulamasi D-3: komuta 0 karargah kimseyi kapsamaz, o yuzden olcu komuta 100 ile
  const types = (hqKm) => [
    card('h', 'hq', { command: 100, health: 0, defense: 0, concealment: 0 }, { rangeKm: hqKm }), card('inf', 'infantry'),
    card('vinf', 'infantry', {}, { targets: { infantry: 0, vehicle: 1, air: 0, sea: 0 } }),
  ];
  const fight = (covered) => battle(
    [unit('a0', 0, { h: 1 }, {}, covered ? 0 : 0.5), unit('a1', 0, { inf: 500 })], [unit('b0', 1, { vinf: 2000 })],
    types(covered ? 50 : 0.1), { rounds: 2, postureA: 'defend', postureB: 'attack', seed: 2, extra: { conditions: {} } },
  );
  const dmg = (r, round) => r.replay.rounds[round - 1].shots.filter((s) => s.from === 'a1').reduce((n, s) => n + s.dmg, 0);
  const x = fight(true);
  const y = fight(false);
  assert.equal(lineOf(x, 'a0', 'h').after, 0, 'karargah dustu');
  assert.equal(lineOf(x, 'a1', 'inf').lost, 0, 'a1 ates almadi');
  assert.ok(x.notes.some((n) => n.tr.startsWith('Komuta kopukluğu: a0 1. adımda')), JSON.stringify(x.notes));
  assert.equal(y.notes.some((n) => n.tr.startsWith('Komuta kopukluğu')), false, 'kapsanmayan ikon kopukluk yasamaz');
  const first = dmg(x, 1) / dmg(y, 1);
  assert.ok(Math.abs(first - 1.1) < 0.002, `1. tur orani ${first}`);
  const ratio = dmg(x, 2) / dmg(y, 2);
  assert.ok(Math.abs(ratio - HQ_BREAKDOWN) < 0.002, `2. tur orani ${ratio}`);
});

test('karargah: dayaniklilik acikken kapsam kirilma esigine +3 puan katar', () => {
  const types = [card('h', 'hq'), card('inf', 'infantry')];
  const run = (spec) => battle([unit('a0', 0, spec)], [unit('b0', 1, { inf: 400 })], types,
    { rounds: 1, postureA: 'defend', postureB: 'defend', extra: { balance: { cohesion: 1 } } });
  assert.equal(run({ inf: 400 }).sides[0].breakPct, 60);
  assert.equal(run({ inf: 400, h: 1 }).sides[0].breakPct, 63);
});

// ---------------------------------------------------------------- kayip turleri

test('kayip turleri: rastgele 1000 senaryoda piyadede olu + yarali + esir = kayip, esir yalniz kirilan yanda; ayni tohum ayni bolunme', () => {
  let rows = 0;
  let captured = 0;
  scenarios(1000).forEach((input, i) => {
    const x = { ...input, conditions: {} };
    const r = simulateBattle(structuredClone(x));
    for (const s of r.sides) for (const u of s.units) for (const l of u.lines) if (l.captured) captured += 1;
    if (i % 50 === 0) assert.deepEqual(simulateBattle(structuredClone(x)), r, `senaryo ${i} belirlenimci`);
    rows += stripCasualties(r, `senaryo ${i}`);
    for (const s of r.sides) for (const u of s.units) for (const l of u.lines) assert.equal(l.lost, l.before - l.after);
  });
  assert.ok(rows > 500, `bolunen satir: ${rows}`);
  assert.ok(captured > 0, 'kirilan yanda esir cikar');
});

test('kayip turleri: yeni girdisiz raporda yazilmaz; casualtiesOf kurallari', () => {
  const r = battle([unit('a0', 0, { inf: 900 })], [unit('b0', 1, { inf: 300 })], rtypes, { rounds: 10 });
  assert.equal(JSON.stringify(r).includes('"killed"') || JSON.stringify(r).includes('"captor"'), false);
  assert.deepEqual(casualtiesOf('infantry', 120, 0.5), { killed: 34, wounded: 50, captured: 36 });
  assert.deepEqual(casualtiesOf('infantry', 120, 0), { killed: 48, wounded: 72 });
  assert.deepEqual(casualtiesOf('tank', 10, 1, 4), { captured: 3, crew: { killed: 4, wounded: 6, captured: 14 } }); // SPEC-v46 Y1: 6 tankin 24 kisisi
  assert.deepEqual(casualtiesOf('tank', 10, 1, 9), { captured: 1, crew: { killed: 1, wounded: 1, captured: 2 } });
  assert.deepEqual(casualtiesOf('tank', 10, 0, 4), { crew: { killed: 10, wounded: 14 } });
  assert.deepEqual(casualtiesOf('drone', 10, 0, 4), {}, 'insansiz aracta kisi yok');
  assert.deepEqual(casualtiesOf('infantry', 0, 1), {});
  assert.deepEqual(casualtiesOf('yok', 5, 1), {});
});

test('kayip turleri: kirilan piyade yaninda esir ve captor (karsi yanin can agirligi en buyuk faction), bulten cumlesi', () => {
  const A = [unit('a0', 0, { inf: 2000 }, { factionId: 'fz' }), unit('a1', 0, { inf: 50 }, { factionId: 'fa' })];
  const B = [unit('b0', 1, { inf: 300 }, { factionId: 'fb' })];
  const r = battle(A, B, rtypes, { rounds: 10, seed: 3, extra: { conditions: {} } });
  const b = r.sides[1];
  assert.ok(b.broken, 'B kirildi');
  assert.equal(b.captor, 'fz', 'esirleri en buyuk faction alir');
  assert.equal('captor' in r.sides[0], false);
  const l = lineOf(r, 'b0', 'inf');
  assert.ok(l.captured > 0, JSON.stringify(l));
  assert.equal(l.killed + l.wounded + l.captured, l.lost);
  for (const x of r.sides[0].units.flatMap((u) => u.lines)) assert.equal('captured' in x, false, 'kirilmayan yanda esir yok');
  assert.equal(prisonersOf(r), l.captured);
  const news = newsText({ report: r, civilians: [] });
  assert.ok(news.tr.endsWith(`${l.captured} kişi esir alındı.`), news.tr);
  assert.ok(news.en.endsWith(`${l.captured} ${l.captured === 1 ? 'person was' : 'people were'} taken prisoner.`), news.en);
  // Esitlikte kimligi kucuk olan faction
  const tie = battle([unit('a0', 0, { inf: 1000 }, { factionId: 'fy' }), unit('a1', 0, { inf: 1000 }, { factionId: 'fx' })], B, rtypes, { rounds: 10, seed: 3, extra: { conditions: {} } });
  assert.equal(tie.sides[1].captor, 'fx');
  // Esirsiz rapor bulteni degismez
  const none = newsText({ report: { ...r, sides: r.sides.map((s) => ({ ...s, units: s.units.map((u) => ({ ...u, lines: u.lines.map(({ captured, ...rest }) => rest) })) })) }, civilians: [] });
  assert.equal(none.tr.includes('esir'), false);
});
