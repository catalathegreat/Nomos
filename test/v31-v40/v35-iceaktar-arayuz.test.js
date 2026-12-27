// Nomos: kurgusal Model BM kriz haritasi. SPEC-v35 5: hukumet kartini Excel'den alma penceresi (public/js/io/gov-import-ui.js)
// GERCEK sunucu kurallariyla (server/ops.js applyOp); sahte olan yalniz soket ve sayfadir (v25-komutanlik-ortak.js sahnesi).
// Yapistirilan blok onizlemeye duser, onay tek gov:update gonderir, iki birlestirme secenegi, acici yokken iki dilli hata, xlsx yolu
// testte enjekte edilen aciciyla (node:zlib). Dosyalar test icinde uretilir; rakamlar ve adlar komitenin kurgusal senaryosudur.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ctx, field, modalBox, modalRoot, net, store, wait, dom } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const GI = await import('../../public/js/io/gov-import-ui.js');
const PK = await import('../../public/js/pick.js');
const CA = await import('../../public/js/command-actions.js');
const { setLang } = await import('../../shared/i18n.js');
const { inflateRawStream } = await import('../../shared/xlsx.js');
const { GOV_LIMITS } = await import('../../shared/gov.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

PK.initPick(ctx());
CA.initCommandActions(ctx());
GD.setGovNames({ nameOf: (c) => ({ BWA: 'Botsvana', ZAF: 'Güney Afrika', NAM: 'Namibya' }[c] || c), choices: () => [{ code: 'ZAF', name: 'Güney Afrika' }, { code: 'NAM', name: 'Namibya' }] });

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ZLIB = (b, { maxBytes } = {}) => zlib.inflateRawSync(b, Number.isFinite(maxBytes) ? { maxOutputLength: maxBytes } : {});
let S = null;
let masa = null;
let viewer = null;
let A = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => {
  const st = buildFullState(S);
  const me = viewer ? S.profiles.find((p) => p.id === viewer) : masa;
  store.setState({ ...filterStateFor(st, me), ...(viewer ? {} : { profiles: st.profiles }) });
};
const ops = () => net.sent.filter((x) => x.kind.startsWith('gov:'));
const gov = () => (S.govs || {}).BWA || null;
const top = () => modalBox();
const f = (name) => field(top(), name);
const click = (n) => { assert.ok(n, 'dugum yok'); fire(n, 'click'); };
const paste = async (text, kind = 'auto') => {
  const k = f('gov.import.kind');
  k.value = kind;
  const box = f('gov.import.paste');
  box.value = text;
  fire(box, 'input');
  click(f('gov.import.preview'));
  await wait(1);
};
const rows = () => top().querySelectorAll('.gov-imp-table tbody tr');
const rowOf = (re) => rows().find((r) => re.test(r.textContent));
const confirmOk = async () => { click(f('gov.import.ok')); await wait(10); };
const errText = () => { const e = top().querySelector('.gov-imp-err'); return e && !e.hidden ? e.textContent : ''; };
const pickMode = (m) => { const r = f(`gov.import.mode.${m}`); for (const x of top().querySelectorAll('input[type="radio"]')) x.checked = x === r; fire(r, 'change'); };
const closeAll = async () => { GD.closeGovDialog(); await wait(5); modalRoot.replaceChildren(); };

beforeEach(async () => {
  await closeAll();
  GI.setGovImportInflater(undefined);
  viewer = null;
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } });
  A = act('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'ukuzey', password: 'Cok-Gizli-9173' }, faction: {} });
  store.reset();
  sync();
  store.setConnected(true);
  store.setTool('select');
  net.sent.length = 0;
  dom.toasts.replaceChildren();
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

// ---------------------------------------------------------------- sentetik .xlsx (satir ici metin, deflate, veri tanimlayicili)

function makeZip(entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const data = Buffer.from(e.data, 'utf8');
    const comp = zlib.deflateRawSync(data);
    const name = Buffer.from(e.name, 'utf8');
    const crc = zlib.crc32(data);
    const flags = 0x0808;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags, 6); lh.writeUInt16LE(8, 8); lh.writeUInt16LE(name.length, 26);
    const dd = Buffer.alloc(16);
    dd.writeUInt32LE(0x08074b50, 0); dd.writeUInt32LE(crc, 4); dd.writeUInt32LE(comp.length, 8); dd.writeUInt32LE(data.length, 12);
    const local = Buffer.concat([lh, name, comp, dd]);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(flags, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([ch, name]));
    locals.push(local);
    offset += local.length;
  }
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]));
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// sheets: [{ name, cells: { A1: metin | sayi } }]
function makeXlsx(sheets) {
  const sheetXml = sheets.map((sh) => {
    const byRow = new Map();
    for (const [a, v] of Object.entries(sh.cells)) {
      const r = Number(/\d+/.exec(a)[0]);
      if (!byRow.has(r)) byRow.set(r, []);
      byRow.get(r).push(typeof v === 'number' ? `<c r="${a}"><v>${v}</v></c>` : `<c r="${a}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`);
    }
    const body = [...byRow.entries()].sort((x, y) => x[0] - y[0]).map(([r, cs]) => `<row r="${r}">${cs.join('')}</row>`).join('');
    return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${body}</sheetData></worksheet>`;
  });
  const wb = `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${
    sheets.map((sh, i) => `<sheet name="${esc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${
    sheets.map((sh, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`;
  return makeZip([
    { name: '[Content_Types].xml', data: '<Types/>' },
    { name: 'xl/workbook.xml', data: wb },
    { name: 'xl/_rels/workbook.xml.rels', data: rels },
    ...sheetXml.map((x, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: x })),
  ]);
}
const BOOK = () => makeXlsx([
  { name: 'Politics', cells: { A1: 'GDP:', B1: '190 Million Rand', A2: 'Inflation:', B2: 0.12, A3: 'Interest Rate:', B3: '8–12%', D1: 'Corruption:', E1: 'INADEQUATE' } },
  { name: 'Ministries', cells: { A1: 'Role', B1: 'Name', A2: 'Minister of Finance', B2: 'K. Mogae', A3: 'Minister of Health', B3: 'L. Dee' } },
  { name: 'Parties', cells: { A1: 'Party Name', B1: 'Hur Parti', C1: 'Ulusal Cephe', A2: 'Ideology', B2: 'Liberal', C2: 'Merkez sol', A3: 'Members', B3: 'Uye A1', C3: 'Uye B1', B4: 'Uye A2' } },
  { name: 'Military', cells: { A1: 'Personnel Status', B1: 'Polis', A2: 'Effectiveness', B2: 'MODERATE', A3: 'Politicization', B3: 'LOW', A4: 'Satisfaction from Government', B4: 'Sometimes' } },
  { name: 'Roll Call PCC', cells: { A1: 'Delegate', B1: 'Present' } },
  { name: 'Status', cells: { A1: 'Su yasasi kabul edildi.', A2: 'Yeni fon kuruldu.' } },
]);
const fakeFile = (bytes, name = 'Botswana Government.xlsx', size = bytes.length) => ({
  name, size, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
});
const choose = async (file) => {
  const inp = f('gov.import.file');
  inp.files = [file];
  fire(inp, 'change', { target: inp });
  await wait(20);
};

const BLOCK = 'GDP:\t190 Million Rand\nInflation:\t12%\nInterest Rate:\t8–12%\nStability:\tMODERATE\nMadeUp Row:\tfoo\n\nFOREIGN RELATIONS\nNamibya\t8\nZambia\t11';

// ---------------------------------------------------------------- testler

test('5: karttaki "Excel\'den al" -> yapistirilan blok onizlemeye duser ("metin olarak alindi", notlar, uyarilar); onay tek gov:update, kart dogar', async () => {
  GD.openGovDialog('BWA');
  click(f('gov.import'));
  await wait(5);
  assert.equal(modalRoot.children.length, 2, 'kart penceresinin ustunde ikinci pencere');
  const dlg = top().querySelector('.modal');
  assert.ok(dlg.classList.contains('gov-import-modal') && dlg.classList.contains('wide'));
  assert.match(top().textContent, /Excel'den al: Botsvana/);
  assert.equal(f('gov.import.ok').disabled, true, 'onizleme yokken onay pasif');
  assert.equal(f('gov.import.mode.replace').checked, true, 'varsayilan: uzerine yaz');
  assert.equal(f('gov.import.mode.fill').checked, false);
  // her denetimin etiketi var
  for (const name of ['gov.import.file', 'gov.import.kind', 'gov.import.paste']) {
    const n = f(name);
    assert.ok(top().querySelector(`label[for="${n.id}"]`), `${name} etiketi`);
  }
  for (const m of ['replace', 'fill']) assert.equal(f(`gov.import.mode.${m}`).parentNode.tagName, 'LABEL');
  // onay onizlemesiz: hata, op yok
  await confirmOk();
  assert.match(errText(), /Önce bir dosya seçin/);
  assert.equal(ops().length, 0);

  await paste(BLOCK);
  assert.equal(errText(), '');
  assert.equal(rows().length, 7);
  assert.match(rowOf(/Faiz oranı/).textContent, /Metin olarak alındı/);
  assert.match(rowOf(/Faiz oranı/).textContent, /8–12%/);
  assert.match(rowOf(/GSYİH/).textContent, /Çarpan uygulandı/);
  // SPEC-v39 8 (Asama 2, bilincli guncelleme): para adi listeden koda eslenir ("Rand" -> ZAR)
  assert.match(rowOf(/GSYİH/).textContent, /190\.000\.000 ZAR/, 'tutar tam ve dosyanin birimiyle (eslenmis kod)');
  assert.match(rowOf(/Enflasyon/).textContent, /%12/);
  assert.match(rowOf(/Genel istikrar/).textContent, /Orta/);
  assert.match(rowOf(/MadeUp Row/).textContent, /Komitenin kendi satırı/);
  assert.match(rowOf(/Zambia/).textContent, /10 \/ 10.*Puan 0-10/);
  assert.match(top().querySelector('.gov-imp-warn').textContent, /B3 · Interest Rate: Sayı olarak okunamadı/);
  assert.match(top().querySelector('.gov-imp-lists').textContent, /Dış ilişkiler: dosyadaki 2 satır yazılır\./);
  assert.match(top().querySelector('.gov-imp-counts').textContent, /4 alan, 1 komitenin kendi satırı, 2 dış ilişki/);
  assert.equal(f('gov.import.ok').disabled, false);

  await confirmOk();
  assert.deepEqual(ops(), [{
    kind: 'gov:update', id: 'BWA', patch: {
      currency: 'ZAR',
      econ: { gdp: 190000000, inflation: 12, interestRate: '8–12%' },
      welfare: { stability: 'moderate' },
      extra: { econ: [{ label: 'MadeUp Row', value: 'foo' }] },
      relations: [{ name: 'Namibya', code: 'NAM', score: 8 }, { name: 'Zambia', score: 10 }],
    },
    import: true, // SPEC-v37 3.4: toplu alma egilim yazmaz
  }], 'tek yazim; adi tam yazilan ulke koda baglanir');
  assert.equal(modalRoot.children.length, 1, 'ice aktarma penceresi kapandi, kart penceresi acik');
  assert.equal(gov().econ.gdp, 190000000);
  assert.equal(gov().currency, 'ZAR');
  // kart penceresi store degisikligiyle tazelendi: ozet serisi ve dugmeler
  // SPEC-v39 3.2 (U2 Asama 2, bilincli): ulke durumu penceresinde para simgesi onde ("R190 Mn"; ZAR'in simgesi R)
  assert.match(top().querySelector('[data-stat="gdp"]').getAttribute('aria-label'), /GSYİH: R190\sMn/);
  // SPEC-v37 3.2: Excel'den al yalniz Durum ekraninin "..." menusunde; sil Ayarlar'da
  assert.ok(f('gov.more').querySelector('[data-field="gov.import"]'));
  GD.selectTab('settings');
  assert.ok(f('gov.reset'));
  assert.equal(f('gov.import'), null, 'Ayarlar\'da Excel\'den al yok');
  GD.selectTab('summary');
  assert.match(dom.toasts.textContent, /Excel'den alındı: kartın 5 bölümü güncellendi\. Ctrl\+Z/);
  // ayni blok ikinci kez: degisecek bir sey yok, op yok
  click(f('gov.import'));
  await wait(5);
  await paste(BLOCK);
  assert.match(top().querySelector('.gov-imp-preview').textContent, /Kartta değişecek bir şey yok/);
  await confirmOk();
  assert.match(errText(), /Kartta değişecek bir şey yok/);
  assert.equal(ops().length, 1);
});

test('5: "Mevcut degerlerin uzerine yaz" (varsayilan) alanlari yeniler, listeyi tamamen degistirir; dosyada olmayan alan kalir', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { gdp: 5, debt: 7 }, cabinet: [{ role: 'Minister of Finance', name: 'Old Name' }, { role: 'Speaker', name: 'S. One' }] } });
  sync();
  GI.openGovImport('BWA', { name: 'Botsvana' });
  await paste('Currency:\tRand\nGDP:\t9\nInflation:\t4');
  assert.match(rowOf(/GSYİH/).textContent, /^(?!.*korunur)/, 'uzerine yazda korunur isareti yok');
  await confirmOk();
  assert.deepEqual(ops().at(-1), { kind: 'gov:update', id: 'BWA', patch: { currency: 'ZAR', econ: { gdp: 9, inflation: 4, debt: 7 } }, import: true }, 'SPEC-v39 8: Rand -> ZAR');
  assert.deepEqual(gov().econ, { gdp: 9, inflation: 4, debt: 7 }, 'dosyada olmayan borc kaldi');
  // liste: karttaki iki satir dosyadakiyle degisir
  GI.openGovImport('BWA');
  await paste('Role\tName\nMinister of Finance\tOld Name\nMinister of Health\tC. Dee', 'ministries');
  assert.match(top().querySelector('.gov-imp-lists').textContent, /Kabine: karttaki 2 satır dosyadaki 2 satırla değişir\./);
  await confirmOk();
  assert.deepEqual(ops().at(-1).patch, { cabinet: [{ role: 'Minister of Finance', name: 'Old Name' }, { role: 'Minister of Health', name: 'C. Dee' }] });
  assert.equal(ops().length, 2, 'her ice aktarma tek gov:update');
  assert.equal(gov().currency, 'ZAR');
});

test('5: "Yalniz bos alanlari doldur" karttaki degeri korur, liste satirlarini sona ekler (ayni satir ikinci kez eklenmez)', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { gdp: 5, debt: 7 }, cabinet: [{ role: 'Minister of Finance', name: 'Old Name' }, { role: 'Speaker', name: 'S. One' }] } });
  sync();
  GI.openGovImport('BWA');
  await paste('Currency:\tRand\nGDP:\t9\nInflation:\t4');
  pickMode('fill');
  assert.match(rowOf(/GSYİH/).textContent, /Kartta değer var; korunur/);
  assert.ok(rowOf(/GSYİH/).classList.contains('kept'));
  assert.match(rowOf(/Para birimi/).textContent, /korunur/);
  assert.doesNotMatch(rowOf(/Enflasyon/).textContent, /korunur/);
  await confirmOk();
  assert.deepEqual(ops(), [{ kind: 'gov:update', id: 'BWA', patch: { econ: { gdp: 5, inflation: 4, debt: 7 } }, import: true }], 'para birimi ve GSYIH korunur, yalniz bos alan gider');
  assert.equal(gov().currency, 'Pula');
  GI.openGovImport('BWA');
  assert.equal(f('gov.import.mode.replace').checked, true, 'her acilista varsayilan uzerine yaz');
  await paste('Role\tName\nMinister of Finance\tOld Name\nMinister of Health\tC. Dee', 'ministries');
  pickMode('fill');
  assert.match(top().querySelector('.gov-imp-lists').textContent, /Kabine: dosyadaki 2 satırdan 1 tanesi eklenir\./);
  assert.match(rowOf(/Old Name/).textContent, /Kartta var; eklenmez/);
  await confirmOk();
  assert.deepEqual(ops().at(-1).patch, { cabinet: [{ role: 'Minister of Finance', name: 'Old Name' }, { role: 'Speaker', name: 'S. One' }, { role: 'Minister of Health', name: 'C. Dee' }] });
});

