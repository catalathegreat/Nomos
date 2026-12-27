// Arazi modulu testleri (server/terrain.js, docs/SPEC-v5.md 2). Ag yok: dosemeler sahte fetch ile uretilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  createTerrain, decodePng, elevationFromRgb, pairTerrain as pairTerrainOnce, TILE_ZOOM, PROFILE_POINTS, RUGGED_FULL_STD_M,
  LOS_BLOCK_M,
} from '../../server/terrain.js';

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-terrain-'));

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

// rows: satir basina Uint8Array (stride). filters: satira gore 0-4
function encodePng({ width, height, channels, rows, filters = () => 0, colorType, depth = 8, interlace = 0 }) {
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const f = filters(y);
    raw[y * (stride + 1)] = f;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? rows[y][i - channels] : 0;
      const b = y > 0 ? rows[y - 1][i] : 0;
      const c = y > 0 && i >= channels ? rows[y - 1][i - channels] : 0;
      const pred = [0, a, b, (a + b) >> 1, paeth(a, b, c)][f];
      raw[y * (stride + 1) + 1 + i] = (rows[y][i] - pred) & 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = depth;
  ihdr[9] = colorType ?? (channels === 3 ? 2 : 6);
  ihdr[12] = interlace;
  // IDAT iki parcaya bolunur: cozucu parcalari birlestirmeli
  const z = zlib.deflateSync(raw);
  const half = z.length >> 1;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', z.subarray(0, half)),
    chunk('IDAT', z.subarray(half)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const pixelLat = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
const pixelLng = (x, z) => (x / 2 ** z) * 360 - 180;

// Yukseklik fonksiyonundan Terrarium dosemesi (256 piksel, piksel merkezi ornegi)
function terrariumTile(z, tx, ty, heightAt) {
  const rows = [];
  for (let py = 0; py < 256; py++) {
    const row = new Uint8Array(256 * 3);
    const lat = pixelLat(ty + (py + 0.5) / 256, z);
    for (let px = 0; px < 256; px++) {
      const v = heightAt(lat, pixelLng(tx + (px + 0.5) / 256, z)) + 32768;
      row[px * 3] = Math.floor(v / 256);
      row[px * 3 + 1] = Math.floor(v % 256);
      row[px * 3 + 2] = Math.floor((v % 1) * 256);
    }
    rows.push(row);
  }
  return encodePng({ width: 256, height: 256, channels: 3, rows, filters: (y) => y % 5 });
}

function fakeFetch(heightAt, counter = { calls: 0, urls: [] }) {
  const fn = async (url) => {
    counter.calls += 1;
    counter.urls.push(url);
    const m = /\/terrarium\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(url);
    assert.ok(m, url);
    const buf = terrariumTile(Number(m[1]), Number(m[2]), Number(m[3]), heightAt);
    return { status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) };
  };
  fn.counter = counter;
  return fn;
}

const P1 = { lat: 37, lng: 33 };
const near = (p, dLat, dLng = 0) => ({ lat: p.lat + dLat, lng: p.lng + dLng });
// Tek dikdortgen ulke: testte kara ile deniz ayrimi
const countryBox = (w, s, e, n) => ({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } }],
});

test('Terrarium yukseklik formulu', () => {
  assert.equal(elevationFromRgb(128, 0, 0), 0);
  assert.equal(elevationFromRgb(129, 44, 128), 300.5);
  assert.equal(elevationFromRgb(127, 0, 0), -256);
});

test('PNG cozucu: butun satir filtreleri, RGB ve RGBA', () => {
  for (const channels of [3, 4]) {
    const width = 9;
    const height = 10;
    const rows = [];
    for (let y = 0; y < height; y++) {
      const row = new Uint8Array(width * channels);
      for (let i = 0; i < row.length; i++) row[i] = (i * 37 + y * 101 + (i * y) % 7) & 255;
      rows.push(row);
    }
    const out = decodePng(encodePng({ width, height, channels, rows, filters: (y) => y % 5 }));
    assert.equal(out.width, width);
    assert.equal(out.channels, channels);
    for (let y = 0; y < height; y++) {
      assert.deepEqual([...out.data.subarray(y * width * channels, (y + 1) * width * channels)], [...rows[y]]);
    }
  }
});

