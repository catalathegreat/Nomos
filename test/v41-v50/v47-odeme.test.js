// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v47 B1 ve B3: ulkeden ulkeye para (gov:pay) ve dis destek (gov:aid).
// Para yoktan dogmaz, kaybolmaz; tek geri al; delege yalniz kendi kasasinin satirini okur, gizli ulkenin adi sizmaz. Butun rakamlar kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addM, country, D, scene, write } from '../yardimcilar/v41-ortak.js';
import { applyOp, makeProfile } from '../../server/ops.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { loadCountryNames } from '../../server/country-names.js';
import { filterStateFor, HIDDEN_OWNER } from '../../shared/visibility.js';
import { conv } from '../../shared/fx.js';
import { aidOf } from '../../shared/econ-link.js';
import { FILL_CASH } from '../../shared/gov-real.js';
import { normalizeGov } from '../../shared/gov.js';

loadCountryNames();
const copy = (x) => JSON.parse(JSON.stringify(x));
const gov = (c, id) => c.s.govs[id];
const near = (a, b, e = 1e-9, note = '') => assert.ok(Math.abs(a - b) <= Math.abs(b) * e + 1e-6, `${note} ${a} ~ ${b}`);
const real = (list) => { const c = scene('2026-01-01'); c.act('gov:setup', { list: list.map(([id, fill]) => ({ id, kind: 'real', fill })) }); return c; };
const clean = (g) => { const { updatedAt: _u, ...x } = copy(g); return x; }; // eslint-disable-line no-unused-vars
function desk(c) {
  const history = createHistory();
  let clock = 1e6;
  return (kind, payload = {}) => {
    const before = captureHistory(c.s, captureState(c.s));
    const op = { kind, ...payload };
    const res = applyOp(c.s, c.admin, op, kind.startsWith('history:') ? { history: history.forTab(c.s, c.admin, 'sekme_masa1_0000001') } : {});
    history.record(c.s, { profile: c.admin, tab: 'sekme_masa1_0000001', op, res, before, now: (clock += 5000) });
    return res;
  };
}
// Ulkenin net varligi dolarla: kasa - ic borc - bu ay alinan borc - kalemler + alacaklar
const worth = (c, id) => {
  const g = gov(c, id);
  const { fx } = c.s.settings;
  const usd = (v, cur) => conv(v || 0, cur, 'USD', fx);
  const lent = Object.values(c.s.govs).flatMap((x) => x.loans || []).filter((l) => l.lender === id).reduce((n, l) => n + usd(l.amount, l.cur), 0);
  return usd((g.econ.budget || 0) - (g.econ.debt || 0) - ((g.model && g.model.raised) || 0), g.currency) - (g.loans || []).reduce((n, l) => n + usd(l.amount, l.cur), 0) + lent;
};

test('gov:pay hibe: verenin kasasindan duser, alaninkine kurla girer, iki defterde satir; toplam korunur, tek geri al ve yinele', () => {
  const c = real([['TUR', true], ['SYR', true], ['DEU', true]]);
  const act = desk(c);
  const was = ['TUR', 'SYR'].map((id) => clean(gov(c, id)));
  const [w0, w1] = ['TUR', 'SYR'].map((id) => worth(c, id));
  for (const cur of ['TRY', 'SYP', 'USD']) {
    const amount = conv(1e9, 'USD', cur, c.s.settings.fx);
    const r = act('gov:pay', { from: 'TUR', to: 'SYR', amount, cur, mode: 'grant' });
    const [a, b] = ['TUR', 'SYR'].map((id) => gov(c, id));
    near(a.econ.budget, was[0].econ.budget - conv(1e9, 'USD', a.currency, c.s.settings.fx), 1e-9, cur);
    near(b.econ.budget, was[1].econ.budget + conv(1e9, 'USD', b.currency, c.s.settings.fx), 1e-9, cur);
    near(worth(c, 'TUR') + worth(c, 'SYR'), w0 + w1, 1e-9, cur);
    const [x, y] = [a.ledger.at(-1), b.ledger.at(-1)];
    assert.deepEqual([x.loan.kind, x.loan.who, x.loan.cur, y.loan.kind, y.loan.who, r.data.short], ['give', 'SYR', cur, 'got', 'TUR', '']);
    near(x.amount, -r.data.out);
    near(y.amount, r.data.into);
    assert.deepEqual([r.log.title.split(', ')[0], r.log.fields], ['Türkiye → Suriye', ['grant']]);
    act('history:undo');
    assert.deepEqual(['TUR', 'SYR'].map((id) => clean(gov(c, id))), was);
    act('history:redo');
    near(gov(c, 'TUR').econ.budget, a.econ.budget);
    act('history:undo');
  }
  assert.equal(gov(c, 'SYR').loans, was[1].loans === undefined ? undefined : gov(c, 'SYR').loans);
});

