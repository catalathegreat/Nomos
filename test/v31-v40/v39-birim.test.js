// Nomos: kurgusal Model BM kriz haritasi. SPEC-v39 3 (birimli giris), 7.2 (Eksik cipi), 7.3 (Tüm veriler), 7.9 (telefon), 15
// (test listesi): alan birim tablosu (shared/gov-units.js), stepRange / stepValue ve yuzde / puan yazimi (gov-model.js), birimli
// adimlayici, hazir ve olcek cipleri, metin deger rozeti, eski metin notu, bolme cubugu ve liste dereceleri (gov-stepper.js,
// gov-dialog.js). GERCEK sunucu kurallariyla (server/ops.js applyOp); sahte olan yalniz soket ve sayfadir. Rakamlar komitenin kendi
// senaryosudur; hicbir gercek ulkenin verisi degildir. Zararsiz egitim yazilimi testi.
import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const GC = await import('../../public/js/panels/gov-card.js');
const M = await import('../../public/js/gov-model.js');
const U = await import('../../shared/gov-units.js');
const { GOV_FIELDS, FIELD_SECTIONS } = await import('../../shared/gov.js');
const { setLang } = await import('../../shared/i18n.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

GD.setGovNames({ nameOf: (c) => ({ BWA: 'Botsvana', ZAF: 'Güney Afrika' }[c] || c), choices: () => [] });

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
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
const h = {
  readRow: (text, v) => { const n = new FakeEl('div'); n.className = 'insp-field ro'; n.append(`${text}: `, v instanceof FakeEl ? v : String(v)); return n; },
};
const box = () => modalBox();
const inDialog = (f) => field(box(), f);
const click = (n, props = {}) => { assert.ok(n, 'dugum yok'); fire(n, 'click', props); };
const typeIn = (f, text) => { const n = inDialog(f); assert.ok(n, f); n.value = text; fire(n, 'input'); return n; };
const closeAll = async () => { GD.closeGovDialog(); await wait(5); modalRoot.replaceChildren(); };
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const NUMERIC = ['money', 'percent', 'count', 'number'];

beforeEach(async () => {
  await closeAll();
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

// ---------------------------------------------------------------- birim tablosu (saf)

test('3.1, 3.5: meta tablosu butun alanlari (yeni bes alan dahil) ve iki ust alani kapsar; tur ile birim uyumlu; eski metin kardesi var', () => {
  const expectUnit = { money: /^money\./, percent: /^pct\./, count: /^people$/, number: /^(per|years|hours)$/, level: /^level$/, text: /^text$/ };
  for (const sec of FIELD_SECTIONS) {
    for (const f of GOV_FIELDS[sec]) {
      const m = U.unitMeta(sec, f.key);
      assert.ok(m, `meta var: ${sec}.${f.key}`);
      assert.match(m.unit, expectUnit[f.type], `${sec}.${f.key}: ${f.type} -> ${m.unit}`);
      if (NUMERIC.includes(f.type)) {
        assert.ok(m.step > 0 && m.big >= m.step, `${sec}.${f.key}: adim`);
        assert.ok(['stepper', 'split', 'cards'].includes(m.input), `${sec}.${f.key}: giris`);
      }
    }
  }
  for (const k of ['baseIncome', 'baseExpense']) assert.equal(U.unitMeta('top', k).unit, 'money.month');
  for (const id of ['econ.foreignOwnership', 'econ.popGrowth', 'welfare.workHours', 'welfare.urbanShare', 'health.lifeYears']) assert.ok(U.GOV_UNITS[id], id);
  assert.deepEqual(U.LEGACY_TEXT, { 'econ.ownership': 'econ.foreignOwnership', 'welfare.workday': 'welfare.workHours', 'welfare.ruralUrban': 'welfare.urbanShare', 'health.lifeExpectancy': 'health.lifeYears' });
  for (const [legacy, sib] of Object.entries(U.LEGACY_TEXT)) {
    const [s, k] = sib.split('.');
    assert.ok(GOV_FIELDS[s].some((f) => f.key === k), `kardes katalogda: ${sib}`);
    assert.equal(U.GOV_UNITS[sib].legacy, legacy);
  }
  // her tabloda TR ve EN dolu
  const pairs = [...Object.values(U.UNIT_LABELS), ...Object.values(U.PERIOD_LABELS), ...Object.values(U.SPOKEN_UNITS), ...U.SCALES,
    ...Object.values(U.SPLITS).flatMap((sp) => [...sp.parts, ...(sp.presets || [])]), ...Object.values(U.GOV_UNITS).filter((m) => m.note).map((m) => m.note)];
  for (const p of pairs) assert.ok(p.label && p.labelEn, JSON.stringify(p));
  assert.ok(Object.isFrozen(U.GOV_UNITS) && Object.isFrozen(U.GOV_UNITS['econ.inflation']));
});

test('3.1: stepRange ve stepValue meta ile ayni (tek dogruluk kaynagi); Shift / PageUp buyuk adim; parada ve kiside oran', () => {
  for (const sec of FIELD_SECTIONS) {
    for (const f of GOV_FIELDS[sec]) {
      if (!NUMERIC.includes(f.type)) continue;
      const m = U.unitMeta(sec, f.key);
      const r = M.stepRange(sec, f.key);
      assert.equal(r.min, typeof m.min === 'number' ? m.min : null, `${sec}.${f.key} min`);
      assert.equal(r.max, typeof m.max === 'number' ? m.max : null, `${sec}.${f.key} max`);
      const base = typeof m.min === 'number' && typeof m.max === 'number' ? (m.min + m.max) / 2 : 1000;
      const small = M.stepValue(f.type, base, 1, r);
      const big = M.stepValue(f.type, base, 1, r, { big: true });
      if (U.isScaledUnit(m)) {
        assert.equal(small, base + U.niceStep(base * m.step, 1), `${sec}.${f.key} kucuk oran`);
        assert.equal(big, base + U.niceStep(base * m.big, 1), `${sec}.${f.key} buyuk oran`);
      } else {
        assert.equal(small, U.tidy(base + m.step), `${sec}.${f.key} kucuk`);
        assert.equal(big, Math.min(r.max ?? Infinity, U.tidy(base + m.big)), `${sec}.${f.key} buyuk`);
      }
    }
  }
  assert.equal(M.stepValue('percent', 10, 1, M.stepRange('econ', 'interestRate')), 10.25, 'faiz 0,25');
  assert.equal(M.stepValue('percent', 10, 1, M.stepRange('econ', 'interestRate'), { big: true }), 12, 'faiz buyuk 2');
  assert.equal(M.stepValue('money', 1000000, 1, M.stepRange('econ', 'gdp'), { big: true }), 1300000, 'GSYIH buyuk %25');
  assert.equal(M.stepValue('percent', 9.95, 1, M.stepRange('econ', 'popGrowth')), 10, 'nufus artisi ust sinirda durur');
  assert.equal(M.stepValue('number', 15.5, 1, M.stepRange('welfare', 'workHours'), { big: true }), 16);
  assert.equal(M.isSharePercent('welfare', 'literacy'), true);
  assert.equal(M.isSharePercent('econ', 'inflation'), false);
  // baska alana bagli ust sinir (is gucu <= nufus) yalniz yeni girisi sinirlar
  assert.equal(M.stepRange('econ', 'laborForce', { econ: { population: 500 } }).max, 500);
  assert.equal(M.stepValue('count', 500, 1, M.stepRange('econ', 'laborForce', { econ: { population: 500 } })), undefined);
  assert.equal(M.boundText(M.stepRange('welfare', 'literacy'), 1), 'en çok 100');
  assert.equal(M.boundText(M.stepRange('econ', 'gdp'), -1), 'en az 0');
});

test('3.3, 3.5: hazir degerler GSYIH (Y) ve nufustan (N); kur yoksa USD olcegi; once girilecek alan', () => {
  const Y = 1e9;
  assert.deepEqual(U.presetValues('econ.debt', { econ: { gdp: Y } }).values, [3e8, 6e8, 1e9, 1.5e9]);
  assert.deepEqual(U.presetValues('econ.debtLimit', { econ: { gdp: Y } }).values, [6e8, 9e8, 1.2e9]);
  assert.deepEqual(U.presetValues('econ.exports', { econ: { gdp: Y } }).values, [1e8, 2.5e8, 5e8]);
  assert.deepEqual(U.presetValues('baseIncome', { econ: { gdp: 1.2e9 } }).values, [1.5e7, 2.5e7, 3.5e7], 'Y x %15 / 12');
  assert.equal(U.presetValues('econ.debt', {}).need, 'gdp');
  assert.deepEqual(U.presetValues('econ.gdp', { econ: { population: 2e6 } }, { perUsd: 40 }), { values: [8e10, 6.4e11, 3.6e12], need: '', usdScale: false }, 'N x kisi basi USD x kur');
  assert.equal(U.presetValues('econ.gdp', { econ: { population: 2e6 } }).usdScale, true, 'kur yok: USD olcegi');
  assert.equal(U.presetValues('econ.gdp', {}).need, 'population');
  assert.deepEqual(U.presetValues('econ.avgWage', { econ: { gdp: 1.2e9, population: 1e4 } }).values, [5000, 8000, 12000], '(Y / N / 12) x 0,5 / 0,8 / 1,2');
  assert.deepEqual(U.presetValues('econ.minWage', { econ: { avgWage: 1000 } }).values, [400, 500, 600]);
  assert.deepEqual(U.presetValues('econ.budget', { baseExpense: 2e6 }).values, [2e6, 6e6, 1.2e7], 'taban giderin 1, 3, 6 ayi');
  assert.equal(U.presetValues('econ.budget', {}).need, 'baseExpense');
  assert.deepEqual(U.presetValues('econ.laborForce', { econ: { population: 1e6 } }).values, [4.5e5, 5e5, 5.5e5]);
  assert.deepEqual(U.presetValues('econ.unemployed', { econ: { laborForce: 1e6 } }).values, [5e4, 1e5, 2e5]);
  assert.deepEqual(U.presetValues('econ.inflation', {}).values, [2, 6, 15, 40, 100]);
  assert.deepEqual(U.presetValues('health.lifeYears', {}).values, [55, 65, 72, 80]);
  const chips = M.presetChips('econ', 'debt', {});
  assert.deepEqual(chips, { chips: [], need: 'önce GSYİH\'yi girin', note: '' });
  assert.equal(M.presetChips('econ', 'gdp', { econ: { population: 2e6 } }).note, 'kur yok: tutarlar USD ölçeğinde');
  assert.deepEqual(M.presetChips('econ', 'inflation', {}).chips.map((c) => c.text), ['%2', '%6', '%15', '%40', '%100']);
});

// Asama 2 (K-C) ile bilincli guncellendi: para alanlarinda sinir 1e21 (SPEC-v43; IDR ve IRR'de uc hazir da cip olur); asan hazir yine cip olmaz
test('inceleme A1: kartin sayi sinirini (para 1e21, K-C) asan hazir deger cip olmaz (yazilsa normalize alani dusururdu)', () => {
  const card = { econ: { population: 3e7 } };
  assert.equal(U.presetValues('econ.gdp', card, { perUsd: 17865.69 }).values.length, 3, 'IDR: gercek buyuklukte GSYIH yazilabilir');
  assert.equal(U.presetValues('econ.gdp', card, { perUsd: 1374100 }).values.length, 3, 'IRR');
  // 1 USD = 1,3741 milyar birimlik bir parada 30 Mn nufus: kisi basi 45.000 USD hazirlari 1e21'i asar
  const p = U.presetValues('econ.gdp', card, { perUsd: 1374100000 });
  assert.equal(p.values.length, 2);
  assert.ok(p.values.every((v) => Math.abs(v) < 1e21));
  // GSYIH'ye bagli hazirlar da (Y x %150 siniri asar)
  assert.deepEqual(U.presetValues('econ.debt', { econ: { gdp: 9e20 } }).values, [2.7e20, 5.4e20, 9e20]);
});

test('3.2: birimin yazisi kutunun disinda: para ve donem, oran, pay, kisi, binde; ekran okuyucu metni', () => {
  assert.equal(M.unitText('econ', 'gdp', 'Pula'), 'Pula /yıl');
  assert.equal(M.unitText('econ', 'minWage', '₺'), '₺ /ay');
  assert.equal(M.unitText('econ', 'budget', 'Pula'), 'Pula');
  assert.equal(M.unitText('econ', 'budget', ''), 'para', 'para birimi yoksa da birim gorunur');
  assert.equal(M.unitText('econ', 'inflation'), '%/yıl');
  assert.equal(M.unitText('econ', 'tariff'), '%');
  assert.equal(M.unitText('econ', 'foreignOwnership'), '% (yabancı)');
  assert.equal(M.unitText('welfare', 'urbanShare'), '% (kentsel)');
  assert.equal(M.unitText('econ', 'population'), 'kişi');
  assert.equal(M.unitText('health', 'doctors'), '/ 10 bin kişi');
  assert.equal(M.unitText('health', 'hospitals'), '/ 100 bin kişi');
  assert.equal(M.unitText('health', 'lifeYears'), 'yıl');
  assert.equal(M.unitText('welfare', 'workHours'), 'saat/gün');
  assert.equal(M.unitText('top', 'baseIncome', 'Pula'), 'Pula /ay');
  assert.equal(M.unitNote('health', 'infantMortality', 4.5), 'binde 45 (canlı doğum)', 'bebek olumu iki birim');
  assert.equal(M.spokenValue('econ', 'inflation', 12.5), '12,5 yüzde, yıllık');
  assert.match(M.spokenValue('econ', 'gdp', 12e6, 'Pula'), /^12\sMn Pula, yıllık$/);
  assert.equal(M.valueSuffix('econ', 'gdp'), '/yıl');
  assert.equal(M.valueSuffix('econ', 'budget'), '');
  // para birimi gosterimi: gomulu listedeki kodun simgesi (liste yuklenince), kurgusal para, eski serbest ad
  assert.equal(M.currencyUnit('Pula'), 'Pula');
  assert.equal(M.currencyUnit('QZB', { custom: [{ code: 'QZB', name: 'Zorbi', symbol: 'Z' }] }), 'Z');
  M.setCurrencyTable({ currencyByCode: (c) => (c === 'TRY' ? { code: 'TRY', symbol: '₺' } : c === 'XDR' ? { code: 'XDR' } : null) });
  assert.equal(M.currencyUnit('TRY'), '₺');
  assert.equal(M.currencyUnit('XDR'), 'XDR', 'simgesiz kod');
  M.setCurrencyTable(null);
  assert.equal(M.currencyUnit('TRY'), 'TRY', 'liste yoksa kod');
  assert.equal(M.perUsdOf('USD'), 1);
  assert.equal(M.perUsdOf('TRY', { rates: { TRY: { perUsd: 40 } } }), 40);
  assert.equal(M.perUsdOf('ZAR', { rates: {} }), null);
});

test('3.2: yuzde / puan yazimi TR ve EN: payda puan, parada ve kiside yuzde, sayida sayi, derecede basamak', () => {
  assert.equal(M.deltaText('econ', 'inflation', 10, 12.5), '+2,5 puan');
  assert.equal(M.deltaText('welfare', 'literacy', 80, 78), '-2 puan');
  assert.equal(M.deltaText('econ', 'gdp', 100, 105), '+%5');
  assert.equal(M.deltaText('econ', 'population', 1000, 800), '-%20');
  assert.equal(M.deltaText('health', 'doctors', 2, 2.5), '+0,5');
  assert.equal(M.deltaText('welfare', 'stability', 'low', 'high'), '+2 basamak');
  assert.equal(M.deltaText('econ', 'gdp', '8-12', 5), '', 'metin degerle karsilastirma yok');
  const f = GOV_FIELDS.econ.find((x) => x.key === 'inflation');
  assert.equal(M.trendText(f, { dir: 'up', from: 10, better: false }, '', { section: 'econ', key: 'inflation', now: 12.5 }), 'önce %10 (+2,5 puan)');
  assert.equal(M.trendText(f, { dir: 'up', from: 10, better: false }), 'önce %10', 'eski cagri bicimi');
  setLang('en', { reload: false });
  try {
    assert.match(M.deltaText('econ', 'inflation', 10, 12.5), /^\+2,5 pts$/);
    assert.match(M.deltaText('econ', 'gdp', 100, 105), /^\+5%$/);
    assert.equal(M.unitText('econ', 'inflation'), '%/yr');
    assert.equal(M.unitText('econ', 'gdp', 'Pula'), 'Pula /yr');
    assert.equal(M.unitText('econ', 'population'), 'people');
    assert.equal(M.unitText('welfare', 'workHours'), 'hours/day');
    assert.equal(M.unitText('econ', 'foreignOwnership'), '% (foreign)');
    assert.match(M.trendText(f, { dir: 'up', from: 10 }, '', { section: 'econ', key: 'inflation', now: 12.5 }), /^was .*10.* \(\+2,5 pts\)$/);
  } finally {
    setLang('tr', { reload: false });
  }
});

test('3.4: bolme cubugu toplami 100 tutar; "100\'e tamamla" oransal; eksik yas payi hesaplanir', () => {
  const v = U.moveSplit([25, 65, 10], 0, 5);
  assert.deepEqual(v, [30, 60, 10]);
  assert.equal(U.splitTotal(v), 100);
  assert.deepEqual(U.moveSplit([25, 65, 10], 1, -15), [25, 50, 25]);
  assert.deepEqual(U.moveSplit([2, 88, 10], 0, -5), [0, 90, 10], 'pay eksiye inmez');
  assert.deepEqual(U.moveSplit([30, 70], 0, 10), [40, 60], 'tek tutamac');
  const fixed = U.completeTo100([30, 70, 3]);
  assert.equal(U.splitTotal(fixed), 100);
  assert.ok(Math.abs(fixed[0] / fixed[1] - 30 / 70) < 0.01, 'oransal');
  assert.deepEqual(U.completeTo100([0, 0, 0]), [33.4, 33.3, 33.3]);
  assert.deepEqual(U.ageShares({ people: { age0to14: 30, age65plus: 10 } }), { values: [30, 60, 10], derived: 1 });
  assert.deepEqual(U.ageShares({ people: { age0to14: 30 } }), { values: [30, null, null], derived: -1 });
  assert.equal(M.derivedValue('people', 'age15to64', { people: { age0to14: 30, age65plus: 10 } }), 60);
});

test('2.6, 9: eski metinden sayi: "72 yıl" -> 72, "%80 yerli" -> yabanci 20, "8-12%" -> [8, 10, 12]; okunamayan null', () => {
  assert.equal(U.legacyNumber('health.lifeExpectancy', '72 yıl'), 72);
  assert.equal(U.legacyNumber('health.lifeExpectancy', 'yaklaşık 64,5'), 64.5);
  assert.equal(U.legacyNumber('health.lifeExpectancy', 'uzun'), null);
  assert.equal(U.legacyNumber('econ.ownership', '%80 yerli'), 20);
  assert.equal(U.legacyNumber('econ.ownership', 'Yabancı %35'), 35);
  assert.equal(U.legacyNumber('econ.ownership', '80% domestic'), 20);
  assert.equal(U.legacyNumber('econ.ownership', '%80'), null, 'hangi taraf oldugu belli degil');
  assert.equal(U.legacyNumber('welfare.workday', '8 saat'), 8);
  assert.equal(U.legacyNumber('welfare.workday', '30 saat'), null, 'aralik disi');
  assert.equal(U.legacyNumber('welfare.ruralUrban', '%40 kırsal'), 60);
  assert.equal(U.legacyNumber('welfare.ruralUrban', 'kırsal %55 / kentsel %45'), 45);
  assert.deepEqual(M.textChoices('econ', 'gdpGrowth', '8-12%'), [8, 10, 12]);
  assert.deepEqual(M.textChoices('econ', 'gdp', '8-12 Mn'), [8e6, 10e6, 12e6], 'kisaltma okunur');
  assert.deepEqual(M.textChoices('econ', 'inflation', 'yüksek'), []);
  assert.equal(M.legacyValue('econ', 'ownership', '%80 yerli'), 20);
  assert.deepEqual(M.legacySibling('welfare', 'workday'), { section: 'welfare', key: 'workHours' });
});

test('3.3: kalem kutusu metni reddeder, "12 Mn" ve olcekli "12" okur; aralik disi yazilmaz; turetilmis alanlar', () => {
  assert.deepEqual(M.parseUnitInput('econ', 'gdp', '12 Mn'), { value: 12e6, error: '' });
  assert.deepEqual(M.parseUnitInput('econ', 'gdp', '12', { scale: 'M' }), { value: 12e6, error: '' });
  assert.deepEqual(M.parseUnitInput('econ', 'gdp', '1,5', { scale: 'B' }), { value: 1.5e9, error: '' });
  assert.deepEqual(M.parseUnitInput('econ', 'gdp', '12.000.000'), { value: 12e6, error: '' });
  assert.deepEqual(M.parseUnitInput('econ', 'inflation', '%12,5'), { value: 12.5, error: '' });
  assert.deepEqual(M.parseUnitInput('econ', 'inflation', ''), { value: undefined, error: '' }, 'bos kutu alani siler');
  assert.match(M.parseUnitInput('econ', 'gdpGrowth', '8-12%').error, /^Yalnız sayı/);
  assert.match(M.parseUnitInput('econ', 'gdp', 'çok').error, /^Yalnız sayı/);
  assert.equal(M.parseUnitInput('welfare', 'literacy', '120').error, 'En çok 100');
  assert.equal(M.parseUnitInput('econ', 'gdp', '-5').error, 'En az 0');
  assert.deepEqual(M.parseUnitInput('econ', 'budget', '-5 Mn'), { value: -5e6, error: '' }, 'kasa eksi olabilir');
  assert.equal(M.parseUnitInput('econ', 'laborForce', '900', { card: { econ: { population: 500 } } }).error, 'En çok 500');
  assert.equal(M.unitNumberText('econ', 'gdp', 12e6, 'M'), '12');
  assert.equal(M.unitNumberText('econ', 'gdp', 12e6, ''), '12.000.000');
  assert.equal(M.defaultScale('econ', 'gdp', 12e6), 'M');
  assert.equal(M.defaultScale('econ', 'gdp', 12345678), '', 'kisa yazilamayan tam sayi olceksiz');
  assert.equal(M.defaultScale('econ', 'gdp', 1500), '', 'binlik olcek kendiliginden secilmez');
  assert.equal(M.defaultScale('econ', 'inflation', 1e9), '', 'yuzdede olcek yok');
  assert.deepEqual(M.scaleChoices('econ', 'population').map((s) => s.label), ['Bin', 'Mn', 'Mr']);
  assert.deepEqual(M.scaleChoices('econ', 'gdp').map((s) => s.key), ['k', 'M', 'B', 'T']);
  // H: kartta bossa hesaplanir; kartta deger varsa elle deger kazanir
  const card = { econ: { laborForce: 1000, unemployed: 100, subsistence: 50, population: 2000 }, people: { age0to14: 30, age65plus: 10 } };
  assert.equal(M.derivedValue('econ', 'employed', card), 850);
  assert.equal(M.derivedValue('econ', 'employmentRate', card), 85);
  assert.equal(M.derivedValue('econ', 'dependents', card), 800);
  assert.equal(M.derivedValue('econ', 'unemployed', card), null, 'dolu alan hesaplanmaz');
  const g = M.ECON_GROUPS.find((x) => x.key === 'labour');
  assert.deepEqual(M.groupMissing(g, card), { missing: ['popGrowth'], derived: [{ key: 'employed', value: 850 }, { key: 'employmentRate', value: 85 }, { key: 'dependents', value: 800 }] });
});

test('3.5: hesaplanan (H) alanlar bag motorunun 1. katmaniyla ayni kural (shared/econ-link.js deriveFields)', async () => {
  const { deriveFields } = await import('../../shared/econ-link.js');
  const cards = [
    { econ: { laborForce: 1000, unemployed: 100, subsistence: 50, population: 2000 }, people: { age0to14: 30, age65plus: 10 } },
    { econ: { laborForce: 1000, employed: 700 } },
    { econ: { laborForce: 300, employed: 299, subsistence: 'çok' } },
    { econ: { laborForce: 0, employed: 0 } },
    { econ: { laborForce: 10, unemployed: 20 } },
    { econ: { population: 5e6 }, people: { age0to14: 'genç', age15to64: 60, age65plus: 10 } },
    { econ: { population: 5e6, dependents: 3 }, people: { age15to64: 60, age65plus: 10 } },
    { people: { age0to14: 70, age15to64: 60 } },
    {},
  ];
  const ids = ['econ.employed', 'econ.unemployed', 'econ.employmentRate', 'econ.dependents', 'people.age0to14', 'people.age15to64', 'people.age65plus'];
  for (const card of cards) {
    const d = deriveFields(card);
    for (const id of ids) assert.equal(U.deriveValue(id, card), d[id] === undefined ? null : d[id], `${JSON.stringify(card)} ${id}`);
  }
});

test('2.4.1: gruplar ve yon tablosu yeni alanlari tam bir kez kapsar (omur iyi, oteki notr); eski metin kardesinin arkasinda', () => {
  const all = [...M.ECON_GROUPS, ...M.FIELD_GROUPS];
  for (const sec of FIELD_SECTIONS) {
    const keys = all.filter((g) => g.section === sec).flatMap((g) => g.keys);
    assert.deepEqual([...keys].sort(), GOV_FIELDS[sec].map((f) => f.key).sort(), sec);
  }
  const social = M.FIELD_GROUPS.find((g) => g.key === 'social').keys;
  assert.equal(social.indexOf('workday'), social.indexOf('workHours') + 1);
  assert.equal(social.indexOf('ruralUrban'), social.indexOf('urbanShare') + 1);
  assert.equal(M.fieldDirection('health', 'lifeYears'), 'good');
  for (const [s, k] of [['econ', 'popGrowth'], ['econ', 'foreignOwnership'], ['welfare', 'workHours'], ['welfare', 'urbanShare']]) assert.equal(M.FIELD_DIRECTION[`${s}.${k}`], 'neutral');
});

// ---------------------------------------------------------------- pencere (Kriz Masasi)

test('14.2, 7.3: "Tüm veriler"de hicbir sayi alani serbest metin kutusu degil: kutu yalniz sayi, birim disarida, spinbutton; metin yazilmaz', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { gdp: 1e9, population: 2e6, inflation: 10 } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'econ' });
  const units = {};
  const check = (sec) => {
    for (const f of GOV_FIELDS[sec]) {
      if (!NUMERIC.includes(f.type)) continue;
      const m = U.unitMeta(sec, f.key);
      const id = `${sec}.${f.key}`;
      // Asama 4 (bilincli degisiklik): kutu acik durmaz; deger okunur, kutu kaleme basinca acilir
      assert.equal(inDialog(`gov.${id}`), null, `${id}: acik kutu yok`);
      if (m.input === 'split') {
        assert.ok(inDialog(`gov.preset.${id}.0`) || inDialog(`gov.split.${id}`) || inDialog('gov.split.people.age.0') || inDialog('gov.preset.people.age.0'), `${id}: hazir cip ya da cubuk`);
        continue;
      }
      const pen = inDialog(`gov.edit.${id}`);
      if (!pen) { assert.ok(box().querySelector('.gov-derived'), `${id}: hesaplanan`); continue; }
      click(pen);
      const n = inDialog(`gov.${id}`);
      assert.equal(box().querySelectorAll('.gov-exact').length, 1, 'tek kutu');
      assert.equal(n.getAttribute('inputmode'), 'decimal', `${id}: ondalik klavye`);
      const unit = n.closest('.gov-exact').querySelector('.gov-unit');
      assert.ok(unit && unit.textContent, `${id}: birim kutunun disinda`);
      units[id] = unit.textContent;
      fire(n, 'keydown', { key: 'Escape' });
    }
  };
  check('econ');
  assert.deepEqual([units['econ.gdp'], units['econ.inflation'], units['econ.population'], units['econ.minWage'], units['econ.budget'], units['econ.tariff']],
    ['Pula /yıl', '%/yıl', 'kişi', 'Pula /ay', 'Pula', '%']);
  assert.equal(inDialog('gov.econ.ownership'), null, 'eski metin alani yeni kartta dogmaz');
  const val = inDialog('gov.val.econ.inflation');
  assert.equal(val.getAttribute('role'), 'spinbutton');
  assert.equal(val.getAttribute('aria-valuetext'), '10 yüzde, yıllık');
  assert.equal(val.textContent, '%10/yıl', 'okunur deger ve birim');
  // taban gelir ve gider de birimli
  click(inDialog('gov.edit.baseIncome'));
  assert.equal(inDialog('gov.baseIncome').closest('.gov-exact').querySelector('.gov-unit').textContent, 'Pula /ay');
  GD.selectTab('welfare');
  const only = inDialog('gov.onlyFilled');
  only.checked = false;
  fire(only, 'change');
  for (const sec of ['welfare', 'health', 'people']) check(sec);
  assert.deepEqual([units['health.doctors'], units['health.hospitals'], units['health.lifeYears'], units['welfare.workHours'], units['welfare.literacy']],
    ['/ 10 bin kişi', '/ 100 bin kişi', 'yıl', 'saat/gün', '%']);
  for (const k of ['workday', 'ruralUrban']) assert.equal(inDialog(`gov.welfare.${k}`), null, `eski metin: ${k}`);
  assert.equal(inDialog('gov.health.lifeExpectancy'), null);
  // metin yazilmaz; "yalnız sayı" der
  net.sent.length = 0;
  click(inDialog('gov.edit.welfare.literacy'));
  const lit = typeIn('gov.welfare.literacy', 'yüksek');
  assert.equal(lit.getAttribute('aria-invalid'), 'true');
  assert.match(lit.closest('.gov-unitrow').querySelector('.gov-err').textContent, /Yalnız sayı/);
  typeIn('gov.welfare.literacy', '120');
  assert.match(lit.closest('.gov-unitrow').querySelector('.gov-err').textContent, /En çok 100/);
  await wait(700);
  assert.equal(ops().length, 0, 'yazim yok');
  fire(typeIn('gov.welfare.literacy', '85'), 'keydown', { key: 'Enter' });
  await wait(20);
  assert.equal(gov().welfare.literacy, 85);
});

