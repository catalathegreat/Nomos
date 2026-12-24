// Zorby Map: kurgusal Model BM kriz haritasi. Harita paneli modeli (SPEC-v18 5): DOM yok, Node'da sinanir. Zararsiz
// arayuz kodu. Panelin hangi bloklari ve satirlari hangi sirayla gosterecegi ve her satirin imzasi burada kurulur;
// panels/layers.js bu modeli anahtarli artimli uzlastirmayla DOM'a yazar (tek cizim yolu: bos kaba uzlastirma = tam
// cizim). Sira, suzme, ITEMS_PAGE, yetim katman ve arama kurallari eski renderList ile birebir aynidir.
// Imza satirin DOM'unu belirleyen her girdiyi icerir; secim isaretleri (picked, selected) imzaya girmez, cizimden sonra
// boyanir. Genel imza (rol, dil, renk etiketleri, taraflar, gruplar, yuklu moduller, taraf gozu) degisince her satir
// yeniden kurulur.
import { t, pick } from '/shared/i18n.js';
import { sortByListOrder } from '/shared/list-order.js';

export const ITEMS_PAGE = 150;

export const TYPE_LABELS = {
  marker: ['İşaret', 'Marker'],
  polygon: ['Alan', 'Area'],
  line: ['Çizgi', 'Line'],
  arrow: ['Cephe oku', 'Front arrow'],
  circle: ['Menzil', 'Range ring'],
  label: ['Metin', 'Text label'],
};

const isState = (it) => it.type === 'polygon' && it.kind === 'state';
export const typeLabel = (type) => (TYPE_LABELS[type] ? t(TYPE_LABELS[type][0], TYPE_LABELS[type][1]) : type);
export const norm = (s) => String(s || '').toLocaleLowerCase('tr');

export function itemMatches(it, q) {
  return norm(it.title).includes(q) || norm(it.titleEn).includes(q)
    || norm(it.description).includes(q) || norm(it.descriptionEn).includes(q)
    || norm(typeLabel(it.type)).includes(q);
}

// name: ulkenin gosterilen adi (countryLabel); cagiran hazirlar
export function countryMatches(code, ov, q, name) {
  return norm(name).includes(q) || norm(ov.name).includes(q) || norm(ov.nameEn).includes(q) || norm(code).includes(q);
}

// Panel bu yama icin yeniden cizilmeli mi? Yalniz bosa isi atlar; dogruluk buna dayanmaz (cizim her zaman modelden).
// Savas yamalari (birlik, taraf iliskisi, denge) ve meta yamalar satirlarda gorunen hicbir seyi degistirmez.
export function panelNeedsRender(d) {
  if (!d || d.full) return true;
  if (d.meta) return false;
  if (d.layers || d.profiles || d.groups || d.palette || d.session || d.preview) return true;
  const it = d.items || {};
  const c = d.countries || {};
  return !!((it.upsert && it.upsert.length) || (it.remove && it.remove.length)
    || (c.upsert && c.upsert.length) || (c.remove && c.remove.length));
}

// Genel imza: degisince kap bosaltilir ve her sey yeniden kurulur (bugunku tam cizimle ayni davranis)
export function panelGlobalSig({ admin, lang, palette, profiles, groups, deps, viewAs, presenting }) {
  return JSON.stringify([!!admin, lang || '', palette || [], profiles || [], groups || [], deps || [], viewAs || '', !!presenting]);
}

// Ogenin kendi alanlarindan gelen imza parcasi. Ayni nesne icin bir kez hesaplanir (store yamada nesneyi degistirir).
const itemPart = new WeakMap();
export function itemSig(it, layerVis) {
  let s = itemPart.get(it);
  if (s === undefined) {
    s = JSON.stringify([it.title || '', it.titleEn || '', it.type || '', it.status || '', it.icon || null, it.style || null,
      it.visibility || null, !!it.mine]);
    itemPart.set(it, s);
  }
  return `${s}|${JSON.stringify(layerVis || null)}`;
}

export function countrySig(name, draft, ov, loose, layerVis) {
  return JSON.stringify([name || '', !!draft, !!ov.draftOnly, ov.visibility || null, !!loose, layerVis || null]);
}

export function layerHeadSig(layer, f) {
  return JSON.stringify([layer.name || '', layer.nameEn || '', !!f.shown, !!f.collapsed, !!f.active, !!f.candidate,
    !!layer.locked, !!layer.orphan, layer.orphan ? null : (layer.visibility || null), f.total]);
}

