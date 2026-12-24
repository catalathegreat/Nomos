// Oge inspector'inin "Birlikler" bolumu (docs/SPEC-v5.md 5, SPEC-v6 4). Kriz Masasi: faction secimi, birlik satirlari, toplam
// savas degeri, en uzun menzil, delegelerden liste gizleme; tahkimat, cephane ve ikmal, ikmal hatti, deneyim, onarim.
// Salt okunur kullaniciya sunucu yalniz forcesView (ad, tur, sayi; istihbaratla acilmissa tahmini sayi) ve fortView gonderir;
// faction, puan, menzil, cephane, deneyim delegeye gitmez. Form denetimleri inspector.js'den gelir (h).
import { store } from '../store.js';
import { parseCount } from '../gov-model.js';
import { op } from '../api.js';
import { el, guard, toast, helpHint } from '../ui.js';
import { svgIcon } from '../map.js';
import { bareGlyphHTML, getIconDef } from '../icons.js';
import { fmtKm, fortOf, fortSvg, itemTitle } from '../render.js';
import { t, label, pick } from '/shared/i18n.js';
import { POSTURES, unitCategoryOfIcon } from '/shared/units.js';
import { LIMITS, VETERANCY_LEVELS, VETERANCY_MAX } from '/shared/schema.js';
import {
  balanceOf, categoryLabel, canFight, factionById, factionList, factionName, fmtNum, forceStats, openBattleDialog, unitTypeById,
  unitTypeList, unitTypeName,
} from '../battle.js';
import { numberBox, concealConfirmText, notesSummaryText, confirmConceal } from './war.js';
import { intelNotesOf } from '/shared/visibility.js';
import { concealEffect } from '/shared/intel.js';
import { ownerNames, seenText, removeMarks, offersLastSeen } from '../lastseen.js';
import { fmtGameDate, gameDateOf } from '../gamedate.js';
import { markLocal, markWrite } from '../offline.js';
import { bring } from '../late.js';
import { EMBARK_CATEGORIES, EMBARKED_LINES_MAX, isCarrierType } from '/shared/airwing.js';
import { forcesStamp } from '/shared/units-split.js';
import { unitActionGroups, unitNote, unitNoteSig } from '../unit-registry.js';
import { repairReady } from '../upkeep.js';
import { siegeState } from '/shared/siege.js';

export { repairReady };
import {
  forcesPatch, retypeRow, wingTypeList, wingAdd, wingSet, wingRemove, wingEdit, countCheck, loadText, wingText, suggestedPlan,
  mergeSuggested, wingStatus, wingHint, suggestedOverflow,
} from './airwing-ui.js';

// Satir ve sayi siniri, deneyim kademeleri semadan (sunucu ve motor ayni tabloyu kullanir)
const MAX_LINES = LIMITS.forceLines;
const MAX_COUNT = LIMITS.forceCount;

let stateOpen = false; // "Savas durumu" karti (v24): kapali gelir, acilirsa oturum boyunca acik kalir
let openState = null; // kullanici acip kapattiysa onun karari; yoksa birligi olan oge acik gelir

// Yeniden cizim imzasi: faction, birlik turu ve tahkimat oranlari degisince panel tazelenir
export function forcesSig() {
  const b = balanceOf();
  return [
    (store.raw.factions || []).map((f) => [f.id, f.name, f.color]),
    (store.raw.unitTypes || []).map((u) => [u.id, u.name, u.nameEn, u.category, u.rangeKm, u.multiplier, u.scores, u.airWingMax, u.catalogId]),
    [b.trench, b.network],
    b.siegeDrain, // SPEC-v44 1.5
    [b.repairDays, gameDateOf()], // SPEC-v8 8: onarim satirlarinin hazir olma durumu
    unitNoteSig(),
  ];
}

// Birlik kategorisi -> yerlesik ikon (v24, birlik satirinin simgesi). Yalniz gorsel; renk tasimaz.
const CATEGORY_GLYPH = {
  machine_gun: 'infantry', atgm: 'missile', tank: 'armor', ifv: 'mechanized', mortar: 'artillery', manpads: 'sam', aa_gun: 'air_defense',
  helicopter: 'attack_helicopter', drone: 'uav', warship: 'destroyer', missile_ship: 'frigate', loitering_munition: 'kamikaze',
};
export function unitGlyphKey(category) {
  return `zm:${CATEGORY_GLYPH[category] || category || 'infantry'}`;
}

function unitGlyph(u) {
  const html = bareGlyphHTML(unitGlyphKey(u && u.category)) || bareGlyphHTML('zm:infantry');
  return el('span.war-force-glyph', { 'aria-hidden': 'true', html });
}

function typeLabel(u) {
  return `${unitTypeName(u)} · ${categoryLabel(u.category)}`;
}

const pctText = (n) => t('%{n}', '{n}%', { n: fmtNum(n) });

function fortText(fort) {
  return fort === 'network' ? t('Savunma ağında', 'Behind a defense network') : t('Siperde', 'In trenches');
}

function fortLine(fort) {
  return el('div.war-fort-ro', {}, el('span.war-fort-ico', { html: fortSvg(fort, 16) }), el('span', {}, fortText(fort)));
}

// Delege birlik ozeti satiri: sayi (tahminiyse "~"), ad, kategori
function roLine(x) {
  return [
    el('span.war-forces-count', { title: x.approx ? t('Tahmini sayı', 'Estimated count') : undefined },
      x.approx ? `~${fmtNum(x.count)}` : fmtNum(x.count)),
    el('span.war-forces-name', {}, pick(x, 'name')),
    el('span.war-forces-cat', {}, categoryLabel(x.category)),
  ];
}

function readOnlyList(item, h) {
  const list = Array.isArray(item.forcesView) ? item.forcesView : [];
  const fort = fortOf(item);
  const toll = tollLine(item);
  if (!list.length && !fort && !toll) return null;
  const approx = list.some((x) => x.approx);
  // SPEC-v22 2.7: ucak gemisinin hava grubu gemi satirinin altinda, ayni kuralla (ad, tur, sayi; tahmini gorende tahmini)
  return h.section(t('Birlikler', 'Units'),
    fort ? fortLine(fort) : null,
    list.length ? el('ul.war-forces-ro', {}, ...list.map((x) => el('li', {}, ...roLine(x),
      Array.isArray(x.embarked) && x.embarked.length ? el('ul.war-forces-ro.war-wing-ro', { 'aria-label': t('Hava grubu', 'Air wing') },
        ...x.embarked.map((e) => el('li', {}, ...roLine(e)))) : null))) : null,
    approx ? el('div.insp-muted', {}, t('"~" işaretli sayılar istihbarat tahminidir.', 'Counts marked "~" are intelligence estimates.')) : null,
    toll);
}

// SPEC-v47 C5: kendi birliginin son catismadaki kaybini yerine koymanin tutari (sunucu yalniz birligin tarafina gonderir)
function tollLine(item) {
  const x = item.tollView;
  if (!x || !(x.cost > 0)) return null;
  const node = el('div.insp-muted', { dataset: { field: 'toll' } });
  bring(() => import('../fx-text.js')).then(async (m) => {
    await m.loadFxLib();
    node.textContent = t('Son çatışmadaki kaybını yerine koymak: {v} (oyun değeri)', 'Replacing its losses from the last battle: {v} (game value)', { v: m.shortMoney(x.cost, x.code, m.fxNow()) });
  }).catch(() => { /* bring soyledi */ });
  return node;
}

