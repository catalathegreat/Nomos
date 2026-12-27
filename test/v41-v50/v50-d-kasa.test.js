// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. Bir ulkenin kasasina iki (ve uc) masa
// para yazar: geri alma hangi sirayla olursa olsun yalniz duran islemlerin parasi kalir, hicbiri kalmayinca kasa yine bostur
// (docs/denetim/v50-2026-12-20/kol-d.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { J, base } from '../yardimcilar/v49-k2-ortak.js';
import { applyOp, makeProfile, upgradeSession } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { GOV_BYTES_MAX, govBytes, normalizeGov } from '../../shared/gov.js';

const B = base();
const three = { ...makeProfile({ username: 'masa3', displayName: 'Masa 3', role: 'admin', passHash: 'x' }) };
function desks(cash, limits = {}) {
  const w = { s: upgradeSession(J(B.s), () => {}), hist: createHistory(limits), now: 1e6, file: '' };
  w.s.profiles = [...w.s.profiles, { ...three, passHash: w.s.profiles[0].passHash }];
  const people = [B.ids.admin, B.ids.two, three.id];
  applyOp(w.s, w.s.profiles[0], { kind: 'gov:update', id: 'TUR', set: { 'econ.budget': cash } }, {});
  const at = (i) => [w.s.profiles.find((p) => p.id === people[i]), `sekmeAnahtari_v50d_${i}`];
  w.act = (i, kind, p = {}, wait = 5000) => {
    const [me, tab] = at(i);
    const before = captureHistory(w.s, captureState(w.s));
    const op = { kind, ...J(p) };
    const res = applyOp(w.s, me, op, {});
    return w.hist.record(w.s, { profile: me, tab, op, res, before, now: (w.now += wait) });
  };
  w.go = (i, kind) => applyOp(w.s, at(i)[0], { kind: `history:${kind}` }, { history: w.hist.forTab(w.s, ...at(i)) }).data.history;
  w.restart = () => {
    const out = w.hist.dump(w.s);
    if (out) w.file = out.text;
    w.s = upgradeSession(J(w.s), () => {});
    w.hist = createHistory({ ...limits, load: () => (w.file ? JSON.parse(w.file) : null) });
  };
  return w;
}
const orders = (l) => (l.length < 2 ? [l] : l.flatMap((x, i) => orders([...l.slice(0, i), ...l.slice(i + 1)]).map((y) => [x, ...y])));
const ACTS = [['gov:ledger', { id: 'TUR', amount: 5e9, note: 'a' }, 5e9], ['gov:ledger', { id: 'TUR', amount: 3e9, note: 'b' }, 3e9], ['gov:ledger', { id: 'TUR', amount: -3e9, note: 'c' }, -3e9]];

test('kasasi bos ulkeye iki ve uc masa para yazar: her geri alma sirasinda duran islemlerin toplami, sonunda yine bos; yineleme ve yeniden acilis', () => {
  for (const n of [2, 3]) for (const order of orders([0, 1, 2].slice(0, n))) for (const again of [false, true]) {
    const at = `${n} ${order} ${again}`;
    const w = desks(null);
    const card = J(w.s.govs.TUR);
    assert.equal(card.econ.budget, undefined);
    const on = new Set();
    const check = (msg) => {
      const { econ, ledger = [] } = w.s.govs.TUR;
      const want = [...on].reduce((x, i) => x + ACTS[i][2], 0);
      assert.equal(econ.budget, on.size ? want : undefined, `${at} ${msg}`);
      assert.equal(ledger.length, (card.ledger || []).length + on.size, `${at} ${msg} satirlar`);
    };
    for (let i = 0; i < n; i++) { w.act(i, ACTS[i][0], ACTS[i][1]); on.add(i); }
    for (let lap = 0; lap < 2; lap++) {
      for (const i of order) { if (again) w.restart(); assert.equal(w.go(i, 'undo').skippedCount || 0, 0, at); on.delete(i); check(`geri ${lap}/${i}`); }
      assert.deepEqual({ ...J(w.s.govs.TUR), updatedAt: 0 }, { ...card, updatedAt: 0 }, `${at}: kart bastaki gibi`);
      for (const i of [...order].reverse()) { if (again) w.restart(); assert.equal(w.go(i, 'redo').skippedCount || 0, 0, at); on.add(i); check(`ileri ${lap}/${i}`); }
    }
  }
});

test('kasasi 0 yazili ulkede kasa 0 kalir; arada harcanan para eksiye yazilir', () => {
  const w = desks(0);
  w.act(0, ...ACTS[0].slice(0, 2));
  w.act(1, ...ACTS[1].slice(0, 2));
  w.go(0, 'undo');
  w.go(1, 'undo');
  assert.equal(w.s.govs.TUR.econ.budget, 0);
  const x = desks(null);
  x.act(0, ...ACTS[0].slice(0, 2));
  x.act(1, 'gov:ledger', { id: 'TUR', amount: -4e9, note: 'harcama' });
  x.go(0, 'undo');
  assert.equal(x.s.govs.TUR.econ.budget, -4e9);
  x.go(0, 'redo');
  assert.equal(x.s.govs.TUR.econ.budget, 1e9);
});

test('masa kasayi bu arada elle yazdiysa elle yazilan kalir; o da geri alininca duran para, hicbiri kalmayinca bos', () => {
  const w = desks(null);
  const [, rows] = cash(w);
  w.act(0, ...ACTS[0].slice(0, 2));
  w.act(1, 'gov:update', { id: 'TUR', set: { 'econ.budget': 9e9 } });
  w.go(0, 'undo');
  assert.deepEqual(cash(w), [9e9, rows]);
  w.go(1, 'undo');
  assert.deepEqual(cash(w), [undefined, rows]);
  w.go(0, 'redo');
  assert.deepEqual(cash(w), [5e9, rows + 1]);
});

