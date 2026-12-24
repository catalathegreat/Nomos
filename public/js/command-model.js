// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Komutanlik agacinin istemci modeli (docs/SPEC-v25.md 5.4d,
// 5.5, 5.8, 5.13, 5.14): masada (kayit onizlemesinde o kaydin) ham ogelerinden, delegede ve "Gozuyle bak"ta yalniz
// store.view().commands listesinden. Cizim yok; agac, panel, cizgiler ve eylemler ayni modeli okur. Veri degistirmez.
import { store } from './store.js';
import { COMMAND_LEVELS, LEVEL_TEXT_MAX, commandIndex, childrenOf, isCommand } from '/shared/command.js';
import { categoryLabel, forceStats, unitTypeById, unitTypeName } from './unit-text.js';
import { localeCompare } from './map.js';
import { t, pick, label, getLang } from '/shared/i18n.js';

// Masanin kendi gozu (kayit onizlemesi dahil): agac ham ogelerden, taraf basliklariyla
export const deskEye = () => store.isAdmin() && !store.isOtherEye();
// Yazan yollar (0.6)
export const canWrite = () => store.isAdmin() && !store.isViewingAs();

export const titleOf = (item) => (item ? pick(item, 'title') || t('Adsız öğe', 'Untitled item') : '');

// ---------------------------------------------------------------- seviye

const LEVEL_RANK = new Map(COMMAND_LEVELS.map((x, i) => [x.key, i]));
const levelOf = (key) => COMMAND_LEVELS.find((x) => x.key === key) || COMMAND_LEVELS[COMMAND_LEVELS.length - 1];

export function levelLabel(cmd) {
  if (!cmd) return '';
  const text = cmd.level === 'custom' && typeof cmd.levelText === 'string' ? cmd.levelText.trim() : '';
  return text || label(levelOf(cmd.level));
}

// 5.12 rozet: kisa seviye, ozelde metnin ilk 6 karakteri
export function levelShort(cmd) {
  if (!cmd) return '';
  const d = levelOf(cmd.level);
  if (d.key !== 'custom') return t(d.short, d.shortEn);
  return [...levelLabel(cmd)].slice(0, 6).join('').trim();
}

export function levelOptions() {
  return COMMAND_LEVELS.map((x) => ({ value: x.key, label: label(x) }));
}

// 1.2: alt komutanligin seviyesi ustunden buyuk ya da esitse nazik not (ozel seviye karsilastirilmaz). Bos: not yok
export function levelNote(child, parent) {
  if (!child || !parent || child.level === 'custom' || parent.level === 'custom') return '';
  if ((LEVEL_RANK.get(child.level) ?? 99) > (LEVEL_RANK.get(parent.level) ?? 99)) return '';
  return t('Seviyesi ({c}) üst komutanlığınkinden ({p}) küçük değil. Yine de olur.',
    'Its level ({c}) is not below the level of its higher command ({p}). It still works.', { c: levelLabel(child), p: levelLabel(parent) });
}

export { LEVEL_TEXT_MAX };

// Taraflar gorunumden (kayit onizlemesinde o kaydin taraflari); delegede liste bostur
const factionsNow = () => (Array.isArray(store.view().factions) ? store.view().factions : []);
export const factionOf = (id) => (id ? factionsNow().find((f) => f.id === id) || null : null);
export const factionsSorted = () => [...factionsNow()].sort((a, b) => ((a.order || 0) - (b.order || 0)) || localeCompare(a.name || '', b.name || ''));
export const partyLabel = (factionId) => {
  const f = factionOf(factionId);
  return f ? (f.name || t('(adsız taraf)', '(unnamed party)')) : t('Tarafı yok', 'No party');
};

// ---------------------------------------------------------------- model

let cacheView = null;
let cacheModel = null;

const collator = () => new Intl.Collator(getLang() === 'en' ? 'en' : 'tr', { numeric: true, sensitivity: 'base' });

// { desk, nodes: Map kimlik -> dugum, parentOf: Map oge -> komutanlik kimligi, groups } ; gorunum degismedikce ayni nesne
export function commandModel() {
  const v = store.view();
  if (v === cacheView && cacheModel) return cacheModel;
  cacheModel = deskEye() ? deskModel(v) : viewModel(v);
  cacheView = v;
  return cacheModel;
}

// Siralama yalniz okununca: her yamada butun agac siralanmasin
function nameOrder(byId) {
  const c = collator();
  const name = (id) => titleOf(byId.get(id));
  const units = (a, b) => c.compare(name(a), name(b)) || (a < b ? -1 : 1);
  return {
    units: (ids) => [...ids].sort(units),
    nodes: (list) => [...list].sort((a, b) => ((LEVEL_RANK.get(a.level) ?? 99) - (LEVEL_RANK.get(b.level) ?? 99)) || units(a.id, b.id)),
  };
}

