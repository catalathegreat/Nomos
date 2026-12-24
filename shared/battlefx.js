// Catisma animasyonu zaman cizelgesi (docs/SPEC-v5.md 8). Saf fonksiyon: sunucu yayin icin, istemci "Haritada izle" ve
// "Taraf gozuyle bak" icin ayni koddan kurar. Delegeye gidecek gorunum yalniz fxView'den gecer: kimlik, ad, sayi tasimaz.
import { BATTLE_SIDE_MAX } from './battle-limits.js';

const ROUND_MS = 2600;
const ROUND_MIN_MS = 900;
const TOTAL_MS = 16000;
// Temasa ilerleme (docs/SPEC-v11.md karar 2): atislardan once ikonlarin yuruyusu bu kadar surer
export const FX_MARCH_MS = 2400;
const MOVES_MAX = 2 * BATTLE_SIDE_MAX; // SPEC-v25 6.3: iki yanin butun ikonlari
const VIA_MAX = 24; // SPEC-v12 3.2: bir yuruyusun ara noktalari (sema ile ayni sinir)

export function fxRoundMs(rounds) {
  return Math.max(ROUND_MIN_MS, Math.min(ROUND_MS, Math.round(TOTAL_MS / Math.max(1, rounds))));
}

function pointOf(item) {
  const c = item && item.geometry && item.geometry.coordinates;
  return Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? [c[1], c[0]] : null;
}

// Rapordaki yuruyusler (report.moves: [{ itemId, from: [lng, lat], to: [lng, lat] }]): haritada hala duran ikonlar icin
// [{ itemId, from: [lat, lng], to: [lat, lng] }]. Bozuk kayit atlanir.
// SPEC-v12 3.2: denizin cevresinden dolasan yuruyus ara noktalarini da tasir (via: [[lat, lng], ...]); alani olmayan
// yuruyus eskisiyle birebir ayni cikar.
function marchOf(report, at) {
  const pair = (c) => (Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? [c[1], c[0]] : null);
  const out = [];
  for (const m of Array.isArray(report && report.moves) ? report.moves.slice(0, MOVES_MAX) : []) {
    if (!m || typeof m.itemId !== 'string' || !at.get(m.itemId)) continue;
    const from = pair(m.from);
    const to = pair(m.to);
    if (!from || !to) continue;
    const via = (Array.isArray(m.via) ? m.via.slice(0, VIA_MAX) : []).map(pair).filter(Boolean);
    out.push({ itemId: m.itemId, from, to, ...(via.length ? { via } : {}) });
  }
  return out;
}

// report.replay + harita ikonlari: konumlu zaman cizelgesi. Konumu olmayan ikonun atisi duser. Rapor oynatilamiyorsa null.
// SPEC-v11: rapor yuruyus tasiyorsa (report.moves) cizelgeye moves ve marchMs eklenir, ilerleyen ikonun atislari varis
// noktasindan cizilir, sure yuruyus kadar uzar. moves tasimayan raporda cikti eskisiyle birebir aynidir.
export function fxTimeline(report, items) {
  const replay = report && report.replay;
  const at = new Map((items || []).map((it) => [it.id, pointOf(it)]));
  const moves = marchOf(report, at);
  if (!replay || !Array.isArray(replay.rounds) || !replay.rounds.length || !replay.rounds.some((r) => r.shots.length)) {
    // Atis yoksa izlenecek tek sey yuruyustur; o da yoksa rapor oynamaz
    if (!moves.length) return null;
    return { reportId: report.id, mode: 'battle', roundMs: fxRoundMs(1), durationMs: FX_MARCH_MS, rounds: [], ends: [], moves, marchMs: FX_MARCH_MS };
  }
  for (const m of moves) at.set(m.itemId, m.to);
  const roundMs = fxRoundMs(replay.rounds.length);
  const rounds = replay.rounds.map((r) => ({
    shots: (r.shots || []).filter((x) => at.get(x.from) && at.get(x.to)).map((x) => ({
      fromId: x.from, toId: x.to, from: at.get(x.from), to: at.get(x.to), fx: x.fx, power: x.power, air: !!x.air, far: x.far || 0,
    })),
    downs: (r.downs || []).filter((id) => at.get(id)).map((id) => ({ itemId: id, at: at.get(id) })),
  }));
  const ends = (replay.ends || []).filter((x) => at.get(x.itemId)).map((x) => ({ itemId: x.itemId, at: at.get(x.itemId), fate: x.fate }));
  const march = moves.length ? FX_MARCH_MS : 0;
  return {
    reportId: report.id, mode: report.mode === 'strike' ? 'strike' : 'battle', roundMs, durationMs: march + roundMs * rounds.length, rounds, ends,
    ...(moves.length ? { moves, marchMs: march } : {}),
  };
}

// Gizli ucu olan atislar birlesir ve sira kalkar: gizli ikon sayisi satir sayisindan, gucu siradan okunmasin
function mergeShots(shots) {
  const merged = new Map();
  for (const x of shots) {
    const key = JSON.stringify([x.from, x.to, x.fx, x.air, x.far]);
    const same = merged.get(key);
    if (same) same.power = Math.max(same.power, x.power);
    else merged.set(key, { ...x });
  }
  return [...merged.keys()].sort().map((k) => merged.get(k));
}

// canSee(itemId): bu goruntuleyici ogeyi goruyor mu. Gorunmeyen uc null olur: gizli topcunun yeri mermiden okunmaz, delege yalniz
// dusen mermiyi gorur. Iki ucu da gizli atis hic gitmez; goruntuleyiciye gosterecek bir sey yoksa null doner.
// SPEC-v11: goremedigi ikonun yuruyusu gitmez. Hicbir yuruyusu goremeyen goruntuleyicinin cizelgesi yuruyus suresini de
// tasimaz (atislar hemen baslar): gizli bir ikonun ilerledigi bekleme suresinden okunmasin.
export function fxView(timeline, canSee, { keepIds = false } = {}) {
  if (!timeline) return null;
  let visible = false;
  const rounds = timeline.rounds.map((r) => {
    const shots = r.shots.flatMap((x) => {
      const from = canSee(x.fromId) ? x.from : null;
      const to = canSee(x.toId) ? x.to : null;
      if (!from && !to) return [];
      visible = true;
      return [{ ...(keepIds ? { fromId: x.fromId, toId: x.toId } : {}), from, to, fx: x.fx, power: x.power, air: x.air, far: x.far }];
    });
    const downs = (r.downs || []).filter((x) => canSee(x.itemId)).map((x) => ({ ...(keepIds ? { itemId: x.itemId } : {}), at: x.at }));
    return { shots: keepIds ? shots : mergeShots(shots), downs };
  });
  const ends = timeline.ends.filter((x) => canSee(x.itemId)).map((x) => ({ ...(keepIds ? { itemId: x.itemId } : {}), at: x.at, fate: x.fate }));
  const moves = (Array.isArray(timeline.moves) ? timeline.moves : []).filter((x) => canSee(x.itemId))
    .map((x) => ({ ...(keepIds ? { itemId: x.itemId } : {}), from: x.from, to: x.to, ...(Array.isArray(x.via) && x.via.length ? { via: x.via } : {}) }));
  if (!visible && !ends.length && !moves.length) return null;
  const march = moves.length ? timeline.marchMs || 0 : 0;
  return {
    ...(keepIds ? { reportId: timeline.reportId } : {}),
    mode: timeline.mode, roundMs: timeline.roundMs, durationMs: timeline.durationMs - (timeline.marchMs || 0) + march, rounds, ends,
    ...(moves.length ? { moves, marchMs: march } : {}),
  };
}
