// Bagimsiz QR cozucu (SPEC-v14 bolum 5.1; tasarim-qr-davet.md 2.2 A). Test yardimcisidir: dosya adi .test.js ile
// bitmez, npm test onu ayrica kosturmaz, testler ice aktarir.
//
// BAGIMSIZLIK: bu dosya depodaki QR kodlayicisini (shared klasorundeki qr modulu) ICE AKTARMAZ ve onu okuyarak
// yazilmadi; kodlayici yolu burada bilerek yazilmaz, cunku testler bu dosyada o yolun gecmedigini grep ile denetler. Kodlayiciyi baska bir ajan yazdi; cozucu
// butun tablolari (GF(256) 0x11D, blok yapisi, hizalama konumlari, bicim BCH(15,5) 0x537, surum BCH(18,6) 0x1F25,
// sekiz maske formulu, zikzak sirasi) QR standardindan kendisi kurar. Amac, kodlayici ile cozucunun ayni hatayi
// paylasmamasi: ikisi ayni tablodan beslenseydi gidis donus testi yanlis bir tabloyu da "dogru" diye gecirirdi.
//
// qrDecode(modules, size): modules Uint8Array(size*size) (satir duzeni, indeks y*size+x) ya da boolean[][] ([satir][sutun]);
// 1/true = koyu. Doner: { ok: true, text, bytes, version, ecc, mask, formatOk, versionOk, syndromesOk } ya da
// { ok: false, reason }. Cozucu hata DUZELTMEZ: bicim bilgisi iki kopyada birebir ayni ve BCH kalani sifir olmali,
// her Reed-Solomon blogunun butun sendromlari sifir olmali, dolgu duzeni ve kalan bitler kurala uymali. Bu yuzden tek
// bir bozuk modul ok:false verir. Yalniz bayt kipi (0100), surum 1-10. Surum 1-6'da surum bilgisi yoktur; versionOk true.

// ---- GF(256), ilkel polinom x^8+x^4+x^3+x^2+1 (0x11D), alfa = 2 ----
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

// ---- Blok yapisi: surum -> duzey -> [blok basina EC kod sozcugu, [blok sayisi, blok basina veri kod sozcugu]...] ----
const BLOCKS = {
  1: { L: [7, [1, 19]], M: [10, [1, 16]], Q: [13, [1, 13]], H: [17, [1, 9]] },
  2: { L: [10, [1, 34]], M: [16, [1, 28]], Q: [22, [1, 22]], H: [28, [1, 16]] },
  3: { L: [15, [1, 55]], M: [26, [1, 44]], Q: [18, [2, 17]], H: [22, [2, 13]] },
  4: { L: [20, [1, 80]], M: [18, [2, 32]], Q: [26, [2, 24]], H: [16, [4, 9]] },
  5: { L: [26, [1, 108]], M: [24, [2, 43]], Q: [18, [2, 15], [2, 16]], H: [22, [2, 11], [2, 12]] },
  6: { L: [18, [2, 68]], M: [16, [4, 27]], Q: [24, [4, 19]], H: [28, [4, 15]] },
  7: { L: [20, [2, 78]], M: [18, [4, 31]], Q: [18, [2, 14], [4, 15]], H: [26, [4, 13], [1, 14]] },
  8: { L: [24, [2, 97]], M: [22, [2, 38], [2, 39]], Q: [22, [4, 18], [2, 19]], H: [26, [4, 14], [2, 15]] },
  9: { L: [30, [2, 116]], M: [22, [3, 36], [2, 37]], Q: [20, [4, 16], [4, 17]], H: [24, [4, 12], [4, 13]] },
  10: { L: [18, [2, 68], [2, 69]], M: [26, [4, 43], [1, 44]], Q: [24, [6, 19], [2, 20]], H: [28, [6, 15], [2, 16]] },
};
// Standarttaki toplam kod sozcugu sayisi (veri + EC); asagida islev modullerinden de yeniden hesaplanip karsilastirilir.
const TOTAL_CODEWORDS = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

