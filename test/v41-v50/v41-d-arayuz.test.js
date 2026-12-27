// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 bolum 5, ekran: vergi ve harcama kollari, siyaset sayfasi,
// secim penceresi, alacakli ulke, yaptirim ve anlasma bolumu, Dunya listesi dugmeleri, dusman olunca tek oneri, multeci ozeti; delege salt
// okur. GERCEK sunucu kurallariyla (applyOp); sahte olan yalniz soket ve sayfadir. Butun rakamlar oyun verisidir.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const W = await import('../../public/js/world-panel.js');
const TI = await import('../../public/js/gov-ties.js');
const PO = await import('../../public/js/gov-politics.js');
const PL = await import('../../public/js/gov-policy.js');
const LN = await import('../../public/js/gov-loans.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor, HIDDEN_OWNER } = await import('../../shared/visibility.js');

const NAMES = { TUR: 'Türkiye', SYR: 'Suriye', USA: 'ABD' };
GD.setGovNames({ nameOf: (c) => NAMES[c] || c, both: (c) => ({ tr: NAMES[c] || c, en: c }), choices: () => [] });
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let me = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, me || masa), ...(me ? {} : { profiles: st.profiles }) }); };
const box = () => modalBox();
const inDialog = (f) => field(box(), f);
const inGov = (f) => field(modalRoot.children[0] ? modalRoot.children[0].querySelector('.gov-modal') : null, f);
const click = (n) => { assert.ok(n, 'dugum yok'); fire(n, 'click'); };
const sp = (v) => String(v).replace(/[  ]/g, ' ');
const sentGov = () => net.sent.filter((x) => x.kind.startsWith('gov:'));

const upd = new FakeEl('div');
upd.id = 'panel-updates';
const updHead = new FakeEl('div');
updHead.className = 'pane-head upd-head';
upd.append(updHead);
dom.body.append(upd);
W.setWorldFocus(() => {});
W.initWorldPanel({ store });
const world = () => upd.querySelector('.wld-section');

const card = (cur, gdp, extra = {}) => ({ currency: cur, model: { on: true }, baseIncome: gdp * 0.02, baseExpense: gdp * 0.019,
  econ: { gdp, gdpGrowth: 4, inflation: 8, interestRate: 7, population: 3e7, budget: gdp * 0.05, exports: gdp * 0.2, imports: gdp * 0.2, laborForce: 1.4e7, unemployed: 1.2e6, tariff: 5 },
  welfare: { stability: 'moderate', socialServices: 'moderate', governmentControl: 'moderate' }, ...extra });

beforeEach(async () => {
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  await GD.govDialogReady();
  await TI.loadPartyCountry();
  me = null;
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  act('gov:update', { id: 'TUR', patch: card('TRY', 4e13, { parties: [{ name: 'Mavi', inGov: true, support: 40 }, { name: 'Yeşil', support: 30 }, { name: 'Eski', members: 'A. Kaya' }], cabinet: [{ role: 'Prime Minister', name: 'D. Arslan' }] }) });
  act('gov:update', { id: 'SYR', patch: card('USD', 2e10) });
  act('gov:update', { id: 'USA', patch: card('USD', 2.9e13) });
  try { localStorage.clear(); localStorage.setItem('nomos.worldOpen', '1'); } catch { /* yok */ }
  store.reset();
  sync();
  store.setConnected(true);
  net.sent.length = 0;
  net.answer = (kind, data) => {
    try { const r = applyOp(S, masa, { kind, ...data }, { passHash: HASH }); sync(); return r.data || {}; } catch (e) { return { error: e.message, errorEn: e.messageEn || e.message }; }
  };
});

