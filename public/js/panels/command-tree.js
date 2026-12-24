// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Harita sekmesindeki "Komutanliklar" agaci
// (docs/SPEC-v25.md 5.8, 5.13, 5.14). Kap #command-tree-host (main-app.js ensureMapPane; gizli gelir, katman listesinin ustune
// layers.js koyar). Masada taraf > komutanlik > birlik, delegede komutanlik > birlik. Yalniz acik dal DOM'dadir, 150 satirdan
// cogu "Daha fazla" ile acilir. Arama Harita sekmesinin kutusundan gelir (layers.js registerMapSearch).
import { store } from '../store.js';
import { el, clear } from '../ui.js';
import { svgIcon, popupMenu } from '../map.js';
import { markWrite, offlineMenuItem, syncOfflineControls } from '../offline.js';
import { focusItem } from '../render.js';
import { iconHTML } from '../icons.js';
import { partyBadge, setIdColor } from '../idbadge.js';
import { canFight, fmtNum, forceStats } from '../unit-text.js';
import { hintOf } from '../shortcuts.js';
import { linkMenuRows, linksAllOn, toggleLinks } from '../commandlinks.js';
import { closedToOwnSide } from '/shared/command.js';
import {
  canWrite, commandMembers, commandModel, commandNode, commandOf, deskEye, factionOf, levelLabel, partyLabel, searchCommands, titleOf,
} from '../command-model.js';
import { registerMapSearch, withoutListScroll } from './layers.js';
import { t } from '/shared/i18n.js';
import { initStartCard, startCardVisible } from './start-card.js';

// SPEC-v44 3.4: eylemler (secme, baglama, saldiri, birlestirme) tiklaninca iner; agaci yalniz okuyan delege onlari indirmez
const late = (load, name) => (...args) => load().then((m) => m[name](...args)).catch((e) => console.error(`[agac] ${name}`, e));
const actions = () => import('../command-actions.js');
const [detach, openAttachMenu, openDissolveDialog, openRevealDialog, panToItem, selectCommandUnits, startAttach, startPlaceCommand] = [
  'detach', 'openAttachMenu', 'openDissolveDialog', 'openRevealDialog', 'panToItem', 'selectCommandUnits', 'startAttach', 'startPlaceCommand',
].map((name) => late(actions, name));
const openAttackFromCommand = late(() => import('../attack.js'), 'openAttackFromCommand');
const openMergeDialog = late(() => import('../merge-dialog.js'), 'openMergeDialog');
const selectPartyUnits = late(() => import('../unit-actions.js'), 'selectPartyUnits');
const toggleItem = (id) => store.emit('multi:toggle', { id }); // multisel.js
const keyHint = (id, fallback) => hintOf(id) || fallback;

export const TREE_PAGE = 150;
const LS_OPEN = 'zorby.commandTreeOpen';
// SPEC-v36 6.6: bos agacin tanitim cumlesi ilk kapatistan sonra bu tarayicida gizli kalir (bolum yalniz "Komutanlik koy" ile acilir)
export const LS_INTRO = 'zorby.commandIntroClosed';
const introClosed = () => { try { return localStorage.getItem(LS_INTRO) === '1'; } catch { return false; } };
const closeIntro = () => { try { localStorage.setItem(LS_INTRO, '1'); } catch { /* yerel depo kapali */ } };

let host = null;
let tree = null; // role=tree kabi
let body = null;
let sectionOpen = true;
let query = '';
let hits = null; // searchCommands sonucu
let pages = 1;
let cursor = ''; // gezgin odak: satir anahtari
let anchor = ''; // Shift+tik araligi
let sig = '';
let dirty = false;
let focusWanted = '';
const opened = new Map(); // satir anahtari -> acik mi (kullanici karari)

// ---------------------------------------------------------------- satirlar (saf; sinanir)

const keyOf = (kind, id) => `${kind}:${id}`;

