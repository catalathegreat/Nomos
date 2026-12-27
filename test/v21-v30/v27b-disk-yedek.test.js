// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v27 2.9 (genis kume, diskli sunucu). Birlik
// sayilari ve catisma soyut oyun puanidir. Sinananlar: 384'ten cok farkli dosemeye degen genis kume (81 enlemde 74 x 81 km,
// 499 doseme) bellek LRU'sunu tasirdiginda dosemeler yeniden okunmaz ve yeniden cozulmez. Dosyasi diskte bilinen doseme
// yedekteyse disk okunmaz (yalniz kullanim zamani tazelenir); yedek doldugunda en eski doseme kumenin okuyacagi piksellere
// sikistirilir. Sonuc tabanla (2a8b957 onbelleksiz kopyasi) ayni; ag istekleri yalniz diskte olmayan doseme icin.
// Ag yok: dosemeler tools/cephe-hiz.mjs'in belirlenimci sahte fetch'iyle uretilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as terrainMod from '../../server/terrain.js';
import * as taban27 from '../fixtures/arazi-taban-2a8b957/terrain.js';
import { terrainForBattle } from '../../server/battle-terrain.js';
import { cepheKur, sahteFetch, alcakYukseklik } from '../../tools/cephe/cephe-hiz.mjs';
import { bozukFetch } from '../../tools/cephe/cephe-esdeger.mjs';

const { createTerrain } = terrainMod;
const sir = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]));
const tmp = (ad) => fs.mkdtempSync(path.join(os.tmpdir(), ad));
const TILE_BYTES = 256 * 256 * 4;
// Her yerde kara, piksel piksel degisen yukseklik (sahteYukseklik 44. boylamin dogusunda duz deniz): yanlis piksel sonucu degistirir
const engebe = (lat, lng) => 650 + 300 * Math.sin(lat * 61) * Math.cos(lng * 47) + 80 * Math.sin(lng * 213) + 40 * Math.sin(lat * 997 + lng * 1009);

// 81 enlemde 4 km halka, 30 km dogrudan ates menzili (dogrulama gecis 2: k81-80): yakin ciftler 499 farkli dosemeye deger
const K81 = { enlem: 81.0, boylam: 50.0, aralik: 0.35, yayilim: 4, menzil: 30 };
// 81 enlemde 2,9 km halka (v27 esdegerliginin 951. senaryosu): 285 doseme; kucuk bellek ve yedekle ayni tasma
const KUTUP = { enlem: 81.0, boylam: 57.25, aralik: 0.3, yayilim: 2.9 };

const cepheler = new Map();
async function cephe(kur) {
  const k = JSON.stringify(kur);
  if (!cepheler.has(k)) {
    const { s, op, ops } = await cepheKur({ parca: 120, ...kur });
    cepheler.set(k, { s, sides: ops.battleSides(s, op) });
  }
  return cepheler.get(k);
}

function yardimci(T, s) {
  return { farPair: T.farPair, pointTerrain: T.pointTerrain, unitTypes: s.unitTypes, pairMany: T.pairMany };
}

// Tabanin onbelleksiz kopyasi, tasmayan bellekle (her doseme bir kez): beklenen arazi verisi
async function beklenen(sides, s, fetchImpl) {
  const E = taban27.createTerrain({ fetchImpl, placesPath: taban27.PLACES_PATH, memoryTiles: 1000000 });
  return terrainForBattle(sides, E.pairTerrain, 600000, yardimci(E, s));
}

