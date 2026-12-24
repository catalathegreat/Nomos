// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Topragin sabit noktalari (docs/SPEC-v46.md 2). Her ilin agirligi
// (public/data/il-payi.json) noktalara dagilir: %70'i yerlesimlerine, kalani esit aralikli noktalara; ulke basina yaklasik 4.000 nokta.
// Bir ulke elinde tuttugu noktalarin toplamidir (server/land.js). Ulke basina bir kez kurulur, sonra yalniz okunur. Butun sayilar oyun
// verisidir.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE_OWNER_PROVINCES, provinceCountry } from '../shared/admin1.js';
import { BORDER_BASE_IL } from '../shared/border-base.js';
import { linkLandWeights, provinceWeight } from '../shared/land-weights.js';
import { baseOf, geomHasPoint, partsOf } from './country-at.js';
import { realData } from './gov-real.js';

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');
const TARGET = 4000;
const TOWN = 12; // kucuk ilde (sehir) en az bu kadar nokta
const PLACES = 0.7; // ilin agirliginin yerlesimlerine dusen kismi
const COAST_KM = 15; // sadelesmis kiyinin disinda kalan liman kenti en yakin ilindir
const rad = Math.PI / 180;
const EARTH = 6371.0088;

const read = (...rel) => JSON.parse(fs.readFileSync(path.join(DATA, ...rel), 'utf8'));
const polys = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
const ringArea = (r) => {
  let s = 0;
  for (let i = 1; i < r.length; i++) s += (r[i][0] - r[i - 1][0]) * rad * (2 + Math.sin(r[i - 1][1] * rad) + Math.sin(r[i][1] * rad));
  return Math.abs((s * EARTH * EARTH) / 2);
};
export const areaKm2 = (g) => polys(g).reduce((n, p) => n + ringArea(p[0]) - p.slice(1).reduce((m, h) => m + ringArea(h), 0), 0);

// Noktaya en yakin kiyi: { km (far'dan uzaksa Infinity), at }
function coastOf(g, x, y, far = COAST_KM) {
  const k = Math.max(0.05, Math.cos(y * rad));
  const pad = far / 111;
  let best = Infinity;
  let at = null;
  for (const { b, rings } of partsOf(g)) {
    if (x < b[0] - pad / k || x > b[2] + pad / k || y < b[1] - pad || y > b[3] + pad) continue;
    const r = rings[0];
    for (let i = 1; i < r.length; i++) {
      const [ax, ay] = [(r[i - 1][0] - x) * k, r[i - 1][1] - y];
      const [dx, dy] = [(r[i][0] - r[i - 1][0]) * k, r[i][1] - r[i - 1][1]];
      const len = dx * dx + dy * dy;
      const u = len ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len)) : 0;
      const d = (ax + u * dx) ** 2 + (ay + u * dy) ** 2;
      if (d < best) { best = d; at = [x + (ax + u * dx) / k, y + ay + u * dy]; }
    }
  }
  const km = Math.sqrt(best) * 111.32;
  return { km: km <= far ? km : Infinity, at };
}
// Kiyinin disinda kalan yerlesimin kiyidan hemen iceri alinmis yeri; dar burunda null
function ashore(g, x, y, far) {
  const { at } = coastOf(g, x, y, far);
  for (const d of at ? [0.002, 0.005, 0.01, 0.02] : []) for (let i = 0; i < 16; i++) {
    const p = [at[0] + d * Math.cos((i * Math.PI) / 8), at[1] + d * Math.sin((i * Math.PI) / 8)];
    if (geomHasPoint(g, ...p)) return p;
  }
  return null;
}

const PLACE_CODE = { SSD: 'SDS', SJM: 'NOR' }; // yerlesim dosyasinin haritadan farkli ulke kodlari
let places = null;
const placesOf = (codes) => {
  if (!places) {
    const { fields, rows } = read('places.json');
    const at = Object.fromEntries(fields.map((f, i) => [f, i]));
    places = new Map();
    rows.forEach((r, i) => {
      if (!(r[at.pop] > 0)) return;
      const code = PLACE_CODE[r[at.country]] || r[at.country];
      if (!places.has(code)) places.set(code, []);
      places.get(code).push({ x: r[at.lng], y: r[at.lat], pop: r[at.pop], code, i });
    });
  }
  return [...codes].flatMap((c) => places.get(c) || []).sort((a, b) => a.i - b.i); // dosyadaki sira
};

