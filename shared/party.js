// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Taraf karti cekirdegi (v24,
// docs/tasarim-v24/taraf-tasarim.md 3.3, 4.3, 5, 6, 10, 11). Saf ve belirlenimci: DOM, ag, disk, rastgelelik yok; istemci ve
// sunucu ayni islevleri kullanir.
//
// Saklanan bir "taraf" kaydi YOKTUR. Kart, var olan kayitlardan turetilir: profiles (giris), factions (ordu; girisleri
// faction.parties.profiles), palette (lejant etiketi; faction.tagId). Renk yalniz kimliktir, anlam tasimaz.
// Imzalar ve ornekler: docs/tasarim-v24/arayuz-sozlesme.md
import { normalizeHex, normalizeVisibility, validUsername, LIMITS } from './schema.js';
import { relationKey } from './units.js';
import { luminance } from './colors.js';
import { undoObjectBytes, undoAfterBytes, undoSignBytes, UNDO_REST_BYTES, UNDO_STEP_BYTES } from './move.js';
import { canSeeEntity, effectiveVisibility, intelNotesOf, isAdmin, viewOfBulletin } from './visibility.js';
import { lastSeenFor } from './lastseen.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObj) : []);
const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
const text = (v) => (typeof v === 'string' ? v.trim() : '');

// ---------------------------------------------------------------- tonlar ve renk

// 22 ton, oneri sirasiyla (tasarim 4.3, SPEC-v38 Kisim 2). Kirmizi, uyari, tamam ve tarafsiz gri tonu yok: tarafsiz ikonun notr
// grisi (#64748b) hicbir zaman onerilmez. Ilk 11 ton eski sirasiyla; sonraki 11 ton acik/koyu ciftleri tamamlar (Mavi/Acik mavi,
// Kum/Deve tuyu, Fusya/Pembe...). En yakin cift (OKLab; normal, protan ve deutan icinde en kucugu) 0,050: eski 12 tonun en
// yakin cifti (Koyu yesil / Kizil kahve) ile ayni; normal gorumde en yakin cift 0,085. Griye en yakin ton 0,064.
// Beyaz ya da koyu zeminde bazilari 3:1'in altindadir: plakanin ve rozetin kenar cizgisi ZORUNLU.
export const PARTY_TONES = Object.freeze([
  { hex: '#2563eb', label: 'Mavi', labelEn: 'Blue' },
  { hex: '#facc15', label: 'Sarı', labelEn: 'Yellow' },
  { hex: '#14532d', label: 'Koyu yeşil', labelEn: 'Dark green' },
  { hex: '#14b8a6', label: 'Turkuaz', labelEn: 'Teal' },
  { hex: '#312e81', label: 'Lacivert', labelEn: 'Navy' },
  { hex: '#f97316', label: 'Turuncu', labelEn: 'Orange' },
  { hex: '#e879f9', label: 'Fuşya', labelEn: 'Fuchsia' },
  { hex: '#d6c7a1', label: 'Kum', labelEn: 'Sand' },
  { hex: '#155e75', label: 'Petrol', labelEn: 'Petrol blue' },
  { hex: '#4338ca', label: 'Çivit', labelEn: 'Indigo' },
  { hex: '#7c2d12', label: 'Kızıl kahve', labelEn: 'Rust brown' },
  { hex: '#67e8f9', label: 'Buz mavisi', labelEn: 'Ice blue' },
  { hex: '#0891b2', label: 'Camgöbeği', labelEn: 'Cyan' },
  { hex: '#d9f99d', label: 'Fıstık yeşili', labelEn: 'Pistachio' },
  { hex: '#059669', label: 'Zümrüt', labelEn: 'Emerald' },
  { hex: '#8b5a2b', label: 'Kahverengi', labelEn: 'Brown' },
  { hex: '#9d174d', label: 'Ahududu', labelEn: 'Raspberry' },
  { hex: '#b8a07a', label: 'Deve tüyü', labelEn: 'Camel' },
  { hex: '#93c5fd', label: 'Açık mavi', labelEn: 'Light blue' },
  { hex: '#6b21a8', label: 'Mor', labelEn: 'Purple' },
  { hex: '#f9a8d4', label: 'Pembe', labelEn: 'Pink' },
  { hex: '#a7f3d0', label: 'Nane', labelEn: 'Mint' },
].map(Object.freeze));

// Tarafsiz ikonun ve tarafsiz cizginin sabit notr grisi (public/js/icons.js NEUTRAL_PARTY_COLOR, server/ops.js NEUTRAL_ICON_COLOR)
export const NEUTRAL_PARTY_COLOR = '#64748b';

// Artik onerilmeyen ama eski kayitlarda duran tonlarin adi (renk adi yerine hex yazilmasin)
const LEGACY_TONES = Object.freeze([
  Object.freeze({ hex: '#64748b', label: 'Gri', labelEn: 'Grey' }),
]);

const FALLBACK_COLOR = '#64748b';
export const SIGN_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/; // giris kaydinin rengi (server/ops-helpers.js validColor ile ayni bicim)

// Rengin ton kaydi ({ hex, label, labelEn }) ya da null
export function toneOf(color) {
  const hex = normalizeHex(color);
  return PARTY_TONES.find((x) => x.hex === hex) || LEGACY_TONES.find((x) => x.hex === hex) || null;
}

// ---------------------------------------------------------------- ton mesafesi

// Iki rengin ayrimi: OKLab mesafesi; normal gorum, protan ve deutan (Machado 2009, tam siddet) icinde en kucugu. Belirlenimci.
const PROTAN = [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]];
const DEUTAN = [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]];
const toLinear = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const simulate = (m, v) => m.map((r) => Math.min(1, Math.max(0, r[0] * v[0] + r[1] * v[1] + r[2] * v[2])));
function oklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const VIEWS = new Map(); // hex -> [normal, protan, deutan] OKLab
function viewsOf(hex) {
  let v = VIEWS.get(hex);
  if (!v) {
    const lin = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16)));
    v = [oklab(lin), oklab(simulate(PROTAN, lin)), oklab(simulate(DEUTAN, lin))];
    if (VIEWS.size < 4096) VIEWS.set(hex, v);
  }
  return v;
}
export function toneDistance(a, b) {
  const A = viewsOf(normalizeHex(a, FALLBACK_COLOR));
  const B = viewsOf(normalizeHex(b, FALLBACK_COLOR));
  let min = Infinity;
  for (let i = 0; i < 3; i++) min = Math.min(min, Math.hypot(A[i][0] - B[i][0], A[i][1] - B[i][1], A[i][2] - B[i][2]));
  return min;
}

