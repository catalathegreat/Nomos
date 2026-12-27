// Nomos: kurgusal Model BM kriz haritasi. SPEC-v39 Asama 4, ekran: borc pencerelerinde kesin tutar ve faiz (kalem), "Tüm veriler"
// sekmelerinde acik yazi kutusu yok (okunur deger + birim + [-][+] + kalem), kaldirac onizlemesinde en etkili uc sonuc ve ay basi
// sonuclari, Ingilizce eylem adlari, Neden? sayfasinda katlanan kucuk etkiler ve adlarla gezinme. GERCEK sunucu kurallariyla
// (server/ops.js applyOp); sahte olan yalniz soket ve sayfadir. Bag motorunun bag adi, sayisi ve katsayisi burada yazili degildir:
// beklenen deger econView'dan okunur. Butun tutarlar komitenin kurgusudur. Zararsiz egitim yazilimi testi.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const M = await import('../../public/js/gov-model.js');
const W = await import('../../public/js/gov-why.js');
const LN = await import('../../public/js/gov-loans.js');
const { econView, LINKS, RULES, whySum } = await import('../../shared/econ-link.js');
const { GOV_FIELDS } = await import('../../shared/gov.js');
const { unitMeta } = await import('../../shared/gov-units.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

GD.setGovNames({ nameOf: (c) => ({ TUR: 'Türkiye', BWA: 'Botsvana' }[c] || c), choices: () => [] });
GD.setFxOpener(() => {});
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let viewer = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => {
  const st = buildFullState(S);
  const me = viewer ? S.profiles.find((p) => p.id === viewer) : masa;
  store.setState({ ...filterStateFor(st, me), ...(viewer ? {} : { profiles: st.profiles }) });
};
const box = () => modalBox();
const inDialog = (f) => field(box(), f);
const ROOT = () => (modalRoot.children[0] ? modalRoot.children[0].querySelector('.gov-modal') : null);
const inGov = (f) => field(ROOT(), f);
const click = (n, props = {}) => { assert.ok(n, 'dugum yok'); fire(n, 'click', props); };
const type = (n, text) => { assert.ok(n, 'kutu yok'); n.value = text; fire(n, 'input'); return n; };
const key = (n, k) => fire(n, 'keydown', { key: k });
const leave = (n) => { const ed = n.closest('.gov-exact'); n.blur(); fire(ed, 'focusout', { relatedTarget: null }); }; // sahte DOM olay kabarcigi bilmez
const sp = (v) => String(v).replace(/[\u00a0\u202f]/g, ' ');
const sent = (p = '') => net.sent.filter((x) => x.kind.startsWith(p));
const gov = (id = 'TUR') => (S.govs || {})[id] || null;
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const viewNow = (card = gov()) => econView(card, { fx: S.settings.fx, gameDate: S.settings.gameDate, state: S });

// Butun alanlari dolu, bagli ekonomisi acik kart (kurulumun ayni yamasi): TRY 40
function fullCard({ model = true, kind = 'middle', size = 'm' } = {}) {
  act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  act('fx:update', { rates: { TRY: 40 } });
  const patch = M.setupPatch({ kind, size, currency: 'TRY', perUsd: 40 });
  if (!model) delete patch.model;
  act('gov:update', { id: 'TUR', patch });
  sync();
}

beforeEach(async () => {
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  await GD.govDialogReady();
  viewer = null;
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  store.reset();
  sync();
  store.setConnected(true);
  net.sent.length = 0;
  net.answer = (kind, data) => {
    try { const r = applyOp(S, masa, { kind, ...data }, { passHash: HASH }); sync(); return r.data || {}; } catch (e) { return { error: e.message, errorEn: e.messageEn || e.message }; }
  };
});

// ---------------------------------------------------------------- 1. borc pencereleri

test('1. "Yeni borç al": kalemle tam 100.000 USD ve %6; kutu yalniz kalemle acilir, simge disarida, [tam | Bin | Mn | Mr]', async () => {
  fullCard();
  GD.openGovDialog('TUR');
  click(inDialog('gov.loans.take'));
  await wait(10);
  assert.equal(box().querySelectorAll('input').length, 0, 'acilista yazi kutusu yok');
  click(inDialog('gov.loan.amount.edit'));
  const amt = inDialog('gov.loan.amount.exact');
  assert.equal(amt.getAttribute('inputmode'), 'decimal');
  assert.equal(document.activeElement, amt);
  const ed = amt.closest('.gov-exact');
  assert.equal(ed.querySelector('.gov-unit').textContent, '$');
  assert.equal(amt.value.includes('$'), false, 'simge kutuda degil');
  assert.deepEqual(ed.querySelectorAll('.gov-scale').map((n) => n.textContent), ['tam', 'Bin', 'Mn', 'Mr']);
  type(amt, '100.000');
  assert.equal(sp(ed.querySelector('.gov-echo').textContent), '= $100.000'); // SPEC-v39 Asama 4 incelemesi: bir milyonun alti tam yazilir ("B" Bin mi milyar mi belli degildi)
  key(amt, 'Enter');
  assert.equal(inDialog('gov.loan.amount.exact'), null, 'Enter yazar ve kutu kapanir');
  assert.equal(sp(inDialog('gov.loan.amount').textContent), '$100.000');
  click(inDialog('gov.loan.rate.edit'));
  const rate = inDialog('gov.loan.rate.exact');
  assert.equal(rate.closest('.gov-exact').querySelector('.gov-unit').textContent, '%/yıl');
  assert.equal(rate.closest('.gov-exact').querySelector('.gov-scale'), null, 'faizde olcek yok');
  type(rate, '6');
  leave(rate); // disari tiklama da yazar
  await wait(120);
  assert.equal(inDialog('gov.loan.rate.exact'), null);
  assert.match(sp(box().querySelector('.gov-loan-preview').textContent), /Kasaya ₺4 Mn girer \(1 USD = 40 TRY\); aylık faiz ≈ ₺20\.000/);
  net.sent.length = 0;
  click(inDialog('gov.loan.ok'));
  await wait(30);
  const [o] = sent('gov:loan');
  assert.equal(o.loan.amount, 100000);
  assert.equal(o.loan.rate, 6);
  assert.equal(gov().loans[0].amount, 100000);
});

test('1. kutuya yazarken "Kasaya ... girer" satiri yazilan tutar ve faizle hemen yenilenir; Esc eskisine doner', async () => {
  fullCard();
  GD.openGovDialog('TUR');
  click(inDialog('gov.loans.take'));
  await wait(10);
  const line = () => sp(box().querySelector('.gov-loan-preview p').textContent);
  const first = line();
  click(inDialog('gov.loan.amount.edit'));
  type(inDialog('gov.loan.amount.exact'), '100.000');
  assert.match(line(), /Kasaya ₺4 Mn girer/, 'Enter beklemez');
  type(inDialog('gov.loan.amount.exact'), 'abc');
  assert.match(line(), /Kasaya ₺4 Mn girer/, 'gecersiz yazi satiri bozmaz');
  key(inDialog('gov.loan.amount.exact'), 'Escape');
  assert.equal(line(), first, 'Esc vazgecer');
  click(inDialog('gov.loan.amount.edit'));
  type(inDialog('gov.loan.amount.exact'), '100.000');
  key(inDialog('gov.loan.amount.exact'), 'Enter');
  click(inDialog('gov.loan.rate.edit'));
  type(inDialog('gov.loan.rate.exact'), '6');
  assert.match(line(), /aylık faiz ≈ ₺20\.000/);
});

test('1. "Var olan borcu kaydet": "1,5" + Mr = 1,5 milyar; Esc vazgecer; gecersiz yazi ve %120 islemi gondermez; acik kutu "Kaydet" ile yazilir', async () => {
  fullCard();
  GD.openGovDialog('TUR');
  click(inDialog('gov.loans.record'));
  await wait(10);
  const before = inDialog('gov.loan.amount').textContent;
  click(inDialog('gov.loan.amount.edit'));
  type(inDialog('gov.loan.amount.exact'), '7');
  key(inDialog('gov.loan.amount.exact'), 'Escape');
  assert.equal(inDialog('gov.loan.amount').textContent, before, 'Esc degistirmez');
  click(inDialog('gov.loan.amount.edit'));
  type(inDialog('gov.loan.amount.exact'), '1,5');
  click(inDialog('gov.loan.amount.scale.B'));
  assert.equal(inDialog('gov.loan.amount.exact').value, '1,5');
  assert.equal(sp(box().querySelector('.gov-echo').textContent), '= $1,5 Mr');
  key(inDialog('gov.loan.amount.exact'), 'Enter');
  click(inDialog('gov.loan.rate.edit'));
  type(inDialog('gov.loan.rate.exact'), '120');
  assert.equal(inDialog('gov.loan.rate.exact').getAttribute('aria-invalid'), 'true');
  net.sent.length = 0;
  click(inDialog('gov.loan.ok'));
  await wait(20);
  assert.equal(net.sent.length, 0, 'gecersiz faizle gonderilmez');
  type(inDialog('gov.loan.rate.exact'), 'çok');
  assert.match(box().querySelector('.gov-err').textContent, /^Yalnız sayı yazın/);
  type(inDialog('gov.loan.rate.exact'), '7,25');
  click(inDialog('gov.loan.ok')); // kutu acikken: once yazilir
  await wait(30);
  assert.deepEqual([gov().loans[0].amount, gov().loans[0].rate], [1.5e9, 7.25]);
});

test('1. "Öde": kalemle kesin tutar; kalan borctan fazlasi yazilmaz; kalanin tamami yazilirsa kalem kapanir', async () => {
  fullCard();
  act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 100000, rate: 6 } });
  sync();
  GD.openGovDialog('TUR');
  const k = gov().loans[0].k;
  click(inGov(`gov.loans.${k}.repay`));
  await wait(10);
  click(inDialog('gov.repay.edit'));
  type(inDialog('gov.repay.exact'), '250.000');
  assert.match(box().querySelector('.gov-err').textContent, /En çok kalan borç: 100\.000/);
  type(inDialog('gov.repay.exact'), '12.500');
  key(inDialog('gov.repay.exact'), 'Enter');
  assert.equal(inDialog('gov.repay.all').getAttribute('aria-pressed'), 'false');
  net.sent.length = 0;
  click(inDialog('gov.repay.ok'));
  await wait(30);
  assert.deepEqual(sent('gov:loan'), [{ kind: 'gov:loan', id: 'TUR', action: 'repay', k, amount: 12500 }]);
  assert.equal(gov().loans[0].amount, 87500);
});

