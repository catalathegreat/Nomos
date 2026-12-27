// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v47 A3: yaptirim birlesmede yasar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, union, copy, PUB } from '../yardimcilar/v46-toprak-ortak.js';
import { joinTies, leaveTies, normalizeTies, tieKey } from '../../shared/ties.js';
import { worldInputs } from '../../shared/world-inputs.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';

const keys = (c) => (c.s.settings.ties || []).map((t) => `${tieKey(t)}${t.via ? ` <${t.via}>` : ''}`).sort();
const tie = (c, a, b, type = 'sanction') => c.act('gov:tie', { a, b, type });
const side = (code, geometry) => ({ kind: 'country:update', code, patch: { geometry, visibility: PUB } });
const merge = (c, from, into) => c.act('country:batch', { steps: [side(into, union(c.border(into), c.border(from))), { kind: 'gov:join', from, into }, { kind: 'country:update', code: from, patch: { hidden: true, visibility: PUB } }] });
const bring = (c, code, into, geometry) => c.act('country:batch', { steps: [side(into, geometry), { kind: 'country:update', code, patch: { hidden: false } }] });
const cut = (c, id) => worldInputs(c.s).of(id).ties;

test('uygulayan ve gören ülke birleşince yaptırım kalan ülkede sürer, geri gelince eski hâl döner', () => {
  const c = scene({ countries: ['TUR', 'SYR', 'IRQ', 'IRN', 'GRC'] });
  tie(c, 'SYR', 'IRN');
  tie(c, 'GRC', 'SYR');
  tie(c, 'SYR', 'IRQ'); // kendine yaptirim olmayacak
  const was = keys(c);
  const raw = copy(c.s);
  const border = c.border('IRQ');
  merge(c, 'SYR', 'IRQ');
  assert.deepEqual(keys(c), [...was, 'sanction|GRC|IRQ <SYR>', 'sanction|IRQ|IRN <SYR>'].sort());
  assert.ok(cut(c, 'IRN').cut > 0.01 && cut(c, 'IRQ').cut > 0.01, 'ikisi de isliyor');
  assert.equal(cut(c, 'SYR'), null);
  c.undo();
  assert.deepEqual(copy(c.s.settings), raw.settings, 'tek geri alış');
  merge(c, 'SYR', 'IRQ');
  bring(c, 'SYR', 'IRQ', border);
  assert.deepEqual(keys(c), was);
  assert.ok(cut(c, 'SYR').cut > 0);
});

test('aynı yaptırım iki ülkede de varsa tek kalır, payı birleşmiş ülkeden bulunur', () => {
  const c = scene({ countries: ['SYR', 'IRQ', 'IRN'] });
  tie(c, 'SYR', 'IRN');
  tie(c, 'IRQ', 'IRN');
  c.act('session:update', { patch: { settings: { gameDate: '2026-02-01' } } }); // paylar yazilir
  assert.ok(c.s.settings.ties.every((t) => t.w > 0));
  const only = cut(c, 'IRN').cut;
  const border = c.border('IRQ');
  merge(c, 'SYR', 'IRQ');
  assert.deepEqual(keys(c), ['sanction|IRQ|IRN', 'sanction|SYR|IRN']);
  assert.ok(cut(c, 'IRN').cut > 0.5 * only && cut(c, 'IRN').cut <= only, 'iki kez sayılmaz, kaybolmaz');
  bring(c, 'SYR', 'IRQ', border);
  assert.deepEqual(keys(c), ['sanction|IRQ|IRN', 'sanction|SYR|IRN']);
});

test('yayın bekleyen birleşmede yaptırım yayınla geçer; delege birleşme kaydını okumaz', () => {
  const c = scene({ countries: ['SYR', 'IRQ', 'IRN'] });
  tie(c, 'SYR', 'IRN');
  const geometry = union(c.border('IRQ'), c.border('SYR'));
  c.act('country:batch', { steps: [
    { kind: 'country:update', code: 'IRQ', patch: { pending: { geometry }, visibility: PUB, draftOnly: true, linked: [{ kind: 'country', id: 'SYR' }] } },
    { kind: 'country:update', code: 'SYR', patch: { pending: { hidden: true, govInto: 'IRQ' }, visibility: PUB, draftOnly: true, linked: [{ kind: 'country', id: 'IRQ' }] } }] });
  assert.deepEqual(keys(c), ['sanction|SYR|IRN']);
  c.act('publish:linked', { entityKind: 'country', id: 'IRQ', visibility: PUB });
  assert.deepEqual(keys(c), ['sanction|IRQ|IRN <SYR>', 'sanction|SYR|IRN']);
  const seen = filterStateFor(buildFullState(c.s), c.syr).session.settings.ties;
  assert.ok(seen.some((t) => t.a === 'IRQ' && t.b === 'IRN'));
  assert.ok(seen.every((t) => !('via' in t) && !('over' in t) && !('w' in t)));
});

