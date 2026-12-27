// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46: dort kolun birlikte sinanmasi (docs/denetim/v46-2026-12-18/
// capraz-r2.md): isgal geliri, basindan beri alinan borc, oyunda kurulan tesis ve toprak devri. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, provinceGeom, borderOf, box, cross, minus, union, copy, PUB } from '../yardimcilar/v46-toprak-ortak.js';
import { landValue } from '../../server/land.js';
import { conv } from '../../shared/fx.js';

const HATAY = 'TUR-2289';
const near = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg} ${a} / ${b}`);
const date = (c, gameDate) => c.act('session:update', { patch: { settings: { gameDate } } });
const side = (code, geometry) => ({ kind: 'country:update', code, patch: { geometry, visibility: PUB } });
const usd = (c, id) => conv(c.gdp(id), c.s.govs[id].currency, 'USD', c.s.settings.fx);
const raised = (c, id) => c.s.govs[id].model.raised || 0;

// Suriye'nin ic borcu bilinmiyor: acigi "basindan beri alinan borc"ta birikir
function owing() {
  const c = scene({ countries: ['SYR', 'IRQ'] });
  c.act('gov:update', { id: 'SYR', set: { baseIncome: 1e10, baseExpense: 5e10 } });
  date(c, '2027-01-01');
  assert.equal(c.s.govs.SYR.econ.debt, undefined);
  assert.ok(raised(c, 'SYR') > 1e11);
  return c;
}

test('birlesip geri getirilen ulkenin basindan beri aldigi borc iki kez sayilmaz', () => {
  const c = owing();
  const all = () => conv(raised(c, 'SYR') + (c.s.govs.SYR.econ.debt || 0), 'SYP', 'IQD', c.s.settings.fx) + raised(c, 'IRQ') + c.s.govs.IRQ.econ.debt;
  const was = all();
  const [syr, irq] = [c.border('SYR'), c.border('IRQ')];
  c.act('country:batch', { steps: [side('IRQ', union(irq, syr)), { kind: 'gov:join', from: 'SYR', into: 'IRQ' }, { kind: 'country:update', code: 'SYR', patch: { hidden: true, visibility: PUB } }] });
  c.act('country:batch', { steps: [side('IRQ', irq), { kind: 'country:update', code: 'SYR', patch: { hidden: false } }] });
  near(all(), was, 1e-3);
});

test('haritaya gore yeniden hesap basindan beri alinan borcu da GSYIH ile ayni oranda getirir', () => {
  const c = owing();
  c.act('gov:update', { id: 'SYR', set: { 'econ.gdp': c.s.govs.SYR.econ.gdp * 2 } });
  const [debt, gdp] = [raised(c, 'SYR'), c.gdp('SYR')];
  c.act('gov:remap', { id: 'SYR' });
  const now = c.gdp('SYR');
  near(now, landValue(c.s, 'SYR').gdp, 1e-6);
  assert.ok(now < 0.6 * gdp);
  near(raised(c, 'SYR') / debt, now / gdp, 1e-6);
});

test('oyunda kurulan tesis toprakla gecince GSYIH\'ye katkisi da gecer: toplam korunur, verip geri almak iki karti basa dondurur', () => {
  const c = scene({ countries: ['TUR', 'SYR'], fill: true });
  c.act('item:create', { item: { type: 'marker', layerId: c.layer, title: 'Fabrika', geometry: { type: 'Point', coordinates: [36.17, 36.2] }, visibility: PUB,
    economy: { kind: 'factory', owner: 'TUR', income: 1e10, expense: 0 } } });
  const sizes = () => ['TUR', 'SYR'].map((id) => [usd(c, id), c.people(id), c.view(id).card.econ.gdpGrowth]).flat();
  const plant = (id) => c.view(id).why['econ.gdp'].links.find((l) => l.id === 'B90');
  const was = sizes();
  assert.ok(plant('TUR'));
  for (let i = 0; i < 2; i++) {
    c.give('TUR', 'SYR', provinceGeom(HATAY));
    const mid = sizes();
    near(mid[0] + mid[3], was[0] + was[3], 1e-6, 'toplam GSYIH');
    assert.ok(plant('SYR') && !plant('TUR'));
    c.give('SYR', 'TUR', provinceGeom(HATAY));
    sizes().forEach((x, k) => near(x, was[k], 1e-6, `alan ${k}`));
  }
  // ortasindan bolununce de: tesis yeni ulkenin, toplam ayni
  const east = cross(borderOf('TUR'), box(35.6, 34, 46, 43));
  c.act('country:batch', { steps: [{ kind: 'item:create', item: { type: 'polygon', kind: 'state', layerId: c.layer, title: 'Doğu', geometry: east, visibility: PUB, id: 'i_dogu00000001' } }, side('TUR', minus(borderOf('TUR'), east))] });
  near(usd(c, 'TUR') + usd(c, 'i_dogu00000001'), was[0], 1e-6, 'bolununce');
  const before = copy(c.s.govs);
  date(c, '2026-02-01');
  c.undo();
  assert.deepEqual(copy(c.s.govs), before);
});

test('kurulusta var olan tesis gecince iki ulkede de yeni uretim ya da kayip olmaz', () => {
  const c = scene({ countries: ['SYR'], fill: true });
  c.act('item:create', { item: { type: 'marker', layerId: c.layer, title: 'Fabrika', geometry: { type: 'Point', coordinates: [36.17, 36.2] }, visibility: PUB,
    economy: { kind: 'factory', owner: 'TUR', income: 1e10, expense: 0 } } });
  c.act('gov:setup', { list: [{ id: 'TUR', kind: 'real', fill: true }] });
  const sum = usd(c, 'TUR') + usd(c, 'SYR');
  c.give('TUR', 'SYR', provinceGeom(HATAY));
  near(usd(c, 'TUR') + usd(c, 'SYR'), sum, 1e-6);
  for (const id of ['TUR', 'SYR']) assert.equal((c.view(id).why['econ.gdp'] || { links: [] }).links.find((l) => l.id === 'B90' && Math.abs(l.v) > 1e-6 * c.gdp(id)), undefined, id);
});

test('kasasi bos alacakliya donen anapara kaybolmaz: kasasini acar; gun gun, ay ay ve tek atlayis ayni', () => {
  const run = (step, loan = true) => {
    const c = scene({ countries: ['TUR', 'SYR', 'IRQ'], fill: ['baseIncome', 'baseExpense'] });
    assert.equal((c.s.govs.SYR.econ || {}).budget, undefined);
    if (loan) for (const lender of ['SYR', 'IRQ']) c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 3e9, rate: 4, due: '2026-04-17', lender } });
    for (let d = step; d < 180; d += step) date(c, new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10));
    date(c, '2026-06-30');
    return c;
  };
  const [daily, monthly, jump, none] = [run(1), run(30), run(180), run(180, false)];
  for (const id of ['SYR', 'IRQ']) {
    const worth = (c) => { const g = c.s.govs[id]; return conv((g.econ.budget || 0) - (g.econ.debt || 0) - (g.model.raised || 0), g.currency, 'USD', c.s.settings.fx); };
    assert.ok(jump.s.govs[id].econ.budget > 0, id);
    assert.ok(worth(jump) - worth(none) > 2.5e9, `${id} ${worth(jump) - worth(none)}`);
    for (const c of [daily, monthly]) near(c.s.govs[id].econ.budget, jump.s.govs[id].econ.budget, 1e-6, id);
    const rows = jump.s.govs[id].ledger.reduce((n, x) => n + x.amount, 0);
    near(rows, jump.s.govs[id].econ.budget, 1e-6, 'kasa defterle ayni');
  }
});