// Doner: false vazgecildi (cagiran secimi eski tarafa dondurur); baska deger: gonderildi.
// SPEC-v37 2.7: panelin Gorunum satirindaki Taraf cipleri de bu yoldan gider (komutanlik kurallari korunur). neutral: taraf
// kaldirilirken ikon hala eski tarafin rengindeyse notr griye doner (SPEC-v37 2.4); elle verilmis ozel renk kalir.
export async function applyFaction(id, factionId, h, { neutral = false } = {}) {
  // SPEC-v25 5.15: komutanlikta ve bagli birlikte once kol 3'un penceresi; null: sorulacak bir sey yok
  const { changeFactionDialog } = await import('../command-actions.js');
  const asked = await changeFactionDialog(id, factionId);
  if (asked !== null && asked !== undefined) return asked;
  const patch = { factionId };
  const f = factionById(factionId);
  const cur = h.liveItem(id);
  // faction rengi ikona yazilir; renk etiketi varsa baglanti kalkar. Faction kaldirilinca renk oldugu gibi kalir
  // (neutral: tarafin rengini izleyen ikon notr griye doner)
  if (f && cur) patch.icon = { ...(cur.icon || {}), paletteId: '', color: f.color, color2: '', pattern: 'solid', fg: '' };
  else if (!f && neutral && cur && followsParty(cur)) patch.icon = { ...(cur.icon || {}), paletteId: '', color: NEUTRAL_COLOR, color2: '', pattern: 'solid', fg: '' };
  return h.sendItem(id, patch);
}

const NEUTRAL_COLOR = '#64748b'; // tarafsiz ikonun notr grisi (icons.js NEUTRAL_PARTY_COLOR)

// Ikon tarafinin rengini mi tasiyor (etiketsiz, duz, ayni renk): taraf degisince boyanir, kaldirilinca notr olur
function followsParty(item) {
  const f = item && item.factionId ? factionById(item.factionId) : null;
  const ic = (item && item.icon) || {};
  return !!f && !ic.paletteId && String(ic.color || '').toLowerCase() === String(f.color || '').toLowerCase();
}

// SPEC-v22: satirlar yeniden kurulurken ucak gemisinin hava grubu (embarked) satirla birlikte gider (forcesPatch). Duzeltme U-1:
// ucak gemisi olmayan satirdaki eski hava grubu acikca kalkar
// mutate(next) false donerse yazacak bir sey kalmamistir, yama gitmez
function sendForces(id, h, mutate) {
  return writeForces(id, h, (cur) => {
    const next = forcesPatch(cur.forces || [], unitTypeList());
    return mutate(next) === false ? null : next;
  });
}

// SPEC-v25 1.10: birlik listesi yamasi, kuruldugu dizinin damgasiyla (expectForces) gider; baska masa bu arada boldu ya da
// birlestirdiyse sunucu reddeder. Art arda yazimlar ikon basina siraya girer: sonraki, bir oncekinin yanitindaki diziden kurulur.
const forcesQueue = new Map(); // ikon kimligi -> bekleyen [{ h, build, resolve }] (yolda islem varken kayitli)

// build(cur) -> yeni dizi ya da null (gonderme). base: onceki yanittaki dizi. Doner: yanit sozu ya da null (gonderilmedi)
function sendOnce(id, h, build, base) {
  const live = h.liveItem(id);
  if (!live) return null;
  const forces = base || live.forces || [];
  const next = build({ ...live, forces });
  if (!next) return null;
  return guard(op('item:update', { id, patch: { forces: next }, expectForces: forcesStamp(forces) }));
}

function writeForces(id, h, build) {
  const waiting = forcesQueue.get(id);
  if (waiting) return new Promise((resolve) => { waiting.push({ h, build, resolve }); });
  const first = sendOnce(id, h, build, null);
  if (!first) return null;
  const line = [];
  forcesQueue.set(id, line);
  drainForces(id, line, first);
  return first;
}

async function drainForces(id, line, first) {
  try {
    let res = await first;
    while (line.length) {
      const job = line.shift();
      const base = res && res.item ? res.item.forces || [] : null;
      const sent = sendOnce(id, job.h, job.build, base);
      // gonderilmeyen yazim diziyi degistirmez: taban ayni kalir
      const out = sent ? await sent : null;
      if (sent) res = out;
      job.resolve(out);
    }
  } finally {
    forcesQueue.delete(id);
  }
}

// Satirin yeri: kuyrukta bekleyen yazim satiri turuyle bulur (yoksa -1)
const rowIndex = (rows, i, typeId) => (rows[i] && rows[i].typeId === typeId ? i : rows.findIndex((x) => x.typeId === typeId));

// Kapali liste yalniz birlik adini gosterir, kategori acilan listede grup basligidir: dar satirda ad kesilmez
// (SPEC-v10 karar 6, asama 2 duzeltme G2-6). Tam ad ve kategori title'da.
function groupByCategory(sel, types) {
  const value = sel.value;
  const byId = new Map(types.map((u) => [u.id, u]));
  const groups = new Map();
  for (const opt of [...sel.options]) {
    const u = byId.get(opt.value);
    if (!u) continue;
    const cat = categoryLabel(u.category) || t('Diğer', 'Other');
    if (!groups.has(cat)) groups.set(cat, el('optgroup', { label: cat }));
    groups.get(cat).append(opt);
  }
  sel.append(...groups.values());
  sel.value = value;
  const cur = byId.get(sel.value);
  sel.title = cur ? typeLabel(cur) : '';
  return sel;
}

export function lineRow(id, line, i, types, h) {
  const options = types.map((u) => ({ value: u.id, label: unitTypeName(u) }));
  const type = groupByCategory(h.selectControl(`forces.${i}.typeId`, options, line.typeId, (val) => sendForces(id, h, (next) => {
    const at = rowIndex(next, i, line.typeId);
    if (at < 0) return false;
    next[at] = retypeRow(next[at], val, types); // hava grubu ucak gemisinde kalir, baska turde kalkar
    return true;
  })), types);
  type.classList.add('sm');
  // v24: tur kutusu satirin simgesidir (simgeye basinca liste acilir), ad yaninda yazar; tek tik kalir (yonler.md 3.10)
  const unit = unitTypeById(line.typeId);
  type.setAttribute('aria-label', t('Birlik türü', 'Unit type'));
  type.title = t('Türü değiştir', 'Change the type');
  const count = h.numberControl(`forces.${i}.count`, line.count, (val) => {
    // SPEC-v22 1.2: gemi sayisi dusunce hava grubu kapasiteye sigmali (sunucu da reddeder); uyari hava grubu bolumunde
    const over = countCheck(line, unitTypeById(line.typeId), Math.round(val));
    if (over) {
      setWingWarn(wingKey(id, line.typeId), over);
      count.value = String(line.count);
      return;
    }
    setWingWarn(wingKey(id, line.typeId), null);
    sendForces(id, h, (next) => {
      const at = rowIndex(next, i, line.typeId);
      if (at < 0) return false;
      next[at].count = Math.round(val);
      return true;
    });
  }, { min: 0, max: MAX_COUNT, step: 1 });
  count.classList.add('sm');
  count.setAttribute('aria-label', t('Sayı', 'Count'));
  // SPEC-v10 BM-25: "satir" kullanici terimi degil
  // Duzeltme U-5: dugme data-field tasir (yeniden cizimde odak geri gelir)
  const remove = el('button.icon-btn.danger', {
    type: 'button', title: t('Birliği listeden çıkar', 'Remove the unit from the list'), 'aria-label': t('Birliği listeden çıkar', 'Remove the unit from the list'),
    dataset: { field: `forces.${i}.remove` },
    onclick: () => sendForces(id, h, (next) => {
      const at = rowIndex(next, i, line.typeId);
      if (at < 0) return false;
      next.splice(at, 1);
      return true;
    }),
  }, svgIcon('x'));
  const name = unit ? unitTypeName(unit) : t('Tür seçin', 'Pick a type');
  // Buyuk sayi adin altinda okunur halde ("60.000"), yazarken de oynar (AR-14)
  const big = el('span.war-force-big', { 'aria-hidden': 'true' });
  const showBig = (n) => { big.textContent = n >= 10000 && n <= MAX_COUNT ? fmtNum(Math.round(n)) : ''; };
  showBig(Number(line.count));
  count.addEventListener('input', () => showBig(parseCount(count.value)));
  return el('div.war-force-row', {},
    el('span.war-force-kind', {}, unitGlyph(unit), type),
    el('span.war-force-name', { title: unit ? typeLabel(unit) : undefined }, name, big),
    count, remove);
}

