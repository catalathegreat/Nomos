// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. v19 il / vilayet veri hatti
// (tools/admin1_data.mjs) kucuk sabit orneklerle: kararli kimlik, topolojiyi koruyan inceltme (komsu illerin ortak
// siniri iki ilde birebir ayni), kucuk il cokmez, yalniz gereken ozellikler, hassasiyet, ham dosya yoksa iki dilli
// hata, tekrar uretilebilirlik. Ayrica depodaki uretilmis veri: Turkiye 81 il, dizin dosyalarla tutarli, ilk
// yuklemede hicbir il dosyasi istenmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  assignIds, simplifyTopology, simplifyLine, buildAdmin1, main, provinceProperties, PROVINCE_ID_RE, roundRing,
} from '../../tools/veri/admin1_data.mjs';
import { PROVINCE_CODE_RE, isProvinceCode } from '../../shared/admin1.js';

const ROOT = new URL('../../', import.meta.url);
const rel = (p) => new URL(p, ROOT);

// Iki komsu kare: ortak kenar (x=1) pürüzlü, 40 noktali. Bagimsiz inceltme bu kenari iki ilde farkli keserdi.
function jagged(n = 40) {
  const pts = [];
  // yumusak bir kivrim + kucuk gurultu: ince tolerans gurultuyu atar, kivrimi tutar
  for (let i = 0; i <= n; i++) pts.push([1 + 0.1 * Math.sin((Math.PI * i) / n) + (i % 2 ? 0.001 : -0.001), i / n]);
  return pts; // (1,0) civarindan (1,1) civarina
}
function twoSquares() {
  const edge = jagged();
  edge[0] = [1, 0]; edge[edge.length - 1] = [1, 1];
  const left = [[0, 0], [1, 0], ...edge.slice(1, -1), [1, 1], [0, 1], [0, 0]];
  const right = [[1, 0], [2, 0], [2, 1], [1, 1], ...edge.slice(1, -1).reverse(), [1, 0]];
  return [{ type: 'Polygon', coordinates: [left] }, { type: 'Polygon', coordinates: [right] }];
}
const segs = (g) => {
  const out = new Map();
  const ps = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  for (const p of ps) for (const r of p) for (let i = 1; i < r.length; i++) {
    const a = r[i - 1].join(','); const b = r[i].join(',');
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    out.set(k, (out.get(k) || 0) + 1);
  }
  return out;
};

const fx = (adm0, adm1, props, geometry) => ({ type: 'Feature', properties: { adm0_a3: adm0, adm1_code: adm1, ...props }, geometry });

test('kimlik: kararli, en fazla 8 karakter, 5 basamak Z ile, garip kod X ile, cakisma yok', () => {
  const rows = [
    { adm0: 'TUR', adm1: 'TUR-4839' }, { adm0: 'CZE', adm1: 'CZE-10368' }, { adm0: 'PSX', adm1: 'WEB+00?' },
    { adm0: 'PSX', adm1: 'GAZ+00?' }, { adm0: 'ATA', adm1: 'ATA+99?' }, { adm0: 'ATA', adm1: 'ATA+00?' }, { adm0: 'URY', adm1: 'URY-8' },
  ];
  const ids = assignIds(rows);
  assert.equal(ids.get(0), 'TUR-4839');
  assert.equal(ids.get(1), 'CZE-Z800'); // 10368 = 0x800 (36 tabaninda)
  assert.equal(ids.get(3), 'PSX-X0'); // GAZ < WEB (sirali)
  assert.equal(ids.get(2), 'PSX-X1');
  assert.equal(ids.get(5), 'ATA-X0');
  assert.equal(ids.get(4), 'ATA-X1');
  assert.equal(ids.get(6), 'URY-8');
  for (const id of ids.values()) {
    assert.ok(id.length <= 8 && PROVINCE_ID_RE.test(id) && PROVINCE_CODE_RE.test(id) && isProvinceCode(id), id);
    assert.ok(/^[A-Z0-9-]{2,8}$/.test(id), 'sunucunun ulke kodu kuralina uyar');
  }
  assert.deepEqual([...assignIds(rows.slice().reverse()).values()].sort(), [...ids.values()].sort(), 'sira degisse de ayni kume');
  assert.equal(isProvinceCode('TUR'), false, 'ulke kodu il degildir');
});