test('s33 sozlesmesi: kart yokken "Boş başla" Ekonomi; kalem gov.edit.econ.budget kutuyu (gov.econ.budget) acar, "12.000.000" kart dogurur; bos kasada hazirin nedeni', async () => {
  GD.openGovDialog('ZAF');
  click(inDialog('gov.blank'));
  assert.equal(inDialog('gov.econ.budget'), null, 'Asama 4: kutu kapali');
  click(inDialog('gov.edit.econ.budget'));
  const b = inDialog('gov.econ.budget');
  assert.equal(b.tagName, 'INPUT');
  assert.match(b.closest('.gov-unitrow').querySelector('.gov-presets-need').textContent, /^önce aylık taban gideri girin$/);
  assert.equal(b.closest('.gov-exact').querySelector('.gov-unit').textContent, 'para', 'para birimi yokken de birim');
  b.value = '12.000.000';
  fire(b, 'input');
  fire(b, 'keydown', { key: 'Enter' });
  await wait(10);
  assert.equal(S.govs.ZAF.econ.budget, 12000000);
});

test('3.3: bos alanda hazir cip tek gov:update yazar; para hazirlari GSYIH ile; GSYIH yoksa "önce GSYİH girin"', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { inflation: 5 } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'econ' });
  assert.equal(inDialog('gov.preset.econ.debt.0'), null);
  assert.match(inDialog('gov.edit.econ.debt').closest('.gov-unitrow').querySelector('.gov-presets-need').textContent, /^önce GSYİH'yi girin$/);
  click(inDialog('gov.preset.econ.gdpGrowth.3'));
  await wait(700);
  assert.deepEqual(ops(), [{ kind: 'gov:update', id: 'BWA', set: { 'econ.gdpGrowth': 5 } }]);
  act('gov:update', { id: 'BWA', patch: { econ: { inflation: 5, gdpGrowth: 5, gdp: 2e9 } } });
  sync();
  net.sent.length = 0;
  const chip = inDialog('gov.preset.econ.debt.1');
  assert.match(chip.textContent, /^1,2\sMr$/, 'GSYİH nin %60 i');
  click(chip);
  await wait(700);
  assert.equal(ops().length, 1, 'tek yazim');
  assert.equal(gov().econ.debt, 1.2e9);
  // adimlayici artik cip yerine -/+
  assert.ok(inDialog('gov.step.econ.debt.up'));
  assert.equal(inDialog('gov.preset.econ.debt.0'), null);
});