// view: store.view(). o: { admin, activeId, cands (Set), q (normallestirilmis arama), collapsed (Set), showAll (Set),
// countriesOpen, shownCountries ([[kod, etkin hal]]), countryName(kod, ov), countryDraft(kod, ov), compare(a, b),
// canAuthor, isLayerShown(id) }
// Doner: { empty, blocks: [{ key, sig, kind, layer, cls, collapsed, headSig, rows }], countries, noMatch }
// Satir: { key: 'i:<id>' | 'c:<kod>' | 'more:<katman>' | 'empty:<katman>', kind, sig, ... }
export function buildPanelModel(view, o) {
  const q = o.q || '';
  const searching = !!q;
  const itemsByLayer = new Map();
  const states = []; // SPEC-v46 3.5: haritada dogan devletler "Ülkeler" grubunda; katmani (gorunurlugu, kilidi) ogenin kendisinde
  const statesIn = new Map(); // katman -> devlet sayisi
  for (const it of view.items) {
    if (isState(it)) {
      states.push(it);
      statesIn.set(it.layerId, (statesIn.get(it.layerId) || 0) + 1);
      continue;
    }
    if (!itemsByLayer.has(it.layerId)) itemsByLayer.set(it.layerId, []);
    itemsByLayer.get(it.layerId).push(it);
  }
  // SPEC-v31: katman icinde panel sirasi (listOrder); alan yoksa dizi (eklenme) sirasi aynen. Haritadaki cizim sirasi degismez
  for (const [id, list] of itemsByLayer) itemsByLayer.set(id, sortByListOrder(list));
  const names = new Map();
  const cname = (code, ov) => {
    if (!names.has(code)) names.set(code, o.countryName(code, ov));
    return names.get(code);
  };
  // Ulke degisiklikleri: katmani varsa katmaninin altinda, yoksa Ulkeler bolumunde
  const countriesByLayer = new Map();
  const looseAll = [];
  for (const [code, ov] of o.shownCountries || []) {
    if (ov.layerId && view.layersById.has(ov.layerId)) {
      if (!countriesByLayer.has(ov.layerId)) countriesByLayer.set(ov.layerId, []);
      countriesByLayer.get(ov.layerId).push([code, ov]);
    } else {
      looseAll.push([code, ov]);
    }
  }
  looseAll.sort((a, b) => o.compare(cname(a[0], a[1]), cname(b[0], b[1])));
  // v51: katmana bagli ulke satirlari da ad sirasiyla (siralanmazlar; yer kayit sirasina bagli kalmasin)
  for (const list of countriesByLayer.values()) list.sort((a, b) => o.compare(cname(a[0], a[1]), cname(b[0], b[1])));

  const layers = [...view.layers];
  // katmani listede olmayan ogeler (normalde olmaz) icin sanal grup
  const orphanIds = [...itemsByLayer.keys()].filter((id) => !view.layersById.has(id));
  for (const id of new Set(orphanIds)) {
    layers.push({ id, name: t('Katmansız öğeler', 'Items without a layer'), order: 1e9, orphan: true });
  }

  const countryRow = (code, ov, loose, layerVis) => {
    const name = cname(code, ov);
    const draft = o.admin ? !!o.countryDraft(code, ov) : false;
    return { key: `c:${code}`, kind: 'country', code, ov, loose, layerVis, name, draft, sig: countrySig(name, draft, ov, loose, layerVis) };
  };

  const blocks = [];
  let shownAny = false;
  for (const layer of layers) {
    const allItems = itemsByLayer.get(layer.id) || [];
    const allCountries = countriesByLayer.get(layer.id) || [];
    const layerMatch = searching && (norm(layer.name).includes(q) || norm(layer.nameEn).includes(q));
    const items = searching && !layerMatch ? allItems.filter((it) => itemMatches(it, q)) : allItems;
    const ctrys = searching && !layerMatch ? allCountries.filter(([code, ov]) => countryMatches(code, ov, q, cname(code, ov))) : allCountries;
    if (searching && !layerMatch && !items.length && !ctrys.length) continue;
    shownAny = true;
    const shown = o.isLayerShown(layer.id);
    const collapsed = !!(o.collapsed && o.collapsed.has(layer.id)) && !searching;
    const active = layer.id === o.activeId;
    const candidate = !!(o.cands && o.cands.has(layer.id));
    const total = allItems.length + allCountries.length + (statesIn.get(layer.id) || 0);
    const cls = `layer${active ? ' active' : ''}${shown ? '' : ' hidden-local'}${layer.locked ? ' locked' : ''}${collapsed ? ' collapsed' : ''}`;
    const rows = [];
    if (!collapsed) {
      const layerVis = layer.orphan ? null : (layer.visibility || { mode: 'admin' });
      for (const [code, ov] of ctrys) rows.push(countryRow(code, ov, false, layerVis));
      const limit = (o.showAll && o.showAll.has(layer.id)) || searching ? items.length : Math.min(items.length, ITEMS_PAGE);
      for (let i = 0; i < limit; i++) {
        const it = items[i];
        rows.push({ key: `i:${it.id}`, kind: 'item', it, layerVis, sig: itemSig(it, layerVis) });
      }
      if (items.length > limit) {
        const n = items.length - limit;
        rows.push({ key: `more:${layer.id}`, kind: 'more', layerId: layer.id, n, sig: String(n) });
      }
      const n = statesIn.get(layer.id) || 0;
      if (!ctrys.length && !items.length && !(searching && n)) {
        const draw = !!(o.canAuthor && candidate);
        rows.push(n ? { key: `empty:${layer.id}`, kind: 'empty', states: n, sig: `states${n}` } : { key: `empty:${layer.id}`, kind: 'empty', draw, sig: draw ? 'draw' : 'plain' });
      }
    }
    blocks.push({
      key: `L:${layer.id}`, kind: 'layer', sig: layer.orphan ? 'orphan' : 'layer', layer, cls, collapsed,
      shown, active, candidate, total, headSig: layerHeadSig(layer, { shown, collapsed, active, candidate, total }), rows,
    });
  }

  const loose = searching ? looseAll.filter(([code, ov]) => countryMatches(code, ov, q, cname(code, ov))) : looseAll;
  const layerOf = (it) => view.layersById.get(it.layerId) || null;
  const born = searching ? states.filter((it) => itemMatches(it, q) || [layerOf(it) || {}].some((l) => norm(l.name).includes(q) || norm(l.nameEn).includes(q))) : states;
  let countries = null;
  if (loose.length || born.length) {
    shownAny = true;
    const open = !!o.countriesOpen || searching;
    const stateRow = (it) => {
      const layer = layerOf(it);
      const layerVis = layer ? layer.visibility || { mode: 'admin' } : null;
      return { key: `i:${it.id}`, kind: 'state', it, layer, layerVis, sig: `state|${itemSig(it, layerVis)}|${layer ? [layer.name, layer.nameEn] : ''}` };
    };
    const rows = [...loose.map(([code, ov]) => [cname(code, ov), () => countryRow(code, ov, true, null)]), ...born.map((it) => [pick(it, 'title') || '', () => stateRow(it)])];
    if (born.length) rows.sort((a, b) => o.compare(a[0], b[0]));
    countries = {
      key: 'C:loose', kind: 'countries', sig: 'countries', open, count: loose.length, states: born.length,
      cls: `layer countries-block${open ? '' : ' collapsed'}`, headSig: JSON.stringify(born.length ? [open, loose.length, born.length] : [open, loose.length]),
      rows: open ? rows.map(([, build]) => build()) : [],
    };
  }
  return { empty: !layers.length, blocks, countries, noMatch: searching && !shownAny };
}

