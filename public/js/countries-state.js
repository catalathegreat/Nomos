// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Haritada dogan devlet (kind 'state') ulke gibi davranir (docs/SPEC-v46.md
// 3.5, 3.7; SPEC-v47 A1): silme onayi ve topraginin geldigi ulkeye donmesi; secimle (multisel.js) ve katmaniyla (panels/layers.js) silinince de.
// Devlet bir ulkenin ustune cizilmisse toprak zaten altindaki ulkenindir; siniri ulkeden kesilmisse (bol, toprak aktar, il aktar) hazir secim topragi geri verir. Hepsi tek country:batch: tek Ctrl+Z, ulke durumu da
// toprakla doner (server/land.js). Delegelerin gordugu ulkeye dogrudan yazilir: devlet haritadan hemen kalkar, yeri bos kalmasin.
import { t, pick } from '/shared/i18n.js';
import { isItemOwner, isProvinceCode, baseOwnerOf } from '/shared/admin1.js';
import { ctx, store, features, loaded, provinceOwner } from './countries-core.js';
import { placesNow } from './countries-capitals.js';
import { draftOf, getCountryName, getCountryNames, effectiveCountryGeometry, isFullAdmin, newPlan, planCountryUpdate, planItemDelete, planItemUpdate, sendPlan, sideNames } from './countries-draft.js';
import { alignTo, bboxHit, clipOp } from './countries-transfer.js';
import { bboxOf, checkSize, geoErrorText, polygonsOf, runGeo, settleBorder } from './countries-geo.js';
import { registerDeletePrompt, deleteItemConfirmed, withBusy, yieldToBrowser } from './render.js';
import { sharedText } from './countries-share.js';

export const isStateItem = (it) => !!it && it.type === 'polygon' && it.kind === 'state';
const MIN_M2 = 1e6; // 1 km2'den kucuk artik sinir kirintisidir
const MIN_SHARE = 0.001;

const areaOf = (g) => { try { return g ? turf.area(turf.feature(g)) : 0; } catch { return 0; } };
const partBoxes = (g) => polygonsOf(g).map((p) => bboxOf({ type: 'Polygon', coordinates: p }));

// Topraktaki en kalabalik yerlesimin adi ya da '' (yer verisi henuz inmediyse bos)
const biggest = new WeakMap();
export function biggestPlace(geom) {
  const rows = placesNow();
  if (!rows || !geom) return '';
  if (!biggest.has(geom)) {
    const boxes = partBoxes(geom);
    const near = rows.filter((p) => p.pop > 0 && boxes.some((b) => p.lng >= b[0] && p.lng <= b[2] && p.lat >= b[1] && p.lat <= b[3])).sort((a, b) => b.pop - a.pop);
    biggest.set(geom, near.find((p) => turf.booleanPointInPolygon([p.lng, p.lat], geom)) || null);
  }
  return biggest.get(geom) ? biggest.get(geom).name : '';
}

// Sinirina bu bicimin degebildigi taban ulkeleri [kod]
export function baseCountriesAt(geom) {
  const mine = partBoxes(geom);
  return [...features].filter(([, f]) => partBoxes(f.geometry).some((b) => mine.some((m) => bboxHit(m, b)))).map(([code]) => code);
}

const removed = (id) => { const ov = store.rawCountry(id); return !!ov && !!(ov.hidden || (draftOf(ov) || {}).hidden); };
// Haritadan kalkmis (baska ulkeyle birlesmis) ulkenin topragi, gerisini bugun elinde tutan ulkeye doner (SPEC-v47 A1). Kimse tutmuyorsa ulkenin
// kendisi haritaya gelir. Tutan, haritada dogmus bir ulke de olabilir; gone: birlikte silinenler (Set) sayilmaz
function heirOf(id, min, gone) {
  if (!removed(id)) return id;
  const base = features.get(id).geometry;
  const holders = Object.keys(store.raw.countries || {}).filter((code) => code !== id && !isProvinceCode(code) && features.has(code) && !removed(code) && activeBorder(code))
    .concat((store.raw.items || []).filter((it) => isStateItem(it) && !gone.has(it.id)).map((it) => it.id));
  let best = { id, m2: min };
  for (const code of holders) {
    let m2 = 0;
    try { m2 = areaOf(clipOp('intersect', base, alignTo(shapeOf(code), base))); } catch { m2 = 0; }
    if (m2 > best.m2) best = { id: code, m2 };
  }
  return best.id;
}
// Topragi alacak ulkenin bugunku siniri; haritada yoksa null
const shapeOf = (id) => (isItemOwner(id) ? store.rawItem(id).geometry : removed(id) ? null : effectiveCountryGeometry(id));
const activeBorder = (code) => { const ov = store.rawCountry(code); return ov.geometry || (draftOf(ov) || {}).geometry; };

