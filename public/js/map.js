// Leaflet haritasi: pane'ler, altliklar (sokak sokak, bina bina),
// altlik etiketleri, yerlesim yeri katmani, durum cubugu.
// Ayrica kabugun ortak kucuk yardimcilarini disa aktarir (popupMenu, copyText, svgIcon, iki dilli alanlar).
import { asset } from './asset.js';
import { store } from './store.js';
import { el, clear, fmtLatLng, coordDigits, toast, guard, modal, errorMessage, showFieldError } from './ui.js';
import { op } from './api.js';
import { t, label, getLang } from '/shared/i18n.js';
import { chooseInitialView, viewStorageKey, legacyViewKey, savedViewRecord } from '/shared/views.js';
import { viewFromMap, prefersReducedMotion } from './mapview.js';
import { tightBox } from './view-copy.js';
import { createFallbackController, sessionDefaultState } from './basemap-fallback.js';
import { offlineBaseLayers } from './offline-base.js';
import { pageLeaving } from './leaving.js';
import { installWorldJump } from './world-jump.js';
import { calmScaleClass, rafThrottle, padPaneRenderers, labelScale } from './map-calm.js';
import { mapSetOf, MAP_SET_MODERN } from '/shared/border-base.js';

const LS_BASEMAP = 'nomos.basemap';
const LS_LABELS = 'nomos.labels';
const LS_PLACES = 'nomos.places';
// SPEC-v15 5: son gezilen yer nomos.view.<oturum>.<profil> anahtarinda (shared/views.js viewStorageKey)
const NARROW_MAP_PX = 600; // harita kabi bundan darsa acilis gorunumu bir basamak uzak
let viewKey = '';
let appliedHomeSig = '';

const DEFAULT_CENTER = [33.5, 35.7];
const DEFAULT_ZOOM = 6;
const MAX_ZOOM = 20;
const MAX_PLACES = 400;

export const PANES = {
  zLand: 250, // SPEC-v17 6: cevrimdisi altligin karasi (tilePane 200 ustu)
  zCountries: 350,
  zLabelTiles: 380,
  zRegions: 400,
  zLines: 420,
  zPlaces: 450,
  zMarkers: 600,
  zItemLabels: 620,
  zMeasure: 700,
};
const NON_INTERACTIVE_PANES = new Set(['zLabelTiles', 'zPlaces', 'zLand']);

// ---------------------------------------------------------------- yerel depo

function lsGet(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch { return fallback; }
}
function lsSet(key, value) {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* gizli pencere ya da kota */ }
}

// ---------------------------------------------------------------- ortak yardimcilar

const ICONS = {
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10.9 10.9 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17.4 17.4 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  dots: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
  caretRight: '<path d="M9 6l6 6-6 6"/>',
  caretDown: '<path d="M6 9l6 6 6-6"/>',
  caretUp: '<path d="M6 15l6-6 6 6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="1"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>',
  print: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="1"/><path d="M6 14h12v7H6z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  logout: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4"/><path d="M10 17l-5-5 5-5M5 12h11"/>',
  file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>',
  restore: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>', // v12 duzeltme A4: telefon menusunde "Ileri al"
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3M8 14h8v7H8z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v4h16v-4"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 16v4h16v-4"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  shuffle: '<path d="M4 7h3l10 10h3M4 17h3l3-3M14 10l3-3h3M18 4l3 3-3 3M18 14l3 3-3 3"/>',
  polygon: '<path d="M4 8l7-5 9 6-3 11H6z"/>',
  line: '<path d="M3 18l6-8 5 5 7-10"/>',
  arrow: '<path d="M4 19L19 5M19 5h-8M19 5v8"/>',
  circle: '<circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/><path d="M11 12h2"/>',
  label: '<path d="M5 6h14M12 6v13"/>',
  marker: '<path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z"/><circle cx="12" cy="10" r="2"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.6c2.8.2 5 1.9 5 5"/>',
  log: '<path d="M6 4h12v16H6z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  palette: '<path d="M12 3a9 9 0 0 0 0 18c1.4 0 2-1 2-2 0-1.4-1.2-1.6-1.2-2.8 0-1 .8-1.7 1.9-1.7H17a4 4 0 0 0 4-4c0-4.2-4-7.5-9-7.5z"/><circle cx="7.5" cy="11" r="1.2" fill="currentColor" stroke="none"/><circle cx="10" cy="7" r="1.2" fill="currentColor" stroke="none"/><circle cx="14.5" cy="7" r="1.2" fill="currentColor" stroke="none"/>',
  legend: '<rect x="4" y="5" width="4" height="4" rx="1"/><rect x="4" y="15" width="4" height="4" rx="1"/><path d="M11 7h9M11 17h9"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  grip: '<circle cx="9" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.3" fill="currentColor" stroke="none"/>',
  cloud: '<path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4.3 4.3 0 0 1-.5 8.5z"/><path d="M12 11v6M9.5 14.5L12 17l2.5-2.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  invite: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5 1.6 0 3 .4 4.2 1.1"/><path d="M18 14v6M15 17h6"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>', // Gelismeler sekmesi (SPEC-v9 2.2)
  map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  cloudCheck: '<path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4.3 4.3 0 0 1-.5 8.5z"/><path d="M9.5 13.5l2 2 3.5-4"/>',
  cloudOff: '<path d="M3 3l18 18"/><path d="M8.5 8.6A4.5 4.5 0 0 0 7 18h10"/><path d="M11 5.2A6 6 0 0 1 18 9.5a4.3 4.3 0 0 1 2.6 6.9"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14.3-4.3L4 9"/><path d="M4 4v5h5"/><path d="M4 13a8 8 0 0 0 14.3 4.3L20 15"/><path d="M20 20v-5h-5"/>',
  pin: '<path d="M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6z"/><path d="M12 14v7"/>',
  // SPEC-v14: oturum saati, geri sayim, QR buyutme, gorselli bulten isareti
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  hourglass: '<path d="M6 3h12M6 21h12"/><path d="M7 3v3a5 5 0 0 0 10 0V3"/><path d="M7 21v-3a5 5 0 0 1 10 0v3"/>',
  expand: '<path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="1"/><circle cx="8.5" cy="10" r="1.5"/><path d="M21 16l-5-5-8 8"/>',
  // SPEC-v15: "Benim bolgem" (ev), kayitli gorunumler (yer imi), tur sonu (bayrakli direk), bilanco (tablo)
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  roundEnd: '<path d="M5 21V3"/><path d="M5 4h13l-3 4 3 4H5"/><path d="M9 21h10"/>',
  // v24: Savas sekmesi ve bolum basliklari
  shield: '<path d="M12 3l7.5 2.8v5.4c0 5-3.2 8.3-7.5 9.8-4.3-1.5-7.5-4.8-7.5-9.8V5.8z"/><path d="M12 8v7M8.5 11.5h7"/>',
  clash: '<path d="M3 12h7M7 8.5l3.5 3.5L7 15.5M21 12h-7M17 8.5L13.5 12l3.5 3.5"/>',
  sliders: '<path d="M4 7h9M19 7h1M4 17h3M13 17h7"/><circle cx="16" cy="7" r="2.5"/><circle cx="10" cy="17" r="2.5"/>',
  box: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>',
  note: '<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5M8 9h8M8 13h4"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 9h18M3 14h18M9 4v16M15 4v16"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
};