test('gov:pay borc: kalem alacaklisiyla dogar, faiz ve vade yazilir, faizi alacakliya akar, vadesinde geri doner', () => {
  const c = real([['TUR', true], ['SYR', true]]);
  const n = (gov(c, 'SYR').loans || []).length;
  const r = applyOp(c.s, c.admin, { kind: 'gov:pay', from: 'TUR', to: 'SYR', amount: 2e8, cur: 'USD', mode: 'loan', rate: 6, due: '2026-05-10' }, {});
  const L = gov(c, 'SYR').loans.at(-1);
  assert.deepEqual([gov(c, 'SYR').loans.length, L.k, L.cur, L.amount, L.rate, L.due, L.lender], [n + 1, r.data.k, 'USD', 2e8, 6, '2026-05-10', 'TUR']);
  near(c.view('TUR').money.parts.lend, conv(1e6, 'USD', 'TRY', c.s.settings.fx), 1e-6);
  c.setDate('2026-05-12');
  assert.equal((gov(c, 'SYR').loans || []).some((x) => x.k === L.k), false);
  assert.ok(gov(c, 'TUR').ledger.some((x) => x.loan && x.loan.kind === 'in' && x.loan.amt === 2e8));
});

test('gov:pay bos kasa: veren parayi ic borca yazar, alanin kasasi bu tutarla acilir; para yoktan dogmaz, ay basinda da kaybolmaz', () => {
  const c = real([['TUR', false], ['POL', false], ['DEU', false]]);
  const twin = real([['TUR', false], ['POL', false], ['DEU', false]]);
  const act = desk(c);
  const was = ['TUR', 'POL'].map((id) => clean(gov(c, id)));
  const sum = () => worth(c, 'TUR') + worth(c, 'POL');
  const s0 = sum();
  const r = act('gov:pay', { from: 'TUR', to: 'POL', amount: 1e9, cur: 'USD', mode: 'grant' });
  assert.equal(r.data.short, 'debt');
  assert.equal(gov(c, 'TUR').econ.budget, undefined, 'verenin kasasi bos kalir');
  near(gov(c, 'TUR').model.raised, r.data.out, 1e-9);
  near(gov(c, 'POL').econ.budget, r.data.into, 1e-9);
  assert.deepEqual([gov(c, 'TUR').ledger.at(-1).amount, gov(c, 'TUR').ledger.at(-1).loan.amt], [0, 1e9], 'satir kasayi oynatmaz, tutari yazar');
  near(sum(), s0, 1e-9);
  for (const x of [c, twin]) x.setDate('2026-01-20');
  // ikizine gore fark: veren 1 Mr $ eksik, alan 1 Mr $ fazla
  near(worth(c, 'TUR') - worth(twin, 'TUR'), -1e9, 2e-3);
  near(worth(c, 'POL') - worth(twin, 'POL'), 1e9, 2e-3);
  const d = real([['TUR', false], ['POL', false]]);
  const undo = desk(d);
  const w2 = clean(gov(d, 'TUR'));
  undo('gov:pay', { from: 'TUR', to: 'POL', amount: 1e9, cur: 'USD', mode: 'loan' });
  undo('history:undo');
  assert.deepEqual(clean(gov(d, 'TUR')), w2);
  assert.deepEqual(w2, was[0]);
});

