// Zorby Map ortak veri semasi. Sunucu (Node) ve istemci (tarayici) ayni dosyayi kullanir.
// Tarayicida /shared/schema.js adresinden ES modul olarak yuklenir.
// Kurallar: docs/SPEC.md + docs/SPEC-v2.md (iki dil, anlamsiz renk sistemi, NATO'suz birim sembolleri).
import { bilingualError } from './i18n.js';
import { unitCategory, TARGET_CLASSES, RELATIONS, DEFAULT_RELATION, relationKey } from './units.js';
import { isProvinceCode, isOwnerValue } from './admin1.js';
import { EMBARKED_LINES_MAX, AIR_WING_MAX_LIMIT } from './airwing.js';
import { normalizeCommand, normalizeOrder } from './command-base.js';
import { BATTLE_SIDE_MAX } from './battle-limits.js';
import { normalizeEconomy } from './economy.js';
import { normalizeShares } from './share-entry.js';

export const APP_NAME = 'Zorby Map';

export const ITEM_TYPES = ['marker', 'polygon', 'line', 'arrow', 'circle', 'label'];
export const ROLES = ['admin', 'delegate', 'observer'];
export const VIS_MODES = ['inherit', 'public', 'admin', 'custom'];

export const ROLE_LABELS = {
  admin: { label: 'Kriz Masası (Admin)', labelEn: 'Crisis Staff (Admin)' },
  delegate: { label: 'Delege', labelEn: 'Delegate' },
  observer: { label: 'Gözlemci', labelEn: 'Observer' },
};

// Birlik buyuklugu. short/shortEn: sembol ustundeki rozet metni (NATO isaretleri kullanilmaz).
export const ECHELONS = [
  { key: 'none', label: 'Belirtilmemiş', labelEn: 'Unspecified', short: '', shortEn: '' },
  { key: 'team', label: 'Tim / Mürettebat', labelEn: 'Team / Crew', short: 'Tim', shortEn: 'Tm' },
  { key: 'squad', label: 'Manga', labelEn: 'Squad', short: 'Mng', shortEn: 'Sqd' },
  { key: 'platoon', label: 'Takım', labelEn: 'Platoon', short: 'Tkm', shortEn: 'Plt' },
  { key: 'company', label: 'Bölük', labelEn: 'Company', short: 'Blk', shortEn: 'Coy' },
  { key: 'battalion', label: 'Tabur', labelEn: 'Battalion', short: 'Tbr', shortEn: 'Bn' },
  { key: 'regiment', label: 'Alay', labelEn: 'Regiment', short: 'Alay', shortEn: 'Rgt' },
  { key: 'brigade', label: 'Tugay', labelEn: 'Brigade', short: 'Tuğ', shortEn: 'Bde' },
  { key: 'division', label: 'Tümen', labelEn: 'Division', short: 'Tüm', shortEn: 'Div' },
  { key: 'corps', label: 'Kolordu', labelEn: 'Corps', short: 'Kol', shortEn: 'Corps' },
  { key: 'army', label: 'Ordu', labelEn: 'Army', short: 'Ordu', shortEn: 'Army' },
];

export const STATUSES = [
  { key: 'active', label: 'Aktif', labelEn: 'Active' },
  { key: 'damaged', label: 'Hasarlı', labelEn: 'Damaged' },
  { key: 'disorganized', label: 'Dağınık', labelEn: 'Disorganized' },
  { key: 'destroyed', label: 'İmha Edildi', labelEn: 'Destroyed' },
  { key: 'unverified', label: 'Doğrulanmamış (???)', labelEn: 'Unverified (???)' },
  { key: 'planned', label: 'Planlanan', labelEn: 'Planned' },
];

// Renk desenleri. Renk anlam tasimaz: dost/dusman/tarafsiz kavrami YOK.
export const PATTERNS = [
  { key: 'solid', label: 'Düz', labelEn: 'Solid' },
  { key: 'split', label: 'Çapraz bölünmüş', labelEn: 'Diagonal split' },
  { key: 'stripe', label: 'Şeritli', labelEn: 'Striped' },
  { key: 'ring', label: 'Halkalı', labelEn: 'Ringed' },
  { key: 'hatch', label: 'Taralı', labelEn: 'Hatched' },
  { key: 'cross', label: 'Kafes', labelEn: 'Crosshatch' },
  { key: 'dots', label: 'Noktalı', labelEn: 'Dotted' },
];
const PATTERN_KEYS = PATTERNS.map((p) => p.key);

export const LIMITS = {
  title: 200,
  description: 20000,
  url: 2000,
  name: 120,
  username: 64,
  password: 200,
  coords: 200000, // bir ogedeki en fazla koordinat cifti
  palette: 300,
  // savas simulasyonu (SPEC-v5 1)
  factions: 100,
  unitTypes: 500,
  forceLines: 60,
  forceCount: 10000000,
  multiplierMin: 0.1,
  multiplierMax: 5,
  rangeKm: 20000,
  battles: 50,
  battleTotals: 500, // SPEC-v44 1.6: 50 raporun disina dusen uygulanmis catismalarin kucuk toplam satirlari
  notes: 2000,
};

const ID_ALPHABET = 'abcdefghijkmnopqrstuvwxyz23456789';
const ID_RE = /^[a-z]+_[a-z0-9]{6,24}$/;

export function randomString(len, alphabet = ID_ALPHABET) {
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  let s = '';
  for (let i = 0; i < len; i++) s += alphabet[bytes[i] % alphabet.length];
  return s;
}

export function newId(prefix) {
  return `${prefix}_${randomString(12)}`;
}

// Katilim kodu: karisan harfler (0/O, 1/I) yok, 32 harf (bayt % 32 esit dagilir). 22 Kasim 2026 karari (R-3): yeni
// komitelerde 8 karakter (32^8, yaklasik 1,1 trilyon). Eski 6 karakterli kodlar aynen calisir: kod hicbir yerde
// uzunluguna gore dogrulanmaz, buyuk harfe cevrilip birebir aranir.
export const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const JOIN_CODE_LENGTH = 8;
export function joinCode() {
  return randomString(JOIN_CODE_LENGTH, JOIN_CODE_ALPHABET);
}
// 22 Kasim 2026 oncesi komitelerin kod uzunlugu (bu kodlar degismez, aynen calisir)
export const LEGACY_JOIN_CODE_LENGTH = 6;
// Arayuzdeki kod alanlarinin maxlength'i (duzeltme 1. gecis, R-1). Tarayici yapistirirken satir sonlarini bosluga cevirip
// metni bu sinira gore keser, harf disi karakterler ancak sonra silinir: davet penceresindeki harf kutularindan
// kopyalanan kodda her harfin arasinda satir sonu gelir. Sunucu kodu str(..., 16), trim ve buyuk harfle isler.
export const JOIN_CODE_INPUT_MAX = 40;
// Giris ekraninda kod yazilirken sorgu (lookup) yalniz eski ya da yeni kod uzunlugunda ve daha uzun girdide yapilir;
// 4, 5 ve 7 karakterde "bulunamadi" ipucu dogru yazan delegeyi yaniltirdi (duzeltme 1. gecis, R-3).
export function joinCodeLookupWanted(code) {
  const n = String(code == null ? '' : code).length;
  return n === LEGACY_JOIN_CODE_LENGTH || n >= JOIN_CODE_LENGTH;
}

// ---------------------------------------------------------------- yardimcilar

function str(v, max, fallback = '') {
  if (v === undefined || v === null) return fallback;
  // Bozuk nesne ({ toString: -1 }) String() ile TypeError atar: o zaman varsayilan (sunucu genel denetimi D-1)
  try { return String(v).slice(0, max); } catch { return fallback; }
}

function num(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

// num gibi; ama null, bos ya da yalniz bosluk olan metin ve sayi/metin disi deger (true, dizi) EKSIK sayilir ve varsayilana
// doner. Number(null) ve Number('') 0 verir: bos sayi kutusu cephaneyi ya da sivil kaybi sessizce 0 yapmasin. Motorun
// normalizeBalance'i (shared/strike.js) bu degerleri ayni bicimde varsayilan sayar (SPEC-v6 denetimi, bulgu 7).
function numOpt(v, min, max, fallback) {
  if (typeof v === 'number') return num(v, min, max, fallback);
  if (typeof v === 'string' && v.trim() !== '') return num(v, min, max, fallback);
  return fallback;
}

// #rgb / #rrggbb kabul edilir, #rrggbb olarak dondurulur
export function normalizeHex(v, fallback = '') {
  if (typeof v !== 'string') return fallback;
  let s = v.trim();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) s = '#' + s.slice(1).split('').map((c) => c + c).join('');
  if (/^#[0-9a-fA-F]{8}$/.test(s)) s = s.slice(0, 7);
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : fallback;
}

function idList(v) {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x) => typeof x === 'string' && x.length < 64))];
}

function keepId(raw, prefix) {
  return typeof raw === 'string' && ID_RE.test(raw) ? raw : newId(prefix);
}

// "Birlikte yayinlanacak" baglar (D V-3): bolme, birlestirme ve Toprak aktarla birlikte degisen ulke ve ogeler.
// Girdi [{ entityKind?|kind: 'country'|'item', id, hide?: true }]; cikti [{ kind, id, hide?: true }]. Tur `entityKind`
// ile de gelebilir (istemcinin op yardimcisi `kind`i islem adi icin kullanir); ikisi birden varsa entityKind kazanir.
// Ulke icin id ulke kodu (buyuk harf), oge icin oge kimligi. Gecersizler atlanir, tekrarlar tek kez tutulur
// (tekrarlardan birinde hide varsa hide kalir), en fazla LINKED_MAX. self: { kind, id } varligin kendisine bag atilmaz.
// hide: yalniz ulke bagi icin (son-kabul O-3): publish:linked bu ulkeye ayni gorunurlukle birlikte hidden:true uygular,
// boylece birlestirmede hedef ulke yayina kadar delegelerden kaybolmaz. Ogede hidden alani olmadigi icin oge bagindan atilir.
// Yalniz Kriz Masasinin verisidir: delegeye giden durumda silinir (shared/visibility.js redactEntity).
export const LINKED_MAX = 50;
export const LINKED_KINDS = ['country', 'item'];

