// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). "Birligi bol" penceresi (docs/SPEC-v25.md 3, 7.5).
// Onizleme sunucuyla ayni islevden gelir (shared/units-split.js splitItem); istek plani ve damgayi (expect) tasir, sayilari tasimaz.
// Sayilar oyun puanidir. Saf islevler (satirlar, kaliplar, hazir boyutlar, uyarilar) Node testinde dogrudan sinanir.
import { store } from './store.js';
import { op } from './api.js';
import { el, errorMessage, modal, toast } from './ui.js';
import { itemTitle } from './render.js';
import { getMap, localeCompare } from './map.js';
import { markWrite } from './offline.js';
import { fmtNum, unitTypeName } from './battle.js';
import { modLabel } from './modkey.js';
import { revealBlock } from './command-actions.js';
import { label, pick, t } from '/shared/i18n.js';
import { ECHELONS } from '/shared/schema.js';
import { canSeeEntity, effectiveVisibility, isAdmin } from '/shared/visibility.js';
import { haversineKm } from '/shared/strike.js';
import { COMMAND_LEVELS, LEVEL_TEXT_MAX, isCommand, levelOfEchelon, ownFactionsOf } from '/shared/command.js';
import { SPLIT_MAX, SPLIT_ROWS_MAX, openNames, planSizes, splitItem, spotsStamp, unitStamp } from '/shared/units-split.js';

// 3.10: parcalar arasi onerilen aralik (ekranda). K2 (gecis 2): 44 px'te 36 px ikonun ustundeki rozet komsu ikona biniyordu;
// 60 px altigen dizilimde dikey komsuyu 52 px uzakta tutar (ikon + rozet + pay)
export const SPREAD_PX = 60;
const SIZES_KEY = 'zorby.splitSizes';
// Hazir boyutlar (duzenlenebilir), buyukten kucuge. Anahtar hem rozet (ECHELONS) hem komutanlik seviyesidir
export const SIZE_DEFAULTS = Object.freeze({ corps: 30000, division: 10000, brigade: 3000, regiment: 1000, battalion: 500, platoon: 300 });
const SIZE_KEYS = Object.keys(SIZE_DEFAULTS);

// ---------------------------------------------------------------- saf yardimcilar

const echelonLabel = (key) => label(ECHELONS.find((e) => e.key === key)) || '';
const levelLabel = (key) => label(COMMAND_LEVELS.find((x) => x.key === key)) || '';
const isHqRow = (x, types) => !!types.get(x.typeId) && types.get(x.typeId).category === 'hq';
const liveRows = (item) => (Array.isArray(item && item.forces) ? item.forces : []).filter((x) => x && Number(x.count) > 0);
const sumOf = (rows) => rows.reduce((n, x) => n + x.count, 0);
const typesMap = () => new Map((store.raw.unitTypes || []).map((u) => [u.id, u]));

export function loadSizes(storage = globalThis.localStorage) {
  const out = { ...SIZE_DEFAULTS };
  try {
    const raw = JSON.parse(storage.getItem(SIZES_KEY) || '{}');
    for (const k of SIZE_KEYS) if (Number.isSafeInteger(raw[k]) && raw[k] >= 1 && raw[k] <= 10000000) out[k] = raw[k];
  } catch { /* depo kapali ya da bozuk kayit */ }
  return out;
}

export function saveSizes(sizes, storage = globalThis.localStorage) {
  try { storage.setItem(SIZES_KEY, JSON.stringify(sizes)); } catch { /* depo kapali */ }
}

// 3.14 ad kalibi: adlar guvenliyse ve boyut secildiyse "{n}. Alay ({ad})", degilse "{ad} {n}"
export function defaultPattern(echelon, safe) {
  const size = safe && echelon && echelon !== 'none' ? echelonLabel(echelon) : '';
  return size ? t('{n}. {size} ({ad})', '{n}. {size} ({name})').replace('{size}', size) : t('{ad} {n}', '{name} {n}');
}

export function newRow(over = {}) {
  return { count: 1, mode: 'equal', value: null, echelon: '', pattern: '', auto: true, ...over };
}

// Kalip masanin elle yazmadigi satirda rozeti izler
export function withPatterns(rows, safe) {
  return rows.map((r) => (r.auto ? { ...r, pattern: defaultPattern(r.echelon, safe) } : r));
}

// "Parca basina [n]" ve hazir boyut: toplam T birimden n'lik parcalar. Doner: satirlar ya da null (n, T'den buyuk)
export function perPartRows(T, n, echelon = '') {
  const count = n >= 1 ? Math.floor(T / n) : 0;
  return count >= 1 ? [newRow({ count, mode: 'number', value: n, echelon })] : null;
}

// "Birini ayir": i. satirdan bir parca ayri satira, Sayi kipinde, bugunku boyuyla. sizes: planSizes sonucu (yoksa null)
export function setApart(rows, i, sizes) {
  const r = rows[i];
  if (!r || r.count < 2 || rows.length >= SPLIT_ROWS_MAX) return rows;
  const own = sizes && sizes[i] ? sizes[i] : [];
  const value = own.length ? own[own.length - 1] : Math.max(1, Number(r.value) || 1);
  return [...rows.slice(0, i), { ...r, count: r.count - 1 }, { ...r, count: 1, mode: 'number', value }, ...rows.slice(i + 1)];
}

// Gecis 2: "Parca basina" kutusunun ilk degeri birlikten buyuk olmayan en buyuk hazir boyut (620'lik birlikte 1000 onerilmesin)
export function firstPerPart(T, sizes) {
  const k = SIZE_KEYS.find((x) => sizes[x] <= T);
  return k ? sizes[k] : Math.max(1, Math.floor(T / 2) || 1);
}