test('3.3: Shift buyuk adim; klavye oklari, PageUp ve Home / End; sinirdaki dugme pasif ve ipucu siniri soyler', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { inflation: 10, budget: 1e6 }, welfare: { literacy: 99 } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'econ' });
  click(inDialog('gov.step.econ.inflation.up'), { shiftKey: true });
  const shown = (f) => inDialog(`gov.val.${f}`).querySelector('.gov-sv-num').textContent;
  assert.equal(shown('econ.inflation'), '%15', 'Shift: 5 puan');
  click(inDialog('gov.step.econ.inflation.up'));
  assert.equal(shown('econ.inflation'), '%15,5');
  fire(inDialog('gov.val.econ.inflation'), 'keydown', { key: 'ArrowDown' });
  assert.equal(shown('econ.inflation'), '%15');
  fire(inDialog('gov.val.econ.inflation'), 'keydown', { key: 'PageUp' });
  assert.equal(shown('econ.inflation'), '%20');
  assert.equal(document.activeElement, inDialog('gov.val.econ.inflation'), 'odak degerde kalir');
  click(inDialog('gov.step.econ.budget.up'), { shiftKey: true });
  click(inDialog('gov.edit.econ.budget'));
  assert.equal(inDialog('gov.econ.budget').value, '1,3', 'kasa %25 yuvarlanmis (250 B -> 300 B; Mn olcegiyle)');
  assert.equal(inDialog('gov.scale.econ.budget.M').getAttribute('aria-pressed'), 'true');
  fire(inDialog('gov.econ.budget'), 'keydown', { key: 'Escape' });
  await wait(700);
  assert.deepEqual(gov().econ, { inflation: 20, budget: 1300000 }, 'tek bolum yazimi');
  // Durum ekraninda birim cipi spinbutton: End alanin ust siniri
  await closeAll();
  GD.openGovDialog('BWA', { focus: 'gov.tile.social' });
  const chip = inDialog('gov.row.val.welfare.literacy');
  assert.equal(chip.getAttribute('aria-valuemax'), '100');
  fire(chip, 'keydown', { key: 'End' });
  const up = inDialog('gov.row.step.welfare.literacy.up');
  assert.equal(up.disabled, true, '%100: arti pasif');
  assert.match(up.title, /en çok 100/);
  assert.equal(document.activeElement, inDialog('gov.row.val.welfare.literacy'));
  fire(inDialog('gov.row.val.welfare.literacy'), 'keydown', { key: 'Home' });
  await wait(700);
  assert.equal(gov().welfare.literacy, 0, 'Home: alt sinir');
});

