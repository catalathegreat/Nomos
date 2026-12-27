// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v29 4.1 ve kabul 6, 7, 12: il aktarmanin saf
// geometrisi (public/js/province-transfer.js) Node'da, yeni tabanin gercek verisiyle (public/data/countries-il.geojson ve
// admin1/<ULKE>.json). Her aktarimda: alan korunumu, yeni kirinti ya da delik yok, alici ile veren arasinda yeni ortusme
// yok, ilin geometrisi (adi ve kodu) aynen. Denetim modulun kendi denetiminden bagimsiz olarak burada da yapilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as turfNs from '@turf/turf';

globalThis.turf = turfNs;
const T = turfNs;
const M = await import('../../public/js/province-transfer.js');

const DATA = new URL('../../public/data/', import.meta.url);
const base = JSON.parse(fs.readFileSync(new URL('countries-il.geojson', DATA), 'utf8'));
const BASE_SIDES = base.features.map((f) => ({ key: f.id, geom: f.geometry }));
const fileCache = new Map();
const provincesOf = (a3) => {
  if (!fileCache.has(a3)) fileCache.set(a3, JSON.parse(fs.readFileSync(new URL(`admin1/${a3}.json`, DATA), 'utf8')).features);
  return fileCache.get(a3);
};
const byId = (a3, id) => provincesOf(a3).find((f) => f.id === id);
const prov = (f) => ({ code: f.id, geom: f.geometry });
const KM2 = 1e6;

// Kuralin dili: alan (polyclip ciktisinda) ve parca/delik sayilari
const areaOf = (g) => (g ? M.areaOf(g) : 0);
const partsOf = (g) => M.polygonsOf(g).length;
function smalls(g) {
  let n = 0;
  for (const p of M.polygonsOf(g)) {
    if (areaOf({ type: 'Polygon', coordinates: p }) < M.CRUMB_M2) n++;
    for (let i = 1; i < p.length; i++) if (areaOf({ type: 'Polygon', coordinates: [p[i]] }) < M.CRUMB_M2) n++;
  }
  return n;
}
const inter = (a, b) => {
  if (!a || !b) return 0;
  const r = T.intersect(T.featureCollection([T.feature(a), T.feature(b)]));
  return r ? T.area(r) : 0;
};

// Durum: taraflar listesi uzerinde aktarimi uygula (veren geometrisi null ise taraf kalkar)
function apply(sides, res, receiverKey) {
  const out = [];
  const giverGeom = new Map(res.givers.map((g) => [g.key, g.geom]));
  let seen = false;
  for (const s of sides) {
    if (s.key === receiverKey) { out.push({ key: s.key, geom: res.receiverGeom }); seen = true; continue; }
    if (giverGeom.has(s.key)) { if (giverGeom.get(s.key)) out.push({ key: s.key, geom: giverGeom.get(s.key) }); continue; }
    out.push(s);
  }
  if (!seen) out.push({ key: receiverKey, geom: res.receiverGeom });
  return out;
}

// Bagimsiz denetim (tam geometrilerle): alan korunumu (miras ortusme dusulerek), ilin alani verenlerde kalmadi,
// istenirse alici ile veren arasinda dogrudan kesisim (kucuk ulkelerde)
function verify(label, sides, res, receiverKey, provinces, { direct = false } = {}) {
  assert.ok(res.ok, `${label}: ${res.why} ${JSON.stringify(res.check || res.error || '')}`);
  const sideOf = new Map(sides.map((s) => [s.key, s.geom]));
  let before = areaOf(sideOf.get(receiverKey));
  let after = areaOf(res.receiverGeom);
  for (const g of res.givers) {
    before += areaOf(sideOf.get(g.key));
    after += areaOf(g.geom);
  }
  const diff = Math.abs(before - after - res.check.excess);
  assert.ok(diff <= Math.max(M.AREA_TOL_M2, M.AREA_TOL_REL * before), `${label}: alan farki ${diff} m2`);
  assert.equal(res.check.newParts + res.check.newHoles, 0, `${label}: kirinti`);
  const pu = M.provincePolys(provinces);
  const P = M.geomOf(pu);
  for (const g of res.givers) {
    if (!g.geom) continue;
    assert.ok(inter(g.geom, P) <= M.AREA_TOL_M2, `${label}: ${g.key} ilin alanini tutuyor`);
    if (direct) {
      const was = inter(sideOf.get(receiverKey), sideOf.get(g.key));
      const now = inter(res.receiverGeom, g.geom);
      assert.ok(now - was <= M.AREA_TOL_M2, `${label}: ${receiverKey}-${g.key} yeni ortusme ${now - was} m2`);
    }
  }
  // alici verenlerdeki parcanin tamamini aldi (ilin ham halkasi kendini kesebilir: olcu verenlerin polyclip parcasi)
  // (alici ilin bir kismini zaten tutuyorsa o kisim da sayilir)
  const moved = res.givers.reduce((a, g) => a + g.area, 0) + inter(sideOf.get(receiverKey), P) - res.check.excess;
  const got = inter(res.receiverGeom, P);
  assert.ok(res.givers.some((g) => g.whole) || Math.abs(got - moved) <= Math.max(M.AREA_TOL_M2, 1e-6 * moved), `${label}: alici ili tam almadi (${got} / ${moved})`);
}

const snapshot = (list) => JSON.stringify(list.map((f) => [f.id, f.properties, f.geometry]));

// ---------------------------------------------------------------- kabul 6

