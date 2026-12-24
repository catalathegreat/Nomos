// Zorby Map: kurgusal Model BM kriz haritasi. Sunum ekranini uzaktan yonetme, ortak saf kurallar (SPEC-v16 4, kol B).
// Sunucu (server/present-remote.js) ve istemci (public/js/present-remote.js) ayni dogrulamayi kullanir. Zararsiz kod.
//
// Komut bicimi (present:send yuku): { kind: 'view', view } | { kind: 'view', viewId } | { kind: 'bulletin', id } |
// { kind: 'clear' }. Sunum ekranina giden komutta (present:command) gorunum yalniz koordinattir; kayitli gorunumun
// ADI gitmez. Bultenden yalniz kimlik gider; metni alan sekme kendi suzulmus (herkese acik) listesinden okur.
import { parseView, normalizeViews } from './views.js';
import { normalizeVisibility } from './schema.js';

export const PRESENT_KINDS = Object.freeze(['view', 'bulletin', 'clear']);
export const PRESENT_PAYLOAD_MAX = 512; // JSON karakteri
export const PRESENT_WINDOW_MS = 10000;
export const PRESENT_SEND_MAX = 20; // 10 sn'de gonderim
export const PRESENT_STATE_MAX = 30; // 10 sn'de durum bildirimi
export const PRESENT_ACK_MS = 4000; // sunum ekraninin yanit suresi
export const BULLETIN_ID_MAX = 64;
// Sunum ekraninin "uygulamadim" nedenleri (kisa kod; metni gonderen istemci kurar). timeout sunucu koyar.
export const PRESENT_REASONS = Object.freeze(['notActive', 'notFound', 'invalid', 'timeout']);

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const err = (error, errorEn) => ({ error, errorEn });
const INVALID = () => err('Geçersiz sunum komutu', 'Invalid presentation command');

// Herkese acik bulten: sunum ekraninin suzgecinden (PUBLIC_VIEWER) gecer. viewOfBulletin(PUBLIC_VIEWER, b) ile ayni
// sonuc: 'public' kipi; 'admin' ve 'custom' (hicbir profile ve gruba uymayan gozlemci) asla.
export function isPublicBulletin(b) {
  if (!isObj(b)) return false;
  return normalizeVisibility(b.visibility, { forLayer: true }).mode === 'public';
}

// JSON boyu; serilestirilemeyen yuk sinirin ustunde sayilir
function jsonLength(raw) {
  try { return JSON.stringify(raw).length; } catch { return Infinity; }
}

// present:send yukunu okur. views: oturumun kayitli gorunumleri (session.views), bulletins: oturumun bultenleri.
// Doner: { cmd } (present:command yuku) ya da { error, errorEn }. Bilinmeyen ek anahtarlar cikti tasimaz.
export function parsePresentCommand(raw, { views = [], bulletins = [] } = {}) {
  if (!isObj(raw) || jsonLength(raw) > PRESENT_PAYLOAD_MAX) return INVALID();
  if (!PRESENT_KINDS.includes(raw.kind)) return INVALID();
  if (raw.kind === 'clear') return { cmd: { kind: 'clear' } };
  if (raw.kind === 'view') {
    const hasView = raw.view !== undefined && raw.view !== null;
    const hasId = raw.viewId !== undefined && raw.viewId !== null;
    if (hasView === hasId) return INVALID();
    if (hasView) {
      const v = parseView(raw.view);
      if (!v) return err('Geçersiz görünüm', 'Invalid view');
      return { cmd: { kind: 'view', view: { lat: v.lat, lng: v.lng, zoom: v.zoom } } };
    }
    if (typeof raw.viewId !== 'string') return INVALID();
    const saved = normalizeViews(views).find((x) => x.id === raw.viewId);
    if (!saved) return err('Kayıtlı görünüm bulunamadı; liste değişmiş olabilir', 'Saved view not found; the list may have changed');
    return { cmd: { kind: 'view', view: { lat: saved.lat, lng: saved.lng, zoom: saved.zoom } } };
  }
  // bulletin
  if (typeof raw.id !== 'string' || !raw.id || raw.id.length > BULLETIN_ID_MAX) return INVALID();
  const b = (Array.isArray(bulletins) ? bulletins : []).find((x) => isObj(x) && x.id === raw.id);
  if (!b) return err('Bülten bulunamadı', 'Bulletin not found');
  if (!isPublicBulletin(b)) {
    return err('Bu bülten herkese açık değil; sunumda yalnız herkese açık bültenler gösterilir',
      'This bulletin is not public; only public bulletins are shown while presenting');
  }
  return { cmd: { kind: 'bulletin', id: b.id } };
}

// present:state yuku: { on: boolean }. Doner true/false ya da gecersizse null.
export function parsePresentState(msg) {
  if (!isObj(msg) || typeof msg.on !== 'boolean' || jsonLength(msg) > PRESENT_PAYLOAD_MAX) return null;
  return msg.on;
}

// Sunum ekraninin karari (alan sekme). cmd: sunucudan gelen present:command yuku; active: bu sekme su an sunum ekrani mi
// (sunum acik ve yazdirma yok); bulletins: bu sekmenin suzulmus (herkese acik) bulten listesi.
// Doner: { action: 'view', view } | { action: 'bulletin', id } | { action: 'clear' } | { reason }.
export function resolvePresentCommand(cmd, { active = false, bulletins = [] } = {}) {
  if (!active) return { reason: 'notActive' };
  if (!isObj(cmd) || !PRESENT_KINDS.includes(cmd.kind)) return { reason: 'invalid' };
  if (cmd.kind === 'clear') return { action: 'clear' };
  if (cmd.kind === 'view') {
    const v = parseView(cmd.view);
    return v ? { action: 'view', view: v } : { reason: 'invalid' };
  }
  if (typeof cmd.id !== 'string' || !cmd.id) return { reason: 'invalid' };
  const found = (Array.isArray(bulletins) ? bulletins : []).some((b) => isObj(b) && b.id === cmd.id);
  return found ? { action: 'bulletin', id: cmd.id } : { reason: 'notFound' };
}

// Sunum ekraninin ack yaniti -> sunucunun sayacagi tek sonuc: { acked: true } ya da { acked: false, reason }
export function readScreenReply(err, res) {
  if (err) return { acked: false, reason: 'timeout' };
  if (isObj(res) && res.ok === true) return { acked: true };
  const reason = isObj(res) && PRESENT_REASONS.includes(res.reason) && res.reason !== 'timeout' ? res.reason : 'invalid';
  return { acked: false, reason };
}
