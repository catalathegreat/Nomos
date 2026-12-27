// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi testi. SPEC-v37 kucuk isler:
// 1.5 delegenin "Ulkem" kisayolu (ust cubuk; yalniz kendi karti olan delegede, dogru karti acar; gozlemci ve Kriz Masasinda yok),
// 4.3 oyun tarihi kutusunda "+1 gun / +1 hafta / +1 ay" (ayni session:update op'u, ay sonu kirpilir; tarih yoksa pasif; delege gormez),
// 4.4 Excel'den almada yuzde: yuzde bicimli hucre 0,8 = %80, duz yazilmis 0,8 = %0,8 (styles.xml numFmt okunur).
// v37 inceleme D5, D13: tarih istegi yoldayken hizli dugmeler pasif (aria-disabled, odak kalir), yazilan tarih kaybolmaz.
// Sahte DOM: v25-komutanlik-ortak.js; sunucu kurallari gercek (server/ops.js applyOp, shared/visibility.js filterStateFor).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const TOP = await import('../../public/js/main-topbar.js');
const DATE = await import('../../public/js/gamedate.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');
const { readXlsx, isPercentFormat, parsePercentStyles } = await import('../../shared/xlsx.js');
const { importXlsx, importWorkbook, parsePasted } = await import('../../shared/gov-import.js');

GD.setGovNames({ nameOf: (c) => ({ BWA: 'Botsvana', ZAF: 'Güney Afrika', NAM: 'Namibya' }[c] || c), choices: () => [] });

// tarih kutusu acilinca metin kutusunu secer (sahte DOM'da yok)
if (typeof FakeEl.prototype.select !== 'function') FakeEl.prototype.select = function select() {};
// ust cubugun sag kutusu (index.html #topbar-right) ve tarih cipi
const right = new FakeEl('div');
right.id = 'topbar-right';
dom.body.append(right);
DATE.initGameDate();

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let viewer = null;
let A = null;
let B = null;
const focused = [];
TOP.setMyCountryFocus((owner) => { focused.push(owner); });

const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => {
  const st = buildFullState(S);
  const me = viewer ? S.profiles.find((p) => p.id === viewer) : masa;
  store.setState({ ...filterStateFor(st, me), ...(viewer ? {} : { profiles: st.profiles }) });
};
const mineBtn = () => dom.body.querySelector('#tb-mine button');
const mineShown = () => { const box = dom.body.querySelector('#tb-mine'); return !!(box && !box.hidden && mineBtn()); };
const chip = () => dom.body.querySelector('.zm-gamedate');
const pop = () => dom.body.querySelector('.zm-gd-pop');
const steps = () => dom.body.querySelectorAll('.zm-gd-step');
const step = (key) => steps().find((b) => b.dataset.step === key);
const dateOps = () => net.sent.filter((o) => o.kind === 'session:update' && o.patch && o.patch.settings && 'gameDate' in o.patch.settings);

beforeEach(async () => {
  GD.closeGovDialog();
  if (pop()) fire(chip(), 'click');
  await wait(5);
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
  focused.length = 0;
  viewer = null;
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  A = act('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'ukuzey', password: 'Cok-Gizli-9173' }, faction: {} });
  B = act('party:create', { name: 'Guney', color: '#7c2d12', account: { username: 'uguney', password: 'Cok-Gizli-9173' }, faction: {} });
  store.reset();
  sync();
  store.setConnected(true);
  net.sent.length = 0;
  net.answer = (kind, data) => {
    try {
      const r = applyOp(S, viewer ? S.profiles.find((p) => p.id === viewer) : masa, { kind, ...data }, { passHash: HASH });
      sync();
      return r.data || {};
    } catch (e) {
      return { error: e.message, errorEn: e.messageEn || e.message };
    }
  };
});

// Iki kart: BWA herkese acik ama Kuzey'in degil (once gelir), ZAF Kuzey'in delegasyonunda
function twoCards() {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { gdp: 9 }, visibility: { mode: 'public' } } });
  act('gov:update', { id: 'ZAF', patch: { currency: 'Rand', econ: { gdp: 5 }, visibility: { mode: 'public' }, delegation: { profiles: [A.profile.id], groups: [] } } });
}
const as = (id) => { viewer = id; sync(); };

// ---------------------------------------------------------------- 1.5 Ulkem

