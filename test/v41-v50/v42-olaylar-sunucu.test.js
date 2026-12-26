// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v42 1, sunucu: gov:crisis (dogrulama, bitir, geri al, iki
// masa), hazir guncellemeyle baslayan olaylar, gizlilik (delege yuku, yamalar, hazir paket, Neden satiri), yukleme yollari, silinen ve gizlenen
// ulke, rastgele islem ve geri al. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { country } from '../yardimcilar/v41-ortak.js';
import { applyOp, newSessionData, makeProfile, upgradeSession, roundContent, sessionMeta } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { templateFromSession, sessionFromTemplate } from '../../server/template.js';
import { sessionFromProject, PROJECT_FORMAT } from '../../server/routes.js';
import { filterStateFor } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';
import { worldInputs } from '../../shared/world-inputs.js';
import { econView } from '../../shared/econ-link.js';

// istemci modulleri: yol cozucuyu test/v41-ortak.js kurar
const { composeRoundState, publicRoundView } = await import('../../public/js/roundplay-core.js');
const { stepPair } = await import('../../public/js/panels/log.js');

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const D = '2026-03-01';
const SQ = { type: 'Polygon', coordinates: [[[20, -25], [24, -25], [24, -21], [20, -21], [20, -25]]] };
const ser = (x) => JSON.stringify(x);
const bare = (x) => ser(x).replace(/"updatedAt":\d+,?/g, '');

// Uc ulke (TUR TRY, SYR TRY, GRC EUR), iki masa, TUR delegesi, bagsiz delege ve gozlemci. Her islemden sonra uc izleyicinin yamasi taze durumla ayni
function scene() {
  const c = country('middle');
  const { s } = c;
  country('fragile', { c, id: 'SYR' });
  country('rich', { c, id: 'GRC', cur: 'EUR', perUsd: 0.9 });
  const mk = (username, role = 'delegate') => makeProfile({ username, displayName: username, role, passHash: HASH });
  const [two, tur, other, obs] = [mk('masa2', 'admin'), mk('turkiye'), mk('bagsiz'), mk('basin', 'observer')];
  s.profiles.push(two, tur, other, obs);
  c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [tur.id], groups: [] } } });
  const who = [tur, other, obs];
  const history = createHistory();
  let clock = 1_000_000;
  const full = (p) => filterStateFor(buildFullState(s), p);
  const views = new Map(who.map((p) => [p.id, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]));
  let held = new Map(who.map((p) => [p.id, full(p)]));
  const sent = [];
  const tab = (p) => `sekme_${p.username}_000001`;
  const run = (by, kind, payload = {}, ctx = {}) => {
    const st = captureState(s);
    const before = captureHistory(s, st);
    const res = applyOp(s, by, { kind, ...payload }, kind.startsWith('history:') ? { history: history.forTab(s, by, tab(by)) } : ctx);
    history.record(s, { profile: by, tab: tab(by), op: { kind, ...payload }, res, before, now: (clock += 5000) });
    if (res.broad) { held = new Map(who.map((p) => [p.id, full(p)])); return res; }
    const out = computeViewerPatches(s, st, res, who.map((p) => [p, views.get(p.id)]));
    who.forEach((p, i) => {
      const patch = out[i];
      const h = held.get(p.id);
      if (patch) {
        sent.push(ser(patch));
        const govs = { ...h.govs };
        for (const x of (patch.govs || {}).upsert || []) govs[x.id] = x;
        for (const id of (patch.govs || {}).remove || []) delete govs[id];
        held.set(p.id, { ...h, govs, session: patch.session ? { ...h.session, ...patch.session } : h.session });
      }
      const want = full(p);
      assert.deepEqual(held.get(p.id).govs || {}, want.govs || {}, `${p.username} ${kind}: kartlar`);
      assert.deepEqual(held.get(p.id).session.settings, want.session.settings, `${p.username} ${kind}: ayarlar`);
    });
    return res;
  };
  return { ...c, two, tur, other, obs, full, sent, run, act: (kind, p, ctx) => run(c.admin, kind, p, ctx), undo: (by = c.admin) => run(by, 'history:undo'), redo: (by = c.admin) => run(by, 'history:redo'),
    start: (kind, size, targets = [], by = c.admin) => run(by, 'gov:crisis', { start: [{ kind, size, targets }] }), snap: () => bare([s.govs, s.settings]) };
}
const kinds = (c) => (c.s.settings.crises || []).map((x) => x.kind);