// Gecis 2-3: hizli alanlar tablodan: { eq: toplam parca sayisi, per: parca basina }. per: butun satirlar Sayi kipinde ve ayni
// degerdeyse o deger; tek Esit pay satirinda T / eq; karisik tabloda (Birini ayir sonrasi farkli sayi, Yuzde) null: kutu bos
export function quickValues(rows, T) {
  const eq = rows.reduce((n, r) => n + (Number(r.count) || 0), 0);
  const nums = rows.length && rows.every((r) => r.mode === 'number') ? [...new Set(rows.map((r) => Number(r.value)))] : [];
  if (nums.length === 1 && nums[0] >= 1) return { eq, per: nums[0] };
  if (rows.length === 1 && rows[0].mode === 'equal') return { eq, per: eq >= 1 ? Math.floor(T / eq) : 0 };
  return { eq, per: null };
}

// 7.5 seviye onerisi: var olan seviye, rozet, toplamin ulastigi en buyuk hazir boyut, o da yoksa Ozel
export function suggestLevel(item, total, sizes) {
  if (isCommand(item)) return item.command.level;
  const fromBadge = levelOfEchelon(item && item.icon && item.icon.echelon);
  if (fromBadge) return fromBadge;
  return SIZE_KEYS.find((k) => total >= sizes[k]) || 'custom';
}

// Istegin satirlari
const wireRow = (r) => ({
  count: r.count, pattern: r.pattern, mode: r.mode,
  ...(r.mode !== 'equal' ? { value: r.value } : {}),
  ...(r.echelon ? { echelon: r.echelon } : {}),
});

// Pencerenin hali -> unit:split govdesi (expect ve reveal haric)
export function splitRequest(st) {
  const body = { id: st.item.id, rest: st.rest, keep: st.keep, spreadKm: st.spreadKm };
  if (st.byType) {
    body.byType = true;
    // guvenli birlikte sunucu kendi kuraliyla tur adi yazar (3.5); degilse yalniz masanin acik secimiyle
    if (!st.safe && st.typeNames) body.pattern = '{type}';
  } else body.rows = st.rows.map(wireRow);
  if (st.keep === 'command') {
    const custom = st.level === 'custom' && st.levelText.trim() ? { levelText: st.levelText.trim() } : {};
    body.command = { level: st.level, ...custom };
    if (st.keepHq) body.keepHq = true;
    if (st.mainTitle.trim() && st.mainTitle.trim() !== itemTitle(st.item)) body.mainTitle = st.mainTitle.trim();
  }
  return body;
}

// Karargah satirlari ve dagitilacak toplam
export function splitTotals(item, types, keepHq) {
  const rows = liveRows(item);
  const hq = sumOf(rows.filter((x) => isHqRow(x, types)));
  const all = sumOf(rows);
  return { all, hq, T: keepHq ? all - hq : all };
}

// Boy araligi metni: "1.000" ya da "1.166-1.167"
const rangeText = (sizes) => {
  const lo = Math.min(...sizes);
  const hi = Math.max(...sizes);
  return lo === hi ? fmtNum(lo) : `${fmtNum(lo)}-${fmtNum(hi)}`;
};
export function rowResult(sizes, T) {
  if (!sizes || !sizes.length) return '';
  const sum = sizes.reduce((n, x) => n + x, 0);
  return t('{n} x {each} = {sum}, %{pct}', '{n} x {each} = {sum}, {pct}%', { n: sizes.length, each: rangeText(sizes), sum: fmtNum(sum), pct: T ? fmtNum((sum / T) * 100, 2) : 0 });
}

// Onizleme. Doner: { error } ya da splitItem sonucu ve T. SPEC-v26 2: sunucuyla ayni durum (around) ve ayni kaynak: "kendi tarafina
// goster" seciliyse sunucu bolmeyi acilmis haliyle yapar (st.revealed), parcalari gorenler ve dolayisiyla kacinilan ikonlar ona gore
export function previewOf(st, types, state = store.raw) {
  const { T } = splitTotals(st.item, types, st.keep === 'command' && st.keepHq);
  const source = st.keep === 'command' && st.revealed && st.revealed.id === st.item.id ? st.revealed : st.item;
  const r = splitItem(source, splitRequest(st), state.unitTypes || [], { open: st.safe, around: state });
  return { ...r, T };
}

// SPEC-v26 2.5: yerlesim uyarilari (pencerede, engel degil)
export const placeWarnings = (r) => (r && Array.isArray(r.notes) ? r.notes.map((x) => t(x.tr, x.en)) : []);

// 7.5 tek cumle
export function sentenceOf(st, r) {
  const name = st.keep === 'command' && st.mainTitle.trim() ? st.mainTitle.trim() : itemTitle(st.item);
  const n = r.parts.length;
  if (st.keep === 'command') {
    const level = st.level === 'custom' ? st.levelText.trim() : levelLabel(st.level);
    return level
      ? t('"{name}" {level} komutanlığı olur, {n} birlik ona bağlanır.', n === 1 ? '"{name}" becomes a {level} command and {n} unit is attached to it.' : '"{name}" becomes a {level} command and {n} units are attached to it.', { name, level, n })
      : t('"{name}" komutanlık olur, {n} birlik ona bağlanır.', n === 1 ? '"{name}" becomes a command and {n} unit is attached to it.' : '"{name}" becomes a command and {n} units are attached to it.', { name, n });
  }
  if (st.keep === 'unit') {
    return t('"{name}" {m} birimle kalır, {n} yeni birlik kurulur.', n === 1 ? '"{name}" keeps {m} troops and {n} new unit is made.' : '"{name}" keeps {m} troops and {n} new units are made.', { name, n, m: fmtNum(sumOf(liveRows(r.main))) });
  }
  return t('{n} birlik olur; ilki "{name}" ikonunun yerini alır.', '{n} units; the first one takes the place of "{name}".', { name, n });
}

