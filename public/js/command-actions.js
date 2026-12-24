// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Komutanlik eylemleri (docs/SPEC-v25.md 5.3, 5.6, 5.7, 5.9,
// 5.10, 5.15): hepsini secme, H, yer secme ve birlik baglama kipleri (pick.js), sag tik satirlari, birlik dugmeleri, silme kapisi.
// Pencereler command-dialog.js'te, "kendi tarafina goster" secenegi command-reveal.js'te.
import { store } from './store.js';
import { el, toast, errorMessage } from './ui.js';
import { requestTool } from './draw.js';
import { registerDeletePrompt, overlayPadding } from './render.js';
import { registerItemRows, registerMapRows } from './contextmenu.js';
import { registerPickMode, pickNote, pickRefresh } from './pick.js';
import { registerUnitAction } from './unit-actions.js';
import { hintOf } from './shortcuts.js';
import { markWrite, syncOfflineControls } from './offline.js';
import { prefersReducedMotion } from './mapview.js';
import { isCommand, linkProblems, commandNamePair } from '/shared/command.js';
import {
  canWrite, commandChain, commandMembers, commandNode, commandOf, factionOf, levelLabel, partyLabel, titleOf,
} from './command-model.js';
import { revealBlock, leavesOwnTree, leavesText } from './command-reveal.js';
import {
  attachTo, assignToast, deletePrompt, linkable, nUnits, openAttachDialog, openCommandForm, openDissolveDialog, namesOf, placeCommandAt, sendAssign, takenFromOthers, undoText,
} from './command-dialog.js';
import { t, pick } from '/shared/i18n.js';

export { revealBlock } from './command-reveal.js';
export { attachTo, changeFactionDialog, detach, openDissolveDialog, openRevealDialog } from './command-dialog.js';

let ctx = null;
const announce = (text) => store.emit('multi:announce', text);
const mapOf = () => (ctx && ctx.map) || null;

// Kisayol tablosundaki tus; tablo henuz bos ise yazili tus (8.1: ipuclari tek tablodan)
export const keyHint = (id, fallback) => hintOf(id) || fallback;

// ---------------------------------------------------------------- secim ve vurgu (5.9, 5.13)

// Masada coklu secim acik mi; baska aractaysa Sec aracina gecer (cizim taslaginda bugunku onayla)
function multiReady() {
  if (!canWrite()) return false;
  return store.canMultiSelect() || (requestTool('select') !== false && store.canMultiSelect());
}

function selectionText(r) {
  const n = store.selectedItemIds().length;
  const { locked = 0, over = 0 } = (r && r.dropped) || {};
  return locked || over
    ? t('{n} birlik seçildi; {k} kilitli katmanda, {m} sınır dışında', '{n} units selected; {k} on locked layers, {m} over the limit', { n, k: locked, m: over })
    : t('{n} birlik seçildi', n === 1 ? '{n} unit selected' : '{n} units selected', { n });
}

function selectIds(ids) {
  const r = store.selectMany(ids);
  const text = selectionText(r);
  const { locked = 0, over = 0 } = (r && r.dropped) || {};
  if (locked || over) toast(text, 'warn', 5000);
  announce(text);
  return store.selectedItemIds().length > 0;
}

// Delege, "Gozuyle bak" ve onizleme: secim tekli kalir; baglilar cizgi ve halkayla vurgulanir (commandlinks.js)
function highlight(id) {
  store.select({ kind: 'item', id });
  const n = commandMembers(id).length;
  announce(t('{c}: {u} vurgulandı', '{c}: {u} highlighted', { c: titleOf(store.view().itemsById.get(id)), u: nUnits(n) }));
  panToItem(id);
  return true;
}