// Bicim bilgisinin iki duzey biti: L=01, M=00, Q=11, H=10.
const ECC_FROM_BITS = ['M', 'L', 'H', 'Q'];
const ECC_TO_BITS = { M: 0, L: 1, H: 2, Q: 3 };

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

// Polinom kalani (GF(2)): value'nun gen'e bolumunden kalan.
function bchRemainder(value, gen) {
  const genLen = 32 - Math.clz32(gen);
  let v = value;
  for (let bit = 31 - Math.clz32(v); bit >= genLen - 1; bit = 31 - Math.clz32(v)) {
    if (v === 0) break;
    v ^= gen << (bit - (genLen - 1));
  }
  return v;
}

// Bicim kod sozcugu (maskeli 15 bit) duzey ve maskeden.
export function _formatBits(ecc, mask) {
  const data = (ECC_TO_BITS[ecc] << 3) | mask;
  return ((data << 10) | bchRemainder(data << 10, 0x537)) ^ 0x5412;
}
// Surum kod sozcugu (18 bit).
export function _versionBits(version) {
  return (version << 12) | bchRemainder(version << 12, 0x1f25);
}
export function _blockSpec(version, ecc) {
  const row = BLOCKS[version] && BLOCKS[version][ecc];
  if (!row) return null;
  const [ecPerBlock, ...groups] = row;
  const blocks = [];
  for (const [count, dataLen] of groups) for (let k = 0; k < count; k++) blocks.push(dataLen);
  return { ecPerBlock, dataLens: blocks, dataCodewords: blocks.reduce((a, b) => a + b, 0), totalCodewords: TOTAL_CODEWORDS[version] };
}

