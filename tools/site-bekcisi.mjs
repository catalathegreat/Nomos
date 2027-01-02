// Site bekcisi (SPEC-v40 1): sunucuyu ayri surecte (tools/site-sureci.mjs) acar; surec beklenmedik bicimde kapanirsa ayni
// portta yeniden acar. Tunel baslaticida kaldigi icin internet adresi degismez, acik sayfalar kendiliginden baglanir.
// v49: cokmeyen ama donan surec de ayni yoldan gecer. Site acikken saglik ucu (/api/health) duzenli sorulur; hangMs boyunca HIC yanit
// gelmezse surecin kendisine (IPC) sorulur: portu sonradan baska bir program tutmussa (Windows 127.0.0.1'i ona verir) yanit oradan gelmiyordur,
// site saglamdir ve kapatilmaz. Port surecteyse saglik ucu bir kez daha sorulur; yine yanit yoksa surec kapatilip yeniden acilir.
// Her degisiklik 300 ms icinde diske yazildigi icin (server/db.js) donmadan onceki is yerindedir.
import path from 'node:path';
import http from 'node:http';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CHILD = path.join(path.dirname(fileURLToPath(import.meta.url)), 'site-sureci.mjs');
// Art arda cokmede artan bekleme; son deger surer (vazgecilmez: konferans surerken site geri gelmeli)
export const RESTART_DELAYS_MS = [500, 2000, 5000, 10000, 30000, 60000];
export const STABLE_MS = 60000; // bu kadar ayakta kalan site "saglam" sayilir, bekleme bastan baslar
// Yeniden acilirken bu surede hazir olmayan (takilan) surec oldurulup yeniden denenir; her takilmada sure uzar (cok buyuk
// veri yavas yuklenebilir). Ilk acilista uygulanmaz: pencerenin basinda biri vardir
export const START_TIMEOUT_MS = 120000;
export const CLOSE_TIMEOUT_MS = 18000; // sunucunun kendi kapanis siniri (15 sn) + pay
// Donma siniri: en uzun mesru is olan catisma hesabinin siniri (120 sn, server/war-runner.js; hesap zaten ayri is parcaciginda yapilir) ve
// bir dakika pay. Yanitin icerigine bakilmaz: kaydedemeyen sunucunun 503'u de "calisiyor" demektir
export const HANG_MS = 180000;
export const HEALTH_EVERY_MS = 10000;
export const HEALTH_TIMEOUT_MS = 10000;
export const PING_TIMEOUT_MS = 10000; // surecin kendi portunu yoklamasi en cok 8 sn (server/own-port.js, iki adres)
// Iki yoklama arasi beklenenin bu kadar katini asarsa bekcinin kendisi durmustur (uyku, askiya alma, tamamen dolu makine): sayac bastan
const STALL_FACTOR = 3;

// Sunucu yanit veriyor mu? Her HTTP yaniti evet; baglanamama ve zaman asimi hayir. Tek ayri durum: adimizi tasimayan 200, portu tutan baska
// bir web sunucusudur (v49 X-3; bizim saglik ucumuz name yazar, server/routes.js)
export function askHealth(port, timeoutMs = HEALTH_TIMEOUT_MS, host = process.env.HOST) {
  return new Promise((resolve) => {
    const req = http.get({ host: !host || host === '0.0.0.0' || host === '::' || host === 'localhost' ? '127.0.0.1' : host, port, path: '/api/health', agent: false });
    let text = '';
    const t = setTimeout(() => { end(false); }, timeoutMs);
    const end = (ok) => { clearTimeout(t); resolve(ok); req.destroy(); };
    req.on('response', (res) => {
      if (res.statusCode !== 200) { res.resume(); end(true); return; }
      res.on('data', (b) => { text += b; if (text.length > 4096) end(false); });
      res.on('end', () => end(text.includes('Zorby Map')));
      res.on('error', () => end(false));
    });
    req.on('error', () => { clearTimeout(t); resolve(false); });
  });
}