test('1.5: Ulkem yalniz kendi karti olan delegede; tik ZAF ulke durumunu acar ve haritayi ZAF e getirir', async () => {
  twoCards();
  as(A.profile.id);
  const govs = store.raw.govs;
  assert.deepEqual(Object.keys(govs), ['BWA', 'ZAF'], 'delege iki karti da gorur, kendi olmayani once');
  assert.equal(govs.ZAF.delegation, undefined, 'delegeye delegation gitmez: isaret updatedAt');
  assert.equal(TOP.myCountryOwner(), 'ZAF');
  assert.ok(mineShown(), 'Ulkem dugmesi gorunur');
  assert.match(mineBtn().textContent, /Ülkem/);
  click(mineBtn());
  await wait(10);
  assert.equal(GD.govDialogOwner(), 'ZAF', 'kendi ulkesinin penceresi acildi');
  assert.deepEqual(focused, ['ZAF'], 'harita ulkeye gitti');
  assert.match(modalRoot.textContent, /Güney Afrika/);
});

test('1.5: karti olmayan delege, gozlemci ve Kriz Masasi Ulkem gormez', async () => {
  twoCards();
  as(B.profile.id);
  assert.equal(TOP.myCountryOwner(), '', 'Guney hicbir kartin delegasyonunda degil');
  assert.equal(mineShown(), false);
  // kart sonradan Guney'e verilince dugme kendiliginden gelir (gov yamasi ust cubugu yeniden cizer)
  act('gov:update', { id: 'BWA', patch: { delegation: { profiles: [B.profile.id], groups: [] } } });
  sync();
  assert.equal(TOP.myCountryOwner(), 'BWA');
  assert.ok(mineShown());
  // Kriz Masasi: ham kartlar delegation ve updatedAt tasir, yine de dugme yok; taraf gozuyle bakarken de yok
  as(null);
  assert.ok(Number.isFinite(store.raw.govs.ZAF.updatedAt));
  assert.equal(TOP.myCountryOwner(), '');
  assert.equal(mineShown(), false);
  store.setViewAs(A.profile.id);
  assert.equal(TOP.myCountryOwner(), '');
  assert.equal(mineShown(), false);
  store.setViewAs(null);
  // gozlemci: kendi delegasyonunda bir kart olsa bile (rol delege degil)
  store.reset();
  store.setState({
    session: { id: 's1', name: 'Deneme' }, me: { id: 'o1', role: 'observer', username: 'goz', displayName: 'Gözlemci', groupIds: [] },
    profiles: [], groups: [], layers: [], items: [], countries: {}, palette: [],
    govs: { ZAF: { id: 'ZAF', updatedAt: 5, econ: { gdp: 1 } } },
  });
  assert.equal(TOP.myCountryOwner(), '');
  assert.equal(mineShown(), false);
});

test('1.5: delegation alani gelen kopyada (grup uzerinden) da dogru kart; saf islev', () => {
  const me = { id: 'p1', role: 'delegate', groupIds: ['g1'] };
  const raw = (govs) => ({ me, govs });
  assert.equal(TOP.myCountryOwner(raw({ BWA: { id: 'BWA', delegation: { profiles: ['p9'], groups: [] }, updatedAt: 1 }, ZAF: { id: 'ZAF', delegation: { profiles: [], groups: ['g1'] } } })), 'ZAF');
  assert.equal(TOP.myCountryOwner(raw({ BWA: { id: 'BWA' }, ZAF: { id: 'ZAF' } })), '', 'isaretsiz kart benim degil');
  assert.equal(TOP.myCountryOwner(raw({ bwa: { id: 'bwa', updatedAt: 1 } })), '', 'gecersiz anahtar');
  assert.equal(TOP.myCountryOwner({ me: { ...me, role: 'admin' }, govs: { ZAF: { id: 'ZAF', updatedAt: 1 } } }), '');
  assert.equal(TOP.myCountryOwner({ me: null, govs: {} }), '');
});

// ---------------------------------------------------------------- 4.3 hizli tarih

test('4.3: shiftGameDate ay sonunu kirpar, yil devreder, gecersizde bos', () => {
  const sh = DATE.shiftGameDate;
  assert.equal(sh('2027-01-31', { months: 1 }), '2027-02-28');
  assert.equal(sh('2028-01-31', { months: 1 }), '2028-02-29', 'artik yil');
  assert.equal(sh('2027-03-31', { months: 1 }), '2027-04-30');
  assert.equal(sh('2027-12-15', { months: 1 }), '2028-01-15');
  assert.equal(sh('2027-12-31', { days: 1 }), '2028-01-01');
  assert.equal(sh('2027-02-25', { days: 7 }), '2027-03-04');
  assert.equal(sh('2028-02-28', { days: 1 }), '2028-02-29');
  assert.equal(sh('9999-12-31', { days: 1 }), '', '9999 sonrasi yok');
  assert.equal(sh('2027-02-30', { days: 1 }), '');
  assert.equal(sh('', { days: 1 }), '');
});

