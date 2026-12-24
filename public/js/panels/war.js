// Sol panel "Savas / War" sekmesi (docs/SPEC-v5.md 5, SPEC-v6 4), yalniz Kriz Masasi: Factionlar + iliskiler + taraflar,
// Kosullar, Istihbarat, Birlik katalogu, Catismalar, Denge ayarlari. Delege gozuyle bakarken sekme yoktur. Ekranda
// "Taraf" (EN Party) yazar, hesap "giriş"tir (v24, docs/tasarim-v24/taraf-tasarim.md 2); kod ve kayit adi faction kalir.
// Renk yalniz renktir (SPEC-v2 B): tarafin rengi iliskiyi anlatmaz, iliski metinle yazilir.
import { store } from '../store.js';
import { op } from '../api.js';
import {
  el, clear, confirmBox, modal, guard, fmtWhen, toast, helpHint as uiHelpHint, emptyState as uiEmptyState,
} from '../ui.js';
import { svgIcon, flyToGeometry, getMap } from '../map.js';
import { itemTitle, fmtKm } from '../render.js';
import { centerLngOf, shiftAt } from '../view-copy.js';
import { setBalanceNamer } from './log.js';
import { relationRow } from './party-relation.js';
import { IMPACT_CHOICES, SIEGE_CHOICES, choiceButtons } from './war-choice.js';
import { cardBadge } from '../idbadge.js';
import { markLocal, isLocalControl, setOfflineDisabled } from '../offline.js';
import { t, label, pick, getLang } from '/shared/i18n.js';
import { LIMITS, PRISONERS_MAX } from '/shared/schema.js';
import { categoryName, copyName, typedTypeName } from '/shared/given-names.js';
import { partyCards, concealAlso } from '/shared/party.js';
import { AIR_WING_MAX_DEFAULT, AIR_WING_MAX_LIMIT } from '/shared/airwing.js';
import {
  UNIT_ATTRS, UNIT_CATEGORIES, UNIT_GROUPS, TARGET_CLASSES, RELATIONS, unitCategory, relationOf, combatValue, defaultScores,
} from '/shared/units.js';
import {
  MISS_REASONS, SKIP_REASONS, SCAN_HOW, normalizeScanPrefs, scanOptionsOf, scanStamp,
  STALE_REASONS, staleReveals, concealEffect, rangeRings, ringNear,
} from '/shared/intel.js';
import {
  BALANCE_DEFAULTS, BALANCE_LIMITS, balanceOf, categoryLabel, deleteReport, factionById, factionList, factionName, fmtNum, fullAdmin,
  openBattleDialog, openReport, openStrikeDialog, strikeKindText, reportStamp, reportSummary, reportTitle, frontTitle, unitTypeById, unitTypeName,
} from '../battle.js';
import { hintOf } from '../shortcuts.js';
import {
  TIMES, WEATHERS, cleanDateInput, conditionsOf, conditionsText, dateCommit, dateErrorText, fmtGameDate, gameDateOf, setConditions,
  setGameDate,
} from '../gamedate.js';
import { tallySection, tallySignature } from './war-tally.js';
import { pocketSig, pocketStrip } from '../pocket.js';
import { freeDialog } from '../prisoners-ui.js';
import { countBox, withEcho } from '../num-echo.js';
import { parseCount, parseNumber, inputText } from '../gov-model.js';
import { markTitle, ownerNames, seenText, removeMarks, flyToMark, offersLastSeen } from '../lastseen.js';

const LS_SECTIONS = 'zorby.warSections';
const LS_SCORE_MEMO = 'zorby.warScoreMemo';
const PAIR_FOLD_FROM = 4; // bu kadar taraftan sonra tarafsiz ciftler kapali katta, tek taraf secilerek durur (SPEC-v46 AR-15)
// Sinirlar semadan (sunucu ayni tabloyla dogrular)
const MAX_FACTIONS = LIMITS.factions;
const MAX_TYPES = LIMITS.unitTypes;
const MAX_RANGE_KM = LIMITS.rangeKm;
// Yeni faction'in ilk rengi (veri, tema degil); sonradan degistirilir

let root = null;
let lastSig = '';
let deferred = false;
let selectOpen = false; // acik liste kutusu yeniden cizimle kapanmasin
let pointerDown = false; // kaydirici surukleniyor
let pairFilter = '';
let neutralOpen = false;
const openCards = new Set();
let armiesOpen = null; // giris ve esir satirlari acik mi (null: kurulumda acik, sonra kapali)
const openParties = new Set(); // taraf secimi acik factionlar
const openPrisoners = new Set(); // esir defteri acik factionlar (SPEC-v8 2. asama)
const scoreDrafts = new Map(); // birlik turu id -> gonderilmeyi bekleyen puanlar
const pending = new Map();
// SPEC-v10 BM-1: sekme acilinca once catismalar ve factionlar; kurulum ve ayar bolumleri kapali gelir. Kayitli tercih
// (zorby.warSections) varsa o kazanir, yalniz ilk acilis degisir
const SECTION_DEFAULTS = { battles: true, factions: true, intel: false, conditions: false, catalog: false, balance: false };
SECTION_DEFAULTS.tally = false; // SPEC-v15 4: Bilanco bolumu kapali gelir (war-tally.js)
// Bolum simgeleri (v24); anahtarlar SECTION_DEFAULTS ile ayni
const SECTION_ICONS = { battles: 'clash', tally: 'table', factions: 'flag', intel: 'radar', conditions: 'sun', catalog: 'box', balance: 'sliders' };
let sections = loadSections();
// Birlik turu id -> gordugu butun kategorilerin son puanlari. Sunucu yalniz etkin kategorinin puanlarini saklar
// (normalizeUnitType); kategori yanlislikla degisip geri alininca eski puanlar buradan doner.
let scoreMemo = loadScoreMemo();
// Son istihbarat taramasi (intel:scan salt okunur): yalniz bu sekmede durur, kimseye gitmez
let scan = null;
let scanning = false;
// Acik "?" ipuclari (SPEC-v10 BM-6): yeniden cizimde acik kalir, yalniz bu tarayicida
const openHints = new Set();

function loadSections() {
  try {
    const v = JSON.parse(localStorage.getItem(LS_SECTIONS) || 'null');
    if (v && typeof v === 'object') {
      const out = {};
      for (const [k, def] of Object.entries(SECTION_DEFAULTS)) out[k] = typeof v[k] === 'boolean' ? v[k] : def;
      return out;
    }
  } catch { /* yerel depo kapali */ }
  return { ...SECTION_DEFAULTS };
}

function saveSections() {
  try { localStorage.setItem(LS_SECTIONS, JSON.stringify(sections)); } catch { /* yerel depo kapali */ }
}

function loadScoreMemo() {
  try {
    const v = JSON.parse(localStorage.getItem(LS_SCORE_MEMO) || 'null');
    if (v && typeof v === 'object') return v;
  } catch { /* yerel depo kapali */ }
  return {};
}

function rememberScores(id, scores) {
  const all = { ...(scoreMemo[id] || {}), ...scores };
  scoreMemo = { ...scoreMemo, [id]: all };
  try { localStorage.setItem(LS_SCORE_MEMO, JSON.stringify(scoreMemo)); } catch { /* yerel depo kapali */ }
  return all;
}

function schedule(key, fn, ms = 500) {
  const p = pending.get(key);
  if (p) clearTimeout(p.timer);
  pending.set(key, { fn, timer: setTimeout(() => { pending.delete(key); fn(); }, ms) });
}

function flush(key) {
  const p = pending.get(key);
  if (!p) return;
  clearTimeout(p.timer);
  pending.delete(key);
  p.fn();
}

// ---------------------------------------------------------------- kullanim sayilari

function usage() {
  const factions = new Map();
  const types = new Map();
  for (const it of store.raw.items || []) {
    if (it.factionId) factions.set(it.factionId, (factions.get(it.factionId) || 0) + 1);
    for (const id of new Set((it.forces || []).map((x) => x.typeId))) types.set(id, (types.get(id) || 0) + 1);
  }
  return { factions, types };
}

function signature(use) {
  const settings = (store.raw.session && store.raw.session.settings) || {};
  // Tarama sonucu: listelenen ikonlarin adi ve acilis durumu, sonucun eskiyip eskimedigi (IST-12) ve tarama secenekleri
  let scanned = null;
  if (scan) {
    const byId = new Map((store.raw.items || []).map((it) => [it.id, it]));
    const rep = scan.report;
    const ids = new Set(scan.list.map((x) => x.itemId));
    for (const x of rep ? [...rep.misses, ...rep.skipped] : []) ids.add(x.itemId);
    // SPEC-v12 3.6: "Acik ama artik gorulmuyor" listesi rapordaki her ikona degil, acilmis her ikona bakar
    for (const it of store.raw.items || []) if (it.intel) ids.add(it.id);
    scanned = [scanIsStale(), [...ids].map((id) => {
      const it = byId.get(id);
      return it ? [it.id, it.title, it.titleEn, it.intel || null, it.intelNotes === false ? 0 : 1, it.intelNotesFor || null, it.visibility || null] : null;
    })];
  }
  return JSON.stringify([
    store.raw.factions, store.raw.relations, store.raw.unitTypes,
    (store.raw.battles || []).map((b) => [b.id, b.applied, !!b.total]),
    [...use.factions], [...use.types],
    balanceOf(), settings.gameDate || '', settings.conditions || null,
    store.raw.profiles.map((p) => [p.id, p.displayName, p.displayNameEn, p.username, p.role]),
    store.raw.groups.map((g) => [g.id, g.name, g.nameEn]),
    scanned, scanning,
    // v19 son bilinen konum isaretleri (liste Istihbarat bolumunde)
    (store.raw.lastSeen || []).map((m) => [m.id, m.for, m.factionId || '', m.at, m.view && m.view.title, m.view && m.view.titleEn]),
    pocketSig(), // SPEC-v46 O11
    tallySignature(), // SPEC-v15 4 bilanco: aralik, tur listesi, damgasiz eski raporlarin ikon taraflari
  ]);
}

// ---------------------------------------------------------------- bolum kabugu

// Bolum basligi (SPEC-v10 BM-6, BM-7): baslik, sayi rozeti, "?" ipucu, eylem; kapaliyken ikinci satirda tek satir ozet.
// Ipucu metni basligin icinde durur: bolum kapaliyken de acilabilir
function sectionBox(key, { title, count = null, action = null, sum = '', help = '' }, ...body) {
  const det = el('details.war-sec');
  det.open = sections[key];
  det.dataset.sec = key;
  det.addEventListener('toggle', () => { sections = { ...sections, [key]: det.open }; saveSections(); });
  // ipucu kutusu ozetin icinde: bolum kapaliyken de acilir; aria-hidden ile ozetin adina girmez (asama 2 duzeltme K-3)
  const hint = help ? helpHint(`sec:${key}`, title, help, { inSummary: true }) : null;
  // v24: bolum simgesi (renk bolumun degil, yalin cizgi); sayac sifirken cizilmez (yonler.md 3.3)
  det.append(
    el('summary.war-sec-head', {},
      SECTION_ICONS[key] ? svgIcon(SECTION_ICONS[key], 'war-sec-ico') : null,
      el('span.war-sec-title', { role: 'heading', 'aria-level': '4' }, title),
      count ? el('span.colors-count', {}, String(count)) : null,
      hint ? hint.button : null,
      action ? el('span.war-sec-action', { onclick: (e) => e.preventDefault() }, action) : null,
      sum ? el('span.war-sec-sum.zm-sec-sum', {}, sum) : null,
      hint ? hint.box : null),
    el('div.war-sec-body', {}, ...body));
  return det;
}

// "?" ipucu dugmesi ve acilan kisa metin (SPEC-v10 BM-6, BM-2): ortak kalip ui.js helpHint (.zm-help/.zm-hint); acik
// ipuclari bu panelin kumesinde (openHints) kalir. Sunucuya yazmaz: baglanti yokken de acik kalir (markLocal)
function helpHint(key, about, text, opts = {}) {
  const hint = uiHelpHint(key, about, text, { open: openHints, buttonClass: 'war-help', boxClass: 'war-hint', ...opts });
  markLocal(hint.button);
  return hint;
}

// Ortak bos durum (SPEC-v10 BM-17): ui.js emptyState, panellerle ayni yatay kalip; .war-empty bolum ici bosluk icin
function emptyState(icon, title, text, action = null) {
  return uiEmptyState(svgIcon(icon), title, text, action, 'war-empty');
}

// ---------------------------------------------------------------- factionlar

// SPEC-v36 6.6: taraf ekleme, ad, renk ve silme yalniz Taraflar sekmesinde (taraf kartlari). Savas sekmesindeki dugme oraya
// goturur ve Taraflar'daki ayni "Taraf ekle" penceresini acar; ikinci bir form yok
export async function addFaction() {
  const list = store.raw.factions || [];
  if (list.length >= MAX_FACTIONS) {
    toast(t('En fazla {n} tarafın ordusu olabilir.', 'At most {n} parties can have an army.', { n: MAX_FACTIONS }), 'error');
    return;
  }
  store.emit('openLeftTab', 'profiles');
  const { openPartyDialog } = await import('./party-dialog.js');
  await openPartyDialog();
}

// Savas sekmesinden Taraflar sekmesine (ad, renk, girisler, silme orada). Odak gizlenen Savas bolmesinde kalip belgenin
// kokune dusmesin (2B inceleme): Taraflar'daki "Taraf ekle" dugmesine, o yoksa Taraflar sekme dugmesine gider
export function partiesFocusTarget(doc = document) {
  const shown = (n) => !!n && !n.disabled && !(n.closest && n.closest('[hidden]'));
  const pane = doc.getElementById('panel-profiles');
  const add = pane && (pane.querySelector('[data-field="act.addProfile"]') || pane.querySelector('[data-field="act.addFirst"]'));
  if (shown(add)) return add;
  const tabs = doc.getElementById('left-tabs');
  const tab = tabs && tabs.querySelector('[data-tab="profiles"]');
  return shown(tab) ? tab : null;
}

function toPartiesTab() {
  store.emit('openLeftTab', 'profiles');
  // Taraflar bolmesi sekme olayinda cizilir; bir sonraki adimda odak verilir
  setTimeout(() => {
    const to = partiesFocusTarget();
    if (to) { try { to.focus({ preventScroll: false }); } catch { /* odak verilemedi */ } }
  }, 0);
}

function updateFaction(id, patch) {
  return guard(op('faction:update', { id, patch }));
}

// Ordunun satiri (SPEC-v36 6.6): rozet ve ad yalniz okunur; istihbarat girisleri ve esir defteri burada kalir
function factionRow(f, use, cards) {
  const used = use.factions.get(f.id) || 0;
  return el('div.war-faction-box', {},
    el('div.war-faction', {},
      cardBadge(cards.get(f.id) || { name: factionName(f), color: f.color }),
      el('span.war-faction-name', {}, factionName(f)),
      // SPEC-v10 karar 5: ciplak sayi yerine "3 öge" etiketi
      el('span.war-use', { title: t('Bu tarafa bağlı öğe sayısı', 'Items linked to this party') },
        t('{n} öğe', used === 1 ? '1 item' : '{n} items', { n: used }))),
    // iki alt satir ozeti tek satirda yan yana; acilan alan satirin tamamini alir (war.css)
    el('div.war-faction-meta', {}, partiesBlock(f), prisonersBlock(f)));
}

// ---------------------------------------------------------------- esir defteri (SPEC-v8 2. asama)
// Faction'in elindeki, baska faction'lara ait esirler (faction.held). Sonuc uygulanan catismada kirilan yanin esirleri buraya
// yazilir; Kriz Masasi takas ya da serbest birakmayi sayi kutusuyla yazar. Factionlar delegeye gitmez

export function heldOf(f) {
  return (Array.isArray(f && f.held) ? f.held : []).filter((x) => x && typeof x.factionId === 'string' && Number(x.count) > 0);
}

export function heldTotal(f) {
  return heldOf(f).reduce((n, x) => n + Math.round(Number(x.count) || 0), 0);
}

function setPrisoners(holder, owner, count) {
  return guard(op('faction:prisoners', { id: holder.id, factionId: owner.id, count }));
}

export function prisonersEmptyText() {
  return t('Bu tarafın elinde esir yok. Sonucu uygulanan çatışmada kırılan yanın esirleri buraya yazılır; tarafı seçilmemiş ikonların esirleri haber bülteninde sayılır ama deftere yazılmaz.',
    'This party holds no prisoners. When a battle result is applied, prisoners from the side that broke are listed here; prisoners from icons without a party are counted in the news bulletin but not listed.');
}

function prisonerCount(holder, owner, value) {
  const field = `fh.${holder.id}.${owner.id}`;
  const box = countBox('input.input.sm.insp-num', {
    min: '0', max: String(PRISONERS_MAX), dataset: { field },
    'aria-label': t('{owner} esiri sayısı', 'Prisoners from {owner}', { owner: factionName(owner) }),
    onchange: () => {
      const n = parseCount(box.value);
      if (!Number.isInteger(n) || n < 0 || n > PRISONERS_MAX) {
        toast(t('Esir sayısı 0 ile {n} arasında tam sayı olmalı.', 'The prisoner count must be a whole number between 0 and {n}.', { n: fmtNum(PRISONERS_MAX) }), 'error');
        box.value = String(value);
        return;
      }
      if (n !== value) setPrisoners(holder, owner, n);
    },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); box.blur(); } },
  });
  box.value = String(value);
  return withEcho(box);
}

