// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v27 2 (kiyi cephesi ve ulke sorgusu). Birlik sayilari
// ve catisma soyut oyun puanidir. Sinananlar: ulke sorgusunun cevabi yalniz noktanin kendisine baglidir (sorgu sirasi ve daha once
// kosan catismalar sonucu degistirmez) ve tam nokta-poligon sorgusuyla (eski kodun onbelleksiz hali) ayni; su sorgusu gereken
// ciftler de iscide hesaplanir (kiyi, 81 enlem, 180. meridyen). Su iceren 120 x 120 cephenin arazi adimi sure siniri (2.5) v34'ten
// beri test/basarim/v27-kiyi-basarim.test.js'te (seri asama).
// Ag yok: dosemeler tools/cephe-hiz.mjs'in belirlenimci sahte fetch'iyle uretilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as terrainMod from '../../server/terrain.js';
import { terrainForBattle } from '../../server/battle-terrain.js';
import { cepheKur, sahteFetch, alcakYukseklik } from '../../tools/cephe/cephe-hiz.mjs';
import { v45Rules } from '../yardimcilar/eski-denge.js';

const { createTerrain } = terrainMod;
const GEO = JSON.parse(fs.readFileSync(new URL('../../public/data/countries-50m.geojson', import.meta.url), 'utf8'));

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Basvuru: 2a8b957'nin insideCountry'si onbelleksiz (her sorgu butun parcalar, cift-tek kurali). Bu dosyadaki tek dogru tanim budur
function tamSorgu(geo) {
  const parts = [];
  for (const f of geo.features) {
    const g = f.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const rings of polys) {
      let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [x, y] of rings[0]) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
      parts.push({ w, s, e, n, rings });
    }
  }
  const insidePart = (rings, x, y) => {
    let inside = false;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  };
  return (p) => {
    const x = ((((p.lng + 180) % 360) + 360) % 360) - 180;
    const y = p.lat;
    return parts.some((c) => x >= c.w && x <= c.e && y >= c.s && y <= c.n && insidePart(c.rings, x, y));
  };
}
const tam = tamSorgu(GEO);

// Bogaz'da ayni 0,001 derecelik hucreye dusen kara ve deniz noktasi ciftleri (eski onbellek birinin cevabini otekine verirdi)
function karisikHucreler(s, n, w, e) {
  const out = [];
  const key = (p) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;
  for (let la = s; la < n; la += 0.001) {
    for (let lo = w; lo < e; lo += 0.001) {
      const pts = [];
      for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) pts.push({ lat: la + 0.0001 * (2 * a + 0.5), lng: lo + 0.0001 * (2 * b + 0.5) });
      const k0 = key(pts[12]);
      const ayni = pts.filter((p) => key(p) === k0);
      const kara = ayni.find((p) => tam(p));
      const deniz = ayni.find((p) => !tam(p));
      if (kara && deniz) out.push([kara, deniz]);
    }
  }
  return out;
}

