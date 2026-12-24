// Zorby Map: kurgusal Model BM kriz haritasi. Herkese acik izleyici, tek nesne (SPEC-v17 2.2, K-13).
// Sunum kipi (gece 9 Kas istemci 7), yazdirma, tur oynaticisi (B) ve kronoloji (C) ayni nesneyi kullanir. Hicbir
// profille eslesmeyen, grubu olmayan bir izleyici: yalniz gorunurlugu 'public' olan oge, ulke ve katmanlari gorur
// (filterStateFor delege suzmesinin aynisi). public/js/store.js bu adi yeniden disa verir.
export const PUBLIC_VIEWER = Object.freeze({
  id: '\u0000public-viewer', role: 'observer', username: '', displayName: '', displayNameEn: '', groupIds: Object.freeze([]), canEdit: false,
});
