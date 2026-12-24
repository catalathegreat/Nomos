// Zorby Map: kurgusal Model BM kriz haritasi. Telefonda alt sekme cubugu (SPEC-v15 7). E kolu doldurur.
// Delege ve gozlemci icin 720 pikselden dar ekranda altta iki buyuk sekme: Harita ve Gelismeler. Zararsiz arayuz kodu.
//
// Cubuk #screen-app izgarasinin 8. satiridir (bottombar.css), sabit konumlu degildir: #map-wrap icindeki her sey
// (yakinlastirma, lejant, atif, saat yongasi) ek kural istemeden ustunde kalir. Genislik esigi CSS'te; JS yalniz rolu
// bilir. Sunucuya hicbir sey gitmez: cubuk delegenin zaten gordugu paneli acar ve zaten gelen sayiyi gosterir.
// Semantik: nav + aria-current (sol panelin gercek tablist'i #left-tabs; ikinci bir tablist cift konusturur).
// Rozetin tek kaynagi Gelismeler panelinin store.emit('unreadCount', n) olayidir (SPEC-v14 8); updates.js'e dokunulmaz.
import { store } from './store.js';
import { el } from './ui.js';
import { svgIcon } from './map.js';
import { TITLE_COUNT_MAX } from './doctitle.js';
import { t } from '/shared/i18n.js';

// ---------------------------------------------------------------- saf yardimcilar (Node testinde dogrudan)

// Kimde: yalniz delege ve gozlemci. Kriz Masasinda ve taraf gozuyle bakarken yok.
export function barVisibleFor(role, viewingAs) {
  return (role === 'delegate' || role === 'observer') && !viewingAs;
}

// Su anki dugme: cekmece acik ve etkin sol sekme Gelismeler ise 'updates', oteki her durumda 'map' (cekmecedeki
// katman sekmesinin adi da "Harita"; ikisi birlikte yanar).
export function bottomBarCurrent({ collapsed = true, tab = '' } = {}) {
  return !collapsed && tab === 'updates' ? 'updates' : 'map';
}

// Rozet metni: sekme basligi ile ayni sinir (doctitle.js TITLE_COUNT_MAX)
export function badgeText(n) {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return '';
  const k = Math.floor(n);
  if (k <= 0) return '';
  return k > TITLE_COUNT_MAX ? `${TITLE_COUNT_MAX}+` : String(k);
}

// Sol sekme rozetinin metninden sayi ("N+" sinirin bir fazlasi sayilir)
export function parseBadge(text) {
  const s = String(text ?? '').trim();
  const m = /^(\d+)(\+?)$/.exec(s);
  if (!m) return 0;
  const n = Number(m[1]);
  return m[2] ? n + 1 : n;
}

// Ekran okuyucu etiketi: panels/updates.js paintBadge ile birebir bicim
export function ariaLabelFor(n) {
  const text = t('Gelişmeler', 'Updates');
  const count = typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  return count ? t('{text}: {n} okunmamış', '{text}: {n} unread', { text, n: count }) : text;
}

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'radio', 'range', 'color', 'file', 'submit', 'reset', 'image', 'hidden']);

