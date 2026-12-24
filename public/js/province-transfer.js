// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Il aktarmanin saf geometrisi (docs/SPEC-v29.md 4.1).
// Tarayicida turf global (/vendor/turf), Node testinde globalThis.turf = @turf/turf. Baska modul ice aktarmaz: Node'da
// dogrudan sinanir (test/v29-il-aktar-geo.test.js), countries.js disa aktarimlarina eklenmez.
//
// Islem: bir ya da birden cok il tek aliciya. Ilin geometrisi il dosyasindaki poligondur (kodu ve adi degismez).
//   veren(ler) = ilin bugun icinde kaldigi her ulke ve devlet (il elle bolunmusse hepsi), veren' = veren - il
//   alici' = alici ∪ (il ∩ verenler)   (ilin hicbir verende olmayan kismi, or. denize kalan, tasinmaz)
// Yeni tabanda (ulke = illerinin birlesimi) kenarlar ortak koselerden gectigi icin sonuc kirintisizdir; yine de her
// aktarimda denetim yapilir ve dusen denetimde sonuc verilmez (sessiz duzeltme yok):
//   alan korunumu   : once ve sonra toplam alan farki < 0,01 km2 ya da toplamin %0,001'i. Onceden var olan (veriden
//                     miras) ortusme birlesimde bir kez sayilir; bu fark hesaba katilir (excess).
//   kirinti / delik : yeni olusan 0,05 km2 altinda parca ya da delik yok (ilin kendi adaciklari ve delikleri sayilmaz). SPEC-v46 K7: bolme cizgisi
//                     ile il sinirinin arasinda kalan kirinti ret nedeni degildir: ile degen aliciya katilir, otekiler atilir, alicida acilan
//                     kirinti delik dolar (absorb); eski kayittaki bozuk sinir da boyle temizlenir
//   ortusme         : verenin yeni geometrisinde ilin alanindan bir sey kalmaz (alici ile veren arasinda yeni ortusme yok)
// Veriden miras ortusme (il dosyalarinin kendisinde, komsu ulkelerin illeri arasinda; 50m'de yok), v29 dogrulamasinda 1 m2
// ustu dort yer: RUS-LVA 0,1705 km2 (RUS-2335 / LVA-5743, LVA-5744), CHN-MAC 0,1497 km2 (CHN-1180 / MAC-X0), CYN-CYP
// 0,0386 km2 (CYN-X0 / CYP-3466), BOL-ARG 0,0097 km2. CYN-CYP ve RUS-LVA'da birlesim alani 0 m2 olan dejenere bir delik de
// uretir; cleanPolys onu atar.
// Hesap cok parcali ulkede yalniz ilin kutusuna degen parcalarda yapilir (Kanada 412, Rusya 217 halka); obur parcalar
// aynen geri eklenir ve alan denetimine girmez (degismezler). Alicida da ayni: birlesime yalniz alicinin yakin
// parcalarina degebilen il parcalari girer (duzeltme 3, dogrulama K3). v34: "degebilir" kutu penceresi yerine sinir
// yakinligiyla (mayTouch) sinanir; fark, kesisim ve alici birlesimine yalniz gercekten degebilen parcalar girer (Nunavut
// -> Gronland: 224 parcanin hicbiri Gronland'a degmez; en agir aktarimlar ~%35-45 kisaldi). Degmeyen parcalar polyclip'ten
// gecmedigi icin kendi halka baslangici ve sirasiyla doner (geometri ayni). Ile degmeyen parca uzak parcalar gibi ham
// kalir: elle cizilmis devlette kendi icinde ortusen ya da kendini kesen, ile degmeyen bir parca eskiden polyclip'te
// normallesip alan denetimini dusurdugu icin aktarimi reddettirirdi; artik dokunulmadan kalir (v34 inceleme K4).

const turfOf = () => globalThis.turf;

export const CRUMB_M2 = 5e4; // 0,05 km2: bundan kucuk yeni parca ya da delik kirintidir
export const AREA_TOL_M2 = 1e4; // 0,01 km2
export const AREA_TOL_REL = 1e-5; // %0,001
export const GIVER_MIN_M2 = 1e6; // bir ilin 1 km2'den (ve o ilin yarisindan) azi bir ulkedeyse o ulke o il icin veren sayilmaz
// (veriden miras ortusme). Esik IL BASINA: cok ilde birlesik alan kullanilmaz (v29 dogrulama K-A).
export const WHOLE_SLACK_M2 = 1e6; // verende 1 km2'den (ve alaninin binde birinden) az kalirsa tamami gider (Toprak aktar kurali)
export const MAX_POSITIONS = 200000;
const MIN_PART_M2 = 1; // 1 m2 altindaki parcalar atilir (countries-geo.js fromPolygons ile ayni)
const WINDOW_PAD = 0.01; // derece: kesisim penceresi ilin kutusundan bu kadar genis

// ---------------------------------------------------------------- kucuk yardimcilar

export function polygonsOf(geom) {
  if (!geom) return [];
  if (geom.type === 'Feature') return polygonsOf(geom.geometry);
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  if (geom.type === 'GeometryCollection') return geom.geometries.flatMap(polygonsOf);
  return [];
}

export function geomOf(list) {
  const polys = (list || []).filter((p) => Array.isArray(p) && p.length && Array.isArray(p[0]) && p[0].length >= 4);
  if (!polys.length) return null;
  return polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
}

function ringBox(ring) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const c of ring) {
    if (c[0] < x0) x0 = c[0]; if (c[0] > x1) x1 = c[0];
    if (c[1] < y0) y0 = c[1]; if (c[1] > y1) y1 = c[1];
  }
  return [x0, y0, x1, y1];
}

