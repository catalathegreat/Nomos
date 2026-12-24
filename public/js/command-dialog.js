// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Komutanlik pencereleri (docs/SPEC-v25.md 5.3, 5.6, 5.7,
// 5.15): komutanlik koyma ve kurma, "Komutanliga bagla", kaldirma, silme, taraf degistirme. Veriye yalniz command:* islemleriyle
// yazar (server/ops-units.js). Kullanici metni HTML'e girmez. Yalniz Kriz Masasinin kendi gorunumunde.
import { store } from './store.js';
import { op } from './api.js';
import { el, modal, toast, errorMessage, showFieldError } from './ui.js';
import { fieldBox } from './map.js';
import { iconHTML, openIconPicker } from './icons.js';
import { unitStamp } from '/shared/units-split.js';
import { randomString } from '/shared/schema.js';
import { canSeeEntity } from '/shared/visibility.js';
import {
  COMMAND_LEVELS, LEVEL_TEXT_MAX, childrenOf, commandIndex, descendantsOf, isCommand, levelOfEchelon, linkProblems, linkRoots, commandNamePair, ownViewers,
} from '/shared/command.js';
import {
  canWrite, commandChain, commandModel, commandOf, factionOf, factionsSorted, levelLabel, levelNote, levelOptions, matchesQuery, partyLabel, titleOf,
} from './command-model.js';
import { closedInfo, leavesOwnTree, leavesText, ownViewerNames, revealBlock } from './command-reveal.js';
import { modLabel } from './modkey.js';
import { activeLayerFor, ensureActiveLayer } from './panels/layers.js';
import { fmtNum, forceStats } from './unit-text.js';
import { t, pick } from '/shared/i18n.js';

const REQ_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
const newReqId = () => randomString(22, REQ_ALPHABET);
const TITLE_MAX = 200;
export const DESK_NOTE = () => t('Komutanlık düzen içindir; çatışmada komuta etkisini Karargâh / komuta birliği verir.',
  'A command is for organization; in battle the command effect comes from a Headquarters / command unit.');
export const undoText = () => t('{mod}Z geri alır.', '{mod}Z undoes it.', { mod: modLabel() });
const rawItems = () => store.raw.items || [];
export const nUnits = (n) => t('{n} birlik', n === 1 ? '{n} unit' : '{n} units', { n: fmtNum(n) });
const unknownResult = (e) => !!e && (e.code === 'timeout' || e.code === 'lost');
let nameSeq = 0;

// Pencere dugmelerine kalici alan adi (sira: actions ile ayni)
function footFields(ctx, names) {
  const list = [...ctx.box.querySelector('.modal-foot').querySelectorAll('button')];
  names.forEach((f, i) => { if (list[i] && f) list[i].dataset.field = f; });
  return list;
}

// Metin kutusunda Enter birincil dugmeye basar (IME acikken degil)
function enterSubmits(body) {
  body.addEventListener('keydown', (e) => {
    const n = e.target;
    if (e.key !== 'Enter' || e.isComposing || !n || n.tagName !== 'INPUT' || ['radio', 'checkbox'].includes(n.type)) return;
    e.preventDefault();
    const box = body.closest('.modal');
    const btn = box && box.querySelector('.modal-foot .btn.primary');
    if (btn && !btn.disabled) btn.click();
  });
}

// ---------------------------------------------------------------- son kullanilan taraf ve seviye (yalniz bu tarayici)

