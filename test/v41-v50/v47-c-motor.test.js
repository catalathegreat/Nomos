// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar soyut oyun puanidir. SPEC-v47 C3 ve C4: karistirma ve
// tank zirhi yuksek puanda da ise yarar; kamikaze dalgasi kac ikona bolunurse bolunsun ayni sonucu verir. Iki kural da "Gerçekçi savaş"
// (realWar) aciktaki yeni hesaba girer; kapaliyken eski motorla bayt bayt aynidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateBattle } from '../../shared/combat.js';
import { armorFactor, detectionChance } from '../../shared/combat-factors.js';
import { ARMOR_BITE, bestChance, jamLeak, launchWaves, netChance, realArmorFactor } from '../../shared/combat-real.js';
import { scanReport } from '../../shared/intel.js';
import { UNIT_CATEGORIES, defaultScores } from '../../shared/units.js';
import { NEW_SESSION_BALANCE } from '../../shared/schema.js';

const card = (id, category, scores = {}) => ({ id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1 });
const TYPES = UNIT_CATEGORIES.map((c) => card(c.key, c.key));
const unit = (itemId, rows, km = 0) => ({
  itemId, title: itemId, factionId: itemId[0] === 'a' ? 'A' : 'B', lat: 40 + km / 111.19, lng: 30, lines: Object.entries(rows).map(([typeId, count]) => ({ typeId, count })),
});
const fight = (a, b, { types = [], pa = 'attack', pb = 'defend', rounds = 6, seed = 1, mode = null, balance = {} } = {}) => simulateBattle({
  sides: [{ key: 'A', posture: pa, units: a }, { key: 'B', posture: pb, units: b }], unitTypes: [...TYPES, ...types], factions: [], terrain: {}, rounds, seed,
  conditions: { time: 'day', weather: 'clear' }, balance: { ...NEW_SESSION_BALANCE, ...balance }, ...(mode ? { mode, approach: 'standoff' } : {}),
});
const lost = (r, i, type) => r.sides[i].units.reduce((n, u) => n + u.lines.reduce((m, l) => m + (l.typeId === type ? l.lost : 0), 0), 0);
const mean = (n, f) => { let x = 0; for (let s = 1; s <= n; s++) x += f(s * 7919); return x / n; };
const OLD = { realWar: 0 };

test('C3: karistirma puani 50 ile 100 arasinda da is gorur, kazanci azalarak artar; eski kuralda 50 ustu fark etmez', () => {
  const planes = (jam, balance = {}) => mean(40, (seed) => lost(fight([unit('a', { fighter: 60, x: 2 })], [unit('b', { sam: 8, radar: 2, infantry: 500 }, 5)],
    { types: [card('x', 'ew', { jamming: jam })], seed, pa: 'defend', balance }), 0, 'fighter'));
  const [at50, at75, at100] = [50, 75, 100].map((j) => planes(j));
  assert.ok(at50 > at75 && at75 > at100, `dusen ucak 50: ${at50}, 75: ${at75}, 100: ${at100}`);
  assert.ok(at50 - at75 > at75 - at100, 'azalan getiri');
  assert.ok(planes(0) > at50);
  assert.equal(planes(50, OLD), planes(100, OLD), 'olcum eski kusuru goruyor');
  // gorme sansi: puan arttikca hic artmaz, adimlar kuculur; karistirma yoksa eski tablo
  const see = (jam, stealth = 50, detection = 50) => netChance(stealth, { detection, jam }, true);
  for (const [st, d] of [[50, 50], [50, 80], [30, 60], [90, 85]]) for (let j = 0; j < 100; j += 5) assert.ok(see(j, st, d) >= see(j + 5, st, d), `${st}/${d} ${j}`);
  assert.equal(see(0), detectionChance(0));
  assert.ok(see(50) - see(60) > see(60) - see(70) && see(60) - see(70) > see(90) - see(100));
  assert.equal(see(100), detectionChance(50 - 20), '100 puanda sizan pay kalmaz');
  assert.equal(jamLeak(100), 0);
  assert.equal(bestChance(50, [], true), 0, 'ag sensoru yok');
});

