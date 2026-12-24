// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ozellikler panelindeki "Komutanlik" bolumu
// (docs/SPEC-v25.md 5.3e, 5.5, 5.13, 5.14). Bolumun butun icerigi panelData'dan kurulur; inspector.js yeniden cizim imzasini
// commandSig ile ayni veriden alir. Masada duzenlenir; delegede, "Gozuyle bak"ta ve kayit onizlemesinde salt okunur.
import { store } from '../store.js';
import { el } from '../ui.js';
import { svgIcon, popupMenu } from '../map.js';
import { markLocal, markWrite } from '../offline.js';
import { focusItem } from '../render.js';
import { iconHTML } from '../icons.js';
import { canFight, fmtNum, forceStats } from '../unit-text.js';
import { openAttackFromCommand } from '../attack.js';
import { openMergeDialog } from '../merge-dialog.js';
import { upkeepBar } from '../upkeep.js';
import { linkMenuRows, linksAllOn, toggleLinks } from '../commandlinks.js';
import { canSeeEntity } from '/shared/visibility.js';
import { LEVEL_TEXT_MAX, closedToOwnSide, linkProblems, ownViewers } from '/shared/command.js';
import {
  canWrite, commandMembers, commandModel, commandNode, commandOf, commandTotals, deskEye, factionOf, levelLabel, levelNote, levelOptions, titleOf,
} from '../command-model.js';
import { closedLines } from '../command-reveal.js';
import { DESK_NOTE, commandOptionText, commandRows } from '../command-dialog.js';
import {
  attachTo, detach, keyHint, openAttachMenu, openDissolveDialog, openRevealDialog, panToItem, selectCommandUnits, startAttach, startPlaceCommand,
} from '../command-actions.js';
import { t, pick } from '/shared/i18n.js';

const ROWS_MAX = 100; // bolumde cizilen bagli satir; kalani agactadir
const TYPES_MAX = 6;
let rowsShown = { id: '', n: ROWS_MAX };

const viewItem = (id) => store.view().itemsById.get(id) || null;
const nCommands = (n) => t('{n} komutanlık', n === 1 ? '{n} command' : '{n} commands', { n: fmtNum(n) });
const nUnits = (n) => t('{n} birlik', n === 1 ? '{n} unit' : '{n} units', { n: fmtNum(n) });

// Kendi tarafindan bu ogeyi gorenler (5.3e): girisler, sonra yalniz kabineyle gorenler
function ownSeers(item) {
  const own = ownViewers(store.raw, item.factionId);
  const layer = store.rawLayer(item.layerId);
  const people = (store.raw.profiles || []).filter((p) => p.role !== 'admin' && (own.profiles.includes(p.id) || (p.groupIds || []).some((g) => own.groups.includes(g))));
  return people.filter((p) => canSeeEntity(p, item, layer)).map((p) => pick(p, 'displayName') || p.username);
}

// Bagli satirlar, onden sirali: [{ id, depth, command }]; en cok ROWS_MAX
function memberRows(id, max) {
  const out = [];
  let total = 0;
  const walk = (n, depth) => {
    for (const ch of n.children) {
      total++;
      if (out.length < max) out.push({ id: ch.id, depth, command: true });
      walk(ch, depth + 1);
    }
    for (const u of n.units) {
      total++;
      if (out.length < max) out.push({ id: u, depth, command: false });
    }
  };
  const node = commandNode(id);
  if (node) walk(node, 0);
  return { rows: out, total };
}

// Satirdaki sayi: masada birim; delegede gordugu sayilar (tahmin "~"), gucu gorunmuyorsa bos
function rowCount(it, desk) {
  if (!it) return '';
  if (desk) { const n = forceStats(it).count; return n ? fmtNum(n) : ''; }
  const list = Array.isArray(it.forcesView) ? it.forcesView : [];
  if (!list.length) return '';
  return `${list.some((x) => x.approx) ? '~' : ''}${fmtNum(list.reduce((s, x) => s + (Number(x.count) || 0), 0))}`;
}

