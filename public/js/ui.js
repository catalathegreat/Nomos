// Kucuk DOM yardimcilari: eleman uretimi, bildirim, modal pencere, dosya indirme.
import { t } from '/shared/i18n.js';

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// el('button.btn.primary', { onclick, title, dataset:{...}, style:{...} }, 'metin', childEl, ...)
export function el(spec, attrs = {}, ...children) {
  const [tagPart, ...classes] = spec.split('.');
  const [tag, id] = tagPart.split('#');
  const node = document.createElement(tag || 'div');
  if (id) node.id = id;
  if (classes.length) node.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (k === 'html') node.innerHTML = v;
    else if (k in node && typeof v !== 'string') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

// action: { label, onClick } bildirimde tiklanabilir eylem dugmesi (SPEC-v28 1.8 "Geri al"); dugme bildirimi kapatir ve isi yapar
// slot: ayni konunun bildirimleri ust uste yigilmaz, yenisi eskisinin yerine gecer ("geri alındı" / "ileri alındı", art arda +1 ay)
const slots = new Map();
export function dropToast(slot) {
  const old = slots.get(slot);
  slots.delete(slot);
  if (old) old.remove();
}
export function toast(message, kind = 'info', ms, { action = null, slot = '' } = {}) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  if (slot) dropToast(slot);
  // Uzun bildirim daha uzun kalir (okuma suresi); tiklayinca kapanir. Eylemli bildirim en az 8 sn (dugmeye yetisilsin)
  if (!Number.isFinite(ms)) ms = Math.min(9000, Math.max(action ? 8000 : 3500, String(message).length * 55));
  // hata bildirimi ekran okuyucuda bekletilmez (gece 9 Kas D6): role="alert", digerleri kibar "status".
  // Telefonda uzun metin en cok uc satira kisalir (shell.css): kisalmis bildirime ilk tik metni acar ve okuma suresini
  // yeniler, ikinci tik kapatir (2B inceleme: etki bildiriminin sonucu okunamiyordu). Kisalmamis bildirimde tik kapatir.
  let timers = [];
  const arm = (wait) => {
    for (const h of timers) clearTimeout(h);
    timers = [setTimeout(() => node.classList.add('leaving'), wait), setTimeout(() => node.remove(), wait + 400)];
  };
  const node = el(`div.toast.${kind}`, {
    role: kind === 'error' ? 'alert' : 'status', title: t('Kapatmak için tıklayın', 'Click to dismiss'),
    onclick: () => {
      if (toastClipped(node)) {
        node.classList.add('open');
        node.classList.remove('leaving');
        node.title = t('Kapatmak için tıklayın', 'Click to dismiss');
        arm(Math.max(ms, 6000));
        return;
      }
      node.remove();
    },
  }, el('span.toast-text', {}, message));
  if (action && typeof action.onClick === 'function' && action.label) {
    node.classList.add('has-action');
    node.append(el('button.btn.sm.toast-action', {
      type: 'button',
      onclick: (e) => { e.stopPropagation(); node.remove(); action.onClick(); },
    }, action.label));
  }
  // gorunur kapatma dugmesi (SPEC-v10 B-27, A1-5): bildirimin her yerine tik da kapatir; dugme klavye ve ekran okuyucu icin.
  // Carpi CSS'te cizilir (shell.css .toast-x): bildirimin metni (textContent) yalniz mesajdir
  node.append(el('button.toast-x', {
    type: 'button', title: t('Kapat', 'Close'), 'aria-label': t('Bildirimi kapat', 'Dismiss the notification'),
    onclick: (e) => { e.stopPropagation(); node.remove(); },
  }));
  root.append(node);
  if (slot) slots.set(slot, node);
  arm(ms);
  // kisalmis metin ipucu: dokunmanin once actigini soyler (telefon; masada metin kisalmaz)
  const hint = () => { if (toastClipped(node)) node.title = t('Tamamını okumak için dokunun', 'Tap to read it all'); };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(hint); else hint();
  return node; // cagiran is bitince erken kaldirabilir (v17 duzeltme R3-10)
}