test('SPEC-v27 2.1: ulke sorgusu disa acik ve tam sorguyla ayni (rastgele, kiyi, kose, kenar, meridyen, kutup, gecersiz)', () => {
  assert.equal(typeof terrainMod.countryLookup, 'function', 'countryLookup disa acik');
  const inside = terrainMod.countryLookup(GEO);
  const r = rng(27);
  const noktalar = [];
  for (let i = 0; i < 20000; i++) noktalar.push({ lat: (r() - 0.5) * 180, lng: (r() - 0.5) * 360 });
  // Koseler ve kenarlar: rastgele 4.000 kose, kosenin kendisi, iki kose arasinin ortasi ve 1e-12 ile 1e-3 derece komsulari
  const koseler = [];
  for (const f of GEO.features) {
    const g = f.geometry;
    for (const rings of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) for (const ring of rings) for (let i = 0; i + 1 < ring.length; i++) koseler.push([ring[i], ring[i + 1]]);
  }
  for (let i = 0; i < 4000; i++) {
    const [[x1, y1], [x2, y2]] = koseler[Math.floor(r() * koseler.length)];
    noktalar.push({ lat: y1, lng: x1 }, { lat: (y1 + y2) / 2, lng: (x1 + x2) / 2 }, { lat: y1, lng: x2 }, { lat: y2, lng: x1 });
    for (const d of [1e-12, 1e-9, 1e-7, 1e-5, 1e-3]) noktalar.push({ lat: y1 + (r() - 0.5) * d, lng: x1 + (r() - 0.5) * d });
  }
  // Hucre sinirlari (LAND_CELL_DEG katlari ve 1e-13 komsulari), 180. meridyen, kutup, Mercator disi ve gecersiz
  const c = terrainMod.LAND_CELL_DEG;
  for (let i = 0; i < 4000; i++) noktalar.push({ lat: Math.round(((r() - 0.5) * 180) / c) * c + (i % 5 === 0 ? 1e-13 : 0), lng: Math.round(((r() - 0.5) * 360) / c) * c + (i % 3 - 1) * 1e-13 });
  for (let i = 0; i < 4000; i++) { // Bogaz ve Norvec kiyisinda hucre sinirlari
    const [la, lo] = i % 2 ? [41.05, 29.03] : [61.1, 5.5];
    noktalar.push({ lat: Math.round((la + (r() - 0.5) * 0.4) / c) * c + (r() - 0.5) * 1e-12, lng: lo + (r() - 0.5) * 0.4 });
    noktalar.push({ lat: la + (r() - 0.5) * 0.4, lng: Math.round((lo + (r() - 0.5) * 0.4) / c) * c + (r() - 0.5) * 1e-12 });
  }
  noktalar.push({ lat: 90, lng: 0 }, { lat: -90, lng: 0 }, { lat: -89.9, lng: 179.99 }, { lat: -16.8, lng: 180 }, { lat: -16.8, lng: -180 },
    { lat: -16.8, lng: 179.999999999 }, { lat: 65.5, lng: -180.0000001 }, { lat: 41.05, lng: 389.03 }, { lat: 41.05, lng: -330.97 },
    { lat: 90.01, lng: 0 }, { lat: -91, lng: 0 }, { lat: NaN, lng: 0 }, { lat: 0, lng: NaN }, { lat: Infinity, lng: 0 }, { lat: 0, lng: Infinity });
  let farkli = 0;
  for (const p of noktalar) if (inside(p) !== tam(p)) farkli += 1;
  assert.equal(farkli, 0, `${farkli} / ${noktalar.length} nokta tam sorgudan farkli`);
  // Yapay veri: hucre sinirinin 2^-45 derece batisindaki dikey kenar, sinirin iki yanindaki en yakin noktalar (boylam cevrildikten sonra
  // 0 civarinda aralik 2^-43). Bicimi bozuk parca: ic halkasi dis halkanin kutusu disinda ama ayni hucrede (eski sorgu kutu disini hic saymaz)
  const sinir = 1 / 32;
  const yapay = { type: 'FeatureCollection', features: [
    { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[sinir - 2 ** -45, 10], [sinir - 2 ** -45, 11], [-1, 11], [-1, 10], [sinir - 2 ** -45, 10]]] } },
    { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[20, 20], [21, 20], [21, 21], [20, 21], [20, 20]], [[21.001, 20.5], [21.002, 20.5], [21.002, 20.6], [21.001, 20.6], [21.001, 20.5]]] } },
  ] };
  const yi = terrainMod.countryLookup(yapay);
  const yt = tamSorgu(yapay);
  for (const p of [{ lat: 10.5, lng: sinir - 2 ** -43 }, { lat: 10.5, lng: sinir - 2 ** -44 }, { lat: 10.5, lng: sinir }, { lat: 10.5, lng: sinir + 2 ** -43 }, { lat: 20.55, lng: 21.0015 }, { lat: 20.5, lng: 20.5 }]) {
    assert.equal(yi(p), yt(p), JSON.stringify(p));
  }
  assert.equal(yt({ lat: 10.5, lng: sinir - 2 ** -43 }), true);
  assert.equal(yt({ lat: 10.5, lng: sinir }), false);
  assert.equal(yt({ lat: 20.55, lng: 21.0015 }), false); // ic halka dis halkanin kutusu disinda: sayilmaz
});

