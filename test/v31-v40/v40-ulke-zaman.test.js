// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v40 bolum 4, sunucu: alan duzeyi yazim (BR-01), yanlis
// tarihten donus (BR-02), yedekten donuste tarih (BR-03), tarihsiz sablon (BR-04), bos kur tablosu (BR-05), tarih adimlari (BR-09),
// haritada gizli ulke ve birlestirme (B-01). Butun ulke rakamlari, kurlar ve tutarlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { createBackups } from '../../server/backup.js';
import { templateFromSession, sessionFromTemplate } from '../../server/template.js';
import { econView } from '../../shared/econ-link.js';
import { depreciation } from '../../shared/fx.js';
import { filterStateFor } from '../../shared/visibility.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'sekmeAnahtari_v40uz01';
const clone = (x) => JSON.parse(JSON.stringify(x));
const pt = (lng = 36, lat = 34) => ({ type: 'Point', coordinates: [lng, lat] });
const sq = (x, y, d = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
const PUBLIC = { mode: 'public', allowedProfiles: [], allowedGroups: [] };

function scene(date = '2026-01-01') {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Zaman', admin });
  const syr = makeProfile({ username: 'suriye', displayName: 'Suriye', role: 'delegate', passHash: FAKE_HASH });
  s.profiles.push(syr);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { ctx = {}, gap = 5000 } = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += gap) });
    return res;
  };
  const undo = () => act('history:undo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  const redo = () => act('history:redo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  const info = () => history.info(s, admin, TAB);
  const setDate = (d, extra = {}, opts = {}) => act('session:update', { patch: { settings: { gameDate: d } }, ...extra }, opts);
  if (date) setDate(date);
  const layer = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  return { s, admin, syr, act, undo, redo, info, setDate, layer };
}
const content = (s) => clone({ govs: s.govs, items: s.items, countries: s.countries, settings: s.settings });

// ---------------------------------------------------------------- BR-01

test('BR-01: A enflasyonu yazar, o sirada B kredi alir ya da tarihi ilerletir: ikisi de kalir', () => {
  for (const other of ['loan', 'date']) {
    const c = scene();
    c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { budget: 1e12, gdp: 4e13, gdpGrowth: 4, inflation: 20 }, baseIncome: 5e9, baseExpense: 9e9, model: { on: true } } });
    if (other === 'loan') c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 1e9, rate: 5 } });
    else c.setDate('2026-02-01');
    const now = clone(c.s.govs.TUR);
    assert.notEqual(now.econ.budget, 1e12);
    c.act('gov:update', { id: 'TUR', set: { 'econ.inflation': 21 } }); // A'nin ekrani eski kasayi tasiyordu
    const after = c.s.govs.TUR;
    assert.equal(after.econ.inflation, 21);
    assert.equal(after.econ.budget, now.econ.budget, 'kasa B\'nin biraktigi gibi');
    assert.equal(after.econ.gdp, now.econ.gdp);
    assert.deepEqual(after.ledger, now.ledger);
    c.undo();
    assert.deepEqual(clone(c.s.govs.TUR), now, 'tek Ctrl+Z yalniz A\'nin yazimini alir');
  }
});

