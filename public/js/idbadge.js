// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v24: kucuk kimlik rozeti (renk + iki harf).
// Renk kullanicinin verisidir ve anlam tasimaz; harfler yalniz verilen addan turer, baska kayda bakmaz. Kriz Masasi
// rozeti notrdur (sections.css .party-badge.is-desk), harfleri KM / CS. Komite icinde benzersiz harf secimi Taraflar
// kartlarinin isidir; burada yalniz tek adin kisaltmasi var. Yazi rozetin yaninda her zaman tam adla durur.
import { el } from './ui.js';
import { luminance } from '/shared/colors.js';
import { normalizeHex } from '/shared/schema.js';
import { t } from '/shared/i18n.js';

// "Kuzey Cumhuriyeti" -> KC, "İsrail" -> İS, "" -> "?"; buyuk harf etkin dile gore (Turkcede i -> İ)
export function badgeLetters(name, lang = t('tr', 'en')) {
  const words = String(name || '').match(/[\p{L}\p{N}]+/gu) || [];
  if (!words.length) return '?';
  const raw = words.length > 1 ? [...words[0]][0] + [...words[1]][0] : [...words[0]].slice(0, 2).join('');
  return raw.toLocaleUpperCase(lang);
}

// Dolu kimlik zemininde yazi: koyu murekkep ile beyazdan karsitligi buyuk olan; ikisi de 4,5'in altinda kalan dar orta
// tonda tam siyah (o aralikta en az 4,6)
export function onIdColor(hex) {
  const l = luminance(normalizeHex(hex, '#64748b'));
  const ink = (l + 0.05) / (luminance('#0f172a') + 0.05);
  const white = 1.05 / (l + 0.05);
  if (Math.max(ink, white) < 4.5) return '#000000';
  return ink > white ? '#0f172a' : '#ffffff';
}

// --id ve --on-id ozellikleri (ui.el style nesnesi ozel degisken yazmaz)
export function setIdColor(node, hex) {
  const color = normalizeHex(hex, '#64748b');
  if (node && node.style && typeof node.style.setProperty === 'function') {
    node.style.setProperty('--id', color);
    node.style.setProperty('--on-id', onIdColor(color));
  }
  return node;
}

export function partyBadge(name, color, cls = '') {
  return setIdColor(el(`span.party-badge${cls ? '.' + cls : ''}`, { 'aria-hidden': 'true' }, badgeLetters(name)), color);
}

// Taraf kartinin rozeti: harf komitede benzersizdir (shared/party.js partyMarks), kartta hazir gelir
export function cardBadge(card, cls = '') {
  return setIdColor(el(`span.party-badge${cls ? '.' + cls : ''}`, { 'aria-hidden': 'true' }, card.mark || badgeLetters(card.name)), card.color);
}

export function deskBadge(cls = '') {
  return el(`span.party-badge.is-desk${cls ? '.' + cls : ''}`, { 'aria-hidden': 'true' }, t('KM', 'CS'));
}
