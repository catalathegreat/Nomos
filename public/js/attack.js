// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Saldiri yollari (docs/SPEC-v25.md 6.5-6.8, 7.4): secimden ve
// komutanliktan saldiri, uzaktan vurus, sag tik satirlari, hedef secme kipleri. Catisma soyut oyun puanidir. Kapsam secimden degil
// kimlik listesinden kurulur (kilitli katman saldiriyi eksiltmez, 5.9). Hicbir yol B yanini genisletmez (6.8).
import { store } from './store.js';
import { t } from '/shared/i18n.js';
import { commandIndex, descendantsOf, isCommand } from '/shared/command.js';
import { canFight, canStrike, canBeStruck, isStructureTarget, fullAdmin, openBattleDialog, openStrikeDialog, strikersInRange } from './battle.js';
import { registerItemRows } from './contextmenu.js';
import { itemIdOfNode, itemTitle } from './render.js';
import { registerPickMode } from './pick.js';
import { registerUnitAction } from './unit-actions.js';
import { hintOf } from './shortcuts.js';
import { markWrite } from './offline.js';
import { isSettlement } from '/shared/facility-damage.js';

let ctx = null;

const WHY = {
  noUnits: () => t('Bu ikonda savaşacak birlik yok', 'This icon has no units that can fight'),
  noCommandUnits: () => t('Bu komutanlığın savaşacak birliği yok', 'This command has no units that can fight'),
  same: () => t('Hedef aynı tarafta', 'The target is on the same side'),
  noFighters: () => t('Seçimde savaşacak birlik yok', 'The selection has no units that can fight'),
  noStrikers: () => t('Seçimde uzaktan vurabilen birlik yok', 'The selection has no units that can strike from afar'),
  // SPEC-v36 4
  facility: () => t('Tesis çatışmaya girmez, uzaktan vurulabilir', 'A facility does not join a battle; it can be struck from afar'),
  town: () => t('Birliği yok, uzaktan vurulabilir', 'It has no units; it can be struck from afar'), // SPEC-v44 1.3
  facilityShut: () => t('Bu tesis vurulamaz: yok edilmiş ya da denge ayarlarında tesis hasarı kapalı', 'This facility cannot be struck: it is destroyed or facility damage is off in the balance settings'),
  noStrikersInRange: () => t('Menzilde vurabilen birlik yok', 'No unit that can strike is in range'),
};

// ---------------------------------------------------------------- kim, kime

// Saldiranlar: { ids, commandId }. Tek komutanlik seciliyse kapsam onun butun birlikleridir (6.7)
function attackersOf(ids) {
  const only = ids.length === 1 ? store.rawItem(ids[0]) : null;
  return { ids, commandId: isCommand(only) ? only.id : null };
}

// Komutanligin kendisi ve butun altindakiler (savasabilenler)
export function commandFighters(id, index = commandIndex(store.raw.items || [])) {
  const head = index.byId.get(id);
  return isCommand(head) ? [head, ...descendantsOf(index, id)].filter(canFight) : [];
}

// Bir saldiran kumesi icin hedef denetcisi; liste ve dizin bir kez kurulur (aday gezinmesi butun ikonlari sorar)
function targetCheck({ ids, commandId }, strike = false) {
  const index = commandIndex(store.raw.items || []);
  const pool = commandId ? commandFighters(commandId, index) : ids.map((id) => index.byId.get(id)).filter(canFight);
  const able = strike ? pool.filter(canStrike) : pool;
  const members = new Set(commandId ? [commandId, ...pool.map((it) => it.id)] : ids);
  // Hedefe karsi gercekten girecekler: hedefin kendisi ve onun tarafi dusulur
  const usable = (target) => able.filter((it) => it.id !== target.id && it.factionId !== target.factionId);
  const problem = (id) => {
    const target = index.byId.get(id);
    if (!target || target.type !== 'marker') return WHY.noUnits();
    // SPEC-v36 4: birliksiz tesis yalniz uzaktan vurusun hedefidir
    if (isStructureTarget(target)) {
      if (!strike) return isSettlement(target) ? WHY.town() : WHY.facility();
      if (!canBeStruck(target)) return WHY.facilityShut();
    } else if (!canFight(target)) {
      if (!isCommand(target) || strike) return WHY.noUnits();
      if (!commandFighters(id, index).length) return WHY.noCommandUnits();
    }
    if (!able.length) return strike ? WHY.noStrikers() : WHY.noFighters();
    return members.has(id) || !usable(target).length ? WHY.same() : '';
  };
  return { index, pool, able, usable, problem };
}

