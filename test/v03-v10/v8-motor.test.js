// SPEC-v8 motor testleri (docs/SPEC-v8.md): gece denetimi hata duzeltmeleri 1-5, sonuc kategorileri, dayaniklilik (cohesion),
// sarsilma (shaken) ve deneyim kurali (veteranRule). Kurgusal MUN kriz oyunu: kartlar oyun dengesi icindir, gercek silah
// verisi yoktur. Motor ve yardimcilar gercektir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateBattle } from '../../shared/combat.js';
import { defaultScores } from '../../shared/units.js';

const KM = 111.19; // ekvatorda bir boylam derecesi
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const lines = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
const unit = (itemId, km, spec, extra = {}, north = 0) => ({
  itemId, title: itemId, factionId: `f${itemId}`, lat: north / KM, lng: km / KM, lines: lines(spec), ...extra,
});
const avg = (n, f) => { let s = 0; for (let i = 1; i <= n; i++) s += f(i); return s / n; };
const lineOf = (r, itemId, typeId) => r.sides.flatMap((s) => s.units).find((u) => u.itemId === itemId).lines.find((l) => l.typeId === typeId);

// ---------------------------------------------------------------- bulgu 1: radar avinda satir sirasi

test('bulgu 1: radar avinda hedef ikonun satir sirasi sonucu degistirmez (400 tohum ortalamasi)', () => {
  const types = [card('jet', 'fighter', {}, { rangeKm: 500 }), card('tank', 'tank'), card('rad', 'radar', {}, { rangeKm: 200 })];
  const run = (spec, seed, approach = 'sead') => simulateBattle({
    mode: 'strike', approach,
    sides: [{ key: 'A', posture: 'attack', units: [unit('a', 0, { jet: 20 })] }, { key: 'B', posture: 'defend', units: [unit('b', 100, spec)] }],
    unitTypes: types, rounds: 1, seed,
  });
  const lost = (spec, id, approach) => avg(400, (s) => lineOf(run(spec, s, approach), 'b', id).lost);
  const tankFirst = lost({ tank: 400, rad: 1 }, 'tank');
  const radFirst = lost({ rad: 1, tank: 400 }, 'tank');
  assert.ok(Math.abs(radFirst - tankFirst) <= 0.1 * Math.max(tankFirst, radFirst), `tank kaybi sira farki: ${tankFirst} / ${radFirst}`);
  // Radar her iki sirada da tam etki alir (yayici)
  const radA = lost({ tank: 400, rad: 1 }, 'rad');
  const radB = lost({ rad: 1, tank: 400 }, 'rad');
  assert.ok(Math.abs(radA - radB) <= 0.1, `radar kaybi: ${radA} / ${radB}`);
  // Uzaktan kipte zaten sira farki yoktu: degismedi
  const s1 = lost({ tank: 400, rad: 1 }, 'tank', 'standoff');
  const s2 = lost({ rad: 1, tank: 400 }, 'tank', 'standoff');
  assert.ok(Math.abs(s1 - s2) <= 0.1 * Math.max(s1, s2), `standoff: ${s1} / ${s2}`);
});

// ---------------------------------------------------------------- bulgu 2: sivil kayip animasyon kirpmasina bagli