export function normalizeLinked(v, self = null) {
  if (!Array.isArray(v)) return [];
  const out = [];
  const seen = new Map();
  for (const raw of v) {
    if (out.length >= LINKED_MAX) break;
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') continue;
    const kind = LINKED_KINDS.includes(raw.entityKind) ? raw.entityKind : raw.kind;
    if (!LINKED_KINDS.includes(kind)) continue;
    const id = kind === 'country' ? raw.id.trim().toUpperCase() : raw.id.trim();
    if (kind === 'country' ? !/^[A-Z0-9-]{2,8}$/.test(id) : !ID_RE.test(id)) continue;
    if (self && self.kind === kind && self.id === id) continue;
    const hide = kind === 'country' && raw.hide === true;
    const key = `${kind}:${id}`;
    if (seen.has(key)) {
      if (hide) seen.get(key).hide = true;
      continue;
    }
    const ref = hide ? { kind, id, hide: true } : { kind, id };
    seen.set(key, ref);
    out.push(ref);
  }
  return out;
}

function isPos(p) {
  return Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])
    && p[0] >= -540 && p[0] <= 540 && p[1] >= -90 && p[1] <= 90;
}

function countPositions(c) {
  if (isPos(c)) return 1;
  if (!Array.isArray(c)) return Infinity;
  let n = 0;
  for (const x of c) n += countPositions(x);
  return n;
}

function validCoords(type, c) {
  switch (type) {
    case 'Point': return isPos(c);
    case 'LineString': return Array.isArray(c) && c.length >= 2 && c.every(isPos);
    case 'Polygon': return Array.isArray(c) && c.length >= 1 && c.every((r) => Array.isArray(r) && r.length >= 4 && r.every(isPos));
    case 'MultiPolygon': return Array.isArray(c) && c.length >= 1 && c.every((p) => validCoords('Polygon', p));
    case 'MultiLineString': return Array.isArray(c) && c.length >= 1 && c.every((l) => validCoords('LineString', l));
    default: return false;
  }
}

export function normalizeGeometry(g, allowedTypes) {
  if (!g || typeof g !== 'object') throw bilingualError('Geometri eksik', 'Geometry is missing');
  if (!allowedTypes.includes(g.type)) {
    const gt = str(g.type, 40);
    throw bilingualError(`${gt} geometrisi bu öğe için geçersiz`, `${gt} geometry is not valid for this item`);
  }
  if (!validCoords(g.type, g.coordinates)) throw bilingualError('Geçersiz koordinatlar', 'Invalid coordinates');
  if (countPositions(g.coordinates) > LIMITS.coords) throw bilingualError('Geometri çok büyük', 'Geometry is too large');
  const round = (c) => (isPos(c) ? [Math.round(c[0] * 1e6) / 1e6, Math.round(c[1] * 1e6) / 1e6] : c.map(round));
  return { type: g.type, coordinates: round(g.coordinates) };
}

const GEOMETRY_FOR_TYPE = {
  marker: ['Point'],
  label: ['Point'],
  circle: ['Point'],
  polygon: ['Polygon', 'MultiPolygon'],
  line: ['LineString', 'MultiLineString'],
  arrow: ['LineString'],
};

// ---------------------------------------------------------------- gorunurluk

// Gorunurluk modeli:
//   mode 'inherit' : ogenin bagli oldugu katmanin gorunurlugunu kullanir (ogeler icin varsayilan)
//   mode 'public'  : herkes gorur
//   mode 'admin'   : yalniz Kriz Masasi (admin rolu) gorur
//   mode 'custom'  : yalniz allowedProfiles ve allowedGroups icindekiler (+ adminler) gorur
// isPublic alani istekteki JSON ornegiyle uyum icin her zaman mode'dan turetilir.
export function normalizeVisibility(v, { forLayer = false, fallbackMode } = {}) {
  const def = fallbackMode || (forLayer ? 'admin' : 'inherit');
  let mode = v && VIS_MODES.includes(v.mode) ? v.mode : null;
  if (!mode && v && typeof v === 'object') {
    // istekteki eski bicim: { isPublic, adminOnly, allowedProfiles, allowedGroups }
    if (v.isPublic === true) mode = 'public';
    else if (v.adminOnly === true) mode = 'admin';
    else if ((v.allowedProfiles && v.allowedProfiles.length) || (v.allowedGroups && v.allowedGroups.length)) mode = 'custom';
  }
  if (!mode) mode = def;
  if (forLayer && mode === 'inherit') mode = 'admin';
  const allowedProfiles = idList(v && v.allowedProfiles);
  const allowedGroups = idList(v && v.allowedGroups);
  return { mode, isPublic: mode === 'public', allowedProfiles, allowedGroups };
}

// ---------------------------------------------------------------- renk

// Eski (v1) taraf alanindan gelen veriyi renge cevirmek icin; yeni veride affiliation YOKTUR.
const LEGACY_AFFILIATION_COLOR = { friend: '#2563eb', hostile: '#dc2626', neutral: '#16a34a', unknown: '#eab308', custom: '#9333ea' };

// ColorSpec: { paletteId, color, color2, pattern, fg, border } (docs/SPEC-v2.md B2)
// null ve nesne olmayan girdi bos nesne sayilir (SPEC-v11 G-6): varsayilan parametre yalniz undefined icin calisir;
// `style: null` tasiyan oge beklenmeyen hata verip ice aktarmada sessizce dusuyordu.
const plainSpec = (s) => (s && typeof s === 'object' && !Array.isArray(s) ? s : {});

export function normalizeColorSpec(s = {}, fallbackColor = '#dc2626') {
  s = plainSpec(s);
  return {
    paletteId: typeof s.paletteId === 'string' && ID_RE.test(s.paletteId) ? s.paletteId : '',
    color: normalizeHex(s.color, fallbackColor),
    color2: normalizeHex(s.color2, ''),
    pattern: PATTERN_KEYS.includes(s.pattern) ? s.pattern : 'solid',
    fg: normalizeHex(s.fg, ''),
    border: normalizeHex(s.border, ''),
  };
}

// Oge stili = ColorSpec + cizgi/dolgu ayarlari.
// polygon/circle: color dolgu, border kontur. line/arrow: color govde, color2 ikinci ince cizgi.
// label: color metin, color2 hale.
export function normalizeStyle(s = {}, type = 'polygon') {
  s = plainSpec(s);
  const isLine = type === 'line' || type === 'arrow';
  const isArea = type === 'polygon' || type === 'circle';
  const legacy = { ...s };
  // v1 bicimi: { color: kontur, fillColor: dolgu, textColor, haloColor }
  if (isArea && legacy.fillColor && !legacy.border) { legacy.border = legacy.color; legacy.color = legacy.fillColor; }
  if (type === 'label') {
    if (legacy.textColor && !legacy.color) legacy.color = legacy.textColor;
    if (legacy.haloColor && !legacy.color2) legacy.color2 = legacy.haloColor;
  }
  const fallback = isLine ? '#f59e0b' : type === 'label' ? '#f8fafc' : '#dc2626';
  return {
    ...normalizeColorSpec(legacy, fallback),
    fillOpacity: num(s.fillOpacity, 0, 1, type === 'circle' ? 0.12 : 0.3),
    opacity: num(s.opacity, 0, 1, 1),
    weight: num(s.weight, 0, 20, isLine ? 3 : 2),
    dashArray: str(s.dashArray, 40, type === 'circle' ? '6 6' : ''),
    fontSize: num(s.fontSize, 8, 72, 14),
  };
}

export const ICON_SHAPES = ['circle', 'square', 'diamond', 'pin', 'none'];

// Ikon anahtari: 'mm:<id>' My Maps yeni set, 'mmo:<id>' My Maps eski set, 'zm:<ad>' Zorby ozel sembolu.
// Oneksiz eski anahtarlar (v1: 'pin', 'infantry'...) 'zm:' sayilir.
export function normalizeIconKey(k) {
  const s = str(k, 64, '').trim();
  if (/^mm:\d{1,5}$/.test(s) || /^mmo:\d{1,5}$/.test(s) || /^zm:[a-z0-9_-]{1,48}$/.test(s)) return s;
  if (/^[a-z0-9_-]{1,48}$/.test(s)) return 'zm:' + s;
  return 'mm:1899';
}

export function normalizeIcon(i = {}) {
  i = plainSpec(i);
  const legacyColor = LEGACY_AFFILIATION_COLOR[i.affiliation];
  return {
    key: normalizeIconKey(i.key),
    shape: ICON_SHAPES.includes(i.shape) ? i.shape : 'circle',
    echelon: ECHELONS.some((e) => e.key === i.echelon) ? i.echelon : 'none',
    size: num(i.size, 16, 96, 36),
    headquarters: !!i.headquarters,
    ...normalizeColorSpec({ ...i, color: i.color || legacyColor }, '#64748b'),
  };
}

// Renk etiketi (paleti) girdisi. Kriz Masasi adlandirir: "Hizbullah", "Amal Milisleri"...
export function normalizePaletteEntry(raw = {}, order = 0) {
  return {
    id: keepId(raw.id, 'c'),
    name: str(raw.name, LIMITS.name, ''),
    nameEn: str(raw.nameEn, LIMITS.name, ''),
    description: str(raw.description, LIMITS.description, ''),
    descriptionEn: str(raw.descriptionEn, LIMITS.description, ''),
    color: normalizeHex(raw.color, '#64748b'),
    color2: normalizeHex(raw.color2, ''),
    pattern: PATTERN_KEYS.includes(raw.pattern) ? raw.pattern : 'solid',
    fg: normalizeHex(raw.fg, ''),
    public: !!raw.public,
    order: Number.isFinite(raw.order) ? raw.order : order,
  };
}

// ---------------------------------------------------------------- varliklar