test('SPEC-v27 2.1: sonuc sorgu sirasina bagli degil (yapay poligon: ayni hucrede kara ve deniz noktasi)', async () => {
  const geo = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[9, 39], [10.0002, 39], [10.0002, 41], [9, 41], [9, 39]]] } }] };
  const fetchImpl = sahteFetch(() => -5);
  const kara = { lat: 40.0004, lng: 10.0001 };
  const deniz = { lat: 40.0004, lng: 10.0003 };
  const T = createTerrain({ fetchImpl, countries: geo, cities: [] });
  assert.equal((await T.pointTerrain(deniz)).water, true);
  assert.equal((await T.pointTerrain(kara)).water, false, 'denizden sonra sorulan kara noktasi kara kalir');
  const U = createTerrain({ fetchImpl, countries: geo, cities: [] });
  assert.equal((await U.pointTerrain(kara)).water, false);
  assert.equal((await U.pointTerrain(deniz)).water, true, 'karadan sonra sorulan deniz noktasi deniz kalir');
});

test('SPEC-v27 2.1: Bogazda ayni hucredeki kara ve deniz noktalari hangi sirayla sorulursa sorulsun kendi cevabini alir', async () => {
  const ciftler = karisikHucreler(41.0, 41.2, 28.98, 29.12);
  assert.ok(ciftler.length > 100, `${ciftler.length}`);
  const T = createTerrain({ fetchImpl: sahteFetch(() => -5), cities: [] });
  let farkli = 0;
  for (const [kara, deniz] of ciftler) {
    const [ilk, ikinci] = farkli % 2 ? [kara, deniz] : [deniz, kara];
    const a = await T.pointTerrain(ilk);
    const b = await T.pointTerrain(ikinci);
    if (a.water !== !tam(ilk) || b.water !== !tam(ikinci)) farkli += 1;
  }
  assert.equal(farkli, 0, `${farkli} / ${ciftler.length} hucrede cevap sorgu sirasina bagli`);
});

const sirali = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));

// Catisma (arazi adimi): kur() senaryosu, T arazi ornegi. Donen sirali arazi verisi
async function catisma(T, kur) {
  const { s, op, ops } = await cepheKur(kur);
  const sides = ops.battleSides(s, op);
  const idx = new Map(s.items.map((it, i) => [it.id, `I${i}`])); // kimlikler her kurulumda rastgele: olusturma sirasina cevrilir
  const out = await terrainForBattle(sides, T.pairTerrain, 600000, { farPair: T.farPair, pointTerrain: T.pointTerrain, pairMany: T.pairMany, unitTypes: s.unitTypes });
  return JSON.stringify(Object.keys(out).map((k) => [k.split('|').map((x) => idx.get(x)).join('|'), out[k]]).sort((x, y) => (x[0] < y[0] ? -1 : 1)));
}

