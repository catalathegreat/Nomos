// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 H-4, H-8: KML ve GeoJSON'da 180. meridyen.
// Saf islevler (DOM yok; test/v49-a-dikis.test.js).
//
// Uygulamada 180'i asan sekil kesintisiz boylamla saklanir (178, 188). KML 2.2 boylami -180..180 ister; Google Haritalar ve
// Earth iki nokta arasini kisa yoldan baglar. Bu yuzden disari her nokta sarilarak yazilir (178, -172), sekil 180'de ikiye
// KESILMEZ: kesilse My Maps'te ortasina bir sinir cizgisi girer ve geri alinca iki parca olurdu. Okurken ters islem: ardisik iki
// nokta arasi 180 dereceyi asiyorsa kisa yol kastedilmistir, sonraki noktalar 360 kaydirilir.
import { shiftGeometry, homeGeometry, geometryBounds, round6 } from '/shared/move.js';
import { tightShifts, wrapLng } from '../world-seam.js';

const onSeam = (p) => Math.abs(Math.abs(p[0]) - 180) < 1e-6;

// Cizgi ya da kapali halka. Dunyayi boydan boya gecen kenar (-180 -> 180: Antarktika, butun dunyayi ortan alan) ve kutbu dolanan
// halka (kaydirinca ucu kapanmaz) oldugu gibi kalir.
export function unwrapPath(coords, ring = false) {
  let off = 0;
  const out = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const dx = coords[i][0] - coords[i - 1][0];
    if (Math.abs(dx) > 180) {
      if (Math.abs(dx) >= 359.999999) return coords;
      off -= Math.round(dx / 360) * 360;
    }
    out.push(off ? [round6(coords[i][0] + off), ...coords[i].slice(1)] : coords[i]);
  }
  return ring && Math.abs(out[out.length - 1][0] - out[0][0]) > 1e-6 ? coords : out;
}

const spanOf = (coords) => { const b = geometryBounds({ coordinates: coords }); return b ? [b[0], b[2]] : null; };
const mid = (s) => (s[0] + s[1]) / 2;

function unwrapPolygon(rings) {
  const [outer, ...holes] = rings.map((r) => unwrapPath(r, true));
  const c = mid(spanOf(outer));
  // delik dis halkanin cercevesine gelir
  return [outer, ...holes.map((h) => { const d = Math.round((c - mid(spanOf(h))) / 360) * 360; return d ? shiftGeometry({ type: 'LineString', coordinates: h }, d, 0).coordinates : h; })];
}

// 180'de kesilmis cokgen (Rusya, Fiji; RFC 7946 bicimi): kesim kenari olan parca yerinde kalir, cizim onu kendi birlestirir
const cutAtSeam = (polys) => polys.some((rings) => rings[0].some((p, i, r) => i > 0 && onSeam(p) && onSeam(r[i - 1]) && p[1] !== r[i - 1][1]));

function gather(parts) {
  const t = tightShifts(parts.map(spanOf));
  return t ? parts.map((c, i) => (t.shifts[i] ? shiftGeometry({ coordinates: c }, t.shifts[i], 0).coordinates : c)) : parts;
}

// Dosyadan okunan geometri -> saklanacak geometri (kesintisiz boylam, merkezi -180..180'de)
export function readGeometry(g) {
  const of = (coordinates) => homeGeometry({ type: g.type, coordinates });
  switch (g.type) {
    case 'LineString': return of(unwrapPath(g.coordinates));
    case 'MultiLineString': return of(gather(g.coordinates.map((l) => unwrapPath(l))));
    case 'Polygon': return of(unwrapPolygon(g.coordinates));
    case 'MultiPolygon': { const polys = g.coordinates.map(unwrapPolygon); return cutAtSeam(polys) ? { type: g.type, coordinates: polys } : of(gather(polys)); }
    default: return homeGeometry(g);
  }
}

// KML'ye yazilacak nokta dizisi: her boylam -180..180'de. Uygulamada 180 dereceden uzun duz kenar okuyucuda ters yana gitmesin
// diye araya nokta konur (round: gercek daire; kenarlari zaten kisa yoldur, kutbu dolanan halkasina nokta eklenmez).
export function writePath(coords, { round = false } = {}) {
  const out = [];
  coords.forEach((p, i) => {
    const a = i ? coords[i - 1] : p;
    const n = round ? 1 : Math.floor(Math.abs(p[0] - a[0]) / 180) + 1;
    for (let k = 1; k <= n; k++) {
      const x = k === n ? p[0] : a[0] + ((p[0] - a[0]) * k) / n;
      const y = k === n ? p[1] : a[1] + ((p[1] - a[1]) * k) / n;
      out.push([Math.abs(x) <= 180 ? x : wrapLng(x), y]);
    }
  });
  return out;
}