test('PNG cozucu desteklemedigini ve bozugu reddeder', () => {
  const rows = [new Uint8Array(6), new Uint8Array(6)];
  const png = (o) => encodePng({ width: 2, height: 2, channels: 3, rows, ...o });
  assert.ok(decodePng(png({})));
  assert.equal(decodePng(png({ interlace: 1 })), null);
  assert.equal(decodePng(png({ colorType: 3 })), null);
  assert.equal(decodePng(png({ depth: 16 })), null);
  assert.equal(decodePng(Buffer.from('<html>hata</html>')), null);
  assert.equal(decodePng(null), null);
  const good = png({});
  assert.equal(decodePng(good.subarray(0, 40)), null);
  const broken = Buffer.from(good);
  broken[50] ^= 0xff;
  broken[51] ^= 0xff;
  assert.equal(decodePng(broken), null);
});

test('pairTerrain alanlari: mesafe, yukseklik, egim isareti, gorus', async () => {
  // Kuzeye dogru duzgun yukselen arazi
  const slope = (lat) => 200 + (lat - P1.lat) * 2000;
  const ter = createTerrain({ fetchImpl: fakeFetch(slope), cities: [] });
  const r = await ter.pairTerrain(P1, near(P1, 0.05));
  assert.equal(r.available, true);
  assert.ok(Math.abs(r.distanceKm - 5.56) < 0.05, `${r.distanceKm}`);
  assert.ok(Math.abs(r.elevA - 200) < 3);
  assert.ok(Math.abs(r.elevB - 300) < 3);
  assert.ok(r.slopeDeg > 0.9 && r.slopeDeg < 1.2, `${r.slopeDeg}`);
  assert.equal(r.losClear, true);
  assert.equal(r.losPartial, false);
  assert.equal(r.waterA, false);
  const back = await ter.pairTerrain(near(P1, 0.05), P1);
  assert.ok(back.slopeDeg < 0);
});

test('aradaki sirt gorusu kapatir, duz arazide kisa mesafe acik', async () => {
  const ridgeLat = P1.lat + 0.025;
  const ridge = (lat) => (Math.abs(lat - ridgeLat) < 0.004 ? 400 : 100);
  const ter = createTerrain({ fetchImpl: fakeFetch(ridge), cities: [] });
  const blocked = await ter.pairTerrain(P1, near(P1, 0.05));
  assert.equal(blocked.losClear, false);
  assert.equal(blocked.losPartial, false, 'cevreden de asilamayan sirt tam kapalidir');
  assert.equal(blocked.losShare, 0);
  const flatT = createTerrain({ fetchImpl: fakeFetch(() => 100), cities: [] });
  const open = await flatT.pairTerrain(P1, near(P1, 0.02));
  assert.equal(open.losClear, true);
});

test('dunya egriligi: duz arazide uzak iki nokta 2 m yukaridan birbirini gormez', async () => {
  const ter = createTerrain({ fetchImpl: fakeFetch(() => 50), cities: [] });
  const far = await ter.pairTerrain(P1, near(P1, 0.5)); // 55 km: orta nokta yaklasik 60 m kabarir
  assert.equal(far.losClear, false);
  const closeBy = await ter.pairTerrain(P1, near(P1, 0.03)); // 3,3 km: 0,2 m
  assert.equal(closeBy.losClear, true);
});

test('birligin bir kismini kesen sirt gorusu kismi yapar: pay 25 hattan olculur', async () => {
  // Sirt yalniz bati yanda: doguya kayan hatlar gecer, merkez ve bati hatlari kesilir
  const ridgeLat = P1.lat + 0.025;
  const h = (lat, lng) => (Math.abs(lat - ridgeLat) < 0.004 && lng < P1.lng + 0.001 ? 400 : 100);
  const ter = createTerrain({ fetchImpl: fakeFetch(h), cities: [] });
  const r = await ter.pairTerrain(P1, near(P1, 0.05));
  assert.equal(r.losClear, false);
  assert.equal(r.losPartial, true);
  assert.ok(r.losShare > 0.2 && r.losShare < 0.6, `${r.losShare}`);
  const back = await ter.pairTerrain(near(P1, 0.05), P1);
  assert.equal(back.losShare, r.losShare, 'yon degisince pay degismez');
});

