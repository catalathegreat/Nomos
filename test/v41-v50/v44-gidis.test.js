// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 3.1: ulkenin gidisi (card.track). Her nokta gercek applyOp ile
// yazilir ve o gunun ekranindaki degerle (econView; oteki izleyicide viewOfGov) karsilastirilir.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scene, addDays, addM, army, unit, facility, LV } from '../yardimcilar/v41-ortak.js';
import { applyOp, makeProfile } from '../../server/ops.js';
import { loadCountryNames } from '../../server/country-names.js';
import { econView } from '../../shared/econ-link.js';
import { viewOfGov, econContextFor, filterStateFor } from '../../shared/visibility.js';
import { normalizeGov, normalizeGovs, govBytes, GOV_BYTES_MAX } from '../../shared/gov.js';
import { normalizeTrack, addTrack, cutTrack, trackRow, trackFor, trackPoints, openValues } from '../../shared/gov-track.js';
import { trackOf } from '../../server/gov-track.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { captureState } from '../../server/realtime.js';
import { roundContent } from '../../server/ops-helpers.js';
import { templateFromSession, sessionFromTemplate } from '../../server/template.js';
import { buildFullState } from '../../server/realtime.js';

loadCountryNames();
const START = '2026-01-15';
const r2 = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 || 0 : null);
const r4 = (v) => (typeof v === 'number' ? Number(v.toPrecision(4)) : null);
const shown = (card) => {
  const e = card.econ || {};
  const st = LV.indexOf((card.welfare || {}).stability);
  return [st < 0 ? null : st, r2(e.inflation), r2(e.gdpGrowth), r4(e.budget), r4(e.gdp)];
};
const clone = (s) => structuredClone(s);
// masanin, rakip delegenin ve delegasyonun ayni gun gordugu
const eyes = (s, id, rival) => ({
  desk: shown(econView({ ...s.govs[id], id }, { fx: s.settings.fx, gameDate: s.settings.gameDate, state: s }).card),
  rival: shown(viewOfGov(rival, s.govs[id], econContextFor(s, rival))),
});
// Gun gun islemede kisi sayilari her gun yuvarlanir: yuvarlanmis son basamak bir oynayabilir
const same = (a, b, msg) => {
  assert.equal(a[0], b[0], msg);
  assert.equal(a.length, b.length, msg);
  trackPoints(a).forEach((p, i) => p.v.forEach((x, k) => {
    const y = trackPoints(b)[i].v[k];
    if (x === null || y === null || k === 0) assert.equal(x, y, msg);
    else assert.ok(Math.abs(x - y) <= (k < 3 ? 0.011 : Math.max(Math.abs(x), Math.abs(y)) * 1.1e-3), `${msg}: ${a[i + 1]} / ${b[i + 1]}`);
  }));
};
const last = (track) => trackPoints(track).at(-1);

// Savas, abluka, borc, yaptirim, olay, gizli bolum ve bagsiz kart: butun yollar tek komitede
function busy() {
  const c = scene(START);
  const { act } = c;
  for (const username of ['rakip', 'turk']) c.s.profiles.push(makeProfile({ username, displayName: username, role: 'delegate', passHash: c.admin.passHash }));
  const of = (u) => c.s.profiles.find((p) => p.username === u);
  act('gov:setup', { list: [{ id: 'TUR', kind: 'real' }, { id: 'GRC', kind: 'middle', size: 'm' }, { id: 'SYR', kind: 'fragile', size: 's' }, { id: 'LBN', kind: 'real', fill: true }] });
  act('gov:update', { id: 'EGY', patch: { currency: 'EGP', econ: { budget: 5e9, gdp: 4e11, inflation: 12 }, welfare: { stability: 'low' }, baseIncome: 3e9, baseExpense: 3.7e9 } }); // bagsiz
  act('gov:update', { id: 'JOR', patch: { currency: 'JOD', econ: { budget: 5e9 } } });
  act('gov:loan', { id: 'JOR', action: 'record', loan: { cur: 'USD', amount: 1e9, rate: 6, due: '2026-06-10', lender: 'TUR' } });
  act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [of('turk').id], groups: [] } } });
  act('gov:update', { id: 'GRC', patch: { secret: ['health', 'ledger'] } });
  act('gov:update', { id: 'SYR', patch: { secret: ['econ'] } });
  const f = army(c, 'TUR');
  unit(c, f, 400000);
  facility(c, 'oil', 'TUR', [39, 38]);
  act('gov:tie', { type: 'sanction', a: 'GRC', b: 'SYR' });
  act('gov:crisis', { start: [{ kind: 'oil', size: 3, targets: [] }, { kind: 'coup', size: 2, targets: ['LBN'] }] });
  return { ...c, rival: of('rakip'), own: of('turk') };
}
const IDS = ['TUR', 'GRC', 'SYR', 'LBN', 'EGY', 'JOR'];

