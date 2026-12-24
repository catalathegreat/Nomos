// Bulten okundu bilgisi (22 Kasim 2026 karari, v19 okundu kolu). Kurgusal Model BM kriz haritasi; zararsiz egitim
// yazilimi. Sunucu ve istemci ayni modulu kullanir; DOM ve ag yok.
//
// Oturum alani `bulletinReads: { <bulten kimligi>: { <taraf profili kimligi>: zaman (ms) } }`. Alan yalniz doluyken
// yazilir: okundu kaydi olmayan komitenin diskteki bicimi bugunkuyle bayt bayt aynidir. Bultenin kendisine yazilmaz:
// bulten nesnesi, updatedAt'i ve delegeye giden kopyasi (shared/visibility.js viewOfBulletin) hic degismez.
//
// Kim sayilir: yalniz delege rolundeki taraf profilleri. Kriz Masasi (admin) ve gozlemci sayilmaz. Bir taraf profiliyle
// giren herhangi bir kisinin ekraninda bulten okununca profil okumus sayilir (bir profil, bir taraf).
// Paydada yalniz bulteni BUGUN gorebilen taraflar vardir (viewOfBulletin ile ayni kural). Gorunurlugu daralan bultende
// eski okuma silinmez, yalniz sayilmaz; taraf yeniden eklenirse okumasi yine gorunur (okumus olmasi gercektir).
//
// Surum: bulten metni ya da gorselleri degisince updatedAt oynar (server/bulletins.js). Okuma zamani updatedAt'ten
// kucukse taraf "onceki surumu okudu" sayilir; yeni surumu ekraninda gorunce kayit tazelenir. Gorunurluk, sabitleme ve
// konum updatedAt'i oynatmaz, okumayi da eskitmez.
//
// Bu bilgi delegeye HIC gitmez: filterStateFor ve viewOfBulletin acik liste kurar ve bu alani almaz; sunucu okundu
// yamasini yalniz Kriz Masasi soketlerine yollar (server/bulletin-reads.js).
import { viewOfBulletin, isAdmin } from './visibility.js';

export const READS_BATCH_MAX = 50; // tek 'bulletin:seen' olayinda en cok bu kadar kimlik islenir
const ID_RE = /^[a-z]+_[a-z0-9]{6,24}$/;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Okundu sayilan profil: yalniz delege. Kriz Masasi ve gozlemci (ve PUBLIC_VIEWER) sayilmaz.
export function countsAsReader(profile) {
  return !!profile && profile.role === 'delegate' && !isAdmin(profile);
}

// Profil bu bulteni bugun gorebiliyor mu (oge bagi bu soruya karismaz; yalniz gorunurluk)
export function canReadBulletin(profile, b) {
  return countsAsReader(profile) && !!viewOfBulletin(profile, b);
}

// Diskten, yedekten ya da yamadan gelen kayit. bulletinIds / profileIds (Set) verilirse olmayanlar atilir.
// Doner: yeni nesne (bos olabilir). Girdi degismez.
export function normalizeBulletinReads(raw, { bulletinIds = null, profileIds = null } = {}) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const bid of Object.keys(raw)) {
    if (!ID_RE.test(bid) || (bulletinIds && !bulletinIds.has(bid))) continue;
    const row = raw[bid];
    if (!isObj(row)) continue;
    const clean = {};
    for (const pid of Object.keys(row)) {
      const at = row[pid];
      if (typeof pid !== 'string' || !pid || pid.length > 64 || (profileIds && !profileIds.has(pid))) continue;
      if (!Number.isFinite(at) || at <= 0) continue;
      clean[pid] = Math.round(at);
    }
    if (Object.keys(clean).length) out[bid] = clean;
  }
  return out;
}

// Oturumun alanini yerinde duzenler (yukleme, yedekten kurma): olmayan bulten ve profillerin kaydi atilir, bos kalan
// alan silinir. Alan hic yoksa eklenmez. Doner: kaydi olan bulten sayisi.
export function settleBulletinReads(s) {
  if (!isObj(s) || !own(s, 'bulletinReads')) return 0;
  const reads = normalizeBulletinReads(s.bulletinReads, {
    bulletinIds: new Set((Array.isArray(s.bulletins) ? s.bulletins : []).filter(isObj).map((b) => b.id)),
    profileIds: new Set((Array.isArray(s.profiles) ? s.profiles : []).filter(isObj).map((p) => p.id)),
  });
  const n = Object.keys(reads).length;
  if (n) s.bulletinReads = reads; else delete s.bulletinReads;
  return n;
}