// WCAG kontrast orani
export function contrastRatio(a, b) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// Rozet harfinin rengi: her zeminde en az 4,5 (beyaz, koyu murekkep ya da tam siyah)
export function inkOn(color) {
  const hex = normalizeHex(color, FALLBACK_COLOR);
  const white = contrastRatio(hex, '#ffffff');
  const ink = contrastRatio(hex, '#0b1120');
  if (white >= ink && white >= 4.5) return '#ffffff';
  if (ink >= 4.5) return '#0b1120';
  return white >= 4.5 ? '#ffffff' : '#000000';
}

// ---------------------------------------------------------------- adlar

// Ad gorunen en az bir karakter tasiyor mu (bosluk, sifir genislikli ve yok sayilan karakterler sayilmaz)
export function hasVisibleText(v) {
  if (typeof v !== 'string') return false;
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(v.replace(/[\p{Default_Ignorable_Code_Point}\u2800]/gu, ''));
}

// NFD ile ayrismayan Latin harfleri
const LATIN = { ß: 'ss', ẞ: 'SS', ø: 'o', Ø: 'O', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ð: 'd', Ð: 'D', þ: 'th', Þ: 'TH', ħ: 'h', Ħ: 'H', ı: 'i' };
const plain = (v) => String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[ßẞøØæÆœŒłŁđĐðÐþÞħĦı]/g, (c) => LATIN[c]);

const profileName = (p) => text(p.displayName) || text(p.displayNameEn) || text(p.username);
const profileNameEn = (p) => text(p.displayNameEn) || text(p.displayName) || text(p.username);

// ---------------------------------------------------------------- dizin

const orderOf = (f) => (Number.isFinite(f.order) ? f.order : 0);

// Faction sirasi: order, esitse dizideki yer
function sortedFactions(state) {
  return list(state && state.factions).map((f, i) => [f, i])
    .sort((a, b) => (orderOf(a[0]) - orderOf(b[0])) || (a[1] - b[1])).map(([f]) => f);
}

// Tek gecis: { factions (sirali), profiles (Map; Kriz Masasi haric), links (Map: profil -> [faction kimligi], sirayla) }.
// Admin ve silinmis kimlik baga sayilmaz.
export function partyIndex(state) {
  const factions = sortedFactions(state);
  const profiles = new Map(list(state && state.profiles).filter((p) => !isAdmin(p)).map((p) => [p.id, p]));
  const links = new Map();
  for (const f of factions) {
    for (const id of new Set(ids(isObj(f.parties) ? f.parties.profiles : null))) {
      if (!profiles.has(id)) continue;
      if (!links.has(id)) links.set(id, []);
      links.get(id).push(f.id);
    }
  }
  return { factions, profiles, links, byId: new Map(factions.map((f) => [f.id, f])) };
}

const asIndex = (x) => (x && x.links instanceof Map ? x : partyIndex(x));

// Masadaki butun listelerde girisin rengi: bagli oldugu (order'i en kucuk) ordunun rengi, yoksa kendi rengi.
// state yerine partyIndex(state) verilirse dizin bir kez kurulur.
export function partyColorOf(profile, state) {
  if (!profile) return FALLBACK_COLOR;
  if (!isAdmin(profile)) {
    const ix = asIndex(state);
    const home = (ix.links.get(profile.id) || [])[0];
    if (home) return normalizeHex(ix.byId.get(home).color, FALLBACK_COLOR);
  }
  return normalizeHex(profile.color, FALLBACK_COLOR);
}

// ---------------------------------------------------------------- rozet harfleri

// Kriz Masasinin harfleri (TR KM, EN CS) hicbir tarafa verilmez
export const RESERVED_MARKS = Object.freeze([['KM', 'Kriz Masası'], ['CS', 'Crisis Staff']].map(Object.freeze));

// Buyuk harf kurali metnin kendisine bakar (shared/i18n.js upperLabel ile ayni): Turkce harf varsa Turkce
function upper(v, name, lang) {
  return v.toLocaleUpperCase(/[çğıöşüÇĞİÖŞÜ]/.test(name) || lang !== 'en' ? 'tr' : 'en');
}

const markKey = (v) => plain(v).toUpperCase();
const WORD = /[\p{L}\p{N}]/u;

// Rozet harfleri. taken: [[harf, ad], ...] (o ana kadar verilenler; Kriz Masasinin harfleri her zaman dolu sayilir).
// Once bas harfler; doluysa ilk harf ve adin ayrisan harfi; sonra adin oteki harfleri; sonra rakam. Karsilastirma aksansiz
// ve noktasiz. Harf kayda yazilmaz.
export function initials(name, taken = [], { lang = 'tr' } = {}) {
  return markIn(name, markMap(taken, lang), lang);
}

// Ingilizcede "NO" hayir diye okunur (v24 duzeltme K11)
const SKIPPED_EN = [['NO', 'No']];
const markMap = (taken, lang) => new Map([...RESERVED_MARKS, ...(lang === 'en' ? SKIPPED_EN : []), ...taken].map(([m, n]) => [markKey(m), n]));

// used: Map(karsilastirma anahtari -> o harfin sahibinin adi)
function markIn(name, used, lang) {
  const full = text(name);
  const words = full.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length) return used.has('?') ? `?${used.size}` : '?';
  const first = [...words[0]][0];
  const tries = [words.length > 1 ? first + [...words[1]][0] : [...words[0]].slice(0, 2).join('')];
  const rival = used.get(markKey(tries[0]));
  if (rival !== undefined) {
    const own = [...words.join('')];
    const other = [...markKey(String(rival).replace(/[^\p{L}\p{N}]+/gu, ''))];
    const i = own.findIndex((c, k) => k > 0 && markKey(c) !== other[k]);
    if (i > 0) tries.push(first + own[i]);
  }
  for (const c of [...words.join('')].slice(1)) if (WORD.test(c)) tries.push(first + c);
  for (let k = 2; k < 1000; k++) tries.push(first + k);
  return upper(tries.find((m) => !used.has(markKey(m))) || first, full, lang);
}

