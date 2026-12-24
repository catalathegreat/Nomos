// Zorby Map: kurgusal Model BM kriz haritasi. Coklu secim paneli #multisel (SPEC-v16 3.1, kol A1). Zararsiz arayuz kodu.
// SPEC-v25 7.2: baslik (Odaklan, Onceki, Sonraki, Secimi temizle), birlik ozeti, birlik eylemleri (unit-actions.js kaydi), sonra
// kapanir "Oteki toplu eylemler" izgarasi, Kaydir ve oge listesi.
// Sag panelde "{n} oge secili", tur dokumu, "Secimi temizle", toplu eylemler (Kimler gorebilir, Durum, Taraf (SPEC-v37 2.9;
// v38: renk etiketi satirlari tamamen kalkti; v38 Kisim 2: ok, cizgi, alan ve menzil tarafin rengini alir), Katmana tasi: var olan items:bulkUpdate; Kaydir: items:move; Kopyala, Kes, Sil) ve oge listesi (Odaklan, Secimden
// cikar). Coklu secim varken Ozellikler (#inspector) bostur, sag paneli inspector.js acar (setOpen(store.hasMulti()));
// #multisel'in kendi hidden'ini bu modul yonetir. Telefonda sag panel alt sayfadir (map.css), eylemler iki sutun.
// Ekran okuyucu: govdeye eklenen gorunmez role="status" bolge (#multisel gizlenince de duyuru gitsin). Odak calinmaz.
// Disa acik kayit noktasi: registerMultiAction(fn) -> fn({ ids }) dugum ya da null; eylem izgarasinin sonuna girer
// (kol A3 Cogalt dugmesini buradan ekler).
import { t, pick, label } from '/shared/i18n.js';
import { STATUSES } from '/shared/schema.js';
import { el, clear, modal, guard, toast } from '../ui.js';
import { popupMenu } from '../map.js';
import { markWrite, syncOfflineControls } from '../offline.js';
import { itemTitle, focusItem } from '../render.js';
import { statusKeysFor, itemTypeLabel } from './inspector.js';
import { forceStats, fmtNum, unitTypeName } from '../unit-text.js';
import { modLabel, isMac } from '../modkey.js';
import { hintOf } from '../shortcuts.js';
import { focusSelection, isUnit, canSplit, stepUnit, unitActionGroups } from '../unit-actions.js';
import { upkeepBar } from '../upkeep.js';
import { partyVisibilityPicker, intelUnion } from './party-visibility.js';
import { armyCards } from './party-place.js';
import { costNow, costModule } from './forces.js'; // SPEC-v46 1: secimin aylik gideri
import { orderParties, rememberRecentParty } from '../icons.js';
import { closedToOwnSide, isCommand, revealPlan } from '/shared/command.js';
import { takesPartyStyle, styleParty } from '/shared/party.js';
import {
  toggleItem, clearSelection, nudgeSelection, copySelection, cutSelection, deleteSelection, moveSelectionToLayer,
} from '../multisel.js';

let ctx = null;
let store = null;
let root = null;
let live = null;
let lastCount = 0;

// ---------------------------------------------------------------- disa acik kayit noktasi

const extraActions = [];
// fn({ ids }) -> Node ya da null. Hata atan saglayici yutulur. Doner: kaydi silen islev
export function registerMultiAction(fn) {
  if (typeof fn !== 'function') return () => {};
  extraActions.push(fn);
  if (root) render(true);
  return () => {
    const i = extraActions.indexOf(fn);
    if (i >= 0) extraActions.splice(i, 1);
    if (root) render(true);
  };
}

function extraNodes(ids) {
  const out = [];
  for (const fn of extraActions) {
    try {
      const node = fn({ ids: [...ids] });
      if (node) out.push(node);
    } catch (e) {
      console.error('[multisel] eylem saglayicisi hata verdi', e);
    }
  }
  return out;
}

// ---------------------------------------------------------------- saf yardimcilar

const KIND_WORDS = {
  marker: ['ikon', 'marker', 'markers'],
  state: ['ülke', 'country', 'countries'],
  polygon: ['alan', 'area', 'areas'],
  line: ['çizgi', 'line', 'lines'],
  arrow: ['ok', 'arrow', 'arrows'],
  circle: ['menzil', 'range', 'ranges'],
  label: ['metin', 'text', 'texts'],
};

// "4 ikon, 1 alan, 1 ok" / "4 markers, 1 area, 1 arrow" (KIND_WORDS sirasiyla)
export function kindSummary(items) {
  const counts = new Map();
  const kind = (it) => (it.type === 'polygon' && it.kind === 'state' ? 'state' : it.type);
  for (const it of Array.isArray(items) ? items : []) if (it) counts.set(kind(it), (counts.get(kind(it)) || 0) + 1);
  const parts = [];
  for (const [type, w] of Object.entries(KIND_WORDS)) {
    const n = counts.get(type);
    if (n) parts.push(t('{n} {w}', '{n} {w}', { n, w: t(w[0], n === 1 ? w[1] : w[2]) }));
  }
  return parts.join(', ');
}