test('kabul 6: Turkiye\'nin 81 ilinin her biri Suriye\'ye ve uzak bir ulkeye (Japonya) aktarilir; her seferde denetim temiz', () => {
  const tur = provincesOf('TUR');
  assert.equal(tur.length, 81);
  const was = snapshot(tur);
  for (const to of ['SYR', 'JPN']) {
    for (const f of tur) {
      const res = M.transferProvinces({ provinces: [prov(f)], sides: BASE_SIDES, receiver: BASE_SIDES.find((s) => s.key === to) });
      verify(`${f.properties.name} -> ${to}`, BASE_SIDES, res, to, [prov(f)], { direct: to === 'SYR' });
      assert.deepEqual(res.givers.map((g) => g.key), ['TUR'], 'tek veren: Turkiye');
      assert.equal(res.givers[0].whole, false);
      assert.equal(partsOf(res.receiverGeom) >= partsOf(BASE_SIDES.find((s) => s.key === to).geom), true);
    }
  }
  assert.equal(snapshot(tur), was, 'il dosyasi (ad, kod, geometri) degismedi');
});

test('kabul 7: il kendi ulkesine geri verilince geometriler baslangicla esit alanli ve parca sayisi ayni', () => {
  const tur0 = BASE_SIDES.find((s) => s.key === 'TUR').geom;
  const syr0 = BASE_SIDES.find((s) => s.key === 'SYR').geom;
  for (const f of provincesOf('TUR')) {
    const p = [prov(f)];
    const r1 = M.transferProvinces({ provinces: p, sides: BASE_SIDES, receiver: { key: 'SYR', geom: syr0 } });
    const s1 = apply(BASE_SIDES, r1, 'SYR');
    const r2 = M.transferProvinces({ provinces: p, sides: s1, receiver: s1.find((s) => s.key === 'TUR') });
    verify(`${f.properties.name} geri`, s1, r2, 'TUR', p);
    assert.deepEqual(r2.givers.map((g) => g.key), ['SYR']);
    const s2 = apply(s1, r2, 'TUR');
    const tur2 = s2.find((s) => s.key === 'TUR').geom;
    const syr2 = s2.find((s) => s.key === 'SYR').geom;
    assert.ok(Math.abs(areaOf(tur2) - areaOf(tur0)) <= M.AREA_TOL_M2, `${f.properties.name}: TUR alani`);
    assert.ok(Math.abs(areaOf(syr2) - areaOf(syr0)) <= M.AREA_TOL_M2, `${f.properties.name}: SYR alani`);
    assert.equal(partsOf(tur2), partsOf(tur0), `${f.properties.name}: TUR parca sayisi`);
    assert.equal(partsOf(syr2), partsOf(syr0), `${f.properties.name}: SYR parca sayisi`);
    assert.equal(smalls(tur2), smalls(tur0));
  }
});

test('kabul 6: en az 500 rastgele il (cok ulkeden, rastgele aliciya) ayni denetimden gecer', () => {
  const idx = JSON.parse(fs.readFileSync(new URL('admin1/index.json', DATA), 'utf8'));
  // tohumlu uretec: kosu tekrarlanabilir
  let seed = 20261204;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const all = [];
  for (const a3 of Object.keys(idx.countries)) for (const f of provincesOf(a3)) if (f.id !== 'PGA-X0') all.push([a3, f]);
  const keys = BASE_SIDES.map((s) => s.key);
  const countries = new Set();
  let n = 0;
  while (n < 500) {
    const [a3, f] = all[Math.floor(rnd() * all.length)];
    let to = keys[Math.floor(rnd() * keys.length)];
    if (to === a3) to = keys[(keys.indexOf(to) + 1) % keys.length];
    const res = M.transferProvinces({ provinces: [prov(f)], sides: BASE_SIDES, receiver: BASE_SIDES.find((s) => s.key === to) });
    if (!res.ok && res.why === 'self') continue; // il zaten alicinin (taban istisnasi: KAB KAZ'da vb.)
    verify(`${f.id} ${f.properties.name} -> ${to}`, BASE_SIDES, res, to, [prov(f)]);
    countries.add(a3);
    n++;
  }
  assert.ok(countries.size >= 100, `ulke sayisi ${countries.size}`);
});

// ---------------------------------------------------------------- cok il, bolunmus il, tam ilhak, ozel durumlar

test('cok il tek aliciya; iki verenden iller (Hatay TUR, Idlib SYR -> LBN); alici yeni devlet (geometrisiz)', () => {
  const three = ['TUR-2289', 'TUR-4841', 'TUR-3016'].map((id) => prov(byId('TUR', id)));
  const r1 = M.transferProvinces({ provinces: three, sides: BASE_SIDES, receiver: BASE_SIDES.find((s) => s.key === 'SYR') });
  verify('3 il -> SYR', BASE_SIDES, r1, 'SYR', three, { direct: true });
  const two = [prov(byId('TUR', 'TUR-2289')), prov(byId('SYR', 'SYR-140'))];
  const r2 = M.transferProvinces({ provinces: two, sides: BASE_SIDES, receiver: BASE_SIDES.find((s) => s.key === 'LBN') });
  verify('Hatay + Idlib -> LBN', BASE_SIDES, r2, 'LBN', two, { direct: true });
  assert.deepEqual(r2.givers.map((g) => g.key).sort(), ['SYR', 'TUR']);
  const r3 = M.transferProvinces({ provinces: three, sides: BASE_SIDES, receiver: { key: 'new', geom: null } });
  verify('3 il -> yeni devlet', BASE_SIDES, r3, 'new', three);
  assert.ok(Math.abs(areaOf(r3.receiverGeom) - areaOf(M.geomOf(M.provincePolys(three)))) <= M.AREA_TOL_M2);
});