const date = (gameDate) => ['session:update', { patch: { settings: { gameDate } } }];
const cash = (w) => [w.s.govs.TUR.econ.budget, (w.s.govs.TUR.ledger || []).length];
// Resmi veriyle kurulan ulkede bos kasaya tarih yazmaz (blankCash); elle kurulanda o aylarin geliri yazilir
test('arada tarih ilerlediyse de: para ve tarih hangi sirayla geri ve ileri alinirsa alinsin kasada yalniz duran islemlerin parasi; hicbiri kalmayinca bos', () => {
  const D = date('2030-03-01');
  const make = (real) => {
    const w = desks(null);
    if (real) {
      w.act(2, 'gov:reset', { id: 'TUR' });
      w.act(2, 'gov:setup', { list: [{ id: 'TUR', kind: 'real', fill: true }] });
      w.act(2, 'gov:update', { id: 'TUR', set: { 'econ.budget': null } });
    }
    return w;
  };
  const near = (w, [v, rows], at) => {
    const [x, n] = cash(w);
    assert.ok(v === undefined ? x === undefined : Math.abs(x - v) < 1, `${at}: kasa ${x}, beklenen ${v}`);
    assert.equal(n, rows, `${at}: satir`);
  };
  for (const real of [false, true]) for (const pay of [ACTS[0].slice(0, 2), ['gov:pay', { from: 'SYR', to: 'TUR', amount: 1e9, cur: 'USD', mode: 'grant' }]]) {
    const alone = (...a) => { const w = make(real); w.act(...a); return cash(w); };
    const none = cash(make(real));
    const [A, T] = [alone(0, ...pay), alone(1, ...D)];
    assert.equal(T[0] === undefined, real);
    for (const first of [0, 1]) for (const order of [[0, 1], [1, 0]]) for (const back of [[0, 1], [1, 0]]) for (const again of [false, true]) {
      const w = make(real);
      const go = (i, k) => { if (again) w.restart(); assert.equal(w.go(i, k).skippedCount || 0, 0); };
      for (const i of [first, 1 - first]) w.act(i, ...(i ? D : pay));
      const both = cash(w);
      const at = `${real} ${pay[0]} ${first} ${order} ${back} ${again}`;
      const rest = (x) => [both[0] - (x[0] || 0), both[1] - x[1] + none[1]];
      const [money, month] = first === 0 ? [A, rest(A)] : [rest(T), T]; // iki islemin kendi payi (hibenin kuru o gunundur)
      const only = (i) => (i ? month : money);
      go(order[0], 'undo');
      near(w, only(order[1]), `${at} biri geri`);
      go(order[1], 'undo');
      near(w, none, `${at} ikisi geri`);
      go(back[0], 'redo');
      // resmi kartta bos kasaya sonradan ileri alinan tarih yeni yapilmis gibi yazmaz; geri alindigi kart duruyorsa aynen doner
      if (!(real && back[0] === 1)) near(w, only(back[0]), `${at} biri ileri`);
      else assert.ok([undefined, month[0]].some((v) => v === cash(w)[0]), `${at} tarih ileri`);
    }
  }
});

test('yeniden kurulan karta ya da elle yazilan 0 kasaya eski "bos kasa" isareti islemez; elle yazim geri alininca isaret yine gecerli', () => {
  const w = desks(null);
  const fresh = () => { w.act(0, 'gov:reset', { id: 'TUR' }); w.act(0, 'gov:setup', { list: [{ id: 'TUR', kind: 'real', fill: true }] }); };
  fresh(); // defteri bos kart
  w.act(0, 'gov:update', { id: 'TUR', set: { 'econ.budget': null } });
  w.act(0, ...ACTS[0].slice(0, 2));
  w.act(1, ...ACTS[1].slice(0, 2));
  w.go(0, 'undo');
  fresh();
  w.act(0, 'gov:update', { id: 'TUR', set: { 'econ.budget': 0 } });
  w.act(0, 'gov:model', { id: 'TUR', action: 'rebase' });
  w.act(0, 'gov:update', { id: 'TUR', set: { 'econ.population': 7e7 } });
  w.go(0, 'undo');
  assert.equal(w.s.govs.TUR.econ.budget, 0);
  const x = desks(null);
  x.act(0, ...ACTS[0].slice(0, 2));
  x.act(1, ...ACTS[1].slice(0, 2));
  x.go(0, 'undo');
  x.act(1, 'gov:update', { id: 'TUR', set: { 'econ.budget': 0 } });
  x.restart();
  x.go(1, 'undo');
  assert.equal(x.s.govs.TUR.econ.budget, 3e9);
  x.go(1, 'undo');
  assert.equal(x.s.govs.TUR.econ.budget, undefined);
});

// Resmi veriyle kurulu iki ulke; TUR kasasi girilmemis, LBN yerine SYR oder
const TL = 4.9e10; // oteki ulkenin kasasi bol
const real = (limits) => {
  const w = desks(null, limits);
  w.act(2, 'gov:reset', { id: 'TUR' });
  w.act(2, 'gov:setup', { list: [{ id: 'TUR', kind: 'real', fill: true }] });
  w.act(2, 'gov:update', { id: 'TUR', set: { 'econ.budget': null } });
  w.act(2, 'gov:update', { id: 'SYR', set: { 'econ.budget': TL * 1e6 } });
  return w;
};
const give = (mode, usd = 1e8) => ['gov:pay', { from: 'TUR', to: 'SYR', amount: usd, cur: 'USD', mode, ...(mode === 'loan' ? { rate: 5 } : {}) }];
const get = ['gov:pay', { from: 'SYR', to: 'TUR', amount: 1e8, cur: 'USD', mode: 'grant' }];
const hand = (v) => ['gov:update', { id: 'TUR', set: { 'econ.budget': v } }];
const debt = (w, id = 'TUR') => (w.s.govs[id].econ.debt || 0) + (w.s.govs[id].model?.raised || 0);

test('kasasi bos ulke once kendisi para verdiyse de iki para hangi sirayla geri alinirsa alinsin kasa bos doner; sonraki tarih kasaya yazmaz', () => {
  for (const first of [give('grant'), give('loan')]) for (const second of [ACTS[0].slice(0, 2), get]) for (const order of [[0, 1], [1, 0]]) for (const again of [false, true]) {
    const w = real();
    const [start, owed] = [cash(w), debt(w)];
    assert.equal(start[0], undefined);
    w.act(0, ...first);
    assert.deepEqual(cash(w), [undefined, 1]);
    w.act(1, ...second);
    for (const i of order) { if (again) w.restart(); assert.equal(w.go(i, 'undo').skippedCount || 0, 0); }
    assert.deepEqual([cash(w), debt(w)], [start, owed]);
    w.act(0, ...date('2026-08-01'));
    assert.equal(cash(w)[0], undefined);
  }
});

