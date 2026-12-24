// Zorby Map: kurgusal Model BM kriz haritasi. Bulteni haritaya ilistirme, istemci yardimcilari (SPEC-v15 6).
// Bir bulten ya bir koordinata (bulletin.place) ya da bir ogeye (bulletin.itemId) baglanir. Suzme sunucuda yapilir:
// delege gormedigi ogeye bagli bultende itemId anahtarini hic almaz, bu yuzden "Haritada goster" dugmesi yalniz elinde
// gercekten bir yer olan profilde cikar. Bu dosyadaki hesaplar DOM'suzdur (Node testinde dogrudan sinanir); yalniz
// showAnchor haritaya dokunur. Haritadan konum okuma ve haritayi goturme ortak cekirdekten: mapview.js viewFromMap ve
// goToView (hareket azaltma tercihinde ucus yok). Halka (.zm-place-ring) notrdur: renk anlam tasimaz, kagitta yok.
import { parseView, VIEW_LAT_MAX } from '/shared/views.js';
import { bulletinAnchor, bulletinVisibility } from '/shared/bulletins.js';
import { matchesVisibility, canSeeEntity, isAdmin } from '/shared/visibility.js';
import { t } from '/shared/i18n.js';
import { viewerParties } from './party-count.js';
import { viewFromMap, goToView } from './mapview.js';
import { nearLng } from './view-copy.js';

export const PLACE_MIN_ZOOM = 8; // yakinligi yazilmamis konuma en az bu yakinlikta gidilir
export const RING_MS = 4000; // halka varistan sonra bu kadar durur
const ARRIVE_FALLBACK_MS = 1300; // moveend gelmezse (harita zaten oradaydi) bu kadar sonra varildi sayilir
const clampLat = (v) => Math.min(VIEW_LAT_MAX, Math.max(-VIEW_LAT_MAX, v));

// Bu gorunumde bultenin gidilecek yeri: { kind: 'place', place } | { kind: 'item', item } | null. Oge bagi ancak oge
// bu gorunumde varsa (delege gormuyorsa sunucu bagi zaten gondermez; Kriz Masasinda silinmis oge sarkan bag) doner.
export function anchorInView(b, view) {
  const a = bulletinAnchor(b);
  if (!a) return null;
  if (a.kind === 'place') return a;
  const item = view && view.itemsById && typeof view.itemsById.get === 'function' ? view.itemsById.get(a.id) : null;
  return item ? { kind: 'item', item } : null;
}

// "33.5125, 36.2765" (sakli deger 4 ondalik; sag tik "Koordinatlari kopyala" ile ayni nokta ve virgul dizimi)
export function fmtPlace(place) {
  const p = parseView(place, { zoomOptional: true });
  return p ? `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}` : '';
}

// Sag tik ve uzun basis: tiklanan nokta + haritanin su anki yakinligi (viewFromMap: ham getZoom 7.5 ya da 20.5 olsa da
// gecerli aralikta ve 0,5 adimda). Gecersizse null.
export function placeAt(latlng, map) {
  if (!latlng || !Number.isFinite(latlng.lat) || !Number.isFinite(latlng.lng)) return null;
  const v = viewFromMap(map);
  return parseView({ lat: clampLat(latlng.lat), lng: latlng.lng, zoom: v ? v.zoom : undefined }, { zoomOptional: true });
}

// "Harita merkezini kullan"
export function placeFromMap(map) {
  return viewFromMap(map);
}

// Bulteni gorecek taraflardan kac tanesi ogeyi goremiyor. profiles: oturumun profilleri (Kriz Masasi sayilmaz).
// publicViewer: sunum ekraninin suzgeci (store.js PUBLIC_VIEWER). Oge yoksa (silinmis) hepsi goremez sayilir.
// Sayilar kart sayisidir (v24; factions verilmezse her giris kendi basina).
export function hiddenParties(vis, item, layer, profiles, publicViewer, factions) {
  const v = bulletinVisibility(vis);
  const readers = (Array.isArray(profiles) ? profiles : []).filter((p) => p && !isAdmin(p) && matchesVisibility(v, p));
  const hidden = viewerParties(readers.filter((p) => !item || !canSeeEntity(p, item, layer)), factions).length;
  const seenByPublic = !!item && !!publicViewer && canSeeEntity(publicViewer, item, layer);
  return { readers: viewerParties(readers, factions).length, hidden, isPublic: v.mode === 'public', seenByPublic };
}

