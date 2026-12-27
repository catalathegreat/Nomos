// Savas motoru testlerinin ortak rastgele senaryo ureteci (belirlenimci). Once test/v6-engine.test.js icindeydi; motor
// esdegerlik fiksturu (test/v8-esdeger.test.js) de ayni senaryolari kullansin diye buraya alindi, kod birebir aynidir.
// Kurgusal MUN kriz oyunu: kartlar rastgele oyun puanlaridir, gercek silah verisi yoktur.
import { UNIT_CATEGORIES } from '../../shared/units.js';

export function scenarios(n, categories = UNIT_CATEGORIES) {
  let s = 99;
  const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const out = [];
  for (let i = 0; i < n; i++) {
    const cards = Array.from({ length: 6 }, (_, k) => {
      const cat = pick(categories);
      const scores = {};
      for (const key of cat.attrs) scores[key] = Math.floor(rnd() * 101);
      return { id: `c${k}`, name: `C${k}`, category: cat.key, scores, multiplier: 1, rangeKm: null, targets: null };
    });
    const mk = (id, base) => ({
      itemId: id, title: id, factionId: `f${id[0]}`, lat: rnd() * 0.3, lng: base + rnd() * 0.3,
      lines: Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => ({ typeId: pick(cards).id, count: 1 + Math.floor(rnd() * 300) })),
    });
    const strike = rnd() < 0.3;
    const A = [mk('a0', 0), mk('a1', 0)];
    const B = [mk('b0', 0.1), mk('b1', 0.1)];
    if (strike) B[1].role = 'screen';
    out.push({
      ...(strike ? { mode: 'strike', approach: pick(['standoff', 'close', 'sead']) } : {}),
      sides: [{ key: 'A', posture: pick(['attack', 'defend', 'dug_in']), units: A }, { key: 'B', posture: pick(['attack', 'defend', 'dug_in']), units: B }],
      unitTypes: cards, rounds: strike ? 1 + Math.floor(rnd() * 3) : 1 + Math.floor(rnd() * 8), seed: Math.floor(rnd() * 1e9),
    });
  }
  return out;
}