test('gov:pay kasa yetmezse: kasa eksiye iner, ay basinda en cok bir aylik gelir kadar ic borca doner; toplam varlik degismez', () => {
  const c = country('middle');
  country('rich', { c, id: 'DEU', cur: 'EUR', perUsd: 0.9 });
  const inc = gov(c, 'TUR').baseIncome;
  const amount = gov(c, 'TUR').econ.budget + inc * 2;
  const r = c.act('gov:pay', { from: 'TUR', to: 'DEU', amount, cur: 'TRY', mode: 'grant' });
  assert.equal(r.data.short, 'later');
  near(gov(c, 'TUR').econ.budget, -2 * inc, 1e-6);
  const debt = gov(c, 'TUR').econ.debt;
  c.setDate(addM(D, 1));
  assert.ok(gov(c, 'TUR').econ.budget > -1.2 * inc && gov(c, 'TUR').econ.budget < -0.5 * inc);
  assert.ok(gov(c, 'TUR').econ.debt > debt + inc * 0.9);
  c.setDate(addM(D, 4));
  assert.ok(gov(c, 'TUR').econ.budget > -1);
  const big = country('middle');
  country('rich', { c: big, id: 'DEU', cur: 'EUR', perUsd: 0.9 });
  assert.equal(big.act('gov:pay', { from: 'TUR', to: 'DEU', amount: gov(big, 'TUR').econ.budget + 9 * inc, cur: 'TRY', mode: 'grant' }).data.short, 'broke');
});

test('gov:pay reddi: yari yazim yok; delege yapamaz', () => {
  const c = real([['TUR', true], ['SYR', true]]);
  const was = JSON.stringify(c.s.govs);
  const no = (p, re) => assert.throws(() => c.act('gov:pay', { from: 'TUR', to: 'SYR', amount: 1e6, cur: 'USD', mode: 'grant', ...p }), re);
  no({ to: 'TUR' }, /kendine/);
  no({ to: 'FRA' }, /durumu bulunamadı/);
  no({ to: '__proto__' }, /durumu bulunamadı/);
  for (const amount of [0, -5, NaN, Infinity, '5', 1e22]) no({ amount }, /./);
  no({ cur: 'QQQ' }, /listede yok/);
  no({ mode: 'gift' }, /türü/);
  no({ mode: 'loan', rate: 101 }, /Faiz/);
  no({ mode: 'loan', due: 'yarin' }, /Vade/);
  no({ amount: 1e-9 }, /küçük/);
  assert.throws(() => applyOp(c.s, { ...c.admin, role: 'delegate', id: 'p_x' }, { kind: 'gov:pay', from: 'TUR', to: 'SYR', amount: 1, cur: 'USD', mode: 'grant' }), /Kriz Masası/);
  c.act('country:update', { code: 'SYR', patch: { hidden: true } });
  no({}, /haritada yok/);
  assert.equal(JSON.stringify(c.s.govs), was);
});

test('gizlilik: satiri yalniz iki ulkenin delegasyonu okur; gorulmeyen devletin kimligi ve adi gitmez', () => {
  const c = scene('2026-01-01');
  const P = (name) => { const p = makeProfile({ username: name, displayName: name, role: 'delegate', passHash: 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' }); c.s.profiles = [...c.s.profiles, p]; return p; };
  const [tur, syr, other] = ['turk', 'suriye', 'baska'].map(P);
  c.act('gov:setup', { list: ['TUR', 'SYR'].map((id) => ({ id, kind: 'real', fill: true })) });
  c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [tur.id], groups: [] } } });
  c.act('gov:update', { id: 'SYR', patch: { delegation: { profiles: [syr.id], groups: [] } } });
  const layer = c.act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer.id;
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer, title: 'Saklı Ülke', visibility: { mode: 'admin' }, geometry: { type: 'Polygon', coordinates: [[[10, 10], [11, 10], [11, 11], [10, 11], [10, 10]]] } } }).data.item.id;
  c.act('gov:update', { id: st, patch: { currency: 'USD', econ: { budget: 5e9, gdp: 1e11, population: 5e6 } } });
  c.act('gov:pay', { from: st, to: 'TUR', amount: 1e7, cur: 'USD', mode: 'grant' });
  c.act('gov:pay', { from: 'TUR', to: 'SYR', amount: 2e7, cur: 'USD', mode: 'grant' });
  const full = buildFullState(c.s);
  const see = (p) => filterStateFor(full, p);
  const row = (p, id) => ((see(p).govs[id] || {}).ledger || []).map((r) => r.loan && [r.loan.kind, r.loan.who]);
  assert.deepEqual(row(tur, 'TUR'), [['got', HIDDEN_OWNER], ['give', 'SYR']]);
  assert.deepEqual(row(syr, 'SYR'), [['got', 'TUR']]);
  for (const [p, id] of [[tur, 'SYR'], [syr, 'TUR'], [other, 'TUR'], [other, 'SYR']]) assert.equal(see(p).govs[id].ledger, undefined);
  for (const p of [tur, syr, other]) { const txt = JSON.stringify(see(p)); assert.ok(!txt.includes(st) && !txt.includes('Saklı')); }
});

