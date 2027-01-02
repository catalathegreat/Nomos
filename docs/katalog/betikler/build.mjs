// Kalibrasyon ve siralama: arastirma dosyalari + duzeltmeler -> docs/katalog/katalog.json
import fs from 'node:fs';
import path from 'node:path';
import { loadAll, validate, value, CATS, ROOT } from './load.mjs';

const all = loadAll();
const log = []; // duzeltme kaydi (SIRALAMA.md icin)
const find = (k, id) => {
  const r = all[k].find((x) => x.id === id);
  if (!r) throw new Error('yok ' + id);
  return r;
};

// 1. Puan duzeltmeleri
function fix(k, id, changes, why) {
  const r = find(k, id);
  const before = value(r);
  const parts = [];
  for (const [f, v] of Object.entries(changes)) {
    if (f === 'multiplier') { parts.push(`çarpan ${String(r.multiplier).replace(".", ",")} -> ${String(v).replace(".", ",")}`); r.multiplier = v; }
    else if (f === 'sources') { r.sources = [...r.sources, ...v]; }
    else if (f === 'rationale') { r.rationale = v; }
    else { parts.push(`${f} ${r.scores[f]} -> ${v}`); r.scores[f] = v; }
  }
  log.push({ kind: 'duzeltme', category: k, id, name: r.name, change: parts.join(', '), before, after: value(r), why });
}

fix('tank', 'tank-t-80u', {
  armor: 66, accuracy: 65,
  rationale: "T-72B ile Leopard 2A4 arasında; Kontakt-5 ile zırhta 2A4'e yaklaşır, 1G46 nişangâhı isabette T-72B'nin üstünde. Hız en yüksek bantta. Menzil Refleks füzesi (5 km). Kalibrasyonda zırh ve isabet yükseltildi.",
}, "Aynı kuşak Batı tankları (M1 1980, Leopard 2A4) karşısında zırh ve atış kontrolü düşük kalmıştı; Kontakt-5 ve 1G46 ile blok tarafsızlığı için ölçek eşitlendi.");

fix('fighter', 'fighter-f-15c', {
  accuracy: 66,
  rationale: "Su-27S ile F-16C Blok 50 arasında. 1979 yapılandırması: darbe Doppler radar ama yarı aktif füze (AIM-7F), kara taarruzu yok; isabet F-16C Blok 50'nin altında, Su-27S'nin biraz üstünde. Hasar Su-27S'ye (55) 5 puan yakın, 60 (veri denetimi). F-15A 1976 aynı kayıtta. Ölçüt 1-2.",
}, "1979 giriş yılı yapılandırmasında aktif radar füzesi yok; isabet 1991 F-16C Blok 50 çapasıyla (75) aynı bantta kalmamalı. Su-27S ile aynı kuşak farkı makul düzeye indi.");

fix('rocket_artillery', 'rocket-artillery-bora', {
  multiplier: 1,
  sources: ['https://www.armyrecognition.com/archives/archives-land-defense/land-defense-2018/turkish-long-range-tactical-missile-starts-acceptance-trials'],
  rationale: "Iskander-M'in altında: benzer hasar ve isabet. Rampa iki kap taşır (Army Recognition), Iskander-M gibi 1,0. Ölçüt 2.",
}, "Rampa başına füze sayısı araştırmada tahminiydi (tek füze, 0,8). Kaynak iki kap gösteriyor; Iskander-M ile aynı kural (iki füzeli rampa 1,0).");

fix('rocket_artillery', 'rocket-artillery-tayfun', {
  multiplier: 1,
  sources: ['https://turdef.com/article/saha-expo-2026-tayfun-block-4-on-the-launch-vehicle'],
  rationale: "Iskander-M ile eşdeğer füze. Blok 1-3 rampası kaplı iki füze taşır (Turdef), Iskander-M gibi 1,0. Gerçek menzil tavanı aşar, 500'e çekildi (bölüm 4). Ölçüt 4.",
}, "Rampa başına füze sayısı araştırmada tahminiydi (tek füze, 0,8). Kaynak Blok 1-3 için iki kap gösteriyor; Iskander-M ile aynı kural.");

// 2. Eksik kritik ekipman
function add(k, r, why) {
  if (all[k].some((x) => x.id === r.id)) throw new Error('var ' + r.id);
  all[k].push({ category: k, serviceTo: null, multiplier: 1, ...r });
  log.push({ kind: 'ekleme', category: k, id: r.id, name: r.name, why });
}

// v21: Harop (drone-harop) loitering_munition kategorisine tasindi; kaydi arastirma/loitering_munition.json'da
// (loitering-munition-harop), burada eklenmez.

add('drone', {
  id: 'drone-ch-4b', name: 'CH-4B Rainbow', nameEn: 'CH-4B Rainbow', category: 'drone', bloc: 'east', origin: 'CN',
  serviceFrom: 2015, serviceTo: null,
  scores: { health: 45, damage: 55, accuracy: 72, maneuver: 25, stealth: 25, detection: 70 },
  multiplier: 1, rangeKm: 1500,
  desc: "Çin yapımı orta irtifa uzun havada kalış silahlı İHA. Irak'ta IŞİD'e karşı, Yemen'de Suudi koalisyonunca kullanıldı; Orta Doğu ve Afrika'da en yaygın Çin SİHA'larından.",
  descEn: 'Chinese medium-altitude long-endurance armed drone. Used by Iraq against ISIS and by the Saudi-led coalition in Yemen; one of the most widely exported Chinese armed drones.',
  sources: ['https://en.wikipedia.org/wiki/CASC_Rainbow', 'https://www.globalsecurity.org/military/world/china/ch-4.htm'],
  rationale: "Wing Loong I ile Wing Loong II arasında; MQ-1C'ye yakın sınıf. Menzil uydu bağlantısıyla (Vikipedi, CH-4B). İhracat sayısı ve savaş kullanımı (ölçüt 1 ve 2). Kalibrasyonda eklendi.",
}, 'Doğu silahlı İHA ihracatının Wing Loong ile birlikte iki ana sisteminden biri (ölçüt 1-2). Araştırmada eksikti.');

