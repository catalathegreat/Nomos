// SPEC-v27 1.3 bekcisi: 2a8b957'deki shared/units-merge.js dosyasinin donmus kopyasi; yalniz ice aktarma yollari degisti (sira kurali
// disindaki moduller ../../../shared'den). Eslestirilmis testler v26 sonucunu ayni islemlerle bu kopyadan alir. Degistirme.
// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birlik birlestirme (docs/SPEC-v25.md 2.3, 4).
// Onizleme (istemci) ve sunucu ayni islevleri kullanir. Saf kod; hicbir islev firlatmaz. Sayilar oyun puanidir.
import { MULTI_MAX, fnv1a32 } from '../../../shared/move.js';
import { FORT_KINDS, LIMITS, PARTY_IDS_MAX, normalizeParties, normalizeVisibility } from '../../../shared/schema.js';
import { EMBARKED_LINES_MAX, airWingMaxOf, isCarrierType } from '../../../shared/airwing.js';
import { effectiveVisibility, isAdmin, sightOf } from '../../../shared/visibility.js';
import { COMMAND_LEVELS, LINK_TEXT, commandIndex, isCommand, ancestorsOf, childrenOf, ownFactionsOf, pruneLinks, stableText } from '../../../shared/command.js';
import { SPLIT_TEXT } from './units-split.js';
import { joinOrders, keysOf, mergeOrder, sortRows } from './row-order.js';

// 4.7: ret metinleri
export const MERGE_TEXT = Object.freeze({
  few: Object.freeze({ tr: 'Birleştirmek için en az iki birlik seçin', en: 'Select at least two units to merge' }),
  party: Object.freeze({ tr: 'Yalnız aynı tarafın birlikleri birleşir', en: 'Only units of the same party can be merged' }),
  into: Object.freeze({ tr: 'Kalacak ikon seçilenlerden biri olmalı', en: 'The icon that stays must be one of the selected' }),
  rows: (n) => ({ tr: `Birleşik birlikte ${n} satır olurdu; en fazla ${LIMITS.forceLines}`, en: `The merged unit would have ${n} rows; the limit is ${LIMITS.forceLines}` }),
  count: (name) => ({ tr: `${name}: sayı 10.000.000'u aşıyor`, en: `${name}: the count exceeds 10,000,000` }),
  wing: (name) => ({ tr: `${name}: bazılarında hava grubu tanımlı, bazılarında değil; önce eşitleyin`, en: `${name}: some have an air group set and some do not; align them first` }),
  wingRows: Object.freeze({ tr: `Bir uçak gemisinde en fazla ${EMBARKED_LINES_MAX} hava aracı türü olabilir`, en: `A carrier can hold at most ${EMBARKED_LINES_MAX} aircraft types` }),
  parties: Object.freeze({ tr: `Bir tarafa en çok ${PARTY_IDS_MAX} giriş ya da kabine bağlanabilir`, en: `At most ${PARTY_IDS_MAX} sign-ins or cabinets can be linked to a party` }),
  expose: (n) => ({ tr: `Birleştirme gizli birliğin gücünü ${n} girişe açıyor; onaylayın ya da ortak görünürlüğü seçin`,
    en: `Merging reveals a hidden unit's strength to ${n} ${n === 1 ? 'sign-in' : 'sign-ins'}; confirm or choose the common visibility` }),
});

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const whole = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const unitsOf = (it) => list(it.forces).reduce((n, x) => n + whole(x && x.count), 0);
const layerOf = (state, it) => list(state && state.layers).find((l) => isObj(l) && l.id === it.layerId) || null;
const viewers = (state) => list(state && state.profiles).filter((p) => isObj(p) && !isAdmin(p));
const carries = (it) => [it.forces, it.repairs, it.recovering].some((x) => list(x).length > 0);

// ---------------------------------------------------------------- 4.2 toplamlar