test('3.3: basili tutma 600 ms sonra hizlanir (150 ms), 10 adimdan sonra buyuk adim; birakinca durur', async () => {
  act('gov:update', { id: 'BWA', patch: { econ: { inflation: 0 } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'econ' });
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  try {
    fire(inDialog('gov.step.econ.inflation.up'), 'pointerdown', { button: 0 });
    mock.timers.tick(599);
    assert.equal(inDialog('gov.val.econ.inflation').querySelector('.gov-sv-num').textContent, '%0', '600 ms dolmadan adim yok');
    mock.timers.tick(1); // 600 ms: hizlanma baslar (sahte saat ic ice kurulan araligi ayri tikte isler)
    mock.timers.tick(150 * 3);
    assert.equal(inDialog('gov.val.econ.inflation').querySelector('.gov-sv-num').textContent, '%1,5', 'uc adim (0,5)');
    mock.timers.tick(150 * 8);
    assert.equal(inDialog('gov.val.econ.inflation').querySelector('.gov-sv-num').textContent, '%10', '10 adim: 5 puan');
    mock.timers.tick(150);
    assert.equal(inDialog('gov.val.econ.inflation').querySelector('.gov-sv-num').textContent, '%15', '11. adim buyuk (5 puan)');
    // pencere yeniden cizildi; yeni dugmenin uzerinde birakmak durdurur ve birakmanin tiki ikinci adim olmaz
    const btn = inDialog('gov.step.econ.inflation.up');
    fire(btn, 'pointerup');
    click(btn);
    mock.timers.tick(150 * 5);
    assert.equal(inDialog('gov.val.econ.inflation').querySelector('.gov-sv-num').textContent, '%15', 'durdu');
    mock.timers.tick(700);
  } finally {
    mock.timers.reset();
  }
  await wait(700);
  assert.equal(gov().econ.inflation, 15);
});

test('3.3: kalem olcek cipleri: "12" + Mn = 12 milyon; tam yazilmis sayida olcek yalniz gosterimi degistirir; kisaltma okunur', async () => {
  // Asama 4 (bilincli degisiklik): yazarken ya da olcek secerken hicbir sey gitmez; Enter (ya da kutudan cikmak) yazar; "tam" cipi var
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { gdp: 900 } } });
  sync();
  GD.openGovDialog('BWA');
  const open = () => { click(inDialog('gov.edit.econ.gdp')); return inDialog('gov.exact.econ.gdp'); };
  const enter = async (n) => { fire(n, 'keydown', { key: 'Enter' }); await wait(20); };
  const ex = open();
  assert.equal(ex.value, '900');
  assert.equal(ex.closest('.gov-exact').querySelector('.gov-unit').textContent, 'Pula /yıl', 'birim kutunun disinda');
  ex.value = '12';
  fire(ex, 'input');
  click(inDialog('gov.scale.econ.gdp.M'));
  assert.equal(ex.value, '12');
  assert.equal(inDialog('gov.scale.econ.gdp.M').getAttribute('aria-pressed'), 'true');
  await wait(700);
  assert.equal(gov().econ.gdp, 900, 'henuz yazilmadi');
  await enter(ex);
  assert.equal(gov().econ.gdp, 12e6);
  // dokunulmamis kutuda olcek yalniz gosterimi cevirir; "tam" tam sayiyi gosterir
  const e2 = open();
  assert.equal(e2.value, '12', 'Mn ile acilir');
  click(inDialog('gov.scale.econ.gdp.full'));
  assert.equal(e2.value, '12.000.000');
  e2.value = '15.000.000';
  fire(e2, 'input');
  click(inDialog('gov.scale.econ.gdp.M'));
  assert.equal(e2.value, '15', 'tam yazilan sayi: deger ayni kalir');
  click(inDialog('gov.scale.econ.gdp.B'));
  assert.equal(e2.value, '15', 'olcekte yazilan sayi: birimi degisir');
  await enter(e2);
  assert.equal(gov().econ.gdp, 15e9);
  const e3 = open();
  e3.value = '3,5 Mr';
  fire(e3, 'input');
  await enter(e3);
  assert.equal(gov().econ.gdp, 3.5e9);
  const e4 = open();
  e4.value = 'çok';
  fire(e4, 'input');
  assert.equal(e4.getAttribute('aria-invalid'), 'true');
  await enter(e4);
  assert.equal(gov().econ.gdp, 3.5e9, 'metin saklanmadi');
});