test('il elle bolunmusse (eski Toprak aktar) butun verenler ilin kendi parcasini verir', () => {
  const hatay = byId('TUR', 'TUR-2289');
  const tur = BASE_SIDES.find((s) => s.key === 'TUR').geom;
  const syr = BASE_SIDES.find((s) => s.key === 'SYR').geom;
  // ilin guney yarisi elle Suriye'ye verilmis
  const cut = T.bboxPolygon([35.5, 35.7, 37, 36.3]).geometry;
  const piece = T.intersect(T.featureCollection([T.feature(hatay.geometry), T.feature(cut)])).geometry;
  const sides = BASE_SIDES.map((s) => (s.key === 'TUR'
    ? { key: 'TUR', geom: T.difference(T.featureCollection([T.feature(tur), T.feature(piece)])).geometry }
    : s.key === 'SYR' ? { key: 'SYR', geom: T.union(T.featureCollection([T.feature(syr), T.feature(piece)])).geometry } : s));
  const res = M.transferProvinces({ provinces: [prov(hatay)], sides, receiver: sides.find((s) => s.key === 'LBN') });
  verify('bolunmus Hatay -> LBN', sides, res, 'LBN', [prov(hatay)], { direct: true });
  assert.deepEqual(res.givers.map((g) => g.key).sort(), ['SYR', 'TUR']);
  // bolunmus ili parcasini tutan ulkeye vermek: oteki parca gelir
  const back = M.transferProvinces({ provinces: [prov(hatay)], sides, receiver: sides.find((s) => s.key === 'SYR') });
  verify('bolunmus Hatay -> SYR', sides, back, 'SYR', [prov(hatay)], { direct: true });
  assert.deepEqual(back.givers.map((g) => g.key), ['TUR']);
});

test('tam ilhak: verenin butun illeri gidince veren bosalir (whole, geometri null); tek illi ulke de', () => {
  const arm = provincesOf('ARM').map(prov);
  const res = M.transferProvinces({ provinces: arm, sides: BASE_SIDES, receiver: BASE_SIDES.find((s) => s.key === 'AZE') });
  verify('Ermenistan -> AZE', BASE_SIDES, res, 'AZE', arm, { direct: true });
  assert.deepEqual(res.givers.map((g) => [g.key, g.whole, g.geom]), [['ARM', true, null]]);
  const one = provincesOf('ABW').map(prov);
  assert.equal(one.length, 1);
  const r2 = M.transferProvinces({ provinces: one, sides: BASE_SIDES, receiver: BASE_SIDES.find((s) => s.key === 'NLD') });
  verify('Aruba -> NLD', BASE_SIDES, r2, 'NLD', one);
  assert.equal(r2.givers[0].whole, true);
});

test('antimeridyen: Cukotka (180. meridyeni kesen il) Rusya\'dan ABD\'ye ve geri', () => {
  const ch = byId('RUS', 'RUS-2321');
  const p = [prov(ch)];
  const r1 = M.transferProvinces({ provinces: p, sides: BASE_SIDES, receiver: BASE_SIDES.find((s) => s.key === 'USA') });
  verify('Cukotka -> USA', BASE_SIDES, r1, 'USA', p);
  const s1 = apply(BASE_SIDES, r1, 'USA');
  const r2 = M.transferProvinces({ provinces: p, sides: s1, receiver: s1.find((s) => s.key === 'RUS') });
  verify('Cukotka geri', s1, r2, 'RUS', p);
  const rus2 = apply(s1, r2, 'RUS').find((s) => s.key === 'RUS').geom;
  const rus0 = BASE_SIDES.find((s) => s.key === 'RUS').geom;
  assert.ok(Math.abs(areaOf(rus2) - areaOf(rus0)) <= M.AREA_TOL_M2);
  assert.equal(partsOf(rus2), partsOf(rus0));
});

test('hicbir ulkede olmayan il (Spratly) ve zaten alicida olan il aktarilmaz; bos istek reddedilir', () => {
  const pga = provincesOf('PGA').map(prov);
  assert.equal(M.transferProvinces({ provinces: pga, sides: BASE_SIDES, receiver: BASE_SIDES.find((s) => s.key === 'VNM') }).why, 'nogiver');
  const hatay = [prov(byId('TUR', 'TUR-2289'))];
  assert.equal(M.transferProvinces({ provinces: hatay, sides: BASE_SIDES, receiver: BASE_SIDES.find((s) => s.key === 'TUR') }).why, 'self');
  assert.equal(M.transferProvinces({ provinces: [], sides: BASE_SIDES, receiver: BASE_SIDES[0] }).why, 'empty');
});

