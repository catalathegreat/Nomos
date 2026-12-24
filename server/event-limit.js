// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v18 bolum 4 (K2): baglanti basina olay sikligi siniri. Zararsiz
// sunucu kodu; "sel" ve "kesme" sunucunun kendini korumasiyla ilgili teknik terimlerdir.
//
// Sayac motor duzeyindedir (U-1, K-21): io.engine 'connection' ile her engine.io baglantisina takilir ve paketi
// AYRISTIRILMADAN once gorur (engine Socket 'packet' olayi; socket.io JSON.parse'i sonraki 'data' olayinda yapar).
// Ad alanina katilmamis baglanti da sayilir ve delege esikleriyle baslar; ad alanina katilinca ayni kayda oturum,
// profil ve soket baglanir (bind). Paket turune bakilmadan HER paket sayilir (K-2: pong / noop ile atlatma yok).
//
// Esikler 10 sn'lik kayan pencerede (1 sn'lik 10 kova; sabit bellek, sinirda iki kat patlama yok):
//  yumusak: fazla 'message' paketi ayristirilmadan '2<ack>["zm:limit"]' paketine cevrilir; ack bekleyen istek
//    realtime.js'teki zm:limit isleyicisinden rateLimited hatasini alir, baglanti acik kalir.
//  sert: tetikleyen paket etkisizlestirilir, ham baglanti duraklatilir, limit:notice gider, baglanti kesilir ve
//    destroyMs sonra ham soket yok edilir.
// Ayni jetonun baglantilarinin toplami tek baglanti esiginin tokenFactor kati (2) ile sinirlidir; toplam sert esigi
// asinca o jetonun butun baglantilari kesilir. Jeton strikeWindowMs (10 dk) icinde strikes (3) kez kesilirse o jetonla
// yeni el sikisma cooldownMs (60 sn) reddedilir (realtime.js socketAllowRequest, isBlocked).
//
// Rol tembel okunur: sayac delege esigini asinca (en sik saniyede bir) isStaff(oturum, profil) sorulur; Kriz Masasi ise
// onun esikleri uygulanir. Her pakette profil aramasi yapilmaz.
//
// Belgelenmemis davranis: engine paketinin data alanini degistirmek sonraki 'data' olayina gecer (engine.io 6.6
// build/socket.js onPacket: once emit('packet', packet), sonra emit('data', packet.data) ayni nesneden). Sabitleme
// testi test/v18-olay-siniri-sunucu.test.js icinde; kutuphane guncellenip bu bozulursa o test duser.
import { hashToken } from './auth.js';
import { monoNow } from './clock.js';

export const MB = 1e6;
// SPEC-v18 4 esik tablosu. Bayt dizgide UTF-16 karakter sayisi, Buffer'da bayt (Buffer.byteLength dizgiyi taradigi
// icin kullanilmaz).
export const EVENT_LIMIT_DEFAULTS = Object.freeze({
  windowMs: 10000,
  buckets: 10,
  soft: 250,
  hard: 500,
  softBytes: 8 * MB,
  hardBytes: 16 * MB,
  adminSoft: 3000,
  adminHard: 6000,
  adminSoftBytes: 64 * MB,
  adminHardBytes: 96 * MB,
  tokenFactor: 2,
  strikes: 3,
  strikeWindowMs: 10 * 60 * 1000,
  cooldownMs: 60 * 1000,
  profileStrikes: 10, // K-22: profil basina bu kadar kesmede ayri tek gunluk satiri
  profileStrikeWindowMs: 10 * 60 * 1000,
  logPerMin: 30,
  destroyMs: 250,
  roleCheckMs: 1000, // tembel rol bakisinin en sik tekrari
  keysMax: 20000, // jeton ve profil tablolarinin tavani (var olan tablolarla ayni)
});
export const EVENT_LIMIT_SCALE_MAX = 20;

// Iki dilli metinler. Delegeye giden olaylar yalniz bu sabit metinleri ve sayilari tasir (kimlik, ad yok).
export const LIMIT_TEXTS = Object.freeze({
  rateLimited: ['Bu sekmeden çok sık istek geldi; bu işlem uygulanmadı. Birkaç saniye sonra yeniden deneyin.',
    'Too many requests came from this tab; this action was not applied. Try again in a few seconds.'],
  soft: ['Bu sekmeden çok sık istek geldi; fazlası işlenmedi. Birkaç saniye sonra yeniden deneyin.',
    'Too many requests came from this tab; the extra ones were not processed. Try again in a few seconds.'],
  hard: ['Bu sekmeden çok fazla istek geldi; bağlantı kesildi ve kendiliğinden yeniden kurulacak. Gönderilmemiş yazılar bağlantı gelince yeniden denenir.',
    'Too many requests came from this tab; the connection was closed and will reconnect by itself. Unsent edits are retried when the connection is back.'],
});