test('BR-01: set null siler, ust alan ve kalem alani da yazar; gecersiz anahtar ve deger hicbir sey degistirmez; patch bicimi calisir', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', set: { 'econ.gdp': 5e12, 'welfare.stability': 'low', currency: 'TRY', baseIncome: 10 } }); // kart dogar
  assert.deepEqual([c.s.govs.TUR.econ, c.s.govs.TUR.welfare, c.s.govs.TUR.baseIncome, c.s.govs.TUR.settledThrough], [{ gdp: 5e12 }, { stability: 'low' }, 10, '2026-01-01']);
  c.act('gov:update', { id: 'TUR', set: { 'welfare.stability': null, 'extra.econ': [{ label: 'Altın', value: '5 t' }] } });
  assert.equal(c.s.govs.TUR.welfare, undefined);
  assert.deepEqual(c.s.govs.TUR.extra, { econ: [{ label: 'Altın', value: '5 t' }] });
  const k = c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 100, rate: 3 } }).data.k;
  c.act('gov:update', { id: 'TUR', set: { [`loans.${k}.rate`]: 7, [`loans.${k}.due`]: '2027-01-01' } });
  assert.deepEqual(c.s.govs.TUR.loans, [{ k, cur: 'USD', amount: 100, rate: 7, due: '2027-01-01' }]);
  const was = content(c.s);
  for (const set of [{ 'econ.yok': 1 }, { 'econ.gdp': true }, { 'econ.gdp': 1e30 }, { 'welfare.stability': 'cok iyi' }, { econ: {} }, { 'econ.a.b': 1 }, { ledger: [] },
    { [`loans.${k}.amount`]: 5 }, { 'loans.zzzz.rate': 5 }, { [`loans.${k}.rate`]: 900 }, { 'econ.__proto__': 1 }, {}]) {
    assert.throws(() => c.act('gov:update', { id: 'TUR', set }), (e) => !!e.messageEn, JSON.stringify(set));
    assert.deepEqual(content(c.s), was);
  }
  c.act('gov:update', { id: 'TUR', patch: { econ: { gdp: 1 } } });
  assert.deepEqual(c.s.govs.TUR.econ, { gdp: 1 }, 'eski bicim: bolum butun olarak');
});

test('BR-01: art arda ayni alanin yazimi tek adim, baska alan ayri adim', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', set: { 'econ.inflation': 20 } });
  const n = c.info().undo;
  c.act('gov:update', { id: 'TUR', set: { 'econ.inflation': 21 } }, { gap: 5000 });
  c.act('gov:update', { id: 'TUR', set: { 'econ.inflation': 22 } }, { gap: 600 });
  assert.equal(c.info().undo, n + 1);
  c.act('gov:update', { id: 'TUR', set: { 'econ.gdp': 5 } }, { gap: 600 });
  assert.equal(c.info().undo, n + 2);
});

// ---------------------------------------------------------------- BR-02, BR-09

test('BR-02: yanlis yil yazilip tarih geri alininca "buradan devam et" ekonomiyi surdurur; eski istemcinin duz yazimi bugunku gibi', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { budget: 1e12 }, baseIncome: 1e9 } });
  c.act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  c.setDate('2034-01-01');
  c.act('fx:update', { shock: { code: 'TRY', pct: -20 } }); // sok gunu 2034
  const jumped = c.s.govs.TUR.econ.budget;
  c.setDate('2026-02-01');
  assert.equal(c.s.govs.TUR.settledThrough, '2034-01-01', 'duz yazim: gun ileride kalir');
  c.setDate('2026-03-01');
  assert.equal(c.s.govs.TUR.econ.budget, jumped, 'donmus: hicbir sey islenmedi');
  const dep = depreciation(c.s.settings.fx, 'TRY', '2026-03-01');
  const r = c.act('gov:fromHere');
  assert.deepEqual(r.data.fromHere, ['TUR']);
  assert.equal(c.s.govs.TUR.settledThrough, '2026-03-01');
  assert.equal(c.s.govs.TUR.econ.budget, jumped, 'kasa degismez');
  assert.equal(c.s.settings.fx.rates.TRY.refAt, '2026-03-01');
  assert.equal(depreciation(c.s.settings.fx, 'TRY', '2026-03-01'), dep, 'o gunku sok ayni');
  const [next] = c.setDate('2026-04-01').data.settle.settled;
  assert.equal(next.days, 31);
  assert.ok(Math.abs(c.s.govs.TUR.econ.budget - jumped - 1e9) < 1e7, 'sonraki ay islenir');
  c.undo(); c.undo();
  assert.equal(c.s.govs.TUR.settledThrough, '2034-01-01');
  // tarihle ayni islemde
  c.undo(); c.undo();
  assert.equal(c.s.settings.gameDate, '2034-01-01');
  const one = c.info().undo;
  const r2 = c.setDate('2026-02-01', { fromHere: true });
  assert.deepEqual(r2.data.fromHere, ['TUR']);
  assert.equal(c.info().undo, one + 1);
  assert.equal(c.s.govs.TUR.settledThrough, '2026-02-01');
  c.undo();
  assert.deepEqual([c.s.settings.gameDate, c.s.govs.TUR.settledThrough], ['2034-01-01', '2034-01-01'], 'tek Ctrl+Z ikisini de geri alir');
  assert.equal(c.act('gov:fromHere').readOnly, true, 'donmus ulke yoksa degisiklik yok');
});