test('kirinti birakan bozuk veren geometrisi reddedilmez: ile degen kirinti aliciya katilir (SPEC-v46 K7), denetimin oteki kollari ayni', () => {
  const hatay = byId('TUR', 'TUR-2289');
  const tur = BASE_SIDES.find((s) => s.key === 'TUR').geom;
  // ilin en bati kiyisina (35.789, 36.32) denizden 0,05 km2 altinda bir parca eklenmis veren: ilin cikarilmasi bu
  // parcayi tek basina birakir (kirinti)
  const sliver = T.bboxPolygon([35.787, 36.3194, 35.7893, 36.3206]).geometry;
  const bad = T.union(T.featureCollection([T.feature(tur), T.feature(sliver)])).geometry;
  const sides = BASE_SIDES.map((s) => (s.key === 'TUR' ? { key: 'TUR', geom: bad } : s));
  const res = M.transferProvinces({ provinces: [prov(hatay)], sides, receiver: sides.find((s) => s.key === 'SYR') });
  assert.ok(res.ok, JSON.stringify(res.check));
  assert.deepEqual([res.check.newParts, res.check.newHoles], [0, 0]);
  // verende ilin kiyisindan parca kalmadi; toplam alan korundu
  const small = M.polygonsOf(res.givers[0].geom).filter((p) => areaOf({ type: 'Polygon', coordinates: p }) < M.CRUMB_M2).length;
  assert.ok(small <= M.polygonsOf(tur).filter((p) => areaOf({ type: 'Polygon', coordinates: p }) < M.CRUMB_M2).length);
  const sum = areaOf(bad) + areaOf(BASE_SIDES.find((s) => s.key === 'SYR').geom);
  assert.ok(Math.abs(sum - areaOf(res.givers[0].geom) - areaOf(res.receiverGeom)) < M.AREA_TOL_REL * sum);
});

// ---------------------------------------------------------------- kabul 12 (basarim)

// v34: kabul 12 test/basarim/v29-il-aktar-basarim.test.js'te; npm test'in ikinci, seri asamasinda kosar (paralel takimin
// yuku duvar saatini sisiriyordu).

test('K3: alici birlesimine yalniz alicinin yakin parcalarina degebilen il parcalari girer (Nunavut -> GRL); sonuc ayni denetimden gecer', () => {
  const nunavut = byId('CAN', 'CAN-634');
  for (const to of ['GRL', 'USA']) {
    const res = M.transferProvinces({ provinces: [prov(nunavut)], sides: BASE_SIDES, receiver: BASE_SIDES.find((s) => s.key === to) });
    verify(`Nunavut -> ${to}`, BASE_SIDES, res, to, [prov(nunavut)]);
    assert.ok(res.check.pieces > 100, `parca ${res.check.pieces}`);
    assert.ok(res.check.joined <= 20, `${to}: birlesime giren parca ${res.check.joined} / ${res.check.pieces}`);
    // birlesime girmeyen parcalar alicida aynen (kose kose) bulunur
    assert.ok(partsOf(res.receiverGeom) >= partsOf(BASE_SIDES.find((s) => s.key === to).geom) + res.check.pieces - res.check.joined - 5);
  }
  // iki verenli aktarimda verenlerin birbirine degen parcalari birlesir (Hatay + Idlib -> LBN, kabul testindeki gibi)
  const two = [prov(byId('TUR', 'TUR-2289')), prov(byId('SYR', 'SYR-140'))];
  const r2 = M.transferProvinces({ provinces: two, sides: BASE_SIDES, receiver: BASE_SIDES.find((s) => s.key === 'LBN') });
  verify('Hatay + Idlib -> LBN', BASE_SIDES, r2, 'LBN', two, { direct: true });
  assert.ok(r2.check.joined >= 2);
});

test('noktadaki il bulunur (haritadan sec)', () => {
  const tur = provincesOf('TUR');
  assert.equal(M.provinceAtPoint(tur, 36.16, 36.2), 'TUR-2289', 'Antakya Hatay ilinde');
  assert.equal(M.provinceAtPoint(tur, 32.85, 39.93), tur.find((f) => f.properties.nameEn === 'Ankara').id);
  assert.equal(M.provinceAtPoint(tur, 0, 0), null);
  assert.equal(M.provinceAtPoint(provincesOf('RUS'), -175, 65.5), 'RUS-2321', 'meridyenin obur yaninda Cukotka');
});

// ---------------------------------------------------------------- v29 duzeltme 2 (dogrula-kod-1 K-1, K-5)

test('veriden miras ortusme yerinde (CYN-CYP, RUS-LVA) dogal il aktarmalari denetimden gecer (0 m2 dejenere delik kirinti sayilmaz)', () => {
  // Iki ulkenin polyclip birlesimi bu iki yerde alani 0 m2 olan bir delik uretiyordu; delik "yeni kirinti" sayilip aktarim
  // reddediliyordu (dogrulama K-1). 1 m2 altindaki delikler, 1 m2 altindaki parcalar gibi atilir.
  const recv = (k) => BASE_SIDES.find((s) => s.key === k);
  const cases = [
    ['Kuzey Kibris (tek il) -> CYP', provincesOf('CYN').map(prov), 'CYP'],
    ['Kibris illeri (7) -> CYN', provincesOf('CYP').map(prov), 'CYN'],
    ['Dhekelia -> CYN', provincesOf('ESB').map(prov), 'CYN'],
    ['Pskov -> LVA', [prov(byId('RUS', 'RUS-2335'))], 'LVA'],
    ['LVA-5743 -> RUS', [prov(byId('LVA', 'LVA-5743'))], 'RUS'],
    ['Letonya illeri -> RUS', provincesOf('LVA').map(prov), 'RUS'],
  ];
  for (const [label, provs, to] of cases) {
    const res = M.transferProvinces({ provinces: provs, sides: BASE_SIDES, receiver: recv(to) });
    verify(label, BASE_SIDES, res, to, provs);
    // sonuc geometrilerinde 1 m2 altinda halka kalmaz
    for (const g of [res.receiverGeom, ...res.givers.map((x) => x.geom)]) {
      for (const p of M.polygonsOf(g)) for (const r of p) assert.ok(areaOf({ type: 'Polygon', coordinates: [r] }) >= 1, `${label}: 1 m2 alti halka`);
    }
  }
});