// Bolumun verisi; null: cizilecek bir sey yok
function panelData(itemId) {
  const item = viewItem(itemId);
  if (!item || item.type !== 'marker') return null;
  const desk = deskEye();
  const write = canWrite();
  const node = commandNode(itemId);
  const up = commandOf(itemId);
  const upRow = up ? { id: up, name: titleOf(viewItem(up)) } : null;
  if (!node) {
    const links = desk && item.factionId ? [...commandModel().nodes.values()].some((n) => n.factionId === item.factionId) : false;
    return upRow || (links && write) ? { kind: 'unit', write, up: upRow, links: links && write } : null;
  }
  const max = rowsShown.id === itemId ? rowsShown.n : ROWS_MAX;
  const { rows, total } = memberRows(itemId, max);
  const members = commandMembers(itemId);
  const totals = commandTotals(itemId);
  const data = {
    kind: 'command', desk, write, level: node.level, levelText: node.levelText || '', levelName: levelLabel(node), up: upRow, total,
    rows: rows.map((r) => { const it = viewItem(r.id); return { ...r, name: titleOf(it), count: rowCount(it, desk), icon: (it && it.icon) || {}, status: (it && it.status) || 'active', level: r.command ? levelLabel(commandNode(r.id)) : '' }; }),
    commands: members.filter((id) => commandNode(id)).length, totals: { ...totals, types: totals.types.slice(0, TYPES_MAX), more: Math.max(0, totals.types.length - TYPES_MAX) },
    linksOn: linksAllOn(),
  };
  if (!desk) return data;
  data.party = !!factionOf(item.factionId);
  data.fighters = write ? [itemId, ...members].filter((id) => canFight(store.rawItem(id))).length : 0;
  data.direct = node._units.length;
  if (write) {
    const ups = data.party ? commandRows(item.factionId).filter((r) => r.node.id !== itemId) : [];
    data.ups = ups.map((r) => ({ value: r.node.id, label: commandOptionText(r), disabled: r.node.id !== up && !!linkProblems(store.raw, [itemId], r.node.id) }));
    data.note = up ? levelNote(node, (store.rawItem(up) || {}).command) : '';
    if (data.party) {
      const closed = closedToOwnSide(store.raw, [itemId]);
      const under = closedToOwnSide(store.raw, [...node._units, ...node._children.map((c) => c.id)]);
      const own = ownViewers(store.raw, item.factionId);
      data.seers = { names: ownSeers(item), any: own.profiles.length + own.groups.length > 0, closed: closed.hidden.length + closed.approx.length > 0 };
      data.under = { ids: [...new Set([...under.hidden, ...under.approx])], lines: closedLines({ ...under, strength: [] }) };
    }
  }
  return data;
}

// inspector.js imzasi: bolumun cizdigi her sey
export function commandSig(itemId) {
  return JSON.stringify(panelData(itemId));
}

// ---------------------------------------------------------------- cizim

function nameButton(up) {
  return markLocal(el('button.cmd-link', {
    type: 'button', dataset: { field: 'command.up' }, title: t('Üst komutanlığı seç', 'Select the higher command'),
    onclick: () => { store.select({ kind: 'item', id: up.id }); panToItem(up.id); },
  }, up.name));
}

const smallBtn = (text, field, onclick, opts = {}) => {
  const b = el(`button.btn.sm${opts.cls ? `.${opts.cls}` : ''}`, { type: 'button', dataset: { field }, title: opts.title || undefined, disabled: !!opts.disabled, onclick }, text);
  return opts.local ? markLocal(b) : markWrite(b);
};