// 5.9: alt komutanliklar ve kendisi dahil. add: secime ekler; up: bir ust komutanlik. Delegede vurgular. Doner: bir sey secildi mi
export function selectCommandUnits(id, { add = false, up = false } = {}) {
  const target = up ? commandOf(id) || id : id;
  if (!commandNode(target) || store.isPresenting()) return false;
  if (!canWrite()) return highlight(target);
  if (!multiReady()) return false;
  const base = add ? store.selectedItemIds() : [];
  const done = selectIds([...new Set([...base, target, ...commandMembers(target)])]);
  lastH = done && !add ? { sel: [...store.selectedItemIds()], commands: [target] } : null;
  return done;
}

// H'nin biraktigi secim (sure siniri yok): sonraki basis bir ust (8.4)
let lastH = null;
const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

// H (8.4): birlikte dogrudan komutanligi, komutanlikta kendisi, karisik secimde hepsininki. Doner: secildi mi
export function selectCommandOfSelection() {
  if (store.isPresenting()) return false;
  const sel = store.selectedItemIds();
  const again = !!lastH && sel.length > 0 && sameSet(sel, lastH.sel);
  let commands;
  if (again) {
    const ups = lastH.commands.map((id) => commandOf(id) || id);
    if (ups.every((id, i) => id === lastH.commands[i])) {
      const text = t('En üst komutanlık', 'Topmost command');
      toast(text, 'info', 2500);
      announce(text);
      return true;
    }
    commands = [...new Set(ups)];
  } else {
    commands = [...new Set(sel.map((id) => (commandNode(id) ? id : commandOf(id))).filter(Boolean))];
  }
  if (!commands.length) {
    toast(sel.length ? t('Seçilenler bir komutanlığa bağlı değil.', 'The selection is not attached to a command.') : t('Önce bir birlik ya da komutanlık seçin.', 'Select a unit or a command first.'), 'info', 3000);
    return false;
  }
  if (!canWrite()) {
    const done = highlight(commands[0]);
    lastH = { sel: [...store.selectedItemIds()], commands: [commands[0]] };
    return done;
  }
  if (!multiReady()) return false;
  const done = selectIds([...new Set(commands.flatMap((id) => [id, ...commandMembers(id)]))]);
  lastH = done ? { sel: [...store.selectedItemIds()], commands } : null;
  return done;
}

// Hedef ekranda degilse harita yumusak kayar, yakinlik degismez (5.8). Doner: kaydi mi
export function panToItem(id) {
  const map = mapOf();
  const it = store.view().itemsById.get(id);
  if (!map || typeof map.latLngToContainerPoint !== 'function' || !it || !it.geometry || it.geometry.type !== 'Point') return false;
  const [lng, lat] = it.geometry.coordinates;
  const p = map.latLngToContainerPoint({ lat, lng });
  const size = map.getSize();
  const pad = overlayPadding();
  const edge = 24;
  if (p.x >= pad.left + edge && p.y >= pad.top + edge && p.x <= size.x - pad.right - edge && p.y <= size.y - pad.bottom - edge) return false;
  const mid = { x: pad.left + (size.x - pad.left - pad.right) / 2, y: pad.top + (size.y - pad.top - pad.bottom) / 2 };
  map.panBy([p.x - mid.x, p.y - mid.y], { animate: !prefersReducedMotion(), duration: 0.4 });
  return true;
}

// Yaniti yamadan once gelen yeni oge: gorunumde belirince secilir
function selectWhenThere(id) {
  if (!id) return;
  if (store.view().itemsById.has(id)) { store.select({ kind: 'item', id }); return; }
  const off = store.on('change', () => {
    if (!store.view().itemsById.has(id)) return;
    off();
    if (canWrite()) store.select({ kind: 'item', id });
  });
  setTimeout(off, 5000);
}

// ---------------------------------------------------------------- pencereler

