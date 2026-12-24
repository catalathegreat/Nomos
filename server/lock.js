// Veri klasoru kilidi (SPEC-v3 5): ayni data/ klasorunu iki sunucu birden acamaz.
// <dataDir>/.lock dosyasinda { pid, host, token, startedAt, port, addr } durur. Sahip sunucu dakikada bir dosyanin
// zamanini tazeler. Kilit bayat sayilir ve alinir:
//   - ayni bilgisayarda sahibinin pid'i yasamiyorsa;
//   - baska bir bilgisayardan (OneDrive ile gelmis) kilit LOCK_STALE_MS'den uzun suredir tazelenmemisse.
// Ayni bilgisayarda pid yasiyorsa kilit yasi NE OLURSA OLSUN bayat sayilmaz (S Y-1: uyku ya da takilan olay dongusu
// dosya zamanini geride birakir; eskiden 5 dakikayi gecen canli sunucunun kilidi caliniyordu). Tek istisna pid'in
// cokme sonrasi baska bir programa gecmesi: kilit LOCK_STALE_MS'den eskiyse kayitli porta /api/health sorulur;
// orada kimse dinlemiyorsa (baglanti reddedildi) ya da Zorby Map olmayan bir program yanit veriyorsa kilit bayattir.
// Yanit gecikirse (takilmis olay dongusu) sahip canli sayilir. Kapanista kilit silinir; cokmede kalir, sonraki
// acilis alir.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { APP_NAME } from '../shared/schema.js';
import { readTextRetrySync } from './read-retry.js';

export const LOCK_FILE = '.lock';
export const LOCK_HEARTBEAT_MS = 60 * 1000;
export const LOCK_STALE_MS = 5 * 60 * 1000;
const FRESH_GRACE_MS = 2000; // yeni olusturulup henuz yazilmamis kilit dosyasi

const held = new Set(); // bu surecin tuttugu kilit dosyalari