// Kokeni bu ulke olan illerin sinirlari: [{ code, name, geom }], dosya sirasiyla. Dosya bir kez okunur
const shapes = new Map();
function shapesOf(origin) {
  if (shapes.has(origin)) return shapes.get(origin);
  const extra = Object.keys(BASE_OWNER_PROVINCES).filter((c) => BASE_OWNER_PROVINCES[c] === origin);
  const list = [];
  for (const file of new Set([origin, ...extra.map(provinceCountry)])) {
    if (!fs.existsSync(path.join(DATA, 'admin1', `${file}.json`))) continue;
    for (const f of read('admin1', `${file}.json`).features) {
      const owner = Object.hasOwn(BASE_OWNER_PROVINCES, f.id) ? BASE_OWNER_PROVINCES[f.id] : file;
      if (owner === origin && f.geometry) list.push({ code: f.id, name: f.properties.nameEn || f.properties.name, geom: f.geometry });
    }
  }
  shapes.set(origin, list);
  return list;
}

// Kokeni bu ulke olan iller: [{ code, geom, km2, places: [{ x, y, pop, out }] }]. out: yerlesim ilin kiyisinin disinda. Uretim araci da okur
export function provincesOf(origin) {
  const list = shapesOf(origin).map((p) => ({ ...p, km2: areaKm2(p.geom), places: [] }));
  for (const p of placesOf(new Set(list.map((q) => provinceCountry(q.code))))) {
    let hit = list.find((q) => geomHasPoint(q.geom, p.x, p.y));
    const out = !hit;
    if (!hit) {
      let best = Infinity;
      for (const q of list) { const { km } = coastOf(q.geom, p.x, p.y); if (km < best) { best = km; hit = q; } }
    }
    if (hit) hit.places.push({ ...p, out });
  }
  return list;
}

// Bicimin icinde kesin duran bir nokta: en uzun yatay kirisin ortasi (izgaraya noktasi dusmeyen kucuk il)
function inside(g) {
  let best = null;
  for (const { b, rings } of partsOf(g)) for (let k = 1; k < 8; k++) {
    const y = b[1] + ((b[3] - b[1]) * k) / 8;
    const xs = [];
    for (const r of rings) for (let i = 1; i < r.length; i++) {
      const [p, q] = [r[i - 1], r[i]];
      if ((p[1] > y) !== (q[1] > y)) xs.push(((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]) + p[0]);
    }
    xs.sort((m, n) => m - n);
    for (let i = 0; i + 1 < xs.length; i += 2) if (!best || xs[i + 1] - xs[i] > best.w) best = { w: xs[i + 1] - xs[i], at: [(xs[i] + xs[i + 1]) / 2, y] };
  }
  return best ? best.at : polys(g)[0][0][0];
}

let linked = false;
function linkWeights() {
  if (linked) return;
  const { iller } = read('il-payi.json');
  linkLandWeights(Object.fromEntries(Object.entries(iller).flatMap(([c, l]) => Object.entries(l).map(([k, w]) => [`${c}-${k}`, w.map((v) => v / 1e5)]))));
  linked = true;
}
const cache = new Map();
const geoms = new Map(); // koken -> Map(il kodu -> sinir), landPoints(koken).codes sirasiyla
// Kokenin agirligi olan illeri. Noktalari kurmaz: birligin hangi ilde durdugu noktasiz bulunur (SPEC-v47 D4)
export function provinceGeoms(origin) {
  if (!geoms.has(origin)) {
    linkWeights();
    geoms.set(origin, new Map(shapesOf(origin).filter((p) => provinceWeight(p.code)).map((p) => [p.code, p.geom])));
  }
  return geoms.get(origin);
}
// Ilin siniri
export function provinceGeom(code) {
  const origin = Object.hasOwn(BASE_OWNER_PROVINCES, code) ? BASE_OWNER_PROVINCES[code] : provinceCountry(code);
  return (origin && provinceGeoms(origin).get(code)) || null;
}

