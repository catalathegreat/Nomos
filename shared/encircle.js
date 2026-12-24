// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Cevrilen birlikler (docs/SPEC-v46.md, O11): haritadan hesaplanir,
// hicbir sey yazmaz; ikmali kesmek Kriz Masasinin dugmesidir. Yalniz masada calisir (gizli dusman da sayilir). Saf modul.
// Kural: 30 km icinde dort yonun en az ucunde dusman kara birligi var, dusmanin gucu cevredeki dostlarinkinden buyuk ve disariyla bagi yok:
// cevrilmemis bir dost birlik yakindaysa yol aciktir. Birlikte cevrilen dostlar (cep) birbirini kurtarmaz.
import { relationOf } from './units.js';
import { isUnitItem, powerOf, unitTypesOf } from './army.js';

export const ENCIRCLE_KM = 30;
const SIDES = 3;
const KM = 111.19; // bir enlem derecesi; 30 km'de duz hesap yeter (binlerce birlikte her degisiklikte kosar)

const arr = (v) => (Array.isArray(v) ? v : []);
// Yon biti: 1 kuzey, 2 dogu, 4 guney, 8 bati
const quarter = (x, y) => (Math.abs(y) >= Math.abs(x) ? (y >= 0 ? 1 : 4) : x > 0 ? 2 : 8);
const bits = (m) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);

// Durumdan: Map(ikon kimligi -> cevreleyen dusman birliklerinin kimlikleri, en yakin once)
export function encircled(state) {
  const relations = (state && state.relations) || {};
  if (!Object.values(relations).includes('hostile')) return new Map();
  const types = unitTypesOf(state);
  const units = arr(state.items).filter(isUnitItem).map((it) => {
    const [lng, lat] = it.geometry.coordinates;
    return { it, lng, lat, power: powerOf(it, types, 'land'), f: 0 };
  }).filter((u) => u.power > 0).sort((a, b) => a.lat - b.lat);
  const parties = [...new Set(units.map((u) => u.it.factionId))];
  for (const u of units) u.f = parties.indexOf(u.it.factionId);
  // kin[a][b]: -1 dusman, 1 dost ya da kendisi, 0 oteki
  const kin = parties.map((a) => parties.map((b) => { const rel = a === b ? 'ally' : relationOf(relations, a, b); return rel === 'hostile' ? -1 : rel === 'ally' ? 1 : 0; }));
  const pocket = new Map();
  const span = ENCIRCLE_KM / KM;
  units.forEach((u, i) => {
    const mine = kin[u.f];
    if (!mine.includes(-1)) return;
    const cos = Math.cos((u.lat * Math.PI) / 180);
    const foes = [];
    const friends = [];
    let balance = u.power;
    let sides = 0;
    const look = (v) => {
      const rel = mine[v.f];
      if (!rel) return;
      let dx = v.lng - u.lng;
      if (dx > 180) dx -= 360; else if (dx < -180) dx += 360;
      const x = dx * cos;
      const y = v.lat - u.lat;
      const d2 = x * x + y * y;
      if (d2 > span * span) return;
      balance += rel * v.power;
      if (rel > 0) { friends.push(v); return; }
      foes.push({ v, d2 });
      if (d2 > 0) sides |= quarter(x, y);
    };
    for (let j = i - 1; j >= 0 && units[j].lat >= u.lat - span; j--) look(units[j]);
    for (let j = i + 1; j < units.length && units[j].lat <= u.lat + span; j++) look(units[j]);
    if (balance < 0 && bits(sides) >= SIDES) pocket.set(u, { friends, by: foes.sort((a, b) => a.d2 - b.d2).map((f) => f.v.it.id) });
  });
  for (let open = true; open;) {
    open = false;
    for (const [u, x] of pocket) if (x.friends.some((f) => !pocket.has(f))) { pocket.delete(u); open = true; }
  }
  return new Map([...pocket].map(([u, x]) => [u.it.id, x.by]));
}