function prisonersBlock(f) {
  const rows = heldOf(f).map((x) => ({ owner: factionById(x.factionId), count: Math.round(Number(x.count)) })).filter((x) => x.owner);
  const total = rows.reduce((n, x) => n + x.count, 0);
  const det = el('details.war-parties.war-prisoners');
  det.open = openPrisoners.has(f.id);
  det.addEventListener('toggle', () => { if (det.open) openPrisoners.add(f.id); else openPrisoners.delete(f.id); });
  const body = [];
  if (rows.length) {
    // Dar panelde ad sayi kutusunun yaninda sikismasin: ad ilk satirda, kutu ve dugme altinda (flex-basis %100)
    body.push(...rows.map(({ owner, count }) => el('div.war-pair', { style: { flexWrap: 'wrap' } },
      el('div.war-pair-names', { style: { flexBasis: '100%' } },
        el('span.war-pair-name', {}, el('span.war-dot', { 'aria-hidden': 'true', style: { background: owner.color } }), el('span', {}, factionName(owner)))),
      prisonerCount(f, owner, count),
      el('button.btn.sm', { type: 'button', onclick: () => freeDialog(f, owner, count) }, t('Serbest bırak', 'Release')))));
  } else {
    // Gece dogrulamasi S-3: bulten butun piyade esirlerini sayar, defter yalniz faction'i olan ikonlarinkini yazar
    body.push(el('p.war-note', {}, prisonersEmptyText()));
  }
  // Elle ekleme: listede olmayan oteki factionlar
  const others = factionList().filter((x) => x.id !== f.id && !rows.some((r) => r.owner.id === x.id));
  if (others.length) {
    const pickOwner = el('select.input.sm', { dataset: { field: `fh.${f.id}.new` }, 'aria-label': t('Esirlerin tarafı', 'Party of the prisoners') },
      ...others.map((x) => el('option', { value: x.id }, factionName(x))));
    const count = countBox('input.input.sm.insp-num', {
      min: '1', max: String(PRISONERS_MAX), dataset: { field: `fh.${f.id}.newCount` },
      'aria-label': t('Esir sayısı', 'Prisoner count'),
    });
    count.value = '1';
    const add = () => {
      const owner = factionById(pickOwner.value);
      const n = parseCount(count.value);
      if (!owner) return;
      if (!Number.isInteger(n) || n < 1 || n > PRISONERS_MAX) {
        toast(t('Esir sayısı 1 ile {n} arasında tam sayı olmalı.', 'The prisoner count must be a whole number between 1 and {n}.', { n: fmtNum(PRISONERS_MAX) }), 'error');
        return;
      }
      setPrisoners(f, owner, n);
    };
    body.push(el('div.war-pair', { style: { flexWrap: 'wrap' } }, pickOwner, withEcho(count), el('button.btn.sm', { type: 'button', onclick: add }, t('Ekle', 'Add'))));
  }
  det.append(
    el('summary.war-parties-sum', {}, total
      ? t('Elindeki esirler: {n}', 'Prisoners held: {n}', { n: fmtNum(total) })
      : t('Elindeki esirler: yok', 'Prisoners held: none')),
    el('div.war-parties-body', {}, ...body));
  return det;
}

// ---------------------------------------------------------------- faction taraflari (SPEC-v6 1): istihbarat acma hedefi

function partiesOf(f) {
  const p = (f && f.parties) || {};
  return { profiles: Array.isArray(p.profiles) ? p.profiles : [], groups: Array.isArray(p.groups) ? p.groups : [] };
}

function profileLabel(p) {
  return pick(p, 'displayName') || p.username || t('(adsız giriş)', '(unnamed sign-in)');
}

function groupLabel(g) {
  return pick(g, 'name') || t('(adsız grup)', '(unnamed group)');
}

function partyProfiles() {
  return store.raw.profiles.filter((p) => p.role !== 'admin')
    .sort((a, b) => profileLabel(a).localeCompare(profileLabel(b), t('tr', 'en')));
}

function partyGroups() {
  return [...store.raw.groups].sort((a, b) => groupLabel(a).localeCompare(groupLabel(b), t('tr', 'en')));
}

function partiesSummary(f) {
  const cur = partiesOf(f);
  const names = [
    ...store.raw.groups.filter((g) => cur.groups.includes(g.id)).map(groupLabel),
    ...store.raw.profiles.filter((p) => cur.profiles.includes(p.id)).map(profileLabel),
  ];
  if (!names.length) return t('Girişler: seçilmedi', 'Sign-ins: none selected');
  const shown = names.slice(0, 3).join(', ');
  return names.length > 3
    ? t('Girişler: {list} ve {n} daha', 'Sign-ins: {list} and {n} more', { list: shown, n: names.length - 3 })
    : t('Girişler: {list}', 'Sign-ins: {list}', { list: shown });
}

function toggleParty(fid, kind, id, on) {
  if (!factionById(fid)) return null;
  // yalniz bu kimlik eklenir ya da cikar: arada oteki masanin yazdigi giris dusmesin (v24 duzeltme S-5)
  return updateFaction(fid, { links: { [on ? 'add' : 'remove']: { [kind]: [id] } } });
}

function partyCheck(f, kind, id, text, checked) {
  const box = el('input', {
    type: 'checkbox', dataset: { field: `fp.${f.id}.${kind}.${id}` },
    onchange: () => toggleParty(f.id, kind, id, box.checked),
  });
  box.checked = checked;
  return el('label.check.war-party', {}, box, el('span', {}, text));
}

function partiesBlock(f) {
  const cur = partiesOf(f);
  const det = el('details.war-parties');
  det.open = openParties.has(f.id);
  det.addEventListener('toggle', () => { if (det.open) openParties.add(f.id); else openParties.delete(f.id); });
  const groups = partyGroups();
  const profiles = partyProfiles();
  const body = [];
  if (!groups.length && !profiles.length) {
    body.push(el('p.war-note', {}, t('Önce Taraflar sekmesinde giriş ya da grup oluşturun.', 'Create sign-ins or groups in the Parties tab first.')));
  } else {
    body.push(el('p.war-note', {}, t('Bu tarafın girişleri. İstihbaratla açılan ikonu bunlar görür; birlik sayısı tahmini görünür.',
      'This party\'s sign-ins. They see icons revealed by intelligence, with estimated unit counts.')));
    if (groups.length) {
      body.push(el('div.war-sub', {}, t('Kabineler (grup)', 'Cabinets (groups)')),
        el('div.war-party-list', {}, ...groups.map((g) => partyCheck(f, 'groups', g.id, groupLabel(g), cur.groups.includes(g.id)))));
    }
    if (profiles.length) {
      body.push(el('div.war-sub', {}, t('Girişler', 'Sign-ins')),
        el('div.war-party-list', {}, ...profiles.map((p) => partyCheck(f, 'profiles', p.id, profileLabel(p), cur.profiles.includes(p.id)))));
    }
  }
  det.append(el('summary.war-parties-sum', {}, partiesSummary(f)), el('div.war-parties-body', {}, ...body));
  return det;
}

// ---------------------------------------------------------------- kosullar (SPEC-v6 4): cip ile ayni ayar

function conditionsSection() {
  const c = conditionsOf();
  // cip ile ayni ayristirici ve ayni kural: bos kutu tarihi silmez, eski degere doner; silme ayri dugmeyle
  const date = el('input.input.sm', {
    type: 'text', inputMode: 'decimal', maxLength: 10, autocomplete: 'off', placeholder: t('GG/AA/YYYY', 'DD/MM/YYYY'),
    dataset: { field: 'cond.date' }, 'aria-label': t('Oyun tarihi (GG/AA/YYYY)', 'Game date (DD/MM/YYYY)'),
    oninput: () => {
      const atEnd = date.selectionStart === date.value.length;
      const cleaned = cleanDateInput(date.value);
      if (cleaned !== date.value) {
        date.value = cleaned;
        if (atEnd) date.setSelectionRange(cleaned.length, cleaned.length);
      }
    },
    onchange: () => {
      const res = dateCommit(date.value, gameDateOf());
      if (res.action === 'invalid') {
        toast(dateErrorText(), 'error');
        date.value = fmtGameDate(gameDateOf());
        return;
      }
      date.value = res.text;
      // SPEC-v40 BR-02: onay penceresinde vazgecilirse kutu eski tarihe doner
      if (res.action === 'set') Promise.resolve(setGameDate(res.iso)).then((r) => { if (!r) date.value = fmtGameDate(gameDateOf()); });
    },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); date.blur(); } },
  });
  date.value = fmtGameDate(gameDateOf());
  const removeDate = el('button.btn.sm', {
    type: 'button', disabled: !gameDateOf(),
    onclick: () => { date.value = ''; setGameDate(''); },
  }, t('Tarihi kaldır', 'Remove the date'));
  const select = (list, value, field, aria, onChange) => {
    const sel = el('select.input.sm', { dataset: { field }, 'aria-label': aria, onchange: () => onChange(sel.value) },
      ...list.map((x) => el('option', { value: x.key }, label(x))));
    sel.value = value;
    return sel;
  };
  // SPEC-v10 karar 4: duzenlenebilir kalir, varsayilan kapali; baslikta mevcut secimlerin ozeti, aciklama "?" ipucunda
  const when = fmtGameDate(gameDateOf());
  const sum = [conditionsText(c, { all: true }), when || t('tarih yok', 'no date')].join(' · ');
  return sectionBox('conditions', {
    title: t('Koşullar', 'Conditions'), sum,
    help: t('Haritanın üstündeki çipte herkes görür. Gece doğrudan ateşi ve gözle keşfi zayıflatır; yağmur, sis ve fırtına topçuyu ve uçakları etkiler.',
      'Everyone sees it in the chip at the top of the map. Night weakens direct fire and visual detection; rain, fog and storms affect artillery and aircraft.'),
  },
  el('div.war-cond-grid', {},
    el('div.war-field', {}, el('span', {}, t('Oyun tarihi', 'Game date')), el('div.war-cond-date', {}, date, removeDate)),
    el('label.war-field', {}, el('span', {}, t('Saat', 'Time of day')),
      select(TIMES, c.time, 'cond.time', t('Saat', 'Time of day'), (v) => setConditions({ time: v }))),
    el('label.war-field', {}, el('span', {}, t('Hava', 'Weather')),
      select(WEATHERS, c.weather, 'cond.weather', t('Hava', 'Weather'), (v) => setConditions({ weather: v })))));
}

// ---------------------------------------------------------------- istihbarat (SPEC-v6 4, SPEC-v11 karar 5-7)

const LS_SCAN = 'zorby.warScan';
// Tarama secenekleri (SPEC-v11 karar 5): temas, gozle kesif ve catisma kurallari acik; muttefik ve tarafsiz kapali gelir.
// Tercih yalniz bu tarayicida durur (zorby.warScan), oturuma alan yazilmaz
const SCAN_BOXES = [
  { key: 'contact', tr: 'Temas keşfi: 15 km içindeki ikonlar birbirini görür', en: 'Contact: icons within 15 km see each other' },
  { key: 'visual', tr: 'Gözle keşif: MANPADS ve uçaksavar kendi menzilinde görür', en: 'Visual: MANPADS and AA guns see within their own range' },
  // Inceleme A-8: kutu sade dille; ayrintisi "?" metninde (intelHelp)
  { key: 'engine', tr: 'Çatışmadaki gibi tara: karıştırılan, sayısı yarımın altına düşmüş ya da cephanesiz sensör görmez', en: 'Scan as in battle: a sensor that is jammed, worn down below half a unit or out of ammunition does not see' },
  { key: 'allies', tr: 'Dost tarafların sensörleri de sayılır', en: 'Sensors of allied parties count too' },
  { key: 'wide', tr: 'İlişkisi Tarafsız ya da Ateşkes olan taraflar da taranır', en: 'Parties with a Neutral or Ceasefire relation are scanned too' },
];
const INTEL_ROWS_MAX = 60; // bir listede cizilen en cok satir; fazlasi sayiyla yazilir
let scanPrefs = loadScanPrefs();
const openIntel = new Set(); // acik rapor listeleri (gormeyenler, tarama disi, ciftler): yeniden cizimde acik kalir

function loadScanPrefs() {
  try { return normalizeScanPrefs(JSON.parse(localStorage.getItem(LS_SCAN) || 'null')); } catch { return normalizeScanPrefs(null); }
}

function saveScanPrefs() {
  try { localStorage.setItem(LS_SCAN, JSON.stringify(scanPrefs)); } catch { /* yerel depo kapali */ }
}

// Taramanin baktigi her seyin ozeti (IST-12, shared/intel.js scanStamp): tarama anindakinden farkliysa sonuc eskidir
function stampNow() {
  return scanStamp({
    items: store.raw.items, unitTypes: store.raw.unitTypes, factions: store.raw.factions, relations: store.raw.relations,
    conditions: conditionsOf(),
  });
}

// Tarama eski mi: taranan veri (ikon konumu, birlik satiri, faction, iliski, kosul) ya da secenekler degisti
function scanIsStale() {
  if (!scan) return false;
  return scan.stamp !== stampNow() || JSON.stringify(scan.prefs) !== JSON.stringify(scanPrefs);
}

function scanList(res) {
  const list = Array.isArray(res) ? res : (res && (res.detections || res.list || res.results)) || [];
  return list.filter((x) => x && x.factionId && x.itemId);
}

// Tarama raporu (SPEC-v11 karar 6). Eski sunucu yalniz temas listesi dondurur: rapor null, bolum bugunku gibi cizilir
function scanReportOf(res) {
  if (!res || !Array.isArray(res.sensors)) return null;
  const rows = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  return {
    sensors: rows(res.sensors), misses: rows(res.misses), skipped: rows(res.skipped), pairs: rows(res.pairs),
    blind: Array.isArray(res.blind) ? res.blind : [], truncated: res.truncated === true,
  };
}

async function runScan() {
  if (scanning) return;
  scanning = true;
  render(true);
  try {
    const prefs = { ...scanPrefs };
    const res = await op('intel:scan', { options: scanOptionsOf(scanPrefs) });
    scan = { at: Date.now(), list: scanList(res), report: scanReportOf(res), prefs, stamp: stampNow() };
  } catch (e) {
    toast(e.message || String(e), 'error', 5000);
  }
  scanning = false;
  render(true);
}

// Ikon bu faction'in butun taraflarina zaten acik mi. intel:reveal ozel gorunurlukte zaten izinli tarafi intel listesine
// eklemez (o taraf kesin sayiyi gormeye devam eder), bu yuzden izin listesi de sayilir.
function revealedTo(item, f) {
  const want = partiesOf(f);
  const intel = (item && item.intel) || {};
  const vis = (item && item.visibility) || {};
  const has = (list, id) => Array.isArray(list) && list.includes(id);
  const allowed = (key, id) => vis.mode === 'custom' && has(vis[key], id);
  if (!want.profiles.length && !want.groups.length) return false;
  return want.profiles.every((id) => has(intel.profiles, id) || allowed('allowedProfiles', id))
    && want.groups.every((id) => has(intel.groups, id) || allowed('allowedGroups', id));
}

function showOnMap(item) {
  if (!item) return;
  flyToGeometry(item.geometry, { maxZoom: 10 });
  store.select({ kind: 'item', id: item.id });
  if (window.matchMedia('(max-width: 720px)').matches) document.body.classList.add('left-collapsed');
}

// Faction'in taraflari adlariyla: once gruplar, sonra tek tek delegeler
function partyNames(f) {
  const cur = partiesOf(f);
  return [
    ...store.raw.groups.filter((g) => cur.groups.includes(g.id)).map((g) => t('{name} (grup)', '{name} (group)', { name: groupLabel(g) })),
    ...store.raw.profiles.filter((p) => cur.profiles.includes(p.id)).map(profileLabel),
  ];
}

// "Taraflarina goster" onayi (SPEC-v11 karar 7, IST-6): kim, neyi gorecek. Aciklama ve gorsel yalniz kutu isaretlenirse
// gider (varsayilan kapali). SPEC-v12 3.4: ayar acilan taraf basinadir, kutu yalniz bu faction'in taraflarini etkiler
// (GV-3 uyarilari kalkti). Donen deger { notes } ya da vazgecilirse null
async function confirmReveal(item, f) {
  const box = el('input', { type: 'checkbox', dataset: { field: 'intel.notes' } });
  const hasNotes = !!(String(item.description || '').trim() || String(item.descriptionEn || '').trim() || item.imageUrl);
  const body = el('div.war-reveal', {},
    el('p', {}, t('"{item}" ikonu {party} girişlerine açılacak:', '"{item}" will be revealed to the sign-ins of {party}:',
      { item: itemTitle(item), party: factionName(f) })),
    el('ul.war-reveal-list', {}, ...partyNames(f).map((name) => el('li', {}, name))),
    el('p', {}, el('strong', {}, t('Görecekleri: ', 'They will see: ')),
      t('ikon, ad, konum (ikon taşınırsa yeni yeri de), durum, tahkimat, katman adı, birlik türlerinin adları ve tahmini sayılar.',
        'the icon, its name, its position (and its new place if the icon moves), status, fortification, layer name, the names of the unit types and estimated counts.')),
    el('p', {}, el('strong', {}, t('Görmeyecekleri: ', 'They will not see: ')),
      t('puanlar, menzil, cephane, kesin sayılar ve ikonun hangi tarafa bağlı olduğu.',
        'scores, range, ammunition, exact counts and which party the icon belongs to.')),
    el('label.check.war-reveal-notes', {}, box, el('span', {}, t('Açıklamayı ve görseli de göster', 'Also show the description and image'))),
    el('p.war-note', {}, hasNotes
      ? t('Bu ikonun açıklaması ya da görseli var. Kutu işaretlenmezse bu girişlere gitmez.',
        'This icon has a description or an image. They are not sent to these sign-ins unless the box is ticked.')
      : t('Bu ikonda şu an açıklama ya da görsel yok. Sonradan eklenirse, kutu işaretli değilse yine gitmez.',
        'This icon has no description or image right now. If one is added later, it is still not sent unless the box is ticked.')),
    // SPEC-v12 3.4: ikon daha once baska taraflara acildiysa tek cumleyle: onlar etkilenmez (GV-3 uyarilarinin yerine)
    item.intel ? el('p.war-note', {}, t('Kutu yalnız bu girişler için geçerli. İkonun daha önce açıldığı girişler etkilenmez.',
      'The box applies only to these sign-ins. Sign-ins the icon was revealed to before are not affected.')) : null,
    el('p.war-note', {}, t('İkon siz geri alana kadar açık kalır. Geri almak için ikonun Özellikler panelindeki "İstihbarat açılışını geri al" düğmesini kullanın.',
      'The icon stays revealed until you undo it. To undo it, use "Undo the intelligence reveal" in the icon\'s Properties panel.')));
  const v = await modal({
    title: t('Girişlerine göster', 'Show to its sign-ins'),
    body,
    // Inceleme A-12: ilk odak acilisi genisleten kutuda degil "Vazgeç" dugmesinde (Bosluk tusu kutuyu isaretlemesin)
    autoFocusInput: false,
    onOpen: (mctx) => { const cancel = mctx.box.querySelector('.modal-foot .btn'); if (cancel) cancel.focus(); },
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      { label: t('Göster', 'Show'), kind: 'primary', onClick: () => ({ notes: box.checked }) },
    ],
  });
  return v && typeof v === 'object' ? v : null;
}

async function reveal(item, f) {
  const choice = await confirmReveal(item, f);
  if (!choice) return;
  // SPEC-v12 3.4: kutu bossa notes gonderilmez; sunucu yeni acilan tarafi aciklamasiz acar, oteki taraflara dokunmaz
  const notes = choice.notes === true ? true : undefined;
  await guard(op('intel:reveal', { itemId: item.id, factionId: f.id, notes }),
    t('{item}, {party} girişlerine açıldı', '{item} was revealed to the sign-ins of {party}', { item: itemTitle(item), party: factionName(f) }));
  render(true);
}

