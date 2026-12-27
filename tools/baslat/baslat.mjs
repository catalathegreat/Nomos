// Tek tikla baslatici: sunucuyu acar, Cloudflare tuneliyle herkese acik bir https adresi alir,
// adresi panoya kopyalar ve tarayicida acar. Pencere kapaninca site de kapanir.
// Kullanim: "Nomos Başlat.bat" (Windows), "Nomos Başlat.command" (macOS), "Nomos Başlat.sh" (Linux)
// ya da: node tools/baslat.mjs [--dry-run | --geri-yukle]. Ortam: NOMOS_NO_TUNNEL (tunel yok), NOMOS_NO_BROWSER, NOMOS_PORT (tek port).
// Tunel sonradan duserse (cloudflared kapanirsa) iki dilli uyari yazilir, davet ekranindaki adres silinir ve tunel
// artan aralarla yeniden acilmaya calisilir (genel denetim, savas-depo 6). Testler createTunnelSupervisor ve
// shutdownWithTimeout'u sahte surecle cagirir; dosya ice aktarilinca hicbir sey baslamaz (yalniz dogrudan calistirilinca).
// SPEC-v40 1: sunucu ayri surecte calisir (tools/site-bekcisi.mjs, tools/site-sureci.mjs). Coksede tunel ve adres ayakta
// kalir, sunucu ayni portta yeniden acilir. Site acikken bilgisayar uykuya gecmez (tools/uyanik.mjs).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import readline from 'node:readline';
import { APP_NAME } from '../../shared/schema.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const say = (tr, en) => console.log(`  ${tr}\n  ${en}`);
const sayErr = (tr, en) => console.error(`  ${tr}\n  ${en}`);
const line = () => console.log('  ' + '='.repeat(66));

// v19 paket: ayni baslatici Windows'ta .bat, macOS'ta .command, Linux'ta .sh ile acilir (ikisi tools/baslat-unix.sh'i
// cagirir). Isletim sistemine bagli uc is var: cloudflared'i bulmak, tarayiciyi acmak, adresi panoya kopyalamak.
export function cloudflaredYollari(platform = process.platform) {
  if (platform === 'win32') {
    return ['C:\\Program Files (x86)\\cloudflared\\cloudflared.exe', 'C:\\Program Files\\cloudflared\\cloudflared.exe'];
  }
  // Homebrew (Apple islemcili ve Intel Mac), Cloudflare'in .deb/.rpm paketleri ve elle kurulum
  return ['/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared', '/usr/bin/cloudflared'];
}

function findCloudflared(platform = process.platform) {
  for (const c of cloudflaredYollari(platform)) if (fs.existsSync(c)) return c;
  const which = platform === 'win32'
    ? spawnSync('where', ['cloudflared'], { encoding: 'utf8', shell: true })
    : spawnSync('sh', ['-c', 'command -v cloudflared'], { encoding: 'utf8' });
  const first = (which.stdout || '').split(/\r?\n/).find(Boolean);
  return first && fs.existsSync(first.trim()) ? first.trim() : null;
}

// Tarayiciyi acan komut: { cmd, args }
export function tarayiciKomutu(url, platform = process.platform) {
  if (platform === 'win32') return { cmd: 'cmd', args: ['/c', 'start', '', url] };
  if (platform === 'darwin') return { cmd: 'open', args: [url] };
  return { cmd: 'xdg-open', args: [url] };
}

function openBrowser(url) {
  if (process.env.NOMOS_NO_BROWSER) return; // test icin
  const { cmd, args } = tarayiciKomutu(url);
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    // Masaustu olmayan Linux'ta (sunucu) xdg-open yoktur: hata baslaticiyi dusurmesin, adres zaten pencerede yazili
    child.on('error', () => {});
    child.unref();
  } catch { /* tarayici acilamadi */ }
}

// Panoya kopyalayan komutlar, sirayla denenir (Linux'ta Wayland, sonra X11 araclari)
export function panoKomutlari(platform = process.platform) {
  if (platform === 'darwin') return [{ cmd: 'pbcopy', args: [] }];
  if (platform === 'win32') return [{ cmd: 'clip', args: [] }];
  return [
    { cmd: 'wl-copy', args: [] },
    { cmd: 'xclip', args: ['-selection', 'clipboard'] },
    { cmd: 'xsel', args: ['--clipboard', '--input'] },
  ];
}

function copyToClipboard(text) {
  if (process.platform === 'win32') {
    try { spawnSync('cmd', ['/c', `echo|set /p="${text}"| clip`], { shell: true }); return true; } catch { return false; }
  }
  for (const { cmd, args } of panoKomutlari()) {
    try {
      const r = spawnSync(cmd, args, { input: text, stdio: ['pipe', 'ignore', 'ignore'], timeout: 3000 });
      if (!r.error && r.status === 0) return true;
    } catch { /* sonraki arac */ }
  }
  return false;
}

// Denenecek portlar. NOMOS_PORT verilmisse (1-65535) yalniz o: ayni makinede baska bir uygulama 3000'i tutuyorsa
// ya da deneme kosusunda.
export function portListesi(env = process.env) {
  const p = Number(String(env.NOMOS_PORT ?? '').trim());
  if (String(env.NOMOS_PORT ?? '').trim() && Number.isInteger(p) && p > 0 && p < 65536) return [p];
  return [3000, 3001, 3002, 3003, 3080];
}

