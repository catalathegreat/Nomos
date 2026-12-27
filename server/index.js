// Nomos sunucusu: Express 4 + Socket.io 4. Calistir: npm start (PORT, HOST, NOMOS_DATA_DIR ortam degiskenleri;
// butun liste README "Ortam degiskenleri" tablosunda)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { APP_NAME } from '../shared/schema.js';
import { createDb, idleUnloadMinFromEnv, IDLE_UNLOAD_MIN_MIN, IDLE_UNLOAD_MIN_MAX } from './db.js';
import { prepareDataHome, folderProblem } from './data-home.js';
import { createBackups, BACKUP_INTERVAL_MS } from './backup.js';
import { createLocalBackup, resolveLocalBackup, folderLine, FINAL_TIMEOUT_MS } from './local-backup.js';
import { acquireDataLock } from './lock.js';
import { portTakenBy } from './own-port.js';
import { createRoutes, lanAddresses, lanUrls, noLanFromEnv, isSampleSetupKey, SETUP_KEY_MIN_LENGTH, FORWARD_HEADERS, LOGIN_OK_PER_MINUTE } from './routes.js';
import { gzipStatic } from './static-gzip.js';
import { createStamp, fileMark } from './static-stamp.js';
import { attachRealtime, socketAllowRequest, socketCapsFromEnv } from './realtime.js';
import { wireFrames, wireParser } from './state-wire.js';
import { resolveEventLimits, eventLimitScaleFromEnv, EVENT_LIMIT_SCALE_MAX } from './event-limit.js';
import { createMyMaps } from './mymaps.js';
import { loadCountryNames } from './country-names.js';
import { MEDIA_SWEEP_MS } from './media.js';
import { bulletinMediaIds } from '../shared/bulletins.js';
import { preparedMediaIds } from '../shared/prepared.js';
import { monoNow } from './clock.js';

const ROOT =path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NM = path.join(ROOT, 'node_modules');

// Yerel ag adresleri routes.js'te (/api/info de kullanir); eski ice aktaranlar icin buradan da verilir
export { lanAddresses };

// Yapi kimligi (gece denetimi 12): paket surumu + kod ozeti. Istemci ilk gordugunu saklar, yeniden baglaninca farkli
// gorurse "guncellendi, sayfayi yenileyin" bandi gosterir (gece sozlesmesi: /api/info ve state).
// Gece dogrulamasi D-8 ve tarayici tasarim notu: eskiden ikinci kisim acilis zamaniydi; sunucunun ne zaman yeniden
// basladigini kimlik dogrulamasiz soyluyordu ve kod degismeden yapilan her yeniden baslatmada butun delegelere bant
// cikiyordu. Simdi public/, shared/, server/ ve paket dosyalarinin icerik ozeti: yalniz kod degisince degisir.
function packageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : '0';
  } catch { return '0'; }
}
// SPEC-v44 3.4: damgali adresten gonderilen kutuphaneler de ozete girer
const LEAFLET = path.join(NM, 'leaflet', 'dist');
const GEOMAN = path.join(NM, '@geoman-io', 'leaflet-geoman-free', 'dist');
const TURF = path.join(NM, '@turf', 'turf', 'turf.min.js');
const BUILD_HASH_PARTS = ['public', 'shared', 'server', 'package.json', 'package-lock.json', ...[LEAFLET, GEOMAN, TURF].map((p) => path.relative(ROOT, p).replace(/\\/g, '/'))];
const buildFiles = new Map(); // tam yol -> fileMark: ozet cikarilirken okunan dosyalar
function codeDigest() {
  const h = crypto.createHash('sha256');
  const walk = (rel) => {
    const abs = path.join(ROOT, rel);
    let st;
    try { st = fs.statSync(abs); } catch { return; }
    if (st.isDirectory()) {
      let names = [];
      try { names = fs.readdirSync(abs).sort(); } catch { return; }
      for (const n of names) walk(`${rel}/${n}`);
    } else if (st.isFile()) {
      h.update(`${rel}|${st.size}|`);
      buildFiles.set(path.resolve(abs), fileMark(st));
      try { h.update(fs.readFileSync(abs)); } catch { /* okunamayan dosya yalniz adi ve boyuyla sayilir */ }
    }
  };
  for (const p of BUILD_HASH_PARTS) walk(p);
  return h.digest('hex').slice(0, 12);
}
let cachedBuildId = '';
export function makeBuildId() {
  if (!cachedBuildId) cachedBuildId = `${packageVersion()}-${codeDigest()}`;
  return cachedBuildId;
}

// Icerik guvenlik politikasi (gece denetimi 16 / yayin D-2): NOMOS_CSP=1 iken (Docker imajinda acik). Harita dosemeleri
// public/js/map.js'teki uc kaynaktan (Esri, OSM, OpenTopoMap), My Maps ikonlari sunucunun /mymaps vekilinden gelir;
// countries.js Blob iscisi kullanir (worker-src blob:); Leaflet satir ici stil kullandigi icin style-src 'unsafe-inline'.
// Gece dogrulamasi D-7: oge gorselleri (imageUrl, sema yalniz http/https kabul eder) kullanicinin verdigi herhangi bir
// adresten <img> ile yuklenir (inspector "Gorseli yukle" onayindan sonra); bu yuzden img-src butun https: kaynaklari
// (doseme sunuculari da bunun icinde). Yalniz goruntu gevser: betik, baglanti ve cerceve yine ayni koken.
// http:// gorsel adresi HTTPS yayinda zaten karisik icerik olarak engellenir; izin verilmez.
export const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "font-src 'self' data:",
  "object-src 'none'",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