export class DataDirLockedError extends Error {
  constructor(file, info) {
    const where = info && Number.isFinite(info.port) && info.port > 0 ? ` (http://localhost:${info.port})` : '';
    super(`Zorby Map zaten çalışıyor${where}. Aynı veri klasörünü iki sunucu birden açamaz: açık olan pencereyi kullanın `
      + 'ya da onu kapatıp yeniden başlatın.');
    this.name = 'DataDirLockedError';
    this.code = 'ZORBY_LOCKED';
    this.messageEn = `Zorby Map is already running${where}. Two servers cannot open the same data folder: use the open `
      + 'window, or close it and start again.';
    this.file = file;
    this.info = info || null;
  }
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function readInfo(file) {
  let stat;
  try { stat = fs.statSync(file); } catch (e) { if (e.code === 'ENOENT') return { missing: true }; throw e; }
  let info = null;
  // v49 T-3: o an okunamayan (virus taramasi, OneDrive) kilit dosyasi bos ya da bozuk sayilmaz: calisan sunucunun kilidi calinirdi
  const text = readTextRetrySync(file);
  try {
    const raw = JSON.parse(text);
    if (raw && typeof raw === 'object') info = raw;
  } catch { info = null; }
  return { info, age: Date.now() - stat.mtimeMs };
}

// Kayitli portta kim var? 'zorby' | 'other' | 'refused' | 'unknown' (zaman asimi ve diger hatalar).
// acquireDataLock senkron oldugu icin kisa bir alt surecle sorulur; yalniz eski + pid'i yasayan kilitte calisir.
// v13 duzeltme RS-5: saglik ucu yazamayan komite varken 503 { ok: false, name } doner; o sunucu yine Zorby'dir
// (kilidi devralinmamali), bu yuzden yalniz name alanina bakilir.
const PROBE_SCRIPT = `
const [port, addr, name] = process.argv.slice(1);
const h = addr.includes(':') ? '[' + addr + ']' : addr;
fetch('http://' + h + ':' + port + '/api/health', { signal: AbortSignal.timeout(1500) })
  .then((r) => r.json().then((j) => (j && j.name === name ? 'zorby' : 'other'), () => 'other'))
  .catch((e) => { const c = e && e.cause && e.cause.code; return c === 'ECONNREFUSED' ? 'refused' : 'unknown'; })
  .then((v) => process.stdout.write(v));
`;

function probeAddr(addr) {
  if (!addr || addr === '0.0.0.0' || addr === '::' || addr === 'localhost') return '127.0.0.1';
  return addr;
}

export function probeOwner(port, addr) {
  try {
    const r = spawnSync(process.execPath, ['-e', PROBE_SCRIPT, String(port), probeAddr(addr), APP_NAME],
      { encoding: 'utf8', timeout: 4000, windowsHide: true });
    const out = String(r.stdout || '').trim();
    return ['zorby', 'other', 'refused'].includes(out) ? out : 'unknown';
  } catch {
    return 'unknown';
  }
}

// Kilit bayat mi? (alinabilir mi). probe testte degistirilebilir. file: kilit dosyasinin yolu (bu surecin tuttugu
// kilitlerle karsilastirilir).
// Dosyadaki pid bu surecinse ve bu surec o kilidi tutmuyorsa kilit bu surecin onceki bir yasamindan kalmistir (gece
// denetimi O-3 / yayin Y-2): konteynerde Node her acilista ayni pid'i (cogu zaman 1) ve ayni makine adini alir; cokmeden
// kalan kilit eskiden "bu surecteki baska sunucu" sayiliyor, sunucu bir daha acilmiyordu. Ayni pid'li baska canli surec
// olamaz; bu surecte tutulan kilit held ile ayrica reddedilir.
export function isStaleLock({ info, age }, { probe = probeOwner, file = null } = {}) {
  if (!info || !Number.isInteger(info.pid)) return Math.abs(age) > FRESH_GRACE_MS; // bos/bozuk dosya (saat geri alindiysa zamani ileridedir)
  if (info.host && info.host !== os.hostname()) return age > LOCK_STALE_MS; // baska bilgisayar: yalniz tazelikle
  if (info.pid === process.pid) return !(file && held.has(path.resolve(file)));
  if (!pidAlive(info.pid)) return true;
  // pid yasiyor: canli say. Yalniz eski kilitte pid'in baska bir programa gecip gecmedigine porttan bakilir.
  if (age > LOCK_STALE_MS && Number.isInteger(info.port) && info.port > 0) {
    const who = probe(info.port, typeof info.addr === 'string' ? info.addr : '');
    return who === 'refused' || who === 'other';
  }
  return false;
}

// Kilidi alir ya da DataDirLockedError firlatir.
// Donen nesne: { file, setPort(port, addr), release(), check(), isLost(), lostInfo(), onLost(fn) }
// heartbeatMs: dosya zamaninin tazelenip sahipligin yoklandigi aralik (testler kisaltir)
export function acquireDataLock(dataDir, { heartbeatMs = LOCK_HEARTBEAT_MS } = {}) {
  const dir = path.resolve(dataDir);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, LOCK_FILE);
  if (held.has(file)) { let cur = null; try { cur = readInfo(file).info; } catch { /* okunamadi: kilit yine bizde */ } throw new DataDirLockedError(file, cur); }
  const token = crypto.randomBytes(8).toString('hex');
  const info = { pid: process.pid, host: os.hostname(), token, startedAt: Date.now(), port: 0 };
  const write = () => fs.writeFileSync(file, JSON.stringify(info), 'utf8');

  for (let attempt = 0; ; attempt++) {
    try {
      fs.writeFileSync(file, JSON.stringify(info), { encoding: 'utf8', flag: 'wx' });
      break;
    } catch (e) {
      if (e.code !== 'EEXIST' || attempt >= 3) throw e;
      const cur = readInfo(file);
      if (cur.missing) continue;
      if (!isStaleLock(cur, { file })) throw new DataDirLockedError(file, cur.info);
      try { fs.unlinkSync(file); } catch (err) { if (err.code !== 'ENOENT') throw err; }
    }
  }
  held.add(file);