test('5: xlsx yolu enjekte edilen aciciyla; yoklama sayfasi alinmaz; tek gov:update. Uzanti ve 20 MB denetimi', async () => {
  GI.setGovImportInflater(ZLIB);
  GI.openGovImport('BWA', { name: 'Botsvana' });
  assert.equal(top().querySelector('.gov-imp-noinflate'), null, 'acici varken uyari yok');
  assert.match(f('gov.import.file').getAttribute('accept'), /\.xlsx/);
  // yanlis uzanti ve boyut: hata, alan isaretli, op yok
  await choose(fakeFile(new Uint8Array(4), 'eski.xls'));
  assert.match(errText(), /Yalnız \.xlsx dosyası alınır/);
  assert.equal(f('gov.import.file').getAttribute('aria-invalid'), 'true');
  await choose(fakeFile(new Uint8Array(4), 'buyuk.xlsx', 20 * 1024 * 1024 + 1));
  assert.match(errText(), /20 MB/);
  // bozuk dosya: okuyucunun iki dilli hatasi
  await choose(fakeFile(new Uint8Array([1, 2, 3, 4, 5]), 'bozuk.xlsx'));
  assert.match(errText(), /geçerli bir \.xlsx/);
  assert.equal(ops().length, 0);

  await choose(fakeFile(BOOK()));
  assert.equal(errText(), '');
  assert.match(top().querySelector('.gov-imp-status').textContent, /Botswana Government\.xlsx okundu/);
  assert.match(rowOf(/GSYİH/).textContent, /Politics B1/);
  // SPEC-v37 4.4: yuzde bicimi olmayan duz 0,12 hucresi %0,12 kalir (onizlemede not); yuzde bicimli hucre v37 testlerinde
  assert.match(rowOf(/Enflasyon/).textContent, /%0,12.*Yüzde biçimi yok/);
  assert.match(rowOf(/Yolsuzluk/).textContent, /Yetersiz/);
  assert.match(rowOf(/K\. Mogae/).textContent, /Ministries A2/);
  assert.match(top().querySelector('.gov-imp-skipped').textContent, /Roll Call PCC: Yoklama sayfası alınmadı/);
  assert.match(rowOf(/Hur Parti/).textContent, /Siyasi partiler.*Liberal · 2 üye/);
  assert.match(rowOf(/Polis/).textContent, /Güvenlik kurumları.*Etkinlik: Orta/);
  assert.match(rowOf(/Polis/).textContent, /Siyasallaşma: Düşük/);
  assert.match(rowOf(/Su yasasi/).textContent, /^OlaylarOlay/);
  assert.match(top().querySelector('.gov-imp-lists').textContent, /Siyasi partiler: dosyadaki 2 satır yazılır\..*Olaylar: dosyadaki 2 satır yazılır\./);
  await confirmOk();
  assert.equal(ops().length, 1, 'tek yazim');
  const sent = ops()[0];
  assert.deepEqual(Object.keys(sent.patch).sort(), ['cabinet', 'currency', 'econ', 'events', 'parties', 'security', 'welfare']);
  assert.deepEqual(sent.patch.econ, { gdp: 190000000, inflation: 0.12, interestRate: '8–12%' });
  assert.deepEqual(sent.patch.welfare, { corruption: 'inadequate' });
  assert.deepEqual(sent.patch.cabinet, [{ role: 'Minister of Finance', name: 'K. Mogae' }, { role: 'Minister of Health', name: 'L. Dee' }]);
  assert.deepEqual(sent.patch.events, [{ text: 'Su yasasi kabul edildi.' }, { text: 'Yeni fon kuruldu.' }]);
  assert.deepEqual(sent.patch.parties.map((p) => [p.name, p.ideology, p.members]), [['Hur Parti', 'Liberal', 'Uye A1\nUye A2'], ['Ulusal Cephe', 'Merkez sol', 'Uye B1']]);
  assert.equal(sent.patch.security[0].name, 'Polis');
  assert.deepEqual(gov().cabinet, sent.patch.cabinet, 'sunucu karti yamayla ayni');
  assert.equal(modalRoot.children.length, 0);
});

