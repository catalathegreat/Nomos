// Paylasim paketi (gelistirme plani 17): uygulamayi baska birine gondermek icin tek komutla temiz bir zip uretir.
// Kullanim: npm run paketle   (ya da: node tools/paketle.mjs [--cikti KLASOR])
// Cikti: paket/zorby-map-<surum>-<YYYY-AA-GG>.zip; zip'in icinde her sey zorby-map/ klasorunun altindadir.
// Dahil: uygulama kodu (server, shared, public ve public/data), tools, test, belgeler, ornekler, baslatici.
// Haric: data/ (kullanicinin komiteleri; icine hic girilmez), raw/, docs/denetim, docs/katalog/arastirma, node_modules, .git ve noktali her
// dosya/klasor, paket/ (onceki ciktilar), *.log. Alan bir "Zorby Map Baslat.bat" ile paketleri kendisi kurar.
// v19 paket: zip Unix yapimli yazilir ve her kayit izin bitlerini tasir; .sh ve .command 0755 (macOS'ta cift tik,
// Linux'ta ./ ile calisir) ve satir sonlari LF'ye, .bat CRLF'ye cevrilir (cmd, yalniz LF'li dosyada etiketleri
// kacirabilir). Diger dosyalar birebir ve 0644. Windows'un "Tumunu ayikla"si izin bitlerini yok sayar.
// Ek arac gerekmez: zip Node'un zlib'iyle yazilir (server/zip.js, yerel yedekle ortak). Dosya ice aktarilinca hicbir sey baslamaz.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { zipYaz } from '../server/zip.js';
import { DATA_DIRS } from '../server/local-backup-core.js';

export { zipYaz };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const KOK_KLASOR = 'zorby-map';
export const CIKTI_KLASORU = 'paket';

// Kok dizine gore (/ ayracli) yollar: bunlarin kendisi ve alti pakete girmez
// 1. gecis P-6: docs/build eski ajan calisma notlaridir (bir dosyada kullanici adli gecici yol vardi); pakete girmez
// SPEC-v20 2: docs/katalog/arastirma hazir katalogun ham arastirma kayitlaridir (kaynak adresleri, gerekce); uygulama
// public/data/katalog.json kopyasini kullanir, ham kayitlar pakete girmez
export const HARIC_YOLLAR = ['data', 'raw', 'node_modules', 'docs/denetim', 'docs/build', 'docs/katalog/arastirma', 'docs/tasarim-v24', CIKTI_KLASORU];

// SPEC-v23 yerel yedekler: klasor adlari ve dosya kalibi (server/local-backup.js, local-backup-core.js ile ayni)
const YEDEK_KLASOR_ADLARI = ['Zorby Map Yedekleri', 'zorby-map-yedekler'];
const YEDEK_DOSYA_RE = /^Zorby Map \d{4}-\d{2}-\d{2} \d{2}-\d{2}.*\.zip$/;

// Geri yuklemenin kenara aldigi veri klasoru ("data-onceki-<zaman>", server/local-backup-restore.js)
const KENAR_KLASOR_RE = /-onceki-\d{4}-\d{2}-\d{2}/;

// Pakete girmeyecek mi? rel: kok dizine gore / ayracli yol
export function haricMi(rel) {
  if (rel === '.dockerignore') return false; // yayin paketi (docs/YAYIN.md): Docker derleme baglamini daraltir
  const parts = rel.split('/');
  if (parts.some((p) => p.startsWith('.'))) return true; // .git, .claude, .lock, .DS_Store, deploy/.env ...
  if (/\.log$/i.test(rel)) return true;
  // SPEC-v23: yerel yedekler (sifre ozeti tasir) proje klasorune konmus olsa da pakete girmez
  if (parts.some((p) => YEDEK_KLASOR_ADLARI.includes(p.normalize('NFC')) || YEDEK_DOSYA_RE.test(p) || KENAR_KLASOR_RE.test(p))) return true;
  return HARIC_YOLLAR.some((h) => rel === h || rel.startsWith(`${h}/`));
}

// Adi ne olursa olsun komite tasiyan bir veri klasoru mu? (sifre ozeti ve kurulum anahtari pakete girmesin: ZORBY_DATA_DIR
// proje icindeki bir klasoru gosteriyor olabilir). Oturumlar silinmis, yalniz yedek ya da gecmis kalmis olabilir: komite
// tasiyan her klasore bakilir.
export function veriKlasoruMu(abs) {
  if (fs.existsSync(path.join(abs, 'kurulum-anahtari.txt'))) return true;
  for (const alt of [...DATA_DIRS, 'backups']) {
    let adlar;
    try { adlar = fs.readdirSync(path.join(abs, alt)); } catch { continue; }
    if (adlar.some((n) => /^s_[a-z0-9]{6,24}(\.json|-|$)/.test(n))) return true;
  }
  return false;
}

