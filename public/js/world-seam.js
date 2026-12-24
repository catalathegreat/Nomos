// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v30: harita 180. meridyende yirtilmaz.
// Saf yardimci (Leaflet ve DOM yok; Node'da test edilir, test/v30-dunya-dikis.test.js). Yalniz CIZIM icindir: saklanan
// koordinat, kayit ve istek degismez.
//
// - wrapLng: boylami -180..180'e sarar (noktadan sorgular: countryAt, provinceAt, baskent).
// - viewShift: parcanin gorunum merkezine en yakin dunya kopyasina kaydirmasi, round((merkez - parcaMerkezi) / 360) * 360.
// - seamPieces: bir geometrinin cizim parcalari. 180'de kesilmis halkalar (Natural Earth: Rusya, Fiji, Cukotka ili)
//   dikissiz birlestirilir: bati yaridaki parca +360 kaydirilir, ortak meridyen kenarlari birbirini goturur (dogrusal,
//   turf'ten hizli; olmazsa turf union yedegi). Boylam genisligi 360 olan parca (Antarktika) uc kopyasinin birlesimi
//   olarak tek parca olur. Sonuc geometri kimligine gore onbellekte (WeakMap): geometri degisince yeni nesne, yeni sonuc.
// - pieceShiftCode / shiftsOfCode: parcanin bu gorunumde cizilecegi kaydirmalar (birincil = merkeze en yakin kopya; ek
//   kopya yalniz o kopya gorunen alana giriyorsa, en cok 3). Kod tek tamsayidir: degisti mi karsilastirmasi ucuz.

// Dikise bu kadar yakin boylam dikis ustunde sayilir (yaklasik 1 km): kesimde ayni kiyinin iki yani tam ayni boylamda
// olmayabilir (Fiji, Taveuni: 50m'de 179,9992, il dosyasinda -179,99). Yalniz cizimde ve yalniz dikise degen parcalarda;
// nokta sorgulari saklanan geometriye bakar.
export const SEAM_EPS = 1e-2;
const SEAM_COPIES = [-360, 0, 360]; // genis parca (Antarktika) kopyalari

// Boylami -180..180'e sarar (180 -> -180; countries-capitals.js ve province-transfer-ui.js'in eski tanimi)
export function wrapLng(lng) {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

// Merkeze en yakin dunya kopyasinin kaydirmasi (360'in kati; -0 yok)
export function viewShift(centerLng, lng) {
  const s = Math.round((centerLng - lng) / 360) * 360;
  return s === 0 ? 0 : s;
}

// Ic ice koordinat dizisinin (GeoJSON coordinates: nokta, cizgi, halka, poligon, coklu) boylam araligi
export function lngRangeOf(coords) {
  let min = Infinity;
  let max = -Infinity;
  const walk = (c) => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number') {
      if (c[0] < min) min = c[0];
      if (c[0] > max) max = c[0];
      return;
    }
    for (const x of c) walk(x);
  };
  walk(coords);
  return [min, max];
}

// Koordinatlari d derece kaydirir (yeni dizi; enlem ve fazladan bilesenler aynen)
export function shiftCoords(coords, d) {
  if (!Array.isArray(coords)) return coords;
  if (typeof coords[0] === 'number') return d ? [coords[0] + d, ...coords.slice(1)] : coords;
  return coords.map((c) => shiftCoords(c, d));
}

function polygonsOf(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  if (geom.type === 'GeometryCollection') return (geom.geometries || []).flatMap(polygonsOf);
  if (geom.type === 'Feature') return polygonsOf(geom.geometry);
  return [];
}

// 180 + 360k cizgisi (dikis) ustunde mi: ustundeyse o cizginin boylami, degilse null
function seamOf(x) {
  const X = 180 + 360 * Math.round((x - 180) / 360);
  return Math.abs(x - X) < SEAM_EPS ? X : null;
}

