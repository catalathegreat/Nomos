// SPEC-v14 bolum 5.1: QR kodlayici (shared/qr.js) testleri. Kurgusal Model BM kriz haritasi; davet adresini telefona
// tasiyan zararsiz yardimci kod. Bilinen vektorler docs/denetim/paket1-2026-11-15/elestiri-uygulama.md 1.4'ten.
// Bu dosya bilerek test/qr-cozucu.js'i ice aktarmaz (bagimsizlik sarti, SPEC-v14 5.1); gidis-donus testi ayri yazilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  qrEncode, qrEncodeBest, qrMatrix, qrSvg,
  _gfExp, _gfLog, _rsGenerator, _rsEncode, _formatBits, _versionBits, _penalty, _BLOCKS, _ALIGN, _capacity,
  _dataCodewords,
} from '../../shared/qr.js';

const TOTAL = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
const CAP = {
  M: [0, 14, 26, 42, 62, 84, 106, 122, 152, 180, 213],
  L: [0, 17, 32, 53, 78, 106, 134, 154, 192, 230, 271],
};
const at = (qr, x, y) => qr.modules[y * qr.size + x] === 1;
const ascii = (n, seed = 7) => {
  // Tohumlu, deterministik ASCII dizgisi.
  let s = seed, out = '';
  for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; out += String.fromCharCode(33 + (s % 94)); }
  return out;
};

// ---- GF(256) ve Reed-Solomon ----

test('GF(256) 0x11D: exp[8]=29, exp[255]=exp[0]=1, exp[log[x]]=x', () => {
  assert.equal(_gfExp[8], 29);
  assert.equal(_gfExp[0], 1);
  assert.equal(_gfExp[255], 1);
  for (let x = 1; x < 256; x++) assert.equal(_gfExp[_gfLog[x]], x, `x=${x}`);
});

test('10 EC ureteci polinomunun alfa ustleri 0,251,67,46,61,118,70,64,94,32,45', () => {
  const g = _rsGenerator(10);
  assert.equal(g.length, 11);
  assert.deepEqual(Array.from(g, (c) => _gfLog[c]), [0, 251, 67, 46, 61, 118, 70, 64, 94, 32, 45]);
});

