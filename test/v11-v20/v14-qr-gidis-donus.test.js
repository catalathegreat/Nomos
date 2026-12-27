// SPEC-v14 bolum 5.1: QR gidis-donus. Kurgusal Model BM kriz haritasi; davet adresini telefona tasiyan zararsiz kod.
// Kodlayici (shared/qr.js) ile bagimsiz cozucu (test/qr-cozucu.js) ayri ajanlarca yazildi. Burada kodlayicinin her
// ciktisi cozucuden gecer: metin aynen donmeli, bicim/surum/sendrom denetimi gecmeli; tek modul bozulunca dusmeli.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { qrEncode, qrEncodeBest, _dataCodewords, _rsEncode } from '../../shared/qr.js';
import { qrDecode } from '../yardimcilar/qr-cozucu.js';

const CAP = {
  M: [0, 14, 26, 42, 62, 84, 106, 122, 152, 180, 213],
  L: [0, 17, 32, 53, 78, 106, 134, 154, 192, 230, 271],
};

// Tohumlu uretec (mulberry32): her kosuda ayni dizi.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const asciiOf = (n, r) => {
  let s = '';
  for (let i = 0; i < n; i++) s += String.fromCharCode(32 + Math.floor(r() * 95));
  return s;
};

function roundTrip(text, opts) {
  const qr = qrEncode(text, opts);
  assert.ok(qr, `kodlanamadi: ${JSON.stringify(text).slice(0, 40)} ${JSON.stringify(opts)}`);
  const out = qrDecode(qr.modules, qr.size);
  assert.equal(out.ok, true, `cozulmedi (${out.reason}) v${qr.version}-${qr.ecc} m${qr.mask}`);
  assert.equal(out.text, text);
  assert.equal(out.formatOk, true);
  assert.equal(out.versionOk, true);
  assert.equal(out.syndromesOk, true);
  assert.equal(out.version, qr.version);
  assert.equal(out.ecc, qr.ecc);
  assert.equal(out.mask, qr.mask);
  return qr;
}

test('gidis-donus: surum 1-10 x M/L x sekiz maske, kapasite sinirinda', () => {
  const r = rng(1415);
  for (const ecc of ['M', 'L']) {
    for (let v = 1; v <= 10; v++) {
      for (let mask = 0; mask < 8; mask++) {
        // tam sigan metin: bu surum secilmeli
        const full = asciiOf(CAP[ecc][v], r);
        const qr = roundTrip(full, { ecc, mask, minVersion: v, maxVersion: v });
        assert.equal(qr.version, v);
        // kisa metin ayni surumde zorlanir (dolgu kod sozcukleri uzun)
        roundTrip(asciiOf(1 + (mask * 3) % CAP[ecc][v], r), { ecc, mask, minVersion: v, maxVersion: v });
      }
      // bir bayt fazlasi bir ust surume gecer (otomatik maske)
      const over = asciiOf(CAP[ecc][v] + 1, r);
      if (v < 10) {
        const qr = roundTrip(over, { ecc });
        assert.equal(qr.version, v + 1);
      } else {
        assert.equal(qrEncode(over, { ecc }), null);
      }
    }
  }
});

test('gidis-donus: tipik davet adresleri ve beklenen surumler', () => {
  const cases = [
    ['http://192.168.1.23:3000/?code=K7P2QX', 3],
    ['http://192.168.100.200:3000/?code=K7P2QX', 3],
    ['https://xxxx-xxxx-xxxx.trycloudflare.com/?code=K7P2QX', 4],
    ['https://kelime-kelime-kelime-kelime.trycloudflare.com/?code=K7P2QX', null],
    ['https://uzun-tunel-adi-kirk-karakter-ornegi-deneme.trycloudflare.com/?code=ABCDEF', null],
    ['https://' + 'a'.repeat(63) + '.' + 'b'.repeat(63) + '.example.com/?code=K7P2QX', null],
  ];
  for (const [url, version] of cases) {
    const qr = qrEncodeBest(url);
    assert.ok(qr, url);
    if (version) assert.equal(qr.version, version, url);
    const out = qrDecode(qr.modules, qr.size);
    assert.equal(out.ok, true, `${url}: ${out.reason}`);
    assert.equal(out.text, url);
    assert.equal(qr.ecc, 'M');
  }
});

test('gidis-donus: Turkce harfli metin (UTF-8 bayt kipi)', () => {
  for (const text of ['Ağ adresi: ışık, şeker, öğün, çiçek, İzmir', 'ĞÜŞİÖÇğüşıöç', 'Kriz komitesi 1. tur, bütçe 5 € (üç baytlı harf)']) {
    for (const ecc of ['M', 'L']) roundTrip(text, { ecc });
  }
});

