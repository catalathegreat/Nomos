// Haritanin sol altinda katlanabilir "Lejant / Legend" kutusu (docs/SPEC-v2.md B3).
// SPEC-v38: yalniz TARAFLARI listeler (arayuzde renk etiketi yok). Taraf satiri, "Lejantta goster" acik tarafin (faction.tagId)
// herkese acik palet satiridir. Masada ordu listesinden bulunur; delegeye ve gozlemciye ordu listesi gitmez, orada sunucu
// (ve view-as'ta ayni filterStateFor) gordugu satira party: true yazar. Tarafa bagli olmayan etiketler lejantta hic yazmaz;
// onlara bagli eski ogeler haritada ayni renkte cizilmeye devam eder (resolveColors).
// SPEC-v36 6.2: izleyici en az bir etki rozeti goruyorsa (Kriz Masasi, sahibin delegasyonu) ustte bir satir rozetin anlamini anlatir;
// tiklayinca "Etki gozu" acilir. Bilgi eco-lens.js'ten kayitla gelir (bu dosya Leaflet'siz Node testinde de yuklenir).
import { store } from './store.js';
import { el, clear, toast } from './ui.js';
import { svgIcon, flyToGeometry, effectiveCountryChange } from './map.js';
import { mainlandOf } from './view-copy.js';
import { resolveColors, swatchSVG } from '/shared/colors.js';
import { t, pick } from '/shared/i18n.js';
import { partyIndex } from '/shared/party.js';
import { SIEGE_SVG } from './siege-mark.js';

const LS_COLLAPSED = 'zorby.legend.collapsed';

let mapRef = null;
let control = null;
let box = null;
let listEl = null;
let toggleBtn = null;
let countEl = null;
let collapsed = false;
let renderPending = false;
let deps = { countries: null };
let eco = null; // { available(): bool, siege(): bool, open(): void } (eco-lens.js setEcoLegend)

export function setEcoLegend(provider) {
  eco = provider && typeof provider.available === 'function' ? provider : null;
  scheduleRender();
}

// SPEC-v46 2: haritada isgal altindaki il gorunuyor mu (held-watch.js)
let held = false;
export function setHeldLegend(on) {
  if (held !== !!on) { held = !!on; scheduleRender(); }
}

// Rozet satirinin kucuk orneklemi (render.js rozetinin ayni simgeleri: sikke, sutun, yon oku)
const ECO_SAMPLE = '<span class="zm-eco-badge zm-eco-sample" aria-hidden="true"><span class="zm-eco-p" data-eco="money" data-dir="up">'
  + '<svg viewBox="0 0 12 12" width="11" height="11"><circle cx="6" cy="6" r="4.7" class="zm-eco-ln"/><circle cx="6" cy="6" r="2.2" class="zm-eco-ln"/></svg>'
  + '<svg viewBox="0 0 8 8" width="7" height="7"><path class="zm-eco-fill" d="M4 1l3.2 5.2H.8z"/></svg></span>'
  + '<span class="zm-eco-p" data-eco="stab" data-dir="down"><svg viewBox="0 0 12 12" width="11" height="11"><path class="zm-eco-ln" d="M2 3.2h8M2.6 10.4h6.8M3.8 3.6v6.4M6 3.6v6.4M8.2 3.6v6.4M6 1.2L2.4 3h7.2z"/></svg>'
  + '<svg viewBox="0 0 8 8" width="7" height="7"><path class="zm-eco-fill" d="M4 7L.8 1.8h6.4z"/></svg></span></span>';

function ecoAvailable() {
  try { return !!(eco && eco.available()); } catch { return false; }
}

function lsGet(key, fallback) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
}
function lsSet(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* gizli pencere */ }
}

function usesEntry(entity, id) {
  return !!((entity.icon && entity.icon.paletteId === id) || (entity.style && entity.style.paletteId === id));
}

// Izleyicinin etkin ulke degisikligi (SPEC-v4 7): Kriz Masasinda taslak uygulanmis hal (taslaktaki stil dahil),
// delegede ve view-as'ta ham hal. Ulke modulu yuklenmeden once ayni kural map.js'ten.
function shownCountry(code, ov) {
  const c = deps.countries;
  if (c && typeof c.countryView === 'function') {
    try { const v = c.countryView(code); if (v) return v; } catch { /* ulke modulu hazir degil */ }
  }
  return effectiveCountryChange(ov);
}

// Rengi satirin rengine esit, etikete bagli olmayan ve duz desenli oge (v38 kisim 2, kesif madde 4): taraf secilerek konan ikon
// ve taraf cipiyle boyanan ok, cizgi, alan, menzil boyle durur. markers: isaretler de sayilir (delege ve gozlemci). Metin sayilmaz.
const PAINTED_TYPES = new Set(['line', 'arrow', 'polygon', 'circle']);
function paintedWith(it, hex, markers) {
  const spec = it.type === 'marker' ? (markers ? it.icon : null) : PAINTED_TYPES.has(it.type) ? it.style : null;
  if (!hex || !spec || spec.paletteId || (spec.pattern || 'solid') !== 'solid') return false;
  return String(spec.color || '').toLowerCase() === hex;
}