// Taranmayan ciftten Iliskiler listesine kisayol (IST-4): Factionlar bolumu acilir, ciftin kutusuna gidilir
function gotoRelations(a, b) {
  sections = { ...sections, factions: true };
  saveSections();
  if (a) { pairFilter = a; neutralOpen = true; }
  render(true);
  const find = (x, y) => root.querySelector(`[data-field="${CSS.escape(`r.${x}.${y}.${relationOf(store.raw.relations, x, y)}`)}"]`);
  const sel = a && b ? (find(a, b) || find(b, a)) : null;
  const target = sel || root.querySelector('.war-relations');
  if (!target) return;
  target.scrollIntoView({ block: 'center' });
  if (sel) sel.focus({ preventScroll: true });
}

// Sensorun adi ve menzili: "Arama Radarı, menzil 200 km". Temas kesfinde birlik turu yoktur
export function sensorText(typeName, how, rangeKm) {
  const name = how === 'contact' ? t('temas keşfi', 'contact') : (typeName || (SCAN_HOW[how] && how !== 'network' ? label(SCAN_HOW[how]) : t('sensör', 'sensor')));
  return Number.isFinite(rangeKm) ? t('{name}, menzil {range}', '{name}, range {range}', { name, range: fmtKm(rangeKm) }) : name;
}

// Gorulmeyen hedefin nedeni tek satirda (IST-1): neden kodu, mesafe ve menzil ya da gizlilik ve kesif
export function missReasonText(m) {
  const row = m || {};
  const why = label(MISS_REASONS[row.reason] || MISS_REASONS.out_of_range);
  const parts = [why];
  if (row.reason === 'out_of_range' && Number.isFinite(row.km) && Number.isFinite(row.rangeKm)) {
    parts[0] = t('{why}: {km} uzakta, menzil {range}', '{why}: {km} away, range {range}', { why, km: fmtKm(row.km), range: fmtKm(row.rangeKm) });
  } else if (row.reason === 'stealth' && row.how === 'contact') {
    parts[0] = t('temas keşfi gizli birlikleri (uçak, denizaltı) görmez', 'contact does not see stealthy units (aircraft, submarines)');
  } else if ((row.reason === 'stealth' || row.reason === 'jammed') && Number.isFinite(row.stealth) && Number.isFinite(row.detection)) {
    parts[0] = row.how === 'visual'
      ? t('{why}: gizlilik {s} (gözle yarısı sayılır), keşif {d}', '{why}: stealth {s} (half counts for visual), detection {d}', { why, s: fmtNum(row.stealth), d: fmtNum(row.detection) })
      : t('{why}: gizlilik {s}, keşif {d}', '{why}: stealth {s}, detection {d}', { why, s: fmtNum(row.stealth), d: fmtNum(row.detection) });
  }
  // IST-11: tarama ussun yerine bakar, motor ucagi havadayken de gorebilir
  if (row.air === true) parts.push(t('üs menzil dışında, uçaklar çatışmada uçarken görülebilir', 'the base is out of range; the aircraft can still be seen in flight during a battle'));
  return parts.join(' · ');
}

// Temasi olmayan faction'in satiri (IST-1): neden hicbir sey gormedigi.
//   icons: faction'a bagli ikon sayisi, live: taranabilir olanlar, blind: calisan sensoru yok, off: calismayan sensorlerinin
//   neden kodlari, missed: gorulmeyen hedef sayisi, contact: temas kesfi acik miydi
export function noContactText({ icons = 0, live = 0, blind = false, off = [], missed = 0, contact = false } = {}) {
  if (!icons) return t('Haritada bu tarafa bağlı ikon yok.', 'No icon on the map is linked to this party.');
  if (!live) {
    return t('Taranabilir ikonu yok: {n} ikonu tarama dışı (nedeni aşağıdaki listede).',
      icons === 1 ? 'It has no scannable icon: its 1 icon is outside the scan (see the list below).'
        : 'It has no scannable icon: its {n} icons are outside the scan (see the list below).', { n: icons });
  }
  if (blind && off.length) {
    const why = [...new Set(off)].map((k) => label(MISS_REASONS[k] || MISS_REASONS.sensor_down)).join(', ');
    return t('Çalışan sensörü yok: {why}.', 'It has no working sensor: {why}.', { why });
  }
  if (blind) {
    return contact
      ? t('Sensörü yok: radar, SAM, keşif puanı olan gemi ve İHA sensör sayılır; yalnız uçaklardan oluşan ikon temasla da göremez.',
        'It has no sensor: radars, SAMs, and ships and drones with a detection score count as sensors; an icon made only of aircraft cannot see by contact either.')
      : t('Sensörü yok: radar, SAM, keşif puanı olan gemi ve İHA sensör sayılır. Temas keşfi kapalı.',
        'It has no sensor: radars, SAMs, and ships and drones with a detection score count as sensors. Contact is switched off.');
  }
  if (missed) {
    return t('Hiçbir ikonu görmedi: {n} hedefin nedeni aşağıdaki "Görmeyenler ve nedeni" listesinde.',
      missed === 1 ? 'It saw no icon: the reason for 1 target is in the "Not seen, and why" list below.'
        : 'It saw no icon: the reasons for {n} targets are in the "Not seen, and why" list below.', { n: missed });
  }
  return t('Taranacak hedef yok: taranan ilişkide, taranabilir ikonu olan taraf yok.',
    'Nothing to scan: no party in a scanned relation has a scannable icon.');
}

// Rapor ozeti tek satir (SPEC-v11 karar 6): "5 sensör ve gözcü taradı · 1 temas · 3 görülmeyen · 7 ikon tarama dışı"
export function scanSummaryText({ sensors = 0, contacts = 0, misses = 0, skipped = 0 } = {}) {
  return [
    t('{n} sensör ve gözcü taradı', sensors === 1 ? '1 sensor or spotter scanned' : '{n} sensors and spotters scanned', { n: sensors }),
    t('{n} temas', contacts === 1 ? '1 contact' : '{n} contacts', { n: contacts }),
    t('{n} görülmeyen', '{n} not seen', { n: misses }),
    skipped ? t('{n} ikon tarama dışı', skipped === 1 ? '1 icon outside the scan' : '{n} icons outside the scan', { n: skipped }) : null,
  ].filter(Boolean).join(' · ');
}

// "Taraflarina goster" kapaliysa nedeni: title dokunmatik ekranda acilmaz, bu yuzden grup basinda gorunur metin olarak da
// yazilir ve dugme aria-describedby ile ona baglanir (v6-arayuz bulgu 5)
export function revealBlockedReason(parties) {
  const p = parties || {};
  const none = !(Array.isArray(p.profiles) && p.profiles.length) && !(Array.isArray(p.groups) && p.groups.length);
  return none ? t('Bu tarafın girişi yok; ikonu kimseye gösteremezsiniz. Önce "Taraflar ve ilişkileri" bölümünde girişlerini seçin.',
    'This party has no sign-in, so the icon cannot be shown to anyone. Pick its sign-ins in the "Parties and relations" section first.') : '';
}

export function showOnMapLabel(name) {
  return t('Haritada göster: {name}', 'Show on map: {name}', { name: name || '' });
}

// "Acik ama artik gorulmuyor" satirinin nedeni (SPEC-v12 3.6, shared/intel.js staleReveals): rapordaki gorulmeyen kaydi varsa
// onun metni, ikon tarama disiysa nedeni, iliski taranmadiysa iliski adi, hic bakan sensor yoksa o
export function staleReasonText(row) {
  const r = row && typeof row === 'object' ? row : {};
  if (r.miss && typeof r.miss === 'object') return missReasonText(r.miss);
  if (MISS_REASONS[r.reason]) return missReasonText({ reason: r.reason });
  if (SKIP_REASONS[r.reason]) return t('tarama dışı: {why}', 'outside the scan: {why}', { why: label(SKIP_REASONS[r.reason]) });
  if (r.reason === 'not_scanned') {
    const rel = RELATIONS.find((x) => x.key === r.relation);
    return rel
      ? t('ilişki {rel}: bu taramada bakılmadı', 'relation {rel}: not looked at in this scan', { rel: label(rel) })
      : label(STALE_REASONS.not_scanned);
  }
  if (STALE_REASONS[r.reason]) return label(STALE_REASONS[r.reason]);
  return t('bu taramada görülmedi', 'not seen in this scan');
}

// Istihbarat acilisini geri alma onayi (SPEC-v12, inceleme M-8 C kenari): kim ikonu artik goremeyecek, adiyla.
//   name: ikon adi, faction: yalniz bir faction'in acilisi geri aliniyorsa adi, lose: ikonu kaybedecek taraf ve grup adlari,
//   stays: ikon herkese acik ya da katmandan gorunuyor (kimse kaybetmez), also: ayni acilisi birlikte kaybeden oteki
//   taraflarin adlari (ortak giris ya da ortak kabine; v24 E19)
export function concealConfirmText({ name = '', faction = '', lose = [], stays = false, also = [] } = {}) {
  const ask = faction
    ? t('"{name}" için {party} açılışı geri alınsın mı?', 'Undo the reveal of "{name}" to {party}?', { name, party: faction })
    : t('"{name}" için istihbarat açılışı geri alınsın mı?', 'Undo the intelligence reveal for "{name}"?', { name });
  const list = Array.isArray(lose) ? lose.filter(Boolean) : [];
  let what;
  if (stays) {
    what = t('İkon herkese açık, kimse onu kaybetmez. Yalnız bu açılışla gelen tahmini sayılar kalkar.',
      'The icon is public, so nobody loses it. Only the estimated counts from this reveal go away.');
  } else if (list.length) {
    what = t('İkonu artık göremeyecek: {list}. Açıklamayı görme izni de kalkar.',
      'They will no longer see the icon: {list}. Their permission to see the description goes too.', { list: list.join(', ') });
  } else {
    what = t('İkonu kimse kaybetmez. Yalnız açılış kaydı silinir.', 'Nobody loses the icon. Only the reveal record is removed.');
  }
  const others = Array.isArray(also) ? also.filter(Boolean) : [];
  const tail = others.length ? t('Girişi ortak olduğu için {list} tarafı da kaybeder.', others.length === 1
    ? '{list} loses it too, because they share a sign-in.' : '{list} lose it too, because they share a sign-in.', { list: others.join(', ') }) : '';
  return [ask, what, tail].filter(Boolean).join(' ');
}

// Geri alma onay penceresi (v19 son bilinen konum, 22 Kasim karari). offer: ikonu kaybeden biri var mi; varsa "Son bilinen
// konumu birak" kutusu gelir (varsayilan isaretsiz). Doner: null (vazgecildi) ya da { lastSeen: true|false }.
export async function confirmConceal(message, { offer = false } = {}) {
  const box = el('input', { type: 'checkbox', dataset: { field: 'conceal.lastSeen' } });
  box.checked = false;
  const body = el('div.war-conceal', {}, el('p', {}, message), offer ? el('label.check.war-reveal-notes.war-conceal-lastseen', {},
    box, el('span', {}, t('Son bilinen konumu bırak', 'Leave the last known position'))) : null,
  offer ? el('p.war-note', {}, t('İkonu artık göremeyen taraf, şu ana kadar gördüğü konumu ve görünümü soluk, hareketsiz bir işaret olarak görmeye devam eder. İşaret "son görüldü" zamanını yazar; ikon sonra değişse de değişmez. Yeniden açılınca kendiliğinden kalkar.',
        'The party that can no longer see the icon keeps seeing the position and look it saw until now, as a faded mark that does not move. The mark shows when it was last seen and does not change if the icon changes later. It goes away by itself when the icon is revealed again.')) : null);
  const v = await modal({
    title: t('Onay', 'Confirmation'),
    body,
    // reveal penceresiyle ayni (inceleme A-12): ilk odak "Vazgeç"te, Bosluk tusu kutuyu yanlislikla isaretlemesin
    autoFocusInput: false,
    onOpen: (mctx) => { const cancel = mctx.box.querySelector('.modal-foot .btn'); if (cancel) cancel.focus(); },
    actions: [{ label: t('Vazgeç', 'Cancel'), value: null }, { label: t('Geri al', 'Undo'), kind: 'primary', onClick: () => ({ lastSeen: offer && box.checked }) }],
  });
  return v && typeof v === 'object' ? v : null;
}

// Ozellikler panelindeki acilis ozeti: aciklamayi ve gorseli kim goruyor (SPEC-v12 3.4). state: 'all' | 'none' | 'some'
export function notesSummaryText({ state = 'all', names = [] } = {}) {
  if (state === 'none') return t('Açıklama ve görsel bu girişlere gösterilmiyor.', 'The description and image are not shown to these sign-ins.');
  if (state === 'some') {
    const list = (Array.isArray(names) ? names : []).filter(Boolean).join(', ');
    return t('Açıklamayı ve görseli yalnız şunlar görüyor: {list}.', 'Only these see the description and image: {list}.', { list });
  }
  return t('Açıklama ve görsel bu girişlere de gösteriliyor.', 'The description and image are shown to these sign-ins too.');
}

// Menzil halkasinin uzerine gelince cikan etiket satirlari: once ikon ve faction, sonra her sensor (calismayan ve
// karistirilan belirtilir). rows: [{ name, kind, off?, jam? }]
export function ringTipLines({ title = '', faction = '', rangeKm = NaN, rows = [] } = {}) {
  const head = [title, faction].filter(Boolean).join(' · ');
  const lines = head ? [head] : [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r !== 'object') continue;
    const parts = [sensorText(r.name || '', r.kind, Number(rangeKm))];
    if (r.off) parts.push(label(MISS_REASONS[r.off] || MISS_REASONS.sensor_down));
    if (Number(r.jam) > 0) parts.push(t('karıştırma altında', 'being jammed'));
    lines.push(parts.join(' · '));
  }
  return lines;
}

// Cizilen halka sayisi; tavana takilinca yalniz en buyukler cizilir
export function ringCountText({ shown = 0, total = 0 } = {}) {
  if (total > shown) {
    return t('En büyük {n} halka çizildi, {m} halka çizilmedi.', 'The {n} largest rings are drawn; {m} more are not.', { n: shown, m: total - shown });
  }
  return t('{n} halka çizildi. Etiket için halkanın üzerine gelin.', shown === 1 ? '1 ring drawn. Point at it to see its label.' : '{n} rings drawn. Point at a ring to see its label.', { n: shown });
}

const reasonId = (f) => `war-intel-why-${String(f.id).replace(/[^\w-]/g, '_')}`;

function intelRow(x, f) {
  const item = store.rawItem(x.itemId);
  if (!item) return null;
  const by = store.rawItem(x.by);
  const owner = item.factionId ? factionById(item.factionId) : null;
  const blocked = revealBlockedReason(partiesOf(f));
  const noParties = !!blocked;
  const done = revealedTo(item, f);
  const km = Number(x.km);
  // chance: yalniz gizli birliklerden (ucak, denizalti) olusan ikon catismada her tur gorulmez (shared/intel.js). Alan yoksa kesin
  const chance = Number(x.chance);
  // IST-14: hangi sensor gordu (birlik turu ve menzili) ve hangi yolla (ag sensoru, gozle, temasla; muttefikse kimin uzerinden)
  const sensor = x.sensor && typeof x.sensor === 'object' && SCAN_HOW[x.how] ? x.sensor : null;
  const seen = sensor ? sensorText(sensor.typeId ? unitTypeName(unitTypeById(sensor.typeId)) : '', x.how, Number(sensor.rangeKm)) : '';
  const via = x.via ? factionById(x.via) : null;
  const meta = [
    owner ? factionName(owner) : null,
    by && seen ? t('{by} gördü: {sensor}', 'seen by {by}: {sensor}', { by: itemTitle(by), sensor: seen }) : null,
    by && !seen ? t('{by} gördü', 'seen by {by}', { by: itemTitle(by) }) : null,
    Number.isFinite(km) ? t('{km} uzakta', '{km} away', { km: fmtKm(km) }) : null,
    Number.isFinite(chance) && chance < 1
      ? t('gizli: çatışmada adım başına görülme şansı %{n}', 'stealthy: {n}% chance to be seen each battle step', { n: fmtNum(chance * 100) })
      : null,
  ].filter(Boolean).join(' · ');
  const tags = [
    sensor ? el('span.war-chip', {}, label(SCAN_HOW[x.how])) : null,
    via ? el('span.war-chip', {}, t('müttefik: {name}', 'ally: {name}', { name: factionName(via) })) : null,
  ].filter(Boolean);
  return el('div.war-intel-row', {},
    el('div.war-intel-text', {},
      el('span.war-intel-name', {}, itemTitle(item), ...tags),
      meta ? el('span.war-intel-meta', {}, meta) : null),
    el('div.war-intel-actions', {},
      done ? el('span.war-chip.on', {}, t('Gösterildi', 'Revealed')) : el('button.btn.sm', {
        type: 'button', disabled: noParties,
        title: noParties ? blocked : undefined,
        'aria-describedby': noParties ? reasonId(f) : undefined,
        onclick: () => reveal(item, f),
      }, t('Girişlerine göster', 'Show to its sign-ins')),
      markLocal(el('button.icon-btn', {
        type: 'button', title: t('Haritada göster', 'Show on map'), 'aria-label': showOnMapLabel(itemTitle(item)),
        onclick: () => showOnMap(item),
      }, svgIcon('target')))));
}

