// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v26 4 (cephe hizi, kol 4). Birlik sayilari ve
// catisma soyut oyun puanidir. Sinananlar: yeni arazi modulu 007d4fc'nin donmus kopyasiyla (test/fixtures/arazi-taban-007d4fc)
// bayt bayt ayni veriyi verir (cift, nokta, uzak cift, kentsel sinir, ag yok); readyReport ayni arazi nesnesini yeniden dizmez.
// 120 x 120 yakin cephenin arazi adimi sure siniri (4.4) v34'ten beri test/basarim/v26-cephe-basarim.test.js'te (seri asama).
// Ag yok: dosemeler tools/cephe-hiz.mjs'in belirlenimci sahte fetch'iyle uretilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTerrain } from '../../server/terrain.js';
import { terrainForBattle } from '../../server/battle-terrain.js';
import { readyReport } from '../../server/war-runner.js';
import * as taban from '../fixtures/arazi-taban-007d4fc/terrain.js';
import * as tabanBt from '../fixtures/arazi-taban-007d4fc/battle-terrain.js';
// SPEC-v27 2.1: ulke sorgusunun cevabi artik yalniz noktaya bagli (eski onbellek hucreye ilk gelen noktanin cevabini verirdi). Su
// sorgusu gecen karsilastirmalar 2a8b957'nin onbelleksiz kopyasiyla yapilir; oteki her sey 007d4fc ile ayni kaldi
import * as taban27 from '../fixtures/arazi-taban-2a8b957/terrain.js';
import { cepheKur, sahteFetch, agYok } from '../../tools/cephe/cephe-hiz.mjs';
import { v45Rules } from '../yardimcilar/eski-denge.js';

// Belirlenimci rastgele (mulberry32)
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

const fetchImpl = sahteFetch();
const ikiz = (extra = {}) => [createTerrain({ fetchImpl, ...extra }), taban.createTerrain({ fetchImpl, placesPath: taban.PLACES_PATH, ...extra })];

// Kumeler: ova, dag, kiyi ve deniz (sahte yukseklik 44. boylamin dogusunu deniz yapar), yogun sehir, 180. meridyen, kutba yakin
const KUMELER = [
  [39.0, 35.0], [39.2, 43.95], [28.6, 77.2], [-33.9, 151.2], [64.1, -21.9], [0.1, 179.98], [84.9, 20], [-60.5, -45.1],
];
// Ayni kumeden iki nokta (uzun hat yuzlerce doseme ister); her 7. cift sifir uzaklik
function ciftUret(r, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const [lat, lng] = KUMELER[Math.floor(r() * KUMELER.length)];
    const at = () => ({ lat: Math.max(-90, Math.min(90, lat + (r() - 0.5) * 0.3)), lng: lng + (r() - 0.5) * 0.3 });
    const a = at();
    out.push([a, i % 7 === 0 ? { ...a } : at()]);
  }
  return out;
}

test('SPEC-v26 4.2: pairTerrain, pointTerrain ve farPair 007d4fc (onbelleksiz ulke sorgusu, SPEC-v27 2.1) ile bayt bayt ayni (rastgele 600 cift, kenar durumlar)', async () => {
  const [Y] = ikiz();
  const E = taban27.createTerrain({ fetchImpl, placesPath: taban27.PLACES_PATH });
  const ciftler = ciftUret(rng(26), 600);
  ciftler.push(
    [{ lat: 0.1, lng: 179.99 }, { lat: 0.12, lng: -179.99 }], // 180. meridyen
    [{ lat: 85.04, lng: 20 }, { lat: 85.2, lng: 20.1 }], // Mercator siniri
    [{ lat: 90, lng: 0 }, { lat: 89.95, lng: 10 }], // kutup
    [{ lat: 39, lng: 35 }, { lat: 39, lng: 395 }], // 360 derece kaymis boylam
    [{ lat: 39, lng: 35 }, { lat: NaN, lng: 35 }], [{ lat: 91, lng: 0 }, { lat: 39, lng: 35 }], // gecersiz nokta
  );
  for (const [a, b] of ciftler) {
    const [y, e] = [await Y.pairTerrain(a, b), await E.pairTerrain(a, b)];
    assert.equal(JSON.stringify(y), JSON.stringify(e), `${JSON.stringify(a)} ${JSON.stringify(b)}`);
    const [ya, ea] = [await Y.pointTerrain(a), await E.pointTerrain(a)];
    assert.equal(JSON.stringify(ya), JSON.stringify(ea));
    const [yb, eb] = [await Y.pointTerrain(b), await E.pointTerrain(b)];
    assert.equal(JSON.stringify(Y.farPair(a, b, ya, yb)), JSON.stringify(E.farPair(a, b, ea, eb)));
  }
});

