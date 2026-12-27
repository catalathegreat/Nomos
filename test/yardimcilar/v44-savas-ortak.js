// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 1.2 ve 1.4 testlerinin ortak kurulumu: iki dusman taraf,
// verilen su kurali ve gercek on adim (server/war-runner.js; motor iscide). Sayilar kurgudur.
import { applyOp, makeProfile, newSessionData } from '../../server/ops.js';
import { createWarRunner } from '../../server/war-runner.js';
import { terrainForBattle } from '../../server/battle-terrain.js';
import { simulateBattle, haversineKm } from '../../shared/combat.js';
import { pathSamples, waterRun } from '../../shared/advance.js';
import { captureState } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
export const KM = 1 / (111.195 * Math.cos((39 * Math.PI) / 180)); // 39. enlemde bir km'nin boylami

// wet(p): nokta suda mi. Doner: motorun arazi yuzu (server/terrain.js ile ayni bicim, agsiz)
export function land(wet = () => false) {
  return {
    simulateBattle,
    pathWater: async (from, to) => {
      const { points, stepKm } = pathSamples(from, to);
      return { ...waterRun(points.map(wet), stepKm), approx: false };
    },
    pairTerrain: async (p, q) => ({
      available: true, distanceKm: Math.round(haversineKm(p, q) * 100) / 100, elevA: 50, elevB: 50, slopeDeg: 0, losClear: true, losPartial: false, losShare: 1,
      ruggedA: 0, ruggedB: 0, urbanA: false, urbanB: false, waterA: wet(p), waterB: wet(q), waterKm: waterRun(pathSamples(p, q).points.map(wet), 0.5).waterKm,
    }),
  };
}

export function theatre(wet) {
  const admin = makeProfile({ username: 'masa', displayName: 'Masa', role: 'admin', passHash: HASH });
  const s = newSessionData({ name: 'Savaş', admin });
  const history = createHistory();
  const tab = 'sekmeAnahtari_v44w02';
  let now = 1e6;
  const act = (kind, payload = {}, ctx = {}) => {
    const before = captureHistory(s, captureState(s));
    const op = { kind, ...payload };
    const res = applyOp(s, admin, op, ctx);
    history.record(s, { profile: admin, tab, op, res, before, now: (now += 5000) });
    return res;
  };
  const undo = () => applyOp(s, admin, { kind: 'history:undo' }, { history: history.forTab(s, admin, tab) });
  const layer = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = act('faction:create', { faction: { name: 'Kuzey' } }).data.faction.id;
  const fb = act('faction:create', { faction: { name: 'Güney' } }).data.faction.id;
  act('faction:relation', { a: fa, b: fb, relation: 'hostile' });
  const type = (name, category) => act('unitType:create', { unitType: { name, category } }).data.unitType.id;
  const T = { inf: type('Piyade', 'infantry'), tank: type('Tank', 'tank'), ship: type('Gemi', 'warship') };
  const put = (title, factionId, x, forces, { y = 0, ...extra } = {}) => act('item:create', { item: {
    type: 'marker', layerId: layer.id, title, factionId, geometry: { type: 'Point', coordinates: [35 + x * KM, 39 + y / 111.195] },
    forces: Object.entries(forces).map(([k, count]) => ({ typeId: T[k], count })), ...extra } }).data.item.id;
  const of = (id) => s.items.find((x) => x.id === id);
  const at = (id) => ({ lng: of(id).geometry.coordinates[0], lat: of(id).geometry.coordinates[1] });
  const kmOf = (a, b) => haversineKm(typeof a === 'string' ? at(a) : a, typeof b === 'string' ? at(b) : b);
  const war = land(wet);
  const runner = createWarRunner();
  const simulate = async (sideA, sideB, extra = {}) => {
    const op = { kind: 'battle:simulate', sideA, sideB, rounds: 12, seed: 5, ...extra };
    const ctx = {};
    await runner.prepare({ s, sid: 'v44', op, ctx, war, terrainForBattle });
    return applyOp(s, admin, op, ctx).data.battle;
  };
  return { s, admin, act, undo, fa, fb, T, put, of, at, kmOf, simulate, war };
}
export const plain = ({ id, createdAt, ...rest }) => rest; // eslint-disable-line no-unused-vars
export const lostOf = (r, side) => r.sides[side].units.reduce((n, u) => n + u.lines.reduce((m, l) => m + l.lost, 0), 0);
