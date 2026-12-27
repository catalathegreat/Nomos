// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v35 asama 3, saf kisim: shared/xlsx.js
// (bagimliliksiz .xlsx okuyucu: ZIP merkez dizini, bit 3 veri tanimlayicisi, sifreli kayit reddi, tavanlar) ve
// shared/gov-import.js (etiket sozlugu, deger ayristirici, sayfa eslemesi, yapistirma). Butun dosyalar test icinde node:zlib ile
// uretilir; ornek dosyanin yapisini taklit eden sentetik sayfalar kullanilir, gercek dosyaya bagli degildir. Rakamlar ve adlar
// komitenin kurgusal senaryosudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import {
  readXlsx, openZip, zipEntries, crc32, decodeXml, parseSheet, parseSharedStrings, inflateRawStream, colLetters, colNumber, XLSX_LIMITS,
} from '../../shared/xlsx.js';
import {
  importXlsx, importWorkbook, parsePasted, parseTsv, labelKey, labelTarget, parseLevel, parseAmount, parseFieldValue, parseNumber,
  sheetKind, rawText,
} from '../../shared/gov-import.js';
import { GOV_FIELDS, FIELD_SECTIONS, GOV_LIMITS, normalizeGov, govField } from '../../shared/gov.js';
import { GOV_PATCH_KEYS } from '../../server/ops-gov.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import * as CUR from '../../shared/currencies.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------- sentetik ZIP / xlsx

const inflate = (b, { maxBytes } = {}) => zlib.inflateRawSync(b, maxBytes && Number.isFinite(maxBytes) ? { maxOutputLength: maxBytes } : {});

// entries: [{ name, data, method = 8, descriptor = false, flags = 0, size?, crc?, utf8 = false }]
function makeZip(entries, { zip64Marker = false } = {}) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const method = e.method ?? 8;
    const comp = e.comp || (method === 8 ? zlib.deflateRawSync(data) : data);
    const name = Buffer.from(e.name, 'utf8');
    const flags = (e.flags || 0) | (e.descriptor ? 0x8 : 0) | (e.utf8 ? 0x800 : 0);
    const crc = e.crc ?? zlib.crc32(data);
    const size = e.size ?? data.length;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(e.descriptor ? 0 : crc, 14); lh.writeUInt32LE(e.descriptor ? 0 : comp.length, 18); lh.writeUInt32LE(e.descriptor ? 0 : size, 22);
    lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    const parts = [lh, name, comp];
    if (e.descriptor) {
      const dd = Buffer.alloc(16);
      dd.writeUInt32LE(0x08074b50, 0); dd.writeUInt32LE(crc, 4); dd.writeUInt32LE(comp.length, 8); dd.writeUInt32LE(size, 12);
      parts.push(dd);
    }
    const local = Buffer.concat(parts);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(flags, 8); ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(size, 24); ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([ch, name]));
    locals.push(local);
    offset += local.length;
  }
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  const tail = [];
  if (zip64Marker) { const loc = Buffer.alloc(20); loc.writeUInt32LE(0x07064b50, 0); tail.push(loc); }
  return new Uint8Array(Buffer.concat([...locals, cd, ...tail, eocd]));
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// sheets: [{ name, cells: { A1: deger } }]. Deger: metin (paylasilan metin), { inline }, sayi, mantiksal, null (bos bicimli hucre),
// { f, v } (formul + onbellek), { err } (hata hucresi), { rich: ['a', 'b'] } (zengin metin), { raw } (elle XML),
// { pct } (SPEC-v37 4.4: Excel yuzde bicimli sayi, stil 4 = yerlesik "0%"). Bir { pct } hucresi varsa xl/styles.xml de yazilir.
const STYLES_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0&quot;%&quot;"/></numFmts>'
  + '<cellXfs count="6"><xf numFmtId="0" fontId="0"/><xf numFmtId="49" fontId="0"/><xf numFmtId="0" fontId="0" applyNumberFormat="1"/>'
  + '<xf numFmtId="0"/><xf numFmtId="9" fontId="0" applyNumberFormat="1"><alignment horizontal="right"/></xf><xf numFmtId="164"/></cellXfs></styleSheet>';
