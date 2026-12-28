// Nomos REST uclari (SPEC 3 + SPEC-v2). Hepsi JSON; hata: HTTP 4xx/5xx + { error, errorEn } (iki dilli).
import os from 'node:os';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { pipeline, Readable } from 'node:stream';
import express from 'express';
import {
  APP_NAME, LIMITS, ROLES, normalizeGroup, publicProfile, validUsername, newId,
} from '../shared/schema.js';
import {
  hashPassword, verifyPassword, issueToken, resolveToken, revokeTokenHash, createRateLimiter, createVerifyQueue, ipGroupPath, ipGroup,
  validAdminPassword, isValidPassHash, MIN_ADMIN_PASSWORD,
} from './auth.js';
import {
  newSessionData, makeProfile, findProfileByUsername, normalizeSettings, sanitizeContent, pruneWarRefs, LOG_MAX, SNAPSHOT_MAX,
} from './ops.js';
import { roundHeader } from './snapshots.js';
import { createExportState, exportSlot } from './route-deps.js';
import { loadRoundData } from './round-data.js';
import { registerTemplateRoutes, templateImport } from './template.js';
import { registerRoundReadRoutes } from './round-read.js';
import { registerChronicleRoutes } from './chronicle.js';
import { cleanMark, trimLog } from './chronicle-log.js';
import { registerGovTrackRoutes } from './gov-track.js';
import { registerLandRoutes } from './land.js';
import { captureState } from './realtime.js';
import {
  settleBulletins, bulletinMediaIds, mediaFileName, MEDIA_ID_RE, MEDIA_MIMES, BULLETINS_MAX, BULLETIN_MEDIA_MAX,
  normalizeMediaList, normalizeBulletin, pruneBulletinVisibility,
} from '../shared/bulletins.js';
import { viewOfBulletin } from '../shared/visibility.js';
import { BORDER_BASE_IL, MAP_SET_FILES } from '../shared/border-base.js';
import { normalizeHomeView, normalizeViews } from '../shared/views.js';
import { normalizeLastSeen } from '../shared/lastseen.js';
import { normalizePrepared, preparedMediaIds } from '../shared/prepared.js';
import {
  sniffImage, contentDisposition, mediaLimitsFromEnv, MEDIA_PREVIEW_MAX_BYTES, MEDIA_IP_BYTES_PER_HOUR, MEDIA_PARALLEL,
  MEDIA_PARALLEL_PER_SESSION, MEDIA_IDLE_MS, MEDIA_RESTORE_MAX_MS,
} from './media.js';
import {
  ARCHIVE_FORMAT, ARCHIVE_VERSION, MANIFEST_NAME, ZIP_MAX_BYTES, ArchiveError, crc32, zipLocalHeader, zipCentral, zipLayout,
  hashFile, originalEntryName, previewEntryName, verifyArchive, readEntry,
} from './media-archive.js';
import { normalizeGov } from '../shared/gov.js';
import { monoNow } from './clock.js';
import { normalizeEra } from '../shared/era.js';

export const PROJECT_FORMAT = 'nomos-map-project';
export const PROJECT_VERSION = 1;

// Iki dilli HTTP hatasi
export class HttpError extends Error {
  constructor(status, message, messageEn, headers) {
    super(message);
    this.status = status;
    this.messageEn = messageEn || message;
    this.headers = headers;
  }
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const ID_RE = /^[a-z]+_[a-z0-9]{6,24}$/;
const eraSetting = (settings) => {
  if (!isObj(settings) || !Object.hasOwn(settings, 'era')) return undefined;
  const era = normalizeEra(settings.era);
  if (!era) throw new HttpError(400, 'Era geçersiz', 'The era is invalid');
  return era;
};

const USERNAME_ERR = ['Kullanıcı adı 2-64 karakter olmalı; harf, rakam, _ . - kullanılabilir',
  'Username must be 2-64 characters; letters, digits, _ . - are allowed'];

// Yeni komitenin Kriz Masasi sifresi (gece O-4): en az MIN_ADMIN_PASSWORD
function passwordError() {
  return new HttpError(400, `Kriz Masası şifresi ${MIN_ADMIN_PASSWORD} ile ${LIMITS.password} karakter arasında olmalı`,
    `The Crisis Staff password must be between ${MIN_ADMIN_PASSWORD} and ${LIMITS.password} characters`);
}

function bearer(req) {
  const h = req.get('authorization') || '';
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  return m ? m[1] : null;
}

// ---------------------------------------------------------------- proje ice aktarma

// Disaridan gelen proje dosyasini guvenli bir oturuma cevirir. Varlik id'leri korunur (oturum ici
// referanslar icin), oturum id'si ve katilim kodu yenilenir (db.add).
export function sessionFromProject(project, onSkip = null) {
  if (!isObj(project)) throw new HttpError(400, 'Proje dosyası geçersiz', 'The project file is invalid');
  if (project.encrypted) throw new HttpError(400, 'Şifreli proje önce çözülmeli', 'An encrypted project must be decrypted first');
  if (project.format !== PROJECT_FORMAT) {
    throw new HttpError(400, 'Bu bir Nomos proje dosyası değil', 'This is not a Nomos project file');
  }
  if (project.version !== PROJECT_VERSION) {
    const v = String(project.version).slice(0, 10);
    throw new HttpError(400, `Desteklenmeyen proje sürümü: ${v}`, `Unsupported project version: ${v}`);
  }

  let name = str(project.name, LIMITS.name).trim();
  let nameEn = str(project.nameEn, LIMITS.name).trim();
  if (!name && !nameEn) { name = 'İçe Aktarılan Oturum'; nameEn = 'Imported Session'; }
  const projectSettings = isObj(project.settings) ? project.settings : {};
  const era = eraSetting(projectSettings);
  const s = newSessionData({ name, nameEn, era });
  s.settings = normalizeSettings(projectSettings, s.settings);

  // gruplar
  const groupIds = new Set();
  for (const raw of Array.isArray(project.groups) ? project.groups : []) {
    if (!isObj(raw)) continue;
    const g = normalizeGroup(raw);
    if (groupIds.has(g.id)) continue;
    groupIds.add(g.id);
    s.groups.push(g);
  }

  // profiller (sifre ozetleriyle)
  const seenIds = new Set();
  for (const raw of Array.isArray(project.profiles) ? project.profiles : []) {
    if (!isObj(raw)) continue;
    const username = str(raw.username, LIMITS.username).trim();
    if (!validUsername(username) || findProfileByUsername(s, username)) continue;
    if (!isValidPassHash(raw.passHash)) continue;
    const p = makeProfile({
      username,
      displayName: raw.displayName,
      displayNameEn: raw.displayNameEn,
      role: ROLES.includes(raw.role) ? raw.role : 'delegate',
      passHash: raw.passHash,
      groupIds: Array.isArray(raw.groupIds) ? raw.groupIds.filter((g) => groupIds.has(g)) : [],
      canEdit: !!raw.canEdit,
      color: raw.color,
      index: s.profiles.length,
    });
    if (typeof raw.id === 'string' && ID_RE.test(raw.id) && !seenIds.has(raw.id)) p.id = raw.id;
    if (Number.isFinite(raw.createdAt)) p.createdAt = raw.createdAt;
    // SPEC-v15 5: tarafin acilis gorunumu (Kriz Masasi profiline atanmaz; bozuksa duser)
    const hv = normalizeHomeView(raw.homeView);
    if (hv && p.role !== 'admin') p.homeView = hv;
    seenIds.add(p.id);
    s.profiles.push(p);
  }
  if (!s.profiles.some((p) => p.role === 'admin')) {
    throw new HttpError(400, 'Proje dosyasında geçerli en az bir Kriz Masası (admin) hesabı olmalı',
      'The project file must contain at least one valid Crisis Staff (admin) account');
  }

  const content = sanitizeContent(project, { warn: onSkip });
  s.layers = content.layers;
  s.items = content.items;
  s.countries = content.countries;
  s.palette = content.palette;
  s.factions = content.factions;
  s.relations = content.relations;
  s.unitTypes = content.unitTypes;
  s.battles = content.battles;
  s.balance = content.balance; // SPEC-v6: denge ayarlari (dosyada yoksa varsayilan)
  // SPEC-v35 1.7: hukumet kartlari (eski dosyada yok, bos nesne yazilmaz). Delegasyon ice alinan girislere gore ayiklanir.
  if (content.govs && Object.keys(content.govs).length) {
    const pids = new Set(s.profiles.map((p) => p.id));
    s.govs = {};
    for (const [key, card] of Object.entries(content.govs)) {
      const next = { ...card };
      if (next.delegation) {
        const profiles = next.delegation.profiles.filter((x) => pids.has(x));
        const groups = next.delegation.groups.filter((x) => groupIds.has(x));
        if (profiles.length || groups.length) next.delegation = { profiles, groups }; else delete next.delegation;
      }
      const kept = normalizeGov(next, key);
      if (kept) s.govs[key] = kept;
    }
    if (!Object.keys(s.govs).length) delete s.govs;
  }
  pruneWarRefs(s);
  // SPEC-v9 2.1: kriz bulteni (eski proje dosyasinda yok; gorunurluk listeleri ice alinan taraf ve gruplara gore)
  // SPEC-v11 karar 11 (GR-7): proje dosyasi gorsel baytlarini tasimaz ve ice aktarilan komite yeni kimlik alir; bultenin
  // media alani cikarilir (olu gorsel bagi kalmasin), yalniz gorselden olusan bulten duser (settleBulletins bos metni atar)
  s.bulletins = Array.isArray(project.bulletins)
    ? project.bulletins.map((b) => { if (!isObj(b)) return b; const { media, ...rest } = b; return rest; })
    : project.bulletins;
  settleBulletins(s, { profileIds: new Set(s.profiles.map((p) => p.id)), groupIds });
  // SPEC-v15 5: Kriz Masasinin kayitli gorunumleri (kimlikler korunur; eski dosyada yok, bos liste yazilmaz)
  const views = normalizeViews(project.views);
  if (views.length) s.views = views;
  // SPEC-v16 6: hazir guncellemeler (kimlikler korunur). Gorsel baytlari dosyada yok: media alani bultenle ayni kuralla
  // cikarilir; paket bos kalsa da silinmez (baslik ve acilis listesi degerli). Eski dosyada yok, bos liste yazilmaz.
  const prepared = normalizePrepared(Array.isArray(project.prepared)
    ? project.prepared.map((p) => { if (!isObj(p)) return p; const { media, ...rest } = p; return rest; })
    : [], { profileIds: new Set(s.profiles.map((p) => p.id)), groupIds });
  if (prepared.length) s.prepared = prepared;
  // v19 son bilinen konum isaretleri (kimlikler korunur; olmayan profil ve gruplar ayiklanir, kimsesi kalmayan isaret duser).
  // Eski dosyada yok, bos liste yazilmaz.
  const lastSeen = normalizeLastSeen(project.lastSeen, { profileIds: new Set(s.profiles.map((p) => p.id)), groupIds });
  if (lastSeen.length) s.lastSeen = lastSeen;

  // anlik goruntuler
  const snaps = Array.isArray(project.snapshots) ? project.snapshots : [];
  for (const raw of snaps.slice(-SNAPSHOT_MAX)) {
    if (!isObj(raw) || !isObj(raw.data)) continue;
    const data = sanitizeContent(raw.data);
    if (!Array.isArray(raw.data.palette)) delete data.palette;
    // SPEC-v5 oncesi turlar savas verisi tasimaz: geri yuklemede bugunku hali korunur
    for (const k of ['factions', 'unitTypes', 'battles']) if (!Array.isArray(raw.data[k])) delete data[k];
    if (!isObj(raw.data.relations)) delete data.relations;
    if (!isObj(raw.data.balance)) delete data.balance; // SPEC-v6 oncesi tur: geri yuklemede bugunku denge kalir
    // SPEC-v35: kart tasimayan tur (sanitizeContent zaten yazmaz) geri yuklemede bugunku kartlari korur
    let sn = str(raw.name, LIMITS.name);
    let snEn = str(raw.nameEn, LIMITS.name);
    if (!sn && !snEn) { sn = 'Kayıt noktası'; snEn = 'Save point'; }
    // Icerik burada basligin data alanindadir; ice aktarma ucu bunu tur dosyalarina yazar (SPEC-v7 1.3)
    s.snapshots.push({
      id: typeof raw.id === 'string' && ID_RE.test(raw.id) && !s.snapshots.some((n) => n.id === raw.id) ? raw.id : newId('n'),
      name: sn,
      nameEn: snEn,
      createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
      by: str(raw.by, 64),
      ...(raw.auto === true ? { auto: true } : {}),
      data,
    });
  }

  // gunluk
  const log = Array.isArray(project.log) ? project.log : [];
  for (const e of log.slice(-LOG_MAX)) {
    if (!isObj(e)) continue;
    s.log.push({
      t: Number.isFinite(e.t) ? e.t : 0,
      by: str(e.by, 64),
      byName: str(e.byName, LIMITS.name),
      byNameEn: str(e.byNameEn, LIMITS.name),
      action: str(e.action, 64),
      target: str(e.target, 64),
      title: str(e.title, LIMITS.title),
      titleEn: str(e.titleEn, LIMITS.title),
      // session:update kaydinda degisen alanlarin adlari (genel denetim D-4)
      ...(Array.isArray(e.fields) ? { fields: e.fields.filter((f) => typeof f === 'string' && f.length <= 40).slice(0, 40) } : {}),
      ...(cleanMark(e.mark) ? { mark: cleanMark(e.mark) } : {}), // SPEC-v44 2.4
    });
  }
  return s;
}

// Bu bilgisayarin yerel ag (IPv4) adresleri: [{ name, address }]
export function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      const fam = typeof a.family === 'string' ? a.family : (a.family === 4 ? 'IPv4' : 'IPv6');
      if (fam === 'IPv4' && !a.internal) out.push({ name, address: a.address });
    }
  }
  return out;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const ANY_HOSTS = new Set(['', '0.0.0.0', '::']);

// Delegelerin ayni Wi-Fi'dan acabilecegi adresler. Sunucu yalniz bir adreste dinliyorsa yalniz o; yalniz bu
// bilgisayarda (127.0.0.1) dinliyorsa hic yok.
export function lanUrls(bindHost, port) {
  const host = String(bindHost ?? '').trim();
  if (!Number.isInteger(port) || port <= 0 || LOOPBACK_HOSTS.has(host)) return [];
  const addrs = lanAddresses().map((a) => a.address);
  const list = ANY_HOSTS.has(host) ? addrs : addrs.filter((a) => a === host);
  return [...new Set(list)].map((a) => `http://${a}:${port}`);
}

// Yayin kurulumunda (Docker, VPS) yerel ag adresi onerilmez: NOMOS_NO_LAN=1 (gece denetimi 9 / yayin D-3)
export function noLanFromEnv(env = process.env) {
  return /^(1|true|yes|evet)$/i.test(String(env.NOMOS_NO_LAN || '').trim());
}

