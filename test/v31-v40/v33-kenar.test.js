// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v33 3.7 ve 3.8 (son iki madde).
// - Oge yollarinin SVG bolmeleri 0,5 payli cizicide (map-calm.js padPaneRenderers); Leaflet 1.9.4'un bolme cizicisi
//   onbellegi (_paneRenderers, _getPaneRenderer) beklendigi gibi.
// - Ulke adlari ve yer adlari: ekrana degen secim bugunku kuralla birebir; ekran disindaki yarim ekranlik pay ikinci
//   geciste, ekrandakinin ustune binmez, ayri sinir.
// - reshiftAll, cullNow ve cakisma yalniz moveend ve resize'a bagli; Leaflet zoomend'i hep moveend izler.
// - Ayiklama kuyrugu yalniz isaret ekleyince yollar bastan dizilmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ROOT = new URL('../../', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

test('3.7: padPaneRenderers bes bolmeye 0,5 payli SVG cizici koyar; kurulu olana dokunmaz; Leaflet ici yoksa bir sey yapmaz', async () => {
  const M = await import('../../public/js/map-calm.js');
  assert.deepEqual(M.PAD_PANES, ['zRegions', 'zLines', 'zMeasure', 'zCommand', 'zPickRing']);
  assert.equal(M.PANE_PAD, 0.5);
  const made = [];
  const Lf = { svg: (o) => { made.push(o); return { o }; } };
  const keep = { mine: true };
  const map = { _paneRenderers: { zLines: keep }, _getPaneRenderer() {} };
  assert.equal(M.padPaneRenderers(map, Lf), 4);
  assert.equal(map._paneRenderers.zLines, keep, 'kurulu cizici yerinde');
  assert.deepEqual(made, [{ pane: 'zRegions', padding: 0.5 }, { pane: 'zMeasure', padding: 0.5 }, { pane: 'zCommand', padding: 0.5 }, { pane: 'zPickRing', padding: 0.5 }]);
  assert.equal(M.padPaneRenderers({}, Lf), 0, 'Leaflet ici yok: is yok');
  assert.equal(M.padPaneRenderers(null, Lf), 0);
  // map.js bolmeler kurulunca, ilk yoldan (setView ve katmanlar) once cagirir
  const src = read('public/js/map.js');
  const at = src.indexOf('padPaneRenderers(map, L);');
  assert.ok(at > src.indexOf('for (const [name, z] of Object.entries(PANES))') && at < src.indexOf('map.setView(center, zoom);'));
});