// "Toplam 10.000 = 10.000"; ana ikonda kalan ayri: "10.012 = 12 + 10.000"
export function totalLine(st, r, all) {
  const parts = r.sizes.reduce((n, x) => n + x, 0);
  const left = st.keep === 'first' ? 0 : all - parts;
  return t('Toplam {all} = {split}', 'Total {all} = {split}', { all: fmtNum(all), split: left > 0 ? `${fmtNum(left)} + ${fmtNum(parts)}` : fmtNum(parts) });
}

// Art arda ayni boydaki parcalar tek satir: [{ from, to, n, size }]
export function partGroups(r) {
  const out = [];
  r.parts.forEach((p, i) => {
    const last = out[out.length - 1];
    if (last && last.size === r.sizes[i]) { last.to = p.title; last.n++; } else out.push({ from: p.title, to: p.title, n: 1, size: r.sizes[i] });
  });
  return out;
}

const nameOfProfile = (p) => pick(p, 'displayName') || p.username || '';
const listNames = (names, max = 8) => {
  const sorted = [...names].sort(localeCompare);
  const rest = sorted.length - max;
  return rest > 0 ? t('{list} ve {n} giriş daha', '{list} and {n} more', { list: sorted.slice(0, max).join(', '), n: rest }) : sorted.join(', ');
};
// Ikonu goren girisler (Kriz Masasi haric)
export function viewersOf(state, item) {
  const layer = (state.layers || []).find((l) => l.id === item.layerId) || null;
  return (state.profiles || []).filter((p) => p && !isAdmin(p) && canSeeEntity(p, item, layer));
}

// 4.6, 3.13: ogeye bakan kayitlar
export function refsTo(state, id) {
  const links = (x) => Array.isArray(x && x.linked) && x.linked.some((r) => r && r.kind === 'item' && r.id === id);
  const prepared = (state.session && Array.isArray(state.session.prepared) ? state.session.prepared : []);
  return {
    reports: (state.battles || []).filter((b) => b && !b.applied && Array.isArray(b.basis) && b.basis.some((x) => x && x.itemId === id)).length,
    bulletins: (state.bulletins || []).filter((b) => b && b.itemId === id).length,
    prepared: prepared.filter((p) => p && (p.itemId === id || (p.reveal && Array.isArray(p.reveal.items) && p.reveal.items.some((x) => x === id || (x && x.id === id))))).length,
    linked: (state.items || []).filter((it) => it && it.id !== id && links(it)).length + Object.values(state.countries || {}).filter(links).length,
    lastSeen: (state.lastSeen || []).filter((m) => m && m.itemId === id).length,
  };
}

// 3.13 ve 3.14 uyarilari (engel degil). Doner: metin dizisi
export function splitWarnings(st, state = store.raw) {
  const { item } = st;
  const out = [];
  const refs = refsTo(state, item.id);
  if (refs.reports) out.push(t('{n} uygulanmamış rapor bu birliği içeriyor, artık uygulanamaz.', refs.reports === 1 ? '{n} unapplied report includes this unit and can no longer be applied.' : '{n} unapplied reports include this unit and can no longer be applied.', { n: refs.reports }));
  if (refs.prepared) out.push(t('{n} hazır güncelleme yalnız ana ikona bağlı kalır.', refs.prepared === 1 ? '{n} prepared update stays tied to the main icon only.' : '{n} prepared updates stay tied to the main icon only.', { n: refs.prepared }));
  if (refs.bulletins) out.push(t('{n} bülten yalnız ana ikona bağlı kalır.', refs.bulletins === 1 ? '{n} bulletin stays tied to the main icon only.' : '{n} bulletins stay tied to the main icon only.', { n: refs.bulletins }));
  const tied = refs.linked + (Array.isArray(item.linked) ? item.linked.length : 0);
  if (tied) out.push(t('{n} varlık bu ikonla birlikte yayınlanıyor; parçalar o kümeye girmez.', tied === 1 ? '{n} entity is published together with this icon; the parts do not join that set.' : '{n} entities are published together with this icon; the parts do not join that set.', { n: tied }));
  const layer = (state.layers || []).find((l) => l.id === item.layerId) || null;
  const viewers = viewersOf(state, item);
  if (effectiveVisibility(item, layer).mode === 'public') out.push(t('Birliği herkes görüyor; parçaları da herkes görür.', 'Everyone sees the unit; everyone sees the parts too.'));
  else if (viewers.length) out.push(t('Birliği gören {names} parçaları da görür.', '{names} see the unit and will see the parts too.', { names: listNames(viewers.map(nameOfProfile)) }));
  if (item.intel) {
    out.push(t('Birlik istihbaratla açık: bir parça sonradan kesin sayıyla açılırsa aynı taraf kardeşlerinin sayısını da hesaplayabilir.',
      'The unit is revealed by intelligence: if one part is later shown with exact numbers, the same party can work out the numbers of its siblings.'));
  }
  const maker = item.createdBy ? (state.profiles || []).find((p) => p.id === item.createdBy && !isAdmin(p)) : null;
  if (maker) {
    out.push(st.keep === 'command'
      ? t('Bu ikonu {name} oluşturdu; komutanlık olan ikonu ve parçaları o giriş silemez.', '{name} created this icon; that sign-in cannot delete a command icon or the parts.', { name: nameOfProfile(maker) })
      : t('Bu ikonu {name} oluşturdu; parçaları o giriş silemez.', '{name} created this icon; that sign-in cannot delete the parts.', { name: nameOfProfile(maker) }));
  }
  const strangers = viewers.filter((p) => !item.factionId || !ownFactionsOf(state, p).has(item.factionId)).length;
  const plain = defaultPattern('', false);
  const named = st.byType ? st.typeNames : st.rows.some((r) => (r.echelon && r.echelon !== 'none') || r.pattern.trim() !== plain);
  if (!st.safe && strangers && named) {
    out.push(t('{n} giriş bu adları ve rozetleri görecek.', viewers.length === 1 ? '{n} sign-in will see these names and badges.' : '{n} sign-ins will see these names and badges.', { n: viewers.length }));
  }
  return out;
}

