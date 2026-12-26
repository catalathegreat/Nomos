// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. SPEC-v48 B2: il aktarmayla butunuyle
// alinan ve ulke durumu hic olmayan ulkenin yaptirimi da kalan ulkeye gecer. Pencere bolumu (countries-share.js), planin kendisi
// (province-transfer-ui.js) ve gercek sunucu islemleri birlikte.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { ctx, field, setWorld, store, map, ui } from '../yardimcilar/v25-komutanlik-ortak.js';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { scene, union, copy, PUB } from '../yardimcilar/v46-toprak-ortak.js';
import { tieKey } from '../../shared/ties.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';

const PT = await import('../../public/js/province-transfer-ui.js');
const CS = await import('../../public/js/countries-share.js');
let core;
before(async () => {
  setWorld();
  (await import('../../public/js/render.js')).initRender(ctx());
  (await import('../../public/js/draw.js')).initDraw(ctx());
  core = await import('../../public/js/countries-core.js');
  try { core.initCountries({ ...ctx(), map }); } catch { /* L.canvas sahnede yok */ }
});

const NAMES = { SYR: 'Suriye', LBN: 'Lübnan', IRQ: 'Irak' };
const keys = (c) => (c.s.settings.ties || []).map((t) => `${tieKey(t)}${t.via ? ` <${t.via}>` : ''}`).sort();
const tie = (c, a, b, type = 'sanction') => c.act('gov:tie', { a, b, type });
const show = (c) => { const st = copy(buildFullState(c.s)); setWorld({ session: st.session, countries: st.countries, govs: st.govs, items: st.items, layers: st.layers }); };

// Masanin penceredeki adimlari: bolum sorulur, plan kurulur ve gonderilir. Doner: bolum
async function take(c, from, into, { off = false, send = true } = {}) {
  show(c);
  core.ctx.op = async (kind, payload) => c.act(kind, payload).data;
  const p = CS.sharePanel({ ui });
  const side = (id) => ({ kind: 'country', id, name: NAMES[id], geom: c.border(id) });
  const to = into === 'new' ? null : side(into);
  await p.set({ givers: from.map((id) => ({ side: side(id), piece: c.border(id), whole: true })), into: to, newName: to ? '' : 'Cezire' });
  if (off) { const box = field(p.node, 'share.on'); box.checked = false; fire(box, 'change'); }
  if (!send) return p;
  const land = [...from, ...(to ? [into] : [])].map((id) => c.border(id)).reduce(union);
  const res = { ok: true, area: 1, receiverGeom: land, moved: [], givers: from.map((id) => ({ key: `country:${id}`, geom: null, whole: true, area: 1 })) };
  const b = await PT.buildProvincePlan([`${from[0]}-1`], into === 'new' ? 'new' : `country:${into}`, res, 'Cezire', p.value());
  c.act('country:batch', { steps: copy(b.plan.steps), title: b.title, titleEn: b.titleEn });
  p.recv = b.recvRef;
  return p;
}
const publish = (c, ref) => c.act('publish:linked', { entityKind: ref.kind, id: ref.id, visibility: PUB });