test('bulgu 2: baska yerdeki catisma eklenince sehre dusen atesin sivil kaybi kirpmayla dusmez (varsayilan ve pay 0,5)', async () => {
  const { civilianEstimate } = await import('../../shared/civil.js');
  const { normalizeBattle } = await import('../../shared/schema.js');
  const types = [card('art', 'artillery', {}, { rangeKm: 30 }), card('inf', 'infantry'), card('tank', 'tank')];
  const places = [{ name: 'Testkent', lat: 0, lng: 20 / KM, pop: 500000 }];
  const run = (extraPairs, civilianVolume) => {
    const A = [unit('gun', 0, { art: 3, inf: 20 }), ...Array.from({ length: extraPairs }, (_, i) => unit(`a${i}`, 0, { tank: 60 }, {}, 500 + i * 50))];
    const B = [unit('city', 20, { inf: 300 }), ...Array.from({ length: extraPairs }, (_, i) => unit(`b${i}`, 1, { tank: 60 }, {}, 500 + i * 50))];
    const balance = { civilianVolume };
    const report = simulateBattle({ sides: [{ key: 'A', posture: 'defend', units: A }, { key: 'B', posture: 'defend', units: B }], unitTypes: types, rounds: 6, seed: 3, balance, conditions: {} });
    const items = [...A, ...B].map((u) => ({ id: u.itemId, geometry: { type: 'Point', coordinates: [u.lng, u.lat] }, forces: u.lines }));
    // Saklanan rapor da (normalizeBattle) ayni sonucu verir: pw alani korunur
    const civ = (r) => (civilianEstimate({ report: r, items, places, balance, unitTypes: types }).find((c) => c.itemId === 'city') || { casualties: 0 }).casualties;
    assert.equal(civ(normalizeBattle(report)), civ(report), 'saklanan rapor ayni sivil kaybi verir');
    return { civ: civ(report), clipped: report.replay.rounds.some((r) => (r.rest || []).some((x) => x.to === 'city')) };
  };
  for (const v of [0, 0.5]) {
    const base = run(0, v);
    assert.ok(base.civ > 0 && !base.clipped, `temel: ${JSON.stringify(base)}`);
    for (const k of [5, 20, 39]) {
      const got = run(k, v);
      assert.ok(Math.abs(got.civ - base.civ) <= 0.2 * base.civ, `pay ${v}, ek cift ${k}: ${got.civ} / ${base.civ}`);
      if (k >= 20) assert.ok(got.clipped, 'sehre giden atis kirpildi, rest olarak sayildi');
    }
  }
});

test('bulgu 2: uzaktan atan ucagin kirpilan atisi kaynak ikonla ayri kayit (from, far); sivil tahmin isabetsizligi uygular', async () => {
  const { civilianEstimate } = await import('../../shared/civil.js');
  const { normalizeBattle } = await import('../../shared/schema.js');
  const types = [card('bomb', 'bomber', { stealth: 0, accuracy: 0 }), card('inf', 'infantry', {}, { targets: { infantry: 0, vehicle: 0, air: 0, sea: 0 } })];
  // 60 vuran ikon, tek salvo: salvo basina 150 atis siniri 60 atisi kirpmaz; 3 salvoda 50 sinirinda 10 atis kirpilir
  const A = Array.from({ length: 60 }, (_, i) => unit(`a${i}`, 0, { bomb: 2 }, {}, i * 0.01));
  const r = simulateBattle({ mode: 'strike', approach: 'standoff', sides: [{ key: 'A', posture: 'attack', units: A }, { key: 'B', posture: 'defend', units: [unit('t', 100, { inf: 1000000 })] }], unitTypes: types, rounds: 3, seed: 5, balance: {}, conditions: {} });
  const rest = r.replay.rounds.flatMap((x) => x.rest || []);
  assert.ok(rest.length > 0, 'kirpilan atis var');
  for (const x of rest) {
    assert.equal(x.fx, 'strike');
    assert.ok(typeof x.from === 'string' && x.far > 0 && Number.isInteger(x.pw), JSON.stringify(x));
  }
  assert.deepEqual(normalizeBattle(r).replay.rounds.flatMap((x) => x.rest || []), rest, 'saklanan rapor from, far, pw korur');
  // Elle kurulmus kayit: ayni ates far ile isabetsiz ucaktan geldiginde daha cok sivil vurur; pw tasimayan eski kayit pay 0'da sayilmaz
  const items = [{ id: 'a', geometry: { type: 'Point', coordinates: [0, 0] }, forces: [{ typeId: 'bomb', count: 2 }] }, { id: 't', geometry: { type: 'Point', coordinates: [0, 0] } }];
  const places = [{ name: 'Testkent', lat: 0, lng: 0, pop: 500000 }];
  const est = (row, balance = {}) => civilianEstimate({
    report: { mode: 'strike', sides: [{ key: 'A', units: [{ itemId: 'a' }] }, { key: 'B', units: [{ itemId: 't' }] }], replay: { rounds: [{ shots: [], rest: [row] }] } },
    items, places, balance, unitTypes: types,
  }).reduce((n, c) => n + c.casualties, 0);
  const near = est({ to: 't', fx: 'strike', dmg: 40, pw: 20 });
  const far = est({ to: 't', fx: 'strike', from: 'a', far: 40, dmg: 40, pw: 20 });
  assert.ok(near > 0 && far > near, `${far} > ${near}`);
  assert.equal(est({ to: 't', fx: 'strike', dmg: 40 }), 0, 'eski kayit, pay 0');
  assert.ok(est({ to: 't', fx: 'strike', dmg: 40 }, { civilianVolume: 1 }) > 0, 'eski kayit, pay 1: eski kural');
});

