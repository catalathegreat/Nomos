// Motor esdegerligi (docs/SPEC-v8.md 1): yeni motorun raporu 9 Kasim 2026 motor kopyasiyla (test/fixtures/engine-2026-11-09)
// karsilastirilir. Yeni denge anahtarlari kapali ve yeni ikon alanlari yokken rapor birebir aynidir. Bilerek degisen yerler
// asagida adiyla ve dar bicimde ayiklanir; her birinin kendi testi test/v8-motor.test.js'te.
// Kurgusal MUN kriz oyunu: kartlar rastgele oyun puanlaridir, gercek silah verisi yoktur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateBattle } from '../../shared/combat.js';
import { DEFAULT_BALANCE, BALANCE_LIMITS } from '../../shared/strike.js';
import { defaultScores } from '../../shared/units.js';
import { simulateBattle as oldSimulate } from '../fixtures/engine-2026-11-09/combat.js';
import { DEFAULT_BALANCE as OLD_BALANCE, BALANCE_LIMITS as OLD_LIMITS } from '../fixtures/engine-2026-11-09/strike.js';
import { UNIT_CATEGORIES as OLD_CATEGORIES, unitCategory } from '../fixtures/engine-2026-11-09/units.js';
import { scenarios } from '../yardimcilar/savas-senaryo.js';
import { narrow, overThreshold, checkThreshold, stripWithdrew, stripCasualties, stripRange, checkRangeNames, fairInput } from '../yardimcilar/savas-esdeger.js';

const N = 400;
// Senaryolar eski kategori listesiyle uretilir: yeni kategori eklense de (SPEC-v8 2. asama) iki motor ayni girdiyi alir
const list = () => scenarios(N, OLD_CATEGORIES);

// Yeni girdili (extended) kip: SPEC-v6 alanlari notr ya da rastgele. Yeni anahtarlar kapali (0) verilir
function withV6(input, i, random) {
  const out = structuredClone(input);
  let s = (i + 1) * 7919;
  const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  if (!random) {
    out.conditions = { time: 'day', weather: 'clear' };
    out.balance = { ...DEFAULT_BALANCE, cohesion: 0, veteranRule: 0 };
    for (const side of out.sides) for (const u of side.units) Object.assign(u, { fort: '', ammo: 100, cutOff: false, veterancy: 0 });
    return out;
  }
  out.conditions = { time: pick(['day', 'night']), weather: pick(['clear', 'rain', 'fog', 'storm']) };
  const balance = {};
  for (const [k, [lo, hi]] of Object.entries(OLD_LIMITS)) balance[k] = rnd() < 0.5 ? OLD_BALANCE[k] : lo + rnd() * (hi - lo);
  out.balance = { ...balance, cohesion: 0, veteranRule: 0 };
  for (const side of out.sides) {
    for (const u of side.units) {
      if (rnd() < 0.3) u.fort = pick(['trench', 'network']);
      if (rnd() < 0.3) u.ammo = Math.floor(rnd() * 101);
      if (rnd() < 0.2) u.cutOff = true;
      if (rnd() < 0.3) u.veterancy = Math.floor(rnd() * 4);
    }
  }
  return out;
}

// Bulgu 1 (radar avinda hedef carpani onbellegi): yalniz radar avinda, hedef ikonda yayici (radar, SAM) ve yayici olmayan satir
// birlikteyse ve vuran yanda hava atesi varsa sonuc degisebilir. Bu senaryolar birebir karsilastirmadan cikar; duzeltmenin
// kendisi test/v8-motor.test.js "bulgu 1" testinde
function seadMixed(input) {
  if (input.mode !== 'strike' || input.approach !== 'sead') return false;
  const cat = (typeId) => unitCategory((input.unitTypes.find((c) => c.id === typeId) || {}).category);
  const target = input.sides[1].units.find((u) => !u.role);
  const cats = target.lines.filter((l) => l.count > 0).map((l) => cat(l.typeId)).filter(Boolean);
  const emitter = (c) => c.fire === 'sensor' || c.key === 'sam';
  const air = input.sides[0].units.some((u) => u.lines.some((l) => (cat(l.typeId) || {}).fire === 'air'));
  return air && cats.some(emitter) && cats.some((c) => !emitter(c));
}

