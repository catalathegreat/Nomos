// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Catisma penceresindeki "Kabaca güç" onizlemesinin saf kismi
// (docs/SPEC-v36.md 6.6, v50). Kural ve katsayi burada YOK: sayiyi savas motorunun kendisi (shared/combat.js simulateBattle) verir, bu
// dosya yalniz buyuk secimi kucultur (slimBattle) ve birkac denemeyi tek orana indirir (strengthOf). Onizleme hicbir sey saklamaz.
import { haversineKm } from '../shared/strike.js';
import { combatValue, unitCategory } from '../shared/units.js';

export const PREVIEW_UNITS = 16; // yan basina bundan cok birlik yakinligina gore birlestirilir
export const RATIO_MAX = 20;
const RATIO_LEAN = 0.05; // kayiplar basa basken kazanan yana yazilan en kucuk fark
const LOSS_FLOOR = 0.2; // yuzde: kaybi olmayan yanda oran sonsuza gitmesin

const pointOf = (it) => ({ lat: it.geometry.coordinates[1], lng: it.geometry.coordinates[0] });
const strList = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

// Sorti secimi gemideki sayiya islenir: birlesen ikonun secimi ayrica tasinmaz
function rowsOf(it, sorties) {
  const own = sorties && typeof sorties === 'object' ? sorties[it.id] : null;
  return (it.forces || []).filter((x) => x && x.count > 0).map((x) => {
    if (!Array.isArray(x.embarked)) return { typeId: x.typeId, count: x.count };
    const sel = own && typeof own === 'object' ? own[x.typeId] : null;
    const embarked = x.embarked.map((e) => {
      const n = sel && typeof sel === 'object' ? sel[e.typeId] : undefined;
      return { ...e, count: Number.isInteger(n) && n >= 0 ? Math.min(n, e.count) : e.count };
    });
    return { typeId: x.typeId, count: x.count, embarked };
  });
}

// Birlesebilenler ayni bolukte: ihtiyat, tahkimat, deniz ya da kara
function kindOf(it, types, reserve) {
  const sea = (it.forces || []).some((x) => { const u = types.get(x.typeId); const c = u && x.count > 0 ? unitCategory(u.category) : null; return !!c && c.group === 'sea'; });
  return `${reserve.has(it.id) ? 1 : 0}|${it.fort || ''}|${sea ? 1 : 0}`;
}

// Birbirine en uzak tohumlar, sonra en yakin tohuma katilma. Belirlenimci: ayni secim ayni kumeler
function cluster(items, k) {
  if (items.length <= k) return items.map((x) => [x]);
  const at = items.map(pointOf);
  const seeds = [0];
  const near = at.map((p) => haversineKm(p, at[0]));
  while (seeds.length < k) {
    let far = 0;
    for (let i = 1; i < near.length; i++) if (near[i] > near[far]) far = i;
    if (!(near[far] > 0)) break;
    seeds.push(far);
    at.forEach((p, i) => { near[i] = Math.min(near[i], haversineKm(p, at[far])); });
  }
  const out = seeds.map(() => []);
  at.forEach((p, i) => {
    let best = 0;
    let km = Infinity;
    seeds.forEach((s, j) => { const d = haversineKm(p, at[s]); if (d < km) { km = d; best = j; } });
    out[best].push(items[i]);
  });
  return out.filter((x) => x.length);
}

// Kumenin tek ikonu: yeri ortaya en yakin uyeninki, sayilari toplam, durumu savas degeriyle agirlikli
function mergeUnits(list, types, sorties) {
  const worth = list.map((it) => (it.forces || []).reduce((n, x) => { const u = types.get(x.typeId); return n + (u && x.count > 0 ? x.count * combatValue(u) : 0); }, 0) || 1);
  const sum = worth.reduce((n, w) => n + w, 0);
  const mean = (f) => list.reduce((n, it, i) => n + f(it) * worth[i], 0) / sum;
  const most = (key) => mean((it) => (it[key] === true ? 1 : 0)) > 0.5;
  const mid = { lat: mean((it) => pointOf(it).lat), lng: mean((it) => pointOf(it).lng) };
  const lead = list.reduce((m, it) => (haversineKm(pointOf(it), mid) < haversineKm(pointOf(m), mid) ? it : m));
  const rows = new Map();
  for (const it of list) {
    for (const x of rowsOf(it, sorties)) {
      const was = rows.get(x.typeId);
      if (!was) { rows.set(x.typeId, x); continue; }
      was.count += x.count;
      for (const e of x.embarked || []) {
        was.embarked = was.embarked || [];
        const same = was.embarked.find((y) => y.typeId === e.typeId);
        if (same) same.count += e.count; else was.embarked.push(e);
      }
    }
  }
  return {
    ...lead, forces: [...rows.values()], ammo: mean((it) => (Number.isFinite(it.ammo) ? it.ammo : 100)), veterancy: Math.round(mean((it) => it.veterancy || 0)),
    cutOff: most('cutOff'), shaken: most('shaken'),
  };
}