test('gov:aid: baslangictaki dis destek kapaninca acik kasadan, kasa bitince borcla kapanir; azalinca pay pay; null bastaki haline doner', () => {
  const c = real([['UKR', true], ['POL', true]]);
  const act = desk(c);
  const p0 = c.view('UKR').money.parts;
  const gdp = c.view('UKR').card.econ.gdp;
  const a0 = aidOf(gov(c, 'UKR').model);
  assert.ok(p0.aid > 0 && a0 > 0.05);
  const was = clean(gov(c, 'UKR'));
  act('gov:aid', { id: 'UKR', share: 0 });
  const p1 = c.view('UKR').money.parts;
  assert.equal(p1.aid, undefined);
  near(p1.fin, gdp * 0.1 / 12, 1e-6, 'borcla kapanan kisim ayni');
  near(c.view('UKR').money.monthly, -p0.aid, 1e-6, 'kapanan destek kadar acik');
  act('history:undo');
  assert.deepEqual(clean(gov(c, 'UKR')), was);
  act('gov:aid', { id: 'UKR', share: a0 / 2 });
  near(c.view('UKR').money.parts.aid, p0.aid / 2, 1e-6);
  act('gov:aid', { id: 'UKR', share: 0 });
  const cash = gov(c, 'UKR').econ.budget;
  c.skip(1);
  assert.ok(gov(c, 'UKR').econ.budget < cash);
  const debt = gov(c, 'UKR').econ.debt;
  c.skip(18);
  assert.ok(Math.abs(gov(c, 'UKR').econ.budget) < 1 && gov(c, 'UKR').econ.debt > debt * 1.2, 'kasa bitti, borc buyudu');
  assert.ok(c.view('UKR').calc.debtLoad > 5, 'kapanan destegin borcu yuk sayilir');
  act('gov:aid', { id: 'UKR', share: null });
  near(aidOf(gov(c, 'UKR').model), a0, 1e-9);
  assert.equal('aid' in gov(c, 'UKR').model.anc, false);
  assert.throws(() => act('gov:aid', { id: 'POL', share: 0.1 }), /dış destek satırı yok/);
  assert.throws(() => act('gov:aid', { id: 'UKR', share: 1.5 }), /arasında/);
  assert.throws(() => applyOp(c.s, { ...c.admin, role: 'delegate', id: 'p_x' }, { kind: 'gov:aid', id: 'UKR', share: 0 }), /Kriz Masası/);
});

