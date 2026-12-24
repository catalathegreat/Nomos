// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulkenin gidisi (docs/SPEC-v44.md 3.1): bes gostergenin (istikrar,
// enflasyon, buyume, kasa, GSYIH) ay baslarindaki degerleri. Saf modul; yazan server/ops-gov.js, okuyan public/js/gov-trend.js.
//
// Kartta tek kucuk dizi: card.track = ['2026-01-15', satir, satir, ...]. Ilk oge ilk satirin gunu; sonraki satirlar ardisik ay baslaridir,
// gunleri yazilmaz. Satir: 'istikrar,enflasyon,buyume,kasa,gsyih'; istikrar derece sirasi (0-5), tutarlar dort anlamli basamak, bilinmeyen bos.
// Oteki izleyicinin o ay gordugu deger farkliysa ardina '|' ile ayni bes alan yazilir: bos ayni demektir, '-' o ay ona kapaliydi. Boylece
// bugun acilan bolum gecmisteki gizli degerleri ele vermez; ordunun buyumeye etkisi (shared/visibility.js) de oteki izleyiciye gitmez.
// Dizi hicbir yamayla gitmez (redactGov, server/realtime.js): pencere acilinca GET /sessions/:sid/gov-track/:owner ile okunur.
import { normalizeGameDate } from './schema.js';

export const TRACK_KEYS = Object.freeze(['welfare.stability', 'econ.inflation', 'econ.gdpGrowth', 'econ.budget', 'econ.gdp']);
export const TRACK_MONTHS = 60; // ekranda en cok bu kadar nokta
// Dizi en cok bu boya gelince 60'a kirpilir: her ay kirpilsaydi butun satirlar kayar, geri al kaydi her ay butun diziyi tasirdi
const TRACK_KEEP = 72;
// Tek adimda gecilen n ay basindan bastaki kaci yazilmadan atilir: dizi nasilsa kirpilip yalniz son 60'i kalacak (shared/econ-time.js)
export const trackSkip = (n) => (n >= TRACK_KEEP ? n - TRACK_MONTHS : 0);
const NUM = '-?\\d{1,24}(?:\\.\\d{1,8})?(?:e-?\\d{1,2})?';
const ROW = new RegExp(`^(?:[0-5])?(?:,(?:${NUM})?){4}(?:\\|(?:[0-5]|-)?(?:,(?:${NUM}|-)?){4})?$`);
const num = (v) => typeof v === 'number' && Number.isFinite(v);

const firstOfNext = (d) => {
  const [y, m] = d.split('-').map(Number);
  return m === 12 ? `${String(y + 1).padStart(4, '0')}-01-01` : `${String(y).padStart(4, '0')}-${String(m + 1).padStart(2, '0')}-01`;
};
const dateAt = (from, i) => { let d = from; for (let k = 0; k < i; k++) d = firstOfNext(d); return d; };

export function normalizeTrack(raw) {
  if (!Array.isArray(raw) || raw.length < 2 || !normalizeGameDate(raw[0]) || raw[0] !== normalizeGameDate(raw[0])) return null;
  if (!raw.slice(1).every((x) => typeof x === 'string' && x.length < 260 && ROW.test(x))) return null;
  return trim(raw.slice());
}
function trim(t) {
  const over = t.length - 1 - (TRACK_KEEP - 1);
  if (over <= 0) return t;
  const cut = t.length - 1 - TRACK_MONTHS;
  return [dateAt(t[0], cut), ...t.slice(cut + 1)];
}

