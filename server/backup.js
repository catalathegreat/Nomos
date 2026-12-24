// Zorby Map otomatik yedekleri (SPEC-v3 5): data/backups/<sessionId>/<zaman>.json
//
// - Degisiklik olan her oturum icin BACKUP_INTERVAL_MS'de (10 dk) bir yedek alinir; sunucu kapanirken de bir kez.
// - Saklama: son 24 saat butun yedekler (10 dakikalik), 24 saat - 7 gun arasi her saatin en yenisi, 7 gunden eskiler silinir.
//   En yeni BACKUP_KEEP_MIN yedek yasina bakilmadan kalir (v49 T-9): iki haftalik aradan ya da saat degisikliginden sonraki ilk
//   degisiklik donulecek butun eski halleri silmesin. Sayi 100 dakikada dolar: bir gunden uzun aradan onceki son yedek, aradan
//   sonraki ilk yedek BACKUP_BREAK_KEEP_MS'i doldurana kadar kalir (v49 F-9). Ara basina en cok iki dosya; araliksiz calisan
//   komitede hic artmaz.
// - Dosya bicimi: { format, version, createdAt, itemCount, rev, sessionId, session: { ad, ayarlar, profiller,
//   gruplar, kriz turu basliklari, istihbarat sirri }, data: { layers, items, countries, palette, factions, relations, unitTypes, battles, balance } }.
//   Giris jetonlari, kriz turlarinin icerigi ve gunluk yedege girmez. Tur dosyalari (<dataDir>/snapshots, SPEC-v7 1.3)
//   degismez, yedege kopyalanmaz; bozuk oturum yedekten kurulunca (server/db.js) basliklar buradan gelir.
//   Geri yukleme (backup:restore op'u) yalniz data kismini oturuma koyar; session kismi elle kurtarma icindir.
// - Yedek kimligi dosya adidir: UTC "YYYYMMDD-HHmmss-SSS" (ops.js BACKUP_ID_RE).
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { renameWithRetry, writeFileSynced } from './db.js';
import { readTextRetry } from './read-retry.js';
import { BACKUP_ID_RE } from './ops.js';
import { headerOnly } from './snapshots.js';
import { normalizeGameDate, normalizeConditions } from '../shared/schema.js';

export const BACKUP_FORMAT = 'zorby-map-backup';
export const BACKUP_INTERVAL_MS = 10 * 60 * 1000;
export const BACKUP_KEEP_ALL_MS = 24 * 60 * 60 * 1000;
export const BACKUP_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const BACKUP_KEEP_MIN = 10;
export const BACKUP_BREAK_MS = 24 * 60 * 60 * 1000;
export const BACKUP_BREAK_KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const SID_RE = /^s_[a-z0-9]{6,24}$/;
const HEAD_BYTES = 400;

const pad = (n, w = 2) => String(n).padStart(w, '0');