test('BR-02: 10 yildan uzun atlayista atlanan ulke de "buradan devam et" ile surer; geri al siradaki tarih adimini adiyla bildirir', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', patch: { econ: { budget: 0 }, baseIncome: 31 } });
  assert.deepEqual(c.setDate('2040-01-01').data.settle.skipped, ['TUR']);
  assert.deepEqual(c.info().undoStep.gameDate, { from: '2026-01-01', to: '2040-01-01' });
  c.act('gov:fromHere');
  c.setDate('2040-02-01');
  assert.equal(c.s.govs.TUR.econ.budget, 31);
});

test('BR-09: 0,7 sn arayla iki "+1 ay" iki adimdir; kutuya yazarken olusan ara degerler tek adim', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', patch: { econ: { budget: 0 }, baseIncome: 31 } });
  c.setDate('2026-02-01');
  c.setDate('2026-03-01', {}, { gap: 700 });
  c.undo();
  assert.deepEqual([c.s.settings.gameDate, c.s.govs.TUR.settledThrough], ['2026-02-01', '2026-02-01'], 'bir Ctrl+Z bir ay');
  const n = c.info().undo;
  c.setDate('2026-02-02', { typing: true });
  c.setDate('2026-02-20', { typing: true }, { gap: 700 });
  assert.equal(c.info().undo, n + 1);
  c.setDate('2026-03-20', {}, { gap: 700 });
  assert.equal(c.info().undo, n + 2, 'yazimin hemen ardindan dugme: ayri adim');
  const before = c.info().undo;
  c.act('session:update', { patch: { settings: { conditions: { weather: 'rain' } } } }, { gap: 5000 });
  c.act('session:update', { patch: { settings: { conditions: { weather: 'fog' } } } }, { gap: 700 });
  assert.equal(c.info().undo, before + 1, 'kosullar bugunku gibi birlesir');
});

// ---------------------------------------------------------------- BR-03, BR-05

test('BR-03: otomatik yedekten donunce tarih, saat ve hava da o gune doner; eski yedekte oturum kismindan okunur', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v40-'));
  try {
    const c = scene();
    c.act('gov:update', { id: 'TUR', patch: { econ: { budget: 0 }, baseIncome: 31 } });
    c.act('session:update', { patch: { settings: { conditions: { time: 'night', weather: 'rain' } } } });
    const b = createBackups({ dataDir: dir, db: null });
    const made = await b.backupSession(c.s, { force: true });
    const file = path.join(dir, 'backups', c.s.id, `${made.id}.json`);
    const restore = async () => c.act('backup:restore', { id: made.id }, { ctx: { backup: await b.read(c.s.id, made.id) } });
    const later = () => { c.setDate('2026-07-01'); c.act('session:update', { patch: { settings: { conditions: { time: 'day', weather: 'storm' } } } }); };
    later();
    await restore();
    assert.equal(c.s.settings.gameDate, '2026-01-01');
    assert.deepEqual(c.s.settings.conditions, { time: 'night', weather: 'rain' });
    c.setDate('2026-02-01');
    assert.equal(c.s.govs.TUR.econ.budget, 31, 'ilk "+1 ay" yalniz bir ay isler');
    // eski bicim: data'da tarih yok
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    delete doc.data.gameDate; delete doc.data.conditions; delete doc.data.fx;
    fs.writeFileSync(file, JSON.stringify(doc));
    later();
    c.act('fx:update', { rates: { TRY: 80 } });
    await restore();
    assert.equal(c.s.settings.gameDate, '2026-01-01');
    assert.deepEqual(c.s.settings.conditions, { time: 'night', weather: 'rain' });
    assert.equal(c.s.settings.fx.rates.TRY.perUsd, 80, 'kur alani hic olmayan eski yedekte bugunku kur');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('BR-05: kursuz kayda donunce kur tablosu bosalir; alani olmayan eski kayitta bugunku kur kalir', () => {
  const c = scene('');
  const id = c.act('snapshot:create', { name: 'Boş' }).data.snapshot.id;
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { gdp: 1e12 } } });
  c.act('fx:update', { shock: { code: 'TRY', pct: -50 } });
  const shocked = clone(c.s.settings.fx);
  const snap = c.s.snapshots.find((x) => x.id === id);
  const old = clone(snap);
  c.act('snapshot:restore', { id });
  assert.equal(c.s.govs, undefined);
  assert.equal(c.s.settings.fx, undefined);
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { gdp: 1e12 } } });
  assert.notEqual(c.s.settings.fx.rates.TRY.perUsd, shocked.rates.TRY.perUsd, 'prova kuru degil, baslangic kuru');
  delete old.data.fx;
  c.s.snapshots[c.s.snapshots.findIndex((x) => x.id === id)] = old;
  const now = clone(c.s.settings.fx);
  c.act('snapshot:restore', { id });
  assert.deepEqual(c.s.settings.fx, now);
});

