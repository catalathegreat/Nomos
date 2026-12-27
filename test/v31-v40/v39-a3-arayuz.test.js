// Nomos: kurgusal Model BM kriz haritasi. SPEC-v39 Asama 3, ekran: v38'den kodu yazili ama kursuz gelen kart (borc penceresi, odeme,
// bagli ekonomiyi acma ve kur tahtasindaki tek tiklik oneri), kurgusal paranin kurulumda ve kartta tek islemle olusup secilmesi, borc
// penceresinde yeni kurgusal paranin kuru. GERCEK sunucu kurallariyla (server/ops.js applyOp); sahte olan yalniz soket ve sayfadir.
// Butun kurlar komitenin kurgusudur. Zararsiz egitim yazilimi testi.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const FX = await import('../../public/js/fx-panel.js');
const { seedRate } = await import('../../shared/currencies.js');
const { econView } = await import('../../shared/econ-link.js');
const { applyOp, newSessionData, makeProfile, roundContent } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

GD.setGovNames({ nameOf: (c) => ({ BWA: 'Botsvana', TUR: 'Türkiye' }[c] || c), choices: () => [] });
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, masa), profiles: st.profiles }); };
const box = () => modalBox();
const inDialog = (f) => field(box(), f);
const inGov = (f) => field(modalRoot.children[0] ? modalRoot.children[0].querySelector('.gov-modal') : null, f);
const click = (n, props = {}) => { assert.ok(n, 'dugum yok'); fire(n, 'click', props); };
const typeIn = (f, text) => { const n = inDialog(f); assert.ok(n, f); n.value = text; fire(n, 'input'); return n; };
const sp = (v) => String(v).replace(/[\u00a0\u202f]/g, ' ');

// v38 karti: kod yazili, kur tablosu yok (yukleme yazmaz)
function oldCard(extra = {}) {
  S.settings.gameDate = '2026-03-01';
  S.govs = { TUR: { id: 'TUR', updatedAt: 5, currency: 'TRY', econ: { gdp: 4e12, inflation: 20, interestRate: 10, budget: 1e9 }, baseIncome: 1e8, baseExpense: 9e7, settledThrough: '2026-03-01', ...extra } };
  sync();
}

beforeEach(async () => {
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  await GD.govDialogReady();
  await FX.loadFxLib();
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

test('2. kodu yazili, kuru olmayan kart: borc penceresi resmi baslangic kuruyla hesaplar; tek gov:loan iki kuru da yazar', async () => {
  oldCard();
  GD.openGovDialog('TUR');
  click(inDialog('gov.loans.take'));
  await wait(10);
  const ok = inDialog('gov.loan.ok');
  assert.ok(!ok.disabled, 'dugme acik');
  click(inDialog('gov.loan.cur.EUR'));
  const text = sp(box().querySelector('.gov-loan-preview').textContent);
  assert.match(text, /Kasaya ₺/);
  assert.match(text, /TRY, EUR kuru oturumda yoktu: resmi başlangıç kuru yazılır/);
  net.sent.length = 0;
  click(inDialog('gov.loan.ok'));
  await wait(20);
  assert.deepEqual(net.sent.map((x) => x.kind), ['gov:loan']);
  assert.equal(S.settings.fx.rates.TRY.perUsd, seedRate('TRY'));
  assert.equal(S.settings.fx.rates.EUR.perUsd, seedRate('EUR'));
});

test('2. odeme penceresi ve "Aç" onizlemesi eksik kuru baslangic kuruyla sayar; kur tahtasinda tek tiklik oneri satir acilmadan durur', async () => {
  oldCard({ loans: [{ k: 'ab12', cur: 'USD', amount: 100000, rate: 6 }] });
  GD.openGovDialog('TUR');
  const after = econView({ ...S.govs.TUR, model: { v: 1, anc: {}, price: 1 } }, { fx: { rates: { TRY: { perUsd: seedRate('TRY') } } }, gameDate: '2026-03-01' }).money.monthly;
  assert.ok(sp(box().querySelector('.gov-model-text').textContent).includes(sp(new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 }).format(after))), 'acilinca aylik net dis faizle');
  click(inDialog('gov.loans.ab12.repay'));
  await wait(10);
  assert.ok(!inDialog('gov.repay.ok').disabled);
  assert.match(sp(box().querySelector('.gov-loan-preview').textContent), /Kasadan ₺.* düşer/);
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  // tahta: "Kur belirle" yaninda oneri, satir kapali
  const host = FX.fxBoardHost();
  FX.paintFx();
  const row = host.querySelector('[data-field="fx.row.TRY"]');
  assert.equal(row.getAttribute('aria-expanded'), 'false');
  assert.ok(host.querySelector('[data-field="fx.set.TRY"]'), 'kur belirle');
  const seed = host.querySelector('[data-field="fx.seed.TRY"]');
  assert.match(seed.textContent, /^Resmi başlangıç kuru: 1 \$ = .* ₺$/);
  net.sent.length = 0;
  click(seed);
  await wait(10);
  assert.deepEqual(net.sent, [{ kind: 'fx:update', rates: { TRY: seedRate('TRY') } }]);
});

