// Savas motoru isci is parcacigi (docs/SPEC-v7.md 4). Kurgusal MUN kriz oyunu: buyuk catismanin hesabi ana is parcacigini
// (op'lar, yayinlar, soketler) dondurmasin diye burada calisir. Tek kullanimlik: workerData { engineUrl, input } alir, motoru
// yukler, simulateBattle(input) sonucunu bir kez gonderir ve kapanir. Disk, ag ve oturum verisi yok; girdi yalniz
// server/war-runner.js'in kurdugu motor girdisidir.
// Mesaj: { ok: true, report } ya da { ok: false, message } (motor hata verdi ya da rapor kopyalanamadi).
import { parentPort, workerData } from 'node:worker_threads';

async function main() {
  const { engineUrl, input } = workerData || {};
  try {
    const mod = await import(engineUrl);
    if (typeof mod.simulateBattle !== 'function') throw new Error('simulateBattle bulunamadı');
    const report = mod.simulateBattle(input);
    parentPort.postMessage({ ok: true, report });
  } catch (e) {
    parentPort.postMessage({ ok: false, message: String((e && e.message) || e).slice(0, 500) });
  }
}

main();
