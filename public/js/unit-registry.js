// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birlik eylemleri kaydi (docs/SPEC-v25.md 7.2, 7.3, 12.2).
// Yaprak modul (ice aktarmasi yok): panels/forces.js de okur. Kollar registerUnitAction'i unit-actions.js'ten alir.

const actions = new Map(); // id -> { id, order, build }

// 7.2: coklu panelde yer ve sira. 100'den kucuk birincil, otekiler yan ("⋯" altinda, telefonda). Listede olmayan kimlik kendi order
// degeriyle yerlesir.
const MULTI_ORDER = { attack: 10, merge: 20, attach: 30, strike: 110, split: 120, command: 130, group: 140 };
// 7.3: tekli birlikte tek satir (SPEC-v28 1.1: "Ikiye bol" bolmenin hemen yaninda)
const SINGLE_ORDER = { split: 10, splitHalf: 15, attach: 20, attack: 30 };
const SECONDARY_FROM = 100;

// build({ ids, items, place: 'multi' | 'single' }) -> dugme dugumu ya da null (bu secimde yok). order kucukten buyuge; ayni id yenisiyle degisir
export function registerUnitAction(action) {
  if (!action || typeof action.id !== 'string' || !action.id || typeof action.build !== 'function') return;
  actions.set(action.id, { id: action.id, order: Number(action.order) || 0, build: action.build });
}

function placeOf(a, place) {
  const table = place === 'single' ? SINGLE_ORDER : MULTI_ORDER;
  if (Object.hasOwn(table, a.id)) return table[a.id];
  // tekli satirda yalniz uc eylem birincildir
  return place === 'single' ? SECONDARY_FROM + a.order : a.order;
}

function builtActions(query) {
  const place = query && query.place;
  const out = [];
  for (const a of [...actions.values()].map((x) => ({ ...x, at: placeOf(x, place) })).sort((x, y) => x.at - y.at)) {
    try {
      const node = a.build(query);
      if (node) out.push({ node, at: a.at });
    } catch (e) {
      console.error(`[birlik] ${a.id} dugmesi kurulamadi`, e);
    }
  }
  return out;
}

// SPEC-v46 O11: birlik panelinin basindaki not (yalniz masanin modulu kaydeder: pocket.js). sig: degisince panel yeniden cizilir
let note = null;
export const registerUnitNote = (x) => { note = x; };
export const unitNote = (item) => (note ? note.build(item) : null);
export const unitNoteSig = () => (note ? note.sig() : null);

// Paneller cagirir: sirali dugumler
export function unitActionNodes(query) {
  return builtActions(query).map((x) => x.node);
}

// 7.2: { primary, secondary } sirali dugumler
export function unitActionGroups(query) {
  const all = builtActions(query);
  return { primary: all.filter((x) => x.at < SECONDARY_FROM).map((x) => x.node), secondary: all.filter((x) => x.at >= SECONDARY_FROM).map((x) => x.node) };
}