  // Kilit hala bizde mi? (S son tur) Dosyada baska bir jeton/pid/bilgisayar varsa kilit baska bir sunucuya gecmistir:
  // bu sunucu diske yazmayi birakir (db.js / backup.js canWrite) ve onLost dinleyicileri bir kez cagrilir.
  // Kayip kalicidir: kilit geri gelse bile yazim yeniden baslamaz (diger sunucunun yazdiklari ezilmesin;
  // yeniden baslatmak gerekir). Dosya hic yoksa (elle silinmis) yeniden olusturulur ve sahiplik surer.
  // Gecici okuma hatalari (EBUSY, yarim yazilmis JSON) durumu degistirmez; bir sonraki yoklamada yeniden bakilir.
  let lost = null;
  const lostListeners = new Set();

  function markLost(cur) {
    if (lost) return;
    lost = {
      at: Date.now(),
      pid: Number.isInteger(cur && cur.pid) ? cur.pid : 0,
      host: cur && typeof cur.host === 'string' ? cur.host : '',
      port: Number.isInteger(cur && cur.port) ? cur.port : 0,
      addr: cur && typeof cur.addr === 'string' ? cur.addr : '',
    };
    clearInterval(beat);
    console.error(`[kilit] ${file} artık bu sunucunun değil; diske yazım durduruldu `
      + `/ is no longer held by this server; writing to disk stopped (pid ${lost.pid || '?'})`);
    for (const fn of lostListeners) {
      try { fn({ ...lost }); } catch (e) { console.error(`[kilit] uyarı dinleyicisi: ${e.message}`); }
    }
  }

  function check() {
    if (lost) return false;
    if (released) return false;
    let raw;
    try {
      raw = fs.readFileSync(file, 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') return true; // gecici okuma hatasi: sahiplik degismedi say
      try {
        fs.writeFileSync(file, JSON.stringify(info), { encoding: 'utf8', flag: 'wx' });
        console.warn(`[kilit] ${file} silinmişti, yeniden oluşturuldu / was deleted, created again`);
        return true;
      } catch (err) {
        if (err.code === 'EEXIST') return check(); // arada baska bir sunucu yazdi: ona bak
        return true;
      }
    }
    let cur;
    try { cur = JSON.parse(raw); } catch { return true; } // yarim yazim: sonraki yoklamada
    if (!cur || typeof cur !== 'object') return true;
    const sameOwner = cur.token === token && cur.pid === info.pid && (!cur.host || cur.host === info.host);
    if (sameOwner) return true;
    markLost(cur);
    return false;
  }

  const ours = () => {
    try {
      const cur = JSON.parse(fs.readFileSync(file, 'utf8'));
      return cur && cur.token === token;
    } catch { return false; }
  };

  let released = false;
  const beat = setInterval(() => {
    if (!check()) return;
    try { const nowDate = new Date(); fs.utimesSync(file, nowDate, nowDate); } catch { /* bir sonraki turda yeniden denenir */ }
  }, heartbeatMs);
  if (beat.unref) beat.unref();

  function release() {
    if (released) return;
    released = true;
    clearInterval(beat);
    held.delete(file);
    lostListeners.clear();
    process.off('exit', release);
    if (!lost && ours()) { try { fs.unlinkSync(file); } catch { /* zaten silinmis */ } }
  }
  process.on('exit', release);

  return {
    file,
    // addr: sunucunun dinledigi adres (0.0.0.0, 127.0.0.1, ...); bayatlik yoklamasi bu adrese sorar
    setPort(port, addr = '') {
      info.port = Number(port) || 0;
      info.addr = typeof addr === 'string' ? addr : '';
      if (check()) { try { write(); } catch { /* yalniz bilgi amacli */ } }
    },
    release,
    // true: kilit hala bu sunucuda (diske yazilabilir). Her yazimdan once db.js ve backup.js sorar.
    check,
    isLost() { return !!lost; },
    // { at, pid, host, port, addr } ya da null
    lostInfo() { return lost ? { ...lost } : null; },
    // fn(lostInfo): kilit kaybedilince bir kez; kilit zaten kaybedilmisse hemen cagrilir. Donen fonksiyon kaydi siler.
    onLost(fn) {
      if (typeof fn !== 'function') return () => {};
      if (lost) { try { fn({ ...lost }); } catch (e) { console.error(`[kilit] uyarı dinleyicisi: ${e.message}`); } return () => {}; }
      lostListeners.add(fn);
      return () => lostListeners.delete(fn);
    },
  };
}
