// Nomos: kurgusal Model BM kriz haritasi. SPEC-v37 1.1 (arayuz), 1.4, 3.1-3.9: oyun gibi ulke durumu ekrani. Ilk ekran Durum
// (sekme seridi yok), dort manset kadrani, en cok uc uyari, grup karolari, yon tablosu ve renk sinifi, egilim oku (prev), Kriz
// Masasinin adimlayicilari (writeField yolu, 600 ms birlesme), delege salt okunur, bos durum, "Tüm veriler" ve "..." icinde
// Excel'den al. GERCEK sunucu kurallariyla (server/ops.js applyOp); sahte olan yalniz soket ve sayfadir (v25-komutanlik-ortak.js
// sahnesi). Rakamlar komitenin kendi senaryosudur. Zararsiz egitim yazilimi testi.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const GC = await import('../../public/js/panels/gov-card.js');
const M = await import('../../public/js/gov-model.js');
const { GOV_FIELDS, LEVEL_KEYS } = await import('../../shared/gov.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

GD.setGovNames({ nameOf: (c) => ({ BWA: 'Botsvana', ZAF: 'Güney Afrika' }[c] || c), choices: () => [] });

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let viewer = null; // null: Kriz Masasi
let L = '';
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
const click = (n) => { assert.ok(n, 'dugum yok'); fire(n, 'click'); };
const dial = (root, key) => root.querySelector(`[data-stat="${key}"]`);
const dialKeys = (root) => root.querySelectorAll('.gov-dial').map((n) => n.dataset.stat);
const closeAll = async () => { GD.closeGovDialog(); await wait(5); modalRoot.replaceChildren(); };
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

beforeEach(async () => {
  await closeAll();
  viewer = null;
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  L = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  A = act('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'ukuzey', password: 'Cok-Gizli-9173' }, faction: {} });
  store.reset();
  sync();
  store.setConnected(true);
  store.setTool('select');
  store.activeLayerId = L;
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

// ---------------------------------------------------------------- saf model

test('3.3: yon tablosu: her alanin yonu tek tabloda; her derece alani iyi ya da kotu; yolsuzluk kotu, istikrar iyi', () => {
  for (const sec of ['econ', 'welfare', 'health', 'people']) {
    for (const f of GOV_FIELDS[sec]) {
      const k = `${sec}.${f.key}`;
      assert.ok(['good', 'bad', 'neutral'].includes(M.FIELD_DIRECTION[k]), `yon tanimli: ${k}`);
      if (f.type === 'level') assert.notEqual(M.FIELD_DIRECTION[k], 'neutral', `derece alani yonlu: ${k}`);
    }
  }
  assert.equal(M.fieldDirection('welfare', 'corruption'), 'bad');
  assert.equal(M.fieldDirection('welfare', 'stability'), 'good');
  assert.equal(M.fieldDirection('health', 'epidemicRisk'), 'bad');
  assert.equal(M.fieldDirection('econ', 'inflation'), 'bad');
  assert.equal(M.fieldDirection('people', 'age0to14'), 'neutral');
  // ton yone gore: ayni derece iki yonde ters
  assert.equal(M.fieldTone('welfare', 'stability', 'veryHigh'), 'good');
  assert.equal(M.fieldTone('welfare', 'corruption', 'veryHigh'), 'bad');
  assert.equal(M.fieldTone('welfare', 'corruption', 'none'), 'good');
  assert.equal(M.fieldTone('welfare', 'stability', 'low'), 'warn');
  assert.equal(M.fieldTone('econ', 'inflation', 40), 'bad');
  assert.equal(M.fieldTone('econ', 'inflation', 3), 'good');
  assert.equal(M.fieldTone('econ', 'population', 5), 'neutral', 'notr alan gri');
  assert.equal(M.toneText('good'), 'iyi');
  assert.equal(M.toneText('bad'), 'risk');
  assert.equal(M.toneText('neutral'), '');
});

test('3.2: ekonomi gruplari butun econ alanlarini tam bir kez kapsar; karo modeli bos grupta null, en zayif alan', () => {
  const keys = M.ECON_GROUPS.flatMap((g) => g.keys);
  assert.deepEqual([...keys].sort(), GOV_FIELDS.econ.map((f) => f.key).sort());
  assert.equal(new Set(M.STATUS_GROUPS.map((g) => g.key)).size, M.STATUS_GROUPS.length, 'grup anahtarlari tekil');
  assert.deepEqual(M.ECON_GROUPS.map((g) => g.label), ['Kasa, ücret ve mülkiyet', 'Büyüme ve fiyatlar', 'Ticaret', 'Borç', 'Nüfus ve iş gücü']);
  const infra = M.STATUS_GROUPS.find((g) => g.key === 'infra');
  assert.equal(M.groupStatus(infra, {}), null, 'bos grup cizilmez');
  const gs = M.groupStatus(infra, { rail: 'inadequate', water: 'high', portAccess: 'veryHigh' });
  assert.deepEqual(gs.fields.map((x) => x.key), ['portAccess', 'rail', 'water'], 'grup sirasi');
  assert.equal(gs.weakest.key, 'rail');
  assert.equal(gs.tone, 'warn');
  assert.equal(M.groupOfField('welfare', 'corruption').key, 'crime');
});

test('3.5: adim: derecede bir basamak, yuzdede 0,5 puan, parada %5 yuvarlanmis; metin ve sinirda adim yok', () => {
  assert.equal(M.stepValue('level', 'moderate', 1), 'high');
  assert.equal(M.stepValue('level', 'moderate', -1), 'low');
  assert.equal(M.stepValue('level', 'veryHigh', 1), undefined, 'ust sinir');
  assert.equal(M.stepValue('level', 'none', -1), undefined, 'alt sinir');
  assert.equal(M.stepValue('percent', 12, 1), 12.5);
  assert.equal(M.stepValue('percent', 0.2, -1), -0.3, 'yuzde eksiye inebilir (buyume)');
  assert.equal(M.stepValue('money', 12000000, 1), 12600000);
  assert.equal(M.stepValue('money', 4321, -1), 4121, '%5 = 216 -> 200');
  assert.equal(M.stepValue('count', 10, -1), 9, 'en az 1');
  assert.equal(M.stepValue('count', 0, -1), undefined, 'kisi eksiye inmez');
  assert.equal(M.stepValue('number', 2.3, 1), 2.4);
  assert.equal(M.stepValue('money', '8-12 Mn', 1), undefined, 'metin olarak saklanan sayida adim yok');
  assert.equal(M.canStep('money', '8-12 Mn'), false);
  assert.equal(M.canStep('text', 'x'), false);
  assert.equal(M.canStep('level', undefined), false);
});

test('3.4: egilim: prev ile yon ve iyi/kotu; prev yoksa ya da ayniysa yok; metin degerde ok yok', () => {
  const prev = { 'welfare.stability': 'moderate', 'welfare.corruption': 'low', 'econ.gdp': 100, 'econ.inflation': 5 };
  assert.deepEqual(M.trendOf(prev, 'welfare', 'stability', 'high'), { dir: 'up', from: 'moderate', better: true });
  assert.deepEqual(M.trendOf(prev, 'welfare', 'corruption', 'high'), { dir: 'up', from: 'low', better: false }, 'yolsuzluk artti: kotu');
  assert.deepEqual(M.trendOf(prev, 'econ', 'inflation', 3), { dir: 'down', from: 5, better: true });
  assert.equal(M.trendOf(prev, 'welfare', 'stability', 'moderate'), null, 'ayni deger');
  assert.equal(M.trendOf(prev, 'welfare', 'education', 'high'), null, 'prev yok');
  assert.equal(M.trendOf(null, 'welfare', 'stability', 'high'), null, 'eski kayit: prev yok');
  assert.equal(M.trendOf(prev, 'econ', 'gdp', '8-12 Mn').dir, null, 'metne donmus deger: ok yok');
  assert.equal(M.trendText(GOV_FIELDS.welfare.find((f) => f.key === 'stability'), M.trendOf(prev, 'welfare', 'stability', 'high')), 'önce Orta');
});

test('3.2: kadranlar bos olani cizmez; issizlik orani yoksa enflasyon; uyarilar sirali (kasa, istikrar, tesis, oteki)', () => {
  assert.deepEqual(M.headlineDials({}, M.summaryOf({})).map((d) => d.key), [], 'bos kart: kadran yok');
  const sum1 = M.summaryOf({ welfare: { stability: 'high' }, econ: { inflation: 8 } });
  assert.deepEqual(M.headlineDials({ welfare: { stability: 'high' }, econ: { inflation: 8 } }, sum1).map((d) => d.key), ['stability', 'inflation']);
  const card = { econ: { budget: 100, gdp: 5, inflation: 8, laborForce: 100, unemployed: 20, gdpGrowth: -1 }, welfare: { stability: 'none', corruption: 'veryHigh' } };
  const sum = { ...M.summaryOf(card), monthly: -50 };
  const dials = M.headlineDials(card, sum);
  assert.deepEqual(dials.map((d) => d.key), ['budget', 'stability', 'gdp', 'unemployment'], 'issizlik orani dolu: enflasyon yerine');
  assert.equal(dials[0].sub.dir, 'down');
  assert.equal(dials[0].tone, 'bad', '2 ayda biter');
  assert.equal(dials[2].sub.dir, 'down', 'buyume eksi');
  const w = M.statusWarnings(card, sum, [{ id: 'i1', title: 'Liman', condition: 'damaged' }, { id: 'i2', title: 'Maden', condition: 'ok' }]);
  assert.deepEqual(w.map((x) => x.text), ['Kasa 2 ayda biter', 'Genel istikrar: Yok', 'Liman hasarlı: gelir ve etki yarıda', 'Yolsuzluk: Çok yüksek']);
  assert.equal(w[2].itemId, 'i1');
  assert.equal(w[3].group, 'crime');
  assert.equal(M.runwayMonths(100, 10), null, 'artida bitmez');
  assert.equal(M.runwayMonths(-5, -10), 0, 'kasa bos');
});

// ---------------------------------------------------------------- Durum ekrani

test('3.1, 3.2: ilk ekran Durum (sekme seridi yok), ad "Ülke durumu", serit ve ad, 4 kadran; bos kadran cizilmez; Tüm veriler sekmeleri acar', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 12000000, gdp: 900000000, gdpGrowth: 2.5, inflation: 7 }, welfare: { stability: 'high' } } });
  act('country:update', { code: 'BWA', patch: { style: { color: '#2563eb' } } });
  sync();
  GD.openGovDialog('BWA');
  assert.equal(box().querySelectorAll('[role="tab"]').length, 0, 'sekme seridi yok');
  assert.equal(box().querySelector('.gov-nav').hidden, true);
  assert.equal(box().querySelector('.modal-head h3').textContent, 'Ülke durumu');
  assert.equal(box().querySelector('.gov-head-name').textContent, 'Botsvana');
  const stripe = box().querySelector('.gov-stripe');
  assert.ok(stripe.style.background === '#2563eb' || stripe.classList.contains('plain'), 'harita rengi serit (renk yoksa notr)');
  assert.deepEqual(dialKeys(box()), ['budget', 'stability', 'gdp', 'inflation']);
  assert.match(dial(box(), 'budget').querySelector('.gov-dial-val').textContent, /^12\sMn Pula$/);
  assert.match(dial(box(), 'gdp').querySelector('.gov-dial-sub').textContent, /büyüme %2,5/);
  assert.equal(dial(box(), 'stability').querySelector('.gov-dial-val').textContent, 'Yüksek');
  // tablo simgesi ve "sheet" yok; Tüm veriler sekmeleri
  assert.doesNotMatch(box().textContent, /Hükümet kartı|Government sheet/);
  const links = box().querySelectorAll('.gov-all-link').map((n) => n.dataset.field);
  assert.deepEqual(links, ['gov.tab.econ', 'gov.tab.welfare', 'gov.tab.politics', 'gov.tab.events', 'gov.tab.settings']);
  click(inDialog('gov.tab.welfare'));
  assert.equal(box().querySelector('.gov-nav').hidden, false);
  assert.deepEqual(box().querySelectorAll('[role="tab"]').map((n) => n.dataset.tab), ['econ', 'welfare', 'politics', 'events', 'settings']);
  assert.equal(box().querySelector('[role="tab"][aria-selected="true"]').dataset.tab, 'welfare');
  // eski data-field sozlesmesi Tüm veriler icinde
  assert.equal(inDialog('gov.welfare.stability.high').getAttribute('aria-pressed'), 'true');
  click(inDialog('gov.tab.summary'));
  assert.equal(box().querySelectorAll('[role="tab"]').length, 0, 'Durum ekranina donus');
  await closeAll();
  // bos kadran cizilmez; kasa masada hep durur (SPEC-v46 Y6)
  act('gov:update', { id: 'ZAF', patch: { welfare: { stability: 'low' } } });
  sync();
  GD.openGovDialog('ZAF');
  assert.deepEqual(dialKeys(box()), ['budget', 'stability']);
  assert.match(box().querySelector('[data-stat="budget"]').textContent, /Girilmedi/);
});