// Ustel yazim yalniz sonu uc sifirli ya da binde birin altindaki sayida kisalir; otekilerde denenmez (ay basina bes sayi yazilir)
const small = (n) => { const a = String(n); if (n % 1000 !== 0 && Math.abs(n) >= 0.01) return a; const b = n.toExponential().replace('+', ''); return b.length < a.length ? b : a; };
// Enflasyon ve buyume aydan aya cogunlukla ayni kalir: yazimlari hatirlanir
const RATES = new Map();
// Degerin dizide duran hali: oran iki ondalik, tutar dort anlamli basamak (istikrar derece sirasidir)
export const trackValue = (v, i) => (i === 0 ? v : i < 3 ? Math.round(v * 100) / 100 || 0 : Number(v.toPrecision(4)) || 0);
const rateText = (v) => {
  let x = RATES.get(v);
  if (x === undefined) { if (RATES.size > 4000) RATES.clear(); RATES.set(v, x = small(trackValue(v, 1))); }
  return x;
};
const field = (v, i) => (!num(v) ? '' : i === 0 ? String(v) : i < 3 ? rateText(v) : small(trackValue(v, i)));
// own: [istikrar sirasi, enflasyon, buyume, kasa, gsyih] (bilinmeyen null); pub: oteki izleyicinin gordugu (undefined: ona kapali) ya da null (ayni)
export function trackRow(own, pub = null) {
  const a = own.map(field);
  if (!pub) return a.join(',');
  const b = pub.map((v, i) => { if (v === undefined) return '-'; const x = field(v, i); return x === a[i] ? '' : x || '-'; });
  return b.some(Boolean) ? `${a.join(',')}|${b.join(',')}` : a.join(',');
}

// Yeni noktalar [{ date, row }] dizinin sonuna. Dizi yoksa ya da arada bosluk varsa opening'den (islenen ilk gunun degeri) baslar.
export function addTrack(track, opening, points) {
  let out = Array.isArray(track) ? track.slice() : null;
  const last = out ? dateAt(out[0], out.length - 2) : '';
  const fresh = points.filter((p) => !last || p.date > last);
  if (out && fresh.length && fresh[0].date !== firstOfNext(last)) out = null;
  if (!out) out = opening && (!fresh.length || firstOfNext(opening.date) === fresh[0].date) ? [opening.date, opening.row] : fresh.length ? [fresh[0].date] : null;
  if (!out) return undefined;
  for (const p of fresh) out.push(p.row);
  return trim(out);
}

// Ekonomi verilen gunden surdurulunce (tarih geri alinip "buradan devam et") o gunden sonrasi olmamis sayilir
export function cutTrack(track, date) {
  if (!Array.isArray(track) || track[0] > date) return undefined;
  const out = [track[0], track[1]];
  for (let i = 2, d = firstOfNext(track[0]); i < track.length && d <= date; i++, d = firstOfNext(d)) out.push(track[i]);
  return out.length === track.length ? track : out;
}

// Bugun izleyiciye kapali gostergeler. Kasa hareketleri gizliyse kasanin aylik gidisi de aylik neti verirdi
const hiddenNow = (secret) => {
  const s = Array.isArray(secret) ? secret : [];
  const econ = s.includes('econ');
  return [s.includes('welfare'), econ, econ, econ || s.includes('ledger'), econ];
};
// Ay basinda oteki izleyiciye acik degerler: own ya da ona hesaplanan (seen), kapali olan undefined
export const openValues = (own, seen, secret) => hiddenNow(secret).map((h, i) => (h ? undefined : (seen || own)[i]));

// SPEC-v46 O5: baska ulkenin kasasi iki anlamli basamakla okunur: aylik kurusu kurusuna fark gizli bir ordunun giderini ele vermesin
export const roughMoney = (v, n = 2) => (num(v) ? Number(v.toPrecision(n)) : v);

// Izleyiciye giden dizi: delegasyon kendi degerlerini, oteki izleyici hem o ay hem bugun acik olanlari okur. Bossa null
export function trackFor(track, { delegation = false, secret = null } = {}) {
  if (!Array.isArray(track)) return null;
  const hid = hiddenNow(secret);
  const rows = track.slice(1).map((r) => {
    const [a, b] = r.split('|').map((x) => x.split(','));
    if (delegation) return a.join(',');
    return a.map((v, i) => (hid[i] || (b && b[i] === '-') ? '' : (b && b[i]) || v)).map((v, i) => (i === 3 && v ? small(roughMoney(Number(v))) : v)).join(',');
  });
  return rows.some((r) => r !== ',,,,') ? [track[0], ...rows] : null;
}

// Cizilecek noktalar: [{ date, v: [5 deger ya da null] }], en cok 60
export function trackPoints(track) {
  if (!Array.isArray(track)) return [];
  let d = track[0];
  return track.slice(1).map((r) => {
    const p = { date: d, v: r.split('|')[0].split(',').map((x) => (x === '' ? null : Number(x))) };
    d = firstOfNext(d);
    return p;
  }).slice(-TRACK_MONTHS);
}