// units ve children sirali okunur; ham diziler (_units, _children) sayim ve gezinme icin
class CommandNode {
  constructor(id, cmd, order) {
    this.id = id;
    this.level = cmd.level;
    if (cmd.levelText) this.levelText = cmd.levelText;
    this.parent = null;
    this.factionId = null;
    Object.defineProperty(this, 'order', { value: order });
    for (const k of ['_units', '_children']) Object.defineProperty(this, k, { value: [] });
    for (const k of ['sortedUnits', 'sortedChildren']) Object.defineProperty(this, k, { value: null, writable: true });
  }
  get units() { return (this.sortedUnits ||= this.order().units(this._units)); }
  get children() { return (this.sortedChildren ||= this.order().nodes(this._children)); }
}

function modelOf(desk, v, build, groups) {
  const nodes = new Map();
  const parentOf = new Map();
  let order = null;
  const orderOf = () => (order ||= nameOrder(v.itemsById));
  build(nodes, parentOf, orderOf);
  let cached = null;
  return { desk, nodes, parentOf, get groups() { return (cached ||= groups(nodes, parentOf, orderOf())); } };
}

function deskModel(v) {
  return modelOf(true, v, (nodes, parentOf, order) => {
    const index = commandIndex(v.items);
    for (const it of index.commands) {
      const n = new CommandNode(it.id, it.command, order);
      n.factionId = factionOf(it.factionId) ? it.factionId : null;
      nodes.set(it.id, n);
    }
    for (const n of nodes.values()) {
      for (const ch of childrenOf(index, n.id)) {
        parentOf.set(ch.id, n.id);
        if (isCommand(ch)) { nodes.get(ch.id).parent = n.id; n._children.push(nodes.get(ch.id)); } else n._units.push(ch.id);
      }
    }
  }, (nodes, parentOf, order) => {
    const byFaction = new Map();
    for (const n of nodes.values()) {
      if (n.parent) continue;
      const k = n.factionId || '';
      if (!byFaction.has(k)) byFaction.set(k, []);
      byFaction.get(k).push(n);
    }
    // bagsiz birlikler: tarafli, komutanlik olmayan isaret
    const loose = new Map();
    for (const it of v.items) {
      if (it.type !== 'marker' || !it.factionId || isCommand(it) || parentOf.has(it.id)) continue;
      if (!loose.has(it.factionId)) loose.set(it.factionId, []);
      loose.get(it.factionId).push(it.id);
    }
    const out = [];
    for (const f of factionsSorted()) {
      const commands = byFaction.get(f.id) || [];
      const units = loose.get(f.id) || [];
      if (commands.length || units.length) out.push({ factionId: f.id, commands: order.nodes(commands), loose: order.units(units) });
    }
    // tarafi olmayan komutanliklar en sonda (5.15)
    const orphans = byFaction.get('') || [];
    if (orphans.length) out.push({ factionId: null, commands: order.nodes(orphans), loose: [] });
    return out;
  });
}

// Delege, gozlemci, "Gozuyle bak": yalniz sunucunun (ya da ayni islevin) verdigi liste. Gorunumde olmayan kimlik atilir
function viewModel(v) {
  return modelOf(false, v, (nodes, parentOf, order) => {
    const list = (Array.isArray(v.commands) ? v.commands : []).filter((c) => c && typeof c.id === 'string' && v.itemsById.has(c.id));
    for (const c of list) nodes.set(c.id, new CommandNode(c.id, c, order));
    for (const c of list) {
      const n = nodes.get(c.id);
      const up = typeof c.parent === 'string' && c.parent !== c.id ? nodes.get(c.parent) : null;
      if (up) { n.parent = up.id; parentOf.set(n.id, up.id); up._children.push(n); }
      for (const id of Array.isArray(c.units) ? c.units : []) {
        if (!v.itemsById.has(id) || nodes.has(id) || parentOf.has(id)) continue;
        parentOf.set(id, c.id);
        n._units.push(id);
      }
    }
  }, (nodes, parentOf, order) => {
    const roots = order.nodes([...nodes.values()].filter((n) => !n.parent));
    return roots.length ? [{ factionId: null, commands: roots, loose: [] }] : [];
  });
}

// -> [{ factionId | null, commands: [dugum], loose: [itemId] }]; dugum { id, level, levelText?, units: [itemId], children: [dugum] }
export function commandTree() {
  return commandModel().groups;
}

