// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Klavye kisayollarinin dagiticisi (docs/SPEC-v25.md 8.2, 8.4-8.6).
// Tablo shortcuts.js'tedir; buradaki match, when ve run islevleri satirlara yazilir. Tek dinleyici yakalama evresindedir: tukettigi
// tusta stopImmediatePropagation cagirir, tus Leaflet'e ve oteki dinleyicilere gecmez.
import { store } from './store.js';
import { t } from '/shared/i18n.js';
import { SHORTCUTS, usable, inMenu } from './shortcuts.js';
import { isMac, modLabel, singleKeysOn } from './modkey.js';
import { shortcutsBlocked, shortcutLetter, toggleMultiMode } from './draw.js';
import { isFxPlaying } from './battlefx.js';
import { openReport } from './battle.js';
import { openAttackFromSelection, openStrikeFromSelection } from './attack.js';
import { openSplitDialog, splitInHalf } from './split-dialog.js';
import { openMergeDialog } from './merge-dialog.js';
import { openAttachMenu, openCommandDialog, startPlaceCommand, selectCommandOfSelection } from './command-actions.js';
import { toggleLinks } from './commandlinks.js';
import { focusSelection, stepUnit, selectVisibleUnits } from './unit-actions.js';
import { nudgeSelection, focusMap } from './multisel.js';
import { pickStep, pickConfirm } from './pick.js';
import { goOpeningView } from './homeview.js';
import { initControlGroups, assignGroup, selectGroup } from './control-groups.js';
import { fmtKm } from './render.js';

let ctx = null;

// ---------------------------------------------------------------- tuslar

const ARROWS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
const altGraph = (e) => typeof e.getModifierState === 'function' && e.getModifierState('AltGraph');
const plain = (e) => !e.ctrlKey && !e.metaKey && !e.altKey && !altGraph(e);
const letter = (l, shift = false) => (e) => plain(e) && !!e.shiftKey === shift && String(e.key || '').toLowerCase() === l;
const sign = (...keys) => (e) => plain(e) && keys.includes(e.key); // Shift serbest: TR-Q'da / ve + Shift ile yazilir
const modOnly = (e) => (e.ctrlKey || e.metaKey) && !e.altKey && !altGraph(e);
const arrow = (e) => ARROWS[e.key] || null;
// Haritayi gezdiren degistirici: Alt+sol/sag tarayicida geri/ileri oldugu icin Ctrl; Mac'te Option (8.4)
const panMod = (e) => (isMac() ? e.altKey && !e.ctrlKey && !e.metaKey : e.ctrlKey && !e.metaKey && !e.altKey) && !e.shiftKey;
const codeDigit = (e) => { const m = /^Digit([1-9])$/.exec(e.code || ''); return m ? Number(m[1]) : 0; };
const plainDigit = (e) => (plain(e) && !e.shiftKey && /^[1-9]$/.test(e.key || '') ? Number(e.key) : 0);
const groupDigit = (e, shift) => (e.ctrlKey && !e.metaKey && !e.altKey && !altGraph(e) && !!e.shiftKey === shift ? codeDigit(e) : 0);

const mapNode = () => (ctx && ctx.map && ctx.map.getContainer ? ctx.map.getContainer() : null);
// Odak harita kabinda ya da govdede (8.5)
const onMapOrBody = (e) => e.target === document.body || e.target === document.documentElement || (!!mapNode() && e.target === mapNode());
// Odak haritada (kabin icinde)
const inMap = () => { const c = mapNode(); const a = document.activeElement; return !!(c && a && (a === c || c.contains(a))); };
const within = (e, selector) => !!(e.target && typeof e.target.closest === 'function' && e.target.closest(selector));
const inWidget = (e) => within(e, '[role=tree], [role=tablist], [role=radiogroup], [role=toolbar]'); // 8.2b

// ---------------------------------------------------------------- kim

const desk = () => usable('admin') && store.tool === 'select';
const selected = () => store.selectedItemIds();
const toast = (text, kind = 'info') => { if (ctx) ctx.ui.toast(text, kind); };

// ---------------------------------------------------------------- ok tuslari (8.5)

const PAN_PX = 80; // Leaflet'in keyboardPanDelta degeri
const NUDGE_PX = 10;
const panLabel = () => `${isMac() ? '⌥' : 'Ctrl+'}${t('ok', 'arrow')}`;
let nudgedFor = null; // ilk bildirimi verilen secimin imzasi

function panBy(dir, big) {
  const d = big ? PAN_PX * 3 : PAN_PX;
  const step = { left: [-d, 0], right: [d, 0], up: [0, -d], down: [0, d] }[dir];
  if (ctx && ctx.map) ctx.map.panBy(step);
}

