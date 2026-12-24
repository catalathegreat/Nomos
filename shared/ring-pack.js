// Zorby Map: kurgusal Model BM kriz haritasi. Ulke sinirlarinin kisa tasinmasi (SPEC-v44 3.4); saf, zararsiz kod.
// Halka noktalari bir oncekine fark olarak, tam sayiyla yazilir: [x0,y0,dx,dy,...] / scale. Ayni dosya yari boyutta iner ve KAYIPSIZ acilir:
// olcege tam oturmayan sayi oldugu gibi, dize olarak durur. Sunucu paketler (static-gzip.js), istemci acar (countries-core.js).
const SCALES = [1000, 10000, 100000];
const isRing = (c) => Array.isArray(c) && Array.isArray(c[0]) && typeof c[0][0] === 'number';
const mapRings = (c, fn, test) => (test(c) ? fn(c) : c.map((x) => mapRings(x, fn, test)));
const withRings = (gj, fn, test) => gj.features.map((f) => (f.geometry ? { ...f, geometry: { ...f.geometry, coordinates: mapRings(f.geometry.coordinates, fn, test) } } : f));

function packRing(ring, scale) {
  const last = [0, 0];
  return ring.flatMap((p) => p.map((v, i) => {
    const n = Math.round(v * scale);
    if (n / scale !== v) return String(v);
    const d = n - last[i];
    last[i] = n;
    return d;
  }));
}

export function packCollection(gj) {
  const all = [];
  withRings(gj, (r) => { for (const p of r) all.push(...p); return r; }, isRing);
  // sayilarin en cok yuzde biri disarida kalan en kucuk olcek
  const scale = SCALES.find((s) => all.filter((v) => Math.round(v * s) / s !== v).length * 100 <= all.length) || SCALES.at(-1);
  return { ...gj, scale, features: withRings(gj, (r) => packRing(r, scale), isRing) };
}

export function unpackCollection(packed) {
  const { scale, ...rest } = packed;
  const open = (flat) => {
    const out = [];
    const last = [0, 0];
    for (let i = 0; i < flat.length; i += 2) {
      out.push([0, 1].map((k) => {
        const v = flat[i + k];
        if (typeof v === 'string') return Number(v);
        last[k] += v;
        return last[k] / scale;
      }));
    }
    return out;
  };
  return { ...rest, features: withRings(packed, open, (c) => !Array.isArray(c[0])) };
}