const memoryKey = () => `zorby.cmdLast.${(store.raw.session && store.raw.session.id) || ''}`;
function readMemory() {
  try {
    const v = JSON.parse(localStorage.getItem(memoryKey()) || 'null');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
function remember(factionId, level) {
  const m = readMemory();
  try { localStorage.setItem(memoryKey(), JSON.stringify({ last: factionId, levels: { ...(m.levels || {}), [factionId]: level } })); } catch { /* yerel depo kapali */ }
}
export function lastParty() {
  const { last } = readMemory();
  return factionOf(last) ? last : (factionsSorted()[0] || {}).id || '';
}
export function lastLevel(factionId) {
  const v = (readMemory().levels || {})[factionId];
  return COMMAND_LEVELS.some((x) => x.key === v) ? v : 'army';
}

// ---------------------------------------------------------------- kume yardimcilari

// Komutanliga girebilecek ogeler: isaret, tarafi olan. Doner: { ids, dropped, factionId (en cok olan), parties }
export function linkable(ids) {
  const counts = new Map();
  const ok = [];
  let dropped = 0;
  for (const id of new Set(Array.isArray(ids) ? ids : [])) {
    const it = store.rawItem(id);
    if (!it || it.type !== 'marker' || !it.factionId || !factionOf(it.factionId)) { dropped++; continue; }
    ok.push(id);
    counts.set(it.factionId, (counts.get(it.factionId) || 0) + 1);
  }
  const parties = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  return { ids: ok, dropped, factionId: parties[0] || '', parties };
}

// Uyelerin ortak ustu (5.3f): hepsinin zincirinde olan en yakin komutanlik; yoksa ''
export function commonParent(ids) {
  if (!ids.length) return '';
  const chains = ids.map((id) => commandChain(id));
  return chains[0].find((up) => !ids.includes(up) && chains.every((c) => c.includes(up))) || '';
}

// Baska komutanliktan alinacaklar (5.7): tasinan koklerden simdiki ustu farkli olanlar
export function takenFromOthers(ids, commandId) {
  const index = commandIndex(rawItems());
  return linkRoots(index, ids, commandId).filter((id) => { const up = commandOf(id); return up && up !== commandId; }).length;
}

const takenText = (n) => t('{n} birlik başka komutanlıktan alınacak', n === 1 ? '{n} unit will be taken from another command' : '{n} units will be taken from another command', { n });
const leftOutText = (n) => t('{n} öğe başka tarafın ya da tarafı yok; bağlanmaz.', n === 1 ? '{n} item has another party or no party; it is not attached.' : '{n} items have another party or no party; they are not attached.', { n });

// Agac sirasiyla bir tarafin komutanliklari: [{ node, depth }]
export function commandRows(factionId) {
  const out = [];
  const walk = (n, depth) => { out.push({ node: n, depth }); for (const ch of n.children) walk(ch, depth + 1); };
  for (const g of commandModel().groups) if (g.factionId === factionId) for (const n of g.commands) walk(n, 0);
  return out;
}

export const commandOptionText = ({ node, depth }) => `${'  '.repeat(depth)}${titleOf(store.rawItem(node.id))} (${levelLabel(node)})`;

// ---------------------------------------------------------------- 5.6 komutanlik formu

function creatorName(item) {
  const p = (store.raw.profiles || []).find((x) => x.id === item.createdBy);
  return p && p.role !== 'admin' ? pick(p, 'displayName') || p.username : '';
}

// itemId: var olan ikon; memberIds: baglanacaklar. Doner: { node, err, value(), refresh() }
function commandForm({ factionId, itemId = null, memberIds = [], parentId = '', level = '' }) {
  const item = itemId ? store.rawItem(itemId) : null;
  const st = {
    factionId: item ? item.factionId : factionOf(factionId) ? factionId : lastParty(),
    level: '', levelText: item && isCommand(item) ? item.command.levelText || '' : '', parentId: '', nameTouched: !!item, icon: null, see: 'party',
  };
  const err = el('div.form-error', { role: 'alert', hidden: true });
  const party = el('select.select', { dataset: { field: 'cmd.party' } }, ...factionsSorted().map((f) => el('option', { value: f.id }, partyLabel(f.id))));
  const levels = el('select.select', { dataset: { field: 'cmd.level' } }, ...levelOptions().map((o) => el('option', { value: o.value }, o.label)));
  const custom = el('input.input', { maxlength: String(LEVEL_TEXT_MAX), autocomplete: 'off', dataset: { field: 'cmd.levelText' } });
  const name = el('input.input', { maxlength: String(TITLE_MAX), autocomplete: 'off', dataset: { field: 'cmd.name' } });
  const suggest = el('button.btn.sm', {
    type: 'button', dataset: { field: 'cmd.suggest' }, onclick: () => { name.value = suggestion(); st.nameTouched = true; name.focus(); },
  }, t('Ad öner', 'Suggest a name'));
  const parent = el('select.select', { dataset: { field: 'cmd.parent' } });
  const note = el('p.hint', { hidden: true });
  const preview = el('span.cmd-icon-preview', { 'aria-hidden': 'true' });
  const iconText = el('span.hint');
  const iconBtn = el('button.btn.sm', { type: 'button', dataset: { field: 'cmd.icon' }, onclick: pickIcon }, t('Komutanlık ikonu…', 'Command icon…'));
  const see = el('select.select', { dataset: { field: 'cmd.see' } });
  const seeNote = el('p.hint');
  const memberLine = el('p.hint', { hidden: true });
  const revealHost = el('div');
  let reveal = null;
  custom.value = st.levelText;
  const customBox = fieldBox(t('Özel seviye', 'Custom level'), custom);

  // Onerilen ad: bu tarafin bu seviyedeki sayisina gore (shared commandNamePair)
  function offer() { return commandNamePair(rawItems(), st.factionId, st.level, st.level === 'custom' ? st.levelText : ''); }
  function suggestion() { return pick(offer(), 'title'); }
  const ids = () => memberIds.filter((id) => { const it = store.rawItem(id); return it && it.factionId === st.factionId && id !== itemId; });
  const defaultIcon = () => ({ key: 'zm:hq', paletteId: '', color: (factionOf(st.factionId) || {}).color || '#64748b', color2: '', pattern: 'solid', fg: '' });
  const iconNow = () => (st.icon ? st.icon : item ? item.icon || {} : defaultIcon());

  async function pickIcon() {
    const next = await openIconPicker(iconNow());
    if (!next) return;
    st.icon = next;
    paintIcon();
  }
  function paintIcon() {
    try { preview.innerHTML = iconHTML(iconNow(), { size: 30 }); } catch { preview.textContent = ''; }
    iconText.textContent = st.icon ? t('Seçilen ikon', 'Chosen icon') : item ? t('Değişmesin', 'No change') : t('Tarafın renginde', "In the party's color");
  }
  function paintParents() {
    const keep = st.parentId;
    const members = ids();
    const opts = [el('option', { value: '' }, t('Üst komutanlık yok', 'No higher command'))];
    let has = false;
    for (const r of commandRows(st.factionId)) {
      const id = r.node.id;
      const chain = commandChain(id);
      if (id === itemId || (itemId && chain.includes(itemId)) || members.includes(id) || members.some((m) => chain.includes(m))) continue;
      if (id === keep) has = true;
      opts.push(el('option', { value: id }, commandOptionText(r)));
    }
    parent.replaceChildren(...opts);
    st.parentId = has ? keep : '';
    parent.value = st.parentId;
  }
  function paintSee() {
    if (item) return;
    const names = ownViewerNames(st.factionId);
    see.replaceChildren(el('option', { value: 'party' }, names.length ? t('Yalnız kendi tarafı: {n}', 'Only its own side: {n}', { n: names.join(', ') })
      : t('Yalnız Kriz Masası (tarafın girişi yok)', 'Crisis Staff only (the party has no sign-in)')),
    el('option', { value: 'layer' }, t('Katman gibi', 'Same as layer')));
    see.value = st.see;
    if (st.see !== 'layer') { seeNote.textContent = ''; return; }
    const layer = store.rawLayer(store.activeLayerId);
    const own = ownViewers(store.raw, st.factionId);
    const others = layer ? (store.raw.profiles || []).filter((p) => p.role !== 'admin' && !own.profiles.includes(p.id)
      && !(p.groupIds || []).some((g) => own.groups.includes(g)) && canSeeEntity(p, { visibility: { mode: 'inherit' } }, layer)) : [];
    seeNote.textContent = others.length ? t('Bu girişler de görecek: {n}', 'These sign-ins will also see it: {n}', { n: others.map((p) => pick(p, 'displayName') || p.username).join(', ') })
      : t('Bu katmanı başka giriş görmüyor.', 'No other sign-in sees this layer.');
  }
  // gecis 2: yeni ikon etkin katmana yazilir (demoda "Siyasi Sinirlar"a dusuyordu); pencere katmani adiyla soyler
  function layerLine() {
    const id = activeLayerFor();
    const layer = id ? store.rawLayer(id) : null;
    return el('p.hint', { dataset: { field: 'cmd.layer' } }, layer
      ? t('Etkin katmana yazılır: {n}. Başka katman için önce sol listede o katmanı seçin.', 'Goes on the active layer: {n}. For another layer, select it in the left list first.', { n: pick(layer, 'name') || layer.name })
      : t('Etkin katman yok; ikon ilk kilitsiz katmana ya da yeni bir katmana yazılır.', 'There is no active layer; the icon goes on the first unlocked layer or a new one.'));
  }
  function paintNote() {
    const up = st.parentId ? store.rawItem(st.parentId) : null;
    const text = up ? levelNote({ level: st.level, levelText: st.levelText }, up.command) : '';
    note.textContent = text;
    note.hidden = !text;
  }
  function paintMembers() {
    const list = ids();
    const left = memberIds.filter((id) => id !== itemId).length - list.length;
    const taken = takenFromOthers(list, '');
    const creator = item && item.createdBy ? creatorName(item) : '';
    const lines = [
      list.length ? t('{u} bu komutanlığa bağlanacak.', '{u} will be attached to this command.', { u: nUnits(list.length) }) : '',
      left > 0 ? leftOutText(left) : '',
      list.length && taken ? `${takenText(taken)}.` : '',
      creator ? t('Bu ikonu {n} oluşturdu; komutanlık olunca silemez.', '{n} created this icon; once it is a command they cannot delete it.', { n: creator }) : '',
    ].filter(Boolean);
    memberLine.textContent = lines.join(' ');
    memberLine.hidden = !lines.length;
    // 5.3: baglanan uyeler, var olan ikon ve ust komutanlik
    const scope = [...list, ...(item ? [itemId] : []), ...(st.parentId ? [st.parentId] : [])];
    const was = reveal ? reveal.state() : null;
    reveal = scope.length ? revealBlock(scope, { initial: was }) : null;
    revealHost.replaceChildren(...(reveal ? [reveal.node] : []));
  }
  function paintAll() {
    party.value = st.factionId;
    levels.value = st.level;
    customBox.hidden = st.level !== 'custom';
    if (!st.nameTouched) name.value = suggestion();
    paintParents();
    paintIcon();
    paintSee();
    paintNote();
    paintMembers();
  }
  function setParty(id, first = false) {
    st.factionId = id;
    const fromIcon = item ? levelOfEchelon((item.icon || {}).echelon) : null;
    st.level = (first && level) || (first && item && isCommand(item) && item.command.level) || (first && fromIcon) || lastLevel(id);
    if (first) st.parentId = parentId || (item ? commandOf(itemId) || '' : commonParent(ids()));
    paintAll();
  }
  party.addEventListener('change', () => setParty(party.value));
  levels.addEventListener('change', () => { st.level = levels.value; paintAll(); });
  custom.addEventListener('input', () => { st.levelText = custom.value.trim(); if (!st.nameTouched) name.value = suggestion(); paintNote(); });
  name.addEventListener('input', () => { st.nameTouched = true; showFieldError(err, ''); });
  parent.addEventListener('change', () => { st.parentId = parent.value; paintNote(); paintMembers(); });
  see.addEventListener('change', () => { st.see = see.value; paintSee(); });

  if (item) name.value = pick(item, 'title') || '';
  setParty(st.factionId, true);

  const node = el('div.stack.cmd-form', {},
    el('p.hint', {}, t('Komutanlık (HQ): birliklerin ve alt komutanlıkların bağlandığı işaret.', 'Command (HQ): the marker that units and lower commands are attached to.')),
    item ? null : fieldBox(t('Taraf', 'Party'), party),
    fieldBox(t('Seviye', 'Level'), levels),
    customBox,
    fieldBox(t('Ad', 'Name'), name),
    item ? el('div.cmd-form-row', {}, suggest) : null,
    fieldBox(t('Üst komutanlık', 'Higher command'), parent),
    note,
    el('div.cmd-form-row', {}, preview, iconBtn, iconText),
    el('p.hint', {}, DESK_NOTE()),
    item ? null : fieldBox(t('Kimler görebilir?', 'Who can see this?'), see),
    item ? null : seeNote,
    item ? null : layerLine(),
    memberLine,
    revealHost,
    err);
  enterSubmits(node);

  return {
    node,
    err,
    refresh: () => { if (reveal) reveal.refresh(); },
    // Doner: deger ya da null (hata yazildi)
    value() {
      const title = name.value.trim();
      if (!st.factionId) { showFieldError(err, t('Komutanlık için önce taraf seçin', 'Pick a party before making a command'), party); return null; }
      if (!title && !item) { showFieldError(err, t('Komutanlığa bir ad yazın.', 'Enter a name for the command.'), name); return null; }
      showFieldError(err, '');
      return {
        factionId: st.factionId, level: st.level, levelText: st.level === 'custom' ? st.levelText : '', title, parentId: st.parentId,
        ...(title && title === suggestion() ? { names: offer() } : {}), // oneri degismedi: ad iki dilde yazilir (SPEC-v48 A2)
        icon: st.icon || (item ? null : defaultIcon()), see: st.see, members: ids(), reveal: reveal ? reveal.value() : undefined,
      };
    },
  };
}

// Dogus gorunurlugu (5.6): yalniz kendi tarafi; girissiz tarafta yalniz masa; "Katman gibi" acik secim
export function birthVisibility(factionId, see) {
  if (see === 'layer') return { mode: 'inherit' };
  const own = ownViewers(store.raw, factionId);
  if (!own.profiles.length && !own.groups.length) return { mode: 'admin' };
  return { mode: 'custom', allowedProfiles: [...own.profiles], allowedGroups: [...own.groups] };
}

const round6 = (n) => Math.round(n * 1e6) / 1e6;
const withCommand = (v) => ({ level: v.level, ...(v.levelText ? { levelText: v.levelText } : {}) });
const withLinks = (v) => ({
  ...(v.parentId ? { parentId: v.parentId } : {}), ...(v.members && v.members.length ? { members: v.members } : {}), ...(v.reveal ? { reveal: v.reveal } : {}),
});

export const namesOf = (v) => v.names || { title: v.title, titleEn: '' };

// Yeni komutanlik isaretinin istegi (reqId haric)
async function createPayload(v, latlng, { title, titleEn } = namesOf(v)) {
  const layerId = await ensureActiveLayer();
  if (!layerId || !latlng) throw new Error(t('Önce kilitsiz bir katman seçin ya da ekleyin.', 'Select or add an unlocked layer first.'));
  return {
    item: {
      type: 'marker', layerId, title, titleEn, icon: v.icon, factionId: v.factionId, visibility: birthVisibility(v.factionId, v.see),
      geometry: { type: 'Point', coordinates: [round6(latlng.lng), round6(latlng.lat)] },
    },
    ...withCommand(v),
    title,
    ...withLinks(v),
  };
}

// Ayni istek yeniden gonderilirse (yanit gelmedi) ikinci komutanlik dogmaz: yuk degismedikce ayni reqId (5.1)
export function commandSender(send = op) {
  let reqId = '';
  let sig = '';
  return async (payload) => {
    const s = JSON.stringify(payload);
    if (!reqId || s !== sig) { reqId = newReqId(); sig = s; }
    try {
      const r = await send('command:create', { reqId, ...payload });
      reqId = '';
      return r || {};
    } catch (e) {
      if (!unknownResult(e)) reqId = ''; // sunucu reddetti: duzeltilen istek yeni istektir
      throw e;
    }
  };
}

// Baglanan ogelerin ortasi; uye ikonunun ustune dusmesin diye az yukari
export function memberPoint(ids, map) {
  const pts = ids.map((id) => store.rawItem(id)).filter((it) => it && it.geometry && it.geometry.type === 'Point').map((it) => it.geometry.coordinates);
  if (!pts.length) return null;
  const at = { lat: pts.reduce((s, p) => s + p[1], 0) / pts.length, lng: pts.reduce((s, p) => s + p[0], 0) / pts.length };
  if (!map || typeof map.latLngToContainerPoint !== 'function') return at;
  const c = map.latLngToContainerPoint(at);
  const near = pts.some((p) => { const q = map.latLngToContainerPoint({ lat: p[1], lng: p[0] }); return Math.hypot(q.x - c.x, q.y - c.y) < 44; });
  return near ? map.containerPointToLatLng({ x: c.x, y: c.y - 60 }) : at;
}

// 5.6 tek pencere. opts: { factionId, latlng, itemId, memberIds, parentId, level }. place: yer secme kipi icin yalniz degerleri verir.
// Doner: Promise<kurulan komutanlik kimligi | false>; place iken Promise<deger | false>
export async function openCommandForm(opts = {}, { map = null, place = false } = {}) {
  if (!canWrite()) return false;
  if (!factionsSorted().length) {
    toast(t('Önce Taraflar sekmesinden ordusu olan bir taraf ekleyin.', 'First add a party with an army in the Parties tab.'), 'warn', 6000);
    return false;
  }
  const item = opts.itemId ? store.rawItem(opts.itemId) : null;
  if (opts.itemId && (!item || item.type !== 'marker')) return false;
  if (item && !factionOf(item.factionId)) {
    toast(t('Komutanlık için önce taraf seçin', 'Pick a party before making a command'), 'warn', 6000);
    return false;
  }
  const members = linkable(opts.memberIds || []);
  const form = commandForm({
    factionId: opts.factionId || members.factionId, itemId: opts.itemId || null, memberIds: opts.memberIds || [], parentId: opts.parentId || '', level: opts.level || '',
  });
  const sender = commandSender();
  const title = item ? t('Bu ikonu komutanlık yap', 'Make this a command') : members.ids.length ? t('Bu birliklerden komutanlık kur', 'Create a command from these units')
    : t('Komutanlık koy', 'Place a command');
  const okLabel = place ? t('Haritada yer seç', 'Choose a place on the map') : item ? t('Komutanlık yap', 'Make it a command') : members.ids.length ? t('Kur', 'Create') : t('Koy', 'Place');
  const r = await modal({
    title,
    body: form.node,
    extraClass: 'cmd-modal',
    outsideCloses: false,
    onOpen: (ctx) => footFields(ctx, ['cmd.no', 'cmd.go']),
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: okLabel,
        kind: 'primary',
        onClick: async () => {
          const v = form.value();
          if (!v) return false;
          remember(v.factionId, v.level);
          if (place) return { value: v };
          try {
            const at = opts.latlng || memberPoint(v.members, map) || (map ? map.getCenter() : null);
            const payload = item
              // baslik ve ikon yalniz degistiyse gider (1.3: ikonu goren herkes gorur); bos ust, var olan bagi acikca kaldirir
              ? {
                itemId: opts.itemId, ...withCommand(v), ...(v.title !== (pick(item, 'title') || '') ? namesOf(v) : {}), ...(v.icon ? { icon: v.icon } : {}),
                ...withLinks(v), ...(!v.parentId && item.commandId ? { parentId: null } : {}),
              }
              : await createPayload(v, at);
            const res = await sender(payload);
            return { id: res.id, title: v.title };
          } catch (e) {
            form.refresh();
            showFieldError(form.err, unknownResult(e)
              ? t('Yanıt gelmedi. Aynı düğmeye yeniden basın; ikinci komutanlık kurulmaz.', 'No reply. Press the same button again; a second command is not created.') : errorMessage(e));
            return false;
          }
        },
      },
    ],
  });
  if (!r) return false;
  if (place) return r.value;
  toast(t('Komutanlık kuruldu: {n}. {u}', 'Command created: {n}. {u}', { n: r.title || titleOf(store.rawItem(r.id)), u: undoText() }), 'ok', 6000);
  return r.id || false;
}

