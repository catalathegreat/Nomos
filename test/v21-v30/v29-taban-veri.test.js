// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v29 2.1 taban verisi:
// public/data/countries-il.geojson (ulke = illerinin birlesimi) ve public/data/admin1/owners.json (taban sahiplik
// istisnalari). Uretim belirlenimci, ulke listesi ve ozellikleri 50m ile ayni, her ulkenin alani illerinin alanina
// esit, dis kenar koseleri il koseleri, istisnalar SPEC tablosuyla birebir, il dosyalari v28 ile bayt bayt ayni.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as turf from '@turf/turf';
import {
  BASE_OWNER_UNITS, BASE_OWNER_PROVINCES, baseOwners, buildCountriesIl, countriesIlText, loadAdmin1Dir, ownerOfBase,
} from '../../tools/veri/countries_il.mjs';
import { main } from '../../tools/veri/admin1_data.mjs';

const ROOT = new URL('../../', import.meta.url);
const rel = (p) => new URL(p, ROOT);
const readJson = (p) => JSON.parse(fs.readFileSync(rel(p), 'utf8'));
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const polys = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);
const km2 = (g) => turf.area(g) / 1e6;

const FILES = loadAdmin1Dir(rel('public/data/admin1/'));
const C50 = readJson('public/data/countries-50m.geojson');
const IL_PATH = 'public/data/countries-il.geojson';
const OWNERS_PATH = 'public/data/admin1/owners.json';

// SPEC-v29 2.1 tablosu (yalniz bunlar): yetimler ev sahibine, PGA hicbirine. Il duzeyinde istisna yok: Kudus ili
// (ISR-3058) il verisinin kararini alir ve tamamiyla ISR'de kalir (duzeltme 3).
const SPEC_UNITS = { KAB: 'KAZ', ESB: 'CYP', WSB: 'CYP', USG: 'CUB', GIB: 'GBR', UMI: 'USA', CLP: 'FRA', CSI: 'AUS', PGA: null };

test('v29 taban: il dosyalari v28 ile bayt bayt ayni (il kodu, adi ve cizimi degismez)', () => {
  // master b279950 (v28) public/data/admin1/<A3>.json ve index.json toplu ozeti. owners.json bu ozete girmez.
  const dir = rel('public/data/admin1/');
  const h = crypto.createHash('sha256');
  for (const f of fs.readdirSync(dir).filter((x) => /^([A-Z]{3}|index)\.json$/.test(x)).sort()) {
    h.update(`${f}\n`); h.update(fs.readFileSync(new URL(f, dir))); h.update('\n');
  }
  assert.equal(h.digest('hex'), 'd79b35586aa35932f998cc85303b76974d47a6760a3217c076ce347576fe74ec');
});

test('v29 taban: owners.json SPEC tablosuyla birebir; baska istisna yok', () => {
  assert.deepEqual(BASE_OWNER_UNITS, SPEC_UNITS);
  assert.deepEqual(BASE_OWNER_PROVINCES, {});
  const ow = readJson(OWNERS_PATH);
  assert.deepEqual(ow.units, SPEC_UNITS);
  // il duzeyinde tam liste: yalniz yetim birimlerin illeri (16 kayit); baska il yok
  const want = {};
  for (const [unit, host] of Object.entries(SPEC_UNITS)) for (const f of FILES.get(unit).features) want[f.id] = host;
  assert.deepEqual(ow.provinces, want);
  assert.equal(Object.keys(ow.provinces).length, 16, 'istisna sayisi: yalniz yetimler');
  assert.equal('ISR-3058' in ow.provinces, false, 'Kudus ili istisna degil');
  assert.deepEqual(Object.keys(ow.provinces), Object.keys(ow.provinces).slice().sort(), 'anahtarlar sirali (belirlenimci)');
  assert.equal(ow.provinces['UMI-5171'], 'USA');
  assert.equal(ow.provinces['PGA-X0'], null);
  // ureteçle ayni icerik
  const codes = C50.features.map((f) => f.id);
  assert.deepEqual(baseOwners(FILES, codes), ow);
  // okuma kurali: istisna varsa o, yoksa kod oneki
  assert.equal(ownerOfBase('TUR-2289', ow), 'TUR');
  assert.equal(ownerOfBase('ISR-3058', ow), 'ISR');
  assert.equal(ownerOfBase('ISR-3056', ow), 'ISR');
  assert.equal(ownerOfBase('KAB-X0', ow), 'KAZ');
  assert.equal(ownerOfBase('PGA-X0', ow), null);
  // owners.json il dosyasi kalibina uymaz (dizin testi ve eski dosya temizligi onu ulke saymaz)
  assert.ok(!/^[A-Z]{3}\.json$/.test(path.basename(OWNERS_PATH)));
});