export function createSiteSupervisor({
  dataDir,
  defaultHome = false,
  ports = [3000],
  forkImpl = () => fork(CHILD, [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] }),
  restartDelaysMs = RESTART_DELAYS_MS,
  stableMs = STABLE_MS,
  startTimeoutMs = START_TIMEOUT_MS,
  closeTimeoutMs = CLOSE_TIMEOUT_MS,
  hangMs = HANG_MS, // 0: donma yoklanmaz
  healthEveryMs = HEALTH_EVERY_MS,
  healthTimeoutMs = HEALTH_TIMEOUT_MS,
  pingTimeoutMs = PING_TIMEOUT_MS,
  healthImpl = askHealth, // (port, timeoutMs) -> yanit geldi mi
  clock = () => performance.now(),
  onHang = () => {}, // (yanitsiz gecen ms): surec kapatilacak, ardindan onCrash('HUNG', ...)
  onTaken = () => {}, // (adres): surec saglam, portu o adreste baska bir program tutuyor (her tutulusta bir kez)
  onCrash = () => {}, // (cikis kodu, sinyal ya da 'HUNG', beklenecek ms)
  onRestored = () => {},
} = {}) {
  let child = null;
  let port = 0;
  let closing = false;
  let crashes = 0;
  let timer = null;
  let lastFail = null;
  let hung = 0;

  // Surec yasiyor mu, portu kendisinde mi? Doner: { taken } ya da null (yanit yok: olay dongusu donmus)
  function ping(proc) {
    return new Promise((resolve) => {
      const end = (r) => { clearTimeout(t); proc.off('message', on); resolve(r); };
      const on = (m) => { if (m && m.t === 'pong') end(m); };
      const t = setTimeout(() => end(null), pingTimeoutMs);
      proc.on('message', on);
      try { if (proc.connected) proc.send({ t: 'ping' }, () => {}); else end(null); } catch { end(null); }
    });
  }

  // Hazir surecin yoklanmasi. Doner: { stop, frozen }. Yalniz art arda gelen yanitsiz yoklamalar sayilir; tek yanit sayaci sifirlar
  function watch(proc) {
    const w = { frozen: false, stop() { stopped = true; clearTimeout(next); clearTimeout(kill); } };
    let stopped = !(hangMs > 0);
    let next = null;
    let kill = null;
    let silent = -1; // yanitsiz gecen sure; -1: son yoklama yanitliydi
    let taken = false;
    let at = clock();
    const ask = async () => {
      const ok = await Promise.resolve(healthImpl(port, healthTimeoutMs)).catch(() => false);
      if (stopped || closing) return;
      const now = clock();
      const took = now - at;
      at = now;
      // sure ilk yanitsiz yoklamanin bitisinden baslar
      silent = ok || took > STALL_FACTOR * (healthEveryMs + healthTimeoutMs) ? -1 : silent < 0 ? 0 : silent + took;
      if (ok) taken = false;
      if (silent < hangMs) { plan(); return; }
      const alive = await ping(proc);
      if (stopped || closing) return;
      // port surecte: onu tutan program tam bu sirada kapanmis olabilir, yanitsiz sayilan istekler ona gitmisti. Bir kez daha sorulur
      const back = alive && !alive.taken && await Promise.resolve(healthImpl(port, healthTimeoutMs)).catch(() => false);
      if (stopped || closing) return;
      if (alive && (alive.taken || back)) { // sayac bastan: surec sonradan donarsa bir sonraki sorusta yanitsiz kalir
        if (back) taken = false;
        else if (!taken) { taken = true; try { onTaken(alive.taken); } catch { /* bildirim hatasi yoklamayi durdurmasin */ } }
        silent = -1;
        at = clock();
        plan();
        return;
      }
      w.frozen = true;
      try { onHang(silent); } catch { /* bildirim hatasi yeniden acmayi durdurmasin */ }
      // Son anda cozulen surec kaydedip kendisi kapanir; cozulmeyen oldurulur
      try { if (proc.connected) proc.send({ t: 'close' }, () => {}); } catch { /* kapali */ }
      kill = setTimeout(() => { try { proc.kill('SIGKILL'); } catch { /* kapali */ } }, closeTimeoutMs);
    };
    const plan = () => { next = setTimeout(ask, healthEveryMs); if (next.unref) next.unref(); }; // baslaticiyi surecin kendisi ayakta tutar
    if (!stopped) plan();
    return w;
  }

  // Bir kez ac. Doner: { ready } ya da { failed }. Surec hazir oldugunda kapanirsa yeniden acilir. limitMs: hazir olma siniri
  function openOnce(tryPorts, limitMs = 0, again = false) {
    return new Promise((done) => {
      const proc = forkImpl();
      child = proc;
      let live = false;
      let since = 0;
      let failed = null;
      let limit = null;
      let health = null;
      const resolve = (r) => { clearTimeout(limit); done(r); };
      if (limitMs > 0) {
        limit = setTimeout(() => {
          if (closing) return; // kapanisin kendi siniri var
          hung++;
          failed = { code: 'TIMEOUT', message: '', messageEn: '' };
          try { proc.kill('SIGKILL'); } catch { /* kapali */ }
        }, limitMs);
      }
      proc.on('message', (m) => {
        if (!m) return;
        if (m.t === 'ready' && !live) { live = true; since = clock(); port = m.port; health = watch(proc); resolve({ ready: m }); }
        else if (m.t === 'failed') failed = m;
      });
      proc.on('error', (e) => { failed = failed || { code: 'SPAWN', message: e.message, messageEn: '' }; if (proc.exitCode === undefined || proc.pid === undefined) resolve({ failed }); });
      proc.on('exit', (code, signal) => {
        if (child === proc) child = null;
        if (health) health.stop();
        if (!live) { resolve({ failed: failed || { code: 'EXIT', message: String(signal || code), messageEn: '' } }); return; }
        if (closing) return;
        if (clock() - since >= stableMs) crashes = 0;
        restart(health && health.frozen ? 'HUNG' : signal || code);
      });
      proc.send({ t: 'start', ports: tryPorts, dataDir, defaultHome, ...(again ? { again } : {}) }, () => {});
    });
  }

  function restart(reason) {
    const wait = restartDelaysMs[Math.min(crashes, restartDelaysMs.length - 1)];
    crashes++;
    try { onCrash(reason, wait); } catch { /* bildirim hatasi yeniden acmayi durdurmasin */ }
    timer = setTimeout(async () => {
      timer = null;
      if (closing) return;
      const r = await openOnce([port], startTimeoutMs * (hung + 1), true);
      if (closing) return;
      if (r.ready) { lastFail = null; hung = 0; onRestored(); } else { lastFail = r.failed; restart(r.failed.code); }
    }, wait);
  }

  return {
    // Ilk acilis: { ready: { port, folderLine, notes } } ya da { failed: { code, message, messageEn, lockPort } }; ilk acilis
    // basarisizsa yeniden denenmez (neden kullaniciya yazilir)
    start: () => openOnce(ports),
    // Calisan sunucunun ortami: yeniden acilan surec de ayni degerleri alir (process.env'den turer)
    setEnv(set) {
      for (const [k, v] of Object.entries(set)) if (v === null) delete process.env[k]; else process.env[k] = String(v);
      if (child && child.connected) child.send({ t: 'env', set }, () => {});
    },
    // Kaydedip kapatir. Doner: cikis kodu
    async close() {
      closing = true;
      if (timer) { clearTimeout(timer); timer = null; }
      const proc = child;
      if (!proc) return 0;
      return new Promise((resolve) => {
        const t = setTimeout(() => { try { proc.kill('SIGKILL'); } catch { /* kapali */ } resolve(1); }, closeTimeoutMs);
        proc.once('exit', (code) => { clearTimeout(t); resolve(code === 0 ? 0 : 1); });
        if (proc.connected) proc.send({ t: 'close' }, () => {});
      });
    },
    get port() { return port; },
    get child() { return child; },
    get crashes() { return crashes; },
    get lastFail() { return lastFail; },
  };
}
