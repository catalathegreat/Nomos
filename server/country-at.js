// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Noktanin BUGUNKU haritadaki ulkesi (docs/SPEC-v41.md 2.1: sivil
// kayip yerlesimin bulundugu ulkeden duser; el degistiren il, aktarilan toprak ve bolunen devlet dahil).
//   countryAt(state, [boylam, enlem]) -> 'TUR', devlet ogesinin kimligi ya da ''
// Yayinlanan harita esastir: yayin bekleyen (pending) sinir sayilmaz, o bolge yayina kadar eski ulkenindir. Geometri: ulke degisikligindeki
// sinir, yoksa komitenin sinir tabani (settings.borderBase); taban dosyasi ilk sorulusta bir kez okunur. Yalniz okur.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BORDER_BASE_FILES, borderBaseOf } from '../shared/border-base.js';
import { isProvinceCode } from '../shared/admin1.js';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
// Kiyi 1:50m'de sadelesmistir: liman kenti poligonun az disinda kalabilir. Boyle nokta bu halkalarda (derece) aranir
const COAST_RINGS = [0.05, 0.15, 0.3];

const NONE = Object.freeze([]);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const bases = new Map(); // taban -> Map(kod -> geometri)

export function baseOf(key) {
  if (bases.has(key)) return bases.get(key);
  const map = new Map();
  try {
    const gj = JSON.parse(fs.readFileSync(path.join(PUBLIC, BORDER_BASE_FILES[key]), 'utf8'));
    for (const f of Array.isArray(gj && gj.features) ? gj.features : []) {
      const code = typeof f.id === 'string' && f.id ? f.id : f.properties && f.properties.code;
      if (typeof code === 'string' && f.geometry && !map.has(code)) map.set(code, f.geometry);
    }
  } catch (e) {
    console.warn(`[country-at] ${BORDER_BASE_FILES[key]} okunamadı / could not be read: ${e && e.message ? e.message : e}`);
  }
  bases.set(key, map);
  return map;
}

const polysOf = (g) => (!isObj(g) || !Array.isArray(g.coordinates) ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

// Geometri nesnesi basina kutular (geometri yerinde degistirilmez)
const boxes = new WeakMap();
export function partsOf(g) {
  let list = boxes.get(g);
  if (!list) {
    list = polysOf(g).filter((p) => Array.isArray(p) && Array.isArray(p[0])).map((rings) => {
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of rings[0]) { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; }
      return { b, rings };
    });
    list.box = list.reduce((m, { b }) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    if (list.length > 8) list.rows = byLat(list, (p) => p.b);
    boxes.set(g, list);
  }
  return list;
}
// Enlem derecesi (latRow) -> o dereceye degenler, listedeki sirayla. Nokta yalniz kendi derecesindekilere sorulur: sonuc hepsine sormakla aynidir
export const latRow = (y) => Math.min(91, Math.max(-91, Math.floor(y))); // bozuk bicimin ucu bucagi olmayan kutusu milyonlarca satir acmasin
export function byLat(list, boxOf) {
  const rows = new Map();
  for (const x of list) {
    const b = boxOf(x);
    for (let k = latRow(b[1]); k <= latRow(b[3]); k++) if (rows.has(k)) rows.get(k).push(x); else rows.set(k, [x]);
  }
  return rows;
}

// Halkanin kenarlari enlem seritlerine ayrilir: noktanin isinini kesemeyecek kenara bakilmaz, sonuc butun kenarlara bakmakla aynidir
const strips = new WeakMap(); // halka -> { lo, per, at: [[kenar]] }
function stripsOf(ring) {
  let s = strips.get(ring);
  if (s) return s;
  let lo = Infinity;
  let hi = -Infinity;
  for (const [, y] of ring) { if (y < lo) lo = y; if (y > hi) hi = y; }
  const n = Math.min(2000, Math.max(1, ring.length >> 2));
  const per = hi > lo ? n / (hi - lo) : 0;
  const at = Array.from({ length: n }, () => []);
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = Math.min(ring[i][1], ring[j][1]);
    const b = Math.max(ring[i][1], ring[j][1]);
    if (a === b) continue;
    for (let k = Math.max(0, Math.floor((a - lo) * per)); k <= Math.min(n - 1, Math.floor((b - lo) * per)); k++) at[k].push(i);
  }
  s = { lo, per, at };
  strips.set(ring, s);
  return s;
}
function inRing(ring, x, y) {
  const { lo, per, at } = stripsOf(ring);
  const list = at[Math.min(at.length - 1, Math.floor((y - lo) * per))];
  if (!list) return false; // halkanin altinda
  let hit = false;
  for (let k = 0; k < list.length; k++) { // dizi acma (destructuring) yok: dunya boyunda milyonlarca kez cagrilir
    const i = list[k];
    const p = ring[i];
    const q = ring[i ? i - 1 : ring.length - 1];
    if (p[1] > y !== q[1] > y && x < ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]) + p[0]) hit = !hit;
  }
  return hit;
}

