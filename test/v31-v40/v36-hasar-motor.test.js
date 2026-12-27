// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v36 4 saf parcalar: motorun yapi satiri bayragi,
// ortak ates gucu (sivil kayip ciktisi degismez), yan hasar uzaklik bantlari, puanin duruma cevrilmesi, rapor temizligi ve denge
// anahtari. Rakamlar oyun dengesidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateBattle, haversineKm } from '../../shared/combat.js';
import { civilianEstimate, firePowerByTarget } from '../../shared/civil.js';
import {
  facilityDamage, facilityFalloff, facilityOutcome, structureDamage, structureType, structureLine, toughnessOf, isStructureLine,
  STRUCTURE_TYPE_ID, STRUCTURE_COUNT, FACILITY_FULL_KM, FACILITY_MAX_KM, FACILITY_DAMAGE_PER_POWER, FACILITY_ROWS_MAX,
  FACILITY_TOUGHNESS_DEFAULT,
} from '../../shared/facility-damage.js';
import { DEFAULT_BALANCE, BALANCE_LIMITS, normalizeBalance as engineBalance } from '../../shared/strike.js';
import { normalizeBalance, storedBalance, normalizeBattle, BALANCE_DEFAULTS, BALANCE_OPTIONAL } from '../../shared/schema.js';
import { defaultScores } from '../../shared/units.js';

const KM = 111.19; // ekvatorda bir boylam derecesi
const card = (id, category, over = {}) => ({ id, name: id, category, scores: defaultScores(category), multiplier: 1, rangeKm: null, targets: null, ...over });
const TYPES = [card('how', 'artillery', { rangeKm: 30 }), card('inf', 'infantry'), card('jet', 'fighter', { rangeKm: 500 })];
const at = (km, north = 0) => ({ type: 'Point', coordinates: [km / KM, north / KM] });
const facility = (id, km, kind = 'refinery', extra = {}) => ({ id, type: 'marker', geometry: at(km), economy: { kind, owner: 'BWA' }, ...extra });

function strikeInput(structure, seed = 7, rounds = 2) {
  const target = structure
    ? { itemId: 't', title: 'Rafineri', factionName: 'Botsvana', lat: 0, lng: 20 / KM, lines: [structureLine()] }
    : { itemId: 't', title: 'Rafineri', factionId: 'fb', lat: 0, lng: 20 / KM, lines: [{ typeId: 'inf', count: 300 }] };
  return {
    mode: 'strike', approach: 'standoff', seed, rounds, balance: DEFAULT_BALANCE,
    sides: [{ key: 'A', posture: 'attack', units: [{ itemId: 'a', title: 'Üs', factionId: 'fa', lat: 0, lng: 0, lines: [{ typeId: 'how', count: 200 }] }] },
      { key: 'B', posture: 'defend', units: [target] }],
    unitTypes: structure ? [...TYPES, structureType(facility('t', 20))] : TYPES,
    factions: [{ id: 'fa', name: 'Kuzey' }, { id: 'fb', name: 'Güney' }],
  };
}

test('motor: yapi satiri bayragi; ayni tohum ayni rapor, satir structure tasir, onarim ve kayip turu yok, ozet tesis hasarini soyler', () => {
  const r1 = simulateBattle(strikeInput(true));
  const r2 = simulateBattle(strikeInput(true));
  assert.deepEqual(r1, r2, 'ayni tohum ayni rapor');
  const line = r1.sides[1].units[0].lines[0];
  assert.equal(line.typeId, STRUCTURE_TYPE_ID);
  assert.equal(line.structure, true);
  assert.equal(isStructureLine(line), true);
  assert.equal(line.before, STRUCTURE_COUNT);
  assert.ok(line.lost > 0, 'yapi vuruldu');
  for (const k of ['damaged', 'killed', 'wounded', 'captured', 'crew']) assert.equal(k in line, false, k); // SPEC-v46 Y1: tesisin murettebati yok
  assert.match(r1.summary.text, /tesisin %\d+ kadarı yıkıldı/);
  assert.match(r1.summary.textEn, /% of the facility was destroyed/);
  assert.doesNotMatch(r1.summary.text, /birlik kaybı/);
  assert.equal(r1.sides[1].label, 'Botsvana', 'tarafi olmayan tesisin yan adi bagli oldugu ulke');
});

