// Zorby Map: kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi. v24 motor hizlandirmasinin rastgele senaryo ureteci
// (belirlenimci): v24-hiz-motor.test.js ve tek seferlik fark denetimi ayni girdileri kullanir. Amac motorun her dalina
// ugramak: butun kategoriler, catisma ve uzaktan vurus, karsilayan ve gozcu ikonlar, ihtiyat, karargah, ikmal, elektronik harp,
// kamikaze, ucak gemisi ve hava grubu, arazi ve su, bozuk ve bos girdiler. Kartlar rastgele oyun puanlaridir, gercek silah
// verisi degildir. Kategori ve denge listeleri burada sabittir: units.js'e yeni kayit eklense de dizi kaymaz.
//
// Ozetleri uretmek icin (yalniz motorun davranisi bilerek degistiginde, gerekcesiyle):
//   node test/v24-hiz-senaryo.js <motorun shared/combat.js yolu> "<kaynak>" > test/fixtures/v24-hiz-motor.json
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const CATEGORIES = [
  ['infantry', 'health damage speed defense morale concealment'], ['militia', 'health damage speed defense morale concealment'],
  ['special_forces', 'health damage speed defense morale concealment accuracy'],
  ['machine_gun', 'health damage accuracy rateOfFire concealment'], ['atgm', 'health damage accuracy concealment'],
  ['tank', 'health damage armor speed accuracy defense'], ['ifv', 'health damage armor speed accuracy'],
  ['artillery', 'health damage accuracy rateOfFire speed'], ['mortar', 'health damage accuracy rateOfFire concealment'],
  ['rocket_artillery', 'health damage accuracy rateOfFire speed'], ['manpads', 'health damage accuracy detection concealment'],
  ['aa_gun', 'health damage accuracy rateOfFire detection'], ['sam', 'health damage accuracy detection rateOfFire'],
  ['radar', 'health detection concealment'], ['fighter', 'health damage speed accuracy maneuver stealth countermeasures'],
  ['bomber', 'health damage speed accuracy maneuver stealth countermeasures'],
  ['helicopter', 'health damage speed armor accuracy maneuver stealth countermeasures'],
  ['drone', 'health damage accuracy maneuver stealth detection'],
  ['warship', 'health damage armor speed accuracy detection countermeasures'],
  ['missile_ship', 'health damage armor speed accuracy detection countermeasures'],
  ['submarine', 'health damage speed accuracy stealth'], ['hq', 'health defense concealment command'],
  ['logistics', 'health concealment capacity'], ['ew', 'health concealment jamming'],
  ['loitering_munition', 'health damage speed accuracy stealth countermeasures'],
  ['carrier', 'health armor damage detection countermeasures speed command'],
].map(([key, attrs]) => ({ key, attrs: attrs.split(' ') }));

export const HIZ_KATEGORILER = CATEGORIES.map((c) => c.key);

const BALANCE = {
  lossRate: [0.25, 3], airDefense: [0.25, 3], standoffKm: [10, 150], seadKm: [20, 200], interceptKm: [20, 600], trench: [0, 0.6],
  network: [0, 0.8], ammoUse: [0, 3], storm: [0, 1.5], cohesion: [0, 2], veteranRule: [0, 1], fortOnAttack: [0, 1],
  combinedArms: [0, 1], airSuperiority: [0, 1], seaBlocks: [0, 1], kamikazeDefense: [0, 3],
};

