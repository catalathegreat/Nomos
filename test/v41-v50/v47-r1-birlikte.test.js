// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v47: dort kolun ve v46'nin islemleri bir arada
// (docs/denetim/v47-2026-12-19/capraz-r1.md). Ulkeden ulkeye para, toplu silme, birlesme, geri getirme, isgal, iki masanin geri alisi.
// Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, borderOf, box, cross, minus, union, copy, PUB } from '../yardimcilar/v46-toprak-ortak.js';
import { applyOp, makeProfile } from '../../server/ops.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { mergeCard } from '../../server/undo-gov.js';
import { offMap } from '../../shared/gov.js';
import { conv } from '../../shared/fx.js';
import { heldRows } from '../../shared/world-inputs.js';
import { sharePlan } from '../../shared/gov-share.js';

const near = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg} ${a} / ${b}`);
const side = (id, geometry) => (id.startsWith('i_') ? { kind: 'item:update', id, patch: { geometry } } : { kind: 'country:update', code: id, patch: { geometry, visibility: PUB } });
const X = 'i_dogu00000001';
const EAST = cross(borderOf('TUR'), box(36, 34, 46, 43));
const FAR = cross(borderOf('IRQ'), box(44, 28, 50, 33));
const USD = 1e10;

// Haritadaki ulkelerin toplam net varligi ($): kasa, eksi borc, arti haritadaki ulkelerden alacak
function worth(s) {
  const usd = (v, cur) => conv(v || 0, cur, 'USD', s.settings.fx) || 0;
  const ids = Object.keys(s.govs).filter((id) => !offMap(s, id));
  return ids.reduce((n, id) => {
    const g = s.govs[id];
    const own = (g.econ.budget || 0) - (g.econ.debt || 0) - ((g.model || {}).raised || 0);
    return n + usd(own, g.currency) - (g.loans || []).reduce((m, l) => m + (ids.includes(l.lender) ? 0 : usd(l.amount, l.cur)), 0);
  }, 0);
}
const split = (c, from, geometry, id = X) => c.act('country:batch', { steps: [{ kind: 'item:create', item: { id, type: 'polygon', kind: 'state', layerId: c.layer, title: 'Doğu', geometry, visibility: PUB } }, side(from, minus(c.border(from), geometry))] });
const join = (c, from, into) => [side(into, union(c.border(into), c.border(from))), { kind: 'gov:join', from, into }, { kind: 'country:update', code: from, patch: { hidden: true, visibility: PUB } }];
const pay = (from, to, mode = 'grant', amount = USD) => ['gov:pay', { from, to, amount, cur: 'USD', mode, ...(mode === 'loan' ? { rate: 3 } : {}) }];
const date = (c, gameDate) => c.act('session:update', { patch: { settings: { gameDate } } });
const loansOf = (c, id) => (c.s.govs[id].loans || []).filter((l) => l.amount === USD);

test('silinen ülkenin verdiği borç toprağıyla mirasçıya geçer; borçlu mirasçının kendisiyse kapanır; sahipsiz kalırsa alacaklısız kalır', () => {
  for (const to of ['GRC', 'TUR']) for (const back of [true, false]) {
    const c = scene({ countries: ['TUR', 'GRC'], fill: true });
    split(c, 'TUR', EAST);
    c.act(...pay(X, to, 'loan'));
    const was = worth(c.s);
    const before = copy([c.s.govs, c.s.items]);
    if (back) c.act('country:batch', { steps: [side('TUR', union(c.border('TUR'), EAST)), { kind: 'item:delete', id: X }] });
    else c.act('item:delete', { id: X });
    if (back) near(worth(c.s), was, 1e-9, `toplam ${to}`);
    assert.deepEqual(loansOf(c, to).map((l) => l.lender), back && to === 'TUR' ? [] : [back ? 'TUR' : undefined], `${to} ${back}`);
    c.undo();
    assert.deepEqual(copy([c.s.govs, c.s.items]), before);
  }
});

test('toprağı iki ülkeye dönen silinmiş ülkenin alacağı en çok alanındır, toplam yerinde', () => {
  const c = scene({ countries: ['TUR', 'IRQ', 'GRC'], fill: true });
  split(c, 'TUR', EAST);
  c.act('country:batch', { steps: [side(X, union(EAST, FAR)), side('IRQ', minus(borderOf('IRQ'), FAR))] });
  c.act(...pay(X, 'GRC', 'loan'));
  const was = worth(c.s);
  c.act('country:batch', { steps: [side('TUR', union(c.border('TUR'), EAST)), side('IRQ', union(c.border('IRQ'), FAR)), { kind: 'items:delete', ids: [X] }] });
  near(worth(c.s), was, 1e-6);
  assert.deepEqual(loansOf(c, 'GRC').map((l) => l.lender), ['TUR']);
});

test('toprağının çoğu sahipsiz kalan silinmiş ülkenin alacağı küçük parçayı alana geçmez', () => {
  const c = scene({ countries: ['TUR', 'GRC'], fill: true });
  split(c, 'TUR', EAST);
  c.act(...pay(X, 'GRC', 'loan'));
  c.act('country:batch', { steps: [side('TUR', union(c.border('TUR'), cross(EAST, box(42, 34, 46, 43)))), { kind: 'item:delete', id: X }] });
  assert.deepEqual(loansOf(c, 'GRC').map((l) => l.lender), [undefined]);
});

// Iki masa, ayri geri al siralari
function desks(opt) {
  const c = scene({ fill: true, ...opt });
  const two = makeProfile({ username: 'masa2', displayName: 'İkinci Masa', role: 'admin', passHash: c.admin.passHash });
  c.s.profiles.push(two);
  const h = createHistory();
  let clock = 5e6;
  const run = (by, kind, p = {}) => {
    const tab = `sekme_${by.username}_00001`;
    const before = captureHistory(c.s, captureState(c.s));
    const res = applyOp(c.s, by, { kind, ...p }, kind.startsWith('history:') ? { history: h.forTab(c.s, by, tab) } : {});
    if (!res.readOnly) h.record(c.s, { profile: by, tab, op: { kind, ...p }, res, before, now: (clock += 5000) });
    return res;
  };
  return { ...c, one: (...a) => run(c.admin, ...a), two: (...a) => run(two, ...a) };
}

test('öteki masa ülkeyi bu arada birleştirdiyse ödeme ve borç geri alınmaz: para haritada çoğalmaz ya da kaybolmaz', () => {
  const loan = ['gov:loan', { id: 'SYR', action: 'take', loan: { cur: 'USD', amount: USD, rate: 3, lender: 'TUR' } }];
  for (const op of [pay('TUR', 'SYR'), pay('TUR', 'SYR', 'loan'), loan]) for (const gone of ['SYR', 'TUR']) {
    const c = desks({ countries: ['TUR', 'SYR', 'GRC'] });
    c.one(...op);
    c.two('country:batch', { steps: join(c, gone, 'GRC') });
    const [was, govs] = [worth(c.s), copy(c.s.govs)];
    assert.equal(c.one('history:undo').readOnly, true);
    assert.equal(worth(c.s), was);
    assert.deepEqual(copy(c.s.govs), govs);
  }
});

test('gelen para aynen başka ülkeye gönderildiyse ilk ödemenin geri alınması onu alan kasadan düşer', () => {
  const c = desks({ countries: ['TUR', 'SYR', 'GRC'] });
  const cash = (id) => c.s.govs[id].econ.budget;
  const start = ['TUR', 'SYR', 'GRC'].map(cash);
  c.one(...pay('TUR', 'SYR'));
  c.two(...pay('SYR', 'GRC'));
  const was = worth(c.s);
  assert.equal(cash('SYR'), start[1], 'kasa eski tutarında');
  c.one('history:undo');
  near(worth(c.s), was, 1e-9);
  assert.equal(cash('TUR'), start[0]);
  assert.ok(cash('SYR') < start[1]);
  assert.equal(c.s.govs.SYR.ledger.length, 1, 'yalnız öteki masanın satırı kalır');
  c.two('history:undo');
  assert.deepEqual(['TUR', 'SYR', 'GRC'].map(cash), start);
});

test('aynı satır iki kez yazılmışsa birinin geri alınması bir satır düşürür', () => {
  const row = { date: '2026-01-01', amount: 5, note: 'x' };
  const card = (budget, ...ledger) => ({ id: 'TUR', econ: { budget }, ledger });
  const other = { date: '2026-01-02', amount: 7, note: 'öteki masa' };
  const out = mergeCard(card(17, row, row, other), card(10, row, row), card(5, row));
  assert.deepEqual([out.econ.budget, out.ledger], [12, [row, other]]);
});

test('birleşip geri getirilen ülke, ay içinde aldığı borcu ikinci kez getirmez', () => {
  // ic borcu 0 bilinen ve hic bilinmeyen ulke
  for (const debt of [0, undefined]) {
    const c = scene({ countries: ['GRC', 'SYR'], fill: debt === 0 ? true : ['baseIncome', 'baseExpense'] });
    c.act('gov:update', { id: 'GRC', set: { 'econ.debt': debt ?? null, baseIncome: 5e9, baseExpense: 9e9 } });
    c.act('gov:update', { id: 'SYR', set: { 'econ.debt': 0 } });
    date(c, '2026-01-20');
    assert.equal(c.s.govs.GRC.econ.debt, debt);
    assert.ok(c.s.govs.GRC.model.raised > 0);
    const was = worth(c.s);
    const syr = c.border('SYR');
    c.act('country:batch', { steps: join(c, 'GRC', 'SYR') });
    near(worth(c.s), was, 1e-6, 'birleşince');
    c.act('gov:update', { id: 'SYR', set: { 'econ.debt': 0 } }); // masa borcu kapatti
    const paid = worth(c.s);
    c.act('country:batch', { steps: [side('SYR', syr), { kind: 'country:update', code: 'GRC', patch: { hidden: false } }] });
    near(worth(c.s), paid, 1e-6, `dönünce ${debt}`);
  }
});

test('borcu ay içinde birikmiş ülke, bağlı ekonomisi kapalı ülkeye katılınca borç kaybolmaz', () => {
  const c = scene({ countries: ['GRC', 'SYR'], fill: ['baseIncome', 'baseExpense'] });
  c.act('gov:update', { id: 'GRC', set: { 'econ.debt': null, baseIncome: 5e9, baseExpense: 9e9 } });
  date(c, '2026-01-20');
  c.act('gov:model', { id: 'SYR', action: 'off' });
  const was = worth(c.s);
  const raised = c.s.govs.GRC.model.raised;
  assert.ok(raised > 0);
  c.act('country:batch', { steps: join(c, 'GRC', 'SYR') });
  near(worth(c.s), was, 1e-6);
  near(c.s.govs.SYR.econ.debt, conv(raised, 'EUR', 'SYP', c.s.settings.fx), 1e-6);
  c.undo();
  c.give('GRC', 'SYR', cross(c.border('GRC'), box(19, 34, 23, 42)));
  assert.ok(c.s.govs.GRC.model.raised < 0.9 * raised);
  near(worth(c.s), was, 1e-6, 'toprak verince');
});

test('borcunu ödemiş ülke birleşip geri getirilince kalan ülke borç yükü altında kalmaz', () => {
  const c = scene({ countries: ['SYR', 'UKR'], fill: true });
  const load = (id) => c.view(id).calc.debtLoad || 0;
  c.act('gov:update', { id: 'UKR', set: { 'econ.budget': c.s.govs.UKR.econ.gdp * 2 } });
  for (const { k } of c.s.govs.UKR.loans) c.act('gov:loan', { id: 'UKR', action: 'repay', k });
  const syr = c.border('SYR');
  c.act('country:batch', { steps: join(c, 'UKR', 'SYR') });
  assert.equal(load('SYR'), 0);
  c.act('country:batch', { steps: [side('SYR', syr), { kind: 'country:update', code: 'UKR', patch: { hidden: false } }] });
  assert.ok(load('SYR') < 0.5, `${load('SYR')}`);
});

test('geçimlik çalışanı bilinmeyen ülkeden dönen ülkede çalışan sayısı iş gücünü aşmaz', () => {
  const c = scene({ countries: ['IRQ'], fill: true });
  c.act('gov:setup', { list: [{ id: 'GRC', kind: 'real' }] });
  assert.ok(c.s.govs.IRQ.econ.subsistence > 0);
  assert.equal(c.s.govs.GRC.econ.subsistence, undefined);
  const grc = c.border('GRC');
  c.act('country:batch', { steps: join(c, 'IRQ', 'GRC') });
  c.act('country:batch', { steps: [side('GRC', grc), { kind: 'country:update', code: 'IRQ', patch: { hidden: false } }] });
  const { laborForce, employed, unemployed, subsistence } = c.view('IRQ').card.econ;
  near(employed + unemployed + subsistence, laborForce, 1e-3);
});

test('toprak devrinde ihracat eksiye inmez: veren bir birimlik yuvarlamayla, dönen ülke tesisinin payıyla', () => {
  const card = (id, econ) => ({ id, currency: 'USD', econ });
  const state = { settings: {}, items: [], govs: { SYR: card('SYR', { population: 2e6, gdp: 1e9, exports: 1234.6 }), IRQ: card('IRQ', { population: 1e6, gdp: 1e9, exports: 5e8 }) } };
  const r = sharePlan(state, { from: 'SYR', into: 'IRQ', share: 0.5, money: 0.5, home: [0.5, 0.5], fresh: true });
  assert.equal(r.govs.SYR.econ.exports, 0);
  // donen ulkeye hic ihracat gelmedi, tesisinin ihracati var: taban eksiye inmez
  state.govs.SYR.econ.exports = 0;
  state.items = [{ id: 'i_fabrika001', type: 'marker', geometry: { type: 'Point', coordinates: [44, 33] }, economy: { kind: 'factory', owner: 'IRQ', effects: [{ section: 'econ', key: 'exports', amount: 5e7 }] } }];
  assert.equal(sharePlan(state, { from: 'SYR', into: 'IRQ', share: 0.5, money: 0.5, home: [0.5, 0.5], fresh: true }).govs.IRQ.econ.exports, 0);
});

test('karışık nüfuslu ülkeden toprağın çoğu evine dönünce kalan nüfustan büyük iş gücü kalmaz', () => {
  const card = (id, econ) => ({ id, currency: 'USD', econ });
  const state = { settings: {}, items: [], govs: { SYR: card('SYR', { population: 1e6, laborForce: 7e5, employed: 6e5, gdp: 1e9 }), IRQ: card('IRQ', { population: 4e6, laborForce: 8e5, employed: 7e5, gdp: 4e9 }) } };
  const { SYR, IRQ } = sharePlan(state, { from: 'SYR', into: 'IRQ', share: 0.9, money: 0.9, home: [0.9, 0.9] }).govs;
  assert.deepEqual(['population', 'laborForce', 'employed'].map((k) => SYR.econ[k]), [1e5, 7e4, 6e4]);
  assert.deepEqual(['population', 'laborForce', 'employed'].map((k) => SYR.econ[k] + IRQ.econ[k]), [5e6, 1.5e6, 1.3e6]);
});

test('işgal ilk girişte ve yamada aynı sınırdan okunur: il sınırlı komitede tam durum da il tabanını kullanır', () => {
  const c = scene({ countries: ['TUR', 'UKR', 'SYR'], fill: true });
  const party = (name, country) => { const { id } = c.act('faction:create', { faction: { name } }).data.faction; c.act('faction:update', { id, patch: { country } }); return id; };
  const [a, b] = [party('Kuzey', 'TUR'), party('Güney', 'SYR')];
  c.act('faction:relations', { set: [{ a, b, relation: 'hostile' }] });
  const { id: typeId } = c.act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  c.act('item:create', { item: { type: 'marker', layerId: c.layer, title: 'Birlik', geometry: { type: 'Point', coordinates: [36.2, 36.3] }, factionId: b, forces: [{ typeId, count: 20000 }], visibility: PUB } });
  c.act('country:batch', { steps: join(c, 'UKR', 'TUR') });
  const rows = heldRows(c.s);
  assert.equal(rows.length, 1);
  assert.deepEqual(copy(heldRows(buildFullState(c.s))), copy(rows));
});

test('gerçek veri yenilenince masanın kapattığı dış destek kapalı kalır', () => {
  const c = scene({ countries: ['UKR'], fill: true });
  c.act('gov:aid', { id: 'UKR', share: 0 });
  const was = c.view('UKR').money.monthly;
  c.act('gov:setup', { list: [{ id: 'UKR', kind: 'real', refresh: true, fill: true }] });
  assert.equal(c.s.govs.UKR.model.anc.aid, 0);
  near(c.view('UKR').money.monthly, was, 1e-3);
});