// Denetim kollarinin dusme yollari (dogrulama K-5: alan, ortusme, excess, tam ilhak esigi ve 180. meridyen hizalamasi
// mutasyonla kaldirildiginda hicbir test dusmuyordu). Yapay kareler ekvator yakininda (1 derece kare ~12.364 km2).
const rect = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
const polyG = (...ps) => (ps.length === 1 ? { type: 'Polygon', coordinates: ps[0] } : { type: 'MultiPolygon', coordinates: ps });
const SQ = { code: 'SYN-1', geom: polyG(rect(10, 0, 11, 1)) };

test('denetim karari: alan, kirinti ve ortusme kollari ayri ayri reddeder (checkVerdict)', () => {
  const ok = { areaDiff: 0, tol: 1e4, newParts: 0, newHoles: 0, overlap: 0 };
  assert.equal(M.checkVerdict(ok), null);
  assert.equal(M.checkVerdict({ ...ok, areaDiff: -2e4 }), 'area');
  assert.equal(M.checkVerdict({ ...ok, newParts: 1 }), 'crumb');
  assert.equal(M.checkVerdict({ ...ok, newHoles: 1 }), 'crumb');
  assert.equal(M.checkVerdict({ ...ok, overlap: M.AREA_TOL_M2 * 2 }), 'overlap');
  assert.equal(M.checkVerdict({ ...ok, overlap: M.AREA_TOL_M2 / 2 }), null, 'esik alti ortusme sayilmaz');
});

test('alan denetimi: kendi icinde ust uste binen veren parcasi alani kaybettirirdi; aktarim reddedilir', () => {
  // verenin ilin kutusuna degen ikinci parcasi ana parcanin icinde (ayni toprak iki kez): fark ~2.900 km2
  const X = polyG(rect(9, 0, 11, 1), rect(9.6, 0.2, 10, 0.8));
  const res = M.transferProvinces({ provinces: [SQ], sides: [{ key: 'X', geom: X }], receiver: { key: 'new', geom: null } });
  assert.equal(res.ok, false);
  assert.equal(res.why, 'area', JSON.stringify(res.check));
});

test('alan denetimi: iki verenin ortak (miras) parcasi birlesimde bir kez sayilir (excess dusulur)', () => {
  const sides = [{ key: 'X', geom: polyG(rect(9, 0, 11, 1)) }, { key: 'Y', geom: polyG(rect(10, 0, 12, 1)) }];
  const res = M.transferProvinces({ provinces: [SQ], sides, receiver: { key: 'new', geom: null } });
  assert.ok(res.ok, `${res.why} ${JSON.stringify(res.check)}`);
  assert.deepEqual(res.givers.map((g) => g.key).sort(), ['X', 'Y']);
  assert.ok(res.check.excess > 1e10, `excess ${res.check.excess}`);
  assert.ok(Math.abs(areaOf(res.receiverGeom) - areaOf(SQ.geom)) <= M.AREA_TOL_M2);
});

test('tam ilhak esigi: verende 1 km2\'den buyuk kalan (alaninin binde birinden kucuk olsa da) korunur', () => {
  // ilin ustunde 0,0005 derecelik serit (~6,2 km2): verenin binde biri (~12,4 km2) altinda ama 1 km2'den buyuk
  const sides = [{ key: 'X', geom: polyG(rect(10, 0, 11, 1.0005)) }];
  const res = M.transferProvinces({ provinces: [SQ], sides, receiver: { key: 'new', geom: null } });
  assert.ok(res.ok, `${res.why} ${JSON.stringify(res.check)}`);
  assert.equal(res.givers[0].whole, false);
  const rest = areaOf(res.givers[0].geom);
  assert.ok(rest > 5e6 && rest < 7e6, `kalan ${rest} m2`);
});

test('180. meridyen: kaydirilmis cercevedeki (181-183) devlete Fiji Dogu ili kendi cercevesinde eklenir', () => {
  const st = polyG(rect(181.5, -20, 182.5, -19.5));
  const f = byId('FJI', 'FJI-2618');
  const sides = [...BASE_SIDES, { key: 'item:st', geom: st }];
  const res = M.transferProvinces({ provinces: [prov(f)], sides, receiver: { key: 'item:st', geom: st } });
  assert.ok(res.ok, `${res.why} ${JSON.stringify(res.check)}`);
  const b = T.bbox(res.receiverGeom);
  assert.ok(b[0] > 170 && b[2] < 190, `alici cercevesi ${b.join(',')}`);
  const gain = areaOf(res.receiverGeom) - areaOf(st);
  assert.ok(Math.abs(gain - res.givers.reduce((a, g) => a + g.area, 0)) <= M.AREA_TOL_M2 * 10, `kazanc ${gain}`);
});

