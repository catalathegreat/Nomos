// Zorby Map: kurgusal Model BM kriz haritasi. Haritadan gorunum okuma ve gorunume gitme (SPEC-v15 2).
// "Benim bolgem", kayitli gorunumler ve bultenin "Haritada goster" dugmesi ayni iki yardimciyi kullanir: ham
// map.getZoom() (7.5, 20.5 gibi) dogrudan sunucuya gitmez, ucuslar hareket azaltma tercihine uyar.

import { parseView, VIEW_ZOOM_MIN, VIEW_ZOOM_MAX, VIEW_LAT_MAX } from '/shared/views.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Haritanin su anki merkezi ve yakinligi; her zaman gecerli bir gorunum (enlem ve yakinlik araliga cekilir).
// Harita hazir degilse null.
export function viewFromMap(map) {
  if (!map || typeof map.getCenter !== 'function' || typeof map.getZoom !== 'function') return null;
  const c = map.getCenter();
  if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lng) || !Number.isFinite(map.getZoom())) return null;
  return parseView({
    lat: clamp(c.lat, -VIEW_LAT_MAX, VIEW_LAT_MAX),
    lng: c.lng,
    zoom: clamp(map.getZoom(), VIEW_ZOOM_MIN, VIEW_ZOOM_MAX),
  });
}

export function prefersReducedMotion() {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch { return false; }
}

// Gorunume git. Yakinlik verilmemisse (bulten konumu) haritanin su anki yakinligi kalir. Hareket azaltma tercihinde
// ya da animate: false iken ucus yok, dogrudan setView. Gecersiz gorunumde hicbir sey yapmaz ve false doner.
export function goToView(map, view, { animate = true, duration = 0.8 } = {}) {
  const v = parseView(view, { zoomOptional: true });
  if (!v || !map || typeof map.setView !== 'function') return false;
  const zoom = v.zoom === undefined ? map.getZoom() : v.zoom;
  if (animate && !prefersReducedMotion() && typeof map.flyTo === 'function') map.flyTo([v.lat, v.lng], zoom, { duration });
  else map.setView([v.lat, v.lng], zoom, { animate: false });
  return true;
}
