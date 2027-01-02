// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v41 5.4: kara komsulugu tablosu (shared/neighbours.js).
// Girdi depodaki gomulu sinirlar (public/data/countries-50m.geojson ve countries-il.geojson); ag ve ham veri gerekmez.
//   node tools/komsular.mjs            shared/neighbours.js dosyasini yazar
//   node tools/komsular.mjs --denetle  dosya guncel mi (yazmaz; degilse cikis kodu 1)
// Kural: iki ulkenin sinir cizgileri en az bir kenari (art arda iki kose) ya da en az MIN_POINTS koseyi paylasiyorsa komsudurlar. Tek
// kosede bulusma (dort ulke noktasi) sayilmaz. Iki veri dosyasindan birinde komsu olan yeter.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SOURCES = Object.freeze(['public/data/countries-50m.geojson', 'public/data/countries-il.geojson']);
export const TARGET = 'shared/neighbours.js';
const MIN_POINTS = 2;
const DIGITS = 3; // derece; gomulu dosyalarin ortak kose duyarligi

const polysOf = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
const keyOf = ([x, y]) => `${(x === -180 ? 180 : x).toFixed(DIGITS)},${y.toFixed(DIGITS)}`;

// features -> Map('AAA|BBB' -> paylasilan kose sayisi)
function shared(features) {
  const owners = new Map(); // kose -> Set(ulke)
  for (const f of features) {
    const code = f.id || (f.properties && f.properties.code);
    if (!/^[A-Z]{3}$/.test(code || '')) continue;
    for (const poly of polysOf(f.geometry)) {
      for (const ring of poly) {
        for (const p of ring) {
          const k = keyOf(p);
          let s = owners.get(k);
          if (!s) owners.set(k, (s = new Set()));
          s.add(code);
        }
      }
    }
  }
  const pairs = new Map();
  for (const s of owners.values()) {
    if (s.size < 2) continue;
    const a = [...s].sort();
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) pairs.set(`${a[i]}|${a[j]}`, (pairs.get(`${a[i]}|${a[j]}`) || 0) + 1);
  }
  return pairs;
}

export function neighbourTable(root = ROOT) {
  const out = {};
  const codes = new Set();
  const add = (a, b) => { (out[a] = out[a] || new Set()).add(b); };
  for (const file of SOURCES) {
    const gj = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
    for (const f of gj.features) codes.add(f.id || f.properties.code);
    for (const [k, n] of shared(gj.features)) {
      if (n < MIN_POINTS) continue;
      const [a, b] = k.split('|');
      add(a, b);
      add(b, a);
    }
  }
  return Object.fromEntries(Object.keys(out).sort().map((k) => [k, [...out[k]].sort()]));
}

export function moduleText(table) {
  const rows = Object.entries(table).map(([k, v]) => `  ${k}: '${v.join(' ')}',`);
  return `// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Kara komsulugu (docs/SPEC-v41.md 5.4: multeci gecisi).
// URETILMIS DOSYA, elle degistirilmez: node tools/komsular.mjs (kaynak: gomulu ulke sinirlari). Komsusu olmayan ada ulkesi tabloda yok.
const ROWS = Object.freeze({
${rows.join('\n')}
});

// Ulkenin kara komsulari (uc harfli kodlar, alfabetik). Bilinmeyen kod, ada ya da devlet ogesi: bos dizi
export const neighboursOf = (code) => (typeof code === 'string' && Object.prototype.hasOwnProperty.call(ROWS, code) ? ROWS[code].split(' ') : []);
export const NEIGHBOUR_CODES = Object.freeze(Object.keys(ROWS));
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = moduleText(neighbourTable());
  const file = path.join(ROOT, TARGET);
  if (process.argv.includes('--denetle')) {
    const same = fs.existsSync(file) && fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') === text;
    console.log(same ? 'guncel' : 'guncel degil: node tools/komsular.mjs');
    process.exit(same ? 0 : 1);
  }
  fs.writeFileSync(file, text);
  console.log(`${TARGET}: ${(text.length / 1024).toFixed(1)} KB, ${Object.keys(neighbourTable()).length} ulke`);
}
