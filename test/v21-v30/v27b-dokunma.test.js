// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v27 2.9.2 (v27b dogrulama gecis 3, K2). Birlik
// sayilari ve catisma soyut oyun puanidir. Sinanan: dosyalarin kullanim zamani (mtime) arka planda, sirayla yazilir. Genis kumede
// yuzlerce dosemeye dokunulur; hepsinin utimes'i ayni anda kuyruga girerse tek cekirdekli sunucuda (deploy/fly.toml cpus = 1)
// libuv is parcacigi havuzu ana is parcacigini aç birakir (olay dongusu 0,3-1,1 sn durur). Ayni anda en cok bir dosya yazilir;
// her dosyanin son kullanim zamani yine yazilir ve sonraki dokunus oncekinden sonra yazilir.
// Ag yok: dosemeler tools/cephe-hiz.mjs'in belirlenimci sahte fetch'iyle uretilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createTerrain } from '../../server/terrain.js';
import { sahteFetch } from '../../tools/cephe/cephe-hiz.mjs';

const tmp = (ad) => fs.mkdtempSync(path.join(os.tmpdir(), ad));
const bekle = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

// utimes'i sarar: ayni anda yoldaki yazim sayisinin en buyugu ve yazilan (dosya, zaman) listesi
function utimesIzle(gecikmeMs) {
  const asil = fsp.utimes;
  const iz = { yolda: 0, enCok: 0, yazilan: [] };
  fsp.utimes = async (file, atime, mtime) => {
    iz.yolda += 1;
    iz.enCok = Math.max(iz.enCok, iz.yolda);
    try {
      await bekle(gecikmeMs);
      await asil(file, atime, mtime);
      iz.yazilan.push([path.basename(String(file)), mtime]);
    } finally {
      iz.yolda -= 1;
    }
  };
  iz.birak = () => { fsp.utimes = asil; };
  return iz;
}

async function yazimBitti(iz, sayi, ms = 8000) {
  const son = Date.now() + ms;
  while (Date.now() < son && (iz.yazilan.length < sayi || iz.yolda)) await bekle(10);
}

// 48 farkli doseme (39 enlemde 0,2 derece arayla; z 11'de doseme 0,176 derece)
const NOKTALAR = Array.from({ length: 48 }, (_, i) => ({ lat: 39.0 + Math.floor(i / 8) * 0.2, lng: 35.0 + (i % 8) * 0.2 }));

test('SPEC-v27 2.9.2: dosemelerin kullanim zamani sirayla yazilir (ayni anda en cok bir utimes), hepsi yazilir', async () => {
  const dir = tmp('nomos-v27b-dokunma-');
  let iz = null;
  try {
    const T1 = createTerrain({ dataDir: dir, fetchImpl: sahteFetch() });
    const h = await Promise.all(NOKTALAR.map((p) => T1.elevation(p)));
    assert.ok(h.every(Number.isFinite));
    const cache = path.join(dir, 'terrain-cache');
    const files = fs.readdirSync(cache).filter((n) => n.endsWith('.png'));
    assert.equal(files.length, NOKTALAR.length);
    await bekle(400); // T1'in kendi yazimlari biter
    const eski = Date.now() / 1000 - 3600;
    for (const n of files) fs.utimesSync(path.join(cache, n), eski, eski);

    iz = utimesIzle(3);
    // Yeni surec gibi: bellek bos, her doseme diskten okunur ve kullanim zamani isaretlenir (tek pencerede 48 dosya)
    const T2 = createTerrain({ dataDir: dir, fetchImpl: async () => { throw new Error('ag yok'); } });
    const t0 = Date.now() - 1000;
    assert.deepEqual(await Promise.all(NOKTALAR.map((p) => T2.elevation(p))), h);
    assert.equal(T2.cacheStats().reads, NOKTALAR.length);
    await yazimBitti(iz, files.length);
    assert.equal(iz.enCok, 1, `ayni anda yoldaki utimes en cok ${iz.enCok}`);
    assert.deepEqual(iz.yazilan.map(([n]) => n).sort(), [...files].sort(), 'her dosya bir kez');
    for (const n of files) assert.ok(fs.statSync(path.join(cache, n)).mtimeMs > t0, `${n} tazelendi`);

    // Yazim surerken gelen dokunus sonradan yazilir: son yazilan zaman dosyanin son kullanimidir
    const once = iz.yazilan.length;
    await Promise.all(NOKTALAR.map((p) => T2.elevation(p))); // bellekte: dokunus yok
    assert.equal(iz.yazilan.length, once);
  } finally {
    if (iz) iz.birak();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SPEC-v27 2.9.2: yazim surerken yeniden dokunulan dosyanin son zamani en son yazilir', async () => {
  const dir = tmp('nomos-v27b-dokunma2-');
  let iz = null;
  try {
    const T1 = createTerrain({ dataDir: dir, fetchImpl: sahteFetch() });
    await Promise.all(NOKTALAR.map((p) => T1.elevation(p)));
    await bekle(400);
    iz = utimesIzle(15); // 48 x 15 ms: ikinci dokunus birinci yazim bitmeden gelir
    const T2 = createTerrain({ dataDir: dir, fetchImpl: async () => { throw new Error('ag yok'); }, memoryTiles: 1 });
    for (const p of NOKTALAR) await T2.elevation(p); // her biri diskten (bellek 1)
    await bekle(300); // ilk yazim baslar
    const ikinci = Date.now();
    await T2.elevation(NOKTALAR[0]); // ilk doseme yeniden (yedekte, dosyasi diskte: yalniz dokunus)
    await yazimBitti(iz, NOKTALAR.length + 1);
    assert.equal(iz.enCok, 1);
    const son = new Map();
    for (const [n, t] of iz.yazilan) son.set(n, t);
    const ad = iz.yazilan.map(([n]) => n);
    assert.ok(ad.length >= NOKTALAR.length, `yazilan ${ad.length}`);
    // NOKTALAR[0]'in dosyasi iki kez yazildi ve sonuncusu ikinci dokunusun zamani
    const say = new Map();
    for (const n of ad) say.set(n, (say.get(n) || 0) + 1);
    const iki = [...say].filter(([, k]) => k === 2).map(([n]) => n);
    assert.equal(iki.length, 1, `iki kez yazilan ${JSON.stringify(iki)}`);
    assert.ok(son.get(iki[0]) * 1000 >= ikinci - 5, 'son yazim ikinci dokunusun zamani');
  } finally {
    if (iz) iz.birak();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