function intelSection() {
  // SPEC-v10 BM-25: "Tara" tek basina belirsizdi
  const btn = el('button.btn.sm', { type: 'button', disabled: scanning, onclick: runScan },
    scanning ? t('Taranıyor…', 'Scanning…') : t('Sensörlerle tara', 'Scan with sensors'));
  const body = [scanOptionsBox()];
  let contacts = 0;
  let stale = false;
  if (!scan) {
    body.push(emptyState('radar', t('Henüz tarama yok', 'No scan yet'),
      t('Tarama sonucu yalnız bu sekmede durur, kimseye gönderilmez.', 'Scan results stay in this tab and are not sent to anyone.')));
  }
  if (scan) {
    const rep = scan.report;
    const byId = new Map((store.raw.items || []).map((it) => [it.id, it]));
    const groups = new Map();
    for (const x of scan.list) {
      if (!factionById(x.factionId) || !byId.has(x.itemId)) continue;
      if (!groups.has(x.factionId)) groups.set(x.factionId, []);
      groups.get(x.factionId).push(x);
      contacts++;
    }
    const misses = rep ? rep.misses.filter((m) => factionById(m.factionId) && byId.has(m.itemId)) : [];
    const skipped = rep ? rep.skipped.filter((x) => byId.has(x.itemId)) : [];
    const pairs = rep ? rep.pairs.filter((p) => factionById(p.a) && factionById(p.b)) : [];
    stale = scanIsStale();
    // IST-12: taranan veri ya da secenekler degistiyse sonuc eskidir
    body.push(el('div.war-intel-when', {},
      el('span', {}, t('Son tarama: {time}', 'Last scan: {time}', { time: fmtWhen(scan.at) })),
      stale ? el('span.war-chip.war-intel-stale', { role: 'status' }, t('Tarama eski, yeniden tarayın', 'Scan is out of date, scan again')) : null));
    if (rep) {
      body.push(el('p.war-intel-sum', {}, scanSummaryText({
        sensors: rep.sensors.filter((s) => !s.off).length, contacts, misses: misses.length, skipped: skipped.length,
      })));
      if (rep.truncated) body.push(el('p.war-note', {}, t('Rapor çok uzun olduğu için listeler kısaltıldı.', 'The report was very long, so the lists were shortened.')));
      body.push(ringsControl(stale));
    }
    if (!rep && !groups.size) {
      body.push(emptyState('radar', t('Temas yok', 'No contacts'), t('Hiçbir tarafın sensörü düşman ikonu görmüyor.', 'No party\'s sensors see an enemy icon.')));
    }
    // SPEC-v11 karar 6: her faction her zaman listelenir; temasi yoksa nedeni yazar (eski sunucuda yalniz temasi olanlar)
    const mine = new Map();
    for (const it of store.raw.items || []) if (it.type === 'marker' && it.factionId) mine.set(it.factionId, (mine.get(it.factionId) || 0) + 1);
    const out = new Map();
    for (const x of skipped) {
      const it = byId.get(x.itemId);
      if (it.factionId) out.set(it.factionId, (out.get(it.factionId) || 0) + 1);
    }
    for (const f of factionList()) {
      const rows = (groups.get(f.id) || []).sort((a, b) => (Number(a.km) || 0) - (Number(b.km) || 0));
      if (!rep && !rows.length) continue;
      const blocked = rows.length ? revealBlockedReason(partiesOf(f)) : '';
      const icons = mine.get(f.id) || 0;
      const none = rows.length ? '' : noContactText({
        icons, live: icons - (out.get(f.id) || 0), blind: rep.blind.includes(f.id),
        off: rep.sensors.filter((s) => s.factionId === f.id && s.off).map((s) => s.off),
        missed: misses.filter((m) => m.factionId === f.id).length, contact: !!(scan.prefs && scan.prefs.contact),
      });
      body.push(el('div.war-intel-group', {},
        el('div.war-intel-head', {},
          el('span.war-dot', { 'aria-hidden': 'true', style: { background: f.color } }),
          el('span.war-intel-faction', {}, factionName(f)),
          el('span.colors-count', {}, String(rows.length))),
        blocked ? el('p.war-intel-why', { id: reasonId(f) }, blocked) : null,
        none ? el('p.war-intel-none', {}, none) : null,
        ...rows.map((x) => intelRow(x, f))));
    }
    // SPEC-v12 3.6: acilmis ama bu taramada o faction'in gormedigi ikonlar; rapordan ve guncel ikonlardan turetilir
    if (rep) {
      const gone = staleReveals({ items: store.raw.items, factions: store.raw.factions, detections: scan.list, ...rep })
        .filter((x) => factionById(x.factionId) && byId.has(x.itemId));
      if (gone.length) body.push(staleBlock(gone, byId));
    }
    if (misses.length) body.push(missesBlock(misses, byId));
    if (skipped.length) body.push(skippedBlock(skipped, byId));
    if (pairs.length) body.push(pairsBlock(pairs));
  }
  const scanSum = scan
    ? [
      t('son tarama: {time} · {n} temas', contacts === 1 ? 'last scan: {time} · 1 contact' : 'last scan: {time} · {n} contacts', { time: fmtWhen(scan.at), n: contacts }),
      stale ? t('eski', 'out of date') : null,
    ].filter(Boolean).join(' · ')
    : t('henüz taranmadı', 'not scanned yet');
  // v19: son bilinen konum isaretleri (taramadan bagimsiz; isaret varken her zaman listelenir, sayisi kapali bolumun ozetinde)
  const marks = lastSeenBlock();
  if (marks) body.push(marks);
  const markCount = Array.isArray(store.raw.lastSeen) ? store.raw.lastSeen.length : 0;
  const sum = markCount
    ? `${scanSum} · ${t('{n} son bilinen konum işareti', markCount === 1 ? '1 last known position mark' : '{n} last known position marks', { n: markCount })}`
    : scanSum;
  const box = sectionBox('intel', {
    title: t('İstihbarat', 'Intelligence'), action: btn, sum, help: intelHelp(),
  }, ...body);
  // uzun yardim metni dugmenin ipucu baloncuguna (title) sigmaz: orada kisa ad durur, metin acilan kutuda
  const helpBtn = box.querySelector('.war-help');
  if (helpBtn) helpBtn.title = t('Tarama nasıl çalışır?', 'How does the scan work?');
  // bolum kapaninca menzil halkalari kalkar (sectionBox'un kendi dinleyicisi once calisir, sections guncel olur)
  box.addEventListener('toggle', syncRings);
  syncRings();
  return box;
}

// v19 son bilinen konum isaretleri: istihbarat acilisi geri alinirken birakilan donmus isaretler. Satir: ikon adi, kimin
// icin, ne zaman; Haritada goster ve Kaldir. Hepsini kaldir onay ister; ikisi de Geri al (Ctrl+Z) ile geri gelir.
const MARK_ROWS_MAX = 50;
function lastSeenBlock() {
  const list = Array.isArray(store.raw.lastSeen) ? store.raw.lastSeen : [];
  if (!list.length) return null;
  const rows = list.slice(-MARK_ROWS_MAX).reverse().map((m) => {
    const fac = m.factionId ? factionById(m.factionId) : null;
    const who = ownerNames(m).join(', ');
    return el('div.war-intel-row.war-lastseen-row', { dataset: { lastseen: m.id } },
      el('div.war-intel-text', {},
        el('span.war-intel-name', {}, markTitle(m), fac ? el('span.war-chip', {}, factionName(fac)) : null),
        el('span.war-intel-meta', {}, [who ? t('Kimin için: {list}', 'For: {list}', { list: who }) : '', seenText(m)].filter(Boolean).join(' · '))),
      el('div.war-intel-actions', {},
        el('button.btn.sm', { type: 'button', onclick: () => removeMarks([m.id]) }, t('Kaldır', 'Remove')),
        markLocal(el('button.icon-btn', {
          type: 'button', title: t('Haritada göster', 'Show on map'), 'aria-label': showOnMapLabel(markTitle(m)),
          onclick: () => flyToMark(m.id),
        }, svgIcon('target')))));
  });
  return el('div.war-intel-group.war-lastseen', {},
    el('div.war-intel-head', {},
      el('span.war-intel-faction', {}, t('Son bilinen konum işaretleri', 'Last known position marks')),
      el('span.colors-count', {}, String(list.length)),
      el('button.btn.sm.war-lastseen-all', { type: 'button', onclick: () => removeMarks(list.map((m) => m.id)) }, t('Hepsini kaldır', 'Remove all'))),
    el('p.war-note', {}, t('İşaretin bırakıldığı taraf onu soluk ve hareketsiz görür. İkon o tarafa yeniden açılınca işareti kendiliğinden kalkar.',
      'The party a mark was left for sees it faded and still. When the icon is revealed to that party again, its mark goes away by itself.')),
    ...rows,
    list.length > MARK_ROWS_MAX ? el('p.war-note', {}, t('Yalnız en yeni {n} işaret listelendi.', 'Only the newest {n} marks are listed.', { n: MARK_ROWS_MAX })) : null);
}

// "?" ipucu (SPEC-v11 karar 5-7): taramanin mantigi sade dille. Kim sensor sayilir, kim sayilmaz, neden gormeyebilir,
// "Taraflarina goster" kime neyi acar
function intelHelp() {
  return [
    t('Tarama, her tarafın ikonlarının öteki tarafların ikonlarını görüp görmediğine bakar. Sonuç yalnız bu sekmede durur: kimseye gönderilmez, haritada hiçbir şeyi değiştirmez.',
      'The scan checks whether each party\'s icons can see the icons of other parties. The result stays in this tab: it is not sent to anyone and changes nothing on the map.'),
    t('Kim sensör sayılır: radar, SAM bataryası ve keşif puanı olan savaş gemisi, füze gemisi, İHA. Menzil, birlik kartındaki Menzil alanıdır. Seçenek açıksa MANPADS ve uçaksavar kendi menzilinde gözle görür; uçak dışında birliği olan her ikon da 15 km içindeki ikonu temasla görür.',
      'What counts as a sensor: radars, SAM batteries, and warships, missile ships and drones with a detection score. The range is the Range field on the unit card. If the option is on, MANPADS and AA guns see visually within their own range, and every icon with a non-aircraft unit sees icons within 15 km by contact.'),
    t('Kim sayılmaz: piyade, tank, topçu, uçak, denizaltı, karargâh, ikmal ve elektronik harp tek başına sensör değildir. Temas keşfi kapalıyken yan yana duran iki ordu birbirini görmez.',
      'What does not: infantry, tanks, artillery, aircraft, submarines, headquarters, logistics and electronic warfare are not sensors on their own. With contact switched off, two armies standing side by side do not see each other.'),
    t('Neden görmeyebilir: iki tarafın ilişkisi Düşman seçilmemiştir; ikon menzil dışındadır; ikonun tarafı ya da birlik satırı yoktur; hedef yalnız gizli birliklerden (uçak, denizaltı) oluşur ve gizliliği keşif puanını 15 ya da daha çok aşar; İHA uçağı, radar denizaltıyı göremez. Hangisinin geçerli olduğu tarama sonucundaki listelerde yazar.',
      'Why something may not be seen: the two parties are not set to Hostile; the icon is out of range; the icon has no party or no unit rows; the target is made only of stealthy units (aircraft, submarines) and its stealth beats the detection score by 15 or more; a drone cannot see aircraft and a radar cannot see submarines. The lists in the scan result say which one applies.'),
    t('"Girişlerine göster" ikonu o tarafın Girişler listesindeki delegelere ve gruplara açar. İkonu, adını, konumunu, birlik türlerinin adlarını ve tahmini sayıları görürler; puanları ve ikonun hangi tarafa bağlı olduğunu görmezler. Açıklama ve görsel yalnız onay penceresindeki kutu işaretlenirse gider; kutu yalnız o tarafın girişlerini etkiler. İkon siz geri alana kadar açık kalır; ikonun Özellikler panelinden ya da tarama sonucundaki "Açık ama artık görülmüyor" listesinden geri alınır.',
      '"Show to its sign-ins" reveals the icon to the delegates and groups in that party\'s Sign-ins list. They see the icon, its name, its position, the names of the unit types and estimated counts; they do not see scores or which party the icon belongs to. The description and image are sent only if the box in the confirmation window is ticked; the box affects only that party\'s sign-ins. The icon stays revealed until you undo it from its Properties panel or from the "Revealed but no longer seen" list in the scan result.'),
    t('"Menzilleri haritada göster" sensörlerin menzil halkalarını yalnız sizin ekranınızda çizer. Kimseye gönderilmez ve kaydedilmez; tarama eskiyince ya da bölüm kapanınca kalkar.',
      '"Show ranges on the map" draws the sensors\' range rings on your screen only. Nothing is sent or saved; the rings go away when the scan is out of date or the section is closed.'),
    t('"Çatışmadaki gibi tara" açıkken: karıştırma sensörün keşfini düşürür; sayısı 0,5\'in altındaki sensör, cephanesi biten İHA, keşif puanı 0 olan sensör ve durumu "imha edildi" olan ikon sayılmaz.',
      'With "Scan as in battle" on: jamming lowers a sensor\'s detection; a sensor with a count below 0.5, a drone that is out of ammunition, a sensor with a detection score of 0 and an icon whose status is "destroyed" do not count.'),
  ];
}

// Tarama secenekleri (SPEC-v11 karar 5). Kutular sunucuya yazmaz: baglanti yokken de degisir (markLocal)
function scanOptionsBox() {
  const rows = SCAN_BOXES.map((o) => {
    const box = el('input', {
      type: 'checkbox', dataset: { field: `scan.${o.key}` },
      onchange: () => { scanPrefs = { ...scanPrefs, [o.key]: box.checked }; saveScanPrefs(); render(true); },
    });
    box.checked = scanPrefs[o.key] === true;
    markLocal(box);
    return el('label.check.war-scan-opt', {}, box, el('span', {}, t(o.tr, o.en)));
  });
  return el('div.war-scan-opts', { role: 'group', 'aria-label': t('Tarama seçenekleri', 'Scan options') },
    el('div.war-sub', {}, t('Tarama seçenekleri', 'Scan options')), ...rows);
}

// Acilir rapor listesi (gormeyenler, tarama disi ikonlar, taranmayan ciftler): Taraflar akordeonunun kalibi, yeniden
// cizimde acik kalir
function intelMore(key, title, count, ...body) {
  const det = el('details.war-parties.war-intel-more');
  det.open = openIntel.has(key);
  det.dataset.more = key;
  det.addEventListener('toggle', () => { if (det.open) openIntel.add(key); else openIntel.delete(key); });
  det.append(
    el('summary.war-parties-sum', {}, el('span', {}, title), el('span.colors-count', {}, String(count))),
    el('div.war-intel-more-body', {}, ...body));
  return det;
}

function moreRowsNote(total) {
  return total > INTEL_ROWS_MAX
    ? el('p.war-note', {}, t('İlk {n} satır gösteriliyor, {m} satır daha var.', 'Showing the first {n} rows; {m} more are not shown.', { n: INTEL_ROWS_MAX, m: total - INTEL_ROWS_MAX }))
    : null;
}

function gotoIconButton(item) {
  return markLocal(el('button.icon-btn', {
    type: 'button', title: t('İkona git', 'Go to the icon'), 'aria-label': showOnMapLabel(itemTitle(item)),
    onclick: () => showOnMap(item),
  }, svgIcon('target')));
}

// "Gormeyenler ve nedeni" (IST-1): taranan ama gorulmeyen hedef, gormeye en cok yaklasan sensor ve neden
function missesBlock(misses, byId) {
  const body = [];
  let left = INTEL_ROWS_MAX;
  for (const f of factionList()) {
    const rows = misses.filter((m) => m.factionId === f.id).sort((a, b) => (Number(a.km) || 0) - (Number(b.km) || 0));
    if (!rows.length || left <= 0) continue;
    body.push(el('div.war-intel-head', {},
      el('span.war-dot', { 'aria-hidden': 'true', style: { background: f.color } }),
      el('span.war-intel-faction', {}, t('{name} göremedi', '{name} did not see', { name: factionName(f) })),
      el('span.colors-count', {}, String(rows.length))));
    for (const m of rows.slice(0, left)) {
      const item = byId.get(m.itemId);
      const by = byId.get(m.by);
      const owner = item.factionId ? factionById(item.factionId) : null;
      const via = m.via ? factionById(m.via) : null;
      // menzil nedenin icinde yaziyorsa sensor satirinda yinelenmez
      const sensor = sensorText(m.typeId ? unitTypeName(unitTypeById(m.typeId)) : '', m.how, m.reason === 'out_of_range' ? NaN : Number(m.rangeKm));
      const meta = [
        owner ? factionName(owner) : null,
        missReasonText(m),
        by ? t('en yakın bakan: {by} ({sensor})', 'closest looker: {by} ({sensor})', { by: itemTitle(by), sensor }) : null,
        via ? t('müttefik: {name}', 'ally: {name}', { name: factionName(via) }) : null,
      ].filter(Boolean).join(' · ');
      body.push(el('div.war-intel-row', {},
        el('div.war-intel-text', {}, el('span.war-intel-name', {}, itemTitle(item)), el('span.war-intel-meta', {}, meta)),
        el('div.war-intel-actions', {}, gotoIconButton(item))));
    }
    left -= rows.length;
  }
  return intelMore('misses', t('Görmeyenler ve nedeni', 'Not seen, and why'), misses.length, ...body, moreRowsNote(misses.length));
}

// "Tarama disi ikonlar" (IST-5): faction'i ya da sayilan birlik satiri olmayan ikon ne sensordur ne hedef
function skippedBlock(skipped, byId) {
  const rows = skipped.slice(0, INTEL_ROWS_MAX).map((x) => {
    const item = byId.get(x.itemId);
    return el('div.war-intel-row', {},
      el('div.war-intel-text', {},
        el('span.war-intel-name', {}, itemTitle(item)),
        el('span.war-intel-meta', {}, label(SKIP_REASONS[x.reason] || SKIP_REASONS.no_forces))),
      el('div.war-intel-actions', {}, gotoIconButton(item)));
  });
  return intelMore('skipped', t('Tarama dışı ikonlar', 'Icons outside the scan'), skipped.length,
    el('p.war-note', {}, t('Bu ikonlar ne sensör ne hedef sayılır. İkona gidip Özellikler panelinde tarafını ve Birlikler satırlarını girin.',
      'These icons count as neither sensor nor target. Go to the icon and set its party and Units rows in the Properties panel.')),
    ...rows, moreRowsNote(skipped.length));
}

// "Taranmayan ciftler" (IST-4): iliskisi taranmayan faction ciftleri ve Iliskiler listesine kisayol
function pairsBlock(pairs) {
  const relLabel = (key) => label(RELATIONS.find((r) => r.key === key) || RELATIONS[1]);
  const rows = pairs.slice(0, INTEL_ROWS_MAX).map((p) => {
    const a = factionById(p.a);
    const b = factionById(p.b);
    const names = `${factionName(a)} × ${factionName(b)}`;
    return el('div.war-intel-row', {},
      el('div.war-intel-text', {},
        el('span.war-intel-name', {}, names),
        el('span.war-intel-meta', {}, p.relation === 'ally'
          ? t('{rel}: dost taraflar birbirini taramaz', '{rel}: allied parties do not scan each other', { rel: relLabel(p.relation) })
          : t('{rel}: taranmadı', '{rel}: not scanned', { rel: relLabel(p.relation) }))),
      el('div.war-intel-actions', {}, markLocal(el('button.icon-btn', {
        type: 'button', title: t('İlişkiyi değiştir', 'Change the relation'),
        'aria-label': t('İlişkiyi değiştir: {names}', 'Change the relation: {names}', { names }),
        onclick: () => gotoRelations(p.a, p.b),
      }, svgIcon('edit')))));
  });
  const first = pairs[0];
  return intelMore('pairs', t('Taranmayan çiftler', 'Pairs not scanned'), pairs.length,
    el('p.war-note', {}, t('Tarama yalnız ilişkisi Düşman olan çiftlere bakar (seçenek açıksa Tarafsız ve Ateşkes de). Yeni bir tarafın ötekilerle ilişkisi Tarafsız başlar.',
      'The scan only looks at pairs set to Hostile (and Neutral and Ceasefire if the option is on). A new party\'s relations with the others start as Neutral.')),
    el('div.war-intel-goto', {}, markLocal(el('button.btn.sm', { type: 'button', onclick: () => gotoRelations(first.a, first.b) },
      t('İlişkilere git', 'Go to relations')))),
    ...rows, moreRowsNote(pairs.length));
}

