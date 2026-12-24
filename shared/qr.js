// QR kodlayici (SPEC-v14 5.1): bayt kipi, surum 1-10, duzey M ve L. Ice aktarimi yoktur; tarayici /shared/qr.js,
// Node testi ../shared/qr.js ile yukler. Kurgusal Model BM kriz haritasi; zararsiz yardimci kod.
// QR Code Model 2 (ISO/IEC 18004). Kapsam bilerek dar: yalniz bayt kipi (mod 0100, UTF-8, ECI basligi yok),
// surum 1-10, hata duzeltme M ve L. Moduller satir sirasiyla tutulur: modules[y * size + x], 1 = koyu.

// ---- GF(256), indirgeme polinomu x^8 + x^4 + x^3 + x^2 + 1 (0x11D), uretec alfa = 2 ----

export const _gfExp = new Uint8Array(512);
export const _gfLog = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    _gfExp[i] = x;
    _gfLog[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11D;
  }
  // exp[255..511] tekrar eder; carpimda mod 255 almadan dizine erisilir.
  for (let i = 255; i < 512; i++) _gfExp[i] = _gfExp[i - 255];
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return _gfExp[_gfLog[a] + _gfLog[b]];
}

// Uretec polinomu prod(x - alfa^i), i = 0..n-1. Katsayilar yuksek dereceden alcaga, ilki 1 (n+1 adet).
export function _rsGenerator(n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) {
      next[j] ^= g[j];
      next[j + 1] ^= gfMul(g[j], _gfExp[i]);
    }
    g = next;
  }
  return Uint8Array.from(g);
}

// Veri kod sozcuklerinin n adet EC kod sozcugu: data(x) * x^n mod g(x).
export function _rsEncode(data, n) {
  const g = _rsGenerator(n);
  const rem = new Uint8Array(n);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.copyWithin(0, 1);
    rem[n - 1] = 0;
    if (factor !== 0) for (let i = 0; i < n; i++) rem[i] ^= gfMul(g[i + 1], factor);
  }
  return rem;
}

// ---- Tablolar (ISO 18004 Tablo 9 ve Ek E) ----

// _BLOCKS[ecc][surum] = [blok basina EC, [adet, veri], [adet, veri]?]. Iki gruplu surumlerde kisa bloklar once.
export const _BLOCKS = {
  M: [null,
    [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]],
    [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]]],
  L: [null,
    [7, [1, 19]], [10, [1, 34]], [15, [1, 55]], [20, [1, 80]], [26, [1, 108]],
    [18, [2, 68]], [20, [2, 78]], [24, [2, 97]], [30, [2, 116]], [18, [2, 68], [2, 69]]],
};

// Hizalama deseni merkez koordinatlari (satir ve sutun icin ayni kume).
export const _ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const ECC_BITS = { L: 1, M: 0 };

function dataCodewordCount(version, ecc) {
  const [, ...groups] = _BLOCKS[ecc][version];
  let sum = 0;
  for (const [n, d] of groups) sum += n * d;
  return sum;
}

const countBits = (version) => (version <= 9 ? 8 : 16);

// Bayt kipinde sigan en fazla bayt: mod gostergesi 4 bit + karakter sayaci.
export function _capacity(version, ecc) {
  return Math.floor((dataCodewordCount(version, ecc) * 8 - 4 - countBits(version)) / 8);
}

// ---- Bicim ve surum bilgisi ----

// 15 bit: (EC 2 bit + maske 3 bit) << 10 | BCH(15,5) kalani (uretec 0x537), sonra XOR 0x5412.
export function _formatBits(ecc, mask) {
  const data = (ECC_BITS[ecc] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | (rem & 0x3FF)) ^ 0x5412;
}

// 18 bit: surum 6 bit << 12 | BCH(18,6) kalani (uretec 0x1F25).
export function _versionBits(v) {
  let rem = v;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
  return (v << 12) | (rem & 0xFFF);
}

