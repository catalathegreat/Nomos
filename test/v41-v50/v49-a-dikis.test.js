// v49 kol A, H-3, H-4, H-7, H-8: 180. meridyenin iki yani ve dunya kopyalari. Yapistirma ogeleri yan yana tutar, KML ve GeoJSON
// kisa yolu okur, disari -180..180 yazilir ve geri alinca ayni yere gelir, yeni oge -180..180 dunyasinda dogar.
// Kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi.
import '../yardimcilar/taraf-dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.L = { latLng: (a, b) => (a && typeof a === 'object' ? a : { lat: a, lng: b }) };
const K = await import('../../public/js/io/kml.js');
const { tightShifts } = await import('../../public/js/world-seam.js');
const { tightBox } = await import('../../public/js/view-copy.js');
const { store } = await import('../../public/js/store.js');
const D = await import('../../public/js/draw.js');
const R = await import('../../public/js/render.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');

// ---- kucuk XML okuyucu (yalniz bu testin urettigi dosyalar icin)
class Dom {
  parseFromString(src) {
    const root = { nodeType: 9, childNodes: [] };
    const stack = [root];
    const dec = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    for (const m of src.matchAll(/<(\/?)([\w:]+)((?:\s+[\w:]+="[^"]*")*)\s*(\/?)>|([^<]+)|<\?[^>]*>/g)) {
      const top = stack[stack.length - 1];
      if (m[5] !== undefined) { top.childNodes.push({ nodeType: 3, textContent: dec(m[5]) }); continue; }
      if (!m[2]) continue;
      if (m[1]) { stack.pop(); continue; }
      const attrs = Object.fromEntries([...m[3].matchAll(/([\w:]+)="([^"]*)"/g)].map((a) => [a[1], dec(a[2])]));
      const n = { nodeType: 1, localName: m[2], childNodes: [], getAttribute: (k) => attrs[k] ?? null, get textContent() { return this.childNodes.map((c) => c.textContent).join(''); } };
      top.childNodes.push(n);
      if (!m[4]) stack.push(n);
    }
    root.documentElement = root.childNodes.find((n) => n.nodeType === 1);
    return root;
  }
}
const readKml = (text) => K.parseKML(text, { DOMParser: Dom }).layers.flatMap((l) => l.items);
const kmlOf = (xml) => readKml(`<kml><Document><name>x</name>${xml}</Document></kml>`)[0].geometry;
const line = (c) => `<Placemark><LineString><coordinates>${c}</coordinates></LineString></Placemark>`;
const ring = (c) => `<LinearRing><coordinates>${c}</coordinates></LinearRing>`;
const poly = (c, holes = '') => `<Placemark><Polygon><outerBoundaryIs>${ring(c)}</outerBoundaryIs>${holes}</Polygon></Placemark>`;
const view = (items) => ({ session: { name: 'K' }, layers: [{ id: 'l1', name: 'Katman', order: 0 }], palette: [], countries: {}, items: items.map((x, i) => ({ id: `i${i}`, layerId: 'l1', title: 'A', status: 'active', style: {}, ...x })) });
const out = (item) => K.toKML(view([item]));
const lngs = (xml) => [...xml.matchAll(/<coordinates>([^<]*)<\/coordinates>/g)].flatMap((m) => m[1].trim().split(/\s+/).map((p) => Number(p.split(',')[0])));
// iki sekil ayni yerde mi: nokta nokta, boylam 360 kipinde
const samePlace = (a, b) => {
  const flat = (c) => (typeof c[0] === 'number' ? [c] : c.flatMap(flat));
  const [x, y] = [flat(a.coordinates), flat(b.coordinates)];
  assert.equal(x.length, y.length);
  x.forEach((p, i) => { assert.ok(Math.abs((((p[0] - y[i][0]) % 360) + 540) % 360 - 180) < 1e-5, `${p} ${y[i]}`); assert.ok(Math.abs(p[1] - y[i][1]) < 1e-5); });
};

test('H-4: 180 asan KML cizgisi, alani ve deligi kisa yoldan okunur', () => {
  assert.deepEqual(kmlOf(line('178,-18 -172,-14')), { type: 'LineString', coordinates: [[-182, -18], [-172, -14]] });
  assert.deepEqual(kmlOf(line('175,0 -175,1 175,2')).coordinates, [[175, 0], [185, 1], [175, 2]]);
  const g = kmlOf(poly('176,-20 -176,-20 -176,-10 176,-10 176,-20', `<innerBoundaryIs>${ring('-179,-16 -178,-16 -178,-15 -179,-16')}</innerBoundaryIs>`));
  assert.deepEqual(g.coordinates[0], [[176, -20], [184, -20], [184, -10], [176, -10], [176, -20]]);
  assert.deepEqual(g.coordinates[1][0], [181, -16], 'delik dis halkanin cercevesinde');
});

test('H-4: dunyayi dolanan halka, kesik bicim ve siradan sekil oldugu gibi kalir; GeoJSON ayni yoldan gecer', () => {
  const world = [[-180, -90], [180, -90], [180, -60], [0, -70], [-180, -60], [-180, -90]];
  const feat = (geometry) => K.parseGeoJSON({ type: 'Feature', properties: {}, geometry }).layers[0].items[0].geometry;
  assert.deepEqual(feat({ type: 'Polygon', coordinates: [world] }).coordinates, [world]);
  const cut = [[[[170, 60], [180, 60], [180, 70], [170, 60]]], [[[-180, 60], [-170, 60], [-180, 70], [-180, 60]]]];
  assert.deepEqual(feat({ type: 'MultiPolygon', coordinates: cut }).coordinates, cut);
  const polar = [[-170, 80], [-60, 80], [60, 80], [170, 80], [-170, 80]];
  assert.deepEqual(feat({ type: 'Polygon', coordinates: [polar] }).coordinates, [polar], 'kutbu dolanan halka');
  assert.deepEqual(feat({ type: 'LineString', coordinates: [[30, 10], [40, 20]] }).coordinates, [[30, 10], [40, 20]]);
  assert.deepEqual(feat({ type: 'LineString', coordinates: [[178, 0], [-178, 0]] }).coordinates, [[178, 0], [182, 0]]);
  assert.deepEqual(feat({ type: 'MultiPolygon', coordinates: [[[[178, 0], [179, 0], [179, 1], [178, 0]]], [[[-179, 0], [-178, 0], [-178, 1], [-179, 0]]]] }).coordinates[1][0][0], [181, 0], 'iki yandaki adalar yan yana');
});

test('H-8: KML boylamlari -180..180; disa verip geri alma ayni yeri verir', () => {
  const items = [
    { type: 'line', geometry: { type: 'LineString', coordinates: [[178, -18], [188, -14], [200, 0]] } },
    { type: 'arrow', arrowHead: 'end', geometry: { type: 'LineString', coordinates: [[181, 0], [170, 1]] } },
    { type: 'polygon', kind: 'region', geometry: { type: 'Polygon', coordinates: [[[176, -20], [184, -20], [184, -10], [176, -10], [176, -20]]] } },
    { type: 'polygon', kind: 'region', geometry: { type: 'MultiPolygon', coordinates: [[[[176, -20], [184, -20], [184, -10], [176, -20]]], [[[186, 0], [188, 0], [188, 1], [186, 0]]]] } },
    { type: 'marker', icon: { key: 'mm:1899', color: '#0288d1' }, geometry: { type: 'Point', coordinates: [395.897827, 33] } },
    { type: 'circle', radiusKm: 300, geometry: { type: 'Point', coordinates: [183.010254, -15] } },
  ];
  for (const it of items) {
    const xml = out(it);
    assert.ok(lngs(xml).every((x) => Math.abs(x) <= 180), `${it.type}: ${lngs(xml)}`);
    const back = readKml(xml)[0];
    assert.equal(back.type, it.type);
    samePlace(back.geometry, it.geometry);
    const twice = readKml(out(back))[0];
    assert.deepEqual(twice.geometry, back.geometry, 'ikinci tur da ayni');
    const b = tightBox([back.geometry]);
    assert.ok(b[2] - b[0] < 40, 'kesintisiz boylam, dunyayi dolanmaz');
  }
});

test('H-8: uygulamada 180 dereceden uzun duz kenar okuyucuda ters yana gitmez (araya nokta konur)', () => {
  const x = lngs(out({ type: 'line', geometry: { type: 'LineString', coordinates: [[-100, 0], [110, 21]] } }));
  for (let i = 1; i < x.length; i++) assert.ok(Math.abs(x[i] - x[i - 1]) < 180);
  assert.deepEqual([x[0], x[x.length - 1]], [-100, 110]);
  assert.deepEqual(readKml(out({ type: 'line', geometry: { type: 'LineString', coordinates: [[-100, 0], [110, 21]] } }))[0].geometry.coordinates, [[-100, 0], [5, 10.5], [110, 21]]);
});

test('tightShifts: en dar yerlesim; ayni yarida hicbir sey kaymaz', () => {
  assert.deepEqual(tightShifts([[30, 30], [40, 45], null]), { shifts: [0, 0, 0], lo: 30, hi: 45 });
  const t = tightShifts([[-179, -179], [179, 179]]);
  assert.deepEqual([t.hi - t.lo, t.shifts[0] - t.shifts[1]], [2, 360]);
  const u = tightShifts([[35, 35], [395, 395], [-325, -325]]);
  assert.deepEqual([u.lo, u.hi, u.shifts], [35, 35, [0, -360, 360]]);
  assert.equal(tightShifts([null]), null);
  assert.deepEqual(tightBox([{ type: 'Point', coordinates: [179, 5] }, { type: 'Point', coordinates: [-179, -5] }]), [179, -5, 181, 5]);
});

// ---- istemci: yapistirma ve cogaltma
const ops = [];
const toasts = [];
const ui = { toast: (m, k) => toasts.push([m, k]), guard: (p) => p, errorMessage: String, el: () => ({ append() {} }) };
const map = {
  on() { return map; }, off() { return map; }, getContainer: () => ({ addEventListener() {}, classList: { add() {}, remove() {} }, hasAttribute: () => true, focus() {} }),
  getCenter: () => ({ lat: 0, lng: 0 }), pm: null,
};
D.initDraw({ store, ui, map, op: async (kind, body) => { ops.push([kind, body]); return { ids: (body.items || []).map((_, i) => `n${i}`) }; } });
const me = { id: 'p_masa000001', role: 'admin', username: 'masa', displayName: 'Masa', groupIds: [] };
const at = (id, lng, lat = -15) => ({ id, layerId: 'l1', type: 'marker', title: id, titleEn: '', status: 'active', geometry: { type: 'Point', coordinates: [lng, lat] }, icon: { key: 'zm:infantry', color: '#64748b' }, visibility: { mode: 'inherit' } });
function load(items, layer = {}) {
  ops.length = 0; toasts.length = 0;
  store.setState({
    session: { id: 's_test000001', rev: 1, settings: {} }, me, profiles: [me], groups: [], layers: [{ id: 'l1', name: 'K', order: 0, visibility: { mode: 'public' }, ...layer }], items,
    countries: {}, palette: [], factions: [], relations: {}, unitTypes: [], battles: [], bulletins: [], log: [], online: [],
  });
  store.connected = true;
}
const pasted = async (items, target) => {
  load(items);
  D.copyItems(items.map((x) => x.id), { quiet: true });
  await D.pasteClipboard(target);
  return ops[0][1].items.map((x) => x.geometry.coordinates);
};

test('H-3: 179 ile -179 ve 35 ile 395 ikilileri farenin yanina yapisir, araliklari korunur', async () => {
  assert.deepEqual(await pasted([at('a', -179), at('b', 179)], { lat: -17, lng: 180 }), [[-179, -17], [179, -17]]);
  assert.deepEqual(await pasted([at('a', -179), at('b', 179)], { lat: -17, lng: -540 }), [[-179, -17], [179, -17]]);
  assert.deepEqual(await pasted([at('a', 35), at('b', 396)], { lat: 0, lng: 50.5 }), [[50, 0], [51, 0]]);
});

test('H-7: kilitli katmandaki oge cogaltilmaz, bolme ile ayni uyari', async () => {
  load([at('a', 35)], { locked: true });
  assert.match(R.duplicateItem.toString(), /layer\.locked[\s\S]*önce katmanın kilidini açın[\s\S]*return null;[\s\S]*cleanItemCopy/);
});

// ---- sunucu
test('H-8: yeni oge -180..180 dunyasinda dogar; var olanin cercevesi degismez, 540 disina tasinan reddedilmez', () => {
  const admin = makeProfile({ username: 'masa', displayName: 'Masa', role: 'admin', passHash: 'x' });
  const s = newSessionData({ name: 'K', admin });
  const act = (kind, p) => applyOp(s, admin, { kind, ...p }).data;
  const layerId = act('layer:create', { layer: { name: 'A' } }).layer.id;
  const mk = (item) => act('item:create', { item: { layerId, ...item } }).item;
  assert.deepEqual(mk({ type: 'marker', geometry: { type: 'Point', coordinates: [395.897827, 33] } }).geometry.coordinates, [35.897827, 33]);
  const far = mk({ type: 'line', geometry: { type: 'LineString', coordinates: [[598, 0], [610, 5]] } });
  assert.deepEqual(far.geometry.coordinates, [[-122, 0], [-110, 5]]);
  assert.deepEqual(mk({ type: 'line', geometry: { type: 'LineString', coordinates: [[170, 0], [188, 5]] } }).geometry.coordinates, [[170, 0], [188, 5]]);
  const id = far.id;
  assert.deepEqual(act('item:update', { id, patch: { geometry: { type: 'LineString', coordinates: [[200, 0], [210, 5]] } } }).item.geometry.coordinates[0], [200, 0]);
  assert.deepEqual(act('item:update', { id, patch: { geometry: { type: 'LineString', coordinates: [[560, 0], [570, 5]] } } }).item.geometry.coordinates[0], [-160, 0]);
  assert.throws(() => mk({ type: 'marker', geometry: { type: 'Point', coordinates: [1e9, 3] } }), /koordinat/);
  assert.throws(() => mk({ type: 'marker', geometry: { type: 'Point', coordinates: 'x' } }), /koordinat/);
});