test('gün gün, ay ay ve tek adım aynı gidişi yazar; her nokta o günün ekranındaki değerdir', () => {
  const base = busy();
  const start = Object.fromEntries(IDS.map((id) => [id, eyes(base.s, id, base.rival)]));
  const twin = (steps) => { const s = clone(base.s); const c = { s, admin: s.profiles.find((p) => p.role === 'admin') }; return { ...c, steps }; };
  const run = (c, dates, see) => { for (const d of dates) { applyOpOn(c, d); if (see) see(d, c.s); } return c.s; };
  const END = '2026-09-01';
  const days = []; for (let d = START; d < END;) { d = addDays(d, 1); days.push(d); }
  const months = []; for (let d = '2026-02-01'; d <= END; d = addM(d, 1)) months.push(d);
  const seen = {};
  const daily = run(twin(), days, (d, s) => { if (d.endsWith('-01')) seen[d] = Object.fromEntries(IDS.map((id) => [id, eyes(s, id, base.rival)])); });
  const monthly = run(twin(), months);
  const once = run(twin(), [END]);
  for (const id of IDS) {
    same(daily.govs[id].track, once.govs[id].track, `${id}: gün gün`);
    same(monthly.govs[id].track, once.govs[id].track, `${id}: ay ay`);
    const pts = trackPoints(daily.govs[id].track);
    assert.deepEqual(pts.map((p) => p.date), [START, ...months], id);
    assert.deepEqual(pts[0].v, start[id].desk, `${id}: başlangıç`);
    const theirs = trackOf(daily, base.rival, id);
    const other = trackPoints(theirs);
    pts.forEach((p, i) => {
      if (!i) return;
      const e = seen[p.date][id];
      assert.deepEqual(p.v, e.desk, `${id} ${p.date}: masa`);
      const want = id === 'GRC' ? e.rival.map((v, k) => (k === 3 ? null : v)) : e.rival; // defter gizliyken kasanin gidisi de
      assert.deepEqual(other[i].v, want, `${id} ${p.date}: rakip`);
    });
  }
  // ordunun payi oteki izleyicinin cizgisinden de okunmaz
  assert.ok(once.govs.TUR.track.some((r) => r.includes('|')), 'ordunun payı ayrı yazılmadı');
  assert.ok(!JSON.stringify(trackOf(once, base.rival, 'TUR')).includes('|'));
  assert.deepEqual(trackOf(once, base.own, 'TUR'), once.govs.TUR.track.map((r) => r.split('|')[0]));
});

function applyOpOn(c, date) { return applyOp(c.s, c.admin, { kind: 'session:update', patch: { settings: { gameDate: date } } }, {}); }

test('gizli geçmiş sonradan açılmaz; bugün kapanan bölümün geçmişi de gitmez', () => {
  const c = busy();
  c.setDate('2026-04-01');
  assert.deepEqual(trackPoints(trackOf(c.s, c.rival, 'SYR')).map((p) => p.v.slice(1)), [1, 2, 3, 4].map(() => [null, null, null, null]));
  c.act('gov:update', { id: 'SYR', patch: { secret: [] } });
  c.setDate('2026-05-01');
  const pts = trackPoints(trackOf(c.s, c.rival, 'SYR'));
  assert.equal(pts[3].v[4], null, 'gizliyken yazılan GSYİH açıldı');
  assert.ok(pts[4].v[4] > 0);
  c.act('gov:update', { id: 'SYR', patch: { secret: ['econ', 'welfare'] } });
  assert.equal(trackOf(c.s, c.rival, 'SYR'), null);
});