test('5: acici yokken (DecompressionStream yok) iki dilli hata ve yapistirma onerisi; tarayici acicisinin tanınması', async () => {
  const DS = globalThis.DecompressionStream;
  assert.equal(GI.browserInflater(), inflateRawStream, 'Node 24: DecompressionStream deflate-raw var');
  try {
    delete globalThis.DecompressionStream;
    assert.equal(GI.browserInflater(), null);
    GI.openGovImport('BWA');
    assert.match(top().querySelector('.gov-imp-noinflate').textContent, /Bu tarayıcı \.xlsx dosyasını açamıyor/, 'acilista uyari');
    await choose(fakeFile(BOOK()));
    assert.match(errText(), /Bu tarayıcı \.xlsx dosyasını açamıyor.*Tabloyu yapıştır/);
    assert.equal(document.activeElement, f('gov.import.paste'), 'odak yapistirma kutusuna');
    assert.equal(top().querySelector('.gov-imp-table'), null);
    setLang('en', { reload: false });
    await choose(fakeFile(BOOK()));
    assert.match(errText(), /This browser cannot open \.xlsx files.*Paste a table/);
    assert.equal(GI.noInflateText().includes('paste'), true);
    // okuyucunun 'noInflate' hatasi da ayni metne doner
    assert.match(GI.importErrorText(Object.assign(new Error('x'), { code: 'noInflate' })), /cannot open \.xlsx/);
  } finally {
    setLang('tr', { reload: false });
    globalThis.DecompressionStream = DS;
  }
  // 'deflate-raw' bicimini bilmeyen DecompressionStream (eski tarayici) da yok sayilir
  class OldDS { constructor(kind) { if (kind !== 'gzip') throw new TypeError('unsupported'); } }
  try {
    globalThis.DecompressionStream = OldDS;
    assert.equal(GI.browserInflater(), null);
  } finally {
    globalThis.DecompressionStream = DS;
  }
  assert.equal(ops().length, 0);
});

