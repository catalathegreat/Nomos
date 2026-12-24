// Zorby Map: kurgusal Model BM kriz haritasi. Kabugun ortak yardimcilari (v19 ile public/js/main.js'ten tasindi):
// el/$, localStorage, logo, rol etiketleri, saat bicimi, tema ve dil anahtari. Kardes modul ice almaz. Zararsiz kod.
import { store } from './store.js';
import { api, op } from './api.js';
import * as ui from './ui.js';
import { svgIcon } from './map.js';
import { ROLE_LABELS } from '/shared/schema.js';
import { t, label, getLang, setLang } from '/shared/i18n.js';

export const { el, clear, toast, guard } = ui;
export const $ = (sel) => document.querySelector(sel);

// Uyari ucgeni (map.js simge setinde yok): kayit durumunda dosya boyutu uyarisi (plan 14)
export const WARN_SVG = '<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M10 3L18 17H2z"/><path d="M10 8v4.5M10 14.8v.2"/></svg>';
const LOGO_SVG = '<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" stroke-width="1.4" opacity=".45"/><circle cx="16" cy="16" r="7.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M16 1v7M16 24v7M1 16h7M24 16h7" stroke="currentColor" stroke-width="1.4"/><path d="M16 16L26.5 8.5" style="stroke:var(--accent)" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="16" r="2.2" style="fill:var(--accent)"/><circle cx="22.5" cy="20.5" r="1.3" style="fill:var(--amber)"/></svg>';

const LS_THEME = 'zorby.theme';
export const LS_RECENT = 'zorby.recent';
export const LS_LEFT_TAB = 'zorby.leftTab';
export const LS_START = 'zorby.startCard.';
export const MAX_RECENT = 8;

export const ctx = { map: null, store, op, api, ui };

export const isNarrow = () => window.innerWidth > 0 && window.matchMedia('(max-width: 720px)').matches;
// cok dar ust bar (telefon): tema ve dil hesap menusune tasinir, oturum adi okunur kalir (M Y3)
export const isTiny = () => window.innerWidth > 0 && window.matchMedia('(max-width: 560px)').matches;

export function lsGet(key, fallback) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch { return fallback; }
}
export function lsSet(key, value) {
  try {
    if (value === null || value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* gizli pencere */ }
}

export function logo(cls = '') {
  return el(`span.logo${cls ? '.' + cls : ''}`, { html: LOGO_SVG });
}

export function roleLabel(role) {
  return label(ROLE_LABELS[role]) || role;
}

export function roleBadgeText(role) {
  if (role === 'admin') return t('KRİZ MASASI', 'CRISIS STAFF');
  if (role === 'observer') return t('GÖZLEMCİ', 'OBSERVER');
  return t('DELEGE', 'DELEGATE');
}

export function timeHM(ts) {
  const d = new Date(ts);
  return d.toLocaleTimeString(t('tr-TR', 'en-GB'), { hour: '2-digit', minute: '2-digit' });
}

export function dateShort(ts) {
  const d = new Date(ts);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return t('bugün {time}', 'today {time}', { time: timeHM(ts) });
  return d.toLocaleString(t('tr-TR', 'en-GB'), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// ================================================================ tema (docs/SPEC-v3.md 3.1)

export function getTheme() {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

export function applyTheme(theme, { persist = true } = {}) {
  const next = theme === 'light' ? 'light' : 'dark';
  // gecis sirasinda bir kare boyunca gecis animasyonu yok: ara karede eski temada kalan oge olmasin (T25)
  const root = document.documentElement;
  root.classList.add('theme-switching');
  const done = () => root.classList.remove('theme-switching');
  // iki kare sonra; arka plan sekmesinde rAF durursa zamanlayici kaldirir
  requestAnimationFrame(() => requestAnimationFrame(done));
  setTimeout(done, 80);
  document.documentElement.setAttribute('data-theme', next);
  if (persist) lsSet(LS_THEME, next);
  const detail = { theme: next };
  document.documentElement.dispatchEvent(new CustomEvent('themechange', { detail }));
  window.dispatchEvent(new CustomEvent('zorby:theme', { detail }));
  document.querySelectorAll('.theme-btn').forEach(paintThemeButton);
}

function paintThemeButton(btn) {
  const dark = getTheme() === 'dark';
  const tip = dark ? t('Açık temaya geç', 'Switch to the light theme') : t('Koyu temaya geç', 'Switch to the dark theme');
  clear(btn);
  btn.append(svgIcon(dark ? 'sun' : 'moon'));
  btn.title = tip;
  btn.setAttribute('aria-label', tip);
}

export function themeButton() {
  const btn = el('button.icon-btn.tb-icon.theme-btn', {
    type: 'button', onclick: () => applyTheme(getTheme() === 'dark' ? 'light' : 'dark'),
  });
  paintThemeButton(btn);
  return btn;
}

// Kullanici tema secmediyse isletim sisteminin degisikligini izle
export function watchSystemTheme() {
  if (!window.matchMedia) return;
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  const onChange = (e) => {
    const saved = lsGet(LS_THEME, null);
    if (saved === 'light' || saved === 'dark') return;
    applyTheme(e.matches ? 'light' : 'dark', { persist: false });
  };
  if (mq.addEventListener) mq.addEventListener('change', onChange);
}

// ---------------------------------------------------------------- dil anahtari

// Dil degisimi sayfayi yeniler: once bekleyen yazimlar (inspector) gonderilir, en cok 3 sn beklenir (genel denetim D1)
export async function changeLang(lang) {
  try { await ui.runBeforeReload(); } catch (e) { console.error('[main] yenileme oncesi', e); }
  // baglanti yokken gonderilemeyen yazim yenilemede kaybolurdu (gece 9 Kas Y1)
  if (store.pendingWrites.unsent > 0) {
    toast(t('Gönderilmemiş değişiklikler var. Bağlantı gelip gönderildikten sonra dili değiştirin.',
      'There are unsent changes. Change the language after the connection is back and they are sent.'), 'warn', 7000);
    return;
  }
  setLang(lang);
}

export function langSwitch(extraClass = '') {
  const cur = getLang();
  const opt = (lang, text, title) => el(`button.lang-opt${cur === lang ? '.on' : ''}`, {
    type: 'button', lang, title, 'aria-pressed': cur === lang ? 'true' : 'false',
    onclick: () => { if (getLang() !== lang) changeLang(lang); },
  }, text);
  return el(`div.lang-switch${extraClass ? '.' + extraClass : ''}`, { role: 'group', 'aria-label': t('Arayüz dili', 'Interface language') },
    opt('tr', 'TR', 'Türkçe'), opt('en', 'EN', 'English'));
}
