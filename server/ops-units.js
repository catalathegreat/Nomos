// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birlik ve komutanlik islemleri (docs/SPEC-v25.md 3-5):
// unit:split, unit:merge, command:create, command:assign, command:dissolve, command:setFaction. Hepsi yalniz Kriz Masasi.
// Kural: ONCE her sey dogrulanir, SONRA yazilir (applyOp geri sarmaz); reddedilen istek oturumu bayt bayt ayni birakir.
// Varliklar yerinde degistirilmez, yenisi konur. Hesap shared/units-split.js, units-merge.js ve command.js'te (pencere de onlari
// kullanir); bu dosya yalniz denetim ve yazimdir. Moduller: ops-helpers.js, lastseen.js (ops.js ve savas modulleri alinmaz).
import { LIMITS, normalizeIcon, normalizeItem } from '../shared/schema.js';
import { MULTI_MAX } from '../shared/move.js';
import {
  LINK_TEXT, commandIndex, descendantsOf, isCommand, keepOrder, linkProblems, linkRoots, normalizeCommand, ownViewers, revealPlan, revealScope,
} from '../shared/command.js';
import { SPLIT_TEXT, lockedText, openNames, splitItem, spotsStamp, unitStamp } from '../shared/units-split.js';
import { MERGE_TEXT, mergeExposure, mergePlan, mergedState } from '../shared/units-merge.js';
import {
  REQ_ID_RE, checkCommandCap, checkTier, checkPartyCount, createReqMemory, fail, hasOwn, intelSaltOf, isObj, keepsStamp, layerById, setTitle, uniqueIdIn, wrap,
} from './ops-helpers.js';
import { dropMarks } from './lastseen.js';
import { withTypeName } from '../shared/given-names.js';

const refuse = (t) => fail(t.tr, t.en);
const BAD_COMMAND = { tr: 'Komutanlık bilgisi geçersiz', en: 'The command data is invalid' };
const BAD_LIST = { tr: 'Öğe listesi geçersiz', en: 'The item list is invalid' };
const BAD_REVEAL = { tr: 'Görünürlük seçeneği geçersiz', en: 'The visibility option is invalid' };
const NO_ITEM = { tr: 'Öğe bulunamadı', en: 'Item not found' };
const DISSOLVE_CHANGED = { tr: 'Komutanlık bu arada değişti; silinecek birim sayısına yeniden bakıp onaylayın', en: 'The command changed in the meantime; check the number of troops to be deleted and confirm again' };
export const FACTION_MOVE_MAX = MULTI_MAX; // birlikte taraf degistirebilen en cok oge
const FACTION_MANY = { tr: `En fazla ${FACTION_MOVE_MAX} birlik birlikte taraf değiştirebilir`, en: `At most ${FACTION_MOVE_MAX} units can change party together` };

const nameOf = (it) => String(it.title || it.titleEn || it.type || '').slice(0, 80);
const nameEnOf = (it) => String(it.titleEn || it.title || it.type || '').slice(0, 80);
const isBlank = (v) => v === undefined || v === null || v === '';

function checkUnlocked(s, it) {
  const layer = layerById(s, it.layerId);
  if (layer && layer.locked) refuse(lockedText(nameOf(it), nameEnOf(it)));
}

// Kimlik listesi: dizi, metin, tekrarsiz, var olan ogeler
function checkIds(s, ids, { min = 1 } = {}) {
  if (!Array.isArray(ids) || ids.length < min || !ids.every((x) => typeof x === 'string')) refuse(BAD_LIST);
  const list = [...new Set(ids)];
  if (list.length > MULTI_MAX) fail(`Bir seferde en fazla ${MULTI_MAX} öğe değiştirilebilir`, `At most ${MULTI_MAX} items can be changed at once`);
  const have = new Set(s.items.map((it) => it.id));
  if (!list.every((id) => have.has(id))) refuse(NO_ITEM);
  return list;
}

