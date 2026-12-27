// Aksam incelemesi duzeltmeleri, savas grubu (docs/denetim/aksam-2026-11-09): SAVAS-2 elektronik harp notu gercek dususu yazar,
// SAVAS-3 radar avi notu hedefte yalniz ew varken dogru metni secer, SAVAS-4 item:recover / item:repair satir tavaninda satir
// kaybetmez. Kurgusal Model BM kriz oyunu: kartlar ve sayilar oyun dengesidir, gercek silah verisi yoktur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Gercek komite verisine dokunulmaz: veri klasoru %TEMP% altinda gecici
process.env.NOMOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-aksam-savas-'));

const { simulateBattle } = await import('../../shared/combat.js');
const { LIMITS } = await import('../../shared/schema.js');
const { defaultScores } = await import('../../shared/units.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');

const KM = 111.19;
const NO_TARGETS = { infantry: 0, vehicle: 0, air: 0, sea: 0 };
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const lines = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
const unit = (itemId, km, spec, extra = {}) => ({
  itemId, title: itemId, factionId: `f${itemId[0]}`, lat: 0, lng: km / KM, lines: lines(spec), ...extra,
});
const battle = (A, B, types, seed = 1) => simulateBattle({
  sides: [{ key: 'A', posture: 'defend', units: A }, { key: 'B', posture: 'defend', units: B }],
  unitTypes: types, rounds: 1, seed, balance: {},
});

// ---------------------------------------------------------------- SAVAS-2

// A: piyade + ew (a1). B: topcu + radar(lar), 20 km
const ewNote = (jamming, radars) => {
  const types = [
    card('inf', 'infantry', {}, { targets: NO_TARGETS }),
    card('ew', 'ew', { jamming }),
    card('art', 'artillery', {}, { targets: { ...NO_TARGETS, infantry: 1 } }),
    ...radars.map((det, i) => card(`radar${i}`, 'radar', { detection: det })),
  ];
  const spec = { art: 30 };
  radars.forEach((_, i) => { spec[`radar${i}`] = 1; });
  const r = battle([unit('a0', 0, { inf: 1000000 }), unit('a1', -10, { ew: 2 })], [unit('b0', 20, spec)], types);
  return r.notes.find((n) => n.tr.startsWith('Elektronik harp'));
};

test('SAVAS-2: elektronik harp notu ust siniri degil gercek dususu yazar (kesif 0 altina inmez)', () => {
  // kesif 10, karistirma 100: ust sinir 30 ama gercek dusus 10
  const low = ewNote(100, [10]);
  assert.equal(low.tr, 'Elektronik harp: a1 karıştırma alanındaki 1 düşman sensörünün keşfini 10 puan düşürdü.');
  assert.equal(low.en, 'Electronic warfare: a1 cut the detection of 1 enemy sensor in its jamming area by 10 points.');
  // ayni gercek etki ayni sayi: karistirma 34 ile de 10
  assert.equal(ewNote(34, [10]).tr, low.tr);
  // kesif 60: gercek dusus ust sinirla ayni (30), metin eskisinin aynisi
  assert.equal(ewNote(100, [60]).tr, 'Elektronik harp: a1 karıştırma alanındaki 1 düşman sensörünün keşfini 30 puan düşürdü.');
  // iki sensor: gercek dususlerin en buyugu (10 ve 30 -> 30)
  const two = ewNote(100, [10, 60]);
  assert.equal(two.tr, 'Elektronik harp: a1 karıştırma alanındaki 2 düşman sensörünün keşfini 30 puan düşürdü.');
  assert.equal(two.en, 'Electronic warfare: a1 cut the detection of 2 enemy sensors in its jamming area by 30 points.');
});

// ---------------------------------------------------------------- SAVAS-3

const seadNote = (spec, seed = 1) => {
  const types = [card('jet', 'fighter', {}, { rangeKm: 400 }), card('ew', 'ew'), card('radar', 'radar'), card('sam', 'sam'), card('inf', 'infantry')];
  const r = simulateBattle({
    mode: 'strike', approach: 'sead', rounds: 2, seed, unitTypes: types,
    sides: [{ key: 'A', units: [unit('a0', 0, { jet: 20 })] }, { key: 'B', posture: 'defend', units: [unit('b0', 120, spec)] }],
  });
  return r.notes.find((n) => n.tr.startsWith('Radar avı:') && /yarı etkili/.test(n.tr));
};

test('SAVAS-3: hedefte yalniz ew varken radar avi notu ew icin dogru metni yazar; radar/SAM metinleri degismez', () => {
  for (const seed of [1, 2, 3]) {
    const ew = seadNote({ ew: 3, inf: 40 }, seed);
    assert.equal(ew.tr, 'Radar avı: radar füzeleri elektronik harbi tam etkiyle vurdu; hedefte radar ya da SAM yok, diğer birliklere yarı etkili kaldı.');
    assert.equal(ew.en, 'Radar hunt: the anti-radar missiles hit the electronic warfare at full effect; the target has no radar or SAM, so they were only half as effective against the other units.');
  }
  // ew yokken metinler eskisinin aynisi (notr esdegerlik)
  const radar = seadNote({ radar: 3, inf: 40 });
  assert.equal(radar.tr, 'Radar avı: radar füzeleri radar ve SAM dışındaki birliklere yarı etkili kaldı.');
  assert.equal(radar.en, 'Radar hunt: the anti-radar missiles were only half as effective against units other than radars and SAMs.');
  assert.equal(seadNote({ sam: 3, inf: 40 }).tr, radar.tr);
  const none = seadNote({ inf: 40 });
  assert.equal(none.tr, 'Radar avı: hedefte radar ya da SAM yok, radar füzeleri yerdeki hedefe karşı yarı etkili kaldı.');
  assert.equal(none.en, 'Radar hunt: the target has no radar or SAM, so the anti-radar missiles were only half as effective against it.');
  // radar ve ew birlikte: ew de tam etkiyle vurulur, metin onu da sayar
  const both = seadNote({ radar: 3, ew: 3, inf: 40 });
  assert.equal(both.tr, 'Radar avı: radar füzeleri radar, SAM ve elektronik harp dışındaki birliklere yarı etkili kaldı.');
  assert.equal(both.en, 'Radar hunt: the anti-radar missiles were only half as effective against units other than radars, SAMs and electronic warfare.');
});