// ---------------------------------------------------------------- BR-04

test('BR-04: tarihsiz sablonda kur soku kapanir, vadeler bosalir; tarihli sablonda ikisi de kalir', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { budget: 1e12, gdp: 4e13, inflation: 20 }, model: { on: true } } });
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 5e9, rate: 4, due: '2026-05-01' } });
  c.act('fx:update', { shock: { code: 'TRY', pct: -30 } });
  const p = c.s.settings.fx.rates.TRY.perUsd;
  const open = (withDates) => sessionFromTemplate(clone(templateFromSession(c.s, { withDates }).doc), { name: 'Yeni', nameEn: '', admin: c.admin });
  const plain = open(false);
  assert.deepEqual(plain.settings.fx.rates.TRY, { perUsd: p });
  assert.deepEqual(plain.govs.TUR.loans.map((l) => [l.amount, l.rate, l.due]), [[5e9, 4, undefined]]);
  const dated = open(true);
  assert.equal(dated.settings.fx.rates.TRY.refAt, '2026-01-01');
  assert.equal(dated.govs.TUR.loans[0].due, '2026-05-01');
});

// ---------------------------------------------------------------- B-01: gizli ulke

test('B-01: haritada gizli ulke islenmez, karti durur; geri gelince arada gecen aylar islenmez', () => {
  const c = scene();
  for (const id of ['LBN', 'SYR']) c.act('gov:update', { id, patch: { econ: { budget: 0 }, baseIncome: 31 } });
  c.act('country:update', { code: 'LBN', patch: { hidden: true, visibility: PUBLIC } });
  c.act('country:update', { code: 'SYR', patch: { visibility: { mode: 'admin' } } }); // izleyiciye kapali: gizli degil, islenir
  const card = clone(c.s.govs.LBN);
  const r = c.setDate('2026-02-01');
  assert.deepEqual(r.data.settle.settled.map((x) => x.id), ['SYR']);
  assert.deepEqual(clone(c.s.govs.LBN), card);
  c.act('gov:settle', { ids: ['LBN'], through: '2026-02-01' });
  assert.deepEqual(clone(c.s.govs.LBN), card, 'elle isleme de atlar');
  c.setDate('2026-03-01');
  c.act('country:update', { code: 'LBN', patch: { hidden: false } });
  assert.deepEqual([c.s.govs.LBN.econ.budget, c.s.govs.LBN.settledThrough], [0, '2026-03-01']);
  c.setDate('2026-04-01');
  assert.equal(c.s.govs.LBN.econ.budget, 31, 'yalniz donusten sonraki ay');
  c.undo(); c.undo();
  assert.deepEqual([c.s.countries.LBN.hidden, clone(c.s.govs.LBN)], [true, card], 'geri getirme tek Ctrl+Z ile doner');
});