test('3.3: renk sinifi yone gore (iyi yesil, kotu kirmizi, notr gri) ve her zaman yazi; uyari en cok 3 ve "+n uyarı"; uyari karoyu acar', async () => {
  act('gov:update', {
    id: 'BWA', patch: {
      currency: 'Pula', econ: { budget: 1000, population: 2000000 }, baseExpense: 500,
      welfare: { stability: 'none', corruption: 'veryHigh', drugTrafficking: 'high', education: 'veryHigh' }, health: { epidemicRisk: 'veryHigh' },
    },
  });
  sync();
  GD.openGovDialog('BWA');
  const st = dial(box(), 'stability');
  assert.ok(st.classList.contains('tone-bad'));
  assert.ok(st.querySelector('.gov-m6').classList.contains('tone-bad'));
  assert.equal(st.querySelector('.gov-tone').textContent, 'risk', 'renk tek basina kalmaz');
  assert.match(st.getAttribute('aria-label'), /İstikrar: Yok.*risk/);
  // uyarilar: kasa, istikrar, uyusturucu, yolsuzluk, salgin = 5; ilk 3 ve "+2 uyarı"
  const alerts = () => box().querySelectorAll('.gov-alert-text').map((n) => n.textContent);
  assert.deepEqual(alerts(), ['Kasa 2 ayda biter', 'Genel istikrar: Yok', 'Uyuşturucu kaçakçılığı: Yüksek']); // uyari derecenin gercek adini yazar
  assert.equal(inDialog('gov.alert.more').textContent, '+2 uyarı');
  click(inDialog('gov.alert.more'));
  assert.equal(alerts().length, 5, 'yerinde uzadi');
  assert.equal(inDialog('gov.alert.more'), null);
  // karolar: dokununca acilir; icinde alanlar yone gore
  const crime = box().querySelector('[data-part="tile.crime"]');
  assert.equal(crime.open, false);
  assert.match(crime.querySelector('.gov-tile-weak').textContent, /^en zayıf: Yolsuzluk$/);
  click(inDialog('gov.alert.welfare.drugTrafficking'));
  const crime2 = box().querySelector('[data-part="tile.crime"]');
  assert.equal(crime2.open, true, 'uyari karoyu acar');
  assert.equal(document.activeElement, inDialog('gov.tile.crime'), 'odak karonun basliginda');
  const rowOf = (k) => box().querySelectorAll('.gov-mrow').find((n) => n.dataset.row === k);
  assert.ok(rowOf('welfare.corruption').classList.contains('tone-bad'));
  assert.ok(box().querySelector('[data-part="tile.social"]').querySelectorAll('.gov-mrow')[0].classList.contains('tone-good'), 'egitim cok yuksek: iyi');
  const pop = box().querySelector('[data-part="tile.labour"]').querySelectorAll('.gov-mrow')[0];
  assert.ok(pop.classList.contains('tone-neutral'), 'nufus notr');
  assert.equal(pop.querySelector('.gov-tone'), null, 'notrde ton yazisi yok');
  // bos grup karosu yok
  assert.equal(box().querySelector('[data-part="tile.infra"]'), null);
  assert.equal(box().querySelector('[data-part="tile.trade"]'), null);
});

