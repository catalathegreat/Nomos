// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Son bilinen konum (v19, 22 Kasim 2026 karari).
// Istihbarat acilisi geri alinirken Kriz Masasi "Son bilinen konumu birak" secerse ikonu artik goremeyen taraf icin donmus
// bir isaret kalir. Isaret yalniz o tarafin geri alma anina kadar ZATEN gordugu alanlari tasir (konum, ikon, ad, durum,
// tahmini sayi, tahkimat); asil oge sonra degisse ya da silinse de isaret degismez. Sunucu, sema ve istemci ayni modulu
// kullanir; ag ve disk yok.
//
// Isaret (oturumda s.lastSeen dizisi; bos liste diske ve tam duruma yazilmaz):
//   { id: 'ls_...', itemId, factionId?, for: { profiles, groups }, at: gercek zaman (ms), gameDate?: 'YYYY-MM-DD',
//     view: { geometry: Point, icon, title, titleEn, status, forcesView?, fortView? } }
// Delegeye yalniz { id, at, gameDate?, view } gider: kimin icin oldugu, hangi ogeden ve hangi faction'dan geldigi gitmez.
import { normalizeIcon, normalizeGeometry, normalizeGameDate, STATUSES, LIMITS } from './schema.js';
import { resolveColors } from './colors.js';
import { EMBARKED_LINES_MAX } from './airwing.js';

export const LAST_SEEN_MAX = 500; // oturumdaki en fazla isaret
export const LAST_SEEN_ID_RE = /^ls_[a-z0-9]{6,24}$/;
const ID_RE = /^[a-z]+_[a-z0-9]{6,24}$/;
const FORCE_ROWS_MAX = LIMITS.forceLines;
const FORTS = ['trench', 'network'];

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const ids = (v, known) => {
  const out = [];
  for (const x of Array.isArray(v) ? v : []) {
    if (typeof x !== 'string' || !ID_RE.test(x) || out.includes(x)) continue;
    if (known && !known.has(x)) continue;
    out.push(x);
  }
  return out;
};

// Delegeye giden ozet birlik satirlari (shared/visibility.js forcesViewOf bicimi): ad, kategori, sayi, tahmini mi
function cleanForcesView(v) {
  if (!Array.isArray(v)) return null;
  const rows = [];
  for (const r of v.slice(0, FORCE_ROWS_MAX)) {
    if (!isObj(r)) continue;
    const count = Math.round(Number(r.count));
    if (!Number.isFinite(count) || count <= 0) continue;
    const row = { name: str(r.name, LIMITS.name), ...(r.nameEn ? { nameEn: str(r.nameEn, LIMITS.name) } : {}), category: str(r.category, 40), count: Math.min(count, LIMITS.forceCount) };
    if (r.approx === true) row.approx = true;
    // SPEC-v22: ucak gemisindeki hava grubu (delegenin o an gordugu ozet, ayni temizlik)
    const wing = Array.isArray(r.embarked) ? cleanForcesView(r.embarked.slice(0, EMBARKED_LINES_MAX)) : null;
    if (wing) row.embarked = wing.map(({ embarked, ...x }) => x);
    rows.push(row);
  }
  return rows.length ? rows : null;
}

// Donmus gorunum. seen: tarafin o an aldigi ogenin kopyasi (viewOfItem sonucu, yani zaten suzulmus). palette: oturumun renk
// etiketleri; ikonun etiketi cozulup duz renk olarak saklanir (etiket sonradan degisse ya da delegeye gitmese de isaret
// ayni gorunur, etiket adi ve kimligi isarete girmez). Nokta olmayan oge icin null.
export function lastSeenView(seen, palette = []) {
  if (!isObj(seen) || !isObj(seen.geometry) || seen.geometry.type !== 'Point') return null;
  const icon = isObj(seen.icon) ? seen.icon : {};
  const c = resolveColors(icon, Array.isArray(palette) ? palette : []);
  const view = {
    geometry: { type: 'Point', coordinates: [seen.geometry.coordinates[0], seen.geometry.coordinates[1]] },
    icon: normalizeIcon({ ...icon, paletteId: '', color: c.color, color2: c.color2, pattern: c.pattern, fg: c.entry && c.entry.fg ? c.entry.fg : icon.fg }),
    title: str(seen.title, LIMITS.title),
    titleEn: str(seen.titleEn, LIMITS.title),
    status: STATUSES.some((x) => x.key === seen.status) ? seen.status : 'active',
  };
  const forcesView = cleanForcesView(seen.forcesView);
  if (forcesView) view.forcesView = forcesView;
  if (FORTS.includes(seen.fortView)) view.fortView = seen.fortView;
  return view;
}