// ---------------------------------------------------------------- pencereler

function attack({ ids, commandId }, targetId) {
  const target = store.rawItem(targetId);
  if (!target) return false;
  const b = isCommand(target) ? { commandB: targetId } : { sideB: [targetId] };
  openBattleDialog(commandId ? { commandA: commandId, size: 'command', ...b } : { sideA: ids, ...b });
  return true;
}

function strike(from, targetId) {
  const shooterIds = from.commandId ? commandFighters(from.commandId).map((it) => it.id) : from.ids;
  openStrikeDialog({ shooterIds, targetId });
  return true;
}

// ---------------------------------------------------------------- hedef secme kipleri (7.4)

const fromPick = (p) => ({ ids: p.ids, commandId: p.commandId });
const pickCount = (p, strikeMode) => targetCheck(fromPick(p), strikeMode).able.length;

function pickMode(strikeMode, go) {
  const choose = (p, id) => {
    const from = fromPick(p);
    store.setPick(null);
    go(from, id);
  };
  // Denetci kipin nesnesi ve oge dizisi ayniyken bir kez kurulur
  let memo = null;
  const check = (p) => {
    if (!memo || memo.p !== p || memo.items !== store.raw.items || memo.version !== store.version) memo = { p, items: store.raw.items, version: store.version, c: targetCheck(fromPick(p), strikeMode) };
    return memo.c;
  };
  return {
    text: (p) => {
      const n = pickCount(p, strikeMode);
      const v = { n, name: p.commandId ? itemTitle(store.rawItem(p.commandId) || { title: '' }) : '' };
      if (strikeMode) return t('Hedef seçin: {n} birlik uzaktan vuracak. Düşman ikona tıklayın.', n === 1 ? 'Pick a target: {n} unit will strike. Click an enemy icon.' : 'Pick a target: {n} units will strike. Click an enemy icon.', v);
      if (p.commandId) return t('Hedef seçin: {name} ile saldırı, {n} birlik. Düşman ikona tıklayın.', n === 1 ? 'Pick a target: attack with {name}, {n} unit. Click an enemy icon.' : 'Pick a target: attack with {name}, {n} units. Click an enemy icon.', v);
      return t('Hedef seçin: {n} birlik saldıracak. Düşman ikona tıklayın.', n === 1 ? 'Pick a target: {n} unit will attack. Click an enemy icon.' : 'Pick a target: {n} units will attack. Click an enemy icon.', v);
    },
    problem: (p, id) => check(p).problem(id),
    onItem: choose,
    onEnter: (p, id) => { if (id && !check(p).problem(id)) choose(p, id); },
    candidates: (p) => store.view().items.filter((it) => it.type === 'marker' && store.isLayerShown(it.layerId) && !check(p).problem(it.id)).map((it) => it.id),
  };
}

// ---------------------------------------------------------------- F, U ve komutanlik dugmesi

let pointer = null; // farenin son ekran konumu (F fare dusman ikondaysa pencereyi hemen acar)

function hoveredItem() {
  if (!pointer || typeof document.elementFromPoint !== 'function') return null;
  const node = document.elementFromPoint(pointer.x, pointer.y);
  return node ? itemIdOfNode(node) : null;
}

const say = (text, kind = 'info') => { if (ctx) ctx.ui.toast(text, kind); };

function start(from, strikeMode) {
  if (!fullAdmin() || !store.canMultiSelect()) return false;
  if (!from.ids.length) {
    say(strikeMode ? t('Uzaktan vurmak için önce birlik seçin.', 'Select units first to strike.') : t('Saldırmak için önce birlik seçin.', 'Select units first to attack.'));
    return false;
  }
  const c = targetCheck(from, strikeMode);
  if (!c.able.length) {
    say(strikeMode ? WHY.noStrikers() : from.commandId ? WHY.noCommandUnits() : WHY.noFighters(), 'warn');
    return false;
  }
  const over = hoveredItem();
  if (over && !c.problem(over)) return strikeMode ? strike(from, over) : attack(from, over);
  return store.setPick({ mode: strikeMode ? 'strike' : 'attack', ids: from.ids, commandId: from.commandId });
}

