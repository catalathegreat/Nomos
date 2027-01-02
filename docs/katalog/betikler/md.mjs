// docs/katalog/SIRALAMA.md ureteci
import fs from 'node:fs';
// Yollar betigin kendi konumundan (docs/katalog/betikler): depo nerede olursa olsun kendi kopyasini okur ve yazar
const K = JSON.parse(fs.readFileSync(new URL('../katalog.json', import.meta.url), 'utf8'));
const log = JSON.parse(fs.readFileSync(new URL('./log.json', import.meta.url), 'utf8'));
const TR = {
  infantry: 'Piyade', militia: 'Milis', special_forces: 'Özel kuvvetler', machine_gun: 'Makineli tüfek', atgm: 'Tanksavar füzesi',
  tank: 'Tank', ifv: 'Zırhlı personel / muharebe aracı', artillery: 'Obüs / topçu', mortar: 'Havan', rocket_artillery: 'Çok namlulu roketatar ve taktik balistik füze',
  manpads: 'Omuzdan atılan hava savunma', aa_gun: 'Uçaksavar', sam: 'Hava savunma bataryası', radar: 'Radar', fighter: 'Savaş uçağı', bomber: 'Bombardıman uçağı',
  helicopter: 'Taarruz helikopteri', drone: 'İHA / SİHA', warship: 'Savaş gemisi', missile_ship: 'Füze gemisi', submarine: 'Denizaltı', hq: 'Karargâh / komuta',
  logistics: 'İkmal / lojistik birliği', ew: 'Elektronik harp', loitering_munition: 'Kamikaze İHA', carrier: 'Uçak gemisi',
};
// Bos onyillarin nedeni (arastirma notlarindan)
const GAP = {
  'machine_gun|west|1970': 'Yeni önemli Batı tipi yok; MAG, M60 ve MG3 kuşağı 1980\'lerin 5,56 mm silahlarına kadar sürdü.',
  'militia|east|1990': 'Kuzey İttifakı KARARLAR gereği Batı\'ya geçince boşaldı; Tacikistan Halk Cephesi ikinci kaynakla doğrulanamadı.',
  'atgm|east|1950': 'Standartta kabul edilen boşluk; ilk Sovyet füzesi 3M6 Shmel 1960\'ta geldi.',
  'mortar|east|1960': 'Sovyetler bu onyılda yeni havan çıkarmadı; yeni kuşak 1970\'te 2B9 ile başladı.',
  'mortar|west|1980': 'M252 L16\'nın lisans türevi ve varyant eşiğinin altında; başka önemli tip yok.',
  'manpads|west|1950': 'Teknoloji 1960\'larda doğdu (standartta kabul edilen boşluk).',
  'manpads|east|1950': 'Teknoloji 1960\'larda doğdu (standartta kabul edilen boşluk).',
  'manpads|west|2020': '2020-2026 arasında seri teslimatı başlamış yeni tip yok.',
  'manpads|east|2020': '2020-2026 arasında seri teslimatı başlamış yeni tip yok.',
  'aa_gun|east|2010': 'Tunguska-M1 varyant eşiğini geçmiyor; yeni tip yok.',
  'radar|east|2020': 'Hizmete girişi açık kaynakla doğrulanan yeni Doğu kara radarı bulunamadı.',
  'ew|west|1950': 'Açık kaynak zayıf (standartta kabul edilen boşluk).',
  'ew|east|1950': 'Açık kaynak zayıf (standartta kabul edilen boşluk).',
  'ew|west|1960': 'Açık kaynak zayıf (standartta kabul edilen boşluk).',
  'ew|east|1960': 'Açık kaynak zayıf (standartta kabul edilen boşluk).',
  'ew|west|1970': 'Doğrulanabilen kara EW sistemi bulunamadı.',
  'ew|east|1980': 'Doğrulanabilen kara EW sistemi bulunamadı.',
  'ew|west|1990': 'Doğrulanabilen kara EW sistemi bulunamadı.',
  'ew|west|2000': 'Doğrulanabilen kara EW sistemi bulunamadı.',
  'ew|east|2020': 'Pole-21, Tirada-2, Palantin gibi sistemlerin yılları çelişkili ya da belirsiz.',
  'bomber|west|2020': 'B-21\'in birliğe ilk teslimi 2027\'de bekleniyor.',
  'bomber|east|1990': 'Bu onyılda yeni Doğu tipi ya da eşiği geçen varyant yok.',
  'helicopter|east|1950': 'Doğu\'da silahlı helikopter yok (standartta kabul edilen boşluk).',
  'helicopter|west|2020': '2020-2026 arasında yeni Batı taarruz helikopteri ya da eşiği geçen varyant hizmete girmedi.',
  'drone|west|1950': 'Muharip İHA yok (standartta kabul edilen boşluk).',
  'drone|east|1950': 'Muharip İHA yok (standartta kabul edilen boşluk).',
  'missile_ship|west|1950': 'Batı\'nın adanmış füze gemisi yok (standartta kabul edilen boşluk).',
  'missile_ship|east|1950': 'Komar ve P-15 füzesi 1960\'ta hizmete girdi.',
  'missile_ship|west|2010': 'Batı donanmaları fırkateyn ve korvete geçti; önem ölçütünü karşılayan yeni sınıf yok.',
  'submarine|east|2020': 'Yasen-M ve seri Lada tekneleri taban kayıtlarda; Çin\'in yeni tipleri için hizmet yılı yok.',
  // v21: yeni kategoriler (arastirma/loitering_munition.notlar.md, carrier.notlar.md)
  'loitering_munition|west|1950': 'Seri üretilmiş gezinen mühimmat yok; sınıf 1990\'larda Harpy ile doğdu.',
  'loitering_munition|east|1950': 'Seri üretilmiş gezinen mühimmat yok.',
  'loitering_munition|west|1960': 'Seri üretilmiş gezinen mühimmat yok.',
  'loitering_munition|east|1960': 'Seri üretilmiş gezinen mühimmat yok.',
  'loitering_munition|west|1970': 'Seri üretilmiş gezinen mühimmat yok.',
  'loitering_munition|east|1970': 'Seri üretilmiş gezinen mühimmat yok.',
  'loitering_munition|west|1980': 'Harpy\'nin ilk testi 1989; doğrulanan ilk teslim 1994 (1990\'lar sütunu).',
  'loitering_munition|east|1980': 'Seri üretilmiş gezinen mühimmat yok.',
  'loitering_munition|east|1990': 'Doğu\'nun yerli gezinen mühimmatı yok; Çin İsrail yapımı Harpy aldı (Batı kaydı).',
  'loitering_munition|east|2000': 'Hizmet yılı doğrulanan Doğu sistemi yok; ilk yerli sistem ASN-301 (2017).',
  'carrier|east|1950': 'Sovyetler ve Çin\'in uçak gemisi yok.',
  'carrier|east|2000': 'Yeni Doğu uçak gemisi hizmete girmedi; Liaoning 2012.',
};
const yrs = (r) => `${r.serviceFrom}-${r.serviceTo === null ? 'hizmette' : r.serviceTo}`;
const blok = (b) => (b === 'west' ? 'Batı' : 'Doğu');
const dec = (y) => Math.max(1950, Math.floor(y / 10) * 10);
const DECS = [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020];
const SUF = { 1950: 'ler', 1960: 'lar', 1970: 'ler', 1980: 'ler', 1990: 'lar', 2000: 'ler', 2010: 'lar', 2020: 'ler' };
const dn = (d) => `${d}'${SUF[d]}`;
const num = (v) => v.toFixed(1).replace('.', ',');