// SPEC-v13 G-5: Strict-Transport-Security yalniz X-Forwarded-Proto: https tasiyan istegin yanitina (tunel ya da ters
// vekil HTTPS'i onde sonlandirir). Ilk deger sayilir (vekil zinciri "https, http" yazabilir).
export const HSTS_VALUE = 'max-age=15552000';
export function forwardedHttps(req) {
  const v = req && req.headers ? req.headers['x-forwarded-proto'] : undefined;
  const first = String(Array.isArray(v) ? v[0] : (v ?? '')).split(',')[0].trim().toLowerCase();
  return first === 'https';
}

// Soket el sikisma isteginin ziyaretci IP'si (SPEC-v13 G-1, IP basina soket tavani): Express'in req.ip kurali, yani
// TRUST_PROXY ayari aynen gecerli (tunel arkasinda X-Forwarded-For). Kurulamazsa baglantinin adresi.
export function requestIp(app, req) {
  const remote = (req && req.socket && req.socket.remoteAddress) || '';
  try {
    const r = Object.create(app.request, {
      app: { value: app },
      headers: { value: (req && req.headers) || {} },
      socket: { value: req.socket },
      connection: { value: req.socket },
    });
    return r.ip || remote;
  } catch {
    return remote;
  }
}

const envOn = (v) => /^(1|true|yes|evet|on)$/i.test(String(v ?? '').trim());
const envOff = (v) => /^(0|false|no|hayir|off)$/i.test(String(v ?? '').trim());
const isProduction = (env = process.env) => String(env.NODE_ENV || '').trim() === 'production';

// Soket el sikismasi jetonu acik mi? NOMOS_SOCKET_AUTH=0 yalniz gelistirme icin; NODE_ENV=production iken yok sayilir
// (gece dogrulamasi D-5)
export function socketAuthFromEnv(env = process.env) {
  return !(envOff(env.NOMOS_SOCKET_AUTH) && !isProduction(env));
}

// Soket paket tavani (ogle turu, sunucu denetimi D-4). Paket rol ve yetki denetiminden once ayristirilir; tavan en
// buyuk mesru op'a gore secilir. Olcum (docs/build/ogle-sunucu.md): en buyugu KML/GeoJSON ice aktarmasi (bulk:import);
// istemci (public/js/io/kml.js MAX_BYTES) JSON'un UTF-8 bayt boyu 20 MiB'a kadar olani gonderir (ogle birlesmesinde
// karakterden bayta gecti; once Turkce metinli icerik 41,9 MB pakete cikabiliyordu), paket en cok 20,97 MB. Sonra 200.000 noktali tek oge (7,8 MB) ve 200 adimli toprak islemi (en cok 5,4 MB). Bu yuzden varsayilan
// 25 MB kalir; daha kucuk deger buyuk ice aktarmayi keser (acilis uyarisi). NOMOS_SOCKET_MAX_MB ile degisir.
export const SOCKET_MAX_MB_DEFAULT = 25;
export const SOCKET_MAX_MB_MIN = 1;
export const SOCKET_MAX_MB_MAX = 200;
// Istemcinin ice aktarma siniri (public/js/io/kml.js MAX_BYTES, UTF-8 bayt) ve paket zarfi icin pay
export const CLIENT_IMPORT_MAX_CHARS = 20 * 1024 * 1024;
export const SOCKET_ENVELOPE_BYTES = 4096;
export function socketMaxBytesFromEnv(env = process.env) {
  const raw = String(env.NOMOS_SOCKET_MAX_MB ?? '').trim();
  const n = raw === '' ? NaN : Number(raw);
  const mb = Number.isFinite(n) && n > 0 ? Math.min(SOCKET_MAX_MB_MAX, Math.max(SOCKET_MAX_MB_MIN, n)) : SOCKET_MAX_MB_DEFAULT;
  return Math.round(mb * 1e6);
}

// Ornek kurulum anahtariyla sunucu acilmaz (gece dogrulamasi D-4): deploy/ornek.env'i .env diye kopyalayip anahtari
// degistirmeyi unutan kisinin anahtari depoyu okuyan herkesin bildigi metin olurdu
export class SampleSetupKeyError extends Error {
  constructor() {
    super('NOMOS_SETUP_KEY hâlâ deploy/ornek.env içindeki örnek değer. Uzun, rastgele bir anahtar yazın (ör. openssl rand -base64 24) ve sunucuyu yeniden başlatın.');
    this.messageEn = 'NOMOS_SETUP_KEY is still the sample value from deploy/ornek.env. Set a long, random key (e.g. openssl rand -base64 24) and restart the server.';
    this.code = 'NOMOS_SETUP_KEY_SAMPLE';
  }
}

