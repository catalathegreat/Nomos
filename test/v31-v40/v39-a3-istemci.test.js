// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v39 Asama 3, istemci (sunucu modulu YUKLENMEZ): kayit
// noktasi sunumunda bagli degerler o kaydin kuruyla; ozet ve bildirim goruntusu bagli kartin hesabini onbellekten alir ve hicbir
// zaman bayat deger vermez; Kriz Masasinin ozetinde derece kaymasi gorunur; para yazimi tek yardimci. Kurlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../yardimcilar/v25-komutanlik-ortak.js';

const M = await import('../../public/js/gov-model.js');
const FX = await import('../../public/js/fx-panel.js');
const { econView } = await import('../../shared/econ-link.js');
const { CURRENCIES } = await import('../../shared/currencies.js');
const { composeRoundState, publicRoundView } = await import('../../public/js/roundplay-core.js');
await FX.loadFxLib();

const card = (over = {}) => ({
  id: 'TUR', updatedAt: 1, currency: 'TRY', econ: { gdp: 1e12, inflation: 20, interestRate: 10, debt: 1e10 }, baseIncome: 5e8, baseExpense: 4e8,
  welfare: { stability: 'moderate' }, loans: [{ k: 'ab12', cur: 'USD', amount: 100000, rate: 6 }],
  model: { v: 1, since: '2026-03-01', anc: { i: 10, pi: 20, gdp: 1e12, stab: 3 }, price: 1 }, ...over,
});
const plant = (over = {}, econ = {}) => ({ id: 'i_1', type: 'marker', title: 'Santral', status: 'active', economy: { kind: 'power', owner: 'TUR', income: 1e6, upkeep: 2e5, ...econ }, ...over });
const stateOf = (c, { fx = { rates: { TRY: { perUsd: 40 } } }, date = '2026-03-01', items = [] } = {}) => ({
  session: { settings: { gameDate: date, ...(fx ? { fx } : {}) } }, govs: c ? { TUR: c } : {}, items, profiles: [], groups: [],
});

// ---------------------------------------------------------------- 1. kayit noktasi sunumu

test('1. kayit noktasi onizlemesi ve sunumu bagli degerleri o kaydin kuruyla hesaplar; eski kayitta bugunku kur', () => {
  const me = { id: 'masa', username: 'masa', displayName: 'Kriz Masası', role: 'admin', groupIds: [] };
  const live = { ...stateOf(card({ loans: undefined }), { fx: { rates: { TRY: { perUsd: 40 } } } }), me, profiles: [me], layers: [], palette: [], factions: [], unitTypes: [], battles: [], countries: {} };
  const round = { layers: [], items: [], countries: {}, gameDate: '2026-03-01', govs: { TUR: card({ loans: undefined }) }, fx: { rates: { TRY: { perUsd: 50, ref: 40, refAt: '2026-03-01', was: 40 } } } };
  assert.equal(composeRoundState(live, round).session.settings.fx.rates.TRY.perUsd, 50);
  const shown = publicRoundView(live, round).govs.TUR;
  assert.ok(Math.abs(shown.econ.inflation - 26) < 1e-9, `sunumda 26 olmali, ${shown.econ.inflation} geldi`);
  const { fx: _f, ...old } = round;
  assert.equal(composeRoundState(live, old).session.settings.fx.rates.TRY.perUsd, 40, 'eski kayitta bugunku kur');
  assert.ok(Math.abs(publicRoundView(live, old).govs.TUR.econ.inflation - 20) < 1e-9);
  assert.equal(live.session.settings.fx.rates.TRY.perUsd, 40, 'canli durum degismez');
});

// ---------------------------------------------------------------- 5. onbellek

