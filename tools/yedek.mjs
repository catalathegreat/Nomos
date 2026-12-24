// Komitelerin bu bilgisayardaki yedekleri: listele, geri yukle, simdi yedekle (SPEC-v23). Kurgusal Model BM kriz haritasi;
// zararsiz egitim yazilimi. Yalniz Node'un kendisi gerekir (paket kurulumu istemez).
// Kullanim: "Zorby Map Yedekten Geri Yükle" dosyasina cift tiklayin (Windows'ta yedek zip'ini ustune birakmak da olur), ya da:
//   node tools/yedek.mjs                         listeden secerek geri yukle (terminalde)
//   node tools/yedek.mjs liste
//   node tools/yedek.mjs geri-yukle <dosya|no>   dolu veri klasorunu ezmez; onayla (terminalde sorar, yoksa --onayla)
//                                                mevcut klasor "<klasor>-onceki-<zaman>" adina TASINIR, silinmez
//   node tools/yedek.mjs <yedek.zip>             geri-yukle ile ayni
//   node tools/yedek.mjs simdi                   elle yedek
// --dry-run: ne yapilacagini yazar, hicbir sey yazmaz. Bilinmeyen bayrak reddedilir.
// Klasorler sunucununkiyle ayni: ZORBY_DATA_DIR ve ZORBY_BACKUP_DIR ya da varsayilan yerler (eski proje klasorundeki data/
// henuz tasinmadiysa o). Sunucu calisirken geri yukleme reddedilir. Dosya ice aktarilinca hicbir sey baslamaz (baslatici
// geriYuklemeSor'u cagirir).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { localDataDir, peekDataHome, LEGACY_DATA_DIR } from '../server/data-home.js';
import { acquireDataLock, LOCK_FILE } from '../server/lock.js';
import { createBackup, listBackups, backupInfo, verifyBackup, scanData, hasCommittees, openCommittees, sourceOf, whenText } from '../server/local-backup-core.js';
import { restoreBackup, asideFolders } from '../server/local-backup-restore.js';
import { resolveLocalBackup, defaultBackupDir, nestedDirs, reasonOf } from '../server/local-backup.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CIKIS = Object.freeze({ tamam: 0, hata: 1, kullanim: 2, vazgecildi: 3 });
// terminalSor'un Ctrl+C cevabi: "hayir" degil, cikmak istiyor
export const IPTAL = Symbol('ctrl-c');
// Secim listesinde bir kerede gosterilen yedek sayisi (yedek basina iki satir; soru ve en yenisi ayni ekranda kalsin)
export const LISTE_KISA = 10;

// Yedekten gelen ad baska bir bilgisayarda yazilmis olabilir: kontrol ve yon karakterleri ekrana gitmez
export const temiz = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '');
const iki = (out, tr, en) => out(`  ${temiz(tr)}\n  ${temiz(en)}`);
const evet = (a) => typeof a === 'string' && ['e', 'y', 'evet', 'yes'].includes(a.trim().toLowerCase());
const komite = (c) => (c.open || 0) + (c.archived || 0);

// Terminalden soru. Terminal yoksa bos metin (hayir); Ctrl+C: IPTAL
export function terminalSor(soru, { input = process.stdin, output = process.stdout } = {}) {
  if (!input.isTTY || !output.isTTY) return Promise.resolve('');
  const rl = readline.createInterface({ input, output });
  return new Promise((resolve) => {
    rl.on('SIGINT', () => { resolve(IPTAL); rl.close(); });
    rl.on('close', () => resolve(''));
    rl.question(soru, (a) => { resolve(String(a || '').trim()); rl.close(); });
  });
}
export const terminalVar = () => !!(process.stdin.isTTY && process.stdout.isTTY);

