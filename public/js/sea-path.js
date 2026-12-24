// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). "Denizden çıkarma" kutusunun gorunme kosulu (docs/SPEC-v44.md 1.4):
// ilerleme yolu sudan geciyor mu. Yaklasiktir (ulke poligonu, duz hat); kesin denetim sunucudadir. Ulke sinirlari bu sekmede zaten yukludur.
import { pathSamples, waterRun, ADVANCE_WATER_KM } from '/shared/advance.js';

let each = null; // countries-core.js forEachBaseFeature; ulkeler yuklenmeden su yok sayilir
let parts = null;
let known = new Map();

export async function loadSeaPath() {
  try {
    const core = await import('./countries-core.js');
    if (core.countriesReady()) each = core.forEachBaseFeature;
  } catch { each = null; }
  parts = null;
  known = new Map();
}

function landParts() {
  if (parts || !each) return parts;
  parts = [];
  each((f) => {
    const g = f && f.geometry;
    for (const rings of !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []) {
      let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of rings[0]) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
      parts.push({ rings, w, s, e, n });
    }
  });
  return parts;
}

function inside(rings, x, y) {
  let hit = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) hit = !hit;
    }
  }
  return hit;
}

function wet(p) {
  const x = ((((p.lng + 180) % 360) + 360) % 360) - 180;
  return !landParts().some((a) => x >= a.w && x <= a.e && p.lat >= a.s && p.lat <= a.n && inside(a.rings, x, p.lat));
}

// moves: planAdvance yuruyusleri. Herhangi birinin yolu ADVANCE_WATER_KM'den uzun suyla kesiliyor mu
export function seaAhead(moves) {
  if (!landParts() || !landParts().length) return false;
  return (moves || []).some((m) => {
    const key = [m.from.lat, m.from.lng, m.to.lat, m.to.lng].join();
    if (!known.has(key)) {
      const { points, stepKm } = pathSamples(m.from, m.to, { stepKm: 1, maxPoints: 301 });
      known.set(key, waterRun(points.map(wet), stepKm).waterKm > ADVANCE_WATER_KM);
    }
    return known.get(key);
  });
}
