// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Basarim asamasinin (test/basarim/, npm test'in
// ikinci, seri asamasi) ortak yardimcilari. Bu dosya test degildir: "test/basarim/*.test.js" glob'una girmez.
//
// Basarim testlerinin sozlesmesi "makine bosken duvar saati" (SPEC-v26 4.4, SPEC-v27 2.5, SPEC-v29 kabul 12). Paralel
// takimin kendi yuku duvar saatini sisiriyordu (v34); bu testler bu yuzden takim bittikten sonra tek tek kosar. Karar hep
// duvar saatiyle verilir. Ana is parcacigi CPU suresi ve makine dolulugu yalniz hata metnine yazilir: duvar sinir ustu,
// CPU sinir altinda ve doluluk yuksekse olcum yukte bozulmustur; CPU da sinir ustuyse kod yavaslamistir.
import os from 'node:os';

// Butun mantiksal cekirdeklerin sayaclari (ms)
export const cpuAnlik = () => os.cpus().map((c) => ({ ...c.times }));

// Iki anlik arasinda makinenin dolu payi (0-1). Testin kendi iscileri de sayilir; yalniz tani icindir, karar verdirmez.
export function doluluk(a, b) {
  let bos = 0;
  let top = 0;
  b.forEach((x, k) => {
    if (!a[k]) return;
    for (const f of ['user', 'nice', 'sys', 'idle', 'irq']) {
      const d = (x[f] || 0) - (a[k][f] || 0);
      top += d;
      if (f === 'idle') bos += d;
    }
  });
  return top > 0 ? 1 - bos / top : 0;
}

// Ana is parcaciginin CPU suresi (ms). process.threadCpuUsage Node 23.9 ile geldi; engines 22.15'e de izin verir, islev
// yoksa NaN (yalniz tani). Windows'ta sayac saat kesmesiyle ornekler (~15,6 ms adim).
export const isParcacigiMs = typeof process.threadCpuUsage === 'function'
  ? () => { const u = process.threadCpuUsage(); return (u.user + u.system) / 1000; }
  : () => NaN;

export const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

// Asenkron basarim olcumunun pencereleri: ilk pencere hemen, sonrakiler artan aralikla. Yuk yalniz yavaslatir; sinir
// altindaki bir pencere bos makinede de sinir altindadir, yani pencere sayisi sozlesmeyi gevsetmez. En cok 5 pencere.
export const PENCERE_BEKLEME_MS = [1500, 3000, 6000, 12000];