add('fighter', {
  id: 'fighter-a-6e', name: 'A-6E Intruder', nameEn: 'A-6E Intruder', category: 'fighter', bloc: 'west', origin: 'US',
  serviceFrom: 1972, serviceTo: 1997,
  scores: { health: 50, damage: 62, speed: 20, accuracy: 55, maneuver: 30, stealth: 8, countermeasures: 35 },
  multiplier: 1, rangeKm: 1000,
  desc: 'ABD Deniz Kuvvetleri ve Deniz Piyadelerinin her hava koşulunda gece taarruz uçağı. Vietnam, Libya (1986) ve 1991 Körfez Savaşında uçak gemilerinden kullanıldı.',
  descEn: 'All-weather night attack aircraft of the US Navy and Marine Corps. Flown from carriers in Vietnam, over Libya in 1986 and in the 1991 Gulf War.',
  sources: ['https://en.wikipedia.org/wiki/Grumman_A-6_Intruder', 'https://www.globalsecurity.org/military/systems/aircraft/a-6.htm'],
  rationale: "A-7 ile F-4E arasında; ses altı, ağır yük, her hava koşulunda seyrüsefer ve hedefleme sistemi. Standart 1.7 gereği taarruz uçağı fighter'da. Ölçüt 1 ve 2. Menzil yaklaşık muharebe yarıçapı. Kalibrasyonda eklendi.",
}, "Bombardıman araştırmacısı A-6'yı fighter kategorisine bıraktı, fighter dosyasında yoktu. Vietnam'dan Körfez'e ABD donanmasının ana taarruz uçağı.");

add('submarine', {
  id: 'submarine-ohio-ssgn', name: 'Ohio sınıfı (SSGN dönüşümü)', nameEn: 'Ohio class (SSGN conversion)', category: 'submarine', bloc: 'west', origin: 'US',
  serviceFrom: 2007, serviceTo: null,
  scores: { health: 85, damage: 88, speed: 55, accuracy: 85, stealth: 90 },
  multiplier: 1, rangeKm: 50,
  desc: 'Balistik füze denizaltısından seyir füzesi ve özel harekât platformuna dönüştürülen dört ABD teknesi. Kara taarruz seyir füzesi salvosu taşır; 2011 Libya harekâtında kullanıldı.',
  descEn: 'Four US boats converted from ballistic missile submarines into cruise missile and special operations platforms. Carry a large land-attack cruise missile salvo; used over Libya in 2011.',
  sources: ['https://en.wikipedia.org/wiki/Ohio-class_submarine', 'https://www.globalsecurity.org/military/systems/ship/ssgn-726.htm'],
  rationale: "Los Angeles 688i ile Yasen arasında. Hasar kara taarruz salvosu nedeniyle yüksek ama gemisavar füzesi yok; menzil ağır torpido (bölüm 4). SSGN kapsamda (1.2). Ölçüt 1 (nükleerde 4 tekne). Kalibrasyonda eklendi.",
}, 'Standart 1.2 SSGN sınıflarını kapsıyor; Batının tek seyir füzesi denizaltısı sınıfı eksikti (Doğuda Oscar II ve Echo II var).');

// 3. Dogrula, hesapla, sirala
const { errs } = validate(all, { wingRefs: true });
if (errs.length) { console.error(errs); process.exit(1); }
const klas = (v) => (v >= 85 ? 'S' : v >= 72 ? 'A' : v >= 58 ? 'B' : v >= 44 ? 'C' : v >= 30 ? 'D' : 'E');
const coll = new Intl.Collator('tr');
const categories = {};
let total = 0;
for (const k of CATS) {
  const rs = all[k].map((r) => ({ ...r, value: value(r) }));
  rs.sort((a, b) => b.value - a.value || b.serviceFrom - a.serviceFrom || coll.compare(a.name, b.name));
  rs.forEach((r, i) => { r.rank = i + 1; r.klasman = klas(r.value); });
  categories[k] = rs;
  total += rs.length;
}
const out = { version: 1, generated: '2026-11-22', standard: 'docs/katalog/STANDART.md', categories };
fs.writeFileSync(path.join(ROOT, 'docs/katalog/katalog.json'), JSON.stringify(out, null, 1) + '\n');
fs.writeFileSync(new URL('./log.json', import.meta.url), JSON.stringify(log, null, 1));
console.log('toplam', total);
for (const l of log) console.log(l.kind, l.id, l.before ?? '', '->', l.after ?? value(categories[l.category].find((x) => x.id === l.id)));
for (const k of CATS) {
  for (const l of log.filter((x) => x.category === k)) console.log('  sira', l.id, categories[k].find((x) => x.id === l.id).rank, '/', categories[k].length);
}
