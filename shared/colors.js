// Renk cozumleme ve taban renkler. Renk anlam tasimaz (dost/dusman yok): docs/SPEC-v2.md B.
import { normalizeHex, PATTERNS } from './schema.js';

export { PATTERNS };

function hexToRgb(hex) {
  const h = normalizeHex(hex, '#000000').slice(1);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgbToHex([r, g, b]) {
  const c = (v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

// WCAG goreli parlaklik
export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Zemin rengine gore okunur piktogram/metin rengi
export function contrastText(hex) {
  return luminance(hex) > 0.4 ? '#0b1120' : '#ffffff';
}

export function darken(hex, f = 0.35) {
  return rgbToHex(hexToRgb(hex).map((v) => v * (1 - f)));
}

export function mix(a, b, f = 0.5) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex(x.map((v, i) => v * (1 - f) + y[i] * f));
}

// spec: ColorSpec (ikon ya da stil). palette: state.palette dizisi.
// Donen: { color, color2, pattern, fg, border, entry } hepsi dolu (#rrggbb ya da '' yalniz color2 icin)
export function resolveColors(spec = {}, palette = []) {
  const entry = spec.paletteId ? palette.find((p) => p.id === spec.paletteId) || null : null;
  const color = normalizeHex(entry ? entry.color : spec.color, '#64748b');
  const color2 = normalizeHex(entry ? entry.color2 : spec.color2, '');
  const pattern = (entry ? entry.pattern : spec.pattern) || 'solid';
  const fg = normalizeHex(entry && entry.fg ? entry.fg : spec.fg, '') || contrastText(color);
  const border = normalizeHex(spec.border, '') || darken(color, 0.45);
  return { color, color2, pattern: color2 ? pattern : 'solid', fg, border, entry };
}

// Taban renk izgarasi: 12 ton x 4 acıklık + notr tonlar. Adlar iki dilli.
const HUES = [
  ['Kırmızı', 'Red', ['#fca5a5', '#ef4444', '#b91c1c', '#7f1d1d']],
  ['Turuncu', 'Orange', ['#fdba74', '#f97316', '#c2410c', '#7c2d12']],
  ['Kehribar', 'Amber', ['#fcd34d', '#f59e0b', '#b45309', '#78350f']],
  ['Sarı', 'Yellow', ['#fef08a', '#facc15', '#a16207', '#713f12']],
  ['Fıstık yeşili', 'Lime', ['#bef264', '#84cc16', '#4d7c0f', '#365314']],
  ['Yeşil', 'Green', ['#86efac', '#22c55e', '#15803d', '#14532d']],
  ['Turkuaz', 'Teal', ['#5eead4', '#14b8a6', '#0f766e', '#134e4a']],
  ['Camgöbeği', 'Cyan', ['#67e8f9', '#06b6d4', '#0e7490', '#164e63']],
  ['Mavi', 'Blue', ['#93c5fd', '#3b82f6', '#1d4ed8', '#1e3a8a']],
  ['Çivit', 'Indigo', ['#a5b4fc', '#6366f1', '#4338ca', '#312e81']],
  ['Mor', 'Purple', ['#d8b4fe', '#a855f7', '#7e22ce', '#581c87']],
  ['Pembe', 'Pink', ['#f9a8d4', '#ec4899', '#be185d', '#831843']],
];
const SHADES = [['açık', 'light'], ['', ''], ['koyu', 'dark'], ['çok koyu', 'deep']];

export const BASE_SWATCHES = [
  ...HUES.flatMap(([tr, en, hexes]) => hexes.map((hex, i) => ({
    hex,
    label: SHADES[i][0] ? `${tr} (${SHADES[i][0]})` : tr,
    labelEn: SHADES[i][1] ? `${en} (${SHADES[i][1]})` : en,
  }))),
  { hex: '#ffffff', label: 'Beyaz', labelEn: 'White' },
  { hex: '#cbd5e1', label: 'Açık gri', labelEn: 'Light grey' },
  { hex: '#64748b', label: 'Gri', labelEn: 'Grey' },
  { hex: '#334155', label: 'Koyu gri', labelEn: 'Dark grey' },
  { hex: '#000000', label: 'Siyah', labelEn: 'Black' },
  { hex: '#a16207', label: 'Haki', labelEn: 'Khaki' },
  { hex: '#57534e', label: 'Toprak', labelEn: 'Earth' },
  { hex: '#065f46', label: 'Zeytin yeşili', labelEn: 'Olive green' },
];

// Desen onizlemesi icin kucuk SVG (24x24). Ikon ve renk secici kullanir.
export function swatchSVG({ color, color2, pattern, border }, size = 22) {
  const c2 = color2 || color;
  const b = border || darken(color, 0.45);
  const id = 'p' + Math.random().toString(36).slice(2, 8);
  let fill = color;
  let defs = '';
  let overlay = '';
  switch (color2 ? pattern : 'solid') {
    case 'split': overlay = `<path d="M24 0 L24 24 L0 24 Z" fill="${c2}"/>`; break;
    case 'stripe': overlay = `<rect x="0" y="8.5" width="24" height="7" fill="${c2}"/>`; break;
    case 'ring': overlay = `<circle cx="12" cy="12" r="10" fill="none" stroke="${c2}" stroke-width="3"/>`; break;
    case 'hatch':
      defs = `<pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${color}"/><rect width="2.2" height="6" fill="${c2}"/></pattern>`;
      fill = `url(#${id})`; break;
    case 'cross':
      defs = `<pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${color}"/><rect width="1.6" height="6" fill="${c2}"/><rect width="6" height="1.6" fill="${c2}"/></pattern>`;
      fill = `url(#${id})`; break;
    case 'dots':
      defs = `<pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="${color}"/><circle cx="3" cy="3" r="1.4" fill="${c2}"/></pattern>`;
      fill = `url(#${id})`; break;
    default: break;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24"><defs>${defs}</defs><clipPath id="${id}c"><rect x="1" y="1" width="22" height="22" rx="4"/></clipPath><g clip-path="url(#${id}c)"><rect width="24" height="24" fill="${fill}"/>${overlay}</g><rect x="1" y="1" width="22" height="22" rx="4" fill="none" stroke="${b}" stroke-width="1.5"/></svg>`;
}