// ZORBY_EVENT_LIMIT_SCALE: bos ya da gecersiz 1, 0 sinir kapali, 1-20 arasi butun esikleri carpar (aralik disi
// kirpilir). Doner: { scale, raw, invalid, clamped }.
export function eventLimitScaleFromEnv(env = process.env) {
  const raw = String(env.ZORBY_EVENT_LIMIT_SCALE ?? '').trim();
  if (raw === '') return { scale: 1, raw, invalid: false, clamped: false };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return { scale: 1, raw, invalid: true, clamped: false };
  if (n === 0) return { scale: 0, raw, invalid: false, clamped: false };
  const scale = Math.min(EVENT_LIMIT_SCALE_MAX, Math.max(1, n));
  return { scale, raw, invalid: false, clamped: scale !== n };
}

// startServer({ eventLimits }) degerinden kesin ayar: false / 0 kapali (null doner); nesne verilirse ortam okunmaz
// (testler kesin esik ister); undefined ise ZORBY_EVENT_LIMIT_SCALE. socketMaxBytes buyutulmusse Kriz Masasinin bayt
// esikleri de buyur: tek bir tam ice aktarma hicbir ayarda kesilmez.
export function resolveEventLimits(eventLimits, { env = process.env, socketMaxBytes = 25 * MB } = {}) {
  if (eventLimits === false || eventLimits === 0) return null;
  let scale = 1;
  let given = {};
  if (eventLimits && typeof eventLimits === 'object') {
    given = eventLimits;
    if (Number.isFinite(given.scale)) scale = given.scale;
  } else {
    scale = eventLimitScaleFromEnv(env).scale;
  }
  if (!(scale > 0)) return null;
  const o = { ...EVENT_LIMIT_DEFAULTS };
  const pkt = Number.isFinite(socketMaxBytes) && socketMaxBytes > 0 ? socketMaxBytes : 25 * MB;
  o.adminSoftBytes = Math.max(o.adminSoftBytes, Math.ceil(2.5 * pkt));
  o.adminHardBytes = Math.max(o.adminHardBytes, Math.ceil(o.adminSoftBytes * 1.5));
  for (const k of ['soft', 'hard', 'softBytes', 'hardBytes', 'adminSoft', 'adminHard', 'adminSoftBytes', 'adminHardBytes']) {
    o[k] = Math.round(o[k] * scale);
  }
  for (const [k, v] of Object.entries(given)) {
    if (k === 'scale' || v === undefined) continue;
    if (k === 'log' || k === 'now') { if (typeof v === 'function') o[k] = v; continue; }
    if (k in EVENT_LIMIT_DEFAULTS && Number.isFinite(v) && v >= 0) o[k] = v;
  }
  return o;
}

// ---------------------------------------------------------------- kayan pencere (kova halkasi)