// ms -> "YYYYMMDD-HHmmss-SSS" (UTC)
export function backupIdOf(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-`
    + `${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}-${pad(d.getUTCMilliseconds(), 3)}`;
}

// "YYYYMMDD-HHmmss-SSS" -> ms (gecersizse NaN)
export function timeOfBackupId(id) {
  if (typeof id !== 'string' || !BACKUP_ID_RE.test(id)) return NaN;
  const ms = Date.UTC(+id.slice(0, 4), +id.slice(4, 6) - 1, +id.slice(6, 8), +id.slice(9, 11), +id.slice(11, 13),
    +id.slice(13, 15), +id.slice(16, 19));
  return backupIdOf(ms) === id ? ms : NaN;
}

// Saklanacak yedek kimlikleri (girdi: kimlik listesi). Saf fonksiyon, test edilebilir.
export function backupsToKeep(ids, now = Date.now()) {
  const list = ids.map((id) => ({ id, ms: timeOfBackupId(id) })).filter((x) => Number.isFinite(x.ms))
    .sort((a, b) => b.ms - a.ms);
  const keep = new Set();
  const hours = new Set();
  for (const [i, { id, ms }] of list.entries()) {
    const age = now - ms;
    // Bir gunden uzun aradan onceki son yedek. Sure aradan sonraki ilk yedekten sayilir: o da kalir, ama kendisi "aradan onceki"
    // sayilmaz (ardindaki bosluk budamanin isi olabilir, yoksa her gunden bir yedek birikirdi)
    const next = list[i - 1];
    const marker = list[i + 1] && ms - list[i + 1].ms >= BACKUP_BREAK_MS;
    if (next && !marker && next.ms - ms >= BACKUP_BREAK_MS && now - next.ms <= BACKUP_BREAK_KEEP_MS) { keep.add(id); keep.add(next.id); }
    if (age <= BACKUP_KEEP_ALL_MS) { keep.add(id); continue; }
    const h = Math.floor(ms / HOUR);
    if (i < BACKUP_KEEP_MIN) { keep.add(id); hours.add(h); continue; }
    if (age > BACKUP_MAX_AGE_MS) continue;
    if (hours.has(h)) continue; // o saatin daha yenisi zaten tutuldu
    hours.add(h);
    keep.add(id);
  }
  return keep;
}

// Ayarlardan oyun tarihi ve kosullar (server/ops-helpers.js roundContent ile ayni bicim: tarih yoksa null, kosullar hep yazilir)
function dateOf(settings) {
  const s = settings && typeof settings === 'object' ? settings : {};
  return { gameDate: normalizeGameDate(s.gameDate) || null, conditions: normalizeConditions(s.conditions) };
}

// Yedek dosyasinin basindaki ust bilgi (createdAt, itemCount, rev) butun dosyayi okumadan
async function readHead(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const buf = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await fh.read(buf, 0, HEAD_BYTES, 0);
    const head = buf.subarray(0, bytesRead).toString('utf8');
    const num = (k) => {
      const m = new RegExp(`"${k}":(\\d+)`).exec(head);
      return m ? Number(m[1]) : NaN;
    };
    if (!head.includes(`"format":"${BACKUP_FORMAT}"`)) return null;
    return { createdAt: num('createdAt'), itemCount: num('itemCount'), rev: num('rev') };
  } finally {
    await fh.close();
  }
}

// canWrite: false donerse (veri klasorunun kilidi baska sunucuda) yedek alinmaz, eski yedek silinmez.
export function createBackups({ dataDir, db, intervalMs = BACKUP_INTERVAL_MS, now = () => Date.now(), canWrite = null }) {
  const root = path.join(path.resolve(dataDir), 'backups');
  const lastRev = new Map(); // sessionId -> en son yedeklenen rev
  let timer = null;
  let running = null;

  const dirOf = (sid) => {
    if (!SID_RE.test(sid)) throw new Error('gecersiz oturum kimligi');
    return path.join(root, sid);
  };

  async function ids(sid) {
    let names;
    try { names = await fsp.readdir(dirOf(sid)); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
    return names.filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5)).filter((id) => BACKUP_ID_RE.test(id));
  }

  // [{ id, createdAt, itemCount }] en yenisi basta
  async function list(sid) {
    const out = [];
    for (const id of await ids(sid)) {
      let head = null;
      try { head = await readHead(path.join(dirOf(sid), `${id}.json`)); } catch { head = null; }
      if (!head) continue;
      out.push({
        id,
        createdAt: Number.isFinite(head.createdAt) ? head.createdAt : timeOfBackupId(id),
        itemCount: Number.isFinite(head.itemCount) ? head.itemCount : 0,
        rev: head.rev,
      });
    }
    return out.sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
  }

  // Tek yedegi okur: { id, createdAt, itemCount, data } ya da null
  async function read(sid, id) {
    if (!SID_RE.test(sid) || typeof id !== 'string' || !BACKUP_ID_RE.test(id)) return null;
    let raw;
    try { raw = JSON.parse(await readTextRetry(path.join(dirOf(sid), `${id}.json`))); } catch { return null; }
    if (!raw || raw.format !== BACKUP_FORMAT || raw.sessionId !== sid || !raw.data || typeof raw.data !== 'object') return null;
    // SPEC-v40 BR-03: tarih alani olmayan eski yedekte tarih ve kosullar dosyanin oturum kismindan okunur (kur icin kural ayri: BR-05)
    const st = raw.session && typeof raw.session === 'object' ? raw.session.settings : null;
    const old = !('gameDate' in raw.data) && st && typeof st === 'object';
    return { id, createdAt: raw.createdAt, itemCount: raw.itemCount, data: old ? { ...raw.data, ...dateOf(st) } : raw.data };
  }

  const writable = () => typeof canWrite !== 'function' || !!canWrite();
  // Oturum hala acik mi? (gece denetimi D-5) Silinen ya da arsivlenen komitenin yedegi yeniden yazilmasin: tur
  // listeyi onceden kopyalar ve mkdir silinen backups/<id>/ klasorunu yeniden kurardi.
  const active = (s) => !db || typeof db.isActive !== 'function' || db.isActive(s.id, s);

  async function prune(sid, at = now()) {
    if (!writable()) return;
    const all = await ids(sid);
    const keep = backupsToKeep(all, at);
    for (const id of all) {
      if (keep.has(id)) continue;
      await fsp.unlink(path.join(dirOf(sid), `${id}.json`)).catch(() => {});
    }
  }

  // Oturumun yedegini alir. Son yedekten beri degisiklik yoksa (rev ayni) hicbir sey yapmaz; force ile yine alir.
  async function backupSession(s, { force = false } = {}) {
    if (!s || !SID_RE.test(s.id)) return null;
    if (!writable()) return null;
    if (!active(s)) return null;
    const rev = Number.isFinite(s.rev) ? s.rev : 0;
    if (!force) {
      if (!lastRev.has(s.id)) {
        // Sunucu yeniden acildi: en son dosyadaki rev ile karsilastir
        const latest = (await list(s.id))[0];
        if (latest && Number.isFinite(latest.rev)) lastRev.set(s.id, latest.rev);
      }
      if (lastRev.get(s.id) === rev) return null;
    }
    const dir = dirOf(s.id);
    await fsp.mkdir(dir, { recursive: true });
    const existing = new Set(await ids(s.id));
    let at = now();
    while (existing.has(backupIdOf(at))) at += 1;
    const id = backupIdOf(at);
    // Ust bilgi dosyanin basinda kalsin (readHead): anahtar sirasi bilerek boyle
    const doc = {
      format: BACKUP_FORMAT,
      version: 1,
      createdAt: at,
      itemCount: Array.isArray(s.items) ? s.items.length : 0,
      rev,
      sessionId: s.id,
      session: {
        name: s.name,
        nameEn: s.nameEn || '',
        code: s.code,
        createdAt: s.createdAt,
        settings: s.settings,
        profiles: s.profiles,
        groups: s.groups,
        // SPEC-v7 1.3: yalniz basliklar (eski bicimde icerik tasiyan tur da basliga iner)
        snapshots: (Array.isArray(s.snapshots) ? s.snapshots : []).map(headerOnly).filter(Boolean),
        // Ogle turu D-6: istihbarat sirri. Bozuk dosya yedekten kurulunca (server/db.js sessionFromBackup) ayni sir
        // geri alinir, tahmini birlik sayilari degismez. Yedek dosyasi sunucuda kalir: read() yalniz data kismini
        // dondurur (backup:restore), list() yalniz ust bilgiyi; session kismi hicbir yoldan delegeye gitmez.
        // Sirri olmayan oturumda alan yazilmaz (JSON.stringify undefined'i atlar).
        intelSalt: typeof s.intelSalt === 'string' && s.intelSalt ? s.intelSalt : undefined,
        // SPEC-v9 2.1: kriz bulteni oturum kisminda (gunluk gibi): backup:restore haritayi geri alir, bultenler
        // bugunku haliyle kalir; bozuk dosya yedekten kurulunca (sessionFromBackup) geri gelir. Bossa yazilmaz.
        bulletins: Array.isArray(s.bulletins) && s.bulletins.length ? s.bulletins : undefined,
        // SPEC-v15 5: Kriz Masasinin kayitli gorunumleri (acilis gorunumleri profillerle birlikte gelir). Bossa yazilmaz.
        views: Array.isArray(s.views) && s.views.length ? s.views : undefined,
        // SPEC-v16 6: hazir guncellemeler (backup:restore dokunmaz; bozuk dosya yedekten kurulunca gelir). Bossa yazilmaz.
        prepared: Array.isArray(s.prepared) && s.prepared.length ? s.prepared : undefined,
        // v19 bulten okundu kaydi (backup:restore dokunmaz; bozuk dosya yedekten kurulunca gelir). Bossa yazilmaz.
        // Okuma rev'i oynatmaz: yedek turu rev degismediyse atlanir, son yedekten sonraki okumalar o yedekte yoktur.
        bulletinReads: s.bulletinReads && typeof s.bulletinReads === 'object' && Object.keys(s.bulletinReads).length ? s.bulletinReads : undefined,
        // v50 son geri donus haberi (server/map-notice.js; backup:restore dokunmaz). Yoksa yazilmaz.
        backs: s.backs,
      },
      data: {
        layers: s.layers,
        items: s.items,
        countries: s.countries,
        palette: s.palette || [],
        factions: s.factions || [],
        relations: s.relations || {},
        unitTypes: s.unitTypes || [],
        battles: s.battles || [],
        balance: s.balance || null, // SPEC-v6: denge ayarlari; geri yukleme tasimayan eski yedekte bugunku ayari korur
        // v19: son bilinen konum isaretleri haritayla birlikte geri gelir (bos liste de yazilir: o anki "isaret yok")
        lastSeen: Array.isArray(s.lastSeen) ? s.lastSeen : [],
        // SPEC-v35 1.7: hukumet kartlari haritayla birlikte geri gelir (bos nesne de yazilir: o anki "kart yok")
        govs: s.govs && typeof s.govs === 'object' && !Array.isArray(s.govs) ? s.govs : {},
        // SPEC-v39 Asama 3: kur tablosu kartlarla birlikte geri gelir. SPEC-v40 BR-05: bos tablo da yazilir (o an "kur yok")
        fx: s.settings && s.settings.fx && typeof s.settings.fx === 'object' ? s.settings.fx : {},
        // SPEC-v41 5.4: yaptirimlar ve anlasmalar (bos liste de yazilir)
        ties: s.settings && Array.isArray(s.settings.ties) ? s.settings.ties : [],
        crises: s.settings && Array.isArray(s.settings.crises) ? s.settings.crises : [], // SPEC-v42 1: suren olaylar
        pacts: s.settings && Array.isArray(s.settings.pacts) ? s.settings.pacts : [], // SPEC-v44: anlasmalar ve hatirlatmalar
        agenda: s.settings && Array.isArray(s.settings.agenda) ? s.settings.agenda : [],
        // SPEC-v40 BR-03: oyun tarihi, gun saati ve hava da o gune doner (kartlarin islenmis gunuyle ayni olsun). Tarih yoksa null
        ...dateOf(s.settings),
      },
    };
    const file = path.join(dir, `${id}.json`);
    const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await writeFileSynced(tmp, JSON.stringify(doc)); // fsync: yedek de ani kesintide yarim kalmasin (denetim D-3)
    try {
      await renameWithRetry(tmp, file);
    } catch (e) {
      await fsp.unlink(tmp).catch(() => {});
      throw e;
    }
    // Yazim sirasinda komite silindiyse ya da tasinmaya basladiysa yazilan yedek geri alinir (klasor bossa o da)
    if (!active(s)) {
      await fsp.unlink(file).catch(() => {});
      await fsp.rmdir(dir).catch(() => {});
      return null;
    }
    lastRev.set(s.id, rev);
    await prune(s.id, at);
    return { id, createdAt: at, itemCount: doc.itemCount };
  }

  // Degisen butun oturumlarin yedegini al (es zamanli iki tur calismaz)
  function runOnce() {
    if (running) return running;
    running = (async () => {
      let made = 0;
      for (const s of [...db.all()]) {
        try {
          if (await backupSession(s)) made++;
        } catch (e) {
          console.error(`[yedek] ${s.id} yedeklenemedi / backup failed: ${e.message}`);
        }
      }
      return made;
    })().finally(() => { running = null; });
    return running;
  }

  function start() {
    if (timer || !(intervalMs > 0)) return;
    timer = setInterval(() => { runOnce(); }, intervalMs);
    if (timer.unref) timer.unref();
  }

  async function stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (running) await running.catch(() => {});
  }

  return { dir: root, list, read, prune, backupSession, runOnce, start, stop };
}