export function countTitle(n) {
  return t('{n} öğe seçili', n === 1 ? '{n} item selected' : '{n} items selected', { n });
}

// Durum yongasinin uygulanacagi ogeler (ok, cizgi ve metne yalniz anlamli durumlar; inspector ile ayni kural)
export function statusTargets(items, key) {
  const yes = [];
  const no = [];
  for (const it of Array.isArray(items) ? items : []) (statusKeysFor(it.type, 'active').includes(key) ? yes : no).push(it);
  return { ids: yes.map((it) => it.id), skipped: no.length };
}

// Ortak deger: hepsi ayniysa o, degilse null ("Karisik")
function common(items, fn) {
  let first;
  for (let i = 0; i < items.length; i++) {
    const v = fn(items[i]);
    if (i === 0) first = v;
    else if (v !== first) return null;
  }
  return items.length ? first : null;
}

// 7.2 birlik ozeti. items: secili ogeler; types: Map kimlik -> tur. Birlik yoksa null. Doner: { n, count, value, rows: [{ typeId, count }],
// party: kimlik | '' | null (karisik), command: kimlik | '' | null (karisik) }. rows coktan aza, sayisi 0 olan yok
export function unitSummary(items, stats = forceStats) {
  const units = (Array.isArray(items) ? items : []).filter((it) => isUnit(it) || canSplit(it));
  if (!units.length) return null;
  const counts = new Map();
  const wings = []; // ucak gemisi satirlari oldugu gibi: hava grubu degere girer
  for (const it of units) {
    for (const x of Array.isArray(it.forces) ? it.forces : []) {
      const n = Math.max(0, Number(x && x.count) || 0);
      if (!n) continue;
      counts.set(x.typeId, (counts.get(x.typeId) || 0) + n);
      if (Array.isArray(x.embarked)) wings.push(x);
    }
  }
  const plain = new Map(counts);
  for (const x of wings) plain.set(x.typeId, plain.get(x.typeId) - x.count);
  const total = stats({ forces: [...[...plain].map(([typeId, count]) => ({ typeId, count })), ...wings] });
  return {
    n: units.length, count: total.count, value: total.value,
    rows: [...counts].map(([typeId, count]) => ({ typeId, count })).sort((a, b) => b.count - a.count),
    party: common(units, (it) => it.factionId || ''),
    command: common(units, (it) => it.commandId || ''),
  };
}

// ---------------------------------------------------------------- eylemler

function selectedItems() {
  const v = store.view();
  return store.selectedItemIds().map((id) => v.itemsById.get(id)).filter(Boolean);
}

const VIS_MODES = () => [
  // SPEC-v28 6: secenek her yerde "Katman gibi"
  ['inherit', t('Katman gibi', 'Same as layer')],
  ['public', t('Herkes', 'Everyone')],
  ['admin', t('Sadece Kriz Masası', 'Crisis Staff only')],
  ['custom', t('Seçili taraflar…', 'Selected parties…')],
];

function bulk(patch, ids = store.selectedItemIds()) {
  if (!ids.length) return Promise.resolve(undefined);
  return guard(ctx.op('items:bulkUpdate', { ids, patch }));
}

async function openCustomVisibility(items) {
  const groups = [...(store.raw.groups || [])];
  const first = items[0] && items[0].visibility && items[0].visibility.mode === 'custom' ? items[0].visibility : null;
  const box = (list, chosen) => list.map((x) => {
    const cb = el('input', { type: 'checkbox', value: x.id, checked: !!(chosen && chosen.includes(x.id)) });
    return { cb, node: el('label.check', {}, cb, el('span', {}, pick(x, 'name'))) };
  });
  const gs = box(groups, first && first.allowedGroups);
  // v24: tarafin tek satiri; secimdeki bir ikon bir tarafa istihbaratla aciksa o tarafin toplu kutusu kapalidir
  const parties = partyVisibilityPicker({ state: store.raw, profileIds: (first && first.allowedProfiles) || [], item: intelUnion(items), prefix: 'mvis' });
  const body = el('div.zm-msel-vis', {},
    el('p.muted', {}, t('{n} öğeyi yalnız işaretlenen gruplar ve taraflar görür.', '{n} items are seen only by the ticked groups and parties.', { n: items.length })),
    el('div.check-cols', {},
      el('div', {}, el('div.col-title', {}, t('Kabineler (grup)', 'Cabinets (groups)')), gs.length ? gs.map((x) => x.node) : el('small.muted', {}, t('Kabine yok', 'No cabinets'))),
      el('div', {}, el('div.col-title', {}, t('Taraflar', 'Parties')), parties.node)));
  const v = await modal({
    title: t('Kimler görebilir?', 'Who can see this?'),
    body,
    actions: [{ label: t('Vazgeç', 'Cancel'), value: null }, { label: t('Uygula', 'Apply'), kind: 'primary', value: 'ok' }],
  });
  if (v !== 'ok') return;
  await bulk({ visibility: {
    mode: 'custom',
    allowedProfiles: parties.ids(),
    allowedGroups: gs.filter((x) => x.cb.checked).map((x) => x.cb.value),
  } });
}