// Buyuk secimde yakin birlikler tek ikon olur: motor ve arazi isi yan basina en cok PREVIEW_UNITS ikonla. Donen { s, op, merged }; s yalniz okunur
// bir kopyadir (oturum degismez). Kucuk secimde verilenler aynen doner
export function slimBattle(s, op, max = PREVIEW_UNITS) {
  const want = { A: strList(op.sideA), B: strList(op.sideB) };
  if (want.A.length <= max && want.B.length <= max) return { s, op, merged: false };
  const types = new Map((s.unitTypes || []).map((u) => [u.id, u]));
  const byId = new Map(s.items.map((it) => [it.id, it]));
  const next = { ...op };
  const gone = new Set();
  const made = [];
  for (const key of ['A', 'B']) {
    const items = [...new Set(want[key])].map((id) => byId.get(id)).filter((it) => it && it.geometry && Array.isArray(it.geometry.coordinates) && typeof it.geometry.coordinates[0] === 'number');
    if (items.length <= max) continue;
    const reserve = new Set(strList(op[`reserve${key}`]));
    const kinds = new Map();
    for (const it of items) { const k = kindOf(it, types, reserve); if (!kinds.has(k)) kinds.set(k, []); kinds.get(k).push(it); }
    const list = [...kinds.values()].flatMap((g) => cluster(g, Math.max(1, Math.round((g.length / items.length) * max)))).map((g) => mergeUnits(g, types, op.sorties));
    for (const it of items) gone.add(it.id);
    made.push(...list);
    next[`side${key}`] = list.map((it) => it.id);
    if (reserve.size) next[`reserve${key}`] = list.filter((it) => reserve.has(it.id)).map((it) => it.id);
  }
  // Birlesmeyen yanin gemilerindeki sorti secimi oldugu gibi kalir; birlesenlerinki sayilara islendi
  if (op.sorties && typeof op.sorties === 'object') {
    next.sorties = Object.fromEntries(Object.entries(op.sorties).filter(([id]) => !gone.has(id)));
    if (!Object.keys(next.sorties).length) delete next.sorties;
  }
  return { s: { ...s, items: [...s.items.filter((it) => !gone.has(it.id)), ...made] }, op: next, merged: true };
}

// Deneme sayisi: kalabalik catismada sans birbirini goturur, tek deneme yeter
export function triesFor(input) {
  const rows = (input.sides || []).reduce((n, x) => n + x.units.reduce((m, u) => m + u.lines.length, 0), 0);
  return rows <= 80 ? 5 : rows <= 200 ? 3 : 1;
}

// Motorun raporlarindan guc orani (A / B). Kare yasasi: kayip yuzdelerinin oraninin karekoku; kazananla celisirse kazanan yana yaslanir.
// silent: hicbir denemede kimse kayip vermedi (menzil disi)
export function strengthOf(reports) {
  let [a, b, win] = [0, 0, 0];
  for (const r of reports) {
    a += r.sides[0].lossPct;
    b += r.sides[1].lossPct;
    win += r.summary.winner === r.sides[0].key ? 1 : r.summary.winner === r.sides[1].key ? -1 : 0;
  }
  const n = reports.length || 1;
  if (!(a + b > 0)) return { ratio: 1, silent: true };
  let ratio = Math.sqrt(Math.max(LOSS_FLOOR, b / n) / Math.max(LOSS_FLOOR, a / n));
  const lean = 1 + RATIO_LEAN + (Math.abs(win) / n) * RATIO_LEAN;
  if (win > 0) ratio = Math.max(ratio, lean);
  if (win < 0) ratio = Math.min(ratio, 1 / lean);
  return { ratio: Math.min(RATIO_MAX, Math.max(1 / RATIO_MAX, ratio)), silent: false };
}

// input: battleInput'un motor girdisi. Tohumlar sabittir: ayni secim ayni sayiyi verir
export function previewStrength(input, simulateBattle) {
  const reports = [];
  for (let i = 0; i < triesFor(input); i++) reports.push(simulateBattle({ ...input, seed: 101 + i * 7717 }));
  return strengthOf(reports);
}