test('topoloji: komsu iki ilin ortak siniri iki ilde birebir ayni inceltilir (aralik / ust uste binme yok)', () => {
  const geoms = twoSquares();
  // iki ilin toleransi farkli (buyuk il kaba, kucuk il ince): ortak yay ikisinin en incesiyle bir kez inceltilir
  const tolOf = (f) => (f === 0 ? 0.03 : 0.005);
  const res = simplifyTopology(geoms, tolOf);
  const fc = res.map((byP) => ({ type: 'Polygon', coordinates: [[...byP.get(0).get(0), byP.get(0).get(0)[0]]] }));
  const a = segs(fc[0]); const b = segs(fc[1]);
  const shared = [...a.keys()].filter((k) => b.has(k));
  // ortak kenar (x~1) parcalarinin hepsi iki ilde de var
  const onEdge = (m) => [...m.keys()].filter((k) => k.split('|').every((p) => Number(p.split(',')[0]) > 0.99 && Number(p.split(',')[0]) < 1.2));
  assert.ok(onEdge(a).length >= 1);
  assert.deepEqual(onEdge(a).sort(), onEdge(b).sort());
  assert.ok(shared.length >= onEdge(a).length);
  // inceltme gercekten nokta atti (41 kenar noktasi -> az) ama kivrimi tuttu
  assert.ok(onEdge(a).length >= 3 && onEdge(a).length < 20, `kenar parcasi: ${onEdge(a).length}`);
  // karsilastirma: iki ili ayri ayri DP ile inceltmek ortak kenari farkli keser (bu testin yakaladigi hata)
  const naive = geoms.map((g, f) => simplifyLine(g.coordinates[0], tolOf(f)));
  const na = segs({ type: 'Polygon', coordinates: [naive[0]] }); const nb = segs({ type: 'Polygon', coordinates: [naive[1]] });
  assert.notDeepEqual(onEdge(na).sort(), onEdge(nb).sort(), 'ornek gercekten bagimsiz inceltmeyi ayirt ediyor');
});

test('topoloji: kavsaksiz halka (ada ve onu delik olarak tasiyan il) iki yerde ayni inceltilir', () => {
  const island = [];
  for (let i = 0; i < 60; i++) { const t = (i / 60) * Math.PI * 2; island.push([5 + Math.cos(t) * (0.5 + 0.01 * (i % 3)), 5 + Math.sin(t) * 0.5]); }
  island.push(island[0]);
  const outer = [[3, 3], [7, 3], [7, 7], [3, 7], [3, 3]];
  const holeRev = island.slice().reverse();
  const geoms = [{ type: 'Polygon', coordinates: [outer, holeRev] }, { type: 'Polygon', coordinates: [island] }];
  const res = simplifyTopology(geoms, () => 0.05);
  const hole = res[0].get(0).get(1);
  const isl = res[1].get(0).get(0);
  const key = (r) => r.map((c) => c.join(',')).sort().join(';');
  assert.equal(key(hole), key(isl));
  assert.ok(isl.length >= 3 && isl.length < 40);
  // tamsayi koselerde esit uzakliklar: ileri ve geri yonde ayri inceltilen halka farkli noktalari tutardi (yon kanonik)
  const tie = [[7, 5], [7, 7], [4, 8], [2, 6], [3, 4], [4, 2], [6, 3], [7, 5]];
  const big = [[-10, -10], [20, -10], [20, 20], [-10, 20], [-10, -10]];
  const r2 = simplifyTopology([{ type: 'Polygon', coordinates: [big, tie.slice().reverse()] }, { type: 'Polygon', coordinates: [tie] }], () => 0.5);
  assert.equal(key(r2[0].get(0).get(1)), key(r2[1].get(0).get(0)));
});

