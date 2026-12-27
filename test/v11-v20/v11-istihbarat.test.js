// SPEC-v11 istihbarat kolu (docs/SPEC-v11.md karar 5-7, docs/denetim/analiz-2026-11-14/istihbarat.md IST-1...IST-14):
// tarama raporu (shared/intel.js scanReport), intel:scan secenekleri, "Taraflarina goster" onayi ve aciklama bayragi,
// intel:conceal, Savas sekmesinin Istihbarat bolumu.
// Kurgusal Model BM kriz oyunu: puanlar kullanicinin kendi yazdigi oyun degerleridir, gercek dunya silah verisi yoktur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as intel from '../../shared/intel.js';
import {
  simulateBattle, haversineKm, detectionChance, CONTACT_KM, STEALTH_SAFE_GAP, MAX_SENSOR_DETECTION,
} from '../../shared/combat.js';
import { defaultScores, relationOf, unitCategory, UNIT_CATEGORIES } from '../../shared/units.js';
import { readFileSync } from 'node:fs';
import { applyOp, newSessionData, makeProfile, OP_KINDS } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor, viewOfItem } from '../../shared/visibility.js';
import { normalizeItem } from '../../shared/schema.js';

const src = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
// Yorum ve arayuz metninde uzun tire kullanilmaz (proje kurali); karakter kaynakta yazilmasin diye koddan kurulur
const EM_DASH = new RegExp(String.fromCharCode(0x2014));

const { detections, scanReport } = intel;

// ---------------------------------------------------------------- yardimcilar

const KM = 111.19; // ekvatorda bir boylam derecesi
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const icon = (id, factionId, km, spec, extra = {}) => ({
  id, type: 'marker', factionId, geometry: { type: 'Point', coordinates: [km / KM, 0] },
  forces: Object.entries(spec).map(([typeId, count]) => ({ typeId, count })), ...extra,
});
const factions = [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }];
const hostile = { 'f1|f2': 'hostile' };
const TYPES = [
  card('rad', 'radar', { detection: 50 }), card('sam', 'sam', { detection: 50 }), card('tank', 'tank'), card('inf', 'infantry'),
  card('mp', 'manpads', { detection: 80 }), card('aa', 'aa_gun', { detection: 80 }), card('jet', 'fighter', { stealth: 50 }),
  card('ghost', 'fighter', { stealth: 90 }), card('sub', 'submarine', { stealth: 20 }), card('ship', 'warship', { detection: 60 }),
  card('drone', 'drone', { detection: 80, stealth: 0 }), card('ew', 'ew', { jamming: 100 }), card('hq', 'hq'),
  card('art', 'artillery'), card('rad0', 'radar', { detection: 0 }), card('sam0', 'sam', { detection: 0 }),
];
const rep = (items, options, extra = {}) => scanReport({ items, unitTypes: TYPES, factions, relations: hostile, ...(options ? { options } : {}), ...extra });
const hit = (r, fid, id) => r.detections.find((x) => x.factionId === fid && x.itemId === id);
const miss = (r, fid, id) => r.misses.find((x) => x.factionId === fid && x.itemId === id);

function rng(seed) {
  let a = seed >>> 0;
  const R = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  R.pick = (list) => list[Math.floor(R() * list.length)];
  R.int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
  return R;
}

// Rastgele harita: her kategoriden turler, uc faction, karisik iliskiler, bozuk ikonlar
function randomMap(R) {
  const unitTypes = UNIT_CATEGORIES.map((c, i) => card(`u${i}`, c.key,
    Object.fromEntries(c.attrs.map((k) => [k, R.int(0, 100)])),
    { multiplier: R() < 0.3 ? R.pick([0.5, 2, 3]) : 1, rangeKm: R() < 0.3 ? R.int(0, 300) : null }));
  const fs3 = ['f1', 'f2', 'f3'];
  const items = [];
  const n = R.int(4, 14);
  for (let i = 0; i < n; i++) {
    const spec = {};
    const rows = R.int(0, 3);
    for (let k = 0; k < rows; k++) spec[R() < 0.05 ? 'yok' : R.pick(unitTypes).id] = R() < 0.1 ? 0 : R.pick([0.3, 1, 4, 30]);
    const it = icon(`i${i}`, R() < 0.1 ? '' : R.pick(fs3), R.int(0, 400), spec, {
      ...(R() < 0.2 ? { status: R.pick(['destroyed', 'planned', 'damaged']) } : {}),
      ...(R() < 0.2 ? { ammo: R.pick([0, 20, 100]) } : {}),
    });
    it.geometry.coordinates[1] = R.int(-20, 20) / 10;
    items.push(it);
  }
  const relations = {};
  for (const [a, b] of [['f1', 'f2'], ['f1', 'f3'], ['f2', 'f3']]) {
    if (R() < 0.85) relations[`${a}|${b}`] = R.pick(['hostile', 'hostile', 'neutral', 'ceasefire', 'ally']);
  }
  return { items, unitTypes, factions: fs3.map((id) => ({ id })), relations };
}