// 3.10: bugunku yakinlikta SPREAD_PX pikselin km karsiligi (0,05 - 2000)
export function suggestSpread(map) {
  if (!map || typeof map.containerPointToLatLng !== 'function') return 5;
  const c = map.getCenter();
  const p = map.latLngToContainerPoint(c);
  const q = map.containerPointToLatLng({ x: p.x + SPREAD_PX, y: p.y });
  const km = haversineKm({ lat: c.lat, lng: c.lng }, { lat: q.lat, lng: q.lng });
  return clampKm(Number(km.toPrecision(3)));
}
const clampKm = (km) => (Number.isFinite(km) ? Math.min(2000, Math.max(0.05, km)) : 5);

// ---------------------------------------------------------------- pencere

const numOf = (node) => Number(String(node.value).trim().replace(',', '.'));
const intOf = (node) => { const n = numOf(node); return Number.isSafeInteger(n) ? n : NaN; };
let seq = 0;
let opened = false; // ayni anda tek bolme penceresi

const layerOf = (item) => store.rawLayer(item.layerId);
const stampOf = (item) => unitStamp(item, layerOf(item));

function initialState(item) {
  const types = typesMap();
  const sizes = loadSizes();
  const { all, hq } = splitTotals(item, types, false);
  const T = hq && hq < all ? all - hq : all;
  const safe = openNames(store.raw, item);
  const keep = item.factionId ? 'command' : 'first';
  const level = suggestLevel(item, all, sizes);
  return {
    item, safe, rows: withPatterns([newRow({ count: Math.max(1, Math.min(10, T)) })], safe), byType: false, typeNames: false, rest: 'main', keep,
    keepHq: hq > 0 && hq < all, level, levelText: isCommand(item) && item.command.levelText ? item.command.levelText : '', mainTitle: itemTitle(item),
    spreadKm: suggestSpread(getMap()),
  };
}

// Doner: Promise<bool> bolundu mu
export async function openSplitDialog(id) {
  if (opened || !store.isAdmin() || store.isViewingAs()) return false;
  const item = store.rawItem(id);
  if (!item || item.type !== 'marker' || !liveRows(item).length) {
    toast(t('Yalnız birliği olan bir ikon bölünebilir', 'Only an icon with units can be split'), 'warn');
    return false;
  }
  const layer = layerOf(item);
  if (layer && layer.locked) {
    toast(t('"{ad}" kilitli katmanda; önce katmanın kilidini açın', '"{ad}" is on a locked layer; unlock the layer first', { ad: itemTitle(item) }), 'warn');
    return false;
  }
  opened = true;
  try { return await runDialog(item); } finally { opened = false; }
}