test('3.7: Leaflet 1.9.4 bolme cizicisini _paneRenderers onbelleginden okur (yukseltmede bu test uyarir)', () => {
  const lf = read('node_modules/leaflet/dist/leaflet-src.js');
  assert.match(lf, /var version = "1\.9\.4";/);
  assert.match(lf, /_getPaneRenderer: function \(name\) \{\n\s+if \(name === 'overlayPane' \|\| name === undefined\) \{\n\s+return false;\n\s+\}\n\n\s+var renderer = this\._paneRenderers\[name\];\n\s+if \(renderer === undefined\) \{/);
  assert.match(lf, /var renderer = layer\.options\.renderer \|\| this\._getPaneRenderer\(layer\.options\.pane\)/);
});

test('3.8: Leaflet zoomend yalniz _moveEnd icinde ve hemen ardindan moveend; render.js yalniz moveend ve resize', () => {
  const lf = read('node_modules/leaflet/dist/leaflet-src.js');
  assert.equal((lf.match(/fire\('zoomend'\)/g) || []).length, 1, 'tek zoomend');
  assert.match(lf, /_moveEnd: function \(zoomChanged\) \{[\s\S]{0,120}if \(zoomChanged\) \{\n\s+this\.fire\('zoomend'\);\n\s+\}[\s\S]{0,200}return this\.fire\('moveend'\);/);
  const r = read('public/js/render.js');
  assert.match(r, /map\.on\('moveend resize', reshiftAll\);/);
  assert.match(r, /map\.on\('moveend resize', \(\) => cullNow\(\)\);/);
  assert.match(r, /map\.on\('moveend resize', queueCollisions\);/);
  assert.doesNotMatch(r, /map\.on\('[^']*zoomend[^']*', (reshiftAll|\(\) => cullNow\(\)|queueCollisions)\)/);
});

test('3.8: ayiklama kuyrugu yalniz yolu olan ekleneni siraya dizer', () => {
  const r = read('public/js/render.js');
  assert.match(r, /const added = cullAdded\.filter\(\(id\) => entries\.has\(id\) && pathNodes\(entries\.get\(id\)\)\.length\);/);
});

test('3.7: ulke adlari ve yer adlari iki geciste: ekrana degen secim eski kuralla, pay ayri sinirla', () => {
  const cl = read('public/js/countries-labels.js');
  assert.match(cl, /const near = !\(pt\.x < -150 \|\| pt\.y < -60 \|\| pt\.x > size\.x \+ 150 \|\| pt\.y > size\.y \+ 60\);/);
  assert.match(cl, /if \(!c\.near\) continue;\n\s+const r = rectOf\(c\);\n\s+if \(r\.r < 0 \|\| r\.l > size\.x \|\| r\.b < 0 \|\| r\.t > size\.y\) continue;/);
  // ikinci gecisin 'ekrana degiyor mu' karari olcekli kutuyla (son inceleme #1)
  assert.match(cl, /const ls = labelScale\(map\.getContainer\(\)\);/);
  assert.match(cl, /const sw = \(c\.w \* ls\) \/ 2 \+ CL_GAP;/);
  // gosterilen adin dikey kaymasi da sayilir (son duzeltme dogrulamasi #4)
  assert.match(cl, /const cy = c\.pt\.y \+ \(shownNow \? Number\.parseFloat\(shownNow\.root\.style\.getPropertyValue\('--zm-cl-dy'\)\) \|\| 0 : 0\);/);
  assert.match(cl, /if \(!\(c\.pt\.x \+ sw < 0 \|\| c\.pt\.x - sw > size\.x \|\| cy \+ sh < 0 \|\| cy - sh > size\.y\)\) continue; \/\/ ekrana degen ad yalniz 1\. geciste/);
  // olcek degisince yeniden (#3)
  assert.match(cl, /for \(const ev of \['labelScale', 'presentScale', 'presenting'\]\) store\.on\(ev, scheduleCountryLabels\);/);
  assert.match(cl, /if \(extra >= CL_MAX\) break;/);
  const m = read('public/js/map.js');
  // pay piksel penceresinden (Mercator'da esit) ve olcekli kutu (son inceleme #2, #3)
  assert.match(m, /const ob = L\.latLngBounds\(mapRef\.containerPointToLatLng\(\[-size\.x \/ 2, size\.y \* 1\.5\]\), mapRef\.containerPointToLatLng\(\[size\.x \* 1\.5, -size\.y \/ 2\]\)\);/);
  assert.match(m, /if \(!\(pt\.x \+ w \* k < 0 \|\| pt\.x - 6 \* k > size\.x \|\| pt\.y \+ 9 \* k < 0 \|\| pt\.y - 9 \* k > size\.y\)\) continue; \/\/ ekrana degen ad yalniz 1\. geciste/);
  assert.match(m, /if \(extra >= MAX_PLACES\) break;/);
  assert.match(m, /for \(const ev of \['labelScale', 'presentScale', 'presenting'\]\) store\.on\(ev, updatePlacesSoon\);/);
});

test('son inceleme #1-#2: labelScale etiket boyu, sunum ve yazdirma olcegini okur; en az 1', async () => {
  const M = await import('../../public/js/map-calm.js');
  const cls = (list) => ({ classList: { contains: (c) => list.includes(c) } });
  const vars = { '--zm-ls': '1.5', '--zm-ps': '2' };
  const prev = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({ getPropertyValue: (k) => vars[k] || '' });
  try {
    const box = {};
    assert.equal(M.labelScale(box, { body: cls([]) }), 1.5, 'etiket boyu');
    assert.equal(M.labelScale(box, { body: cls(['presenting']) }), 2, 'sunum olcegi');
    assert.equal(M.labelScale(box, { body: cls(['presenting', 'zm-printing']) }), 1, 'yazdirma');
    vars['--zm-ls'] = '';
    assert.equal(M.labelScale(box, { body: cls([]) }), 1, 'ayar yok');
    vars['--zm-ls'] = '0.8';
    assert.equal(M.labelScale(box, { body: cls([]) }), 1, 'en az 1 (temkinli)');
    assert.equal(M.labelScale(null, { body: cls([]) }), 1);
  } finally { globalThis.getComputedStyle = prev; }
});

test('son inceleme #7: komuta baglari, rozetleri ve presence yongasi iyimser tahmindeki yeri kullanir', () => {
  const cl = read('public/js/commandlinks.js');
  assert.match(cl, /import \{[^}]*\bpredictedGeometry\b[^}]*\} from '\.\/render\.js';/);
  assert.match(cl, /const g = predictedGeometry\(it\.id\);/);
  assert.match(cl, /'pick', 'items:predicted', 'markers:spread'\]\) store\.on\(ev, \(\) => redraw\(\)\);/);
  const pr = read('public/js/presence.js');
  assert.match(pr, /const pg = predictedGeometry\(id\);/);
  assert.match(pr, /const s = map \? itemShift\(map, src\) : 0;/);
  assert.match(pr, /store\.on\('items:predicted', \(\) => render\(\)\),/);
});

test('son duzeltme dogrulamasi #5: elde suruklenen isaretin yongasi yeniden cizimde de ikonla; birakis yankisina kadar', () => {
  const pr = read('public/js/presence.js');
  assert.match(pr, /const da = dragAt\.get\(id\);\n\s+const own = s \? \{ \.\.\.at0, lng: at0\.lng \+ s \} : at0;\n\s+const seen = da \|\| seenLatLng\(id, own\);/);
  assert.match(pr, /if \(d\.phase === 'end'\) \{ dragEnded\.add\(d\.id\); return; \}/);
  assert.match(pr, /for \(const id of dragEnded\) dragAt\.delete\(id\);/);
});
