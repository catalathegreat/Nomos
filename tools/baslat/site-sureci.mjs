// Nomos sunucusunun ayri sureci (SPEC-v40 1). Baslatici (tools/baslat.mjs) bunu tools/site-bekcisi.mjs ile acar: sunucu
// coksede baslatici ve internet adresi (tunel) ayakta kalir, bu surec ayni portta yeniden acilir. Dogrudan calistirilmaz.
// Iletiler (IPC): gelen { t: 'start', ports, dataDir, defaultHome, again } | { t: 'env', set: { AD: deger | null } } | { t: 'ping' } | { t: 'close' }
//   giden { t: 'ready', port, folderLine, notes } | { t: 'failed', code, message, messageEn, lockPort }
//   | { t: 'pong', taken: portu tutan baska programin adresi ya da null }
// Cikis kodu: 0 her sey kaydedildi, 1 kaydedilemedi ya da acilamadi.
import { startServer } from '../../server/index.js';
import { portTakenBy } from '../../server/own-port.js';
import { folderProblem } from '../../server/data-home.js';
import { folderLine } from '../../server/local-backup.js';
import { shutdownWithTimeout } from './baslat.mjs';

for (const s of [process.stdout, process.stderr]) s.on('error', () => {});

let srv = null;
let starting = null;
let closing = false;

const send = (m) => new Promise((resolve) => {
  if (!process.connected) { resolve(); return; }
  try { process.send(m, () => resolve()); } catch { resolve(); }
});

// again: bekci ayni portta yeniden aciyor; adres zaten dagitildi, sonradan gelen baska bir program siteyi kapali tutmasin
async function open({ ports, dataDir, defaultHome, again = false }) {
  for (const port of ports) {
    try {
      srv = await startServer({ port, quiet: true, dataDir, localBackup: { defaultHome }, ownPort: !again });
      break;
    } catch (e) {
      if (e && e.code === 'EADDRINUSE') continue;
      const folder = folderProblem(e, dataDir);
      if (!folder && (!e || e.code !== 'NOMOS_LOCKED')) console.error(e);
      await send({ t: 'failed', code: (e && e.code) || 'ERROR', message: folder ? folder.tr : String((e && e.message) || e), messageEn: folder ? folder.en : (e && e.messageEn) || '',
        lockPort: Number(e && e.info && e.info.port) || 0 });
      process.exit(1);
    }
  }
  if (!srv) {
    await send({ t: 'failed', code: 'EADDRINUSE', message: '', messageEn: '', lockPort: 0 });
    process.exit(1);
  }
  await Promise.race([srv.localBackup.ready, new Promise((r) => { setTimeout(r, 2000).unref(); })]);
  await send({ t: 'ready', port: srv.port, folderLine: folderLine(srv.localBackup), notes: srv.localBackup.notes });
}

async function close() {
  if (closing) return;
  closing = true;
  if (starting) await starting.catch(() => {});
  if (!srv) process.exit(0);
  await shutdownWithTimeout(srv);
}

process.on('message', (m) => {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'start' && !starting) starting = open(m);
  else if (m.t === 'env' && m.set) {
    for (const [k, v] of Object.entries(m.set)) if (v === null) delete process.env[k]; else process.env[k] = String(v);
  } else if (m.t === 'ping' && srv && !closing) portTakenBy(srv.server).catch(() => null).then((taken) => send({ t: 'pong', taken }));
  else if (m.t === 'close') close();
});
// Baslatici penceresi kapandi ya da baslatici dustu: kayit yapilip kapanilir (sunucu arkada sahipsiz kalmasin). Windows'ta
// zorla oldurulen baslatici bu sureci de aninda dusurur (Node alt surecleri ayni is nesnesinde): son yarim saniye kaybolabilir
process.on('disconnect', close);
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, close);
