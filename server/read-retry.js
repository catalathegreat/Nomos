// Metin dosyasi okuma (v49 T-3): yedekleme programi, virus taramasi ya da OneDrive dosyayi kisa sure kilitli tutabilir (EBUSY, EPERM).
// Gecici hata birkac kez denenir. Dosya yoksa hemen, okunamiyorsa son denemeden sonra hata firlar: cagiran "yok", "okunamadi" ve
// "okundu ama bozuk" hallerini ayri islesin. Paketsiz calisan araclar (tools/yedek.mjs) da kullandigi icin ice aktarimi yoktur.
import fs from 'node:fs';
import fsp from 'node:fs/promises';

export const READ_TRIES = 3;
const waitOf = (i) => 20 * 2 ** i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sleepSync = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* yoksa beklemeden */ } };

export const missing = (e) => e.code === 'ENOENT' || e.code === 'ENOTDIR';

export async function readTextRetry(file) {
  for (let i = 0; ; i++) {
    try { return await fsp.readFile(file, 'utf8'); } catch (e) {
      if (missing(e) || i + 1 >= READ_TRIES) throw e;
      await sleep(waitOf(i));
    }
  }
}

// before: yalniz testler (okuma hatasi benzetimi)
export function readTextRetrySync(file, { tries = READ_TRIES, before = null } = {}) {
  for (let i = 0; ; i++) {
    try { if (before) before(); return fs.readFileSync(file, 'utf8'); } catch (e) {
      if (missing(e) || i + 1 >= tries) throw e;
      sleepSync(waitOf(i));
    }
  }
}