test('vergi kolu: etki basmadan yazar; basinca yalniz policy.tax gider; Normal alani siler', async () => {
  GD.openGovDialog('TUR');
  const kol = () => box().querySelector('[data-policy="tax"]');
  assert.match(sp(kol().querySelector('.gov-pol-prev').textContent), /Yüksek: aylık net \+.*büyüme -0,45 puan.*Düşük: aylık net -/);
  click(inDialog('gov.policy.tax.2'));
  assert.equal(kol().querySelector('.gov-pol-now').textContent, 'Çok yüksek', 'yazim beklerken ekran guncel');
  await wait(680);
  assert.deepEqual(sentGov(), [{ kind: 'gov:update', id: 'TUR', set: { 'policy.tax': 2 } }]);
  assert.deepEqual(S.govs.TUR.policy, { tax: 2 });
  click(inDialog('gov.policy.tax.0'));
  await wait(680);
  assert.equal(S.govs.TUR.policy, undefined);
  click(inDialog('gov.tab.econ'));
  assert.ok(inDialog('gov.policy.spend.1'), 'Ekonomi sekmesinde de');
});

test('siyaset: hukumet karti, destek kaydiricisi, eski satir durur; hazir gorev bos koltuk acar; gorev adi iki dilde', async () => {
  GD.openGovDialog('TUR', { tab: 'politics' });
  assert.equal(inDialog('gov.support.total').textContent, '%40');
  const range = inDialog('gov.parties.1.support');
  range.value = '25';
  fire(range, 'change');
  const chk = inDialog('gov.parties.1.inGov');
  chk.checked = true;
  fire(chk, 'change');
  await wait(680);
  assert.deepEqual(S.govs.TUR.parties.map((p) => [p.name, p.support, p.inGov, p.members]), [['Mavi', 40, true, ''], ['Yeşil', 25, true, ''], ['Eski', undefined, undefined, 'A. Kaya']]);
  GD.selectTab('politics');
  assert.equal(inDialog('gov.support.total').textContent, '%65');
  assert.equal(inDialog('gov.cabinet.role.1'), null, 'Basbakan (Ingilizce yazili) dolu: dugmesi yok');
  click(inDialog('gov.cabinet.role.3'));
  assert.equal(box().querySelectorAll('.pol-seat.vacant').length, 1);
  await wait(680);
  assert.deepEqual(S.govs.TUR.cabinet.at(-1), { role: 'Savunma Bakanı', name: '' });
  assert.equal(PO.roleText('prime minister'), 'Başbakan');
  // oran silinir
  click(inDialog('gov.parties.0.support.clear'));
  await wait(680);
  assert.equal(S.govs.TUR.parties[0].support, undefined);
  assert.deepEqual(PO.supportParts([{ name: 'A', support: 80 }, { name: 'B', support: 80, inGov: true }]).parts.map((p) => [p.name, p.width]), [['B', 50], ['A', 50]]);
});

test('secim penceresi: hukumet ve oylar tek gov:politics; arada degisen liste reddedilir ve pencere acik kalir', async () => {
  GD.openGovDialog('TUR', { tab: 'politics' });
  click(inGov('gov.politics.election'));
  await wait(20);
  click(inDialog('pol.gov.0'));
  click(inDialog('pol.gov.1'));
  const r = inDialog('pol.support.1');
  r.value = '55';
  fire(r, 'input');
  assert.match(sp(box().querySelector('.pol-form-total').textContent), /desteği %55/);
  assert.match(sp(box().textContent), /Siyasi sarsıntı başlar: .*büyüme -0,3 puan/);
  net.sent.length = 0;
  click(inDialog('pol.ok'));
  await wait(20);
  assert.equal(sentGov().length, 1);
  assert.deepEqual(S.govs.TUR.parties.map((p) => !!p.inGov), [false, true, false]);
  assert.equal(S.govs.TUR.shocks.crisis.v, 20);
  GD.selectTab('summary');
  assert.match(sp(inGov('gov.loans.take') && modalRoot.children[0].querySelector('[data-part="crisis"]').textContent), /Siyasi sarsıntı.*20.*seçim/);
  GD.selectTab('politics');
  click(inGov('gov.politics.fell'));
  await wait(20);
  act('gov:update', { id: 'TUR', patch: { parties: [{ name: 'Yeni' }] } });
  click(inDialog('pol.ok'));
  await wait(20);
  assert.ok(inDialog('pol.ok'), 'pencere acik');
  assert.equal(S.govs.TUR.shocks.crisis.v, 20);
});