test('3. kurulumda kurgusal para "Bitti"ye kadar bekler; tek islem (SPEC-v42: gov:setup) para, kur ve karti birlikte olusturur; baska para secilince tanim duser', async () => {
  S.settings.gameDate = '2026-03-01';
  sync();
  GD.openGovDialog('BWA');
  const make = async () => {
    click(inGov('gov.setup.cur'));
    await wait(20);
    click(inDialog('gov.currency.new'));
    typeIn('gov.currency.new.name', 'Zorbi');
    typeIn('gov.currency.new.symbol', 'Z');
    click(inDialog('gov.currency.new.rate.3'));
    click(inDialog('gov.currency.new.ok'));
    await wait(20);
  };
  await make();
  assert.equal(net.sent.length, 0, 'henuz yazim yok');
  assert.equal('fx' in S.settings, false);
  assert.match(box().querySelector('.gov-setup-cur-text').textContent, /^Zorbi \(QZO\) Z · 1 \$ = 100 Z$/);
  assert.match(sp(box().querySelector('[data-tune="gdp"] .gov-setup-val').textContent), /^Z/, 'tutarlar paranin simgesi ve kuruyla');
  // baska para: tanim duser
  click(inGov('gov.setup.cur'));
  await wait(20);
  click(inDialog('gov.currency.opt.USD'));
  await wait(20);
  await make();
  click(inGov('gov.setup.done'));
  await wait(30);
  assert.deepEqual(net.sent.map((x) => x.kind), ['gov:setup']);
  assert.deepEqual(net.sent[0].list[0].customCurrency, { code: 'QZO', name: 'Zorbi', nameEn: 'Zorbi', symbol: 'Z', perUsd: 100 });
  assert.equal(S.govs.BWA.currency, 'QZO');
  assert.equal(S.settings.fx.rates.QZO.perUsd, 100);
  assert.equal(S.govs.BWA.model.v, 1);
});

test('borc penceresinde olusturulan kurgusal paranin kuru pencereye hemen yansir', async () => {
  oldCard();
  act('fx:update', { rates: { TRY: 40 } });
  sync();
  GD.openGovDialog('TUR');
  click(inDialog('gov.loans.take'));
  await wait(10);
  click(inDialog('gov.loan.cur.other'));
  await wait(20);
  click(inDialog('gov.currency.new'));
  typeIn('gov.currency.new.name', 'Zorbi');
  click(inDialog('gov.currency.new.rate.2'));
  click(inDialog('gov.currency.new.ok'));
  await wait(30);
  assert.match(sp(box().querySelector('.gov-loan-preview').textContent), /1 QZO = 4 TRY/);
  assert.ok(!inDialog('gov.loan.ok').disabled);
});

test('1. kayit noktasi onizlemesinde ulke durumu o kaydin kuru, tarihi ve bag paylariyla acilir', async () => {
  oldCard();
  act('fx:update', { rates: { TRY: 40 } });
  act('gov:model', { id: 'TUR', action: 'on' });
  act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  const data = JSON.parse(JSON.stringify(roundContent(S)));
  act('fx:update', { rates: { TRY: 90 } });
  sync();
  store.preview = { key: 'n_1', data };
  store.version += 1;
  try {
    assert.equal(store.isPreviewing(), true);
    GD.openGovDialog('TUR');
    await wait(5);
    assert.equal(box().querySelector('[data-stat="fx"] .gov-dial-val').textContent, '1 $ = 50 ₺');
    assert.equal(box().querySelector('[data-stat="inflation"] .gov-dial-val').textContent, '%26', 'taban 20 + kur soku 6');
    assert.equal(box().querySelector('.gov-step'), null, 'salt okunur');
  } finally {
    store.preview = null;
    store.version += 1;
  }
});

