// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Kontrol gruplari (docs/SPEC-v25.md 8.7): secimi 1-9 arasi
// numaralara baglar. Yalniz bu tarayicida, komite ve giris basina; sunucuya ve kayda yazilmaz, cikista silinir (api.js clearAuth).
import { store } from './store.js';
import { t } from '/shared/i18n.js';
import { MULTI_MAX } from '/shared/move.js';
import { isMac } from './modkey.js';
import { popupMenu } from './map.js';
import { itemTitle } from './render.js';
import { registerUnitAction, focusSelection } from './unit-actions.js';
import { registerMapRows } from './contextmenu.js';

export const GROUP_COUNT = 9;
const DOUBLE_MS = 600;
const HOSTS_KEPT = 4; // son kurulan panel dugumleri (panel yeniden cizilince eskisi dusulur)

let ctx = null;
let groups = new Map(); // numara -> [kimlik]
let loadedFor = '';
let lastPress = { n: 0, at: 0, sel: '' };
const hosts = new Set(); // paneldeki grup kaplari (atama sonrasi tazelenir)

export const groupsKey = (sid, pid) => `zorby.ctrlGroups.${sid}.${pid}`;
const keyNow = () => {
  const sid = store.raw.session && store.raw.session.id;
  const pid = store.raw.me && store.raw.me.id;
  return sid && pid ? groupsKey(sid, pid) : '';
};
const groupLabel = (n) => (isMac() ? `Control+${n}` : `Ctrl+${n}`);