const L = [];
let total = 0, tw = 0, te = 0, single = 0;
for (const rs of Object.values(K.categories)) { total += rs.length; tw += rs.filter((r) => r.bloc === 'west').length; te += rs.filter((r) => r.bloc === 'east').length; single += rs.filter((r) => r.sources.length < 2).length; }
const byId = (k, id) => K.categories[k].find((r) => r.id === id);
const excluded = Object.values(K.categories).flat().filter((r) => r.exclude === true);
L.push('# Birlik kataloğu: kategori sıralamaları', '');
L.push(`Zorby Map kurgusal bir Model BM kriz haritasıdır; buradaki puanlar soyut oyun değeridir, gerçek teknik veri iddiası taşımaz. Bu belge \`docs/katalog/katalog.json\` dosyasının insan okuru için özetidir. Puanlama kuralları \`docs/katalog/STANDART.md\` içindedir.`, '');
L.push(`Katalogda ${Object.keys(K.categories).length} kategoride ${total} kayıt var: Batı ${tw}, Doğu ${te}. Değer \`shared/units.js\` içindeki \`combatValue\` ile hesaplandı (kategori ağırlıklı ortalama x çarpan). Sıralama standardın 6. bölümüne göre yapıldı: değer azalan, eşitlikte yeni hizmet yılı önce, o da eşitse Türkçe ada göre. Klasman harfleri: S 85 ve üstü, A 72-84,9, B 58-71,9, C 44-57,9, D 30-43,9, E 30'un altı. Harfler yalnız kategori içinde karşılaştırılır.`, '');
L.push('Yıllar sütununda "hizmette", sistemin 2026\'da en az bir ülkede aktif olduğunu gösterir.', '');