test('1. hazir tutarlar kucuk ekonomide de anlamli: kusur yok, sifir ya da ayni cip yok; GSYIH yoksa aylik gelire, o da yoksa dolara gore', () => {
  const fx = { rates: { TRY: { perUsd: 40 }, JPY: { perUsd: 150 }, KWD: { perUsd: 0.3 } } };
  for (const gdp of [3, 50, 900, 12345, 2.5e6, 7e9, 1.2e12]) {
    for (const cur of ['USD', 'TRY', 'JPY', 'KWD']) {
      const { values } = LN.amountChips(gdp, 'TRY', cur, fx);
      assert.ok(values.length >= 1, `${gdp} ${cur}`);
      assert.equal(new Set(values).size, values.length, 'ayni cip yok');
      for (const v of values) {
        assert.ok(v > 0);
        const minor = { USD: 2, TRY: 2, JPY: 0, KWD: 3 }[cur];
        assert.ok(Math.abs(v * 10 ** minor - Math.round(v * 10 ** minor)) < 1e-6, `${gdp} ${cur}: ${v} paranin ondaliginda`);
        assert.ok(v < 100 || Number.isInteger(v), `${v} tam`);
      }
    }
  }
  assert.deepEqual(LN.amountChips(undefined, 'TRY', 'USD', fx, { baseIncome: 4e6 }), { values: [1e5, 3e5, 6e5], rel: false, by: 'income' });
  assert.deepEqual(LN.amountChips(undefined, 'TRY', 'JPY', fx), { values: [1.5e7, 1.5e8, 1.5e9], rel: false, by: '' }, 'dolar karsiligi');
});

