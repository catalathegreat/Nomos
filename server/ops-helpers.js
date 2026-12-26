// Zorby Map: kurgusal Model BM kriz haritasi. Op yardimcilari (SPEC-v18 7 ile server/ops.js'ten tasindi): sabitler,
// OpError, metin denetimi, oturum ve kayit noktasi yardimcilari, savas alanlari listesi ve delege karsilastirmasi. Zararsiz kod.
import crypto from 'node:crypto';
import {
  normalizeVisibility, newId, ROLES, LIMITS, storedBalance, NEW_SESSION_BALANCE, normalizeGameDate, normalizeConditions, normalizeParties,
  DEFAULT_CONDITIONS, PARTY_IDS_MAX, normalizePaletteEntry,
} from '../shared/schema.js';
import { isAdmin, canSeeEntity, viewOfLayer, filterPalette, paletteIdsOf, approxOf, economyStateOf, isIntelParty, sightOf, effectiveVisibility, seesWith, withFx } from '../shared/visibility.js';
import { countryNameOf } from './country-names.js';
import { normalizeAdmin1Setting, settingsForViewer, isProvinceCode, isItemOwner, ownerOf } from '../shared/admin1.js';
import { normalizePartyCountry, NO_COUNTRY } from '../shared/party-country.js';
import { normalizeBorderBase, normalizeMapSet, MAP_SET_CARTHAGEROME } from '../shared/border-base.js';
import { normalizeFx } from '../shared/fx.js';
import { normalizeTies } from '../shared/ties.js';
import { normalizeCrises } from '../shared/crises.js';
import { normalizePacts } from '../shared/pacts.js';
import { normalizeAgenda } from '../shared/agenda.js';
import { normalizeEra, ANCIENT_START_ISO } from '../shared/era.js';
import { resolveColors } from '../shared/colors.js';
import { COMMANDS_MAX, LINK_TEXT, isCommand, linkOk } from '../shared/command.js';
import { SPLIT_TEXT } from '../shared/units-split.js';
import { validPassword, validAdminPassword, MIN_PASSWORD, MIN_ADMIN_PASSWORD } from './auth.js';

export const LOG_MAX = 1000;
export const SNAPSHOT_MAX = 50;
export const IMPORT_MAX_ITEMS = 5000;
export const IMPORT_MAX_LAYERS = 500;

export const DELEGATE_ITEM_FIELDS = [
  'title', 'titleEn', 'description', 'descriptionEn', 'imageUrl', 'status', 'geometry', 'style', 'radiusKm', 'icon',
];
export const DELEGATE_CREATE_TYPES = ['marker', 'label', 'arrow', 'line', 'polygon', 'circle'];

export const PROFILE_COLORS = ['#2563eb', '#16a34a', '#f59e0b', '#9333ea', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#4f46e5', '#0d9488'];

// Iki dilli, kullaniciya gosterilebilir hata
export class OpError extends Error {
  constructor(message, messageEn) {
    super(message);
    this.name = 'OpError';
    this.messageEn = messageEn || message;
    this.expose = true;
  }
}

export function fail(tr, en) { throw new OpError(tr, en); }

// Hata -> { error, errorEn } (REST govdesi ve socket ack icin). Beklenmeyen hatalarin ayrintisi gitmez.
export function errorBody(e, fallbackTr = 'İşlem başarısız oldu', fallbackEn = 'The operation failed') {
  if (e instanceof OpError || (e && e.expose && typeof e.message === 'string')) {
    return { error: e.message, errorEn: e.messageEn || e.message };
  }
  if (e && e.constructor === Error && typeof e.message === 'string' && typeof e.messageEn === 'string') {
    return { error: e.message, errorEn: e.messageEn };
  }
  return { error: fallbackTr, errorEn: fallbackEn, unexpected: true };
}

export const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
// String() bozuk nesnede ({ toString: -1 }) TypeError atar: o durumda bos metin (genel denetim D-1)
export const safeText = (v) => { try { return String(v ?? ''); } catch { return ''; } };
export const clampStr = (v, max) => safeText(v).slice(0, max);
export const validColor = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v);

// Istemciden gelen iki dilli metin alanlari: yoksa sorun degil; varsa metin olmali ve siniri asmamali.
// fields: [[anahtar, 'TR ad', 'EN ad', azami]]
export function checkTextFields(obj, fields) {
  for (const [key, tr, en, max] of fields) {
    if (!hasOwn(obj, key)) continue;
    const v = obj[key];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'string') fail(`${tr} metin olmalı`, `${en} must be text`);
    if (v.length > max) fail(`${tr} en fazla ${max} karakter olabilir`, `${en} can be at most ${max} characters`);
  }
}

export const NAME_FIELDS = [['name', 'Ad (TR)', 'Name (TR)', LIMITS.name], ['nameEn', 'Ad (EN)', 'Name (EN)', LIMITS.name]];
export const DISPLAY_NAME_FIELDS = [['displayName', 'Görünen ad (TR)', 'Display name (TR)', LIMITS.name], ['displayNameEn', 'Görünen ad (EN)', 'Display name (EN)', LIMITS.name]];
export const PALETTE_TEXT_FIELDS = [
  ...NAME_FIELDS,
  ['description', 'Açıklama (TR)', 'Description (TR)', LIMITS.description],
  ['descriptionEn', 'Açıklama (EN)', 'Description (EN)', LIMITS.description],
];
// Oge ve ulke yamalarinda yalniz TIP denetlenir (genel denetim D-1): uzun metin eskisi gibi sessizce kirpilir
export function checkTextTypes(obj, fields) {
  for (const [key, tr, en] of fields) {
    if (!hasOwn(obj, key)) continue;
    const v = obj[key];
    if (v !== undefined && v !== null && typeof v !== 'string') fail(`${tr} metin olmalı`, `${en} must be text`);
  }
}
export const ITEM_TEXT_FIELDS = [
  ['title', 'Başlık (TR)', 'Title (TR)'], ['titleEn', 'Başlık (EN)', 'Title (EN)'],
  ['description', 'Açıklama (TR)', 'Description (TR)'], ['descriptionEn', 'Açıklama (EN)', 'Description (EN)'],
  ['imageUrl', 'Görsel adresi', 'Image URL'], ['layerId', 'Katman', 'Layer'],
];
export const COUNTRY_TEXT_FIELDS = [
  ['name', 'Ad (TR)', 'Name (TR)'], ['nameEn', 'Ad (EN)', 'Name (EN)'],
  ['description', 'Açıklama (TR)', 'Description (TR)'], ['descriptionEn', 'Açıklama (EN)', 'Description (EN)'],
];
export const FACTION_TEXT_FIELDS = [['name', 'Ad', 'Name', LIMITS.name], ['description', 'Açıklama', 'Description', LIMITS.description]];
export const UNIT_TYPE_TEXT_FIELDS = [['name', 'Ad', 'Name', LIMITS.name], ['nameEn', 'Ad (EN)', 'Name (EN)', LIMITS.name], ['notes', 'Notlar', 'Notes', LIMITS.notes]];

