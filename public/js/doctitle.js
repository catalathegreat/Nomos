// Sekme basligi (SPEC-v14 4.2): "(2) Komite adi · Zorby Map". Kurgusal Model BM kriz haritasi; zararsiz arayuz kodu.
// document.title'a yalniz bu dosya yazar. Sayinin tek kaynagi sol sekme rozetidir: Gelismeler paneli paintBadge
// sonunda store.emit('unreadCount', n) yayar, burada dinlenir; baslik ayri hesap yapmaz. Sunum kipinde sayi yok
// (projeksiyonda sekme gorunurse "okunmamis" salona anlam tasimaz). Giris ekraninda yalniz "Zorby Map".
import { APP_NAME } from '/shared/schema.js';
import { store } from './store.js';

// rozetle ayni sinir: 99'dan sonra "99+"
export const TITLE_COUNT_MAX = 99;

export function titleText({ name = '', count = 0, presenting = false, inApp = false } = {}) {
  if (!inApp) return APP_NAME;
  const label = String(name || '').trim();
  const base = label ? `${label} · ${APP_NAME}` : APP_NAME;
  const n = typeof count === 'number' && Number.isFinite(count) ? Math.floor(count) : 0;
  if (presenting || n <= 0) return base;
  return `(${n > TITLE_COUNT_MAX ? `${TITLE_COUNT_MAX}+` : n}) ${base}`;
}

const state = { name: '', count: 0, presenting: false, inApp: false };

function write() {
  if (typeof document === 'undefined') return;
  const next = titleText(state);
  if (document.title !== next) document.title = next;
}

// Parca parca cagrilar birlesir: setDocTitle({ count }) adi korur, setDocTitle({ name }) sayiyi korur
export function setDocTitle(parts = {}) {
  for (const k of Object.keys(state)) if (parts[k] !== undefined) state[k] = parts[k];
  write();
}

store.on('unreadCount', (n) => setDocTitle({ count: Number(n) || 0 }));
store.on('presenting', (on) => setDocTitle({ presenting: !!on }));