// ---------------------------------------------------------------- bulgu 3: kirilmayan yanin tablosu esigin ustunde

// Rastgele kucuk catismalar (gece denetimi p2 betigi): iki ikon, 1-3 satir, 1-20 tur
function smallBattles(n, extra = () => ({})) {
  const types = [card('inf', 'infantry'), card('tank', 'tank'), card('ifv', 'ifv'), card('art', 'artillery'), card('mg', 'machine_gun')];
  let seed = 12345;
  const r = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = (a) => a[Math.floor(r() * a.length)];
  const out = [];
  for (let i = 0; i < n; i++) {
    const spec = () => { const s = {}; const k = 1 + Math.floor(r() * 3); for (let j = 0; j < k; j++) s[pick(['inf', 'tank', 'ifv', 'mg'])] = 1 + Math.floor(r() * (r() < 0.5 ? 4 : 60)); return s; };
    out.push({
      sides: [{ key: 'A', posture: pick(['attack', 'defend', 'dug_in']), units: [unit('a', 0, spec())] },
        { key: 'B', posture: pick(['attack', 'defend', 'dug_in']), units: [unit('b', 1, spec())] }],
      unitTypes: types, rounds: 1 + Math.floor(r() * 20), seed: i, ...extra(i),
    });
  }
  return out;
}

test('bulgu 3: kirilmayan ve yok edilmeyen yanin tablosu kirilma esiginin ustunde gorunmez; kirilan yan altinda gorunmez', () => {
  let over = 0;
  let under = 0;
  for (const input of smallBattles(4000)) {
    const rep = simulateBattle(input);
    for (const s of rep.sides) {
      if (!s.broken && !s.wiped && s.lossPct > 60) over += 1;
      if (s.broken && s.lossPct < 60) under += 1;
    }
  }
  assert.equal(over, 0, 'kirilmayan yan %60 ustu');
  assert.equal(under, 0, 'kirilan yan %60 alti');
});

// ---------------------------------------------------------------- bulgu 4-5: siper ve yukseklik notlari

test('bulgu 4: siper notu yalniz siperin isledigi ikona; arazi atesi gercekten alinan dusmandan okunur', () => {
  const types = [card('inf', 'infantry'), card('art', 'artillery', {}, { rangeKm: 30 }), card('tank', 'tank')];
  // b2 200 km uzakta, kentsel arazide, hic ates almaz: siper notu yok
  const t = {
    'a|b1': { available: true, distanceKm: 2, elevA: 0, elevB: 0, losClear: true, ruggedA: 0, ruggedB: 0 },
    'a|b2': { available: true, distanceKm: 200, elevA: 0, elevB: 0, losClear: true, ruggedA: 0, ruggedB: 0.2, urbanB: true },
  };
  const r = simulateBattle({
    sides: [{ key: 'A', posture: 'attack', units: [unit('a', 0, { inf: 100 })] },
      { key: 'B', posture: 'defend', units: [unit('b1', 2, { inf: 100 }), unit('b2', 200, { inf: 100 })] }],
    unitTypes: types, rounds: 6, seed: 1, terrain: t,
  });
  assert.equal(lineOf(r, 'b2', 'inf').lost, 0);
  assert.ok(!r.notes.some((n) => n.tr.startsWith('Siper: b2')), r.notes.map((n) => n.tr).join(' | '));
  // A'nin ilk ikonu (far) menzil disinda, kayitta b kentsel gorunuyor; ates eden near'in kaydinda b acikta: not yok
  const t2 = {
    'far|b': { available: true, distanceKm: 300, elevA: 0, elevB: 0, losClear: true, ruggedA: 0, ruggedB: 0.5, urbanB: true },
    'near|b': { available: true, distanceKm: 2, elevA: 0, elevB: 0, losClear: true, ruggedA: 0, ruggedB: 0 },
  };
  const r2 = simulateBattle({
    sides: [{ key: 'A', posture: 'attack', units: [unit('far', 300, { inf: 10 }), unit('near', 2, { inf: 100 })] },
      { key: 'B', posture: 'defend', units: [unit('b', 0, { inf: 100 })] }],
    unitTypes: types, rounds: 3, seed: 1, terrain: t2,
  });
  assert.ok(!r2.notes.some((n) => n.tr.startsWith('Siper: b')), r2.notes.map((n) => n.tr).join(' | '));
  // Tersi: ilk ikonun kaydi acik, ates eden ikonun kaydinda b kentsel: not var
  const t3 = { 'far|b': t2['near|b'], 'near|b': { ...t2['far|b'], distanceKm: 2 } };
  const r3 = simulateBattle({
    sides: [{ key: 'A', posture: 'attack', units: [unit('far', 300, { inf: 10 }), unit('near', 2, { inf: 100 })] },
      { key: 'B', posture: 'defend', units: [unit('b', 0, { inf: 100 })] }],
    unitTypes: types, rounds: 3, seed: 1, terrain: { ...t3, 'far|b': { ...t3['far|b'], distanceKm: 300 } },
  });
  const cover = r3.notes.find((n) => n.tr.startsWith('Siper: b'));
  assert.ok(cover && cover.tr.includes('%35') && cover.en.includes('35%'), r3.notes.map((n) => n.tr).join(' | '));
});

