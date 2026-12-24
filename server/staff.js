// Zorby Map: kurgusal Model BM kriz haritasi. Kriz Masasina ozel gecici soket olaylari (SPEC-v16 2.2). Zararsiz kod.
// Kalici veri, op, gunluk ve geri alma yok. Kol B (sunum uzaktan, present:*) ve kol C (kim duzenliyor, presence:*)
// buraya birer modul kaydeder (server/staff-modules.js). server/realtime.js bes kancayi cagirir: olusturma,
// connection (io.on('connection') icinde; modul kendi socket.on olaylarini burada baglar), ready (soket ilk tam
// durumunu aldiktan sonra), leave (detach basinda; atilma ve kopma) ve profilesChanged (op profilleri degistirince).
//
// Alici kurali her cagrida taze hesaplanir, oda kullanilmaz (oda profil basinadir, rol degisince oda degismez): soket
// socketsOf(sid) icinde (ilk tam durumunu almis, ayni komitede), bagli, atilmamis, `except` degil, `filter` verildiyse
// ondan geciyor ve profili db.get(sid).profiles icinden s.data.profileId ile bulunup isAdmin(profile). Delege ve
// gozlemci soketi bu kumeye hic girmez. Bir modulun kancasi hata firlatirsa yutulur ve gunluge yazilir; oteki moduller
// calisir.

import { monoNow } from './clock.js';

// presentingChanged(socket): sunum bayragi degisti (server/present-remote.js cagirir; v16 duzeltme R2-1: sunumdan donen
// soket kim duzenliyor anlik goruntusunu istemci olay sirasina bagli kalmadan alir)
const HOOKS = ['connection', 'ready', 'leave', 'profilesChanged', 'presentingChanged'];

// Kriz Masasi olmayan soket bir personel olayi gonderirse ack'e donen tek ve sabit hata (ack yoksa sessizce yok
// sayilir). Metin hicbir kimligin var olup olmadigini soylemez; B ve C ayni sabiti kullanir.
export const STAFF_ONLY = Object.freeze({ error: 'Bu işlem yalnız Kriz Masası içindir', errorEn: 'This action is for the Crisis Staff only' });

// log(mesaj, hata): varsayilan console.error
export function createStaff({ db, socketsOf, isAdmin, log = (msg, e) => console.error(msg, e) } = {}) {
  const mods = [];

  function adminOf(session, s) {
    if (!session || !s || !s.data) return null;
    const profile = (session.profiles || []).find((p) => p && p.id === s.data.profileId);
    return profile && isAdmin(profile) ? profile : null;
  }

  // Doner: alici soket dizisi (socketsOf sirasiyla)
  function adminSockets(sid, { except = null, filter = null } = {}) {
    const session = db && typeof db.get === 'function' ? db.get(sid) : null;
    if (!session) return [];
    const out = [];
    for (const s of socketsOf(sid)) {
      if (!s || !s.connected || !s.data || s.data.kicked || s === except) continue;
      if (!adminOf(session, s)) continue;
      if (typeof filter === 'function' && !filter(s)) continue;
      out.push(s);
    }
    return out;
  }

  // Bu soket su an alici kuralini sagliyor mu (gelen olayin gondereni icin taze rol denetimi)
  function isAdminSocket(s) {
    const sid = s && s.data ? s.data.sessionId : null;
    return !!sid && adminSockets(sid, { filter: (x) => x === s }).length === 1;
  }

  // mod: { connection?, ready?, leave?, profilesChanged?, presentingChanged? }; nesne olmayan yok sayilir
  function register(mod) {
    if (mod && typeof mod === 'object') mods.push(mod);
    return mod;
  }

  function call(hook, arg) {
    for (const mod of mods) {
      const fn = mod[hook];
      if (typeof fn !== 'function') continue;
      try { fn.call(mod, arg); } catch (e) {
        try { log(`[personel] ${hook} kancasi hata verdi / the ${hook} hook failed:`, e); } catch { /* gunluk de bozuksa sessiz */ }
      }
    }
  }

  const api = { adminSockets, isAdminSocket, register };
  for (const hook of HOOKS) api[hook] = (arg) => call(hook, arg);
  return api;
}

// Soket basina pencere sayaci. data: socket.data; key: sayacin adi (data[key] = { start, n }). Pencere icinde en cok
// max kez true doner; pencere bitince sayac sifirlanir. Atilmis sokette (data.kicked) ve gecersiz data'da false.
export function windowRate(data, key, max, windowMs, now = monoNow()) {
  if (!data || typeof data !== 'object' || data.kicked) return false;
  let w = data[key];
  if (!w || typeof w !== 'object' || !Number.isFinite(w.start) || !Number.isFinite(w.n) || now < w.start || now - w.start >= windowMs) {
    w = { start: now, n: 0 };
    data[key] = w;
  }
  if (w.n >= max) return false;
  w.n++;
  return true;
}
