// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Illerin ulkelerindeki nufus ve GSYIH payi (docs/SPEC-v46.md 2).
// Girdi depodaki dosyalar: admin1 sinirlari, places.json yerlesimleri, ulke-verisi.json kent payi. Ag istemez; ayni girdiden bayt bayt ayni
// cikti. Paylar oyun hesabidir, resmi il istatistigi degildir; sunucu calisirken degistirmez.
//   node tools/il-payi.mjs [--cikti public/data/il-payi.json]
// k yerlesim payi, a alan payi, u kent payi: nufus = 0,8u x k + (1 - 0,8u) x kok(k x a), toplami 1'e cekilir; GSYIH = 0,75k + 0,25 x nufus.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { provincesOf } from '../../server/land-points.js';
import { realData } from '../../server/gov-real.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OLCEK = 1e5;
const KENT = 60; // resmi kent payi olmayan ulkede, %
const BOS_IL = 0.02; // yerlesimi olmayan ilin tabani: alaninin %2'si

// Bir ulkenin illeri [{ code, km2, places }] -> { kod: [nufus payi, GSYIH payi] }
export function paylar(iller, kent = KENT) {
  const topla = (f) => iller.reduce((n, p) => n + f(p), 0);
  const u = kent / 100;
  const km2 = topla((p) => p.km2) || 1;
  const kisi = (p) => p.places.reduce((n, q) => n + q.pop, 0);
  const pop = topla(kisi);
  const a = (p) => p.km2 / km2;
  const k = (p) => (pop ? kisi(p) / pop : a(p));
  const kir = (p) => Math.sqrt((k(p) + (p.places.length ? 0 : BOS_IL * a(p))) * a(p));
  const kirToplam = topla(kir) || 1;
  return Object.fromEntries(iller.map((p) => {
    const n = 0.8 * u * k(p) + (1 - 0.8 * u) * (kir(p) / kirToplam);
    return [p.code, [n, 0.75 * k(p) + 0.25 * n]];
  }));
}

export function uret() {
  const iller = {};
  const { features } = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', 'countries-il.geojson'), 'utf8'));
  for (const ulke of features.map((f) => f.id).sort()) {
    const satir = realData(ulke);
    const kent = satir && satir.get('SP.URB.TOTL.IN.ZS');
    for (const [kod, w] of Object.entries(paylar(provincesOf(ulke), kent ? kent[0] : KENT))) {
      const [c, no] = kod.split('-');
      (iller[c] ??= {})[no] = w.map((v) => Math.max(1, Math.round(v * OLCEK)));
    }
  }
  return { kaynak: 'Natural Earth il siniri ve yerlesimleri, Dunya Bankasi kent payi; oyun hesabi (tools/il-payi.mjs)', olcek: OLCEK, iller };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--cikti');
  const yol = path.resolve(i > 0 ? process.argv[i + 1] : path.join(ROOT, 'public', 'data', 'il-payi.json'));
  const veri = uret();
  const metin = `${JSON.stringify(veri)}\n`;
  fs.writeFileSync(yol, metin);
  const say = Object.values(veri.iller).reduce((n, x) => n + Object.keys(x).length, 0);
  console.log(`${path.relative(ROOT, yol)}: ${say} il, ${metin.length} bayt`);
}
