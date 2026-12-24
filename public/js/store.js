// Istemci durumu. Sunucudan gelen 'state' ve 'patch' mesajlari buraya yazilir;
// arayuz modulleri yalniz store.view() uzerinden okur ve olaylara abone olur.
import { pageBuild } from './asset.js';
import { filterStateFor, canEditEntity, isAdmin } from '/shared/visibility.js';
import { MULTI_MAX } from '/shared/move.js';
import { PUBLIC_VIEWER } from '/shared/public-viewer.js';
import { mergeBulletinReads } from '/shared/bulletin-reads.js';
import { composeRoundState, publicRoundView } from './roundplay-core.js';
import { mapSame, withGivenName, withTypeName } from '/shared/given-names.js';

const listeners = new Map();

function emptyState() {
  return { session: null, me: null, profiles: [], groups: [], layers: [], items: [], countries: {}, palette: [], factions: [], relations: {}, unitTypes: [], battles: [], balance: null, bulletins: [], lastSeen: [], commands: [], govs: {}, log: [], online: [] };
}

// after (v49 D-2): { kimlik: onceki komsunun kimligi | '' (en basta) }; listenin ortasina giren oge eski yerine konur, yoksa sona
function upsertById(arr, list, after = null) {
  const idx = new Map(arr.map((x, i) => [x.id, i]));
  const placed = [];
  for (const x of list) {
    if (idx.has(x.id)) arr[idx.get(x.id)] = x;
    else if (after && Object.hasOwn(after, x.id)) placed.push(x);
    else { idx.set(x.id, arr.length); arr.push(x); }
  }
  for (const x of placed) {
    const at = after[x.id] ? arr.findIndex((y) => y.id === after[x.id]) : -1;
    if (at < 0 && after[x.id]) arr.push(x); else arr.splice(at + 1, 0, x);
  }
}

// SPEC-v48 A2: uygulamanin verdigi eski tek dilli adlar gorunuste iki dillidir; kayda yazilmaz (shared/given-names.js)
const inside = (o, key, fn) => { const next = o && Array.isArray(o[key]) ? mapSame(o[key], fn) : null; return next && next !== o[key] ? { ...o, [key]: next } : o; };
const shownRow = (r) => inside(withTypeName(r), 'embarked', withTypeName);
const shownForces = (it) => inside(it, 'forcesView', shownRow);
const shownItem = (it) => shownForces(withGivenName(it));
const shownMark = (m) => {
  if (!m || !m.view) return m;
  const { title, titleEn } = withGivenName({ ...m.view, type: 'marker' });
  const view = shownForces(m.view);
  if (title === view.title && titleEn === view.titleEn) return view === m.view ? m : { ...m, view };
  return { ...m, view: { ...view, title, titleEn } };
};
const shownHeld = (f) => inside(f, 'held', (h) => inside(h, 'units', shownItem)); // esir defterinde saklanan birlikler
const SHOWN = { items: shownItem, unitTypes: withTypeName, lastSeen: shownMark, factions: shownHeld };
function withShownNames(state) {
  return Object.entries(SHOWN).reduce((s, [key, fn]) => inside(s, key, fn), state);
}

function sameList(a, b) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

function removeById(arr, ids) {
  const set = new Set(ids);
  return arr.filter((x) => !set.has(x.id));
}

// Yalniz "meta" alanlar (kayit saati, kilit, rev) tasiyan oturum yamasi harita verisini degistirmez
// saveError (SPEC-v13 I-1): diske yazilamiyor uyarisi, yalniz Kriz Masasina; harita verisi degil
// timer (SPEC-v14 2.2): oturum geri sayimi; +1 dk kirk delegenin haritasini yeniden cizdirmesin. Geri sayimi gosteren
// dinleyici d.meta dogruyken de d.session'a bakar.
// views (SPEC-v15 5): Kriz Masasinin kayitli gorunumleri; yalniz Kriz Masasi yamasinda gelir, harita verisi degildir.
// prepared (SPEC-v16 6): Kriz Masasinin hazir guncellemeleri; yalniz Kriz Masasi yamasinda gelir, harita verisi degildir.
const META_SESSION_KEYS = new Set(['savedAt', 'lockLost', 'rev', 'saveError', 'timer', 'prepared', 'views']);
// Harita/panel verisi tasiyan yama anahtarlari; bunlardan biri varsa yama meta degildir. Kriz bulteni (SPEC-v9 2.1)
// bilerek yok: haritayi degistirmez; Gelismeler paneli detail.bulletins'e bakar.
// bulletinReads (v19 okundu bilgisi) yalniz Kriz Masasina gelen ust duzey yama anahtaridir ve bilerek yok: meta yama.
// lastSeen (v19 son bilinen konum isaretleri) haritada cizilir: veri sayilir.
// commands (SPEC-v25 5.4): delegenin kendi tarafinin komutanlik agaci; agac ve vurgu okur: veri sayilir.
// govs (SPEC-v35): hukumet kartlari; ulke ve devlet paneli okur: veri sayilir.
const DATA_PATCH_KEYS = ['items', 'layers', 'countries', 'profiles', 'groups', 'palette', 'factions', 'unitTypes', 'battles', 'relations', 'balance', 'lastSeen', 'commands', 'govs'];

// SPEC-v25 7.4: secim bekleyen kipler
export const PICK_MODES = Object.freeze(['attach', 'attack', 'strike', 'place', 'march']); // march: SPEC-v44 2.2 varis yeri

