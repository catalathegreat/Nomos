// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v47: toprak, para, birlesme, toplu silme ve tarih rastgele
// sirayla bir arada (docs/denetim/v47-2026-12-19/capraz-r1.md). Her adimda toplamlar, kartin bicimi, yeniden acilis, delegenin yamasi ve geri
// al; sonunda hepsi geri ve yeniden ileri. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { scene, borderOf, box, cross, minus, union, copy, PUB } from '../yardimcilar/v46-toprak-ortak.js';
import { applyOp, makeProfile, upgradeSession } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { filterStateFor } from '../../shared/visibility.js';
import { offMap } from '../../shared/gov.js';
import { conv } from '../../shared/fx.js';

const turf = createRequire(import.meta.url)('@turf/turf');
const CODES = ['TUR', 'SYR', 'IRQ', 'GRC'];
const area = (g) => (g ? turf.area(turf.feature(g)) : 0);
const side = (id, geometry) => (id.startsWith('i_') ? { kind: 'item:update', id, patch: { geometry } } : { kind: 'country:update', code: id, patch: { geometry, visibility: PUB } });
const ser = (s) => JSON.stringify([s.govs, s.items, s.countries, s.settings, s.factions], (k, v) => (k === 'updatedAt' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
function rng(seed) {
  let a = (seed * 2654435761) >>> 0;
  const r = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  r.pick = (l) => l[Math.floor(r() * l.length)];
  r.in = (lo, hi) => lo + r() * (hi - lo);
  return r;
}

function run(seed, steps) {
  const r = rng(seed);
  const c = scene({ countries: CODES, fill: r.pick([true, ['baseIncome', 'baseExpense']]) });
  const { s } = c;
  const two = makeProfile({ username: 'masa2', displayName: 'İkinci Masa', role: 'admin', passHash: c.admin.passHash });
  s.profiles.push(two);
  const h = createHistory();
  const order = [];
  let clock = 5e6;
  const tab = (p) => `sekme_${p.username}_00001`;
  const full = () => copy(filterStateFor(buildFullState(s), c.syr));
  const view = { rev: 0, palette: null, layers: null, commands: null, listOrder: null };
  let seen = full();
  const act = (by, kind, p = {}) => {
    const st = captureState(s);
    const before = captureHistory(s, st);
    const hist = kind.startsWith('history:');
    const n = h.info(s, by, tab(by)).undo;
    const res = applyOp(s, by, { kind, ...p }, hist ? { history: h.forTab(s, by, tab(by)) } : {});
    if (!res.readOnly) h.record(s, { profile: by, tab: tab(by), op: { kind, ...p }, res, before, now: (clock += 5000) });
    if (!hist && h.info(s, by, tab(by)).undo > n) order.push(by);
    const [patch] = computeViewerPatches(s, st, res, [[c.syr, view]]);
    const want = full();
    if (res.broad) { seen = want; return; }
    if (patch) {
      const { govs, session } = copy(patch);
      for (const g of (govs || {}).upsert || []) seen.govs[g.id] = g;
      for (const id of (govs || {}).remove || []) delete seen.govs[id];
      seen.session = { ...seen.session, ...session };
    }
    assert.deepEqual([seen.govs, seen.session.settings], [want.govs, want.session.settings], `${seed}: ${kind} delegenin yaması`);
  };
  const states = () => s.items.filter((i) => i.kind === 'state').map((i) => i.id);
  const own = () => r.pick([...CODES, ...states()].filter((id) => !offMap(s, id)));
  const piece = (id) => { const [x, y] = [r.in(34, 45), r.in(30, 39)]; return cross(c.border(id), box(x, y, x + r.in(1, 5), y + r.in(1, 4))); };
  const big = (from, p) => area(p) > 1e9 && area(minus(c.border(from), p)) > 1e9;
  let by = c.admin;
  let k = 0;
  const OPS = {
    bol() { const a = own(); const p = piece(a); if (!big(a, p)) return false; act(by, 'country:batch', { steps: [{ kind: 'item:create', item: { type: 'polygon', kind: 'state', layerId: c.layer, title: `D${k}`, geometry: p, visibility: PUB, id: `i_dev${seed}a${k}xxxxxx` } }, side(a, minus(c.border(a), p))] }); return true; },
    ver() { const [a, b] = [own(), own()]; const p = piece(a); if (a === b || !big(a, p)) return false; act(by, 'country:batch', { steps: [side(b, union(c.border(b), p)), side(a, minus(c.border(a), p))] }); return true; },
    birles() { const [a, b] = [own(), own()]; if (a === b) return false; act(by, 'country:batch', { steps: [side(b, union(c.border(b), c.border(a))), { kind: 'gov:join', from: a, into: b }, a.startsWith('i_') ? { kind: 'item:delete', id: a } : { kind: 'country:update', code: a, patch: { hidden: true, visibility: PUB } }] }); return true; },
    geri() {
      const a = r.pick(CODES.filter((id) => offMap(s, id))); if (!a) return false;
      const g = s.countries[a].geometry || borderOf(a);
      const parts = [...CODES, ...states()].filter((id) => !offMap(s, id) && area(cross(c.border(id), g)) > 1e8).map((id) => side(id, minus(c.border(id), g)));
      if (parts.some((x) => area(x.patch.geometry) < 1e8)) return false;
      act(by, 'country:batch', { steps: [...parts, { kind: 'country:update', code: a, patch: { hidden: false, visibility: PUB } }] }); return true;
    },
    sil() { // toprak haritada duran taban ulkelerine doner
      const ids = states(); if (!ids.length || CODES.some((id) => offMap(s, id))) return false;
      const back = CODES.map((code) => [code, ids.map((id) => cross(c.border(id), borderOf(code))).filter((p) => area(p) > 1e8)]).filter(([, l]) => l.length);
      act(by, 'country:batch', { steps: [...back.map(([code, l]) => side(code, l.reduce(union, c.border(code)))), { kind: 'items:delete', ids }] }); return true;
    },
    ode() { const [from, to] = [own(), own()]; if (from === to) return false; act(by, 'gov:pay', { from, to, amount: r.pick([1e7, 1e9, 4e10]), cur: 'USD', mode: r.pick(['grant', 'loan']), rate: 4, due: r.pick([undefined, '2026-06-01']) }); return true; },
    bag() { const [a, b] = [own(), own()]; if (a === b) return false; act(by, 'gov:tie', { a, b, type: r.pick(['sanction', 'trade']), on: true }); return true; },
    gun() { const d = new Date(`${s.settings.gameDate}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + r.pick([1, 20, 45])); act(by, 'session:update', { patch: { settings: { gameDate: d.toISOString().slice(0, 10) } } }); return true; },
  };
  // Haritadaki toplam: [nufus, GSYIH, net varlik ($; haritadaki ulkelerden alacak da varliktir)]
  const totals = () => {
    const ids = Object.keys(s.govs).filter((id) => !offMap(s, id));
    const out = [0, 0, 0];
    for (const id of ids) {
      const g = s.govs[id];
      const { econ } = c.view(id).card;
      const usd = (v, cur = g.currency) => conv(v || 0, cur, 'USD', s.settings.fx);
      out[0] += econ.population;
      out[1] += usd(econ.gdp);
      out[2] += usd(g.econ.budget) - usd(g.econ.debt) - usd(g.model.raised) - (g.loans || []).reduce((n, l) => n + (ids.includes(l.lender) ? 0 : usd(l.amount, l.cur)), 0);
    }
    return out;
  };
  const start = ser(s);
  for (; k < steps; k++) {
    const kind = r.pick(['bol', 'bol', 'ver', 'birles', 'geri', 'geri', 'sil', 'ode', 'ode', 'ode', 'bag', 'gun']);
    by = r() < 0.3 ? two : c.admin;
    const [was, sum] = [ser(s), totals()];
    if (!OPS[kind]()) continue;
    const [now, after] = [ser(s), totals()];
    if (now === was) continue; // ayni yaptirim ikinci kez: islem yok
    const at = `${seed}/${k} ${kind}`;
    assert.ok(after.every(Number.isFinite), at);
    if (kind !== 'gun') {
      assert.ok(Math.abs(after[0] - sum[0]) < 1e-5 * sum[0], `${at} nüfus ${sum[0]} ${after[0]}`);
      for (const i of kind === 'bag' ? [] : [1, 2]) assert.ok(Math.abs(after[i] - sum[i]) < 1e-3 * sum[1], `${at} ${i}: ${sum[i]} ${after[i]}`);
    }
    const reopened = copy(s);
    upgradeSession(reopened, (m) => assert.fail(`${at}: ${m}`));
    assert.equal(ser(reopened), now, `${at} yeniden açılış`);
    act(by, 'history:undo');
    assert.equal(ser(s), was, `${at} geri al`);
    act(by, 'history:redo');
    assert.equal(ser(s), now, `${at} yinele`);
  }
  const end = ser(s);
  for (const p of order.slice().reverse()) act(p, 'history:undo');
  assert.equal(ser(s), start, `${seed} hepsi geri`);
  for (const p of order) act(p, 'history:redo');
  assert.equal(ser(s), end, `${seed} hepsi yeniden`);
  return order.length;
}

test('rastgele zincir: toprak, birleşme, toplu silme, ödeme, yaptırım ve tarih bir arada; toplam yerinde, tam geri al başlangıç, yinele son hâl', () => {
  let n = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) n += run(seed, 22);
  assert.ok(n > 60, `${n} işlem`);
});