// Bulten silinince kaydi da gider (bulten islemleri geri alinamaz, server/undo.js). Doner: silindi mi.
export function dropBulletinReads(s, bulletinId) {
  if (!isObj(s) || !isObj(s.bulletinReads) || !own(s.bulletinReads, bulletinId)) return false;
  delete s.bulletinReads[bulletinId];
  if (!Object.keys(s.bulletinReads).length) delete s.bulletinReads;
  return true;
}

// Delegenin ekraninda gorulen bultenleri kaydeder (yerinde). Yalniz: profil delege, bulten var ve bu profil onu
// bugun goruyor, kaydi yok ya da bultenin su anki surumunden (updatedAt) eski. Zaman sunucunun saatidir; saat geri
// kaymissa en az updatedAt yazilir (okuma yeni surumden eski gorunmesin). Ayni surumu ikinci kez gormek hicbir sey
// yazmaz. Doner: yazilanlar { <bulten>: { <profil>: zaman } } ya da null (hicbir sey degismedi).
export function recordReads(s, profile, ids, now = Date.now()) {
  if (!isObj(s) || !countsAsReader(profile) || !Array.isArray(ids)) return null;
  const byId = new Map((Array.isArray(s.bulletins) ? s.bulletins : []).filter(isObj).map((b) => [b.id, b]));
  let delta = null;
  const seen = new Set();
  for (const id of ids.slice(0, READS_BATCH_MAX)) {
    if (typeof id !== 'string' || seen.has(id)) continue;
    seen.add(id);
    const b = byId.get(id);
    if (!b || !canReadBulletin(profile, b)) continue;
    const version = Number.isFinite(b.updatedAt) ? b.updatedAt : (Number.isFinite(b.createdAt) ? b.createdAt : 0);
    const row = isObj(s.bulletinReads) && isObj(s.bulletinReads[id]) ? s.bulletinReads[id] : null;
    const prev = row && Number.isFinite(row[profile.id]) ? row[profile.id] : 0;
    if (prev && prev >= version) continue;
    const at = Math.max(Math.round(now), version);
    if (!isObj(s.bulletinReads)) s.bulletinReads = {};
    s.bulletinReads[id] = { ...(row || {}), [profile.id]: at };
    if (!delta) delta = {};
    delta[id] = { [profile.id]: at };
  }
  return delta;
}

// Istemci: Kriz Masasinin elindeki kayda yamadaki farki katar (iki duzey birlestirme). Doner: yeni nesne.
export function mergeBulletinReads(base, delta) {
  const out = isObj(base) ? { ...base } : {};
  if (!isObj(delta)) return out;
  for (const bid of Object.keys(delta)) {
    const row = delta[bid];
    if (!isObj(row)) continue;
    out[bid] = { ...(isObj(out[bid]) ? out[bid] : {}), ...row };
  }
  return out;
}

// Kriz Masasinin karti icin ozet. profiles: Kriz Masasinin profil listesi (sirasi korunur). Doner:
//   { total, read, stale, rows: [{ id, profile, at, state: 'read' | 'stale' | 'unread' }] }
// total: bulteni bugun gorebilen taraf sayisi (Kriz Masasi ve gozlemciler haric). read: su anki surumu okuyan.
export function readSummary(b, profiles, reads) {
  const out = { total: 0, read: 0, stale: 0, rows: [] };
  if (!isObj(b)) return out;
  const row = isObj(reads) && isObj(reads[b.id]) ? reads[b.id] : {};
  const version = Number.isFinite(b.updatedAt) ? b.updatedAt : (Number.isFinite(b.createdAt) ? b.createdAt : 0);
  for (const p of Array.isArray(profiles) ? profiles : []) {
    if (!canReadBulletin(p, b)) continue;
    const at = Number.isFinite(row[p.id]) ? row[p.id] : 0;
    const state = !at ? 'unread' : at >= version ? 'read' : 'stale';
    out.total++;
    if (state === 'read') out.read++;
    if (state === 'stale') out.stale++;
    out.rows.push({ id: p.id, profile: p, at, state });
  }
  return out;
}