test('bulgu 5: yukseklik notu yalniz dogrudan ateşin yonune; yalniz alcaktaki ates ettiyse onun cezasi yazilir', () => {
  const types = [card('art', 'artillery', {}, { rangeKm: 30 }), card('tank', 'tank')];
  const t = { 'hi|lo': { available: true, distanceKm: 5, elevA: 600, elevB: 0, slopeDeg: 7, losClear: true, ruggedA: 0, ruggedB: 0 } };
  const fight = (spec) => simulateBattle({
    sides: [{ key: 'A', posture: 'defend', units: [unit('hi', 0, spec)] }, { key: 'B', posture: 'attack', units: [unit('lo', 5, { tank: 10 })] }],
    unitTypes: types, rounds: 3, seed: 1, terrain: t,
  });
  // Yuksekteki yalniz topcu: dogrudan atisi yok
  const onlyArt = fight({ art: 10 }).notes.filter((n) => n.tr.startsWith('Yükseklik'));
  assert.equal(onlyArt.length, 1, JSON.stringify(onlyArt));
  assert.ok(!onlyArt[0].tr.includes('+%'), onlyArt[0].tr);
  assert.ok(onlyArt[0].tr.includes('lo') && onlyArt[0].tr.includes('aşağıda') && onlyArt[0].tr.includes('-%25'), onlyArt[0].tr);
  assert.ok(onlyArt[0].en.startsWith('Low ground: lo') && onlyArt[0].en.includes('-25%'), onlyArt[0].en);
  // Yuksekteki tank ates ediyor: bugunku metin
  const tanks = fight({ tank: 10 }).notes.filter((n) => n.tr.startsWith('Yükseklik'));
  assert.equal(tanks.length, 1);
  assert.ok(tanks[0].tr.startsWith('Yükseklik avantajı: hi') && tanks[0].tr.includes('+%25'), tanks[0].tr);
});

// ---------------------------------------------------------------- sonuc kategorileri (KARARLAR savas 6)

test('sonuc kategorisi: yedi kategori ve vurus; eski bicim rapor (outcome yok) ayni kuralla turetilir', async () => {
  const { outcomeOf, OUTCOMES, OUTCOME_LABELS } = await import('../../shared/combat.js');
  const side = (key, lossPct, { broken = false, wiped = false, lost = 1 } = {}) => ({ key, lossPct, broken, wiped, units: [{ itemId: key, lines: [{ typeId: 'x', before: 10, after: 10 - lost, lost }] }] });
  const rep = (a, b, winner = 'draw', extra = {}) => ({ sides: [a, b], summary: { winner, text: '', textEn: '' }, ...extra });
  assert.equal(outcomeOf(rep(side('A', 0, { lost: 0 }), side('B', 0, { lost: 0 }))), 'none');
  assert.equal(outcomeOf(rep(side('A', 70, { broken: true }), side('B', 100, { wiped: true }), 'draw')), 'mutual');
  assert.equal(outcomeOf(rep(side('A', 24), side('B', 65, { broken: true }), 'A')), 'decisive');
  assert.equal(outcomeOf(rep(side('A', 25), side('B', 65, { broken: true }), 'A')), 'costly');
  assert.equal(outcomeOf(rep(side('A', 100, { wiped: true }), side('B', 40), 'B')), 'costly');
  assert.equal(outcomeOf(rep(side('A', 10), side('B', 30), 'A')), 'edge');
  assert.equal(outcomeOf(rep(side('A', 19), side('B', 15), 'draw')), 'stalemate');
  assert.equal(outcomeOf(rep(side('A', 20), side('B', 18), 'draw')), 'attrition');
  assert.equal(outcomeOf(rep(side('A', 0), side('B', 40), 'draw', { mode: 'strike' })), 'strike');
  assert.equal(outcomeOf(null), null);
  assert.equal(outcomeOf({ sides: [] }), null);
  for (const k of OUTCOMES) assert.ok(OUTCOME_LABELS[k] && OUTCOME_LABELS[k].tr && OUTCOME_LABELS[k].en, k);
});