test('B-01: donmus ulke gizlenip Ctrl+Z ile donerse karti aynen kalir: yanlis tarih atlayisi da geri alinabilir', () => {
  const c = scene();
  c.act('gov:update', { id: 'LBN', patch: { econ: { budget: 0 }, baseIncome: 31 } });
  const was = clone(c.s.govs.LBN);
  c.setDate('2035-01-01');
  c.setDate('2026-02-01');
  const frozen = clone(c.s.govs.LBN);
  c.act('country:update', { code: 'LBN', patch: { hidden: true, visibility: PUBLIC } });
  c.undo();
  assert.deepEqual(clone(c.s.govs.LBN), frozen);
  c.undo(); c.undo();
  assert.deepEqual([c.s.settings.gameDate, clone(c.s.govs.LBN)], ['2026-01-01', was]);
});

// ---------------------------------------------------------------- B-01: birlestirme

// Suriye (1 $ = 100 SYP) ve Lubnan (1 $ = 1000 LBP); Lubnan'in limani ve borc kalemi var
function levant({ model = false } = {}) {
  const c = scene();
  c.act('gov:update', { id: 'SYR', patch: { currency: 'SYP', econ: { population: 20e6, gdp: 1e12, budget: 100e9, debt: 50e9, exports: 10e9, imports: 20e9, inflation: 30, laborForce: 8e6, unemployed: 1e6 }, welfare: { stability: 'moderate' }, baseIncome: 5e9, baseExpense: 6e9 } });
  c.act('gov:update', { id: 'LBN', patch: { currency: 'LBP', econ: { population: 5e6, gdp: 20e12, budget: 1e12, debt: 3e12, exports: 4e12, imports: 9e12, inflation: 90, laborForce: 2e6, employed: 1.5e6 }, welfare: { stability: 'none' }, baseIncome: 70e9, baseExpense: 80e9 } });
  c.act('fx:update', { rates: { SYP: 100, LBP: 1000 } });
  const k = c.act('gov:loan', { id: 'LBN', action: 'record', loan: { cur: 'USD', amount: 1e6, rate: 5 } }).data.k;
  const port = c.act('item:create', { item: { type: 'marker', layerId: c.layer.id, geometry: pt(), title: 'Liman', economy: { kind: 'port', owner: 'LBN', income: 1e9, upkeep: 1e8, effects: [{ section: 'econ', key: 'exports', amount: 2e9 }] } } }).data.item;
  if (model) for (const id of ['SYR', 'LBN']) c.act('gov:model', { id, action: 'on' });
  return { ...c, k, port };
}
const joinStep = { kind: 'gov:join', from: 'LBN', into: 'SYR' };
const hideStep = { kind: 'country:update', code: 'LBN', patch: { hidden: true, visibility: PUBLIC } };

test('B-01: birlestirme sayilari kurla toplar, kalemleri ve tesisleri gecirir, oranlara dokunmaz; tek Ctrl+Z hepsini geri alir', () => {
  const c = levant();
  const was = content(c.s);
  const r = c.act('country:batch', { steps: [joinStep, hideStep], title: 'Birleştirdi: Lübnan → Suriye', titleEn: 'Merged' });
  assert.deepEqual(r.data.joined, [{ from: 'LBN', into: 'SYR', card: true, money: true, facilities: 1 }]);
  const syr = c.s.govs.SYR;
  assert.deepEqual(syr.econ, {
    gdp: 3e12, inflation: 30, population: 25e6, budget: 200e9, exports: 410e9, imports: 920e9, debt: 350e9, laborForce: 10e6, unemployed: 1.5e6,
  });
  assert.deepEqual(syr.welfare, { stability: 'moderate' });
  assert.deepEqual([syr.baseIncome, syr.baseExpense], [12e9, 14e9]);
  assert.deepEqual(syr.loans, [{ k: c.k, cur: 'USD', amount: 1e6, rate: 5 }]);
  assert.equal(syr.ledger.at(-1).amount, 100e9, 'defter kasayi tutar');
  const port = c.s.items.find((x) => x.id === c.port.id);
  assert.deepEqual(port.economy, { kind: 'port', owner: 'SYR', income: 1e8, upkeep: 1e7, effects: [{ section: 'econ', key: 'exports', amount: 2e8 }] });
  assert.equal(c.s.govs.LBN.econ.population, 5e6, 'kalkan ulkenin karti silinmez');
  const after = content(c.s);
  c.undo();
  assert.deepEqual(content(c.s), was);
  c.redo();
  assert.deepEqual(content(c.s), after);
});

