// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v42 uc kolun birbirine degdigi belirli yollar; rastgele karisimi
// test/v41-birlesik-t.test.js yapar. Butun sayilar kurgudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HASH, delegate, army, unit } from '../yardimcilar/v41-s-ortak.js';
import { addM, scene, legacy } from '../yardimcilar/v41-ortak.js';
import { applyOp, makeProfile, upgradeSession } from '../../server/ops.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { countryNameOf } from '../../server/country-names.js';
import { CURRENCIES } from '../../shared/currencies.js';
import { econView } from '../../shared/econ-link.js';
import { conv } from '../../shared/fx.js';
import { filterStateFor } from '../../shared/visibility.js';
import { worldInputs } from '../../shared/world-inputs.js';

const J = (x) => JSON.parse(JSON.stringify(x));

// Bos komite, iki masa, tarih var; kartlar gov:setup ile dogar. reopen(): sunucu yeniden acilir, gecmis dosyadan gelir
function desks(date = '2026-03-01') {
  const c = scene();
  const { s } = c;
  const other = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: HASH });
  s.profiles = [...s.profiles, other];
  if (date) applyOp(s, c.admin, { kind: 'session:update', patch: { settings: { gameDate: date } } }, {});
  let history = createHistory();
  const reopen = () => { const saved = JSON.parse(history.dump(s).text); history = createHistory({ load: () => saved, log: (m) => assert.fail(m) }); };
  let clock = 1e6;
  const tab = (me) => (me === other ? 'sekmeAnahtari_v42birB2' : 'sekmeAnahtari_v42birA2');
  const act = (kind, payload = {}, me = c.admin) => {
    const before = captureHistory(s, captureState(s));
    const op = { kind, ...payload };
    const res = applyOp(s, me, op, { history: history.forTab(s, me, tab(me)) });
    history.record(s, { profile: me, tab: tab(me), op, res, before, now: (clock += 5000) });
    return res;
  };
  c.act = act;
  const view = (id) => econView({ ...s.govs[id], id }, { fx: s.settings.fx, gameDate: s.settings.gameDate, world: worldInputs(s).of(id) });
  return { ...c, act, other, reopen, date: (n) => act('session:update', { patch: { settings: { gameDate: addM(s.settings.gameDate, n) } } }), view, undo: (me) => act('history:undo', {}, me).data.history, redo: (me) => act('history:redo', {}, me).data.history };
}
const setup = (...ids) => ({ list: ids.map((id) => ({ id, kind: 'middle', size: 'm' })) });
const bare = (s) => J({ govs: Object.fromEntries(Object.entries(s.govs || {}).map(([id, g]) => [id, { ...g, updatedAt: 0 }])), settings: s.settings, factions: s.factions.map((f) => ({ ...f, updatedAt: 0 })) });
const WORLD = { start: ['oil', 'recession'].map((kind) => ({ kind, size: 3, targets: [] })) };
const shown = (d, id) => { const v = J(d.view(id)); delete v.card.updatedAt; return v; };
const usd = (s, id) => conv(s.govs[id].econ.budget, s.govs[id].currency, 'USD', s.settings.fx);

test('suren dunya olayinda kurulan ulke: karti olaysiz kurulanla ayni; once olay ya da once ulke, bugun ve iki yil sonra ayni gorunum', () => {
  const [a, b] = [desks(), desks()];
  for (const d of [a, b]) d.act('gov:setup', setup('GRC'));
  a.act('gov:crisis', WORLD, a.other);
  a.act('gov:setup', setup('TUR', 'SYR'));
  b.act('gov:setup', setup('TUR', 'SYR'));
  assert.deepEqual(bare(a.s).govs, bare(b.s).govs, 'olayin payi karta yazilmaz');
  const calm = b.view('TUR').card.econ.gdpGrowth;
  b.act('gov:crisis', WORLD);
  for (const id of ['TUR', 'SYR', 'GRC']) assert.deepEqual(shown(a, id), shown(b, id), id);
  assert.ok(a.view('TUR').card.econ.gdpGrowth < calm - 1, 'olay yeni ulkeye de isliyor');
  for (const d of [a, b]) d.date(24);
  for (const id of ['TUR', 'SYR', 'GRC']) assert.deepEqual(shown(a, id), shown(b, id), `${id}: iki yil sonra`);
  // kurulum geri alininca olay surer; olay geri alininca kurulum kalir
  const c = desks();
  c.act('gov:setup', setup('GRC'));
  const was = bare(c.s);
  c.act('gov:crisis', WORLD, c.other);
  c.act('gov:setup', setup('TUR'));
  assert.equal(c.undo(c.other).skippedCount, 0);
  assert.deepEqual([c.s.settings.crises, Object.keys(c.s.govs)], [undefined, ['GRC', 'TUR']]);
  assert.equal(c.undo().skippedCount, 0);
  assert.deepEqual(bare(c.s).govs, was.govs);
});

