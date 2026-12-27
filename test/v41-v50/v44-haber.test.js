// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 2.3 ve 2.4: haberin kaynagi, catisma haberinde yer adi,
// kronolojide toprak, anlasma, secim ve hazir olay satirlari. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { country, army, unit } from '../yardimcilar/v41-ortak.js';
import { applyOp, makeProfile, LOG_MAX } from '../../server/ops.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { captureState, parsePlaces, buildFullState, computeViewerPatches } from '../../server/realtime.js';
import { collectChronicle, writeChronicle } from '../../server/chronicle.js';
import { sessionFromProject, PROJECT_FORMAT } from '../../server/routes.js';
import { trimLog, cleanMark } from '../../server/chronicle-log.js';
import { viewOfBulletin, filterStateFor } from '../../shared/visibility.js';
import { normalizeBulletin, BULLETIN_SOURCES } from '../../shared/bulletins.js';
import { normalizePrepared } from '../../shared/prepared.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';
import { civilianEstimate, newsText, nearestPlace } from '../../shared/civil.js';
import { simulateBattle } from '../../shared/combat.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const PUB = { mode: 'public' };
const ADM = { mode: 'admin' };
const SQ = (x) => ({ type: 'Polygon', coordinates: [[[x, 30], [x + 2, 30], [x + 2, 32], [x, 32], [x, 30]]] });
const places = parsePlaces(JSON.parse(readFileSync(new URL('../../public/data/places.json', import.meta.url), 'utf8')));
const civil = { civilianEstimate, newsText, nearestPlace, places };

