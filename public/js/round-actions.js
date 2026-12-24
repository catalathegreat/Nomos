// Zorby Map: kurgusal Model BM kriz haritasi. Gecmis paneli "Kriz turlari" bolumunun kayit noktalari (SPEC-v17 2.2).
// Tur oynaticisi (B) panels/log.js'e yazmadan basliga ve her tur satirina dugme ekler ve onizleme surerken yazma
// dugmelerini kilitler. panels/log.js bu modulu okur:
//   registerRoundsHeaderAction(fn)  fn() -> dugum | dugum dizisi | null; baslik satirina eklenir
//   registerRoundRowAction(fn)      fn(round) -> dugum | dugum dizisi | null; her tur satirina eklenir
//   isRoundWriteLocked()            true iken geri don, yeniden adlandir, sil, "Turu kaydet", "Tur sonu..." pasif
//   setRoundWriteLock(on)           kilidi degistirir; degisince dinleyiciler cagrilir (panel yeniden cizilir)
//   onRoundActionsChange(fn)        kayit ya da kilit degisince cagrilir; doner: aboneligi kaldiran islev
// Hata atan saglayici yok sayilir, oteki calisir (public/js/contextmenu.js registerMenuRows kalibi).

const headerProviders = [];
const rowProviders = [];
const listeners = new Set();
let locked = false;

function notify() {
  for (const fn of [...listeners]) {
    try { fn(); } catch (e) { console.error('[kayitlar] dinleyici hata verdi', e); }
  }
}

// Saglayici donusu: nesne (dugum) tek basina, dizi ise icindeki nesneler; geri kalan her sey atilir
function collect(fn, args, out) {
  let got;
  try {
    got = fn(...args);
  } catch (e) {
    console.error('[kayitlar] dugme saglayicisi hata verdi', e);
    return;
  }
  const list = Array.isArray(got) ? got : [got];
  for (const x of list) if (x && typeof x === 'object' && !Array.isArray(x)) out.push(x);
}

export function registerRoundsHeaderAction(fn) {
  if (typeof fn !== 'function') return;
  headerProviders.push(fn);
  notify();
}

export function registerRoundRowAction(fn) {
  if (typeof fn !== 'function') return;
  rowProviders.push(fn);
  notify();
}

export function roundsHeaderActions() {
  const out = [];
  for (const fn of headerProviders) collect(fn, [], out);
  return out;
}

export function roundRowActions(round) {
  const out = [];
  for (const fn of rowProviders) collect(fn, [round], out);
  return out;
}

export function isRoundWriteLocked() {
  return locked;
}

export function setRoundWriteLock(on) {
  const next = !!on;
  if (next === locked) return;
  locked = next;
  notify();
}

export function onRoundActionsChange(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
