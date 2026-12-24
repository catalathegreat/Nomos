// Geri al / ileri al (docs/SPEC-v12.md bolum 2). Kurgusal Model BM kriz haritasi oyunu: zararsiz bir oyun aracinin
// "yaptigimi geri al" dugmeleri ve kisayollari. Yalniz Kriz Masasi; taraf gozuyle bakarken ve sunumda kapali.
//
// Sira sunucuda (server/undo.js), bu sekmenin anahtarina gore tutulur (public/js/api.js tabKey). Istemci yalniz
// siranin durumunu gosterir ve 'history:undo' / 'history:redo' ister; geri alinan degisiklik herkese siradan bir
// yama olarak gelir. Durum iki yoldan gelir: soketin 'history' olayi (baglaninca ve baska bir sey sirayi
// degistirince) ve sirayi degistiren islemin yaniti (api.js ikisini de store'da 'history' olayina cevirir).
//
// Kisayollar: Ctrl/Cmd+Z geri, Ctrl/Cmd+Y ve Ctrl/Cmd+Shift+Z ileri. Metin kutusu, textarea, secim kutusu ya da
// contenteditable odaktayken ve bir pencere acikken karismaz (tarayicinin kendi davranisi kalir). Yarim cizim, olcum ya da
// kaydedilmemis sinir varken tus cizimindir: draw.js once yakalar, son noktayi geri alir (v49 H-5, H-10). SPEC-v40 5 (D-02): acikken yazan ve "Ctrl+Z geri alir" diyen pencerelerde (ui.js modal undo: true; ulke durumu,
// Excel'den al) kisayol calisir; yazi kutusunun kendi geri almasi orada da kalir.
import { store } from './store.js';
import { op } from './api.js';
import { el, toast, dropToast } from './ui.js';
import { markWrite, syncOfflineNodes, offlineWriteText } from './offline.js';
import { t, getLang } from '/shared/i18n.js';
import { stepText } from './panels/log.js';

const ICONS = {
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
};

const state = { undo: 0, redo: 0, undoStep: null, redoStep: null };
let busy = false;
let box = null;
let buttons = null;