test('sahibi silinmis il (dogrulama K-4): hicbir tarafta olmayan il, cagiran izin verince aliciya tamamen eklenir', () => {
  // Hatay yeni devlete verilir, devlet ogesi silinir: il hicbir tarafin topraginda degil. Olagan aktarim 'nogiver' der
  // (Spratly kurali); arayuz ilin kayitli sahibi silinmis bir oge oldugunda unheld ile ister ve il geri verilebilir.
  const hatay = [prov(byId('TUR', 'TUR-2289'))];
  const r1 = M.transferProvinces({ provinces: hatay, sides: BASE_SIDES, receiver: { key: 'new', geom: null } });
  assert.ok(r1.ok);
  const sides = apply(BASE_SIDES, r1, 'new').filter((s) => s.key !== 'new');
  const tur = sides.find((s) => s.key === 'TUR');
  assert.equal(M.transferProvinces({ provinces: hatay, sides, receiver: tur }).why, 'nogiver');
  const r2 = M.transferProvinces({ provinces: hatay, sides, receiver: tur, unheld: true });
  assert.ok(r2.ok, `${r2.why} ${JSON.stringify(r2.check)}`);
  assert.deepEqual(r2.givers, []);
  const tur0 = BASE_SIDES.find((s) => s.key === 'TUR').geom;
  assert.ok(Math.abs(areaOf(r2.receiverGeom) - areaOf(tur0)) <= M.AREA_TOL_M2, 'Turkiye alani basa dondu');
  assert.equal(partsOf(r2.receiverGeom), partsOf(tur0));
  assert.ok(Math.abs(r2.area - areaOf(M.geomOf(M.provincePolys(hatay)))) <= M.AREA_TOL_M2);
  // yeni devlete de olur; il zaten alicidaysa yine 'self'
  const r3 = M.transferProvinces({ provinces: hatay, sides, receiver: { key: 'new', geom: null }, unheld: true });
  assert.ok(r3.ok && Math.abs(areaOf(r3.receiverGeom) - r2.area) <= M.AREA_TOL_M2);
  assert.equal(M.transferProvinces({ provinces: hatay, sides: BASE_SIDES, receiver: BASE_SIDES.find((s) => s.key === 'TUR'), unheld: true }).why, 'self');
});

// ---------------------------------------------------------------- duzeltme 3: il basina degerlendirme (dogrulama K-A)

// Alicinin yeni geometrisinde ilin tutulan alani
const heldIn = (g, f) => inter(g, f.geometry);

test('K-A: cok ilde veren esigi il basina; 1 km2 alti il (Howland, UMI-5172 USA) baska ulkenin iliyle birlikte gercekten tasinir', () => {
  const howland = byId('UMI', 'UMI-5172');
  const sinaloa = byId('MEX', 'MEX-2711');
  assert.ok(areaOf(howland.geometry) < 1e6, 'Howland 1 km2 alti');
  const two = [prov(howland), prov(sinaloa)];
  const gtm = BASE_SIDES.find((s) => s.key === 'GTM');
  const res = M.transferProvinces({ provinces: two, sides: BASE_SIDES, receiver: gtm });
  verify('Howland + Sinaloa -> GTM', BASE_SIDES, res, 'GTM', two);
  assert.deepEqual(res.givers.map((g) => g.key).sort(), ['MEX', 'USA'], 'USA Howland icin veren');
  assert.deepEqual(res.moved.slice().sort(), ['MEX-2711', 'UMI-5172']);
  for (const f of two) {
    const a = areaOf(f.geometry);
    assert.ok(heldIn(res.receiverGeom, f) >= a * 0.99, `${f.id} alicida ${heldIn(res.receiverGeom, f)} / ${a} m2`);
  }
  const usa = res.givers.find((g) => g.key === 'USA');
  assert.ok(heldIn(usa.geom, howland) <= M.AREA_TOL_M2, 'Howland ABD\'de kalmadi');
  // tek basina da ayni
  const one = M.transferProvinces({ provinces: [prov(howland)], sides: BASE_SIDES, receiver: gtm });
  assert.ok(one.ok && heldIn(one.receiverGeom, howland) >= areaOf(howland.geometry) * 0.99);
});

test('K-A: secili illerden biri hicbir verenden alinamiyorsa aktarim butunuyle reddedilir; hangi il, hangi neden', () => {
  const hatay = prov(byId('TUR', 'TUR-2289'));
  const aydin = prov(byId('TUR', 'TUR-2229'));
  const spratly = provincesOf('PGA').map(prov);
  const syr = BASE_SIDES.find((s) => s.key === 'SYR');
  // Spratly hicbir ulkede degil: Aydin'la birlikte de verilmez
  const r1 = M.transferProvinces({ provinces: [aydin, ...spratly], sides: BASE_SIDES, receiver: syr });
  assert.equal(r1.ok, false);
  assert.equal(r1.why, 'nogiver');
  assert.deepEqual(r1.failed, [{ code: 'PGA-X0', why: 'nogiver' }]);
  // Hatay zaten alicida (TUR): Idlib'le birlikte TUR'a verilmez, neden 'self'
  const tur = BASE_SIDES.find((s) => s.key === 'TUR');
  const r2 = M.transferProvinces({ provinces: [hatay, prov(byId('SYR', 'SYR-140'))], sides: BASE_SIDES, receiver: tur });
  assert.equal(r2.ok, false);
  assert.equal(r2.why, 'self');
  assert.deepEqual(r2.failed, [{ code: 'TUR-2289', why: 'self' }]);
  // ikisi de alinamazsa ikisi de listede; 'nogiver' oncelikli
  const r3 = M.transferProvinces({ provinces: [hatay, ...spratly], sides: BASE_SIDES, receiver: tur });
  assert.equal(r3.why, 'nogiver');
  assert.deepEqual(r3.failed.map((f) => f.code).sort(), ['PGA-X0', 'TUR-2289']);
});