test('3.4: prev varsa ok ve "önce X" (iyi yonde yesil, kotu yonde kirmizi); prev yoksa ok yok', async () => {
  act('gov:update', { id: 'BWA', patch: { econ: { inflation: 9 }, welfare: { stability: 'high', corruption: 'high', education: 'moderate' } } });
  sync();
  GD.openGovDialog('BWA');
  assert.equal(box().querySelectorAll('.gov-trend').length, 0, 'eski kayit: prev yok, ok yok');
  await closeAll();
  S.govs.BWA.prev = { 'welfare.stability': 'moderate', 'welfare.corruption': 'low', 'econ.inflation': 12 };
  sync();
  GD.openGovDialog('BWA');
  const t1 = dial(box(), 'stability').querySelector('.gov-trend');
  assert.match(t1.textContent, /önce Orta/);
  assert.equal(t1.querySelector('.gov-arrow').textContent, '▲');
  assert.ok(t1.querySelector('.gov-arrow').classList.contains('tone-good'));
  assert.equal(t1.getAttribute('aria-hidden'), 'true', 'egilim gorsel; okunan metin kadranin adinda (D18)');
  assert.match(dial(box(), 'stability').getAttribute('aria-label'), /, yükseldi, önce Orta$/);
  const t2 = dial(box(), 'inflation').querySelector('.gov-trend');
  assert.equal(t2.querySelector('.gov-arrow').textContent, '▼');
  assert.ok(t2.querySelector('.gov-arrow').classList.contains('tone-good'), 'enflasyon dustu: iyi');
  assert.match(t2.textContent, /önce %12/);
  const corr = box().querySelectorAll('.gov-mrow').find((n) => n.dataset.row === 'welfare.corruption');
  assert.ok(corr.querySelector('.gov-arrow').classList.contains('tone-bad'), 'yolsuzluk artti: kotu');
  const edu = box().querySelectorAll('.gov-mrow').find((n) => n.dataset.row === 'welfare.education');
  assert.equal(edu.querySelector('.gov-trend'), null, 'prev olmayan alanda ok yok');
});

