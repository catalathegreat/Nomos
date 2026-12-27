// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v27 2.9 (genis kume). Birlik sayilari ve catisma
// soyut oyun puanidir. Sinananlar: pairMany'nin kabul etmedigi buyuk kume (kutusu isci yolunun sinirini asan) bugunku seritlerde,
// en yakindan uzaga hesaplanir: dosemelerin istenme sirasi, sonuc ve sure dolunca hangi ciftlerin arazi alacagi tabanla (2a8b957
// onbelleksiz donmus kopyasi) ayni. Hizi PNG cozucusu ve bellekten dusen dosemelerin yedegi getirir: yedek yalniz ayni baytli
// dosemenin yeniden cozulmesini kaldirir, istek sirasina dokunmaz.
// Ag yok: dosemeler tools/cephe-hiz.mjs'in belirlenimci sahte fetch'iyle uretilir.
import { test } from 'node:test';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import * as terrainMod from '../../server/terrain.js';
import * as taban27 from '../fixtures/arazi-taban-2a8b957/terrain.js';
import { terrainForBattle, losReach } from '../../server/battle-terrain.js';
import { haversineKm } from '../../shared/combat.js';
import { cepheKur, sahteFetch, agYok, alcakYukseklik } from '../../tools/cephe/cephe-hiz.mjs';
import { bozukFetch } from '../../tools/cephe/cephe-esdeger.mjs';

const { createTerrain, decodePng } = terrainMod;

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

