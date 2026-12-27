// Nomos: kurgusal Model BM kriz haritasi. SPEC-v35 asama 2-3 inceleme bulgularinin (inceleme 2a ve 2b) koruyucu testleri:
// eszamanli bolum ve liste yazimi, hizli gorunurluk ve gizlilik tiklari, tesis tutari binlik ayirici, iki dilli ulke adi
// baglama, bas sifirli ondalik, EN tekil/cogul, ice aktarma okuyucusunun dogrusal sureleri. GERCEK sunucu kurallariyla
// (server/ops.js applyOp); sahte olan yalniz soket ve sayfadir. Rakamlar komitenin kendi senaryosudur; gercek ulke verisi yok.
// Zararsiz egitim yazilimi testi.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ctx, dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const M = await import('../../public/js/gov-model.js');
const EI = await import('../../public/js/panels/economy-item.js');
const GI = await import('../../public/js/io/gov-import-ui.js');
const IMP = await import('../../shared/gov-import.js');
const X = await import('../../shared/xlsx.js');
const PK = await import('../../public/js/pick.js');
const CA = await import('../../public/js/command-actions.js');
const i18n = await import('../../shared/i18n.js');
const { op } = await import('../../public/js/api.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

PK.initPick(ctx());
CA.initCommandActions(ctx());
// secicinin iki dilli adlari (countries.js getCountryNames ile ayni bicim: etkin dilde ad + alt: { tr, en })
GD.setGovNames({
  nameOf: (c) => ({ BWA: 'Botsvana', ZAF: 'Güney Afrika', NAM: 'Namibya' }[c] || c),
  choices: () => [{ code: 'ZAF', name: 'Güney Afrika', alt: ['Güney Afrika', 'South Africa'] }, { code: 'NAM', name: 'Namibya', alt: ['Namibya', 'Namibia'] }],
});

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let L = '';
let A = null;
let B = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, masa), profiles: st.profiles }); };
const gov = () => (S.govs || {}).BWA || null;
const govOps = () => net.sent.filter((x) => x.kind === 'gov:update');
const inDialog = (f) => field(modalBox(), f);
const typeIn = (f, text) => { const n = inDialog(f); assert.ok(n, f); n.value = text; fire(n, 'input'); return n; };
const tick = (n, on = true) => { assert.ok(n, 'kutu yok'); n.checked = on; fire(n, 'change'); };
const toastText = () => dom.toasts.textContent;
// gercek sunucu: islem hemen uygulanir ve durum gelir
const applyNow = (kind, data) => {
  try { const r = applyOp(S, masa, { kind, ...data }, { passHash: HASH }); sync(); return r.data || {}; } catch (e) { return { error: e.message, errorEn: e.messageEn || e.message }; }
};

beforeEach(async () => {
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  L = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  A = act('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'ukuzey', password: 'Cok-Gizli-9173' }, faction: {} });
  B = act('party:create', { name: 'Guney', color: '#7c2d12', account: { username: 'uguney', password: 'Cok-Gizli-9173' }, faction: {} });
  store.reset();
  sync();
  store.setConnected(true);
  store.setTool('select');
  store.activeLayerId = L;
  net.sent.length = 0;
  net.answer = applyNow;
});

// ---------------------------------------------------------------- 2a bulgu 1: eszamanli bolum ve liste yazimi

test('2a-1: alan bolumu yazimi, beklerken baskasinin yazdigi alani silmez (yalniz degisen alan gider)', async () => {
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 1 } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'econ' });
  // SPEC-v39 Asama 4 (bilincli degisiklik): sayi kutusu kalemle acilir, kutudan cikinca yazilir
  const put = (f, v) => { fire(inDialog(f.replace(/^gov\./, 'gov.edit.')), 'click'); const n = typeIn(f, v); const ed = n.closest('.gov-exact'); n.blur(); fire(ed, 'focusout', { relatedTarget: null }); };
  put('gov.econ.gdp', '500');
  // ikinci Kriz Masasi sekmesi ayni bolumun baska alanini yazar (600 ms beklerken)
  act('gov:update', { id: 'BWA', patch: { econ: { ...gov().econ, inflation: 7 } } });
  sync();
  await wait(700);
  assert.deepEqual(gov().econ, { gdp: 500, inflation: 7 }, 'enflasyon korundu');
  assert.deepEqual(govOps().at(-1).set, { 'econ.gdp': 500 }, 'SPEC-v40 BR-01: yalniz yazilan alan gider, birlestirmeyi sunucu yapar');
  // ayni pencerede ikinci alan: once yazilan alan da kalir (ayni yazimin parcalari)
  put('gov.econ.interestRate', '4');
  put('gov.econ.gdp', '600');
  await wait(700);
  assert.deepEqual(gov().econ, { gdp: 600, inflation: 7, interestRate: 4 });
});

