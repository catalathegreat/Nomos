// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Isgal ve abluka isaretinin cizimi (docs/SPEC-v41.md 4.5):
// harita rozeti (render.js), ikon paneli ve ulke penceresi (siege-ui.js) ayni isareti kullanir.
// Kucuk isaretler (renk anlam tasimaz): isgal bayrakli kale, abluka capa uzerinde yasak cizgisi
export const SIEGE_SVG = Object.freeze({
  occupied: '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true" focusable="false"><path class="zm-eco-ln" d="M3 11V1.2M3 1.8h6.6L7.8 4.1l1.8 2.3H3"/></svg>',
  blockaded: '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true" focusable="false"><circle cx="6" cy="6" r="4.6" class="zm-eco-ln"/><path class="zm-eco-ln" d="M2.8 2.8l6.4 6.4"/></svg>',
});