// ---- Veri bit akisi ----

// Bayt dizisinden surum ve duzeyin veri kod sozcukleri: 0100 + sayac + baytlar + sonlandirici + bayta tamamlama
// + 0xEC/0x11 dolgu. Sigmazsa null.
export function _dataCodewords(bytes, version, ecc) {
  const total = dataCodewordCount(version, ecc);
  if (bytes.length > _capacity(version, ecc)) return null;
  const out = new Uint8Array(total);
  let bitLen = 0;
  const put = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      if ((val >>> i) & 1) out[bitLen >>> 3] |= 0x80 >>> (bitLen & 7);
      bitLen++;
    }
  };
  put(0b0100, 4);
  put(bytes.length, countBits(version));
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, total * 8 - bitLen)); // sonlandirici
  bitLen = (bitLen + 7) & ~7; // bayta tamamlama (sifirlar zaten yerinde)
  for (let i = bitLen >>> 3, pad = 0xEC; i < total; i++, pad ^= 0xEC ^ 0x11) out[i] = pad;
  return out;
}

// Bloklara bol, her bloga EC ekle, once veri sonra EC sozcuklerini sutun sutun serpistir.
function interleave(data, version, ecc) {
  const [ec, ...groups] = _BLOCKS[ecc][version];
  const blocks = [];
  let off = 0;
  for (const [n, d] of groups) {
    for (let i = 0; i < n; i++) {
      const part = data.slice(off, off + d);
      off += d;
      blocks.push({ data: part, ec: _rsEncode(part, ec) });
    }
  }
  const out = [];
  const maxData = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < maxData; i++) for (const b of blocks) if (i < b.data.length) out.push(b.data[i]);
  for (let i = 0; i < ec; i++) for (const b of blocks) out.push(b.ec[i]);
  return out;
}

// ---- Matris ----

function makeGrid(version) {
  const size = 17 + 4 * version;
  const modules = new Uint8Array(size * size);
  const isFn = new Uint8Array(size * size);
  const set = (x, y, dark) => { modules[y * size + x] = dark ? 1 : 0; isFn[y * size + x] = 1; };

  // Zamanlama desenleri (satir 6 ve sutun 6); bulucular ve hizalamalar ustune yazar.
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }

  // Bulucu desenleri + ayiricilar (merkezden Chebyshev uzakligi 2 ve 4 acik).
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      set(x, y, d !== 2 && d !== 4);
    }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);

  // Hizalama desenleri (bulucularla cakisan uc kose atlanir).
  const al = _ALIGN[version];
  const last = al.length - 1;
  for (let i = 0; i < al.length; i++) for (let j = 0; j < al.length; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      set(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }

  // Bicim alanini ayir (sonra yazilir) ve karanlik modul.
  for (let i = 0; i < 9; i++) { if (i !== 6) { set(8, i, false); set(i, 8, false); } }
  for (let i = 0; i < 8; i++) { set(size - 1 - i, 8, false); set(8, size - 1 - i, false); }
  set(8, size - 8, true);

  // Surum bilgisi (7+): iki 6x3 blok, sag ust ve sol alt.
  if (version >= 7) {
    const bits = _versionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, dark);
      set(b, a, dark);
    }
  }
  return { size, modules, isFn };
}

function drawFormat(modules, size, ecc, mask) {
  const bits = _formatBits(ecc, mask);
  const bit = (i) => (bits >>> i) & 1;
  const put = (x, y, v) => { modules[y * size + x] = v; };
  // Birinci kopya: sol ust bulucunun cevresi (bit 0 en anlamsiz).
  for (let i = 0; i <= 5; i++) put(8, i, bit(i));
  put(8, 7, bit(6));
  put(8, 8, bit(7));
  put(7, 8, bit(8));
  for (let i = 9; i < 15; i++) put(14 - i, 8, bit(i));
  // Ikinci kopya: sag ust (satir 8) ve sol alt (sutun 8).
  for (let i = 0; i < 8; i++) put(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) put(8, size - 15 + i, bit(i));
  put(8, size - 8, 1); // karanlik modul
}