test('SPEC-v26 4.2: ag yokken de ayni (gercek sehir listesi, kentsel bilgisi yereldir)', async () => {
  const [Y, E] = ikiz({ fetchImpl: agYok });
  for (const [a, b] of ciftUret(rng(7), 200)) {
    assert.equal(JSON.stringify(await Y.pairTerrain(a, b)), JSON.stringify(await E.pairTerrain(a, b)));
    assert.equal(JSON.stringify(await Y.pointTerrain(a)), JSON.stringify(await E.pointTerrain(a)));
  }
});

test('SPEC-v26 4.2: kentsel sinir: 8 km cizgisinin iki yaninda, her yonde ve kutba yakin ayni karar', async () => {
  const cities = [{ lat: 39, lng: 35 }, { lat: 80, lng: 10 }, { lat: -89.95, lng: 0 }, { lat: NaN, lng: 1 }, { lat: 0, lng: 179.99 }];
  const [Y, E] = ikiz({ cities, fetchImpl: agYok });
  const kmLat = 180 / Math.PI / 6371;
  let farkli = 0;
  let kentsel = 0;
  for (const c of cities.filter((x) => Number.isFinite(x.lat))) {
    for (let k = 0; k < 64; k++) {
      const yon = (k * Math.PI) / 32;
      for (const km of [7.9, 7.999, 7.99999, 8, 8.00001, 8.001, 8.1]) {
        const lat = c.lat + Math.cos(yon) * km * kmLat;
        const lng = c.lng + (Math.sin(yon) * km * kmLat) / Math.max(0.01, Math.cos((c.lat * Math.PI) / 180));
        if (Math.abs(lat) > 90) continue;
        const q = { lat, lng };
        const [y, e] = [await Y.pointTerrain(q), await E.pointTerrain(q)];
        if (y.urban !== e.urban) farkli += 1;
        if (e.urban) kentsel += 1;
      }
    }
  }
  assert.equal(farkli, 0);
  assert.ok(kentsel > 100, `${kentsel}`);
});

// 120 x 120, 7 km (v25 dogrulama-sayi-2 bolum 5): sahte dosemeler once bellege alinir
async function cephe(aralik = 0.08) {
  const { s, op, ops } = await cepheKur({ aralik });
  const sides = ops.battleSides(s, op);
  const T = createTerrain({ fetchImpl });
  const helpers = { farPair: T.farPair, pointTerrain: T.pointTerrain, pairMany: T.pairMany, unitTypes: s.unitTypes };
  await terrainForBattle({ a: sides.a.slice(0, 2), b: sides.b.slice(0, 2) }, T.pairTerrain, 15000, helpers);
  return { s, op, sides, T, helpers };
}

// v34: SPEC-v26 4.4 (arazi adimi sure siniri) test/basarim/v26-cephe-basarim.test.js'te; npm test'in ikinci, seri asamasinda
// kosar (paralel takimin yukunde dusme adayiydi).

// Ciftlerin bitis sirasi doseme yuklemesine baglidir (007d4fc'de de): motor ve sunucu anahtar sirasini okumaz, karsilastirma sirali
const sirali = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));

test('SPEC-v26 4.2: 120 x 120 yakin cephenin ilk 400 cifti 007d4fc ile ayni (anahtarlar ve degerler)', async () => {
  const { sides, T, helpers } = await cephe(0.15);
  const E = taban.createTerrain({ fetchImpl, placesPath: taban.PLACES_PATH });
  const a = sides.a.slice(0, 20);
  const b = sides.b.slice(0, 20);
  const y = await terrainForBattle({ a, b }, T.pairTerrain, 60000, helpers);
  const e = await tabanBt.terrainForBattle({ a, b }, E.pairTerrain, 60000, { farPair: E.farPair, pointTerrain: E.pointTerrain, unitTypes: helpers.unitTypes });
  assert.equal(Object.keys(y).length, 400);
  assert.equal(sirali(y), sirali(e));
});

