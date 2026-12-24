// Zorby Map: kurgusal Model BM kriz haritasi. Natural Earth ulke katmani, il katmani ve Kriz Masasi degisiklikleri
// (ad, stil, sinir, gizleme, bolme, birlestirme, toprak aktarma, baskent). Zararsiz arayuz kodu.
// v19: dosya bolundu; kod public/js/countries-*.js modullerindedir. Bu giris dosyasi ozgun disa aktarimlari ayni
// adla yeniden disa aktarir, ice aktaranlar (main.js, draw.js, paneller ...) degismeden calisir. Ilk satir
// countries-core.js: onun ice aktarma blogu ozgun dosyanin ice aktarma blogudur (dis modullerin degerlendirme sirasi ayni).
// SPEC-v44 3.4: bolme, birlestirme ve toprak aktarma (countries-splitmerge.js, countries-transfer.js) yalniz Kriz Masasinin isidir ve
// buradan verilmez: cizim araclari ve Gecmis dogrudan ice aktarir, delegeye inmez.
export {
  NEUTRAL_OVERRIDE_STYLE, NEW_OVERRIDE_VISIBILITY, getCountryFeature, isProvinceCode, provinceInfo, trNameOf,
  getOriginalName, admin1Count, admin1Mode, setAdmin1Mode, selectProvinceCountry, admin1Debug, countryAt, focusCountry,
  geometryFocusBounds, countryFocusBounds, initCountries, init, forEachBaseFeature, countriesReady,
} from './countries-core.js';
export {
  geoErrorText, countPositions, splitGeometry, mergeGeometries, validatePolygonGeometry, runGeo,
} from './countries-geo.js';
export {
  countryView, isCountryRemoved, hasCountryDraft, visibilityReachesOutside, getCountryNames, getCountryName,
  effectiveCountryGeometry, pickCountryLayerId, defaultCountryLayerId, updateCountry, countryUpdateOp, outsideViewers,
  chainHasDraft, discardDrafts, draftKeptItems, pendingRelatedItem, pendingRelated, linkedChangesEn, publishCountry,
  publishItem,
} from './countries-draft.js';
export { poleOfInaccessibility, countryLabelInfo, countryLabelDebug } from './countries-labels.js';
export {
  VIEW_VERTEX_LIMIT, beginBorderEdit, isBorderEditDirty, confirmLeaveBorderEdit, endBorderEdit,
} from './countries-border.js';
export { capitalFor, capitalsSnapshot, capitalsDebug, openCapitalPicker } from './countries-capitals.js';
