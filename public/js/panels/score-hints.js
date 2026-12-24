// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birlik kartinda her puanin altindaki tek cumle (SPEC-v47 C2): puan
// neyi degistirir, nereden sonra degistirmez. Sayilar elle yazilmaz: ayni kartin 50 ve 100 puanlik hali motorun kendi satir hesabindan
// (shared/combat-factors.js buildLine) gecer, sinirlar motorun sabitleridir. Yalniz Kriz Masasinda, kart acilinca iner (war.js).
import { t } from '/shared/i18n.js';
import { unitCategory } from '/shared/units.js';
import {
  BREAK_LOSS, CARRIER_WING, COHESION_MORALE, DEFAULT_SCORE, DETECT_BASE, DETECT_MAX, DETECT_PER_POINT, EW_JAM, HQ_FIRE, PROFILES, RADAR_BONUS,
  STEALTH_SAFE_GAP, SUPPLY_SAVING, VISUAL_STEALTH,
} from '/shared/combat-tables.js';
import { armorFactor, buildLine, detectionChance, sensorRole, spotterFactor } from '/shared/combat-factors.js';
import { ARMOR_BITE, SUB_HUNT_KM, armorRule, attackShock, netChance } from '/shared/combat-real.js';
import { fmtNum } from '../unit-text.js';

// Cumlelerin ornek puanlari: p hazir kart (motorun varsayilani), r iyi kart, q en yuksek puan
const AT = Object.freeze({ p: DEFAULT_SCORE, r: 80, q: 100 });
const pct = (v) => t('%{n}', '{n}%', { n: fmtNum(Math.round(v * 100)) });
const times = (v) => fmtNum(v, 1);

// Kartin, bir puani v olan satiri; oteki puanlar 50
function lineAt(type, attr, v) {
  const cat = unitCategory(type.category);
  const scores = Object.fromEntries(cat.attrs.map((k) => [k, k === attr ? v : DEFAULT_SCORE]));
  return buildLine({ typeId: 'x', count: 1 }, {}, {}, new Map([['x', { ...type, id: 'x', scores, multiplier: 1 }]]));
}

// Gozcunun hedefe gore en yuksek ve sifir gorme farklari
const FULL_LEAD = Math.round((DETECT_MAX - DETECT_BASE) / DETECT_PER_POINT - STEALTH_SAFE_GAP);

// Tufek ve makineli bu zirhtan sonra atesinin onda birinden azini gecirir
function bulletProof() {
  const pen = Math.max(PROFILES.infantry.pen, PROFILES.machine_gun.pen);
  for (let a = 1; a <= 100; a++) if (armorFactor(pen, a) < 0.1) return a;
  return 100;
}

