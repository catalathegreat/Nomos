// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz arayuz kodu.
// SPEC-v17 6 (kol D): cevrimdisi sade altlik. Doseme katmani kurmaz: deniz harita kabinin duz zeminidir
// (offline-base.css), kara ayri bir bolmede (zLand, z 250, etkilesimsiz) tek bir duz L.polygon (U-19): cizgisiz,
// kendi L.canvas({ pane: 'zLand' }) ciziciyle, nonzero dolgu (butun dis halkalar ayni yonde; komsu ulkeler arasinda
// dikis yok). Kiyi cizgisi ayrica cizilmez: ulke kiyilarini countries.js zaten ciziyor.
// Veri countries.js'in zaten ayristirdigi ozgun Natural Earth nesneleridir (forEachBaseFeature); dosya ikinci kez
// indirilmez. Komite degisiklikleri (ilhak, bolme, gizli ulke) altliga karismaz.

import { t } from '/shared/i18n.js';

export const LAND_PANE = 'zLand';
const FALLBACK_LAND = { dark: '#2a3140', light: '#ecebe6' };

function validRing(r) {
  return Array.isArray(r) && r.length >= 4
    && r.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
}

// Saf: feature dizisi ya da forEachBaseFeature bicimli yineleyici -> dis halkalar ([lng, lat] dizileri)
export function buildLandRings(source) {
  const rings = [];
  const take = (f) => {
    const g = f && f.geometry;
    if (!g || !Array.isArray(g.coordinates)) return;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const poly of polys) {
      const outer = Array.isArray(poly) ? poly[0] : null;
      if (validRing(outer)) rings.push(outer);
    }
  };
  if (typeof source === 'function') source((f) => take(f));
  else for (const f of source || []) take(f);
  return rings;
}

// Saf: L.polygon'un cok parcali bicimi (her halka ayri cokgen, [lat, lng]). shifts: boylam kaydirmalari; ulke adlari ve
// sinirlar dunya kopyalarinda da cizildigi icin kara da bir dogu ve bir bati kopyasiyla cizilir (v17 duzeltme R3-7)
export const WORLD_SHIFTS = [-360, 0, 360];
export function landLatLngs(rings, shifts = [0]) {
  const out = [];
  for (const dx of shifts) for (const r of rings) out.push([r.map((p) => [p[1], p[0] + dx])]);
  return out;
}

export function landOptions(renderer, color) {
  return {
    pane: LAND_PANE,
    renderer,
    stroke: false,
    fill: true,
    fillColor: color,
    fillOpacity: 1,
    fillRule: 'nonzero',
    interactive: false,
    bubblingMouseEvents: false,
    pmIgnore: true,
    snapIgnore: true,
    attribution: t('Kara: Natural Earth', 'Land: Natural Earth'),
  };
}

export function createOfflineBase({ L, landColor, loadCountries, onCountriesLoaded }) {
  let latlngs = null;
  let renderer = null;
  let pending = Promise.resolve();
  let waiting = null; // countriesLoaded abonelikten cikis
  const queue = []; // veri gelince doldurulacak [group, variant]

  async function getLatLngs() {
    if (latlngs) return latlngs;
    const m = await loadCountries();
    if (!m || typeof m.countriesReady !== 'function' || !m.countriesReady()) return null;
    latlngs = landLatLngs(buildLandRings((fn) => m.forEachBaseFeature(fn)), WORLD_SHIFTS);
    return latlngs;
  }

  async function fill(group, variant) {
    const ll = await getLatLngs();
    if (!ll) {
      queue.push([group, variant]);
      if (!waiting) {
        waiting = onCountriesLoaded(() => {
          if (waiting) { waiting(); waiting = null; }
          const list = queue.splice(0);
          pending = Promise.all(list.map(([g, v]) => fill(g, v)));
        });
      }
      return;
    }
    if (!renderer) renderer = L.canvas({ pane: LAND_PANE, padding: 0.5 });
    group.addLayer(L.polygon(ll, landOptions(renderer, landColor(variant))));
  }

  return {
    // setBasemap'in temel katman dizisi: tek featureGroup (bringToBack destekli)
    layers(variant) {
      const group = L.featureGroup();
      pending = fill(group, variant).catch((e) => { console.error('[offline-base] kara kurulamadi', e); });
      return [group];
    },
    ready: () => pending,
  };
}

// ---------------------------------------------------------------- tarayici varsayilani

function cssLandColor(variant) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(`--zm-off-${variant}-land`).trim();
    return v || FALLBACK_LAND[variant];
  } catch {
    return FALLBACK_LAND[variant];
  }
}

let defaultBase = null;
export function offlineBaseLayers(variant) {
  if (!defaultBase) {
    defaultBase = createOfflineBase({
      L: globalThis.L,
      landColor: cssLandColor,
      loadCountries: () => import('./countries.js'),
      onCountriesLoaded: (fn) => {
        let off = null;
        let done = false;
        import('./store.js').then(({ store }) => { if (!done) off = store.on('countriesLoaded', fn); });
        return () => { done = true; if (off) off(); };
      },
    });
  }
  return defaultBase.layers(variant);
}