// Bildirim metni kisaltilmis mi (telefonda uc satir siniri; shell.css). Acilmis bildirim kisaltilmis sayilmaz
export function toastClipped(node) {
  if (!node || !node.classList || node.classList.contains('open') || node.classList.contains('error')) return false;
  const text = typeof node.querySelector === 'function' ? node.querySelector('.toast-text') : null;
  if (!text) return false;
  const h = Number(text.scrollHeight) || 0;
  const ch = Number(text.clientHeight) || 0;
  const w = Number(text.scrollWidth) || 0;
  const cw = Number(text.clientWidth) || 0;
  return (ch > 0 && h > ch + 1) || (cw > 0 && w > cw + 1);
}

// Beklenmeyen (programlama) hata turleri: kullaniciya ham Ingilizce metin yerine iki dilli genel mesaj gider
const PROGRAM_ERRORS = new Set(['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'URIError', 'EvalError', 'InternalError']);

// Hata nesnesinden kullaniciya gosterilecek metin (genel denetim D9). Sunucu ve op hatalari zaten iki dillidir
// (errorText / t ile kurulur, duz Error). Programlama hatasi, tarayici DOMException'i ya da bos mesaj genel metne
// doner; ayrinti konsola yazilir.
export function errorMessage(e) {
  const msg = e && typeof e.message === 'string' ? e.message : (typeof e === 'string' ? e : '');
  const name = e && typeof e === 'object' ? String(e.name || '') : '';
  if (name === 'TypeError' && /failed to fetch|networkerror|load failed|network request failed/i.test(msg)) {
    return t('Sunucuya ulaşılamadı. Bağlantıyı denetleyip yeniden deneyin.', 'Could not reach the server. Check the connection and try again.');
  }
  const isDom = typeof DOMException !== 'undefined' && e instanceof DOMException;
  if (!msg || PROGRAM_ERRORS.has(name) || isDom) {
    try { console.error('[zorby] beklenmeyen hata', e); } catch { /* konsol yok */ }
    return t('Beklenmeyen bir hata oluştu. Ayrıntı tarayıcı konsolunda; sayfayı yenileyip yeniden deneyin.',
      'An unexpected error occurred. Details are in the browser console; reload the page and try again.');
  }
  return msg;
}

// Odaklanabilir ogeler (pencere icinde Tab dongusu icin). Gizli ve pasif olanlar sayilmaz.
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"], summary';
// Kapali <details> icindeki oge (kendi basligi haric): tarayici onu cizmez ama getClientRects bos donmez
function inClosedDetails(x) {
  for (let n = x.parentNode, from = x; n && n.tagName; from = n, n = n.parentNode) {
    if (n.tagName !== 'DETAILS' || n.open) continue;
    if (from.tagName !== 'SUMMARY') return true;
  }
  return false;
}
// Gezgin tabindex'te sekme duragi olmayan (-1) oge, inert bolum ve secili olmayan radyo da sayilmaz
const tabStop = (x) => x.getAttribute('tabindex') !== '-1' && !(x.tagName === 'SUMMARY' && (!x.parentNode || x.parentNode.tagName !== 'DETAILS'));
export function focusablesIn(node) {
  if (!node || typeof node.querySelectorAll !== 'function') return [];
  return [...node.querySelectorAll(FOCUSABLE)].filter((x) => !x.hidden && !(x.closest && (x.closest('[hidden]') || x.closest('[inert]')))
    && tabStop(x) && !inClosedDetails(x) && x.getClientRects && x.getClientRects().length > 0);
}

// Tab/Shift+Tab pencerenin son/ilk ogesinden tasarsa hangi indekse gidilir? -1: tarayici kendisi gecsin.
// index: odaktaki ogenin listedeki yeri (-1: listede degil, ornegin pencerenin kendisi)
export function trapTabIndex(index, count, shift) {
  if (count <= 0) return -1;
  if (index < 0) return shift ? count - 1 : 0;
  if (shift && index === 0) return count - 1;
  if (!shift && index === count - 1) return 0;
  return -1;
}

// Odak pencerenin icinde ama listede olmayan bir ogedeyse (Firefox'ta kaydirilan govde, gezgin tabindex'li dugme): belge
// sirasinda bir sonraki ya da onceki durak; yoksa basa ya da sona. -1: bilinmiyor
export function nextTabStop(list, active, shift) {
  if (!list.length || !active || typeof active.compareDocumentPosition !== 'function') return -1;
  const at = list.findIndex((x) => active.compareDocumentPosition(x) & 4); // DOCUMENT_POSITION_FOLLOWING
  if (!shift) return at < 0 ? 0 : at;
  let prev = -1;
  list.forEach((x, i) => { if (active.compareDocumentPosition(x) & 2) prev = i; }); // PRECEDING
  return prev < 0 ? list.length - 1 : prev;
}

let modalSeq = 0;
// v49 D-10: dokunmatikte geri tusu en ustteki pencereyi kapatir (modal-back.js; inemezse tus eskisi gibi)
const backKey = (dismiss, closed) => {
  if (typeof matchMedia !== 'function' || !matchMedia('(hover: none) and (pointer: coarse)').matches) return null;
  return import('./modal-back.js').then((m) => (closed() ? null : m.trackModal(dismiss)), () => null);
};
if (globalThis.history && history.state && history.state.zmModal) import('./modal-back.js').catch(() => {}); // pencere acikken yenilendi: geri tusu bos basilmasin

// v13 duzeltme RA-6: sayfadan kalkmis acan ogenin yerine cizilen ikizi (ayni data-field, sayfada, kapali degil) ya da null
// root: yalniz bu dugumun icinde aranir (alttaki pencere)
export function openerTwin(opener, root = document) {
  const field = opener && opener.dataset ? opener.dataset.field : '';
  if (!field || !/^[\w.:-]+$/.test(field) || typeof document === 'undefined') return null;
  const twin = root.querySelector(`[data-field="${field}"]`);
  return twin && twin !== opener && twin.isConnected && !twin.disabled && typeof twin.focus === 'function' ? twin : null;
}

// v14 kapanis Y-2: acan oge gecici bir kutunun (geri sayim kutusu) icindeyse ve kutu pencere acilirken kapandiysa odak
// govdeye dusmesin. Kutu data-focus-return ile kalici bir kabin kimligini gosterir; pencere kapaninca acan oge sayfada
// degilse odak o kabin ilk dugmesine doner. Kimlik yalniz harf, rakam, tire ve alt cizgi.
export function focusReturnId(opener) {
  const host = opener && typeof opener.closest === 'function' ? opener.closest('[data-focus-return]') : null;
  const id = host && host.dataset ? host.dataset.focusReturn : '';
  return typeof id === 'string' && /^[A-Za-z][\w-]{0,63}$/.test(id) ? id : '';
}

export function focusReturnTarget(id) {
  if (!id || typeof id !== 'string' || typeof document === 'undefined') return null;
  const host = document.getElementById(id);
  if (!host || !host.isConnected || typeof host.querySelector !== 'function') return null;
  const node = host.querySelector('button, a, input, select, textarea');
  return node && !node.disabled && !node.hidden && typeof node.focus === 'function' ? node : null;
}

// modal({ title, body: Node|string, actions: [{ label, value, kind:'primary'|'danger'|'', close:true }], wide })
// Promise: secilen eylemin value'su; disari tik/Esc -> null.
// actions[i].onClick(ctx) verilirse once o calisir; false donerse modal acik kalir.
// onClick surerken (genel denetim O1-O3) butun dugmeler kilitlidir (cift gonderim yok); Esc, × ve disari tik is
// bitene kadar yok sayilir (sonuc kaybolmaz). Ic ice modalda Esc yalniz en ustteki modali kapatir.
// Odak (gece 9 Kas O3): pencere basligiyla adlandirilir (aria-labelledby); acilinca ilk kutuya, kutu yoksa pencerenin
// kendisine gider; Tab ve Shift+Tab pencerenin icinde doner; kapaninca acan ogeye geri doner.
// autoFocusInput false: ilk kutuya odak verilmez (onOpen kendi odagini verir; yoksa pencerenin kendisi).
// extraClass (SPEC-v14 5.2): kutuya istege bagli ek sinif, ornegin 'qr-full'; gecersiz ad yok sayilir.
// onDismiss(ctx) (v24): Esc, × ve disari tik once ona sorulur; false donerse pencere acik kalir (yazilan kaybolmasin).
// outsideCloses false (v24): disari tik pencereyi kapatmaz ve odagi bozmaz.
// undo true (SPEC-v40 5): acikken yazan pencere; Ctrl+Z ve Ctrl+Y bu pencere en ustteyken de calisir (undo.js undoBlockedByModal).
export function modal({
  title, body, actions = [{ label: t('Kapat', 'Close'), value: null }], wide = false, onOpen, autoFocusInput = true, extraClass = '',
  onDismiss = null, outsideCloses = true, undo = false,
} = {}) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    const opener = typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    const returnId = focusReturnId(opener);
    const titleId = `modal-title-${++modalSeq}`;
    const backdrop = el('div.modal-backdrop');
    const extra = typeof extraClass === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(extraClass) ? `.${extraClass}` : '';
    const box = el(`div.modal${wide ? '.wide' : ''}${extra}`, { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' });
    if (undo) box.dataset.undo = '1';
    const closeBtn = el('button.icon-btn', { type: 'button', title: t('Kapat', 'Close'), 'aria-label': t('Kapat', 'Close'), onclick: () => dismiss() }, '×');
    const head = el('div.modal-head', {}, el('h3', { id: titleId }, title || ''), closeBtn);
    const content = el('div.modal-body');
    if (typeof body === 'string') content.innerHTML = body; else if (body) content.append(body);
    const foot = el('div.modal-foot');
    const ctx = { box, content, close: (v) => done(v) };
    let working = false;
    const setWorking = (on) => {
      working = on;
      box.classList.toggle('busy', on);
      box.setAttribute('aria-busy', on ? 'true' : 'false');
      for (const b of [closeBtn, ...foot.querySelectorAll('button')]) {
        if (on) { b.dataset.zmWasDisabled = b.disabled ? '1' : ''; b.disabled = true; }
        else if (b.dataset.zmWasDisabled !== undefined) { b.disabled = b.dataset.zmWasDisabled === '1'; delete b.dataset.zmWasDisabled; }
      }
    };
    // Islem false donunce pencere acik kalir (SPEC-v13 A-3): dugme kilitliyken tarayici odagi body'ye birakmisti.
    // Hatali alan (aria-invalid, showFieldError) varsa odak oraya; yoksa odak pencereden ciktiysa basilan dugmeye doner.
    const refocus = (btn) => {
      const bad = box.querySelector('[aria-invalid="true"]');
      const inside = box.contains && box.contains(document.activeElement);
      const target = bad && !bad.disabled ? bad : (!inside ? (btn.disabled ? box : btn) : null);
      if (!target || target === document.activeElement) return;
      try { target.focus({ preventScroll: false }); } catch { /* odak verilemedi */ }
    };
    for (const a of actions) {
      const b = el(`button.btn${a.kind ? '.' + a.kind : ''}`, {
        onclick: async () => {
          if (working || finished) return;
          if (a.onClick) {
            let r;
            setWorking(true);
            try {
              r = await a.onClick(ctx);
            } catch (err) {
              toast(errorMessage(err), 'error', 6000);
              r = false;
            } finally {
              if (!finished) setWorking(false);
              // v13 duzeltme RA-1: setWorking islem oncesi dugme durumunu geri yukler; islem sirasinda durumu degisen
              // pencere (rapor: yeni rapor, uygulandi) dugmelerini burada yeniden boyar
              if (!finished && typeof ctx.afterWork === 'function') {
                try { ctx.afterWork(); } catch (err) { console.error(err); }
              }
            }
            if (!finished && r === false) refocus(b);
            if (finished || r === false) return;
            if (r !== undefined && r !== true) { done(r); return; }
          }
          done(a.value);
        },
      }, a.label);
      foot.append(b);
    }
    box.append(head, content, foot);
    backdrop.append(box);
    root.append(backdrop);
    const isTop = () => root.lastElementChild === backdrop;
    // Esc/×/disari tik: is surerken kapatmaz
    function dismiss() {
      if (working || finished) return;
      if (typeof onDismiss === 'function' && onDismiss(ctx) === false) return;
      done(null);
    }
    const onKey = (e) => {
      if (e.defaultPrevented || !isTop()) return;
      if (e.key === 'Tab') {
        const list = focusablesIn(box);
        const at = list.indexOf(document.activeElement);
        // odak pencerenin disina kacmissa (arka sayfa) ilk ogeye geri getirilir
        const inside = box.contains && box.contains(document.activeElement);
        const stray = inside && at < 0 ? nextTabStop(list, document.activeElement, !!e.shiftKey) : -1;
        const next = stray >= 0 ? stray : trapTabIndex(inside ? at : -1, list.length, !!e.shiftKey);
        if (next >= 0) { e.preventDefault(); list[next].focus(); } else if (!list.length) { e.preventDefault(); box.focus(); }
        return;
      }
      if (e.key !== 'Escape') return;
      e.preventDefault();
      dismiss();
    };
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('mousedown', (e) => {
      if (e.target !== backdrop) return;
      if (outsideCloses) dismiss(); else e.preventDefault();
    });
    let finished = false;
    const back = backKey(dismiss, () => finished);
    function done(v) {
      if (finished) return;
      finished = true;
      if (back) back.then((off) => { if (off) off(); });
      document.removeEventListener('keydown', onKey);
      backdrop.remove();
      // odak acan ogeye doner (hala sayfadaysa); yoksa bir alttaki pencereye. v13 duzeltme RA-6: alttaki pencere yoksa
      // ve acan oge panel yeniden cizildigi icin sayfadan kalktiysa ayni data-field'li yeni ogeye ("Taraf ekle")
      try {
        const twin = (!opener || opener.isConnected || root.lastElementChild) ? null : openerTwin(opener);
        if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
        else if (root.lastElementChild) { const under = root.lastElementChild.querySelector('.modal'); const t2 = under && opener ? openerTwin(opener, under) : null; if (t2) t2.focus({ preventScroll: true }); else if (under) under.focus(); }
        else if (twin) twin.focus({ preventScroll: true });
        else if (opener && returnId) { const back = focusReturnTarget(returnId); if (back) back.focus({ preventScroll: true }); }
      } catch { /* odak verilemedi */ }
      resolve(v);
    }
    if (onOpen) onOpen(ctx);
    const first = autoFocusInput ? box.querySelector('input, select, textarea') : null;
    if (first) setTimeout(() => { first.focus(); if (typeof first.select === 'function' && first.tagName !== 'SELECT') first.select(); }, 30);
    // kutu yoksa (onay, kisayol listesi, rapor) pencerenin kendisi: ekran okuyucu basligi okur, Tab ilk dugmeye gider.
    // onOpen kendi odagini verdiyse (ozel alan) dokunulmaz.
    else setTimeout(() => { if (!finished && !(box.contains && box.contains(document.activeElement))) box.focus(); }, 30);
  });
}

// Form penceresindeki hata kutusu (SPEC-v13 A-3): kutu role="alert" ile duyurulur; hatali alan aria-invalid ve
// aria-describedby (kutunun kimligi, alanin ipucu baglantisi korunur) tasir. msg bos: kutu gizlenir, isaretler kalkar.
// Alan verilmezse (sunucu reddi) yalniz kutu gorunur. modal() islem false donunce odagi aria-invalid alana tasir.
let fieldErrorSeq = 0;
const describedBy = (field, id, on) => {
  const list = String(field.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== id);
  if (on) list.push(id);
  if (list.length) field.setAttribute('aria-describedby', list.join(' ')); else field.removeAttribute('aria-describedby');
};
export function showFieldError(box, msg, field = null) {
  if (!box) return;
  box.setAttribute('role', 'alert');
  if (!box.id) box.id = `zm-field-error-${++fieldErrorSeq}`;
  const prev = box.zmField || null;
  const next = msg && field ? field : null;
  if (prev && prev !== next) { prev.removeAttribute('aria-invalid'); describedBy(prev, box.id, false); }
  box.textContent = msg || '';
  box.hidden = !msg;
  box.zmField = next;
  if (next) { next.setAttribute('aria-invalid', 'true'); describedBy(next, box.id, true); }
}

// Ac/kapa dugmesi ile denetledigi panel (SPEC-v13 A-1): dugme aria-expanded ve aria-controls tasir; panel kapaninca
// odak icindeyse dugmeye tasinir (gizlenen panelde kaybolmasin). Doner: odak tasindi mi.
export function syncPanelToggle(toggle, panel, open, active = document.activeElement) {
  if (!toggle) return false;
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (panel && panel.id) toggle.setAttribute('aria-controls', panel.id);
  if (open || !panel || !active || active === toggle || !(panel.contains && panel.contains(active))) return false;
  try { toggle.focus({ preventScroll: true }); } catch { return false; }
  return true;
}

// extra: metnin altina konacak dugum (or. tek onay kutusu)
export async function confirmBox(message, { okLabel = t('Onayla', 'Confirm'), danger = false, extra = null } = {}) {
  const v = await modal({
    title: t('Onay', 'Confirmation'),
    body: extra ? el('div', {}, el('p', {}, message), extra) : el('p', {}, message),
    actions: [{ label: t('Vazgeç', 'Cancel'), value: false }, { label: okLabel, value: true, kind: danger ? 'danger' : 'primary' }],
  });
  return v === true;
}

// note(kutu metni) -> kutunun altindaki canli satir ya da '' (okunan sayi); inputMode: telefon klavyesi
export async function promptBox(title, { label = '', value = '', placeholder = '', type = 'text', inputMode = '', note = null } = {}) {
  const input = el('input.input', { type, value, placeholder, ...(inputMode ? { inputmode: inputMode } : {}) });
  const below = note ? el('span.num-echo', { role: 'status' }, note(String(value))) : null;
  if (below) input.addEventListener('input', () => { below.textContent = note(input.value); });
  const body = el('label.field', {}, el('span', {}, label), input, below);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') body.closest('.modal').querySelector('.btn.primary')?.click(); });
  const v = await modal({
    title,
    body,
    actions: [{ label: t('Vazgeç', 'Cancel'), value: null }, { label: t('Tamam', 'OK'), kind: 'primary', onClick: () => input.value }],
  });
  return v;
}

export function download(filename, data, mime = 'application/json') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Dosya secimi. Pencere iptal edilirse null (genel denetim D2): 'cancel' olayi, yoksa pencereye odak donunce kisa
// bir beklemeden sonra secim gelmediyse iptal sayilir. Gizli <input> her durumda kaldirilir.
export function pickFile(accept) {
  return new Promise((resolve) => {
    const input = el('input', { type: 'file', accept });
    input.style.display = 'none';
    let settled = false;
    const finish = (file) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('focus', onFocus);
      input.remove();
      resolve(file);
    };
    const onFocus = () => setTimeout(() => { if (!input.files || !input.files.length) finish(null); }, 1000);
    input.addEventListener('change', () => finish((input.files && input.files[0]) || null));
    input.addEventListener('cancel', () => finish(null));
    document.body.append(input);
    input.click();
    // odak dosya penceresi acildiktan sonra izlenir; acilis aninda gelen odak olayi iptal sayilmasin
    setTimeout(() => { if (!settled) window.addEventListener('focus', onFocus); }, 300);
  });
}