// Taraf ve grup kimliklerinin adlari (grup "(grup)" ekiyle); bilinmeyen kimlik atlanir
function idNames({ profiles = [], groups = [] } = {}) {
  return [
    ...store.raw.groups.filter((g) => groups.includes(g.id)).map((g) => t('{name} (grup)', '{name} (group)', { name: groupLabel(g) })),
    ...store.raw.profiles.filter((p) => profiles.includes(p.id)).map(profileLabel),
  ];
}

// Tek faction'in acilisini geri alir (SPEC-v12 3.6 kisayolu, mevcut intel:conceal). Onay kimin ikonu kaybedecegini yazar
async function concealFor(item, f) {
  const effect = concealEffect(item, partiesOf(f));
  const lose = idNames(effect.lose);
  const ok = await confirmConceal(concealConfirmText({
    name: itemTitle(item), faction: factionName(f), lose, stays: effect.stays, also: concealAlso(store.raw, item, f.id).map((x) => x.name),
  }), { offer: offersLastSeen(item, effect, lose.length) });
  if (!ok) return;
  // Kutu bossa istek bugunkuyle birebir ayni; isaretliyse lastSeen: true eklenir (v19)
  await guard(ok.lastSeen === true ? op('intel:conceal', { itemId: item.id, factionId: f.id, lastSeen: true }) : op('intel:conceal', { itemId: item.id, factionId: f.id }),
    t('{item} için {party} açılışı geri alındı', 'The reveal of {item} to {party} was undone', { item: itemTitle(item), party: factionName(f) }));
  render(true);
}

// "Acik ama artik gorulmuyor" (SPEC-v12 3.6): istihbaratla acilmis ama bu taramada o faction'in hicbir sensorunce gorulmeyen
// ikonlar, faction'a gore. Liste uyari oldugu icin ilk kez acik gelir; kullanici kapatirsa kapali kalir
let staleClosed = false;
function staleBlock(rows, byId) {
  const icons = new Set(rows.map((x) => x.itemId)).size;
  const body = [el('p.war-note', {}, t('Bu ikonlar istihbaratla açıldı ama bu taramada açıldıkları tarafın hiçbir sensörü onları görmüyor. Açılış siz geri alana kadar sürer.',
    'These icons were revealed by intelligence, but in this scan no sensor of the party they were revealed to sees them. A reveal lasts until you undo it.'))];
  let left = INTEL_ROWS_MAX;
  for (const f of factionList()) {
    const list = rows.filter((x) => x.factionId === f.id);
    if (!list.length || left <= 0) continue;
    body.push(el('div.war-intel-head', {},
      el('span.war-dot', { 'aria-hidden': 'true', style: { background: f.color } }),
      el('span.war-intel-faction', {}, t('{name} artık görmüyor', '{name} no longer sees', { name: factionName(f) })),
      el('span.colors-count', {}, String(list.length))));
    for (const x of list.slice(0, left)) {
      const item = byId.get(x.itemId);
      const owner = item.factionId ? factionById(item.factionId) : null;
      const meta = [owner ? factionName(owner) : null, staleReasonText(x)].filter(Boolean).join(' · ');
      body.push(el('div.war-intel-row', {},
        el('div.war-intel-text', {}, el('span.war-intel-name', {}, itemTitle(item)), el('span.war-intel-meta', {}, meta)),
        el('div.war-intel-actions', {},
          el('button.btn.sm', { type: 'button', onclick: () => concealFor(item, f) }, t('Açılışı geri al', 'Undo the reveal')),
          gotoIconButton(item))));
    }
    left -= list.length;
  }
  // baslik rozeti ikon sayisi (bir ikon birden cok faction'a acik olabilir: satir sayisi faction basliklarinda)
  const det = intelMore('stale', t('Açık ama artık görülmüyor', 'Revealed but no longer seen'), icons, ...body, moreRowsNote(rows.length));
  det.classList.add('war-intel-gone');
  det.open = openIntel.has('stale') || !staleClosed;
  det.addEventListener('toggle', () => { staleClosed = !det.open; });
  return det;
}

// ---- menzil halkalari (SPEC-v12 3.5): tarama raporundaki sensorlerin menzil halkalari yalniz bu istemcide, gecici bir
// Leaflet katmaninda cizilir. Kaydedilmez, sunucuya islem gitmez, delegeye hicbir sey ulasmaz. Taraf gozuyle bakarken ve
// sunum kipinde gizlenir (fullAdmin); tarama eskiyince ya da Istihbarat bolumu kapaninca kalkar (dugme kapali konuma doner).
// Renk anlam tasimaz: cizgi faction'in kendi rengidir (kullanici verisi), faction'i yoksa notr tema rengi. Halkalar
// tiklamayi kesmez (interactive: false); etiket imlec halkanin cizgisine yaklasinca acilir (ringNear).
let ringsOn = false;
let ringLayer = null;
let ringScan = null; // halkalarin cizildigi tarama: yeni tarama gelince yeniden cizilir
let ringList = [];
let ringTotal = 0;
let ringTip = null;
let ringMap = null;
let ringHooked = false;
const RING_TOL_PX = 7; // imlecin halka cizgisine yakinligi (ekran pikseli)

function ringsAllowed() {
  return !!(scan && scan.report && sections.intel && !scanIsStale());
}

function toggleRings() {
  ringsOn = !ringsOn && ringsAllowed();
  if (!ringHooked) {
    ringHooked = true;
    store.on('change', syncRings);
    store.on('viewAs', syncRings);
    store.on('presenting', syncRings);
  }
  syncRings();
  render(true);
}

function ringsControl(stale) {
  const sensors = scan && scan.report ? scan.report.sensors.length : 0;
  const btn = markLocal(el('button.btn.sm', {
    type: 'button', 'aria-pressed': String(ringsOn), disabled: stale || !sensors,
    title: stale ? t('Önce yeniden tarayın', 'Scan again first') : !sensors ? t('Bu taramada sensör yok', 'No sensor in this scan') : undefined,
    onclick: toggleRings,
  }, ringsOn ? t('Menzilleri gizle', 'Hide ranges') : t('Menzilleri haritada göster', 'Show ranges on the map')));
  return el('div.war-intel-goto.war-intel-rings', {}, btn,
    ringsOn && ringLayer ? el('span.war-intel-meta', { role: 'status' }, ringCountText({ shown: ringList.length, total: ringTotal })) : null);
}

function neutralInk() {
  try { return getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || 'currentColor'; } catch { return 'currentColor'; }
}

function hideRingTip() {
  if (ringTip && ringMap && ringMap.hasLayer(ringTip)) ringMap.removeLayer(ringTip);
}

function clearRings() {
  hideRingTip();
  if (ringMap) {
    ringMap.off('mousemove', onRingPointer);
    ringMap.off('click', onRingPointer);
    ringMap.off('mouseout', hideRingTip);
    ringMap.off('moveend', onRingMove);
    if (ringLayer) ringMap.removeLayer(ringLayer);
  }
  ringLayer = null;
  ringScan = null;
  ringList = [];
  ringTotal = 0;
}

// Imlec (ya da dokunmatik ekranda dokunus) halka cizgisine yakinsa etiketi acar
function onRingPointer(e) {
  const map = ringMap;
  const L = window.L;
  if (!map || !L || !ringList.length || !e || !e.latlng) return;
  const p = e.containerPoint || map.latLngToContainerPoint(e.latlng);
  const tolKm = map.distance(e.latlng, map.containerPointToLatLng([p.x + RING_TOL_PX, p.y])) / 1000;
  const hit = ringNear(ringList, { lat: e.latlng.lat, lng: e.latlng.lng }, tolKm);
  if (!hit) { hideRingTip(); return; }
  const item = store.rawItem(hit.itemId);
  const f = factionById(hit.factionId);
  const lines = ringTipLines({
    title: item ? itemTitle(item) : '', faction: f ? factionName(f) : '', rangeKm: hit.rangeKm,
    rows: hit.rows.map((r) => ({ ...r, name: r.typeId ? unitTypeName(unitTypeById(r.typeId)) : '' })),
  });
  // sag yana acilir: bolge ve ikon ipuclari imlecin ustunde durur, ust uste binmesin
  if (!ringTip) ringTip = L.tooltip({ direction: 'right', offset: [16, 0], className: 'war-ring-tip', opacity: 1 });
  ringTip.setLatLng(e.latlng).setContent(el('div', {}, ...lines.map((line, i) => el(i ? 'div' : 'strong', {}, line))));
  if (!map.hasLayer(ringTip)) ringTip.addTo(map);
}

function syncRings() {
  // tarama eskidi, yok ya da bolum kapandi: halkalar kalkar ve dugme kapali konuma doner
  if (ringsOn && !ringsAllowed()) {
    ringsOn = false;
    clearRings();
    if (root && !root.hidden && fullAdmin()) setTimeout(() => render(true), 0);
    return;
  }
  const map = getMap();
  const L = window.L;
  // taraf gozuyle bakarken ve sunum kipinde gizli; geri donunce yeniden cizilir
  if (!ringsOn || !fullAdmin() || !map || !L) { clearRings(); return; }
  if (ringLayer && ringScan === scan && ringMap === map && ringShiftSig === ringShifts(map, ringList)) return;
  clearRings();
  const { rings, total } = rangeRings({ sensors: scan.report.sensors, items: store.raw.items });
  const ink = neutralInk();
  ringLayer = L.layerGroup();
  const c = centerLngOf(map);
  for (const r of rings) {
    const f = factionById(r.factionId);
    // SPEC-v30: halka sensorun cizildigi dunya kopyasinda (gorunum merkezine en yakin)
    L.circle([r.lat, r.lng + shiftAt(c, r.lng)], {
      radius: r.rangeKm * 1000, interactive: false, fill: false, weight: 1.25, opacity: r.off ? 0.55 : 0.85,
      color: (f && f.color) || ink, dashArray: r.off ? '4 5' : null, className: 'war-range-ring',
    }).addTo(ringLayer);
  }
  ringLayer.addTo(map);
  ringMap = map;
  ringScan = scan;
  ringList = rings;
  ringTotal = total;
  ringShiftSig = ringShifts(map, rings);
  map.on('mousemove', onRingPointer);
  map.on('click', onRingPointer);
  map.on('mouseout', hideRingTip);
  map.on('moveend', onRingMove);
}

// SPEC-v30: halkalarin dunya kopyasi imzasi; gorunum 180'i asip bir halkanin kopyasi degisince yeniden cizilir
let ringShiftSig = '';
function ringShifts(map, rings) {
  const c = centerLngOf(map);
  return rings.map((r) => shiftAt(c, r.lng)).join(',');
}
function onRingMove() {
  if (ringLayer && ringMap && ringShiftSig !== ringShifts(ringMap, ringList)) syncRings();
}
// ---- menzil halkalari sonu

// ---------------------------------------------------------------- denge ayarlari (SPEC-v6 1)

// pct: deger 0-1 saklanir, ekranda yuzde yazilir
const BALANCE_FIELDS = [
  { key: 'lossRate', tr: 'Kayıp hızı', en: 'Loss rate', step: 0.05 },
  { key: 'airDefense', tr: 'Hava savunması gücü', en: 'Air defense strength', step: 0.05 },
  { key: 'ammoUse', tr: 'Cephane tüketimi', en: 'Ammunition use', step: 0.05 },
  { key: 'civilian', tr: 'Sivil kayıp çarpanı', en: 'Civilian casualty factor', step: 0.05 },
  { key: 'civilianVolume', tr: 'Sivil kayıpta ateş gücü payı', en: 'Firepower share in civilian casualties', step: 0.05 },
  { key: 'storm', tr: 'Fırtına etkisi', en: 'Storm effect', step: 0.05 },
  // SPEC-v8 2
  { key: 'cohesion', tr: 'Moral ve dayanıklılık etkisi', en: 'Morale and cohesion effect', step: 0.05 },
  { key: 'veteranRule', tr: 'Deneyim kuralı (0 ya da 1)', en: 'Experience rule (0 or 1)', step: 1 },
  // SPEC-v8 8
  { key: 'fortOnAttack', tr: 'Taarruzda tahkimat payı', en: 'Fortification share when attacking', step: 0.05 },
  { key: 'combinedArms', tr: 'Birleşik silahlar etkisi', en: 'Combined arms effect', step: 0.05 },
  { key: 'supplyRange', tr: 'İkmal birliği kapsamı (0 ya da 1)', en: 'Logistics unit reach (0 or 1)', step: 1 },
  { key: 'repairDays', tr: 'Onarım süresi (gün)', en: 'Repair time (days)', step: 1 },
  // SPEC-v9 1
  { key: 'airSuperiority', tr: 'Çatışmada hava üstünlüğü (0 ya da 1)', en: 'Air superiority in battle (0 or 1)', step: 1 },
  { key: 'woundedReturn', tr: 'Yaralıların dönüş payı', en: 'Share of wounded who return', step: 0.05 },
  // SPEC-v12 3.3
  { key: 'seaBlocks', tr: 'Deniz doğrudan ateşi keser (0 ya da 1)', en: 'Sea blocks direct fire (0 or 1)', step: 1 },
  // SPEC-v21
  { key: 'kamikazeDefense', tr: 'Kamikaze İHA önleme gücü', en: 'Kamikaze drone interception strength', step: 0.05 },
  // SPEC-v40 3
  { key: 'missileDefense', tr: 'Füze ve roket önleme', en: 'Missile and rocket interception', step: 0.05 },
  // SPEC-v36 4
  { key: 'facilityDamage', tr: 'Tesislere savaş hasarı', en: 'War damage to facilities', step: 0.05 },
  // SPEC-v41 0: dort yazili secenek (war-choice.js)
  { key: 'economyImpact', tr: 'Savaşın ülkelere etkisi', en: 'Effect of war on countries', step: 0.5, choices: IMPACT_CHOICES },
  // SPEC-v44 1.5
  { key: 'siegeDrain', tr: 'Kuşatmada erime', en: 'Wear under siege', step: 0.5, choices: SIEGE_CHOICES },
  // SPEC-v46 Y10, O8, O9, Y11
  { key: 'realWar', tr: 'Gerçekçi savaş (0 ya da 1)', en: 'Realistic war (0 or 1)', step: 1 },
  { key: 'spotShare', tr: 'Uçak ve denizaltıya ateş görülen pay kadar (0 ya da 1)', en: 'Fire on aircraft and submarines by share seen (0 or 1)', step: 1 },
  { key: 'trench', tr: 'Siper koruması (%)', en: 'Trench protection (%)', step: 1, pct: true },
  { key: 'network', tr: 'Savunma ağı koruması (%)', en: 'Defense network protection (%)', step: 1, pct: true },
  { key: 'standoffKm', tr: 'Uzaktan atış mesafesi (km)', en: 'Stand-off distance (km)', step: 1 },
  { key: 'seadKm', tr: 'Radar avı mesafesi (km)', en: 'Radar hunt distance (km)', step: 1 },
  { key: 'interceptKm', tr: 'Karşılama mesafesi (km)', en: 'Intercept distance (km)', step: 5 },
];

function sendBalance(key, value) {
  schedule(`balance:${key}`, () => guard(op('session:balance', { patch: { [key]: value } })), 250);
}

// SPEC-v10 BM-2: bes alt baslik. Her alan bir kez; listede olmayan alan (ileride eklenirse) son gruba duser
const BALANCE_GROUPS = [
  { tr: 'Kayıplar', en: 'Losses', keys: ['realWar', 'lossRate', 'civilian', 'civilianVolume', 'facilityDamage', 'economyImpact'] },
  { tr: 'Hava', en: 'Air', keys: ['airDefense', 'missileDefense', 'kamikazeDefense', 'storm', 'airSuperiority', 'spotShare', 'standoffKm', 'seadKm', 'interceptKm'] },
  { tr: 'Moral ve deneyim', en: 'Morale and experience', keys: ['cohesion', 'veteranRule', 'woundedReturn'] },
  { tr: 'Tahkimat', en: 'Fortification', keys: ['fortOnAttack', 'trench', 'network', 'combinedArms', 'seaBlocks'] },
  { tr: 'Lojistik', en: 'Logistics', keys: ['ammoUse', 'supplyRange', 'siegeDrain', 'repairDays'] },
];

// Yalniz 0 ya da 1 alan ayarlar anahtar olarak cizilir; etiketteki "(0 ya da 1)" anahtarda gereksiz (BALANCE_FIELDS degismez)
const SWITCH_LABELS = {
  veteranRule: ['Deneyim kuralı', 'Experience rule'],
  supplyRange: ['İkmal birliği kapsamı', 'Logistics unit reach'],
  airSuperiority: ['Çatışmada hava üstünlüğü', 'Air superiority in battle'],
  seaBlocks: ['Deniz doğrudan ateşi keser', 'Sea blocks direct fire'], // SPEC-v12 3.3
  realWar: ['Gerçekçi savaş', 'Realistic war'], // SPEC-v46
  spotShare: ['Uçak ve denizaltıya ateş görülen pay kadar', 'Fire on aircraft and submarines by share seen'],
};

// Geri al / ileri al etiketi degisen ayarin adini bu tablodan alir ("Denge ayarı değiştirildi: Kayıp hızı")
setBalanceNamer((key) => {
  const f = BALANCE_FIELDS.find((x) => x.key === key);
  return SWITCH_LABELS[key] || (f ? [f.tr, f.en] : null);
});