test('oteki masa kasayi elle 0 yaptiysa ilk paranin geri alinmasi kasayi eksiye indirmez; elle yazim da geri alininca bos', () => {
  for (const again of [false, true]) {
    const w = real();
    w.act(1, ...ACTS[1].slice(0, 2));
    w.act(0, ...hand(0));
    const go = (i, k) => { if (again) w.restart(); assert.equal(w.go(i, k).skippedCount || 0, 0); return cash(w); };
    assert.deepEqual(go(1, 'undo'), [0, 0]);
    assert.deepEqual(go(0, 'undo'), [undefined, 0]);
    assert.deepEqual(go(1, 'redo'), [3e9, 1]);
    assert.deepEqual(go(0, 'redo'), [0, 1]);
    assert.deepEqual(go(0, 'undo'), [3e9, 1]);
  }
});

test('verilen paranin karsiligi geri alininca kasa eksiye inmez, odeme borca yazilir; karsiligi donunce borc kalkar', () => {
  const w = real();
  const owed = debt(w);
  w.act(0, 'gov:ledger', { id: 'TUR', amount: 9e9, note: 'a' });
  w.act(1, ...give('grant'));
  const left = cash(w)[0];
  assert.ok(left > 0 && left < 9e9);
  for (let lap = 0; lap < 2; lap++) {
    w.go(0, 'undo');
    assert.equal(cash(w)[0], undefined);
    assert.ok(Math.abs(debt(w) - owed - (9e9 - left)) < 1);
    w.go(0, 'redo');
    assert.deepEqual([cash(w)[0], debt(w)], [left, owed]);
  }
  w.go(0, 'undo');
  w.act(2, ...ACTS[1].slice(0, 2)); // borca gecen odeme yeni gelen paradan dusmez
  assert.equal(cash(w)[0], 3e9);
  w.go(1, 'undo');
  assert.deepEqual([cash(w)[0], debt(w)], [3e9, owed]);
  w.go(2, 'undo');
  assert.deepEqual([cash(w)[0], debt(w)], [undefined, owed]);
});

test('ayni tutari iki masa da elle yazdiysa ve arada nufus degistiyse ilk yazan da geri alabilir; hepsi geri alininca kasa bos', () => {
  const w = real();
  const card = J(w.s.govs.TUR);
  w.act(0, ...hand(9e9));
  w.act(1, ...hand(null));
  w.act(1, 'gov:update', { id: 'TUR', set: { 'econ.population': 7e7 } });
  w.act(1, ...hand(9e9));
  assert.equal(w.go(0, 'undo').skippedCount || 0, 0);
  assert.equal(cash(w)[0], 9e9);
  for (let i = 0; i < 3; i++) assert.equal(w.go(1, 'undo').skippedCount || 0, 0);
  assert.deepEqual({ ...J(w.s.govs.TUR), updatedAt: 0 }, { ...card, updatedAt: 0 });
  for (const make of [real, () => desks(null)]) { // para, ardindan oteki masanin nufus yazimi: once para geri alinsa da nufus doner
    const x = make();
    const was = J(x.s.govs.TUR);
    x.act(0, ...ACTS[1].slice(0, 2));
    x.act(1, 'gov:update', { id: 'TUR', set: { 'econ.population': 7e7 } });
    for (const i of [0, 1]) assert.equal(x.go(i, 'undo').skippedCount || 0, 0);
    assert.deepEqual({ ...J(x.s.govs.TUR), updatedAt: 0 }, { ...was, updatedAt: 0 });
  }
});

// Olcut: duran islemleri bastan yapmak. Kasa ile borcun farki ayni cikar, kasa ancak orada da eksiyse eksidir; sonunda kart bastaki gibi
const SEEDS = Number(process.env.TOHUM) || 60;
test('rastgele: iki ve uc masa, para veren ve alan, hibe, borc, kasa hareketi, elle yazma; butun geri alma siralari', () => {
  const OPS = [ACTS[0], ACTS[1], ['gov:ledger', { id: 'TUR', amount: -4e9, note: 'd' }], give('grant', 2e7), give('loan', 2e7), get,
    ['gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 5e7, rate: 4 } }], hand(0), hand(9e9), hand(null)];
  for (let seed = 1; seed <= SEEDS; seed++) {
    let x = seed * 7919;
    const r = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); };
    const n = 2 + (seed % 2);
    const w = real();
    const [start, owed] = [cash(w), debt(w)];
    const live = new Map();
    const stacks = [[], [], []];
    const back = [[], [], []];
    const log = [];
    for (let k = 0; k < 2 + r(5); k++) {
      const [i, j] = [r(n), r(OPS.length)];
      const was = JSON.stringify(cash(w));
      w.act(i, ...OPS[j].slice(0, 2));
      if (JSON.stringify(cash(w)) === was) continue; // ayni tutar yeniden yazildi: adim yok
      live.set(k, j);
      stacks[i].push(k);
      log.push(`${i}:${j}`);
    }
    const check = () => {
      const v = real();
      for (const k of [...live.keys()].sort((a, b) => a - b)) v.act(0, ...OPS[live.get(k)].slice(0, 2));
      const [[c, rows], [c2, rows2]] = [cash(w), cash(v)];
      const at = `tohum ${seed} ${log.join(' ')}: ${c} ${debt(w)}, bastan ${c2} ${debt(v)}`;
      assert.equal(rows, rows2, at);
      assert.ok(!(c < -1) || c2 < -1, at);
      if (![...live.values()].some((j) => j >= 7)) assert.ok(Math.abs((c || 0) - debt(w) - ((c2 || 0) - debt(v))) < 2, at);
      if (!live.size) assert.deepEqual([c, rows, debt(w)], [...start, owed], at);
    };
    while (stacks.some((s) => s.length)) {
      const can = [0, 1, 2].filter((i) => stacks[i].length);
      const i = can[r(can.length)];
      if (seed % 3 === 0) w.restart();
      assert.equal(w.go(i, 'undo').skippedCount || 0, 0, `tohum ${seed} ${log.join(' ')}`);
      const k = stacks[i].pop();
      back[i].push([k, live.get(k)]);
      live.delete(k);
      log.push(`${i}-`);
      check();
      if (r(5) === 0) {
        assert.equal(w.go(i, 'redo').skippedCount || 0, 0, `tohum ${seed} ${log.join(' ')}`);
        const [q, j] = back[i].pop();
        live.set(q, j);
        stacks[i].push(q);
        log.push(`${i}+`);
        check();
      }
    }
  }
});

