import fs from 'node:fs';
import { loadAll, validate, value, CATS, CAT } from './load.mjs';
const all = loadAll();
const { errs, anchorIds } = validate(all);
console.log('HATALAR', errs.length); errs.slice(0, 80).forEach((e) => console.log(' ', e));
let total = 0;
const lines = [];
for (const k of CATS) {
  const rs = all[k].map((r) => ({ r, v: value(r) })).sort((a, b) => b.v - a.v);
  total += rs.length;
  lines.push(`## ${k} (${rs.length}) attrs=${CAT[k].attrs.join(',')}`);
  for (const { r, v } of rs) {
    lines.push(`${v.toFixed(1)} ${anchorIds.has(r.id) ? '*' : ' '}${r.bloc[0]} ${r.origin} ${r.serviceFrom} ${r.id} | ${CAT[k].attrs.map((a) => r.scores[a]).join(' ')} x${r.multiplier} ${r.rangeKm}km${r.variantOf ? ' v:' + r.variantOf : ''}`);
  }
}
console.log('TOPLAM', total);
fs.writeFileSync(new URL('./dump.txt', import.meta.url), lines.join('\n'));