test('sonuc kategorisi: her raporda summary.outcome yazilir ve outcomeOf ile ayni; metin ve kazanan degismez', async () => {
  const { outcomeOf } = await import('../../shared/combat.js');
  const { scenarios } = await import('../yardimcilar/savas-senaryo.js');
  const seen = new Set();
  for (const input of scenarios(400)) {
    const r = simulateBattle(input);
    const { outcome, ...rest } = r.summary;
    assert.deepEqual(Object.keys(rest), ['winner', 'text', 'textEn']);
    const old = structuredClone(r);
    delete old.summary.outcome;
    assert.equal(outcome, outcomeOf(old));
    seen.add(outcome);
  }
  for (const k of ['strike', 'none', 'decisive', 'edge']) assert.ok(seen.has(k), `${k} gorulmedi: ${[...seen]}`);
});

// ---------------------------------------------------------------- dayaniklilik (cohesion, KARARLAR savas 7)

const morTypes = (m) => [card('inf', 'infantry', { morale: m }), card('tank', 'tank'), card('dummy', 'infantry', {}, { targets: { infantry: 0, vehicle: 0, air: 0, sea: 0 } })];
const clash = (balance, { morale = 50, posture = 'defend', extraB = {}, rounds = 10, seed = 2, tanks = 50 } = {}) => simulateBattle({
  sides: [{ key: 'A', posture: 'attack', units: [unit('a', 0, { tank: tanks })] }, { key: 'B', posture, units: [unit('b', 2, { inf: 300 }, extraB)] }],
  unitTypes: morTypes(morale), rounds, seed, balance, conditions: {},
});

test('dayaniklilik: cohesion 0 ya da anahtarsiz denge bugunku %60; breakPct ve not yazilmaz', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const a = clash({}, { seed });
    const b = clash({ cohesion: 0 }, { seed });
    assert.deepEqual(a, b);
    assert.ok(a.sides.every((s) => !('breakPct' in s)));
    assert.ok(!a.notes.some((n) => n.tr.startsWith('Dayanıklılık')));
  }
});

test('dayaniklilik: cohesion 1 iken yuksek moral gec, dusuk moral erken kirilir; esik notu ve breakPct iki dilli', () => {
  const hi = clash({ cohesion: 1 }, { morale: 90 });
  const lo = clash({ cohesion: 1 }, { morale: 10 });
  assert.ok(hi.sides[1].breakPct > 60 && lo.sides[1].breakPct < 60, `${hi.sides[1].breakPct} / ${lo.sides[1].breakPct}`);
  const note = hi.notes.find((n) => n.tr.startsWith('Dayanıklılık: b '));
  assert.ok(note && note.tr.includes(`%${hi.sides[1].breakPct}`) && note.en.includes(`breaks at ${hi.sides[1].breakPct}% losses`), JSON.stringify(hi.notes));
  // Ayni tohumlarda moral 90 yan cohesion acikken daha gec kirilir
  let later = 0;
  let total0 = 0;
  let total1 = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const r0 = clash({ cohesion: 0 }, { morale: 90, seed, rounds: 20 }).sides[1];
    const r1 = clash({ cohesion: 1 }, { morale: 90, seed, rounds: 20 }).sides[1];
    total0 += r0.broken ? r0.lossPct : 100;
    total1 += r1.broken ? r1.lossPct : 100;
    if (!r1.broken || (r0.broken && r1.lossPct > r0.lossPct)) later += 1;
  }
  assert.ok(total1 > total0 && later >= 30, `${total0} / ${total1} / ${later}`);
});