test('3.5: adimlayici bir basamak yazar (writeField yolu, 600 ms birlesme, bolum basina tek gov:update); ekran hemen guncellenir', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 12000000 }, welfare: { stability: 'moderate', corruption: 'high' } } });
  sync();
  GD.openGovDialog('BWA');
  net.sent.length = 0;
  click(inDialog('gov.step.welfare.stability.up'));
  assert.equal(dial(box(), 'stability').querySelector('.gov-dial-val').textContent, 'Yüksek', 'ekran hemen');
  assert.equal(document.activeElement, inDialog('gov.step.welfare.stability.up'), 'odak ayni dugmede');
  click(inDialog('gov.step.welfare.stability.up'));
  assert.equal(inDialog('gov.step.welfare.stability.up').disabled, true, 'Cok yuksekte ust sinir');
  assert.equal(ops().length, 0, 'yazim beklemede');
  // ayni bolumde karo adimlayicisi da ayni yazima girer
  click(inDialog('gov.tile.crime'));
  click(inDialog('gov.row.step.welfare.corruption.down'));
  click(inDialog('gov.step.econ.budget.up'));
  assert.match(dial(box(), 'budget').querySelector('.gov-dial-val').textContent, /^12,6\sMn Pula$/);
  await wait(700);
  const sent = ops();
  assert.equal(sent.length, 2, 'bolum basina tek gov:update');
  assert.deepEqual(sent.find((x) => 'welfare.stability' in x.set), { kind: 'gov:update', id: 'BWA', set: { 'welfare.stability': 'veryHigh', 'welfare.corruption': 'moderate' } }); // SPEC-v40 BR-01: yalniz degisen alan gider
  assert.deepEqual(sent.find((x) => 'econ.budget' in x.set), { kind: 'gov:update', id: 'BWA', set: { 'econ.budget': 12600000 } });
  assert.equal(gov().welfare.stability, 'veryHigh');
  assert.equal(gov().econ.budget, 12600000);
  // baglanti yokken adimlayici pasif (yazim dugmesi)
  store.setConnected(false);
  assert.equal(inDialog('gov.step.welfare.stability.down').disabled, true);
  store.setConnected(true);
});

test('3.5: metin olarak saklanan sayida adimlayici yok, kalem kesin sayi kutusunu acar ve writeField ile yazar', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { gdp: '8-12 Mn', inflation: 6 } } });
  sync();
  GD.openGovDialog('BWA');
  net.sent.length = 0;
  const g = dial(box(), 'gdp');
  assert.equal(g.querySelector('.gov-step:not(.gov-pen)'), null, 'metin deger: adimlayici yok');
  assert.ok(inDialog('gov.edit.econ.gdp'), 'kalem var');
  assert.ok(inDialog('gov.step.econ.inflation.up'), 'sayi degerde adimlayici var');
  click(inDialog('gov.edit.econ.gdp'));
  const exact = inDialog('gov.exact.econ.gdp');
  assert.equal(document.activeElement, exact, 'odak kutuda');
  assert.equal(exact.value, '8-12 Mn');
  exact.value = '20 Mn';
  fire(exact, 'input');
  fire(exact, 'keydown', { key: 'Enter' });
  await wait(5);
  assert.deepEqual(ops(), [{ kind: 'gov:update', id: 'BWA', set: { 'econ.gdp': 20000000 } }]); // SPEC-v40 BR-01: yalniz degisen alan gider
  assert.equal(gov().econ.gdp, 20000000);
});

test('3.7, 1.1: delege ayni Durum ekranini salt okunur gorur: adimlayici, kalem, "...", satir duzenleyici izi, "girilmedi" ve doluluk sayaci yok', async () => {
  act('gov:update', {
    id: 'BWA', patch: {
      currency: 'Pula', econ: { budget: 5000, gdp: 900 }, welfare: { stability: 'high', rail: 'low', water: 'moderate' },
      cabinet: [{ role: 'Başkan', name: 'K. M.' }, { role: 'Bakan', name: 'L.' }],
    },
  });
  viewer = A.profile.id;
  sync();
  const sec = GC.govSection('BWA', h);
  assert.match(sec.querySelector('.insp-more-title').textContent, /^Ülke durumu$/);
  assert.deepEqual(dialKeys(sec), ['budget', 'stability', 'gdp'], 'yan panel: ayni kadranlar');
  click(field(sec, 'gov.open'));
  assert.equal(box().querySelectorAll('[role="tab"]').length, 0);
  assert.ok(box().querySelectorAll('.gov-dial').length >= 3);
  for (const sel of ['.gov-step', '.gov-pen', '.gov-more', 'input', 'select', 'textarea', '[data-wkey]']) assert.equal(box().querySelectorAll(sel).length, 0, sel);
  assert.doesNotMatch(box().textContent, /girilmedi|satır|\d+\/\d+|Excel/);
  click(inDialog('gov.tab.politics'));
  assert.equal(box().querySelectorAll('.gov-row').filter((n) => n.getAttribute('aria-label')).length, 0, '"1. satır" yok');
  assert.equal(box().querySelectorAll('.gov-icon-btn').length, 0, 'yukari/asagi/sil yok');
  assert.match(box().textContent, /Başkan/);
  click(inDialog('gov.tab.welfare'));
  assert.doesNotMatch(box().textContent, /girilmedi|\d+\/\d+/, 'Toplum: doluluk sayaci yok');
  assert.equal(inDialog('gov.welfare.education'), null, 'bos alan yok');
});