// Varsayilan: taraf acik, komutanlik masada kapali, delegede kok komutanlik acik, "Bagli olmayan birlikler" kapali
function isOpen(key, fallback) {
  return opened.has(key) ? opened.get(key) : fallback;
}

// Kapali dallar atlanmis duz liste: [{ key, kind: 'party' | 'cmd' | 'unit' | 'loose', id, depth, expandable, open, parentKey }]
export function treeRows({ found = null } = {}) {
  const { groups, desk } = commandModel();
  const out = [];
  const keep = (id) => !found || found.hits.has(id) || found.open.has(id);
  const walk = (n, depth, parentKey, inside = false) => {
    if (!inside && !keep(n.id)) return;
    const key = keyOf('cmd', n.id);
    // aramada yalniz kendisi uyan komutanlik kapali gelir; acilinca butun altini gosterir
    const path = !!found && found.open.has(n.id);
    const whole = !found || !path;
    const units = whole ? n.units : n.units.filter((u) => found.hits.has(u));
    const kids = whole ? n.children : n.children.filter((c) => keep(c.id));
    const expandable = n.children.length + n.units.length > 0;
    const open = expandable && (path || isOpen(key, !found && !desk && depth === 1));
    out.push({ key, kind: 'cmd', id: n.id, depth, expandable, open, parentKey });
    if (!open) return;
    for (const c of kids) walk(c, depth + 1, key, whole);
    for (const u of units) out.push({ key: keyOf('unit', u), kind: 'unit', id: u, depth: depth + 1, expandable: false, open: false, parentKey: key });
  };
  for (const g of groups) {
    if (!desk) { for (const n of g.commands) walk(n, 1, ''); continue; }
    const commands = g.commands.filter((n) => keep(n.id));
    const loose = found ? g.loose.filter((u) => found.hits.has(u)) : g.loose;
    if (found && !commands.length && !loose.length) continue;
    const key = keyOf('party', g.factionId || '');
    const open = found ? true : isOpen(key, true);
    out.push({ key, kind: 'party', id: g.factionId || '', depth: 1, expandable: true, open, parentKey: '' });
    if (!open) continue;
    for (const n of commands) walk(n, 2, key);
    if (!loose.length) continue;
    const lk = keyOf('loose', g.factionId || '');
    const lo = found ? true : isOpen(lk, false);
    out.push({ key: lk, kind: 'loose', id: g.factionId || '', depth: 2, expandable: true, open: lo, parentKey: key, count: g.loose.length });
    if (lo) for (const u of loose) out.push({ key: keyOf('unit', u), kind: 'unit', id: u, depth: 3, expandable: false, open: false, parentKey: lk });
  }
  return out;
}

// Ok tuslari (WAI-ARIA agac kalibi). Doner: { go: anahtar } | { toggle: anahtar } | null
export function treeKey(rows, key, name) {
  const at = rows.findIndex((r) => r.key === key);
  const r = rows[at];
  const go = (i) => (rows[i] && i !== at ? { go: rows[i].key } : null);
  switch (name) {
    case 'ArrowDown': return go(at < 0 ? 0 : at + 1);
    case 'ArrowUp': return go(at < 0 ? 0 : at - 1);
    case 'Home': return go(0);
    case 'End': return go(rows.length - 1);
    case 'ArrowRight':
      if (!r || !r.expandable) return null;
      if (!r.open) return { toggle: key };
      return rows[at + 1] && rows[at + 1].parentKey === key ? { go: rows[at + 1].key } : null;
    case 'ArrowLeft':
      if (!r) return null;
      if (r.expandable && r.open) return { toggle: key };
      return r.parentKey ? { go: r.parentKey } : null;
    default: return null;
  }
}

// ---------------------------------------------------------------- secim

const selectable = (r) => r && (r.kind === 'cmd' || r.kind === 'unit');
const multiMode = () => store.multiAdd === true && store.canMultiSelect();

function pickRow(r) {
  withoutListScroll(() => store.select({ kind: 'item', id: r.id }));
  panToItem(r.id);
}

