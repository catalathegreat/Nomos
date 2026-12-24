// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Aracin, ucagin ve geminin icindeki insanlar (docs/SPEC-v46.md 1,
// "mürettebat" sutunu). Yalniz savas kaybina girer: satirda crew { killed, wounded, captured } (shared/combat-factors.js casualtiesOf), bilancoda
// ve ulkede oteki kayiplarin icinde. Gidere giren kadro ayridir (shared/upkeep-cost.js men). Oyun katsayisidir, gercek kadro degil.
import { unitCategory } from './units.js';

export const CREW = Object.freeze({
  tank: 4, ifv: 3, artillery: 6, rocket_artillery: 4, aa_gun: 4, sam: 20, radar: 8, ew: 5, hq: 40, logistics: 100,
  fighter: 1, bomber: 4, helicopter: 3, drone: 0, loitering_munition: 0,
  warship: 200, missile_ship: 45, submarine: 90, carrier: 2500,
});

// Bir birimin icindeki kisi; piyade sinifinda birimin kendisi bir kisidir
export const crewOf = (category) => { const c = unitCategory(category); return c ? CREW[c.key] ?? 1 : 0; };

// Raporun satirindaki (ya da gemideki ucagin) murettebat kaybi: { killed, wounded, captured } (kisi); alan yoksa hepsi 0
export function crewLoss(line) {
  const x = line && typeof line.crew === 'object' && line.crew ? line.crew : {};
  const n = (k) => Math.max(0, Math.floor(Number(x[k])) || 0);
  return { killed: n('killed'), wounded: n('wounded'), captured: n('captured') };
}