test('haritada gizli devlet: sonradan açıklanınca gizliyken geçen aylar okunmaz; kendi delegasyonu ve masa hepsini görür', () => {
  const c = busy();
  for (const linked of [true, false]) {
    const layer = c.s.layers[0].id;
    const id = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer, title: 'Kuzey', visibility: { mode: 'admin' }, geometry: { type: 'Polygon', coordinates: [[[38, 37], [41, 37], [41, 39], [38, 39], [38, 37]]] } } }).data.item.id;
    if (linked) c.act('gov:setup', { list: [{ id, kind: 'middle', size: 'm' }] });
    c.act('gov:update', { id, patch: { delegation: { profiles: [c.own.id], groups: [] }, ...(linked ? {} : { currency: 'USD', econ: { budget: 1e9, gdp: 1e11 }, welfare: { stability: 'low' }, baseIncome: 2e6 }) } });
    const start = c.s.settings.gameDate;
    const first = `${addM(start, 1).slice(0, 8)}01`;
    c.setDate(addM(start, 3));
    assert.equal(trackOf(c.s, c.rival, id), undefined, 'görünmeyen devlet');
    c.act('item:update', { id, patch: { visibility: { mode: 'public' } } });
    assert.equal(trackOf(c.s, c.rival, id), null, 'gizli aylar açıldı');
    c.setDate(addM(start, 5));
    const pts = trackPoints(trackOf(c.s, c.rival, id));
    const own = trackPoints(trackOf(c.s, c.own, id));
    assert.equal(own[1].date, first);
    assert.deepEqual(pts.map((p) => p.v[4] !== null), [false, false, false, false, true, true], 'yalnız açıklandıktan sonraki aylar');
    assert.ok(own.every((p) => p.v[4] > 0 && p.v[3] !== null && p.v[0] !== null));
  }
});

test('geçmiş hiçbir durumla gitmez, yalnız istenince', () => {
  const c = busy();
  c.setDate('2026-03-01');
  const full = buildFullState(c.s);
  assert.ok(full.govs.TUR && !Object.values(full.govs).some((g) => 'track' in g));
  for (const p of [c.rival, c.own]) assert.ok(!JSON.stringify(filterStateFor(full, p)).includes('"track"'));
  for (const p of [c.rival, c.own]) assert.ok(!('track' in viewOfGov(p, c.s.govs.TUR, econContextFor(c.s, p))));
  assert.equal(trackOf(c.s, c.rival, 'DEU'), undefined);
  assert.equal(trackOf(c.s, c.rival, '__proto__'), undefined);
});

test('eski kayıt: ilk ilerlemeye kadar alan yok, sonra o günden başlar', () => {
  const c = scene(START);
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { gdp: 1e12 } } });
  const text = JSON.stringify(c.s.govs.TUR);
  assert.equal(JSON.stringify(normalizeGov(JSON.parse(text), 'TUR')), text);
  assert.ok(!('track' in c.s.govs.TUR));
  c.setDate('2026-01-20');
  assert.deepEqual(trackPoints(c.s.govs.TUR.track), [{ date: START, v: [null, null, null, null, 1e12] }]);
  const saved = JSON.stringify(c.s.govs.TUR);
  assert.equal(JSON.stringify(normalizeGov(JSON.parse(saved), 'TUR')), saved);
});

test('geri giden tarih: "buradan devam et" sonrası düşer, bırakılırsa ülke durur ve çizgi ikilenmez', () => {
  const c = busy();
  c.setDate('2026-06-01');
  const was = c.s.govs.TUR.track;
  c.act('session:update', { patch: { settings: { gameDate: '2026-03-10' } } });
  assert.deepEqual(c.s.govs.TUR.track, was);
  c.setDate('2026-06-01');
  assert.deepEqual(c.s.govs.TUR.track, was);
  c.act('session:update', { patch: { settings: { gameDate: '2026-03-10' } }, fromHere: true });
  assert.equal(last(c.s.govs.TUR.track).date, '2026-03-01');
  c.setDate('2026-05-01');
  assert.deepEqual(trackPoints(c.s.govs.TUR.track).map((p) => p.date), [START, '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01']);
});

