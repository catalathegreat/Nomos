// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 uc kol birlestikten sonra gercek kullanimda bulunanlar
// (docs/denetim/v41-2026-12-16/birlesik-gercek-kullanim.md). Her test duzeltme geri alininca duser. Butun rakamlar oyun verisidir.
import '../yardimcilar/v25-komutanlik-ortak.js'; // sahte DOM
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { captureState } from '../../server/realtime.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const PUB = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const ADM = { mode: 'admin', allowedProfiles: [], allowedGroups: [] };
const clone = (x) => JSON.parse(JSON.stringify(x));
const sq = (x, y, d = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });

// ---------------------------------------------------------------- bolmenin yayini

test('bolunen ulkenin yayini tek Ctrl+Z ile doner: yeni devletin karti kalkar, veren eski sayisina gelir, ileri al yine isler', () => {
  const desk = makeProfile({ username: 'masa', displayName: 'masa', role: 'admin', passHash: HASH });
  const s = newSessionData({ name: 'Birleşik', admin: desk });
  const history = createHistory();
  const tab = 'sekmeAnahtari_birlesik1';
  let clock = 1_000_000;
  const act = (kind, payload = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, desk, { kind, ...payload }, kind.startsWith('history:') ? { history: history.forTab(s, desk, tab) } : {});
    history.record(s, { profile: desk, tab, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  act('layer:create', { layer: { id: 'l_harita', name: 'Harita' } });
  act('gov:update', { id: 'EGY', patch: { currency: 'USD', econ: { population: 30000000, gdp: 2.5e11, budget: 1e10 }, welfare: { stability: 'moderate' } } });
  // ekrandaki "Böl": devlet yalniz masaya acik dogar, sinir ve pay ulkenin taslagindadir
  const id = 'i_delta00001';
  act('country:batch', { steps: [
    { kind: 'item:create', item: { id, type: 'polygon', kind: 'state', layerId: 'l_harita', title: 'Delta', geometry: sq(30, 28), visibility: ADM, linked: [{ kind: 'country', id: 'EGY' }] } },
    { kind: 'country:update', code: 'EGY', patch: { pending: { geometry: sq(30, 25, 3), govShare: [{ n: 1, from: 'EGY', into: id, share: 0.4, born: true }] }, linked: [{ kind: 'item', id }] } },
  ] });
  const before = clone(s.govs);
  act('publish:linked', { entityKind: 'country', id: 'EGY', visibility: PUB });
  const after = clone(s.govs);
  assert.equal(after[id].econ.population + after.EGY.econ.population, 30000000);
  const undone = act('history:undo').data.history;
  assert.ok(!undone.dropped, `geri alinamadi: ${JSON.stringify(undone.skipped)}`);
  assert.deepEqual(s.govs, before, 'kartlar yayindan onceki hali');
  assert.equal(s.items.find((i) => i.id === id).visibility.mode, 'admin', 'devlet yeniden yalniz masada');
  act('history:redo');
  assert.deepEqual(Object.keys(s.govs).sort(), Object.keys(after).sort());
  assert.equal(s.govs.EGY.econ.population, after.EGY.econ.population);
});

// ---------------------------------------------------------------- bildirimler

const { dom, field, modalBox, modalRoot, net, store, wait } = await import('../yardimcilar/v25-komutanlik-ortak.js');
const { fire } = await import('../yardimcilar/v18-panel-sahte-dom.js');
const U = await import('../../public/js/ui.js');
const M = await import('../../public/js/gov-model.js');
const E = await import('../../public/js/eco-notify.js');
const GD = await import('../../public/js/gov-dialog.js');
const TI = await import('../../public/js/gov-ties.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');
const sp = (v) => String(v).replace(/[\u00a0\u202f]/g, ' ');
const NAMES = { TUR: 'Türkiye', SYR: 'Suriye', USA: 'ABD' };
const nameOf = (c) => NAMES[c] || c;
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('ayni konunun bildirimi ust uste yigilmaz: yenisi eskisinin yerine gecer, baska konu kalir', () => {
  dom.toasts.replaceChildren();
  const texts = () => dom.toasts.children.map((n) => n.querySelector('.toast-text').textContent);
  U.toast('baska', 'info');
  U.toast('Geri alındı: x', 'ok', undefined, { slot: 'undo' });
  U.toast('İleri alındı: x', 'ok', undefined, { slot: 'undo' });
  assert.deepEqual(texts(), ['baska', 'İleri alındı: x']);
  U.dropToast('undo');
  U.dropToast('yok');
  assert.deepEqual(texts(), ['baska']);
  dom.toasts.replaceChildren();
});

const snap = ({ monthly = 1e9, war = 0, population = 1e8, items = [], owners = [] } = {}) => new Map([['TUR', { levels: {}, monthly, war, population, items: new Map(items), owners: new Map(owners) }]]);
const diffText = (a, b, opts = { onlyCauses: false, partial: true }) => sp(M.ecoNotifyText(M.ecoDiff(a, b, opts), { nameOf }));

test('delegasyon bildirimi: savas yorgunlugu ve toprakla giden nufus once yazilir; yuvarlama artigi ve yuzde birin alti yazilmaz', () => {
  assert.equal(diffText(snap(), snap({ war: 17, monthly: 1.1e9 })), 'Türkiye savaş yorgunluğu 0 → 17, Türkiye aylık neti +1 Mr → +1,1 Mr');
  assert.match(diffText(snap(), snap({ population: 7.7e7 })), /^Türkiye nüfusu 100 Mn → 77 Mn$/);
  assert.equal(diffText(snap({ population: 1e8 }), snap({ population: 1.002e8 })), '');
  assert.equal(diffText(snap({ monthly: -136.6e6 }), snap({ monthly: -136.5e6 })), '');
  assert.equal(diffText(snap({ monthly: -0.33 }), snap({ monthly: -8.5e9 })), 'Türkiye aylık neti 0 → -8,5 Mr');
});

test('baska ulkeye gecen tesis "kaldırıldı" ya da "eklendi" diye yazilmaz', () => {
  const held = [['i1', { condition: 'blockaded', title: 'İskenderun Limanı' }]];
  const a = snap({ items: held, owners: [['i1', 'TUR']], monthly: 1e9 });
  const b = snap({ owners: [['i1', 'SYR']], monthly: 2e9 });
  assert.match(diffText(a, b, { onlyCauses: true }), /^İskenderun Limanı el değiştirdi: /);
  assert.match(diffText(b, a, { onlyCauses: true }), /^İskenderun Limanı el değiştirdi: /);
  assert.match(diffText(a, snap({ monthly: 2e9 }), { onlyCauses: true }), /^İskenderun Limanı kaldırıldı: /, 'gercekten silinen');
});

test('yaptirim ve anlasma delegasyona adiyla bildirilir; masa kendi isini yeniden okumaz', () => {
  const at = (ties) => ({ gameDate: '2026-03-01', fx: null, ties, cards: new Map([['TUR', { cur: 'TRY', rows: [], loans: [], levels: {} }]]) });
  const both = [{ a: 'TUR', b: 'SYR', kind: 'sanction' }, { a: 'SYR', b: 'TUR', kind: 'sanction' }];
  const say = (a, b, desk = false) => E.econEventStep(at(a), at(b), { nameOf, desk }).tieText;
  assert.equal(say([], both), 'Karşılıklı yaptırım: Türkiye ve Suriye');
  assert.equal(say(both, []), 'Karşılıklı yaptırım kalktı: Türkiye ve Suriye');
  assert.equal(say([], [both[1]]), 'Suriye, Türkiye ülkesine yaptırım uyguluyor');
  assert.equal(say([], [{ a: 'USA', b: 'TUR', kind: 'trade' }]), 'Ticaret anlaşması: Türkiye ve ABD');
  assert.equal(say([], [{ a: 'USA', b: 'SYR', kind: 'sanction' }]), '', 'baska ulkelerin bagi');
  assert.equal(say([], both, true), '');
});

test('acilistaki ilk isgal hesabi bir kez "siegeLoad" der: suren abluka sonraki olayin nedeni sayilmaz', async () => {
  const SW = await import('../../public/js/siege-watch.js');
  let n = 0;
  store.on('siegeLoad', () => { n += 1; });
  await SW.flushSiege();
  await SW.flushSiege();
  assert.equal(n, 1);
  assert.match(read('public/js/eco-notify.js'), /store\.on\('siegeLoad', \(\) => \{ if \(base\) rebase\(\); \}\)/);
});

// ---------------------------------------------------------------- Durum ekrani

const card = (cur, gdp, extra = {}) => ({ currency: cur, model: { on: true }, baseIncome: gdp * 0.02, baseExpense: gdp * 0.019,
  econ: { gdp, gdpGrowth: 4, inflation: 8, interestRate: 7, population: 3e7, budget: gdp * 0.05, exports: gdp * 0.2, imports: gdp * 0.2, laborForce: 1.4e7, unemployed: 1.2e6, tariff: 5, debt: gdp * 0.3, debtLimit: gdp, foreignOwnership: 20 },
  welfare: { stability: 'moderate', socialServices: 'moderate', governmentControl: 'moderate' }, ...extra });

async function open(ops = []) {
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  GD.setGovNames({ nameOf, both: (c) => ({ tr: nameOf(c), en: c }), choices: () => [] });
  await GD.govDialogReady();
  await TI.loadPartyCountry();
  const masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  const s = newSessionData({ name: 'Deneme', admin: masa });
  const act = (kind, payload = {}) => applyOp(s, masa, { kind, ...payload }, { passHash: HASH }).data;
  const sync = () => { const st = buildFullState(s); store.setState({ ...filterStateFor(st, masa), profiles: st.profiles }); };
  act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  act('gov:update', { id: 'TUR', patch: card('TRY', 4e13) });
  act('gov:update', { id: 'SYR', patch: card('USD', 2e10) });
  for (const [kind, payload] of ops) act(kind, payload);
  store.reset();
  sync();
  store.setConnected(true);
  net.sent.length = 0;
  net.answer = (kind, data) => { const r = applyOp(s, masa, { kind, ...data }, { passHash: HASH }); sync(); return r.data || {}; };
  GD.openGovDialog('TUR');
  return { s, act, sync, box: modalBox };
}
const folds = (b) => b.querySelector('.gov-folds').children;

test('Durum: seyrek kaldiraclar, borc ve baglar ozeti yazan kapali bolumlerdir; acilan bolum yeniden cizimde acik kalir', async () => {
  const c = await open([['gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'TRY', amount: 4e12, rate: 5 } }], ['gov:tie', { a: 'TUR', b: 'SYR', type: 'sanction', both: true }]]);
  const b = c.box();
  assert.deepEqual(folds(b).map((n) => [n.dataset.part, n.open]), [['fold.levers', false], ['fold.debt', false], ['fold.ties', false]]);
  const hint = (k) => sp(b.querySelector(`[data-part="fold.${k}"]`).querySelector('.gov-part-hint').textContent);
  assert.match(hint('levers'), /^Faiz oranı %7 · Gümrük vergisi %5$/);
  assert.match(hint('debt'), /^₺16 Tn · GSYİH oranı %40 · 1 kalem$/);
  assert.equal(hint('ties'), 'Karşılıklı yaptırım: Suriye');
  // borc tek yerde: karosu bolumun icinde, toplami bolumle ayni, bolunmemis parca kendi adiyla
  const tile = b.querySelector('[data-part="tile.debt"]');
  assert.ok(b.querySelector('[data-part="fold.debt"]').contains(tile) && !b.querySelector('.gov-tiles').contains(tile));
  assert.match(sp(tile.textContent), /Toplam borç ₺16 Tn.*Kaleme bölünmemiş borç/);
  assert.equal(b.querySelectorAll('[data-field="gov.lever.loan"]').length, 0, 'borc alma tek dugme');
  const d = b.querySelector('[data-part="fold.debt"]');
  d.open = true;
  fire(d, 'toggle');
  c.act('gov:update', { id: 'TUR', patch: { notes: 'x' } });
  c.sync();
  await wait(5);
  assert.equal(c.box().querySelector('[data-part="fold.debt"]').open, true);
});

test('Durum: uyari, sarsinti ve multeci tek sirada; bagli ekonomi acikken surekli serit yok, "Yeni denge" menude', async () => {
  const c = await open([['gov:update', { id: 'TUR', patch: { parties: [{ name: 'Mavi', inGov: true, support: 40 }] } }], ['gov:politics', { id: 'TUR', event: 'fell', rows: [{ i: 0, name: 'Mavi', inGov: false }] }]]);
  const row = c.box().querySelector('.gov-now');
  assert.ok(row && row.contains(c.box().querySelector('[data-part="crisis"]')), 'sarsinti ortak sirada');
  assert.equal(c.box().querySelector('.gov-model'), null);
  assert.ok(c.box().querySelector('.gov-more').contains(field(c.box(), 'gov.model.rebase')));
  // ilerlemeden once kasa notu; ilerleme ozeti gelince ayni tarih ikinci kez yazilmaz
  assert.ok(c.box().querySelector('.gov-auto'));
  c.act('session:update', { patch: { settings: { gameDate: '2026-04-01' } } });
  c.sync();
  await wait(5);
  assert.ok(c.box().querySelector('.gov-last'));
  assert.equal(c.box().querySelector('.gov-auto'), null);
});

test('vergi ve harcama kolu: bosta yonun basina en onemli iki sonuc; yabanci sahiplik one gecmez', async () => {
  const c = await open();
  const lines = c.box().querySelector('[data-policy="tax"] .gov-pol-prev').querySelectorAll('p').map((n) => sp(n.textContent));
  assert.equal(lines.length, 2);
  for (const l of lines) {
    assert.match(l, /: aylık net .*, büyüme /);
    assert.doesNotMatch(l, /sahiplik|değer daha/);
  }
});

test('etkileyenler: isgal altindaki tesise "etkisi girilmedi" denmez', () => {
  const row = { id: 'i1', title: 'Batman', kind: 'oil', effects: [], net: 0, income: 0, upkeep: 0, numbers: true };
  assert.match(GD.influencerList([{ ...row, condition: 'occupied' }]).textContent, /şu an katkısı yok/);
  assert.match(GD.influencerList([{ ...row, condition: 'ok' }]).textContent, /etkisi girilmedi/);
});

// ---------------------------------------------------------------- savas ve toprak pencereleri

test('takviye bedeli kasanin yaninda cok kucukse ok yerine kasadaki tutar yazilir', async () => {
  const R = await import('../../public/js/reinforce.js');
  const line = (before) => sp(R.costLines({ payers: [{ owner: 'TUR', cost: 2.3e9, before, after: before - 2.3e9, currency: '' }], free: 0 }, nameOf)[0].text);
  assert.equal(line(3.9e12), 'Türkiye: 2,3 Mr (kasada 3,9 Tn var)');
  assert.equal(line(2e10), 'Türkiye: 2,3 Mr (kasa 20 Mr → 17,7 Mr)');
});

test('bol ve toprak aktar pencereleri haritadaki isaretli parcayi ortmez: kenara yaslanir, perde bulandirmaz', async () => {
  const CT = await import('../../public/js/countries-transfer.js');
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  const v = U.modal({ title: 'x', body: '', onOpen: (m) => CT.besideMap(m) });
  await wait(50);
  assert.ok(modalRoot.querySelector('.modal-backdrop').classList.contains('zm-side-backdrop'));
  fire(modalRoot.querySelector('.modal .btn'), 'click');
  await v;
  for (const f of ['countries-splitmerge.js', 'countries-transfer.js']) assert.match(read(`public/js/${f}`), /extraClass: 'zm-beside-map',\s+onOpen: \(m\) => \{\s*besideMap\(m\);/, f);
});

test('ilk vurus penceresinde ulke kodu kalmaz: adlar yuklenince liste yeniden cizilir; yayin onayi paylasilan ulke durumunu soyler', () => {
  assert.match(read('public/js/battle.js'), /loadOwnerNames\(\(\) => st\.repaint\(\)\)/);
  assert.match(read('public/js/panels/inspector.js'), /publishQuestion\(pendingRelated\(code\), false, code\)/);
  assert.match(read('public/js/panels/inspector.js'), /Nüfus, kasa ve borç da şimdi paylaşılır\./);
});
