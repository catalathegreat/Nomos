// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ordunun buyuklugu ve savas kaybinin ulkeye etkisi
// (docs/SPEC-v41.md 2, 3). Agirliklar oyun dengesidir; hicbir gercek ordunun kadrosu degildir. Saf modul.
import { unitCategory, UNIT_CATEGORIES, combatValue } from './units.js';
import { partyCountryIndex } from './party-country.js';
import { addShock } from './shocks.js';

// Bir birlik sayisinin asker esdegeri. Kisi sayilan turler (hedef sinifi piyade; raporlar ve bilanco da boyle sayar) 1; arac, ucak ve
// gemide murettebat, bakim ve destek kadrosu.
export const ARMY_WEIGHT = Object.freeze({
  infantry: 1, militia: 1, special_forces: 1, machine_gun: 1, atgm: 1, mortar: 1, manpads: 1,
  tank: 20, ifv: 12, artillery: 15, rocket_artillery: 15, hq: 30, logistics: 8,
  aa_gun: 10, sam: 60, radar: 25, ew: 20,
  fighter: 120, bomber: 200, helicopter: 50, drone: 12, loitering_munition: 0.2,
  warship: 250, missile_ship: 150, submarine: 100, carrier: 3000,
});
const WEIGHT_DEFAULT = Object.freeze({ infantry: 1, vehicle: 15, air: 60, sea: 200 });
export function weightOf(categoryKey) {
  const c = unitCategory(categoryKey);
  return c ? ARMY_WEIGHT[c.key] ?? WEIGHT_DEFAULT[c.targetClass] : 0;
}
export const ARMY_CATEGORIES = Object.freeze(UNIT_CATEGORIES.map((c) => c.key));

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const pos = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

// Haritada gercekten bulunan birlik ikonu mu (planlanan ve imha edilen sayilmaz)
export const hasArmy = (it) => !!it && it.type === 'marker' && arr(it.forces).length > 0 && it.status !== 'planned' && it.status !== 'destroyed';
export const isUnitItem = (it) => hasArmy(it) && typeof it.factionId === 'string' && !!it.factionId;
export const unitTypesOf = (state) => new Map(arr(state && state.unitTypes).map((u) => [u.id, u]));

// Birlik ikonunun asker esdegeri (gemideki ucaklar dahil)
export function strengthOf(item, types) {
  let n = 0;
  for (const row of arr(item && item.forces)) {
    const u = row && types.get(row.typeId);
    if (!u) continue;
    n += pos(row.count) * weightOf(u.category);
    for (const e of arr(row.embarked)) { const a = e && types.get(e.typeId); if (a) n += pos(e.count) * weightOf(a.category); }
  }
  return n;
}
// Isgal ve ablukada karsilastirilan guc: asker esdegeri x birligin savas degeri. side: 'land' (kara ve ates destegi) | 'sea'
const SIDE_GROUPS = Object.freeze({ land: ['land', 'support', 'airdef'], sea: ['sea'] });
export function powerOf(item, types, side) {
  let n = 0;
  for (const row of arr(item && item.forces)) {
    const u = row && types.get(row.typeId);
    const c = u ? unitCategory(u.category) : null;
    if (c && SIDE_GROUPS[side].includes(c.group)) n += pos(row.count) * weightOf(c.key) * Math.max(1, combatValue(u));
  }
  return n;
}

// Sahip -> asker esdegeri (tek gecis). index: partyCountryIndex(state)
export function armyIndex(state, index = partyCountryIndex(state)) {
  const out = new Map();
  const types = unitTypesOf(state);
  for (const it of arr(state && state.items)) {
    if (!hasArmy(it)) continue; // tarafsiz birligin giderini de ikonda secilen ulke oder (SPEC-v46 1)
    const { owner } = index.payerOf(it);
    if (owner) out.set(owner, (out.get(owner) || 0) + strengthOf(it, types));
  }
  for (const [k, v] of out) out.set(k, Math.round(v));
  return out;
}
// Ulkenin taraflarinin haritadaki birliklerinden asker esdegeri
export const armyOf = (state, owner) => armyIndex(state).get(owner) || 0;
// Tarafin asker esdegeri (tarafin ulkesi degisince ordunun capasi bu kadar kayar, server/ops-gov.js). Gideri elle baska ulkeye bagli ikon sayilmaz
export function armyOfParty(state, factionId, index = partyCountryIndex(state)) {
  const types = unitTypesOf(state);
  return Math.round(arr(state && state.items).reduce((n, it) => (isUnitItem(it) && it.factionId === factionId && index.payerOf(it).from !== 'item' ? n + strengthOf(it, types) : n), 0));
}

