// v49 kol A, P-6 ve D-8: alttaki koordinat faresi olmayan ekranda ve harita kendi gidince merkezi yazar; klavyeyle gelinen haritanin
// cercevesi ve adi vardir, alanlar Tab sirasina girmez. Kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../yardimcilar/taraf-dom.mjs';

const src = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const { coordsFollow } = await import('../../public/js/map.js');

function setup(hover) {
  const on = {};
  const seen = [];
  const map = {
    c: { lat: 33.5, lng: 35.7 }, on(ev, fn) { (on[ev] ||= []).push(fn); return map; }, getCenter: () => map.c, getZoom: () => 6,
    containerPointToLatLng: (p) => ({ lat: map.c.lat + p.y, lng: map.c.lng + p.x }),
  };
  coordsFollow(map, { hover, show: (ll, z) => seen.push([ll.lat, ll.lng, z]), soon: (fn) => fn });
  const fire = (ev, e) => (on[ev] || []).forEach((fn) => fn(e));
  return { map, fire, last: () => seen[seen.length - 1], seen };
}

test('P-6: acilista ve harita gidince merkez; fare haritadayken farenin yeri, harita altindan kayinca o da tazelenir', () => {
  const t = setup(true);
  assert.deepEqual(t.last(), [33.5, 35.7, 6]);
  t.map.c = { lat: 47.78, lng: 34.71 };
  t.fire('moveend');
  assert.deepEqual(t.last(), [47.78, 34.71, 6], 'fare haritada degil');
  t.fire('mousemove', { latlng: { lat: 1, lng: 2 }, containerPoint: { x: 3, y: 4 } });
  assert.deepEqual(t.last(), [1, 2, 6]);
  t.map.c = { lat: 10, lng: 20 };
  t.fire('moveend');
  assert.deepEqual(t.last(), [14, 23, 6]);
  t.fire('mouseout');
  t.fire('moveend');
  assert.deepEqual(t.last(), [10, 20, 6]);
});

test('P-6: dokunmatikte dokunmanin urettigi fare hareketi merkezi ezmez', () => {
  const t = setup(false);
  t.fire('mousemove', { latlng: { lat: 1, lng: 2 }, containerPoint: { x: 3, y: 4 } });
  t.map.c = { lat: 47.78, lng: 34.71 };
  t.fire('moveend');
  assert.deepEqual(t.last(), [47.78, 34.71, 6]);
  assert.ok(!t.seen.some(([lat]) => lat === 1));
});

test('D-8: haritanin adi iki dilde, klavye odagi iceri cizilir, alanlar Tab sirasinda degil', () => {
  assert.match(src('js/map.js'), /setAttribute\('aria-label', t\('Harita[^']*', 'Map[^']*'\)\)/);
  assert.match(src('css/map.css'), /#map:focus-visible(::after)? \{[^}]*(outline|box-shadow)/);
  assert.match(src('js/render.js'), /setAttribute\('tabindex', '-1'\)/);
});