test('HELLO WORLD 1-M veri baytlarindan EC baytlari', () => {
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(Array.from(_rsEncode(data, 10)), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

// ---- Bicim ve surum bilgisi ----

test('bicim bitleri: M maske 0 ve L maske 0', () => {
  assert.equal(_formatBits('M', 0).toString(2).padStart(15, '0'), '101010000010010');
  assert.equal(_formatBits('L', 0).toString(2).padStart(15, '0'), '111011111000100');
  // 16 deger birbirinden farkli ve 15 bite sigar.
  const seen = new Set();
  for (const e of ['M', 'L']) for (let m = 0; m < 8; m++) {
    const b = _formatBits(e, m);
    assert.ok(b >= 0 && b < 1 << 15);
    seen.add(b);
  }
  assert.equal(seen.size, 16);
});

test('surum 7 bitleri 000111110010010100', () => {
  assert.equal(_versionBits(7).toString(2).padStart(18, '0'), '000111110010010100');
  for (let v = 7; v <= 10; v++) assert.equal(_versionBits(v) >> 12, v);
});

// ---- Tablolar ----

test('blok tablosu toplam kod sozcuguyle ve modul sayimiyla tutarli', () => {
  for (let v = 1; v <= 10; v++) {
    // Modul sayimindan bagimsiz turetim: ham veri modulu sayisi / 8.
    let raw = (16 * v + 128) * v + 64;
    if (v >= 2) { const n = Math.floor(v / 7) + 2; raw -= (25 * n - 10) * n - 55; }
    if (v >= 7) raw -= 36;
    assert.equal(raw >> 3, TOTAL[v], `surum ${v} modul sayimi`);
    for (const e of ['M', 'L']) {
      const [ec, ...groups] = _BLOCKS[e][v];
      let sum = 0;
      for (const [n, d] of groups) sum += n * (d + ec);
      assert.equal(sum, TOTAL[v], `${v}-${e}`);
      if (groups.length === 2) assert.equal(groups[1][1], groups[0][1] + 1, `${v}-${e} kisa bloklar once`);
    }
  }
});

test('hizalama konumlari ve sayisi', () => {
  assert.deepEqual(_ALIGN[1], []);
  assert.deepEqual(_ALIGN[2], [6, 18]);
  assert.deepEqual(_ALIGN[7], [6, 22, 38]);
  assert.deepEqual(_ALIGN[10], [6, 28, 50]);
  for (let v = 2; v <= 10; v++) {
    assert.equal(_ALIGN[v].length, Math.floor(v / 7) + 2);
    assert.equal(_ALIGN[v][_ALIGN[v].length - 1], 17 + 4 * v - 7);
  }
});

test('bayt kipi kapasiteleri M ve L', () => {
  for (let v = 1; v <= 10; v++) {
    assert.equal(_capacity(v, 'M'), CAP.M[v], `${v}-M`);
    assert.equal(_capacity(v, 'L'), CAP.L[v], `${v}-L`);
  }
});

// ---- Veri kod sozcukleri ----

test('"A" 1-M veri kod sozcukleri: 0x40 0x14 0x10 ve EC/11 dolgu', () => {
  const cw = Array.from(_dataCodewords(new TextEncoder().encode('A'), 1, 'M'));
  assert.equal(cw.length, 16);
  assert.deepEqual(cw.slice(0, 3), [0x40, 0x14, 0x10]);
  for (let i = 3; i < 16; i++) assert.equal(cw[i], (i - 3) % 2 === 0 ? 0xEC : 0x11);
});

test('surum 10 karakter sayaci 16 bit', () => {
  // 0100 + 16 bit sayac (200 = 0x00C8) + ilk bayt.
  const bytes = new TextEncoder().encode(ascii(200));
  const cw = _dataCodewords(bytes, 10, 'M');
  assert.equal(cw.length, 216);
  assert.equal(cw[0], 0x40); // 0100 0000
  assert.equal(cw[1], 0x0C); // 0000 1100
  assert.equal(cw[2], (0x8 << 4) | (bytes[0] >> 4));
  // Surum 9: 8 bit sayac.
  const cw9 = _dataCodewords(bytes.slice(0, 100), 9, 'M');
  assert.equal(cw9[0], 0x40 | (100 >> 4));
  assert.equal(cw9[1], ((100 & 15) << 4) | (bytes[0] >> 4));
});

// ---- Matris yapisi ----

function checkFinder(qr, ox, oy) {
  for (let dy = -1; dy <= 7; dy++) for (let dx = -1; dx <= 7; dx++) {
    const x = ox + dx, y = oy + dy;
    if (x < 0 || y < 0 || x >= qr.size || y >= qr.size) continue;
    const d = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
    const want = d !== 2 && d !== 4; // 3x3 cekirdek, acik halka, koyu halka, acik ayirici
    assert.equal(at(qr, x, y), want, `bulucu (${ox},${oy}) +(${dx},${dy}) surum ${qr.version}`);
  }
}

function readFormat(qr) {
  const n = qr.size;
  let a = 0, b = 0;
  // Birinci kopya: bit i, i=0..14 (bit 0 en anlamsiz).
  const first = [];
  for (let i = 0; i <= 5; i++) first.push([8, i]);
  first.push([8, 7], [8, 8], [7, 8]);
  for (let i = 9; i < 15; i++) first.push([14 - i, 8]);
  const second = [];
  for (let i = 0; i < 8; i++) second.push([n - 1 - i, 8]);
  for (let i = 8; i < 15; i++) second.push([8, n - 15 + i]);
  first.forEach(([x, y], i) => { if (at(qr, x, y)) a |= 1 << i; });
  second.forEach(([x, y], i) => { if (at(qr, x, y)) b |= 1 << i; });
  return [a, b];
}

function readVersion(qr) {
  const n = qr.size;
  let a = 0, b = 0;
  for (let i = 0; i < 18; i++) {
    const p = n - 11 + (i % 3), q = Math.floor(i / 3);
    if (at(qr, p, q)) a |= 1 << i; // sag ust blok
    if (at(qr, q, p)) b |= 1 << i; // sol alt blok
  }
  return [a, b];
}

test('her surum ve duzeyde boyut, islev desenleri, bicim ve surum bilgisi', () => {
  for (const e of ['M', 'L']) for (let v = 1; v <= 10; v++) {
    const qr = qrEncode(ascii(CAP[e][v] - 3, v), { ecc: e, minVersion: v, maxVersion: v });
    assert.ok(qr, `${v}-${e}`);
    const n = qr.size;
    assert.equal(qr.version, v);
    assert.equal(qr.ecc, e);
    assert.equal(n, 17 + 4 * v);
    assert.ok(qr.modules instanceof Uint8Array);
    assert.equal(qr.modules.length, n * n);
    assert.ok(qr.mask >= 0 && qr.mask <= 7);
    checkFinder(qr, 0, 0);
    checkFinder(qr, n - 7, 0);
    checkFinder(qr, 0, n - 7);
    for (let i = 8; i < n - 8; i++) {
      assert.equal(at(qr, i, 6), i % 2 === 0, `zamanlama satiri ${v}-${e} x=${i}`);
      assert.equal(at(qr, 6, i), i % 2 === 0, `zamanlama sutunu ${v}-${e} y=${i}`);
    }
    assert.equal(at(qr, 8, n - 8), true, `karanlik modul ${v}-${e}`);
    if (v >= 2) {
      const c = _ALIGN[v][_ALIGN[v].length - 1];
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        assert.equal(at(qr, c + dx, c + dy), d !== 1, `hizalama ${v}-${e}`);
      }
    }
    const [fa, fb] = readFormat(qr);
    assert.equal(fa, _formatBits(e, qr.mask), `bicim kopya 1 ${v}-${e}`);
    assert.equal(fb, _formatBits(e, qr.mask), `bicim kopya 2 ${v}-${e}`);
    if (v >= 7) {
      const [va, vb] = readVersion(qr);
      assert.equal(va, _versionBits(v), `surum kopya 1 ${v}-${e}`);
      assert.equal(vb, _versionBits(v), `surum kopya 2 ${v}-${e}`);
    }
  }
});

test('zorlanan maske sonuca ve bicim bitlerine yansir', () => {
  for (let m = 0; m < 8; m++) {
    const qr = qrEncode('http://192.168.1.23:3000/?code=K7P2QX', { mask: m });
    assert.equal(qr.mask, m);
    assert.equal(qr.version, 3);
    assert.equal(qr.ecc, 'M');
    const [fa, fb] = readFormat(qr);
    assert.equal(fa, _formatBits('M', m));
    assert.equal(fb, _formatBits('M', m));
  }
});

// ---- Kapasite sinirlari ----

test('her surum ve duzeyde kapasite sinirinda tam sigan ve bir bayt fazlasi', () => {
  for (const e of ['M', 'L']) for (let v = 1; v <= 10; v++) {
    const fit = ascii(CAP[e][v], 100 + v);
    const over = ascii(CAP[e][v] + 1, 200 + v);
    const a = qrEncode(fit, { ecc: e });
    assert.equal(a && a.version, v, `${v}-${e} tam sigan en kucuk surumu secer`);
    assert.equal(qrEncode(over, { ecc: e, minVersion: v, maxVersion: v }), null, `${v}-${e} bir fazla sigmaz`);
    const b = qrEncode(over, { ecc: e });
    if (v < 10) assert.equal(b && b.version, v + 1, `${v}-${e} bir fazla ust surume gecer`);
    else assert.equal(b, null, `10-${e} bir fazla null`);
  }
});

test('qrEncodeBest once M sonra L; 272 bayt null', () => {
  assert.equal(qrEncodeBest(ascii(213)).ecc, 'M');
  assert.equal(qrEncodeBest(ascii(213)).version, 10);
  const l = qrEncodeBest(ascii(214));
  assert.equal(l.ecc, 'L');
  assert.equal(l.version, 9); // 214 bayt: M'ye hic sigmaz, L'de 9 (230) yeter
  assert.equal(qrEncodeBest(ascii(231)).version, 10);
  assert.equal(qrEncodeBest(ascii(271)).ecc, 'L');
  assert.equal(qrEncodeBest(ascii(272)), null);
  assert.equal(qrEncode(ascii(272), { ecc: 'L' }), null);
  // M once butun surumlerde denenir: 30 bayt 2-L'ye sigar ama 3-M secilir.
  const m = qrEncodeBest(ascii(30));
  assert.equal(m.ecc, 'M');
  assert.equal(m.version, 3);
  // maxVersion sinirlar.
  assert.equal(qrEncodeBest(ascii(30), { maxVersion: 2 }).ecc, 'L');
  assert.equal(qrEncodeBest(ascii(40), { maxVersion: 2 }), null);
});

test('UTF-8: Turkce harfler iki bayt sayilir', () => {
  const s7 = 'ş'.repeat(7); // 14 bayt
  assert.equal(qrEncode(s7).version, 1);
  assert.equal(qrEncode(s7 + 'a').version, 2); // 15 bayt
  assert.equal(qrEncodeBest('ğ'.repeat(135) + 'a').ecc, 'L'); // 271 bayt
  assert.equal(qrEncodeBest('ğ'.repeat(136)), null); // 272 bayt
  const cw = _dataCodewords(new TextEncoder().encode('ı'), 1, 'M');
  // 0100 00000010 11000100 10110001 0000: 0x40 0x2C 0x4B 0x10
  assert.deepEqual(Array.from(cw.slice(0, 4)), [0x40, 0x2C, 0x4B, 0x10]);
});

test('ornek adresler beklenen surumleri alir', () => {
  assert.equal(qrEncodeBest('http://192.168.1.23:3000/?code=K7P2QX').version, 3);
  assert.equal(qrEncodeBest('https://xxxx-xxxx-xxxx.trycloudflare.com/?code=K7P2QX').version, 4);
  assert.equal(qrEncodeBest('').version, 1);
});

test('gecersiz secenekler hata firlatir, metin olmayan girdi null', () => {
  assert.throws(() => qrEncode('a', { ecc: 'H' }), RangeError);
  assert.throws(() => qrEncode('a', { mask: 8 }), RangeError);
  assert.throws(() => qrEncode('a', { minVersion: 0 }), RangeError);
  assert.throws(() => qrEncode('a', { maxVersion: 11 }), RangeError);
  assert.equal(qrEncode(null), null);
  assert.equal(qrEncode(42), null);
  assert.equal(qrEncode('a', { minVersion: 5, maxVersion: 4 }), null);
});

// ---- Ceza puani ve maske secimi ----

test('ceza puani: tumu acik ve tumu koyu 21x21 = 2098, dama tahtasi 0', () => {
  const n = 21;
  assert.equal(_penalty(new Uint8Array(n * n), n), 2098);
  assert.equal(_penalty(new Uint8Array(n * n).fill(1), n), 2098);
  const board = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) board[y * n + x] = (x + y) & 1;
  assert.equal(_penalty(board, n), 0);
});

test('ceza puani: bulucuya benzer desen 40 puan', () => {
  // 11 genis, 1 yuksek: 00001011101 tek satirda; kosular (4 acik) N1'e girmez, sutunlar tek modul.
  const row = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
  const n = 11;
  const m = new Uint8Array(n * n);
  // Diger satirlari dama tahtasi yap ki N1/N2 katkisi sinirli kalsin; farki olcuyoruz.
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) m[y * n + x] = (x + y) & 1;
  const base = _penalty(m, n);
  for (let x = 0; x < n; x++) m[5 * n + x] = row[x];
  const withRow = _penalty(m, n);
  assert.ok(withRow - base >= 40, `fark ${withRow - base}`);
});