// Paket durumu (v19 paket). Klasor dogrudan kopyalandiginda node_modules hic yok, yarim (kopya kesildi, OneDrive
// dosyayi vermedi) ya da baska bir surumden kalmis olabilir. package-lock.json'daki her zorunlu paket (dev ve istege
// bagli olanlar haric) klasorde ve kilitteki surumde mi bakilir; kilit yoksa package.json dependencies. Bugunku
// paketlerin hepsi saf JavaScript: Windows'ta kurulmus node_modules macOS ve Linux'ta da calisir, internet istemez.
// Kilitte yerel derlenen (hasInstallScript) bir paket olursa node_modules/.nomos-kurulum.json'daki isletim sistemi ve
// islemci bu makineyle tutmadikca kurulum yenilenir.
export const KURULUM_ISARETI = '.nomos-kurulum.json';

function surumOku(dir) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return typeof j.version === 'string' ? j.version : '';
  } catch { return null; }
}

export function paketDurumu(root = ROOT, { platform = process.platform, arch = process.arch } = {}) {
  const nm = path.join(root, 'node_modules');
  let baglanti = false;
  try { baglanti = fs.lstatSync(nm).isSymbolicLink(); } catch { /* yok */ }
  let lock = null;
  try { lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')); } catch { lock = null; }
  const eksik = [];
  const uyumsuz = [];
  let yerelDerleme = false;
  let toplam = 0;
  if (lock && lock.packages && typeof lock.packages === 'object') {
    for (const [key, info] of Object.entries(lock.packages)) {
      if (!key.startsWith('node_modules/') || !info || info.dev || info.optional || info.devOptional || info.link) continue;
      toplam++;
      const ad = key.slice('node_modules/'.length);
      const v = surumOku(path.join(root, ...key.split('/')));
      if (v === null) eksik.push(ad);
      else if (info.version && v !== info.version) uyumsuz.push(ad);
      if (info.hasInstallScript) yerelDerleme = true;
    }
  } else {
    let pkg = {};
    try { pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); } catch { /* yok */ }
    for (const ad of Object.keys(pkg.dependencies || {})) {
      toplam++;
      if (surumOku(path.join(nm, ...ad.split('/'))) === null) eksik.push(ad);
    }
  }
  let platformFarki = false;
  if (yerelDerleme) {
    let m = null;
    try { m = JSON.parse(fs.readFileSync(path.join(nm, KURULUM_ISARETI), 'utf8')); } catch { m = null; }
    platformFarki = !m || m.platform !== platform || m.arch !== arch;
  }
  return {
    gerekli: eksik.length > 0 || uyumsuz.length > 0 || platformFarki,
    eksik, uyumsuz, platformFarki, baglanti, toplam,
    komut: lock ? 'npm ci' : 'npm install',
  };
}

// Basarili kurulumdan sonra: hangi isletim sistemi ve Node ile kuruldugu
export function kurulumIsaretiYaz(root = ROOT, { platform = process.platform, arch = process.arch } = {}) {
  try {
    fs.writeFileSync(path.join(root, 'node_modules', KURULUM_ISARETI),
      JSON.stringify({ platform, arch, node: process.versions.node, at: new Date().toISOString() }, null, 2), 'utf8');
  } catch { /* isaret yazilamadi: yalniz yerel derlenen paketlerde bir sonraki acilis yeniden kurar */ }
}

// Paketleri kurar (gerekiyorsa). Doner: true hazir, false kurulamadi (ileti yazilmistir)
function paketleriHazirla() {
  const d = paketDurumu();
  if (!d.gerekli) return true;
  if (d.baglanti) {
    // Gelistirme agaci: node_modules baska bir klasore bag. npm ci bagin hedefini silerdi; elle kurulsun
    say('node_modules bir bağlantı (junction/symlink) ve eksik paket var; otomatik kurulum yapılmadı. Bağlantının hedef klasöründe "npm ci" çalıştırın.',
      'node_modules is a link (junction/symlink) and packages are missing; nothing was installed automatically. Run "npm ci" in the folder it points to.');
    return false;
  }
  if (!fs.existsSync(path.join(ROOT, 'node_modules'))) {
    say('İlk açılış: gerekli paketler kuruluyor (bir kez, 1-2 dakika, internet gerekir)...', 'First run: installing required packages (once, 1-2 minutes, needs internet)...');
  } else {
    say(`Paketler eksik ya da bu sürüme ait değil (${d.eksik.length + d.uyumsuz.length} paket${d.platformFarki ? ', başka işletim sisteminden' : ''}); yeniden kuruluyor (internet gerekir)...`,
      `Packages are missing or belong to another version (${d.eksik.length + d.uyumsuz.length} packages${d.platformFarki ? ', from another operating system' : ''}); reinstalling (needs internet)...`);
  }
  // Tek komut dizgisi: kabuga ayri arguman vermek Node 24'te uyari yazar (DEP0190); dizgide kullanici girdisi yok
  let r = spawnSync(`${d.komut} --no-audit --no-fund`, { stdio: 'inherit', shell: true, cwd: ROOT });
  // Kilit package.json ile tutmuyorsa (elle duzenlenmis) npm ci duser: npm install kilidi tazeleyip kurar
  if (r.status !== 0 && d.komut === 'npm ci') r = spawnSync('npm install --no-audit --no-fund', { stdio: 'inherit', shell: true, cwd: ROOT });
  if (r.status !== 0 || paketDurumu().eksik.length) {
    say('Paketler kurulamadı. İnternet bağlantınızı kontrol edip yeniden açın.', 'Packages could not be installed. Check your internet connection and start again.');
    return false;
  }
  kurulumIsaretiYaz();
  return true;
}