test('ülke durumlarından biri ya da ikisi boşken de yaptırım kalan ülkeye geçer; pencere söyler', async () => {
  const { ui } = await import('../yardimcilar/v25-komutanlik-ortak.js');
  const { joinChoice } = await import('../../public/js/countries-joingov.js');
  for (const cards of [['IRQ', 'IRN'], ['SYR', 'IRN'], ['IRN']]) {
    const c = scene({ countries: cards });
    tie(c, 'SYR', 'IRN');
    const st = copy(c.s.settings);
    const side2 = (id, name) => ({ kind: 'country', id, name });
    const box = await joinChoice(side2('IRQ', 'Irak'), side2('SYR', 'Suriye'), { ui, state: { govs: c.s.govs, items: c.s.items, session: { settings: st } } });
    assert.match(box.node.textContent, /Suriye ülkesinin uyguladığı ve gördüğü yaptırımlar Irak ülkesinde sürer/, cards.join());
    assert.ok(!box.auto, 'adım gider');
    merge(c, 'SYR', 'IRQ');
    assert.deepEqual(keys(c), ['sanction|IRQ|IRN <SYR>', 'sanction|SYR|IRN'], cards.join());
    c.undo();
    assert.deepEqual(copy(c.s.settings), st);
  }
});

test('SPEC-v48: aynı yaptırımı getiren iki ülkeden biri dönünce yaptırım kalan ülkede ötekiyle sürer; delege kaydı okumaz', () => {
  const c = scene({ countries: ['SYR', 'LBN', 'IRQ', 'IRN'] });
  tie(c, 'SYR', 'IRN');
  tie(c, 'LBN', 'IRN');
  const was = keys(c);
  const own = c.border('IRQ');
  merge(c, 'SYR', 'IRQ');
  const raw = copy(c.s.settings);
  merge(c, 'LBN', 'IRQ');
  const t2 = c.s.settings.ties.find((t) => t.a === 'IRQ');
  assert.deepEqual([t2.via, t2.more], [['SYR'], [['LBN']]]);
  assert.deepEqual(normalizeTies(copy(c.s.settings.ties)), c.s.settings.ties, 'kayıttan okunur');
  const seen = filterStateFor(buildFullState(c.s), c.syr).session.settings.ties;
  assert.ok(seen.some((t) => t.a === 'IRQ') && seen.every((t) => !('more' in t) && !('via' in t)));
  c.undo();
  assert.deepEqual(copy(c.s.settings), raw, 'tek geri alış');
  merge(c, 'LBN', 'IRQ');
  bring(c, 'SYR', 'IRQ', union(own, c.border('LBN')));
  assert.deepEqual(keys(c), [...was, 'sanction|IRQ|IRN <LBN>'].sort(), 'Lübnan\'ın payı sürer');
  assert.ok(c.s.settings.ties.every((t) => !('more' in t)));
  bring(c, 'LBN', 'IRQ', own);
  assert.deepEqual(keys(c), was);
});

test('SPEC-v48: iki yollu yaptırım zincirde ve bozuk kayıtta', () => {
  const base = normalizeTies(['SYR', 'LBN'].map((a) => ({ a, b: 'IRN', kind: 'sanction' })));
  const both = joinTies(joinTies(base, 'SYR', 'IRQ'), 'LBN', 'IRQ');
  assert.deepEqual(joinTies(both, 'LBN', 'IRQ'), both, 'iki kez katılmak bir şey eklemez');
  const far = joinTies(both, 'IRQ', 'TUR');
  assert.deepEqual(far.find((t) => t.a === 'TUR'), { a: 'TUR', b: 'IRN', kind: 'sanction', via: ['SYR', 'IRQ'], more: [['LBN', 'IRQ']] });
  assert.deepEqual(leaveTies(far, 'SYR').filter((t) => t.via).map((t) => [t.a, t.via, t.more]), [['IRQ', ['LBN'], undefined], ['TUR', ['LBN', 'IRQ'], undefined]]);
  assert.ok(!leaveTies(far, 'IRQ').some((t) => t.a === 'TUR'));
  const [t] = normalizeTies([{ a: 'IRQ', b: 'IRN', kind: 'sanction', via: ['SYR'], more: [null, 'x', [], [5, 'SYR'], ['LBN', 'LBN']] }]);
  assert.deepEqual([t.via, t.more], [['SYR'], [['LBN']]]);
  assert.ok(!('more' in normalizeTies([{ a: 'IRQ', b: 'IRN', kind: 'sanction', more: [['LBN']] }])[0]), 'via yoksa yazılmaz');
});

test('zincir, anlaşmayla çatışma ve kayıt biçimi', () => {
  const base = normalizeTies([{ a: 'SYR', b: 'IRN', kind: 'sanction' }, { a: 'IRN', b: 'IRQ', kind: 'trade', at: '2026-01-01', w: 0.4 }]);
  const one = joinTies(base, 'SYR', 'IRQ');
  assert.deepEqual(one.find((t) => t.a === 'IRQ'), { a: 'IRQ', b: 'IRN', kind: 'sanction', via: ['SYR'], over: '2026-01-01' });
  assert.ok(!one.some((t) => t.kind === 'trade'), 'yaptırımla ticaret anlaşması birlikte sürmez');
  const two = joinTies(one, 'IRQ', 'TUR');
  assert.deepEqual(two.find((t) => t.a === 'TUR').via, ['SYR', 'IRQ']);
  assert.deepEqual(leaveTies(two, 'IRQ').map(tieKey).sort(), one.map(tieKey).sort());
  assert.deepEqual(leaveTies(one, 'SYR').map(tieKey).sort(), base.map(tieKey).sort());
  assert.deepEqual(normalizeTies(JSON.parse(JSON.stringify(two))), two);
  const plain = [{ a: 'A', b: 'B' }];
  assert.equal(leaveTies(plain, 'SYR'), plain, 'birleşmeden gelen bağ yoksa liste aynı nesne');
});