// Acilis uyarilari (iki dilli): yanlis vekil ayari, kurulum anahtarsiz yayin, kapali soket jetonu (gece 2, 6, 11)
export function startupWarnings(env = process.env) {
  const out = [];
  if (String(env.TRUST_PROXY || '').trim().toLowerCase() === 'true') {
    out.push('  UYARI: TRUST_PROXY=true ile her ziyaretçi X-Forwarded-For başlığıyla IP uydurabilir; başarılı giriş sınırı, giriş kuyruğunun adrese göre adil sırası ve komite açma sınırı işe yaramaz. Vekil sayısını (ör. 1) ya da loopback yazın.');
    out.push('  WARNING: With TRUST_PROXY=true every visitor can fake their IP with an X-Forwarded-For header; the successful sign-in limit, the per-address fair order of the sign-in queue and the committee limit stop working. Set the number of proxies (e.g. 1) or loopback.');
  }
  const key = String(env.NOMOS_SETUP_KEY || '').trim();
  if (isProduction(env) && !key) {
    out.push('  UYARI: NOMOS_SETUP_KEY verilmedi; adresi bilen herkes bu sunucuda komite açabilir ve içe aktarabilir. Uzun, rastgele bir kurulum anahtarı verin.');
    out.push('  WARNING: NOMOS_SETUP_KEY is not set; anyone who knows the address can create and import committees on this server. Set a long, random setup key.');
  }
  if (key && key.length < SETUP_KEY_MIN_LENGTH && !isSampleSetupKey(key)) {
    out.push(`  UYARI: NOMOS_SETUP_KEY ${SETUP_KEY_MIN_LENGTH} karakterden kısa; tahmin edilebilir. Uzun, rastgele bir anahtar verin (ör. openssl rand -base64 24).`);
    out.push(`  WARNING: NOMOS_SETUP_KEY is shorter than ${SETUP_KEY_MIN_LENGTH} characters and can be guessed. Set a long, random key (e.g. openssl rand -base64 24).`);
  }
  if (envOff(env.NOMOS_SOCKET_AUTH)) {
    if (isProduction(env)) {
      out.push('  UYARI: NOMOS_SOCKET_AUTH=0 yayında (NODE_ENV=production) yok sayıldı; soket el sıkışması yine jeton istiyor.');
      out.push('  WARNING: NOMOS_SOCKET_AUTH=0 is ignored in production (NODE_ENV=production); the socket handshake still requires a token.');
    } else {
      out.push('  UYARI: NOMOS_SOCKET_AUTH=0: soket el sıkışmasında jeton istenmiyor. Yalnız geliştirme denemesi içindir, yayında kullanmayın.');
      out.push('  WARNING: NOMOS_SOCKET_AUTH=0: the socket handshake does not require a token. For development tests only, never in production.');
    }
  }
  // Soket tavani istemcinin izin verdigi en buyuk ice aktarmanin altindaysa (ogle turu D-4)
  const socketMax = socketMaxBytesFromEnv(env);
  if (socketMax < CLIENT_IMPORT_MAX_CHARS + SOCKET_ENVELOPE_BYTES) {
    const mb = String(Math.round(socketMax / 1e4) / 100);
    out.push(`  UYARI: NOMOS_SOCKET_MAX_MB=${mb}: 20 MB'a yakın KML/GeoJSON içe aktarmaları sunucuya ulaşmaz, bağlantı kopar. Büyük dosyaları katman katman aktarın ya da değeri yükseltin (varsayılan ${SOCKET_MAX_MB_DEFAULT}).`);
    out.push(`  WARNING: NOMOS_SOCKET_MAX_MB=${mb}: KML/GeoJSON imports close to 20 MB will not reach the server and the connection drops. Import large files layer by layer or raise the value (default ${SOCKET_MAX_MB_DEFAULT}).`);
  }
  // SPEC-v18 4: olay sikligi siniri kapali, gecersiz ya da aralik disi carpan
  const scale = eventLimitScaleFromEnv(env);
  if (scale.raw !== '') {
    if (scale.scale === 0) {
      out.push('  UYARI: NOMOS_EVENT_LIMIT_SCALE=0: bağlantı başına olay sıklığı sınırı kapalı; tek bir sekme sunucuyu herkes için yavaşlatabilir.');
      out.push('  WARNING: NOMOS_EVENT_LIMIT_SCALE=0: the per-connection event rate limit is off; a single tab can slow the server down for everyone.');
    } else if (scale.invalid) {
      out.push(`  UYARI: NOMOS_EVENT_LIMIT_SCALE=${scale.raw} geçersiz; çarpan 1 kullanılıyor. 0 (kapalı) ya da 1-${EVENT_LIMIT_SCALE_MAX} arası bir sayı yazın.`);
      out.push(`  WARNING: NOMOS_EVENT_LIMIT_SCALE=${scale.raw} is invalid; factor 1 is used. Set 0 (off) or a number from 1 to ${EVENT_LIMIT_SCALE_MAX}.`);
    } else if (scale.clamped) {
      out.push(`  UYARI: NOMOS_EVENT_LIMIT_SCALE=${scale.raw} 1-${EVENT_LIMIT_SCALE_MAX} aralığına getirildi: ${scale.scale}.`);
      out.push(`  WARNING: NOMOS_EVENT_LIMIT_SCALE=${scale.raw} was brought into the 1-${EVENT_LIMIT_SCALE_MAX} range: ${scale.scale}.`);
    }
  }
  // SPEC-v9 3: bostaki komiteyi bellekten cikarma; gecersiz ya da aralik disi deger
  const idleRaw = String(env.NOMOS_IDLE_UNLOAD_MIN ?? '').trim();
  if (idleRaw && idleRaw !== '0') {
    const used = idleUnloadMinFromEnv(env);
    if (!used) {
      out.push(`  UYARI: NOMOS_IDLE_UNLOAD_MIN=${idleRaw} geçersiz; boştaki komiteler bellekten çıkarılmıyor. 0 (kapalı) ya da ${IDLE_UNLOAD_MIN_MIN}-${IDLE_UNLOAD_MIN_MAX} dakika yazın.`);
      out.push(`  WARNING: NOMOS_IDLE_UNLOAD_MIN=${idleRaw} is invalid; idle committees are not unloaded from memory. Set 0 (off) or ${IDLE_UNLOAD_MIN_MIN}-${IDLE_UNLOAD_MIN_MAX} minutes.`);
    } else if (String(used) !== idleRaw) {
      out.push(`  UYARI: NOMOS_IDLE_UNLOAD_MIN=${idleRaw} ${IDLE_UNLOAD_MIN_MIN}-${IDLE_UNLOAD_MIN_MAX} aralığına getirildi: ${used} dakika.`);
      out.push(`  WARNING: NOMOS_IDLE_UNLOAD_MIN=${idleRaw} was brought into the ${IDLE_UNLOAD_MIN_MIN}-${IDLE_UNLOAD_MIN_MAX} range: ${used} minutes.`);
    }
  }
  return out;
}