function icon(name) {
  return el('span.ico', {
    'aria-hidden': 'true',
    html: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`,
  });
}

// Siradaki geri alinacak hamlenin imzasi: bir bildirimin dugmesi, arada baska hamle yapildiysa onu geri almasin
export const nextUndo = () => JSON.stringify([state.undo, state.undoStep]);

// Dugmeler ve kisayol yalniz burada calisir
export function undoAvailable() {
  return store.isAdmin() && !store.isViewingAs();
}

// Dugme ipucu: "Geri al: A Ordusu taşındı (Ctrl+Z)". Adim yoksa ne yapacagini soyler.
export function buttonTip(dir, info = state) {
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
  const keys = dir === 'undo' ? (mac ? '⌘Z' : 'Ctrl+Z') : (mac ? '⌘⇧Z' : 'Ctrl+Y');
  const step = dir === 'undo' ? info.undoStep : info.redoStep;
  const count = dir === 'undo' ? info.undo : info.redo;
  if (!count || !step) {
    return dir === 'undo'
      ? t('Geri alınacak hamle yok', 'Nothing to undo')
      : t('İleri alınacak hamle yok', 'Nothing to redo');
  }
  const what = stepText(step);
  return dir === 'undo'
    ? t('Geri al: {x} ({k})', 'Undo: {x} ({k})', { x: what, k: keys })
    : t('İleri al: {x} ({k})', 'Redo: {x} ({k})', { x: what, k: keys });
}

const WHY = {
  changed: ['sonradan değişti', 'changed since'],
  missing: ['bağlı olduğu kayıt artık yok', 'what it belonged to is gone'],
  inUse: ['hâlâ kullanılıyor', 'still in use'],
  limit: ['sınır dolu', 'the limit is full'],
  // v12 duzeltme G-1, G-2: geri konsaydi o ana kadar gormeyen bir taraf gorecekti
  widened: ['kimin görebileceği değişti', 'who can see it has changed'],
  // v49 X-5: katman gizliyken icine konan ya da degisen ogeyi delegeler hic gormedi
  unseen: ['gizliyken içindekiler değişti', 'its contents changed while it was hidden'],
  // v24: girisin adi ve rengi ordusuyla birlikte doner; giris artik o tarafin degilse dokunulmaz
  signInLeft: ['giriş artık bu tarafta değil', 'the sign-in is no longer in this party'],
  signInMoved: ['giriş bu arada başka bir tarafa da bağlandı', 'the sign-in was also linked to another party'],
  signInStaff: ['giriş artık Kriz Masası', 'the sign-in is now Crisis Staff'],
};

// Hamlenin tek varligi atlandiginda (adim duser) bildirimin ikinci cumlesi
const ALONE = {
  changed: ['Bu arada yeniden düzenlendi; son hâli korundu.', 'It was edited again in the meantime; the latest version was kept.'],
  missing: ['Bağlı olduğu kayıt artık yok.', 'What it belonged to no longer exists.'],
  inUse: ['Hâlâ kullanılıyor.', 'It is still in use.'],
  limit: ['Sınır dolu.', 'The limit is full.'],
  widened: ['Bu arada kimin görebileceği değişti; kimseye yeni bir şey açılmasın diye olduğu gibi bırakıldı.',
    'Who can see it changed in the meantime; it was left as it is so nothing new is revealed to anyone.'],
  unseen: ['Gizliyken içindekiler değişti; delegeler görmesin diye gizli kaldı. Açmak için görünürlüğünü değiştirin.',
    'Its contents changed while it was hidden, so it stays hidden from delegates. To open it, change its visibility.'],
  signInLeft: ['Giriş artık bu tarafta değil; adı ve rengi olduğu gibi kaldı.', 'The sign-in is no longer in this party; its name and color were left as they are.'],
  signInMoved: ['Giriş bu arada başka bir tarafa da bağlandı; adı ve rengi olduğu gibi kaldı.',
    'The sign-in was also linked to another party in the meantime; its name and color were left as they are.'],
  signInStaff: ['Giriş artık Kriz Masası; adı ve rengi olduğu gibi kaldı.', 'The sign-in is now Crisis Staff; its name and color were left as they are.'],
};

// SPEC-v13 M-4: catisma raporu listeden cikti (en cok 50 rapor tutulur; once uygulanmamis en eskiler atilir)
const REPORT_GONE = {
  why: ['rapor listeden çıktı', 'the report dropped off the list'],
  alone: ['Çatışma raporu listeden çıktı (silindi ya da en çok 50 rapor tutulduğu için yer açmak üzere atıldı).',
    'The battle report dropped off the list (it was deleted, or removed to make room because at most 50 reports are kept).'],
};
// Silinen girisler tek satirda sayiyla (server/undo.js planSigns)
const signInsGone = (x) => t('{n} giriş silinmiş', x.count === 1 ? '{n} sign-in was deleted' : '{n} sign-ins were deleted', { n: x.count });
const reportGone = (x) => !!x && x.kind === 'battles' && x.why === 'missing';

// SPEC-v25 9.2: yalniz komutanlik bagi geri alinacak oge (server/undo.js step.links)
const linkChanged = (x) => !!x && x.link === true && x.why === 'changed';
const linkGone = (x) => !!x && x.link === true && x.why === 'missing';
const itemsGone = (n) => t('{n} öğe silinmiş', n === 1 ? '{n} item was deleted' : '{n} items were deleted', { n });
// SPEC-v25 9.6: kaldirilacak ya da tarafi degisecek komutanliga sonradan baglananlar
const attachedLater = (n) => t('bu komutanlığa sonradan bağlanan {n} birlik var',
  n === 1 ? '{n} unit was attached to this command later' : '{n} units were attached to this command later', { n });
// SPEC-v25 9.5: bagi geri yazilamayan (hedefi artik gecersiz) ogeler
const linksLost = (n) => (n > 0 ? t('{n} birliğin bağı geri gelmedi', n === 1 ? '{n} link was not restored' : '{n} links were not restored', { n }) : '');
// SPEC-v25 9.8: bolunmez birlik adimlari ve reddedilince engelleyenlerden adiyla yazilanlarin sayisi
const WHOLE_UNIT_KINDS = new Set(['unit:split', 'unit:merge', 'unit:reinforce', 'unit:surrender', 'command:setFaction']);
const BLOCKERS_SHOWN = 3;

// Atlanan varliklarin kisa listesi: "Mavi Tugay (sonradan değişti)". max: adiyla yazilanlarin en cogu
export function skippedText(h, max = Infinity) {
  const all = Array.isArray(h && h.skipped) ? h.skipped : [];
  const list = all.slice(0, max);
  const gone = list.filter(linkGone).length;
  const names = list.filter((x) => !linkGone(x)).map((x) => {
    if (x.count) return signInsGone(x);
    const why = reportGone(x) ? REPORT_GONE.why : (WHY[x.why] || WHY.changed);
    const text = x.linked ? attachedLater(x.linked) : linkChanged(x) ? t('bağı sonradan değişti', 'its link has changed since') : t(why[0], why[1]);
    return `${t(x.name || '', x.nameEn || x.name || '')} (${text})`;
  });
  if (gone) names.push(itemsGone(gone));
  const more = Math.max(0, (Number(h && h.skippedCount) || 0) - list.length);
  if (more) names.push(t('{n} kayıt daha', '{n} more', { n: more }));
  return names.join(', ');
}

function leftText(left) {
  if (!left) return '';
  const how = left.ahead ? t('değişmedi', 'did not change') : t('geri dönmedi', 'did not go back');
  const match = t('kartta Eşitle ile düzelir', 'use Match on the card');
  return [
    left.name ? t('Girişin adı {how}: delege hâlâ {n} görür; {fix}', 'The sign-in name {how}: delegates still see {n}; {fix}', {
      how, n: t(left.name, left.nameEn || left.name), fix: left.byHand ? t('giriş ayarlarından düzelir', 'change it in the sign-in settings') : match,
    }) : '',
    left.color ? t('Girişin rengi {how}; {fix}', 'The sign-in color {how}; {fix}', { how, fix: match }) : '',
    left.signIns ? t('Silinen {n} giriş geri gelmedi', left.signIns === 1 ? '{n} deleted sign-in did not come back' : '{n} deleted sign-ins did not come back', { n: left.signIns }) : '',
  ].filter(Boolean).join('. ');
}

// SPEC-v25 9.8: yarim geri alinmayan adimi engelleyenler ve elle yolu
function blockedText(h) {
  const list = t('Engelleyen: {list}.', 'Blocked by: {list}.', { list: skippedText(h, BLOCKERS_SHOWN) });
  return h.step.action === 'command:setFaction' ? list : `${list} ${t('Gerekirse elle birleştirin ya da bölün.', 'Split or merge by hand if needed.')}`;
}

// Sonuc bildirimi. Doner: { text, kind }
export function resultText(h) {
  const dir = h && h.dir === 'redo' ? 'redo' : 'undo';
  if (!h || h.empty) {
    return {
      text: dir === 'undo' ? t('Geri alınacak hamle yok.', 'Nothing to undo.') : t('İleri alınacak hamle yok.', 'Nothing to redo.'),
      kind: 'info',
    };
  }
  const what = stepText(h.step);
  if (h.dropped) {
    const head = dir === 'undo' ? t('Geri alınamadı: {x}.', 'Could not undo: {x}.', { x: what }) : t('İleri alınamadı: {x}.', 'Could not redo: {x}.', { x: what });
    const only = Array.isArray(h.skipped) && h.skipped.length === 1 && (Number(h.skippedCount) || 0) <= 1 ? h.skipped[0] : null;
    const one = only && only.kind === 'govs' && h.step && h.step.gameDate ? null : only; // tarih donmediyse engelleyen ulke adiyla yazar (BR-07)
    const why = one ? (reportGone(one) ? REPORT_GONE.alone : (ALONE[one.why] || ALONE.changed)) : null;
    const said = !one ? '' : one.count ? signInsGone(one) : linkGone(one) ? itemsGone(1) : one.linked ? attachedLater(one.linked)
      : linkChanged(one) ? t('Bağı bu arada değişti; bugünkü bağı korundu', 'Its link changed in the meantime; the current link was kept') : '';
    const tail = h.step && WHOLE_UNIT_KINDS.has(h.step.action) && h.skippedCount ? blockedText(h)
      : said ? `${said.slice(0, 1).toLocaleUpperCase(getLang())}${said.slice(1)}.` : why ? t(why[0], why[1]) : t('Dokunduğu kayıtlar sonradan değişti: {list}.', 'What it touched has changed since: {list}.', { list: skippedText(h) });
    return {
      text: `${head} ${tail}`,
      kind: 'warn',
    };
  }
  let head = dir === 'undo' ? t('Geri alındı: {x}', 'Undone: {x}', { x: what }) : t('İleri alındı: {x}', 'Redone: {x}', { x: what });
  // v24: girisin adi ve rengi tarafla birlikte doner; geride kalani (girisleri tasimayan eski adim, silinen giris) sunucu soyler
  // (server/undo.js leftBehind).
  const left = leftText(h.left);
  if (left) head = `${head}. ${left}`;
  const lost = linksLost(Number(h.lostLinks) || 0);
  if (lost) head = `${head}. ${lost}`;
  if (h.skippedCount) {
    return {
      text: `${head}. ${t('Dokunulmayanlar: {list}.', 'Left as they are: {list}.', { list: skippedText(h) })}`,
      kind: 'warn',
    };
  }
  return { text: lost ? `${head}.` : head, kind: lost ? 'warn' : 'ok' };
}

function render() {
  if (!box) return;
  const on = undoAvailable();
  box.hidden = !on;
  if (!on || !buttons) return;
  for (const dir of ['undo', 'redo']) {
    const b = buttons[dir];
    const count = dir === 'undo' ? state.undo : state.redo;
    const tip = store.connected ? buttonTip(dir) : offlineWriteText();
    b.title = tip;
    b.setAttribute('aria-label', tip);
    // cevrimdisi kapatma offline.js kalibiyla (data-zm-offline); adim yoksa ya da istek suruyorsa ayrica kapali
    delete b.dataset.zmOffline;
    b.disabled = !count || busy;
    if (!b.disabled) syncOfflineNodes([b], store.connected);
  }
}

// Istek surerken gelen basislar sirayla uygulanir (v12 duzeltme A5: hizli art arda Ctrl+Z yutuluyordu)
const QUEUE_MAX = 20;
let queued = [];

export async function runHistory(dir) {
  if (!undoAvailable()) return;
  if (busy) { if (queued.length < QUEUE_MAX) queued.push(dir); return; }
  if (!store.connected) { toast(offlineWriteText(), 'warn'); return; }
  const none = () => !(dir === 'undo' ? state.undo : state.redo);
  // bekleyen yazim varken sira bos gorunebilir (ilk hamle henuz gitmedi): once o gider, sonra bakilir
  if (none() && !store.hasPendingWrites()) { queued = []; return; }
  busy = true;
  render();
  let ok = false;
  try {
    // v12 duzeltme M-3: Ozellikler panelinde bekleyen ya da yolda olan metin yazimi once biter; yoksa zaman asimina
    // ugrayan yazim geri alinan metni sonradan yeniden gonderebilirdi
    if (store.hasPendingWrites() && typeof store.flushPending === 'function') {
      await store.flushPending();
      if (store.pendingWrites.unsent > 0) {
        toast(t('Gönderilemeyen bir yazım var; önce o gönderilmeli. Bağlantıyı bekleyip yeniden deneyin.',
          'There is a change that could not be sent yet; it has to be sent first. Wait for the connection and try again.'), 'warn', 7000);
        return;
      }
    }
    if (none()) return;
    const data = await op(dir === 'undo' ? 'history:undo' : 'history:redo');
    const h = (data && data.history) || { dir, empty: true };
    const out = resultText({ ...h, dir });
    if (!h.empty) dropToast('crisis'); // "Salgın başladı" bildirimi ve "Bülten yaz" dugmesi geri alinan olayi anlatmasin
    toast(out.text, out.kind, undefined, out.kind === 'ok' ? { slot: 'undo' } : {}); // uyarilar (geri alinamayanlar) yerinde kalir
    ok = !h.empty && !h.dropped;
  } catch (e) {
    toast(e && e.message ? e.message : t('İşlem reddedildi', 'The action was rejected'), 'error', 6000);
  } finally {
    busy = false;
    render();
    const next = ok ? queued.shift() : null;
    if (!ok) queued = [];
    if (next) runHistory(next);
  }
}

// Yazi tasimayan girdide (ton radyosu, anahtar, kaydirac, renk) Ctrl+Z tarayicinin isi degildir: hamleyi geri alir (K5)
const NOT_TEXT = new Set(['radio', 'checkbox', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image']);
// Ustteki pencere kisayolu kapatiyor mu? Pencere yoksa hayir; yalniz data-undo isaretli ve islemi surmeyen pencere izin verir.
export function undoBlockedByModal() {
  if (!document.querySelector('.modal-backdrop')) return document.body.classList.contains('modal-open');
  const root = document.getElementById('modal-root');
  const top = root && root.lastElementChild;
  const win = top && typeof top.querySelector === 'function' ? top.querySelector('[data-undo]') : null;
  return !win || win.getAttribute('aria-busy') === 'true';
}

export function isTyping(target) {
  const n = target && target.closest ? target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]') : null;
  return !!n && !(n.tagName === 'INPUT' && NOT_TEXT.has(String(n.getAttribute('type') || '').toLowerCase()));
}

// Kisayol harfi: tusun urettigi harf, Latin degilse fiziksel tus (draw.js shortcutLetter ile ayni kural)
function letterOf(e) {
  const k = String(e.key || '').toLowerCase();
  if (/^[a-z]$/.test(k)) return k;
  const m = /^Key([A-Z])$/.exec(e.code || '');
  return m ? m[1].toLowerCase() : k;
}

// Kisayolun yonu ya da '' (bu tus bizim degil)
export function shortcutDir(e) {
  if (!e || !(e.ctrlKey || e.metaKey) || e.altKey) return '';
  const letter = letterOf(e);
  if (letter === 'z') return e.shiftKey ? 'redo' : 'undo';
  if (letter === 'y' && !e.shiftKey) return 'redo';
  return '';
}

function onKeyDown(e) {
  if (e.defaultPrevented || e.isComposing || e.repeat) return;
  const dir = shortcutDir(e);
  if (!dir) return;
  const app = document.getElementById('screen-app');
  if (!app || app.hidden || !undoAvailable()) return;
  // Pencerede acilir secim kutusu yazi kutusu sayilmaz: secimden sonra odak orada kalir, kutunun kendi geri almasi yoktur
  const inModal = !!document.querySelector('.modal-backdrop');
  const typing = (n) => isTyping(n) && !(inModal && n.tagName === 'SELECT');
  if (typing(e.target) || typing(document.activeElement)) return;
  if (undoBlockedByModal()) return;
  e.preventDefault();
  runHistory(dir);
}

export function setHistoryState(h) {
  const x = h && typeof h === 'object' ? h : {};
  state.undo = Math.max(0, Number(x.undo) || 0);
  state.redo = Math.max(0, Number(x.redo) || 0);
  state.undoStep = x.undoStep && typeof x.undoStep === 'object' ? x.undoStep : null;
  state.redoStep = x.redoStep && typeof x.redoStep === 'object' ? x.redoStep : null;
  render();
}

export function initUndo() {
  const right = document.getElementById('topbar-right');
  if (right && !document.getElementById('undo-bar')) {
    const mk = (dir) => markWrite(el(`button.icon-btn.tb-icon.undo-btn.undo-${dir}`, {
      type: 'button', disabled: true, onclick: () => runHistory(dir),
    }, icon(dir)));
    buttons = { undo: mk('undo'), redo: mk('redo') };
    box = el('div#undo-bar.undo-bar', { role: 'group', 'aria-label': t('Geri al ve ileri al', 'Undo and redo') }, buttons.undo, buttons.redo);
    right.prepend(box);
  }
  store.on('history', (h) => {
    setHistoryState(h);
    // tek adim tavanini asan hamle siraya girmedi: Kriz Masasi bunu bilsin
    if (h && h.tooBig) {
      toast(t('Bu hamle çok büyük olduğu için geri alınamayacak. Gerekirse bir kayıt noktasına dönebilirsiniz.',
        'This change is too large to undo. If needed, you can go back to a save point.'), 'warn', 7000);
    }
  });
  store.on('connection', render);
  store.on('viewAs', render);
  store.on('presenting', render);
  store.on('change', render);
  document.addEventListener('keydown', onKeyDown);
  // v12 duzeltme A1: sunucu sira durumunu baglaninca hemen yollar; o an bu modul henuz yuklenmemis olabilir
  // (sayfa yenilenince dugmeler soluk kaliyordu). Son bilinen durum store'dan okunur.
  if (store.history) setHistoryState(store.history);
  else render();
}