// Zikzak: sag alttan baslayip ikili sutunlarla sola; sutun 6 (zamanlama) atlanir. Kalan bitler 0 kalir.
function drawCodewords(modules, isFn, size, codewords) {
  const totalBits = codewords.length * 8;
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const y = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        if (isFn[y * size + x]) continue;
        if (i < totalBits) {
          modules[y * size + x] = (codewords[i >>> 3] >>> (7 - (i & 7))) & 1;
          i++;
        }
      }
    }
  }
}

// Sekiz maske kosulu; i satir (y), j sutun (x). true ise modul tersine cevrilir.
const MASKS = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i + j) % 2) + ((i * j) % 3)) % 2 === 0,
];

function applyMask(modules, isFn, size, mask) {
  const f = MASKS[mask];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const k = y * size + x;
    if (!isFn[k] && f(y, x)) modules[k] ^= 1;
  }
}

// ---- Ceza puani (N1=3, N2=3, N3=40, N4=10) ----

const P1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
const P2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];

export function _penalty(modules, size) {
  let score = 0;
  const get = (x, y) => modules[y * size + x];
  // Kural 1: satir ve sutunda 5+ ayni renk kosu: 3 + (uzunluk - 5).
  // Kural 3: 1:1:3:1:1 deseni bir yaninda 4 acik modulle (10111010000 ya da 00001011101), matris icinde.
  // Bilinen sapma (v14 inceleme R4-6): sessiz bolge acik sayilmaz, kenara bitisik desen cezalanmaz (bazi kutuphaneler
  // cezalandirir). Yalniz maske secimini etkileyebilir; uretilen kod gecerlidir (cozucu bicim bitlerindeki maskeyi kullanir).
  for (let pass = 0; pass < 2; pass++) {
    const cell = pass === 0 ? (a, b) => get(b, a) : (a, b) => get(a, b);
    for (let a = 0; a < size; a++) {
      let run = 1;
      for (let b = 1; b <= size; b++) {
        if (b < size && cell(a, b) === cell(a, b - 1)) { run++; continue; }
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
      for (let b = 0; b + 11 <= size; b++) {
        let m1 = true, m2 = true;
        for (let k = 0; k < 11 && (m1 || m2); k++) {
          const v = cell(a, b + k);
          if (v !== P1[k]) m1 = false;
          if (v !== P2[k]) m2 = false;
        }
        if (m1) score += 40;
        if (m2) score += 40;
      }
    }
  }
  // Kural 2: 2x2 ayni renk blok basina 3.
  for (let y = 0; y + 1 < size; y++) for (let x = 0; x + 1 < size; x++) {
    const c = get(x, y);
    if (c === get(x + 1, y) && c === get(x, y + 1) && c === get(x + 1, y + 1)) score += 3;
  }
  // Kural 4: koyu oraninin %50'den her tam 5 puanlik sapmasi 10.
  let dark = 0;
  for (let k = 0; k < size * size; k++) dark += modules[k];
  const pct = (dark * 100) / (size * size);
  score += 10 * Math.floor(Math.abs(pct - 50) / 5);
  return score;
}

// ---- Dis arayuz ----

function checkVersion(v, name) {
  if (!Number.isInteger(v) || v < 1 || v > 10) throw new RangeError(`qr: ${name} 1-10 olmali`);
}

// text: dize. Doner: { version, ecc, mask, size, modules: Uint8Array(size*size) } ya da sigmazsa null.
// Gecersiz secenek (programci hatasi) RangeError firlatir; dize olmayan metin null doner.
export function qrEncode(text, { ecc = 'M', minVersion = 1, maxVersion = 10, mask = -1 } = {}) {
  if (ecc !== 'M' && ecc !== 'L') throw new RangeError('qr: ecc M ya da L olmali');
  checkVersion(minVersion, 'minVersion');
  checkVersion(maxVersion, 'maxVersion');
  if (!Number.isInteger(mask) || mask < -1 || mask > 7) throw new RangeError('qr: mask -1..7 olmali');
  if (typeof text !== 'string') return null;
  const bytes = new TextEncoder().encode(text);
  let version = 0;
  for (let v = minVersion; v <= maxVersion; v++) {
    if (bytes.length <= _capacity(v, ecc)) { version = v; break; }
  }
  if (!version) return null;

  const codewords = interleave(_dataCodewords(bytes, version, ecc), version, ecc);
  const { size, modules: base, isFn } = makeGrid(version);
  drawCodewords(base, isFn, size, codewords);

  const build = (m) => {
    const out = base.slice();
    applyMask(out, isFn, size, m);
    drawFormat(out, size, ecc, m);
    return out;
  };
  let bestMask = mask, bestModules = null;
  if (mask >= 0) {
    bestModules = build(mask);
  } else {
    // Esitlikte kucuk numarali maske kalir.
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const cand = build(m);
      const s = _penalty(cand, size);
      if (s < bestScore) { bestScore = s; bestMask = m; bestModules = cand; }
    }
  }
  return { version, ecc, mask: bestMask, size, modules: bestModules };
}

