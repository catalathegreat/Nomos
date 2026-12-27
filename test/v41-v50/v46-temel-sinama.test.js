// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 bolum 0: ortak temelin bagimsiz sinamasinda bulunan hatalar
// (docs/denetim/v46-2026-12-18/temel-sinama.md). Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, army, country, legacy, unit } from '../yardimcilar/v41-ortak.js';
import { applyOp, makeProfile } from '../../server/ops.js';
import { captureState, computeViewerPatches } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { normalizeModel } from '../../shared/gov.js';
import { upOpen } from '../../shared/econ-link.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const cost = (c, id = 'TUR') => c.view(id).money.parts.army || 0;

test('geri al: eski kartta cozulen bag kart acildiktan sonra geri alininca acilistan once de yazilan gider doner, butcede sayilan kisim dogmaz', () => {
  const run = (undo) => {
    const c = country('middle');
    const f = army(c, 'TUR', 'Kol');
    unit(c, f, 300000);
    legacy(c);
    unit(c, f, 200000); // v41 kuraliyla da gider yazan kisim
    const other = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: HASH });
    c.s.profiles = [...c.s.profiles, other];
    const history = createHistory();
    let now = 1e6;
    const act = (kind, payload, me, tab) => {
      const before = captureHistory(c.s, captureState(c.s));
      const op = { kind, ...payload };
      const res = applyOp(c.s, me, op, kind.startsWith('history:') ? { history: history.forTab(c.s, me, tab) } : {});
      history.record(c.s, { profile: me, tab, op, res, before, now: (now += 5000) });
      return res;
    };
    const was = cost(c);
    if (undo) act('faction:update', { id: f, patch: { country: '-' } }, c.admin, 'sekme_masa1_0000001');
    act('session:update', { patch: { settings: { gameDate: addDays(c.s.settings.gameDate, 3) } } }, other, 'sekme_masa2_0000001');
    if (undo) {
      const step = (kind) => act(kind, {}, c.admin, 'sekme_masa1_0000001').data.history;
      assert.equal(step('history:undo').skippedCount, 0);
      const back = cost(c);
      step('history:redo');
      assert.ok(Math.abs(cost(c)) < was * 1e-4, `yinelenince gider yok: ${cost(c)}`);
      step('history:undo');
      assert.ok(Math.abs(cost(c) - back) < was * 1e-6, 'ikinci geri al ayni');
    }
    assert.ok(upOpen(c.s.govs.TUR.model));
    return cost(c);
  };
  const [plain, undone] = [run(false), run(true)];
  assert.ok(plain > 0);
  assert.ok(Math.abs(undone - plain) < plain * 1e-3, `${undone} / ${plain}`);
});

test('yalniz odeyen degisince o ulkenin delegesine kart yamasi gider, oge yamasi gitmez', () => {
  const c = country('middle');
  country('middle', { c, id: 'SYR' });
  const f = army(c, 'TUR', 'Kol');
  const id = unit(c, f, 300000);
  const mine = makeProfile({ username: 'syr', displayName: 'syr', role: 'delegate', passHash: HASH });
  const rival = makeProfile({ username: 'lbn', displayName: 'lbn', role: 'delegate', passHash: HASH });
  c.s.profiles.push(mine, rival);
  c.act('gov:update', { id: 'SYR', patch: { delegation: { profiles: [mine.id], groups: [] } } });
  const st = captureState(c.s);
  const res = c.act('item:update', { id, patch: { payer: 'SYR' } });
  const [a, b] = computeViewerPatches(c.s, st, res, [mine, rival].map((p) => [p, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]));
  assert.deepEqual(a.govs.upsert.map((g) => g.id), ['SYR']);
  assert.equal(!!a.items, false);
  assert.equal(!!(b && (b.items || b.govs)), false);
});

test('tarafi olmayan birligin giderini ikonda secilen ulke oder; secim yoksa kimse', () => {
  const c = country('middle');
  const f = army(c, 'TUR', 'Kol');
  const full = (() => { const id = unit(c, f, 100000); const n = cost(c); c.act('item:delete', { id }); return n; })();
  const id = unit(c, undefined, 100000);
  assert.deepEqual([full > 0, cost(c)], [true, 0]);
  c.act('item:update', { id, patch: { payer: 'TUR' } });
  assert.equal(cost(c), full);
});

test('ekonominin alistigi faiz sifir olabilir: alan dusmez (dusse sifir faizin buyume payi yeniden dogardi)', () => {
  const m = normalizeModel({ v: 1, anc: { i: 10 }, price: 1, rateRef: 0, demand: 0, flee: 0, unpaid: 0 });
  assert.deepEqual([m.rateRef, 'demand' in m, 'flee' in m, 'unpaid' in m], [0, false, false, false]);
});