test('alacakli ulke: secilince onizleme iki kasayi yazar; gonderim lender tasir; verilen borc alacaklinin ekraninda; degistirme ve odeme', async () => {
  GD.openGovDialog('TUR');
  click(inDialog('gov.loans.take'));
  await wait(10);
  const sel = inDialog('gov.loan.lender');
  assert.deepEqual(sel.querySelectorAll('option').map((o) => o.value), ['', 'USA', 'SYR'], 'karti olan ulkeler, ada gore');
  sel.value = 'USA';
  fire(sel, 'change');
  assert.match(sp(box().querySelector('.gov-loan-preview').textContent), /ABD kasasından \$.* çıkar/);
  click(inDialog('gov.loan.ok'));
  await wait(20);
  const L = S.govs.TUR.loans[0];
  assert.equal(L.lender, 'USA');
  assert.equal(S.govs.USA.ledger.at(-1).loan.kind, 'lend');
  await wait(20);
  assert.equal(inGov(`gov.loans.${L.k}.lender`).value, 'USA');
  click(inGov(`gov.loans.${L.k}.repay`));
  await wait(10);
  assert.match(sp(box().querySelector('.gov-loan-preview').textContent), /ABD kasasına \$.* girer/);
  click(inDialog('gov.repay.cancel'));
  await wait(10);
  GD.closeGovDialog();
  await wait(5);
  GD.openGovDialog('USA');
  assert.match(sp(box().querySelector('[data-part="lends"]').textContent), /Türkiye/);
  GD.closeGovDialog();
  await wait(5);
  // kurum secmek ulkeyi kaldirir
  GD.openGovDialog('TUR');
  click(inDialog(`gov.loans.${L.k}.from.0`));
  await wait(700);
  assert.deepEqual([S.govs.TUR.loans[0].lender, S.govs.TUR.loans[0].from], [undefined, 'IMF']);
  assert.deepEqual(LN.lendsOf({ govs: S.govs }, 'USA'), []);
});

test('yaptirim: pencerede yon ve ulke, etki onceden; bolumde rozet ve kaldirma; Dunya listesinde dugme ve rozet', async () => {
  W.flushWorld();
  click(field(world(), 'world.tie.sanction.USA'));
  await wait(20);
  assert.equal(inDialog('tie.ok').disabled, true);
  click(inDialog('tie.to.TUR'));
  await wait(10);
  assert.match(sp(box().querySelector('.gov-loan-preview').textContent), /Dış ticaret: ABD -%0,\d, Türkiye -%2\d/);
  click(inDialog('tie.ok'));
  await wait(20);
  assert.deepEqual(S.settings.ties, [{ a: 'USA', b: 'TUR', kind: 'sanction', at: '2026-03-01' }]);
  W.flushWorld();
  assert.match(field(world(), 'world.card.TUR').getAttribute('aria-label'), /Yaptırım uygulayan: ABD/);
  GD.openGovDialog('TUR');
  const part = box().querySelector('[data-part="ties"]');
  assert.match(sp(part.textContent), /Yaptırım uygulayanABD.*İhracat ve ithalata etkisi: -%2/);
  click(inDialog('gov.tie.from.USA.off'));
  await wait(20);
  assert.equal(S.settings.ties, undefined);
});

test('dusman olunca tek oneri: kabul karsilikli yaptirim; "Hayır" hatirlanir, dusmanlik bitip yeniden baslayinca yine sorulur', async () => {
  const f = ['TUR', 'SYR'].map((c) => { const id = act('faction:create', { faction: { name: `Ordu ${c}` } }).faction.id; act('faction:update', { id, patch: { country: c } }); return id; });
  sync();
  const rel = (relation) => { act('faction:relation', { a: f[0], b: f[1], relation }); store.applyPatch({ relations: S.relations }); };
  rel('hostile');
  await wait(10);
  assert.deepEqual(TI.tieSuggestions().map((x) => x.key), ['SYR|TUR']);
  W.flushWorld();
  const row = () => world().querySelector('.tie-ask');
  assert.match(sp(row().textContent), /Suriye ile Türkiye artık düşman/);
  click(field(world(), 'tie.ask.no.SYR|TUR'));
  W.flushWorld();
  assert.equal(row(), null);
  store.applyPatch({ relations: { ...S.relations } });
  await wait(10);
  assert.deepEqual(TI.tieSuggestions(), [], 'ayni cift yeniden sorulmaz');
  rel('neutral');
  await wait(10);
  TI.tieSuggestions();
  rel('hostile');
  await wait(10);
  assert.equal(TI.tieSuggestions('TUR').length, 1);
  W.flushWorld();
  click(field(world(), 'tie.ask.yes.SYR|TUR'));
  await wait(20);
  assert.deepEqual(S.settings.ties.map((t) => `${t.kind} ${t.a} ${t.b}`), ['sanction SYR TUR', 'sanction TUR SYR']);
  assert.deepEqual(TI.tieSuggestions(), []);
});