// Taraf cipiyle boyanmis ulke ya da il (v38 kisim 2): renk satirin rengi, etiketsiz, duz ve dolgusu gorunur. Dolgusuz (boyasiz)
// degisiklik sayilmaz: yalniz adi degismis ulkenin notr rengi bir tarafin rengine denk gelse de gezintiye girmez
function paintedCountry(ov, hex) {
  const s = ov && ov.style;
  if (!hex || !s || s.paletteId || (s.pattern || 'solid') !== 'solid' || !((Number(s.fillOpacity) || 0) > 0.01)) return false;
  return String(s.color || '').toLowerCase() === hex;
}

// Satirin rengi (etiketin cozulmus taban rengi, kucuk harf)
function entryColor(view, entry) {
  try { return String(resolveColors({ paletteId: entry.id }, (view && view.palette) || []).color || '').toLowerCase(); } catch { return ''; }
}

// Satirin gosterdigi ve izleyicinin gorebildigi geometriler. Taraf satirinda masa tarafin ikonlarini (factionId) ve rengi tarafin
// rengine esit ok, cizgi ve alanlari gezer. Delegeye ve gozlemciye factionId gitmez: orada etiketi kullanan eski ogeler ve rengi
// satirin rengine esit, etiketsiz, duz gorunen her oge (isaret dahil). Izleyici bu rengi zaten haritada goruyor: yeni bilgi
// acilmaz. Kaldirilan (etkin halde gizli) ulke sayilmaz (SPEC-v4 8, Y-8).
export function entryGeometries(view, { entry, factionId = '' }) {
  const hex = entryColor(view, entry);
  const geoms = view.items.filter((it) => (usesEntry(it, entry.id) || (factionId && it.factionId === factionId)
    || paintedWith(it, hex, !factionId))
    && store.isLayerShown(it.layerId)).map((it) => it.geometry);
  for (const [code, raw] of Object.entries(view.countries || {})) {
    const ov = shownCountry(code, raw);
    if (!ov || ov.hidden || !(usesEntry(ov, entry.id) || paintedCountry(ov, hex))) continue;
    if (ov.layerId && !store.isLayerShown(ov.layerId)) continue;
    let g = ov.geometry;
    const c = deps.countries;
    if (!g && c && typeof c.effectiveCountryGeometry === 'function') { try { g = c.effectiveCountryGeometry(code); } catch { g = null; } }
    if (!g && c && typeof c.getCountryFeature === 'function') { try { const f = c.getCountryFeature(code); g = f && f.geometry; } catch { g = null; } }
    if (g) geoms.push(mainlandOf(g));
  }
  return geoms;
}

function focusEntry(row) {
  const { entry } = row;
  if (!flyToGeometry(entryGeometries(store.view(), row), { maxZoom: 10 })) {
    toast(t('"{name}" tarafının görünür öğesi yok.', 'No visible item belongs to "{name}".', { name: pick(entry, 'name') }), 'info');
  }
}

function applyCollapsed() {
  if (!box) return;
  box.classList.toggle('collapsed', collapsed);
  toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  toggleBtn.title = collapsed ? t('Lejantı aç', 'Show legend') : t('Lejantı daralt', 'Collapse legend');
  listEl.hidden = collapsed;
}

// Lejant satirlari (SPEC-v14 6): ekran lejanti ve kagit lejanti (printmap.js) ayni kaynaktan. Adi bos satir atlanir.
// Doner: [{ id, name, desc, swatch, entry, factionId }]; swatch guvenilir SVG dizesi. SPEC-v38: yalniz taraf satirlari.
// Masada (ordu listesi var) tarafin sirasiyla gelir ve factionId tasir; delegede ordu listesi yoktur: party: true isaretli
// satirlar palet sirasiyla, factionId ''.
export function legendEntries(view, size = 16) {
  const palette = [...((view && view.palette) || [])].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
  const owner = new Map();
  const { factions } = partyIndex({ factions: view && view.factions });
  factions.forEach((f, i) => { if (f.tagId && !owner.has(f.tagId)) owner.set(f.tagId, { id: f.id, i }); });
  const partyOf = (e) => (e.public === true ? owner.get(e.id) : undefined);
  const rank = (e) => (partyOf(e) ? partyOf(e).i : -1);
  const parties = palette.filter((e) => partyOf(e) || (e.public === true && e.party === true))
    .map((e, i) => [e, i]).sort((a, b) => (rank(a[0]) - rank(b[0])) || (a[1] - b[1])).map(([e]) => e);
  return parties.filter((e) => pick(e, 'name')).map((e) => ({
    id: e.id,
    factionId: partyOf(e) ? partyOf(e).id : '',
    name: pick(e, 'name'),
    desc: pick(e, 'description') || '',
    // resolveColors renkleri normallestirir; swatchSVG guvenilir SVG dizesi uretir
    swatch: swatchSVG(resolveColors({ paletteId: e.id }, palette), size),
    entry: e,
  }));
}