test('gov:crisis: yalniz masa; gecersiz istekler iki dilli hata verir ve oturum bayt bayt ayni kalir', () => {
  const c = scene();
  const { s } = c;
  const was = ser(s);
  for (const p of [c.tur, c.obs]) assert.throws(() => applyOp(s, p, { kind: 'gov:crisis', start: [{ kind: 'oil', size: 1 }] }, {}));
  const bad = [{}, { start: [] }, { start: 'oil' }, { end: 5 }, { end: 'cr_aaaaaa', start: [{ kind: 'oil', size: 1 }] }, { start: Array(6).fill({ kind: 'oil', size: 1 }) },
    { start: [{ kind: 'meteor', size: 1 }] }, { start: [{ kind: 'oil', size: 0 }] }, { start: [{ kind: 'oil', size: '3' }] }, { start: [{ kind: 'oil', size: 1, targets: 'TUR' }] },
    { start: [{ kind: 'oil', size: 1, targets: ['QQQ'] }] }, { start: [{ kind: 'oil', size: 1, targets: ['i_yok000000'] }] }, { start: [{ kind: 'strike', size: 1 }] }, { start: [{ kind: 'strike', size: 1, targets: [] }] },
    { start: [{ kind: 'recession', size: 1, targets: ['TUR'] }] }, { start: [{ kind: 'strike', size: 2, targets: ['DEU'] }] },
    // biri gecerli, biri degil: hicbiri yazilmaz
    { start: [{ kind: 'aid', size: 3, targets: ['TUR'] }, { kind: 'coup', size: 2, targets: ['DEU'] }] }];
  for (const p of bad) {
    assert.throws(() => applyOp(s, c.admin, { kind: 'gov:crisis', ...p }, {}), (e) => typeof e.messageEn === 'string' && e.message !== e.messageEn, ser(p));
    assert.equal(ser(s), was, ser(p));
  }
  assert.throws(() => c.act('session:update', { patch: { settings: { crises: [] } } }), /Olaylar buradan/);
});

test('baslat ve bitir: liste, kartsiz hedef atlanir, gunluk basligi; bitmis olay ikinci kez bitince is yok; tavan 60', () => {
  const c = scene();
  const r = c.start('oil', 3, ['TUR', 'DEU']);
  assert.deepEqual(r.data.skipped, ['DEU']);
  const [x] = c.s.settings.crises;
  assert.deepEqual({ ...x, id: 0 }, { id: 0, kind: 'oil', size: 3, targets: ['TUR'], at: D });
  assert.match(x.id, /^cr_/);
  assert.equal(r.log.title, 'Petrol şoku');
  assert.deepEqual(stepPair({ action: 'gov:crisis', title: r.log.title, titleEn: r.log.titleEn, fields: r.log.fields }), ['Petrol şoku: olay başladı', 'Oil shock: event started']);
  const s1 = c.start('strike', 1, ['TUR']);
  assert.equal(s1.log.title, 'Büyük grev (Türkiye)');
  const e = c.act('gov:crisis', { end: x.id });
  assert.deepEqual(kinds(c), ['strike']);
  assert.deepEqual(stepPair({ action: 'gov:crisis', title: e.log.title, titleEn: e.log.titleEn, fields: e.log.fields })[0], 'Petrol şoku: olay bitti');
  assert.equal(c.act('gov:crisis', { end: x.id }).readOnly, true);
  c.act('gov:crisis', { end: c.s.settings.crises[0].id });
  assert.equal('crises' in c.s.settings, false, 'bosalinca alan kalkar');
  for (let i = 0; i < 12; i++) c.act('gov:crisis', { start: Array(5).fill({ kind: 'boom', size: 1 }) });
  assert.equal(c.s.settings.crises.length, 60);
  assert.throws(() => c.start('oil', 1), /En çok 60/);
  c.start('aid', 1, ['TUR']); // bir kerelik olay listeye girmez
});