export const usesInWing = (row, typeId) => Array.isArray(row && row.embarked) && row.embarked.some((e) => e && e.typeId === typeId);
// Delegenin birlik ozeti (ad, kategori; SPEC-v22: gemideki hava grubu da) bu ture bagli mi. Gucu gizli birligi de istihbaratla ya da kesin
// sayiyla goren taraf olabilir. Geri al da (server/undo.js) ayni kurali okur
export const showsType = (it, typeId) => (it.forcesHidden !== true || !!it.intel || !!it.forcesFor) && (it.forces || []).some((x) => x.typeId === typeId || usesInWing(x, typeId));

// Sema normalize fonksiyonlari bilingualError (duz Error + messageEn) firlatir: OpError'a cevir
export function wrap(fn) {
  try { return fn(); } catch (e) {
    if (e instanceof OpError) throw e;
    if (e && e.constructor === Error && typeof e.messageEn === 'string') throw new OpError(e.message, e.messageEn);
    throw e;
  }
}

// ---------------------------------------------------------------- oturum yardimcilari

// SPEC-v4 9: Google haritasi ve API anahtari kalkti. Bu anahtarlar ayarlarda artik saklanmaz ve kimseye gitmez;
// eski oturum dosyasinda ya da session:update yamasinda gelirse sessizce atilir.
export const DROPPED_SETTINGS = new Set(['googleMapsKey']);
// Kendi kurali olan ayarlar: asagidaki serbest ek ayar dongusu bunlari (gecersiz olsalar bile) almaz
// SPEC-v39 2.3: fx (komite geneli kur tablosu) da kendi kuralli (shared/fx.js normalizeFx); bossa yazilmaz
// SPEC-v41 5.4: ties (ulkeler arasi yaptirim ve ticaret anlasmalari, shared/ties.js) da; bossa yazilmaz
// SPEC-v42 1.1: crises (suren hazir olaylar, shared/crises.js) da; bossa yazilmaz, yalniz Kriz Masasina gider
// SPEC-v44 2.1, 2.2: pacts (anlasmalar ve kararlar) ve agenda (yaklasan isler, yalniz Kriz Masasina) da; bossa yazilmaz
export const TYPED_SETTINGS = new Set(['era', 'gameDate', 'conditions', 'admin1', 'borderBase', 'mapSet', 'fx', 'ties', 'crises', 'pacts', 'agenda']);

export function normalizeSettings(raw = {}, base = {}) {
  const b = isObj(base) ? base : {};
  const r = isObj(raw) ? raw : {};
  const src = { ...b, ...r };
  const out = {};
  const era = normalizeEra(src.era);
  if (era) out.era = era;
  const c = src.center;
  if (Array.isArray(c) && c.length === 2 && Number.isFinite(Number(c[0])) && Number.isFinite(Number(c[1]))) {
    out.center = [Math.max(-90, Math.min(90, Number(c[0]))), Math.max(-180, Math.min(180, Number(c[1])))];
  } else out.center = [33.5, 35.7];
  const z = Number(src.zoom);
  out.zoom = Number.isFinite(z) ? Math.max(0, Math.min(22, z)) : 6;
  // Eski Google altliklari (google-roadmap vb.) artik yok: varsayilan altliga duser
  out.baseLayer = typeof src.baseLayer === 'string' && /^[a-z0-9-]{1,40}$/.test(src.baseLayer) && !src.baseLayer.startsWith('google')
    ? src.baseLayer : 'carto-dark';
  out.labels = src.labels === undefined ? true : !!src.labels;
  const pl = isObj(src.places) ? { ...(isObj(b.places) ? b.places : {}), ...src.places } : (isObj(b.places) ? b.places : {});
  const minPop = Number(pl.minPop);
  out.places = {
    enabled: pl.enabled === undefined ? true : !!pl.enabled,
    minPop: Number.isFinite(minPop) ? Math.max(0, Math.min(1e8, Math.round(minPop))) : 50000,
  };
  // SPEC-v6 1: oyun tarihi "YYYY-MM-DD" (gecersiz ya da null deger alani kaldirir) ve gun saati/hava. Kosullar
  // varsayilanda (gunduz, acik) yazilmaz; yamadaki kismi kosul eskisiyle birlestirilir. Ikisi de herkese gider.
  // Yamadaki gecersiz tarih atilir ve eski tarih kalir; null ya da '' tarihi kaldirir.
  const clearDate = hasOwn(r, 'gameDate') && (r.gameDate === null || r.gameDate === '');
  const eraOpts = { era };
  const gameDate = clearDate ? null : (normalizeGameDate(r.gameDate, eraOpts) || normalizeGameDate(b.gameDate, eraOpts));
  if (gameDate) out.gameDate = gameDate;
  const cond = normalizeConditions(isObj(r.conditions)
    ? { ...(isObj(b.conditions) ? b.conditions : {}), ...r.conditions }
    : src.conditions);
  if (cond.time !== DEFAULT_CONDITIONS.time || cond.weather !== DEFAULT_CONDITIONS.weather) out.conditions = cond;
  // v19: il sinirlari acik ulkeler { ULKE: 'public' | 'admin' } (shared/admin1.js). Yamadaki nesne eskisinin yerine
  // gecer; bos nesne alani kaldirir. Delegeye yalniz 'public' olanlar gider (sessionMeta, filterStateFor).
  const a1 = normalizeAdmin1Setting(src.admin1);
  if (Object.keys(a1).length) out.admin1 = a1;
  // SPEC-v29 2.2: ulke sinir tabani (shared/border-base.js). Yalniz 'il' yazilir; yoksa eski taban (countries-50m) ve
  // alan hic yazilmaz (eski komite ac-kaydet bayt bayt ayni). Gecis kurali session:update'te (borderBasePatchError).
  if (normalizeBorderBase(src.borderBase)) out.borderBase = normalizeBorderBase(src.borderBase);
  // Harita seti sadece olusturularda secilir (session:update reddeder). Yalniz otelek bir set kaydedilir; modern
  // (bos) varsayilan alana yazilmaz, bu sayi mapSet'i olmayan eski komiteler bayt bayt ayni kalir.
  const ms = normalizeMapSet(src.mapSet);
  if (ms === MAP_SET_CARTHAGEROME) out.mapSet = ms;
  // SPEC-v39 2.3: kur tablosu (herkese acik). Bos tablo yazilmaz: eski komite ac-kaydet bayt bayt ayni. Yamadaki fx'i
  // session:update reddeder; kur yalniz fx:update ve secim/borc islemlerinin tohumlamasiyla degisir.
  const fx = normalizeFx(src.fx);
  if (fx) out.fx = fx;
  // SPEC-v41 5.4: yalniz kendi islemiyle degisir (session:update reddeder)
  const ties = normalizeTies(src.ties);
  if (ties) out.ties = ties;
  const crises = normalizeCrises(src.crises);
  if (crises) out.crises = crises;
  const pacts = normalizePacts(src.pacts);
  if (pacts) out.pacts = pacts;
  const agenda = normalizeAgenda(src.agenda);
  if (agenda) out.agenda = agenda;
  // Istemci modullerinin ekleyebilecegi basit ek ayarlar (yalniz ilkel degerler, sinirli)
  let extra = 0;
  for (const [k, v] of Object.entries(src)) {
    if (k in out || DROPPED_SETTINGS.has(k) || TYPED_SETTINGS.has(k) || extra >= 30 || !/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(k)) continue;
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) { out[k] = v; extra++; }
    else if (typeof v === 'string') { out[k] = v.slice(0, 200); extra++; }
  }
  return out;
}