test('2a-1: liste: araya eklenen satir korunur; ayni satiri iki kisi degistirirse bizimki gecer ve haber verilir', async () => {
  act('gov:update', { id: 'BWA', patch: { cabinet: [{ role: 'Başbakan', name: 'A' }] } });
  sync();
  GD.openGovDialog('BWA', { tab: 'cabinet' });
  typeIn('gov.cabinet.0.name', 'AB');
  act('gov:update', { id: 'BWA', patch: { cabinet: [...gov().cabinet, { role: 'Maliye', name: 'C' }] } });
  sync();
  await wait(700);
  assert.deepEqual(gov().cabinet, [{ role: 'Başbakan', name: 'AB' }, { role: 'Maliye', name: 'C' }], 'iki tarafin degisikligi de kaldi');
  assert.doesNotMatch(toastText(), /başka biri de/, 'cakisma yok, uyari yok');
  // ayni satir: baskasi Maliye'yi D yapar, biz E yazariz
  GD.closeGovDialog();
  await wait(5);
  GD.openGovDialog('BWA', { tab: 'cabinet' });
  typeIn('gov.cabinet.1.name', 'E');
  act('gov:update', { id: 'BWA', patch: { cabinet: [gov().cabinet[0], { role: 'Maliye', name: 'D' }] } });
  sync();
  await wait(700);
  assert.deepEqual(gov().cabinet[1], { role: 'Maliye', name: 'E' });
  assert.match(toastText(), /başka biri de "Kabine" bölümünü değiştirdi/);
});

test('2a-1: M.mergeRows: degisen satir bizden, gerisi sunucudan; iki tarafin eklemeleri; silmede bizimki ve clash', () => {
  const b = [{ n: 1 }, { n: 2 }];
  assert.deepEqual(M.mergeRows(b, [{ n: 1 }, { n: 20 }], b), { rows: [{ n: 1 }, { n: 20 }], clash: false });
  assert.deepEqual(M.mergeRows(b, [{ n: 10 }, { n: 2 }, { n: 3 }], [{ n: 1 }, { n: 22 }, { n: 4 }]),
    { rows: [{ n: 10 }, { n: 22 }, { n: 4 }, { n: 3 }], clash: false });
  assert.deepEqual(M.mergeRows(b, [{ n: 1 }, { n: 20 }], [{ n: 1 }, { n: 21 }]), { rows: [{ n: 1 }, { n: 20 }], clash: true });
  assert.deepEqual(M.mergeRows(b, [{ n: 1 }], [{ n: 1 }, { n: 2 }, { n: 3 }]), { rows: [{ n: 1 }], clash: true }, 'silme: bizimki');
  assert.deepEqual(M.mergeRows(b, b, [{ n: 9 }]), { rows: [{ n: 9 }], clash: false }, 'biz degistirmediysek sunucununki');
});

