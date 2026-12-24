// Zorby Map: kurgusal Model BM kriz haritasi. Harita gorunumu cekirdegi (SPEC-v15 2).
// Bir "gorunum" haritada bir nokta ve yakinliktir: { lat, lng, zoom }. Uc yerde kullanilir: tarafin acilis gorunumu
// (profile.homeView), Kriz Masasinin kayitli gorunumleri (session.views) ve bultene ilistirilen konum (bulletin.place,
// yakinlik istege bagli). Tek dogrulama kurali burada durur; kollar kendi kuralini yazmaz.
// Iskelette yalniz sabitler, parseView ve viewSig var; normalizeHomeView, normalizeViews, chooseInitialView C kolunun.

export const VIEWS_MAX = 20;
export const VIEW_NAME_MAX = 60;
export const VIEW_ZOOM_MIN = 2;
export const VIEW_ZOOM_MAX = 20;
export const VIEW_LAT_MAX = 85;
// Sarmadan once kabul edilen en buyuk boylam: Leaflet dunya kopyalari birkac turu gecmez; 1e308 gibi bir deger cift
// duyarlikta rastgele bir kalana sarilirdi (inceleme R1-2), reddedilir
export const VIEW_LNG_RAW_MAX = 3600;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const round4 = (v) => Math.round(v * 10000) / 10000;

// Boylami -180..180 araligina sarar (Leaflet dunya kopyalarinda 190, -200 gibi degerler verebilir)
export function wrapLng(lng) {
  if (!num(lng)) return NaN;
  const w = ((lng + 180) % 360 + 360) % 360 - 180;
  return w === -180 && lng > 0 ? 180 : w;
}

// Siki okuma: gecersizse null. Sayi olmayan (metin, NaN, Infinity), aralik disi enlem ya da yakinlik reddedilir.
// Boylam sarilir; enlem ve boylam 4 ondaliga (yaklasik 11 m), yakinlik 0,5 adima yuvarlanir (harita zoomSnap 0,5).
// zoomOptional: yakinlik hic verilmemisse (undefined ya da null) sonucta zoom anahtari olmaz; verilmis ama gecersizse null.
export function parseView(raw, { zoomOptional = false } = {}) {
  if (!isObj(raw)) return null;
  if (!num(raw.lat) || !num(raw.lng)) return null;
  if (Math.abs(raw.lng) > VIEW_LNG_RAW_MAX) return null;
  if (raw.lat < -VIEW_LAT_MAX || raw.lat > VIEW_LAT_MAX) return null;
  const lng = wrapLng(raw.lng);
  if (!num(lng)) return null;
  const out = { lat: round4(raw.lat), lng: round4(lng) };
  if (raw.zoom === undefined || raw.zoom === null) return zoomOptional ? out : null;
  if (!num(raw.zoom)) return null;
  const zoom = Math.round(raw.zoom * 2) / 2;
  if (zoom < VIEW_ZOOM_MIN || zoom > VIEW_ZOOM_MAX) return null;
  out.zoom = zoom;
  return out;
}

// Iki gorunumun ayni olup olmadigini karsilastirmak icin kisa imza; gecersizse ''
export function viewSig(v) {
  const p = parseView(v, { zoomOptional: true });
  if (!p) return '';
  return `${p.lat},${p.lng},${p.zoom === undefined ? '' : p.zoom}`;
}

// ---------------------------------------------------------------- C kolu (SPEC-v15 5)

// Depodaki kimlik bicimi (shared/schema.js ID_RE ile ayni)
export const VIEW_ID_RE = /^[a-z]+_[a-z0-9]{6,24}$/;
// Denetim (C0, C1), yon degistirme (bidi) ve sifir genislikli karakterler: menude adin ve sira numarasinin yerlesimini
// bozarlar (inceleme R1-3). NBSP ve dar bosluk korunur. Birlestirme denetimleri (U+200C, U+200D) yon degistirmez ve
// Farsca yarim bosluk ile emoji dizileri icin gereklidir: sozcuk icinde kalir, yalniz bas ve sonda kirpilir (Y-2).
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
const JOINER_EDGE_RE = /^[\s\u200c\u200d]+|[\s\u200c\u200d]+$/g;

// Kayittan (eski ya da elle bozulmus) acilis gorunumu: parseView'in duzelttigi hali ya da null (alan silinir)
export function normalizeHomeView(raw) {
  return parseView(raw);
}

// Kayitli gorunum adi: denetim karakterleri silinir, kirpilir. Metin degilse null; bos ise ''.
export function cleanViewName(raw) {
  if (typeof raw !== 'string') return null;
  return raw.replace(CONTROL_RE, '').replace(JOINER_EDGE_RE, '');
}

// Kriz Masasinin kayitli gorunum listesi: bozuk satir, bicimsiz ya da tekrar eden kimlik, bos ad atilir; ad
// VIEW_NAME_MAX'ta kesilir; en cok VIEWS_MAX (fazlasi sondan duser). Sira ekleme sirasidir.
export function normalizeViews(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    if (out.length >= VIEWS_MAX) break;
    if (!isObj(raw) || typeof raw.id !== 'string' || !VIEW_ID_RE.test(raw.id) || seen.has(raw.id)) continue;
    const name = cleanViewName(raw.name);
    const v = parseView(raw);
    if (!name || !v) continue;
    seen.add(raw.id);
    out.push({ id: raw.id, name: name.slice(0, VIEW_NAME_MAX), lat: v.lat, lng: v.lng, zoom: v.zoom });
  }
  return out;
}