// ---------------------------------------------------------------- 2. "Tüm veriler" form gibi durmaz

test('2. "Tüm veriler": hicbir sayi kutu olarak acilmaz; her alan okunur deger + birim + [-][+] + kalem; ayni anda tek kutu', async () => {
  fullCard();
  GD.openGovDialog('TUR', { tab: 'econ' });
  const seen = [];
  const check = (sec) => {
    for (const f of GOV_FIELDS[sec]) {
      const m = unitMeta(sec, f.key);
      if (!['money', 'percent', 'count', 'number'].includes(f.type) || m.input === 'split') continue;
      const row = box().querySelector(`[data-row="${sec}.${f.key}"]`);
      assert.ok(row, `${sec}.${f.key}`);
      if (row.querySelector('.gov-derived')) continue; // hesaplanan alan: girissiz
      const v = row.querySelector('.gov-sv');
      assert.equal(v.getAttribute('role'), 'spinbutton');
      assert.ok(v.querySelector('.gov-sv-num').textContent, 'okunur deger');
      for (const b of ['step', 'edit']) assert.ok(inDialog(b === 'step' ? `gov.step.${sec}.${f.key}.up` : `gov.edit.${sec}.${f.key}`), `${sec}.${f.key} ${b}`);
      seen.push(f.key);
    }
  };
  const noBox = () => assert.equal(box().querySelectorAll('.gov-exact').length, 0, 'acik kutu yok');
  noBox();
  check('econ');
  assert.equal(sp(inDialog('gov.val.econ.inflation').textContent), '%8/yıl');
  assert.ok(box().querySelectorAll('.gov-part').filter((n) => /^group\./.test(n.dataset.part)).length >= 5, 'konu karolari');
  for (const p of ['baseIncome', 'baseExpense']) assert.equal(inDialog(`gov.${p}`), null, `${p}: kutu kapali`);
  click(inDialog('gov.edit.econ.inflation'));
  assert.equal(document.activeElement, inDialog('gov.econ.inflation'));
  click(inDialog('gov.edit.baseIncome'));
  assert.equal(box().querySelectorAll('.gov-exact').length, 1, 'tek kutu');
  GD.selectTab('welfare');
  check('welfare');
  check('health');
  assert.ok(seen.length > 20);
});

