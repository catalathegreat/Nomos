// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v50 kol A: taraf renk degistirince Taraf cipi onu gosteren cizim, il, ulke
// ve devlet de yeni renge gecer; tek geri al adimi, gorunurluk ve gizlilik ayni.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../yardimcilar/v25-komutanlik-ortak.js';
import { scene, provinceGeom } from '../yardimcilar/v46-toprak-ortak.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { applyOp } from '../../server/ops.js';
import { filterStateFor } from '../../shared/visibility.js';
import { NEUTRAL_PARTY_COLOR, landParty, partyStyle, recolorStepBytes, styleParty } from '../../shared/party.js';
import { PLAIN_STYLE, partyRecolor, recolorPlan, wornCounts } from '../../shared/party-paint.js';

const copy = (x) => JSON.parse(JSON.stringify(x));
const [BLUE, RED, NEW] = ['#2563eb', '#dc2626', '#7c3aed'];
const PUB = { mode: 'public' };
const ADM = { mode: 'admin' };
let n = 0;
const party = (c, name, color, o = {}) => c.act('party:create', { name, color, account: { username: `u${++n}`, password: 'gizli-sifre' }, ...(o.noArmy ? {} : { faction: {} }) }, { ctx: { passHash: c.admin.passHash } }).data;
const recolor = (c, p, hex) => c.act('party:update', { factionId: p.faction.id, patch: { color: hex } });
const GEO = {
  line: { type: 'LineString', coordinates: [[30, 40], [31, 41]] },
  arrow: { type: 'LineString', coordinates: [[30, 40], [32, 41]] },
  polygon: { type: 'Polygon', coordinates: [[[30, 40], [31, 40], [31, 41], [30, 41], [30, 40]]] },
  circle: { type: 'Point', coordinates: [30, 40] },
  label: { type: 'Point', coordinates: [30, 40] },
};
const draw = (c, type, style, o = {}) => c.act('item:create', { item: { type, layerId: c.layer, title: type, geometry: GEO[type], visibility: PUB, style, ...(type === 'circle' ? { radiusKm: 50 } : {}), ...o } }).data.item.id;
const land = (c, code, style, o = {}) => c.act('country:update', { code, patch: { style: { ...PLAIN_STYLE, fillOpacity: 0.4, ...style }, visibility: PUB, ...o } });
const it = (c, id) => c.s.items.find((x) => x.id === id);
const col = (c, id) => (it(c, id) || c.s.countries[id]).style.color;

test('ok, cizgi, alan, daire, il ve oynanmayan ulke izler; ozel renk, desen, ikinci renk, etiket ve metin kalir; tek Ctrl+Z', () => {
  const c = scene({ countries: [] });
  const [tr, ru] = [party(c, 'Türkiye', BLUE), party(c, 'Rusya', RED)];
  const tag = c.act('palette:create', { entry: { name: 'Etiket', color: BLUE } }).data.entry.id;
  const follow = ['line', 'arrow', 'polygon', 'circle'].map((x) => draw(c, x, { ...partyStyle(BLUE), opacity: 0.6, fillOpacity: 0.2, weight: 5 }));
  const keep = [
    draw(c, 'arrow', partyStyle(RED)), draw(c, 'arrow', { color: '#f97316' }), draw(c, 'line', { color: BLUE, color2: '#ffffff' }),
    draw(c, 'polygon', { color: BLUE, pattern: 'hatch', color2: '#ffffff' }), draw(c, 'polygon', { color: BLUE, paletteId: tag }), draw(c, 'label', { color: BLUE }),
  ];
  land(c, 'TUR-2289', { color: BLUE });
  land(c, 'TUR-2290', { color: '#f97316' });
  land(c, 'SYR', { color: BLUE });
  const was = copy([c.s.items, c.s.countries]);
  const seen = keep.map((id) => col(c, id));
  assert.deepEqual(wornCounts(partyRecolor(c.s, [{ id: tr.faction.id, from: BLUE, to: NEW }])), { countries: 1, provinces: 1, shapes: 4 });
  const plan = recolorPlan(buildFullState(c.s), tr.faction.id);
  assert.deepEqual([plan.countries, plan.provinces, plan.shapes, plan.tooBig], [1, 1, 4, false]);
  const r = recolor(c, tr, NEW);
  assert.deepEqual([r.data.countries, r.data.provinces, r.data.shapes, r.data.painted], [1, 1, 4, 0]);
  assert.deepEqual([...follow, 'TUR-2289', 'SYR'].map((id) => col(c, id)), Array(6).fill(NEW));
  assert.deepEqual(keep.map((id) => col(c, id)), seen);
  assert.equal(col(c, 'TUR-2290'), '#f97316');
  // yalniz renk yazildi
  const bare = ([items, lands]) => copy([items, lands], null).map((x) => JSON.stringify(x).replaceAll(NEW, BLUE));
  assert.deepEqual(bare([c.s.items, c.s.countries]), bare(was));
  recolor(c, tr, '#0891b2'); // ust uste ikinci degisiklik de izlenir
  assert.equal(col(c, follow[0]), '#0891b2');
  c.undo();
  c.undo();
  assert.deepEqual(copy([c.s.items, c.s.countries]), was);
  assert.equal(c.s.factions.find((f) => f.id === tr.faction.id).color, BLUE);
  assert.equal(col(c, keep[0]), ru.faction.color);
});