// Tunel adresi sunucumuza ulasiyor mu? 200 ya da kendi adimizi tasiyan 503 (kayit hatasi, kilit kaybi) ulasildi
// demektir: sunucu yanit veriyor, tunel calisiyor. Kayit hatasini Kriz Masasi kayit yongasinda gorur; o yuzden internet
// adresini kapali tutmak delegeleri de disarida birakirdi (v13 kapanis).
export async function waitHealthy(url, ms, stepMs = 1500) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    try {
      const res = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(4000) });
      if (res.ok) return true;
      if (res.status === 503) {
        const j = await res.json().catch(() => null);
        if (j && j.name === APP_NAME) return true;
      }
    } catch { /* tunel henuz hazir degil */ }
    await new Promise((r) => setTimeout(r, stepMs));
  }
  return false;
}

// Tunel sureci: cloudflared'i baslatir, adresini bekler, saglik denetiminden gecirir. Adres alindiktan sonra surec
// kapanirsa onDown() cagrilir ve retryDelaysMs sirasiyla yeniden acmayi dener; yeni adres onUrl(url, { restored, late })
// ile gelir. stop() tuneli kapatir ve yeniden denemeyi durdurur.
//   spawnImpl(cmd, args, opts) -> { stdout, stderr, on('exit'), kill() } (testler sahte surec verir)
//   healthy(url, ms) -> Promise<boolean>
// v34 (12 Ara, kurum agi): QUIC (UDP 7844) kapali aglarda cloudflared varsayilan "auto" protokolde dakikalarca QUIC'i
// dener, TCP'ye (http2) gecmez; tunel baglanmaz (Cloudflare 530). Bu yuzden her denemede http2 (TCP 7844); QUIC'e
// gecilmez (kurum aginda yeniden denemenin quic'e gecmesi tuneli yine baglanmaz birakiyordu). NOMOS_TUNNEL_PROTOCOL ile
// degistirilebilir (or. auto, quic). Kurum guvenlik duvari api.trycloudflare.com istegini ara sira kesiyor (zaman asimi,
// baglanti sifirlama): yeniden denemeler kisa aralikla baslar. Tunel cloudflared "Registered tunnel connection" dedigi anda canli sayilir: kurum DNS'i yeni adresi
// ~60 sn gec cozuyordu (erken sorgunun "yok" cevabi 60 sn onbellekte kalir) ve yerel saglik denetimi calisan tuneli
// olduruyordu. Saglik denetimi yalniz bu sinyal hic gelmezse karar verir. Ilk acilis basarisizsa site yerelde acik
// kalir ve tunel arka planda denenir (onUrl late: true). cloudflared ciktisi logFile'a yazilir (tani).
export const TUNNEL_RETRY_DELAYS_MS = [3000, 5000, 10000, 20000, 30000, 60000, 60000, 60000, 60000, 60000];
export const TUNNEL_PROTOCOLS = [String(process.env.NOMOS_TUNNEL_PROTOCOL || '').trim() || 'http2'];
const REGISTERED_RE = /Registered tunnel connection/i;

// Tunelin baglandigi yerel adres (v49 T-2). Sunucu butun arayuzleri ya da 127.0.0.1'i dinliyorsa dogrudan IPv4: cloudflared "localhost"u
// once ::1'e cozebilir, orada ayni portu sonradan baska bir program acabilir
export function tunelHedefi(port, host = process.env.HOST) {
  const h = String(host || '').trim();
  return `http://${['', '0.0.0.0', '::', '127.0.0.1'].includes(h) ? '127.0.0.1' : 'localhost'}:${port}`;
}