test('2. kutu: Enter ve disari tiklama yazar, Esc ve dokunulmamis kutu yazmaz; yazarken hicbir sey gitmez; gecersiz yazi kutuyu acik tutar', async () => {
  fullCard({ model: false });
  GD.openGovDialog('TUR', { tab: 'econ' });
  const open = () => { click(inDialog('gov.edit.econ.inflation')); return inDialog('gov.econ.inflation'); };
  let b = type(open(), '11');
  await wait(700);
  assert.equal(net.sent.length, 0, 'yazarken gitmez');
  assert.equal(key(b, 'Escape').prevented, true, 'Esc pencereyi kapatmaz');
  assert.equal(inDialog('gov.econ.inflation'), null);
  await wait(700);
  assert.equal(net.sent.length, 0);
  leave(open());
  await wait(800);
  assert.equal(net.sent.length, 0, 'dokunulmamis kutu yazmaz');
  b = type(open(), '12,5');
  key(b, 'Enter');
  await wait(20);
  assert.equal(gov().econ.inflation, 12.5);
  assert.equal(document.activeElement, inDialog('gov.edit.econ.inflation'), 'odak kaleme doner');
  b = type(open(), '%9');
  leave(b);
  await wait(800);
  assert.equal(gov().econ.inflation, 9, 'disari tiklama');
  assert.equal(inDialog('gov.econ.inflation'), null, 'kutu kapandi');
  b = type(open(), 'yüksek');
  leave(b);
  await wait(800);
  assert.equal(inDialog('gov.econ.inflation'), b, 'gecersiz: kutu acik');
  assert.equal(b.getAttribute('aria-invalid'), 'true');
  assert.equal(gov().econ.inflation, 9);
  // bos kutu degeri siler; olcek secili iken tam yazilan buyuk sayi tam sayidir
  type(b, '');
  key(b, 'Enter');
  await wait(20);
  assert.equal(gov().econ.inflation, undefined);
  click(inDialog('gov.edit.econ.gdp'));
  const g = inDialog('gov.econ.gdp');
  assert.equal(inDialog('gov.scale.econ.gdp.T').getAttribute('aria-pressed'), 'true', 'buyukluge gore olcek');
  type(g, '1.200.000.000');
  assert.equal(inDialog('gov.scale.econ.gdp.full').getAttribute('aria-pressed'), 'true');
  key(g, 'Enter');
  await wait(20);
  assert.equal(gov().econ.gdp, 1.2e9);
});