// Yer secme kipinin tek koymasi: yanit gelmezse ayni istek bir kez daha gider. Doner: kimlik
// first: bu kipteki ilk koyma; ust komutanligi acan secenek (5.3) yalniz onunla gider
export async function placeCommandAt(value, latlng, names, { send = op, first = false } = {}) {
  const payload = await createPayload({ ...value, members: [], reveal: first ? value.reveal : undefined }, latlng, names);
  const sender = commandSender(send);
  try {
    return (await sender(payload)).id;
  } catch (e) {
    if (!unknownResult(e) || !store.connected) throw e;
    return (await sender(payload)).id;
  }
}

// ---------------------------------------------------------------- 5.7 baglama

export async function sendAssign(ids, commandId, reveal) {
  return (await op('command:assign', { ids, commandId, ...(reveal ? { reveal } : {}) })) || {};
}

// Islemin sonucundaki sayi: yanit sayi ya da kimlik dizisi olabilir
const countOf = (x) => (Array.isArray(x) ? x.length : Number(x) || 0);

export function assignToast(r, commandId) {
  const n = countOf(r && r.changed);
  const k = countOf(r && r.revealed);
  if (!n && !k) { toast(t('Değişen bir şey yok; zaten böyle bağlı.', 'Nothing changed; they are already attached this way.'), 'info'); return; }
  toast([
    n ? (commandId ? t('{u} bağlandı: {c}.', '{u} attached to {c}.', { u: nUnits(n), c: titleOf(store.rawItem(commandId)) }) : t('{u} ayrıldı.', '{u} detached.', { u: nUnits(n) })) : '',
    k ? t('{n} birlik kendi tarafına açıldı.', k === 1 ? '{n} unit is now shown to its own side.' : '{n} units are now shown to their own side.', { n: k }) : '',
    undoText(),
  ].filter(Boolean).join(' '), 'ok', 6000);
}