// admin: true ise savedAt (son diske yazim zamani) da eklenir. Delegeye giden meta'da savedAt YOKTUR:
// gormedigi Kriz Masasi islemlerinin zamani bundan okunmasin (denetim A-4 ile ayni kural).
// SPEC-v6 3: istihbarat sirri (intelSalt) da yalniz Kriz Masasinin meta'sina girer; "taraf gozuyle bak" delegeyle ayni
// tahmini sayiyi bununla kurar. Delege meta'sinda yoktur.
// SPEC-v14 2.1: geri sayim herkese aciktir ve anahtar HER ZAMAN gider (yoksa null): istemci oturum yamasini
// birlestirir, eksik anahtar durdurulan geri sayimi ekranda tutardi.
// SPEC-v40 5: delege meta'sinda kur tablosu YOKTUR (guvenli varsayilan): hangi satirin gidecegi izleyicinin gordugu kartlara
// baglidir, realtime.js ve filterStateFor fxForViewer sonucunu ekler.
export function sessionMeta(s, { admin = false } = {}) {
  const meta = {
    id: s.id, name: s.name, nameEn: s.nameEn || '', code: s.code, settings: admin ? s.settings : withFx(settingsForViewer(s.settings, false), null), rev: s.rev, createdAt: s.createdAt,
    timer: isObj(s.timer) ? s.timer : null,
  };
  if (admin) {
    meta.savedAt = Number.isFinite(s.savedAt) ? s.savedAt : 0;
    meta.intelSalt = intelSaltOf(s);
    // SPEC-v15 5: Kriz Masasinin kayitli gorunumleri (yer imleri). Delege meta'sinda YOKTUR; tam durum yolunda
    // shared/visibility.js filterStateFor ayrica siler.
    meta.views = Array.isArray(s.views) ? s.views : [];
    // SPEC-v16 6: hazir kriz guncellemeleri; ayni kural (delege meta'sinda YOK, filterStateFor ayrica siler)
    meta.prepared = Array.isArray(s.prepared) ? s.prepared : [];
  }
  return meta;
}

// Oturumun istihbarat sirri (SPEC-v6 3): tahmini sayinin sapmasi ikon kimligi ve bununla karisir (shared/visibility.js
// approxSkew). Yalniz sunucu ve Kriz Masasi bilir; delegeye ve kriz turuna gitmez. Sunucudaki yedek dosyasina yazilir
// (ogle turu D-6: yedekten kurulan oturumda tahminler degismesin; yedek delegeye gitmez). Yoksa ya da bozuksa olusturulur.
export const INTEL_SALT_RE = /^[0-9a-f]{32}$/;
export function intelSaltOf(s) {
  if (!s || typeof s !== 'object') return '';
  if (typeof s.intelSalt !== 'string' || !INTEL_SALT_RE.test(s.intelSalt)) s.intelSalt = crypto.randomBytes(16).toString('hex');
  return s.intelSalt;
}

// Yeni bos oturum (kod ve id cakismasini db.add cozer). SPEC-v3 2: hazir katman YOK, her seyi kullanici kurar.
export function newSessionData({ name, nameEn, admin, era }) {
  const normalizedEra = normalizeEra(era);
  if (era !== undefined && !normalizedEra) throw new TypeError('Invalid era');
  const settings = normalizedEra === 'ancient' ? { era: normalizedEra, gameDate: ANCIENT_START_ISO }
    : normalizedEra ? { era: normalizedEra } : {};
  const now = Date.now();
  let tr = clampStr(name, LIMITS.name).trim();
  let en = clampStr(nameEn, LIMITS.name).trim();
  if (!tr && !en) { tr = 'Kriz Oturumu'; en = 'Crisis Session'; }
  return {
    id: newId('s'),
    name: tr,
    nameEn: en,
    code: '',
    createdAt: now,
    updatedAt: now,
    rev: 0,
    settings: normalizeSettings(settings),
    profiles: admin ? [admin] : [],
    groups: [],
    layers: [],
    items: [],
    countries: {},
    palette: [],
    factions: [],
    relations: {},
    unitTypes: [],
    battles: [],
    balance: storedBalance(NEW_SESSION_BALANCE), // SPEC-v40 3: ates gucu payi 1 dogar
    intelSalt: crypto.randomBytes(16).toString('hex'), // SPEC-v6 3: tahmini sayinin sirri (intelSaltOf)
    snapshots: [],
    log: [],
    tokens: [],
  };
}

// Gorunen ad cifti: [tr, en]. Gosterimde pick() bos olana duser.
export function profileNames(tr, en, username) {
  const a = clampStr(tr, LIMITS.name).trim();
  const b = clampStr(en, LIMITS.name).trim();
  return (!a && !b) ? [String(username || ''), ''] : [a, b];
}

export function makeProfile({
  username, displayName, displayNameEn, role, passHash, groupIds = [], canEdit = false, color, index = 0,
}) {
  // TR ve EN bagimsiz; yalniz ikisi de bossa TR alanina kullanici adi yazilir (denetim B O-1)
  const [tr, en] = profileNames(displayName, displayNameEn, username);
  return {
    id: newId('p'),
    username,
    displayName: tr,
    displayNameEn: en,
    role: ROLES.includes(role) ? role : 'delegate',
    passHash,
    groupIds: [...new Set(groupIds)],
    canEdit: !!canEdit,
    color: validColor(color) ? color : PROFILE_COLORS[index % PROFILE_COLORS.length],
    createdAt: Date.now(),
  };
}

export function findProfileByUsername(session, username) {
  if (typeof username !== 'string') return null;
  const u = username.trim().toLowerCase();
  return session.profiles.find((p) => p.username.toLowerCase() === u) || null;
}

export function adminCount(session) {
  return session.profiles.filter((p) => p.role === 'admin').length;
}

export function layerIdSet(s) { return new Set(s.layers.map((l) => l.id)); }
export function layerById(s, id) { return s.layers.find((l) => l.id === id) || null; }
export function paletteOf(s) {
  if (!Array.isArray(s.palette)) s.palette = [];
  return s.palette;
}
// SPEC-v44 1.6: saklanacak raporlar: en yeni LIMITS.battles tam rapor ve en yeni LIMITS.battleTotals toplam satiri (Set, nesneyle)
export function keptReports(list) {
  const total = (b) => isObj(b) && isObj(b.total);
  return new Set([...list.filter((b) => !total(b)).slice(-LIMITS.battles), ...list.filter(total).slice(-LIMITS.battleTotals)]);
}
// Savas alanlari her zaman var olsun (elle kurulmus oturum nesneleri ve eski kayitlar icin)
export function warOf(s) {
  for (const k of ['factions', 'unitTypes', 'battles']) if (!Array.isArray(s[k])) s[k] = [];
  if (!isObj(s.relations)) s.relations = {};
  if (!isObj(s.balance)) s.balance = storedBalance({});
  return s;
}

