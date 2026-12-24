// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ikon koyarken birlik de sorulur (docs/SPEC-v42.md 3.3): ikon
// secicinin alt cubugunda "Birlik" ve "Kac tane?" yongalari; secim ikonla ayni islemde gider (item:create { item, unitType, count }).
// Yalniz Kriz Masasinin kendi gorunumunde ve savas birligi olan ikonda. Secili gelen: bu tarafin ayni kategorideki son turu, yoksa komitenin
// baska tarafa ait olmayan ilk turu; o da yoksa hicbiri (masa secer). SPEC-v49 P-9: katalog onerileri komitede tur varken de durur, tarafin
// ulkesinin urettikleriyle baslar. Secim yalniz bu sekmede hatirlanir.
import { el } from '../ui.js';
import { store } from '../store.js';
import { t } from '/shared/i18n.js';
import { combatValue, unitCategoryOfIcon, unitCountChoices } from '/shared/units.js';
import { unitTypeById, unitTypeName, fmtNum } from '../unit-text.js';
import { gameDateOf } from '../gamedate.js';
import { baseNamesOf } from '../gov-names.js';
import { addedMap, offerRecords, ownOrigins, recordName, unitTypeFromRecord } from './war-catalog-core.js';

const OFFER_MAX = 6;
const OWN_MIN = 2; // komitenin turleri yeri doldursa da tarafin ulkesinden en cok bu kadar oneri gorunur
const memo = new Map(); // `${taraf}|${kategori}` -> { pick, count }; pick: { typeId } ya da { rec, origins } (katalog kaydi)
let skip = false; // masa "Birliksiz" dedi: yeni ikonlar birliksiz onerilir, tur secilince kalkar

const keyOf = (fid, category) => `${fid || ''}|${category}`;
const fullAdmin = () => store.isAdmin() && !store.isViewingAs();

// Katalog kaydi komitede artik tur olduysa o tur; silinmis tur null
function live(pick) {
  if (!pick) return null;
  if (pick.rec) {
    const typeId = addedMap(store.raw.unitTypes).get(pick.rec.id);
    return typeId ? { typeId } : pick;
  }
  return unitTypeById(pick.typeId) ? pick : null;
}
const nameOf = (pick) => (pick.rec ? recordName(pick.rec) : unitTypeName(unitTypeById(pick.typeId)));
const valueOf = (pick) => (pick.rec ? pick.rec.value : combatValue(unitTypeById(pick.typeId)));
const idOf = (pick) => (!pick ? '' : pick.rec ? `rec:${pick.rec.id}` : pick.typeId);

const typesOf = (category) => (store.raw.unitTypes || []).filter((u) => u.category === category);

// Bu tarafin haritadaki ayni kategoriden son birligi
function lastOnMap(fid, category) {
  let best = null;
  for (const it of store.raw.items || []) {
    if (!it || it.factionId !== fid || !Array.isArray(it.forces)) continue;
    const row = it.forces.find((f) => ((unitTypeById(f.typeId) || {}).category === category));
    if (row && (!best || (it.createdAt || 0) >= best.at)) best = { at: it.createdAt || 0, typeId: row.typeId };
  }
  return best && { typeId: best.typeId };
}

// Komitenin bu kategorideki turleri { own, free, other }: tarafin haritada kullandigi ya da ulkesinin yapimi; kimseye ait olmayan; baska tarafin
// kullandigi ya da baska ulkenin yapimi. made: katalog kimligi -> ureten ulke (katalog inmediyse null: bilinmeyen baskasinin sayilir)
function sortTypes(fid, category, made, own) {
  const used = new Map(); // tur -> Set(taraf)
  for (const it of store.raw.items || []) {
    for (const f of (it && it.factionId && Array.isArray(it.forces) && it.forces) || []) {
      if (!used.has(f.typeId)) used.set(f.typeId, new Set());
      used.get(f.typeId).add(it.factionId);
    }
  }
  const out = { own: [], free: [], other: [] };
  for (const u of typesOf(category)) {
    const by = used.get(u.id) || new Set();
    const origin = u.catalogId ? (made ? made.get(u.catalogId) || '' : '?') : '';
    const key = by.has(fid) || own.includes(origin) ? 'own' : fid && (by.size || (origin && (own.length || origin === '?'))) ? 'other' : 'free';
    out[key].push({ typeId: u.id });
  }
  return out;
}