// Harita ogesi. raw kullanicidan/agdan gelir; ctx.layerIds varsa layerId dogrulanir.
export function normalizeItem(raw, ctx = {}) {
  if (!raw || typeof raw !== 'object') throw bilingualError('Öğe eksik', 'Item is missing');
  const type = raw.type;
  if (!ITEM_TYPES.includes(type)) {
    const ty = str(type, 20);
    throw bilingualError(`Bilinmeyen öğe tipi: ${ty}`, `Unknown item type: ${ty}`);
  }
  const layerId = str(raw.layerId, 64);
  if (ctx.layerIds && !ctx.layerIds.has(layerId)) throw bilingualError('Katman bulunamadı', 'Layer not found');
  const now = Date.now();
  const item = {
    id: keepId(raw.id, 'i'),
    type,
    layerId,
    title: str(raw.title, LIMITS.title, ''),
    titleEn: str(raw.titleEn, LIMITS.title, ''),
    description: str(raw.description, LIMITS.description, ''),
    descriptionEn: str(raw.descriptionEn, LIMITS.description, ''),
    imageUrl: /^https?:\/\//i.test(str(raw.imageUrl, LIMITS.url)) ? str(raw.imageUrl, LIMITS.url) : '',
    status: STATUSES.some((s) => s.key === raw.status) ? raw.status : 'active',
    geometry: normalizeGeometry(raw.geometry, GEOMETRY_FOR_TYPE[type]),
    style: normalizeStyle(raw.style, type),
    visibility: normalizeVisibility(raw.visibility),
    editors: idList(raw.editors), // bu ogeyi tasiyip duzenleyebilecek delege profilleri
    createdBy: str(raw.createdBy, 64, ''),
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: now,
  };
  if (type === 'marker') {
    item.icon = normalizeIcon(raw.icon);
    // Savas alanlari (SPEC-v5 1) yalniz ikonda; bossa alan hic yazilmaz (eski veri ve testlerdeki bicim degismez).
    // Yalniz Kriz Masasinin verisidir: delegeye giden durumda silinir (shared/visibility.js redactEntity).
    if (typeof raw.factionId === 'string' && ID_RE.test(raw.factionId)) item.factionId = raw.factionId;
    const forces = normalizeForces(raw.forces);
    if (forces.length) item.forces = forces;
    if (raw.forcesHidden === true) item.forcesHidden = true;
    // SPEC-v46 1: giderini oteki ulke oder ya da '-' hic kimse; alan yoksa tarafinin ulkesi (shared/party-country.js payerOf)
    if (raw.payer === '-' || isOwnerValue(raw.payer)) item.payer = raw.payer;
    Object.assign(item, normalizeWarExtras(raw));
    Object.assign(item, normalizeCommandFields(raw, item));
    // SPEC-v27 1.6: gizli sira kaydi; command.order ile ayni bicim ve sinirlar. Yukleme kirpmaz (kirpma bolme ve birlesmenin isi)
    const rowOrder = normalizeOrder(raw.rowOrder);
    if (rowOrder) item.rowOrder = rowOrder;
    // SPEC-v35 1.5: ekonomik tesis (yalniz ikonda); yoksa ya da gecersizse alan yazilmaz. Rakamlar delegeye economyView olarak
    // ve yalniz sahibin delegasyonuna gider (shared/visibility.js redactEntity)
    const economy = normalizeEconomy(raw.economy);
    if (economy) item.economy = economy;
    // SPEC-v44 1.7 (D-18): kendiliginden verilen adin delege hali (shared/unit-names.js); ad taraf adiyla baslamiyorsa alan yazilmaz
    const cover = raw.cover && typeof raw.cover === 'object' ? { name: str(raw.cover.name, LIMITS.title, ''), party: str(raw.cover.party, LIMITS.title, '') } : {};
    const coverEn = cover.name ? str(raw.cover.nameEn, LIMITS.title, '') : ''; // SPEC-v48 A2
    if (cover.name && cover.party && item.title.startsWith(`${cover.party} `)) item.cover = { ...cover, ...(coverEn ? { nameEn: coverEn } : {}), ...(typeof raw.cover.f === 'string' && ID_RE.test(raw.cover.f) ? { f: raw.cover.f } : {}) };
  }
  if (type === 'circle') item.radiusKm = num(raw.radiusKm, 0.01, 20000, 100);
  if (type === 'arrow') item.arrowHead = raw.arrowHead === 'both' ? 'both' : 'end';
  if (type === 'polygon') item.kind = ['region', 'state', 'zone'].includes(raw.kind) ? raw.kind : 'region';
  // Bag yoksa alan hic yazilmaz (eski veri ve testlerdeki bicim degismez)
  const linked = normalizeLinked(raw.linked, { kind: 'item', id: item.id });
  if (linked.length) item.linked = linked;
  // SPEC-v31: katman icindeki panel sirasi (shared/list-order.js). Yalniz sonlu sayiysa yazilir; eski ogeye hic eklenmez
  if (typeof raw.listOrder === 'number' && Number.isFinite(raw.listOrder)) item.listOrder = raw.listOrder;
  return item;
}

// SPEC-v25 1.1, 1.5: komutanlik (command), bag (commandId), tahmin tohumu (intelSeed) ve gizli listede kesin sayiyi goren
// kimlikler (forcesFor; yalniz liste gizliyken). Varsayilan hic yazilmaz. Bagin komite duzeyi kurali (hedef, taraf, dongu,
// derinlik) burada bilinmez: shared/command.js pruneLinks.
function normalizeCommandFields(raw, item) {
  const out = {};
  const command = normalizeCommand(raw.command);
  if (command) out.command = command;
  const ref = (v) => typeof v === 'string' && ID_RE.test(v) && v !== item.id;
  if (ref(raw.commandId)) out.commandId = raw.commandId;
  if (ref(raw.intelSeed)) out.intelSeed = raw.intelSeed;
  const forcesFor = item.forcesHidden === true ? normalizeParties(raw.forcesFor) : null;
  if (forcesFor) out.forcesFor = forcesFor;
  return out;
}

// ---------------------------------------------------------------- savas simulasyonu (SPEC-v5 1)

// Faction: Kriz Masasinin kurdugu taraf birligi ("Lübnan Ordusu"). Kullanici icerigi tek kutu: ad tek alandir.
// "Taraf" delege profili demektir, burada kullanilmaz. Renk anlam tasimaz.
export function normalizeFaction(raw = {}, order = 0) {
  const out = {
    id: keepId(raw.id, 'f'),
    name: str(raw.name, LIMITS.name, '').trim(),
    color: normalizeHex(raw.color, '#64748b'),
    description: str(raw.description, LIMITS.description, ''),
    order: Number.isFinite(raw.order) ? raw.order : order,
  };
  // Bu faction'in gozu olan taraflar (SPEC-v6 1): istihbaratla acilan ikon bunlara gosterilir. Bossa alan yazilmaz.
  // Yalniz Kriz Masasinin verisidir (factions listesi delegeye hic gitmez).
  const parties = normalizeParties(raw.parties);
  if (parties) out.parties = parties;
  // Esir defteri (SPEC-v8 2. asama): bu faction'in elindeki, baska faction'lara ait esirler. Bossa alan yazilmaz; kendi
  // kimligi, gecersiz kimlik, 0 ve tekrar atilir. Factionlar delegeye gitmez
  const held = normalizeHeld(raw.held, out.id);
  if (held) out.held = held;
  // v24 lejant bagi: tarafin adini ve rengini tasiyan herkese acik renk etiketi (party:legend). Yalniz varken yazilir;
  // olmayan ya da gizlenen etikete isaret eden bag server/ops.js pruneWarRefs'te duser
  if (typeof raw.tagId === 'string' && ID_RE.test(raw.tagId)) out.tagId = raw.tagId;
  // SPEC-v41 1: tarafin elle secilen ulkesi (ulke kodu ya da devlet ogesi) ya da '-' (ulkesi yok); kendiliginden bulunan yazilmaz
  // (shared/party-country.js)
  if (raw.country === '-' || isOwnerValue(raw.country)) out.country = raw.country;
  return out;
}

export const PRISONERS_MAX = 10000000;

// SPEC-v47 C1: teslim alinan birliklerin haritadan kalkmadan onceki hali (shared/prisoners.js). Yalniz o tarafin birligi olan ikon
function heldUnits(raw, ownerId) {
  const out = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    if (!x || x.type !== 'marker' || x.factionId !== ownerId || out.some((y) => y.id === x.id)) continue;
    try { out.push({ ...normalizeItem(x), updatedAt: Number.isFinite(x.updatedAt) ? x.updatedAt : 0 }); } catch { /* bozuk kayit donemez, sayisi defterde kalir */ }
  }
  return out;
}

export function normalizeHeld(raw, selfId = '') {
  if (!Array.isArray(raw)) return null;
  const out = [];
  const seen = new Set();
  for (const row of raw) {
    if (out.length >= LIMITS.factions) break;
    if (!row || typeof row !== 'object' || typeof row.factionId !== 'string' || !ID_RE.test(row.factionId)) continue;
    if (row.factionId === selfId || seen.has(row.factionId)) continue;
    const count = Math.floor(num(row.count, 0, PRISONERS_MAX, 0));
    if (!(count > 0)) continue;
    seen.add(row.factionId);
    const units = heldUnits(row.units, row.factionId);
    out.push({ factionId: row.factionId, count, ...(units.length ? { units } : {}) });
  }
  return out.length ? out : null;
}

// ---------------------------------------------------------------- savas derinlestirme (SPEC-v6 1)

// Tahkimat turleri. Oranlar oturumun balance ayarindan gelir (trench / network).
export const FORT_KINDS = ['trench', 'network'];
export const VETERANCY_MAX = 3;
export const VETERANCY_LEVELS = [
  { key: 0, label: 'Acemi', labelEn: 'Green' },
  { key: 1, label: 'Tecrübeli', labelEn: 'Trained' },
  { key: 2, label: 'Kıdemli', labelEn: 'Veteran' },
  { key: 3, label: 'Elit', labelEn: 'Elite' },
];
export const BATTLES_MAX = 100000;
export const PARTY_IDS_MAX = 200;

// Profil ve grup kimlik listesi: { profiles: [id], groups: [id] }. Ikisi de bossa null (alan yazilmaz).
export function normalizeParties(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const ids = (x) => idList(x).filter((id) => ID_RE.test(id)).slice(0, PARTY_IDS_MAX);
  const profiles = ids(v.profiles);
  const groups = ids(v.groups);
  return profiles.length || groups.length ? { profiles, groups } : null;
}