// Sunucunun kullanacagi klasorler ve yedek karari. elle: arac elle calistirildi (yedek kapaliyken de varsayilan yere bakar).
// Doner: { dataDir, karar, pending, eski } (pending ve eski: server/data-home.js peekDataHome)
export function yedekAyari({ env = process.env, platform = process.platform, home = os.homedir(), elle = false, legacyDir = LEGACY_DATA_DIR } = {}) {
  const yer = env.ZORBY_DATA_DIR
    ? { dir: path.resolve(env.ZORBY_DATA_DIR), pending: false, old: null }
    : peekDataHome({ legacyDir, targetDir: localDataDir(env, platform, home) });
  const dataDir = yer.dir;
  let karar = resolveLocalBackup({ dataDir, explicitData: !!env.ZORBY_DATA_DIR, env, platform, home });
  if (elle && !karar.enabled && ['off', 'explicit-data', 'production'].includes(karar.reason)) {
    const dir = defaultBackupDir(env, platform, home);
    if (dir && !nestedDirs(dir, dataDir, platform)) karar = { enabled: true, dir, isDefault: true, reason: '', notes: [] };
  }
  return { dataDir, karar, pending: yer.pending, eski: yer.old };
}

const boyut = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const eksik = (b) => (b.unreadable ? `, EKSİK / INCOMPLETE: ${b.unreadable}` : '');

function satir(b, no) {
  const n = komite(b.counts);
  const ek = b.counts.deleted ? `, çöpte / in trash: ${b.counts.deleted}` : '';
  return `  ${no}. ${whenText(b.createdAt)}  ${n} komite / committee(s)${ek}${eksik(b)}  ${boyut(b.bytes)}  ${temiz(b.name)}`;
}
function adlar(b) {
  const list = b.committees.map((c) => (temiz(c.name) || temiz(c.nameEn) || temiz(c.id)).slice(0, 60));
  if (!list.length) return '';
  return `     ${list.slice(0, 8).join(', ')}${list.length > 8 ? `, +${list.length - 8}` : ''}`;
}

