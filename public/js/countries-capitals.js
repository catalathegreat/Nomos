// Zorby Map: kurgusal Model BM kriz haritasi. Baskent kurali, baskent secici ve haritada nokta secimi
// (v19: public/js/countries.js'ten tasindi). Zararsiz arayuz kodu.
import { t, pick, getLang } from '/shared/i18n.js';
import { getPlaces } from './map.js';
import { ctx, map, store, features, loaded, countryCodesOf } from './countries-core.js';
import { bboxOf, polygonsOf } from './countries-geo.js';
import { getCountryName, isFullAdmin, activeOverride, updateCountry } from './countries-draft.js';
import { borderEdit, showFloatBar, hideFloatBar, round6 } from './countries-border.js';
import { wrapLng } from './world-seam.js';

// ---------------------------------------------------------------- baskentler (SPEC-v4 5)
//
// Baskent kurali tek yerde, burada. Bir ulkenin baskenti: izleyicinin gordugu degisiklikteki `capital`
// ({ name, nameEn?, lat, lng }), yoksa Natural Earth baskenti (places.json capital=1, country = kod). Baskent yalniz
// su uc kosulda yildizli cizilir: ulke kaldirilmamis, nokta ulkenin GUNCEL geometrisinin icinde (Toprak aktarla
// baska ulkeye gectiyse degil), izleyici o degisikligi goruyor (store.view() zaten savas sisine gore suzulu; "delege
// gozuyle bak" kipinde de). Kosul tutmazsa nokta siradan sehir olur. Harita (map.js yer adlari) bu kurali
// capitalsSnapshot() ile 'capitalsChanged' olayindan alir; inspector capitalFor(code) okur.

let placeRows = null; // map.js getPlaces() satirlari
export const placesNow = () => placeRows;
const defaultCapitals = new Map(); // code -> [yer satiri] (Natural Earth; Guney Afrika'da uc tane)
const placeByPoint = new Map(); // '1e4 yuvarlak lat,lng' -> yer satiri (secilen baskenti yer adina eslemek icin)
const pipCache = new WeakMap(); // geometri -> Map('lat,lng' -> icinde mi): geometri degismedikce yeniden hesaplanmaz
const nearCache = new WeakMap(); // geometri -> Map('lat,lng' -> kiyi payi icinde mi)
// Natural Earth 1:50m kiyilari kabadir: Stockholm, Lizbon, Manama, Monako gibi kiyi baskentleri poligonun 0-3,2 km
// disinda kalir. Bu kadar yakindaki nokta, baska bir ulkenin (degismis) topragina girmedikce ulkenin sayilir.
const COAST_KM = 4;
const COAST_DEG = COAST_KM / 80; // kutu on suzgeci (derece; 4 km'yi enlemde de boylamda da asar, 60 derece enleme kadar)
const cityCache = new WeakMap(); // geometri -> [yer satiri] (baskent secici; nufusa gore)
let capSnap = null;
let capSig = '';
let capRaf = 0;
let capPick = null; // haritada nokta secimi: { code, onClick, onKey }

function pointKey(lat, lng) {
  return `${Math.round(lat * 1e4)},${Math.round(wrapLng(lng) * 1e4)}`;
}