// Saklanan geometri 180 cizgisini asabilir: nokta +-360 ile de denenir (istemcinin countryAt kurali)
export function geomHasPoint(g, x, y) {
  if (!isObj(g)) return false;
  const parts = partsOf(g);
  const [w, s, e, n] = parts.box;
  if (y < s || y > n || !((x >= w && x <= e) || (x + 360 >= w && x + 360 <= e) || (x - 360 >= w && x - 360 <= e))) return false;
  const row = parts.rows ? parts.rows.get(latRow(y)) || NONE : parts; // cok parcali ulke (adalar)
  for (let i = 0; i < row.length; i++) {
    const { b, rings } = row[i];
    if (y < b[1] || y > b[3]) continue;
    if ((x >= b[0] && x <= b[2] && inRings(rings, x, y)) || (x + 360 >= b[0] && x + 360 <= b[2] && inRings(rings, x + 360, y)) || (x - 360 >= b[0] && x - 360 <= b[2] && inRings(rings, x - 360, y))) return true;
  }
  return false;
}
function inRings(rings, x, y) {
  if (!inRing(rings[0], x, y)) return false;
  for (let i = 1; i < rings.length; i++) if (inRing(rings[i], x, y)) return false;
  return true;
}

function ownerAt(state, x, y) {
  const countries = isObj(state.countries) ? state.countries : {};
  const base = baseOf(borderBaseOf(state.settings));
  let code = '';
  let draft = false; // ulkenin yayin bekleyen yeni siniri noktayi birakiyor: yeni devlet henuz dogmadi
  const seen = (c, ov) => {
    if (code || isProvinceCode(c) || (ov && ov.hidden) || !geomHasPoint((ov && ov.geometry) || base.get(c), x, y)) return;
    code = c;
    const next = ov && isObj(ov.pending) ? ov.pending : null;
    draft = !!next && (next.hidden === true || (isObj(next.geometry) && !geomHasPoint(next.geometry, x, y)));
  };
  for (const [c, ov] of Object.entries(countries)) if (isObj(ov)) seen(c, ov);
  for (const c of base.keys()) if (!isObj(countries[c])) seen(c, null);
  if (draft) return code;
  const it = (Array.isArray(state.items) ? state.items : []).findLast((i) => isObj(i) && i.type === 'polygon' && i.kind === 'state' && geomHasPoint(i.geometry, x, y));
  return it ? it.id : code;
}

// Nokta hicbir yerde degilse yakin halkalarda aranir (kiyi). owner: (x, y) -> sahip ya da ''
export function nearOwner(owner, x, y) {
  const here = owner(x, y);
  if (here) return here;
  for (const d of COAST_RINGS) {
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const near = owner(x + (d * Math.cos(a)) / Math.max(0.2, Math.cos((y * Math.PI) / 180)), y + d * Math.sin(a));
      if (near) return near;
    }
  }
  return '';
}

export function countryAt(state, point) {
  const [x, y] = Array.isArray(point) ? point : [];
  return Number.isFinite(x) && Number.isFinite(y) ? nearOwner((a, b) => ownerAt(state, a, b), x, y) : '';
}