export function createTunnelSupervisor({
  cloudflared,
  localUrl,
  spawnImpl = spawn,
  healthy = waitHealthy,
  urlTimeoutMs = 60000,
  healthMs = 120000,
  retryDelaysMs = TUNNEL_RETRY_DELAYS_MS,
  protocols = TUNNEL_PROTOCOLS,
  onUrl = () => {},
  onDown = () => {},
  onGiveUp = () => {},
  log = say,
  logFile = null, // cloudflared ciktisi buraya eklenir (her acilista bastan)
} = {}) {
  let child = null;
  let stopped = false;
  let attempt = 0;
  let opens = 0; // kac kez acildi: protokol sirasi (http2, quic, http2 ...)
  let retryTimer = null;
  let logStarted = false;
  let firstPending = false; // ilk acilis basarisizdi: arka planda gelen ilk adres "gec" adrestir (yeniden acilma degil)

  const writeLog = (text) => {
    if (!logFile) return;
    try {
      if (!logStarted) { fs.writeFileSync(logFile, ''); logStarted = true; }
      fs.appendFileSync(logFile, text);
    } catch { /* kayit yazilamadi: tunel yine calisir */ }
  };

  // Bir kez ac: adres alinip tunel baglaninca (ya da saglik denetimi gecince) url, degilse null (surec oldurulur)
  function openOnce() {
    return new Promise((resolve) => {
      let phase = 'waiting'; // waiting -> checking -> live | dead
      let url = null;
      let registered = false;
      const protocol = protocols.length ? protocols[opens % protocols.length] : null;
      opens++;
      const args = ['tunnel', '--no-autoupdate', ...(protocol ? ['--protocol', protocol] : []), '--url', localUrl];
      writeLog(`\n--- ${new Date().toISOString()} cloudflared ${args.join(' ')}\n`);
      let proc;
      try {
        proc = spawnImpl(cloudflared, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) {
        writeLog(`${e && e.message}\n`);
        resolve(null);
        return;
      }
      child = proc;
      const finish = (u) => {
        if (phase === 'live' || phase === 'dead') return;
        phase = u ? 'live' : 'dead';
        clearTimeout(timer);
        // Baglanamayan ya da sureyi asan tunel arkada acik kalmasin
        if (!u) { try { proc.kill(); } catch { /* zaten kapali */ } }
        resolve(u);
      };
      // adres de baglanti da gelmezse sure dolunca vazgecilir; adres geldiyse saglik denetimi karar verir
      const timer = setTimeout(() => { if (phase === 'waiting') finish(null); }, urlTimeoutMs);
      const onData = (buf) => {
        const text = String(buf);
        writeLog(text);
        if (phase !== 'waiting' && phase !== 'checking') return;
        if (REGISTERED_RE.test(text)) registered = true;
        if (!url) {
          const m = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
          if (m) url = m[0];
        }
        if (!url) return;
        // cloudflared Cloudflare'e baglandi: tunel calisir (yerel DNS yeni adresi gec cozebilir; disaridan calisir)
        if (registered && !stopped) { finish(url); return; }
        if (phase !== 'waiting') return;
        phase = 'checking';
        const checked = url;
        Promise.resolve(healthy(checked, healthMs)).catch(() => false).then((ok) => {
          if (phase === 'checking') finish(ok && !stopped ? checked : null);
        });
      };
      if (proc.stdout) proc.stdout.on('data', onData);
      if (proc.stderr) proc.stderr.on('data', onData);
      // cloudflared baslatilamadi (silindi, guncelleniyor, virus koruyucu engelledi): dinlenmeyen 'error' baslaticiyi,
      // onunla birlikte siteyi dusururdu. Basarisiz deneme sayilir, yeniden denenir
      proc.on('error', (e) => { writeLog(`${e && e.message}\n`); finish(null); });
      proc.on('exit', () => {
        clearTimeout(timer);
        if (phase === 'live') {
          if (child === proc) child = null;
          if (!stopped) down();
          return;
        }
        finish(null);
      });
    });
  }

  function down() {
    log('UYARI: İnternet bağlantısı (Cloudflare tüneli) koptu. Davet adresi artık çalışmıyor; yeniden açılmaya çalışılıyor...',
      'WARNING: The internet connection (Cloudflare tunnel) dropped. The invite address no longer works; trying to reopen it...');
    try { onDown(); } catch { /* bildirim hatasi tuneli durdurmasin */ }
    scheduleRetry();
  }

  function scheduleRetry({ first = false } = {}) {
    if (stopped) return;
    if (first) firstPending = true;
    if (attempt >= retryDelaysMs.length) {
      log('İnternet bağlantısı yeniden açılamadı. Site yalnız bu bilgisayarda ve aynı Wi-Fi ağında açık; internet adresi için başlatıcıyı kapatıp yeniden açın.',
        'The internet connection could not be reopened. The site is open only on this computer and the same Wi-Fi; to get an internet address, close the launcher and start it again.');
      try { onGiveUp(); } catch { /* yok say */ }
      return;
    }
    const delay = retryDelaysMs[attempt++];
    retryTimer = setTimeout(async () => {
      retryTimer = null;
      if (stopped) return;
      const url = await openOnce();
      if (stopped) return;
      if (url) {
        attempt = 0;
        const late = firstPending;
        firstPending = false;
        onUrl(url, { restored: !late, late });
      } else scheduleRetry();
    }, delay);
  }

  return {
    // Ilk acilis: adres ya da null. null ise site yerelde acik kalir ve tunel arka planda yeniden denenir; adres gelince
    // onUrl(url, { restored: false, late: true })
    async start() {
      const url = await openOnce();
      if (stopped) return null;
      if (url) onUrl(url, { restored: false, late: false });
      else scheduleRetry({ first: true });
      return url;
    },
    stop() {
      stopped = true;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      if (child) { try { child.kill(); } catch { /* zaten kapali */ } child = null; }
    },
    get child() { return child; },
    get attempts() { return attempt; },
  };
}

// cloudflared kaydi: veri klasorunun yaninda (komite dosyalarina karismaz). Her acilista bastan yazilir.
export function tunnelLogFile(dataDir) {
  try { return path.join(path.dirname(path.resolve(dataDir)), 'tunel-son.log'); } catch { return null; }
}

// Kurulum anahtari (gece denetimi 2): tunel acilinca adres herkese aciktir; komite acmayi ve ice aktarmayi yalniz
// anahtari bilen yapabilsin. NOMOS_SETUP_KEY verilmisse o kullanilir. Yoksa veri klasorundeki kurulum-anahtari.txt
// okunur; o da yoksa bir kez uretilip oraya yazilir (sonraki acilislarda ayni anahtar). Kullanicinin kendi
// bilgisayarindan (localhost) komite acmasi anahtar istemez. Doner: { key, file, created, fromEnv }
export const SETUP_KEY_FILE = 'kurulum-anahtari.txt';
const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // karisan harfler (I, O, 0, 1) yok

export function generateSetupKey() {
  const bytes = crypto.randomBytes(20);
  let out = '';
  for (let i = 0; i < 20; i++) {
    out += KEY_ALPHABET[bytes[i] % KEY_ALPHABET.length];
    if (i % 5 === 4 && i < 19) out += '-';
  }
  return out; // ornek: ABCDE-FGHJK-LMNPQ-RSTUV (yaklasik 100 bit)
}

export function ensureSetupKey(dataDir, env = process.env) {
  const fromEnv = typeof env.NOMOS_SETUP_KEY === 'string' ? env.NOMOS_SETUP_KEY.trim() : '';
  const file = path.join(dataDir, SETUP_KEY_FILE);
  if (fromEnv) return { key: fromEnv, file: null, created: false, fromEnv: true };
  try {
    const saved = fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (saved) return { key: saved, file, created: false, fromEnv: false };
  } catch { /* dosya yok: uretilir */ }
  const key = generateSetupKey();
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, '# Nomos kurulum anahtari / setup key\r\n'
    + '# Baska bir cihazdan komite acarken ya da proje dosyasi ice aktarirken istenir.\r\n'
    + '# Asked when creating a committee or importing a project file from another device.\r\n'
    + `${key}\r\n`, 'utf8');
  return { key, file, created: true, fromEnv: false };
}