test('2a-1: komitenin kendi satirlari: bir bolumun satiri yazilirken baska bolume eklenen satir silinmez', async () => {
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 1 }, extra: { econ: [{ label: 'Kur', value: '1' }] } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'econ' });
  typeIn('gov.extra.econ.0.value', '2');
  act('gov:update', { id: 'BWA', patch: { extra: { ...gov().extra, welfare: [{ label: 'Göç', value: 'yüksek' }] } } });
  sync();
  await wait(700);
  assert.deepEqual(gov().extra, { econ: [{ label: 'Kur', value: '2' }], welfare: [{ label: 'Göç', value: 'yüksek' }] });
});

// ---------------------------------------------------------------- 2a bulgu 2: hizli tiklar (yanit gelmeden)

// Yanit gelmeden: islem kaydedilir, durum degismez (tunelde 100-300 ms); sonra sirayla uygulanir
function holdAnswers() {
  const held = [];
  net.answer = (kind, data) => { held.push([kind, data]); return {}; };
  return () => { for (const [kind, data] of held) applyNow(kind, data); held.length = 0; };
}

test('2a-2: gizli bolum kutulari yanit gelmeden art arda isaretlenince ikisi de gizli kalir', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } });
  sync();
  GD.openGovDialog('BWA', { tab: 'visibility' });
  const release = holdAnswers();
  tick(inDialog('gov.secret.econ'));
  tick(inDialog('gov.secret.welfare'));
  assert.deepEqual(govOps().map((x) => x.patch.secret), [['econ'], ['econ', 'welfare']], 'ikinci tik ilkinin ustune kurulur');
  await wait(5);
  release();
  assert.deepEqual(gov().secret, ['econ', 'welfare']);
  // yanittan sonra kaldirma canli karttan
  net.answer = applyNow;
  GD.selectTab('summary');
  GD.selectTab('visibility');
  tick(inDialog('gov.secret.econ'), false);
  await wait(5);
  assert.deepEqual(gov().secret, ['welfare']);
});

test('2a-2, SPEC-v37 1.1: delegasyon grubu + iki taraf hizli secimde birbirini silmez; gorunurluk secicisi yok', async () => {
  const g = act('group:create', { group: { name: 'Bakanlar' } }).group;
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 1 } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'visibility' });
  assert.equal(inDialog(`gov.visibility.g.${g.id}`), null, 'kart gorunurlugu secilmez');
  assert.equal(modalBox().querySelector(`[data-field="gov-vis-c-${A.faction.id}"]`), null);
  const release = holdAnswers();
  tick(inDialog(`gov.delegation.g.${g.id}`));
  tick(modalBox().querySelector(`[data-field="gov-del-c-${A.faction.id}"]`));
  tick(modalBox().querySelector(`[data-field="gov-del-c-${B.faction.id}"]`));
  await wait(5);
  release();
  assert.equal(gov().visibility, undefined, 'gorunurluk yazilmaz');
  assert.deepEqual(gov().delegation, { profiles: [A.profile.id, B.profile.id], groups: [g.id] });
});

// ---------------------------------------------------------------- 2a bulgu 3: tesis tutari

const h = {
  fieldRow: (text, node) => { const n = new FakeEl('div'); n.className = 'insp-field'; n.append(`${text}: `, node); return n; },
  readRow: (text, v) => { const n = new FakeEl('div'); n.className = 'insp-field ro'; n.append(`${text}: `, v instanceof FakeEl ? v : String(v)); return n; },
  selectControl: (name, options, value, onChange) => {
    const n = new FakeEl('select');
    n.dataset.field = name;
    for (const o of options) { const x = new FakeEl('option'); x.value = o.value; x.append(o.label); n.append(x); }
    n.value = value;
    n.addEventListener('change', () => onChange(n.value));
    return n;
  },
  sendItem: (id, patch) => op('item:update', { id, patch }),
  liveItem: (id) => store.rawItem(id),
  focusNext: () => {},
};

