import { loadAll, value, CATS } from './load.mjs';
const all = loadAll();
// Ayni ad ya da cok benzer ad (kategoriler arasi dahil)
const norm = (s) => s.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]/g, '');
const seen = new Map();
for (const k of CATS) for (const r of all[k]) {
  const n = norm(r.nameEn);
  if (seen.has(n)) console.log('AD TEKRAR', n, seen.get(n), r.id); else seen.set(n, r.id);
}
// Blok ve onyil: her kategori, her onyil icin Bati/Dogu en yuksek ve ortalama
for (const k of CATS) {
  const row = [];
  for (let d = 1950; d <= 2020; d += 10) {
    const f = (b) => all[k].filter((r) => r.bloc === b && Math.max(1950, Math.floor(r.serviceFrom / 10) * 10) === d).map(value);
    const w = f('west'), e = f('east');
    const mx = (a) => (a.length ? Math.max(...a).toFixed(0) : '-');
    row.push(`${d % 100}:${mx(w)}/${mx(e)}`);
  }
  console.log(k.padEnd(17), row.join(' '));
}
// Ayni kategoride eski kaydin yeni kayittan yuksek oldugu dikkat cekici ciftler (20+ yil fark, deger farki 8+)
for (const k of CATS) {
  const rs = all[k];
  for (const a of rs) for (const b of rs) {
    if (a.serviceFrom + 25 <= b.serviceFrom && value(a) - value(b) >= 15 && a.bloc === b.bloc) {
      // yalniz ayni alt sinifta anlamli; gozle bakmak icin yaz
      console.log('ESKI>YENI', k, a.id, a.serviceFrom, value(a), '>', b.id, b.serviceFrom, value(b));
    }
  }
}