// Kapanis: srv.close() timeoutMs icinde bitmezse, hata verirse ya da kaydedilemeyen komite kalirsa (close() -> { unsaved }: disk dolu,
// klasor yazilamiyor) iki dilli uyari ve cikis kodu 1 (denetim D-6, v49)
export const SHUTDOWN_TIMEOUT_MS = 15000;

export async function shutdownWithTimeout(srv, { timeoutMs = SHUTDOWN_TIMEOUT_MS, exit = (c) => process.exit(c), warn = sayErr } = {}) {
  let timer = null;
  const timedOut = new Promise((resolve) => { timer = setTimeout(() => resolve('timeout'), timeoutMs); });
  let result;
  try {
    result = await Promise.race([Promise.resolve(srv.close()).then((r) => (r && r.unsaved > 0 ? 'unsaved' : 'ok')), timedOut]);
  } catch (e) {
    result = 'error';
    warn(`Kapanışta hata: son değişiklikler kaydedilemedi (${e && e.message}).`,
      `Error on shutdown: the latest changes could not be saved (${e && e.message}).`);
  } finally {
    clearTimeout(timer);
  }
  if (result === 'timeout') {
    const sec = Math.round(timeoutMs / 1000);
    warn(`Kapanış ${sec} saniyede bitmedi: son değişiklikler kaydedilemedi. Bir dahaki açılışta otomatik yedekleri kontrol edin.`,
      `Shutdown did not finish in ${sec} seconds: the latest changes could not be saved. Check the automatic backups on the next start.`);
  }
  if (result === 'unsaved') {
    warn('Diske yazılamadı: son değişiklikler kaydedilemedi. Veri klasörünün yazılabilir olduğuna ve diskte yer olduğuna bakın.',
      'Could not write to disk: the latest changes could not be saved. Check that the data folder is writable and the disk has space.');
  }
  const code = result === 'ok' ? 0 : 1;
  exit(code);
  return code;
}

// Deneme kipi (--dry-run): hicbir sey kurmaz, veri klasorune dokunmaz, sunucu ve tunel acmaz; yalniz ne yapilacagini
// yazar. Baslaticilarin mantigi internet ve gercek komite verisi olmadan boyle denenir.
async function denemeKipi() {
  say('Deneme kipi (--dry-run): hiçbir şey kurulmaz, sunucu açılmaz.', 'Dry run (--dry-run): nothing is installed, no server is started.');
  const { uygunMu } = createRequire(import.meta.url)('./node-surumu.cjs');
  const v = process.versions.node;
  say(`Node.js v${v}: ${uygunMu(v) ? 'uygun' : 'ESKİ (en az 22.15)'}`, `Node.js v${v}: ${uygunMu(v) ? 'suitable' : 'TOO OLD (22.15 or later)'}`);
  const d = paketDurumu();
  if (!d.gerekli) say(`Paketler: tamam (${d.toplam} paket)`, `Packages: complete (${d.toplam} packages)`);
  else {
    const neden = `eksik ${d.eksik.length}, uyumsuz ${d.uyumsuz.length}${d.platformFarki ? ', başka işletim sistemi' : ''}`;
    const nedenEn = `missing ${d.eksik.length}, mismatched ${d.uyumsuz.length}${d.platformFarki ? ', another operating system' : ''}`;
    say(d.baglanti ? `Paketler: ${neden}; node_modules bağlantı olduğu için kurulmaz` : `Paketler: ${neden}; "${d.komut}" çalıştırılacak`,
      d.baglanti ? `Packages: ${nedenEn}; node_modules is a link, so nothing is installed` : `Packages: ${nedenEn}; "${d.komut}" would run`);
  }
  const { localDataDir, LEGACY_DATA_DIR } = await import('../../server/data-home.js');
  const dataDir = process.env.NOMOS_DATA_DIR || localDataDir() || LEGACY_DATA_DIR;
  say(`Veri klasörü: ${dataDir}`, `Data folder: ${dataDir}`);
  // SPEC-v23: ikinci yedegin yeri ve kapaliysa nedeni (yedek klasoru okunmaz, olusturulmaz)
  const { yedekAyari } = await import('../yedek/yedek.mjs');
  const { offLine } = await import('../../server/local-backup.js');
  const { karar } = yedekAyari();
  console.log(karar.enabled ? `  Yedek klasörü / Backup folder: ${karar.dir}` : offLine(karar.reason));
  for (const [tr, en] of karar.notes) say(tr, en);
  say(`Denenecek portlar: ${portListesi().join(', ')}`, `Ports to try: ${portListesi().join(', ')}`);
  const cf = process.env.NOMOS_NO_TUNNEL ? null : findCloudflared();
  say(`cloudflared: ${process.env.NOMOS_NO_TUNNEL ? 'kapalı (NOMOS_NO_TUNNEL)' : cf || 'yok, site bu bilgisayarda ve Wi-Fi ağında açılır'}`,
    `cloudflared: ${process.env.NOMOS_NO_TUNNEL ? 'off (NOMOS_NO_TUNNEL)' : cf || 'not found, the site opens on this computer and Wi-Fi'}`);
  const t = tarayiciKomutu('http://localhost:<port>');
  const komut = [t.cmd, ...t.args.map((x) => (x === '' ? '""' : x))].join(' ');
  say(`Tarayıcı: ${komut}`, `Browser: ${komut}`);
}