// Birlik (komutanlik olmayan isaret): tek satir (5.5). "Kendi tarafı güç sayılarını görüyor" satiri (5.3b) forces.js'te
function unitBlock(itemId, d, h) {
  const rows = [];
  if (d.up || d.links) {
    rows.push(h.fieldRow(t('Bağlı olduğu komutanlık', 'Attached to'), el('div.cmd-up-row', {},
      d.up ? nameButton(d.up) : el('span.insp-muted', {}, t('Bağlı değil', 'Not attached')),
      d.write ? el('span.cmd-up-btns', {},
        smallBtn(d.up ? t('Değiştir', 'Change') : t('Bağla', 'Attach'), 'command.attach', () => openAttachMenu([itemId]), { title: t('Komutanlığa bağla ({k})', 'Attach to a command ({k})', { k: keyHint('attach', 'K') }) }),
        // SPEC-v28 6: komutanliktan cikarma "Bagi kaldir" (bolmedeki "Birini ayir" ile karismasin)
        d.up ? smallBtn(t('Bağı kaldır', 'Detach'), 'command.detach', () => detach([itemId])) : null) : null), 'insp-inline'));
  }
  return el('section.insp-sec.cmd-sec.cmd-unit', {}, ...rows);
}

function memberNode(itemId, r, d) {
  const ico = el('span.item-ico.marker', { 'aria-hidden': 'true' });
  try { ico.innerHTML = iconHTML({ ...r.icon, echelon: 'none' }, { size: 22, status: r.status }); } catch { /* ikon cizilemedi */ }
  const li = el('li.cmd-member', {},
    ico,
    markLocal(el('button.cmd-member-name', {
      type: 'button', dataset: { field: `member.${r.id}` }, title: t('Seç: {n}', 'Select: {n}', { n: r.name }), onclick: () => { store.select({ kind: 'item', id: r.id }); panToItem(r.id); },
    }, r.name, r.level ? el('small', {}, ` ${r.level}`) : null)),
    el('span.cmd-member-count', {}, r.count),
    markLocal(el('button.icon-btn', { type: 'button', title: t('Odaklan', 'Focus'), 'aria-label': t('{n}: odaklan', '{n}: focus', { n: r.name }), dataset: { field: `focus.${r.id}` }, onclick: () => focusItem(r.id, { select: false }) }, svgIcon('target'))),
    d.write ? markWrite(el('button.icon-btn', { type: 'button', title: t('Bağı kaldır', 'Detach'), 'aria-label': t('{n}: bağı kaldır', '{n}: detach', { n: r.name }), dataset: { field: `detach.${r.id}` }, onclick: () => detach([r.id]) }, svgIcon('x'))) : null);
  li.style.setProperty('--depth', String(r.depth));
  return li;
}

function membersBlock(itemId, d) {
  const sum = [d.commands ? nCommands(d.commands) : '', nUnits(d.total - d.commands)].filter(Boolean).join(', ');
  if (!d.total) return el('p.insp-muted', {}, d.write ? t('Henüz bağlı birlik yok. "Birlik bağla" ile haritadan seçin.', 'No attached units yet. Choose them on the map with "Attach units".') : t('Bağlı birlik yok.', 'No attached units.'));
  const left = d.total - d.rows.length;
  const det = el('details.cmd-members', { open: true },
    el('summary', { dataset: { field: 'command.members' } }, el('b', {}, t('Bağlı birlikler', 'Attached units')), el('span.hint', {}, ` ${sum}`)),
    el('ul.cmd-member-list', {}, ...d.rows.map((r) => memberNode(itemId, r, d))),
    left > 0 ? smallBtn(t('Daha fazla ({n})', 'Show more ({n})', { n: left }), 'command.more', () => {
      rowsShown = { id: itemId, n: d.rows.length + ROWS_MAX };
      store.emit('commandLinks', linksAllOn()); // inspector yeniden cizer
    }, { local: true }) : null);
  return det;
}

