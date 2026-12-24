// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). "Birligi bol" penceresi (docs/SPEC-v25.md 3, 7.5; SPEC-v28 1:
// iki kat, kipler, "Ikiye bol" hizli yolu, haritada hayalet onizleme).
// Onizleme sunucuyla ayni islevden gelir (shared/units-split.js splitItem); istek plani ve damgayi (expect) tasir, sayilari tasimaz.
// Sayilar oyun puanidir. Saf islevler (satirlar, kaliplar, hazir boyutlar, uyarilar) Node testinde dogrudan sinanir.
import { store } from './store.js';
import { op } from './api.js';
import { el, errorMessage, modal, toast } from './ui.js';
import { itemTitle } from './render.js';
import { getMap, localeCompare } from './map.js';
import { markWrite } from './offline.js';
import { fmtNum, unitTypeName } from './unit-text.js';
import { modLabel } from './modkey.js';
import { countBox, numEcho, withEcho } from './num-echo.js';
import { inputText, parseCount, parseNumber } from './gov-model.js';
import { revealBlock } from './command-actions.js';
import { label, pick, t } from '/shared/i18n.js';
import { ECHELONS } from '/shared/schema.js';
import { canSeeEntity, effectiveVisibility, isAdmin } from '/shared/visibility.js';
import { haversineKm } from '/shared/strike.js';
import { COMMAND_LEVELS, LEVEL_TEXT_MAX, isCommand, levelOfEchelon, ownFactionsOf } from '/shared/command.js';
import { SPLIT_MAX, partPatterns, SPLIT_ROWS_MAX, SPLIT_TEXT, SPREAD_MAX_KM, SPREAD_MIN_KM, openNames, planSizes, splitItem, spotsStamp, unitStamp } from '/shared/units-split.js';
import { clearGhost, ghostSpots, showGhost } from './split-ghost.js';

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
  const [tr, en] = partPatterns(safe ? echelon : '');
  return t(tr, en);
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
  // SPEC-v48 A2: eski kaydin adi yalniz gorunuste iki dilli (store.js); parcalar onizlemedeki iki adla dogsun
  if (st.item.titleEn && st.item.titleEn !== st.item.title) body.titleEn = st.item.titleEn;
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
    if (last && last.size === r.sizes[i]) { last.to = pick(p, 'title'); last.n++; } else out.push({ from: pick(p, 'title'), to: pick(p, 'title'), n: 1, size: r.sizes[i] });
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

// 3.13 ve 3.14 uyarilari (engel degil). Doner: [{ key, text }]. SPEC-v28 1.1: "public" ve "viewers" yalniz bilgi (parcalar ana ikonun
// gorunurlugunu tasir); otekiler hizli yolu ("Ikiye bol") pencereye cevirir
export const INFO_NOTES = Object.freeze(['public', 'viewers']);
// Yerlesim notlarindan hizli yolu durduranlar: 'secret' (gizli ikonun yanina dusme) ve 'full' (bos yer bulunamadi, komsu
// ikonlarin yanina dusme; shared/units-split.js placeNotes). 'far' ve 'shifted' bilgi
export const PLACE_DIALOG_NOTES = Object.freeze(['secret', 'full']);
export function splitNotes(st, state = store.raw) {
  const { item } = st;
  const out = [];
  const push = (key, text) => { out.push({ key, text }); };
  const refs = refsTo(state, item.id);
  if (refs.reports) push('reports', t('{n} uygulanmamış rapor bu birliği içeriyor, artık uygulanamaz.', refs.reports === 1 ? '{n} unapplied report includes this unit and can no longer be applied.' : '{n} unapplied reports include this unit and can no longer be applied.', { n: refs.reports }));
  if (refs.prepared) push('prepared', t('{n} hazır güncelleme yalnız ana ikona bağlı kalır.', refs.prepared === 1 ? '{n} prepared update stays tied to the main icon only.' : '{n} prepared updates stay tied to the main icon only.', { n: refs.prepared }));
  if (refs.bulletins) push('bulletins', t('{n} bülten yalnız ana ikona bağlı kalır.', refs.bulletins === 1 ? '{n} bulletin stays tied to the main icon only.' : '{n} bulletins stay tied to the main icon only.', { n: refs.bulletins }));
  const tied = refs.linked + (Array.isArray(item.linked) ? item.linked.length : 0);
  if (tied) push('linked', t('{n} varlık bu ikonla birlikte yayınlanıyor; parçalar o kümeye girmez.', tied === 1 ? '{n} entity is published together with this icon; the parts do not join that set.' : '{n} entities are published together with this icon; the parts do not join that set.', { n: tied }));
  const layer = (state.layers || []).find((l) => l.id === item.layerId) || null;
  const viewers = viewersOf(state, item);
  if (effectiveVisibility(item, layer).mode === 'public') push('public', t('Birliği herkes görüyor; parçaları da herkes görür.', 'Everyone sees the unit; everyone sees the parts too.'));
  else if (viewers.length) push('viewers', t('Birliği gören {names} parçaları da görür.', viewers.length === 1 ? '{names} sees the unit and will see the parts too.' : '{names} see the unit and will see the parts too.', { names: listNames(viewers.map(nameOfProfile)) }));
  if (item.intel) {
    push('intel', t('Birlik istihbaratla açık: bir parça sonradan kesin sayıyla açılırsa aynı taraf kardeşlerinin sayısını da hesaplayabilir.',
      'The unit is revealed by intelligence: if one part is later shown with exact numbers, the same party can work out the numbers of its siblings.'));
  }
  const maker = item.createdBy ? (state.profiles || []).find((p) => p.id === item.createdBy && !isAdmin(p)) : null;
  if (maker) {
    push('maker', st.keep === 'command'
      ? t('Bu ikonu {name} oluşturdu; komutanlık olan ikonu ve parçaları o giriş silemez.', '{name} created this icon; that sign-in cannot delete a command icon or the parts.', { name: nameOfProfile(maker) })
      : t('Bu ikonu {name} oluşturdu; parçaları o giriş silemez.', '{name} created this icon; that sign-in cannot delete the parts.', { name: nameOfProfile(maker) }));
  }
  const strangers = viewers.filter((p) => !item.factionId || !ownFactionsOf(state, p).has(item.factionId)).length;
  const plain = defaultPattern('', false);
  const named = st.byType ? st.typeNames : st.rows.some((r) => (r.echelon && r.echelon !== 'none') || r.pattern.trim() !== plain);
  if (!st.safe && strangers && named) {
    push('names', t('{n} giriş bu adları ve rozetleri görecek.', viewers.length === 1 ? '{n} sign-in will see these names and badges.' : '{n} sign-ins will see these names and badges.', { n: viewers.length }));
  }
  return out;
}
export const splitWarnings = (st, state = store.raw) => splitNotes(st, state).map((x) => x.text);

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

// ---------------------------------------------------------------- SPEC-v28: kipler, hatirlanan secimler, onizleme metinleri

// 1.2: "Nasil bolunsun?" kipleri. Tek gercek kaynak satir tablosudur; Esit, Hazir boy ve Ture gore tabloyu doldurur
export const DIALOG_MODES = Object.freeze(['equal', 'preset', 'bytype', 'custom']);
const PREFS_KEY = 'zorby.splitPrefs';
// 0.2: ikinci kattaki acilir bolumler
export const SPLIT_SECTIONS = Object.freeze(['command', 'rest', 'names', 'place', 'sizes', 'detail']);