const hit = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const shiftBox = (b, d) => [b[0] + d, b[1], b[2] + d, b[3]];

function shiftCoords(c, d) {
  if (typeof c[0] === 'number') return [c[0] + d, c[1]];
  return c.map((x) => shiftCoords(x, d));
}

// turf.area kenarin yalniz iki ucuna bakar: uzun bolme cizgisi bir il icin kesilince ulkenin olculen alani oynar ve denetim cizgi boyundaki illeri
// "alan" diye reddeder. lineExact (SPEC-v46 K7, yalniz ret yinelenirken) kenar boyunca tam integral alir: duz kenara eklenen nokta sonucu degistirmez
let lineExact = false;
const RAD = Math.PI / 180;
const EARTH_M = 6371008.8; // turf ile ayni yaricap
function exactRing(r) {
  let sum = 0;
  for (let i = 1; i < r.length; i++) {
    const h = ((r[i][1] - r[i - 1][1]) * RAD) / 2;
    sum += (r[i][0] - r[i - 1][0]) * RAD * Math.sin(((r[i][1] + r[i - 1][1]) * RAD) / 2) * (h ? Math.sin(h) / h : 1);
  }
  return Math.abs(sum) * EARTH_M * EARTH_M;
}
function polyArea(p) {
  if (lineExact) return p.reduce((a, r, i) => (i ? a - exactRing(r) : exactRing(r)), 0);
  try { return turfOf().area({ type: 'Polygon', coordinates: p }); } catch { return 0; }
}

function ringArea(r) { return polyArea([r]); }

export function areaOfPolys(list) {
  let a = 0;
  for (const p of list) a += polyArea(p);
  return a;
}

export function areaOf(geom) {
  return areaOfPolys(polygonsOf(geom));
}

function countPositions(c) {
  if (!Array.isArray(c)) return 0;
  if (typeof c[0] === 'number') return 1;
  let n = 0;
  for (const x of c) n += countPositions(x);
  return n;
}

// 1 m2 altindaki parcalar ve delikler ile 4 noktadan kisa halkalar atilir. Delik de parca gibi temizlenir: veriden miras
// ortusme yerinde (CYN-CYP, RUS-LVA) polyclip birlesimi alani 0 m2 olan dejenere bir delik uretir; o delik kirinti sayilip
// dogal aktarimi reddettiriyordu (v29 dogrulama K-1).
function cleanPolys(list) {
  const out = [];
  for (const p of list) {
    if (!Array.isArray(p) || !p.length || !Array.isArray(p[0]) || p[0].length < 4) continue;
    const rings = p.filter((r, i) => Array.isArray(r) && r.length >= 4 && (i === 0 || ringArea(r) >= MIN_PART_M2));
    if (ringArea(rings[0]) < MIN_PART_M2) continue;
    out.push(rings);
  }
  return out;
}

// polyclip islemleri (turf 7.4 polyclip-ts sarmalayicilari). Sonuc: poligon listesi
function clip(kind, a, others) {
  const T = turfOf();
  if (!geomOf(a)) return [];
  const fc = T.featureCollection([T.feature(geomOf(a)), ...others.map((o) => T.feature(o))]);
  const res = kind === 'union' ? T.union(fc) : kind === 'difference' ? T.difference(fc) : T.intersect(fc);
  return res ? polygonsOf(res.geometry) : [];
}

// Parca listesini polyclip ile normallestirir (kendini kesen halka ve ortusen parca tek gecerli geometri olur). Her parca
// kendisiyle birlestirilir: turf union en az iki geometri ister.
function normPolys(list) {
  if (!list.length) return [];
  return cleanPolys(clip('union', [list[0]], list.map((p) => geomOf([p]))));
}

// Nokta halkanin icinde mi (isin atma; sinirdaki nokta icinde ya da disinda sayilabilir, burada fark etmez)
function inRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]; const b = ring[j];
    if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

// Iki dis halka ortusuyor mu (birinin bir kosesi otekinin icinde). Veride kendi parcalari ortusen illerde (Sind, Para...)
// parcalar kismen ust uste biner, koseleri birbirinin icine duser. Yalniz cizgi cizgiye dokunan ayrik parcalar ve
// koseleri disarida kalan capraz ortusme (veride yok) ortusme sayilmaz; dokunan ayrik parcanin birlesmemesi zararsizdir.
// Yalniz otekinin kutusuna dusen koseler sinanir (hiz: Nunavut'ta kutulari cakisan yuzlerce ada cifti).
const inBox = (pt, bx) => pt[0] >= bx[0] && pt[0] <= bx[2] && pt[1] >= bx[1] && pt[1] <= bx[3];
function ringsOverlap(a, ab, b, bb) {
  for (const pt of a) if (inBox(pt, bb) && inRing(pt, b)) return true;
  for (const pt of b) if (inBox(pt, ab) && inRing(pt, a)) return true;
  return false;
}

// Bir parca listesinin kendi icindeki birlesimi (ortusen parcalar tek parca olur). Tek parcada birlesim gerekmez.
function unionParts(list) {
  if (list.length < 2) return cleanPolys(list);
  return cleanPolys(clip('union', [list[0]], list.slice(1).map((p) => geomOf([p]))));
}

// 0,05 km2 altindaki parca ve delik sayisi
function smallCounts(list) {
  let parts = 0;
  let holes = 0;
  for (const p of list) {
    if (polyArea(p) < CRUMB_M2) parts++;
    for (let i = 1; i < p.length; i++) if (ringArea(p[i]) < CRUMB_M2) holes++;
  }
  return { parts, holes };
}