test('C3: istihbarat taramasi karistirmayi catisma motoruyla ayni okur', () => {
  const types = [card('rad', 'radar', { detection: 60 }), card('jet', 'fighter', { stealth: 60 }), ...[50, 80, 100].map((j) => card(`ew${j}`, 'ew', { jamming: j }))];
  const icon = (id, factionId, lng, typeId) => ({ id, type: 'marker', factionId, geometry: { type: 'Point', coordinates: [lng, 40] }, forces: [{ typeId, count: 2 }] });
  const scan = (j, realWar) => scanReport({ items: [icon('r', 'f1', 30, 'rad'), icon('jets', 'f2', 30.5, 'jet'), icon('e', 'f2', 30.3, `ew${j}`)], unitTypes: types, factions: [{ id: 'f1' }, { id: 'f2' }],
    relations: { 'f1|f2': 'hostile' }, balance: { realWar }, options: { jamming: true } });
  const hit = (r) => r.detections.find((d) => d.factionId === 'f1' && d.itemId === 'jets');
  for (const j of [50, 80]) assert.equal(hit(scan(j, 1)).chance, Math.round(netChance(60, { detection: 60, jam: j }, true) * 100) / 100);
  for (const [j, realWar] of [[100, 1], [50, 0]]) {
    assert.equal(hit(scan(j, realWar)), undefined);
    assert.equal(scan(j, realWar).misses.find((m) => m.itemId === 'jets').reason, 'jammed');
  }
});

test('C3: tank zirhi 50 ile 80 arasinda da is gorur, kazanci azalarak artar; eski kuralda fark kucuktu', () => {
  const tanks = (armor, balance = {}) => mean(60, (seed) => lost(fight([unit('a', { x: 100 })], [unit('b', { tank: 100 }, 1)], { types: [card('x', 'tank', { armor })], seed, pa: 'defend', pb: 'attack', balance }), 0, 'x'));
  const [z50, z80, z100] = [50, 80, 100].map((a) => tanks(a));
  assert.ok(z80 < z50 * 0.8, `kayip 50: ${z50}, 80: ${z80}`);
  assert.ok(z100 < z80);
  assert.ok(tanks(80, OLD) > tanks(50, OLD) * 0.85, 'olcum eski kusuru goruyor');
  const pen = 85;
  assert.equal(realArmorFactor(pen, 50), armorFactor(pen, 50), 'hazir kartlarin savasi (zirh 50) oynamaz');
  const cut = (a) => realArmorFactor(pen, a) - realArmorFactor(pen, a + 10);
  for (let a = 50; a < 90; a += 10) assert.ok(cut(a) > cut(a + 10) && cut(a) > 0, `zirh ${a}`);
  for (let a = 0; a <= 100; a++) for (const p of [5, 35, 60, 85, 110]) {
    assert.ok(realArmorFactor(p, a) <= armorFactor(p, a) + 1e-12, 'yeni kural ek direnctir, zayiflatmaz');
    if (a <= p * ARMOR_BITE) assert.equal(realArmorFactor(p, a), armorFactor(p, a));
  }
});