test('4.3: Kriz Masasi "+1 ay" 31 Ocak -> 28 Subat; "+1 gun", "+1 hafta" ayni session:update op u ile', async () => {
  act('session:update', { patch: { settings: { gameDate: '2027-01-31' } } });
  sync();
  fire(chip(), 'click');
  assert.ok(pop(), 'tarih kutusu acik');
  assert.deepEqual(steps().map((b) => b.textContent), ['+1 gün', '+1 hafta', '+1 ay']);
  assert.ok(steps().every((b) => !b.disabled));
  assert.equal(dom.body.querySelector('.zm-gd-quick-note').hidden, true, 'tarih varken neden yazisi yok');
  click(step('month'));
  await wait(10);
  assert.deepEqual(dateOps().at(-1), { kind: 'session:update', patch: { settings: { gameDate: '2027-02-28' } } });
  assert.equal(S.settings.gameDate, '2027-02-28');
  click(step('day'));
  await wait(10);
  assert.equal(dateOps().at(-1).patch.settings.gameDate, '2027-03-01');
  click(step('week'));
  await wait(10);
  assert.equal(dateOps().at(-1).patch.settings.gameDate, '2027-03-08');
  assert.equal(dateOps().length, 3, 'her tik tek op');
  assert.match(chip().textContent, /08\/03\/2027/);
});

test('4.3: tarih yoksa hizli dugmeler pasif ve nedeni yazili; tik op gondermez', async () => {
  fire(chip(), 'click');
  assert.ok(pop());
  assert.equal(steps().length, 3);
  assert.ok(steps().every((b) => b.disabled), 'pasif');
  const note = dom.body.querySelector('.zm-gd-quick-note');
  assert.equal(note.hidden, false);
  assert.match(note.textContent, /Önce bir oyun tarihi girin/);
  assert.match(step('day').title, /Önce bir oyun tarihi girin/);
  assert.equal(await DATE.advanceGameDate('day'), undefined);
  assert.equal(dateOps().length, 0);
});

test('4.3: delege tarih kutusunu ve hizli dugmeleri gormez', async () => {
  act('session:update', { patch: { settings: { gameDate: '2027-01-31' } } });
  as(A.profile.id);
  assert.equal(chip().hidden, false, 'delege tarihi gorur');
  assert.equal(chip().classList.contains('editable'), false);
  fire(chip(), 'click');
  assert.equal(pop(), null, 'kutu acilmaz');
  assert.equal(steps().length, 0);
  assert.equal(await DATE.advanceGameDate('month'), undefined);
  assert.equal(dateOps().length, 0);
});

// ---------------------------------------------------------------- v37 inceleme D5, D13: hizli dugme ve yoldaki tarih

const dateText = () => dom.body.querySelector('.zm-gd-text');
const busy = (b) => b.getAttribute('aria-disabled') === 'true';

test('D5: yazilip onaylanan tarihin istegi yoldayken "+1 hafta" eski tarihten ikinci istek gondermez; tarih geri gitmez', async () => {
  act('session:update', { patch: { settings: { gameDate: '2030-01-01' } } });
  sync();
  fire(chip(), 'click');
  const text = dateText();
  text.focus();
  text.value = '15/03/2030';
  fire(text, 'input');
  // tarayici sirasi: dugmeye basinca kutu odagi birakir (change -> istek yolda), hemen ardindan tik gelir
  fire(text, 'change');
  assert.equal(dateOps().length, 1, 'yazilan tarih gitti');
  assert.ok(steps().every(busy), 'istek yoldayken hizli dugmeler pasif (aria-disabled)');
  assert.equal(text.value, '15/03/2030', 'kutu gonderilen tarihi gosterir, eskisine donmez');
  click(step('week'));
  await wait(10);
  assert.deepEqual(dateOps().map((o) => o.patch.settings.gameDate), ['2030-03-15'], 'eski tarihten +7 gun gitmedi');
  assert.equal(S.settings.gameDate, '2030-03-15');
  assert.ok(steps().every((b) => !busy(b) && !b.disabled), 'istek donunce dugmeler yeniden etkin');
  // taban onaylanan tarih
  click(step('week'));
  await wait(10);
  assert.equal(dateOps().at(-1).patch.settings.gameDate, '2030-03-22');
});

