// Kriz bulteni (docs/SPEC-v9.md 2.1). Kurgusal Model BM kriz haritasi oyunu.
// Oturum alani `bulletins: [{ id, text, createdAt, updatedAt, visibility }]`. Kriz Masasi yazar; delege yalniz okur
// (emir yok kurali: yanit, yorum, tepki alani yok). Metin kullanici icerigidir: tek kutu, ceviri alani yok.
// Gorunurluk ogelerle ayni bicim; katman olmadigi icin 'inherit' yoktur (yalniz Kriz Masasina iner).
// Bos liste diske yazilmaz (oturum, yedek, proje): alan ancak ilk bultenle dogar, son bulten silinince kalkar.
// Sunucu ve istemci ayni modulu kullanir; DOM ve ag yok.
import { normalizeVisibility } from './schema.js';
import { parseView } from './views.js';

export const BULLETIN_TEXT_MAX = 2000;
export const BULLETINS_MAX = 500;
const ID_RE = /^[a-z]+_[a-z0-9]{6,24}$/;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// ---------------------------------------------------------------- haritaya ilistirme (SPEC-v15 6)
// bulletin.place = { lat, lng, zoom? } ya da bulletin.itemId = oge kimligi. Birbirini dislar; alan yalniz doluyken
// yazilir (konumsuz bultenin diskteki ve teldeki bicimi bayt bayt ayni). Konum dogrulamasi tek yerde: parseView
// (shared/views.js), yakinlik istege bagli. Oge bagi yalniz kimliktir: konum bultende saklanmaz, oge silinince bag
// sarkar (delegeye gitmez; geri al ogeyi getirince yeniden calisir).
export function bulletinPlace(raw) {
  return parseView(raw, { zoomOptional: true });
}

export function isBulletinItemId(v) {
  return typeof v === 'string' && ID_RE.test(v);
}

// { kind: 'place', place } | { kind: 'item', id } | null. Ikisi birden varsa (elle bozulmus kayit) oge bagi kazanir.
export function bulletinAnchor(b) {
  if (!isObj(b)) return null;
  if (isBulletinItemId(b.itemId)) return { kind: 'item', id: b.itemId };
  const place = bulletinPlace(b.place);
  return place ? { kind: 'place', place } : null;
}

// Bultenin gorunurlugu: ogelerle ayni normallestirme, 'inherit' ve tanimsiz deger 'admin' olur
export function bulletinVisibility(v) {
  return normalizeVisibility(isObj(v) ? v : null, { forLayer: true });
}

// SPEC-v44 2.3: haberin kaynagi (istege bagli; alan yalniz seciliyken yazilir). head: kartin ve sunumun basligi
const source = (key, label, labelEn, head, headEn) => Object.freeze({ key, label, labelEn, head, headEn });
export const BULLETIN_SOURCES = Object.freeze([
  source('staff', 'Kriz Masası', 'Crisis Staff', 'Kriz Masası açıklaması', 'Crisis Staff statement'),
  source('press', 'Gazete', 'Newspaper', 'Gazete haberi', 'Newspaper report'),
  source('un', 'BM', 'UN', 'BM açıklaması', 'UN statement'),
  source('leak', 'Sızıntı', 'Leak', 'Sızdırılan bilgi', 'Leaked information'),
]);
export const bulletinSource = (key) => BULLETIN_SOURCES.find((x) => x.key === key) || null;

// Metin: dize olmali; bastaki ve sondaki bosluk kirpilir. Doner: kirpilmis metin ya da null (gecersiz tur)
export function bulletinText(v) {
  if (typeof v !== 'string') return null;
  return v.trim();
}

// ---------------------------------------------------------------- gorseller (SPEC-v11 karar 11)
// Bulten = istege bagli not + 0-4 gorsel, ikisinden en az biri dolu. Bultende yalniz kucuk ust bilgi durur:
//   media: [{ id, mime, bytes, name, w, h, clean?, preview? }]
//   id: sunucunun urettigi kimlik (dosya adi; kullanici girdisinden turemez)   mime: dort sabit turden biri
//   bytes: orijinal dosyanin boyutu   name: indirme adi (temizlenmis, uzanti turden)   w, h: 1..20000 ya da 0 (bilinmiyor)
//   preview: { bytes, mime } kucuk gorunum dosyasi varsa
//   clean: true (SPEC-v12 madde 8) yuklerken konum ve cihaz bilgisi silindiyse ve sunucu dosyada kalmadigini
//          dogruladiysa; yoksa alan hic yazilmaz (eski kayitlar ve oldugu gibi yuklenen dosyalar bugunku bicimde)
// Baytlar oturuma, yedege ve soket durumuna girmez (server/media.js ayri dosyada tutar). `media` bossa alan hic
// yazilmaz: gorseli olmayan bultenin diskteki ve teldeki bicimi SPEC-v9'daki ile bayt bayt aynidir.
export const BULLETIN_MEDIA_MAX = 4;
export const MEDIA_ID_RE = /^md_[a-z0-9]{12,24}$/;
export const MEDIA_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const MEDIA_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
export const MEDIA_NAME_MAX = 120;
export const MEDIA_DIM_MAX = 20000;

