// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v43 ile v44'un kollarinin birbirine degdigi yerlerde bulunan kusurlar
// (docs/denetim/v44-2026-12-17/birlesik-etkilesim-gizlilik.md). Butun sayilar kurgudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addM, army, country, facility, unit } from '../yardimcilar/v41-ortak.js';
import { HASH, delegate, track } from '../yardimcilar/v41-s-ortak.js';
import { applyOp, makeProfile, upgradeSession } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { mergeCard } from '../../server/undo-gov.js';
import { normalizeGov } from '../../shared/gov.js';
import { filterStateFor } from '../../shared/visibility.js';
import { siegeOf } from '../../shared/world-inputs.js';

const J = (x) => JSON.parse(JSON.stringify(x));
const only = (...ids) => ({ mode: 'custom', allowedProfiles: ids, allowedGroups: [] });

test('suren olay varken "oyun degeriyle doldur": olayin gecici payi ne kasaya ne yeni borcun capasina yazilir (kuran yol gibi)', () => {
  const fill = (crisis) => {
    const c = country('middle');
    c.act('gov:setup', { list: ['JOR', 'DEU'].map((id) => ({ id, kind: 'real' })) });
    if (crisis) c.act('gov:crisis', { start: [{ kind: 'oil', size: 3, targets: [] }, { kind: 'strike', size: 3, targets: ['JOR', 'DEU'] }] });
    c.act('gov:setup', { list: ['JOR', 'DEU'].map((id) => ({ id, kind: 'real', fill: true })) });
    return ['JOR', 'DEU'].map((id) => { const { econ, baseExpense, baseIncome, model } = c.s.govs[id]; return J({ econ, baseExpense, baseIncome, anc: model.anc }); });
  };
  assert.deepEqual(fill(true), fill(false));
});

test('son tarih ilerlemesi: GSYIH ozetinin ilk ve son degeri, o gunlerin ekrandaki degeridir (afetten ayrilan nufusla da)', () => {
  const c = country('fragile');
  c.act('gov:crisis', { start: [{ kind: 'disaster', size: 3, targets: ['TUR'] }] });
  const gdp = () => c.view('TUR').card.econ.gdp;
  const was = gdp();
  c.act('session:update', { patch: { settings: { gameDate: addM(c.s.settings.gameDate, 5) } } });
  const [from, to] = c.s.govs.TUR.model.last.d['econ.gdp'];
  for (const [x, y] of [[from, was], [to, gdp()]]) assert.ok(Math.abs(x - y) <= y * 1e-9, `${x} ${y}`);
});

test('"buradan devam et" kartin anahtar sirasini bozmaz: dosya yeniden acilinca bayt bayt ayni', () => {
  const c = country('middle');
  c.act('gov:update', { id: 'TUR', patch: { notes: 'not' } });
  const date = c.s.settings.gameDate;
  c.act('session:update', { patch: { settings: { gameDate: addM(date, 3) } } });
  c.act('session:update', { patch: { settings: { gameDate: addM(date, 1) } }, fromHere: true });
  assert.ok(c.s.govs.TUR.track);
  const file = JSON.stringify(c.s.govs);
  assert.equal(JSON.stringify(upgradeSession(J(c.s), (m) => assert.fail(m)).govs), file);
});

test('silinen giris kayit noktasina donunce ve geri alinca anlasmanin gorunurlugune ve delegasyona geri gelmez', () => {
  const c = country('middle');
  const [gone, stays] = [delegate(c, 'giden'), delegate(c, 'kalan')];
  const seers = (i = 0) => c.s.settings.pacts[i].visibility.allowedProfiles;
  c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [gone.id, stays.id], groups: [] } } });
  const { pact } = c.act('pact:sign', { type: 'resolution', text: 'Metin', visibility: only(gone.id, stays.id) }).data;
  c.act('snapshot:create', { name: 'Once' });
  const h = track(c);
  c.act('pact:update', { id: pact.id, text: 'Yeni metin' });
  c.act('pact:delete', { id: pact.id });
  h.plain('profile:delete', { id: gone.id });
  h.undo();
  assert.deepEqual(seers(), [stays.id], 'silinen kayit geri geldi');
  assert.equal(h.undo().data.history.skippedCount, 0);
  assert.equal(c.s.settings.pacts[0].text, 'Metin');
  assert.deepEqual(seers(), [stays.id]);
  assert.equal(h.redo().data.history.skippedCount, 0, 'giris silinmesi catisma sayilmaz');
  assert.equal(c.s.settings.pacts[0].text, 'Yeni metin');
  h.plain('snapshot:restore', { id: c.s.snapshots.find((x) => x.name === 'Once').id });
  assert.deepEqual(seers(), [stays.id]);
  assert.deepEqual(c.s.govs.TUR.delegation.profiles, [stays.id]);
});