// Ayni tohum ayni senaryoyu verir. big: ikon ve satir sayisi buyuk. dev: milyonluk satirlar; rapor hasari iki haneye yuvarlar,
// islem sirasinin son basamagi ancak boyle buyuk sayilarda rapora cikar
export function hizSenaryo(seed, { big = false, dev = false } = {}) {
  let s = (Math.imul(seed + 1, 2654435761) ^ 0x5bd1e995) >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let v = Math.imul(s ^ (s >>> 15), s | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
  const chance = (p) => rnd() < p;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));

  // Tema bir alan secer: hepsi karisik olunca kamikaze, gemi gibi seyrek kurallar birbiriyle az karsilasir
  const theme = pick(['mixed', 'mixed', 'land', 'air', 'sea', 'kami', 'carrier', 'support', 'all']);
  const pools = {
    land: ['infantry', 'militia', 'special_forces', 'machine_gun', 'atgm', 'tank', 'ifv', 'artillery', 'mortar', 'rocket_artillery'],
    air: ['fighter', 'bomber', 'helicopter', 'drone', 'sam', 'radar', 'manpads', 'aa_gun', 'ew', 'infantry', 'tank'],
    sea: ['warship', 'missile_ship', 'submarine', 'carrier', 'fighter', 'infantry', 'artillery', 'drone'],
    kami: ['loitering_munition', 'loitering_munition', 'aa_gun', 'manpads', 'sam', 'ew', 'warship', 'fighter', 'tank', 'infantry', 'radar', 'carrier'],
    carrier: ['carrier', 'carrier', 'fighter', 'helicopter', 'drone', 'warship', 'missile_ship', 'sam', 'submarine', 'loitering_munition', 'bomber'],
    support: ['hq', 'logistics', 'ew', 'radar', 'infantry', 'tank', 'artillery', 'sam', 'atgm', 'fighter'],
  };
  const keys = CATEGORIES.map((c) => c.key);
  const list = theme === 'all' || theme === 'mixed' ? keys : pools[theme];
  const cardCount = theme === 'all' ? keys.length : int(3, 12);
  const cards = Array.from({ length: cardCount }, (_, k) => {
    const key = theme === 'all' ? keys[k] : pick(list);
    const cat = CATEGORIES.find((c) => c.key === key);
    const scores = {};
    const style = rnd();
    for (const a of cat.attrs) {
      if (chance(0.06)) continue; // puansiz kart varsayilana duser
      scores[a] = style < 0.2 ? 50 : style < 0.35 ? pick([0, 100]) : style < 0.4 ? pick([-20, 130, 'x', null, 33.7]) : int(0, 100);
    }
    const targets = chance(0.15) ? { infantry: pick([0, 0.5, 1, 2]), air: pick([0, 0.3, 1]), vehicle: pick([0, 1, 'x']), sea: pick([0, 0.4, -1]) } : null;
    return {
      id: `c${k}`, name: `C${k}`, category: chance(0.01) ? 'yok' : cat.key, scores,
      multiplier: chance(0.2) ? pick([0.1, 0.7, 1.5, 3, 9]) : 1, rangeKm: chance(0.2) ? pick([0, 0.5, 3, 12, 40, 200, 900]) : null, targets,
      ...(cat.key === 'carrier' && chance(0.3) ? { airWingMax: pick([0, 3, 20, 80]) } : {}),
    };
  });

  const mode = rnd();
  const strike = mode < 0.35;
  const approach = strike ? pick(['standoff', 'close', 'sead', undefined]) : undefined;
  // Yakin (hepsi temasta) ile uzak (cogu menzil disi) arasinda dagilim; dunya kopyasi ve 180. boylam
  const spread = pick([0.02, 0.1, 0.1, 0.3, 0.8, 3, 8]);
  const lng0 = pick([0, 35, -179.9, 179.95, 360.2, -370]);
  const lat0 = pick([0, 33, -60, 84]);
  const numbers = dev ? [5000000, 10000000] : pick([[1, 5], [1, 60], [1, 400], [1, 400], [100, 20000], [1, 3000000], [0, 2]]);
  const unitMax = dev ? 4 : big ? int(8, 45) : pick([1, 2, 3, 3, 4, 6, 9]);
  const lineMax = dev ? 14 : big ? int(4, 30) : pick([1, 2, 3, 4, 6, 10]);
  const embarkable = cards.filter((c) => ['fighter', 'helicopter', 'drone', 'bomber'].includes(c.category));
  const row = () => {
    const card = pick(cards);
    const out = { typeId: chance(0.02) ? 'silinmis' : card.id, count: chance(0.03) ? pick([0, -3, 1.7, 2e7, 'x', null]) : int(numbers[0], numbers[1]) };
    if (card.category === 'carrier') {
      out.count = chance(0.9) ? int(1, 3) : out.count;
      if (chance(0.65)) {
        out.embarked = Array.from({ length: chance(0.1) ? 0 : int(1, 3) }, () => (chance(0.03) ? pick([null, { typeId: 'yok', count: 4 }]) : {
          typeId: (embarkable.length && chance(0.95) ? pick(embarkable) : pick(cards)).id, count: int(0, 45),
          ...(chance(0.3) ? { sortie: int(0, 30) } : {}),
        }));
      }
    }
    return out;
  };
  const unit = (id, side, role) => {
    const u = {
      itemId: id, title: chance(0.95) ? `Birlik ${id}` : '', factionId: chance(0.9) ? `f${side}${int(0, 2)}` : null,
      lat: lat0 + rnd() * spread, lng: lng0 + rnd() * spread + (side === 'b' ? spread * 0.3 : 0),
      lines: Array.from({ length: chance(0.03) ? 0 : int(1, lineMax) }, row),
    };
    if (chance(0.02)) u.lng += pick([360, -360]);
    if (chance(0.015)) u.lat = pick([null, NaN, undefined]);
    if (chance(0.1)) u.factionName = `Taraf ${id}`;
    if (role) u.role = role;
    if (chance(0.25)) u.fort = pick(['trench', 'network', '', 'yok']);
    if (chance(0.25)) u.ammo = pick([0, 4, 12, 25, 29.5, 30, 60, 100, 180]);
    if (chance(0.15)) u.cutOff = true;
    if (chance(0.15)) u.shaken = true;
    if (chance(0.2)) u.veterancy = int(0, 4);
    if (chance(0.15)) u.reserve = true;
    return u;
  };
  const plainUnits = !big && !dev && chance(0.15); // ek alan yok: extended olmayan rapor
  const strip = (u) => {
    if (plainUnits) for (const k of ['fort', 'ammo', 'cutOff', 'shaken', 'veterancy', 'reserve']) delete u[k];
    return u;
  };
  const A = Array.from({ length: chance(0.02) ? 0 : int(1, unitMax) }, (_, i) => strip(unit(`a${i}`, 'a', strike && i > 0 && chance(0.3) ? 'observer' : null)));
  const nB = chance(0.02) ? 0 : int(1, unitMax);
  const B = Array.from({ length: nB }, (_, i) => strip(unit(`b${i}`, 'b', strike ? (i > 0 ? 'screen' : null) : chance(0.02) ? 'screen' : null)));

  // Arazi kaydi: yok, cogu cift, hepsi; iki yondeki anahtar, kullanilamaz kayit, su
  let terrain;
  const density = pick([0, 0, 0.4, 0.95, 1]);
  if (density > 0) {
    terrain = {};
    const wet = chance(0.3);
    const rec = () => {
      if (chance(0.04)) return { available: false, losClear: false };
      const los = rnd();
      return {
        available: true, distanceKm: chance(0.5) ? pick([0, 2, 9, 14.99, 15, 20, 120]) : undefined,
        elevA: int(-5, 1500), elevB: chance(0.05) ? null : int(-5, 1500), slopeDeg: rnd() * 12 - 6,
        losClear: los < 0.4, losPartial: los > 0.4 && los < 0.7, ...(chance(0.6) ? { losShare: chance(0.3) ? pick([0, 0.5, 1, 1.4]) : rnd() } : {}),
        ruggedA: chance(0.6) ? rnd() : 0, ruggedB: chance(0.6) ? rnd() : 0, urbanA: chance(0.3), urbanB: chance(0.3),
        waterA: wet && chance(0.5), waterB: wet && chance(0.5), ...(wet && chance(0.8) ? { waterKm: pick([0, 1.2, 2, 2.4, 11]) } : {}),
      };
    };
    for (const a of A) for (const b of B) {
      if (!chance(density)) continue;
      if (chance(0.85)) terrain[`${a.itemId}|${b.itemId}`] = rec();
      else terrain[`${b.itemId}|${a.itemId}`] = rec();
    }
  }

  let balance;
  if (chance(0.7) && !plainUnits) {
    balance = {};
    for (const [k, [lo, hi]] of Object.entries(BALANCE)) if (chance(0.45)) balance[k] = chance(0.3) ? pick([lo, hi]) : lo + rnd() * (hi - lo);
  }
  const seedPick = rnd();
  return {
    ...(strike ? { mode: 'strike', ...(approach ? { approach } : {}) } : {}),
    sides: [
      { key: 'A', posture: pick(['attack', 'defend', 'dug_in']), units: A },
      { key: chance(0.97) ? 'B' : undefined, posture: pick(['attack', 'defend', 'dug_in', 'yok']), units: B },
    ],
    unitTypes: cards,
    ...(chance(0.8) ? { factions: ['fa0', 'fa1', 'fa2', 'fb0', 'fb1'].map((id) => ({ id, name: `Taraf ${id}` })) } : {}),
    ...(terrain ? { terrain } : {}),
    rounds: strike ? int(1, 3) : big ? int(1, 4) : pick([1, 2, 3, 6, 6, 8, 12, 20, undefined]),
    ...(chance(0.2) ? { reserveRound: pick([2, 3, 5, '', null, 'x', 40]) } : {}),
    ...(chance(0.15) ? { advance: true } : {}),
    ...(seedPick < 0.9 ? { seed: int(0, 2147483647) } : seedPick < 0.95 ? { seed: `tohum${int(0, 99)}` } : {}),
    ...(chance(0.1) ? { id: 'b_x', createdAt: 5 } : {}),
    ...(chance(0.6) && !plainUnits ? { conditions: { time: pick(['day', 'night']), weather: pick(['clear', 'rain', 'fog', 'storm']) } } : {}),
    ...(balance ? { balance } : {}),
  };
}

