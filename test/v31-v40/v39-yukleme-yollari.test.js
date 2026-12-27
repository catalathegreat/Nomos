// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v39 Asama 2, yukleme yollari (2.5, 11): bes yolun
// gidis-donusunde yeni alanlar (settings.fx, loans, model, yeni bolum alanlari, defter satirinin src ve loan alanlari) dusmez: oturum
// dosyasi (upgradeSession), sablon (templateFromSession -> sessionFromTemplate), kayit noktasi (snapshot:create -> snapshot:restore),
// otomatik yedek (backup:restore) ve proje ice aktarma (sessionFromProject). Asama 3: kayit noktasi ve yedek kur tablosunu da tasir
// (eski kayitta yoksa bugunku kalir; test/v39-a3-sunucu.test.js sinar). Butun kurlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile, upgradeSession, roundContent } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { sessionFromProject, PROJECT_FORMAT } from '../../server/routes.js';
import { templateFromSession, sessionFromTemplate } from '../../server/template.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ser = (s) => JSON.stringify(s);
const TAB = 'sekmeAnahtari_v39yuk01';

// Yeni alanlarin hepsini tasiyan komite: TRY ve kurgusal para, borc kalemleri (biri vadeli), bagli ekonomi (kayma ve sabitleme),
// tarih ilerlemesinin src satiri ve son ozeti, yeni bolum alanlari
function richSession() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Yollar', admin });
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { ctx = {} } = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  act('session:update', { patch: { settings: { gameDate: '2026-02-28' } } });
  act('gov:update', { id: 'TUR', patch: {
    currency: 'TRY',
    econ: { budget: 1e7, inflation: 20, interestRate: 45, gdp: 1.2e12, gdpGrowth: 3, popGrowth: 1.2, foreignOwnership: 30, population: 8.5e7 },
    welfare: { stability: 'moderate', workHours: 9, urbanShare: 77 }, health: { lifeYears: 78 },
    baseIncome: 5e6, baseExpense: 4e6,
  } });
  act('fx:update', { rates: { TRY: 40 } });
  act('fx:update', { custom: { add: { code: 'QZB', name: 'Zorbi', symbol: 'Z', perUsd: 12 } } });
  act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 100000, rate: 6, due: '2031-03-01', from: 'IMF', note: 'Liman' } });
  act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'QZB', amount: 500, rate: 2 } });
  act('gov:model', { id: 'TUR', action: 'on' });
  act('gov:model', { id: 'TUR', action: 'pin', key: 'econ.imports' });
  act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  act('session:update', { patch: { settings: { gameDate: '2026-03-31' } } });
  return { s, admin, act };
}

function assertRich(card, label) {
  assert.equal(card.currency, 'TRY', label);
  assert.deepEqual(card.loans.map((l) => [l.cur, l.amount]), [['USD', 100000], ['QZB', 500]], `${label}: kalemler`);
  assert.equal(card.model.v, 1, `${label}: model`);
  assert.deepEqual(card.model.pin, ['econ.imports'], `${label}: sabitleme`);
  assert.ok(card.model.price > 1, `${label}: fiyat endeksi`);
  assert.equal(card.econ.popGrowth, 1.2, `${label}: yeni alan`);
  assert.equal(card.welfare.urbanShare, 77, `${label}: yeni alan`);
  assert.equal(card.health.lifeYears, 78, `${label}: yeni alan`);
}

test('hazirlik: zengin komite yeni alanlarin hepsini tasir', () => {
  const { s } = richSession();
  const card = s.govs.TUR;
  assertRich(card, 'oturum');
  assert.ok(card.ledger.some((r) => r.loan && r.loan.kind === 'take'), 'defter loan');
  assert.ok(card.ledger.some((r) => r.src && r.src.fxi), 'defter src');
  assert.equal(card.model.last.date, '2026-03-31');
  assert.ok(s.settings.fx.rates.TRY.ref, 'sok referansi');
  assert.deepEqual(s.settings.fx.custom, [{ code: 'QZB', name: 'Zorbi', symbol: 'Z' }]);
});

test('1. oturum dosyasi: ac-kaydet bayt bayt ayni; hicbir yeni alan dusmez', () => {
  const { s } = richSession();
  const text = ser(s);
  assert.equal(ser(upgradeSession(JSON.parse(text), () => {})), text);
});

test('2. sablon: kur tablosu (was haric), kalemler ve model gelir; model.last ve defter sifirlanir', () => {
  const { s, admin } = richSession();
  const { doc } = templateFromSession(s);
  assert.deepEqual(Object.keys(doc.settings.fx), ['rates', 'custom', 'auto']);
  for (const e of Object.values(doc.settings.fx.rates)) assert.equal('was' in e, false);
  const fresh = sessionFromTemplate(JSON.parse(ser(doc)), { name: 'Yeni', admin });
  assert.deepEqual(fresh.settings.fx, doc.settings.fx, 'kur tablosu yeni oturumda');
  const card = fresh.govs.TUR;
  assertRich(card, 'sablon');
  assert.equal(card.model.last, undefined, 'tarih ozeti sifirlanir');
  assert.equal(card.ledger, undefined, 'defter sifirlanir');
  assert.equal(ser(upgradeSession(JSON.parse(ser(fresh)), () => {})), ser(fresh), 'sablondan dogan oturum ac-kaydet ayni');
});

test('3. kayit noktasi: kalemler, model, defter satirlari ve kur tablosu birlikte doner', () => {
  const { s, act } = richSession();
  const fxSaved = ser(s.settings.fx);
  act('snapshot:create', { name: 'Önce' });
  const snap = s.snapshots.at(-1);
  const saved = ser(s.govs.TUR);
  const k = s.govs.TUR.loans[1].k;
  act('gov:loan', { id: 'TUR', action: 'remove', k });
  act('gov:model', { id: 'TUR', action: 'off' });
  act('fx:update', { rates: { TRY: 70 } });
  act('snapshot:restore', { id: snap.id });
  assert.equal(ser(s.govs.TUR), saved, 'kart (kalemler, model, defter) aynen doner');
  assert.equal(ser(s.settings.fx), fxSaved, 'kur tablosu kayit noktasiyla doner (Asama 3)');
});

test('4. otomatik yedek: kalemler ve model doner', () => {
  const { s, act } = richSession();
  const data = roundContent(s);
  const saved = ser(s.govs.TUR);
  act('gov:model', { id: 'TUR', action: 'off' });
  act('gov:loan', { id: 'TUR', action: 'remove', k: s.govs.TUR.loans[0].k });
  act('backup:restore', { id: '20261215-101010-000' }, { ctx: { backup: { id: '20261215-101010-000', createdAt: 1, data: JSON.parse(ser(data)) } } });
  assert.equal(ser(s.govs.TUR), saved);
});

test('5. proje ice aktarma: kur tablosu ve kartlarin yeni alanlari gelir', () => {
  const { s } = richSession();
  const profiles = [{ id: 'p_masa000001', username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH }];
  const project = JSON.parse(ser({
    format: PROJECT_FORMAT, version: 1, name: 'Proje', profiles, layers: [], items: [], countries: {},
    settings: s.settings, govs: s.govs,
  }));
  const out = sessionFromProject(project);
  assert.deepEqual(out.settings.fx, s.settings.fx);
  assertRich(out.govs.TUR, 'proje');
  assert.equal(ser(out.govs.TUR.ledger), ser(s.govs.TUR.ledger), 'defter satirlari (src, loan)');
});