function hataYaz(err, e) {
  if (e && e.messageEn) { iki(err, e.message, e.messageEn); return; }
  if (e && (e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EACCES')) {
    iki(err, `Klasör ya da dosya başka bir program tarafından kullanılıyor (açık bir klasör penceresi olabilir). Kapatıp yeniden deneyin. (${e.code})`,
      `A folder or file is in use by another program (perhaps an open folder window). Close it and try again. (${e.code})`);
    return;
  }
  const r = reasonOf(e && e.code);
  iki(err, `İşlem tamamlanamadı: ${r.tr} (${e && (e.code || e.message)})`, `The operation could not be completed: ${r.en} (${e && (e.code || e.message)})`);
}

const kilitli = (e) => e && e.code === 'ZORBY_LOCKED';
function kilitYaz(err) {
  iki(err, 'Zorby Map şu anda açık. Önce açık olan pencereyi kapatın, sonra yeniden deneyin. Hiçbir şey değişmedi.',
    'Zorby Map is running right now. Close its window first, then try again. Nothing was changed.');
}
const vazgecti = (out) => {
  iki(out, 'Vazgeçildi, hiçbir şey değişmedi.', 'Cancelled, nothing was changed.');
  return CIKIS.vazgecildi;
};

// Kenara alinan klasore donus (arac ve baslatici ayni cumleyi yazar)
function donus(out, dataDir) {
  const ad = path.basename(dataDir);
  iki(out, `Ona dönmek için: Zorby Map kapalıyken "${ad}" klasörünün adını değiştirin (varsa), sonra o klasörün adını "${ad}" yapın.`,
    `To go back to it: with Zorby Map closed, rename the "${ad}" folder (if there is one), then rename that folder to "${ad}".`);
}

// Veri klasorunde hic komite yokken yaninda "-onceki-" klasoru varsa soyler (geri yukleme yarida kesilmis olabilir)
function kenarYaz(out, dataDir) {
  const list = asideFolders(dataDir);
  if (!list.length) return;
  iki(out, `Veri klasöründe komite yok, ama yanında daha önce kenara alınmış bir klasör duruyor: ${list[0]}`,
    `The data folder has no committees, but a folder set aside earlier is next to it: ${list[0]}`);
  donus(out, dataDir);
}

async function geriYukle({ file, dataDir, moveAside, out, err, now }) {
  try {
    const r = await restoreBackup({ file, dataDir, moveAside, ...(now ? { now } : {}) });
    iki(out, `Geri yüklendi: ${komite(r.counts)} komite (${whenText(r.createdAt)} yedeği). Herkes kullanıcı adı ve şifresiyle yeniden girer.`,
      `Restored: ${komite(r.counts)} committee(s) (backup of ${whenText(r.createdAt)}). Everyone signs in again with their username and password.`);
    if (r.unreadable) {
      iki(out, `Bu yedek eksikti: alındığı sırada ${r.unreadable} dosya okunamamıştı. Eksik bir şey görürseniz daha eski bir yedeğe bakın.`,
        `This backup was incomplete: ${r.unreadable} file(s) could not be read when it was taken. If something is missing, look at an older backup.`);
    }
    if (r.aside) {
      iki(out, `Önceki klasörünüz silinmedi, burada duruyor: ${r.aside}`, `Your previous folder was not deleted; it is here: ${r.aside}`);
      donus(out, dataDir);
    }
    return CIKIS.tamam;
  } catch (e) {
    if (kilitli(e)) kilitYaz(err); else hataYaz(err, e);
    return CIKIS.hata;
  }
}

// Baslatici (SPEC-v23 8a): veri klasorunde hic komite yoksa ve yedek varsa sorar; evet ise geri yukler. Veri klasorunde
// komite varsa ya da klasor baska bir sunucudaysa hicbir sey yapmaz. Terminal yoksa sormaz, yalniz nasil yapilacagini
// yazar. Once bu veri klasorunun kendi yedekleri, sonra baska kaynaklarinki; bozuk yedekte bir oncekini onerir.
// pending: eski proje klasorundeki komiteler henuz tasinmadi; sunucu onlari kendisi acar, sorulmaz.
// eski: daha once tasinmis eski klasorde komite var (yeni yer bossa baslatici o bayat kopyayi kullanir; soru bunu soyler).
// dir null: yedek kapali; yalniz kenara alinmis klasor varsa soylenir.
// Doner: true (geri yuklendi) | false | IPTAL (Ctrl+C: baslatici hicbir seye dokunmadan cikar)
export async function geriYuklemeSor({
  dataDir, dir, pending = false, eski = null, sor = terminalSor, terminal = terminalVar(), out = (s) => console.log(s), err = (s) => console.error(s),
}) {
  if (pending) return false;
  const bos = !hasCommittees(dataDir);
  if (!bos && (!dir || openCommittees(dataDir) !== 0)) return false;
  if (fs.existsSync(path.join(dataDir, LOCK_FILE))) {
    try { acquireDataLock(dataDir).release(); } catch { return false; } // sunucu calisiyor: baslatici kendisi soyler
  }
  if (bos) kenarYaz(out, dataDir);
  let list = [];
  if (dir) { try { list = (await listBackups(dir)).filter((b) => komite(b.counts) > 0); } catch { return false; } }
  if (!list.length) return false;
  const source = sourceOf(dataDir);
  list = [...list.filter((b) => b.source === source), ...list.filter((b) => b.source !== source)];
  const ilk = list[0];
  if (!bos) {
    // Komite parcalari (gecmis, gorsel, cop) duruyor: kendiliginden dokunulmaz, ama yedegin varligi soylenir
    iki(out, `Veri klasöründe açık ya da arşivlenmiş komite yok; ${whenText(ilk.createdAt)} tarihli yedekte ${komite(ilk.counts)} komite var. Kaybolan bir şey varsa "Zorby Map Yedekten Geri Yükle" dosyasını çalıştırın.`,
      `The data folder has no open or archived committee; the backup of ${whenText(ilk.createdAt)} has ${komite(ilk.counts)} committee(s). If something is gone, run "Zorby Map Yedekten Geri Yükle".`);
    return false;
  }
  if (!terminal) {
    iki(out, `Veri klasörü boş; yedek klasöründe ${whenText(ilk.createdAt)} tarihli ${komite(ilk.counts)} komitelik bir yedek var. Geri yüklemek için "Zorby Map Yedekten Geri Yükle" dosyasını çalıştırın.`,
      `The data folder is empty; the backup folder has a backup of ${whenText(ilk.createdAt)} with ${komite(ilk.counts)} committee(s). To restore it, run "Zorby Map Yedekten Geri Yükle".`);
    return false;
  }
  for (const b of list) {
    const n = komite(b.counts);
    out('');
    iki(out, eski ? `Veri klasöründe komite yok. ${whenText(b.createdAt)} tarihli yedekte ${n} komite var:` : `Bu bilgisayarda hiç komite yok. ${whenText(b.createdAt)} tarihli yedekte ${n} komite var:`,
      eski ? `The data folder has no committees. The backup of ${whenText(b.createdAt)} has ${n} committee(s):` : `There are no committees on this computer. The backup of ${whenText(b.createdAt)} has ${n} committee(s):`);
    if (adlar(b)) out(adlar(b));
    if (b.source !== source) iki(out, 'Bu yedek başka bir bilgisayarda ya da başka bir veri klasöründe alınmış.', 'This backup was taken on another computer or from another data folder.');
    if (b.unreadable) iki(out, `Bu yedek eksik: alındığı sırada ${b.unreadable} dosya okunamamış.`, `This backup is incomplete: ${b.unreadable} file(s) could not be read when it was taken.`);
    if (eski) {
      const zaman = eski.newestAt ? whenText(eski.newestAt) : '?';
      iki(out, `Not: eski proje klasöründe ${zaman} tarihinde son kez değişmiş komiteler de var (${eski.dir}). "Hayır" derseniz onlar açılır.`,
        `Note: the old project folder also has committees, last changed ${zaman} (${eski.dir}). If you answer "no", those are opened.`);
    }
    const a = await sor('  Geri yüklensin mi? / Restore it? (E/Y = evet/yes, H/N = hayır/no): ');
    if (a === IPTAL) return IPTAL;
    if (!evet(a)) {
      if (list.length > 1) {
        iki(out, 'Başka bir yedek seçmek için siteyi kapatıp "Zorby Map Yedekten Geri Yükle" dosyasını çalıştırın.',
          'To choose another backup, close the site and run "Zorby Map Yedekten Geri Yükle".');
      }
      return false;
    }
    if (await geriYukle({ file: b.file, dataDir, moveAside: false, out, err }) === CIKIS.tamam) return true;
    if (hasCommittees(dataDir)) return false;
  }
  return false;
}

function kullanim(out) {
  out('  node tools/yedek.mjs [liste | geri-yukle <dosya|no> [--onayla] | <yedek.zip> | simdi] [--dry-run]');
}

// Terminalde listeden secim. Doner: yedek | null (vazgecildi)
async function secim(list, sor, out) {
  const yaz = (l) => { for (const [b, no] of l) { out(satir(b, no)); if (adlar(b)) out(adlar(b)); } };
  const numarali = list.map((b, i) => [b, i + 1]);
  yaz(numarali.slice(0, LISTE_KISA));
  const gizli = Math.max(0, list.length - LISTE_KISA);
  if (gizli) iki(out, `... ve ${gizli} eski yedek daha (hepsini görmek için "hepsi" yazın)`, `... and ${gizli} older backup(s) (type "hepsi" or "all" to see them)`);
  out('');
  for (let deneme = 0; deneme < 2;) {
    const a = await sor(`  Hangi yedek geri yüklensin? (1-${list.length}, boş = vazgeç) / Which backup should be restored? (1-${list.length}, empty = cancel): `);
    if (a === IPTAL || !a) return null;
    if (gizli && /^(hepsi|all)$/i.test(a)) {
      yaz([...numarali].reverse()); // en yenisi sorunun hemen ustunde
      out('');
      continue;
    }
    const b = /^\d{1,5}$/.test(a) ? list[Number(a) - 1] : null;
    if (b) return b;
    deneme++;
    iki(out, `Listede böyle bir numara yok: ${a}`, `There is no such number on the list: ${a}`);
  }
  return null;
}

// Doner: cikis kodu
export async function main(argv, {
  env = process.env, platform = process.platform, home = os.homedir(), sor = terminalSor, terminal = terminalVar(),
  out = (s) => console.log(s), err = (s) => console.error(s), now = 0, legacyDir = LEGACY_DATA_DIR,
} = {}) {
  const bayrak = argv.filter((a) => a.startsWith('--'));
  const onayla = bayrak.includes('--onayla');
  const kuru = bayrak.includes('--dry-run');
  let [komut = 'sec', hedef, ...fazla] = argv.filter((a) => !a.startsWith('--'));
  // Yedek zip'i dosyanin ustune birakildi (ya da tek arguman olarak verildi)
  const birakildi = /\.zip$/i.test(komut) && hedef === undefined && fs.existsSync(komut);
  if (birakildi) { hedef = komut; komut = 'geri-yukle'; fazla = []; }
  const { dataDir, karar } = yedekAyari({ env, platform, home, elle: true, legacyDir });
  for (const [tr, en] of karar.notes) iki(err, tr, en);
  if (bayrak.some((b) => !['--onayla', '--dry-run'].includes(b)) || fazla.length
    || !['sec', 'liste', 'geri-yukle', 'simdi'].includes(komut) || (komut === 'geri-yukle') !== (hedef !== undefined)) {
    kullanim(err);
    return CIKIS.kullanim;
  }
  const dir = karar.enabled ? karar.dir : null;
  if (!dir && !(komut === 'geri-yukle' && fs.existsSync(hedef))) {
    iki(err, 'Yedek klasörü belirlenemedi. ZORBY_BACKUP_DIR ile bir klasör verin.', 'The backup folder could not be determined. Set it with ZORBY_BACKUP_DIR.');
    return CIKIS.hata;
  }
  const kuruSon = () => {
    iki(out, 'Deneme kipi: hiçbir şey yazılmadı.', 'Dry run: nothing was written.');
    return CIKIS.tamam;
  };
  try {
    out('');
    if (dir) out(`  Yedek klasörü / Backup folder: ${dir}`);
    out(`  Veri klasörü / Data folder: ${dataDir}`);
    out('');
    if (komut === 'simdi') {
      if (kuru) {
        const s = await scanData(dataDir);
        const n = s.committees.filter((c) => c.where !== 'trash').length;
        iki(out, `Yedeklenecek: ${n} komite, ${s.files.length} dosya, ${boyut(s.bytes)}`, `Would be backed up: ${n} committee(s), ${s.files.length} files, ${boyut(s.bytes)}`);
        return kuruSon();
      }
      let surum = '0';
      try { surum = String(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '0'); } catch { /* yok */ }
      const r = await createBackup({ dataDir, dir, appVersion: surum, privateDir: karar.isDefault, verifyLatest: true, ...(now ? { now } : {}) });
      if (r.damagedLatest) iki(err, `Son yedek dosyası diskte bozulmuş, yenisi alındı: ${r.damagedLatest}`, `The last backup file is damaged on the disk; a new one was taken: ${r.damagedLatest}`);
      if (r.made) {
        iki(out, `Yedek alındı ve doğrulandı: ${r.name} (${komite(r.counts)} komite, ${boyut(r.bytes)})`, `Backup taken and verified: ${r.name} (${komite(r.counts)} committee(s), ${boyut(r.bytes)})`);
      } else if (r.reason === 'empty') iki(out, 'Yedeklenecek komite yok.', 'There are no committees to back up.');
      else iki(out, `Son yedekten beri değişiklik yok: ${r.latest.name}`, `Nothing has changed since the last backup: ${r.latest.name}`);
      const kayip = r.latest ? r.latest.unreadable || 0 : 0;
      if (kayip) {
        const liste = (r.unread || []).slice(0, 5).join(', ');
        iki(err, `Yedek eksik: ${kayip} dosya okunamadı (${liste})`, `The backup is incomplete: ${kayip} file(s) could not be read (${liste})`);
        return CIKIS.hata;
      }
      return CIKIS.tamam;
    }
    const bos = !hasCommittees(dataDir);
    if (bos && komut !== 'liste') kenarYaz(out, dataDir);
    const list = dir ? await listBackups(dir) : [];
    if (komut === 'liste' || komut === 'sec') {
      if (!list.length) {
        // Yeni bilgisayar: klasor hazir olsun, yedegin nereye konacagi belli olsun
        if (komut === 'sec' && !kuru) { try { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch { /* yol yine yazili */ } }
        iki(out, `Bu klasörde yedek yok: ${dir}  Başka bir bilgisayardan geliyorsanız yedek dosyasını bu klasöre kopyalayıp yeniden çalıştırın.`,
          `There are no backups in this folder: ${dir}  If you come from another computer, copy the backup file into this folder and run this again.`);
        return komut === 'liste' ? CIKIS.tamam : CIKIS.hata;
      }
      if (komut === 'liste') {
        list.forEach((b, i) => { out(satir(b, i + 1)); if (adlar(b)) out(adlar(b)); });
        out('');
        return CIKIS.tamam;
      }
    }
    let file = '';
    let secilen = null;
    if (komut === 'sec') {
      if (!terminal) {
        iki(err, 'Seçim için bir terminal gerekir. node tools/yedek.mjs geri-yukle <no> kullanın.', 'A terminal is needed to choose. Use node tools/yedek.mjs geri-yukle <number>.');
        return CIKIS.kullanim;
      }
      secilen = await secim(list, sor, out);
      if (!secilen) return vazgecti(out);
      file = secilen.file;
    } else {
      secilen = (/^\d{1,5}$/.test(hedef) ? list[Number(hedef) - 1] : list.find((x) => x.name === hedef)) || null;
      file = secilen ? secilen.file : path.resolve(hedef);
      if (!secilen && !fs.existsSync(file)) { iki(err, `Yedek bulunamadı: ${hedef}`, `Backup not found: ${hedef}`); return CIKIS.hata; }
      if (!secilen) secilen = await backupInfo(file);
    }
    out('');
    if (secilen) {
      iki(out, `Geri yüklenecek: ${whenText(secilen.createdAt)} yedeği, ${komite(secilen.counts)} komite${secilen.unreadable ? `, EKSİK (${secilen.unreadable} dosya okunamamış)` : ''} (${secilen.name})`,
        `To be restored: backup of ${whenText(secilen.createdAt)}, ${komite(secilen.counts)} committee(s)${secilen.unreadable ? `, INCOMPLETE (${secilen.unreadable} unreadable files)` : ''} (${secilen.name})`);
      if (adlar(secilen)) out(adlar(secilen));
    } else iki(out, `Geri yüklenecek: ${file}`, `To be restored: ${file}`);
    const dolu = !bos;
    if (dolu) {
      iki(out, 'DİKKAT: Veri klasöründe komite var. Onaylarsanız bugünkü klasör silinmez, adı "-onceki-" ekiyle değiştirilip kenara alınır; yerine yedekteki komiteler gelir.',
        'NOTE: The data folder has committees. If you confirm, today\'s folder is not deleted; it is renamed with "-onceki-" and set aside, and the committees in the backup take its place.');
    }
    if (kuru) {
      const v = await verifyBackup(file);
      iki(out, `Yedek sağlam: ${v.files.length} dosya, ${boyut(v.bytes)}.`, `The backup is sound: ${v.files.length} files, ${boyut(v.bytes)}.`);
      return kuruSon();
    }
    if (dolu ? !onayla : komut === 'sec' || (birakildi && terminal && !onayla)) {
      if (!terminal) {
        iki(err, 'Terminal yok: onaylamak için komuta --onayla ekleyin. Hiçbir şey değişmedi.', 'No terminal: add --onayla to the command to confirm. Nothing was changed.');
        return CIKIS.vazgecildi;
      }
      if (!evet(await sor('  Geri yüklensin mi? / Restore it? (E/Y = evet/yes, H/N = hayır/no): '))) return vazgecti(out);
    }
    return await geriYukle({ file, dataDir, moveAside: dolu, out, err, now });
  } catch (e) {
    hataYaz(err, e);
    return CIKIS.hata;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) process.exitCode = await main(process.argv.slice(2));