test('secilen maske sekiz maske icinde en dusuk cezali (esitlikte kucuk numara)', () => {
  for (const text of ['http://192.168.1.23:3000/?code=K7P2QX', ascii(150, 3), 'Nomos']) {
    const best = qrEncode(text);
    const scores = [];
    for (let m = 0; m < 8; m++) {
      const q = qrEncode(text, { mask: m });
      assert.equal(q.version, best.version);
      scores.push(_penalty(q.modules, q.size));
    }
    const min = Math.min(...scores);
    assert.equal(best.mask, scores.indexOf(min), `${text.slice(0, 10)}: ${scores}`);
    assert.deepEqual(best.modules, qrEncode(text, { mask: best.mask }).modules);
  }
});

test('ayni girdi ayni cikti (deterministik)', () => {
  const a = qrEncode('https://example.test/?code=ABC123');
  const b = qrEncode('https://example.test/?code=ABC123');
  assert.deepEqual(a, b);
  assert.equal(qrSvg(a), qrSvg(b));
  const c = qrEncode('https://example.test/?code=ABC124');
  assert.notDeepEqual(a.modules, c.modules);
});

// ---- qrMatrix ----

test('qrMatrix boolean[][] satir dizisi verir, sigmazsa null', () => {
  const qr = qrEncode('Nomos', { mask: 2 });
  const m = qrMatrix('Nomos', { mask: 2 });
  assert.equal(m.length, qr.size);
  for (let y = 0; y < qr.size; y++) {
    assert.equal(m[y].length, qr.size);
    for (let x = 0; x < qr.size; x++) assert.equal(m[y][x], at(qr, x, y));
  }
  assert.equal(typeof m[0][0], 'boolean');
  assert.equal(qrMatrix(ascii(272)), null);
});

