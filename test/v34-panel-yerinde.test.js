// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Duman s27 Firefox kararsizligi: girisin
// ardindan ulke ve il verisi yuklenince ('countriesLoaded', 'admin1Loaded') sag panel her durumda zorla bastan
// kuruluyordu; oge seciliyken bu bosuna, kullanicinin o an bastigi dugme (ornek "Birligi bol") belgeden kalkiyordu.
// Oge paneli (buildItem) ulke verisi kullanmaz: zorla kurulum yalniz ulke ya da il seciliyken.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../public/js/panels/inspector.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const body = (name) => { const at = src.indexOf(`function ${name}(`); return src.slice(at, src.indexOf('\n}\n', at)); };

test('ulke ve il verisi yuklenince yalniz ulke secimi zorla yeniden kurulur', () => {
  assert.match(src, /store\.on\('countriesLoaded', \(\) => render\(countrySelected\(\)\)\);/);
  assert.match(src, /store\.on\('admin1Loaded', \(\) => render\(countrySelected\(\)\)\);/);
  assert.doesNotMatch(src, /store\.on\('(countriesLoaded|admin1Loaded)', \(\) => render\(true\)\);/);
  assert.match(body('countrySelected'), /store\.selection && store\.selection\.kind === 'country'/);
});

test('oge paneli ulke ve il verisine dayanmaz (zorla kurmama kararinin dayanagi)', () => {
  const b = body('buildItem');
  assert.ok(b.length > 1000, 'buildItem bulundu');
  for (const fn of ['getCountryFeature', 'getCountryName', 'getOriginalName', 'effectiveCountryGeometry', 'provinceInfo', 'admin1Count', 'admin1Mode', 'capitalFor']) {
    assert.equal(b.includes(fn), false, `buildItem ${fn} kullanmaz`);
  }
});