test('1.4, 3.8: kart yoksa delegeye bos durum; Kriz Masasina olusturma; yan panelde serit, kadranlar, uyarilar ve "Ülke durumunu aç"', async () => {
  viewer = A.profile.id;
  sync();
  const empty = GC.govSection('ZAF', h);
  assert.equal(empty.querySelector('.gov-empty-text').textContent, 'Kriz Masası bu ülke için henüz durum girmedi.');
  viewer = null;
  sync();
  const made = GC.govSection('ZAF', h);
  assert.match(field(made, 'gov.create').textContent, /^Ülke durumunu oluştur$/);
  assert.doesNotMatch(made.textContent, /yalnız Kriz Masası/);
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 100 }, baseExpense: 60, welfare: { stability: 'inadequate', corruption: 'veryHigh', rail: 'none' }, delegation: { profiles: [A.profile.id], groups: [] } } });
  sync();
  const sec = GC.govSection('BWA', h);
  assert.ok(sec.querySelector('.gov-stripe'), 'serit');
  assert.match(sec.querySelector('.gov-head-del').textContent, /^Delegasyon: /);
  assert.ok(sec.querySelector('.gov-dials').classList.contains('compact'), '2x2');
  assert.equal(sec.querySelectorAll('.gov-alert').length, 3, 'en cok uc uyari');
  assert.ok(field(sec, 'gov.alert.more'));
  assert.equal(sec.querySelectorAll('.gov-step').length, 0, 'yan panel salt okunur');
  // sira: kadranlar, uyarilar, sonra "Ülke durumunu aç"
  const order = sec.all().map((n) => (n.classList.contains('gov-dial') ? 'dial' : n.classList.contains('gov-alert') ? 'alert' : n.dataset.field === 'gov.open' ? 'open' : '')).filter(Boolean);
  assert.ok(order.lastIndexOf('dial') < order.indexOf('alert') && order.lastIndexOf('alert') < order.indexOf('open'), order.join(','));
  // uyari pencereyi o karo acik ve odakli acar
  assert.deepEqual(sec.querySelectorAll('.gov-alert').map((n) => n.dataset.field), ['gov.alert.treasury', 'gov.alert.welfare.stability', 'gov.alert.welfare.rail']);
  click(field(sec, 'gov.alert.welfare.rail'));
  await wait(5);
  assert.equal(box().querySelector('[data-part="tile.infra"]').open, true);
  assert.equal(document.activeElement, inDialog('gov.tile.infra'));
  assert.equal(box().querySelector('[data-part="tile.infra"]').scrolledIntoView, 1, 'karo gorunur alana');
  await closeAll();
  // delegasyon: kasa kadraninda aylik net "görünen" (yalniz gordugu tesisler; SPEC-v35 S-3)
  viewer = A.profile.id;
  sync();
  const own = GC.govSection('BWA', h);
  assert.match(dial(own, 'budget').getAttribute('aria-label'), /Aylık net: ayda -60 Pula/);
  assert.match(own.querySelector('.gov-head-del').textContent, /^Sizin delegasyonunuz$/);
});

test('1.1, 3.2: Kriz Masasi: "Kartı kimler görür?" yok; Excel\'den al yalniz "..." icinde; kasa defteri "..." icinden', async () => {
  act('session:update', { patch: { settings: { gameDate: '1975-03-01' } } });
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 1000 }, welfare: { stability: 'moderate' } } });
  sync();
  GD.openGovDialog('BWA');
  const imports = box().querySelectorAll('[data-field="gov.import"]');
  assert.equal(imports.length, 1);
  assert.ok(imports[0].closest('.gov-more'), 'Excel\'den al "..." icinde');
  assert.equal(imports[0].closest('.gov-more').dataset.field, 'gov.more');
  click(field(inDialog('gov.more'), 'gov.ledgerOpen'));
  assert.equal(box().querySelector('[role="tab"][aria-selected="true"]').dataset.tab, 'econ');
  assert.equal(box().querySelector('[data-part="ledger"]').open, true, 'kasa defteri acik');
  click(inDialog('gov.tab.settings'));
  assert.equal(inDialog('gov.visibility.mode'), null);
  assert.equal(inDialog('gov.import'), null, 'Ayarlar\'da yok');
  assert.doesNotMatch(box().textContent, /Kartı kimler görür|Who can see the sheet/);
  assert.ok(inDialog('gov.secret.econ') && inDialog('gov.reset'), 'gizli bolumler ve sil kalir');
  await closeAll();
  // kart yokken hazir profiller (SPEC-v38 kisim 2.2): Excel'den al profil kartlarinin altinda gorunur kucuk yol; "Boş başla" Tüm
  // veriler'e (Ekonomi) gider
  GD.openGovDialog('ZAF');
  assert.match(box().textContent, /Bu ülke nasıl başlasın\?/);
  assert.ok(field(box(), 'gov.import').closest('.gov-start-alt'));
  click(inDialog('gov.blank'));
  assert.equal(box().querySelector('[role="tab"][aria-selected="true"]').dataset.tab, 'econ', 'Tüm veriler: Ekonomi');
});

// ---------------------------------------------------------------- v37 inceleme duzeltmeleri (docs/denetim/v37-2026-12-15)

const markerAt = (more = {}) => act('item:create', {
  item: { type: 'marker', layerId: L, title: 'Kurum', icon: { key: 'zm:government' }, geometry: { type: 'Point', coordinates: [25.9, -24.6] }, ...more },
}).item.id;
const rowIn = (root, k) => root.querySelectorAll('.gov-mrow').find((n) => n.dataset.row === k);