test('2.6: eski kayittaki metin deger rozetle gorunur; metindeki sayilar dugme; tik sayiya cevirir; "sil"', async () => {
  act('gov:update', { id: 'BWA', patch: { econ: { gdpGrowth: '8-12%', inflation: 'yüksek' } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'econ' });
  const row = inDialog('gov.edit.econ.gdpGrowth').closest('.gov-unitrow');
  assert.match(row.querySelector('.gov-textval').textContent, /metin değer8-12%/);
  assert.deepEqual([0, 1, 2].map((i) => inDialog(`gov.text.econ.gdpGrowth.${i}`).textContent), ['%8', '%10', '%12']);
  assert.equal(inDialog('gov.econ.gdpGrowth'), null, 'kutu kapali, metin rozette');
  assert.equal(inDialog('gov.step.econ.gdpGrowth.up'), null, 'metinde adim yok');
  assert.ok(inDialog('gov.text.econ.inflation.clear'), 'sayisiz metinde yalniz sil');
  assert.equal(inDialog('gov.text.econ.inflation.0'), null);
  click(inDialog('gov.text.econ.gdpGrowth.1'));
  click(inDialog('gov.text.econ.inflation.clear'));
  await wait(700);
  assert.deepEqual(gov().econ, { gdpGrowth: 10 });
});

test('2.6: eski metin alani sayi kardesinin altinda "eski not"; "Sayıya çevir" kardesi yazar, eski metin kalir; "+ Alan ekle"de yok', async () => {
  act('gov:update', { id: 'BWA', patch: { health: { lifeExpectancy: '72 yıl' }, welfare: { stability: 'moderate', workday: 'uzun' } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'welfare' });
  const legacy = box().querySelectorAll('.gov-legacy');
  assert.deepEqual(legacy.map((n) => n.querySelector('.gov-legacy-text').textContent), ['eski not: uzun', 'eski not: 72 yıl']);
  assert.ok(inDialog('gov.edit.welfare.workHours'), 'kardes not doluyken gorunur');
  assert.equal(inDialog('gov.legacy.welfare.workday.adopt'), null, 'okunamayan not cevrilmez');
  assert.ok(inDialog('gov.legacy.welfare.workday.clear'));
  const add = inDialog('gov.addField.social');
  assert.ok(!add.querySelectorAll('option').some((o) => ['workday', 'ruralUrban'].includes(o.value)), 'eski metin alani eklenmez');
  assert.ok(add.querySelectorAll('option').some((o) => o.value === 'urbanShare'));
  assert.match(inDialog('gov.legacy.health.lifeExpectancy.adopt').textContent, /^Sayıya çevir: 72 yıl$/);
  click(inDialog('gov.legacy.health.lifeExpectancy.adopt'));
  await wait(700);
  assert.deepEqual(gov().health, { lifeExpectancy: '72 yıl', lifeYears: 72 });
  click(inDialog('gov.legacy.health.lifeExpectancy.clear'));
  await wait(700);
  assert.deepEqual(gov().health, { lifeYears: 72 });
});

test('3.4: yas dagilimi bolme cubugu: hazir yapi, tutamac iki komsu payi oynatir, toplam 103 ise oransal "100\'e tamamla"', async () => {
  act('gov:update', { id: 'BWA', patch: { welfare: { stability: 'high' } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'welfare' });
  const only = inDialog('gov.onlyFilled');
  only.checked = false;
  fire(only, 'change');
  assert.equal(inDialog('gov.split.people.age.0'), null, 'bos: cubuk yok, hazirlar var');
  assert.deepEqual([0, 1, 2].map((i) => inDialog(`gov.preset.people.age.${i}`).textContent), ['Genç', 'Dengeli', 'Yaşlı']);
  click(inDialog('gov.preset.people.age.1'));
  const k0 = inDialog('gov.split.people.age.0');
  assert.equal(k0.getAttribute('role'), 'slider');
  assert.equal(k0.getAttribute('aria-valuenow'), '25');
  fire(k0, 'keydown', { key: 'ArrowRight' });
  fire(inDialog('gov.split.people.age.1'), 'keydown', { key: 'PageDown' });
  await wait(700);
  assert.deepEqual(gov().people, { age0to14: 26, age15to64: 54, age65plus: 20 });
  assert.equal(document.activeElement, inDialog('gov.split.people.age.1'));
  act('gov:update', { id: 'BWA', patch: { people: { age0to14: 30, age15to64: 70, age65plus: 3 } } });
  sync();
  assert.match(box().querySelector('.gov-split-total').textContent, /toplam %103/);
  click(inDialog('gov.split.people.age.fix'));
  await wait(700);
  const p = gov().people;
  assert.equal(Math.round((p.age0to14 + p.age15to64 + p.age65plus) * 10) / 10, 100);
  assert.ok(p.age0to14 < 30 && p.age65plus < 3, 'oransal');
  // iki pay doluysa ucuncusu hesaplanir
  act('gov:update', { id: 'BWA', patch: { people: { age0to14: 40, age65plus: 5 } } });
  sync();
  assert.match(inDialog('gov.split.people.age.0').getAttribute('aria-valuetext'), /15-64 %55/);
  assert.match(box().querySelector('.gov-derived-note').textContent, /15-64 payı öteki ikisinden hesaplandı/);
});

test('3.4: kentsel nufus ve yabanci sahiplik tek tutamacli cubuk; bos alanda hazir cip', async () => {
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 5 } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'econ' });
  assert.deepEqual([0, 1, 2].map((i) => inDialog(`gov.preset.econ.foreignOwnership.${i}`).textContent), ['%5', '%20', '%40']);
  click(inDialog('gov.preset.econ.foreignOwnership.1'));
  const knob = inDialog('gov.split.econ.foreignOwnership');
  assert.match(knob.getAttribute('aria-valuetext'), /^Yerli %80, Yabancı %20$/);
  fire(knob, 'keydown', { key: 'ArrowLeft' });
  await wait(700);
  assert.equal(gov().econ.foreignOwnership, 21, 'sola: yerli azalir, yabanci artar');
});