// Devletin topraginin geldigi ulkeler, taban sinirlarindan: [{ id, base, name, piece, missing }]. id: topragi alacak ulke, base: tabandaki ulke
// (cogu kez ayni, heirOf). missing: ulkenin bugunku sinirinda olmayan kisim (null: toprak zaten onun, devlet ustune cizilmis)
export async function homeLand(item, gone = new Set([item.id])) {
  const total = areaOf(item.geometry);
  const min = Math.max(MIN_M2, total * MIN_SHARE);
  const out = [];
  for (const code of baseCountriesAt(item.geometry)) {
    await yieldToBrowser();
    const base = features.get(code).geometry;
    const mine = alignTo(item.geometry, base);
    let piece = null;
    try { piece = clipOp('intersect', base, mine); } catch { piece = null; }
    const m2 = areaOf(piece);
    if (m2 < min) continue;
    if (m2 > total * (1 - MIN_SHARE)) piece = mine; // butun toprak ayni ulkeden: kesisimin yuvarlamasi sinira girmesin
    const id = heirOf(code, min, gone);
    const now = shapeOf(id);
    let missing = piece;
    if (now) { try { missing = clipOp('difference', piece, alignTo(now, piece)); } catch { missing = null; } }
    out.push({ id, base: code, name: isItemOwner(id) ? nameOf(store.rawItem(id)) : getCountryName(id), piece, m2, missing: areaOf(missing) >= min ? piece : null });
  }
  return out.sort((a, b) => b.m2 - a.m2);
}

// Topragi geri alan ulkenin yamasi: hem delegelerin gordugu sinira hem taslaga eklenir; sonuc taban siniriysa kayit sadelesir.
// pieces: donen parcalar; gone: silinen ulkeler (Set)
async function returnPatch(id, pieces, gone) {
  let all = null;
  for (const p of pieces) all = all ? await runGeo('merge', [all, alignTo(p, all)]) : p;
  if (isItemOwner(id)) {
    const it = store.rawItem(id);
    return { geometry: checkSize(settleBorder(await runGeo('merge', [it.geometry, alignTo(all, it.geometry)]), it.geometry, ...pieces), nameOf(it)) };
  }
  const ov = store.rawCountry(id) || {};
  const base = features.get(id).geometry;
  const full = areaOf(base);
  // null: taban siniri
  const grow = async (geom) => {
    const g = checkSize(settleBorder(await runGeo('merge', [geom, alignTo(all, geom)]), geom, ...pieces), getCountryName(id));
    const gap = Math.abs(areaOf(g) - full) < MIN_M2 * 5 ? clipOp('difference', base, alignTo(g, base)) : base;
    return areaOf(gap) < MIN_M2 ? null : g;
  };
  const patch = {};
  if (ov.hidden) Object.assign(patch, { hidden: false, geometry: areaOf(all) > full * (1 - MIN_SHARE) ? null : all });
  else if (ov.geometry) patch.geometry = await grow(ov.geometry);
  const p = draftOf(ov);
  if (!p) return patch;
  const draft = {};
  if (p.geometry) draft.geometry = await grow(p.geometry);
  const kept = Object.keys(p).filter((k) => !['geometry', 'govShare', 'govInto'].includes(k) && !(k === 'hidden' && p.hidden));
  const shares = (p.govShare || []).filter((x) => !gone.has(x.into));
  const done = 'geometry' in patch ? patch.geometry : ov.geometry || null;
  const left = p.geometry && JSON.stringify(draft.geometry) !== JSON.stringify(done);
  // taslakta geriye bir sey kalmadiysa taslak atilir
  if (!left && !kept.length && !shares.length) patch.pending = null;
  else patch.pending = { ...draft, ...(p.hidden ? { hidden: false } : {}), ...(p.govShare ? { govShare: shares } : {}) };
  return patch;
}

const nameOf = (item) => pick(item, 'title') || t('Adsız ülke', 'Untitled country');
const uniq = (list) => [...new Set(list)];
const shortList = (names) => names.slice(0, 5).join(', ') + (names.length > 5 ? ` +${names.length - 5}` : '');

// Silinecek ulkelerin topragi: [{ item, homes, rev }] (homeLand). Sinirlar yuklenmediyse homes bos. rev: hesabin yapildigi andaki komite
const revNow = () => ((store.raw.session || {}).rev);
export async function landRows(items) {
  const list = items.filter(isStateItem);
  if (!list.length || !loaded) return list.map((item) => ({ item, homes: [] }));
  return withBusy(t('Toprağına bakılıyor…', 'Checking its land…'), async () => {
    const out = [];
    const gone = new Set(list.map((x) => x.id));
    for (const item of list) { const rev = revNow(); out.push({ item, homes: await homeLand(item, gone).catch(() => []), rev }); }
    return out;
  });
}

