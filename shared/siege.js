// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Kusatmada erime (docs/SPEC-v44.md 1.5): ikmal hatti kesik
// birligin cephanesi ve morali oyun tarihiyle erir. Saf kod. Butun sayilar oyun dengesidir.
//   item.siege = { days, through }: ikmalsiz gecen gun ve islenen son tarih; yalniz cutOff iken durur (shared/schema.js), delegeye gitmez.
// Moral saklanmaz, gunden hesaplanir. Erime toplam gunun tam sayisindan okunur: 30 kez bir gun ile bir kez 30 gun ayni sonucu verir.
import { daysBetween } from './economy.js';

export const SIEGE_AMMO_PER_DAY = 2; // denge siegeDrain 1 iken gunde dusen cephane puani
export const SIEGE_MORALE_PER_DAY = 1;
export const SIEGE_MORALE_MIN = 40;
export const SIEGE_DAYS_MAX = 3650;

const lost = (days, rate, perDay) => Math.floor(days * rate * perDay + 1e-9);
const ammoOf = (it) => (Number.isFinite(it.ammo) ? it.ammo : 100);

// Ikmalsiz gunun morali (100 tam). rate: denge siegeDrain; 0 iken erime yok
export function siegeMorale(days, rate) {
  return rate > 0 && days > 0 ? Math.max(SIEGE_MORALE_MIN, 100 - lost(days, rate, SIEGE_MORALE_PER_DAY)) : 100;
}

// Ikonun kusatma hali: null ya da { days, morale, surrender }. surrender: cephanesi bitti ya da morali en aza indi
export function siegeState(item, rate) {
  const days = item && item.cutOff === true && item.siege ? item.siege.days : 0;
  if (!(days > 0) || !(rate > 0)) return null;
  const morale = siegeMorale(days, rate);
  return { days, morale, surrender: ammoOf(item) <= 0 || morale <= SIEGE_MORALE_MIN };
}

// Oyun tarihi from -> to: ikonun yeni hali ya da degismediyse null. Islenmis gun ikinci kez sayilmaz (tarih geri alinip ilerletilince)
export function besiege(item, from, to, rate) {
  if (!(rate > 0) || item.type !== 'marker' || item.cutOff !== true || item.status === 'destroyed' || !(item.forces || []).some((x) => x.count > 0)) return null;
  const was = item.siege || null;
  const start = [from, was && was.through].filter(Boolean).sort().at(-1);
  const gone = start ? daysBetween(start, to) : 0;
  if (!(gone > 0)) return null;
  const before = was ? was.days : 0;
  const days = Math.min(SIEGE_DAYS_MAX, before + gone);
  const ammo = Math.max(0, ammoOf(item) - (lost(days, rate, SIEGE_AMMO_PER_DAY) - lost(before, rate, SIEGE_AMMO_PER_DAY)));
  const next = { ...item, siege: { days, through: to } };
  if (ammo < 100) next.ammo = ammo;
  return next;
}