async function assignNow(ids, commandId) {
  try {
    assignToast(await sendAssign(ids, commandId), commandId);
    return true;
  } catch (e) { toast(errorMessage(e), 'error', 5000); return false; }
}

// Kapali birlik ve listeden cikma uyarisi yoksa dogrudan baglar, varsa kucuk pencere. Doner: Promise<bool>
export async function attachTo(ids, commandId) {
  if (!canWrite()) return false;
  const bad = linkProblems(store.raw, ids, commandId);
  if (bad) { toast(t(bad.tr, bad.en), 'warn', 5000); return false; }
  if (closedInfo([...ids, commandId]) || leavesOwnTree(ids, commandId).length) return openAttachDialog(ids, { target: commandId, fixed: true });
  return assignNow(ids, commandId);
}

export async function detach(ids) {
  return canWrite() ? assignNow(ids, null) : false;
}

// Komutanlik secmeli kucuk pencere. target: secili gelen komutanlik; fixed: liste cizilmez (hedef belli);
// onCreate(ids): "Yeni komutanlik…" dugmesi
export async function openAttachDialog(ids, { target = '', fixed = false, onCreate = null } = {}) {
  if (!canWrite()) return false;
  const set = linkable(ids);
  if (!set.ids.length) {
    toast(t('Komutanlığa bağlamak için önce birliklere taraf seçin.', 'Pick a party for the units before attaching them to a command.'), 'warn', 6000);
    return false;
  }
  const only = fixed && store.rawItem(target) ? target : '';
  const st = { party: only ? store.rawItem(only).factionId : set.factionId, to: target || '', none: false, q: '' };
  const party0 = set.parties.length > 1 && !only;
  const ofParty = () => set.ids.filter((id) => store.rawItem(id) && store.rawItem(id).factionId === st.party);
  const mine = () => ofParty().filter((id) => id !== st.to);
  const group = `zm-attach-${++nameSeq}`;
  const err = el('div.form-error', { role: 'alert', hidden: true });
  const summary = el('p.hint');
  const search = el('input.input', { type: 'search', dataset: { field: 'attach.q' }, placeholder: t('Komutanlık ara', 'Search commands'), 'aria-label': t('Komutanlık ara', 'Search commands') });
  const list = el('div.cmd-attach-list', { role: 'radiogroup', 'aria-label': t('Komutanlık', 'Command') });
  const taken = el('p.hint', { hidden: true });
  const lost = el('div.cmd-warn', { hidden: true });
  const revealHost = el('div');
  const party = party0 ? el('select.select', { dataset: { field: 'attach.party' } }, ...set.parties.map((id) => el('option', { value: id }, partyLabel(id)))) : null;
  let reveal = null;
  let okBtn = null;

  function row(value, text, sub, { disabled = false, why = '', depth = 0 } = {}) {
    const input = el('input', { type: 'radio', name: group, value, dataset: { field: `attach.to.${value || 'none'}` }, disabled });
    input.checked = value ? st.to === value : st.none;
    input.addEventListener('change', () => { if (!input.checked) return; st.to = value; st.none = value === ''; showFieldError(err, ''); paintChoice(); });
    const node = el('label.cmd-attach-row', { title: why || undefined }, input, el('span.cmd-attach-name', {}, text), sub ? el('small.hint', {}, sub) : null);
    node.style.setProperty('--depth', String(depth));
    return node;
  }
  function paintList() {
    const now = ofParty();
    const ups = new Set(now.map((id) => commandOf(id) || ''));
    const index = commandIndex(rawItems());
    const rows = [];
    if (!st.q && now.some((id) => commandOf(id))) rows.push(row('', t('Bağı kaldır', 'Detach'), ''));
    for (const r of commandRows(st.party)) {
      const id = r.node.id;
      if (st.q && !matchesQuery(id, st.q, { command: true, cmd: r.node })) continue;
      const bad = linkProblems(store.raw, now, id);
      const self = !linkRoots(index, now, id).length;
      // gecis 2: secimdeki komutanlik hedef olsaydi sunucu onu skipped ile dusurur, otekileri altina baglardi (beklenmeyen agac)
      const inside = !self && now.includes(id);
      const why = bad ? t(bad.tr, bad.en) : self ? t('Seçilen komutanlığın kendisi', 'The selected command itself') : inside ? t('Seçimin içinde', 'Part of the selection') : '';
      rows.push(row(id, titleOf(store.rawItem(id)), [levelLabel(r.node), ups.size === 1 && ups.has(id) ? t('şimdiki komutanlığı', 'current command') : '', why].filter(Boolean).join(' · '),
        { disabled: !!why, why, depth: st.q ? 0 : r.depth }));
    }
    list.replaceChildren(...(rows.length ? rows : [el('p.hint', {}, st.q ? t('Aramayla eşleşen komutanlık yok.', 'No command matches the search.')
      : t('Bu tarafın henüz komutanlığı yok.', 'This party has no command yet.'))]));
  }
  function paintChoice() {
    const now = mine();
    const left = set.ids.length - ofParty().length + set.dropped;
    summary.textContent = [st.none ? '' : t('{u} bağlanacak.', '{u} will be attached.', { u: nUnits(now.length) }), left > 0 ? leftOutText(left) : ''].filter(Boolean).join(' ');
    const nTaken = st.to ? takenFromOthers(now, st.to) : 0;
    taken.textContent = nTaken ? `${takenText(nTaken)}.` : '';
    taken.hidden = !nTaken;
    const was = reveal ? reveal.state() : null;
    reveal = st.to ? revealBlock([...now, st.to], { initial: was, onChange: paintLost }) : null;
    revealHost.replaceChildren(...(reveal ? [reveal.node] : []));
    paintLost();
    if (okBtn) okBtn.disabled = !(st.to ? now.length && !linkProblems(store.raw, now, st.to) : st.none);
  }
  function paintLost() {
    const gone = st.to ? leavesOwnTree(mine(), st.to, reveal ? reveal.changes() : []) : [];
    lost.hidden = !gone.length;
    lost.replaceChildren(...(gone.length ? [el('p', {}, `${leavesText(gone.length)}.`),
      el('button.btn.sm', {
        type: 'button', dataset: { field: 'attach.upFirst' }, onclick: () => { openAttachDialog([st.to]).then((done) => { if (done) { paintList(); paintChoice(); } }); },
      }, t('Önce üst komutanlığı seç', 'Choose the higher command first'))] : []));
  }
  search.addEventListener('input', () => { st.q = search.value.trim().toLocaleLowerCase('tr'); paintList(); });
  if (party) {
    party.value = st.party;
    party.addEventListener('change', () => { st.party = party.value; st.to = ''; st.none = false; paintList(); paintChoice(); });
  }
  const body = el('div.stack.cmd-attach', {},
    party ? fieldBox(t('Seçimde birden çok taraf var; bağlanacak taraf', 'The selection has several parties; attach the units of'), party) : null,
    only ? el('p', {}, t('Bağlanacak komutanlık: {n}', 'Attach to: {n}', { n: titleOf(store.rawItem(only)) })) : search,
    only ? null : list,
    summary, taken, revealHost, lost, err);
  enterSubmits(body);
  // gidilecek tek komutanlik varsa hazir secili: bir tik az
  const open = !st.to && !set.ids.some((id) => commandOf(id)) ? commandRows(st.party).map((r) => r.node.id).filter((id) => !set.ids.includes(id) && !linkProblems(store.raw, ofParty(), id)) : [];
  if (open.length === 1) st.to = open[0];
  paintList();
  const withNew = !!onCreate && !only;
  const r = await modal({
    title: t('Komutanlığa bağla', 'Attach to a command'),
    body,
    extraClass: 'cmd-modal',
    onOpen: (ctx) => {
      const foot = footFields(ctx, ['attach.no', ...(withNew ? ['attach.new'] : []), 'attach.go']);
      okBtn = foot[foot.length - 1];
      paintChoice();
    },
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      ...(withNew ? [{ label: t('Yeni komutanlık…', 'New command…'), onClick: () => ({ create: true }) }] : []),
      {
        label: t('Bağla', 'Attach'),
        kind: 'primary',
        onClick: async () => {
          const to = st.to || null;
          if (!to && !st.none) return false;
          try {
            return { done: await sendAssign(mine(), to, reveal && to ? reveal.value() : undefined), to };
          } catch (e) {
            paintList();
            paintChoice();
            showFieldError(err, errorMessage(e));
            return false;
          }
        },
      },
    ],
  });
  if (!r) return false;
  if (r.create) return !!(await onCreate(mine()));
  assignToast(r.done, r.to);
  return true;
}