test('v29 taban: countries-il ulke listesi, sirasi ve ozellikleri countries-50m ile ayni', () => {
  const il = readJson(IL_PATH);
  assert.equal(il.type, 'FeatureCollection');
  assert.equal(il.features.length, 242);
  assert.deepEqual(il.features.map((f) => f.id), C50.features.map((f) => f.id));
  il.features.forEach((f, i) => {
    assert.equal(f.type, 'Feature');
    assert.deepEqual(f.properties, C50.features[i].properties, f.id);
    assert.deepEqual(Object.keys(f), ['type', 'id', 'properties', 'geometry'], f.id);
    assert.ok(['Polygon', 'MultiPolygon'].includes(f.geometry.type), f.id);
  });
});

// Ulkenin taban illeri (owners.json kuraliyla)
function ownedProvinces(owners) {
  const by = new Map();
  for (const fc of FILES.values()) {
    for (const p of fc.features) {
      const o = ownerOfBase(p.id, owners);
      if (!o) continue;
      if (!by.has(o)) by.set(o, []);
      by.get(o).push(p);
    }
  }
  return by;
}

// Bir nokta bir il kenarinin ustunde mi (1e-9 derece): kendini kesen il halkasinin kesisim noktasi
function onAnyEdge(q, ps) {
  for (const p of ps) for (const poly of polys(p.geometry)) for (const r of poly) for (let i = 1; i < r.length; i++) {
    const a = r[i - 1]; const b = r[i];
    const dx = b[0] - a[0]; const dy = b[1] - a[1]; const l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l)) : 0;
    if (Math.hypot(a[0] + t * dx - q[0], a[1] + t * dy - q[1]) < 1e-9) return true;
  }
  return false;
}