test('SPEC-v27 2.2: Bogazda ayni surecte catisma sirasi raporu degistirmez (A, B sonra A, araya buyuk catisma)', async () => {
  const fetchImpl = sahteFetch(alcakYukseklik);
  const A = { enlem: 41.05, boylam: 29.0, aralik: 0.06, parca: 16, birim: 300 };
  const B = { ...A, enlem: 41.0503, boylam: 29.0004 }; // 35 m kuzeydogusu: noktalari A'ninkilerle ayni hucrelere duser
  const buyuk = { ...A, enlem: 41.06, boylam: 29.01, aralik: 0.05, parca: 40 };
  const tek = await catisma(createTerrain({ fetchImpl }), A);
  const T1 = createTerrain({ fetchImpl });
  await catisma(T1, B);
  const sonra = await catisma(T1, A);
  const T2 = createTerrain({ fetchImpl });
  await catisma(T2, buyuk);
  await catisma(T2, B);
  const araya = await catisma(T2, A);
  assert.ok(tek.includes('"waterA":true') && tek.includes('"waterA":false'), 'senaryoda kara ve deniz var');
  assert.equal(sonra, tek, 'B sonra A');
  assert.equal(araya, tek, 'buyuk, B sonra A');
});

// pairMany sayaci (SPEC-v27 2.3): stats.isci iscide, stats.ana ana is parcaciginda hesaplanan cift
async function isciKos(kur, fetchImpl, n) {
  const { s, op, ops } = await cepheKur({ parca: n, ...kur });
  const sides = ops.battleSides(s, op);
  const pos = (it) => ({ lat: it.geometry.coordinates[1], lng: it.geometry.coordinates[0] });
  const list = sides.a.flatMap((x) => sides.b.map((y) => [pos(x), pos(y)]));
  const T = createTerrain({ fetchImpl });
  const stats = {};
  const res = T.pairMany(list, { stats });
  assert.ok(res, `${JSON.stringify(kur)}: isci yolu kabul etti`);
  const out = await res;
  const U = createTerrain({ fetchImpl }); // basvuru: ayni ciftler tek tek, ana is parcaciginda
  for (let i = 0; i < list.length; i += 37) assert.equal(JSON.stringify(out[i]), JSON.stringify(await U.pairTerrain(...list[i])), `${JSON.stringify(kur)} cift ${i}`);
  return { stats, out, list };
}

test('SPEC-v27 2.3: su sorgusu gereken ciftler iscide; 81 enlem ve 180. meridyen isci yolunda; sonuc ana is parcacigiyla ayni', async () => {
  const kiyi = await isciKos({ enlem: 40.0, boylam: 49.45, aralik: 0.08 }, sahteFetch(), 40);
  assert.equal(kiyi.stats.ana, 0, `kiyi: ana is parcaciginda ${kiyi.stats.ana}`);
  assert.equal(kiyi.stats.isci, 1600);
  assert.ok(kiyi.out.some((x) => x.waterA) && kiyi.out.some((x) => !x.waterA), 'kiyida kara ve deniz');
  const bogaz = await isciKos({ enlem: 41.05, boylam: 29.0, aralik: 0.06 }, sahteFetch(alcakYukseklik), 40);
  assert.equal(bogaz.stats.ana, 0, `bogaz: ana is parcaciginda ${bogaz.stats.ana}`);
  for (const [ad, kur] of [['81 enlem', { enlem: 81.0, boylam: 57.25, aralik: 0.3 }], ['180. meridyen', { enlem: -16.8, boylam: 179.96, aralik: 0.07 }],
    ['meridyen bati', { enlem: 52.0, boylam: -179.97, aralik: 0.11 }],
    ['meridyeni kesen', { enlem: -16.8, boylam: 179.97, aralik: -359.93 }]]) { // B ordusu -179,96'da (boylamlar sarili)
    const r = await isciKos(kur, sahteFetch(alcakYukseklik), 40);
    assert.equal(r.stats.ana, 0, `${ad}: ana is parcaciginda ${r.stats.ana}`);
  }
  // 81 enlemde 120 x 120: kutu PAIR_MANY_TILES'tan cok doseme ister (dosemeler kucuk), alan siniri icinde kabul edilir
  const kutup = await isciKos({ enlem: 81.0, boylam: 57.25, aralik: 0.3 }, sahteFetch(), 120);
  assert.ok(kutup.stats.doseme > terrainMod.PAIR_MANY_TILES, `81 enlem kutusu ${kutup.stats.doseme} doseme`);
  assert.equal(kutup.stats.ana, 0);
});