test('2. bagli alanda gorulen deger Durum ile ayni; kalemle yazilan deger gorulen deger olur (toplamsal ve carpanli pay); bagli alanda "?"', async () => {
  fullCard();
  act('gov:update', { id: 'TUR', patch: { econ: { ...gov().econ, interestRate: gov().econ.interestRate + 6, tariff: gov().econ.tariff + 10 } } });
  act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  sync();
  GD.openGovDialog('TUR', { tab: 'econ' });
  for (const [k, want] of [['inflation', '30'], ['imports', '']]) {
    const v0 = viewNow().card.econ[k];
    assert.notEqual(v0, gov().econ[k], `${k}: pay var`);
    assert.equal(inDialog(`gov.val.econ.${k}`).querySelector('.gov-sv-num').textContent, M.valueText(GOV_FIELDS.econ.find((f) => f.key === k), v0, '₺'));
    assert.match(box().querySelector(`[data-row="econ.${k}"] .gov-base-note`).textContent, /^taban /);
    click(inDialog(`gov.edit.econ.${k}`));
    const b = inDialog(`gov.econ.${k}`);
    const target = want ? Number(want) : Math.round(v0 * 1.1);
    type(b, want || M.groupedText(target));
    assert.match(b.closest('.gov-exact').querySelector('.gov-echo').textContent, /^taban .* olarak yazılır$/);
    key(b, 'Enter');
    await wait(20);
    const v1 = viewNow().card.econ[k];
    assert.ok(Math.abs(v1 - target) <= Math.max(1e-5, Math.abs(target) * 1e-9), `${k}: ${v1} ~ ${target}`);
  }
  // motorun tablosunda gecen her kart alaninda "?"
  const linked = new Set(LINKS.flatMap((l) => [...l.from, ...l.to]).filter((k) => /^econ\./.test(k)));
  for (const k of linked) {
    const [, f] = k.split('.');
    if (gov().econ[f] === undefined) continue;
    assert.ok(inDialog(`gov.why.${k}`), `${k}: ?`);
  }
});

// ---------------------------------------------------------------- 3. kaldirac onizlemesi

test('3. onizleme: en etkili uc sonuc once, "ve n değer daha" hepsini Neden? sayfasinda acar; ay basi sonuclari ayrica yazar', async () => {
  fullCard();
  GD.openGovDialog('TUR');
  const raw = gov();
  const before = viewNow();
  for (const k of ['interestRate', 'tariff', 'minWage', 'avgWage']) {
    const n = M.stepValue(GOV_FIELDS.econ.find((f) => f.key === k).type, raw.econ[k], 1, M.stepRange('econ', k, raw));
    const fxd = M.viewEffects(before, viewNow({ ...raw, econ: { ...raw.econ, [k]: n } }), '₺', { self: `econ.${k}` });
    const prev = sp(box().querySelector(`[data-lever="${k}"] .gov-lever-prev`).textContent);
    for (const r of fxd.rows.slice(0, 3)) assert.ok(prev.includes(sp(`${r.name} ${r.text}`)), `${k}: ${prev}`);
    for (let i = 1; i < fxd.rows.length; i++) assert.ok(fxd.rows[i - 1].score >= fxd.rows[i].score, 'sirali');
    const more = inDialog(`gov.lever.${k}.more`);
    assert.equal(!!more, fxd.rows.length > 3);
    if (fxd.rows.length > 3) assert.equal(more.textContent, `ve ${fxd.rows.length - 3} değer daha`);
    for (const r of fxd.month) assert.ok(prev.includes(`ay başında: `) && prev.includes(r.name), prev);
    if (/değişmez/.test(prev)) assert.ok(!fxd.rows.length && !fxd.month.length && !fxd.other, `${k}: "değişmez" yalniz gercekten oyleyse`);
  }
  const btn = inDialog('gov.lever.fx.more');
  assert.ok(btn, 'kur sokunun uc sonuctan fazlasi var');
  click(btn);
  await wait(10);
  const page = box().querySelector('.modal.gov-why-modal');
  assert.ok(page);
  const eff = page.querySelector('[data-part="effects"]');
  assert.match(eff.querySelector('h5').textContent, /^TRY -%10$/);
  const n3 = Number(/ve (\d+)/.exec(btn.textContent)[1]);
  assert.ok(eff.querySelectorAll('.gov-why-line').length >= n3 + 3, 'butun sonuclar');
});