// expect: [{ id, key }]; ids'in hepsi icin ve yalniz onlar icin damga tutmali
function checkStamps(s, expect, items) {
  const want = new Map((Array.isArray(expect) ? expect : []).filter(isObj).map((x) => [x.id, x.key]));
  if (want.size !== items.length) refuse(SPLIT_TEXT.changed);
  for (const it of items) if (want.get(it.id) !== unitStamp(it, layerById(s, it.layerId))) refuse(SPLIT_TEXT.changed);
}

// 5.3 "kendi tarafina goster": plan pencerenin gosterdigiyle ayni olmali (key). reveal yoksa null
function planReveal(state, reveal, ids) {
  if (isBlank(reveal)) return null;
  if (!isObj(reveal) || typeof reveal.key !== 'string') refuse(BAD_REVEAL);
  const plan = revealPlan(state, ids, { strength: reveal.strength === true, cabinets: reveal.cabinets === true });
  if (plan.key !== reveal.key) refuse(SPLIT_TEXT.changed);
  for (const c of plan.changes) {
    checkUnlocked(state, c.next);
    if (c.next.forcesFor) {
      checkPartyCount(c.next.forcesFor.profiles.length);
      checkPartyCount(c.next.forcesFor.groups.length);
    }
  }
  return plan;
}

// SPEC-v49 P-3: items:bulkUpdate { ids, reveal: { key } }: secilen birlikleri kendi tarafi gorsun. Yalniz gorunurluk (varsa istihbarat satiri) degisir;
// gizli guc gizli kalir, baska taraf bir sey kazanmaz
export function revealItems(s, op, r) {
  const ids = checkIds(s, op.ids);
  const plan = planReveal(s, { key: op.reveal.key }, ids);
  const next = new Map(plan.changes.map((c) => [c.id, c.next]));
  r.target = '';
  setTitle(r, `${next.size} öğe`, `${next.size} ${next.size === 1 ? 'item' : 'items'}`);
  r.fields = ['visibility'];
  r.data = { count: next.size };
  if (!next.size) { r.readOnly = true; return; }
  s.items = replaceAll(s.items, next);
  for (const id of next.keys()) r.changed.items.add(id);
  dropRevealMarks(s, r, plan);
}

// Yeni gorenlerin o ikondan kalan son bilinen konum isaretleri kalkar (intel:reveal kurali)
function dropRevealMarks(s, r, plan) {
  for (const c of plan ? plan.changes : []) {
    if (c.profiles.length || c.groups.length) dropMarks(s, r, { profiles: c.profiles, groups: c.groups }, (m) => m.itemId === c.id);
  }
}

const replaceAll = (items, next) => (next.size ? items.map((it) => next.get(it.id) || it) : items);
const withLink = (it, commandId) => {
  const { commandId: old, ...rest } = it; // eslint-disable-line no-unused-vars
  return commandId ? { ...rest, commandId } : rest;
};
// Delegenin kopyasi degismediyse updatedAt oynamaz
const stamped = (s, old, next) => ({ ...next, updatedAt: keepsStamp(s, old, next) ? old.updatedAt : Date.now() });

// ---------------------------------------------------------------- 3 bolme