// Tur basina toplam (into'nun sifir satirlari ve sira kaydinda adi gecen sifir satirlar kalir), sira SPEC-v26 3 (rowOrder).
// orders: birlesen komutanliklarin sira kayitlari. -> { error } | { rows }
function sumForces(into, others, types, orders) {
  const nameOf = (id) => (types.get(id) ? types.get(id).name : id);
  const rows = new Map();
  const listed = new Set(orders.flatMap((o) => list(o.forces)));
  for (const x of list(into.forces)) rows.set(x.typeId, { typeId: x.typeId, count: whole(x.count) });
  for (const it of others) {
    for (const x of list(it.forces)) {
      const n = whole(x.count);
      const row = rows.get(x.typeId);
      if (row) row.count += n;
      else if (n > 0 || listed.has(x.typeId)) rows.set(x.typeId, { typeId: x.typeId, count: n });
    }
  }
  for (const row of rows.values()) if (row.count > LIMITS.forceCount) return { error: MERGE_TEXT.count(nameOf(row.typeId)) };
  if (rows.size > LIMITS.forceLines) return { error: MERGE_TEXT.rows(rows.size) };
  // hava grubu: gemisi olan satirlarda hep tanimli ya da hep tanimsiz olmali
  for (const row of rows.values()) {
    const src = [into, ...others].flatMap((it) => list(it.forces).filter((x) => x.typeId === row.typeId));
    const ships = src.filter((x) => whole(x.count) > 0);
    const base = ships.length ? ships : src.slice(0, 1);
    const defined = base.filter((x) => Array.isArray(x.embarked));
    if (!defined.length) continue;
    if (defined.length !== base.length) return { error: MERGE_TEXT.wing(nameOf(row.typeId)) };
    const wing = new Map();
    for (const x of defined) for (const e of x.embarked) wing.set(e.typeId, (wing.get(e.typeId) || 0) + whole(e.count));
    if (wing.size > EMBARKED_LINES_MAX) return { error: MERGE_TEXT.wingRows };
    const used = [...wing.values()].reduce((a, b) => a + b, 0);
    const type = types.get(row.typeId);
    if (isCarrierType(type) && used > row.count * airWingMaxOf(type)) return { error: SPLIT_TEXT.wing };
    for (const [id, n] of wing) if (n > LIMITS.forceCount) return { error: MERGE_TEXT.count(nameOf(id)) };
    const order = rowOrder(orders.map((o) => (isObj(o.embarked) ? o.embarked[row.typeId] : null)), defined.map((x) => x.embarked));
    row.embarked = sortRows([...wing].map(([typeId, count]) => ({ typeId, count })), order);
  }
  const order = rowOrder(orders.map((o) => o.forces), [into, ...others].map((it) => it.forces));
  return { rows: sortRows([...rows.values()], order) };
}

// SPEC-v26 3: ortak satir sirasi. Oncelik: sira kayitlari, into, otekiler (istek sirasiyla). Her dizinin kendi sirasi korunur;
// celiskide oncelikli olan kazanir (kayit yoksa into'nun sirasi hic bozulmaz)
const rowOrder = (recorded, rowLists) => mergeOrder([...recorded.map(list), ...rowLists.map(keysOf)]);

// (typeId, readyOn) basina toplam; sira SPEC-v26 3
function sumDated(items, key, types, orders) {
  const rows = new Map();
  for (const it of items) {
    for (const x of list(it[key])) {
      const k = `${x.typeId}|${x.readyOn || ''}`;
      if (rows.has(k)) rows.get(k).count += whole(x.count);
      else rows.set(k, { ...x, count: whole(x.count) });
    }
  }
  for (const row of rows.values()) if (row.count > LIMITS.forceCount) return { error: MERGE_TEXT.count(types.get(row.typeId) ? types.get(row.typeId).name : row.typeId) };
  if (rows.size > LIMITS.forceLines) return { error: MERGE_TEXT.rows(rows.size) };
  return { rows: sortRows([...rows.values()], rowOrder(orders.map((o) => o[key]), items.map((it) => it[key]))) };
}

// Birim sayisiyla agirlikli ortalama, asagi yuvarlanir; toplam birim 0 ise into'nunki
function average(into, items, key, fallback) {
  const W = items.reduce((n, it) => n + unitsOf(it), 0);
  const of = (it) => (Number.isFinite(it[key]) ? it[key] : fallback);
  return W > 0 ? Math.floor(items.reduce((n, it) => n + of(it) * unitsOf(it), 0) / W) : of(into);
}

const setOrDrop = (it, key, value, keep) => { if (keep) it[key] = value; else delete it[key]; };

const FORTS = ['', ...FORT_KINDS];
const fortRank = (it) => Math.max(0, FORTS.indexOf(it.fort || ''));
const levelRank = (it) => COMMAND_LEVELS.findIndex((x) => x.key === it.command.level);

// 4.3 ortak gorunurluk: giris giris { exact, approx }
function commonSight(state, items) {
  const exact = [];
  const approx = [];
  for (const p of viewers(state)) {
    const low = Math.min(...items.map((it) => sightOf(p, it, layerOf(state, it))));
    if (low === 3) exact.push(p.id);
    else if (low === 2) approx.push(p.id);
  }
  return { exact, approx };
}

