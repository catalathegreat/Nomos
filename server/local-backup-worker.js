// Komitelerin bu bilgisayardaki ikinci yedegi: is parcacigi (SPEC-v23). Yazma, sikistirma ve dogrulama burada calisir;
// sunucunun olay dongusu beklemez. Tek yedek alir ve kapanir.
import { parentPort, workerData } from 'node:worker_threads';
import { createBackup } from './local-backup-core.js';

try {
  parentPort.postMessage({ ok: true, result: await createBackup(workerData) });
} catch (e) {
  parentPort.postMessage({ ok: false, error: { message: String(e && e.message), messageEn: e && e.messageEn, code: e && e.code } });
}