test('gov:aid: 0 kayitta, "Yeni denge"de ve birlesmede korunur; gun gun ve tek atlayis ayni', () => {
  const make = () => { const c = real([['UKR', FILL_CASH], ['POL', FILL_CASH]]); c.act('gov:aid', { id: 'UKR', share: 0 }); return c; };
  const c = make();
  assert.equal(normalizeGov(copy(gov(c, 'UKR')), 'UKR').model.anc.aid, 0);
  c.act('gov:model', { id: 'UKR', action: 'rebase' });
  assert.equal(aidOf(gov(c, 'UKR').model), 0);
  const [one, days] = [make(), make()];
  one.setDate('2026-04-11');
  for (let d = '2026-01-01'; d < '2026-04-11';) { d = addDays(d, 1); days.setDate(d); }
  const tot = (x) => (gov(x, 'UKR').econ.budget || 0) - (gov(x, 'UKR').econ.debt || 0) - (gov(x, 'UKR').model.raised || 0);
  near(tot(days), tot(one), 1e-6);
  const w = make();
  write(w, 'POL', (g) => ({ ...g, model: { ...g.model, anc: { ...g.model.anc, aid: 0.02 } } }));
  w.act('gov:join', { from: 'UKR', into: 'POL' });
  const aid = aidOf(gov(w, 'POL').model);
  assert.ok(aid > 0.005 && aid < 0.02, String(aid));
});

test('iki masa: arada kasasi ve tarihi oynayan ulkede yalniz bu odeme geri alinir, para kaybolmaz; bolunemiyorsa hicbiri donmez', () => {
  const pair = (fill, mode, date) => {
    const [c, twin] = [real([['TUR', fill], ['DEU', true]]), real([['TUR', fill], ['DEU', true]])];
    const act = desk(c);
    act('gov:pay', { from: 'TUR', to: 'DEU', amount: 1e9, cur: 'USD', mode });
    for (const x of [c, twin]) { // oteki masa
      x.act('gov:ledger', { id: 'DEU', amount: 777 });
      x.act('gov:update', { id: 'TUR', patch: { notes: 'arada' } });
      if (date) x.setDate(date);
    }
    return { c, twin, n: act('history:undo').data.history.applied };
  };
  for (const [fill, mode, date] of [[true, 'grant', ''], [true, 'loan', '2026-02-15'], [false, 'grant', ''], [false, 'grant', '2026-01-20'], [false, 'grant', '2026-02-15']]) {
    const { c, twin, n } = pair(fill, mode, date);
    assert.equal(n, 2, `${fill} ${mode} ${date}`);
    for (const id of ['TUR', 'DEU']) assert.ok(Math.abs(worth(c, id) - worth(twin, id)) < 2e6, `${fill} ${mode} ${date} ${id}: ${worth(c, id) - worth(twin, id)}`);
    assert.equal((gov(c, 'DEU').loans || []).length, (gov(twin, 'DEU').loans || []).length);
    assert.ok(!(gov(c, 'TUR').ledger || []).some((r) => r.loan), 'satiri da kalkar');
  }
  // arada para birimi degisen kartta fark eski parayladir: hicbir kasa oynamaz
  const c = real([['TUR', true], ['DEU', true]]);
  const act = desk(c);
  act('gov:pay', { from: 'TUR', to: 'DEU', amount: 1e9, cur: 'USD', mode: 'grant' });
  write(c, 'DEU', (g) => ({ ...g, currency: 'USD' }));
  const was = JSON.stringify(c.s.govs);
  assert.equal(act('history:undo').data.history.applied, 0);
  assert.equal(JSON.stringify(c.s.govs), was);
});

test('gov:pay "yetmezse" sozu motorun yaptigidir: eksi kasa yuku 60 puani asirirsa "alone"', () => {
  const c = country('middle');
  country('rich', { c, id: 'DEU', cur: 'EUR', perUsd: 0.9 });
  write(c, 'TUR', (g) => ({ ...g, model: { ...g.model, debtRef: 0 } }));
  const { gdp } = c.view().card.econ;
  const inc = c.view().money.parts.inc;
  write(c, 'TUR', (g) => ({ ...g, econ: { ...g.econ, debt: Math.round(gdp * 0.59) } }));
  const pay = (k) => c.act('gov:pay', { from: 'TUR', to: 'DEU', amount: (gov(c, 'TUR').econ.budget || 0) + inc * k, cur: 'TRY', mode: 'grant' }).data.short;
  assert.equal(pay(4), 'alone');
  c.skip(1);
  assert.equal(gov(c, 'TUR').model.shut, 1);
  assert.ok(gov(c, 'TUR').econ.budget < -3.5 * inc, 'ic borca donmedi');
});