test('5. ecoSnapshot ve summaryOf: hicbir sey degismediyse bag motoru yeniden calismaz; her girdi degisince yeniden calisir', () => {
  let n = 0;
  M.setLinkView((c, ctx) => { n += 1; return econView(c, ctx); });
  try {
    const items = [plant()];
    const st = stateOf(card(), { items });
    const snap = () => M.ecoSnapshot(st, { desk: true }).get('TUR').monthly;
    const sum = () => M.summaryOf(st.govs.TUR, { state: st, owner: 'TUR', gameDate: st.session.settings.gameDate, desk: true }).monthly;
    const direct = () => econView(st.govs.TUR, { fx: st.session.settings.fx || null, gameDate: st.session.settings.gameDate, state: st }).money.monthly;
    const expectRuns = (label, want) => {
      n = 0;
      assert.equal(snap(), direct(), `${label}: goruntu dogru`);
      assert.equal(sum(), direct(), `${label}: ozet dogru`);
      snap();
      assert.equal(n, want, `${label}: hesap sayisi`);
    };
    expectRuns('ilk', 1);
    expectRuns('ayni', 0);
    st.session = { ...st.session, rev: 7 }; // ilgisiz yama
    items.push({ id: 'i_9', type: 'marker', title: 'İlgisiz' });
    expectRuns('ilgisiz degisiklik', 0);
    st.session.settings = { ...st.session.settings, fx: { rates: { TRY: { perUsd: 50, ref: 40, refAt: '2026-03-01', was: 40 } } } };
    expectRuns('kur', 1);
    st.session.settings.fx.rates.TRY.perUsd = 60; // ayni nesne yerinde degisse de
    expectRuns('kur yerinde', 1);
    st.session.settings.gameDate = '2026-06-01';
    expectRuns('tarih', 1);
    items[0] = plant({}, { income: 3e6 });
    expectRuns('tesis geliri', 1);
    items[0] = plant({ status: 'destroyed' }, { income: 3e6 });
    expectRuns('tesis yok edildi', 1);
    items[0].economy.upkeep = 9e5; items[0].status = 'active'; // yerinde degisim
    expectRuns('tesis yerinde', 1);
    items[0] = plant({}, { income: 3e6, effects: [{ section: 'econ', key: 'interestRate', amount: 5 }] });
    expectRuns('tesis etkisi', 1);
    items.splice(0, 1);
    expectRuns('tesis silindi', 1);
    st.govs.TUR = { ...st.govs.TUR, loans: [{ k: 'ab12', cur: 'EUR', amount: 500000, rate: 6 }] };
    expectRuns('kart (kur yok)', 1);
    st.session.settings.fx.rates.EUR = { perUsd: 0.9 };
    expectRuns('kalem parasinin kuru geldi', 1);
    st.session.settings.fx.rates.ZAR = { perUsd: 18 };
    expectRuns('kartin kullanmadigi para', 0);
    st.govs.TUR = { ...st.govs.TUR, currency: 'QZB' };
    expectRuns('kurgusal kod tanimsiz', 1);
    st.session.settings.fx.custom = [{ code: 'QZB', name: 'Zorbi' }];
    st.session.settings.fx.rates.QZB = { perUsd: 12 };
    expectRuns('kurgusal para tanimlandi', 1);
  } finally {
    M.setLinkView(econView);
  }
});

test('5. rastgele 400 degisiklikte onbellek dogrudan hesapla her adimda ayni (bayat deger yok)', () => {
  let seed = 39;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const items = [];
  const st = { ...stateOf(null, { fx: { rates: { TRY: { perUsd: 40 }, EUR: { perUsd: 0.9 } } }, items }), govs: { TUR: card(), BWA: card({ id: 'BWA', currency: 'EUR' }), ZAF: card({ id: 'ZAF', currency: 'ZAR', model: undefined }) } };
  for (let i = 0; i < 400; i++) {
    const own = pick(['TUR', 'BWA', 'ZAF']);
    const s = st.session.settings;
    const step = Math.floor(rnd() * 8);
    if (step === 0) st.govs[own] = { ...st.govs[own], baseIncome: Math.round(rnd() * 1e9) };
    else if (step === 1) { const c = pick(['TRY', 'EUR', 'ZAR']); s.fx = { rates: { ...s.fx.rates, [c]: { perUsd: 1 + rnd() * 50, ref: 1 + rnd() * 50, refAt: '2026-03-01' } } }; }
    else if (step === 2) s.gameDate = `2026-0${1 + Math.floor(rnd() * 9)}-15`;
    else if (step === 3) items.push(plant({ id: `i_${i}` }, { owner: own, income: Math.round(rnd() * 1e8), effects: rnd() < 0.5 ? [{ section: 'econ', key: 'inflation', amount: 2 }] : undefined }));
    else if (step === 4 && items.length) items.splice(Math.floor(rnd() * items.length), 1);
    else if (step === 5 && items.length) { const k = Math.floor(rnd() * items.length); items[k] = { ...items[k], status: pick(['active', 'damaged', 'destroyed']) }; }
    else if (step === 6) st.govs[own] = { ...st.govs[own], loans: rnd() < 0.3 ? undefined : [{ k: 'ab12', cur: pick(['USD', 'EUR', 'GBP']), amount: rnd() * 1e8, rate: 5 }] };
    else if (step === 7) delete s.fx.rates[pick(['EUR', 'ZAR'])];
    const snap = M.ecoSnapshot(st, { desk: true });
    for (const id of Object.keys(st.govs)) {
      const want = econView(st.govs[id], { fx: s.fx, gameDate: s.gameDate, state: st });
      assert.equal(snap.get(id).monthly, want.money.monthly, `adim ${i}: ${id} aylik net`);
      assert.equal(M.summaryOf(st.govs[id], { state: st, owner: id, gameDate: s.gameDate, desk: true }).monthly, want.money.monthly);
    }
  }
});