test('para krizi, dolar borcu ve alacakli ulke: borclunun odedigi faiz alacakliya gider; tarihle kayan kuru oteki masa tek basina geri alamaz', () => {
  const run = (lender) => {
    const d = desks();
    d.act('gov:setup', setup('TUR', 'GRC'));
    const k = d.s.govs.TUR.loans[0].k;
    if (lender) d.act('gov:loan', { id: 'TUR', action: 'lender', k, lender: 'GRC' });
    d.act('gov:crisis', { start: [{ kind: 'currency', size: 3, targets: ['TUR'] }] }, d.other);
    const before = [usd(d.s, 'TUR'), usd(d.s, 'GRC')];
    d.date(1);
    return { d, gain: [usd(d.s, 'TUR') - before[0], usd(d.s, 'GRC') - before[1]], loan: d.s.govs.TUR.loans[0] };
  };
  const [x, y] = [run(false), run(true)];
  const month = (x.loan.amount * x.loan.rate) / 1200;
  assert.ok(Math.abs((y.gain[1] - x.gain[1]) / month - 1) < 0.05, `alacakli bir aylik faizi alir: ${y.gain[1] - x.gain[1]} ${month}`);
  assert.ok(Math.abs(y.gain[0] - x.gain[0]) < month * 0.01, 'borclunun gideri alacakliya bagli degil');
  const { d } = y;
  const after = bare(d.s);
  assert.equal(d.undo(d.other).skippedCount > 0, true, 'kur bu arada tarihle kaydi: oteki masanin para krizi tek basina donmez');
  assert.deepEqual(bare(d.s), after);
  assert.equal(d.undo().skippedCount, 0);
});

test('goc ve yeni ulke: oteki masa komsulari kurduktan sonra goc geri alinir, yeni kartlar yerinde kalir, nufus korunur', () => {
  const d = desks();
  d.act('gov:setup', setup('SYR', 'TUR'));
  const pop = (id) => d.s.govs[id].econ.population;
  const was = [pop('SYR'), pop('TUR')];
  const out = d.act('gov:crisis', { start: [{ kind: 'exodus', size: 3, targets: ['SYR'] }] }, d.other).data;
  const abroad = out.moves.filter((m) => !m.to).reduce((n, m) => n + m.n, 0);
  assert.equal(pop('SYR') + pop('TUR') + abroad, was[0] + was[1]);
  d.act('gov:setup', setup('LBN', 'IRQ', 'JOR'));
  const lbn = pop('LBN');
  assert.equal(d.undo(d.other).skippedCount, 0);
  assert.deepEqual([pop('SYR'), pop('TUR'), pop('LBN')], [...was, lbn]);
  assert.equal(d.s.govs.SYR.relations, undefined, 'notr iliski yazilmaz (SPEC-v46 O1)');
  assert.equal(d.redo(d.other).skippedCount, 0);
  assert.equal(pop('LBN'), lbn, 'ileri al yeni ulkeye kisi yazmaz');
  assert.equal(pop('SYR') + pop('TUR') + abroad, was[0] + was[1]);
});

test('kayit noktasi ve yeniden acilis: olay, delegasyon ve uyelik izlemesi birlikte doner', () => {
  const d = desks();
  const { s } = d;
  const [a, b] = [delegate(d, 'bir'), delegate(d, 'iki')];
  const f = army({ ...d, act: (k, p) => applyOp(s, d.admin, { kind: k, ...p }, {}) }, null, 'Kuzey');
  d.act('faction:update', { id: f, patch: { links: { add: { profiles: [a.id] } } } });
  d.act('gov:setup', { list: [{ id: 'TUR', kind: 'middle', size: 'm', party: f }] });
  d.act('gov:crisis', { start: [{ kind: 'oil', size: 3, targets: [] }, { kind: 'strike', size: 2, targets: ['TUR'] }] });
  const was = bare(s);
  d.act('snapshot:create', { name: 'K' });
  d.date(3);
  d.act('gov:crisis', { end: s.settings.crises[0].id });
  d.act('gov:player', { id: 'TUR', party: null });
  d.act('snapshot:restore', { id: s.snapshots.at(-1).id });
  assert.deepEqual(bare(s), was);
  const x = upgradeSession(J(s), (m) => assert.fail(m));
  assert.deepEqual(bare(x), was);
  applyOp(x, x.profiles.find((p) => p.id === d.admin.id), { kind: 'faction:update', id: f, patch: { links: { add: { profiles: [b.id] } } } }, {});
  assert.deepEqual(x.govs.TUR.delegation.profiles, [a.id, b.id], 'donusten ve yeniden acilistan sonra eklenen giris delegasyona girer');
  const seen = filterStateFor(buildFullState(x), x.profiles.find((p) => p.id === b.id));
  assert.ok(seen.govs.TUR.why['econ.inflation'] && !JSON.stringify(seen).includes('"crises"'));
});