test('bir kerelik olaylar: yardim ve afet kasaya defter satiriyla, darbe sarsinti, para krizi kur soku (ortak para bir kez), goc toplami korur', () => {
  const c = scene();
  const g = (id) => c.s.govs[id];
  const cash0 = g('TUR').econ.budget;
  c.start('aid', 3, ['TUR']);
  const { gdp } = g('TUR').econ;
  assert.equal(g('TUR').econ.budget, cash0 + gdp * 0.03);
  assert.deepEqual([g('TUR').ledger.at(-1).amount, g('TUR').ledger.at(-1).note, g('TUR').ledger.at(-1).date], [gdp * 0.03, 'Dış yardım / Foreign aid', D]);
  assert.deepEqual(kinds(c), []);
  const r = c.start('disaster', 2, ['TUR']);
  assert.equal(g('TUR').econ.budget, cash0 + gdp * 0.02);
  assert.deepEqual([kinds(c), r.data.started[0].n], [['disaster'], 1]);
  c.start('coup', 2, ['TUR']);
  assert.deepEqual(g('TUR').shocks.crisis, { v: 40, at: D, src: 'coup' });
  assert.equal(c.view().card.welfare.governmentControl, 'low');
  assert.equal(c.view().calc.crisisSrc, 'coup');
  // TUR ve SYR ayni parayi kullanir: ikisi birden secilse de kur bir kez oynar; dolar kullanan ya da kuru olmayan ulke tek basina hata
  const k = c.start('currency', 3, ['TUR', 'SYR']);
  assert.equal(c.s.settings.fx.rates.TRY.perUsd, 80);
  assert.deepEqual(k.data.codes, ['TRY']);
  assert.ok(c.view('SYR').card.econ.inflation > g('SYR').econ.inflation + 10);
  country('rich', { c, id: 'ZAF', cur: 'USD', perUsd: 1 });
  assert.throws(() => c.start('currency', 1, ['ZAF']), /kuru yok/);
  // goc: komsulardan yalniz kartlisi alir, kalani yurt disi
  const pop = () => ['TUR', 'SYR', 'GRC', 'ZAF'].map((id) => g(id).econ.population);
  const before = pop();
  const m = c.start('exodus', 3, ['SYR']).data.moves;
  const after = pop();
  assert.equal(before[1] - after[1], Math.round(before[1] * 0.02));
  assert.equal(after[0] - before[0], m.find((x) => x.to === 'TUR').n);
  assert.equal(g('TUR').model.guests, m.find((x) => x.to === 'TUR').n);
  assert.equal(before.reduce((a, b) => a + b), after.reduce((a, b) => a + b) + m.find((x) => x.to === null).n);
});

test('geri al: bes olay tek adim (kasa, kur, goc, sarsinti, liste); tarih donunce sonen olay geri gelir; ileri al ayni', () => {
  const c = scene();
  const a = c.snap();
  c.act('gov:crisis', { start: [{ kind: 'strike', size: 3, targets: ['TUR'] }, { kind: 'currency', size: 2, targets: ['TUR'] }, { kind: 'exodus', size: 3, targets: ['SYR'] }, { kind: 'coup', size: 3, targets: ['GRC'] }, { kind: 'disaster', size: 3, targets: ['TUR'] }] });
  const b = c.snap();
  c.undo();
  assert.equal(c.snap(), a);
  c.redo();
  assert.equal(c.snap(), b);
  const date = (d) => c.act('session:update', { patch: { settings: { gameDate: d } } });
  date('2026-12-01');
  assert.deepEqual(kinds(c), ['disaster'], 'grev sondu');
  date('2028-03-01');
  assert.equal('crises' in c.s.settings, false);
  c.undo();
  c.undo();
  assert.equal(c.snap(), b);
  c.redo();
  assert.deepEqual(kinds(c), ['disaster']);
});