// 5.3e "Goster": yalniz gorunurluk acar (bag degismez). ids: commandId'nin dogrudan baglilari ya da [commandId] (kendisi)
export async function openRevealDialog(ids, commandId) {
  if (!canWrite()) return false;
  const block = revealBlock([...new Set([...ids, commandId])]);
  if (!block) { toast(t('Kendi tarafına kapalı birlik yok.', 'No unit is hidden from its own side.'), 'info'); return false; }
  const err = el('div.form-error', { role: 'alert', hidden: true });
  const r = await modal({
    title: t('Kendi tarafına göster', 'Show to their own side'),
    body: el('div.stack', {}, block.node, err),
    extraClass: 'cmd-modal',
    onOpen: (ctx) => footFields(ctx, ['reveal.no', 'reveal.go']),
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Göster', 'Show'),
        kind: 'primary',
        onClick: async () => {
          const reveal = block.value();
          if (!reveal) return { done: null };
          try { return { done: await sendAssign(ids, commandId, reveal) }; } catch (e) { block.refresh(); showFieldError(err, errorMessage(e)); return false; }
        },
      },
    ],
  });
  if (!r || !r.done) return false;
  assignToast(r.done, commandId);
  return true;
}

// ---------------------------------------------------------------- kaldirma ve silme (5.1 command:dissolve, 5.15)