test('devlet ogesi ve yalniz taslaktaki stil izler; gizli oge gizli kalir, delegeye yenilik ve iz gitmez', () => {
  const c = scene({ countries: [] });
  const [tr, ru] = [party(c, 'Türkiye', BLUE), party(c, 'Rusya', RED)];
  const state = c.state(provinceGeom('TUR-2289'), { title: 'Kuzey', style: { ...PLAIN_STYLE, ...partyStyle(BLUE), fillOpacity: 0.3 } });
  const open = draw(c, 'arrow', partyStyle(BLUE), { title: 'Acik ok' });
  const hidden = draw(c, 'arrow', partyStyle(BLUE), { title: 'Gizli ok', visibility: ADM });
  land(c, 'TUR-2290', { color: BLUE }, { visibility: ADM, name: 'Gizli il' });
  land(c, 'BGR', { color: '#f97316' }, { pending: { style: { ...PLAIN_STYLE, color: BLUE, fillOpacity: 0.4 } } });
  const before = captureState(c.s);
  const p = c.s.profiles.find((x) => x.id === ru.profile.id);
  const stamps = () => c.s.items.map((x) => x.updatedAt).concat(Object.values(c.s.countries).map((x) => x.updatedAt));
  const was = stamps();
  const r = recolor(c, tr, NEW);
  assert.deepEqual([state, open, hidden, 'TUR-2290', 'BGR'].map((id) => col(c, id)), [NEW, NEW, NEW, NEW, '#f97316']);
  assert.equal(c.s.countries.BGR.pending.style.color, NEW);
  assert.deepEqual(stamps(), was, 'renk tek basina yenilik sayilmaz');
  assert.deepEqual([it(c, hidden).visibility.mode, c.s.countries['TUR-2290'].visibility.mode], ['admin', 'admin']);
  const [patch] = computeViewerPatches(c.s, before, r, [[p, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]]);
  const sent = JSON.stringify(patch || {});
  assert.ok(sent.includes(open) && sent.includes(state));
  assert.ok(!sent.includes(hidden) && !/Gizli|TUR-2290|BGR/.test(sent), 'gizli oge, il ve taslak yamada yok');
  assert.ok(!JSON.stringify(filterStateFor(buildFullState(c.s), p)).includes('Gizli'));
  // sayilar gunluge ve delegenin yamasina girmez
  const entry = c.s.log.at(-1);
  assert.equal(entry.action, 'party:update');
  assert.ok(!/shapes|provinces|countries/.test(JSON.stringify(entry) + sent.replace('"countries"', '')), JSON.stringify(entry));
});