// Nokta geometrinin icinde mi? Antimeridyen ulkeleri (hizalanmis boylamlar 180'i asabilir) icin +-360 de denenir.
function pointInGeom(geom, lat, lng) {
  if (!geom || !Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  let m = pipCache.get(geom);
  if (!m) { m = new Map(); pipCache.set(geom, m); }
  const key = `${lat},${lng}`;
  const hit = m.get(key);
  if (hit !== undefined) return hit;
  let inside = false;
  try {
    const b = bboxOf(geom);
    const base = wrapLng(lng);
    for (const s of [0, 360, -360]) {
      const x = base + s;
      if (x < b[0] || x > b[2] || lat < b[1] || lat > b[3]) continue;
      if (turf.booleanPointInPolygon([x, lat], geom)) { inside = true; break; }
    }
  } catch { inside = false; }
  m.set(key, inside);
  return inside;
}

function nearGeom(geom, lat, lng) {
  let m = nearCache.get(geom);
  if (!m) { m = new Map(); nearCache.set(geom, m); }
  const key = `${lat},${lng}`;
  const hit = m.get(key);
  if (hit !== undefined) return hit;
  let near = false;
  try {
    const b = bboxOf(geom);
    const base = wrapLng(lng);
    const pad = COAST_DEG / Math.max(0.3, Math.cos((lat * Math.PI) / 180));
    for (const s of [0, 360, -360]) {
      const x = base + s;
      if (x < b[0] - pad || x > b[2] + pad || lat < b[1] - COAST_DEG || lat > b[3] + COAST_DEG) continue;
      for (const poly of polygonsOf(geom)) {
        const ring = poly[0];
        if (!ring || ring.length < 2) continue;
        if (turf.pointToLineDistance([x, lat], turf.lineString(ring), { units: 'kilometers' }) <= COAST_KM) { near = true; break; }
      }
      if (near) break;
    }
  } catch { near = false; }
  m.set(key, near);
  return near;
}

// Noktayi baska biri aldi mi? strict=false (baskent kurali): yalniz SINIRI DEGISMIS ulkeler ve yeni devlet poligonlari
// sayilir (Toprak aktar/bolme sonucu); Vatikan/Lefkosa gibi komsunun Natural Earth poligonuna dusen baskent korunur.
// strict=true (baskent secici listesi): her komsu ulke sayilir, sinir sehri iki listede birden cikmasin.
function takenByOther(code, lat, lng, strict) {
  const v = store.view();
  const codes = countryCodesOf(v.countries);
  for (const other of codes) {
    if (other === code) continue;
    const ov = activeOverride(other);
    if (ov && ov.hidden) continue;
    if (!strict && !(ov && ov.geometry)) continue;
    const g = (ov && ov.geometry) || (features.get(other) && features.get(other).geometry);
    if (g && pointInGeom(g, lat, lng)) return true;
  }
  for (const it of v.items || []) {
    if (it.type !== 'polygon' || it.kind !== 'state' || !it.geometry) continue;
    if (it.layerId && !store.isLayerShown(it.layerId)) continue;
    if (pointInGeom(it.geometry, lat, lng)) return true;
  }
  return false;
}

// Nokta bu ulkenin mi: poligonun icinde, ya da kiyi payi icinde ve baskasinin topraginda degil
function ownsPoint(code, geom, lat, lng, strict = false) {
  if (!geom) return false;
  if (pointInGeom(geom, lat, lng)) return true;
  if (!nearGeom(geom, lat, lng)) return false;
  return !takenByOther(code, lat, lng, strict);
}

// Secilen baskentin yer adi satiri: ayni nokta, yoksa 2 km icindeki en yakin yer (haritada ayni sehir iki kez
// yazilmasin: biri yildizli secilen ad, biri siradan yer adi). Sonuc noktaya gore onbellekte.
const NEAR_PLACE_KM = 2;
const nearPlaceCache = new Map();
function placeNear(lat, lng) {
  const key = pointKey(lat, lng);
  const exact = placeByPoint.get(key);
  if (exact) return exact;
  if (!placeRows) return null;
  if (nearPlaceCache.has(key)) return nearPlaceCache.get(key);
  let best = null; let bestKm = NEAR_PLACE_KM;
  const x = wrapLng(lng);
  for (const p of placeRows) {
    if (Math.abs(p.lat - lat) > 0.05 || Math.abs(wrapLng(p.lng - x)) > 0.1) continue;
    const km = turf.distance([x, lat], [p.lng, p.lat]);
    if (km <= bestKm) { best = p; bestKm = km; }
  }
  if (nearPlaceCache.size > 500) nearPlaceCache.clear();
  nearPlaceCache.set(key, best);
  return best;
}

// Izleyicinin gordugu (etkin) geometri: haritada cizilenle ayni kaynak (activeOverride)
function capitalGeom(code) {
  const ov = activeOverride(code);
  const f = features.get(code);
  return (ov && ov.geometry) || (f && f.geometry) || null;
}

function placeName(row) {
  return row ? row.name : '';
}

// Ulkenin baskent durumu (izleyicinin gozuyle):
// { ready, removed, custom, candidates: [{ name, lat, lng, row, custom }], capitals: [...yildizli olanlar] }
// candidates: kuralin aday gosterdigi baskent(ler); capitals: uc kosulu da saglayanlar (bos = "Baskent yok").
export function capitalFor(code) {
  if (!store) return { ready: false, removed: false, custom: false, candidates: [], capitals: [] };
  const ov = activeOverride(code);
  const removed = !!(ov && ov.hidden);
  const custom = !!(ov && ov.capital);
  let candidates;
  if (custom) {
    const c = ov.capital;
    const row = placeNear(c.lat, c.lng);
    candidates = [{ name: pick(c, 'name') || placeName(row), lat: c.lat, lng: c.lng, row, custom: true }];
  } else {
    candidates = (defaultCapitals.get(code) || []).map((row) => ({ name: row.name, lat: row.lat, lng: row.lng, row, custom: false }));
  }
  const geom = capitalGeom(code);
  const capitals = removed || !geom ? [] : candidates.filter((c) => ownsPoint(code, geom, c.lat, c.lng));
  return { ready: loaded && !!placeRows, removed, custom, candidates, capitals };
}

// Haritadaki butun yildizli baskentler. rows: yer no -> { code, forced, name } (forced = secilmis baskent, zoom/nufus
// suzgecine takilmaz; name = secilmis baskentin kendi adi); extras: yer adlarinda olmayan secilmis baskentler.
export function capitalsSnapshot() {
  const rows = new Map();
  const extras = [];
  const ready = loaded && !!placeRows;
  if (ready) {
    const codes = countryCodesOf(store.view().countries);
    for (const code of codes) {
      for (const c of capitalFor(code).capitals) {
        if (c.row) rows.set(c.row.i, { code, forced: c.custom, name: c.custom ? c.name : '' });
        else extras.push({ code, name: c.name, lat: c.lat, lng: c.lng });
      }
    }
  }
  return { ready, rows, extras };
}

function capitalsSignature(snap) {
  const r = [...snap.rows.entries()].map(([i, c]) => `${i}:${c.code}:${c.forced ? 1 : 0}:${c.name}`).sort();
  const x = snap.extras.map((e) => `${e.code}:${e.lat}:${e.lng}:${e.name}`).sort();
  return `${snap.ready ? 1 : 0}|${r.join(',')}|${x.join(',')}`;
}

// Degisiklik, savas sisi kipi, katman goster/gizle ya da veri yuklenmesi sonrasi bir kare icinde yeniden hesaplanir;
// sonuc degistiyse 'capitalsChanged' yayilir (yer adlari ve inspector dinler).
export function scheduleCapitals() {
  if (capRaf) return;
  capRaf = requestAnimationFrame(() => {
    capRaf = 0;
    try {
      const snap = capitalsSnapshot();
      if (!snap.ready) return;
      const sig = capitalsSignature(snap);
      if (sig === capSig) return;
      capSig = sig;
      capSnap = snap;
      store.emit('capitalsChanged', snap);
    } catch (e) { console.error('[countries] baskentler', e); }
  });
}

// Test ve olcum icin: son yayilan baskent durumu (yer adi ve ulke koduyla)
export function capitalsDebug() {
  const s = capSnap || capitalsSnapshot();
  return {
    ready: s.ready,
    stars: [...s.rows.entries()].map(([i, c]) => ({ code: c.code, forced: c.forced, name: placeName(placeRows && placeRows.find((p) => p.i === i)) })),
    extras: s.extras.map((e) => ({ ...e })),
  };
}

export async function loadCapitalPlaces() {
  const rows = await getPlaces();
  if (!rows) return;
  placeRows = rows;
  defaultCapitals.clear();
  placeByPoint.clear();
  nearPlaceCache.clear();
  for (const p of rows) {
    if (!placeByPoint.has(pointKey(p.lat, p.lng))) placeByPoint.set(pointKey(p.lat, p.lng), p);
    if (!p.nec || !p.country) continue;
    if (!defaultCapitals.has(p.country)) defaultCapitals.set(p.country, []);
    defaultCapitals.get(p.country).push(p);
  }
  // birden cok Natural Earth baskenti olan ulkede (ZAF, BOL, CIV) kalabalik olan once
  for (const list of defaultCapitals.values()) list.sort((a, b) => b.pop - a.pop);
  scheduleCapitals();
  store.emit('capitalPlacesLoaded', rows.length);
}

// Ulkenin guncel geometrisindeki yer adlari (ilhak edilen topraklardakiler dahil, kiyi payiyla), nufusa gore.
// Onbellek geometriye bagli; kiyi payindaki sehirlerin komsu denetimi o anki haritaya bakar, o yuzden yalniz
// kesin icindekiler saklanir.
function citiesIn(code, geom) {
  if (!geom || !placeRows) return [];
  let base = cityCache.get(geom);
  if (!base) {
    const inside = []; const near = [];
    for (const p of placeRows) {
      if (pointInGeom(geom, p.lat, p.lng)) inside.push(p);
      else if (nearGeom(geom, p.lat, p.lng)) near.push(p);
    }
    base = { inside, near };
    cityCache.set(geom, base);
  }
  const list = [...base.inside, ...base.near.filter((p) => !takenByOther(code, p.lat, p.lng, true))];
  return list.sort((a, b) => (b.pop - a.pop) || (a.rank - b.rank));
}

// Turkce karakterden bagimsiz arama: "istanbul" = "İstanbul", "sanliurfa" = "Şanlıurfa"
export function foldText(s) {
  return String(s || '')
    .replace(/[İIı]/g, 'i')
    .normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ß/g, 'ss');
}