test('gerçek verilere geçen ülkenin gidişi baştan başlar', () => {
  const c = scene(START);
  c.act('gov:setup', { list: [{ id: 'SYR', kind: 'fragile', size: 's' }] });
  c.setDate('2026-03-01');
  assert.ok(c.s.govs.SYR.track);
  c.act('gov:setup', { list: [{ id: 'SYR', kind: 'real', refresh: true }] });
  assert.ok(!('track' in c.s.govs.SYR));
});

test('biçim: 60 ay sınırı, kırpma, bozuk dizi, kesme', () => {
  const row = trackRow([3, 34.9, 3.456, -1234567, 4.3219e13]);
  assert.equal(row, '3,34.9,3.46,-1235000,4.322e13');
  assert.equal(trackRow([null, null, null, null, null]), ',,,,');
  assert.equal(trackRow([3, 1, 2, 3, 4], openValues([3, 1, 2, 3, 4], [3, 1, 5, 3, 4], ['ledger'])), '3,1,2,3,4|,,5,-,');
  let t;
  for (let i = 0, d = '2020-01-15'; i < 200; i++) {
    const next = addM('2020-02-01', i);
    t = addTrack(t, { date: d, row }, [{ date: next, row }]);
    assert.ok(t.length <= 72);
    assert.deepEqual(normalizeTrack(t), t);
    d = next;
  }
  const pts = trackPoints(t);
  assert.equal(pts.length, 60);
  assert.equal(pts.at(-1).date, '2036-09-01');
  assert.deepEqual(trackPoints(addTrack(t, { date: '2040-03-10', row }, [{ date: '2040-04-01', row }])).map((p) => p.date), ['2040-03-10', '2040-04-01']);
  assert.equal(cutTrack(t, '1990-01-01'), undefined);
  assert.equal(trackPoints(cutTrack(t, '2036-05-20')).at(-1).date, '2036-05-01');
  for (const bad of [null, {}, [], ['2026-01-01'], ['x', row], ['2026-01-01', 5], ['2026-01-01', '9,1,1,1,1'], ['2026-01-01', '<b>,,,,'], ['2026-02-31', row]]) assert.equal(normalizeTrack(bad), null);
  assert.equal(trackFor(['2026-01-01', '3,1,2,3,4'], { secret: ['econ', 'welfare'] }), null);
  assert.ok(govBytes({ track: t }) < 3000);
});