// removeItem: null sorulur (kutu), true silme penceresi (ikon gider). Doner: Promise<bool>
export async function openDissolveDialog(id, { removeItem = null } = {}) {
  const item = store.rawItem(id);
  if (!canWrite() || !isCommand(item)) return false;
  const kids = childrenOf(commandIndex(rawItems()), id);
  const up = commandOf(id);
  // gecis 3: silmede pencerenin gordugu komutanlik damgasi gider; pencere acikken birlik eklendiyse sunucu reddeder, pencere yeni
  // sayiyi okur ve yeniden onay ister
  const seen = () => {
    const now = store.rawItem(id) || item;
    const layer = (store.raw.layers || []).find((l) => l.id === now.layerId) || null;
    return { stamp: [{ id, key: unitStamp(now, layer) }], own: forceStats(now).count };
  };
  let { stamp, own } = seen();
  const group = `zm-dissolve-${++nameSeq}`;
  const st = { children: up ? 'parent' : 'free', remove: removeItem === true };
  const err = el('div.form-error', { role: 'alert', hidden: true });
  const radio = (value, text) => {
    const input = el('input', { type: 'radio', name: group, dataset: { field: `dissolve.${value}` } });
    input.checked = st.children === value;
    input.addEventListener('change', () => { if (input.checked) st.children = value; });
    return el('label.check', {}, input, el('span', {}, text));
  };
  const powerText = () => t('Bu komutanlığın kendi birlikleri de silinir: {n} birim.', own === 1 ? 'Its own troops are deleted too: {n} troop.' : 'Its own troops are deleted too: {n} troops.', { n: fmtNum(own) });
  const power = el('p.cmd-warn', { hidden: !(st.remove && own) }, powerText());
  const box = el('input', { type: 'checkbox', dataset: { field: 'dissolve.remove' } });
  box.checked = st.remove;
  box.addEventListener('change', () => { st.remove = box.checked; power.hidden = !(st.remove && own); });
  const n = kids.length;
  const name = titleOf(item);
  const body = el('div.stack', {},
    n ? el('p', {}, t('{n} birliğin bağı kalkacak.', n === 1 ? '{n} unit will lose its link.' : '{n} units will lose their link.', { n })) : null,
    n && up ? radio('parent', t('Üst komutanlığa bağla: {n}', 'Attach them to the higher command: {n}', { n: titleOf(store.rawItem(up)) })) : null,
    n && up ? radio('free', t('Bağsız kalsınlar', 'Leave them unattached')) : null,
    removeItem === null ? el('label.check', {}, box, el('span', {}, t('İkonu da sil', 'Delete the icon too'))) : null,
    power,
    el('p.hint', {}, undoText()),
    err);
  const r = await modal({
    title: st.remove ? t('"{n}" silinsin mi?', 'Delete "{n}"?', { n: name }) : t('"{n}" komutanlığı kaldırılsın mı?', 'Remove the command "{n}"?', { n: name }),
    body,
    extraClass: 'cmd-modal',
    autoFocusInput: false,
    onOpen: (ctx) => { const [no] = footFields(ctx, ['dissolve.no', 'dissolve.go']); if (no) no.focus(); },
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: st.remove ? t('Sil', 'Delete') : t('Komutanlığı kaldır', 'Remove command'),
        kind: 'danger',
        onClick: async () => {
          try {
            await op('command:dissolve', { id, children: st.children, ...(st.remove ? { removeItem: true, expect: stamp } : {}) });
            return { done: true };
          } catch (e) {
            ({ stamp, own } = seen());
            power.textContent = powerText();
            power.hidden = !(st.remove && own);
            showFieldError(err, errorMessage(e));
            return false;
          }
        },
      },
    ],
  });
  if (!r || !r.done) return false;
  toast(`${st.remove ? t('Komutanlık silindi: {n}.', 'Command deleted: {n}.', { n: name }) : t('Komutanlık kaldırıldı: {n}.', 'Command removed: {n}.', { n: name })} ${undoText()}`, 'ok', 6000);
  return true;
}