// ---------------------------------------------------------------- ucak gemisinin hava grubu (SPEC-v22 3)

// Kapasite ve tur uyarisi: ikon ve gemi turu basina; bolum yeniden cizilse de son uyari kalir, basarili duzenlemede silinir
const wingWarns = new Map();
const wingKey = (id, typeId) => `${id}|${typeId}`;

function setWingWarn(key, msg) {
  if (msg) wingWarns.set(key, msg); else wingWarns.delete(key);
  const node = typeof document !== 'undefined'
    ? [...document.querySelectorAll('.war-wing-warn')].find((n) => n.dataset.wingWarn === key) : null;
  if (!node) return;
  node.textContent = wingText(msg);
  node.hidden = !msg;
}

// Hava grubunu degistirir: kurallar sunucuyla ayni (shared/airwing.js checkEmbarked). Asarsa yama gitmez, uyari gorunur
function editWing(id, typeId, h, edit, field = '') {
  return writeForces(id, h, (cur) => {
    const at = (cur.forces || []).findIndex((x) => x.typeId === typeId);
    const res = wingEdit(cur.forces || [], at, unitTypeList(), edit);
    if (!res.forces) {
      setWingWarn(wingKey(id, typeId), res.error);
      return null;
    }
    setWingWarn(wingKey(id, typeId), null);
    if (field) h.noteChange(field); // odak listede kalsa da yeni satir hemen cizilir
    return res.forces;
  }) !== null;
}

async function catalogModule() {
  try {
    return await import('./war-catalog.js');
  } catch {
    toast(t('Hazır katalog açılamadı. Sayfayı yenileyip yeniden deneyin.', 'The ready catalog could not be opened. Reload the page and try again.'), 'error');
    return null;
  }
}

// "Katalogdan sec": pencere yalniz savas ucagi, helikopter ve IHA kayitlarini listeler; tur eklenir ve gemiye 1 tane biner
async function wingFromCatalog(id, typeId, h, field) {
  const mod = await catalogModule();
  if (!mod) return;
  const [picked] = await mod.openCatalogWindow({ single: true, categories: EMBARK_CATEGORIES });
  if (picked) editWing(id, typeId, h, (list) => wingAdd(list, picked, 1), field);
}

// Hazir katalogdaki geminin onerilen hava grubu (suggestedWing): katalog verisi varsa ve kayit oneri tasiyorsa dugme gorunur.
// Komitede olmayan turler once eklenir (unitType:create), sonra sayilar gemi sayisiyla carpilarak hava grubuna eklenir
function suggestSlot(id, line, ship, h) {
  const slot = el('div.war-wing-suggest');
  if (!ship || typeof ship.catalogId !== 'string') return slot;
  catalogModule().then((mod) => (mod ? mod.loadCatalog() : null)).then((data) => {
    const rec = data ? data.records.find((r) => r.id === ship.catalogId) : null;
    if (!rec || !suggestedPlan(rec, data.records, unitTypeList(), line.count)) return;
    slot.append(markWrite(el('button.btn.sm.war-wing-suggest-btn', {
      type: 'button', dataset: { field: `forces.wing.${line.typeId}.suggest` },
      onclick: async () => {
        const cur = h.liveItem(id);
        const row = cur && (cur.forces || []).find((x) => x.typeId === line.typeId);
        const plan = row ? suggestedPlan(rec, data.records, unitTypeList(), row.count) : null;
        if (!plan) return;
        // Duzeltme U-8: oneri gemiye sigmiyorsa komiteye tur de eklenmez
        const over = suggestedOverflow(row, ship, plan);
        if (over) { setWingWarn(wingKey(id, line.typeId), over); return; }
        const { capWarning, unitTypeFromRecord, addedMap } = await import('./war-catalog-core.js');
        const cap = capWarning((store.raw.unitTypes || []).length, plan.create.length);
        if (cap) { setWingWarn(wingKey(id, line.typeId), { tr: cap, en: cap }); return; }
        const map = addedMap(store.raw.unitTypes || []);
        if (plan.create.length) {
          const res = await guard(op('unitType:create', { unitTypes: plan.create.map((r) => unitTypeFromRecord(r, data.origins)) }));
          if (!res || !Array.isArray(res.unitTypes)) return;
          for (const u of res.unitTypes) if (u.catalogId && !map.has(u.catalogId)) map.set(u.catalogId, u.id);
        }
        editWing(id, line.typeId, h, (list) => mergeSuggested(list, plan.entries, map), `forces.wing.${line.typeId}.suggest`);
      },
    }, t('Önerilen hava grubunu ekle', 'Add the suggested air wing'))));
  }).catch(() => { /* katalog yoksa dugme gizli kalir */ });
  return slot;
}

function wingRow(id, line, e, h, nextField) {
  const u = unitTypeById(e.typeId);
  const name = u ? unitTypeName(u) : t('(silinmiş tür)', '(deleted type)');
  const field = `forces.wing.${line.typeId}.${e.typeId}`;
  const count = h.numberControl(field, e.count, (val) => {
    if (!editWing(id, line.typeId, h, (list) => wingSet(list, e.typeId, val))) count.value = String(e.count);
  }, { min: 0, max: MAX_COUNT, step: 1 });
  count.classList.add('sm');
  count.setAttribute('aria-label', t('{name} sayısı', '{name} count', { name }));
  // Duzeltme U-5: silinen turun yerine odak bir sonraki turun sil dugmesine ya da ekleme seciciye gecer
  const remove = el('button.icon-btn.danger', {
    type: 'button', title: t('Hava grubundan çıkar', 'Remove from the air wing'),
    'aria-label': t('{name}: hava grubundan çıkar', '{name}: remove from the air wing', { name }),
    dataset: { field: `forces.wing.${line.typeId}.${e.typeId}.remove` },
    onclick: () => {
      if (h.focusNext) h.focusNext(nextField);
      editWing(id, line.typeId, h, (list) => wingRemove(list, e.typeId), `forces.wing.${line.typeId}.add`);
    },
  }, svgIcon('trash'));
  return el('div.war-wing-row', {},
    el('span.war-wing-name', { title: u ? typeLabel(u) : undefined }, el('span', {}, name), u ? el('span.war-forces-cat', {}, categoryLabel(u.category)) : null),
    count, remove);
}

// Duzeltme U-6: "Katalogdan sec" listede secenek degil, ayri dugme (ok tusu pencere acmaz). Klavyeyle oklarla gezilirken her ara
// secenek 'change' atar: tur kisa bir beklemeden sonra ya da odak cikinca eklenir (inspector selectControl kurali)
function wingAddSelect(id, line, h) {
  const field = `forces.wing.${line.typeId}.add`;
  const types = wingTypeList(unitTypeList());
  let pending = null;
  const commit = () => {
    if (pending === null) return;
    clearTimeout(pending);
    pending = null;
    const typeId = sel.value;
    sel.value = '';
    if (typeId) editWing(id, line.typeId, h, (list) => wingAdd(list, typeId, 1), field);
  };
  const sel = el('select.input.sm', { dataset: { field }, 'aria-label': t('Hava aracı ekle', 'Add an aircraft') },
    el('option', { value: '' }, t('Hava aracı ekle…', 'Add an aircraft…')),
    ...types.map((u) => el('option', { value: u.id }, unitTypeName(u))));
  sel.addEventListener('change', () => {
    h.noteChange(field);
    clearTimeout(pending);
    pending = setTimeout(commit, 450);
  });
  sel.addEventListener('blur', commit);
  groupByCategory(sel, types);
  sel.title = '';
  const pick = markWrite(el('button.btn.sm.war-wing-catalog', {
    type: 'button', dataset: { field: `forces.wing.${line.typeId}.catalog` },
    'aria-label': t('Hava grubuna katalogdan seç', 'Pick for the air wing from the catalog'),
    onclick: () => wingFromCatalog(id, line.typeId, h, field),
  }, t('Katalogdan seç…', 'Pick from the catalog…')));
  return el('div.war-wing-add', {}, sel, pick);
}