test('buildAdmin1: ulke basina dosya, yalniz gereken ozellikler, hassasiyet, kucuk il cokmez', () => {
  const [l, r] = twoSquares();
  const tiny = { type: 'Polygon', coordinates: [[[10, 10], [10.003, 10], [10.003, 10.002], [10.0015, 10.0031], [10, 10.002], [10, 10]]] };
  const gj = {
    type: 'FeatureCollection',
    features: [
      fx('TUR', 'TUR-1', { name: 'Sirnak', name_tr: 'Şırnak', name_en: 'Şırnak', type: 'Il', type_en: 'Province', wikipedia: 'x', name_ja: 'y' }, l),
      fx('TUR', 'TUR-2', { name: 'Ankara', name_tr: 'Ankara', name_en: 'Ankara', type: 'Il', type_en: 'Province' }, r),
      fx('MLT', 'MLT-5', { name: 'Mdina', name_tr: null, name_en: 'Mdina', type: 'Local council', type_en: 'Local council' }, tiny),
      fx('-99', 'X', { name: 'Yok' }, l),
      { type: 'Feature', properties: { adm0_a3: 'TUR', adm1_code: 'TUR-3' }, geometry: null },
    ],
  };
  const { files, stats } = buildAdmin1(gj, { tolerance: 0.02, precision: 3 });
  assert.deepEqual([...files.keys()], ['MLT', 'TUR']);
  const tur = files.get('TUR');
  assert.equal(tur.features.length, 2);
  assert.deepEqual(tur.features.map((f) => f.id), ['TUR-1', 'TUR-2']);
  assert.deepEqual(tur.features[0].properties, { name: 'Sirnak', nameTr: 'Şırnak', nameEn: 'Şırnak', type: 'İl', typeEn: 'Province' });
  const mlt = files.get('MLT').features[0];
  assert.equal(mlt.properties.nameTr, 'Mdina', 'Turkce ad yoksa Ingilizce');
  assert.ok(mlt.geometry, 'kucuk il yok olmaz');
  assert.ok(mlt.geometry.coordinates[0].length >= 4);
  for (const fc of files.values()) for (const f of fc.features) {
    const ps = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const p of ps) for (const ring of p) {
      assert.deepEqual(ring[0], ring[ring.length - 1], 'halka kapali');
      for (const c of ring) for (const v of c) assert.ok(Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6 || f.id.startsWith('MLT'), `hassasiyet ${v}`);
    }
  }
  assert.equal(stats.features, 3);
  assert.equal(stats.fallback, 0, 'kucuk ilin tolerans tavani onu inceltmede korur (ham sekil yedegine dusmez)');
  // ayni girdi ayni cikti
  assert.equal(JSON.stringify([...buildAdmin1(gj, { tolerance: 0.02, precision: 3 }).files]), JSON.stringify([...files]));
});

test('roundRing ve provinceProperties: ardisik tekrar atilir; Turkiye ili Il -> İl', () => {
  assert.deepEqual(roundRing([[1.00011, 2], [1.00012, 2], [1.5, 2.5]], 3), [[1, 2], [1.5, 2.5]]);
  assert.equal(provinceProperties({ adm0_a3: 'TUR', type: 'Il', type_en: 'Province', name: 'Van' }).type, 'İl');
  assert.equal(provinceProperties({ adm0_a3: 'USA', type: 'State', type_en: 'State', name: 'Ohio' }).type, 'Eyalet');
  assert.equal(provinceProperties({ adm0_a3: 'XXX', type_en: 'Strange unit', name: 'Q' }).type, 'Strange unit');
});

