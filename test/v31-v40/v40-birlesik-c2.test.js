// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v40'in kollari arasindaki etkilesimler: kur kaymasi ile
// sablon, "buradan devam et" ve gizli ulke; birlesme ile kasa defteri; gizli ulke ile tarih geri alma; kur bildirimi ile Ctrl+Z. Butun
// ulke rakamlari, kurlar ve tutarlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../yardimcilar/v25-komutanlik-ortak.js'; // sahte DOM (bildirim modulu)
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { templateFromSession, sessionFromTemplate } from '../../server/template.js';

const NOTE = await import('../../public/js/eco-notify.js');
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'sekmeAnahtari_v40c201';
const PUBLIC = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const SQ = { type: 'Polygon', coordinates: [[[20, -25], [24, -25], [24, -21], [20, -21], [20, -25]]] };
const clone = (x) => JSON.parse(JSON.stringify(x));

function scene(date = '2026-01-01') {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Birlesik', admin });
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, ctx = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = () => act('history:undo', {}, { history: history.forTab(s, admin, TAB) });
  const redo = () => act('history:redo', {}, { history: history.forTab(s, admin, TAB) });
  const setDate = (d, extra = {}) => act('session:update', { patch: { settings: { gameDate: d } }, ...extra });
  if (date) setDate(date);
  return { s, admin, act, undo, redo, setDate, other: (kind, payload) => applyOp(s, admin, { kind, ...payload }, {}) };
}
// Enflasyonu %40, parasi TRY (1 $ = 40), ekonomisi bagli ulke
function linked(c, id = 'TUR', econ = {}) {
  c.act('gov:update', { id, patch: { currency: 'TRY', econ: { gdp: 4e13, gdpGrowth: 3, inflation: 40, budget: 1e12, ...econ }, baseIncome: 9e11, baseExpense: 9e11, model: { on: true } } });
  c.act('fx:update', { rates: { TRY: 40 } });
  return c;
}
const rate = (s) => s.settings.fx.rates.TRY.perUsd;

test('sablon ve kur kaymasi: baska tarihte acilan komitede kur ilk aydan kayar (tarihsiz ve tarihli sablon)', () => {
  const c = linked(scene('2030-06-01'));
  c.setDate('2030-07-01');
  for (const withDates of [false, true]) {
    const y = sessionFromTemplate(clone(templateFromSession(c.s, { withDates }).doc), { name: 'Yeni', nameEn: 'New', admin: c.admin });
    const go = (d) => applyOp(y, c.admin, { kind: 'session:update', patch: { settings: { gameDate: d } } }, {});
    go('2025-12-01');
    go('2026-01-01'); // SPEC-v49: tarihli sablonda da ilk ay islenir (baslamamis kart onceki tarihten baslar)
    const was = rate(y);
    assert.equal(y.govs.TUR.model.since, '2025-12-01', 'bagli ekonomi yeni komitenin gununden sayilir');
    go('2026-07-01');
    const f = rate(y) / was;
    assert.ok(f > 1.15 && f < 1.19, `alti ayda (1,40 / 1,02)^0,5 kadar: ${f}`);
  }
});

test('sablon: tarihsiz komitede acilan ekonomi ilk tarih ayin ortasindaysa kuru yalniz kalan gun kadar kaydirir', () => {
  const c = linked(scene(null));
  c.setDate('2026-01-21');
  c.setDate('2026-02-01');
  const f = rate(c.s) / 40;
  assert.ok(Math.abs(f - (1.4 / 1.02) ** (11 / 365)) < 1e-3, String(f));
});

test('"buradan devam et" ve kur kaymasi: yanlis yilda kurulan ekonomi tarih duzelince kuru yeniden kaydirir', () => {
  const c = linked(scene('2035-01-01'));
  c.setDate('2026-02-01', { fromHere: true });
  c.setDate('2026-08-01');
  const f = rate(c.s) / 40;
  assert.ok(f > 1.15 && f < 1.19, String(f));
});