test('uzun oyun: siradan dusen yazimlar birlesir, liste buyumez; yazarken birlesen tutar tek yazimdir; bozuk liste gecmisi dusurmez', () => {
  const w = real({ maxSteps: 5 });
  for (let i = 0; i < 400; i++) w.act(i % 2, 'gov:ledger', { id: 'TUR', amount: i % 3 ? 1e9 : -1e9, note: `${i}` });
  const at = cash(w)[0];
  w.restart();
  assert.ok(JSON.parse(w.file).cash.TUR.length <= 70);
  for (let i = 0; i < 5; i++) assert.equal(w.go(1, 'undo').skippedCount || 0, 0);
  assert.equal(cash(w)[0], at - [399, 397, 395, 393, 391].reduce((n, i) => n + (i % 3 ? 1e9 : -1e9), 0));
  const x = real();
  x.act(0, ...hand(1e9));
  const rows = () => { x.restart(); return JSON.parse(x.file).cash.TUR.length; };
  const one = rows();
  x.act(0, ...hand(2e9));
  x.act(0, ...hand(12e9), 100);
  assert.equal(rows(), one + 1);
  x.go(0, 'undo');
  assert.equal(cash(x)[0], 1e9);
  x.act(0, ...hand(12e9));
  x.act(1, ...ACTS[0].slice(0, 2));
  x.go(0, 'undo');
  assert.equal(cash(x)[0], 6e9);
  x.go(0, 'undo');
  assert.equal(cash(x)[0], 5e9);
  x.file = JSON.stringify({ ...JSON.parse(x.hist.dump(x.s).text), cash: { TUR: [['a', 9, null]], SYR: 4 } });
  const doc = x.file;
  x.hist = createHistory({ load: () => JSON.parse(doc) });
  assert.equal(x.go(1, 'undo').skippedCount || 0, 0);
  assert.equal(cash(x)[0], 0); // liste yoksa v49 kurali
});

const bare = (w) => Object.fromEntries(Object.entries(J(w.s.govs)).map(([id, c]) => [id, { ...c, updatedAt: 0 }]));
const set = (w, v) => applyOp(w.s, w.s.profiles[0], { kind: 'gov:update', id: 'TUR', set: { 'econ.budget': v } }, {}); // gecmisten once yazili kasa

test('kasasi yazili ulkede kasa silinip hemen yeni tutar yazilir (tek adim): geri alma silinmeden onceki tutari getirir; arada oteki masanin parasi kalir', () => {
  for (const again of [false, true]) for (const start of [1e12, 0, null]) {
    const w = real();
    set(w, start);
    const card = bare(w);
    const go = (i, k) => { if (again) w.restart(); assert.equal(w.go(i, k).skippedCount || 0, 0); return cash(w)[0] ?? null; };
    w.act(0, ...hand(null));
    w.act(0, ...hand(5e11), 300);
    assert.equal(go(0, 'undo'), start);
    assert.deepEqual(bare(w), card);
    assert.equal(go(0, 'redo'), 5e11);
    w.act(1, ...ACTS[0].slice(0, 2));
    assert.equal(go(0, 'undo'), (start || 0) + 5e9);
    assert.equal(go(1, 'undo'), start);
    assert.deepEqual(bare(w), card);
  }
  // ayri adimlarda da: A siler, B yazar ya da para ekler
  for (const second of [hand(5e11), ACTS[0].slice(0, 2)]) for (const order of [[0, 1], [1, 0]]) {
    const w = real();
    set(w, 1e12);
    const card = bare(w);
    w.act(0, ...hand(null));
    w.act(1, ...second);
    for (const i of order) assert.equal(w.go(i, 'undo').skippedCount || 0, 0);
    assert.deepEqual(bare(w), card);
  }
});

test('kasasi yazili ulkede de elle yazilan tutar kazanir, once yazilan paranin geri alinmasi onu oynatmaz', () => {
  const w = real();
  set(w, 1e10);
  w.act(0, ...ACTS[1].slice(0, 2));
  w.act(1, ...hand(0));
  w.go(0, 'undo');
  assert.deepEqual(cash(w), [0, 0]);
  w.go(1, 'undo');
  assert.deepEqual(cash(w), [1e10, 0]);
});