test('D1: delegasyonda egilim gosterilen etkin degerle karsilastirilir (etkili kartta ok yonu dogru)', async () => {
  act('gov:update', { id: 'BWA', patch: { welfare: { stability: 'low' }, delegation: { profiles: [A.profile.id], groups: [] } } });
  markerAt({ economy: { kind: 'institution', owner: 'BWA', effects: [{ section: 'welfare', key: 'stability', amount: 2 }] } });
  act('gov:update', { id: 'BWA', patch: { welfare: { stability: 'moderate' } } });
  assert.equal(gov().prev['welfare.stability'], 'low', 'Kriz Masasi ham prev');
  viewer = A.profile.id;
  sync();
  GD.openGovDialog('BWA');
  const d = dial(box(), 'stability');
  assert.equal(d.querySelector('.gov-dial-val').textContent, 'Çok yüksek', 'delegasyon etkin degeri gorur (Orta +2)');
  const tr = d.querySelector('.gov-trend');
  assert.ok(tr, 'ok cizilir');
  assert.equal(tr.querySelector('.gov-arrow').textContent, '▲', 'Yuksek -> Cok yuksek: yukari (taban Orta ile karsilastirilsaydi asagi)');
  assert.ok(tr.querySelector('.gov-arrow').classList.contains('tone-good'));
  assert.match(tr.textContent, /önce Yüksek/);
  assert.match(d.getAttribute('aria-label'), /yükseldi, önce Yüksek/);
  // karo satiri da ayni olcekte
  const row = rowIn(box(), 'welfare.stability');
  assert.equal(row.querySelector('.gov-arrow').textContent, '▲');
});

test('D2: adimlayici degeri tiklama aninda taslaktan hesaplar; kalemle yazilan degerden sonra + dogru basamaktan devam eder', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 10000000 } } });
  sync();
  GD.openGovDialog('BWA');
  net.sent.length = 0;
  click(inDialog('gov.edit.econ.budget'));
  const exact = inDialog('gov.exact.econ.budget');
  // SPEC-v39 3.3 (bilincli degisiklik): kalem buyukluge gore secili olcekle (Mn) acilir; kutu "10" gosterir, "50" = 50 Mn
  assert.equal(exact.value, '10');
  assert.equal(inDialog('gov.scale.econ.budget.M').getAttribute('aria-pressed'), 'true');
  exact.value = '50';
  fire(exact, 'input');
  // SPEC-v39 Asama 4 (bilincli degisiklik): "+"ya basmak once kutudan cikar (yazilir); dugme 10 Mn ile cizilmis kalir
  exact.blur();
  fire(exact.closest('.gov-exact'), 'focusout', { relatedTarget: null });
  click(inDialog('gov.step.econ.budget.up'));
  await wait(700);
  assert.equal(gov().econ.budget, 53000000, '50 Mn + %5 (3 Mn); eski cizimdeki 10,5 Mn degil');
  assert.match(dial(box(), 'budget').querySelector('.gov-dial-val').textContent, /^53\sMn Pula$/);
});

test('D3: eksi kasa risk ve uyari; kasa tonu uyari esigiyle ayni (12 ay ve ustu iyi, 3-12 dikkat, 3 alti risk)', () => {
  const tone = (budget, monthly) => M.headlineDials({ econ: { budget } }, { ...M.summaryOf({ econ: { budget } }), monthly }).find((d) => d.key === 'budget').tone;
  assert.equal(tone(-2000000, 0), 'bad', 'eksi kasa, net 0: risk (eskiden iyi)');
  assert.equal(tone(-50000000, 100), 'bad', 'eksi kasa, net arti: yine risk');
  assert.equal(tone(-5, null), 'bad', 'net bilinmeyen izleyicide de eksi kasa risk');
  assert.equal(tone(500000000, -1000000), 'good', '500 ay: iyi (eskiden dikkat)');
  assert.equal(tone(12, -1), 'good', '12 ay: iyi');
  assert.equal(tone(11, -1), 'warn', '11 ay: dikkat');
  assert.equal(tone(3, -1), 'warn', '3 ay: dikkat');
  assert.equal(tone(2, -1), 'bad', '2 ay: risk');
  assert.equal(tone(100, 0), 'good');
  assert.equal(tone(100, null), 'neutral', 'net bilinmiyor, kasa arti: notr');
  const card = { currency: 'Pula', updatedAt: 1, econ: { budget: -2000000 } }; // kendi delegasyonu: tam tutar (oteki izleyicide "~", SPEC-v46 O5)
  const w = M.statusWarnings(card, { ...M.summaryOf(card), monthly: 0 });
  assert.equal(w.length, 1);
  assert.equal(w[0].key, 'treasury');
  assert.equal(w[0].tone, 'bad');
  assert.match(w[0].text, /^Kasa eksi: -2\sMn Pula$/);
  assert.deepEqual(M.statusWarnings({ econ: { budget: 500 } }, { ...M.summaryOf({ econ: { budget: 500 } }), monthly: -1 }), [], '500 ay: uyari yok, ton iyi');
});

test('D4: ayni alan kadranda ve karoda ayri adla; karodaki dugmede odak karoda kalir, kalem kutusu tek yerde; sinirda odak oteki dugmeye', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 1000 }, welfare: { stability: 'high' } } });
  sync();
  GD.openGovDialog('BWA', { focus: 'gov.tile.budget' });
  const up = inDialog('gov.row.step.econ.budget.up');
  assert.ok(up, 'karoda konuma ozel ad');
  assert.ok(up.closest('.gov-mrow'), 'karo satirinda');
  click(up);
  assert.equal(document.activeElement, inDialog('gov.row.step.econ.budget.up'), 'odak karodaki dugmede (kadrana sicramaz)');
  assert.ok(document.activeElement.closest('.gov-mrow'));
  // kalem: kutu yalniz tiklanan konumda
  click(inDialog('gov.row.edit.econ.budget'));
  assert.equal(box().querySelectorAll('.gov-exact').length, 1, 'kalem kutusu tek yerde');
  assert.equal(document.activeElement, inDialog('gov.row.exact.econ.budget'));
  assert.ok(document.activeElement.closest('.gov-mrow'), 'kutu karoda');
  assert.equal(inDialog('gov.exact.econ.budget'), null, 'kadranda kutu yok');
  click(inDialog('gov.row.edit.econ.budget'));
  click(inDialog('gov.edit.econ.budget'));
  assert.equal(box().querySelectorAll('.gov-exact').length, 1);
  assert.ok(inDialog('gov.exact.econ.budget').closest('.gov-dial'), 'kadranin kalemi kadranda acar');
  // sinira gelen dugme pasif: odak ayni gruptaki oteki dugmeye
  click(inDialog('gov.step.welfare.stability.up'));
  assert.equal(inDialog('gov.step.welfare.stability.up').disabled, true, 'Cok yuksek');
  assert.equal(document.activeElement, inDialog('gov.step.welfare.stability.down'), 'odak body e dusmez');
});

