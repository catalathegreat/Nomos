// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. SPEC-v48 kollarinin birlikte sinamasi: durumu
// olmayan ya da GSYIH'si girilmemis ulkenin butunuyle alinmasi (B ve C), esir defterindeki eski tek dilli ad (A ve B).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ctx, map, setWorld, store, ui } from '../yardimcilar/v25-komutanlik-ortak.js';
import { union, scene, PUB } from '../yardimcilar/v46-toprak-ortak.js';
import { buildFullState } from '../../server/realtime.js';
import { prisonerHomes } from '../../shared/prisoners.js';
import { conv } from '../../shared/fx.js';
await import('../../public/js/icons.js'); // ikon adlarini kaydeder
setWorld();
(await import('../../public/js/render.js')).initRender(ctx());
(await import('../../public/js/draw.js')).initDraw(ctx());
const CS = await import('../../public/js/countries-share.js');
const core = await import('../../public/js/countries-core.js');
try { core.initCountries({ ...ctx(), map }); } catch { /* L.canvas sahnede yok */ }

const LV = ['none', 'inadequate', 'low', 'moderate', 'high', 'veryHigh'];
const copy = (x) => JSON.parse(JSON.stringify(x));
const take = (c, from, into) => c.act('country:batch', { steps: [
  { kind: 'country:update', code: into, patch: { geometry: union(c.border(into), c.border(from)), visibility: PUB } },
  { kind: 'country:update', code: from, patch: { hidden: true, visibility: PUB } }] });
const date = (c, gameDate) => c.act('session:update', { patch: { settings: { gameDate } } });

test('durumu olmayan ulke butunuyle alininca borcu yeni borc sayilmaz: yuk ve istikrar, ulke durumu varken ve alanin GSYIH\'si girilmemisken oldugu gibi', () => {
  const run = (cards, bare) => {
    const c = scene({ countries: cards, fill: true });
    if (bare) c.act('gov:update', { id: 'SYR', set: { 'econ.gdp': null } });
    const was = c.view('SYR');
    const raw = copy(c.s.govs);
    take(c, 'LBN', 'SYR');
    const now = c.view('SYR');
    assert.ok(now.calc.totalDebt > was.calc.totalDebt * 1.5, 'borc gelir');
    const { debtRef } = c.s.govs.SYR.model;
    date(c, '2026-07-01');
    const later = c.view('SYR');
    const out = { load: [was, now, later].map((v) => Math.round(v.calc.debtLoad || 0)), drop: LV.indexOf(was.card.welfare.stability) - LV.indexOf(later.card.welfare.stability), debtRef };
    c.undo();
    c.undo();
    assert.deepEqual(copy(c.s.govs), raw, 'geri al');
    return out;
  };
  const twin = run(['SYR', 'LBN'], false);
  const none = run(['SYR'], false);
  assert.deepEqual([twin.load, twin.drop], [[0, 0, 0], 0]);
  assert.deepEqual([none.load, none.drop], [[0, 0, 0], 0]);
  assert.ok(Math.abs(none.debtRef - twin.debtRef) < 0.01 * twin.debtRef, `alisilmis borc ayni: ${none.debtRef} ${twin.debtRef}`);
  assert.deepEqual(run(['SYR'], true).load, [0, 0, 0]);
});

test('GSYIH\'si, geliri ve gideri girilmemis ulkenin sonradan aldigi borc, butun topragiyla yeni ulke kurulunca da durur', () => {
  for (const bare of [false, true]) {
    const c = scene({ countries: ['SYR', 'IRN'] }); // hazir tip kapali: kasa, gelir ve gider bos
    if (bare) c.act('gov:update', { id: 'SYR', set: { 'econ.gdp': null } });
    c.act('gov:pay', { from: 'SYR', to: 'IRN', amount: 1e9, cur: 'USD', mode: 'grant' }); // kasasi bos: borca yazilir
    const owed = c.view('SYR').calc.totalDebt;
    const { raised } = c.s.govs.SYR.model;
    assert.ok(Math.abs(raised - conv(1e9, 'USD', 'SYP', c.s.settings.fx)) < 1);
    const raw = copy(c.s.govs);
    const id = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: c.layer, title: 'Cezire', geometry: c.border('SYR'), visibility: { mode: 'admin' } } }).data.item.id;
    c.act('country:batch', { steps: [{ kind: 'country:update', code: 'SYR', patch: { hidden: true, visibility: PUB } }, { kind: 'item:update', id, patch: { visibility: PUB } }] });
    assert.equal(c.s.govs[id].model.raised, raised, bare ? 'GSYIH girilmemis' : 'GSYIH girilmis');
    assert.ok(Math.abs(c.view(id).calc.totalDebt - owed) < 2);
    c.undo();
    c.undo();
    assert.deepEqual(copy(c.s.govs), raw);
  }
});

