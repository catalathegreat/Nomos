// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. v34 bekcisi: duvar saatiyle sure siniri koyan basarim
// testleri (SPEC-v26 4.4, SPEC-v27 2.5, SPEC-v29 kabul 12) npm test'in ikinci, seri asamasinda kosar. Paralel takimin kendi
// yuku bu olcumleri sisiriyordu (kabul 12'de duvar 3,7 sn iken ana is parcacigi CPU'su 1,44 sn). Bekci: betik iki asamali ve
// tasinabilir (Windows'ta npm betigi cmd.exe'de kosar), basarim testleri paralel asamaya geri donmez ve kaybolmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = new URL('../../', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const ONEK = 'node --import ./test/ortam-temiz.mjs --test ';
// Basliklar parcalardan kurulur: bu dosyanin kendi kaynagi taramada eslesmesin
const BASLIK = {
  'v29-il-aktar-basarim.test.js': ['kabul', '12:'],
  'v27-kiyi-basarim.test.js': ['SPEC-v27', '2.5:'],
  'v26-cephe-basarim.test.js': ['SPEC-v26', '4.4:'],
  // SPEC-v39 kabul 16 (v39 Asama 1 incelemesi: test/v39-zaman.test.js'ten tasindi)
  'v39-zaman-basarim.test.js': ['kabul', '16:'],
  'v47-onizleme-basarim.test.js': ['SPEC-v47', 'A6:'],
};
const testBasligi = (parca) => `test('${parca.join(' ')}`;

test('v34: npm test iki asamali; ikinci asama yalniz basarim klasorunu tek tek kosar, ikisi de ortam-temiz ile', () => {
  const betik = JSON.parse(read('package.json')).scripts.test;
  assert.ok(!betik.includes(';'), 'cmd.exe ; ile komut ayirmaz');
  const parcalar = betik.split(' && ');
  assert.equal(parcalar.length, 2, betik);
  for (const p of parcalar) assert.ok(p.startsWith(ONEK), p);
  assert.equal(parcalar[0], `${ONEK}"test/*.test.js"`);
  assert.equal(parcalar[1], `${ONEK}--test-concurrency=1 "test/basarim/*.test.js"`);
  // * bolu isaretini gecmez: basarim dosyalari ilk asamaya girmez
  if (typeof path.matchesGlob === 'function') {
    assert.equal(path.matchesGlob('test/basarim/v27-kiyi-basarim.test.js', 'test/*.test.js'), false);
    assert.equal(path.matchesGlob('test/basarim/v27-kiyi-basarim.test.js', 'test/basarim/*.test.js'), true);
    assert.equal(path.matchesGlob('test/basarim/olcum.js', 'test/basarim/*.test.js'), false);
  }
});

test('v34: basarim klasorunde tam olarak BASLIK tablosundaki test dosyalari; her biri kendi basligini tasir, olcum.js kullanir, .test.js ice aktarmaz', () => {
  const klasor = new URL('test/basarim/', ROOT);
  const testler = fs.readdirSync(klasor).filter((f) => f.endsWith('.test.js')).sort();
  assert.deepEqual(testler, Object.keys(BASLIK).sort());
  for (const f of testler) {
    const src = read(`test/basarim/${f}`);
    assert.ok(src.includes(testBasligi(BASLIK[f])), `${f}: ${testBasligi(BASLIK[f])}`);
    assert.match(src, /from '\.\/olcum\.js';/, f);
    assert.doesNotMatch(src, /from '[^']*\.test\.js'/, `${f}: bir .test.js ice aktarmak onun butun testlerini ikinci asamada yeniden kosturur`);
    // Karar duvar saatiyle (sozlesme "makine bosken duvar saati"); CPU yalniz olculur ve hata metnine yazilir. CPU hicbir
    // karsilastirmaya (assert, dongu ya da durma kosulu, ara degisken) girmez
    assert.match(src, /performance\.now\(\)/, f);
    assert.doesNotMatch(src, /\bcpu\b\s*[<>]|[<>]=?\s*[\w.]*\bcpu\b|isParcacigiMs\(\)\s*[<>]/i, `${f}: CPU ile karar verilmez`);
    for (const satir of src.split('\n').filter((l) => /assert\.ok\(/.test(l))) assert.doesNotMatch(satir, /assert\.ok\([^,]*cpu[^,]*</i, `${f}: CPU ile karar verilmez`);
  }
});

test('v34: basarim testleri paralel asamaya geri donmedi (ust duzey test dosyalarinda basliklari yok)', () => {
  const kendi = path.basename(new URL(import.meta.url).pathname);
  const dosyalar = fs.readdirSync(new URL('test/', ROOT)).filter((f) => f.endsWith('.test.js') && f !== kendi);
  assert.ok(dosyalar.length > 100);
  for (const f of dosyalar) {
    const src = read(`test/${f}`);
    for (const parca of Object.values(BASLIK)) assert.ok(!src.includes(testBasligi(parca)), `${f}: ${testBasligi(parca)} paralel asamada`);
  }
});

test('v34: olcum.js yardimcilari: doluluk 0-1, bos aralikta 0; is parcacigi CPU suresi sayi ya da NaN', async () => {
  const { cpuAnlik, doluluk, isParcacigiMs, PENCERE_BEKLEME_MS } = await import('../yardimcilar/basarim/olcum.js');
  const a = cpuAnlik();
  assert.equal(doluluk(a, a), 0);
  let x = 0;
  const son = performance.now() + 30;
  while (performance.now() < son) x += Math.sqrt(x + 1);
  const d = doluluk(a, cpuAnlik());
  assert.ok(d >= 0 && d <= 1, `${d}`);
  const k = isParcacigiMs();
  assert.ok(typeof k === 'number' && (Number.isNaN(k) || k >= 0));
  // en cok bes pencere, artan bekleme
  assert.equal(PENCERE_BEKLEME_MS.length, 4);
  for (let i = 1; i < PENCERE_BEKLEME_MS.length; i++) assert.ok(PENCERE_BEKLEME_MS[i] > PENCERE_BEKLEME_MS[i - 1]);
  // kabul 12'nin bekleme butcesi bir dakika: gercek bir yavaslamada test asili kalmaz (kaynak okunur; test dosyasini ice
  // aktarmak testini kosturur)
  assert.match(read('test/basarim/v29-il-aktar-basarim.test.js'), /export const BEKLEME_BUTCESI_MS = 60000;[\s\S]*if \(beklenen \+ w > BEKLEME_BUTCESI_MS\) break;/);
  assert.ok(x > 0);
});