test('3. saf: siralama etkiye gore, ay basi hedefi yonuyle; tekrar eden deger yazilmaz ama "değişmez" denmez', () => {
  const v = (o) => ({ card: { econ: { inflation: 10, imports: 1000, unemployed: 10, laborForce: 100, ...(o.econ || {}) } }, calc: { unemploymentRate: 10, ...(o.calc || {}) }, eq: o.eq || { 'welfare.stability': 0 }, why: {}, money: { monthly: 100, parts: { inc: 1000, exp: 900 }, ...(o.money || {}) } });
  const a = v({});
  const b = v({ econ: { inflation: 10.2, imports: 900, unemployed: 12 }, calc: { unemploymentRate: 12 }, eq: { 'welfare.stability': -1 }, money: { monthly: 150 } });
  const fx = M.viewEffects(a, b, '₺');
  assert.deepEqual(fx.rows.map((r) => r.key), ['econ.imports', 'money.monthly', 'calc.unemploymentRate', 'econ.inflation']);
  assert.deepEqual(fx.month.map((r) => [r.key, r.text]), [['welfare.stability', 'iner']]);
  assert.equal(M.previewText(a, b, '₺'), 'ithalat -₺100, aylık net +₺50, işsizlik +2 puan ve 1 değer daha; ay başında: istikrar iner');
  assert.equal(M.previewText(a, a, '₺'), '');
  assert.equal(M.previewText(a, v({ econ: { unemployed: 11 } }), '₺'), 'yalnız çok küçük bir değişiklik');
});

// ---------------------------------------------------------------- 4. Ingilizce adlar

test('4. ayni eylemin Ingilizce adi her yerde ayni: "Currency shock" ve "New balance" (ekran, sunucu, kilavuz, BENİ OKU)', () => {
  const beniPath = new URL('../BENİ OKU.txt', import.meta.url);
  const hasBeni = fs.existsSync(beniPath);
  const files = ['public/js/fx-panel.js', 'public/js/gov-dialog.js', 'public/js/gov-why.js', 'public/js/eco-notify.js', 'public/js/world-panel.js', 'server/ops-fx.js', 'server/ops-gov.js', 'docs/tr/KILAVUZ.md', 'docs/en/MANUAL.md', ...(hasBeni ? ['BENİ OKU.txt'] : [])];
  for (const f of files) {
    const src = read(f);
    assert.equal(/\b(rate|fx) shock/i.exec(src), null, `${f}: "rate shock"`);
    assert.equal(/new (normal|equilibrium)/i.exec(src), null, `${f}: "New normal"`);
  }
  const checks = [['public/js/fx-panel.js', "t('Kur şoku', 'Currency shock')"], ['public/js/fx-panel.js', "t('Yeni denge', 'New balance')"], ['docs/en/MANUAL.md', '**Currency shock**'], ...(hasBeni ? [['BENİ OKU.txt', '"Currency shock"']] : [])];
  for (const [f, w] of checks) {
    assert.ok(read(f).includes(w), `${f}: ${w}`);
  }
  if (hasBeni) assert.equal(/[^\r]\n/.test(read('BENİ OKU.txt')), false, 'BENİ OKU.txt CRLF');
});