function visibilityMenu(anchor) {
  const items = selectedItems();
  const cur = common(items, (it) => (it.visibility && it.visibility.mode) || 'inherit');
  popupMenu(anchor, VIS_MODES().map(([mode, text]) => ({
    label: text,
    checked: mode === cur,
    onClick: () => (mode === 'custom' ? openCustomVisibility(items) : bulk({ visibility: { mode } })),
  })).concat(ownSideRow(items.map((it) => it.id))));
}

// SPEC-v49 P-3: kendi tarafinin gormedigi birlikler varsa tek satir; her birlik yalniz kendi tarafina acilir
function ownSideRow(ids) {
  if (store.isViewingAs()) return [];
  const shut = closedToOwnSide(store.raw, ids);
  const n = shut.hidden.length + shut.approx.length;
  return n ? [{ label: t('Kendi tarafı görsün ({n})', 'Show to their own party ({n})', { n: fmtNum(n) }), onClick: () => showToOwnSide(ids) }] : [];
}
async function showToOwnSide(ids) {
  const r = await guard(ctx.op('items:bulkUpdate', { ids, reveal: { key: revealPlan(store.raw, ids).key } }));
  if (r !== undefined) toast(t('{n} birliği artık kendi tarafı görüyor', r.count === 1 ? '{n} unit is now seen by its own party' : '{n} units are now seen by their own party', { n: fmtNum(r.count) }), 'ok');
}

function statusMenu(anchor) {
  const items = selectedItems();
  const cur = common(items, (it) => it.status || 'active');
  const rows = STATUSES.map((s) => {
    const { ids, skipped } = statusTargets(items, s.key);
    return {
      label: skipped ? t('{s} ({n} öğeye uygulanmaz)', '{s} (not applied to {n} items)', { s: label(s), n: skipped }) : label(s),
      checked: s.key === cur,
      disabled: !ids.length,
      onClick: () => bulk({ status: s.key }, ids),
    };
  });
  popupMenu(anchor, [{ note: t('Ok, çizgi ve metne yalnız Aktif, Planlanan ve Doğrulanmamış uygulanır.', 'Arrows, lines and text take only Active, Planned and Unverified.') }, ...rows]);
}

// SPEC-v37 2.9: toplu "Taraf". Isaretler tarafa baglanir. SPEC-v38 Kisim 2: ok, cizgi, alan ve menzil tek oge panelindeki
// taraf cipi gibi yalniz tarafin rengini alir (factionId yazilmaz); "Tarafsiz" yalniz bir tarafin rengini tasiyani griye boyar;
// metin atlanir. Komutanlik kurallari tek ikonda pencereyle sorulur (command-dialog.js changeFactionDialog); toplu yolda baglisi
// olan komutanlik ve komutanliga bagli birlik atlanir ve bildirilir (panelden tek tek degisir). Sunucu items:bulkUpdate
// { factionId } ayni kurali uygular (server/ops.js); hepsi tek islem, tek geri al adimi.
const factionsNow = () => store.raw.factions || [];
const CUSTOM = '(ozel renk)'; // partyNow: tarafsiz da olmayan ozel renkli ok/alan

// Ogenin taraf anahtari: isarette factionId ('' tarafsiz); ok/cizgi/alanda rengini tasidigi taraf, notr gri '' ya da null (ozel renk)
function partyKeyOf(it) {
  if (it.type === 'marker') return it.factionId || '';
  return styleParty(it, factionsNow());
}

export function partyTargets(items, factionId, all = store.raw.items || []) {
  const fid = factionId || '';
  const ids = [];
  let held = 0;
  let skipped = 0;
  for (const it of Array.isArray(items) ? items : []) {
    if (it && takesPartyStyle(it)) {
      const key = partyKeyOf(it);
      if (fid ? key !== fid : key) ids.push(it.id); // tarafsiz: yalniz bir tarafin rengini tasiyan
      continue;
    }
    if (!it || it.type !== 'marker') { skipped++; continue; }
    if ((it.factionId || '') === fid) continue;
    if (it.commandId || (isCommand(it) && all.some((x) => x && x.commandId === it.id))) { held++; continue; }
    ids.push(it.id);
  }
  return { ids, held, skipped };
}

