// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v47 A1: birden cok ulke birlikte (secimle, Ctrl+X, katmaniyla)
// silinince topraklari geldikleri ulkelere tek islemde doner, toplam korunur, tek geri alista geri gelir; kesip yapistirilan ulke topragiyla
// doner. Istemcinin plani gercek sunucu kuralindan gecer; sahte DOM ve soket.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { ctx, setWorld, store, map, ui } from '../yardimcilar/v25-komutanlik-ortak.js';
import { scene, borderOf, box, cross, minus, union, copy, PUB } from '../yardimcilar/v46-toprak-ortak.js';
import { conv } from '../../shared/fx.js';
import { offMap } from '../../shared/gov.js';
import { cutStates, pastedStates, cleanItemCopy } from '../../public/js/itemcopy.js';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';

const turf = createRequire(import.meta.url)('@turf/turf');
const near = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg} ${a} / ${b}`);
const area = (g) => turf.area(turf.feature(g));
const side = (code, geometry) => ({ kind: 'country:update', code, patch: { geometry, visibility: PUB } });
const EAST = cross(borderOf('TUR'), box(37.5, 34, 46, 43)); // Turkiye'den
const FAR = cross(EAST, box(41, 34, 46, 43)); // EAST'ten ayrilir
const SOUTH = cross(borderOf('IRQ'), box(44, 28, 50, 33));
const [A, B, C] = ['i_dogu00000001', 'i_uzak00000001', 'i_guney0000001'];
const CEHRE = 'KWT-1667'; // batidaki il
let CS;
let act; // etkin sahnenin islemi
before(async () => {
  globalThis.turf = turf;
  setWorld();
  const c = { ...ctx(), ui, op: async (kind, payload) => act(kind, payload) };
  const { error } = console;
  console.error = (...a) => { if (!String(a[0]).startsWith('[render] oge cizilemedi')) error(...a); }; // sahte Leaflet alan cizemez
  (await import('../../public/js/render.js')).initRender(c);
  const core = await import('../../public/js/countries-core.js');
  for (const f of JSON.parse(fs.readFileSync(new URL('../../public/data/countries-il.geojson', import.meta.url), 'utf8')).features) core.features.set(f.id, f);
  try { core.initCountries({ ...c, map }); } catch { /* L.canvas sahnede yok */ }
  CS = await import('../../public/js/countries-state.js');
});

const item = (id, title, geometry, layerId) => ({ kind: 'item:create', item: { id, type: 'polygon', kind: 'state', layerId, title, geometry, visibility: PUB } });
function world({ layerId = null } = {}) {
  const c = scene({ countries: ['TUR', 'SYR', 'IRQ'], fill: true });
  const l = layerId ? c.act('layer:create', { layer: { name: 'Yeni ülkeler', visibility: PUB } }).data.layer.id : c.layer;
  const start = totals(c);
  c.act('country:batch', { steps: [item(A, 'Doğu', EAST, l), side('TUR', minus(borderOf('TUR'), EAST))] });
  c.act('country:batch', { steps: [item(B, 'Uzak', FAR, l), { kind: 'item:update', id: A, patch: { geometry: minus(EAST, FAR) } }] });
  c.act('country:batch', { steps: [item(C, 'Güney', SOUTH, l), side('IRQ', minus(borderOf('IRQ'), SOUTH))] });
  const unit = c.act('item:create', { item: { type: 'marker', layerId: l, title: 'Birlik', geometry: { type: 'Point', coordinates: [44, 33] }, visibility: PUB } }).data.item.id;
  act = (kind, payload) => { const r = c.act(kind, payload); sync(c); return r.data; };
  sync(c);
  return { c, l, unit, start };
}
const sync = (c) => setWorld({ session: { id: c.s.id, rev: c.s.rev, name: 'T', settings: c.s.settings }, items: copy(c.s.items), countries: copy(c.s.countries), layers: copy(c.s.layers), govs: copy(c.s.govs) });
// Haritadaki ulkelerin toplami: [nufus, GSYIH, kasa eksi borc] ($)
function totals(c) {
  const out = [0, 0, 0];
  for (const id of Object.keys(c.s.govs)) {
    if (offMap(c.s, id)) continue;
    const { card } = c.view(id);
    const usd = (v) => conv(v || 0, c.s.govs[id].currency, 'USD', c.s.settings.fx);
    out[0] += card.econ.population;
    out[1] += usd(card.econ.gdp);
    out[2] += usd(card.econ.budget) - usd(c.view(id).calc.totalDebt);
  }
  return out;
}
const content = (s) => copy({ govs: s.govs, items: s.items, countries: s.countries, layers: s.layers, settings: s.settings });
const rowsOf = async (c, ids) => Promise.all(ids.map(async (id) => { const it = copy(c.s.items.find((x) => x.id === id)); return { item: it, homes: await CS.homeLand(it) }; }));

for (const [name, last] of [['seçimle', (w) => ({ kind: 'items:delete', ids: [A, B, C, w.unit] })], ['katmanıyla', (w) => ({ kind: 'layer:delete', id: w.l })]]) {
  test(`üç ülke ${name} silinince toprakları geldikleri ülkelere döner: tek işlem, toplam aynı, tek geri alış`, async () => {
    const w = world({ layerId: name === 'katmanıyla' });
    const { c } = w;
    const was = content(c.s);
    const sum = totals(c);
    const n = c.s.log.length;
    const rows = await rowsOf(c, [A, B, C]);
    assert.deepEqual(rows.map((r) => r.homes.map((h) => [h.id, !!h.missing])), [[['TUR', true]], [['TUR', true]], [['IRQ', true]]]);
    assert.ok(await CS.deleteWithLand(rows, { last: last(w) }));
    assert.equal(c.s.log.length, n + 1);
    assert.match(c.s.log.at(-1).title, /Doğu, Uzak, Güney \(toprağı .*, .* ülkesine döndü\)/);
    assert.equal(c.s.items.length, 0);
    for (const code of ['TUR', 'IRQ']) near(area(c.border(code)), area(borderOf(code)), 1e-6, code);
    totals(c).forEach((v, i) => near(v, sum[i], 1e-6, `toplam ${i}`));
    totals(c).forEach((v, i) => near(v, w.start[i], 1e-6, `başlangıç ${i}`));
    c.undo();
    assert.deepEqual(content(c.s), was);
  });
}

test('birlikte silmek tek tek silmekle aynı sonucu verir', async () => {
  const one = world().c;
  for (const id of [B, A, C]) { sync(one); assert.ok(await CS.deleteWithLand(await rowsOf(one, [id]))); }
  const w = world();
  assert.ok(await CS.deleteWithLand(await rowsOf(w.c, [A, B, C]), { last: { kind: 'items:delete', ids: [A, B, C] } }));
  for (const id of ['TUR', 'IRQ']) for (const k of ['population', 'gdp', 'budget', 'debt']) near(w.c.view(id).card.econ[k], one.view(id).card.econ[k], 2e-3, `${id} ${k}`);
});

test('soru: hazır seçim topraklar döner; "Sahipsiz kalsın" seçilebilir; kesilmemiş ülkede sorulmaz', async () => {
  const { c } = world();
  const land = CS.landChoice(await rowsOf(c, [A, B, C]));
  assert.ok(land.cut && !land.keep());
  assert.match(land.node.textContent, /Toprakları geldiği ülkelere dönsün: \S+, \S+/);
  assert.match(land.node.textContent, /Doğu → \S+ · Uzak → \S+ · Güney → /);
  const none = land.node.querySelector('input[value="none"]');
  none.checked = true;
  fire(none, 'change');
  assert.equal(land.keep(), true);
  const over = { id: 'i_ustunde0001', type: 'polygon', kind: 'state', title: 'Üstünde', geometry: cross(borderOf('SYR'), box(38, 34, 40, 36)) };
  const plain = CS.landChoice([{ item: over, homes: await CS.homeLand(over) }]);
  assert.equal(plain.cut, false);
  assert.match(plain.node.textContent, /altındaki ülkede kalır/);
  assert.deepEqual([CS.landChoice([]).node, CS.landChoice([]).cut], [null, false]);
});

test('birleşip kalkmış ülkenin toprağı, gerisini elinde tutan ülkeye döner; ona verilmiş il de', async () => {
  const c = scene({ countries: ['IRQ', 'KWT'], fill: true });
  act = (kind, payload) => { const r = c.act(kind, payload); sync(c); return r.data; };
  const [irq, kwt] = [borderOf('IRQ'), borderOf('KWT')];
  c.act('country:batch', { steps: [side('IRQ', union(irq, kwt)), { kind: 'gov:join', from: 'KWT', into: 'IRQ' }, { kind: 'country:update', code: 'KWT', patch: { hidden: true, visibility: PUB } }] });
  const sum = totals(c);
  const part = cross(kwt, box(46, 28, 47.7, 30.5));
  c.act('country:batch', { steps: [item(A, 'Batı Kuveyt', part, c.layer), side('IRQ', minus(c.border('IRQ'), part))] });
  c.act('country:update', { code: CEHRE, patch: { owner: A, visibility: PUB } });
  sync(c);
  const rows = await rowsOf(c, [A]);
  assert.deepEqual(rows[0].homes.map((h) => [h.id, h.base]), [['IRQ', 'KWT']]);
  assert.ok(await CS.deleteWithLand(rows));
  assert.equal(c.s.countries[CEHRE].owner, 'IRQ');
  assert.equal(c.s.countries.KWT.hidden, true, 'kalkmış ülke bir parçayla geri gelmez');
  near(area(c.border('IRQ')), area(union(irq, kwt)), 1e-6);
  totals(c).forEach((v, i) => near(v, sum[i], 1e-6, `toplam ${i}`));
});

test('kalkmış ülkenin gerisi haritada doğmuş bir ülkedeyse toprak ona döner; ikisi birlikte silinince taban ülkelerine', async () => {
  const c = scene({ countries: ['IRQ', 'KWT'], fill: true });
  act = (kind, payload) => { const r = c.act(kind, payload); sync(c); return r.data; };
  const kwt = borderOf('KWT');
  const south = cross(borderOf('IRQ'), box(44, 28, 50, 33));
  c.act('country:batch', { steps: [item(C, 'Güney', south, c.layer), side('IRQ', minus(borderOf('IRQ'), south))] });
  c.act('country:batch', { steps: [{ kind: 'item:update', id: C, patch: { geometry: union(south, kwt) } }, { kind: 'gov:join', from: 'KWT', into: C }, { kind: 'country:update', code: 'KWT', patch: { hidden: true, visibility: PUB } }] });
  const sum = totals(c);
  const part = cross(kwt, box(46, 28, 47.7, 30.5));
  c.act('country:batch', { steps: [item(A, 'Batı Kuveyt', part, c.layer), { kind: 'item:update', id: C, patch: { geometry: minus(c.border(C), part) } }] });
  sync(c);
  const was = content(c.s);
  const rows = await rowsOf(c, [A]);
  assert.deepEqual(rows[0].homes.map((h) => [h.id, h.base, h.name]), [[C, 'KWT', 'Güney']]);
  assert.ok(await CS.deleteWithLand(rows));
  assert.match(c.s.log.at(-1).title, /Batı Kuveyt \(toprağı Güney ülkesine döndü\)/);
  assert.equal(c.s.countries.KWT.hidden, true);
  near(area(c.border(C)), area(union(south, kwt)), 1e-6);
  totals(c).forEach((v, i) => near(v, sum[i], 1e-6, `toplam ${i}`));
  c.undo();
  assert.deepEqual(content(c.s), was);
  sync(c);
  const gone = new Set([A, C]);
  const both = [];
  for (const id of gone) { const it = copy(c.s.items.find((x) => x.id === id)); both.push({ item: it, homes: await CS.homeLand(it, gone) }); }
  assert.deepEqual(both.map((r) => r.homes.map((h) => h.id).sort()), [['KWT'], ['IRQ', 'KWT']], 'birlikte silinen ülke toprağı almaz');
  assert.ok(await CS.deleteWithLand(both));
  totals(c).forEach((v, i) => near(v, sum[i], 1e-6, `birlikte ${i}`));
});

test('pencere açıkken öteki masa toprağın bir kısmını başkasına verirse o kısım geri dönmez', async () => {
  const { c } = world();
  const rows = (await rowsOf(c, [A])).map((r) => ({ ...r, rev: c.s.rev }));
  const piece = cross(c.border(A), box(37.5, 34, 41, 38));
  c.give(A, 'SYR', piece);
  sync(c);
  const sum = totals(c);
  const syr = area(c.border('SYR'));
  assert.ok(await CS.deleteWithLand(rows));
  const over = cross(c.border('TUR'), c.border('SYR'));
  assert.ok(!over || area(over) < 1e6, 'iki ülkenin sınırı üst üste binmez');
  near(area(c.border('SYR')), syr, 1e-9);
  totals(c).forEach((v, i) => near(v, sum[i], 1e-6, `toplam ${i}`));
});

test('kesip yapıştırınca ülke toprağıyla döner: aynı yer, aynı nüfus; ikinci yapıştırma ve Ctrl+Z\'den sonraki sıradan alandır', async () => {
  const { c } = world();
  const raw = copy(c.s.items.find((x) => x.id === A));
  const [pop, gdp] = [c.people(A), c.gdp(A)];
  const sum = totals(c);
  const clip = { sid: c.s.id, ids: [A], items: [cleanItemCopy(raw)], states: cutStates([raw]) };
  const has = (id) => c.s.items.some((x) => x.id === id);
  assert.deepEqual(pastedStates(clip, c.s.id, has), [null], 'ülke haritadayken kopya sıradan alan');
  assert.ok(await CS.deleteWithLand(await rowsOf(c, [A]), { last: { kind: 'items:delete', ids: [A] } }));
  const [back] = pastedStates(clip, c.s.id, has);
  assert.equal(back.kind, 'state');
  assert.deepEqual(back.geometry, raw.geometry);
  assert.ok(!('id' in back) && !('linked' in back));
  const id = c.act('item:create', { item: { ...back, layerId: c.layer } }).data.item.id;
  near(c.people(id), pop, 2e-3, 'nüfus');
  near(c.gdp(id), gdp, 2e-3, 'GSYİH');
  totals(c).forEach((v, i) => near(v, sum[i], 1e-6, `toplam ${i}`));
  clip.back = [id];
  assert.deepEqual(pastedStates(clip, c.s.id, has), [null]);
  assert.deepEqual(pastedStates({ ...clip, back: [] }, 's_baska', has), [null], 'başka komitede sıradan alan');
  assert.equal(clip.items[0].kind, 'region');
});

test('iki ülkeden toprak almış, kasası ve borcu değişmiş ülke silinince kalan kasa ve borç kaybolmaz', async () => {
  const { c } = world();
  const piece = cross(borderOf('SYR'), box(39, 34, 43, 38));
  c.act('country:batch', { steps: [side('SYR', minus(borderOf('SYR'), piece)), { kind: 'item:update', id: A, patch: { geometry: union(c.border(A), piece) } }] });
  c.act('gov:update', { id: A, set: { 'econ.budget': 5e12, 'econ.debt': c.s.govs[A].econ.debt * 3 } });
  sync(c);
  const sum = totals(c);
  const rows = await rowsOf(c, [A]);
  assert.deepEqual(rows[0].homes.map((h) => h.id).sort(), ['SYR', 'TUR']);
  assert.ok(await CS.deleteWithLand(rows));
  totals(c).forEach((v, i) => near(v, sum[i], 1e-6, `toplam ${i}`));
});

test('silme adımı düşerse katman da harita da olduğu gibi kalır', () => {
  const { c, l } = world({ layerId: true });
  const was = content(c.s);
  assert.throws(() => c.act('country:batch', { steps: [side('TUR', borderOf('TUR')), { kind: 'layer:delete', id: l }, { kind: 'item:delete', id: 'i_yokyok0001' }] }), /Harita değişmedi/);
  assert.deepEqual(content(c.s), was);
});