test('delege: kol, kaydirici, dugme yok; politikayi, baglari ve sarsintiyi okur; gizli ekonomi politikayi da gizler', async () => {
  const tr = makeProfile({ username: 'tr', displayName: 'Türkiye', role: 'delegate', passHash: HASH });
  const us = makeProfile({ username: 'us', displayName: 'ABD', role: 'delegate', passHash: HASH });
  S.profiles.push(tr, us);
  act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [tr.id], groups: [] }, policy: { spend: -1 } } });
  act('gov:tie', { a: 'USA', b: 'TUR', type: 'sanction' });
  act('gov:politics', { id: 'TUR', event: 'election' });
  me = tr;
  sync();
  GD.openGovDialog('TUR');
  const text = () => sp(box().textContent);
  assert.match(text(), /Kamu harcamasıDüşük/);
  assert.match(text(), /Siyasi sarsıntı.*20/);
  assert.match(text(), /Yaptırım uygulayanABD/);
  assert.equal(box().querySelectorAll('.gov-pol-step, input, select, .gov-tie-x, .gov-tie-btns').length, 0);
  click(inDialog('gov.tab.politics'));
  assert.match(text(), /Hükümet desteği/);
  assert.equal(box().querySelectorAll('input, .pol-gov-btns, .pol-roles').length, 0);
  W.flushWorld();
  assert.equal(world().querySelectorAll('.wld-acts').length, 0);
  GD.closeGovDialog();
  await wait(5);
  act('gov:update', { id: 'TUR', patch: { secret: ['econ'] } });
  me = us;
  sync();
  GD.openGovDialog('TUR');
  assert.doesNotMatch(text(), /Kamu harcaması/);
  assert.equal(box().querySelector('[data-part="crisis"]'), null, 'sarsintiyi rakip gormez');
});

test('gizli devlet: adi saklanmayan iliski satiri izleyicide "Gizli ülke"; masada ad haritadan', async () => {
  const tr = makeProfile({ username: 'tr', displayName: 'Türkiye', role: 'delegate', passHash: HASH });
  S.profiles.push(tr);
  const layer = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).layer.id;
  const st = act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer, title: 'Zorbistan', geometry: { type: 'Polygon', coordinates: [[[30, 10], [31, 10], [31, 11], [30, 10]]] } } }).item.id;
  act('gov:update', { id: 'TUR', patch: { relations: [{ code: st, score: 2 }] } });
  sync();
  GD.openGovDialog('TUR', { tab: 'relations' });
  // SPEC-v42 birlesik: bagli satir karodur (yazi kutusu yok); adina basinca ulke degistirilir, kutudan cikinca karo geri gelir
  assert.equal(inDialog('gov.relations.0.name'), null);
  assert.equal(inDialog('gov.relations.0.edit').textContent, 'Zorbistan');
  assert.equal(inDialog('gov.relations.0.score').value, '2');
  click(inDialog('gov.relations.0.edit'));
  assert.equal(inDialog('gov.relations.0.name').value, 'Zorbistan');
  GD.closeGovDialog();
  await wait(5);
  me = tr;
  sync();
  assert.equal(store.view().govs.TUR.relations[0].code, HIDDEN_OWNER);
  GD.openGovDialog('TUR', { tab: 'relations' });
  assert.match(sp(box().textContent), /Gizli ülke/);
  assert.doesNotMatch(sp(box().textContent), /Zorbistan/);
});