function totalsBlock(d) {
  const x = d.totals;
  const head = d.desk
    ? t('{n} birlik, {k} birim, değer {v}', x.units === 1 ? '{n} unit, {k} troops, value {v}' : '{n} units, {k} troops, value {v}', { n: fmtNum(x.units), k: fmtNum(x.count), v: fmtNum(x.value) })
    : t('{n} birlik, {k} birim', x.units === 1 ? '{n} unit, {k} troops' : '{n} units, {k} troops', { n: fmtNum(x.units), k: `${x.approx ? '~' : ''}${fmtNum(x.count)}` });
  return el('div.cmd-totals', {},
    el('div', {}, el('b', {}, t('Toplam güç', 'Total strength')), ` ${head}`),
    x.types.length ? el('ul.cmd-types', {}, ...x.types.map((y) => el('li', {}, `${y.name} `, el('b', {}, `${y.approx ? '~' : ''}${fmtNum(y.count)}`))),
      x.more ? el('li.insp-muted', {}, t('{n} tür daha', x.more === 1 ? '{n} more type' : '{n} more types', { n: x.more })) : null) : null,
    x.hidden ? el('div.insp-muted', {}, t('{n} birliğin gücü görünmüyor', x.hidden === 1 ? 'strength not shown for {n} unit' : 'strength not shown for {n} units', { n: x.hidden })) : null,
    x.approx ? el('div.insp-muted', {}, t('"~" işaretli sayılar istihbarat tahminidir.', 'Counts marked "~" are intelligence estimates.')) : null);
}

function levelBlock(itemId, d, h) {
  const send = (command) => h.sendItem(itemId, { command });
  const rows = [h.fieldRow(t('Seviye', 'Level'), h.selectControl('command.level', levelOptions(), d.level, (level) => send({ level, ...(level === 'custom' && d.levelText ? { levelText: d.levelText } : {}) })), 'insp-inline')];
  if (d.level === 'custom') {
    const input = el('input.input', { type: 'text', maxlength: String(LEVEL_TEXT_MAX), dataset: { field: 'command.levelText' }, 'aria-label': t('Özel seviye', 'Custom level') });
    input.value = d.levelText;
    const commit = () => { const v = input.value.trim(); if (v !== d.levelText) send({ level: 'custom', ...(v ? { levelText: v } : {}) }); };
    input.addEventListener('change', commit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); input.blur(); } });
    rows.push(h.fieldRow(t('Özel seviye', 'Custom level'), input, 'insp-inline'));
  }
  const opts = [{ value: '', label: t('Üst komutanlık yok', 'No higher command') }, ...d.ups];
  const upValue = d.up ? d.up.id : '';
  const sel = h.selectControl('command.parent', opts, upValue, async (to) => {
    const done = to ? await attachTo([itemId], to) : await detach([itemId]);
    if (!done) sel.value = upValue; // vazgecildi ya da reddedildi: liste bugunku uste doner
  });
  rows.push(h.fieldRow(t('Üst komutanlık', 'Higher command'), sel, 'insp-inline'));
  if (d.note) rows.push(el('p.insp-muted', {}, d.note));
  return rows;
}

function deskButtons(itemId, d) {
  const n = d.fighters;
  return el('div.insp-row-btns.cmd-btns', {},
    smallBtn(t('Hepsini seç ({k})', 'Select all ({k})', { k: keyHint('commandSelect', 'H') }), 'command.selectAll', () => selectCommandUnits(itemId), { local: true }),
    // SPEC-v28 5.3: agac satir menusuyle ayni adlar; pencere ya da kip acan dugme uc noktayla biter
    smallBtn(t('Birlik bağla…', 'Attach units…'), 'command.attachUnits', () => startAttach(itemId), { disabled: !d.party, title: d.party ? '' : t('Önce taraf seçin', 'Pick a party first') }),
    smallBtn(t('Komutanlığın hepsiyle saldır ({n}) ({k})', 'Attack with all units ({n}) ({k})', { n: fmtNum(n), k: keyHint('attack', 'F') }), 'command.attack', () => openAttackFromCommand(itemId),
      { disabled: !n, title: n ? '' : t('Bu komutanlığın savaşacak birliği yok', 'This command has no units that can fight') }),
    linksButton(d, true),
    smallBtn(t('Geri birleştir…', 'Merge back…'), 'command.mergeBack', () => openMergeDialog([itemId, ...commandNode(itemId).units], { into: itemId, dissolve: true }),
      { disabled: !d.direct, title: t('Doğrudan bağlı birlikleri komutanlığın ikonunda birleştirir', 'Merges the directly attached units into the icon of the command') }),
    smallBtn(t('Alt komutanlık koy…', 'Place a lower command…'), 'command.placeUnder', () => startPlaceCommand({ factionId: (store.rawItem(itemId) || {}).factionId, parentId: itemId }), { disabled: !d.party }),
    smallBtn(t('Komutanlığı kaldır…', 'Remove command…'), 'command.dissolve', () => openDissolveDialog(itemId)));
}