test('v29 taban: her kose bir il kosesi ya da il kenarinin ustunde (ek yuvarlama ya da inceltme yok)', () => {
  const il = readJson(IL_PATH);
  const by = ownedProvinces(readJson(OWNERS_PATH));
  const bad = [];
  let crossings = 0;
  for (const c of il.features) {
    const ps = by.get(c.id) || [];
    assert.ok(ps.length > 0, `${c.id}: ili yok`);
    const keys = new Set();
    for (const p of ps) for (const poly of polys(p.geometry)) for (const r of poly) for (const q of r) keys.add(`${q[0]},${q[1]}`);
    for (const poly of polys(c.geometry)) for (const r of poly) for (const q of r) {
      if (keys.has(`${q[0]},${q[1]}`)) continue;
      // il verisinde 3 ondalik yuvarlamanin kendini kestirdigi kiyi halkalari: birlesim kesisim noktasini kose yapar
      if (onAnyEdge(q, ps)) crossings++; else bad.push(`${c.id} ${q}`);
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(crossings < 400, `il kenari kesisim noktasi ${crossings}`);
});

// Sinir ve istisna ulkeleri. 242 ulkenin hepsi icin ayni olcum: node tools/countries_il.mjs --measure all (yaklasik 2 dk)
const GAP_SAMPLE = ['TUR', 'SYR', 'LBN', 'ISR', 'PSX', 'JOR', 'IRQ', 'CYP', 'CYN', 'GRC', 'KAZ', 'MAR', 'DZA', 'SAH', 'ESP',
  'GBR', 'CUB', 'UKR', 'SRB', 'KOS', 'SOM', 'SOL', 'PAK', 'KAS', 'LVA', 'AZE', 'ARM', 'GEO'];

test('v29 taban: il birlesimi ile ulke poligonu arasi bosluk ve tasma 0 km2 (birlesimden bagimsiz olcum, ornek ulkeler)', () => {
  // tasma = her il icin il - ulke; bosluk = ulke - il1 - il2 - ... (ardisik fark). turf.union kullanilmaz.
  const il = readJson(IL_PATH);
  const by = ownedProvinces(readJson(OWNERS_PATH));
  const bad = [];
  for (const id of GAP_SAMPLE) {
    const c = il.features.find((f) => f.id === id);
    let over = 0;
    let rest = c;
    for (const p of by.get(id)) {
      // ulke ilin kutusuna kirpilir (kutunun icinde fark ayni, buyuk ulkede hizli)
      const b = turf.bbox(p);
      const clipped = polys(turf.bboxClip(c, [b[0] - 0.01, b[1] - 0.01, b[2] + 0.01, b[3] + 0.01]).geometry)
        .map((poly) => poly.filter((r) => r.length >= 4)).filter((poly) => poly.length);
      const o = clipped.length ? turf.difference(turf.featureCollection([p, turf.multiPolygon(clipped)])) : p;
      if (o) over += km2(o);
      if (rest) rest = turf.difference(turf.featureCollection([rest, p]));
    }
    const gap = rest ? km2(rest) : 0;
    if (gap >= 0.0001 || over >= 0.0001) bad.push(`${id} bosluk ${gap.toFixed(4)} tasma ${over.toFixed(4)}`);
  }
  assert.deepEqual(bad, []);
});

test('v29 taban: komsu ulkeler arasinda ortusme yok (TUR-SYR, TUR-GRC, ISR-PSX, MAR-DZA, ESP-MAR)', () => {
  const il = readJson(IL_PATH);
  const g = (id) => il.features.find((f) => f.id === id);
  for (const [a, b] of [['TUR', 'SYR'], ['TUR', 'GRC'], ['ISR', 'PSX'], ['MAR', 'DZA'], ['ESP', 'MAR']]) {
    const x = turf.intersect(turf.featureCollection([g(a), g(b)]));
    assert.ok(!x || km2(x) < 0.0001, `${a}-${b} ${x ? km2(x) : 0}`);
  }
});

test('v29 taban: istisnalar ulke birlesimine yansir (Kudus ili ISR, Baykonur KAZ, us bolgeleri, Spratly yok)', () => {
  const il = readJson(IL_PATH);
  const at = (provId) => {
    const p = FILES.get(provId.slice(0, 3)).features.find((f) => f.id === provId);
    const pt = turf.pointOnFeature(p);
    return il.features.filter((c) => turf.booleanPointInPolygon(pt, c)).map((c) => c.id);
  };
  assert.deepEqual(at('ISR-3058'), ['ISR'], 'Kudus ili il verisinin kararini alir');
  // Dogu Kudus (50m'de PSX; il verisinde ISR-3058'in parcasi) yeni tabanda ISR'de: ilin PSX ile ortusmesi 0, tamami ISR'de
  {
    const kudus = FILES.get('ISR').features.find((f) => f.id === 'ISR-3058');
    const byId = (id) => il.features.find((c) => c.id === id);
    const inPsx = turf.intersect(turf.featureCollection([kudus, byId('PSX')]));
    assert.ok(!inPsx || km2(inPsx) < 0.01, `Kudus ili PSX'te ${inPsx ? km2(inPsx) : 0} km2`);
    const notIsr = turf.difference(turf.featureCollection([kudus, byId('ISR')]));
    assert.ok(!notIsr || km2(notIsr) < 0.01, `Kudus ilinin ISR disinda kalani ${notIsr ? km2(notIsr) : 0} km2`);
    // Dogu Kudus: 50m PSX ile Kudus ilinin kesisimi (olculen 130,9 km2; kesifte kutu olcusu 213 km2) artik ISR'de
    const east = turf.intersect(turf.featureCollection([kudus, C50.features.find((c) => c.id === 'PSX')]));
    assert.ok(east && km2(east) > 100 && km2(east) < 260, `Dogu Kudus ${east ? km2(east) : 0} km2`);
  }
  assert.deepEqual(at('ISR-3056'), ['ISR'], 'Golan ili ISR kalir');
  assert.deepEqual(at('KAB-X0'), ['KAZ']);
  assert.deepEqual(at('ESB-5132'), ['CYP']);
  assert.deepEqual(at('WSB-5133'), ['CYP']);
  assert.deepEqual(at('USG-X0'), ['CUB']);
  assert.deepEqual(at('GIB-X0'), ['GBR']);
  assert.deepEqual(at('UMI-5177'), ['USA']);
  assert.deepEqual(at('CLP-X0'), ['FRA']);
  assert.deepEqual(at('CSI-X0'), ['AUS']);
  assert.deepEqual(at('PGA-X0'), [], 'Spratly hicbir ulkeye katilmaz');
  assert.deepEqual(at('ESP-5815'), ['ESP'], 'Septe il verisinin kararini alir');
  assert.deepEqual(at('ESP-5835'), ['ESP'], 'Melilla il verisinin kararini alir');
  assert.deepEqual(at('RUS-283'), ['RUS']);
  assert.deepEqual(at('TUR-2289'), ['TUR']);
});

test('v29 taban: uretim belirlenimci; depodaki il dosyalarindan yeniden uretilen dosya depodakiyle ayni SHA-256', () => {
  const codes = C50.features.map((f) => f.id);
  const a = countriesIlText(buildCountriesIl(FILES, C50, baseOwners(FILES, codes)));
  const b = countriesIlText(buildCountriesIl(FILES, C50, baseOwners(FILES, codes)));
  assert.equal(sha(a), sha(b), 'iki kosu ayni');
  assert.equal(sha(a), sha(fs.readFileSync(rel(IL_PATH))), 'depodaki dosya ayni girdiden uretilmis');
});

// ---------------------------------------------------------------- kucuk orneklerle main()

const sq = (x0, y0, x1, y1) => ({ type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] });
const fx = (adm0, adm1, name, geometry) => ({ type: 'Feature', properties: { adm0_a3: adm0, adm1_code: adm1, name }, geometry });
const cf = (code, geometry) => ({ type: 'Feature', id: code, properties: { code, iso: code, name: code, nameTr: code, nameLong: code, continent: 'Asia', mapcolor: 1 }, geometry });

function sandbox(rawFeatures, countryFeatures) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v29-taban-'));
  const raw = path.join(dir, 'ham.geojson');
  fs.writeFileSync(raw, JSON.stringify({ type: 'FeatureCollection', features: rawFeatures }));
  if (countryFeatures) fs.writeFileSync(path.join(dir, 'countries-50m.geojson'), JSON.stringify({ type: 'FeatureCollection', features: countryFeatures }));
  const out = path.join(dir, 'admin1');
  return { dir, raw, out };
}