// Adi ne olursa olsun yerel yedek dosyasi mi? Zip ise sonundaki merkez dizinde bu ozelligin iki dosyasinin adi aranir.
export function yedekDosyasiMi(abs) {
  let fd;
  try { fd = fs.openSync(abs, 'r'); } catch { return false; }
  try {
    const bas = Buffer.alloc(4);
    if (fs.readSync(fd, bas, 0, 4, 0) < 4 || bas.readUInt32LE(0) !== 0x04034b50) return false;
    const { size } = fs.fstatSync(fd);
    const son = Buffer.alloc(Math.min(size, 4 * 1024 * 1024));
    fs.readSync(fd, son, 0, son.length, size - son.length);
    return son.includes('dosyalar.json') && (son.includes('BENI OKU - READ ME.txt') || son.includes('veri/sessions/'));
  } finally { fs.closeSync(fd); }
}

// Paketlenecek dosyalar (kok dizine gore, / ayracli, sirali). Haric klasorlerin icine hic girilmez; sembolik baglar
// izlenmez. atlanan verilirse iceriginden taninip disarida birakilan komite klasorleri ve yedekler oraya eklenir.
export function paketDosyalari(root = ROOT, atlanan = []) {
  const out = [];
  const walk = (relDir) => {
    const abs = relDir ? path.join(root, ...relDir.split('/')) : root;
    const entries = fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const rel = relDir ? `${relDir}/${e.name}` : e.name;
      if (haricMi(rel) || e.isSymbolicLink()) continue;
      const tam = path.join(root, ...rel.split('/'));
      if (e.isDirectory()) {
        if (veriKlasoruMu(tam)) atlanan.push(`${rel}/`.normalize('NFC'));
        else walk(rel);
      } else if (e.isFile()) {
        if (yedekDosyasiMi(tam)) atlanan.push(rel.normalize('NFC'));
        else out.push(rel.normalize('NFC'));
      }
    }
  };
  walk('');
  return out;
}

// Paketteki izin ve satir sonu: kabuk betikleri calistirilabilir ve LF, .bat CRLF, gerisi oldugu gibi
export function paketKaydi(rel, data) {
  if (/\.(sh|command)$/i.test(rel)) return { data: Buffer.from(data.toString('latin1').replace(/\r\n/g, '\n'), 'latin1'), mode: 0o755 };
  if (/\.bat$/i.test(rel)) return { data: Buffer.from(data.toString('latin1').replace(/\r?\n/g, '\r\n'), 'latin1'), mode: 0o644 };
  return { data, mode: 0o644 };
}

// Yerel tarih YYYY-AA-GG
export function tarihDamgasi(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Paketi yazar. Doner: { file, files (zip icindeki adlar), bytes, atlanan }
export function paketle({ root = ROOT, outDir, tarih = new Date() } = {}) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const surum = String(pkg.version || '0.0.0').replace(/[^0-9A-Za-z.+-]/g, '_');
  const dir = outDir ? path.resolve(outDir) : path.join(root, CIKTI_KLASORU);
  const file = path.join(dir, `${KOK_KLASOR}-${surum}-${tarihDamgasi(tarih)}.zip`);
  const atlanan = [];
  const entries = paketDosyalari(root, atlanan).map((rel) => {
    const abs = path.join(root, ...rel.split('/'));
    const { data, mode } = paketKaydi(rel, fs.readFileSync(abs));
    return { name: `${KOK_KLASOR}/${rel}`, data, mode, mtime: fs.statSync(abs).mtime };
  });
  const zip = zipYaz(entries);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.yaziliyor`;
  fs.writeFileSync(tmp, zip);
  fs.renameSync(tmp, file);
  return { file, files: entries.map((e) => e.name), bytes: zip.length, atlanan };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const i = process.argv.indexOf('--cikti');
  const outDir = i > 0 ? process.argv[i + 1] : undefined;
  if (i > 0 && !outDir) {
    console.error('  --cikti icin bir klasor verin.\n  Give a folder after --cikti.');
    process.exit(2);
  }
  const res = paketle({ outDir });
  const mb = (res.bytes / 1048576).toFixed(1);
  console.log(`  Paket hazir: ${res.file} (${res.files.length} dosya, ${mb} MB)`);
  console.log(`  Package ready: ${res.file} (${res.files.length} files, ${mb} MB)`);
  console.log('  Komiteler (data/), ham veri, denetim dosyalari ve node_modules pakete girmedi.');
  console.log('  Committees (data/), raw data, audit files and node_modules were left out.');
  for (const a of res.atlanan) console.log(`  Komite verisi ya da yedek olduğu için pakete girmedi / left out because it holds committee data or a backup: ${a}`);
}