// Onarilabilir araclar: [{ typeId, count, readyOn? }]. normalizeForces kurali; sayisi 0 olan satir yazilmaz.
// SPEC-v8 8: readyOn "YYYY-MM-DD" onarimin bitecegi oyun tarihi (denge repairDays > 0 iken battle:apply yazar). Satirlar
// (typeId, readyOn) ciftiyle birlesir; readyOn'suz satirlar bugunku gibi typeId ile. Gecersiz readyOn atilir (hemen onarilir).
// Hicbir satirda readyOn yoksa sonuc normalizeForces'unkiyle birebir ayni.
// Tavan (ogle incelemesi B-1): satir sayisi LIMITS.forceLines'i asarsa tarihli satir atilmaz. En cok satiri olan turun
// tarihi birbirine en yakin iki satiri GEC olan tarihte birlesir (arac erken hazir olmaz, kaybolmaz); tarihsiz satir
// (hemen onarilir) en son birlesir. Yine asarsa (tavandan cok farkli tur) eskisi gibi sonraki turler yazilmaz.
export function normalizeRepairs(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  const byKey = new Map();
  for (const raw of v) {
    if (!raw || typeof raw !== 'object' || typeof raw.typeId !== 'string' || !ID_RE.test(raw.typeId)) continue;
    const count = Math.floor(num(raw.count, 0, LIMITS.forceCount, 0));
    const readyOn = normalizeGameDate(raw.readyOn);
    const key = readyOn ? `${raw.typeId}|${readyOn}` : raw.typeId;
    const row = byKey.get(key);
    if (row) { row.count = Math.min(LIMITS.forceCount, row.count + count); continue; }
    const next = { typeId: raw.typeId, count, ...(readyOn ? { readyOn } : {}) };
    byKey.set(key, next);
    out.push(next);
  }
  // tarihsiz veri: eski kural birebir (sayisi 0 olan satir da tavana sayilirdi, sonra atilirdi)
  if (!out.some((r) => r.readyOn)) return out.slice(0, LIMITS.forceLines).filter((x) => x.count > 0);
  let rows = out.filter((x) => x.count > 0);
  while (rows.length > LIMITS.forceLines) {
    const byType = new Map();
    for (const r of rows) {
      if (!byType.has(r.typeId)) byType.set(r.typeId, []);
      byType.get(r.typeId).push(r);
    }
    let group = null;
    for (const g of byType.values()) if (g.length > 1 && (!group || g.length > group.length)) group = g;
    if (!group) break;
    // tarihsiz satir en erken sayilir; "YYYY-MM-DD" sozluk sirasi tarih sirasidir
    const sorted = [...group].sort((a, b) => (a.readyOn || '').localeCompare(b.readyOn || ''));
    const day = (r) => (r.readyOn ? Date.parse(`${r.readyOn}T00:00:00Z`) : -Infinity);
    let at = 0;
    let best = Infinity;
    for (let i = 0; i + 1 < sorted.length; i++) {
      const gap = day(sorted[i + 1]) - day(sorted[i]);
      if (gap < best) { best = gap; at = i; }
    }
    const early = sorted[at];
    const late = sorted[at + 1];
    late.count = Math.min(LIMITS.forceCount, late.count + early.count);
    rows = rows.filter((r) => r !== early);
  }
  return rows.slice(0, LIMITS.forceLines);
}

// SPEC-v9 1.4: iyilesen yaralilar [{ typeId, count, readyOn? }]. Onarim satiriyla ayni bicim ve ayni kural (readyOn, (typeId,
// readyOn) birlesmesi, ogle incelemesi B-1 tavan birlesmesi): tek yardimci, iki ad
export const normalizeRecovering = normalizeRepairs;