test('B-01: kur yoksa para katilmaz, kisi sayilari ve tesisler gecer; kalan ulkenin karti yoksa yalniz tesisler', () => {
  const c = levant();
  c.act('fx:update', { rates: { LBP: null } });
  const r = c.act('gov:join', { from: 'LBN', into: 'SYR' });
  assert.deepEqual([r.data.joined[0].money, r.data.joined[0].facilities], [false, 1]);
  assert.deepEqual([c.s.govs.SYR.econ.population, c.s.govs.SYR.econ.gdp, c.s.govs.SYR.econ.budget, c.s.govs.SYR.baseIncome], [25e6, 1e12, 100e9, 5e9]);
  const d = levant();
  d.act('gov:reset', { id: 'SYR' });
  assert.equal(d.act('gov:join', { from: 'LBN', into: 'SYR' }).data.joined[0].card, false);
  assert.equal(d.s.govs.SYR, undefined);
  assert.equal(d.s.items.find((x) => x.id === d.port.id).economy.owner, 'SYR');
  assert.throws(() => d.act('gov:join', { from: 'XXXX', into: 'SYR' }), /bulunamadı/);
});

test('B-01: bagli ekonomide birlesme sok sayilmaz: oranlar ve dereceler birlesmeden onceki gibi gorunur, GSYIH toplamdir', () => {
  const c = levant({ model: true });
  c.setDate('2026-06-01');
  c.act('gov:update', { id: 'SYR', set: { 'econ.interestRate': 40, 'econ.tariff': 12 } });
  const view = (id) => econView({ ...c.s.govs[id], id }, { fx: c.s.settings.fx, gameDate: c.s.settings.gameDate, state: c.s }).card;
  const syr = clone(view('SYR'));
  const lbn = clone(view('LBN'));
  c.act('country:batch', { steps: [joinStep, hideStep] });
  const now = view('SYR');
  for (const k of ['inflation', 'gdpGrowth']) if (typeof syr.econ[k] === 'number') assert.ok(Math.abs(now.econ[k] - syr.econ[k]) < 0.01, `${k}: ${syr.econ[k]} -> ${now.econ[k]}`);
  assert.equal(now.welfare.stability, syr.welfare.stability);
  // kur ay baslarinda enflasyon farkiyla kaydi (E-08): katilan para o gunku kurla cevrilir
  const R = c.s.settings.fx.rates;
  const f = (R.SYP ? R.SYP.perUsd : 1) / (R.LBP ? R.LBP.perUsd : 1);
  assert.ok(Math.abs(now.econ.gdp / (syr.econ.gdp + lbn.econ.gdp * f) - 1) < 1e-6);
  assert.ok(Math.abs(now.econ.population - syr.econ.population - lbn.econ.population) <= 1);
});

test('B-01: yayin bekleyen birlesmede ulke durumu yayinla katilir; delege onceden bir sey goremez; gizli ekonomi acilmaz', () => {
  const c = levant();
  c.act('gov:update', { id: 'LBN', patch: { secret: ['econ'] } });
  const draft = (code, pending) => ({ kind: 'country:update', code, patch: { pending, visibility: PUBLIC, draftOnly: true } });
  const linked = (code, id) => ({ kind: 'country:update', code, patch: { linked: [{ kind: 'country', id }] } });
  const seen = () => clone(filterStateFor({ ...c.s, me: c.syr }, c.syr)).govs;
  const was = seen();
  c.act('country:batch', { steps: [draft('SYR', { name: 'Birleşik' }), draft('LBN', { hidden: true, govInto: 'SYR' }), linked('SYR', 'LBN'), linked('LBN', 'SYR')] });
  assert.equal(c.s.countries.LBN.pending.govInto, 'SYR');
  assert.deepEqual(seen(), was, 'yayindan once delegenin gordugu ayni');
  assert.deepEqual(c.setDate('2026-02-01').data.settle.settled.map((x) => x.id).sort(), ['LBN', 'SYR'], 'yayina kadar iki ulke de islenir');
  const before = content(c.s);
  const r = c.act('publish:linked', { entityKind: 'country', id: 'SYR', visibility: PUBLIC });
  assert.equal(r.data.joined.length, 1);
  assert.equal(c.s.countries.LBN.hidden, true);
  assert.equal(c.s.countries.LBN.govInto, undefined);
  assert.equal(c.s.govs.SYR.econ.population, 25e6);
  assert.deepEqual(c.s.govs.SYR.secret, ['econ'], 'Lubnan\'in gizli ekonomisi toplamdan okunmaz');
  c.undo();
  assert.deepEqual(content(c.s), before, 'yayin tek Ctrl+Z ile doner');
  c.act('country:update', { code: 'LBN', patch: { pending: null } });
  c.act('publish:linked', { entityKind: 'country', id: 'SYR', visibility: PUBLIC });
  assert.equal(c.s.govs.SYR.econ.population, 20e6, 'taslak atilinca durum katilmaz');
});

