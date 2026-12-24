// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v28 1.4: "Birligi bol" penceresi acikken parcalarin
// konacagi yerler haritada hayalet isaretlerle gorunur. Yari saydam, kesik cizgili, numarali daireler; komutanlik olacaksa ana ikonun
// cevresinde ince halka. Konumlar onizlemenin (splitItem -> placeParts) konumlaridir. Katman tiklanmaz, kayda ve sunucuya gitmez;
// pencere kapaninca kalkar. Renk anlam tasimaz (notr ton, ayrim numara ile). SPEC-v30: hayalet gorunum merkezine en yakin dunya
// kopyasinda (bolunen birlik 180 cevresindeyse parcalar onun yaninda gorunur).
import { getMap } from './map.js';
import { nearLng } from './view-copy.js';

const PANE = 'zmGhost';
let layer = null;
let shown = 0;
let mapOverride = null;

// Yalniz test: sahte harita
export function useGhostMap(map) { mapOverride = map || null; }
const mapNow = () => mapOverride || getMap();

// Onizlemeden hayalet konumlar: { parts: [{ n, lat, lng }], ring: { lat, lng } | null }
export function ghostSpots(r, keep, item) {
  const parts = (r && Array.isArray(r.parts) ? r.parts : []).map((p, i) => {
    const c = p && p.geometry && Array.isArray(p.geometry.coordinates) ? p.geometry.coordinates : null;
    return c && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? { n: i + 1, lat: c[1], lng: c[0] } : null;
  }).filter(Boolean);
  const c = item && item.geometry && item.geometry.type === 'Point' ? item.geometry.coordinates : null;
  return { parts, ring: keep === 'command' && Array.isArray(c) ? { lat: c[1], lng: c[0] } : null };
}

function paneOf(map) {
  if (typeof map.getPane !== 'function') return undefined;
  let pane = map.getPane(PANE);
  if (!pane && typeof map.createPane === 'function') {
    pane = map.createPane(PANE);
    if (pane && pane.style) { pane.style.zIndex = '640'; pane.style.pointerEvents = 'none'; }
  }
  return pane ? PANE : undefined;
}

// Cizer (oncekini kaldirarak). Doner: cizilen isaret sayisi (harita yoksa 0)
export function showGhost(spots) {
  clearGhost();
  const map = mapNow();
  const Lf = globalThis.L;
  if (!map || !Lf || typeof Lf.layerGroup !== 'function' || typeof Lf.marker !== 'function' || typeof Lf.divIcon !== 'function' || !spots) return 0;
  const pane = paneOf(map);
  const opts = (icon) => ({ icon, interactive: false, keyboard: false, bubblingMouseEvents: false, ...(pane ? { pane } : {}) });
  const group = Lf.layerGroup();
  if (spots.ring) {
    group.addLayer(Lf.marker([spots.ring.lat, nearLng(map, spots.ring.lng)], opts(Lf.divIcon({ className: 'zm-ghost-ring', html: '', iconSize: [56, 56] }))));
  }
  for (const p of spots.parts) {
    group.addLayer(Lf.marker([p.lat, nearLng(map, p.lng)], opts(Lf.divIcon({ className: 'zm-ghost', html: `<span aria-hidden="true">${p.n}</span>`, iconSize: [30, 30] }))));
  }
  group.addTo(map);
  layer = group;
  shown = spots.parts.length + (spots.ring ? 1 : 0);
  return shown;
}

export function clearGhost() {
  if (layer) {
    try { layer.remove(); } catch { /* harita kapandi */ }
  }
  layer = null;
  shown = 0;
}

// Haritadaki hayalet isaret sayisi (test ve duman icin)
export const ghostCount = () => shown;
