// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman takiminin Node sarmalayicisi (SPEC-v18 3).
// npm run duman [-- s04 s13 | --cekirdek | --basarim | --liste | --birim | --gorunur | --sakla | --json]
// Python'u bulur (sira: ZORBY_PYTHON, python, python3, py -3), Playwright'in kurulu oldugunu denetler ve
// tools/duman/kos.py'yi -I -B ile calistirir; cikis kodunu aynen gecirir. Python ya da Playwright yoksa iki dilli
// iletiyle ve 2 koduyla durur; hicbir seyi kendisi kurmaz, indirmez. Windows'ta PATH'teki "python" Python Install
// Manager'in takma adi olabilir; kurulu calisma zamani yoksa onu indirip kurar. Yoklama ve kos.py bu yuzden
// PYTHON_MANAGER_AUTOMATIC_INSTALL=false ile calisir (duzeltme D-1; pymanager.json "automatic_install" bu degiskeni okur).
// Cikis kodlari: 0 hepsi gecti, 1 en az bir senaryo dustu, 2 ortam eksik, 3 kullanim hatasi, 4 guvenlik bekcisi reddetti.
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const BURASI = path.dirname(fileURLToPath(import.meta.url));
export const CIKIS = Object.freeze({ tamam: 0, dustu: 1, ortam: 2, kullanim: 3, guvenlik: 4 });

// Python aday listesi: [komut, onek argumanlar]
export function pythonAdaylari(env = process.env, platform = process.platform) {
  const out = [];
  const ozel = String(env.ZORBY_PYTHON || '').trim();
  if (ozel) return [[ozel, []]]; // acikca verilmisse yalniz o denenir
  out.push(['python', []], ['python3', []]);
  if (platform === 'win32') out.push(['py', ['-3']]);
  return out;
}

// Yoklamanin ve kos.py'nin ortami: Install Manager'in kendiliginden kurulumu kapali (kullanici acmis olsa da)
export function yoklamaOrtami(env = process.env) {
  return { ...env, PYTHON_MANAGER_AUTOMATIC_INSTALL: 'false' };
}

// Adaylar sirayla denenir: ilk calisan Python 3 secilir. dene(komut, argumanlar) -> { status, stdout }
export function pythonSec(adaylar, dene) {
  for (const [komut, onek] of adaylar) {
    const r = dene(komut, [...onek, '-I', '-c', 'import sys; print(sys.version_info[0])']);
    if (r && r.status === 0 && String(r.stdout || '').trim() === '3') return [komut, onek];
  }
  return null;
}

// Ortam karari: { kod, tr, en } ya da null (ortam tamam)
export function ortamKarari(python, playwrightVar) {
  if (!python) {
    return {
      kod: CIKIS.ortam,
      tr: 'Python bulunamadı. Python 3 kurun ya da ZORBY_PYTHON ile yolunu verin.',
      en: 'Python was not found. Install Python 3 or set its path with ZORBY_PYTHON.',
    };
  }
  if (!playwrightVar) {
    return {
      kod: CIKIS.ortam,
      tr: 'Playwright kurulu değil: python -m pip install playwright, ardından python -m playwright install chromium. Betik bunları kendisi kurmaz.',
      en: 'Playwright is not installed: python -m pip install playwright, then python -m playwright install chromium. The script does not install them by itself.',
    };
  }
  return null;
}

export const dene = (komut, args) => {
  try {
    return spawnSync(komut, args, { encoding: 'utf8', timeout: 15000, windowsHide: true, env: yoklamaOrtami() });
  } catch {
    return null;
  }
};

function main() {
  const python = pythonSec(pythonAdaylari(), dene);
  let pw = false;
  if (python) {
    const r = dene(python[0], [...python[1], '-I', '-c', 'import playwright.sync_api']);
    pw = !!r && r.status === 0;
  }
  const k = ortamKarari(python, pw);
  if (k) {
    console.error(`  ${k.tr}\n  ${k.en}`);
    process.exit(k.kod);
  }
  const betik = path.join(BURASI, 'kos.py');
  const cocuk = spawn(python[0], [...python[1], '-I', '-B', betik, ...process.argv.slice(2)], { stdio: 'inherit', windowsHide: true, env: yoklamaOrtami() });
  // Ctrl+C ayni konsoldaki Python'a da gider; sarmalayici erken cikmaz, Python'un temizligini bekler
  const bekle = () => {};
  for (const sig of ['SIGINT', 'SIGBREAK', 'SIGTERM']) {
    try { process.on(sig, bekle); } catch { /* platformda yok */ }
  }
  cocuk.on('exit', (code, signal) => process.exit(code === null ? (signal ? CIKIS.dustu : CIKIS.dustu) : code));
  cocuk.on('error', () => process.exit(CIKIS.ortam));
}

const anaMi = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (anaMi) main();