test('2a-3: tesis tutari binlik ayiriciyla yazilir; sayi olmayan yazim 0 yazmaz, kutu eski degere doner', async () => {
  const id = act('item:create', { item: { type: 'marker', layerId: L, title: 'Kuyu', icon: { key: 'zm:oil_field' }, geometry: { type: 'Point', coordinates: [24.7, -24.6] }, economy: { kind: 'oil', owner: 'BWA', income: 1000 } } }).item.id;
  sync();
  const section = () => EI.economySection({ kind: 'item', id, item: store.rawItem(id), fullAdmin: true }, h);
  let inc = field(section(), 'economy.income');
  assert.equal(inc.getAttribute('type'), 'text', 'type=number binlik ayiriciyi bos dizgiye cevirir');
  assert.equal(inc.getAttribute('inputmode'), 'decimal');
  assert.ok(inc.getAttribute('aria-label'), 'etiket');
  inc.value = '1.500.000';
  fire(inc, 'change');
  await wait(5);
  assert.equal(S.items.find((x) => x.id === id).economy.income, 1500000);
  inc = field(section(), 'economy.income');
  assert.equal(inc.value, '1.500.000', 'SPEC-v36 6.4: binlik ayiricili gosterim');
  const before = net.sent.length;
  inc.value = 'bir milyon';
  fire(inc, 'change');
  await wait(5);
  assert.equal(net.sent.length, before, 'yazilmadi');
  assert.equal(inc.value, '1.500.000', 'kutu eski degere dondu');
  assert.match(toastText(), /Sıfır ya da pozitif bir tutar yazın/);
  assert.equal(S.items.find((x) => x.id === id).economy.income, 1500000, 'gelir silinmedi');
  for (const [s, n] of [['1 500 000', 1500000], ['1,500,000', 1500000], ['2.000,5', 2000.5], ['', 0], ['-5', null], ['abc', null]]) {
    assert.equal(EI.parseAmount(s), n, s);
  }
});

// ---------------------------------------------------------------- 2a bulgu 4: iki dilli ulke adi

test('2a-4: Ingilizce ulke adi Turkce arayuzde baglanir; "yalniz bos alanlari doldur" ayni iliskiyi ikinci kez eklemez', () => {
  const choices = [{ code: 'NAM', name: 'Namibya', alt: ['Namibya', 'Namibia'] }, { code: 'ZAF', name: 'Güney Afrika', alt: ['Güney Afrika', 'South Africa'] }];
  assert.equal(GD.matchOwner('Namibia', choices).code, 'NAM');
  assert.equal(GD.matchOwner('  SOUTH AFRICA ', choices).code, 'ZAF');
  assert.equal(GD.matchOwner('guney afrika', choices).code, 'ZAF', 'aksan ve buyuk harf duyarsiz');
  assert.equal(GD.matchOwner('Narnia', choices), null);
  const resolveCode = (n) => { const c = GD.matchOwner(n, choices); return c ? c.code : null; };
  const res = IMP.parsePasted('FOREIGN RELATIONS\nNamibia\t8\nSouth Africa\t6\n', { kind: 'politics', resolveCode });
  assert.deepEqual(res.patch.relations, [{ name: 'Namibia', score: 8, code: 'NAM' }, { name: 'South Africa', score: 6, code: 'ZAF' }]);
  const card = { id: 'BWA', relations: [{ name: 'Namibya', code: 'NAM', score: 8 }, { name: 'Güney Afrika', code: 'ZAF', score: 6 }] };
  assert.equal(GI.mergeImport(card, res.patch, 'fill', 'BWA').card.relations.length, 2, 'kopya yok');
  // kodsuz dosya satiri, karttaki ayni adli kodlu satirin aynisidir
  const named = { id: 'BWA', relations: [{ name: 'Namibia', code: 'NAM', score: 3 }] };
  assert.equal(GI.mergeImport(named, { relations: [{ name: 'Namibia', score: 8 }] }, 'fill', 'BWA').card.relations.length, 1);
  assert.equal(GI.rowOnCard(named, { section: 'relations', label: 'Namibia' }), true, 'onizleme "Kartta var" der');
  assert.equal(GI.sameRelation({ name: 'X', code: 'NAM' }, { name: 'X', code: 'ZAF' }), false, 'iki kod farkliysa ad yetmez');
});