// Vekil ayari eksik uyarisi (gece dogrulamasi D-6): TRUST_PROXY verilmemisken yonlendirme basligi tasiyan istek
// gelirse (tunel ya da ters vekil arkasinda) butun ziyaretciler vekilin tek IP'si sayilir: ayni hesapla dakikadaki
// basarili giris tavanini birlikte paylasirlar ve giris dogrulama kuyrugunda tek adres sayilirlar (uzaktaki bir selin
// payi yerel Kriz Masasinin payindan ayrilmaz). Sunucu bunu ilk istekte bir kez, iki dilli yazar. Sinirlayici
// degismez: basliga guvenmek IP uydurmaya kapi acar, karar kullanicinin TRUST_PROXY ayarinda kalir.
export const UNTRUSTED_FORWARD_WARNING = [
  `  UYARI: Yönlendirme başlığı (X-Forwarded-For vb.) taşıyan bir istek geldi ama TRUST_PROXY ayarlı değil. Sunucu bir tünel ya da ters vekil arkasındaysa bütün ziyaretçiler tek kişi sayılır: aynı hesapla dakikada en çok ${LOGIN_OK_PER_MINUTE} başarılı giriş sınırını birlikte paylaşır ve giriş kuyruğunda tek adres sayılırlar. Tünel ya da aynı makinedeki vekil için TRUST_PROXY=loopback, Docker ya da barındırma servisi için TRUST_PROXY=1 yazıp sunucuyu yeniden başlatın.`,
  `  WARNING: A request with a forwarding header (X-Forwarded-For etc.) arrived but TRUST_PROXY is not set. If the server is behind a tunnel or reverse proxy, every visitor counts as one: they share the limit of ${LOGIN_OK_PER_MINUTE} successful sign-ins per minute with the same account and count as a single address in the sign-in queue. Set TRUST_PROXY=loopback for a tunnel or a proxy on the same machine, or TRUST_PROXY=1 for Docker or a hosting service, and restart the server.`,
];
export function untrustedForwardWatcher(log = console.warn) {
  let warned = false;
  return (req) => {
    if (warned) return false;
    const headers = (req && req.headers) || {};
    if (!FORWARD_HEADERS.some((k) => headers[k] !== undefined)) return false;
    warned = true;
    for (const line of UNTRUSTED_FORWARD_WARNING) log(line);
    return true;
  };
}

// Savas motoru ve arazi modulu yalniz catisma simule edilince gerekir: sunucu acilisini bekletmez, yuklenemezse
// haritanin geri kalani calisir ve catisma iki dilli hatayla reddedilir. Basarisiz yukleme onbellege alinmaz.
function lazyWar(dataDir, fetchImpl, cacheMaxBytes) {
  let loading = null;
  return () => {
    if (!loading) {
      loading = Promise.all([import('../shared/combat.js'), import('./terrain.js')]).then(([combat, terrainModule]) => {
        const terrain = terrainModule.createTerrain({ dataDir, fetchImpl, cacheMaxBytes });
        // pathWater: temasa ilerleme yol denetimi (SPEC-v11 karar 3; server/war-runner.js checkAdvancePaths)
        // landRoute: denizin cevresinden dolasan yol (SPEC-v12 3.2)
        return {
          simulateBattle: combat.simulateBattle, pairTerrain: terrain.pairTerrain, pathWater: terrain.pathWater,
          landRoute: terrain.landRoute, farPair: terrain.farPair, pointTerrain: terrain.pointTerrain, // SPEC-v25 6.2
          pairMany: terrain.pairMany, // SPEC-v26 4.3: buyuk catismanin yakin ciftleri iscilerde
        };
      });
      loading.catch(() => { loading = null; });
    }
    return loading;
  };
}