// SPEC-v8 8: oyun tarihine gun ekler ("YYYY-MM-DD" + n gun). Gecersiz tarih null; 9999 yilini asan sonuc 9999-12-31'de durur
export function addGameDays(date, days, opts = {}) {
  const era = opts.settings && opts.settings.era === 'ancient' ? 'ancient'
    : opts.era === 'ancient' ? 'ancient' : 'modern';
  if (era === 'ancient') {
    const normalized = normalizeGameDate(date, { era });
    if (!normalized) return null;
    const raw = Math.trunc(Number(days) || 0);
    if (raw < 0) return '';
    const [y, mo, day] = normalized.split('-').map(Number);
    const dt = new Date(Date.UTC(2000, mo - 1, day));
    dt.setUTCFullYear(y);
    dt.setUTCDate(dt.getUTCDate() + raw);
    const yy = dt.getUTCFullYear();
    if (yy < 1 || yy > 2400) return '';
    const pad = (x, w = 2) => String(x).padStart(w, '0');
    return `${pad(yy, 4)}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
  }
  const d = normalizeGameDate(date);
  if (!d) return null;
  const n = Math.max(0, Math.trunc(Number(days) || 0));
  const [y, mo, day] = d.split('-').map(Number);
  const dt = new Date(Date.UTC(2000, mo - 1, day));
  dt.setUTCFullYear(y);
  dt.setUTCDate(dt.getUTCDate() + n);
  const yy = dt.getUTCFullYear();
  if (yy > 9999) return '9999-12-31';
  const pad = (x, w = 2) => String(x).padStart(w, '0');
  return `${pad(yy, 4)}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

// SPEC-v47 C5: son catismada verilen kaybi yerine koymanin tutari { cost, code: para birimi, f: o gunku tarafi, o: odeyen ulke }; battle:apply
// yazar, birligin kendi tarafindan o ulkenin delegasyonu okur (shared/visibility.js tollView). Masa tutari raporda gorur
function normalizeToll(raw) {
  const cost = raw && typeof raw === 'object' ? Math.round(num(raw.cost, 0, 1e18, 0)) : 0;
  return cost > 0 && typeof raw.f === 'string' && ID_RE.test(raw.f) && isOwnerValue(raw.o) ? { cost, code: str(raw.code, 12, ''), f: raw.f, o: raw.o } : null;
}

// Ikonun SPEC-v6 alanlari. Varsayilan degerdeki alan hic yazilmaz (eski veri ve testlerdeki bicim degismez):
// fort "" , ammo 100, cutOff false, veterancy 0, battles 0, repairs [], intel bos. SPEC-v8 2: shaken (son catismada yani
// kirildi, cekildi) yalniz true iken yazilir.
export function normalizeWarExtras(raw = {}) {
  const out = {};
  if (FORT_KINDS.includes(raw.fort)) out.fort = raw.fort;
  const ammo = Math.round(numOpt(raw.ammo, 0, 100, 100)); // null ve '' eksik: tam cephane
  if (ammo < 100) out.ammo = ammo;
  if (raw.cutOff === true) out.cutOff = true;
  // SPEC-v44 1.5: ikmalsiz gecen gun ve islenen son tarih (shared/siege.js); yalniz ikmal hatti kesikken durur
  const siege = raw.cutOff === true && raw.siege && typeof raw.siege === 'object' ? raw.siege : null;
  const days = siege ? Math.floor(num(siege.days, 0, 3650, 0)) : 0;
  const through = siege ? normalizeGameDate(siege.through) : '';
  if (days > 0 && through) out.siege = { days, through };
  if (raw.shaken === true) out.shaken = true;
  const toll = normalizeToll(raw.toll);
  if (toll) out.toll = toll;
  const vet = Math.round(num(raw.veterancy, 0, VETERANCY_MAX, 0));
  if (vet > 0) out.veterancy = vet;
  const battles = Math.floor(num(raw.battles, 0, BATTLES_MAX, 0));
  if (battles > 0) out.battles = battles;
  const repairs = normalizeRepairs(raw.repairs);
  if (repairs.length) out.repairs = repairs;
  const recovering = normalizeRecovering(raw.recovering); // SPEC-v9 1.4: bos liste yazilmaz
  if (recovering.length) out.recovering = recovering;
  const intel = normalizeParties(raw.intel);
  if (intel) out.intel = intel;
  // SPEC-v11 karar 7: istihbarat acilisinda aciklama ve gorsel karsi tarafa gitmez. Yalniz false iken ve intel listesi
  // varken yazilir; alani olmayan eski kayit bugunku gibi davranir (shared/visibility.js redactEntity)
  // SPEC-v12 3.4: ayar taraf basina. intelNotesFor aciklamayi goren kimlikleri tutar (intel listesinin alt kumesi) ve yalniz
  // kismi listede yazilir; yaninda intelNotes false durur (alan kaybolursa guvenli taraf: kimse gormez). Herkesi kapsayan
  // liste alansiz ("herkes gorur"), kimse kalmayan liste yalniz intelNotes false olarak saklanir: iki uc bugunku bicimdir.
  const picked = intel ? normalizeParties(raw.intelNotesFor) : null;
  if (picked) {
    const notes = { profiles: intel.profiles.filter((id) => picked.profiles.includes(id)), groups: intel.groups.filter((id) => picked.groups.includes(id)) };
    const count = notes.profiles.length + notes.groups.length;
    if (count < intel.profiles.length + intel.groups.length) {
      out.intelNotes = false;
      if (count) out.intelNotesFor = notes;
    }
  } else if (intel && raw.intelNotes === false) out.intelNotes = false;
  // Inceleme M-8: ikon acilistan once gorunurlugu katmandan aliyordu (intel:conceal 'inherit' kipine geri dondurur).
  // Yalniz intel listesi ve ozel gorunurluk varken anlamlidir
  if (intel && raw.intelInherit === true && normalizeVisibility(raw.visibility).mode === 'custom') out.intelInherit = true;
  return out;
}

// Denge ayarlari (oturum kokunde `balance`, yalniz Kriz Masasi; delegeye hic gitmez). Eksik ya da gecersiz alan varsayilandir.
export const BALANCE_DEFAULTS = Object.freeze({
  lossRate: 1, airDefense: 1, standoffKm: 40, seadKm: 70, interceptKm: 200, trench: 0.25, network: 0.4, civilian: 1, ammoUse: 1,
  storm: 1, civilianVolume: 0, // gelistirme plani 16 (shared/strike.js ile ayni)
  cohesion: 0, veteranRule: 0, // SPEC-v8 2 (shared/strike.js ile ayni)
  fortOnAttack: 1, combinedArms: 0, supplyRange: 0, repairDays: 0, // SPEC-v8 8 (shared/strike.js ile ayni)
  airSuperiority: 0, woundedReturn: 0, // SPEC-v9 1 (shared/strike.js ile ayni)
  seaBlocks: 0, // SPEC-v12 3.3 (shared/strike.js ile ayni)
  kamikazeDefense: 1, // SPEC-v21 (shared/strike.js ile ayni)
  facilityDamage: 1, // SPEC-v36 4 (shared/strike.js ile ayni)
  missileDefense: 1, // SPEC-v40 3 (shared/strike.js ile ayni)
  economyImpact: 1, // SPEC-v41 0 (shared/strike.js ile ayni)
  siegeDrain: 0, // SPEC-v44 1.5 (shared/strike.js ile ayni)
  spotShare: 0, realWar: 0, // SPEC-v46 Y10, O8, O9 (shared/strike.js ile ayni)
});
// SPEC-v40 3 (U10): yeni komitenin dogdugu denge ve "Varsayılana dön"un verdigi degerler. BALANCE_DEFAULTS kayitta OLMAYAN alanin
// anlamidir ve degismez: alani tasimayan ya da 0 tasiyan eski komite, sablon ve proje dosyasi bugunku sonucunu verir
// SPEC-v46 O10: gercekci ayarlar acik dogar (yarali doner, arac 30 gunde onarilir, deniz dogrudan atesi keser, hava ustunlugu, birlesik
// silahlar, dayaniklilik); spotShare ve realWar shared/combat-real.js
export const NEW_SESSION_BALANCE = Object.freeze({
  ...BALANCE_DEFAULTS, civilianVolume: 1, siegeDrain: 1, // siegeDrain: SPEC-v44 1.5
  woundedReturn: 0.6, repairDays: 30, seaBlocks: 1, airSuperiority: 1, combinedArms: 1, cohesion: 1, spotShare: 1, realWar: 1,
});
export const BALANCE_LIMITS = Object.freeze({
  lossRate: [0.25, 3],
  airDefense: [0.25, 3],
  standoffKm: [10, 150],
  seadKm: [20, 200],
  interceptKm: [20, 600],
  trench: [0, 0.6],
  network: [0, 0.8],
  civilian: [0, 3],
  ammoUse: [0, 3],
  storm: [0, 1.5],
  civilianVolume: [0, 1],
  cohesion: [0, 2],
  veteranRule: [0, 1],
  fortOnAttack: [0, 1],
  combinedArms: [0, 1],
  supplyRange: [0, 1],
  repairDays: [0, 365],
  airSuperiority: [0, 1],
  woundedReturn: [0, 1],
  seaBlocks: [0, 1],
  kamikazeDefense: [0, 3],
  facilityDamage: [0, 3],
  missileDefense: [0, 3],
  economyImpact: [0, 2],
  siegeDrain: [0, 3],
  spotShare: [0, 1],
  realWar: [0, 1],
});
export const BALANCE_KEYS = Object.keys(BALANCE_DEFAULTS);
const BALANCE_INTEGER = new Set(['veteranRule', 'supplyRange', 'repairDays', 'airSuperiority', 'seaBlocks', 'spotShare', 'realWar']); // shared/strike.js BALANCE_INTEGER

export function normalizeBalance(v) {
  const src = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const out = {};
  for (const k of BALANCE_KEYS) {
    const [min, max] = BALANCE_LIMITS[k];
    const n = numOpt(src[k], min, max, BALANCE_DEFAULTS[k]); // null ve '' eksik: varsayilan
    out[k] = k.endsWith('Km') || BALANCE_INTEGER.has(k) ? Math.round(n) : round2(n);
  }
  return out;
}

// Oturumda (dolayisiyla diskte, kriz turunda, yedekte, proje dosyasinda) saklanan denge: SPEC-v8 anahtarlari varsayilan
// degerdeyken yazilmaz (KARARLAR: varsayilanda yeni alan yazilmaz). Okuyan her yer normalizeBalance'tan gecer, yoksa 0 sayar.
// Eski anahtarlar bugunku gibi tam yazilir (SPEC-v6 oncesi surumler bunlari bekler)
export const BALANCE_OPTIONAL = Object.freeze(['cohesion', 'veteranRule', 'fortOnAttack', 'combinedArms', 'supplyRange', 'repairDays',
  'airSuperiority', 'woundedReturn', // SPEC-v9 1
  'seaBlocks', // SPEC-v12 3.3
  'kamikazeDefense', // SPEC-v21
  'facilityDamage', // SPEC-v36 4
  'missileDefense', // SPEC-v40 3
  'economyImpact', // SPEC-v41 0
  'siegeDrain', // SPEC-v44 1.5
  'spotShare', 'realWar']); // SPEC-v46
export function storedBalance(v) {
  const out = normalizeBalance(v);
  for (const k of BALANCE_OPTIONAL) if (out[k] === BALANCE_DEFAULTS[k]) delete out[k];
  return out;
}

// Oturum geri sayimi (SPEC-v14 2): oturumun kokunde s.timer = { id, label, startedAt, endsAt, durationMs }.
// Yalniz Kriz Masasi kurar; herkes gorur. Sinirlar dakika cinsinden; etiket kullanici metni (tek kutu).
export const TIMER_MIN_MINUTES = 1;
export const TIMER_MAX_MINUTES = 180;
export const TIMER_EXTEND_MAX = 60;
export const TIMER_LABEL_MAX = 80;
// Yuklemede bitisi bundan eski geri sayim duser: dunku oturumun geri sayimi ertesi sabah "Sure doldu" diye gorunmesin
export const TIMER_STALE_MS = 12 * 60 * 60 * 1000;
// Yuklemede ileri tarihli baslangica taninan pay (sunucu saati elle geri alinmis olabilir)
export const TIMER_FUTURE_SLACK_MS = 5 * 60 * 1000;

// Geri sayim etiketi: kullanici metni (tek kutu), delegeye ve sunum ekranina gider. Denetim karakterleri
// (\u0000-\u001f) silinir, kirpilir, en cok TIMER_LABEL_MAX karakter. Metin olmayan deger bos etiket.
// v14 duzeltme R1-2: projeksiyona giden tek satirlik etikette gorunmez yon ve bicim denetimi de kalmaz: C1 (\u007f-\u009f),
// sifir genislikli ve yon isaretleri (\u200b-\u200f), yon gommeleri (\u202a-\u202e), \u2060-\u2069 ve \ufeff silinir
// (shared/bulletins.js cleanFileName ile ayni sinif). Kesim bir vekil ciftin ortasina denk gelirse yarim birim atilir.
export function cleanTimerLabel(v) {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  let out = v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').trim().slice(0, TIMER_LABEL_MAX);
  // v14 kapanis: essiz vekil (cifti olmayan yarim birim) nerede olursa olsun atilir; tam ciftler (emoji) kalir.
  // Kesimin ortadan boldugu cift de boylece temizlenir.
  out = out.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
  return out.trim();
}

// Diskten gelen geri sayim (SPEC-v14 2.1). Bozuk nesne, sonlu olmayan damga, endsAt < startedAt ya da bitisi `now`dan
// TIMER_STALE_MS'den eski ise null. durationMs her zaman endsAt - startedAt olarak yeniden hesaplanir (ayrica
// kistirilmaz: 180 dakikalik geri sayim uzatilinca toplam 180'i gecebilir, kalan gecemez). Bicimsiz kimlik yenilenir.
export function normalizeTimer(v, now = Date.now()) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const { startedAt, endsAt } = v;
  if (typeof startedAt !== 'number' || typeof endsAt !== 'number') return null;
  if (!Number.isFinite(startedAt) || !Number.isFinite(endsAt) || endsAt < startedAt) return null;
  if (Number.isFinite(now) && endsAt < now - TIMER_STALE_MS) return null;
  // v14 duzeltme R1-1: elle bozulmus dosyada ileri tarihli baslangic ya da 180 dakikayi asan kalan sure (SPEC-v14 2.2)
  // alani dusurur; arayuz ve islem yolu bu degerleri uretemez
  if (Number.isFinite(now) && startedAt > now + TIMER_FUTURE_SLACK_MS) return null;
  // v14 kapanis Y-3: ayni saat payi kalan sureye de taninir. Tavana kadar uzatilmis geri sayim, sunucu yeniden
  // baslarken saat birkac saniye geri alinmissa (NTP duzeltmesi) sessizce dusmesin.
  if (Number.isFinite(now) && endsAt - Math.max(now, startedAt) > TIMER_MAX_MINUTES * 60000 + TIMER_FUTURE_SLACK_MS) return null;
  return { id: keepId(v.id, 'tm'), label: cleanTimerLabel(v.label), startedAt, endsAt, durationMs: endsAt - startedAt };
}

// Oyun tarihi (settings.gameDate): "YYYY-MM-DD", takvimde gecerli olmali (yil 1-9999). Gecersiz deger null.
export function normalizeGameDate(v, opts = {}) {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const era = opts.settings && opts.settings.era === 'ancient' ? 'ancient'
    : opts.era === 'ancient' ? 'ancient' : 'modern';
  if (y < 1 || (era === 'ancient' && y > 2400) || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(2000, mo - 1, d));
  dt.setUTCFullYear(y);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

// "YYYY-MM-DD" -> "GG/AA/YYYY" (her dilde ayni gosterim). Gecersizse ''.
export function formatGameDate(v, opts = {}) {
  const iso = normalizeGameDate(v);
  if (!iso) return '';
  const era = opts.settings && opts.settings.era === 'ancient' ? 'ancient'
    : opts.era === 'ancient' ? 'ancient' : 'modern';
  const [y, mo, d] = iso.split('-');
  if (era === 'ancient') {
    const stored = Number(y);
    if (stored < 1 || stored > 2400) return '';
    const bc = 2401 - stored;
    return opts.lang === 'en' ? `${d}/${mo}/${bc} BC` : `${d}/${mo}/MÖ ${bc}`;
  }
  return `${d}/${mo}/${y}`;
}

// Gun saati ve hava (settings.conditions). Varsayilan gunduz / acik.
export const TIMES_OF_DAY = [
  { key: 'day', label: 'Gündüz', labelEn: 'Day' },
  { key: 'night', label: 'Gece', labelEn: 'Night' },
];
export const WEATHERS = [
  { key: 'clear', label: 'Açık', labelEn: 'Clear' },
  { key: 'rain', label: 'Yağmurlu', labelEn: 'Rain' },
  { key: 'fog', label: 'Sisli', labelEn: 'Fog' },
  { key: 'storm', label: 'Fırtınalı', labelEn: 'Storm' },
];
export const DEFAULT_CONDITIONS = Object.freeze({ time: 'day', weather: 'clear' });

export function normalizeConditions(v) {
  const src = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  return {
    time: TIMES_OF_DAY.some((x) => x.key === src.time) ? src.time : DEFAULT_CONDITIONS.time,
    weather: WEATHERS.some((x) => x.key === src.weather) ? src.weather : DEFAULT_CONDITIONS.weather,
  };
}

const round2 = (n) => Math.round(n * 100) / 100;

// Birlik turu (katalog karti). Puanlar kategorinin sordugu ozelliklerle sinirlidir (shared/units.js), eksik puan 50.
// targets: null = kategorinin varsayilan hedef onceligi; nesne verilirse dort hedef sinifi 0-1 araliginda tamamlanir.
// Kategori gecersizse hata (ops bunu iki dilli gosterir, ice aktarma o turu atlar).
export function normalizeUnitType(raw = {}) {
  const cat = unitCategory(raw.category);
  if (!cat) throw bilingualError('Bilinmeyen birlik kategorisi', 'Unknown unit category');
  const src = raw.scores && typeof raw.scores === 'object' ? raw.scores : {};
  const scores = {};
  for (const k of cat.attrs) scores[k] = Math.round(num(src[k], 0, 100, 50));
  let targets = null;
  if (raw.targets && typeof raw.targets === 'object' && !Array.isArray(raw.targets)) {
    targets = {};
    for (const k of Object.keys(TARGET_CLASSES)) targets[k] = round2(num(raw.targets[k], 0, 1, cat.targets[k] || 0));
  }
  return {
    id: keepId(raw.id, 'u'),
    name: str(raw.name, LIMITS.name, '').trim(),
    ...(str(raw.nameEn, LIMITS.name, '').trim() ? { nameEn: str(raw.nameEn, LIMITS.name, '').trim() } : {}), // SPEC-v48 A2: yalniz uygulamanin verdigi adda
    category: cat.key,
    scores,
    multiplier: round2(num(raw.multiplier, LIMITS.multiplierMin, LIMITS.multiplierMax, 1)),
    rangeKm: round2(num(raw.rangeKm, 0, LIMITS.rangeKm, cat.rangeKm)),
    targets,
    notes: str(raw.notes, LIMITS.notes, ''),
    // SPEC-v20 3: hazir katalogdan eklenen turun katalog kaydi kimligi. Gecersiz ya da yoksa alan hic yazilmaz (eski
    // kayitlar bayt bayt ayni kalir). Delegeye gitmez: delege birlik ozetinde yalniz ad, kategori, sayi alir.
    ...(isCatalogId(raw.catalogId) ? { catalogId: raw.catalogId } : {}),
    // SPEC-v22: ucak gemisinin gemi basina en cok hava araci (0-200, tam sayi). Yalniz ucak gemisi kategorisinde ve sayi
    // verildiyse yazilir; yoksa kategori varsayilani (shared/airwing.js AIR_WING_MAX_DEFAULT). Eski kayitlar bayt bayt ayni
    ...(cat.key === 'carrier' && typeof raw.airWingMax === 'number' && Number.isFinite(raw.airWingMax)
      ? { airWingMax: Math.round(num(raw.airWingMax, 0, AIR_WING_MAX_LIMIT, 0)) } : {}),
  };
}

// Hazir katalog kaydi kimligi (SPEC-v20 3): a-z, 0-9, kisa cizgi; 1-80 karakter
export const CATALOG_ID_RE = /^[a-z0-9-]{1,80}$/;
export function isCatalogId(v) {
  return typeof v === 'string' && CATALOG_ID_RE.test(v);
}

// Ogenin birlik satirlari: [{ typeId, count, embarked? }]. Gecersiz satir atlanir, ayni tur tek satirda toplanir (ilk gorundugu
// yerde; battle:apply satirlari tur kimligiyle eslestirir), sayi 0-10.000.000 tam sayi, en fazla LIMITS.forceLines satir.
// SPEC-v22: embarked (ucak gemisindeki hava grubu) yalniz dizi olarak verildiyse yazilir (bos dizi dahil: "hava grubu tanimli,
// gemide ucak yok"); alan yoksa satir eskisiyle bayt bayt ayni. Turun kategorisi ve kapasite burada bilinmez, sunucu
// (server/ops.js checkWarFields, shared/airwing.js checkEmbarked) denetler.
export function normalizeForces(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  const byType = new Map();
  for (const raw of v) {
    if (!raw || typeof raw !== 'object' || typeof raw.typeId !== 'string' || !ID_RE.test(raw.typeId)) continue;
    const count = Math.floor(num(raw.count, 0, LIMITS.forceCount, 0));
    const embarked = normalizeEmbarked(raw.embarked);
    const row = byType.get(raw.typeId);
    if (row) {
      row.count = Math.min(LIMITS.forceCount, row.count + count);
      if (embarked) row.embarked = normalizeEmbarked([...(row.embarked || []), ...embarked]);
      continue;
    }
    if (out.length >= LIMITS.forceLines) continue;
    const next = { typeId: raw.typeId, count };
    if (embarked) next.embarked = embarked;
    byType.set(raw.typeId, next);
    out.push(next);
  }
  return out;
}

// SPEC-v22: ucak gemisindeki hava grubu [{ typeId, count }]. Dizi degilse null (alan yazilmaz). Gecersiz giris atlanir, ayni tur
// toplanir, sayi 0-LIMITS.forceCount tam sayi (0 kalir: dusurulen hava grubunun turu listede gorunur), en cok EMBARKED_LINES_MAX tur
export function normalizeEmbarked(v) {
  if (!Array.isArray(v)) return null;
  const out = [];
  const byType = new Map();
  for (const raw of v) {
    if (!raw || typeof raw !== 'object' || typeof raw.typeId !== 'string' || !ID_RE.test(raw.typeId)) continue;
    const count = Math.floor(num(raw.count, 0, LIMITS.forceCount, 0));
    const row = byType.get(raw.typeId);
    if (row) { row.count = Math.min(LIMITS.forceCount, row.count + count); continue; }
    if (out.length >= EMBARKED_LINES_MAX) continue;
    const next = { typeId: raw.typeId, count };
    byType.set(raw.typeId, next);
    out.push(next);
  }
  return out;
}

// Faction iliskileri: { 'f_a|f_b': 'hostile' }. Anahtar relationKey() siralamasinda; varsayilan (neutral) saklanmaz.
// factionIds verilirse listede olmayan factionlarin kayitlari atilir.
const RELATION_KEYS = RELATIONS.map((x) => x.key);

export function normalizeRelations(v, factionIds = null) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [key, rel] of Object.entries(v)) {
    const parts = key.split('|');
    if (parts.length !== 2 || parts[0] === parts[1] || !parts.every((x) => ID_RE.test(x))) continue;
    if (!RELATION_KEYS.includes(rel) || rel === DEFAULT_RELATION) continue;
    if (factionIds && !parts.every((x) => factionIds.has(x))) continue;
    out[relationKey(parts[0], parts[1])] = rel;
  }
  return out;
}