// Kapsam ozeti
L.push('## Kapsam özeti', '');
L.push('Hücrelerde Batı / Doğu kayıt sayısı vardır. Onyıl, hizmete giriş yılına göredir; 1950 öncesi giren ama 1950\'lerde yaygın olan sistemler 1950\'ler sütunundadır.', '');
L.push('| Kategori | Toplam | Batı | Doğu | ' + DECS.map(dn).join(' | ') + ' |');
L.push('|---|---|---|---|' + DECS.map(() => '---').join('|') + '|');
const gaps = [];
for (const [k, rs] of Object.entries(K.categories)) {
  const w = rs.filter((r) => r.bloc === 'west'), e = rs.filter((r) => r.bloc === 'east');
  const cells = DECS.map((d) => {
    const a = w.filter((r) => dec(r.serviceFrom) === d).length, b = e.filter((r) => dec(r.serviceFrom) === d).length;
    if (!a) gaps.push([k, 'west', d]);
    if (!b) gaps.push([k, 'east', d]);
    return `${a} / ${b}`;
  });
  L.push(`| ${k} | ${rs.length} | ${w.length} | ${e.length} | ${cells.join(' | ')} |`);
}
L.push('');

// Bosluklar
L.push('## Kalan boşluklar', '');
L.push('Aşağıdaki onyıllarda ilgili blokta kayıt yoktur. Boşluklar uydurma kayıtla doldurulmadı (standart 1.4).', '');
L.push('| Kategori | Blok | Onyıl | Neden |', '|---|---|---|---|');
for (const [k, b, d] of gaps) L.push(`| ${k} | ${blok(b)} | ${dn(d)} | ${GAP[`${k}|${b}|${d}`] || 'Araştırma notuna bakın.'} |`);
L.push('');

// Duzeltmeler
L.push('## Kalibrasyonda yapılan değişiklikler', '');
L.push('Aşağıdaki değişiklikler araştırma dosyalarına (`docs/katalog/arastirma/`) işlenmedi; `betikler/build.mjs` onları her üretimde `katalog.json` içinde uygular. Veri denetiminin (22 Kasım 2026) araştırma dosyalarında yaptığı düzeltme ve eklemeler `denetim-kara.md`, `denetim-destek.md`, `denetim-hava.md` ve `denetim-savunma-deniz.md` dosyalarındadır. Çapa kayıtların puanlarına dokunulmadı.', '');
L.push('### Puan ve çarpan düzeltmeleri', '');
L.push('| Kayıt | Kategori | Değişiklik | Değer önce | Değer sonra | Gerekçe |', '|---|---|---|---|---|---|');
for (const l of log.filter((x) => x.kind === 'duzeltme')) L.push(`| ${l.name} (\`${l.id}\`) | ${l.category} | ${l.change} | ${num(l.before)} | ${num(l.after)} | ${l.why} |`);
L.push('');
L.push('### Eklenen kayıtlar', '');
L.push('Her kategoride en bilinen beş Batı ve beş Doğu sistemi kontrol edildi. Eksik bulunanlar kaynakla eklendi:', '');
L.push('| Kayıt | Kategori | Blok | Değer | Gerekçe |', '|---|---|---|---|---|');
for (const l of log.filter((x) => x.kind === 'ekleme')) {
  const r = K.categories[l.category].find((x) => x.id === l.id);
  L.push(`| ${l.name} (\`${l.id}\`) | ${l.category} | ${blok(r.bloc)} | ${num(r.value)} | ${l.why} |`);
}
L.push('');
L.push('### Denetim sonucu değişiklik gerektirmeyenler', '');
L.push(`- Biçim denetimi: ${total} kaydın hepsi standart 5. bölümdeki sekiz maddeyi geçti (alanlar eksiksiz, puanlar 0-100 tam sayı, blok ve ülke kodu geçerli, yıllar tutarlı, id tekil, en az bir kaynak, çapalar sapmasız). Menzil tavanı aşan ya da çarpan kuralına aykırı kayıt yok.`);
L.push('- Çifte kayıt: aynı adı taşıyan kayıtların hepsi farklı dönem ya da standart 1.5 eşiğini geçen varyant (ABD piyadesi 1950-2024, SAS 1950/1980/2003, Iowa 1943/1982 gibi). Ad benzerliği olan M-30 (Sovyet obüsü) ile M30 (ABD havanı) ve iki Type 63 (Çin zırhlısı ve roketatarı) farklı ekipmandır. Birleştirilecek kayıt çıkmadı.');
L.push('- Eski kaydın yeni kayıttan yüksek kaldığı çiftler yalnız farklı alt sınıflar arasında (ağır tank ile tekerlekli tank avcısı, Bradley ile MRAP, Kirov ile füze korveti, Akula ile İran kıyı denizaltısı gibi). Aynı alt sınıfta dönem sırasını bozan kayıt yok.');
L.push('- Iowa (1982 modernizasyonu) değeri Arleigh Burke Flight I\'in biraz üstünde kalıyor; standart 2.2 zırhlı savaş gemisine 85 zırh öngördüğü için bilinçli bir sonuç olarak bırakıldı.');
{
  const n = byId('sam', 'sam-nasams'), p = byId('sam', 'sam-patriot-pac-2');
  L.push(`- NASAMS çarpanı veri denetiminde ${String(n.multiplier).replace('.', ',')} oldu (KARARLAR: 1994 bataryasının hazır füze sayısı); 1994 NASAMS (${num(n.value)}) PAC-2'nin (${num(p.value)}) ${n.value < p.value ? 'altında' : 'üstünde'}.`);
}
L.push('');