function makeRing(buckets, windowMs) {
  return { n: buckets, ms: Math.max(1, Math.round(windowMs / buckets)), head: -Infinity, ev: new Array(buckets).fill(0), by: new Array(buckets).fill(0), events: 0, bytes: 0 };
}
function ringReset(r) {
  r.ev.fill(0);
  r.by.fill(0);
  r.events = 0;
  r.bytes = 0;
  r.head = -Infinity;
}
const slot = (r, b) => ((b % r.n) + r.n) % r.n;
// Pencereyi t anina kaydirir; saat geri giderse halka sifirlanir (windowRate ile ayni tutum)
function ringAdvance(r, t) {
  const b = Math.floor(t / r.ms);
  if (r.head === -Infinity) { r.head = b; return; }
  if (b < r.head) { ringReset(r); r.head = b; return; }
  const d = b - r.head;
  if (d === 0) return;
  if (d >= r.n) { ringReset(r); r.head = b; return; }
  for (let i = 1; i <= d; i++) {
    const s = slot(r, r.head + i);
    r.events -= r.ev[s];
    r.bytes -= r.by[s];
    r.ev[s] = 0;
    r.by[s] = 0;
  }
  r.head = b;
}
export function ringAdd(r, t, bytes, count = 1) {
  ringAdvance(r, t);
  const s = slot(r, r.head);
  r.ev[s] += count;
  r.by[s] += bytes;
  r.events += count;
  r.bytes += bytes;
}
// Yeni paket gelmezse pencere ne zaman (ms) esiklerin 0,8 katina iner? En az 1 sn, en cok pencere.
function ringRetryMs(r, t, maxEvents, maxBytes, windowMs) {
  ringAdvance(r, t);
  let events = r.events;
  let bytes = r.bytes;
  const okNow = () => events <= maxEvents * 0.8 && bytes <= maxBytes * 0.8;
  if (okNow()) return 0;
  for (let k = r.n - 1; k >= 0; k--) {
    const b = r.head - k; // en eski kovadan baslar
    const s = slot(r, b);
    events -= r.ev[s];
    bytes -= r.by[s];
    if (okNow()) return Math.min(windowMs, Math.max(0, (b + r.n) * r.ms - t));
  }
  return windowMs;
}
export const _ring = { makeRing, ringAdd, ringReset, ringRetryMs };

// Paketin boyu: dizgide karakter sayisi, Buffer / ArrayBuffer'da bayt; tur karakteri icin 1 eklenir
function sizeOf(data) {
  if (data == null) return 1;
  if (typeof data === 'string') return 1 + data.length;
  if (typeof data.byteLength === 'number') return 1 + data.byteLength;
  return 1;
}

