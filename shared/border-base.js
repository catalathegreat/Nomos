// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v29 2.2 ve 2.3: komite basina ulke sinir
// tabani. Sunucu (ayar normallestirme, gecirme dogrulamasi) ve istemci (hangi dosya yuklenir, menu satiri) ayni
// islevleri kullanir.
//
// settings.borderBase = 'il': ulke = illerinin birlesimi (public/data/countries-il.geojson). Alan yoksa eski taban
// (public/data/countries-50m.geojson). Varsayilan hic yazilmaz: alani olmayan eski komite acilip kaydedilince bayt bayt
// ayni kalir. Delegeye de gider (dogru dosyayi yuklemeli); baska gizli bir sey tasimaz.
//
// Gecirme (Hesap menusu > Komite > "Sinirlari illere oturt"): yalniz eski tabanda, ve komitede geometrisi degismis
// ulke kaydi ya da kind 'state' ogesi yoksa. Elle cizilmis sinirlar il cizgisine kendiliginden yapistirilmaz.

import { isProvinceCode } from './admin1.js';

export const BORDER_BASE_IL = 'il';
export const BORDER_BASE_FILES = Object.freeze({ '': '/data/countries-50m.geojson', il: '/data/countries-il.geojson' });

// settings.mapSet = '': dunya/modern (borderBase dosyasi). Digersine (ornek 'carthagerome' ya da
// ithal edilen bir set) MAP_SET_FILES'te belli bir dosya yoksa /data/maps/<set>/countries.geojson
// dondurulur. Set klasoru yoksa istemci/sunucu acik bir hata verir, modern summarya asla sessizce donulmez.
export const MAP_SET_MODERN = '';
export const MAP_SET_CARTHAGEROME = 'carthagerome';
export const MAP_SET_FILES = Object.freeze({ [MAP_SET_CARTHAGEROME]: '/data/countries-carthagerome.json' });
export const KNOWN_MAP_SETS = Object.freeze([MAP_SET_MODERN, MAP_SET_CARTHAGEROME]);

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Ayar degeri: yalniz 'il' tanir; gerisi (yok, bos, bozuk) eski taban ''
export function normalizeBorderBase(v) {
  return v === BORDER_BASE_IL ? BORDER_BASE_IL : '';
}

export function borderBaseOf(settings) {
  return isObj(settings) ? normalizeBorderBase(settings.borderBase) : '';
}

// Komitenin yukleyecegi tek ulke dosyasi (iki dosya ayni anda yuklenmez)
export function borderBaseUrl(settings) {
  return BORDER_BASE_FILES[borderBaseOf(settings)];
}

// Harita seti ayar degeri: bos ise modern; baska herhangi bir bos string gecerli bir set kimligidir (varligi
// routes.js'te, komite olusturulunda klasorun varligi ile dogrulanir).
export function normalizeMapSet(v) {
  if (typeof v !== 'string') return MAP_SET_MODERN;
  return v === '' ? MAP_SET_MODERN : v;
}

export function mapSetOf(settings) {
  return isObj(settings) ? normalizeMapSet(settings.mapSet) : MAP_SET_MODERN;
}

// Komitenin yukleyecegi tek ulke taban dosyasi. mapSet belli bir dosya isterse onu (MAP_SET_FILES overrides
// veya /data/maps/<set>/countries.geojson), degilse borderBase dosyasini dondurur. Set klasoru yoksa yukleme
// hatasi verir; modern summarya asla sessizce donulmez.
export function countryBaseFile(settings) {
  const ms = mapSetOf(settings);
  return ms ? (MAP_SET_FILES[ms] || `/data/maps/${ms}/countries.geojson`) : BORDER_BASE_FILES[borderBaseOf(settings)];
}

// Gecirmeyi durduran kayitlar: geometrisi (ana alanda ya da taslakta) degismis ulke kaydi ve devlet ogeleri (kind
// 'state'). Il kayitlari sinir tasimaz, sayilmaz. Doner: { countries: [kod], states: [{ id, title, titleEn }] }
export function borderFitBlockers(state) {
  const s = isObj(state) ? state : {};
  const countries = [];
  for (const [code, ov] of Object.entries(isObj(s.countries) ? s.countries : {})) {
    if (isProvinceCode(code) || !isObj(ov)) continue;
    if (isObj(ov.geometry) || (isObj(ov.pending) && isObj(ov.pending.geometry))) countries.push(code);
  }
  countries.sort();
  const states = [];
  for (const it of Array.isArray(s.items) ? s.items : []) {
    if (isObj(it) && it.type === 'polygon' && it.kind === 'state') {
      states.push({ id: String(it.id || ''), title: typeof it.title === 'string' ? it.title : '', titleEn: typeof it.titleEn === 'string' ? it.titleEn : '' });
    }
  }
  return { countries, states };
}

// Sunucu dogrulamasi (session:update yamasinda borderBase varsa). Doner: null (gecerli) ya da [tr, en] hata metni.
// Gecerli tek gecis: eski taban -> 'il', durduran kayit yokken. 'il' -> 'il' degisiklik degildir (null).
// Eski tabana donus yalniz Geri al ile olur (ayni adimin geri alinmasi); dogrudan yama reddedilir.
// nameOf(kod) -> [tr, en] (verilmezse kod)
export function borderBasePatchError(state, value, oldSettings, nameOf = null) {
  const now = borderBaseOf(oldSettings);
  if (value !== BORDER_BASE_IL) {
    return ['Sınır verisi yalnız illere oturtulabilir; eski veriye dönmek için Geri al kullanın',
      'Borders can only be fitted to provinces; use Undo to go back to the old data'];
  }
  if (now === BORDER_BASE_IL) return null;
  const b = borderFitBlockers(state);
  if (b.countries.length || b.states.length) {
    const names = (i) => [
      ...b.countries.map((c) => { const n = typeof nameOf === 'function' ? nameOf(c) : null; return (Array.isArray(n) && (n[i] || n[1 - i])) || c; }),
      ...b.states.map((x) => (i ? x.titleEn || x.title : x.title || x.titleEn) || x.id),
    ];
    const list = (i) => { const all = names(i); return all.length > 8 ? `${all.slice(0, 8).join(', ')} (+${all.length - 8})` : all.join(', '); };
    return [`Sınırı elle değiştirilmiş ülke var: ${list(0)}. Bu komite eski sınır verisinde kalır.`,
      `A country's border was changed by hand: ${list(1)}. This committee stays on the old border data.`];
  }
  return null;
}