// Kararlar (KARARLAR.md) ve veri denetimi
L.push('## Kararlar ve veri denetimi', '');
L.push('Araştırmacıların açık bıraktığı noktalar `KARARLAR.md` içinde karara bağlandı; veri denetimi kararları araştırma dosyalarına işledi:', '');
L.push('- T-14 Armata (tank) ve J-35A (fighter) kalır; tanımlarında seri teslimatın sınırlı ya da yeni olduğu yazılı.');
L.push('- Blok: Ukrayna sistemleri (Stugna-P, BTR-4, 2S22 Bohdana, Ukrayna FPV İHA\'sı, Bukovel-AD) Batı, köken UA; PZR Grom Batı; Kuzey İttifakı Batı; Venezuela Bolivarcı Milisi Doğu.');
L.push('- Köken: Jaguar GB, Tiger FR, Roland FR, Sa\'ar 6 IL, JF-17 CN (Doğu), LAV-25 CA.');
L.push(`- ${excluded.map((r) => r.name).join(', ')}: \`exclude: true\` ile işaretli. Katalogda çapa ve ölçek örneği olarak durur, uygulama kopyasına (\`public/data/katalog.json\`) girmez.`);
L.push('- RPL-20 (machine_gun) ve KN-25 (rocket_artillery) kalır; tanımlarında teslimat beyanlarının çelişkili olduğu yazılı.');
L.push(`- Tek kaynaklı kayıt sayısı 477'den ${single} oldu. Kalanlarda ikinci kaynağın neden bulunamadığı \`rationale\` alanında ve denetim raporlarında yazılı.`);
L.push('');

// Kategori tablolari
L.push('## Kategori sıralamaları', '');
for (const [k, rs] of Object.entries(K.categories)) {
  const w = rs.filter((r) => r.bloc === 'west').length;
  L.push(`### ${k} (${TR[k]})`, '');
  L.push(`${rs.length} kayıt: Batı ${w}, Doğu ${rs.length - w}.`, '');
  L.push('| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |', '|---|---|---|---|---|---|---|');
  for (const r of rs) L.push(`| ${r.rank} | ${r.name.replace(/\|/g, '/')} | ${blok(r.bloc)} | ${r.origin} | ${yrs(r)} | ${num(r.value)} | ${r.klasman} |`);
  L.push('');
  // v22: ucak gemisinin azami hava araci sayisi ve onerilen hava grubu (STANDART carrier)
  if (k === 'carrier') {
    const all = Object.values(K.categories).flat();
    const ad = (id) => (all.find((x) => x.id === id) || { name: id }).name.replace(/\|/g, '/');
    L.push('#### Hava grubu', '');
    L.push('Azami: gemiye konuşlanabilen en çok hava aracı (`airWingMax`). Önerilen: dönemin tipik hava grubundan katalogda bulunan savaş uçağı, helikopter ve İHA kayıtları (`suggestedWing`). Kaynak ve gerekçe araştırma dosyasının `wingRationale` alanında.', '');
    L.push('| Ad | Azami | Önerilen hava grubu | Toplam |', '|---|---|---|---|');
    for (const r of rs) {
      const w = r.suggestedWing || [];
      L.push(`| ${r.name.replace(/\|/g, '/')} | ${r.airWingMax} | ${w.map((x) => `${x.count} ${ad(x.catalogId)}`).join(', ') || '-'} | ${w.reduce((s, x) => s + x.count, 0)} |`);
    }
    L.push('');
  }
}
fs.writeFileSync(new URL('../SIRALAMA.md', import.meta.url), L.join('\n'));
console.log('gaps', gaps.length, gaps.filter(([k, b, d]) => !GAP[`${k}|${b}|${d}`]).map((g) => g.join('|')));
