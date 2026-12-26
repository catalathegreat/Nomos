// v49 kol A, P-8: kayitli yer ve ayar yoksa harita izleyicinin gordugu ogeleri ve ulkeleri icine alarak acilir; kullanici dokunana
// kadar yer kaydedilmez; "Ülkeleri kur" ve "Birlik koy" yalniz ulke ekranda degilse goturur. Kurgusal kriz haritasi, zararsiz yazilim.
import '../yardimcilar/taraf-dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { tightBox, boxOnScreen } = await import('../../public/js/view-copy.js');
const { chooseInitialView } = await import('../../shared/views.js');
const src = (f) => readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const pt = (x, y) => ({ type: 'Point', coordinates: [x, y] });

test('ortak kutu: ogeler ve hazir ulke kutulari birlikte, 180 asilinca dar yandan', () => {
  assert.deepEqual(tightBox([pt(35, 48), [22, 44, 40, 52], null]), [22, 44, 40, 52]);
  assert.deepEqual(tightBox([[170, -20, 179, -10], [-178, -20, -175, -15]]), [170, -20, 185, -10]);
  assert.equal(tightBox([]), null);
});

test('ekranda mi: yarisindan cogu gorunuyorsa ya da ortayi kapliyorsa harita oynamaz; dunya kopyasinda da', () => {
  const leb = [35, 33, 36.6, 34.7];
  assert.equal(boxOnScreen(leb, [30, 30, 42, 37]), true);
  assert.equal(boxOnScreen(leb, [390, 30, 402, 37]), true);
  assert.equal(boxOnScreen([22, 44, 40, 52], [30, 30, 42, 37]), false, 'Ukrayna ekranda degil');
  assert.equal(boxOnScreen([22, 44, 40, 52], [30, 47, 32, 49]), true, 'ulkenin icindeyiz');
  assert.equal(boxOnScreen(leb, [36.4, 30, 48, 37]), false, 'yalniz ucu gorunuyor');
  assert.equal(boxOnScreen([35, 33, 35, 33], [30, 30, 42, 37]), true, 'nokta');
});

test('icerikle acilis yalniz varsayilanda; kayit, atanmis acilis ve oturum ayari onde', () => {
  assert.equal(chooseInitialView({}).source, 'default');
  assert.equal(chooseInitialView({ saved: { c: [1, 2], z: 5 } }).source, 'saved');
  assert.equal(chooseInitialView({ settings: { center: [1, 2], zoom: 4 } }).source, 'settings');
  const fallback = { lat: 33.5, lng: 35.7, zoom: 6 };
  assert.equal(chooseInitialView({ settings: { center: [33.5, 35.7], zoom: 6 }, fallback }).source, 'default', 'dogustan gelen ayar secim degil');
  assert.equal(chooseInitialView({ settings: { center: [33.5, 35.7], zoom: 7 }, fallback }).source, 'settings');
  const map = src('map.js');
  assert.match(map, /openAuto = first\.source === 'default';/);
  assert.match(map, /if \(!viewKey \|\| !mapRef \|\| openAuto\) return;/);
  // gizlilik: yalniz suzulmus gorunum okunur, ham durum degil
  const fit = map.slice(map.indexOf('export function fitContent'), map.indexOf('// SPEC-v15 5: son gezilen yeri yaz.'));
  assert.match(fit, /store\.view\(\)\.items/);
  assert.doesNotMatch(fit, /store\.raw|rawItem/);
  const home = src('homeview.js');
  assert.match(home, /const seenCountries = \(\) => Object\.keys\(store\.view\(\)\.govs/);
});