test('bir masa para yazar, oteki ulkeyi birlestirir ya da toprak verir / alir: iki sirada da ikisi de geri doner, kasa eksiye inmez', () => {
  const moves = [['gov:join', { from: 'SYR', into: 'TUR' }], ['gov:share', { from: 'TUR', into: 'SYR', share: 0.2 }], ['gov:share', { from: 'SYR', into: 'TUR', share: 0.2 }]];
  const take = ['gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 5e7, rate: 4 } }];
  for (const start of [null, 0, 1e11]) for (const move of moves) for (const pay of [ACTS[0].slice(0, 2), take]) for (const again of [false, true]) for (const order of [[0, 1], [1, 0]]) {
    const at = `${start} ${move[0]} ${move[1].from} ${pay[0]} ${order} ${again}`;
    if (pay === take && move[1].from === 'TUR' && order[0] === 0) continue; // borc kaleminin bir kismi oteki ulkeye gecti: once devir geri alinir
    const w = real();
    set(w, start);
    const card = bare(w);
    w.act(0, ...pay);
    w.act(1, ...move);
    const both = bare(w);
    for (let lap = 0; lap < 2; lap++) {
      for (const i of order) {
        if (again) w.restart();
        assert.equal(w.go(i, 'undo').skippedCount || 0, 0, at);
        assert.ok(!(cash(w)[0] < 0), at);
      }
      assert.deepEqual(bare(w), card, at);
      for (const i of [0, 1]) assert.equal(w.go(i, 'redo').skippedCount || 0, 0, at);
      assert.deepEqual(bare(w), both, at);
    }
  }
  // paylasilan kasayi oteki masa elle yazdiysa birlesme geri donmez: para iki kez sayilmaz
  const w = real();
  w.act(0, ...moves[0]);
  w.act(1, ...hand(7e9));
  const was = bare(w);
  assert.ok(w.go(0, 'undo').skippedCount > 0);
  assert.deepEqual(bare(w), was);
});

test('silinip yeniden kurulan karta eski adim islemez; kartin yeni yazimlari sirayla geri doner', () => {
  const w = real();
  set(w, 1e12);
  w.act(0, ...hand(2e11));
  const card = bare(w);
  w.act(1, 'gov:reset', { id: 'TUR' });
  w.act(1, ...hand(45));
  w.act(1, ...hand(60), 100);
  assert.ok(w.go(0, 'undo').skippedCount > 0);
  assert.equal(cash(w)[0], 60);
  for (let i = 0; i < 2; i++) assert.equal(w.go(1, 'undo').skippedCount || 0, 0);
  assert.deepEqual(bare(w), card);
});

test('bagli ekonomi arada kapandiysa karsiliksiz gider borca yazilamaz: para kaybolmaz, oteki masanin adimlari geri doner', () => {
  const w = real();
  w.act(1, ...ACTS[0].slice(0, 2));
  const card = bare(w);
  w.act(0, 'gov:ledger', { id: 'TUR', amount: 9e9, note: 'a' });
  w.act(1, ...give('grant', 2e8));
  w.act(1, 'gov:model', { id: 'TUR', action: 'off' });
  const was = cash(w)[0] - debt(w);
  w.go(0, 'undo');
  assert.ok(Math.abs(cash(w)[0] - debt(w) - was + 9e9) < 1);
  for (let i = 0; i < 2; i++) assert.equal(w.go(1, 'undo').skippedCount || 0, 0);
  assert.deepEqual([cash(w), debt(w)], [[5e9, 1], debt({ s: { govs: { TUR: card.TUR } } })]);
});

test('rastgele: tek masa her kasa durumunda geri ve ileri alinca her adimda kart aynen; dosyadan acilista da', () => {
  const OPS = [ACTS[0], ['gov:ledger', { id: 'TUR', amount: -4e10, note: 'd' }], give('grant'), give('loan', 5e9), get, hand(0), hand(9e9), hand(null), hand('bilinmiyor'), date('2026-04-01'), date('2026-09-01'),
    ['gov:crisis', { start: [{ kind: 'disaster', size: 2, targets: ['TUR'] }] }], ['gov:share', { from: 'TUR', into: 'SYR', share: 0.2 }], ['gov:join', { from: 'SYR', into: 'TUR' }],
    ['gov:model', { id: 'TUR', action: 'off' }], ['gov:model', { id: 'TUR', action: 'rebase' }], ['gov:reset', { id: 'TUR' }], ['gov:update', { id: 'TUR', set: { 'econ.population': 7e7 } }]];
  for (let seed = 1; seed <= SEEDS; seed++) {
    let x = seed * 7919;
    const r = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); };
    const w = real();
    set(w, [null, 0, 1e12, -5e10][seed % 4]);
    const states = [bare(w)];
    const log = [];
    for (let i = 0; i < 3 + r(6); i++) {
      const op = OPS[r(OPS.length)];
      let m = null;
      try { m = w.act(0, ...op.slice(0, 2), r(3) ? 5000 : 200); } catch { continue; } // kart yok ya da islem bu halde olmaz
      if (!m) continue;
      log.push(`${op[0]} ${JSON.stringify(op[1]).slice(0, 60)}`);
      if (m.vanished) states.pop(); else if (m.merged) states[states.length - 1] = bare(w); else states.push(bare(w));
    }
    for (let lap = 0; lap < 2; lap++) {
      for (let i = states.length - 2; i >= 0; i--) {
        if (seed % 3 === 0) w.restart();
        assert.equal(w.go(0, 'undo').skippedCount || 0, 0, `tohum ${seed} ${log}`);
        assert.deepEqual(bare(w), states[i], `tohum ${seed} geri ${i} ${log}`);
      }
      for (let i = 1; i < states.length; i++) {
        assert.equal(w.go(0, 'redo').skippedCount || 0, 0, `tohum ${seed} ${log}`);
        assert.deepEqual(bare(w), states[i], `tohum ${seed} ileri ${i} ${log}`);
      }
    }
  }
});

// Borc kalemi: alinisi, odenmesi, kaydi. Olcut: kart her an, duran islemleri bastan yapan masanin kartidir; atlanan adim durur
const USD2 = { cur: 'USD', amount: 2e9, rate: 4 };
const key = (w) => ((w.s.govs.TUR.loans || []).find((l) => l.amount === 2e9 && l.rate === 4) || {}).k;
const repay = (amount) => (w) => ['gov:loan', { id: 'TUR', action: 'repay', k: key(w), ...(amount ? { amount } : {}) }];
const TAKES = [['gov:loan', { id: 'TUR', action: 'take', loan: USD2 }], ['gov:loan', { id: 'TUR', action: 'take', loan: { ...USD2, lender: 'SYR' } }],
  ['gov:pay', { from: 'SYR', to: 'TUR', amount: 2e9, cur: 'USD', mode: 'loan', rate: 4 }], ['gov:loan', { id: 'TUR', action: 'record', loan: USD2 }]];
const ENDS = [repay(), repay(1e9), (w) => ['gov:loan', { id: 'TUR', action: 'remove', k: key(w) }]];
const money = (w) => ['TUR', 'SYR'].map((id) => { const g = w.s.govs[id]; return [Math.round((g.econ.budget || 0) - debt(w, id)), (g.loans || []).map((l) => l.amount), (g.ledger || []).map((x) => x.amount)]; });

