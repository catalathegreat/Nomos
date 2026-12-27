// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v47 A4: olay surerken devredilen toprak toplam geliri sisirmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, provinceGeom, borderOf, box, cross, minus, union, PUB } from '../yardimcilar/v46-toprak-ortak.js';
import { conv } from '../../shared/fx.js';

const IST = 'TUR-2265'; // Istanbul: buyuk pay
const near = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg} ${a} / ${b}`);
const inc = (c, id) => conv(c.view(id).money.parts.inc, c.s.govs[id].currency, 'USD', c.s.settings.fx);
const start = (c, kind, targets) => c.act('gov:crisis', { start: [{ kind, size: 3, targets }] });
const sum = (c, ids) => ids.reduce((n, id) => n + inc(c, id), 0);
const sahne = () => scene({ countries: ['TUR', 'SYR'], fill: true });

test('veren ülkede grev: alan ülke olaylı geliri alır, toplam aynı; verip geri almak başa döner', () => {
  const c = sahne();
  const calm = inc(c, 'TUR');
  start(c, 'strike', ['TUR']);
  const was = [inc(c, 'TUR'), inc(c, 'SYR')];
  assert.ok(was[0] < 0.97 * calm, 'grev geliri kısıyor');
  c.give('TUR', 'SYR', provinceGeom(IST));
  assert.ok(inc(c, 'SYR') > 1.5 * was[1], 'büyük pay geçti');
  near(sum(c, ['TUR', 'SYR']), was[0] + was[1], 1e-6, 'toplam');
  c.give('SYR', 'TUR', provinceGeom(IST));
  near(inc(c, 'TUR'), was[0], 1e-6, 'TUR');
  near(inc(c, 'SYR'), was[1], 1e-6, 'SYR');
});

test('olay iki ülkede de ya da yalnız alanda sürerken de toplam yerinde', () => {
  for (const targets of [['TUR', 'SYR'], ['SYR']]) {
    const c = sahne();
    start(c, 'strike', targets);
    const was = sum(c, ['TUR', 'SYR']);
    c.give('TUR', 'SYR', provinceGeom(IST));
    near(sum(c, ['TUR', 'SYR']), was, 2e-4, targets.join());
  }
});

test('olay sürerken bölünüp silinen ve ilhak edilip geri getirilen toprak geliri başa döndürür', () => {
  const A = 'i_dogu00000001';
  const east = cross(borderOf('TUR'), box(35.6, 34, 46, 43));
  const side = (code, geometry) => ({ kind: 'country:update', code, patch: { geometry, visibility: PUB } });
  const split = (c) => c.act('country:batch', { steps: [{ kind: 'item:create', item: { type: 'polygon', kind: 'state', layerId: c.layer, title: 'Doğu', geometry: east, visibility: PUB, id: A } }, side('TUR', minus(borderOf('TUR'), east))] });
  const join = (c) => c.act('country:batch', { steps: [side('TUR', borderOf('TUR')), { kind: 'item:delete', id: A }] });
  const c = sahne();
  start(c, 'strike', ['TUR']);
  const was = inc(c, 'TUR');
  split(c);
  join(c);
  near(inc(c, 'TUR'), was, 1e-6, 'veren olayı yaşarken');
  // silinen ulkenin kendi olayi onunla biter
  const d = sahne();
  const calm = inc(d, 'TUR');
  split(d);
  start(d, 'strike', [A]);
  join(d);
  near(inc(d, 'TUR'), calm, 1e-6, 'silinen ülkenin olayı');
  // butun ulke ilhak edilir, sonra geri getirilir
  for (const targets of [['TUR'], ['SYR'], ['TUR', 'SYR']]) {
    const e = sahne();
    start(e, 'strike', targets);
    const before = ['TUR', 'SYR'].map((id) => inc(e, id));
    e.act('country:batch', { steps: [side('TUR', union(borderOf('TUR'), borderOf('SYR'))), { kind: 'country:update', code: 'SYR', patch: { hidden: true, visibility: PUB } }] });
    near(inc(e, 'TUR'), before[0] + before[1], 2e-4, `ilhak ${targets}`);
    e.act('country:batch', { steps: [side('TUR', borderOf('TUR')), { kind: 'country:update', code: 'SYR', patch: { hidden: false } }] });
    ['TUR', 'SYR'].forEach((id, i) => near(inc(e, id), before[i], 1e-5, `geri ${targets} ${id}`));
  }
});

test('olay sürerken bölünen ülkeden doğan ülke de olaylı geliri alır', () => {
  const c = sahne();
  start(c, 'strike', ['TUR']);
  const was = inc(c, 'TUR');
  const east = cross(borderOf('TUR'), box(35.6, 34, 46, 43));
  c.act('country:batch', { steps: [{ kind: 'item:create', item: { type: 'polygon', kind: 'state', layerId: c.layer, title: 'Doğu', geometry: east, visibility: PUB, id: 'i_dogu00000001' } },
    { kind: 'country:update', code: 'TUR', patch: { geometry: minus(borderOf('TUR'), east), visibility: PUB } }] });
  near(sum(c, ['TUR', 'i_dogu00000001']), was, 1e-6);
});