// Yeni kucuk parcalar (known'da olmayanlar) ayrilir: { keep, crumbs }
function splitCrumbs(list, known) {
  const keys = new Set(known.filter((p) => polyArea(p) < CRUMB_M2).map(polyKey));
  const small = (p) => polyArea(p) < CRUMB_M2 && !keys.has(polyKey(p));
  return { keep: list.filter((p) => !small(p)), crumbs: list.filter(small) };
}
// Yeni kucuk delikler dolar: { polys, area }
function fillCrumbs(list, known) {
  const keys = new Set(known.flatMap((p) => p.slice(1)).map(ringKey));
  let area = 0;
  const polys = list.map((p) => p.filter((r, i) => {
    if (!i || ringArea(r) >= CRUMB_M2 || keys.has(ringKey(r))) return true;
    area += ringArea(r);
    return false;
  }));
  return { polys, area };
}

// Kutuya kirpma (Sutherland-Hodgman, halka halka): yalniz kesisim ve alan olcumu icin pencere. Ic bukey halkada kutu
// kenari boyunca sifir genislikli koprular kalabilir; polyclip bunlari cozer, alan degismez. Fark (difference) icin
// kullanilmaz: verenin yeni geometrisi her zaman tam parcalardan hesaplanir.
function clipRing(ring, box) {
  let pts = ring.slice(0, -1);
  const edges = [
    [(p) => p[0] >= box[0], (a, b) => { const k = (box[0] - a[0]) / (b[0] - a[0]); return [box[0], a[1] + k * (b[1] - a[1])]; }],
    [(p) => p[0] <= box[2], (a, b) => { const k = (box[2] - a[0]) / (b[0] - a[0]); return [box[2], a[1] + k * (b[1] - a[1])]; }],
    [(p) => p[1] >= box[1], (a, b) => { const k = (box[1] - a[1]) / (b[1] - a[1]); return [a[0] + k * (b[0] - a[0]), box[1]]; }],
    [(p) => p[1] <= box[3], (a, b) => { const k = (box[3] - a[1]) / (b[1] - a[1]); return [a[0] + k * (b[0] - a[0]), box[3]]; }],
  ];
  for (const [inside, cut] of edges) {
    if (!pts.length) break;
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length];
      const b = pts[i];
      const ia = inside(a);
      const ib = inside(b);
      if (ib) {
        if (!ia) out.push(cut(a, b));
        out.push(b);
      } else if (ia) out.push(cut(a, b));
    }
    pts = out;
  }
  if (pts.length < 3) return null;
  return [...pts, pts[0]];
}

export function clipToBox(list, box) {
  const out = [];
  for (const p of list) {
    const b = ringBox(p[0]);
    if (!hit(b, box)) continue;
    if (b[0] >= box[0] && b[2] <= box[2] && b[1] >= box[1] && b[3] <= box[3]) { out.push(p); continue; }
    const outer = clipRing(p[0], box);
    if (!outer || ringArea(outer) < MIN_PART_M2) continue;
    const holes = [];
    for (let i = 1; i < p.length; i++) {
      const h = clipRing(p[i], box);
      if (h && h.length >= 4) holes.push(h);
    }
    out.push([outer, ...holes]);
  }
  return out;
}

function boxOfPolys(list, pad = 0) {
  let b = null;
  for (const p of list) {
    const r = ringBox(p[0]);
    b = b ? [Math.min(b[0], r[0]), Math.min(b[1], r[1]), Math.max(b[2], r[2]), Math.max(b[3], r[3])] : r;
  }
  return b ? [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad] : null;
}

// Poligonun sirasiz anahtari: halkalarin kose kumeleri (baslangic noktasi ve yon farki onemsiz). Yeni tabanda ulkenin bir
// adasi ilin adasiyla ayni koselerden olusur.
function ringKey(r) {
  const pts = [];
  for (let i = 0; i < r.length - 1; i++) pts.push(`${r[i][0]},${r[i][1]}`);
  return pts.sort().join(';');
}

function polyKey(p) {
  return [ringKey(p[0]), ...p.slice(1).map(ringKey).sort()].join('|');
}

// v34: iki poligonun sinirlari yakin mi. Segment kutulari TPAD kadar genisletilip x'e gore supurulerek karsilastirilir;
// yalniz iki poligonun kutularinin ortak bolgesine dusen segmentlere bakilir. Tutucu: degen (ortak kose, ortak kenar,
// kesisen) segmentler her zaman yakin sayilir; kutulari yakin ama gercekte degmeyenler de yakin sayilabilir.
const TPAD = 1e-9;
function segsIn(poly, box) {
  const out = [];
  for (const r of poly) {
    for (let i = 0; i < r.length - 1; i++) {
      const a = r[i]; const b = r[i + 1];
      const x0 = a[0] < b[0] ? a[0] : b[0]; const x1 = a[0] < b[0] ? b[0] : a[0];
      const y0 = a[1] < b[1] ? a[1] : b[1]; const y1 = a[1] < b[1] ? b[1] : a[1];
      if (x0 <= box[2] && x1 >= box[0] && y0 <= box[3] && y1 >= box[1]) out.push([x0, y0, x1, y1]);
    }
  }
  return out;
}
function boundaryNear(pa, ba, pb, bb) {
  const box = [Math.max(ba[0], bb[0]) - TPAD, Math.max(ba[1], bb[1]) - TPAD, Math.min(ba[2], bb[2]) + TPAD, Math.min(ba[3], bb[3]) + TPAD];
  if (box[0] > box[2] || box[1] > box[3]) return false;
  const A = segsIn(pa, box);
  if (!A.length) return false;
  const B = segsIn(pb, box);
  if (!B.length) return false;
  const ev = [];
  for (const s of A) ev.push([s, 0]);
  for (const s of B) ev.push([s, 1]);
  ev.sort((u, v) => u[0][0] - v[0][0]);
  const act = [[], []];
  for (const [s, t] of ev) {
    const o = act[1 - t];
    let w = 0;
    for (let i = 0; i < o.length; i++) {
      const q = o[i];
      if (q[2] + TPAD < s[0]) continue; // sonraki segmentlerin hicbirine yetmez
      o[w++] = q;
      if (q[1] <= s[3] + TPAD && q[3] + TPAD >= s[1]) return true;
    }
    o.length = w;
    act[t].push(s);
  }
  return false;
}
// v34: iki poligon degebilir ya da ortusebilir mi (tutucu). Sinirlar yakin degilse ya ayriktirlar ya biri obrunun
// icindedir; ikincisi birer kosenin obrunun dis halkasinda olup olmadigiyla anlasilir (kose sinirdan uzak: isin atma
// guvenilir). false ise kesisim alani sifirdir: fark ve birlesim parcayi degistirmez, kesisime katkisi yoktur.
function mayTouch(pa, ba, pb, bb) {
  if (!hit(ba, bb)) return false;
  if (boundaryNear(pa, ba, pb, bb)) return true;
  return insideAny(pa[0][0], pb[0]) || insideAny(pb[0][0], pa[0]);
}

