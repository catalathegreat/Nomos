// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Il / vilayet (admin-1) verisinin tembel
// yukleyicisi ve il katmaninin saf yardimcilari. Cizim, secim ve boyama countries.js'tedir: il, ulke katmaninin bir
// parcasi gibi davranir (ayni degisiklik kaydi, ayni panel, ayni gorunurluk). Bu dosya DOM'a dokunmaz.
//
// Veri: public/data/admin1/<ULKE>.json (tools/admin1_data.mjs uretir; Natural Earth 10m admin-1, kamu mali).
// Ozel harita setinde public/data/maps/<set>/admin1/<ULKE>.json. Hicbir il dosyasi uygulamanin ilk
// yuklemesine girmez: yalniz il sinirlari acik ulke ya da gorunur bir il degisikligi olan ulke
// istendiginde yuklenir. index.json da ancak Kriz Masasi bir ulke panelini actiginda istenir.
import { isProvinceCode } from '/shared/admin1.js';
import { asset } from './asset.js';
import { mapSetOf } from '/shared/border-base.js';

export const ADMIN1_BASE = asset('/data/admin1/');

// Ayarlara gore admin1 dizini: ozel harita seti icin maps/<set>/admin1/, digeride global admin1/
export function admin1Base(settings) {
  const ms = mapSetOf(settings);
  return ms ? asset(`/data/maps/${ms}/admin1/`) : ADMIN1_BASE;
}

// ---------------------------------------------------------------- saf yardimcilar (test/v19-il-istemci.test.js)

// Il dosyasindan gecerli il nesneleri: kimligi il kodu, geometrisi Polygon/MultiPolygon olanlar, ulkesi dosyanin ulkesi
export function parseAdmin1(adm0, gj) {
  const out = [];
  for (const f of Array.isArray(gj && gj.features) ? gj.features : []) {
    if (!f || !isProvinceCode(f.id) || f.id.slice(0, 3) !== adm0) continue;
    const g = f.geometry;
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon') || !Array.isArray(g.coordinates)) continue;
    const p = f.properties && typeof f.properties === 'object' ? f.properties : {};
    const s = (v) => (typeof v === 'string' ? v : '');
    out.push({
      type: 'Feature', id: f.id, geometry: g,
      properties: { adm0, name: s(p.name), nameTr: s(p.nameTr) || s(p.nameEn) || s(p.name), nameEn: s(p.nameEn) || s(p.name), type: s(p.type), typeEn: s(p.typeEn) },
    });
  }
  return out;
}

// Degisikligi olmayan ilin cizgisi: ulke sinirindan ince ve kesikli (ayni tema rengi), dolgu yok (tik tutsun diye
// cok dusuk opaklik). Renk anlam tasimaz: yalniz ulke sinirindan ayirt edilsin diye kalinlik ve kesik cizgi.
export function provinceBaseStyle(base) {
  return { ...base, weight: Math.max(0.7, (Number(base.weight) || 0.8) * 0.9), opacity: Number(base.opacity) || 0.9, dashArray: '5 3', fill: true, fillOpacity: 0.001 };
}

// Ilin etkin dildeki asil adi (degisiklik yoksa haritada gorunen)
export function provinceOriginalName(feature, lang) {
  const p = (feature && feature.properties) || {};
  return (lang === 'en' ? p.nameEn || p.name || p.nameTr : p.nameTr || p.nameEn || p.name) || (feature && feature.id) || '';
}

// Ilin tur adi (or. "İl", "Eyalet"); Turkce yoksa Ingilizce
export function provinceTypeName(feature, lang) {
  const p = (feature && feature.properties) || {};
  return ((lang === 'en' ? p.typeEn || p.type : p.type || p.typeEn) || '').split('|')[0]; // veride "Municipality|Governarate" gibi iki ad
}

// Il etiketinin yazi boyutu: ulke adlarindan kucuk (en fazla 13 px)
export function provinceLabelFont(countryFont) {
  return Math.max(9, Math.min(13, countryFont - 2));
}

// Il etiketinin onceligi: ayni olcudeki degisikliksiz ulke adi her zaman one gecer (ulke adlari 1e9 tasir)
export function labelPriority({ selected, changed, province, s }) {
  return (selected ? 4e9 : 0) + (changed ? 2e9 : 0) + (province ? 0 : 1e9) + s;
}

// Ulke panelindeki "Il sinirlari" seciminin degeri: '' (kapali) | 'admin' | 'public'
export function admin1ModeOf(settings, adm0) {
  const a = settings && settings.admin1 && typeof settings.admin1 === 'object' ? settings.admin1 : {};
  return a[adm0] === 'public' || a[adm0] === 'admin' ? a[adm0] : '';
}

// session:update yamasi: secilen ulkenin kipi degisir, digerleri aynen kalir ('' kapatir)
export function admin1Patch(settings, adm0, mode) {
  const a = { ...(settings && settings.admin1 && typeof settings.admin1 === 'object' ? settings.admin1 : {}) };
  if (mode === 'public' || mode === 'admin') a[adm0] = mode; else delete a[adm0];
  return { settings: { admin1: a } };
}

// ---------------------------------------------------------------- yukleyici

const cache = new Map(); // ulke -> Promise<feature[]>
let indexPromise = null;
let indexData = null;
let indexPromiseFor = null;

async function getJson(url, fetchFn) {
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// Ulkenin illeri (ayni ulke ikinci kez indirilmez; basarisiz yukleme sonra yeniden denenebilir)
export function loadAdmin1Country(adm0, fetchFn = globalThis.fetch, settings = null) {
  if (!/^[A-Z]{3}$/.test(adm0)) return Promise.resolve([]);
  const cacheKey = settings ? `${adm0}|${mapSetOf(settings)}` : adm0;
  let p = cache.get(cacheKey);
  if (!p) {
    p = getJson(`${admin1Base(settings)}${adm0}.json`, fetchFn).then((gj) => parseAdmin1(adm0, gj));
    p.catch(() => cache.delete(cacheKey));
    cache.set(cacheKey, p);
  }
  return p;
}

// { ULKE: { n, bytes } } dizini; yuklenemezse bos. Ozel harita setinde o setin kendi dizini okunur.
export function loadAdmin1Index(fetchFn = globalThis.fetch, settings = null) {
  const ms = mapSetOf(settings);
  const key = ms || 'global';
  if (indexPromiseFor === key && indexData) return indexPromise;
  indexPromiseFor = key;
  indexPromise = null;
  indexData = null;
  indexPromise = getJson(`${admin1Base(settings)}index.json`, fetchFn)
    .then((d) => { indexData = d && d.countries && typeof d.countries === 'object' ? d.countries : {}; return indexData; })
    .catch((e) => { indexPromiseFor = null; indexPromise = null; throw e; });
  return indexPromise;
}

// Dizin yuklendiyse ulkenin il sayisi, yuklenmediyse null
export function admin1CountOf(adm0, settings = null) {
  const ms = mapSetOf(settings);
  const key = ms || 'global';
  if (indexPromiseFor !== key || !indexData) return null;
  const c = indexData[adm0];
  return c && Number.isFinite(c.n) ? c.n : 0;
}

// testler icin
export function resetAdmin1Cache() {
  cache.clear();
  indexPromise = null;
  indexPromiseFor = null;
  indexData = null;
}
