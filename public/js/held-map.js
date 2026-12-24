// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Isgal altindaki ilin haritadaki isareti (docs/SPEC-v46.md 2): egik
// tarama ve tesislerdeki isgal bayragi (siege-mark.js). Renk anlam tasimaz; isaret tiklanmaz, altindaki il secilir. Yalniz cizer.
import { labelPoint } from './render.js';
import { ensureAdmin1, provinceFeature } from './countries-core.js';
import { provinceCountry } from '/shared/admin1.js';
import { seamPlacedGeometry, viewFrameOf } from './world-seam.js';
import { SIEGE_SVG } from './siege-mark.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const HATCH = 'zm-held-hatch';
const FLAG_PX = 34; // ekranda bundan dar ilde yalniz tarama
let map = null;
let group = null;
let marks = []; // { box: L.LatLngBounds, flag }
let seq = 0;
let last = new Map();

function hatchIn(path) {
  const svg = path && path.ownerSVGElement;
  if (!svg || svg.querySelector(`#${HATCH}`)) return;
  const make = (tag, attrs, ...kids) => { const n = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };
  svg.insertBefore(make('defs', {}, make('pattern', { id: HATCH, width: 9, height: 9, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
    make('rect', { width: 2.4, height: 9, class: 'zm-held-dark' }), make('rect', { x: 2.4, width: 1.2, height: 9, class: 'zm-held-light' }))), svg.firstChild);
}

function sizeFlags() {
  for (const { box, flag } of marks) {
    const [a, b] = [map.latLngToLayerPoint(box.getNorthWest()), map.latLngToLayerPoint(box.getSouthEast())];
    const el = flag.getElement && flag.getElement();
    if (el) el.hidden = Math.min(b.x - a.x, b.y - a.y) < FLAG_PX;
  }
}

// seen: Map(il kodu -> { owner, holder }) (held-watch.js heldSeen)
export async function drawHeld(m, seen) {
  if (!map) {
    map = m;
    group = L.layerGroup().addTo(map);
    map.on('zoomend', sizeFlags);
    // dunya kopyasi degisti: isaretler gorunen kopyaya
    map.on('moveend', () => { const c = map.getCenter().lng; if (marks.some((x) => Math.abs(x.box.getCenter().lng - c) > 180)) drawHeld(map, last); });
  }
  last = seen;
  const mine = ++seq;
  await Promise.all([...new Set([...seen.keys()].map(provinceCountry))].map((c) => ensureAdmin1(c)));
  if (mine !== seq) return;
  group.clearLayers();
  marks = [];
  const frame = viewFrameOf(map);
  for (const code of seen.keys()) {
    const f = provinceFeature(code);
    if (!f) continue;
    const geom = seamPlacedGeometry(f.geometry, frame);
    const shape = L.geoJSON(geom, { pane: 'zRegions', interactive: false, pmIgnore: true, snapIgnore: true, style: () => ({ className: 'zm-held', weight: 1.5, opacity: 0.9, fillOpacity: 1, fillColor: `url(#${HATCH})` }) }).addTo(group);
    shape.eachLayer((l) => { if (l.getElement) hatchIn(l.getElement()); });
    const [lng, lat] = labelPoint(geom);
    const flag = L.marker([lat, lng], { pane: 'zMarkers', zIndexOffset: -1000, interactive: false, keyboard: false, pmIgnore: true, snapIgnore: true,
      icon: L.divIcon({ className: 'zm-held-flag', iconSize: [22, 22], iconAnchor: [11, 36], html: SIEGE_SVG.occupied }) }).addTo(group);
    marks.push({ box: shape.getBounds(), flag });
  }
  sizeFlags();
}
