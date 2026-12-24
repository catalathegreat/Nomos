// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz arayuz kodu.
// SPEC-v17 6 (kol D): doseme sagligi. Saf modul: DOM ve Leaflet yok, zaman disaridan verilir (Node'da sinanir).
// Gecis kurali iki yoldan biri:
//   errors: son windowSize sonucta (yalniz load ve error girer) en az minErrors hata VE oran en az errorRatio
//   stall:  bekleyen istek varken stallMs boyunca hicbir sonuc gelmedi (istek askida; tarayici olay atmiyor, U-18)
// Leaflet'in katman 'load' olayi butun dosemeler hatali olsa da gelir; burada karsiligi yoktur (basari sayilmaz).
// empty: Esri'nin "veri yok" gri dosemesi. Ag calisiyor demektir (stall saatini yeniler) ama orana girmez.
// abort: iptal edilen istek (Leaflet tileabort). Sonuc degildir; yalniz bekleyen sayisini dusurur.

export const TILE_HEALTH_DEFAULTS = Object.freeze({ windowSize: 20, minErrors: 6, errorRatio: 0.7, stallMs: 8000 });

export function createTileHealth(options = {}) {
  const o = { ...TILE_HEALTH_DEFAULTS, ...options };
  let results = []; // true = hata, false = basari
  let pending = 0;
  let pendingSince = null;

  function push(isError) {
    results.push(isError);
    if (results.length > o.windowSize) results = results.slice(results.length - o.windowSize);
  }
  // bir sonuc geldi: bekleyen kaldiysa saat yeniden baslar, kalmadiysa durur
  function settle(now) {
    pending = Math.max(0, pending - 1);
    pendingSince = pending > 0 ? now : null;
  }

  return {
    reset() {
      results = [];
      pending = 0;
      pendingSince = null;
    },
    request(now) {
      if (pending === 0 || pendingSince === null) pendingSince = now;
      pending += 1;
    },
    load(now) { push(false); settle(now); },
    error(now) { push(true); settle(now); },
    empty(now) { settle(now); },
    abort() {
      pending = Math.max(0, pending - 1);
      if (pending === 0) pendingSince = null;
    },
    stallDueAt() {
      return pendingSince === null ? null : pendingSince + o.stallMs;
    },
    verdict(now) {
      const errors = results.filter(Boolean).length;
      if (errors >= o.minErrors && errors / results.length >= o.errorRatio) return { fallback: true, reason: 'errors' };
      if (pendingSince !== null && now - pendingSince >= o.stallMs) return { fallback: true, reason: 'stall' };
      return { fallback: false, reason: null };
    },
  };
}