test('5. Kriz Masasinin ozeti, yan paneli ve bildirim goruntusu bagli kartin etkin degerini gosterir (derece kaymasi, kur soku payi)', () => {
  const c = card({ model: { ...card().model, off: { 'welfare.stability': -1 } } });
  const st = stateOf(c, { fx: { rates: { TRY: { perUsd: 50, ref: 40, refAt: '2026-03-01', was: 40 } } } });
  assert.equal(M.ecoSnapshot(st, { desk: true }).get('TUR').levels['welfare.stability'], 'low', 'orta + (-1)');
  const sum = M.summaryOf(c, { state: st, owner: 'TUR', gameDate: '2026-03-01', desk: true });
  assert.deepEqual(sum.levels[0], ['stability', 'low']);
  assert.ok(Math.abs(sum.inflation - 26) < 1e-9);
  assert.equal(M.shownCard(c, { state: st, owner: 'TUR', desk: true }).welfare.stability, 'low');
  assert.equal(c.welfare.stability, 'moderate', 'kart degismez');
  // bagli olmayan kart bugunku yoldan; delegenin hazir karti yeniden hesaplanmaz
  const plain = card({ model: undefined, loans: undefined });
  assert.equal(M.shownCard(plain, { state: st, owner: 'TUR', desk: true }), plain);
  const del = card({ model: undefined, welfare: { stability: 'low' } });
  assert.equal(M.shownCard(del, { state: st, owner: 'TUR', desk: false }), del);
});

// ---------------------------------------------------------------- 6. para yazimi tek yardimci

test('6. moneyText ile moneyLabel ayni simge kuralini kullanir: listedeki butun paralar, kurgusal para ve eski ad', () => {
  const fx = { rates: {}, custom: [{ code: 'QZB', name: 'Zorbi', symbol: 'Z' }, { code: 'QAB', name: 'Adsız' }] };
  const codes = [...CURRENCIES.map((c) => c.code), 'QZB', 'QAB', 'Pula', 'R', ''];
  for (const code of codes) {
    for (const v of [12, -1500, 12e6]) {
      assert.equal(FX.moneyLabel(v, code, fx), M.moneyText(v, M.currencyUnit(code, fx)), `${code} ${v}`);
    }
    assert.equal(FX.signedLabel(-300, code, fx), M.signedText(-300, M.currencyUnit(code, fx)), code);
    assert.equal(FX.currencyLabel(code, fx), M.currencyUnit(code, fx), code);
  }
  const sp = (s) => s.replace(/[\u00a0\u202f]/g, ' ');
  assert.equal(sp(FX.moneyLabel(12e6, 'BRL')), 'R$12 Mn', 'para isareti tasiyan simge onde');
  assert.equal(sp(M.moneyText(12e6, M.currencyUnit('MGA'))), '12 Mn Ar', 'yalniz harfli simge arkada');
  assert.equal(sp(M.moneyText(12e6, M.currencyUnit('CZK'))), '12 Mn Kč');
  assert.equal(sp(M.moneyText(12e6, M.currencyUnit('ZAR'))), 'R12 Mn', 'tek harf onde');
  assert.equal(sp(FX.shortMoney(25000, 'BRL', fx, { signed: true })), '+R$25.000'); // SPEC-v39 Asama 4 incelemesi: bir milyonun alti tam yazilir ("B" Bin mi milyar mi belli degildi)
});

test('sahne kapanir', () => { store.reset(); });