function fmtPop(n) {
  return Number(n || 0).toLocaleString(t('tr-TR', 'en-GB'));
}

function capitalOfRow(row) {
  return { name: row.nameTr || row.nameEn, nameEn: row.nameEn || row.nameTr, lat: row.lat, lng: row.lng };
}

async function sendCapital(code, capital) {
  const name = capital ? (getLang() === 'en' ? capital.nameEn || capital.name : capital.name || capital.nameEn) : '';
  const ok = await updateCountry(code, { capital },
    capital ? t('Başkent: {name}', 'Capital: {name}', { name }) : t('Başkent varsayılana döndü', 'The capital was reset to the default'));
  if (ok) scheduleCapitals();
  return ok;
}

const PICKER_LIMIT = 250; // listede ayni anda en fazla bu kadar sehir (arama daraltir)

// Baskent secici (inspector "Degistir" ve sag tik "Baskenti degistir…"): ulkenin guncel geometrisindeki sehirler,
// nufusa gore, aranabilir. "Haritada bir nokta sec" ve "Varsayilana dondur" secenekleri.
export async function openCapitalPicker(code) {
  if (!isFullAdmin()) { ctx.ui.toast(t('Başkenti yalnız Kriz Masası değiştirebilir', 'Only the Crisis Staff can change the capital'), 'error'); return; }
  if (!placeRows) await loadCapitalPlaces();
  if (!placeRows) return;
  const ov = activeOverride(code);
  if (ov && ov.hidden) {
    ctx.ui.toast(t('Haritadan kaldırılan ülkenin başkenti seçilemez', 'A country removed from the map cannot have a capital'), 'error', 5000);
    return;
  }
  const geom = capitalGeom(code);
  const cities = citiesIn(code, geom);
  const state = capitalFor(code);
  const current = new Set(state.capitals.filter((c) => c.row).map((c) => c.row.i));
  const name = getCountryName(code);
  const el = ctx.ui.el;

  const search = el('input.input.zm-cap-search', {
    type: 'search', placeholder: t('Şehir ara…', 'Search cities…'), autocomplete: 'off',
    'aria-label': t('Şehir ara', 'Search cities'),
  });
  const list = el('div.zm-cap-list', { role: 'listbox', 'aria-label': t('Şehirler', 'Cities') });
  const count = el('div.zm-cap-count');
  const nowText = state.capitals.length
    ? t('Şu anki başkent: {name}', 'Current capital: {name}', { name: state.capitals.map((c) => c.name).join(', ') })
    : t('Bu ülkenin şu an başkenti yok.', 'This country has no capital at the moment.');
  const body = el('div.zm-cap-picker', {}, el('p.zm-cap-now', {}, nowText), search, count, list);
  let closeWith = null;

  const draw = () => {
    ctx.ui.clear(list);
    const q = foldText(search.value.trim());
    const hits = q ? cities.filter((p) => foldText(p.nameTr).includes(q) || foldText(p.nameEn).includes(q)) : cities;
    const shown = hits.slice(0, PICKER_LIMIT);
    for (const p of shown) {
      const isCur = current.has(p.i);
      const other = getLang() === 'en' ? p.nameTr : p.nameEn;
      const row = el(`button.zm-cap-item${isCur ? '.is-current' : ''}`, {
        type: 'button', role: 'option', 'aria-selected': isCur ? 'true' : 'false',
        onclick: () => { if (closeWith) closeWith({ row: p }); },
      },
      el('span.zm-cap-mark', { 'aria-hidden': 'true' }, isCur ? '★' : ''),
      el('span.zm-cap-name', {}, p.name),
      el('span.zm-cap-alt', {}, other && other !== p.name ? other : ''),
      el('span.zm-cap-pop', {}, p.pop ? fmtPop(p.pop) : ''));
      list.append(row);
    }
    if (!cities.length) {
      count.textContent = '';
      list.append(el('div.zm-cap-empty', {}, t('Bu ülkenin sınırları içinde kayıtlı şehir yok. Haritada bir nokta seçebilirsiniz.',
        'There are no listed cities inside this country\'s borders. You can pick a point on the map.')));
    } else if (!hits.length) {
      count.textContent = '';
      list.append(el('div.zm-cap-empty', {}, t('Eşleşen şehir yok', 'No matching cities')));
    } else if (hits.length > shown.length) {
      count.textContent = t('{n} şehirden ilk {k} tanesi; aramayla daraltın', 'First {k} of {n} cities; narrow it down by searching', { n: fmtPop(hits.length), k: shown.length });
    } else {
      count.textContent = hits.length === 1 ? t('1 şehir', '1 city') : t('{n} şehir', '{n} cities', { n: fmtPop(hits.length) });
    }
  };
  search.addEventListener('input', draw);
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const first = list.querySelector('.zm-cap-item');
    if (first) first.click();
  });
  draw();

  const actions = [
    { label: t('Haritada bir nokta seç', 'Pick a point on the map'), value: 'map' },
    ov && ov.capital ? { label: t('Varsayılana döndür', 'Reset to default'), value: 'default' } : null,
    { label: t('Vazgeç', 'Cancel'), value: null },
  ].filter(Boolean);
  const choice = await ctx.ui.modal({
    title: t('Başkenti değiştir: {name}', 'Change the capital: {name}', { name }),
    body,
    actions,
    onOpen: (m) => { closeWith = m.close; m.box.classList.add('zm-cap-modal'); },
  });
  if (!choice) return;
  if (choice === 'map') { beginCapitalPointPick(code); return; }
  if (choice === 'default') { await sendCapital(code, null); return; }
  if (choice.row) await sendCapital(code, capitalOfRow(choice.row));
}