const unlocked = (id) => {
  const it = store.rawItem(id);
  const layer = it ? store.rawLayer(it.layerId) : null;
  return !!it && !(layer && layer.locked);
};
// Tek tuslu kisayollar kapaliyken oklar yalniz haritayi gezdirir (8.3)
const canNudge = () => singleKeysOn() && desk() && !store.pick && selected().some(unlocked);

function setStatus(text) {
  const s = document.getElementById('status-measure');
  if (s) s.textContent = text;
}

async function nudge(dir, px) {
  const sig = selected().join(',');
  const r = await nudgeSelection(dir, { px });
  if (!r || typeof r !== 'object') return;
  const km = fmtKm(r.km);
  if (nudgedFor === sig) { setStatus(t('Kaydırma: {km}', 'Nudge: {km}', { km })); return; }
  nudgedFor = sig;
  toast(t('{n} öğe {km} kaydırıldı. {mod}Z geri alır; haritayı gezdirmek için {pan}.',
    r.n === 1 ? '{n} item nudged {km}. {mod}Z undoes it; use {pan} to pan the map.' : '{n} items nudged {km}. {mod}Z undoes it; use {pan} to pan the map.',
    { n: r.n, km, mod: modLabel(), pan: panLabel() }));
}

// ---------------------------------------------------------------- arama ve sekmeler

function focusSearch() {
  store.emit('openLeftTab', 'layers');
  const box = document.querySelector('#layers-host .layer-search');
  if (!box) return;
  const back = (e) => {
    if (e.key !== 'Escape' || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    focusMap();
  };
  if (!box.dataset.zmSearchKey) {
    box.dataset.zmSearchKey = '1';
    box.addEventListener('keydown', back);
  }
  box.focus();
  box.select();
}

const leftTabs = () => [...document.querySelectorAll('#left-tabs [data-tab]')].filter((b) => !b.hidden);

function lastReport() {
  return (store.raw.battles || []).filter((b) => !b.total).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] || null;
}

// ---------------------------------------------------------------- davranislar (8.4)
// single: tek tuslu kisayol (8.3; islev olabilir). widget: agac, sekme, radyo ve arac cubugu icindeyken o denetimin tusu (8.2b).
// preview false: onizlemede oynaticinin tusu (8.2c). present: sunumda da calisir (8.2d). repeat: basili tutunca yinelenir