test('gidis-donus: 200 tohumlu ornek (otomatik maske ve duzey)', () => {
  const r = rng(20261115);
  const alpha = 'abcdefghijklmnopqrstuvwxyz0123456789-';
  for (let i = 0; i < 200; i++) {
    let text;
    if (i % 4 === 0) {
      text = asciiOf(1 + Math.floor(r() * 270), r);
    } else {
      let host = '';
      const n = 4 + Math.floor(r() * 60);
      for (let k = 0; k < n; k++) host += alpha[Math.floor(r() * alpha.length)];
      let code = '';
      for (let k = 0; k < 6; k++) code += 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(r() * 32)];
      text = i % 4 === 1
        ? `http://10.${Math.floor(r() * 256)}.${Math.floor(r() * 256)}.${Math.floor(r() * 256)}:${1024 + Math.floor(r() * 60000)}/?code=${code}`
        : `https://${host}.trycloudflare.com/?code=${code}`;
    }
    const qr = qrEncodeBest(text);
    assert.ok(qr, text);
    const out = qrDecode(qr.modules, qr.size);
    assert.equal(out.ok, true, `${i}: ${out.reason}`);
    assert.equal(out.text, text);
    assert.equal(out.syndromesOk && out.formatOk && out.versionOk, true);
  }
});

test('tek modul cevrilince cozucu reddeder (her surumde bir cok konum)', () => {
  const r = rng(77);
  for (let v = 1; v <= 10; v++) {
    const qr = qrEncode(asciiOf(CAP.M[v], r), { ecc: 'M', minVersion: v, maxVersion: v });
    assert.equal(qrDecode(qr.modules, qr.size).ok, true);
    for (let k = 0; k < 25; k++) {
      const idx = Math.floor(r() * qr.modules.length);
      const bad = qr.modules.slice();
      bad[idx] ^= 1;
      const out = qrDecode(bad, qr.size);
      assert.equal(out.ok, false, `surum ${v} modul ${idx} bozuk ama kabul edildi`);
    }
  }
});

test('elle dogrulama: "A" 1-M veri kod sozcukleri bagimsiz hesapla', () => {
  // Bit dizisi standarttan elle: kip 0100, sayac 00000001, bayt 01000001, sonlandirici 0000
  // = 01000000 00010100 00010000, sonra 0xEC 0x11 donusumlu 16 kod sozcugune kadar.
  const bits = '0100' + '00000001' + '01000001' + '0000';
  const want = [];
  for (let i = 0; i < bits.length; i += 8) want.push(parseInt(bits.slice(i, i + 8), 2));
  assert.deepEqual(want, [0x40, 0x14, 0x10]);
  while (want.length < 16) want.push(want.length % 2 === 1 ? 0xec : 0x11);
  assert.deepEqual(want.slice(3, 7), [0xec, 0x11, 0xec, 0x11]);
  assert.deepEqual([..._dataCodewords(new TextEncoder().encode('A'), 1, 'M')], want);
  // Ayni metin cozucuden de geri gelir; cozucu dolgu duzenini kendi denetler.
  const qr = qrEncode('A', { ecc: 'M' });
  assert.equal(qr.version, 1);
  assert.equal(qrDecode(qr.modules, qr.size).text, 'A');
});

test('elle dogrulama: "A" 1-M EC baytlari bagimsiz polinom bolmesiyle', () => {
  // GF(256) 0x11D ve uretec polinomu bu testte bastan kurulur (kodlayicidan alinmaz).
  const exp = new Array(512), log = new Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) { exp[i] = x; log[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
  const mul = (a, b) => (a && b ? exp[log[a] + log[b]] : 0);
  let gen = [1];
  for (let i = 0; i < 10; i++) {
    const next = new Array(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j++) { next[j] ^= gen[j]; next[j + 1] ^= mul(gen[j], exp[i]); }
    gen = next;
  }
  const data = [0x40, 0x14, 0x10, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec];
  const rem = data.concat(new Array(10).fill(0));
  for (let i = 0; i < data.length; i++) {
    const c = rem[i];
    if (c) for (let j = 0; j < gen.length; j++) rem[i + j] ^= mul(gen[j], c);
  }
  assert.deepEqual([..._rsEncode(data, 10)], rem.slice(data.length));
});

test('bagimsizlik: cozucu shared/qr.js i ice aktarmaz ve ondan kod almaz', () => {
  const src = readFileSync(fileURLToPath(new URL('../yardimcilar/qr-cozucu.js', import.meta.url)), 'utf8');
  assert.doesNotMatch(src, /shared\/qr/);
  assert.doesNotMatch(src, /from\s+['"][^'"]*qr\.js['"]/);
  assert.doesNotMatch(src, /import\s*\(/);
});