// SPEC-v38: tek grup, baslik yok (v24 iki basligi kalkti: yalniz taraf satiri kaldi). Eski cagiranlar icin ayni bicim.
export function legendGroups(rows) {
  return rows.length ? [{ title: '', rows }] : [];
}

function render() {
  if (!box) return;
  const entries = legendEntries(store.view());
  const withEco = ecoAvailable();
  const container = control.getContainer();
  const withSiege = !!(eco && eco.siege && eco.siege()); // SPEC-v41 4.5
  container.hidden = !entries.length && !withEco && !withSiege && !held;
  if (container.hidden) return;
  countEl.textContent = String(entries.length + (withEco ? 1 : 0) + (withSiege ? 1 : 0) + (held ? 1 : 0));
  clear(listEl);
  if (withEco) {
    const text = t('Ülkeye etkisi: sikke kasa, sütun istikrar; ok yönü gösterir', 'Effect on a country: coin treasury, column stability; the arrow shows the direction');
    listEl.append(el('li', {}, el('button.legend-row.legend-eco', {
      type: 'button', title: t('{x}. Tıklayınca Etki gözü açılır.', '{x}. Click to turn on the effect lens.', { x: text }), onclick: () => { if (eco && eco.open) eco.open(); },
    }, el('span.legend-swatch.legend-eco-swatch', { html: ECO_SAMPLE, 'aria-hidden': 'true' }), el('span.legend-name', {}, text))));
  }
  if (withSiege) {
    listEl.append(el('li', {}, el('div.legend-row.legend-siege', {},
      el('span.legend-swatch.legend-eco-swatch', { html: `<span class="zm-eco-badge zm-eco-sample">${SIEGE_SVG.occupied}${SIEGE_SVG.blockaded}</span>`, 'aria-hidden': 'true' }),
      el('span.legend-name', {}, t('Bayrak: işgal altında; çizili daire: abluka altında', 'Flag: occupied; crossed circle: blockaded')))));
  }
  if (held) {
    listEl.append(el('li', {}, el('div.legend-row.legend-siege.legend-held', {}, el('span.legend-swatch.legend-held-swatch', { 'aria-hidden': 'true' }),
      el('span.legend-name', {}, t('Taralı il: işgal altında', 'Hatched province: occupied')))));
  }
  for (const group of legendGroups(entries)) {
    if (group.title) listEl.append(el('li.legend-sub', {}, group.title));
    for (const row of group.rows) {
      const { name, desc, swatch } = row;
      const hint = t('{name}: öğelerini göster', '{name}: show its items', { name });
      listEl.append(el('li', {},
        el('button.legend-row', { type: 'button', title: desc ? `${name}: ${desc}` : hint, onclick: () => focusEntry(row) },
          el('span.legend-swatch', { html: swatch, 'aria-hidden': 'true' }),
          el('span.legend-name', {}, name))));
    }
  }
  applyCollapsed();
}

function scheduleRender() {
  if (renderPending) return;
  renderPending = true;
  setTimeout(() => { renderPending = false; render(); }, 30);
}

// Leaflet denetimi ilk kullanimda kurulur: legendEntries Node testinde Leaflet olmadan yuklenir
let LegendControl = null;
const legendControlClass = () => LegendControl || (LegendControl = L.Control.extend({
  options: { position: 'bottomleft' },
  onAdd() {
    box = L.DomUtil.create('div', 'zm-legend');
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', t('Lejant', 'Legend'));
    countEl = el('span.legend-count');
    toggleBtn = el('button.legend-head', {
      type: 'button',
      onclick: () => {
        collapsed = !collapsed;
        lsSet(LS_COLLAPSED, collapsed);
        applyCollapsed();
      },
    }, svgIcon('legend'), el('span.legend-title', {}, t('Lejant', 'Legend')), countEl, svgIcon('caretDown', 'legend-caret'));
    listEl = el('ul.legend-list');
    box.append(toggleBtn, listEl);
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.disableScrollPropagation(box);
    box.hidden = true;
    return box;
  },
}));

export function initLegend(ctx) {
  mapRef = ctx && ctx.map;
  if (!mapRef) return;
  // telefonda (kayitli tercih yoksa) kapali baslar: lejant haritanin altindaki etiketleri ortmesin (deneyim O-1)
  const narrow = !!(window.matchMedia && window.matchMedia('(max-width: 720px)').matches);
  collapsed = !!lsGet(LS_COLLAPSED, narrow);
  control = new (legendControlClass())().addTo(mapRef);
  store.on('change', (d) => {
    if (!d || d.full || d.palette || d.items || d.countries || d.war) scheduleRender();
  });
  store.on('viewAs', scheduleRender);
  store.on('layerToggle', scheduleRender);
  import('./countries.js').then((m) => { deps.countries = m; }).catch(() => { deps.countries = null; });
  render();
}

export { initLegend as init };
