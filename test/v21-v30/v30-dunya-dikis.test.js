// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v30 (kol A): 180. meridyen dikisi, saf modul
// public/js/world-seam.js. Sarma, gorunum kaydirmasi, 180'de kesilmis halkalarin dikissiz birlestirilmesi (gercek Natural
// Earth ve il dosyalariyla: Rusya, Cukotka ili, Fiji, Antarktika), onbellek, kopya kurali.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as turf from '@turf/turf';
import {
  wrapLng, viewShift, lngRangeOf, shiftCoords, seamPieces, stitchPolygons, pieceShiftCode, shiftsOfCode, pieceShifts, viewFrameOf,
  nextShiftCode, codeVisible,
} from '../../public/js/world-seam.js';

const DATA = new URL('../../public/data/', import.meta.url);
const load = (rel) => JSON.parse(fs.readFileSync(new URL(rel, DATA), 'utf8'));
const feat = (gj, id) => gj.features.find((f) => f.id === id);
const B50 = load('countries-50m.geojson');
const BIL = load('countries-il.geojson');
const RUS1 = load('admin1/RUS.json');
const CHUKOTKA = 'RUS-2321';
const sq = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];

// 180 boylaminda (ya da 180 + 360k) dikey kenarlarin toplam uzunlugu (derece): birlesik cizimde ic cizgi
function seamEdgeLength(pieces) {
  let len = 0;
  for (const p of pieces) {
    for (const r of p.rings) {
      for (let i = 0; i + 1 < r.length; i++) {
        const a = r[i]; const b = r[i + 1];
        if (a[0] === b[0] && Math.abs(((a[0] - 180) % 360 + 360) % 360) < 1e-9 && Math.abs(a[0]) < 360) len += Math.abs(a[1] - b[1]);
      }
    }
  }
  return len;
}
const planarArea = (rings) => rings.reduce((s, r, i) => {
  let a = 0;
  for (let k = 0; k + 1 < r.length; k++) a += r[k][0] * r[k + 1][1] - r[k + 1][0] * r[k][1];
  return s + (i === 0 ? Math.abs(a / 2) : -Math.abs(a / 2));
}, 0);
const pieceAt = (pieces, x, y) => pieces.find((p) => turf.booleanPointInPolygon([x, y], turf.polygon(p.rings)));

test('wrapLng: -180..180 araligi (eski countries-capitals tanimi); viewShift: merkeze en yakin kopya, -0 yok', () => {
  assert.equal(wrapLng(185), -175);
  assert.equal(wrapLng(-190), 170);
  assert.equal(wrapLng(180), -180);
  assert.equal(wrapLng(-180), -180);
  assert.equal(wrapLng(12.5), 12.5);
  assert.equal(wrapLng(540), -180);
  assert.equal(viewShift(178, -175), 360);
  assert.equal(viewShift(-178, 105), -360);
  assert.equal(viewShift(178, 105), 0);
  assert.equal(viewShift(30, 105), 0);
  assert.equal(viewShift(-80, 105), -360);
  assert.ok(Object.is(viewShift(1, 0.5), 0), '-0 degil');
  assert.deepEqual(lngRangeOf([[[1, 2], [5, 3]], [[-4, 0]]]), [-4, 5]);
  assert.deepEqual(shiftCoords([[1, 2], [3, 4, 9]], 360), [[361, 2], [363, 4, 9]]);
});

test('ortak kaynak: baskent ve il aktarma wrapLng\'i world-seam.js\'ten alir; etiket kaydirmasi viewShift', () => {
  const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  for (const f of ['public/js/countries-capitals.js', 'public/js/province-transfer-ui.js']) {
    const src = read(f);
    assert.match(src, /import \{[^}]*\bwrapLng\b[^}]*\} from '\.\/world-seam\.js';/, f);
    assert.equal(/function wrapLng\(/.test(src), false, `${f}: kendi wrapLng tanimi yok`);
  }
  const labels = read('public/js/countries-labels.js');
  assert.match(labels, /import \{[^}]*\bviewShift\b[^}]*\} from '\.\/world-seam\.js';/);
  assert.match(labels, /viewShift\(centerLng, info\.lng\)/);
});

test('yapay kare: 180\'de kesilmis iki yari tek parca olur; ic kenar kalmaz, alan korunur, delik korunur', () => {
  const east = { type: 'Polygon', coordinates: [sq(170, 60, 180, 70)[0], [[172, 62], [172, 64], [174, 64], [174, 62], [172, 62]]] };
  const geom = { type: 'MultiPolygon', coordinates: [east.coordinates, sq(-180, 60, -170, 70)] };
  const pieces = seamPieces(geom, { turf });
  assert.equal(pieces.length, 1);
  const p = pieces[0];
  assert.equal(p.minX, 170);
  assert.equal(p.maxX, 190);
  assert.equal(p.center, 180);
  assert.equal(p.rings.length, 2, 'delik korunur');
  assert.equal(seamEdgeLength(pieces), 0);
  assert.ok(Math.abs(planarArea(p.rings) - (200 - 4)) < 1e-9);
  // onbellek: ayni nesne ayni sonuc; yeni geometri nesnesi yeniden hesaplanir
  assert.equal(seamPieces(geom, { turf }), pieces);
  const copy = JSON.parse(JSON.stringify(geom));
  assert.notEqual(seamPieces(copy, { turf }), pieces);
  // dikise degmeyen geometri aynen (tek parca, ayni halka nesnesi)
  const plain = { type: 'Polygon', coordinates: sq(10, 10, 20, 20) };
  const pp = seamPieces(plain, { turf });
  assert.equal(pp.length, 1);
  assert.equal(pp[0].rings, plain.coordinates);
});