// Satir ipuclari: eski bes paragrafin cumleleri, ayarin yanina dagitildi (metin ayni, dil secimi cizimde). Aciklamasi olmayan ayarda "?" yok
const BALANCE_HINTS = {
  lossRate: () => t('Kayıp hızı her adımdaki kayıpları ölçekler.', 'Loss rate scales losses each step.'),
  airDefense: () => t('Hava savunması gücü uçaksavar ve SAM ateşini ölçekler.', 'Air defense strength scales anti-aircraft and SAM fire.'),
  // SPEC-v46
  realWar: () => [
    t('Açıkken (yeni komitede böyle gelir) savaş şu kurallarla hesaplanır; kapalıyken eski kurallar geçerlidir.', 'When on (the value in a new committee) war follows these rules; when off, the old rules apply.'),
    t('Karada: piyade şehirde ve engebede yakından tanka işler. Taarruz eden ilk adımlarda daha sert vurur; kimse taarruz etmiyorsa doğrudan ateş yarıya iner. Altı adımdan uzun çatışmada cephane bittikçe ateş söner.',
      'On land: infantry can hurt tanks at close range in cities and rough ground. The attacker hits harder in the first steps; if nobody attacks, direct fire is halved. In battles longer than six steps fire fades as ammunition runs out.'),
    t('Uzaktan vuruş: vurulan topçu, roketatar ve gemi menzili yetiyorsa cevap verir.', 'Ranged strikes: artillery, rockets and ships under attack answer if they are in range.'),
    t('Denizde ve havada: helikopter, İHA ve denizaltı yakındaki denizaltıyı arar; denizaltı uzaktan gemi ve tesis vurur. Hava savunması kamikaze İHA\'ya karşı güçlenir.',
      'At sea and in the air: helicopters, drones and submarines hunt nearby submarines; submarines strike ships and facilities from afar. Air defense is stronger against kamikaze drones.'),
    t('Siviller ve tesisler: şehir savaşında sivil kayıp çatışmanın büyüklüğüyle artar. Çatışmanın yanındaki tesis, doğrudan vurulsa alacağı hasarın en çok yarısını alır.',
      'Civilians and facilities: in city fighting civilian losses grow with the size of the battle. A facility next to a battle takes at most half the damage of a direct strike.'),
    t('Puanlar: karıştırma ve tank zırhı 50 puanın üstünde de işe yarar. Kamikaze İHA\'yı çok ikona bölmek sonucu değiştirmez.',
      'Scores: jamming and tank armour keep working above 50 points. Splitting kamikaze drones into many icons does not change the result.'),
  ],
  spotShare: () => t('Açıkken (yeni komitede böyle gelir) uçak ve denizaltı her adımda "görüldü ya da görülmedi" zarı yerine ne kadarı görülüyorsa o kadar ateş alır; kuvveti çok ikona ya da türe bölmek sonucu değiştirmez. Kapalıyken eski zar kuralı geçerlidir.',
    'When on (the value in a new committee), aircraft and submarines take fire in proportion to how much of them is seen, instead of a seen-or-unseen roll each step; splitting a force into many icons or types does not change the result. When off, the old roll applies.'),
  ammoUse: () => t('Cephane tüketimi bir çatışmada harcanan cephaneyi ölçekler. Harcama sonraki çatışmada geçerlidir; "Gerçekçi savaş" açıkken uzun çatışmanın kendi ateşini de azaltır.',
    'Ammunition use scales the ammunition spent in a battle. It counts from the next battle; with "Realistic war" on it also weakens the fire within a long battle.'),
  standoffKm: () => t('Mesafeler uçakların atış ve karşılama uzaklığıdır.', 'The distances are where aircraft release weapons and intercept.'),
  seadKm: () => t('Mesafeler uçakların atış ve karşılama uzaklığıdır.', 'The distances are where aircraft release weapons and intercept.'),
  interceptKm: () => t('Mesafeler uçakların atış ve karşılama uzaklığıdır.', 'The distances are where aircraft release weapons and intercept.'),
  civilianVolume: () => t('Sivil kayıpta ateş gücü payı 0 iken sivil kayıp hedefe gelen ateşin güç düzeyinden hesaplanır ve çok büyük bombardımanda bir yerden sonra artmaz; 1 iken (yeni komitede böyle gelir) top, roket ve hava vuruşunun gerçek hasarıyla doğru orantılıdır: büyük bombardıman orantılı büyür, küçük atışlar biraz azalır.',
    'With the firepower share in civilian casualties at 0, civilian losses come from the power level of the fire reaching the target and stop growing beyond a point in a very large bombardment; at 1 (the value in a new committee) they are proportional to the real damage of artillery, rockets and air strikes: a large bombardment grows in proportion, small shots count a little less.'),
  storm: () => t('Fırtına etkisi 1 iken fırtınada uçakların yarısı kalkar ve ateşleri yarıya iner; 0 fırtınayı etkisiz yapar, 1,5 daha sert yapar.',
    'With the storm effect at 1, half of the aircraft take off in a storm and their fire is halved; 0 makes storms harmless, 1.5 makes them harsher.'),
  cohesion: () => t('Moral ve dayanıklılık etkisi 0 iken her yan %60 kayıpta kırılır; arttıkça moral, deneyim, ikmal, tahkimat ve duruş kırılma eşiğini oynatır (en az %35, en çok %85).',
    'With the morale and cohesion effect at 0 every side breaks at 60% losses; higher values let morale, experience, supply, fortification and posture move the break point (35% to 85%).'),
  veteranRule: () => t('Deneyim kuralı 0 iken ateş edip sağ çıkan her birlik çatışma sayısı kazanır; 1 iken ateş almadan deneyim kazanılmaz ve yanı kırılan birlik kazanmaz.',
    'With the experience rule at 0 every unit that fires and survives adds a battle to its count; at 1 no experience is gained without taking fire, and a unit whose side breaks gains none.'),
  fortOnAttack: () => t('Taarruzda tahkimat payı 1 iken taarruzdaki yanın siperi ve savunma ağı tam korur; 0,5 yarı korur, 0 hiç korumaz.',
    'With the fortification share when attacking at 1, trenches and defensive networks protect an attacking side fully; 0.5 protects by half, 0 not at all.'),
  combinedArms: () => t('Birleşik silahlar etkisi 0 iken kapalıdır; 1 iken 15 km içinde piyade, zırhlı, topçu ve hava birlikte bulunan ikon her ek sınıf için %5 sert ateş eder ve piyadesi yanında olan zırhlı tanksavar füzesinden %15 az etkilenir.',
    'The combined arms effect is off at 0; at 1 an icon with infantry, armour, artillery and air within 15 km fires 5% harder for each extra arm, and armour with infantry beside it takes 15% less from anti-tank missiles.'),
  supplyRange: () => t('İkmal birliği kapsamı 1 iken ikmal yalnız bir ikmal birliğinin alanındaki dost ikonlara verilir.',
    'With the logistics unit reach at 1, only friendly icons inside the area of a logistics unit can be resupplied.'),
  repairDays: () => t('Onarım süresi 0 iken araçlar hemen onarılır; oyun tarihi varken N gün sonra onarılabilir olur.',
    'With the repair time at 0 vehicles are repaired at once; when a game date is set they become repairable N days later.'),
  // SPEC-v44 1.5
  siegeDrain: () => t('İkmal hattı kesik birlik oyun tarihi ilerledikçe erir: "Hazır" iken günde 2 cephane ve 1 moral puanı kaybeder. Morali düşen birlik daha zayıf ateş eder ve kuvveti daha erken kırılır; cephanesi bitince ya da morali %40\'a inince "teslim olabilir" işareti çıkar. "Kapalı" eritmez.',
    'A unit whose supply line is cut wears down as the game date moves on: at "Standard" it loses 2 points of ammunition and 1 point of morale a day. A unit with low morale fires less and its force breaks sooner; when its ammunition runs out or its morale falls to 40% it is marked "may surrender". "Off" stops this.'),
  // SPEC-v9 1
  airSuperiority: () => t('Çatışmada hava üstünlüğü 1 iken her adımda iki yanın havadaki savaş uçağı gücü karşılaştırılır; bir yan 1,5 kat ve daha güçlüyse öteki yanın yere saldıran uçaklarının etkisi en çok %50 azalır (uzaktan vuruştaki önleme baskısı gibi).',
    'With air superiority in battle at 1, each step compares the fighter strength both sides have in the air; if one side is 1.5 times stronger or more, the other side\'s ground-attack aircraft lose up to 50% of their effect (like interception pressure in a strike).'),
  // SPEC-v12 3.3
  seaBlocks: () => t('Kapalıyken deniz ateşi engellemez. Açıkken aralarında 2 km\'den uzun deniz olan kara birlikleri birbirine doğrudan ateş edemez (topçu, gemi ve uçak etkilenmez) ve karada duran gemi ateş edemez.',
    'When off, the sea does not stop fire. When on, ground units with more than 2 km of sea between them cannot fire directly at each other (artillery, ships and aircraft are not affected), and a ship standing on land cannot fire.'),
  // SPEC-v21
  kamikazeDefense: () => t('Kamikaze İHA önleme gücü hava savunmasının kamikaze İHA düşürme kapasitesini ölçekler: 1 varsayılan, 0 hiç önlemez, 2 iki kat. Kamikaze İHA olmayan çatışmayı etkilemez.',
    'Kamikaze drone interception strength scales how many kamikaze drones air defense can bring down: 1 is the default, 0 stops none, 2 doubles it. Battles without kamikaze drones are not affected.'),
  // SPEC-v40 3
  missileDefense: () => t('Füze ve roket önleme, hava savunmasının gelen roket ve füzeyi önleme kapasitesini ölçekler: 1 varsayılan, 0 kapalı, 2 iki kat. Hedefi ya da yolu koruyan SAM, uçaksavar ve gemi önler; atış çoğaldıkça savunma doyar. Top mermisi önlenmez.',
    'Missile and rocket interception scales how many incoming rockets and missiles air defense can stop: 1 is the default, 0 turns it off, 2 doubles it. SAMs, anti-aircraft guns and ships covering the target or the route intercept; the more that are fired, the more the defense is saturated. Artillery shells are not intercepted.'),
  // SPEC-v36 4
  facilityDamage: () => t('Tesislere savaş hasarı 1 iken ateş alan ikonların 2 km içindeki tesisler tam, 8 km\'ye kadar azalarak hasar puanı alır ve uzaktan vuruşun hedefi tesis olabilir; sonuç uygulanınca 30 puan tesisi hasarlı, 100 puan yok edilmiş yapar. "Gerçekçi savaş" açıkken çevredeki tesis en çok 50 puan alır: yıkmak için doğrudan vurmak gerekir. 0 kapatır, 2 iki kat.',
    'With war damage to facilities at 1, facilities within 2 km of icons under fire take full damage points, fading out to 8 km, and a facility can be the target of a ranged strike; when the result is applied 30 points make a facility damaged and 100 destroy it. With "Realistic war" on, a nearby facility takes at most 50 points: destroying it needs a direct strike. 0 turns it off, 2 doubles it.'),
  // SPEC-v41 0
  economyImpact: () => t('Savaş kayıpları nüfusu ve büyümeyi düşürür, ülkeyi yorar; büyüyen ordu ve takviye kasadan ödenir. "Az" bu etkileri yarıya indirir, "Çok" ikiye katlar, "Kapalı" hiçbirini ülkelere işlemez.',
    'War losses lower population and growth and tire the country; a larger army and reinforcements are paid from the treasury. "Low" halves these effects, "High" doubles them, "Off" applies none of them to countries.'),
  woundedReturn: () => t('Yaralıların dönüş payı 0 iken yaralılar birliğe dönmez; 0,5 iken sonuç uygulanınca yaralıların yarısı ikonda "iyileşiyor" olarak bekler ve "Yaralılar döner" düğmesiyle birliğe katılır (onarım süresi ve oyun tarihi varsa o gün dolunca).',
    'With the share of wounded who return at 0 the wounded do not come back; at 0.5, when the result is applied half of the wounded wait on the icon as "recovering" and rejoin the unit with the "Wounded return" button (once the repair time has passed, if a game date is set).'),
};

const balanceChanged = (b, key) => Number.isFinite(BALANCE_DEFAULTS[key]) && Math.abs(b[key] - BALANCE_DEFAULTS[key]) > 1e-9;

function isSwitch(spec) {
  const [lo, hi] = BALANCE_LIMITS[spec.key];
  return spec.step === 1 && !spec.pct && lo === 0 && hi === 1;
}

// Varsayilandan farkli satirin isareti: notr nokta (renk anlam tasimaz); varsayilan deger title ve ekran okuyucu metninde
function changedMark(spec) {
  const def = BALANCE_DEFAULTS[spec.key];
  const text = isSwitch(spec) ? (def >= 0.5 ? t('Açık', 'On') : t('Kapalı', 'Off'))
    : spec.pct ? t('%{n}', '{n}%', { n: fmtNum(def * 100) }) : fmtNum(def, 2);
  const say = t('Varsayılandan farklı (varsayılan: {v})', 'Changed from the default (default: {v})', { v: text });
  return el('span.war-mod', { role: 'img', title: say, 'aria-label': say });
}

function balanceLabel(spec, text, changed) {
  const hint = BALANCE_HINTS[spec.key] ? helpHint(`bal:${spec.key}`, text, BALANCE_HINTS[spec.key]()) : null;
  // "?" son sozcukle ayni kirilmaz parcada: dar sutunda tek basina alt satira dusmez (asama 2 duzeltme G2-5)
  const cut = hint ? text.lastIndexOf(' ') : -1;
  const words = hint
    ? [cut > 0 ? text.slice(0, cut + 1) : '', el('span.zm-nowrap', {}, cut > 0 ? text.slice(cut + 1) : text, hint.button)]
    : [text];
  return { label: el('span.war-range-label', {}, changed ? changedMark(spec) : null, el('span', {}, ...words)), hint };
}

function balanceRow(spec, b) {
  const [lo, hi] = BALANCE_LIMITS[spec.key];
  const changed = balanceChanged(b, spec.key);
  const field = `bal.${spec.key}`;
  if (isSwitch(spec)) {
    const text = t(...(SWITCH_LABELS[spec.key] || [spec.tr, spec.en]));
    const state = el('span.war-switch-state');
    const box = el('input', {
      type: 'checkbox', role: 'switch', dataset: { field }, 'aria-label': text,
      onchange: () => {
        state.textContent = box.checked ? t('Açık', 'On') : t('Kapalı', 'Off');
        sendBalance(spec.key, box.checked ? 1 : 0);
      },
    });
    box.checked = b[spec.key] >= 0.5;
    state.textContent = box.checked ? t('Açık', 'On') : t('Kapalı', 'Off');
    const { label: name, hint } = balanceLabel(spec, text, changed);
    return el(`div.war-range.war-switch-row${changed ? '.is-changed' : ''}`, {}, name,
      el('label.switch.war-switch', {}, box, el('span.switch-track', { 'aria-hidden': 'true' }), state),
      hint ? hint.box : null);
  }
  if (spec.choices) {
    const text = t(spec.tr, spec.en);
    const { label: name, hint } = balanceLabel(spec, text, changed);
    return el(`div.war-range.war-choice-row${changed ? '.is-changed' : ''}`, {}, name,
      choiceButtons({ field, text, choices: spec.choices, value: b[spec.key], onPick: (v) => sendBalance(spec.key, v) }), hint ? hint.box : null);
  }
  const scale = spec.pct ? 100 : 1;
  const text = t(spec.tr, spec.en);
  const toValue = (n) => (spec.pct ? Number((n / 100).toFixed(2)) : n);
  const input = el('input.insp-range', {
    type: 'range', min: String(lo * scale), max: String(hi * scale), step: String(spec.step), tabIndex: -1, dataset: { field }, 'aria-label': text,
    oninput: () => { box.value = input.value; },
    onchange: () => sendBalance(spec.key, toValue(Number(input.value))),
  });
  input.value = String(Number((b[spec.key] * scale).toFixed(2)));
  const box = numberBox(input, { field, text, step: spec.step, onLive: () => {}, onCommit: (n) => sendBalance(spec.key, toValue(n)) });
  const { label: name, hint } = balanceLabel(spec, text, changed);
  return el(`div.war-range${changed ? '.is-changed' : ''}`, {}, name, input, box, hint ? hint.box : null);
}

async function resetBalance() {
  const ok = await confirmBox(t('Bütün denge ayarları varsayılana dönsün mü?', 'Reset all balance settings to their defaults?'), { okLabel: t('Varsayılana dön', 'Reset to defaults') });
  if (!ok) return;
  for (const f of BALANCE_FIELDS) {
    const p = pending.get(`balance:${f.key}`);
    if (p) { clearTimeout(p.timer); pending.delete(`balance:${f.key}`); }
  }
  await guard(op('session:balance', { reset: true }), t('Denge ayarları varsayılana döndü', 'Balance settings reset to defaults'));
}

function balanceSection() {
  const b = balanceOf();
  const changed = Object.keys(BALANCE_DEFAULTS).filter((k) => Math.abs(b[k] - BALANCE_DEFAULTS[k]) > 1e-9).length;
  const reset = el('button.btn.sm', { type: 'button', disabled: !changed, onclick: resetBalance }, t('Varsayılana dön', 'Reset to defaults'));
  const placed = new Set();
  const groups = BALANCE_GROUPS.map((g, i) => {
    const keys = [...g.keys];
    if (i === BALANCE_GROUPS.length - 1) {
      const all = new Set(BALANCE_GROUPS.flatMap((x) => x.keys));
      keys.push(...BALANCE_FIELDS.map((f) => f.key).filter((k) => !all.has(k)));
    }
    const fields = keys.map((k) => BALANCE_FIELDS.find((f) => f.key === k)).filter((f) => f && !placed.has(f.key));
    fields.forEach((f) => placed.add(f.key));
    if (!fields.length) return null;
    return el('div.war-balance-group', {},
      el('div.war-sub', {}, t(g.tr, g.en)),
      el('div.war-scores', {}, ...fields.map((f) => balanceRow(f, b))));
  });
  return sectionBox('balance', {
    title: t('Denge ayarları', 'Balance settings'),
    count: changed || null,
    sum: changed
      ? t('{n} ayar varsayılandan farklı', changed === 1 ? '1 setting differs from the default' : '{n} settings differ from the default', { n: changed })
      : t('hepsi varsayılan', 'all at defaults'),
    help: t('Çarpanlarda 1 varsayılandır. Yeni değerler sonraki simülasyonda geçerli olur. Ayarın yanındaki "?" ne yaptığını söyler; noktalı satırlar varsayılandan farklıdır.',
      'For the factors, 1 is the default. New values apply from the next simulation. The "?" beside a setting says what it does; rows with a dot differ from the default.'),
  },
  // SPEC-v8 2. asama ve SPEC-v10 karar 8: zorunlu beyan bolumun basinda tek satir; catisma raporunun altinda da durur (battle.js)
  el('p.war-note.war-balance-notice', {}, t('Ölü, yaralı ve esir oranları ile ihtiyat ve karargâh etkileri oyun dengesidir, gerçek istatistik değildir.',
    'The killed, wounded and captured shares and the reserve and headquarters effects are game balance, not real statistics.')),
  el('div.war-balance', {}, ...groups),
  el('div.war-balance-foot', {}, reset));
}

// Cift karti (v24, taraf-tasarim.md 7): iki rozet, adlar ve dort yazili dugme; iliskinin rengi yoktur
function pairRow(a, b, cards) {
  const badge = (f) => cardBadge(cards.get(f.id) || { name: factionName(f), color: f.color });
  return relationRow({
    id: `r.${a.id}.${b.id}`, name: `${factionName(a)} / ${factionName(b)}`, badges: [badge(a), badge(b)], value: relationOf(store.raw.relations, a.id, b.id),
    onPick: (relation) => guard(op('faction:relation', { a: a.id, b: b.id, relation })),
  });
}