// Yumusak kademede etkisizlestirilebilen paket: varsayilan ad alaninda EVENT (2), istege bagli ack kimligi
const EVENT_RE = /^2(\d{0,15})\[/;
// Varsayilan ad alanina CONNECT (istege bagli auth nesnesi). Duzeltme S-1 / S-3: baglantinin ILK CONNECT'i jeton
// toplamina takilmaz (yeni sekme ve kesmeden sonra yeniden baglanma), kendi penceresi esik altindaysa
const CONNECT_RE = /^0(?:\{|$)/;

// Polling govdesindeki engine paketlerinin sayisi (ayirac \x1e), en cok max + 1'e kadar sayilir (duzeltme S-2)
function countPackets(data, max) {
  let n = 1;
  let i = -1;
  while (n <= max) {
    i = data.indexOf('\x1e', i + 1);
    if (i < 0) break;
    n++;
  }
  return n;
}

// ---------------------------------------------------------------- sinirlayici

// createEventLimiter(options)
//  options: resolveEventLimits'in donusu + { now, log, isStaff(sessionId, profileId), lookup(token) -> { sessionId,
//    profileId } | null, ipOf(req) }
//  attach(conn): engine.io baglantisina sayaci takar (io.engine 'connection').
//  bind(conn, { socket, sessionId, profileId }): ad alani baglantisi (io.on('connection')); soket ve profil kayda girer.
//  rejection(conn): zm:limit ack yaniti { ok: false, code: 'rateLimited', error, errorEn, retryMs }.
//  isBlocked(tokenHash): jeton tekrar bekletmesinde mi (el sikisma reddedilir).
//  counts(): olcum ve testler icin sayaclar.
export function createEventLimiter(options = {}) {
  const o = { ...EVENT_LIMIT_DEFAULTS, ...options };
  const now = typeof o.now === 'function' ? o.now : monoNow;
  const log = typeof o.log === 'function' ? o.log : (line) => console.warn(line);
  const isStaff = typeof o.isStaff === 'function' ? o.isStaff : () => false;
  const lookup = typeof o.lookup === 'function' ? o.lookup : () => null;
  const ipOf = typeof o.ipOf === 'function' ? o.ipOf : (req) => (req && req.socket && req.socket.remoteAddress) || '';

  const recs = new Map(); // conn -> kayit
  const tokens = new Map(); // jeton ozeti -> { hash, ring, conns:Set, strikes:[], blockedUntil }
  const profiles = new Map(); // "<oturum>|<profil>" -> kesme zamanlari (K-22)
  const stats = { attached: 0, soft: 0, hard: 0, tokenHard: 0, roleLookups: 0, blockedHandshakes: 0, logged: 0, suppressed: 0 };

  // Gunluk tavani: butun sunucuda dakikada en cok logPerMin satir; fazlasi dakika sonunda tek ozet satiri
  let logMinute = -1;
  let logCount = 0;
  let suppressed = 0;
  let summaryTimer = null;
  function flushSummary() {
    summaryTimer = null;
    if (suppressed > 0) {
      const n = suppressed;
      suppressed = 0;
      log(`[sınır] son dakikada ${n} satır bastırıldı / [limit] ${n} lines suppressed in the last minute`);
    }
  }
  function writeLog(line) {
    const m = Math.floor(now() / 60000);
    if (m !== logMinute) {
      if (suppressed > 0) { clearTimeout(summaryTimer); flushSummary(); }
      logMinute = m;
      logCount = 0;
    }
    if (logCount >= o.logPerMin) {
      suppressed++;
      stats.suppressed++;
      if (!summaryTimer) {
        summaryTimer = setTimeout(flushSummary, Math.max(1, (m + 1) * 60000 - now()));
        if (typeof summaryTimer.unref === 'function') summaryTimer.unref();
      }
      return;
    }
    logCount++;
    stats.logged++;
    log(line);
  }

  const mb = (n) => (n / MB).toFixed(1);
  const secs = Math.round(o.windowMs / 100) / 10; // gunluk satirinda pencere (sn)
  function who(rec) {
    let sid = rec.sessionId;
    let pid = rec.profileId;
    if (!sid && rec.token && rec.rawToken) {
      try {
        const f = lookup(rec.rawToken);
        if (f) { sid = f.sessionId; pid = f.profileId; }
      } catch { /* bilinmiyor */ }
    }
    let ip = '';
    try { ip = String(ipOf(rec.conn.request) || '').replace(/^::ffff:/, ''); } catch { ip = ''; }
    return { sid: sid || '?', pid: pid || '?', ip: ip || '?' };
  }

  function tokenRec(hash) {
    let tk = tokens.get(hash);
    if (tk) return tk;
    if (tokens.size >= o.keysMax) {
      const t = now();
      for (const [k, v] of tokens) {
        if (!v.conns.size && v.blockedUntil <= t && !v.strikes.some((s) => t - s < o.strikeWindowMs)) tokens.delete(k);
      }
      if (tokens.size >= o.keysMax) {
        for (const [k, v] of tokens) { if (!v.conns.size) { tokens.delete(k); break; } }
      }
    }
    tk = { hash, ring: makeRing(o.buckets, o.windowMs), conns: new Set(), strikes: [], blockedUntil: 0 };
    tokens.set(hash, tk);
    return tk;
  }

  // Rol bakisi: kayit delege esigini astiginda, en sik roleCheckMs'de bir. Ad alanina katilmamis baglantinin rolu
  // jetondan okunur (duzeltme S-1 / U-1): yoksa Kriz Masasinin yeni sekmesi jeton toplaminda delege esigiyle olculurdu.
  function staffOf(rec, t) {
    if (rec.roleAt !== undefined && t - rec.roleAt < o.roleCheckMs) return rec.staff;
    let sid = rec.sessionId;
    let pid = rec.profileId;
    if (!sid && rec.rawToken) {
      try {
        const f = lookup(rec.rawToken);
        if (f) { sid = f.sessionId; pid = f.profileId; }
      } catch { sid = ''; }
    }
    if (!sid) return false;
    rec.roleAt = t;
    stats.roleLookups++;
    try { rec.staff = !!isStaff(sid, pid); } catch { rec.staff = false; }
    return rec.staff;
  }

  function limitsOf(staff) {
    return staff
      ? { soft: o.adminSoft, hard: o.adminHard, softBytes: o.adminSoftBytes, hardBytes: o.adminHardBytes }
      : { soft: o.soft, hard: o.hard, softBytes: o.softBytes, hardBytes: o.hardBytes };
  }
  const over = (r, ev, by, f = 1) => r.events > ev * f || r.bytes > by * f;

  function neutralize(p) {
    if (p.type === 'message') p.data = '2["zm:limit"]';
    else p.data = '';
  }

  function notify(rec, level) {
    const s = rec.socket;
    if (!s || !s.connected) return;
    const [error, errorEn] = LIMIT_TEXTS[level];
    const payload = { level, error, errorEn, retryMs: level === 'soft' ? retryMsOf(rec) : 0 };
    try { s.emit('limit:notice', payload); } catch { /* baglanti kapaniyor */ }
  }

  // Ham baglantiyi duraklat: yalniz WebSocket'te (ws'in pause'u, alici bosalinca soketi yeniden akitmasin; ham soket o
  // baglantiya aittir). Polling'de request.socket el sikisma isteginin keep-alive soketidir; vekil ya da tunel arkasinda
  // baska ziyaretcinin istegini tasiyabilir: duraklatilmaz, yok edilmez, yalniz kesilir (duzeltme S-4).
  function rawOf(conn) {
    const ws = conn && conn.transport && conn.transport.socket;
    if (!ws || typeof ws.pause !== 'function') return { ws: null, raw: null };
    return { ws, raw: ws._socket || (conn.request && conn.request.socket) || null };
  }

  function cut(rec, reason) {
    if (rec.dead) return;
    rec.dead = true;
    const t = now();
    stats.hard++;
    const { ws, raw } = rawOf(rec.conn);
    try {
      if (ws) ws.pause();
      else if (raw && typeof raw.pause === 'function') raw.pause();
    } catch { /* kapanmis */ }
    notify(rec, 'hard');
    try {
      if (rec.socket && rec.socket.connected) rec.socket.disconnect(true);
      else rec.conn.close();
    } catch { /* kapanmis */ }
    if (raw && typeof raw.destroy === 'function') {
      const timer = setTimeout(() => { try { raw.destroy(); } catch { /* zaten kapali */ } }, o.destroyMs);
      if (typeof timer.unref === 'function') timer.unref();
    }
    // Kesilen baglantinin payi pencere boyunca jeton toplaminda kalir (duzeltme S-3): geri verilseydi onceden acilmis
    // soketler sirayla tam butceyle baslardi. Yeniden baglanan soketin ilk CONNECT'i yine gecer (onPacket).
    const w = who(rec);
    const tk = rec.token;
    const tokTr = tk ? `, jeton toplamı ${tk.ring.events} olay / ${mb(tk.ring.bytes)} MB` : '';
    const tokEn = tk ? `, token total ${tk.ring.events} events / ${mb(tk.ring.bytes)} MB` : '';
    writeLog(`[sınır] komite ${w.sid} profil ${w.pid} ip ${w.ip}: sert kademe (${reason.tr}), ${secs} sn'de ${rec.ring.events} olay / ${mb(rec.ring.bytes)} MB${tokTr}; bağlantı kesildi`
      + ` / [limit] committee ${w.sid} profile ${w.pid} ip ${w.ip}: hard level (${reason.en}), ${rec.ring.events} events / ${mb(rec.ring.bytes)} MB in ${secs} s${tokEn}; connection closed`);
    if (w.sid !== '?' && w.pid !== '?') profileStrike(`${w.sid}|${w.pid}`, w, t);
    return t;
  }

  function strike(tk, t) {
    if (!tk) return;
    tk.strikes = tk.strikes.filter((s) => t - s < o.strikeWindowMs);
    tk.strikes.push(t);
    if (tk.strikes.length >= o.strikes && tk.blockedUntil <= t) {
      tk.blockedUntil = t + o.cooldownMs;
      writeLog(`[sınır] jeton ${tk.hash.slice(0, 8)}: ${Math.round(o.strikeWindowMs / 60000)} dakikada ${tk.strikes.length} kesme, yeni bağlantı ${Math.round(o.cooldownMs / 1000)} sn bekletiliyor`
        + ` / [limit] token ${tk.hash.slice(0, 8)}: ${tk.strikes.length} cuts in ${Math.round(o.strikeWindowMs / 60000)} minutes, new connections wait ${Math.round(o.cooldownMs / 1000)} s`);
    }
  }

  function profileStrike(key, w, t) {
    let list = profiles.get(key);
    if (!list) {
      if (profiles.size >= o.keysMax) profiles.delete(profiles.keys().next().value);
      list = [];
      profiles.set(key, list);
    }
    while (list.length && t - list[0] >= o.profileStrikeWindowMs) list.shift();
    list.push(t);
    if (list.length >= o.profileStrikes) {
      writeLog(`[sınır] komite ${w.sid} profil ${w.pid}: ${Math.round(o.profileStrikeWindowMs / 60000)} dakikada ${list.length} kesme (birden çok giriş olabilir)`
        + ` / [limit] committee ${w.sid} profile ${w.pid}: ${list.length} cuts in ${Math.round(o.profileStrikeWindowMs / 60000)} minutes (possibly several sign-ins)`);
      list.length = 0;
    }
  }

  function retryMsOf(rec) {
    const t = now();
    const lim = limitsOf(!!rec.staff);
    let ms = ringRetryMs(rec.ring, t, lim.soft, lim.softBytes, o.windowMs);
    if (rec.token) ms = Math.max(ms, ringRetryMs(rec.token.ring, t, lim.soft * o.tokenFactor, lim.softBytes * o.tokenFactor, o.windowMs));
    return Math.max(1000, Math.round(ms));
  }

  function onPacket(rec, p) {
    if (!p || typeof p !== 'object') return;
    if (rec.dead) { neutralize(p); return; }
    const t = now();
    const size = sizeOf(p.data);
    ringAdd(rec.ring, t, size);
    const tk0 = rec.token;
    if (tk0) ringAdd(tk0.ring, t, size);
    // Baglantinin ilk CONNECT'i yalniz kendi penceresiyle olculur: jeton toplami kesilmis baglantilarin payini da tasir
    // (S-3) ve yeni sekmenin ya da yeniden baglanmanin ilk paketi ona takilmamali (S-1). Sonraki paketler toplamda.
    const isConnect = p.type === 'message' && typeof p.data === 'string' && p.data.charCodeAt(0) === 48;
    const firstConnect = isConnect && !rec.connectSeen && CONNECT_RE.test(p.data);
    if (isConnect) rec.connectSeen = true;
    const tk = firstConnect ? null : tk0;
    const f = o.tokenFactor;
    let lim = limitsOf(false);
    // tembel rol bakisi: delege esigi asildiysa (baglanti ya da jeton toplami)
    if (over(rec.ring, lim.soft, lim.softBytes) || (tk && over(tk.ring, lim.soft, lim.softBytes, f))) {
      if (staffOf(rec, t)) lim = limitsOf(true);
    }
    if (over(rec.ring, lim.hard, lim.hardBytes)) {
      neutralize(p);
      cut(rec, rec.ring.bytes > lim.hardBytes ? { tr: 'bayt', en: 'bytes' } : { tr: 'olay', en: 'events' });
      strike(tk0, t);
      return;
    }
    if (tk && over(tk.ring, lim.hard, lim.hardBytes, f)) {
      // jeton toplami: o jetonun butun baglantilari kesilir, tek vurus sayilir
      neutralize(p);
      stats.tokenHard++;
      for (const other of [...tk.conns]) {
        const r = recs.get(other);
        if (r && !r.dead) cut(r, { tr: 'jeton toplamı', en: 'token total' });
      }
      strike(tk, t);
      return;
    }
    const soft = over(rec.ring, lim.soft, lim.softBytes) || (tk && over(tk.ring, lim.soft, lim.softBytes, f));
    if (!soft) return;
    if (p.type !== 'message') return; // ping / pong / noop sayildi; buyuk govdeli olani bayt esigi keser
    const m = typeof p.data === 'string' ? EVENT_RE.exec(p.data) : null;
    if (!m) {
      // ikili paket, baska ad alani ya da CONNECT: mesru istemci yumusak kademede bunlari gondermez
      neutralize(p);
      cut(rec, { tr: 'yumuşak kademede ayrıştırılamayan paket', en: 'unparsable packet at soft level' });
      strike(tk0, t);
      return;
    }
    p.data = `2${m[1]}["zm:limit"]`;
    stats.soft++;
    if (t - rec.noticeAt >= o.windowMs) {
      rec.noticeAt = t;
      notify(rec, 'soft');
    }
    if (!rec.softLogged) {
      rec.softLogged = true;
      const w = who(rec);
      writeLog(`[sınır] komite ${w.sid} profil ${w.pid} ip ${w.ip}: yumuşak kademe, ${secs} sn'de ${rec.ring.events} olay / ${mb(rec.ring.bytes)} MB; fazlası işlenmedi`
        + ` / [limit] committee ${w.sid} profile ${w.pid} ip ${w.ip}: soft level, ${rec.ring.events} events / ${mb(rec.ring.bytes)} MB in ${secs} s; extra packets not processed`);
    }
  }

  // Duzeltme S-2: polling'de tek POST govdesi \x1e ile ayrilmis cok sayida engine paketi tasiyabilir; engine.io govdeyi
  // tek seferde boler ve her parca icin paket kurar ('packet' olayi bundan sonra gelir). Bu yuzden govdedeki paket sayisi
  // cozulmeden once sayilir: baglantinin penceresiyle birlikte sert olay esigini (rolune gore) asan govde hic cozulmez
  // ve baglanti kesilir. Belgelenmemis kanca (engine.io 6.6 build/transports/polling.js onDataRequest -> this.onData);
  // sabitleme testi test/v18-olay-siniri-sunucu.test.js icinde.
  // Kesilen baglantinin govdesi hic cozulmez (duzeltme V-1): bekleyen GET yoksa engine.io kapanisi closeTimeout (30 sn)
  // boyunca erteler ve ayni sid'e gelen POST'lar buraya ulasmaya devam eder. Istemcinin kapanis paketi de boylece
  // islenmez; baglanti yazma tamponu bosalmissa sonraki GET'te, degilse ondan sonraki GET'te ya da closeTimeout sonunda
  // kapanir. Bu arada gelen govdeler de cozulmez.
  function guardPollingBody(rec) {
    const tr = rec.conn.transport;
    if (!tr || tr.name !== 'polling' || typeof tr.onData !== 'function') return;
    const orig = tr.onData;
    tr.onData = function guardedOnData(data) {
      if (rec.dead || (typeof data === 'string' && bodyTooMany(rec, data))) return;
      return orig.call(this, data);
    };
  }
  function bodyTooMany(rec, data) {
    const t = now();
    ringAdvance(rec.ring, t);
    let cap = o.hard - rec.ring.events;
    let n = countPackets(data, Math.max(0, cap));
    if (n <= cap) return false;
    if (staffOf(rec, t)) {
      cap = o.adminHard - rec.ring.events;
      n = countPackets(data, Math.max(0, cap));
      if (n <= cap) return false;
    }
    ringAdd(rec.ring, t, data.length, n);
    if (rec.token) ringAdd(rec.token.ring, t, data.length, n);
    cut(rec, { tr: 'yoklama gövdesinde çok paket', en: 'too many packets in one polling body' });
    strike(rec.token, t);
    return true;
  }

  function attach(conn) {
    if (!conn || typeof conn.on !== 'function' || recs.has(conn)) return null;
    let rawToken = '';
    try {
      const q = new URL((conn.request && conn.request.url) || '/', 'http://x').searchParams;
      rawToken = q.get('zt') || '';
    } catch { rawToken = ''; }
    const valid = typeof rawToken === 'string' && rawToken.length >= 20 && rawToken.length <= 200;
    const rec = {
      conn, ring: makeRing(o.buckets, o.windowMs), token: null, rawToken: valid ? rawToken : '',
      sessionId: '', profileId: '', socket: null, staff: false, roleAt: undefined,
      noticeAt: -Infinity, softLogged: false, dead: false, connectSeen: false,
    };
    if (valid) {
      rec.token = tokenRec(hashToken(rawToken));
      rec.token.conns.add(conn);
    }
    recs.set(conn, rec);
    stats.attached++;
    guardPollingBody(rec);
    conn.on('packet', (p) => onPacket(rec, p));
    conn.once('close', () => {
      recs.delete(conn);
      if (rec.token) rec.token.conns.delete(conn);
    });
    return rec;
  }

  function bind(conn, { socket = null, sessionId = '', profileId = '' } = {}) {
    const rec = recs.get(conn);
    if (!rec) return null;
    rec.socket = socket;
    rec.sessionId = sessionId || '';
    rec.profileId = profileId || '';
    rec.roleAt = undefined;
    return rec;
  }

  function rejection(conn) {
    const rec = recs.get(conn);
    const [error, errorEn] = LIMIT_TEXTS.rateLimited;
    return { ok: false, code: 'rateLimited', error, errorEn, retryMs: rec ? retryMsOf(rec) : 1000 };
  }

  function isBlocked(hash) {
    if (!hash) return false;
    const tk = tokens.get(hash);
    if (!tk || !(tk.blockedUntil > now())) return false;
    stats.blockedHandshakes++;
    return true;
  }

  function counts() {
    return { connections: recs.size, tokens: tokens.size, profiles: profiles.size, ...stats };
  }

  return { attach, bind, rejection, isBlocked, counts, options: o, _recOf: (conn) => recs.get(conn) || null };
}