// Sanal klavye acan giris mi
export function isTextEntry(node) {
  if (!node || typeof node !== 'object') return false;
  if (node.isContentEditable) return true;
  const tag = String(node.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  const type = String((node.getAttribute && node.getAttribute('type')) || node.type || 'text').toLowerCase();
  return !NON_TEXT_INPUTS.has(type);
}

// ---------------------------------------------------------------- cubuk

const coarsePointer = () => {
  try { return !!(globalThis.matchMedia && globalThis.matchMedia('(pointer: coarse)').matches); } catch { return false; }
};

export function initBottomBar(ctx) {
  if (typeof document === 'undefined') return;
  const me = store.raw && store.raw.me;
  // rol oturum boyunca sabit (degisirse sayfa yeniden yuklenir); taraf gozu yalniz Kriz Masasinda vardir
  if (!barVisibleFor(me && me.role, store.isViewingAs())) return;
  if (document.getElementById('zm-bottombar')) return;
  const shell = document.getElementById('screen-app');
  if (!shell) return;

  const badge = el('span.zm-bb-badge', { 'aria-hidden': 'true', hidden: true });
  const mapBtn = el('button.zm-bb-btn', { type: 'button', 'data-bb': 'map' },
    svgIcon('map'), el('span.zm-bb-label', {}, t('Harita', 'Map')));
  const updBtn = el('button.zm-bb-btn', { type: 'button', 'data-bb': 'updates', 'aria-controls': 'left-panel' },
    svgIcon('bell'), el('span.zm-bb-label', {}, t('Gelişmeler', 'Updates')), badge);
  const nav = el('nav#zm-bottombar.zm-bottombar.zm-noprint', { 'aria-label': t('Görünüm geçişi', 'View switch') }, mapBtn, updBtn);

  const statusbar = document.getElementById('statusbar');
  if (statusbar && statusbar.parentNode === shell) statusbar.after(nav);
  else shell.append(nav);
  document.body.classList.add('zm-bb');
  // Harita ilk gorunumunu cubuksuz kapta kurdu; cubuk kabi kisaltinca merkez korunsun. ResizeObserver'in
  // invalidateSize({ pan: false }) sol ust koseyi sabit tutar ve merkez yarim cubuk kuzeye kayar, kayit da kayan yeri
  // yazardi (inceleme R2-2). Boyut burada bir kez merkez korunarak alinir; gozlemci sonra fark gormez.
  const map = ctx && ctx.map;
  if (map && typeof map.invalidateSize === 'function') {
    try { map.invalidateSize({ pan: true }); } catch { /* harita hazir degil */ }
  }

  // etkin sol sekme: baslangicta #left-tabs'tan, sonra main.js selectTab'in yaydigi 'leftTab' olayindan
  const activeTab = document.querySelector('#left-tabs .tab.active');
  let tab = (activeTab && activeTab.getAttribute('data-tab')) || 'layers';
  const collapsed = () => document.body.classList.contains('left-collapsed');
  let current = '';
  const paintCurrent = () => {
    current = bottomBarCurrent({ collapsed: collapsed(), tab });
    for (const b of [mapBtn, updBtn]) {
      if (b.getAttribute('data-bb') === current) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
  };
  store.on('leftTab', (key) => { tab = String(key || ''); paintCurrent(); });
  // cekmeceyi bircok yer acip kapatir (hamburger, harita dokunusu, map:reveal, secim): body sinifi izlenir
  if (typeof MutationObserver === 'function') {
    let was = collapsed();
    new MutationObserver(() => { const now = collapsed(); if (now === was) return; was = now; paintCurrent(); })
      .observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  const paintBadge = (n) => {
    const count = typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    const text = badgeText(count);
    badge.textContent = text;
    badge.hidden = !text;
    updBtn.setAttribute('aria-label', ariaLabelFor(count));
  };
  store.on('unreadCount', (n) => paintBadge(Number(n) || 0));
  // ilk boyama: panel modulu bizden once yuklendi, rozetini cizdi; enterApp sonundaki tam cizim olayi yeniden yayar
  const leftBadge = document.getElementById('left-tab-updates-badge');
  paintBadge(leftBadge && !leftBadge.hidden ? parseBadge(leftBadge.textContent) : 0);
  paintCurrent();

  // Harita: cekmeceyi kapatir (elle kapatma sayilir; pencere genisleyince kapali kalir, hamburgerle ayni)
  mapBtn.addEventListener('click', () => {
    if (!collapsed()) document.body.classList.add('left-collapsed');
  });
  // Gelismeler: sekmeyi main.js acar (yetki kurali orada); zaten aciksa panel en uste kayar, odak oynamaz
  updBtn.addEventListener('click', () => {
    if (current === 'updates') {
      const pane = document.getElementById('panel-updates');
      if (pane) pane.scrollTop = 0;
      return;
    }
    store.emit('openLeftTab', 'updates');
  });

  // sanal klavye: dokunmatikte metin kutusu odaktayken cubuk cekilir (body.zm-bb-typing; CSS gizler)
  const setTyping = (on) => document.body.classList.toggle('zm-bb-typing', !!on);
  document.addEventListener('focusin', (e) => {
    if (!coarsePointer()) { setTyping(false); return; }
    setTyping(isTextEntry(e.target));
  });
  document.addEventListener('focusout', () => {
    // iki kutu arasinda geciste titremesin: karar odak yerlesince
    setTimeout(() => { setTyping(coarsePointer() && isTextEntry(document.activeElement)); }, 0);
  });
}