function toggleRow(r) {
  if (store.canMultiSelect()) toggleItem(r.id);
  else pickRow(r);
}

// Shift+tik: son tiklanandan buna kadar gorunen satirlar (taraf satirlari atlanir)
export function rangeIds(rows, from, to) {
  const a = rows.findIndex((r) => r.key === from);
  const b = rows.findIndex((r) => r.key === to);
  if (a < 0 || b < 0) return [];
  const [x, y] = a < b ? [a, b] : [b, a];
  return [...new Set(rows.slice(x, y + 1).filter(selectable).map((r) => r.id))];
}

function setOpen(r, open) {
  opened.set(r.key, open);
  if (opened.size > 2000) opened.clear();
  draw(true);
}

// K1 (gecis 2): agactan secim katman listesini kaydirmaz (satir imlecin altindan kaymasin, cift tik ayni satira dussun)
function onRowClick(e, r) {
  withoutListScroll(() => rowClick(e, r));
}

function rowClick(e, r) {
  cursor = r.key;
  if (!selectable(r)) { setOpen(r, !r.open); return; }
  const add = e.ctrlKey || e.metaKey;
  if (e.shiftKey && store.canMultiSelect() && anchor) {
    const ids = rangeIds(visibleRows(), anchor, r.key);
    if (ids.length) { store.selectMany([...new Set([...(add || multiMode() ? store.selectedItemIds() : []), ...ids])]); return; }
  }
  anchor = r.key;
  // cift tik: komutanligin hepsi (5.9); Ctrl ya da coklu kipte ekler
  if (e.detail === 2 && r.kind === 'cmd') { selectCommandUnits(r.id, { add: store.canMultiSelect() && (add || multiMode()) }); return; }
  if ((add || multiMode()) && store.canMultiSelect()) { toggleItem(r.id); return; }
  pickRow(r);
}

function onKey(e) {
  if (e.target !== tree && !(e.target.classList && e.target.classList.contains('cmd-row'))) return; // satir icindeki dugmeler kendi tusunu alir
  const rows = visibleRows();
  const r = rows.find((x) => x.key === cursor) || null;
  if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') {
    if (!r) return;
    e.preventDefault();
    e.stopPropagation();
    const node = nodeOf(r.key);
    if (node) openRowMenu(node.querySelector('.cmd-more') || node, r);
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Enter' || e.key === ' ') {
    if (!r) return;
    e.preventDefault();
    e.stopPropagation();
    if (!selectable(r)) setOpen(r, !r.open);
    else if (e.key === ' ') withoutListScroll(() => toggleRow(r));
    else withoutListScroll(() => pickRow(r));
    return;
  }
  const act = treeKey(rows, cursor, e.key);
  if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  // oklar agacindir: harita kaymaz, birlik oynamaz (8.2b)
  e.preventDefault();
  e.stopPropagation();
  if (!act) return;
  if (act.toggle) { const x = rows.find((y) => y.key === act.toggle); focusWanted = act.toggle; setOpen(x, !x.open); return; }
  moveCursor(act.go);
}