async function setParty(factionId, items) {
  const { ids, held } = partyTargets(items, factionId);
  if (held) {
    toast(t('{n} komutanlık ya da komutanlığa bağlı birlik atlandı; tarafını panelden tek tek değiştirin.',
      held === 1 ? '{n} command or attached unit was skipped; change its party in the panel.' : '{n} commands or attached units were skipped; change their party in the panel one by one.', { n: held }), 'warn', 6000);
  }
  if (!ids.length) return undefined;
  const r = await bulk({ factionId: factionId || '' }, ids);
  // v38 T3/T5: onaylanan secim ciplerle ortak "son secilen" listesine yazilir (guard hatada undefined doner: yazilmaz)
  if (r !== undefined && factionId) rememberRecentParty(factionId);
  return r;
}

// Secimin ortak tarafi: undefined (tarafa uygun oge yok), null (karisik), CUSTOM (hepsi ozel renk), '' (tarafsiz) ya da taraf kimligi
function partyNow(items) {
  const marks = items.filter((it) => it.type === 'marker' || takesPartyStyle(it));
  if (!marks.length) return undefined;
  return common(marks, (it) => { const k = partyKeyOf(it); return k === null ? CUSTOM : k; });
}

function partyText(items) {
  const cur = partyNow(items);
  if (cur === undefined) return '';
  if (cur === null) return t('Karışık', 'Mixed');
  if (cur === CUSTOM) return t('Özel renk', 'Custom color');
  if (!cur) return t('Tarafsız', 'Unaligned');
  const f = (store.raw.factions || []).find((x) => x.id === cur);
  return f ? f.name || t('(adsız taraf)', '(unnamed party)') : '';
}

function partyMenu(anchor) {
  const items = selectedItems();
  const cur = partyNow(items);
  const row = (fid, name) => {
    const { ids, held } = partyTargets(items, fid);
    return {
      label: held ? t('{p} ({n} atlanır)', '{p} ({n} skipped)', { p: name, n: held }) : name,
      checked: fid === cur,
      disabled: !ids.length,
      onClick: () => setParty(fid, items),
    };
  };
  // v38 T3: sira taraf cipleriyle ayni: "Tarafsiz", son secilen en cok 3 taraf (en yenisi once), sonra kalanlar kendi sirasiyla
  const cards = orderParties(armyCards());
  popupMenu(anchor, [
    { note: t('İkonlar tarafa bağlanır; ok, çizgi ve alan tarafın rengini alır.', 'Icons join the party; arrows, lines and areas take its color.') },
    row('', t('Tarafsız', 'Unaligned')),
    ...cards.map((c) => row(c.factionId, pick(c, 'name') || t('(adsız taraf)', '(unnamed party)'))),
    cards.length ? null : { note: t('Ordusu olan taraf yok. Taraflar sekmesinden ekleyin.', 'No party has an army yet. Add one in the Parties tab.') },
  ]);
}

function layerMenu(anchor) {
  const items = selectedItems();
  const cur = common(items, (it) => it.layerId);
  popupMenu(anchor, store.view().layers.map((l) => ({
    label: l.locked ? t('{name} (kilitli)', '{name} (locked)', { name: pick(l, 'name') }) : pick(l, 'name'),
    checked: l.id === cur,
    disabled: !!l.locked || l.id === cur,
    onClick: () => moveSelectionToLayer(l.id),
  })));
}

// ---------------------------------------------------------------- cizim

// kbd: alt satir klavye kisayolu (dokunmatik ekranda gizlenir, multisel.css; R3-13)
function actionBtn(key, text, onClick, { menu = false, sub = '', cls = '', kbd = false } = {}) {
  return markWrite(el(`button.btn.sm.zm-msel-btn${cls}`, {
    type: 'button', dataset: { mselKey: key }, 'aria-haspopup': menu ? 'menu' : null,
    onclick: (e) => onClick(e.currentTarget),
  }, el('span.zm-msel-btn-label', {}, text), sub ? el(`span.zm-msel-btn-sub${kbd ? '.zm-msel-kbd' : ''}`, {}, sub) : null));
}

function nudgeBtn(dir, glyph, aria) {
  return markWrite(el('button.btn.zm-msel-nudge', {
    type: 'button', dataset: { mselKey: `nudge-${dir}` }, title: aria, 'aria-label': aria,
    onclick: () => nudgeSelection(dir),
  }, el('span', { 'aria-hidden': 'true' }, glyph)));
}