test('motor: bayrak motorun tek degisikligi; ayni hq satiri bayraksiz verilince yalniz bayrak, kayip turleri ve ozet ayrisir', () => {
  const flagged = strikeInput(true);
  const plain = structuredClone(flagged);
  delete plain.sides[1].units[0].lines[0].structure;
  const a = simulateBattle(flagged);
  const b = simulateBattle(plain);
  const strip = (r) => {
    const x = structuredClone(r);
    for (const l of x.sides[1].units[0].lines) for (const k of ['structure', 'damaged', 'killed', 'wounded', 'captured', 'crew']) delete l[k];
    delete x.summary;
    for (const row of x.roundsLog) row.events = row.events.length; // gunluk satiri tesiste yuzdeyle yazar (v44)
    return x;
  };
  assert.deepEqual(strip(a), strip(b), 'atis, kayip ve oynatma kaydi ayni: bayrak rastgele sayi cekmez');
  assert.equal('structure' in b.sides[1].units[0].lines[0], false);
  assert.match(b.summary.text, /hedefte \d+ birlik kaybı|hedefte kayıp olmadı/, 'bayraksiz hq satiri eski cumle');
});

test('motor: bayraksiz girdide rapor bayt bayt ayni (yapi satiri olmayan 60 rastgele vurus ve catisma)', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const input = strikeInput(false, seed, 1 + (seed % 3));
    const r = simulateBattle(input);
    assert.equal(JSON.stringify(r).includes('structure'), false);
    assert.match(r.summary.text, /birlik kaybı|kayıp olmadı|gerçekleşmedi/);
    const battle = simulateBattle({ ...input, mode: undefined, rounds: 3 });
    assert.equal(JSON.stringify(battle).includes('structure'), false);
  }
});

test('ortak ates gucu: civil.js ciktisi ayni sayidan; firePowerByTarget sivil hesabin gucuyle birebir', () => {
  const input = strikeInput(false, 3, 3);
  const report = simulateBattle(input);
  const items = [
    { id: 'a', type: 'marker', geometry: at(0), forces: [{ typeId: 'how', count: 200 }] },
    { id: 't', type: 'marker', geometry: at(20), forces: [{ typeId: 'inf', count: 300 }] },
  ];
  const power = firePowerByTarget({ report, items, balance: DEFAULT_BALANCE, unitTypes: TYPES });
  assert.ok(power.get('t') > 0);
  const places = [{ name: 'Town', nameTr: 'Kasaba', lat: 0, lng: 21 / KM, pop: 100000 }];
  const civ = civilianEstimate({ report, items, places, balance: DEFAULT_BALANCE, unitTypes: TYPES });
  // populationFactor 1 (1 km, 100.000 kisi), CIVILIANS_PER_POWER 2, civilian 1
  assert.equal(civ[0].casualties, Math.round(power.get('t') * 1 * 2 * 1));
});

test('yan hasar: 2 km icinde tam, 8 km\'ye dogrusal azalir, 8 km ve otesi 0; dayaniklilik olcekler', () => {
  assert.equal(facilityFalloff(0), 1);
  assert.equal(facilityFalloff(FACILITY_FULL_KM), 1);
  assert.equal(facilityFalloff(5), 0.5);
  assert.equal(facilityFalloff(FACILITY_MAX_KM), 0);
  assert.equal(facilityFalloff(20), 0);
  const report = { sides: [{ key: 'A', units: [] }, { key: 'B', units: [] }], replay: { rounds: [{ shots: [{ from: 'a', to: 't', fx: 'shell', power: 5 }] }] } };
  const items = [
    { id: 'a', type: 'marker', geometry: at(-20), forces: [] }, { id: 't', type: 'marker', geometry: at(0), forces: [] },
    facility('f1', 1, 'custom'), facility('f5', 5, 'custom'), facility('f9', 9, 'custom'), facility('fm', -1, 'mine'),
    facility('fx', 0.5, 'custom', { status: 'destroyed' }),
  ];
  const rows = facilityDamage({ report, items, balance: DEFAULT_BALANCE });
  const of = (id) => rows.find((x) => x.itemId === id);
  const full = 5 * FACILITY_DAMAGE_PER_POWER;
  assert.equal(of('f1').damage, Math.round(full));
  const km5 = haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 5 / KM });
  assert.equal(of('f5').damage, Math.round(full * facilityFalloff(km5)));
  assert.ok(of('f5').damage < of('f1').damage && of('f5').damage > 0, 'azalan bant');
  assert.equal(of('f9'), undefined, '8 km otesi hasar yok');
  assert.equal(of('fx'), undefined, 'yok edilmis tesis listede yok');
  assert.equal(of('fm').damage, Math.round(full * (FACILITY_TOUGHNESS_DEFAULT / toughnessOf(items[5]))), 'maden daha dayanikli');
  assert.ok(of('fm').damage < of('f1').damage);
  assert.deepEqual(Object.keys(of('f1')).sort(), ['damage', 'itemId', 'lat', 'lng']);
  // denge 0 kapatir, 2 iki kat
  assert.deepEqual(facilityDamage({ report, items, balance: { ...DEFAULT_BALANCE, facilityDamage: 0 } }), []);
  assert.equal(facilityDamage({ report, items, balance: { ...DEFAULT_BALANCE, facilityDamage: 2 } }).find((x) => x.itemId === 'f1').damage, Math.round(full * 2));
  // dogrudan hedef yan hasar almaz (exclude); tesisin kendi ikonuna gelen ates uzaklik 0
  assert.equal(facilityDamage({ report, items, balance: DEFAULT_BALANCE, exclude: ['f1'] }).some((x) => x.itemId === 'f1'), false);
  const garrison = facilityDamage({ report, items: [...items.slice(0, 1), facility('t', 0, 'custom')], balance: DEFAULT_BALANCE });
  assert.equal(garrison[0].damage, Math.round(full));
});