// Sayfa yenilenmeden (dil degisimi) once bekleyen yazimlari gondermek icin kancalar (genel denetim D1)
const beforeReload = new Set();
export function onBeforeReload(fn) {
  beforeReload.add(fn);
  return () => beforeReload.delete(fn);
}
export async function runBeforeReload(ms = 3000) {
  const jobs = [...beforeReload].map((fn) => {
    try { return Promise.resolve(fn()); } catch (e) { return Promise.resolve(); }
  });
  await Promise.race([Promise.allSettled(jobs), new Promise((r) => setTimeout(r, ms))]);
}

export function debounce(fn, ms) {
  let timer = null;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
}

// digits: ondalik basamak (varsayilan 5, ozellik panelindeki kesin konum). Durum cubugu olcege gore daha az ister
// (coordDigits).
export function fmtLatLng(lat, lng, digits = 5) {
  const d = Number.isInteger(digits) && digits >= 0 && digits <= 8 ? digits : 5;
  const f = (v, p, n) => `${Math.abs(v).toFixed(d)}° ${v >= 0 ? p : n}`;
  return `${f(lat, t('K', 'N'), t('G', 'S'))}, ${f(lng, t('D', 'E'), t('B', 'W'))}`;
}

// Durum cubugu koordinati (SPEC-v10 B-28, A1-5): ekranda anlamli olandan fazla basamak yazilmaz. Yakinlik 10 ve
// altinda 3 ondalik (yaklasik 100 m), ustunde 4 (yaklasik 10 m).
export function coordDigits(zoom) {
  return Number.isFinite(zoom) && zoom > 10 ? 4 : 3;
}