// v34: SPEC-v27 2.5 (arazi adimi sure siniri) test/basarim/v27-kiyi-basarim.test.js'te; npm test'in ikinci, seri asamasinda
// kosar (paralel takimin yuku 6 iscili adimi sinira yaklastiriyordu).

test('SPEC-v27 2.7: prepare motor iscideyken hesapladiklari (arazi isaretleri, deniz notlari, temiz rapor) raporu ve oturumu degistirmez', async () => {
  const { createWarRunner } = await import('../../server/war-runner.js');
  const { applyOp } = await import('../../server/ops.js');
  const combat = await import('../../shared/combat.js');
  const civil = await import('../../shared/civil.js');
  const { parsePlaces } = await import('../../server/realtime.js');
  const places = parsePlaces(JSON.parse(fs.readFileSync(new URL('../../public/data/places.json', import.meta.url), 'utf8')));
  const { s, op, ops } = await cepheKur({ enlem: 40.0, boylam: 49.45, aralik: 0.2, parca: 30, birim: 300 });
  v45Rules(s); // seaBlocks kapaliyken cikan sunucu notu sinaniyor
  // Karadaki ikonlarin bir kismi gemi satiri tasir: "Konum" deniz notu cikar (seaNotes)
  const admin0 = s.profiles.find((p) => p.role === 'admin');
  const gemi = ops.applyOp(s, admin0, { kind: 'unitType:create', unitType: { name: 'Gemi', category: 'warship' } }).data.unitType;
  for (const id of [...op.sideA.slice(0, 10), ...op.sideB.slice(0, 10)]) s.items.find((x) => x.id === id).forces.push({ typeId: gemi.id, count: 2 });
  const T = createTerrain({ fetchImpl: sahteFetch() });
  const engine = {
    simulateBattle: combat.simulateBattle, pairTerrain: T.pairTerrain, pathWater: T.pathWater, landRoute: T.landRoute,
    farPair: T.farPair, pointTerrain: T.pointTerrain, pairMany: T.pairMany,
  };
  const ctx = {};
  await createWarRunner().prepare({ s, sid: 'v27', op, ctx, war: engine, terrainForBattle });
  assert.ok(ctx.terrainMarks && ctx.terrainMarks.terrain === ctx.terrain, 'arazi isaretleri hazir');
  assert.ok(Object.keys(ctx.terrainMarks.terrainWater).length > 0, 'suda duran oge var');
  assert.ok(ctx.seaReady && Array.isArray(ctx.seaReady.notes) && ctx.seaReady.notes.length > 0, 'deniz notu var');
  assert.ok(ctx.normalized && ctx.normalized.report, 'temiz rapor hazir');
  ctx.civil = { civilianEstimate: civil.civilianEstimate, newsText: civil.newsText, places };
  const admin = s.profiles.find((p) => p.role === 'admin');
  const kos = (c) => {
    const s2 = structuredClone(s);
    const saat = Date.now;
    Date.now = () => 1795000000000;
    try {
      const res = applyOp(s2, s2.profiles.find((p) => p.id === admin.id), { ...op }, c);
      return { rapor: JSON.stringify(res.data.battle), oturum: JSON.stringify(s2) };
    } finally { Date.now = saat; }
  };
  const hazir = kos(ctx); // ilk cagri: readyReport ayni ham raporu verir, hazir temiz rapor kullanilir
  const yalin = { ...ctx };
  delete yalin.terrainMarks;
  delete yalin.seaReady;
  delete yalin.normalized;
  const bos = kos(yalin);
  assert.ok(hazir.rapor.includes('Arada deniz var') || hazir.rapor.includes('Konum:'), 'deniz notu rapora girdi');
  assert.equal(hazir.rapor, bos.rapor);
  assert.equal(hazir.oturum, bos.oturum);
});