// Yonlendirme basliklari: tunel (cloudflared) ve ters vekil de 127.0.0.1'den baglanir ama bunlardan birini ekler.
// Gece dogrulamasi O-3: Akamai/Cloudflare Enterprise (true-client-ip), Fly.io, bazi yuk dengeleyiciler de eklendi;
// bos degerli baslik da yonlendirilmis sayilir (vekil istemcinin bos basligini oldugu gibi iletebilir).
export const FORWARD_HEADERS = [
  'x-forwarded-for', 'cf-connecting-ip', 'forwarded', 'x-real-ip',
  'true-client-ip', 'fly-client-ip', 'x-client-ip', 'x-cluster-client-ip', 'forwarded-for',
];

// Istek bu bilgisayardan mi? (loopback, hicbir yonlendirme basligi yok ve Host yerel ad). /api/info komite sayisi ve
// kurulum anahtari muafiyeti bu kurali kullanir. Host denetimi (gece dogrulamasi S-1): adini 127.0.0.1'e yeniden baglayan
// kotu niyetli bir sayfa loopback'ten basliksiz istek gonderebilir, ama Host basligi kendi alan adi olur.
const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;
export function isLocalRequest(req) {
  const remote = req.socket && req.socket.remoteAddress ? req.socket.remoteAddress.replace(/^::ffff:/, '') : '';
  const headers = req.headers || {};
  const forwarded = FORWARD_HEADERS.some((k) => headers[k] !== undefined);
  const localHost = typeof headers.host === 'string' && LOCAL_HOST_RE.test(headers.host.trim());
  return (remote === '127.0.0.1' || remote === '::1') && !forwarded && localHost;
}

// Kurulum anahtarinin yerel muafiyeti acik mi? (gece dogrulamasi O-3) Basliksiz ileten bir aracida (nginx'in varsayilan
// proxy_pass'i, ssh -R, socat, TCP tunelleri) internetten gelen istek de loopback ve basliksiz gorunur. Bu yuzden
// NODE_ENV=production iken (Docker imaji) muafiyet hic yoktur; NOMOS_SETUP_KEY_LOCAL=0 baska kurulumda da kapatir.
export function setupKeyLocalAllowed(env = process.env) {
  if (String(env.NODE_ENV || '').trim() === 'production') return false;
  return !/^(0|false|no|hayir|off)$/i.test(String(env.NOMOS_SETUP_KEY_LOCAL ?? '').trim());
}

// deploy/ornek.env'deki ornek anahtar: aynisi verilirse sunucu acilmaz (gece dogrulamasi D-4). Belgelerdeki iki Fly
// ornegi (docs/YAYIN.md, deploy/fly.toml) de ayni muameleyi gorur. Kisa anahtar yalniz uyari alir.
export const SAMPLE_SETUP_KEY = 'buraya-uzun-rastgele-bir-anahtar-yazin';
export const SAMPLE_SETUP_KEYS = [SAMPLE_SETUP_KEY, 'uzun-rastgele-bir-anahtar', 'uzun-rastgele-anahtar'];
export const SETUP_KEY_MIN_LENGTH = 16;
export function isSampleSetupKey(v) {
  return typeof v === 'string' && SAMPLE_SETUP_KEYS.includes(v.trim());
}