test('ovada veri gurultusu gorusu kapatmaz, gercek sirt kapatir', async () => {
  // Piksel olceginde dalga: merkez hat birkac metre kesilir, ova yine acik
  const noise = (scale) => (lat, lng) => 100 + scale * Math.sin(lat * 2300) * Math.cos(lng * 1900);
  const plain = createTerrain({ fetchImpl: fakeFetch(noise(7)), cities: [] });
  for (const dLat of [0.03, 0.09]) {
    const r = await plain.pairTerrain(P1, near(P1, dLat));
    assert.equal(r.losClear, true, `${dLat}`);
    assert.equal(r.losShare, 1);
  }
  const hills = createTerrain({ fetchImpl: fakeFetch(noise(LOS_BLOCK_M * 3)), cities: [] });
  assert.equal((await hills.pairTerrain(P1, near(P1, 0.09))).losClear, false);
});

test('hatti kesen duvarin yuksekligi gorusu kademeli kapatir', async () => {
  // Bir set boydan boya: 25 hattin hepsi ayni kesilir. 2 m goz yuksekligi cikinca kesilme: 14, 28, 58 m
  const wallLat = P1.lat + 0.025;
  const at = (height) => {
    const ter = createTerrain({ fetchImpl: fakeFetch((lat) => (Math.abs(lat - wallLat) < 0.004 ? 100 + height : 100)), cities: [] });
    return ter.pairTerrain(P1, near(P1, 0.05));
  };
  const low = await at(16);
  assert.equal(low.losClear, true, 'gurultu payinda');
  assert.equal(low.losShare, 1);
  const mid = await at(30);
  assert.equal(mid.losClear, false);
  assert.equal(mid.losPartial, true);
  assert.ok(mid.losShare > 0.7 && mid.losShare < 0.9, `${mid.losShare}`);
  const high = await at(60);
  assert.equal(high.losPartial, false);
  assert.equal(high.losShare, 0);
});

test('ikonu 100 m oynatmak gorus payini keskin degistirmez', async () => {
  // Sirtin ucu tam hattin ustunde: tek hatla olculse acik ile kapali arasinda sicrardi
  const ridgeLat = P1.lat + 0.025;
  const h = (lat, lng) => (Math.abs(lat - ridgeLat) < 0.004 && lng < P1.lng ? 400 : 100);
  const ter = createTerrain({ fetchImpl: fakeFetch(h), cities: [] });
  const step = 0.0011; // yaklasik 100 m dogu
  const shares = [];
  for (let k = -3; k <= 3; k++) {
    const r = await ter.pairTerrain(near(P1, 0, k * step), near(P1, 0.05, k * step));
    shares.push(r.losShare);
  }
  assert.ok(Math.max(...shares) - Math.min(...shares) > 0.5, 'sirt etkisi gorunmeli');
  // Bicak sirti en kotu durum: 25 hattin 11'i ayni anda gecer, yine de hicbir adim kapalidan aciga atlamaz
  for (let i = 1; i < shares.length; i++) {
    assert.ok(Math.abs(shares[i] - shares[i - 1]) < 0.7, shares.join(' '));
  }
});