test('7.2: Durum karolarinda "Eksik: N"; cip bos alanlari hazir degerleriyle acar; bos grup seridi karoyu acar; hesaplanan rozeti', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { gdp: 1e9, laborForce: 1000, unemployed: 100 }, welfare: { stability: 'moderate' } } });
  sync();
  GD.openGovDialog('BWA', { focus: 'gov.tile.labour' });
  const tile = box().querySelector('[data-part="tile.labour"]');
  assert.match(tile.querySelector('.gov-tile-miss').textContent, /^Eksik: 4$/, 'nufus, artis, gecimlik, bakmakla yukumlu');
  assert.equal(tile.querySelectorAll('.gov-mrow-missing').length, 0, 'kapali');
  click(inDialog('gov.missing.labour'));
  const t2 = box().querySelector('[data-part="tile.labour"]');
  assert.equal(inDialog('gov.missing.labour').getAttribute('aria-expanded'), 'true');
  const rows = t2.querySelectorAll('.gov-mrow-missing');
  assert.deepEqual(rows.map((n) => n.dataset.row), ['econ.population', 'econ.popGrowth', 'econ.subsistence', 'econ.dependents', 'econ.employed', 'econ.employmentRate']);
  assert.match(rows.find((n) => n.dataset.row === 'econ.employed').querySelector('.gov-derived').textContent, /hesaplanan900/);
  assert.equal(rows.find((n) => n.dataset.row === 'econ.employed').querySelector('input, .gov-step'), null, 'hesaplanan girissiz');
  net.sent.length = 0;
  click(inDialog('gov.preset.econ.population.1'));
  await wait(700);
  assert.equal(gov().econ.population, 30e6);
  // bos grup (Altyapi): karo yok, seritte cip; dokununca karo eksik alanlari acik gelir
  assert.equal(box().querySelector('[data-part="tile.infra"]'), null);
  const strip = box().querySelector('.gov-empty-groups');
  assert.match(field(strip, 'gov.missing.infra').textContent, /^Altyapı · Eksik: 7$/);
  click(field(strip, 'gov.missing.infra'));
  const infra = box().querySelector('[data-part="tile.infra"]');
  assert.equal(infra.open, true);
  assert.equal(document.activeElement, inDialog('gov.tile.infra'));
  click(inDialog('gov.welfare.rail.high'));
  await wait(700);
  assert.equal(gov().welfare.rail, 'high');
});

