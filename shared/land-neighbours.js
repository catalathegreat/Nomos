// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Haritadaki devletler dahil kara komsulugu (docs/SPEC-v46.md 3.4). Yeni
// devletin komsulari, topraginin geldigi ulkeler ile onlarin tablodaki (neighbours.js) komsularidir; iliski iki yonludur. Koken kartta durur
// (land; gercek veriyle kurulan devlette real.from), geometri hesabi yoktur. Herkese acik olmayan devlet kimsenin komsusu degildir: goc, gizli
// devleti ele vermesin. Saf modul; saklanan durumu (sunucu) ve masanin istemci durumunu ayni bicimde okur.
import { neighboursOf } from './neighbours.js';
import { effectiveVisibility } from './visibility.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Doner: (ulke ya da devlet) -> [komsu]; devlet olmayan haritada tablonun kendisi
export function landNeighbours(state) {
  const govs = isObj(state && state.govs) ? state.govs : {};
  const layers = new Map((state.layers || []).map((l) => [l.id, l]));
  const states = new Map(); // devlet -> Set(kokenler)
  for (const it of state.items || []) {
    if (!isObj(it) || it.type !== 'polygon' || it.kind !== 'state' || !isObj(govs[it.id]) || effectiveVisibility(it, layers.get(it.layerId)).mode !== 'public') continue;
    const { land, real } = govs[it.id];
    const from = isObj(land) ? Object.keys(land) : isObj(real) && Array.isArray(real.from) ? real.from : [];
    if (from.length) states.set(it.id, new Set(from));
  }
  if (!states.size) return neighboursOf;
  const reach = new Map([...states].map(([id, from]) => [id, new Set([...from, ...[...from].flatMap(neighboursOf)])]));
  const memo = new Map();
  return (id) => {
    if (!memo.has(id)) {
      const own = states.get(id);
      const near = own ? [...reach.get(id)].sort() : neighboursOf(id);
      memo.set(id, [...near, ...[...states.keys()].filter((x) => x !== id && (own ? [...own].some((o) => reach.get(x).has(o)) : reach.get(x).has(id))).sort()]);
    }
    return memo.get(id);
  };
}
