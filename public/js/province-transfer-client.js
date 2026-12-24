// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Il aktarma hesabinin isci istemcisi (v34).
// En agir il aktarimi (Nunavut -> Gronland) ~0,6-0,9 sn surer; hesap modul iscisinde (province-transfer-worker.js) yapilir,
// sayfa bu sirada tepki verir. Sunucu bu hesabi yapmaz: yalniz Kriz Masasi'nin tarayicisi oder.
//
// Kurallar:
// - Sonuc dogrudan transferProvinces cagrisiyla birebir aynidir (ayni kod; isciye yalniz hesaba girebilecek taraflar gider,
//   province-transfer.js transferArgs).
// - En son istek kazanir: yeni istek suren hesabi keser (isci kapatilir, gerekince yeniden acilir); eskisi ABORTED ile
//   reddedilir. Cagiran ABORTED'u sessizce birakir.
// - Isci acilamazsa (Worker yok, modul isci desteklenmiyor, CSP, 404, turf kurulmadi, READY_MS icinde hazir gelmedi) ya da
//   hesap sirasinda duserse hesap ana iste yapilir; isci oturum boyunca bir daha denenmez (countries-geo.js ile ayni kalip).
import { transferProvinces, transferArgs } from './province-transfer.js';

export const ABORTED = 'aborted';
export const READY_MS = 5000;

let worker = null;
let ready = null; // Promise<Worker|null>
let broken = false;
let seq = 0;
let cur = null; // { id, resolve, reject, fallback }
let readyMs = READY_MS;
let pending = null; // { resolve, timer }: hazir beklenen isci (durdurulunca bekleme hemen biter)

const yieldNow = () => new Promise((r) => setTimeout(r, 0));

function workerUrl() {
  return new URL('./province-transfer-worker.js', import.meta.url);
}

function stop() {
  const w = worker;
  worker = null;
  ready = null;
  if (w) { try { w.terminate(); } catch { /* zaten kapali */ } }
  const pd = pending;
  pending = null;
  if (pd) { clearTimeout(pd.timer); pd.resolve(null); }
}

// Isci calismadi: bir daha denenmez; bekleyen istek ana iste hesaplanir
function fail(why) {
  if (!broken) console.error('[il aktar] isci calismadi; hesap ana iste yapilacak', why);
  broken = true;
  stop();
  const c = cur;
  cur = null;
  if (c) c.fallback();
}

function spawn() {
  if (ready) return ready;
  if (broken || typeof Worker !== 'function') return Promise.resolve(null);
  let w;
  try {
    w = new Worker(workerUrl(), { type: 'module' });
  } catch (e) {
    fail(e && e.message);
    return Promise.resolve(null);
  }
  worker = w;
  const p = new Promise((resolve) => {
    const done = (v) => {
      if (pending && pending.resolve === resolve) { clearTimeout(pending.timer); pending = null; }
      resolve(v);
    };
    pending = { resolve, timer: setTimeout(() => { if (worker === w) fail('hazir mesaji gelmedi'); done(null); }, readyMs) };
    w.onmessage = (e) => {
      const d = e.data || {};
      if ('ready' in d) {
        if (worker !== w) { done(null); return; }
        if (d.ready) done(w);
        else { fail('turf yuklenmedi'); done(null); }
        return;
      }
      if (worker !== w || !cur || d.id !== cur.id) return;
      const c = cur;
      cur = null;
      if (d.ok) c.resolve(d.res);
      else c.fallback(); // iscide beklenmedik hata: ana iste ayni hesap (hata ayni bicimde doner)
    };
    w.onerror = (e) => {
      if (e && e.preventDefault) e.preventDefault();
      if (worker === w) fail(e && e.message);
      done(null);
    };
    w.onmessageerror = () => { if (worker === w) fail('messageerror'); };
  });
  ready = p;
  return p;
}

// Pencere acilinca isciyi isitir (ilk hesapta acilis beklenmez)
export function prewarmTransfer() {
  if (!broken && typeof Worker === 'function') spawn();
}

// Suren hesabi keser: bekleyen ABORTED ile reddedilir, isci kapatilir (yarim hesap CPU yakmasin)
export function cancelTransfer() {
  const c = cur;
  if (!c) return;
  cur = null;
  stop();
  c.reject(new Error(ABORTED));
}

// Pencere kapaninca: suren hesap kesilir, isci kapatilir (bellek birakilir; sonraki pencere yeniden isitir)
export function closeTransferWorker() {
  cancelTransfer();
  seq++; // spawn beklerken kapanan pencerenin istegi de dusmesin diye: o istek ABORTED alir
  stop();
}

// args: transferProvinces girdisi { provinces, sides, receiver, unheld }. Sonuc dogrudan cagriyla birebir aynidir.
export async function transferAsync(args) {
  const id = ++seq;
  cancelTransfer();
  const local = async () => {
    await yieldNow();
    return transferProvinces(args);
  };
  const w = await spawn();
  if (id !== seq) throw new Error(ABORTED); // beklerken daha yeni bir istek geldi ya da pencere kapandi
  if (!w || worker !== w) return local();
  const msg = { id, args: transferArgs(args) };
  return new Promise((resolve, reject) => {
    cur = { id, resolve, reject, fallback: () => { local().then(resolve, reject); } };
    try {
      w.postMessage(msg);
    } catch (e) {
      fail(e && e.message); // kopyalanamayan girdi: ana iste
    }
  });
}

export const isAborted = (e) => !!e && e.message === ABORTED;

// Test icin: durum sifirlanir (readyMs: hazir mesaji bekleme suresi)
export function _resetTransferClient({ readyMs: ms = READY_MS } = {}) {
  stop();
  pending = null;
  cur = null;
  broken = false;
  seq = 0;
  readyMs = ms;
}