test('7.3: liste dereceleri (bolge istikrari) select yerine alti bolmeli cubuk; yeniden basmak siler', async () => {
  act('gov:update', { id: 'BWA', patch: { regions: [{ name: 'Kuzey' }] } });
  sync();
  GD.openGovDialog('BWA', { tab: 'regions' });
  assert.equal(box().querySelectorAll('select.gov-select').filter((n) => n.dataset.field && n.dataset.field.startsWith('gov.regions')).length, 0, 'select yok');
  const grp = inDialog('gov.regions.0.level');
  assert.equal(grp.getAttribute('role'), 'group');
  assert.equal(grp.querySelectorAll('button').length, 6);
  click(inDialog('gov.regions.0.level.moderate'));
  assert.deepEqual(inDialog('gov.regions.0.level').querySelectorAll('button').map((b) => b.classList.contains('fill')), [true, true, true, true, false, false]);
  await wait(700);
  assert.deepEqual(gov().regions, [{ name: 'Kuzey', level: 'moderate' }]);
  fire(inDialog('gov.regions.0.level'), 'keydown', { key: 'ArrowRight' });
  click(inDialog('gov.regions.0.level.high'));
  await wait(700);
  assert.deepEqual(gov().regions, [{ name: 'Kuzey' }]);
});