// 5.6 tek pencere. opts: { factionId, latlng, itemId, memberIds, parentId, level }. Yer, ikon ve uye yoksa yer secme kipi acilir.
// Doner: Promise<kurulan komutanlik kimligi | false>
export async function openCommandDialog(opts = {}) {
  if (!canWrite()) return false;
  if (!opts.latlng && !opts.itemId && !(opts.memberIds && opts.memberIds.length)) return startPlaceCommand(opts);
  const id = await openCommandForm(opts, { map: mapOf() });
  if (id) selectWhenThere(id);
  return id;
}

// 5.7 "Komutanliga bagla" kucuk penceresi. Doner: Promise<bool>
export async function openAttachMenu(ids, anchor) { // eslint-disable-line no-unused-vars
  if (!canWrite()) return false;
  return openAttachDialog(ids, { onCreate: (list) => openCommandDialog({ memberIds: list }) });
}

// ---------------------------------------------------------------- 5.7 "Birlik bagla" kipi (pick 'attach')

let attachReveal = null;

// Doner: kip acildi mi
export function startAttach(commandId) {
  const item = store.rawItem(commandId);
  if (!canWrite() || !isCommand(item)) return false;
  if (!factionOf(item.factionId)) { toast(t('Komutanlığa birlik bağlamak için önce tarafını seçin.', 'Pick the party of the command before attaching units.'), 'warn', 5000); return false; }
  if (!multiReady()) return false;
  attachReveal = null;
  if (!store.setPick({ mode: 'attach', commandId, ids: [] })) return false;
  store.emit('map:reveal');
  announce(t('Bağlanacak birlikleri haritada seçin', 'Choose the units to attach on the map'));
  return true;
}

// Tikin neden gecersiz oldugu ('' gecerli)
export function attachProblem(p, id) {
  const it = store.rawItem(id);
  const cmd = store.rawItem(p.commandId);
  if (!it || !cmd || it.type !== 'marker' || !it.factionId || it.factionId !== cmd.factionId) return t('Bu öğe başka tarafın', 'This item belongs to another party');
  if (id === p.commandId) return t('Bu, komutanlığın kendisi', 'This is the command itself');
  if (p.ids.includes(id)) return '';
  if (commandOf(id) === p.commandId) return t('Bu birlik zaten bu komutanlığa bağlı', 'This unit is already attached to this command');
  const bad = linkProblems(store.raw, [...p.ids, id], p.commandId);
  return bad ? t(bad.tr, bad.en) : '';
}

const setAttachIds = (p, ids) => store.setPick({ ...p, ids });

async function confirmAttach(p) {
  if (!p.ids.length) { pickNote(t('Önce en az bir birlik işaretleyin', 'Mark at least one unit first')); return; }
  const block = revealBlock([...p.ids, p.commandId], { initial: attachReveal });
  try {
    const r = await sendAssign(p.ids, p.commandId, block ? block.value() : undefined);
    if (store.pick && store.pick.mode === 'attach' && store.pick.commandId === p.commandId) store.setPick(null);
    assignToast(r, p.commandId);
  } catch (e) {
    pickRefresh();
    pickNote(errorMessage(e));
  }
}

function attachExtra(p) {
  const out = [];
  if (p.ids.length) {
    const block = revealBlock([...p.ids, p.commandId], { compact: true, initial: attachReveal, onChange: () => { attachReveal = block.state(); pickRefresh(); } });
    if (block) out.push(block.node);
    const taken = takenFromOthers(p.ids, p.commandId);
    if (taken) out.push(el('span.hint', {}, t('{n} birlik başka komutanlıktan alınacak', taken === 1 ? '{n} unit will be taken from another command' : '{n} units will be taken from another command', { n: taken })));
    const lost = leavesOwnTree(p.ids, p.commandId, block ? block.changes() : []);
    if (lost.length) out.push(el('span.cmd-warn', {}, leavesText(lost.length)));
  }
  const go = markWrite(el('button.btn.sm.primary', { type: 'button', disabled: !p.ids.length, dataset: { field: 'attach.confirm' }, onclick: () => confirmAttach(store.pick || p) }, t('Bağla (Enter)', 'Attach (Enter)')));
  out.push(go);
  syncOfflineControls({ querySelectorAll: () => [go] }, store.connected);
  return out;
}

