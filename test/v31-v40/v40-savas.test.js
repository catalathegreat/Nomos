// Nomos: kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi. SPEC-v40 bolum 3: hava savunmasi roket ve fuzeyi onler (U1),
// sivil kayip ikon sayisina bagli degildir ve yeni komitede ates gucuyle buyur (U10), tesis hasari ikon sayisina bagli degildir.
// Kartlar soyut oyun puanidir, gercek silah verisi yoktur. Eski motor: test/fixtures/engine-2026-11-22
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simulateBattle } from '../../shared/combat.js';
import { simulateBattle as oldSimulate } from '../fixtures/engine-2026-11-22/combat.js';
import { noCrew } from '../yardimcilar/savas-esdeger.js';
import { DEFAULT_BALANCE, BALANCE_LIMITS as ENGINE_LIMITS, strikePlan, haversineKm, kmToRoute } from '../../shared/strike.js';
import { routeWithin } from '../../shared/combat-missiles.js';
import {
  BALANCE_DEFAULTS, BALANCE_LIMITS, NEW_SESSION_BALANCE, normalizeBalance, storedBalance, normalizeBattle,
} from '../../shared/schema.js';
import { civilianEstimate, newsText } from '../../shared/civil.js';
import { facilityDamage } from '../../shared/facility-damage.js';
import { defaultScores } from '../../shared/units.js';
import { applyOp, makeProfile, newSessionData, sanitizeContent, upgradeSession } from '../../server/ops.js';

const KM = 111.19;
const card = (id, category, over = {}) => ({ id, name: id, category, scores: defaultScores(category), multiplier: 1, rangeKm: null, targets: null, ...over });
const TYPES = [
  card('roket', 'rocket_artillery'), card('balistik', 'rocket_artillery', { rangeKm: 300 }), card('obus', 'artillery'), card('sam', 'sam'), card('ucaksavar', 'aa_gun'),
  card('manpads', 'manpads'), card('radar', 'radar'), card('piyade', 'infantry'), card('fuzegemisi', 'missile_ship'), card('gemi', 'warship'),
  card('avci', 'fighter'), card('bomba', 'bomber'), card('kamikaze', 'loitering_munition'),
];
const unit = (itemId, km, spec, over = {}) => ({
  itemId, title: itemId, factionId: itemId[0] === 'a' ? 'fa' : 'fb', lat: 0, lng: km / KM, lines: Object.entries(spec).map(([typeId, count]) => ({ typeId, count })), ...over,
});
const fight = (A, B, { engine = simulateBattle, seed = 1, rounds = 6, balance = {}, ...over } = {}) => engine({
  sides: [{ key: 'A', posture: 'defend', units: A }, { key: 'B', posture: 'defend', units: B }], unitTypes: TYPES, rounds, seed, balance, conditions: {}, ...over,
});
const STRIKE = { mode: 'strike', approach: 'standoff', rounds: 1 };
const lostOf = (r, side, typeId) => r.sides[side].units.flatMap((u) => u.lines).filter((l) => l.typeId === typeId).reduce((n, l) => n + l.lost, 0);
const mean = (f, n = 12) => Array.from({ length: n }, (_, i) => f(i + 1)).reduce((a, b) => a + b, 0) / n;
const same = (a, b, msg) => assert.equal(JSON.stringify(noCrew(a)), JSON.stringify(b), msg);

const GARNIZON = { piyade: 20000 };
const loss = (spec, opts = {}, fire = { roket: 60 }) => mean((seed) => lostOf(fight([unit('a', 0, fire)], [unit('b', 25, { ...GARNIZON, ...spec })], { seed, ...opts }), 1, 'piyade'));

// ---------------------------------------------------------------- U1

for (const [ad, opts] of [['catisma', {}], ['uzaktan vurus', STRIKE]]) {
  for (const fire of [{ roket: 60 }, { balistik: 60 }]) {
    test(`U1 ${ad}: 60 ${Object.keys(fire)[0]}, 40 hava savunma ve 3 radar kaybi belirgin azaltir, sifirlamaz`, () => {
      const bare = loss({}, opts, fire);
      const old = loss({ sam: 20, ucaksavar: 20, radar: 3 }, { ...opts, engine: oldSimulate }, fire);
      assert.ok(old > bare * 0.93, `eski motorda savunmanin etkisi yoktu: ${old} / ${bare}`);
      for (const spec of [{ sam: 40, radar: 3 }, { ucaksavar: 40, radar: 3 }, { sam: 20, ucaksavar: 20, radar: 3 }]) {
        const got = loss(spec, opts, fire);
        assert.ok(got < bare * 0.7 && got > bare * 0.3, `${JSON.stringify(spec)}: ${got} / ${bare}`);
      }
      // Az savunma doyar, cok savunma da sifirlamaz
      const few = loss({ sam: 5 }, opts, fire);
      assert.ok(few > bare * 0.85 && few < bare, `5 SAM: ${few} / ${bare}`);
      assert.ok(loss({ sam: 150 }, opts, fire) > 0, '150 SAM: yine de isabet var');
    });
  }
}

