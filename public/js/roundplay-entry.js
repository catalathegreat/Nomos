// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v17 B: tur oynaticisinin giris kayitlari (istemci girisi).
// Gecmis panelindeki "Kriz turlari" basligina "Turlari oynat" ve her tur satirina "Onizle" (round-actions.js
// registerRoundsHeaderAction, registerRoundRowAction). Onizleme surerken setRoundWriteLock(true): Gecmis panelinin yazma
// dugmeleri pasif. Agir oynatici kodu (roundplay.js) yalniz bir dugmeye basilinca import() ile tembel yuklenir; delege
// tarayicisi dosyayi hic indirmez. Bu modul map.js ve ui.js'i ice aktarmaz (Node'da da yuklenebilsin; dugumler yalniz
// tarayicida, saglayici cagrilinca kurulur). Init islevi her durumda hata atmamali (MODULES sozlesmesi).
import { registerRoundsHeaderAction, registerRoundRowAction, setRoundWriteLock } from './round-actions.js';
import { playlist } from './roundplay-core.js';
import { pageLeaving } from './leaving.js';
import { t } from '/shared/i18n.js';

const ICON = {
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
};

let inited = false;
let store = null;
let headBtn = null;
let seenRows = null; // son cizimde gorulen tur satirlari (baslik dugmesinin pasifligi icin); null: liste yok
let recalcQueued = false;
const rowBtns = new Map(); // tur kimligi -> ayni dugum: panel yeniden cizilse de odak donusu icin DOM'da kalir (K-2)
let modPromise = null;

function icon(name) {
  const s = document.createElement('span');
  s.className = 'ico';
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</svg>`;
  return s;
}

function button(className, onClick, ...children) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.addEventListener('click', onClick);
  b.append(...children);
  return b;
}

export function loadPlayer() {
  if (!modPromise) modPromise = import('./roundplay.js').catch((e) => { modPromise = null; throw e; });
  return modPromise;
}

async function open(startId, opener) {
  try {
    const m = await loadPlayer();
    m.openRoundPlayer({ store, startId, opener });
  } catch (e) {
    if (pageLeaving()) return; // 1. gecis U-5
    console.error('[oynatici] yuklenemedi', e);
  }
}

// Oynatilacak tur yoksa, liste yoksa ya da baglanti yoksa dugme pasif ve nedeni yazili (title + aria-label)
export function headerReason({ connected, rows }) {
  if (!connected) return t('Bağlantı yok; kayıtlar sunucudan okunur', 'No connection; save points are read from the server');
  if (!Array.isArray(rows)) return t('Kayıt listesi yükleniyor', 'Loading the save point list');
  if (playlist(rows).rounds === 0) return t('Oynatmak için en az bir kayıt noktası gerekir', 'At least one save point is needed to play');
  return '';
}

function recalc() {
  recalcQueued = false;
  if (!headBtn || !store) return;
  const label = t('Kayıtları oynat', 'Play save points');
  const reason = headerReason({ connected: !!store.connected, rows: seenRows });
  headBtn.disabled = !!reason;
  headBtn.title = reason || t('Kayıt noktalarını sırayla salt okunur önizle', 'Preview the save points in order, read-only');
  headBtn.setAttribute('aria-label', reason ? `${label}: ${reason}` : label);
}
// log.js dugumu her cizimde kaldirip yeniden ekler; odaktaki dugum yeniden eklenince odak kaybolur. Ayni dugum
// dondugu icin odak hemen geri verilir (oynaticidan cikinca odak acan dugmede kalsin, K-2).
// Dugum kaldirilinca odak once BODY'ye duser (blur, relatedTarget null), saglayici sonra cagrilir: son 1 sn icinde
// boyle kaybedilen odak da geri verilir. Kullanici odagi baska bir ogeye tasimissa (relatedTarget dolu) dokunulmaz.
let lostFocus = { btn: null, at: 0 };
function trackFocus(btn) {
  btn.addEventListener('blur', (e) => { lostFocus = e.relatedTarget ? { btn: null, at: 0 } : { btn, at: Date.now() }; });
  btn.addEventListener('focus', () => { lostFocus = { btn: null, at: 0 }; });
}
function keepFocus(btn) {
  if (typeof document === 'undefined' || !btn) return;
  const a = document.activeElement;
  const justLost = lostFocus.btn === btn && Date.now() - lostFocus.at < 1000 && (!a || a === document.body);
  if (a !== btn && !justLost) return;
  queueMicrotask(() => {
    if (btn.isConnected && document.activeElement !== btn) { try { btn.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
  });
}

function queueRecalc() {
  if (recalcQueued) return;
  recalcQueued = true;
  queueMicrotask(recalc);
}

function headerAction() {
  if (typeof document === 'undefined') return null;
  if (!headBtn) {
    const text = document.createElement('span');
    text.textContent = t('Kayıtları oynat', 'Play save points');
    headBtn = button('btn sm zm-rp-open', () => open('', headBtn), icon('history'), text);
    trackFocus(headBtn);
  }
  // satir saglayicilari ayni cizimde basliktan sonra cagrilir; pasiflik onlar toplandiktan sonra hesaplanir. Liste
  // bos ya da henuz gelmemisse satir cagrisi olmaz: "en az bir kayitli tur gerekir".
  seenRows = [];
  queueRecalc();
  keepFocus(headBtn);
  return headBtn;
}

function rowAction(round) {
  if (typeof document === 'undefined' || !round || typeof round.id !== 'string') return null;
  if (seenRows) seenRows.push(round);
  queueRecalc();
  // otomatik "geri yukleme oncesi" turlari oynatma listesinde yok
  if (playlist([{ ...round, missing: false }]).rounds === 0) return null;
  let btn = rowBtns.get(round.id);
  if (!btn) {
    btn = button('icon-btn zm-rp-row', () => open(round.id, btn), icon('eye'));
    trackFocus(btn);
    rowBtns.set(round.id, btn);
  }
  const missing = round.missing === true;
  const tip = missing ? t('Bu kaydın dosyası sunucuda yok; önizlenemez', "This save point's file is not on the server; it cannot be previewed")
    : t('Önizle', 'Preview');
  btn.disabled = missing;
  btn.title = tip;
  btn.setAttribute('aria-label', missing ? tip : t('Bu kaydı önizle', 'Preview this save point'));
  keepFocus(btn);
  return btn;
}

export function initRoundPlayEntry(c) {
  if (!c || !c.store) return;
  if (inited) return;
  inited = true;
  store = c.store;
  registerRoundsHeaderAction(headerAction);
  registerRoundRowAction(rowAction);
  if (typeof store.on === 'function') {
    store.on('preview', (p) => setRoundWriteLock(!!p));
    store.on('connection', () => recalc());
  }
}

export const init = initRoundPlayEntry;
