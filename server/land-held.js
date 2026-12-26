// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Kim hangi topragi tutuyor (docs/SPEC-v46.md 2, 3.2, 3.3). Yalniz
// okur: server/land.js (pay), server/ops-gov-setup.js (gercek veri), GET gov-land (pencerelerin onizlemesi). Butun sayilar oyun verisidir.
import { isGovKey, isStateKey, offMap } from '../shared/gov.js';
import { countryBaseFile } from '../shared/border-base.js';
import { landRow } from '../shared/land-row.js';
import { hasOwn, isObj } from './ops-helpers.js';
import { baseOf, geomHasPoint, partsOf } from './country-at.js';
import { landPoints } from './land-points.js';
import { publishedMap, ownerIn, pointOwners, originsIn, foreignBoxes } from './land-owner.js';
import { realData } from './gov-real.js';

const BOTH = [0, 1]; // 0 kisi, 1 para
const WHOLE = 0.995; // sinir verilerinin ince farki: bundan cogunu tutan ulke butun sayilir
const isState = (it) => isObj(it) && it.type === 'polygon' && it.kind === 'state';
const cardOf = (s, id) => (isObj(s.govs) && hasOwn(s.govs, id) && isObj(s.govs[id]) ? s.govs[id] : null);

export const put = (m, origin, w) => { const x = m.get(origin) || [0, 0]; m.set(origin, [x[0] + w[0], x[1] + w[1]]); };
// Agirlik toplami; k: kokenin kartta tasidigi kat
export const worth = (by, k = () => [1, 1]) => BOTH.map((i) => [...by].reduce((n, [o, w]) => n + w[i] * k(o)[i], 0));

// Kokenin butunune gore pay
export const ofTotal = (o, w) => w.map((v, i) => v / landPoints(o).total[i]);
// Topragin resmi satiri (shared/land-row.js); cogu resmi verisi olmayan yerdense null: ulke hazir tiple kurulur. by: Map(koken -> [kisi, $])
export function sourceRow(id, by) {
  const known = [...by].filter(([o]) => realData(o));
  return known.length && worth(known)[0] > 0.5 * worth(by)[0] ? landRow(id, known.map(([o, w]) => [o, ...ofTotal(o, w)]), realData) : null;
}

// Haritadaki sahiplik defteri: of(sahip) -> Map(koken -> [kisi, $]) (resmi degerler olceginde). Ilk sorulusta noktalardan bulunur; islem
// ilerledikce move ile guncellenir
export function holdings(map, settings) {
  const books = new Map();
  const of = (id) => {
    if (books.has(id)) return books.get(id);
    const by = new Map();
    const shape = map.shape(id);
    if (shape) for (const o of new Set([...(isStateKey(id) ? [] : [id]), ...originsIn(foreignBoxes(id, shape, settings), map.base)])) {
      const p = landPoints(o, map.base);
      if (!p) continue;
      const owner = pointOwners(map, o, p);
      let [n, g] = [0, 0];
      for (let i = 0; i < p.x.length; i++) if ((owner.known(i) === undefined ? geomHasPoint(shape.geom, p.x[i], p.y[i]) && owner.at(i) : owner.known(i)) === id) { n += p.n[i]; g += p.g[i]; }
      if (n > 0 || g > 0) by.set(o, [n * p.total[0], g * p.total[1]]);
    }
    books.set(id, by);
    return by;
  };
  return {
    of,
    move(from, into, by) {
      const a = from ? of(from) : null;
      const b = into ? of(into) : null;
      for (const [o, w] of by) {
        if (a && a.has(o)) { const left = a.get(o).map((v, i) => v - w[i]); if (left.some((v, i) => v > 1e-9 * landPoints(o).total[i])) a.set(o, left.map((v) => Math.max(0, v))); else a.delete(o); }
        if (b) put(b, o, w);
      }
    },
  };
}

// Bugunku haritanin okunmasi. show: herkese acik olmasa da sayilan devlet (masanin yayinlamadan kurdugu). Islem basina bir kez kurulur
export function landReader(s, show = '') {
  const map = publishedMap(s, show);
  const base = baseOf(countryBaseFile(s.settings));
  const book = holdings(map, s.settings);
  let moved = null;
  // Topragi tabandakinden farkli olabilecek ulkeler: siniri degisen, kalkan, ustunde devlet duran ve onlara degenler
  const changed = () => {
    if (moved) return moved;
    moved = new Set();
    const boxes = map.states.flatMap(([, x]) => partsOf(x.geom).map((p) => p.b));
    const shapes = new Map(map.countries);
    for (const [code, geom] of base) {
      const x = shapes.get(code);
      if (x && x.geom === geom) continue;
      moved.add(code);
      boxes.push(...(x ? foreignBoxes(code, x, s.settings) : partsOf(geom).map((p) => p.b)));
    }
    for (const c of originsIn(boxes, map.base)) moved.add(c);
    return moved;
  };
  const heldBy = (id) => (!map.shape(id) || (!isStateKey(id) && !changed().has(id)) ? null : book.of(id));
  const reader = {
    map,
    book,
    // [[koken, nufus payi, GSYIH payi]] (kokenin butunune gore) ya da null: butun ulke (ya da haritada degil)
    parts(id) {
      const by = heldBy(id);
      if (!by) return null;
      const list = [...by].map(([o, w]) => [o, ...ofTotal(o, w)]);
      return list.length === 1 && list[0][0] === id && list[0][1] > WHOLE && list[0][2] > WHOLE ? null : list;
    },
    // Elindeki topragin resmi verisi (shared/land-row.js) ya da null
    row(id) {
      if (!reader.parts(id)) return isStateKey(id) ? null : realData(id);
      return sourceRow(id, book.of(id));
    },
    // Topraginin en cogunun geldigi ulke ('' bilinmiyor): para birimi onunkidir
    home(id) {
      if (!isStateKey(id)) return id;
      const by = heldBy(id);
      return by && by.size ? [...by].sort((a, b) => b[1][0] - a[1][0])[0][0] : '';
    },
    // Ulkenin kendi topraginin, degeri bugun hicbir kartta durmayan payi: sahipsiz, karti olmayan ulkenin ya da karti topragiyla gelmemis
    // devletin elinde
    loose(id, govs = s.govs) {
      const p = isStateKey(id) || !changed().has(id) ? null : landPoints(id, map.base);
      if (!p) return [0, 0];
      const owner = ownerIn(map, p.box);
      const out = [0, 0];
      for (let i = 0; i < p.x.length; i++) {
        if (!geomHasPoint(base.get(id), p.x[i], p.y[i])) continue;
        const who = owner(p.x[i], p.y[i]);
        if (who && (isStateKey(who) ? (cardOf({ govs }, who) || {}).land : who === id || cardOf({ govs }, who))) continue;
        out[0] += p.n[i];
        out[1] += p.g[i];
      }
      return out.map((v) => (v > 0.0005 ? v : 0));
    },
    changed,
  };
  return reader;
}

// Pencerelerin sordugu: { [ulke ya da devlet]: { home, parts (resmi verisi yoksa null) } }. Yalniz topragi butun ulkesinden farkli olanlar
export function landParts(s) {
  const open = landReader(s);
  const out = {};
  const put1 = (at, id) => { const parts = at.parts(id); if (parts) out[id] = { home: at.home(id), parts: at.row(id) ? parts : null }; };
  for (const id of open.changed()) if (isGovKey(id) && !offMap(s, id)) put1(open, id);
  for (const it of s.items || []) if (isState(it) && isGovKey(it.id)) put1(open.map.shape(it.id) ? open : landReader(s, it.id), it.id);
  return out;
}