test('B2: durumu olmayan ulke butunuyle alininca yaptirimi yayinla gecer; tek geri al; delege yayindan once hicbir sey okumaz', async () => {
  const c = scene({ countries: ['IRQ', 'IRN'] });
  for (const code of ['SYR', 'IRQ']) c.redraw(code, c.border(code));
  tie(c, 'SYR', 'IRN');
  tie(c, 'GRC', 'SYR');
  tie(c, 'SYR', 'IRQ'); // kendine yaptirim olmaz
  tie(c, 'SYR', 'LBN', 'trade'); // anlasma gecmez
  const was = keys(c);
  const p = await take(c, ['SYR'], 'IRQ');
  assert.match(p.node.textContent, /Suriye ülkesinin uyguladığı ve gördüğü yaptırımlar Irak ülkesinde sürer/);
  assert.match(p.node.textContent, /Suriye için ülke durumu yok: Irak bu toprağın resmi verisindeki nüfus ve GSYİH ile büyür/);
  assert.deepEqual(p.value().entries, [{ from: 'SYR', join: true }]);
  assert.deepEqual(keys(c), was, 'taslakta degismez');
  const seen = JSON.stringify(filterStateFor(buildFullState(c.s), c.syr));
  assert.equal(/govInto|"via"/.test(seen) || seen.includes('"a":"GRC","b":"IRQ"'), false, 'birlesme yayindan once okunmaz');
  const raw = copy(c.s.settings);
  const people = c.people('IRQ');
  publish(c, p.recv);
  assert.equal(c.s.countries.SYR.hidden, true);
  assert.deepEqual(keys(c), [...was, 'sanction|GRC|IRQ <SYR>', 'sanction|IRQ|IRN <SYR>'].sort());
  assert.ok(c.people('IRQ') > people * 1.3, 'topragin resmi nufusu bugunku gibi gelir');
  const after = filterStateFor(buildFullState(c.s), c.syr).session.settings.ties;
  assert.ok(after.some((t) => t.a === 'IRQ' && t.b === 'IRN') && after.every((t) => !('via' in t)));
  c.undo();
  assert.deepEqual(copy(c.s.settings), raw, 'tek geri al');
  assert.equal(c.people('IRQ'), people);
});

test('B2: kutu kapaliysa ne yaptirim ne nufus gecer', async () => {
  const c = scene({ countries: ['IRQ', 'IRN'] });
  tie(c, 'SYR', 'IRN');
  const people = c.people('IRQ');
  const p = await take(c, ['SYR'], 'IRQ', { off: true });
  publish(c, p.recv);
  assert.equal(c.s.countries.SYR.hidden, true);
  assert.deepEqual(keys(c), ['sanction|SYR|IRN']);
  assert.equal(c.people('IRQ'), people);
});

test('B2: coklu pencere: durumlu ve durumsuz ulkeler birlikte alininca hepsinin yaptirimi gecer, ayni yaptirim tek kalir', async () => {
  for (const cards of [['IRQ', 'IRN', 'LBN'], ['IRQ', 'IRN'], ['IRN'], []]) {
    const c = scene({ countries: cards });
    tie(c, 'SYR', 'IRN');
    tie(c, 'LBN', 'IRN');
    tie(c, 'GRC', 'LBN');
    tie(c, 'SYR', 'LBN'); // ikisi de alinir: kendine yaptirim olmaz
    const live = () => (c.s.settings.ties || []).filter((x) => [x.a, x.b].every((id) => !(c.s.countries[id] || {}).hidden)).map(tieKey).sort(); // haritada olmayan ulkenin bagi uyur
    const raw = copy(c.s.settings);
    const p = await take(c, ['SYR', 'LBN'], 'IRQ');
    assert.match(p.node.textContent, /Suriye, Lübnan ülkelerinin uyguladığı ve gördüğü yaptırımlar Irak ülkesinde sürer/, cards.join());
    publish(c, p.recv);
    assert.deepEqual(live(), ['sanction|GRC|IRQ', 'sanction|IRQ|IRN'], `durumu olanlar: ${cards.join() || 'hic yok'}`);
    c.undo();
    assert.deepEqual(copy(c.s.settings), raw);
  }
});

test('B2: yeni ulke iki ulkenin butun illeriyle kurulunca ikisinin de yaptirimi gecer; kutu kapaliysa hicbiri', async () => {
  for (const cards of [['SYR', 'LBN', 'IRN'], ['SYR', 'IRN'], ['LBN', 'IRN'], ['IRN'], []]) {
    const c = scene({ countries: cards });
    tie(c, 'SYR', 'IRN');
    tie(c, 'GRC', 'LBN');
    const raw = copy(c.s.settings);
    const p = await take(c, ['SYR', 'LBN'], 'new');
    assert.match(p.node.textContent, /Suriye, Lübnan ülkelerinin uyguladığı ve gördüğü yaptırımlar Cezire ülkesinde sürer/);
    publish(c, p.recv);
    const now = (c.s.settings.ties || []).map(tieKey);
    for (const k of [`sanction|${p.recv.id}|IRN`, `sanction|GRC|${p.recv.id}`]) assert.ok(now.includes(k), `durumu olanlar: ${cards.join() || 'hic yok'}; ${k}`);
    c.undo();
    assert.deepEqual(copy(c.s.settings), raw);
    c.undo();
    const off = await take(c, ['SYR', 'LBN'], 'new', { off: true });
    publish(c, off.recv);
    assert.deepEqual(copy(c.s.settings), raw, `kutu kapali: ${cards.join()}`);
  }
});