// Kart sirasiyla butun harfler: Map(kart kimligi -> harf). lang 'en' ise kartin Ingilizce adi kullanilir.
export function partyMarks(cards, { lang = 'tr' } = {}) {
  const used = markMap([], lang);
  const out = new Map();
  for (const c of cards) {
    const name = lang === 'en' ? (c.nameEn || c.name) : c.name;
    const mark = markIn(name, used, lang);
    used.set(markKey(mark), name);
    out.set(c.id, mark);
  }
  return out;
}

// Yeni (henuz eklenmemis) tarafin onizleme harfi
export function nextMark(name, cards, { lang = 'tr', extra = [] } = {}) {
  return markIn(name, markMap([...cardMarks(cards, lang), ...extra], lang), lang);
}

const cardMarks = (cards, lang) => list(cards).map((c) => [c.mark, lang === 'en' ? (c.nameEn || c.name) : c.name]);

// ---------------------------------------------------------------- kartlar

const tagOf = (state, f) => {
  if (!f || typeof f.tagId !== 'string') return null;
  return list(state && state.palette).find((c) => c.id === f.tagId && c.public === true) || null;
};

// Kartlar (tasarim 3.3), sirayla: ordulu taraflar (faction.order), sonra ordusuz girisler (ad sirasi, Turkce siralama).
// Kriz Masasi karta alinmaz. Kart:
//   { id, army, factionId, profileId, name, nameEn, color, mark, order, status, accounts, alsoSees, groups, legend, tagId }
//   id       ordulu kartta faction, ordusuz kartta profil kimligi
//   status   'signins' dogrudan girisi var | 'shared' yalniz baska kartta tam gorunen giris | 'group' yalniz kabine baglidir
//            (kabine uyeleri girer) | 'none' girissiz (Kriz Masasi oynatir)
//   accounts [{ id, username, name, nameEn, role, color, colorDiffers, canEdit, groupIds, otherFactions: [faction kimligi] }]
//   alsoSees [{ id, name, nameEn, homeFactionId }]: bu orduya da bagli, karti baska orduda olan girisler
//   groups   [{ id, name, nameEn }]: faction.parties.groups (var olan kabineler)
export function partyCards(state, { lang = 'tr' } = {}) {
  const ix = partyIndex(state);
  const groups = new Map(list(state && state.groups).map((g) => [g.id, g]));
  const cards = [];
  const account = (p, color, others) => ({
    id: p.id,
    username: p.username || '',
    name: profileName(p),
    nameEn: profileNameEn(p),
    role: p.role,
    color: normalizeHex(p.color, FALLBACK_COLOR),
    colorDiffers: normalizeHex(p.color, FALLBACK_COLOR) !== color,
    canEdit: !!p.canEdit,
    groupIds: ids(p.groupIds),
    otherFactions: others,
  });
  for (const f of ix.factions) {
    const color = normalizeHex(f.color, FALLBACK_COLOR);
    const name = text(f.name);
    const accounts = [];
    const alsoSees = [];
    for (const id of new Set(ids(isObj(f.parties) ? f.parties.profiles : null))) {
      const p = ix.profiles.get(id);
      if (!p) continue;
      const linked = ix.links.get(id);
      if (linked[0] === f.id) accounts.push(account(p, color, linked.slice(1)));
      else alsoSees.push({ id, name: profileName(p), nameEn: profileNameEn(p), homeFactionId: linked[0] });
    }
    const gs = [...new Set(ids(isObj(f.parties) ? f.parties.groups : null))].map((id) => groups.get(id)).filter(Boolean)
      .map((g) => ({ id: g.id, name: text(g.name) || text(g.nameEn), nameEn: text(g.nameEn) || text(g.name) }));
    // Iki dilli ad: Turkcesi ordu adiyla ayni olan ilk girisin Ingilizcesi (EN arayuz)
    const twin = accounts.map((a) => ix.profiles.get(a.id)).find((p) => text(p.displayNameEn) && text(p.displayName) === name);
    cards.push({
      id: f.id,
      army: true,
      factionId: f.id,
      profileId: '',
      name,
      nameEn: twin ? text(twin.displayNameEn) : name,
      color,
      mark: '',
      order: orderOf(f),
      status: accounts.length ? 'signins' : alsoSees.length ? 'shared' : gs.length ? 'group' : 'none',
      accounts,
      alsoSees,
      groups: gs,
      legend: !!tagOf(state, f),
      tagId: tagOf(state, f) ? f.tagId : '',
    });
  }
  const solo = [...ix.profiles.values()].filter((p) => !ix.links.has(p.id)).map((p) => {
    const color = normalizeHex(p.color, FALLBACK_COLOR);
    return {
      id: p.id,
      army: false,
      factionId: '',
      profileId: p.id,
      name: profileName(p),
      nameEn: profileNameEn(p),
      color,
      mark: '',
      order: 0,
      status: 'signins',
      accounts: [account(p, color, [])],
      alsoSees: [],
      groups: [],
      legend: false,
      tagId: '',
    };
  });
  solo.sort((a, b) => a.name.localeCompare(b.name, 'tr') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  cards.push(...solo);
  const marks = partyMarks(cards, { lang });
  for (const c of cards) c.mark = marks.get(c.id);
  return cards;
}

// Yeni tarafin onerilen rengi (SPEC-v38 Kisim 2). Tek sayim: kartin rengi bir kez (giris ayni renkteyse yeniden sayilmaz),
// karttan farkli renkteki giris, taraf etiketi olmayan renk etiketleri. extra: henuz eklenmemis satirlarin renkleri (toplu
// ekleme). Kural: hic kullanilmamis ton varsa sirayla ilki (kullanilan bir renge cok yakin olan atlanir); tonlar bitince en az
// kullanilanlardan, var olan renklere en uzak olani. Tarafsiz gri hicbir zaman onerilmez. Belirlenimci.
export function nextColor(state, extra = []) {
  const tally = toneCounts(state, partyCards(state));
  for (const c of Array.isArray(extra) ? extra : []) countTone(tally, c);
  return leastUsed(tally);
}

// Kabine (grup) rozet rengi (v38 T2): sorulmaz; ayni oneri kurali (nextColor), var olan kabinelerin renkleri ve bu arada
// eklenenler (extra) de sayilir, art arda eklenen kabineler ayni tonu almaz
export function nextGroupColor(state, extra = []) {
  const groups = Array.isArray(state && state.groups) ? state.groups : [];
  return nextColor(state, [...groups.map((g) => g && g.color), ...(Array.isArray(extra) ? extra : [])]);
}

// tally: { count: ton -> kac kez, used: kullanilan butun renkler (ton disindakiler de) }
function countTone(tally, c) {
  const hex = normalizeHex(c);
  if (!hex) return;
  tally.used.push(hex);
  if (tally.count.has(hex)) tally.count.set(hex, tally.count.get(hex) + 1);
}

function toneCounts(state, cards) {
  const tally = { count: new Map(PARTY_TONES.map((x) => [x.hex, 0])), used: [] };
  const add = (c) => countTone(tally, c);
  const tags = new Set();
  for (const card of cards) {
    add(card.color);
    if (card.tagId) tags.add(card.tagId);
    for (const a of card.accounts) if (a.colorDiffers) add(a.color);
  }
  for (const c of list(state && state.palette)) if (!tags.has(c.id)) add(c.color);
  return tally;
}

const NEAR_TONE = 0.05; // bundan yakin iki renk ayni sayilir (en yakin iki ton 0,050)

function leastUsed(tally) {
  const min = Math.min(...tally.count.values());
  const pool = PARTY_TONES.filter((x) => tally.count.get(x.hex) === min);
  const used = [...new Set(tally.used)];
  // tonun en yakin komsusu: kendisi disinda kullanilan renkler
  const room = (hex) => used.reduce((m, u) => (u === hex ? m : Math.min(m, toneDistance(hex, u))), Infinity);
  if (min === 0) {
    const free = pool.find((x) => room(x.hex) >= NEAR_TONE);
    if (free) return free.hex;
  }
  let best = pool[0];
  let far = -1;
  for (const x of pool) {
    const v = room(x.hex);
    if (v > far) { far = v; best = x; }
  }
  return best.hex;
}

// ---------------------------------------------------------------- kullanici adi

const USER_MAX = 24; // delege elle yazacak

// Addan kullanici adi govdesi (bos olabilir): aksan ayrisir, en cok 24 harf, sozcuk sinirinda kesilir
export function toUsername(name) {
  const base = plain(name).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (base.length <= USER_MAX) return base;
  const cut = base.slice(0, USER_MAX + 1);
  const at = cut.lastIndexOf('_');
  return (at >= 2 ? cut.slice(0, at) : base.slice(0, USER_MAX)).replace(/_+$/, '');
}

const userSet = (taken) => new Set([...(taken || [])].map((x) => String(isObj(x) ? x.username : x).toLowerCase()));

// Bos kullanici adi onerisi: dolu bir ad her zaman bir oneri verir. taken: kullanici adlari ya da profiller (buyuk kucuk
// harf ayirt edilmez). Latin harfi olmayan adda taraf1 / party1, tek harfte taraf_a; cakisirsa sonuna sayi.
export function freeUser(name, taken = [], { lang = 'tr' } = {}) {
  const used = userSet(taken);
  const stem = lang === 'en' ? 'party' : 'taraf';
  let base = toUsername(name);
  let from = 2;
  if (!base) { base = stem; from = 1; } else if (!validUsername(base)) base = `${stem}_${base}`;
  if (from === 2 && !used.has(base)) return base;
  for (let k = from; ; k++) {
    const cand = `${base.slice(0, LIMITS.username - String(k).length)}${k}`;
    if (!used.has(cand)) return cand;
  }
}

// Ayni adda kart var mi (aksansiz, buyuk kucuk harf ayirmadan)? Doner: kart ya da null
const nameKey = (v) => plain(v).toLowerCase().replace(/\s+/g, ' ').trim();
export function sameNameCard(name, cards) {
  const key = nameKey(name);
  return key ? list(cards).find((c) => nameKey(c.name) === key || nameKey(c.nameEn) === key) || null : null;
}

// ---------------------------------------------------------------- eslestirme (tasarim 11)

const SUFFIX = /\s+(ordusu|kuvvetleri|komitesi|army|forces|committee)$/;
const stemKey = (v) => nameKey(v).replace(SUFFIX, '').trim();

// Ayri duran girisler ve ordular. Gozlemci, Kriz Masasi ve bir orduya bagli kabinenin uyesi sayilmaz; yalniz kabineyle bagli
// ordu satira girmez. Doner: { show, signIns: [{ id, username, name, nameEn }], armies: n (girissiz ordu sayisi),
//   rows: [{ factionId, name, color, icons, accounts (bagli giris sayisi), profileId (oneri ya da ''), reason }] }
// reason 'same' ayni ad, 'similar' ad benziyor (sonek atilinca ayni), '' oneri yok. Bir giris iki orduya onerilmez; girissiz
// ordular once, ayni ad benzer addan once eslesir. Satirlar faction sirasiyla; girissiz ordular ustte.
export function matchSuggestions(state) {
  const cards = partyCards(state);
  const armyCards = cards.filter((c) => c.army && c.status !== 'group');
  const viaGroup = new Set(cards.flatMap((c) => (c.army ? c.groups.map((g) => g.id) : [])));
  const free = cards.filter((c) => !c.army && c.accounts[0].role !== 'observer'
    && !c.accounts[0].groupIds.some((g) => viaGroup.has(g)));
  const icons = new Map();
  for (const it of list(state && state.items)) if (it.factionId) icons.set(it.factionId, (icons.get(it.factionId) || 0) + 1);
  const picked = new Map(); // faction -> [profil, neden]
  const usedIds = new Set();
  const bare = armyCards.filter((c) => c.status === 'none');
  const linked = armyCards.filter((c) => c.status !== 'none');
  const pass = (armies, key, reason) => {
    for (const a of armies) {
      if (picked.has(a.factionId)) continue;
      const want = key(a.name);
      if (!want) continue;
      const hit = free.find((c) => !usedIds.has(c.profileId) && (key(c.name) === want || key(c.nameEn) === want));
      if (!hit) continue;
      usedIds.add(hit.profileId);
      picked.set(a.factionId, [hit.profileId, reason]);
    }
  };
  for (const armies of [bare, linked]) {
    pass(armies, nameKey, 'same');
    pass(armies, stemKey, 'similar');
  }
  const rows = [...bare, ...linked].map((c) => {
    const [profileId, reason] = picked.get(c.factionId) || ['', ''];
    return { factionId: c.factionId, name: c.name, color: c.color, icons: icons.get(c.factionId) || 0, accounts: c.accounts.length, profileId, reason };
  });
  return {
    show: free.length > 0 && rows.length > 0,
    signIns: free.map((c) => ({ id: c.profileId, username: c.accounts[0].username, name: c.name, nameEn: c.nameEn })),
    armies: bare.length,
    rows,
  };
}

// ---------------------------------------------------------------- toplu ekleme (tasarim 10)

// Yazilan metinden onizleme satirlari. Satir bicimi ve hata metinleri bugunku parseBulk ile ayni; farklari: hata satirda durur
// (error: [tr, en] ya da null), iki nokta icermeyen her ad icin kullanici adi bulunur (freeUser), hatali satir otekileri
// durdurmaz. opts: { lang, overrides: { [key]: { color?, signIn?, army? } } (nesne ya da Map), password: () => metin }.
// Doner: [{ key, line, raw, name, username, password, generated, groups: [ad], color, mark, signIn, army, sameName, error }]
export function bulkRows(source, state, { lang = 'tr', overrides = {}, password = () => '' } = {}) {
  const cards = partyCards(state, { lang });
  const have = userSet(list(state && state.profiles));
  const seen = new Set(have);
  const listed = new Map(); // bu metinde gecen kullanici adi -> ilk satir
  const tones = toneCounts(state, cards);
  const marks = markMap(cardMarks(cards, lang), lang);
  const rows = [];
  String(source == null ? '' : source).split(/\r?\n/).forEach((lineText, i) => {
    const raw = lineText.trim();
    if (!raw || raw.startsWith('#')) return;
    const n = i + 1;
    const key = `${n}:${raw}`;
    const o = overrideOf(overrides, key);
    const parts = raw.split(':');
    let username = (parts[0] || '').trim();
    const given = (parts[1] || '').trim();
    let name = (parts[2] || '').trim() || username;
    if (parts.length === 1) {
      name = raw;
      username = validUsername(raw) && !seen.has(raw.toLowerCase()) ? raw.toLowerCase() : freeUser(raw, seen, { lang });
    }
    const groups = parts.slice(3).join(':').split(/[,;]/).map((g) => g.trim()).filter(Boolean);
    let signIn = o.signIn !== false;
    const army = o.army !== false;
    if (!signIn && !army) signIn = true; // son acik olan acik kalir
    const lower = username.toLowerCase();
    let error = null;
    if (!hasVisibleText(name)) error = [`Satır ${n}: tarafın adını yazın`, `Line ${n}: enter the name of the party`];
    else if (name.length > LIMITS.name) error = [`Satır ${n}: ad en fazla ${LIMITS.name} karakter olabilir`, `Line ${n}: the name can be at most ${LIMITS.name} characters`];
    else if (signIn && !validUsername(username)) error = [`Satır ${n}: geçersiz kullanıcı adı "${username}"`, `Line ${n}: invalid username "${username}"`];
    else if (signIn && listed.has(lower)) {
      error = [`Satır ${n}: "${username}" bu listede iki kez geçiyor (ilk kez satır ${listed.get(lower)})`,
        `Line ${n}: "${username}" appears twice in this list (first on line ${listed.get(lower)})`];
    } else if (signIn && have.has(lower)) error = [`Satır ${n}: "${username}" zaten var`, `Line ${n}: "${username}" already exists`];
    else if (signIn && given && given.length < 4) error = [`Satır ${n}: şifre en az 4 karakter olmalı`, `Line ${n}: the password must be at least 4 characters`];
    if (!error && signIn) { seen.add(lower); listed.set(lower, n); }
    const color = normalizeHex(o.color) || leastUsed(tones);
    const mark = markIn(name, marks, lang);
    if (!error) { countTone(tones, color); marks.set(markKey(mark), name); }
    rows.push({
      key, line: n, raw, name, username: signIn ? username : '', password: signIn ? (given || password()) : '', generated: signIn && !given,
      groups, color, mark, signIn, army, sameName: !!sameNameCard(name, cards), error,
    });
  });
  return rows;
}

// Girissiz ordulara toplu giris (sablondan gelen komite, tasarim 11: "{n} tarafa giris ac"). Durumu 'none' olan her kart icin
// bir satir; satir bicimi bulkRows gibi, fazladan factionId. Ad, renk ve harf ordunundur (degismez), ordu hep acik.
// overrides: { ['f:' + factionId]: { signIn?, username?, password? } } (nesne ya da Map). signIn false satir islenmez.
export function armyRows(state, { lang = 'tr', overrides = {}, password = () => '' } = {}) {
  const cards = partyCards(state, { lang });
  const have = userSet(list(state && state.profiles));
  const seen = new Set(have);
  const listed = new Set();
  return cards.filter((c) => c.army && c.status === 'none').map((c, i) => {
    const key = `f:${c.factionId}`;
    const o = overrideOf(overrides, key);
    const signIn = o.signIn !== false;
    const username = text(o.username) || freeUser(c.name, seen, { lang });
    const given = text(o.password);
    const lower = username.toLowerCase();
    let error = null;
    if (signIn && !validUsername(username)) error = [`${c.name}: geçersiz kullanıcı adı "${username}"`, `${c.nameEn}: invalid username "${username}"`];
    else if (signIn && listed.has(lower)) error = [`${c.name}: "${username}" bu listede iki kez geçiyor`, `${c.nameEn}: "${username}" appears twice in this list`];
    else if (signIn && have.has(lower)) error = [`${c.name}: "${username}" zaten var`, `${c.nameEn}: "${username}" already exists`];
    else if (signIn && given && given.length < 4) error = [`${c.name}: şifre en az 4 karakter olmalı`, `${c.nameEn}: the password must be at least 4 characters`];
    if (!error && signIn) { seen.add(lower); listed.add(lower); }
    return {
      key, line: i + 1, raw: '', factionId: c.factionId, name: c.name, username: signIn ? username : '', password: signIn ? (given || password()) : '',
      generated: signIn && !given, groups: [], color: c.color, mark: c.mark, signIn, army: true, sameName: false, error,
    };
  });
}

function overrideOf(overrides, key) {
  const o = overrides instanceof Map ? overrides.get(key) : (isObj(overrides) && Object.hasOwn(overrides, key) ? overrides[key] : null);
  return isObj(o) ? o : {};
}

// Satirdan party:create yuku (op adi haric). groupIds: satirin kabine kimlikleri (cagiran cozer). factionId tasiyan satir
// (armyRows) var olan orduya baglanir.
export function bulkCreatePayload(row, { reqId = '', role = 'delegate', canEdit = false, groupIds = [] } = {}) {
  return {
    reqId,
    name: row.name,
    color: row.color,
    account: row.signIn ? { username: row.username, password: row.password, role, canEdit: role === 'delegate' && !!canEdit, groupIds: [...groupIds] } : null,
    group: null,
    faction: row.factionId ? { id: row.factionId } : row.army ? {} : null,
    relations: {},
    legend: false,
  };
}

// Verilen ordularin butun ciftleri icin faction:relations satirlari ("hepsi birbirine Dusman")
export function allPairs(factionIds, relation) {
  const uniq = [...new Set(ids(factionIds))];
  const out = [];
  for (let i = 0; i < uniq.length; i++) for (let j = i + 1; j < uniq.length; j++) out.push({ a: uniq[i], b: uniq[j], relation });
  return out;
}

export { relationKey };

// ---------------------------------------------------------------- renk yayilimi (tasarim 6)

// Ikon tarafin rengini hala tasiyor mu (etikete bagli ya da elle boyanmis ikon tasimaz)?
export function followsColor(item, factionId, color) {
  if (!isObj(item) || item.type !== 'marker' || item.factionId !== factionId || !isObj(item.icon)) return false;
  return !item.icon.paletteId && normalizeHex(item.icon.color) === normalizeHex(color);
}

// SPEC-v37 2.8, SPEC-v38 5 ve Kisim 2: ok, cizgi, alan ve menzil (metin degil) taraf rengini style'a kopyalar; factionId yazilmaz.
export const PARTY_STYLE_TYPES = Object.freeze(['polygon', 'line', 'arrow', 'circle']);
export const takesPartyStyle = (item) => isObj(item) && PARTY_STYLE_TYPES.includes(item.type);

// Tarafin rengine boyanan stil alanlari (tek oge paneli public/js/icons.js partyColorSpec ile ayni): etiket bagi, ikinci renk,
// desen, yazi ve kenar rengi bosalir; opaklik ve kalinlik yamaya girmez, korunur
export function partyStyle(color) {
  return { paletteId: '', color: normalizeHex(color, NEUTRAL_PARTY_COLOR), color2: '', pattern: 'solid', fg: '', border: '' };
}

// Stil tek renkli mi (etiketsiz, desensiz, ikinci renksiz)? Degilse taraf cipi ozel renk sayar
export const flatStyle = (st) => isObj(st) && !st.paletteId && (st.pattern || 'solid') === 'solid' && !normalizeHex(st.color2);
// Boyanmamis ulke, il ya da devlet: notr gri ve dolgusu yok. Rengi gri olan tarafin sayilmaz
const LAND_GREY = '#94a3b8'; // party-paint.js PLAIN_STYLE.color
const BARE_GREYS = ['', LAND_GREY, NEUTRAL_PARTY_COLOR];
export const bareLand = (st) => BARE_GREYS.includes(normalizeHex(st.color)) && !((Number(st.fillOpacity) || 0) > 0.01);
const isStateArea = (item) => item.type === 'polygon' && item.kind === 'state';

// Taraflar sirasinda bu rengi tasiyan ilk ordunun kimligi ya da null
function firstOfColor(factions, hex) {
  let best = null;
  for (const f of list(factions)) if (normalizeHex(f.color) === hex && (!best || orderOf(f) < orderOf(best))) best = f;
  return best && best.id;
}

// Stilin izledigi taraf; paneldeki Taraf cipi ve renk degisikligi (party-paint.js partyRecolor) ayni kurali okur. Rengi bir
// ordunun rengine esit, etiketsiz, duz ve tek renkli ise o ordunun kimligi (esit renkte Taraflar sirasinda once gelen); notr
// gri her zaman '' (tarafsiz; tarafin kendi rengi gri olsa da); ozel renkte null
export function styleParty(item, factions) {
  if (!isObj(item) || !flatStyle(item.style)) return null;
  const hex = normalizeHex(item.style.color);
  if (hex === NEUTRAL_PARTY_COLOR || (isStateArea(item) && bareLand(item.style))) return '';
  return hex ? firstOfColor(factions, hex) : null;
}

// Ayni soru ulke ve ilin stili icin: boyanmamissa '' (tarafsiz)
export function landParty(style, factions) {
  if (!isObj(style)) return '';
  if (!flatStyle(style)) return null;
  if (bareLand(style)) return '';
  const hex = normalizeHex(style.color);
  return firstOfColor(factions, hex) || (!hex || hex === LAND_GREY ? '' : null);
}

// Renk degisince boyanacak ve oldugu gibi kalacak ikonlar: { follow, manual, tooBig }. tooBig: adim geri al tavanini asiyor.
// size false: yalniz sayilar (boy hesaplanmaz)
export function recolorCounts(state, factionId, { size = true } = {}) {
  const f = list(state && state.factions).find((x) => x.id === factionId);
  const out = { follow: 0, manual: 0, tooBig: false };
  if (!f) return out;
  for (const it of list(state.items)) {
    if (it.factionId !== factionId) continue;
    if (followsColor(it, factionId, f.color)) out.follow++; else out.manual++;
  }
  out.tooBig = size && recolorStepBytes(state, factionId) > UNDO_STEP_BYTES;
  return out;
}

// party:update'in bir giriste degistirdigi alanlar (geri al adimi yalniz bunlari tasir, profil nesnesini degil): ad ve renk
// ayri kayit. [{ id, field: 'displayName'|'color', before, after, en?, with? }]. en: [onceki, sonraki] Ingilizce ad (adin
// parcasi: iki dil birlikte yazilir); with: o an girise bagli oteki ordular. Bicimi bozuk (elle duzenlenmis) eski renk bos
// yazilir: gecmis dosyasi onu okuyamazdi; geri alinca renk alani bosalir.
export function signInEntries(before, after, others = []) {
  const str = (v) => (typeof v === 'string' ? v : '');
  const tone = (v) => (SIGN_COLOR_RE.test(str(v)) ? v : '');
  const also = others.length ? { with: [...others] } : {};
  const en = [str(before.displayNameEn), str(after.displayNameEn)];
  const out = [];
  if (str(before.displayName) !== str(after.displayName) || en[0] !== en[1]) {
    out.push({ id: before.id, field: 'displayName', before: str(before.displayName), after: str(after.displayName), ...(en[0] || en[1] ? { en } : {}), ...also });
  }
  if (str(before.color) !== str(after.color)) out.push({ id: before.id, field: 'color', before: tone(before.color), after: tone(after.color), ...also });
  return out;
}

// Giris bu rengi tasiyor mu? Rengi yazilmamis ya da bozuk eski kayit masada gri gorunur (partyCards ile ayni kural)
export const signInHasColor = (p, color) => normalizeHex(p.color, FALLBACK_COLOR) === color;

// Orduya bagli, hamlenin hic dokunmadigi girisler (geri al adiminin rest alani). touched: Set(profil kimligi)
export function restOf(state, factionId, touched) {
  return [...partyIndex(state).links].filter(([id, linked]) => linked.includes(factionId) && !touched.has(id)).map(([id]) => id);
}

// Hamleden sonra eklenen ya da baglanan (known disinda) girislerden karti bu ordu olup hala hamlenin ucundaki (was) adi ya da
// rengi tasiyanlar: { name?, nameEn?, byHand?, color? }. now: ordunun yeni hali. byHand: kartta ad icin "Eşitle" satiri yok.
export function strandedSignIns(state, was, now, known) {
  const ix = partyIndex(state);
  const card = [...ix.links].filter(([, linked]) => linked[0] === now.id).map(([id]) => ix.profiles.get(id));
  const added = card.filter((p) => !known.has(p.id));
  const out = {};
  const named = text(was.name) !== text(now.name) && added.find((p) => text(p.displayName) === text(was.name));
  if (named) {
    out.name = named.displayName;
    if (named.displayNameEn) out.nameEn = named.displayNameEn;
    if (card.length > 1) out.byHand = true;
  }
  const colored = was.color !== now.color ? added.filter((p) => signInHasColor(p, was.color)).length : 0;
  if (colored) out.color = colored;
  return out;
}

// Girisin bagli oldugu oteki ordularin kimlikleri (geri alirken araya yeni bir ordu girdiyse girise dokunulmaz)
export function otherArmies(state, profileId, factionId) {
  return list(state && state.factions)
    .filter((f) => f.id !== factionId && isObj(f.parties) && ids(f.parties.profiles).includes(profileId)).map((f) => f.id);
}

// Renk adiminin boyu: server/undo.js stepBytes ile ayni kalemler (v24 duzeltme S-7). Goren listesi yalniz gercekten goren
// girisler icin sayilir; herkese acik ikonda liste tutulmaz. Rengi izleyen girisler (server/ops-party.js updateParty ile ayni
// kural: karti bu ordu ve rengi hala ordununki) ve izlemeyenlerin kimligi (restOf) de sayilir. worn: shared/party-paint.js partyRecolor.
export function recolorStepBytes(state, factionId, worn = []) {
  const f = list(state && state.factions).find((x) => x.id === factionId);
  if (!f) return 0;
  const layers = new Map(list(state.layers).map((l) => [l.id, l]));
  const viewers = list(state.profiles).filter((p) => !isAdmin(p));
  const ent = (before, after) => undoObjectBytes(before) + undoAfterBytes(before, after) + 64;
  const color = f.color === '#000000' ? '#ffffff' : '#000000'; // her rengin boyu ayni; yalniz bugunkunden farkli olmali
  let bytes = 256 + ent(f, { ...f, color });
  const tag = tagOf(state, f);
  if (tag) bytes += ent(tag, { ...tag, color });
  for (const [it, next] of [...list(state.items).filter((x) => followsColor(x, factionId, f.color)).map((x) => [x, { ...x, icon: { ...x.icon, color } }]),
    ...worn.map((x) => [x.before, x.after])]) {
    bytes += ent(it, next);
    const layer = layers.get(it.layerId) || null;
    if (effectiveVisibility(it, layer).mode === 'public') continue;
    bytes += viewers.filter((p) => canSeeEntity(p, it, layer)).length * 80;
  }
  const ix = partyIndex(state);
  for (const [id, linked] of ix.links) {
    const p = ix.profiles.get(id);
    if (!linked.includes(factionId)) continue;
    const follows = linked[0] === factionId && signInHasColor(p, f.color);
    if (!follows) bytes += UNDO_REST_BYTES;
    else for (const e of signInEntries(p, { ...p, color }, linked.slice(1))) bytes += undoSignBytes(e);
  }
  return bytes;
}

// ---------------------------------------------------------------- gorunurluk (tasarim 5)

// party:joinVisibility: bu ikon from girisinden to girisine nasil kopyalanir? '' kopyalanmaz | 'plain' oldugu gibi |
// 'intel' istihbaratla acilmis (acilis listesi de kopyalanir: tahmini sayi). to: profil nesnesi; layer: ogenin katmani.
// to ikonu zaten goruyorsa dokunulmaz (kesin sayisi tahminiye dusmesin, sayim da sismesin).
export function joinKind(item, fromId, to, layer = null) {
  if (!isObj(item) || !to || fromId === to.id) return '';
  const inIntel = (id) => isObj(item.intel) && ids(item.intel.profiles).includes(id);
  if (effectiveVisibility(item, layer).mode === 'public') return inIntel(fromId) && !inIntel(to.id) ? 'intel' : '';
  const v = normalizeVisibility(item.visibility);
  if (v.mode !== 'custom' || !v.allowedProfiles.includes(fromId)) return '';
  if (canSeeEntity(to, item, layer)) return '';
  return inIntel(fromId) ? 'intel' : 'plain';
}

// Kutunun sayilari: { plain, intel, notes } (notes: aciklamasi da acilan istihbaratli ikonlar; kaynak girisin gordugu).
// groupIds: henuz eklenmemis girisin secilen kabineleri (onlarla zaten gorecegi ikon sayilmaz)
export function joinCounts(state, fromId, toId, { groupIds = [] } = {}) {
  const to = list(state && state.profiles).find((p) => p.id === toId) || { id: toId || ' ', role: 'delegate', groupIds: ids(groupIds) };
  const layers = new Map(list(state && state.layers).map((l) => [l.id, l]));
  const out = { plain: 0, intel: 0, notes: 0 };
  for (const it of list(state && state.items)) {
    const kind = joinKind(it, fromId, to, layers.get(it.layerId) || null);
    if (!kind) continue;
    out[kind]++;
    if (kind === 'intel' && intelNotesOf(it).profiles.includes(fromId)) out.notes++;
  }
  return out;
}

// Bu kabinelerle eklenen yeni girisin HEMEN gorecegi, kabinesiz goremeyecegi kayitlar:
// { items, countries, bulletins, lastSeen, total (items + countries) }
export function groupOpens(state, groupIds) {
  const layers = new Map(list(state && state.layers).map((l) => [l.id, l]));
  const bare = { id: ' ', role: 'delegate', groupIds: [] };
  const member = { ...bare, groupIds: ids(groupIds) };
  const opens = (e) => {
    const layer = layers.get(e.layerId) || null;
    return canSeeEntity(member, e, layer) && !canSeeEntity(bare, e, layer);
  };
  const items = list(state && state.items).filter(opens).length;
  const countries = Object.values(isObj(state && state.countries) ? state.countries : {}).filter((ov) => isObj(ov) && !ov.draftOnly && opens(ov)).length;
  const bulletins = list(state && state.bulletins).filter((b) => viewOfBulletin(member, b) && !viewOfBulletin(bare, b)).length;
  const lastSeen = lastSeenFor(member, state && state.lastSeen).length;
  return { items, countries, bulletins, lastSeen, total: items + countries };
}

// "Secili taraflar" listesinin satirlari (tasarim 5): girisi olan her kart icin bir satir. profileIds: o an isaretli kimlikler;
// item: istihbarat listesine bakilacak oge (yoksa null). Doner: [{ card, accounts: [{ id, name, nameEn, checked, readOnly }],
//   on, total, state: 'all'|'some'|'none', canToggle, locked: '' | 'intel' | 'elsewhere' }]
// Uc durumlu kutu yalniz kartin kendi girislerini sayar. locked 'intel': ogede istihbaratla acilmis bir girisi var, toplu
// isaret kapali (kesin sayi acilmasin), girisler tek tek secilir. 'elsewhere': girisleri baska kartta tam; burada salt okunur.
// Sonradan eklenen giris kendiliginden isaretlenmez: satir 'some' ("2/3 giris") olur.
export function visibilityRows(state, { profileIds = [], item = null, lang = 'tr' } = {}) {
  const marked = new Set(ids(profileIds));
  const intel = new Set(isObj(item) && isObj(item.intel) ? ids(item.intel.profiles) : []);
  return partyCards(state, { lang }).filter((c) => c.accounts.length || c.alsoSees.length).map((card) => {
    const row = (a, readOnly) => ({ id: a.id, name: a.name, nameEn: a.nameEn, checked: marked.has(a.id), readOnly });
    const on = card.accounts.filter((a) => marked.has(a.id)).length;
    const total = card.accounts.length;
    const locked = !total ? 'elsewhere' : card.accounts.some((a) => intel.has(a.id)) ? 'intel' : '';
    return {
      card,
      accounts: [...card.accounts.map((a) => row(a, false)), ...card.alsoSees.map((a) => row(a, true))],
      on,
      total,
      state: !on ? 'none' : on === total ? 'all' : 'some',
      canToggle: !locked,
      locked,
    };
  });
}

// Satirin toplu kutusu: yeni kimlik listesi (oteki kimlikler sirasiyla kalir). Kilitli satir hicbir sey degistirmez.
export function togglePartyVisibility(profileIds, row, on) {
  const cur = ids(profileIds);
  if (!row || !row.canToggle) return cur;
  const own = row.accounts.filter((a) => !a.readOnly).map((a) => a.id);
  return on ? [...new Set([...cur, ...own])] : cur.filter((id) => !own.includes(id));
}

// intel:conceal { itemId, factionId } onayi (E19): ayni acilisi bu geri almayla kaybeden oteki taraflar (ortak giris ya da
// ortak kabine). Doner: [{ factionId, name, profiles, groups }]
export function concealAlso(state, item, factionId) {
  const factions = sortedFactions(state);
  const partiesOf = (f) => (f && isObj(f.parties) ? f.parties : {});
  const mine = partiesOf(factions.find((f) => f.id === factionId));
  const intel = isObj(item) && isObj(item.intel) ? item.intel : {};
  const drop = (k) => ids(intel[k]).filter((id) => ids(mine[k]).includes(id));
  const profiles = drop('profiles');
  const groups = drop('groups');
  return factions.filter((f) => f.id !== factionId).map((f) => ({
    factionId: f.id,
    name: text(f.name),
    profiles: ids(partiesOf(f).profiles).filter((id) => profiles.includes(id)),
    groups: ids(partiesOf(f).groups).filter((id) => groups.includes(id)),
  })).filter((x) => x.profiles.length || x.groups.length);
}

// ---------------------------------------------------------------- silme, ayirma ve donus sayilari (tasarim 9, 11)

// Once bir tarafin girisi olup sonra hicbirinin olmayan girisler (E10; kayit noktasina donus). Silinen giris sayilmaz.
export function unlinkedSignIns(before, after) {
  const now = partyIndex(after);
  return [...partyIndex(before).links.keys()].filter((id) => now.profiles.has(id) && !now.links.has(id));
}

// Bu kimliklere ({ profiles, groups }) istihbaratla acik ikonlarin kimlikleri
export function intelItemsOf(state, parties) {
  const ps = new Set(ids(parties && parties.profiles));
  const gs = new Set(ids(parties && parties.groups));
  return list(state && state.items).filter((it) => isObj(it.intel)
    && (ids(it.intel.profiles).some((id) => ps.has(id)) || ids(it.intel.groups).some((id) => gs.has(id)))).map((it) => it.id);
}

// Bu girise kendi kimligiyle acilmis oge ve ulke sayisi (giris silinince yeni girise gecmez)
export function openedTo(state, profileId) {
  const mine = (e) => {
    const v = normalizeVisibility(e.visibility);
    return v.mode === 'custom' && v.allowedProfiles.includes(profileId);
  };
  return list(state && state.items).filter(mine).length
    + Object.values(isObj(state && state.countries) ? state.countries : {}).filter((ov) => isObj(ov) && mine(ov)).length;
}