test('U1: ayni savunma buyuk dalgada doyar (onlenen pay duser); pay adim sayisina bagli degil', () => {
  const share = (n, rounds = 6) => {
    const [m] = fight([unit('a', 0, { roket: n })], [unit('b', 25, { piyade: 500000, sam: 40 })], { rounds }).missiles;
    assert.equal(m.fired, m.downed + m.hit);
    assert.equal(m.fired, n * rounds);
    return m.downed / m.fired;
  };
  assert.ok(share(20) > share(60) && share(60) > share(300), `${share(20)} ${share(60)} ${share(300)}`);
  assert.ok(Math.abs(share(60, 3) - share(60, 12)) < 0.05);
});

test('U1: savunmasiz hedefte, top atisinda ve denge 0 iken rapor eski motorla bayt bayt ayni', () => {
  const cases = [
    [[unit('a', 0, { roket: 60, obus: 20 })], [unit('b', 25, GARNIZON)], {}],
    [[unit('a', 0, { balistik: 60 })], [unit('b', 200, { ...GARNIZON, radar: 3 })], STRIKE],
    [[unit('a', 0, { fuzegemisi: 5 })], [unit('b', 100, GARNIZON)], {}],
    // Top ve havan onlenmez; omuzdan atilan fuze ve savas ucagi da onlemez
    [[unit('a', 0, { obus: 60 })], [unit('b', 20, { ...GARNIZON, sam: 40, ucaksavar: 40, radar: 3 })], {}],
    [[unit('a', 0, { roket: 60 })], [unit('b', 25, { ...GARNIZON, manpads: 40, avci: 10 })], {}],
    // Savunma uzakta: ne hedefi ne yolu kapsar
    [[unit('a', 0, { roket: 60 })], [unit('b', 25, GARNIZON), unit('b2', 400, { ucaksavar: 40 })], {}],
  ];
  for (const [i, [A, B, over]] of cases.entries()) {
    for (let seed = 1; seed <= 5; seed++) same(fight(A, B, { seed, ...over }), fight(A, B, { seed, ...over, engine: oldSimulate }), `durum ${i} tohum ${seed}`);
  }
  for (let seed = 1; seed <= 5; seed++) {
    const args = [[unit('a', 0, { roket: 60, fuzegemisi: 2 })], [unit('b', 25, { ...GARNIZON, sam: 40, ucaksavar: 40, gemi: 3 })]];
    same(fight(...args, { seed, balance: { missileDefense: 0 } }), fight(...args, { seed, balance: {}, engine: oldSimulate }), 'denge 0');
  }
});

test('U1: rapor "atilan, onlenen, isabet eden" satirini, notu ve vurus ozetini iki dilde yazar; saklanan raporda kalir', () => {
  const r = fight([unit('a', 0, { roket: 60 })], [unit('b', 25, { ...GARNIZON, sam: 20, ucaksavar: 20, radar: 3 })], STRIKE);
  const [m, ...rest] = r.missiles;
  assert.equal(rest.length, 0);
  assert.deepEqual({ itemId: m.itemId, typeId: m.typeId, side: m.side, fired: m.fired }, { itemId: 'a', typeId: 'roket', side: 'A', fired: 60 });
  assert.ok(m.downed > 15 && m.hit > 10 && m.downed + m.hit === 60);
  assert.ok(r.summary.text.includes(`Roket ve füze: 60 atıldı, ${m.downed} önlendi, ${m.hit} isabet etti.`), r.summary.text);
  assert.ok(r.summary.textEn.includes(`Rockets and missiles: 60 fired, ${m.downed} intercepted, ${m.hit} hit.`), r.summary.textEn);
  const note = r.notes.find((n) => n.tr.startsWith('Roket ve füze:'));
  assert.ok(note && note.en.startsWith('Rockets and missiles:'));
  assert.deepEqual(normalizeBattle(r).missiles, r.missiles);
  // Kriz Masasi ayrintisi: delegeye gidebilecek bulten taslagina girmez
  const news = newsText({ report: r, civilians: [] });
  assert.ok(!news.tr.includes('önlendi') && !news.en.includes('intercepted') && news.tr.includes('hedefini uzaktan vurdu'), news.tr);
  // Ates acan savunma tabloda ates etmis gorunur ve cephane harcar
  const guard = r.sides[1].units.find((u) => u.itemId === 'b');
  assert.ok(guard.ammoAfter < 100);
});