test('multeci: tarih ilerleyince ozet metni; ulke ekraninda barindirilan satiri', () => {
  const name = (c) => NAMES[c];
  assert.equal(PL.movesText([]), '');
  assert.equal(sp(PL.movesText([{ from: 'SYR', to: 'TUR', n: 13200 }, { from: 'SYR', to: null, n: 40000 }], name)), 'Mülteci hareketi. Suriye: 53.200 kişi (Türkiye 13.200, yurt dışı 40.000)');
  S.govs.SYR = { ...S.govs.SYR, welfare: { ...S.govs.SYR.welfare, stability: 'none' } };
  const r = act('session:update', { patch: { settings: { gameDate: '2026-04-01' } } });
  assert.ok(r.settle.moves.some((x) => x.from === 'SYR' && x.to === 'TUR'));
  sync();
  GD.openGovDialog('TUR');
  assert.match(sp(box().querySelector('[data-part="guests"]').textContent), /Barındırılan mülteci\d/);
});

// ---------------------------------------------------------------- bagimsiz sinama bulgulari

test('secim penceresi dokunulmayan orani gondermez: oteki masanin bu arada verdigi oran ezilmez', async () => {
  GD.openGovDialog('TUR', { tab: 'politics' });
  click(inGov('gov.politics.election'));
  await wait(20);
  act('gov:update', { id: 'TUR', patch: { parties: [{ name: 'Mavi', inGov: true, support: 44 }, { name: 'Yeşil', support: 30 }, { name: 'Eski', members: 'A. Kaya' }] } });
  const r = inDialog('pol.support.1');
  r.value = '51';
  fire(r, 'input');
  click(inDialog('pol.ok'));
  await wait(20);
  assert.deepEqual(S.govs.TUR.parties.map((p) => p.support), [44, 51, undefined]);
});

test('iliski: yeni baglanan ulkenin kartindaki puan satira gelir, hazir 5 onu ezmez', async () => {
  act('gov:update', { id: 'SYR', patch: { relations: [{ code: 'TUR', score: 8 }] } });
  act('gov:update', { id: 'TUR', patch: { relations: null } });
  GD.setGovNames({ nameOf: (c) => NAMES[c] || c, both: (c) => ({ tr: NAMES[c] || c, en: c }), choices: () => [{ code: 'SYR', name: 'Suriye', alt: [] }] });
  sync();
  GD.openGovDialog('TUR', { tab: 'relations' });
  click(inDialog('gov.relations.add'));
  const n = inDialog('gov.relations.0.name');
  n.value = 'Suriye';
  fire(n, 'input');
  fire(n, 'change');
  await wait(900);
  assert.deepEqual([S.govs.TUR.relations[0].code, S.govs.TUR.relations[0].score, S.govs.SYR.relations[0].score], ['SYR', 8, 8]);
  GD.setGovNames({ nameOf: (c) => NAMES[c] || c, both: (c) => ({ tr: NAMES[c] || c, en: c }), choices: () => [] });
});

test('bagli ekonomi kapali kartta etkisiz kollar Durum ekraninda cizilmez; ulke aramasi harf katlar ve bos sonucu soyler', async () => {
  for (const id of ['DEU', 'FRA', 'ITA', 'ESP', 'GRC', 'IRN', 'EGY', 'PRT', 'BEL', 'NLD', 'SWE', 'NOR']) act('gov:update', { id, patch: { econ: { budget: 5 } } });
  sync();
  GD.openGovDialog('DEU');
  assert.equal(box().querySelector('[data-part="policy"]'), null);
  click(inDialog('gov.tab.econ'));
  assert.ok(box().querySelector('[data-part="policy"]'), 'Ekonomi sekmesinde durur');
  GD.closeGovDialog();
  await wait(5);
  GD.openGovDialog('USA');
  click(inDialog('gov.tie.sanction'));
  await wait(20);
  const q = inDialog('tie.find');
  const left = () => box().querySelector('.gov-tie-grid').children.filter((b) => !b.hidden).map((b) => b.dataset.name);
  q.value = 'TURKIYE';
  fire(q, 'input');
  assert.deepEqual(left(), ['Türkiye']);
  q.value = 'zzz';
  fire(q, 'input');
  assert.deepEqual(left(), []);
  assert.equal(box().querySelectorAll('.gov-note').some((n) => !n.hidden && /Bu adla ülke yok/.test(n.textContent)), true);
});
