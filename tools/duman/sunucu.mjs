// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman takiminin sunucu baslaticisi (SPEC-v18 3).
// Kullanim: node tools/duman/sunucu.mjs --veri <zorby-duman-... gecici klasor> [--yedek <zorby-duman-... gecici klasor>]
// --yedek (SPEC-v23, yalniz s23): ikinci yedek o klasore; ayni bekcilerden gecer ve veri koku gibi silinir. Verilmezse yedek kapali.
// startServer'i ayni surecte cagirir: port 0, yalniz 127.0.0.1, CSP acik, sunucunun dis istekleri kesik (fetchImpl),
// kurulum anahtari acikca bos ve yerel muafiyet acik (K-11). Hazir olunca stdout'a tek JSON satiri yazar:
//   {"ready":true,"port":N,"veri":"<sunucunun actigi veri koku>","pid":P}
// Standart girdi kapaninca (ya da SIGINT / SIGBREAK / SIGTERM) temiz kapanir, bekcilerden gecmis kendi veri kokunu siler
// (duzeltme D-4: Python sert kesilince klasor kalmasin; reddedilen klasore hic dokunulmaz) ve {"closed":true,...} yazar.
// Guvenlik bekcileri (K-8, K-9): veri koku depo disinda, adi zorby-duman- ile baslayan, bos, var olan bir klasor
// olmak zorundadir; kullanicinin yerel veri klasoru (%LOCALAPPDATA%\ZorbyMap) reddedilir ve hic okunmaz. Ret: cikis 4.
// Ortamdaki ZORBY_ ile baslayan butun degiskenler sunucu yuklenmeden once silinir (K-11; Python da temiz ortamla baslatir).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DEPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const ONEK = 'zorby-duman-';
export const YASAK_PORTLAR = Object.freeze([3077, 3215, 3216, 3217]);
export const CIKIS = Object.freeze({ tamam: 0, hata: 1, guvenlik: 4 });