test('yan hasar: enlem bandi on elemesi tam taramayla ayni sonucu verir; en cok 200 satir, once dogrudan hedef', () => {
  const shots = [];
  const items = [];
  for (let i = 0; i < 40; i++) {
    items.push({ id: `u${i}`, type: 'marker', geometry: { type: 'Point', coordinates: [30 + (i % 8) * 0.03, 10 + Math.floor(i / 8) * 0.03] }, forces: [] });
    shots.push({ from: 'u0', to: `u${i}`, fx: 'rocket', power: 1 + (i % 5) });
  }
  for (let i = 0; i < 400; i++) items.push(facility(`f${String(i).padStart(3, '0')}`, 0, 'custom', { geometry: { type: 'Point', coordinates: [29.95 + (i % 20) * 0.02, 9.95 + Math.floor(i / 20) * 0.01] } }));
  items.push(facility('direct', 0, 'custom', { geometry: { type: 'Point', coordinates: [30, 10] } }));
  const report = {
    sides: [{ key: 'A', units: [] }, { key: 'B', units: [{ itemId: 'direct', lines: [{ ...structureLine(), before: 20, after: 11 }] }] }],
    replay: { rounds: [{ shots }] },
  };
  const rows = facilityDamage({ report, items, balance: DEFAULT_BALANCE, exclude: ['direct'] });
  assert.equal(rows.length, FACILITY_ROWS_MAX);
  assert.deepEqual(rows[0], { itemId: 'direct', damage: 45, direct: true, lat: 10, lng: 30 });
  // tam tarama (bant yok) ile karsilastirma
  const power = firePowerByTarget({ report, items, balance: DEFAULT_BALANCE });
  const pos = new Map(items.map((it) => [it.id, it.geometry.coordinates]));
  const hav = (a, b) => {
    const R = 6371.0088;
    const r = Math.PI / 180;
    const dLat = (b[1] - a[1]) * r;
    const dLng = (b[0] - a[0]) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  const brute = items.filter((it) => it.economy && it.id !== 'direct').map((f) => {
    let w = 0;
    for (const [id, p] of power) w += p * facilityFalloff(id === f.id ? 0 : hav(pos.get(id), pos.get(f.id)));
    return { itemId: f.id, damage: Math.min(100, Math.round(w * FACILITY_DAMAGE_PER_POWER)) };
  }).filter((x) => x.damage >= 1);
  const full = new Map(brute.map((x) => [x.itemId, x.damage]));
  for (const x of rows.slice(1)) assert.ok(Math.abs(full.get(x.itemId) - x.damage) <= 1, x.itemId);
  const sorted = rows.slice(1).map((x) => x.damage);
  assert.deepEqual(sorted, [...sorted].sort((a, b) => b - a), 'buyukten kucuge');
});

test('puan duruma: 30 hasarli, 100 yok, hasarliyken 60 yok; planlanan, dogrulanmamis, yok edilmis degismez', () => {
  const it = (status, extra = {}) => ({ type: 'marker', economy: { kind: 'mine' }, ...(status ? { status } : {}), ...extra });
  assert.equal(facilityOutcome(it(), 29), null);
  assert.equal(facilityOutcome(it(), 30), 'damaged');
  assert.equal(facilityOutcome(it('active'), 99), 'damaged');
  assert.equal(facilityOutcome(it('disorganized'), 59), 'damaged');
  assert.equal(facilityOutcome(it(), 100), 'destroyed');
  assert.equal(facilityOutcome(it('damaged'), 59), null);
  assert.equal(facilityOutcome(it('damaged'), 60), 'destroyed');
  assert.equal(facilityOutcome(it('', { economy: { kind: 'mine', state: 'damaged' } }), 60), 'destroyed', 'eski economy.state hasarli');
  for (const s of ['planned', 'unverified', 'destroyed']) assert.equal(facilityOutcome(it(s), 100), null, s);
  assert.equal(facilityOutcome(null, 100), null);
});

test('dogrudan hasar yapi satirinin yikilan payindan; sentetik tur karargah kategorisi, dayaniklilik turden', () => {
  const report = { sides: [{ units: [] }, { units: [{ itemId: 'f', lines: [{ structure: true, before: 20, after: 13 }, { typeId: 'inf', before: 10, after: 0 }] }] }] };
  assert.deepEqual([...structureDamage(report)], [['f', 35]]);
  const t = structureType(facility('f', 0, 'mine'));
  assert.equal(t.id, STRUCTURE_TYPE_ID);
  assert.equal(t.category, 'hq');
  assert.deepEqual(t.scores, { health: 80, defense: 80, concealment: 0, command: 0 });
  assert.equal(toughnessOf(facility('f', 0, 'yeni_tur')), FACILITY_TOUGHNESS_DEFAULT, 'bilinmeyen tur varsayilan');
  assert.equal(toughnessOf(facility('f', 0, 'port')), 70);
});

test('rapor temizligi: facilities kimlik, 1-100 tam sayi, sonlu koordinat, tekil, en cok 200; bos liste alan yazmaz', () => {
  const base = { sides: [{ units: [] }, { units: [] }] };
  const rows = [
    { itemId: 'i_aaaaaaaa', damage: 45.4, direct: true, lat: 1, lng: 2, extra: 'x' },
    { itemId: 'i_aaaaaaaa', damage: 20, lat: 1, lng: 2 },
    { itemId: 'i_bbbbbbbb', damage: 250, direct: 'evet', lat: 3, lng: 4 },
    { itemId: 'i_cccccccc', damage: 0.4, lat: 1, lng: 2 },
    { itemId: 'i_dddddddd', damage: 10, lat: NaN, lng: 2 },
    { itemId: 'kotu id', damage: 10, lat: 1, lng: 2 },
  ];
  const out = normalizeBattle({ ...base, facilities: rows });
  assert.deepEqual(out.facilities, [
    { itemId: 'i_aaaaaaaa', damage: 45, direct: true, lat: 1, lng: 2 },
    { itemId: 'i_bbbbbbbb', damage: 100, lat: 3, lng: 4 },
  ]);
  assert.equal('facilities' in normalizeBattle({ ...base, facilities: [{ itemId: 'kotu id' }] }), false);
  assert.equal('facilities' in normalizeBattle({ ...base, facilities: 'x' }), false);
  assert.equal('facilities' in normalizeBattle(base), false, 'eski rapor ayni');
  const many = Array.from({ length: 300 }, (_, i) => ({ itemId: `i_${String(i).padStart(8, '0')}`, damage: 5, lat: 0, lng: 0 }));
  assert.equal(normalizeBattle({ ...base, facilities: many }).facilities.length, FACILITY_ROWS_MAX);
});

test('denge: facilityDamage 0-3, varsayilan 1; iki kopya ayni; varsayilanda saklanmaz; eski anahtarlar ayni sirada once', () => {
  assert.equal(DEFAULT_BALANCE.facilityDamage, 1);
  assert.deepEqual(BALANCE_LIMITS.facilityDamage, [0, 3]);
  assert.equal(BALANCE_DEFAULTS.facilityDamage, 1);
  // SPEC-v40 3: sonra gelen missileDefense onun ardinda; SPEC-v41 0: economyImpact, SPEC-v44 1.5: siegeDrain, SPEC-v46: spotShare ve realWar en sonda
  assert.deepEqual(Object.keys(DEFAULT_BALANCE).slice(-6), ['facilityDamage', 'missileDefense', 'economyImpact', 'siegeDrain', 'spotShare', 'realWar'], 'sona eklendi');
  assert.deepEqual(Object.keys(BALANCE_DEFAULTS).slice(-6), ['facilityDamage', 'missileDefense', 'economyImpact', 'siegeDrain', 'spotShare', 'realWar']);
  assert.ok(BALANCE_OPTIONAL.includes('facilityDamage'));
  assert.equal('facilityDamage' in storedBalance({}), false, 'varsayilan yazilmaz: eski dosya bayt bayt ayni');
  assert.equal(storedBalance({ facilityDamage: 0 }).facilityDamage, 0);
  assert.equal(normalizeBalance({ facilityDamage: 9 }).facilityDamage, 3);
  assert.equal(engineBalance({ facilityDamage: -1 }).facilityDamage, 0);
  assert.equal(normalizeBalance({ facilityDamage: '' }).facilityDamage, 1);
});