test('geri al, iki masa: araya giren olay, tarih ve kasa hareketi kalir; yalniz adimin kendi payi doner', () => {
  const c = scene();
  c.act('gov:crisis', { start: [{ kind: 'oil', size: 3, targets: [] }, { kind: 'aid', size: 2, targets: ['TUR'] }, { kind: 'coup', size: 2, targets: ['TUR'] }] });
  c.start('boom', 1, ['GRC'], c.two);
  c.run(c.two, 'gov:ledger', { id: 'TUR', amount: 500 });
  c.run(c.two, 'gov:politics', { id: 'TUR', event: 'election' });
  const budget = c.s.govs.TUR.econ.budget;
  const r = c.undo();
  assert.equal(r.data.history.skippedCount || 0, 0);
  assert.deepEqual(kinds(c), ['boom']);
  assert.equal(c.s.govs.TUR.econ.budget, budget - Math.round(c.s.govs.TUR.econ.gdp * 0.015));
  assert.deepEqual(c.s.govs.TUR.shocks.crisis, { v: 20, at: D, src: 'election' });
  // tarih adiminin dusurdugu olay, araya yenisi girse de geri gelir
  c.start('strike', 3, ['TUR']);
  c.act('session:update', { patch: { settings: { gameDate: '2026-12-01' } } });
  assert.deepEqual(kinds(c), ['boom']);
  c.start('route', 1, ['TUR'], c.two);
  c.undo();
  assert.deepEqual(kinds(c).sort(), ['boom', 'route', 'strike']);
});

test('tarih: tarihsiz komitede baslayan olay ilk tarihten soner; tarih geri yazilip "buradan devam" denince olay da o gunden', () => {
  const c = scene();
  c.act('session:update', { patch: { settings: { gameDate: null } } });
  c.start('oil', 3, ['TUR']);
  assert.equal('at' in c.s.settings.crises[0], false);
  c.act('session:update', { patch: { settings: { gameDate: '2026-06-01' } } });
  assert.equal(c.s.settings.crises[0].at, '2026-06-01');
  c.act('session:update', { patch: { settings: { gameDate: '2026-04-01' } }, fromHere: true });
  assert.equal(c.s.settings.crises[0].at, '2026-04-01');
});

test('geri al, iki masa: tarihsiz komitede baslayan olay, oteki masa ilk tarihi yazinca da kalkar; biten olay yinelenince yine biter', () => {
  const c = scene();
  const date = (d, by) => c.run(by, 'session:update', { patch: { settings: { gameDate: d } } });
  date(null, c.admin);
  c.start('oil', 3, ['TUR']);
  c.start('boom', 1, [], c.two);
  date('2026-06-01', c.two); // iki olaya da baslangic gunu yazilir
  const r = c.undo();
  assert.equal(r.data.history.skippedCount || 0, 0);
  assert.deepEqual(kinds(c), ['boom']);
  c.redo();
  assert.deepEqual(kinds(c).sort(), ['boom', 'oil']);
});

test('gizlilik: olay listesi ve hazir paket hicbir izleyiciye gitmez (tam durum, yama, oturum bilgisi, sunum); turun adini yalniz delegasyonun "Neden?" dokumu tasir', () => {
  const c = scene();
  const { s } = c;
  const del = s.profiles;
  c.start('oil', 3);
  c.start('strike', 2, ['GRC']);
  const pkg = c.act('prepared:save', { title: 'Gizli', text: 'x', crises: [{ kind: 'coup', size: 3, targets: ['TUR'] }] }).data.prepared;
  assert.deepEqual(pkg.crises, [{ kind: 'coup', size: 3, targets: ['TUR'] }]);
  c.act('session:update', { patch: { settings: { gameDate: '2026-04-10' } } });
  assert.ok(del.length > 3);
  for (const p of [c.tur, c.other, c.obs, PUBLIC_VIEWER]) {
    const st = filterStateFor(buildFullState(s), p);
    assert.equal('crises' in st.session.settings, false);
    assert.equal('prepared' in st.session, false);
    assert.ok(!/cr_[a-z0-9]{6}|"(oil|strike|coup)"|Petrol|grev/.test(ser(st)), p.username || 'sunum');
  }
  assert.equal('crises' in sessionMeta(s).settings, false);
  assert.ok(sessionMeta(s, { admin: true }).settings.crises.length === 2);
  assert.ok(!/cr_[a-z0-9]{6}|crises|prepared/.test(c.sent.join()));
  // etkin deger herkese, dokum yalniz delegasyona
  const pi = c.view().card.econ.inflation;
  for (const p of [c.tur, c.other, c.obs]) assert.equal(c.full(p).govs.TUR.econ.inflation, pi);
  assert.ok(c.full(c.tur).govs.TUR.why['econ.inflation'].links.some((l) => l.id === 'B72'));
  for (const p of [c.other, c.obs]) for (const k of ['why', 'money', 'last', 'model', 'shocks']) assert.equal(k in c.full(p).govs.TUR, false, k);
  assert.equal(c.full(c.tur).govs.GRC.why, undefined, 'baska ulkenin grevi nedeniyle okunmaz');
});