test('D10: adim sinirlari: para, kisi ve sayi 0 in altina, pay yuzdeleri 0-100 disina gitmez; enflasyon, buyume ve kasa eksiye iner', async () => {
  const r = (s, k) => M.stepRange(s, k);
  assert.equal(M.stepValue('money', 0, -1, r('econ', 'gdp')), undefined, 'GSYIH 0 da durur');
  assert.equal(M.stepValue('money', 0, -1, r('econ', 'minWage')), undefined);
  assert.equal(M.stepValue('money', 0, -1, r('econ', 'debt')), undefined);
  assert.equal(M.stepValue('money', 0, -1, r('econ', 'budget')), -1, 'kasa eksiye inebilir');
  assert.equal(M.stepValue('money', 0, 1, r('econ', 'gdp')), 1);
  assert.equal(M.stepValue('percent', 100, 1, r('welfare', 'literacy')), undefined, 'okuryazarlik %100 ustune cikmaz');
  assert.equal(M.stepValue('percent', 0, -1, r('welfare', 'literacy')), undefined, 'okuryazarlik eksiye inmez');
  assert.equal(M.stepValue('percent', 99.8, 1, r('welfare', 'literacy')), 100, 'sinira yaklasan adim sinirda durur');
  // SPEC-v39 3.5 (bilincli degisiklik): bebek olumunun adimi 0,1 puan (birim tablosu); sinirda 0'da durur
  assert.equal(M.stepValue('percent', 0.2, -1, r('health', 'infantMortality')), 0.1);
  assert.equal(M.stepValue('percent', 0.05, -1, r('health', 'infantMortality')), 0);
  for (const [s, k] of [['econ', 'employmentRate'], ['people', 'age0to14'], ['people', 'age15to64'], ['people', 'age65plus']]) {
    assert.equal(M.stepValue('percent', 100, 1, r(s, k)), undefined, `${s}.${k} ust`);
    assert.equal(M.stepValue('percent', 0, -1, r(s, k)), undefined, `${s}.${k} alt`);
  }
  assert.equal(M.stepValue('percent', 0, -1, r('econ', 'inflation')), -0.5, 'enflasyon eksi olabilir');
  assert.equal(M.stepValue('percent', 0, -1, r('econ', 'gdpGrowth')), -0.5, 'buyume eksi olabilir');
  assert.equal(M.stepValue('percent', 0, -1, r('econ', 'tariff')), undefined, 'gumruk vergisi eksiye inmez');
  assert.equal(M.stepValue('percent', 100, 1, r('econ', 'tariff')), 100.5, 'gumruk vergisi %100 u gecebilir');
  assert.equal(M.stepValue('count', 0, -1, r('econ', 'population')), undefined);
  assert.equal(M.stepValue('number', 0, -1, r('health', 'doctors')), undefined);
  // ekranda: sinirdaki dugme pasif
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 0, inflation: 0 }, welfare: { literacy: 100 } } });
  sync();
  GD.openGovDialog('BWA');
  assert.equal(inDialog('gov.step.econ.gdp.down').disabled, true, 'GSYIH 0: eksi pasif');
  assert.equal(inDialog('gov.step.econ.gdp.up').disabled, false);
  assert.equal(inDialog('gov.step.econ.inflation.down').disabled, false, 'enflasyon 0: eksi acik');
  assert.equal(inDialog('gov.row.step.welfare.literacy.up').disabled, true, 'okuryazarlik %100: arti pasif');
  assert.equal(inDialog('gov.row.step.welfare.literacy.down').disabled, false);
});

test('D11 (SPEC-v39 2.6 ile bilincli degisiklik): eski metin alaninda kalem yok; "eski not", "Sayıya çevir" ve "Notu sil"; sayi alaninin kalemi ondalik klavyeli', async () => {
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 1000, ownership: 'Yerli %60' } } });
  sync();
  GD.openGovDialog('BWA', { focus: 'gov.tile.budget' });
  assert.equal(inDialog('gov.row.edit.econ.ownership'), null, 'eski metinde kalem yok');
  assert.equal(inDialog('gov.row.edit.econ.budget').getAttribute('aria-label'), 'Kasa (bütçe): kesin sayı yaz', 'sayi alaninda eski ad');
  const row = box().querySelectorAll('.gov-mrow').find((n) => n.dataset.row === 'econ.ownership');
  assert.match(row.querySelector('.gov-mrow-val').textContent, /^Yerli %60$/);
  const adopt = inDialog('gov.legacy.econ.ownership.adopt');
  assert.match(adopt.textContent, /^Sayıya çevir: %40$/, 'yerli %60 -> yabanci %40');
  click(adopt);
  await wait(700);
  assert.equal(gov().econ.foreignOwnership, 40);
  assert.equal(gov().econ.ownership, 'Yerli %60', 'eski metin silinmez');
  click(inDialog('gov.legacy.econ.ownership.clear'));
  await wait(700);
  assert.equal(gov().econ.ownership, undefined, 'notu sil ayri dugme');
  // sayi alaninin kalemi ondalik klavyeyle
  click(inDialog('gov.row.edit.econ.budget'));
  assert.equal(inDialog('gov.row.exact.econ.budget').getAttribute('inputmode'), 'decimal');
});

