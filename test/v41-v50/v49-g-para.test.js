// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. v49 kol G, X-1 ve X-2: iki (ve uc) masa
// ayni tutarda para islemi yapinca geri alma parayi da satiri da birlikte dondurur. Olcut: kasa, ic borc ve defter her an yalniz duran
// (geri alinmamis) islemlerin toplamidir; sira, yineleme ve kaydet-yukle bunu bozmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { J, base } from '../yardimcilar/v49-k2-ortak.js';
import { unit } from '../yardimcilar/v41-s-ortak.js';
import { applyOp, makeProfile, upgradeSession } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { mergeCard } from '../../server/undo-gov.js';

const B = base();
const IDS = ['TUR', 'SYR'];
const three = { ...makeProfile({ username: 'masa3', displayName: 'Masa 3', role: 'admin', passHash: 'x' }) };

// broke: kasa 0, 'yok': kasa hic girilmemis (SPEC-v50). Uc masa; her biri kendi sirasinda. Iki esit birlik (takviye bedeli esit cikar)
function desks({ broke = false } = {}) {
  const w = { s: upgradeSession(J(B.s), () => {}), hist: createHistory(), now: 1e6, file: '' };
  w.s.profiles = [...w.s.profiles, { ...three, passHash: w.s.profiles[0].passHash }];
  const people = [B.ids.admin, B.ids.two, three.id];
  const act = (p, op, ctx) => applyOp(w.s, p, op, ctx);
  w.units = ['x', 'y', 'z'].map((n) => unit({ s: w.s, act: (kind, p = {}) => act(w.s.profiles[0], { kind, ...p }, {}), layer: w.s.layers[0].id }, B.ids.a, 4000, [35, 39.5], { title: n }));
  if (broke) act(w.s.profiles[0], { kind: 'gov:update', id: 'TUR', set: { 'econ.budget': broke === 'yok' ? null : 0 } }, {});
  const at = (i) => [w.s.profiles.find((p) => p.id === people[i]), `sekmeAnahtari_v49g_${i}`];
  w.act = (i, kind, p = {}) => {
    const [me, tab] = at(i);
    const before = captureHistory(w.s, captureState(w.s));
    const op = { kind, ...J(p) };
    const res = act(me, op, {});
    w.hist.record(w.s, { profile: me, tab, op, res, before, now: (w.now += 5000) });
    return res;
  };
  const go = (i, kind) => act(at(i)[0], { kind }, { history: w.hist.forTab(w.s, ...at(i)) }).data.history;
  w.undo = (i) => go(i, 'history:undo');
  w.redo = (i) => go(i, 'history:redo');
  w.restart = () => {
    const out = w.hist.dump(w.s);
    if (out) w.file = out.text;
    w.s = upgradeSession(J(w.s), () => {});
    w.hist = createHistory({ load: () => (w.file ? JSON.parse(w.file) : null) });
  };
  return w;
}
const cardOf = (w, id) => {
  const c = w.s.govs[id];
  return { cash: c.econ.budget ?? 0, debt: (c.econ.debt || 0), raised: (c.model && c.model.raised) || 0, rows: (c.ledger || []).map((x) => JSON.stringify(x)).sort(), loans: (c.loans || []).map((x) => JSON.stringify(x)).sort() };
};
const money = (w) => Object.fromEntries(IDS.map((id) => [id, cardOf(w, id)]));
const close = (a, b, msg) => {
  for (const id of IDS) {
    for (const k of ['cash', 'debt', 'raised']) assert.ok(Math.abs(a[id][k] - b[id][k]) < 1 + Math.abs(b[id][k]) * 1e-11, `${msg}: ${id} ${k} ${a[id][k]} beklenen ${b[id][k]}`);
    assert.deepEqual([a[id].rows, a[id].loans], [b[id].rows, b[id].loans], `${msg}: ${id} satirlari`);
  }
};