// Nokta halkanin sarim sayisi (sifir-olmayan sarim kurali; polyclip bunu kullanir). Kendini kesen, elle cizilmis halkada
// iki kez sarilan bolge cift-tek kuralina gore dista, sarim kuralina gore ictedir (v34 inceleme K2).
function winding(pt, ring) {
  let w = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j]; const b = ring[i];
    const cross = (b[0] - a[0]) * (pt[1] - a[1]) - (pt[0] - a[0]) * (b[1] - a[1]);
    if (a[1] <= pt[1]) { if (b[1] > pt[1] && cross > 0) w++; } else if (b[1] <= pt[1] && cross < 0) w--;
  }
  return w;
}
// Tutucu icerme: iki kuraldan biri icerde derse icerde (yanlis pozitif yalniz polyclip'e eskisi gibi girdi demek)
const insideAny = (pt, ring) => inRing(pt, ring) || winding(pt, ring) !== 0;

// list ∩ il, ilin her parcasi icin ayri pencerede (cok adali ilde buyuk anakarayi her parca icin kutuya kirpar).
// Ilin parcalari birbirine degmedigi icin sonuc parcalari da ortusmez.
// v34: penceredeki parcalardan il parcasina degemeyenler (mayTouch) atilir. Il parcasi kirpilmaz: kirpma kutu kenarini
// kesen il kenarlarina yeni uc nokta verir, polyclip'in kesisim koseleri son basamakta kayar ve veren ile alici ortak
// sinirda koseyi birebir paylasmaz (v34 inceleme K1; kazanci olcum gurultusu icindeydi).
function intersectByParts(list, provPolys) {
  const out = [];
  for (const p of provPolys) {
    const pb = ringBox(p[0]);
    const w = clipToBox(list, boxOfPolys([p], WINDOW_PAD)).filter((q) => mayTouch(q, ringBox(q[0]), p, pb));
    if (w.length) out.push(...clip('intersect', w, [{ type: 'Polygon', coordinates: p }]));
  }
  return out;
}

// ---------------------------------------------------------------- tarafin ile degen parcalari

// Ilin kutulari ve 360 derece kaydirilmis kopyalari: { box, d }
function provinceBoxes(polys) {
  const out = [];
  for (const p of polys) {
    const b = ringBox(p[0]);
    for (const d of [0, 360, -360]) out.push({ box: shiftBox(b, d), d });
  }
  return out;
}

// Tarafin ilin kutularina degen parcalari (near), degmeyenler (far) ve hangi kaydirmalarin degdigi (shifts)
function splitNear(geom, boxes) {
  const near = [];
  const far = [];
  const shifts = new Set();
  for (const p of polygonsOf(geom)) {
    const b = ringBox(p[0]);
    let any = false;
    for (const x of boxes) {
      if (hit(b, x.box)) { any = true; shifts.add(x.d); }
    }
    (any ? near : far).push(p);
  }
  return { near, far, shifts: [...shifts] };
}

// Ilin verilen kaydirmalardaki kopyalari tek geometri (kopyalar 360 derece arali, birbirine degmez)
function provinceCopies(polys, shifts) {
  const out = [];
  for (const d of shifts) for (const p of polys) out.push(d ? shiftCoords(p, d) : p);
  return geomOf(out);
}

// Parcayi alicinin cercevesine hizala. Alici 180. meridyenin otesine tasan bir cercevedeyse (or. 170..190 kaydirilmis
// devlet) her parca en yakin 360 derece kopyasina tasinir; degilse parca olagan cerceveye (-180..180) getirilir.
function alignPolys(list, refGeom) {
  const T = turfOf();
  const rb = refGeom ? T.bbox(refGeom) : null;
  const shifted = rb && (rb[0] < -180 || rb[2] > 180);
  const c = shifted ? (rb[0] + rb[2]) / 2 : 0;
  return list.map((p) => {
    const b = ringBox(p[0]);
    const mid = (b[0] + b[2]) / 2;
    const k = shifted ? Math.round((c - mid) / 360) : mid > 180 ? -1 : mid < -180 ? 1 : 0;
    return k ? shiftCoords(p, k * 360) : p;
  });
}

// ---------------------------------------------------------------- asil islem

// Ilin (illerin) birlesik poligon listesi. Tek ilde il dosyasindaki poligon aynen kullanilir.
export function provincePolys(provinces) {
  const geoms = provinces.map((p) => p.geom).filter(Boolean);
  if (!geoms.length) return [];
  if (geoms.length === 1) return polygonsOf(geoms[0]);
  const T = turfOf();
  const u = T.union(T.featureCollection(geoms.map((g) => T.feature(g))));
  return u ? polygonsOf(u.geometry) : [];
}