// 4.2 -> { error: { tr, en } } | { item, gone, freed, freedIds, notes }. opts: { title, visibility: 'keep'|'common', forcesHidden, dissolve }
//   item     into'nun yeni hali (updatedAt cagiranda); gone: yutulan kimlikler; freedIds: yutulan komutanliklarin into'ya gecen baglilari
//   notes    { described: [yutulan, aciklamasi ya da gorseli olan], bulletins, prepared, lastSeen, linked, reports } (4.6)
export function mergePlan(state, ids, into, opts = {}) {
  const all = list(state && state.items).filter(isObj);
  const byId = new Map(all.map((it) => [it.id, it]));
  const want = Array.isArray(ids) ? [...new Set(ids)] : [];
  if (want.length < 2 || want.length > MULTI_MAX || !want.every((id) => typeof id === 'string' && byId.has(id) && byId.get(id).type === 'marker')) return { error: MERGE_TEXT.few };
  if (!want.includes(into)) return { error: MERGE_TEXT.into };
  const target = byId.get(into);
  const others = want.filter((id) => id !== into).map((id) => byId.get(id));
  const items = [target, ...others];
  if (others.some((it) => (it.factionId || '') !== (target.factionId || ''))) return { error: MERGE_TEXT.party };
  if (!items.some(carries)) return { error: MERGE_TEXT.few };
  const types = new Map(list(state && state.unitTypes).filter(isObj).map((u) => [u.id, u]));
  const orders = items.filter(isCommand).map((it) => it.command.order).filter(isObj);
  const forces = sumForces(target, others, types, orders);
  if (forces.error) return forces;
  const next = { ...target };
  setOrDrop(next, 'forces', forces.rows, forces.rows.length > 0);
  for (const key of ['repairs', 'recovering']) {
    const sum = sumDated(items, key, types, orders);
    if (sum.error) return sum;
    setOrDrop(next, key, sum.rows, sum.rows.length > 0);
  }
  const ammo = average(target, items, 'ammo', 100);
  setOrDrop(next, 'ammo', ammo, ammo < 100);
  for (const key of ['veterancy', 'battles']) {
    const v = average(target, items, key, 0);
    setOrDrop(next, key, v, v > 0);
  }
  const fort = FORTS[Math.min(...items.map(fortRank))];
  setOrDrop(next, 'fort', fort, !!fort);
  for (const key of ['cutOff', 'shaken']) setOrDrop(next, key, true, items.some((it) => it[key] === true));
  if (target.status === 'destroyed' && unitsOf(next) > unitsOf(target)) next.status = 'damaged';
  const hidden = items.filter((it) => it.forcesHidden === true);
  const isHidden = hidden.length > 0 && opts.forcesHidden !== false;
  setOrDrop(next, 'forcesHidden', true, isHidden);
  delete next.forcesFor;
  if (isHidden) {
    const lists = hidden.map((it) => normalizeParties(it.forcesFor) || { profiles: [], groups: [] });
    const cross = (k) => lists[0][k].filter((id) => lists.every((x) => x[k].includes(id)));
    const who = normalizeParties({ profiles: cross('profiles'), groups: cross('groups') });
    if (who) next.forcesFor = who;
  }
  if (opts.visibility === 'common') {
    const { exact, approx } = commonSight(state, items);
    if (approx.length > PARTY_IDS_MAX || (isHidden && exact.length > PARTY_IDS_MAX)) return { error: MERGE_TEXT.parties };
    next.visibility = normalizeVisibility({ mode: 'custom', allowedProfiles: [...exact, ...approx], allowedGroups: [] });
    for (const k of ['intel', 'intelNotes', 'intelNotesFor', 'intelInherit', 'forcesFor']) delete next[k];
    if (approx.length) { next.intel = { profiles: approx, groups: [] }; next.intelNotes = false; }
    if (isHidden && exact.length) next.forcesFor = { profiles: exact, groups: [] };
    next.editors = list(target.editors).filter((id) => others.every((it) => list(it.editors).includes(id)));
  }
  const title = typeof opts.title === 'string' ? opts.title.trim().slice(0, LIMITS.title) : '';
  if (title && title !== target.title && title !== target.titleEn) { next.title = title; next.titleEn = ''; }

  // komutanlik ve baglar (4.2, 4.4)
  const gone = new Set(others.map((it) => it.id));
  const swallowed = others.filter(isCommand).sort((a, b) => levelRank(a) - levelRank(b));
  if (!isCommand(target) && swallowed.length) next.command = swallowed[0].command;
  const index = commandIndex(all);
  const freedIds = swallowed.flatMap((it) => childrenOf(index, it.id)).map((it) => it.id).filter((id) => id !== into && !gone.has(id));
  // into'nun ustu yutulduysa zincirde yutulanlarin en ustundekinin ustu (arada kalan komutanlik into'nun altina gecer)
  const ups = ancestorsOf(index, into);
  const cut = ups.reduce((at, up, i) => (gone.has(up.id) ? i : at), -1);
  if (cut >= 0) setOrDrop(next, 'commandId', ups[cut + 1] && ups[cut + 1].id, !!ups[cut + 1]);
  if (opts.dissolve === true && isCommand(next) && !freedIds.length && !childrenOf(index, into).some((it) => !gone.has(it.id))) delete next.command;
  // SPEC-v26 3: kalan komutanlik birlesen kayitlari tasir; dogrudan bagli birligi kalmadiysa kayit kalkar
  if (orders.length && isCommand(next)) {
    const units = [...childrenOf(index, into).filter((it) => !gone.has(it.id)), ...freedIds.map((id) => byId.get(id))].some((it) => !isCommand(it));
    const { order: _drop, ...command } = next.command; // eslint-disable-line no-unused-vars
    next.command = units ? { ...command, order: joinOrders(orders) } : command;
  }
  const plan = { item: next, gone: [...gone], freed: freedIds.length, freedIds, notes: notesOf(state, others, gone, into) };
  const after = mergedState(state, plan).items;
  if (pruneLinks(after) !== after) return { error: LINK_TEXT.depth };
  return plan;
}