test('yapay: iki yanin dikis noktalari farkli (Fiji gibi), kismi ortusme; kalan kisa kenar, zincir kapanir', () => {
  const geom = { type: 'MultiPolygon', coordinates: [
    [[[175, 0], [180, 0], [180, 5.0002], [175, 5], [175, 0]]],
    [[[-180, -0.0001], [-176, 0], [-176, 5], [-180, 5], [-180, -0.0001]]],
  ] };
  const pieces = seamPieces(geom, { turf });
  assert.equal(pieces.length, 1);
  assert.ok(seamEdgeLength(pieces) < 0.001, `kalan ${seamEdgeLength(pieces)}`);
});

test('yapay: ayni yandan ortusen dikis kenarlari dogrusal birlestirmede reddedilir, turf union yedegi calisir', () => {
  const polys = [sq(170, 0, 180, 10), sq(175, 5, 180, 15), sq(180, 0, 185, 10)];
  assert.equal(stitchPolygons(polys), null);
  const geom = { type: 'MultiPolygon', coordinates: [sq(170, 0, 180, 10), sq(175, 5, 180, 15), sq(-180, 0, -175, 10)] };
  const pieces = seamPieces(geom, { turf });
  assert.equal(pieces.length, 1, 'union tek parca');
  assert.ok(pieces[0].maxX > 184.9);
  // birlestirilecek bir sey yok: 'none'
  assert.equal(stitchPolygons([sq(170, 0, 180, 10)]), 'none');
});

for (const [name, gj, code] of [['50m', B50, 'RUS'], ['il tabani', BIL, 'RUS'], ['Cukotka ili', RUS1, CHUKOTKA]]) {
  test(`gercek veri (${name}) ${code}: Cukotka anakarayla tek parca, 180 boyunca ic cizgi yok, alan ayni`, () => {
    const g = feat(gj, code).geometry;
    const pieces = seamPieces(g, { turf });
    const chuk = pieceAt(pieces, 185, 66); // Cukotka (-175) +360
    assert.ok(chuk, 'Cukotka 185 boylaminda');
    assert.ok(chuk.minX < 170 && chuk.maxX > 190, `ayni parca ${chuk.minX}..${chuk.maxX}`);
    assert.ok(pointInPieces(pieces, 177, 66), 'ayni parca 177 de');
    assert.ok(seamEdgeLength(pieces) < 0.003, `ic kenar ${seamEdgeLength(pieces)}`);
    const area0 = turf.area(g);
    const area1 = pieces.reduce((s, p) => s + turf.area(turf.polygon(p.rings.map((r) => r.map((c) => [wrapLng(c[0]) === c[0] ? c[0] : c[0], c[1]])))), 0);
    assert.ok(Math.abs(area1 - area0) / area0 < 0.001, `alan ${area0} -> ${area1}`);
  });
}

function pointInPieces(pieces, x, y) {
  return !!pieceAt(pieces, x, y);
}

test('gercek veri: Fiji (50m ve il) dikissiz; Antarktika uc kopyanin birlesimi tek genis parca', () => {
  // il dosyasi 3 ondalikli: iki yanin kesim noktalari 0,01 dereceye kadar farkli, kalan kisa kenarlar (toplam < 0,1 derece,
  // zoom 6'da 1 pikselin altinda parcalar)
  for (const [gj, max] of [[B50, 0.01], [BIL, 0.1]]) {
    const pieces = seamPieces(feat(gj, 'FJI').geometry, { turf });
    assert.ok(seamEdgeLength(pieces) < max, `Fiji ic kenar ${seamEdgeLength(pieces)}`);
    const across = pieces.filter((p) => p.minX < 180 && p.maxX > 180);
    assert.ok(across.length >= 1, 'en az bir ada 180 uzerinden tek parca');
    const ata = seamPieces(feat(gj, 'ATA').geometry, { turf });
    const wide = ata.filter((p) => p.wide);
    assert.equal(wide.length, 1);
    assert.equal(wide[0].minX, -540);
    assert.equal(wide[0].maxX, 540);
    assert.equal(wide[0].center, 0);
    assert.equal(seamEdgeLength(wide), 0, 'kopyalar arasinda dikis yok');
  }
});