function listRow(it) {
  const name = itemTitle(it);
  return el('li.zm-msel-row', { dataset: { id: it.id } },
    el('span.zm-msel-row-type', {}, itemTypeLabel(it.type)),
    el('span.zm-msel-row-name', { title: name }, name),
    el('button.btn.sm.ghost.zm-msel-focus', {
      type: 'button', dataset: { mselKey: `focus-${it.id}` }, 'aria-label': t('"{name}" öğesine odaklan', 'Focus on "{name}"', { name }),
      // yalniz uc: coklu secim bozulup yeniden kurulmaz, odak dugmede kalir (R4-5)
      onclick: () => focusItem(it.id, { select: false }),
    }, t('Odaklan', 'Focus')),
    el('button.btn.sm.ghost.zm-msel-drop', {
      type: 'button', dataset: { mselKey: `drop-${it.id}` }, 'aria-label': t('"{name}" öğesini seçimden çıkar', 'Remove "{name}" from the selection', { name }),
      onclick: () => toggleItem(it.id),
    }, t('Seçimden çıkar', 'Remove')));
}

// v19 teknik (SPEC-v18 10.5): satir imzasi tur ve ad. Kaydir ya da konum yamasi imzayi degistirmez, satir yerinde kalir
function rowSignature(it) {
  return `${it.type}\n${itemTitle(it)}`;
}

let lastSig = '';
let listOpen = null;
const SUMMARY_TYPES = 4; // ozette adi yazan tur sayisi
// v19 teknik: kalici panel iskeleti ve ogeye anahtarli satirlar (harita paneli artimli cizimiyle ayni desen, layers.js).
// 500 oge seciliyken secili bir ogenin kendisi degisince panel 500 satiri bastan kuruyordu (12-24 ms, Kaydir'da
// 83-103 ms; docs/denetim/v19-2026-11-22/uygulama-teknik.md). Artik yalniz imzasi degisen satir yeniden kurulur; ust
// bloklar (baslik, eylemler, Kaydir) yalniz kendi metinleri degisince kurulur; liste kabi ve kaydirma konumu yerinde.
let skel = null; // { head, units, unitActs, actions, bulk, nudges, details, ul, sigs: { head, units, unitActs, actions, nudges } }
const rowCache = new Map(); // id -> { node, sig }

function isNarrow() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 720px)').matches;
}

// Olcum kancasi (SPEC-v18 K3 kalibi, zm-layers-render ile ayni): gozlemci (PerformanceObserver) kaydi alir, tampon
// hemen temizlenir; kayit birikmez
const MEASURE = 'zm-msel-render';
// Disaridan zorlanan cizim (render(true): saglayicinin kendi durumu degisti, ornegin Dokunarak ekle aria-pressed)
// saglayici dugumlerini yeniden kurar; secili ogeye dokunan yama (onChange) kurmaz, Kaydir eylem dugmelerini bozmaz
let extrasStamp = 0;
export function render(force = false) {
  if (force) extrasStamp++;
  paint(force);
}

function paint(force) {
  if (!root) return;
  const t0 = performance.now();
  try {
    draw(force);
  } finally {
    try {
      performance.measure(MEASURE, { start: t0, end: performance.now() });
      performance.clearMeasures(MEASURE);
    } catch { /* olcum destegi yok */ }
  }
}

function headBlock(n, items) {
  return el('div.zm-msel-head', {},
    el('div.zm-msel-head-text', {},
      el('h2.zm-msel-title', {}, countTitle(n)),
      el('p.zm-msel-kinds.zm-pane-sub', {}, kindSummary(items))),
    el('div.zm-msel-head-btns', {},
      headBtn('focus-all', t('Odaklan', 'Focus'), t('Seçimin hepsini ekrana sığdır', 'Fit the whole selection on screen'), hintOf('focus'), () => focusSelection()),
      headBtn('prev', '‹', t('Önceki', 'Previous'), hintOf('prevUnit'), () => stepUnit(-1)),
      headBtn('next', '›', t('Sonraki', 'Next'), hintOf('nextUnit'), () => stepUnit(1)),
      el('button.btn.sm.zm-msel-clear', {
        type: 'button', dataset: { mselKey: 'clear' }, title: t('Seçimi temizle (Esc)', 'Clear the selection (Esc)'),
        onclick: () => clearSelection({ focus: true }),
      }, t('Seçimi temizle', 'Clear selection'))));
}

// Yazmayan baslik dugmesi (gezinme); tek isaretli dugmede ad aria-label ile okunur
function headBtn(key, text, title, hint, onClick) {
  return el('button.btn.sm.zm-msel-head-btn', {
    // SPEC-v28 7: yalniz isaretli dugmede (‹ ›) ipucu ve erisilebilir ad ayni: ad + kisayol
    type: 'button', dataset: { mselKey: key }, title: hint ? `${title} (${hint})` : title, 'aria-label': text.length > 1 ? null : (hint ? `${title} (${hint})` : title), onclick: onClick,
  }, text);
}