function compare(mode) {
  const out = { same: 0, sead: 0, threshold: 0, withdrew: 0, casualties: 0 };
  list().forEach((base, i) => {
    const input = fairInput(mode === 'plain' ? base : withV6(base, i, mode === 'random'), simulateBattle); // SPEC-v40 3
    const now = narrow(simulateBattle(structuredClone(input)));
    const old = narrow(oldSimulate(structuredClone(input)));
    out.withdrew += stripWithdrew(now, `${mode} senaryo ${i}`);
    out.casualties += stripCasualties(now, `${mode} senaryo ${i}`);
    // SPEC-v11 (analiz S-2, S-9): menzil notu yan basina tek; ayni sayida satiri anlatmali
    // inceleme M-11: yalniz sayi degil, hangi satirlarin menzil disinda kaldigi da ayni (eski liste 40 nota takilmadiysa)
    if (old.notes.length < 40) checkRangeNames(assert, now.notes, old.notes, `${mode} senaryo ${i}`);
    assert.equal(stripRange(now), stripRange(old), `${mode} senaryo ${i}: menzil disi satir sayisi`);
    if (seadMixed(input)) { out.sead += 1; return; }
    if (overThreshold(old)) {
      checkThreshold(now, old, `${mode} senaryo ${i}`);
      out.threshold += 1;
      return;
    }
    assert.deepEqual(now, old, `${mode} senaryo ${i}`);
    out.same += 1;
  });
  // Ayiklanan senaryo az kalmali: genis ayiklama karsilastirmayi bosaltmasin
  assert.ok(out.sead <= N * 0.05, `radar avi ayiklamasi: ${out.sead}`);
  assert.ok(out.threshold <= N * 0.05, `esik ayiklamasi: ${out.threshold}`);
  return out;
}

test('esdegerlik: yeni girdisiz 400 senaryo eski motorla birebir ayni', () => {
  const r = compare('plain');
  assert.equal(r.same + r.sead + r.threshold, N);
  assert.equal(r.withdrew, 0, 'yeni girdisiz rapor withdrew yazmaz');
  assert.equal(r.casualties, 0, 'yeni girdisiz rapor kayip turu yazmaz');
});

test('esdegerlik: notr SPEC-v6 girdili 400 senaryo eski motorla birebir ayni (yeni anahtarlar 0)', () => {
  const r = compare('neutral');
  assert.equal(r.same + r.sead + r.threshold, N);
  assert.ok(r.withdrew > 0, 'kirilan yan withdrew tasir');
  assert.ok(r.casualties > 0, 'yeni girdili rapor kayip turlerini yazar');
});

test('esdegerlik: rastgele SPEC-v6 girdili 400 senaryo eski motorla birebir ayni (yeni anahtarlar 0)', () => {
  const r = compare('random');
  assert.equal(r.same + r.sead + r.threshold, N);
});

test('esdegerlik: denge tablosunun eski anahtarlari ve sinirlari degismedi', () => {
  for (const [k, v] of Object.entries(OLD_BALANCE)) assert.equal(DEFAULT_BALANCE[k], v, k);
  for (const [k, v] of Object.entries(OLD_LIMITS)) assert.deepEqual(BALANCE_LIMITS[k], v, k);
});

// Bulgu 2: 400 senaryonun hicbiri animasyon kaydini kirpmaz (ikon sayisi az). Kirpan catismada degisen tek sey kirpilan atis
// kaydina (rest) eklenen guc duzeyi toplamidir (pw); uzaktan atis kaydinin ayri satiri test/v8-motor.test.js'te
test('esdegerlik: kirpilan atisli catismada yalniz rest.pw eklenir, gerisi eski motorla birebir', () => {
  const KM = 111.19;
  const card = (id, category) => ({ id, name: id, category, scores: defaultScores(category), multiplier: 1, rangeKm: category === 'artillery' ? 30 : null, targets: null });
  const unit = (itemId, km, spec, north = 0) => ({
    itemId, title: itemId, factionId: `f${itemId}`, lat: north / KM, lng: km / KM, lines: Object.entries(spec).map(([typeId, count]) => ({ typeId, count })),
  });
  const types = [card('art', 'artillery'), card('inf', 'infantry'), card('tank', 'tank')];
  const input = {
    sides: [
      { key: 'A', posture: 'defend', units: [unit('gun', 0, { art: 3, inf: 20 }), ...Array.from({ length: 20 }, (_, i) => unit(`a${i}`, 0, { tank: 60 }, 500 + i * 50))] },
      { key: 'B', posture: 'defend', units: [unit('city', 20, { inf: 300 }), ...Array.from({ length: 20 }, (_, i) => unit(`b${i}`, 1, { tank: 60 }, 500 + i * 50))] },
    ],
    unitTypes: types, rounds: 6, seed: 3, balance: {}, conditions: {},
  };
  const now = narrow(simulateBattle(structuredClone(input)));
  const old = narrow(oldSimulate(structuredClone(input)));
  stripCasualties(now, 'kirpan catisma');
  assert.equal(stripRange(now), stripRange(old), 'menzil disi satir sayisi (SPEC-v11: not yan basina tek)');
  let rest = 0;
  for (const round of now.replay.rounds) {
    for (const r of round.rest || []) {
      assert.ok(Number.isInteger(r.pw) && r.pw > 0);
      delete r.pw;
      rest += 1;
    }
  }
  assert.ok(rest > 0, 'catisma kirpar');
  assert.deepEqual(now, old);
});