// Ham (filtreli) satirlardan PNG: filtre baytlari ve veri rastgele, kodlayicidan bagimsiz
function hamPng(width, height, channels, filtreOf, r) {
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = filtreOf(y);
    for (let i = 0; i < stride; i++) raw[y * (stride + 1) + 1 + i] = Math.floor(r() * 256);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = channels === 3 ? 2 : 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const pos = (it) => ({ lat: it.geometry.coordinates[1], lng: it.geometry.coordinates[0] });
const sir = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
const SAAT = Date.UTC(2026, 10, 28, 12, 0, 0); // donuk saat: ag hatasindan sonraki cevrimdisi pencere iki agacta ayni

// 81 enlemde 2,9 km halkayla 120 x 120 (v27 esdegerliginin 951. senaryosu): kutu yaklasik 54 x 58 km, 256 dosemeden cok
const KUTUP = { enlem: 81.0, boylam: 57.25, aralik: 0.3, yayilim: 2.9 };
// Ovada 10 km halkayla ve 60 km dogrudan ates menziliyle (tools/cephe-hiz.mjs ova-genis): kutu yaklasik 200 x 200 km
const OVA = { enlem: 39.0, boylam: 35.0, aralik: 0.08, yayilim: 10, menzil: 60 };

async function cephe(kur, parca) {
  const { s, op, ops } = await cepheKur({ parca, ...kur });
  const sides = ops.battleSides(s, op);
  return { s, sides };
}

// battle-terrain.js ile ayni kural: yakin ciftlerin anahtarlari en yakindan uzaga
function yakinSira(sides, unitTypes) {
  const types = new Map(unitTypes.map((u) => [u.id, u]));
  const near = [];
  for (const x of sides.a) {
    for (const y of sides.b) {
      const km = haversineKm(pos(x), pos(y));
      if (km <= Math.max(losReach(x, types), losReach(y, types)) + 0.01) near.push([km, `${x.id}|${y.id}`]);
    }
  }
  near.sort((m, n) => m[0] - n[0]);
  return near.map(([, k]) => k);
}

const FETCH = {
  sahte: () => sahteFetch(),
  alcak: () => sahteFetch(alcakYukseklik),
  404: () => bozukFetch(sahteFetch()),
  kirik: () => bozukFetch(sahteFetch(alcakYukseklik), { hata: true }),
  'ag yok': () => agYok,
};

// Iki agacta ayni cephe: yeni kod ve tabanin onbelleksiz kopyasi. Donen sonuclar, doseme istek sirasi, genis (pairMany'nin kabul
// etmedigi yakin cift sayisi), yeni agacin onbellek durumu
async function ikiAgac(sides, s, kip, { memoryTiles } = {}) {
  const ya = [];
  const ea = [];
  const f = FETCH[kip]();
  const kayit = (dizi) => async (url, o) => { dizi.push(String(url)); return f(url, o); };
  const T = createTerrain({ fetchImpl: kayit(ya), now: () => SAAT, ...(memoryTiles ? { memoryTiles } : {}) });
  const E = taban27.createTerrain({ fetchImpl: kayit(ea), placesPath: taban27.PLACES_PATH, now: () => SAAT, ...(memoryTiles ? { memoryTiles } : {}) });
  let genis = 0;
  const helpers = {
    farPair: T.farPair, pointTerrain: T.pointTerrain, unitTypes: s.unitTypes,
    pairMany: (list, o) => { const r = T.pairMany(list, o); if (!r) genis = list.length; return r; },
  };
  const y = await terrainForBattle(sides, T.pairTerrain, 600000, helpers);
  const e = await terrainForBattle(sides, E.pairTerrain, 600000, { farPair: E.farPair, pointTerrain: E.pointTerrain, pairMany: E.pairMany, unitTypes: s.unitTypes });
  return { y, e, ya, ea, genis, st: T.cacheStats() };
}

test('SPEC-v27 2.9: genis kume (ova, 200 km) seritlerde; doseme istek sirasi ve arazi verisi 2a8b957 onbelleksiz kopyasiyla ayni (sahte, 404, kirik, ag yok)', async () => {
  const { sides, s } = await cephe(OVA, 120);
  for (const kip of ['sahte', '404', 'kirik', 'ag yok']) {
    const { y, e, ya, ea, genis } = await ikiAgac(sides, s, kip);
    assert.deepEqual(ya, ea, `${kip}: doseme istek sirasi (${ya.length} / ${ea.length})`);
    assert.equal(sir(y), sir(e), `${kip}: arazi verisi`);
    assert.ok(genis >= 1000, `${kip}: genis kume (${genis})`);
    if (kip === '404' || kip === 'kirik') assert.ok(Object.values(e).some((x) => !x.available), `${kip}: verisi olmayan cift var`);
    if (kip === 'kirik') assert.ok(Object.values(e).some((x) => x.available), `${kip}: verisi olan cift de var`);
  }
});

test('SPEC-v27 2.9: 81 enlemde genis kume: istek sirasi ve arazi verisi tabanla ayni (sahte, kirik); ayni doseme yeniden cozulmez', async () => {
  const { sides, s } = await cephe(KUTUP, 120);
  for (const kip of ['sahte', 'kirik']) {
    const { y, e, ya, ea, genis, st } = await ikiAgac(sides, s, kip);
    assert.deepEqual(ya, ea, `${kip}: doseme istek sirasi (${ya.length} / ${ea.length})`);
    assert.equal(sir(y), sir(e), `${kip}: arazi verisi`);
    assert.ok(genis >= 1000, `${kip}: genis kume (${genis})`);
    if (kip === 'sahte') {
      assert.ok(Object.values(e).some((x) => x.waterA || x.waterB), `${kip}: su var`);
      // Taban bellekteki 128 dosemeyi tasirir (ayni doseme defalarca istenir); yeni kod her farkli dosemeyi bir kez cozer
      const tekil = new Set(ya).size;
      assert.ok(ya.length > 2 * tekil, `${kip}: taban dosemeleri yeniden istiyor (${ya.length} / ${tekil})`);
      assert.equal(st.decodes, tekil, `${kip}: ${st.decodes} PNG cozuldu, ${tekil} farkli doseme`);
      assert.ok(st.tiles <= 128 && st.spare <= 256, JSON.stringify(st));
    }
  }
});

test('SPEC-v27 2.9: sure dolunca yalniz en uzak yakin ciftler duz kalir (arazi alan yakin ciftler en yakinlardan bir onek; yoldaki seritler disinda delik yok)', async () => {
  const { sides, s } = await cephe(KUTUP, 120);
  const sira = yakinSira(sides, s.unitTypes);
  assert.ok(sira.length >= 1500, `${sira.length} yakin cift`);
  const T = createTerrain({ fetchImpl: sahteFetch() });
  const helpers = { farPair: T.farPair, pointTerrain: T.pointTerrain, unitTypes: s.unitTypes, pairMany: T.pairMany };
  await terrainForBattle(sides, T.pairTerrain, 600000, helpers); // isitma (sahte PNG uretimi)
  // Her cift en az 4 ms (makinenin hizindan bagimsiz): 600 ms'de ciftlerin ancak bir kismi biter
  const yavas = async (a, b) => { const r = await T.pairTerrain(a, b); await new Promise((ok) => { setTimeout(ok, 4); }); return r; };
  const out = await terrainForBattle(sides, yavas, 600, helpers);
  const var_ = sira.map((k) => !!out[k]);
  const n = var_.filter(Boolean).length;
  let delik = 0;
  for (let k = 0; k < n; k++) if (!var_[k]) delik += 1;
  assert.ok(n >= 40 && n < sira.length, `arazi alan ${n} / ${sira.length}`);
  // Seritler ciftleri sirayla alir; sure dolunca her seritte en cok bir cift yolda kalir
  assert.ok(delik < 8, `en yakin ${n} cift icinde ${delik} cift duz kaldi`);
});

test('SPEC-v27 2.9: yedek yalniz ayni baytli dosemeyi verir; baytlar degisirse PNG yeniden cozulur; kullanilmazsa bosalir', async () => {
  // Kucuk bellek (4 doseme): 10 farkli dosemeyi sirayla iki kez iste, ikinci turda hepsi yedekten
  let surum = 0;
  const f = sahteFetch();
  const g = sahteFetch(alcakYukseklik);
  const fetchImpl = async (url, o) => (surum ? g(url, o) : f(url, o));
  const T = createTerrain({ fetchImpl, memoryTiles: 4, spareIdleMs: 150 });
  const U = createTerrain({ fetchImpl, memoryTiles: 100000 });
  const noktalar = Array.from({ length: 10 }, (_, k) => ({ lat: 39.0 + k * 0.2, lng: 35.0 }));
  const ilk = [];
  for (const p of noktalar) ilk.push(await T.elevation(p));
  assert.equal(T.cacheStats().decodes, 10);
  assert.equal(T.cacheStats().tiles, 4);
  assert.equal(T.cacheStats().spare, 6);
  for (const [k, p] of noktalar.entries()) assert.equal(await T.elevation(p), ilk[k], `nokta ${k}`);
  assert.equal(T.cacheStats().decodes, 10, 'ayni baytlar yeniden cozuldu');
  for (const [k, p] of noktalar.entries()) assert.equal(ilk[k], await U.elevation(p), `nokta ${k}`);
  // Sunucudaki doseme degisti (baska baytlar): yedekteki eski izgara kullanilmaz
  surum = 1;
  const V = createTerrain({ fetchImpl, memoryTiles: 100000 });
  for (const p of noktalar.slice(0, 6)) assert.equal(await T.elevation(p), await V.elevation(p));
  assert.equal(T.cacheStats().decodes, 16);
  // Kullanilmayan yedek bosalir
  await new Promise((ok) => { setTimeout(ok, 400); });
  assert.equal(T.cacheStats().spare, 0);
  assert.equal(T.cacheStats().tiles, 4);
  // Yedek en cok 256 doseme: 270 farkli doseme (ag yok gibi ucuz, deniz: tek renk PNG)
  const W = createTerrain({ fetchImpl: sahteFetch(), memoryTiles: 4 });
  for (let k = 0; k < 270; k++) await W.elevation({ lat: 42.0 + Math.floor(k / 30) * 0.15, lng: 50.0 + (k % 30) * 0.18 });
  assert.equal(W.cacheStats().decodes, 270);
  assert.equal(W.cacheStats().tiles, 4);
  assert.equal(W.cacheStats().spare, 256);
});

test('SPEC-v27 2.9: kutuya sigan kumede doseme istek sirasi ve sonuc 2a8b957 ile ayni (yol degismedi)', async () => {
  for (const kur of [{ enlem: 39.0, boylam: 35.0, aralik: 0.15 }, { enlem: 41.05, boylam: 29.0, aralik: 0.06 }]) {
    const { sides } = await cephe(kur, 40);
    const list = sides.a.flatMap((x) => sides.b.map((y) => [pos(x), pos(y)]));
    const ya = [];
    const ea = [];
    const kayit = (dizi, f) => async (url, o) => { dizi.push(String(url)); return f(url, o); };
    // sahte yukseklik: bu yerlerde su yok (tabanin iscisi onbelleksiz ulke sorgusunu kosmaz, test kisa)
    const T = createTerrain({ fetchImpl: kayit(ya, sahteFetch()) });
    const E = taban27.createTerrain({ fetchImpl: kayit(ea, sahteFetch()), placesPath: taban27.PLACES_PATH });
    const y = await T.pairMany(list);
    const e = await E.pairMany(list);
    assert.ok(y && e);
    assert.deepEqual(ya, ea, 'doseme istek sirasi');
    assert.equal(JSON.stringify(y), JSON.stringify(e));
  }
});

test('SPEC-v27 2.9: kutuya sigan kumede isci sonuclari parca sirasiyla yazilir (durunca arazi alan ciftler bir onek)', async () => {
  // 81 enlemde 0,8 km halkayla 120 x 120: kutu 2.3'e uyar (isci yolu), 14.400 cift, isci basina birkac parca
  const { sides } = await cephe({ enlem: 81.0, boylam: 57.25, aralik: 0.3, yayilim: 0.8 }, 120);
  const list = sides.a.flatMap((x) => sides.b.map((y) => [pos(x), pos(y)]));
  const T = createTerrain({ fetchImpl: sahteFetch() });
  for (const K of [500, 2500, 6000]) {
    let dur = false;
    const gelen = new Set();
    const stats = {};
    const res = T.pairMany(list, { stats, stop: () => dur, onResult: (i) => { if (dur) return; gelen.add(i); if (gelen.size >= K) dur = true; } });
    assert.ok(res, 'isci yolu');
    await res;
    assert.ok(stats.doseme <= 256, `kutu ${stats.doseme}`);
    let delik = 0;
    for (let i = 0; i < gelen.size; i++) if (!gelen.has(i)) delik += 1;
    assert.ok(gelen.size >= K && gelen.size < list.length, `K=${K}: ${gelen.size}`);
    assert.equal(delik, 0, `K=${K}: ilk ${gelen.size} cift icinde ${delik} delik`);
  }
});

test('SPEC-v27 2.9: PNG cozucu (filtre basina dongu) eski tek donguyle bayt bayt ayni: 5 filtre her satirda (ilk satir dahil), RGB ve RGBA', () => {
  const r = rng(29);
  let say = 0;
  for (const channels of [3, 4]) {
    for (const [width, height] of [[1, 1], [1, 7], [2, 2], [5, 9], [256, 256], [33, 3]]) {
      for (const kip of ['sabit', 'rastgele']) {
        for (let f = 0; f < (kip === 'sabit' ? 5 : 3); f++) {
          const png = hamPng(width, height, channels, (y) => (kip === 'sabit' ? f : Math.floor(r() * 5)), r);
          const yeni = decodePng(png);
          const eski = taban27.decodePng(png);
          assert.ok(yeni && eski, `${channels} ${width}x${height} ${kip} ${f}`);
          assert.equal(yeni.width, eski.width);
          assert.equal(yeni.channels, eski.channels);
          assert.ok(Buffer.from(yeni.data).equals(Buffer.from(eski.data)), `${channels} kanal ${width}x${height} ${kip} filtre ${f}`);
          say += 1;
        }
      }
    }
  }
  assert.ok(say >= 90);
  // Gecersiz filtre bayti eskisi gibi reddedilir
  assert.equal(decodePng(hamPng(4, 4, 3, (y) => (y === 2 ? 5 : 0), r)), null);
});