test('esit renkli iki taraf: cipin gosterdigi izler, oynayani belli ulkede oynayan gecerli', () => {
  const c = scene({ countries: [] });
  const [a, b] = [party(c, 'Bir', BLUE), party(c, 'İki', BLUE)];
  c.act('gov:setup', { list: [['TUR', a], ['GRC', b]].map(([id, p]) => ({ id, kind: 'real', party: p.faction.id })), paint: true });
  const ok = draw(c, 'arrow', partyStyle(BLUE));
  land(c, 'SYR', { color: BLUE });
  land(c, 'TUR-2289', { color: BLUE });
  assert.deepEqual([styleParty(it(c, ok), c.s.factions), landParty(c.s.countries.SYR.style, c.s.factions)], [a.faction.id, a.faction.id]);
  recolor(c, b, NEW);
  assert.deepEqual([ok, 'SYR', 'TUR-2289', 'TUR', 'GRC'].map((id) => col(c, id)), [BLUE, BLUE, BLUE, BLUE, NEW]);
  c.undo();
  // cip dizideki yere degil Taraflar sirasina bakar
  c.s.factions = [...c.s.factions].reverse();
  assert.equal(styleParty(it(c, ok), c.s.factions), a.faction.id);
  recolor(c, a, NEW);
  assert.deepEqual([ok, 'SYR', 'TUR-2289', 'TUR', 'GRC'].map((id) => col(c, id)), [NEW, NEW, NEW, NEW, BLUE]);
});

test('baskasinin oynadigi ulke bu tarafin cipiyle boyandiysa izler; ordusuz tarafta yalniz oynadigi ulke', () => {
  const c = scene({ countries: [] });
  const [tr, ru, solo] = [party(c, 'Türkiye', BLUE), party(c, 'Rusya', RED), party(c, 'Yalnız', '#16a34a', { noArmy: true })];
  c.act('gov:setup', { list: [['SYR', ru.faction], ['GRC', solo.profile]].map(([id, p]) => ({ id, kind: 'real', party: p.id })), paint: true });
  land(c, 'SYR', { color: BLUE });
  const ok = draw(c, 'arrow', partyStyle('#16a34a'));
  recolor(c, tr, NEW);
  assert.equal(col(c, 'SYR'), NEW);
  assert.equal(recolorPlan(buildFullState(c.s), solo.profile.id).countries, 1);
  const r = c.act('profile:update', { id: solo.profile.id, patch: { color: '#facc15' } });
  assert.equal(r.data.countries, 1);
  assert.deepEqual([col(c, 'GRC'), col(c, ok)], ['#facc15', '#16a34a'], 'cip ordusuz tarafi gostermez');
});

test('rengi notr gri olan taraf: boyanmamis ulke, devlet ve cizim boyanmaz; gercekten boyanmis ulke izler', () => {
  for (const grey of [NEUTRAL_PARTY_COLOR, PLAIN_STYLE.color]) {
    const c = scene({ countries: [] });
    const p = party(c, 'Gri', grey);
    c.act('gov:setup', { list: [{ id: 'TUR', kind: 'real', party: p.faction.id }] });
    const ok = draw(c, 'arrow', partyStyle(NEUTRAL_PARTY_COLOR));
    const state = c.state(provinceGeom('TUR-2289'), { style: { ...PLAIN_STYLE } });
    land(c, 'TUR', { ...PLAIN_STYLE, color: grey, fillOpacity: 0 });
    land(c, 'SYR', { ...PLAIN_STYLE, color: grey, fillOpacity: 0 }, { name: 'Yeni ad' });
    land(c, 'GRC', { color: grey });
    assert.deepEqual([styleParty(it(c, ok), c.s.factions), landParty(c.s.countries.SYR.style, c.s.factions), landParty(c.s.countries.GRC.style, c.s.factions)], ['', '', p.faction.id]);
    const r = recolor(c, p, NEW);
    assert.deepEqual([ok, state, 'TUR', 'SYR', 'GRC'].map((id) => col(c, id)), [NEUTRAL_PARTY_COLOR, PLAIN_STYLE.color, grey, grey, NEW]);
    assert.deepEqual([r.data.countries, r.data.shapes], [1, undefined]);
  }
});