function splitUnit(s, P, op, r, helpers) {
  const idx = s.items.findIndex((it) => it.id === op.id);
  if (idx < 0) refuse(NO_ITEM);
  const old = s.items[idx];
  if (old.type !== 'marker' || !(old.forces || []).some((x) => x.count > 0)) refuse(SPLIT_TEXT.noUnits);
  checkUnlocked(s, old);
  if (op.expect !== unitStamp(old, layerById(s, old.layerId))) refuse(SPLIT_TEXT.changed);
  const keep = op.keep === undefined ? 'command' : op.keep;
  const reveal = keep === 'command' ? planReveal(s, op.reveal, revealScope('unit:split', op)) : null;
  const shown = (reveal && reveal.changes[0] && reveal.changes[0].next) || old;
  const titleEn = !shown.titleEn && typeof op.titleEn === 'string' ? op.titleEn.trim().slice(0, LIMITS.title) : ''; // SPEC-v48 A2: eski tek dilli ad
  const source = titleEn ? { ...shown, titleEn } : shown;
  const plan = splitItem(source, op, s.unitTypes.map(withTypeName), {
    open: openNames(s, old),
    by: P.id,
    creator: s.profiles.find((p) => p.id === old.createdBy) || null,
    layer: layerById(s, old.layerId),
    around: s, // SPEC-v26 2: parcalar var olan isaretlerden kacinir
  });
  if (plan.error) refuse(plan.error);
  // SPEC-v26 2.3: pencere onizledigi konumlarin damgasini gonderdiyse sunucunun yazacagi konumlar onunla ayni olmali
  if (op.expectSpots !== undefined && op.expectSpots !== spotsStamp(plan)) refuse(SPLIT_TEXT.moved);
  if (keep === 'command' && !isCommand(old)) {
    checkCommandCap(s);
    checkTier(s.items, plan.main);
  }
  const taken = new Set(s.items.map((it) => it.id));
  const first = plan.parts[0] === plan.main;
  const fresh = (first ? plan.parts.slice(1) : plan.parts).map((part) => {
    const item = wrap(() => normalizeItem(part));
    item.id = uniqueIdIn(taken, item.id, 'i');
    taken.add(item.id);
    return item;
  });
  helpers.checkSessionCap(s, fresh.length, fresh.length, fresh.reduce((n, it) => n + helpers.textOfItem(it), 0) + helpers.textOfItem(plan.main) - helpers.textOfItem(old));
  // ---- yazim
  const main = stamped(s, old, plan.main);
  s.items = [...s.items.slice(0, idx), main, ...s.items.slice(idx + 1), ...fresh];
  r.changed.items.add(main.id);
  for (const it of fresh) r.changed.items.add(it.id);
  dropRevealMarks(s, r, reveal);
  r.target = main.id;
  setTitle(r, old.title, old.titleEn, old.type);
  r.data = { ids: [...(first ? [main.id] : []), ...fresh.map((it) => it.id)], main: main.id, sizes: plan.sizes };
}

// ---------------------------------------------------------------- 4 birlestirme

function mergeUnits(s, P, op, r, helpers) {
  if (!Array.isArray(op.ids) || !op.ids.every((x) => typeof x === 'string') || new Set(op.ids).size < 2 || new Set(op.ids).size > MULTI_MAX) refuse(MERGE_TEXT.few);
  const want = new Set(op.ids);
  if (!want.has(op.into)) refuse(MERGE_TEXT.into);
  const items = s.items.filter((it) => want.has(it.id));
  if (items.length !== want.size) refuse(SPLIT_TEXT.changed);
  for (const it of items) checkUnlocked(s, it);
  checkStamps(s, op.expect, items);
  const visibility = op.visibility === undefined ? 'keep' : op.visibility;
  if (visibility !== 'keep' && visibility !== 'common') refuse(BAD_REVEAL);
  if (!isBlank(op.title) && typeof op.title !== 'string') fail('Başlık (TR) metin olmalı', 'Title (TR) must be text');
  const opts = { title: op.title, visibility, forcesHidden: op.forcesHidden === false ? false : undefined, dissolve: op.dissolve === true };
  const plan = mergePlan(s, op.ids, op.into, opts);
  if (plan.error) refuse(plan.error);
  const exposure = mergeExposure(s, op.ids, op.into, visibility, opts);
  if (exposure.gains.length || exposure.hiddenPower.length) {
    if (isBlank(op.expose)) refuse(MERGE_TEXT.expose(exposure.gains.length));
    if (op.expose !== exposure.key) refuse(SPLIT_TEXT.changed);
  }
  const reveal = planReveal(mergedState(s, plan), op.reveal, revealScope('unit:merge', op));
  const final = (reveal && reveal.changes[0] && reveal.changes[0].next) || plan.item;
  const old = items.find((it) => it.id === op.into);
  helpers.checkSessionCap(s, 0, 0, helpers.textOfItem(final) - helpers.textOfItem(old));
  // ---- yazim
  s.items = mergedState(s, { ...plan, item: stamped(s, old, final) }).items;
  for (const id of [op.into, ...plan.gone, ...plan.freedIds]) r.changed.items.add(id);
  dropRevealMarks(s, r, reveal);
  r.target = op.into;
  setTitle(r, final.title, final.titleEn, final.type);
  r.data = { id: op.into, merged: plan.gone.length, freed: plan.freed };
}