// Tarafsiz ikona kendiliginden birlik verilmez: tarafsiz birlik savasamaz
function propose(fid, category, types) {
  const kept = memo.get(keyOf(fid, category));
  const count = kept ? kept.count : unitCountChoices(category).standard;
  if (skip) return { pick: null, count };
  const [first] = [...types.own, ...types.free];
  return { pick: live(kept && kept.pick) || (fid ? lastOnMap(fid, category) || first || null : null), count };
}

// item:create eki; birlik yoksa bos
function payload(pick, count) {
  const p = live(pick);
  if (!p) return {};
  return p.rec ? { unitType: unitTypeFromRecord(p.rec, p.origins), count } : { forces: [{ typeId: p.typeId, count }] };
}

// "Aynisini koy" ve Shift+tik: bu sekmede bu taraf ve ikonla son konan birlik; yoksa null
export function lastUnit(iconKey, fid) {
  const category = unitCategoryOfIcon(iconKey);
  const kept = category && fullAdmin() && !skip ? memo.get(keyOf(fid, category)) : null;
  const pick = kept && live(kept.pick);
  return pick ? { text: `${fmtNum(kept.count)} x ${nameOf(pick)}`, extra: payload(pick, kept.count) } : null;
}

const chip = (on, attrs, ...kids) => el(`button.zm-force-chip${on ? '.active' : ''}`, { type: 'button', 'aria-pressed': String(on), ...attrs }, ...kids);