test('eslestirmede renkleri degis tokus olan iki taraf: her cizim kendi tarafini izler; tek Ctrl+Z', () => {
  const c = scene({ countries: [] });
  const bare = (name, color) => c.act('party:create', { name, color, account: null, faction: {} }).data.faction;
  const [a, b] = [bare('Bir', BLUE), bare('İki', RED)];
  const [pa, pb] = [party(c, 'Kirmizi', RED, { noArmy: true }), party(c, 'Mavi', BLUE, { noArmy: true })];
  const [x, y] = [draw(c, 'arrow', partyStyle(BLUE)), draw(c, 'arrow', partyStyle(RED))];
  const r = c.act('party:link', { links: [{ factionId: a.id, profileIds: [pa.profile.id], take: 'profile' }, { factionId: b.id, profileIds: [pb.profile.id], take: 'profile' }] });
  assert.equal(r.data.shapes, 2);
  assert.deepEqual([col(c, x), col(c, y)], [RED, BLUE]);
  c.undo();
  assert.deepEqual([col(c, x), col(c, y)], [BLUE, RED]);
});

test('adimin tahmini boyu sunucununkiyle bir: cizim, il, ulke ve taslak; gizli ogede goren listesi', () => {
  const build = (stepMaxBytes) => {
    const c = scene({ countries: [] });
    const [tr, ru] = [party(c, 'Türkiye', BLUE), party(c, 'Rusya', RED)];
    const own = { mode: 'custom', allowedProfiles: [ru.profile.id, tr.profile.id], allowedGroups: [] };
    for (const v of [PUB, ADM, own, { mode: 'inherit' }]) for (const t of ['arrow', 'polygon', 'circle']) draw(c, t, partyStyle(BLUE), { visibility: v, description: 'x'.repeat(90) });
    land(c, 'TUR-2289', { color: BLUE }, { visibility: own, geometry: undefined });
    land(c, 'BGR', { color: '#f97316' }, { pending: { style: { ...PLAIN_STYLE, color: BLUE, fillOpacity: 0.4 } } });
    const worn = partyRecolor(c.s, [{ id: tr.faction.id, from: BLUE, to: '#000000' }]);
    assert.equal(worn.length, 14);
    const est = recolorStepBytes(c.s, tr.faction.id, worn);
    const h = createHistory(stepMaxBytes ? { stepMaxBytes: stepMaxBytes(est) } : {});
    const before = captureHistory(c.s, captureState(c.s));
    const op = { kind: 'party:update', factionId: tr.faction.id, patch: { color: NEW } };
    const res = applyOp(c.s, c.admin, op, {});
    return h.record(c.s, { profile: c.admin, tab: 'sekmeAnahtari_v50a01', op, res, before, now: 5 });
  };
  assert.equal(build((est) => est).queued, true);
  assert.equal(build((est) => est - 1).tooBig, true);
});

test('cok buyuk adimda uyari cizimleri de sayar', () => {
  const c = scene({ countries: [] });
  const tr = party(c, 'Türkiye', BLUE);
  const one = it(c, draw(c, 'arrow', partyStyle(BLUE), { description: 'x'.repeat(60) }));
  c.s.items = Array.from({ length: 8000 }, (_, i) => ({ ...one, id: `i_kopya${i}` }));
  const plan = recolorPlan(c.s, tr.faction.id);
  assert.deepEqual([plan.shapes, plan.tooBig], [8000, true]);
});

test('geri alirken taraf atlanirsa cizim ve il de atlanir; arada elle boyanan cizim tek basina kalir', () => {
  const c = scene({ countries: [] });
  const tr = party(c, 'Türkiye', BLUE);
  const [x, y] = [draw(c, 'arrow', partyStyle(BLUE)), draw(c, 'line', partyStyle(BLUE))];
  land(c, 'TUR-2289', { color: BLUE });
  recolor(c, tr, NEW);
  c.s.items = c.s.items.map((i) => (i.id === x ? { ...i, style: { ...i.style, color: '#f97316' } } : i)); // oteki masa arada boyadi
  c.undo();
  assert.deepEqual([x, y, 'TUR-2289'].map((id) => col(c, id)), ['#f97316', BLUE, BLUE]);
  recolor(c, tr, NEW);
  c.s.factions = c.s.factions.map((f) => ({ ...f, color: '#0891b2' }));
  c.undo();
  assert.deepEqual([y, 'TUR-2289'].map((id) => col(c, id)), [NEW, NEW]);
});
