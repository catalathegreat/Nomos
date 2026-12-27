// SPEC-v13 M-1: temasa ilerleme planinin esdegerlik senaryolari (belirlenimci, tohumlu). Kurgusal MUN kriz oyunu: ikonlar
// rastgele oyun birlikleridir, gercek silah verisi yoktur. test/fixtures/v13-advance-taban.json duzeltmeden ONCEKI kodla
// bu ureteciyle yazildi; ureteci degistirirsen fiksturu de eski kodla yeniden uretmen gerekir (bu yuzden dokunma).
import { createHash } from 'node:crypto';
import { UNIT_CATEGORIES, defaultScores } from '../../shared/units.js';
import { haversineKm } from '../../shared/strike.js';

export const ADV_TYPES = UNIT_CATEGORIES.map((c) => ({
  id: c.key, name: c.key, category: c.key, scores: defaultScores(c.key), multiplier: 1, rangeKm: null, targets: null,
}));
const LAND = ['infantry', 'tank', 'artillery', 'mortar', 'hq', 'logistics', 'ew', 'sam', 'fighter', 'warship']
  .filter((k) => ADV_TYPES.some((t) => t.id === k));

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// n senaryo: [{ i, sides }] (sides planAdvance girdisi). Ucte biri tek yan Taarruz, kalani iki yan Taarruz agirlikli
export function advanceScenarios(n, seed = 1311) {
  const R = mulberry32(seed);
  const pick = (a) => a[Math.floor(R() * a.length)];
  const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
  const out = [];
  for (let i = 0; i < n; i++) {
    const base = { lat: int(-50, 50), lng: int(-170, 170) };
    const spread = pick([0.3, 0.6, 1.2, 2.5]);
    const mk = (id, side) => ({
      itemId: id,
      lat: base.lat + (R() - 0.5) * spread,
      lng: base.lng + (R() - 0.5) * spread + (side ? spread / 3 : 0),
      lines: Array.from({ length: int(1, 2) }, () => ({ typeId: pick(LAND), count: pick([0, 1, 10, 10]) })),
      ...(R() < 0.1 ? { fort: 'trench' } : {}), ...(R() < 0.08 ? { reserve: true } : {}),
    });
    const A = Array.from({ length: int(1, 6) }, (_, k) => mk(`a${k}`, 0));
    const B = Array.from({ length: int(1, 6) }, (_, k) => mk(`b${k}`, 1));
    const postures = pick([['attack', 'attack'], ['attack', 'attack'], ['attack', 'defend'], ['defend', 'attack'], ['attack', 'dug_in']]);
    out.push({ i, sides: [{ posture: postures[0], units: A }, { posture: postures[1], units: B }] });
  }
  return out;
}

// Planin karsilastirilabilir izi: moves + stayed + positions. gap: false ise gapKm alanlari izden cikarilir
export function planPrint(plan, { gap = true } = {}) {
  const moves = plan.moves.map((m) => {
    if (gap) return m;
    const { gapKm, ...rest } = m;
    return rest;
  });
  const positions = [...plan.positions].sort((x, y) => (x[0] < y[0] ? -1 : 1));
  const body = JSON.stringify({ moves, stayed: plan.stayed, positions, attacking: plan.attacking });
  return createHash('sha1').update(body).digest('hex').slice(0, 16);
}

// Ilerleyenin menzili (planin hedefledigi): manevra ikonu en kisa dogrudan, destek ikonu en kisa dolayli menzil
export function moverReach(info) {
  const r = info.kind === 'manoeuvre' ? info.direct : info.kind === 'support' ? info.indirect : Infinity;
  return Math.max(0.5, r);
}

// Kusur sinifi (eski kodun ciktisindan, ic duruma bakmadan): karsi yana yuruyen bir ikonun hedefi, ondan SONRA kaydedilen
// bir yuruyusle yerinden kalkmis mi (moved), ve bu ilerleyeni menzil disinda birakmis mi (defect). sides: senaryo girdisi.
export function planDefects(plan, sides, classify) {
  const sideOf = new Map();
  const unitOf = new Map();
  sides.forEach((s, k) => s.units.forEach((u) => { sideOf.set(u.itemId, k); unitOf.set(u.itemId, u); }));
  const types = new Map(ADV_TYPES.map((t) => [t.id, t]));
  const index = new Map(plan.moves.map((m, k) => [m.itemId, k]));
  let moved = false;
  let defect = false;
  plan.moves.forEach((m, k) => {
    if (m.follow || sideOf.get(m.itemId) === sideOf.get(m.targetId)) return;
    const later = index.has(m.targetId) && index.get(m.targetId) > k;
    if (!later) return;
    moved = true;
    const d = haversineKm(m.to, plan.positions.get(m.targetId));
    if (d > moverReach(classify(unitOf.get(m.itemId), types)) + 1e-6) defect = true;
  });
  return { moved, defect };
}