function linksButton(d, menu) {
  const b = smallBtn(t('Bağ çizgileri ({k})', 'Link lines ({k})', { k: keyHint('commandLinks', 'Y') }), 'command.links', () => { if (menu) popupMenu(b, linkMenuRows()); else toggleLinks(); }, { local: true });
  b.setAttribute('aria-pressed', d.linksOn ? 'true' : 'false');
  return b;
}

// Kendi tarafinda kim goruyor (5.3e)
function seersBlock(itemId, d) {
  if (!d.seers) return null;
  const s = d.seers;
  const text = !s.any ? t('Tarafın girişi yok; yalnız Kriz Masası görüyor.', 'The party has no sign-in; only the Crisis Staff sees it.')
    : s.names.length ? t('Kendi tarafında görenler: {n}', 'Seen on its own side by: {n}', { n: s.names.join(', ') }) : t('Kendi tarafında kimse görmüyor', 'Nobody on its own side sees it');
  return el('div.cmd-seers', {},
    el('div.cmd-up-row', {}, el('span', {}, text), s.any && s.closed ? smallBtn(t('Göster', 'Show'), 'command.reveal', () => openRevealDialog([itemId], itemId)) : null),
    d.under.ids.length && s.any ? el('div.cmd-up-row', {}, el('span', {}, `${t('Kendi tarafına kapalı: {n}', 'Hidden from own side: {n}', { n: d.under.ids.length })} (${d.under.lines.join(' · ')})`),
      smallBtn(t('Göster', 'Show'), 'command.revealUnder', () => openRevealDialog(d.under.ids, itemId))) : null);
}

// inspector.js cagirir; h: inspector form yardimcilari (fieldRow, selectControl, sendItem). Dugum ya da null
export function commandSection(itemId, h = null) {
  const d = panelData(itemId);
  if (!d || !h) return null;
  if (d.kind === 'unit') return unitBlock(itemId, d, h);
  const title = el('h4.insp-sec-title.zm-sec-label', {}, svgIcon('flag', 'insp-sec-ico'), ` ${t('Komutanlık', 'Command')}`);
  if (!d.write) {
    return el('section.insp-sec.cmd-sec', {}, title,
      h.readRow(t('Seviye', 'Level'), d.levelName),
      d.up ? h.fieldRow(t('Üst komutanlık', 'Higher command'), nameButton(d.up), 'ro') : null,
      totalsBlock(d),
      membersBlock(itemId, d),
      el('div.insp-row-btns.cmd-btns', {},
        smallBtn(d.desk ? t('Hepsini göster', 'Show all') : t('Hepsini vurgula ({k})', 'Highlight all ({k})', { k: keyHint('commandSelect', 'H') }), 'command.selectAll', () => selectCommandUnits(itemId), { local: true }),
        linksButton(d, false)));
  }
  return el('section.insp-sec.cmd-sec', {}, title,
    ...levelBlock(itemId, d, h),
    d.party ? null : el('p.cmd-warn', {}, t('Tarafı yok: ona birlik bağlanamaz.', 'It has no party: units cannot be attached to it.')),
    totalsBlock(d),
    membersBlock(itemId, d),
    seersBlock(itemId, d),
    deskButtons(itemId, d),
    upkeepBar(() => [itemId, ...commandMembers(itemId)]).el, // SPEC-v44 1.1
    el('p.insp-muted', {}, DESK_NOTE()));
}

export function initCommandPanel() {}