async function runDialog(item0) {
  const uid = `split${++seq}`;
  const st = initialState(item0);
  let stamp = stampOf(item0);
  let sizes = loadSizes();
  let last = null; // son onizleme
  let gone = false;
  let serverError = '';
  let reveal = null;
  let box = null;
  const types = () => typesMap();

  // ---- sabit dugumler
  const head = el('div.zm-split-head');
  const note = el('p.zm-split-note', { role: 'status', hidden: true });
  const rowsHost = el('div.zm-split-rows', { role: 'list' });
  const restHost = el('fieldset.zm-split-rest');
  const mainHost = el('fieldset.zm-split-main');
  const warnHost = el('ul.zm-split-warn');
  const sentence = el('p.zm-split-sentence');
  const groups = el('ul.zm-split-groups');
  const totals = el('p.zm-split-total');
  const error = el('p.zm-split-error', { role: 'alert', hidden: true });
  const hqFix = el('button.btn.sm.zm-split-hqfix', {
    type: 'button', hidden: true,
    onclick: () => { st.keepHq = false; paintMain(); paint(); },
  }, t('Karargâh birimlerini de dağıt', 'Distribute headquarters units too'));
  const detail = el('details.zm-split-detail', { ontoggle: () => paintDetail() }, el('summary', {}, t('Ayrıntı', 'Details')), el('div.zm-split-table'));
  const T = () => splitTotals(st.item, types(), st.keep === 'command' && st.keepHq).T;

  // ---- hizli
  const eqCount = el('input.input.zm-split-num', { type: 'number', min: '1', max: String(SPLIT_MAX), step: '1', inputmode: 'numeric', value: String(st.rows[0].count), dataset: { split: 'eq' }, 'aria-label': t('Parça sayısı', 'Number of parts') });
  const perCount = el('input.input.zm-split-num', { type: 'number', min: '1', step: '1', inputmode: 'numeric', value: String(firstPerPart(T(), sizes)), dataset: { split: 'per' }, 'aria-label': t('Parça başına birim', 'Troops per part') });
  // gecis 2: hazir boyut ya da bir hizli alan tabloyu yazinca oteki alanlar da tabloyu gosterir
  // gecis 3: tablo elle degisince (adet, deger, kip, Birini ayir, satir silme) de
  const syncQuick = () => { const v = quickValues(st.rows, T()); if (v.eq >= 1) eqCount.value = String(v.eq); if (v.per === null) perCount.value = ''; else if (v.per >= 1) perCount.value = String(v.per); };
  const quick = (fn) => () => { if (!fn()) return; st.byType = false; serverError = ''; syncQuick(); paintAll(); };
  const applyEq = quick(() => {
    const n = intOf(eqCount);
    if (!(n >= 1)) return false;
    st.rows = withPatterns([newRow({ count: n })], st.safe);
    return true;
  });
  const applyPer = quick(() => {
    if (!(intOf(perCount) >= 1)) { say(t('Parça başına birim sayısını yazın.', 'Type the number of troops per part.')); return false; }
    const rows = perPartRows(T(), intOf(perCount));
    if (!rows) { say(t('Parça başına sayı toplamdan büyük olamaz.', 'The number per part cannot exceed the total.')); return false; }
    st.rows = withPatterns(rows, st.safe);
    return true;
  });
  const enter = (node, fn) => node.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fn(); } });
  enter(eqCount, applyEq);
  enter(perCount, applyPer);
  const presetHost = el('div.zm-split-presets');
  const byTypeBtn = el('button.btn.sm.zm-split-bytype', {
    type: 'button', 'aria-pressed': 'false',
    onclick: () => { st.byType = !st.byType; if (st.byType && st.keep === 'unit') st.keep = st.item.factionId ? 'command' : 'first'; paintAll(); },
  }, t('Her türü ayrı birlik yap', 'Make each type its own unit'));
  const typeNames = el('input', { type: 'checkbox', checked: st.typeNames, onchange: () => { st.typeNames = typeNames.checked; paint(); } });
  const typeNamesRow = el('label.check', { hidden: true }, typeNames, el('span', {}, t('Parçalara tür adı yazılsın', 'Name the parts after their type')));

  // ---- aralik
  const spread = el('input.input.zm-split-num', { type: 'number', min: '0.05', max: '2000', step: 'any', inputmode: 'decimal', value: String(st.spreadKm), dataset: { split: 'spread' } });
  spread.addEventListener('input', () => { const n = numOf(spread); st.spreadKm = n; paint(); });

  const body = el('div.zm-split', {},
    note, head,
    el('section.zm-split-quick', { 'aria-label': t('Hızlı', 'Quick') },
      el('div.zm-split-quick-row', {}, eqCount, el('button.btn.sm', { type: 'button', onclick: applyEq }, t('eşit parça', 'equal parts')),
        el('span.zm-split-gap'), el('button.btn.sm', { type: 'button', onclick: applyPer }, t('Parça başına', 'Per part')), perCount),
      presetHost, el('div.zm-split-quick-row', {}, byTypeBtn, typeNamesRow)),
    rowsHost,
    restHost,
    mainHost,
    el('div.zm-split-spread', {},
      el('label.field.inline', {}, el('span', {}, t('Parçalar arası uzaklık (km)', 'Distance between parts (km)')), spread),
      el('small.muted', {}, t('Parçalar var olan ikonlardan ve birbirinden en az bu kadar uzağa konur. Deniz ve kara denetlenmez.',
        'Parts are placed at least this far from existing icons and from each other. Sea and land are not checked.'))),
    el('section.zm-split-preview', { 'aria-label': t('Önizleme', 'Preview') }, groups, detail, warnHost),
    // pencere kayarken altta kalir: tek cumle, toplam ve hata hep gorunur
    el('div.zm-split-live', {}, sentence, totals, error, hqFix));

  function say(text) { note.textContent = text; note.hidden = !text; }

  // ---- cizimler
  function paintHead() {
    const tm = types();
    const rows = liveRows(st.item);
    const chips = rows.slice(0, 8).map((x) => el('span.zm-split-chip', {}, `${unitTypeName(tm.get(x.typeId))} ${fmtNum(x.count)}`));
    if (rows.length > 8) chips.push(el('span.zm-split-chip', {}, t('{n} tür daha', '{n} more types', { n: rows.length - 8 })));
    head.replaceChildren(
      el('strong.zm-split-name', {}, itemTitle(st.item)),
      el('span', {}, t('{n} birim', '{n} troops', { n: fmtNum(sumOf(rows)) })),
      el('div.zm-split-chips', {}, ...chips));
  }

  function paintPresets() {
    const btn = (k) => el('button.btn.sm.zm-split-preset', {
      type: 'button', dataset: { preset: k },
      title: t('Parça başına {n} birim', '{n} troops per part', { n: fmtNum(sizes[k]) }),
      onclick: quick(() => {
        const rows = perPartRows(T(), sizes[k], st.safe ? k : '');
        if (!rows) { say(t('Birlik bu boydan küçük.', 'The unit is smaller than this size.')); return false; }
        st.rows = withPatterns(rows, st.safe);
        say('');
        return true;
      }),
    }, `${echelonLabel(k)} (${fmtNum(sizes[k])})`);
    const edit = (k) => {
      const input = el('input.input.zm-split-num', { type: 'number', min: '1', max: '10000000', step: '1', value: String(sizes[k]), dataset: { size: k } });
      input.addEventListener('change', () => {
        const n = intOf(input);
        if (!(n >= 1 && n <= 10000000)) { input.value = String(sizes[k]); return; }
        sizes = { ...sizes, [k]: n };
        saveSizes(sizes);
        const open = presetHost.querySelector('details');
        paintPresets();
        presetHost.querySelector('details').open = !!(open && open.open);
        const back = presetHost.querySelector(`[data-size="${k}"]`);
        if (back) back.focus();
      });
      return el('label.field.inline', {}, el('span', {}, echelonLabel(k)), input);
    };
    presetHost.replaceChildren(
      el('div.zm-split-quick-row', { role: 'group', 'aria-label': t('Hazır boyutlar', 'Ready sizes') }, ...SIZE_KEYS.map(btn)),
      el('details.zm-split-sizes', {}, el('summary', {}, t('Boyutları düzenle', 'Edit sizes')),
        el('div.zm-split-sizes-grid', {}, ...SIZE_KEYS.map(edit)),
        el('button.btn.sm', { type: 'button', onclick: () => { sizes = { ...SIZE_DEFAULTS }; saveSizes(sizes); paintPresets(); } }, t('Varsayılana dön', 'Reset to defaults'))));
  }

  const planNow = () => (st.byType ? null : planSizes(T(), { rows: st.rows.map(wireRow), rest: st.rest }));

  function paintRows(focus = null) {
    byTypeBtn.setAttribute('aria-pressed', String(st.byType));
    const kinds = liveRows(st.item).filter((x) => !(st.keep === 'command' && st.keepHq && isHqRow(x, types()))).length;
    byTypeBtn.disabled = kinds < 2 && !st.byType;
    byTypeBtn.title = byTypeBtn.disabled ? t('Birlikte tek tür var', 'The unit has a single type') : '';
    typeNamesRow.hidden = !st.byType || st.safe;
    rowsHost.hidden = st.byType;
    if (st.byType) { rowsHost.replaceChildren(); return; }
    const plan = planNow();
    const plans = plan && !plan.error ? plan.sizes : null;
    const f = (text, node, cls = '') => el(`label.zm-split-f${cls}`, {}, el('span.zm-split-f-label', {}, text), node);
    const set = (i, patch, full = false) => {
      st.rows[i] = { ...st.rows[i], ...patch };
      serverError = '';
      syncQuick();
      if (full) paintAll(); else paint();
    };
    const card = (r, i) => {
      const key = (k) => ({ row: String(i), col: k });
      const count = el('input.input', { type: 'number', min: '1', max: String(SPLIT_MAX), step: '1', inputmode: 'numeric', value: String(r.count), dataset: key('count') });
      count.addEventListener('input', () => set(i, { count: intOf(count) }));
      const pattern = el('input.input', { type: 'text', maxlength: '200', value: r.pattern, dataset: key('pattern') });
      pattern.addEventListener('input', () => set(i, { pattern: pattern.value, auto: false }));
      const mode = el('select.input', { dataset: key('mode') }, ...[['equal', t('Eşit pay', 'Equal share')], ['percent', t('Yüzde', 'Percent')], ['number', t('Sayı', 'Number')]]
        .map(([v, text]) => el('option', { value: v, selected: v === r.mode }, text)));
      mode.value = r.mode;
      mode.addEventListener('change', () => {
        const own = plans && plans[i] ? plans[i] : [];
        const size = own.length ? own[0] : 0;
        const value = mode.value === 'number' ? Math.max(1, size) : mode.value === 'percent' ? Math.max(0.01, Math.round((size / (T() || 1)) * 10000) / 100) : null;
        set(i, { mode: mode.value, value }, true);
        const back = rowsHost.querySelector(`[data-row="${i}"][data-col="mode"]`);
        if (back) back.focus();
      });
      const value = el('input.input', { type: 'number', min: r.mode === 'percent' ? '0.01' : '1', max: r.mode === 'percent' ? '100' : null, step: r.mode === 'percent' ? '0.01' : '1', inputmode: 'decimal', value: r.value === null ? '' : String(r.value), dataset: key('value') });
      value.addEventListener('input', () => set(i, { value: r.mode === 'percent' ? numOf(value) : intOf(value) }));
      const badge = el('select.input', { dataset: key('echelon') }, el('option', { value: '' }, t('Aynı', 'Same')), ...[...ECHELONS].reverse().map((e) => el('option', { value: e.key }, label(e))));
      badge.value = r.echelon;
      badge.addEventListener('change', () => {
        const next = { ...st.rows[i], echelon: badge.value };
        st.rows[i] = next.auto ? { ...next, pattern: defaultPattern(next.echelon, st.safe) } : next;
        paintAll();
        const back = rowsHost.querySelector(`[data-row="${i}"][data-col="echelon"]`);
        if (back) back.focus();
      });
      return el('div.zm-split-row', { role: 'listitem' },
        f(t('Adet', 'Count'), count, '.n'),
        f(t('Ad kalıbı', 'Name pattern'), pattern, '.p'),
        f(t('Nasıl', 'How'), mode),
        r.mode === 'equal' ? el('span.zm-split-f.zm-split-f-empty') : f(r.mode === 'percent' ? t('Her birine (%)', 'Each (%)') : t('Her birine (birim)', 'Each (troops)'), value),
        f(t('Rozet', 'Badge'), badge),
        el('output.zm-split-out', { dataset: { out: String(i) } }, rowResult(plans && plans[i], T())),
        el('div.zm-split-row-btns', {},
          el('button.btn.sm.zm-split-apart', {
            type: 'button', disabled: !(r.count >= 2) || st.rows.length >= SPLIT_ROWS_MAX,
            title: t('Bu satırdan bir parçayı ayrı satıra al; sayısını ayrıca yaz', 'Move one part of this row to its own row and give it its own number'),
            onclick: () => {
              const cur = planNow();
              st.rows = setApart(st.rows, i, cur && !cur.error ? cur.sizes : null);
              syncQuick();
              paintAll();
              const back = rowsHost.querySelector(`[data-row="${i + 1}"][data-col="value"]`);
              if (back) { back.focus(); if (back.select) back.select(); }
            },
          }, t('Birini ayır', 'Set one apart')),
          el('button.btn.sm.ghost.zm-split-del', {
            type: 'button', disabled: st.rows.length < 2, 'aria-label': t('{n}. satırı sil', 'Delete row {n}', { n: i + 1 }),
            onclick: () => {
              st.rows.splice(i, 1);
              syncQuick();
              paintAll();
              const back = rowsHost.querySelector(`[data-row="${Math.min(i, st.rows.length - 1)}"][data-col="count"]`);
              if (back) back.focus();
            },
          }, t('Sil', 'Delete'))));
    };
    rowsHost.replaceChildren(...st.rows.map(card), el('button.btn.sm.zm-split-add', {
      type: 'button', disabled: st.rows.length >= SPLIT_ROWS_MAX,
      onclick: () => {
        st.rows.push(withPatterns([newRow()], st.safe)[0]);
        serverError = '';
        syncQuick();
        paintAll();
        const back = rowsHost.querySelector(`[data-row="${st.rows.length - 1}"][data-col="count"]`);
        if (back) back.focus();
      },
    }, t('Satır ekle', 'Add row')));
    if (focus) { const back = rowsHost.querySelector(focus); if (back) back.focus(); }
  }

  // Satirlarin sonuc metni yerinde yenilenir (yazarken odak kaybolmasin)
  function paintResults() {
    const plan = planNow();
    const plans = plan && !plan.error ? plan.sizes : null;
    for (const out of rowsHost.querySelectorAll('[data-out]')) out.textContent = rowResult(plans && plans[Number(out.dataset.out)], T());
  }

  const radio = (name, value, cur, text, onPick, { disabled = false, why = '' } = {}) => {
    const input = el('input', { type: 'radio', name: `${uid}-${name}`, value, disabled, dataset: { [name]: value } });
    input.checked = cur === value;
    input.addEventListener('change', () => { if (input.checked) onPick(value); });
    return el('label.check', {}, input, el('span', {}, text, why ? el('small.muted', {}, ` ${why}`) : null));
  };

  // Kalan secimi yalniz kalan varken
  function paintRest() {
    const base = st.byType ? null : planSizes(T(), { rows: st.rows.map(wireRow), rest: 'main' });
    const left = base && !base.error ? base.rest : 0;
    restHost.hidden = !left;
    if (!left) return;
    const sig = `${left}|${st.rest}`;
    if (restHost.dataset.sig === sig) return;
    restHost.dataset.sig = sig;
    const pickRest = (v) => { st.rest = v; serverError = ''; paint(); };
    restHost.replaceChildren(el('legend', {}, t('Kalan {n} birim', 'The remaining {n} troops', { n: fmtNum(left) })),
      radio('rest', 'main', st.rest, t('Ana ikonda kalsın', 'Keep on the main icon'), pickRest),
      radio('rest', 'last', st.rest, t('Son parçaya eklensin', 'Add to the last part'), pickRest),
      radio('rest', 'extra', st.rest, t('Ayrı birlik olsun', 'Make a separate unit'), pickRest));
  }

  function paintMain() {
    const pickKeep = (v) => {
      st.keep = v;
      serverError = '';
      paintMain();
      paintRows();
      paint();
      const back = mainHost.querySelector(`[data-keep="${v}"]`);
      if (back) back.focus();
    };
    const noParty = !st.item.factionId;
    const { hq, all } = splitTotals(st.item, types(), false);
    const name = el('input.input', { type: 'text', maxlength: '200', value: st.mainTitle, dataset: { split: 'mainTitle' } });
    name.addEventListener('input', () => { st.mainTitle = name.value; paint(); });
    const level = el('select.input', { dataset: { split: 'level' } }, ...COMMAND_LEVELS.map((x) => el('option', { value: x.key }, label(x))));
    level.value = st.level;
    const levelText = el('input.input', { type: 'text', maxlength: String(LEVEL_TEXT_MAX), value: st.levelText, dataset: { split: 'levelText' }, 'aria-label': t('Özel seviye adı', 'Custom level name'), hidden: st.level !== 'custom' });
    level.addEventListener('change', () => { st.level = level.value; levelText.hidden = st.level !== 'custom'; paint(); });
    levelText.addEventListener('input', () => { st.levelText = levelText.value; paint(); });
    const keepHq = el('input', { type: 'checkbox', dataset: { split: 'keepHq' } });
    keepHq.checked = st.keepHq;
    keepHq.addEventListener('change', () => { st.keepHq = keepHq.checked; paintRows(); paint(); });
    const sub = st.keep === 'command' ? el('div.zm-split-sub', {},
      el('label.field', {}, el('span', {}, t('Ad (ikonun adı)', 'Name (the icon\'s name)')), name),
      el('label.field', {}, el('span', {}, t('Seviye', 'Level')), level), levelText,
      hq > 0 && hq < all ? el('label.check', {}, keepHq, el('span', {}, t('Karargâh birimleri komutanlıkta kalsın ({n})', 'Headquarters units stay with the command ({n})', { n: fmtNum(hq) }))) : null,
      reveal ? reveal.node : null) : null;
    mainHost.replaceChildren(el('legend', {}, t('Ana ikon', 'Main icon')),
      radio('keep', 'command', st.keep, t('Komutanlık olsun, parçalar ona bağlansın', 'Make it a command and attach the parts'), pickKeep,
        { disabled: noParty, why: noParty ? t('(Komutanlık için önce taraf seçin)', '(Pick a party before making a command)') : '' }),
      ...(sub ? [sub] : []),
      radio('keep', 'unit', st.keep, t('Kalanla birlik olarak kalsın', 'Keep it as a unit with the remainder'), pickKeep, { disabled: st.byType }),
      radio('keep', 'first', st.keep, t('İlk parça yerini alsın', 'Let the first part take its place'), pickKeep));
  }

  function paintDetail() {
    const host = detail.querySelector('.zm-split-table');
    if (!detail.open || !last || last.error) { host.replaceChildren(); return; }
    const tm = types();
    const cols = liveRows(st.item);
    const cells = (it) => cols.map((c) => {
      const x = (it.forces || []).find((y) => y.typeId === c.typeId);
      return el('td', {}, x && x.count ? fmtNum(x.count) : '');
    });
    const line = (name, it, n) => el('tr', {}, el('th', { scope: 'row' }, name), ...cells(it), el('td.sum', {}, fmtNum(n)));
    const mainLeft = sumOf(liveRows(last.main));
    host.replaceChildren(el('table', {},
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, t('Birlik', 'Unit')), ...cols.map((c) => el('th', { scope: 'col' }, unitTypeName(tm.get(c.typeId)))), el('th', { scope: 'col' }, t('Toplam', 'Total')))),
      el('tbody', {}, ...(st.keep !== 'first' ? [line(t('{name} (ana ikon)', '{name} (main icon)', { name: last.main.title || itemTitle(st.item) }), last.main, mainLeft)] : []),
        ...last.parts.map((p, i) => line(p.title, p, last.sizes[i])))));
  }

  const okButton = () => (box ? box.querySelector('.modal-foot .btn.primary') : null);

  function paint() {
    paintResults();
    paintRest();
    st.revealed = revealedSource();
    last = gone ? { error: { tr: 'Birlik silindi', en: 'The unit was deleted' } } : previewOf(st, types());
    const err = serverError || (last.error ? t(last.error.tr, last.error.en) : '');
    const ok = !last.error;
    for (const n of [sentence, groups, totals, detail]) n.hidden = !ok;
    error.textContent = err;
    error.hidden = !err;
    hqFix.hidden = !(last.error && st.keep === 'command' && st.keepHq && !previewOf({ ...st, keepHq: false }, types()).error);
    if (ok) {
      sentence.textContent = sentenceOf(st, last);
      groups.replaceChildren(...partGroups(last).slice(0, 12).map((g) => el('li', {}, g.n === 1
        ? `${g.from}: ${fmtNum(g.size)}` : t('{from} ... {to}: {n} x {size}', '{from} ... {to}: {n} x {size}', { from: g.from, to: g.to, n: g.n, size: fmtNum(g.size) }))));
      totals.textContent = totalLine(st, last, splitTotals(st.item, types(), false).all);
      paintDetail();
    }
    const warns = gone ? [] : [...(ok ? placeWarnings(last) : []), ...splitWarnings(st)];
    warnHost.hidden = !warns.length;
    warnHost.replaceChildren(...warns.map((w) => el('li', {}, w)));
    const b = okButton();
    if (b) b.disabled = !ok;
  }

  // "Kendi tarafina goster" acilacak bir sey varsa sunucunun bolecegi kaynak (ops-units splitUnit ile ayni secim)
  function revealedSource() {
    const open = reveal && typeof reveal.value === 'function' ? reveal.value() : undefined;
    const changes = open && typeof reveal.changes === 'function' ? reveal.changes() : [];
    return changes[0] && changes[0].next ? changes[0].next : null;
  }

  function paintAll() {
    paintRows();
    paintMain();
    paint();
  }

  // ---- veri arada degisirse
  function refresh() {
    const now = store.rawItem(st.item.id);
    const layer = now ? layerOf(now) : null;
    if (!now || !liveRows(now).length || (layer && layer.locked)) {
      if (gone) return;
      gone = true;
      say(now ? t('Birlik bu arada değişti, artık bölünemez.', 'The unit changed in the meantime and can no longer be split.') : t('Birlik bu arada silindi.', 'The unit was deleted in the meantime.'));
      paint();
      return;
    }
    const s = stampOf(now);
    // SPEC-v26 2.3: birlik ayni ama cevresi degismis olabilir; onizleme (konumlar ve uyarilar) yeniden hesaplanir
    if (s === stamp && !gone) { st.item = now; paint(); return; }
    gone = false;
    stamp = s;
    st.item = now;
    st.safe = openNames(store.raw, now);
    st.rows = withPatterns(st.rows, st.safe);
    if (!now.factionId && st.keep === 'command') st.keep = 'first';
    serverError = '';
    reveal = revealBlock([now.id], { onChange: () => paint() });
    paintHead();
    paintAll();
    say(t('Birlik bu arada değişti; önizleme yenilendi.', 'The unit changed in the meantime; the preview was refreshed.'));
  }

  async function submit(ctx) {
    if (!last || last.error || gone) return false;
    // SPEC-v26 2.3: sunucu ayni konumlari yazmazsa (cevre arada degisti) reddeder
    const payload = { ...splitRequest(st), expect: stamp, expectSpots: spotsStamp(last) };
    const open = st.keep === 'command' && reveal ? reveal.value() : undefined;
    if (open) payload.reveal = open;
    let r;
    try {
      r = await op('unit:split', payload);
    } catch (e) {
      serverError = errorMessage(e);
      paint();
      return false;
    }
    const ids = Array.isArray(r && r.ids) ? r.ids : [];
    if (st.keep === 'command') store.select({ kind: 'item', id: r.main });
    else store.selectMany(ids);
    const n = ids.length;
    const text = t('{n} birliğe bölündü. {mod}Z geri alır.', n === 1 ? 'Split into {n} unit. {mod}Z undoes it.' : 'Split into {n} units. {mod}Z undoes it.', { n, mod: modLabel() });
    toast(text, 'ok');
    store.emit('multi:announce', text);
    ctx.close(true);
    return true;
  }

  reveal = revealBlock([item0.id], { onChange: () => paint() });
  paintHead();
  paintPresets();
  paintAll();
  const off = store.on('change', (d) => { if (!d || !d.meta) refresh(); });
  try {
    const v = await modal({
      title: t('Birliği böl', 'Split unit'),
      body, wide: true, extraClass: 'zm-split-modal', outsideCloses: false,
      actions: [{ label: t('Vazgeç', 'Cancel'), value: false }, { label: t('Böl', 'Split'), kind: 'primary', onClick: submit, value: true }],
      onOpen: (ctx) => {
        box = ctx.box;
        ctx.afterWork = paint;
        const b = okButton();
        if (b) markWrite(b);
        paint();
      },
    });
    return v === true;
  } finally {
    off();
  }
}