// 7.2 ozet blogu; birlik yoksa gizli bos kap. Imzasi metnin kendisidir
function unitsLines(items) {
  const s = unitSummary(items);
  if (!s) return null;
  const C = costNow();
  if (!C) costModule().then(() => paint(true)).catch((e) => console.error('[gider] yuklenemedi', e));
  const types = new Map((store.raw.unitTypes || []).map((x) => [x.id, x]));
  const name = (r) => `${unitTypeName(types.get(r.typeId))} ${fmtNum(r.count)}`;
  const shown = s.rows.filter((r) => types.has(r.typeId));
  const more = shown.length - SUMMARY_TYPES;
  const mixed = t('Karışık', 'Mixed');
  const party = s.party === null ? mixed : s.party ? ((store.raw.factions || []).find((f) => f.id === s.party) || {}).name || t('(adsız taraf)', '(unnamed party)') : t('Tarafı yok', 'No party');
  const boss = s.command ? store.view().itemsById.get(s.command) : null;
  const command = s.command === null ? mixed : boss ? itemTitle(boss) : t('yok', 'none');
  return [
    ['total', [t('{n} birlik', s.n === 1 ? '{n} unit' : '{n} units', { n: fmtNum(s.n) }),
      t('{n} birim', '{n} troops', { n: fmtNum(s.count) }), t('değer {v}', 'value {v}', { v: fmtNum(s.value) })].join(' · ')],
    ['types', [...shown.slice(0, SUMMARY_TYPES).map(name), more > 0 ? t('{n} tür daha', more === 1 ? '{n} more type' : '{n} more types', { n: more }) : ''].filter(Boolean).join(', ')],
    ['cost', C ? C.totalText(items.filter(isUnit)) : ''],
    ['party', t('Taraf: {x}', 'Party: {x}', { x: party })],
    ['command', t('Komutanlık: {x}', 'Command: {x}', { x: command })],
  ].filter(([, text]) => text);
}

function unitsBlock(lines) {
  return el('div.zm-msel-units', { role: 'group', 'aria-label': t('Birlik özeti', 'Unit summary'), hidden: !lines },
    ...(lines || []).map(([k, text]) => el(`p.zm-msel-units-${k}`, {}, text)));
}

// 7.2 birlik eylemleri: birincil dugmeler, yan dugmeler (telefonda "⋯" altinda: units.css)
let sideOpen = false;
function unitActsBlock(ids, items) {
  const g = unitActionGroups({ ids: [...ids], items, place: 'multi' });
  const any = g.primary.length + g.secondary.length > 0;
  const side = el(`div.zm-unit-side${sideOpen ? '.open' : ''}`, { id: 'zm-unit-side' }, ...g.secondary);
  const more = g.secondary.length ? el('button.btn.sm.zm-unit-more', {
    type: 'button', dataset: { mselKey: 'unit-more' }, 'aria-expanded': String(sideOpen), 'aria-controls': 'zm-unit-side', 'aria-label': t('Daha fazla birlik eylemi', 'More unit actions'), title: t('Daha fazla birlik eylemi', 'More unit actions'),
    onclick: (e) => {
      sideOpen = !sideOpen;
      side.classList.toggle('open', sideOpen);
      e.currentTarget.setAttribute('aria-expanded', String(sideOpen));
    },
  }, '⋯') : null;
  return el('div.zm-unit-actions', { role: 'group', 'aria-label': t('Birlik eylemleri', 'Unit actions'), hidden: !any },
    el('div.zm-unit-main', {}, ...g.primary, more), side);
}

// "Oteki toplu eylemler": son hali bu tarayicida saklanir (masaustu ve telefon ayri); ilk acilista masaustunde acik
const bulkKey = () => (isNarrow() ? 'zorby.mselBulk.narrow' : 'zorby.mselBulk');
function bulkOpen() {
  try {
    const v = localStorage.getItem(bulkKey());
    if (v === '1' || v === '0') return v === '1';
  } catch { /* depo kapali */ }
  return !isNarrow();
}
function bulkBlock(actions) {
  const det = el('details.zm-msel-bulk', {}, el('summary', {}, t('Daha fazla toplu eylem', 'More bulk actions')), actions);
  det.open = bulkOpen();
  det.addEventListener('toggle', () => { try { localStorage.setItem(bulkKey(), det.open ? '1' : '0'); } catch { /* depo kapali */ } });
  return det;
}

function actionsBlock(ids, { visText, stText, layText, partyTxt = '' }) {
  return el('div.zm-msel-actions', { role: 'group', 'aria-label': t('Toplu eylemler', 'Bulk actions') },
    actionBtn('vis', t('Kimler görebilir?', 'Who can see this?'), visibilityMenu, { menu: true, sub: visText }),
    actionBtn('status', t('Durum', 'Status'), statusMenu, { menu: true, sub: stText }),
    actionBtn('party', t('Taraf', 'Party'), partyMenu, { menu: true, sub: partyTxt }),
    actionBtn('layer', t('Katmana taşı', 'Move to layer'), layerMenu, { menu: true, sub: layText }),
    actionBtn('copy', t('Kopyala', 'Copy'), () => copySelection(), { sub: `${modLabel()}C`, kbd: true }),
    actionBtn('cut', t('Kes', 'Cut'), () => cutSelection(), { sub: `${modLabel()}X`, kbd: true }),
    // tus adi sag tik menusuyle ayni ("Del"; R3-13)
    actionBtn('delete', t('Sil', 'Delete'), () => deleteSelection(), { sub: isMac() ? '⌫' : 'Del', cls: '.danger', kbd: true }),
    ...extraNodes(ids));
}

