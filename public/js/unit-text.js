// Zorby Map: kurgusal Model BM kriz haritasi. Birlik turu, taraf ve ikonun kuvvet ozetinin yazimi (SPEC-v44 3.4 ile battle.js'ten ayrildi):
// agac, bag cizgileri ve paneller catisma penceresi yuklenmeden bunlari okur. Zararsiz arayuz kodu.
import { store } from './store.js';
import { localeCompare } from './map.js';
import { t, label, pick } from '/shared/i18n.js';
import { RELATIONS, unitCategory, combatValue } from '/shared/units.js';
import { wingReachKm, canEmbark } from '/shared/airwing.js';
import { normalizeBalance } from '/shared/strike.js';

const LOCALE = t('tr-TR', 'en-GB');

// SPEC-v25 6.12: buyuk pencere cizilirken tur dizini bir kez kurulur (battle.js indexed)
export let typeMap = null;
export function withTypeMap(fn) {
  typeMap = new Map((store.raw.unitTypes || []).map((x) => [x.id, x]));
  try { return fn(); } finally { typeMap = null; }
}

// Motorun normalizeBalance'i: eksik ya da sayi olmayan alan ("" dahil) varsayilan, sayi sinira cekilir
export function balanceOf() {
  return normalizeBalance(store.raw.balance || (store.raw.session && store.raw.session.balance) || {});
}

export function fmtNum(n, digits = 0) {
  return (Number(n) || 0).toLocaleString(LOCALE, { maximumFractionDigits: digits });
}

export function factionList() {
  return [...(store.raw.factions || [])].sort((a, b) => ((a.order || 0) - (b.order || 0)) || localeCompare(a.name || '', b.name || ''));
}

export function factionById(id) {
  return (store.raw.factions || []).find((f) => f.id === id) || null;
}

export function factionName(f) {
  return (f && f.name) || t('(adsız taraf)', '(unnamed party)');
}

export function unitTypeList() {
  return [...(store.raw.unitTypes || [])].sort((a, b) => localeCompare(pick(a, 'name'), pick(b, 'name')));
}

export function unitTypeById(id) {
  if (typeMap) return typeMap.get(id) || null;
  return (store.raw.unitTypes || []).find((u) => u.id === id) || null;
}

export function unitTypeName(u) {
  return pick(u, 'name') || t('(adsız birlik)', '(unnamed unit)');
}

export function categoryLabel(key) {
  return label(unitCategory(key)) || key || '';
}

export function relationLabel(key) {
  return label(RELATIONS.find((r) => r.key === key)) || key || '';
}

// Ogenin birlik ozeti. supportKm: atis bicimi "direct" olmayan satirlarin en uzun menzili (menzilli destek). Karargahin menzili
// komuta alanidir (SPEC-v8 2. asama): ates menziline girmez, commandKm olarak ayri doner. Ikmal birliginin menzili ikmal
// alanidir (SPEC-v8 8): supplyKm. Elektronik harbin menzili karistirma alanidir (SPEC-v9 1.3): jamKm.
// Duzeltme U-3: hava grubu tanimli ucak gemisinin menzili gemideki hava araclarinin en uzunu, degerine hava araclari katilir
export function forceStats(item) {
  const out = { lines: 0, count: 0, value: 0, maxKm: 0, supportKm: 0, commandKm: 0, supplyKm: 0, jamKm: 0 };
  for (const line of (item && item.forces) || []) {
    const count = Number(line.count) || 0;
    out.lines++;
    out.count += count;
    const u = unitTypeById(line.typeId);
    if (!u || count <= 0) continue;
    out.value += count * combatValue(u);
    const reach = wingReachKm(line, store.raw.unitTypes || []);
    if (reach !== null) {
      for (const e of line.embarked) {
        const a = e ? unitTypeById(e.typeId) : null;
        if (canEmbark(a) && Number(e.count) > 0) out.value += Number(e.count) * combatValue(a);
      }
    }
    const km = reach !== null ? reach : Number(u.rangeKm) || 0;
    const cat = unitCategory(u.category);
    if (cat && cat.fire === 'command') {
      out.commandKm = Math.max(out.commandKm, km);
      continue;
    }
    if (cat && cat.fire === 'support') {
      out.supplyKm = Math.max(out.supplyKm, km);
      continue;
    }
    if (cat && cat.fire === 'jammer') {
      out.jamKm = Math.max(out.jamKm, km);
      continue;
    }
    out.maxKm = Math.max(out.maxKm, km);
    if (cat && cat.fire !== 'direct') out.supportKm = Math.max(out.supportKm, km);
  }
  return out;
}

export function canFight(item) {
  return !!(item && item.type === 'marker' && item.factionId && factionById(item.factionId)
    && (item.forces || []).some((x) => x.count > 0 && unitTypeById(x.typeId)));
}