// ---------------------------------------------------------------- 5. Neden? sayfasi

test('5. cok bagli deger: en etkili satirlar acikta, kucukler "Öteki etkiler" altinda; acik satirlar + katli toplam = ekrandaki deger', async () => {
  const ids = LINKS.map((l) => l.id).slice(0, 10);
  const vs = [0.1, -4, 0.2, 3, -0.3, 2, 0.05, -1, 0.4, 1.5];
  const links = ids.map((id, i) => ({ id, v: vs[i], d: 1 }));
  const row = { base: 20, fac: 1, links, value: 20 + 1 + vs.reduce((a, b) => a + b, 0) };
  const w = W.whyLines('econ.inflation', row);
  assert.ok(Math.abs(whySum(row) - row.value) < 1e-9);
  const eff = w.lines.slice(1);
  for (let i = 1; i < eff.length; i++) assert.ok(Math.abs(eff[i - 1].v) >= Math.abs(eff[i].v), 'en etkilisi once');
  const f = W.foldWhy(w);
  assert.equal(f.open.length, 1 + W.WHY_OPEN_MAX);
  assert.equal(f.folded.length, 11 - W.WHY_OPEN_MAX);
  assert.ok(Math.abs(f.open.reduce((n, l) => n + l.v, 0) + f.sum - row.value) < 1e-9, 'toplam ekrandaki deger');
  W.openWhy({ key: 'econ.inflation', pageOf: () => ({ name: 'Enflasyon', row, currency: '' }) });
  await wait(5);
  const rest = box().querySelector('[data-line="rest"]');
  assert.ok(rest.querySelector('details') && !rest.querySelector('details').open, 'katli');
  assert.match(rest.textContent, /^Öteki etkiler \(6\)/);
  assert.equal(rest.querySelectorAll('.gov-why-line').length, 6);
  // az satirda katlama yok
  assert.equal(W.foldWhy(W.whyLines('econ.inflation', { base: 1, fac: 0, links: links.slice(0, 4), value: 1 })).folded.length, 0);
});

test('5. "Neyden etkilenir / Neyi etkiler" adlari o degerin Neden? sayfasina gecer; geri doner; motorun tablosundan okunur', async () => {
  fullCard();
  act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  sync();
  GD.openGovDialog('TUR');
  click(inDialog('gov.why.econ.inflation'));
  await wait(10);
  const title = () => box().querySelector('.modal.gov-why-modal .modal-head h3').textContent;
  assert.equal(title(), 'Neden? Enflasyon');
  const from = LINKS.filter((l) => l.to.includes('econ.inflation')).flatMap((l) => l.from).find((k) => /^econ\./.test(k));
  click(inDialog(`gov.why.go.${from}`));
  assert.equal(title(), `Neden? ${M.nodeName(from)}`);
  assert.ok(box().querySelectorAll('.gov-why-link').length > 0, 'oradan da gezilir');
  click(inDialog('gov.why.back'));
  assert.equal(title(), 'Neden? Enflasyon');
  // alan olmayan dugumler: kur
  click(inDialog('gov.why.go.fx'));
  assert.equal(title(), 'Neden? Kur');
  assert.match(box().querySelector('.gov-why-head').textContent, /1 \$ = 50 ₺/);
  // her kural hedefi, suruculerini tiklanabilir adla yazar
  for (const r of RULES) {
    const a = W.affectsOf(r.target);
    assert.ok(a.from.length, r.target);
    for (const x of a.from) assert.ok(x.name && x.key && x.name !== x.key, `${r.target}: ${x.name}`);
    for (const u of r.uses) if (u.includes('.')) assert.ok(a.from.some((x) => x.key === u), `${r.target} <- ${u}`);
  }
});