test('puruzluluk: ovada sifira yakin, dagda 1 ile sinirli', async () => {
  const plain = createTerrain({ fetchImpl: fakeFetch(() => 500), cities: [] });
  const low = await plain.pairTerrain(P1, near(P1, 0.01));
  assert.equal(low.ruggedA, 0);
  const wave = (scale) => (lat, lng) => 1000 + scale * Math.sin(lat * 500) * Math.cos(lng * 500);
  const hills = createTerrain({ fetchImpl: fakeFetch(wave(RUGGED_FULL_STD_M / 2)), cities: [] });
  const mid = await hills.pairTerrain(P1, near(P1, 0.01));
  assert.ok(mid.ruggedA > 0.1 && mid.ruggedA < 0.8, `${mid.ruggedA}`);
  const peaks = createTerrain({ fetchImpl: fakeFetch(wave(RUGGED_FULL_STD_M * 6)), cities: [] });
  const high = await peaks.pairTerrain(P1, near(P1, 0.01));
  assert.equal(high.ruggedA, 1);
});

test('su: hicbir ulkede olmayan nokta, deniz dibi gorus ve puruzlulugu etkilemez', async () => {
  const shore = P1.lat + 0.002;
  const sea = (lat) => (lat > shore ? -1500 + 700 * Math.sin(lat * 900) : 40);
  const ter = createTerrain({ fetchImpl: fakeFetch(sea), cities: [], countries: countryBox(32, 36, 34, shore) });
  const r = await ter.pairTerrain(P1, near(P1, 0.05));
  assert.equal(r.waterA, false);
  assert.equal(r.waterB, true);
  assert.equal(r.elevB, 0);
  assert.equal(r.ruggedB, 0);
  assert.equal(r.losClear, true);
});

test('deniz seviyesi altindaki kara su degildir, yukseklik kirpilmaz', async () => {
  const basin = (lat, lng) => -250 + 40 * Math.sin(lat * 500) * Math.cos(lng * 500);
  const ter = createTerrain({ fetchImpl: fakeFetch(basin), cities: [], countries: countryBox(32, 36, 34, 38) });
  const r = await ter.pairTerrain(P1, near(P1, 0.03));
  assert.equal(r.waterA, false);
  assert.equal(r.waterB, false);
  assert.ok(r.elevA < -200 && r.elevA > -300, `${r.elevA}`);
  assert.ok(r.ruggedA > 0, 'dibe gore degil gercek yuzeye gore');
});

test('Eriha gercek ulke sinirlariyla -250 m civari ve kara, acik deniz su', async () => {
  const eriha = { lat: 31.857, lng: 35.46 };
  const kudus = { lat: 31.778, lng: 35.235 };
  const acik = { lat: 34, lng: 35.2 };
  const h = (lat) => (lat > 33.5 ? 0 : lat > 31.82 ? -250 : 747);
  const ter = createTerrain({ fetchImpl: fakeFetch(h), cities: [] });
  const r = await ter.pairTerrain(eriha, kudus);
  assert.equal(r.waterA, false);
  assert.ok(r.elevA > -260 && r.elevA < -240, `${r.elevA}`);
  assert.ok(r.elevB - r.elevA > 900, 'fark deniz seviyesinden kirpilmaz');
  const sea = await ter.pairTerrain(acik, near(acik, 0.02));
  assert.equal(sea.waterA, true);
  assert.equal(sea.elevA, 0);
});

test('poligonun kaybettigi kiyi ve ada kara kalir: yuksekligi 0 ustundeyse su sayilmaz', async () => {
  const ter = createTerrain({ fetchImpl: fakeFetch(() => 30), cities: [], countries: countryBox(10, 10, 11, 11) });
  const r = await ter.pairTerrain(P1, near(P1, 0.01));
  assert.equal(r.waterA, false);
  assert.equal(r.elevA, 30);
});