// ---------------------------------------------------------------- kayiplar (SPEC 2.1)

export const CIVILIAN_WEIGHT = 3; // bir sivil uc asker kadar yorar
export const WON_FACTOR = 0.7; // kazanan taraf daha az yorulur
export const GEAR_TIRE = 0.1; // yitirilen techizat, asker esdegerinin onda biri kadar yorar (SPEC-v46 Y1): donanmasini yitiren ulke bunu hisseder

// Kayip: { dead, wounded, captured, civilians } (kisi), gear? (techizatin asker esdegeri) -> 100 bin kisi basina agirlikli yuk ya da null (nufus bilinmiyor)
export function warLoad(losses, population, { won = false } = {}) {
  const x = isObj(losses) ? losses : {};
  const people = pos(x.dead) + pos(x.wounded) + pos(x.captured) + CIVILIAN_WEIGHT * pos(x.civilians) + GEAR_TIRE * pos(x.gear);
  if (!pos(population)) return null;
  return ((won ? WON_FACTOR : 1) * people * 1e5) / population;
}

const PEOPLE = Object.freeze(['laborForce', 'employed', 'unemployed', 'subsistence', 'dependents']);
const DEAD_KEYS = Object.freeze(['population', 'laborForce', 'employed']);

// Savas kaybini karta isler (battle:apply ve vurus ayni yoldan; sunucu sonucu normalizeGov'dan gecirir). Doner: yeni kart ya da, yazacak
// sey yoksa, ayni kart. Olen asker nufustan, is gucunden ve calisanlardan duser; sivil kayip nufustan (bagli ekonomide oteki kisi
// sayilarini ani nufus bagi B43 izletir, otekinde ayni oranda yazilir). Yarali ve esir nufusta kalir, yalniz yorar. Yorgunluk yalniz
// bagli ekonomide yazilir. opts: { date, won, impact } (impact 0: hicbir sey yazilmaz).
export function applyLosses(card, losses, { date = '', won = false, impact = 1 } = {}) {
  if (!isObj(card) || !(impact > 0)) return card;
  const x = isObj(losses) ? losses : {};
  const dead = Math.round(pos(x.dead));
  const civilians = Math.round(pos(x.civilians));
  const linked = isObj(card.model) && card.model.v === 1;
  const E = isObj(card.econ) ? card.econ : {};
  const pop = pos(E.population);
  let next = card;
  if ((dead || civilians) && Object.keys(E).length) {
    const econ = { ...E };
    for (const k of DEAD_KEYS) if (pos(econ[k])) econ[k] = Math.max(0, Math.round(econ[k] - dead));
    if (pos(econ.population)) econ.population = Math.max(0, econ.population - civilians);
    if (!linked && pop && civilians) for (const k of PEOPLE) if (pos(econ[k])) econ[k] = Math.round(econ[k] * Math.max(0, 1 - civilians / pop));
    next = { ...card, econ };
    // olen asker ani nufus degisimi (B43, B44) sayilmaz: is gucu zaten yazildi; capa ayni sayida kayar
    const anc = linked && isObj(card.model.anc) ? card.model.anc : null;
    if (dead && anc && isObj(anc.n) && pos(anc.n['econ.population'])) {
      const idx = pos(card.model.pop) || 1;
      const n = { ...anc.n, 'econ.population': Math.max(1, Number((anc.n['econ.population'] - dead / idx).toPrecision(12))) };
      next.model = { ...card.model, anc: { ...anc, n } };
    }
    if (isObj(card.prev)) {
      const prev = { ...card.prev };
      for (const k of Object.keys(econ)) if (econ[k] !== E[k]) delete prev[`econ.${k}`];
      if (Object.keys(prev).length) next.prev = prev; else delete next.prev;
    }
  }
  const load = linked ? warLoad(x, pop, { won }) : null;
  return load ? addShock(next, 'war', load, date) : next;
}