test('SPEC-v26 4.5: readyReport ayni arazi nesnesini yeniden dizmez; icerigi ayni yeni nesne gecer, farkli icerik reddedilir', () => {
  let dizildi = 0;
  const olcen = (obj) => new Proxy(obj, { ownKeys(t) { dizildi += 1; return Reflect.ownKeys(t); } });
  const terrain = olcen({ 'a|b': { available: true, distanceKm: 3 } });
  const input = { sides: [{ key: 'A', units: [{ itemId: 'a' }] }], terrain, seed: 1 };
  const report = { ok: 1 };
  const sim = readyReport(input, report);
  assert.equal(sim({ ...input, sides: [{ key: 'A', units: [{ itemId: 'a' }] }] }), report);
  assert.equal(dizildi, 0, 'ayni arazi nesnesi dizilmedi');
  assert.deepEqual(sim({ ...input, terrain: { 'a|b': { available: true, distanceKm: 3 } } }), report, 'icerigi ayni kopya gecer');
  assert.throws(() => sim({ ...input, terrain: { 'a|b': { available: true, distanceKm: 4 } } }), /Harita değişti/);
  assert.throws(() => sim({ ...input, seed: 2 }), /Harita değişti/);
  assert.throws(() => sim({ ...input, terrain: undefined }), /Harita değişti/);
});

test('SPEC-v26 4.3: isci yolu (pairMany) 40 x 40 yakin cephede 007d4fc (onbelleksiz ulke sorgusu) ile ayni; ag yokken ve kiyida (su sorgusu) da ayni', async () => {
  const { cepheKur: kur } = await import('../../tools/cephe/cephe-hiz.mjs');
  for (const [ad, extra, yer] of [['ova', {}, {}], ['ag yok', { fetchImpl: agYok }, {}], ['kiyi', {}, { boylam: 49.4, enlem: 40.0 }]]) {
    const { s, op, ops } = await kur({ aralik: 0.15, parca: 40, ...yer });
    const sides = ops.battleSides(s, op);
    const T = createTerrain({ fetchImpl, ...extra });
    const E = taban27.createTerrain({ fetchImpl, placesPath: taban27.PLACES_PATH, ...extra });
    let coklu = 0;
    const many = (list, o) => { const r = T.pairMany(list, o); if (r) coklu += list.length; return r; };
    const y = await terrainForBattle(sides, T.pairTerrain, 60000, { farPair: T.farPair, pointTerrain: T.pointTerrain, pairMany: many, unitTypes: s.unitTypes });
    const e = await tabanBt.terrainForBattle(sides, E.pairTerrain, 60000, { farPair: E.farPair, pointTerrain: E.pointTerrain, unitTypes: s.unitTypes });
    assert.ok(coklu >= 1000, `${ad}: isci yolu kullanildi (${coklu})`);
    assert.equal(Object.keys(y).length, 1600, ad);
    assert.equal(sirali(y), sirali(e), ad);
    if (ad === 'kiyi') assert.ok(Object.values(y).some((x) => x.waterA || x.waterB), 'kiyi senaryosunda su var');
  }
});

