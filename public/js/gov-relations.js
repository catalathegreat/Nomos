// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Dis iliskiler: satiri olmayan ulkeyle iliski notrdur (SPEC-v46 O1,
// shared/neutral-relations.js). Liste yalniz notrden ayrilanlari gosterir; otekiler tek satirda durur, masa acip kaydirinca satir dogar.
import { store } from './store.js';
import { el } from './ui.js';
import { markWrite } from './offline.js';
import { t, getLang } from '/shared/i18n.js';
import { neutralCodes, NEUTRAL_SCORE } from '/shared/neutral-relations.js';
import { ownerName, ownerColor } from './gov-names.js';

// rows: kartin satirlari; desk: duzenlenir mi; open, onOpen: katin durumu; onScore(kod, puan): yeni satir. Notr ulke yoksa null
export function neutralRelations({ owner, rows, desk, open, onOpen, onScore }) {
  const free = new Set(rows.filter((r) => !r.code && r.name).map((r) => r.name)); // serbest adla yazilmis ayni ulke
  const list = neutralCodes(store.view(), owner, rows).filter((id) => !free.has(ownerName(id)));
  if (!list.length) return null;
  const text = t('{n} ülkeyle ilişki nötr ({s}/10)', list.length === 1 ? 'Neutral with 1 country ({s}/10)' : 'Neutral with {n} countries ({s}/10)', { n: list.length, s: NEUTRAL_SCORE });
  if (!desk) return el('p.gov-note', {}, text);
  const box = el('div.gov-list.gov-rels', {});
  const fill = () => {
    if (box.childNodes.length) return;
    const named = list.map((id) => [id, ownerName(id)]).sort((a, b) => a[1].localeCompare(b[1], getLang()));
    box.append(...named.map(([id, name]) => {
      const color = ownerColor(id);
      const val = el('span.gov-score-val', { 'aria-hidden': 'true' }, `${NEUTRAL_SCORE}/10`);
      const range = el('input.gov-range', { type: 'range', min: '0', max: '10', step: '1', dataset: { field: `gov.relations.new.${id}` }, 'aria-label': name });
      range.value = String(NEUTRAL_SCORE);
      range.addEventListener('input', () => { val.textContent = `${range.value}/10`; });
      range.addEventListener('change', () => { if (Number(range.value) !== NEUTRAL_SCORE) onScore(id, Number(range.value)); });
      return el('div.gov-rel', { style: color ? { borderLeftColor: color } : undefined }, el('span.gov-rel-name', {}, name), markWrite(range), val);
    }));
  };
  const fold = el('details.gov-part', {}, el('summary.gov-part-sum', { dataset: { field: 'gov.relations.neutral' } }, el('span.gov-part-title', {}, text)), el('div.gov-part-body', {}, box));
  fold.open = !!open;
  if (open) fill();
  fold.addEventListener('toggle', () => { onOpen(fold.open); if (fold.open) fill(); });
  return fold;
}
