// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Catisma penceresinin kapsam hesabi (docs/SPEC-v25.md
// 6.6-6.10): komutanlik kademeleri, adaylar, tavana sigdirma. Saf kod: DOM ve store yok (battle.js verir). Catisma soyut oyun puanidir.
import { haversineKm } from '/shared/strike.js';
import { BATTLE_SIDE_MAX, BATTLE_SIDE_ROWS_MAX, BATTLE_ITEMS_LEGACY, sideRows } from '/shared/battle-limits.js';
import { isCommand, ancestorsOf, descendantsOf } from '/shared/command.js';

export function pointOf(item) {
  const c = item && item.geometry && item.geometry.coordinates;
  return Array.isArray(c) && typeof c[0] === 'number' ? { lat: c[1], lng: c[0] } : null;
}

const pointsOf = (items) => items.map(pointOf).filter(Boolean);

function minKm(from, points) {
  let best = Infinity;
  if (from) for (const p of points) { const km = haversineKm(from, p); if (km < best) best = km; }
  return best;
}

// Iki nokta listesinin en yakin uzakligi (km); biri bossa null
export function nearestKm(a, b) {
  let best = Infinity;
  for (const p of a) best = Math.min(best, minKm(p, b));
  return Number.isFinite(best) ? best : null;
}

// Ayni kumede ustu de bulunan komutanlik ayrica yazilmaz
function topOnly(index, ids) {
  const want = new Set(ids);
  return [...want].filter((id) => !ancestorsOf(index, id).some((up) => want.has(up.id)));
}

// 6.6 yanin kademeleri: [[komutanlik kimlikleri], [bir ust], ...], kokte biter. commandId verilirse ilk kademe odur; degilse tohumun
// dogrudan komutanligi (komutanlik tohumunda kendisi). Komutanligi olmayan tohum kademe dogurmaz
export function sideLevels(index, seedIds, commandId = null) {
  const own = (id) => {
    const it = index.byId.get(id);
    if (!it) return null;
    if (isCommand(it)) return it.id;
    const up = ancestorsOf(index, id)[0];
    return up ? up.id : null;
  };
  let cur = commandId ? (isCommand(index.byId.get(commandId)) ? [commandId] : []) : topOnly(index, [...seedIds].map(own).filter(Boolean));
  const out = [];
  while (cur.length) {
    out.push(cur);
    const up = topOnly(index, cur.map((id) => { const x = ancestorsOf(index, id)[0]; return x ? x.id : id; }));
    if (up.length === cur.length && up.every((id, i) => id === cur[i])) break;
    cur = up;
  }
  return out;
}

// Komutanliklarin kendileri ve butun altlari, tekrarsiz
export function scopeItems(index, commandIds) {
  const out = new Map();
  for (const id of commandIds) {
    const head = index.byId.get(id);
    if (!head) continue;
    for (const it of [head, ...descendantsOf(index, id)]) out.set(it.id, it);
  }
  return [...out.values()];
}

// 6.7 komutanligin tohumu: kendi birligi; yoksa karsi yana (bilinmiyorsa komutanliga) en yakin savasabilen bagli birlik; yoksa null
export function commandSeed(index, commandId, points, canFight) {
  const head = index.byId.get(commandId);
  if (!isCommand(head)) return null;
  if (canFight(head)) return head;
  const ref = points.length ? points : pointsOf([head]);
  let best = null;
  let bestKm = Infinity;
  for (const it of descendantsOf(index, commandId)) {
    if (!canFight(it)) continue;
    const km = minKm(pointOf(it), ref);
    if (!best || km < bestKm) { best = it; bestKm = km; }
  }
  return best;
}

// 6.10 tek secici: once tohumlar, sonra karsi yana en yakindan uzaga; oge VE satir tavanina sigmayan ilk birlikten sonrakiler de
// denenir. Tavan asilmiyorsa hepsi. Donen { ids (adaylarin sirasiyla), left, byItems, byRows }. other: karsi yanin noktalari
export function fitSide(candidates, seeds, other, { types, max = BATTLE_SIDE_MAX, rowsMax = BATTLE_SIDE_ROWS_MAX, legacy = BATTLE_ITEMS_LEGACY } = {}) {
  const rowsOf = new Map(candidates.map((it) => [it.id, sideRows(it, types)]));
  const total = candidates.reduce((n, it) => n + rowsOf.get(it.id), 0);
  if (candidates.length <= max && (candidates.length <= legacy || total <= rowsMax)) {
    return { ids: candidates.map((it) => it.id), left: 0, byItems: 0, byRows: 0 };
  }
  const km = new Map(candidates.map((it) => [it.id, other.length ? minKm(pointOf(it), other) : 0]));
  const order = [...candidates].sort((x, y) => (seeds.has(y.id) - seeds.has(x.id)) || (km.get(x.id) - km.get(y.id)));
  const taken = new Set();
  let rows = 0;
  let byItems = 0;
  let byRows = 0;
  for (const it of order) {
    const r = rowsOf.get(it.id);
    if (taken.size >= max) { byItems += 1; continue; }
    if (taken.size >= legacy && rows + r > rowsMax) { byRows += 1; continue; }
    taken.add(it.id);
    rows += r;
  }
  return { ids: candidates.filter((it) => taken.has(it.id)).map((it) => it.id), left: byItems + byRows, byItems, byRows };
}

// 6.6, 6.9 iki yanin listesi. st: { seeds, picked, removed, commands } ({ a, b } kumeleri; commands commandA / commandB).
// levels { a, b }: 0 yalniz secilenler, 1 komutanlik, 2+ bir ust. Aday = tohum ve kapsam, eksi cikarilanlar, eksi karsi yan, eksi
// savasamayanlar. Elle eklenen (picked) tavana sigdirmaya girmez, sessizce baskasini dusurmez. Kapsam kendiliginden genislemez
export function computeSides(st, levels, { index, types, canFight }) {
  const get = (id) => index.byId.get(id);
  const base = (side) => {
    const level = levels[side] > 0 ? sideLevels(index, st.seeds[side], st.commands[side]) : [];
    const commands = level.length ? level[Math.min(levels[side], level.length) - 1] : [];
    const out = new Map();
    for (const id of st.seeds[side]) { const it = get(id); if (it) out.set(id, it); }
    for (const it of scopeItems(index, commands)) out.set(it.id, it);
    for (const id of st.removed[side]) out.delete(id);
    return { commands, items: [...out.values()] };
  };
  const own = (side) => new Set([...st.seeds[side], ...st.picked[side]].filter((id) => !st.removed[side].has(id)));
  const sideOf = (side, blocked, other) => {
    const { commands, items } = base(side);
    const free = items.filter((it) => !blocked.has(it.id));
    const list = free.filter(canFight);
    const unable = free.filter((it) => !canFight(it) && !isCommand(it)).length;
    const fit = fitSide(list, st.seeds[side], other, { types });
    const ids = [...fit.ids];
    const had = new Set(ids);
    let back = 0; // kirpilip elle geri eklenen
    const names = new Set(list.map((it) => it.id));
    for (const id of st.picked[side]) {
      if (had.has(id) || st.removed[side].has(id) || blocked.has(id) || !canFight(get(id))) continue;
      ids.push(id);
      if (names.has(id)) back += 1;
    }
    return { ids, commands, unable, left: fit.left - back, byItems: fit.byItems, byRows: fit.byRows };
  };
  const bItems = base('b').items.filter(canFight);
  const a = sideOf('a', own('b'), pointsOf(bItems));
  const b = sideOf('b', new Set(a.ids), pointsOf(a.ids.map(get)));
  return { a, b };
}
