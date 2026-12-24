// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Il agirliklari ve koken agirligi (docs/SPEC-v46.md 2). Saf modul:
// tabloyu (public/data/il-payi.json) server/land-points.js okur ve linkLandWeights ile verir; tablo yoksa agirlik bilinmez (null) ve hicbir
// sey toprakla olceklenmez. Butun sayilar oyun verisidir.
let table = null;
// table: { 'TUR-34': [nufus payi, GSYIH payi] } ilin, kokeni olan ulkenin resmi toplamindaki payi (0-1) ya da null
export function linkLandWeights(t) { table = t && typeof t === 'object' ? t : null; }
export const provinceWeight = (code) => (table && Array.isArray(table[code]) ? table[code] : null);

// Karttaki land: { GRC: [kn, kg] }. Baska kokenden gelen topragin, ulkenin kendi topragina gore kac kat deger tasidigi. Kaydi olmayanda 1.
// Kartin KENDI kodundaki satir baska sey soyler: kendi topraginin sahipsiz kalan ve degeri karttan dusulmus payi (0-1); toprak yeniden
// sahiplenilince deger oradan geri gelir (looseLand)
const row = (card, code) => (card && card.land && Array.isArray(card.land[code]) ? card.land[code] : null);
export const originWeight = (card, origin) => (card && card.id !== origin && row(card, origin)) || [1, 1];
export const looseLand = (card) => (card && row(card, card.id)) || [0, 0];

// Kokenin agirligi, ulkeye yeni bir parca gelince. had: ulkenin gelmeden onceki degeri, all: elindeki topragin agirlikli toplami, old: bu
// kokenden elindeki [agirlik, kat], weight: gelenin agirligi, got: gelenin degeri (ulkenin parasiyla)
export function mixWeight({ had, all, old: [w0, k0], weight, got }) {
  const level = had / all; // ulkenin kendi topraginda bir birim agirlik kac eder
  const k = (w0 * k0 + got / level) / (w0 + weight);
  return Number(Math.min(1e9, Math.max(1e-9, k)).toPrecision(9));
}