// "Haritada bir nokta sec": haritaya tek tik. Tik yakalama evresinde alinir (ulke/oge tiklamasi secimi degistirmesin);
// suruklemeden sonraki tik sayilmaz. Nokta ulkenin guncel sinirlari icinde olmali.
function beginCapitalPointPick(code) {
  if (borderEdit) {
    ctx.ui.toast(t('Önce sınır düzenlemesini bitirin', 'Finish editing the border first'), 'error');
    return;
  }
  endCapitalPointPick();
  if (store.tool !== 'select') store.setTool('select');
  const box = map.getContainer();
  const onClick = (e) => {
    if (e.button !== 0) return;
    if (e.target && e.target.closest && e.target.closest('.leaflet-control, .zm-floatbar')) return;
    if ((map.dragging && map.dragging.moved && map.dragging.moved()) || (map.boxZoom && map.boxZoom.moved && map.boxZoom.moved())) return;
    e.stopPropagation();
    e.preventDefault();
    finishCapitalPointPick(code, map.mouseEventToLatLng(e));
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); endCapitalPointPick(); } };
  box.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey, true);
  box.classList.add('zm-capital-picking');
  capPick = { code, onClick, onKey };
  showFloatBar(t('Başkent için {name} sınırları içinde bir nokta seçin', 'Pick a point inside {name} for the capital', { name: getCountryName(code) }), [
    { label: t('Vazgeç', 'Cancel'), onClick: () => endCapitalPointPick() },
  ]);
}