// Ucak gemisi satirinin altindaki "Hava grubu" bolumu: gemideki hava araclari (tur, sayi, sil), ekleme, kapasite gostergesi
// (ornegin 48/64), uyari, onerilen hava grubu ve soyut hava grubuna donus. Ucak gemisi degilse null
function wingBlock(id, line, i, h) {
  const ship = unitTypeById(line.typeId);
  if (!isCarrierType(ship)) return staleWing(id, line, h);
  const key = wingKey(id, line.typeId);
  const list = Array.isArray(line.embarked) ? line.embarked : null;
  const shipName = unitTypeName(ship);
  const warn = el('div.bat-warn.war-wing-warn', { role: 'alert', dataset: { wingWarn: key } }, wingText(wingWarns.get(key)));
  warn.hidden = !wingWarns.has(key);
  // Duzeltme U-2: kart sonradan degistiyse (kapasite, kategori) durum cizimde gorunur; duzelten duzenleme serbesttir
  const status = list ? wingStatus(line, unitTypeList()) : null;
  const load = list ? el('span.war-wing-load', {
    title: t('Gemideki hava aracı / kapasite (gemi sayısı x gemi başına en çok)', 'Aircraft aboard / capacity (ships x maximum per ship)'),
    'aria-label': t('Kapasite {v}', 'Capacity {v}', { v: loadText(line, ship) }),
  }, loadText(line, ship)) : null;
  const reset = list ? markWrite(el('button.btn.sm.war-wing-reset', {
    type: 'button', dataset: { field: `forces.wing.${line.typeId}.reset` },
    title: t('Gemi yeniden soyut hava grubuyla (komuta puanından) saldırır', 'The ship attacks with the abstract air wing (from the command score) again'),
    onclick: () => {
      setWingWarn(key, null);
      h.noteChange(`forces.wing.${line.typeId}.reset`);
      if (h.focusNext) h.focusNext(`forces.wing.${line.typeId}.add`); // duzeltme U-5
      sendForces(id, h, (next) => {
        const row = next.find((x) => x.typeId === line.typeId);
        if (row) row.embarked = null;
      });
    },
  }, t('Hava grubunu kaldır', 'Remove the air wing'))) : null;
  return el('div.war-wing', { role: 'group', 'aria-label': t('{ship}: hava grubu', '{ship}: air wing', { ship: shipName }) },
    el('div.war-wing-head', {}, el('span.war-sub', {}, t('Hava grubu', 'Air wing')), load),
    ...(list || []).map((e, k) => wingRow(id, line, e, h, k + 1 < list.length
      ? `forces.wing.${line.typeId}.${list[k + 1].typeId}.remove` : `forces.wing.${line.typeId}.add`)),
    list && list.length >= EMBARKED_LINES_MAX ? null : wingAddSelect(id, line, h),
    status ? el('div.bat-warn.war-wing-state', { role: 'status' }, wingText(status)) : null,
    warn,
    el('div.insp-muted.war-wing-hint', {}, wingText(wingHint(list))),
    el('div.insp-row-btns', {}, suggestSlot(id, line, ship, h), reset));
}

// Duzeltme U-1: satirin turu artik ucak gemisi degil ama eski hava grubu duruyor (kart sonradan degisti). Hava araclari kalkmaz;
// bolum bunu soyler ve kaldirma dugmesi verir (bir sonraki birlik duzenlemesi de alani kaldirir)
function staleWing(id, line, h) {
  if (!Array.isArray(line.embarked)) return null;
  const n = line.embarked.reduce((m, e) => m + (Number(e && e.count) || 0), 0);
  return el('div.war-wing', { role: 'group', 'aria-label': t('Hava grubu', 'Air wing') },
    el('div.bat-warn.war-wing-state', { role: 'status' }, t('Bu birliğin türü artık uçak gemisi değil: kayıtlı hava grubu ({n} hava aracı) kalkmaz ve birlik listesi değişince silinir.',
      "This unit's type is no longer an aircraft carrier: the stored air wing ({n} aircraft) does not take off and is removed when the unit list changes.", { n })),
    el('div.insp-row-btns', {}, markWrite(el('button.btn.sm.war-wing-reset', {
      type: 'button', dataset: { field: `forces.wing.${line.typeId}.reset` },
      onclick: () => {
        h.noteChange(`forces.wing.${line.typeId}.reset`);
        sendForces(id, h, () => {});
      },
    }, t('Hava grubunu kaldır', 'Remove the air wing')))));
}

// SPEC-v20 3: "Katalogdan sec" kisayolu. Hazir katalog penceresi tek kayit secimiyle acilir; tur eklenir (komitede ayni
// katalog kaydindan tur varsa o kullanilir) ve ikona o turle bir birlik satiri acilir. Pencere modulu ilk tiklamada yuklenir.
export const FROM_CATALOG = '__katalog';

async function addFromCatalog(id, h) {
  let mod;
  try {
    mod = await import('./war-catalog.js');
  } catch {
    toast(t('Hazır katalog açılamadı. Sayfayı yenileyip yeniden deneyin.', 'The ready catalog could not be opened. Reload the page and try again.'), 'error');
    return;
  }
  const icon = (h.liveItem(id) || {}).icon || {};
  const [typeId] = await mod.openCatalogWindow({ single: true, category: unitCategoryOfIcon(getIconDef(icon.key).key), item: h.liveItem(id) }); // SPEC-v42 3.2; eski kayittaki takma ad da
  if (!typeId) return;
  const cur = h.liveItem(id);
  if (!cur) return;
  if ((cur.forces || []).length >= MAX_LINES) {
    toast(t('Bir öğeye en fazla {n} birlik kalemi eklenebilir.', 'An item can hold at most {n} unit entries.', { n: MAX_LINES }), 'error');
    return;
  }
  h.noteChange('forces.add');
  sendForces(id, h, (next) => { next.push({ typeId, count: 1 }); });
}

function catalogButton(id, h) {
  return el('button.btn.sm.war-force-catalog', { type: 'button', dataset: { field: 'forces.fromCatalog' }, onclick: () => addFromCatalog(id, h) },
    t('Katalogdan seç…', 'Pick from the catalog…'));
}

function addLine(id, types, count, h) {
  if (count >= MAX_LINES) return el('div.insp-muted', {}, t('Bir öğeye en fazla {n} birlik kalemi eklenebilir.', 'An item can hold at most {n} unit entries.', { n: MAX_LINES }));
  const sel = el('select.input.sm', {
    dataset: { field: 'forces.add' }, 'aria-label': t('Birlik ekle', 'Add a unit'),
    onchange: () => {
      const typeId = sel.value;
      sel.value = '';
      if (typeId === FROM_CATALOG) { addFromCatalog(id, h); return; }
      h.noteChange('forces.add'); // odak listede kalsa da yeni satir hemen cizilir
      if (typeId) sendForces(id, h, (next) => { next.push({ typeId, count: 1 }); });
    },
  },
  el('option', { value: '' }, t('Birlik ekle…', 'Add a unit…')),
  el('option', { value: FROM_CATALOG }, t('Katalogdan seç…', 'Pick from the catalog…')),
  ...types.map((u) => el('option', { value: u.id }, unitTypeName(u))));
  groupByCategory(sel, types);
  sel.title = '';
  return sel;
}

// Savas sekmesini acar, sunucuya yazmaz: baglanti yokken de acik kalir (ogle istemci birlesme notu)
function openWarButton(text) {
  return markLocal(el('button.btn.sm', { type: 'button', onclick: () => store.emit('openLeftTab', 'war') }, text));
}