test('5: kart boyutu tavani asilacaksa onay reddedilir (op yok); delege ve "gozuyle bak" pencereyi acamaz, dugme yok', async () => {
  GI.openGovImport('BWA');
  const long = Array.from({ length: 200 }, (_, i) => `Olay ${i} ${'x'.repeat(580)}`).join('\n');
  await paste(long, 'status');
  assert.match(top().querySelector('.gov-imp-preview').textContent, /kart boyutu sınırı aşar \(\d+ KB; en çok 32 KB\)/);
  await confirmOk();
  assert.match(errText(), /sınırı aşar/);
  assert.equal(ops().length, 0);
  assert.equal(modalRoot.children.length, 1, 'pencere acik kalir');
  await closeAll();
  // delege
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 1 } } }); // SPEC-v37 1.1: herkese acik
  viewer = A.profile.id;
  sync();
  assert.equal(await GI.openGovImport('BWA'), null);
  assert.equal(modalRoot.children.length, 0);
  GD.openGovDialog('BWA');
  assert.equal(f('gov.import'), null, 'delegede Excel dugmesi yok');
  await closeAll();
  viewer = null;
  sync();
  store.setViewAs(A.profile.id);
  assert.equal(await GI.openGovImport('BWA'), null, 'gozuyle bakarken yazilmaz');
  store.setViewAs(null);
  assert.equal(await GI.openGovImport('TR-34'), null, 'il kodunda kart yok');
});

