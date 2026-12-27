// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 bolum 4: toprakla birlikte ulke durumunun paylasilmasi
// (shared/gov-share.js, server/gov-share.js). Butun ulke rakamlari, kurlar ve tutarlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { econView } from '../../shared/econ-link.js';
import { filterStateFor } from '../../shared/visibility.js';
import { sharePlan, warRelated } from '../../shared/gov-share.js';
import { normalizeShare, normalizeShares, SHARE_PART_MAX } from '../../shared/share-entry.js';
import { country, army, unit, facility, lose, KINDS } from '../yardimcilar/v41-ortak.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'sekmeAnahtari_v41t01';
const clone = (x) => JSON.parse(JSON.stringify(x));
const pt = (lng = 36, lat = 34) => ({ type: 'Point', coordinates: [lng, lat] });
const sq = (x, y, d = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
// Denizde: SPEC-v46 2 ile ulkenin ustune cizilen devlet topragin payini kendiliginden alir; burada sinanan elle verilen paydir
const AT_SEA = sq(-30, 34);
const PUBLIC = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const content = (s) => clone({ govs: s.govs, items: s.items, countries: s.countries, settings: s.settings });

function scene(date = '2026-01-01') {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Toprak', admin });
  const syr = makeProfile({ username: 'suriye', displayName: 'Suriye', role: 'delegate', passHash: FAKE_HASH });
  s.profiles.push(syr);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { ctx = {} } = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = () => act('history:undo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  const redo = () => act('history:redo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  const setDate = (d) => act('session:update', { patch: { settings: { gameDate: d } } });
  if (date) setDate(date);
  const layer = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  return { s, admin, syr, act, undo, redo, setDate, layer };
}
// Suriye (1 $ = 100 SYP) ve Lubnan (1 $ = 1000 LBP); Suriye'nin limani ve borc kalemi var
function levant({ model = false, rates = true } = {}) {
  const c = scene();
  c.act('gov:update', { id: 'SYR', patch: { delegation: { profiles: [c.syr.id] }, currency: 'SYP', econ: { population: 20e6, gdp: 1e12, budget: 100e9, debt: 50e9, debtDue: 5e9, exports: 10e9, imports: 20e9, inflation: 30, interestRate: 20, gdpGrowth: 2, laborForce: 8e6, unemployed: 1e6 }, welfare: { stability: 'moderate', portAccess: 'low' }, baseIncome: 5e9, baseExpense: 6e9 } });
  c.act('gov:update', { id: 'LBN', patch: { currency: 'LBP', econ: { population: 5e6, gdp: 20e12, budget: 1e12, debt: 3e12, exports: 4e12, imports: 9e12, inflation: 90, interestRate: 40, laborForce: 2e6, employed: 1.5e6 }, welfare: { stability: 'low', portAccess: 'low' }, baseIncome: 70e9, baseExpense: 80e9 } });
  c.act('fx:update', { rates: { SYP: 100, LBP: 1000 } });
  const k = c.act('gov:loan', { id: 'SYR', action: 'record', loan: { cur: 'USD', amount: 1e6, rate: 5, due: '2030-01-01' } }).data.k;
  const port = c.act('item:create', { item: { type: 'marker', layerId: c.layer.id, geometry: pt(), title: 'Liman', economy: { kind: 'port', owner: 'SYR', income: 1e8, upkeep: 1e7, effects: [{ section: 'welfare', key: 'portAccess', amount: 1 }, { section: 'econ', key: 'exports', amount: 1e9 }] } } }).data.item;
  if (model) for (const id of ['SYR', 'LBN']) c.act('gov:model', { id, action: 'on' });
  if (!rates) c.act('fx:update', { rates: { SYP: null } });
  const view = (id) => econView({ ...c.s.govs[id], id }, { fx: c.s.settings.fx, gameDate: c.s.settings.gameDate, state: c.s });
  return { ...c, k, port, view };
}
const share = (o = {}) => ({ from: 'SYR', into: 'LBN', share: 0.1, ...o });
const close = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} / ${b}`);

// SPEC-v46 2: pay artik istemcide yerlesim ve alandan (0,75 / 0,25) hesaplanmaz, il tablosundan gelir (test/v46-toprak.test.js)
test('4.1 pay kaydi: sinirlar, bozuk kayit; masanin notu paysiz, iki pay ve isaretler', () => {
  const note = { from: 'SYR', into: 'LBN', was: [0.2, 0.1], want: [0, 0] };
  assert.deepEqual(normalizeShare({ ...note, keep: ['i_1', 'i_1', 7] }), { n: 1, ...note, keep: ['i_1'] });
  assert.deepEqual(normalizeShare({ from: 'SYR', into: '', shock: false }), { n: 1, from: 'SYR', into: '', shock: false });
  for (const bad of [{ from: 'SYR', into: 'LBN' }, { ...note, want: [1] }, { ...note, was: undefined }, { ...note, into: 'yok' }, { ...note, want: [NaN, 0] }]) assert.equal(normalizeShare(bad), null);
  assert.deepEqual(normalizeShare({ ...note, want: [7, -1] }).want, [1, 0]);
  const ok = { from: 'SYR', into: 'LBN', share: 0.2 };
  assert.deepEqual(normalizeShare(ok), { n: 1, ...ok });
  assert.equal(normalizeShare({ ...ok, share: 7 }).share, SHARE_PART_MAX, 'haritada kalan ulke her seyini veremez');
  assert.equal(normalizeShare({ ...ok, share: 0.3, whole: true }).share, 1);
  for (const bad of [null, { ...ok, share: 'x' }, { ...ok, share: NaN }, { ...ok, share: -2 }, { ...ok, into: 'SYR' }, { ...ok, from: 'yok' }, { ...ok, share: 0 }]) assert.equal(normalizeShare(bad), null);
  assert.deepEqual(normalizeShare({ ...ok, share: 0, items: ['i_1', 'i_1', 5, ''] }).items, ['i_1']);
  assert.equal(normalizeShares([null]), null);
});

test('4.1 devir: buyuklukler paylasilir, toplam kurla korunur, oranlar kalir, kalemler bolunur, tesis gecer; tek Ctrl+Z', () => {
  const c = levant();
  const was = content(c.s);
  const r = c.act('gov:share', share({ items: [c.port.id, 'i_yok'] }));
  assert.deepEqual(r.data.shared, [{ from: 'SYR', into: 'LBN', card: true, receiver: true, money: true, facilities: 1 }]);
  const { SYR, LBN } = c.s.govs;
  assert.deepEqual(SYR.econ, { gdp: 9e11, gdpGrowth: 2, inflation: 30, interestRate: 20, population: 18e6, budget: 90e9, exports: 9e9, imports: 18e9, debt: 45e9, debtDue: 4.5e9, laborForce: 7.2e6, unemployed: 9e5 });
  assert.deepEqual([SYR.baseIncome, SYR.baseExpense, LBN.baseIncome, LBN.baseExpense], [4.5e9, 5.4e9, 75e9, 86e9]);
  assert.deepEqual([LBN.econ.population, LBN.econ.gdp, LBN.econ.budget, LBN.econ.debt, LBN.econ.exports, LBN.econ.laborForce], [7e6, 21e12, 1.1e12, 3.05e12, 4.01e12, 2.8e6]);
  assert.equal(LBN.econ.inflation, 90);
  assert.equal(LBN.econ.employed, 1.5e6 + 7e5, 'verende bos olan calisan sayisi oteki alanlardan hesaplanir');
  assert.equal(LBN.econ.unemployed, undefined, 'alanda bos olan kisi sayisi bos kalir');
  assert.deepEqual([SYR.loans[0].amount, LBN.loans[0].amount, LBN.loans[0].rate, LBN.loans[0].due], [9e5, 1e5, 5, '2030-01-01']);
  assert.deepEqual([SYR.ledger.at(-1).amount, LBN.ledger.at(-1).amount], [-10e9, 100e9], 'defter kasayi tutar');
  assert.match(SYR.ledger.at(-1).note, /Lübnan/);
  const port = c.s.items.find((x) => x.id === c.port.id);
  assert.deepEqual([port.economy.owner, port.economy.income, port.economy.upkeep, port.economy.effects[1].amount], ['LBN', 1e9, 1e8, 1e10], 'tesisin rakamlari yeni sahibin parasiyla');
  const after = content(c.s);
  c.undo();
  assert.deepEqual(content(c.s), was);
  c.redo();
  assert.deepEqual(content(c.s), after);
});

test('4.1 kur yoksa para paylasilmaz; alanin karti yoksa yalniz veren azalir ve tesisler gecer; kartsiz verende yalniz tesisler', () => {
  const c = levant({ rates: false });
  const r = c.act('gov:share', share());
  assert.equal(r.data.shared[0].money, false);
  assert.deepEqual([c.s.govs.SYR.econ.population, c.s.govs.LBN.econ.population], [18e6, 7e6]);
  assert.deepEqual([c.s.govs.SYR.econ.gdp, c.s.govs.SYR.econ.budget, c.s.govs.SYR.loans[0].amount, c.s.govs.LBN.econ.gdp], [1e12, 100e9, 1e6, 20e12]);
  assert.equal(c.s.govs.SYR.ledger, undefined);
  const d = levant();
  d.act('gov:reset', { id: 'LBN' });
  d.act('gov:share', share({ items: [d.port.id] }));
  assert.equal(d.s.govs.LBN, undefined);
  assert.equal(d.s.govs.SYR.econ.budget, 90e9);
  assert.equal(d.s.items.find((x) => x.id === d.port.id).economy.owner, 'LBN');
  const e = levant();
  e.act('gov:reset', { id: 'SYR' });
  e.act('gov:share', share({ items: [e.port.id] }));
  assert.equal(e.s.items.find((x) => x.id === e.port.id).economy.income, 1e8, 'para birimi bilinmiyorsa sayi oldugu gibi');
  assert.equal(e.s.govs.LBN.econ.population, 5e6);
});

test('4.1 alanda bos olan nufus ve GSYIH uydurulmaz; kasa ve borc sifirdan baslar', () => {
  const c = levant();
  c.act('gov:reset', { id: 'LBN' });
  c.act('gov:update', { id: 'LBN', patch: { currency: 'SYP', welfare: { stability: 'low' } } });
  c.act('gov:share', share());
  assert.deepEqual(c.s.govs.LBN.econ, { budget: 10e9, debt: 5e9, debtDue: 5e8 });
  const plan = sharePlan(c.s, normalizeShare(share()));
  assert.deepEqual(plan.blanks.sort(), ['gdp', 'population']);
});

test('4.1 dogrulama: gecersiz ulke, pay ve "tamami" reddedilir; hicbir sey degismez; delege yapamaz', () => {
  const c = levant();
  const was = content(c.s);
  for (const bad of [{ from: 'XXXX' }, { into: 'i_yok000000' }, { share: 'cok' }, { share: -1 }, { whole: true }]) assert.throws(() => c.act('gov:share', share(bad)), (e) => typeof e.messageEn === 'string');
  assert.throws(() => applyOp(c.s, c.syr, { kind: 'gov:share', ...share() }, {}));
  assert.deepEqual(content(c.s), was);
});

test('4.1 alacakli: alan ulkeye olan borc bolunmez, baska alacaklinin kalemi alacaklisiyla bolunur; ayni kalem ikinci devirde birlesir', () => {
  const c = levant();
  c.act('gov:update', { id: 'TUR', patch: { currency: 'USD', econ: { budget: 1e9 } } });
  const add = (lender, amount) => c.act('gov:loan', { id: 'SYR', action: 'record', loan: { cur: 'USD', amount, rate: 3, lender } });
  add('LBN', 2e6);
  add('TUR', 4e6);
  c.act('gov:share', share());
  const at = (id, lender) => (c.s.govs[id].loans || []).filter((l) => l.lender === lender).map((l) => l.amount);
  assert.deepEqual([at('SYR', 'LBN'), at('LBN', 'LBN')], [[2e6], []]);
  assert.deepEqual([at('SYR', 'TUR'), at('LBN', 'TUR')], [[3.6e6], [4e5]]);
  c.act('gov:share', share());
  assert.equal(c.s.govs.LBN.loans.length, 2, 'ayni kosullu kalem tek satirda buyur');
  assert.deepEqual([at('SYR', 'TUR'), at('LBN', 'TUR')], [[3.24e6], [7.6e5]]);
});

test('4.1 bagli ekonomi: iki tarafta da sok yok, toplam korunur, 24 ay sonra da paylasmamis ulke gibi ilerler', () => {
  for (const [i, kind] of KINDS.entries()) for (const p of [0.07, 0.4]) {
    const make = () => {
      const c = country(kind, { id: 'TUR' });
      country(KINDS[(i + 1) % 3], { id: 'SYR', cur: 'SYP', perUsd: 100, c });
      c.put('econ', { interestRate: c.s.govs.TUR.econ.interestRate + 6 }); // capasindan uzak: birikmis gerginlik kaybolmasin
      c.skip(4);
      return c;
    };
    const flat = make();
    const c = make();
    const a0 = c.view('TUR');
    const b0 = c.view('SYR');
    const r = sharePlan(c.s, normalizeShare({ from: 'TUR', into: 'SYR', share: p }));
    c.act('gov:share', { from: 'TUR', into: 'SYR', share: p });
    const a1 = c.view('TUR');
    const b1 = c.view('SYR');
    const tag = `${kind} ${p}`;
    for (const k of ['gdpGrowth', 'inflation', 'foreignOwnership']) {
      close(a1.card.econ[k], a0.card.econ[k], 0.002, `${tag} veren ${k}`);
      close(b1.card.econ[k], b0.card.econ[k], 0.002, `${tag} alan ${k}`);
    }
    assert.deepEqual(a1.card.welfare, a0.card.welfare);
    assert.deepEqual(b1.card.welfare, b0.card.welfare);
    assert.deepEqual([a1.eq, b1.eq], [a0.eq, b0.eq], `${tag} derecelerin gidisi ayni`);
    for (const k of ['population', 'gdp', 'budget', 'debt', 'exports', 'imports', 'laborForce', 'unemployed', 'employed']) {
      const f = ['population', 'laborForce', 'unemployed', 'employed'].includes(k) ? 1 : r.factor;
      close(a1.card.econ[k], a0.card.econ[k] * (1 - p), 1e-4, `${tag} veren ${k}`);
      close(a1.card.econ[k] * f + b1.card.econ[k], a0.card.econ[k] * f + b0.card.econ[k], 1e-3, `${tag} toplam ${k}`);
    }
    close(a1.money.monthly * r.factor + b1.money.monthly, a0.money.monthly * r.factor + b0.money.monthly, 5e-3, `${tag} aylik net`);
    for (let m = 0; m < 4; m++) { c.skip(6); flat.skip(6); }
    const x = c.view('TUR');
    const y = flat.view('TUR');
    close(x.card.econ.gdpGrowth, y.card.econ.gdpGrowth, 0.02, `${tag} 24 ay buyume`);
    close(x.card.econ.gdp, y.card.econ.gdp * (1 - p), 0.002, `${tag} 24 ay GSYIH`);
    assert.deepEqual(x.card.welfare, y.card.welfare, `${tag} 24 ay dereceler`);
  }
});

test('4.1 alandaki tesisin etkisi capaya yazilir: veren limanini kaybeder ama ayrica sarsilmaz; isgal altindaki tesis devredilince isgalin kaybi biter', () => {
  const c = levant({ model: true });
  const before = c.view('SYR');
  assert.equal(before.card.welfare.portAccess, 'moderate');
  c.act('gov:share', share({ share: 0.05, items: [c.port.id] }));
  const syr = c.view('SYR');
  const lbn = c.view('LBN');
  assert.deepEqual([syr.card.welfare.portAccess, lbn.card.welfare.portAccess], ['low', 'moderate']);
  close(syr.card.econ.gdpGrowth, before.card.econ.gdpGrowth, 0.003, 'buyume');
  assert.deepEqual(Object.values(syr.eq).filter(Boolean), [], 'hicbir derece oynamaya baslamaz');
  assert.deepEqual(Object.values(lbn.eq).filter(Boolean), []);
  // isgal: gelir ve etki 0, tesis isgalciye gecince calisir
  const d = levant({ model: true });
  d.act('item:update', { id: d.port.id, patch: { economy: { ...d.port.economy, state: 'occupied' } } });
  assert.equal(d.view('SYR').card.welfare.portAccess, 'low');
  d.act('gov:share', share({ share: 0.05, items: [d.port.id] }));
  assert.equal(d.s.items.find((x) => x.id === d.port.id).economy.state, undefined);
  assert.equal(d.view('LBN').card.welfare.portAccess, 'moderate');
  assert.deepEqual(Object.values(d.view('SYR').eq).filter(Boolean), []);
});

test('4.4 halki sarssin: payla orantili siyasi sarsinti, yalniz verende ve yalniz bagli ekonomide; varsayilan savasla ilgiliyse acik', () => {
  const c = levant({ model: true });
  const r = c.act('gov:share', share({ share: 0.2, shock: true }));
  assert.equal(r.data.shared[0].shock, 30);
  assert.deepEqual(c.s.govs.SYR.shocks, { crisis: { v: 30, at: '2026-01-01', src: 'land' } });
  assert.equal(c.s.govs.LBN.shocks, undefined);
  const d = levant();
  d.act('gov:share', share({ share: 0.2, shock: true }));
  assert.equal(d.s.govs.SYR.shocks, undefined);
  const w = country('middle');
  country('middle', { id: 'SYR', c: w });
  assert.equal(warRelated(w.s, 'TUR', 'SYR'), false);
  const a = army(w, 'TUR');
  const b = army(w, 'SYR');
  w.act('faction:relations', { set: [{ a, b, relation: 'hostile' }] });
  assert.equal(warRelated(w.s, 'TUR', 'SYR'), true);
  const y = country('middle');
  lose(y, { dead: 20000 });
  assert.equal(warRelated(y.s, 'TUR', ''), true, 'savas yorgunlugu suren ulke bolunurse');
});

test('4.2 bolme: yeni devlet payiyla dogar; derece, oran, para ve bagli ekonomi eskisinden; delegasyonu ve kisileri yok', () => {
  const c = levant({ model: true });
  c.act('gov:update', { id: 'SYR', patch: { parties: [{ name: 'Parti', support: 60, inGov: true }], cabinet: [{ role: 'Başkan', name: 'X' }], relations: [{ name: 'Lübnan', code: 'LBN', score: 5 }], notes: 'gizli not' } });
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: c.layer.id, title: 'Doğu', geometry: AT_SEA } }).data.item;
  const a0 = c.view('SYR');
  c.act('gov:share', share({ into: st.id, share: 0.25, born: true }));
  const card = c.s.govs[st.id];
  assert.ok(card, 'kart dogdu');
  for (const k of ['delegation', 'parties', 'cabinet', 'relations', 'notes', 'prev']) assert.equal(card[k], undefined, k);
  assert.deepEqual([card.currency, card.welfare, card.econ.inflation, card.econ.population, card.econ.budget, card.settledThrough], ['SYP', c.s.govs.SYR.welfare, 30, 5e6, 25e9, '2026-01-01']);
  assert.equal(card.model.v, 1);
  const a1 = c.view('SYR');
  const b1 = c.view(st.id);
  for (const k of ['population', 'gdp', 'budget', 'debt', 'exports', 'imports', 'laborForce']) {
    const fac = k === 'exports' ? 1e9 : 0; // limanin ihracat etkisi eski ulkede kalir
    close(a1.card.econ[k] + b1.card.econ[k], a0.card.econ[k], 1e-6, k);
    close(b1.card.econ[k], (a0.card.econ[k] - fac) * 0.25, 1e-3, `${k} payi`);
  }
  assert.deepEqual(Object.values(b1.eq).filter(Boolean), []);
  close(b1.card.econ.gdpGrowth, a0.card.econ.gdpGrowth, 0.01, 'buyume');
  c.setDate('2026-06-01');
  assert.ok(Number.isFinite(c.view(st.id).card.econ.gdp));
  // kendi delegasyonu yok: Suriye girisi yeni devletin kartini rakip gibi gorur
  const seen = filterStateFor({ ...c.s, session: { settings: c.s.settings } }, c.syr).govs;
  assert.ok(seen.SYR.ledger && !seen[st.id].ledger);
});

// ---------------------------------------------------------------- 4.3 taslak ve yayin

const draft = (code, pending, o = {}) => ({ kind: 'country:update', code, patch: { pending, visibility: PUBLIC, draftOnly: true, ...o } });
const link = (...ids) => ids.map((x) => (x.startsWith('i_') ? { kind: 'item', id: x } : { kind: 'country', id: x }));

test('4.3 taslak: durum yayinla birlikte degisir, delege onceden hicbir sey okuyamaz; yayin ve geri al tek adim; atilan taslak iz birakmaz', () => {
  const c = levant();
  const seen = () => clone(filterStateFor({ ...c.s, session: { settings: c.s.settings } }, c.syr));
  const was = seen();
  const govShare = [{ n: 1, from: 'SYR', into: 'LBN', share: 0.1, items: [c.port.id], shock: true }];
  const steps = [draft('LBN', { geometry: sq(35, 33, 2) }, { linked: link('SYR') }), draft('SYR', { geometry: sq(36, 34, 3), govShare }, { linked: link('LBN') })];
  c.act('country:batch', { steps });
  assert.deepEqual(c.s.countries.SYR.pending.govShare, govShare);
  assert.deepEqual(seen(), was, 'yayindan once delegenin gordugu ayni');
  const before = content(c.s);
  const r = c.act('publish:linked', { entityKind: 'country', id: 'LBN', visibility: PUBLIC });
  assert.equal(r.data.shared.length, 1);
  assert.equal(c.s.countries.SYR.govShare, undefined);
  assert.equal(c.s.countries.SYR.pending, undefined);
  assert.deepEqual([c.s.govs.SYR.econ.population, c.s.govs.LBN.econ.population], [18e6, 7e6]);
  const after = content(c.s);
  c.undo();
  assert.deepEqual(content(c.s), before);
  c.redo();
  assert.deepEqual(content(c.s), after);
  c.undo();
  c.act('country:update', { code: 'SYR', patch: { pending: null } });
  c.act('country:update', { code: 'LBN', patch: { pending: { geometry: sq(34.5, 33.1, 1.2) } } }); // Suriye topragina girmeyen sinir
  c.act('publish:linked', { entityKind: 'country', id: 'LBN', visibility: PUBLIC });
  assert.equal(c.s.govs.SYR.econ.population, 20e6, 'atilan taslak paylasmaz');
  assert.equal(c.s.items.find((x) => x.id === c.port.id).economy.owner, 'SYR');
});

test('4.3 zincir: ayni yayinda dogan devlet sonraki devirde payini verir; devirler yapildiklari sirayla, birlesme kendi yerinde', () => {
  const c = levant();
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: c.layer.id, title: 'Doğu', geometry: sq(38, 34), visibility: { mode: 'admin' } } }).data.item;
  c.act('country:batch', { steps: [
    draft('LBN', { geometry: sq(35, 33, 2), govShare: [{ n: 2, from: st.id, into: 'LBN', share: 0.5 }] }, { linked: link('SYR', st.id) }),
    draft('SYR', { geometry: sq(36, 34, 3), govShare: [{ n: 1, from: 'SYR', into: st.id, share: 0.2, born: true }] }, { linked: link('LBN', st.id) }),
  ] });
  c.act('publish:linked', { entityKind: 'country', id: 'LBN', visibility: PUBLIC });
  assert.deepEqual([c.s.govs.SYR.econ.population, c.s.govs[st.id].econ.population, c.s.govs.LBN.econ.population], [16e6, 2e6, 7e6]);
  // once CYP SYR'ye katildi (after), sonra SYR payini verdi: pay birlesmis ulkeden hesaplanir
  for (const [after, want] of [[['CYP'], 23.4e6 - 0], [undefined, 24e6 - 0]]) {
    const d = levant();
    d.act('gov:update', { id: 'CYP', patch: { currency: 'USD', econ: { population: 6e6 } } });
    d.act('country:batch', { steps: [
      draft('SYR', { geometry: sq(36, 34, 3), govShare: [{ n: 1, from: 'SYR', into: 'LBN', share: 0.1, ...(after ? { after } : {}) }] }, { linked: link('CYP', 'LBN') }),
      draft('CYP', { hidden: true, govInto: 'SYR' }, { linked: link('SYR') }), draft('LBN', { geometry: sq(35, 33, 2) }, { linked: link('SYR') }),
    ] });
    d.act('publish:linked', { entityKind: 'country', id: 'SYR', visibility: PUBLIC });
    assert.equal(d.s.govs.SYR.econ.population, want);
  }
});

test('4.3 silinen alici: yayin dusmez, devir yazilmaz ve soylenir; yalniz devir tasiyan taslak durmaz', () => {
  const c = levant();
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: c.layer.id, title: 'Doğu', geometry: AT_SEA } }).data.item;
  c.act('country:batch', { steps: [draft('SYR', { geometry: sq(36, 34, 3), govShare: [{ n: 1, from: 'SYR', into: st.id, share: 0.2, born: true }] })] });
  c.act('item:delete', { id: st.id });
  const r = c.act('publish:linked', { entityKind: 'country', id: 'SYR', visibility: PUBLIC });
  assert.deepEqual(r.data.shareFailed, [{ from: 'SYR', into: st.id }]);
  assert.equal(c.s.govs.SYR.econ.population, 20e6);
  c.act('country:update', { code: 'LBN', patch: { pending: { govShare: [share({ n: 1 })] } } });
  assert.equal(c.s.countries.LBN.pending, undefined);
});

test('4.1 butun ulke yeni devlete: kart oldugu gibi dogar, kalkan ulkenin karti yerinde kalir; hata olunca islem bastan sona geri', () => {
  const c = levant({ model: true });
  const a0 = c.view('SYR');
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: c.layer.id, title: 'Birlik', geometry: AT_SEA } }).data.item;
  const was = content(c.s);
  c.act('country:batch', { steps: [{ kind: 'country:update', code: 'SYR', patch: { hidden: true, visibility: PUBLIC } }, { kind: 'gov:share', from: 'SYR', into: st.id, share: 1, whole: true, born: true, items: [c.port.id] }] });
  assert.equal(c.s.govs.SYR.econ.population, 20e6);
  const b = c.view(st.id);
  for (const k of ['population', 'gdp', 'budget', 'exports', 'gdpGrowth', 'inflation']) close(b.card.econ[k], a0.card.econ[k], 1e-6, k);
  assert.deepEqual(b.card.welfare, a0.card.welfare);
  c.undo();
  assert.deepEqual(content(c.s), was);
  assert.throws(() => c.act('country:batch', { steps: [{ kind: 'gov:share', ...share() }, { kind: 'gov:share', ...share({ from: 'XXXX' }) }] }), /paylaşılamadı/);
  assert.deepEqual(content(c.s), was, 'yarim kalan islem hicbir sey birakmaz');
});

test('4.1 gizlilik: gizli ekonomi alanin toplamindan okunmaz; herkese acik olmayan devletin adi oteki defterde yazmaz', () => {
  const c = levant();
  c.act('gov:update', { id: 'SYR', patch: { secret: ['econ'] } });
  c.act('gov:share', share());
  assert.deepEqual(c.s.govs.LBN.secret, ['econ']);
  const d = levant();
  const st = d.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: d.layer.id, title: 'GizliDevlet', geometry: sq(38, 34), visibility: { mode: 'admin' } } }).data.item;
  d.act('gov:share', share({ into: st.id, born: true }));
  assert.doesNotMatch(JSON.stringify(filterStateFor({ ...d.s, session: { settings: d.s.settings } }, d.syr)), /GizliDevlet/);
});

test('4.1 rastgele: 60 sahnede toplamlar korunur, sonsuz ya da tanimsiz sayi yok', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 60; i++) {
    const c = levant({ model: rnd() < 0.7 });
    if (rnd() < 0.5) c.act('gov:update', { id: 'SYR', set: { 'econ.budget': (rnd() - 0.5) * 1e12, 'econ.interestRate': rnd() * 60 } });
    if (rnd() < 0.5) c.setDate('2026-05-11');
    const [from, into] = rnd() < 0.5 ? ['SYR', 'LBN'] : ['LBN', 'SYR'];
    const a0 = c.view(from).card.econ;
    const b0 = c.view(into).card.econ;
    const p = rnd();
    const plan = sharePlan(c.s, normalizeShare({ from, into, share: p, shock: rnd() < 0.5 }));
    c.act('gov:share', { from, into, share: p });
    const a1 = c.view(from).card.econ;
    const b1 = c.view(into).card.econ;
    for (const k of ['population', 'gdp', 'budget', 'debt', 'exports', 'imports']) {
      const f = k === 'population' ? 1 : plan.factor;
      close(a1[k] * f + b1[k], a0[k] * f + b0[k], 2e-3, `${i} ${k}`);
    }
    assert.doesNotMatch(JSON.stringify(c.s.govs), /null/);
  }
});
