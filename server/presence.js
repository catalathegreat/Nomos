// Zorby Map: kurgusal Model BM kriz haritasi. Kriz ekibinde "kim duzenliyor" sunucu modulu (SPEC-v16 5, kol C):
// presence:select, presence:update, presence:snapshot. Kalici veri yok; yalniz Kriz Masasi soketleri. Zararsiz kod.
// staff ve deps: server/staff-modules.js basindaki aciklama. Testler deps.now, deps.setTimer, deps.clearTimer verebilir.
//
// Soket basina bellek (socket.data.presence): { key, ids, sent, timer, missed, greeted }
//   key: oteki Kriz Masasi sekmelerine gorunen opak anahtar (soket kimligi ya da sekme anahtari DEGIL)
//   ids: son kabul edilen (suzulmus) secim; sent: oteki sekmelere en son yayilan secim
//   timer: hiz siniri asildiginda pencere sonunda son durumu bir kez yayan zamanlayici
//   missed: bu soket sunum ekraniyken bir yayini kacirdi; sunumdan donunce ilk olayinda anlik goruntu alir
//   greeted: ilk presence:select olayina anlik goruntu gonderildi
// Diske, kriz turuna, proje dosyasina ve geri al sirasina hicbir sey girmez; op degildir, rev artirmaz.

import crypto from 'node:crypto';
import {
  cleanPresenceIds, sameIds, PRESENCE_RATE_KEY, PRESENCE_RATE_MAX, PRESENCE_WINDOW_MS,
} from '../shared/presence.js';
import { monoNow } from './clock.js';