test('5: baglanti yokken onay pasif; baglanti gelince onizleme varsa acilir, yoksa pasif kalir', async () => {
  GI.openGovImport('BWA');
  store.setConnected(false);
  assert.equal(f('gov.import.ok').disabled, true);
  store.setConnected(true);
  assert.equal(f('gov.import.ok').disabled, true, 'onizlemesiz dugme baglanti gelince acilmaz');
  await paste('GDP:\t9');
  assert.equal(f('gov.import.ok').disabled, false);
  store.setConnected(false);
  assert.equal(f('gov.import.ok').disabled, true, 'baglanti yok');
  store.setConnected(true);
  assert.equal(f('gov.import.ok').disabled, false);
  await confirmOk();
  assert.deepEqual(ops(), [{ kind: 'gov:update', id: 'BWA', patch: { econ: { gdp: 9 } }, import: true }]);
});

test('5: mergeImport saf: iki secenek, komitenin kendi satirlari bolum bolum, liste tavaninda dusen satir sayilir', () => {
  const card = {
    id: 'BWA', currency: 'Pula', econ: { gdp: 5 }, extra: { econ: [{ label: 'Date', value: '1975' }], health: [{ label: 'Clinics', value: '12' }] },
    regions: Array.from({ length: GOV_LIMITS.regions - 1 }, (_, i) => ({ name: `R${i}` })),
  };
  const patch = { econ: { gdp: 9, debt: 3 }, extra: { econ: [{ label: 'date', value: '1976' }, { label: 'Port', value: 'yes' }] }, regions: [{ name: 'R1' }, { name: 'Yeni 1' }, { name: 'Yeni 2' }] };
  const r = GI.mergeImport(card, patch, 'replace');
  assert.deepEqual(r.patch.econ, { gdp: 9, debt: 3 });
  assert.deepEqual(r.patch.extra, { econ: [{ label: 'date', value: '1976' }, { label: 'Port', value: 'yes' }], health: [{ label: 'Clinics', value: '12' }] }, 'saglik satirlari kalir');
  assert.deepEqual(r.patch.regions, patch.regions);
  assert.equal(r.patch.currency, undefined, 'dosyada para birimi yok: yamada yok');
  const fl = GI.mergeImport(card, patch, 'fill');
  assert.deepEqual(fl.patch.econ, { gdp: 5, debt: 3 });
  assert.deepEqual(fl.patch.extra.econ, [{ label: 'Date', value: '1975' }, { label: 'Port', value: 'yes' }], 'ayni etiket (buyuk/kucuk harf yok sayilir) eklenmez');
  assert.equal(fl.patch.regions.length, GOV_LIMITS.regions);
  assert.equal(fl.patch.regions.at(-1).name, 'Yeni 1');
  assert.deepEqual(fl.cut, { regions: 1 });
  assert.deepEqual(GI.mergeImport(card, { econ: { gdp: 5 } }, 'replace').patch, {}, 'degismeyen bolum yamaya girmez');
  assert.deepEqual(GI.mergeImport(null, { econ: { gdp: 1 } }, 'fill', 'BWA').patch, { econ: { gdp: 1 } }, 'kart yokken iki secenek ayni');
  assert.deepEqual(GI.IMPORT_MODES, ['replace', 'fill']);
});