export const attachMode = {
  text: (p) => t('{c}: {n} birlik işaretli. Birliklere tıklayın, yeniden tıklayınca çıkar.', p.ids.length === 1 ? '{c}: {n} unit marked. Click units; click again to unmark.' : '{c}: {n} units marked. Click units; click again to unmark.',
    { c: titleOf(store.rawItem(p.commandId)), n: p.ids.length }),
  problem: attachProblem,
  onItem: (p, id) => setAttachIds(p, p.ids.includes(id) ? p.ids.filter((x) => x !== id) : [...p.ids, id]),
  onBox: (p, ids) => {
    let next = p;
    let skipped = 0;
    for (const id of ids) {
      if (next.ids.includes(id)) continue;
      if (attachProblem(next, id)) skipped++;
      else next = { ...next, ids: [...next.ids, id] };
    }
    if (next !== p) setAttachIds(p, next.ids);
    pickNote(skipped ? t('{n} öğe bağlanamaz, işaretlenmedi', skipped === 1 ? '{n} item cannot be attached and was not marked' : '{n} items cannot be attached and were not marked', { n: skipped }) : '');
  },
  // klavye: vurgulanan ve isaretli olmayan aday isaretlenir; isaretliyse ya da aday yoksa baglanir
  onEnter: (p, id) => {
    if (id && !p.ids.includes(id)) {
      const why = attachProblem(p, id);
      pickNote(why);
      if (!why) setAttachIds(p, [...p.ids, id]);
      return;
    }
    confirmAttach(p);
  },
  candidates: (p) => {
    const cmd = store.rawItem(p.commandId);
    const ups = new Set([p.commandId, ...commandChain(p.commandId)]);
    if (!cmd) return [];
    return store.view().items.filter((it) => it.type === 'marker' && it.factionId === cmd.factionId && !ups.has(it.id) && commandOf(it.id) !== p.commandId && store.isLayerShown(it.layerId)).map((it) => it.id);
  },
  extra: attachExtra,
};

// ---------------------------------------------------------------- 5.6 "Komutanlik koy" kipi (pick 'place')

// opts: { factionId, level, parentId }. Doner: false (acilamaz) ya da Promise<bool> (kip acildi mi)
export function startPlaceCommand(opts = {}) {
  if (!canWrite()) return false;
  return openCommandForm({ factionId: opts.factionId, level: opts.level, parentId: opts.parentId }, { place: true }).then((value) => {
    if (!value || !multiReady()) return false;
    placing = { queue: Promise.resolve(), names: [], count: 0 };
    const on = store.setPick({ mode: 'place', spec: { ...value, keep: false } });
    if (on) {
      store.emit('map:reveal');
      const box = document.getElementById('map');
      if (box && typeof box.focus === 'function') box.focus({ preventScroll: true });
      announce(t('Komutanlığın yerini haritada seçin', 'Choose the place of the command on the map'));
    }
    return on;
  });
}

let placing = null; // { queue, names: [bu kipte verilen adlar], count }

// Ilk komutanlik pencerede yazilan adi, sonrakiler siradaki oneriyi alir; yamasi henuz gelmeyenler de sayilir
export const nextPlaceName = (spec, names) => pick(nextPlaceNames(spec, names), 'title');
function nextPlaceNames(spec, names) {
  if (!names.length) return namesOf(spec);
  const items = [...store.raw.items, ...names.filter((n) => !store.raw.items.some((it) => it.title === n.title && isCommand(it)))
    .map((n, i) => ({ id: `yeni-${i}`, type: 'marker', ...n, factionId: spec.factionId, command: { level: spec.level, ...(spec.levelText ? { levelText: spec.levelText } : {}) } }))];
  return commandNamePair(items, spec.factionId, spec.level, spec.levelText || '');
}