export function createPresence(staff, deps = {}) {
  const db = deps.db;
  const windowRate = deps.windowRate;
  const socketsOf = typeof deps.socketsOf === 'function' ? deps.socketsOf : () => [];
  const now = typeof deps.now === 'function' ? deps.now : monoNow;
  const setTimer = typeof deps.setTimer === 'function' ? deps.setTimer : (fn, ms) => setTimeout(fn, ms);
  const clearTimer = typeof deps.clearTimer === 'function' ? deps.clearTimer : (h) => clearTimeout(h);
  if (!staff || !db || typeof windowRate !== 'function') return null;

  function stateOf(socket) {
    let st = socket.data.presence;
    if (!st) {
      st = { key: crypto.randomBytes(9).toString('base64url'), ids: [], sent: [], timer: null, missed: false, greeted: false };
      socket.data.presence = st;
    }
    return st;
  }

  function itemSet(session) {
    const set = new Set();
    for (const it of (session && session.items) || []) if (it && typeof it.id === 'string') set.add(it.id);
    return set;
  }

  function stopTimer(st) {
    if (st && st.timer) { clearTimer(st.timer); st.timer = null; }
  }

  // Oteki Kriz Masasi soketlerine (ayni hesabin oteki sekmeleri dahil) yayar; sunum ekranlari haric (K-11). Sunum
  // ekrani oldugu icin atlanan soket isaretlenir: sunumdan donunce anlik goruntuyle yetisir.
  function publish(socket, ids) {
    const st = stateOf(socket);
    st.sent = [...ids];
    const msg = { key: st.key, profileId: socket.data.profileId, ids: [...ids] };
    const notPresenting = (s) => {
      if (!s.data.presenting) return true;
      stateOf(s).missed = true;
      return false;
    };
    for (const s of staff.adminSockets(socket.data.sessionId, { except: socket, filter: notPresenting })) s.emit('presence:update', msg);
  }

  // Yeni baglanan (ya da sunumdan donen) Kriz Masasi soketine: kendi anahtari ve oteki sekmelerin dolu secimleri
  function snapshot(socket) {
    const st = stateOf(socket);
    st.missed = false;
    const sid = socket.data.sessionId;
    const has = itemSet(db.get(sid));
    const entries = [];
    for (const s of staff.adminSockets(sid, { except: socket })) {
      const o = s.data.presence;
      if (!o || !o.sent.length) continue;
      const ids = o.sent.filter((id) => has.has(id));
      if (ids.length) entries.push({ key: o.key, profileId: s.data.profileId, ids });
    }
    socket.emit('presence:snapshot', { you: st.key, entries });
  }

  // Bekleyen son durum pencere sonunda: rol ve atilma yeniden denetlenir (K-12)
  function flush(socket) {
    const st = socket.data.presence;
    if (!st) return;
    st.timer = null;
    if (!staff.isAdminSocket(socket)) return;
    if (!sameIds(st.ids, st.sent)) publish(socket, st.ids);
  }

  function onSelect(socket, payload) {
    // BC-1: ilk satir taze rol denetimi; ack yok, hata metni yok (delege icin kimlik yoklama araci olmasin)
    if (!staff.isAdminSocket(socket)) return;
    const st = stateOf(socket);
    // Ilk olayda (ve sunumdan donuste) anlik goruntu: istemci modulu ready'deki anlik goruntuyu kacirmis olabilir
    // (main.js modulleri tam durumdan sonra yukler); istemci her baglantida secimini ilk tam durumdan sonra yollar.
    if ((st.missed || !st.greeted) && !socket.data.presenting) {
      st.greeted = true;
      snapshot(socket);
    }
    const raw = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload.ids : null;
    // sunum ekraninin secimi yayilmaz (istemci zaten bos yollar; savunma). Dizi olmayan yuk bos secim sayilir.
    st.ids = socket.data.presenting ? [] : cleanPresenceIds(raw, itemSet(db.get(socket.data.sessionId)));
    if (windowRate(socket.data, PRESENCE_RATE_KEY, PRESENCE_RATE_MAX, PRESENCE_WINDOW_MS, now())) {
      stopTimer(st);
      if (!sameIds(st.ids, st.sent)) publish(socket, st.ids);
      return;
    }
    // sinir asildi: son durum st.ids'te saklandi; pencere bitince bir kez yayilir
    if (st.timer) return;
    const w = socket.data[PRESENCE_RATE_KEY];
    const wait = w && Number.isFinite(w.start) ? w.start + PRESENCE_WINDOW_MS - now() : PRESENCE_WINDOW_MS;
    st.timer = setTimer(() => flush(socket), Math.max(1, wait));
  }

  // Secimi dusurur: oteki Kriz Masasi soketlerine bos secim (yalniz yayilmis bir secim varsa); zamanlayici silinir
  function drop(socket) {
    const st = socket && socket.data ? socket.data.presence : null;
    if (!st) return;
    stopTimer(st);
    st.ids = [];
    if (st.sent.length) publish(socket, []);
  }

  return {
    // soket henuz socketsOf icinde degil: yalniz olay baglanir
    connection(socket) {
      socket.on('presence:select', (payload) => onSelect(socket, payload));
    },
    ready(socket) {
      if (!staff.isAdminSocket(socket)) return;
      snapshot(socket);
    },
    // detach basinda (kopma, atilma, cikis, komite kapanisi); ayni soket icin iki kez gelebilir (BC-2)
    leave(socket) {
      drop(socket);
    },
    // Sunum bayragi degisti (server/present-remote.js, staff kancasi). Sunumdan donen Kriz Masasi soketi hemen anlik
    // goruntu alir (v16 duzeltme R2-1): istemci presence:select'i present:state'ten once yolladigi icin onSelect'teki
    // donus dali bayrak hala kalkmamisken atlaniyordu. Sunuma giren sokete bir sey gitmez.
    presentingChanged(socket) {
      if (!socket || !socket.data || socket.data.presenting || !staff.isAdminSocket(socket)) return;
      stateOf(socket).greeted = true;
      snapshot(socket);
    },
    // Rolu Kriz Masasindan dusen (ya da profili silinen) soketin secimi duser, zamanlayicisi silinir (K-5, K-12)
    profilesChanged(sid) {
      for (const s of socketsOf(sid)) {
        if (!s || !s.data || !s.data.presence) continue;
        if (!staff.isAdminSocket(s)) drop(s);
      }
    },
  };
}