test('A borc alir, B oder ya da kaydini siler: hicbir sirada borc iki kez odenmez, alinmamis borc kartta kalmaz; yeniden acilista da', () => {
  for (const start of [null, 1e12]) for (const take of TAKES) for (const [n, end] of ENDS.entries()) for (const order of [[0, 1], [1, 0]]) for (const again of [false, true]) {
    const at = `${start} ${take[0]} ${take[1].action || ''} ${take[1].loan?.lender || ''} ${n} ${order} ${again}`;
    const fresh = () => { const w = real(); set(w, start); return w; };
    const alone = (steps) => { const w = fresh(); for (const i of [0, 1]) if (steps.has(i)) w.act(i, ...(i ? end(w) : take)); return money(w); };
    const w = fresh();
    const card = bare(w);
    w.act(0, ...take);
    w.act(1, ...end(w));
    const on = new Set([0, 1]);
    for (const i of order) {
      if (again) w.restart();
      const skip = w.go(i, 'undo').skippedCount || 0;
      if (!skip) on.delete(i);
      // once alan geri alirsa: odenen borcun alinisi kalir; yalniz kaydi silinen borcun parasi doner, silinen kayit da geri gelmez
      const free = n === 2 && take[1].action !== 'record';
      assert.equal(skip > 0, order[0] === 0 && (free ? i === 1 : i === 0), at);
      if (on.has(1) && !on.has(0)) assert.deepEqual(money(w), alone(new Set()), at); else assert.deepEqual(money(w), alone(on), at);
    }
    if (order[0] === 1) assert.deepEqual(bare(w), card, at);
  }
});

test('kaydi silinen borcun alinisi geri ve ileri alinir, sonra kayit geri gelirse alinisla birlikte gider; vadesi gelip odenen borcun alinisi geri alinmaz', () => {
  for (const start of [null, 1e12]) for (const take of TAKES.slice(0, 3)) for (const again of [false, true]) {
    const at = `${start} ${take[0]} ${take[1].loan?.lender || ''} ${again}`;
    const w = real();
    set(w, start);
    const card = bare(w);
    const go = (i, k) => { if (again) w.restart(); assert.equal(w.go(i, k).skippedCount || 0, 0, `${at} ${i} ${k}`); };
    w.act(0, ...take);
    const taken = bare(w);
    w.act(1, ...ENDS[2](w));
    for (const [i, k] of [[0, 'undo'], [0, 'redo'], [1, 'undo']]) go(i, k);
    assert.deepEqual(money(w), money({ s: { govs: taken } }), at);
    go(0, 'undo');
    assert.deepEqual(bare(w), card, at);
  }
  for (const start of [null, 1e12]) for (const order of [[0, 1], [1, 0]]) for (const again of [false, true]) {
    const at = `vade ${start} ${order} ${again}`;
    const w = real();
    set(w, start);
    w.act(2, ...date('2030-01-01'));
    const card = bare(w);
    w.act(0, 'gov:loan', { id: 'TUR', action: 'take', loan: { ...USD2, due: '2030-02-10' } });
    const taken = bare(w);
    w.act(1, ...date('2030-04-01'));
    assert.equal(key(w), undefined, at);
    for (const i of order) { if (again) w.restart(); assert.equal((w.go(i, 'undo').skippedCount || 0) > 0, order[0] === 0 && i === 0, at); }
    assert.deepEqual(bare(w), order[0] === 0 ? taken : card, at);
  }
});

// Defteri siniri dolduran ulke: satir (300 satir), bayt (kart 32 KB, 200 kadar satir), metin (kartin cogu olay gunlugu, birkac satir). Gecmisten once
const LIMITS = ['satir', 'bayt', 'metin'];
function crowd(w, how, loan) {
  const was = w.s.govs.TUR;
  const events = how === 'metin' ? Array.from({ length: 60 }, (_, i) => ({ date: '2026-01-01', text: `Olay ${i}: ${'Komitede konusulan gelismenin ozeti burada durur. '.repeat(6)}` })) : was.events;
  let card = normalizeGov({ ...was, events }, 'TUR');
  const rows = [...(card.ledger || [])];
  const next = (n) => normalizeGov({ ...card, ledger: [...(loan ? rows : []), ...Array.from({ length: n }, (_, i) => ({ date: loan ? '2026-05-10' : '2025-12-01', amount: 1 + i, note: how === 'satir' ? 'e' : `eski hareket ${'x'.repeat(how === 'metin' ? 20 : 70)}` }))] }, 'TUR');
  let n = how === 'satir' ? 300 - (loan ? rows.length : 0) : 1;
  if (how !== 'satir') while (govBytes(next(n + 1)) < GOV_BYTES_MAX - 90) n++;
  card = next(n);
  assert.ok(card.ledger.length === (loan ? rows.length : 0) + n && n > 3 && (how === 'satir' || n < 280), `${how} ${n}`);
  w.s.govs = { ...w.s.govs, TUR: card };
}
const hasRow = (w, k) => (w.s.govs.TUR.ledger || []).some((x) => x.loan && x.loan.k === k);
const worth = (w) => ['TUR', 'SYR'].map((id) => { const g = w.s.govs[id]; return [Math.round((g.econ.budget || 0) - debt(w, id)), (g.loans || []).map((l) => l.amount)]; });

test('defteri dolu ulkede (300 satir ya da 32 KB) borc alma, odeme ve kayit silme: hicbir sirada borc iki kez odenmez', () => {
  for (const how of LIMITS) for (const start of [null, 1e12]) for (const take of TAKES) for (const [n, end] of ENDS.entries()) for (const order of [[0, 1], [1, 0]]) for (const again of [false, true]) {
    const at = `${how} ${start} ${take[0]} ${take[1].action || ''} ${take[1].loan?.lender || ''} ${n} ${order} ${again}`;
    const w = real();
    set(w, start);
    crowd(w, how);
    const none = worth(w);
    w.act(0, ...take);
    const taken = worth(w);
    w.act(1, ...end(w));
    const ended = worth(w);
    for (const i of order) {
      if (again) w.restart();
      const skip = (w.go(i, 'undo').skippedCount || 0) > 0;
      const free = n === 2 && take[1].action !== 'record';
      assert.equal(skip, order[0] === 0 && (free ? i === 1 : i === 0), at);
      assert.deepEqual(worth(w), order[0] === 1 ? (i ? taken : none) : free ? none : i ? taken : ended, at);
    }
  }
});

