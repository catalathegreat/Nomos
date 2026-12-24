// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Catismanin yan tavanlari (docs/SPEC-v25.md 2.4, 6.1).
// Sunucu (ops-war.js) ve istemci (battle.js, attack.js) ayni sayilari kullanir. Saf kod.
// 40 ve alti ogede yalniz oge tavani gecerlidir (v24'te gecerli her catisma gecerli kalir); ustunde satir tavani da sorulur.
import { isCarrierType } from './airwing.js';

export const BATTLE_SIDE_MAX = 120; // yan basina oge
export const BATTLE_SIDE_ROWS_MAX = 1800; // 40'tan cok ogede yan basina birlik satiri
export const BATTLE_ITEMS_LEGACY = 40; // bu sayiya kadar satir tavani yok
// Uzaktan vurusta vuran siniri (6.1). Olcum (Kasim 2026): 120 vuran x 15 satir karma, 120 savunan ikona karsi 11,5 sn; 12 turluk hava
// grubu tasiyan 120 gemi 7,9 sn; ikisi de 120 sn'lik hesap sinirinin ucte birinin (40 sn) altinda. 40 ustunde satir tavani da gecerlidir
export const STRIKE_SHOOTERS_MAX = BATTLE_SIDE_MAX;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const typeMap = (unitTypes) => (unitTypes instanceof Map ? unitTypes : new Map((unitTypes || []).map((u) => [u.id, u])));

// Ogenin motora giren satir sayisi: sayisi > 0 ve turu katalogda; wings acikken ucak gemisi satirinin hava grubundaki turler de
export function sideRows(item, unitTypes, { wings = true } = {}) {
  const types = typeMap(unitTypes);
  let n = 0;
  for (const row of isObj(item) && Array.isArray(item.forces) ? item.forces : []) {
    const type = isObj(row) && row.count > 0 ? types.get(row.typeId) : null;
    if (!type) continue;
    n++;
    if (!wings || !isCarrierType(type) || !Array.isArray(row.embarked)) continue;
    n += row.embarked.filter((e) => isObj(e) && e.count > 0 && types.has(e.typeId)).length;
  }
  return n;
}

// null | { tr, en }: yanin tavan sorunu
export function sideProblem(items, unitTypes) {
  const list = Array.isArray(items) ? items : [];
  if (list.length > BATTLE_SIDE_MAX) {
    return { tr: `Bir yanda en fazla ${BATTLE_SIDE_MAX} birlik olabilir`, en: `A side can have at most ${BATTLE_SIDE_MAX} units` };
  }
  if (list.length <= BATTLE_ITEMS_LEGACY) return null;
  const types = typeMap(unitTypes);
  const n = list.reduce((sum, it) => sum + sideRows(it, types), 0);
  if (n <= BATTLE_SIDE_ROWS_MAX) return null;
  return {
    tr: `Bu yanda ${n} birlik satırı var; 40'tan çok birlikte en fazla ${BATTLE_SIDE_ROWS_MAX}`, // 40: BATTLE_ITEMS_LEGACY (ek sayiya gore)
    en: `This side has ${n} unit rows; with more than ${BATTLE_ITEMS_LEGACY} units the limit is ${BATTLE_SIDE_ROWS_MAX}`,
  };
}