function placeOne(p, latlng, keep) {
  const state = placing || (placing = { queue: Promise.resolve(), names: [], count: 0 });
  const spec = p.spec;
  const names = nextPlaceNames(spec, state.names);
  const title = pick(names, 'title');
  const first = !state.names.length;
  state.names.push(names);
  if (!keep) store.setPick(null);
  else pickRefresh();
  const at = { lat: latlng.lat, lng: latlng.lng };
  state.queue = state.queue.then(() => placeCommandAt(spec, at, names, { first })).then((id) => {
    state.count++;
    if (keep) { announce(t('{n} kondu', '{n} placed', { n: title })); pickRefresh(); return; }
    toast(t('Komutanlık kuruldu: {n}. {u}', 'Command created: {n}. {u}', { n: title, u: undoText() }), 'ok', 6000);
    selectWhenThere(id);
  }, (e) => {
    state.names = state.names.filter((x) => x !== names);
    toast(errorMessage(e), 'error', 6000);
    pickRefresh();
  });
  return state.queue;
}

export const placeMode = {
  text: (p) => t('"{n}" ({l}, {p}) için haritaya tıklayın; Shift+tık art arda koyar, Enter haritanın ortasına koyar.', 'Click the map to place "{n}" ({l}, {p}); Shift+click keeps placing, Enter places it at the map center.',
    { n: nextPlaceName(p.spec, placing ? placing.names : []), l: levelLabel(p.spec), p: partyLabel(p.spec.factionId) }),
  onMap: (p, latlng, e) => placeOne(p, latlng, !!(e && e.shiftKey) || p.spec.keep),
  onEnter: (p) => { const map = mapOf(); if (map) placeOne(p, map.getCenter(), p.spec.keep); },
  // dokunmatikte Shift yok: "art arda" kutusu ayni isi gorur
  extra: (p) => {
    const box = el('input', { type: 'checkbox', dataset: { field: 'place.keep' } });
    box.checked = p.spec.keep;
    box.addEventListener('change', () => store.setPick({ ...p, spec: { ...p.spec, keep: box.checked } }));
    return [el('label.check', {}, box, el('span', {}, t('Art arda koy', 'Keep placing'))),
      placing && placing.count ? el('span.hint', {}, t('{n} kondu', '{n} placed', { n: placing.count })) : null];
  },
};

// ---------------------------------------------------------------- sag tik (6.5 genel kural: secimin icindeyse butun secim)

export function unitRows({ id, item, ids, inSelection }) {
  if (!canWrite()) return [];
  const rows = [];
  const raw = store.rawItem(id) || item;
  const sel = store.selectedItemIds();
  const set = linkable(ids);
  if (isCommand(raw) && !inSelection) {
    const others = linkable(sel.filter((x) => x !== id)).ids;
    if (others.length && factionOf(raw.factionId)) {
      rows.push({ label: t('Seçili {n} birliği buna bağla', others.length === 1 ? 'Attach {n} selected to this' : 'Attach {n} selected to this', { n: others.length }), icon: 'link', onClick: () => attachTo(others, id) });
    }
    rows.push({ label: t('Komutanlığın bütün birliklerini seç', 'Select all units of the command'), icon: 'select', hint: keyHint('commandSelect', 'H'), onClick: () => selectCommandUnits(id) });
    // SPEC-v28 3.2, 3.3: baglama satirlari link simgesi; sonuk satir nedenini parantezde soyler
    const party = !!factionOf(raw.factionId);
    rows.push(party
      ? { label: t('Birlik bağla…', 'Attach units…'), icon: 'link', onClick: () => startAttach(id) }
      : { label: t('Birlik bağla… (önce taraf seçin)', 'Attach units… (pick a party first)'), icon: 'link', disabled: true });
  }
  if (set.ids.length) {
    const many = inSelection && ids.length > 1;
    // "Seçili {n} birlik" basligini ayni yuvada once gelen unit-actions.js yazar (6.5)
    rows.push({ label: t('Komutanlığa bağla…', 'Attach to a command…'), icon: 'link', hint: keyHint('attach', 'K'), onClick: () => openAttachMenu(set.ids) });
    if (many) rows.push({ label: t('Bu birliklerden komutanlık kur…', 'Create a command from these units…'), icon: 'command', hint: keyHint('command', 'Shift+K'), onClick: () => openCommandDialog({ memberIds: set.ids }) });
    else if (!isCommand(raw)) rows.push({ label: t('Bu ikonu komutanlık yap…', 'Make this a command…'), icon: 'command', onClick: () => openCommandDialog({ itemId: id }) });
  } else if (!inSelection && !isCommand(raw)) {
    rows.push({ label: t('Bu ikonu komutanlık yap (önce taraf seçin)', 'Make this a command (pick a party first)'), icon: 'command', disabled: true });
  }
  if (isCommand(raw) && !inSelection) rows.push({ label: t('Komutanlığı kaldır…', 'Remove command…'), icon: 'command', onClick: () => openDissolveDialog(id) });
  return rows;
}