function scene() {
  const c = country('middle');
  const { s } = c;
  country('fragile', { c, id: 'SYR' });
  const history = createHistory();
  let clock = 1_000_000;
  const tab = 'sekme_masa_00000001';
  const act = (kind, payload = {}, ctx = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, c.admin, { kind, ...payload }, kind.startsWith('history:') ? { history: history.forTab(s, c.admin, tab) } : ctx);
    history.record(s, { profile: c.admin, tab, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  const rows = (scope, lang = 'tr') => collectChronicle(s, { scope, lang }).events.map((e) => `${e.kind}|${e.text}`);
  return { ...c, s, act, rows, undo: () => act('history:undo'), redo: () => act('history:redo') };
}

test('kaynak: istege bagli; secilmeyen bultenin bicimi eskisiyle ayni; gecersizi reddedilir; delege yalniz gordugu bultende okur', () => {
  const { act } = scene();
  const plain = act('bulletin:add', { text: 'Düz', visibility: PUB }).data.bulletin;
  assert.deepEqual(Object.keys(plain), ['id', 'text', 'createdAt', 'updatedAt', 'visibility']);
  for (const x of ['radyo', 5, {}]) assert.throws(() => act('bulletin:add', { text: 'a', source: x }), /kaynağı/);
  const b = act('bulletin:add', { text: 'Haber', visibility: PUB, source: 'press' }).data.bulletin;
  assert.equal(b.source, 'press');
  const viewer = makeProfile({ username: 'd', displayName: 'd', role: 'delegate', passHash: HASH });
  assert.equal(viewOfBulletin(viewer, b).source, 'press');
  assert.equal('source' in viewOfBulletin(viewer, plain), false);
  assert.equal(viewOfBulletin(viewer, { ...b, visibility: ADM }), null);
  const same = act('bulletin:update', { id: b.id, text: 'Haber' });
  assert.equal(same.readOnly, true, 'kaynak verilmezse dokunulmaz');
  const leak = act('bulletin:update', { id: b.id, source: 'leak' }).data.bulletin;
  assert.equal(leak.source, 'leak');
  assert.equal(leak.updatedAt, b.updatedAt, '"düzenlendi" yazmaz');
  assert.equal('source' in act('bulletin:update', { id: b.id, source: null }).data.bulletin, false);
  for (const x of BULLETIN_SOURCES) assert.equal(normalizeBulletin({ ...b, source: x.key }).source, x.key);
  assert.equal('source' in normalizeBulletin({ ...b, source: 'bozuk' }), false);
});

test('kaynak hazir guncellemeden bultene gecer', () => {
  const { act } = scene();
  const p = act('prepared:save', { text: 'Yarın', visibility: PUB, source: 'un' }).data.prepared;
  assert.equal(normalizePrepared([p])[0].source, 'un');
  assert.deepEqual(normalizePrepared([p])[0], p, 'diskteki bicim ayni');
  const q = act('prepared:update', { id: p.id, source: 'leak' }).data.prepared;
  assert.equal(act('prepared:publish', { id: q.id, ifUpdatedAt: q.updatedAt }).data.bulletin.source, 'leak');
});

// Iki ordu: savunan Halep'in 30 km kuzeyinde (kirda), saldiran daha kuzeyde
function battle(visB, { civilian = 0 } = {}) {
  const c = scene();
  const [a, b] = [army(c, 'TUR', 'Mavi'), army(c, 'SYR', 'Kızıl')];
  c.act('layer:update', { id: c.s.layers[0].id, patch: { visibility: PUB } });
  c.act('session:balance', { patch: { civilian } });
  const ia = unit(c, a, 5000, [37.15, 36.5], { visibility: ADM });
  const ib = unit(c, b, 3000, [37.15, 36.47], { visibility: visB });
  const r = c.act('battle:simulate', { sideA: [ia], sideB: [ib], postureA: 'attack', postureB: 'defend', rounds: 3, seed: 4, force: true }, { simulate: simulateBattle, civil }).data.battle;
  return { c, r };
}

test('catisma haberi: savunanin yeri herkese aciksa en yakin yerlesim yazar; degilse metne girmez, masaya ayri gelir', () => {
  const open = battle(PUB).r;
  assert.equal(open.news.near, undefined);
  const m = /arasında (.+) yakınlarında çatışma/.exec(open.news.tr);
  assert.ok(m, open.news.tr);
  assert.match(open.news.en, /near .+\./);
  const hidden = battle(ADM).r;
  assert.equal(hidden.news.near.tr, m[1]);
  assert.ok(!hidden.news.tr.includes(m[1]) && !hidden.news.en.includes(hidden.news.near.en), hidden.news.tr);
  assert.match(hidden.news.tr, /arasında çatışma\./);
  // sivil kayipli haber sivil kaybin yerini yazar: savunan gizliyse masa uyarilir, aciksa isaret yok
  const loss = battle(ADM, { civilian: 100 }).r;
  assert.ok(loss.civilians.length && loss.news.tr.includes(loss.civilians[0].place), loss.news.tr);
  assert.equal(loss.news.near.said, true);
  assert.equal(battle(PUB, { civilian: 100 }).r.news.near, undefined);
  // yerlesimden uzakta (col, deniz) yer yok; eski cagri (nearestPlace yok) eski metni verir
  assert.equal(nearestPlace([{ lat: -50, lng: -120 }], places), null);
  assert.equal(nearestPlace([{ lat: 39.93, lng: 32.86 }], places).place.name, 'Ankara');
  assert.equal(newsText({ report: hidden, civilians: [] }).tr, newsText({ report: hidden, civilians: [], place: null }).tr);
});

test('kronoloji: sinir, anlasma, secim ve olay; herkese acik dosyada yalniz bugun herkese acik olan', () => {
  const c = scene();
  const { s, act, rows, undo, redo } = c;
  // sinir: yayindaki geometri degisince; yalniz renk degisince satir yok; taslak yayina kadar yok
  act('country:update', { code: 'SYR', patch: { style: { fill: '#ff0000' }, visibility: PUB } });
  assert.deepEqual(rows('all'), []);
  act('country:update', { code: 'SYR', patch: { pending: { geometry: SQ(36) } } });
  assert.deepEqual(rows('all'), [], 'taslak yazilmaz');
  act('country:batch', { title: 'Toprak', steps: [{ kind: 'country:update', code: 'TUR', patch: { geometry: SQ(34), visibility: PUB } }, { kind: 'country:update', code: 'SYR', patch: { geometry: SQ(38) } }] });
  assert.deepEqual(rows('all'), ['land|Türkiye, Suriye']);
  assert.deepEqual(rows('public', 'en'), ['land|Turkey, Syria']);
  undo();
  assert.deepEqual(rows('all'), [], 'geri alinan satir yok');
  redo();
  assert.equal(rows('all').length, 1, 'ileri alinca doner');
  act('country:update', { code: 'TUR', patch: { visibility: ADM } });
  assert.deepEqual(rows('public'), [], 'gizlenen ulkenin sinir satiri herkese acik dosyada yok');
  assert.equal(rows('all').length, 1);

  // secim: olay metni; olaylar gizliyken herkese acik dosyada yok
  act('country:update', { code: 'TUR', patch: { visibility: PUB } });
  act('gov:update', { id: 'TUR', patch: { parties: [{ name: 'Gül Partisi', inGov: true }], visibility: PUB, secret: [] } });
  act('gov:politics', { id: 'TUR', event: 'election', rows: [{ i: 0, name: 'Gül Partisi', inGov: true }] });
  const vote = 'politics|Türkiye: Seçim: hükümette Gül Partisi';
  assert.ok(rows('all').includes(vote), rows('all').join('\n'));
  const pubGov = rows('public').includes(vote);
  act('gov:update', { id: 'TUR', patch: { secret: ['events'] } });
  assert.ok(!rows('public').some((x) => x.startsWith('politics')), 'olaylar gizli');
  act('gov:update', { id: 'TUR', patch: { secret: [] } });
  assert.equal(pubGov, true, 'herkese acik kartta gorunur');

  // hazir olay: yalniz arsivde
  act('gov:crisis', { start: [{ kind: 'oil', size: 3, targets: ['TUR'] }, { kind: 'recession', size: 1 }] });
  assert.ok(rows('all').includes('crisis|Petrol şoku (Ağır): Türkiye; Küresel durgunluk (Hafif): bütün ülkeler'), rows('all').join('\n'));
  assert.ok(!rows('public').some((x) => x.startsWith('crisis')));

  // anlasma: gorunurluk bulten gibi; biten anlasmanin ikinci satiri
  const p = act('pact:sign', { type: 'sanction', sides: ['TUR'], targets: ['SYR'], text: 'Metin', visibility: ADM }).data.pact;
  assert.ok(rows('all').includes('pact|Yaptırım: Türkiye → Suriye'));
  assert.ok(!rows('public').some((x) => x.startsWith('pact')));
  act('pact:update', { id: p.id, visibility: PUB });
  act('pact:end', { id: p.id });
  assert.deepEqual(rows('public').filter((x) => x.startsWith('pact')), ['pact|Yaptırım: Türkiye → Suriye', 'pactEnd|Yaptırım: Türkiye → Suriye']);
  const all = collectChronicle(s, { scope: 'all' });
  assert.ok(all.events.every((e) => Number.isFinite(e.at)), 'hepsinin zamani gunlukten');
  assert.equal(JSON.stringify(collectChronicle(s, { scope: 'public' }).events).includes('allowedProfiles'), false);

  // proje dosyasi izi tasir
  const back = sessionFromProject({ format: PROJECT_FORMAT, version: 1, session: { name: 'x' }, ...JSON.parse(JSON.stringify(s)) });
  assert.ok(back.log.some((e) => e.mark && e.mark.land) && back.log.some((e) => e.mark && e.mark.tr));
});

test('kronoloji dosyasi: yeni satirlar kacisli yazilir; olay yokken dosya eskisiyle ayni', async () => {
  const { s, act } = scene();
  const out = async (scope) => {
    let html = '';
    const res = { write: (x) => { html += x; return true; }, on() {}, off() {} };
    await writeChronicle(res, collectChronicle(s, { scope }), { scope, lang: 'tr', tz: 'UTC', media: false, now: 1, sid: s.id, store: null, limits: { mediaBytes: 1e6, imageBytes: 1e6 } });
    return html;
  };
  const bare = await out('public');
  assert.ok(!bare.includes('Anlaşma, sınır') && !bare.includes('class="event"'));
  act('bulletin:add', { text: 'Haber', visibility: PUB, source: 'press' });
  act('pact:sign', { type: 'resolution', sides: [], text: '<b>Karar</b>', visibility: PUB, end: '2026-04-01' });
  const html = await out('public');
  assert.match(html, /Gazete haberi/);
  assert.match(html, /class="event"/);
  assert.match(html, /&lt;b&gt;Karar/);
  assert.match(html, /Bitiş: 01\/04\/2026/);
  assert.match(html, /Herkese açık anlaşmalar/);
});

test('gunluk dolunca kronolojinin kayitlari en son atilir; iz temizligi', () => {
  const log = Array.from({ length: LOG_MAX + 20 }, (_, i) => ({ t: i, action: 'item:update', ...(i < 5 ? { mark: { land: ['TUR'] } } : {}) }));
  trimLog(log, LOG_MAX);
  assert.equal(log.length, LOG_MAX);
  assert.equal(log.filter((e) => e.mark).length, 5);
  assert.equal(log[5].t, 25);
  const full = Array.from({ length: 12 }, (_, i) => ({ t: i, mark: { land: ['TUR'] } }));
  trimLog(full, 10);
  assert.equal(full[0].t, 2, 'hepsi isaretliyse en eskisi');
  assert.equal(cleanMark({ land: ['<x>'] }), null);
  assert.deepEqual(cleanMark({ land: ['TUR', 7], d: 'x', off: true }), { land: ['TUR'] });
  assert.deepEqual(cleanMark({ land: ['TUR'], off: 2 }), { land: ['TUR'], off: 2 });
});

test('kendi tarafi: delege kendi birliginde "ours" okur; baska tarafin ikonunda iz yok; giris baglaninca yama taze durumla ayni', () => {
  const c = scene();
  const { s } = c;
  const mk = (username, role = 'delegate') => makeProfile({ username, displayName: username, role, passHash: HASH });
  const [d1, d2, obs] = [mk('bir'), mk('iki'), mk('basin', 'observer')];
  s.profiles.push(d1, d2, obs);
  const [a, b] = [army(c, 'TUR', 'Mavi'), army(c, 'SYR', 'Kızıl')];
  c.act('layer:update', { id: s.layers[0].id, patch: { visibility: PUB } });
  const [ia, ib] = [unit(c, a, 10), unit(c, b, 10, [37, 37])];
  const full = (p) => filterStateFor(buildFullState(s), p);
  const seen = (p) => full(p).items.filter((it) => it.ours).map((it) => it.id);
  assert.deepEqual([d1, d2, obs].map(seen), [[], [], []]);
  const was = new Map([d1, d2, obs].map((p) => [p.id, full(p)]));
  const st = captureState(s);
  const res = c.act('faction:update', { id: a, patch: { links: { add: { profiles: [d1.id] } } } });
  assert.equal(res.broad, false);
  const view = () => ({ rev: 0, palette: null, layers: null, commands: null, listOrder: null });
  const [pa, pb, po] = computeViewerPatches(s, st, res, [d1, d2, obs].map((p) => [p, view()]));
  assert.deepEqual(pa.items.upsert, full(d1).items.filter((it) => it.id === ia));
  for (const p of [pb, po]) assert.ok(!p || !p.items, 'oteki izleyiciye oge gitmez');
  assert.deepEqual([d1, d2, obs].map(seen), [[ia], [], []]);
  assert.deepEqual(full(d2).items, was.get(d2.id).items);
  assert.equal(JSON.stringify(full(d1).items).includes('factionId'), false);
  assert.ok(!('ours' in full(d1).items.find((it) => it.id === ib)));
});

test('kronoloji: ayni ulkede iki siyaset islemi geri alinip biri ileri alininca dogru satir doner; oteki masanin satirina dokunulmaz', () => {
  const c = scene();
  const two = makeProfile({ username: 'masa2', displayName: 'masa2', role: 'admin', passHash: HASH });
  c.s.profiles.push(two);
  const politics = () => c.rows('all').filter((x) => x.startsWith('politics'));
  c.act('gov:politics', { id: 'TUR', event: 'election' });
  const [election] = politics();
  c.act('gov:politics', { id: 'TUR', event: 'fell' });
  const both = politics();
  assert.equal(both.length, 2);
  c.undo();
  c.undo();
  assert.deepEqual(politics(), []);
  c.redo();
  assert.deepEqual(politics(), [election], 'ilk ileri alma secimi getirir, hukumetin dusmesini degil');
  c.redo();
  assert.deepEqual(politics(), both);
  // oteki masa ayni ulkede bir olay daha yazar; geri al kendi satirini kapatir
  applyOp(c.s, two, { kind: 'gov:politics', id: 'TUR', event: 'election' }, {});
  const mark = () => c.s.log.filter((e) => e.by === two.id && e.mark).map((e) => !!e.mark.off);
  c.undo();
  assert.deepEqual(mark(), [false]);
});
