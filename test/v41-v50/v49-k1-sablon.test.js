// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. Tarihli sablondan acilan komitede ilk
// tarih ilerletme o ayi da isler (docs/denetim/v49-2026-12-19/kol-k1.md 9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addM, scene } from '../yardimcilar/v41-ortak.js';
import { loadCountryNames } from '../../server/country-names.js';
import { applyOp, makeProfile } from '../../server/ops.js';
import { sessionFromTemplate, templateFromSession } from '../../server/template.js';

loadCountryNames();
const copy = (x) => JSON.parse(JSON.stringify(x));
const real = () => {
  const c = scene('2026-03-01');
  c.act('gov:setup', { list: [{ id: 'TUR', kind: 'real', fill: true }, { id: 'GRC', kind: 'real', fill: true }] });
  c.act('gov:update', { id: 'BWA', patch: { currency: 'Pula', baseIncome: 5000, baseExpense: 2000, econ: { budget: 10 } } }); // bagsiz kart
  return c;
};
const open = (c, withDates) => {
  const { doc } = templateFromSession(c.s, { withDates });
  const admin = makeProfile({ username: 'masa', displayName: 'Masa', role: 'admin', passHash: 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' });
  const s = sessionFromTemplate(copy(doc), { name: 'Yeni', nameEn: '', admin });
  return { doc, s, act: (kind, p) => applyOp(s, admin, { kind, ...p }) };
};
const go = (x, date) => x.act('session:update', { patch: { settings: { gameDate: date } } });
const money = (s) => Object.fromEntries(Object.entries(s.govs).map(([id, g]) => [id, [g.econ.budget, g.econ.debt, g.econ.gdp, g.settledThrough, (g.ledger || []).filter((r) => r.days).map((r) => [r.date, r.amount, r.days])]]));

test('tarihli sablondan acilan komitede ilk tarih ilerletme butun ulkelerin ayini isler: sablonun alindigi komiteyle ayni', () => {
  const c = real();
  const n = open(c, true);
  for (const g of Object.values(n.doc.govs)) assert.equal(g.settledThrough, undefined, 'dosya degismedi');
  const r = go(n, '2026-04-01');
  assert.deepEqual([r.data.settle.started, r.data.settle.settled.length], [[], 3]);
  go(c, '2026-04-01');
  assert.deepEqual(money(n.s), money(c.s));
  assert.ok(n.s.govs.BWA.econ.budget > 2500);
});

test('sablonun tarihi ilk once geriye alinirsa ulkeler oradan islenir; tarihsiz komitede ilk girilen tarihten baslar', () => {
  const back = open(real(), true);
  go(back, '2019-06-01');
  const first = back.s.govs.BWA.econ.budget;
  go(back, '2019-07-01');
  assert.ok(back.s.govs.BWA.econ.budget > first + 2500);
  assert.equal(back.s.govs.TUR.settledThrough, '2019-07-01');
  const z = open(real(), false);
  assert.equal(z.s.settings.gameDate, undefined);
  assert.ok(Object.values(z.s.govs).every((g) => !g.settledThrough));
  const was = z.s.govs.BWA.econ.budget;
  const r = go(z, '1999-01-01');
  assert.equal(r.data.settle.started.length, 3);
  assert.equal(z.s.govs.BWA.econ.budget, was);
  go(z, addM('1999-01-01', 1));
  assert.ok(z.s.govs.BWA.econ.budget > was);
});