async function main() {
  process.chdir(ROOT);
  // Pencere kapanirken (macOS Terminal, Linux) cikti borusu kopabilir: yazma hatasi kapanistaki kaydi dusurmesin
  for (const s of [process.stdout, process.stderr]) s.on('error', () => {});
  // SPEC-v23: "Nomos Yedekten Geri Yükle" (macOS, Linux) ayni kabuk betiginden buraya gelir; paket kurulumu istemez
  if (process.argv.includes('--geri-yukle')) {
    const { main: yedekMain } = await import('../yedek/yedek.mjs');
    process.exitCode = await yedekMain(process.argv.slice(2).filter((a) => a !== '--geri-yukle'));
    return;
  }
  console.log('');
  line();
  say('NOMOS başlatılıyor...', 'Starting NOMOS...');
  line();

  if (process.argv.includes('--dry-run')) {
    await denemeKipi();
    return;
  }

  if (!paketleriHazirla()) process.exit(1);

  // Tunel arkasinda gercek ziyaretci IP'si (basarili giris tavani ve giris kuyrugunun adil sirasi adres basina islesin)
  process.env.TRUST_PROXY = process.env.TRUST_PROXY || 'loopback';
  // SPEC-v13 G-5: icerik guvenlik politikasi acik (sayfa internete tunelle acilir); kullanici NOMOS_CSP=0 verdiyse dokunulmaz
  if (String(process.env.NOMOS_CSP ?? '').trim() === '') process.env.NOMOS_CSP = '1';
  const { createSiteSupervisor } = await import('./site-bekcisi.mjs');
  const { uyanikTut } = await import('./uyanik.mjs');
  const { lanUrls } = await import('../../server/routes.js');

  // Veri klasoru bir kez, port denemelerinden once belirlenir: eski proje data/ klasoru OneDrive disina kopyalanir
  // (server/data-home.js). NOMOS_DATA_DIR verilmisse ona dokunulmaz.
  let dataDir = process.env.NOMOS_DATA_DIR || '';
  // SPEC-v23: veri klasorunde hic komite yoksa ve bu bilgisayarda yedek varsa geri yuklemeyi sorar. Eski klasorun
  // tasinmasindan ONCE: silinen veri klasorunun yerine eski (bayat) data/ kopyalanmadan once yedek sorulsun. Eski klasor
  // hic tasinmadiysa (pending) sorulmaz: once tasima denenir, dusse de sunucu eski klasorle calisir.
  try {
    const { yedekAyari, geriYuklemeSor, IPTAL } = await import('../yedek/yedek.mjs');
    const ayar = yedekAyari();
    const cevap = await geriYuklemeSor({ dataDir: ayar.dataDir, dir: ayar.karar.enabled ? ayar.karar.dir : null, pending: ayar.pending, eski: ayar.eski });
    if (cevap === IPTAL) {
      // Ctrl+C "hayir" degildir: site acilmaz, hicbir klasore dokunulmaz
      console.log('');
      say('Vazgeçildi. Hiçbir şey değişmedi, site açılmadı.', 'Cancelled. Nothing was changed and the site was not started.');
      process.exit(0);
    }
  } catch (e) {
    sayErr(`Yedek klasörüne bakılamadı (${e && e.message}); site yine açılıyor.`, `The backup folder could not be checked (${e && e.message}); the site is starting anyway.`);
  }
  const varsayilanYer = !dataDir;
  if (!dataDir) {
    const { prepareDataHome } = await import('../../server/data-home.js');
    let home;
    try {
      home = prepareDataHome();
    } catch (e) {
      if (e && e.code === 'NOMOS_LOCKED') {
        console.log('');
        say(e.message, e.messageEn || '');
        const p = e.info && Number(e.info.port);
        if (p > 0) openBrowser(`http://localhost:${p}`);
        process.exit(0);
      }
      const { folderProblem } = await import('../../server/data-home.js');
      const folder = folderProblem(e);
      if (!folder) throw e;
      sayErr(folder.tr, folder.en);
      process.exit(1);
    }
    for (const line of home.notes) console.log(line);
    dataDir = home.dir;
  }
  say(`Komiteler bu klasörde: ${dataDir}`, `Committees are in this folder: ${dataDir}`);

  const site = createSiteSupervisor({
    dataDir,
    defaultHome: varsayilanYer,
    ports: portListesi(),
    // Donma siniri: NOMOS_HANG_SECONDS (0: donma yoklanmaz). Verilmezse site-bekcisi.mjs HANG_MS
    ...(donmaSiniri() === null ? {} : { hangMs: donmaSiniri() }),
    onHang: (ms) => {
      console.log('');
      const dk = Math.max(1, Math.round(ms / 60000));
      say(`UYARI: Site yaklaşık ${dk} dakikadır yanıt vermiyor (donmuş). Kapatılıp aynı adreste yeniden açılıyor; komiteler kayıtlı, bu pencereyi kapatmayın.`,
        `WARNING: The site has not responded for about ${dk} minute${dk === 1 ? '' : 's'} (frozen). It is being closed and reopened at the same address; the committees are saved, do not close this window.`);
    },
    onTaken: (adres) => {
      console.log('');
      say(`UYARI: Bu bilgisayarda başka bir program sitenin portunu (${adres}:${site.port}) kullanmaya başladı. Site çalışıyor, Wi-Fi adresinden girenler bağlı kalır; ama bu bilgisayardan açılan adres ve internet adresi o programa gidiyor. O programı kapatın, site kendiliğinden düzelir.`,
        `WARNING: Another program on this computer started using the site's port (${adres}:${site.port}). The site is running and those who joined through the Wi-Fi address stay connected, but the address opened on this computer and the internet address now lead to that program. Close that program and the site recovers by itself.`);
    },
    onCrash: (reason, wait) => {
      const sn = Math.max(1, Math.round(wait / 1000));
      if (reason === 'HUNG') {
        say(`Donan site kapatıldı; ${sn} saniye içinde yeniden açılacak.`, `The frozen site was closed; it will reopen in ${sn} second${sn === 1 ? '' : 's'}.`);
        return;
      }
      console.log('');
      say(`UYARI: Site beklenmedik biçimde durdu (${reason}). ${sn} saniye içinde aynı adreste kendiliğinden yeniden açılacak; bu pencereyi kapatmayın.`,
        `WARNING: The site stopped unexpectedly (${reason}). It will reopen by itself at the same address in ${sn} second${sn === 1 ? '' : 's'}; do not close this window.`);
    },
    onRestored: () => say('Site yeniden açık. Adres değişmedi, açık sayfalar kendiliğinden bağlanır.',
      'The site is open again. The address did not change; open pages reconnect by themselves.'),
  });
  const { ready, failed } = await site.start();
  if (failed) {
    if (failed.code === 'NOMOS_LOCKED') {
      // Nomos zaten acik: ikinci kopya acilmaz, acik olani tarayicida gosteririz
      console.log('');
      say(failed.message, failed.messageEn || '');
      if (failed.lockPort > 0) openBrowser(`http://localhost:${failed.lockPort}`);
      process.exit(0);
    }
    if (failed.code === 'EADDRINUSE') {
      const ports = portListesi().join(', ');
      say(`Boş port bulunamadı (${ports}): başka programlar kullanıyor ya da Nomos zaten açık. O programı kapatıp yeniden açın.`,
        `No free port found (${ports}): other programs are using them, or Nomos is already running. Close that program and start again.`);
    }
    else sayErr(`Site açılamadı: ${failed.message}`, `The site could not be started: ${failed.messageEn || failed.message}`);
    process.exit(1);
  }
  const uyanik = uyanikTut();
  const localUrl = `http://localhost:${ready.port}`;
  // SPEC-v23: ikinci yedegin yeri ve son yedek zamani (tek satir)
  console.log(ready.folderLine);
  for (const [tr, en] of ready.notes) sayErr(tr, en);

  // Baska bir bilgisayarda cloudflared yoksa: kullaniciya sorup Windows'ta winget, macOS'ta Homebrew ile kurar; Linux'ta
  // ve Homebrew'suz macOS'ta yalniz nasil kurulacagini yazar. Sormadan hicbir sey kurulmaz; "hayir" denirse site yalniz
  // bu bilgisayarda ve ayni Wi-Fi'da acilir.
  function ask(question) {
    if (!process.stdin.isTTY) return Promise.resolve('');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((resolve) => rl.question(question, (a) => { rl.close(); resolve(String(a || '').trim().toLowerCase()); }));
  }
  async function ensureCloudflared() {
    const found = findCloudflared();
    if (found) return found;
    console.log('');
    say('Herkesin girebileceği internet adresi için küçük bir araç (Cloudflare "cloudflared") gerekiyor; bu bilgisayarda yok.',
      'An internet address everyone can open needs a small tool (Cloudflare "cloudflared"), which is not on this computer.');
    // macOS: Homebrew varsa sorup onunla kurar; Linux ve Homebrew'suz macOS: nasil kurulacagini yazar, site yerelde acilir
    const brew = process.platform === 'darwin' && spawnSync('sh', ['-c', 'command -v brew'], { encoding: 'utf8' }).status === 0;
    if (process.platform !== 'win32' && !brew) {
      say(process.platform === 'darwin'
        ? 'Kurmak için: Homebrew (https://brew.sh) kurup Terminal\'de "brew install cloudflared" yazın, sonra yeniden açın.'
        : 'Kurmak için: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/ adresindeki paketi kurun, sonra yeniden açın.',
      process.platform === 'darwin'
        ? 'To install it: install Homebrew (https://brew.sh), type "brew install cloudflared" in Terminal, then start again.'
        : 'To install it: install the package from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/ and start again.');
      say('Bu açılışta site yalnız bu bilgisayarda ve aynı Wi-Fi ağında açılacak.', 'This time the site opens only on this computer and the same Wi-Fi.');
      return null;
    }
    const a = await ask(`  Şimdi kurulsun mu${brew ? ' (brew install cloudflared)' : ''}? / Install it now? (E/Y = evet/yes, H/N = hayır/no): `);
    if (!['e', 'y', 'evet', 'yes'].includes(a)) return null;
    const r = brew
      ? spawnSync('brew', ['install', 'cloudflared'], { stdio: 'inherit' })
      : spawnSync('winget install --id Cloudflare.cloudflared -e --accept-source-agreements --accept-package-agreements', { stdio: 'inherit', shell: true });
    if (r.status !== 0) {
      say('Kurulamadı. Site yalnız bu bilgisayarda ve aynı Wi-Fi ağında açılacak.', 'Could not install it. The site will open only on this computer and the same Wi-Fi.');
      return null;
    }
    return findCloudflared();
  }

  let tunnel = null;
  // Tunel beklenirken (kotu agda dakikalar surer) site zaten aciktir: o sirada kapatilan pencere de once kaydeder.
  // Windows'ta baslatici olunce sunucu sureci de hemen oldurulur, bu yuzden isleyiciler tunelden once takilir
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    console.log('');
    say('Kapatılıyor, veriler kaydediliyor...', 'Shutting down, saving data...');
    if (tunnel) tunnel.stop();
    uyanik.stop();
    process.exit(await site.close());
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('SIGHUP', shutdown);

  let publicUrl = null;
  let setupKey = null;
  const cloudflared = process.env.NOMOS_NO_TUNNEL ? null : await ensureCloudflared(); // NOMOS_NO_TUNNEL: yalniz yerel ag
  if (closing) return;
  if (cloudflared) {
    // Tunel acilmadan once: adres herkese acilinca komite acma ve ice aktarma anahtar ister (sunucu her istekte okur)
    try {
      setupKey = ensureSetupKey(dataDir);
      site.setEnv({ NOMOS_SETUP_KEY: setupKey.key });
    } catch (e) {
      sayErr(`Kurulum anahtarı hazırlanamadı (${e.message}); komite açma herkese açık kalacak.`,
        `The setup key could not be prepared (${e.message}); creating committees stays open to everyone.`);
    }
    say('İnternet bağlantısı açılıyor (Cloudflare)...', 'Opening the internet connection (Cloudflare)...');
    tunnel = createTunnelSupervisor({
      cloudflared,
      localUrl: tunelHedefi(ready.port),
      // Davet ekrani delegelere bu adresi gostersin (sunucu /api/info'da her istekte okur)
      logFile: tunnelLogFile(dataDir),
      onUrl: (url, { restored, late }) => {
        site.setEnv({ NOMOS_PUBLIC_URL: url });
        if (!restored && !late) return;
        copyToClipboard(url);
        console.log('');
        if (late) {
          say('İNTERNET ADRESİ HAZIR (panoya kopyalandı). Herkes bu adresten girebilir; delegelere bunu gönderin:',
            'THE INTERNET ADDRESS IS READY (copied to the clipboard). Anyone can join at this address; send it to the delegates:');
        } else {
          say('İnternet bağlantısı yeniden açıldı. YENİ adres (panoya kopyalandı); delegelere bunu gönderin:',
            'The internet connection is back. NEW address (copied to the clipboard); send this to the delegates:');
        }
        console.log(`\n      ${url}\n`);
      },
      onDown: () => { site.setEnv({ NOMOS_PUBLIC_URL: null }); },
    });
    publicUrl = await tunnel.start();
    if (closing) return;
  }

  console.log('');
  line();
  if (publicUrl) {
    copyToClipboard(publicUrl);
    say('SİTE AÇIK. Herkes bu adresten girebilir (adres panoya kopyalandı):', 'THE SITE IS LIVE. Anyone can join at this address (copied to the clipboard):');
    console.log('');
    console.log(`      ${publicUrl}`);
    console.log('');
    say('Bu adresi delegelere gönderin. Komiteyi oluşturunca çıkan KATILIM KODUNU da verin.',
      'Send this address to the delegates. Also give them the JOIN CODE shown after you create the committee.');
    if (setupKey) {
      console.log('');
      say('KURULUM ANAHTARI (yalnız başka bir cihazdan komite açarken ya da içe aktarırken sorulur; delegelere VERMEYİN):',
        'SETUP KEY (asked only when creating or importing a committee from another device; do NOT give it to delegates):');
      console.log(`\n      ${setupKey.key}\n`);
      if (setupKey.file) say(`Anahtar şu dosyada saklanıyor: ${setupKey.file}`, `The key is kept in this file: ${setupKey.file}`);
    }
    // Bu bilgisayarin tarayicisi yerel adresle acilir: kendi bilgisayarindan komite acmak anahtar istemez (tunelden
    // gelen istek yerel sayilmaz). Davet ekrani yine internet adresini gosterir (/api/info publicUrl).
    openBrowser(setupKey ? localUrl : publicUrl);
  } else {
    // Wi-Fi adresleri /api/info ile ayni kuraldan: HOST=127.0.0.1 ise hic yok (genel denetim, deneyim D-2)
    const lan = lanUrls(process.env.HOST || '0.0.0.0', ready.port);
    say(lan.length ? 'İnternet adresi henüz alınamadı. Site şimdilik bu bilgisayarda ve aynı Wi-Fi ağında açık:' : 'İnternet adresi henüz alınamadı. Site şimdilik bu bilgisayarda açık:',
      lan.length ? 'No internet address yet. For now the site is open on this computer and the same Wi-Fi:' : 'No internet address yet. For now the site is open on this computer:');
    console.log('');
    console.log(`      ${localUrl}`);
    for (const u of lan) console.log(`      ${u}`);
    console.log('');
    if (setupKey) {
      say('Başka bir cihazdan komite açmak için kurulum anahtarı:', 'Setup key for creating a committee from another device:');
      console.log(`\n      ${setupKey.key}\n`);
    }
    if (tunnel) {
      say('İnternet adresi arka planda deneniyor; hazır olunca bu pencerede yazacak ve panoya kopyalanacak.',
        'The internet address is being retried in the background; when it is ready it will appear in this window and be copied.');
      const lf = tunnelLogFile(dataDir);
      if (lf) say(`Tünel kaydı (sorun olursa): ${lf}`, `Tunnel log (if there is a problem): ${lf}`);
      console.log('');
    }
    openBrowser(localUrl);
  }
  console.log('');
  say('ÖNEMLİ: Bu pencere açık kaldıkça site çalışır. Pencereyi kapatınca site kapanır.',
    'IMPORTANT: The site runs while this window is open. Closing the window shuts the site down.');
  say('Her açılışta internet adresi değişir; komiteler ve veriler kaybolmaz.',
    'The internet address changes on every start; committees and data are kept.');
  line();
  console.log('');
}

// NOMOS_HANG_SECONDS -> ms; yoksa ya da gecersizse null
export function donmaSiniri(v = process.env.NOMOS_HANG_SECONDS) {
  const n = String(v ?? '').trim() === '' ? NaN : Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 86400 ? Math.round(n * 1000) : null;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) await main();