test('ulke dosyasi okunamazsa cokmez, kara saymaz', async () => {
  const warn = console.warn;
  console.warn = () => {};
  const dir = tmpDir(); // her kosuda gecici klasorde bir nomos-terrain-* birakiyordu
  try {
    const ter = createTerrain({ fetchImpl: fakeFetch(() => -5), cities: [], countriesPath: path.join(dir, 'yok.geojson') });
    const r = await ter.pairTerrain(P1, near(P1, 0.01));
    assert.equal(r.available, true);
    assert.equal(r.waterA, true);
  } finally {
    console.warn = warn;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('kentsel: 8 km icinde buyuk sehir; places.json nufus siniri', async () => {
  const ter = createTerrain({ fetchImpl: fakeFetch(() => 10), cities: [{ lat: 37.03, lng: 33 }] });
  const r = await ter.pairTerrain(P1, near(P1, 0.2));
  assert.equal(r.urbanA, true); // 3,3 km
  assert.equal(r.urbanB, false);
  const real = createTerrain({ fetchImpl: fakeFetch(() => 10) }); // gercek liste
  const city = await real.pairTerrain({ lat: 33.89, lng: 35.5 }, { lat: 30, lng: 25 }); // Beyrut ve Libya colu
  assert.equal(city.urbanA, true);
  assert.equal(city.urbanB, false);
});

test('disk onbellegi: ikinci acilista ag yok, dosya terrain-cache altinda', async () => {
  const dir = tmpDir();
  const a = fakeFetch(() => 321);
  const t1 = createTerrain({ dataDir: dir, fetchImpl: a, cities: [] });
  const first = await t1.pairTerrain(P1, near(P1, 0.01));
  assert.ok(a.counter.calls >= 1);
  const files = fs.readdirSync(path.join(dir, 'terrain-cache'));
  assert.ok(files.some((f) => f.startsWith(`${TILE_ZOOM}-`) && f.endsWith('.png')));
  assert.ok(!files.some((f) => f.endsWith('.tmp')));
  const offline = async () => { throw new Error('ag kapali'); };
  const t2 = createTerrain({ dataDir: dir, fetchImpl: offline, cities: [] });
  assert.deepEqual(await t2.pairTerrain(P1, near(P1, 0.01)), first);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('bozuk onbellek dosyasi yeniden indirilir', async () => {
  const dir = tmpDir();
  const t1 = createTerrain({ dataDir: dir, fetchImpl: fakeFetch(() => 77), cities: [] });
  await t1.elevation(P1);
  const cache = path.join(dir, 'terrain-cache');
  const [file] = fs.readdirSync(cache);
  fs.writeFileSync(path.join(cache, file), 'bozuk');
  const again = fakeFetch(() => 77);
  const t2 = createTerrain({ dataDir: dir, fetchImpl: again, cities: [] });
  assert.ok(Math.abs((await t2.elevation(P1)) - 77) < 1);
  assert.equal(again.counter.calls, 1);
  assert.ok(decodePng(fs.readFileSync(path.join(cache, file))));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('eszamanli istekler ayni dosemeyi tek indirir', async () => {
  const f = fakeFetch(() => 5);
  const ter = createTerrain({ fetchImpl: f, cities: [] });
  await Promise.all(Array.from({ length: 12 }, () => ter.elevation(P1)));
  assert.equal(f.counter.calls, 1);
  await ter.elevation(P1);
  assert.equal(f.counter.calls, 1, 'bellekten');
});

test('ag yoksa available:false, duz arazi degerleri, mesafe ve kentsel yine var', async () => {
  let calls = 0;
  const down = async () => { calls += 1; throw new Error('ENOTFOUND'); };
  const ter = createTerrain({ fetchImpl: down, cities: [{ lat: 37.01, lng: 33 }] });
  const r = await ter.pairTerrain(P1, near(P1, 0.05));
  assert.equal(r.available, false);
  assert.ok(r.distanceKm > 5);
  assert.equal(r.losClear, true);
  assert.equal(r.elevA, null);
  assert.equal(r.slopeDeg, 0);
  assert.equal(r.urbanA, true);
  assert.equal(r.ruggedA, 0);
  assert.ok(calls >= 1);
});

test('ag dusunce bir sure denenmez, sure sonra geri gelir', async () => {
  let clock = 1000;
  let up = false;
  let calls = 0;
  const good = fakeFetch(() => 200);
  const flaky = async (...args) => {
    calls += 1;
    if (!up) throw new Error('ag yok');
    return good(...args);
  };
  const ter = createTerrain({ fetchImpl: flaky, cities: [], now: () => clock, offlineRetryMs: 500 });
  assert.equal(await ter.elevation(P1), null);
  const after = calls;
  up = true;
  assert.equal(await ter.elevation(near(P1, 2)), null, 'bekleme suresinde ag denenmez');
  assert.equal(calls, after);
  clock += 501;
  assert.ok(Math.abs((await ter.elevation(P1)) - 200) < 1);
});

test('404 ve PNG olmayan yanit veri sayilmaz, ag kesilmis sayilmaz', async () => {
  let calls = 0;
  const notFound = async () => { calls += 1; return { status: 404, arrayBuffer: async () => new ArrayBuffer(0) }; };
  const ter = createTerrain({ fetchImpl: notFound, cities: [] });
  const r = await ter.pairTerrain(P1, near(P1, 0.01));
  assert.equal(r.available, false);
  await ter.elevation(near(P1, 3));
  assert.ok(calls >= 2);
  const html = async () => ({ status: 200, arrayBuffer: async () => new TextEncoder().encode('<html>').buffer });
  const dir = tmpDir();
  const t2 = createTerrain({ dataDir: dir, fetchImpl: html, cities: [] });
  assert.equal(await t2.elevation(P1), null);
  assert.equal(fs.existsSync(path.join(dir, 'terrain-cache')), false, 'bozuk yanit onbellege girmez');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('asili kalan indirme zaman asiminda kesilir', async () => {
  const hang = (url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  });
  const ter = createTerrain({ fetchImpl: hang, cities: [], timeoutMs: 20 });
  const r = await ter.pairTerrain(P1, near(P1, 0.01));
  assert.equal(r.available, false);
});

test('180. meridyeni kesen cift kisa yoldan gider', async () => {
  const f = fakeFetch(() => 15);
  const ter = createTerrain({ fetchImpl: f, cities: [] });
  const r = await ter.pairTerrain({ lat: -17, lng: 179.98 }, { lat: -17, lng: -179.98 });
  assert.equal(r.available, true);
  assert.ok(r.distanceKm < 6, `${r.distanceKm}`);
  const xs = new Set(f.counter.urls.map((u) => Number(u.split('/').at(-2))));
  assert.ok(xs.has(0) && xs.has(2 ** TILE_ZOOM - 1), [...xs].join(','));
  assert.ok(f.counter.urls.length <= 6, 'dunyanin obur ucuna doseme istenmez');
});

test('profil 24 noktadir, kutup ve gecersiz konum cokmez', async () => {
  assert.equal(PROFILE_POINTS, 24);
  const ter = createTerrain({ fetchImpl: fakeFetch(() => 0), cities: [] });
  const polar = await ter.pairTerrain({ lat: 89.9, lng: 10 }, { lat: 89.8, lng: 20 });
  assert.equal(polar.available, true);
  const bad = await ter.pairTerrain({ lat: NaN, lng: 10 }, { lat: 1, lng: 2 });
  assert.equal(bad.available, false);
  assert.equal(bad.distanceKm, null, 'bilinmeyen mesafe 0 sayilmaz');
  assert.equal(await ter.elevation({ lat: 'x', lng: 0 }), null);
  const same = await ter.pairTerrain(P1, P1);
  assert.equal(same.distanceKm, 0);
  assert.equal(same.slopeDeg, 0);
  assert.equal(same.losClear, true);
});

test('forBattle motorun bekledigi anahtarlari kurar', async () => {
  const ter = createTerrain({ fetchImpl: fakeFetch(() => 9), cities: [] });
  const out = await ter.forBattle(
    [{ itemId: 'a1', ...P1 }, { itemId: 'a2', ...near(P1, 0.01) }],
    [{ itemId: 'b1', ...near(P1, 0.02) }],
  );
  assert.deepEqual(Object.keys(out).sort(), ['a1|b1', 'a2|b1']);
  assert.equal(out['a1|b1'].available, true);
});

test('modul duzeyi pairTerrain ayni bicimi verir', async () => {
  const r = await pairTerrainOnce(P1, near(P1, 0.01), { fetchImpl: fakeFetch(() => 3) });
  assert.equal(r.available, true);
});