// Il aktarma hesabi ve denetimi.
//   provinces: [{ code, geom }]   aktarilacak iller (geom: il dosyasindaki geometri)
//   sides    : [{ key, geom }]    haritadaki toprak sahipleri (kaldirilmamis ulkeler ve devlet ogeleri, etkin geometri)
//   receiver : { key, geom }      alici; geom null ise yeni devlet ya da haritadan kalkmis ulke (yalniz il(ler)den olusur)
//   unheld   : il kodlari dizisi (ya da true: hepsi). Listedeki il hicbir tarafin topraginda degilse aliciya tamamen eklenir
//              (veren yok). Il basina: yalniz kayitli sahibi silinmis bir devlet ogesi olan il icin istenir (v29 dogrulama
//              K-4 ve K-A); Spratly gibi hic sahibi olmayan il icin istenmez, 'nogiver' kalir.
// Her il AYRI degerlendirilir (K-A): bir taraf, bir ilin en az min(1 km2, o ilin yarisi) kadarini tutuyorsa o il icin
// verendir. Secili illerden biri hicbir verenden alinamiyor ve unheld da degilse aktarim butunuyle reddedilir; `failed`
// hangi ilin neden ('nogiver': hicbir tarafta degil, 'self': zaten alicida) aktarilamadigini soyler.
// Donus: { ok: true, givers: [{ key, geom, whole, area }], receiverGeom, area, moved: [kod], unheld: [kod], check }
//        (unheld: verensiz, tamamen eklenen iller)
//        { ok: false, why, failed?: [{ code, why }], ... }
//        why: 'empty' | 'nogiver' | 'self' | 'size' | 'area' | 'crumb' | 'overlap' | 'geometry'
export function transferProvinces(input) {
  const r = transferOnce(input);
  if (r.why !== 'crumb' && r.why !== 'area') return r;
  // kirintisiz sonuc, tam alan olcusuyle: hesap yalniz ret yerine yinelenir, gecen aktarim hic degismez
  lineExact = true;
  try {
    const clean = transferOnce(input, true);
    return clean.ok ? clean : r;
  } finally {
    lineExact = false;
  }
}
function transferOnce({ provinces, sides, receiver, unheld = false }, absorb = false) {
  const T = turfOf();
  const recvKey = receiver ? receiver.key : null;
  const list = (provinces || []).filter((p) => p && p.geom);
  let P;
  try { P = provincePolys(list); } catch (e) { return { ok: false, why: 'geometry', error: String((e && e.message) || e) }; }
  if (!P.length) return { ok: false, why: 'empty' };
  // il basina parcalar, alan ve veren esigi
  const per = list.map((p) => {
    const polys = polygonsOf(p.geom);
    const area = areaOfPolys(polys);
    return { code: p.code, polys, area, min: Math.min(GIVER_MIN_M2, area * 0.5), held: false };
  });
  const single = per.length === 1;
  const unheldSet = unheld === true ? new Set(per.map((x) => x.code)) : new Set(Array.isArray(unheld) ? unheld : []);
  const boxes = provinceBoxes(P);
  // parca listesinin her ilde kalan alani (tek ilde parca alaninin tamami)
  const perArea = (pieceList, total) => (single ? [total] : per.map((x) => heldArea(pieceList, x.polys)));
  const givers = [];
  // ilin bir parcasiyla birebir ayni olan taraf parcasi (yeni tabanda il adasi = ulke adasi) polyclip'e girmeden parca olur
  const pKey = new Map();
  P.forEach((p, i) => { const k = polyKey(p); if (!pKey.has(k)) pKey.set(k, i); });
  try {
    for (const s of sides || []) {
      if (!s || !s.geom || s.key === recvKey) continue;
      const { near, far } = splitNear(s.geom, boxes);
      if (!near.length) continue;
      const used = new Set();
      const same = [];
      const others = [];
      for (const q of near) {
        const i = pKey.get(polyKey(q));
        if (i !== undefined && !used.has(i)) { used.add(i); same.push(q); } else others.push(q);
      }
      const Prem = used.size ? P.filter((_, i) => !used.has(i)) : P;
      let near2 = [];
      let far2 = others;
      let PremC = null;
      let piece2 = [];
      if (Prem.length && others.length) {
        const sn = splitNear(geomOf(others), provinceBoxes(Prem));
        near2 = sn.near;
        far2 = sn.far;
        if (near2.length) {
          PremC = provinceCopies(Prem, sn.shifts);
          // parca = taraf ∩ il: ilin her parcasinin kutusuna dusen pencerede polyclip (buyuk ulkede hizli)
          piece2 = cleanPolys(intersectByParts(near2, polygonsOf(PremC)));
        }
      }
      const area = areaOfPolys(same) + areaOfPolys(piece2);
      if (!area) continue;
      const byProv = perArea([...same, ...piece2], area);
      let giver = false;
      byProv.forEach((a, i) => { if (a >= per[i].min) { giver = true; per[i].held = true; } });
      if (!giver) continue;
      let rest = near2;
      if (piece2.length) {
        // v34: farka yalniz bir il parcasina degebilen veren parcalari girer, yalniz degdikleri il parcalariyla; obur
        // parcalar aynen kalir (ilin hicbir parcasina degmezler)
        const pc = polygonsOf(PremC);
        const pcb = pc.map((p) => ringBox(p[0]));
        const dIn = [];
        const dKeep = [];
        const sub = new Set();
        for (const q of near2) {
          const qb = ringBox(q[0]);
          let any = false;
          pc.forEach((p, k) => { if (mayTouch(q, qb, p, pcb[k])) { any = true; sub.add(k); } });
          (any ? dIn : dKeep).push(q);
        }
        const subPolys = [...sub].sort((a, b) => a - b).map((k) => pc[k]);
        // ile degmeyen parcalar far parcalari gibi ham kalir: cleanPolys'e girmez (turf alani ~0 olan elle cizilmis papyon
        // parca silinirdi; v34 inceleme K4)
        rest = [...(dIn.length ? cleanPolys(clip('difference', dIn, [geomOf(subPolys)])) : []), ...dKeep];
      }
      const changed = [...same, ...near2];
      const changedArea = areaOfPolys(changed);
      const keep = [...far2, ...far];
      const restArea = areaOfPolys(rest);
      const total = changedArea + areaOfPolys(keep);
      const whole = !keep.length && (!rest.length || restArea < Math.min(WHOLE_SLACK_M2, total * 0.001));
      givers.push({
        key: s.key, whole,
        changed,
        keep: whole ? [] : keep,
        PremC: piece2.length ? PremC : null,
        piece: whole ? changed : [...same, ...piece2],
        pieceArea: whole ? changedArea : area,
        rest: whole ? [] : rest,
        changedArea,
      });
    }
  } catch (e) {
    return { ok: false, why: 'geometry', error: String((e && e.message) || e) };
  }
  // hicbir verenden alinamayan iller: sahibi silinmis il (unheld) tamamen eklenir; obur il aktarimi butunuyle durdurur
  const failed = [];
  try {
    for (const x of per) {
      if (x.held) continue;
      // il zaten alicida mi (geri verme iki kez basildi, ya da il alicinin topraginda)
      let self = false;
      if (receiver && receiver.geom) {
        const { near } = splitNear(receiver.geom, provinceBoxes(x.polys));
        const win = boxOfPolys(x.polys, WINDOW_PAD);
        self = near.length > 0 && areaOfPolys(cleanPolys(clip('intersect', clipToBox(near, win), [geomOf(x.polys)]))) >= x.min;
      }
      if (!self && unheldSet.has(x.code)) {
        // veren yerine ilin kendisi (sonucta veren olarak donmez); denetim ayni hesapla yapilir
        // ham il halkasi kendini kesebilir (veride 49 ilde turf alani 0,01 km2'den fazla sapar); alan ve parca polyclip ile
        // normallestirilir ki birden cok verensiz il birlesince once ve sonra ayni hesapla olculsun (v29 dogrulama 3 K-2)
        const np = normPolys(x.polys);
        const na = areaOfPolys(np);
        givers.push({ key: null, unheld: true, code: x.code, whole: true, changed: np, keep: [], PremC: null, piece: np, pieceArea: na, rest: [], changedArea: na });
        continue;
      }
      failed.push({ code: x.code, why: self ? 'self' : 'nogiver' });
    }
  } catch (e) {
    return { ok: false, why: 'geometry', error: String((e && e.message) || e) };
  }
  if (failed.length) return { ok: false, why: failed.some((f) => f.why === 'nogiver') ? 'nogiver' : 'self', failed };

  // alici: kendi parcalari + verenlerden gelen parcalar
  let recvNear = [];
  let recvFar = [];
  // her verenin parcasi kendi icinde ortusmez: islemde ayri birer terim (verenler arasi miras ortusmeyi union cozer)
  let dropped = 0; // atilan kirintilarin alani
  for (const g of absorb ? givers : []) {
    if (g.whole || !g.rest.length) continue;
    const { keep, crumbs } = splitCrumbs(g.rest, g.changed);
    if (!crumbs.length) continue;
    const pb = P.map((p) => ringBox(p[0]));
    const near = crumbs.filter((c) => { const b = ringBox(c[0]); return P.some((p, i) => mayTouch(c, b, p, pb[i])); });
    g.rest = keep;
    g.piece = [...g.piece, ...near];
    dropped += areaOfPolys(crumbs) - areaOfPolys(near);
  }
  const pieceSets = givers.map((g) => alignPolys(g.piece, receiver && receiver.geom));
  const pieces = pieceSets.flat();
  const pieceBoxes = pieces.map((p) => ({ box: ringBox(p[0]), d: 0 }));
  if (receiver && receiver.geom) {
    const sn = splitNear(receiver.geom, pieceBoxes);
    recvNear = sn.near;
    recvFar = sn.far;
  }
  // Birlesime yalniz alicinin yakin parcalarina (ya da cok verende obur verenin parcalarina) degebilen parcalar girer:
  // kutular kesisir ve alici parcasinin parcanin kutusuna dusen bir kesimi vardir (Sutherland-Hodgman, dogrusal). Obur
  // parcalar hicbir seye degmez, aynen eklenir (verenlerdeki gibi; buyuk cok parcali alicida hiz, v29 dogrulama K3).
  const recvBoxes = recvNear.map((p) => ringBox(p[0]));
  const setBoxes = pieceSets.map((set) => set.map((p) => ringBox(p[0])));
  // v34: kutu penceresi yerine sinir yakinligi (mayTouch): kutulari kesisen ama ayrik kalan parca (Ellesmere ile
  // Gronland) birlesime girmez
  const nearRecv = (p, b) => recvBoxes.some((r, k) => mayTouch(p, b, recvNear[k], r));
  const joinSets = [];
  const free = [];
  pieceSets.forEach((set, i) => {
    const join = [];
    set.forEach((p, k) => {
      const b = setBoxes[i][k];
      // ayni setin baska parcasina degen parca da birlesime girer: veride kendi parcalari ortusen 11 il var (Sind, British
      // Columbia, Para...); serbest kalirsa alicida cift sayilir ve il geri verilince ulke basa donmez (v29 dogrulama 3 K-1)
      // (kutular cakisan ama gercekte ayrik adalar, ornegin Nunavut, birlesime girmez: hiz)
      const touches = setBoxes.some((bs, j) => (j !== i ? bs.some((o) => hit(b, o)) : bs.some((o, m) => m !== k && hit(b, o) && mayTouch(p, b, set[m], o) && ringsOverlap(p[0], b, set[m][0], o)))) || nearRecv(p, b);
      (touches ? join : free).push(p);
    });
    joinSets.push(join);
  });
  // v34: birlesime yalniz birlesime giren bir parcaya degebilen alici parcalari girer; obur alici parcalari recvFar gibi
  // aynen kalir (ne birlesen ne serbest bir parcaya degerler)
  let recvIdleArea = 0; // kenara alinan (degismeyen) alici parcalarinin alani: alan toleransi butun yakin parcalarla kalir
  if (recvNear.length) {
    const use = recvNear.map((r, k) => joinSets.some((set) => set.some((p) => mayTouch(p, ringBox(p[0]), r, recvBoxes[k]))));
    const idle = recvNear.filter((_, k) => !use[k]);
    recvIdleArea = areaOfPolys(idle);
    recvFar = [...idle, ...recvFar];
    recvNear = recvNear.filter((_, k) => use[k]);
  }
  let recvResult;
  try {
    const terms = [...(recvNear.length ? [recvNear] : []), ...joinSets.filter((s) => s.length)];
    // tek terim de birlesimden gecer (turf union en az iki geometri ister: parcalar tek tek verilir); kendi icinde ortusen
    // parcalar boylece tek parca olur
    const joined = !terms.length ? [] : terms.length === 1 ? unionParts(terms[0]) : cleanPolys(clip('union', terms[0], terms.slice(1).map(geomOf)));
    recvResult = [...joined, ...cleanPolys(free)];
    if (absorb) {
      const { keep, crumbs } = splitCrumbs(recvResult, [...recvNear, ...P]);
      const full = fillCrumbs(keep, [...recvNear, ...pieces]);
      recvResult = full.polys;
      dropped += areaOfPolys(crumbs) - full.area;
    }
  } catch (e) {
    return { ok: false, why: 'geometry', error: String((e && e.message) || e) };
  }

  // ---- denetim
  // alan korunumu: once (verenlerin ve alicinin degisen parcalari) = sonra + onceden iki kez sayilan ortusme
  // v34 inceleme K3: kenara alinan alici parcalari degismez; alanlari iki tarafa da eklenir ki tol = 1e-5 * once daralmasin
  let before = areaOfPolys(recvNear) + recvIdleArea;
  let after = areaOfPolys(recvResult) + recvIdleArea;
  for (const g of givers) {
    before += g.changedArea;
    after += areaOfPolys(g.rest);
  }
  let excess = 0;
  try {
    // degmeyen (birlesime girmeyen) parca hicbir seyle ortusmez: yalniz birlesime girenler olculur
    for (let i = 0; i < givers.length; i++) {
      const gi = joinSets[i];
      if (!gi.length) continue;
      const rw = recvNear.length ? clipToBox(recvNear, boxOfPolys(gi, WINDOW_PAD)) : [];
      if (rw.length) excess += areaOfPolys(clip('intersect', rw, [geomOf(gi)]));
      for (let j = i + 1; j < givers.length; j++) if (joinSets[j].length) excess += areaOfPolys(clip('intersect', gi, [geomOf(joinSets[j])]));
    }
  } catch (e) {
    return { ok: false, why: 'geometry', error: String((e && e.message) || e) };
  }
  const areaDiff = before - after - excess - dropped;
  const tol = Math.max(AREA_TOL_M2, AREA_TOL_REL * before);
  // kirinti ve delik: ilin kendi kucuk parcalari ve delikleri alicida yeni sayilmaz; kucuk bir il (aday) verende delik birakabilir
  const pSmall = smallCounts(pieces);
  const rB = smallCounts(recvNear);
  const rA = smallCounts(recvResult);
  let newParts = Math.max(0, rA.parts - rB.parts - pSmall.parts);
  let newHoles = Math.max(0, rA.holes - rB.holes - pSmall.holes);
  for (const g of givers) {
    if (g.whole) continue;
    const gB = smallCounts(g.changed);
    const gA = smallCounts(g.rest);
    newParts += Math.max(0, gA.parts - gB.parts);
    newHoles += Math.max(0, gA.holes - gB.holes - pSmall.parts);
  }
  // ortusme: verenin yeni geometrisinde ilin alanindan bir sey kalmamali (alici' = alici ∪ il; yeni ortusme ancak buradan dogar)
  let overlap = 0;
  try {
    for (const g of givers) {
      if (g.whole || !g.rest.length || !g.PremC) continue;
      overlap += areaOfPolys(intersectByParts(g.rest, polygonsOf(g.PremC)));
    }
  } catch (e) {
    return { ok: false, why: 'geometry', error: String((e && e.message) || e) };
  }
  // pieces / joined: aliciya eklenen parca sayisi ve bunlardan birlesime girenler (olcum ve test icin)
  const check = { before, after, excess, areaDiff, tol, newParts, newHoles, overlap, pieces: pieces.length, joined: joinSets.reduce((a, s) => a + s.length, 0) };
  const why = checkVerdict(check);
  if (why) return { ok: false, why, check };

  const receiverGeom = geomOf([...recvResult, ...recvFar]);
  const outGivers = givers.filter((g) => !g.unheld).map((g) => ({
    key: g.key,
    whole: g.whole,
    area: g.pieceArea,
    geom: g.whole ? null : geomOf([...g.rest, ...g.keep]),
  }));
  for (const g of outGivers) {
    if (!g.whole && !g.geom) return { ok: false, why: 'geometry', check };
    if (g.geom && countPositions(g.geom.coordinates) > MAX_POSITIONS) return { ok: false, why: 'size', key: g.key, check };
  }
  if (!receiverGeom) return { ok: false, why: 'geometry', check };
  if (countPositions(receiverGeom.coordinates) > MAX_POSITIONS) return { ok: false, why: 'size', key: recvKey, check };
  const area = givers.reduce((a, g) => a + g.pieceArea, 0);
  const unheldMoved = givers.filter((g) => g.unheld).map((g) => g.code);
  return { ok: true, givers: outGivers, receiverGeom, area, moved: per.map((x) => x.code), unheld: unheldMoved, check };
}