function moveCursor(key) {
  cursor = key;
  for (const n of rowNodes()) n.tabIndex = n.dataset.key === key ? 0 : -1;
  const node = nodeOf(key);
  if (node) { node.focus({ preventScroll: false }); if (typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest' }); }
}

const rowNodes = () => (tree ? [...tree.querySelectorAll('.cmd-row')] : []);
const nodeOf = (key) => rowNodes().find((n) => n.dataset.key === key) || null;
const visibleRows = () => treeRows({ found: hits }).slice(0, pages * TREE_PAGE);

// ---------------------------------------------------------------- satir eylemleri

function rowMenu(r) {
  const w = (it) => offlineMenuItem(it, store.connected);
  const write = canWrite();
  if (r.kind === 'party' || r.kind === 'loose') {
    if (!write || !factionOf(r.id)) return [];
    return [
      w({ label: t('Komutanlık koy…', 'Place a command…'), icon: 'flag', onClick: () => startPlaceCommand({ factionId: r.id }) }),
      { label: t('Bu tarafın bütün birliklerini seç', 'Select all units of this party'), icon: 'shield', onClick: () => selectPartyUnits(r.id) },
    ];
  }
  const rows = [{ label: t('Odaklan', 'Focus'), icon: 'target', hint: keyHint('focusSelection', 'O'), onClick: () => focusItem(r.id) }];
  const up = commandOf(r.id);
  if (r.kind === 'cmd') rows.push({ label: write ? t('Hepsini seç', 'Select all') : t('Hepsini vurgula', 'Highlight all'), icon: 'users', hint: keyHint('commandSelect', 'H'), onClick: () => selectCommandUnits(r.id) });
  if (up) rows.push({ label: t('Üst komutanlığı seç', 'Select the higher command'), icon: 'up', onClick: () => pickRow({ id: up }) });
  if (!write) return rows;
  if (r.kind === 'cmd') {
    const item = store.rawItem(r.id) || {};
    const party = !!factionOf(item.factionId);
    const node = commandNode(r.id);
    const fighters = [r.id, ...commandMembers(r.id)].filter((id) => canFight(store.rawItem(id))).length;
    rows.push(
      w({ label: t('Birlik bağla…', 'Attach units…'), icon: 'link', disabled: !party, onClick: () => startAttach(r.id) }),
      w({ label: t('Alt komutanlık koy…', 'Place a lower command…'), icon: 'flag', disabled: !party, onClick: () => startPlaceCommand({ factionId: item.factionId, parentId: r.id }) }),
      w({ label: t('Komutanlığın hepsiyle saldır ({n})', 'Attack with all units ({n})', { n: fmtNum(fighters) }), icon: 'clash', disabled: !fighters, hint: keyHint('attack', 'F'), onClick: () => openAttackFromCommand(r.id) }),
      w({ label: t('Geri birleştir…', 'Merge back…'), icon: 'box', disabled: !node || !node.units.length, onClick: () => openMergeDialog([r.id, ...node.units], { into: r.id, dissolve: true }) }));
    const closed = party ? closedUnder(node) : [];
    if (closed.length) rows.push(w({ label: t('Kendi tarafına göster ({n})…', 'Show to their own side ({n})…', { n: closed.length }), icon: 'eye', onClick: () => openRevealDialog(closed, r.id) }));
  }
  // SPEC-v28 3.3, 6: baglama satiri link simgesi; komutanliktan cikarma "Bagi kaldir" (bolmedeki "Birini ayir" ile karismasin)
  rows.push({ sep: true }, w({ label: t('Komutanlığa bağla…', 'Attach to a command…'), icon: 'link', hint: keyHint('attach', 'K'), onClick: () => openAttachMenu([r.id]) }));
  if (up) rows.push(w({ label: t('Bağı kaldır', 'Detach'), icon: 'x', onClick: () => detach([r.id]) }));
  if (r.kind === 'cmd') rows.push(w({ label: t('Komutanlığı kaldır…', 'Remove command…'), icon: 'trash', danger: true, onClick: () => openDissolveDialog(r.id) }));
  return rows;
}

function openRowMenu(anchorNode, r) {
  const rows = rowMenu(r);
  if (rows.length) popupMenu(anchorNode, rows, { align: 'right' });
}

// ---------------------------------------------------------------- cizim

// 5.3e: kendi tarafinin gormedigi ya da yalniz tahminle gordugu (dogrudan baglilar ve kendisi)
let closedSet = new Set();
function closedUnder(node) {
  return node ? [node.id, ...node._units, ...node._children.map((c) => c.id)].filter((id) => closedSet.has(id)) : [];
}

function refreshClosed() {
  closedSet = new Set();
  if (!deskEye() || !canWrite()) return;
  const { nodes, parentOf } = commandModel();
  if (!nodes.size) return;
  const c = closedToOwnSide(store.raw, [...new Set([...nodes.keys(), ...parentOf.keys()])]);
  for (const id of [...c.hidden, ...c.approx]) closedSet.add(id);
}

function countText(it, desk) {
  if (!it) return '';
  if (desk) { const n = forceStats(it).count; return n ? fmtNum(n) : ''; }
  const list = Array.isArray(it.forcesView) ? it.forcesView : [];
  return list.length ? `${list.some((x) => x.approx) ? '~' : ''}${fmtNum(list.reduce((s, x) => s + (Number(x.count) || 0), 0))}` : '';
}

// Satirin cizdigi her sey (imza da bundan)
function rowData(r, ctx) {
  const v = store.view();
  const base = { key: r.key, depth: r.depth, ex: r.expandable, open: r.open, kind: r.kind, more: ctx.write || r.kind === 'cmd' || r.kind === 'unit' };
  if (r.kind === 'party') {
    const f = factionOf(r.id);
    const list = [...commandModel().nodes.values()].filter((n) => (n.factionId || '') === r.id);
    return { ...base, name: partyLabel(r.id), color: f ? f.color : '', sub: !list.length ? '' : t('{n} komutanlık, {k} bağlı', list.length === 1 ? '{n} command, {k} attached' : '{n} commands, {k} attached',
      { n: fmtNum(list.length), k: fmtNum(list.reduce((s, n) => s + n._units.length, 0)) }), more: ctx.write && !!f };
  }
  if (r.kind === 'loose') return { ...base, name: t('Bağlı olmayan birlikler', 'Unattached units'), sub: fmtNum(r.count), more: false };
  const it = v.itemsById.get(r.id);
  const node = r.kind === 'cmd' ? commandNode(r.id) : null;
  return {
    ...base, name: titleOf(it), icon: (it && it.icon) || {}, status: (it && it.status) || 'active', level: node ? levelLabel(node) : '',
    sub: node ? fmtNum(commandMembers(r.id).filter((id) => !commandNode(id)).length) : countText(it, ctx.desk), closed: node ? closedUnder(node).length : closedSet.has(r.id) ? 1 : 0,
    check: ctx.check,
  };
}

function rowNode(r, d, ctx) {
  const on = selectable(r) && ctx.sel.has(r.id);
  const caret = el('span.cmd-caret', {
    'aria-hidden': 'true', onclick: r.expandable ? (e) => { e.stopPropagation(); cursor = r.key; setOpen(r, !r.open); } : undefined,
  }, r.expandable ? svgIcon(r.open ? 'caretDown' : 'caretRight') : null);
  let ico = null;
  if (r.kind === 'party') ico = r.id ? partyBadge(d.name, d.color || '#64748b') : svgIcon('users', 'item-ico');
  else if (r.kind !== 'loose') {
    ico = el('span.item-ico.marker', { 'aria-hidden': 'true' });
    try { ico.innerHTML = iconHTML({ ...d.icon, echelon: 'none' }, { size: 22, status: d.status }); } catch { /* ikon cizilemedi */ }
  }
  const box = d.check && selectable(r) ? el('input.cmd-check', { type: 'checkbox', tabindex: '-1', 'aria-hidden': 'true', checked: on, onclick: (e) => { e.stopPropagation(); cursor = r.key; anchor = r.key; withoutListScroll(() => toggleItem(r.id)); } }) : null;
  const closedText = d.closed ? (r.kind === 'cmd' ? t('Kendi tarafına kapalı: {n}', 'Hidden from own side: {n}', { n: d.closed }) : t('Kendi tarafına kapalı', 'Hidden from own side')) : '';
  const party = r.kind === 'party';
  const name = el('span.cmd-name', {}, d.name);
  // ad ile sayi (taraf) ya da seviye (komutanlik) yan yana sigmazsa ikincisi adin altina iner; ad sozcuk ortasindan bolunmez
  const beside = d.level ? el('span.cmd-level', {}, d.level)
    : party && d.sub ? el('span.cmd-count', {}, ...d.sub.split(/(?<=,) /).flatMap((x, i) => [i ? ' ' : '', el('span.cmd-part', {}, x)])) : null;
  const lead = beside ? el('span.cmd-lead', {}, name, beside) : name;
  const node = el(`div.cmd-row.cmd-${r.kind}${on ? '.selected' : ''}`, {
    role: 'treeitem', tabindex: cursor === r.key ? '0' : '-1', 'aria-level': String(r.depth),
    'aria-expanded': r.expandable ? String(!!r.open) : undefined, 'aria-selected': selectable(r) ? String(on) : undefined,
    dataset: { key: r.key, ...(selectable(r) ? { id: r.id } : {}) },
    title: [d.name, r.kind === 'party' ? d.sub : d.level, closedText].filter(Boolean).join(' · '),
    onclick: (e) => onRowClick(e, r),
  },
  box, caret, ico,
  lead,
  closedText ? el('span.cmd-closed', { title: closedText }, svgIcon('eyeOff'), el('span.sr-only', {}, closedText), r.kind === 'cmd' ? el('span', { 'aria-hidden': 'true' }, String(d.closed)) : null) : null,
  party ? null : el('span.cmd-count', {}, d.sub || ''),
  d.more ? el('button.icon-btn.cmd-more', {
    // SPEC-v28 7: yalniz simgeli dugme: ipucu ve erisilebilir ad, ad + kisayol (satirda Shift+F10 ya da Menu tusu da acar)
    type: 'button', tabindex: '-1', title: t('Satır eylemleri (Shift+F10)', 'Row actions (Shift+F10)'), 'aria-label': t('{n}: eylemler (Shift+F10)', '{n}: actions (Shift+F10)', { n: d.name }), 'aria-haspopup': 'menu',
    onclick: (e) => { e.stopPropagation(); cursor = r.key; openRowMenu(e.currentTarget, r); },
  }, svgIcon('dots')) : null);
  node.style.setProperty('--depth', String(r.depth - 1));
  if (r.kind === 'party' && d.color) setIdColor(node, d.color);
  return node;
}

function headNode(ctx) {
  const toggle = () => {
    sectionOpen = !sectionOpen;
    try { localStorage.setItem(LS_OPEN, sectionOpen ? '1' : '0'); } catch { /* yerel depo kapali */ }
    if (!sectionOpen && !ctx.any) closeIntro(); // bos agacta kapatmak tanitimi da kapatir
    draw(true);
  };
  const links = ctx.any ? el('button.icon-btn.cmd-links', {
    type: 'button', 'aria-pressed': linksAllOn() ? 'true' : 'false', dataset: { field: 'tree.links' },
    title: t('Bağ çizgileri ({k})', 'Link lines ({k})', { k: keyHint('commandLinks', 'Y') }), 'aria-label': t('Bağ çizgileri', 'Link lines'),
    onclick: (e) => { if (ctx.desk) popupMenu(e.currentTarget, linkMenuRows(), { align: 'right' }); else toggleLinks(); },
  }, svgIcon('link')) : null;
  const place = t('Komutanlık koy…', 'Place a command…');
  const add = ctx.write && ctx.any ? markWrite(el('button.btn.sm', { type: 'button', title: place, 'aria-label': place, dataset: { field: 'tree.place' }, onclick: () => startPlaceCommand({}) }, svgIcon('plus'), ` ${t('Koy', 'Place')}`)) : null;
  return el('div.cmd-head', {},
    el('button.cmd-head-btn', {
      type: 'button', 'aria-expanded': sectionOpen ? 'true' : 'false', 'aria-controls': 'command-tree-body', dataset: { field: 'tree.toggle' }, onclick: toggle,
      title: t('Komutanlıklar (HQ)', 'Commands (HQ)'),
    }, svgIcon(sectionOpen ? 'caretDown' : 'caretRight'), el('b', {}, t('Komutanlıklar', 'Commands')), ctx.count ? el('span.cmd-count', {}, fmtNum(ctx.count)) : null),
    el('span.cmd-head-acts', {}, links, add));
}

function draw(force = false) {
  if (!host) return;
  const { nodes, desk } = commandModel();
  const any = nodes.size > 0;
  // delegede bos ise bolum hic cizilmez (5.4c, 5.8); sunumda hic yok
  const shown = !store.isPresenting() && (any || (desk && canWrite())) && !!(store.raw.session && store.raw.me);
  if (!shown) {
    host.hidden = true;
    if (sig) { clear(host); tree = null; body = null; sig = ''; }
    return;
  }
  // sekme kapaliyken cizilmez; acilinca bir kez
  const pane = typeof host.closest === 'function' ? host.closest('#panel-layers') : null;
  if (pane && pane.hidden) { dirty = true; host.hidden = false; return; }
  dirty = false;
  hits = query ? searchCommands(query) : null;
  const ctx = { desk, write: desk && canWrite(), any, count: nodes.size, sel: new Set(store.selectedItemIds()), check: multiMode() };
  const openNow = sectionOpen || !!(hits && hits.hits.size);
  if (openNow && any) refreshClosed();
  const all = openNow && any ? treeRows({ found: hits }) : [];
  const rows = all.slice(0, pages * TREE_PAGE);
  if (!rows.some((r) => r.key === cursor)) cursor = rows.length ? rows[0].key : '';
  const data = rows.map((r) => rowData(r, ctx));
  // bos agacin tanitimi: kapatilmadiysa ve Baslangic karti gorunmuyorsa (kart tanitimin yerine durur; 2B inceleme)
  const intro = !any && !introClosed() && !startCardVisible();
  const next = JSON.stringify([desk, ctx.write, any, ctx.count, openNow, sectionOpen, all.length, linksAllOn(), !!hits, hits ? hits.hits.size : 0, intro, data]);
  if (!force && next === sig) { paintSelection(); return; }
  sig = next;
  const active = document.activeElement;
  const hadRow = !!(active && tree && tree.contains(active) && active.dataset && active.dataset.key);
  const focusField = active && host.contains(active) && active.dataset ? active.dataset.field : '';
  host.hidden = false;
  clear(host);
  tree = null;
  host.append(headNode(ctx));
  body = el('div#command-tree-body.cmd-body', { hidden: !openNow });
  host.append(body);
  if (!any) {
    const hideIntro = t('Tanıtımı kapat', 'Close the introduction');
    if (intro) {
      body.append(el('div.cmd-intro', {},
        el('p.hint', {}, t('Birlikleri bir komutanlığa (HQ) bağlayıp birlikte seçebilir ve savaştırabilirsiniz.', 'Attach units to a command (HQ) to select them and fight with them together.')),
        el('button.icon-btn.cmd-intro-x', {
          type: 'button', title: hideIntro, 'aria-label': hideIntro, dataset: { field: 'tree.introClose' },
          onclick: () => {
            closeIntro();
            sectionOpen = false;
            try { localStorage.setItem(LS_OPEN, '0'); } catch { /* yerel depo kapali */ }
            draw(true);
            const head = host && host.querySelector('[data-field="tree.toggle"]');
            if (head) head.focus({ preventScroll: true });
          },
        }, svgIcon('x'))));
    }
    body.append(markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'tree.place' }, onclick: () => startPlaceCommand({}) }, svgIcon('plus'), ` ${t('Komutanlık koy', 'Place a command')}`)));
  } else if (rows.length) {
    tree = el('div.cmd-tree', { role: 'tree', 'aria-label': t('Komutanlıklar', 'Commands'), 'aria-multiselectable': ctx.write ? 'true' : undefined, onkeydown: onKey });
    rows.forEach((r, i) => tree.append(rowNode(r, data[i], ctx)));
    body.append(tree);
    if (all.length > rows.length) {
      body.append(el('button.more-row', { type: 'button', dataset: { field: 'tree.more' }, onclick: () => { pages++; draw(true); } }, t('Daha fazla ({n})', 'Show more ({n})', { n: fmtNum(all.length - rows.length) })));
    }
  }
  syncOfflineControls(host, store.connected);
  const want = focusWanted || (hadRow ? cursor : '');
  focusWanted = '';
  if (want) { const n = nodeOf(want); if (n) n.focus({ preventScroll: true }); } else if (focusField) {
    const n = [...host.querySelectorAll('button')].find((b) => b.dataset && b.dataset.field === focusField);
    if (n) n.focus({ preventScroll: true });
  }
}