// Silme penceresindeki toprak sorusu. rows: landRows. Doner: { node (yazacak sey yoksa null), cut: siniri baska ulkeden kesilmis toprak var,
// keep(): masa "Sahipsiz kalsın" dedi }
export function landChoice(rows) {
  if (!rows.length) return { node: null, cut: false, keep: () => false };
  const { el } = ctx.ui;
  const homes = rows.flatMap((r) => r.homes);
  const names = shortList(uniq(homes.map((h) => h.name)));
  const one = rows.length === 1;
  const cut = homes.some((h) => h.missing);
  const orphans = orphanHint(rows.filter((r) => !r.homes.length).map((r) => r.item.id));
  if (!cut) {
    const node = !homes.length ? orphans : el('p.hint', {}, one ? t('Toprağı altındaki ülkede kalır: {to}.', 'Its land stays with the country under it: {to}.', { to: names })
      : t('Toprakları altlarındaki ülkelerde kalır: {to}.', 'Their land stays with the countries under them: {to}.', { to: names }));
    return { node, cut, keep: () => false };
  }
  const status = rows.some((r) => store.raw.govs && store.raw.govs[r.item.id]);
  const name = `zm-state-del-${rows[0].item.id}`;
  const opt = (value, text, sub, on) => el('label.zm-state-opt', {}, el('input', { type: 'radio', name, value, checked: on }), el('span', {}, text, el('small', {}, sub)));
  const from = one ? '' : `. ${rows.filter((r) => r.homes.length).slice(0, 5).map((r) => `${nameOf(r.item)} → ${r.homes.map((h) => h.name).join(', ')}`).join(' · ')}${rows.length > 5 ? ' …' : ''}`;
  const opts = el('div.zm-state-opts', { role: 'radiogroup', 'aria-label': t('Toprağı ne olsun?', 'What happens to its land?') },
    opt('back', one ? t('Toprağı geri dönsün: {to}', 'Give its land back: {to}', { to: names }) : t('Toprakları geldiği ülkelere dönsün: {to}', 'Give their land back to where it came from: {to}', { to: names }),
      (status ? (one ? t('nüfusu ve ekonomisi de toprağıyla döner', 'its people and economy go back with the land') : t('nüfusları ve ekonomileri de topraklarıyla döner', 'their people and economies go back with the land')) : t('sınır eski hâline gelir', 'the border goes back to what it was')) + from, true),
    opt('none', t('Sahipsiz kalsın', 'Leave it unclaimed'), t('toprak hiçbir ülkenin olmaz; sonra "İl aktar" ya da "Toprak aktar" ile verilebilir', 'the land belongs to no country; it can be given away later with "Transfer provinces" or "Transfer territory"'), false));
  return { node: orphans ? el('div', {}, opts, orphans) : opts, cut, keep: () => opts.querySelector('input[value="none"]').checked };
}