// Dosya adinin govdesi: yol atilir (son / ya da \ sonrasi), denetim ve gorunmez yon karakterleri, Windows'un ve
// HTTP basliginin sevmedigi isaretler silinir, bastaki ve sondaki nokta ile bosluk kirpilir. Bos kalirsa ''.
export function cleanFileName(name) {
  let v = typeof name === 'string' ? name : '';
  v = v.slice(Math.max(v.lastIndexOf('/'), v.lastIndexOf('\\')) + 1);
  v = v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').replace(/[<>:"|?*;%]/g, '');
  return v.replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '');
}

// Indirme adi: temizlenmis govde + ture gore uzanti (rapor.html adiyla gelen PNG rapor.png olur). En cok 120 karakter.
export function mediaFileName(name, mime) {
  const ext = MEDIA_EXT[mime] || 'bin';
  let stem = cleanFileName(name).replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[.\s]+$/, '');
  if (!stem) stem = 'gorsel';
  // Inceleme GV-7: kesim bir vekil ciftin (emoji) ortasina denk gelirse yarim kalan birim atilir; yoksa ad indirme
  // basliginda kodlanamaz (encodeURIComponent URIError) ve bultene bozuk dize olarak yazilir
  const cut = stem.slice(0, MEDIA_NAME_MAX - ext.length - 1).replace(/[\uD800-\uDBFF]$/, '').replace(/[.\s]+$/, '') || 'gorsel';
  return `${cut}.${ext}`;
}

// Tek gorsel kaydi. Gecersizse null.
export function normalizeMedia(raw) {
  if (!isObj(raw) || typeof raw.id !== 'string' || !MEDIA_ID_RE.test(raw.id)) return null;
  if (!MEDIA_MIMES.includes(raw.mime)) return null;
  if (!Number.isInteger(raw.bytes) || raw.bytes <= 0) return null;
  const dim = (v) => (Number.isInteger(v) && v >= 1 && v <= MEDIA_DIM_MAX ? v : 0);
  const w = dim(raw.w);
  const h = dim(raw.h);
  const out = { id: raw.id, mime: raw.mime, bytes: raw.bytes, name: mediaFileName(raw.name, raw.mime), w: w && h ? w : 0, h: w && h ? h : 0 };
  if (raw.clean === true) out.clean = true;
  const p = raw.preview;
  if (isObj(p) && MEDIA_MIMES.includes(p.mime) && Number.isInteger(p.bytes) && p.bytes > 0) out.preview = { bytes: p.bytes, mime: p.mime };
  return out;
}

// Bultenin gorsel listesi: gecersiz ve tekrarlanan kayitlar atilir, en cok BULLETIN_MEDIA_MAX. Doner: dizi (bos olabilir)
export function normalizeMediaList(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const m = normalizeMedia(raw);
    if (!m || seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
    if (out.length >= BULLETIN_MEDIA_MAX) break;
  }
  return out;
}

// Bultenin gorsel kimlikleri (bos dizi olabilir)
export function bulletinMediaIds(b) {
  return isObj(b) && Array.isArray(b.media) ? b.media.map((m) => (isObj(m) ? m.id : '')).filter(Boolean) : [];
}