// Yama yalniz kayit saati / cevrimici listesi / gunluk mu? (genel denetim 2026-11-08 Y1, O7)
// Boyle bir yamada haritayi, katman listesini ya da inspector'i yeniden kurmak bosa is.
export function isMetaPatch(patch) {
  if (!patch || typeof patch !== 'object') return false;
  for (const k of DATA_PATCH_KEYS) if (patch[k]) return false;
  if (patch.session && typeof patch.session === 'object') {
    for (const k of Object.keys(patch.session)) if (!META_SESSION_KEYS.has(k)) return false;
  }
  return true;
}

// Iki nesne ayni mi: ust duzey anahtarlar ayni referans ya da (yeniden kurulmus alt nesnelerde) ayni JSON.
// Suzulmus gorunumde ogeler her seferinde kopyalanir ama geometri, stil gibi alt nesneler ham durumdakiyle ayni kalir.
function sameEntity(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    if (a[k] === b[k]) continue;
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (typeof a[k] !== 'object' || typeof b[k] !== 'object' || !a[k] || !b[k]) return false;
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) return false;
  }
  return true;
}

// "Taraf gozuyle bak" kipinde iki suzulmus gorunum arasindaki fark, normal yama ayrintisi bicimiyle.
// detail: ham yamanin ayrintisi. Dar yamada (yalniz oge/ulke) yalniz dokunulan kimlikler, genis yamada (katman, taraf,
// grup, savas, renk etiketi, oturum ayari) butun ogeler karsilastirilir. Her yamada tam yeniden cizim 200 ms suruyordu.
export function diffViews(prev, next, detail) {
  const out = { ...detail, full: false, items: { upsert: [], remove: [] }, countries: { upsert: [], remove: [] } };
  const broad = !!(detail.layers || detail.profiles || detail.groups || detail.war || detail.palette || (detail.session && !detail.meta));
  const prevItems = new Map(prev.items.map((i) => [i.id, i]));
  const nextItems = new Map(next.items.map((i) => [i.id, i]));
  if (broad) {
    for (const [id, it] of nextItems) if (!sameEntity(prevItems.get(id), it)) out.items.upsert.push(id);
    for (const id of prevItems.keys()) if (!nextItems.has(id)) out.items.remove.push(id);
  } else {
    for (const id of [...detail.items.upsert, ...detail.items.remove]) {
      if (nextItems.has(id)) out.items.upsert.push(id);
      else if (prevItems.has(id)) out.items.remove.push(id);
    }
  }
  const pc = prev.countries || {};
  const nc = next.countries || {};
  const codes = broad ? new Set([...Object.keys(pc), ...Object.keys(nc)]) : new Set([...detail.countries.upsert, ...detail.countries.remove]);
  for (const code of codes) {
    if (nc[code]) { if (!broad || !sameEntity(pc[code], nc[code])) out.countries.upsert.push(code); }
    else if (pc[code]) out.countries.remove.push(code);
  }
  out.layers = JSON.stringify(prev.layers) !== JSON.stringify(next.layers);
  out.palette = JSON.stringify(prev.palette || []) !== JSON.stringify(next.palette || []);
  out.commands = JSON.stringify(prev.commands || []) !== JSON.stringify(next.commands || []);
  return out;
}

// Gizli katman tercihi oturum basina (gece 9 Kas istemci D5). Eski tek liste ('zorby.hiddenLayers') yalniz okunur:
// bir komitenin ilk acilisinda o komitede hala var olan kimlikler yeni anahtara tasinir. Eski anahtar silinmez
// (baska komitelerin tercihi de orada), bir daha yazilmaz.
const HIDDEN_LEGACY_KEY = 'zorby.hiddenLayers';
export function hiddenLayersKey(sessionId) {
  return sessionId ? `${HIDDEN_LEGACY_KEY}.${sessionId}` : '';
}

function readList(storage, key) {
  try {
    const raw = key ? storage.getItem(key) : null;
    const v = raw ? JSON.parse(raw) : null;
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : null;
  } catch { return null; }
}

// Oturumun gizli katman kumesi. layerIds verilirse artik var olmayan kimlikler atilir (liste kendiliginden temizlenir).
export function loadHiddenFor(sessionId, layerIds = null, storage = globalThis.localStorage) {
  if (!sessionId || !storage) return new Set();
  const known = layerIds ? new Set(layerIds) : null;
  let list = readList(storage, hiddenLayersKey(sessionId));
  if (list === null) list = (readList(storage, HIDDEN_LEGACY_KEY) || []).filter((id) => !known || known.has(id));
  else if (known) list = list.filter((id) => known.has(id));
  return new Set(list);
}

export function saveHiddenFor(sessionId, set, storage = globalThis.localStorage) {
  const key = hiddenLayersKey(sessionId);
  if (!key || !storage) return;
  try {
    if (set.size) storage.setItem(key, JSON.stringify([...set]));
    else storage.removeItem(key);
  } catch { /* yerel depo kapali olabilir */ }
}

// Sunucu yapi kimligi (gece 9 Kas sozlesmesi: state.buildId). Ilk gorulen saklanir; sonraki tam durumda farkli bir
// kimlik gelirse sayfa eski kodla calisiyordur. Alan yoksa (eski sunucu) hicbir sey degismez.
export function buildIdChanged(known, incoming) {
  return typeof known === 'string' && known !== '' && typeof incoming === 'string' && incoming !== '' && known !== incoming;
}

// Cevrimici taraf sayisi (SPEC-v10 asama 2 duzeltme G2-1, K-1): ust cubuk yongasi ve Taraflar ozeti ayni tanimi kullanir.
// "Taraf" her yerde Kriz Masasi haric oldugu icin cevrimici de haric sayilir. raw: store.raw (profiles, online)
export function onlinePartyCount(raw) {
  const online = new Set((raw && raw.online) || []);
  const parties = ((raw && raw.profiles) || []).filter((p) => p && p.role !== 'admin');
  return { total: parties.length, online: parties.filter((p) => online.has(p.id)).length };
}