// Ulkeleri siler ve topraklarini geldikleri ulkelere verir: tek islem, tek Ctrl+Z (SPEC-v47 A1). rows: landRows. last: silen adim (secim ya da
// katman); verilmezse yalniz ulke silinir. Donus hep taban sinirlarindandir: silinen ulkeler birbirinden toprak almis olsa da toprak
// haritada kalan ulkeye gider. Doner: sunucunun cevabi ya da false
export async function deleteWithLand(rows, { last = null, what = null } = {}) {
  try {
    return await withBusy(t('Siliniyor…', 'Deleting…'), async () => {
      const plan = newPlan();
      const gone = new Set(rows.map((r) => r.item.id));
      // pencere acikken baska masa haritayi degistirdiyse parcalar bugunku sinirdan yeniden bulunur: yoksa arada baskasina verilmis toprak da donerdi
      for (const r of rows.filter((x) => 'rev' in x && x.rev !== revNow() && store.rawItem(x.item.id))) {
        r.item = store.rawItem(r.item.id);
        r.homes = await homeLand(r.item, gone);
      }
      const homes = rows.flatMap((r) => r.homes);
      // yalniz taslak icin acilmis kaydin taslagi bosaldiysa kayit da kalkar (discardDrafts kurali)
      const put = (code, patch) => {
        const keys = Object.keys(patch);
        if (keys.length === 1 && patch.pending === null && store.rawCountry(code).draftOnly) plan.steps.push({ kind: 'country:reset', code });
        else if (keys.length) planCountryUpdate(plan, code, patch);
      };
      for (const id of uniq(homes.filter((h) => h.missing).map((h) => h.id))) {
        const patch = await returnPatch(id, homes.filter((h) => h.missing && h.id === id).map((h) => h.piece), gone);
        if (isItemOwner(id)) planItemUpdate(plan, id, patch); else put(id, patch);
      }
      // onlara verilmis iller taban sahibine doner
      const back = new Map(homes.map((h) => [h.base, h.id === h.base ? null : h.id]));
      for (const [code, ov] of Object.entries(store.raw.countries || {})) {
        if (!isProvinceCode(code) || !(gone.has(ov.owner) || gone.has((draftOf(ov) || {}).owner))) continue;
        const home = baseOwnerOf(code, store.raw.session && store.raw.session.settings);
        if (!back.has(home)) continue;
        const owner = back.get(home);
        const patch = {};
        if (gone.has(ov.owner)) patch.owner = owner;
        const p = draftOf(ov);
        if (p && gone.has(p.owner)) patch.pending = owner || Object.keys(p).length > 1 ? { owner } : null;
        put(code, patch);
      }
      if (last) plan.steps.push(last);
      else for (const id of gone) planItemDelete(plan, id);
      const n = rows.map((r) => sideNames({ kind: 'item', id: r.item.id, item: r.item }));
      const to = uniq(homes.map((h) => h.id)).map((id) => (isItemOwner(id) ? sideNames({ kind: 'item', id }) : getCountryNames(id)));
      const [tr, en] = ['tr', 'en'].map((k) => [n, to].map((l) => shortList(l.map((x) => x[k]))));
      return sendPlan(plan, `Sildi: ${what ? `${what.tr}; ` : ''}${tr[0]} (toprağı ${tr[1]} ülkesine döndü)`, `Deleted: ${what ? `${what.en}; ` : ''}${en[0]} (its land went back to ${en[1]})`);
    });
  } catch (e) {
    ctx.ui.toast(geoErrorText(e), 'error', 7000);
    return false;
  }
}

// Donen topragin bildirimi. sent: deleteWithLand sonucu
export function landBackText(rows, sent) {
  const names = Object.fromEntries(rows.map((r) => [r.item.id, nameOf(r.item)]));
  const v = { name: shortList(Object.values(names)), to: shortList(uniq(rows.flatMap((r) => r.homes).map((h) => h.name))) };
  const money = sharedText(sent, names);
  return [rows.length === 1 ? t('"{name}" silindi, toprağı geri döndü: {to}.', '"{name}" was deleted and its land went back: {to}.', v)
    : t('{name} silindi, toprakları geri döndü: {to}.', '{name} were deleted and their land went back: {to}.', v), money ? `${money}.` : ''].filter(Boolean).join(' ');
}

// Geri donecegi ulke bilinmiyorsa (sinirlar yuklenmedi, toprak hicbir tabanda degil) onlara verilmis iller sahipsiz kalir
function orphanHint(ids) {
  const names = Object.keys(store.view().countries || {}).filter((c) => isProvinceCode(c) && ids.includes(provinceOwner(c))).map((c) => getCountryName(c));
  if (!names.length) return null;
  return ctx.ui.el('p.hint', {}, t('Ona verilmiş iller hiçbir ülkenin topraklarında kalmaz: {list}. İl panelindeki "Başka ülkeye ver…" ile geri verilebilir.',
    'The provinces given to it are left in no country\'s territory: {list}. They can be given back with "Give to another country…" in the province panel.', { list: shortList(names) }));
}

// Silme kapisi (render.js registerDeletePrompt). null: olagan onay
export function stateDeletePrompt(item) {
  if (!store || !isFullAdmin() || !isStateItem(item) || !isItemOwner(item.id)) return null;
  return (async () => {
    const raw = store.rawItem(item.id) || item;
    const rows = await landRows([raw]);
    const { homes } = rows[0];
    const land = landChoice(rows);
    const ok = await ctx.ui.confirmBox(t('"{name}" silinsin mi? Ctrl+Z geri alır.', 'Delete "{name}"? Ctrl+Z undoes it.', { name: nameOf(raw) }),
      { okLabel: t('Sil', 'Delete'), danger: true, ...(land.node ? { extra: land.node } : {}) });
    if (!ok) return false;
    if (!homes.length || land.keep()) return deleteItemConfirmed(item.id);
    const sent = await deleteWithLand(rows);
    if (!sent) return false;
    if (store.selection && store.selection.kind === 'item' && store.selection.id === item.id) {
      const to = rows[0].homes[0]; // hesap arada yenilenmis olabilir
      store.select(to ? { kind: isItemOwner(to.id) ? 'item' : 'country', id: to.id } : null);
    }
    ctx.ui.toast(landBackText(rows, sent), 'ok', 7000);
    return true;
  })();
}
registerDeletePrompt(stateDeletePrompt);