test('dayaniklilik: esik 0,35-0,85 arasinda kalir (mevzide + savunma agi + Elit; ikmal kesik + taarruz + moral 0 + sarsilmis)', () => {
  const best = clash({ cohesion: 2 }, { morale: 100, posture: 'dug_in', extraB: { fort: 'network', veterancy: 3 } });
  assert.equal(best.sides[1].breakPct, 85);
  const worst = clash({ cohesion: 2 }, { morale: 0, posture: 'attack', extraB: { cutOff: true, shaken: true } });
  assert.equal(worst.sides[1].breakPct, 35);
  // Uzaktan vurusta kirilma yok: breakPct yazilmaz
  const types = [card('art', 'artillery', {}, { rangeKm: 30 }), card('inf', 'infantry')];
  const s = simulateBattle({ mode: 'strike', sides: [{ key: 'A', posture: 'attack', units: [unit('g', 0, { art: 10 })] }, { key: 'B', posture: 'defend', units: [unit('t', 20, { inf: 200 })] }], unitTypes: types, rounds: 1, seed: 1, balance: { cohesion: 2 }, conditions: {} });
  assert.ok(s.sides.every((x) => !('breakPct' in x)));
});

test('dayaniklilik: tablo esigi gosterir (kirilan yan esigin altinda, kirilmayan ustunde gorunmez)', () => {
  let broken = 0;
  for (const input of smallBattles(1500, (i) => ({ balance: { cohesion: [0.5, 1, 2][i % 3] }, conditions: {} }))) {
    const rep = simulateBattle(input);
    for (const s of rep.sides) {
      assert.ok(Number.isFinite(s.breakPct), 'breakPct yazilir');
      if (s.broken) { broken += 1; assert.ok(s.lossPct >= s.breakPct, `kirilan ${s.lossPct} < ${s.breakPct}`); }
      if (!s.broken && !s.wiped) assert.ok(s.lossPct <= s.breakPct, `kirilmayan ${s.lossPct} > ${s.breakPct}`);
    }
  }
  assert.ok(broken > 100, `kirilan yan: ${broken}`);
});

// ---------------------------------------------------------------- sarsilma (shaken, KARARLAR savas 8)

test('sarsilma: sarsilmis ikonun atesi %10 az; not iki dilli; esige -0,08 x cohesion', () => {
  const types = [card('inf', 'infantry'), card('dummy', 'infantry', {}, { targets: { infantry: 0, vehicle: 0, air: 0, sea: 0 } })];
  const hit = (extra) => simulateBattle({
    sides: [{ key: 'A', posture: 'attack', units: [unit('a', 0, { inf: 10000 }, extra)] }, { key: 'B', posture: 'defend', units: [unit('b', 1, { dummy: 1000000 })] }],
    unitTypes: types, rounds: 1, seed: 7, balance: {}, conditions: {},
  });
  const base = hit({});
  const shaken = hit({ shaken: true });
  const ratio = shaken.sides[1].units[0].lines[0].lost / base.sides[1].units[0].lines[0].lost;
  assert.ok(Math.abs(ratio - 0.9) < 0.005, `oran ${ratio}`);
  const note = shaken.notes.find((n) => n.tr.startsWith('Sarsılmış: a'));
  assert.ok(note && note.tr.includes('%10') && note.en.startsWith('Shaken: a') && note.en.includes('10%'), JSON.stringify(shaken.notes));
  assert.ok(!base.notes.some((n) => n.tr.startsWith('Sarsılmış')));
  const b0 = clash({ cohesion: 1 }).sides[1].breakPct;
  const b1 = clash({ cohesion: 1 }, { extraB: { shaken: true } }).sides[1].breakPct;
  assert.equal(b0 - b1, 8);
});