// SPEC-v46 AR-15: dusman, ateskes ve dost ciftler hep acik; tarafsizlar kapali katta, secilen tarafinkiler. Az tarafta hepsi acik
function relationsBlock(list) {
  if (list.length < 2) return null;
  const cards = new Map(partyCards(store.raw, { lang: getLang() }).map((c) => [c.id, c]));
  const pairs = list.flatMap((a, i) => list.slice(i + 1).map((b) => [a, b]));
  const fold = list.length >= PAIR_FOLD_FROM;
  const neutral = fold ? pairs.filter(([a, b]) => relationOf(store.raw.relations, a.id, b.id) === 'neutral') : [];
  const shown = pairs.filter((x) => !neutral.includes(x)).map(([a, b]) => pairRow(a, b, cards));
  return el('div.war-relations', {},
    el('div.war-sub', {}, t('İlişkiler', 'Relations')),
    ...shown,
    neutral.length ? neutralPairs(list, neutral, cards) : null);
}

function neutralPairs(list, pairs, cards) {
  const has = list.filter((f) => pairs.some((x) => x.includes(f)));
  if (!has.some((f) => f.id === pairFilter)) pairFilter = has[0].id;
  const filter = el('select.input.sm', {
    dataset: { field: 'pairFilter' }, 'aria-label': t('İlişkileri gösterilecek taraf', 'Party whose relations are shown'),
    onchange: () => { pairFilter = filter.value; render(true); },
  }, ...has.map((f) => el('option', { value: f.id }, factionName(f))));
  filter.value = pairFilter;
  const det = el('details.war-neutral', { open: neutralOpen },
    el('summary', { dataset: { field: 'pairs.neutral' } }, t('Tarafsız ilişkiler ({n})', 'Neutral relations ({n})', { n: pairs.length })),
    filter,
    ...pairs.filter((x) => x.some((f) => f.id === pairFilter)).map(([a, b]) => pairRow(a, b, cards)));
  det.addEventListener('toggle', () => { neutralOpen = det.open; });
  return det;
}

function factionsSummary(list) {
  let k = 0;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (relationOf(store.raw.relations, list[i].id, list[j].id) === 'hostile') k++;
    }
  }
  const noParties = list.filter((f) => !partiesOf(f).profiles.length && !partiesOf(f).groups.length).length;
  return [
    t('{k} düşman ilişkisi', k === 1 ? '1 hostile pair' : '{k} hostile pairs', { k }),
    noParties ? t('{n} tarafın girişi yok', noParties === 1 ? '1 party has no sign-in' : '{n} parties have no sign-in', { n: noParties }) : null,
  ].filter(Boolean).join(' · ');
}

// Istihbarat girisleri ve esir defteri: iliskilerin altinda, kurulumdan sonra kapali gelir (v24). SPEC-v36 6.6: ad ve renk
// Taraflar sekmesinde
function armiesBlock(list, use) {
  const det = el('details.war-armies');
  det.open = armiesOpen === null ? setupStage() : armiesOpen;
  det.addEventListener('toggle', () => { armiesOpen = det.open; });
  const cards = new Map(partyCards(store.raw, { lang: getLang() }).map((c) => [c.id, c]));
  const held = list.reduce((n, f) => n + heldTotal(f), 0); // esir varsa sayisi kapaliyken de okunur
  det.append(el('summary.war-armies-sum', {}, t('Girişler ve esirler', 'Sign-ins and prisoners') + (held ? t(' · {n} esir', held === 1 ? ' · 1 prisoner' : ' · {n} prisoners', { n: fmtNum(held) }) : '')),
    el('div.war-factions', {}, ...list.map((f) => factionRow(f, use, cards))));
  return det;
}

// "Taraf ekle" dugmesi: Taraflar sekmesine gider ve ayni pencereyi acar
function addPartyButton() {
  return el('button.btn.sm', {
    type: 'button', dataset: { field: 'act.addFaction' }, onclick: addFaction,
    title: t('Taraflar sekmesinde yeni taraf ekler', 'Adds a new party in the Parties tab'),
  }, svgIcon('plus'), ` ${t('Taraf ekle', 'Add party')}`);
}

function factionsSection(use) {
  const list = factionList();
  const add = addPartyButton();
  // SPEC-v36 6.6: yinelenen "Taraf ekle" ve ad/renk satirlari yerine Taraflar'a goturen yazili bag (yerel: baglanti yokken de acik)
  const toParties = markLocal(el('button.btn.sm.ghost.war-to-parties', {
    type: 'button', dataset: { field: 'act.toParties' }, onclick: toPartiesTab,
  }, svgIcon('users'), ` ${t('Taraf ekle, ad ve renk: Taraflar sekmesi', 'Add a party, name and color: Parties tab')}`));
  const body = list.length
    ? [relationsBlock(list), el('div.war-add-row', {}, toParties), armiesBlock(list, use)]
    : [emptyState('flag', t('Ordusu olan taraf yok', 'No party has an army yet'),
      t('Çatışmalar, ordusu olan taraflar arasında olur. Örneğin iki taraf ekleyin, ilişkisini Düşman yapın, sonra haritadaki ikonları bu taraflara bağlayın.',
        'Battles happen between parties that have an army. For example, add two parties, set their relation to Hostile, then link the map icons to these parties.'))];
  return sectionBox('factions', {
    title: t('Taraflar ve ilişkileri', 'Parties and relations'), count: list.length, action: list.length ? null : add, sum: list.length ? factionsSummary(list) : '',
  }, ...body);
}

// ---------------------------------------------------------------- birlik katalogu

function updateType(id, patch) {
  return guard(op('unitType:update', { id, patch }));
}

function sendScore(id, attr, value) {
  const u = unitTypeById(id);
  if (!u) return;
  scoreDrafts.set(id, { ...(scoreDrafts.get(id) || u.scores || {}), [attr]: value });
  schedule(`type:${id}:scores`, () => {
    const scores = scoreDrafts.get(id);
    scoreDrafts.delete(id);
    if (scores) updateType(id, { scores });
  }, 250);
}

async function createType(categoryKey) {
  const cat = unitCategory(categoryKey);
  if (!cat) return;
  if ((store.raw.unitTypes || []).length >= MAX_TYPES) {
    toast(t('En fazla {n} birlik türü tanımlanabilir.', 'At most {n} unit types can be defined.', { n: MAX_TYPES }), 'error');
    return;
  }
  const res = await guard(op('unitType:create', {
    unitType: { ...categoryName(cat.key), category: cat.key, scores: defaultScores(cat.key), multiplier: 1, rangeKm: cat.rangeKm, targets: null, notes: '' },
  }));
  if (!res || !res.unitType) return;
  const { id } = res.unitType;
  openCards.add(id);
  render(true);
  const input = root.querySelector(`[data-field="${CSS.escape(`u.${id}.name`)}"]`);
  if (input) { input.focus(); input.select(); }
}

async function duplicateType(u) {
  const names = copyName({ title: u.name, titleEn: u.nameEn }, 120);
  const copy = { ...u, name: names.title, nameEn: names.titleEn };
  delete copy.id;
  delete copy.catalogId; // kopya kullanicinin kendi turudur; katalog bagi asil turde kalir (SPEC-v20 3.3)
  const res = await guard(op('unitType:create', { unitType: copy }));
  if (res && res.unitType) { openCards.add(res.unitType.id); render(true); }
}

async function removeType(u) {
  const ok = await confirmBox(t('{name} katalogdan silinsin mi?', 'Delete {name} from the catalog?', { name: unitTypeName(u) }), { okLabel: t('Sil', 'Delete'), danger: true });
  if (ok) await guard(op('unitType:delete', { id: u.id }), t('Birlik türü silindi', 'Unit type deleted'));
}

function changeCategory(u, key, typedName) {
  const cat = unitCategory(key);
  const old = unitCategory(u.category);
  if (!cat) return null;
  const known = rememberScores(u.id, { ...(u.scores || {}), ...(scoreDrafts.get(u.id) || {}) });
  flush(`type:${u.id}:scores`); // bekleyen kaydirici degeri kategori degismeden gitsin
  const scores = defaultScores(key);
  for (const k of Object.keys(scores)) if (Number.isFinite(known[k])) scores[k] = known[k];
  const patch = { category: key, scores };
  // kullanicinin elle verdigi menzil ve ad korunur; kategori varsayilanidaysa yeni kategoriyi izler
  if (old && u.rangeKm === old.rangeKm) patch.rangeKm = cat.rangeKm;
  const was = old && categoryName(old.key);
  if (was && (typedName === was.name || typedName === was.nameEn || typedName === label(old))) Object.assign(patch, categoryName(key));
  return updateType(u.id, patch);
}

function categoryOptions() {
  return UNIT_GROUPS.map((g) => el('optgroup', { label: label(g) },
    ...UNIT_CATEGORIES.filter((c) => c.group === g.key).map((c) => el('option', { value: c.key }, label(c)))));
}

function targetsText(u) {
  const cat = unitCategory(u.category);
  if (!cat) return '';
  if (cat.fire === 'sensor') return t('Ateş etmez; menzilindeki dost birliklere keşif sağlar.', 'Does not fire; gives friendly units in range detection.');
  if (cat.fire === 'command') {
    return t('Ateş etmez; komuta alanındaki dost ikonların ateşini komuta puanına göre en çok %10 artırır. Düşerse bu ikonların ateşi %8 azalır (komuta kopukluğu).',
      'Does not fire; raises the fire of friendly icons in its command area by up to 10% depending on its command score. If it falls, those icons fire 8% less (command breakdown).');
  }
  // SPEC-v8 8: ikmal birligi
  if (cat.fire === 'support') {
    return t('Ateş etmez; ikmal alanındaki dost ikonların çatışmada harcadığı cephaneyi kapasiteye göre en çok %50 azaltır. Denge ayarı açıkken ikmal yalnız bu alandaki ikonlara verilir.',
      'Does not fire; cuts the ammunition friendly icons in its supply area spend in a battle by up to 50% depending on its capacity. With the balance setting on, only icons in this area can be resupplied.');
  }
  // SPEC-v9 1.3: elektronik harp
  if (cat.fire === 'jammer') {
    return t('Ateş etmez; karıştırma alanındaki düşman radar ve ağ sensörlerinin keşfini karıştırma puanına göre en çok 30 puan düşürür. Radar avında radar gibi aranır.',
      'Does not fire; lowers the detection of enemy radars and network sensors in its jamming area by up to 30 points depending on its jamming score. Radar hunts seek it out like a radar.');
  }
  // SPEC-v21: kamikaze IHA
  if (cat.fire === 'kamikaze') {
    return t('Her biri bir kez saldırır ve harcanır (Kamikaze saldırısı); menzilindeki düşmana, en çok araç ve gemiye dalar. Uçaksavar en çok, MANPADS ondan az, SAM daha az önler; gemi yakın savunmasıyla önler. Elektronik harp karıştırır, karşı tedbir puanı buna direnir. Kalkmamış muhimmat yerde araç gibi vurulabilir.',
      'Each one attacks once and is spent (kamikaze attack); it dives on enemies within range, mostly vehicles and ships. Anti-aircraft guns stop it best, MANPADS less, SAMs less still; ships stop it with their close-in defense. Electronic warfare jams it, and the countermeasures score resists that. Munitions not yet launched can be hit on the ground like vehicles.');
  }
  // SPEC-v21 2: ucak gemisi
  if (cat.fire === 'carrier') {
    // SPEC-v22 3: hava grubu ikonun birlik listesinde secilebilir; secilmezse v21 soyut hava grubu
    return t('Gemi yalnız yakın savunmasıyla kendisine dalan uçağa ve kamikazeye ateş eder. Hava grubunu ikonun birlik listesinde seçin (savaş uçağı, helikopter, İHA ve sayıları): her hava aracı kendi türüyle, kendi menzili ve puanlarıyla gemiden kalkar. Hava grubu seçilmezse soyut bir hava grubu uçak gibi saldırır; büyüklüğü komuta, vuruş gücü hasar puanından gelir. Hava savunması ve karşılama hava aracı düşürür, gemiyi batırmaz. Hava grubu uçak gibi cephane harcar; gemiyi ayrı bir deniz ikonunda tutun. Gemi kendisi büyük bir deniz hedefidir.',
      'The ship fires only its close-in defense at aircraft and kamikaze drones diving on it. Pick the air wing in the unit list of the icon (fighters, helicopters, drones and their counts): each aircraft takes off with its own type, range and scores. Without a chosen air wing an abstract air wing attacks like aircraft; its size comes from the command score, its striking power from damage. Air defense and interceptors shoot aircraft down but do not sink the ship. The air wing spends ammunition like aircraft; keep the carrier on a separate naval icon. The ship itself is a large naval target.');
  }
  const weights = u.targets || cat.targets;
  const names = Object.entries(weights).filter(([, w]) => w >= 0.3).sort((a, b) => b[1] - a[1])
    .map(([k]) => label(TARGET_CLASSES[k]));
  const main = t('Öncelikli hedef: {list}', 'Main targets: {list}', { list: names.join(', ') });
  // SPEC-v40 3: SAM ve ucaksavar gelen roketi ve fuzeyi de onler (havaya onceligi varsa)
  if ((cat.key === 'sam' || cat.key === 'aa_gun') && weights.air > 0) return `${main}. ${t('Gelen roket ve füzeyi de önler.', 'Also intercepts incoming rockets and missiles.')}`;
  return main;
}

// Kaydiriciyla esli sayi kutusu: yazilan deger kaydiriciyi surur, sinir disi deger sinira iner, bos kutu son degere doner.
// Birlikler bolumu (forces.js) de kullanir
export function numberBox(slider, { field, text, step, onLive, onCommit }) {
  const min = Number(slider.min);
  const max = Number(slider.max);
  const digits = (String(step).split('.')[1] || '').length; // adim 0,05 ise iki hane
  const read = () => {
    const n = Number(String(box.value).replace(',', '.'));
    if (String(box.value).trim() === '' || !Number.isFinite(n)) return null;
    return Math.min(max, Math.max(min, Number((Math.round(n / step) * step).toFixed(digits))));
  };
  const box = el('input.input.sm.insp-num.war-range-num', {
    type: 'number', min: slider.min, max: slider.max, step: String(step), inputMode: step < 1 ? 'decimal' : 'numeric',
    dataset: { field: `${field}.sayi` }, 'aria-label': text,
    oninput: () => {
      const n = read();
      if (n === null) return;
      slider.value = String(n);
      onLive(n);
    },
    onchange: () => {
      const n = read();
      box.value = String(n === null ? slider.value : n);
      if (n !== null) onCommit(n);
    },
  });
  box.value = slider.value;
  return box;
}

// SPEC-v47 C2: her puanin altinda ne ise yaradigi; cumleler motorun hesabindan uretilir ve ilk kart acilinca iner
let HINTS = null;
function scoreNote(u, attr) {
  const node = el('p.war-score-note', { dataset: { hint: `${u.id}.${attr}` } });
  const write = () => { node.textContent = HINTS.scoreHint(u, attr, balanceOf()); };
  if (HINTS) write();
  else import('./score-hints.js').then((m) => { HINTS = m; write(); }).catch((e) => console.error('[puan] aciklama yuklenemedi', e));
  return node;
}

function scoreRow(u, attr, onLive) {
  const draft = scoreDrafts.get(u.id);
  const value = Number((draft && draft[attr]) ?? (u.scores && u.scores[attr]) ?? 50);
  const text = label(UNIT_ATTRS[attr]);
  const field = `u.${u.id}.${attr}`;
  const input = el('input.insp-range', {
    type: 'range', min: '0', max: '100', step: '1', tabIndex: -1, dataset: { field }, 'aria-label': text, // Tab sayi kutulari arasinda gezer
    oninput: () => { box.value = input.value; onLive(attr, Number(input.value)); },
    onchange: () => sendScore(u.id, attr, Number(input.value)),
  });
  input.value = String(value);
  const box = numberBox(input, { field, text, step: 1, onLive: (n) => onLive(attr, n), onCommit: (n) => sendScore(u.id, attr, n) });
  return el('div.war-range', {}, el('span.war-range-label', {}, text), input, box, scoreNote(u, attr));
}

function typeBody(u, valueNodes) {
  const cat = unitCategory(u.category);
  const live = { ...u, scores: { ...(u.scores || {}), ...(scoreDrafts.get(u.id) || {}) } };
  const paint = () => {
    const v = fmtNum(combatValue(live), 1);
    valueNodes.forEach((n) => { n.textContent = v; });
  };
  const nameKey = `type:${u.id}:name`;
  const name = el('input.input.sm', {
    maxLength: 120, dataset: { field: `u.${u.id}.name` }, 'aria-label': t('Birlik adı', 'Unit name'),
    placeholder: t('ör. T-64, F-16', 'e.g. T-64, F-16'),
    oninput: () => {
      const val = name.value.trim();
      if (val) schedule(nameKey, () => updateType(u.id, typedTypeName(u, val)));
    },
    onblur: () => flush(nameKey),
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); flush(nameKey); } },
  });
  name.value = pick(u, 'name');
  const category = el('select.input.sm', {
    dataset: { field: `u.${u.id}.category` }, 'aria-label': t('Kategori', 'Category'),
    onchange: () => changeCategory(u, category.value, name.value.trim()),
  }, ...categoryOptions());
  category.value = u.category;

  const multField = `u.${u.id}.multiplier`;
  const mult = el('input.insp-range', {
    type: 'range', min: '0.1', max: '5', step: '0.1', tabIndex: -1, dataset: { field: multField }, 'aria-label': t('Çarpan', 'Multiplier'),
    oninput: () => { multBox.value = mult.value; live.multiplier = Number(mult.value); paint(); },
    onchange: () => updateType(u.id, { multiplier: Number(mult.value) }),
  });
  mult.value = String(Number.isFinite(u.multiplier) ? u.multiplier : 1);
  const multBox = numberBox(mult, {
    field: multField, text: t('Çarpan', 'Multiplier'), step: 0.1,
    onLive: (n) => { live.multiplier = n; paint(); },
    onCommit: (n) => updateType(u.id, { multiplier: n }),
  });

  // Karargahin menzili komuta alanidir (SPEC-v8 2. asama)
  const rangeText = cat && cat.fire === 'command' ? t('Komuta alanı (km)', 'Command area (km)')
    : cat && cat.fire === 'support' ? t('İkmal alanı (km)', 'Supply area (km)') // SPEC-v8 8
      : cat && cat.fire === 'jammer' ? t('Karıştırma alanı (km)', 'Jamming area (km)') : t('Menzil (km)', 'Range (km)'); // SPEC-v9 1.3
  const range = el('input.input.sm.insp-num', {
    type: 'text', inputMode: 'decimal', dataset: { field: `u.${u.id}.rangeKm` }, 'aria-label': rangeText,
    onchange: () => {
      const n = parseNumber(range.value); // v49 H-6: "1.500" bin bes yuz km
      if (n === null || n < 0 || n > MAX_RANGE_KM) {
        toast(t('Menzil 0 ile {n} km arasında olmalı.', 'The range must be between 0 and {n} km.', { n: fmtNum(MAX_RANGE_KM) }), 'error');
        range.value = inputText(u.rangeKm ?? 0);
        return;
      }
      updateType(u.id, { rangeKm: n });
    },
  });
  range.value = inputText(u.rangeKm ?? 0);

  // SPEC-v22 1.2: ucak gemisinin kapasitesi (gemi basina en cok hava araci); bos kutu varsayilana doner (alan kalkar)
  let wingMax = null;
  if (cat && cat.key === 'carrier') {
    const wingText = t('Gemi başına hava aracı (en çok)', 'Aircraft per ship (max)');
    const box = el('input.input.sm.insp-num', {
      type: 'number', min: '0', max: String(AIR_WING_MAX_LIMIT), step: '1', inputMode: 'numeric', dataset: { field: `u.${u.id}.airWingMax` },
      'aria-label': wingText, placeholder: String(AIR_WING_MAX_DEFAULT),
      title: t('Boş bırakılırsa {n}', 'Left empty: {n}', { n: AIR_WING_MAX_DEFAULT }),
      onchange: () => {
        const raw = String(box.value).trim();
        if (!raw) { updateType(u.id, { airWingMax: null }); return; }
        const n = Number(raw.replace(',', '.'));
        if (!Number.isInteger(n) || n < 0 || n > AIR_WING_MAX_LIMIT) {
          toast(t('Hava aracı sayısı 0 ile {n} arasında bir tam sayı olmalı.', 'The aircraft count must be a whole number between 0 and {n}.', { n: AIR_WING_MAX_LIMIT }), 'error');
          box.value = typeof u.airWingMax === 'number' ? String(u.airWingMax) : '';
          return;
        }
        updateType(u.id, { airWingMax: n });
      },
    });
    box.value = typeof u.airWingMax === 'number' ? String(u.airWingMax) : '';
    wingMax = el('label.war-field.inline', {}, el('span', {}, wingText), box);
  }

  const valueNode = el('strong');
  valueNodes.push(valueNode);
  paint();
  return el('div.war-type-body', {},
    el('div.war-field-row', {},
      el('label.war-field', {}, el('span', {}, t('Ad', 'Name')), name),
      el('label.war-field', {}, el('span', {}, t('Kategori', 'Category')), category)),
    el('div.war-scores', {}, ...(cat ? cat.attrs : []).map((attr) => scoreRow(u, attr, (k, v) => { live.scores[k] = v; paint(); }))),
    el('div.war-range', {}, el('span.war-range-label', {}, t('Çarpan', 'Multiplier')), mult, multBox),
    el('label.war-field.inline', {}, el('span', {}, rangeText), range),
    wingMax,
    el('div.war-value', {}, el('span', {}, t('Savaş değeri', 'Combat value')), valueNode),
    el('div.war-note', {}, targetsText(u)),
    el('div.war-type-actions', {},
      el('button.btn.sm', { type: 'button', onclick: () => duplicateType(u) }, t('Çoğalt', 'Duplicate')),
      el('button.btn.sm.danger', { type: 'button', onclick: () => removeType(u) }, t('Sil', 'Delete'))));
}

