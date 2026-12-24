// Zorby Map: kurgusal Model BM kriz haritasi. Sunum ekranini uzaktan yonetme sunucu modulu (SPEC-v16 4, kol B):
// present:state, present:send, present:command, present:screens. Kalici veri yok; yalniz Kriz Masasi soketleri.
// Zararsiz kod. staff ve deps: server/staff-modules.js basindaki aciklama.
//
// Kurallar:
// - Her isleyicinin ilk adimi staff.isAdminSocket(socket) (taze rol, atilmamis, socketsOf icinde). Degilse ack varsa
//   STAFF_ONLY, yoksa sessiz. Delege ve gozlemci soketine bu moduldan hicbir ileti gitmez.
// - socket.data.presenting bu modulun bayragidir (kol C suzgeci okur). Sunum sekmesi ilk tam durumdan sonra bildirir.
// - present:command yalniz bayrakli ve taze rolu Kriz Masasi olan soketlere, gonderen haric; ack zaman asimi ile.
//   Komutta gorunum yalniz koordinattir (ad ve kimlik gitmez), bultenden yalniz kimlik (herkese acik olmasi sart).
// - present:screens { count } yalniz Kriz Masasi soketlerine: ready, leave, profilesChanged ve present:state'te.
// - Komut kuyruga alinmaz; oturuma, diske, rev'e, gunluge ve geri alma sirasina dokunulmaz.
import { STAFF_ONLY } from './staff.js';
import {
  parsePresentCommand, parsePresentState, readScreenReply,
  PRESENT_WINDOW_MS, PRESENT_SEND_MAX, PRESENT_STATE_MAX, PRESENT_ACK_MS,
} from '../shared/present-remote.js';

const SEND_RATE_KEY = 'presentSendRate';
const STATE_RATE_KEY = 'presentStateRate';

const fail = (error, errorEn, extra = {}) => ({ ok: false, error, errorEn, ...extra });
const INVALID = () => fail('Geçersiz sunum komutu', 'Invalid presentation command');
const NO_SCREEN = () => fail('Açık sunum ekranı yok. Projeksiyondaki sekmede sunum kipini açın.',
  'No presentation screen is open. Turn on presentation mode in the tab on the projector.', { code: 'noScreen' });
const TOO_OFTEN = () => fail('Çok sık gönderiyorsunuz; birkaç saniye bekleyin', 'You are sending too often; wait a few seconds');
const TOO_MANY = () => fail('Çok sık istek; birkaç saniye bekleyin', 'Too many requests; wait a few seconds');

const isPresenting = (s) => !!(s && s.data && s.data.presenting === true);

