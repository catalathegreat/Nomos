// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. "Ülkeleri kur": taraf renginde boyama, komsulari
// ve butun ulkeleri ekleme (docs/denetim/v49-2026-12-19/kol-c.md E-9, P-11).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../yardimcilar/v25-komutanlik-ortak.js';
import { scene, provinceGeom } from '../yardimcilar/v46-toprak-ortak.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { paintSteps, PLAIN_STYLE } from '../../shared/party-paint.js';

const { NEUTRAL_OVERRIDE_STYLE } = await import('../../public/js/countries-core.js');
const { nearOf } = await import('../../public/js/gov-setup-many.js');
const copy = (x) => JSON.parse(JSON.stringify(x));
const PAROLA = 'gizli-sifre';
const party = (c, name, color, o = {}) => c.act('party:create', { name, color, ...(o.bare ? {} : { account: { username: `u${name.length}${color.slice(1)}`, password: PAROLA } }), faction: o.faction || {} }, { ctx: { passHash: c.admin.passHash } }).data;
const desk = () => {
  const c = scene({ countries: [] });
  const [tr, ru, ua] = [party(c, 'Türkiye', '#2563eb'), party(c, 'Rusya', '#dc2626'), party(c, 'Ukrayna', '#16a34a')];
  return { c, tr, ru, ua };
};
const color = (c, code) => ((c.s.countries[code] || {}).style || {}).color;

test('P-11: kurulumla birlikte boyanir, herkese acik; tek Ctrl+Z ikisini de geri alir; kutu kapaliysa boyanmaz', () => {
  assert.deepEqual(PLAIN_STYLE, NEUTRAL_OVERRIDE_STYLE, 'istemcinin notr stiliyle ayni');
  const { c, tr, ru, ua } = desk();
  const list = [{ id: 'TUR', kind: 'real', party: tr.faction.id }, { id: 'RUS', kind: 'real', party: ru.faction.id }, { id: 'UKR', kind: 'real', party: ua.faction.id }, { id: 'SYR', kind: 'real' }];
  const was = copy([c.s.countries, c.s.govs]);
  assert.equal(c.act('gov:setup', { list }).data.painted, undefined);
  assert.deepEqual(c.s.countries, was[0]);
  c.undo();
  const r = c.act('gov:setup', { list, paint: true });
  assert.deepEqual(r.data.painted, ['TUR', 'RUS', 'UKR']);
  assert.deepEqual(['TUR', 'RUS', 'UKR', 'SYR'].map((x) => color(c, x)), ['#2563eb', '#dc2626', '#16a34a', undefined]);
  assert.ok(c.s.countries.TUR.style.fillOpacity >= 0.3);
  const seen = filterStateFor(buildFullState(c.s), c.s.profiles.find((p) => p.id === tr.profile.id));
  assert.equal(seen.countries.RUS.style.color, '#dc2626', 'delege de gorur');
  assert.deepEqual(Object.keys(seen.countries.RUS).filter((k) => /party|faction|profile|delegation/i.test(k)), [], 'yalniz renk gider');
  c.undo();
  assert.deepEqual(copy([c.s.countries, c.s.govs]), was);
});

test('P-11: kurulmus komitede tek islem; elle boyanan, taslakta renklenen, etiketli ve tarafsiz ulke degismez; gizli degisiklik acilmaz', () => {
  const { c, tr, ru, ua } = desk();
  const ger = party(c, 'Almanya', '#7c3aed');
  const fra = party(c, 'Fransa', '#0891b2');
  const milis = party(c, 'Sahil Gücü', '#7c2d12', { bare: true });
  c.act('gov:setup', { list: [['TUR', tr], ['RUS', ru], ['UKR', ua], ['DEU', ger], ['FRA', fra], ['SYR', null]].map(([id, p]) => ({ id, kind: 'real', ...(p ? { party: p.faction.id } : {}) })) });
  const ADM = { mode: 'admin' };
  c.act('country:update', { code: 'RUS', patch: { style: { ...PLAIN_STYLE, color: '#f97316', fillOpacity: 0.4 }, visibility: { mode: 'public' } } });
  c.act('country:update', { code: 'DEU', patch: { style: { ...PLAIN_STYLE }, visibility: ADM, name: 'Federal Almanya' } });
  c.act('country:update', { code: 'FRA', patch: { style: { ...PLAIN_STYLE }, visibility: { mode: 'public' }, pending: { style: { ...PLAIN_STYLE, color: '#facc15' } } } });
  const steps = paintSteps(buildFullState(c.s));
  assert.deepEqual(steps.map((x) => x.code), ['TUR', 'UKR', 'DEU']);
  const was = copy(c.s.countries);
  c.act('country:batch', { steps, title: 'Ülkeler tarafının renginde boyandı', titleEn: 'x' });
  assert.deepEqual(['TUR', 'UKR', 'DEU', 'RUS', 'FRA', 'SYR'].map((x) => color(c, x)), ['#2563eb', '#16a34a', '#7c3aed', '#f97316', PLAIN_STYLE.color, undefined]);
  assert.deepEqual([c.s.countries.DEU.visibility.mode, c.s.countries.DEU.name], ['admin', 'Federal Almanya']);
  const seen = filterStateFor(buildFullState(c.s), c.s.profiles.find((p) => p.id === tr.profile.id));
  assert.equal(seen.countries.DEU, undefined, 'yalniz masanin gordugu degisiklik gizli kalir');
  assert.deepEqual(paintSteps(buildFullState(c.s)), [], 'ikinci kez yapacak is kalmaz');
  c.undo();
  assert.deepEqual(copy(c.s.countries), was);
  assert.equal(milis.faction.color, '#7c2d12');
});