const winMi = (platform) => platform === 'win32';
// Karsilastirma icin yol bicimi: Windows'ta buyuk/kucuk harf ve ayirac farki yok sayilir
function bicim(p, platform) {
  let s = path.resolve(p);
  if (winMi(platform)) s = s.replace(/\//g, '\\').toLowerCase();
  return s.replace(/[\\/]+$/, '');
}
function icindeMi(cocuk, ata, platform) {
  const c = bicim(cocuk, platform);
  const a = bicim(ata, platform);
  const sep = winMi(platform) ? '\\' : '/';
  return c === a || c.startsWith(a + sep);
}

// Kullanicinin gercek veri klasorlerinin YOLLARI (yalniz metin olarak; bu klasorlere hic dokunulmaz)
export function yasakKokler(env = process.env, platform = process.platform) {
  const out = [];
  if (env.LOCALAPPDATA) out.push(path.join(env.LOCALAPPDATA, 'ZorbyMap'));
  if (env.XDG_DATA_HOME) out.push(path.join(env.XDG_DATA_HOME, 'zorby-map'));
  if (env.HOME) out.push(path.join(env.HOME, '.local', 'share', 'zorby-map'));
  if (env.USERPROFILE) out.push(path.join(env.USERPROFILE, 'AppData', 'Local', 'ZorbyMap'));
  return out.filter(Boolean).map((p) => (winMi(platform) ? p : p));
}

// Veri koku guvenli mi? { ok, neden } doner; neden iki dilli { tr, en }. Disk denetimleri (var mi, bos mu) yalniz aday
// klasorun kendisinde yapilir; yasak klasorler yalniz metin olarak karsilastirilir.
export function veriKokuDenetle(aday, { depo = DEPO, env = process.env, platform = process.platform, fsImpl = fs } = {}) {
  const red = (tr, en) => ({ ok: false, neden: { tr, en } });
  if (typeof aday !== 'string' || !aday.trim()) return red('veri klasörü verilmedi (--veri)', 'no data folder was given (--veri)');
  if (!path.isAbsolute(aday)) return red('veri klasörü mutlak yol değil', 'the data folder is not an absolute path');
  if (/(^|[\\/])\.\.([\\/]|$)/.test(aday)) return red('veri klasörü yolunda .. var', 'the data folder path contains ..');
  const ad = path.basename(path.resolve(aday));
  const adBicim = winMi(platform) ? ad.toLowerCase() : ad;
  if (!adBicim.startsWith(ONEK)) return red(`veri klasörünün adı ${ONEK} ile başlamıyor`, `the data folder name does not start with ${ONEK}`);
  if (icindeMi(aday, depo, platform)) return red('veri klasörü deponun içinde', 'the data folder is inside the repository');
  for (const k of yasakKokler(env, platform)) {
    if (icindeMi(aday, k, platform)) return red('veri klasörü kullanıcının yerel Zorby Map klasörü', "the data folder is the user's local Zorby Map folder");
  }
  let st;
  try { st = fsImpl.statSync(aday); } catch { return red('veri klasörü yok', 'the data folder does not exist'); }
  if (!st.isDirectory()) return red('veri klasörü bir klasör değil', 'the data folder is not a folder');
  // Gercek yol (baglanti ya da kisayol uzerinden kacis) yeniden denetlenir
  let gercek = aday;
  try { gercek = fsImpl.realpathSync.native ? fsImpl.realpathSync.native(aday) : fsImpl.realpathSync(aday); } catch { /* yol zaten var */ }
  if (icindeMi(gercek, depo, platform)) return red('veri klasörü deponun içine bağlanıyor', 'the data folder links into the repository');
  for (const k of yasakKokler(env, platform)) {
    if (icindeMi(gercek, k, platform)) return red('veri klasörü kullanıcının yerel Zorby Map klasörüne bağlanıyor', "the data folder links to the user's local Zorby Map folder");
  }
  if (fsImpl.readdirSync(aday).length > 0) return red('veri klasörü boş değil', 'the data folder is not empty');
  return { ok: true, neden: null };
}

function gercekYol(p) {
  try { return fs.realpathSync.native ? fs.realpathSync.native(p) : fs.realpathSync(p); } catch { return path.resolve(p); }
}

export function portGuvenliMi(port) {
  return Number.isInteger(port) && port > 0 && port < 65536 && !YASAK_PORTLAR.includes(port);
}

export function argumanlar(argv) {
  const out = { veri: '', yedek: '' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--veri') out.veri = argv[++i] || '';
    if (argv[i] === '--yedek') out.yedek = argv[++i] || '?'; // degersiz bayrak: '?' bekciden gecmez
  }
  return out;
}

function satir(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

async function main() {
  const { veri, yedek } = argumanlar(process.argv.slice(2));
  let d = veriKokuDenetle(veri);
  if (d.ok && yedek) d = veriKokuDenetle(yedek);
  if (!d.ok) {
    console.error(`  Güvenlik: ${d.neden.tr}; sunucu açılmadı.\n  Safety: ${d.neden.en}; the server was not started.`);
    process.exit(CIKIS.guvenlik);
  }
  // K-11: sunucu ZORBY_ ile baslayan hicbir ortam degiskenini gormez
  for (const k of Object.keys(process.env)) if (/^ZORBY_/i.test(k)) delete process.env[k];
  delete process.env.PORT;
  delete process.env.HOST;
  let engellenen = 0;
  const fetchImpl = async () => {
    engellenen++;
    throw new TypeError('duman: dis istek kesik / outbound request blocked');
  };
  const { startServer } = await import(pathToFileURL(path.join(DEPO, 'server', 'index.js')).href);
  let srv;
  try {
    srv = await startServer({
      port: 0, host: '127.0.0.1', quiet: true, dataDir: veri, csp: true, backupIntervalMs: 0, mediaSweepMs: 0,
      idleSweepMs: 0, fetchImpl, setupKey: '', setupKeyLocal: true,
      localBackup: yedek ? { dir: yedek, tickMs: 300, intervalMs: 300 } : false,
    });
  } catch (e) {
    console.error(`  Sunucu açılamadı / The server could not start: ${e && e.message}`);
    process.exit(CIKIS.hata);
  }
  let kapaniyor = null;
  const kapat = (kod) => {
    if (kapaniyor) return kapaniyor;
    kapaniyor = (async () => {
      let unsaved = 0;
      try { unsaved = ((await srv.close()) || {}).unsaved || 0; } catch (e) {
        console.error(`  Kapanışta hata / Error on shutdown: ${e && e.message}`);
        unsaved = -1;
      }
      // D-4: kilit klasoru bekcilerden gecen --veri ile ayni yolsa silinir (Windows tutamaklari icin birkac deneme)
      try {
        const kilitKoku = srv.lock && srv.lock.file ? path.dirname(srv.lock.file) : null;
        if (kilitKoku && bicim(gercekYol(kilitKoku), process.platform) === bicim(gercekYol(veri), process.platform)) {
          fs.rmSync(veri, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
          if (yedek) fs.rmSync(yedek, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
        }
      } catch (e) {
        console.error(`  Veri klasörü silinemedi / The data folder could not be removed: ${e && e.message}`);
      }
      satir({ closed: true, unsaved, blocked: engellenen });
      process.exit(kod !== undefined ? kod : (unsaved === 0 ? CIKIS.tamam : CIKIS.hata));
    })();
    return kapaniyor;
  };
  if (!portGuvenliMi(srv.port)) {
    console.error(`  Güvenlik: işletim sistemi yasaklı bir port verdi (${srv.port}); sunucu kapatıldı.\n  Safety: the system gave a forbidden port (${srv.port}); the server was closed.`);
    await kapat(CIKIS.guvenlik);
    return;
  }
  // K-9: kanit ters yonden; sunucunun gercekte actigi veri koku kilit dosyasinin klasoru
  const kok = srv.lock && srv.lock.file ? path.dirname(srv.lock.file) : path.resolve(veri);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) {
    try { process.on(sig, () => { kapat(); }); } catch { /* bu platformda olmayan sinyal */ }
  }
  process.stdin.on('end', () => kapat());
  process.stdin.on('close', () => kapat());
  process.stdin.on('error', () => kapat());
  process.stdin.resume();
  satir({ ready: true, port: srv.port, veri: kok, pid: process.pid });
}

const anaMi = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (anaMi) main();