test('D5: kutu odakta ve onaylanmamisken (change gelmeden) hizli dugme once yazilani onaylar, ustune adim eklemez; gecersiz yazi kalir', async () => {
  act('session:update', { patch: { settings: { gameDate: '2030-01-01' } } });
  sync();
  fire(chip(), 'click');
  const text = dateText();
  text.focus();
  text.value = '15/03/2030';
  fire(text, 'input');
  click(step('week'));
  await wait(10);
  assert.deepEqual(dateOps().map((o) => o.patch.settings.gameDate), ['2030-03-15'], 'yazilan tarih kaybolmadi, eski tarihten adim yok');
  // gecersiz yazi: hicbir sey gitmez, hata gorunur, yazi silinmez
  text.focus();
  text.value = '31/02/2030';
  fire(text, 'input');
  click(step('day'));
  await wait(10);
  assert.equal(dateOps().length, 1, 'gecersiz yazida istek yok');
  assert.equal(text.value, '31/02/2030');
  assert.equal(dom.body.querySelector('.zm-gd-error').hidden, false, 'hata yazisi');
  assert.equal(S.settings.gameDate, '2030-03-15');
});

test('D5: takvim ve "Tarihi kaldir" istegi yoldayken de hizli dugme ikinci istek gondermez', async () => {
  act('session:update', { patch: { settings: { gameDate: '2030-01-01' } } });
  sync();
  fire(chip(), 'click');
  const native = dom.body.querySelector('.zm-gd-native');
  native.value = '2030-05-01';
  fire(native, 'change');
  assert.ok(steps().every(busy), 'takvim istegi yolda');
  click(step('week'));
  await wait(10);
  assert.deepEqual(dateOps().map((o) => o.patch.settings.gameDate), ['2030-05-01'], 'eski tarihten +7 gun gitmedi');
  const clear = dom.body.querySelectorAll('.zm-gd-foot button').find((b) => b.textContent === 'Tarihi kaldır');
  click(clear);
  click(step('day'));
  await wait(10);
  assert.deepEqual(dateOps().map((o) => o.patch.settings.gameDate), ['2030-05-01', ''], 'silmenin ardindan eski tarihten adim yok');
  assert.ok(steps().every((b) => b.disabled && !busy(b)), 'tarih yok: pasif, yolda istek yok');
});

test('D13: istek surerken odaktaki hizli dugme disabled olmaz (odak govdeye dusmez); tik yok sayilir', async () => {
  act('session:update', { patch: { settings: { gameDate: '2027-01-31' } } });
  sync();
  fire(chip(), 'click');
  await wait(2); // kutu acilinca odak metin kutusuna gider (setTimeout 0); sonra klavyeyle dugmeye gecilir
  const b = step('day');
  b.focus();
  click(b);
  assert.equal(document.activeElement, b, 'odak dugmede');
  assert.equal(b.disabled, false, 'disabled degil: tarayici odagi birakmaz');
  assert.ok(busy(b), 'aria-disabled ile pasif');
  click(b); // ikinci tik yoldaki istekle yarismaz
  await wait(10);
  assert.deepEqual(dateOps().map((o) => o.patch.settings.gameDate), ['2027-02-01']);
  assert.equal(busy(b), false);
  assert.equal(document.activeElement, b);
});

// ---------------------------------------------------------------- 4.4 Excel yuzde

// Kucuk ZIP (stored): yalniz testin xlsx'i icin
function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text, 'utf8');
    const nm = Buffer.from(name, 'utf8');
    const crc = zlib.crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
    const local = Buffer.concat([lh, nm, data]);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28);
    ch.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([ch, nm]));
    locals.push(local);
    offset += local.length;
  }
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  const n = Object.keys(files).length;
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(n, 8); eocd.writeUInt16LE(n, 10); eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]));
}
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
// stil 0 genel, 1 yerlesik "0%", 2 ozel "0.00%", 3 ozel 0.0"%" (tirnakli harf: yuzde DEGIL), 4 yerlesik "0.00%"
const STYLES = `<styleSheet ${NS}><numFmts count="2"><numFmt numFmtId="164" formatCode="0.00%"/><numFmt numFmtId="165" formatCode="0.0&quot;%&quot;"/></numFmts>`
  + '<cellXfs count="5"><xf numFmtId="0"/><xf numFmtId="9" applyNumberFormat="1"/><xf numFmtId="164"><alignment/></xf><xf numFmtId="165"/><xf numFmtId="10"/></cellXfs></styleSheet>';
