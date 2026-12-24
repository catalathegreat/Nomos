// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulke durumu paylasiminin kaydi (docs/SPEC-v41.md 4.3): yayin
// bekleyen devir ulke taslaginda (pending.govShare) durur. Kucuk modul: shared/schema.js acilista yukler; hesap shared/gov-share.js'te.
// SPEC-v46 2: payi sunucu haritadan bulur (server/land.js). Kayitta yalniz masanin elle degistirdigi durur (not, asagida); payi yazili eski
// kayit kendi payiyla islenir.
import { isOwnerValue } from './admin1.js';

export const SHARE_MIN = 0.0001;
export const SHARE_PART_MAX = 0.99; // haritada kalan ulke en cok bu kadarini verir (hepsi: whole)
export const SHARE_ITEMS_MAX = 5000; // tek devirde gecen tesis (yazim hatasi korumasi)

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Kayda giden devir: { n, from, into, share, items?, whole?, shock?, born?, after? }. Gecersizse null. n: sira (yayin bekleyen devirler
// yapildiklari sirayla islenir), after: bu devirden once birlesmis (yayini bekleyen) ulkeler.
export function normalizeShare(raw) {
  if (!isObj(raw) || !isOwnerValue(raw.from) || raw.from === raw.into) return null;
  if (!num(raw.share)) return normalizeNote(raw);
  if (!isOwnerValue(raw.into)) return null;
  const share = raw.whole === true ? 1 : Math.round(clamp(raw.share, 0, SHARE_PART_MAX) * 1e6) / 1e6;
  const items = Array.isArray(raw.items) ? [...new Set(raw.items.filter((x) => typeof x === 'string' && x && x.length <= 64))].slice(0, SHARE_ITEMS_MAX) : [];
  if (share < SHARE_MIN && !items.length) return null;
  const after = Array.isArray(raw.after) ? [...new Set(raw.after.filter((x) => isOwnerValue(x)))].slice(0, 50) : [];
  return {
    n: Number.isSafeInteger(raw.n) && raw.n > 0 ? raw.n : 1, from: raw.from, into: raw.into, share,
    ...(items.length ? { items } : {}), ...(raw.whole === true ? { whole: true } : {}), ...(raw.shock === true ? { shock: true } : {}),
    ...(raw.born === true ? { born: true } : {}), ...(after.length ? { after } : {}),
  };
}
// Masanin notu: { n, from, into, was: [kisi, para], want: [kisi, para], keep?, shock? }. was: o parcanin haritadan bulunan payi, want: masanin
// verdigi pay (ikisi 0: ulke durumu paylasilmaz), keep: yeni sahibe gecmeyecek tesisler, shock: halki sarssin ya da sarsmasin. into '': devletin
// siniri hemen, alan ulkeninki yayinla degisir; toprak arada sahipsizdir
const pair = (v) => (Array.isArray(v) && v.length === 2 && v.every(num) ? v.map((x) => Math.round(clamp(x, 0, 1) * 1e9) / 1e9) : null);
function normalizeNote(raw) {
  const [was, want] = [pair(raw.was), pair(raw.want)];
  const keep = Array.isArray(raw.keep) ? [...new Set(raw.keep.filter((x) => typeof x === 'string' && x && x.length <= 64))].slice(0, SHARE_ITEMS_MAX) : [];
  if ((raw.into !== '' && !isOwnerValue(raw.into)) || (!(was && want) && !keep.length && typeof raw.shock !== 'boolean')) return null;
  return {
    n: Number.isSafeInteger(raw.n) && raw.n > 0 ? raw.n : 1, from: raw.from, into: raw.into,
    ...(was && want ? { was, want } : {}), ...(keep.length ? { keep } : {}), ...(typeof raw.shock === 'boolean' ? { shock: raw.shock } : {}),
  };
}
export const isShareNote = (x) => !num(x.share);

// Yazim hatasi korumasi (masanin yayinlamadan tek tek verdigi iller bunun cok altinda: 50 iken eski devirler sessizce dusuyordu)
export const SHARES_MAX = 1000;
export function normalizeShares(raw) {
  const out = Array.isArray(raw) ? raw.map(normalizeShare).filter(Boolean).slice(-SHARES_MAX) : [];
  return out.length ? out : null;
}

// Yayin bekleyen devirler (ulke taslaklarinda pending.govShare) sirayla
export function pendingShares(countries) {
  const out = [];
  for (const ov of Object.values(isObj(countries) ? countries : {})) if (isObj(ov) && isObj(ov.pending) && Array.isArray(ov.pending.govShare)) out.push(...ov.pending.govShare);
  return out.sort((x, y) => x.n - y.n);
}
