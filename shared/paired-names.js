// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz masa oyunu). Iki dilli adlar metin ureten kurallara nasil girer (SPEC-v48 A2).
// Savas motoru ve ilerleme notlari her cumleyi { tr, en } olarak ayni u.title ve u.name ile kurar. Adin Ingilizcesi ayriysa kurala ad yerine
// kisa bir isaret verilir, sonucta isaret metnin diline gore aciliyor: Turkce metinde Turkce ad, Ingilizce metinde Ingilizce ad. Alan adi "en"
// ya da "...En" ile biten metin Ingilizcedir. Tek basina duran ad alanlarinin (title, name, label) yanina "...En" alani eklenir. Iki dilli ad
// yoksa kural hic degismeden calisir, sonuc bayt bayt aynidir.
const OPEN = '\u0001';
const CLOSE = '\u0002';
const MARK = /\u0001(\d+)\u0002/g;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

export function nameBook() {
  const pairs = [];
  const say = (s, i) => s.replace(MARK, (m, k) => (pairs[k] ? pairs[k][i] : m));
  const open = (v, en) => {
    if (typeof v === 'string') return v.includes(OPEN) ? say(v, en ? 1 : 0) : v;
    if (Array.isArray(v)) return v.map((x) => open(x, en));
    if (!isObj(v)) return v;
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      // replay: yalniz kimlik ve sayi, binlerce satir
      out[k] = k === 'replay' ? x : open(x, en || k === 'en' || k.endsWith('En'));
      if ((k === 'title' || k === 'name' || k === 'label') && typeof x === 'string' && x.includes(OPEN) && v[`${k}En`] === undefined) out[`${k}En`] = say(x, 1);
    }
    return out;
  };
  return {
    mark(tr, en) {
      if (typeof tr !== 'string' || typeof en !== 'string' || !tr || !en || tr === en) return tr;
      pairs.push([tr, en]);
      return `${OPEN}${pairs.length - 1}${CLOSE}`;
    },
    used: () => pairs.length > 0,
    open: (v) => (pairs.length ? open(v, false) : v),
  };
}

// Motor girdisindeki adlar: birimlerin basligi ve yan adi, birlik turleri
export function withPairedNames(input, run) {
  const book = nameBook();
  const row = (x) => {
    const keys = isObj(x) ? Object.keys(x).filter((k) => typeof x[`${k}En`] === 'string') : [];
    return keys.length ? { ...x, ...Object.fromEntries(keys.map((k) => [k, book.mark(x[k], x[`${k}En`])])) } : x;
  };
  const sides = Array.isArray(input && input.sides)
    ? input.sides.map((s) => (isObj(s) && Array.isArray(s.units) ? { ...s, units: s.units.map(row) } : s)) : input && input.sides;
  const unitTypes = Array.isArray(input && input.unitTypes) ? input.unitTypes.map(row) : input && input.unitTypes;
  return book.used() ? book.open(run({ ...input, sides, unitTypes })) : run(input);
}