// ---------------------------------------------------------------- 5 komutanlik

const requests = createReqMemory();

// { reqId, item | itemId, level, levelText?, title?, icon? (itemId ile), parentId?, members?, reveal? }. icon: var olan ikonun
// gorunumu ayni adimda degissin (pencerenin ikon secicisi; verilmezse dokunulmaz). Yeni ikonun gorunurlugu istekte yoksa yalniz
// kendi tarafi (girissizse yalniz masa)
function createCommand(s, P, op, r, ctx, H) {
  const now = Date.now();
  const reqId = isBlank(op.reqId) ? '' : op.reqId;
  if (reqId && (typeof reqId !== 'string' || !REQ_ID_RE.test(reqId))) fail('İstek kimliği geçersiz', 'The request id is invalid');
  const before = reqId ? requests.recall(s, P, reqId, now) : null;
  if (before && isCommand(s.items.find((it) => it.id === before.id))) {
    r.readOnly = true;
    r.target = before.id;
    r.data = { ...before, replay: true };
    return;
  }
  const isNew = isObj(op.item);
  if (isNew === !isBlank(op.itemId)) refuse(BAD_COMMAND);
  if (!isBlank(op.title) && typeof op.title !== 'string') fail('Başlık (TR) metin olmalı', 'Title (TR) must be text');
  if (!isBlank(op.icon) && !isObj(op.icon)) refuse(BAD_COMMAND);
  const command = normalizeCommand({ level: op.level, levelText: op.levelText });
  const title = typeof op.title === 'string' ? op.title.trim().slice(0, LIMITS.title) : '';
  const titleEn = title && typeof op.titleEn === 'string' ? op.titleEn.trim().slice(0, LIMITS.title) : ''; // SPEC-v48 A2: onerilen ad iki dilde
  intelSaltOf(s);
  // butun is kopya uzerinde; reddedilirse oturum degismez
  const work = { ...s, items: s.items.slice() };
  let id;
  if (isNew) {
    const raw = op.item;
    if (raw.type !== 'marker') refuse(BAD_COMMAND);
    if (isBlank(raw.factionId)) refuse(SPLIT_TEXT.party);
    const input = { ...raw, command, ...(title ? { title } : {}) };
    if (!hasOwn(raw, 'visibility') || raw.visibility === undefined || raw.visibility === null) {
      const own = ownViewers(s, raw.factionId);
      input.visibility = own.profiles.length || own.groups.length
        ? { mode: 'custom', allowedProfiles: own.profiles, allowedGroups: own.groups } : { mode: 'admin', allowedProfiles: [], allowedGroups: [] };
    }
    H['item:create'].fn(work, P, { kind: 'item:create', item: input }, { changed: { items: new Set() }, data: {} }, ctx);
    id = work.items[work.items.length - 1].id;
  } else {
    const idx = work.items.findIndex((it) => it.id === op.itemId);
    if (idx < 0) refuse(NO_ITEM);
    const old = work.items[idx];
    if (old.type !== 'marker') refuse(BAD_COMMAND);
    if (!old.factionId) refuse(SPLIT_TEXT.party);
    if (!isCommand(old)) checkCommandCap(s);
    const next = { ...old, command: keepOrder(old.command, command) }; // SPEC-v26 3: seviye degisince sira kaydi kalir
    const renamed = title && title !== old.title && title !== old.titleEn;
    if (renamed) { next.title = title; next.titleEn = titleEn; delete next.cover; }
    if (isObj(op.icon)) next.icon = normalizeIcon({ ...old.icon, ...op.icon, echelon: old.icon.echelon, headquarters: old.icon.headquarters });
    if (renamed || isObj(op.icon)) checkUnlocked(s, old);
    if (!isCommand(old) && isBlank(op.parentId)) checkTier(work.items, next);
    work.items[idx] = stamped(s, old, next);
    id = old.id;
  }
  if (!isBlank(op.parentId)) {
    if (op.parentId === id) refuse(LINK_TEXT.cycle);
    const problem = linkProblems(work, [id], typeof op.parentId === 'string' ? op.parentId : '?');
    if (problem) refuse(problem);
    work.items = work.items.map((it) => (it.id === id ? withLink(it, op.parentId) : it));
  } else if (op.parentId === null && !isNew) work.items = work.items.map((it) => (it.id === id ? withLink(it, null) : it));
  let linked = 0;
  if (!isBlank(op.members)) {
    const members = checkIds(work, op.members, { min: 0 });
    const problem = linkProblems(work, members, id);
    if (problem) refuse(problem);
    const roots = new Set(linkRoots(commandIndex(work.items), members, id));
    work.items = work.items.map((it) => {
      if (!roots.has(it.id) || it.commandId === id) return it;
      linked++;
      return withLink(it, id);
    });
  }
  const reveal = planReveal(work, op.reveal, revealScope('command:create', op));
  if (reveal) work.items = replaceAll(work.items, new Map(reveal.changes.map((c) => [c.id, c.next])));
  // ---- yazim
  const was = new Map(s.items.map((it) => [it.id, it]));
  s.items = work.items;
  for (const it of s.items) if (was.get(it.id) !== it) r.changed.items.add(it.id);
  dropRevealMarks(s, r, reveal);
  const item = s.items.find((it) => it.id === id);
  r.target = id;
  setTitle(r, item.title, item.titleEn, item.type);
  r.data = { id, linked, revealed: reveal ? reveal.changes.length : 0 };
  if (reqId) requests.remember(s, P, reqId, r.data, now);
}