// Sabit (guvenilir) SVG ikon dugumu dondurur.
export function svgIcon(name, cls = '') {
  const body = ICONS[name] || ICONS.target;
  return el(`span.ico${cls ? '.' + cls : ''}`, {
    'aria-hidden': 'true',
    html: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`,
  });
}

// Telefonda atif metni dort satira yayilip lejanti ve etiketleri ortuyordu (deneyim O-1). Dar ekranda kucuk bir
// "©" dugmesine iner (base.css), dokununca acilir; acikken baglantilar calisir, metnin disina dokununca kapanir.
// SPEC-v44 3.5 (D-20): uzun kaynak yazisi olcegin ustune binecekse (or. 1366 px'te iki satir) bilgisayarda da oyle; sigiyorsa yazi acik durur.
function installCollapsibleAttribution(map) {
  const box = map.attributionControl && map.attributionControl.getContainer();
  if (!box) return;
  box.classList.add('zm-attr');
  box.setAttribute('tabindex', '0');
  box.setAttribute('role', 'button');
  box.setAttribute('aria-label', t('Harita kaynakları', 'Map sources'));
  box.title = t('Harita kaynakları', 'Map sources');
  const narrow = () => window.matchMedia && window.matchMedia('(max-width: 720px)').matches;
  const fit = rafThrottle(() => {
    box.classList.remove('fold');
    const scale = map.getContainer().querySelector('.leaflet-control-scale');
    const a = box.getBoundingClientRect();
    const s = scale && scale.getBoundingClientRect();
    box.classList.toggle('fold', narrow() || (!!s && a.left < s.right + 12 && a.top < s.bottom && a.bottom > s.top));
  });
  fit();
  if (window.MutationObserver) new MutationObserver(fit).observe(box, { childList: true }); // altlik degisti
  map.on('resize', fit);
  map.getContainer().addEventListener('transitionend', (e) => { if (e.propertyName === 'left' || e.propertyName === 'right') fit(); }); // paneller acilip kapandi
  const setOpen = (on) => {
    box.classList.toggle('open', on);
    box.setAttribute('aria-expanded', on ? 'true' : 'false');
  };
  setOpen(false);
  box.addEventListener('click', (e) => {
    if (!box.classList.contains('fold')) return;
    const open = box.classList.contains('open');
    if (!open) { e.preventDefault(); e.stopPropagation(); setOpen(true); return; }
    if (!(e.target && e.target.closest && e.target.closest('a'))) setOpen(false);
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { if (e.target === box) { e.preventDefault(); setOpen(!box.classList.contains('open')); } }
    if (e.key === 'Escape') setOpen(false);
  });
  map.on('click movestart', () => setOpen(false));
  // Ulke ya da oge tiklamasi haritaya ulasmayabilir: telefonda harita kabindaki her dokunus atifi kapatir
  map.getContainer().addEventListener('pointerdown', (e) => {
    if (box.classList.contains('open') && !box.contains(e.target)) setOpen(false);
  }, true);
}

// Panoya kopyala; http (guvensiz baglam) uzerinde de calisir.
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* yedek yola dus */ }
  const ta = el('textarea', { readonly: true, style: { position: 'fixed', left: '-9999px', top: '0' } });
  ta.value = text;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

// Kullanicinin yazdigi metin TEK kutudur (docs/SPEC-v3.md 1): dil secimi yalniz arayuzu degistirir.
// Eski veriyle uyum: kutunun ilk degeri `alan || alanEn`; kaydederken `alan = deger`, `alanEn = ''`.
export function legacyValue(obj, field) {
  if (!obj) return '';
  return obj[field] || obj[`${field}En`] || '';
}

let fieldSeq = 0;

// Etiketi kutuya bagli alan (docs/denetim/v3-tasarim.md T17): <label for> + id, ipucu aria-describedby ile.
// Doner: div.field dugumu. Etiket metni ilk <span> olarak kalir (.field > span:first-child bicemi).
export function fieldBox(text, input, hint = '') {
  if (!input.id) input.id = `zf-${++fieldSeq}`;
  const lab = el('label.field-label', { for: input.id }, el('span', {}, text));
  let hintEl = null;
  if (hint) {
    hintEl = el('small.hint', { id: `${input.id}-hint` }, hint);
    input.setAttribute('aria-describedby', hintEl.id);
  }
  return el('div.field', {}, text ? lab : null, input, hintEl);
}

// Tek alanli metin girisi. label arayuz metnidir (cagiran t() ile verir).
export function textInput({
  value = '', label: text = '', max = 120, placeholder = '', multiline = false, rows = 3, hint = '',
} = {}) {
  const input = multiline
    ? el('textarea.textarea', { rows: String(rows), maxlength: String(max), placeholder })
    : el('input.input', { maxlength: String(max), placeholder, autocomplete: 'off' });
  input.value = value || '';
  if (!text) input.setAttribute('aria-label', placeholder || '');
  const node = fieldBox(text, input, hint);
  return { node, input, value: () => input.value.trim() };
}

// Tek alanli metin sorusu. Doner: girilen metin ya da null (vazgecildi).
export async function promptText(title, {
  label: text = '', value = '', max = 120, required = true, note = '', placeholder = '',
  okLabel = '', emptyError = '',
} = {}) {
  const box = textInput({ value, label: text, max, placeholder });
  const err = el('div.form-error', { role: 'alert', hidden: true });
  const body = el('div.stack', {}, note ? el('p.muted.small', {}, note) : null, box.node, err);
  box.input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const btn = body.closest('.modal') && body.closest('.modal').querySelector('.modal-foot .btn.primary');
    if (btn) btn.click();
  });
  const r = await modal({
    title,
    body,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: okLabel || t('Kaydet', 'Save'), kind: 'primary',
        onClick: () => {
          const v = box.value();
          if (required && !v) {
            // SPEC-v13 A-3: duyurulur, alan aria-invalid; odak alana doner (ui.modal)
            showFieldError(err, emptyError || t('Bir ad girin.', 'Enter a name.'), box.input);
            return false;
          }
          return { value: v };
        },
      },
    ],
  });
  return r && typeof r === 'object' ? r.value : null;
}

// ---------------------------------------------------------------- katilim adresi (docs/SPEC-v3.md 7, M Y1 / T1)
// Sunucu GET /api/info ile { name, publicUrl, lan: [...] } verir. Davet ekranlari once publicUrl'i, yoksa Wi-Fi
// adres(ler)ini gosterir; localhost yalniz "bu bilgisayar" satiridir. Uc yoksa (eski sunucu) sayfanin adresi kullanilir.

const LOCAL_HOST_RE = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|::1)$/i;

export function isLocalHost(host = location.hostname) {
  return LOCAL_HOST_RE.test(String(host || ''));
}

let joinInfoCache = null;

// Doner: { primary, primaryKind: 'public'|'lan'|'page'|'local', others: [adres], local: adres|'' }
export async function joinInfo({ fresh = false } = {}) {
  if (joinInfoCache && !fresh) return joinInfoCache;
  let info = null;
  try {
    const res = await fetch('/api/info', { headers: { Accept: 'application/json' } });
    if (res.ok) info = await res.json();
  } catch { info = null; }
  const clean = (u) => String(u || '').trim().replace(/\/+$/, '');
  const publicUrl = clean(info && info.publicUrl);
  const lan = (info && Array.isArray(info.lan) ? info.lan : []).map(clean).filter(Boolean);
  const page = clean(location.origin);
  const pageLocal = isLocalHost(location.hostname);
  let out;
  if (publicUrl) {
    out = { primary: publicUrl, primaryKind: 'public', others: lan.filter((u) => u !== publicUrl), local: pageLocal ? page : '' };
  } else if (!pageLocal) {
    // sayfa zaten bir ag adresiyle acildi: delegeler de ayni adresi kullanir
    out = { primary: page, primaryKind: 'page', others: lan.filter((u) => u !== page), local: '' };
  } else if (lan.length) {
    out = { primary: lan[0], primaryKind: 'lan', others: lan.slice(1), local: page };
  } else {
    out = { primary: page, primaryKind: 'local', others: [], local: '' };
  }
  joinInfoCache = out;
  return out;
}

export function joinUrl(base, code) {
  return `${base}/?code=${encodeURIComponent(code || '')}`;
}

// Etkin dile gore siralama icin karsilastirici
export function localeCompare(a, b) {
  return String(a || '').localeCompare(String(b || ''), getLang() === 'en' ? 'en' : 'tr');
}

// Ulke degisikliginin taslagi uygulanmis hali (SPEC-v4 7), izleyiciden bagimsiz. Kural countries.js withDraft ile
// aynidir (taslakta ad varsa eski Ingilizce ad dusar, stil birlestirilir); countries.js yuklenmeden once ve Gecmis
// sekmesinin Kriz Masasi listesinde kullanilir.
const DRAFT_KEYS = ['geometry', 'hidden', 'name', 'nameEn', 'style', 'capital', 'owner']; // v29: ilin sahibi
export function applyCountryDraft(ov) {
  const p = ov && ov.pending;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return ov;
  const has = (k) => Object.prototype.hasOwnProperty.call(p, k);
  if (!DRAFT_KEYS.some(has)) return ov;
  const e = { ...ov };
  for (const k of DRAFT_KEYS) if (has(k)) e[k] = p[k];
  if (has('name') && !has('nameEn')) e.nameEn = '';
  if (p.style && typeof p.style === 'object' && ov.style) e.style = { ...ov.style, ...p.style };
  return e;
}

// Izleyicinin etkin hali: gercek Kriz Masasi (view-as kapali) taslagi da gorur; view-as ve delegede ham ov
// (taslak zaten suzulmus)
export function effectiveCountryChange(ov) {
  if (!ov || store.isViewingAs() || !store.isAdmin()) return ov;
  return applyCountryDraft(ov);
}

// Kaldirilan (etkin halde hidden) ulke degisikligi: listede, aramada ve secimde gorunmez (SPEC-v4 6)
export function countryChangeRemoved(ov) {
  const e = effectiveCountryChange(ov);
  return !!(e && e.hidden);
}

let openMenu = null;

// Acilir menunun klavye yardimcilari (SPEC-v11 G-2). Satirlar: etkin .menu-item dugmeleri ve altlik menusunun secenek
// kartlari (.basemap-opt; inceleme A-11: ok tuslari altlik seceneklerine gitmiyordu); odaklanabilirler: menuye Node
// olarak verilen icerikteki (altlik ayarlari, kayit durumu kutusu) form denetimleri de.
function menuRows(menu) {
  return [...menu.querySelectorAll('button')]
    .filter((b) => (b.classList.contains('menu-item') || b.classList.contains('basemap-opt')) && !b.disabled
      && !(b.closest && b.closest('[hidden]'))); // v24: kapali gruptaki satirlar ok tuslariyla gezilmez
}
function menuFocusables(menu) {
  return [...menu.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')]
    .filter((n) => !n.disabled && !n.hidden && n.tabIndex !== -1 && !(n.closest && n.closest('[hidden]')));
}
// Menu klavyeyle mi acildi? Klavyeyle acan icin odak ilk satira gider; fareyle acan icin satir vurgulanmaz.
function openedByKeyboard(anchor) {
  try { return document.activeElement === anchor && anchor.matches(':focus-visible'); } catch { return false; }
}

// Acilir menu. content: [{ label, icon, onClick, danger, disabled, checked, hint, sep, section, note }] ya da Node.
// Ayni capaya ikinci tik menuyu kapatir. Doner: { close, node } ya da null (kapandiysa).
// Klavye (SPEC-v11 G-2): acilinca odak menuye gecer (klavyeyle acildiysa ilk etkin satira, fareyle acildiysa menu
// kutusuna); asagi ve yukari ok, Home, End satirlar arasinda gezer; Tab ve Esc kapatip odagi acan dugmeye verir.
// Acan dugme aria-haspopup="menu" ve aria-expanded tasir.
export function popupMenu(anchor, content, { align = 'left', className = '', keepOpen = false, focusBack = null } = {}) {
  if (openMenu) {
    const same = openMenu.anchor === anchor;
    openMenu.close();
    if (same) return null;
  }
  const menu = el(`div.menu-pop${className ? '.' + className : ''}`, { role: 'menu', tabindex: '-1' });
  const byKeyboard = openedByKeyboard(anchor);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    // odak menudeyse acan dugmeye doner (gece 9 Kas O3): menuden acilan pencere kapaninca odak oraya geri gelir
    const hadFocus = menu.contains(document.activeElement);
    menu.remove();
    anchor.classList.remove('menu-open');
    anchor.setAttribute('aria-expanded', 'false');
    // focusBack: acan dugme odaklanamiyorsa (katman tutamagi) odagin donecegi dugum ya da onu veren islev
    const back = (typeof focusBack === 'function' ? focusBack() : focusBack) || anchor;
    if (hadFocus && back.isConnected) { try { back.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
    document.removeEventListener('mousedown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    if (openMenu && openMenu.menu === menu) openMenu = null;
  };
  // yer: satir eklenip cikinca (kapali grup) menu ekranda kalacak kadar yukari kayar
  const keepInView = () => {
    const h = menu.offsetHeight;
    const now = Number.parseFloat(menu.style.top) || 0;
    // dugmenin altinda acilan menu yerinde kalir ve kendi icinde kayar (dugmeyi ortmesin); ustte acilan yukari kayar
    if (now >= menuFloor && menuFloor > 0) menu.style.maxHeight = `${window.innerHeight - now - 8}px`;
    else if (now + h > window.innerHeight - 8) menu.style.top = `${Math.max(8, window.innerHeight - h - 8)}px`;
    // icerik genisleyince de ekranda kalir; saga hizali menunun sag kenari yerinde durur (v24 duzeltme G-2)
    const w = menu.offsetWidth;
    const at = Number.parseFloat(menu.style.left) || 0;
    const want = align === 'right' ? Math.min(menuRight, window.innerWidth - 8) - w : at;
    menu.style.left = `${Math.max(8, Math.min(want, window.innerWidth - w - 8))}px`;
  };
  let menuRight = 0;
  let menuFloor = 0; // acan dugmenin alt kenari
  const fill = (host, list) => {
    for (const it of list) {
      if (!it) continue;
      if (it.node instanceof Node) { host.append(it.node); continue; }
      if (it.sep) { host.append(el('div.menu-sep')); continue; }
      // more (v24): kapali grup; satir okla acilir, icindeki satirlar ayni menude kalir. Menu kapanmaz.
      if (it.more) {
        const group = el('div.menu-more', { role: 'group', 'aria-label': it.more, hidden: !it.open });
        const b = el('button.menu-item.menu-more-btn', {
          type: 'button', role: 'menuitem', 'aria-expanded': it.open ? 'true' : 'false', title: it.title || undefined,
          onclick: (e) => {
            e.stopPropagation();
            group.hidden = !group.hidden;
            b.setAttribute('aria-expanded', group.hidden ? 'false' : 'true');
            if (it.onToggle) it.onToggle(!group.hidden);
            keepInView();
          },
        }, svgIcon('caretRight', 'menu-more-caret'), el('span.menu-label', {}, it.more),
        el('span.menu-hint', {}, el('span.sr-only', {}, ', '), String(it.items.filter(Boolean).length)));
        fill(group, it.items);
        host.append(b, group);
        continue;
      }
      // group: basligi ayrac gibi de calisan grup etiketi (SPEC-v10 BM-21)
      if (it.section) { host.append(el(`div.menu-section${it.group ? '.menu-group' : ''}`, {}, it.section)); continue; }
      // aciklama satiri (SPEC-v10 BM-23): menu basliginin altinda tek satir, tiklanmaz
      if (it.note) { host.append(el('p.menu-note.menu-lead', { role: 'note' }, it.note)); continue; }
      const b = el(`button.menu-item${it.danger ? '.danger' : ''}${it.checked ? '.checked' : ''}`, {
        type: 'button', role: 'menuitem', disabled: !!it.disabled, title: it.title || undefined, 'aria-label': it.ariaLabel || undefined,
        onclick: async (e) => {
          e.stopPropagation();
          if (!keepOpen && !it.keepOpen) close();
          if (it.onClick) await it.onClick(e);
        },
      });
      b.append(it.icon ? svgIcon(it.icon) : el('span.ico.blank'));
      b.append(el('span.menu-label', {}, it.label));
      // ekran okuyucu ad ile ipucunu bitisik okumasin ("Beyrut1"; inceleme R3-10): gorunmez ayirac
      if (it.hint) b.append(el('span.menu-hint', {}, el('span.sr-only', {}, ', '), it.hint));
      host.append(b);
    }
  };
  if (Array.isArray(content)) {
    fill(menu, content);
  } else if (content instanceof Node) {
    menu.append(content);
  }
  document.body.append(menu);
  anchor.classList.add('menu-open');
  anchor.setAttribute('aria-haspopup', 'menu');
  anchor.setAttribute('aria-expanded', 'true');
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  menuRight = r.right;
  menuFloor = r.bottom;
  let left = align === 'right' ? r.right - mw : r.left;
  left = Math.max(8, Math.min(left, window.innerWidth - mw - 8));
  let top = r.bottom + 4;
  if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 4);
  if (top + mh > window.innerHeight - 8) top = Math.max(8, window.innerHeight - mh - 8);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  const startW = window.innerWidth;
  function onDown(e) {
    if (menu.contains(e.target) || anchor.contains(e.target)) return;
    // menuden acilan modal penceredeki tiklar menuyu kapatmasin
    if (e.target.closest && e.target.closest('#modal-root')) return;
    close();
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    const active = document.activeElement;
    const inside = menu.contains(active);
    // odak menude ya da acan dugmede degilse (menuden acilan pencere, baska bir kutu) tuslara dokunulmaz
    if (!inside && active !== anchor) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Tab') {
      // odak acan dugmedeyken Tab: menu kapanir, odak sayfada dogal sirasiyla ilerler
      if (!inside) { close(); return; }
      const f = menuFocusables(menu);
      let leaving = true;
      // form denetimi tasiyan menude (altlik ayarlari) Tab denetimler arasinda gezer; bastan geri ya da sondan ileri
      // cikarken menu kapanir. Yalniz satirlardan olusan menude Tab hep kapatir.
      if (f.some((n) => !n.classList.contains('menu-item'))) {
        const idx = f.indexOf(active);
        leaving = e.shiftKey ? idx <= 0 : idx === f.length - 1;
      }
      if (!leaving) return;
      e.preventDefault();
      e.stopPropagation();
      close(); // odak menudeydi: close() acan dugmeye verir
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const tag = active && active.tagName;
    if (inside && (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA')) return; // ok tuslari kutunun kendisinin
    const rows = menuRows(menu);
    if (!rows.length) return;
    const idx = rows.indexOf(active);
    let next;
    if (e.key === 'Home') next = rows[0];
    else if (e.key === 'End') next = rows[rows.length - 1];
    else if (e.key === 'ArrowDown') next = rows[idx < 0 ? 0 : (idx + 1) % rows.length];
    else next = rows[idx < 0 ? rows.length - 1 : (idx - 1 + rows.length) % rows.length];
    e.preventDefault();
    e.stopPropagation();
    next.focus();
  }
  // mobilde klavye acilinca yalniz yukseklik degisir; menu acik kalsin
  function onResize() { if (window.innerWidth !== startW) close(); }
  // Esc ve ok tuslari menu acilir acilmaz yakalanir: Chromium girdi olaylarini zamanlayicidan once isler, ertelenmis dinleyiciden
  // once gelen Esc menuyu kapatmadan draw.js'e gidip secimi temizliyordu (s30 kararsizligi, v35 kapanisi). Acan tik yalniz
  // mousedown'u ilgilendirir; o ertelenir. Klavyeyle acan tus olayi belge yakalama asamasini gectigi icin bu dinleyiciye dusmez.
  document.addEventListener('keydown', onKey, true);
  setTimeout(() => {
    if (closed) return;
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('resize', onResize);
  }, 0);
  openMenu = { anchor, menu, close };
  const first = byKeyboard ? (menuRows(menu)[0] || menuFocusables(menu)[0]) : null;
  try { (first || menu).focus({ preventScroll: true }); } catch { /* odak verilemedi */ }
  return { close, node: menu };
}

export function closePopupMenu() {
  if (openMenu) openMenu.close();
}

// ---------------------------------------------------------------- altliklar

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
const LINK = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
const osmAttr = () => t(`&copy; ${LINK('https://www.openstreetmap.org/copyright', 'OpenStreetMap')} katkıcıları`,
  `&copy; ${LINK('https://www.openstreetmap.org/copyright', 'OpenStreetMap')} contributors`);
const esriAttr = () => t(`Döşemeler &copy; ${LINK('https://www.esri.com/', 'Esri')} ve veri sağlayıcıları`,
  `Tiles &copy; ${LINK('https://www.esri.com/', 'Esri')} and data providers`);
const canvasAttr = () => t(`Döşemeler &copy; ${LINK('https://www.esri.com/', 'Esri')}, HERE, Garmin, &copy; OpenStreetMap katkıcıları`,
  `Tiles &copy; ${LINK('https://www.esri.com/', 'Esri')}, HERE, Garmin, &copy; OpenStreetMap contributors`);
const oceanAttr = () => t(`Döşemeler &copy; ${LINK('https://www.esri.com/', 'Esri')}, GEBCO, NOAA, National Geographic, Garmin, HERE`,
  `Tiles &copy; ${LINK('https://www.esri.com/', 'Esri')}, GEBCO, NOAA, National Geographic, Garmin, HERE`);
const topoAttr = () => t(`Harita verisi: ${osmAttr()}, SRTM | Harita stili: &copy; ${LINK('https://opentopomap.org', 'OpenTopoMap')} (CC-BY-SA)`,
  `Map data: ${osmAttr()}, SRTM | Map style: &copy; ${LINK('https://opentopomap.org', 'OpenTopoMap')} (CC-BY-SA)`);

function esriLayer(path, extra = {}) {
  return L.tileLayer(`${ESRI}${path}/MapServer/tile/{z}/{y}/{x}`, {
    maxNativeZoom: 19, maxZoom: MAX_ZOOM, attribution: esriAttr(), ...extra,
  });
}

// Not: CartoDB (basemaps.cartocdn.com) Kasim 2026 itibariyla tum stillerde anahtarsiz istege
// "API KEY REQUIRED" dosemesi donduruyor. Anahtar istemeyen Esri karsiliklari kullanilir;
// anahtarlar (carto-dark vb.) eski oturum ayarlariyla uyum icin korunur.
// Esri Canvas servisleri 16'ya, Ocean Base 10'a kadar veri tasir; ustu buyutulerek gosterilir.
const canvasBase = (name) => esriLayer(`Canvas/${name}`, { maxNativeZoom: 16, attribution: canvasAttr() });
const oceanBase = (extra = {}) => esriLayer('Ocean/World_Ocean_Base', { maxNativeZoom: 10, attribution: oceanAttr(), ...extra });
// "Sinirsiz" altliklar: z10'a kadar etiketsiz Ocean Base; z11 ve ustunde Ocean Base buyutulmus bulanik doseme
// verdigi icin etiketsiz Esri Gray Base'e gecilir (sokak ayrintisi gelir, gercek sinir hattinda ince cizgi gorunur).
const CLEAN_DETAIL_ZOOM = 11;
const cleanBase = (canvasName, oceanExtra = {}) => [
  // Kesirli zoom'da (ornek 10.5) iki katman da bos kalmasin: araliklar ust uste biner, Gray Base ustte cizilir.
  oceanBase({ ...oceanExtra, maxZoom: CLEAN_DETAIL_ZOOM }),
  esriLayer(`Canvas/${canvasName}`, { maxNativeZoom: 16, minZoom: CLEAN_DETAIL_ZOOM - 1, attribution: canvasAttr() }),
];

// "Siyasi" altliklar (docs/SPEC-v4.md 4.1): ulke siniri ve yer adi icermeyen doseme yigini; sinirlari ve
// ulke adlarini uygulamanin ulke katmani guncel geometriyle cizer, eski sinir altlikta gorunmez.
//   her zoom:     Esri Ocean Base (kara/deniz zemini, veri z10'a kadar, ustu buyutulur)
//   zoom <= 12:   + Esri Hillshade rolyefi (veri z16'ya kadar) CSS karisim moduyla zeminin ustunde
//   zoom >= 11.5: Esri Dark/Light Gray Base, z12 dosemeleri (sokak ayrintisi; bu olcekte ince sinir sorun degil)
// Leaflet iki yerde bakar: doseme duzeyi round(zoom) ile secilir, _pruneTiles ise kesirli zoom'u minZoom/maxZoom
// ile karsilastirip araligin disindaki katmani bosaltir. Bu yuzden araliklar [11.5, 12]'de ust uste biner
// (Gray Base ustte cizilir) ve zoomSnap 0.5'in her adiminda en az bir dolu katman kalir.
const POLITICAL_DETAIL_ZOOM = 12;
const hillshadeAttr = () => t(`Rölyef &copy; ${LINK('https://www.esri.com/', 'Esri')}, USGS, NGA, NASA, CGIAR, GIS kullanıcı topluluğu`,
  `Relief &copy; ${LINK('https://www.esri.com/', 'Esri')}, USGS, NGA, NASA, CGIAR, the GIS user community`);
// Koyu zemin: Ocean Base'in kirmizi kanali kara (~0.94) ile denizi (0.5-0.72) ayirir. SVG renk matrisi kanali
// koyu paletine esler: kara #2e3542 civari, sig deniz #121a28, derin deniz daha koyu (Dark Gray Base'le ayni
// yon: deniz karadan koyu, z12 gecisinde ton ters donmez). CSS'te .zm-pol-ground-dark { filter: url(#...) }.
const POL_DARK_FILTER_ID = 'zm-pol-dark-ground';
function ensurePoliticalFilters() {
  if (document.getElementById(POL_DARK_FILTER_ID)) return;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.style.position = 'absolute';
  const filter = document.createElementNS(NS, 'filter');
  filter.id = POL_DARK_FILTER_ID;
  filter.setAttribute('color-interpolation-filters', 'sRGB');
  const matrix = document.createElementNS(NS, 'feColorMatrix');
  matrix.setAttribute('type', 'matrix');
  matrix.setAttribute('values', '0.32 0 0 0 -0.12  0.31 0 0 0 -0.085  0.27 0 0 0 0  0 0 0 1 0');
  filter.append(matrix);
  svg.append(filter);
  document.body.append(svg);
}
// Esri Gray Base acik denizde z16'da, Antarktika'da z12+'da veri yerine HTTP 200 ile "Map data not yet
// available" dosemesi doner (duz #cccccc gri + ortada beyaz yazi; olculdu). tileerror bunu yakalamaz.
// Yuklenen dosemenin kose/kenar pikselleri tam notr 204 gri ve ortasi yazi kadar acik ise doseme gizlenir;
// altindaki zemin (Ocean Base, her zoomda acik) gorunur. Gercek Light Gray denizi (208,207,212) notr degildir.
let probeCanvas = null;
function isEsriPlaceholder(img) {
  try {
    if (!probeCanvas) {
      probeCanvas = document.createElement('canvas');
      probeCanvas.width = 256;
      probeCanvas.height = 256;
    }
    const g = probeCanvas.getContext('2d', { willReadFrequently: true });
    g.clearRect(0, 0, 256, 256);
    g.drawImage(img, 0, 0, 256, 256);
    const flat = (x, y) => {
      const [r, gr, b] = g.getImageData(x, y, 1, 1).data;
      return Math.abs(r - 204) <= 3 && Math.abs(gr - 204) <= 3 && Math.abs(b - 204) <= 3 && Math.max(r, gr, b) - Math.min(r, gr, b) <= 2;
    };
    if (![[3, 3], [252, 3], [3, 252], [252, 252], [128, 3], [3, 128], [252, 128], [128, 252]].every(([x, y]) => flat(x, y))) return false;
    const mid = g.getImageData(60, 100, 136, 44).data; // "Map data not / yet available" yazisinin kutusu
    for (let i = 0; i < mid.length; i += 4) if (mid[i] >= 228 && mid[i + 1] >= 228 && mid[i + 2] >= 228) return true;
    return false;
  } catch {
    return false; // CORS ya da kod cozme sorunu: dosemeye dokunma
  }
}
function hidePlaceholderTiles(layer) {
  layer.on('tileload', (e) => {
    if (isEsriPlaceholder(e.tile)) { e.tile.style.visibility = 'hidden'; e.tile.dataset.zmEmpty = '1'; }
  });
  return layer;
}

const politicalBase = (dark) => [
  // zemin her zoomda acik kalir (z10 verisi buyutulur, yuksek zoomda 1-4 doseme): Gray Base yuklenirken ve
  // veri olmayan Gray Base dosemelerinin altinda bos alan kalmaz
  oceanBase({ className: dark ? 'zm-pol-ground-dark' : 'zm-pol-ground-light' }),
  esriLayer(dark ? 'Elevation/World_Hillshade_Dark' : 'Elevation/World_Hillshade', {
    maxNativeZoom: 16, maxZoom: POLITICAL_DETAIL_ZOOM, attribution: hillshadeAttr(),
    className: dark ? 'zm-pol-relief-dark' : 'zm-pol-relief-light',
  }),
  hidePlaceholderTiles(esriLayer(`Canvas/${dark ? 'World_Dark_Gray_Base' : 'World_Light_Gray_Base'}`, {
    maxNativeZoom: 16, minZoom: POLITICAL_DETAIL_ZOOM - 0.5, attribution: canvasAttr(), crossOrigin: 'anonymous',
  })),
];

// group: menu bolumu. labels: altlik etiketi katmaninin anahtari (LABEL_LAYERS), null = etiketler gomulu.
// labels: false = altlikta hic yer adi yok (etiket katmani da yok).
// light: acik zeminli altlik (yerlesim yeri etiketleri koyu yazilir).
// borders: altligin kendi ulke sinirlari/adlari var (menude not cikar, SPEC-v4 4.1).
export const BASEMAPS = {
  'political-dark': {
    group: 'political', label: 'Siyasi (koyu)', labelEn: 'Political (dark)',
    sub: 'Rölyef, sınır ve ad yok; z12+ sokak', subEn: 'Relief, no borders or names; z12+ streets',
    swatch: '#1b2433', labels: false,
    base: () => politicalBase(true),
  },
  'political-light': {
    group: 'political', label: 'Siyasi (açık)', labelEn: 'Political (light)',
    sub: 'Rölyef, sınır ve ad yok; z12+ sokak', subEn: 'Relief, no borders or names; z12+ streets',
    swatch: '#e6e4de', light: true, labels: false,
    base: () => politicalBase(false),
  },
  osm: {
    group: 'street', label: 'OpenStreetMap', labelEn: 'OpenStreetMap',
    sub: 'Sokak, bina ve kapı numarası (z19)', subEn: 'Streets, buildings, house numbers (z19)',
    swatch: '#c9d8b6', light: true, labels: null, borders: true,
    base: () => [L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxNativeZoom: 19, maxZoom: MAX_ZOOM, attribution: osmAttr() })],
  },
  'esri-light': {
    group: 'street', label: 'Açık gri', labelEn: 'Light gray',
    sub: 'Etiketsiz, sade (Esri Light Gray)', subEn: 'Unlabelled, plain (Esri Light Gray)',
    swatch: '#e4e6e9', light: true, labels: 'light-ref', labelsDefault: false, borders: true,
    base: () => [canvasBase('World_Light_Gray_Base')],
  },
  'esri-street': {
    group: 'street', label: 'Sokak haritası', labelEn: 'Street map',
    sub: 'Esri World Street Map', subEn: 'Esri World Street Map',
    swatch: '#efe6d2', light: true, labels: null, borders: true,
    base: () => [esriLayer('World_Street_Map')],
  },
  'esri-hybrid': {
    group: 'street', label: 'Uydu hibrit', labelEn: 'Satellite hybrid',
    sub: 'Esri uydu + yollar + yer adları', subEn: 'Esri imagery + roads + places',
    swatch: '#3d4a2f', labels: 'esri-ref', labelsDefault: true, borders: true,
    base: () => [esriLayer('World_Imagery'), esriLayer('Reference/World_Transportation')],
  },
  'esri-terrain': {
    group: 'street', label: 'Topoğrafya', labelEn: 'Topographic',
    sub: 'Esri World Topo Map', subEn: 'Esri World Topo Map',
    swatch: '#cfd6b8', light: true, labels: null, borders: true,
    base: () => [esriLayer('World_Topo_Map')],
  },
  opentopomap: {
    group: 'street', label: 'OpenTopoMap', labelEn: 'OpenTopoMap',
    sub: 'Eş yükselti eğrileri (z17)', subEn: 'Contour lines (z17)',
    swatch: '#d9d2a8', light: true, labels: null, borders: true,
    base: () => [L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      subdomains: 'abc', maxNativeZoom: 17, maxZoom: MAX_ZOOM, attribution: topoAttr(),
    })],
  },
  'carto-dark': {
    group: 'street', label: 'Koyu taktik', labelEn: 'Dark tactical',
    sub: 'Esri Dark Gray Canvas (CartoDB yerine)', subEn: 'Esri Dark Gray Canvas (instead of CartoDB)',
    swatch: '#2a2c30', labels: 'dark-ref', labelsDefault: false, borders: true,
    base: () => [canvasBase('World_Dark_Gray_Base')],
  },
  'carto-dark-nolabels': {
    group: 'clean', label: 'Koyu, sınırsız', labelEn: 'Dark, borderless',
    sub: 'Esri Ocean Base (koyu); z11+ Dark Gray Base: sokaklar, ince sınır', subEn: 'Esri Ocean Base (dark); z11+ Dark Gray Base: streets, thin borders',
    swatch: '#141c2b', labels: 'dark-ref', labelsDefault: false,
    base: () => cleanBase('World_Dark_Gray_Base', { className: 'zm-tiles-invert' }),
  },
  'carto-light-nolabels': {
    group: 'clean', label: 'Açık, sınırsız', labelEn: 'Light, borderless',
    sub: 'Esri Ocean Base; z11+ Light Gray Base: sokaklar, ince sınır', subEn: 'Esri Ocean Base; z11+ Light Gray Base: streets, thin borders',
    swatch: '#e7e4dc', light: true, labels: 'light-ref', labelsDefault: false,
    base: () => cleanBase('World_Light_Gray_Base'),
  },
  'esri-imagery-clean': {
    group: 'clean', label: 'Uydu, sınırsız', labelEn: 'Satellite, borderless',
    sub: 'Esri World Imagery (etiketsiz)', subEn: 'Esri World Imagery (no labels)',
    swatch: '#2c3a2a', labels: 'dark-ref', labelsDefault: false,
    base: () => [esriLayer('World_Imagery')],
  },
  // SPEC-v17 6: internet istemeyen altlik (public/js/offline-base.js). Doseme katmani kurmaz; deniz harita kabinin
  // zemini (offline-base.css), kara tek notr renk. offline: true = doseme sagligi izlenmez.
  'offline-dark': {
    group: 'offline', label: 'Çevrimdışı sade (koyu)', labelEn: 'Offline plain (dark)',
    sub: 'İnternet istemez, yalnız kara ve deniz (kabartma, nehir, göl yok)', subEn: 'No internet needed; land and sea only (no relief, rivers or lakes)',
    swatch: 'linear-gradient(135deg, #2a3140 0 55%, #121a28 55% 100%)', labels: false, offline: true,
    base: () => offlineBaseLayers('dark'),
  },
  'offline-light': {
    group: 'offline', label: 'Çevrimdışı sade (açık)', labelEn: 'Offline plain (light)',
    sub: 'İnternet istemez, yalnız kara ve deniz (kabartma, nehir, göl yok)', subEn: 'No internet needed; land and sea only (no relief, rivers or lakes)',
    swatch: 'linear-gradient(135deg, #ecebe6 0 55%, #cdd6df 55% 100%)', light: true, labels: false, offline: true,
    base: () => offlineBaseLayers('light'),
  },
};

const BASEMAP_GROUPS = [
  ['political', 'Siyasi: sınırları ve adları uygulama çizer', 'Political: the app draws borders and names'],
  ['street', 'Sokak, uydu ve arazi', 'Streets, imagery and terrain'],
  ['clean', 'Sınırsız (senaryo haritaları)', 'Borderless (scenario maps)'],
  ['offline', 'Çevrimdışı: internet istemez', 'Offline: no internet needed'],
];

// Etiket dosemeleri zLabelTiles pane'inde, ulke dolgularinin ustunde durur
const LABEL_LAYERS = {
  'dark-ref': () => esriLayer('Canvas/World_Dark_Gray_Reference', { pane: 'zLabelTiles', maxNativeZoom: 16, attribution: canvasAttr() }),
  'light-ref': () => esriLayer('Canvas/World_Light_Gray_Reference', { pane: 'zLabelTiles', maxNativeZoom: 16, attribution: canvasAttr() }),
  'esri-ref': () => esriLayer('Reference/World_Boundaries_and_Places', { pane: 'zLabelTiles' }),
};

// ---------------------------------------------------------------- modul durumu

let ctxRef = null;
let mapRef = null;
let currentKey = null;
let baseLayers = [];
let labelLayer = null;
let lastSessionBase = null;
let basemapSeq = 0;
// SPEC-v17 6: dosemeler yuklenemezse cevrimdisi altliga gecici gecis (public/js/basemap-fallback.js)
const fallback = createFallbackController({ basemaps: BASEMAPS, apply: (key, opts) => setBasemap(key, opts) });

function settings() {
  return (store.raw.session && store.raw.session.settings) || {};
}

// Eski oturumlarda kalan google-* gibi artik olmayan altliklar kullanilamaz sayilir: tema varsayilanina doner
// (Google Map Tiles API SPEC-v4 9 ile kalkti).
function basemapUsable(key) {
  return !!BASEMAPS[key];
}

// Sunucunun her oturuma yazdigi varsayilan; bu deger "kimse secmedi" sayilir (docs/SPEC-v3.md 3.1)
const SERVER_DEFAULT_BASE = 'carto-dark';

function currentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

// Kullanici altlik secmediyse temaya uyan altlik: sinirsiz ve etiketsiz "Siyasi" (SPEC-v4 4.1). Ulke adlarini
// ve sinirlarini uygulama cizer, Turkce yerlesim yeri etiketleri ustte kalir. Eski varsayilanlar (koyuda
// carto-dark, acikta esri-light) yalniz bilincli secimse korunur: yerel secim (nomos.basemap) ya da Kriz
// Masasinin "Oturum varsayilani yap"i. Sunucunun yazdigi carto-dark "kimse secmedi" sayilir (sessionChoice).
export function themeBasemap(theme = currentTheme()) {
  return theme === 'light' ? 'political-light' : 'political-dark';
}

// Altlik kendi yer adlarini tasiyor mu (gomulu ya da acik etiket dosemesi). Tasiyorsa yerlesim yeri
// katmani kendiliginden kapanir: ayni sehir iki kez yazilmaz (T4).
function basemapHasLabels(key = currentKey) {
  const def = BASEMAPS[key];
  if (!def) return false;
  if (def.labels === null) return true;
  return labelsOn(key);
}

// Kriz Masasi "Oturum varsayilani yap" ile acikca bir altlik sectiyse o gecerlidir
function sessionChoice() {
  const s = settings().baseLayer;
  return s && s !== SERVER_DEFAULT_BASE && basemapUsable(s) ? s : null;
}

function chooseInitialBasemap() {
  const local = lsGet(LS_BASEMAP, null);
  if (local && basemapUsable(local)) return local;
  // yerel secim artik yoksa (eski google-* altligi) unutulur; menude "Temaya gore otomatik" isaretli gorunur
  if (local) lsSet(LS_BASEMAP, undefined);
  return sessionChoice() || themeBasemap();
}

// Tema degisince: kullanici ya da oturum bir altlik secmediyse altlik temaya uyar
function onThemeChange() {
  if (!mapRef) return;
  const local = lsGet(LS_BASEMAP, null);
  if (local && basemapUsable(local)) return;
  if (sessionChoice()) return;
  const want = themeBasemap();
  if (want !== currentKey) setBasemap(want, { persist: false, quiet: true });
}

function labelsOn(key = currentKey) {
  const def = BASEMAPS[key];
  if (!def || !def.labels) return false;
  const prefs = lsGet(LS_LABELS, {}) || {};
  if (typeof prefs[key] === 'boolean') return prefs[key];
  return !!def.labelsDefault && settings().labels !== false;
}

function setLabelsPref(on) {
  const prefs = lsGet(LS_LABELS, {}) || {};
  prefs[currentKey] = !!on;
  lsSet(LS_LABELS, prefs);
  applyLabels();
  updatePlacesSoon();
}

function placesPrefs() {
  const local = lsGet(LS_PLACES, null);
  const s = settings().places || {};
  const base = { enabled: s.enabled !== false, minPop: Number.isFinite(s.minPop) ? s.minPop : 50000 };
  if (local && typeof local === 'object') {
    return {
      enabled: typeof local.enabled === 'boolean' ? local.enabled : base.enabled,
      minPop: Number.isFinite(local.minPop) ? local.minPop : base.minPop,
    };
  }
  return base;
}

function setPlacesPrefs(patch) {
  const next = { ...placesPrefs(), ...patch };
  lsSet(LS_PLACES, next);
  updatePlacesSoon();
}

// ---------------------------------------------------------------- altlik secimi

// Doner: Promise<boolean> (altlik degisti mi)
// reason: 'user' (secicide bilincli secim), 'auto' (tema, oturum, yazdirma, acilis), 'retry', 'fallback'
export async function setBasemap(key, { persist = true, quiet = false, reason = persist ? 'user' : 'auto' } = {}) {
  if (!mapRef || !BASEMAPS[key]) return false;
  key = fallback.resolve(key, reason);
  const def = BASEMAPS[key];
  if (reason === 'auto' && key === currentKey && fallback.isActive()) return false;
  const seq = ++basemapSeq;
  let layers;
  try {
    layers = def.base();
  } catch (e) {
    if (seq !== basemapSeq) return false;
    toast(errorMessage(e), 'error', 8000);
    if (!currentKey) await setBasemap(themeBasemap(), { persist: false, quiet: true });
    return false;
  }
  if (seq !== basemapSeq) return false;
  for (const l of baseLayers) mapRef.removeLayer(l);
  baseLayers = layers;
  // izleme eklemeden ONCE: Leaflet ilk tileloadstart olaylarini addTo icinde, eszamanli atar
  fallback.watch(baseLayers, key);
  for (const l of baseLayers) l.addTo(mapRef);
  // ilk katman en altta kalsin (hibritte uydu altta, yollar ustte)
  for (let i = baseLayers.length - 1; i >= 0; i--) baseLayers[i].bringToBack();
  currentKey = key;
  if (persist) lsSet(LS_BASEMAP, key);
  document.body.dataset.basemap = key;
  document.body.classList.toggle('basemap-light', !!def.light);
  applyLabels();
  updatePlacesSoon();
  renderBasemapButton();
  return true;
}

function applyLabels() {
  if (!mapRef) return;
  if (labelLayer) { mapRef.removeLayer(labelLayer); labelLayer = null; }
  const def = BASEMAPS[currentKey];
  if (def && def.labels && labelsOn()) {
    labelLayer = LABEL_LAYERS[def.labels]();
    labelLayer.addTo(mapRef);
  }
}

// ---------------------------------------------------------------- yerlesim yerleri
//
// Baskent yildizi (SPEC-v4 5) bu katmanin kendi karari degildir: kural countries.js'te tek yerde durur
// (capitalFor / capitalsSnapshot) ve 'capitalsChanged' olayiyla buraya gelir. Olay gelene kadar (ulkeler ya da
// yer adlari henuz yuklenmemisken) Natural Earth'teki capital=1 isareti kullanilir.

let placesData = null;
let placesByIndex = [];
let placesLoading = null;
let placesLayer = null;
const placeMarkers = new Map();
let placesRaf = 0;
// countries.js'ten gelen baskent durumu: { rows: Map<yer no, { code, forced, name }>, extras: [{ code, name, lat, lng }] }
// (rows.name: secilen baskentin kendi adi; bossa yer adi)
let capitalState = null;

function maxRankFor(z) {
  if (z <= 2) return 1;
  if (z <= 3) return 2;
  if (z <= 4) return 3;
  if (z <= 5) return 4;
  if (z <= 6) return 6;
  if (z <= 7) return 7;
  if (z <= 8) return 8;
  return 10;
}

function loadPlaces() {
  // Ozel harita seti (carthagerome vb.) icin modern dunya yerlesimleri yuklenmez:
  // sete ozel places.json yoksa bos liste, modern sehirler haritada cikmaz.
  if (mapSetOf(settings()) !== MAP_SET_MODERN) {
    placesData = [];
    return Promise.resolve([]);
  }
  if (placesData) return Promise.resolve(placesData);
  if (placesLoading) return placesLoading;
  placesLoading = fetch(asset('/data/places.json'))
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((json) => {
      const f = json.fields || ['name', 'lat', 'lng', 'scalerank', 'pop', 'capital', 'country'];
      const ix = (n) => f.indexOf(n);
      // Turkce arayuzde nameTr (bossa Ingilizce ad), Ingilizce arayuzde name (docs/denetim/DUZELTME.md karari)
      const iName = ix('name'); const iNameTr = ix('nameTr'); const iLat = ix('lat'); const iLng = ix('lng');
      const useTr = getLang() === 'tr' && iNameTr >= 0;
      const iRank = ix('scalerank'); const iPop = ix('pop'); const iCap = ix('capital'); const iCountry = ix('country');
      const rows = (json.rows || []).map((r, i) => {
        const rankRaw = Number(r[iRank]);
        // scalerank 0 en onemli sehirlerdir (Istanbul, Londra): "|| 10" onlari en sona atiyordu
        const rank = Number.isFinite(rankRaw) && r[iRank] !== null && r[iRank] !== '' ? rankRaw : 10;
        const nameEn = String(r[iName] || '');
        const nameTr = String((iNameTr >= 0 && r[iNameTr]) || '');
        const name = (useTr && nameTr) || nameEn || nameTr;
        return {
          i, name, nameEn: nameEn || nameTr, nameTr: nameTr || nameEn,
          lat: Number(r[iLat]), lng: Number(r[iLng]), rank, pop: Number(r[iPop]) || 0,
          // Natural Earth'teki baskent isareti; haritadaki yildizi countries.js'in kurali verir
          nec: !!r[iCap], country: iCountry >= 0 ? String(r[iCountry] || '') : '',
        };
      }).filter((p) => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lng));
      placesByIndex = [];
      for (const p of rows) placesByIndex[p.i] = p;
      // onem sirasi, sonra nufus (baskentler yerlestirmede ayrica one alinir, updatePlaces)
      rows.sort((a, b) => (a.rank - b.rank) || (b.pop - a.pop));
      placesData = rows;
      return rows;
    })
    .catch((e) => {
      placesLoading = null;
      if (pageLeaving()) return null; // 1. gecis U-5: yenilenen sayfada iptal edilen indirme
      console.error('[map] yerlesim yerleri yuklenemedi', e);
      toast(t('Yerleşim yeri verisi yüklenemedi', 'Settlement data could not be loaded'), 'error');
      return null;
    });
  return placesLoading;
}

// Yer adlari verisi (countries.js baskent kurali ve baskent secici icin). Satir: { i, name (etkin dil),
// nameTr, nameEn, lat, lng, rank, pop, nec (Natural Earth baskenti), country (ISO3) }. Hata olursa null.
export function getPlaces() {
  return loadPlaces();
}

function updatePlacesSoon() {
  if (placesRaf) return;
  placesRaf = requestAnimationFrame(() => { placesRaf = 0; updatePlaces(); });
}

function clearPlaces() {
  for (const m of placeMarkers.values()) placesLayer.removeLayer(m);
  placeMarkers.clear();
}

function placeWidth(name, cap, big) {
  return Math.round(name.length * (big ? 7.4 : 6.6) + (cap ? 16 : 12));
}

// Etiket DOM ile kurulur: secilen baskentin adi kullanicinin yazdigi metin olabilir (textContent)
function placeIcon(name, cap, big) {
  const root = el(`div.zm-place-in${cap ? '.cap' : ''}`);
  root.append(cap ? el('span.pl-star', { 'aria-hidden': 'true' }, '★') : el('span.pl-dot'), el('span.pl-name', {}, name));
  return L.divIcon({
    className: `zm-place${cap ? ' cap' : ''}${big ? ' big' : ''}`,
    html: root,
    iconSize: null,
  });
}

// Yerlestirme sirasi: once baskentler (secilmis baskent, Natural Earth'te olmasa da), sonra oteki yerler
function placeCandidates() {
  const st = capitalState;
  const out = [];
  if (st) {
    for (const x of st.extras) {
      out.push({ key: `x|${x.code}|${x.lat}|${x.lng}|${x.name}`, name: x.name, lat: x.lat, lng: x.lng, rank: 0, pop: 0, cap: true, forced: true });
    }
    const caps = [];
    for (const [i, c] of st.rows) {
      const p = placesByIndex[i];
      if (p) caps.push({ p, forced: !!c.forced, name: c.name || p.name });
    }
    caps.sort((a, b) => (a.p.rank - b.p.rank) || (b.p.pop - a.p.pop));
    for (const { p, forced, name } of caps) out.push({ key: `${p.i}|c|${name}`, name, lat: p.lat, lng: p.lng, rank: p.rank, pop: p.pop, cap: true, forced });
    for (const p of placesData) {
      if (st.rows.has(p.i)) continue;
      out.push({ key: `${p.i}|`, name: p.name, lat: p.lat, lng: p.lng, rank: p.rank, pop: p.pop, cap: false, forced: false });
    }
    return out;
  }
  for (const p of placesData) if (p.nec) out.push({ key: `${p.i}|c`, name: p.name, lat: p.lat, lng: p.lng, rank: p.rank, pop: p.pop, cap: true, forced: false });
  for (const p of placesData) if (!p.nec) out.push({ key: `${p.i}|`, name: p.name, lat: p.lat, lng: p.lng, rank: p.rank, pop: p.pop, cap: false, forced: false });
  return out;
}

function updatePlaces() {
  if (!mapRef || !placesLayer) return;
  const prefs = placesPrefs();
  if (!prefs.enabled || basemapHasLabels()) {
    const had = placeMarkers.size > 0;
    clearPlaces();
    if (had) placesRedrawn();
    return;
  }
  if (!placesData) {
    loadPlaces().then((d) => { if (d) updatePlacesSoon(); });
    return;
  }
  const z = mapRef.getZoom();
  const size = mapRef.getSize();
  const b = mapRef.getBounds().pad(0.02);
  const south = b.getSouth(); const north = b.getNorth();
  const west = b.getWest(); const east = b.getEast();
  // SPEC-v33 3.7: ikinci gecis icin her yanda yarim ekran pay (piksel penceresinden: Mercator'da enlem payi iki kenarda esit)
  const ob = L.latLngBounds(mapRef.containerPointToLatLng([-size.x / 2, size.y * 1.5]), mapRef.containerPointToLatLng([size.x * 1.5, -size.y / 2]));
  const k = labelScale(mapRef.getContainer()); // olcekli ad ekrana tasiyorsa pay adayi degildir (duragan goruntu degismez)
  const oSouth = ob.getSouth(); const oNorth = ob.getNorth();
  const oWest = ob.getWest(); const oEast = ob.getEast();
  const margin = [];
  const maxR = maxRankFor(z);
  const minPop = prefs.minPop || 0;
  const CW = 24; const CH = 14;
  const occupied = new Set();
  const chosen = new Map();
  for (const c of placeCandidates()) {
    if (chosen.size >= MAX_PLACES) break;
    // secilmis baskent zoom/nufus suzgecine takilmaz (SPEC-v4 5); Natural Earth baskenti 3 kademe erken belirir
    if (!c.forced) {
      if (c.cap) { if (c.rank > maxR + 3) continue; } else if (c.rank > maxR || c.pop < minPop) continue;
    }
    if (c.lat < south || c.lat > north) { margin.push(c); continue; }
    let shift = null;
    for (const s of [0, -360, 360, -720, 720]) {
      const x = c.lng + s;
      if (x >= west && x <= east) { shift = s; break; }
    }
    if (shift === null) { margin.push(c); continue; }
    const big = c.cap || c.rank <= 3;
    const w = placeWidth(c.name, c.cap, big);
    const pt = mapRef.latLngToContainerPoint([c.lat, c.lng + shift]);
    const x0 = pt.x - 6; const x1 = pt.x + w; const y0 = pt.y - 9; const y1 = pt.y + 9;
    if (x1 < 0 || x0 > size.x || y1 < 0 || y0 > size.y) { margin.push(c); continue; }
    const cx0 = Math.floor(x0 / CW); const cx1 = Math.floor(x1 / CW);
    const cy0 = Math.floor(y0 / CH); const cy1 = Math.floor(y1 / CH);
    let hit = false;
    for (let cx = cx0; cx <= cx1 && !hit; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) { if (occupied.has(`${cx},${cy}`)) { hit = true; break; } }
    }
    if (hit) continue;
    for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) occupied.add(`${cx},${cy}`);
    chosen.set(`${c.key}|${shift}`, { c, shift, big });
  }
  // SPEC-v33 3.7: ekran disindaki yarim ekranlik pay (kaydirirken ekrana giren ad zaten yerlesmis olur). Yalniz ekrana
  // degmedigi icin 1. geciste atlanan adaylar; ekrandaki secimi degistirmez, ayri sinir. Kuyruk 1. gecisin sirasiyla.
  let extra = 0;
  for (const c of margin) {
    if (extra >= MAX_PLACES) break;
    if (c.lat < oSouth || c.lat > oNorth) continue;
    let shift = null;
    for (const s of [0, -360, 360, -720, 720]) {
      const x = c.lng + s;
      if (x >= oWest && x <= oEast) { shift = s; break; }
    }
    if (shift === null) continue;
    const big = c.cap || c.rank <= 3;
    const w = placeWidth(c.name, c.cap, big);
    const pt = mapRef.latLngToContainerPoint([c.lat, c.lng + shift]);
    const x0 = pt.x - 6; const x1 = pt.x + w; const y0 = pt.y - 9; const y1 = pt.y + 9;
    if (!(pt.x + w * k < 0 || pt.x - 6 * k > size.x || pt.y + 9 * k < 0 || pt.y - 9 * k > size.y)) continue; // ekrana degen ad yalniz 1. geciste
    if (x1 < -size.x / 2 || x0 > size.x * 1.5 || y1 < -size.y / 2 || y0 > size.y * 1.5) continue;
    const key = `${c.key}|${shift}`;
    if (chosen.has(key)) continue;
    const cx0 = Math.floor(x0 / CW); const cx1 = Math.floor(x1 / CW);
    const cy0 = Math.floor(y0 / CH); const cy1 = Math.floor(y1 / CH);
    let hit = false;
    for (let cx = cx0; cx <= cx1 && !hit; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) { if (occupied.has(`${cx},${cy}`)) { hit = true; break; } }
    }
    if (hit) continue;
    for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) occupied.add(`${cx},${cy}`);
    chosen.set(key, { c, shift, big });
    extra++;
  }
  for (const [key, m] of placeMarkers) {
    if (!chosen.has(key)) { placesLayer.removeLayer(m); placeMarkers.delete(key); }
  }
  for (const [key, { c, shift, big }] of chosen) {
    if (placeMarkers.has(key)) continue;
    const m = L.marker([c.lat, c.lng + shift], {
      icon: placeIcon(c.name, c.cap, big), pane: 'zPlaces', interactive: false, keyboard: false,
    });
    placesLayer.addLayer(m);
    placeMarkers.set(key, m);
  }
  placesRedrawn();
}

// Yer adlari yeniden cizildi (ya da temizlendi): oge etiketlerinin cakisma cozumu (render.js) bunu dinler.
// Yuk: { count } = haritadaki yer adi sayisi. Isaretler DOM'a eszamanli eklenir; olay ayni gorevin sonunda
// (mikro gorev) bir kez yayilir, ayrica kare beklemez: updatePlaces zaten bir animasyon karesinin icinde kosar.
let placesEmitQueued = false;
function placesRedrawn() {
  if (placesEmitQueued) return;
  placesEmitQueued = true;
  queueMicrotask(() => {
    placesEmitQueued = false;
    store.emit('placesRedrawn', { count: placeMarkers.size });
  });
}

// ---------------------------------------------------------------- altlik menusu

function renderBasemapButton() {
  const host = document.getElementById('basemap-container');
  if (!host) return;
  let btn = host.querySelector('button.basemap-btn');
  if (!btn) {
    btn = el('button.map-fab.basemap-btn', {
      type: 'button',
      onclick: () => openBasemapMenu(btn),
    });
    host.append(btn);
  }
  clear(btn);
  const def = BASEMAPS[currentKey];
  const tip = def
    ? t('Altlık: {name} (değiştir, etiketler)', 'Basemap: {name} (change, labels)', { name: label(def) })
    : t('Altlık ve harita etiketleri', 'Basemap and map labels');
  btn.title = tip;
  btn.setAttribute('aria-label', tip);
  btn.append(svgIcon('layers'));
  if (def) btn.append(el('span.bm-mini', { style: { background: def.swatch }, 'aria-hidden': 'true' }));
}

// Hesap menusundeki "Altlik ayarlari" icin: altlik menusunu yuzen dugmeye bagli acar
export function openBasemapSettings() {
  const btn = document.querySelector('#basemap-container button.basemap-btn');
  if (btn) openBasemapMenu(btn);
}

function openBasemapMenu(anchor) {
  const box = el('div.basemap-menu');
  const rebuild = () => {
    clear(box);
    fillBasemapMenu(box, rebuild);
  };
  fillBasemapMenu(box, rebuild);
  popupMenu(anchor, box, { align: 'right', className: 'wide' });
}

function fillBasemapMenu(box, rebuild) {
  const isAdminNow = store.isAdmin() && !store.isViewingAs();

  const rows = [];
  const auto = !lsGet(LS_BASEMAP, null);
  box.append(el(`button.menu-item${auto ? '.checked' : ''}`, {
    type: 'button',
    title: t('Açık temada Siyasi (açık), koyu temada Siyasi (koyu)', 'Political (light) in the light theme, Political (dark) in the dark theme'),
    onclick: async () => {
      lsSet(LS_BASEMAP, undefined);
      await setBasemap(sessionChoice() || themeBasemap(), { persist: false, reason: 'user' });
      rebuild();
    },
  }, svgIcon('sun'), el('span.menu-label', {}, t('Temaya göre otomatik', 'Follow the theme'))));
  // Etiketli/sinirli altlikta uyari (menunun basinda, secili altligin hemen gorunur yerinde): uygulamanin
  // cizdigi sinirlar altligin kendi sinirlarinin ustune biner. Etiket anahtari degisince syncLabelToggle tazeler.
  const borderNote = el('p.menu-note.bm-border-note', { role: 'note' }, t(
    'Bu altlıkta haritanın kendi ülke adları ve sınırları var; değiştirdiğiniz sınırlar onların üstüne çizilir.',
    'This basemap has its own country names and borders; the borders you change are drawn on top of them.'));
  const syncBorderNote = () => {
    const d = BASEMAPS[currentKey];
    borderNote.hidden = !(d && (d.borders || labelsOn()));
  };
  syncBorderNote();
  box.append(borderNote);
  for (const [group, trName, enName] of BASEMAP_GROUPS) {
    const entries = Object.entries(BASEMAPS).filter(([, def]) => def.group === group);
    if (!entries.length) continue;
    box.append(el('div.menu-section', {}, t(trName, enName)));
    const list = el('div.basemap-list');
    for (const [key, def] of entries) {
      // kartta yalniz ad; saglayici aciklamasi title'da ve ekran okuyucuda (SPEC-v10 karar 7, BM-20)
      // v17 duzeltme R3-8: cevrimdisi cift ayni onekle basladigi icin adi kesilmez, iki satira sarar (offline-base.css)
      const row = el(`button.basemap-opt${key === currentKey ? '.active' : ''}${def.offline ? '.bm-offline' : ''}`, {
        type: 'button', 'aria-pressed': key === currentKey ? 'true' : 'false',
        title: `${label(def)} · ${t(def.sub, def.subEn)}`,
        onclick: async () => {
          const ok = await setBasemap(key);
          if (ok) rebuild();
        },
      },
      el('span.bm-swatch', { style: { background: def.swatch } }),
      el('span.bm-text', {},
        el('span.bm-name', {}, label(def)),
        el('span.bm-sub', {}, t(def.sub, def.subEn))),
      settings().baseLayer === key && key !== SERVER_DEFAULT_BASE ? el('span.bm-default', { title: t('Oturum varsayılanı', 'Session default') }, t('varsayılan', 'default')) : null);
      rows.push(row);
      list.append(row);
    }
    box.append(list);
  }

  box.append(el('div.menu-section', {}, t('Etiketler', 'Labels')));
  const labelsCb = el('input', { type: 'checkbox' });
  const labelsNote = el('span.muted.small');
  const labelsRow = el('label.check', {}, labelsCb, el('span', {}, t('Altlık etiketleri', 'Basemap labels')), labelsNote);
  const pp = placesPrefs();
  const placesCb = el('input', { type: 'checkbox', checked: pp.enabled });
  const placesNote = el('span.muted.small');
  const placesRow = el('label.check', {}, placesCb, el('span', {}, t('Türkçe yerleşim yeri etiketleri', 'Settlement labels')), placesNote);
  const popSel = el('select.select.sm', { disabled: !pp.enabled, 'aria-label': t('En düşük nüfus', 'Minimum population') });
  function syncLabelToggle() {
    const def = BASEMAPS[currentKey];
    const supported = !!(def && def.labels);
    labelsCb.disabled = !supported;
    // labels === false: altlikta hic yer adi yok (Siyasi); null: adlar dosemeye gomulu
    const none = !!def && def.labels === false;
    labelsCb.checked = supported ? labelsOn() : !none;
    labelsNote.textContent = supported ? '' : none ? t(' (bu altlıkta yok)', ' (none on this basemap)') : t(' (bu altlıkta gömülü)', ' (built into this basemap)');
    labelsRow.classList.toggle('disabled', !supported);
    // altlik kendi yer adlarini gosteriyorsa yerlesim yeri katmani kapali kalir (cift etiket olmasin)
    const clash = basemapHasLabels();
    placesCb.disabled = clash;
    placesCb.checked = clash ? false : placesPrefs().enabled;
    placesNote.textContent = clash ? t(' (altlığın kendi etiketleri açıkken kapalı)', ' (off while the basemap shows its own labels)') : '';
    placesRow.classList.toggle('disabled', clash);
    popSel.disabled = clash || !placesPrefs().enabled;
    syncBorderNote();
  }
  labelsCb.addEventListener('change', () => { setLabelsPref(labelsCb.checked); syncLabelToggle(); });
  box.append(labelsRow);
  placesCb.addEventListener('change', () => { setPlacesPrefs({ enabled: placesCb.checked }); popSel.disabled = !placesCb.checked; });
  box.append(placesRow);
  syncLabelToggle();
  const POPS = [
    [0, t('Hepsi', 'All')], [10000, t('10 bin', '10k')], [50000, t('50 bin', '50k')], [100000, t('100 bin', '100k')],
    [250000, t('250 bin', '250k')], [500000, t('500 bin', '500k')], [1000000, t('1 milyon', '1 million')], [5000000, t('5 milyon', '5 million')],
  ];
  for (const [v, txt] of POPS) popSel.append(el('option', { value: String(v), selected: v === pp.minPop }, txt));
  if (!POPS.some(([v]) => v === pp.minPop)) popSel.append(el('option', { value: String(pp.minPop), selected: true }, String(pp.minPop)));
  popSel.addEventListener('change', () => setPlacesPrefs({ minPop: Number(popSel.value) }));
  box.append(el('label.field.inline', {}, el('span', {}, t('En düşük nüfus', 'Minimum population')), popSel));
  box.append(el('p.menu-note', {}, t('Başkentler (★) nüfustan bağımsız gösterilir. Bu ayarlar yalnız bu tarayıcıda geçerlidir.',
    'Capitals (★) are shown regardless of population. These settings apply to this browser only.')));

  if (isAdminNow) {
    box.append(el('div.menu-section', {}, t('Oturum (Kriz Masası)', 'Session (Crisis Staff)')));
    // SPEC-v17 6: gecici cevrimdisi durumda pasif (komiteyi yanlislikla cevrimdisina almasin); nedeni yazili
    const sd = sessionDefaultState(fallback.isActive());
    box.append(el('div.menu-actions', {},
      el('button.btn.sm', {
        type: 'button',
        disabled: sd.disabled,
        'aria-describedby': sd.disabled ? 'zm-bm-sd-hint' : undefined,
        title: sd.disabled ? sd.hint : t('Altlık, etiket ve yerleşim yeri ayarını tüm katılımcılar için varsayılan yapar',
          'Makes the basemap, label and settlement settings the default for all participants'),
        onclick: async () => {
          const s = settings();
          const r = await guard(op('session:update', {
            patch: { settings: { ...s, baseLayer: currentKey, labels: labelsOn() || !BASEMAPS[currentKey].labels, places: placesPrefs() } },
          }), t('Oturum varsayılanı kaydedildi', 'Session default saved'));
          if (r !== undefined) { lastSessionBase = currentKey; rebuild(); }
        },
      }, t('Oturum varsayılanı yap', 'Make session default')),
      el('button.btn.sm', {
        type: 'button',
        title: t('Haritanın şimdiki merkezini ve yakınlığını oturumun açılış görünümü yapar',
          'Makes the current map centre and zoom the session\'s opening view'),
        onclick: async () => {
          const c = mapRef.getCenter().wrap();
          const s = settings();
          await guard(op('session:update', {
            patch: { settings: { ...s, center: [Math.round(c.lat * 1e4) / 1e4, Math.round(c.lng * 1e4) / 1e4], zoom: mapRef.getZoom() } },
          }), t('Açılış görünümü kaydedildi', 'Opening view saved'));
        },
      }, t('Bu görünümü açılış yap', 'Use this view on open'))));
    if (sd.disabled) box.append(el('p#zm-bm-sd-hint.menu-note', {}, sd.hint));
  }
}

// ---------------------------------------------------------------- durum cubugu

// SPEC-v33 3.8: metin yalniz degisince yazilir (her yazim #text eklemesi ve :empty gecersizlestirmesi demek)
export function setStatusCoords(latlng, zoom) {
  const c = document.getElementById('status-coords');
  const z = document.getElementById('status-zoom');
  if (c && latlng) {
    const w = L.latLng(latlng).wrap();
    // olcege uygun ondalik (SPEC-v10 B-28): yakinlik verilmediyse haritanin kendi yakinligi
    const zz = Number.isFinite(zoom) ? zoom : (mapRef ? mapRef.getZoom() : NaN);
    const text = fmtLatLng(w.lat, w.lng, coordDigits(zz));
    if (c.textContent !== text) c.textContent = text;
  }
  if (z && Number.isFinite(zoom)) {
    const text = `Z ${Math.round(zoom * 10) / 10}`;
    if (z.textContent !== text) z.textContent = text;
  }
}

// Alttaki koordinat: fare haritadayken farenin yeri, degilse haritanin merkezi (v49 P-6). Dokunmatik ekranda (hover: false) hep merkez:
// dokunmanin urettigi fare hareketinin ardindan "fare cikti" gelmez. soon: kare basina bir (rafThrottle)
export function coordsFollow(map, { hover = true, show = setStatusCoords, soon = rafThrottle } = {}) {
  let at = null; // farenin haritadaki piksel yeri
  const write = () => show(at ? map.containerPointToLatLng(at) : map.getCenter(), map.getZoom());
  if (hover) {
    const move = soon((latlng) => show(latlng, map.getZoom()));
    map.on('mousemove', (e) => { at = e.containerPoint; move(e.latlng); });
    map.on('mouseout', () => { at = null; });
  }
  map.on('moveend', write);
  map.on('zoomend', write);
  write();
}

// ---------------------------------------------------------------- acilis

// Isaretler 2B donusumle konumlanir (SPEC-v11 G-4). Leaflet her isareti translate3d ile yerlestirir; tarayici her
// birine ayri bilesik katman acar ve binlerce katmanin agacini her karede yeniden kurar (1.000 ikonda her degisiklik
// yarim saniye, 2.000 ikonda bir saniye; olcum docs/denetim/analiz-2026-11-14/uygulama-kabuk.md). translate(x, y) ayni
// noktaya ayni pikselle koyar ama katman acmaz: isaretler bolmenin katmanina boyanir. Yakinlastirma canlandirmasi
// (CSS gecisi) ve surukleme ayni calisir; Leaflet'in _setPos govdesinin geri kalani birebir korunur.
// Doner: uygulandi mi (3B donusumu olmayan tarayicida Leaflet zaten left/top kullanir, dokunulmaz).
export function flatMarkerPositions(Lref) {
  const proto = Lref && Lref.Marker && Lref.Marker.prototype;
  if (!proto || !Lref.Browser || !Lref.Browser.any3d) return false;
  if (proto._zmFlatPos) return true;
  const place = (node, pos) => {
    node._leaflet_pos = pos; // L.DomUtil.getPosition bunu okur (surukleme)
    node.style.transform = `translate(${pos.x}px,${pos.y}px)`;
  };
  proto._setPos = function setPosFlat(pos) {
    if (this._icon) place(this._icon, pos);
    if (this._shadow) place(this._shadow, pos);
    this._zIndex = pos.y + this.options.zIndexOffset;
    this._resetZIndex();
  };
  proto._zmFlatPos = true;
  return true;
}

// chooseInitialView'a giden argumanlar (inceleme R4-3 M45: initMap'in verdigi isAdmin, eski anahtar ve acilis Node
// testinde sinanir). read: yerel depo okuyucu (varsayilan lsGet).
export function initialViewArgs({ sessionId, me = null, settings: s = {}, narrow = false, read = (k, d) => lsGet(k, d) } = {}) {
  const lsGet = read; // eslint-disable-line no-shadow
  const key = viewStorageKey(sessionId, me && me.id);
  const adminMe = !!(me && me.role === 'admin');
  return {
    saved: key ? lsGet(key, null) : null,
    legacy: adminMe ? lsGet(legacyViewKey(sessionId), null) : null,
    homeView: me && me.homeView,
    settings: s,
    isAdmin: adminMe,
    narrow,
    fallback: { lat: DEFAULT_CENTER[0], lng: DEFAULT_CENTER[1], zoom: DEFAULT_ZOOM },
  };
}

export function initMap(ctx) {
  flatMarkerPositions(window.L);
  ctxRef = ctx;
  const s = settings();
  const sessionId = store.raw.session && store.raw.session.id;
  // SPEC-v15 5: ilk gorunum. Son gezilen yer profil basina saklanir; tarafin acilis gorunumu atanmis ve kayittaki
  // imza farkliysa bir kez oraya gidilir. Eski oturum anahtari yalniz Kriz Masasinda yedek olarak okunur (K-14).
  const me = store.raw.me || null;
  viewKey = viewStorageKey(sessionId, me && me.id);
  const first = chooseInitialView({ ...initialViewArgs({ sessionId, me, settings: s, narrow: isNarrowMap() }) });
  appliedHomeSig = first.hv;
  const center = [first.lat, first.lng];
  const zoom = first.zoom;

  const map = L.map('map', {
    zoomControl: false,
    minZoom: 2,
    maxZoom: MAX_ZOOM,
    worldCopyJump: true,
    zoomSnap: 0.5,
    zoomDelta: 0.5,
    wheelPxPerZoomLevel: 90,
    attributionControl: true,
    boxZoom: true,
  });
  mapRef = map;
  // SPEC-v30 duzeltme 2: surukleme 180'i gecince (worldCopyJump atlamasi) cizim katmanlari o an yeni kopyaya gecer
  installWorldJump(map);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
  installCollapsibleAttribution(map);

  for (const [name, z] of Object.entries(PANES)) {
    const pane = map.createPane(name);
    pane.style.zIndex = String(z);
    if (NON_INTERACTIVE_PANES.has(name)) pane.style.pointerEvents = 'none';
  }
  padPaneRenderers(map, L); // SPEC-v33 3.7: oge yollari 0,5 payli SVG'de (ilk yoldan once)

  map.setView(center, zoom);
  openAuto = first.source === 'default';
  if (openAuto) {
    fitContent();
    map.on('movestart zoomstart', () => { if (!fitting) openAuto = false; });
  }
  // SPEC-v28 7: yalniz simgeli dugmede ipucu ve erisilebilir ad: ad + kisayol (Leaflet ikisini de bu metinden yazar)
  L.control.zoom({ position: 'bottomright', zoomInTitle: t('Yakınlaştır (+)', 'Zoom in (+)'), zoomOutTitle: t('Uzaklaştır (-)', 'Zoom out (-)') }).addTo(map);
  // SPEC-v33 3.8: olcek karede en cok bir kez ve yalniz degisince yazilir (map-calm.js)
  const CalmScale = calmScaleClass(L);
  new CalmScale({ metric: true, imperial: false, position: 'bottomleft', maxWidth: 140 }).addTo(map);

  placesLayer = L.layerGroup().addTo(map);

  ensurePoliticalFilters();
  setBasemap(chooseInitialBasemap(), { persist: false, quiet: true });
  lastSessionBase = s.baseLayer || null;

  // durum cubugu
  coordsFollow(map, { hover: typeof window.matchMedia !== 'function' || window.matchMedia('(hover: hover)').matches });
  // v49 D-8: klavyeyle gelinen harita adini soyler (cercevesi map.css #map:focus-visible)
  const box = map.getContainer();
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', t('Harita. Oklar gezdirir, + ve - yakınlaştırır', 'Map. Arrow keys pan, + and - zoom'));

  // gorunumu hatirla + yerlesim yerlerini tazele
  map.on('moveend', () => { updatePlacesSoon(); saveView(); });
  map.on('resize', updatePlacesSoon);
  // baskent kurali countries.js'te: yildiz durumu degisince (birlesme, toprak aktarma, baskent secimi, savas sisi)
  // SPEC-v33 3.7: pay karari ad olcegine bagli; etiket boyu ya da sunum olcegi degisince yeniden
  for (const ev of ['labelScale', 'presentScale', 'presenting']) store.on(ev, updatePlacesSoon);
  store.on('capitalsChanged', (snap) => {
    capitalState = snap && snap.rows ? snap : null;
    updatePlacesSoon();
  });
  updatePlacesSoon();

  // panel acilip kapaninca harita boyutu degisir
  const mapEl = document.getElementById('map');
  if (window.ResizeObserver && mapEl) {
    let raf = 0;
    new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => map.invalidateSize({ pan: false }));
    }).observe(mapEl);
  }

  // oturum ayari baska bir admin tarafindan degisirse (yerel tercih yoksa) uygula
  store.on('change', (d) => {
    if (!d || !(d.full || d.session) || d.meta) return; // kayit saati yamasi ayari degistirmez
    const st = settings();
    if (st.baseLayer && st.baseLayer !== lastSessionBase) {
      lastSessionBase = st.baseLayer;
      const want = sessionChoice() || themeBasemap();
      if (!lsGet(LS_BASEMAP, null) && want !== currentKey) setBasemap(want, { persist: false, quiet: true });
    }
    applyLabels();
    updatePlacesSoon();
  });

  window.addEventListener('nomos:theme', onThemeChange);

  return map;
}

export function getMap() {
  return mapRef;
}

// v49 P-8: kayitli yer, acilis gorunumu ve oturum ayari yoksa harita izleyicinin gordugu ogeleri icine alarak acilir; sinirlar inince
// homeview.js ulkeleri de katar. Kullanici haritaya dokunana kadar (openAuto) yer kaydedilmez: sonraki acilis yine icerige gider.
// Yalniz suzulmus gorunum (store.view) okunur: delegede ve sunumda gorunmeyen ogenin yeri ele verilmez.
let openAuto = false;
let fitting = false;
export const openingOnContent = () => openAuto;
export function fitContent(more = [], { fly = false } = {}) {
  const b = mapRef && tightBox([...store.view().items.map((it) => it.geometry), ...more]);
  if (!b) return false;
  const to = [[[b[1], b[0]], [b[3], b[2]]], { padding: [40, 40], maxZoom: 7 }];
  if (fly && !prefersReducedMotion()) { mapRef.flyToBounds(to[0], { ...to[1], duration: 0.8 }); return true; }
  fitting = true;
  try { mapRef.fitBounds(to[0], { ...to[1], animate: false }); } finally { fitting = false; }
  return true;
}

// SPEC-v15 5: son gezilen yeri yaz. Kayit { c, z, hv }: hv haritanin uyguladigi acilis gorunumunun imzasi. Oturum
// sirasinda acilis degisirse eski imza yazilmaya devam eder; delege yenileyince bir kez yeni acilisa gider.
function saveView() {
  if (!viewKey || !mapRef || openAuto) return;
  const rec = savedViewRecord(viewFromMap(mapRef), appliedHomeSig);
  if (rec) lsSet(viewKey, rec);
}

// Harita kabi dar mi (acilis gorunumu ve "Benim bolgem" bir basamak uzak)
export function isNarrowMap() {
  const box = document.getElementById('map');
  const w = box ? box.clientWidth : 0;
  return w > 0 && w < NARROW_MAP_PX;
}

// "Benim bolgem" basildi (public/js/homeview.js): delege acilis gorunumune gitti; kayit bu imzayla yazilir ve
// yenileyince yeniden acilisa atlanmaz
export function markHomeApplied(sig) {
  appliedHomeSig = typeof sig === 'string' ? sig : '';
  saveView();
}
// Testler icin: haritanin o an uyguladigi acilis imzasi (kayda yazilan hv)
export function appliedHomeSignature() {
  return appliedHomeSig;
}

export function getCtx() {
  return ctxRef;
}

// Bir GeoJSON geometrisine (ya da geometri listesine) uc
export function flyToGeometry(geoms, { maxZoom = 9 } = {}) {
  if (!mapRef) return false;
  const list = (Array.isArray(geoms) ? geoms : [geoms]).filter(Boolean);
  if (!list.length) return false;
  try {
    const gj = L.geoJSON({ type: 'FeatureCollection', features: list.map((g) => ({ type: 'Feature', properties: {}, geometry: g })) });
    const b = gj.getBounds();
    if (!b.isValid()) return false;
    if (b.getNorthEast().equals(b.getSouthWest())) mapRef.flyTo(b.getCenter(), Math.max(mapRef.getZoom(), Math.min(maxZoom, 8)), { duration: 0.6 });
    else mapRef.flyToBounds(b, { maxZoom, padding: [40, 40], duration: 0.6 });
    return true;
  } catch { return false; }
}