// Dis kaynaktan (proje dosyasi, yedek) gelen rapor: yalniz duz JSON, sinirli derinlik ve boyut. Rapor bicimini motor
// (shared/combat.js) belirler; burada bilinmeyen alan atilmaz, yalniz boyut ve tur sinirlanir.
const BATTLE_MAX_DEPTH = 8;
const BATTLE_MAX_LIST = 2000;
const BATTLE_MAX_TEXT = 2000;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function plainJson(v, depth = 0) {
  if (typeof v === 'string') return v.slice(0, BATTLE_MAX_TEXT);
  if (typeof v === 'boolean' || v === null) return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'object' || depth >= BATTLE_MAX_DEPTH) return null;
  if (Array.isArray(v)) return v.slice(0, BATTLE_MAX_LIST).map((x) => plainJson(x, depth + 1));
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (x === undefined || UNSAFE_KEYS.has(k)) continue;
    out[k.slice(0, 64)] = plainJson(x, depth + 1);
  }
  return out;
}

// Bicimi tutmayan rapor (iki tarafi olmayan) null doner ve atlanir
const FX_KINDS = new Set(['tracer', 'cannon', 'shell', 'rocket', 'missile', 'flak', 'strike', 'intercept']);
const REPLAY_ROUNDS_MAX = 20;
const REPLAY_SHOTS_MAX = 150;
// SPEC-v25 6.3: kirpilan atis satirlari (BATTLE_MAX_LIST'in altinda). Asarsa once sivil tahminin okudugu efektler tutulur
// (shared/civil.js VOLUME_FX)
const REPLAY_REST_MAX = 1920;
const REST_CIVIL_FX = new Set(['shell', 'rocket', 'strike']);

// dmg 0 ve ustu sonlu sayi; cok buyuk deger atilmaz, kirpilir (sivil tahmin zaten duzeyin 100 katinda keser)
const DMG_MAX = 1e9;
const PW_MAX = 1e6; // kirpilan atislarin guc duzeyi toplami (rest.pw)
const dmgOk = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

function keepRest(rows) {
  if (rows.length <= REPLAY_REST_MAX) return rows;
  const civil = rows.filter((x) => REST_CIVIL_FX.has(x.fx)).length;
  let room = Math.max(0, REPLAY_REST_MAX - civil);
  let left = REPLAY_REST_MAX;
  return rows.filter((x) => {
    if (left <= 0 || (!REST_CIVIL_FX.has(x.fx) && room-- <= 0)) return false;
    left--;
    return true;
  });
}

// Ice aktarilan dosyadan gelebilir: bicimi tutmayan kayit atilir, rapor animasyonsuz kalir
function cleanReplay(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.rounds) || !raw.rounds.length || raw.rounds.length > REPLAY_ROUNDS_MAX) return null;
  const id = (v) => typeof v === 'string' && v.length > 0 && v.length <= 64;
  const rounds = [];
  for (const r of raw.rounds) {
    if (!r || !Array.isArray(r.shots) || r.shots.length > REPLAY_SHOTS_MAX) return null;
    const shots = r.shots.filter((x) => x && id(x.from) && id(x.to) && FX_KINDS.has(x.fx) && Number.isInteger(x.power) && x.power >= 1 && x.power <= 5)
      .map((x) => ({ from: x.from, to: x.to, fx: x.fx, power: x.power, ...(x.air === true ? { air: true } : {}), ...(x.far === true ? { far: 40 } : Number.isFinite(x.far) && x.far > 0 && x.far <= 1000 ? { far: x.far } : {}),
        // dmg: atisin gonderdigi ates, yalniz sivil kayip tahmini okur (gelistirme plani 16); animasyon tasimaz
        ...(dmgOk(x.dmg) ? { dmg: Math.min(DMG_MAX, x.dmg) } : {}) }));
    const downs = Array.isArray(r.downs) ? r.downs.filter(id) : [];
    // rest: kirpilan atislarin hedef ve efekt basina dmg toplami (sivil tahmin). pw guc duzeyi toplami, from/far uzaktan atan
    // ucagin kaydi (SPEC-v8 1, gece denetimi bulgu 2); eski kayitta yoktur
    const rest = keepRest((Array.isArray(r.rest) ? r.rest : []).filter((x) => x && id(x.to) && FX_KINDS.has(x.fx) && dmgOk(x.dmg)))
      .map((x) => ({
        to: x.to, fx: x.fx,
        ...(id(x.from) && (x.far === true || (Number.isFinite(x.far) && x.far > 0 && x.far <= 1000)) ? { from: x.from, far: x.far === true ? 40 : x.far } : {}),
        dmg: Math.min(DMG_MAX, x.dmg),
        ...(Number.isInteger(x.pw) && x.pw >= 0 && x.pw <= PW_MAX ? { pw: x.pw } : {}),
      }));
    rounds.push({ shots, ...(downs.length ? { downs } : {}), ...(rest.length ? { rest } : {}) });
  }
  const ends = (Array.isArray(raw.ends) ? raw.ends : []).filter((x) => x && id(x.itemId) && (x.fate === 'broken' || x.fate === 'destroyed'))
    .map((x) => ({ itemId: x.itemId, fate: x.fate }));
  return { rounds, ends };
}