export async function startServer({
  port = process.env.PORT ?? 3000,
  host = process.env.HOST || '0.0.0.0',
  dataDir = process.env.NOMOS_DATA_DIR || undefined,
  quiet = false,
  ownPort = false, // dinlemeden sonra portu yerel adreslerde baska bir programin tutmadigi denetlenir; tutuyorsa EADDRINUSE (server/own-port.js)
  warmMs = 1000, // en son komitenin haritasi baglanti kabul edilmeden once en cok bu kadar hazirlanir; kalani acildiktan sonra (SPEC-v48 D)
  lockHeartbeatMs, // kilit yoklama araligi (varsayilan 60 sn; testler kisaltir)
  fetchImpl, // My Maps ikon vekili ve arazi dosemeleri icin (testler sahte fetch verir)
  war, // savas motoru ve arazi: { simulateBattle, pairTerrain } (testler sahtesini verir; yoksa ilk catismada yuklenir)
  backupIntervalMs, // otomatik yedek araligi (varsayilan 10 dk; 0 = zamanlayici yok, testler runOnce cagirir)
  limits, // REST sinirlari: { loginOkPerMinute, verifyParallel, verifyQueuePerKey, verifyQueueTotal, loginWarnAttempts, createPerHour, maxSessions, bodyBytes, importBytes, importParallel, minFreeBytes, maxStored, exportParallel; SPEC-v17: roundReadBytes, roundReadParallel, roundReadPerMin, chronicleParallel, chroniclePerHour, chronicleMaxMs, chronicleImageBytes, chronicleMediaBytes } (routes.js; testler kucultur)
  setupKey, // kurulum anahtari (verilmezse her istekte NOMOS_SETUP_KEY okunur; testler dogrudan verir)
  setupKeyLocal, // kurulum anahtarinin yerel muafiyeti (verilmezse her istekte NODE_ENV ve NOMOS_SETUP_KEY_LOCAL okunur)
  csp = envOn(process.env.NOMOS_CSP), // icerik guvenlik politikasi basligi
  socketAuth = socketAuthFromEnv(), // soket el sikismasinda sorgu jetonu (false yalniz gelistirme)
  socketMaxBytes = socketMaxBytesFromEnv(), // soket paket tavani (bayt; NOMOS_SOCKET_MAX_MB)
  socketConnect, // jeton basina el sikisma siniri { max, windowMs } (realtime.js; testler kucultur)
  terrainCacheBytes, // arazi onbellegi tavani (bayt; verilmezse NOMOS_TERRAIN_CACHE_MB, terrain.js)
  idleUnloadMin = idleUnloadMinFromEnv(), // SPEC-v9 3: bostaki komite kac dakika sonra bellekten cikar (0 kapali)
  idleSweepMs, // bos komite taramasi araligi (varsayilan 60 sn; 0 = zamanlayici yok, testler db.unloadIdle cagirir)
  mediaSweepMs = MEDIA_SWEEP_MS, // bagsiz bulten gorseli supurmesi (SPEC-v11; 0 = zamanlayici yok, testler sweepMedia cagirir)
  buildId = makeBuildId(),
  socketCaps = socketCapsFromEnv(), // SPEC-v13 G-1: eszamanli soket tavani { perToken, perProfile, perIp }
  dbOptions = null, // yalniz testler: createDb'nin ek ayarlari (faults, retryDelaysMs, saveDelayMs; SPEC-v13 I-1/I-2)
  // SPEC-v18 4: baglanti basina olay sikligi siniri. Verilmezse NOMOS_EVENT_LIMIT_SCALE (0 kapali); false kapali; nesne
  // esikleri dogrudan verir (event-limit.js EVENT_LIMIT_DEFAULTS anahtarlari; testler kucultur, ortam okunmaz)
  eventLimits,
  // Giris uyari satiri (routes.js LOGIN_WARN_*): verilmezse console.warn; testler toplar
  loginLog,
  // SPEC-v23: bu bilgisayardaki ikinci yedek. Verilmezse ortam karar verir (local-backup.js resolveLocalBackup): veri
  // klasoru elle verilmisse kapali. { defaultHome: true }: dataDir varsayilan yerden hesaplandi (baslatici). false: kapali.
  // Testler: { dir, tickMs, intervalMs, run, options }
  localBackup,
} = {}) {
  // Ornek kurulum anahtariyla acilmaz (veri klasoru kilitlenmeden once)
  if (isSampleSetupKey(setupKey !== undefined ? setupKey : process.env.NOMOS_SETUP_KEY)) throw new SampleSetupKeyError();
  // Veri klasoru verilmemisse yerel (OneDrive disi) varsayilan; eski proje data/ klasoru bir kez kopyalanir (data-home.js)
  let root;
  if (dataDir) root = path.resolve(dataDir);
  else {
    const home = prepareDataHome();
    root = home.dir;
    if (!quiet) for (const line of home.notes) console.log(line);
  }
  // Ayni veri klasorunu iki sunucu acamaz (SPEC-v3 5); kilit tutulamazsa DataDirLockedError (code NOMOS_LOCKED)
  const lock = acquireDataLock(root, lockHeartbeatMs > 0 ? { heartbeatMs: lockHeartbeatMs } : {});
  let db;
  let count;
  let mymaps;
  let backups;
  let secondCopy;
  try {
    // Kilit baska bir sunucuya gecerse (S son tur) oturum dosyalari ve yedekler artik yazilmaz
    db = createDb(root, { ...(dbOptions && typeof dbOptions === 'object' ? dbOptions : {}), canWrite: lock.check, idleUnloadMin });
    count = db.load();
    // Gunluk basliginda ulke adi (son-kabul D-1): yalniz kod -> ad haritasi
    loadCountryNames();
    // db.dir = <dataDir>/sessions; ikon onbellegi <dataDir>/icon-cache; yedekler <dataDir>/backups
    mymaps = createMyMaps({ dataDir: root, fetchImpl });
    backups = createBackups({ dataDir: root, db, intervalMs: backupIntervalMs, canWrite: lock.check });
    const lb = localBackup && typeof localBackup === 'object' ? localBackup : {};
    const policy = localBackup === false ? { enabled: false, reason: 'off', notes: [] } : resolveLocalBackup({
      dataDir: root, explicitData: !!dataDir && lb.defaultHome !== true,
      env: lb.dir ? { ...process.env, NOMOS_BACKUP_DIR: lb.dir } : process.env,
    });
    secondCopy = createLocalBackup({
      dataDir: root, policy, db, canWrite: lock.check, ...(lb.run ? { run: lb.run } : {}), ...(lb.options ? { options: lb.options } : {}),
      ...(lb.tickMs !== undefined ? { tickMs: lb.tickMs } : {}), ...(lb.intervalMs !== undefined ? { intervalMs: lb.intervalMs } : {}),
    });
    db.onBeforeMove(() => secondCopy.beforeMove());
  } catch (e) {
    lock.release();
    throw e;
  }

  const app = express();
  app.disable('x-powered-by');
  // Barindirma servisi ya da tunel arkasinda gercek ziyaretci IP'si icin TRUST_PROXY ayarlanir
  // (ornek: 1 = tek vekil, loopback = cloudflared). Ayarlanmazsa butun istekler vekilin IP'sinden gelmis sayilir:
  // ayni hesapla dakikadaki basarili giris tavani paylasilir ve giris kuyrugu herkesi tek adres sayar.
  const trustProxy = process.env.TRUST_PROXY;
  const proxySetting = !trustProxy || trustProxy === 'false' ? false : trustProxy === 'true' ? true
    : /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy;
  app.set('trust proxy', proxySetting);
  if (proxySetting === false && !quiet) {
    const watch = untrustedForwardWatcher();
    app.use((req, res, next) => { watch(req); next(); });
  }
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'SAMEORIGIN');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (csp) res.set('Content-Security-Policy', CSP_POLICY);
    // SPEC-v13 G-5: HSTS yalniz HTTPS'i onde sonlandiran vekilden (tunel) gelen istege; yerel ag adresinde (HTTP) anlamsiz
    if (forwardedHttps(req)) res.set('Strict-Transport-Security', HSTS_VALUE);
    next();
  });

  const server = http.createServer(app);
  // SPEC-v40 1.1 (GHSA-v775-f652-7rv6): yukseltme (Upgrade) istegi gonderip baglantiyi koparan istemcinin soket hatasi
  // yakalanmazsa surec duser. Kutuphane surumunden bagimsiz sigorta; engine.io'dan once takilir
  server.on('upgrade', (req, socket) => { socket.on('error', () => {}); });
  // allowRequest: jetonsuz istek engine.io baglantisi acamaz (gece denetimi 6); ayni jetonla dakikada en fazla 30
  // el sikisma (ogle turu D-4). maxHttpBufferSize: yukaridaki olcum notu (socketMaxBytesFromEnv).
  // SPEC-v18 4: tekrar bekletmesindeki jetonun el sikismasi da reddedilir (sinirlayici attachRealtime'da kurulur)
  let eventLimiter = null;
  const io = new Server(server, {
    maxHttpBufferSize: socketMaxBytes,
    serveClient: true,
    parser: wireParser,
    allowRequest: socketAllowRequest(db, {
      enabled: socketAuth !== false, ...(socketConnect || {}), blocked: (key) => !!eventLimiter && eventLimiter.isBlocked(key),
    }),
  });
  wireFrames(io.engine);
  const realtime = attachRealtime(io, {
    db, backups, war: war || lazyWar(root, fetchImpl, terrainCacheBytes), buildId,
    caps: socketCaps, clientIp: (req) => requestIp(app, req),
    eventLimits: resolveEventLimits(eventLimits, { socketMaxBytes }),
  });
  eventLimiter = realtime.eventLimiter || null;
  // Kilit kaybedilince bagli Kriz Masasina iki dilli uyari (session.lockLost)
  lock.onLost((lost) => realtime.notifyLockLost(lost));

  secondCopy.onFailure((notice) => realtime.notifyLocalBackup(notice));

  const apiRouter = createRoutes({ db, realtime, mymaps, bindHost: host, limits, setupKey, setupKeyLocal, lock, buildId, loginLog, localBackup: secondCopy });
  app.use('/api', apiRouter);
  // My Maps ikon vekili: statik /data'dan once
  app.use('/mymaps', mymaps.router());

  // Metin dosyalari once gzip ile denenir (static-gzip.js), olmazsa express.static. Surum damgali adres: static-stamp.js
  makeBuildId(); // buildId disaridan verildiyse de dosya listesi dolsun
  const stamp = createStamp({ buildId, files: buildFiles, indexFile: path.join(ROOT, 'public', 'index.html'), csp: csp ? CSP_POLICY : '' });
  app.use(stamp.rewrite);
  app.use(stamp.indexPage);
  const { cacheHeader, setHeaders } = stamp;
  const stat = (dir, shrink = false) => [gzipStatic(dir, { shrink, cacheHeader }), express.static(dir, { fallthrough: true, index: false, setHeaders })];
  app.use('/shared', stat(path.join(ROOT, 'shared'), true));
  app.use('/vendor/leaflet', stat(LEAFLET));
  app.use('/vendor/geoman', stat(GEOMAN));
  app.use('/vendor/turf', stat(path.dirname(TURF)));
  app.use('/', stat(path.join(ROOT, 'public'), true));
  app.use('/docs', stat(path.join(ROOT, 'docs'), false));
  app.use((req, res) => { res.status(404).set('Cache-Control', 'no-store').type('text/plain; charset=utf-8').send('Bulunamadı / Not found'); });
  // Son hata yakalayici (gece denetimi 10): Express'in varsayilan sayfasi yigin izi ve dosya yolu gosteriyordu, tek
  // dilliydi. 4xx (bozuk yuzde kodlamasi URIError dahil) iki dilli "Gecersiz istek", digerleri "Sunucu hatasi";
  // yigin izi yalniz konsolda.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) { res.destroy(); return; }
    let status = Number(err && (err.status || err.statusCode)) || 500;
    if (err instanceof URIError) status = 400;
    if (status < 400 || status > 599) status = 500;
    if (status >= 500) console.error('[http] beklenmeyen hata:', err);
    res.status(status).type('text/plain; charset=utf-8')
      .send(status < 500 ? 'Geçersiz istek / Bad request' : 'Sunucu hatası / Server error');
  });

  await realtime.warmBeforeOpen(warmMs);
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(Number(port), host, () => { server.off('error', reject); resolve(); });
    });
    const other = ownPort ? await portTakenBy(server) : null;
    if (other) throw Object.assign(new Error(`port ${port} başka bir programda / held by another program (${other})`), { code: 'EADDRINUSE', port: Number(port) });
  } catch (e) {
    lock.release();
    await new Promise((resolve) => { io.close(() => resolve()); });
    throw e;
  }
  const actualPort = server.address().port;
  lock.setPort(actualPort, String(host));
  backups.start();
  secondCopy.start();
  const stopWarming = realtime.warmNewest();
  // SPEC-v9 3: bostaki komite bellekten cikmadan once degistiyse yedegi alinir (periyodik yedek onu artik gormez)
  db.startIdleUnload({ beforeUnload: (s) => backups.backupSession(s), ...(idleSweepMs !== undefined ? { intervalMs: idleSweepMs } : {}) });

  // SPEC-v11 karar 11: yuklenip yayinlanmayan (vazgecilen, sekmesi kapanan) bulten gorselleri 24 saat sonra silinir.
  // Yalniz bellekteki komiteler taranir; bagli kimlikler klasor okunduktan SONRA sorulur ve komite o arada bellekten
  // ciktiysa hicbir sey silinmez (bir sonraki turda bakilir). Doner: silinen gorsel sayisi
  let mediaSweeping = null;
  async function sweepMedia(opts) {
    if (mediaSweeping) return mediaSweeping;
    mediaSweeping = (async () => {
      let n = 0;
      for (const s of [...db.all()]) {
        const keep = () => {
          const cur = db.isLoaded(s.id) ? db.get(s.id) : null;
          if (!cur) return null;
          // SPEC-v16 6: hazir guncellemeye eklenmis (henuz yayinlanmamis) gorsel de korunur
          return new Set([...(Array.isArray(cur.bulletins) ? cur.bulletins : []).flatMap(bulletinMediaIds), ...preparedMediaIds(cur)]);
        };
        try {
          n += (await db.media.sweep(s.id, keep, opts)).length;
        } catch (e) {
          console.error(`[gorsel] ${s.id}: süpürme düştü / sweep failed: ${e.message}`);
        }
      }
      return n;
    })();
    try { return await mediaSweeping; } finally { mediaSweeping = null; }
  }
  let mediaTimer = null;
  let mediaFirst = null;
  if (mediaSweepMs > 0) {
    mediaFirst = setTimeout(() => { sweepMedia().catch(() => {}); }, Math.min(mediaSweepMs, 60 * 1000));
    mediaTimer = setInterval(() => { sweepMedia().catch(() => {}); }, mediaSweepMs);
    if (typeof mediaFirst.unref === 'function') mediaFirst.unref();
    if (typeof mediaTimer.unref === 'function') mediaTimer.unref();
  }

  if (!quiet) {
    console.log('');
    console.log(`  ${APP_NAME} çalışıyor / is running  (${count} oturum yüklendi / sessions loaded, veri / data: ${db.dir})`);
    for (const l of startupLines({ host, port: actualPort, backupIntervalMs, idleUnloadMin: db.idleUnloadMin })) console.log(l);
    await Promise.race([secondCopy.ready, new Promise((r) => { setTimeout(r, 2000).unref(); })]);
    console.log(folderLine(secondCopy));
    for (const [tr, en] of secondCopy.notes) console.warn(`  ${tr}\n  ${en}`);
    const warnings = startupWarnings();
    if (warnings.length) console.log('');
    for (const l of warnings) console.warn(l);
    console.log('');
    // SPEC-v11 (GR-11): bulten gorsellerinin diskte tuttugu yer, yalniz gorsel varsa (arsiv ve cop ayri klasorlerde)
    db.media.totals().then((u) => {
      if (!u.files) return;
      const mb = Math.max(1, Math.round(u.bytes / (1024 * 1024)));
      console.log(`  Bülten görselleri: ${u.files} görsel, ${mb} MB (veri klasöründe media/). / Bulletin images: ${u.files} images, ${mb} MB (media/ in the data folder).`);
    }).catch(() => {});
  }

  // Doner: { unsaved } (diske yazilamadan kalan komite sayisi; SPEC-v13 I-2/I-7). Ikinci cagri ilkini bekler.
  let closing = null;
  async function close() {
    if (!closing) closing = closeNow();
    return closing;
  }
  async function closeNow() {
    let unsaved = 0;
    const startedAt = monoNow();
    try {
      stopWarming();
      clearTimeout(mediaFirst);
      clearInterval(mediaTimer);
      if (mediaSweeping) await mediaSweeping.catch(() => {});
      // Bos komite taramasi durur; suren cikarma bitene kadar beklenir (SPEC-v9 3)
      await db.stopIdleUnload();
      // Suren catisma iscisi kapanisi bekletmesin (SPEC-v7 4)
      realtime.closeWar();
      await new Promise((resolve) => io.close(() => resolve()));
      // SPEC-v13 I-2: dusen disk kapanisi SHUTDOWN_TIMEOUT_MS'nin otesine tasimasin; dusen yazim kapanista bir kez denenir
      unsaved = (await db.flush({ final: true, timeoutMs: FLUSH_TIMEOUT_MS })) || 0;
      await backups.stop();
      // Kapanista son durumun yedegi (degisiklik varsa)
      await backups.runOnce();
      // SPEC-v23: son hal bu bilgisayardaki ikinci yedege; kilit hala bizde. Toplam kapanis SHUTDOWN_TIMEOUT_MS'yi asmaz:
      // kayit yavas bittiyse kalan sure kadar (en fazla FINAL_TIMEOUT_MS)
      await secondCopy.final(Math.min(FINAL_TIMEOUT_MS, SHUTDOWN_TIMEOUT_MS - 1500 - (monoNow() - startedAt)));
    } finally {
      lock.release();
    }
    return { unsaved };
  }

  return {
    app, server, io, db, realtime, mymaps, backups, localBackup: secondCopy, lock, port: actualPort, buildId, sweepMedia, close, eventLimiter,
    loginQueue: apiRouter.loginQueue,
  };
}