test('gercek veri: ABD ve Kiribati 180\'e degmez; parcalari aynen (kaydirma parca basina)', () => {
  for (const code of ['USA', 'KIR']) {
    const g = feat(B50, code).geometry;
    const pieces = seamPieces(g, { turf });
    assert.equal(pieces.length, g.coordinates.length);
    for (const p of pieces) assert.ok(p.minX >= -180 && p.maxX <= 180);
  }
});

test('kopya kurali: birincil merkeze en yakin; ek kopya yalniz gorunen alana giriyorsa; genis parca tek', () => {
  const rus = seamPieces(feat(B50, 'RUS').geometry, { turf }).find((p) => p.maxX > 190);
  // merkez 178, zoom 5 kadar dar gorunum
  assert.deepEqual(pieceShifts(rus, { center: 178, west: 150, east: 206 }), [0]);
  assert.deepEqual(pieceShifts(rus, { center: -178, west: -206, east: -150 }), [-360]);
  // Avrupa: tek kopya
  assert.deepEqual(pieceShifts(rus, { center: 30, west: -40, east: 100 }), [0]);
  // genis gorunum (zoom 3, merkez -80): Avrupa'daki kismi da gorunur, ek kopya
  assert.deepEqual(pieceShifts(rus, { center: -80, west: -206, east: 46 }), [-360, 0]);
  // cerceve sinirsizsa yalniz birincil
  assert.deepEqual(pieceShifts(rus, { center: -80, west: NaN, east: NaN }), [-360]);
  const ata = seamPieces(feat(B50, 'ATA').geometry, { turf }).find((p) => p.wide);
  assert.deepEqual(pieceShifts(ata, { center: 178, west: -300, east: 600 }), [0]);
  assert.deepEqual(pieceShifts(ata, { center: 400, west: 100, east: 700 }), [360]);
  assert.deepEqual(shiftsOfCode(pieceShiftCode(rus, { center: 178, west: 0, east: 400 })), [0, 360]);
  assert.deepEqual(shiftsOfCode(pieceShiftCode(rus, { center: -500, west: -900, east: -100 })), [-720, -1080, -360]);
  assert.equal(typeof pieceShiftCode(rus, { center: 178, west: 0, east: 400 }), 'number');
  assert.ok(shiftsOfCode(pieceShiftCode(rus, { center: 178, west: -400, east: 760 })).length <= 3);
});

test('nextShiftCode: gorunmeyen parca kopya degistirmez (Avrupada gezinirken obur uctaki ada yerinde kalir)', () => {
  const island = { minX: -160.5, maxX: -159.5, center: -160, wide: false, rings: [] };
  const a = { center: 10, west: -60, east: 80 };
  const b = { center: 25, west: -45, east: 95 };
  const ca = pieceShiftCode(island, a);
  assert.deepEqual(shiftsOfCode(ca), [0]);
  assert.deepEqual(shiftsOfCode(pieceShiftCode(island, b)), [360], 'formul 25 merkezde obur kopyayi secer');
  assert.equal(nextShiftCode(island, b, ca), ca, 'ikisi de gorunmuyor: eski kod');
  assert.equal(codeVisible(island, ca, b), false);
  // gorunur hale gelince degisir
  const c = { center: 178, west: 120, east: 240 };
  assert.deepEqual(shiftsOfCode(nextShiftCode(island, c, ca)), [360]);
  assert.equal(nextShiftCode(island, c, undefined), pieceShiftCode(island, c));
  // cerceve sinirsizsa formul aynen
  assert.equal(nextShiftCode(island, { center: 25, west: NaN, east: NaN }, ca), pieceShiftCode(island, { center: 25, west: NaN, east: NaN }));
});

test('viewFrameOf: merkez ve dolgulu sinir; getBounds yoksa yalniz merkez', () => {
  const map = { getCenter: () => ({ lat: 0, lng: 178 }), getBounds: () => ({ getWest: () => 150, getEast: () => 206 }) };
  assert.deepEqual(viewFrameOf(map), { center: 178, west: 122, east: 234 });
  assert.deepEqual(viewFrameOf(map, 0), { center: 178, west: 150, east: 206 });
  assert.deepEqual(viewFrameOf(map, 0.5, 10), { center: 178, west: 140, east: 216 }, 'dolgu payi derece siniri');
  const f = viewFrameOf({ getCenter: () => ({ lng: 5 }) });
  assert.equal(f.center, 5);
  assert.ok(Number.isNaN(f.west));
});

test('hiz: tum il tabani bir kez parcalanir (onbellek), 1 sn altinda', () => {
  const gj = load('countries-il.geojson');
  const t0 = performance.now();
  for (const f of gj.features) seamPieces(f.geometry, { turf });
  const ms = performance.now() - t0;
  assert.ok(ms < 1000, `${ms} ms`);
  const t1 = performance.now();
  for (const f of gj.features) seamPieces(f.geometry, { turf });
  assert.ok(performance.now() - t1 < 20, 'ikinci tur onbellekten');
});