export function endCapitalPointPick() {
  if (!capPick) return;
  const box = map.getContainer();
  box.removeEventListener('click', capPick.onClick, true);
  document.removeEventListener('keydown', capPick.onKey, true);
  box.classList.remove('zm-capital-picking');
  capPick = null;
  if (!borderEdit) hideFloatBar();
}


async function finishCapitalPointPick(code, latlng) {
  const lat = round6(latlng.lat);
  const lng = round6(wrapLng(latlng.lng));
  const geom = capitalGeom(code);
  if (!ownsPoint(code, geom, lat, lng, true)) {
    ctx.ui.toast(t('Bu nokta {name} sınırları dışında; ülkenin içinde bir nokta seçin.', 'This point is outside {name}; pick a point inside the country.', { name: getCountryName(code) }), 'error', 4500);
    return; // secim kipi acik kalir
  }
  endCapitalPointPick();
  // yakindaki yer adi oneri olur; ~3 km icindeyse o sehrin kendisi (iki dilli adi ve konumuyla) secilir
  let near = null; let nearKm = Infinity;
  for (const p of citiesIn(code, geom)) {
    const km = turf.distance([lng, lat], [p.lng, p.lat]);
    if (km < nearKm) { near = p; nearKm = km; }
  }
  const suggestion = near && nearKm <= 30 ? near.name : '';
  const typed = await ctx.ui.promptBox(t('Başkentin adı', 'Name of the capital'), {
    label: t('Ad', 'Name'), value: suggestion, placeholder: t('Şehir adı', 'City name'),
  });
  if (typed === null || typed === undefined) return;
  const text = String(typed).trim().slice(0, 120);
  if (!text) { ctx.ui.toast(t('Başkentin adı boş olamaz', 'The capital needs a name'), 'error'); return; }
  if (near && nearKm <= 3 && text === near.name) {
    await sendCapital(code, capitalOfRow(near));
    return;
  }
  // kullanicinin yazdigi ad tek kutudur, cevrilmez (SPEC-v3 1)
  await sendCapital(code, { name: text, lat, lng });
}
