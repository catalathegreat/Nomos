// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulkenin gecici sarsintilari (docs/SPEC-v41.md 2, 4.4, 5.3):
//   card.shocks = { war?: { v, at? }, crisis?: { v, at?, src? } }     src: son sarsintinin kaynagi ('election' | 'fell' | 'land' | 'coup')
// war.v 100 bin kisi basina agirlikli kayiptir (shared/army.js warLoad), crisis.v 0-100 puan (toprak kaybi, secim, hukumetin dusmesi).
// at: degerin yazildigi oyun tarihi. Deger 180 oyun gununde yariya iner; sonum hesaplanir, karta yazilmaz; tarih yoksa sonmez. Butun
// rakamlar oyun verisidir. Saf modul. Kayittan okuma: shared/gov.js normalizeShocks.
import { SHOCK_MAX, CRISIS_SOURCES } from './gov.js';

export const SHOCK_KINDS = Object.freeze(['war', 'crisis']);
export const SHOCK_HALF_DAYS = 180;
export const SHOCK_GONE = 0.05; // bundan kucuk kalan sarsinti ay basinda karttan silinir
// Gosterilen yorgunluk (0-100): WAR_SCALE x log10(1 + v / WAR_UNIT). 30 milyonluk ulkede 5.000 asker 17, 30.000 asker ve 3.000 sivil 51
export const WAR_SCALE = 52;
export const WAR_UNIT = 15;
// Siyasi sarsintinin hazir buyuklukleri (puan). Toprak kaybinda: kaybedilen payin LAND_SHOCK kati, en cok LAND_SHOCK_MAX
export const CRISIS_ELECTION = 20;
export const CRISIS_GOV_FELL = 45;
export const LAND_SHOCK = 150;
export const LAND_SHOCK_MAX = 70;
export const landShock = (share) => (share > 0 ? Math.min(LAND_SHOCK_MAX, Math.round(LAND_SHOCK * share * 10) / 10) : 0);

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const tidy = (v) => Math.round(v * 1e4) / 1e4;

// "YYYY-MM-DD" -> gun numarasi ya da null
export function shockDay(d) {
  const m = typeof d === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(d) : null;
  if (!m) return null;
  const dt = new Date(Date.UTC(2000, Number(m[2]) - 1, Number(m[3])));
  dt.setUTCFullYear(Number(m[1]));
  return dt.getUTCFullYear() === Number(m[1]) && dt.getUTCMonth() === Number(m[2]) - 1 && dt.getUTCDate() === Number(m[3])
    ? Math.round(dt.getTime() / 86400000) : null;
}

const entryOf = (card, kind) => {
  const e = isObj(card) && isObj(card.shocks) && SHOCK_KINDS.includes(kind) ? card.shocks[kind] : null;
  return isObj(e) && typeof e.v === 'number' && Number.isFinite(e.v) && e.v > 0 ? e : null;
};
// Kaydin gun numarasi verilen gundeki degeri (day null: sonmez; kayittan onceki gun: oldugu gibi)
export function shockAt(entry, day) {
  if (!entry) return 0;
  const at = shockDay(entry.at);
  const days = at !== null && day !== null ? Math.max(0, day - at) : 0;
  return days ? entry.v * 0.5 ** (days / SHOCK_HALF_DAYS) : entry.v;
}
// Bugunku (sonmus) deger
export const shockNow = (card, kind, date) => { const e = entryOf(card, kind); return e ? shockAt(e, shockDay(date)) : 0; };
export const shockEntry = entryOf;

// Bir puanin altindaki sarsinti islenmez (0): kucuk bir catisma esikteki bir dereceyi oynatmasin
const SCORE_MIN = 1;
// Deger -> 0-100 puan. impact: "Savaşın ülkelere etkisi" (yalniz war; siyasi sarsinti bu ayardan etkilenmez)
export function shockScore(kind, v, impact = 1) {
  if (!(v > 0)) return 0;
  const x = kind === 'war' ? Math.min(100, Math.max(0, impact) * WAR_SCALE * Math.log10(1 + v / WAR_UNIT)) : Math.min(100, v);
  return x >= SCORE_MIN ? x : 0;
}
export const warFatigue = (card, date, impact = 1) => shockScore('war', shockNow(card, 'war', date), impact);

// Sarsintiya v ekler: eski deger once bugune sondurulur. src: siyasi sarsintinin kaynagi (ekranda yazilir; verilmezse yazilmaz).
// Doner: yeni kart (v <= 0 ya da gecersizse ayni kart)
export function addShock(card, kind, v, date, src = '') {
  if (!isObj(card) || !SHOCK_KINDS.includes(kind) || typeof v !== 'number' || !Number.isFinite(v) || !(v > 0)) return card;
  const entry = { v: Math.min(SHOCK_MAX[kind], tidy(shockNow(card, kind, date) + v)) };
  if (shockDay(date) !== null) entry.at = date;
  if (kind === 'crisis' && CRISIS_SOURCES.includes(src)) entry.src = src;
  return { ...card, shocks: orderShocks({ ...(isObj(card.shocks) ? card.shocks : {}), [kind]: entry }) };
}

const orderShocks = (o) => Object.fromEntries(SHOCK_KINDS.filter((k) => o[k]).map((k) => [k, o[k]]));

// Sonen (SHOCK_GONE altina inen) kayitlar cikar. Doner: yeni shocks, hicbiri kalmadiysa null, degismediyse ayni nesne
export function pruneShocks(shocks, day) {
  if (!isObj(shocks)) return null;
  const keep = SHOCK_KINDS.filter((k) => shocks[k] && shockAt(shocks[k], day) >= SHOCK_GONE);
  if (keep.length === Object.keys(shocks).length) return shocks;
  return keep.length ? Object.fromEntries(keep.map((k) => [k, shocks[k]])) : null;
}

// Ekonomisi verilen gunden baslayan kartta (ilk tarih, gunu cekilen kart) tarihsiz ya da ileride kalan sarsinti o gunden soner
export function redateShocks(card, date) {
  const day = shockDay(date);
  if (!isObj(card) || !isObj(card.shocks) || day === null) return card;
  let hit = false;
  const shocks = {};
  for (const k of SHOCK_KINDS) {
    const e = card.shocks[k];
    if (!e) continue;
    const at = shockDay(e.at);
    if (at === null || at > day) { shocks[k] = { ...e, at: date }; hit = true; } else shocks[k] = e;
  }
  return hit ? { ...card, shocks } : card;
}