// ---------------------------------------------------------------- 8. ekran turunda bulunanlar (tarayici goruntusunden)

test('8. ekran turu: eksi yuzde "-%1"; kadranda enflasyon ve issizlik birlikte; kaleme bolunmemis borcun tutari yazar; sifir payli bag satir olmaz; tarih ozeti farki yazar', async () => {
  const M = await import('../../public/js/gov-model.js');
  const W = await import('../../public/js/gov-why.js');
  const { formatValue, govField } = await import('../../shared/gov.js');
  assert.equal(M.percentText(-1), '-%1');
  assert.equal(M.percentText(-0.04), '%0');
  assert.equal(formatValue(govField('econ', 'gdpGrowth'), -2.5), '-%2,5');
  assert.equal(formatValue(govField('econ', 'gdpGrowth'), 2.5), '%2,5');
  oldCard({ econ: { gdp: 4e12, inflation: 20, interestRate: 10, budget: 1e9, debt: 2e12, laborForce: 1e7, unemployed: 1e6 }, loans: [{ k: 'ab12', cur: 'USD', amount: 100000, rate: 6 }] });
  act('fx:update', { rates: { TRY: 40 } });
  act('gov:model', { id: 'TUR', action: 'on' });
  act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  sync();
  GD.openGovDialog('TUR');
  const stats = box().querySelectorAll('.gov-dial').map((n) => n.dataset.stat);
  assert.deepEqual(stats, ['budget', 'gdp', 'unemployment', 'inflation', 'debtRatio', 'fx']);
  assert.ok(box().querySelector('[data-stat="inflation"] .gov-why-btn'), 'Neden? degerin yaninda');
  assert.equal(sp(box().querySelector('[data-field="gov.debt.val.econ.debt"]').textContent), '₺2 Tn'); // tutar adimlayicinin icinde, ikinci kez yazilmaz
  assert.equal(box().querySelector('.gov-debt-rest-val'), null);
  const ev = econView(S.govs.TUR, { fx: S.settings.fx, gameDate: '2026-03-01', state: S });
  assert.deepEqual(W.whyLines('econ.inflation', ev.why['econ.inflation']).lines.map((l) => l.key), ['base', 'B3'], 'oynamayan faiz yazilmaz');
  // iki kisa yazim ayni gorunse de fark okunur
  assert.equal(sp(M.stepText(govField('econ', 'budget'), 'Kasa', 1.2e12, 1.15e12, '₺')), 'Kasa: ₺1,2 Tn (-₺50 Mr)');
  assert.equal(sp(M.stepText(govField('welfare', 'stability'), 'İstikrar', 'moderate', 'low')), 'İstikrar: Orta → Düşük');
});

test('8. kurulum onizlemesi gercekle ayni: "kasa dengede" denen orta gelirli ulke bagli ekonomiyle dengede baslar; kirilgan erir, zengin buyur', async () => {
  const M = await import('../../public/js/gov-model.js');
  S.settings.gameDate = '2026-03-01';
  for (const [kind, dir] of [['middle', null], ['fragile', 'down'], ['rich', 'up']]) {
    assert.equal(M.profilePreview(kind).dir, dir, kind);
    for (const size of ['s', 'm', 'l']) {
      const patch = M.setupPatch({ kind, size, currency: 'TRY', perUsd: seedRate('TRY') });
      act('gov:update', { id: 'TUR', patch });
      const net = Math.round(econView(S.govs.TUR, { fx: S.settings.fx, gameDate: '2026-03-01', state: S }).money.monthly) || 0;
      assert.equal(net > 0 ? 'up' : net < 0 ? 'down' : null, dir, `${kind} ${size}: ${net}`);
      assert.ok(patch.baseExpense > 0 && patch.econ.budget > 0);
      act('gov:reset', { id: 'TUR' });
    }
  }
});

test('8. yan panel kasayi pencereyle ayni birimle yazar (₺, kod degil)', async () => {
  const GC = await import('../../public/js/panels/gov-card.js');
  oldCard();
  act('fx:update', { rates: { TRY: 40 } });
  sync();
  const node = GC.govSection('TUR');
  const val = node.querySelector('[data-stat="budget"] .gov-dial-val').textContent;
  assert.equal(sp(val), '₺1 Mr');
});