test('SPEC-v27 2.9: diskli genis kume, 384ten cok farkli doseme: her doseme bir kez indirilir, okunur ve cozulur; sonuc tabanla ayni', async () => {
  const { sides, s } = await cephe(K81);
  const dir = tmp('nomos-v27b-disk-');
  try {
    const istek = [];
    const f = sahteFetch(engebe);
    const fetchImpl = async (url, o) => { istek.push(String(url)); return f(url, o); };
    const T = createTerrain({ dataDir: dir, fetchImpl });
    let tepe = 0;
    const izle = setInterval(() => { tepe = Math.max(tepe, T.cacheStats().spareBytes || 0); }, 5);
    const y = await terrainForBattle(sides, T.pairTerrain, 600000, yardimci(T, s));
    clearInterval(izle);
    const e = await beklenen(sides, s, sahteFetch(engebe));
    assert.equal(sir(y), sir(e), 'arazi verisi');
    const tekil = new Set(istek).size;
    assert.ok(tekil > 384, `farkli doseme ${tekil}`);
    assert.equal(istek.length, tekil, 'her doseme bir kez indirildi (sonrasi diskte)');
    const st = T.cacheStats();
    // Taban (085c957) 499 doseme icin binlerce kez diskten okur ve ~1.250 kez cozer
    assert.ok(st.decodes <= tekil + Math.ceil(tekil / 20), `cozulen ${st.decodes} / ${tekil} doseme`);
    assert.ok(st.reads <= Math.ceil(tekil / 20), `diskten okunan ${st.reads} (indirilen dosemeler bellekte)`);
    assert.ok(st.compact > 0, `sikistirilmis ${st.compact}`);
    assert.ok(tepe <= 64 * 1024 * 1024 && st.spareBytes <= 64 * 1024 * 1024, `yedek ${tepe} bayt`);
    assert.ok(st.tiles <= 128);
    // Ayni sunucuda ikinci catisma: yine okuma ve cozum yok, sonuc ayni
    const once = T.cacheStats();
    const y2 = await terrainForBattle(sides, T.pairTerrain, 600000, yardimci(T, s));
    assert.equal(sir(y2), sir(e), 'ikinci catisma');
    const st2 = T.cacheStats();
    // Plan ilk catismadan kalir (ilk ciftler ve uzak ciftlerin konumlari dahil): hicbir doseme okunmaz, cozulmez, tami istenmez
    assert.equal(st2.decodes - once.decodes, 0, 'ikinci catismada cozulen');
    assert.equal(st2.reads - once.reads, 0, 'ikinci catismada okunan');
    assert.equal(st2.refills - once.refills, 0, 'ikinci catismada tami istenen');
    assert.equal(istek.length, tekil, 'ikinci catismada ag istegi yok');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SPEC-v27 2.9: kucuk bellek ve yedekle ayni tasma (81 enlem, 285 doseme, bellek 16, yedek 48 doseme): sonuc ayni (engebe, 404, alcak kiyi), az cozum', async () => {
  const { sides, s } = await cephe(KUTUP);
  for (const kip of ['sahte', '404', 'alcak']) {
    const dir = tmp('nomos-v27b-disk-kucuk-');
    try {
      const yap = () => (kip === '404' ? bozukFetch(sahteFetch(engebe)) : kip === 'alcak' ? sahteFetch(alcakYukseklik) : sahteFetch(engebe));
      const istek = [];
      const f = yap();
      const T = createTerrain({ dataDir: dir, fetchImpl: async (url, o) => { istek.push(String(url)); return f(url, o); }, memoryTiles: 16, spareBytes: 48 * TILE_BYTES });
      const y = await terrainForBattle(sides, T.pairTerrain, 600000, yardimci(T, s));
      const e = await beklenen(sides, s, yap());
      assert.equal(sir(y), sir(e), `${kip}: arazi verisi`);
      const st = T.cacheStats();
      const tekil = new Set(istek).size;
      assert.ok(st.spareBytes <= 48 * TILE_BYTES, `${kip}: yedek ${st.spareBytes}`);
      assert.ok(st.compact > 32, `${kip}: sikistirilmis ${st.compact}`);
      assert.ok(st.decodes <= 1.5 * tekil, `${kip}: cozulen ${st.decodes} / ${tekil}`);
      if (kip === '404') assert.ok(Object.values(e).some((x) => !x.available), '404: verisi olmayan cift var');
      if (kip === 'alcak') assert.ok(Object.values(e).some((x) => x.waterA || x.waterB || x.waterKm > 0), 'alcak: su var');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('SPEC-v27 2.9: sikistirilmis dosemenin planda olmayan pikseli tam dosemeden okunur (nokta sorgusu, plansiz cift)', async () => {
  const { sides, s } = await cephe(KUTUP);
  const dir = tmp('nomos-v27b-disk-eksik-');
  try {
    const T = createTerrain({ dataDir: dir, fetchImpl: sahteFetch(engebe), memoryTiles: 16, spareBytes: 48 * TILE_BYTES });
    await terrainForBattle(sides, T.pairTerrain, 600000, yardimci(T, s));
    assert.ok(T.cacheStats().compact > 32);
    const R = createTerrain({ fetchImpl: sahteFetch(engebe), memoryTiles: 1000000 });
    // Cephenin icinde rastgele noktalar ve ciftler: ayni dosemelere duser, pikselleri planda yok
    let a = 7;
    const r = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
    const nokta = () => ({ lat: 80.8 + r() * 0.4, lng: 56.6 + r() * 1.3 });
    for (let k = 0; k < 200; k++) {
      const p = nokta();
      assert.equal(await T.elevation(p), await R.elevation(p), `nokta ${k}`);
    }
    for (let k = 0; k < 40; k++) {
      const p = nokta();
      const q = nokta();
      assert.deepEqual(await T.pairTerrain(p, q), await R.pairTerrain(p, q), `cift ${k}`);
      assert.deepEqual(await T.pointTerrain(p), await R.pointTerrain(p), `konum ${k}`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SPEC-v27 2.9: dosyasi diske yazilamayan doseme yedekten verilmez: her bellek kacirmasi tabandaki gibi ag istegi', async () => {
  const { sides, s } = await cephe(KUTUP);
  const dir = tmp('nomos-v27b-disk-yok-');
  try {
    fs.writeFileSync(path.join(dir, 'terrain-cache'), 'klasor degil'); // terrain-cache dosya: yazim ve okuma basarisiz
    const istek = [];
    const f = sahteFetch(engebe);
    const T = createTerrain({ dataDir: dir, fetchImpl: async (url, o) => { istek.push(String(url)); return f(url, o); }, memoryTiles: 16, spareBytes: 48 * TILE_BYTES });
    const y = await terrainForBattle(sides, T.pairTerrain, 600000, yardimci(T, s));
    const e = await beklenen(sides, s, sahteFetch(engebe));
    assert.equal(sir(y), sir(e));
    const st = T.cacheStats();
    const tekil = new Set(istek).size;
    assert.equal(st.reads, 0);
    assert.equal(st.compact, 0, 'diskte olmayan doseme sikistirilmaz');
    assert.ok(istek.length > 2 * tekil, `istek ${istek.length} / ${tekil}: diskte olmayan doseme yeniden istenir`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SPEC-v27 2.9: yedekten verilen dosemenin disk kullanim zamani tazelenir (budama sirasi ve dosya mtime)', async () => {
  const dir = tmp('nomos-v27b-disk-mtime-');
  try {
    const T = createTerrain({ dataDir: dir, fetchImpl: sahteFetch(engebe), memoryTiles: 1 });
    const p = { lat: 39.0, lng: 35.0 };
    const q = { lat: 39.5, lng: 35.0 };
    const h = await T.elevation(p);
    await T.elevation(q); // p bellekten yedege duser
    const cache = path.join(dir, 'terrain-cache');
    const files = fs.readdirSync(cache).filter((n) => n.endsWith('.png'));
    assert.equal(files.length, 2);
    const eski = Date.now() / 1000 - 3600;
    for (const n of files) fs.utimesSync(path.join(cache, n), eski, eski);
    const okunan = T.cacheStats().reads;
    assert.equal(await T.elevation(p), h);
    assert.equal(T.cacheStats().reads, okunan, 'yedekten (disk okunmadi)');
    const t0 = Date.now() - 1000;
    const deadline = Date.now() + 3000;
    let yeni = [];
    while (Date.now() < deadline) {
      yeni = files.filter((n) => fs.statSync(path.join(cache, n)).mtimeMs > t0);
      if (yeni.length) break;
      await new Promise((ok) => { setTimeout(ok, 20); });
    }
    assert.equal(yeni.length, 1, 'yalniz yeniden kullanilan dosyanin mtime\'i tazelendi');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SPEC-v27 2.9: kullanilmayan yedek ve plan bosalir', async () => {
  const { sides, s } = await cephe(KUTUP);
  const dir = tmp('nomos-v27b-disk-bos-');
  try {
    const T = createTerrain({ dataDir: dir, fetchImpl: sahteFetch(engebe), memoryTiles: 16, spareBytes: 48 * TILE_BYTES, spareIdleMs: 200 });
    await terrainForBattle(sides, T.pairTerrain, 600000, yardimci(T, s));
    const st = T.cacheStats();
    assert.ok(st.plan > 100 && st.spare > 0, JSON.stringify(st));
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline && (T.cacheStats().spare || T.cacheStats().plan)) await new Promise((ok) => { setTimeout(ok, 50); });
    assert.equal(T.cacheStats().spare, 0);
    assert.equal(T.cacheStats().plan, 0);
    assert.equal(T.cacheStats().spareBytes, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