function makeXlsx(sheets, { descriptor = true, method = 8, utf8 = true, sharedPath = 'sharedStrings.xml', extra = [] } = {}) {
  const withStyles = sheets.some((sh) => Object.values(sh.cells).some((v) => v && typeof v === 'object' && v.pct !== undefined));
  const strings = [];
  const sid = (s) => { let i = strings.indexOf(s); if (i < 0) { strings.push(s); i = strings.length - 1; } return i; };
  const sheetXml = sheets.map((sh) => {
    const rows = new Map();
    for (const [a, v] of Object.entries(sh.cells)) {
      const r = Number(/\d+/.exec(a)[0]);
      if (!rows.has(r)) rows.set(r, []);
      rows.get(r).push([a, v]);
    }
    const body = [...rows.entries()].sort((x, y) => x[0] - y[0]).map(([r, cs]) => {
      const cells = cs.sort((x, y) => colNumber(/[A-Z]+/.exec(x[0])[0]) - colNumber(/[A-Z]+/.exec(y[0])[0])).map(([a, v]) => {
        if (v === null) return `<c r="${a}" s="3"/>`;
        if (typeof v === 'number') return `<c r="${a}" s="2"><v>${v}</v></c>`;
        if (typeof v === 'boolean') return `<c r="${a}" t="b"><v>${v ? 1 : 0}</v></c>`;
        if (typeof v === 'string') return `<c r="${a}" s="1" t="s"><v>${sid(v)}</v></c>`;
        if (v.pct !== undefined) return `<c r="${a}" s="4"><v>${v.pct}</v></c>`;
        if (v.inline !== undefined) return `<c r="${a}" t="inlineStr"><is><t xml:space="preserve">${esc(v.inline)}</t></is></c>`;
        if (v.f) return `<c r="${a}"${typeof v.v === 'string' ? ' t="str"' : ''}><f>${esc(v.f)}</f><v>${esc(v.v)}</v></c>`;
        if (v.err) return `<c r="${a}" t="e"><v>${esc(v.err)}</v></c>`;
        if (v.raw) return v.raw;
        throw new Error('bilinmeyen hucre');
      });
      return `<row r="${r}" spans="1:4">${cells.join('')}</row>`;
    }).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="30"/></cols><sheetData>${body}</sheetData></worksheet>`;
  });
  const sst = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}">${
    strings.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`;
  const wb = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${
    sheets.map((sh, i) => `<sheet state="visible" name="${esc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 10}"/>`).join('')}</sheets></workbook>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="${sharedPath}"/>${
    withStyles ? '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' : ''}${
    sheets.map((sh, i) => `<Relationship Id="rId${i + 10}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`;
  const opt = { descriptor, method, utf8 };
  return makeZip([
    { name: '[Content_Types].xml', data: '<Types/>', ...opt },
    { name: 'xl/workbook.xml', data: wb, ...opt },
    { name: 'xl/_rels/workbook.xml.rels', data: rels, ...opt },
    ...sheetXml.map((x, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: x, ...opt })),
    { name: `xl/${sharedPath}`, data: sst, ...opt },
    ...(withStyles ? [{ name: 'xl/styles.xml', data: STYLES_XML, ...opt }] : []),
    ...extra,
  ]);
}

// Hata kodunu ve iki dilli metni bekler
async function rejectsCode(fn, code) {
  let err = null;
  try { await fn(); } catch (e) { err = e; }
  assert.ok(err, `hata bekleniyordu: ${code}`);
  assert.equal(err.code, code, `${err.code} ${err.message}`);
  assert.ok(err.message && err.messageEn && err.message !== err.messageEn, 'iki dilli hata');
  return err;
}

// ---------------------------------------------------------------- xlsx: ZIP

test('crc32 node:zlib ile ayni; sutun harfi donusumu', () => {
  for (const s of ['', 'a', 'Nomos', 'çğıöşü'.repeat(50)]) assert.equal(crc32(Buffer.from(s)), zlib.crc32(Buffer.from(s)));
  for (const [n, l] of [[1, 'A'], [26, 'Z'], [27, 'AA'], [52, 'AZ'], [703, 'AAA']]) { assert.equal(colLetters(n), l); assert.equal(colNumber(l), n); }
});

test('okuyucu: deflate ve stored, bit 3 veri tanimlayicili ve tanimlayicisiz, UTF-8 adli kayit', async () => {
  const cells = { A1: 'Başlık', B1: 12.5, C1: true, A2: { inline: 'Satır içi & <metin>' }, B2: null, C2: false, D3: 'Başlık' };
  for (const descriptor of [true, false]) {
    for (const method of [8, 0]) {
      const bytes = makeXlsx([{ name: 'Sayfa Ü', cells }], { descriptor, method });
      const book = await readXlsx(bytes, { inflateRaw: inflate });
      assert.deepEqual(book.names, ['Sayfa Ü']);
      const c = book.sheets[0].cells;
      assert.equal(c.get('A1'), 'Başlık');
      assert.equal(c.get('B1'), 12.5);
      assert.equal(c.get('C1'), true);
      assert.equal(c.get('C2'), false);
      assert.equal(c.get('A2'), 'Satır içi & <metin>');
      assert.equal(c.has('B2'), false, 'bos hucre yazilmaz');
      assert.equal(c.get('D3'), 'Başlık', 'paylasilan metin iki kez');
      assert.equal(c.size, 6);
    }
  }
  // UTF-8 bayrakli kayit adi (bit 11): iliski hedefi ASCII disi
  const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>ok</t></is></c></row></sheetData></worksheet>';
  const wb = '<workbook xmlns:r="x"><sheets><sheet name="Ş" sheetId="1" r:id="rId1"/></sheets></workbook>';
  const rels = '<Relationships><Relationship Id="rId1" Type="x/worksheet" Target="/xl/worksheets/şayfa.xml"/></Relationships>';
  const z = makeZip([
    { name: 'xl/workbook.xml', data: wb, descriptor: true },
    { name: 'xl/_rels/workbook.xml.rels', data: rels },
    { name: 'xl/worksheets/şayfa.xml', data: sheet, utf8: true, descriptor: true },
  ]);
  const b2 = await readXlsx(z, { inflateRaw: inflate });
  assert.equal(b2.sheets[0].cells.get('A1'), 'ok');
  assert.ok(zipEntries(z).some((e) => e.name === 'xl/worksheets/şayfa.xml'));
});

test('okuyucu: XML varliklari, zengin metin, formul onbellegi, hata hucresi, r niteligi olmayan hucre', async () => {
  assert.equal(decodeXml('a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos; &#8722;5 &#x2013; x_x000D_y &bogus;'), 'a & b <c> "d" \'e\' −5 – x\ry &bogus;');
  const ss = parseSharedStrings('<sst><si><r><rPr><b/></rPr><t>Kal</t></r><r><t xml:space="preserve">ın </t></r><rPh><t>X</t></rPh></si><si/><si><t>Tom &amp; Jerry</t></si></sst>');
  assert.deepEqual(ss, ['Kalın ', '', 'Tom & Jerry']);
  const xml = '<worksheet><cols><col min="1"/></cols><sheetData><row r="4"><c t="inlineStr"><is><t>a</t></is></c><c><v>7</v></c><c r="E4" t="str"><f>A4</f><v>a</v></c><c r="F4" t="e"><v>#N/A</v></c><c r="G4"><f>1/0</f></c></row><row><c><v>-1.5E3</v></c></row></sheetData></worksheet>';
  const c = parseSheet(xml, []);
  assert.deepEqual([...c.entries()], [['A4', 'a'], ['B4', 7], ['E4', 'a'], ['A5', -1500]]);
  // ornek dosya: sayi hucresi "1975.0" ve bicimli bos hucreler
  const book = await readXlsx(makeXlsx([{ name: 'S', cells: { A1: { f: 'SUM(B1)', v: 3 }, B1: 1975.0, C1: null, D1: { err: '#DIV/0!' }, E1: { rich: 0, raw: '<c r="E1" t="s"><v>99</v></c>' } } }]), { inflateRaw: inflate });
  assert.deepEqual([...book.sheets[0].cells.entries()], [['A1', 3], ['B1', 1975]], 'gecersiz paylasilan metin numarasi bos sayilir');
});

test('okuyucu: istenmeyen sayfa acilmaz (yoklama sayfalari tavana sayilmaz)', async () => {
  const bytes = makeXlsx([{ name: 'Politics', cells: { A1: 'x' } }, { name: 'Roll Call PCC', cells: { A1: 'y', B1: true } }]);
  const seen = [];
  const counting = (b, o) => { const out = inflate(b, o); seen.push(out.length); return out; };
  const book = await readXlsx(bytes, { inflateRaw: counting, sheets: (n) => !/^Roll Call/.test(n) });
  assert.deepEqual(book.names, ['Politics', 'Roll Call PCC']);
  assert.deepEqual(book.sheets.map((s) => s.name), ['Politics']);
  assert.equal(seen.length, 4, 'workbook, rels, sharedStrings, tek sayfa');
});

test('okuyucu: bozuk ZIP, kesik dosya, ZIP olmayan, xlsx olmayan arsiv, CRC ve boy uyusmazligi, ZIP64', async () => {
  const opts = { inflateRaw: inflate };
  await rejectsCode(() => readXlsx(new Uint8Array(10), opts), 'corrupt');
  await rejectsCode(() => readXlsx(Buffer.from('bu bir excel dosyasi degil, duz metin; '.repeat(20)), opts), 'corrupt');
  const good = makeXlsx([{ name: 'S', cells: { A1: 'x' } }]);
  await rejectsCode(() => readXlsx(good.slice(0, good.length - 30), opts), 'corrupt');
  // merkez dizin gecerli, yerel baslik bozuk
  const broken = good.slice();
  broken[zipEntries(good).find((e) => e.name === 'xl/workbook.xml').offset] = 0;
  await rejectsCode(() => readXlsx(broken, opts), 'corrupt');
  // sikistirilmis veri bozuk (inflate hatasi)
  await rejectsCode(() => readXlsx(makeZip([{ name: 'xl/workbook.xml', data: 'x', comp: Buffer.from([0xff, 0xff, 0xff]) }]), opts), 'corrupt');
  const bad = makeZip([{ name: 'xl/workbook.xml', data: '<workbook/>', crc: 12345 }]);
  await rejectsCode(() => readXlsx(bad, opts), 'corrupt');
  const lying = makeZip([{ name: 'xl/workbook.xml', data: '<workbook/>', size: 5 }]);
  await rejectsCode(() => readXlsx(lying, opts), 'corrupt');
  await rejectsCode(() => readXlsx(makeZip([{ name: 'word/document.xml', data: '<w/>' }]), opts), 'notXlsx');
  await rejectsCode(() => readXlsx(makeZip([{ name: 'xl/workbook.xml', data: '<w/>' }], { zip64Marker: true }), opts), 'zip64');
  await rejectsCode(() => readXlsx(good, {}), 'noInflate');
  await rejectsCode(() => readXlsx('metin', opts), 'input');
});

test('okuyucu: sifreli kayit (bit 0) ve desteklenmeyen sikistirma reddedilir', async () => {
  const enc = makeZip([{ name: 'xl/workbook.xml', data: '<workbook/>', flags: 0x1 }]);
  const err = await rejectsCode(() => readXlsx(enc, { inflateRaw: inflate }), 'encrypted');
  assert.match(err.message, /Şifreli/);
  await rejectsCode(() => readXlsx(makeZip([{ name: 'xl/workbook.xml', data: '<w/>', flags: 0x40 }]), { inflateRaw: inflate }), 'encrypted');
  await rejectsCode(() => readXlsx(makeZip([{ name: 'xl/workbook.xml', data: '<w/>', method: 12 }]), { inflateRaw: inflate }), 'method');
});

test('okuyucu: zip bombasi (durust ve yalan boy), toplam tavan, cok kayit', async () => {
  const zeros = Buffer.alloc(8 * 1024 * 1024);
  const limits = { ...XLSX_LIMITS, fileBytes: 1024 * 1024, totalBytes: 3 * 1024 * 1024 };
  // durust boy: acmadan once reddedilir (acici hic cagrilmaz)
  let called = 0;
  const honest = makeZip([{ name: 'xl/workbook.xml', data: zeros }]);
  assert.ok(honest.length < 64 * 1024, 'sikistirilmis bomba kucuk');
  await rejectsCode(() => readXlsx(honest, { inflateRaw: (b, o) => { called++; return inflate(b, o); }, limits }), 'tooLarge');
  assert.equal(called, 0);
  // yalan boy: merkez dizin kucuk der, acici maxBytes'ta durur
  const liar = makeZip([{ name: 'xl/workbook.xml', data: zeros, size: 100, crc: 0 }]);
  await rejectsCode(() => readXlsx(liar, { inflateRaw: inflate, limits }), 'tooLarge');
  // sozlesmeye uymayan acici (maxBytes'i yok sayar): sonuc yine olculur
  await rejectsCode(() => readXlsx(liar, { inflateRaw: (b) => zlib.inflateRawSync(b), limits }), 'tooLarge');
  // tarayici acicisi da maxBytes'ta keser
  await rejectsCode(() => readXlsx(liar, { inflateRaw: inflateRawStream, limits }), 'tooLarge');
  // toplam tavan: her biri sinirda, toplami asar
  const mb = Buffer.alloc(1024 * 1024 - 10, 0x41);
  const many = makeZip([
    { name: 'xl/workbook.xml', data: '<workbook xmlns:r="r"><sheets><sheet name="a" sheetId="1" r:id="r1"/><sheet name="b" sheetId="2" r:id="r2"/><sheet name="c" sheetId="3" r:id="r3"/><sheet name="d" sheetId="4" r:id="r4"/></sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: '<Relationships><Relationship Id="r1" Target="worksheets/a.xml"/><Relationship Id="r2" Target="worksheets/b.xml"/><Relationship Id="r3" Target="worksheets/c.xml"/><Relationship Id="r4" Target="worksheets/d.xml"/></Relationships>' },
    ...['a', 'b', 'c', 'd'].map((n) => ({ name: `xl/worksheets/${n}.xml`, data: mb })),
  ]);
  await rejectsCode(() => readXlsx(many, { inflateRaw: inflate, limits }), 'tooLarge');
  // cok kayit: varsayilan tavan 4000
  const lots = makeZip(Array.from({ length: XLSX_LIMITS.entries + 1 }, (_, i) => ({ name: `x/${i}.xml`, data: '', method: 0 })));
  await rejectsCode(() => readXlsx(lots, { inflateRaw: inflate }), 'tooManyEntries');
  // girdi boyu tavani
  await rejectsCode(() => readXlsx(good(), { inflateRaw: inflate, limits: { ...XLSX_LIMITS, inputBytes: 100 } }), 'tooLarge');
  function good() { return makeXlsx([{ name: 'S', cells: { A1: 'x' } }]); }
});

test('okuyucu: tarayici acicisi (DecompressionStream) ayni sonucu verir; ayni adli ikinci kayit yok sayilir', async () => {
  const bytes = makeXlsx([{ name: 'S', cells: { A1: 'Gaborone', B1: 0.12 } }]);
  const a = await readXlsx(bytes, { inflateRaw: inflate });
  const b = await readXlsx(bytes, { inflateRaw: inflateRawStream });
  assert.deepEqual([...b.sheets[0].cells], [...a.sheets[0].cells]);
  const out = await inflateRawStream(zlib.deflateRawSync(Buffer.from('merhaba')), { maxBytes: 100 });
  assert.equal(Buffer.from(out).toString(), 'merhaba');
  const dup = makeZip([{ name: 'a.xml', data: 'ilk' }, { name: 'a.xml', data: 'ikinci' }]);
  const z = openZip(dup, { inflateRaw: inflate });
  assert.equal(z.entries.length, 1);
  assert.equal(Buffer.from(await z.read('a.xml')).toString(), 'ilk');
  assert.equal(await z.read('yok.xml'), null);
});

// ---------------------------------------------------------------- gov-import: sozluk ve deger ayristirici

test('etiket anahtari: iki nokta, bosluk, buyuk/kucuk harf, aksan yok sayilir; bilinen yazim hatalari', () => {
  assert.equal(labelKey('  Inflation: '), 'inflation');
  assert.equal(labelKey('İŞSİZ'), 'issiz');
  assert.equal(labelKey('Between 15–64 ='), 'between1564');
  const cases = [
    ['Workday Lenght:', 'welfare', 'workday'],
    ['Manifacturing Capacity:', 'welfare', 'manufacturing'],
    ['Human Trafficing:', 'welfare', 'humanTrafficking'],
    ['Opioids Trafficking:', 'welfare', 'drugTrafficking'],
    [' Government Control:', 'welfare', 'governmentControl'],
    ['Rural Pop. / Urban Pop.:', 'welfare', 'ruralUrban'],
    ['Child Workers:', 'health', 'childLabour'],
    ['Average Life:', 'health', 'lifeExpectancy'],
    ['Below The Age of 14 =', 'people', 'age0to14'],
    ['Between 15–64 =', 'people', 'age15to64'],
    ['65 Years and Older =', 'people', 'age65plus'],
    ['Subsistence Agricultural Workers', 'econ', 'subsistence'],
    ['Debt to be Paid This Year:', 'econ', 'debtDue'],
    ['Owned by Domestic / Foreign:', 'econ', 'ownership'],
    ['Total Labor Force:', 'econ', 'laborForce'],
    ['Monthly Minimum Wage:', 'econ', 'minWage'],
    ['Government Budget:', 'econ', 'budget'],
    ['GSYİH', 'econ', 'gdp'],
    ['Yolsuzluk', 'welfare', 'corruption'],
    ['ENFLASYON', 'econ', 'inflation'],
    ['Kıtlık riski:', 'health', 'famineRisk'],
  ];
  for (const [label, section, key] of cases) assert.deepEqual(labelTarget(label), { section, key }, label);
  assert.equal(labelKey('Criminial Investigation'), 'criminalinvestigation');
  // her alanin TR ve EN etiketi kendi alanina gider (sozlukte iki alana giden etiket yok)
  for (const sec of FIELD_SECTIONS) {
    for (const f of GOV_FIELDS[sec]) {
      assert.deepEqual(labelTarget(f.label), { section: sec, key: f.key }, f.label);
      assert.deepEqual(labelTarget(f.labelEn), { section: sec, key: f.key }, f.labelEn);
    }
  }
  assert.equal(labelTarget('Opium yields'), null);
});

test('derece: NONE..VERY HIGH ve Turkceleri LEVELS anahtarina', () => {
  const cases = [['NONE', 'none'], ['INADEQUATE', 'inadequate'], ['LOW', 'low'], ['MODERATE', 'moderate'], ['HIGH', 'high'],
    ['VERY HIGH', 'veryHigh'], ['very  high', 'veryHigh'], [' Yüksek ', 'high'], ['ÇOK YÜKSEK', 'veryHigh'], ['DÜŞÜK', 'low'], ['Orta', 'moderate'],
    ['Yetersiz', 'inadequate'], ['Medium', 'moderate']];
  for (const [raw, key] of cases) assert.equal(parseLevel(raw), key, raw);
  for (const raw of ['VERY LOW', 'HIGHEST', '', 3, null]) assert.equal(parseLevel(raw), null, String(raw));
});

test('deger ayristirici: ornek dosyanin bicimleri', () => {
  const val = (raw, sec, key) => parseFieldValue(raw, govField(sec, key));
  // kesir yuzde: yalniz Excel'de yuzde bicimli hucre (SPEC-v37 4.4). Duz yazilmis 0.12 %0,12 kalir ve not duser.
  const pct = (raw, sec, key) => parseFieldValue(raw, govField(sec, key), { percentCell: true });
  assert.deepEqual(pct(0.12, 'econ', 'inflation').value, 12);
  assert.equal(pct(0.12, 'econ', 'inflation').notes[0].code, 'fraction');
  assert.equal(pct(0.47, 'people', 'age0to14').value, 47, 'kayan nokta artigi yok');
  assert.equal(pct(0.1, 'health', 'infantMortality').value, 10);
  assert.equal(pct(1.25, 'econ', 'inflation').value, 125, 'yuzde bicimli 1,25 = %125');
  assert.equal(val(0.12, 'econ', 'inflation').value, 0.12, 'duz sayi carpilmaz');
  assert.equal(val(0.12, 'econ', 'inflation').notes[0].code, 'plainPercent');
  assert.equal(val(12, 'econ', 'inflation').value, 12, '1 ve ustu zaten yuzde');
  assert.deepEqual(val(12, 'econ', 'inflation').notes, [], '1 ve ustunde not yok');
  assert.equal(val('13.3%', 'econ', 'employmentRate').value, 13.3);
  assert.equal(val('%12', 'econ', 'inflation').value, 12);
  assert.equal(val('%12,5', 'econ', 'inflation').value, 12.5);
  // milyon, milyar, para birimi
  const gdp = val('190 Million Rand', 'econ', 'gdp');
  assert.equal(gdp.value, 190000000);
  assert.equal(gdp.currency, 'Rand');
  assert.equal(val('1.5 Billion', 'econ', 'gdp').value, 1500000000);
  assert.equal(val('2,4 milyar TL', 'econ', 'debt').value, 2400000000);
  assert.equal(val('$5 million', 'econ', 'exports').currency, '$');
  // U+2212 eksi
  assert.equal(val('−25 Million Rand', 'econ', 'budget').value, -25000000);
  assert.equal(val('-3%', 'econ', 'gdpGrowth').value, -3);
  // aylik ucret
  const wage = val('20 Rand / month', 'econ', 'minWage');
  assert.deepEqual([wage.value, wage.currency, wage.asText], [20, 'Rand', false]);
  assert.equal(val('45 Rand per month', 'econ', 'avgWage').value, 45);
  assert.equal(val('45 Rand monthly', 'econ', 'avgWage').value, 45);
  assert.equal(val('45 Rand / year', 'econ', 'avgWage').asText, true, 'yillik tutar aylik alana sayi olarak yazilmaz');
  assert.equal(val('12 Million Rand / month', 'econ', 'budget').asText, true, 'kasa donemli degildir');
  // noktali binlik (baglama gore)
  assert.equal(val('300.000', 'econ', 'laborForce').value, 300000);
  assert.equal(val('300.000', 'econ', 'laborForce').notes[0].code, 'thousands');
  assert.equal(val('677,000', 'econ', 'population').value, 677000);
  assert.equal(val('1.234.567', 'econ', 'population').value, 1234567);
  assert.equal(val('1.234.567,5', 'econ', 'gdp').value, 1234567.5);
  assert.equal(val('1,234,567.5', 'econ', 'gdp').value, 1234567.5);
  assert.equal(val('300 000', 'econ', 'population').value, 300000);
  assert.equal(val('1.500', 'health', 'doctors').value, 1.5, 'sayi alaninda tek nokta ondaliktir');
  assert.equal(val('12.5', 'econ', 'population').value, 12.5);
  assert.equal(val('677000 people', 'econ', 'population').value, 677000);
  // metin kalanlar: aralik (en dash ve kisa cizgi), iki yuzde, parantezli
  for (const [raw, sec, key] of [['8–12%', 'econ', 'interestRate'], ['45% / 55%', 'econ', 'tariff'], ['%80/%20', 'econ', 'employmentRate'],
    ['15% (SACU)', 'econ', 'tariff'], ['9-10', 'econ', 'population'], ['about 5 million', 'econ', 'gdp'], ['5 Million Years', 'econ', 'population']]) {
    const r = val(raw, sec, key);
    assert.deepEqual([r.value, r.asText, r.notes[0].code], [raw, true, 'asText'], raw);
  }
  // metin alanlari oldugu gibi
  assert.equal(val('%80/%20', 'welfare', 'ruralUrban').value, '%80/%20');
  assert.equal(val('53–55 Years', 'health', 'lifeExpectancy').value, '53–55 Years');
  assert.equal(val(1975, 'welfare', 'workday').value, '1975');
  // derece alani
  assert.equal(val('VERY HIGH', 'welfare', 'stability').value, 'veryHigh');
  assert.equal(val('Bazen', 'welfare', 'stability').value, null);
  assert.equal(val('  ', 'econ', 'gdp'), null);
  assert.equal(val(null, 'econ', 'gdp'), null);
  // mantiksal ve dogrudan cagrilar
  assert.equal(val(true, 'econ', 'gdp').value, 'TRUE');
  assert.equal(rawText(0.30000000000000004), '0.3');
  assert.equal(parseAmount('12 Rand', 'percent'), null);
  assert.equal(parseAmount('12%', 'money'), null);
  assert.deepEqual(parseNumber('300.000', { preferThousands: true }), { n: 300000, thousands: true });
  assert.deepEqual(parseNumber('300.000'), { n: 300 });
  assert.equal(parseNumber('1.2.3'), null);
  assert.equal(parseNumber('1,2.3'), null);
  assert.equal(parseNumber('12 34'), null);
});

// ---------------------------------------------------------------- gov-import: Botswana yapisinda sentetik kitap

// Ornek dosyanin duzeni (Politics A/B, D/E, G/H, J/K; Ministries B/C; Parties sutun basina parti; Military birlik blogu + personel
// blogu; iki yoklama sayfasi; Status A sutunu). Adlar ve rakamlar kurgusaldir.
function kalahariBook() {
  const politics = {
    A1: '  ECONOMIC DATA', B1: 'AMOUNT', D1: 'WELFARE SITUATION', E1: 'SITUATION', G1: 'WELFARE SITUATION', H1: 'SITUATION', J1: ' Date', K1: 1975,
    A2: 'Currency Value: ', B2: '1 KLR = 1.41 USD', D2: 'Land Transportation:', E2: 'LOW', G2: 'Doctors Per 10k People:', H2: 1, J2: 'Age Distribution', K2: 'Percentage',
    A3: 'Inflation: ', B3: { pct: 0.12 }, D3: 'Foreign Port Access:', E3: 'MODERATE', G3: 'Hospitals Per 100k People:', H3: 2, J3: 'Below The Age of 14 =', K3: { pct: 0.47 },
    A4: ' GDP: ', B4: '190 Million Rand', D4: 'Rail Transportation:', E4: 'MODERATE', G4: 'Epidemic Risk:', H4: 'MODERATE', J4: 'Between 15–64 =', K4: { pct: 0.49 },
    A5: ' GDP Growth: ', B5: { pct: 0.08 }, D5: 'Energy Production:', E5: 'LOW', G5: 'Quarantine Network:', H5: 'LOW', J5: '65 Years and Older =', K5: { pct: 0.04 },
    A6: 'Owned by Domestic / Foreign:', B6: '45% / 55%', D6: 'Energy Distribution:', E6: 'LOW', G6: 'Infant Mortality:', H6: { pct: 0.1 },
    A7: 'Population: ', B7: 677000, D7: 'Water Distribution', E7: 'HIGH', G7: 'Average Life:', H7: '53–55 Years', J7: 'FOREIGN RELATIONS', K7: 'STATUS',
    A8: 'Monthly Minimum Wage:', B8: '20 Rand / month', D8: 'Mine Efficiency:', E8: 'HIGH', G8: 'Urban Sanitation:', H8: 'INADEQUATE', J8: 'Kuzey Birligi', K8: 8,
    A9: 'Average Wage:', B9: '45 Rand / month', D9: 'Social Services:', E9: 'LOW', G9: 'Housing Quality:', H9: 'LOW', J9: 'Bati Federasyonu', K9: 7,
    A10: 'Interest Rate:', B10: '8–12%', D10: 'Working Conditions:', E10: 'HIGH', G10: 'Fire Risk:', H10: 'MODERATE', J10: 'Guney Cumhuriyeti', K10: 4.4,
    D11: 'Workday Lenght:', E11: '9-10 Hours', G11: 'Famine Risk:', H11: 'MODERATE', J11: 'Dogu Krallik', K11: 12,
    A12: 'Government Budget:', B12: '12 Million Rand', D12: 'Manifacturing Capacity:', E12: 'LOW', G12: 'Clean Water Access:', H12: 'HIGH', J12: 'Ada Devleti', K12: { inline: '9' },
    A13: 'Total Exports:', B13: '75 Million Rand', D13: 'Agricultural Productivity:', E13: 'MODERATE', G13: 'Malnutrition Risk:', H13: 'HIGH',
    A14: 'Total Imports:', B14: '100 Million Rand', D14: 'Education:', E14: 'MODERATE', G14: 'Child Workers:', H14: 'MODERATE',
    A15: 'Trade Balance:', B15: '−25 Million Rand', D15: 'Judicial Capacity:', E15: 'MODERATE',
    A16: 'Tariff Rates:', B16: '15% (SACU)', D16: 'Opioids Trafficking:', E16: 'MODERATE', G16: 'Region', H16: 'Stability',
    A17: 'Debt Limit:', B17: '60 Million Rand', D17: 'Corruption:', E17: 'INADEQUATE', G17: 'Baskent', H17: 'HIGH',
    A18: 'Total Debt:', B18: '25 Million Rand', D18: 'Forced Labour:', E18: 'LOW', G18: 'Kuzey Ili', H18: 'MODERATE',
    A19: 'Debt to be Paid This Year:', B19: '10 Million Lira', D19: 'Human Trafficing:', E19: 'LOW', G19: 'Maden Bolgesi', H19: 'VERY HIGH',
    D20: 'Communication Network:', E20: 'MODERATE', G20: 'Col Bolgesi', H20: 'Belirsiz', J20: 'Bataklik', K20: 'MODERATE',
    A21: 'Total Labor Force:', B21: '300.000', D21: ' Government Control:', E21: 'HIGH', J21: 'Nehir Bolgesi', K21: 'LOW',
    A22: 'Formal Employment Rate:', B22: '13.3%', D22: 'Border Security:', E22: 'INADEQUATE', J22: 'Dag Ilcesi', K22: 'MODERATE',
    A23: 'Gainfully Employed:', B23: 40000, D23: 'Overall Stability:', E23: 'HIGH',
    A24: 'Subsistence Agricultural Workers', B24: 210000, D24: 'Rural Pop. / Urban Pop.:', E24: '%80/%20',
    A25: 'Unemployed:', B25: 15000, D25: 'Literacy Rate:', E25: { pct: 0.5 },
    A26: 'Dependents:', B26: 377000, D26: 'Opium Yields:', E26: 'HIGH',
    A27: ' ', B28: ' ', A29: 'Strategic Reserve:', B29: '3 tonnes of gold',
  };
  const ministries = { B2: 'Prime Minister', C2: 'Aday Bir', B3: 'Minister of Works and Internal Affairs', C3: 'Aday Iki', B4: 'Minister of Economy', C4: 'Aday Uc', B5: 'Minister of Culture' };
  const parties = {
    A1: 'Party Name', B1: 'Hur Kalahari Partisi', C1: 'Ulusal Cephe', D1: 'Sosyalist Parti', E1: 'Independent ',
    A2: 'Ideology', B2: '\tPaternalistic conservatism, Economic nationalism', C2: '\tSocial democracy, Christian left, \nDemocratic socialism', D2: 'Social democracy, Center left', E2: 'None',
    A3: 'Members', B3: 'Uye A1', C3: 'Uye B1', D3: 'Uye C1', B4: 'Uye A2', D4: 'Uye C2', D5: 'Uye C3',
  };
  const military = {
    A1: 'Police Mobile Units', B1: '1. Unit (West)', C1: '2. Unit (North)',
    A2: 'Troop Number', B2: '180 Special Operations Officer 40 Criminial Investigation Officer', C2: '200 Special Operations Officer',
    A3: 'War Exhaustion', B3: 'NONE', C3: 'NONE', A4: 'Training Level', B4: 'HIGH', C4: 'HIGH',
    A21: 'Personnel Status', B21: 'Police Forces (Zaptiye)', C21: 'Civil Intelligence', D21: 'Military Intelligence', E21: 'Border Security Units',
    A22: 'Effectiveness', B22: 'MODERATE', C22: 'MODERATE', D22: 'LOW', E22: 'LOW',
    A23: 'Politicization', B23: 'LOW', C23: 'MODERATE', D23: 'LOW', E23: 'LOW',
    A24: 'Satisfaction from Government', B24: 'HIGH', C24: 'HIGH', D24: 'MODERATE', E24: 'Sometimes',
  };
  const rollCall = { A1: 'x', B1: '1st Session', A2: 'Delege Bir', B2: true, A3: 'Delege Iki', B3: false };
  const status = { A1: 'A new political party named "Sosyalist Parti" has been formed.', A2: 'Bill on communal Water has passed', A4: 'National Fund Board has been established.', B4: 'yan not' };
  return [
    { name: 'Politics', cells: politics }, { name: 'Ministries', cells: ministries }, { name: 'Parties', cells: parties },
    { name: 'Military', cells: military }, { name: 'Roll Call PCC', cells: rollCall }, { name: 'Roll Call NSC', cells: rollCall },
    { name: 'Status', cells: status },
  ];
}

test('uctan uca: sentetik Botswana yapisi -> gov:update yamasi', async () => {
  const sheets = kalahariBook();
  const bytes = makeXlsx(sheets);
  const opened = [];
  const res = await importXlsx(bytes, {
    inflateRaw: (b, o) => { const out = inflate(b, o); opened.push(out.length); return out; },
    resolveCode: (name) => (name === 'Kuzey Birligi' ? 'KZB' : null),
  });
  const { patch, rows, warnings, skipped, counts } = res;
  assert.equal(opened.length, 4 + 5, 'workbook, rels, sharedStrings, styles (SPEC-v37 4.4) ve bes sayfa; yoklama sayfalari acilmaz');
  // yama gov:update'in kabul ettigi anahtarlardan olusur ve normalizeGov'dan degismeden gecer
  for (const k of Object.keys(patch)) assert.ok(GOV_PATCH_KEYS.includes(k), k);
  assert.deepEqual(normalizeGov({ id: 'BWA', ...patch }), { id: 'BWA', ...patch });
  assert.equal(patch.currency, 'Rand');
  assert.equal(patch.currencyNote, '1 KLR = 1.41 USD');
  assert.deepEqual(patch.econ, {
    inflation: 12, gdp: 190000000, gdpGrowth: 8, ownership: '45% / 55%', population: 677000, minWage: 20, avgWage: 45, interestRate: '8–12%',
    budget: 12000000, exports: 75000000, imports: 100000000, tariff: '15% (SACU)', debtLimit: 60000000, debt: 25000000, debtDue: '10 Million Lira',
    laborForce: 300000, employmentRate: 13.3, employed: 40000, subsistence: 210000, unemployed: 15000, dependents: 377000,
  });
  // SPEC-v39 2.4.1: bes yeni sayi alani (foreignOwnership, popGrowth, workHours, urbanShare, lifeYears) bu v35 tablosunda yok;
  // Excel eslemesi Asama 2'de (SPEC 8). Burada v35 alan kumesinin hepsi sayilir.
  const v35Only = (sec) => GOV_FIELDS[sec].filter((f) => !['foreignOwnership', 'popGrowth', 'workHours', 'urbanShare', 'lifeYears'].includes(f.key)).length;
  assert.equal(Object.keys(patch.econ).length, v35Only('econ'), 'ekonomi alanlarinin hepsi');
  assert.equal(Object.keys(patch.welfare).length, v35Only('welfare'), 'refah alanlarinin hepsi');
  assert.equal(Object.keys(patch.health).length, v35Only('health'), 'saglik alanlarinin hepsi');
  assert.deepEqual(patch.people, { age0to14: 47, age15to64: 49, age65plus: 4 });
  assert.equal(patch.welfare.workday, '9-10 Hours');
  assert.equal(patch.welfare.manufacturing, 'low');
  assert.equal(patch.welfare.humanTrafficking, 'low');
  assert.equal(patch.welfare.drugTrafficking, 'moderate');
  assert.equal(patch.welfare.ruralUrban, '%80/%20');
  assert.equal(patch.welfare.literacy, 50);
  assert.equal(patch.welfare.governmentControl, 'high');
  assert.equal(patch.health.infantMortality, 10);
  assert.equal(patch.health.lifeExpectancy, '53–55 Years');
  assert.equal(patch.health.childLabour, 'moderate');
  // komitenin kendi satirlari: tarih, tanimayan etiketler (bolumune gore)
  assert.deepEqual(patch.extra, {
    econ: [{ label: 'Strategic Reserve', value: '3 tonnes of gold' }, { label: 'Date', value: '1975' }],
    welfare: [{ label: 'Opium Yields', value: 'HIGH' }],
  });
  // dis iliskiler: 0-10 tam sayi, kod cozucu, inline metin puan
  assert.deepEqual(patch.relations, [
    { name: 'Kuzey Birligi', score: 8, code: 'KZB' }, { name: 'Bati Federasyonu', score: 7 }, { name: 'Guney Cumhuriyeti', score: 4 },
    { name: 'Dogu Krallik', score: 10 }, { name: 'Ada Devleti', score: 9 },
  ]);
  // bolgeler: G/H 16+ basliklisi ve J/K 20+ basliksiz liste (iliski blogundan bos satirla ayrilir)
  assert.deepEqual(patch.regions, [
    { name: 'Baskent', level: 'high' }, { name: 'Kuzey Ili', level: 'moderate' }, { name: 'Maden Bolgesi', level: 'veryHigh' }, { name: 'Col Bolgesi' },
    { name: 'Bataklik', level: 'moderate' }, { name: 'Nehir Bolgesi', level: 'low' }, { name: 'Dag Ilcesi', level: 'moderate' },
  ]);
  assert.deepEqual(patch.cabinet, [
    { role: 'Prime Minister', name: 'Aday Bir' }, { role: 'Minister of Works and Internal Affairs', name: 'Aday Iki' },
    { role: 'Minister of Economy', name: 'Aday Uc' }, { role: 'Minister of Culture', name: '' },
  ]);
  assert.deepEqual(patch.parties, [
    { name: 'Hur Kalahari Partisi', ideology: 'Paternalistic conservatism, Economic nationalism', members: 'Uye A1\nUye A2' },
    { name: 'Ulusal Cephe', ideology: 'Social democracy, Christian left, Democratic socialism', members: 'Uye B1' },
    { name: 'Sosyalist Parti', ideology: 'Social democracy, Center left', members: 'Uye C1\nUye C2\nUye C3' },
    { name: 'Independent', ideology: 'None', members: '' },
  ]);
  // guvenlik kurumlari: yalniz personel blogu; birlik blogu alinmaz
  assert.equal(patch.security.length, 4);
  assert.deepEqual(patch.security[0], { name: 'Police Forces (Zaptiye)', effectiveness: 'moderate', politicization: 'low', satisfaction: 'high' });
  assert.equal(patch.security[2].satisfaction, 'moderate');
  assert.equal(patch.security[3].satisfaction, undefined);
  assert.match(patch.security[3].note, /Satisfaction from Government: Sometimes/);
  assert.ok(!JSON.stringify(patch).includes('Unit (West)'), 'birlik blogu alinmadi');
  assert.ok(!JSON.stringify(patch).includes('Delege Bir'), 'yoklama alinmadi');
  assert.deepEqual(patch.events, [
    { text: 'A new political party named "Sosyalist Parti" has been formed.' }, { text: 'Bill on communal Water has passed' },
    { text: 'National Fund Board has been established.' },
  ]);
  assert.deepEqual(counts, { fields: 61, extra: 3, relations: 5, regions: 7, cabinet: 4, parties: 4, security: 4, events: 3 });
  // uyarilar ve atlananlar
  const codes = warnings.map((w) => `${w.code}@${w.sheet}!${w.cell}`).sort();
  assert.deepEqual(codes, [
    'asText@Politics!B10', 'asText@Politics!B16', 'cabinetHalf@Ministries!B5', 'currencyOther@Politics!B19', 'regionLevel@Politics!H20',
    'scoreFix@Politics!K10', 'scoreFix@Politics!K11', 'securityText@Military!E24',
  ]);
  for (const w of warnings) assert.ok(w.tr && w.en && w.tr !== w.en, w.code);
  assert.deepEqual(skipped.map((s) => `${s.code}@${s.sheet}`), ['rollCall@Roll Call PCC', 'rollCall@Roll Call NSC', 'unitsSkipped@Military']);
  // onizleme satirlari: bolum, anahtar, ham deger, deger, metin olarak alindi, not
  const byCell = new Map(rows.map((r) => [`${r.sheet}!${r.cell}`, r]));
  assert.deepEqual(pick(byCell.get('Politics!B3')), { section: 'econ', key: 'inflation', raw: 0.12, value: 12, asText: false, note: 'fraction' });
  assert.deepEqual(pick(byCell.get('Politics!B10')), { section: 'econ', key: 'interestRate', raw: '8–12%', value: '8–12%', asText: true, note: 'asText' });
  assert.deepEqual(pick(byCell.get('Politics!B19')), { section: 'econ', key: 'debtDue', raw: '10 Million Lira', value: '10 Million Lira', asText: true, note: 'currencyOther' });
  assert.deepEqual(pick(byCell.get('Politics!B15')), { section: 'econ', key: 'tradeBalance', raw: '−25 Million Rand', value: null, asText: undefined, note: 'computed' });
  assert.equal(byCell.get('Politics!B29').extra, true);
  assert.equal(byCell.get('Politics!K12').section, 'relations');
  assert.equal(byCell.get('Parties!D1').members, 3);
  for (const r of rows) assert.ok(r.note === undefined || (r.note.tr && r.note.en), JSON.stringify(r));
});
const pick = (r) => ({ section: r.section, key: r.key, raw: r.raw, value: r.value, asText: r.asText, note: r.note && r.note.code });

test('uctan uca: yama gov:update ile karta yazilir (Kriz Masasi)', async () => {
  const { patch } = await importXlsx(makeXlsx(kalahariBook()), { inflateRaw: inflate });
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' });
  const s = newSessionData({ name: 'Ekonomi Krizi', admin });
  applyOp(s, admin, { kind: 'gov:update', id: 'BWA', patch });
  const card = s.govs.BWA;
  for (const [k, v] of Object.entries(patch)) assert.deepEqual(card[k], v, k);
});

test('sayfa adi ve icerikten tanima; bos ve tanimayan kitap', () => {
  assert.equal(sheetKind('Politics'), 'politics');
  assert.equal(sheetKind('Kabine'), 'ministries');
  assert.equal(sheetKind('Siyasi partiler'), 'parties');
  assert.equal(sheetKind(' MILITARY '), 'military');
  assert.equal(sheetKind('Olaylar'), 'status');
  assert.equal(sheetKind('Roll Call NSC'), 'rollCall');
  assert.equal(sheetKind('Sayfa1'), null);
  // adi tanimayan sayfa icerikten: personel blogu
  const r = importWorkbook({ sheets: [{ name: 'Sayfa1', cells: new Map([['A1', 'Personnel Status'], ['B1', 'Jandarma'], ['A2', 'Effectiveness'], ['B2', 'HIGH']]) },
    { name: 'Notlar', cells: new Map([['A1', 'serbest not']]) }] });
  assert.deepEqual(r.patch.security, [{ name: 'Jandarma', effectiveness: 'high' }]);
  assert.deepEqual(r.skipped.map((x) => `${x.code}@${x.sheet}`), ['unknownSheet@Notlar']);
  const empty = importWorkbook({ sheets: [] });
  assert.deepEqual(empty.patch, {});
  assert.deepEqual(empty.warnings.map((w) => w.code), ['empty']);
  // Parties sayfasinda "Party Name" yok; Military sayfasinda personel blogu yok
  const r2 = importWorkbook({ sheets: [{ name: 'Parties', cells: { A1: 'x' } }, { name: 'Military', cells: { A1: 'Troop Number' } }] });
  assert.deepEqual(r2.warnings.map((w) => w.code), ['noParties', 'noPersonnel', 'empty']);
});

test('ayni alan iki kez, derece taninmaz, uzun deger, liste tavani', () => {
  const cells = new Map([
    ['A1', 'Inflation'], ['B1', 0.05], ['A2', 'Enflasyon'], ['B2', 0.07],
    ['A3', 'Overall Stability'], ['B3', 'Shaky'],
    ['A4', 'GDP'], ['B4', 'x'.repeat(GOV_LIMITS.value + 5)],
    ['A5', 'Workday length'], ['B5', 'y'.repeat(GOV_LIMITS.text + 5)],
    ['A7', 'Foreign relations'], ['B7', 'Status'],
  ]);
  for (let i = 0; i < GOV_LIMITS.relations + 3; i++) cells.set(`A${8 + i}`, `Ulke ${i}`).set(`B${8 + i}`, i % 11);
  const r = importWorkbook({ sheets: [{ name: 'Politics', cells }] });
  assert.equal(r.patch.econ.inflation, 0.05, 'ilk deger kalir (bicim bilgisi yok: duz sayi, SPEC-v37 4.4)');
  assert.equal(r.patch.welfare.stability, undefined);
  assert.equal(r.patch.welfare.workday.length, GOV_LIMITS.text);
  assert.equal(r.patch.econ.gdp, undefined);
  assert.deepEqual(r.patch.extra.econ.map((x) => x.label), ['GDP']);
  assert.deepEqual(r.patch.extra.welfare, [{ label: 'Overall Stability', value: 'Shaky' }]);
  assert.equal(r.patch.relations.length, GOV_LIMITS.relations);
  assert.deepEqual(r.warnings.map((w) => w.code).sort(), ['duplicate', 'levelText', 'listCut', 'textLong', 'valueLong']);
});

// ---------------------------------------------------------------- yapistirma

test('yapistirma: sekmeyle ayrilmis blok ve "Etiket: deger" satirlari ayni ayristiricidan gecer', () => {
  const text = [
    'ECONOMIC DATA\tAMOUNT',
    'Inflation:\t12%',
    ' GDP: \t190 Million Rand',
    'Total Labor Force:\t300.000',
    'Overall Stability:\tVERY HIGH',
    'Unemployed: 15000',
    'Kendi satirimiz\tdeger',
    '',
    'FOREIGN RELATIONS\tSTATUS',
    'Kuzey Birligi\t8',
    '',
    'Bataklik\tLOW',
  ].join('\r\n');
  const r = parsePasted(text);
  assert.equal(r.patch.econ.inflation, 12);
  assert.equal(r.patch.econ.gdp, 190000000);
  assert.equal(r.patch.currency, 'Rand');
  assert.equal(r.patch.econ.laborForce, 300000);
  assert.equal(r.patch.econ.unemployed, 15000);
  assert.equal(r.patch.welfare.stability, 'veryHigh');
  assert.deepEqual(r.patch.extra, { econ: [{ label: 'Kendi satirimiz', value: 'deger' }] });
  assert.deepEqual(r.patch.relations, [{ name: 'Kuzey Birligi', score: 8 }]);
  assert.deepEqual(r.patch.regions, [{ name: 'Bataklik', level: 'low' }]);
  // yapistirilan "0.12" metindir: kesir kurali yalniz Excel sayi hucresine uygulanir
  assert.equal(parsePasted('Inflation\t0.12').patch.econ.inflation, 0.12);
});

// ---------------------------------------------------------------- SPEC-v39 8: para eslemesi, kurla cevrim, eski metin alanlari

// SPEC-v39 Asama 2 (bilincli eklenen testler): para listesi verilince (currencies secenegi) eslenen durumlar degisir; liste
// verilmeyen ya da eslenemeyen durumun sonucu yukaridaki testlerle aynidir.
test('SPEC-v39 8: Botswana yapisi para listesiyle: Rand -> ZAR, Lira tutari kurla cevrilir, aralik metinleri eski alanda kalir', async () => {
  const bytes = makeXlsx(kalahariBook());
  const plain = await importXlsx(bytes, { inflateRaw: (b, o) => inflate(b, o) });
  const res = await importXlsx(bytes, { inflateRaw: (b, o) => inflate(b, o), currencies: CUR });
  const { patch, rows, warnings } = res;
  assert.equal(plain.patch.currency, 'Rand', 'liste yoksa bugunku davranis');
  assert.equal(patch.currency, 'ZAR');
  // "10 Million Lira" (TRY) kartin parasina baslangic kurlariyla: 10 Mn x ZAR / TRY
  const want = Number(((10e6 * CUR.seedRate('ZAR')) / CUR.seedRate('TRY')).toPrecision(12));
  assert.equal(patch.econ.debtDue, want);
  const row = rows.find((r) => r.cell === 'B19');
  assert.equal(row.note.code, 'converted');
  assert.deepEqual(row.fx, { from: 'TRY', to: 'ZAR', x: Number((CUR.seedRate('ZAR') / CUR.seedRate('TRY')).toPrecision(12)) });
  assert.deepEqual(warnings.map((w) => w.code).sort(), [...plain.warnings.map((w) => w.code).filter((c) => c !== 'currencyOther'), 'converted'].sort());
  for (const w of warnings) assert.ok(w.tr && w.en && w.tr !== w.en, w.code);
  // ayni para farkli yazim: kalan tutarlar ayni (Rand)
  const { debtDue: _a, ...restPlain } = plain.patch.econ; // eslint-disable-line no-unused-vars
  const { debtDue: _b, ...restMapped } = patch.econ; // eslint-disable-line no-unused-vars
  assert.deepEqual(restMapped, restPlain);
  // aralik ve iki payli metinler eski alanda (bilgi kaybi yok)
  assert.equal(patch.health.lifeExpectancy, '53–55 Years');
  assert.equal(patch.welfare.workday, '9-10 Hours');
  assert.equal(patch.econ.ownership, '45% / 55%');
  assert.equal(patch.welfare.ruralUrban, '%80/%20');
  assert.equal(res.fxHint, undefined, '"1 KLR = 1.41 USD": KLR listede yok');
  assert.deepEqual(normalizeGov({ id: 'BWA', ...patch }), { id: 'BWA', ...patch });
});

test('SPEC-v39 8: yapistirmada simge ve kod ayni para; oturum kuru tohumdan once; eslenemeyen ad metin kalir; kur notu onerisi', () => {
  const fx = { rates: { EUR: { perUsd: 0.5 }, TRY: { perUsd: 50 } } };
  const r = parsePasted(['Currency:\t€', 'GDP:\t2 million EUR', 'Exports:\t€ 3 million', 'Imports:\t100 million TL', 'Debt:\t5 million Kurgu',
    'Exchange rate:\t1 EUR = 1.95 USD'].join('\n'), { currencies: CUR, fx });
  assert.equal(r.patch.currency, 'EUR');
  assert.equal(r.patch.econ.gdp, 2e6, '"EUR" ve "€" ayni para: cevrim yok');
  assert.equal(r.patch.econ.exports, 3e6);
  assert.equal(r.patch.econ.imports, 1e6, '100 Mn TRY x 0,5 / 50: oturumun kuru');
  assert.equal(r.patch.econ.debt, '5 million Kurgu', 'eslenemeyen para: bugunku gibi metin');
  assert.deepEqual(r.fxHint, { a: 'EUR', b: 'USD', x: 1.95 });
  assert.equal(r.patch.currencyNote, '1 EUR = 1.95 USD', 'not yine yazilir; kur tablosuna yazilmaz');
  const meta = r.rows.find((x) => x.section === 'meta' && x.key === 'currency');
  assert.deepEqual([meta.value, meta.note.code], ['EUR', 'currencyCode']);
  // kuru bilinmeyen para (XDR): cevrim yok, metin
  const x = parsePasted('Currency:\tTRY\nDebt:\t5 million XDR', { currencies: CUR });
  assert.equal(x.patch.econ.debt, '5 million XDR');
  assert.equal(x.warnings[0].code, 'currencyOther');
});

test('SPEC-v39 8: eski metin alanlarinin tek anlamli sayisi yeni sayi alanina; okunamayan eski alanda; sayi hucresi de', () => {
  const r = parsePasted(['Average Life:\t72 years', 'Workday length:\t8 hours', 'Owned by Domestic / Foreign:\t80% domestic',
    'Rural / urban population:\turban 45%'].join('\n'));
  assert.deepEqual(r.patch.health, { lifeYears: 72 });
  assert.deepEqual(r.patch.welfare, { workHours: 8, urbanShare: 45 });
  assert.deepEqual(r.patch.econ, { foreignOwnership: 20 });
  for (const row of r.rows) assert.equal(row.note.code, 'legacyNumber', row.label);
  const t = parsePasted(['Average Life:\tabout seventy', 'Workday length:\t8-10 hours', 'Owned by Domestic / Foreign:\t80%'].join('\n'));
  assert.deepEqual(t.patch.health, { lifeExpectancy: 'about seventy' });
  assert.deepEqual(t.patch.welfare, { workday: '8-10 hours' });
  assert.deepEqual(t.patch.econ, { ownership: '80%' }, 'hangi tarafin payi oldugu yazmiyor');
  const book = importWorkbook({ sheets: [{ name: 'Politics', cells: { A1: 'Average Life:', B1: 64, A2: 'Workday length:', B2: 1975 } }] });
  assert.equal(book.patch.health.lifeYears, 64, 'sayi hucresi');
  assert.equal(book.patch.welfare.workday, '1975', 'aralik disi sayi eski alanda');
});

test('SPEC-v39 K-C: para alani 1e21e kadar okunur; oteki alanlar 1e15te kalir', () => {
  const big = parseFieldValue('25000 trillion IDR', govField('econ', 'gdp'));
  assert.deepEqual([big.value, big.asText], [2.5e16, false]);
  assert.equal(parseFieldValue(2e16, govField('econ', 'gdp')).value, 2e16);
  assert.equal(parseFieldValue(2e16, govField('econ', 'population')).asText, true);
});

test('yapistirma: tirnakli cok satirli hucre, parti ve personel bloklari, tur secimi, tavan', () => {
  assert.deepEqual(parseTsv('a\t"b\tc\nd ""e"""\tf\nx'), [['a', 'b\tc\nd "e"', 'f'], ['x']]);
  const parties = parsePasted('Party Name\tBirinci Parti\tIkinci Parti\nIdeology\t"Liberal,\nmerkez"\tSol\nMembers\tUye 1\tUye 2\n\tUye 3\t');
  assert.deepEqual(parties.patch.parties, [
    { name: 'Birinci Parti', ideology: 'Liberal, merkez', members: 'Uye 1\nUye 3' }, { name: 'Ikinci Parti', ideology: 'Sol', members: 'Uye 2' },
  ]);
  const sec = parsePasted('Personnel Status\tPolis\nEffectiveness\tHIGH\nPoliticization\tLOW\nSatisfaction from Government\tMODERATE');
  assert.deepEqual(sec.patch.security, [{ name: 'Polis', effectiveness: 'high', politicization: 'low', satisfaction: 'moderate' }]);
  const cab = parsePasted('Prime Minister\tAday Bir\nMinister of Economy\tAday Iki', { kind: 'ministries' });
  assert.deepEqual(cab.patch.cabinet, [{ role: 'Prime Minister', name: 'Aday Bir' }, { role: 'Minister of Economy', name: 'Aday Iki' }]);
  const ev = parsePasted('Olay bir: meclis toplandi\nOlay iki', { kind: 'status' });
  assert.deepEqual(ev.patch.events, [{ text: 'Olay bir: meclis toplandi' }, { text: 'Olay iki' }]);
  assert.throws(() => parsePasted('x'.repeat(1024 * 1024 + 1)), (e) => e.code === 'tooLarge' && !!e.messageEn);
});

// ---------------------------------------------------------------- kaynak bekcisi (yeni dosyalar)

test('yeni dosyalar: baglam notu, em dash yok, LF; "memnuniyet" alani dizgi olarak yazilmaz', () => {
  for (const rel of ['shared/xlsx.js', 'shared/gov-import.js', 'test/v35-xlsx.test.js']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(src.split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi\. /, rel);
    assert.ok(!src.includes(String.fromCharCode(0x2014)), `${rel}: em dash`);
    assert.ok(!src.includes('\r\n'), `${rel}: LF`);
  }
  for (const rel of ['shared/xlsx.js', 'shared/gov-import.js']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!/['"`][^'"`\n]*fact[iı]on/i.test(src), `${rel}: dizgide yasak kok`);
    assert.ok(!/\bt\(/.test(src.replace(/\/\/.*$/gm, '')), `${rel}: saf modul t() cagirmaz`);
  }
});