// Bagimsiz kahin: SPEC-v11 oncesindeki detections() govdesinin (a360ee8) birebir kopyasi. Seceneksiz tarama bununla ayni
// sonucu vermeli; shared/intel.js degisse de bu kopya degismez.
function oracle({ items, unitTypes, factions, relations } = {}) {
  const pointOf = (item) => {
    const c = item && item.geometry && item.geometry.coordinates;
    return Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? { lat: c[1], lng: c[0] } : null;
  };
  const scoreOf = (type, key) => {
    const v = Number(type.scores && type.scores[key]);
    return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 50;
  };
  const rangeOf = (type, cat) => (Number.isFinite(type.rangeKm) && type.rangeKm >= 0 ? type.rangeKm : cat.rangeKm);
  const sensorOf = ({ type, cat }) => {
    let detection = cat.attrs.includes('detection') ? scoreOf(type, 'detection') : 0;
    if (cat.fire === 'sensor') {
      const mult = Number.isFinite(type.multiplier) ? Math.max(0.1, Math.min(5, type.multiplier)) : 1;
      detection = Math.min(MAX_SENSOR_DETECTION, detection * mult);
    }
    const network = cat.fire === 'sensor' || cat.key === 'sam' || (cat.key !== 'manpads' && cat.key !== 'aa_gun' && detection > 0);
    return network ? { detection, range: rangeOf(type, cat), sea: cat.targetClass === 'sea', drone: cat.key === 'drone' } : null;
  };
  const hiddenOf = ({ type, cat }) => (cat.attrs.includes('stealth') ? { stealth: scoreOf(type, 'stealth'), cls: cat.targetClass, key: cat.key } : null);
  const chanceOf = (sensor, hidden) => {
    if (!hidden) return 1;
    if (hidden.cls === 'air' && sensor.drone) return 0;
    if (hidden.key === 'submarine' && !sensor.sea) return 0;
    const gap = hidden.stealth - sensor.detection;
    return gap < STEALTH_SAFE_GAP ? detectionChance(gap) : 0;
  };
  const types = new Map((unitTypes || []).map((u) => [u.id, u]));
  const icons = [];
  for (const item of items || []) {
    if (!item || (item.type !== undefined && item.type !== 'marker') || !item.factionId) continue;
    const at = pointOf(item);
    const rows = [];
    for (const row of item.forces || []) {
      const type = types.get(row.typeId);
      const cat = type ? unitCategory(type.category) : null;
      if (cat && Number(row.count) > 0) rows.push({ type, cat, count: Number(row.count) });
    }
    if (!at || !rows.length) continue;
    icons.push({ item, at, rows, sensors: rows.map(sensorOf).filter(Boolean), hidden: rows.map(hiddenOf) });
  }
  const out = [];
  for (const faction of factions || []) {
    const fid = faction && faction.id;
    if (!fid) continue;
    const own = icons.filter((x) => x.item.factionId === fid && x.sensors.length);
    if (!own.length) continue;
    for (const target of icons) {
      const tf = target.item.factionId;
      if (tf === fid || relationOf(relations, fid, tf) !== 'hostile') continue;
      let best = null;
      let chance = 0;
      for (const eye of own) {
        const km = haversineKm(eye.at, target.at);
        let sees = 0;
        for (const s of eye.sensors) {
          if (km > s.range) continue;
          for (const h of target.hidden) sees = Math.max(sees, chanceOf(s, h));
        }
        if (!sees) continue;
        chance = Math.max(chance, sees);
        if (!best || km < best.km) best = { by: eye.item.id, km };
      }
      if (!best) continue;
      out.push({
        factionId: fid, itemId: target.item.id, by: best.by, km: Math.round(best.km * 10) / 10,
        ...(chance < 1 ? { chance: Math.round(chance * 100) / 100 } : {}),
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- 1. geriye uyum

test('scanReport: seceneksiz cagrida detections bugunkuyle birebir; rapor alanlari var; girdi degismez', () => {
  assert.equal(typeof scanReport, 'function');
  assert.deepEqual(scanReport({}), { detections: [], sensors: [], misses: [], skipped: [], pairs: [], blind: [] });
  assert.deepEqual(scanReport(), { detections: [], sensors: [], misses: [], skipped: [], pairs: [], blind: [] });
  let rows = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const R = rng(seed);
    for (let i = 0; i < 500; i++) {
      const map = randomMap(R);
      const frozen = JSON.stringify(map);
      const old = oracle(map);
      assert.deepEqual(detections(map), old, `kahin: tohum ${seed} harita ${i}`);
      // motorla ayni imza: conditions ve balance verilse de seceneksiz sonuc degismez
      assert.deepEqual(detections({ ...map, conditions: { time: 'night', weather: 'fog' }, balance: { storm: 1.5 } }), old);
      const out = scanReport(map);
      assert.deepEqual(out.detections, old, `tohum ${seed} harita ${i}`);
      assert.deepEqual(Object.keys(out).sort(), ['blind', 'detections', 'misses', 'pairs', 'sensors', 'skipped']);
      assert.equal(JSON.stringify(map), frozen, 'girdi degismedi');
      // seceneksiz satirda yeni alan yok
      for (const x of old) assert.deepEqual(Object.keys(x).filter((k) => !['factionId', 'itemId', 'by', 'km', 'chance'].includes(k)), []);
      // bos secenek nesnesi: ayni temas kumesi ve ayni sans; satir hangi sensorun gordugunu de yazar
      const ext = scanReport({ ...map, options: {} });
      assert.deepEqual(ext.detections.map((x) => [x.factionId, x.itemId, x.chance]), old.map((x) => [x.factionId, x.itemId, x.chance]));
      for (const x of ext.detections) {
        assert.equal(x.how, 'network');
        assert.ok(x.sensor && typeof x.sensor.typeId === 'string' && Number.isFinite(x.sensor.rangeKm) && x.km <= x.sensor.rangeKm + 0.05);
      }
      // gorulen ile gorulmeyen ayrik
      const seen = new Set(old.map((x) => `${x.factionId}>${x.itemId}`));
      for (const m of out.misses) assert.equal(seen.has(`${m.factionId}>${m.itemId}`), false);
      rows += old.length;
    }
  }
  assert.ok(rows > 1000, `yeterli temas (${rows})`);
});

// ---------------------------------------------------------------- 2. neden kodlari

test('scanReport: gorulmeyen hedefin nedeni (menzil, gizlilik, sinif) ve sensorsuz faction', () => {
  const items = [
    icon('r', 'f1', 0, { rad: 1 }),
    icon('far', 'f2', 260, { tank: 10 }),
    icon('ghost', 'f2', 50, { ghost: 4 }),
    icon('sub', 'f2', 10, { sub: 1 }),
    icon('near', 'f2', 20, { tank: 5 }),
    icon('d', 'f3', 0, { drone: 2 }),
    icon('jets', 'f1', 30, { jet: 4 }),
  ];
  const r = scanReport({ items, unitTypes: TYPES, factions, relations: { 'f1|f2': 'hostile', 'f1|f3': 'hostile' } });
  assert.deepEqual(r.detections.map((x) => `${x.factionId}>${x.itemId}`), ['f1>near', 'f1>d', 'f3>r']);
  assert.deepEqual(miss(r, 'f1', 'far'), { factionId: 'f1', itemId: 'far', reason: 'out_of_range', how: 'network', by: 'r', typeId: 'rad', km: 260, rangeKm: 200 });
  const g = miss(r, 'f1', 'ghost');
  assert.deepEqual([g.reason, g.stealth, g.detection, g.by], ['stealth', 90, 50, 'r']);
  assert.equal(miss(r, 'f1', 'sub').reason, 'class_submarine');
  assert.equal(miss(r, 'f3', 'jets').reason, 'class_air', 'IHA ucagi goremez');
  // f2'nin hic sensoru yok: kor listesinde, hedef basina satir yazilmaz
  assert.deepEqual(r.blind, ['f2']);
  assert.equal(r.misses.some((x) => x.factionId === 'f2'), false);
  // sensor listesi: her sensor satiri turu, yolu ve menziliyle
  assert.deepEqual(r.sensors, [
    { factionId: 'f1', itemId: 'r', typeId: 'rad', kind: 'network', rangeKm: 200, detection: 50 },
    { factionId: 'f3', itemId: 'd', typeId: 'drone', kind: 'network', rangeKm: 150, detection: 80 },
  ]);
  // IST-11: yalniz ucaktan olusan us menzil disinda: satir bunu soyler
  const base = scanReport({ items: [icon('r', 'f1', 0, { rad: 1 }), icon('us', 'f2', 300, { jet: 4 })], unitTypes: TYPES, factions, relations: hostile });
  assert.equal(miss(base, 'f1', 'us').reason, 'out_of_range');
  assert.equal(miss(base, 'f1', 'us').air, true);
  assert.equal('air' in miss(r, 'f1', 'far'), false);
});

test('scanReport: tarama disi ikonlar ve taranmayan faction ciftleri', () => {
  const items = [
    icon('r', 'f1', 0, { rad: 1 }),
    icon('nofac', '', 5, { tank: 3 }),
    { id: 'plain', type: 'marker', geometry: { type: 'Point', coordinates: [0, 0] } },
    icon('noforce', 'f2', 5, {}),
    icon('gone', 'f2', 5, { silinmis: 4 }),
    icon('zero', 'f2', 5, { tank: 0 }),
    { id: 'nopoint', type: 'marker', factionId: 'f2', forces: [{ typeId: 'tank', count: 2 }] },
    icon('dead', 'f2', 5, { tank: 9 }, { status: 'destroyed' }),
    icon('n', 'f3', 5, { tank: 9 }),
    { id: 'cizgi', type: 'line', factionId: 'f2', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } },
  ];
  const r = rep(items);
  assert.deepEqual(r.skipped, [
    { itemId: 'nofac', reason: 'no_faction' }, { itemId: 'plain', reason: 'no_faction' }, { itemId: 'noforce', reason: 'no_forces' },
    { itemId: 'gone', reason: 'unknown_type' }, { itemId: 'zero', reason: 'zero_count' }, { itemId: 'nopoint', reason: 'no_point' },
  ]);
  assert.ok(hit(r, 'f1', 'dead'), 'seceneksiz: imha edilmis ikon bugunku gibi hedef');
  // strict: imha edilmis ikon ne sensor ne hedef
  const strict = rep(items, { strict: true });
  assert.deepEqual(strict.skipped.at(-1), { itemId: 'dead', reason: 'destroyed' });
  assert.equal(hit(strict, 'f1', 'dead'), undefined);
  // f1 x f3 ve f2 x f3 dusman degil (varsayilan tarafsiz): taranmadi. strict'te f2'nin taranan ikonu kalmadi
  assert.deepEqual(r.pairs, [{ a: 'f1', b: 'f3', relation: 'neutral' }, { a: 'f2', b: 'f3', relation: 'neutral' }]);
  assert.deepEqual(strict.pairs, [{ a: 'f1', b: 'f3', relation: 'neutral' }]);
  const cease = scanReport({ items, unitTypes: TYPES, factions, relations: { ...hostile, 'f1|f3': 'ceasefire' }, options: { relations: ['hostile', 'ceasefire'] } });
  assert.ok(hit(cease, 'f1', 'n'), 'ateskes cifti istenirse taranir');
  assert.deepEqual(cease.pairs, [{ a: 'f2', b: 'f3', relation: 'neutral' }]);
  const ally = scanReport({ items, unitTypes: TYPES, factions, relations: { ...hostile, 'f1|f3': 'ally' }, options: { relations: ['hostile', 'ceasefire', 'neutral', 'ally', 'x'] } });
  assert.equal(hit(ally, 'f1', 'n'), undefined, 'dost hicbir secenekle taranmaz');
  assert.ok(ally.pairs.some((p) => p.a === 'f1' && p.b === 'f3' && p.relation === 'ally'));
});

// ---------------------------------------------------------------- 3. secenekler

test('contact: 15 km icindeki dusman ikon temasla gorulur; ucak gozcu olmaz, gizli satir temasla gorulmez', () => {
  assert.equal(CONTACT_KM, 15);
  const items = [
    icon('a', 'f1', 0, { inf: 400, tank: 50, mp: 17 }),
    icon('b', 'f2', 3, { inf: 300 }),
    icon('c', 'f2', 16, { tank: 10 }),
    icon('jets', 'f2', 5, { ghost: 4 }),
    icon('air', 'f3', 0, { jet: 6 }),
  ];
  assert.deepEqual(rep(items).detections, [], 'seceneksiz: yan yana iki ordu birbirini gormez (IST-2)');
  const r = scanReport({ items, unitTypes: TYPES, factions, relations: { ...hostile, 'f1|f3': 'hostile' }, options: { contact: true } });
  assert.deepEqual(hit(r, 'f1', 'b'), { factionId: 'f1', itemId: 'b', by: 'a', km: 3, how: 'contact', sensor: { typeId: null, rangeKm: 15 } });
  assert.equal(hit(r, 'f2', 'a').how, 'contact');
  assert.equal(hit(r, 'f1', 'c'), undefined, '16 km: temas yok');
  const mc = miss(r, 'f1', 'c');
  assert.deepEqual([mc.reason, mc.km, mc.rangeKm, mc.how], ['out_of_range', 16, 15, 'contact']);
  assert.deepEqual([miss(r, 'f1', 'jets').reason, miss(r, 'f1', 'jets').how], ['stealth', 'contact'], 'yalniz gizli satirli hedef temasla gorulmez');
  assert.equal(r.detections.some((x) => x.factionId === 'f3'), false, 'yalniz ucaktan olusan ikon gozcu olmaz');
  assert.deepEqual(r.blind, ['f3']);
  assert.ok(r.sensors.some((s) => s.itemId === 'a' && s.kind === 'contact' && s.typeId === null && s.rangeKm === 15));
});

test('visual: MANPADS ve ucaksavar kendi menzilinde, motorun gozle kesif formulu; gece ve sis zayiflatir', () => {
  const items = [
    icon('m', 'f1', 0, { mp: 4 }),
    icon('jets', 'f2', 3, { jet: 4 }),
    icon('jets6', 'f2', 6, { jet: 4 }),
    icon('tank', 'f2', 4, { tank: 4 }),
    icon('sub', 'f2', 1, { sub: 1 }),
  ];
  assert.deepEqual(rep(items).detections, [], 'seceneksiz: MANPADS sensor degil (IST-3)');
  const r = rep(items, { visual: true });
  assert.deepEqual(hit(r, 'f1', 'jets'), { factionId: 'f1', itemId: 'jets', by: 'm', km: 3, chance: 0.95, how: 'visual', sensor: { typeId: 'mp', rangeKm: 5, detection: 80 } });
  assert.equal(hit(r, 'f1', 'jets6'), undefined, 'menzil 5 km');
  assert.equal(miss(r, 'f1', 'jets6').reason, 'out_of_range');
  assert.equal(hit(r, 'f1', 'tank').chance, undefined, 'gizliligi olmayan satir kesin');
  assert.equal(miss(r, 'f1', 'sub').reason, 'class_submarine');
  const night = rep(items, { visual: true }, { conditions: { time: 'night', weather: 'fog' } });
  assert.equal(hit(night, 'f1', 'jets').chance, 0.75, 'gece 15 + sis 25 puan');
  assert.equal(hit(night, 'f1', 'jets').sensor.detection, 40);
  // ag sensoru kosuldan etkilenmez
  const net = [icon('r', 'f1', 0, { rad: 1 }), icon('jets', 'f2', 3, { jet: 4 })];
  assert.equal(hit(rep(net, {}, { conditions: { time: 'night', weather: 'fog' } }), 'f1', 'jets').chance, hit(rep(net, {}), 'f1', 'jets').chance);
  // ucaksavar da ayni yolla; kesfi zayifsa gizli ucagi goremez ve nedeni yazar
  const weak = [...TYPES.filter((u) => u.id !== 'aa'), card('aa', 'aa_gun', { detection: 10 })];
  const aa = scanReport({ items: [icon('g', 'f1', 0, { aa: 2 }), icon('h', 'f2', 2, { ghost: 2 })], unitTypes: weak, factions, relations: hostile, options: { visual: true } });
  assert.deepEqual([miss(aa, 'f1', 'h').reason, miss(aa, 'f1', 'h').how, miss(aa, 'f1', 'h').stealth], ['stealth', 'visual', 90]);
});

test('allies: dost faction in sensoru via ile yazilir; kendi sensoru goruyorsa via yok', () => {
  const rel = { 'f1|f2': 'hostile', 'f1|f3': 'ally', 'f2|f3': 'hostile' };
  const items = [icon('r3', 'f3', 0, { rad: 1 }), icon('t', 'f2', 50, { tank: 5 }), icon('own', 'f1', 400, { tank: 5 })];
  const off = scanReport({ items, unitTypes: TYPES, factions, relations: rel, options: {} });
  assert.equal(hit(off, 'f1', 't'), undefined, 'kapaliyken paylasilmaz (IST-8)');
  const on = scanReport({ items, unitTypes: TYPES, factions, relations: rel, options: { allies: true } });
  assert.deepEqual(hit(on, 'f1', 't'), { factionId: 'f1', itemId: 't', by: 'r3', km: 50, how: 'network', sensor: { typeId: 'rad', rangeKm: 200, detection: 50 }, via: 'f3' });
  assert.equal('via' in hit(on, 'f3', 't'), false);
  assert.deepEqual(on.blind, ['f1', 'f2'], 'kendi sensoru olmayan faction kor sayilir');
  const both = scanReport({ items: [...items, icon('r1', 'f1', 100, { rad: 1 })], unitTypes: TYPES, factions, relations: rel, options: { allies: true } });
  assert.deepEqual([hit(both, 'f1', 't').by, hit(both, 'f1', 't').via], ['r1', undefined], 'kendi sensoru oncelikli');
});

test('jamming: dusman elektronik harp menzilindeki ag sensorunun kesfi duser, neden jammed', () => {
  const types = [...TYPES.filter((u) => u.id !== 'rad' && u.id !== 'jet'), card('rad', 'radar', { detection: 60 }), card('jet', 'fighter', { stealth: 70 })];
  const base = [icon('r', 'f1', 0, { rad: 1 }), icon('jets', 'f2', 100, { jet: 4 })];
  const withEw = [...base, icon('e', 'f2', 50, { ew: 1 })];
  const scan = (items, options) => scanReport({ items, unitTypes: types, factions, relations: hostile, options });
  assert.equal(hit(scan(base, { jamming: true }), 'f1', 'jets').chance, 0.25);
  assert.equal(hit(scan(withEw, {}), 'f1', 'jets').chance, 0.25, 'kapaliyken karistirma sayilmaz (IST-9)');
  const j = scan(withEw, { jamming: true });
  assert.equal(hit(j, 'f1', 'jets'), undefined);
  assert.deepEqual([miss(j, 'f1', 'jets').reason, miss(j, 'f1', 'jets').detection], ['jammed', 30]);
  assert.ok(hit(j, 'f1', 'e'), 'gizliligi olmayan hedef karistirmada da gorulur');
  assert.equal(j.sensors.find((s) => s.itemId === 'r').jam, 100);
  // menzil disindaki (80 km) ya da tarafsiz faction in karistiricisi etkilemez
  assert.equal(hit(scan([...base, icon('e', 'f2', 90, { ew: 1 })], { jamming: true }), 'f1', 'jets').chance, 0.25);
  assert.equal(hit(scan([...base, icon('e', 'f3', 50, { ew: 1 })], { jamming: true }), 'f1', 'jets').chance, 0.25);
});

test('strict: yarim sensor, cephanesiz IHA ve kesfi 0 sensor taramaz; her biri nedeniyle yazilir (IST-9, IST-10)', () => {
  const target = icon('t', 'f2', 40, { tank: 5 });
  const one = (eye, options) => rep([eye, target], options);
  for (const [eye, reason] of [
    [icon('e', 'f1', 0, { rad: 0.3 }), 'sensor_down'],
    [icon('e', 'f1', 0, { drone: 2 }, { ammo: 0 }), 'grounded'],
    [icon('e', 'f1', 0, { rad0: 1 }), 'no_detection'],
    [icon('e', 'f1', 0, { sam0: 1 }), 'no_detection'],
  ]) {
    assert.ok(hit(one(eye, {}), 'f1', 't'), `${reason}: kapaliyken bugunku gibi gorur`);
    const r = one(eye, { strict: true });
    assert.equal(hit(r, 'f1', 't'), undefined, reason);
    assert.equal(miss(r, 'f1', 't').reason, reason);
    assert.deepEqual(r.blind, ['f1', 'f2'], 'calisan sensoru kalmadi');
    assert.equal(r.sensors.find((s) => s.itemId === 'e').off, reason);
  }
  assert.ok(hit(one(icon('e', 'f1', 0, { drone: 2 }, { ammo: 5 }), { strict: true }), 'f1', 't'), 'cephanesi olan IHA gorur');
  // calisan baska sensor gorurse neden yazilmaz
  const r = rep([icon('e', 'f1', 0, { rad: 0.3 }), icon('e2', 'f1', 10, { rad: 1 }), target], { strict: true });
  assert.equal(hit(r, 'f1', 't').by, 'e2');
});

test('IST-14: sans ile goren ikon ayni sensorden gelir; satir sensor turunu ve menzilini yazar', () => {
  const types = [...TYPES, card('radw', 'radar', { detection: 40 }, { rangeKm: 300 })];
  const items = [icon('zayif', 'f1', 0, { radw: 1 }), icon('guclu', 'f1', 30, { sam: 1, rad: 1 }), icon('jets', 'f2', 5, { jet: 4 })];
  const old = detections({ items, unitTypes: types, factions, relations: hostile })[0];
  assert.deepEqual([old.by, old.km, old.chance], ['zayif', 5, 0.45], 'seceneksiz: en yakin goren ikon, en iyi sans (degismedi)');
  const x = scanReport({ items, unitTypes: types, factions, relations: hostile, options: {} }).detections[0];
  assert.deepEqual([x.by, x.km, x.chance, x.how], ['guclu', 25, 0.45, 'network']);
  assert.ok(['sam', 'rad'].includes(x.sensor.typeId));
  assert.equal(x.sensor.detection, 50);
});

test('motor eslemesi: yarim sensorle tarama karari motorla ayni yonde', () => {
  const types = [...TYPES.filter((u) => !['rad', 'jet'].includes(u.id)), card('rad', 'radar', { detection: 60 }), card('jet', 'fighter', { stealth: 70 }),
    card('dummy', 'infantry', {}, { targets: { infantry: 0, vehicle: 0, air: 0, sea: 0 } })];
  const unit = (itemId, km, spec, extra = {}) => ({
    itemId, title: itemId, factionId: itemId, lat: 0, lng: km / KM, lines: Object.entries(spec).map(([typeId, count]) => ({ typeId, count })), ...extra,
  });
  // Motorda ucagin vuruldugu tohum sayisi: gorulmeyen ucaga hava savunma ates edemez
  const shotSeeds = (defender) => {
    let n = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = simulateBattle({
        sides: [{ key: 'A', posture: 'attack', units: [unit('jets', 100, { jet: 4 })] }, { key: 'B', posture: 'defend', units: defender }],
        unitTypes: types, factions: [], rounds: 4, seed,
      });
      if (r.sides[0].units[0].lines[0].lost > 0) n++;
    }
    return n;
  };
  const scan = (eyes) => scanReport({
    items: [icon('jets', 'f2', 100, { jet: 4 }), ...eyes], unitTypes: types, factions, relations: hostile, options: { strict: true, jamming: true },
  });
  // yarim radar ve yarim SAM: motorda ucak hic vurulmaz, taramada da temas yok
  assert.equal(shotSeeds([unit('r', 0, { rad: 0.3, sam: 0.3, dummy: 1000 })]), 0);
  assert.equal(hit(scan([icon('r', 'f1', 0, { rad: 0.3, sam: 0.3, inf: 1000 })]), 'f1', 'jets'), undefined);
  // saglam radar ve SAM: motor gorur ve vurur, tarama da gorur
  assert.ok(shotSeeds([unit('r', 0, { rad: 1, sam: 6, dummy: 1000 })]) > 5);
  assert.ok(hit(scan([icon('r', 'f1', 0, { rad: 1, sam: 6, inf: 1000 })]), 'f1', 'jets'));
});

// ---------------------------------------------------------------- 4. ortak tablolar ve tercihler

test('tercihler: SPEC-v11 karar 5 varsayilanlari, op seceneklerine cevrim, bozuk girdi', () => {
  assert.deepEqual({ ...intel.SCAN_PREFS }, { contact: true, visual: true, engine: true, allies: false, wide: false });
  assert.deepEqual(intel.normalizeScanPrefs(null), { ...intel.SCAN_PREFS });
  assert.deepEqual(intel.normalizeScanPrefs({ contact: false, allies: 'evet', zz: true }), { ...intel.SCAN_PREFS, contact: false });
  assert.deepEqual(intel.scanOptionsOf(undefined), { contact: true, visual: true, allies: false, jamming: true, strict: true, relations: ['hostile'] });
  assert.deepEqual(intel.scanOptionsOf({ engine: false, wide: true, allies: true }).relations, ['hostile', 'ceasefire', 'neutral']);
  assert.equal(intel.scanOptionsOf({ engine: false }).strict, false);
  assert.equal(intel.scanOptionsOf({ engine: false }).jamming, false);
  assert.equal(intel.normalizeScanOptions(undefined), null);
  assert.equal(intel.normalizeScanOptions('x'), null);
  assert.equal(intel.normalizeScanOptions([]), null);
  assert.deepEqual(intel.normalizeScanOptions({}), { contact: false, visual: false, allies: false, jamming: false, strict: false, relations: ['hostile'] });
  assert.deepEqual(intel.normalizeScanOptions({ contact: 1, visual: true, relations: ['ally', 'neutral', 7], kotu: { a: 1 } }),
    { contact: false, visual: true, allies: false, jamming: false, strict: false, relations: ['neutral'] });
});

test('neden tablolari: raporun her kodu icin TR ve EN metin', () => {
  const both = (table, keys) => {
    assert.deepEqual(Object.keys(table).sort(), [...keys].sort());
    for (const k of keys) {
      assert.ok(table[k].label && table[k].labelEn && table[k].label !== table[k].labelEn, k);
      assert.equal(EM_DASH.test(table[k].label + table[k].labelEn), false, k);
    }
  };
  both(intel.SCAN_HOW, ['network', 'visual', 'contact']);
  both(intel.MISS_REASONS, ['out_of_range', 'stealth', 'class_air', 'class_submarine', 'jammed', 'sensor_down', 'grounded', 'no_detection']);
  both(intel.SKIP_REASONS, ['no_faction', 'no_forces', 'unknown_type', 'zero_count', 'no_point', 'destroyed']);
  // rastgele haritalarda uretilen her kod tabloda
  const R = rng(77);
  for (let i = 0; i < 300; i++) {
    const map = randomMap(R);
    const r = scanReport({ ...map, options: { contact: true, visual: true, allies: true, jamming: true, strict: true, relations: ['hostile', 'ceasefire', 'neutral'] } });
    for (const x of r.detections) assert.ok(intel.SCAN_HOW[x.how], x.how);
    for (const x of r.misses) assert.ok(intel.MISS_REASONS[x.reason] && intel.SCAN_HOW[x.how], x.reason);
    for (const x of r.sensors) assert.ok(!x.off || intel.MISS_REASONS[x.off], x.off);
    for (const x of r.skipped) assert.ok(intel.SKIP_REASONS[x.reason], x.reason);
    // her taranan hedef ya gorulur ya nedeniyle yazilir ya da faction in hic sensoru yoktur; ikisi birden olmaz
    const seen = new Set(r.detections.map((x) => `${x.factionId}>${x.itemId}`));
    for (const m of r.misses) assert.equal(seen.has(`${m.factionId}>${m.itemId}`), false);
  }
});

test('IST-12 scanStamp: taramayi etkileyen degisiklik ozeti degistirir, etkilemeyen degistirmez', () => {
  const base = () => ({
    items: [icon('a', 'f1', 0, { rad: 1 }, { title: 'A' }), icon('b', 'f2', 20, { tank: 4 }), { id: 'cizgi', type: 'line', title: 'x' }],
    unitTypes: [card('rad', 'radar', { detection: 50 }), card('tank', 'tank')],
    factions: [{ id: 'f1', name: 'Bir' }, { id: 'f2', name: 'Iki' }], relations: { 'f1|f2': 'hostile' }, conditions: { time: 'day', weather: 'clear' },
  });
  const s0 = intel.scanStamp(base());
  assert.equal(typeof s0, 'string');
  assert.equal(intel.scanStamp(base()), s0, 'belirlenimci');
  const same = [
    (m) => { m.items[0].title = 'Yeni ad'; },
    (m) => { m.items[0].intel = { profiles: ['p_aaaaaaaa'], groups: [] }; },
    (m) => { m.items[2].title = 'cizgi adi'; },
    (m) => { m.factions[0].name = 'Baska'; },
    (m) => { m.unitTypes[1].name = 'Baska tank'; m.unitTypes[1].scores.armor = 99; },
    (m) => { m.items[0].ammo = 40; },
  ];
  const stale = [
    (m) => { m.items[1].geometry.coordinates[0] += 0.5; },
    (m) => { m.items[1].forces[0].count = 5; },
    (m) => { m.items[1].forces.push({ typeId: 'rad', count: 1 }); },
    (m) => { m.items[1].factionId = 'f1'; },
    (m) => { m.items[1].status = 'destroyed'; },
    (m) => { m.items[0].ammo = 0; },
    (m) => { m.items.push(icon('c', 'f2', 5, { tank: 1 })); },
    (m) => { m.items.splice(1, 1); },
    (m) => { m.relations['f1|f2'] = 'ceasefire'; },
    (m) => { m.unitTypes[0].rangeKm = 10; },
    (m) => { m.unitTypes[0].scores.detection = 51; },
    (m) => { m.unitTypes[0].multiplier = 2; },
    (m) => { m.conditions.time = 'night'; },
    (m) => { m.factions.push({ id: 'f3' }); },
  ];
  for (const [i, f] of same.entries()) { const m = base(); f(m); assert.equal(intel.scanStamp(m), s0, `ayni ${i}`); }
  for (const [i, f] of stale.entries()) { const m = base(); f(m); assert.notEqual(intel.scanStamp(m), s0, `eski ${i}`); }
  assert.equal(typeof intel.scanStamp(), 'string');
});

// ---------------------------------------------------------------- 5. sunucu

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const itemOf = (s, id) => s.items.find((i) => i.id === id);
const viewOf = (s, p) => filterStateFor(buildFullState(s), p);
const seenBy = (s, p, id) => viewOf(s, p).items.find((i) => i.id === id) || null;
const opError = (fn, re) => assert.throws(fn, (e) => re.test(e.message) && typeof e.messageEn === 'string' && e.messageEn.length > 0);

// Iki faction, iki delege (da: Mavi tarafi, grup uzerinden; db: Kizil tarafi), bir gozlemci. Gizli katmanda Kizil ussu
function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'İstihbarat v11', admin });
  const da = makeProfile({ username: 'mavi', displayName: 'Mavi Delege', role: 'delegate', passHash: FAKE_HASH });
  const da2 = makeProfile({ username: 'mavi2', displayName: 'Mavi Delege 2', role: 'delegate', passHash: FAKE_HASH });
  const db = makeProfile({ username: 'kizil', displayName: 'Kızıl Delege', role: 'delegate', passHash: FAKE_HASH });
  const obs = makeProfile({ username: 'izle', displayName: 'Gözlemci', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(da, da2, db, obs);
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const runAs = (p, kind, payload = {}, ctx) => applyOp(s, p, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const hidden = run('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const group = run('group:create', { group: { name: 'Mavi Kabine' } }).data.group;
  run('profile:update', { id: da.id, patch: { groupIds: [group.id] } });
  const fa = run('faction:create', { faction: { name: 'Mavi Ordu' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl Ordu' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  run('faction:update', { id: fa.id, patch: { parties: { profiles: [da2.id], groups: [group.id] } } });
  run('faction:update', { id: fb.id, patch: { parties: { profiles: [db.id], groups: [] } } });
  const tank = run('unitType:create', { unitType: { name: 'Tank Modeli', category: 'tank' } }).data.unitType;
  const inf = run('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const radar = run('unitType:create', { unitType: { name: 'Arama Radarı', category: 'radar', scores: { detection: 80 } } }).data.unitType;
  const mk = (extra) => run('item:create', { item: { type: 'marker', layerId: hidden.id, geometry: pt(), ...extra } }).data.item;
  const blue = mk({ title: 'Mavi Tugay', factionId: fa.id, forces: [{ typeId: tank.id, count: 40 }, { typeId: inf.id, count: 200 }], geometry: pt(35.6, 33.8) });
  const base = mk({
    title: 'Kızıl Üs', factionId: fb.id, forces: [{ typeId: tank.id, count: 213 }, { typeId: inf.id, count: 300 }], geometry: pt(35.5, 33.89),
    description: 'KM notu: gece taarruza gececek', descriptionEn: 'Staff note: attacks at night', imageUrl: 'https://example.org/us.png', fort: 'trench',
  });
  const profiles = () => ({ da: s.profiles.find((p) => p.id === da.id), da2, db, obs });
  return { s, admin, run, runAs, open, hidden, group, fa, fb, tank, inf, radar, mk, blue, base, profiles };
}

test('intel:scan: secenekli rapor, kimlikler oturuma karsi suzulur, salt okunur, yalniz Kriz Masasi', () => {
  const { s, run, runAs, fa, fb, radar, mk, blue, base, profiles } = setup();
  const { da, obs } = profiles();
  const ctx = { scanReport, detections };
  // seceneksiz: bugunku satir bicimi (yeni alan yok), rapor alanlari yine gelir
  const plain = run('intel:scan', {}, ctx);
  assert.equal(plain.readOnly, true);
  assert.deepEqual(plain.data.detections, [], 'ag sensoru yok: temas yok');
  assert.deepEqual(Object.keys(plain.data).sort(), ['blind', 'detections', 'misses', 'pairs', 'sensors', 'skipped']);
  assert.deepEqual(plain.data.blind.sort(), [fa.id, fb.id].sort());
  // eski modul (yalniz detections): bugunku yanit
  assert.deepEqual(Object.keys(run('intel:scan', {}, { detections }).data), ['detections']);
  assert.deepEqual(Object.keys(run('intel:scan', { options: { contact: true } }, { detections }).data), ['detections'], 'eski modul secenegi yok sayar');
  opError(() => run('intel:scan', { options: {} }), /İstihbarat modülü/);
  // temas kesfi: 13,6 km arayla iki ordu birbirini gorur
  const rev = s.rev;
  const logLen = s.log.length;
  const frozen = JSON.stringify(s.items);
  const res = run('intel:scan', { options: { contact: true, visual: true, strict: true, jamming: true, kotu: 1, relations: ['hostile', 'ally'] } }, ctx);
  assert.equal(res.readOnly, true);
  assert.equal(s.rev, rev, 'rev artmaz');
  assert.equal(s.log.length, logLen, 'gunluge yazilmaz');
  assert.equal(JSON.stringify(s.items), frozen, 'durum degismez');
  const hitA = res.data.detections.find((x) => x.factionId === fa.id && x.itemId === base.id);
  assert.deepEqual({ ...hitA, km: 0 }, { factionId: fa.id, itemId: base.id, by: blue.id, km: 0, how: 'contact', sensor: { typeId: null, rangeKm: 15 } });
  assert.ok(hitA.km > 13 && hitA.km < 14.5, String(hitA.km));
  assert.ok(res.data.detections.some((x) => x.factionId === fb.id && x.itemId === blue.id && x.how === 'contact'));
  assert.deepEqual(res.data.options, { contact: true, visual: true, allies: false, jamming: true, strict: true, relations: ['hostile'] });
  assert.deepEqual(res.data.blind, []);
  // radarla: sensor turu ve menzili yazilir
  const eye = mk({ title: 'Radar Mevzii', factionId: fa.id, forces: [{ typeId: radar.id, count: 1 }], geometry: pt(36.4, 33.9) });
  const far = mk({ title: 'Uzak Kol', factionId: fb.id, forces: [{ typeId: radar.id, count: 0 }] });
  const lone = mk({ title: 'Bağsız İkon' });
  const net = run('intel:scan', { options: { contact: true } }, ctx).data;
  const byRadar = net.detections.find((x) => x.factionId === fa.id && x.itemId === base.id);
  assert.equal(byRadar.how, 'network', 'ayni sansta ag sensoru yazilir');
  assert.deepEqual(byRadar.sensor, { typeId: radar.id, rangeKm: 200, detection: 80 });
  assert.equal(byRadar.by, eye.id);
  assert.deepEqual(net.skipped, [{ itemId: far.id, reason: 'zero_count' }, { itemId: lone.id, reason: 'no_faction' }]);
  assert.ok(net.sensors.some((x) => x.itemId === eye.id && x.kind === 'network' && x.typeId === radar.id && x.rangeKm === 200));
  // modul yabanci kimlik ve bozuk satir dondururse yanita girmez
  const fake = () => ({
    detections: [
      { factionId: fa.id, itemId: base.id, by: blue.id, km: 3.14159, how: 'contact', sensor: { typeId: null, rangeKm: 15 }, sizinti: 'x' },
      { factionId: 'f_yokyokyok', itemId: base.id, by: blue.id, km: 1 },
      { factionId: fa.id, itemId: 'i_yokyokyok', by: blue.id, km: 1 },
      { factionId: fa.id, itemId: base.id, by: 'i_yokyokyok', km: 1 },
      { factionId: fa.id, itemId: base.id, by: blue.id, km: 2, how: 'kotu', sensor: { typeId: 'u_yokyokyok', rangeKm: 9 }, via: 'f_yokyokyok' },
      null, 'x',
    ],
    sensors: [{ factionId: fa.id, itemId: blue.id, typeId: 'u_yokyokyok', kind: 'network', rangeKm: 5 }, { factionId: fa.id, itemId: blue.id, typeId: null, kind: 'contact', rangeKm: 15, gizli: 1 }, 7],
    misses: [{ factionId: fa.id, itemId: base.id, reason: 'uydurma', by: blue.id }, { factionId: fa.id, itemId: base.id, reason: 'out_of_range', how: 'contact', by: blue.id, typeId: null, km: 20, rangeKm: 15, ek: 1 }],
    skipped: [{ itemId: 'i_yokyokyok', reason: 'no_faction' }, { itemId: lone.id, reason: 'uydurma' }, { itemId: lone.id, reason: 'no_faction' }],
    pairs: [{ a: fa.id, b: 'f_yokyokyok', relation: 'neutral' }, { a: fa.id, b: fb.id, relation: 'neutral', x: 1 }],
    blind: [fa.id, 'f_yokyokyok', 7],
    baska: 'alan',
  });
  const clean = run('intel:scan', { options: {} }, { scanReport: fake }).data;
  assert.deepEqual(clean.detections, [
    { factionId: fa.id, itemId: base.id, by: blue.id, km: 3.1, how: 'contact', sensor: { typeId: null, rangeKm: 15 } },
    { factionId: fa.id, itemId: base.id, by: blue.id, km: 2 },
  ]);
  assert.deepEqual(clean.sensors, [{ factionId: fa.id, itemId: blue.id, typeId: null, kind: 'contact', rangeKm: 15 }]);
  assert.deepEqual(clean.misses, [{ factionId: fa.id, itemId: base.id, reason: 'out_of_range', how: 'contact', by: blue.id, typeId: null, km: 20, rangeKm: 15 }]);
  assert.deepEqual(clean.skipped, [{ itemId: lone.id, reason: 'no_faction' }]);
  assert.deepEqual(clean.pairs, [{ a: fa.id, b: fb.id, relation: 'neutral' }]);
  assert.deepEqual(clean.blind, [fa.id]);
  assert.equal('baska' in clean, false);
  assert.deepEqual(run('intel:scan', { options: {} }, { scanReport: () => null }).data.detections, [], 'bozuk modul yaniti bos rapor');
  // cok buyuk rapor: rapor listeleri 5000 satirda kesilir ve isaretlenir, temas listesi bugunku gibi kesilmez
  const many = (n, row) => Array.from({ length: n }, () => ({ ...row }));
  const big = run('intel:scan', { options: {} }, { scanReport: () => ({
    detections: many(6000, { factionId: fa.id, itemId: base.id, by: blue.id, km: 1 }),
    misses: many(6000, { factionId: fa.id, itemId: base.id, reason: 'out_of_range', how: 'network', by: blue.id, typeId: radar.id, km: 300, rangeKm: 200 }),
  }) }).data;
  assert.equal(big.detections.length, 6000);
  assert.equal(big.misses.length, 5000);
  assert.equal(big.truncated, true);
  assert.equal('truncated' in clean, false);
  // delege ve gozlemci cagiramaz
  opError(() => runAs(da, 'intel:scan', { options: {} }, ctx), /yalnız Kriz Masası/);
  opError(() => runAs(obs, 'intel:scan', { options: {} }, ctx), /yalnız Kriz Masası/);
});

test('IST-6: yeni acilista aciklama ve gorsel karsi tarafa gitmez; bayraksiz eski kayit bugunku gibi; kutu isaretliyse gider', () => {
  const { s, run, hidden, fa, base, profiles } = setup();
  const { da, da2, db, obs } = profiles();
  for (const p of [da, da2, db, obs]) assert.equal(seenBy(s, p, base.id), null, 'acilistan once kimse gormez');
  const res = run('intel:reveal', { itemId: base.id, factionId: fa.id });
  assert.equal(res.data.changed, true);
  const it = itemOf(s, base.id);
  assert.equal(it.intelNotes, false, 'yeni acilis: bayrak false');
  assert.deepEqual(it.intel, { profiles: [da2.id], groups: [da.groupIds[0]] });
  for (const p of [da, da2]) {
    const v = seenBy(s, p, base.id);
    assert.ok(v, 'acilan taraf gorur');
    assert.equal(v.title, 'Kızıl Üs');
    assert.deepEqual(v.geometry, pt(35.5, 33.89));
    assert.equal(v.description, '');
    assert.equal(v.descriptionEn, '');
    assert.equal(v.imageUrl, '');
    assert.deepEqual(v.forcesView.map((x) => [x.name, x.approx]), [['Tank Modeli', true], ['Piyade', true]], 'tur adlari ve tahmini sayi');
    assert.equal(v.fortView, 'trench');
    for (const k of ['factionId', 'forces', 'intel', 'intelNotes', 'ammo', 'visibility']) assert.equal(k in v, false, k);
    const text = JSON.stringify(viewOf(s, p));
    for (const leak of ['KM notu', 'Staff note', 'us.png', 'intelNotes']) assert.equal(text.includes(leak), false, leak);
  }
  for (const p of [db, obs]) assert.equal(seenBy(s, p, base.id), null, 'listede olmayan gormez');
  assert.equal(viewOfItem(da, it, hidden, s.unitTypes, s.intelSalt).description, '', 'tek ogelik gorunum de ayni');
  // ayni acilis ikinci kez: degisiklik yok (bayrak da yerinde)
  assert.equal(run('intel:reveal', { itemId: base.id, factionId: fa.id }).readOnly, true);
  // bayragi OLMAYAN eski kayit: bugunku gibi gosterir
  const idx = s.items.findIndex((i) => i.id === base.id);
  const legacy = { ...it };
  delete legacy.intelNotes;
  s.items[idx] = legacy;
  assert.equal(seenBy(s, da, base.id).description, 'KM notu: gece taarruza gececek');
  assert.equal(seenBy(s, da, base.id).imageUrl, 'https://example.org/us.png');
  assert.equal(run('intel:reveal', { itemId: base.id, factionId: fa.id }).readOnly, true, 'eski kayitta parametresiz yeniden acilis bayrak yazmaz');
  // acikca kutu: false gizler, true gosterir (ikon basina tek ayar)
  assert.equal(run('intel:reveal', { itemId: base.id, factionId: fa.id, notes: false }).data.changed, true);
  assert.equal(itemOf(s, base.id).intelNotes, false);
  assert.equal(seenBy(s, da2, base.id).description, '');
  assert.equal(run('intel:reveal', { itemId: base.id, factionId: fa.id, notes: true }).data.changed, true);
  assert.equal('intelNotes' in itemOf(s, base.id), false);
  assert.equal(seenBy(s, da2, base.id).description, 'KM notu: gece taarruza gececek');
  assert.equal(seenBy(s, da2, base.id).descriptionEn, 'Staff note: attacks at night');
  // Kriz Masasi her seyi gorur
  assert.equal(viewOf(s, s.profiles[0]).items.find((i) => i.id === base.id).description, 'KM notu: gece taarruza gececek');
});

test('IST-6: ikonu zaten goren taraf aciklamayi korur; sema bayragi yalniz intel listesiyle saklar', () => {
  const { s, run, fa, fb, base, profiles } = setup();
  const { da, da2, db } = profiles();
  // db ikonu ozel gorunurlukle zaten goruyor (kendi tarafi)
  run('item:update', { id: base.id, patch: { visibility: { mode: 'custom', allowedProfiles: [db.id] } } });
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  assert.equal(itemOf(s, base.id).intelNotes, false);
  assert.equal(seenBy(s, db, base.id).description, 'KM notu: gece taarruza gececek', 'acilistan once goren etkilenmez');
  assert.deepEqual(seenBy(s, db, base.id).forcesView.map((x) => x.count), [213, 300], 'kesin sayi');
  assert.equal(seenBy(s, da, base.id).description, '');
  // herkese acik ikonda aciklama zaten herkese acik: bayrak kimseyi etkilemez
  run('item:update', { id: base.id, patch: { visibility: { mode: 'public' } } });
  assert.equal(seenBy(s, da, base.id).description, 'KM notu: gece taarruza gececek');
  // kendi tarafina acilis (fb -> db zaten izinliydi): intel listesi buyumez
  run('item:update', { id: base.id, patch: { visibility: { mode: 'custom', allowedProfiles: [db.id, da2.id] }, intel: null } });
  assert.equal('intelNotes' in itemOf(s, base.id), false, 'intel listesi silinince bayrak da gider');
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  assert.equal('intel' in itemOf(s, base.id), false);
  assert.equal('intelNotes' in itemOf(s, base.id), false, 'kimse yeni acilmadi: bayrak yazilmaz');
  // sema
  const raw = { type: 'marker', layerId: 'l_aaaaaaaa', geometry: pt() };
  assert.equal(normalizeItem({ ...raw, intel: { profiles: ['p_aaaaaaaa'] }, intelNotes: false }).intelNotes, false);
  assert.equal('intelNotes' in normalizeItem({ ...raw, intel: { profiles: ['p_aaaaaaaa'] }, intelNotes: true }), false);
  assert.equal('intelNotes' in normalizeItem({ ...raw, intel: { profiles: ['p_aaaaaaaa'] } }), false);
  assert.equal('intelNotes' in normalizeItem({ ...raw, intelNotes: false }), false, 'intel listesi yoksa yazilmaz');
  assert.equal('intelNotes' in normalizeItem({ ...raw, type: 'label', intelNotes: false }), false);
  const full = normalizeItem({ ...raw, intel: { profiles: ['p_aaaaaaaa'] }, intelNotes: false });
  assert.deepEqual({ ...normalizeItem(full), updatedAt: 0 }, { ...full, updatedAt: 0 }, 'normalize kararli');
  // delege bayragi yazamaz
  const dc = makeProfile({ username: 'cizer', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(dc);
  run('item:update', { id: base.id, patch: { editors: [dc.id] } });
  applyOp(s, dc, { kind: 'item:update', id: base.id, patch: { title: 'Yeni ad', intelNotes: false, intel: { profiles: [dc.id] } } });
  assert.equal('intelNotes' in itemOf(s, base.id), false);
  assert.equal('intel' in itemOf(s, base.id), false);
});

test('IST-7 intel:conceal: acilisla goren taraf artik gormez, onceden goren etkilenmez, delege gorunumu acilis oncesiyle ayni', () => {
  const { s, run, runAs, fa, fb, base, blue, profiles } = setup();
  const { da, da2, db, obs } = profiles();
  assert.ok(OP_KINDS.includes('intel:conceal'));
  // da2 ikonu acilistan once ozel gorunurlukle goruyor
  run('item:update', { id: base.id, patch: { visibility: { mode: 'custom', allowedProfiles: [da2.id] } } });
  // updatedAt disinda delegenin gordugu her alan (acilis ve geri alma zaman damgasini oynatir)
  const snap = () => JSON.stringify([da, da2, db, obs].map((p) => { const v = seenBy(s, p, base.id); return v ? { ...v, updatedAt: 0 } : null; }));
  const g0 = snap();
  const before = itemOf(s, base.id);
  opError(() => run('intel:conceal', { itemId: base.id }), /istihbaratla açılmamış/);
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  assert.deepEqual(itemOf(s, base.id).intel, { profiles: [], groups: [da.groupIds[0]] }, 'yalniz bu acilisla gorenler listede');
  assert.ok(seenBy(s, da, base.id), 'grup uzerinden acildi');
  assert.notEqual(snap(), g0);
  // yetki ve hata yollari
  opError(() => runAs(da, 'intel:conceal', { itemId: base.id }), /yalnız Kriz Masası/);
  opError(() => runAs(obs, 'intel:conceal', { itemId: base.id }), /yalnız Kriz Masası/);
  opError(() => run('intel:conceal', { itemId: 'i_yokyokyok' }), /Öğe bulunamadı/);
  opError(() => run('intel:conceal', { itemId: base.id, factionId: 'f_yokyokyok' }), /Taraf bulunamadı/);
  // baska faction'in acilisi yok: degisiklik yok, salt okunur
  const noop = run('intel:conceal', { itemId: base.id, factionId: fb.id });
  assert.equal(noop.readOnly, true);
  assert.equal(noop.data.changed, false);
  // geri al
  const res = run('intel:conceal', { itemId: base.id, factionId: fa.id });
  assert.equal(res.data.changed, true);
  assert.equal(res.log.action, 'intel:conceal');
  const after = itemOf(s, base.id);
  assert.equal('intel' in after, false);
  assert.equal('intelNotes' in after, false);
  assert.deepEqual(after.visibility, before.visibility, 'gorunurluk acilis oncesine doner');
  assert.equal(seenBy(s, da, base.id), null, 'acilisla goren artik gormez');
  assert.deepEqual(seenBy(s, da2, base.id).forcesView.map((x) => x.count), [213, 300], 'onceden goren kesin sayiyla gormeye devam eder');
  assert.equal(snap(), g0, 'delege gorunumleri acilis oncesiyle birebir');
  // gizli katmandaki (inherit) ikon: factionId vermeden hepsi geri alinir, bos ozel gorunurluk kalmaz
  run('intel:reveal', { itemId: blue.id, factionId: fb.id, notes: true });
  assert.ok(seenBy(s, db, blue.id));
  assert.equal(itemOf(s, blue.id).visibility.mode, 'custom');
  run('intel:conceal', { itemId: blue.id });
  assert.equal(seenBy(s, db, blue.id), null);
  // Inceleme M-8: ikon acilistan once katmanindan miras aliyordu; acilis geri alininca yeniden katmanini izler
  // (katman "yalniz Kriz Masasi": kimse gormez). Acikca "yalniz Kriz Masasi" verilmis ikon 'admin' kalir (v11-duzeltme)
  assert.equal(itemOf(s, blue.id).visibility.mode, 'inherit', 'kimse kalmadi: ikon yeniden katmanina bagli');
  assert.deepEqual(itemOf(s, blue.id).visibility.allowedProfiles, []);
  assert.equal('intel' in itemOf(s, blue.id), false);
  // herkese acik ikon: intel listesi silinir, gorunurluk degismez
  run('item:update', { id: blue.id, patch: { visibility: { mode: 'public' }, forcesHidden: true } });
  run('intel:reveal', { itemId: blue.id, factionId: fb.id });
  assert.equal(seenBy(s, db, blue.id).forcesView[0].approx, true);
  run('intel:conceal', { itemId: blue.id, factionId: fb.id });
  assert.equal(itemOf(s, blue.id).visibility.mode, 'public');
  assert.equal(seenBy(s, db, blue.id).forcesView, undefined, 'gizli liste: tahmin de gitmez');
  // iki faction'a acik ikon: biri geri alinir, digeri kalir
  run('item:update', { id: base.id, patch: { visibility: { mode: 'admin' } } });
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id });
  assert.equal(seenBy(s, da, base.id), null);
  assert.equal(seenBy(s, da2, base.id), null);
  assert.ok(seenBy(s, db, base.id));
  assert.deepEqual(itemOf(s, base.id).intel, { profiles: [db.id], groups: [] });
  assert.equal(itemOf(s, base.id).intelNotes, false, 'kalan acilisin ayari korunur');
  opError(() => run('intel:conceal', { itemId: run('item:create', { item: { type: 'label', layerId: itemOf(s, base.id).layerId, geometry: pt(), title: 'Etiket' } }).data.item.id }), /ikon değil/);
});

test('realtime: intel:scan icin ctx.scanReport yuklenir (yalniz Kriz Masasi), eski ctx.detections korunur', () => {
  const rt = src('server/realtime.js');
  assert.match(rt, /if \(intel && typeof intel\.detections === 'function'\) ctx\.detections = intel\.detections;/);
  assert.match(rt, /if \(intel && typeof intel\.scanReport === 'function'\) ctx\.scanReport = intel\.scanReport;/);
  const block = rt.slice(rt.indexOf("if (op.kind === 'intel:scan')"), rt.indexOf('ctx.scanReport = intel.scanReport'));
  assert.match(block, /isAdmin\(pre\)/, 'modul yalniz Kriz Masasi icin yuklenir');
});

// ---------------------------------------------------------------- 6. arayuz (kaynak)

test('Savas > Istihbarat: varsayilanlar, secenek kutulari, rapor bolumleri, onay ve geri al (kaynak)', () => {
  const panel = src('public/js/panels/war.js');
  // tercih tarayicida, try/catch ile; op secenekleri ortak cevirimden
  assert.match(panel, /const LS_SCAN = 'nomos\.warScan';/);
  assert.match(panel, /try \{ return normalizeScanPrefs\(JSON\.parse\(localStorage\.getItem\(LS_SCAN\) \|\| 'null'\)\); \} catch \{ return normalizeScanPrefs\(null\); \}/);
  assert.match(panel, /try \{ localStorage\.setItem\(LS_SCAN, JSON\.stringify\(scanPrefs\)\); \} catch \{ \/\* yerel depo kapali \*\/ \}/);
  assert.match(panel, /op\('intel:scan', \{ options: scanOptionsOf\(scanPrefs\) \}\)/);
  for (const k of ['contact', 'visual', 'engine', 'allies', 'wide']) assert.match(panel, new RegExp(`\\{ key: '${k}', tr: '[^']+', en: '[^']+'`), k);
  // rapor bolumleri ve iki dilli basliklar
  for (const [tr, en] of [
    ['Görmeyenler ve nedeni', 'Not seen, and why'], ['Tarama dışı ikonlar', 'Icons outside the scan'], ['Taranmayan çiftler', 'Pairs not scanned'],
    ['Tarama eski, yeniden tarayın', 'Scan is out of date, scan again'], ['İlişkilere git', 'Go to relations'],
    ['Açıklamayı ve görseli de göster', 'Also show the description and image'],
  ]) assert.ok(panel.includes(`t('${tr}', '${en}'`), tr);
  // IST-12: bayatlik ortak ozetle olculur
  assert.match(panel, /scan\.stamp !== stampNow\(\)/);
  // her faction her zaman listelenir (temasi olanlara suzme yok)
  assert.equal(panel.includes('factionList().filter((x) => groups.has(x.id))'), false);
  // onay: acilis op'u kutunun degerini tasir
  assert.match(panel, /op\('intel:reveal', \{ itemId: item\.id, factionId: f\.id, notes \}\)/);
  // em dash yok
  const sec = panel.slice(panel.indexOf('// ---------------------------------------------------------------- istihbarat'), panel.indexOf('// ---------------------------------------------------------------- denge ayarlari'));
  assert.equal(EM_DASH.test(sec), false);
  // eski sabitler yerinde (baska testler de bakiyor)
  assert.match(panel, /t\('Sensörlerle tara', 'Scan with sensors'\)/);
  assert.match(panel, /el\('p\.war-intel-why', \{ id: reasonId\(f\) \}, blocked\)/);
  // Ozellikler: geri al dugmesi ve IST-13 uyarisi
  const forces = src('public/js/panels/forces.js');
  assert.ok(forces.includes("t('İstihbarat açılışını geri al', 'Undo the intelligence reveal')"));
  assert.match(forces, /op\('intel:conceal', \{ itemId: item\.id \}\)/);
  assert.ok(forces.includes("t('Birlik listesi gizli: ikonu zaten gören girişler birlikleri görmez, istihbaratla açılan girişler tahmini sayıları görür.',"));
  // Gecmis: yeni islemin iki dilli etiketi
  assert.match(src('public/js/panels/log.js'), /'intel:conceal': \['istihbarat açılışını geri aldı', 'undid an intelligence reveal'\],/);
});

// Istemci modulu tarayici icin yazilmis: '/shared/...' yolunu proje klasorune ceviren kanca ve localStorage taslagiyla
// Node'da yuklenir (test/v6-arayuz-duzeltme.test.js kalibi). Cizim yerine cizimin kullandigi saf metin yardimcilari sinanir.
test('Savas > Istihbarat: neden, sensor, ozet ve temassiz faction metinleri iki dilde', async () => {
  const { registerHooks } = await import('node:module');
  const ROOT = new URL('../../', import.meta.url);
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
      return next(specifier, context);
    },
  });
  const memory = new Map([['nomos.lang', 'tr'], ['nomos.warScan', '{"contact":false,"allies":"x"}']]);
  globalThis.localStorage = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => { memory.set(k, String(v)); },
    removeItem: (k) => { memory.delete(k); },
  };
  // tarayici taslaklari yalniz modul yuklenirken gerekir; sonraki (gercek sunuculu) test icin geri alinir
  const realFetch = globalThis.fetch;
  globalThis.window = globalThis;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const i18n = await import('../../shared/i18n.js');
  const war = await import('../../public/js/panels/war.js').finally(() => {
    globalThis.fetch = realFetch;
    delete globalThis.window;
  });
  const both = (fn) => {
    const prev = i18n.getLang();
    const out = [];
    for (const lang of ['tr', 'en']) { i18n.setLang(lang, { reload: false }); out.push(fn()); }
    i18n.setLang(prev, { reload: false });
    return out;
  };
  // sensor adi ve menzili (IST-14)
  assert.deepEqual(both(() => war.sensorText('Arama Radarı', 'network', 200)), ['Arama Radarı, menzil 200 km', 'Arama Radarı, range 200 km']);
  assert.deepEqual(both(() => war.sensorText('', 'contact', 15)), ['temas keşfi, menzil 15 km', 'contact, range 15 km']);
  assert.deepEqual(both(() => war.sensorText('', 'visual', NaN)), ['gözle', 'visual']);
  // neden satirlari (IST-1): her kod iki dilde, bos ya da ayni degil
  const rows = [
    { reason: 'out_of_range', how: 'network', km: 58.7, rangeKm: 25 },
    { reason: 'out_of_range', how: 'network', km: 300, rangeKm: 200, air: true },
    { reason: 'stealth', how: 'network', stealth: 90, detection: 50 },
    { reason: 'stealth', how: 'visual', stealth: 90, detection: 10 },
    { reason: 'stealth', how: 'contact', stealth: 90 },
    { reason: 'jammed', how: 'network', stealth: 70, detection: 30 },
    { reason: 'class_air', how: 'network' }, { reason: 'class_submarine', how: 'network' },
    { reason: 'sensor_down', how: 'network' }, { reason: 'grounded', how: 'network' }, { reason: 'no_detection', how: 'network' },
  ];
  for (const m of rows) {
    const [tr, en] = both(() => war.missReasonText(m));
    assert.ok(tr && en && tr !== en, JSON.stringify(m));
    assert.equal(/undefined|NaN|\{|\u2014/.test(tr + en), false, tr + en);
  }
  assert.deepEqual(both(() => war.missReasonText(rows[0])), ['menzil dışında: 58,7 km uzakta, menzil 25 km', 'out of range: 58.7 km away, range 25 km']);
  assert.match(both(() => war.missReasonText(rows[1]))[0], /uçaklar çatışmada uçarken görülebilir/, 'IST-11 notu');
  assert.deepEqual(both(() => war.missReasonText(rows[2])), ['gizliliği keşfi aşıyor: gizlilik 90, keşif 50', 'its stealth beats the detection score: stealth 90, detection 50']);
  assert.match(both(() => war.missReasonText(rows[4]))[0], /temas keşfi gizli birlikleri/);
  assert.equal(typeof war.missReasonText(null), 'string');
  // temasi olmayan faction (her faction her zaman listelenir): durumuna gore neden
  const cases = [
    { icons: 0 }, { icons: 3, live: 0 }, { icons: 2, live: 2, blind: true, off: ['sensor_down', 'sensor_down', 'grounded'] },
    { icons: 2, live: 2, blind: true }, { icons: 2, live: 2, blind: true, contact: true }, { icons: 2, live: 2, missed: 4 }, { icons: 2, live: 2 },
  ];
  const seen = new Set();
  for (const c of cases) {
    const [tr, en] = both(() => war.noContactText(c));
    assert.ok(tr && en && tr !== en, JSON.stringify(c));
    assert.equal(/undefined|NaN|\{|\u2014/.test(tr + en), false, tr + en);
    seen.add(tr);
  }
  assert.equal(seen.size, cases.length, 'her durumun kendi metni');
  assert.match(both(() => war.noContactText(cases[2]))[0], /^Çalışan sensörü yok: sensör yarımdan az kaldı, İHA cephanesiz, kalkamıyor\.$/);
  assert.match(both(() => war.noContactText(cases[3]))[0], /Temas keşfi kapalı/);
  assert.equal(typeof war.noContactText(), 'string');
  // ozet satiri
  assert.deepEqual(both(() => war.scanSummaryText({ sensors: 5, contacts: 1, misses: 3, skipped: 7 })),
    ['5 sensör ve gözcü taradı · 1 temas · 3 görülmeyen · 7 ikon tarama dışı', '5 sensors and spotters scanned · 1 contact · 3 not seen · 7 icons outside the scan']);
  assert.deepEqual(both(() => war.scanSummaryText({ sensors: 1, contacts: 2, misses: 0, skipped: 0 })),
    ['1 sensör ve gözcü taradı · 2 temas · 0 görülmeyen', '1 sensor or spotter scanned · 2 contacts · 0 not seen']);
  // "Taraflarina goster" kapaliyken nedeni degismedi
  assert.equal(war.revealBlockedReason({ profiles: ['p1'], groups: [] }), '');
});

// ---------------------------------------------------------------- 7. canli (gercek sunucu, soket)

test('canli: tarama raporu yalniz Kriz Masasina; acilis aciklamasiz yama, geri alma kaldirma yamasi; delegeye sizinti yok', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { io: ioc } = await import('socket.io-client');
  const { startServer } = await import('../../server/index.js');
  const { bariyer } = await import('../yardimcilar/bekle.js');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v11-ist-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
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
    c.patches = (from = 0) => c.msgs.slice(from).filter((m) => m.event === 'patch').map((m) => m.data);
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
    socks.push(sock);
  });
  try {
    const created = await post('/api/sessions', { name: 'Canlı v11 istihbarat', adminUsername: 'masa', adminPassword: 'v11-sifre-123' });
    const admin = await connect(created.token);
    const hiddenLayer = (await admin.ok('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    const dp = (await admin.ok('profile:create', { username: 'delege', password: 'v11-sifre-456', role: 'delegate' })).profile;
    const logged = await post('/api/login', { code: created.code, username: 'delege', password: 'v11-sifre-456' });
    const delegate = await connect(logged.token);
    const fa = (await admin.ok('faction:create', { faction: { name: 'Mavi Ordu' } })).faction;
    const fb = (await admin.ok('faction:create', { faction: { name: 'Kızıl Ordu' } })).faction;
    await admin.ok('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
    await admin.ok('faction:update', { id: fa.id, patch: { parties: { profiles: [dp.id] } } });
    const tank = (await admin.ok('unitType:create', { unitType: { name: 'Tank Modeli', category: 'tank' } })).unitType;
    const mk = async (title, factionId, lng, extra = {}) => (await admin.ok('item:create', {
      item: { type: 'marker', layerId: hiddenLayer.id, title, factionId, geometry: pt(lng, 33.9), forces: [{ typeId: tank.id, count: 120 }], ...extra },
    })).item;
    const a = await mk('Mavi Tugay', fa.id, 35.5);
    const b = await mk('Kızıl Tugay', fb.id, 35.55, { description: 'KM notu: yarin cekilecek', imageUrl: 'https://example.org/gizli.png' });
    const far = await mk('Kızıl Uzak Kol', fb.id, 37.5);
    const lone = (await admin.ok('item:create', { item: { type: 'marker', layerId: hiddenLayer.id, title: 'Bağsız', geometry: pt(35.7, 33.9) } })).item;
    // seceneksiz: bugunku kural (ag sensoru yok, temas yok); secenekli: temas kesfi gorur, rapor nedenleri tasir
    const plain = await admin.ok('intel:scan', {});
    assert.deepEqual(plain.detections, []);
    const rep = await admin.ok('intel:scan', { options: { contact: true, visual: true, strict: true, jamming: true } });
    const hitB = rep.detections.find((x) => x.factionId === fa.id && x.itemId === b.id);
    assert.equal(hitB.how, 'contact');
    assert.equal(hitB.by, a.id);
    assert.deepEqual(hitB.sensor, { typeId: null, rangeKm: 15 });
    const missFar = rep.misses.find((x) => x.factionId === fa.id && x.itemId === far.id);
    assert.deepEqual([missFar.reason, missFar.how, missFar.rangeKm], ['out_of_range', 'contact', 15]);
    assert.deepEqual(rep.skipped, [{ itemId: lone.id, reason: 'no_faction' }]);
    assert.deepEqual(rep.blind, []);
    // delege cagiramaz
    for (const [kind, payload] of [['intel:scan', { options: {} }], ['intel:conceal', { itemId: b.id }], ['intel:reveal', { itemId: b.id, factionId: fa.id, notes: true }]]) {
      const r = await delegate.op(kind, payload);
      assert.equal(r.ok, false, kind);
      assert.ok(r.error && r.errorEn, kind);
    }
    // acilis (kutu kapali): delegeye ikon aciklamasiz ve gorselsiz gider
    let mark = delegate.msgs.length;
    await admin.ok('intel:reveal', { itemId: b.id, factionId: fa.id, notes: false });
    await bariyer(delegate);
    let got = delegate.patches(mark).flatMap((p) => (p.items && p.items.upsert) || []).find((x) => x.id === b.id);
    assert.ok(got, 'acilis yamasi geldi');
    assert.deepEqual([got.title, got.description, got.imageUrl], ['Kızıl Tugay', '', '']);
    assert.equal(got.forcesView[0].approx, true);
    // kutu isaretli yeniden acilis: aciklama da gelir
    mark = delegate.msgs.length;
    await admin.ok('intel:reveal', { itemId: b.id, factionId: fa.id, notes: true });
    await bariyer(delegate);
    got = delegate.patches(mark).flatMap((p) => (p.items && p.items.upsert) || []).find((x) => x.id === b.id);
    assert.equal(got.description, 'KM notu: yarin cekilecek');
    await admin.ok('intel:reveal', { itemId: b.id, factionId: fa.id, notes: false });
    await bariyer(delegate);
    // geri alma: delegeye kaldirma yamasi
    mark = delegate.msgs.length;
    const undone = await admin.ok('intel:conceal', { itemId: b.id, factionId: fa.id });
    assert.equal(undone.changed, true);
    await bariyer(delegate);
    assert.ok(delegate.patches(mark).some((p) => p.items && (p.items.remove || []).includes(b.id)), JSON.stringify(delegate.patches(mark)));
    // delegeye giden hicbir mesajda rapor alanlari, bayrak ya da gorsel adresi yok
    const raw = JSON.stringify(delegate.msgs.filter((m) => !(m.event === 'patch' && JSON.stringify(m.data).includes('yarin cekilecek'))));
    for (const leak of ['"misses"', '"skipped"', '"blind"', '"intelNotes"', 'gizli.png', '"factionId"', 'yarin cekilecek']) assert.equal(raw.includes(leak), false, leak);
    // aciklamayi tasiyan tek mesaj kutu isaretli acilisin yamasi
    assert.equal(delegate.msgs.filter((m) => JSON.stringify(m.data || '').includes('yarin cekilecek')).length, 1);
  } finally {
    for (const sock of socks) sock.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