// SPEC-v37 4.5: taraf Taraflar sekmesinden eklenir
function openPartiesButton() {
  return markLocal(el('button.btn.sm', { type: 'button', dataset: { field: 'forces.openParties' }, onclick: () => store.emit('openLeftTab', 'profiles') },
    t('Taraflar sekmesini aç', 'Open the Parties tab')));
}

// ---------------------------------------------------------------- savas durumu (SPEC-v6 4)

function ammoOf(item) {
  const n = Number(item.ammo);
  return item.ammo === undefined || item.ammo === null || !Number.isFinite(n) ? 100 : Math.min(100, Math.max(0, Math.round(n)));
}

function fortRow(item, h) {
  const b = balanceOf();
  const options = [
    { value: '', label: t('Yok', 'None') },
    { value: 'trench', label: t('Siper ({pct})', 'Trench ({pct})', { pct: pctText(Math.round(b.trench * 100)) }) },
    { value: 'network', label: t('Savunma ağı ({pct})', 'Defense network ({pct})', { pct: pctText(Math.round(b.network * 100)) }) },
  ];
  const sel = h.selectControl('fort', options, item.fort === 'trench' || item.fort === 'network' ? item.fort : '',
    (val) => h.sendItem(item.id, { fort: val }));
  return withHint(h.fieldRow(t('Tahkimat', 'Fortification'), sel), 'fort', t('Tahkimat', 'Fortification'), fortHint(), 'war-fort-hint');
}

// Aciklama metni denetimlerin arasinda paragraf olarak durmaz: etiketin yaninda "?" (SPEC-v10 1, asama 2 duzeltme G2-3).
// Doner: [satir, ipucu kutusu]. Ipucu sunucuya yazmaz, baglanti yokken de acik (markLocal)
function withHint(row, key, about, text, boxClass = '') {
  const hint = helpHint(`forces:${key}`, about, text, { boxClass });
  markLocal(hint.button);
  const lab = row.querySelector('.insp-label, .war-range-label');
  if (lab) lab.append(hint.button);
  else row.append(hint.button);
  return [row, hint.box];
}

// Tahkimat ile catisma durusu ayri seylerdir ve carpilir (v6-arayuz bulgu 7): tahkimat ikonda kalir, durus her catismada secilir
export function fortHint() {
  const dugIn = label(POSTURES.find((p) => p.key === 'dug_in')) || t('Mevzide', 'Dug in');
  return t('Tahkimat ikonun kalıcı korumasıdır, gelen ateşi azaltır. Çatışma penceresindeki "{posture}" duruşundan ayrıdır; ikisi birlikte işler.',
    'Fortification is the icon\'s lasting protection and reduces incoming fire. It is separate from the "{posture}" posture in the battle window; the two stack.',
    { posture: dugIn });
}

function ammoRow(item, h) {
  const field = 'ammo';
  const text = t('Cephane', 'Ammunition');
  const value = ammoOf(item);
  const commit = (n) => h.sendItem(item.id, { ammo: Math.round(n) });
  const slider = el('input.insp-range', {
    type: 'range', min: '0', max: '100', step: '1', tabIndex: -1, dataset: { field }, 'aria-label': text,
    oninput: () => { box.value = slider.value; },
    onchange: () => commit(Number(slider.value)),
  });
  slider.value = String(value);
  const box = numberBox(slider, { field, text: t('Cephane yüzdesi', 'Ammunition percent'), step: 1, onLive: () => {}, onCommit: commit });
  return withHint(el('div.war-range', {}, el('span.war-range-label', {}, text), slider, box), 'ammo', text, ammoHint(), 'war-ammo-hint');
}

// Sarsilmis birligin etkisi ve nasil toparlandigi (SPEC-v8 2)
export function shakenHint() {
  // Gece dogrulamasi O-1 karari: uzaktan vurus sarsilmisligi degistirmez
  return t('Sarsılmış birliğin ateşi %10 azdır. Tarafının dağılmadığı bir çatışmadan sonra toparlanır (uzaktan vuruş saymaz). Hemen toparlamak için işareti kaldırın.',
    'A shaken unit fires 10% less. It recovers after a battle in which its side does not break (strikes do not count). Untick the box to restore it at once.');
}

// Cephane catisma icinde dusmez (SPEC-v6 2): ates catisma basindaki degerle olculur, harcanan sonuc uygulaninca yazilir
export function ammoHint() {
  return t('Çatışmada ateş, çatışma başındaki cephaneyle hesaplanır (%30 altında zayıflar, cephane bitince füze, mermi ve uçak kullanan birlik ateş etmez). Harcanan cephane sonuç uygulanınca düşülür ve sonraki çatışmayı etkiler.',
    'In a battle, fire is worked out from the ammunition at the start (below 30% it weakens; with none left, units using missiles, shells or aircraft cannot fire). Ammunition spent is deducted when the result is applied and affects the next battle.');
}

async function resupply(item) {
  const res = await guard(op('item:resupply', { ids: [item.id] }));
  if (res === undefined) return;
  // yanit: { count: ikmal alan, blocked: hatti kesik, full: zaten tam }
  const r = res || {};
  if (Number(r.count) > 0) toast(t('İkmal yapıldı: cephane %100', 'Resupplied: ammunition at 100%'), 'ok');
  else if (Number(r.outside) > 0) toast(t('İkmal yapılamadı: ikon bir ikmal birliğinin kapsamında değil.', 'Could not resupply: the icon is outside the reach of a logistics unit.'), 'error'); // SPEC-v8 8
  else if (Number(r.blocked) > 0) toast(t('İkmal yapılamadı: ikmal hattı kesik.', 'Could not resupply: the supply line is cut.'), 'error');
  else toast(t('Cephane zaten tam.', 'Ammunition is already full.'), 'info');
}

function veterancyRow(item, h) {
  const level = Math.min(VETERANCY_MAX, Math.max(0, Math.round(Number(item.veterancy) || 0)));
  const options = VETERANCY_LEVELS.map((x) => ({ value: String(x.key), label: label(x) }));
  const sel = h.selectControl('veterancy', options, String(level), (val) => h.sendItem(item.id, { veterancy: Number(val) }));
  const battles = Math.max(0, Math.round(Number(item.battles) || 0));
  return withHint(h.fieldRow(t('Deneyim', 'Experience'), sel), 'exp', t('Deneyim', 'Experience'), battles
    ? t('{n} çatışmadan sağ çıktı; her 2 çatışmada deneyim bir kademe artar.', battles === 1
      ? 'Survived 1 battle; experience goes up one level every 2 battles.' : 'Survived {n} battles; experience goes up one level every 2 battles.', { n: battles })
    : t('Ateş edip sağ çıktığı her 2 çatışmada deneyim bir kademe artar.', 'Experience goes up one level for every 2 battles it fires in and survives.'));
}

// Onarilabilir araclar ve (SPEC-v9 1.4) iyilesen yaralilar tek blokta: iki liste, dugmeler yan yana. Ikisi de yoksa null
function repairBlock(item) {
  const fix = repairList(item);
  const heal = recoveringList(item);
  if (!fix && !heal) return null;
  return el('div.war-repairs', {},
    fix ? fix.list : null,
    heal ? heal.list : null,
    el('div.insp-row-btns', {}, fix ? fix.button : null, heal ? heal.button : null));
}

// Satirlarin listesi; tarihi gelmemis satirin yaninda hazir olma tarihi (onarim ve yaralilar ayni kural: repairReady)
function waitingList(title, list, days, today) {
  return [
    el('div.war-sub', {}, title),
    el('ul.war-forces-ro', {}, ...list.map((x) => {
      const u = unitTypeById(x.typeId);
      const waiting = !repairReady(x, days, today);
      return el('li', {},
        el('span.war-forces-count', {}, fmtNum(x.count)),
        el('span.war-forces-name', {}, u ? unitTypeName(u) : t('(silinmiş tür)', '(deleted type)')),
        el('span.war-forces-cat', {}, u ? categoryLabel(u.category) : ''),
        waiting ? el('span.war-forces-cat', {}, t('hazır: {d}', 'ready: {d}', { d: fmtGameDate(x.readyOn) })) : null);
    })),
  ];
}