// Acilis mesajinin adres ve yedek satirlari. Wi-Fi adresleri /api/info ile ayni kuraldan (lanUrls): sunucu yalniz
// bu bilgisayarda (HOST=127.0.0.1) dinliyorsa Wi-Fi adresi onerilmez (genel denetim, deneyim D-2).
export function startupLines({ host, port, backupIntervalMs, idleUnloadMin = 0 } = {}) {
  const out = [];
  const every = backupIntervalMs === undefined || backupIntervalMs === null ? BACKUP_INTERVAL_MS : backupIntervalMs;
  if (every > 0) {
    const min = Math.max(1, Math.round(every / 60000));
    out.push(`  Her değişiklik anında diske yazılır; ${min} dakikada bir otomatik yedek alınır. / Every change is saved to disk at once; an automatic backup is taken every ${min} minutes.`);
  } else {
    out.push('  Her değişiklik anında diske yazılır; otomatik yedek kapanışta alınır. / Every change is saved to disk at once; an automatic backup is taken on shutdown.');
  }
  // SPEC-v9 3: yalniz acikken (kapaliyken acilis metni bugunku gibi)
  if (idleUnloadMin > 0) {
    out.push(`  ${idleUnloadMin} dakikadır kimsenin kullanmadığı komite bellekten çıkarılır, ilk erişimde diskten geri yüklenir. / A committee nobody has used for ${idleUnloadMin} minutes is unloaded from memory and reloaded from disk on first access.`);
  }
  out.push(`  Bu bilgisayar / This computer:   http://localhost:${port}`);
  // Yayin kurulumunda (NOMOS_NO_LAN=1) yerel ag adresi yazilmaz: Docker'in ic adresi ya da sunucunun genel IP'si olur
  if (noLanFromEnv()) return out;
  const lan = lanUrls(host, port);
  if (lan.length) {
    out.push('  Aynı Wi-Fi ağındaki delegeler için / For delegates on the same Wi-Fi:');
    for (const u of lan) out.push(`    ${u}`);
  } else if (lanAddresses().length) {
    out.push(`  Sunucu yalnız bu bilgisayarı dinliyor (HOST=${host}); Wi-Fi'daki delegeler giremez. / The server listens only on this computer (HOST=${host}); delegates on the Wi-Fi cannot join.`);
  } else {
    out.push('  Yerel ağ adresi bulunamadı (ağa bağlı değil misiniz?) / No local network address found (are you offline?)');
  }
  return out;
}