let queued = false;
function schedule() {
  if (queued) return;
  queued = true;
  setTimeout(() => { queued = false; draw(); }, 30);
}

// Secim boyasi: satirlar yeniden kurulmaz (150 satirda tik gecikmesin)
function paintSelection() {
  if (!tree || (host && host.hidden)) return;
  const sel = new Set(store.selectedItemIds());
  for (const n of rowNodes()) {
    const id = n.dataset.id;
    if (!id) continue;
    const on = sel.has(id);
    if (n.classList.contains('selected') === on) continue;
    n.classList.toggle('selected', on);
    n.setAttribute('aria-selected', on ? 'true' : 'false');
    const box = n.querySelector('.cmd-check');
    if (box) box.checked = on;
  }
}

// Taraf kartindaki satir (5.8): Harita sekmesi ve o tarafin dali acilir, odak tarafin satirina
export function showCommandTree(factionId) {
  store.emit('openLeftTab', 'layers');
  sectionOpen = true;
  opened.set(keyOf('party', factionId), true);
  cursor = keyOf('party', factionId);
  focusWanted = cursor;
  draw(true);
  const n = nodeOf(cursor);
  if (n && typeof n.scrollIntoView === 'function') n.scrollIntoView({ block: 'nearest' });
}

// Haritada secilen ogenin dali kapaliysa acilmaz; yalniz gorunen satir boyanir. Arama kutusu: eslesme varsa true
function onSearch(q) {
  const next = q || '';
  if (next !== query) { query = next; pages = 1; draw(true); }
  return !!(hits && hits.hits.size) && !!host && !host.hidden;
}

