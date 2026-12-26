// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Yayindaki haritada noktanin sahibi ve bir islemin el degistirdigi
// noktalar (docs/SPEC-v46.md 2, 3.8). Sira server/country-at.js ile ayni: ulkeler, ustlerinde en son eklenen devlet. Fark: yalniz herkese acik
// sinir ve devlet sayilir (yayin bekleyen ya da yalniz masanin gordugu toprak ekonomiyi oynatmaz; delege yayini sayilardan okurdu). Yazmaz.
import { borderBaseOf, countryBaseFile } from '../shared/border-base.js';
import { isProvinceCode } from '../shared/admin1.js';
import { effectiveVisibility } from '../shared/visibility.js';
import { baseOf, byLat, geomHasPoint, latRow, partsOf } from './country-at.js';
import { isObj } from './ops-helpers.js';

const GONE = 'gone';
const isState = (it) => isObj(it) && it.type === 'polygon' && it.kind === 'state' && isObj(it.geometry);

// Bir kaydin yayindaki bicimi: { geom, next } ya da null (haritada yok). next: yayin bekleyen sinir (GONE: haritadan kalkacak). links: bagli oteki kayitlar
function countryShape(view, code) {
  const ov = isObj(view.countries) ? view.countries[code] : null;
  const base = baseOf(countryBaseFile(view.settings)).get(code) || null;
  if (!isObj(ov) || !view.open(ov)) return base && { geom: base };
  if (ov.hidden) return null;
  const p = isObj(ov.pending) ? ov.pending : {};
  const geom = ov.geometry || base;
  return geom && { geom, ...(p.hidden === true ? { next: GONE } : isObj(p.geometry) ? { next: p.geometry } : {}) };
}
const stateShape = (view, it) => (isState(it) && view.open(it) ? { geom: it.geometry, links: new Set((it.linked || []).map((l) => l.id)) } : null);

// state: { countries, items, layers, settings }. show: acik olmasa da sayilan devlet. Doner: { countries: [[kod, bicim]], states: [[kimlik,
// bicim]] (en ustteki once), shape(id), base: sinir tabani }. under: otekilerin altinda kalan ulkeler (yalniz kimsenin olmayan yere sahip)
export function publishedMap(state, show = '', under = null) {
  const layers = new Map((state.layers || []).map((l) => [l.id, l]));
  const view = { ...state, open: (e) => (!!show && e.id === show) || effectiveVisibility(e, layers.get(e.layerId)).mode === 'public' };
  const own = Object.keys(isObj(state.countries) ? state.countries : {}).filter((c) => !isProvinceCode(c));
  const codes = new Set([...own, ...baseOf(countryBaseFile(state.settings)).keys()]);
  const countries = [...codes].map((c) => [c, countryShape(view, c)]).filter(([, x]) => x);
  if (under) countries.sort(([a], [b]) => Number(under.has(a)) - Number(under.has(b)));
  const states = (state.items || []).filter(isState).map((it) => [it.id, stateShape(view, it)]).filter(([, x]) => x).reverse();
  const by = new Map([...countries, ...states]);
  return { countries, states, shape: (id) => by.get(id) || null, base: borderBaseOf(state.settings) };
}

const hits = (g, box) => partsOf(g).some(({ b }) => b[0] <= box[2] && b[2] >= box[0] && b[1] <= box[3] && b[3] >= box[1]);
// Kutudaki noktalarin sahibi: (x, y) -> ulke kodu, devlet kimligi ya da ''. Devletin ustune ciktigi topragi birakacak ulke (bagli taslak)
// yayina kadar sahibidir
export function ownerIn(map, box = [-360, -90, 360, 90]) {
  const wide = box[2] - box[0] > 300 || box[0] < -180 || box[2] > 180; // 180 cizgisini asan bicim
  const near = (list) => (wide ? list : list.filter(([, x]) => hits(x.geom, box) || partsOf(x.geom).some(({ b }) => b[0] < -180 || b[2] > 180)));
  const countries = latRows(near(map.countries));
  const states = latRows(near(map.states));
  return (x, y) => {
    const row = latRow(y);
    const c = (countries.get(row) || NONE).find(([, s]) => geomHasPoint(s.geom, x, y));
    const leaves = c && c[1].next && (c[1].next === GONE || !geomHasPoint(c[1].next, x, y));
    const st = (states.get(row) || NONE).find(([, s]) => geomHasPoint(s.geom, x, y) && !(leaves && s.links.has(c[0])));
    return st ? st[0] : c ? c[0] : '';
  };
}
const NONE = Object.freeze([]);
// Dunya boyunda her nokta 240 ulkenin hepsine sorulmasin
const latRows = (list) => byLat(list, ([, x]) => partsOf(x.geom).box);

