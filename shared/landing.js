// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Denizden cikarma (docs/SPEC-v44.md 1.4): catisma istegi
// landing: true tasirken yolu denizle kesilen taarruz ikonu karsi kiyiya cikar. Saf kod; butun sayilar oyun dengesidir.
import { kmToRoute } from './strike.js';
import { relationOf, unitCategory } from './units.js';

export const LANDING_STEPS = 3; // cikan birlik bu kadar adim zayiftir
export const LANDING_FIRE = 0.4; // ilk adimda kalan ates payi; LANDING_STEPS sonunda tam ates
export const LANDING_HIT = 0.6; // ilk adimda alinan atese eklenen pay; ayni hizla soner
export const LANDING_SHIP_KM = 60; // gecis yoluna bu kadar yakin gemi cikarmayi etkiler
const SHIP_HALF = 3; // gemi agirligi: az gemi az, cok gemi doyarak
const FOE_SHIPS = 1; // dusman gemisi eklenen payi en cok iki katina cikarir
const OWN_SHIPS = 0.5; // dost gemi en cok yariya indirir

// Cikan birligin bu adimdaki carpanlari. step: cikarmanin kacinci adimi (1...), landing: { foe, own } yola yakin gemi sayilari.
// Cikarma bittiyse null
export function landingFactors(landing, step) {
  if (step > LANDING_STEPS) return null;
  const left = (LANDING_STEPS - step + 1) / LANDING_STEPS;
  const { foe = 0, own = 0 } = landing || {};
  const ships = 1 + (FOE_SHIPS * foe - OWN_SHIPS * own) / (foe + own + SHIP_HALF);
  return { fire: 1 - (1 - LANDING_FIRE) * left, hit: 1 + LANDING_HIT * left * ships };
}

// Gecis yoluna yakin gemiler { foe, own }: dusman ya da karsi kuvvetteki taraflarin, dost ya da kendi kuvvetindeki taraflarin gemisi
export function shipsNear({ items, unitTypes, relations, factionId, own, foe }, from, to) {
  const types = new Map((unitTypes || []).map((u) => [u.id, u]));
  const out = { foe: 0, own: 0 };
  for (const it of items || []) {
    if (it.type !== 'marker' || !it.factionId || it.status === 'destroyed') continue;
    const n = (it.forces || []).reduce((sum, x) => {
      const cat = x.count > 0 && types.has(x.typeId) ? unitCategory(types.get(x.typeId).category) : null;
      return sum + (cat && cat.group === 'sea' ? x.count : 0);
    }, 0);
    if (!n) continue;
    const rel = relationOf(relations, factionId, it.factionId);
    const side = own.has(it.factionId) || it.factionId === factionId || rel === 'ally' ? 'own' : foe.has(it.factionId) || rel === 'hostile' ? 'foe' : '';
    if (!side) continue;
    const p = { lat: it.geometry.coordinates[1], lng: it.geometry.coordinates[0] };
    if (kmToRoute(p, from, to) <= LANDING_SHIP_KM) out[side] += n;
  }
  return out;
}

// Raporun cikarma notlari. rows: [{ name, seaKm, foe, own }]
export function landingNotes(rows) {
  const num = (v) => String(Math.round(v * 10) / 10);
  const ships = (r, tr) => [
    r.foe ? (tr ? `yakında ${r.foe} düşman gemisi var, kayıp artar` : `${r.foe} enemy ${r.foe === 1 ? 'ship is' : 'ships are'} near, which raises its losses`) : '',
    r.own ? (tr ? `${r.own} dost gemi koruyor` : `${r.own} friendly ${r.own === 1 ? 'ship covers' : 'ships cover'} it`) : '',
  ].filter(Boolean).join('; ');
  const listed = (tr) => {
    const parts = rows.slice(0, 6).map((r) => {
      const more = ships(r, tr);
      return `${r.name} (${tr ? `${num(r.seaKm).replace('.', ',')} km deniz` : `${num(r.seaKm)} km of sea`}${more ? `; ${more}` : ''})`;
    });
    const rest = rows.length - parts.length;
    return parts.join(', ') + (rest > 0 ? (tr ? ` ve ${rest} birlik daha` : ` and ${rest} more`) : '');
  };
  return rows.length ? [{
    tr: `Denizden çıkarma: ${listed(true)}. İlk ${LANDING_STEPS} adımda çıkan birliğin ateşi zayıf, aldığı kayıp fazladır.`,
    en: `Landing from the sea: ${listed(false)}. In the first ${LANDING_STEPS} steps a landing unit fires less and takes more losses.`,
  }] : [];
}