export const commandNode = (id) => commandModel().nodes.get(id) || null;
export const commandOf = (itemId) => commandModel().parentOf.get(itemId) || null;

// En yakindan koke
export function commandChain(itemId) {
  const { parentOf } = commandModel();
  const out = [];
  const seen = new Set([itemId]);
  for (let cur = parentOf.get(itemId); cur && !seen.has(cur); cur = parentOf.get(cur)) { seen.add(cur); out.push(cur); }
  return out;
}

// Alt agacin kimlikleri, kendisi haric, onden sirali: once birlikleri, sonra alt komutanliklari
export function commandMembers(id) {
  const out = [];
  const seen = new Set([id]);
  const walk = (n) => {
    if (!n) return;
    out.push(...n._units);
    for (const ch of n._children) {
      if (seen.has(ch.id)) continue;
      seen.add(ch.id);
      out.push(ch.id);
      walk(ch);
    }
  };
  walk(commandNode(id));
  return out;
}

// Alt agactaki birlikler (komutanlik olmayanlar)
export const commandUnits = (id) => { const { nodes } = commandModel(); return commandMembers(id).filter((x) => !nodes.has(x)); };

// ---------------------------------------------------------------- toplam guc (5.4d, 5.5)

// Masada forceStats, delegede gordugu forcesView satirlari. Doner: { units, count, value, hidden, approx, types: [{ name, count, approx }] }
// hidden: gucu gorunmeyen birlik sayisi (delege); value yalniz masada
export function commandTotals(id) {
  const v = store.view();
  const { desk, nodes } = commandModel();
  const types = new Map();
  const out = { units: 0, count: 0, value: 0, hidden: 0, approx: false, types: [] };
  const add = (key, name, count, approx) => {
    const x = types.get(key) || { name, count: 0, approx: false };
    x.count += count;
    x.approx = x.approx || approx;
    types.set(key, x);
  };
  for (const x of [id, ...commandMembers(id)]) {
    const it = v.itemsById.get(x);
    if (!it) continue;
    const isCmd = nodes.has(x);
    if (desk) {
      const s = forceStats(it);
      if (!isCmd || s.count > 0) out.units++;
      out.count += s.count;
      out.value += s.value;
      for (const line of it.forces || []) {
        const u = unitTypeById(line.typeId);
        if (u && Number(line.count) > 0) add(u.id, unitTypeName(u), Number(line.count), false);
      }
      continue;
    }
    const list = Array.isArray(it.forcesView) ? it.forcesView : [];
    if (!isCmd || list.length) out.units++;
    // imha olmus birligin bos satiri sifir birimdir, gizli guc degil (durum delegeye zaten gider)
    if (!list.length && !isCmd && it.status !== 'destroyed') out.hidden++;
    for (const f of list) {
      const n = Number(f.count) || 0;
      out.count += n;
      out.approx = out.approx || !!f.approx;
      if (n > 0) add(`${f.name}|${f.category}`, pick(f, 'name') || categoryLabel(f.category), n, !!f.approx);
    }
  }
  out.types = [...types.values()].sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1));
  return out;
}

// ---------------------------------------------------------------- arama (0.3, 5.8)

const norm = (s) => String(s || '').toLocaleLowerCase('tr');
// kullanicinin sozcugu HQ: komutanlik satirini bu sozcukler de bulur
const COMMAND_WORDS = ['hq', 'karargâh', 'karargah', 'headquarters', 'komutanlık', 'command'];

export function matchesQuery(id, q, { command = false, cmd = null } = {}) {
  const it = store.view().itemsById.get(id);
  if (!it) return false;
  if (norm(it.title).includes(q) || norm(it.titleEn).includes(q)) return true;
  if (!command) return false;
  return norm(levelLabel(cmd)).includes(q) || COMMAND_WORDS.some((w) => w === q || (q.length >= 4 && w.startsWith(q)));
}

// Arama metnine uyan kimlikler ve acilmasi gereken komutanliklar; q bos ise null
export function searchCommands(text) {
  const q = norm(String(text || '').trim());
  if (!q) return null;
  const { nodes, groups } = commandModel();
  const hits = new Set();
  for (const n of nodes.values()) {
    if (matchesQuery(n.id, q, { command: true, cmd: n })) hits.add(n.id);
    for (const u of n._units) if (matchesQuery(u, q)) hits.add(u);
  }
  // tek basina bagsiz birlikler: yalniz komite komutanlik tasiyorsa (agac ciziliyorsa)
  if (nodes.size) for (const g of groups) for (const u of g.loose) if (matchesQuery(u, q)) hits.add(u);
  const open = new Set();
  for (const id of hits) for (const up of commandChain(id)) open.add(up);
  return { hits, open };
}
