// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 2: toprak degisince ekonomi (server/land.js). Gercek il ve
// ulke sinirlari, gercek ulke verisi; butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, sizes, provinceGeom, borderOf, box, minus, cross, union, copy, PUB, ADM } from '../yardimcilar/v46-toprak-ortak.js';
import { perUsd } from '../../shared/fx.js';
import { applyOp } from '../../server/ops.js';
import { landValue } from '../../server/land.js';
import { filterStateFor } from '../../shared/visibility.js';

const HATAY = provinceGeom('TUR-2289');
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} / ${b}`);
const content = (s) => copy({ govs: s.govs, items: s.items, countries: s.countries, settings: s.settings });
const same = (c, was, ids, eps, msg) => { for (const id of ids) { const now = sizes(c, id); for (const [k, v] of Object.entries(was[id])) if (typeof v === 'number' && v) near(now[k], v, k === 'unemployed' ? Math.max(eps, 0.01) : eps, `${msg} ${id} ${k}`); } };
const snap = (c, ids) => Object.fromEntries(ids.map((id) => [id, sizes(c, id)]));

test('verip geri almak iki karti da basa dondurur: bes gidis gelis, kart resmi degerden ayrilmisken de, kasa, borc, ticaret ve aylik gelir gider dahil', () => {
  for (const fill of [false, true]) for (const [a, b] of [[1, 1], [0.8, 1.1], [1.5, 0.7]]) {
    const c = scene({ fill });
    for (const [id, k] of [['TUR', a], ['SYR', b]]) {
      const { econ } = c.s.govs[id];
      if (k !== 1) c.act('gov:update', { id, set: Object.fromEntries(['gdp', 'budget', 'debt', 'exports', 'imports'].filter((f) => typeof econ[f] === 'number').map((f) => [`econ.${f}`, Math.round(econ[f] * k)])) });
    }
    const was = snap(c, ['TUR', 'SYR']);
    const total = c.total();
    for (let i = 0; i < 5; i++) {
      c.give('TUR', 'SYR', HATAY);
      assert.ok(c.people('SYR') > was.SYR.population * 1.04);
      assert.equal(c.total(), total);
      assert.ok(c.s.govs.SYR.land.TUR, 'gelen topragin kati kartta');
      c.give('SYR', 'TUR', HATAY);
    }
    same(c, was, ['TUR', 'SYR'], 5e-3, `${fill} ${a}/${b}`);
    near(c.gdp('SYR'), was.SYR.gdp, 1e-6, 'Suriye GSYIH');
    assert.equal(c.s.govs.SYR.land, undefined, 'kokeni butunuyle giden satir silinir');
  }
});

test('nufus ve GSYIH ayri pay alir; delege koken agirligini gormez; her adim tek Ctrl+Z', () => {
  const c = scene();
  const was = content(c.s);
  const t0 = sizes(c, 'TUR');
  const r = c.give('TUR', 'SYR', HATAY);
  const t1 = sizes(c, 'TUR');
  const [pn, pg] = [1 - t1.population / t0.population, 1 - t1.gdp / t0.gdp];
  near(pn, 0.0142, 0.02, 'nufus payi');
  near(pg, 0.0145, 0.02, 'GSYIH payi');
  assert.ok(Math.abs(pn - pg) > 1e-4);
  assert.equal(r.data.shared.length, 1);
  assert.equal(r.data.shared[0].population, t0.population - t1.population);
  const seen = filterStateFor({ ...c.s, session: { settings: c.s.settings } }, c.syr).govs;
  assert.equal(seen.SYR.econ.population, c.people('SYR'));
  assert.equal(seen.SYR.land, undefined);
  c.undo();
  assert.deepEqual(content(c.s), was);
});

// Topragin degistigi yollar: her birinde haritadaki toplam nufus korunur ve adim tek basina geri alinir
const SOUTH = cross(borderOf('IRQ'), box(44, 28, 50, 33)); // Basra ve cevresi
const PATHS = {
  'il aktar': (c) => c.give('TUR', 'SYR', HATAY),
  'il iade': (c) => { c.give('TUR', 'SYR', HATAY); return c.give('SYR', 'TUR', HATAY); },
  'toprak aktar (cizim)': (c) => c.give('IRQ', 'SYR', cross(borderOf('IRQ'), box(38, 30, 42, 38))),
  'bol, ulkenin karti var': (c) => {
    const piece = cross(borderOf('TUR'), box(37.5, 34, 46, 43));
    const id = c.state(piece, { visibility: ADM });
    c.act('country:update', { code: 'TUR', patch: { pending: { geometry: minus(borderOf('TUR'), piece) }, visibility: PUB, draftOnly: true, linked: [{ kind: 'item', id }] } });
    assert.equal(c.s.govs[id], undefined, 'yayindan once kart yok');
    const r = c.act('publish:linked', { entityKind: 'country', id: 'TUR', visibility: PUB });
    assert.ok(c.people(id) > 10e6);
    return r;
  },
  'birlestir': (c) => c.act('country:batch', { steps: [{ kind: 'country:update', code: 'SYR', patch: { geometry: union(borderOf('SYR'), borderOf('IRQ')), visibility: PUB } },
    { kind: 'gov:join', from: 'IRQ', into: 'SYR' }, { kind: 'country:update', code: 'IRQ', patch: { hidden: true, visibility: PUB } }] }),
  'birleseni geri getir': (c) => { PATHS.birlestir(c); return c.act('country:batch', { steps: [{ kind: 'country:update', code: 'SYR', patch: { geometry: borderOf('SYR') } }, { kind: 'country:update', code: 'IRQ', patch: { hidden: false } }] }); },
  'siniri elle duzenle (komsuya)': (c) => c.redraw('SYR', union(borderOf('SYR'), cross(borderOf('IRQ'), box(38, 30, 42, 38)))),
  'devlet ciz': (c) => { const r = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: c.layer, title: 'Güney', geometry: SOUTH, visibility: PUB } }); assert.ok(c.people(r.data.item.id) > 5e6); return r; },
  'poligonu devlet yap': (c) => { const id = c.act('item:create', { item: { type: 'polygon', kind: 'area', layerId: c.layer, title: 'Güney', geometry: SOUTH, visibility: PUB } }).data.item.id; return c.act('item:update', { id, patch: { kind: 'state' } }); },
  'devletin sinirini duzenle': (c) => { const id = c.state(SOUTH); return c.act('item:update', { id, patch: { geometry: cross(borderOf('IRQ'), box(44, 28, 50, 34)) } }); },
  'gizle ve geri getir': (c) => { c.act('country:update', { code: 'IRQ', patch: { hidden: true, visibility: PUB } }); return c.act('country:update', { code: 'IRQ', patch: { hidden: false } }); },
  'degisiklikleri sifirla': (c) => { c.redraw('IRQ', minus(borderOf('IRQ'), SOUTH)); return c.act('country:reset', { code: 'IRQ' }); },
  'devleti sil': (c) => { const id = c.state(SOUTH); return c.act('item:delete', { id }); },
  'yayin bekleyen taslak': (c) => c.act('country:update', { code: 'SYR', patch: { pending: { geometry: union(borderOf('SYR'), HATAY) }, visibility: PUB } }),
  'katmani herkese ac': (c) => { const layerId = c.act('layer:create', { layer: { name: 'Masa', visibility: ADM } }).data.layer.id; const id = c.state(SOUTH, { layerId, visibility: { mode: 'inherit' } }); assert.equal(c.s.govs[id], undefined); return c.act('layer:update', { id: layerId, patch: { visibility: PUB } }); },
};
test('on bes toprak yolu: haritadaki toplam nufus ve GSYIH korunur; adim tek Ctrl+Z ile birebir doner; bosa giden yolda baslangic degeri', () => {
  for (const [name, run] of Object.entries(PATHS)) {
    const c = scene();
    const total = c.total();
    const was = snap(c, ['TUR', 'SYR', 'IRQ']);
    const usd = () => Object.keys(c.s.govs).filter((id) => !(c.s.countries[id] && c.s.countries[id].hidden)).reduce((n, id) => n + c.gdp(id) / perUsd(c.s.settings.fx, c.s.govs[id].currency), 0);
    const g0 = usd();
    run(c);
    near(c.total(), total, 1e-7, `${name}: toplam nufus`);
    near(usd(), g0, 5e-3, `${name}: toplam GSYIH`);
    if (['il iade', 'birleseni geri getir', 'gizle ve geri getir', 'degisiklikleri sifirla', 'devleti sil', 'yayin bekleyen taslak'].includes(name)) same(c, was, ['TUR', 'SYR', 'IRQ'], 2e-3, name);
    // son adim tek basina doner
    const c2 = scene();
    let before = null;
    const { act } = c2;
    c2.act = (...a) => { before = content(c2.s); return act(...a); };
    run(c2);
    c2.undo();
    assert.deepEqual(content(c2.s), before, `${name}: geri al`);
  }
});

const tesis = (c, at, owner = 'IRQ') => c.act('item:create', { item: { type: 'marker', layerId: c.layer, title: 'Liman', geometry: { type: 'Point', coordinates: at }, visibility: PUB, economy: { kind: 'port', owner, income: 1e9 } } }).data.item.id;
const ownerOf = (c, id) => c.s.items.find((x) => x.id === id).economy.owner;

test('onizleme islemin yaptigiyla ayni: pay, tesis ve eve donen kisim; hicbir sey yazmaz', () => {
  const c = scene();
  const port = tesis(c, [48.62, 29.95]); // denizde, kiyiya yakin
  const was = content(c.s);
  const piece = cross(borderOf('IRQ'), box(44, 28, 50, 33));
  const [x] = c.act('gov:land', { piece, into: 'SYR' }).data.shares;
  assert.deepEqual(content(c.s), was);
  assert.deepEqual([x.from, x.items, x.home, x.small], ['IRQ', [port], null, false]);
  const before = c.people('IRQ');
  const r = c.give('IRQ', 'SYR', piece).data.shared[0];
  near(r.population, before * x.share[0], 1e-6, 'nufus');
  assert.equal(r.facilities, 1);
  assert.equal(ownerOf(c, port), 'SYR');
  const [y] = c.act('gov:land', { piece, into: 'IRQ' }).data.shares;
  assert.ok(Math.abs(y.home[0] - y.share[0]) < 1e-9 && y.items.length === 1, 'toprak evine donuyor');
  assert.deepEqual(c.act('gov:land', { provinces: ['TUR-2289'], into: 'SYR' }).data.shares.map((z) => z.from), ['TUR']);
  for (const bad of [{ into: 'SYR' }, { piece: { type: 'Polygon', coordinates: [[1]] } }, { provinces: ['TUR-2289'], into: 'x' }]) assert.throws(() => c.act('gov:land', bad), (e) => typeof e.messageEn === 'string');
});

test('masanin sozu ustundur: elle kaydirilan pay, kapali kutu, kalan tesis, "ekonomiyi degistirme"; ayri tutulan toprak donunce de oynamaz', () => {
  const piece = cross(borderOf('IRQ'), box(44, 28, 50, 33));
  const c = scene();
  const port = tesis(c, [47.8, 30.3]);
  const [{ share }] = c.act('gov:land', { piece, into: 'SYR' }).data.shares;
  const p0 = c.people('IRQ');
  c.give('IRQ', 'SYR', piece, [{ kind: 'gov:share', from: 'IRQ', into: 'SYR', was: share, want: [0.1, 0.2], keep: [port] }]);
  near(c.people('IRQ'), p0 * 0.9, 1e-6, 'elle verilen pay');
  assert.equal(ownerOf(c, port), 'IRQ');
  for (const off of [(q) => ({ kind: 'gov:share', from: 'IRQ', into: 'SYR', was: share, want: [0, 0], keep: [q] }), () => ({ kind: 'gov:share', hold: true })]) {
    const d = scene();
    const q = tesis(d, [47.8, 30.3]);
    const was = snap(d, ['IRQ', 'SYR']);
    d.give('IRQ', 'SYR', piece, [off(q)]);
    same(d, was, ['IRQ', 'SYR'], 1e-12, 'kapali kutu');
    assert.equal(ownerOf(d, q), 'IRQ');
    d.give('SYR', 'IRQ', piece);
    same(d, was, ['IRQ', 'SYR'], 1e-6, 'degeri gelmemis toprak geri verilince');
  }
});

test('yayinlanmamis toprak ekonomiyi oynatmaz: taslak, yalniz masanin gordugu devlet ve ulke degisikligi; delege fark gormez', () => {
  const c = scene();
  const seen = () => copy(filterStateFor({ ...c.s, session: { settings: c.s.settings } }, c.syr));
  const was = seen();
  const hidden = c.state(cross(borderOf('SYR'), box(38, 32, 43, 38)), { visibility: ADM });
  c.act('country:update', { code: 'IRQ', patch: { geometry: minus(borderOf('IRQ'), SOUTH), visibility: ADM } });
  c.act('country:update', { code: 'TUR', patch: { pending: { geometry: minus(borderOf('TUR'), HATAY) }, visibility: PUB, draftOnly: true } });
  const now = seen();
  assert.deepEqual([now.govs, now.items], [was.govs, was.items]);
  assert.equal(c.s.govs[hidden], undefined);
  // delegeler yalniz tek girise acik devleti de ekonomiden okuyamaz
  c.act('item:update', { id: hidden, patch: { visibility: { mode: 'custom', allowedProfiles: [c.syr.id], allowedGroups: [] } } });
  assert.equal(c.s.govs[hidden], undefined);
  c.act('country:update', { code: 'IRQ', patch: { visibility: PUB } });
  assert.ok(c.people('IRQ') < was.govs.IRQ.econ.population * 0.8);
});

test('delege kendi cizimini duzenleyince ulke durumlari oynamaz ve cevabinda sayi yok', () => {
  const c = scene();
  c.s.profiles = c.s.profiles.map((p) => (p.id === c.syr.id ? { ...p, canEdit: true } : p));
  const delegate = c.s.profiles.find((p) => p.id === c.syr.id);
  const id = c.state(SOUTH, { editors: [delegate.id] });
  const was = copy(c.s.govs);
  const r = applyOp(c.s, delegate, { kind: 'item:update', id, patch: { geometry: box(44, 31, 45, 32) } }, {});
  assert.deepEqual(c.s.items.find((x) => x.id === id).geometry, box(44, 31, 45, 32));
  for (const k of Object.keys(was)) assert.deepEqual(c.s.govs[k].econ, was[k].econ, k);
  assert.equal(r.data.shared, undefined);
});

test('sahipsiz toprak: degeri karttan duser ve sahiplenilince geri gelir; v46 oncesinden sahipsiz duran toprak kimseye nufus katmaz', () => {
  const c = scene();
  const was = snap(c, ['IRQ', 'SYR']);
  c.redraw('IRQ', minus(borderOf('IRQ'), SOUTH));
  assert.ok(c.s.govs.IRQ.land.IRQ[0] > 0.2, 'ne kadarinin sahipsiz oldugu kartta');
  const gone = was.IRQ.population - c.people('IRQ');
  c.redraw('SYR', union(borderOf('SYR'), SOUTH));
  near(c.people('SYR'), was.SYR.population + gone, 1e-6, 'sahiplenen');
  assert.equal(c.s.govs.IRQ.land, undefined);
  c.give('SYR', 'IRQ', SOUTH);
  same(c, was, ['IRQ', 'SYR'], 5e-3, 'donus');
  const old = scene();
  old.s.countries.IRQ = { code: 'IRQ', layerId: '', geometry: minus(borderOf('IRQ'), SOUTH), visibility: PUB }; // eski surumun elle siniri
  const n = old.people('IRQ');
  old.act('country:reset', { code: 'IRQ' });
  assert.equal(old.people('IRQ'), n);
  const st = scene();
  st.s.items.push({ id: 'i_eskidevlet', type: 'polygon', kind: 'state', title: 'Eski', layerId: st.layer, geometry: SOUTH, visibility: PUB }); // kartsiz dogmus eski devlet
  st.act('item:delete', { id: 'i_eskidevlet' });
  assert.equal(st.people('IRQ'), n);
});

test('karti olmayan ulke: verdigi toprak resmi verisiyle gelir, aldigi toprak verenden duser; birlesmede de', () => {
  const c = scene({ countries: ['SYR'] });
  const s0 = c.people('SYR');
  c.give('IRQ', 'SYR', SOUTH);
  const want = landValue(c.s, 'SYR');
  assert.ok(c.people('SYR') > s0 + 5e6);
  near(c.people('SYR'), want.population, 1e-6, 'haritadaki topragin resmi nufusu');
  near(c.gdp('SYR'), want.gdp, 1e-3, 'GSYIH');
  c.give('SYR', 'IRQ', SOUTH);
  assert.ok(Math.abs(c.people('SYR') - s0) < 3);
  const d = scene({ countries: ['SYR'] });
  d.act('country:batch', { steps: [{ kind: 'country:update', code: 'SYR', patch: { geometry: union(borderOf('SYR'), borderOf('IRQ')), visibility: PUB } }, { kind: 'country:update', code: 'IRQ', patch: { hidden: true, visibility: PUB } }] });
  near(d.people('SYR'), s0 + 47020774, 1e-6, 'birlesme');
});

test('butun toprak yeni devlete: kart taraf bagi ve tesisleriyle dogar; birlesen iki ulke sonradan ayrilinca ikisi de eski degerinde', () => {
  const c = scene();
  const port = tesis(c, [47.8, 30.3]);
  const p = c.people('IRQ');
  const id = 'i_butunirak01';
  c.act('country:batch', { steps: [{ kind: 'item:create', item: { id, type: 'polygon', kind: 'state', layerId: c.layer, title: 'Mezopotamya', geometry: borderOf('IRQ'), visibility: PUB } }, { kind: 'country:update', code: 'IRQ', patch: { hidden: true, visibility: PUB } }] });
  assert.equal(c.people(id), p);
  assert.equal(ownerOf(c, port), id);
  assert.deepEqual(Object.keys(c.s.govs[id].land), ['IRQ']);
  assert.equal(c.people('IRQ'), p, 'kalkan ulkenin karti yerinde');
  const e = scene();
  const q = tesis(e, [47.8, 30.3]);
  const south = e.state(SOUTH);
  assert.equal(ownerOf(e, q), south);
  e.act('item:delete', { id: south });
  assert.equal(ownerOf(e, q), 'IRQ', 'silinen devletin topragindaki tesis topragla doner');
  const d = scene({ fill: true });
  const was = snap(d, ['IRQ', 'SYR']);
  PATHS.birlestir(d);
  d.act('session:update', { patch: { settings: { gameDate: '2026-07-01' } } });
  const all = d.people('SYR');
  d.act('country:batch', { steps: [{ kind: 'country:update', code: 'SYR', patch: { geometry: borderOf('SYR') } }, { kind: 'country:update', code: 'IRQ', patch: { hidden: false } }] });
  near(d.people('SYR') + d.people('IRQ'), all, 1e-7, 'alti ay sonra ayrilinca toplam');
  near(d.people('IRQ') / d.people('SYR'), was.IRQ.population / was.SYR.population, 1e-6, 'nufus orani');
});

test('iki masa: elle sinirin paylasimindan sonra kartlardan birine dokunulursa geri alma butunuyle durur', () => {
  const c = scene();
  c.redraw('SYR', union(borderOf('SYR'), SOUTH));
  const total = c.total();
  c.s.govs.IRQ = { ...c.s.govs.IRQ, notes: 'baska masa' };
  try { c.undo(); } catch (e) { assert.equal(typeof e.messageEn, 'string'); }
  assert.equal(c.total(), total, 'nufus iki kez sayilmaz');
});

test('haritaya gore yeniden hesap: kartin buyuklukleri elindeki topragin resmi degerine, oranlar ve dereceler yerinde; tek Ctrl+Z', () => {
  const c = scene({ fill: true });
  c.act('gov:share', { from: 'TUR', into: 'SYR', share: 0.3 }); // eski surumun bozdugu kart: toprak yerinde, nufus degil
  const was = content(c.s);
  const v0 = c.view('TUR');
  const want = landValue(c.s, 'TUR');
  assert.deepEqual([want.population, Math.round(want.gdp / 1e9)], [85878556, Math.round((1597293229287 * perUsd(c.s.settings.fx, 'TRY')) / 1e9)]);
  c.act('gov:remap', { id: 'TUR' });
  const v1 = c.view('TUR');
  assert.equal(c.people('TUR'), 85878556);
  near(v1.card.econ.gdp, want.gdp, 1e-6, 'GSYIH');
  for (const k of ['inflation', 'gdpGrowth', 'interestRate']) near(v1.card.econ[k], v0.card.econ[k], 1e-3, k);
  near(v1.card.econ.budget / v1.card.econ.gdp, v0.card.econ.budget / v0.card.econ.gdp, 1e-4, 'kasanin orani');
  near(v1.card.econ.laborForce / v1.card.econ.population, v0.card.econ.laborForce / v0.card.econ.population, 1e-6, 'is gucu orani');
  assert.deepEqual(v1.card.welfare, v0.card.welfare);
  c.undo();
  assert.deepEqual(content(c.s), was);
  assert.throws(() => c.act('gov:remap', { id: 'KWT' }), (e) => /nüfusu bilinmiyor/.test(e.message));
});

test('eski sinir tabanindaki komitede de ayni yol; elle dokunulmayan kartlar bayt bayt ayni', () => {
  const c = scene({ base: '' });
  const irq = JSON.stringify(c.s.govs.IRQ);
  const total = c.total();
  c.give('TUR', 'SYR', HATAY);
  assert.ok(c.people('SYR') > 26.6e6 && c.people('SYR') < 27.1e6);
  assert.equal(c.total(), total);
  assert.equal(JSON.stringify(c.s.govs.IRQ), irq);
});

test('rastgele toprak islemleri: her adimdan sonra her kartin nufusu haritadaki topraginin resmi nufusudur; geri al birebir', () => {
  const IDS = ['TUR', 'SYR', 'IRQ', 'IRN', 'JOR', 'SAU', 'KWT', 'LBN'];
  for (const start of [3, 7, 11]) {
    let seed = start;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 5; i++) rnd();
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const c = scene({ countries: IDS });
    const states = () => c.s.items.filter((i) => i.kind === 'state').map((i) => i.id);
    for (let n = 0; n < 9; n++) {
      const [w, d] = [34 + rnd() * 12, 28 + rnd() * 9];
      const b = box(w, d, w + 1 + rnd() * 5, d + 1 + rnd() * 4);
      const was = content(c.s);
      const r = rnd();
      const one = pick(IDS);
      const st = pick(states());
      if (r < 0.35) {
        const into = pick([...IDS, ...states()].filter((x) => x !== one));
        const piece = cross(c.border(one), b);
        if (!piece || !minus(c.border(one), piece)) continue;
        c.give(one, into, piece);
      } else if (r < 0.55 || !st) c.state(b);
      else if (r < 0.7) c.redraw(one, minus(c.border(one), b) || c.border(one));
      else if (r < 0.8) c.act('country:reset', { code: one });
      else if (r < 0.9) c.act('item:delete', { id: st });
      else c.act('item:update', { id: st, patch: { visibility: c.s.items.find((i) => i.id === st).visibility.mode === 'public' ? ADM : PUB } });
      const open = c.s.items.filter((i) => i.kind === 'state' && i.visibility.mode === 'public').map((i) => i.id);
      for (const id of [...IDS, ...open]) {
        const expected = c.s.govs[id] ? landValue(c.s, id) : null;
        if (expected) assert.ok(Math.abs(c.people(id) - expected.population) < 0.004 * Math.max(expected.population, 2e5), `${start}.${n} ${id}: ${c.people(id)} / ${expected.population}`);
      }
      if (rnd() < 0.3) { c.undo(); assert.deepEqual(content(c.s), was, `${start}.${n} geri al`); }
    }
  }
});

test('tablo: her ulkenin illeri 1\'e tamamlanir; arac ayni dosyayi uretir', async () => {
  const { uret } = await import('../../tools/veri/il-payi.mjs');
  const { readFileSync } = await import('node:fs');
  const file = readFileSync(new URL('../../public/data/il-payi.json', import.meta.url), 'utf8');
  const made = uret();
  assert.equal(`${JSON.stringify(made)}\n`, file);
  for (const [code, list] of Object.entries(made.iller)) {
    if (code === 'KAZ' || code === 'CYP' || code === 'CUB' || code === 'GBR' || code === 'FRA' || code === 'USA' || code === 'AUS' || code.length !== 3) continue; // bir ili baska dosyada
    if (['KAB', 'ESB', 'WSB', 'USG', 'GIB', 'CLP', 'UMI', 'CSI'].includes(code)) continue;
    for (const i of [0, 1]) near(Object.values(list).reduce((n, w) => n + w[i], 0), 1e5, 2e-3, `${code} ${i}`);
  }
});

test('masanin elle kurdugu gizli devlet yayinlaninca kendi sayilariyla kalir; toprak yine eski ulkesinden duser; gizlenince geri doner', () => {
  const c = scene();
  const id = c.state(SOUTH, { visibility: ADM });
  c.act('gov:setup', { list: [{ id, kind: 'middle', size: 's' }] });
  const card = copy(c.s.govs[id]);
  const was = snap(c, ['IRQ']);
  c.act('item:update', { id, patch: { visibility: PUB } });
  assert.deepEqual([c.s.govs[id].econ, c.s.govs[id].land], [card.econ, undefined]);
  assert.ok(c.people('IRQ') < was.IRQ.population * 0.8);
  c.act('item:update', { id, patch: { visibility: ADM } });
  assert.deepEqual(c.s.govs[id].econ, card.econ);
  same(c, was, ['IRQ'], 1e-4, 'topragi geri geldi');
});