// Diskten ya da proje dosyasindan gelen tek bulten. Gecersizse null. Uzun metin 2000 karakterde kesilir (elle
// duzenlenmis dosya); metni de gorseli de olmayan bulten atlanir.
export function normalizeBulletin(raw) {
  if (!isObj(raw) || typeof raw.id !== 'string' || !ID_RE.test(raw.id)) return null;
  const text = bulletinText(raw.text);
  const media = normalizeMediaList(raw.media);
  if (!text && !media.length) return null;
  const createdAt = Number.isFinite(raw.createdAt) ? raw.createdAt : 0;
  const updatedAt = Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;
  const out = { id: raw.id, text: (text || '').slice(0, BULLETIN_TEXT_MAX), createdAt, updatedAt, visibility: bulletinVisibility(raw.visibility) };
  if (media.length) out.media = media;
  // SPEC-v14 4.1: sabit bulten; yalniz true iken yazilir (media gibi), anahtar en sonda. Bu satir olmasa sunucu her
  // yeniden basladiginda sabitleme sessizce kaybolurdu (upgradeSession ve ice aktarim settleBulletins cagirir).
  if (raw.pinned === true) out.pinned = true;
  // SPEC-v15 6: konum ya da oge bagi; yalniz doluyken, pinned'den sonra. Ikisi birden gelirse oge bagi kalir (daha dar
  // suzulur, yanlislikla daha az sey acilir). Bu satirlar olmasa bag her yeniden baslatmada sessizce kaybolurdu.
  const anchor = bulletinAnchor(raw);
  if (anchor && anchor.kind === 'item') out.itemId = anchor.id;
  else if (anchor) out.place = anchor.place;
  if (bulletinSource(raw.source)) out.source = raw.source;
  return out;
}

// Gorunurluk listelerinden artik olmayan profil ve gruplar atilir (profil/grup silinince). Degismediyse ayni nesne.
export function pruneBulletinVisibility(b, profileIds, groupIds) {
  const v = b.visibility;
  const ap = profileIds ? v.allowedProfiles.filter((id) => profileIds.has(id)) : v.allowedProfiles;
  const ag = groupIds ? v.allowedGroups.filter((id) => groupIds.has(id)) : v.allowedGroups;
  if (ap.length === v.allowedProfiles.length && ag.length === v.allowedGroups.length) return b;
  return { ...b, visibility: { ...v, allowedProfiles: ap, allowedGroups: ag } };
}

// ---------------------------------------------------------------- sabit bulten (SPEC-v14 4.1)
// pinned yalniz true iken yazilir (media ile ayni kural): sabit olmayan bultenin diskteki ve teldeki hali degismez.
export const BULLETIN_PINNED_MAX = 3;

export function isPinned(b) {
  return !!b && b.pinned === true;
}

// Gosterim sirasi: once sabitler, sonra otekiler; iki grup kendi icinde yeniden eskiye (createdAt). Girdi degismez.
export function orderBulletins(list) {
  const arr = Array.isArray(list) ? list.filter(Boolean) : [];
  const byNew = (a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
  return [...arr.filter(isPinned).sort(byNew), ...arr.filter((b) => !isPinned(b)).sort(byNew)];
}

// Liste: gecersizler ve tekrarlanan kimlikler atlanir, en fazla BULLETINS_MAX (en yeniler kalir). profileIds/groupIds
// (Set) verilirse gorunurluk listeleri onlara gore temizlenir. Doner: dizi (bos olabilir; diske yazmayi cagiran onler).
export function normalizeBulletins(list, { profileIds = null, groupIds = null } = {}) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const b = normalizeBulletin(raw);
    if (!b || seen.has(b.id)) continue;
    seen.add(b.id);
    out.push(pruneBulletinVisibility(b, profileIds, groupIds));
  }
  const kept = out.length > BULLETINS_MAX ? out.slice(out.length - BULLETINS_MAX) : out;
  return capPinned(kept);
}

// SPEC-v14 4.1: elle duzenlenmis dosyada ya da proje dosyasinda BULLETIN_PINNED_MAX'tan fazla sabit varsa en yeni
// (createdAt; esitlikte listede sonra gelen) ucu sabit kalir, otekilerin isareti silinir; bulten silinmez. BULLETINS_MAX
// kirpmasindan SONRA uygulanir: kirpilan eski bir sabit sayilip kalan bir sabitin isaretini silmesin.
function capPinned(list) {
  const pinned = list.map((b, i) => [b, i]).filter(([b]) => isPinned(b));
  if (pinned.length <= BULLETIN_PINNED_MAX) return list;
  pinned.sort(([a, ia], [b, ib]) => ((Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)) || (ib - ia));
  const drop = new Set(pinned.slice(BULLETIN_PINNED_MAX).map(([, i]) => i));
  return list.map((b, i) => {
    if (!drop.has(i)) return b;
    const { pinned: _gone, ...rest } = b;
    return rest;
  });
}

// Oturumun bulten alanini yerinde duzenler: gecerli liste ya da (bossa) alan silinir. Doner: bulten sayisi
export function settleBulletins(s, opts = {}) {
  if (!isObj(s)) return 0;
  const list = normalizeBulletins(s.bulletins, opts);
  if (list.length) s.bulletins = list;
  else delete s.bulletins;
  return list.length;
}