const TEXT = {
  health: (x) => t('Aynı ateşte daha az birim kaybeder: {q} puan {p} puanın {n} katı dayanır; sınırı yok, her puan sayılır.',
    'It loses fewer units to the same fire: {q} points last {n} times as long as {p}; there is no limit, every point counts.', { ...AT, n: times(x.hi.hp / x.lo.hp) }),
  damage: (x) => (x.hits ? t('Ateş gücünü ve zırh delmeyi artırır: {q} puanda ateş {p} puanın {n} katı, delme {a} yerine {b}; sınırı yok, her puan sayılır.',
    'Raises firepower and armour penetration: at {q} points the fire is {n} times that of {p} and penetration is {b} instead of {a}; there is no limit, every point counts.', { ...AT, n: times(x.hi.power / x.lo.power), a: fmtNum(Math.round(x.lo.pen)), b: fmtNum(Math.round(x.hi.pen)) })
    : t('Ateş gücünü artırır: {q} puan {p} puanın {n} katı vurur; sınırı yok, her puan sayılır.', 'Raises firepower: {q} points hit {n} times as hard as {p}; there is no limit, every point counts.', { ...AT, n: times(x.hi.power / x.lo.power) })),
  accuracy: (x) => (x.cat.fire === 'air' ? t('Ateş gücünü artırır: {q} puan {p} puanın {n} katı vurur; uzaktan atışta isabet de {a} yerine {b} olur, her puan sayılır.',
    'Raises firepower: {q} points hit {n} times as hard as {p}; in strikes from afar {b} of the attack lands instead of {a}, and every point counts.', { ...AT, n: times(x.hi.power / x.lo.power), a: pct(x.lo.standoffHit), b: pct(x.hi.standoffHit) })
    : t('Ateş gücünü artırır: {q} puan {p} puanın {n} katı vurur; sınırı yok, her puan sayılır.', 'Raises firepower: {q} points hit {n} times as hard as {p}; there is no limit, every point counts.', { ...AT, n: times(x.hi.power / x.lo.power) })),
  rateOfFire: (x) => (x.cat.fire === 'aa' ? t('Ateş gücünü artırır: {q} puan {p} puanın {n} katı vurur ve {m} katı füze ile İHA önler; her puan sayılır.',
    'Raises firepower: {q} points hit {n} times as hard as {p} and stop {m} times as many missiles and drones; every point counts.', { ...AT, n: times(x.hi.power / x.lo.power), m: times(Math.sqrt(x.hi.quality / x.lo.quality)) })
    : t('Ateş gücünü artırır: {q} puan {p} puanın {n} katı vurur; sınırı yok, her puan sayılır.', 'Raises firepower: {q} points hit {n} times as hard as {p}; there is no limit, every point counts.', { ...AT, n: times(x.hi.power / x.lo.power) })),
  speed: (x) => (x.cat.targetClass === 'air' ? t('Hava savunmasından kaçırır: {q} puanda {p} puana göre {n} daha az isabet alır; her puan sayılır.', 'Helps it slip past air defense: at {q} points it is hit {n} less than at {p}; every point counts.', { ...AT, n: pct(1 - x.hi.dodgeFar / x.lo.dodgeFar) })
    : t('{q} puanda {p} puana göre topçudan ve uçaktan {a}, çekilirken {b} daha az kayıp verir; taarruzun ilk adımlarında ateşi en çok {c} artar, durağan çatışmada etkisi azdır.',
      'At {q} points it loses {a} less to artillery and aircraft than at {p} and {b} less while withdrawing; in the first steps of an attack its fire rises by at most {c}, and it matters little in a static fight.',
      { ...AT, a: pct(1 - x.hi.dodgeFar / x.lo.dodgeFar), b: pct(1 - x.hi.flee / x.lo.flee), c: pct(attackShock(x.real) * x.hi.speed) })),
  defense: (x) => t('Her türlü ateşi azaltır: {q} puanda {p} puana göre {n} daha az hasar alır; her puan sayılır ama etkisi can ve zırhtan küçüktür.',
    'Reduces every kind of fire: at {q} points it takes {n} less damage than at {p}; every point counts, but the effect is smaller than that of health and armour.', { ...AT, n: pct(1 - x.hi.toughness / x.lo.toughness) }),
  armor: (x) => {
    const { pen } = PROFILES.tank;
    const rule = armorRule(x.real);
    const cut = (a) => pct(1 - rule(pen, a));
    // Sehirde ve engebede piyadenin tanksavari (closeAssault) yalniz realWar'da ve yalniz araca isler
    const guns = x.real && x.cat.targetClass === 'vehicle' ? t('açık arazide tüfek ve makineli tüfek', 'rifles and machine guns in open ground') : t('tüfek ve makineli tüfek', 'rifles and machine guns');
    return t('{g} puandan sonra {guns} neredeyse işlemez; tank topunun ateşini {p} puan {a}, {r} puan {b}, {q} puan {c} keser{k}.',
      'From {g} points on, {guns} hardly hurt it; it stops {a} of tank gun fire at {p} points, {b} at {r} and {c} at {q}{k}.',
      { ...AT, guns, g: bulletProof(), a: cut(AT.p), b: cut(AT.r), c: cut(AT.q), k: x.real ? t(', asıl kazanç {n} puandan sonra başlar', ', with the real gain starting above {n}', { ...AT, n: Math.round(pen * ARMOR_BITE) }) : t(', asıl kazanç {n} puandan sonra başlar', ', with the real gain starting above {n}', { ...AT, n: pen }) });
  },
  morale: (x) => t('Ateş gücünü artırır: {q} puan {p} puanın {n} katı vurur{k}; her puan sayılır.', 'Raises firepower: {q} points hit {n} times as hard as {p}{k}; every point counts.', {
    ...AT, n: times(x.hi.morale / x.lo.morale),
    k: x.cohesion > 0 ? t(' ve kuvvet {a} yerine {b} kayıpta kırılır', ' and the force breaks at {b} losses instead of {a}', { ...AT, a: pct(BREAK_LOSS), b: pct(BREAK_LOSS + x.cohesion * COHESION_MORALE * x.hi.moraleEdge) }) : '',
  }),
  concealment: (x) => t('Her türlü ateşi biraz azaltır: {q} puanda {p} puana göre {n} daha az hasar alır; her puan sayılır.', 'Takes a little off every kind of fire: at {q} points it takes {n} less damage than at {p}; every point counts.', { ...AT, n: pct(1 - x.hi.toughness / x.lo.toughness) }),
  detection: (x) => {
    const seen = { gap: STEALTH_SAFE_GAP, lead: FULL_LEAD, max: pct(DETECT_MAX) };
    const spot = pct(spotterFactor(AT.q) - 1);
    if (x.cat.key === 'drone') {
      return t('Topçuya gözcülük eder: {p} puanda ateş tam isabetlidir, üstü en çok {s} kazandırır; uçak aramaz, {km} km içinde denizaltı arar.',
        'It spots for artillery: at {p} points the fire is fully observed and more gains {s} at most; it does not look for aircraft, but searches for submarines within {km} km.', { ...AT, s: spot, km: SUB_HUNT_KM });
    }
    if (x.cat.key === 'radar') {
      return t('Kapsadığı yerde dost topçu ve hava savunma ateşini {q} puanda {s} artırır; uçağın gizliliği bu puandan {gap} fazlaysa onu hiç görmez, {lead} azsa {max} görür ve daha yükseği görmeye bir şey eklemez.',
        'Raises friendly artillery and air defense fire in its coverage by {s} at {q} points; if an aircraft\'s stealth is {gap} above this score it is never seen, if it is {lead} below {max} is seen and more adds nothing to that.', { ...AT, ...seen, s: pct(RADAR_BONUS) });
    }
    if (sensorRole(x.lo) === 'visual') {
      return t('Gözle arar, uçağın gizliliğinin {h} kadarı işler: o sayı bu puandan {gap} fazlaysa uçağı hiç görmez, {lead} azsa {max} görür ve daha yükseği bir şey eklemez.',
        'It searches by eye, so only {h} of an aircraft\'s stealth counts: if that is {gap} above this score it never sees the aircraft, if it is {lead} below it sees {max} and more adds nothing.', { ...AT, ...seen, h: pct(VISUAL_STEALTH) });
    }
    return t('Hedefin gizliliği bu puandan {gap} fazlaysa onu hiç görmez, {lead} azsa {max} görür ve daha yükseği bir şey eklemez; topçuya gözcülükte {p} puan yeter, üstü en çok {s} kazandırır.',
      'If a target\'s stealth is {gap} above this score it is never seen, if it is {lead} below {max} is seen and more adds nothing; for spotting artillery {p} points are enough and more gains {s} at most.', { ...AT, ...seen, s: spot });
  },
  maneuver: (x) => t('Hava savunmasından ve önleme uçağından kaçırır: {q} puanda {p} puana göre {n} daha az isabet alır; her puan sayılır.', 'Evades air defense and interceptors: at {q} points it is hit {n} less than at {p}; every point counts.', { ...AT, n: pct(1 - x.hi.evade / x.lo.evade) }),
  countermeasures: (x) => (x.cat.fire === 'kamikaze' ? t('Füzeyle önlemeyi {n} azaltır ({q} puan, {p} puana göre) ve karıştırmaya direnir: {q} puanda elektronik harp hiç işlemez.', 'Cuts interception by missiles by {n} ({q} points against {p}) and resists jamming: at {q} points electronic warfare has no effect.', { ...AT, n: pct(1 - x.hi.evade / x.lo.evade) })
    : t('Gelen füzeyi boşa çıkarır: {q} puanda {p} puana göre {n} daha az isabet alır; top mermisine işlemez, her puan sayılır.', 'Makes incoming missiles miss: at {q} points it is hit {n} less than at {p}; it does nothing against shells, and every point counts.', { ...AT, n: pct(1 - x.hi.evade / x.lo.evade) })),
  stealth: () => t('Karşı sensörün keşfinden {gap} puan yüksekse hiç görülmez, daha yükseği bir şey eklemez; eşitse görülme payı {a}, {lead} puan düşükse {max}.',
    'If it is {gap} points above the enemy sensor\'s detection it is never seen and more adds nothing; when they are equal {a} of it is seen, at {lead} points below {max}.', { ...AT, gap: STEALTH_SAFE_GAP, a: pct(detectionChance(0)), lead: FULL_LEAD, max: pct(DETECT_MAX) }),
  command: (x) => (x.cat.key === 'carrier' ? t('Hava grubu tanımlanmamış geminin uçak sayısını belirler: {p} puanda {a}, {q} puanda {b}; tanımlı hava grubunda bir şey değiştirmez.', 'Sets how many aircraft a ship without a defined air wing has: {a} at {p} points, {b} at {q}; with a defined air wing it changes nothing.',
    { ...AT, a: Math.round(CARRIER_WING.base + CARRIER_WING.perCommand * AT.p), b: Math.round(CARRIER_WING.base + CARRIER_WING.perCommand * AT.q) })
    : t('Komuta alanındaki dost ikonların ateşini artırır: {p} puanda {a}, {q} puanda {b}; iki karargâh toplanmaz, en iyisi sayılır.', 'Raises the fire of friendly icons in its command area: {a} at {p} points, {b} at {q}; two headquarters do not add up, the best one counts.', { ...AT, a: pct((HQ_FIRE * AT.p) / AT.q), b: pct(HQ_FIRE) })),
  capacity: () => t('Alanındaki dost ikonların cephane harcamasını azaltır: {p} puanda {a}, {q} puanda {b}; etkisi uzun ve art arda çatışmada görülür, ilk adımlarda değil.', 'Cuts the ammunition use of friendly icons in its area: {a} at {p} points, {b} at {q}; it shows in long and repeated battles, not in the first steps.', { ...AT, a: pct((SUPPLY_SAVING * AT.p) / AT.q), b: pct(SUPPLY_SAVING) }),
  jamming: (x) => {
    const see = (jam) => pct(netChance(AT.p, { detection: AT.p, jam }, x.real));
    return x.real ? t('Alanındaki düşman radar ve SAM keşfini düşürür ({q} puanda {d}): gizliliği o keşfe eşit bir uçağı görme payları {a} iken {p} puanda {b}, {r} puanda {c}, {q} puanda {e} olur.', 'Lowers the detection of enemy radars and SAMs in its area (by {d} at {q} points): an aircraft whose stealth equals that detection is seen {a} of the time, {b} at {p} points, {c} at {r} and {e} at {q}.',
      { ...AT, d: EW_JAM * AT.q, a: see(0), b: see(AT.p), c: see(AT.r), e: see(AT.q) })
      : t('Alanındaki düşman radar ve SAM keşfini düşürür ({q} puanda {d}); hedefin gizliliği kalan keşfin {gap} puan üstüne çıkınca daha yükseği bir şey eklemez.', 'Lowers the detection of enemy radars and SAMs in its area (by {d} at {q} points); once the target\'s stealth is {gap} points above what is left, more adds nothing.', { ...AT, d: EW_JAM * AT.q, gap: STEALTH_SAFE_GAP });
  },
};

// type: birlik karti ({ category }), balance: komitenin dengesi
export function scoreHint(type, attr, balance = {}) {
  const cat = type && unitCategory(type.category);
  if (!cat || !TEXT[attr] || !cat.attrs.includes(attr)) return '';
  return TEXT[attr]({ cat, lo: lineAt(type, attr, AT.p), hi: lineAt(type, attr, AT.q), real: balance.realWar >= 1, cohesion: Number(balance.cohesion) || 0, hits: cat.targets.vehicle > 0 || cat.targets.sea > 0 });
}
