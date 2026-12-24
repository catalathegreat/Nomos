// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Toprak haberleri (docs/SPEC-v46.md 2): il isgal edilince ya da isgal bitince
// masaya ve iki ulkenin delegasyonuna, il el degistirince haritayi goren delegelere tek bildirim. Eskiden delege yalniz "aylik neti -113 Mn → -669 Mn"
// okuyor, nedenini bilmiyordu. eco-notify.js (delege) ve held-watch.js (masa) bir fark bulunca iner; izleyicinin gordugunden okur, hicbir sey yazmaz.
import { toast } from './ui.js';
import { t } from '/shared/i18n.js';
import { provinceCountry } from '/shared/admin1.js';
import { ensureAdmin1, provinceOwner } from './countries-core.js';
import { getCountryName } from './countries-draft.js';
import { ownerName } from './gov-names.js';
import { focusItem } from './render.js';
import { doubtText, showProvince } from './held-ui.js';

const NAMES = 3;
const list = (codes) => codes.slice(0, NAMES).map(getCountryName).join(', ') + (codes.length > NAMES ? ` +${codes.length - NAMES}` : '');

// diff: { born: [yeni ulke], gone: [kalkan ulkenin adi]?, lost: [[il, sahibi, tutanin adi?]], held: [[il, tutan]], freed: [[il, sahibi, tutanin adi?]], unseen: lost gibi (yalniz
// masa: delegasyon birligi gormuyor), doubt: [{ code, owner, id, units }] (yalniz masa: ili kimse tutmuyor, id eksik gordugu icin oyle saniyor), moved: [[il, yeni sahibi]] }. Tutanin adi okuyana gorunmuyorsa verilmez, cumlede gecmez.
// Doner: [{ owner, text }]
export function landLines({ born = [], gone = [], lost = [], held = [], freed = [], unseen = [], moved = [], doubt = [] }) {
  const out = born.map((id) => ({ owner: id, text: t('Haritada yeni bir ülke: {c}', 'A new country on the map: {c}', { c: ownerName(id) }) }));
  if (gone.length) out.push({ owner: '', text: t('Haritadan kalktı: {c}', 'No longer on the map: {c}', { c: gone.join(', ') }) });
  const group = (rows) => { const m = new Map(); for (const [code, id, by = ''] of rows) { const k = `${id}|${by}`; m.set(k, { id, by, codes: [...(m.has(k) ? m.get(k).codes : []), code] }); } return [...m.values()]; };
  const v = ({ id, by, codes }) => ({ p: list(codes), c: ownerName(id), b: by });
  for (const g of group(moved)) out.push({ owner: g.id, text: t('{p} artık {c} toprağı', g.codes.length === 1 ? '{p} is now part of {c}' : '{p} are now part of {c}', v(g)) });
  for (const g of group(lost)) out.push({ owner: g.id, text: g.by ? t('{p} işgal altında, tutan {b}: {c} buradan vergi alamıyor', '{p} occupied by {b}: {c} cannot collect taxes there', v(g)) : t('{p} işgal altında: {c} buradan vergi alamıyor', '{p} occupied: {c} cannot collect taxes there', v(g)) });
  for (const g of group(unseen)) out.push({ owner: g.id, text: t('{p} işgal altında, tutan {b}: {c} delegasyonu birliği görmediği için kayıp işlenmiyor', '{p} occupied by {b}: the delegation of {c} cannot see the unit, so no loss is applied', v(g)) });
  for (const x of doubt) out.push({ owner: x.owner, text: `${getCountryName(x.code)}: ${doubtText(x, x.owner)}` });
  // tutanin kendi okudugu: ilin ulkesi haritadan
  for (const g of group(held.map(([code, id]) => [code, id, landOf(code)]))) out.push({ owner: g.id, text: g.by ? t('{c} birlikleri elinde tutuyor: {p} ({b})', 'Units of {c} hold {p} ({b})', v(g)) : t('{c} birlikleri elinde tutuyor: {p}', 'Units of {c} hold {p}', v(g)) });
  for (const g of group(freed.map(([code, id, by]) => [code, id || provinceOwner(code), by]))) out.push({ owner: g.id, text: g.by ? t('{p} ({c}): {b} işgali bitti', '{p} ({c}): the occupation by {b} is over', v(g)) : t('{p} ({c}): işgal bitti', '{p} ({c}): no longer occupied', v(g)) });
  return out;
}
const landOf = (code) => { const id = provinceOwner(code); return id ? ownerName(id) : ''; };

// extra: ayni anda degisen sayilarin cumlesi (tek bildirimde kalsin). remember(lines): ulkenin haber bandi
export async function tellLand(diff, { extra = '', remember = null } = {}) {
  const codes = [...new Set([...diff.moved, ...diff.lost, ...(diff.unseen || []), ...diff.held, ...diff.freed].map(([c]) => c).concat((diff.doubt || []).map((x) => x.code)))];
  await Promise.all([...new Set(codes.map(provinceCountry))].map((c) => ensureAdmin1(c))); // adlar inmeden kod yazilirdi
  const lines = landLines(diff);
  if (!lines.length) return;
  if (remember) remember(lines.filter((l) => l.owner));
  const born = diff.born || [];
  // birden cok yeni ulke tek cumlede: telefonda bildirim uc satirdir, ayni soz yinelenince otekiler gorunmuyordu
  const said = born.length > 1 ? [t('Haritada yeni ülkeler: {l}', 'New countries on the map: {l}', { l: born.map(ownerName).join(', ') }), ...lines.slice(born.length).map((l) => l.text)] : lines.map((l) => l.text);
  toast([...said, extra].filter(Boolean).join('. '), 'info', undefined, { slot: 'land', action: codes.length || born.length ? { label: t('Haritada göster', 'Show on map'), onClick: () => (codes.length ? showProvince(codes[0]) : focusItem(born[0])) } : null });
}