// SPEC-v11 temasa ilerleme alanlari (report.moves, report.stayed). battle:apply ikonu moves[].to noktasina yazar: ice
// aktarilan dosyadaki bozuk kayit atilir (gecersiz koordinat, kimliksiz satir), liste sinirlidir (iki yan x BATTLE_SIDE_MAX ikon).
const BATTLE_MOVES_MAX = 2 * BATTLE_SIDE_MAX;
// shared/advance.js STAY_REASONS ile ayni liste (schema.js advance.js'i ice aktarmaz: dongu olmasin)
const STAY_REASONS = new Set(['fort', 'water', 'far', 'unchecked', 'no_anchor', 'ship', 'edge', 'engaged']);
const battleId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 64;
const kmOk = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 50000;

// SPEC-v12 3.2: dolasma yolunun ara noktalari (moves[].via: [[lng, lat], ...]). Bozuk nokta atilir, liste sinirlidir
const BATTLE_VIA_MAX = 24;
const cleanVia = (raw) => (Array.isArray(raw) ? raw.filter(isPos).slice(0, BATTLE_VIA_MAX).map((p) => [p[0], p[1]]) : []);

function cleanMoves(raw) {
  if (!Array.isArray(raw)) return null;
  const seen = new Set();
  const out = [];
  for (const m of raw.slice(0, BATTLE_MOVES_MAX)) {
    if (!m || typeof m !== 'object' || !battleId(m.itemId) || seen.has(m.itemId) || !isPos(m.from) || !isPos(m.to)) continue;
    seen.add(m.itemId);
    const via = cleanVia(m.via);
    out.push({
      itemId: m.itemId, from: [m.from[0], m.from[1]], to: [m.to[0], m.to[1]],
      km: kmOk(m.km) ? m.km : 0,
      ...(battleId(m.targetId) ? { targetId: m.targetId } : {}),
      ...(kmOk(m.gapKm) ? { gapKm: m.gapKm } : {}),
      ...(via.length ? { via } : {}), // SPEC-v12 3.2
      ...(m.follow === true ? { follow: true } : {}), // SPEC-v12 3.1: cepheyi izleyen destek ikonu
      ...(m.landing === true ? { landing: true, ...(kmOk(m.waterKm) ? { waterKm: m.waterKm } : {}) } : {}), // SPEC-v44 1.4
    });
  }
  return out.length ? out : null;
}

function cleanStayed(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const x of raw.slice(0, BATTLE_MOVES_MAX)) {
    if (!x || typeof x !== 'object' || !battleId(x.itemId) || !STAY_REASONS.has(x.reason)) continue;
    out.push({
      itemId: x.itemId, reason: x.reason,
      ...(kmOk(x.km) ? { km: x.km } : {}),
      ...(battleId(x.targetId) ? { targetId: x.targetId } : {}),
      ...(kmOk(x.waterKm) ? { waterKm: x.waterKm } : {}),
      ...(x.approx === true ? { approx: true } : {}),
      ...(x.noRoute === true ? { noRoute: true } : {}), // SPEC-v12 3.2: dolasma yolu arandi, bulunamadi
    });
  }
  return out.length ? out : null;
}

// SPEC-v44 1.2: kirilan birliklerin cekilmesi { moves, stayed, done? }. done: true cekildi, false masa kutuyu kapatip uyguladi (sonraki raporun kutusu son secimi izler)
const RETREAT_REASONS = new Set(['fort', 'place', 'room', 'hidden', 'unchecked']);
function cleanRetreat(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const list = (v) => (Array.isArray(v) ? v.slice(0, BATTLE_MOVES_MAX) : []).filter((x) => x && typeof x === 'object' && battleId(x.itemId));
  const moves = list(raw.moves).filter((m) => isPos(m.from) && isPos(m.to))
    .map((m) => ({ itemId: m.itemId, from: [m.from[0], m.from[1]], to: [m.to[0], m.to[1]], km: kmOk(m.km) ? m.km : 0, ...(m.home === true ? { home: true } : {}) }));
  const stayed = list(raw.stayed).filter((x) => RETREAT_REASONS.has(x.reason)).map((x) => ({ itemId: x.itemId, reason: x.reason }));
  return moves.length || stayed.length ? { moves, stayed, ...(typeof raw.done === 'boolean' ? { done: raw.done } : {}) } : null;
}

const UNIT_FACTIONS_MAX = 480;

// SPEC-v36 4: raporun tesis hasari listesi { itemId, damage: 1-100 tam sayi, direct?: true, lat, lng }. battle:apply konumu
// karsilastirir: koordinati sonlu olmayan ya da kimligi oge kimligi bicimine uymayan satir atilir; ayni tesis bir kez, en cok
// FACILITY_ROWS_MAX satir (shared/facility-damage.js sayiyi buradan alir)
export const FACILITY_ROWS_MAX = 200;
function cleanFacilities(raw) {
  if (!Array.isArray(raw)) return null;
  const seen = new Set();
  const out = [];
  for (const x of raw) {
    if (out.length >= FACILITY_ROWS_MAX) break;
    if (!x || typeof x !== 'object' || Array.isArray(x) || typeof x.itemId !== 'string' || !ID_RE.test(x.itemId) || seen.has(x.itemId)) continue;
    const damage = Math.round(Number(x.damage));
    if (!(damage >= 1) || typeof x.lat !== 'number' || typeof x.lng !== 'number' || !Number.isFinite(x.lat) || !Number.isFinite(x.lng)) continue;
    seen.add(x.itemId);
    out.push({ itemId: x.itemId, damage: Math.min(100, damage), ...(x.direct === true ? { direct: true } : {}), lat: x.lat, lng: x.lng });
  }
  return out.length ? out : null;
}

// SPEC-v25 6.4: raporun cephe kaydi (komutanlikla saldiri). Yalniz masanin rapor penceresi okur; motora girmez
const FRONT_GROUPS_MAX = BATTLE_SIDE_MAX;
function cleanFrontSide(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !battleId(raw.commandId)) return null;
  const cmd = normalizeCommand({ level: raw.level, levelText: raw.levelText });
  const groups = [];
  for (const g of (Array.isArray(raw.groups) ? raw.groups : []).slice(0, FRONT_GROUPS_MAX)) {
    if (!g || typeof g !== 'object' || Array.isArray(g)) continue;
    const itemIds = [...new Set((Array.isArray(g.itemIds) ? g.itemIds : []).filter(battleId))].slice(0, BATTLE_SIDE_MAX);
    if (!itemIds.length) continue;
    groups.push({ commandId: battleId(g.commandId) ? g.commandId : '', name: str(g.name, LIMITS.title), ...(g.nameEn ? { nameEn: str(g.nameEn, LIMITS.title) } : {}), itemIds });
  }
  return { commandId: raw.commandId, name: str(raw.name, LIMITS.title), ...(raw.nameEn ? { nameEn: str(raw.nameEn, LIMITS.title) } : {}), ...cmd, groups };
}

function cleanFront(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  for (const k of ['a', 'b']) {
    const side = cleanFrontSide(raw[k]);
    if (side) out[k] = side;
  }
  return out.a || out.b ? out : null;
}

// SPEC-v44 1.6: dusen raporun toplami (shared/casualty.js reportTotal). Yalniz bilinen alanlar; sayilar 0 ya da ustu tam sayi
const TOTAL_KEYS = ['personnel', 'killed', 'wounded', 'captured', 'untypedPersonnel', 'vehicles', 'damaged', 'civilians', 'airWing', 'crew']; // crew: SPEC-v46 Y1
const TOTAL_ROWS_MAX = 200;
function normalizeBattleTotal(raw) {
  const list = (v) => (Array.isArray(v) ? v.slice(0, TOTAL_ROWS_MAX) : []).filter((x) => x && typeof x === 'object' && !Array.isArray(x));
  const whole = (v) => Math.floor(num(v, 0, Number.MAX_SAFE_INTEGER, 0));
  const fid = (v) => v === '' || (typeof v === 'string' && ID_RE.test(v)); // '' tarafi belirsiz
  const joint = list(raw.total.joint).map((x) => ({ factionIds: idList(x.factionIds), civilians: whole(x.civilians) })).filter((x) => x.factionIds.length > 1 && x.civilians);
  const gameDate = normalizeGameDate(raw.gameDate);
  return {
    id: keepId(raw.id, 'b'), createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : 0, applied: true,
    ...(Number.isFinite(raw.appliedAt) ? { appliedAt: raw.appliedAt } : {}),
    ...(raw.mode === 'strike' ? { mode: 'strike' } : {}),
    ...(gameDate ? { gameDate } : {}),
    summary: { outcome: str(raw.summary && raw.summary.outcome, 32, '') },
    sides: raw.sides.map((s, i) => {
      const side = s && typeof s === 'object' ? s : {};
      return {
        key: str(side.key, 8, i ? 'B' : 'A'), ...(str(side.label, LIMITS.title, '') ? { label: str(side.label, LIMITS.title, '') } : {}),
        factions: list(side.factions).filter((f) => fid(f.id)).map((f) => ({ id: f.id, name: str(f.name, LIMITS.title, '') })),
      };
    }),
    notes: [], roundsLog: [],
    total: {
      rows: list(raw.total.rows).filter((x) => fid(x.factionId))
        .map((x) => ({ factionId: x.factionId, ...Object.fromEntries(TOTAL_KEYS.map((k) => [k, whole(x[k])]).filter(([, n]) => n)) })),
      ...(joint.length ? { joint } : {}),
      ...(raw.total.untyped === true ? { untyped: true } : {}),
    },
  };
}

export function normalizeBattle(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.sides) || raw.sides.length !== 2) return null;
  if (raw.total && typeof raw.total === 'object' && !Array.isArray(raw.total)) return normalizeBattleTotal(raw);
  const out = plainJson(raw);
  const replay = cleanReplay(out.replay);
  if (replay) out.replay = replay;
  else delete out.replay;
  out.id = keepId(raw.id, 'b');
  out.createdAt = Number.isFinite(raw.createdAt) ? raw.createdAt : 0;
  out.notes = Array.isArray(out.notes) ? out.notes : [];
  out.roundsLog = Array.isArray(out.roundsLog) ? out.roundsLog : [];
  out.applied = raw.applied === true;
  // SPEC-v11: ilerleme alanlari yalniz raporda varsa dogrulanir (alani tasimayan eski rapor oldugu gibi kalir)
  for (const [key, clean] of [['moves', cleanMoves], ['stayed', cleanStayed], ['front', cleanFront], ['facilities', cleanFacilities], ['retreat', cleanRetreat]]) {
    if (!(key in out)) continue;
    const list = clean(out[key]);
    if (list) out[key] = list;
    else delete out[key];
  }
  if ('advance' in out && out.advance !== true) delete out.advance;
  if ('landing' in out && out.landing !== true) delete out.landing;
  // SPEC-v15 4: birim basina taraf damgasi (bilanco). Alan yoksa eklenmez; anahtar ve deger kimlik bicimine uymali, en
  // cok 480 giris (SPEC-v25 6.3); gecerli giris kalmazsa alan silinir
  if ('unitFactions' in out) {
    const src = out.unitFactions;
    const clean = {};
    let n = 0;
    if (src && typeof src === 'object' && !Array.isArray(src)) {
      for (const [k, v] of Object.entries(src)) {
        if (n >= UNIT_FACTIONS_MAX) break;
        if (!ID_RE.test(k) || typeof v !== 'string' || !ID_RE.test(v)) continue;
        clean[k] = v;
        n += 1;
      }
    }
    if (n) out.unitFactions = clean;
    else delete out.unitFactions;
  }
  return out;
}