test('ateskes ablukayi kaldirir, sona erince geri gelir; oteki masa araya tarih ve is koysa da geri al ayni yere doner', () => {
  const c = country('middle');
  country('middle', { c, id: 'SYR' });
  const [a, b] = [army(c, 'TUR', 'Kuzey'), army(c, 'SYR', 'Guney')];
  c.act('faction:relation', { a, b, relation: 'hostile' });
  const port = facility(c, 'port', 'TUR', [35, 39]);
  unit(c, b, 5, [35.3, 39], { category: 'warship' });
  const state = () => siegeOf(c.s).map.get(port) || 'ok';
  assert.equal(state(), 'blockaded');
  const admin2 = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: HASH });
  c.s.profiles = [...c.s.profiles, admin2];
  const history = createHistory();
  let clock = 1e6;
  const act = (me, kind, payload = {}) => {
    const tab = me === admin2 ? 'sekmeAnahtari_v44birB' : 'sekmeAnahtari_v44birA';
    const before = captureHistory(c.s, captureState(c.s));
    const res = applyOp(c.s, me, { kind, ...payload }, { history: history.forTab(c.s, me, tab) });
    history.record(c.s, { profile: me, tab, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res.data;
  };
  const { pact } = act(c.admin, 'pact:sign', { type: 'ceasefire', sides: ['TUR', b], visibility: { mode: 'public' } });
  assert.equal(state(), 'ok');
  act(admin2, 'session:update', { patch: { settings: { gameDate: addM(c.s.settings.gameDate, 1) } } });
  act(admin2, 'agenda:add', { date: c.s.settings.gameDate, text: 'is' });
  act(c.admin, 'pact:end', { id: pact.id });
  assert.equal(state(), 'blockaded');
  assert.equal(act(c.admin, 'history:undo').history.skippedCount, 0);
  assert.equal(state(), 'ok');
  assert.equal(act(c.admin, 'history:undo').history.skippedCount, 0);
  assert.deepEqual([state(), c.s.settings.pacts, c.s.settings.agenda.length], ['blockaded', undefined, 1]);
  act(admin2, 'history:undo');
  act(admin2, 'history:undo');
  assert.equal(act(c.admin, 'history:redo').history.skippedCount, 0);
  assert.equal(state(), 'ok');
});

test('kusatmada eriyen yuzlerce ikon delege yamasina girmez; ayni adimda haritada gorunen degisiklik gider', () => {
  const c = country('middle');
  const f = army(c, 'TUR');
  const p = delegate(c, 'd');
  c.act('session:balance', { patch: { siegeDrain: 1 } });
  const id = unit(c, f, 100, [35, 39], { cutOff: true, visibility: { mode: 'public' } });
  const st = captureState(c.s);
  const res = c.act('session:update', { patch: { settings: { gameDate: addM(c.s.settings.gameDate, 1) } } });
  assert.deepEqual([...res.quiet], [id]);
  assert.ok(res.changed.items.has(id), 'masaya gider');
  const [patch] = computeViewerPatches(c.s, st, res, [[p, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]]);
  assert.equal(patch.items, undefined);
});

test('v41 oncesi kart (ordu capasi yok): yaptirim, denge ayari, olay ve haritadan kalkma delegenin ekranindaki sayilari ayni anda degistirir', () => {
  const c = country('middle');
  country('middle', { c, id: 'SYR' });
  for (const id of ['TUR', 'SYR']) {
    const { army: _a, ...anc } = c.s.govs[id].model.anc; // eslint-disable-line no-unused-vars
    c.s.govs[id] = { ...c.s.govs[id], shocks: { war: { v: 20, at: c.s.settings.gameDate } }, model: { ...c.s.govs[id].model, anc } };
  }
  const p = delegate(c, 'd');
  const view = () => J(filterStateFor(buildFullState(c.s), p).govs.SYR);
  for (const [kind, op] of [['pact:sign', { type: 'sanction', sides: ['TUR'], targets: ['SYR'], visibility: { mode: 'admin' } }], ['gov:tie', { a: 'TUR', b: 'SYR', type: 'sanction', on: false }], ['session:balance', { patch: { economyImpact: 2 } }],
    ['gov:crisis', { start: [{ kind: 'strike', size: 3, targets: ['SYR'] }] }], ['country:update', { code: 'SYR', patch: { hidden: true } }]]) {
    const was = view();
    const st = captureState(c.s);
    const res = c.act(kind, op);
    const [patch] = computeViewerPatches(c.s, st, res, [[p, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]]);
    assert.notDeepEqual(view(), was, kind);
    assert.deepEqual(J(patch.govs.upsert.find((x) => x.id === 'SYR')), view(), kind);
  }
});

test('iki masa tarafin ulkesini ve ordusunu degistirirken geri al: ordu tabani eksiye dusup kaybolmaz', () => {
  const card = (army) => ({ id: 'TUR', econ: { gdp: 1e12 }, model: { v: 1, anc: { gdp: 1e12, army, fin: 0.01 }, price: 1 } });
  const out = normalizeGov(mergeCard(card(8000), card(27000), card(12000)), 'TUR');
  assert.equal(out.model.anc.army, 0);
  assert.equal(normalizeGov(mergeCard(card(30000), card(27000), card(12000)), 'TUR').model.anc.army, 15000);
});