// ---- SPEC-v31: katman icinde oge sirasi (saf yardimcilar; panels/layers.js istegi bunlarla kurar)

// Katmanin panel sirasi (kimlikler; gizliler dahil, Kriz Masasi hepsini gorur). Devletler "Ülkeler" grubunda durur: sirada sona yazilir ki
// "Yukarı taşı" gorunmeyen bir satirin ustunden atlamasin
export function layerOrderIds(items, layerId) {
  const list = sortByListOrder(items.filter((it) => it.layerId === layerId));
  return [...list.filter((it) => !isState(it)), ...list.filter(isState)].map((it) => it.id);
}

// order: katmanin panel sirasi; moving: tasinanlar (kendi aralarindaki sirayla; baska katmandan gelenler de olabilir);
// at: birakma noktasi, order'daki yere gore 0..order.length (tasinanlar dahil sayilir). Doner: yeni sira. Kendi yerine
// birakmak ayni sirayi verir.
export function placeIds(order, moving, at) {
  const set = new Set(moving);
  let k = Math.max(0, Math.min(order.length, at));
  for (let i = 0; i < Math.min(order.length, at); i++) if (set.has(order[i])) k--;
  const rest = order.filter((id) => !set.has(id));
  return [...rest.slice(0, k), ...moving, ...rest.slice(k)];
}

// Tek oge bir adim (-1 yukari, 1 asagi) ya da uca ('top', 'bottom'). Yer degismiyorsa (uc, bilinmeyen) null.
export function stepIds(order, id, dir) {
  const i = order.indexOf(id);
  if (i < 0) return null;
  let j;
  if (dir === 'top') j = 0;
  else if (dir === 'bottom') j = order.length - 1;
  else j = i + (dir < 0 ? -1 : 1);
  if (j < 0 || j >= order.length || j === i) return null;
  const rest = order.filter((x) => x !== id);
  rest.splice(j, 0, id);
  return rest;
}

export const sameOrder = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
