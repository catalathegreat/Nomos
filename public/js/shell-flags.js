// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v33 3.1: kabuk bayraklari.
//
// Neden: CSS'teki `body:has(...)`, `#workspace:has(...)`, `#map-wrap:has(...)`, `#map:has(...)` ve `:root:has(...)`
// kurallari haritanin atalarina baglidir. Chromium'da haritanin icine eklenen ya da stili degisen her dugum (karo,
// isaret, ipucu, ad) bu capalarda `:has` gecersizlestirmesi baslatir ve yaklasik 7.800 ogelik tam belge stil hesabi
// yapar (olcu: docs/denetim/v33-2026-12-07/inceleme-kaydirma.md K1). Bu modul ayni kosullari JS ile izler ve capanin
// kendisine sinif koyar; CSS `X:has(kosul)` yerine `X.zm-sf-...` yazar (ozgulluk dolgusu ile, bkz. FLAGS).
//
// Gozlemciler dar tutulur: belirli dugumlerin `hidden` niteligi, belirli kaplarin yalniz dogrudan cocuklari ve o
// cocuklarin `hidden`/`class` nitelikleri. Haritanin (#map) alt agaci hicbir gozlemciyle izlenmez: #map icin yalniz
// dogrudan cocuk listesi (savas efekti tuvali) dinlenir, alt agac (subtree) hicbir yerde acilmaz.
// Gozlemci geri cagrisi mikro gorevde calisir; siniflar ayni karede, boyamadan once yerindedir.

const has = (n, cls) => !!(n && n.classList && n.classList.contains(cls));
const kids = (n) => (n && n.children ? Array.from(n.children) : []);
const shown = (n) => !!n && !n.hidden;

// Alt agacta sinif arar (yalniz kucuk kaplar icin: acik pencere ya da menu icerigi)
function hasDesc(root, cls) {
  for (const c of kids(root)) {
    if (has(c, cls) || hasDesc(c, cls)) return true;
  }
  return false;
}

// Bayrak tablosu. on: sinifin kondugu capa; css: yerine gectigi eski kosul (belge ve test icin).
// Ozgulluk: eski `:has(A)` ozgullugu A'nin ozgullugudur. Yeni secici `.zm-sf-x` (0,1,0) ve fark kadar dolgu tasir:
// `:not(#zm-pad)` (1,0,0), `:not(.zm-pad)` (0,1,0), `:not(zm-pad)` (0,0,1). Dolgu her ogede dogrudur (boyle bir kimlik,
// sinif ya da etiket yok); kurallarin birbirine ve oteki kurallara gore sirasi birebir korunur.
export const FLAGS = [
  { cls: 'zm-sf-app', on: ['body'], css: 'body:has(#screen-app:not([hidden]))',
    test: (d) => shown(d.getElementById('screen-app')) },
  { cls: 'zm-sf-right', on: ['body', 'workspace'], css: 'body:has(#right-panel:not([hidden])), #workspace:has(> #right-panel:not([hidden]))',
    test: (d) => {
      const p = d.getElementById('right-panel');
      return shown(p) && p.parentNode === d.getElementById('workspace');
    } },
  { cls: 'zm-sf-modal', on: ['body'], css: 'body:has(#modal-root .modal)',
    test: (d) => hasDesc(d.getElementById('modal-root'), 'modal') },
  { cls: 'zm-sf-side', on: ['body'], css: 'body:has(#modal-root .zm-side-backdrop)',
    test: (d) => hasDesc(d.getElementById('modal-root'), 'zm-side-backdrop') },
  { cls: 'zm-sf-backdrop', on: ['body'], css: 'body:has(#modal-root .modal-backdrop)',
    test: (d) => hasDesc(d.getElementById('modal-root'), 'modal-backdrop') },
  // acilir menu (map.js popupMenu) her zaman govdenin dogrudan cocugudur
  { cls: 'zm-sf-menu', on: ['body'], css: 'body:has(> .menu-pop)',
    test: (d) => kids(d.body).some((c) => has(c, 'menu-pop')) },
  { cls: 'zm-sf-bmenu', on: ['body'], css: 'body:has(.menu-pop .basemap-menu)',
    test: (d) => kids(d.body).some((c) => has(c, 'menu-pop') && hasDesc(c, 'basemap-menu')) },
  { cls: 'zm-sf-chip', on: ['body', 'map-wrap'], css: 'body:has(#map-wrap > .zm-place-chip), #map-wrap:has(> .zm-place-chip)',
    test: (d) => kids(d.getElementById('map-wrap')).some((c) => has(c, 'zm-place-chip')) },
  { cls: 'zm-sf-gamedate', on: ['map-wrap'], css: '#map-wrap:has(> .zm-gamedate:not([hidden]))',
    test: (d) => kids(d.getElementById('map-wrap')).some((c) => has(c, 'zm-gamedate') && !c.hidden) },
  { cls: 'zm-sf-tbfull', on: ['map-wrap'], css: '#map-wrap:has(> #toolbar.tb-full)',
    test: (d) => kids(d.getElementById('map-wrap')).some((c) => c.id === 'toolbar' && has(c, 'tb-full')) },
  { cls: 'zm-sf-fxbanner', on: ['map-wrap'], css: '#map-wrap:has(> .fx-banner)',
    test: (d) => kids(d.getElementById('map-wrap')).some((c) => has(c, 'fx-banner')) },
  { cls: 'zm-sf-qr', on: ['map-wrap'], css: '#map-wrap:has(> #present-qr:not([hidden]))',
    test: (d) => kids(d.getElementById('map-wrap')).some((c) => c.id === 'present-qr' && !c.hidden) },
  { cls: 'zm-sf-fx', on: ['map'], css: '#map:has(> .fx-canvas)',
    test: (d) => kids(d.getElementById('map')).some((c) => has(c, 'fx-canvas')) },
  { cls: 'zm-sf-print', on: ['root'], css: ':root:has(> body.zm-printing)',
    test: (d) => has(d.body, 'zm-printing') },
];