// Kapanis 15 sn icinde bitmezse son degisiklikler diske yazilamamis olabilir: iki dilli uyari ve cikis kodu 1
export const SHUTDOWN_TIMEOUT_MS = 15000;
// Kapanista bekleyen yazimlara ayrilan sure (SPEC-v13 I-2): kalan pay yedek ve kilit icin
export const FLUSH_TIMEOUT_MS = 10000;

// Kapanis sinyali isleyicisi (SPEC-v13 I-7). Ilk sinyal kaydi baslatir. Kapanis surerken gelen ikinci sinyal kaydi
// kesmez, iki dilli "bekleyin" yazar; zorla cikis ucuncu sinyalde ve 1 koduyla (kayit yarim kalmis olabilir).
// srv: startServer sonucu (close() -> { unsaved }). exit, log, warn: testler sahtesini verir.
export function createShutdown(srv, {
  exit = (code) => process.exit(code), log = console.log, warn = console.error, timeoutMs = SHUTDOWN_TIMEOUT_MS,
} = {}) {
  let signals = 0;
  let done = false;
  return async function stop(sig) {
    signals++;
    if (signals === 2) {
      log('  Kaydediliyor, lütfen bekleyin. Zorla çıkmak için bir kez daha basın (son değişiklikler kaybolabilir). / Saving, please wait. Press once more to force quit (the latest changes may be lost).');
      return;
    }
    if (signals >= 3) {
      if (done) return;
      done = true;
      warn('  Zorla çıkılıyor: son değişiklikler kaydedilmemiş olabilir. / Forcing quit: the latest changes may not have been saved.');
      exit(1);
      return;
    }
    log(`\n  ${sig} alındı, veriler kaydediliyor... / received, saving data...`);
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      warn(`  Kapanış ${timeoutMs / 1000} saniyede bitmedi: son değişiklikler kaydedilemedi. / Shutdown did not finish in ${timeoutMs / 1000} seconds: the latest changes could not be saved.`);
      exit(1);
    }, timeoutMs);
    let code = 0;
    try {
      const r = await srv.close();
      if (r && r.unsaved > 0) {
        code = 1;
        warn('  Diske yazılamadı: son değişiklikler kaydedilemedi. Klasörün yazılabilir ve diskte yer olduğunu denetleyin. / Could not write to disk: the latest changes could not be saved. Check that the folder is writable and the disk has space.');
      }
    } catch (e) {
      code = 1;
      warn(`  Kapanışta hata: son değişiklikler kaydedilemedi. / Error on shutdown: the latest changes could not be saved. ${e && e.message}`);
    } finally {
      clearTimeout(timer);
      if (!done) { done = true; exit(code); }
    }
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  startServer({ ownPort: true }).then((srv) => {
    const stop = createShutdown(srv);
    process.on('SIGINT', () => stop('SIGINT'));
    process.on('SIGTERM', () => stop('SIGTERM'));
    // Windows'ta konsol penceresini kapatmak SIGHUP verir: veriler yine kaydedilsin, yedek alinsin, kilit kalksin
    process.on('SIGHUP', () => stop('SIGHUP'));
  }).catch((e) => {
    if (e && (e.code === 'NOMOS_LOCKED' || e.code === 'NOMOS_SETUP_KEY_SAMPLE')) {
      console.error(`\n  ${e.message}\n  ${e.messageEn}\n`);
    } else if (e && e.code === 'EADDRINUSE') {
      console.error(`Port kullanımda: ${e.port}. PORT ortam değişkeniyle başka bir port seçin. / Port in use: ${e.port}. Choose another port with the PORT environment variable.`);
    } else {
      const folder = folderProblem(e);
      if (folder) console.error(`\n  ${folder.tr}\n  ${folder.en}\n`);
      else console.error('Sunucu başlatılamadı / Server could not start:', e);
    }
    process.exit(1);
  });
}