// Kokenin noktalarinin sahipleri: (i) -> sahip. Harita basina bir kez bulunur (onizleme ve defter ayni noktalari sorar)
const owned = new WeakMap(); // publishedMap sonucu -> Map(koken -> { p, at })
export function pointOwners(map, origin, p) {
  if (!owned.has(map)) owned.set(map, new Map());
  const by = owned.get(map);
  if (!by.has(origin)) {
    const owner = ownerIn(map, p.box);
    const ids = new Array(p.x.length);
    by.set(origin, { known: (i) => ids[i], at: (i) => (ids[i] === undefined ? (ids[i] = owner(p.x[i], p.y[i])) : ids[i]) });
  }
  return by.get(origin);
}

// ---------------------------------------------------------------- degisen bolge

const edgesOf = (g) => {
  const out = new Map();
  for (const { rings } of g && g !== GONE ? partsOf(g) : []) for (const r of rings) for (let i = 1; i < r.length; i++) {
    const [a, b] = [r[i - 1], r[i]];
    out.set(a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? `${a[0]},${a[1]},${b[0]},${b[1]}` : `${b[0]},${b[1]},${a[0]},${a[1]}`, [a, b]);
  }
  return out;
};
// Iki bicimin ayristigi bolgeyi saran kutu: bolge, yalniz birinde olan kenarlarla cevrilidir. Ayni bicimse null
export function diffBox(g0, g1) {
  if (g0 === g1) return null;
  const [a, b] = [edgesOf(g0), edgesOf(g1)];
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of [[a, b], [b, a]]) for (const [k, pts] of x) {
    if (!y.has(k)) for (const [lng, lat] of pts) { box[0] = Math.min(box[0], lng); box[1] = Math.min(box[1], lat); box[2] = Math.max(box[2], lng); box[3] = Math.max(box[3], lat); }
  }
  return box[0] <= box[2] ? box : null;
}
const copies = (b) => (b[0] < -180 || b[2] > 180 ? [b, [b[0] - 360, b[1], b[2] - 360, b[3]], [b[0] + 360, b[1], b[2] + 360, b[3]]] : [b]);

// Islemin degistirdigi bolgeler [kutu]. ids: dokunulan ulke kodlari ve oge kimlikleri
export function changedBoxes(m0, m1, ids) {
  const withStates = m0.states.length + m1.states.length > 0;
  const out = [];
  for (const id of ids) {
    const [a, b] = [m0.shape(id), m1.shape(id)];
    const box = diffBox(a && a.geom, b && b.geom);
    if (box) out.push(...copies(box));
    const next = withStates && a && b && (a.next || b.next) ? diffBox(a.next || a.geom, b.next || b.geom) : null;
    if (next) out.push(...copies(next));
  }
  return out;
}
// Noktalari bu kutulara dusebilen kokenler
export const originsIn = (boxes, base) => (boxes.length ? [...baseOf(base)].filter(([, g]) => boxes.some((b) => hits(g, b))).map(([c]) => c) : []);
// Sahibin kendi kokeni disinda nokta tutabilecegi bolge: komitenin tabanindan ayristigi yer, devlette butun bicimi
export const foreignBoxes = (id, shape, settings) => { const b = diffBox(baseOf(borderBaseOf(settings)).get(id) || null, shape.geom); return b ? copies(b) : []; };