// v34: iki transferProvinces girdisi ayni mi (il aktar penceresi, province-transfer-ui.js). Islem saf bir islevdir;
// girdisi iller, taraflar, alici ve unheld listesidir. Geometriler store'daki nesnelerin kendisidir ve degisen geometri
// yeni nesnedir (degismezlik kurali): nesne kimligi karsilastirmasi kesindir. Ayniysa ozet icin yapilmis hesap "Ver"de
// yeniden yapilmaz (en agir ilde ~0,5-1 sn).
export function sameTransferInput(a, b) {
  if (!a || !b) return false;
  if (a.provinces.length !== b.provinces.length || a.sides.length !== b.sides.length) return false;
  if (a.provinces.some((p, i) => p.code !== b.provinces[i].code || p.geom !== b.provinces[i].geom)) return false;
  if (a.sides.some((s, i) => s.key !== b.sides[i].key || s.geom !== b.sides[i].geom)) return false;
  const ra = a.receiver || {};
  const rb = b.receiver || {};
  if (ra.key !== rb.key || ra.geom !== rb.geom) return false;
  if ((a.unheld === true) !== (b.unheld === true)) return false; // true: butun iller sahipsiz
  const ua = Array.isArray(a.unheld) ? a.unheld : [];
  const ub = Array.isArray(b.unheld) ? b.unheld : [];
  return ua.length === ub.length && ua.every((c, i) => c === ub[i]);
}