const arrowPanable = (e) => canNudge() || e.target !== mapNode(); // odak haritadayken secimsiz oklari Leaflet gezdirir
const ACTIONS = {
  leftTabs: {
    match: (e) => e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !altGraph(e) && codeDigit(e) > 0 && codeDigit(e) <= 5,
    when: (e) => !!leftTabs()[codeDigit(e) - 1],
    run: (e) => store.emit('openLeftTab', leftTabs()[codeDigit(e) - 1].dataset.tab),
  },
  search: { match: sign('/'), run: () => focusSearch() },
  home: {
    match: (e) => plain(e) && !e.shiftKey && (e.key === '0' || (e.key === 'Home' && (onMapOrBody(e) || inMap()))),
    single: (e) => e.key === '0', widget: (e) => e.key === 'Home', preview: false, run: () => goOpeningView(),
  },
  zoomIn: { match: sign('+'), present: true, repeat: true, run: () => ctx.map.zoomIn() },
  zoomOut: { match: sign('-'), present: true, repeat: true, run: () => ctx.map.zoomOut() },
  pan: { match: (e) => !!arrow(e) && panMod(e) && onMapOrBody(e), preview: false, widget: true, repeat: true, run: (e) => panBy(arrow(e), false) },
  commandLinks: { match: letter('y'), run: () => toggleLinks() },
  multiMode: { match: letter('q'), run: () => toggleMultiMode() },
  selectVisible: { match: (e) => modOnly(e) && !e.shiftKey && shortcutLetter(e) === 'a', when: () => desk() && inMap(), run: () => selectVisibleUnits() },
  focus: { match: letter('o'), run: () => focusSelection() },
  nextUnit: { match: letter('n'), repeat: true, run: () => (store.pick ? pickStep(1) : stepUnit(1)) },
  prevUnit: { match: letter('n', true), repeat: true, run: () => (store.pick ? pickStep(-1) : stepUnit(-1)) },
  nudge: {
    match: (e) => !!arrow(e) && plain(e) && !e.shiftKey && onMapOrBody(e), when: arrowPanable, preview: false, widget: true, repeat: true,
    run: (e) => (canNudge() ? nudge(arrow(e), NUDGE_PX) : panBy(arrow(e), false)),
  },
  nudgeBig: {
    match: (e) => !!arrow(e) && plain(e) && e.shiftKey && onMapOrBody(e), when: arrowPanable, preview: false, widget: true, repeat: true,
    run: (e) => (canNudge() ? nudge(arrow(e), NUDGE_PX * 4) : panBy(arrow(e), true)),
  },
  split: {
    match: letter('d'), when: () => desk() && selected().length === 1 && (store.rawItem(selected()[0]) || {}).type === 'marker', run: () => openSplitDialog(selected()[0]),
  },
  splitHalf: {
    match: letter('d', true), when: () => desk() && selected().length === 1 && (store.rawItem(selected()[0]) || {}).type === 'marker', run: () => splitInHalf(selected()[0]),
  },
  merge: { match: letter('j'), when: () => desk() && selected().length > 1, run: () => openMergeDialog(selected()) },
  commandAttach: { match: letter('k'), when: () => desk() && selected().length > 0, run: () => openAttachMenu(selected(), null) },
  commandCreate: { match: letter('k', true), when: desk, run: () => (selected().length ? openCommandDialog({ memberIds: selected() }) : startPlaceCommand({})) },
  commandSelect: { match: letter('h'), run: () => selectCommandOfSelection() },
  attack: { match: letter('f'), when: desk, run: () => openAttackFromSelection() },
  strike: { match: letter('u'), when: desk, run: () => openStrikeFromSelection() },
  lastReport: {
    match: letter('e'),
    run: () => { const b = lastReport(); if (b) openReport(b); else toast(t('Henüz çatışma raporu yok.', 'No battle reports yet.')); },
  },
  pickEnter: { match: (e) => plain(e) && e.key === 'Enter' && onMapOrBody(e), when: () => !!store.pick, run: () => pickConfirm() },
  groupAssign: { match: (e) => groupDigit(e, false) > 0, when: desk, run: (e) => { assignGroup(groupDigit(e, false), selected()); } },
  groupAdd: { match: (e) => groupDigit(e, true) > 0, when: desk, run: (e) => { assignGroup(groupDigit(e, true), selected(), { add: true }); } },
  group: { match: (e) => plainDigit(e) > 0, when: desk, preview: false, run: (e) => { selectGroup(plainDigit(e)); } },
};
for (const r of SHORTCUTS) if (ACTIONS[r.id]) Object.assign(r, ACTIONS[r.id]);

// ---------------------------------------------------------------- dagitici (8.2)

const flag = (v, e) => (typeof v === 'function' ? !!v(e) : !!v);
function consume(e) {
  e.preventDefault();
  e.stopImmediatePropagation();
}

export function onShortcutKey(e) {
  if (!ctx || e.defaultPrevented || e.isComposing || shortcutsBlocked(e)) return;
  const digit = plainDigit(e);
  if (isFxPlaying()) { if (digit) consume(e); return; } // 8.2e yalniz Esc; 8.6 rakam 6 Leaflet'i uzaklastirmaz
  if (store.isPresenting()) { // 8.2d: 1-9 homeview.js'te
    const r = digit ? null : SHORTCUTS.find((x) => x.present && x.match(e));
    if (r && (!flag(r.single, e) || singleKeysOn())) { consume(e); r.run(e); }
    return;
  }
  if (inMenu(e) && !e.ctrlKey && !e.metaKey) return; // 8.2a
  const r = SHORTCUTS.find((x) => x.run && x.match(e) && usable(x.level) && (!x.when || x.when(e)));
  const off = !!r && flag(r.single, e) && !singleKeysOn(); // 8.3
  if (!r || off || (r.preview === false && store.isPreviewing())) {
    // Rakam hicbir durumda Leaflet'e gecmez (8.6); kapatilan + ve - de
    if (digit || (off && (e.key === '+' || e.key === '-'))) consume(e);
    return;
  }
  if (flag(r.widget, e) && inWidget(e)) return; // 8.2b
  consume(e);
  if (e.repeat && !r.repeat) return;
  const p = r.run(e);
  if (p && typeof p.catch === 'function') p.catch((err) => console.error('[kisayol]', r.id, err));
}

export function startShortcuts(c) {
  if (!c || !c.store || ctx) return; // baglamsiz ve ikinci cagri hicbir sey yapmaz
  ctx = c;
  document.addEventListener('keydown', onShortcutKey, true);
  const forget = () => { if (nudgedFor !== null) { nudgedFor = null; setStatus(''); } };
  store.on('selection', forget);
  store.on('multiSelection', forget);
  initControlGroups(c);
}
