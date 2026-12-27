// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; hazir birlik katalogunun uygulama kopyasini uretir
// (docs/SPEC-v20.md 2). Puanlar soyut 0-100 oyun degeridir; katalogda gercek teknik veri yoktur.
// Kullanim: node tools/katalog_uret.mjs [--girdi docs/katalog/katalog.json] [--cikti public/data/katalog.json]
// Girdi: docs/katalog/betikler/build.mjs ciktisi ({ version, generated, standard, categories: { <kategori>: [kayit] } }).
// Cikti: public/data/katalog.json. Her kayitta yalniz UYGULAMA_ALANLARI; kaynak adresleri (sources), puan gerekcesi
// (rationale), variantOf ve exclude: true kayitlar girmez. Her kayit shared/schema.js normalizeUnitType'tan aynen gecmeli
// (puan, carpan, menzil degismeden) ve deger combatValue ile ayni olmali; olmazsa betik iki dilli hatayla durur ve dosya
// yazilmaz. Ulke adlari uygulamanin kendi ulke adi kaynagindan (public/data/countries-50m.geojson, Natural Earth
// name/nameTr) alinir; katalogdaki ISO 3166-1 alpha-2 kodu asagidaki tabloyla alpha-3'e cevrilir. Artik var olmayan
// devletlerin (SU, DD, CS, YU) adlari bu dosyada sabittir. Betik tekrar kosulabilir: ayni girdi ayni baytlari verir.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normalizeUnitType } from '../../shared/schema.js';
import { UNIT_CATEGORIES, combatValue } from '../../shared/units.js';
import { EMBARK_CATEGORIES, AIR_WING_MAX_LIMIT, airWingMaxOf } from '../../shared/airwing.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const VARSAYILAN_GIRDI = path.join(ROOT, 'docs', 'katalog', 'katalog.json');
export const VARSAYILAN_CIKTI = path.join(ROOT, 'public', 'data', 'katalog.json');
export const VARSAYILAN_ULKELER = path.join(ROOT, 'public', 'data', 'countries-50m.geojson');

// Uygulama kopyasindaki kayit alanlari, bu sirayla
export const UYGULAMA_ALANLARI = Object.freeze(['id', 'name', 'nameEn', 'category', 'bloc', 'origin', 'serviceFrom', 'serviceTo',
  'scores', 'multiplier', 'rangeKm', 'desc', 'descEn', 'value', 'rank', 'klasman']);
// SPEC-v22: yalniz ucak gemisi kaydinda ve kaynakta varsa, UYGULAMA_ALANLARI'nin ardinda airWingMax, suggestedWing. airWingMax gemi basina en
// cok hava araci (0-200 tam sayi), suggestedWing o geminin donemindeki tipik hava grubu [{ catalogId, count }] (yalniz katalogdaki
// savas ucagi, helikopter ve IHA kayitlari; toplam airWingMax'i asmaz). Alan yoksa kayit eskisiyle bayt bayt ayni
export const KATALOG_ID_RE = /^[a-z0-9-]{1,80}$/;
export const KLASMANLAR = Object.freeze(['S', 'A', 'B', 'C', 'D', 'E']);
export const YIL_EN_AZ = 1900;
export const YIL_EN_COK = 2100;
const METIN_EN_COK = 600;

// ISO 3166-1 alpha-2 -> alpha-3 (Natural Earth kodu). Katalogda yeni bir ulke kodu gorulurse buraya eklenir; tabloda
// olmayan kod betigi durdurur (sessizce kodla yazilmaz).
const ISO3 = Object.freeze({
  AE: 'ARE', AF: 'AFG', AL: 'ALB', AM: 'ARM', AO: 'AGO', AR: 'ARG', AT: 'AUT', AU: 'AUS', AZ: 'AZE', BA: 'BIH', BD: 'BGD',
  BE: 'BEL', BG: 'BGR', BH: 'BHR', BR: 'BRA', BY: 'BLR', CA: 'CAN', CH: 'CHE', CL: 'CHL', CN: 'CHN', CO: 'COL', CU: 'CUB',
  CY: 'CYP', CZ: 'CZE', DE: 'DEU', DK: 'DNK', DZ: 'DZA', EE: 'EST', EG: 'EGY', ER: 'ERI', ES: 'ESP', ET: 'ETH', FI: 'FIN',
  FR: 'FRA', GB: 'GBR', GE: 'GEO', GR: 'GRC', HR: 'HRV', HU: 'HUN', ID: 'IDN', IE: 'IRL', IL: 'ISR', IN: 'IND', IQ: 'IRQ',
  IR: 'IRN', IS: 'ISL', IT: 'ITA', JO: 'JOR', JP: 'JPN', KG: 'KGZ', KH: 'KHM', KP: 'PRK', KR: 'KOR', KW: 'KWT', KZ: 'KAZ',
  LA: 'LAO', LB: 'LBN', LT: 'LTU', LU: 'LUX', LV: 'LVA', LY: 'LBY', MA: 'MAR', MD: 'MDA', ME: 'MNE', MK: 'MKD', MM: 'MMR',
  MN: 'MNG', MX: 'MEX', MY: 'MYS', NG: 'NGA', NL: 'NLD', NO: 'NOR', NZ: 'NZL', OM: 'OMN', PH: 'PHL', PK: 'PAK', PL: 'POL',
  PT: 'PRT', QA: 'QAT', RO: 'ROU', RS: 'SRB', RU: 'RUS', SA: 'SAU', SD: 'SDN', SE: 'SWE', SG: 'SGP', SI: 'SVN', SK: 'SVK',
  SO: 'SOM', SY: 'SYR', TH: 'THA', TJ: 'TJK', TM: 'TKM', TN: 'TUN', TR: 'TUR', TW: 'TWN', UA: 'UKR', US: 'USA', UZ: 'UZB',
  VE: 'VEN', VN: 'VNM', YE: 'YEM', ZA: 'ZAF',
});