// Kurulum anahtari karsilastirmasi (gece denetimi Y-1): sabit zamanli; uzunluk sizmasin diye ozetler karsilastirilir
export function setupKeyMatches(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string' || !expected) return false;
  const a = crypto.createHash('sha256').update(given.trim()).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

// Tunel adresi (baslat.mjs NOMOS_PUBLIC_URL'e yazar). Yalniz http(s) kabul edilir, sondaki / atilir.
export function publicUrlFromEnv(env = process.env) {
  const v = typeof env.NOMOS_PUBLIC_URL === 'string' ? env.NOMOS_PUBLIC_URL.trim() : '';
  if (!/^https?:\/\/[^\s/?#]+/i.test(v) || v.length > 500) return '';
  return v.replace(/\/+$/, '');
}

// ---------------------------------------------------------------- yonlendirici

// Giris (kullanici karari, 21 Kasim 2026): yanlis sifre, yanlis kullanici adi, yanlis kod ve /lookup 404'u hicbir sayaca
// yazilmaz; hicbir kimse yanlis deneme yaparak baska birinin girisini engelleyemez, geciktirip reddettiremez. Eski IP ve
// hesap basina deneme sinirlari (10 dakikada 120 / 100) kaldirildi. Kalanlar:
// SPEC-v13 G-2: basarili giris sayilir: ayni IP ve hesap icin dakikada en fazla LOGIN_OK_PER_MINUTE (bir okul agindan
// ayni taraf hesabiyla giren delegelere yeter; 14 Aralik 2026: 90 idi, ayni salondan 100 delegenin ilk dakikasina
// yetmiyordu, 600 oldu). Yalniz DOGRU sifre sayilir: sayac sifre dogrulandiktan sonra ayni
// senkron adimda denetlenir ve artar, yanlis deneme ona dokunmaz (yani tavani yalniz sifreyi bilen doldurabilir). Asan
// istek jeton almaz, iki dilli 429. Profil basina jeton tavani (auth.js MAX_TOKENS_PER_PROFILE) degismez.
export const LOGIN_OK_PER_MINUTE = 600;
// Sifre dogrulama kuyrugu (auth.js createVerifyQueue): scrypt pahali (N=16384). Sunucu genelinde ayni anda en cok
// VERIFY_PARALLEL dogrulama. Bekleyenler once istemci aglari (ipOf, TRUST_PROXY kurali; auth.js ipGroupPath: IPv4
// adresi ya da IPv6 /48 blogu, duzeltme 3. gecis D-3), sonra agin alt aglari (IPv6 /56, /64) ve en sonda hesaplar
// (KOD|kullanici) arasinda adil sirayla baslar (duzeltme 1. gecis, G-1/G-2): baska agdan gelen sel, tek hesaba da
// binlerce uydurma ada da olsa, blogundaki her /64'u ayri adres gibi kullansa da, sizin girisinizi en cok birkac
// dogrulama geciktirir. Bellek icin (en ince adres, hesap) basina VERIFY_QUEUE_PER_KEY, ag basina VERIFY_QUEUE_PER_IP,
// sunucu genelinde VERIFY_QUEUE_TOTAL (yalniz bellek sigortasi) bekleyen; asan istek hemen iki dilli 503 + Retry-After:
// VERIFY_BUSY_RETRY_SEC. Hesap tavani yalniz o adres ve hesabi, ag tavani yalniz o agi reddeder (IPv6 blogunda yuk once
// blogun en buyuk alt agina biner). Genel tavan doluyken yuk en cok bekleyeni olan aga biner (duzeltme 2. gecis, D-1):
// ondan az bekleyen tutan agin istegi kuyruga girer, o agin en yeni bekleyeni 503 alir; cok agli sel bekleyeni olmayan
// bir agi reddettiremez. Sayac ve ceza penceresi yok.
// Testler startServer({ limits: { verifyParallel, verifyQueuePerKey, verifyQueuePerIp, verifyQueueTotal } }).
// 19 Aralik 2026 (SPEC-v47 D4): tavan 4'ten 8'e cikti (en cok 128 MB). scrypt Node'un is parcacigi havuzunda calisir, havuz 4'tur: ilk
// kullanimdan once buyutulur, dosya yazimi da sira beklemez. Ortamda verilen deger korunur.
export const VERIFY_PARALLEL = Math.max(1, Math.min(8, os.availableParallelism() - 1));
if (!process.env.UV_THREADPOOL_SIZE) process.env.UV_THREADPOOL_SIZE = String(Math.max(4, VERIFY_PARALLEL + 2));
// 14 Aralik 2026: ayni salondan (tek ortak adres) ayni taraf girisiyle 100+ delege ayni anda girer; 64 / 256 bekleyende
// fazlasi 503 aliyordu (olcum: 150 eszamanli giristen 78'i). Bekleyen istek yalniz kucuk bir kayit tutar.
export const VERIFY_QUEUE_PER_KEY = 1024;
export const VERIFY_QUEUE_PER_IP = 1024;
export const VERIFY_QUEUE_TOTAL = 5000;
export const VERIFY_BUSY_RETRY_SEC = 2;
// Bilgi amacli gunluk satirlari (LOGIN_WARN_WINDOW_MS penceresinde, her biri pencere basina bir kez; kimseyi engellemez,
// sifre ve jeton yazilmaz):
//   - var olan bir profile LOGIN_WARN_ATTEMPTS yanlis deneme (hesap satiri);
//   - var olan bir komiteye (uydurma kullanici adlari dahil) LOGIN_WARN_COMMITTEE yanlis deneme (komite satiri);
//   - sunucu genelinde LOGIN_WARN_SERVER yanlis deneme + kuyruk dolu (503) yanit (sunucu satiri; uydurma kodlar dahil).
// Sayaclar yalniz var olan profil ve komiteler icin anahtar tutar (uydurma adlar anahtar acmaz, G-4); en cok
// LOGIN_WARN_KEYS anahtar, once suresi dolanlar atilir.
export const LOGIN_WARN_ATTEMPTS = 50;
export const LOGIN_WARN_COMMITTEE = 200;
export const LOGIN_WARN_SERVER = 1000;
export const LOGIN_WARN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_WARN_KEYS = 20000;

// Giris istemeyen oturum acma ve ice aktarma (genel denetim Y-1, O-4): IP basina saatte CREATE_PER_HOUR deneme (ikisi
// ortak sayilir, gecersiz ice aktarma da), sunucu genelinde MAX_SESSIONS oturum. JSON govdesi genel uclarda
// API_BODY_LIMIT; buyuk sinir yalniz proje dosyasi ice aktarmada (IMPORT_MAX_BYTES, ayni anda IMPORT_PARALLEL istek).
// Ice aktarma siniri disa aktarilan proje dosyasini geri alabilecek buyukluktedir; daha buyuk disa aktarma
// tooLargeToImport uyarisi tasir. Testler startServer({ limits }) ile kucultur.
export const CREATE_PER_HOUR = 20;
export const MAX_SESSIONS = 200;
export const API_BODY_LIMIT = 64 * 1024;
// Ice aktarilan oturum bellekte de durur: buyuk sinir tek IP'nin sunucuyu bellek tasmasiyla dusurmesine izin veriyordu
// (dogrulama G-1). Tek dosya en cok 40 MB, IP basina saatte 120 MB, sunucu geneli saatte 400 MB, ayni anda tek istek.
export const IMPORT_MAX_BYTES = 40 * 1024 * 1024;
export const IMPORT_PARALLEL = 1;
export const IMPORT_IP_BYTES_PER_HOUR = 120 * 1024 * 1024;
export const IMPORT_TOTAL_BYTES_PER_HOUR = 400 * 1024 * 1024;
// Disk (gece denetimi 5): komite acma ve ice aktarma oncesi bos yer en az MIN_FREE_BYTES; arsiv + cop toplami en cok
// MAX_STORED (NOMOS_MAX_STORED). Sunucu hicbir seyi silmez; tavan yalniz yeni komiteyi durdurur.
export const MIN_FREE_BYTES = 512 * 1024 * 1024;
export const MAX_STORED = 1000;
// Kayitta ust uste hata sayisi: bu kadar kayit art arda duserse saglik ucu 503 doner (gece denetimi 8)
export const HEALTH_WRITE_FAILURES = 3;
// Proje dosyasi disa aktarimi (gece denetimi 14, gece dogrulamasi O-2): oturum basina ayni anda tek, sunucu genelinde
// en fazla EXPORT_PARALLEL. Okumayan istemci yuvayi tutmasin: EXPORT_IDLE_MS boyunca sokete hic bayt gitmezse baglanti
// kesilir ve yuva birakilir. Genel sinir 1 (son dogrulama O-1): 52 MB'lik bir dosyanin disa aktarimi yigina ~330 MB
// ekliyor; Docker'da ana is parcacigi tavani 768 MB, Fly'da 512 MB. Ikinci paralel indirme sureci dusurebilirdi.
export const EXPORT_PARALLEL = 1;
export const EXPORT_IDLE_MS = 60 * 1000;
const EXPORT_SLICE = 64 * 1024;

export function maxStoredFromEnv(env = process.env) {
  const raw = String(env.NOMOS_MAX_STORED ?? '').trim();
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 1 ? n : MAX_STORED; // 0 sinirsiz sanilip butun komite acmayi durdurmasin (dogrulama D-9)
}

// 65536 -> "64 KB", 1329413 -> "1,3 MB", 41943040 -> "40 MB"
function sizeText(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? String(Math.round(mb * 10) / 10).replace('.', ',') : Math.round(mb)} MB`;
}

// setupKey: kurulum anahtari; verilmezse (undefined) her istekte NOMOS_SETUP_KEY okunur (baslat.mjs tuneli acarken
// sonradan yazar). setupKeyLocal: yerel muafiyet (verilmezse her istekte setupKeyLocalAllowed()). lock: veri klasoru
// kilidi (saglik ucu kaybi gorur). buildId: yapi kimligi (/api/info). loginLog: giris uyari satirinin yazildigi yer
// (verilmezse console.warn; testler toplar). Doner: router; router.loginQueue dogrulama kuyrugudur (stats()).
export function createRoutes({
  db, realtime, mymaps, bindHost = '0.0.0.0', limits = {}, setupKey, setupKeyLocal, lock = null, buildId = '', loginLog,
  localBackup = null,
}) {
  const lim = {
    createPerHour: CREATE_PER_HOUR,
    maxSessions: MAX_SESSIONS,
    bodyBytes: API_BODY_LIMIT,
    importBytes: IMPORT_MAX_BYTES,
    importParallel: IMPORT_PARALLEL,
    importIpBytesPerHour: IMPORT_IP_BYTES_PER_HOUR,
    importTotalBytesPerHour: IMPORT_TOTAL_BYTES_PER_HOUR,
    minFreeBytes: MIN_FREE_BYTES,
    maxStored: maxStoredFromEnv(),
    exportParallel: EXPORT_PARALLEL,
    exportIdleMs: EXPORT_IDLE_MS,
    // SPEC-v11 karar 11: bulten gorselleri (server/media.js). mediaBytes ve mediaTotalBytes ortam degiskeninden
    // (NOMOS_MEDIA_MAX_MB, NOMOS_MEDIA_TOTAL_MB); mediaFiles komite basina dosya tavani (cok sayida kucuk dosya)
    ...mediaLimitsFromEnv(),
    mediaPreviewBytes: MEDIA_PREVIEW_MAX_BYTES,
    mediaIpBytesPerHour: MEDIA_IP_BYTES_PER_HOUR,
    mediaParallel: MEDIA_PARALLEL,
    mediaParallelPerSession: MEDIA_PARALLEL_PER_SESSION,
    mediaIdleMs: MEDIA_IDLE_MS,
    mediaFiles: BULLETINS_MAX * BULLETIN_MEDIA_MAX,
    // SPEC-v12 madde 7: gorsel yedegi. Komite basina tek indirme ve tek geri yukleme, sunucu genelinde en fazla
    // mediaArchiveParallel (v12 duzeltme G-5: tek yuva bir komitenin yavas yuklemesiyle otekileri bekletiyordu);
    // geri yuklemenin toplam suresi, en dusuk ortalama hizi (ilk mediaRestoreGraceMs sonrasi) ve IP basina saatlik
    // bayt butcesi (0: komite tavaninin iki kati, en az 1 GB)
    mediaArchiveParallel: 2,
    mediaRestoreMaxMs: MEDIA_RESTORE_MAX_MS,
    mediaRestoreMinBps: 8 * 1024,
    mediaRestoreGraceMs: 30 * 1000,
    mediaRestoreIpBytesPerHour: 0,
    loginOkPerMinute: LOGIN_OK_PER_MINUTE,
    verifyParallel: VERIFY_PARALLEL,
    verifyQueuePerKey: VERIFY_QUEUE_PER_KEY,
    verifyQueuePerIp: VERIFY_QUEUE_PER_IP,
    verifyQueueTotal: VERIFY_QUEUE_TOTAL,
    loginWarnAttempts: LOGIN_WARN_ATTEMPTS,
    loginWarnCommittee: LOGIN_WARN_COMMITTEE,
    loginWarnServer: LOGIN_WARN_SERVER,
    loginWarnKeys: LOGIN_WARN_KEYS,
    ...(isObj(limits) ? limits : {}),
  };
  const currentSetupKey = () => {
    const v = setupKey !== undefined ? setupKey : process.env.NOMOS_SETUP_KEY;
    return typeof v === 'string' ? v.trim() : '';
  };
  // Bu istek icin komite acma / ice aktarma kurulum anahtari istiyor mu? (yerel istek muaf; yayinda muafiyet yok)
  const localExempt = (req) => (setupKeyLocal !== undefined ? !!setupKeyLocal : setupKeyLocalAllowed()) && isLocalRequest(req);
  const setupKeyRequired = (req) => !!currentSetupKey() && !localExempt(req);
  // Ice aktarma bayt butcesi: Content-Length'e gore, istek kabul edilmeden once ayrilir
  const importBudget = { start: monoNow(), total: 0, perIp: new Map() };
  const takeImportBudget = (ip, bytes) => {
    if (monoNow() - importBudget.start >= 60 * 60 * 1000) {
      importBudget.start = monoNow();
      importBudget.total = 0;
      importBudget.perIp.clear();
    }
    const mine = importBudget.perIp.get(ip) || 0;
    if (mine + bytes > lim.importIpBytesPerHour || importBudget.total + bytes > lim.importTotalBytesPerHour) return false;
    importBudget.perIp.set(ip, mine + bytes);
    importBudget.total += bytes;
    return true;
  };
  const router = express.Router();
  const createLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, max: lim.createPerHour });
  // Sifre dogrulama kuyrugu (VERIFY_* sabitleri): sayac yok, yalniz CPU ve bellek siniri
  const loginQueue = createVerifyQueue({
    parallel: lim.verifyParallel, perKey: lim.verifyQueuePerKey, perGroup: lim.verifyQueuePerIp, total: lim.verifyQueueTotal,
  });
  // SPEC-v13 G-2: basarili girisler (IP + hesap basina, dakikada). Yalniz dogru sifre sayilir; denetim ve artis sifre
  // dogrulandiktan sonra tek senkron adimda yapilir (tek is parcacigi: ayni anda gelen dogru girisler de tavani asamaz).
  // Pencere sabittir (ilk giristen itibaren bir dakika).
  const LOGIN_OK_WINDOW_MS = 60 * 1000;
  const loginOk = new Map(); // "<ip>|<KOD>|<kullanici>" -> { start, count }
  const loginOkSlot = (key) => {
    const now = monoNow();
    let w = loginOk.get(key);
    if (w && now - w.start >= LOGIN_OK_WINDOW_MS) { w.start = now; w.count = 0; }
    if (!w) {
      w = { start: now, count: 0 };
      loginOk.set(key, w);
      if (loginOk.size > 20000) {
        for (const [k, v] of loginOk) if (now - v.start >= LOGIN_OK_WINDOW_MS) loginOk.delete(k);
      }
    }
    return w;
  };
  // Bilgi amacli gunluk satirlari (LOGIN_WARN_*): sayilar yalniz satiri yazmak icin tutulur, hicbir karara girmez.
  // Anahtar yalniz var olan profil (hesap satiri) ve var olan komite (komite satiri) icin acilir; uydurma ad ya da kod
  // anahtar acmaz, yalniz sunucu toplamina girer. Boylece uydurma adlarla gercek hesabin sayaci atilamaz (G-4).
  const writeLoginLog = typeof loginLog === 'function' ? loginLog : (line) => console.warn(line);
  const warnAccounts = new Map(); // "<KOD>|<kullanici>" (var olan profil) -> { start, count, noted }
  const warnCommittees = new Map(); // "<KOD>" (var olan komite ya da arsiv) -> { start, count, noted }
  const warnServer = { start: 0, wrong: 0, busy: 0, noted: false };
  const logSafe = (s, max) => String(s).replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, '?').slice(0, max);
  const warnMin = Math.round(LOGIN_WARN_WINDOW_MS / 60000);
  const emitLoginLog = (line) => {
    try { writeLoginLog(line); } catch { /* gunluk yazilamazsa giris etkilenmez */ }
  };
  // Pencereli sayac: suresi dolan pencere sifirlanir; harita dolunca once suresi dolanlar, sonra en eskiler atilir
  const warnSlot = (map, key, now) => {
    let w = map.get(key);
    if (w && now - w.start >= LOGIN_WARN_WINDOW_MS) { map.delete(key); w = null; }
    if (!w) {
      if (map.size >= lim.loginWarnKeys) {
        for (const [k, v] of map) if (now - v.start >= LOGIN_WARN_WINDOW_MS) map.delete(k);
        while (map.size >= lim.loginWarnKeys) map.delete(map.keys().next().value);
      }
      w = { start: now, count: 0, noted: false };
      map.set(key, w);
    }
    return w;
  };
  const noteServer = (kind) => {
    const now = monoNow();
    if (now - warnServer.start >= LOGIN_WARN_WINDOW_MS) Object.assign(warnServer, { start: now, wrong: 0, busy: 0, noted: false });
    warnServer[kind]++;
    if (warnServer.noted || warnServer.wrong + warnServer.busy < lim.loginWarnServer) return;
    warnServer.noted = true;
    const { wrong, busy } = warnServer;
    emitLoginLog(`[giriş] sunucu geneli: ${warnMin} dakikada ${wrong} yanlış deneme, ${busy} kuyruk dolu yanıtı (engellenmedi)`
      + ` / [login] whole server: ${wrong} wrong attempts, ${busy} queue-full responses in ${warnMin} minutes (not blocked)`);
  };
  // known: { code, username } -> code: komite var mi; username: var olan profilin kayitli adi ya da null
  // (checkCredentials isinin sonucu; satira yazilan ad, yazilan metin degil profilin adidir)
  const noteWrongAttempt = (code, known) => {
    const now = monoNow();
    noteServer('wrong');
    if (!known.code) return;
    const c = code.trim().toUpperCase();
    const cs = logSafe(c, 16);
    const wc = warnSlot(warnCommittees, c, now);
    wc.count++;
    if (!wc.noted && wc.count >= lim.loginWarnCommittee) {
      wc.noted = true;
      emitLoginLog(`[giriş] komite ${cs}: ${warnMin} dakikada ${wc.count} yanlış deneme (engellenmedi)`
        + ` / [login] committee ${cs}: ${wc.count} wrong attempts in ${warnMin} minutes (not blocked)`);
    }
    if (!known.username) return;
    const wa = warnSlot(warnAccounts, `${c}|${known.username.toLowerCase()}`, now);
    wa.count++;
    if (wa.noted || wa.count < lim.loginWarnAttempts) return;
    wa.noted = true;
    const u = logSafe(known.username, 64);
    emitLoginLog(`[giriş] komite ${cs} kullanıcı ${u}: ${warnMin} dakikada ${wa.count} yanlış deneme (engellenmedi)`
      + ` / [login] committee ${cs} user ${u}: ${wa.count} wrong attempts in ${warnMin} minutes (not blocked)`);
  };
  let importsRunning = 0;
  const ipOf = (req) => req.ip || (req.socket && req.socket.remoteAddress) || 'bilinmiyor';
  const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  // SPEC-v9 3: db.resolveToken bellekten cikarilmis komitenin jetonunu da cozer (komite yeniden yuklenir)
  const tokenOf = (req) => (typeof db.resolveToken === 'function' ? db.resolveToken(bearer(req)) : resolveToken(db.all(), bearer(req)));

  function tooMany(limiter, key) {
    const sec = limiter.retryAfterSec(key);
    const min = Math.ceil(sec / 60);
    return new HttpError(429, `Çok fazla deneme. ${min} dakika sonra yeniden deneyin.`,
      `Too many attempts. Try again in ${min} minutes.`, { 'Retry-After': String(sec) });
  }

  // Giris dogrulama kuyrugu dolu (VERIFY_QUEUE_*): ceza degil, bekleme penceresi yok
  function verifyBusy() {
    return new HttpError(503, 'Sunucu şu an çok yoğun. Birkaç saniye sonra yeniden deneyin.',
      'The server is very busy right now. Try again in a few seconds.', { 'Retry-After': String(VERIFY_BUSY_RETRY_SEC) });
  }

  // Komite acma ve ice aktarma siniri ag basina (duzeltme 1. gecis, S-2): IPv4 adresi ya da IPv6 /64 (auth.js ipGroup).
  // Tek bir /64'teki her adres ayri sayilsaydi saatte CREATE_PER_HOUR siniri IPv6'da isini yapmazdi.
  function guardCreate(req) {
    const key = ipGroup(ipOf(req));
    if (createLimiter.blocked(key)) throw tooMany(createLimiter, key);
    return key;
  }

  // Kurulum anahtari (gece denetimi Y-1): NOMOS_SETUP_KEY verilmisse yerel olmayan komite acma ve ice aktarma ister.
  // Anahtar X-Nomos-Setup-Key basliginda ya da (komite acmada) govdede setupKey. Yanlis ya da eksik anahtar olusturma
  // sinirlayicisina sayilir; ice aktarmada govde ayristirilmadan once (yalniz baslik) denetlenir.
  function guardSetupKey(req, ip, bodyKey) {
    if (!setupKeyRequired(req)) return;
    const header = req.get('x-nomos-setup-key');
    const given = typeof header === 'string' && header ? header : (typeof bodyKey === 'string' ? bodyKey : '');
    if (setupKeyMatches(given, currentSetupKey())) return;
    createLimiter.hit(ip);
    throw new HttpError(403,
      given ? 'Kurulum anahtarı yanlış. Anahtarı sunucuyu açan kişiden alın.'
        : 'Bu sunucuda komite açmak için kurulum anahtarı gerekli. Anahtarı sunucuyu açan kişiden alın.',
      given ? 'The setup key is wrong. Get the key from the person running the server.'
        : 'A setup key is required to create a committee on this server. Get the key from the person running the server.');
  }

  // Disk (gece denetimi 5): bos yer ve arsiv + cop tavani, yeni komite diske yazilmadan once
  function guardDisk() {
    let free = Infinity;
    try {
      if (typeof fs.statfsSync === 'function' && db.root) {
        const st = fs.statfsSync(db.root);
        free = Number(st.bavail) * Number(st.bsize);
      }
    } catch { free = Infinity; } // olculemiyorsa engellenmez
    if (Number.isFinite(free) && free < lim.minFreeBytes) {
      throw new HttpError(507,
        `Sunucunun diskinde yer kalmadı (en az ${sizeText(lim.minFreeBytes)} boş yer gerekli). Yeni komite açılamaz; sunucuyu açan kişiye haber verin.`,
        `The server's disk is almost full (at least ${sizeText(lim.minFreeBytes)} of free space is needed). No new committee can be created; tell the person running the server.`);
    }
    const stored = typeof db.storedCount === 'function' ? db.storedCount() : 0;
    if (stored >= lim.maxStored) {
      throw new HttpError(507,
        `Bu sunucuda arşivde ve çöp kutusunda çok fazla komite var (en fazla ${lim.maxStored}). Yeni komite açılamaz; sunucuyu açan kişiye haber verin.`,
        `This server has too many committees in the archive and trash (at most ${lim.maxStored}). No new committee can be created; tell the person running the server.`);
    }
  }

  // Sunucu genelinde oturum tavani: yeni oturum diske ve bellege eklenmeden once
  function guardSessionCap() {
    const n = typeof db.count === 'function' ? db.count() : [...db.all()].length;
    if (n >= lim.maxSessions) {
      throw new HttpError(507,
        `Bu sunucuda oturum sınırına ulaşıldı (en fazla ${lim.maxSessions}). Yeni komite açılamaz; sunucuyu açan kişiye haber verin.`,
        `This server has reached its session limit (at most ${lim.maxSessions}). No new committee can be created; tell the person running the server.`);
    }
  }

  // Ice aktarma: sinir, tavan ve eszamanli istek denetimi govde ayristirilmadan ONCE; deneme basarili olsun
  // olmasin sayaca yazilir (genel denetim O-4). Buyuk govde siniri yalniz bu rotada.
  router.post('/sessions/import', (req, res, next) => {
    try {
      const ip = guardCreate(req);
      guardSetupKey(req, ip, '');
      guardSessionCap();
      guardDisk();
      if (importsRunning >= lim.importParallel) {
        throw new HttpError(503, 'Sunucu başka bir içe aktarmayla meşgul. Biraz sonra yeniden deneyin.',
          'The server is busy with another import. Try again shortly.', { 'Retry-After': '10' });
      }
      // v49 T-7: butce Content-Length'e gore tutulur; 39 KB'lik gzip govde 39 MB'ye acilip onu dolaniyordu (gorsel yuklemesindeki GV-4)
      const encoding = String(req.headers['content-encoding'] || '').trim().toLowerCase();
      if (encoding && encoding !== 'identity') {
        throw new HttpError(415, 'Sıkıştırılmış gövde kabul edilmez; proje dosyasını olduğu gibi gönderin',
          'A compressed body is not accepted; send the project file as it is');
      }
      const bytes = Number(req.headers['content-length']) || lim.importBytes; // uzunluk yoksa en kotusu sayilir
      if (!takeImportBudget(ip, Math.min(bytes, lim.importBytes))) {
        throw new HttpError(429, 'Bu saat için içe aktarma hakkı doldu. Bir saat sonra yeniden deneyin.',
          'The import allowance for this hour is used up. Try again in an hour.', { 'Retry-After': '3600' });
      }
      createLimiter.hit(ip);
      importsRunning++;
      let done = false;
      const release = () => { if (!done) { done = true; importsRunning--; } };
      res.once('finish', release);
      res.once('close', release);
      next();
    } catch (e) { next(e); }
  }, express.json({ limit: lim.importBytes }));
  router.use(express.json({ limit: lim.bodyBytes }));

  // Ice aktarilan oturumun turlari (data alaniyla) dosyalara yazilir, oturumda basliklar kalir. Biri yazilamazsa
  // yazilanlar silinir ve ice aktarma iki dilli hatayla durur (yarim oturum acilmaz).
  async function roundsToFiles(s) {
    if (!db.snapshots) return;
    const headers = [];
    try {
      for (const n of s.snapshots) {
        if (!isObj(n.data)) continue;
        const { bytes } = await db.snapshots.write(s.id, n);
        headers.push(roundHeader(n, bytes));
      }
    } catch (e) {
      for (const h of headers) await db.snapshots.remove(s.id, h.id);
      console.error(`[api] içe aktarılan kayıt noktaları yazılamadı / imported save points could not be written: ${e.message}`);
      throw new HttpError(500, 'Kayıt noktaları diske yazılamadı; içe aktarma yapılmadı', 'The save points could not be written to disk; nothing was imported');
    }
    s.snapshots = headers;
  }

  // v49 T-3: komitenin dosyasi o an okunamiyor (baska program tutuyor). 423: giris ekrani siradaymis gibi beklemez (503), nedeni hemen yazar
  function unreadableError(code) {
    const w = typeof db.unreadable === 'function' ? db.unreadable(code) : '';
    if (!w) return null;
    return w === 'yes'
      ? new HttpError(423, 'Bu komitenin dosyası şu an okunamıyor; şifreniz yanlış değil ve komite silinmedi. Başka bir program dosyayı kilitlemiş olabilir (yedekleme, virüs taraması, OneDrive). Sunucu kendiliğinden yeniden deniyor: biraz sonra yeniden girin, sürerse sunucuyu açan kişiye haber verin.',
        'The file of this committee cannot be read right now; your password is not wrong and the committee is not deleted. Another program may be holding the file (a backup, a virus scan, OneDrive). The server keeps retrying by itself: sign in again shortly, and if it persists tell the person running the server.')
      : new HttpError(423, 'Bu kodla açık bir oturum bulunamadı. Bu sunucuda bir komitenin dosyası şu an okunamıyor; kodunuz doğruysa sizinki olabilir. Sunucu kendiliğinden yeniden deniyor: biraz sonra yeniden girin.',
        'No open session was found with this code. The file of a committee on this server cannot be read right now; if your code is correct, it may be yours. The server keeps retrying by itself: sign in again shortly.');
  }
  // Jeton cozulemedi: dosyasi okunamayan komite varken 401 denirse acik sayfalar girisi silip cikardi
  const sessionInvalid = (tr, en) => (typeof db.unreadCount === 'function' && db.unreadCount() > 0
    ? new HttpError(423, 'Komitenin dosyası şu an okunamıyor; sunucu kendiliğinden yeniden deniyor. Sayfayı açık bırakın.',
      'The committee file cannot be read right now; the server keeps retrying by itself. Leave this page open.')
    : new HttpError(401, tr, en));

  const damagedCode = (code) => typeof db.isDamaged === 'function' && db.isDamaged(code); // SPEC-v46 AL-10

  // Jetonu cozer; admin degilse 401/403
  function requireAdmin(req) {
    const found = tokenOf(req);
    if (!found) throw new HttpError(401, 'Giriş gerekli', 'Sign-in required');
    if (found.profile.role !== 'admin') {
      throw new HttpError(403, 'Bu işlem yalnız Kriz Masası (admin) içindir', 'This operation is for the Crisis Staff (admin) only');
    }
    return found;
  }

  function authResponse(session, profile, token) {
    return {
      sessionId: session.id,
      code: session.code,
      token,
      profile: publicProfile(profile),
      sessionName: session.name,
      sessionNameEn: session.nameEn || '',
    };
  }

  // Saglik (gece denetimi 8): kilit kaybedildiyse ya da son kayitlar art arda hata verdiyse 503. name alani lock.js'in
  // bayatlik yoklamasi icin korunur. Izleme servisleri onbellekten okumasin.
  router.get('/health', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const lockLost = !!(lock && typeof lock.isLost === 'function' && lock.isLost());
    const failures = typeof db.writeFailures === 'function' ? db.writeFailures() : 0;
    // v13 duzeltme RS-5: bir komitenin yazimi duserken (saveError surer) baska komitenin basarili yazimi sayaci
    // sifirlasa da saglik ucu 503 der. Komite adi ya da kodu yazilmaz (uc kimlik istemez).
    // v13 kapanis: tek dusen yazim (gecici dosya kilidi) saymaz; komitenin art arda HEALTH_WRITE_FAILURES denemesi
    // dusmus olmali. Yeniden deneme 1, 2, 5 sn araliklarla oldugu icin kalici hata birkac saniyede gorunur.
    const failing = typeof db.failingCount === 'function' ? db.failingCount(HEALTH_WRITE_FAILURES) : 0;
    if (lockLost || failures >= HEALTH_WRITE_FAILURES || failing > 0) {
      res.status(503).json({
        ok: false,
        name: APP_NAME,
        error: lockLost ? 'Veri klasörü bu sunucunun değil; değişiklikler diske yazılmıyor'
          : failing > 0 ? 'Bir komitenin değişiklikleri diske yazılamıyor' : 'Son kayıtlar diske yazılamadı',
        errorEn: lockLost ? 'The data folder is not held by this server; changes are not written to disk'
          : failing > 0 ? "A committee's changes cannot be written to disk" : 'The latest saves could not be written to disk',
      });
      return;
    }
    res.json({ ok: true, name: APP_NAME });
  });

  // Jeton hala gecerli mi? (gece denetimi 6) Soket el sikismasi gecersiz jetonu engine.io duzeyinde reddettigi icin
  // istemci baglanti hatasinin nedenini (ag mi, jeton mu) buradan ogrenebilir: 200 { ok } ya da iki dilli 401.
  router.get('/auth/check', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!tokenOf(req)) {
      throw sessionInvalid('Oturum geçersiz ya da süresi dolmuş, lütfen yeniden giriş yapın',
        'The session is invalid or has expired, please sign in again');
    }
    res.json({ ok: true });
  });

  // Davet ekrani icin adresler (M Y1 / T1): once tunel adresi, yoksa Wi-Fi adresleri. Giris gerekmez; her istekte
  // yeniden okunur (tunel sunucu acildiktan sonra kurulur, Wi-Fi degisebilir).
  router.get('/info', (req, res) => {
    const port = (req.socket && req.socket.localPort) || 0;
    res.set('Cache-Control', 'no-store');
    // Komite sayisi yalniz bu bilgisayardan sorulunca (demo betigi bos sunucu denetimi): disaridan bakan sayiyi ogrenmez
    // Tunel (cloudflared) ve ters vekil de 127.0.0.1'den baglanir ama yonlendirme basligi ekler: o istek yerel sayilmaz
    const local = isLocalRequest(req);
    res.json({
      name: APP_NAME,
      publicUrl: publicUrlFromEnv(),
      // SPEC-v13 G-6: yerel ag adresleri yalniz bu bilgisayardan sorulunca (tunelden gelen ziyaretci ic agi ogrenmesin)
      lan: noLanFromEnv() || !local ? [] : lanUrls(bindHost, port),
      // Gece sozlesmesi: yapi kimligi (istemci guncelleme bandi) ve bu istek icin kurulum anahtari gerekip gerekmedigi
      buildId: String(buildId || ''),
      setupKeyRequired: setupKeyRequired(req),
      ...(local ? { sessionCount: db.count() } : {}),
    });
  });

  // Otomatik guncelleme durumu: guncelleme betigi icin. Yalniz kurulum anahtari ile.
  // active: bellekte yuklenmis (dolayisiyla potansiyel olarak aktif) komite var mi.
  router.get('/update/status', (req, res) => {
    const ip = req.ip || (req.socket && req.socket.remoteAddress) || '';
    guardSetupKey(req, ip, '');
    const st = typeof db.idleStats === 'function' ? db.idleStats() : { loaded: 0, unloaded: 0 };
    res.set('Cache-Control', 'no-store');
    res.json({
      active: (st.loaded || 0) > 0,
      loaded: st.loaded || 0,
      unloaded: st.unloaded || 0,
      buildId: String(buildId || ''),
    });
  });

  // SPEC-v23: bu bilgisayardaki ikinci yedegin durumu. Yalniz Kriz Masasi; klasor yolu yalniz sunucunun kendi
  // bilgisayarindan acilan oturuma (isLocalRequest; NODE_ENV=production iken hicbir istek yerel sayilmaz). Baska
  // komitelerin adi ve sayisi yazilmaz.
  router.get('/local-backup', (req, res) => {
    requireAdmin(req);
    res.set('Cache-Control', 'no-store');
    const local = (setupKeyLocal !== undefined ? !!setupKeyLocal : setupKeyLocalAllowed()) && isLocalRequest(req);
    const i = localBackup ? localBackup.info() : { enabled: false, reason: 'off', latest: null, failure: null };
    res.json({
      enabled: i.enabled,
      local,
      lastAt: i.latest ? i.latest.createdAt : 0,
      // kind: 'partial' (yedek alindi ama bazi dosyalar okunamadi), 'damaged' (son yedek diskte bozulmustu, yenisi alindi), 'failed'
      failed: i.failure ? {
        error: i.failure.reason.tr, errorEn: i.failure.reason.en, at: i.failure.at,
        kind: ['partial', 'damaged'].includes(i.failure.reason.key) ? i.failure.reason.key : 'failed',
      } : null,
      // Ayar hatasi (ic ice klasor, goreli yol) ya da yer bulunamadi: yedek kapali ama kullanici acik sanabilir
      misconfigured: !i.enabled && ['nested', 'relative', 'no-place'].includes(i.reason),
      ...(!i.enabled && i.reason === 'no-place' ? { noPlace: true } : {}),
      ...(local && i.enabled ? { dir: localBackup.dir } : {}),
    });
  });

  // { name, nameEn, adminUsername, adminPassword, adminDisplayName, adminDisplayNameEn }
  router.post('/sessions', h(async (req, res) => {
    const ip = guardCreate(req);
    const b = isObj(req.body) ? req.body : {};
    guardSetupKey(req, ip, b.setupKey);
    const era = eraSetting(b);
    guardSessionCap();
    guardDisk();
    const name = str(b.name, LIMITS.name).trim();
    const nameEn = str(b.nameEn, LIMITS.name).trim();
    const username = str(b.adminUsername, LIMITS.username).trim();
    let displayName = str(b.adminDisplayName, LIMITS.name).trim();
    let displayNameEn = str(b.adminDisplayNameEn, LIMITS.name).trim();
    if (!displayName && !displayNameEn) { displayName = 'Kriz Masası'; displayNameEn = 'Crisis Staff'; }
    if (!name && !nameEn) throw new HttpError(400, 'Oturum adı gerekli', 'A session name is required');
    if (!validUsername(username)) throw new HttpError(400, ...USERNAME_ERR);
    if (!validAdminPassword(b.adminPassword)) throw passwordError();
    createLimiter.hit(ip);
    // TR ve EN ad bagimsiz saklanir; gosterimde pick() bos olana duser (denetim B O-1)
    const admin = makeProfile({
      username,
      displayName,
      displayNameEn,
      role: 'admin',
      passHash: await hashPassword(b.adminPassword),
      canEdit: true,
      color: '#dc2626',
    });
    const session = newSessionData({ name, nameEn, admin, era });
    // SPEC-v29 2.2: yeni acilan bos komite il tabaninda baslar (ulke = illerinin birlesimi). Harita seti secimi
    // 'carthagerome' veya ithal edilen bir set (public/data/maps/<set>/) ise countries dosyasi o setten yuklenir;
    // borderBase forzelenmez. Set klasoru veya eksikse komite acilmaz (modern summarya sessizce donulmez).
    // Sablon ve proje dosyasi kendi ayarini tasir (sessionFromTemplate, sessionFromProject): eski dosyadan acilan
    // komite eski tabanda kalir.
    const mapSet = String(b.mapSet || '');
    if (mapSet) {
      const builtIn = MAP_SET_FILES[mapSet];
      if (!builtIn) {
        const setDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'maps', mapSet);
        if (!fs.existsSync(path.join(setDir, 'manifest.json')) || !fs.existsSync(path.join(setDir, 'countries.geojson'))) {
          throw new HttpError(400, 'Harita seti bulunamadı', 'Map set not found', { set: mapSet });
        }
      }
    }
    session.settings = normalizeSettings({
      borderBase: mapSet ? '' : BORDER_BASE_IL,
      mapSet: mapSet || undefined,
    }, session.settings);
    session.log.push({
      t: Date.now(),
      by: admin.id,
      byName: admin.displayName,
      byNameEn: admin.displayNameEn,
      action: 'session:create',
      target: session.id,
      title: session.name || session.nameEn,
      titleEn: session.nameEn || session.name,
    });
    db.add(session);
    const token = issueToken(session, admin.id);
    db.save(session.id);
    res.status(201).json(authResponse(session, admin, token));
  }));

  // Kod + kullanici adi + sifre dogrulamasi. findSession(code): oturum ya da null. accept(profile): profil bu islem icin
  // uygun mu (arsivden geri getirme yalniz Kriz Masasi). Doner: { session, profile }.
  // 21 Kasim 2026 karari: yanlis deneme hicbir sayaca yazilmaz ve kimseyi kilitlemez (yalniz bilgi satiri). Dogrulama
  // kuyruktan gecer (en cok lim.verifyParallel esli; once aglar (IPv4 adresi, IPv6 /48), sonra alt aglar ve hesaplar
  // arasinda adil sira; o agin ya da o adres+hesabin bekleyen tavani doluysa 503; genel tavanda en cok bekleyeni olan ag
  // 503 alir; sel durdugu an biter). Istemci baglantiyi kapatirsa bekleyen dogrulama kuyruktan cikar.
  async function checkCredentials(req, b, findSession, accept = () => true) {
    const ip = ipOf(req);
    const code = str(b.code, 16);
    const username = str(b.username, LIMITS.username);
    const account = `${code.trim().toUpperCase()}|${username.trim().toLowerCase()}`;
    const password = typeof b.password === 'string' ? b.password : '';
    const res = req.res;
    const gone = new AbortController();
    const onClose = () => { if (!res.writableEnded) gone.abort(); };
    if (res) res.once('close', onClose);
    let out;
    try {
      out = await loginQueue.run(account, async () => {
        if (gone.signal.aborted) return null;
        const session = await findSession(code);
        const profile = session ? findProfileByUsername(session, username) : null;
        const pwOk = await verifyPassword(password, profile ? profile.passHash : null);
        // Dogrulama surerken sifre degismis ya da giris silinmis olabilir: eski sifre o an acilmis bir giris birakmasin
        const now = pwOk ? findProfileByUsername(session, username) : null;
        const found = now && now.passHash === profile.passHash && accept(now) ? { session, profile: now } : null;
        return { found, known: { code: !!session, username: profile ? profile.username : null } };
      }, { signal: gone.signal, group: ipGroupPath(ip) });
    } catch (e) {
      if (e && e.code === 'busy') noteServer('busy');
      if (e && (e.code === 'busy' || e.code === 'aborted')) throw verifyBusy();
      if (e && e.code === 'NOMOS_UNREADABLE') throw new HttpError(423, e.message, e.messageEn);
      throw e;
    } finally {
      if (res) res.removeListener('close', onClose);
    }
    const found = out && out.found;
    if (!found) {
      const unread = out && !out.known.code ? unreadableError(code) : null;
      if (unread) throw unread;
      if (out && !gone.signal.aborted) noteWrongAttempt(code, out.known);
      if (damagedCode(code)) {
        throw new HttpError(410, 'Bu komitenin dosyası bozuk olduğu için açılamadı; şifreniz yanlış değil. Sunucuyu açan kişiye haber verin: dosya veri klasöründeki "sessions" altında ".bozuk" adıyla duruyor.',
          'This committee could not be opened because its file is damaged; your password is not wrong. Tell the person running the server: the file is kept under "sessions" in the data folder with ".bozuk" in its name.');
      }
      throw new HttpError(401, 'Oturum kodu, kullanıcı adı ya da şifre hatalı', 'The session code, username or password is incorrect');
    }
    // SPEC-v13 G-2: sifre dogru; bu IP'den bu hesaba son dakikada cok fazla basarili giris. Denetim ve artis ayni senkron
    // adimda (await yok): yaris olmaz, yanlis deneme bu sayaca hic ulasmaz.
    const okWin = loginOkSlot(`${ip}|${account}`);
    if (okWin.count >= lim.loginOkPerMinute) {
      const sec = Math.max(1, Math.ceil((okWin.start + LOGIN_OK_WINDOW_MS - monoNow()) / 1000));
      throw new HttpError(429, 'Bu hesapla bu ağdan çok sık giriş yapıldı. Bir dakika sonra yeniden deneyin.',
        'Too many sign-ins with this account from this network. Try again in a minute.', { 'Retry-After': String(sec) });
    }
    okWin.count++;
    return found;
  }

  router.post('/login', h(async (req, res) => {
    const b = isObj(req.body) ? req.body : {};
    const { session, profile } = await checkCredentials(req, b, (code) => db.getByCode(code));
    const token = issueToken(session, profile.id);
    db.save(session.id);
    res.json(authResponse(session, profile, token));
  }));

  // SPEC-v7 2: arsivdeki komiteyi geri getirir. Yalniz o komitenin Kriz Masasi bilgileriyle; girisle ayni kurallar
  // (checkCredentials: dogrulama kuyrugu, basarili giris tavani; yanlis deneme kimseyi kilitlemez),
  // yanlis bilgi giris ekraniyla ayni iki dilli 401'i alir (arsivde boyle bir kodun olup olmadigi sizmaz).
  // { code, username, password } -> giris yanitiyla ayni ({ sessionId, code, token, profile, ... })
  // Gece denetimi Y-2: sifre once arsivin kucuk meta.json'undaki Kriz Masasi ozetlerine karsi denetlenir; buyuk oturum
  // dosyasi yalniz sifre dogruysa ve eszamansiz okunur (yanlis sifre artik dosyayi okutup sunucuyu durdurmaz).
  router.post('/sessions/unarchive', h(async (req, res) => {
    const b = isObj(req.body) ? req.body : {};
    let found = null;
    const { profile: checked } = await checkCredentials(req, b, async (code) => {
      found = typeof db.findArchived === 'function' ? db.findArchived(code) : null;
      if (!found) return null;
      const admins = await db.archivedAdmins(found.id);
      return admins ? { profiles: admins } : null;
    }, (p) => p.role === 'admin');
    guardSessionCap();
    const session = await db.readArchivedAsync(found.id).catch((e) => { throw e.code === 'NOMOS_UNREADABLE' ? new HttpError(423, e.message, e.messageEn) : e; });
    // Ozet meta.json ile dosya arasinda farkliysa (elle degistirilmis arsiv) dosyadaki profil esas alinir
    const profile = session ? findProfileByUsername(session, checked.username) : null;
    if (!session || !profile || profile.role !== 'admin' || profile.passHash !== checked.passHash) {
      throw new HttpError(401, 'Oturum kodu, kullanıcı adı ya da şifre hatalı', 'The session code, username or password is incorrect');
    }
    const s = await db.restoreArchived(found.id, session).catch((e) => {
      throw new HttpError(409, e.message, e.messageEn || e.message);
    });
    const token = issueToken(s, profile.id);
    db.save(s.id);
    res.json(authResponse(s, profile, token));
  }));

  // 21 Kasim 2026 karari: bulunamayan kod hicbir sayaca yazilmaz (eskiden giris IP sayacina yaziliyordu)
  router.get('/lookup', h(async (req, res) => {
    const session = db.getByCode(str(req.query.code, 16));
    if (!session && damagedCode(str(req.query.code, 16))) throw new HttpError(410, 'Bu komitenin dosyası bozuk; açılamıyor', 'The file of this committee is damaged; it cannot be opened');
    if (!session) {
      // Kod kutusunun altindaki satir: kisa; uzun aciklama giris denenince
      const unread = typeof db.unreadable === 'function' ? db.unreadable(str(req.query.code, 16)) : '';
      if (unread === 'yes') throw new HttpError(423, 'Komitenin dosyası şu an okunamıyor; biraz sonra yeniden deneyin', 'The committee file cannot be read right now; try again shortly');
      if (unread) throw new HttpError(423, 'Bu kodla açık bir oturum bulunamadı; bir komitenin dosyası şu an okunamıyor', 'No open session was found with this code; the file of a committee cannot be read right now');
      throw new HttpError(404, 'Bu kodla bir oturum bulunamadı', 'No session was found with this code');
    }
    res.json({ sessionId: session.id, name: session.name, nameEn: session.nameEn || '' });
  }));

  router.post('/logout', h(async (req, res) => {
    const found = tokenOf(req);
    if (found) {
      revokeTokenHash(found.session, found.hash);
      db.save(found.session.id);
      if (realtime) realtime.disconnectToken(found.session.id, found.hash);
    }
    res.json({ ok: true });
  }));

  // Proje dosyasi akis olarak (gece denetimi 14 / O-2): dosya bicimi eskisinin birebir aynisi (bkz. exportParts), ama
  // butun turlar bellekte tek metne cevrilmez; her tur dosyasi okunup yaniti yazilir ve birakilir. Bellek tek tur
  // kadar kalir, V8'in en uzun metin tavani (yaklasik 512 MB) kalkar. Oturum basina ayni anda tek disa aktarma, sunucu
  // genelinde en fazla lim.exportParallel (gece dogrulamasi O-2: tek global yuva bir kisinin elinde kalabiliyordu).
  // Yuva server/route-deps.js exportSlot'tadir (SPEC-v17 2.1): sablon indirme (A) ayni yuvayi deps ile paylasir.
  const exportState = createExportState();
  const takeExportSlot = (sid, what) => exportSlot(exportState, sid, { parallel: lim.exportParallel, HttpError, what });
  router.get('/sessions/:id/export', h(async (req, res) => {
    const found = tokenOf(req);
    if (!found) throw new HttpError(401, 'Giriş gerekli', 'Sign-in required');
    if (found.session.id !== req.params.id || found.profile.role !== 'admin') {
      throw new HttpError(403, 'Proje dosyasını yalnız bu oturumun Kriz Masası indirebilir',
        'Only the Crisis Staff of this session can download the project file');
    }
    const release = takeExportSlot(found.session.id);
    try {
      await streamExport(found.session, res);
    } finally {
      release();
    }
  }));

  // SPEC-v17 2.1 (U-10, U-11): yeni rota modullerinin tek bagimlilik nesnesi. Moduller routes.js'i ice aktarmaz.
  //   exportSlot(sid, { what }) -> release()   /export ile ortak yuva; doluysa iki dilli 503 atar (metin what'a gore,
  //                                            route-deps.js EXPORT_SLOT_TEXT; verilmezse /export'un metni)
  //   loadRound(session, roundId, { sanitize, maxBytes })   server/round-data.js loadRoundData
  //   authResponse(session, profile, token), guardSessionCap(), issueToken(session, profileId), ipOf(req), tokenOf(req)
  const deps = {
    db,
    tokenOf,
    lim,
    HttpError,
    exportSlot: (sid, opts = {}) => takeExportSlot(sid, opts && opts.what),
    loadRound: (session, roundId, opts) => loadRoundData(db, session, roundId, opts),
    authResponse,
    guardSessionCap,
    issueToken,
    ipOf,
  };

  // Turun disa aktarilan hali: { id, name, nameEn, createdAt, by, auto?, data } (eski roundsForExport ile ayni bicim).
  // Eski bicimdeki tur (icerik baslikta) oldugu gibi; dosyasi olmayan ya da okunamayan tur null. Okuma
  // server/round-data.js loadRoundData'dadir (SPEC-v17 K-8); burada boyut siniri ve temizlik yok.
  async function exportRound(s, n) {
    if (!isObj(n)) return null;
    const got = await loadRoundData(db, s, n.id);
    if (!got || !got.data) return null;
    const data = got.data;
    return {
      id: n.id, name: n.name || '', nameEn: n.nameEn || '', createdAt: n.createdAt, by: n.by || '',
      ...(n.auto === true ? { auto: true } : {}),
      data,
    };
  }

  // Ust nesnenin anahtar sirasi eskisiyle ayni: format, version, exportedAt, app, sonra oturumun kendi anahtarlari
  // (tokens ve intelSalt haric; snapshots oturumdaki yerinde). JSON.stringify'in atladigi degerler (undefined,
  // fonksiyon) burada da atlanir. Doner: { head: [anahtar, json][], tail: [anahtar, json][] } (snapshots arada)
  function exportParts(s) {
    // intelSalt disari cikmaz: paylasilan proje dosyasi tahmini sayilari geri cevirmeye yaramasin (ice aktarma yenisini uretir)
    // SPEC-v14 2.1: canli geri sayimin (timer) dosyada anlami yok; ayni icerik iki indirmede ayni kalir
    // v19: bulten okundu kaydi bu komitedeki okumalardir; dosyadan acilan kopyada kimse okumamistir (ice aktarma okumaz)
    // v50: kayda donus haberi (backs) de bu komitenindir; baska komitede haber cikmasin
    const { tokens, intelSalt, timer, bulletinReads, backs, ...rest } = s;
    if (!Object.prototype.hasOwnProperty.call(rest, 'snapshots')) rest.snapshots = [];
    const doc = { format: PROJECT_FORMAT, version: PROJECT_VERSION, exportedAt: Date.now(), app: APP_NAME, ...rest };
    const head = [];
    const tail = [];
    let seen = false;
    for (const k of Object.keys(doc)) {
      if (k === 'snapshots') { seen = true; continue; }
      const json = JSON.stringify(doc[k]);
      if (json === undefined) continue;
      (seen ? tail : head).push([k, json]);
    }
    return { head, tail };
  }

  async function streamExport(s, res) {
    const rounds = Array.isArray(s.snapshots) ? s.snapshots.slice() : [];
    const { head, tail } = exportParts(s);
    const pair = ([k, json]) => `${JSON.stringify(k)}:${json}`;
    // Dosya: "{" + her head cifti ve "," + "snapshots":[ + turlar (aralarinda ",") + "]" + her tail cifti "," ile + "}"
    const fixedBytes = 1 + head.reduce((n, p) => n + Buffer.byteLength(pair(p)) + 1, 0) + Buffer.byteLength('"snapshots":[')
      + 1 + tail.reduce((n, p) => n + 1 + Buffer.byteLength(pair(p)), 0) + 1;
    // Ice aktarma govdesi { project } oldugundan pay birakilir. Siniri asan dosya geri yuklenemez: iki dilli uyari
    // dosyanin basina eklenir (istemci gosterir; ice aktarma bu alani okumaz). Boyut once tur basliklarindaki bytes
    // (tur dosyasinin boyu) ile tahmin edilir; sinira yakinsa turlar bir kez okunup kesin bayt sayilir (eskisi gibi).
    const estimate = fixedBytes + rounds.reduce((n, r) => n + (isObj(r) && Number.isFinite(r.bytes) ? r.bytes + 1 : 0), 0);
    const hasInline = rounds.some((r) => isObj(r) && isObj(r.data));
    let prefix = '{';
    if (hasInline || estimate * 1.1 + 1024 > lim.importBytes) {
      let bytes = fixedBytes;
      let count = 0;
      for (const r of rounds) {
        // v17 duzeltme R1-3: istemci gittiyse on gecis biter, yuva hemen birakilir (sablon da ayni yuvayi bekler)
        if (res.destroyed) return;
        const out = await exportRound(s, r);
        if (!out) continue;
        bytes += Buffer.byteLength(JSON.stringify(out)) + (count ? 1 : 0);
        count++;
        await new Promise((resolve) => { setImmediate(resolve); });
      }
      if (bytes + 1024 > lim.importBytes) {
        const max = sizeText(lim.importBytes);
        const warning = {
          bytes,
          limit: lim.importBytes,
          message: `Bu proje dosyası ${sizeText(bytes)}; sunucu en fazla ${max} içe aktarabilir, bu yüzden dosya bu haliyle geri yüklenemez. Eski kayıt noktalarını silip ya da kayıt noktaları olmadan yeniden indirin.`,
          messageEn: `This project file is ${sizeText(bytes)}; the server can import at most ${max}, so the file cannot be restored as it is. Delete old save points or download it again without the save points.`,
        };
        prefix = `{"tooLargeToImport":${JSON.stringify(warning)},`;
      }
    }
    res.set('Cache-Control', 'no-store');
    res.type('application/json');
    let aborted = false;
    res.once('close', () => { aborted = !res.writableFinished; });
    // Tampon dolunca bosalmasi (ya da baglantinin kapanmasi) beklenir. Bekci ilerlemeyi olcer: her lim.exportIdleMs
    // penceresinde sokete giden bayt sayisi artmadiysa istemci okumuyor sayilir; hata firlatilir, asagida baglanti kesilir
    // ve yuva birakilir (gece dogrulamasi O-2). Yavas ama okuyan baglanti buyuk parcayi bitirene kadar bekler (son
    // dogrulama O-2: tek parcanin tamamen bosalmasini beklemek yavas indirmeyi de keserdi).
    // bytesWritten tamponda bekleyeni de sayar: gercekten cekirdege gecen = bytesWritten - writableLength
    const sent = () => {
      const so = res.socket;
      if (!so || !Number.isFinite(so.bytesWritten)) return 0;
      return so.bytesWritten - (Number.isFinite(so.writableLength) ? so.writableLength : 0);
    };
    // Buyuk parca (harita, kriz turu) 64 KB'lik bayt dilimleriyle yazilir: libuv tek yazma istegini ancak tamami gidince
    // sayar, dilim olmadan yavas baglantida ilerleme gorunmezdi. Dilim baytta kesilir (metinde kesmek UTF-16 ciftini
    // bolup bozuk UTF-8 yazardi); akisin birlesimi ayni baytlardir.
    const write = async (chunk) => {
      if (Buffer.byteLength(chunk) <= EXPORT_SLICE) return writeSlice(chunk);
      const buf = Buffer.from(chunk);
      for (let i = 0; i < buf.length; i += EXPORT_SLICE) await writeSlice(buf.subarray(i, i + EXPORT_SLICE));
    };
    const writeSlice = async (chunk) => {
      if (aborted) throw new Error('istemci baglantiyi kapatti');
      if (res.write(chunk)) return;
      let last = sent();
      for (;;) {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), lim.exportIdleMs);
        try {
          await Promise.race([once(res, 'drain', { signal: ac.signal }), once(res, 'close', { signal: ac.signal })]);
          return;
        } catch (e) {
          if (!ac.signal.aborted) throw e;
          const now = sent();
          if (now > last && !aborted && !res.destroyed) { last = now; continue; }
          aborted = true;
          throw new Error('istemci okumuyor, zaman asimi');
        } finally {
          clearTimeout(timer);
          ac.abort();
        }
      }
    };
    try {
      await write(prefix + head.map((p) => `${pair(p)},`).join('') + '"snapshots":[');
      let count = 0;
      for (const r of rounds) {
        const out = await exportRound(s, r);
        if (!out) continue;
        await write((count ? ',' : '') + JSON.stringify(out));
        count++;
      }
      await write(']' + tail.map((p) => `,${pair(p)}`).join('') + '}');
      res.end();
    } catch (e) {
      // Baslik gitti: yarim dosya kalmasin, baglanti kesilir (istemci indirme hatasi gorur)
      if (!aborted) console.error(`[api] proje dosyası yazılamadı / project file could not be written: ${e.message}`);
      res.destroy();
    }
  }

  // Sinir, tavan ve sayac yukaridaki on adimda (govde ayristirilmadan once)
  router.post('/sessions/import', h(async (req, res) => {
    const viaTemplate = await templateImport(req, res, deps); if (viaTemplate) return; // SPEC-v17 A
    const b = isObj(req.body) ? req.body : {};
    let skipped = 0;
    const session = sessionFromProject(b.project, () => { skipped++; });
    guardSessionCap();
    // SPEC-v7 1.3: kriz turlarinin icerigi dosyalara yazilir, oturuma basliklar konur. Kimlik once kesinlesir.
    while (db.get(session.id)) session.id = newId('s');
    await roundsToFiles(session);
    session.log.push({
      t: Date.now(),
      by: '',
      byName: APP_NAME,
      byNameEn: APP_NAME,
      action: 'session:import',
      target: session.id,
      title: session.name || session.nameEn,
      titleEn: session.nameEn || session.name,
    });
    trimLog(session.log, LOG_MAX);
    db.add(session);
    res.status(201).json({ sessionId: session.id, code: session.code, name: session.name, nameEn: session.nameEn || '', ...(skipped ? { skipped } : {}) });
  }));

  // ---------------------------------------------------------------- bulten gorselleri (SPEC-v11 karar 11)
  // Tasarim: docs/denetim/analiz-2026-11-14/yetki.md bolum 5. Baytlar ayri dosyada (server/media.js, db.media);
  // bultende yalniz kucuk ust bilgi durur. Kimlik her zaman Authorization basligindadir: jeton adrese yazilmaz, bu
  // yuzden istemci gorseli <img src> ile degil fetch + blob ile alir (GR-2).
  //   POST   /sessions/:sid/media        ham govde (Content-Type dort gorsel turunden biri). Yalniz Kriz Masasi.
  //          X-Nomos-Media-Name: yuzde kodlu ozgun ad   X-Nomos-Media-Size: "genislik,yukseklik"
  //          X-Nomos-Media-Of: <gorselId>  -> govde o gorselin kucuk gorunumudur (yukleyen tarayici uretir)
  //          X-Nomos-Media-Clean: 1        -> tarayici konum ve cihaz bilgisini sildi (SPEC-v12 madde 8; sunucu dogrular)
  //   GET    /sessions/:sid/media/:mid   ?v=p kucuk gorunum (yoksa orijinal), ?dl=1 indirme (her zaman orijinal)
  //   DELETE /sessions/:sid/media/:mid   yalniz hicbir bultene bagli olmayan dosya (vazgecilen yukleme)
  const media = db.media || null;
  // 408'den sonra baglanti hemen kesilmez: govde kisa bir sure okunup atilir, sonra kapanir. Okunmamis veriyle kapanan
  // soket karsiya RST yollar ve istemci (ozellikle Windows) yaniti hic okuyamadan "baglanti sifirlandi" gorurdu.
  const closeLater = (req) => {
    req.resume();
    const t = setTimeout(() => { req.destroy(); }, 1000);
    if (typeof t.unref === 'function') t.unref();
  };
  const mediaBudget = { start: monoNow(), perIp: new Map() };
  const takeMediaBudget = (ip, bytes) => {
    if (monoNow() - mediaBudget.start >= 60 * 60 * 1000) {
      mediaBudget.start = monoNow();
      mediaBudget.perIp.clear();
    }
    const mine = mediaBudget.perIp.get(ip) || 0;
    if (mine + bytes > lim.mediaIpBytesPerHour) return false;
    mediaBudget.perIp.set(ip, mine + bytes);
    return true;
  };
  let mediaUploads = 0; // govdesi bellekte duran yukleme sayisi (sunucu geneli)
  const mediaUploadsBy = new Map(); // oturum -> o komitenin suren yukleme sayisi (inceleme GV-5)
  const mediaPending = new Map(); // oturum -> kabul edilmis ama henuz diske yazilmamis bayt (komite toplamina sayilir)
  // Var olmayan kimlik, baska komitenin kimligi ve gorme yetkisi olmayan tarafin istegi AYNI yaniti alir (varlik kahini yok)
  const mediaNotFound = () => new HttpError(404, 'Görsel bulunamadı', 'Image not found');
  const bulletinsWith = (s, mid) => (Array.isArray(s.bulletins) ? s.bulletins : []).filter((b) => bulletinMediaIds(b).includes(mid));

  // Bos yer tabani (guardDisk'in ilk yarisi; arsiv + cop tavani gorsel yuklemeyi durdurmaz)
  function guardMediaDisk() {
    let free = Infinity;
    try {
      if (typeof fs.statfsSync === 'function' && db.root) {
        const st = fs.statfsSync(db.root);
        free = Number(st.bavail) * Number(st.bsize);
      }
    } catch { free = Infinity; }
    if (Number.isFinite(free) && free < lim.minFreeBytes) {
      throw new HttpError(507,
        `Sunucunun diskinde yer kalmadı (en az ${sizeText(lim.minFreeBytes)} boş yer gerekli). Görsel yüklenemez; sunucuyu açan kişiye haber verin.`,
        `The server's disk is almost full (at least ${sizeText(lim.minFreeBytes)} of free space is needed). The image cannot be uploaded; tell the person running the server.`);
    }
  }

  // Yukleme on adimi: kimlik, tur, boyut, komite toplami, eszamanli istek, saatlik butce ve bos yer govde OKUNMADAN
  // once denetlenir (GR-4: kimliksiz ya da yetkisiz istemci sunucuya 15 MB'lik govde okutamaz). Sonra govde ham
  // olarak (Buffer) alinir; cok parcali form ve ek bagimlilik yok.
  router.post('/sessions/:sid/media', (req, res, next) => {
    (async () => {
      const found = tokenOf(req);
      if (!found) throw new HttpError(401, 'Giriş gerekli', 'Sign-in required');
      if (found.session.id !== req.params.sid || found.profile.role !== 'admin') {
        throw new HttpError(403, 'Görseli yalnız bu komitenin Kriz Masası yükleyebilir',
          'Only the Crisis Staff of this committee can upload images');
      }
      if (!media) throw new HttpError(503, 'Görsel deposu kapalı', 'The image store is disabled');
      const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (!MEDIA_MIMES.includes(type)) {
        throw new HttpError(415, 'Yalnız PNG, JPEG, WebP ve GIF görselleri yüklenebilir', 'Only PNG, JPEG, WebP and GIF images can be uploaded');
      }
      // Inceleme GV-4: sikistirilmis govde kabul edilmez. Butce, komite toplami ve bekleyen bayt Content-Length'e gore
      // tutulur; 565 baytlik gzip govde 500 KB'ye acilip saatlik butceyi dolaniyor, komite tavanini asiyordu.
      const encoding = String(req.headers['content-encoding'] || '').trim().toLowerCase();
      if (encoding && encoding !== 'identity') {
        throw new HttpError(415, 'Sıkıştırılmış gövde kabul edilmez; görseli olduğu gibi gönderin',
          'A compressed body is not accepted; send the image as it is');
      }
      const of = String(req.get('x-nomos-media-of') || '').trim();
      if (of && !MEDIA_ID_RE.test(of)) throw mediaNotFound();
      const max = of ? lim.mediaPreviewBytes : lim.mediaBytes;
      const lenRaw = String(req.headers['content-length'] ?? '');
      const bytes = /^\d{1,12}$/.test(lenRaw) ? Number(lenRaw) : NaN;
      if (!Number.isFinite(bytes) || bytes > max) {
        throw new HttpError(413, `Görsel çok büyük (en fazla ${sizeText(max)})`, `The image is too large (at most ${sizeText(max)})`);
      }
      if (bytes <= 0) throw new HttpError(400, 'Görsel boş', 'The image is empty');
      const sid = found.session.id;
      const used = await media.usage(sid);
      if (used.bytes + (mediaPending.get(sid) || 0) + bytes > lim.mediaTotalBytes || (!of && used.files >= lim.mediaFiles)) {
        throw new HttpError(507,
          `Bu komitenin görsel alanı doldu (en fazla ${sizeText(lim.mediaTotalBytes)}). Yer açmak için eski görselli bültenleri ya da hazır güncellemeleri silin.`,
          `This committee's image space is full (at most ${sizeText(lim.mediaTotalBytes)}). Delete old bulletins with images or prepared updates to make room.`);
      }
      guardMediaDisk();
      if (mediaUploads >= lim.mediaParallel || (mediaUploadsBy.get(sid) || 0) >= lim.mediaParallelPerSession) {
        throw new HttpError(503, 'Sunucu başka görseller yüklüyor. Biraz sonra yeniden deneyin.',
          'The server is busy with other image uploads. Try again shortly.', { 'Retry-After': '2' });
      }
      if (!takeMediaBudget(ipOf(req), bytes)) {
        throw new HttpError(429, 'Bu saat için görsel yükleme hakkı doldu. Bir saat sonra yeniden deneyin.',
          'The image upload allowance for this hour is used up. Try again in an hour.', { 'Retry-After': '3600' });
      }
      mediaUploads++;
      mediaUploadsBy.set(sid, (mediaUploadsBy.get(sid) || 0) + 1);
      mediaPending.set(sid, (mediaPending.get(sid) || 0) + bytes);
      let done = false;
      let idle = null;
      let total = null;
      const release = () => {
        if (done) return;
        done = true;
        clearTimeout(idle);
        clearTimeout(total);
        mediaUploads--;
        const mine = (mediaUploadsBy.get(sid) || 0) - 1;
        if (mine > 0) mediaUploadsBy.set(sid, mine); else mediaUploadsBy.delete(sid);
        const left = (mediaPending.get(sid) || 0) - bytes;
        if (left > 0) mediaPending.set(sid, left); else mediaPending.delete(sid);
      };
      res.once('finish', release);
      res.once('close', release);
      // Inceleme GV-5: govde okunurken mediaIdleMs boyunca hic bayt gelmezse yuva birakilir, istemciye iki dilli 408
      // gider ve baglanti kapanir (askida birakilan baglanti yuvayi dakikalarca tutamaz)
      const expire = () => {
        release();
        req.zmMediaExpired = true;
        if (!res.headersSent) {
          res.once('finish', () => { closeLater(req); });
          res.status(408).set('Connection', 'close').json({
            error: 'Görsel yüklemesi zaman aşımına uğradı; yeniden deneyin', errorEn: 'The image upload timed out; try again',
          });
        } else req.destroy();
      };
      const arm = () => {
        clearTimeout(idle);
        if (done) return;
        idle = setTimeout(expire, lim.mediaIdleMs);
        if (typeof idle.unref === 'function') idle.unref();
      };
      // SPEC-v12 madde 9: bosta kuralini asan agir cekim govde (ara ara tek bayt) yuvayi sonsuza dek tutamaz; govdenin
      // tamami lim.mediaUploadMaxMs icinde gelmezse ayni 408 ve yuva birakilir. Govde bitince sayac durur.
      total = setTimeout(expire, lim.mediaUploadMaxMs);
      if (typeof total.unref === 'function') total.unref();
      req.on('data', arm);
      req.once('end', () => { clearTimeout(idle); clearTimeout(total); });
      arm();
      req.zmMedia = { found, of, type };
      express.raw({ type: () => true, limit: max, inflate: false })(req, res, next);
    })().catch(next);
  }, h(async (req, res) => {
    if (req.zmMediaExpired) return; // sure doldu, 408 gitti: geciken govde yazilmaz
    const { found, of, type } = req.zmMedia;
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) throw new HttpError(400, 'Görsel boş', 'The image is empty');
    // Tur govdenin ilk baytlarindan okunur (GR-3): baslik ne derse desin SVG, HTML, HEIC, BMP, TIFF, PDF gecmez
    const real = sniffImage(buf);
    if (!real || real !== type) {
      throw new HttpError(415, 'Dosya bir PNG, JPEG, WebP ya da GIF görseli değil ya da türü bildirilenle uyuşmuyor',
        'The file is not a PNG, JPEG, WebP or GIF image, or its type does not match the declared one');
    }
    // Govde okunurken komite kapanmis (arsiv, silme) ya da profil degismis olabilir: taze bak
    const sid = found.session.id;
    const live = db.get(sid);
    if (!live || !Array.isArray(live.profiles) || !live.profiles.some((p) => p.id === found.profile.id && p.role === 'admin')) {
      throw new HttpError(403, 'Görseli yalnız bu komitenin Kriz Masası yükleyebilir', 'Only the Crisis Staff of this committee can upload images');
    }
    try {
      if (of) {
        // Bultene baglanmis gorselin ust bilgisi bultende durur: kucuk gorunum yayindan once gelmeli
        if (bulletinsWith(live, of).length) {
          throw new HttpError(409, 'Bu görsel bir bültene bağlı; küçük görünümü değiştirilemez',
            'This image is attached to a bulletin; its preview cannot be changed');
        }
        const preview = await media.writePreview(sid, of, buf);
        res.status(201).json({ of, preview });
        return;
      }
      let name = '';
      try { name = decodeURIComponent(String(req.get('x-nomos-media-name') || '').slice(0, 1200)); } catch { name = ''; }
      const dim = /^(\d{1,5}),(\d{1,5})$/.exec(String(req.get('x-nomos-media-size') || '').trim());
      // SPEC-v12 madde 8: yukleyen tarayici konum ve cihaz bilgisini sildiyse soyler; depo dosyayi yeniden tarar
      const clean = String(req.get('x-nomos-media-clean') || '').trim() === '1';
      const head = await media.write(sid, media.newId(), buf, { name, w: dim ? Number(dim[1]) : 0, h: dim ? Number(dim[2]) : 0, clean });
      res.status(201).json({ media: head });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (e && e.code === 'NOMOS_MEDIA_LOCKED') throw new HttpError(503, e.message, e.messageEn);
      if (e && e.code === 'NOMOS_MEDIA_MISSING') throw mediaNotFound();
      if (e && e.code === 'EEXIST') throw new HttpError(409, 'Bu görselin küçük görünümü zaten var', 'This image already has a preview');
      console.error(`[gorsel] ${sid}: yazılamadı / could not be written: ${e && e.message}`);
      throw new HttpError(500, 'Görsel diske yazılamadı', 'The image could not be written to disk');
    }
  }));

  // Sinirlar ve komitenin kullanimi: yazma kutusu dosyayi yuklemeden once boyutunu buna gore denetler. Yalniz Kriz Masasi.
  router.get('/sessions/:sid/media', h(async (req, res) => {
    const found = requireAdmin(req);
    if (found.session.id !== req.params.sid) {
      throw new HttpError(403, 'Bu işlem yalnız bu komitenin Kriz Masası içindir', 'This operation is for the Crisis Staff of this committee only');
    }
    const used = media ? await media.usage(found.session.id) : { bytes: 0, files: 0 };
    res.set('Cache-Control', 'no-store');
    res.json({ maxBytes: lim.mediaBytes, totalBytes: lim.mediaTotalBytes, perBulletin: BULLETIN_MEDIA_MAX, usedBytes: used.bytes, files: used.files });
  }));

  // Sunum. Suzme bultenin gorunurlugunden (shared/visibility.js viewOfBulletin): gorseli tasiyan bulteni goremeyen
  // taraf adresi bilse de alamaz. Hicbir bultene bagli olmayan (henuz yayinlanmamis) dosyayi yalniz Kriz Masasi alir.
  // Yanit basliklari genel politikadan bagimsizdir (GR-3): tur diskteki dosyanin ilk baytlarindan gelen dort sabit
  // degerden biridir, nosniff, yanita ozel "default-src 'none'; sandbox" (genel CSP kapali olsa da) ve yalniz ayni
  // kokenden gomulebilme. Govde akisla gider, bellege alinmaz.
  router.get('/sessions/:sid/media/:mid', h(async (req, res) => {
    res.set('Cache-Control', 'private, no-cache');
    const found = tokenOf(req);
    if (!found) throw new HttpError(401, 'Giriş gerekli', 'Sign-in required');
    const { sid, mid } = req.params;
    if (!media || found.session.id !== sid || !MEDIA_ID_RE.test(mid)) throw mediaNotFound();
    const bound = bulletinsWith(found.session, mid);
    const seen = bound.find((b) => !!viewOfBulletin(found.profile, b));
    if (bound.length ? !seen : found.profile.role !== 'admin') throw mediaNotFound();
    const download = req.query.dl === '1';
    let file = req.query.v === 'p' && !download ? await media.open(sid, mid, { preview: true }) : null;
    const isPreview = !!file;
    if (!file) file = await media.open(sid, mid);
    if (!file) throw mediaNotFound();
    const etag = `"${mid}${isPreview ? '.p' : ''}"`;
    let name = '';
    if (download) {
      const meta = seen ? seen.media.find((m) => m.id === mid) : (await media.stat(sid, [mid]))[mid];
      // uzanti her zaman diskteki dosyanin turunden: rapor.html adiyla yuklenen PNG rapor.png olarak iner
      name = mediaFileName(meta ? meta.name : '', file.mime);
    }
    res.set({
      'Content-Type': file.mime,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Disposition': contentDisposition(name, download),
      ETag: etag,
    });
    // Icerik degismez (kimlik = icerik): kosullu istek kimlik ve gorunurluk denetiminden SONRA 304 alir
    const inm = String(req.headers['if-none-match'] || '');
    if (inm && inm.split(',').some((x) => x.trim().replace(/^W\//, '') === etag)) { res.status(304).end(); return; }
    res.set('Content-Length', String(file.bytes));
    await new Promise((resolve) => {
      pipeline(fs.createReadStream(file.file), res, (err) => {
        if (err && !res.destroyed) res.destroy();
        resolve();
      });
    });
  }));

  router.delete('/sessions/:sid/media/:mid', h(async (req, res) => {
    const found = requireAdmin(req);
    const { sid, mid } = req.params;
    if (found.session.id !== sid) {
      throw new HttpError(403, 'Görseli yalnız bu komitenin Kriz Masası silebilir', 'Only the Crisis Staff of this committee can delete images');
    }
    if (!media || !MEDIA_ID_RE.test(mid)) throw mediaNotFound();
    if (bulletinsWith(found.session, mid).length) {
      throw new HttpError(409, 'Bu görsel bir bültene bağlı; önce bültenden çıkarın', 'This image is attached to a bulletin; remove it from the bulletin first');
    }
    // SPEC-v16 6: hazir guncellemedeki gorsel de korunur (paket silinince ya da gorsel cikarilinca sunucu siler)
    if (preparedMediaIds(found.session).includes(mid)) {
      throw new HttpError(409, 'Bu görsel bir hazır güncellemede; önce oradan çıkarın', 'This image is in a prepared update; remove it from there first');
    }
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, removed: await media.remove(sid, [mid]) });
  }));

  // ---------------------------------------------------------------- gorsel yedegi (SPEC-v12 bolum 3 madde 7)
  // Proje dosyasi gorsel baytlarini tasimaz; Kriz Masasi onlari ayri bir arsiv olarak indirir ve proje dosyasindan
  // acilan yeni komitede geri yukler. Bicim ve dogrulama: server/media-archive.js (sikistirmasiz ZIP + manifest).
  //   GET  /sessions/:sid/media-archive   bultenlere bagli gorseller ve kucuk gorunumleri, akisla
  //   POST /sessions/:sid/media-archive   ham govde (application/zip): arsiv dogrulanir, gorseller diske yazilir ve
  //                                        bultenlere geri baglanir (yalniz gorselden olusan bulten yeniden kurulur)
  // Ikisi de yalniz bu komitenin Kriz Masasi icindir; kimlik Authorization basligindadir. Sunum yolu (GET .../media/:mid)
  // ve gorunurluk suzmesi degismez: geri baglanan gorsel yine bultenin gorunurlugunden suzulur.
  let archiveDownloads = 0;
  const archiveDownloading = new Set();
  let archiveRestores = 0;
  const archiveRestoring = new Set(); // geri yukleme suren komiteler (G-5: komite basina tek yuva)
  const ARCHIVE_SLACK = 4 * 1024 * 1024; // manifest ve basliklar icin pay
  const restoreBudget = { start: monoNow(), perIp: new Map() };
  const takeRestoreBudget = (ip, bytes) => {
    const cap = lim.mediaRestoreIpBytesPerHour > 0 ? lim.mediaRestoreIpBytesPerHour : Math.max(1024 * 1024 * 1024, 2 * lim.mediaTotalBytes);
    if (monoNow() - restoreBudget.start >= 60 * 60 * 1000) {
      restoreBudget.start = monoNow();
      restoreBudget.perIp.clear();
    }
    const mine = restoreBudget.perIp.get(ip) || 0;
    if (mine + bytes > cap) return false;
    restoreBudget.perIp.set(ip, mine + bytes);
    return true;
  };
  const archiveHttpError = (e) => new HttpError(e.status || 400, e.message, e.messageEn);
  const archiveAdmin = (req, tr, en) => {
    const found = tokenOf(req);
    if (!found) throw new HttpError(401, 'Giriş gerekli', 'Sign-in required');
    if (found.session.id !== req.params.sid || found.profile.role !== 'admin') throw new HttpError(403, tr, en);
    if (!media) throw new HttpError(503, 'Görsel deposu kapalı', 'The image store is disabled');
    return found;
  };

  router.get('/sessions/:sid/media-archive', h(async (req, res) => {
    const found = archiveAdmin(req, 'Görsel yedeğini yalnız bu komitenin Kriz Masası indirebilir',
      'Only the Crisis Staff of this committee can download the image backup');
    const sid = found.session.id;
    if (archiveDownloading.has(sid) || archiveDownloads >= lim.mediaArchiveParallel) {
      throw new HttpError(503, 'Sunucu başka bir görsel yedeği hazırlıyor. Biraz sonra yeniden deneyin.',
        'The server is preparing another image backup. Try again shortly.', { 'Retry-After': '10' });
    }
    archiveDownloads++;
    archiveDownloading.add(sid);
    try {
      await streamMediaArchive(found.session, res);
    } finally {
      archiveDownloads--;
      archiveDownloading.delete(sid);
    }
  }));

  // Once her dosyanin boyutu, CRC32'si ve sha256 ozeti alinir (manifest arsivin ilk dosyasidir), sonra dosyalar
  // akisla yazilir; bellege yalniz manifest girer. Dosyasi diskte olmayan gorsel yedege girmez.
  async function streamMediaArchive(s, res) {
    const sid = s.id;
    const now = Date.now();
    const files = []; // [{ name, size, crc, file | data }]
    const list = [];
    const bulletins = [];
    const kept = new Set();
    for (const b of Array.isArray(s.bulletins) ? s.bulletins.slice() : []) {
      const ids = [];
      for (const m of isObj(b) && Array.isArray(b.media) ? b.media : []) {
        if (!isObj(m) || typeof m.id !== 'string' || !MEDIA_ID_RE.test(m.id) || kept.has(m.id)) continue;
        const orig = await media.open(sid, m.id);
        if (!orig) continue;
        const oh = await hashFile(orig.file);
        const rec = { id: m.id, mime: orig.mime, name: m.name, bytes: oh.bytes, sha256: oh.sha256, w: m.w, h: m.h };
        if (m.clean === true) rec.clean = true;
        files.push({ name: originalEntryName(m.id, orig.mime), size: oh.bytes, crc: oh.crc, file: orig.file });
        const pv = await media.open(sid, m.id, { preview: true });
        if (pv) {
          const ph = await hashFile(pv.file);
          rec.preview = { mime: pv.mime, bytes: ph.bytes, sha256: ph.sha256 };
          files.push({ name: previewEntryName(m.id, pv.mime), size: ph.bytes, crc: ph.crc, file: pv.file });
        }
        kept.add(m.id);
        list.push(rec);
        ids.push(m.id);
      }
      if (ids.length) {
        bulletins.push({
          id: b.id, media: ids, text: !!String(b.text || '').trim(), createdAt: b.createdAt, updatedAt: b.updatedAt, visibility: b.visibility,
        });
      }
    }
    if (!list.length) throw new HttpError(404, 'Bu komitede yedeklenecek bülten görseli yok', 'This committee has no bulletin images to back up');
    const manifest = Buffer.from(JSON.stringify({
      format: ARCHIVE_FORMAT, version: ARCHIVE_VERSION, exportedAt: now, app: APP_NAME, media: list, bulletins,
    }));
    const all = [{ name: MANIFEST_NAME, size: manifest.length, crc: crc32(manifest), data: manifest }, ...files];
    let layout;
    try {
      layout = zipLayout(all); // 4 GB ustu: iki dilli acik hata, hicbir bayt gitmeden
    } catch (e) {
      throw e instanceof ArchiveError ? archiveHttpError(e) : e;
    }
    res.status(200).set({
      'Content-Type': 'application/zip',
      'Content-Length': String(layout.total),
      'Content-Disposition': 'attachment; filename="nomos-map-gorseller.zip"',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    async function* chunks() {
      for (const f of all) {
        yield zipLocalHeader(f.name, f.size, f.crc, now);
        if (f.data) { yield f.data; continue; }
        let n = 0;
        for await (const chunk of fs.createReadStream(f.file)) {
          n += chunk.length;
          if (n > f.size) throw new Error('gorsel dosyasi indirme sirasinda degisti');
          yield chunk;
        }
        if (n !== f.size) throw new Error('gorsel dosyasi indirme sirasinda degisti');
      }
      yield zipCentral(layout.entries, now, layout.centralAt);
    }
    // Bekci (proje dosyasi indirmesiyle ayni olcu): bir pencere boyunca sokete hic bayt gecmediyse istemci okumuyor
    // sayilir, baglanti kesilir ve yuva birakilir
    const sent = () => {
      const so = res.socket;
      if (!so || !Number.isFinite(so.bytesWritten)) return 0;
      return so.bytesWritten - (Number.isFinite(so.writableLength) ? so.writableLength : 0);
    };
    let last = -1;
    const watch = setInterval(() => {
      const n = sent();
      if (n <= last && !res.destroyed) res.destroy();
      last = n;
    }, lim.exportIdleMs);
    if (typeof watch.unref === 'function') watch.unref();
    try {
      await new Promise((resolve) => {
        pipeline(Readable.from(chunks()), res, (err) => {
          // baslik gitti: yarim arsiv kalmasin, baglanti kesilir (istemci indirme hatasi gorur)
          if (err && !res.destroyed) res.destroy();
          resolve();
        });
      });
    } finally {
      clearInterval(watch);
    }
  }

  // Canli oturumda arsivdeki hangi gorsel hangi bultene baglanabilir? Senkron, diske dokunmaz.
  // available: null (on plan: hepsi yazilabilir sayilir) ya da Map<gorselId, ust bilgi> (yalniz diskte hazir olanlar).
  // Kurallar: bulten bu komitede duruyorsa gorseller ona eklenir (en fazla BULLETIN_MEDIA_MAX, var olanlarin ardina);
  // yoksa ve yalniz gorselden olusuyorduysa (proje ice aktarma dusurmustu) yeniden kurulur; notu olan ama bu
  // komitede bulunmayan bultenin gorselleri atlanir. Baska bultene bagli kimlige dokunulmaz.
  function planMediaRestore(s, manifest, available) {
    const list = Array.isArray(s.bulletins) ? s.bulletins : [];
    const boundTo = new Map();
    for (const b of list) for (const id of bulletinMediaIds(b)) boundTo.set(id, b.id);
    const byId = new Map(list.map((b) => [b.id, b]));
    const actions = [];
    let already = 0;
    let skipped = 0;
    let room = BULLETINS_MAX - list.length;
    for (const mb of manifest.bulletins) {
      const live = byId.get(mb.id);
      const free = [];
      for (const id of mb.media) {
        if (boundTo.get(id) === mb.id) { already++; continue; }
        if (boundTo.has(id) || (available && !available.has(id))) { skipped++; continue; }
        free.push(id);
      }
      if (!free.length) continue;
      if (live) {
        const add = free.slice(0, Math.max(0, BULLETIN_MEDIA_MAX - bulletinMediaIds(live).length));
        skipped += free.length - add.length;
        if (add.length) actions.push({ id: mb.id, create: null, add });
      } else if (!mb.text && room > 0) {
        room--;
        actions.push({ id: mb.id, create: mb, add: free });
      } else {
        skipped += free.length;
      }
    }
    return { actions, already, skipped };
  }

  const liveAdmin = (sid, profileId) => {
    const live = db.get(sid);
    return live && Array.isArray(live.profiles) && live.profiles.some((p) => p.id === profileId && p.role === 'admin') ? live : null;
  };

  // Dogrulanmis arsivi komiteye uygular. Doner: { ok, restored, bulletins, created, already, skipped }
  async function applyMediaArchive(found, checked, fh) {
    const sid = found.session.id;
    const { manifest, entries } = checked;
    const denied = () => new HttpError(403, 'Görsel yedeğini yalnız bu komitenin Kriz Masası yükleyebilir',
      'Only the Crisis Staff of this committee can upload the image backup');
    const first = liveAdmin(sid, found.profile.id);
    if (!first) throw denied();
    const wanted = planMediaRestore(first, manifest, null).actions.flatMap((a) => a.add);
    const ready = new Map(); // gorselId -> bultene girecek ust bilgi
    const toWrite = [];
    for (const id of wanted) {
      const m = manifest.media.get(id);
      const on = await media.open(sid, id);
      if (!on) { toWrite.push(m); continue; }
      // ayni kimlikte dosya zaten var (yarida kalmis onceki geri yukleme): icerik ayniysa kullanilir, degilse dokunulmaz
      const have = await hashFile(on.file);
      const head = have.sha256 === m.sha256 ? (await media.stat(sid, [id]))[id] : null;
      if (head) ready.set(id, head);
    }
    const need = toWrite.reduce((n, m) => n + m.bytes + (m.preview ? m.preview.bytes : 0), 0);
    const used = await media.usage(sid);
    if (used.bytes + (mediaPending.get(sid) || 0) + need > lim.mediaTotalBytes || used.files + toWrite.length > lim.mediaFiles) {
      throw new HttpError(507,
        `Bu komitenin görsel alanı doldu (en fazla ${sizeText(lim.mediaTotalBytes)}). Yer açmak için eski görselli bültenleri silin.`,
        `This committee's image space is full (at most ${sizeText(lim.mediaTotalBytes)}). Delete old bulletins with images to make room.`);
    }
    const written = [];
    mediaPending.set(sid, (mediaPending.get(sid) || 0) + need);
    try {
      for (const m of toWrite) {
        const buf = await readEntry(fh, entries.get(originalEntryName(m.id, m.mime)));
        const small = m.preview ? await readEntry(fh, entries.get(previewEntryName(m.id, m.preview.mime))) : null;
        const head = await media.restore(sid, m.id, buf, { name: m.name, w: m.w, h: m.h, clean: m.clean }, small);
        written.push(m.id);
        ready.set(m.id, head);
      }
    } catch (e) {
      await media.remove(sid, written).catch(() => {});
      if (e && e.code === 'NOMOS_MEDIA_LOCKED') throw new HttpError(503, e.message, e.messageEn);
      console.error(`[gorsel] ${sid}: yedekten yazılamadı / could not be written from the backup: ${e && e.message}`);
      throw new HttpError(500, 'Görseller diske yazılamadı; hiçbir şey değişmedi', 'The images could not be written to disk; nothing changed');
    } finally {
      const left = (mediaPending.get(sid) || 0) - need;
      if (left > 0) mediaPending.set(sid, left); else mediaPending.delete(sid);
    }
    // Baglama: tek senkron adim. Dosyalar yazilirken komite degismis olabilir: plan canli durumla yeniden kurulur.
    const live = liveAdmin(sid, found.profile.id);
    if (!live) {
      await media.remove(sid, written).catch(() => {});
      throw denied();
    }
    const plan = planMediaRestore(live, manifest, ready);
    const profileIds = new Set(live.profiles.map((p) => p.id));
    const groupIds = new Set((Array.isArray(live.groups) ? live.groups : []).map((g) => g.id));
    const bound = new Set();
    let created = 0;
    let next = Array.isArray(live.bulletins) ? live.bulletins.slice() : [];
    for (const a of plan.actions) {
      const heads = a.add.map((id) => ready.get(id));
      if (a.create) {
        // yalniz gorselden olusan bulten: zamani ve gorunurlugu yedekten; gorunurluk listeleri bu komitenin taraf ve
        // gruplarina gore temizlenir
        const nb = normalizeBulletin({ id: a.id, text: '', createdAt: a.create.createdAt, updatedAt: a.create.updatedAt, visibility: a.create.visibility, media: heads });
        if (!nb) continue;
        const at = next.findIndex((b) => (b.createdAt || 0) > nb.createdAt);
        next.splice(at < 0 ? next.length : at, 0, pruneBulletinVisibility(nb, profileIds, groupIds));
        created++;
        for (const m of nb.media) bound.add(m.id);
      } else {
        // var olan bulten: yalniz media alani degisir (updatedAt oynamaz; bulten "duzenlendi" gorunmez)
        next = next.map((b) => {
          if (b.id !== a.id) return b;
          const list = normalizeMediaList([...(Array.isArray(b.media) ? b.media : []), ...heads]);
          for (const m of list) if (a.add.includes(m.id)) bound.add(m.id);
          return { ...b, media: list };
        });
      }
    }
    const touched = plan.actions.filter((a) => a.add.some((id) => bound.has(id))).length;
    if (bound.size) {
      const before = captureState(live);
      live.bulletins = next;
      live.rev = (Number.isFinite(live.rev) ? live.rev : 0) + 1;
      db.save(sid);
      // herkese tam durum: delegeye yine filterStateFor suzer (gorunurluk degismedi, gizli veri gitmez); gorseller yalniz gormedigi
      // bultene baglandiysa hic ileti gitmez (SPEC-v40 5)
      if (realtime && typeof realtime.broadcastState === 'function') realtime.broadcastState(sid, before);
    }
    // yazilip baglanamayan dosya (o arada bulten silindi) diskte kalmaz
    const orphans = written.filter((id) => !bound.has(id));
    if (orphans.length) await media.remove(sid, orphans).catch(() => {});
    return { ok: true, restored: bound.size, bulletins: touched, created, already: plan.already, skipped: plan.skipped };
  }

  // Kimlik, tur, boyut, eszamanli istek ve butce govde okunmadan once denetlenir (yukleme yoluyla ayni sira). Govde
  // bellege alinmaz: komitenin gorsel klasorunde gecici dosyaya akar, dogrulama o dosyadan yapilir, dosya her
  // durumda silinir (yarim kalan .tmp'yi gunluk supurme de toplar).
  router.post('/sessions/:sid/media-archive', h(async (req, res) => {
    const found = archiveAdmin(req, 'Görsel yedeğini yalnız bu komitenin Kriz Masası yükleyebilir',
      'Only the Crisis Staff of this committee can upload the image backup');
    const sid = found.session.id;
    const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/zip') {
      throw new HttpError(415, 'Görsel yedeği bir .zip dosyası olmalı', 'The image backup must be a .zip file');
    }
    const encoding = String(req.headers['content-encoding'] || '').trim().toLowerCase();
    if (encoding && encoding !== 'identity') {
      throw new HttpError(415, 'Sıkıştırılmış gövde kabul edilmez; dosyayı olduğu gibi gönderin', 'A compressed body is not accepted; send the file as it is');
    }
    const max = Math.min(ZIP_MAX_BYTES, lim.mediaTotalBytes + ARCHIVE_SLACK);
    const lenRaw = String(req.headers['content-length'] ?? '');
    const bytes = /^\d{1,12}$/.test(lenRaw) ? Number(lenRaw) : NaN;
    if (!Number.isFinite(bytes) || bytes > max) {
      throw new HttpError(413, `Görsel yedeği çok büyük (en fazla ${sizeText(max)})`, `The image backup is too large (at most ${sizeText(max)})`);
    }
    if (bytes <= 0) throw new HttpError(400, 'Görsel yedeği boş', 'The image backup is empty');
    if (!media.writable()) {
      throw new HttpError(503, 'Veri klasörü bu sunucunun değil; görsel diske yazılamaz', 'The data folder is not held by this server; the image cannot be written to disk');
    }
    guardMediaDisk();
    if (archiveRestoring.has(sid)) {
      throw new HttpError(503, 'Bu komite için bir görsel yedeği zaten yükleniyor. Bitince yeniden deneyin.',
        'An image backup is already being uploaded for this committee. Try again when it finishes.', { 'Retry-After': '10' });
    }
    if (archiveRestores >= lim.mediaArchiveParallel) {
      throw new HttpError(503, 'Sunucu başka bir görsel yedeği yüklüyor. Biraz sonra yeniden deneyin.',
        'The server is busy with another image backup. Try again shortly.', { 'Retry-After': '10' });
    }
    if (!takeRestoreBudget(ipOf(req), bytes)) {
      throw new HttpError(429, 'Bu saat için görsel yedeği yükleme hakkı doldu. Bir saat sonra yeniden deneyin.',
        'The image backup allowance for this hour is used up. Try again in an hour.', { 'Retry-After': '3600' });
    }
    archiveRestores++;
    archiveRestoring.add(sid);
    let tmp = '';
    let fh = null;
    let idle = null;
    let total = null;
    let pace = null;
    try {
      const dir = media.dirOf(sid);
      await fsp.mkdir(dir, { recursive: true });
      tmp = path.join(dir, `yedek-${crypto.randomBytes(8).toString('hex')}.tmp`);
      // 30 saniye bosta kurali ve toplam sure tavani (yukleme yoluyla ayni 408)
      let timedOut = false;
      let stopWrite = () => {};
      const expire = () => {
        if (timedOut) return;
        timedOut = true;
        stopWrite(); // gecici dosyaya yazma hemen durur; govde closeLater ile okunup atilir
        if (!res.headersSent) {
          res.once('finish', () => { closeLater(req); });
          res.status(408).set('Connection', 'close').json({
            error: 'Görsel yedeğinin yüklenmesi zaman aşımına uğradı; yeniden deneyin', errorEn: 'The image backup upload timed out; try again',
          });
        } else req.destroy();
      };
      const arm = () => {
        clearTimeout(idle);
        if (timedOut) return;
        idle = setTimeout(expire, lim.mediaIdleMs);
        if (typeof idle.unref === 'function') idle.unref();
      };
      total = setTimeout(expire, lim.mediaRestoreMaxMs);
      if (typeof total.unref === 'function') total.unref();
      // G-5: bosta kurali damla damla gelen govdeyi yakalamaz (her 20 sn'de bir bayt). Ilk sureden sonra ortalama hiz
      // esigin altindaysa yukleme zaman asimina ugrar ve yuva bosalir.
      let received = 0;
      const started = monoNow();
      const minBps = Number(lim.mediaRestoreMinBps) || 0;
      if (minBps > 0) {
        const grace = Math.max(0, Number(lim.mediaRestoreGraceMs) || 0);
        pace = setInterval(() => {
          const ms = monoNow() - started;
          if (ms >= grace && received < (minBps * ms) / 1000 && received < bytes) expire();
        }, Math.max(50, Math.min(5000, Math.floor(grace / 6) || 50)));
        if (typeof pace.unref === 'function') pace.unref();
      }
      const count = (chunk) => { received += chunk.length; };
      req.on('data', count);
      req.on('data', arm);
      arm();
      try {
        // pipeline yerine elle: sure dolunca govde soketi yikilmadan dosyadan ayrilir (closeLater yaniti ulastirir)
        const ws = fs.createWriteStream(tmp, { flags: 'wx' });
        await new Promise((resolve, reject) => {
          let settled = false;
          const finish = (err) => {
            if (settled) return;
            settled = true;
            if (!err) { resolve(); return; }
            // dosya tutamaci kapanmadan silinemez (Windows): kapaninca reddedilir
            req.unpipe(ws);
            if (ws.closed) reject(err); else { ws.once('close', () => reject(err)); ws.destroy(); }
          };
          stopWrite = () => finish(new Error('sure doldu'));
          ws.once('finish', () => finish());
          ws.once('error', finish);
          req.once('error', finish);
          req.once('close', () => { if (!req.complete) finish(new Error('govde yarim kaldi')); });
          req.pipe(ws);
        });
      } catch {
        if (timedOut || res.headersSent) return;
        res.once('finish', () => { closeLater(req); });
        throw new HttpError(400, 'Görsel yedeği yüklenemedi; yeniden deneyin', 'The image backup could not be uploaded; try again');
      } finally {
        clearTimeout(idle);
        clearTimeout(total);
        clearInterval(pace);
        req.off('data', arm);
        req.off('data', count);
      }
      if (timedOut) return;
      const st = await fsp.stat(tmp);
      fh = await fsp.open(tmp, 'r');
      let checked;
      try {
        checked = await verifyArchive(fh, st.size,
          { mediaBytes: lim.mediaBytes, mediaPreviewBytes: lim.mediaPreviewBytes, mediaFiles: lim.mediaFiles },
          { sniff: sniffImage, sizeText });
      } catch (e) {
        throw e instanceof ArchiveError ? archiveHttpError(e) : e;
      }
      const result = await applyMediaArchive(found, checked, fh);
      // gecici dosya yanittan once silinir (yanit geldiginde klasorde artik yoktur)
      await fh.close().catch(() => {});
      fh = null;
      await fsp.unlink(tmp).catch(() => {});
      tmp = '';
      res.set('Cache-Control', 'no-store');
      res.json(result);
    } finally {
      clearTimeout(idle);
      clearTimeout(total);
      clearInterval(pace);
      archiveRestores--;
      archiveRestoring.delete(sid);
      if (fh) await fh.close().catch(() => {});
      if (tmp) await fsp.unlink(tmp).catch(() => {});
    }
  }));

  // Admin: tum My Maps ikonlarini cevrimdisi kullanim icin onbellege al -> { total, cached, failed }
  router.post('/mymaps/prefetch', h(async (req, res) => {
    requireAdmin(req);
    if (!mymaps) throw new HttpError(503, 'İkon vekili kapalı', 'The icon proxy is disabled');
    res.set('Cache-Control', 'no-store');
    res.json(await mymaps.prefetchAll());
  }));

  // SPEC-v17: kollarin rotalari (her kol yalniz kendi modulune yazar; burasi iskeletindir)
  registerTemplateRoutes(router, deps); // SPEC-v17 A

  registerRoundReadRoutes(router, deps); // SPEC-v17 B

  registerChronicleRoutes(router, deps); // SPEC-v17 C

  registerGovTrackRoutes(router, deps); // SPEC-v44 3.1
  registerLandRoutes(router, deps); // SPEC-v46 2

  router.use((req, res) => {
    res.status(404).json({ error: 'Böyle bir uç yok', errorEn: 'No such endpoint' });
  });

  // Hata yakalayici: istemciye yalniz guvenli, iki dilli mesaj gider
  // eslint-disable-next-line no-unused-vars
  router.use((err, req, res, next) => {
    if (res.headersSent) { res.destroy(); return; }
    if (err instanceof HttpError) {
      if (err.headers) res.set(err.headers);
      res.status(err.status).json({ error: err.message, errorEn: err.messageEn });
      return;
    }
    // JSON hatasinin kendi kodu da 400'dur: genel 400'den once gelir (v49 F-5)
    if (err && err.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Geçersiz JSON', errorEn: 'Invalid JSON' });
      return;
    }
    // Bozuk yuzde kodlamasi (/api/sessions/%E0/export): Express URIError'a status 400 koyar (gece denetimi 10)
    if (err instanceof URIError || (err && (err.status === 400 || err.statusCode === 400))) {
      res.status(400).json({ error: 'Geçersiz istek', errorEn: 'Bad request' });
      return;
    }
    if (err && err.type === 'entity.too.large') {
      const max = sizeText(Number(err.limit) || lim.bodyBytes);
      res.status(413).json({ error: `İstek çok büyük (en fazla ${max})`, errorEn: `The request is too large (at most ${max})` });
      return;
    }
    // v49 T-7: oteki 4xx hatalari (taninmayan karakter kumesi ya da sikistirma 415, yarim govde 400) kendi koduyla, yigin izi yazmadan
    const status = Number(err && (err.status || err.statusCode));
    if (status >= 400 && status < 500) {
      const type = status === 415;
      res.status(status).json({ error: type ? 'İstek gövdesinin biçimi desteklenmiyor' : 'Geçersiz istek', errorEn: type ? 'The format of the request body is not supported' : 'Bad request' });
      return;
    }
    console.error('[api] beklenmeyen hata:', err);
    res.status(500).json({ error: 'Sunucu hatası', errorEn: 'Server error' });
  });

  router.loginQueue = loginQueue;
  return router;
}