// F: secimle saldir (fare dusman ikondaysa pencere, degilse hedef secme kipi). Doner: bir sey acildi mi
export function openAttackFromSelection() {
  return start(attackersOf(store.selectedItemIds()), false);
}

// U: secimle uzaktan vur
export function openStrikeFromSelection() {
  return start(attackersOf(store.selectedItemIds()), true);
}

// Komutanligin butun birlikleriyle saldir; hedef verilmezse hedef secme kipi
export function openAttackFromCommand(id, targetId = null) {
  if (!fullAdmin() || !isCommand(store.rawItem(id))) return false;
  const from = { ids: [id], commandId: id };
  if (!targetId) {
    if (!commandFighters(id).length) { say(WHY.noCommandUnits(), 'warn'); return false; }
    return store.setPick({ mode: 'attack', ids: from.ids, commandId: id });
  }
  const why = targetCheck(from).problem(targetId);
  if (why) { say(why, 'warn'); return false; }
  return attack(from, targetId);
}

// ---------------------------------------------------------------- sag tik (6.5)

// Bugunku uc satir
function plainRows(id) {
  const rows = [];
  const item = store.rawItem(id);
  const fit = canFight(item);
  // SPEC-v28 3.2: sonuk satir nedenini parantezde soyler; 3.3: uzaktan vurma satirlari ayri simge (strike)
  const start = t('Çatışma başlat…', 'Start a battle…');
  // SPEC-v36 4: birliksiz tesis catismaya girmez; "Bu tesisi uzaktan vur…" satiri menzilde vurabilen birlik varsa acik
  if (isStructureTarget(item)) {
    const town = isSettlement(item);
    rows.push({ label: `${start} (${town ? t('Birliği yok', 'It has no units') : WHY.facility()})`, icon: 'battle', disabled: true, onClick: null });
    const why = !canBeStruck(item) ? WHY.facilityShut() : !strikersInRange(id).length ? WHY.noStrikersInRange() : '';
    const text = town ? t('Uzaktan vur…', 'Ranged strike…') : t('Bu tesisi uzaktan vur…', 'Strike this facility…');
    rows.push({ label: why ? `${text} (${why})` : text, icon: 'strike', disabled: !!why, onClick: why ? null : () => openStrikeDialog({ targetId: id }) });
    return rows;
  }
  rows.push({ label: fit ? start : `${start} (${WHY.noUnits()})`, icon: 'battle', disabled: !fit, onClick: fit ? () => openBattleDialog({ itemId: id }) : null });
  if (canStrike(store.rawItem(id))) rows.push({ label: t('Uzaktan vur…', 'Ranged strike…'), icon: 'strike', onClick: () => openStrikeDialog({ shooterId: id }) });
  if (fit && strikersInRange(id).length) rows.push({ label: t('Bu hedefi uzaktan vur…', 'Strike this target…'), icon: 'strike', onClick: () => openStrikeDialog({ targetId: id }) });
  return rows;
}

const row = (text, why, hint, run, icon = 'battle') => ({ label: why ? `${text} (${why})` : text, icon, hint: why ? '' : hint, disabled: !!why, onClick: why ? null : run });