test('kart dolunca eski borcun satiri baska adimda kendiliginden duser: o adim borc odense de geri ve ileri alinir', () => {
  const ADD = [date('2026-07-01'), get, ['gov:ledger', { id: 'TUR', amount: 5e9, note: 'uzun bir not '.repeat(9) }]];
  for (const how of LIMITS) for (const add of ADD) for (const end of [null, ...ENDS]) for (const again of [false, true]) {
    const at = `${how} ${add[0]} ${end ? ENDS.indexOf(end) : '-'} ${again}`;
    const w = real();
    set(w, 1e13);
    applyOp(w.s, w.s.profiles[0], { kind: TAKES[0][0], ...J(TAKES[0][1]) }, {});
    const k = key(w);
    crowd(w, how, true);
    assert.ok(hasRow(w, k), at);
    const [before, day] = [worth(w), w.s.settings.gameDate];
    w.act(0, ...add);
    assert.ok(!hasRow(w, k), at);
    const one = worth(w);
    if (end) w.act(1, ...end(w));
    const both = worth(w);
    const go = (i, d) => { if (again) w.restart(); assert.equal(w.go(i, d).skippedCount || 0, 0, `${at} ${i} ${d}`); };
    go(0, 'undo');
    assert.equal(w.s.settings.gameDate, day, at);
    assert.ok(Math.abs(worth(w)[0][0] - (before[0][0] + both[0][0] - one[0][0])) < 2, at);
    assert.deepEqual(worth(w)[0][1], both[0][1], at);
    go(0, 'redo');
    assert.ok(Math.abs(worth(w)[0][0] - both[0][0]) < 2, at);
    if (!end) continue;
    go(0, 'undo');
    go(1, 'undo');
    assert.ok(Math.abs(worth(w)[0][0] - before[0][0]) < 2, at);
    assert.deepEqual(worth(w)[0][1], before[0][1], at);
  }
});

test('borcun satiri oteki masanin hareketleriyle duser: duran borcun alinisi ve odenisi geri alinir, odenmis ya da silinmis borcun alinisi geri alinmaz', () => {
  for (const how of LIMITS) for (const take of TAKES.slice(0, 3)) for (const n of [-1, 0, 1, 2]) for (const again of [false, true]) {
    if (again && how === 'satir') continue; // 300 adim gecmis dosyasina sigmaz, borc adimi siradan duser
    const at = `${how} ${take[0]} ${take[1].loan?.lender || ''} ${n} ${again}`;
    const w = real({ maxSteps: 1000 });
    set(w, 1e13);
    crowd(w, how);
    const before = worth(w);
    w.act(0, ...take);
    const k = key(w);
    const one = worth(w);
    if (n >= 0) w.act(2, ...ENDS[n](w));
    for (let i = 0; hasRow(w, k); i++) { assert.ok(i < 400, at); w.act(1, 'gov:ledger', { id: 'TUR', amount: 0.01 + i / 100, note: 'hareket '.repeat(9) }); }
    const was = worth(w);
    if (again) w.restart();
    if (n < 0) {
      assert.equal(w.go(0, 'undo').skippedCount || 0, 0, at);
      assert.deepEqual(worth(w).map((x) => x[1]), before.map((x) => x[1]), at);
      assert.ok(Math.abs(was[0][0] - worth(w)[0][0] - one[0][0] + before[0][0]) < 2, at);
    } else {
      assert.ok(w.go(0, 'undo').skippedCount > 0, at);
      assert.deepEqual(worth(w), was, at);
      if (again) w.restart();
      assert.equal(w.go(2, 'undo').skippedCount || 0, 0, at);
      assert.deepEqual(worth(w)[0][1], one[0][1], at);
    }
  }
});

test('cok dolu kartta (birkac satirlik yer) alinisi geri alinan borcun silinen kaydi geri gelmez; es satirlar dusunce para elle yazilmis sayilmaz', () => {
  for (const take of TAKES.slice(0, 3)) for (const again of [false, true]) {
    const at = `${take[0]} ${take[1].loan?.lender || ''} ${again}`;
    const w = real();
    set(w, 1e13);
    const g = w.s.govs.TUR;
    const mk = (n) => normalizeGov({ ...g, events: Array.from({ length: n }, (_, i) => ({ date: '2026-01-01', text: 'O'.repeat(380 + i) })) }, 'TUR');
    let n = 1;
    while (govBytes(mk(n + 1)) < GOV_BYTES_MAX - 700) n++;
    w.s.govs = { ...w.s.govs, TUR: mk(n) };
    const before = worth(w);
    w.act(2, 'gov:ledger', { id: 'TUR', amount: 7, note: 'a' });
    w.act(0, ...take);
    w.act(2, 'gov:ledger', { id: 'TUR', amount: 8, note: 'b' });
    w.act(1, ...ENDS[2](w));
    const go = (i) => { if (again) w.restart(); return w.go(i, 'undo').skippedCount || 0; };
    assert.equal(go(0), 0, at);
    assert.equal(go(1) > 0, true, at);
    assert.deepEqual(worth(w)[0][1], before[0][1], at);
  }
  for (const again of [false, true]) {
    const w = real();
    set(w, 1e12);
    w.s.govs = { ...w.s.govs, TUR: normalizeGov({ ...w.s.govs.TUR, ledger: Array.from({ length: 300 }, () => ({ date: '2025-12-01', amount: 1, note: 'e' })) }, 'TUR') };
    w.act(0, ...get);
    const one = cash(w)[0];
    w.act(1, ...get);
    if (again) w.restart();
    assert.equal(w.go(0, 'undo').skippedCount || 0, 0);
    assert.ok(Math.abs(cash(w)[0] - one) < 1 && cash(w)[0] > 1e12);
    if (again) w.restart();
    assert.equal(w.go(1, 'undo').skippedCount || 0, 0);
    assert.equal(cash(w)[0], 1e12);
  }
});