test('v29 main: ayni komut il dosyalariyla birlikte countries-il ve owners.json yazar; yetim ev sahibine, ISR-3058 ISR kalir', () => {
  const raw = [
    fx('KAZ', 'KAZ-1', 'A', sq(0, 0, 2, 2)), fx('KAZ', 'KAZ-2', 'B', sq(2, 0, 4, 2)),
    fx('KAB', 'KAB+00?', 'Baykonur', sq(4, 0, 5, 2)),
    fx('ISR', 'ISR-3058', 'Jerusalem', sq(10, 0, 11, 1)), fx('ISR', 'ISR-3057', 'Tel Aviv', sq(9, 0, 10, 1)),
    fx('PSX', 'WEB+00?', 'West Bank', sq(11, 0, 12, 1)),
  ];
  // 50m sirasi kasten alfabetik degil: cikti 50m sirasini izler
  const ctry = [cf('PSX', sq(11, 0, 12, 1)), cf('KAZ', sq(0, 0, 5, 2)), cf('ISR', sq(9, 0, 11, 1))];
  const { dir, raw: rawPath, out } = sandbox(raw, ctry);
  try {
    main(['--raw', rawPath, '--out', out], { log: () => {} });
    assert.deepEqual(fs.readdirSync(out).sort(), ['ISR.json', 'KAB.json', 'KAZ.json', 'PSX.json', 'index.json', 'owners.json']);
    const ow = JSON.parse(fs.readFileSync(path.join(out, 'owners.json'), 'utf8'));
    assert.deepEqual(ow.provinces, { 'KAB-X0': 'KAZ' });
    const il = JSON.parse(fs.readFileSync(path.join(dir, 'countries-il.geojson'), 'utf8'));
    assert.deepEqual(il.features.map((f) => f.id), ['PSX', 'KAZ', 'ISR']);
    assert.deepEqual(il.features[1].properties, ctry[1].properties);
    const area = (f) => Math.round(km2(f) / km2(sq(0, 0, 1, 1)) * 1000) / 1000; // birim kare cinsinden yaklasik
    assert.equal(il.features[1].geometry.type, 'Polygon', 'KAZ + KAB tek parca, deliksiz');
    assert.equal(il.features[1].geometry.coordinates.length, 1);
    assert.ok(Math.abs(area(il.features[1]) - 10) < 0.05, `KAZ ${area(il.features[1])}`);
    assert.ok(Math.abs(area(il.features[0]) - 1) < 0.05, `PSX ${area(il.features[0])}`);
    assert.ok(Math.abs(area(il.features[2]) - 2) < 0.05, `ISR ${area(il.features[2])} (Kudus ili ISR'de)`);
    // iki kosu ayni bayt
    const first = fs.readFileSync(path.join(dir, 'countries-il.geojson'));
    main(['--raw', rawPath, '--out', out], { log: () => {} });
    assert.ok(first.equals(fs.readFileSync(path.join(dir, 'countries-il.geojson'))));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v29 main: 50m ulkesinin il verisi yoksa ya da yetim birimin sahibi tabloda yoksa uretim durur ve adini yazar', () => {
  const a = sandbox([fx('KAZ', 'KAZ-1', 'A', sq(0, 0, 2, 2))], [cf('KAZ', sq(0, 0, 2, 2)), cf('UZB', sq(2, 0, 3, 2))]);
  const b = sandbox([fx('KAZ', 'KAZ-1', 'A', sq(0, 0, 2, 2)), fx('XYZ', 'XYZ-1', 'B', sq(2, 0, 3, 2))], [cf('KAZ', sq(0, 0, 2, 2))]);
  try {
    assert.throws(() => main(['--raw', a.raw, '--out', a.out], { log: () => {} }), (e) => {
      assert.equal(e.code, 'ZM_IL_MISSING');
      assert.match(e.message, /UZB/);
      return true;
    });
    assert.ok(!fs.existsSync(path.join(a.dir, 'countries-il.geojson')), 'yarim dosya yazilmaz');
    assert.throws(() => main(['--raw', b.raw, '--out', b.out], { log: () => {} }), (e) => {
      assert.equal(e.code, 'ZM_IL_ORPHAN');
      assert.match(e.message, /XYZ/);
      return true;
    });
  } finally {
    fs.rmSync(a.dir, { recursive: true, force: true });
    fs.rmSync(b.dir, { recursive: true, force: true });
  }
});