function anchor(d, key) {
  if (key === 'root') return d.documentElement;
  if (key === 'body') return d.body;
  return d.getElementById(key);
}

// Butun bayraklari yeniden hesaplar; yalniz degisen sinifa yazar (ayni degeri yazmak da nitelik degisimi sayilir)
export function syncShellFlags(d = document) {
  let changed = 0;
  for (const f of FLAGS) {
    const on = !!f.test(d);
    for (const key of f.on) {
      const a = anchor(d, key);
      if (!a || !a.classList || a.classList.contains(f.cls) === on) continue;
      a.classList.toggle(f.cls, on);
      changed++;
    }
  }
  return changed;
}

// Gozlemcileri kurar. Doner: { sync, disconnect } (yoksa null). Ikinci cagri ilkini dondurur.
let installed = null;
export function installShellFlags({ doc = typeof document !== 'undefined' ? document : null, MO = globalThis.MutationObserver } = {}) {
  if (installed && installed.doc === doc) return installed;
  if (!doc || !doc.body || typeof MO !== 'function') return null;
  const byId = (id) => doc.getElementById(id);
  const childAttrs = { attributes: true, attributeFilter: ['hidden', 'class'] };
  const map = byId('map');
  // kaplarin dogrudan cocuklarinin nitelikleri: cocuk listesi degisince yeniden baglanir (ayni dugume ikinci observe
  // cagrisi secenegi yeniler, cift kayit olmaz). #map'in kendisi ve alt agaci izlenmez.
  const childObs = new MO(() => syncShellFlags(doc));
  const watchKids = () => {
    for (const host of [byId('map-wrap'), byId('modal-root')]) {
      for (const c of kids(host)) if (c !== map) childObs.observe(c, childAttrs);
    }
  };
  const main = new MO(() => { watchKids(); syncShellFlags(doc); });
  for (const id of ['screen-app', 'right-panel']) {
    const n = byId(id);
    if (n) main.observe(n, { attributes: true, attributeFilter: ['hidden'] });
  }
  for (const id of ['modal-root', 'map-wrap', 'map']) {
    const n = byId(id);
    if (n) main.observe(n, { childList: true });
  }
  // govde: dogrudan cocuklar (acilir menu) ve kendi sinifi (zm-printing)
  main.observe(doc.body, { childList: true, attributes: true, attributeFilter: ['class'] });
  watchKids();
  syncShellFlags(doc);
  installed = {
    doc,
    sync: () => syncShellFlags(doc),
    disconnect: () => { main.disconnect(); childObs.disconnect(); installed = null; },
  };
  return installed;
}

// SPEC-v33 3.2: govde sinifi gozlemcisi yalniz ilgili siniflar degisince cagirir. relevant(sinif) true donen siniflarin
// kumesi eskisiyle karsilastirilir; `leaflet-dragging` ve oteki gecici siniflar (ve zm-sf-*) yok sayilir.
export const BASE_STYLE_CLASS = /^(basemap-|theme-)/;
export function watchBodyClasses(onChange, { relevant = (c) => BASE_STYLE_CLASS.test(c), target = typeof document !== 'undefined' ? document.body : null, MO = globalThis.MutationObserver } = {}) {
  if (!target || typeof MO !== 'function') return null;
  const key = () => Array.from(target.classList || []).filter(relevant).sort().join(' ');
  let last = key();
  const obs = new MO(() => {
    const now = key();
    if (now === last) return;
    last = now;
    onChange();
  });
  obs.observe(target, { attributes: true, attributeFilter: ['class'] });
  return obs;
}