// SPEC-v9 1.4: iyilesen yaralilar. Dugme onarim dugmesinin yaninda, yalniz hazir yaralilari sayar; hicbiri hazir degilse kapali ve
// ipucu donus tarihini soyler. Baglanti yokken kapali (markWrite)
function recoveringList(item) {
  const list = (Array.isArray(item.recovering) ? item.recovering : []).filter((x) => x && Number(x.count) > 0);
  if (!list.length) return null;
  const today = gameDateOf();
  const days = balanceOf().repairDays;
  const total = list.filter((x) => repairReady(x, days, today)).reduce((sum, x) => sum + Math.round(Number(x.count) || 0), 0);
  const first = list.filter((x) => !repairReady(x, days, today)).map((x) => x.readyOn).sort()[0];
  const done = (res) => {
    if (res === undefined) return;
    const r = res || {};
    const n = Number(r.count) || 0;
    toast(t('{n} yaralı birliğe döndü', n === 1 ? '1 wounded soldier returned to the unit' : '{n} wounded returned to the unit', { n: fmtNum(n) }), 'ok');
    if (Number(r.waiting) > 0 || Number(r.left) > 0) toast(t(r.warning || '', r.warningEn || ''), 'info');
  };
  const button = markWrite(el('button.btn.sm', {
    type: 'button',
    disabled: !total,
    title: !total && first ? t('Yaralılar {d} tarihinde döner', 'The wounded return on {d}', { d: fmtGameDate(first) }) : undefined,
    onclick: async () => done(await guard(op('item:recover', { id: item.id }))),
  }, t('Yaralılar döner ({n})', 'Wounded return ({n})', { n: fmtNum(total) })));
  return { list: waitingList(t('İyileşen yaralılar', 'Recovering wounded'), list, days, today), button };
}

function repairList(item) {
  const list = (Array.isArray(item.repairs) ? item.repairs : []).filter((x) => x && Number(x.count) > 0);
  if (!list.length) return null;
  const today = gameDateOf();
  const days = balanceOf().repairDays;
  const ready = list.filter((x) => repairReady(x, days, today));
  const total = ready.reduce((sum, x) => sum + Math.round(Number(x.count) || 0), 0);
  const first = list.filter((x) => !repairReady(x, days, today)).map((x) => x.readyOn).sort()[0];
  const done = (res) => {
    if (res === undefined) return;
    const r = res || {};
    const n = Number(r.count) || 0;
    toast(t('{n} araç onarıldı ve birliğe döndü', n === 1 ? '1 vehicle repaired and back in the unit' : '{n} vehicles repaired and back in the unit', { n: fmtNum(n) }), 'ok');
    if (Number(r.waiting) > 0 || Number(r.left) > 0) toast(t(r.warning || '', r.warningEn || ''), 'info');
  };
  const button = el('button.btn.sm', {
    type: 'button',
    disabled: !total,
    title: !total && first ? t('Onarım {d} tarihinde biter', 'Repairs finish on {d}', { d: fmtGameDate(first) }) : undefined,
    onclick: async () => done(await guard(op('item:repair', { id: item.id }))),
  }, t('{n} aracı onar', total === 1 ? 'Repair 1 vehicle' : 'Repair {n} vehicles', { n: fmtNum(total) }));
  return { list: waitingList(t('Onarılabilir araçlar', 'Repairable vehicles'), list, days, today), button };
}

// Kimlik listesinin adlari (gruplar once, "(grup)" ekiyle); bilinmeyen kimlik atlanir
function intelIdNames({ profiles = [], groups = [] } = {}, { tagGroups = false } = {}) {
  return [
    ...(store.raw.groups || []).filter((g) => groups.includes(g.id))
      .map((g) => (tagGroups ? t('{name} (grup)', '{name} (group)', { name: pick(g, 'name') }) : pick(g, 'name'))),
    ...(store.raw.profiles || []).filter((p) => profiles.includes(p.id)).map((p) => pick(p, 'displayName') || p.username || ''),
  ].filter(Boolean);
}

// SPEC-v11 karar 7 (IST-7): istihbarat acilisini geri alir. SPEC-v12 (M-8 C kenari): geri alinan taraf ozel gorunurlukten
// de cikar; onay kimin ikonu artik goremeyecegini adiyla yazar (shared/intel.js concealEffect)
async function concealIntel(item) {
  const effect = concealEffect(item);
  const lose = intelIdNames(effect.lose, { tagGroups: true });
  // v19: ikonu kaybeden taraf varsa ve oge noktaysa "Son bilinen konumu birak" secenegi (varsayilan isaretsiz)
  const ok = await confirmConceal(concealConfirmText({ name: itemTitle(item), lose, stays: effect.stays }),
    { offer: offersLastSeen(item, effect, lose.length) });
  if (!ok) return;
  // Kutu bossa istek bugunkuyle birebir ayni (eski sunucu da anlar); isaretliyse lastSeen: true eklenir
  await guard(ok.lastSeen === true ? op('intel:conceal', { itemId: item.id, lastSeen: true }) : op('intel:conceal', { itemId: item.id }),
    t('İstihbarat açılışı geri alındı', 'The intelligence reveal was undone'));
}

// Acilis ozeti: kime acik, aciklama gidiyor mu (SPEC-v11 karar 7), gizli liste uyarisi (IST-13) ve geri alma dugmesi (IST-7)
function intelNote(item) {
  const intel = item.intel || {};
  const groups = Array.isArray(intel.groups) ? intel.groups : [];
  const profiles = Array.isArray(intel.profiles) ? intel.profiles : [];
  const n = profiles.length + groups.length;
  if (!n) return null;
  const names = intelIdNames({ profiles, groups });
  // SPEC-v12 3.4: aciklamayi goren kimlikler taraf basina (eski kayit: tek bayrak, shared/visibility.js intelNotesOf)
  const notes = intelNotesOf(item);
  const seeing = notes.profiles.length + notes.groups.length;
  const state = !seeing ? 'none' : seeing >= n ? 'all' : 'some';
  return el('div.war-intel-open', {},
    el('div.insp-muted', {}, t('İstihbaratla açıldı: {n} giriş ya da grup tahmini sayıları görüyor.',
      n === 1 ? 'Revealed by intelligence: 1 sign-in or group sees estimated counts.' : 'Revealed by intelligence: {n} sign-ins or groups see estimated counts.', { n })),
    names.length ? el('div.insp-muted', {}, names.join(', ')) : null,
    el('div.insp-muted', {}, notesSummaryText({ state, names: intelIdNames(notes) })),
    item.forcesHidden ? el('div.insp-note', {}, t('Birlik listesi gizli: ikonu zaten gören girişler birlikleri görmez, istihbaratla açılan girişler tahmini sayıları görür.',
      'The unit list is hidden: sign-ins that already see the icon do not see the units, while sign-ins it was revealed to by intelligence see estimated counts.')) : null,
    el('div.insp-row-btns', {}, markWrite(el('button.btn.sm', { type: 'button', onclick: () => concealIntel(item) },
      t('İstihbarat açılışını geri al', 'Undo the intelligence reveal')))));
}

// SPEC-v44 1.5: kusatmada gecen gun, moral ve teslim isareti. Hic gun gecmediyse ya da denge kapaliysa satir yok
function siegeRow(item) {
  const s = siegeState(item, balanceOf().siegeDrain);
  if (!s) return null;
  return el('div.war-worn', { dataset: { field: 'siege' } },
    el('div.wi-tired', {}, el('span', {}, t('Moral', 'Morale')),
      el('span.wi-bar', { 'aria-hidden': 'true' }, el('i', { style: { width: `${s.morale}%` } })), el('b', {}, t('%{n}', '{n}%', { n: s.morale }))),
    el('div.insp-muted', {}, t('{n} gündür ikmalsiz: cephanesi ve morali tarihle erir.', s.days === 1 ? 'Without supply for 1 day: its ammunition and morale wear down with the date.'
      : 'Without supply for {n} days: its ammunition and morale wear down with the date.', { n: fmtNum(s.days) })));
}