test('kurulum geri alinirken arada tarih ilerlediyse kart yerinde kalir ve parasinin kuru tablodan silinmez', () => {
  const d = desks();
  d.act('gov:setup', setup('TUR'));
  const rates = () => Object.keys(d.s.settings.fx.rates).join();
  d.act('gov:setup', setup('JOR'), d.other);
  assert.equal(rates(), 'JOD,TRY');
  d.act('session:update', { patch: { settings: { gameDate: '2026-03-09' } } });
  const h = d.undo(d.other);
  assert.deepEqual([h.skippedCount, !!d.s.govs.JOR, rates()], [1, true, 'JOD,TRY'], 'oteki masa tarihi ilerletti: Urdun kalir');
  // kart gercekten kalkinca kur da kalkar
  const e = desks();
  e.act('gov:setup', setup('TUR'));
  e.act('gov:setup', setup('JOR'), e.other);
  assert.equal(e.undo(e.other).skippedCount, 0);
  assert.equal(Object.keys(e.s.settings.fx.rates).join(), 'TRY');
});

test('butun ulkeler kuruluyken tarih adimi ve butun ulkelere olay da tek Ctrl+Z ile doner (degismeyen bolum sayilmaz)', () => {
  const d = desks();
  const { s } = d;
  const codes = [...new Set(CURRENCIES.flatMap((c) => c.countries))].filter((x) => countryNameOf(x));
  assert.ok(codes.length > 200);
  d.act('gov:setup', setup(...codes));
  // uzun oyun: dolu kasa defterleri
  s.govs = Object.fromEntries(Object.entries(s.govs).map(([id, g]) => [id, { ...g, ledger: Array.from({ length: 60 }, (_, i) => ({ date: '2026-01-01', amount: i + 1, note: `Bir kalem aciklamasi burada ${i}` })) }]));
  const was = bare(s);
  d.date(1);
  d.act('gov:crisis', { start: ['aid', 'disaster', 'coup', 'exodus'].map((kind) => ({ kind, size: 1, targets: codes })) });
  for (let i = 0; i < 2; i++) { const h = d.undo(); assert.deepEqual([!!h.empty, h.skippedCount], [false, 0]); }
  assert.deepEqual(bare(s), was);
});

test('elle delegasyona konmus girisi tarafa baglamak geri alininca, yeniden acilista da arada tarih ilerlese de, delegasyon oldugu gibi kalir', () => {
  for (const between of ['', 'reopen', 'date']) {
    const d = desks();
    const { s } = d;
    const p = delegate(d, 'bir');
    const f = army({ ...d, act: (k, x) => applyOp(s, d.admin, { kind: k, ...x }, {}) }, null, 'Kuzey');
    unit({ ...d, act: (k, x) => applyOp(s, d.admin, { kind: k, ...x }, {}) }, f, 50000);
    d.act('gov:setup', setup('TUR'));
    legacy(d); // v46 oncesi kart: bag ordu tabanini kaydirir
    d.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [p.id], groups: [] } } });
    d.act('faction:update', { id: f, patch: { links: { add: { profiles: [p.id] } } } });
    assert.equal(s.govs.TUR.model.anc.army, 50000, 'ordu ulkeye baglandi');
    if (between === 'reopen') d.reopen();
    if (between === 'date') d.act('session:update', { patch: { settings: { gameDate: '2026-03-09' } } }, d.other);
    assert.equal(d.undo().skippedCount, 0, between);
    assert.deepEqual([s.govs.TUR.delegation, s.govs.TUR.model.anc.army, s.factions[0].parties], [{ profiles: [p.id], groups: [] }, 0, undefined], between);
  }
});

test('kabineye arada giren giris gizli bolumu geri alla okumaz; sunucu yeniden acilsa da ayni sonuc', () => {
  const run = (again) => {
    const d = desks();
    const { s } = d;
    const p = delegate(d, 'bir');
    const g = d.act('group:create', { group: { name: 'Kabine' } }).data.group.id;
    d.act('gov:setup', setup('TUR'));
    d.act('gov:update', { id: 'TUR', patch: { secret: ['econ'], delegation: { profiles: [], groups: [g] } } });
    d.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 1e9, rate: 5 } });
    d.act('profile:update', { id: p.id, patch: { groupIds: [g] } });
    if (again) d.reopen();
    const h = d.undo();
    return [h.applied, h.skippedCount, s.govs.TUR.loans.length];
  };
  assert.deepEqual([run(false), run(true)], [[0, 1, 2], [0, 1, 2]], 'arada giren girise eski kart acilmaz');
});