// Sunum kipi (gece 9 Kas istemci 7): Kriz Masasi ekrani salona yansitirken gorunum "yalniz herkese acik olanlar" ile
// suzulur. Izleyici nesnesi tek kopya olarak shared/public-viewer.js'tedir (SPEC-v17 K-13); ad buradan da disa
// verilir (present.js, updates.js, printmap.js degismez).
export { PUBLIC_VIEWER };

export const store = {
  raw: emptyState(), // sunucunun bu kullaniciya gonderdigi durum (admin icin tam durum)
  version: 0, // her degisiklikte artar; view onbellegi icin
  viewAsId: null, // admin "su delege olarak gor" kipi
  selection: null, // { kind: 'item' | 'country', id }
  // SPEC-v16 2.1: coklu secim (yalniz Kriz Masasi). Ya bos ya da en az 2 oge kimligi; doluyken selection null. Kayda
  // yazilmaz. Yalniz selectMany / toggleMulti / select / setTool / reset / _validateSelection degistirir.
  multi: [],
  multiAdd: false, // SPEC-v16 3.3 "Dokunarak ekle" (kol A3 kullanir)
  // SPEC-v25 7.4: secim bekleyen kip. null ya da { mode, ids, commandId, spec }. Kayda yazilmaz; nesne degistirilmez, setPick ile
  // yenisi verilir. Yalniz setPick, setTool, gorunum degisimi, reset ve _validateSelection degistirir (arayuzu: pick.js).
  pick: null,
  tool: 'select',
  activeLayerId: null, // yeni cizilen ogelerin gidecegi katman (layers.js ayarlar)
  hiddenLayers: new Set(), // yerel goster/gizle (yalniz bu tarayici, oturum basina; setState yukler)
  hiddenFor: '', // hiddenLayers hangi oturumun
  connected: false,
  presenting: false, // sunum kipi (yalniz Kriz Masasi): gorunum yalniz herkese acik olanlar
  // SPEC-v17 B: tur oynaticisi onizlemesi (yalniz Kriz Masasi, yalniz bu sekme). null ya da { key, data }; data null ise
  // "Simdi" adimi (canli durum, yine salt okunur). Kayda ve sunucuya hicbir sey yazilmaz.
  preview: null,
  buildId: pageBuild, // bu sayfanin yapi kimligi (SPEC-v44 3.4, adresteki damga); damgasiz sayfada sunucunun ilk gorulen kimligi
  buildChanged: false, // yeniden baglaninca farkli yapi kimligi geldi: sayfa yenilenmeli
  pendingWrites: { waiting: 0, unsent: 0 }, // gonderilmeyi bekleyen yazimlar (kaynaklarin toplami)
  _pendingBySource: new Map(),
  ownOps: 0, // yaniti beklenen islem sayisi (api.js): yama yanittan once gelir, kendi isimiz oldugu buradan anlasilir
  _flushers: new Set(), // bekleyen yazimlari hemen gonderen kaynaklar (geri almadan once beklenir, v12 duzeltme M-3)
  // SPEC-v12 2: bu sekmenin geri alma sirasinin son bilinen durumu (v12 duzeltme A1: soket 'history' olayi geri al
  // modulu yuklenmeden gelebilir; modul acilista buradan okur)
  history: null,
  _held: null, // SPEC-v46 O17: catisma oynarken eski halinde gosterilen ikonlar { items: Map(id -> oge), seen: Set(id) }
  _viewCache: null,
  _viewCacheKey: '',

  on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event).delete(fn);
  },
  emit(event, payload) {
    (listeners.get(event) || []).forEach((fn) => {
      try { fn(payload); } catch (e) { console.error(`[store] ${event} dinleyicisi hata verdi`, e); }
    });
  },

  // ---- sunucudan gelenler
  setState(state) {
    this.raw = { ...emptyState(), ...withShownNames(state), countries: { ...(state.countries || {}) }, govs: { ...(state.govs || {}) } };
    this._held = null;
    this.version++;
    this._trackBuild(state && state.buildId);
    const sid = this.raw.session && this.raw.session.id;
    if (sid && sid !== this.hiddenFor) {
      this.hiddenFor = sid;
      this.hiddenLayers = loadHiddenFor(sid, this.raw.layers.map((l) => l.id));
      saveHiddenFor(sid, this.hiddenLayers);
    }
    if (this.presenting && !this.isAdmin()) this.presenting = false;
    const lostPreview = !!(this.preview && !this.isAdmin());
    if (lostPreview) this.preview = null; // SPEC-v17 B: rol dusunce onizleme kapanir
    if (this.viewAsId && !this.raw.profiles.some((p) => p.id === this.viewAsId)) this.viewAsId = null;
    this._validateSelection();
    if (lostPreview) this.emit('preview', null);
    this.emit('change', { full: true });
  },

  // patch: { rev, items:{upsert,remove}, layers:{upsert,remove}, countries:{upsert,remove},
  //          profiles:{upsert,remove}, groups:{upsert,remove}, session, log:[...], online:[...] }
  applyPatch(patch) {
    const r = this.raw;
    // meta: yalniz kayit saati / kilit / cevrimici / gunluk; harita ve paneller agir yeniden cizim yapmaz
    // sessionKeys (SPEC-v16 2.1): yamadaki oturum anahtarlari; meta yamada hangi alanin geldigini dinleyici buradan okur
    const sessionKeys = patch.session && typeof patch.session === 'object' ? Object.keys(patch.session) : [];
    const detail = { full: false, meta: isMetaPatch(patch), sessionKeys, items: { upsert: [], remove: [] }, layers: false, countries: { upsert: [], remove: [] }, profiles: false, groups: false, session: false, log: false, online: false, bulletins: false, bulletinReads: false };
    for (const [key, fn] of Object.entries(SHOWN)) if (patch[key] && Array.isArray(patch[key].upsert)) patch = { ...patch, [key]: { ...patch[key], upsert: patch[key].upsert.map(fn) } };
    // view-as: yamadan onceki suzulmus gorunum (fark icin) ve goruntulenen tarafin adi (silinirse bildirim icin)
    const viewing = this.isViewingAs();
    const prevView = viewing && !detail.meta ? this.view() : null;
    const viewed = viewing ? r.profiles.find((p) => p.id === this.viewAsId) : null;
    if (patch.items) {
      if (patch.items.upsert?.length && this._held) this._passHeld(patch.items.upsert);
      if (patch.items.upsert?.length) { upsertById(r.items, patch.items.upsert, patch.items.after); detail.items.upsert = patch.items.upsert.map((x) => x.id); }
      if (patch.items.remove?.length) { r.items = removeById(r.items, patch.items.remove); detail.items.remove = [...patch.items.remove]; }
    }
    if (patch.layers) {
      if (patch.layers.upsert?.length) upsertById(r.layers, patch.layers.upsert);
      if (patch.layers.remove?.length) r.layers = removeById(r.layers, patch.layers.remove);
      detail.layers = true;
    }
    if (patch.countries) {
      for (const c of patch.countries.upsert || []) { r.countries[c.code] = c; detail.countries.upsert.push(c.code); }
      for (const code of patch.countries.remove || []) { delete r.countries[code]; detail.countries.remove.push(code); }
    }
    if (patch.profiles) {
      if (patch.profiles.upsert?.length) upsertById(r.profiles, patch.profiles.upsert);
      if (patch.profiles.remove?.length) r.profiles = removeById(r.profiles, patch.profiles.remove);
      const meNew = (patch.profiles.upsert || []).find((p) => r.me && p.id === r.me.id);
      if (meNew) r.me = meNew;
      detail.profiles = true;
    }
    if (patch.groups) {
      if (patch.groups.upsert?.length) upsertById(r.groups, patch.groups.upsert);
      if (patch.groups.remove?.length) r.groups = removeById(r.groups, patch.groups.remove);
      detail.groups = true;
    }
    if (patch.palette) {
      if (patch.palette.upsert?.length) upsertById(r.palette, patch.palette.upsert);
      if (patch.palette.remove?.length) r.palette = removeById(r.palette, patch.palette.remove);
      detail.palette = true;
    }
    // savas simulasyonu (SPEC-v5): yalniz admin'e gelir
    for (const key of ['factions', 'unitTypes', 'battles']) {
      if (!patch[key]) continue;
      if (patch[key].upsert?.length) upsertById(r[key], patch[key].upsert);
      if (patch[key].remove?.length) r[key] = removeById(r[key], patch[key].remove);
      detail.war = true;
    }
    // kriz bulteni (SPEC-v9 2.1): delegeye yalniz gorebildikleri, Kriz Masasina ham hali gelir
    if (patch.bulletins) {
      if (!Array.isArray(r.bulletins)) r.bulletins = [];
      if (patch.bulletins.upsert?.length) upsertById(r.bulletins, patch.bulletins.upsert);
      if (patch.bulletins.remove?.length) r.bulletins = removeById(r.bulletins, patch.bulletins.remove);
      detail.bulletins = true;
    }
    // v19 okundu bilgisi: yalniz Kriz Masasina, rev'siz fark ({ <bulten>: { <profil>: zaman } }); kayda katilir
    if (patch.bulletinReads) { r.bulletinReads = mergeBulletinReads(r.bulletinReads, patch.bulletinReads); detail.bulletinReads = true; }
    // v19 son bilinen konum: delegeye yalniz kendi isaretleri, Kriz Masasina ham hali gelir (public/js/lastseen.js cizer)
    if (patch.lastSeen) {
      if (!Array.isArray(r.lastSeen)) r.lastSeen = [];
      if (patch.lastSeen.upsert?.length) upsertById(r.lastSeen, patch.lastSeen.upsert);
      if (patch.lastSeen.remove?.length) r.lastSeen = removeById(r.lastSeen, patch.lastSeen.remove);
      detail.lastSeen = true;
    }
    // SPEC-v25 5.4f: yalniz delegeye gelir, kendi tarafinin gordugu komutanliklar
    if (patch.commands) {
      if (!Array.isArray(r.commands)) r.commands = [];
      if (patch.commands.upsert?.length) upsertById(r.commands, patch.commands.upsert);
      if (patch.commands.remove?.length) r.commands = removeById(r.commands, patch.commands.remove);
      detail.commands = true;
    }
    // SPEC-v35: hukumet kartlari (anahtar kartin id'si: ulke kodu ya da devlet kimligi); delegeye yalniz gorebildikleri suzulmus
    if (patch.govs) {
      if (!r.govs || typeof r.govs !== 'object') r.govs = {};
      const up = [];
      const gone = [];
      for (const g of patch.govs.upsert || []) { if (g && typeof g.id === 'string') { r.govs[g.id] = g; up.push(g.id); } }
      // SPEC-v46 O1: yalniz degisen ust alanlar; kart yeni nesne olur (gorunum onbellekleri kimlige bakar)
      for (const { id, set, unset } of patch.govs.set || []) {
        if (!r.govs[id]) continue;
        r.govs[id] = { ...r.govs[id], ...set };
        for (const k of unset || []) delete r.govs[id][k];
        up.push(id);
      }
      for (const id of patch.govs.remove || []) { delete r.govs[id]; gone.push(id); }
      detail.govs = { upsert: up, remove: gone };
    }
    if (patch.relations) { r.relations = patch.relations; detail.war = true; }
    // denge ayarlari (SPEC-v6 1): yalniz admin'e gelir, butun nesne gonderilir
    if (patch.balance) { r.balance = patch.balance; detail.war = true; }
    if (patch.session) { r.session = { ...r.session, ...patch.session }; detail.session = true; }
    if (patch.log?.length) {
      r.log = [...r.log, ...patch.log].slice(-500);
      detail.log = true;
      // v19 bildirim kolu: yamayi doguran islemin yazari (Kriz Masasi kendi bulteninde ses duymaz; notify.js)
      detail.logBy = patch.log.map((e) => (e && typeof e.by === 'string' ? e.by : ''));
    }
    if (patch.online) { r.online = patch.online; detail.online = true; }
    if (Number.isFinite(patch.rev) && r.session) r.session.rev = patch.rev;
    this.version++;
    if (this.viewAsId && !r.profiles.some((p) => p.id === this.viewAsId)) {
      // goruntulenen taraf silindi: sessizce tam Kriz Masasi gorunumune dusmek yerine kipten cik ve haber ver (O5)
      const name = viewed ? (viewed.displayName || viewed.displayNameEn || viewed.username || '') : '';
      const nameEn = viewed ? (viewed.displayNameEn || viewed.displayName || viewed.username || '') : '';
      this.setViewAs(null);
      this.emit('viewAsLost', { name, nameEn });
      return;
    }
    if (viewing && this.isViewingAs()) {
      this._validateSelection();
      // goruntulenen tarafin gordugu kume yalniz degisen kadariyla bildirilir (Y1)
      this.emit('change', detail.meta || !prevView ? detail : diffViews(prevView, this.view(), detail));
      return;
    }
    if (this.viewAsId) {
      this._validateSelection();
      this.emit('change', { full: true });
      return;
    }
    this._validateSelection();
    this.emit('change', detail);
  },

  // SPEC-v46 O17: catismanin sonucu hemen yazilir, animasyon sonra oynar. points: ["boylam,enlem"] kumesi (animasyonun gordugumuz uclari);
  // o noktalardaki ikonlar yeni hal gelse de animasyon bitene dek simdiki haliyle cizilir. Sonra ayni ikona gelen ikinci yama (geri al,
  // elle tasima) onu hemen birakir.
  holdItems(points) {
    this.releaseHeld();
    const items = new Map(this.raw.items.filter((it) => it.type === 'marker' && it.geometry && points.has(String(it.geometry.coordinates))).map((it) => [it.id, it]));
    if (items.size) this._held = { items, seen: new Set() };
  },
  _passHeld(list) {
    const { items, seen } = this._held;
    for (const x of list) if (items.has(x.id)) { if (seen.has(x.id)) items.delete(x.id); else seen.add(x.id); }
  },
  releaseHeld() {
    if (!this._held) return;
    const was = this._held;
    const prev = this.isViewingAs() ? this.view() : null;
    this._held = null;
    this.version++;
    const ids = [...was.seen].filter((id) => was.items.has(id) && this.raw.items.some((it) => it.id === id));
    if (!ids.length) return;
    const detail = { full: false, meta: false, sessionKeys: [], items: { upsert: ids, remove: [] }, countries: { upsert: [], remove: [] } };
    this.emit('change', prev ? diffViews(prev, this.view(), detail) : detail);
  },

  // ---- okuma
  // Gercek oturum sahibi admin mi? (view-as kipinden bagimsiz)
  isAdmin() { return isAdmin(this.raw.me); },
  // Salt okunur kapi (SPEC-v17 4, K-2): taraf gozu, sunum ve tur onizlemesi. Butun yazma kapilari bunu okur.
  isViewingAs() { return !!((this.viewAsId || this.presenting || this.preview) && this.isAdmin()); },
  // "Baska birinin gozuyle bakiliyor" (K-2): yalniz taraf gozu ve sunum. Onizlemede Kriz Masasi kendi gozuyle bakar.
  isOtherEye() { return !!((this.viewAsId || this.presenting) && this.isAdmin()); },
  isPreviewing() { return !!(this.preview && this.isAdmin()); },
  isPresenting() { return !!(this.presenting && this.isAdmin()); },
  // Duzenleme araclari bu an acik mi? View-as kipinde admin de salt okunur gorur.
  canAuthor() {
    if (this.isViewingAs()) return false;
    if (this.isAdmin()) return true;
    return !!(this.raw.me && this.raw.me.canEdit && this.raw.me.role === 'delegate');
  },

  // Haritada cizilecek durum. Donen nesne degistirilmemelidir.
  view() {
    const pv = this.isPreviewing() ? this.preview : null;
    const key = `${this.version}|${this.viewAsId || ''}|${this.presenting ? 'p' : ''}|${pv ? `r:${pv.key}` : ''}`;
    if (this._viewCache && this._viewCacheKey === key) return this._viewCache;
    const held = this._held && this._held.items;
    const raw = held ? { ...this.raw, items: this.raw.items.map((it) => held.get(it.id) || it) } : this.raw;
    let s = raw;
    if (pv && pv.data) {
      // SPEC-v17 B: onizleme tur verisinden kurulur; sunumda K-4 daraltmasiyla yalniz herkese acik olanlar
      const data = withShownNames(pv.data);
      s = this.isPresenting() ? publicRoundView(this.raw, data, PUBLIC_VIEWER) : composeRoundState(this.raw, data);
    } else if (this.isPresenting()) {
      s = filterStateFor(raw, PUBLIC_VIEWER);
    } else if (this.isOtherEye()) {
      const target = this.raw.profiles.find((p) => p.id === this.viewAsId);
      if (target) s = filterStateFor(raw, target);
    }
    const v = {
      ...s,
      layers: [...s.layers].sort((a, b) => a.order - b.order),
      palette: [...(s.palette || [])].sort((a, b) => a.order - b.order),
      commands: Array.isArray(s.commands) ? s.commands : [],
      itemsById: new Map(s.items.map((i) => [i.id, i])),
      layersById: new Map(s.layers.map((l) => [l.id, l])),
      profilesById: new Map(this.raw.profiles.map((p) => [p.id, p])),
      groupsById: new Map(this.raw.groups.map((g) => [g.id, g])),
      viewer: this.isPresenting() ? PUBLIC_VIEWER : this.isOtherEye() ? this.raw.profiles.find((p) => p.id === this.viewAsId) : this.raw.me,
    };
    this._viewCache = v;
    this._viewCacheKey = key;
    return v;
  },

  // Ham (suzulmemis) varlik: inspector ve duzenleme bunu kullanir
  rawItem(id) { return this.raw.items.find((i) => i.id === id) || null; },
  rawCountry(code) { return this.raw.countries[code] || null; },
  // SPEC-v35: ham hukumet karti (ulke kodu ya da devlet kimligi); yoksa null
  rawGov(id) { return (this.raw.govs && Object.prototype.hasOwnProperty.call(this.raw.govs, id) && this.raw.govs[id]) || null; },
  rawLayer(id) { return this.raw.layers.find((l) => l.id === id) || null; },

  canEdit(entity) {
    if (this.isViewingAs()) return false;
    return canEditEntity(this.raw.me, entity) || !!(entity && entity.canEdit);
  },

  // Katman bu tarayicida gosteriliyor mu (yerel goz ikonu)
  isLayerShown(layerId) { return !this.hiddenLayers.has(layerId); },
  setLayerShown(layerId, shown) {
    if (shown) this.hiddenLayers.delete(layerId); else this.hiddenLayers.add(layerId);
    saveHiddenFor(this.hiddenFor || (this.raw.session && this.raw.session.id), this.hiddenLayers);
    this.emit('layerToggle', { layerId, shown });
  },

  // ---- arayuz durumu
  select(sel) {
    // SPEC-v16 2.1: tekli secim (ya da secimi kaldirmak) coklu secimi bosaltir
    this._setMulti([]);
    // sunum kipinde secim yok: ozellikler paneli ve vurgu projeksiyona cikmaz
    // dokunulan yer present.js'e gider: ulkenin herkese acik karti (SPEC-v44 3.5)
    if (this.isPresenting()) this.emit('presentPick', sel);
    if (sel && this.isPresenting()) return;
    const same = JSON.stringify(sel) === JSON.stringify(this.selection);
    this.selection = sel;
    if (!same) this.emit('selection', sel);
  },

  // ---- SPEC-v16 2.1: coklu secim. Olaylar: 'selection' yalniz selection degeri degisince (tekliden cokluya ve
  // cokludan tekliye geciste de); 'multiSelection' coklu kume her degisince, yuk kumenin kopyasi. Coklu kume icindeki
  // degisimde 'selection' yayilmaz.
  canMultiSelect() { return this.isAdmin() && !this.isViewingAs() && this.tool === 'select'; },
  hasMulti() { return this.multi.length > 0; },
  isInMulti(id) { return this.multi.includes(id); },
  // Secili oge kimlikleri: tek ogede [id], cokluda kopya, ulke ya da bosta []
  selectedItemIds() {
    if (this.multi.length) return [...this.multi];
    const sel = this.selection;
    return sel && sel.kind === 'item' ? [sel.id] : [];
  },
  // Coklu secime girebilir mi: gorunumde var ve katmani kilitsiz
  _multiOk(id, v = this.view()) {
    if (typeof id !== 'string' || !v.itemsById.has(id)) return false;
    const layer = v.layersById.get(v.itemsById.get(id).layerId);
    return !(layer && layer.locked);
  },
  // Gorunumde olan, katmani kilitsiz, tekrarsiz ilk MULTI_MAX kimlik. Sonuc 0 ise secim yok, 1 ise tekli secim, 2 ve
  // ustu ise coklu. Coklu secim kapaliyken (delege, taraf gozu, sunum, baska arac) yalniz ilk gecerli oge tekli secilir.
  // Doner: kirpildiysa { capped: true }, yoksa {}. SPEC-v25 5.9: ikisinde de dropped { locked, over } (kilitli katmanda kalan,
  // sinir disinda kalan) sayilamaz alan olarak okunur; donen nesnenin bicimi degismez.
  selectMany(ids) {
    const v = this.view();
    const seen = new Set();
    const ok = [];
    let locked = 0;
    for (const id of Array.isArray(ids) ? ids : []) {
      if (seen.has(id)) continue;
      if (!this._multiOk(id, v)) {
        if (typeof id === 'string' && v.itemsById.has(id)) { seen.add(id); locked++; }
        continue;
      }
      seen.add(id);
      ok.push(id);
    }
    const max = this.canMultiSelect() ? MULTI_MAX : 1;
    const list = ok.slice(0, max);
    if (list.length === 0) this.select(null);
    else if (list.length === 1) this.select({ kind: 'item', id: list[0] });
    else this._enterMulti(list);
    const out = max > 1 && ok.length > max ? { capped: true } : {};
    Object.defineProperty(out, 'dropped', { value: { locked, over: ok.length - list.length } });
    return out;
  },
  // Kimligi kumeye ekler ya da cikarir. Taban: coklu secim doluysa o, degilse tekli secili oge
  toggleMulti(id) {
    if (!this.canMultiSelect()) return {};
    const base = this.selectedItemIds();
    const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
    return this.selectMany(next);
  },
  // list: en az 2 gecerli kimlik. Once kume yazilir (selection dinleyicisi hasMulti() dogru okusun), sonra olaylar.
  _enterMulti(list) {
    const prevSel = this.selection;
    const changed = !sameList(list, this.multi);
    this.multi = [...list];
    this.selection = null;
    if (prevSel !== null) this.emit('selection', null);
    if (changed) this.emit('multiSelection', [...this.multi]);
  },
  // Kumeyi dogrudan yazar (bos ya da en az 2); yalniz degisince olay
  _setMulti(list) {
    if (sameList(list, this.multi)) return;
    this.multi = [...list];
    this.emit('multiSelection', [...this.multi]);
  },

  setTool(tool) {
    if (tool === this.tool) return;
    const prev = this.tool;
    this.tool = tool;
    // SPEC-v16 2.1: coklu secim yalniz Sec aracinda
    if (tool !== 'select') this._setMulti([]);
    this.setMultiAdd(false); // SPEC-v16 3.3: arac degisimi "Dokunarak ekle"yi kapatir
    this._closePick();
    this.emit('tool', { tool, prev });
  },
  // SPEC-v16 3.3 (kol A3): "Dokunarak ekle" kipi. Yalniz coklu secim acikken (Kriz Masasi, Sec araci, taraf gozu ve
  // sunum disi) acilir; deger degisince 'multiAdd' olayi (yuk: yeni deger). Kayda yazilmaz.
  setMultiAdd(on) {
    const next = !!on && this.canMultiSelect();
    if (next === this.multiAdd) return;
    this.multiAdd = next;
    this.emit('multiAdd', next);
  },
  // SPEC-v25 7.4: kipi acar, degistirir ya da (null) kapatir. Olay 'pick' (yuk: yeni kip ya da null); tiklar 'pick:item'
  // { id, latlng, shiftKey } ve 'pick:map' { latlng, shiftKey } (yalniz place) olarak gelir. Acilamayan istek acik kipi bozmaz.
  // Doner: degisti mi
  setPick(p) {
    if (p === null || p === undefined) {
      if (!this.pick) return false;
      this.pick = null;
      this.emit('pick', null);
      return true;
    }
    if (typeof p !== 'object' || !PICK_MODES.includes(p.mode) || !this.canMultiSelect()) return false;
    this.pick = {
      mode: p.mode,
      ids: [...new Set((Array.isArray(p.ids) ? p.ids : []).filter((id) => typeof id === 'string'))],
      commandId: typeof p.commandId === 'string' && p.commandId ? p.commandId : null,
      spec: p.spec && typeof p.spec === 'object' ? p.spec : null,
    };
    this.emit('pick', this.pick);
    return true;
  },
  // Kip artik acilamayacak durumdaysa kapatir
  _closePick() {
    if (this.pick && !this.canMultiSelect()) this.setPick(null);
  },
  // SPEC-v25 7.1, 7.4: bos harita ya da ulke tiki (Sec araci) kip tarafindan yutuldu mu. Yutulan tik hicbir sey secmez ve
  // secimi silmez (draw.js onMapClick, countries-core.js onCountryClick).
  swallowMapClick(e) {
    if (this.pick) {
      if (this.pick.mode === 'place' || this.pick.mode === 'march') this.emit('pick:map', { latlng: e.latlng, shiftKey: !!(e.originalEvent && e.originalEvent.shiftKey) });
      return true;
    }
    return this.multiAdd === true && this.canMultiSelect();
  },
  setViewAs(profileId) {
    this.viewAsId = profileId || null;
    if (this.viewAsId) this.presenting = false;
    // SPEC-v17 B: taraf gozu ile onizleme birlikte yok; taraf gozu onizlemeyi kapatir
    const closedPreview = !!(this.viewAsId && this.preview);
    if (closedPreview) this.preview = null;
    this.setMultiAdd(false);
    this._closePick();
    this.version++;
    this.select(null);
    this.setTool('select');
    if (closedPreview) this.emit('preview', null);
    this.emit('viewAs', this.viewAsId);
    this.emit('change', { full: true });
  },
  // Sunum kipi ac/kapa. 'viewAs' olayi da yayilir: taraf gozuyle bakmaya tepki veren moduller (arac cubugu, paneller,
  // harita) ayni yoldan yeniden kurulur.
  setPresenting(on) {
    const next = !!on && this.isAdmin();
    if (next === this.presenting) return;
    this.presenting = next;
    if (next) this.viewAsId = null;
    this.setMultiAdd(false);
    this._closePick();
    this.version++;
    this.select(null);
    this.setTool('select');
    this.emit('presenting', next);
    this.emit('viewAs', this.viewAsId);
    this.emit('change', { full: true });
  },
  // ---- SPEC-v17 B: tur oynaticisi onizlemesi. p: null (cikis) ya da { key, data } (data null: "Simdi"). Sunum
  // onizlemeyi korur (projeksiyonda oynatma). Girerken acik secim, coklu secim ve arac temizlenir; secim sonra yine
  // yapilabilir (salt okunur denetci). Cikista giristeki tekli secim (oge canlida varsa) ve arac geri gelir. Harita yalniz degisen kadariyla (diffViews) yeniden cizilir; 200'u asan farkta
  // render.js kendisi tam cizime gecer. Giris ve cikista 'viewAs' de yayilir (araclar ve paneller salt okunur kipe
  // gecsin). Doner: degisti mi.
  setPreview(p) {
    const next = p && typeof p === 'object' && typeof p.key === 'string' && p.key && this.isAdmin()
      ? { key: p.key, data: p.data && typeof p.data === 'object' && !Array.isArray(p.data) ? p.data : null }
      : null;
    const cur = this.preview;
    if (!next && !cur) return false;
    if (next && cur && next.key === cur.key && next.data === cur.data) return false;
    const entering = !cur && !!next;
    const leaving = !!cur && !next;
    const prev = this.view();
    // v17 duzeltme R2-5: giriste tekli secim ve arac saklanir; cikista oge hala varsa geri verilir
    const restore = leaving ? this._prePreview : null;
    if (entering) this._prePreview = { selection: this.selection, tool: this.tool };
    if (leaving) this._prePreview = null;
    this.preview = next;
    if (entering) {
      this.viewAsId = null;
      this.select(null);
      this._setMulti([]);
      this.setTool('select');
      this.setMultiAdd(false);
      this._closePick();
    }
    this.version++;
    const detail = diffViews(prev, this.view(), {
      full: false, meta: false, sessionKeys: [], items: { upsert: [], remove: [] }, countries: { upsert: [], remove: [] },
      layers: true, profiles: false, groups: false, war: true, palette: true, session: true, log: false, online: false, bulletins: false,
    });
    // v17 duzeltme R3-5: onizleme gecisi yeni veri degildir (ust cubuk "Kaydediliyor" demesin)
    detail.preview = true;
    this._validateSelection();
    if (entering || leaving) this.emit('viewAs', this.viewAsId);
    this.emit('preview', next ? { key: next.key } : null);
    this.emit('change', detail);
    if (restore) {
      if (restore.tool && restore.tool !== this.tool) this.setTool(restore.tool);
      const sel = restore.selection;
      const alive = !!sel && (sel.kind === 'item' ? !!this.rawItem(sel.id) : sel.kind === 'country');
      if (alive && !this.selection) this.select(sel);
    }
    return true;
  },
  setConnected(c) {
    this.connected = c;
    this.emit('connection', c);
  },
  // Bekleyen yazim sayilari kaynak basina bildirilir (inspector metin kutulari, cizim araclari); ust cubuk toplami okur
  setPending(source, { waiting = 0, unsent = 0 } = {}) {
    if (waiting || unsent) this._pendingBySource.set(source, { waiting, unsent });
    else this._pendingBySource.delete(source);
    const sum = { waiting: 0, unsent: 0 };
    for (const v of this._pendingBySource.values()) { sum.waiting += v.waiting; sum.unsent += v.unsent; }
    const same = sum.waiting === this.pendingWrites.waiting && sum.unsent === this.pendingWrites.unsent;
    this.pendingWrites = sum;
    if (!same) this.emit('pendingWrites', sum);
  },
  hasPendingWrites() { return this.pendingWrites.waiting + this.pendingWrites.unsent > 0; },
  // fn() Promise doner: kaynagin bekleyen ve yolda olan yazimlari bitince cozulur. Doner: kaydi silen fonksiyon
  onFlushPending(fn) {
    this._flushers.add(fn);
    return () => this._flushers.delete(fn);
  },
  flushPending() {
    return Promise.allSettled([...this._flushers].map((fn) => {
      try { return fn(); } catch (e) { return Promise.reject(e); }
    }));
  },
  setHistory(h) {
    this.history = h && typeof h === 'object' ? h : {};
    this.emit('history', this.history);
  },
  _trackBuild(id) {
    if (typeof id !== 'string' || !id) return;
    if (!this.buildId) { this.buildId = id; return; }
    if (buildIdChanged(this.buildId, id) && !this.buildChanged) {
      this.buildChanged = true;
      this.emit('buildChanged', { from: this.buildId, to: id });
    }
  },
  reset() {
    this.raw = emptyState();
    this.viewAsId = null;
    this.presenting = false;
    const hadPreview = !!this.preview;
    this.preview = null;
    this.selection = null;
    this._setMulti([]);
    this.setMultiAdd(false);
    this.setPick(null);
    this.tool = 'select';
    this.version++;
    if (hadPreview) this.emit('preview', null);
    this.emit('change', { full: true });
  },

  // SPEC-v25 7.4: gorunumden cikan kimlik kipten duser. Saldiran kalmazsa ya da baglanacak komutanlik silinirse kip kapanir.
  _validatePick() {
    this._closePick();
    const p = this.pick;
    if (!p) return;
    const has = (id) => this.view().itemsById.has(id);
    const ids = p.ids.filter(has);
    const lost = (p.commandId && !has(p.commandId)) || (p.ids.length > 0 && !ids.length && p.mode !== 'attach');
    if (lost) this.setPick(null);
    else if (ids.length !== p.ids.length) this.setPick({ ...p, ids });
  },

  _validateSelection() {
    // SPEC-v16 3.3: rol dususu "Dokunarak ekle"yi kapatir
    if (this.multiAdd && !this.canMultiSelect()) this.setMultiAdd(false);
    this._validatePick();
    // SPEC-v16 2.1: coklu dal erken donusten once. Gorunumden cikan ya da katmani kilitlenen kimlik atilir; 2'nin altina
    // dusen secim tekliye iner. Coklu secim artik kapaliysa (rol degisti) bosalir.
    if (this.multi.length) {
      const v = this.view();
      const keep = this.canMultiSelect() ? this.multi.filter((id) => this._multiOk(id, v)) : [];
      if (keep.length >= 2) this._setMulti(keep);
      else if (keep.length === 1) this.select({ kind: 'item', id: keep[0] });
      else this._setMulti([]);
    }
    const sel = this.selection;
    if (!sel) return;
    const v = this.view();
    const exists = sel.kind === 'item' ? v.itemsById.has(sel.id) : sel.kind === 'country' ? true : false;
    if (!exists) this.select(null);
  },
};

window.zorbyStore = store; // hata ayiklama icin