// Elle yazilmis uc girdiler: bos ve eksik yanlar, kirpilan canlandirma, tasan oncelik, dev sayilar, konumsuz ve karsit noktalar
export function hizUc() {
  const card = (id, category, extra = {}) => ({ id, name: id, category, scores: {}, multiplier: 1, rangeKm: null, targets: null, ...extra });
  const T = ['infantry', 'tank', 'carrier', 'fighter', 'loitering_munition', 'sam', 'submarine', 'warship', 'bomber', 'radar', 'ew', 'aa_gun'].map((c) => card(c, c));
  const U = (id, lng, lines, extra = {}) => ({ itemId: id, title: id, factionId: `f${id[0]}`, lat: 0, lng, lines, ...extra });
  const S = (a, b, extra = {}) => ({ unitTypes: T, seed: 3, sides: [{ key: 'A', posture: 'attack', units: a }, { key: 'B', posture: 'defend', units: b }], ...extra });
  const row = (typeId, count) => ({ typeId, count });
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const inf = [row('infantry', 100)];
  const tank = [row('tank', 20)];
  const odd = (extra) => [...T, card('x', 'artillery', { targets: extra }), card('k', 'loitering_munition', { targets: extra })];
  const bombers = many(60, (i) => U(`a${i}`, 1 + i * 0.01, [row('bomber', 3), row('loitering_munition', 30)]));
  return [
    { sides: [{ units: [] }, { units: [] }] }, { mode: 'strike' }, { sides: [] }, S([], []), S([U('a', 0, inf)], []), S([], [U('b', 0, inf)]),
    S([U('a', 0, null)], [U('b', 0, undefined)]), S([U('a', 0, inf)], [], { mode: 'strike' }),
    S([U('a', 0, [row('loitering_munition', 9)])], [U('b', 0.1, inf, { role: 'screen' })], { mode: 'strike' }),
    S([U('a', 0, [row('bomber', 9)])], [U('b', 180, tank)], { mode: 'strike' }),
    S([U('a', 0, [row('fighter', 9)])], [U('b', 0, [row('fighter', 9)])]),
    S([U('a', 0, inf), U('a', 0, tank)], [U('a', 0, inf), U('b', 0, tank)]),
    S(many(9, (i) => U(`a${i}`, 0, inf)), many(9, (i) => U(`b${i}`, 0.01, inf)), {
      balance: { seaBlocks: 1 }, terrain: Object.fromEntries(many(81, (i) => [`a${i % 9}|b${Math.floor(i / 9)}`, { available: true, waterKm: 5, losClear: true }])),
    }),
    S(many(9, (i) => U(`a${i}`, 0, [row('warship', 2)])), [U('b0', 0.01, inf)], {
      balance: { seaBlocks: 1 }, terrain: Object.fromEntries(many(9, (i) => [`a${i}|b0`, { available: true, waterKm: 0 }])),
    }),
    S(bombers, [U('b0', 0, [row('tank', 9000), row('radar', 4), row('ew', 4)]), ...many(20, (i) => U(`c${i}`, 0.5, [row('sam', 1)], { role: 'screen' }))], { mode: 'strike', rounds: 3, conditions: {} }),
    S(bombers, [U('b0', 0, [row('tank', 9000), row('radar', 4), row('ew', 4)])], { mode: 'strike', approach: 'sead', rounds: 3, conditions: {} }),
    { ...S([U('a', 0, [row('x', 50), row('k', 50)])], [U('b', 0.01, inf), U('b2', 0.01, tank)]), unitTypes: odd({ infantry: 1e-200, vehicle: 1e-170 }) },
    { ...S([U('a', 0, [row('x', 50), row('k', 50)])], [U('b', 0.01, inf), U('b2', 0.01, tank)]), unitTypes: odd({ infantry: 1e-200, vehicle: 0 }) },
    // ayni ikonda ayni menzilli SAM, MANPADS ve savas ucagi: ucagin menzile giren payi ucune ayri (karsilama mesafesi, kisa menzil)
    ...['standoff', 'close'].map((approach) => ({
      ...S([U('a', 3, [row('bomber', 40), row('fighter', 40)])], [U('b', 0, tank), U('c', 1.6, [row('s', 3), row('f', 30), row('m', 30)], { role: 'screen', lat: 0.5 }), U('d', 0.4, [row('radar', 4)], { role: 'screen' })]),
      mode: 'strike', approach, rounds: 3, balance: { interceptKm: 20 },
      unitTypes: [...T, card('m', 'manpads', { rangeKm: 120 }), card('s', 'sam', { rangeKm: 120 }), card('f', 'fighter', { rangeKm: 120 })],
    })),
    // ayni delme gucunde SAM ve kamikaze gemiye: karsi tedbir (evade) yalniz kamikazeye islev gorur
    {
      ...S([U('a', 0, [row('s', 4), row('loitering_munition', 900)])], [U('b', 0.05, [row('w', 30)])]), rounds: 4,
      unitTypes: [...T, card('s', 'sam', { targets: { sea: 1 }, rangeKm: 50 }), card('w', 'warship', { scores: { countermeasures: 95 } })],
    },
    S(many(5, (i) => U(`a${i}`, 0, T.map((c) => row(c.id, 1e6)))), many(5, (i) => U(`b${i}`, 0.02, T.map((c) => row(c.id, 1e6)))), {
      rounds: 20, balance: { airSuperiority: 1, combinedArms: 1, cohesion: 2 },
    }),
  ];
}

// Kalici testin girdileri: [ad, girdi]
export function hizListe() {
  return [
    ...Array.from({ length: 900 }, (_, i) => [`tohum ${i}`, hizSenaryo(i)]),
    ...Array.from({ length: 150 }, (_, i) => [`dev ${i}`, hizSenaryo(i, { dev: true })]),
    ...Array.from({ length: 12 }, (_, i) => [`buyuk ${i}`, hizSenaryo(i, { big: true })]),
    ...hizUc().map((x, i) => [`uc ${i}`, x]),
  ];
}

export const hizOzet = (report) => crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex').slice(0, 24);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { simulateBattle } = await import(pathToFileURL(process.argv[2]).href);
  const ozet = Object.fromEntries(hizListe().map(([ad, girdi]) => [ad, hizOzet(simulateBattle(girdi))]));
  process.stdout.write(`${JSON.stringify({ kaynak: process.argv[3] || '', ozet }, null, 1)}
`);
}