// Kip (Ozel plan haric), ana ikon secimi, acilir bolumlerin hali ve ilk kullanim ipucu. Depo kapaliysa varsayilanlar
export function loadPrefs(storage = globalThis.localStorage) {
  const out = { mode: 'equal', keep: '', open: {}, tipSeen: false };
  try {
    const raw = JSON.parse(storage.getItem(PREFS_KEY) || '{}') || {};
    if (['equal', 'preset', 'bytype'].includes(raw.mode)) out.mode = raw.mode;
    if (['command', 'unit', 'first'].includes(raw.keep)) out.keep = raw.keep;
    if (raw.open && typeof raw.open === 'object') for (const k of SPLIT_SECTIONS) if (typeof raw.open[k] === 'boolean') out.open[k] = raw.open[k];
    out.tipSeen = raw.tipSeen === true;
  } catch { /* depo kapali ya da bozuk kayit */ }
  return out;
}

export function savePrefs(patch, storage = globalThis.localStorage) {
  try {
    const cur = loadPrefs(storage);
    const next = { ...cur, ...patch, open: { ...cur.open, ...((patch && patch.open) || {}) } };
    if (next.mode === 'custom') next.mode = cur.mode;
    storage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch { /* depo kapali */ }
}

// 1.2.3: ana ikonun varsayilani bugunku kural; masanin son secimi gecerliyse o
export function defaultKeep(item, byType = false, pref = '') {
  const party = !!(item && item.factionId);
  if (pref === 'command' && party) return 'command';
  if (pref === 'unit' && !byType) return 'unit';
  if (pref === 'first') return 'first';
  return party ? 'command' : 'first';
}

// 1.2.4: "Haritada: 1 komutanlik + 10 birlik"
export function mapLine(keep, r) {
  const n = r.parts.length;
  if (keep === 'command') return t('Haritada: 1 komutanlık + {n} birlik', n === 1 ? 'On the map: 1 command + {n} unit' : 'On the map: 1 command + {n} units', { n });
  const m = keep === 'unit' ? n + 1 : n;
  return t('Haritada: {n} birlik', m === 1 ? 'On the map: {n} unit' : 'On the map: {n} units', { n: m });
}

// 1.2.5: birincil dugmenin etiketi
export const primaryLabel = (n) => (n >= 1 ? t('{n} birliğe böl', n === 1 ? 'Split into {n} unit' : 'Split into {n} units', { n }) : t('Böl', 'Split'));

// 1.2.4: oranli serit. Art arda ayni boydaki parcalar tek dilim; ana ikonda kalan ayri dilim
export function stripSlices(r, all, keep) {
  const out = partGroups(r).map((g) => ({ n: g.n, size: g.size, total: g.n * g.size, rest: false }));
  const parts = r.sizes.reduce((n, x) => n + x, 0);
  const left = keep === 'first' ? 0 : all - parts;
  if (left > 0) out.push({ n: 0, size: left, total: left, rest: true });
  return out;
}

// 1.3: kalan birim ozeti (birinci katta)
export function restLine(left, rest) {
  const n = fmtNum(left);
  if (rest === 'last') return t('Kalan {n} birim son parçaya eklenir', 'The remaining {n} troops go to the last part', { n });
  if (rest === 'extra') return t('Kalan {n} birim ayrı birlik olur', 'The remaining {n} troops become a separate unit', { n });
  return t('Kalan {n} birim ana ikonda kalır', 'The remaining {n} troops stay on the main icon', { n });
}

// 1.1: "Ikiye bol" hizli yolu. Doner: { why } (yapilamaz, nedeni), { dialog: true, st } (uyari var: pencere acilir) ya da { st, r }
// whyOnly (gecis 2, N2): yalniz neden. Denetci ve sag tik her cizimde sorar; yerlesim (butun ikonlarin taranmasi) ve notlar
// hesaplanmaz: splitItem'in hatalari yerlesimden once ve ondan bagimsiz verilir
export function halfPlan(item, state = store.raw, { admin = true, map = null, whyOnly = false } = {}) {
  if (!admin) return { why: t('Yalnız Kriz Masası bölebilir', 'Only the Crisis Staff can split') };
  if (!item || item.type !== 'marker' || !liveRows(item).length) return { why: t(SPLIT_TEXT.noUnits.tr, SPLIT_TEXT.noUnits.en) };
  const layer = (state.layers || []).find((l) => l.id === item.layerId) || null;
  if (layer && layer.locked) return { why: t('Katman kilitli', 'The layer is locked') };
  const safe = openNames(state, item);
  const st = {
    item, safe, rows: withPatterns([newRow({ count: 2 })], safe), byType: false, typeNames: false, rest: 'main', keep: 'first',
    keepHq: false, level: 'custom', levelText: '', mainTitle: '', spreadKm: suggestSpread(map),
  };
  const types = new Map((state.unitTypes || []).map((u) => [u.id, u]));
  const r = previewOf(st, types, whyOnly ? { ...state, items: [] } : state);
  if (r.error) return { why: t(r.error.tr, r.error.en) };
  if (whyOnly) return { why: '' };
  if (splitNotes(st, state).some((x) => !INFO_NOTES.includes(x.key))) return { dialog: true, st };
  // kapanis (B4): parca gizli bir ikonun yanina ya da bos yer bulunamayan yere dusuyorsa masa notu pencerede okur
  if (Array.isArray(r.notes) && r.notes.some((x) => PLACE_DIALOG_NOTES.includes(x.key))) return { dialog: true, st };
  return { st, r };
}

// 1.8: bildirimde "Geri al" (bugunku geri alma yolu, ayni islem)
export function undoToast(text) {
  return toast(text, 'ok', undefined, {
    action: { label: t('Geri al', 'Undo'), onClick: () => import('./undo.js').then((m) => m.runHistory('undo')).catch((e) => console.error('[geri al]', e)) },
  });
}

// ---------------------------------------------------------------- pencere

const numOf = (node) => Number(String(node.value).trim().replace(',', '.'));
const intOf = (node) => { const n = parseCount(node.value); return Number.isSafeInteger(n) ? n : NaN; };
let seq = 0;
let opened = false; // ayni anda tek bolme penceresi
let halving = false;

const layerOf = (item) => store.rawLayer(item.layerId);
const stampOf = (item) => unitStamp(item, layerOf(item));

function initialState(item) {
  const types = typesMap();
  const sizes = loadSizes();
  const { all, hq } = splitTotals(item, types, false);
  const safe = openNames(store.raw, item);
  const level = suggestLevel(item, all, sizes);
  return {
    item, safe, rows: withPatterns([newRow({ count: 2 })], safe), byType: false, typeNames: false, rest: 'main', keep: defaultKeep(item),
    keepHq: hq > 0 && hq < all, level, levelText: isCommand(item) && item.command.levelText ? item.command.levelText : '', mainTitle: itemTitle(item),
    spreadKm: suggestSpread(getMap()), mode: 'equal', chip: null, quickError: null, names: { pattern: null, echelon: null },
  };
}

// 1.1: secili tek birligi ikiye boler (sag tik, denetci dugmesi, Shift+D). Doner: Promise<bool> bolundu mu
export async function splitInHalf(id) {
  if (opened || halving || !store.isAdmin() || store.isViewingAs()) return false;
  const item = store.rawItem(id);
  const plan = halfPlan(item, store.raw, { map: getMap() });
  if (plan.why) { toast(plan.why, 'warn'); return false; }
  if (plan.dialog) return openSplitDialog(id, { mode: 'equal', count: 2, keep: 'first' });
  const payload = { ...splitRequest(plan.st), expect: stampOf(item), expectSpots: spotsStamp(plan.r) };
  halving = true;
  let r;
  try {
    r = await op('unit:split', payload);
  } catch (e) {
    toast(errorMessage(e), 'error', 6000);
    return false;
  } finally {
    halving = false;
  }
  const ids = Array.isArray(r && r.ids) ? r.ids : [];
  store.selectMany(ids);
  announceSplit(ids.length);
  return true;
}

function announceSplit(n) {
  const text = t('{n} birliğe bölündü. {mod}Z geri alır.', n === 1 ? 'Split into {n} unit. {mod}Z undoes it.' : 'Split into {n} units. {mod}Z undoes it.', { n, mod: modLabel() });
  undoToast(text);
  store.emit('multi:announce', text);
}

// start: { mode, count, keep } ilk hal (hizli yol uyari yuzunden pencereye dondu). Doner: Promise<bool> bolundu mu
export async function openSplitDialog(id, start = null) {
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
  try { return await runDialog(item, start); } finally { opened = false; clearGhost(); }
}

// Segmentli secim (1.2, 1.5): ayni adli radyolar; Tab gruba girer, oklar secer. Nedeni olan secenek sonuk ve nedeni yazili
function segment(uid, name, opts, cur, onPick, label) {
  const group = el('div.zm-seg', { role: 'radiogroup', 'aria-label': label });
  for (const o of opts) {
    const input = el(`input${o.cls ? `.${o.cls}` : ''}`, { type: 'radio', name: `${uid}-${name}`, value: o.value, disabled: !!o.why, dataset: { [o.data]: o.value } });
    input.checked = cur === o.value;
    input.addEventListener('change', () => { if (input.checked) onPick(o.value); });
    group.append(el('label.zm-seg-opt', { title: o.why || undefined }, input, el('span', {}, o.text)));
  }
  return group;
}

async function runDialog(item0, start) {
  const uid = `split${++seq}`;
  const prefs = loadPrefs();
  const st = initialState(item0);
  st.restAuto = true; // kapanis (Y2): kalan secimi masa secene kadar kendiliginden (autoRest)
  let stamp = stampOf(item0);
  let sizes = loadSizes();
  let last = null; // son onizleme
  let gone = false;
  let serverError = '';
  let reveal = null;
  let box = null;
  let warnOpen = false;
  let ghostKey = '';
  const types = () => typesMap();
  const T = () => splitTotals(st.item, types(), st.keep === 'command' && st.keepHq).T;
  const kindsWith = (keep) => liveRows(st.item).filter((x) => !(keep === 'command' && st.keepHq && isHqRow(x, types()))).length;
  const kinds = () => kindsWith(st.keep);
  // gecis 2 (N1): Ture gore kipinde "Birlik olarak kalsin" olmaz; kipin kullanacagi ana ikon ve onunla kalan tur sayisi
  const bytypeKeep = () => (st.keep === 'unit' ? defaultKeep(st.item, true, '') : st.keep);
  const bytypeKinds = () => kindsWith(bytypeKeep());

  // ---- ilk hal: hizli yoldan gelen ya da hatirlanan kip ve ana ikon
  st.mode = start && DIALOG_MODES.includes(start.mode) ? start.mode : prefs.mode;
  if (st.mode === 'bytype' && kinds() < 2) st.mode = 'equal';
  st.byType = st.mode === 'bytype';
  const wantKeep = start && start.keep ? start.keep : prefs.keep;
  st.keep = defaultKeep(st.item, st.byType, wantKeep);

  // ---- sabit dugumler
  const head = el('div.zm-split-head');
  const note = el('p.zm-split-note', { role: 'status', hidden: true });
  const rowsHost = el('div.zm-split-rows', { role: 'list' });
  const restHost = el('fieldset.zm-split-rest');
  const mainHost = el('fieldset.zm-split-main');
  const warnHost = el('ul.zm-split-warn');
  const warnHead = el('p.zm-split-warnhead');
  const sentence = el('p.zm-split-sentence');
  const groups = el('ul.zm-split-groups');
  const totals = el('p.zm-split-total');
  const mapText = el('p.zm-split-mapline');
  const strip = el('div.zm-split-strip', { 'aria-hidden': 'true' });
  const restSum = el('p.zm-split-restsum', { hidden: true });
  const error = el('p.zm-split-error', { role: 'alert', hidden: true, id: `${uid}-error` });
  const hqFix = el('button.btn.sm.zm-split-hqfix', {
    type: 'button', hidden: true,
    onclick: () => { st.keepHq = false; paintAll(); },
  }, t('Karargâh birimlerini de dağıt', 'Distribute headquarters units too'));
  // gecis 2 (K1): "Parcalardan biri olsun"da kalan birim ana ikonda kalamaz; tek tikla kalan secimi (1.3): son parcaya, tek
  // parcada (son parca ana ikonun kendisi olurdu) ayri birlik
  let restFixTo = '';
  const restFix = el('button.btn.sm.zm-split-restfix', {
    type: 'button', hidden: true,
    onclick: () => { if (!restFixTo) return; st.rest = restFixTo; st.restAuto = false; serverError = ''; paintAll(); const back = okButton(); if (back && !back.disabled) back.focus(); },
  });

  // ---- ikinci kat (1.3): adi ne actigini soyleyen ayri bolumler; son halleri hatirlanir
  const section = (key, title, cls = '') => {
    const d = el(`details.zm-split-sec${cls}`, { dataset: { sec: key } }, el('summary', {}, title));
    d.open = prefs.open[key] === true;
    d.addEventListener('toggle', () => { savePrefs({ open: { [key]: !!d.open } }); if (key === 'detail') paintDetail(); });
    return d;
  };
  const secCommand = section('command', t('Komutanlık ayarları', 'Command settings'));
  const secRest = section('rest', t('Kalan birimler', 'Remaining troops'));
  const secNames = section('names', t('Parça adları ve rozet', 'Part names and badge'));
  const secPlace = section('place', t('Yerleşim', 'Placement'));
  const secSizes = section('sizes', t('Hazır boyları düzenle', 'Edit preset sizes'), '.zm-split-sizes');
  const detail = section('detail', t('Parça x tür tablosu', 'Part x type table'), '.zm-split-detail');
  const commandHost = el('div.zm-split-sub');
  secCommand.append(commandHost);
  secRest.append(restHost);
  detail.append(el('div.zm-split-table'));
  const openSection = (d, sel) => {
    d.open = true;
    savePrefs({ open: { [d.dataset.sec]: true } });
    const n = d.querySelector(sel);
    if (n) { n.focus(); if (n.scrollIntoView) n.scrollIntoView({ block: 'nearest' }); }
  };
  const change = (d, sel) => el('button.btn.sm.ghost.zm-split-change', { type: 'button', onclick: () => openSection(d, sel) }, t('Değiştir', 'Change'));

  // ---- 1.2.2 kipler
  const eqCount = countBox('input.input.zm-split-num', { min: '2', max: String(SPLIT_MAX), value: String(start && start.count >= 2 ? start.count : 2), dataset: { split: 'eq' }, 'aria-label': t('Kaç parça?', 'How many parts?') });
  const perCount = countBox('input.input.zm-split-num', { min: '1', value: String(firstPerPart(T(), sizes)), dataset: { split: 'per' }, 'aria-label': t('Parça başına', 'Per part') });
  const perEcho = numEcho(perCount);
  // gecis 2-3: tablo elle degisince hizli alanlar tablodan
  // skip: masanin o an yazdigi kutu (yazdigi deger ezilmez)
  const syncQuick = (skip = null) => {
    const v = quickValues(st.rows, T());
    // gecis 2 (K1): Esit kip en az 2 parca ister; 1 parcalik tablo (Hazir boy, Ozel plan) kutuyu 1'e cekip hata dogurmaz
    if (skip !== eqCount && v.eq >= 2) eqCount.value = String(v.eq);
    if (skip !== perCount) { if (v.per === null) perCount.value = ''; else if (v.per >= 1) perCount.value = String(v.per); }
    // kapanis (Y1): izleme kutuyu yonganin boyundan uzaklastirdiysa yonga secimi kalkar (1.2: kutuya yazmak yongayi kaldirir)
    if (!chipNow()) st.chip = null;
  };
  // Basili yonga: secilmis ve kutu hala onun boyunda (hazir boylar duzenlenince ya da kutu izleyince bozulur)
  const chipNow = () => (st.chip && sizes[st.chip] === intOf(perCount) ? st.chip : null);
  const fieldErr = el('p.zm-split-ferr', { hidden: true });
  // Sayi kutusu: Shift ile oklar 10'ar (1.5); yazdikca plan (envanter 1.4 tuzagi kalkar)
  const stepper = (input, onChange) => {
    input.addEventListener('input', onChange);
    input.addEventListener('keydown', (e) => {
      if (!e.shiftKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      bump(input, e.key === 'ArrowUp' ? 10 : -10, onChange);
    });
  };
  const bump = (input, by, onChange) => {
    const n = Number.isSafeInteger(intOf(input)) ? intOf(input) : 0;
    const lo = Number(input.getAttribute('min')) || 1;
    const hi = input.getAttribute('max') ? Number(input.getAttribute('max')) : Infinity;
    input.value = String(Math.min(hi, Math.max(lo, n + by)));
    onChange();
  };
  const onEq = () => { st.mode = 'equal'; serverError = ''; applyMode(); paintAll(); };
  const onPer = () => { st.mode = 'preset'; st.chip = null; serverError = ''; applyMode(); paintAll(); };
  stepper(eqCount, onEq);
  stepper(perCount, onPer);
  const stepBtn = (input, by, onChange, text, aria) => el('button.btn.sm.zm-split-step', {
    type: 'button', 'aria-label': aria, title: t('Shift ile 10', 'Shift for 10'),
    onclick: (e) => { bump(input, (e && e.shiftKey ? 10 : 1) * by, onChange); input.focus(); },
  }, text);
  const chipsHost = el('div.zm-split-presets', { role: 'group', 'aria-label': t('Hazır boylar', 'Preset sizes') });
  const typeNames = el('input', { type: 'checkbox', checked: st.typeNames, dataset: { split: 'typeNames' }, onchange: () => { st.typeNames = typeNames.checked; paint(); } });
  const typeNamesRow = el('label.check', { hidden: true }, typeNames, el('span', {}, t('Parçalara tür adı yazılsın', 'Name the parts after their type')));
  const typeList = el('ul.zm-split-typelist');
  const paneEqual = el('div.zm-split-pane', { dataset: { pane: 'equal' } },
    el('label.zm-split-qlabel', {}, el('span', {}, t('Kaç parça?', 'How many parts?')),
      el('span.zm-split-stepper', {}, stepBtn(eqCount, -1, onEq, '-', t('Bir azalt', 'One less')), eqCount, stepBtn(eqCount, 1, onEq, '+', t('Bir artır', 'One more')))));
  // gecis 2: sonuk dugmenin ipucu her tarayicida cikmaz; neden ekranda da yazili
  const presetWhy = el('p.zm-split-presetwhy.muted', { hidden: true }, t('Sönük boylar birlikten büyük.', 'Greyed-out sizes are larger than the unit.'));
  const panePreset = el('div.zm-split-pane', { dataset: { pane: 'preset' } }, chipsHost, presetWhy,
    el('label.zm-split-qlabel', {}, el('span', {}, t('Parça başına', 'Per part')), perCount, el('span.muted', {}, t('birim', 'troops')), perEcho));
  const paneType = el('div.zm-split-pane', { dataset: { pane: 'bytype' } }, el('p.muted', {}, t('Her tür ayrı birlik olur.', 'Each type becomes its own unit.')), typeList, typeNamesRow);
  // gecis 2 (K4, SPEC 0.3): Ozel planda belirtecler ve "Esit pay" aciklamali; ad kutulari bu aciklamaya bagli
  const rowHint = el('p.zm-split-rowhint.muted', { id: `${uid}-rowhint` },
    t('Parça adlarında {n} sıra numarası, {ad} birliğin adı. "Eşit pay": Sayı ve Yüzde satırlarından kalan birimler bu satırlara eşit paylaşılır.',
      'In part names {n} is the number, {name} is the unit\'s name. "Equal share": the troops left after the Number and Percent rows are shared equally among these rows.'));
  const paneCustom = el('div.zm-split-pane', { dataset: { pane: 'custom' } }, rowHint, rowsHost);
  const modeHost = el('div.zm-split-modes');
  const modeWhy = el('p.zm-split-why.muted', { hidden: true });
  const quickHost = el('section.zm-split-quick', { 'aria-label': t('Nasıl bölünsün?', 'How to split?') },
    el('h4.zm-split-q', {}, t('Nasıl bölünsün?', 'How to split?')), modeHost, modeWhy, paneEqual, panePreset, paneType, paneCustom, fieldErr);

  // ---- 1.6 ilk kullanim ipucu
  const tip = prefs.tipSeen ? null : el('p.zm-split-tip', {},
    el('span', {}, t('Önce nasıl bölüneceğini seçin; ayrıntılar aşağıda, "Daha fazla ayar"da.', 'First choose how to split; details are below, in "More settings".')),
    el('button.btn.sm.ghost', { type: 'button', onclick: () => { savePrefs({ tipSeen: true }); if (tip) tip.remove(); focusFirst(); } }, t('Anladım', 'Got it')));

  // ---- aralik
  const spread = el('input.input.zm-split-num', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: inputText(st.spreadKm), dataset: { split: 'spread' } });
  spread.addEventListener('input', () => { const n = parseNumber(spread.value) ?? NaN; st.spreadKm = n; serverError = ''; paint(); });
  secPlace.append(el('div.zm-split-spread', {},
    el('label.field.inline', {}, el('span', {}, t('Parçalar arası uzaklık (km)', 'Distance between parts (km)')), spread),
    el('small.muted', {}, t('Parçalar var olan ikonlardan ve birbirinden en az bu kadar uzağa konur. Deniz ve kara denetlenmez.',
      'Parts are placed at least this far from existing icons and from each other. Sea and land are not checked.'))));

  // ---- parca adlari ve rozet (basit kiplerde; Ozel planda satirda)
  const namePattern = el('input.input', { type: 'text', maxlength: '200', dataset: { split: 'pattern' } });
  namePattern.addEventListener('input', () => { st.names.pattern = namePattern.value; serverError = ''; applyMode(); paintRows(); paint(); });
  const nameBadge = el('select.input', { dataset: { split: 'echelon' } }, el('option', { value: '' }, t('Aynı', 'Same')), ...[...ECHELONS].reverse().map((e) => el('option', { value: e.key }, label(e))));
  nameBadge.addEventListener('change', () => { st.names.echelon = nameBadge.value; serverError = ''; applyMode(); paintAll(); });
  const nameSample = el('small.muted.zm-split-sample');
  secNames.append(el('div.zm-split-names', {},
    el('label.field', {}, el('span', {}, t('Parça adları', 'Part names')), namePattern),
    el('small.muted', {}, t('{n} sıra numarası, {ad} birliğin adı', '{n} is the number, {name} is the unit\'s name')), nameSample,
    el('label.field', {}, el('span', {}, t('Rozet (boy işareti)', 'Badge (size mark)')), nameBadge)));

  // ---- hazir boylari duzenle
  // kapanis (K3): yonga boyu degisince basili yonga kalkabilir; Hazir boy kipinde plan (ad kalibi ve rozet) yeniden kurulur
  const replan = () => { if (st.mode === 'preset') { serverError = ''; applyMode(false); paintAll(); } else paintChips(); };
  const sizeInputs = SIZE_KEYS.map((k) => {
    const input = countBox('input.input.zm-split-num', { min: '1', max: '10000000', value: String(sizes[k]), dataset: { size: k } });
    input.addEventListener('change', () => {
      const n = intOf(input);
      if (!(n >= 1 && n <= 10000000)) { input.value = String(sizes[k]); return; }
      sizes = { ...sizes, [k]: n };
      saveSizes(sizes);
      replan();
    });
    return el('label.field.inline', {}, el('span', {}, echelonLabel(k)), withEcho(input));
  });
  secSizes.append(el('div.zm-split-sizes-grid', {}, ...sizeInputs),
    el('button.btn.sm', {
      type: 'button',
      onclick: () => {
        sizes = { ...SIZE_DEFAULTS };
        saveSizes(sizes);
        for (const k of SIZE_KEYS) { const n = secSizes.querySelector(`[data-size="${k}"]`); if (n) n.value = String(sizes[k]); }
        replan();
      },
    }, t('Varsayılana dön', 'Reset to defaults')));

  const cmdSum = el('p.zm-split-cmdsum', { hidden: true });
  const keepWhy = el('p.zm-split-keepwhy');
  const preview = el('section.zm-split-preview', { 'aria-label': t('Önizleme', 'Preview') },
    strip,
    el('div.zm-split-live', { 'aria-live': 'polite' }, mapText, sentence, totals),
    restSum, groups,
    el('div.zm-split-warnbox', {}, warnHead, warnHost),
    error, hqFix, restFix);
  const first = el('div.zm-split-first', {}, head, note, tip, quickHost, mainHost, preview);
  const more = el('div.zm-split-more', {}, el('h4.zm-split-q', {}, t('Daha fazla ayar', 'More settings')), secCommand, secRest, secNames, secPlace, secSizes, detail);
  const body = el('div.zm-split', {}, first, more);

  function say(text) { note.textContent = text; note.hidden = !text; }
  // 1.5: ilk alan (kipin sayi kutusu ya da secili kip), deger secili. Gecis 2: "Anladim" sonrasi da (odak body'ye dusmez)
  function focusFirst() {
    const target = st.mode === 'preset' ? perCount : st.mode === 'equal' ? eqCount : modeHost.querySelector('input:checked');
    if (!target || !box || !box.contains(target)) return;
    target.focus();
    if (target.select && target.tagName === 'INPUT' && target.type === 'text') target.select();
  }

  // ---- kip ve tablo
  // Basit kiplerde masanin ad ve rozet secimi uygulanir (elle yazilmadiysa kalip rozeti izler)
  const simpleRows = (rows) => withPatterns(rows.map((r) => ({
    ...r,
    ...(st.names.echelon !== null ? { echelon: st.names.echelon } : {}),
    ...(st.names.pattern !== null ? { pattern: st.names.pattern, auto: false } : {}),
  })), st.safe);
  const fail = (tr, en) => { st.quickError = { tr, en }; };
  // sync: oteki hizli kutu tablodan izler (gecis 2); acilista izlemez, "Parca basina" hazir boy onerisinde kalir
  function applyMode(sync = true) {
    st.quickError = null;
    st.byType = st.mode === 'bytype';
    if (st.mode === 'equal') {
      const n = intOf(eqCount);
      if (!(n >= 1)) return fail('Parça sayısını yazın', 'Type the number of parts');
      if (n < 2) return fail('En az 2 parça olmalı', 'There must be at least 2 parts');
      st.rows = simpleRows([newRow({ count: n })]);
      if (sync) syncQuick(eqCount);
    } else if (st.mode === 'preset') {
      const n = intOf(perCount);
      if (!(n >= 1)) return fail('Parça başına birim sayısını yazın.', 'Type the number of troops per part.');
      const rows = perPartRows(T(), n, chipNow() && st.safe ? chipNow() : '');
      if (!rows) return fail('Parça başına sayı toplamdan büyük olamaz.', 'The number per part cannot exceed the total.');
      st.rows = simpleRows(rows);
      if (sync) syncQuick(perCount);
    }
    return undefined;
  }
  const toCustom = () => { if (st.mode !== 'custom') { st.mode = 'custom'; st.quickError = null; st.byType = false; paintModes(); } };
  function setMode(m) {
    if (m === st.mode) return;
    // gecis 2 (N1): sonuk Ture gore secilemez (klavye ya da eski tarayici yolu); ana ikon secimi degismez
    if (m === 'bytype' && bytypeKinds() < 2) { paintModes(); return; }
    st.mode = m;
    serverError = '';
    savePrefs({ mode: m });
    if (m === 'bytype' && st.keep === 'unit') st.keep = bytypeKeep();
    // gecis 2 (K1): Esit kipe donerken kutu gecersizse (1, bos) varsayilan 2; masanin bu kipte yazdigi deger yerinde kalir
    if (m === 'equal' && !(intOf(eqCount) >= 2)) eqCount.value = '2';
    if (m === 'custom') { st.byType = false; st.quickError = null; } else applyMode();
    paintAll();
  }

  function paintModes() {
    const bytypeWhy = bytypeKinds() < 2 ? t('Birlikte tek tür var', 'The unit has a single type') : '';
    if (st.mode === 'bytype' && bytypeWhy) { st.mode = 'equal'; applyMode(); }
    const had = modeHost.contains(document.activeElement) ? document.activeElement.value : null;
    modeHost.replaceChildren(segment(uid, 'mode', [
      { value: 'equal', data: 'splitMode', text: t('Eşit parçalar', 'Equal parts') },
      { value: 'preset', data: 'splitMode', text: t('Hazır boy', 'Preset size') },
      { value: 'bytype', data: 'splitMode', text: t('Türe göre', 'By type'), why: bytypeWhy, cls: 'zm-split-bytype' },
      { value: 'custom', data: 'splitMode', text: t('Özel plan', 'Custom plan') },
    ], st.mode, setMode, t('Nasıl bölünsün?', 'How to split?')));
    if (had) { const back = modeHost.querySelector(`[data-split-mode="${had}"]`); if (back) back.focus(); }
    modeWhy.textContent = bytypeWhy ? t('Türe göre: {why}', 'By type: {why}', { why: bytypeWhy }) : '';
    modeWhy.hidden = !bytypeWhy;
    for (const p of [paneEqual, panePreset, paneType, paneCustom]) p.hidden = p.dataset.pane !== st.mode;
    typeNamesRow.hidden = !st.byType || st.safe;
    const tm = types();
    typeList.replaceChildren(...liveRows(st.item).filter((x) => !(st.keep === 'command' && st.keepHq && isHqRow(x, tm)))
      .map((x) => el('li', {}, t('{type} {n} → 1 birlik', '{type} {n} → 1 unit', { type: unitTypeName(tm.get(x.typeId)), n: fmtNum(x.count) }))));
    secNames.hidden = st.mode === 'custom' || st.mode === 'bytype';
    paintChips();
  }

  function paintChips() {
    const total = T();
    presetWhy.hidden = !SIZE_KEYS.some((k) => sizes[k] > total);
    // kapanis (K-4): dugmeler bir kez kurulur, sonra yerinde guncellenir. Hazir boy kutusundan cikinca gelen change dugmeleri
    // yeniden kurarsa farenin bastigi dugme degisir ve ilk tiklama bosa gider
    if (chipsHost.children.length !== SIZE_KEYS.length) {
      chipsHost.replaceChildren(...SIZE_KEYS.map((k) => el('button.btn.sm.zm-split-preset', {
        type: 'button', dataset: { preset: k },
        onclick: () => {
          perCount.value = String(sizes[k]);
          st.mode = 'preset';
          st.chip = k;
          serverError = '';
          savePrefs({ mode: 'preset' });
          applyMode();
          paintAll();
          const back = chipsHost.querySelector(`[data-preset="${k}"]`);
          if (back) back.focus();
        },
      })));
    }
    for (const b of chipsHost.children) {
      const k = b.dataset.preset;
      const big = sizes[k] > total;
      b.disabled = big;
      b.setAttribute('aria-pressed', String(!big && st.mode === 'preset' && chipNow() === k));
      b.title = big ? t('Birlik bu boydan küçük.', 'The unit is smaller than this size.') : t('Parça başına {n} birim', '{n} troops per part', { n: fmtNum(sizes[k]) });
      b.textContent = `${echelonLabel(k)} ${fmtNum(sizes[k])}`;
    }
  }

  const planNow = () => (st.byType ? null : planSizes(T(), { rows: st.rows.map(wireRow), rest: st.rest }));

  function paintRows(focus = null) {
    if (st.byType) { rowsHost.replaceChildren(); return; }
    const plan = planNow();
    const plans = plan && !plan.error ? plan.sizes : null;
    const f = (text, node, cls = '') => el(`label.zm-split-f${cls}`, {}, el('span.zm-split-f-label', {}, text), node);
    const set = (i, patch, full = false) => {
      st.rows[i] = { ...st.rows[i], ...patch };
      serverError = '';
      toCustom();
      syncQuick();
      if (full) paintAll(); else paint();
    };
    const card = (r, i) => {
      const key = (k) => ({ row: String(i), col: k });
      const count = countBox('input.input', { min: '1', max: String(SPLIT_MAX), value: String(Number.isFinite(r.count) ? r.count : ''), dataset: key('count') });
      count.addEventListener('input', () => set(i, { count: intOf(count) }));
      const pattern = el('input.input', { type: 'text', maxlength: '200', value: r.pattern, dataset: key('pattern'), 'aria-describedby': rowHint.id });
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
      const first = { value: r.value === null ? '' : String(r.value), dataset: key('value') };
      const value = r.mode === 'percent' ? el('input.input', { type: 'number', min: '0.01', max: '100', step: '0.01', inputmode: 'decimal', ...first }) : countBox('input.input', { min: '1', ...first });
      value.addEventListener('input', () => set(i, { value: r.mode === 'percent' ? numOf(value) : intOf(value) }));
      const badge = el('select.input', { dataset: key('echelon') }, el('option', { value: '' }, t('Aynı', 'Same')), ...[...ECHELONS].reverse().map((e) => el('option', { value: e.key }, label(e))));
      badge.value = r.echelon;
      badge.addEventListener('change', () => {
        const next = { ...st.rows[i], echelon: badge.value };
        st.rows[i] = next.auto ? { ...next, pattern: defaultPattern(next.echelon, st.safe) } : next;
        toCustom();
        paintAll();
        const back = rowsHost.querySelector(`[data-row="${i}"][data-col="echelon"]`);
        if (back) back.focus();
      });
      return el('div.zm-split-row', { role: 'listitem' },
        f(t('Adet', 'Count'), count, '.n'),
        f(t('Parça adları', 'Part names'), pattern, '.p'),
        f(t('Nasıl', 'How'), mode),
        r.mode === 'equal' ? el('span.zm-split-f.zm-split-f-empty') : f(r.mode === 'percent' ? t('Her birine (%)', 'Each (%)') : t('Her birine (birim)', 'Each (troops)'), r.mode === 'percent' ? value : withEcho(value)),
        f(t('Rozet (boy işareti)', 'Badge (size mark)'), badge),
        el('output.zm-split-out', { dataset: { out: String(i) } }, rowResult(plans && plans[i], T())),
        el('div.zm-split-row-btns', {},
          el('button.btn.sm.zm-split-apart', {
            type: 'button', disabled: !(r.count >= 2) || st.rows.length >= SPLIT_ROWS_MAX,
            title: t('Bu satırdan bir parçayı ayrı satıra al; sayısını ayrıca yaz', 'Move one part of this row to its own row and give it its own number'),
            onclick: () => {
              const cur = planNow();
              st.rows = setApart(st.rows, i, cur && !cur.error ? cur.sizes : null);
              toCustom();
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
              toCustom();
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
        toCustom();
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

  // Kalan secimi yalniz kalan varken (ikinci kat), ozeti birinci katta
  let leftNow = 0;
  function paintRest() {
    const base = st.byType || st.quickError ? null : planSizes(T(), { rows: st.rows.map(wireRow), rest: 'main' });
    const left = base && !base.error ? base.rest : 0;
    leftNow = left;
    restHost.hidden = !left;
    secRest.hidden = !left;
    if (!left) return;
    const sig = `${left}|${st.rest}`;
    if (restHost.dataset.sig === sig) return;
    restHost.dataset.sig = sig;
    const pickRest = (v) => { st.rest = v; st.restAuto = false; serverError = ''; paint(); };
    restHost.replaceChildren(el('legend', {}, t('Kalan {n} birim', 'The remaining {n} troops', { n: fmtNum(left) })),
      radio('rest', 'main', st.rest, t('Ana ikonda kalsın', 'Keep on the main icon'), pickRest),
      radio('rest', 'last', st.rest, t('Son parçaya eklensin', 'Add to the last part'), pickRest),
      radio('rest', 'extra', st.rest, t('Ayrı birlik olsun', 'Make a separate unit'), pickRest));
  }

  const keepText = (k, name) => (k === 'command' ? t('"{name}" komutanlık olur; parçalar ona bağlanır.', '"{name}" becomes a command; the parts are attached to it.', { name })
    : k === 'unit' ? t('"{name}" kalan birimlerle birlik olarak kalır; parçalar yeni ikon olur.', '"{name}" stays a unit with the remaining troops; the parts become new icons.', { name })
      : t('"{name}" birinci parça olur; başka ikon kalmaz.', '"{name}" becomes the first part; no other icon is left.', { name }));

  function paintMain() {
    const pickKeep = (v) => {
      st.keep = v;
      serverError = '';
      savePrefs({ keep: v });
      paintAll();
      const back = mainHost.querySelector(`[data-keep="${v}"]`);
      if (back) back.focus();
    };
    const noParty = !st.item.factionId;
    const whyCommand = noParty ? t('(Komutanlık için önce taraf seçin)', '(Pick a party before making a command)') : '';
    const whyUnit = st.byType ? t('(Türe göre kipinde kullanılmaz)', '(Not used in the by type mode)') : '';
    mainHost.replaceChildren(el('legend', {}, t('Ana ikon ne olsun?', 'What happens to the original icon?')),
      segment(uid, 'keep', [
        { value: 'command', data: 'keep', text: t('Komutanlık olsun', 'Becomes a command'), why: whyCommand },
        { value: 'unit', data: 'keep', text: t('Birlik olarak kalsın', 'Stays a unit'), why: whyUnit },
        { value: 'first', data: 'keep', text: t('Parçalardan biri olsun', 'Becomes one of the parts') },
      ], st.keep, pickKeep, t('Ana ikon ne olsun?', 'What happens to the original icon?')),
      keepWhy, cmdSum,
      // tarayicinin replaceChildren'i null'u "null" metni yapar: bos dugum yerine bos dizi
      ...(whyCommand || whyUnit ? [el('p.zm-split-why.muted', {}, [whyCommand, whyUnit].filter(Boolean).join(' '))] : []));
    paintCommand();
  }

  // Komutanlik alanlari (ikinci kat); yalniz komutanlik seciliyken
  function paintCommand() {
    secCommand.hidden = st.keep !== 'command';
    if (st.keep !== 'command') { commandHost.replaceChildren(); return; }
    const { hq, all } = splitTotals(st.item, types(), false);
    const name = el('input.input', { type: 'text', maxlength: '200', value: st.mainTitle, dataset: { split: 'mainTitle' } });
    name.addEventListener('input', () => { st.mainTitle = name.value; serverError = ''; paint(); });
    const level = el('select.input', { dataset: { split: 'level' } }, ...COMMAND_LEVELS.map((x) => el('option', { value: x.key }, label(x))));
    level.value = st.level;
    const levelText = el('input.input', { type: 'text', maxlength: String(LEVEL_TEXT_MAX), value: st.levelText, dataset: { split: 'levelText' }, 'aria-label': t('Özel seviye adı', 'Custom level name'), hidden: st.level !== 'custom' });
    level.addEventListener('change', () => { st.level = level.value; levelText.hidden = st.level !== 'custom'; paint(); });
    levelText.addEventListener('input', () => { st.levelText = levelText.value; serverError = ''; paint(); });
    const keepHq = el('input', { type: 'checkbox', dataset: { split: 'keepHq' } });
    keepHq.checked = st.keepHq;
    keepHq.addEventListener('change', () => { st.keepHq = keepHq.checked; paintAll(); const back = commandHost.querySelector('[data-split="keepHq"]'); if (back) back.focus(); });
    commandHost.replaceChildren(...[
      el('label.field', {}, el('span', {}, t('Ad (ikonun adı)', 'Name (the icon\'s name)')), name),
      el('label.field', {}, el('span', {}, t('Seviye', 'Level')), level), levelText,
      hq > 0 && hq < all ? el('label.check', {}, keepHq, el('span', {}, t('Karargâh birimleri komutanlıkta kalsın ({n})', 'Headquarters units stay with the command ({n})', { n: fmtNum(hq) }))) : null,
      reveal ? reveal.node : null].filter(Boolean));
  }

  function paintSummaries() {
    const name = st.keep === 'command' && st.mainTitle.trim() ? st.mainTitle.trim() : itemTitle(st.item);
    keepWhy.textContent = keepText(st.keep, name);
    cmdSum.hidden = st.keep !== 'command';
    if (st.keep === 'command') {
      const level = st.level === 'custom' ? st.levelText.trim() : levelLabel(st.level);
      const shown = reveal && typeof reveal.value === 'function' ? reveal.value() : undefined;
      const parts = [level ? t('{level} komutanlığı, adı "{name}"', '{level} command, named "{name}"', { level, name }) : t('Komutanlık, adı "{name}"', 'Command, named "{name}"', { name })];
      if (st.keepHq) parts.push(t('karargâh birimleri komutanlıkta', 'headquarters units stay with it'));
      if (reveal) parts.push(shown ? t('kendi tarafına gösterilir', 'shown to its own side') : t('kendi tarafına gösterilmez', 'not shown to its own side'));
      cmdSum.replaceChildren(el('span', {}, parts.join('; ')), ' ', change(secCommand, '[data-split="mainTitle"]'));
    }
    restSum.hidden = !leftNow || !!(last && last.error);
    if (!restSum.hidden) restSum.replaceChildren(el('span', {}, restLine(leftNow, st.rest)), ' ', change(secRest, `[data-rest="${st.rest}"]`));
    if (!secNames.hidden) {
      const r0 = st.rows[0] || newRow();
      if (document.activeElement !== namePattern) namePattern.value = r0.pattern;
      nameBadge.value = r0.echelon || '';
      const titles = last && !last.error ? last.parts.slice(0, 2).map((p) => pick(p, 'title')) : [];
      nameSample.textContent = titles.length ? t('Örnek: {list}', 'Example: {list}', { list: titles.join(', ') }) : '';
    }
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
      el('tbody', {}, ...(st.keep !== 'first' ? [line(t('{name} (ana ikon)', '{name} (main icon)', { name: pick(last.main, 'title') || itemTitle(st.item) }), last.main, mainLeft)] : []),
        ...last.parts.map((p, i) => line(pick(p, 'title'), p, last.sizes[i])))));
  }

  function paintStrip(all) {
    if (!last || last.error) { strip.replaceChildren(); return; }
    strip.replaceChildren(...stripSlices(last, all, st.keep).map((s) => {
      const text = s.rest ? t('Kalan {n}', 'Left {n}', { n: fmtNum(s.size) }) : s.n === 1 ? fmtNum(s.size) : `${s.n} x ${fmtNum(s.size)}`;
      return el(`span.zm-split-slice${s.rest ? '.rest' : ''}`, { title: text, style: { flexGrow: String(s.total) } }, text);
    }));
  }

  function paintWarnings(warns) {
    warnHost.replaceChildren(...warns.map((w) => el('li', {}, w)));
    const many = warns.length > 1;
    warnHead.hidden = !many;
    warnHost.hidden = !warns.length || (many && !warnOpen);
    if (!many) return;
    const toggle = el('button.btn.sm.ghost.zm-split-warnall', {
      type: 'button', 'aria-expanded': String(warnOpen),
      onclick: () => { warnOpen = !warnOpen; paintWarnings(warns); const back = warnHead.querySelector('button'); if (back) back.focus(); },
    }, warnOpen ? t('Gizle', 'Hide') : t('Tümünü göster', 'Show all'));
    const count = t('{n} not', '{n} notes', { n: warns.length });
    warnHead.replaceChildren(el('span', {}, warnOpen ? count : `${count}: ${warns[0]}`), ' ', toggle);
  }

  // kapanis (N1): ortak koddaki genel "Bolme plani gecersiz" metni, ana ikon parca olurken tek parcada nedenini soyler
  let oneOnly = false;
  let spreadBad = false;
  const spreadOk = () => typeof st.spreadKm === 'number' && st.spreadKm >= SPREAD_MIN_KM && st.spreadKm <= SPREAD_MAX_KM;
  function errText(e) {
    oneOnly = false;
    spreadBad = false;
    if (e.tr === SPLIT_TEXT.invalid.tr && st.keep === 'first' && !st.byType && spreadOk()) {
      const p = planSizes(T(), { rows: st.rows.map(wireRow), rest: st.rest });
      const n = p && !p.error ? p.sizes.reduce((a, x) => a + x.length, 0) + (p.extra ? 1 : 0) : 0;
      if (n === 1) { oneOnly = true; return t('"Parçalardan biri olsun" seçiliyken en az 2 parça gerekir.', '"Becomes one of the parts" needs at least 2 parts.'); }
    }
    if (e.tr === SPLIT_TEXT.invalid.tr && !spreadOk()) {
      spreadBad = true;
      return t('Parçalar arası uzaklık 0,05 ile 2.000 km arasında olmalı.', 'The distance between parts must be between 0.05 and 2,000 km.');
    }
    return t(e.tr, e.en);
  }

  const okButton = () => (box ? box.querySelector('.modal-foot .btn.primary') : null);

  // Hata ilgili alanin yaninda (1.2.4): basit kipte kutunun altinda, aria-invalid ve onizlemedeki role=alert metnine bag
  function paintFieldError(err) {
    // kapanis (B3): Ozel planda "en az 2 parca" hatasi Adet kutularina bagli (aria-invalid, aciklama onizlemedeki hata)
    for (const n of rowsHost.querySelectorAll('[data-col="count"]')) {
      if (st.mode === 'custom' && err && oneOnly) { n.setAttribute('aria-invalid', 'true'); n.setAttribute('aria-describedby', error.id); } else if (n.getAttribute('aria-describedby') === error.id) { n.removeAttribute('aria-invalid'); n.removeAttribute('aria-describedby'); }
    }
    // kapanis (K-3): aralik hatasi "Yerlesim" bolumundeki kutuya bagli (kutuya yazilabilmesi icin bolum zaten acik)
    const spreadIn = secPlace.querySelector('[data-split="spread"]');
    if (spreadIn) {
      if (err && spreadBad) { spreadIn.setAttribute('aria-invalid', 'true'); spreadIn.setAttribute('aria-describedby', error.id); } else { spreadIn.removeAttribute('aria-invalid'); spreadIn.removeAttribute('aria-describedby'); }
    }
    const field = spreadBad ? null : st.mode === 'equal' ? eqCount : st.mode === 'preset' ? perCount : null;
    for (const n of [eqCount, perCount]) {
      if (n === field && err) { n.setAttribute('aria-invalid', 'true'); n.setAttribute('aria-describedby', error.id); } else { n.removeAttribute('aria-invalid'); n.removeAttribute('aria-describedby'); }
    }
    fieldErr.textContent = field && err ? err : '';
    fieldErr.hidden = !(field && err);
  }

  // kapanis (Y2): masa kalan secimini kendisi yapmadikca kalan, ana ikon kaliyorsa ana ikonda; "Parcalardan biri olsun"da ana
  // ikon kalmaz, kalan gecerli ilk secenege (son parca, tek parcada ayri birlik) gider. Ozet birinci katta "Degistir" ile gorunur
  function autoRest() {
    if (!st.restAuto || st.quickError || gone) return;
    // Ture gore kipinde sunucu kalani kullanmaz; istek v27'deki gibi 'main' (SPEC 8.12)
    if (st.byType || st.keep !== 'first') { st.rest = 'main'; return; }
    const base = planSizes(T(), { rows: st.rows.map(wireRow), rest: 'main' });
    // kalan yoksa (ya da plan zaten gecersizse) secim fark etmez: tam onizleme hesaplanmaz
    if (!base || base.error || !(base.rest > 0)) { st.rest = 'main'; return; }
    st.rest = ['last', 'extra'].find((r) => !previewOf({ ...st, rest: r }, types()).error) || 'main';
  }

  function paint() {
    perEcho.zmPaint();
    autoRest();
    paintResults();
    paintRest();
    st.revealed = revealedSource();
    last = gone ? { error: { tr: 'Birlik silindi', en: 'The unit was deleted' } } : st.quickError ? { error: st.quickError } : previewOf(st, types());
    oneOnly = false;
    spreadBad = false;
    const err = serverError || (last.error ? errText(last.error) : '');
    const ok = !last.error;
    for (const n of [sentence, groups, totals, mapText, strip]) n.hidden = !ok;
    error.textContent = err;
    error.hidden = !err;
    paintFieldError(last.error ? err : '');
    hqFix.hidden = !(last.error && !st.quickError && st.keep === 'command' && st.keepHq && !previewOf({ ...st, keepHq: false }, types()).error);
    restFixTo = last.error && !st.quickError && !serverError && last.error.tr === SPLIT_TEXT.stay.tr && st.rest === 'main'
      ? ['last', 'extra'].find((r) => !previewOf({ ...st, rest: r }, types()).error) || '' : '';
    restFix.hidden = !restFixTo;
    if (restFixTo) restFix.textContent = restFixTo === 'last' ? t('Kalan son parçaya eklensin', 'Add the remainder to the last part') : t('Kalan ayrı birlik olsun', 'Make the remainder a separate unit');
    const all = splitTotals(st.item, types(), false).all;
    if (ok) {
      sentence.textContent = sentenceOf(st, last);
      mapText.textContent = mapLine(st.keep, last);
      groups.replaceChildren(...partGroups(last).slice(0, 12).map((g) => el('li', {}, g.n === 1
        ? `${g.from}: ${fmtNum(g.size)}` : t('{from} ... {to}: {n} x {size}', '{from} ... {to}: {n} x {size}', { from: g.from, to: g.to, n: g.n, size: fmtNum(g.size) }))));
      totals.textContent = totalLine(st, last, all);
      paintDetail();
    }
    paintStrip(all);
    paintSummaries();
    paintWarnings(gone ? [] : [...(ok ? placeWarnings(last) : []), ...splitWarnings(st)]);
    const b = okButton();
    if (b) {
      b.disabled = !ok;
      b.textContent = primaryLabel(ok ? last.parts.length : 0);
    }
    paintGhost(ok);
  }

  // 1.4: haritada hayalet onizleme (kayda ve sunucuya gitmez)
  let lastSpots = null;
  function paintGhost(ok) {
    const spots = ok ? ghostSpots(last, st.keep, st.item) : null;
    lastSpots = spots;
    const key = spots ? JSON.stringify(spots) : '';
    if (key === ghostKey) return;
    ghostKey = key;
    if (spots) showGhost(spots); else clearGhost();
  }

  // "Kendi tarafina goster" acilacak bir sey varsa sunucunun bolecegi kaynak (ops-units splitUnit ile ayni secim)
  function revealedSource() {
    const open = reveal && typeof reveal.value === 'function' ? reveal.value() : undefined;
    const changes = open && typeof reveal.changes === 'function' ? reveal.changes() : [];
    return changes[0] && changes[0].next ? changes[0].next : null;
  }

  function paintAll() {
    paintModes();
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
    if (st.mode !== 'custom') applyMode();
    paintHead();
    paintAll();
    say(t('Birlik bu arada değişti; önizleme yenilendi.', 'The unit changed in the meantime; the preview was refreshed.'));
  }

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
    announceSplit(ids.length);
    ctx.close(true);
    return true;
  }

  // 1.2.5: Enter metin alani disinda ve sayi kutularinda gecerli plani gonderir
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.defaultPrevented) return;
    const n = e.target;
    const tag = n && n.tagName ? n.tagName : '';
    if (['BUTTON', 'SUMMARY', 'SELECT', 'TEXTAREA', 'A'].includes(tag)) return;
    if (tag === 'INPUT' && !n.getAttribute('inputmode') && !['number', 'radio', 'checkbox'].includes(String(n.getAttribute('type') || 'text').toLowerCase())) return;
    e.preventDefault();
    const b = okButton();
    if (b && !b.disabled) b.click();
  });

  reveal = revealBlock([item0.id], { onChange: () => paint() });
  if (st.mode !== 'custom') applyMode(false);
  paintHead();
  paintAll();
  const off = store.on('change', (d) => { if (!d || !d.meta) refresh(); });
  try {
    const v = await modal({
      title: t('Birliği böl', 'Split unit'),
      body, wide: true, extraClass: 'zm-split-modal', outsideCloses: false, autoFocusInput: false,
      actions: [{ label: t('Vazgeç', 'Cancel'), value: false }, { label: t('Böl', 'Split'), kind: 'primary', onClick: submit, value: true }],
      onOpen: (ctx) => {
        box = ctx.box;
        ctx.afterWork = paint;
        // 1.4: pencere saga yaslanir, arka plan haritayi karartmaz
        if (box.parentNode && box.parentNode.classList) box.parentNode.classList.add('zm-side-backdrop');
        const b = okButton();
        if (b) markWrite(b);
        paint();
        revealOnMap(lastSpots, box);
        // 1.5: odak "Kac parca?" kutusunda, deger secili
        setTimeout(focusFirst, 30);
      },
    });
    return v === true;
  } finally {
    off();
    clearGhost();
  }
}

// 1.4: hayalet parcalar pencerenin altinda kaldiysa harita onlari gorunen alana kaydirir (yakinlik degismez)
function revealOnMap(spots, box) {
  const map = getMap();
  if (!map || !spots || !box || typeof map.latLngToContainerPoint !== 'function' || typeof map.panBy !== 'function' || typeof map.getContainer !== 'function') return;
  if ((globalThis.innerWidth || 0) < 720 || typeof box.getBoundingClientRect !== 'function') return;
  try {
    const pts = [...spots.parts, ...(spots.ring ? [spots.ring] : [])].map((x) => map.latLngToContainerPoint([x.lat, x.lng]));
    if (!pts.length) return;
    const frame = map.getContainer().getBoundingClientRect();
    const right = box.getBoundingClientRect().left - frame.left - 48;
    const bottom = frame.height - 48;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    // [min, max] araligina sigdir; sigmazsa sol / ust kenar gorunur kalir
    const shift = (lo, hi, min, max) => (hi > max ? Math.min(hi - max, Math.max(0, lo - min)) : lo < min ? lo - min : 0);
    const dx = shift(Math.min(...xs), Math.max(...xs), 48, right);
    const dy = shift(Math.min(...ys), Math.max(...ys), 48, bottom);
    if (dx || dy) map.panBy([dx, dy]);
  } catch { /* harita hazir degil */ }
}