// ISO'nun eski kodlari (docs/katalog/STANDART.md 1.3): Natural Earth'te yoklar
const ESKI_DEVLETLER = Object.freeze({
  SU: { name: 'Sovyetler Birliği', nameEn: 'Soviet Union' },
  DD: { name: 'Doğu Almanya', nameEn: 'East Germany' },
  CS: { name: 'Çekoslovakya', nameEn: 'Czechoslovakia' },
  YU: { name: 'Yugoslavya', nameEn: 'Yugoslavia' },
});

// Iki dilli hata (shared/schema.js bilingualError ile ayni bicim: message TR, messageEn EN)
export function hata(tr, en) {
  const e = new Error(tr);
  e.messageEn = en;
  return e;
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => Number.isInteger(v);

// Kaynaktaki kayitlar tek dizide: { categories: { k: [..] } } ya da { records: [..] }
export function kayitlariTopla(kaynak) {
  if (!isObj(kaynak)) throw hata('Katalog girdisi bir JSON nesnesi değil', 'The catalog input is not a JSON object');
  if (Array.isArray(kaynak.records)) return kaynak.records;
  if (!isObj(kaynak.categories)) throw hata('Katalog girdisinde categories alanı yok', 'The catalog input has no categories field');
  const out = [];
  for (const list of Object.values(kaynak.categories)) {
    if (!Array.isArray(list)) throw hata('Katalog girdisindeki bir kategori dizi değil', 'A category in the catalog input is not an array');
    out.push(...list);
  }
  return out;
}

// Natural Earth geojson -> Map(alpha-3 -> { name (TR), nameEn })
export function ulkeAdlari(geojson) {
  const map = new Map();
  for (const f of Array.isArray(geojson && geojson.features) ? geojson.features : []) {
    const p = isObj(f && f.properties) ? f.properties : {};
    const code = String((typeof f.id === 'string' && f.id) || p.code || '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code) || map.has(code)) continue;
    const nameEn = typeof p.name === 'string' ? p.name : '';
    const name = (typeof p.nameTr === 'string' && p.nameTr) || nameEn;
    if (name || nameEn) map.set(code, { name, nameEn: nameEn || name });
  }
  return map;
}

// Kod -> { name, nameEn } ya da hata
export function ulkeAdi(kod, ulkeler) {
  if (ESKI_DEVLETLER[kod]) return { ...ESKI_DEVLETLER[kod] };
  const iso3 = ISO3[kod];
  const ad = iso3 && ulkeler ? ulkeler.get(iso3) : null;
  if (!ad) {
    throw hata(`Ülke kodunun adı bulunamadı: ${kod} (tools/katalog_uret.mjs ISO3 tablosuna ekleyin)`,
      `No name found for the country code ${kod} (add it to the ISO3 table in tools/katalog_uret.mjs)`);
  }
  return { name: ad.name, nameEn: ad.nameEn };
}

function metinMi(v, bos = false) {
  return typeof v === 'string' && v.length <= METIN_EN_COK && (bos || v.trim().length > 0);
}

// Tek kaydi denetler ve uygulama kopyasini doner. Hata: kaydin kimligiyle iki dilli
export function kayitDonustur(r) {
  const kim = isObj(r) && typeof r.id === 'string' ? r.id : '?';
  const bozuk = (alan) => hata(`Katalog kaydı geçersiz (${kim}): ${alan}`, `Invalid catalog record (${kim}): ${alan}`);
  if (!isObj(r)) throw bozuk('kayıt / record');
  if (!KATALOG_ID_RE.test(String(r.id || ''))) throw bozuk('id');
  if (!metinMi(r.name)) throw bozuk('name');
  if (!metinMi(r.nameEn)) throw bozuk('nameEn');
  if (r.bloc !== 'west' && r.bloc !== 'east') throw bozuk('bloc');
  if (!/^[A-Z]{2}$/.test(String(r.origin || ''))) throw bozuk('origin');
  if (!isInt(r.serviceFrom) || r.serviceFrom < YIL_EN_AZ || r.serviceFrom > YIL_EN_COK) throw bozuk('serviceFrom');
  if (r.serviceTo !== null && (!isInt(r.serviceTo) || r.serviceTo < r.serviceFrom || r.serviceTo > YIL_EN_COK)) throw bozuk('serviceTo');
  if (!metinMi(r.desc, true) || !metinMi(r.descEn, true)) throw bozuk('desc / descEn');
  if (!isInt(r.rank) || r.rank < 1) throw bozuk('rank');
  if (!KLASMANLAR.includes(r.klasman)) throw bozuk('klasman');
  if (!isObj(r.scores)) throw bozuk('scores');
  const gemi = r.category === 'carrier';
  if (r.airWingMax !== undefined && (!gemi || !isInt(r.airWingMax) || r.airWingMax < 0 || r.airWingMax > AIR_WING_MAX_LIMIT)) throw bozuk('airWingMax');
  if (r.suggestedWing !== undefined) {
    const ok = gemi && Array.isArray(r.suggestedWing) && r.suggestedWing.length > 0 && r.suggestedWing.every((x) => isObj(x)
      && KATALOG_ID_RE.test(String(x.catalogId || '')) && isInt(x.count) && x.count >= 1 && x.count <= AIR_WING_MAX_LIMIT && Object.keys(x).length === 2);
    if (!ok || new Set(r.suggestedWing.map((x) => x.catalogId)).size !== r.suggestedWing.length) throw bozuk('suggestedWing');
  }
  let u;
  try {
    u = normalizeUnitType({
      name: r.name, category: r.category, scores: r.scores, multiplier: r.multiplier, rangeKm: r.rangeKm,
      ...(r.airWingMax !== undefined ? { airWingMax: r.airWingMax } : {}),
    });
  } catch (e) {
    throw bozuk(`category (${e.message})`);
  }
  // normalizeUnitType puanlari kategorinin sordugu alanlara indirir, sinir disini kirpar: kayit oldugu gibi gecmeli
  const ayni = Object.keys(u.scores).length === Object.keys(r.scores).length
    && Object.entries(r.scores).every(([k, v]) => u.scores[k] === v);
  if (!ayni) throw bozuk('scores (normalizeUnitType)');
  if (u.multiplier !== r.multiplier) throw bozuk('multiplier');
  if (u.rangeKm !== r.rangeKm) throw bozuk('rangeKm');
  if (combatValue(u) !== r.value) throw bozuk(`value (combatValue ${combatValue(u)})`);
  if (r.airWingMax !== undefined && u.airWingMax !== r.airWingMax) throw bozuk('airWingMax (normalizeUnitType)');
  const out = {};
  for (const k of UYGULAMA_ALANLARI) out[k] = k === 'scores' ? { ...u.scores } : r[k];
  if (r.airWingMax !== undefined) out.airWingMax = r.airWingMax;
  if (r.suggestedWing !== undefined) out.suggestedWing = r.suggestedWing.map((x) => ({ catalogId: x.catalogId, count: x.count }));
  return out;
}

// SPEC-v22: onerilen hava gruplari katalogun kendi kayitlarina isaret etmeli (dislanan kayit sayilmaz): tur gemiye binebilmeli
// (savas ucagi, helikopter, IHA), toplam geminin kapasitesini (airWingMax, yoksa varsayilan) asmamali
export function havaGrubuDenetle(kayitlar) {
  const byId = new Map(kayitlar.map((r) => [r.id, r]));
  for (const r of kayitlar) {
    if (!r.suggestedWing) continue;
    const bozuk = (alan) => hata(`Katalog kaydı geçersiz (${r.id}): ${alan}`, `Invalid catalog record (${r.id}): ${alan}`);
    for (const x of r.suggestedWing) {
      const hedef = byId.get(x.catalogId);
      if (!hedef) throw bozuk(`suggestedWing (${x.catalogId} katalogda yok / not in the catalog)`);
      if (!EMBARK_CATEGORIES.includes(hedef.category)) throw bozuk(`suggestedWing (${x.catalogId}: ${hedef.category})`);
    }
    const toplam = r.suggestedWing.reduce((n, x) => n + x.count, 0);
    if (toplam > airWingMaxOf(r)) throw bozuk(`suggestedWing (${toplam} > airWingMax ${airWingMaxOf(r)})`);
  }
}

// Kaynak -> uygulama kopyasi. Kayit sirasi: shared/units.js kategori sirasi, kategori icinde kaynak sirasi (rank);
// sira dislanan kayitlardan sonra 1..n yeniden numaralanir
export function uretKatalog(kaynak, { ulkeler } = {}) {
  const ham = kayitlariTopla(kaynak).filter((r) => !(isObj(r) && r.exclude === true));
  const kayitlar = ham.map(kayitDonustur);
  const ids = new Set();
  for (const r of kayitlar) {
    if (ids.has(r.id)) throw hata(`Katalogda yinelenen kimlik: ${r.id}`, `Duplicate id in the catalog: ${r.id}`);
    ids.add(r.id);
  }
  havaGrubuDenetle(kayitlar);
  const sira = new Map(UNIT_CATEGORIES.map((c, i) => [c.key, i]));
  const records = kayitlar.map((r, i) => ({ r, i }))
    .sort((a, b) => (sira.get(a.r.category) - sira.get(b.r.category)) || (a.r.rank - b.r.rank) || (a.i - b.i))
    .map((x) => x.r);
  // Dislanan (exclude) kayittan sonra sira kategori icinde yeniden verilir: arayuz #rank gosterir, atlama olmaz
  const say = new Map();
  for (const r of records) {
    const n = (say.get(r.category) || 0) + 1;
    say.set(r.category, n);
    r.rank = n;
  }
  const origins = {};
  for (const kod of [...new Set(records.map((r) => r.origin))].sort()) origins[kod] = ulkeAdi(kod, ulkeler);
  return {
    version: Number.isFinite(kaynak.version) ? kaynak.version : 1,
    generated: typeof kaynak.generated === 'string' ? kaynak.generated : '',
    standard: 'docs/katalog/STANDART.md',
    count: records.length,
    origins,
    records,
  };
}

// Dosya metni: ust alanlar tek satirda, her kayit kendi satirinda (fark okunur kalir), LF
export function katalogMetni(k) {
  const { records, ...ust } = k;
  const bas = JSON.stringify(ust);
  return `${bas.slice(0, -1)},"records":[\n${records.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`;
}

function jsonOku(dosya, tr, en) {
  let metin;
  try {
    metin = fs.readFileSync(dosya, 'utf8');
  } catch {
    throw hata(`${tr} bulunamadı: ${dosya}`, `${en} not found: ${dosya}`);
  }
  try {
    return JSON.parse(metin);
  } catch {
    throw hata(`${tr} okunamadı (geçersiz JSON): ${dosya}`, `${en} could not be read (invalid JSON): ${dosya}`);
  }
}

// Dosyadan dosyaya. Doner: { count, bytes, cikti }
export function uret({ girdi = VARSAYILAN_GIRDI, cikti = VARSAYILAN_CIKTI, ulkeDosyasi = VARSAYILAN_ULKELER } = {}) {
  const kaynak = jsonOku(girdi, 'Katalog girdisi', 'The catalog input');
  const ulkeler = ulkeAdlari(jsonOku(ulkeDosyasi, 'Ülke adı dosyası', 'The country name file'));
  const metin = katalogMetni(uretKatalog(kaynak, { ulkeler }));
  fs.mkdirSync(path.dirname(cikti), { recursive: true });
  const gecici = `${cikti}.yeni`;
  fs.writeFileSync(gecici, metin);
  fs.renameSync(gecici, cikti);
  return { count: JSON.parse(metin).count, bytes: Buffer.byteLength(metin), cikti };
}

export function argumanlar(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const at = argv[i].indexOf('=');
    const ad = at > 0 ? argv[i].slice(0, at) : argv[i];
    const al = () => (at > 0 ? argv[i].slice(at + 1) : argv[++i]);
    if (ad === '--girdi') out.girdi = path.resolve(al() || '');
    else if (ad === '--cikti') out.cikti = path.resolve(al() || '');
    else if (ad === '--ulkeler') out.ulkeDosyasi = path.resolve(al() || '');
    else throw hata(`Bilinmeyen seçenek: ${argv[i]}`, `Unknown option: ${argv[i]}`);
  }
  return out;
}

function main() {
  try {
    const r = uret(argumanlar(process.argv.slice(2)));
    console.log(`  ${r.count} kayıt yazıldı / records written: ${path.relative(ROOT, r.cikti).replace(/\\/g, '/')} (${r.bytes} bayt / bytes)`);
  } catch (e) {
    console.error(`  ${e.message}\n  ${e.messageEn || e.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