test('C4: 20, 60 ve 200 kamikazeyi tek, on ya da yirmi ikonla yollamak ayni sonucu verir (catisma ve vurus)', () => {
  const run = (total, n, o) => {
    const r = fight(Array.from({ length: n }, (_, i) => unit(`a${i}`, { loitering_munition: total / n })), [unit('b', { tank: 50, aa_gun: 4 }, 20)], o);
    const k = r.kamikaze.reduce((s, x) => ({ sent: s.sent + x.sent, downed: s.downed + x.downed, jammed: s.jammed + x.jammed, hit: s.hit + x.hit }), { sent: 0, downed: 0, jammed: 0, hit: 0 });
    for (const x of r.kamikaze) assert.ok(x.downed >= 0 && x.hit >= 0 && x.downed + x.jammed + x.hit === x.sent, JSON.stringify(x));
    return { tank: lost(r, 1, 'tank'), ...k };
  };
  const near = (a, b, what) => assert.ok(Math.abs(a - b) <= Math.max(1, 0.05 * b), `${what}: ${a} / ${b}`);
  for (const [name, o] of [['catisma', {}], ['uzun catisma', { rounds: 12 }], ['tek salvo', { mode: 'strike', rounds: 1 }], ['uc salvo', { mode: 'strike', rounds: 3 }]]) {
    for (const total of [20, 60, 200]) {
      const tank = (n, balance = {}) => mean(12, (seed) => run(total, n, { ...o, seed, balance }).tank);
      const one = run(total, 1, o);
      for (const n of [10, 20]) {
        const many = run(total, n, o);
        near(tank(n), tank(1), `${name}, ${total} IHA, ${n} ikon, tank kaybi`);
        for (const k of ['sent', 'downed', 'hit']) near(many[k], one[k], `${name}, ${total} IHA, ${n} ikon, ${k}`);
      }
    }
  }
  const was = (n) => mean(12, (seed) => run(20, n, { seed, balance: OLD }).tank);
  assert.ok(was(20) > was(1) * 2, 'olcum eski kusuru goruyor');
});

test('C4: yerde vurulan muhimmatin kesri ikon basina bosa gitmez: yakindaki cephede de bolmek ayni sayida muhimmat yollar', () => {
  // Kol C sinamasi: her ikonun kalan kesri asagi yuvarlaniyordu; 20 ikonda 60 IHA'nin 31'i yerine 24'u kalkiyordu
  const run = (total, n, rounds, seed) => {
    const r = fight([...Array.from({ length: n }, (_, i) => unit(`a${i}`, { loitering_munition: total / n })), unit('ax', { infantry: 2000 })], [unit('b', { infantry: 1000, radar: 2 }, 3), unit('b2', { tank: 30, infantry: 500 }, 7)], { rounds, seed });
    const lines = r.sides[0].units.flatMap((u) => u.lines).filter((l) => l.typeId === 'loitering_munition');
    for (const l of lines) assert.ok((l.spent || 0) <= l.lost && l.lost <= l.before, JSON.stringify(l));
    return r.kamikaze.reduce((m, x) => m + x.sent, 0);
  };
  for (const total of [20, 60, 200]) for (const rounds of [3, 6, 12]) for (const n of [2, 10, 20]) for (const seed of [1, 77]) {
    const [one, many] = [run(total, 1, rounds, seed), run(total, n, rounds, seed)];
    assert.ok(Math.abs(many - one) <= Math.max(2, 0.05 * one), `${total} IHA, ${rounds} adim, ${n} ikon: ${many} / ${one}`);
  }
});

test('C4: adimin muhimmati yan basina bir kez yuvarlanir; tek ikonda eski kuralla ayni, yollanan elde olani asmaz', () => {
  const side = {};
  const plans = (list) => list.map(([count, want]) => ({ k: { count, side }, want }));
  const wave = (list, real) => { const p = plans(list); launchWaves(p, real); return p.map((x) => x.wave); };
  assert.deepEqual(wave([[200, 200 / 6]], true), wave([[200, 200 / 6]], false));
  const ten = wave(Array.from({ length: 10 }, () => [20, 20 / 6]), true);
  assert.equal(ten.reduce((a, b) => a + b, 0), 34);
  assert.ok(Math.max(...ten) - Math.min(...ten) <= 1);
  assert.equal(wave(Array.from({ length: 10 }, () => [20, 20 / 6]), false).reduce((a, b) => a + b, 0), 40);
  assert.deepEqual(wave([[1, 1], [0.4, 0.4], [3, 3]], true), [1, 0, 3]);
  const left = plans(Array.from({ length: 10 }, () => [0.9, 0.9]));
  launchWaves(left, true);
  assert.equal(left.reduce((n, p) => n + p.wave, 0), 9, 'on ikonun 0,9 muhimmati dokuz muhimmattir');
  assert.ok(Math.abs(left.reduce((n, p) => n + p.take, 0) - 9) < 1e-9 && left.every((p) => p.take <= p.k.count + 1e-9), 'harcanan sayidan duser');
});