function stateBlock(item, h) {
  const ammo = ammoOf(item);
  const resupplyBtn = el('button.btn.sm', {
    type: 'button', disabled: ammo >= 100 || !!item.cutOff,
    title: item.cutOff ? t('İkmal hattı kesik birlik ikmal alamaz', 'A unit with a cut supply line cannot be resupplied')
      : ammo >= 100 ? t('Cephane zaten tam', 'Ammunition is already full') : undefined,
    onclick: () => resupply(item),
  }, t('İkmal et', 'Resupply'));
  return el('div.insp-group.war-state', {},
    ...fortRow(item, h),
    ...ammoRow(item, h),
    el('div.insp-row-btns', {}, resupplyBtn),
    h.checkControl('cutOff', item.cutOff, t('İkmal hattı kesik (ateş gücü ve moral düşer)', 'Supply line cut (firepower and morale drop)'),
      (val) => h.sendItem(item.id, { cutOff: val })),
    siegeRow(item),
    // SPEC-v8 2: sarsilma; sonuc uygulaninca yazilir, Kriz Masasi elle de koyup kaldirabilir. Delegeye gitmez
    h.checkControl('shaken', item.shaken, t('Sarsılmış (son çatışmada çekildi)', 'Shaken (withdrew in the last battle)'),
      (val) => h.sendItem(item.id, { shaken: val })),
    item.shaken ? el('div.insp-muted.war-shaken-hint', {}, shakenHint()) : null,
    ...veterancyRow(item, h),
    repairBlock(item),
    intelNote(item),
    lastSeenNote(item));
}

// v19 son bilinen konum: bu ikondan kalan isaretler (Kriz Masasi). Haritada isaret canli ikonun altinda kalabilir; kaldirma
// buradan ve Savas sekmesinin Istihbarat bolumunden yapilir.
function lastSeenNote(item) {
  const marks = (Array.isArray(store.raw.lastSeen) ? store.raw.lastSeen : []).filter((m) => m && m.itemId === item.id);
  if (!marks.length) return null;
  return el('div.war-intel-open.war-lastseen-note', {},
    el('div.insp-muted', {}, t('Bu ikondan {n} son bilinen konum işareti kaldı.', marks.length === 1 ? '1 last known position mark is left from this icon.' : '{n} last known position marks are left from this icon.', { n: marks.length })),
    ...marks.map((m) => el('div.insp-muted', {}, [ownerNames(m).join(', '), seenText(m)].filter(Boolean).join(' · '))),
    el('div.insp-row-btns', {}, markWrite(el('button.btn.sm', { type: 'button', onclick: () => removeMarks(marks.map((m) => m.id)) },
      marks.length === 1 ? t('İşareti kaldır', 'Remove the mark') : t('İşaretleri kaldır', 'Remove the marks')))));
}

// SPEC-v10 BM-9, v24: ozet seridi dort sayidir (birim, deger, menzil, cephane) ve ikonun hemen altinda durur; taraf adi
// panel basligindaki rozette. Yeni veri yok, forceStats ve ikonun kendi alanlari.
function unitKinds(lines) {
  return new Set(lines.filter((x) => x && Number(x.count) > 0).map((x) => x.typeId)).size;
}

// SPEC-v46 1: aylik gider ve odeyen ulke. Yalniz masa; hesap (bag motoru) tembel iner, gelince yerine cizilir
let COST = null;
export const costNow = () => COST;
export const costModule = async () => {
  if (!COST) { const m = await import('../army-cost.js'); await m.ready; COST = m; }
  return COST;
};
function costSlot(tag, build) {
  if (COST) return build(COST);
  const slot = el(tag);
  costModule().then((m) => { const node = build(m); if (node) slot.replaceWith(node); else slot.remove(); }).catch((e) => console.error('[gider] yuklenemedi', e));
  return slot;
}
export const payerRow = (item) => costSlot('div', (m) => m.payerLine(item));

// Seritte milyonu asan sayi kisa yazilir ("1,2 Mn"); tamami ipucunda
const short = (n) => (n >= 1e6 ? new Intl.NumberFormat(t('tr-TR', 'en-GB'), { notation: 'compact', maximumFractionDigits: 1 }).format(n) : fmtNum(n));
function forceStrip(item) {
  const stats = forceStats(item);
  const cell = (value, text, title) => el('div', { title }, el('dt', {}, text), el('dd', {}, value));
  return el('dl.war-force-strip.insp-stats', {},
    cell(short(stats.count), t('birim', stats.count === 1 ? 'troop' : 'troops'), t('Birim sayısı: {n}', 'Number of troops: {n}', { n: fmtNum(stats.count) })),
    cell(short(stats.value), t('değer', 'value'), t('Toplam savaş değeri: {v}', 'Total combat value: {v}', { v: fmtNum(stats.value, 1) })),
    cell(stats.maxKm ? fmtKm(stats.maxKm) : '-', t('menzil', 'range'), t('En uzun menzil', 'Longest range')),
    cell(t('%{n}', '{n}%', { n: ammoOf(item) }), t('cephane', 'ammo'), t('Cephane', 'Ammunition')),
    costSlot('div', (m) => { const c = m.costCell(item); const node = cell(c.value, t('aylık gider', 'monthly cost'), c.title); node.dataset.field = 'cost'; return node; }));
}

function stripOf(item) {
  return Array.isArray(item.forces) && item.forces.length ? forceStrip(item) : null;
}

// SPEC-v47 C1: direnci biten birligin isareti ve "Teslim al"
const yieldRow = (item, days) => el('div.war-yield', { dataset: { field: 'yield' } },
  el('span', {}, t('Teslim olabilir: {n} gündür ikmalsiz', days === 1 ? 'May surrender: without supply for 1 day' : 'May surrender: without supply for {n} days', { n: fmtNum(days) })),
  factionById(item.factionId) ? markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'yield.take' }, onclick: () => bring(() => import('../prisoners-ui.js')).then((m) => m.surrenderDialog(item.id), () => {}) }, t('Teslim al', 'Accept surrender'))) : null);

// Denetcinin ustundeki dort sayi ve (SPEC-v25 7.3) altinda tek satir birlik eylemi: yalniz Kriz Masasi, yalniz birligi olan isaret
// (delege icin null)
export function forceStatsBar(model) {
  const item = model && model.item;
  if (!item || item.type !== 'marker' || !model.fullAdmin) return null;
  const strip = stripOf(item);
  if (!strip) return null;
  const acts = unitActionGroups({ ids: [item.id], items: [item], place: 'single' });
  const nodes = [...acts.primary, ...acts.secondary];
  const siege = siegeState(item, balanceOf().siegeDrain); // SPEC-v44 1.5: kart kapaliyken de gorunur
  return el('div.zm-unit-head', {}, strip, payerRow(item), unitNote(item),
    siege && siege.surrender ? yieldRow(item, siege.days) : null,
    nodes.length ? el('div.zm-unit-row', { role: 'group', 'aria-label': t('Birlik eylemleri', 'Unit actions') }, ...nodes) : null);
}

