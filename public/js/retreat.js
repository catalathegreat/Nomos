// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Catisma raporunun "Geri çekilme" bolumu (docs/SPEC-v44.md 1.2):
// kirilan birliklerin gidecegi yer raporda hazirdir (server/retreat.js); kutu isaretliyse "uygula" onlari oraya tasir. Haritada ok ile
// onizlenir. Yalniz Kriz Masasi.
import { store } from './store.js';
import { el } from './ui.js';
import { getMap } from './map.js';
import { fmtKm } from './render.js';
import { markWrite } from './offline.js';
import { shiftAt, centerLngOf } from './view-copy.js';
import { t } from '/shared/i18n.js';

const ICON_PX = 44; // ikonun boyu ve biraz ara: cekilen birlik ekranda kazananin ustunden kalkar
const ROWS = 6;

// Bu yakinlikta bir ikon boyunun karsiligi (km); sunucu 10-40 km arasina ceker. Harita yoksa undefined
export function iconKm(map = getMap()) {
  const c = map && typeof map.getCenter === 'function' ? map.getCenter() : null;
  const z = map && typeof map.getZoom === 'function' ? map.getZoom() : NaN;
  if (!c || !Number.isFinite(z) || !Number.isFinite(c.lat)) return undefined;
  return Math.round(((40075 * Math.cos((c.lat * Math.PI) / 180)) / (256 * 2 ** z)) * ICON_PX * 10) / 10;
}

// Kutunun ilk hali: bu komitede uygulanan son raporun secimi; yoksa acik
export function retreatDefault(battles) {
  const last = (battles || []).filter((b) => b.applied && b.retreat && typeof b.retreat.done === 'boolean')
    .reduce((best, b) => (!best || (b.appliedAt || 0) >= (best.appliedAt || 0) ? b : best), null);
  return last ? last.retreat.done : true;
}

const WHY = {
  fort: () => t('tahkimatını bırakmaz', 'it does not leave its fortification'),
  place: () => t('şehir ya da tesis ikonu taşınmaz', 'a city or facility icon does not move'),
  room: () => t('çekilecek yer yok, çevresi deniz ya da düşman', 'there is no room, only sea or enemies around'),
  hidden: () => t('çekileceği yerin yanında delegesinin görmediği bir düşman var', 'an enemy its delegates cannot see is next to where it would fall back'),
  unchecked: () => t('yolu denetlenemedi', 'its way could not be checked'),
};

// Satir metni: cekilen ya da yerinde kalan birlik. done: uygulandi
export function retreatLine(x, name, done) {
  if (x.reason) return done ? t('{n} yerinde kaldı: {w}', '{n} held its position: {w}', { n: name, w: WHY[x.reason]() }) : t('{n} yerinde kalır: {w}', '{n} holds its position: {w}', { n: name, w: WHY[x.reason]() });
  if (x.home) return done ? t('{n} çıktığı yere döndü', '{n} returned to where it started', { n: name }) : t('{n} çıktığı yere döner', '{n} returns to where it started', { n: name });
  return done ? t('{n}: {km} geri çekildi', '{n} fell back {km}', { n: name, km: fmtKm(Math.round(x.km)) }) : t('{n}: {km} geri çekilir', '{n} falls back {km}', { n: name, km: fmtKm(Math.round(x.km)) });
}

// Rapor penceresi basina bir denetim; kutunun hali "Yeniden simüle et" sonrasinda da kalir. titleOf(report, id), onShow(report): haritada goster;
// onChange(): kutu degisti; on: kutunun ilk hali (haritadan rapora donunce)
export function retreatControl({ titleOf, onShow, onChange = () => {}, on = retreatDefault(store.raw.battles) }) {
  return {
    node(report) {
      const r = report.retreat;
      if (!r || (report.applied && r.done !== true)) return null;
      const rows = [...r.moves, ...r.stayed];
      const rest = rows.length - ROWS;
      const list = el('ul', {}, ...rows.slice(0, ROWS).map((x) => el('li', {}, retreatLine(x, titleOf(report, x.itemId) || t('Adsız öğe', 'Untitled item'), report.applied))),
        rest > 0 ? el('li', {}, t('ve {n} birlik daha', 'and {n} more', { n: rest })) : null);
      const off = () => list.classList.toggle('off', !report.applied && !on);
      const box = report.applied || !r.moves.length ? null : markWrite(el('input', { type: 'checkbox', dataset: { field: 'rep.retreat' }, onchange: () => { on = box.checked; off(); onChange(); } }));
      if (box) { box.checked = on; off(); }
      return el('section.rep-civ.wi.rep-retreat', { 'aria-label': t('Geri çekilme', 'Falling back') },
        el('h4', {}, t('Geri çekilme', 'Falling back')),
        box ? el('label.check.wi-check', {}, box, el('span', {}, t('Kırılan birlikler geri çekilsin', 'Broken units fall back'))) : null,
        list,
        r.moves.length ? el('button.btn.sm', { type: 'button', dataset: { field: 'rep.retreatShow' }, onclick: () => onShow(report) }, t('Haritada göster', 'Show on map')) : null);
    },
    params: (report) => (report.retreat ? { retreat: on } : {}),
  };
}

// Cekilme oklari ve "Rapora dön" cubugu. Soz, masa rapora donunce cozulur
export function showRetreats(report) {
  const map = getMap();
  const c = centerLngOf(map);
  const at = ([lng, lat]) => L.latLng(lat, lng + shiftAt(c, lng));
  const opts = { interactive: false, pmIgnore: true, snapIgnore: true };
  const layer = L.layerGroup();
  const all = [];
  for (const m of report.retreat.moves) {
    const [a, b] = [at(m.from), at(m.to)];
    all.push(a, b);
    const [p, q] = [map.project(a, 10), map.project(b, 10)];
    const turn = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
    layer.addLayer(L.polyline([a, b], { ...opts, color: '#fff', weight: 7, opacity: 0.95 }));
    layer.addLayer(L.polyline([a, b], { ...opts, color: '#0f172a', weight: 3, dashArray: '8 6' }));
    layer.addLayer(L.marker(b, { ...opts, keyboard: false, icon: L.divIcon({
      className: 'zm-retreat-tip', iconSize: [26, 26], iconAnchor: [13, 13],
      html: `<svg viewBox="0 0 26 26" width="26" height="26" aria-hidden="true" style="transform:rotate(${turn.toFixed(1)}deg)"><path d="M6 4l16 9-16 9 4-9z"/></svg>`,
    }) }));
  }
  layer.addTo(map);
  const calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  map.fitBounds(L.latLngBounds(all), { maxZoom: 10, animate: !calm, paddingTopLeft: [60, 120], paddingBottomRight: [60, 90] });
  return new Promise((resolve) => {
    const back = el('button.btn.sm.primary', { type: 'button', dataset: { field: 'retreat.back' }, onclick: () => finish() }, t('Rapora dön', 'Back to the report'));
    const bar = el('div.zm-floatbar.zm-retreat-bar', { role: 'status' }, el('span.zm-floatbar-text', {}, t('Kırılan birlikler oklar yönünde çekilir', 'Broken units fall back along the arrows')), back);
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); finish(); } };
    const finish = () => { window.removeEventListener('keydown', onKey, true); bar.remove(); map.removeLayer(layer); resolve(); };
    window.addEventListener('keydown', onKey, true);
    document.getElementById('map-wrap').append(bar);
    back.focus({ preventScroll: true });
  });
}