test('K-A: sahibi silinmis il (Hatay) olagan bir ille (Aydin) birlikte; unheld il basina, Hatay sonra TUR\'a geri verilir', () => {
  const hatayF = byId('TUR', 'TUR-2289');
  const aydinF = byId('TUR', 'TUR-2229');
  const hatay = prov(hatayF);
  const aydin = prov(aydinF);
  // Hatay yeni devlete verilir, devlet ogesi silinir: Hatay hicbir tarafin topraginda degil
  const r0 = M.transferProvinces({ provinces: [hatay], sides: BASE_SIDES, receiver: { key: 'new', geom: null } });
  assert.ok(r0.ok);
  const sides = apply(BASE_SIDES, r0, 'new').filter((s) => s.key !== 'new');
  const syr = sides.find((s) => s.key === 'SYR');
  // unheld yokken (ya da yalniz Aydin icin) Hatay alinamaz: butunuyle ret, Aydin da tasinmaz
  for (const unheld of [false, [], ['TUR-2229']]) {
    const r = M.transferProvinces({ provinces: [hatay, aydin], sides, receiver: syr, unheld });
    assert.equal(r.ok, false, JSON.stringify(unheld));
    assert.equal(r.why, 'nogiver');
    assert.deepEqual(r.failed, [{ code: 'TUR-2289', why: 'nogiver' }]);
  }
  // unheld yalniz Hatay icin: Hatay tamamen eklenir, Aydin TUR'dan alinir
  const r1 = M.transferProvinces({ provinces: [hatay, aydin], sides, receiver: syr, unheld: ['TUR-2289'] });
  assert.ok(r1.ok, `${r1.why} ${JSON.stringify(r1.failed || r1.check)}`);
  assert.deepEqual(r1.givers.map((g) => g.key), ['TUR'], 'yalniz Aydin\'in veren\'i');
  assert.deepEqual(r1.moved.slice().sort(), ['TUR-2229', 'TUR-2289']);
  for (const f of [hatayF, aydinF]) {
    assert.ok(heldIn(r1.receiverGeom, f) >= areaOf(f.geometry) * 0.99, `${f.id} SYR'de`);
  }
  const s1 = apply(sides, r1, 'SYR');
  // Hatay artik SYR'de: TUR'a geri verilir (unheld gerekmez)
  const tur1 = s1.find((s) => s.key === 'TUR');
  const back = M.transferProvinces({ provinces: [hatay], sides: s1, receiver: tur1 });
  verify('Hatay SYR -> TUR', s1, back, 'TUR', [hatay], { direct: true });
  assert.deepEqual(back.givers.map((g) => g.key), ['SYR']);
  assert.ok(heldIn(back.receiverGeom, hatayF) >= areaOf(hatayF.geometry) * 0.99);
  // geriye uyum: unheld true butun secili illere uygulanir
  const r2 = M.transferProvinces({ provinces: [hatay], sides, receiver: sides.find((s) => s.key === 'TUR'), unheld: true });
  assert.ok(r2.ok);
});

// ---------------------------------------------------------------- duzeltme 3: delik esigi (dogrulama K-C, P2)

test('K-C: Vatikan deligi (ITA icinde, ITA-5422\'de yaklasik 9.200 m2) il aktarmada yutulmaz; geri verince de', () => {
  const vat = BASE_SIDES.find((s) => s.key === 'VAT');
  const rome = byId('ITA', 'ITA-5422');
  assert.ok(vat && rome, 'VAT ve ITA-5422');
  const vatArea = areaOf(vat.geom);
  assert.ok(vatArea > 1 && vatArea < M.CRUMB_M2, `VAT ${vatArea} m2 (0,05 km2 alti delik)`);
  for (const to of ['new', 'FRA', 'SMR']) {
    const recv = to === 'new' ? { key: 'new', geom: null } : BASE_SIDES.find((s) => s.key === to);
    const res = M.transferProvinces({ provinces: [prov(rome)], sides: BASE_SIDES, receiver: recv });
    assert.ok(res.ok, `${to}: ${res.why}`);
    assert.ok(inter(res.receiverGeom, vat.geom) <= 1, `${to}: alici Vatikan'i yuttu (${inter(res.receiverGeom, vat.geom)} m2)`);
    const s1 = apply(BASE_SIDES, res, to);
    const back = M.transferProvinces({ provinces: [prov(rome)], sides: s1, receiver: s1.find((s) => s.key === 'ITA') });
    assert.ok(back.ok, `${to} geri: ${back.why}`);
    assert.ok(inter(back.receiverGeom, vat.geom) <= 1, `${to} geri: Italya Vatikan'i yuttu (${inter(back.receiverGeom, vat.geom)} m2)`);
  }
});

// ---------------------------------------------------------------- dogrulama 3: kendi parcalari ortusen il, verensiz illerin alani

// Bir geometrinin kendi parcalari arasindaki ortusme (m2)
function selfOverlap(g) {
  const ps = M.polygonsOf(g);
  const bb = ps.map((p) => T.bbox(T.polygon(p)));
  let ov = 0;
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const a = bb[i]; const b = bb[j];
      if (!(a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1])) continue;
      const x = T.intersect(T.featureCollection([T.polygon(ps[i]), T.polygon(ps[j])]));
      if (x) ov += T.area(x);
    }
  }
  return ov;
}