export function fmtTime(ts) {
  const d = new Date(ts);
  return d.toLocaleString(t('tr-TR', 'en-GB'), { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
}

// Ozet satirlarinin tek kisa zaman bicimi (SPEC-v10 asama 2 duzeltme G2-13): bugunse yalniz saat ("17:28"), degilse
// fmtTime ("09.11 17:28"). Uzun bicim yalniz gun basliklarinda ve yedegin kendi adinda kalir.
export function fmtWhen(ts, now = Date.now()) {
  const at = Number(ts);
  if (!Number.isFinite(at) || at <= 0) return '';
  const d = new Date(at);
  if (d.toDateString() === new Date(now).toDateString()) {
    return d.toLocaleTimeString(t('tr-TR', 'en-GB'), { hour: '2-digit', minute: '2-digit' });
  }
  return fmtTime(at);
}

// Ortak bos durum (SPEC-v10 BM-17, asama 2 duzeltme K-4): panel icinde yatay; solda sessiz ikon, yaninda tek satir
// baslik, kisa aciklama ve varsa tek eylem. icon hazir bir dugumdur (svgIcon(...)); extraClass panelin kendi sinifi.
export function emptyState(icon, title, text = '', action = null, extraClass = '') {
  return el(`div.empty-state.compact.pnl-empty${extraClass ? '.' + extraClass : ''}`, {},
    el('span.empty-ico', { 'aria-hidden': 'true' }, icon),
    el('div.pnl-empty-text', {},
      el('h4.pnl-empty-title', {}, title),
      text ? el('p', {}, text) : null,
      action || null));
}

// "?" ipucu (SPEC-v10 BM-6; asama 2 duzeltme G2-3, K-3): kucuk dugme ve acilan kisa metin. Metin title'da da durur;
// dugme klavyeyle acilir, Esc kapatir. open: acik ipuclarinin anahtar kumesi (yeniden cizimde korunur).
// inSummary: kutu bir <summary> icindeyse metin ozetin erisilebilir adina girmesin diye aria-hidden olur, dugme
// metni aria-describedby ile okutur. Kutu her zaman <span> (summary icinde gecerli icerik); CSS blok yapar.
// Sunucuya yazmaz: cagiran baglanti yokken de acik kalsin diye markLocal ile isaretler.
const openHelp = new Set();
export function helpHint(key, about, text, { open = openHelp, inSummary = false, buttonClass = '', boxClass = '' } = {}) {
  const id = `zm-hint-${String(key).replace(/[^\w-]/g, '_')}`;
  const aboutText = Array.isArray(about) ? about.map((x) => (x instanceof Node ? x.textContent : String(x))).join('')
    : about instanceof Node ? about.textContent : String(about || '');
  const parts = Array.isArray(text) ? text : [text];
  const plain = parts.map((x) => (x instanceof Node ? x.textContent : String(x))).join(' ');
  const box = el(`span.zm-hint${boxClass ? '.' + boxClass : ''}`, {
    id, hidden: !open.has(key), 'aria-hidden': inSummary ? 'true' : undefined,
    onclick: (e) => e.preventDefault(), // baslik icindeyken tiklama bolumu acip kapatmasin
  }, ...(parts.length > 1 ? parts.map((x) => el('span.zm-hint-par', {}, x)) : parts));
  const set = (on) => {
    if (on) open.add(key); else open.delete(key);
    box.hidden = !on;
    button.setAttribute('aria-expanded', on ? 'true' : 'false');
  };
  const button = el(`button.zm-help${buttonClass ? '.' + buttonClass : ''}`, {
    type: 'button', title: plain, 'aria-label': t('Açıklama: {name}', 'About: {name}', { name: aboutText }),
    'aria-expanded': open.has(key) ? 'true' : 'false', 'aria-controls': id, 'aria-describedby': inSummary ? id : undefined,
    dataset: { field: `hint.${key}` },
    onclick: (e) => { e.preventDefault(); e.stopPropagation(); set(!open.has(key)); },
    onkeydown: (e) => { if (e.key === 'Escape' && open.has(key)) { e.preventDefault(); e.stopPropagation(); set(false); } },
  }, '?');
  return { button, box };
}

// Hatalari kullaniciya gosteren op sarmalayici: await guard(op('item:update', {...}))
export async function guard(promise, okMessage) {
  try {
    const r = await promise;
    if (okMessage) toast(okMessage, 'ok');
    return r;
  } catch (e) {
    toast(errorMessage(e), 'error', 5000);
    return undefined;
  }
}

// ---------------------------------------------------------------- sekme listeleri (gece 9 Kas D2)
// Ok tuslari ve Home/End ile sekmeler arasinda gezinme (WAI-ARIA sekme kalibi, otomatik etkinlestirme).
// Doner: yeni indeks ya da -1 (tus sekme gezintisi degil).
export function tabKeyIndex(key, index, count) {
  if (count <= 0) return -1;
  const i = index < 0 ? 0 : index;
  switch (key) {
    case 'ArrowRight': case 'ArrowDown': return (i + 1) % count;
    case 'ArrowLeft': case 'ArrowUp': return (i - 1 + count) % count;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return -1;
  }
}

// list: role="tablist" kabi. Sekmeler role="tab"; etkin sekme tabindex=0, digerleri -1 (cagiran ayarlar).
// onSelect(tab): yeni sekmeyi etkinlestirir. Dinleyici kaba bir kez baglanir.
export function wireTablist(list, onSelect) {
  if (!list || list.dataset.zmTabs) return;
  list.dataset.zmTabs = '1';
  list.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const tabs = [...list.querySelectorAll('[role="tab"]')].filter((x) => !x.hidden && !x.disabled);
    const at = tabs.indexOf(document.activeElement);
    if (at < 0) return;
    const next = tabKeyIndex(e.key, at, tabs.length);
    if (next < 0) return;
    e.preventDefault();
    tabs[next].focus();
    onSelect(tabs[next]);
  });
}