// Diskten ya da kayit noktasindan gelen tek isaret. known: { profileIds, groupIds } (Set) verilirse olmayan kimlik atilir.
// Kimsesi kalmayan, kimligi ya da konumu bozuk isaret null.
export function normalizeLastSeenEntry(raw, { profileIds = null, groupIds = null } = {}) {
  if (!isObj(raw) || typeof raw.id !== 'string' || !LAST_SEEN_ID_RE.test(raw.id)) return null;
  const forRaw = isObj(raw.for) ? raw.for : {};
  const who = { profiles: ids(forRaw.profiles, profileIds), groups: ids(forRaw.groups, groupIds) };
  if (!who.profiles.length && !who.groups.length) return null;
  const v = isObj(raw.view) ? raw.view : null;
  if (!v) return null;
  let geometry;
  try { geometry = normalizeGeometry(v.geometry, ['Point']); } catch { return null; }
  const view = lastSeenView({ ...v, geometry });
  if (!view) return null;
  const out = { id: raw.id, itemId: typeof raw.itemId === 'string' && ID_RE.test(raw.itemId) ? raw.itemId : '' };
  if (typeof raw.factionId === 'string' && ID_RE.test(raw.factionId)) out.factionId = raw.factionId;
  out.for = who;
  out.at = Number.isFinite(raw.at) && raw.at > 0 ? Math.round(raw.at) : 0;
  const gd = normalizeGameDate(raw.gameDate);
  if (gd) out.gameDate = gd;
  out.view = view;
  return out;
}

// Liste: bozuk satir ve yinelenen kimlik duser, en fazla LAST_SEEN_MAX (en yenileri kalir). Dizi degilse bos liste.
export function normalizeLastSeen(list, known = {}) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    const m = normalizeLastSeenEntry(raw, known);
    if (!m || seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
  }
  return out.length > LAST_SEEN_MAX ? out.slice(-LAST_SEEN_MAX) : out;
}

// Profil bu isaretin sahibi mi (kendi kimligi ya da gruplarindan biri)? Kriz Masasi her isareti gorur.
export function lastSeenSees(profile, mark) {
  if (!profile || !isObj(mark) || !isObj(mark.for)) return false;
  if (profile.role === 'admin') return true;
  const who = mark.for;
  if (Array.isArray(who.profiles) && who.profiles.includes(profile.id)) return true;
  const groups = Array.isArray(profile.groupIds) ? profile.groupIds : [];
  return Array.isArray(who.groups) && who.groups.some((g) => groups.includes(g));
}

// Tek isaretin bu profile nasil gidecegi: null = gormemeli. Kriz Masasina ham isaret, delegeye { id, at, gameDate?, view }.
export function viewOfLastSeen(profile, mark) {
  if (!lastSeenSees(profile, mark)) return null;
  if (profile.role === 'admin') return mark;
  const out = { id: mark.id, at: mark.at };
  if (mark.gameDate) out.gameDate = mark.gameDate;
  out.view = mark.view;
  return out;
}

// Profilin gordugu isaretler (sira korunur)
export function lastSeenFor(profile, list) {
  const out = [];
  for (const m of Array.isArray(list) ? list : []) {
    const v = viewOfLastSeen(profile, m);
    if (v) out.push(v);
  }
  return out;
}

// Isaretten verilen kimlikleri cikarir. Doner: yeni liste (degismediyse ayni dizi). match(m): yalniz bu isaretlere bakilir.
// drop: { profiles, groups }. Kimsesi kalmayan isaret listeden cikar.
export function dropLastSeenParties(list, drop, match = () => true) {
  if (!Array.isArray(list) || !list.length) return list;
  const dp = new Set(isObj(drop) && Array.isArray(drop.profiles) ? drop.profiles : []);
  const dg = new Set(isObj(drop) && Array.isArray(drop.groups) ? drop.groups : []);
  if (!dp.size && !dg.size) return list;
  let touched = false;
  const out = [];
  for (const m of list) {
    if (!match(m)) { out.push(m); continue; }
    const profiles = m.for.profiles.filter((id) => !dp.has(id));
    const groups = m.for.groups.filter((id) => !dg.has(id));
    if (profiles.length === m.for.profiles.length && groups.length === m.for.groups.length) { out.push(m); continue; }
    touched = true;
    if (profiles.length || groups.length) out.push({ ...m, for: { profiles, groups } });
  }
  return touched ? out : list;
}