test('eski kayittan teslim alinan birligin adi esir defterinde de iki dilli okunur; kayit degismez', () => {
  const unit = { id: 'i1', type: 'marker', title: 'Çekili Topçu', titleEn: '', icon: { key: 'zm:artillery' }, geometry: { type: 'Point', coordinates: [35, 39] }, factionId: 'f_b', forces: [{ typeId: 'u1', count: 40 }] };
  const own = { ...unit, id: 'i2', title: 'Doğu Bataryası' };
  const a = { id: 'f_a', name: 'Kuzey', held: [{ factionId: 'f_b', count: 80, units: [unit, own] }] };
  const b = { id: 'f_b', name: 'Güney' };
  const raw = copy(a);
  const me = { id: 'p', role: 'admin' };
  const names = () => prisonerHomes(store.raw, 'f_a', 'f_b').map((h) => [h.item.title, h.item.titleEn]);
  const want = [['Çekili Topçu', 'Towed artillery'], ['Doğu Bataryası', '']];
  store.setState({ session: { id: 's', settings: {} }, me, profiles: [me], items: [], factions: [a, b], unitTypes: [{ id: 'u1', name: 'Obüs', category: 'artillery' }] });
  assert.deepEqual(names(), want, 'tam durum');
  assert.equal(store.raw.factions[1], b, 'defteri olmayan taraf ayni nesne');
  store.applyPatch({ factions: { upsert: [{ ...a, name: 'Kuzey 2' }] } });
  assert.deepEqual(names(), want, 'yama');
  assert.deepEqual(a, raw);
});

test('il aktar penceresi: alanin kartinda GSYIH bossa yazdigi, yayindan sonraki kartla ayni', async () => {
  const NAMES = { SYR: 'Suriye', LBN: 'Lübnan', IRQ: 'Irak' };
  const run = async (cards, from) => {
    const c = scene({ countries: cards, fill: true });
    c.act('gov:update', { id: 'IRQ', set: { 'econ.gdp': null } });
    const st = copy(buildFullState(c.s));
    setWorld({ session: st.session, countries: st.countries, govs: st.govs, items: st.items, layers: st.layers });
    core.ctx.op = async (kind, payload) => c.act(kind, payload).data;
    const p = CS.sharePanel({ ui });
    const side = (id) => ({ kind: 'country', id, name: NAMES[id], geom: c.border(id) });
    await p.set({ givers: from.map((id) => ({ side: side(id), piece: c.border(id), whole: true })), into: side('IRQ') });
    const joins = new Set(p.value() ? p.value().entries.filter((e) => e.join).map((e) => e.from) : []);
    const people = c.people('IRQ');
    c.act('country:batch', { steps: [
      ...[...joins].map((code) => ({ kind: 'gov:join', from: code, into: 'IRQ' })),
      { kind: 'country:update', code: 'IRQ', patch: { geometry: ['IRQ', ...from].map((id) => c.border(id)).reduce(union), visibility: PUB } },
      ...from.map((code) => ({ kind: 'country:update', code, patch: { hidden: true, visibility: PUB } }))] });
    assert.ok(c.people('IRQ') > people);
    return [p.node.textContent, c.s.govs.IRQ.econ.gdp];
  };
  const [none, gdp0] = await run(['IRQ'], ['SYR']);
  assert.match(none, /Irak kartında boş olan GSYİH boş kalır\./);
  assert.match(none, /Suriye için ülke durumu yok: Irak bu toprağın resmi verisindeki nüfus ile büyür\./);
  assert.equal(gdp0, undefined);
  const [join, gdp1] = await run(['IRQ', 'SYR'], ['SYR', 'LBN']);
  assert.match(join, /GSYİH'si girilmemiş ülkenin payı gelirinden hesaplanır: Irak kartında "oyun hesabı" yazar\./); // SPEC-v49
  assert.doesNotMatch(join, /boş kalır/);
  assert.match(join, /Lübnan için ülke durumu yok: Irak bu toprağın resmi verisindeki nüfus ve GSYİH ile büyür\./);
  assert.ok(gdp1 > 0);
});