// v34: hesaba girebilecek taraflar (isciye gonderilecek veri). transferProvinces bir tarafi yalniz bir parcasinin dis halka
// kutusu ilin (illerin birlesiminin) bir parca kutusuna (0, +360, -360 kaydirmali) degiyorsa isler; birlesimin parcalari
// illerin parcalarinin zarfi icindedir. Burada kaydirma basina butun il parcalarinin zarfi kullanilir: ust kume, yani
// suzulmus listeyle sonuc birebir aynidir. Alici ayri gecer, taraf sirasi korunur. Taraflardan yalniz key ve geom okunur.
export function relevantSides(provinces, sides, recvKey = null) {
  const polys = (provinces || []).filter((p) => p && p.geom).flatMap((p) => polygonsOf(p.geom));
  if (!polys.length) return [];
  const env = boxOfPolys(polys);
  const envs = [0, 360, -360].map((d) => shiftBox(env, d));
  return (sides || []).filter((s) => s && s.geom && (s.key === recvKey
    || polygonsOf(s.geom).some((p) => { const b = ringBox(p[0]); return envs.some((e) => hit(b, e)); })));
}

// v34: isciye giden yalin girdi: yalniz transferProvinces'in okudugu alanlar ve hesaba girebilecek taraflar
export function transferArgs({ provinces, sides, receiver, unheld = false }) {
  const recvKey = receiver ? receiver.key : null;
  return {
    provinces: (provinces || []).filter(Boolean).map((p) => ({ code: p.code, geom: p.geom })),
    sides: relevantSides(provinces, sides, recvKey).map((s) => ({ key: s.key, geom: s.geom })),
    receiver: receiver ? { key: receiver.key, geom: receiver.geom } : null,
    unheld,
  };
}