// Ikon secicinin "Birlik" alani. Doner: { el, sync(iconKey, factionId), take() }; take: onaylanan secim (hatirlanir) -> item:create eki.
// Masanin kendi gorunumu degilse null
export function unitField() {
  if (!fullAdmin()) return null;
  let category = '';
  let fid = '';
  let cur = { pick: null, count: 1 };
  let touched = false; // masa bu pencerede secti: taraf degisince secim kalir
  let catalog = null; // { records, origins, made }: katalog inince
  let own = []; // tarafin ulkesinin katalogdaki kodlari
  let extra = null; // katalog penceresinden secilen kayit
  let sig = '';

  const kinds = el('div.zm-force-chips', { role: 'group', 'aria-label': t('Birlik', 'Unit') });
  const counts = el('div.zm-force-chips', { role: 'group', 'aria-label': t('Kaç tane?', 'How many?') });
  const countBox = el('div.zm-force-count', {}, el('span.zm-pick-k', {}, t('Kaç tane?', 'How many?')), counts);
  const note = el('p.zm-force-note', { hidden: true }, t('Savaşması için üstten bir taraf seçin.', 'Pick a party above so it can fight.'));
  const cost = el('p.zm-force-note', { hidden: true, dataset: { field: 'unit.cost' } }); // SPEC-v46 1
  let C = null;
  import('../army-cost.js').then(async (m) => { await m.ready; C = m; if (box.isConnected && category) refresh(); }).catch(() => {});
  const box = el('div.zm-pick-field.zm-pick-force', { hidden: true },
    el('div.zm-force-kind', {}, el('span.zm-pick-k.zm-force-head', {}, t('Birlik', 'Unit'),
      el('button.zm-force-more', { type: 'button', dataset: { field: 'unit.catalog' }, onclick: () => fromCatalog() }, t('Katalogdan seç…', 'Pick from the catalog…'))), kinds), countBox, note, cost);

  function choose(pick) {
    cur.pick = pick;
    touched = true;
    paint();
  }

  async function fromCatalog() {
    const mod = await import('./war-catalog.js');
    const [rec] = await mod.openCatalogWindow({ single: true, category, create: false, item: { factionId: fid } });
    if (!rec) return;
    extra = { rec, origins: (await mod.loadCatalog()).origins };
    choose(live(extra));
  }

  // Katalog yalniz birlik ikonu secilince bir kez iner; inmezse "Katalogdan sec" yeniden dener
  async function loadOffers() {
    try {
      const data = await (await import('./war-catalog.js')).loadCatalog();
      catalog = { ...data, made: new Map(data.records.map((r) => [r.id, r.origin])) };
      if (category) refresh();
    } catch { /* oneri yok */ }
  }
  const offersNow = () => {
    if (!catalog) return [];
    const year = Number(String(gameDateOf() || '').slice(0, 4)) || null;
    return offerRecords(catalog.records, category, year, 2 * OFFER_MAX, own).map((rec) => ({ rec, origins: catalog.origins })).filter((p) => live(p) === p);
  };

  // Katalog, tarafin ulkesi ya da turler degisti: masa secmediyse secili gelen yeniden bulunur
  function refresh() {
    const owner = C && fid ? C.ownerOfParty(fid) : '';
    own = catalog && owner ? ownOrigins(baseNamesOf(owner), catalog.origins) : [];
    if (!touched) cur = propose(fid, category, sortTypes(fid, category, catalog && catalog.made, own));
    paint();
  }

  function paint() {
    const gone = cur.pick && !live(cur.pick); // secili tur bu arada silindi: secim kalkar, ikon sessizce birliksiz konmaz
    cur.pick = live(cur.pick);
    if (gone) touched = false;
    const types = sortTypes(fid, category, catalog && catalog.made, own);
    const offers = offersNow();
    const near = offers.filter((p) => own.includes(p.rec.origin));
    const room = Math.max(OFFER_MAX - types.own.length - types.free.length - types.other.length, Math.min(OWN_MIN, near.length));
    const shown = offers.slice(0, room);
    const ahead = shown.filter((p) => near.includes(p));
    const list = [...types.own, ...types.free, ...ahead, ...types.other, ...shown.filter((p) => !ahead.includes(p))];
    const max = Math.max(OFFER_MAX, Math.min(list.length, OFFER_MAX + ahead.length)); // komitenin turu oneri yuzunden dusmesin
    // secili olan ve katalogdan secilen hep gorunur, secili basta
    for (const p of [extra && live(extra), cur.pick]) {
      if (!p) continue;
      const at = list.findIndex((x) => idOf(x) === idOf(p));
      if (at >= max) list.splice(at, 1);
      if (at < 0 || at >= max) list.unshift(p);
    }
    const seen = list.slice(0, max);
    const focus = box.contains(document.activeElement) ? document.activeElement.dataset.field : '';
    kinds.replaceChildren(
      chip(!cur.pick, { dataset: { field: 'unit.none' }, onclick: () => choose(null) }, t('Birliksiz', 'No unit')),
      ...seen.map((p) => chip(idOf(p) === idOf(cur.pick), { dataset: { field: `unit.${idOf(p)}` }, title: nameOf(p), onclick: () => choose(p) },
        el('span.zm-force-chip-name', {}, nameOf(p)), el('span.zm-force-chip-val', { title: t('Savaş değeri', 'Combat value') }, fmtNum(valueOf(p))))));
    const { list: sizes } = unitCountChoices(category);
    counts.replaceChildren(...sizes.map((n) => chip(n === cur.count, { dataset: { field: `unit.count.${n}` }, onclick: () => { cur.count = n; touched = true; paint(); } }, fmtNum(n))));
    countBox.classList.toggle('is-void', !cur.pick);
    note.hidden = !cur.pick || !!fid;
    const owner = C && fid && cur.pick ? C.ownerOfParty(fid) : '';
    const each = owner ? C.typeCost(cur.pick.rec || unitTypeById(cur.pick.typeId), owner, cur.count) : '';
    cost.textContent = each ? t('{o} öder: {v}', '{o} pays {v}', { o: C.payerName(owner), v: each }) : C && fid && cur.pick && !owner ? t('Tarafının ülkesi yok: gideri yok.', 'Its party has no country: no cost.') : '';
    cost.hidden = !cost.textContent;
    const back = focus && [...box.querySelectorAll('button')].find((b) => b.dataset.field === focus);
    if (back) back.focus();
  }

  // Pencere acikken turler degisirse (baska masa ekledi ya da sildi) yongalar yenilenir
  const off = store.on('change', (d) => {
    if (!box.isConnected) off();
    else if (category && (!d || d.full || d.war)) refresh();
  });

  return {
    el: box,
    sync(iconKey, factionId) {
      const next = `${iconKey}|${factionId}`;
      if (next === sig) return;
      sig = next;
      const cat = unitCategoryOfIcon(iconKey);
      fid = factionId || '';
      if (cat !== category) { category = cat; touched = false; extra = null; }
      box.hidden = !cat;
      if (!cat) return;
      refresh();
      if (!catalog) loadOffers();
    },
    take() {
      if (!category) return {};
      if (cur.pick) { skip = false; memo.set(keyOf(fid, category), { ...cur }); } else if (touched) skip = true;
      return payload(cur.pick, cur.count);
    },
  };
}