// Defter en cok 300 satir tutar: dolu defterde her yeni satir bastakini dusurur, geri alma onu yerine koyar. Kasa, satirlar ve sira baslangictaki olmali
const fill = (w, n, date) => { w.s = { ...w.s, govs: { ...w.s.govs, TUR: { ...w.s.govs.TUR, ledger: Array.from({ length: n }, (_, i) => ({ date: date(i), amount: (i % 2 ? -1 : 1) * (1000 + i), note: `dolgu ${i}` })) } } }; };
const DATES = { 'ayni gun': () => '2026-05-10', 'ayri gunler': (i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10) };

const grant = (from, to, mode = 'grant') => ['gov:pay', { from, to, amount: 1e8, cur: 'USD', mode, ...(mode === 'loan' ? { rate: 3 } : {}) }];
const KINDS = {
  'kasa, ayni not': () => ['gov:ledger', { id: 'TUR', amount: 5e8, note: 'bagis' }],
  'kasa, ayri not': (w, i) => ['gov:ledger', { id: 'TUR', amount: 5e8, note: `masa ${i}` }],
  'kasadan cikis': (w, i) => ['gov:ledger', { id: 'TUR', amount: -5e8, note: `masa ${i}` }],
  'kasa, biri giris biri cikis': (w, i) => ['gov:ledger', { id: 'TUR', amount: i % 2 ? -5e8 : 5e8, note: 'n' }],
  hibe: () => grant('TUR', 'SYR'),
  'ulkeler arasi borc': () => grant('TUR', 'SYR', 'loan'),
  'gidis ve donus hibesi': (w, i) => (i % 2 ? grant('SYR', 'TUR') : grant('TUR', 'SYR')),
  'disaridan borc': () => ['gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 1e8, rate: 4, from: 'Banka' } }],
  takviye: (w, i) => ['unit:reinforce', { ids: [w.units[i]], size: 'p25' }],
};
const ORDERS = [[0, 1], [1, 0], [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

for (const broke of [false, true, 'yok']) test(`${broke ? `kasasi ${broke === true ? 'bos' : 'girilmemis'} ulkede ` : ''}esit tutarli islemler hangi sirayla geri alinirsa alinsin kasa, borc ve defter baslangictadir; yineleme hepsini getirir`, () => {
  for (const [name, f] of Object.entries(KINDS)) for (const order of ORDERS) for (const again of [false, true]) {
    const w = desks({ broke });
    const start = money(w);
    const count = w.s.items.map((x) => (x.forces ? x.forces[0].count : 0));
    const n = order.length;
    for (let i = 0; i < n; i++) w.act(i, ...f(w, i));
    const full = money(w);
    const label = `${broke ? 'bos kasa ' : ''}${name} ${order.join('')}${again ? ' yeniden acildi' : ''}`;
    for (const i of order) {
      if (again) w.restart();
      const u = w.undo(i);
      assert.deepEqual([u.skippedCount || 0, u.applied > 0], [0, true], `${label}: ${i} geri alinir`);
    }
    close(money(w), start, label);
    if (broke === 'yok') assert.equal(w.s.govs.TUR.econ.budget, undefined, `${label}: kasa yine girilmemis`);
    assert.deepEqual(w.s.items.map((x) => (x.forces ? x.forces[0].count : 0)), count, label);
    for (const i of order) {
      if (again) w.restart();
      assert.equal(w.redo(i).skippedCount || 0, 0, `${label}: ${i} yinelenir`);
    }
    close(money(w), full, `${label} yineleme`);
    if (again) w.restart();
    for (const i of [...order].reverse()) w.undo(i);
    close(money(w), start, `${label} yeniden geri`);
    if (broke === 'yok') assert.equal(w.s.govs.TUR.econ.budget, undefined, `${label}: kasa yine girilmemis`);
  }
});

const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const minus = (b, a) => Object.fromEntries(IDS.map((id) => [id, { cash: b[id].cash - a[id].cash, debt: b[id].debt - a[id].debt, raised: b[id].raised - a[id].raised }]));

for (const full of [0, 297]) test(`rastgele diziler${full ? ', dolmak uzere olan defterde' : ''}: uc masa, para islemi, geri al, yinele, kaydet-yukle: kasa, borc ve defter duran islemlerin toplamidir`, () => {
  const FROM = Number(process.env.NOMOS_SEED) || 1;
  const SEEDS = Number(process.env.NOMOS_SEEDS) || (full ? 20 : 60);
  const look = (w) => { const m = money(w); for (const id of IDS) m[id].rows = m[id].rows.filter((x) => !x.includes('dolgu')); return m; }; // dolgu satirlari duser ve doner
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    const r = rng(seed);
    const one = (l) => l[Math.floor(r() * l.length)];
    const w = desks({ broke: [true, false, 'yok'][seed % 3] });
    if (full) fill(w, full, DATES[seed % 2 ? 'ayni gun' : 'ayri gunler']);
    const start = look(w);
    const live = new Set();
    const stacks = [0, 1, 2].map(() => ({ U: [], R: [] }));
    const names = Object.keys(KINDS);
    const log = [];
    for (let k = 0; k < 40; k++) {
      const i = Math.floor(r() * 3);
      const x = r();
      if (x < 0.1) { w.restart(); log.push('yukle'); continue; }
      const before = look(w);
      if (x < 0.45) {
        const name = one(names);
        const step = { name, i };
        w.act(i, ...KINDS[name](w, i));
        const after = look(w);
        step.d = minus(after, before);
        step.rows = Object.fromEntries(IDS.map((id) => [id, after[id].rows.filter((y) => { const at = before[id].rows.indexOf(y); if (at >= 0) before[id].rows.splice(at, 1); return at < 0; })]));
        step.loans = Object.fromEntries(IDS.map((id) => [id, after[id].loans.filter((y) => !before[id].loans.includes(y))]));
        live.add(step);
        stacks[i].U.push(step);
        stacks[i].R = [];
        log.push(`${i}:${name}`);
      } else {
        const back = x < 0.8;
        const [a, b] = back ? [stacks[i].U, stacks[i].R] : [stacks[i].R, stacks[i].U];
        if (!a.length) continue;
        const step = a[a.length - 1];
        const h = back ? w.undo(i) : w.redo(i);
        log.push(`${i}:${back ? 'geri' : 'yinele'} ${step.name}${h.skippedCount ? ' ATLANDI' : ''}`);
        a.pop();
        if (h.skippedCount) { // takviye: ayni birlige oteki masanin takviyesi binmis olamaz, odeme hep doner
          assert.fail(`tohum ${seed}: ${log.join(' | ')} :: ${JSON.stringify(h.skipped)}`);
        }
        b.push(step);
        if (back) live.delete(step); else live.add(step);
      }
      const want = J(start);
      for (const id of IDS) for (const st of live) {
        for (const key of ['cash', 'debt', 'raised']) want[id][key] += st.d[id][key];
        want[id].rows.push(...st.rows[id]);
        want[id].loans.push(...st.loans[id]);
      }
      for (const id of IDS) { want[id].rows.sort(); want[id].loans.sort(); }
      close(look(w), want, `tohum ${seed}: ${log.join(' | ')}`);
    }
  }
});

const card = (budget, rows, more = {}) => ({ id: 'TUR', econ: { budget }, ...(rows.length ? { ledger: rows } : {}), ...more });
const row = (amount, note) => ({ date: '2026-01-01', amount, note });

test('kasayi arada elle eski tutarina yazan masanin sayisi kalir: geri alma yalniz satiri kaldirir', () => {
  for (const again of [false, true]) {
    const w = desks();
    const was = money(w).TUR;
    w.act(0, 'gov:ledger', { id: 'TUR', amount: 5e8, note: 'yanlis' });
    w.act(1, 'gov:update', { id: 'TUR', set: { 'econ.budget': was.cash } });
    if (again) w.restart();
    assert.equal(w.undo(0).skippedCount || 0, 0);
    assert.deepEqual([money(w).TUR.cash, money(w).TUR.rows], [was.cash, was.rows], `yeniden acildi: ${again}`);
  }
});

test('tarih ilerlerken kazanilan para arada harcandiysa tarih geri alininca harcama kasada durur', () => {
  for (const again of [false, true]) {
    const w = desks();
    const was = money(w).TUR;
    w.act(0, 'session:update', { patch: { settings: { gameDate: '2026-05-25' } } });
    const net = money(w).TUR.cash - was.cash;
    assert.ok(net);
    w.act(1, 'gov:ledger', { id: 'TUR', amount: -net, note: 'harcama' });
    assert.equal(money(w).TUR.cash, was.cash);
    if (again) w.restart();
    assert.equal(w.undo(0).skippedCount || 0, 0);
    assert.ok(Math.abs(money(w).TUR.cash - (was.cash - net)) < 1, `yeniden acildi: ${again}`);
    w.undo(1);
    assert.ok(Math.abs(money(w).TUR.cash - was.cash) < 1);
    assert.deepEqual(money(w).TUR.rows, was.rows);
  }
});

test('onceki surumun yazdigi gecmis dosyasinda (elle yazilan toplam yok) esit islem yine parayla birlikte geri alinir', () => {
  const w = desks();
  const start = money(w);
  for (const i of [0, 1]) w.act(i, 'gov:ledger', { id: 'TUR', amount: 5e8, note: `masa ${i}` });
  w.restart();
  const plain = (x) => { if (Array.isArray(x)) x.forEach(plain); else if (x && typeof x === 'object') { delete x.hand; Object.values(x).forEach(plain); } };
  const doc = JSON.parse(w.file);
  assert.match(w.file, /"hand"/);
  plain(doc);
  w.file = JSON.stringify(doc);
  w.hist = createHistory({ load: () => JSON.parse(w.file) });
  for (const i of [0, 1]) w.undo(i);
  close(money(w), start, 'eski dosya');
});

test('defteri silinip yeniden kurulan ulkede kasa ikinci kez odenmez', () => {
  const [a, b] = [row(-500, 'odeme'), row(5, 'yeni')];
  assert.equal(mergeCard(card(1000, []), card(500, [a]), card(1000, [])).econ.budget, 1000);
  assert.equal(mergeCard(card(1000, [b]), card(500, [a]), card(1000, [])).econ.budget, 1000);
});

test('defteri dolup bastaki satirlari dusmus ulkede de arada harcanan para geri alinirken duser', () => {
  const old = Array.from({ length: 299 }, (_, i) => row(1, `eski ${i}`));
  const [a, b] = [row(50, 'gelen'), row(-50, 'harcanan')];
  const from = card(150, [...old, a]);
  const now = card(100, [...old.slice(1), a, b]);
  const out = mergeCard(now, from, card(100, old));
  assert.deepEqual([out.econ.budget, out.ledger.length], [50, 299]);
});

for (const [when, date] of Object.entries(DATES)) test(`defteri 300 satira dolan ulkede de esit islemler hangi sirayla geri alinirsa alinsin kasa ve satirlar yerine doner (${when})`, () => {
  for (const n of [298, 299, 300]) for (const [name, f] of Object.entries(KINDS)) for (const order of ORDERS) for (const again of [false, true]) {
    const short = name.startsWith('kasa, ') || (n === 300 && order.join('') === '201');
    if (!short || (again && (n !== 300 || order.length !== 3))) continue;
    const w = desks();
    fill(w, n, date);
    const start = money(w);
    const rows = J(w.s.govs.TUR.ledger);
    const label = `${n} satir ${name} ${order.join('')}${again ? ' yeniden acildi' : ''}`;
    for (let i = 0; i < order.length; i++) w.act(i, ...f(w, i));
    const full = [money(w), J(w.s.govs.TUR.ledger)];
    const both = () => { for (const i of order) { if (again) w.restart(); assert.equal(w.undo(i).skippedCount || 0, 0, label); } close(money(w), start, label); assert.deepEqual(w.s.govs.TUR.ledger, rows, `${label}: sira`); };
    both();
    for (let i = 0; i < order.length; i++) { if (again) w.restart(); assert.equal(w.redo(i).skippedCount || 0, 0, label); }
    close(money(w), full[0], `${label} yineleme`);
    both();
  }
});

test('dolu defterde kasayi elle eski tutarina yazan masanin sayisi kalir', () => {
  for (const again of [false, true]) {
    const w = desks();
    fill(w, 300, DATES['ayni gun']);
    const was = money(w).TUR;
    w.act(0, 'gov:ledger', { id: 'TUR', amount: 5e8, note: 'yanlis' });
    w.act(2, 'gov:ledger', { id: 'TUR', amount: 7e8, note: 'oteki' });
    w.undo(0);
    w.act(0, 'gov:ledger', { id: 'TUR', amount: 5e8, note: 'yanlis 2' });
    w.act(1, 'gov:update', { id: 'TUR', set: { 'econ.budget': was.cash + 7e8 } });
    w.act(1, 'gov:ledger', { id: 'TUR', amount: 3e8, note: 'giris' }); // egilim kaydini dusurur, kasayi elle yazilan tutara dondurur
    w.act(1, 'gov:ledger', { id: 'TUR', amount: -3e8, note: 'cikis' });
    if (again) w.restart();
    assert.equal(w.undo(0).skippedCount || 0, 0);
    assert.deepEqual([money(w).TUR.cash, w.s.govs.TUR.ledger.some((x) => x.note === 'yanlis 2')], [was.cash + 7e8, false], `yeniden acildi: ${again}`);
  }
});

test('kasaya elle yazilip geri alinan tutar sayilmaz: oteki masanin islemi parasiyla doner', () => {
  for (const again of [false, true]) {
    const w = desks();
    const was = money(w).TUR;
    w.act(0, 'gov:ledger', { id: 'TUR', amount: 5e8, note: 'a' });
    w.act(1, 'gov:update', { id: 'TUR', set: { 'econ.budget': 5 } });
    if (again) w.restart();
    w.undo(1);
    w.act(2, 'gov:ledger', { id: 'TUR', amount: -5e8, note: 'c' });
    assert.equal(money(w).TUR.cash, was.cash);
    if (again) w.restart();
    w.undo(0);
    assert.ok(Math.abs(money(w).TUR.cash - was.cash + 5e8) < 1, `yeniden acildi: ${again}`);
  }
});

test('yineleme: adimin dusurdugu eski satiri bu arada baska bir islem dusurduyse para yine islenir', () => {
  const w = desks();
  fill(w, 300, DATES['ayni gun']);
  const was = money(w).TUR.cash;
  w.act(0, 'gov:ledger', { id: 'TUR', amount: 5e8, note: 'a' });
  w.undo(0);
  w.act(1, 'gov:ledger', { id: 'TUR', amount: 5e8, note: 'b' });
  assert.equal(w.redo(0).skippedCount || 0, 0);
  assert.ok(Math.abs(money(w).TUR.cash - was - 1e9) < 1);
});

test('para disindaki paylar da: esit iki savasin sarsintisi, ordu tabani ve ay borcu, ikisi de geri alininca sifirlanir', () => {
  const at = '2026-01-01';
  const make = (n) => ({ id: 'TUR', econ: { budget: 0, population: 1000 - 10 * n, debt: 0 }, model: { price: 1, ...(n ? { raised: 40 * n } : {}), anc: { army: 5, ...(n ? { mil: -3 * n } : {}) } }, ...(n ? { shocks: { war: { v: 2 * n, at } } } : {}) });
  // ikinci adim (once: 1 pay, sonra: 2 pay), birincisi geri alinmis kartta geri alinir
  const out = mergeCard(make(1), make(2), make(1));
  assert.deepEqual([out.econ.population, out.model.raised, out.model.anc.mil, out.shocks], [1000, undefined, undefined, undefined]);
  assert.deepEqual(mergeCard(out, make(1), make(2)).econ.population, 990);
  // masa nufusu bu arada elle yazdiysa onun sayisi kalir
  assert.equal(mergeCard({ ...make(1), prev: { 'econ.population': 5 } }, make(2), make(1)).econ.population, 990);
});
