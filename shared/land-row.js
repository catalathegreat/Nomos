// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Elindeki topraga gore resmi veri (docs/SPEC-v46.md 3.2, 3.3). Yeni
// devletin ve topragi azalan (ya da buyuyen) ulkenin satiri, topraklarinin geldigi ulkelerin Dunya Bankasi satirlarindan kurulur: kisiler
// nufus, para GSYIH payiyla toplanir, oranlar ayni paylarla ortalanir. Satir shared/gov-real.js realRow ile ayni bicimdedir: kart, onizleme ve
// fark listesi onu degismeden okur. Saf modul; paylari sunucu haritadan bulur (server/land-held.js). Sonuc oyun hesabidir, resmi sayi degil.
const PEOPLE = new Set(['SP.POP.TOTL', 'SL.TLF.TOTL.IN']);
const MONEY = new Set(['NY.GDP.MKTP.CD', 'NE.EXP.GNFS.CD', 'NE.IMP.GNFS.CD', 'DT.DOD.DPPG.CD']);
const BY_GDP = /^(NY|NE|GC|FP|FR|TM)\./; // ekonominin orani GSYIH payiyla, toplumun orani nufus payiyla ortalanir
const KNOWN = 0.5; // topragin yarisindan azinda bilinen deger yazilmaz

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const tidy = (v, n) => (v ? Number(v.toPrecision(n)) : 0);

// parts: [[ulke, nufus payi, GSYIH payi]] (pay: o ulkenin butunune gore, 0-1), rowOf(ulke) -> realRow ya da null.
// Doner: satir (from: [kaynak ulkeler, buyukten kucuge]) ya da null (topragin cogu resmi verisi olmayan yerden)
export function landRow(id, parts, rowOf) {
  const list = parts.map(([code, pn, pg]) => {
    const row = rowOf(code);
    const [pop, gdp] = ['SP.POP.TOTL', 'NY.GDP.MKTP.CD'].map((k) => { const x = row && row.get(k); return x && x[0] > 0 ? x[0] : 0; });
    return { code, row, pn, pg, people: pn * pop, money: pg * gdp };
  }).filter((x) => x.row && x.people > 0).sort((a, b) => b.people - a.people);
  if (!list.length) return null;
  const [main] = list;
  return {
    id, set: main.row.set, group: main.row.group, from: list.map((x) => x.code),
    get(code) {
      const by = BY_GDP.test(code) && list.every((x) => x.money > 0) ? 'money' : 'people';
      const hits = list.map((x) => [x, x.row.get(code)]).filter(([, v]) => Array.isArray(v) && num(v[0]));
      const weight = (xs) => xs.reduce((n, x) => n + x[by], 0);
      if (!hits.length || weight(hits.map(([x]) => x)) < KNOWN * weight(list)) return null;
      const [, year, no] = (hits.find(([x]) => x === main) || hits[0])[1];
      if (PEOPLE.has(code)) return [Math.round(hits.reduce((n, [x, v]) => n + x.pn * v[0], 0)), year, no];
      if (MONEY.has(code)) return [tidy(hits.reduce((n, [x, v]) => n + x.pg * v[0], 0), 6), year, no];
      if (hits.length === 1) return [...hits[0][1]];
      return [tidy(hits.reduce((n, [x, v]) => n + x[by] * v[0], 0) / weight(hits.map(([x]) => x)), 4), year, no];
    },
  };
}

// Payla dogan devletin kaynak kaydi (kart real). Oranlar eski devletindir; buyukluklerin ham degeri elindeki topragin satirindan (sizeSource)
export const paySource = ({ at: _a, ...real }, from) => ({ ...real, src: 'pay', from: real.src === 'pay' ? real.from : [from] }); // eslint-disable-line no-unused-vars
const SIZES = Object.freeze({ 'econ.population': 'SP.POP.TOTL', 'econ.laborForce': 'SL.TLF.TOTL.IN', 'econ.gdp': 'NY.GDP.MKTP.CD', 'econ.exports': 'NE.EXP.GNFS.CD', 'econ.imports': 'NE.IMP.GNFS.CD', loans: 'DT.DOD.DPPG.CD' });
export function sizeSource(real, row) {
  const f = { ...(real.f || {}) };
  for (const [k, code] of Object.entries(SIZES)) if (f[k]) { const x = row.get(code); if (x) f[k] = x; else delete f[k]; }
  return { ...real, f };
}
