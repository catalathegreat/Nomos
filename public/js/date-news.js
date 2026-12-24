// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz arayuz kodu). Tarih ilerleyince "Bültene yaz" (docs/SPEC-v44.md 3.2, D-24): ayin
// haberlerinden iki dilli taslak bulten kutusuna konur; masa duzenler, kimin gorecegini secer ve kendi gonderir. Yalniz Kriz Masasi.
// Once ve sonra masanin elindeki durumdur, metin ise herkese acik gozden kurulur (shared/gov-news.js). Gun gun ilerleyen masada taslak bir
// aya kadar birikir: pencere, son adim baslangicindan en az bir ay sonra basladiysa yenilenir.
import { store } from './store.js';
import { baseNamesOf, closeGovDialog } from './gov-names.js';
import { shiftGameDate } from './gamedate.js';
import { loadFxLib } from './fx-text.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// Varliklar yerinde degismez (store.applyPatch yenisini koyar): sig kopya o anin durumudur
const KEYS = ['items', 'layers', 'profiles', 'groups', 'factions'];
const copyOf = (raw) => ({ ...raw, ...Object.fromEntries(KEYS.map((k) => [k, [...(raw[k] || [])]])), countries: { ...raw.countries }, govs: { ...raw.govs },
  settings: raw.session && isObj(raw.session.settings) ? raw.session.settings : {} });
const dateOf = (s) => (s && typeof s.settings.gameDate === 'string' ? s.settings.gameDate : '');

let now = null; // son islenen durum
let span = null; // { from: durum, to: tarih }

// eco-notify.js her toplamadan sonra verir (raw: store.raw; yalniz masada)
export function keepState(raw) {
  const was = now;
  now = raw && isObj(raw.govs) && Object.keys(raw.govs).length ? copyOf(raw) : null;
  const [a, b] = [dateOf(was), dateOf(now)];
  const before = draftReady();
  if (!b || (span && b < span.to)) span = null;
  if (a && b > a) span = span && a < shiftGameDate(dateOf(span.from), { months: 1 }) ? { ...span, to: b } : { from: was, to: b };
  if (draftReady() !== before) store.emit('dateNews');
}
// Taslak yazilabilir mi: son ilerlemenin gunu ya da ''
export const draftReady = () => (span ? span.to : '');

export async function writeDateNews() {
  if (!span || !now) return '';
  const { from } = span;
  const to = now;
  const [N] = await Promise.all([import('/shared/gov-news.js'), loadFxLib()]);
  const nameOf = (id) => N.publicName(to, id, (code) => { const n = baseNamesOf(code); return n ? { tr: n.nameTr || n.name, en: n.name || n.nameTr } : null; });
  const text = N.dateNewsText(N.newsLines(N.newsCards(from), N.newsCards(to), nameOf), dateOf(from), dateOf(to));
  closeGovDialog();
  store.emit('bulletin:compose', text);
  return text;
}
