// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v43 3 olcumu: gercek veriyle kurulan butun ulkeler olaysiz 36 ay.
//   node test/v43-olcum.js [dolu]     Markdown tablosu (dolu: bos alanlar oyun degeriyle)
//   node test/v43-olcum.js olaylar    12 hazir olay x 8 ulke (en agir), olaysiz kosuya gore fark
import fs from 'node:fs';
import { scene, addM } from './v41-ortak.js';
import { loadCountryNames, countryNameOf } from '../../server/country-names.js';
import { LEVEL_KEYS } from '../../shared/gov.js';

loadCountryNames();
const D = '2026-01-01';
const data = JSON.parse(fs.readFileSync(new URL('../../public/data/ulke-verisi.json', import.meta.url), 'utf8')).ulkeler;
const f = (x, n = 1) => (Number.isFinite(x) ? x.toFixed(n).replace('.', ',') : '');
const read = (c, id) => {
  const v = c.view(id);
  const e = v.card.econ;
  const pct = (x) => (e.gdp && x !== undefined ? (x / e.gdp) * 100 : NaN);
  return { g: e.gdpGrowth, pi: e.inflation, st: LEVEL_KEYS.indexOf((v.card.welfare || {}).stability), net: pct(v.money.monthly * 12), fin: pct((v.money.parts.fin || 0) * 12), cash: pct(e.budget),
    debt: v.calc.debtRatio, no: v.calc.defaultMonths !== undefined };
};
const build = (ids, extra) => { const c = scene(D); c.act('gov:setup', { list: ids.map((id) => ({ id, kind: 'real', ...extra })) }); return c; };

if (process.argv[2] === 'olaylar') {
  const ids = ['TUR', 'USA', 'SAU', 'UKR', 'LBN', 'IND', 'DEU', 'NGA'];
  const run = (kind) => {
    const c = build(ids, {});
    if (kind) c.act('gov:crisis', { start: [{ kind, size: 3, targets: kind === 'recession' ? [] : ids }] });
    const out = [ids.map((id) => read(c, id))];
    for (const m of [3, 24]) { for (let k = out.length === 1 ? 1 : 4; k <= m; k++) c.setDate(addM(D, k)); out.push(ids.map((id) => read(c, id))); }
    return out;
  };
  const base = run(null);
  const sign = (x, n = 1) => (Math.abs(x) < 0.05 ? '0' : `${x > 0 ? '+' : '-'}${f(Math.abs(x), n)}`);
  console.log(`| Olay | ${ids.join(' | ')} |\n| --- |${' --- |'.repeat(ids.length)}`);
  for (const kind of ['oil', 'food', 'epidemic', 'recession', 'strike', 'route', 'disaster', 'coup', 'currency', 'exodus', 'aid', 'boom']) {
    const r = run(kind);
    console.log(`| ${kind} | ${ids.map((_, i) => {
      const d = (t, k) => (r[t][i][k] ?? 0) - (base[t][i][k] ?? 0);
      return `${sign(d(0, 'g'))} / ${sign(d(0, 'pi'))} / ${sign(d(0, 'net') || 0)} / ${d(1, 'st')}, ${d(2, 'st')}`;
    }).join(' | ')} |`);
  }
} else {
  const ids = Object.keys(data).filter((id) => id !== 'CHI' && id !== 'GIB');
  const c = build(ids, process.argv[2] === 'dolu' ? { fill: true } : {});
  const a = new Map(ids.map((id) => [id, read(c, id)]));
  for (let m = 1; m <= 36; m++) c.setDate(addM(D, m));
  console.log('| Ülke | Büyüme | Enflasyon | Açılış açığı | Aylık net, 36. ay | Kasa, 36. ay | Borç / GSYİH | İstikrar |\n| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const id of ids) {
    const [x, z] = [a.get(id), read(c, id)];
    console.log(`| ${id} ${(countryNameOf(id) || {}).nameTr} | ${f(x.g)} | ${f(x.pi)} | ${f(x.fin)} | ${f(z.net)} | ${f(z.cash)} | ${Number.isFinite(x.debt) ? `${f(x.debt, 0)} > ${f(z.debt, 0)}` : ''} | ${x.st < 0 ? '' : x.st === z.st ? x.st : `${x.st} > ${z.st}`}${z.no ? ' ÖDEYEMEZ' : ''} |`);
  }
}