export function mapRowsHere({ latlng }) {
  return canWrite() ? [{ label: t('Buraya komutanlık koy…', 'Place a command here…'), icon: 'command', onClick: () => openCommandDialog({ latlng }) }] : [];
}

// ---------------------------------------------------------------- birlik dugmeleri (7.2, 7.3)

// Bicim unit-actions.js ile ayni: ad ve altinda tus (dokunmatikte gizlenir, .zm-msel-kbd)
function unitButton(key, text, hint, onClick) {
  return markWrite(el('button.btn.sm.zm-unit-btn', { type: 'button', dataset: { mselKey: `unit-${key}`, field: `unit-${key}` }, onclick: onClick },
    el('span.zm-unit-btn-label', {}, text), hint ? el('span.zm-unit-btn-sub.zm-msel-kbd', {}, hint) : null));
}

function registerActions() {
  registerUnitAction({
    id: 'attach', order: 30,
    build: ({ ids }) => {
      if (!canWrite()) return null;
      const set = linkable(ids);
      return set.ids.length ? unitButton('attach', t('Komutanlığa bağla', 'Attach to a command'), keyHint('attach', 'K'), () => openAttachMenu(ids)) : null;
    },
  });
  registerUnitAction({
    id: 'command', order: 130,
    build: ({ ids, place }) => {
      if (!canWrite() || place !== 'multi' || !linkable(ids).ids.length) return null;
      return unitButton('command', t('Komutanlık kur', 'Create a command'), keyHint('command', 'Shift+K'), () => openCommandDialog({ memberIds: ids }));
    },
  });
}

let bound = false;
export function initCommandActions(c) {
  if (!c || !c.store || bound) return;
  bound = true;
  ctx = c;
  // 5.10: komutanlikta cift tik (render.js)
  store.on('command:activate', ({ id, add } = {}) => { selectCommandUnits(id, { add: !!add }); });
  registerPickMode('attach', attachMode);
  registerPickMode('place', placeMode);
  registerItemRows('units', unitRows);
  registerMapRows(mapRowsHere);
  registerDeletePrompt(deletePrompt);
  registerActions();
  // cubuk yalniz ilgili yamada yenilenir (icindeki odak bosuna dusmesin)
  store.on('change', (d) => {
    const p = store.pick;
    if (!p || p.mode !== 'attach' || (d && d.meta)) return;
    const it = (d && d.items) || {};
    const want = new Set([p.commandId, ...p.ids]);
    if (!d || d.full || d.layers || d.profiles || d.groups || d.war || [...(it.upsert || []), ...(it.remove || [])].some((id) => want.has(id))) pickRefresh();
  });
}