test('P-11: il aktarilinca yeni sahibinin rengiyle cizilir: il kaydi kendi rengini tasimaz, sinir yeni sahibin boyali alanina girer', () => {
  const { c, tr } = desk();
  const sy = party(c, 'Suriye', '#16a34a');
  c.act('gov:setup', { list: [{ id: 'TUR', kind: 'real', party: tr.faction.id }, { id: 'SYR', kind: 'real', party: sy.faction.id }], paint: true });
  c.give('TUR', 'SYR', provinceGeom('TUR-2289'));
  assert.deepEqual([color(c, 'TUR'), color(c, 'SYR')], ['#2563eb', '#16a34a']);
  assert.ok(c.s.countries.SYR.geometry && c.s.countries.TUR.geometry);
});

test('E-9: komsular listeden, yinelenmeden; kurulu ve eklenmis olan gelmez; adasi ulkenin komsusu yok', () => {
  const all = JSON.parse(fs.readFileSync(new URL('../../public/data/countries-il.geojson', import.meta.url), 'utf8')).features.map((f) => ({ code: f.id, names: [] }));
  const near = nearOf(['TUR', 'SYR'], all, (id) => id === 'TUR' || id === 'SYR' || id === 'IRQ');
  assert.equal(new Set(near).size, near.length);
  for (const x of ['GRC', 'BGR', 'GEO', 'ARM', 'IRN', 'LBN', 'JOR', 'ISR']) assert.ok(near.includes(x), x);
  for (const x of ['TUR', 'SYR', 'IRQ']) assert.ok(!near.includes(x), x);
  assert.deepEqual(nearOf(['ISL'], all, () => false), []);
});

test('E-9: 215 ulke tek islemde kurulur, tek Ctrl+Z', () => {
  const data = JSON.parse(fs.readFileSync(new URL('../../public/data/ulke-verisi.json', import.meta.url), 'utf8'));
  const c = scene({ countries: [] });
  const ids = JSON.parse(fs.readFileSync(new URL('../../public/data/countries-il.geojson', import.meta.url), 'utf8')).features.map((f) => f.id).filter((id) => data.ulkeler[id]);
  assert.ok(ids.length > 190 && ids.length <= 250);
  const list = ids.map((id) => ({ id, kind: 'real', fill: ['econ.budget', 'baseIncome', 'baseExpense'] }));
  const t0 = performance.now();
  assert.equal(c.act('gov:setup', { list, paint: true }).data.created.length, ids.length);
  if (process.env.SURE) console.log('kurulum ms', Math.round(performance.now() - t0));
  c.undo();
  assert.deepEqual(Object.keys(c.s.govs || {}), []);
});

test('E-11: yapilmamis her adimin basligi dugmedir; basilan adim acilir, isi bitince siradakine doner', async () => {
  const START = await import('../../public/js/panels/start-card.js');
  const { fire } = await import('../yardimcilar/v18-panel-sahte-dom.js');
  const tasks = (o = {}) => START.startTasks({ parties: false, countries: false, date: false, units: false, ...o });
  assert.equal(START.openTask(tasks()), 'parties');
  let drawn = 0;
  const [parties, countries] = tasks();
  assert.notEqual(START.taskTitle(parties, true, 'step-title', () => {}).tagName, 'BUTTON', 'acik adim yazidir');
  const b = START.taskTitle(countries, false, 'step-title', () => { drawn++; });
  assert.equal(b.tagName, 'BUTTON');
  fire(b, 'click');
  assert.deepEqual([START.openTask(tasks()), drawn], ['countries', 1]);
  assert.equal(START.openTask(tasks({ countries: true })), 'parties', 'biten adim acik kalmaz');
  assert.notEqual(START.taskTitle({ ...countries, done: true }, false, 'step-title', () => {}).tagName, 'BUTTON');
});

test('P-11: haritada kurulan notr gri ulke de boyanir, elle boyanani kalir; tek Ctrl+Z', () => {
  const { c, tr, ru } = desk();
  const grey = { ...PLAIN_STYLE, fillOpacity: 0.2 };
  const a = c.state(provinceGeom('TUR-2289'), { title: 'Kuzey', style: grey });
  const b = c.state(provinceGeom('TUR-3016'), { title: 'Orta', style: { ...grey, color: '#f97316' } });
  for (const id of [a, b]) if ((c.s.govs || {})[id]) c.act('gov:reset', { id }); // cizilen ulkenin karti kendiliginden dogar
  const was = copy(c.s.items);
  const r = c.act('gov:setup', { list: [{ id: a, kind: 'middle', party: tr.faction.id }, { id: b, kind: 'middle', party: ru.faction.id }], paint: true });
  assert.deepEqual(r.data.painted, [a]);
  assert.deepEqual([a, b].map((id) => c.s.items.find((x) => x.id === id).style.color), ['#2563eb', '#f97316']);
  c.undo();
  assert.deepEqual(copy(c.s.items), was);
});