test('B-01: zincir birlesme ayni yayinda: B once A\'ya, A sonra C\'ye katilir; yazilis sirasi ne olursa olsun ucu de C\'de', () => {
  for (const order of [['LBN', 'CYP'], ['CYP', 'LBN']]) {
    const c = levant();
    c.act('gov:update', { id: 'CYP', patch: { currency: 'USD', econ: { population: 1e6 } } });
    const into = { LBN: 'SYR', CYP: 'LBN' };
    c.act('country:batch', { steps: [
      { kind: 'country:update', code: 'SYR', patch: { pending: { name: 'Birleşik' }, visibility: PUBLIC, linked: [{ kind: 'country', id: 'LBN' }, { kind: 'country', id: 'CYP' }] } },
      ...order.map((code) => ({ kind: 'country:update', code, patch: { pending: { hidden: true, govInto: into[code] }, visibility: PUBLIC } })),
    ] });
    c.act('publish:linked', { entityKind: 'country', id: 'SYR', visibility: PUBLIC });
    assert.equal(c.s.govs.SYR.econ.population, 26e6, order.join());
  }
});

test('B-01: devlet ogesi birlesince karti ogeyle gider, sayilari kalan ulkeye gecer', () => {
  const c = levant();
  // denizde: karadaki devlet ulkelerin payini kendiliginden alirdi (SPEC-v46 2)
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: c.layer.id, title: 'Trablus', geometry: sq(-30, 34) } }).data.item;
  c.act('gov:update', { id: st.id, patch: { econ: { population: 1e6, budget: 5 }, currency: 'SYP' } });
  const was = content(c.s);
  c.act('country:batch', { steps: [{ kind: 'gov:join', from: st.id, into: 'SYR' }, { kind: 'item:delete', id: st.id }] });
  assert.equal(c.s.govs[st.id], undefined);
  assert.equal(c.s.govs.SYR.econ.population, 21e6);
  c.undo();
  assert.deepEqual(content(c.s), was);
});

test('B-01 ve E-06: birlesmede borcun ortalama faizi agirlikli kalir, sabitlenen alanlar kaybolmaz, aylik faiz toplanir', () => {
  const c = levant();
  c.act('gov:update', { id: 'SYR', set: { 'econ.interestRate': 10 } });
  c.act('gov:update', { id: 'LBN', set: { 'econ.interestRate': 40 } });
  for (const id of ['SYR', 'LBN']) c.act('gov:model', { id, action: 'on' });
  c.act('gov:model', { id: 'SYR', action: 'pin', key: 'econ.exports' });
  const faiz = (id) => econView({ ...c.s.govs[id], id }, { fx: c.s.settings.fx, gameDate: c.s.settings.gameDate, state: c.s }).money.parts.int;
  const once = faiz('SYR') + faiz('LBN') / 10;
  c.act('country:batch', { steps: [joinStep, hideStep] });
  const m = c.s.govs.SYR.model;
  assert.deepEqual(m.pin, ['econ.exports']);
  assert.ok(Math.abs(m.debtRate - (50 * 10 + 300 * 40) / 350) < 1e-3, String(m.debtRate)); // 50 ve 300 Mr
  assert.ok(Math.abs(faiz('SYR') / once - 1) < 1e-3, `${once} -> ${faiz('SYR')}`);
});