test('sarsilma: kirilan yanin catisan birimi withdrew, yani kirilmayan sarsilmis birim recovered; yeni girdisiz raporda yok', () => {
  const r = clash({}, { seed: 2 });
  assert.ok(r.sides[1].broken, 'B kirilir');
  assert.equal(r.sides[1].units[0].withdrew, true);
  assert.ok(!('withdrew' in r.sides[0].units[0]), 'kazanan cekilmez');
  const plain = simulateBattle({
    sides: [{ key: 'A', posture: 'attack', units: [unit('a', 0, { tank: 50 })] }, { key: 'B', posture: 'defend', units: [unit('b', 2, { inf: 300 })] }],
    unitTypes: morTypes(50), rounds: 10, seed: 2,
  });
  assert.ok(plain.sides[1].broken && !('withdrew' in plain.sides[1].units[0]), 'yeni girdisiz rapor withdrew yazmaz');
  // Sarsilmis kazanan toparlanir; sarsilmis kaybeden yine cekilir, toparlanmaz
  const s = simulateBattle({
    sides: [{ key: 'A', posture: 'attack', units: [unit('a', 0, { tank: 50 }, { shaken: true })] }, { key: 'B', posture: 'defend', units: [unit('b', 2, { inf: 300 }, { shaken: true })] }],
    unitTypes: morTypes(50), rounds: 10, seed: 2,
  });
  assert.ok(s.sides[1].broken);
  assert.equal(s.sides[0].units[0].recovered, true);
  assert.ok(!('recovered' in s.sides[1].units[0]) && s.sides[1].units[0].withdrew === true);
  // Catismaya girmeyen sarsilmis ikon toparlanmaz
  const idle = simulateBattle({
    sides: [{ key: 'A', posture: 'attack', units: [unit('a', 0, { tank: 50 }), unit('far', 900, { inf: 10 }, { shaken: true })] }, { key: 'B', posture: 'defend', units: [unit('b', 2, { inf: 300 })] }],
    unitTypes: morTypes(50), rounds: 3, seed: 2,
  });
  assert.ok(!('recovered' in idle.sides[0].units[1]));
});

// ---------------------------------------------------------------- deneyim kurali (veteranRule, KARARLAR savas 9)

test('deneyim kurali: 0 bugunku; 1 iken risksiz vurus ve kirilan yan deneyim kazanmaz, ates alan kazanir', () => {
  const types = [card('art', 'artillery', {}, { rangeKm: 30 }), card('inf', 'infantry'), card('tank', 'tank'), card('jet', 'fighter', { stealth: 0 }), card('sam', 'sam', { detection: 100 })];
  const strike = (veteranRule) => simulateBattle({ mode: 'strike', sides: [{ key: 'A', posture: 'attack', units: [unit('gun', 0, { art: 10 })] }, { key: 'B', posture: 'defend', units: [unit('t', 20, { inf: 200 })] }],
    unitTypes: types, rounds: 1, seed: 1, balance: { veteranRule }, conditions: {} });
  assert.equal(strike(0).sides[0].units[0].veteranGain, true, 'bugunku: risksiz vurus kazanir');
  assert.ok(!('veteranGain' in strike(1).sides[0].units[0]), 'kural 1: ates almadan kazanilmaz');
  // Hava savunmasi atesi alan ucak kazanir
  const air = (veteranRule) => simulateBattle({ mode: 'strike', approach: 'close', sides: [{ key: 'A', posture: 'attack', units: [unit('jets', 0, { jet: 40 })] },
    { key: 'B', posture: 'defend', units: [unit('t', 60, { inf: 200 }), unit('ad', 50, { sam: 4 }, { role: 'screen' })] }],
  unitTypes: types, rounds: 1, seed: 3, balance: { veteranRule }, conditions: {} });
  const jets = air(1).sides[0].units[0];
  assert.ok(jets.lines[0].lost > 0, 'ucak ates aldi');
  assert.equal(jets.veteranGain, true, 'ates alan ucak kazanir');
  const fight = (veteranRule) => simulateBattle({
    sides: [{ key: 'A', posture: 'attack', units: [unit('a', 0, { tank: 50 })] }, { key: 'B', posture: 'defend', units: [unit('b', 2, { inf: 300 })] }],
    unitTypes: types, rounds: 10, seed: 2, balance: { veteranRule }, conditions: {},
  });
  const f0 = fight(0);
  const f1 = fight(1);
  assert.ok(f0.sides[1].broken);
  assert.equal(f0.sides[1].units[0].veteranGain, true, 'bugunku: kirilan yan da kazanir');
  assert.ok(!('veteranGain' in f1.sides[1].units[0]), 'kural 1: kirilan yan kazanmaz');
  assert.equal(f1.sides[0].units[0].veteranGain, true, 'kural 1: ates alip kazanan kazanir');
});