test('kaynak: yeni dosya baglam notu, em dash yok, t( iki argumanli, LF, yasak sozcuk yok; gov.css ek kurallari sonda; gov-dialog dokunusu', () => {
  const raw = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  const src = raw('public/js/io/gov-import-ui.js');
  assert.match(src.split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi\. /);
  assert.equal(src.includes('\u2014'), false, 'em dash');
  assert.equal(src.includes('\r'), false, 'LF');
  let n = 0;
  for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) { n++; assert.equal(m[2], ',', `tek dilli t('${m[1]}')`); }
  assert.ok(n > 30, `t( cagrisi ${n}`);
  assert.equal(/\bt\(\s*[`"]/.test(src), false);
  assert.equal(/'Parties'/.test(src), false, '"Parties" taraflarin adidir');
  assert.equal(/fact[iıİI]on|fraksiyon/iu.test(src), false);
  const TR_TUR = /(^|[^\p{L}])[Tt]ur(lar)?(ı|u|ın|un|a|da|dan|daki|la|ıyla|uyla|ının|unun|ına|una|ında|unda|ından|undan|ını|unu|lu|suz)?(?![\p{L}])/u;
  for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)) {
    assert.equal(TR_TUR.test(m[1]), false, `"tur": ${m[1]}`);
    assert.equal(/\b[Rr]ounds?\b/.test(m[2] ?? m[3] ?? ''), false, `"round": ${m[2] ?? m[3]}`);
  }
  // CSS: ek kurallar dosyanin sonunda kendi basligiyla; sabit renk yok; telefonda tam ekran ve 40 px
  const css = raw('public/css/gov.css');
  assert.equal(css.includes('\r'), false);
  const at = css.indexOf("/* ---------------------------------------------------------------- Excel'den alma");
  assert.ok(at > css.indexOf('/* ---------------------------------------------------------------- telefon'), 'ek kurallar sonda');
  const imp = css.slice(at);
  assert.equal(/\.gov-(?!imp|import|table|err|note|reason|sec-title|tag|area|select|label|actions|field|control)[a-z]/.test(imp.replace(/\/\*[\s\S]*?\*\//g, '')), false, 'yalniz ice aktarma siniflari');
  assert.deepEqual(imp.replace(/\/\*[\s\S]*?\*\//g, '').match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi) || [], []);
  assert.match(imp, /\.modal\.gov-import-modal, \.modal\.gov-import-modal\.wide \{[^}]*width: 100%;[^}]*height: 100dvh;/);
  assert.match(imp, /\.gov-imp-radio, \.gov-imp-file-input \{ min-height: 40px; \}/);
  assert.match(imp, /\.gov-imp-table-wrap \{[^}]*overflow: auto;/, 'tablo kendi kabinda kayar');
  // gov-dialog: yalniz dugme ve ice aktarma cagrisi
  const dlg = raw('public/js/gov-dialog.js');
  assert.match(dlg, /import \{ openGovImport \} from '\.\/io\/gov-import-ui\.js';/);
  assert.equal(dlg.match(/'gov\.import'/g).length, 1);
  assert.equal(dlg.match(/openGovImport\(/g).length, 1);
});