// ---------------------------------------------------------------- SAVAS-4

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const bilingual = (re, reEn) => (e) => e.name === 'OpError' && re.test(e.message) && reEn.test(e.messageEn);
const itemOf = (s, id) => s.items.find((x) => x.id === id);

// 60 satiri dolu ikon (T0..T59) ve listede olmayan iki tur daha (T60, T61)
function fullScene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Akşam düzeltme', admin });
  const run = (kind, payload = {}) => applyOp(s, admin, { kind, ...payload });
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Mavi Ordu' } }).data.faction;
  const T = [];
  for (let i = 0; i < LIMITS.forceLines + 2; i++) {
    T.push(run('unitType:create', { unitType: { name: `Tür ${i}`, category: i % 2 ? 'tank' : 'infantry' } }).data.unitType.id);
  }
  const forces = T.slice(0, LIMITS.forceLines).map((typeId) => ({ typeId, count: 10 }));
  const mk = (extra) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(), factionId: fa.id, forces, ...extra } }).data.item;
  return { s, run, T, mk };
}
const total = (list) => (list || []).reduce((n, x) => n + x.count, 0);

for (const [kind, field, word, wordEn, listTr, listEn] of [
  ['item:recover', 'recovering', 'yaralılar', 'the wounded', 'iyileşenler listesinde', 'recovering list'],
  ['item:repair', 'repairs', 'araçlar', 'the vehicles', 'onarım listesinde', 'repair list'],
]) {
  test(`SAVAS-4: ${kind} satir tavaninda sigmayan satiri listede birakir, count gercekten eklenen sayi`, () => {
    const { s, run, T, mk } = fullScene();
    // Hicbir satir sigmiyorsa iki dilli red, ikon degismez
    const a = mk({ title: 'Dolu', [field]: [{ typeId: T[60], count: 25 }] });
    const before = structuredClone(itemOf(s, a.id));
    assert.throws(() => run(kind, { id: a.id }),
      bilingual(new RegExp(`^Bu ikonun birlik listesi dolu \\(en çok 60 satır\\); ${word} birliğe dönemedi$`),
        new RegExp(`^This icon's unit list is full \\(at most 60 lines\\); ${wordEn} could not return$`)));
    assert.deepEqual(itemOf(s, a.id), before);
    // Karisik: listedeki tur doner, sigmayan tur listede kalir; count yalniz donen
    const b = mk({ title: 'Karışık', [field]: [{ typeId: T[60], count: 25 }, { typeId: T[0], count: 5 }, { typeId: T[61], count: 4 }] });
    const res = run(kind, { id: b.id });
    assert.equal(res.data.count, 5);
    assert.equal(res.data.left, 29);
    assert.equal('waiting' in res.data, false);
    const it = itemOf(s, b.id);
    assert.equal(it.forces.length, LIMITS.forceLines);
    assert.equal(it.forces[0].count, 15);
    assert.deepEqual(it[field], [{ typeId: T[60], count: 25 }, { typeId: T[61], count: 4 }]);
    assert.equal(total(it.forces) + total(it[field]), 600 + 34, 'hicbir sey kaybolmadi');
    assert.equal(res.data.warning, `29 ${field === 'repairs' ? 'araç' : 'yaralı'} birlik listesi dolu olduğu için (en çok 60 satır) ${listTr} kaldı`);
    assert.ok(res.data.warningEn.endsWith(`on the ${listEn} because the unit list is full (at most 60 lines)`), res.data.warningEn);
    // Bir satir bosalinca kalanlar doner
    run('item:update', { id: b.id, patch: { forces: it.forces.slice(1) } });
    const again = run(kind, { id: b.id });
    assert.equal(again.data.count, 25, 'yalniz sigan T60');
    assert.deepEqual(itemOf(s, b.id)[field], [{ typeId: T[61], count: 4 }]);
  });

  test(`SAVAS-4: ${kind} count forceCount kirpmasinda gercekten eklenen sayi; tavan yokken davranis ayni`, () => {
    const { s, run, T, mk } = fullScene();
    const it = mk({ title: 'Kalabalık', forces: [{ typeId: T[0], count: LIMITS.forceCount - 10 }], [field]: [{ typeId: T[0], count: 50 }, { typeId: T[1], count: 3 }] });
    const res = run(kind, { id: it.id });
    assert.equal(res.data.count, 13);
    assert.equal('left' in res.data, false);
    assert.equal('warning' in res.data, false);
    assert.deepEqual(itemOf(s, it.id).forces, [{ typeId: T[0], count: LIMITS.forceCount }, { typeId: T[1], count: 3 }]);
    assert.equal(field in itemOf(s, it.id), false);
  });
}
