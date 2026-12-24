// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Islemin sonucunun izleyicilere dagitimi (SPEC-v46 O3, O4).
// Her ayri giris icin yama ya da tam durum ayri hesaplanir; 50-100 ayri giriste genis islem (katman, kayda donus, tarih) olay dongusunu
// saniyelerce tutuyordu. Kriz Masasi hemen alir; oteki izleyicilerden SLICE_MS icinde yetisemeyenler siraya girer ve kalan is dilimlerle
// (setImmediate) islenir, araya baska islemler girer. Sirada bekleyen izleyiciye aradaki islemlerin yamasi gitmez: sirasi gelince ilk
// islemden onceki hal ile o anki hal karsilastirilir, degisenler birlesir. Bir izleyicinin hatasi otekileri durdurmaz (send kendi yakalar).
import { performance } from 'node:perf_hooks';

export const SLICE_MS = 100;

// Iki islemin degisenleri birlikte. quiet: yalniz masanin alani degisen ikonlar (delege yamasi bakmaz); oteki islem de dokunduysa sessiz degildir
export function mergeResults(a, b) {
  const changed = { ...a.changed };
  for (const [k, v] of Object.entries(b.changed)) changed[k] = v instanceof Set ? new Set([...(changed[k] || []), ...v]) : changed[k] || v;
  const loud = (r) => [...(r.changed.items || [])].filter((id) => !(r.quiet && r.quiet.has(id)));
  const heard = new Set([...loud(a), ...loud(b)]);
  return { changed, broad: !!(a.broad || b.broad), force: !!(a.force || b.force), quiet: new Set([...(a.quiet || []), ...(b.quiet || [])].filter((id) => !heard.has(id))) };
}

// send(session, profil, before, after, res): tek izleyiciye gonderim. first(profil, res): hic beklemeyecek izleyici (Kriz Masasi, islemi yapan).
// index(durum): hizli arama dizini (realtime.js makeIndex). liveProfiles(session): bagli profiller. sessionOf(sid): bellekteki oturum.
export function createFanout({ send, index, liveProfiles, sessionOf, first, sliceMs = SLICE_MS, now = () => performance.now(), later = setImmediate }) {
  const queues = new Map(); // oturum kimligi -> { session, waiting: Map(profil kimligi -> { before, res }), after, rev }

  // O anki halin dizini: islem gelmedikce dilimler paylasir
  const afterOf = (q) => {
    if (!q.after || q.rev !== q.session.rev) { q.after = index(q.session); q.rev = q.session.rev; }
    return q.after;
  };
  const sendWaiting = (q, profile) => {
    const w = q.waiting.get(profile.id);
    if (w && q.waiting.delete(profile.id)) send(q.session, profile, w.before, afterOf(q), w.res);
  };
  function drain(sid) {
    const q = queues.get(sid);
    if (!q) return;
    if (sessionOf(sid) !== q.session) { queues.delete(sid); return; }
    const live = liveProfiles(q.session);
    const t0 = now();
    for (const id of q.waiting.keys()) {
      if (live.has(id)) sendWaiting(q, live.get(id)); else q.waiting.delete(id);
      if (now() - t0 > sliceMs) break;
    }
    if (q.waiting.size) later(drain, sid); else queues.delete(sid);
  }
  function publish(session, beforeState, res) {
    const sid = session.id;
    const q = queues.get(sid) || { session, waiting: new Map(), after: null, rev: NaN };
    for (const id of res.changed.profiles) q.waiting.delete(id); // girisin kendisi degisti: asagida hemen tam durum alir
    const merged = new Map(); // bekleyenlerin cogu ayni sonucu paylasir: bir kez birlesir (realtime.js onbellekleri nesneye bakar)
    for (const w of q.waiting.values()) {
      if (!merged.has(w.res)) merged.set(w.res, mergeResults(w.res, res));
      w.res = merged.get(w.res);
    }
    const before = index(beforeState);
    const t0 = now();
    const behind = q.waiting.size > 0; // geriden gelen varken yeni islem yalniz acil izleyicilere hemen gider; art arda islemler birikmesin
    const urgent = (p) => first(p, res) || res.changed.profiles.has(p.id);
    const live = [...liveProfiles(session).values()];
    for (const profile of [...live.filter(urgent), ...live.filter((p) => !urgent(p))]) {
      if (q.waiting.has(profile.id)) { if (urgent(profile)) sendWaiting(q, profile); continue; } // islemi yapan sirada da beklemez: yaniti yamasindan once gelmesin
      if (urgent(profile) || (!behind && now() - t0 <= sliceMs)) send(session, profile, before, afterOf(q), res);
      else q.waiting.set(profile.id, { before, res });
    }
    if (q.waiting.size && !queues.has(sid)) { queues.set(sid, q); later(drain, sid); }
  }
  return {
    publish,
    // Sirada bekleyeni hemen gonderir (ayni girisin yeni soketi tam durum almadan once: girisin soketleri hep ayni yerde olsun)
    flush: (sid, profile) => { if (queues.has(sid)) sendWaiting(queues.get(sid), profile); },
    forget: (sid, profileId) => { if (queues.has(sid)) queues.get(sid).waiting.delete(profileId); },
    drop: (sid) => queues.delete(sid),
    waiting: (sid) => (queues.has(sid) ? queues.get(sid).waiting.size : 0),
  };
}