test('dogrulama 3 K-1: kendi parcalari ortusen il (Sind, Para, Tabuk) ileri ve geri; alicida ic ortusme yok, veren basa doner', () => {
  // veride 11 ilin kendi parcalari ortusur; parcali alici birlesimi (K3 hizi) onlari ayni setin obur parcasiyla birlestirmeli
  for (const [code, from, to] of [['PAK-1114', 'PAK', 'IND'], ['BRA-594', 'BRA', 'SUR'], ['SAU-848', 'SAU', 'JOR']]) {
    const f = byId(from, code);
    const p = [prov(f)];
    const g0 = BASE_SIDES.find((s) => s.key === from).geom;
    const r1 = M.transferProvinces({ provinces: p, sides: BASE_SIDES, receiver: BASE_SIDES.find((s) => s.key === to) });
    assert.ok(r1.ok, `${code} ileri: ${r1.why}`);
    assert.ok(selfOverlap(r1.receiverGeom) <= 1, `${code} ileri: alicida ic ortusme ${selfOverlap(r1.receiverGeom)} m2`);
    const s1 = apply(BASE_SIDES, r1, to);
    const r2 = M.transferProvinces({ provinces: p, sides: s1, receiver: s1.find((s) => s.key === from) });
    assert.ok(r2.ok, `${code} geri: ${r2.why}`);
    assert.ok(Math.abs(areaOf(r2.receiverGeom) - areaOf(g0)) <= M.AREA_TOL_M2, `${code} geri: alan farki ${areaOf(r2.receiverGeom) - areaOf(g0)} m2`);
    assert.equal(partsOf(r2.receiverGeom), partsOf(g0), `${code} geri: parca sayisi`);
    assert.ok(selfOverlap(r2.receiverGeom) <= 1, `${code} geri: ic ortusme`);
  }
});

test('dogrulama 3 K-2: sahibi silinmis birden cok il (kendini kesen halkali Kuba illeri) birlikte kucuk aliciya verilir', () => {
  const codes = ['CUB-1322', 'CUB-1319', 'CUB-1320'];
  const ps = codes.map((c) => prov(byId('CUB', c)));
  const r1 = M.transferProvinces({ provinces: ps, sides: BASE_SIDES, receiver: { key: 'new', geom: null } });
  assert.ok(r1.ok, r1.why);
  const sides = apply(BASE_SIDES, r1, 'new').filter((s) => s.key !== 'new');
  for (const to of ['JAM', 'BHS', 'CYM']) {
    const r = M.transferProvinces({ provinces: ps, sides, receiver: sides.find((s) => s.key === to), unheld: codes });
    assert.ok(r.ok, `${to}: ${r.why} ${JSON.stringify(r.check || '')}`);
    assert.deepEqual([...r.unheld].sort(), [...codes].sort());
  }
  const r = M.transferProvinces({ provinces: ps, sides, receiver: { key: 'new', geom: null }, unheld: codes });
  assert.ok(r.ok, `yeni devlet: ${r.why}`);
});

test('dogrulama 4: verensiz il alicida eksiksiz (alan ve parca); cok adali il (KIR-X0) ve cok parcali il (GRL-2740) yeni devlete', () => {
  for (const [code, a3] of [['KIR-X0', 'KIR'], ['GRL-2740', 'GRL'], ['CUB-1319', 'CUB']]) {
    const p = [prov(byId(a3, code))];
    const r1 = M.transferProvinces({ provinces: p, sides: BASE_SIDES, receiver: { key: 'new', geom: null } });
    assert.ok(r1.ok, `${code} ilk: ${r1.why}`);
    const sides = apply(BASE_SIDES, r1, 'new').filter((s) => s.key !== 'new');
    const r = M.transferProvinces({ provinces: p, sides, receiver: { key: 'new', geom: null }, unheld: [code] });
    assert.ok(r.ok, `${code}: ${r.why}`);
    // ilin polyclip ile normallestirilmis hali ile alici ayni alan ve parca sayisinda; alicida ic ortusme yok
    const norm = T.union(T.featureCollection([T.feature(p[0].geom), T.feature(p[0].geom)]));
    assert.ok(Math.abs(areaOf(r.receiverGeom) - T.area(norm)) <= M.AREA_TOL_M2, `${code}: alan ${areaOf(r.receiverGeom)} / ${T.area(norm)}`);
    assert.equal(partsOf(r.receiverGeom), M.polygonsOf(norm.geometry).length, `${code}: parca sayisi`);
    assert.ok(selfOverlap(r.receiverGeom) <= 1, `${code}: ic ortusme`);
  }
});

test('dogrulama 4: tek illi ulke (FRO, PCN) il gidip gelince birebir doner', () => {
  for (const [code, a3, to] of [['FRO-1443', 'FRO', 'ISL']]) {
    const p = [prov(byId(a3, code))];
    const g0 = BASE_SIDES.find((s) => s.key === a3).geom;
    const r1 = M.transferProvinces({ provinces: p, sides: BASE_SIDES, receiver: BASE_SIDES.find((s) => s.key === to) });
    assert.ok(r1.ok, r1.why);
    const s1 = apply(BASE_SIDES, r1, to);
    const r2 = M.transferProvinces({ provinces: p, sides: s1, receiver: { key: a3, geom: null }, unheld: [code] });
    assert.ok(r2.ok, r2.why);
    assert.ok(Math.abs(areaOf(r2.receiverGeom) - areaOf(g0)) <= M.AREA_TOL_M2, `${code}: alan`);
    assert.equal(partsOf(r2.receiverGeom), partsOf(g0), `${code}: parca`);
  }
  const pcn = byId('PCN', 'PCN-X0') || provincesOf('PCN')[0];
  const r1 = M.transferProvinces({ provinces: [prov(pcn)], sides: BASE_SIDES, receiver: { key: 'new', geom: null } });
  assert.ok(r1.ok, r1.why);
  const g0 = BASE_SIDES.find((s) => s.key === 'PCN').geom;
  assert.ok(Math.abs(areaOf(r1.receiverGeom) - areaOf(g0)) <= M.AREA_TOL_M2, 'PCN alan');
  assert.equal(partsOf(r1.receiverGeom), partsOf(g0), 'PCN parca');
});