// Once M (butun surumlerde), sigmazsa L.
export function qrEncodeBest(text, { maxVersion = 10 } = {}) {
  return qrEncode(text, { ecc: 'M', maxVersion }) || qrEncode(text, { ecc: 'L', maxVersion });
}

// boolean[][] satir dizisi: m[y][x], true = koyu.
export function qrMatrix(text, opts) {
  const qr = qrEncode(text, opts);
  if (!qr) return null;
  const rows = [];
  for (let y = 0; y < qr.size; y++) {
    const row = new Array(qr.size);
    for (let x = 0; x < qr.size; x++) row[x] = qr.modules[y * qr.size + x] === 1;
    rows.push(row);
  }
  return rows;
}

// Oznitelige giden degerler yalniz guvenli karakterlerden olusabilir; degilse varsayilan kullanilir.
const SAFE_COLOR = /^[#a-zA-Z0-9(),.% ]{1,64}$/;
const SAFE_CLASS = /^[A-Za-z0-9_ -]{1,128}$/;

// SVG dizgisi: viewBox "0 0 N N" (N = size + 2*quiet), tek zemin rect + tek path; satir basina yan yana koyu
// moduller tek kosu. Kullanici metni icermez; innerHTML ile basilmasi guvenli.
export function qrSvg(qr, { quiet = 4, light = '#ffffff', dark = '#000000', className = 'qr-svg' } = {}) {
  if (!qr || !qr.modules || !Number.isInteger(qr.size)) return '';
  const q = Number.isInteger(quiet) && quiet >= 0 && quiet <= 64 ? quiet : 4;
  const fillLight = typeof light === 'string' && SAFE_COLOR.test(light) ? light : '#ffffff';
  const fillDark = typeof dark === 'string' && SAFE_COLOR.test(dark) ? dark : '#000000';
  const cls = typeof className === 'string' && SAFE_CLASS.test(className) ? className : 'qr-svg';
  const { size, modules } = qr;
  const n = size + 2 * q;
  let d = '';
  for (let y = 0; y < size; y++) {
    let x = 0;
    while (x < size) {
      if (!modules[y * size + x]) { x++; continue; }
      let w = 1;
      while (x + w < size && modules[y * size + x + w]) w++;
      d += `M${x + q} ${y + q}h${w}v1h-${w}z`;
      x += w;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" class="${cls}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" `
    + `aria-hidden="true" focusable="false"><rect width="${n}" height="${n}" fill="${fillLight}"/>`
    + `<path fill="${fillDark}" d="${d}"/></svg>`;
}