// { ids, commandId | null, reveal? }: toplu baglama ya da bagi kaldirma; listedeki ustuyle birlikte tasinan altin bagi degismez
function assignCommand(s, P, op, r) {
  const ids = checkIds(s, op.ids);
  if (op.commandId !== null && (typeof op.commandId !== 'string' || !op.commandId)) refuse(LINK_TEXT.missing);
  const problem = linkProblems(s, ids, op.commandId);
  if (problem) refuse(problem);
  const reveal = op.commandId === null ? null : planReveal(s, op.reveal, revealScope('command:assign', op));
  const index = commandIndex(s.items);
  const next = new Map();
  let changed = 0;
  for (const id of linkRoots(index, ids, op.commandId)) {
    const it = index.byId.get(id);
    if ((it.commandId || null) === op.commandId) continue;
    next.set(id, withLink(it, op.commandId));
    changed++;
  }
  for (const c of reveal ? reveal.changes : []) next.set(c.id, next.has(c.id) ? withLink(c.next, op.commandId) : c.next);
  const target = op.commandId === null ? null : index.byId.get(op.commandId);
  r.target = target ? target.id : '';
  if (target) setTitle(r, target.title, target.titleEn, target.type);
  else {
    setTitle(r, `${changed} öğe`, `${changed} ${changed === 1 ? 'item' : 'items'}`);
    r.fields = ['detach'];
  }
  r.data = { changed, revealed: reveal ? reveal.changes.length : 0, skipped: ids.includes(op.commandId) ? 1 : 0 };
  if (!next.size) { r.readOnly = true; return; }
  // ---- yazim
  s.items = replaceAll(s.items, next);
  for (const id of next.keys()) r.changed.items.add(id);
  dropRevealMarks(s, r, reveal);
}

