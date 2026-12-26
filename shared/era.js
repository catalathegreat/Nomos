export function isEra(v) {
  return v === 'modern' || v === 'ancient';
}

export function normalizeEra(v) {
  return isEra(v) ? v : null;
}

export function eraOf(settings) {
  return normalizeEra(settings && typeof settings === 'object' ? settings.era : null) === 'ancient' ? 'ancient' : 'modern';
}

export const ANCIENT_START_ISO = '2201-01-01';

export function storedYearToBcYear(y) {
  const n = Number(y);
  if (!Number.isInteger(n) || n < 1 || n > 2400) return null;
  return 2401 - n;
}

export function bcYearToStoredYear(y) {
  const n = Number(y);
  if (!Number.isInteger(n) || n < 1 || n > 2400) return null;
  return 2401 - n;
}

function parseIso(iso) {
  if (typeof iso !== 'string') return null;
  const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(iso);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1 || y > 9999 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(0);
  dt.setUTCHours(0, 0, 0, 0);
  dt.setUTCFullYear(y, mo - 1, d);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return { y, mo, d, iso: `${m[1]}-${m[2]}-${m[3]}` };
}

function pad4(v) {
  return String(v).padStart(4, '0');
}

export function parseBcIso(text, lang = 'tr') {
  if (typeof text !== 'string') return null;
  const re = lang === 'en'
    ? /^([0-9]{2})\/([0-9]{2})\/([0-9]{1,4}) BC$/
    : /^([0-9]{2})\/([0-9]{2})\/MÖ ([0-9]{1,4})$/;
  const m = re.exec(text.trim());
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const bc = Number(m[3]);
  const y = bcYearToStoredYear(bc);
  if (!y) return null;
  const iso = `${pad4(y)}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return parseIso(iso) ? iso : null;
}

export function formatBcIso(iso, lang = 'tr') {
  const parsed = parseIso(iso);
  if (!parsed) return '';
  const bc = storedYearToBcYear(parsed.y);
  if (bc === null) return '';
  const day = String(parsed.d).padStart(2, '0');
  const month = String(parsed.mo).padStart(2, '0');
  return lang === 'en'
    ? `${day}/${month}/${bc} BC`
    : `${day}/${month}/MÖ ${bc}`;
}

export function formatStoredGameDate(iso, opts = {}) {
  const parsed = parseIso(iso);
  if (!parsed) return '';
  const era = opts.settings ? eraOf(opts.settings) : eraOf({ era: opts.era });
  if (era === 'ancient') return formatBcIso(parsed.iso, opts.lang === 'en' ? 'en' : 'tr');
  return `${String(parsed.d).padStart(2, '0')}/${String(parsed.mo).padStart(2, '0')}/${parsed.iso.slice(0, 4)}`;
}

export function addStoredGameDays(iso, days) {
  const parsed = parseIso(iso);
  if (!parsed) return null;
  const raw = Math.trunc(Number(days) || 0);
  if (raw < 0) return '';
  const n = raw;
  const dt = new Date(0);
  dt.setUTCHours(0, 0, 0, 0);
  dt.setUTCFullYear(parsed.y, parsed.mo - 1, parsed.d);
  dt.setUTCDate(dt.getUTCDate() + n);
  const y = dt.getUTCFullYear();
  if (y < 1 || y > 2400) return '';
  return `${pad4(y)}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}