// EN "Nudge": "Move to layer" ve "Move up" ile karismasin (R3-12)
function nudgesBlock() {
  return el('div.zm-msel-nudges', { role: 'group', 'aria-label': t('Seçimi kaydır', 'Nudge the selection') },
    el('span.zm-msel-nudge-title', {}, t('Kaydır', 'Nudge')),
    nudgeBtn('left', '←', t('Seçimi sola kaydır', 'Nudge the selection left')),
    nudgeBtn('up', '↑', t('Seçimi yukarı kaydır', 'Nudge the selection up')),
    nudgeBtn('down', '↓', t('Seçimi aşağı kaydır', 'Nudge the selection down')),
    nudgeBtn('right', '→', t('Seçimi sağa kaydır', 'Nudge the selection right')));
}

// Ust blogu imzasi degistiyse yeniden kurar ve yerine koyar
function syncBlock(key, sig, build) {
  if (skel.sigs[key] === sig) return;
  const node = build();
  skel[key].replaceWith(node);
  skel[key] = node;
  skel.sigs[key] = sig;
}

// Birlik dugmelerinin acik ya da kapali olmasini etkileyen alanlar (konum ve ad girmez: Kaydir dugmeleri kurmaz)
function actsSignature(items) {
  let h = '';
  for (const it of items) h += `${it.type[0]}${it.factionId || ''}${canSplit(it) ? 1 : 0}${it.command ? 1 : 0}${it.commandId || ''};`;
  return h;
}

function resetSkeleton() {
  skel = null;
  rowCache.clear();
}

// Satirlar: imzasi ayni olan satir ayni dugum; degisen satir yerinde yenilenir; cikanlar kalkar; sira secim sirasi
function syncRows(items) {
  const ul = skel.ul;
  const want = new Set();
  for (const it of items) want.add(it.id);
  for (const [id, row] of rowCache) {
    if (!want.has(id)) { row.node.remove(); rowCache.delete(id); }
  }
  let ref = ul.firstChild;
  for (const it of items) {
    const sig = rowSignature(it);
    let row = rowCache.get(it.id);
    if (!row || row.sig !== sig) {
      const node = listRow(it);
      if (row) {
        if (ref === row.node) ref = node;
        row.node.replaceWith(node);
      }
      row = { node, sig };
      rowCache.set(it.id, row);
    }
    if (row.node === ref) ref = ref.nextSibling;
    else ul.insertBefore(row.node, ref);
  }
}