test('geri al ve ileri al gidişi de götürür ve getirir; aylık adım küçük kalır', () => {
  const c = busy();
  const history = createHistory();
  let clock = 1e6;
  const TAB = 'sekmeAnahtari_v44g01';
  const act = (kind, payload = {}, ctx = {}) => {
    const before = captureHistory(c.s, captureState(c.s));
    const res = applyOp(c.s, c.admin, { kind, ...payload }, ctx);
    history.record(c.s, { profile: c.admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const go = (dir) => act(`history:${dir}`, {}, { history: history.forTab(c.s, c.admin, TAB) });
  const tracks = () => Object.fromEntries(IDS.map((id) => [id, c.s.govs[id].track]));
  const date = (d) => act('session:update', { patch: { settings: { gameDate: d } } });
  const none = tracks();
  date('2026-02-20');
  const one = tracks();
  date('2031-02-20');
  const full = tracks();
  date('2031-03-20');
  const size = history.steps(c.s).at(-1).bytes;
  const next = tracks();
  for (const [dir, want] of [['undo', full], ['undo', one], ['undo', none], ['redo', one], ['redo', full], ['redo', next]]) {
    go(dir);
    assert.deepEqual(tracks(), want, dir);
  }
  // altmis aylik dizinin yalniz yeni satiri sayilir: satir basina 16 bayt ve bir yeni satir
  const track = JSON.stringify(full.TUR).length * 2;
  assert.ok(size < 6 * (20000 + track), `${size}`);
});

test('kayıt noktası gidişi saklar; şablon ve pay ile doğan devlet almaz; birleşen ülke kendininkini korur', () => {
  const c = busy();
  c.setDate('2026-04-01');
  assert.deepEqual(roundContent(c.s).govs.TUR.track, c.s.govs.TUR.track);
  const y = sessionFromTemplate(templateFromSession(c.s, { withDates: true }).doc, { name: 'Yeni', nameEn: 'New', admin: c.admin });
  assert.ok(y.govs.TUR && !Object.values(y.govs).some((g) => g.track));
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: c.s.layers[0].id, title: 'Yeni Devlet', geometry: { type: 'Polygon', coordinates: [[[38, 37], [41, 37], [41, 39], [38, 39], [38, 37]]] } } }).data.item.id;
  const was = c.s.govs.TUR.track;
  c.act('gov:share', { from: 'TUR', into: st, share: 0.2, born: true });
  assert.ok(c.s.govs[st] && !c.s.govs[st].track);
  assert.deepEqual(c.s.govs.TUR.track, was);
  c.act('gov:join', { from: 'SYR', into: 'GRC' });
  assert.equal(trackPoints(c.s.govs.GRC.track).length, 4);
});

test('kart tavanı: dolu kartta önce eski kasa hareketleri, sonra gidiş bırakılır; kart yüklemede düşmez', () => {
  const c = scene(START);
  const extra = { econ: Array.from({ length: 40 }, (_, i) => ({ label: `Satır ${i}`, value: 'x'.repeat(190) })), welfare: Array.from({ length: 40 }, (_, i) => ({ label: `Satır ${i}`, value: 'y'.repeat(190) })),
    health: Array.from({ length: 40 }, (_, i) => ({ label: `Satır ${i}`, value: 'z'.repeat(190) })) };
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { gdp: 1e12, budget: 1e9 }, extra, baseIncome: 2e9 } });
  const room = GOV_BYTES_MAX - govBytes(c.s.govs.TUR) - 400;
  c.act('gov:update', { id: 'TUR', patch: { cabinet: Array.from({ length: Math.floor(room / 130) }, (_, i) => ({ role: `R${i}`, name: 'n'.repeat(100) })) } });
  c.setDate('2031-01-15');
  const g = c.s.govs.TUR;
  assert.ok(govBytes(g) <= GOV_BYTES_MAX + 60, `${govBytes(g)}`);
  assert.ok(!g.track && g.ledger.length === 1);
  assert.deepEqual(normalizeGovs(JSON.parse(JSON.stringify(c.s.govs))).TUR, g);
});

// Dizi 60 aya kirpildigi icin uzun atlayisin basindaki aylar hic yazilmaz (shared/gov-track.js trackSkip): sonuc ay ay ilerleyenle ayni kalmali
test('altı yıldan uzun tek atlayış, aynı yolu ay ay giden komiteyle aynı çizgiyi bırakır', () => {
  const [a, b, c] = [busy(), busy(), busy()];
  const to = (x, n) => x.act('session:update', { patch: { settings: { gameDate: addM('2026-01-01', n) } } });
  for (let n = 1; n <= 74; n++) to(a, n);
  to(b, 74);
  for (const n of [5, 74]) to(c, n); // gecmisi olan kart
  for (const id of IDS) {
    for (const [x, name] of [[b, 'tek'], [c, 'iki']]) {
      const [p, q] = [a, x].map((k) => trackPoints(k.s.govs[id].track));
      assert.deepEqual(q.map((y) => y.date), p.slice(-q.length).map((y) => y.date), `${id} ${name}`);
      assert.ok(q.length === 60 && q.at(-1).date === addM('2026-01-01', 74), `${id} ${name}`);
      const tail = (k) => [q[0].date, ...k.s.govs[id].track.slice(-60)];
      same(tail(x), tail(a), `${id} ${name}`);
    }
  }
});