test('U1: kalabalik yanda not yan basina tektir; cephanesiz savunma onlemez; denge 2 daha cok onler', () => {
  const many = fight(Array.from({ length: 30 }, (_, i) => unit(`a${i}`, 0, { roket: 4 })), [unit('b', 25, { ...GARNIZON, sam: 40 })]);
  assert.equal(many.missiles.length, 30);
  assert.equal(many.notes.filter((n) => n.tr.startsWith('Roket ve füze:')).length, 1);
  const dry = fight([unit('a', 0, { roket: 60 })], [unit('b', 25, { ...GARNIZON, sam: 40 }, { ammo: 0 })]);
  assert.equal(dry.missiles, undefined);
  const down = (missileDefense) => fight([unit('a', 0, { roket: 60 })], [unit('b', 25, { ...GARNIZON, sam: 20 })], { balance: { missileDefense } }).missiles[0].downed;
  assert.ok(down(2) > down(1) * 1.4 && down(0.5) < down(1));
});

test('U1: ikonlara bolunen roket atesi ayni payla onlenir; tek roket savunmayi kamikazeye karsi mesgul etmez', () => {
  const total = (A) => fight(A, [unit('b', 25, { piyade: 500000, sam: 30, ucaksavar: 10 })]).missiles.reduce((n, m) => n + m.downed, 0);
  const one = total([unit('a', 0, { roket: 60 })]);
  const twelve = total(Array.from({ length: 12 }, (_, i) => unit(`a${i}`, 0, { roket: 5 })));
  assert.ok(Math.abs(one - twelve) <= one * 0.08, `${one} / ${twelve}`);
  const kami = (extra) => fight([unit('a', 0, { kamikaze: 60, ...extra })], [unit('b', 25, { ...GARNIZON, ucaksavar: 20 })]).kamikaze[0].downed;
  assert.ok(kami({ roket: 1 }) >= kami({}) - 3, `${kami({ roket: 1 })} / ${kami({})}`);
  assert.ok(kami({ roket: 400 }) < kami({}) * 0.8, 'buyuk roket dalgasi savunmayi mesgul eder');
});

test('U1: birer roketatarli 60 ikonda rapor "hic onlenmedi" demez; onlenen sayi tek ikondakiyle aynidir', () => {
  const total = (p, key) => {
    const A = Array.from({ length: p }, (_, i) => unit(`a${i}`, 0, { roket: 60 / p }));
    const r = fight(A, [unit('b', 25, { ...GARNIZON, sam: 40, radar: 3 })], STRIKE);
    for (const m of r.missiles) assert.ok(m.downed >= 0 && m.hit >= 0 && m.downed + m.hit === m.fired);
    return r.missiles.reduce((n, m) => n + m[key], 0);
  };
  for (const p of [1, 12, 20, 60]) {
    assert.equal(total(p, 'fired'), 60);
    assert.ok(Math.abs(total(p, 'downed') - total(1, 'downed')) <= 1, `${p} ikon: ${total(p, 'downed')}`);
  }
});

test('U1: fuze gemisinin atisi gemi savunmasinca onlenir, esit filolar catismaya devam eder', () => {
  const r = fight([unit('a', 0, { fuzegemisi: 10 })], [unit('b', 25, { gemi: 10 })]);
  const [m] = r.missiles;
  assert.ok(m.fired > 0 && m.downed / m.fired > 0.1 && m.downed / m.fired < 0.6, JSON.stringify(m));
  assert.ok(mean((seed) => lostOf(fight([unit('a', 0, { fuzegemisi: 10 })], [unit('b', 25, { gemi: 10 })], { seed }), 1, 'gemi')) > 0);
});

