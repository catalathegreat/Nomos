// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; SPEC-v20 3: hazir katalogun istemci baglantilari.
// Kaynak denetimi: sifirdan olusturma (Kategoriden baslat, createType) degismeden duruyor; "Hazir katalogdan ekle" ve
// ikonun birlik seciciligindeki "Katalogdan sec" ek yol; pencere modulu ve katalog verisi tembel yuklenir (ilk yukleme
// degismez); ekleme mevcut unitType:create islemiyle. Tarayicida davranis tools/duman/senaryolar/s20_katalog.py'de.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const WAR = read('public/js/panels/war.js');
const FORCES = read('public/js/panels/forces.js');
const WIN = read('public/js/panels/war-catalog.js');

function fnBody(src, head) {
  const at = src.indexOf(head);
  assert.ok(at >= 0, head);
  const end = src.indexOf('\n}\n', at);
  return src.slice(at, end + 2);
}

test('sifirdan olusturma degismedi: Kategoriden baslat secimi ve createType ayni', () => {
  const create = fnBody(WAR, 'async function createType(categoryKey) {');
  assert.match(create, /if \(\(store\.raw\.unitTypes \|\| \[\]\)\.length >= MAX_TYPES\)/);
  assert.match(create, /op\('unitType:create', \{\n {4}unitType: \{ \.\.\.categoryName\(cat\.key\), category: cat\.key, scores: defaultScores\(cat\.key\), multiplier: 1, rangeKm: cat\.rangeKm, targets: null, notes: '' \},\n {2}\}\)/);
  assert.ok(!/catalog/i.test(create), 'sifirdan olusturma katalog alanina dokunmaz');
  const section = fnBody(WAR, 'function catalogSection(use) {');
  assert.match(section, /el\('select\.input\.sm\.war-start', \{\n {4}dataset: \{ field: 'startCategory' \}, 'aria-label': t\('Kategoriden başlat', 'Start from a category'\),/);
  assert.match(section, /if \(key\) createType\(key\);/);
  assert.match(section, /t\('Kategoriden başlat…', 'Start from a category…'\)/);
  assert.match(section, /el\('div\.war-catalog-start', \{\}, start, fromCatalog\)/);
  assert.match(section, /t\('Hazır katalogdan ekle', 'Add from the ready catalog'\)/);
  // duzenleme akisi (ad, kategori, puan, carpan, menzil, Cogalt, Sil) ayni islevlerle
  for (const f of ['function typeBody(u, valueNodes) {', 'async function duplicateType(u) {', 'async function removeType(u) {', 'function changeCategory(u, key, typedName) {']) fnBody(WAR, f);
});

test('tembel yukleme: pencere modulu yalniz import() ile, veri yalniz pencere acilinca; ilk yukleme degismez', () => {
  for (const [ad, src] of [['war.js', WAR], ['forces.js', FORCES]]) {
    assert.ok(!/^import [^;]*war-catalog/m.test(src), `${ad} pencereyi statik import etmez`);
    assert.match(src, /await import\('\.\/war-catalog\.js'\)/, `${ad} import()`);
  }
  const index = read('public/index.html');
  assert.ok(!index.includes('katalog'), 'index.html katalogu yuklemez');
  const statik = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      const rel = `${d}/${e.name}`;
      if (e.isDirectory()) { if (e.name !== 'vendor') walk(rel); } else if (rel.endsWith('.js') && rel !== 'public/js/panels/war-catalog.js') {
        const src = read(rel);
        if (/^import [^;]*war-catalog\.js/m.test(src) || /['"`]\/data\/katalog\.json/.test(src)) statik.push(rel);
      }
    }
  };
  walk('public');
  assert.deepEqual(statik, [], 'katalog verisini ya da pencereyi statik yukleyen baska modul yok');
  assert.match(WIN, /export const CATALOG_URL = '\/data\/katalog\.json';/);
  assert.match(WIN, /if \(!loading\) \{/, 'veri bir kez indirilir');
  assert.match(WIN, /\.catch\(\(e\) => \{ loading = null; throw e; \}\)/, 'hata sonraki acilista yeniden dener');
});

test('ekleme mevcut unitType:create ile: toplu tek istek, tek kayit; tekrar ekleme ve tavan istemcide', () => {
  assert.match(WIN, /op\('unitType:create', \{ unitTypes: plan\.toAdd\.map\(\(rec\) => unitTypeFromRecord\(rec, data\.origins\)\) \}\)/);
  assert.match(WIN, /op\('unitType:create', \{ unitType: unitTypeFromRecord\(rec, data\.origins\) \}\)/);
  assert.match(WIN, /const plan = addPlan\(recs, existing\(\), force\);/);
  assert.match(WIN, /capWarning\(existing\(\)\.length, plan\.toAdd\.length, LIMITS\.unitTypes\)/);
  assert.match(WIN, /t\('Yine de ekle', 'Add anyway'\)/);
  assert.match(WIN, /extraClass: 'kat-modal'/);
  // her arayuz metni iki dilli (t ile cift)
  for (const m of WIN.matchAll(/\bt\('([^']*)'(\s*\))/g)) assert.fail(`tek dilli metin: ${m[1]}`);
});

test('ikon birlik satiri: "Katalogdan sec" kisayolu; mevcut tur secimi ayni kalir', () => {
  const add = fnBody(FORCES, 'function addLine(id, types, count, h) {');
  assert.match(add, /el\('option', \{ value: '' \}, t\('Birlik ekle…', 'Add a unit…'\)\),\n {2}el\('option', \{ value: FROM_CATALOG \}, t\('Katalogdan seç…', 'Pick from the catalog…'\)\),\n {2}\.\.\.types\.map\(\(u\) => el\('option', \{ value: u\.id \}, unitTypeName\(u\)\)\)\);/);
  assert.match(add, /if \(typeId === FROM_CATALOG\) \{ addFromCatalog\(id, h\); return; \}/);
  assert.match(add, /if \(typeId\) sendForces\(id, h, \(next\) => \{ next\.push\(\{ typeId, count: 1 \}\); \}\);/);
  const pick = fnBody(FORCES, 'async function addFromCatalog(id, h) {');
  assert.match(pick, /openCatalogWindow\(\{ single: true, category: unitCategoryOfIcon\(getIconDef\(icon\.key\)\.key\), item: h\.liveItem\(id\) \}\)/); // SPEC-v42 3.2: ikonun kategorisiyle acilir
  assert.match(pick, /next\.push\(\{ typeId, count: 1 \}\)/);
  assert.match(pick, /\(cur\.forces \|\| \[\]\)\.length >= MAX_LINES/);
  // katalog bosken de kisayol var (Savas sekmesini ac dugmesinin yaninda)
  assert.match(FORCES, /catalogButton\(id, h\), openWarButton\(t\('Savaş sekmesini aç', 'Open the War tab'\)\)/);
});

test('pencere: secim durumu cekirdek islevlerle (U-1, U-2), dugme etiketi (U-3), sira metni (U-9), depo yolu yok (U-7)', () => {
  assert.match(WIN, /repaintRows\(selectRecord\(selected, force, rec\.id, checked, single\)\);/);
  assert.match(WIN, /repaintRows\(addAgain\(selected, force, rec\.id, single\), rec\.id\);/);
  assert.ok(!/force\.add\(|selected\.add\(|selected\.clear\(/.test(WIN), 'secim kumesi yalniz cekirdek islevlerle degisir');
  assert.match(WIN, /btn\.textContent = primaryLabel\(create \? single : 'pick', selectedRecords\(\), existing\(\), force\);/);
  assert.match(WIN, /rankText\(rec, filter\.category, categoryLabel\)/);
  // U-9 asil yolu: suzgecsiz listede sira meta satirinda kategori adiyla ("Tank #1 · ABD · ...")
  assert.match(WIN, /el\('span\.kat-meta', \{\}, \[filter\.category \? '' : rankText\(rec, '', categoryLabel\), originName\(data\.origins, rec\.origin\), yearsText\(rec\), costOf\(rec\)\]/);
  assert.ok(!/['"`][^'"`]*docs\/katalog[^'"`]*['"`]/.test(WIN.replace(/^\s*\/\/.*$/gm, '')), 'arayuz metninde depo yolu yok');
  assert.match(WIN, /t\('Puanlar nasıl verildi\?', 'How were the scores set\?'\)/);
});

test('Cogalt: kopya kullanicinin kendi turudur, katalog bagini (catalogId) tasimaz (SPEC-v20 3.3)', () => {
  const dup = fnBody(WAR, 'async function duplicateType(u) {');
  assert.match(dup, /delete copy\.id;\n {2}delete copy\.catalogId;/);
});