// Kayitli gruplar: en cok 9 x 500 kimlik; olmayan kimlik ayiklanir (has verilirse)
export function parseGroups(text, has = null) {
  const out = new Map();
  let raw = null;
  try { raw = JSON.parse(text || 'null'); } catch { raw = null; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (let n = 1; n <= GROUP_COUNT; n++) {
    const ids = (Array.isArray(raw[n]) ? raw[n] : []).filter((id) => typeof id === 'string' && (!has || has(id)));
    const list = [...new Set(ids)].slice(0, MULTI_MAX);
    if (list.length) out.set(n, list);
  }
  return out;
}

function load() {
  const key = keyNow();
  if (!key || key === loadedFor) return;
  loadedFor = key;
  const ids = new Set((store.raw.items || []).map((x) => x.id));
  try { groups = parseGroups(localStorage.getItem(key), (id) => ids.has(id)); } catch { groups = new Map(); }
}

function save() {
  const key = keyNow();
  if (!key) return;
  try { localStorage.setItem(key, JSON.stringify(Object.fromEntries(groups))); } catch { /* yerel depo kapali ya da dolu: bellekte kalir */ }
}

// Grubun bugun var olan ogeleri
export function groupIds(n) {
  load();
  return (groups.get(n) || []).filter((id) => !!store.rawItem(id));
}

// Yonganin adi: grupta tek komutanlik varsa o, yoksa ilk oge
export function groupName(n) {
  const items = groupIds(n).map((id) => store.rawItem(id));
  const commands = items.filter((x) => x.command);
  const it = commands.length === 1 ? commands[0] : items[0];
  return it ? itemTitle(it) : '';
}

const units = (n) => t('{n} birlik', n === 1 ? '{n} unit' : '{n} units', { n });
const say = (text) => store.emit('multi:announce', text);
const toast = (text, kind = 'info') => { if (ctx) ctx.ui.toast(text, kind); };

// Ctrl+rakam ve menu. Doner: atandi mi
export function assignGroup(n, ids, { add = false } = {}) {
  load();
  const list = [...new Set([...(add ? groupIds(n) : []), ...ids])];
  if (!ids.length) {
    toast(t('Gruba atamak için önce seçim yapın.', 'Select something first to assign it to a group.'));
    return false;
  }
  groups.set(n, list.slice(0, MULTI_MAX));
  save();
  const text = t('Grup {n}: {units}', 'Group {n}: {units}', { n, units: units(groups.get(n).length) });
  toast(list.length > MULTI_MAX ? `${text} ${t('(en fazla {n})', '(at most {n})', { n: MULTI_MAX })}` : text, 'ok');
  say(text);
  refresh();
  return true;
}

const selNow = () => [...store.selectedItemIds()].sort().join();

// 1-9 ve yonga: grubu secer; 600 ms icinde ikinci basis odaklanir. Doner: secildi mi
export function selectGroup(n, { now = Date.now() } = {}) {
  const ids = groupIds(n);
  if (!ids.length) {
    toast(t('Grup {n} boş. {key} seçimi bu gruba atar.', 'Group {n} is empty. {key} assigns the selection.', { n, key: groupLabel(n) }));
    return false;
  }
  // v49 F-2: secim arada degistiyse (arac degisti, baska ikona basildi) ikinci basis odaklanmaz, grubu yeniden secer
  const again = lastPress.n === n && now - lastPress.at <= DOUBLE_MS && lastPress.sel === selNow();
  if (again) { lastPress = { n: 0, at: now, sel: '' }; focusSelection(); return true; }
  const { dropped } = store.selectMany(ids);
  lastPress = { n, at: now, sel: selNow() };
  const k = store.selectedItemIds().length;
  if (dropped && (dropped.locked || dropped.over)) {
    toast([t('{n} birlik seçildi', k === 1 ? '{n} unit selected' : '{n} units selected', { n: k }),
      dropped.locked ? t('{k} kilitli katmanda', '{k} on locked layers', { k: dropped.locked }) : '',
      dropped.over ? t('{m} sınır dışında', '{m} over the limit', { m: dropped.over }) : ''].filter(Boolean).join('; '), 'warn');
  }
  say(t('Grup {n}: {units}', 'Group {n}: {units}', { n, units: units(k) }));
  return k > 0;
}

// ---------------------------------------------------------------- fare yolu (8.7): "Gruba ata" ve yongalar

function menuItems(ids) {
  const rows = [{ section: t('Seçimi gruba ata', 'Assign the selection to a group') }];
  for (let n = 1; n <= GROUP_COUNT; n++) {
    const k = groupIds(n).length;
    rows.push({ label: k ? t('Grup {n} ({units}: {name})', 'Group {n} ({units}: {name})', { n, units: units(k), name: groupName(n) }) : t('Grup {n} (boş)', 'Group {n} (empty)', { n }), hint: groupLabel(n), onClick: () => assignGroup(n, ids) });
  }
  const full = [...Array(GROUP_COUNT)].map((_, i) => i + 1).filter((n) => groupIds(n).length);
  if (full.length) {
    rows.push({ section: t('Seçimi gruba ekle', 'Add the selection to a group') });
    for (const n of full) rows.push({ label: t('Grup {n}', 'Group {n}', { n }), hint: groupLabel(n).replace('+', '+Shift+'), onClick: () => assignGroup(n, ids, { add: true }) });
  }
  return rows;
}

function chips() {
  const { el } = ctx.ui;
  const out = [];
  for (let n = 1; n <= GROUP_COUNT; n++) {
    const k = groupIds(n).length;
    if (!k) continue;
    out.push(el('button.btn.sm.zm-group-chip', {
      type: 'button', dataset: { mselKey: `group-${n}` }, title: t('Grup {n}: {units}, {name}', 'Group {n}: {units}, {name}', { n, units: units(k), name: groupName(n) }),
      'aria-label': t('Grup {n}: {units}, {name}', 'Group {n}: {units}, {name}', { n, units: units(k), name: groupName(n) }), onclick: () => selectGroup(n),
    }, el('b', {}, String(n)), el('span.zm-group-chip-n', {}, String(k)), el('span.zm-group-chip-name', {}, groupName(n))));
  }
  return out;
}

function refresh() {
  for (const h of hosts) h.chips.replaceChildren(...chips());
}

function groupNode(ids) {
  const { el } = ctx.ui;
  const btn = el('button.btn.sm.zm-unit-btn', {
    type: 'button', dataset: { mselKey: 'unit-group', field: 'unit-group' }, 'aria-haspopup': 'menu',
    title: isMac() ? t('Sistem bu tuşu almış olabilir; menüden atayın', 'The system may have taken this key; assign from the menu') : undefined,
    onclick: () => popupMenu(btn, menuItems(store.selectedItemIds().length ? store.selectedItemIds() : ids)),
  }, el('span.zm-unit-btn-label', {}, t('Gruba ata ▾', 'Assign to group ▾')), el('span.zm-unit-btn-sub.zm-msel-kbd', {}, isMac() ? 'Control+1..9' : 'Ctrl+1..9'));
  const list = el('span.zm-group-chips', { role: 'group', 'aria-label': t('Kontrol grupları', 'Control groups') }, ...chips());
  const node = el('div.zm-groups', {}, btn, list);
  hosts.add({ node, chips: list });
  for (const h of hosts) { if (hosts.size <= HOSTS_KEPT) break; hosts.delete(h); }
  return node;
}

export function initControlGroups(c) {
  if (!c || !c.store || ctx) return;
  ctx = c;
  load();
  store.on('change', (d) => { if (d && d.full) load(); });
  registerUnitAction({ id: 'group', order: 140, build: ({ ids, place }) => (place === 'multi' && store.canMultiSelect() ? groupNode(ids) : null) });
  // Secim yokken fareyle grup secmenin yolu (10.1)
  registerMapRows(() => {
    const full = [...Array(GROUP_COUNT)].map((_, i) => i + 1).filter((n) => groupIds(n).length);
    if (!full.length || !store.canMultiSelect()) return [];
    return [{
      label: t('Kontrol grubu seç', 'Select a control group'), icon: 'select',
      sub: full.map((n) => ({ label: t('Grup {n}: {units}, {name}', 'Group {n}: {units}, {name}', { n, units: units(groupIds(n).length), name: groupName(n) }), hint: String(n), onClick: () => selectGroup(n) })),
    }];
  });
}