// Komutanlik agacini etkileyen yama mi
export function treeNeeds(d) {
  if (!d || d.full) return true;
  if (d.meta) return false;
  const it = d.items || {};
  return !!(d.commands || d.layers || d.war || d.profiles || d.groups || d.palette || d.preview || (it.upsert && it.upsert.length) || (it.remove && it.remove.length));
}

export function initCommandTree(c) {
  if (!c || !c.store || host) return;
  host = document.getElementById('command-tree-host');
  if (!host) return;
  try { sectionOpen = localStorage.getItem(LS_OPEN) !== '0'; } catch { /* yerel depo kapali */ }
  // SPEC-v36 6.6: Kriz Masasinin "Baslangic" karti bu kabin onunde durur (start-card.js; main-panels.js'e kayit yok). Kart
  // gorunurken bos agacin tanitimi cizilmez; kart kapaninca ya da gizlenince tanitim (kapatilmadiysa) geri gelir
  initStartCard({ shownChange: () => schedule() });
  registerMapSearch(onSearch);
  store.on('change', (d) => { if (treeNeeds(d)) schedule(); });
  for (const ev of ['viewAs', 'presenting', 'preview', 'multiAdd', 'commandLinks']) store.on(ev, () => draw());
  for (const ev of ['selection', 'multiSelection']) store.on(ev, paintSelection);
  store.on('leftTab', (key) => { if (key === 'layers' && dirty) draw(true); });
  store.on('connection', () => { if (host) syncOfflineControls(host, store.connected); });
  draw(true);
}

// Test ve tanilama: simdi ciz
export const drawTreeNow = () => draw(true);