test('5. delegasyon ayni sayfalarda gezer, ama yazim dugmesi yok; oteki izleyicide "?" yok', async () => {
  fullCard();
  const A = act('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'ukuzey', password: 'Cok-Gizli-9173' }, faction: {} });
  act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [A.profile.id], groups: [] } } });
  act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  viewer = A.profile.id;
  sync();
  GD.openGovDialog('TUR');
  await wait(5);
  assert.equal(box().querySelectorAll('.gov-step, .gov-levers, input').length, 0);
  click(inDialog('gov.why.econ.inflation'));
  await wait(10);
  click(inDialog('gov.why.go.econ.interestRate'));
  assert.equal(box().querySelector('.modal.gov-why-modal .gov-why-actions'), null);
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  viewer = null;
  act('gov:update', { id: 'TUR', patch: { delegation: null } });
  viewer = A.profile.id;
  sync();
  GD.openGovDialog('TUR');
  await wait(5);
  assert.equal(box().querySelector('.gov-why-btn'), null);
});

test('kaynak: degisen dosyalarda em dash yok, LF, her t( iki dilli, yasak sozcuk yok, yalniz tema renkleri; telefonda tek sutun', () => {
  for (const f of ['public/js/gov-stepper.js', 'public/js/gov-loans.js', 'public/js/gov-why.js', 'public/js/gov-dialog.js', 'public/js/gov-model.js', 'public/js/fx-panel.js', 'public/css/gov.css']) {
    const src = read(f);
    assert.equal(src.includes('\u2014'), false, `${f}: em dash`);
    assert.equal(src.includes('\r'), false, `${f}: LF`);
    if (!f.endsWith('.js')) continue;
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) assert.equal(m[2], ',', `${f}: tek dilli t('${m[1]}')`);
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'/g)) {
      assert.doesNotMatch(m[2], /\\'|\b[Rr]ounds?\b|faction/i, `${f}: ${m[2]}`);
      assert.doesNotMatch(m[1], /(^|[^\p{L}])[Tt]ur(lar)?(ı|u|da|dan|a)?(?![\p{L}])/u, `${f}: ${m[1]}`);
    }
  }
  const css = read('public/css/gov.css');
  const phone = [...css.matchAll(/@media \(max-width: 720px\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join('\n');
  assert.ok(/\.gov-cards[^{]*\{ grid-template-columns: minmax\(0, 1fr\); \}/.test(phone), 'alan kartlari telefonda tek sutun');
  assert.ok(/\.gov-why-link[^{]*\{[^}]*min-height: 44px/.test(phone), 'adlar 44 px');
});

test('5. kasanin "Neden?" sayfasi aylik kalemleri ve toplami gosterir; GSYIH ve nufus neyle yurudugunu soyler', async () => {
  fullCard();
  GD.openGovDialog('TUR');
  click(inDialog('gov.why.econ.budget'));
  await wait(10);
  const page = () => box().querySelector('.modal.gov-why-modal');
  const net = page().querySelector('[data-part="net"]');
  assert.ok(net, 'kalemler');
  const rows = net.querySelectorAll('.gov-why-line').map((n) => sp(n.textContent));
  assert.ok(rows.some((r) => r.startsWith('Gelir')) && rows.some((r) => r.startsWith('Gider')), rows.join(' | '));
  assert.match(rows.at(-1), /^Aylık net/);
  assert.match(page().textContent, /oyun tarihi ilerledikçe kendiliğinden değişir/);
  click(inDialog('gov.why.go.money.monthly'));
  assert.match(page().querySelector('.modal-head h3').textContent, /Aylık net/);
  assert.ok(page().querySelector('[data-part="net"]'));
  // SPEC-v40 E-02: ani nufus degisimi (B44) GSYIH'yi de oynatir
  // SPEC-v46 Y8, O16: yikim, barinan multeci ve tesisler de
  const from = W.affectsOf('econ.gdp').from.map((x) => x.key);
  assert.deepEqual([from[0], ...from.slice(-4)], ['econ.population', 'model.guests', 'facilities', 'econ.gdpGrowth', 'econ.inflation']);
  assert.equal(from.filter((k) => k.startsWith('welfare.')).length, 10);
  assert.ok(W.affectsOf('econ.popGrowth').to.some((x) => x.key === 'econ.population'));
});