test('2a-4: pencerenin ulke secicisi oteki dildeki adla da baglar (Dis iliskiler satiri)', async () => {
  act('gov:update', { id: 'BWA', patch: { relations: [{ name: 'X', score: 5 }] } });
  sync();
  GD.openGovDialog('BWA', { tab: 'relations' });
  typeIn('gov.relations.0.name', 'Namibia');
  await wait(700);
  assert.deepEqual(gov().relations, [{ name: 'Namibia', code: 'NAM', score: 5 }]);
  // gercek secici (countries.js) alt adlari getCountryNames'ten verir
  const src = fs.readFileSync(new URL('../../public/js/gov-names.js', import.meta.url), 'utf8');
  assert.match(src, /C\.getCountryNames\(code\)/);
});

// ---------------------------------------------------------------- 2a bulgu 5: bas sifirli ondalik

test('2a-5: "0.125" binlik degil ondaliktir (arayuz ve ice aktarma)', () => {
  for (const [s, n] of [['0.125', 0.125], ['-0.500', -0.5], ['1.200', 1200], ['12,5', 12.5], ['1.200.000', 1200000], ['1.234,5', 1234.5], ['0.125.000', null], ['0,125.5', null]]) {
    assert.equal(M.parseNumber(s, '.'), n, `TR ${s}`);
  }
  assert.equal(M.parseNumber('0,125', ','), 0.125, 'EN kurali');
  assert.equal(M.parseNumber('1,200', ','), 1200);
  assert.equal(IMP.parseNumber('0.125', { preferThousands: true }).n, 0.125);
  assert.equal(IMP.parseNumber('300.000', { preferThousands: true }).n, 300000);
  assert.equal(IMP.parseNumber('0 125'), null, 'bosluklu gruplama da bas sifirla olmaz');
});

// ---------------------------------------------------------------- 2a bulgu 7: EN tekil/cogul

test('2a-7: EN metinlerde tek gun, tek alan, tek satir tekildir', () => {
  i18n.setLang('en', { reload: false });
  try {
    assert.match(GD.settleToast({ settled: [{ amount: 5, days: 1 }] }), /\(1 day\)/);
    assert.match(GD.settleToast({ settled: [{ amount: 5, days: 3 }] }), /\(3 days\)/);
    assert.equal(GI.countsText({ fields: 1, extra: 1, relations: 1, regions: 1, cabinet: 1, parties: 1, security: 1, events: 1 }),
      '1 field, 1 committee row, 1 foreign relation, 1 region, 1 cabinet member, 1 political party, 1 security institution, 1 event');
    assert.equal(GI.countsText({ fields: 2, events: 3 }), '2 fields, 3 events');
  } finally {
    i18n.setLang('tr', { reload: false });
  }
  const src = fs.readFileSync(new URL('../../public/js/io/gov-import-ui.js', import.meta.url), 'utf8');
  for (const s of ['1 of the {n} rows in the file is added', 'the 1 row in the file is written', '1 row cannot be added']) assert.ok(src.includes(s), s);
});

// ---------------------------------------------------------------- 2b K2: ice aktarma okuyucusu dogrusal

// Eski kodda her biri dakikalar ya da saatler suruyordu (inceleme 2b olcumleri); dogrusal kodda milisaniye. Sinir comert: paralel
// takim yukunde de karesel/dogrusal farki on kattan buyuktur.
const LIMIT_MS = 3000;
const timed = (fn) => { const t0 = performance.now(); const r = fn(); return [r, performance.now() - t0]; };