function typeCard(u, use) {
  const open = openCards.has(u.id);
  const used = use.types.get(u.id) || 0;
  const value = el('span.war-type-value', { title: t('Savaş değeri', 'Combat value') });
  const toggle = () => {
    if (openCards.has(u.id)) openCards.delete(u.id); else openCards.add(u.id);
    render(true);
  };
  const valueNodes = [value];
  const node = el(`div.war-type${open ? '.open' : ''}`, {},
    markLocal(el('button.war-type-head', { type: 'button', 'aria-expanded': open ? 'true' : 'false', dataset: { field: `u.${u.id}.head` }, onclick: toggle },
      svgIcon(open ? 'caretDown' : 'caretRight', 'war-caret'),
      el('span.war-type-names', {},
        el('span.war-type-name', {}, unitTypeName(u)),
        el('span.war-type-cat', {}, used
          ? t('{cat} · {n} öğede', used === 1 ? '{cat} · on 1 item' : '{cat} · on {n} items', { cat: categoryLabel(u.category), n: used })
          : categoryLabel(u.category))),
      value)));
  if (open) node.append(typeBody(u, valueNodes));
  else value.textContent = fmtNum(combatValue(u), 1);
  return node;
}

function catalogSection(use) {
  const list = store.raw.unitTypes || [];
  const start = el('select.input.sm.war-start', {
    dataset: { field: 'startCategory' }, 'aria-label': t('Kategoriden başlat', 'Start from a category'),
    onchange: () => {
      const key = start.value;
      start.value = '';
      if (key) createType(key);
    },
  }, el('option', { value: '' }, t('Kategoriden başlat…', 'Start from a category…')), ...categoryOptions());
  // SPEC-v20 3: sifirdan olusturmanin (yukaridaki secim) yaninda ek yol; pencere ve veri ilk tiklamada yuklenir
  const fromCatalog = el('button.btn.sm.war-from-catalog', {
    type: 'button', dataset: { field: 'act.fromCatalog' }, onclick: () => openReadyCatalog(),
  }, t('Hazır katalogdan ekle', 'Add from the ready catalog'));
  const groups = [];
  for (const g of UNIT_GROUPS) {
    const inGroup = list.filter((u) => (unitCategory(u.category) || {}).group === g.key)
      .sort((a, b) => pick(a, 'name').localeCompare(pick(b, 'name'), t('tr', 'en')));
    if (!inGroup.length) continue;
    groups.push(el('div.war-sub', {}, label(g)), ...inGroup.map((u) => typeCard(u, use)));
  }
  const empty = list.length ? null : emptyState('layers', t('Katalog boş', 'The catalog is empty'), t('Birlik türleri burada tanımlanır: ad verin (T-64, F-16) ve 100 üzerinden puanlayın. Puanlar kategoriye göre değişir; adlar ve puanlar size aittir.',
    'Unit types are defined here: name them (T-64, F-16) and score them out of 100. The scores depend on the category; the names and scores are yours.'));
  const inUse = list.filter((u) => use.types.get(u.id)).length;
  return sectionBox('catalog', {
    title: t('Birlik kataloğu', 'Unit catalog'), count: list.length,
    sum: list.length ? t('{n} tür · {k} kullanımda', '{n} types · {k} in use', { n: list.length, k: inUse }) : '',
  }, el('div.war-catalog-start', {}, start, fromCatalog), empty, ...groups);
}

// Hazir katalog penceresi (SPEC-v20 3, panels/war-catalog.js): modul ve veri yalniz burada, ilk acilista yuklenir
async function openReadyCatalog() {
  let mod;
  try {
    mod = await import('./war-catalog.js');
  } catch {
    toast(t('Hazır katalog açılamadı. Sayfayı yenileyip yeniden deneyin.', 'The ready catalog could not be opened. Reload the page and try again.'), 'error');
    return;
  }
  const ids = await mod.openCatalogWindow();
  if (ids.length === 1) { openCards.add(ids[0]); render(true); }
}

// ---------------------------------------------------------------- catismalar

// last: en yeni rapor; E kisayolunun fare yolu (SPEC-v25 10.1)
function battleRow(b, last = false) {
  return el('div.war-battle', {},
    markLocal(el('button.war-battle-main', { type: 'button', title: last ? t('Son çatışma raporunu aç ({key})', 'Open the last battle report ({key})', { key: hintOf('lastReport') }) : undefined, onclick: () => openReport(b) },
      el('span.war-battle-title', {}, frontTitle(b) || reportTitle(b) || t('Çatışma', 'Battle')),
      el('span.war-battle-sum', {}, reportSummary(b)),
      el('span.war-battle-meta', {},
        reportStamp(b),
        b.mode === 'strike' ? el('span.war-chip', {}, strikeKindText(b)) : null,
        b.applied ? el('span.war-chip.on', {}, t('Uygulandı', 'Applied')) : el('span.war-chip.war-chip-open', {}, t('Uygulanmadı', 'Not applied'))))),
    el('button.icon-btn.danger', {
      type: 'button', title: t('Raporu sil', 'Delete report'), 'aria-label': t('Raporu sil', 'Delete report'),
      onclick: async () => {
        // SPEC-v15 4: uygulanmis rapor silinince bilancodan da cikar; onay bunu soyler
        const text = b.applied
          ? t('Bu rapor silinsin mi? Haritaya uygulanmış sonuçlar geri alınmaz; rapor bilançodan çıkar.', 'Delete this report? Results already applied to the map are not undone; the report leaves the tally.')
          : t('Bu rapor silinsin mi? Haritaya uygulanmış sonuçlar geri alınmaz.', 'Delete this report? Results already applied to the map are not undone.');
        if (await confirmBox(text, { okLabel: t('Sil', 'Delete'), danger: true })) deleteReport(b.id);
      },
    }, svgIcon('trash')));
}

// SPEC-v44 1.6: 50 rapor disina dusen uygulanmis catismalar; kapali kutuda kucuk satirlar (acilmaz, yalniz toplam)
let oldOpen = false;
function oldBattles(list) {
  if (!list.length) return null;
  const sum = (b, k) => [...b.total.rows, ...(b.total.joint || [])].reduce((n, x) => n + (Number(x[k]) || 0), 0);
  const line = (b) => [
    fmtGameDate(b.gameDate) || (b.createdAt ? fmtWhen(b.createdAt) : ''),
    ['personnel', 'vehicles', 'civilians'].some((k) => sum(b, k)) ? '' : t('kayıp yok', 'no losses'),
    ...[['personnel', '{n} asker', '{n} troops', '1 soldier'], ['vehicles', '{n} araç', '{n} vehicles', '1 vehicle'], ['civilians', '{n} sivil', '{n} civilians', '1 civilian']]
      .map(([k, tr, en, one]) => { const n = sum(b, k); return n ? t(tr, n === 1 ? one : en, { n: fmtNum(n) }) : ''; }),
  ].filter(Boolean).join(' · ');
  return el('details.war-battle-olds', { open: oldOpen, ontoggle: (e) => { oldOpen = e.currentTarget.open; } },
    el('summary', { dataset: { field: 'battles.old' } }, t('Eski çatışmalar ({n})', 'Older battles ({n})', { n: list.length })),
    el('p.war-note', {}, t('Bu çatışmaların ayrıntılı raporu silindi; toplamları bilançoda sayılır.', 'The full reports of these battles were deleted; the tally still counts their totals.')),
    ...list.map((b) => el('div.war-battle-old', {}, el('b', {}, reportTitle(b) || t('Çatışma', 'Battle')), el('span', {}, line(b)))));
}

// Catisma icin en az iki faction gerekir; o zamana kadar sekme kurulum asamasindadir (SPEC-v10 BM-1)
const setupStage = () => factionList().length < 2;

function battlesSection() {
  const all = [...(store.raw.battles || [])].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const list = all.filter((b) => !b.total);
  const last = list[0];
  const sum = last
    ? t('son: {title} · {time}', 'last: {title} · {time}', { title: frontTitle(last) || reportTitle(last) || t('Çatışma', 'Battle'), time: last.createdAt ? fmtWhen(last.createdAt) : '' })
      .replace(/ · $/, '')
    : '';
  let empty = null;
  if (!list.length) {
    empty = setupStage()
      ? emptyState('target', t('Henüz çatışma yok', 'No battles yet'),
        t('Çatışma, ordusu olan iki taraf arasında olur. Önce "Taraflar ve ilişkileri" bölümünde en az iki taraf ekleyin.',
          'A battle is fought between two parties that have an army. First add at least two parties in the "Parties and relations" section.'),
        addPartyButton())
      : emptyState('target', t('Henüz çatışma yok', 'No battles yet'),
        t('Haritadaki bir ikona sağ tıklayıp "Çatışma başlat…" da seçebilirsiniz.', 'You can also right-click an icon on the map and choose "Start a battle…".'));
  }
  return sectionBox('battles', { title: t('Çatışmalar', 'Battles'), count: all.length, sum },
    list.length ? el('div.war-battles', {}, ...list.map((b, i) => battleRow(b, i === 0))) : empty, oldBattles(all.filter((b) => b.total)));
}

// ---------------------------------------------------------------- cizim

// Panel basligi (SPEC-v10 BM-8, asama 2 duzeltme G2-2): oteki sekmelerle ayni iki basamak; eylemler bolum basliklarinda kalir.
// Alt satir yalniz sayilar; son simulasyon zamani ipucunda (v24 duzeltme G-5: dar bantta kesiliyordu). Veri signature'da
function paneHead() {
  const list = store.raw.battles || [];
  const nf = factionList().length;
  const last = list.reduce((m, b) => Math.max(m, Number(b.createdAt) || 0), 0);
  const parts = [
    t('{n} çatışma', list.length === 1 ? '1 battle' : '{n} battles', { n: list.length }),
    t('{n} taraf', nf === 1 ? '1 party' : '{n} parties', { n: nf }),
  ];
  const tip = last ? [...parts, t('son simülasyon: {time}', 'last simulation: {time}', { time: fmtWhen(last) })].join(' · ') : '';
  return el('div.pane-head.zm-pane-head.war-pane-head', {},
    el('h3.pane-title', {}, t('Savaş', 'War')),
    store.isPreviewing() ? null : el('div.zm-pane-actions', {}, battleActions()),
    el('p.zm-pane-sub', { title: tip || undefined }, parts.join(' · ')));
}

// Bolum bandinin eylemi (v24): "Yeni catisma" ve yaninda "Uzaktan vur". SPEC-v36 6.6: yazisiz ok simgesi yerine yazili dugme
function battleActions() {
  return el('div.war-battle-actions', {},
    el('button.btn.sm.war-strike-btn', {
      type: 'button', title: t('Uzaktan vur', 'Ranged strike'), 'aria-label': t('Uzaktan vur', 'Ranged strike'), onclick: () => openStrikeDialog(),
    }, svgIcon('arrow'), el('span.war-strike-label', {}, t('Uzaktan vur', 'Ranged strike'))),
    el('button.btn.sm.primary', { type: 'button', onclick: () => openBattleDialog() }, svgIcon('plus'), ` ${t('Yeni çatışma', 'New battle')}`));
}

// Savas sekmesinin iki kumesi (v24): oyun sirasinda acilanlar ve bir kez kurulanlar
function clusterHead(text) {
  return el('h4.war-cluster', {}, text);
}

// SPEC-v17 B (U-3): tur onizlemesinde panel canli veriyi okur; icerik yerine tek satir not (harita turu gosterir)
function previewNote() {
  return el('div.zm-rp-war-note', { role: 'note' },
    t('Savaş paneli canlı durumu gösterir; önizleme yalnız haritadadır.', 'The War panel shows the live state; the preview is only on the map.'));
}

function render(force = false) {
  if (!root) return;
  if (store.isPreviewing()) {
    if (lastSig !== 'preview') { clear(root); root.append(paneHead(), previewNote()); }
    lastSig = 'preview';
    return;
  }
  if (!fullAdmin()) {
    if (root.firstChild) clear(root);
    lastSig = '';
    return;
  }
  if (root.hidden && !force) return;
  const use = usage();
  const sig = signature(use);
  if (!force && sig === lastSig) return;
  if (!force && (selectOpen || pointerDown)) { deferred = true; return; }
  deferred = false;
  const active = document.activeElement;
  let focus = null;
  if (active && root.contains(active) && active.dataset && active.dataset.field) {
    focus = { field: active.dataset.field, value: active.value, start: active.selectionStart, end: active.selectionEnd };
  }
  const scroll = root.scrollTop;
  clear(root);
  // SPEC-v10 BM-1: catismalar once; kurulum asamasinda (ikiden az faction) factionlar en ustte
  const battles = battlesSection();
  const factions = factionsSection(use);
  root.append(paneHead());
  root.append(...(setupStage() ? [factions, battles] : [battles, factions]),
    intelSection(), conditionsSection(), catalogSection(use), balanceSection());
  // SPEC-v15 4: Bilanco catismalarin hemen altinda; kurulum asamasinda (ikiden az faction) yok
  if (!setupStage()) battles.after(tallySection({ sectionBox, helpHint, emptyState, svgIcon }));
  // v24: kume basliklari. Siralama degismez; ilk kume ilk bolumden, ikincisi kosullardan once
  (setupStage() ? factions : battles).before(clusterHead(t('Oyun', 'Play')));
  root.querySelector('[data-sec="conditions"]').before(clusterHead(t('Kurulum', 'Setup')));
  const pocket = pocketStrip(() => render(true));
  if (pocket) battles.before(pocket);
  root.scrollTop = scroll;
  lastSig = sig;
  syncOffline();
  if (!focus) return;
  const target = root.querySelector(`[data-field="${CSS.escape(focus.field)}"]`);
  if (!target) return;
  const textual = target.tagName === 'INPUT' && ['text', 'number'].includes(target.type);
  if (textual) target.value = focus.value;
  target.focus({ preventScroll: true });
  if (textual && focus.start !== null && focus.start !== undefined) {
    try { target.setSelectionRange(focus.start, focus.end); } catch { /* number girdisi secim desteklemez */ }
  }
}

function resume() {
  if (deferred && !selectOpen && !pointerDown) render();
}

// Baglanti yokken (ogle birlesmesi; Ozellikler paneli kalibi, inspector.js syncOffline): paneldeki her denetim sunucuya
// yazar ya da sunucuda hesaplanir (catisma, tarama), bu yuzden hepsi pasif olur. Istisna markLocal ile isaretli olanlar:
// raporu acma, birlik turu kartini acip kapama, haritada gosterme. Zaten kapali denetime dokunulmaz (offline.js kurali).
export function warOfflineKeepsEnabled(node) {
  return !node || isLocalControl(node);
}

function syncOffline() {
  if (!root) return;
  const offline = !store.connected;
  for (const node of root.querySelectorAll('button, select, input, textarea')) {
    if (warOfflineKeepsEnabled(node)) continue;
    setOfflineDisabled(node, offline);
  }
}

export function initWarPanel() {
  root = document.getElementById('panel-war');
  if (!root) return;
  store.on('change', (d) => {
    if (d && d.meta) return; // kayit saati ve cevrimici listesi Savas panelini degistirmez
    if (!d || d.full || d.war || d.items || d.session || d.profiles || d.groups) render();
  });
  store.on('leftTab', (key) => { if (key === 'war') render(); });
  store.on('viewAs', () => render(true));
  store.on('siege', () => render());
  store.on('connection', syncOffline);
  root.addEventListener('mousedown', (e) => { if (e.target && e.target.tagName === 'SELECT') selectOpen = true; });
  root.addEventListener('change', () => { selectOpen = false; setTimeout(resume, 0); });
  root.addEventListener('focusout', () => { selectOpen = false; setTimeout(resume, 0); });
  root.addEventListener('pointerdown', (e) => { if (e.target && e.target.type === 'range') pointerDown = true; });
  window.addEventListener('pointerup', () => { if (pointerDown) { pointerDown = false; setTimeout(resume, 0); } });
  render();
}

export const init = initWarPanel;