// opts.ackMs: sunum ekraninin yanit suresi (yalniz testler kisaltir)
export function createPresentRemote(staff, deps, { ackMs = PRESENT_ACK_MS } = {}) {
  const { db, socketsOf, windowRate } = deps || {};
  if (!staff || !db || typeof socketsOf !== 'function' || typeof windowRate !== 'function') return null;

  const sidOf = (socket) => (socket && socket.data ? socket.data.sessionId : null);

  // Acik sunum ekrani sayisi: bayrakli ve alici kuralini saglayan soketler (yazdirma kipini istemci bildirmez)
  function screenCount(sid) {
    return staff.adminSockets(sid, { filter: isPresenting }).length;
  }

  // Sayiyi Kriz Masasi soketlerine yayar (except: bu soket haric)
  function notifyScreens(sid, { except = null } = {}) {
    const count = screenCount(sid);
    for (const s of staff.adminSockets(sid, { except })) s.emit('present:screens', { count });
    return count;
  }

  function onState(socket, msg, ack) {
    const reply = typeof ack === 'function' ? ack : null;
    if (!staff.isAdminSocket(socket)) { if (reply) reply(STAFF_ONLY); return; }
    if (!windowRate(socket.data, STATE_RATE_KEY, PRESENT_STATE_MAX, PRESENT_WINDOW_MS)) { if (reply) reply(TOO_MANY()); return; }
    const on = parsePresentState(msg);
    if (on === null) { if (reply) reply(INVALID()); return; }
    const sid = sidOf(socket);
    const was = isPresenting(socket);
    socket.data.presenting = on;
    if (was !== on) {
      notifyScreens(sid, { except: socket });
      // R2-1: kol C sunumdan donen sokete anlik goruntu yollar (istemcinin olay sirasina bagli kalmaz)
      if (typeof staff.presentingChanged === 'function') staff.presentingChanged(socket);
    }
    if (reply) reply({ ok: true, screens: screenCount(sid) });
  }

  function onSend(socket, raw, ack) {
    const reply = typeof ack === 'function' ? ack : null;
    if (!staff.isAdminSocket(socket)) { if (reply) reply(STAFF_ONLY); return; }
    // yanitsiz komut kabul edilmez: gonderen sonucu bilmeden projeksiyon oynamasin
    if (!reply) return;
    if (!windowRate(socket.data, SEND_RATE_KEY, PRESENT_SEND_MAX, PRESENT_WINDOW_MS)) { reply(TOO_OFTEN()); return; }
    const sid = sidOf(socket);
    const session = db.get(sid);
    if (!session) { reply(INVALID()); return; }
    const parsed = parsePresentCommand(raw, { views: session.views, bulletins: session.bulletins });
    if (!parsed.cmd) { reply(fail(parsed.error, parsed.errorEn)); return; }
    const targets = staff.adminSockets(sid, { except: socket, filter: isPresenting });
    if (!targets.length) { reply(NO_SCREEN()); return; }
    const cmd = parsed.cmd;
    Promise.all(targets.map((s) => new Promise((resolve) => {
      try {
        s.timeout(ackMs).emit('present:command', cmd, (err, res) => resolve(readScreenReply(err, res)));
      } catch {
        resolve({ acked: false, reason: 'timeout' });
      }
    }))).then((results) => {
      const acked = results.filter((r) => r.acked).length;
      const reasons = results.filter((r) => !r.acked).map((r) => r.reason);
      reply({ ok: true, sent: targets.length, acked, reasons });
    });
  }

  return {
    // Soket henuz socketsOf icinde degil: yalniz olaylar baglanir
    connection(socket) {
      if (!socket || typeof socket.on !== 'function') return;
      socket.on('present:state', (msg, ack) => onState(socket, msg, ack));
      socket.on('present:send', (raw, ack) => onSend(socket, raw, ack));
    },
    // Ilk tam durumdan hemen sonra: Kriz Masasi soketi sayiyi ogrenir. Bayrak tam durumdan once kurulduysa (U-11,
    // K-6) sayi butun Kriz Masasi soketlerine yeniden yayilir.
    ready(socket) {
      if (!staff.isAdminSocket(socket)) return;
      const sid = sidOf(socket);
      if (isPresenting(socket)) { notifyScreens(sid); return; }
      socket.emit('present:screens', { count: screenCount(sid) });
    },
    // detach basinda (atilma, cikis, kopma); ayni soket icin iki kez gelebilir: bayrak ilk seferde silinir
    leave(socket) {
      if (!isPresenting(socket)) return;
      socket.data.presenting = false;
      notifyScreens(sidOf(socket), { except: socket });
    },
    // Rol degisti: Kriz Masasi olmaktan cikan soketin bayragi silinir ve sayi tazelenir (U-12, K-5). Sayi yalniz
    // bir bayrak dustuyse degisir; profil ekleme gibi oteki profil islemlerinde yayin yok. Kriz Masasina yukseltilen
    // soket sayfayi yeniler, sayiyi ready kancasinda alir.
    profilesChanged(sid) {
      let dropped = false;
      for (const s of socketsOf(sid)) {
        if (isPresenting(s) && !staff.isAdminSocket(s)) { s.data.presenting = false; dropped = true; }
      }
      if (dropped) notifyScreens(sid);
    },
  };
}