// Silme kapisi (render.js registerDeletePrompt): baglisi olan komutanlik. null: olagan onay
export function deletePrompt(item) {
  if (!canWrite() || !item) return null;
  const raw = store.rawItem(item.id);
  if (!isCommand(raw) || !childrenOf(commandIndex(rawItems()), item.id).length) return null;
  return openDissolveDialog(item.id, { removeItem: true });
}

// ---------------------------------------------------------------- 5.15 taraf degistirme

export const SET_FACTION_MAX = 500;

// Doner: Promise<null | bool>. null: sorulacak bir sey yok ya da "yalniz bu", cagiran bugunku yoluyla surer; true: degistirildi;
// false: vazgecildi
export async function changeFactionDialog(id, factionId) {
  const item = store.rawItem(id);
  if (!canWrite() || !item || (item.factionId || '') === (factionId || '')) return null;
  const kids = isCommand(item) ? childrenOf(commandIndex(rawItems()), id) : [];
  const up = commandOf(id);
  if (!kids.length && !up) return null;
  const partyName = factionId ? partyLabel(factionId) : t('Taraf seçilmedi', 'No party');
  const upLine = up ? t('1 birliğin bağı kalkar: {c}.', '1 unit is detached: {c}.', { c: titleOf(store.rawItem(up)) }) : '';
  if (!kids.length) {
    const ok = await modal({
      title: t('Taraf değişsin mi?', 'Change the party?'),
      body: el('div.stack', {}, el('p', {}, t('Yeni taraf: {p}.', 'New party: {p}.', { p: partyName })), el('p', {}, upLine)),
      extraClass: 'cmd-modal',
      onOpen: (ctx) => footFields(ctx, ['chparty.no', 'chparty.go']),
      actions: [{ label: t('Vazgeç', 'Cancel'), value: null }, { label: t('Tarafı değiştir', 'Change party'), kind: 'primary', value: true }],
    });
    return ok === true ? null : false;
  }
  // 5.1: pencerenin gordugu hal; arada degisen birlikle islem reddedilir
  const layers = () => new Map((store.raw.layers || []).map((l) => [l.id, l]));
  const tree = () => [store.rawItem(id), ...descendantsOf(commandIndex(rawItems()), id)].filter(Boolean);
  const expect = () => { const by = layers(); return tree().map((it) => ({ id: it.id, key: unitStamp(it, by.get(it.layerId) || null) })); };
  let stamps = expect();
  const tooMany = stamps.length > SET_FACTION_MAX;
  const group = `zm-chparty-${++nameSeq}`;
  const err = el('div.form-error', { role: 'alert', hidden: true });
  const st = { mode: factionId && !tooMany ? 'all' : 'one' };
  const radio = (value, text, disabled = false) => {
    const input = el('input', { type: 'radio', name: group, disabled, dataset: { field: `chparty.${value}` } });
    input.checked = st.mode === value;
    input.addEventListener('change', () => { if (input.checked) st.mode = value; });
    return el('label.check', {}, input, el('span', {}, text));
  };
  const body = el('div.stack', {},
    el('p', {}, t('Yeni taraf: {p}.', 'New party: {p}.', { p: partyName })),
    radio('all', t('Bağlı birliklerle birlikte değiştir ({n})', 'Change together with its units ({n})', { n: fmtNum(stamps.length - 1) }), !factionId || tooMany),
    tooMany ? el('p.hint', {}, t('En fazla 500 birlik birlikte taraf değiştirebilir', 'At most 500 units can change party together')) : null,
    !factionId ? el('p.hint', {}, t('Tarafı olmayan komutanlığa birlik bağlanamaz; birlikte değiştirmek için bir taraf seçin.', 'Units cannot be attached to a command without a party; pick a party to change them together.')) : null,
    radio('one', t('Yalnız komutanlık; {n} birliğin bağı kalkar', kids.length === 1 ? 'Only the command; {n} unit will be detached' : 'Only the command; {n} units will be detached', { n: fmtNum(kids.length) })),
    up ? el('p.hint', {}, t('Üst komutanlık bağı kalkar: {c}.', 'The link to the higher command is removed: {c}.', { c: titleOf(store.rawItem(up)) })) : null,
    el('p.hint', {}, t('Birlikte değiştirmede görünürlük ve renk değişmez.', 'Changing together leaves visibility and color as they are.')),
    err);
  const r = await modal({
    title: t('Komutanlığın tarafı değişsin mi?', 'Change the party of the command?'),
    body,
    extraClass: 'cmd-modal',
    onOpen: (ctx) => footFields(ctx, ['chparty.no', 'chparty.go']),
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Tarafı değiştir', 'Change party'),
        kind: 'primary',
        onClick: async () => {
          if (st.mode === 'one') return { one: true };
          try { return { done: await op('command:setFaction', { id, factionId, expect: stamps }) }; } catch (e) { stamps = expect(); showFieldError(err, errorMessage(e)); return false; }
        },
      },
    ],
  });
  if (!r) return false;
  if (r.one) return null;
  toast(t('Taraf değişti: {p}, {u}. {z}', 'Party changed: {p}, {u}. {z}', { u: nUnits(countOf(r.done && r.done.changed) || stamps.length), p: partyName, z: undoText() }), 'ok', 6000);
  return true;
}