// Planin uygulanmis hali (onizleme ve "kendi tarafina goster" plani icin): { ...state, items }
export function mergedState(state, plan) {
  if (!isObj(plan) || !isObj(plan.item)) return state;
  const gone = new Set(plan.gone);
  const freed = new Set(plan.freedIds);
  const items = list(state && state.items).filter((it) => !gone.has(it.id))
    .map((it) => (it.id === plan.item.id ? plan.item : freed.has(it.id) ? { ...it, commandId: plan.item.id } : it));
  return { ...state, items };
}

function notesOf(state, others, gone, into) {
  const s = state || {};
  const prepared = list(s.prepared).length ? s.prepared : list(s.session && s.session.prepared);
  const linksGone = (e) => list(e && e.linked).some((l) => isObj(l) && l.kind === 'item' && gone.has(l.id));
  const inReport = (b) => list(b.sides).some((side) => list(side && side.units).some((u) => u && (gone.has(u.itemId) || u.itemId === into)));
  return {
    described: others.filter((it) => it.description || it.descriptionEn || it.imageUrl).map((it) => it.id),
    bulletins: list(s.bulletins).filter((b) => b && gone.has(b.itemId)).length,
    prepared: prepared.filter((p) => isObj(p) && (gone.has(p.itemId) || list(p.reveal && p.reveal.items).some((id) => gone.has(id)))).length,
    lastSeen: list(s.lastSeen).filter((m) => m && gone.has(m.itemId)).length,
    linked: list(s.items).filter((it) => isObj(it) && !gone.has(it.id) && linksGone(it)).length + Object.values(isObj(s.countries) ? s.countries : {}).filter(linksGone).length,
    reports: list(s.battles).filter((b) => isObj(b) && b.applied !== true && inReport(b)).length,
  };
}

// ---------------------------------------------------------------- 4.3 gorunurluk

// -> { gains, losses, ownSideLoses, hiddenPower, isPublic, key }: gains sonraki duzeyi oncekilerin EN DUSUGUNDEN yuksek girisler,
// losses EN YUKSEGINDEN dusuk olanlar, ownSideLoses bunlardan kendi tarafi, hiddenPower gizli gucu acilan ogeler; key kararli
// ozet (istek gecersizse ''). opts: mergePlan secenekleri (forcesHidden)
export function mergeExposure(state, ids, into, visibility = 'keep', opts = {}) {
  const empty = { gains: [], losses: [], ownSideLoses: [], hiddenPower: [], isPublic: false, key: '' };
  const plan = mergePlan(state, ids, into, { ...opts, visibility });
  if (plan.error) return empty;
  const byId = new Map(list(state.items).filter(isObj).map((it) => [it.id, it]));
  const items = [...new Set(ids)].map((id) => byId.get(id));
  const layer = layerOf(state, plan.item);
  const out = empty;
  const facts = [];
  for (const p of viewers(state)) {
    const before = items.map((it) => sightOf(p, it, layerOf(state, it)));
    const low = Math.min(...before);
    const high = Math.max(...before);
    const after = sightOf(p, plan.item, layer);
    if (after > low) {
      out.gains.push(p.id);
      facts.push(['g', p.id, low, after]);
    }
    if (after < high) {
      out.losses.push(p.id);
      facts.push(['l', p.id, high, after]);
      if (plan.item.factionId && ownFactionsOf(state, p).has(plan.item.factionId)) out.ownSideLoses.push(p.id);
    }
  }
  for (const k of ['gains', 'losses', 'ownSideLoses']) out[k].sort();
  if (plan.item.forcesHidden !== true) out.hiddenPower = items.filter((it) => it.forcesHidden === true).map((it) => it.id).sort();
  out.isPublic = effectiveVisibility(plan.item, layer).mode === 'public';
  facts.sort((a, b) => (a.join() < b.join() ? -1 : 1));
  out.key = fnv1a32(stableText([facts, out.hiddenPower, out.isPublic, [...new Set(ids)].sort(), into]));
  return out;
}