function book({ styles = true } = {}) {
  const row = (r, label, v, s) => `<row r="${r}"><c r="A${r}" t="inlineStr"><is><t>${label}</t></is></c><c r="B${r}"${s ? ` s="${s}"` : ''}><v>${v}</v></c></row>`;
  const sheet = `<worksheet ${NS}><sheetData>${[
    row(1, 'Inflation:', 0.8, 1), // yuzde bicimli: %80
    row(2, 'GDP Growth:', 0.8, 0), // duz: %0,8
    row(3, 'Formal Employment Rate:', 0.8, 3), // tirnakli "%" harfi: duz
    row(4, 'Literacy Rate:', 0.055, 2), // yuzde bicimli: %5,5
    row(5, 'Infant Mortality:', 0, 4), // yuzde bicimli sifir: not yok
    row(6, 'Population:', 0.5, 1), // yuzde bicimli ama sayi alani: carpilmaz
  ].join('')}</sheetData></worksheet>`;
  const files = {
    '[Content_Types].xml': '<Types/>',
    'xl/workbook.xml': `<workbook ${NS} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Politics" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
      + (styles ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' : '') + '</Relationships>',
    'xl/worksheets/sheet1.xml': sheet,
  };
  if (styles) files['xl/styles.xml'] = STYLES;
  return zip(files);
}
const inflateRaw = (b) => zlib.inflateRawSync(b);

test('4.4: bicim kodu ve styles.xml: yalniz gercek yuzde bicimi', () => {
  for (const c of ['0%', '0.00%', '#,##0.0%', '[Red]0%', '0%;-0%']) assert.equal(isPercentFormat(c), true, c);
  for (const c of ['0.0"%"', '0\\%', 'General', '#,##0;-#,##0%', '0_%', '']) assert.equal(isPercentFormat(c), false, c);
  assert.deepEqual([...parsePercentStyles(STYLES)].sort(), [1, 2, 4]);
  assert.equal(parsePercentStyles('').size, 0);
});

test('4.4: Excel yuzde bicimli hucre 0,8 -> %80; duz 0,8 -> %0,8 (notla); yapistirmada "80%" ve "0,8" ayrimi korunur', async () => {
  const wb = await readXlsx(book(), { inflateRaw });
  assert.deepEqual([...wb.sheets[0].percent].sort(), ['B1', 'B4', 'B5', 'B6']);
  assert.equal(wb.sheets[0].cells.get('B1'), 0.8, 'okuyucu degeri degistirmez');
  const r = await importXlsx(book(), { inflateRaw });
  assert.equal(r.patch.econ.inflation, 80);
  assert.equal(r.patch.econ.gdpGrowth, 0.8);
  assert.equal(r.patch.econ.employmentRate, 0.8);
  assert.equal(r.patch.welfare.literacy, 5.5);
  assert.equal(r.patch.health.infantMortality, 0);
  assert.equal(r.patch.econ.population, 0.5);
  const note = (cell) => { const row = r.rows.find((x) => x.cell === cell); return row && row.note ? row.note.code : ''; };
  assert.equal(note('B1'), 'fraction');
  assert.equal(note('B2'), 'plainPercent');
  assert.equal(note('B3'), 'plainPercent');
  assert.equal(note('B5'), '');
  const plain = r.rows.find((x) => x.cell === 'B2').note;
  assert.ok(plain.tr && plain.en && !plain.tr.includes('\u2014') && !plain.en.includes("'"), 'iki dilli, em dash ve kesme yok');
  // styles.xml olmayan dosya: hicbir hucre yuzde bicimli degil
  const bare = await importXlsx(book({ styles: false }), { inflateRaw });
  assert.equal(bare.patch.econ.inflation, 0.8);
  // okunmus kitap dogrudan: percent dizi de olur; bilgi yoksa duz
  const cells = new Map([['A1', 'Inflation'], ['B1', 0.12]]);
  assert.equal(importWorkbook({ sheets: [{ name: 'Politics', cells, percent: ['B1'] }] }).patch.econ.inflation, 12);
  assert.equal(importWorkbook({ sheets: [{ name: 'Politics', cells }] }).patch.econ.inflation, 0.12);
  // yapistirma (metin) yolu: bugunku gibi
  assert.equal(parsePasted('Inflation\t80%').patch.econ.inflation, 80);
  assert.equal(parsePasted('Inflation\t%80').patch.econ.inflation, 80);
  assert.equal(parsePasted('Inflation\t0,8').patch.econ.inflation, 0.8);
  assert.equal(parsePasted('Inflation\t80').patch.econ.inflation, 80);
});

function click(n) { assert.ok(n, 'dugum yok'); fire(n, 'click'); }