// Son gezilen yerin yerel depo anahtari: oturum ve profil basina (ortak cihazda bir taraf otekinin yerini devralmaz)
export function viewStorageKey(sessionId, profileId) {
  if (!sessionId || !profileId) return '';
  return `zorby.view.${sessionId}.${profileId}`;
}
// v14 ve oncesinin anahtari: yalniz Kriz Masasi rolunde yedek olarak okunur, yazilmaz (K-14)
export function legacyViewKey(sessionId) {
  return sessionId ? `zorby.view.${sessionId}` : '';
}

// Yerel kayit { c: [lat, lng], z, hv? } -> { lat, lng, zoom, hv } ya da null
export function readSavedView(raw) {
  if (!isObj(raw) || !Array.isArray(raw.c) || raw.c.length !== 2 || !raw.c.every(num) || !num(raw.z)) return null;
  return { lat: raw.c[0], lng: raw.c[1], zoom: raw.z, hv: typeof raw.hv === 'string' ? raw.hv : '' };
}

// Yerel kayit: gorunum ve haritanin o an uyguladigi acilis gorunumunun imzasi (yoksa alan yazilmaz)
export function savedViewRecord(view, hv) {
  if (!isObj(view) || !num(view.lat) || !num(view.lng) || !num(view.zoom)) return null;
  const rec = { c: [view.lat, view.lng], z: view.zoom };
  if (typeof hv === 'string' && hv) rec.hv = hv;
  return rec;
}

// "Benim bolgem" ve ilk acilisin hedefi: dar haritada (600 px alti) bir basamak uzak, en az VIEW_ZOOM_MIN
export function homeTargetView(homeView, narrow = false) {
  const v = parseView(homeView);
  if (!v) return null;
  if (narrow) v.zoom = Math.max(VIEW_ZOOM_MIN, v.zoom - 1);
  return v;
}

// Haritanin ilk gorunumu (SPEC-v15 5, K-14). saved: profil anahtarindaki kayit, legacy: eski anahtardaki kayit (ham),
// homeView: bakan profilin acilis gorunumu, settings: oturum ayarlari ({ center, zoom }), fallback: { lat, lng, zoom }.
// Sira (Kriz Masasi disinda): acilis var ve kayit yok ya da kayittaki imza farkli -> acilis (bir kez); kayit -> kayit;
// oturum ayari; varsayilan. Eski anahtar yalniz Kriz Masasinda, acilis Kriz Masasinda hic kullanilmaz.
// Doner { lat, lng, zoom, source, hv }: hv haritanin uyguladigi acilis imzasi, kayda yazilir.
export function chooseInitialView({ saved = null, legacy = null, homeView = null, settings = null, isAdmin = false, narrow = false, fallback = null } = {}) {
  const sv = readSavedView(saved);
  const hv = isAdmin ? null : parseView(homeView);
  const sig = hv ? viewSig(hv) : '';
  if (hv && (!sv || sv.hv !== sig)) return { ...homeTargetView(hv, narrow), source: 'home', hv: sig };
  if (sv) return { lat: sv.lat, lng: sv.lng, zoom: sv.zoom, source: 'saved', hv: sig };
  const lv = isAdmin ? readSavedView(legacy) : null;
  if (lv) return { lat: lv.lat, lng: lv.lng, zoom: lv.zoom, source: 'legacy', hv: '' };
  const fb = isObj(fallback) && num(fallback.lat) && num(fallback.lng) && num(fallback.zoom) ? fallback : { lat: 33.5, lng: 35.7, zoom: 6 };
  const st = isObj(settings) ? settings : {};
  const c = Array.isArray(st.center) && st.center.length === 2 && st.center.every(num) ? st.center : null;
  // her komite Lubnan'la dogar (shared/schema.js): degistirilmemis ayar secim sayilmaz, harita icerige gore acilir (v49 P-8)
  const born = c && c[0] === fb.lat && c[1] === fb.lng && (!num(st.zoom) || st.zoom === fb.zoom);
  if (c && !born) return { lat: c[0], lng: c[1], zoom: num(st.zoom) ? st.zoom : fb.zoom, source: 'settings', hv: sig };
  return { lat: fb.lat, lng: fb.lng, zoom: fb.zoom, source: 'default', hv: sig };
}

// Kayitli gorunum listesinin imzasi (kimlik, ad, konum, sira): acik menu ve "Gorunumleri yonet" penceresi bu imza
// degisince yeniden kurulur (K-21)
export function viewsListSig(list) {
  if (!Array.isArray(list)) return '';
  return list.filter(isObj).map((v) => `${v.id}|${v.name}|${viewSig(v)}`).join('\n');
}

// Sunumda 1-9 tuslari: ilk dokuz kayitli gorunumun sirasi (0-8) ya da -1. Yalniz sunumda; pencere aciksa, tus
// tekrarinda, degistirici tusla ve metin kutusu odaktayken calismaz (K-17).
export function presentViewIndex(e, { presenting = false, modalOpen = false, typing = false } = {}) {
  if (!e || !presenting || modalOpen || typing) return -1;
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return -1;
  if (typeof e.key !== 'string' || !/^[1-9]$/.test(e.key)) return -1;
  return Number(e.key) - 1;
}