test('gizli ulke ve kur kaymasi: haritaya donen ulke kura yalniz dondugu gunden sonra katilir', () => {
  const c = linked(scene('2026-01-01'));
  c.act('country:update', { code: 'TUR', patch: { hidden: true, visibility: PUBLIC } });
  c.setDate('2026-03-21');
  assert.equal(rate(c.s), 40, 'gizliyken kur oynamaz');
  c.act('country:update', { code: 'TUR', patch: { hidden: false } });
  c.setDate('2026-04-01');
  const f = rate(c.s) / 40;
  assert.ok(Math.abs(f - (1.4 / 1.02) ** (11 / 365)) < 1e-3, String(f));
});

test('birlesme ve defter: "Birlesme" satiri kasanin gercek degisimidir (yuvarlama ve sinir dahil)', () => {
  for (const [a, b] of [[1000.4, 250.31], [1e6 + 0.45, -777.77], [9.9e17, 9e17], [5, 0.04]]) {
    const c = scene();
    c.act('gov:update', { id: 'SYR', patch: { currency: 'USD', econ: { budget: a } } });
    c.act('gov:update', { id: 'LBN', patch: { currency: 'USD', econ: { budget: b } } });
    const was = c.s.govs.SYR.econ.budget;
    c.act('gov:join', { from: 'LBN', into: 'SYR' });
    const card = c.s.govs.SYR;
    const rows = (card.ledger || []).reduce((n, r) => n + r.amount, 0);
    assert.ok(Math.abs(card.econ.budget - was - rows) < 0.005, `${a} + ${b}: kasa ${card.econ.budget - was}, defter ${rows}`);
  }
});

test('birlesme: herkese acik olmayan devletin adi kalan ulkenin defterine yazilmaz', () => {
  for (const mode of ['admin', 'public']) {
    const c = scene();
    const layer = c.act('layer:create', { layer: { name: 'K', visibility: { mode: 'public' } } }).data.layer;
    const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer.id, geometry: SQ, title: 'Kuzey', visibility: { mode } } }).data.item;
    for (const id of ['SYR', st.id]) c.act('gov:update', { id, patch: { currency: 'USD', econ: { budget: 100 } } });
    c.act('gov:join', { from: st.id, into: 'SYR' });
    assert.equal(c.s.govs.SYR.ledger.at(-1).note, mode === 'admin' ? 'Birleşme / Merger' : 'Birleşme / Merger: Kuzey');
  }
});

test('gizli ulke ve tarih: 10 yildan uzun atlayista donan ulke gizlenip Ctrl+Z ile donunce de atlayis geri alininca yurur', () => {
  const c = linked(scene('2026-01-01'));
  const was = clone(c.s.govs.TUR);
  c.setDate('2062-01-01');
  c.act('country:update', { code: 'TUR', patch: { hidden: true, visibility: PUBLIC } });
  c.undo();
  assert.deepEqual(clone(c.s.govs.TUR), was, 'geri al karta dokunmaz');
  c.undo();
  assert.equal(c.s.settings.gameDate, '2026-01-01');
  c.setDate('2026-02-01');
  assert.equal(c.s.govs.TUR.settledThrough, '2026-02-01', 'ekonomi 2062\'de donmus kalmaz');
});

test('kur bildirimi: tarih ilerlemesi Ctrl+Z ile donunce "deger kazandi" ya da "yeniden belirlendi" yazmaz', () => {
  const c = linked(scene('2026-01-01'));
  const snap = () => NOTE.econSnapshot({ govs: c.s.govs, session: { settings: c.s.settings } }, { desk: true });
  const s0 = snap();
  c.setDate('2026-04-01');
  const s1 = snap();
  c.setDate('2026-10-01');
  const s2 = snap();
  assert.match(NOTE.econEventStep(s1, s2, {}).fxText, /^TRY kendiliğinden .* değer kaybetti/);
  c.undo();
  assert.equal(NOTE.econEventStep(s2, snap(), {}).fxText, '');
  c.undo();
  assert.equal(NOTE.econEventStep(s1, snap(), {}).fxText, '');
  assert.equal(NOTE.econEventStep(s2, s0, {}).fxText, '');
  // tarih ayniyken masanin yazdigi kur yine bildirilir
  const before = snap();
  c.act('fx:update', { rates: { TRY: 60 } });
  assert.match(NOTE.econEventStep(before, snap(), {}).fxText, /^TRY kuru yeniden belirlendi/);
});