// Parca listesinin ilin icinde kalan alani (ilin 360 derece kaydirilmis kopyalari dahil; parca kaydirilmis cercevede olabilir)
function heldArea(pieceList, provPolys) {
  let a = 0;
  for (const d of [0, 360, -360]) {
    const pp = d ? provPolys.map((p) => shiftCoords(p, d)) : provPolys;
    const w = clipToBox(pieceList, boxOfPolys(pp, WINDOW_PAD));
    if (w.length) a += areaOfPolys(clip('intersect', w, [geomOf(pp)]));
  }
  return a;
}

// Denetimin karari (sirayla alan, kirinti, ortusme): ret nedeni ya da null. Ayri islev: her kolun dusme yolu Node'da
// dogrudan sinanir (dogal veride ortusme kolu tetiklenemez).
export function checkVerdict({ areaDiff, tol, newParts, newHoles, overlap }) {
  if (Math.abs(areaDiff) > tol) return 'area';
  if (newParts || newHoles) return 'crumb';
  if (overlap > AREA_TOL_M2) return 'overlap';
  return null;
}

// Noktayi iceren il (yuklenmis il listesinden). features: [{ id, geometry }]
export function provinceAtPoint(features, lng, lat) {
  const T = turfOf();
  for (const f of features || []) {
    if (!f || !f.geometry) continue;
    for (const p of polygonsOf(f.geometry)) {
      const b = ringBox(p[0]);
      for (const d of [0, 360, -360]) {
        const x = lng + d;
        if (x < b[0] || x > b[2] || lat < b[1] || lat > b[3]) continue;
        try {
          if (T.booleanPointInPolygon([x, lat], { type: 'Polygon', coordinates: p })) return f.id;
        } catch { /* gecersiz halka atlanir */ }
      }
    }
  }
  return null;
}