test('SPEC-v26 4.5: 120 x 120 raporunu yazan battle:simulate adimi 100 ms altinda (en iyi 3 deneme, hazir rapor ve sivil tahmini ile)', async () => {
  const fs = await import('node:fs');
  const civil = await import('../../shared/civil.js');
  const { parsePlaces } = await import('../../server/realtime.js');
  const { simulateBattle } = await import('../../shared/combat.js');
  const { applyOp } = await import('../../server/ops.js');
  const places = parsePlaces(JSON.parse(fs.readFileSync(new URL('../../public/data/places.json', import.meta.url), 'utf8')));
  const { s, op, sides, T, helpers } = await cephe();
  const terrain = await terrainForBattle(sides, T.pairTerrain, 15000, helpers);
  const { battleInput } = await import('../../server/ops.js');
  const input = battleInput(s, op, sides, { terrain });
  const report = simulateBattle(input);
  const admin = s.profiles.find((p) => p.role === 'admin');
  let best = Infinity;
  // Tam takimda dosyalar paralel kosar; anlik yuk bir olcum penceresini bozabilir. Sinir ayni (100 ms): pencere asarsa
  // kisa bir aradan sonra yeniden olculur, en cok uc pencere (her biri en iyi 3 deneme).
  for (let pencere = 0; pencere < 3 && best >= 100; pencere++) {
    if (pencere) await new Promise((r) => setTimeout(r, 1500));
    for (let k = 0; k < 3; k++) {
      const s2 = structuredClone(s);
      const ctx = { terrain, simulate: readyReport(input, structuredClone(report)), civil: { civilianEstimate: civil.civilianEstimate, newsText: civil.newsText, places } };
      const t0 = performance.now();
      const res = applyOp(s2, s2.profiles.find((p) => p.id === admin.id), { ...op }, ctx);
      best = Math.min(best, performance.now() - t0);
      assert.ok(res.data.battle.id);
    }
  }
  assert.ok(best < 100, `battle:simulate ${Math.round(best)} ms`);
});

// SPEC-v26 4.5: placeNear yalniz 100 km icindeki yerlesimleri ozgun sirayla olcer. Yerlesim tablosu (7.342 kayit) her hedefte bastan olculmez
test('SPEC-v26 4.5: placeCandidates bant icindeki ve 100 km icindeki her yerlesimi ozgun sirayla verir, 103 km otesini ve bant disini vermez; 39. enlemde 100den az', async () => {
  const fs = await import('node:fs');
  const civil = await import('../../shared/civil.js');
  const { parsePlaces } = await import('../../server/realtime.js');
  const places = parsePlaces(JSON.parse(fs.readFileSync(new URL('../../public/data/places.json', import.meta.url), 'utf8')));
  assert.equal(typeof civil.placeCandidates, 'function');
  const list = civil.placeList(places);
  const r = rng(45);
  const noktalar = [{ lat: 39, lng: 35 }, { lat: 90, lng: 0 }, { lat: -90, lng: 0 }, { lat: NaN, lng: 0 }, { lat: Infinity, lng: 0 }];
  for (let i = 0; i < 200; i++) noktalar.push({ lat: (r() - 0.5) * 180, lng: (r() - 0.5) * 360 });
  for (const p of list.slice(0, 60)) noktalar.push({ lat: p.lat + 1.5, lng: p.lng }, { lat: p.lat - 1.5, lng: p.lng }); // bandin tam siniri
  const { haversineKm } = await import('../../shared/combat.js');
  for (const q of noktalar) {
    const bant = (i) => !(Math.abs(list[i].lat - q.lat) > 1.5);
    const aday = Array.from(civil.placeCandidates(q, places));
    assert.deepEqual(aday, [...aday].sort((x, y) => x - y), 'ozgun sira');
    const kume = new Set(aday);
    list.forEach((p, i) => {
      if (bant(i) && haversineKm(q, p) <= 100) assert.ok(kume.has(i), `${JSON.stringify(q)} ${i}`);
    });
    if (!Number.isFinite(q.lat)) assert.deepEqual(aday, Array.from(list.keys()).filter(bant));
    else for (const i of aday) assert.ok(bant(i) && haversineKm(q, list[i]) <= 103, `${JSON.stringify(q)} ${i}`);
  }
  assert.ok(civil.placeCandidates({ lat: 39, lng: 35 }, places).length < 100);
});