test('3.3, 3.4: Durum ekrani adimlayicisi birimli (spinbutton birim cipi), egilim "önce %10 (+2,5 puan)", oran sifir merkezli', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { gdp: 5e8, inflation: 12.5, gdpGrowth: -2 }, welfare: { stability: 'high' } } });
  S.govs.BWA.prev = { 'econ.inflation': 10 };
  sync();
  GD.openGovDialog('BWA');
  const sv = inDialog('gov.val.econ.inflation');
  assert.equal(sv.getAttribute('role'), 'spinbutton');
  assert.equal(sv.textContent, '%/yıl');
  assert.equal(sv.getAttribute('aria-valuetext'), '12,5 yüzde, yıllık');
  assert.match(box().querySelector('[data-stat="inflation"] .gov-trend').textContent, /önce %10 \(\+2,5 puan\)/);
  assert.match(box().querySelector('[data-stat="gdp"]').getAttribute('aria-label'), /^GSYİH: 500\sMn Pula \/yıl/);
  fire(sv, 'keydown', { key: 'ArrowUp' });
  assert.equal(document.activeElement, inDialog('gov.val.econ.inflation'));
  click(inDialog('gov.val.econ.inflation'));
  assert.ok(inDialog('gov.exact.econ.inflation'), 'birime dokunmak kalemi acar');
  click(inDialog('gov.tile.growth'));
  const growth = box().querySelectorAll('.gov-mrow').find((n) => n.dataset.row === 'econ.gdpGrowth');
  const c = growth.querySelector('.gov-bar-center');
  assert.ok(c && c.classList.contains('neg'), 'eksi buyume sola');
  assert.equal(c.querySelector('i').style.width, '2%');
  await wait(700);
  assert.equal(gov().econ.inflation, 13);
});

test('13, 7.7: delege ve yan panel: adimlayici, cip, bolme tutamaci ve kutu yok; birim salt okunur satirda gorunur', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { gdp: 5e8, inflation: 4, population: 2e6, foreignOwnership: 20 }, welfare: { stability: 'high' }, people: { age0to14: 30, age15to64: 60, age65plus: 10 }, health: { doctors: 12 } } });
  viewer = A.profile.id;
  sync();
  const sec = GC.govSection('BWA', h);
  assert.equal(sec.querySelectorAll('.gov-stepper, .gov-chip, .gov-split-knob').length, 0);
  click(field(sec, 'gov.open'));
  for (const sel of ['.gov-stepper', '.gov-chip', '.gov-split-knob', '.gov-step', 'input', '.gov-missing']) assert.equal(box().querySelectorAll(sel).length, 0, sel);
  click(inDialog('gov.tab.econ'));
  assert.equal(box().querySelectorAll('input, .gov-chip').length, 0);
  assert.match(box().textContent, /%4 \/yıl/);
  assert.match(box().textContent, /2\sMn kişi/);
  click(inDialog('gov.tab.welfare'));
  assert.match(box().textContent, /12 \/ 10 bin kişi/);
});

// ---------------------------------------------------------------- kaynak bekcileri

test('kaynak: yeni dosyalar LF, em dash yok, her t( iki dilli, EN tek tirnakli dizgide kesme isareti yok; telefon 44 px', () => {
  for (const f of ['public/js/gov-stepper.js', 'shared/gov-units.js', 'public/js/gov-dialog.js', 'public/js/gov-model.js', 'public/css/gov.css']) {
    const src = read(f);
    assert.equal(src.includes('—'), false, `${f}: em dash`);
    assert.equal(src.includes('\r'), false, `${f}: LF`);
    if (!f.endsWith('.js')) continue;
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) assert.equal(m[2], ',', `${f}: tek dilli t('${m[1]}')`);
    for (const m of src.matchAll(/\bt\(\s*(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")\s*,\s*'((?:[^'\\]|\\.)*)'/g)) assert.doesNotMatch(m[1], /\\'/, `${f}: EN kesme isareti ${m[1]}`);
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'/g)) {
      assert.doesNotMatch(`${m[1]} ${m[2]}`, /fact[iıİI]on/iu, `${f}: yasak kok`);
      assert.doesNotMatch(m[2], /\b[Rr]ounds?\b/, `${f}: round`);
      assert.doesNotMatch(m[1], /(^|[^\p{L}])[Tt]ur(lar)?(ı|u|da|dan|a)?(?![\p{L}])/u, `${f}: tur`);
    }
  }
  // birim tablosunun etiketleri iki dilli ({ label, labelEn })
  for (const m of read('shared/gov-units.js').matchAll(/\bL\('((?:[^'\\]|\\.)*)',\s*'((?:[^'\\]|\\.)*)'\)/g)) assert.ok(m[1] && m[2], m[0]);
  const css = read('public/css/gov.css');
  const phone = css.slice(css.indexOf('/* ---------------------------------------------------------------- telefon'), css.indexOf("/* ---------------------------------------------------------------- Excel'den alma"));
  assert.match(phone, /\.gov-chip, \.gov-sv \{ min-height: 44px; \}/, 'cipler 44 px');
  assert.match(phone, /\.gov-split-knob::before \{ inset: -6px -12px; \}/, 'tutamac 44 px dokunma alani');
  assert.match(phone, /\.gov-step \{ width: 44px; height: 44px; \}/);
  assert.match(css, /\.gov-stepper \{ flex-wrap: wrap;/, 'dar ekranda sarar, yana tasmaz');
});
