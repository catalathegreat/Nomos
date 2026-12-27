// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 F-6: taraf renk degistirince oynadigi ve eski rengini tasiyan ulkeler de
// yeni renge gecer; tek geri al adimi, gorunurluk ve gizlilik ayni.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../yardimcilar/v25-komutanlik-ortak.js';
import { scene, provinceGeom } from '../yardimcilar/v46-toprak-ortak.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { recolorStepBytes } from '../../shared/party.js';
import { PLAIN_STYLE, partyRecolor, recolorPlan } from '../../shared/party-paint.js';

const copy = (x) => JSON.parse(JSON.stringify(x));
const party = (c, name, color, o = {}) => c.act('party:create', { name, color, ...(o.bare ? {} : { account: { username: `u${name.length}${color.slice(1)}`, password: 'gizli-sifre' } }), ...(o.noArmy ? {} : { faction: {} }) }, { ctx: { passHash: c.admin.passHash } }).data;
const color = (c, code) => ((c.s.countries[code] || {}).style || {}).color;
const recolor = (c, p, hex) => c.act('party:update', { factionId: p.faction.id, patch: { color: hex } });

test('eski rengi tasiyan ulkeler izler; elle boyanan, etiketli, desenli ve baska renkteki ulke kalir; tek Ctrl+Z', () => {
  const c = scene({ countries: [] });
  const [tr, ru] = [party(c, 'Türkiye', '#2563eb'), party(c, 'Rusya', '#dc2626')];
  c.act('gov:setup', { list: [['TUR', tr], ['GRC', tr], ['BGR', tr], ['ROU', tr], ['RUS', ru], ['SYR', null]].map(([id, p]) => ({ id, kind: 'real', ...(p ? { party: p.faction.id } : {}) })), paint: true });
  const st = (code, o) => c.act('country:update', { code, patch: { style: { ...PLAIN_STYLE, color: '#2563eb', fillOpacity: 0.4, ...o }, visibility: { mode: 'public' } } });
  st('GRC', { color: '#f97316' });
  st('BGR', { pattern: 'hatch', color2: '#ffffff' });
  st('SYR', {}); // kimse oynamiyor ama Taraf cipi Turkiye'yi gosterir (v50)
  const was = copy(c.s.countries);
  const stamps = Object.fromEntries(Object.entries(c.s.countries).map(([k, v]) => [k, v.updatedAt]));
  assert.equal(recolorPlan(buildFullState(c.s), tr.faction.id).countries, 3);
  const r = recolor(c, tr, '#7c3aed');
  assert.equal(r.data.countries, 3);
  assert.deepEqual(['TUR', 'ROU', 'GRC', 'BGR', 'SYR', 'RUS'].map((x) => color(c, x)), ['#7c3aed', '#7c3aed', '#f97316', '#2563eb', '#7c3aed', '#dc2626']);
  assert.equal(c.s.countries.TUR.style.fillOpacity, was.TUR.style.fillOpacity);
  assert.deepEqual(Object.fromEntries(Object.entries(c.s.countries).map(([k, v]) => [k, v.updatedAt])), stamps, 'renk tek basina yenilik sayilmaz');
  c.undo();
  assert.deepEqual(copy(c.s.countries), was);
  assert.equal(c.s.factions.find((f) => f.id === tr.faction.id).color, '#2563eb');
  // ust uste iki degisiklik de izlenir
  recolor(c, tr, '#7c3aed');
  recolor(c, tr, '#0891b2');
  assert.deepEqual([color(c, 'TUR'), color(c, 'ROU')], ['#0891b2', '#0891b2']);
});