test('komut satiri: ham dosya yoksa iki dilli hata; varsa dosyalar ve dizin yazilir, eski ulke dosyasi silinir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v19-veri-'));
  try {
    assert.throws(() => main(['--raw', path.join(dir, 'yok.geojson'), '--out', path.join(dir, 'out')], { log: () => {} }), (e) => {
      assert.equal(e.code, 'ZM_NO_RAW');
      assert.match(e.message, /Ham il verisi bulunamadı/);
      assert.match(e.message, /Raw province data not found/);
      return true;
    });
    const [l, r] = twoSquares();
    const raw = path.join(dir, 'ham.geojson');
    fs.writeFileSync(raw, JSON.stringify({ type: 'FeatureCollection', features: [fx('TUR', 'TUR-1', { name: 'A' }, l), fx('SYR', 'SYR-1', { name: 'B' }, r)] }));
    const out = path.join(dir, 'out');
    fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, 'ZZZ.json'), '{}');
    // SPEC-v29 2.1: ayni komut ulke birlesimini (countries-il) ve taban sahiplik dosyasini (owners.json) da yazar; ulke
    // listesi --out klasorunun yanindaki countries-50m.geojson'dan okunur. Sozlesme degistigi icin ornege 50m listesi
    // eklendi ve beklenen dosya listesine owners.json girdi.
    const ulke = (code, g) => ({ type: 'Feature', id: code, properties: { code, name: code }, geometry: g });
    fs.writeFileSync(path.join(dir, 'countries-50m.geojson'), JSON.stringify({ type: 'FeatureCollection', features: [ulke('TUR', l), ulke('SYR', r)] }));
    const res = main(['--raw', raw, '--out', out], { log: () => {} });
    assert.deepEqual(fs.readdirSync(out).sort(), ['SYR.json', 'TUR.json', 'index.json', 'owners.json']);
    assert.ok(fs.existsSync(path.join(dir, 'countries-il.geojson')));
    const idx = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
    assert.equal(idx.countries.TUR.n, 1);
    assert.equal(idx.countries.TUR.bytes, fs.statSync(path.join(out, 'TUR.json')).size);
    assert.match(idx.license, /public domain/);
    assert.equal(res.total, fs.statSync(path.join(out, 'TUR.json')).size + fs.statSync(path.join(out, 'SYR.json')).size);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('depodaki uretilmis veri: Turkiye 81 il, dizin tutarli, dosyalar kucuk, ilk yuklemede istenmez', () => {
  const dir = rel('public/data/admin1/');
  const idx = JSON.parse(fs.readFileSync(new URL('index.json', dir), 'utf8'));
  const files = fs.readdirSync(dir).filter((f) => /^[A-Z]{3}\.json$/.test(f));
  assert.equal(files.length, Object.keys(idx.countries).length);
  const tur = JSON.parse(fs.readFileSync(new URL('TUR.json', dir), 'utf8'));
  assert.equal(tur.features.length, 81);
  assert.equal(idx.countries.TUR.n, 81);
  const names = new Set(tur.features.map((f) => f.properties.nameTr));
  for (const n of ['İstanbul', 'Ankara', 'İzmir', 'Şırnak', 'Hakkâri', 'Kırklareli']) assert.ok(names.has(n), n);
  for (const f of tur.features) {
    assert.ok(isProvinceCode(f.id), f.id);
    assert.deepEqual(Object.keys(f.properties).sort(), ['name', 'nameEn', 'nameTr', 'type', 'typeEn']);
  }
  let total = 0;
  for (const f of files) {
    const size = fs.statSync(new URL(f, dir)).size;
    total += size;
    assert.equal(idx.countries[f.slice(0, 3)].bytes, size, f);
    assert.ok(size < 1_000_000, `${f} ${size} B`);
  }
  assert.ok(total < 9_000_000, `toplam ${total} B`);
  // tembel yukleme: il dosyasi adresi yalniz il katmani modulunde; acilis sayfasi ve diger moduller istemez
  const html = fs.readFileSync(rel('public/index.html'), 'utf8');
  assert.ok(!html.includes('admin1'));
  const jsDir = rel('public/js/');
  const users = [];
  const walk = (u) => {
    for (const e of fs.readdirSync(u, { withFileTypes: true })) {
      if (e.isDirectory()) walk(new URL(`${e.name}/`, u));
      else if (e.name.endsWith('.js') && fs.readFileSync(new URL(e.name, u), 'utf8').includes('/data/admin1/')) users.push(e.name);
    }
  };
  walk(jsDir);
  assert.deepEqual(users, ['admin1.js']);
});