test('D12: delegasyonun kasa uyarisi gorunen gelirle hesaplandigini soyler; Kriz Masasinda niteliksiz', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 100 }, baseExpense: 60, delegation: { profiles: [A.profile.id], groups: [] } } });
  sync();
  assert.equal(GC.govSection('BWA', h).querySelector('[data-field="gov.alert.treasury"] .gov-alert-text').textContent, 'Kasa 1 ayda biter');
  viewer = A.profile.id;
  sync();
  assert.equal(GC.govSection('BWA', h).querySelector('[data-field="gov.alert.treasury"] .gov-alert-text').textContent, 'Görünen gelirle kasa 1 ayda biter');
  GD.openGovDialog('BWA');
  assert.equal(inDialog('gov.alert.treasury').querySelector('.gov-alert-text').textContent, 'Görünen gelirle kasa 1 ayda biter');
  const card = { econ: { budget: 10 } };
  const sum = { ...M.summaryOf(card), monthly: -20 };
  assert.equal(M.statusWarnings(card, sum, [], { visible: true })[0].text, 'Görünen gelirle kasa bu ay biter');
  assert.equal(M.statusWarnings({ econ: { budget: 0 } }, { ...M.summaryOf({ econ: { budget: 0 } }), monthly: -20 }, [], { visible: true })[0].text, 'Kasa boş', 'bos kasa olgu: nitelenmez');
});

test('D18, D19: egilim kadranin ve satirin erisilebilir adinda; uyari rozetinde agirlik yazisi (dikkat / risk)', async () => {
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 1000 }, baseExpense: 200, welfare: { stability: 'high', corruption: 'high' } } });
  S.govs.BWA.prev = { 'welfare.corruption': 'low' };
  sync();
  GD.openGovDialog('BWA');
  const row = rowIn(box(), 'welfare.corruption');
  assert.equal(row.querySelector('.gov-trend').getAttribute('aria-hidden'), 'true');
  assert.match(row.querySelector('.gov-mrow-head').getAttribute('aria-label'), /^Yolsuzluk: Yüksek, risk, yükseldi, önce Düşük$/);
  const treasury = inDialog('gov.alert.treasury');
  assert.equal(treasury.querySelector('.gov-tone').textContent, 'dikkat', '5 ay: dikkat');
  assert.equal(treasury.getAttribute('aria-label'), 'Kasa 5 ayda biter, dikkat');
  const corr = inDialog('gov.alert.welfare.corruption');
  assert.equal(corr.querySelector('.gov-tone').textContent, 'risk');
  assert.ok(corr.querySelector('.gov-tone').classList.contains('tone-bad'));
});

// ---------------------------------------------------------------- kaynak bekcileri

test('kaynak: ad "Ülke durumu", tablo simgesi ve "Kartı kimler görür?" yok; em dash yok, LF, her t( iki argumanli; gov.css yon renkleri ve telefon', () => {
  const files = ['public/js/gov-dialog.js', 'public/js/panels/gov-card.js', 'public/js/gov-model.js', 'public/js/panels/economy-item.js', 'public/js/eco-notify.js', 'public/js/io/gov-import-ui.js'];
  for (const f of files) {
    const src = read(f);
    assert.equal(src.includes('—'), false, `${f}: em dash`);
    assert.equal(src.includes('\r'), false, `${f}: LF`);
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) assert.equal(m[2], ',', `${f}: tek dilli t('${m[1]}')`);
    assert.doesNotMatch(src, /Hükümet kartı|Government sheet|Kartı kimler görür|Önce yalnız Kriz Masası|önce yalnız Kriz Masasına/, f);
    // gorunen metin (t argumanlari): "faction", "tur", "round" yok
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'/g)) {
      assert.doesNotMatch(`${m[1]} ${m[2]}`, /fact[iıİI]on/iu, `${f}: yasak kok`);
      assert.doesNotMatch(m[2], /\b[Rr]ounds?\b/, `${f}: round`);
      assert.doesNotMatch(m[1], /(^|[^\p{L}])[Tt]ur(lar)?(ı|u|da|dan|a)?(?![\p{L}])/u, `${f}: tur`);
    }
  }
  for (const f of ['public/js/gov-dialog.js', 'public/js/panels/gov-card.js']) assert.doesNotMatch(read(f), /svgIcon\('table'/, `${f}: tablo simgesi`);
  const dlg = read('public/js/gov-dialog.js');
  assert.match(dlg, /export function openGovDialog\(owner, \{ tab = '', focus = '' \} = \{\}\)/, 'disa acik imza degismez');
  const css = read('public/css/gov.css');
  assert.match(css, /\.gov-dial\.tone-good \{ border-top-color: var\(--ok\); \}/);
  assert.match(css, /\.gov-bar\.tone-bad > i, \.gov-m6\.tone-bad > i\.on \{ background: var\(--danger\);/);
  assert.match(css, /font-variant-numeric: tabular-nums/);
  const phone = css.slice(css.indexOf('/* ---------------------------------------------------------------- telefon'), css.indexOf("/* ---------------------------------------------------------------- Excel'den alma"));
  assert.match(phone, /\.gov-dials \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/, 'telefonda 2x2');
  assert.match(phone, /\.gov-tile-body \{ grid-template-columns: minmax\(0, 1fr\); \}/, 'acik karonun ici tek sutun');
  assert.match(phone, /\.gov-tiles \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/, 'kapali karolar ikiserli (SPEC-v44 3.3)');
  assert.match(phone, /\.gov-step \{ width: 44px; height: 44px; \}/, '44 px dokunma');
  assert.match(phone, /\.gov-tab \{ min-height: 44px; \}/, 'D17: Tüm veriler sekmeleri 44 px');
  assert.match(phone, /\.gov-lvl \{ min-height: 44px; \}/, 'D17: derece bolmeleri 44 px');
  assert.ok(LEVEL_KEYS.length === 6);
});
