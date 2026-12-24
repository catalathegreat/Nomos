// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ilin bugunku sahibi haritadan (docs/SPEC-v46.md 3.6): elle sahip yazilmamis
// ilin sahibi, agirliginin yarisindan cogunu tutandir (bolme, toprak aktar, elle sinir, cizilen devlet); kayda yazilmaz. Agirlik sunucununkiyle
// ayni kuraldir (server/land-points.js): %70'i ildeki yerlesimlere nufuslariyla, kalani esit aralikli noktalara. Saf modul: izleyicinin
// gordugu sinirlar parametreyle gelir, gormedigi bir sinir sonucu degistirmez.
const PLACES = 0.7;
const GRID = 24; // il basina en az bu kadar esit aralikli nokta hedeflenir

// Ilin noktalari [[x, y, agirlik]]. geom: il siniri, box: [bati, guney, dogu, kuzey], places: [{ lng, lat, pop }], has(geom, x, y)
export function provincePoints(geom, box, places, has) {
  const inBox = (p) => p.pop > 0 && p.lng >= box[0] && p.lng <= box[2] && p.lat >= box[1] && p.lat <= box[3];
  const towns = (places || []).filter((p) => inBox(p) && has(geom, p.lng, p.lat));
  const grid = [];
  for (let n = Math.ceil(Math.sqrt(GRID)); !grid.length && n < 200; n *= 2) {
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const [x, y] = [box[0] + ((i + 0.5) / n) * (box[2] - box[0]), box[1] + ((j + 0.5) / n) * (box[3] - box[1])];
      if (has(geom, x, y)) grid.push([x, y]);
    }
  }
  const pop = towns.reduce((n, p) => n + p.pop, 0);
  return [...towns.map((p) => [p.lng, p.lat, PLACES * (p.pop / pop)]), ...grid.map(([x, y]) => [x, y, (pop ? 1 - PLACES : 1) / grid.length])];
}

// Noktalarin yarisindan cogunu tutan; yoksa null. at(x, y) -> sahip ya da ''
export function majorityOwner(points, at) {
  const by = new Map();
  let all = 0;
  for (const [x, y, w] of points) { const id = at(x, y); by.set(id, (by.get(id) || 0) + w); all += w; }
  for (const [id, w] of by) if (w > all / 2) return id;
  return null;
}