test('U1 plan: yoldaki ve hedefin yanindaki dusman savunmasi vurusa girer; denge 0 iken, topta ve MANPADS icin girmez', () => {
  const item = (id, factionId, km, forces, lat = 0) => ({ id, type: 'marker', factionId, geometry: { type: 'Point', coordinates: [km / KM, lat / KM] }, forces: Object.entries(forces).map(([typeId, count]) => ({ typeId, count })) });
  const items = (fire) => [
    item('a', 'fa', 0, fire), item('t', 'fb', 100, GARNIZON), item('yol', 'fb', 50, { sam: 10, radar: 1 }, 10), item('yan', 'fb', 102, { ucaksavar: 10 }),
    item('omuz', 'fb', 100, { manpads: 10 }), item('uzak', 'fb', 300, { sam: 10 }), item('dost', 'fa', 60, { sam: 10 }),
  ];
  const plan = (fire, balance = {}) => strikePlan({ items: items(fire), unitTypes: TYPES, relations: { 'fa|fb': 'hostile' }, shooterIds: ['a'], targetId: 't', balance }).defenders.map((d) => d.item.id);
  assert.deepEqual(plan({ balistik: 60 }), ['yol', 'yan']);
  assert.deepEqual(plan({ balistik: 60 }, { missileDefense: 0 }), []);
  const obus = TYPES.find((x) => x.id === 'obus');
  assert.deepEqual(strikePlan({ items: items({ obus: 60 }), unitTypes: [...TYPES.filter((x) => x !== obus), { ...obus, rangeKm: 200 }], relations: { 'fa|fb': 'hostile' }, shooterIds: ['a'], targetId: 't' }).defenders, []);
});

test('U1 denge: missileDefense 0-3, hazir deger 1; motor ve sema ayni; hazir degerde saklanmaz', () => {
  assert.equal(DEFAULT_BALANCE.missileDefense, 1);
  assert.equal(BALANCE_DEFAULTS.missileDefense, 1);
  assert.deepEqual(ENGINE_LIMITS.missileDefense, [0, 3]);
  assert.deepEqual(BALANCE_LIMITS.missileDefense, [0, 3]);
  assert.equal('missileDefense' in storedBalance({}), false);
  assert.equal(storedBalance({ missileDefense: 0 }).missileDefense, 0);
});

test('U1: yolun hizli elemesi kuresel olcumle celismez (20.000 rastgele uclu; kutba yakin ve 180. boylam dahil)', () => {
  let s = 40;
  const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  let quick = 0;
  for (let i = 0; i < 20000; i++) {
    const at = { lat: rnd() * 160 - 80, lng: 170 + rnd() * 20 };
    const spread = [0.1, 0.3, 1, 4, 12, 0.1][i % 6];
    const near = () => ({ lat: at.lat + (rnd() - 0.5) * spread, lng: at.lng + (rnd() - 0.5) * spread });
    const [p, from, to] = [near(), near(), near()];
    const reach = [1, 4, 25, 60, 150][i % 5];
    const got = routeWithin(haversineKm(p, to), haversineKm(p, from), haversineKm(from, to), reach);
    if (got === null) continue;
    quick += 1;
    assert.equal(got, kmToRoute(p, from, to) <= reach, JSON.stringify({ p, from, to, reach }));
  }
  assert.ok(quick > 12000, `${quick}`);
});