function ringArea(r) {
  let a = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const p = r[i];
    const q = r[(i + 1) % n];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

function pointInRing(x, y, r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i][0]; const yi = r[i][1]; const xj = r[j][0]; const yj = r[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Acik halka (son nokta ilkin tekrari degil), dikise oturan boylamlar tam dikis degerine cekilir, yon: dis halka saat
// yonunun tersi (alan > 0), delik saat yonu
function openRing(ring, outer, d) {
  let pts = ring.map((c) => {
    const x = c[0] + d;
    const X = seamOf(x);
    return [X === null ? x : X, c[1]];
  });
  if (pts.length > 1) {
    const a = pts[0]; const b = pts[pts.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) pts = pts.slice(0, -1);
  }
  const area = ringArea(pts);
  if ((outer && area < 0) || (!outer && area > 0)) pts.reverse();
  return pts;
}

// Dikis kenarlari birbirini goturen halkalari birlestirir. polys: [[halka...]...] (kaydirilmis). Donus: poligon listesi,
// ortak kenar yoksa 'none', tutarsizlikta null (cagiran turf union'a duser).
export function stitchPolygons(polys) {
  const rings = [];
  for (const p of polys) p.forEach((r, ri) => { if (Array.isArray(r) && r.length >= 3) rings.push(openRing(r, ri === 0, 0)); });
  // dikis kenarlari: X -> [{ ring, i, y1, y2 }]
  const seams = new Map();
  rings.forEach((r, ri) => {
    for (let i = 0, n = r.length; i < n; i++) {
      const a = r[i]; const b = r[(i + 1) % n];
      if (a[1] === b[1]) continue;
      const X = seamOf(a[0]);
      if (X === null || X !== b[0]) continue;
      if (!seams.has(X)) seams.set(X, []);
      seams.get(X).push({ ri, i, y1: a[1], y2: b[1] });
    }
  });
  // her dikis kenarinin kalan alt parcalari (kenarin yonunde): Map 'ri|i' -> [[ya, yb]...]
  const runs = new Map();
  let cancelled = false;
  for (const [X, list] of seams) {
    const ys = [...new Set(list.flatMap((e) => [e.y1, e.y2]))].sort((a, b) => a - b);
    const idx = new Map(ys.map((y, k) => [y, k]));
    const up = new Int32Array(ys.length);
    const down = new Int32Array(ys.length);
    for (const e of list) {
      const lo = idx.get(Math.min(e.y1, e.y2));
      const hi = idx.get(Math.max(e.y1, e.y2));
      const arr = e.y2 > e.y1 ? up : down;
      for (let k = lo; k < hi; k++) arr[k]++;
    }
    for (let k = 0; k < ys.length; k++) if (up[k] > 1 || down[k] > 1) return null; // ayni yandan ortusme: birlesim degil
    for (const e of list) {
      const lo = idx.get(Math.min(e.y1, e.y2));
      const hi = idx.get(Math.max(e.y1, e.y2));
      const ks = [];
      for (let k = lo; k < hi; k++) ks.push(k);
      if (e.y2 < e.y1) ks.reverse();
      const out = [];
      for (const k of ks) {
        const keep = up[k] + down[k] === 1;
        if (!keep) { cancelled = true; continue; }
        const a = e.y2 > e.y1 ? ys[k] : ys[k + 1];
        const b = e.y2 > e.y1 ? ys[k + 1] : ys[k];
        const last = out[out.length - 1];
        if (last && last[1] === a) last[1] = b;
        else out.push([a, b]);
      }
      runs.set(`${e.ri}|${e.i}`, { X, list: out });
    }
  }
  if (!cancelled) return 'none';

  // halkalar zincirlere bolunur: goturulen dikis araliginda zincir kopar
  const closed = [];
  const chains = [];
  rings.forEach((r, ri) => {
    const n = r.length;
    const mine = [];
    let cur = null;
    let broke = false;
    let firstAtStart = false;
    const push = (c) => { if (!cur) { cur = [c]; if (!mine.length && !broke) firstAtStart = true; } else cur.push(c); };
    const cut = () => { if (cur && cur.length > 1) mine.push(cur); cur = null; broke = true; };
    for (let i = 0; i < n; i++) {
      const a = r[i]; const b = r[(i + 1) % n];
      const run = runs.get(`${ri}|${i}`);
      if (!run) { if (!cur) push(a); cur.push(b); continue; }
      for (const [ya, yb] of run.list) {
        if (ya === a[1]) { if (!cur) push(a); cur.push([run.X, yb]); }
        else { cut(); cur = [[run.X, ya], [run.X, yb]]; }
      }
      const lastRun = run.list[run.list.length - 1];
      if (!lastRun || lastRun[1] !== b[1]) cut();
    }
    if (!broke) { closed.push(cur); return; }
    if (cur && cur.length > 1) {
      if (firstAtStart && mine.length) mine[0] = cur.concat(mine[0].slice(1));
      else mine.push(cur);
    }
    chains.push(...mine);
  });

  // zincirler uc uca eklenir (uclar dikis ustunde)
  const key = (c) => `${c[0]},${c[1]}`;
  const byStart = new Map();
  chains.forEach((c, k) => {
    const s = key(c[0]);
    if (!byStart.has(s)) byStart.set(s, []);
    byStart.get(s).push(k);
  });
  const used = new Uint8Array(chains.length);
  for (let k = 0; k < chains.length; k++) {
    if (used[k]) continue;
    used[k] = 1;
    let ring = chains[k].slice();
    let guard = chains.length + 1;
    while (key(ring[ring.length - 1]) !== key(ring[0])) {
      const next = (byStart.get(key(ring[ring.length - 1])) || []).find((j) => !used[j]);
      if (next === undefined || --guard < 0) return null;
      used[next] = 1;
      ring = ring.concat(chains[next].slice(1));
    }
    ring.pop(); // kapanis noktasi asagida yeniden eklenir
    closed.push(ring);
  }

  // ardisik tekrarlar atilir; dis halka (alan > 0) ve delikler ayrilir
  const outers = [];
  const holes = [];
  const same = (p, c) => p[0] === c[0] && p[1] === c[1];
  for (const r0 of closed) {
    const r = [];
    for (const c of r0) if (!r.length || !same(r[r.length - 1], c)) r.push(c);
    while (r.length > 1 && same(r[0], r[r.length - 1])) r.pop();
    if (r.length < 3) continue;
    const a = ringArea(r);
    if (a > 0) outers.push({ r, a });
    else if (a < 0) holes.push(r);
  }
  const before = rings.reduce((s, r) => s + ringArea(r), 0);
  const after = outers.reduce((s, o) => s + o.a, 0) + holes.reduce((s, r) => s + ringArea(r), 0);
  const scale = rings.reduce((s, r) => s + Math.abs(ringArea(r)), 0);
  if (!outers.length || Math.abs(before - after) > 1e-9 * Math.max(1, scale)) return null;
  const out = outers.map((o) => ({ ...o, holes: [] }));
  for (const h of holes) {
    let best = null;
    for (const o of out) {
      if (!pointInRing((h[0][0] + h[1][0]) / 2, (h[0][1] + h[1][1]) / 2, o.r)) continue;
      if (!best || o.a < best.a) best = o;
    }
    if (!best) return null;
    best.holes.push(h);
  }
  const close = (r) => [...r, r[0]];
  return out.map((o) => [close(o.r), ...o.holes.map(close)]);
}

function turfUnion(polys, turf) {
  if (!turf || typeof turf.union !== 'function') return null;
  try {
    const u = turf.union(turf.featureCollection(polys.map((p) => turf.polygon(p))));
    return u ? polygonsOf(u.geometry) : null;
  } catch {
    return null;
  }
}

function makePiece(rings, wide = false) {
  const [minX, maxX] = lngRangeOf(rings[0]);
  return { rings, minX, maxX, center: (minX + maxX) / 2, wide };
}

const pieceCache = new WeakMap();
let stats = { stitched: 0, union: 0, failed: 0, ms: 0 };

// Geometrinin cizim parcalari (onbellekli). opts.turf: yedek birlesim icin turf (varsayilan tarayicidaki global turf).
export function seamPieces(geom, opts = {}) {
  if (!geom || typeof geom !== 'object') return [];
  const hit = pieceCache.get(geom);
  if (hit) return hit;
  const t0 = typeof performance === 'object' ? performance.now() : Date.now();
  const turf = opts.turf || globalThis.turf;
  const plain = [];
  const seamed = [];
  const wide = [];
  for (const p of polygonsOf(geom)) {
    if (!Array.isArray(p) || !Array.isArray(p[0]) || p[0].length < 3) continue;
    const [minX, maxX] = lngRangeOf(p[0]);
    const westX = seamOf(minX);
    const eastX = seamOf(maxX);
    if (westX !== null && eastX !== null && eastX - westX >= 360) { wide.push(p); continue; }
    // dikis kenari olan parca, dikis boylami 180 olacak sekilde kaydirilir (bati yari +360)
    const X = seamEdgeX(p[0]);
    if (X === null) plain.push(makePiece(p));
    else seamed.push({ p, d: 180 - X });
  }
  const out = plain;
  if (seamed.length) {
    const shifted = seamed.map(({ p, d }) => shiftCoords(p, d));
    let res = seamed.length > 1 ? stitchPolygons(shifted) : 'none';
    if (res === null) { res = turfUnion(shifted, turf); if (res) stats.union++; else stats.failed++; } else if (res !== 'none') stats.stitched++;
    if (Array.isArray(res)) for (const p of res) out.push(makePiece(p));
    else for (const { p } of seamed) out.push(makePiece(p));
  }
  for (const p of wide) {
    const copies = SEAM_COPIES.map((d) => shiftCoords(p, d));
    let res = stitchPolygons(copies);
    if (res === null || res === 'none') { res = turfUnion(copies, turf); if (res) stats.union++; else stats.failed++; } else stats.stitched++;
    if (Array.isArray(res)) for (const q of res) out.push(makePiece(q, true));
    else for (const q of copies) out.push(makePiece(q, true));
  }
  stats.ms += (typeof performance === 'object' ? performance.now() : Date.now()) - t0;
  pieceCache.set(geom, out);
  return out;
}

// Dis halkanin dikis kenari (iki ucu ayni dikis boylaminda) varsa o boylam
export function seamEdgeX(ring) {
  for (let i = 0; i + 1 < ring.length; i++) {
    const a = ring[i]; const b = ring[i + 1];
    if (a[1] === b[1]) continue;
    const X = seamOf(a[0]);
    if (X !== null && X === seamOf(b[0])) return X;
  }
  return null;
}

export function seamStats() {
  return { ...stats, ms: Math.round(stats.ms * 10) / 10 };
}

// Gorunum cercevesi: merkez boylami ve (dolgulu) gorunen boylam araligi. pad: haritanin genisligine oranla iki yana
// eklenen pay (canvas renderer padding 0.5 ile ayni: surukleyince dolgu alaninda ek kopya hazir), en cok maxPad derece
// (uzak zoomda 250 derecelik gorunum 750 dereceye cikip her parcayi iki uc kopyaya bolmesin). Leaflet haritasi ya da
// { getCenter, getBounds } veren her nesne.
export function viewFrameOf(map, pad = 0.5, maxPad = Infinity) {
  const center = map.getCenter().lng;
  if (typeof map.getBounds !== 'function') return { center, west: NaN, east: NaN };
  const b = map.getBounds();
  const w = b.getWest();
  const e = b.getEast();
  const p = Math.min((e - w) * pad, maxPad);
  return { center, west: w - p, east: e + p };
}

// Parcanin bu gorunumdeki kaydirmalari tek tamsayida: birincil kopya k (= kaydirma / 360) ve iki ek kopya biti
// (1: k-1, 2: k+1; yalniz gorunen alana giriyorsa). Genis parca yalniz birincil.
export function pieceShiftCode(piece, frame) {
  const s = viewShift(frame.center, piece.center);
  let code = (s / 360 + 64) * 4;
  if (piece.wide || !Number.isFinite(frame.west)) return code;
  if (piece.minX + s - 360 <= frame.east && piece.maxX + s - 360 >= frame.west) code += 1;
  if (piece.minX + s + 360 <= frame.east && piece.maxX + s + 360 >= frame.west) code += 2;
  return code;
}

export function shiftsOfCode(code) {
  const s = (Math.floor(code / 4) - 64) * 360;
  const out = [s === 0 ? 0 : s];
  if (code & 1) out.push(s - 360);
  if (code & 2) out.push(s + 360);
  return out;
}

// Kodun kopyalarindan biri (dolgulu) gorunen alana giriyor mu
export function codeVisible(piece, code, frame) {
  if (!Number.isFinite(frame.west)) return true;
  return shiftsOfCode(code).some((s) => piece.minX + s <= frame.east && piece.maxX + s >= frame.west);
}

// Yeni kod; ama ne eski ne yeni kopya gorunen alana giriyorsa eski kod kalir. Avrupa'da gezinirken dunyanin obur
// ucundaki (merkezin 180 derece uzagindaki) parcalar bir kopyadan otekine gidip gelmez: gorunmeyen parca icin is yok.
export function nextShiftCode(piece, frame, prevCode) {
  const code = pieceShiftCode(piece, frame);
  if (prevCode === undefined || code === prevCode) return code;
  if (!codeVisible(piece, prevCode, frame) && !codeVisible(piece, code, frame)) return prevCode;
  return code;
}

// Tek seferlik cizim (onizleme katmanlari, L.geoJSON): geometrinin cizim parcalari bu gorunumun kopyalarina kaydirilmis
// tek MultiPolygon. Saklanmaz, kayda gitmez.
export function seamPlacedGeometry(geom, frame, opts = {}) {
  const coordinates = [];
  for (const p of seamPieces(geom, opts)) for (const s of pieceShifts(p, frame)) coordinates.push(shiftCoords(p.rings, s));
  return { type: 'MultiPolygon', coordinates };
}

// Kisayol: parcanin bu gorunumde cizilecegi kaydirmalar (birincil ilk)
export function pieceShifts(piece, frame) {
  return shiftsOfCode(pieceShiftCode(piece, frame));
}

// ---------------------------------------------------------------- kesik bicimli oge (SPEC-v30 duzeltme 2)
// Haritadaki bir cokgen oge de Natural Earth kesimini tasiyabilir: Rusya'dan bolunen ya da toprak/il aktarmayla kurulan yeni
// devletin geometrisi Cukotka'yi -180..-169 ve 170..180 diye iki parcada saklar. Oge tek kaydirmayla cizilir (render.js);
// boylam araligi -180..180 olan kesik geometrinin merkezi 0 cikar ve parcalar dunyanin iki ucunda kalir. Cizim icin:
// - seamOffsets: her poligon parcasinin sabit ofseti (seamPieces ile ayni kural: dikis kenari X olan parca 180 - X kadar,
//   yani bati yari +360; genis parca 0). Dikise degmeyen parca (Cukotka kiyisindaki adalar, -172'de) dikise degen
//   parcalarin kaydirilmis boylam araligina en yakin kopyasina (0, +-360; esitlikte 0): adalar anakarayla ayni kopyada
//   kalir, uzaktaki parca (Rusya + Avrupa birlesiminde Avrupa) yerinde. Hic ofset yoksa null.
// - seamDrawGeometry: ogenin cizim geometrisi (MultiPolygon): dikise degen parcalar seamPieces ile dikissiz birlesik,
//   birlesmeyen parcalar kendi ofsetiyle kaydirilmis. Kesik degilse null (oge saklandigi gibi cizilir). Saklanmaz, kayda
//   gitmez; geometri kimligine gore onbellekte.
const offCache = new WeakMap();
export function seamOffsets(geom) {
  if (!geom || typeof geom !== 'object' || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) return null;
  if (offCache.has(geom)) return offCache.get(geom);
  let out = null;
  const polys = polygonsOf(geom);
  const loose = []; // dikise degmeyen parcalar: [k, merkez]
  let lo = Infinity;
  let hi = -Infinity;
  polys.forEach((p, k) => {
    if (!Array.isArray(p) || !Array.isArray(p[0]) || p[0].length < 3) return;
    const [minX, maxX] = lngRangeOf(p[0]);
    const westX = seamOf(minX);
    const eastX = seamOf(maxX);
    if (westX !== null && eastX !== null && eastX - westX >= 360) return; // genis parca
    const X = seamEdgeX(p[0]);
    if (X === null) { loose.push([k, (minX + maxX) / 2]); return; }
    const d = 180 - X;
    if (minX + d < lo) lo = minX + d;
    if (maxX + d > hi) hi = maxX + d;
    if (!d) return;
    if (!out) out = new Array(polys.length).fill(0);
    out[k] = d;
  });
  if (out) {
    const gap = (x) => (x < lo ? lo - x : x > hi ? x - hi : 0);
    for (const [k, c] of loose) {
      let best = 0;
      for (const d of [360, -360]) if (gap(c + d) < gap(c + best)) best = d;
      out[k] = best;
    }
  }
  offCache.set(geom, out);
  return out;
}

const drawCache = new WeakMap();
export function seamDrawGeometry(geom, opts = {}) {
  const offs = seamOffsets(geom);
  if (!offs) return null;
  const hit = drawCache.get(geom);
  if (hit) return hit;
  const polys = polygonsOf(geom);
  const index = new Map(polys.map((p, k) => [p, k]));
  const coordinates = [];
  for (const piece of seamPieces(geom, opts)) {
    const k = index.get(piece.rings);
    coordinates.push(k === undefined ? piece.rings : shiftCoords(piece.rings, offs[k]));
  }
  const out = { type: 'MultiPolygon', coordinates };
  drawCache.set(geom, out);
  return out;
}

// ---------------------------------------------------------------- dar aralik (v49 H-3, H-4, P-8)
// 180'in iki yanina dusen ogeler (179 ile -179) ya da baska dunya kopyasinda saklananlar (35 ile 395) ortalanirken, sigdirilirken
// ve yapistirilirken yan yana sayilir. spans: [[bati, dogu] | null]. Her aralik 360'in kati kaydirilir; secilen yerlesim toplam
// genisligi en dar olandir (en genis bosluk disarida kalir). Donus: { shifts (null yerine 0), lo, hi } ya da gecerli aralik yoksa null.
export function tightShifts(spans) {
  const shifts = spans.map(() => 0);
  const rows = [];
  spans.forEach((s, i) => {
    if (!s || !Number.isFinite(s[0]) || !Number.isFinite(s[1])) return;
    const c = (s[0] + s[1]) / 2;
    const d = Math.abs(c) > 180 ? viewShift(0, c) : 0;
    rows.push({ i, lo: s[0] + d, hi: s[1] + d, d });
  });
  if (!rows.length) return null;
  rows.sort((a, b) => a.lo - b.lo);
  const first = rows[0].lo;
  let reach = rows[0].hi;
  let cut = 0;
  let gap = -Infinity;
  for (let k = 1; k < rows.length; k++) {
    if (rows[k].lo - reach > gap) { gap = rows[k].lo - reach; cut = k; }
    if (rows[k].hi > reach) reach = rows[k].hi;
  }
  if (gap <= first + 360 - reach) cut = 0; // dikisi asmadan duran yerlesim en az o kadar dar
  for (let k = 0; k < cut; k++) { rows[k].d += 360; rows[k].lo += 360; rows[k].hi += 360; }
  let lo = Infinity;
  let hi = -Infinity;
  for (const r of rows) { lo = Math.min(lo, r.lo); hi = Math.max(hi, r.hi); }
  const c = (lo + hi) / 2;
  const back = c > 180 ? -360 : 0;
  for (const r of rows) shifts[r.i] = r.d + back;
  return { shifts, lo: lo + back, hi: hi + back };
}