// Delege icin katmanin kendisi ya da icinde gorebildigi bir sey var mi?
export function layerVisibleTo(s, profile, layer) {
  if (!layer) return false;
  if (isAdmin(profile)) return true;
  const has = s.items.some((it) => it.layerId === layer.id && canSeeEntity(profile, it, layer))
    || Object.values(s.countries).some((ov) => ov.layerId === layer.id && canSeeEntity(profile, ov, layer));
  return !!viewOfLayer(profile, layer, has);
}

// Bu profile gidecek renk etiketleri (admin: hepsi)
export function visiblePalette(s, profile) {
  const pal = paletteOf(s);
  if (isAdmin(profile)) return pal;
  if (!pal.length) return [];
  const lmap = new Map(s.layers.map((l) => [l.id, l]));
  const items = s.items.filter((it) => canSeeEntity(profile, it, lmap.get(it.layerId)));
  const countries = Object.values(s.countries || {}).filter((ov) => canSeeEntity(profile, ov, lmap.get(ov.layerId)));
  return filterPalette(pal, items, countries);
}

// SPEC-v38 Kisim 2 (inceleme B4): kullaniciya giden metin "renk etiketi" demez; palet satiri arayuzde tarafin lejant satiridir
export const LEGEND_ROW_404 = Object.freeze(['Lejant satırı bulunamadı', 'Legend row not found']);
export const LEGEND_ROW_CAP = () => [`En fazla ${LIMITS.palette} lejant satırı olabilir`, `At most ${LIMITS.palette} legend rows are allowed`];

// Varligin renk etiketi baglantilarini dogrula. allowed: kullanilabilir etiket id'leri.
// mode 'fail': yeni verilen bilinmeyen etikette hata; 'clear': baglantiyi sessizce kaldir (ice aktarma).
// prev: varligin onceki hali; onceden kalmis (artik olmayan) bir baglanti hata vermez, temizlenir.
export function checkPaletteRefs(entity, allowed, mode = 'fail', prev = null) {
  for (const key of ['style', 'icon']) {
    const spec = entity[key];
    if (!spec || !spec.paletteId || allowed.has(spec.paletteId)) continue;
    const inherited = prev && prev[key] && prev[key].paletteId === spec.paletteId;
    if (mode === 'clear' || inherited) entity[key] = { ...spec, paletteId: '' };
    else fail(...LEGEND_ROW_404);
  }
}

export function paletteIdSet(s) { return new Set(paletteOf(s).map((c) => c.id)); }

export function maxOrder(list) {
  return list.reduce((m, l) => Math.max(m, Number.isFinite(l.order) ? l.order : 0), -1);
}

export function uniqueIdIn(existing, id, prefix) {
  let out = id;
  while (!out || existing.has(out)) out = newId(prefix);
  return out;
}

export function existingProfileIds(s) { return new Set(s.profiles.map((p) => p.id)); }
export function existingGroupIds(s) { return new Set(s.groups.map((g) => g.id)); }

export function cleanGroupIds(s, v) {
  const gids = existingGroupIds(s);
  return Array.isArray(v) ? [...new Set(v.filter((g) => typeof g === 'string' && gids.has(g)))] : [];
}

export function deepCopy(v) { return structuredClone(v); }