// { x, y, n, g: Float64Array, prov, codes, total: [kisi, $], box }. n ve g: noktanin kokenin resmi nufusundaki ve GSYIH'sindeki payi (toplam 1).
// total resmi degerler; resmi degeri olmayan ulkede yerlesimlerden kaba olcek (yalniz kokenler arasi oran icin). Ili olmayan kodda null
// base: komitenin sinir tabani. Eski tabanin (countries-50m) sadelesmis siniri il verisinin kiyisini ve kucuk adalarini disarida birakir: orada
// kalan nokta ulkenin eski tabandaki en yakin yerine alinir, dokunulmamis ulke yine butun sayilir
export function landPoints(origin, base = BORDER_BASE_IL) {
  if (base === BORDER_BASE_IL) return ownPoints(origin);
  const key = `${origin}|${base}`;
  if (cache.has(key)) return cache.get(key);
  const p = ownPoints(origin);
  const g = p && baseOf(base).get(origin);
  const out = g ? { ...p, x: p.x.slice(), y: p.y.slice() } : p;
  if (g) {
    for (let i = 0; i < out.x.length; i++) if (!geomHasPoint(g, out.x[i], out.y[i])) [out.x[i], out.y[i]] = ashore(g, out.x[i], out.y[i], Infinity) || inside(g);
    out.box = boxOf(out.x, out.y);
  }
  cache.set(key, out);
  return out;
}
const boxOf = (x, y) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < x.length; i++) { if (x[i] < b[0]) b[0] = x[i]; if (y[i] < b[1]) b[1] = y[i]; if (x[i] > b[2]) b[2] = x[i]; if (y[i] > b[3]) b[3] = y[i]; }
  return b;
};
function ownPoints(origin) {
  if (cache.has(origin)) return cache.get(origin);
  linkWeights();
  const list = provincesOf(origin).filter((p) => provinceWeight(p.code));
  const cell = list.reduce((n, p) => n + p.km2, 0) / TARGET; // km2
  const sum = list.reduce((m, p) => { const w = provinceWeight(p.code); return [m[0] + w[0], m[1] + w[1]]; }, [0, 0]);
  const pts = [];
  list.forEach((p, i) => {
    const w = provinceWeight(p.code).map((v, k) => (sum[k] > 0 ? v / sum[k] : 0));
    const grid = [];
    const step = Math.sqrt(Math.min(cell, p.km2 / TOWN)) / 111.2;
    for (const { b, rings } of partsOf(p.geom)) {
      const part = { type: 'Polygon', coordinates: rings };
      for (let y = Math.ceil(b[1] / step) * step; y < b[3]; y += step) {
        const sx = step / Math.max(0.05, Math.cos(y * rad));
        for (let x = Math.ceil(b[0] / sx) * sx; x < b[2]; x += sx) if (geomHasPoint(part, x, y)) grid.push([x, y]);
      }
    }
    if (!grid.length) grid.push(inside(p.geom));
    const pop = p.places.reduce((n, q) => n + q.pop, 0);
    for (const q of p.places) {
      const at = q.out ? ashore(p.geom, q.x, q.y) || grid[0] : [q.x, q.y];
      pts.push([...at, w[0] * PLACES * (q.pop / pop), w[1] * PLACES * (q.pop / pop), i]);
    }
    const rest = (pop ? 1 - PLACES : 1) / grid.length;
    for (const [x, y] of grid) pts.push([x, y, w[0] * rest, w[1] * rest, i]);
  });
  const col = (k, out = new Float64Array(pts.length)) => { for (let i = 0; i < out.length; i++) out[i] = pts[i][k]; return out; };
  const row = realData(origin);
  const official = (code) => { const v = row && row.get(code); return v && v[0] > 0 ? v[0] : 0; };
  const people = official('SP.POP.TOTL') || Math.max(1000, 1.5 * list.reduce((n, p) => n + p.places.reduce((m, q) => m + q.pop, 0), 0));
  const x = col(0);
  const y = col(1);
  const out = pts.length ? { x, y, n: col(2), g: col(3), prov: col(4, new Int32Array(pts.length)), codes: list.map((p) => p.code),
    total: [people, official('NY.GDP.MKTP.CD') || people * 1e4], box: boxOf(x, y) } : null;
  cache.set(origin, out);
  return out;
}