test('SPEC-v26 4.5: placeNear ve civilianEstimate 007d4fc ile ayni (gercek tablo, cift kayitli esitlik, 120 x 120 raporu)', async () => {
  const fs = await import('node:fs');
  const civil = await import('../../shared/civil.js');
  const eski = await import('../fixtures/arazi-taban-007d4fc/civil.js');
  const { parsePlaces } = await import('../../server/realtime.js');
  const places = parsePlaces(JSON.parse(fs.readFileSync(new URL('../../public/data/places.json', import.meta.url), 'utf8')));
  const r = rng(46);
  const list = civil.placeList(places);
  // ayni konumda iki kayit, ayni nufus: esitlikte ilk gelen kalir
  const ikiz = [{ name: 'A', lat: 39, lng: 35, pop: 200000 }, { name: 'B', lat: 39, lng: 35, pop: 200000 }, { name: 'C', lat: 38.99, lng: 35, pop: 50 }];
  const noktalar = [];
  for (let i = 0; i < 400; i++) {
    const p = list[Math.floor(r() * list.length)];
    noktalar.push({ lat: p.lat + (r() - 0.5) * 0.8, lng: p.lng + (r() - 0.5) * 0.8 });
  }
  noktalar.push({ lat: NaN, lng: 1 }, { lat: 89.9, lng: 0 }, { lat: 39, lng: 35 }, { lat: 39.2, lng: 35.1 });
  for (const q of noktalar) {
    assert.equal(JSON.stringify(civil.placeNear(q, places)), JSON.stringify(eski.placeNear(q, places)), JSON.stringify(q));
    assert.equal(JSON.stringify(civil.placeNear(q, ikiz)), JSON.stringify(eski.placeNear(q, ikiz)));
  }
  const { s, op, sides, T, helpers } = await cephe();
  v45Rules(s); // eski sivil tahmin kurali (SPEC-v46 SA-05 oncesi)
  const terrain = await terrainForBattle(sides, T.pairTerrain, 15000, helpers);
  const { battleInput } = await import('../../server/ops.js');
  const { simulateBattle } = await import('../../shared/combat.js');
  const report = simulateBattle(battleInput(s, op, sides, { terrain }));
  // ikonlarin yarisi kentsel sayilir (39 K 35 D yakininda 30 km icinde buyuk yerlesim yok): kayip satirlari cikar
  const terrainUrban = Object.fromEntries(s.items.filter((_, i) => i % 2 === 0).map((it) => [it.id, true]));
  const arg = { report, items: s.items, places, balance: s.balance, terrainUrban, terrainWater: {}, unitTypes: s.unitTypes };
  const y = civil.civilianEstimate(arg);
  assert.ok(y.length > 0);
  assert.equal(JSON.stringify(y), JSON.stringify(eski.civilianEstimate(arg)));
  // Deniz satirlari (atSea), satirsiz birim (birlik listesine bakilir), iki yanda birden gorunen ikon, vurus kipi, dizi olmayan units
  const deniz = structuredClone(report);
  deniz.sides.forEach((side, si) => side.units.forEach((u, i) => {
    if (i % 3 === 0) u.lines.forEach((l) => { l.category = 'warship'; });
    if (i % 3 === 1) u.lines.forEach((l, j) => { if (j % 2) l.category = 'submarine'; });
    if (i % 5 === 0) u.lines = [];
    if (si === 1 && i % 7 === 0) { // ayni ikon A yaninda da: satirlari farkli (hepsi gemi), iki yanin satirlari birlikte okunur
      const k = structuredClone(u);
      k.lines = (k.lines.length ? k.lines : [{ before: 3, category: 'tank' }]).map((l) => ({ ...l, before: Math.max(1, l.before), category: 'warship' }));
      deniz.sides[0].units.push(k);
    }
  }));
  const turler = structuredClone(s.unitTypes);
  turler[0].category = 'warship';
  const yesil = { ...arg, unitTypes: turler, terrainWater: Object.fromEntries(s.items.filter((_, i) => i % 11 === 0).map((it) => [it.id, true])) };
  const bozuk = structuredClone(report);
  bozuk.sides[1].units = Object.fromEntries(bozuk.sides[1].units.map((u, i) => [i, u]));
  let satir = 0;
  for (const r2 of [deniz, { ...deniz, mode: 'strike' }, { ...report, sides: [] }, bozuk]) {
    const g = { ...yesil, report: r2 };
    let yy;
    let ee;
    try { yy = JSON.stringify(civil.civilianEstimate(g)); } catch (e) { yy = `hata ${e.message}`; }
    try { ee = JSON.stringify(eski.civilianEstimate(g)); } catch (e) { ee = `hata ${e.message}`; }
    assert.equal(yy, ee);
    satir += yy.length;
  }
  assert.ok(satir > 1000);
});