function adminBody(model, h) {
  const item = model.item;
  const id = item.id;
  const factions = factionList();
  const types = unitTypeList();
  const lines = Array.isArray(item.forces) ? item.forces : [];
  const rows = [];

  if (types.length) {
    rows.push(el('div.war-force-list', {},
      ...lines.flatMap((line, i) => [lineRow(id, line, i, types, h), wingBlock(id, line, i, h)]),
      el('div.war-force-add', {}, addLine(id, types, lines.length, h),
        lines.length ? el('button.btn.sm', {
          type: 'button', disabled: !canFight(item),
          title: canFight(item) ? undefined : t('Önce bir taraf seçin', 'Pick a party first'),
          onclick: () => openBattleDialog({ itemId: id }),
        }, t('Çatışma başlat…', 'Start a battle…')) : null)));
  } else {
    rows.push(el('div.insp-muted', {}, t('Komitede birlik türü yok. Katalogdan seçin ya da Savaş sekmesinde kendiniz oluşturun.', 'The committee has no unit types. Pick one from the catalog or create your own in the War tab.')));
  }
  // SPEC-v37 2.7: taraf "Ad ve gorunum" kartinin Gorunum satirinda secilir; burada yalniz yazi (iki yerde ayni secim olmaz)
  if (factions.length) {
    const f = item.factionId ? factionById(item.factionId) : null;
    rows.push(h.readRow(t('Taraf', 'Party'), f ? factionName(f) : t('Taraf seçilmedi', 'No party')));
    rows.push(el('div.insp-muted', {}, t('Tarafı aşağıdaki "Ad ve görünüm" bölümünden değiştirirsiniz.', 'Change the party in the "Name and appearance" section below.')));
  } else {
    rows.push(el('div.insp-muted', {}, t('Ordusu olan taraf yok. Taraflar sekmesinden ekleyin.', 'No party has an army yet. Add one in the Parties tab.')));
  }
  if (!factions.length) rows.push(el('div.insp-row-btns', {}, openPartiesButton()));
  if (!types.length) {
    rows.push(el('div.insp-row-btns', {}, catalogButton(id, h), openWarButton(t('Savaş sekmesini aç', 'Open the War tab'))));
  }
  // birligin hepsi yok olmus ama onarilabilir araci kalmis: onarim yine yapilabilir
  if (!lines.length && repairBlock(item)) rows.push(repairBlock(item));
  return rows;
}

// SPEC-v25 5.3b: liste gizliyken kesin sayiyi yine goren kimlikler (yalniz kendi tarafi; komutanlik ve bolme pencereleri yazar)
function forcesForRow(item, h) {
  const f = item.forcesHidden && item.forcesFor;
  const profiles = f && Array.isArray(f.profiles) ? f.profiles : [];
  const groups = f && Array.isArray(f.groups) ? f.groups : [];
  if (!profiles.length && !groups.length) return null;
  return el('div.war-forces-for', {},
    el('span', {}, t('Kendi tarafı güç sayılarını görüyor', 'Own side sees the strength')),
    el('div.insp-muted', {}, intelIdNames({ profiles, groups }, { tagGroups: true }).join(', ')),
    el('div.insp-row-btns', {}, markWrite(el('button.btn.sm', {
      type: 'button', dataset: { field: 'forcesFor.remove' },
      title: t('Kendi tarafı güç sayılarını artık görmesin', 'Own side no longer sees the strength'),
      onclick: () => h.sendItem(item.id, { forcesFor: null }),
    }, t('Kaldır', 'Remove')))));
}

const waits = (rows, tr, en) => { const n = (Array.isArray(rows) ? rows : []).reduce((sum, x) => sum + (Number(x && x.count) || 0), 0); return n ? t(tr, en, { n: fmtNum(n) }) : ''; };

// "Savas durumu" bolumu (v24: birliklerden ayri, kapali gelen kart): tahkimat, cephane, ikmal, sarsilma, deneyim, onarim
export function forcesStateSection(model, h) {
  const item = model.item;
  if (!item || item.type !== 'marker' || !model.fullAdmin) return null;
  const id = item.id;
  const lines = Array.isArray(item.forces) ? item.forces : [];
  if (!lines.length) return null;
  const stats = forceStats(item);
  const rows = [];
  // toplam deger ve en uzun menzil ustteki dort sayida (SPEC-v10 BM-9); burada yalniz ates etmeyen alanlar
  const areas = [
    // SPEC-v8 2. asama: karargahin menzili ates menzili degil komuta alanidir
    stats.commandKm ? h.readRow(t('Komuta alanı', 'Command area'), fmtKm(stats.commandKm)) : null, // EN terim tek: harita etiketi (render.js) 'command area' (gece duzeltme D-3)
    stats.supplyKm ? h.readRow(t('İkmal alanı', 'Supply area'), fmtKm(stats.supplyKm)) : null, // SPEC-v8 8
    stats.jamKm ? h.readRow(t('Karıştırma alanı', 'Jamming area'), fmtKm(stats.jamKm)) : null, // SPEC-v9 1.3
  ].filter(Boolean);
  rows.push(stateBlock(item, h));
  if (areas.length) rows.push(el('div.insp-group', {}, ...areas));
  const hideText = t('Birlik listesini delegelerden gizle', 'Hide the unit list from delegates');
  const hideHint = helpHint('forces:hidden', hideText, t('Öğeyi gören delege yalnız ad, tür, sayı ve tahkimatı görür; puan, menzil, cephane ve deneyim gizli kalır.',
    'A delegate who sees the item gets only the name, type, count and fortification; scores, range, ammunition and experience stay hidden.'));
  markLocal(hideHint.button);
  rows.push(el('div.insp-check-row', {}, h.checkControl('forcesHidden', item.forcesHidden, hideText,
    (val) => h.sendItem(id, { forcesHidden: val })), hideHint.button), hideHint.box);
  const own = forcesForRow(item, h);
  if (own) rows.push(own);
  const det = el('details.insp-more.war-state-sec');
  det.open = stateOpen;
  det.addEventListener('toggle', () => { stateOpen = det.open; });
  const fort = item.fort === 'trench' || item.fort === 'network' ? fortText(item.fort) : t('tahkimat yok', 'no fortification');
  // dar satirda once dugmesi olan is gorunur
  const sum = [waits(item.repairs, '{n} araç onarımda', '{n} under repair'), waits(item.recovering, '{n} asker iyileşiyor', '{n} recovering'),
    fort, t('cephane %{n}', 'ammo {n}%', { n: ammoOf(item) }),
    item.cutOff ? t('ikmal kesik', 'supply cut') : '', item.shaken ? t('sarsılmış', 'shaken') : ''].filter(Boolean).join(' · ');
  det.append(
    el('summary.insp-more-sum', {}, svgIcon('sliders', 'insp-sec-ico'), el('span.insp-more-title', {}, t('Savaş durumu', 'Combat status')), el('span.zm-sec-sum', {}, sum)),
    el('div.insp-more-body', {}, ...rows));
  return det;
}

export function forcesSection(model, h) {
  const item = model.item;
  if (item.type !== 'marker') return null;
  if (!model.fullAdmin) return readOnlyList(item, h);
  const lines = Array.isArray(item.forces) ? item.forces.length : 0;
  const kinds = unitKinds(Array.isArray(item.forces) ? item.forces : []);
  const det = el('details.insp-more.war-forces');
  // v24: tarafin ikonu ("Birlik koy") birligi yokken de acik gelir, siradaki is birlik eklemektir
  det.open = openState === null ? lines > 0 || !!item.factionId : openState;
  det.addEventListener('toggle', () => { openState = det.open; });
  // kapali ve acik kartta ayni tek satir ozet: kac tur, kac birim (v24; tur ve birim kendi tekil/cogulunu ayri secer)
  const count = kinds ? forceStats(item).count : 0;
  const stats = { count };
  const sum = kinds
    ? [t('{k} tür', kinds === 1 ? '1 type' : '{k} types', { k: kinds }),
        t('{n} birim', stats.count === 1 ? '1 troop' : '{n} troops', { n: fmtNum(stats.count) })].join(' · ')
    : t('birlik yok', 'no units');
  det.append(
    el('summary.insp-more-sum', { title: kinds ? t('Birlikler ({n} tür)', kinds === 1 ? 'Units (1 type)' : 'Units ({n} types)', { n: kinds }) : undefined },
      svgIcon('shield', 'insp-sec-ico'),
      el('span.insp-more-title', {}, t('Birlikler', 'Units')),
      el('span.zm-sec-sum', {}, sum)),
    el('div.insp-more-body', {}, ...adminBody(model, h)));
  return det;
}