test('hazir guncelleme: olaylar yayinla ayni islemde baslar; silinen hedef atlanip sayilir ve yayini durdurmaz; duzenleme ve dogrulama', () => {
  const c = scene();
  const { s } = c;
  c.act('layer:create', { layer: { name: 'Harita' } });
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: s.layers[0].id, title: 'Kuzey', geometry: SQ } }).data.item.id;
  const save = (p) => c.act('prepared:save', { title: 'a', text: 'Bülten', visibility: { mode: 'public' }, ...p }).data.prepared;
  for (const crises of [[{ kind: 'x', size: 1 }], [{ kind: 'coup', size: 1, targets: [] }], Array(6).fill({ kind: 'oil', size: 1 }), 'oil', [{ kind: 'oil', size: 1, targets: ['QQQ'] }]]) assert.throws(() => save({ crises }));
  const p = save({ crises: [{ kind: 'oil', size: 2, targets: ['TUR', st] }, { kind: 'aid', size: 1, targets: ['GRC'] }, { kind: 'strike', size: 1, targets: [st] }] });
  c.act('item:delete', { id: st });
  // duran paket duzenlenebilir: artik olmayan hedef reddedilmez
  const q = c.act('prepared:update', { id: p.id, crises: p.crises.slice(0, 3), title: 'b' }).data.prepared;
  assert.equal(q.crises.length, 3);
  const cash = s.govs.GRC.econ.budget;
  const r = c.act('prepared:publish', { id: q.id, ifUpdatedAt: q.updatedAt });
  assert.deepEqual(r.data.crises.started.map((x) => [x.kind, x.n]), [['oil', 1], ['aid', 1]]);
  assert.deepEqual([r.data.crises.skipped, r.data.crises.failed], [[st], [{ kind: 'strike', why: 'card' }]]);
  assert.deepEqual([kinds(c), s.settings.crises[0].targets], [['oil'], ['TUR']]);
  assert.ok(s.govs.GRC.econ.budget > cash);
  assert.ok(!ser(s.bulletins).includes('crises'));
  const z = save({ crises: [{ kind: 'boom', size: 1 }] });
  assert.equal('crises' in c.act('prepared:update', { id: z.id, crises: null }).data.prepared, false);
  assert.equal('crises' in save({ crises: [] }), false);
});

test('silinen devlet hedeften cikar (baska hedefi yoksa olay biter) ve geri al birlikte getirir; haritada gizli ulke sayilmaz', () => {
  const c = scene();
  const { s } = c;
  c.act('layer:create', { layer: { name: 'Harita' } });
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: s.layers[0].id, title: 'Kuzey', geometry: SQ } }).data.item.id;
  country('middle', { c, id: st, cur: 'USD', perUsd: 1 });
  c.start('strike', 2, [st]);
  c.start('epidemic', 2, [st, 'TUR']);
  const was = c.snap();
  c.act('item:delete', { id: st });
  assert.deepEqual(s.settings.crises.map((x) => [x.kind, x.targets]), [['epidemic', ['TUR']]]);
  c.undo();
  assert.equal(c.snap(), was);
  c.start('oil', 3);
  assert.equal(worldInputs(s).of('SYR').crises.list.length, 1);
  c.act('country:update', { code: 'SYR', patch: { hidden: true } });
  assert.equal(worldInputs(s).of('SYR').crises, undefined);
  assert.throws(() => c.start('strike', 1, ['SYR']), /kurulmamış/);
});

test('toprak devri: suren olayin gecici payi iki ulkenin tabanina yazilmaz; butun toprak yeni devlete gecince hedef de gecer', () => {
  const build = (event) => {
    const c = scene();
    if (event) c.start('oil', 3, ['TUR']);
    c.act('gov:share', { from: 'TUR', into: 'SYR', share: 0.3, items: [] });
    if (event) c.act('gov:crisis', { end: c.s.settings.crises[0].id });
    return c;
  };
  const [a, b] = [build(true), build(false)];
  for (const id of ['TUR', 'SYR']) for (const k of ['exports', 'imports', 'gdp', 'inflation', 'gdpGrowth']) assert.ok(Math.abs(a.s.govs[id].econ[k] - b.s.govs[id].econ[k]) <= Math.abs(b.s.govs[id].econ[k]) * 1e-6, `${id} ${k}`);
  const c = scene();
  c.act('layer:create', { layer: { name: 'Harita' } });
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: c.s.layers[0].id, title: 'Kuzey', geometry: SQ } }).data.item.id;
  c.start('strike', 2, ['TUR']);
  c.act('country:update', { code: 'TUR', patch: { hidden: true } });
  c.act('gov:share', { from: 'TUR', into: st, share: 1, items: [], whole: true, born: true });
  assert.deepEqual(c.s.settings.crises[0].targets, [st]);
});