test('U1 arayuz: tek kaydirici var olan kalipta (Hava grubu, ipucu), raporda tablo, vurus penceresinde satir', () => {
  const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const war = src('public/js/panels/war.js');
  assert.match(war, /\{ key: 'missileDefense', tr: 'Füze ve roket önleme', en: 'Missile and rocket interception', step: 0\.05 \}/);
  assert.match(war, /keys: \['airDefense', 'missileDefense', 'kamikazeDefense',/);
  assert.match(war, /missileDefense: \(\) => t\('/);
  const battle = src('public/js/battle.js');
  assert.match(battle, /missileBlock\(report\),\n\s+kamikazeBlock\(report\)/);
  assert.match(battle, /if \(!rows\.length\) return null;\n\s+const head = \[t\('Roket ve füze'/, 'alani olmayan eski raporda blok yok');
  assert.match(battle, /MISSILE_CATEGORIES\.has\(/);
});

// ---------------------------------------------------------------- U10

const CITY = [{ name: 'Testkent', nameTr: 'Testkent', lat: 0, lng: 200 / KM, pop: 500000 }];
const civ = (report, A, balance) => {
  const items = [...A, unit('b', 200, {})].map((u) => ({ id: u.itemId, type: 'marker', geometry: { type: 'Point', coordinates: [u.lng, u.lat] }, forces: u.lines }));
  return civilianEstimate({ report, items, places: CITY, balance, unitTypes: TYPES }).reduce((n, c) => n + c.casualties, 0);
};
const split = (total, icons, type) => Array.from({ length: icons }, (_, i) => unit(`a${i}`, 0, { [type]: total / icons }));

test('U10: ayni saldiri 1, 3 ya da 12 ikonla yapilinca sivil kayip yaklasik ayni (uc ayarda, ucak ve fuze)', () => {
  for (const balance of [{ civilianVolume: 0 }, { civilianVolume: 0.5 }, { civilianVolume: 1 }]) {
    for (const [type, total, opts] of [['bomba', 300, { ...STRIKE, rounds: 3 }], ['bomba', 24, { ...STRIKE, rounds: 3 }], ['balistik', 240, {}]]) {
      const [one, three, twelve] = [1, 3, 12].map((k) => {
        const A = split(total, k, type);
        return mean((seed) => civ(fight(A, [unit('b', 200, { piyade: 1000000 })], { seed, ...opts, balance }), A, balance), 6);
      });
      assert.ok(one > 0);
      for (const x of [three, twelve]) assert.ok(Math.abs(x / one - 1) <= 0.12, `${type} ${total} pay ${balance.civilianVolume}: ${one} / ${three} / ${twelve}`);
    }
  }
});

test('U10: pay 1 iken 3.000 ucagin sivil kaybi 10 ucagin kaybindan kat kat buyuktur', () => {
  const at = (n, civilianVolume) => {
    const A = split(n, 1, 'bomba');
    return civ(fight(A, [unit('b', 200, { piyade: 1000000 })], { ...STRIKE, rounds: 3 }), A, { civilianVolume });
  };
  assert.ok(at(3000, 1) > at(10, 1) * 50);
  assert.ok(at(3000, 0) < at(10, 0) * 3, 'pay 0: tavan');
});

test('U10: tesis hasari da hedef basina bir kez; ates gucu payi tesisin puanini oynatmaz', () => {
  const facility = { id: 'f', type: 'marker', geometry: { type: 'Point', coordinates: [200 / KM, 0] }, economy: { kind: 'custom' } };
  const damage = (icons, civilianVolume) => {
    const A = split(60, icons, 'balistik');
    const report = fight(A, [unit('b', 200, { piyade: 1000000 })], STRIKE);
    const items = [...A, unit('b', 200, {})].map((u) => ({ id: u.itemId, type: 'marker', geometry: { type: 'Point', coordinates: [u.lng, u.lat] }, forces: u.lines }));
    return facilityDamage({ report, items: [...items, facility], balance: { ...DEFAULT_BALANCE, civilianVolume }, unitTypes: TYPES })[0].damage;
  };
  assert.equal(damage(12, 0), damage(1, 0));
  assert.equal(damage(1, 1), damage(1, 0));
});

test('U10: yeni komitede pay 1 dogar; alansiz ya da 0 tasiyan eski komite ve dosya oldugu gibi acilir; "Varsayilana don" yeni degerleri verir', () => {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: 'x' });
  const s = newSessionData({ name: 'Yeni', admin });
  assert.equal(s.balance.civilianVolume, 1);
  assert.equal('missileDefense' in s.balance, false);
  for (const [bal, want] of [[{ ...storedBalance({}) }, 0], [{ lossRate: 2 }, 0], [undefined, 0], [{ civilianVolume: 0.4 }, 0.4]]) {
    const old = JSON.parse(JSON.stringify(s));
    if (bal === undefined) delete old.balance; else old.balance = bal;
    const before = JSON.stringify(old.balance);
    const up = upgradeSession(old, () => {});
    assert.equal(normalizeBalance(up.balance).civilianVolume, want, before);
    assert.equal(normalizeBalance(sanitizeContent({ ...old, balance: bal }).balance).civilianVolume, want);
  }
  s.balance = storedBalance({});
  const res = applyOp(s, admin, { kind: 'session:balance', reset: true });
  assert.deepEqual(res.data.balance, { ...NEW_SESSION_BALANCE });
  assert.equal(res.changed.balance, true);
  assert.equal(applyOp(s, admin, { kind: 'session:balance', reset: true }).readOnly, true);
});
