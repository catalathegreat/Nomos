// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birlesik v46'nin capraz sinamasi: gizlilik ve kalicilik
// (docs/denetim/v46-2026-12-18/capraz-r3.md). Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene } from '../yardimcilar/v46-toprak-ortak.js';
import { applyOp, upgradeSession } from '../../server/ops.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { mergeCard } from '../../server/undo-gov.js';
import { templateFromSession } from '../../server/template.js';
import { filterStateFor } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';
import { loadCountryNames } from '../../server/country-names.js';

loadCountryNames();

const copy = (x) => JSON.parse(JSON.stringify(x));
const ADMIN_ONLY = { mode: 'admin', allowedProfiles: [], allowedGroups: [] };
const box = (w, s, e, n) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
// Ulkenin gizli birligi (yalniz masa gorur)
function hiddenWing(c, count, country = 'TUR') {
  const party = c.act('faction:create', { faction: { name: 'Hava' } }).data.faction.id;
  c.act('faction:update', { id: party, patch: { country } });
  const type = c.act('unitType:create', { unitType: { name: 'Uçak', category: 'fighter' } }).data.unitType.id;
  return c.act('item:create', { item: { type: 'marker', layerId: c.layer, title: 'Üs', factionId: party, visibility: ADMIN_ONLY, forces: [{ typeId: type, count }], geometry: { type: 'Point', coordinates: [35, 39] } } }).data.item.id;
}

test('ic borcu bilinmeyen, kasasi bos ulke: gizli takviye ve gizli ordunun gideri rakibin borc panosunda gorunmez', () => {
  const viewers = (c) => [c.syr, PUBLIC_VIEWER].map((p) => { const { updatedAt: _u, ...g } = filterStateFor(buildFullState(c.s), p).govs.ISR; return g; }); // eslint-disable-line no-unused-vars
  const make = (wing) => {
    const c = scene({ countries: ['ISR', 'SYR'] });
    assert.equal(c.s.govs.ISR.econ.debt, undefined, 'resmi verisinde ic borc yok');
    assert.equal(c.s.govs.ISR.econ.budget, undefined, 'kasa bos');
    c.act('gov:loan', { id: 'ISR', action: 'record', loan: { cur: 'USD', amount: 5e9, rate: 6 } });
    return { c, id: wing ? hiddenWing(c, 40, 'ISR') : '' };
  };
  const { c, id } = make(true);
  const was = viewers(c);
  assert.ok(was[0].calc.totalDebt > 0, 'dis borcu okur');
  c.act('unit:reinforce', { ids: [id], size: 'p50' });
  assert.ok(c.view('ISR').calc.sinceStart > 0, 'masa tutari gorur');
  assert.deepEqual(viewers(c), was);
  // bir ay sonra: ordulu ve ordusuz ikizde rakibin okudugu borc ayni
  const twin = make(false).c;
  for (const x of [c, twin]) x.act('session:update', { patch: { settings: { gameDate: '2026-02-01' } } });
  const [a, b] = [c, twin].map((x) => viewers(x)[0].calc);
  assert.equal(a.sinceStart, undefined);
  for (const k of ['totalDebt', 'debtRatio', 'foreignShare', 'interestMonthly']) assert.ok(Math.abs(a[k] - b[k]) <= 1e-4 * Math.abs(b[k]), `${k} ${a[k]} ${b[k]}`);
});

test('gecmis diskten donunce: arada hareket satiri degismis kartta geri alinan adimin kendi satiri kalkar', () => {
  const c = scene({ countries: ['TUR', 'IRQ'], fill: true });
  const T1 = 'sekmeAnahtari_v46r31';
  const T2 = 'sekmeAnahtari_v46r32';
  let clock = 5_000_000;
  const go = (s, h, tab, kind, p = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, s.profiles[0], { kind, ...p }, kind.startsWith('history:') ? { history: h.forTab(s, s.profiles[0], tab) } : {});
    h.record(s, { profile: s.profiles[0], tab, op: { kind, ...p }, res, before, now: (clock += 5000) });
  };
  const h = createHistory();
  const id = hiddenWing(c, 20, 'IRQ');
  const start = copy(c.s.govs.IRQ);
  go(c.s, h, T1, 'session:update', { patch: { settings: { gameDate: '2026-01-11' } } }); // aylik net satiri
  go(c.s, h, T2, 'unit:reinforce', { ids: [id], size: 'p50' });
  assert.equal(c.s.govs.IRQ.ledger.length, 2);
  const dump = JSON.parse(h.dump(c.s).text);
  const s = copy(c.s);
  upgradeSession(s, () => {});
  const disk = createHistory({ load: () => dump });
  for (const [x, hist] of [[c.s, h], [s, disk]]) {
    go(x, hist, T1, 'history:undo'); // ilk satir gitti: takviyenin gordugu liste degisti
    go(x, hist, T2, 'history:undo');
    assert.equal(x.govs.IRQ.ledger, undefined);
    assert.equal(Math.round(x.govs.IRQ.econ.budget), Math.round(start.econ.budget));
  }
});

test('oteki masanin cok kucuk yazdigi nufus ve GSYIH, tarih adimi geri alininca eksiye inmez; kasa inebilir', () => {
  const card = (gdp, population, budget) => ({ id: 'TUR', econ: { gdp, population, budget } });
  const out = mergeCard(card(1000, 50, 5), card(9500, 900, 100), card(8000, 800, 50));
  assert.equal(out.econ.gdp, 842);
  assert.equal(out.econ.population, 44);
  assert.equal(out.econ.budget, -45);
  assert.equal(mergeCard(card(9000, 50, 5), card(9500, 900, 100), card(8000, 800, 50)).econ.gdp, 7500, 'siradan fark eskisi gibi');
});

test('sablon: tarihsizde yapilandirma gunu gelmez; taraf cizimi devlete yazilan odeyen dosyada kalmaz', () => {
  const c = scene();
  const id = hiddenWing(c, 5);
  const state = c.state(box(41, 34, 42, 35));
  const mine = c.s.items.findIndex((x) => x.id === state);
  c.s.items[mine] = { ...c.s.items[mine], createdBy: c.syr.id }; // delegenin cizdigi
  c.act('item:update', { id, patch: { payer: state } });
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 5e9, rate: 6, due: '2027-01-01' } });
  c.s.govs = { ...c.s.govs, TUR: { ...c.s.govs.TUR, loans: c.s.govs.TUR.loans.map((l) => ({ ...l, eased: '2026-01-01' })) } };
  const bare = templateFromSession(c.s).doc;
  assert.equal(bare.govs.TUR.loans[0].eased, undefined);
  assert.ok(!JSON.stringify(bare).includes(state));
  assert.equal(templateFromSession(c.s, { withDates: true }).doc.govs.TUR.loans[0].eased, '2026-01-01');
});