// { id, children: 'parent'|'free', removeItem?, expect? }: komutanlik ozelligi kalkar (istenirse ikon da silinir); dogrudan baglilar
// uste gecer ya da bagsiz kalir. expect [{ id, key }]: silmede pencerenin gordugu komutanlik damgasi; pencere acikken birlik
// eklendiyse kendi birlikleri onaysiz silinmez (gecis 3). Gondermeyen eski sekme eskisi gibi (1.10 kurali)
function dissolveCommand(s, P, op, r) {
  const old = s.items.find((it) => it.id === op.id);
  if (!isCommand(old)) refuse(LINK_TEXT.missing);
  if (op.children !== 'parent' && op.children !== 'free') refuse(BAD_COMMAND);
  if (op.removeItem === true) checkUnlocked(s, old);
  if (op.removeItem === true && op.expect !== undefined) {
    const want = Array.isArray(op.expect) && op.expect.length === 1 && isObj(op.expect[0]) ? op.expect[0] : null;
    if (!want || want.id !== old.id || want.key !== unitStamp(old, layerById(s, old.layerId))) refuse(DISSOLVE_CHANGED);
  }
  const up = op.children === 'parent' ? old.commandId || null : null;
  let changed = 0;
  const items = [];
  // ---- yazim
  for (const it of s.items) {
    if (it.id === old.id) {
      if (op.removeItem === true) continue;
      const { command, ...rest } = it; // eslint-disable-line no-unused-vars
      items.push(rest);
    } else if (it.commandId === old.id) {
      changed++;
      r.changed.items.add(it.id);
      items.push(withLink(it, up));
    } else items.push(it);
  }
  s.items = items;
  r.changed.items.add(old.id);
  r.target = old.id;
  setTitle(r, old.title, old.titleEn, old.type);
  r.data = { changed };
}

// { id, factionId, expect }: komutanlik ve butun alt agaci birlikte taraf degistirir; baglar korunur, ust bagi kalkar
function setCommandFaction(s, P, op, r) {
  const root = s.items.find((it) => it.id === op.id);
  if (!isCommand(root)) refuse(LINK_TEXT.missing);
  if (typeof op.factionId !== 'string' || !s.factions.some((f) => f.id === op.factionId)) fail('Taraf bulunamadı', 'Party not found');
  const all = [root, ...descendantsOf(commandIndex(s.items), root.id)];
  if (all.length > FACTION_MOVE_MAX) refuse(FACTION_MANY);
  for (const it of all) checkUnlocked(s, it);
  checkStamps(s, op.expect, all);
  r.target = root.id;
  setTitle(r, root.title, root.titleEn, root.type);
  if (root.factionId === op.factionId) { r.readOnly = true; r.data = { changed: 0 }; return; }
  // ---- yazim
  const next = new Map(all.map((it) => {
    const moved = { ...(it === root ? withLink(it, null) : it), factionId: op.factionId };
    delete moved.forcesFor; // eski tarafin kimlikleri
    return [it.id, stamped(s, it, moved)];
  }));
  s.items = replaceAll(s.items, next);
  for (const id of next.keys()) r.changed.items.add(id);
  r.data = { changed: next.size };
}

// helpers: { checkSessionCap, textOfItem } (server/ops.js)
export function registerUnitOps(H, helpers) {
  H['unit:split'] = { admin: true, fn: (s, P, op, r) => splitUnit(s, P, op, r, helpers) };
  H['unit:merge'] = { admin: true, fn: (s, P, op, r) => mergeUnits(s, P, op, r, helpers) };
  H['command:create'] = { admin: true, fn: (s, P, op, r, ctx) => createCommand(s, P, op, r, ctx, H) };
  H['command:assign'] = { admin: true, fn: assignCommand };
  H['command:dissolve'] = { admin: true, fn: dissolveCommand };
  H['command:setFaction'] = { admin: true, fn: setCommandFaction };
}