// Yazma kutusundaki uyari cumleleri (yayin engellenmez, yalniz soylenir).
// s: { vis, place, itemId, item, layer, centreItem, centreLayer, profiles, publicViewer }
//   item / layer: bagli oge ve katmani (yoksa sarkan bag); centreItem: "Harita merkezini kullan" basildiginda secili oge
export function placeWarnings(s) {
  const out = [];
  if (!s) return out;
  if (s.itemId) {
    if (!s.item) {
      out.push(t('Bağlı öğe artık yok; kimsede Haritada göster çıkmaz.', 'The linked item no longer exists; nobody will get Show on map.'));
      return out;
    }
    const h = hiddenParties(s.vis, s.item, s.layer, s.profiles, s.publicViewer, s.factions);
    if (h.hidden > 0) {
      out.push(t('Bu bülteni gören {n} taraf bağlı öğeyi göremiyor; onlarda Haritada göster çıkmaz.',
        h.hidden === 1 ? '{n} party who can see this bulletin cannot see the linked item; they will not get Show on map.'
          : '{n} parties who can see this bulletin cannot see the linked item; they will not get Show on map.', { n: h.hidden }));
    }
    if (h.isPublic && !h.seenByPublic) out.push(t('Sunum ekranında da çıkmaz.', 'It will not appear on the presentation screen either.'));
    return out;
  }
  if (s.place && s.centreItem) {
    // elestiri K-18: secili gizli ogenin ustundeki harita merkezi herkese acik koordinata donusebilir
    const h = hiddenParties(s.vis, s.centreItem, s.centreLayer, s.profiles, s.publicViewer, s.factions);
    if (h.hidden > 0 || (h.isPublic && !h.seenByPublic)) {
      out.push(t('Harita merkezi seçili gizli öğenin üstünde; bu konum bülteni gören herkese gider.',
        'The map centre is on the selected hidden item; this location goes to everyone who sees the bulletin.'));
    }
  }
  return out;
}

// Noktanin yuzen panellerin (sag panel, arac cubugu, lejant) altinda kalmamasi icin gidilecek merkez. pad:
// render.js overlayPadding() sonucu; yoksa nokta kendisi.
export function shiftedCenter(map, place, zoom, pad) {
  if (!pad || !map || typeof map.project !== 'function' || typeof map.unproject !== 'function') return { lat: place.lat, lng: place.lng };
  const dx = ((pad.right || 0) - (pad.left || 0)) / 2;
  const dy = ((pad.bottom || 0) - (pad.top || 0)) / 2;
  if (!dx && !dy) return { lat: place.lat, lng: place.lng };
  const p = map.project([place.lat, place.lng], zoom);
  const c = map.unproject({ x: p.x + dx, y: p.y + dy }, zoom);
  return { lat: clampLat(c.lat), lng: c.lng };
}

// "Haritada goster" icin yuzen ogelerin dolgusu (inceleme R2-4). render.js overlayPadding kucuk bir kose kutusunu
// (lejant) en az pay kaybettiren kenara yapisik tam bir sutun sayar: telefonda 132 px'lik lejant 390 px'lik haritada
// 142 px sol dolgu olur ve konum merkezin 71 px sagina duser. Burada bir oge yalniz kaydirma eksenine dik orta cizgiyi
// kesiyorsa o kenarin dolgusu sayilir (tam boy sag panel, telefondaki alt sayfa, orta ustteki arac cubugu); kosedeki
// lejant merkezi ortmez, sayilmaz. M ve rects: getBoundingClientRect benzeri { left, top, right, bottom, width, height }.
// render.focusItem bu turda degismez (SPEC-v15 2); o kendi kuralini kullanir.
export const PLACE_OVERLAYS = ['#right-panel', '#map-wrap > #toolbar', '#map-wrap > .zm-floatbar', '.zm-legend']; // render.js FOCUS_OVERLAYS
const EDGE_SLACK = 28; // render.js ile ayni: kenara bu kadar yakin oge o kenara yapisik sayilir
export function crossingPadding(M, rects) {
  const pad = { top: 0, right: 0, bottom: 0, left: 0 };
  if (!M || !(M.width > 0) || !(M.height > 0)) return pad;
  const cx = M.left + M.width / 2;
  const cy = M.top + M.height / 2;
  for (const R of Array.isArray(rects) ? rects : []) {
    if (!R || !(R.width > 0) || !(R.height > 0)) continue;
    if (R.right <= M.left || R.left >= M.right || R.bottom <= M.top || R.top >= M.bottom) continue;
    const crossX = R.left <= cx && R.right >= cx;
    const crossY = R.top <= cy && R.bottom >= cy;
    const cand = [];
    if (crossX && R.top - M.top <= EDGE_SLACK) cand.push(['top', R.bottom - M.top, (R.bottom - M.top) / M.height]);
    if (crossX && M.bottom - R.bottom <= EDGE_SLACK) cand.push(['bottom', M.bottom - R.top, (M.bottom - R.top) / M.height]);
    if (crossY && R.left - M.left <= EDGE_SLACK) cand.push(['left', R.right - M.left, (R.right - M.left) / M.width]);
    if (crossY && M.right - R.right <= EDGE_SLACK) cand.push(['right', M.right - R.left, (M.right - R.left) / M.width]);
    if (!cand.length) continue;
    cand.sort((a, b) => a[2] - b[2]);
    const [side, amount] = cand[0];
    pad[side] = Math.max(pad[side], Math.ceil(amount));
  }
  const fit = (a, b, total) => {
    const room = total - 160;
    if (a + b <= room) return [a, b];
    const k = Math.max(0, room) / (a + b);
    return [Math.floor(a * k), Math.floor(b * k)];
  };
  [pad.left, pad.right] = fit(pad.left, pad.right, M.width);
  [pad.top, pad.bottom] = fit(pad.top, pad.bottom, M.height);
  return pad;
}