test('katilim geri alinip yeni adimla yeniden yapilinca katilan ulkenin borc kalemine dokunan adim geri alinir: odeme, alacakli, tarih', () => {
  const ends = {
    ode: (w) => ['gov:loan', { id: 'TUR', action: 'repay', k: key(w), amount: 1e9 }],
    alacakli: (w) => ['gov:loan', { id: 'TUR', action: 'lender', k: key(w), lender: 'SYR' }],
    vade: () => ['session:update', { patch: { settings: { gameDate: '2026-07-01' } } }],
  };
  for (const [name, end] of Object.entries(ends)) for (const twice of [false, true]) for (const again of [false, true]) {
    const at = `${name} ${twice} ${again}`;
    const w = real();
    set(w, 1e12);
    w.act(2, 'gov:loan', { id: 'SYR', action: 'take', loan: { ...USD2, ...(name === 'vade' ? { due: '2026-06-01' } : {}) } });
    w.act(0, 'gov:join', { from: 'SYR', into: 'TUR' });
    if (twice) {
      assert.equal(w.go(0, 'undo').skippedCount || 0, 0, at);
      w.act(0, 'gov:join', { from: 'SYR', into: 'TUR' });
    }
    const was = J(w.s.govs.TUR);
    assert.ok(key(w), at);
    w.act(1, ...end(w));
    w.act(0, 'gov:ledger', { id: 'TUR', amount: 5e9, note: 'n' });
    if (again) w.restart();
    assert.equal(w.go(1, 'undo').skippedCount || 0, 0, at);
    const now = w.s.govs.TUR;
    assert.deepEqual(now.loans, was.loans, at);
    assert.ok(Math.abs(now.econ.budget - was.econ.budget - 5e9) < 1, `${at}: ${now.econ.budget - was.econ.budget}`);
    if (again) w.restart();
    assert.equal(w.go(0, 'undo').skippedCount || 0, 0, at);
    assert.equal(w.go(0, 'undo').skippedCount || 0, 0, at);
    assert.ok(!(w.s.govs.TUR.loans || []).some((l) => l.amount === 2e9), at);
  }
});

// v50 kol D yedinci tur: katilan ulkenin karti katilim adiminda yoktur (degismez). Katilim geri alinip oteki masa iki ulkeden birine para
// yazdiktan sonra ileri alinirsa birlesik kart ya o parayi da tasir ya da adim atlanir; para dogmaz, yok olmaz, ulke kendine borclu kalmaz
test('katilim geri alinir, oteki masa katilan ya da kalan ulkeye para yazar, katilim ileri alinir: sonuc ya sirayla yapilmis hal ya da katilimsiz hal', () => {
  const XS = {
    'SYR defter -': ['gov:ledger', { id: 'SYR', amount: -5e9, note: 'n' }],
    'SYR defter +': ['gov:ledger', { id: 'SYR', amount: 5e9, note: 'n' }],
    'SYR>TUR hibe': ['gov:pay', { from: 'SYR', to: 'TUR', amount: 3e9, cur: 'USD', mode: 'grant' }],
    'SYR>TUR borc': ['gov:pay', { from: 'SYR', to: 'TUR', amount: 3e9, cur: 'USD', mode: 'loan', rate: 5 }],
    'TUR>SYR borc': ['gov:pay', { from: 'TUR', to: 'SYR', amount: 3e8, cur: 'USD', mode: 'loan', rate: 5 }],
    'SYR borc al': ['gov:loan', { id: 'SYR', action: 'take', loan: { cur: 'USD', amount: 3e9, rate: 4 } }],
    'TUR kayit SYR': ['gov:loan', { id: 'TUR', action: 'record', loan: { ...USD2, lender: 'SYR' } }],
    'TUR defter +': ['gov:ledger', { id: 'TUR', amount: 5e9, note: 'n' }],
    'LBN kayit SYR': ['gov:loan', { id: 'LBN', action: 'record', loan: { ...USD2, lender: 'SYR' } }], // ucuncu ulke: katilim alacakliyi TUR yapardi
  };
  const MERGE = new Set(['TUR defter +']); // yalniz kalan ulke degisti: birlesik karta eklenir
  const sum = (w) => {
    const ids = ['TUR', 'SYR', 'LBN'].filter((id) => w.s.govs[id] && !w.s.countries[id]?.hidden);
    return { ids: ids.join(), cash: ids.map((id) => w.s.govs[id].econ.budget || 0), debt: ids.map((id) => debt(w, id)),
      self: ids.flatMap((id) => (w.s.govs[id].loans || []).filter((l) => l.lender === id || (l.lender && w.s.countries[l.lender]?.hidden)).map((l) => l.k)) };
  };
  const same = (a, b, at) => {
    assert.equal(a.ids, b.ids, at);
    for (const k of ['cash', 'debt']) a[k].forEach((v, i) => assert.ok(Math.abs(v - b[k][i]) <= 1 + Math.abs(b[k][i]) * 1e-9, `${at} ${k} ${v} / ${b[k][i]}`));
    assert.deepEqual(a.self, [], `${at}: kendine ya da haritada olmayan ulkeye borc`);
  };
  const join = ['country:batch', { steps: [{ kind: 'country:update', code: 'SYR', patch: { hidden: true } }, { kind: 'gov:join', from: 'SYR', into: 'TUR' }] }];
  for (const [name, x] of Object.entries(XS)) for (const syr of [TL * 1e6, null]) for (const start of [null, 1e12]) for (const again of [false, true]) {
    const at = `${name} SYR=${syr} TUR=${start} ${again}`;
    const mk = () => {
      const w = real();
      set(w, start);
      applyOp(w.s, w.s.profiles[0], { kind: 'gov:update', id: 'SYR', set: { 'econ.budget': syr } }, {});
      applyOp(w.s, w.s.profiles[0], { kind: 'gov:setup', list: [{ id: 'LBN', kind: 'real', fill: true }] }, {});
      return w;
    };
    const seq = mk();
    seq.act(1, ...x);
    const alone = sum(seq);
    seq.act(0, ...join);
    const want = sum(seq);
    const w = mk();
    w.act(0, ...join);
    assert.equal(w.go(0, 'undo').skippedCount || 0, 0, at);
    w.act(1, ...x);
    if (again) w.restart();
    const out = w.go(0, 'redo');
    if (MERGE.has(name)) assert.equal(out.skippedCount || 0, 0, at);
    same(sum(w), out.skippedCount ? alone : want, at);
  }
});