test('yukleme yollari: oturum dosyasi bayt bayt ayni; proje, tarihli sablon, kayit noktasi, yedek ve oynatici tasir; tarihsiz sablonda olay kapanir', () => {
  const c = scene();
  const { s } = c;
  c.start('oil', 3);
  c.start('epidemic', 2, ['TUR', 'GRC']);
  c.act('prepared:save', { title: 'a', text: 'b', crises: [{ kind: 'route', size: 3, targets: ['TUR'] }] });
  const list = s.settings.crises;
  const text = ser(s);
  assert.equal(ser(upgradeSession(JSON.parse(text), (m) => assert.fail(m))), text);
  const project = sessionFromProject(JSON.parse(ser({ format: PROJECT_FORMAT, version: 1, ...s })));
  assert.deepEqual([project.settings.crises, project.prepared[0].crises], [list, s.prepared[0].crises]);
  for (const withDates of [true, false]) {
    const fresh = sessionFromTemplate(JSON.parse(ser(templateFromSession(s, { withDates }).doc)), { name: 'Yeni', admin: c.admin });
    assert.deepEqual(fresh.settings.crises, withDates ? list : undefined);
    assert.deepEqual(fresh.prepared[0].crises, s.prepared[0].crises);
  }
  const data = JSON.parse(ser(roundContent(s)));
  c.act('snapshot:create', { name: 'Once' });
  const wipe = () => { for (const x of s.settings.crises || []) c.act('gov:crisis', { end: x.id }); };
  wipe();
  c.act('snapshot:restore', { id: s.snapshots.at(-1).id });
  assert.deepEqual(s.settings.crises, list);
  const id = '20261216-101010-000';
  const restore = (d) => c.act('backup:restore', { id }, { backup: { id, createdAt: 1, data: d } });
  restore({ ...data, crises: [] });
  assert.equal(s.settings.crises, undefined, 'o gun olay yoktu');
  restore(data);
  assert.deepEqual(s.settings.crises, list);
  const { crises: _c, ...old } = data; // eslint-disable-line no-unused-vars
  restore(old);
  assert.deepEqual(s.settings.crises, list, 'eski kayitta bugunku kalir');
  const live = buildFullState(s);
  assert.equal(composeRoundState(live, { ...data, crises: [] }).session.settings.crises, undefined);
  assert.equal('crises' in publicRoundView(live, data).session.settings, false);
});

test('eski kayit: olayi olmayan komitede ne dosya ne motor girdisi ne de hesap degisir', () => {
  const c = scene();
  const text = ser(c.s);
  assert.ok(!text.includes('crises'));
  assert.equal(ser(upgradeSession(JSON.parse(text), (m) => assert.fail(m))), text);
  assert.equal('crises' in worldInputs(c.s).of('TUR'), false);
  const s0 = newSessionData({ name: 'Bos', admin: c.admin });
  assert.equal('crises' in s0.settings, false);
});