// other(): oteki masa (bu sekmenin geri al sirasina girmez)
test('iki masa: oteki masa baska bir para ekleyince tarih ilerlemesi geri alininca kayan kur da doner; yeniden ilerleyince ay iki kez kaymaz', () => {
  for (const what of [(c) => c.other('gov:update', { id: 'SYR', patch: { currency: 'SYP' } }), (c) => c.other('fx:update', { rates: { EUR: 0.5 } }),
    (c) => c.other('fx:update', { custom: { add: { code: 'KZY', name: 'Kuzey Lirası', perUsd: 3 } } })]) {
    const c = linked(scene('2026-01-01'));
    c.other('gov:update', { id: 'GRC', patch: { currency: 'EUR' } });
    c.setDate('2026-02-01');
    const once = clone(c.s.settings.fx.rates.TRY);
    assert.ok(once.perUsd > 40);
    what(c);
    const theirs = clone(c.s.settings.fx);
    const r = c.undo();
    assert.equal(r.data.history.skippedCount, 0);
    assert.deepEqual([c.s.settings.gameDate, rate(c.s)], ['2026-01-01', 40]);
    const rest = clone(c.s.settings.fx);
    for (const t of [theirs, rest]) delete t.rates.TRY;
    assert.deepEqual(rest, theirs, 'oteki masanin yazdigi kalir');
    c.redo();
    assert.deepEqual(clone(c.s.settings.fx.rates.TRY), once);
    c.undo();
    c.setDate('2026-02-01');
    assert.deepEqual(clone(c.s.settings.fx.rates.TRY), once, 'ay bir kez kayar');
  }
});

test('iki masa: ayni paranin kurunu oteki masa degistirdiyse o satir kalir ve bildirilir, oteki satirlar doner', () => {
  const c = linked(scene('2026-01-01'));
  c.act('gov:update', { id: 'GRC', patch: { currency: 'EUR', econ: { gdp: 1e12, inflation: 30 }, model: { on: true } } });
  const eur = c.s.settings.fx.rates.EUR.perUsd;
  c.setDate('2026-02-01');
  c.other('fx:update', { shock: { code: 'TRY', pct: -20 } });
  const shocked = clone(c.s.settings.fx.rates.TRY);
  const r = c.undo();
  assert.deepEqual(r.data.history.skipped.map((x) => x.nameEn), ['Exchange rates']);
  assert.deepEqual(clone(c.s.settings.fx.rates.TRY), shocked);
  assert.equal(c.s.settings.fx.rates.EUR.perUsd, eur);
  c.redo();
  assert.deepEqual(clone(c.s.settings.fx.rates.TRY), shocked, 'ileri al da oteki masanin kurunu ezmez');
  assert.ok(c.s.settings.fx.rates.EUR.perUsd > eur);
});

test('iki masa: ulkeyle acilan kur satirini bu arada baska ulke kullandiysa geri al satiri silmez', () => {
  const c = scene('2026-01-01');
  c.act('gov:update', { id: 'GRC', patch: { currency: 'EUR' } });
  c.other('gov:update', { id: 'DEU', patch: { currency: 'EUR' } });
  c.other('gov:update', { id: 'SYR', patch: { currency: 'SYP' } });
  c.undo();
  assert.equal(c.s.govs.GRC, undefined);
  assert.deepEqual(Object.keys(c.s.settings.fx.rates), ['EUR', 'SYP']);
  c.redo();
  assert.equal(c.s.govs.GRC.currency, 'EUR');
});