// Dusman ikonda sag tikin saldiri satirlari: secim varsa baslik altinda en cok iki satir, bugunku uc satir alt menude; secim yokken
// ya da ikon secimle ayni taraftayken bugunku satirlar. Secimin icindeki ikonda satirlar secimin tamamina uygulanir. Menu secimi degistirmez
export function attackRows(id) {
  const plain = plainRows(id);
  const ids = store.selectedItemIds();
  if (!store.canMultiSelect() || !ids.length || (ids.length === 1 && ids[0] === id)) return plain;
  const other = () => ({ label: t('Öteki saldırı seçenekleri', 'Other attack options'), icon: 'battle', sub: plain });
  const from = attackersOf(ids);
  const fight = targetCheck(from);
  if (ids.includes(id)) {
    const shoot = targetCheck(from, true);
    return [
      { head: t('Seçili {n} birlik', ids.length === 1 ? '{n} unit selected' : '{n} units selected', { n: ids.length }) },
      row(t('Saldır…', 'Attack…'), fight.able.length ? '' : WHY.noFighters(), hintOf('attack'), () => store.setPick({ mode: 'attack', ...from })),
      ...(shoot.able.length ? [row(t('Uzaktan vur…', 'Ranged strike…'), '', hintOf('strike'), () => store.setPick({ mode: 'strike', ...from }), 'strike')] : []),
      other(),
    ];
  }
  const target = store.rawItem(id);
  // SPEC-v36 4: birliksiz tesiste yalniz uzaktan vurus satiri (tesis catismaya girmez)
  if (isStructureTarget(target)) {
    const shoot = targetCheck(from, true);
    const k = shoot.usable(target).length;
    return [
      { head: t('Uzaktan vur', 'Ranged strike') },
      row(isSettlement(target) ? t('Seçili {n} birlikle uzaktan vur', 'Ranged strike with {n} selected', { n: k }) : t('Seçili {n} birlikle bu tesisi uzaktan vur', 'Strike this facility with {n} selected', { n: k }), shoot.problem(id), hintOf('strike'), () => strike(from, id), 'strike'),
      other(),
    ];
  }
  // Dusman sayilmaz: tarafi olmayan ikon ya da secimdeki butun tarafli ikonlarla ayni taraf
  const factions = new Set((from.commandId ? [from.commandId] : ids).map((x) => (store.rawItem(x) || {}).factionId).filter(Boolean));
  if (!target || !target.factionId || (factions.size && [...factions].every((f) => f === target.factionId))) return plain;
  const shoot = targetCheck(from, true);
  const n = fight.usable(target).length;
  const k = shoot.usable(target).length;
  const first = from.commandId
    ? t('{name} ile saldır, {n} birlik', n === 1 ? 'Attack with {name}, {n} unit' : 'Attack with {name}, {n} units', { name: itemTitle(store.rawItem(from.commandId)), n })
    : t('Seçili {n} birlikle saldır', 'Attack with {n} selected', { n });
  return [
    { head: t('Saldır', 'Attack') },
    row(first, fight.problem(id), hintOf('attack'), () => attack(from, id)),
    row(t('Seçili {n} birlikle uzaktan vur', 'Ranged strike with {n} selected', { n: k }), shoot.problem(id), hintOf('strike'), () => strike(from, id), 'strike'),
    other(),
  ];
}

const battleRows = ({ id }) => attackRows(id);

// ---------------------------------------------------------------- panel dugmeleri (7.2, 7.3)

function unitButton(key, text, hint, onClick, why = '') {
  const { el } = ctx.ui;
  return markWrite(el('button.btn.sm.zm-unit-btn', {
    type: 'button', dataset: { mselKey: `unit-${key}`, field: `unit-${key}` }, disabled: !!why, title: why || undefined, onclick: () => { if (!why) onClick(); },
  }, el('span.zm-unit-btn-label', {}, text),
  why ? el('span.zm-unit-btn-sub', {}, why) : hint ? el('span.zm-unit-btn-sub.zm-msel-kbd', {}, hint) : null));
}

function registerButtons() {
  registerUnitAction({
    id: 'attack', order: 10,
    build: ({ ids }) => {
      if (!store.canMultiSelect() || !targetCheck(attackersOf(ids)).able.length) return null;
      return unitButton('attack', t('Saldır', 'Attack'), hintOf('attack'), () => start(attackersOf(ids), false));
    },
  });
  registerUnitAction({
    id: 'strike', order: 110,
    build: ({ ids }) => {
      if (!store.canMultiSelect() || !targetCheck(attackersOf(ids), true).able.length) return null;
      return unitButton('strike', t('Uzaktan vur', 'Ranged strike'), hintOf('strike'), () => start(attackersOf(ids), true));
    },
  });
}

export function initAttack(c) {
  if (!c || !c.store) return; // baglamsiz cagri hicbir sey yapmaz
  registerItemRows('battle', battleRows);
  if (ctx) return;
  ctx = c;
  registerPickMode('attack', pickMode(false, attack));
  registerPickMode('strike', pickMode(true, strike));
  registerButtons();
  document.addEventListener('mousemove', (e) => { pointer = { x: e.clientX, y: e.clientY }; }, { passive: true, capture: true });
}