test('gizli degisiklik gizli kalir, taslaktaki renk de izler; delegeye yalniz gordugu ulkenin rengi gider', () => {
  const c = scene({ countries: [] });
  const [tr, ru] = [party(c, 'Türkiye', '#2563eb'), party(c, 'Rusya', '#dc2626')];
  c.act('gov:setup', { list: ['TUR', 'GRC', 'BGR'].map((id) => ({ id, kind: 'real', party: tr.faction.id })) });
  const s = (o) => ({ ...PLAIN_STYLE, color: '#2563eb', fillOpacity: 0.4, ...o });
  c.act('country:update', { code: 'TUR', patch: { style: s(), visibility: { mode: 'public' } } });
  c.act('country:update', { code: 'GRC', patch: { style: s(), visibility: { mode: 'admin' }, name: 'Gizli ad' } });
  c.act('country:update', { code: 'BGR', patch: { style: s({ color: '#f97316' }), visibility: { mode: 'public' }, pending: { style: s() } } });
  const before = captureState(c.s);
  const r = recolor(c, tr, '#7c3aed');
  assert.deepEqual([color(c, 'TUR'), color(c, 'GRC'), color(c, 'BGR'), c.s.countries.BGR.pending.style.color], ['#7c3aed', '#7c3aed', '#f97316', '#7c3aed']);
  assert.deepEqual([c.s.countries.GRC.visibility.mode, c.s.countries.BGR.visibility.mode], ['admin', 'public']);
  const p = c.s.profiles.find((x) => x.id === ru.profile.id);
  const seen = filterStateFor(buildFullState(c.s), p);
  assert.deepEqual(Object.keys(seen.countries).sort(), ['BGR', 'TUR']);
  assert.ok(!/7c3aed/.test(JSON.stringify(seen.countries.BGR)), 'taslak delegeye gitmez');
  const [patch] = computeViewerPatches(c.s, before, r, [[p, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]]);
  const sent = JSON.stringify(patch || {});
  assert.ok(/TUR/.test(sent) && !/GRC|Gizli ad|BGR/.test(sent), sent.slice(0, 300));
});

test('haritada cizilen ulke, ordusuz taraf ve geri al boyu', () => {
  const c = scene({ countries: [] });
  const tr = party(c, 'Türkiye', '#2563eb');
  const yalniz = party(c, 'Yalnız', '#16a34a', { noArmy: true });
  const id = c.state(provinceGeom('TUR-2289'), { title: 'Kuzey', style: { ...PLAIN_STYLE, fillOpacity: 0.2 } });
  if ((c.s.govs || {})[id]) c.act('gov:reset', { id });
  c.act('gov:setup', { list: [{ id, kind: 'middle', party: tr.faction.id }, { id: 'GRC', kind: 'real', party: yalniz.profile.id }], paint: true });
  const item = () => c.s.items.find((x) => x.id === id).style.color;
  assert.deepEqual([item(), color(c, 'GRC')], ['#2563eb', '#16a34a']);
  const state = buildFullState(c.s);
  assert.ok(recolorStepBytes(state, tr.faction.id, partyRecolor(state, [{ id: tr.faction.id, from: '#2563eb', to: '#000000' }])) > recolorStepBytes(state, tr.faction.id));
  recolor(c, tr, '#7c3aed');
  assert.equal(item(), '#7c3aed');
  c.undo();
  assert.equal(item(), '#2563eb');
  c.act('profile:update', { id: yalniz.profile.id, patch: { color: '#7c3aed' } });
  assert.equal(color(c, 'GRC'), '#7c3aed');
  c.act('profile:update', { id: tr.profile.id, patch: { color: '#facc15' } });
  assert.equal(item(), '#2563eb', 'ordulu tarafta girisin rengi degil ordununki gecerli');
});

test('geri alirken taraf atlanirsa ulkeleri de atlanir', () => {
  const c = scene({ countries: [] });
  const tr = party(c, 'Türkiye', '#2563eb');
  c.act('gov:setup', { list: [{ id: 'TUR', kind: 'real', party: tr.faction.id }], paint: true });
  recolor(c, tr, '#7c3aed');
  c.s.factions = c.s.factions.map((f) => ({ ...f, color: '#0891b2' })); // oteki masa arada degistirdi
  c.undo();
  assert.equal(color(c, 'TUR'), '#7c3aed');
});