function draw(force) {
  const ids = store.hasMulti() ? store.selectedItemIds() : [];
  // R4-2: imzada store.version yok; veri degisimi yalniz secimi ilgilendiren yamada (onChange) force ile cizilir
  const sig = `${ids.join(',')}|${store.connected}|${extraActions.length}`;
  if (!force && sig === lastSig) return;
  lastSig = sig;
  if (!ids.length) {
    if (skel) listOpen = skel.details.open;
    root.hidden = true;
    clear(root);
    resetSkeleton();
    return;
  }
  // odak panelin icindeyse ve kurulan bir blokla agactan ciktiysa cizimden sonra ayni denetime doner (Kaydir art arda
  // basilabilsin, kendi satiri yenilenen Odaklan dugmesi)
  const active = document.activeElement;
  const focusKey = active && root.contains(active) && active.dataset ? active.dataset.mselKey : '';
  const items = selectedItems();
  const visCur = common(items, (it) => (it.visibility && it.visibility.mode) || 'inherit');
  const visText = visCur === null ? t('Karışık', 'Mixed') : (VIS_MODES().find(([m]) => m === visCur) || [null, ''])[1];
  const st = common(items, (it) => it.status || 'active');
  const stText = st === null ? t('Karışık', 'Mixed') : label(STATUSES.find((s) => s.key === st)) || '';
  const lay = common(items, (it) => it.layerId);
  const layer = lay ? store.view().layersById.get(lay) : null;
  const layText = lay === null ? t('Karışık', 'Mixed') : (layer ? pick(layer, 'name') : '');
  const headSig = `${countTitle(ids.length)}\n${kindSummary(items)}\n${t('Seçimi temizle', 'Clear selection')}`;
  // saglayici dugumleri ({ ids }) secime baglidir: kayitli saglayici varken secim degisince ya da disaridan render(true)
  // gelince eylemler yeniden kurulur
  const partyTxt = partyText(items);
  const actSig = `${visText}\n${stText}\n${layText}\n${partyTxt}\n${t('Kopyala', 'Copy')}\n${extraActions.length ? `${ids.join(',')}#${extrasStamp}` : ''}`;
  const nudgeSig = t('Kaydır', 'Nudge');
  const lines = unitsLines(items);
  const unitsSig = lines ? lines.map((x) => x.join('\t')).join('\n') : '';
  // birlik dugmeleri secime, secilen ogelerin eylemi etkileyen alanlarina ve disaridan zorlanan cizime baglidir
  const unitActsSig = `${ids.join(',')}#${extrasStamp}#${actsSignature(items)}`;
  if (!skel) {
    clear(root);
    // rolsuz div'in aria-label'i okunmaz (R3-9)
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', t('Seçim paneli', 'Selection panel'));
    const ul = el('ul.zm-msel-rows', {});
    skel = {
      head: headBlock(ids.length, items),
      units: unitsBlock(lines),
      unitActs: unitActsBlock(ids, items),
      actions: actionsBlock(ids, { visText, stText, layText, partyTxt }),
      nudges: nudgesBlock(),
      details: el('details.zm-msel-list', { open: listOpen === null ? !isNarrow() : listOpen },
        el('summary', {}, t('Seçili öğeler', 'Selected items')), ul),
      ul,
      sigs: { head: headSig, units: unitsSig, unitActs: unitActsSig, actions: actSig, nudges: nudgeSig },
    };
    skel.bulk = bulkBlock(skel.actions);
    skel.upkeep = upkeepBar(() => store.selectedItemIds()); // SPEC-v44 1.1
    root.append(skel.head, skel.units, skel.unitActs, skel.upkeep.el, skel.bulk, skel.nudges, skel.details);
  } else {
    syncBlock('head', headSig, () => headBlock(ids.length, items));
    syncBlock('units', unitsSig, () => unitsBlock(lines));
    syncBlock('unitActs', unitActsSig, () => unitActsBlock(ids, items));
    syncBlock('actions', actSig, () => actionsBlock(ids, { visText, stText, layText, partyTxt }));
    syncBlock('nudges', nudgeSig, nudgesBlock);
    skel.upkeep.paint();
  }
  listOpen = skel.details.open;
  syncRows(items);
  root.hidden = false;
  syncOfflineControls(root, store.connected);
  const now = document.activeElement;
  if (focusKey && !(now && root.contains(now))) {
    const back = [...root.querySelectorAll('button')].find((b) => b.dataset && b.dataset.mselKey === focusKey && !b.disabled);
    if (back) { try { back.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
  }
}

function say(text) {
  if (!live) return;
  // ayni metin iki kez duyurulsun: once bosalt
  live.textContent = '';
  setTimeout(() => { live.textContent = text; }, 30);
}

function onMulti(list) {
  const n = Array.isArray(list) ? list.length : 0;
  if (n >= 2 && lastCount < 2) store.emit('map:reveal'); // telefonda sol cekmece kapanir, alt sayfa gorunsun
  if (n >= 2) say(countTitle(n));
  else if (lastCount >= 2) say(t('Seçim temizlendi', 'Selection cleared'));
  lastCount = n;
  render();
}

// Yama secili ogelere ya da panelin okudugu ortak verilere (katman adlari, renk etiketleri, profiller) dokunuyorsa
// panel yeniden cizilir; ilgisiz yamada (baska ogeler, gunluk, cevrimici listesi) cizilmez. v16 duzeltme R4-2: 500 oge
// seciliyken her yama 500 satirlik paneli bastan kuruyordu.
export function touchesSelection(d, ids) {
  if (!d || d.full) return true;
  if (d.meta) return false;
  if (d.layers || d.palette || d.profiles || d.groups || d.war || d.commands) return true;
  const it = d.items || {};
  const changed = [...(it.upsert || []), ...(it.remove || [])];
  if (!changed.length) return false;
  const want = new Set(ids);
  return changed.some((id) => want.has(id));
}

function onChange(d) {
  if (!store.hasMulti()) return;
  if (touchesSelection(d, store.selectedItemIds())) paint(true);
}

export function initMultiSelPanel(c) {
  if (!c || !c.store) return; // baglamsiz cagri (iskelet sozlesme testi) hicbir sey yapmaz
  ctx = c;
  store = c.store;
  root = document.getElementById('multisel');
  if (!root) return;
  live = el('div#zm-msel-live.sr-only', { role: 'status', 'aria-live': 'polite' });
  document.body.append(live);
  store.on('multiSelection', onMulti);
  store.on('multi:announce', (text) => { if (typeof text === 'string' && text) say(text); });
  store.on('change', onChange);
  store.on('connection', () => render());
  store.on('viewAs', () => render());
  render(true);
}