// DOM'dan olcer (yalniz tarayicida)
export function placePadding(map) {
  const none = { top: 0, right: 0, bottom: 0, left: 0 };
  const box = map && typeof map.getContainer === 'function' ? map.getContainer() : null;
  if (!box || typeof document === 'undefined') return none;
  const rects = [];
  for (const sel of PLACE_OVERLAYS) {
    const e = document.querySelector(sel);
    if (!e || e.hidden || !e.getClientRects().length) continue;
    rects.push(e.getBoundingClientRect());
  }
  return crossingPadding(box.getBoundingClientRect(), rects);
}

// ---------------------------------------------------------------- haritaya gitme ve halka

let ring = null; // { marker, timer }

function dropRing() {
  if (!ring) return;
  clearTimeout(ring.timer);
  try { ring.marker.remove(); } catch { /* harita gitmis olabilir */ }
  ring = null;
}

function showRing(map, place, Leaflet) {
  dropRing();
  if (!Leaflet || typeof Leaflet.marker !== 'function' || typeof Leaflet.divIcon !== 'function') return null;
  // SPEC-v30: halka gorunum merkezine en yakin dunya kopyasinda (varista harita oradadir; 180 cevresinde obur yana dusmez)
  const marker = Leaflet.marker([place.lat, nearLng(map, place.lng)], {
    icon: Leaflet.divIcon({ className: 'zm-place-ring zm-noprint', iconSize: [28, 28], html: '' }),
    interactive: false, keyboard: false,
  }).addTo(map);
  const node = typeof marker.getElement === 'function' ? marker.getElement() : null;
  if (node && typeof node.setAttribute === 'function') node.setAttribute('aria-hidden', 'true');
  ring = { marker, timer: setTimeout(dropRing, RING_MS) };
  return marker;
}

// Varis: moveend ya da (harita zaten oradaysa olay gelmeyebilir) kisa bir sure sonra; tek sefer
function onArrive(map, fn) {
  let done = false;
  const go = () => { if (done) return; done = true; fn(); };
  if (map && typeof map.once === 'function') map.once('moveend', go);
  setTimeout(go, ARRIVE_FALLBACK_MS);
}

// "Haritada goster". deps: { view, render, map, emit, toast, padding, narrow, Leaflet }
// Oge: render.focusItem (katman gizliyse acar, ogeyi secer, yuzen panelleri dolgu sayar) ve varista nabiz.
// Koordinat: goToView (yakinlik yoksa en az PLACE_MIN_ZOOM), varista notr halka. Ikisinde de once map:reveal
// (telefonda sol panel kapanir); dar ekranda odak gizlenen dugmede kalmasin diye harita kabina gecer.
// Doner: gidildiyse true.
export function showAnchor(b, deps = {}) {
  const { view, render, map, emit, toast, padding, narrow, Leaflet = globalThis.L } = deps;
  const a = anchorInView(b, view);
  if (!a || !map) return false;
  if (typeof emit === 'function') emit('map:reveal');
  if (a.kind === 'item') {
    if (!render || typeof render.focusItem !== 'function') return false;
    render.focusItem(a.item.id);
    if (typeof render.pulseItem === 'function') onArrive(map, () => setTimeout(() => render.pulseItem(a.item.id), 60));
  } else {
    const cur = typeof map.getZoom === 'function' ? map.getZoom() : PLACE_MIN_ZOOM;
    const zoom = a.place.zoom !== undefined ? a.place.zoom : Math.max(Number.isFinite(cur) ? cur : 0, PLACE_MIN_ZOOM);
    const c = shiftedCenter(map, a.place, zoom, typeof padding === 'function' ? padding() : null);
    if (!goToView(map, { lat: c.lat, lng: c.lng, zoom })) return false;
    onArrive(map, () => showRing(map, a.place, Leaflet));
    if (typeof toast === 'function') toast(t('Harita bültenin yerine gitti', 'The map moved to the bulletin\'s place'), 'info', 2500);
  }
  if (narrow && typeof map.getContainer === 'function') {
    const box = map.getContainer();
    if (box && typeof box.focus === 'function') box.focus({ preventScroll: true });
  }
  return true;
}
