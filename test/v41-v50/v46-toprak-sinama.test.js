// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Kol B'nin bagimsiz sinamasinda bulunan hatalar (docs/SPEC-v46.md 2, 3;
// docs/denetim/v46-2026-12-18/kol-b-sinama.md). Gercek il ve ulke sinirlari, gercek ulke verisi; butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, sizes, borderOf, box, minus, cross, union, copy, PUB, ADM } from '../yardimcilar/v46-toprak-ortak.js';
import { landValue } from '../../server/land.js';
import { realData } from '../../server/gov-real.js';
import { baseOf } from '../../server/country-at.js';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} / ${b}`);
const SOUTH = cross(borderOf('IRQ'), box(44, 28, 50, 33)); // Irak nufusunun yarisi
const whole = (c, was, ids, msg, keys = ['population', 'gdp', 'debt', 'exports']) => { for (const id of ids) { const now = sizes(c, id); for (const k of keys) if (was[id][k]) near(now[k], was[id][k], k === 'population' || k === 'gdp' ? 5e-3 : 0.02, `${msg} ${id} ${k}`); } };
const snap = (c, ids) => Object.fromEntries(ids.map((id) => [id, sizes(c, id)]));

test('eski sinir tabaninda dokunulmamis her ulke butun sayilir: sadelesmis kiyinin disinda kalan kent ve ada eksiltmez', () => {
  const c = scene({ countries: [], base: '' });
  const codes = [...baseOf('').keys()].filter((id) => realData(id));
  c.act('gov:setup', { list: codes.map((id) => ({ id, kind: 'real' })) });
  assert.ok(codes.length > 200);
  for (const id of codes) { const v = landValue(c.s, id); near(v ? v.population : 0, c.people(id), 1e-3, id); } // once 68 ulkede %5'ten cok, Lubnan'da yarisi eksikti
  const total = c.total();
  const was = snap(c, ['LBN', 'SYR']);
  const north = cross(c.border('LBN'), box(35, 34.2, 37, 35));
  c.give('LBN', 'SYR', north);
  near(c.total(), total, 1e-7, 'toplam');
  near(c.people('LBN'), landValue(c.s, 'LBN').population, 2e-3, 'Lubnan elindeki toprak kadar');
  c.give('SYR', 'LBN', north);
  whole(c, was, ['LBN', 'SYR'], 'donus');
});

test('topraginin yarisindan cogu sahipsiz kalan ulke, toprak donunce butun degerini geri alir', () => {
  const c = scene({ fill: true });
  const was = snap(c, ['IRQ']);
  c.redraw('IRQ', cross(borderOf('IRQ'), box(38, 34.5, 49, 38)));
  assert.ok(c.people('IRQ') < 0.35 * was.IRQ.population);
  c.act('country:reset', { code: 'IRQ' });
  whole(c, was, ['IRQ'], 'sifirlama');
  assert.equal(c.s.govs.IRQ.land, undefined);
});

test('gizliyken haritasi degisen ulke: ustundeki devlet silinince, siniri sifirlaninca, baska ulkeden aldigi toprak geri alininca', () => {
  const steps = {
    'ustundeki devlet gizliyken silinir': (c) => { const id = c.state(SOUTH); hide(c, 'IRQ', true); c.act('item:delete', { id }); hide(c, 'IRQ', false); },
    'devlet silinirken geri gelir': (c) => { const id = c.state(SOUTH); hide(c, 'IRQ', true); c.act('country:batch', { steps: [{ kind: 'item:delete', id }, { kind: 'country:reset', code: 'IRQ' }] }); },
    'genislemisken gizlenip sinirinin ilk haliyle doner': (c) => {
      c.give('SYR', 'IRQ', EAST);
      hide(c, 'IRQ', true);
      c.redraw('SYR', borderOf('SYR'));
      c.act('country:reset', { code: 'IRQ' });
    },
    'birlesip buyumusken gizlenir, gizliyken siniri kuculur': (c) => {
      c.act('country:batch', { steps: [{ kind: 'country:update', code: 'SYR', patch: { geometry: union(borderOf('SYR'), borderOf('IRQ')), visibility: PUB } }, { kind: 'gov:join', from: 'IRQ', into: 'SYR' }, { kind: 'country:update', code: 'IRQ', patch: { hidden: true, visibility: PUB } }] });
      hide(c, 'SYR', true);
      c.act('country:update', { code: 'SYR', patch: { geometry: borderOf('SYR') } });
      c.act('country:batch', { steps: [{ kind: 'country:reset', code: 'SYR' }, { kind: 'country:reset', code: 'IRQ' }] });
    },
    'topragi geri alinmadan getirilir, sonra oteki birakir': (c) => {
      c.act('country:batch', { steps: [{ kind: 'country:update', code: 'SYR', patch: { geometry: union(borderOf('SYR'), borderOf('IRQ')), visibility: PUB } }, { kind: 'gov:join', from: 'IRQ', into: 'SYR' }, { kind: 'country:update', code: 'IRQ', patch: { hidden: true, visibility: PUB } }] });
      hide(c, 'IRQ', false);
      c.act('country:reset', { code: 'SYR' });
    },
  };
  for (const [name, run] of Object.entries(steps)) {
    const c = scene();
    const was = snap(c, ['IRQ', 'SYR', 'TUR']);
    run(c);
    whole(c, was, ['IRQ', 'SYR', 'TUR'], name, name.startsWith('birlesip') ? ['population', 'gdp'] : undefined); // birlesikken karisan ticaret ve borc yapisi kalir
    for (const id of ['IRQ', 'SYR']) assert.equal(c.s.govs[id].land, undefined, `${name}: ${id} satiri`);
  }
});
const EAST = cross(borderOf('SYR'), box(39, 33, 43, 38));
const hide = (c, code, hidden) => c.act('country:update', { code, patch: hidden ? { hidden, visibility: PUB } : { hidden } });

test('yayindan cekilmisken siniri degisen devlet yeni topragiyla doner', () => {
  const c = scene({ countries: ['SYR'] }); // Irak'in karti yok: devletin karti yayindan cekilince oldugu gibi durur
  const id = c.state(SOUTH);
  const p0 = c.people(id);
  c.act('item:update', { id, patch: { visibility: ADM } });
  c.act('item:update', { id, patch: { geometry: cross(borderOf('IRQ'), box(46, 28, 50, 31.5)) } });
  c.act('item:update', { id, patch: { visibility: PUB } });
  near(c.people(id), landValue(c.s, id).population, 5e-3, 'elindeki toprak kadar');
  assert.ok(c.people(id) < 0.8 * p0);
  c.undo();
  c.undo();
  c.act('item:update', { id, patch: { visibility: PUB } });
  assert.equal(c.people(id), p0, 'degismeden donen devlet kartini tutar');
});

test('karti olmayan ulkeye ya da devlete giden toprak geri gelince degeri de gelir; deniz ustunde duran devlet karaya tasininca kartiyla dogar', () => {
  const c = scene();
  const was = snap(c, ['IRQ', 'SYR']);
  const PIECE = cross(borderOf('IRQ'), box(44, 28, 50, 34));
  c.give('IRQ', 'KWT', PIECE); // Kuveyt'in karti yok
  assert.ok(c.people('IRQ') < 0.6 * was.IRQ.population);
  assert.ok(c.s.govs.IRQ.land.IRQ[0] > 0.4, 'degeri hicbir kartta degil');
  const d = scene();
  d.give('IRQ', 'KWT', PIECE);
  d.act('gov:setup', { list: [{ id: 'KWT', kind: 'real' }] }); // kurulunca o toprak onun kartinda
  assert.equal(d.s.govs.IRQ.land, undefined);
  near(d.people('KWT') + d.people('IRQ'), was.IRQ.population + realData('KWT').get('SP.POP.TOTL')[0], 2e-3, 'toplam');
  for (const x of [c, d]) { x.give('KWT', 'IRQ', PIECE); whole(x, was, ['IRQ'], 'geri', x === c ? undefined : ['population', 'gdp']); assert.equal(x.s.govs.IRQ.land, undefined); }
  const sea = c.state(box(60, 10, 61, 11), { title: 'Deniz' });
  assert.equal(c.s.govs[sea], undefined);
  c.act('item:update', { id: sea, patch: { geometry: SOUTH } });
  near(c.people(sea) + c.people('IRQ'), was.IRQ.population, 1e-3, 'dogdu');
  // ustteki devlet silinince altindaki dogar: silinenin karti iliski yazarken hesaba girmez
  const under = d.state(box(60, 10, 61, 11), { title: 'Alt' });
  const over = d.state(SOUTH, { title: 'Üst' });
  d.act('country:batch', { steps: [{ kind: 'item:update', id: under, patch: { geometry: SOUTH } }, { kind: 'item:delete', id: over }] });
  near(d.people(under) + d.people('IRQ'), was.IRQ.population, 1e-3, 'alttaki');
  assert.equal(d.s.govs[over], undefined);
});

test('pay hesabi beklenmedik bir hatayla durursa harita degisikligi gecer, ulke durumlari islemden onceki gibi kalir', () => {
  const c = scene();
  const was = copy(c.s.govs);
  const log = console.error;
  console.error = () => {};
  try {
    const it = { id: 'i_bozuk0001', type: 'marker', layerId: c.layer, title: 'Bozuk', visibility: PUB, geometry: { type: 'Point', coordinates: null }, economy: { owner: 'IRQ', kind: 'port' } };
    c.s.items.push(it);
    const r = c.redraw('IRQ', minus(borderOf('IRQ'), SOUTH));
    assert.deepEqual(r.data.shareFailed, [{ from: '', into: '' }]);
  } finally { console.error = log; }
  assert.deepEqual(copy(c.s.govs), was);
  assert.ok(c.s.countries.IRQ.geometry);
});