export function normalizeLayer(raw = {}, order = 0) {
  return {
    id: keepId(raw.id, 'l'),
    name: str(raw.name, LIMITS.name, '') || (raw.nameEn ? '' : 'Yeni Katman'),
    nameEn: str(raw.nameEn, LIMITS.name, '') || (raw.name ? '' : 'New Layer'),
    order: Number.isFinite(raw.order) ? raw.order : order,
    visibility: normalizeVisibility(raw.visibility, { forLayer: true }),
    locked: !!raw.locked,
  };
}

// Natural Earth ulkesi uzerinde Kriz Masasinin yaptigi degisiklik.
// geometry null ise orijinal sinir kullanilir. hidden=true ulkeyi haritadan kaldirir (ilhak/birlesme).
// Katman istege baglidir (SPEC-v3 2): layerId '' = katmansiz; 'inherit' gorunurlugu o zaman 'admin' sayilir.
export function normalizeCountryOverride(raw = {}, ctx = {}) {
  const code = str(raw.code, 8);
  if (!/^[A-Z0-9-]{2,8}$/.test(code)) throw bilingualError('Geçersiz ülke kodu', 'Invalid country code');
  // v19: il degisikligi ayni kayittir; ilin siniri ve baskenti yoktur (shared/admin1.js). Eski ya da elle yazilmis
  // kayittaki bu alanlar sessizce atilir; country:update acikca reddeder.
  if (isProvinceCode(code)) raw = provinceOnly(raw); else raw = countryOnly(raw);
  const layerId = str(raw.layerId, 64);
  if (layerId && ctx.layerIds && !ctx.layerIds.has(layerId)) throw bilingualError('Katman bulunamadı', 'Layer not found');
  const ov = {
    code,
    layerId,
    name: str(raw.name, LIMITS.name, ''),
    nameEn: str(raw.nameEn, LIMITS.name, ''),
    description: str(raw.description, LIMITS.description, ''),
    descriptionEn: str(raw.descriptionEn, LIMITS.description, ''),
    // stil verilmezse notr gorunum (ince gri sinir, dolgu yok); kirmizi yalniz birincil eylem/tehlike (T5)
    style: normalizeStyle(raw.style || { color: '#94a3b8', border: '#94a3b8', fillOpacity: 0, weight: 1 }, 'polygon'),
    geometry: raw.geometry ? normalizeGeometry(raw.geometry, ['Polygon', 'MultiPolygon']) : null,
    hidden: !!raw.hidden,
    visibility: normalizeVisibility(raw.visibility),
    updatedAt: Date.now(),
  };
  const linked = normalizeLinked(raw.linked, { kind: 'country', id: code });
  if (linked.length) ov.linked = linked;
  const capital = normalizeCapital(raw.capital);
  if (capital) ov.capital = capital;
  // v29 (SPEC-v29 3): ilin bugunku sahibi (ulke kodu ya da devlet ogesi). Yalniz il kaydinda ve yalniz anlamli degerde
  // yazilir; taban sahibine donunce alan silinir (country:update), alan olmayan eski kayit bayt bayt ayni kalir.
  if (isOwnerValue(raw.owner)) ov.owner = raw.owner;
  const pending = normalizeCountryPending(raw.pending);
  if (pending) ov.pending = pending;
  // Yalniz taslak tasimak icin acilmis kayit (ana alanlari taban ulkeyle ayni): yayina kadar delegeye gitmez
  // (geri getir dogrulamasi Y-10). Yayinda ya da ana alan degisince kalkar.
  if (raw.draftOnly === true) ov.draftOnly = true;
  return ov;
}

// Ulke degisikliginin taslagi (SPEC-v4 7): Kriz Masasinin hemen gordugu, delegenin ancak yayinda (publish:linked)
// gordugu degerler. Yalniz PENDING_KEYS tutulur; digerleri atlanir. Anahtarin VAR olmasi anlam tasir:
//   geometry: null = yayinda orijinal sinira don; nesne = normalize edilmis Polygon/MultiPolygon (gecersizse hata)
//   capital : null = yayinda varsayilan baskente don; gecersiz nesne de null sayilir (ana alandaki kural)
//   style   : tam stil (normalizeStyle); kismi stili ana stille birlestirmek country:update'in isi
//   name/nameEn: ad cifti (iki dilli kural geregi nameEn de tasinir), hidden: bool
// Bos taslak null doner (alan hic yazilmaz). Yalniz Kriz Masasinin verisidir: delegeye gitmez (visibility.js).
//   govInto : (v40 B-01, yalniz hidden ile) yayinda bu ulkenin durumu o ulkeye katilir (server/gov-join.js); ana alana gecmez
//   govShare: (v41 4.3) yayinda islenecek ulke durumu devirleri (shared/share-entry.js, server/gov-share.js); ana alana gecmez
//   owner   : (v29, yalniz il) null = yayinda taban sahibine don; deger = yayinda ilin yeni sahibi
export const PENDING_KEYS = ['geometry', 'hidden', 'name', 'nameEn', 'style', 'capital', 'owner', 'govInto', 'govShare'];

export function normalizeCountryPending(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  const has = (k) => Object.prototype.hasOwnProperty.call(p, k) && p[k] !== undefined;
  const out = {};
  if (has('geometry')) out.geometry = p.geometry ? normalizeGeometry(p.geometry, ['Polygon', 'MultiPolygon']) : null;
  if (has('hidden')) out.hidden = !!p.hidden;
  if (has('name')) out.name = str(p.name, LIMITS.name, '');
  if (has('nameEn')) out.nameEn = str(p.nameEn, LIMITS.name, '');
  if (has('style') && p.style && typeof p.style === 'object') out.style = normalizeStyle(p.style, 'polygon');
  if (has('capital')) out.capital = normalizeCapital(p.capital);
  if (has('owner')) out.owner = isOwnerValue(p.owner) ? p.owner : null;
  if (out.hidden && has('govInto') && isOwnerValue(p.govInto)) out.govInto = p.govInto;
  const shares = has('govShare') ? normalizeShares(p.govShare) : null;
  if (shares) out.govShare = shares;
  // devir tek basina taslak degildir: topragin taslagi atilinca birlikte gider
  return Object.keys(out).some((k) => k !== 'govShare') ? out : null;
}

// Ulke kaydinda sahiplik yoktur (yalniz ilin sahibi olur): eski ya da elle yazilmis kayittaki alan sessizce atilir
function countryOnly(raw) {
  const hasPendingOwner = raw.pending && typeof raw.pending === 'object' && !Array.isArray(raw.pending) && Object.prototype.hasOwnProperty.call(raw.pending, 'owner');
  if (!Object.prototype.hasOwnProperty.call(raw, 'owner') && !hasPendingOwner) return raw;
  const out = { ...raw };
  delete out.owner;
  if (hasPendingOwner) {
    const p = { ...raw.pending };
    delete p.owner;
    out.pending = p;
  }
  return out;
}

function provinceOnly(raw) {
  const out = { ...raw, geometry: null };
  delete out.capital;
  if (raw.pending && typeof raw.pending === 'object' && !Array.isArray(raw.pending)) {
    const p = { ...raw.pending };
    delete p.geometry;
    delete p.capital;
    delete p.govShare;
    out.pending = p;
  }
  return out;
}

// Ulkenin elle secilen baskenti (SPEC-v4 5): { name, nameEn?, lat, lng }. Yoksa varsayilan (Natural Earth) baskent.
// Gecersiz ya da null deger alani kaldirir (varsayilana doner).
export function normalizeCapital(c) {
  if (!c || typeof c !== 'object') return null;
  const lat = Number(c.lat);
  const lng = Number(c.lng);
  const name = str(c.name, LIMITS.name, '').trim();
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -540 || lng > 540) return null;
  const out = { name, lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5 };
  const nameEn = str(c.nameEn, LIMITS.name, '').trim();
  if (nameEn && nameEn !== name) out.nameEn = nameEn;
  return out;
}

export function normalizeGroup(raw = {}) {
  return {
    id: keepId(raw.id, 'g'),
    name: str(raw.name, LIMITS.name, '') || (raw.nameEn ? '' : 'Yeni Grup'),
    nameEn: str(raw.nameEn, LIMITS.name, '') || (raw.name ? '' : 'New Group'),
    color: normalizeHex(raw.color, '#f59e0b'),
  };
}

export function validUsername(u) {
  return typeof u === 'string' && /^[a-zA-Z0-9_.\-]{2,64}$/.test(u);
}

// Profilin istemciye gidecek hali (sifre ozeti asla gitmez)
export function publicProfile(p) {
  return {
    id: p.id,
    username: p.username,
    displayName: p.displayName,
    displayNameEn: p.displayNameEn || '',
    role: p.role,
    groupIds: [...(p.groupIds || [])],
    canEdit: !!p.canEdit,
    color: p.color || '#64748b',
    // SPEC-v15 5: tarafin acilis gorunumu; yalniz varken (delege yalniz kendi profilini alir)
    ...(p.homeView ? { homeView: p.homeView } : {}),
  };
}

// Eski (v1/v2) oturumlarin baslangic katmanlari. SPEC-v3 2: yeni oturum BOS acilir (layers: []); bu liste
// yalniz testler ve ornek veri icin durur. Varsayilan guvenli taraf: gizli katmanlar admin.
export function seedLayers() {
  const mk = (name, nameEn, mode, order) => normalizeLayer({ name, nameEn, visibility: { mode }, order }, order);
  return [
    mk('Siyasi Sınırlar', 'Political Borders', 'public', 0),
    mk('Askeri Birlikler', 'Military Units', 'admin', 1),
    mk('Cephe Hatları', 'Front Lines', 'public', 2),
    mk('Diplomatik Temsilcilikler', 'Diplomatic Missions', 'public', 3),
    mk('Gizli Operasyonlar', 'Covert Operations', 'admin', 4),
  ];
}