// Islev modulu haritasi (1 = islev modulu, veri degil). Isaret yalniz yer bilgisidir; renk ayrica denetlenir.
export function _functionMap(version) {
  const size = 17 + 4 * version;
  const fn = new Uint8Array(size * size);
  const mark = (x, y) => { if (x >= 0 && y >= 0 && x < size && y < size) fn[y * size + x] = 1; };
  // Bulucular + ayiricilar: her kosede 8x8.
  for (const [cx, cy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
    for (let dy = -1; dy <= 7; dy++) for (let dx = -1; dx <= 7; dx++) mark(cx + dx, cy + dy);
  }
  // Zamanlama.
  for (let k = 0; k < size; k++) { mark(6, k); mark(k, 6); }
  // Hizalama.
  const pos = ALIGN[version];
  for (const ay of pos) for (const ax of pos) {
    if ((ax === 6 && ay === 6) || (ax === 6 && ay === size - 7) || (ax === size - 7 && ay === 6)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) mark(ax + dx, ay + dy);
  }
  // Bicim alanlari (karanlik modul dahil).
  for (let k = 0; k <= 8; k++) { mark(8, k); mark(k, 8); }
  for (let k = 0; k < 8; k++) { mark(size - 1 - k, 8); mark(8, size - 1 - k); }
  // Surum alanlari.
  if (version >= 7) {
    for (let a = 0; a < 6; a++) for (let b = 0; b < 3; b++) { mark(a, size - 11 + b); mark(size - 11 + b, a); }
  }
  return fn;
}

// Yukleme aninda tablo tutarliligi: veri modulu sayisi / 8 = toplam kod sozcugu; veri + EC = toplam.
for (let v = 1; v <= 10; v++) {
  const fn = _functionMap(v);
  let free = 0;
  for (const b of fn) if (!b) free++;
  if (Math.floor(free / 8) !== TOTAL_CODEWORDS[v]) throw new Error(`qr-cozucu: surum ${v} modul sayisi tutmuyor (${free})`);
  for (const ecc of ['L', 'M', 'Q', 'H']) {
    const s = _blockSpec(v, ecc);
    if (s.dataCodewords + s.ecPerBlock * s.dataLens.length !== TOTAL_CODEWORDS[v]) {
      throw new Error(`qr-cozucu: surum ${v}-${ecc} blok tablosu tutmuyor`);
    }
  }
}

function fail(reason) {
  return { ok: false, reason };
}

function toGrid(modules, size) {
  if (!Number.isInteger(size) || size < 21) return null;
  const g = new Uint8Array(size * size);
  if (modules instanceof Uint8Array || (Array.isArray(modules) && !Array.isArray(modules[0]))) {
    if (modules.length !== size * size) return null;
    for (let k = 0; k < g.length; k++) g[k] = modules[k] ? 1 : 0;
    return g;
  }
  if (Array.isArray(modules)) {
    if (modules.length !== size) return null;
    for (let y = 0; y < size; y++) {
      const row = modules[y];
      if (!row || row.length !== size) return null;
      for (let x = 0; x < size; x++) g[y * size + x] = row[x] ? 1 : 0;
    }
    return g;
  }
  return null;
}

export function qrDecode(modules, size) {
  if (!Number.isInteger(size) || size < 21 || (size - 17) % 4 !== 0) return fail(`gecersiz boyut ${size}`);
  const version = (size - 17) / 4;
  if (version > 10) return fail(`surum ${version} desteklenmiyor (1-10)`);
  const g = toGrid(modules, size);
  if (!g) return fail('modul dizisi boyutla uyusmuyor');
  const at = (x, y) => g[y * size + x];

  // Bulucular ve ayiricilar.
  for (const [cx, cy, name] of [[0, 0, 'sol ust'], [size - 7, 0, 'sag ust'], [0, size - 7, 'sol alt']]) {
    for (let dy = -1; dy <= 7; dy++) for (let dx = -1; dx <= 7; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      let want;
      if (dx === -1 || dy === -1 || dx === 7 || dy === 7) want = 0;
      else {
        const d = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
        want = d === 2 ? 0 : 1;
      }
      if (at(x, y) !== want) return fail(`${name} bulucu/ayirici bozuk (${x},${y})`);
    }
  }
  // Zamanlama.
  for (let k = 8; k < size - 8; k++) {
    const want = k % 2 === 0 ? 1 : 0;
    if (at(k, 6) !== want) return fail(`yatay zamanlama bozuk (${k},6)`);
    if (at(6, k) !== want) return fail(`dikey zamanlama bozuk (6,${k})`);
  }
  // Karanlik modul.
  if (at(8, size - 8) !== 1) return fail('karanlik modul yok');
  // Hizalama desenleri.
  const pos = ALIGN[version];
  for (const ay of pos) for (const ax of pos) {
    if ((ax === 6 && ay === 6) || (ax === 6 && ay === size - 7) || (ax === size - 7 && ay === 6)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const want = Math.max(Math.abs(dx), Math.abs(dy)) === 1 ? 0 : 1;
      if (at(ax + dx, ay + dy) !== want) return fail(`hizalama deseni bozuk (${ax + dx},${ay + dy})`);
    }
  }

  // Bicim bilgisi, iki kopya. Bit i (0 = en dusuk) konumlari.
  let f1 = 0, f2 = 0;
  for (let i = 0; i <= 5; i++) f1 |= at(8, i) << i;
  f1 |= at(8, 7) << 6;
  f1 |= at(8, 8) << 7;
  f1 |= at(7, 8) << 8;
  for (let i = 9; i < 15; i++) f1 |= at(14 - i, 8) << i;
  for (let i = 0; i < 8; i++) f2 |= at(size - 1 - i, 8) << i;
  for (let i = 8; i < 15; i++) f2 |= at(8, size - 15 + i) << i;
  if (f1 !== f2) return fail('bicim bilgisinin iki kopyasi farkli');
  const fRaw = f1 ^ 0x5412;
  if (bchRemainder(fRaw, 0x537) !== 0) return fail('bicim bilgisi BCH denetimini gecmedi');
  const fData = fRaw >> 10;
  const ecc = ECC_FROM_BITS[fData >> 3];
  const mask = fData & 7;

  // Surum bilgisi (7+).
  if (version >= 7) {
    let v1 = 0, v2 = 0;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3), b = Math.floor(i / 3);
      v1 |= at(a, b) << i;
      v2 |= at(b, a) << i;
    }
    if (v1 !== v2) return fail('surum bilgisinin iki kopyasi farkli');
    if (bchRemainder(v1, 0x1f25) !== 0) return fail('surum bilgisi BCH denetimini gecmedi');
    if (v1 >> 12 !== version) return fail(`surum bilgisi ${v1 >> 12}, boyuttan cikan ${version}`);
  }

  // Maskeyi kaldir, zikzak oku.
  const fn = _functionMap(version);
  const maskFn = MASKS[mask];
  const total = TOTAL_CODEWORDS[version];
  const raw = new Uint8Array(total);
  let bitIndex = 0;
  let remainderBad = false;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const y = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        if (fn[y * size + x]) continue;
        const bit = at(x, y) ^ (maskFn(y, x) ? 1 : 0);
        if (bitIndex < total * 8) {
          if (bit) raw[bitIndex >> 3] |= 0x80 >> (bitIndex & 7);
        } else if (bit) {
          remainderBad = true;
        }
        bitIndex++;
      }
    }
  }
  if (remainderBad) return fail('kalan bitler sifir degil');

  // Serpistirmeyi geri al.
  const spec = _blockSpec(version, ecc);
  const nb = spec.dataLens.length;
  const blocks = spec.dataLens.map((d) => ({ data: [], ec: [] }));
  const maxData = Math.max(...spec.dataLens);
  let p = 0;
  for (let i = 0; i < maxData; i++) for (let b = 0; b < nb; b++) if (i < spec.dataLens[b]) blocks[b].data.push(raw[p++]);
  for (let i = 0; i < spec.ecPerBlock; i++) for (let b = 0; b < nb; b++) blocks[b].ec.push(raw[p++]);
  if (p !== total) return fail('blok yapisi kod sozcugu sayisiyla uyusmuyor');

  // Reed-Solomon sendromlari: S_i = r(alfa^i), i = 0..ec-1; hepsi sifir olmali.
  for (let b = 0; b < nb; b++) {
    const cw = blocks[b].data.concat(blocks[b].ec);
    for (let i = 0; i < spec.ecPerBlock; i++) {
      const a = EXP[i];
      let s = 0;
      for (const c of cw) s = gfMul(s, a) ^ c;
      if (s !== 0) return fail(`blok ${b + 1}/${nb} sendrom ${i} sifir degil`);
    }
  }

  // Veri akisi.
  const data = [];
  for (const blk of blocks) data.push(...blk.data);
  const nbits = data.length * 8;
  let pos2 = 0;
  const read = (n) => {
    let v = 0;
    for (let k = 0; k < n; k++) {
      v = (v << 1) | ((data[pos2 >> 3] >> (7 - (pos2 & 7))) & 1);
      pos2++;
    }
    return v;
  };
  if (nbits < 4) return fail('veri yok');
  const mode = read(4);
  if (mode !== 0b0100) return fail(`kip ${mode.toString(2).padStart(4, '0')} desteklenmiyor (yalniz bayt 0100)`);
  const countBits = version <= 9 ? 8 : 16;
  const count = read(countBits);
  if (pos2 + count * 8 > nbits) return fail('bayt sayaci kapasiteyi asiyor');
  const bytes = new Uint8Array(count);
  for (let k = 0; k < count; k++) bytes[k] = read(8);
  // Sonlandirici: en cok 4 sifir bit (yer kalmadiysa daha az).
  const term = Math.min(4, nbits - pos2);
  if (read(term) !== 0) return fail('sonlandirici sifir degil');
  // Bayt sinirina sifir dolgu.
  const padBits = (8 - (pos2 % 8)) % 8;
  if (read(padBits) !== 0) return fail('bayt dolgusu sifir degil');
  // Dolgu kod sozcukleri: 0xEC, 0x11 donusumlu.
  for (let k = 0; pos2 < nbits; k++) {
    const want = k % 2 === 0 ? 0xec : 0x11;
    if (read(8) !== want) return fail('dolgu kod sozcukleri EC/11 duzeninde degil');
  }

  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return fail('baytlar gecerli UTF-8 degil');
  }
  return { ok: true, text, bytes, version, ecc, mask, formatOk: true, versionOk: true, syndromesOk: true };
}