// ---- qrSvg ----

test('qrSvg bicimi: viewBox, tek zemin, tek yol, sessiz bolge, oznitelikler', () => {
  const qr = qrEncode('http://192.168.1.23:3000/?code=K7P2QX');
  const n = qr.size + 8;
  const svg = qrSvg(qr);
  assert.match(svg, /^<svg [^>]*>.*<\/svg>$/s);
  const root = svg.slice(0, svg.indexOf('>') + 1);
  assert.ok(root.includes(`viewBox="0 0 ${n} ${n}"`), root);
  assert.ok(root.includes('shape-rendering="crispEdges"'));
  assert.ok(root.includes('aria-hidden="true"'));
  assert.ok(root.includes('focusable="false"'));
  assert.ok(root.includes('class="qr-svg"'));
  assert.ok(root.includes('xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(!/\swidth=/.test(root) && !/\sheight=/.test(root), 'kokte width/height yok');
  assert.equal((svg.match(/<rect/g) || []).length, 1);
  assert.equal((svg.match(/<path/g) || []).length, 1);
  assert.ok(svg.includes(`<rect width="${n}" height="${n}" fill="#ffffff"/>`));
  assert.ok(svg.includes('fill="#000000"'));
  assert.ok(!svg.includes('192.168'), 'kullanici metni SVG icine girmez');

  // Yol: her kosu "M{x} {y}h{w}v1h-{w}z"; koyu modullerle birebir ortusmeli ve yan yana koyular birlesmeli.
  const d = svg.match(/ d="([^"]*)"/)[1];
  const runs = [...d.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)];
  assert.equal(runs.map((r) => r[0]).join(''), d, 'yol yalniz kosulardan olusur');
  const painted = new Uint8Array(qr.size * qr.size);
  let prevEnd = new Map();
  for (const [, xs, ys, ws, ws2] of runs) {
    const x = +xs - 4, y = +ys - 4, w = +ws;
    assert.equal(w, +ws2);
    assert.ok(x >= 0 && y >= 0 && x + w <= qr.size && y < qr.size, 'sessiz bolgeye tasma yok');
    assert.notEqual(prevEnd.get(y), x, 'bitisik kosular birlesmis olmali');
    for (let i = 0; i < w; i++) painted[y * qr.size + x + i] = 1;
    prevEnd.set(y, x + w);
  }
  assert.deepEqual(painted, qr.modules);
});

test('qrSvg secenekleri: sessiz bolge, renk, sinif; tehlikeli deger reddedilir', () => {
  const qr = qrEncode('A');
  const svg = qrSvg(qr, { quiet: 2, light: '#fff', dark: 'rgb(10, 20, 30)', className: 'qr-svg big' });
  assert.ok(svg.includes('viewBox="0 0 25 25"'));
  assert.ok(svg.includes('fill="#fff"'));
  assert.ok(svg.includes('fill="rgb(10, 20, 30)"'));
  assert.ok(svg.includes('class="qr-svg big"'));
  assert.ok(svg.includes('M2 2h7v1h-7z'), 'sol ust bulucunun ilk satiri sessiz bolgeden sonra baslar');
  const bad = qrSvg(qr, { light: '"/><script>', dark: 'x" onload="y', className: '"><b' });
  assert.ok(!bad.includes('<script') && !bad.includes('onload') && !bad.includes('<b'));
  assert.ok(bad.includes('fill="#ffffff"') && bad.includes('fill="#000000"') && bad.includes('class="qr-svg"'));
  assert.ok(qrSvg(qr, { quiet: 0 }).includes('viewBox="0 0 21 21"'));
  assert.equal(qrSvg(null), '');
});
