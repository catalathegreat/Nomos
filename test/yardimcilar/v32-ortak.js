// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v32 testlerinin ortak yardimcisi (test dosyasi
// degil): karargahsiz ikon orneklerinin listesi ve HTML ozetleri. Ozetler v31 (master 137dce8) ciktisindan sabitlendi; bu
// surumde karargahsiz ikonun HTML'i bayt bayt ayni kalmali (SPEC-v32 3.4, kabul 4).
import crypto from 'node:crypto';
import { ROOT } from './v25-komutanlik-ortak.js';

export { ROOT };
export const I = await import('../../public/js/icons.js');
export const L = await import('../../shared/i18n.js');
export const S = await import('../../shared/schema.js');

export const KEYS = ['zm:carrier', 'zm:infantry', 'zm:hq', 'mm:1899', 'mm:1739', 'mm:1498', 'mm:1500', 'mm:1502', 'mmo:1'];
export const SIZES = [12, 16, 22, 24, 26, 30, 34, 36, 40, 44, 64, 96];
export const ECH = ['none', 'team', 'battalion', 'regiment', 'corps', 'army'];
export const STATUS = ['active', 'damaged', 'unverified', 'destroyed', 'disorganized', 'planned'];
export const COLORS = [
  { color: '#2563eb' },
  { color: '#dc2626', color2: '#facc15', pattern: 'split' },
  { color: '#16a34a', color2: '#0f172a', pattern: 'ring', fg: '#111827', border: '#f8fafc' },
];

// Her (dil, anahtar) icin bir grup: butun sekil x boyut x seviye x durum x renk ornekleri sirayla birlestirilip ozetlenir
export function groups() {
  const out = {};
  for (const lang of ['tr', 'en']) {
    L.setLang(lang, { reload: false });
    for (const key of KEYS) {
      const parts = [];
      for (const shape of S.ICON_SHAPES) for (const size of SIZES) for (const echelon of ECH) for (const status of STATUS) for (const c of COLORS) {
        for (const hq of [undefined, false]) {
          const spec = { key, shape, size, echelon, ...c };
          if (hq !== undefined) spec.headquarters = hq;
          const r = I.renderIcon(spec, { status });
          parts.push(`${r.w},${r.h},${r.ax},${r.ay}|${r.html}`);
        }
      }
      out[`${lang} ${key}`] = crypto.createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 24);
    }
  }
  L.setLang('tr', { reload: false });
  return out;
}