test('2b-K2a: tek uzak hucre (XFD1048576) butun dikdortgeni taratmaz', () => {
  const cells = new Map([['A1', 'Prime Minister'], ['B1', 'X'], ['XFD1048576', 1]]);
  for (const name of ['Ministries', 'Sayfa1', 'Parties', 'Military']) {
    const [res, ms] = timed(() => IMP.importWorkbook({ names: [name], sheets: [{ name, cells }] }));
    assert.ok(ms < LIMIT_MS, `${name}: ${Math.round(ms)} ms`);
    if (name === 'Ministries') assert.equal(res.counts.cabinet, 2);
  }
  const paste = `Party Name${'\t'.repeat(3000)}x${'\n'.repeat(3000)}y`;
  const [, ms] = timed(() => IMP.parsePasted(paste, { kind: 'auto' }));
  assert.ok(ms < LIMIT_MS, `yapistirma ${Math.round(ms)} ms`);
});

test('2b-K2a: seyrek izgara eski davranisi korur (bos satir iliski blogunu basliksiz listeye cevirir, sutun cifti)', () => {
  const res = IMP.parsePasted('GDP\t100\nFOREIGN RELATIONS\nNamibia\t8\n\nZambia\t4\n', { kind: 'politics' });
  assert.deepEqual(res.patch.relations.map((r) => r.name), ['Namibia', 'Zambia']);
  assert.equal(res.patch.econ.gdp, 100);
});

test('2b-K2b/c/d/e: kapanmayan etiket, esittirsiz uzun nitelik, uzun bosluklu etiket, toplam hucre tavani', () => {
  const n = 200000;
  let [cells, ms] = timed(() => X.parseSheet(`<sheetData><row r="1">${'<c>'.repeat(n)}</row></sheetData>`));
  assert.ok(ms < LIMIT_MS, `<c> x ${n}: ${Math.round(ms)} ms`);
  assert.equal(cells.size, 0);
  [, ms] = timed(() => X.parseSharedStrings('<si>'.repeat(n)));
  assert.ok(ms < LIMIT_MS, `<si> x ${n}: ${Math.round(ms)} ms`);
  [, ms] = timed(() => X.parseSheet(`<sheetData><row><c ${'A'.repeat(n)}/></row></sheetData>`));
  assert.ok(ms < LIMIT_MS, `nitelik ${Math.round(ms)} ms`);
  [, ms] = timed(() => X.parseSheet(`<sheetData><row><c r="A1"><v>${'<v>'.repeat(n)}</c></row></sheetData>`));
  assert.ok(ms < LIMIT_MS, `<v> x ${n}: ${Math.round(ms)} ms`);
  const label = `x${' '.repeat(n)}y`;
  let res;
  [res, ms] = timed(() => IMP.parsePasted(`${label}\t5`, { kind: 'politics' }));
  assert.ok(ms < LIMIT_MS, `etiket ${Math.round(ms)} ms`);
  for (const w of res.warnings) assert.ok(!w.detail || w.detail.length <= 163, 'uyari ayrintisi kirpilir');
  // nitelik ve oge okuma eski sonuclari verir
  const sheet = X.parseSheet('<sheetData><row r="2" spans="1:2"><c r="A2" t="inlineStr"><is><t>a</t><rPh><t>yok</t></rPh><t xml:space="preserve"> b</t></is></c><c r = \'B2\' t="s"><v>0</v></c><c r="C2"><v>3.5</v></c></row></sheetData>', ['paylasilan']);
  assert.deepEqual([...sheet], [['A2', 'a b'], ['B2', 'paylasilan'], ['C2', 3.5]]);
  assert.deepEqual(X.parseSharedStrings('<sst><si><t>a</t></si><si/><si><r><t>b</t></r><r><t>c</t></r></si></sst>'), ['a', '', 'bc']);
  // butun kitabin hucre tavani: sayfalar arasinda paylasilir
  const budget = { left: 3 };
  X.parseSheet('<sheetData><row><c><v>1</v></c><c><v>2</v></c></row></sheetData>', [], { budget });
  assert.throws(() => X.parseSheet('<sheetData><row><c><v>1</v></c><c><v>2</v></c></row></sheetData>', [], { budget }), (e) => e.code === 'tooLarge');
  assert.ok(X.XLSX_LIMITS.totalCells > 0 && X.XLSX_LIMITS.totalCells < X.XLSX_LIMITS.cells);
});