test('B2: taslaktan sonra konan yaptirim da yayinla gecer; masa kutuyu kapattiysa ya da toprak bolunduyse gecmez', async () => {
  const c = scene({ countries: ['IRQ', 'IRN'] });
  const p = await take(c, ['SYR'], 'IRQ');
  assert.equal(p.value(), null, 'taslak aninda yaptirim yok');
  tie(c, 'SYR', 'IRN');
  publish(c, p.recv);
  assert.deepEqual(keys(c), ['sanction|IRQ|IRN <SYR>', 'sanction|SYR|IRN']);
  c.undo();
  assert.deepEqual(keys(c), ['sanction|SYR|IRN']);
  // ulke haritadan kalkti, topragi kimseye gecmedi
  c.act('country:batch', { steps: [{ kind: 'country:update', code: 'SYR', patch: { hidden: true, visibility: PUB } }] });
  assert.deepEqual(keys(c), ['sanction|SYR|IRN']);
});

test('B2: yeni ulke durumsuz ulkenin butun illeriyle kurulunca yaptirim ona gecer', async () => {
  const c = scene({ countries: ['IRQ', 'IRN'] });
  tie(c, 'SYR', 'IRN');
  const p = await take(c, ['SYR'], 'new');
  assert.match(p.node.textContent, /yaptırımlar Cezire ülkesinde sürer/);
  publish(c, p.recv);
  assert.ok(c.s.govs[p.recv.id], 'yeni ulke durumuyla dogar');
  assert.deepEqual(keys(c), [`sanction|${p.recv.id}|IRN <SYR>`, 'sanction|SYR|IRN'].sort());
  // gizli yeni ulkenin bagi delegeye gitmez
  c.act('item:update', { id: p.recv.id, patch: { visibility: { mode: 'admin' } } });
  assert.equal(JSON.stringify(filterStateFor(buildFullState(c.s), c.syr)).includes(p.recv.id), false);
});

test('B2: durumsuz yeni ulke (bolge) butunuyle alininca yaptirimi silinmeden once gecer; yaptirimi olmayanda pencere eskisi gibi', async () => {
  const c = scene({ countries: ['IRQ', 'IRN'] });
  const plain = await take(c, ['SYR'], 'IRQ', { send: false });
  assert.equal(plain.value(), null);
  assert.equal(field(plain.node, 'share.on').parentNode.hidden, true, 'kutu cizilmez');
  assert.doesNotMatch(plain.node.textContent, /yaptırım/);
  const CD = await import('../../public/js/countries-draft.js');
  const id = c.state({ type: 'Polygon', coordinates: [[[-30, 30], [-29, 30], [-29, 31], [-30, 31], [-30, 30]]] });
  assert.equal(c.s.govs[id], undefined);
  tie(c, id, 'IRN');
  show(c);
  const p = CS.sharePanel({ ui });
  core.ctx.op = async (kind, payload) => c.act(kind, payload).data;
  await p.set({ givers: [{ side: { kind: 'item', id, name: 'Ada', item: store.rawItem(id) }, piece: store.rawItem(id).geometry, whole: true }], into: { kind: 'country', id: 'IRQ', name: 'Irak' } });
  const plan = CD.newPlan();
  CD.planItemDelete(plan, id);
  CS.planShares(plan, p.value(), { kind: 'country', id: 'IRQ' });
  assert.deepEqual(plan.steps.map((x) => x.kind), ['gov:join', 'item:delete']);
  c.act('country:batch', { steps: copy(plan.steps) });
  assert.deepEqual(keys(c).filter((k) => k.includes('IRQ')), [`sanction|IRQ|IRN <${id}>`]);
});
