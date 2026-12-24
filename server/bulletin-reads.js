// Bulten okundu bilgisi, soket tarafi (v19 okundu kolu; kayit bicimi shared/bulletin-reads.js). Kurgusal Model BM kriz
// haritasi; zararsiz sunucu kodu.
//
// Delege istemcisi bir bulteni ekraninda gordugunde (public/js/bulletin-reads.js olcutu) 'bulletin:seen' { ids } yollar.
// Bu bir op degildir: rev artmaz, gunluge ve geri alma sirasina girmez, delegeye yama gitmez. Yalniz yeni bir kayit
// yazilinca (shared recordReads) komite diske yazilmak uzere isaretlenir ve Kriz Masasi soketlerine rev'siz
// { bulletinReads: <fark> } yamasi gider. Kriz Masasinin tam durumu kaydin tamamini tasir (stateFor; realtime.js
// emitState onbellege almadan gonderimde ekler, cunku okuma rev'i oynatmaz).
//
// Ack her zaman ayni ve kisadir ({ ok: true }; olay bicimsizse { ok: false }): yanit gizli bir bultenin var olup
// olmadigini ya da kaydin yazilip yazilmadigini soylemez. Gozlemci, Kriz Masasi ve atilmis soket hicbir sey yazamaz.
// Olay sikligi motor duzeyindeki sayactan gecer (server/event-limit.js); her (bulten, profil, surum) en cok bir kez
// yazildigi icin disk yazimi da Kriz Masasinin duzenleme sayisiyla sinirlidir.
import { recordReads, READS_BATCH_MAX } from '../shared/bulletin-reads.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// db: server/db.js; adminSockets(sid): Kriz Masasi soketleri (server/staff.js); closing: kapanan komiteler (Set)
export function createBulletinReads({ db, adminSockets, closing = new Set() }) {
  function handle(socket, payload) {
    const data = socket && socket.data;
    if (!data || data.kicked || !isObj(payload) || !Array.isArray(payload.ids)) return false;
    const sid = data.sessionId;
    if (closing.has(sid)) return true;
    const session = db.get(sid);
    const profile = session && session.profiles.find((p) => p.id === data.profileId);
    if (!session || !profile) return true;
    const delta = recordReads(session, profile, payload.ids.slice(0, READS_BATCH_MAX), Date.now());
    if (!delta) return true;
    db.save(sid);
    for (const s of adminSockets(sid)) s.emit('patch', { bulletinReads: delta });
    return true;
  }

  return {
    // io.on('connection') icinde her soket icin
    connection(socket) {
      socket.on('bulletin:seen', (payload, ack) => {
        let ok = false;
        try { ok = handle(socket, payload); } catch (e) { console.error('[okundu] kayit yazilamadi / the read receipt could not be saved:', e); }
        if (typeof ack === 'function') ack({ ok });
      });
    },
    // Kriz Masasinin tam durumuna eklenecek alan (delegeye hic eklenmez)
    stateFor(session) {
      return { bulletinReads: session && isObj(session.bulletinReads) ? session.bulletinReads : {} };
    },
  };
}