test('yari dolu eski komite: v41 oncesi bagli kart (ordu capasi yok), kapali kart, tesis ve delegasyon; olay yalniz bagli karti oynatir, yamalar taze durumla ayni', () => {
  const c = scene();
  const { s } = c;
  c.act('layer:create', { layer: { name: 'Harita' } });
  c.act('item:create', { item: { type: 'marker', layerId: s.layers[0].id, title: 'Saha', geometry: { type: 'Point', coordinates: [35, 39] }, visibility: { mode: 'admin' }, economy: { kind: 'oil', owner: 'TUR', income: s.govs.TUR.econ.gdp / 400 } } });
  c.act('gov:model', { id: 'GRC', action: 'off' });
  c.act('gov:update', { id: 'IRQ', patch: { welfare: { stability: 'low' }, notes: 'eski' } });
  const { army: _a, ...anc } = s.govs.TUR.model.anc; // eslint-disable-line no-unused-vars
  s.govs = { ...s.govs, TUR: { ...s.govs.TUR, model: { ...s.govs.TUR.model, anc } } };
  const was = ['GRC', 'IRQ'].map((id) => ser(c.view(id).card));
  const pi = c.view().card.econ.inflation;
  const r = c.start('food', 3); // yama tutarliligini scene denetler
  assert.equal(r.data.started[0].n, 2, 'TUR ve SYR');
  assert.ok(c.view().card.econ.inflation > pi + 1 && c.full(c.other).govs.TUR.econ.inflation === c.view().card.econ.inflation);
  assert.deepEqual(['GRC', 'IRQ'].map((id) => ser(c.view(id).card)), was);
  c.start('oil', 2);
  c.act('session:update', { patch: { settings: { gameDate: '2026-05-01' } } });
  c.act('gov:crisis', { end: s.settings.crises[0].id });
  c.undo();
  assert.deepEqual(kinds(c), ['food', 'oil']);
});

// ---------------------------------------------------------------- rastgele

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

test('rastgele: olaylar, tarih, kasa, yeni denge, secim, toprak ve geri al karisik; her adim birebir geri doner, sayilar sonlu, yamalar taze durumla ayni', () => {
  const KIND = ['oil', 'food', 'epidemic', 'recession', 'strike', 'route', 'disaster', 'coup', 'currency', 'exodus', 'aid', 'boom'];
  const PICK = new Set(['strike', 'route', 'disaster', 'coup', 'currency', 'exodus', 'aid']);
  for (let seed = 1; seed <= 6; seed++) {
    const r = rng(seed);
    const one = (a) => a[Math.floor(r() * a.length)];
    const c = scene();
    const ids = ['TUR', 'SYR', 'GRC'];
    const addDays = (d, n) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
    const starts = () => Array.from({ length: 1 + Math.floor(r() * 3) }, () => { const kind = one(KIND); return { kind, size: 1 + Math.floor(r() * 3), targets: kind === 'recession' || (!PICK.has(kind) && r() < 0.5) ? [] : [...new Set([one(ids), one(ids)])] }; });
    const moves = [
      () => c.act('gov:crisis', { start: starts() }), () => c.act('gov:crisis', { start: starts() }),
      () => { const l = c.s.settings.crises; if (l) c.act('gov:crisis', { end: one(l).id }); },
      () => c.act('session:update', { patch: { settings: { gameDate: addDays(c.s.settings.gameDate, 1 + Math.floor(r() * 90)) } } }),
      () => c.act('session:update', { patch: { settings: { gameDate: addDays(c.s.settings.gameDate, -5) } }, fromHere: r() < 0.5 }),
      () => c.act('gov:ledger', { id: one(ids), amount: 1000 }),
      () => c.act('gov:model', { id: one(ids), action: 'rebase' }),
      () => c.act('gov:politics', { id: one(ids), event: one(['election', 'fell']) }),
      () => c.act('gov:share', { from: one(ids), into: one(ids), share: 0.05, items: [] }),
    ];
    for (let i = 0; i < 40; i++) {
      const was = c.snap();
      const rev = c.s.rev;
      try { one(moves)(); } catch (e) { if (typeof e.messageEn !== 'string') throw e; assert.equal(c.snap(), was); continue; }
      if (c.s.rev === rev) continue;
      const now = c.snap();
      c.undo();
      assert.equal(c.snap(), was, `tohum ${seed}/${i}: geri al`);
      c.redo();
      assert.equal(c.snap(), now, `tohum ${seed}/${i}: ileri al`);
    }
    const W = worldInputs(c.s);
    for (const id of ids) {
      const v = econView({ ...c.s.govs[id], id }, { fx: c.s.settings.fx, gameDate: c.s.settings.gameDate, world: W.of(id) });
      JSON.stringify([v.card, v.calc, v.money], (k, x) => { if (typeof x === 'number') assert.ok(Number.isFinite(x), `tohum ${seed} ${id} ${k}`); return x; });
    }
    const text = ser(c.s);
    assert.equal(ser(upgradeSession(JSON.parse(text), (m) => assert.fail(m))), text, `tohum ${seed}: ac-kaydet`);
  }
});