export function fmtDate(ms, locale = 'tr-TR') {
  try {
    return new Date(ms).toLocaleString(locale, { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return new Date(ms).toISOString().replace('T', ' ').slice(0, 16);
  }
}

// ---- kriz turlari (SPEC-v7 1). Turun icerigi ayri dosyadadir (server/snapshots.js); oturumda yalniz baslik durur.
// realtime.js on adimi icerigi dosyaya yazar ya da okur ve ctx'e koyar (ctx.rounds = true: dosya kipi):
//   ctx.round      snapshot:create'te yazilan turun basligi; snapshot:restore'da okunan tur ({ id, data })
//   ctx.autoRound  geri yukleme oncesi otomatik turun yazilan basligi (snapshot:restore, backup:restore)
//   ctx.roundFiles dosyasi duran tur kimlikleri (Set, snapshot:list)
// ctx.rounds yoksa (saf kullanim, testler) eski bicim calisir: icerik basligin data alaninda. Eski bicimdeki tur (goc
// edilmemis oturum) dosya kipinde de geri yuklenir. Silinen ya da sinir yuzunden dusen turlarin kimlikleri
// sonucta removedRounds ile doner; realtime.js dosyalarini siler.

// Turun icerigi: oturumun o anki durumunun derin kopyasi (gunluk ve animasyon kaydi haric)
export function roundContent(s) {
  const fx = normalizeFx(isObj(s.settings) ? s.settings.fx : null);
  return deepCopy({
    layers: s.layers,
    items: s.items,
    countries: s.countries,
    palette: paletteOf(s),
    factions: warOf(s).factions,
    relations: s.relations,
    unitTypes: s.unitTypes,
    // Tur gunlukleri kriz turlarina alinmaz: en fazla 50 tur x 50 rapor diski gereksiz sisirirdi.
    // Geri yuklemede rapor oturumda hala duruyorsa gunlugu ondan alinir (restoreContent).
    battles: s.battles.map(({ roundsLog, replay, ...rest }) => rest),
    balance: s.balance, // SPEC-v6: denge ayarlari da kriz turuyla geri gelir
    // SPEC-v13 M-3: oyun tarihi (yoksa null: tura donunce tarih de kalkar) ve gun saati/hava. Kamera ve altlik alinmaz
    era: normalizeEra(isObj(s.settings) ? s.settings.era : null) || undefined,
    gameDate: normalizeGameDate(s.settings && s.settings.gameDate) || null,
    conditions: normalizeConditions(s.settings && s.settings.conditions),
    // v19: son bilinen konum isaretleri (bos liste de yazilir: bu kayda donmek o anki "isaret yok" halini getirir)
    lastSeen: Array.isArray(s.lastSeen) ? s.lastSeen : [],
    // SPEC-v35 1.7: hukumet kartlari (bos nesne de yazilir: bu kayda donmek o anki "kart yok" halini getirir)
    govs: isObj(s.govs) ? s.govs : {},
    // SPEC-v39 Asama 3: kur tablosu kartlarla birlikte gelir (borc yuku ve bagli degerler o gunun kuruyla). SPEC-v40 BR-05: bos tablo
    // da yazilir (bu kayda donmek o anki "kur yok" halini getirir); alani hic olmayan eski kayda donunce bugunku kur kalir.
    fx: fx || {},
    // SPEC-v41 5.4: yaptirimlar ve anlasmalar (bos liste de yazilir: o anki "bag yok"); alani olmayan eski kayitta bugunku kalir
    ties: normalizeTies(isObj(s.settings) ? s.settings.ties : null) || [],
    crises: normalizeCrises(isObj(s.settings) ? s.settings.crises : null) || [], // SPEC-v42: ayni kural
    // SPEC-v44: anlasmalar ve hatirlatmalar oyun tarihiyle birlikte o gune doner (ayni kural)
    pacts: normalizePacts(isObj(s.settings) ? s.settings.pacts : null) || [],
    agenda: normalizeAgenda(isObj(s.settings) ? s.settings.agenda : null) || [],
  });
}

// Yeni turun ust bilgisi (icerik yok): ad bossa tarihli varsayilan ad
export function roundMeta(name, nameEn, by, auto = false) {
  const now = Date.now();
  let tr = clampStr(name, LIMITS.name).trim();
  let en = clampStr(nameEn, LIMITS.name).trim();
  if (!tr && !en) {
    tr = `Kayıt noktası ${fmtDate(now)}`;
    en = `Save point ${fmtDate(now, 'en-GB')}`;
  }
  return { id: newId('n'), name: tr, nameEn: en, createdAt: now, by, ...(auto ? { auto: true } : {}) };
}

// realtime.js on adimi: snapshot:create isteginden yazilacak turun ust bilgisi (gecersiz ad iki dilli hata firlatir)
export function prepareRound(op, P) {
  if (!isObj(op)) fail('Geçersiz işlem', 'Invalid operation');
  checkTextFields(op, NAME_FIELDS);
  return roundMeta(op.name, op.nameEn, P && P.id ? P.id : '');
}

// realtime.js on adimi: geri yukleme oncesi otomatik turun ust bilgisi
export function prepareAutoRound(P) {
  const now = Date.now();
  return roundMeta(`Geri yükleme öncesi (${fmtDate(now)})`, `Before restore (${fmtDate(now, 'en-GB')})`, P && P.id ? P.id : '', true);
}

// Basligi listeye ekler; sinir asilinca once en eski otomatik kayit, otomatik yoksa en eski elle alinan duser (SPEC-v46 O4; yeni eklenen
// dusmez). Istemci ayni kurali onceden yazar (public/js/rounds.js roundToDrop). Doner: dusen basliklar
export function addRound(s, header) {
  if (!Array.isArray(s.snapshots)) s.snapshots = [];
  const gone = [];
  while (s.snapshots.length >= SNAPSHOT_MAX) gone.push(...s.snapshots.splice(Math.max(0, s.snapshots.findIndex((n) => n && n.auto === true)), 1));
  s.snapshots.push(header);
  return gone;
}
// Yanit: dusen elle alinmis kaydin adi ({ dropped: { name, nameEn } }); otomatik kayit sessiz duser
const droppedName = (gone) => {
  const n = gone.find((x) => x.auto !== true);
  return n ? { dropped: { name: n.name || '', nameEn: n.nameEn || '' } } : {};
};
// Dosya kipi: baslik eklenir, dusen dosyalar r.removedRounds ile silinir. Doner: yanita eklenecek alanlar
export function keepRound(s, r, header) {
  const gone = addRound(s, header);
  r.removedRounds = gone.map((n) => n.id);
  return droppedName(gone);
}

// Dosya kipinde realtime.js'in yazdigi baslik gecerli mi?
export function writtenHeader(h) {
  if (!isObj(h) || typeof h.id !== 'string' || !h.id || isObj(h.data)) {
    fail('Kayıt noktası diske yazılamadı', 'The save point could not be written to disk');
  }
  return h;
}

// Eski bicim (ctx.rounds yok): icerik basligin data alaninda
export function pushSnapshot(s, name, nameEn, by, auto = false) {
  const snap = { ...roundMeta(name, nameEn, by, auto), data: roundContent(s) };
  addRound(s, snap);
  return snap;
}

// Oge yamasinda style/icon kismi gelebilir: eskisiyle birlestir
export function mergeItemPatch(old, patch) {
  const out = { ...old, ...patch };
  if (isObj(patch.style)) out.style = { ...(old.style || {}), ...patch.style };
  if (isObj(patch.icon)) out.icon = { ...(old.icon || {}), ...patch.icon };
  return out;
}

// SPEC-v3 7: oge (ya da ulke degisikligi) baska katmana tasinip ayni istekte gorunurluk gonderilmemisse
// gorunurluk yeni katmaninkine doner ('inherit'). Kural her yoldan (item:update, items:bulkUpdate,
// country:update) ayni isler; istemci tasirken gorunurluk gondermez.
export function inheritOnLayerMove(old, next, patch) {
  if (!old || next.layerId === old.layerId) return next;
  if (hasOwn(patch, 'visibility') && patch.visibility !== undefined) return next;
  next.visibility = normalizeVisibility({ mode: 'inherit' });
  return next;
}

// Anahtar sirasindan bagimsiz karsilastirma; updatedAt sayilmaz
export function stableJson(v) {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

const ownKey = (o, k) => Object.prototype.propertyIsEnumerable.call(o, k);

// Hole'lu (seyrek) dizi: stableJson bos yeri bos dizge yazar; boyle diziler birebir sonuc icin dizgeyle karsilastirilir
function hasHole(arr) {
  for (let i = 0; i < arr.length; i++) if (!(i in arr)) return true;
  return false;
}

// stableJson(x) === stableJson(y) ile ayni sonuc, dizge kurmadan ve ilk farkta erken cikarak (aksam denetimi DELEGE-1:
// 20.000 ogelik turda alan basina iki tam dizge saniyelerce olay dongusunu kilitliyordu). Ayni referans hemen esit.
export function sameJson(x, y) {
  if (x === y) return true;
  const ax = Array.isArray(x);
  const ay = Array.isArray(y);
  if (ax || ay) {
    if (!ax || !ay) return false;
    if (x.length !== y.length) return hasHole(x) || hasHole(y) ? stableJson(x) === stableJson(y) : false;
    for (let i = 0; i < x.length; i++) {
      const u = x[i];
      const v = y[i];
      // bos yer undefined okunur: yalniz o zaman denetlenir
      if ((u === undefined || v === undefined) && (!(i in x) || !(i in y))) return stableJson(x) === stableJson(y);
      if (u !== v && !sameJson(u, v)) return false;
    }
    return true;
  }
  const ox = isObj(x);
  const oy = isObj(y);
  if (ox || oy) {
    if (!ox || !oy) return false;
    let n = 0;
    for (const k of Object.keys(x)) {
      const u = x[k];
      if (u === undefined) continue;
      n++;
      const v = y[k];
      if (v === undefined || (u !== v && !sameJson(u, v)) || !ownKey(y, k)) return false;
    }
    for (const k of Object.keys(y)) if (y[k] !== undefined) n--;
    return n === 0;
  }
  return JSON.stringify(x === undefined ? null : x) === JSON.stringify(y === undefined ? null : y);
}

export function sameContent(a, b) {
  return sameJson({ ...a, updatedAt: 0 }, { ...b, updatedAt: 0 });
}

export function pickFields(obj, keys) {
  const out = {};
  if (!isObj(obj)) return out;
  for (const k of keys) if (hasOwn(obj, k)) out[k] = obj[k];
  return out;
}

// Gunluk basligi: varligin iki dilli adi
export function setTitle(r, tr, en, fallback = '') {
  r.title = tr || en || fallback;
  r.titleEn = en || tr || fallback;
}

// Ulke degisikligi icin gunluk basligi (son-kabul D-1): Kriz Masasinin verdigi ad; yoksa Natural Earth adi
// (TR = nameTr, EN = name); o da yoksa kod.
// v29: il adi "Hatay (Suriye)": parantezde ilin bugunku sahibi (s verilince; shared/admin1.js ownerOf)
export function setCountryTitle(r, ov, code, s = null) {
  if (ov && (ov.name || ov.nameEn)) { setTitle(r, ov.name, ov.nameEn, code); return; }
  const ne = countryNameOf(code, s && isProvinceCode(code) ? provinceOwnerName(s, code, ov) : undefined);
  setTitle(r, ne ? ne.nameTr : '', ne ? ne.name : '', code);
}

// Ilin sahibinin iki dilli adi ({ name, nameTr }): ulke kodunda Natural Earth adi, devlet ogesinde ogenin basligi
export function provinceOwnerName(s, code, ov) {
  const owner = ownerOf(code, ov, s.settings);
  if (!isItemOwner(owner)) return owner;
  const it = (s.items || []).find((i) => i.id === owner);
  const tr = it ? it.title || it.titleEn || '' : '';
  return tr ? { nameTr: tr, name: (it && it.titleEn) || tr } : '';
}

// { profiles, groups } listesinden olmayan kimlikleri atar; ikisi de bos kalirsa null
export function cleanParties(v, pids, gids) {
  const p = normalizeParties(v);
  if (!p) return null;
  return normalizeParties({ profiles: p.profiles.filter((x) => pids.has(x)), groups: p.groups.filter((x) => gids.has(x)) });
}

// Oge yamasinin savas alanlari (yalniz Kriz Masasi, yalniz ikon). Sayilar, puanlar normalize edilirken sinirlanir;
// burada yalniz baglanti ve satir sayisi denetlenir.
// SPEC-v6 1: tahkimat, cephane, ikmal, deneyim, onarim ve istihbarat alanlari da yalniz Kriz Masasinin. SPEC-v8 2: sarsilma
// SPEC-v9 1.4: iyilesen yaralilar (recovering). SPEC-v11 karar 7: istihbarat acilisinin aciklama bayragi (intelNotes)
// SPEC-v12 3.4: aciklamayi goren acilis taraflari (intelNotesFor). SPEC-v25 1.7: komutanlik, bag, tahmin tohumu, forcesFor
// SPEC-v27 1.6: satir sirasi kaydi (rowOrder)
export const WAR_ITEM_FIELDS = ['factionId', 'forces', 'forcesHidden', 'fort', 'ammo', 'cutOff', 'veterancy', 'battles', 'repairs', 'intel', 'shaken',
  'recovering', 'intelNotes', 'intelInherit', 'intelNotesFor', 'command', 'commandId', 'intelSeed', 'forcesFor', 'rowOrder', 'cover', 'siege', 'payer', 'toll'];

export const FORT_SET = new Set(['trench', 'network']);

export function withoutWarFields(it) {
  const rest = { ...it };
  for (const k of WAR_ITEM_FIELDS) delete rest[k];
  delete rest.forcesVisible;
  return rest;
}

// Delegenin gordugu kopya iki halde de ayni mi? (faction, cephane, ikmal, deneyim, onarim ve gizli birlik listesi ona
// gitmez). Birlik listesi acikken kesin sayilar ve tahkimat gider; gizliyken yalniz intel taraflarina tahmini sayilar ve
// tahkimat gider (shared/visibility.js). updatedAt butun delegelerde ortak oldugu icin karsilastirma bunlarin hepsini kapsar.
// salt: oturumun istihbarat sirri (delegenin gordugu tahmini sayi onunla kurulur)
function delegateForces(x, salt) {
  const fort = FORT_SET.has(x.fort) ? x.fort : '';
  // acik listede intel listesi kimin kesin, kimin tahmini sayi gordugunu belirler
  if (x.forcesHidden !== true) return { forces: x.forces || [], fort, intel: isObj(x.intel) ? x.intel : null };
  if (!isObj(x.intel)) return null;
  // SPEC-v22: gemideki hava grubunun tahmini sayilari da (alan yoksa eski bicim)
  const guess = approxOf(x, salt); // SPEC-v25 3.7: bolme parcasi kaynagin sapmasiyla
  const approx = (x.forces || []).filter((r) => r.count > 0).map((r) => (Array.isArray(r.embarked)
    ? [r.typeId, guess(r.count), r.embarked.filter((e) => e && e.count > 0).map((e) => [e.typeId, guess(e.count)])]
    : [r.typeId, guess(r.count)]));
  return { approx, fort, intel: x.intel };
}
// SPEC-v35 1.5: ekonomik tesisin delegeye giden kismi tur, sahip ve durumdur; rakamlar (gelir, gider, not) yalniz sahibin
// delegasyonuna gider. Yalniz rakam degistiyse ortak updatedAt korunur (delegasyonun kopyasi yine yama ile gider).
// SPEC-v36 3: durum turetilmis haliyle sayilir (ikonun status'u ve economy.state'in kotusu, economyView ile ayni). Etkiler
// (economy.effects) gelir ve gider gibi yalniz sahibin delegasyonuna giden rakamdir: sayilmaz. Sayilsaydi yalniz etki degisince
// ortak updatedAt oynar, etkiyi goremeyen rakibe yeni damgali oge yamasi gider ve gizli rakamin degistigi anla birlikte sizardi
// (v36 1A incelemesi). Delegasyon yine yamayi alir (economyView kopyasi farkli); kartin etkin degeri kart yamasiyla gider.
const delegateEcon = (x) => (isObj(x.economy) ? { kind: x.economy.kind, owner: x.economy.owner || '', state: economyStateOf(x) } : null);
const delegateRest = (x) => { const out = withoutWarFields(x); delete out.economy; return out; };
export function sameForDelegates(a, b, salt = '') {
  return sameContent(delegateRest(a), delegateRest(b)) && sameJson(delegateForces(a, salt), delegateForces(b, salt)) && sameJson(delegateEcon(a), delegateEcon(b));
}

// v49 F-10: tek islemde degisen ulkeler ayni damgayi tasir (her adim kendi aninin damgasini yaziyordu): delegenin listesi onlari tek satirda
// toplar (public/js/updates.js). before: islemden onceki s.countries kopyasi
export function oneCountryStamp(s, before) {
  const at = Date.now();
  for (const [code, ov] of Object.entries(s.countries)) {
    const old = Object.hasOwn(before, code) ? before[code] : null;
    if (ov !== old && ov.updatedAt !== (old && old.updatedAt)) s.countries[code] = { ...ov, updatedAt: at };
  }
}

// v49 D-1: oge kime gorunur, kim duzenler ve neyle birlikte yayinlanir: delegenin kopyasinda yazmaz (canEdit disinda). Yalniz bunlar degisince
// damga (updatedAt) korunur: ogeyi zaten goren girise "Degisti" haberi gitmez, yeni goren onu "Yeni" diye alir. Hicbir delege gormuyorken
// acilan ogede damga acilis anidir. Istihbaratla acilan girisin sayisi degisiyorsa (tahmini ya da kesin) icerik degismis sayilir.
// layer: ogenin islemden onceki katmani, nextLayer: sonraki hali
const withoutSight = ({ visibility, editors, linked, intel, ...rest }) => rest; // eslint-disable-line no-unused-vars
const someDelegate = (s, test) => s.profiles.some((p) => !isAdmin(p) && test(p));
const anySees = (s, e, layer) => { const vis = effectiveVisibility(e, layer); return someDelegate(s, (p) => seesWith(p, e, vis)); };
export function keepsStamp(s, old, next, layer = layerById(s, old.layerId), nextLayer = layer) {
  const salt = intelSaltOf(s);
  if (sameForDelegates(old, next, salt)) return true;
  if (!sameForDelegates({ ...withoutSight(old), intel: old.intel }, { ...withoutSight(next), intel: old.intel }, salt)) return false;
  if (!anySees(s, old, layer)) return false;
  return !(old.intel || next.intel) || !someDelegate(s, (p) => (isIntelParty(p, old) || isIntelParty(p, next))
    && sightOf(p, old, layer) > 0 && sightOf(p, next, nextLayer) > 0 && sightOf(p, old, layer) !== sightOf(p, next, nextLayer));
}
// Ulke degisikliginde ayni kural; taslak ve baglar delegeye hic gitmez
const countryCopy = ({ pending, linked, ...rest }) => rest; // eslint-disable-line no-unused-vars
export function keepsCountryStamp(s, old, next, layer = layerById(s, old.layerId)) {
  const [a, b] = [countryCopy(old), countryCopy(next)];
  if (sameContent(a, b)) return true;
  return sameContent(withoutSight(a), withoutSight(b)) && !old.draftOnly && anySees(s, old, layer);
}

// ---- v24: ops.js'ten tasinan hesap, tavan ve renk etiketi yardimcilari (ops.js ve ops-party.js ortak kullanir)

// Kayit sayisi tavanlarinin gerekcesi server/ops.js'te (SESSION_MAX_ITEMS)
export const SESSION_MAX_COUNTRIES = 2000; // ulke degisikligi kaydi (kod uzayi sinirsiz oldugu icin)
export const SESSION_MAX_LAYERS = 2000;
export const SESSION_MAX_PROFILES = 1000;
export const SESSION_MAX_GROUPS = 1000;

// Kayit sayisi tavani (katman, profil, grup, ulke degisikligi): yalniz yeni kayit ekleyen islem sorar
export const COUNT_CAPS = {
  layers: [SESSION_MAX_LAYERS, 'katman', 'layers'],
  profiles: [SESSION_MAX_PROFILES, 'giriş', 'sign-ins'],
  groups: [SESSION_MAX_GROUPS, 'grup', 'groups'],
  countries: [SESSION_MAX_COUNTRIES, 'ülke değişikliği', 'country changes'],
};
export function checkCountCap(s, kind, add = 1) {
  if (add <= 0) return;
  const [max, tr, en] = COUNT_CAPS[kind];
  const have = kind === 'countries' ? (isObj(s.countries) ? Object.keys(s.countries).length : 0)
    : (Array.isArray(s[kind]) ? s[kind].length : 0);
  if (have + add > max) {
    fail(`Bu komitede en fazla ${max} ${tr} olabilir; yenisi için eskilerden silin`,
      `This committee can have at most ${max} ${en}; delete old ones to add more`);
  }
}

// SPEC-v25 1.4: komite basina komutanlik tavani; yalniz yeni komutanlik doguran islem sorar (dosyadan gelen fazlasi kalir)
export function checkCommandCap(s, add = 1) {
  if (s.items.filter(isCommand).length + add > COMMANDS_MAX) fail(SPLIT_TEXT.commands.tr, SPLIT_TEXT.commands.en);
}

// SPEC-v25 1.4: bagli bir ikon komutanlik olunca zinciri bir kademe uzar; 12'yi asacaksa ret (sessizce kopmasin).
// items: yazilacak hal (ogenin yeni nesnesi dahil)
export function checkTier(items, item) {
  if (!isCommand(item) || !item.commandId) return;
  const byId = new Map(items.map((it) => [it.id, it]));
  byId.set(item.id, item);
  if (!linkOk(item, byId)) fail(LINK_TEXT.depth.tr, LINK_TEXT.depth.en);
}

// ---- reqId: yaniti kaybolan istek yeniden gelince ikinci kayit dogmaz (party:create, command:create). Bellekte, komite nesnesi
// basina; diske yazilmaz. Anahtar Kriz Masasi hesabini da tasir (baska masa baskasinin sonucunu almaz).
export const REQ_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
export const REQ_TTL_MS = 10 * 60 * 1000;
export const REQ_MAX = 200; // komite basina hatirlanan sonuc
export function createReqMemory() {
  const memory = new WeakMap();
  return {
    recall(s, P, reqId, now) {
      const hit = (memory.get(s) || new Map()).get(`${P.id}\n${reqId}`);
      return hit && now - hit.t < REQ_TTL_MS ? hit.value : null;
    },
    remember(s, P, reqId, value, now) {
      if (!memory.has(s)) memory.set(s, new Map());
      const m = memory.get(s);
      for (const [k, v] of m) if (now - v.t >= REQ_TTL_MS) m.delete(k);
      while (m.size >= REQ_MAX) m.delete(m.keys().next().value);
      m.set(`${P.id}\n${reqId}`, { t: now, value });
    },
  };
}

// admin: Kriz Masasi profilinin yeni sifresi (en az MIN_ADMIN_PASSWORD, gece O-4); taraf sifresi MIN_PASSWORD
export function checkPassword(pw, admin = false) {
  if (admin ? !validAdminPassword(pw) : !validPassword(pw)) {
    const min = admin ? MIN_ADMIN_PASSWORD : MIN_PASSWORD;
    fail(admin ? `Kriz Masası şifresi ${min} ile ${LIMITS.password} karakter arasında olmalı` : `Şifre ${min} ile ${LIMITS.password} karakter arasında olmalı`,
      admin ? `The Crisis Staff password must be between ${min} and ${LIMITS.password} characters` : `Password must be between ${min} and ${LIMITS.password} characters`);
  }
}

export const USERNAME_ERR = ['Kullanıcı adı 2-64 karakter olmalı; harf, rakam, _ . - kullanılabilir',
  'Username must be 2-64 characters; letters, digits, _ . - are allowed'];
export const USERNAME_TAKEN = ['Bu kullanıcı adı oturumda zaten var', 'This username already exists in the session'];

// Renk etiketini kaldirir. Bagli ogeler ve ulke degisiklikleri etiketin son renklerini kendi alanlarina yazar, paletteId
// bosaltilir.
export function removePaletteEntry(s, r, entry) {
  const detach = (spec) => {
    if (!spec || spec.paletteId !== entry.id) return spec;
    const rc = resolveColors(spec, [entry]);
    return { ...spec, paletteId: '', color: rc.color, color2: entry.color2 || '', pattern: entry.pattern || 'solid', fg: entry.fg || '' };
  };
  const now = Date.now();
  s.items = s.items.map((it) => {
    if (!paletteIdsOf(it).includes(entry.id)) return it;
    const next = { ...it, style: detach(it.style), updatedAt: now };
    if (it.icon) next.icon = detach(it.icon);
    r.changed.items.add(it.id);
    return next;
  });
  for (const [code, ov] of Object.entries(s.countries)) {
    const inDraft = isObj(ov.pending) && paletteIdsOf(ov.pending).includes(entry.id);
    if (!paletteIdsOf(ov).includes(entry.id) && !inDraft) continue;
    // Yalniz taslakta kullanilan etiket: delegenin gordugu kopya (updatedAt dahil) degismez
    const next = { ...ov, style: detach(ov.style), updatedAt: paletteIdsOf(ov).includes(entry.id) ? now : ov.updatedAt };
    if (inDraft) next.pending = { ...ov.pending, style: detach(ov.pending.style) };
    s.countries[code] = next;
    r.changed.countries.add(code);
  }
  s.palette = paletteOf(s).filter((c) => c.id !== entry.id);
  r.changed.palette.add(entry.id);
}

// Govdesi shared/visibility.js'te (SPEC-v25: "kendi tarafina goster" plani istemcide de kurulur); ice aktarma yollari ayni
export { setIntelNotes } from '../shared/visibility.js';

// ---- v24: tarafin girisleri ve lejant etiketi (faction.tagId; server/ops-party.js, ops-war.js ve ops.js ortak kullanir)

// Bir tarafin girisleri (ya da kabineleri) en cok PARTY_IDS_MAX; fazlasi sessizce kirpilmaz
export function checkPartyCount(n) {
  if (n > PARTY_IDS_MAX) {
    fail(`Bir tarafa en çok ${PARTY_IDS_MAX} giriş ya da kabine bağlanabilir`, `At most ${PARTY_IDS_MAX} sign-ins or cabinets can be linked to a party`);
  }
}

// SPEC-v41 1: tarafin ulkesi: ulke kodu, haritadaki devlet, '-' (ulkesi yok) ya da bos (kendiliginden)
export function checkPartyCountry(s, v) {
  if (!v) return;
  const c = normalizePartyCountry(v);
  const known = c === NO_COUNTRY || (isItemOwner(c) ? s.items.some((x) => x.id === c && x.type === 'polygon' && x.kind === 'state') : !!c && !!countryNameOf(c));
  if (!known) fail('Tarafın ülkesi bulunamadı', 'The country of the party was not found');
}

// Herkese acik taraf etiketi: tarafin adi ve rengi; ikona baglanmaz. Doner: yeni kayit (listeye eklenmis)
export function addPartyTag(s, r, faction) {
  const pal = paletteOf(s);
  if (pal.length >= LIMITS.palette) {
    fail(...LEGEND_ROW_CAP());
  }
  const entry = normalizePaletteEntry({ name: faction.name, color: faction.color, public: true }, maxOrder(pal) + 1);
  entry.id = uniqueIdIn(paletteIdSet(s), entry.id, 'c');
  s.palette = [...pal, entry];
  r.changed.palette.add(entry.id);
  return entry;
}

// Ad ya da renk degisince etiket de degisir (yalniz degisen alan; etiketin oteki alanlari oldugu gibi kalir)
export function syncPartyTag(s, r, old, faction) {
  if (!faction.tagId || (old.name === faction.name && old.color === faction.color)) return;
  s.palette = paletteOf(s).map((c) => {
    if (c.id !== faction.tagId) return c;
    const next = { ...c };
    if (old.name !== faction.name) { next.name = faction.name; next.nameEn = ''; }
    if (old.color !== faction.color) next.color = faction.color;
    r.changed.palette.add(c.id);
    return next;
  });
}

// Etiket silinince ya da gizlenince onu gosteren lejant bagi duser (etiket bundan sonra siradan bir renk etiketidir)
export function clearTagRefs(s, r, tagId) {
  s.factions = s.factions.map((f) => {
    if (f.tagId !== tagId) return f;
    const { tagId: gone, ...next } = f; // eslint-disable-line no-unused-vars
    r.changed.factions.add(f.id);
    return next;
  });
}

// Bir profil butun taraflarin girislerinden cikar (rol Kriz Masasi olunca, E17)
export function unlinkProfile(s, r, profileId) {
  s.factions = s.factions.map((f) => {
    if (!isObj(f.parties) || !Array.isArray(f.parties.profiles) || !f.parties.profiles.includes(profileId)) return f;
    const parties = normalizeParties({ ...f.parties, profiles: f.parties.profiles.filter((id) => id !== profileId) });
    const next = { ...f };
    if (parties) next.parties = parties; else delete next.parties;
    r.changed.factions.add(f.id);
    return next;
  });
}

// v24 duzeltme S-4 (E17): kayit noktasina ve yedege donuste Kriz Masasi kimlikleri taraflarin girislerinden cikar. Diskten
// okumada cagrilmaz (eski komite acilinca hicbir sey yazilmaz).
export function dropAdminParties(s) {
  const admins = new Set(s.profiles.filter((p) => isAdmin(p)).map((p) => p.id));
  s.factions = s.factions.map((f) => {
    if (!isObj(f.parties) || !Array.isArray(f.parties.profiles) || !f.parties.profiles.some((id) => admins.has(id))) return f;
    const parties = normalizeParties({ ...f.parties, profiles: f.parties.profiles.filter((id) => !admins.has(id)) });
    const next = { ...f };
    if (parties) next.parties = parties; else delete next.parties;
    return next;
  });
}

// Lejant baglarinin tutarliligi (diskten okuma, kayit noktasina donus, proje, sablon): var olmayan ya da herkese acik
// olmayan etikete isaret eden bag ve ikinci kez kullanilan etiket duser. orphans: kimligi bu kumede olup artik hicbir
// tarafin gostermedigi etiket SILINIR (kayit noktasiyla giden tarafin adi lejantta kalmasin).
export function pruneTags(s, r, orphans = null) {
  if (!orphans && !s.factions.some((f) => f.tagId !== undefined)) return;
  const pal = paletteOf(s);
  const open = new Set(pal.filter((c) => c.public === true).map((c) => c.id));
  const owned = new Set();
  s.factions = s.factions.map((f) => {
    if (f.tagId === undefined) return f;
    if (open.has(f.tagId) && !owned.has(f.tagId)) { owned.add(f.tagId); return f; }
    const { tagId, ...next } = f; // eslint-disable-line no-unused-vars
    return next;
  });
  for (const id of orphans || []) {
    const entry = owned.has(id) ? null : pal.find((c) => c.id === id && c.public === true);
    if (entry) removePaletteEntry(s, r, entry);
  }
}
