// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 3: haritada dogan devlet ulkelerden farksizdir (K6, O7, O18).
// Gercek il ve ulke sinirlari, gercek ulke verisi; butun rakamlar komitenin kurgusudur.
import { neutralCodes } from '../../shared/neutral-relations.js';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { scene, sizes, provinceGeom, borderOf, box, minus, cross, union, copy, PUB, ADM } from '../yardimcilar/v46-toprak-ortak.js';
import { landNeighbours } from '../../shared/land-neighbours.js';
import { neighboursOf } from '../../shared/neighbours.js';
import { landRow } from '../../shared/land-row.js';
import { filterStateFor } from '../../shared/visibility.js';
import { provincePoints, majorityOwner } from '../../public/js/province-owner.js';
import { landParts } from '../../server/land-held.js';
import { landValue } from '../../server/land.js';
import { landPoints } from '../../server/land-points.js';
import { geomHasPoint } from '../../server/country-at.js';
import { realData } from '../../server/gov-real.js';
import { buildFullState } from '../../server/realtime.js';
import { applyOp, roundContent } from '../../server/ops.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({ resolve: (s, c, next) => next(s.startsWith('/shared/') ? new URL(`.${s}`, ROOT).href : s, c) });
const { publicRoundView } = await import('../../public/js/roundplay-core.js');

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} / ${b}`);
const content = (s) => copy({ govs: s.govs, items: s.items, countries: s.countries, settings: s.settings, factions: s.factions });
const EAST = cross(borderOf('TUR'), box(37.5, 34, 46, 43));
const SOUTH = cross(borderOf('IRQ'), box(44, 28, 50, 33));
const FULL = 85878556;

// Kartin ulkelerinkinden farksiz oldugunu soyleyen alanlar
function whole(c, id, home) {
  const g = c.s.govs[id];
  assert.ok(g, `${id}: kart`);
  assert.ok(g.econ.population > 0 && g.econ.gdp > 0, 'nufus ve GSYIH');
  assert.equal(g.currency, (c.s.govs[home] || {}).currency || { TUR: 'TRY', IRQ: 'IQD', IRN: 'IRR', SYR: 'SYP' }[home], 'para birimi geldigi ulkenin');
  assert.ok(c.s.settings.fx.rates[g.currency], 'paranin kuru tabloda');
  assert.equal(g.model.anc.up, 1);
  assert.equal(g.settledThrough, c.s.settings.gameDate);
  assert.equal(g.real.src, 'pay');
  assert.ok(g.real.from.includes(home));
  const others = Object.keys(c.s.govs).filter((k) => k !== id);
  // SPEC-v46 O1: yazilmayan iliski notrdur; iki taraf da birbirini 5 puanla listeler, satir dogmaz
  assert.equal(g.relations, undefined, 'iliskiler');
  assert.deepEqual(neutralCodes(c.s, id, g.relations).sort(), others.slice().sort());
  for (const k of others) assert.ok(neutralCodes(c.s, k, c.s.govs[k].relations).includes(id), `${k} onu taniyor`);
  const near1 = landNeighbours(c.s);
  assert.ok(near1(id).includes(home) && near1(home).includes(id), 'ana ulkeyle karsilikli komsu');
  assert.equal(g.delegation, undefined);
  assert.ok(c.view(id).money.parts.inc > 0);
}

// Devletin dogdugu yollar: her birinde kart tam, adim tek Ctrl+Z
const BIRTHS = {
  'cizilir, ulkenin karti var': [{}, (c) => c.state(EAST), 'TUR'],
  'cizilir, ulkenin karti yok': [{ countries: ['SYR'] }, (c) => c.state(EAST), 'TUR'],
  'cizilir, hicbir ulkenin karti yok': [{ countries: [] }, (c) => c.state(EAST), 'TUR'],
  'bolunur, ulkenin karti yok': [{ countries: ['SYR'] }, (c) => {
    const id = c.state(EAST, { visibility: ADM });
    c.act('country:update', { code: 'TUR', patch: { pending: { geometry: minus(borderOf('TUR'), EAST) }, visibility: PUB, draftOnly: true, linked: [{ kind: 'item', id }] } });
    assert.equal((c.s.govs || {})[id], undefined, 'yayindan once kart yok');
    c.act('publish:linked', { entityKind: 'country', id: 'TUR', visibility: PUB });
    return id;
  }, 'TUR'],
  'illerden kurulur (tek paket)': [{}, (c) => {
    const piece = ['TUR-2289', 'TUR-3047'].map(provinceGeom).reduce(union);
    const id = 'i_illerden0001';
    c.act('country:batch', { steps: [{ kind: 'item:create', item: { id, type: 'polygon', kind: 'state', layerId: c.layer, title: 'İllerden', geometry: piece, visibility: PUB } }, { kind: 'country:update', code: 'TUR', patch: { geometry: minus(borderOf('TUR'), piece), visibility: PUB } }] });
    return id;
  }, 'TUR'],
  'sahipsiz topraga cizilir': [{}, (c) => { c.redraw('IRQ', minus(borderOf('IRQ'), SOUTH)); return c.state(SOUTH); }, 'IRQ'],
  'v46 oncesinden sahipsiz duran topraga': [{}, (c) => { c.s.countries.IRQ = { code: 'IRQ', layerId: '', geometry: minus(borderOf('IRQ'), SOUTH), visibility: PUB }; return c.state(SOUTH); }, 'IRQ'],
  'baska bir devletten bolunur': [{}, (c) => { const a = c.state(EAST); const part = cross(EAST, box(42, 34, 46, 43)); c.act('country:batch', { steps: [{ kind: 'item:create', item: { id: 'i_ikincidev01', type: 'polygon', kind: 'state', layerId: c.layer, title: 'İkinci', geometry: part, visibility: PUB } }, { kind: 'item:update', id: a, patch: { geometry: minus(EAST, part) } }] }); return 'i_ikincidev01'; }, 'TUR'],
  'poligon devlet yapilir': [{ countries: ['SYR'] }, (c) => { const id = c.act('item:create', { item: { type: 'polygon', kind: 'region', layerId: c.layer, title: 'Güney', geometry: SOUTH, visibility: PUB } }).data.item.id; c.act('item:update', { id, patch: { kind: 'state' } }); return id; }, 'IRQ'],
};
test('yeni devlet her yolda tam kartla dogar: para birimi, kur, kaynak, iliski, komsu, bagli ekonomi; toplam korunur, tek Ctrl+Z', () => {
  for (const [name, [o, run, home]] of Object.entries(BIRTHS)) {
    const c = scene(o);
    const total = c.s.govs ? c.total() : 0;
    const carded = !!(c.s.govs && c.s.govs[home]);
    let before = null;
    const { act } = c;
    c.act = (...a) => { before = content(c.s); return act(...a); };
    const id = run(c);
    whole(c, id, home);
    if (carded) near(c.total(), total, 1e-7, `${name}: toplam nufus`);
    else near(c.people(id), landValue(c.s, id).population, 1e-6, `${name}: resmi nufusun payi`);
    c.undo();
    assert.deepEqual(content(c.s), before, `${name}: geri al`);
  }
});

test('karti olmayan ulkeden dogan devlet, once kart kurulup bolunenle ayni buyuklukte; kurulum penceresinin hazir secimiyle kasasi da var', () => {
  const FILL = ['econ.budget', 'baseIncome', 'baseExpense'];
  const [a, b] = [scene({ countries: ['SYR'] }), scene({ countries: ['SYR', 'TUR'], fill: FILL })];
  const [x, y] = [a.state(EAST), b.state(EAST)];
  for (const k of ['population', 'gdp', 'budget', 'debt', 'exports', 'inc', 'exp']) near(sizes(a, x)[k], sizes(b, y)[k], 3e-3, k);
  for (const c of [a, b]) c.act('session:update', { patch: { settings: { gameDate: '2026-12-01' } } });
  near(a.gdp(x), b.gdp(y), 5e-3, 'on bir ay sonra da');
  assert.ok(a.s.govs[x].track.length > 5, 'zamanla isler');
});

test('birden cok ulkeden toprak alan devlet en buyuk paydan dogar, otekiler eklenir; kaynagi hepsini yazar', () => {
  const PIECE = box(37, 35, 42, 39);
  for (const countries of [['TUR', 'SYR', 'IRQ'], ['SYR'], ['IRQ'], []]) {
    const c = scene({ countries });
    const total = c.s.govs ? c.total() : 0;
    const id = c.state(PIECE);
    const g = c.s.govs[id];
    assert.equal(g.currency, 'SYP', `${countries}: en cok toprak Suriye'den`);
    assert.deepEqual(g.real.from, ['SYR', 'TUR', 'IRQ']);
    near(c.people(id), landValue(c.s, id).population, 2e-3, `${countries}: nufus`);
    near(c.gdp(id), landValue(c.s, id).gdp, 2e-2, `${countries}: GSYIH`);
    if (countries.length === 3) near(c.total(), total, 1e-7, 'toplam');
  }
});

test('resmi verisi olmayan toprakta kart dogmaz; masa "paylasilmasin" derse de dogmaz, sonra gercek veriyle kurulur', () => {
  const c = scene({ countries: ['SYR'] });
  const taiwan = c.state(box(119, 21, 123, 26));
  assert.equal(c.s.govs[taiwan], undefined);
  assert.throws(() => c.act('gov:setup', { list: [{ id: taiwan, kind: 'real' }] }), /resmi veri yok/);
  assert.equal(c.act('gov:setup', { list: [{ id: taiwan, kind: 'middle' }] }).data.created[0], taiwan);
  const d = scene();
  const total = d.total();
  const id = 'i_paylasmaz01';
  d.act('country:batch', { steps: [{ kind: 'item:create', item: { id, type: 'polygon', kind: 'state', layerId: d.layer, title: 'Ayrı', geometry: EAST, visibility: PUB } }, { kind: 'gov:share', from: 'TUR', into: id, was: [0.18, 0.16], want: [0, 0] }] });
  assert.equal(d.s.govs[id], undefined);
  assert.equal(d.total(), total);
  d.act('gov:setup', { list: [{ id, kind: 'real' }] });
  near(d.people(id), 0.183 * FULL, 5e-3, 'eldeki topragin payi');
  // Turkiye kendi topragina gore yeniden hesaplanirsa devletin topragi bekleyen paya gecer; devlet silinince toplam yerinde
  d.act('gov:remap', { id: 'TUR' });
  near(d.people('TUR') + d.people(id), FULL, 1e-6, 'iki kartin toplami');
  d.act('item:delete', { id });
  near(d.people('TUR'), FULL, 1e-6, 'silinince');
});

test('gercek veri devlette ve topragi azalmis ulkede elindeki topraga gore: toplam nufus buyumez; yeniden yukleme de; butun ulkede satir degismez', () => {
  const c = scene({ countries: ['SYR'] });
  const id = c.state(EAST, { visibility: ADM });
  c.act('gov:setup', { list: [{ id, kind: 'real' }, { id: 'TUR', kind: 'real' }] }); // devlet yayinda degil: Turkiye butun
  assert.equal(c.people('TUR'), FULL);
  near(c.people(id), 0.183 * FULL, 5e-3, 'yayinlanmamis devlet');
  assert.equal(c.s.govs.TUR.real.src, undefined);
  assert.equal(c.s.govs[id].currency, 'TRY');
  const d = scene({ countries: ['SYR'] });
  const st = d.state(EAST);
  d.act('gov:setup', { list: [{ id: 'TUR', kind: 'real' }] });
  near(d.people('TUR') + d.people(st), FULL, 1e-6, 'azalmis ulke');
  assert.deepEqual([d.s.govs.TUR.real.src, d.s.govs.TUR.real.from], ['pay', ['TUR']]);
  assert.equal(d.s.govs.TUR.real.f['econ.population'][0], d.people('TUR'));
  const e = scene();
  const s2 = e.state(EAST);
  const was = { ...sizes(e, 'TUR') };
  const total = e.total();
  e.act('gov:setup', { list: [{ id: 'TUR', kind: 'real', refresh: true }, { id: s2, kind: 'real', refresh: true }] });
  near(e.total(), total, 1e-7, 'yeniden yuklemede toplam');
  near(e.people('TUR'), was.population, 1e-6, 'Turkiye');
  assert.deepEqual(e.s.govs[s2].land, { TUR: [1, 1] });
  e.act('item:delete', { id: s2 });
  near(e.people('TUR'), FULL, 1e-6, 'toprak donunce');
  e.act('gov:setup', { list: [{ id: 'TUR', kind: 'real', refresh: true }] });
  assert.equal(e.s.govs.TUR.real.src, undefined, 'butun ulke yine resmi');
});

test('sahipsiz pay kart kurulunca da, yeniden yuklenince de bilinir: toprak sahiplenilince degeri geri gelir', () => {
  const c = scene({ countries: ['SYR'] });
  c.redraw('IRQ', minus(borderOf('IRQ'), SOUTH));
  c.act('gov:setup', { list: [{ id: 'IRQ', kind: 'real' }] });
  const held = c.people('IRQ');
  assert.ok(held < 0.7 * 47020774);
  for (const step of [() => {}, () => c.act('gov:setup', { list: [{ id: 'IRQ', kind: 'real', refresh: true }] }), () => c.act('gov:remap', { id: 'IRQ' })]) {
    step();
    c.act('country:reset', { code: 'IRQ' });
    near(c.people('IRQ'), 47020774, 1e-6, 'donus');
    c.redraw('IRQ', minus(borderOf('IRQ'), SOUTH));
    near(c.people('IRQ'), held, 1e-6, 'yine sahipsiz');
  }
});

test('silinen devletin topragi: ustune cizilmisse altindaki ulkeye, sinir kesilmisse beklemeye; toplam hicbir yolda buyumez', () => {
  const c = scene();
  const total = c.total();
  const st = 'i_silinecek01';
  c.act('country:batch', { steps: [{ kind: 'item:create', item: { id: st, type: 'polygon', kind: 'state', layerId: c.layer, title: 'Silinecek', geometry: SOUTH, visibility: PUB } }, { kind: 'country:update', code: 'IRQ', patch: { geometry: minus(borderOf('IRQ'), SOUTH), visibility: PUB } }] });
  near(c.total(), total, 1e-7, 'dogdu');
  c.act('item:delete', { id: st });
  assert.ok(c.total() < total - 1e7, 'sahipsiz');
  c.act('country:reset', { code: 'IRQ' });
  near(c.total(), total, 1e-7, 'geri verildi');
  // ayni adimda geri verilen (silme onayinin hazir secimi)
  const d = scene();
  const was = sizes(d, 'IRQ');
  d.act('country:batch', { steps: [{ kind: 'item:create', item: { id: st, type: 'polygon', kind: 'state', layerId: d.layer, title: 'Silinecek', geometry: SOUTH, visibility: PUB } }, { kind: 'country:update', code: 'IRQ', patch: { geometry: minus(borderOf('IRQ'), SOUTH), visibility: PUB } }] });
  d.act('country:batch', { steps: [{ kind: 'country:update', code: 'IRQ', patch: { geometry: null } }, { kind: 'item:delete', id: st }] });
  for (const k of ['population', 'gdp', 'exports', 'inc', 'exp']) near(sizes(d, 'IRQ')[k], was[k], 3e-3, k);
  // eski kartsiz devlet silinince ulke iki kez kazanmaz
  const e = scene();
  e.s.items.push({ id: 'i_eskidevlet', type: 'polygon', kind: 'state', title: 'Eski', layerId: e.layer, geometry: SOUTH, visibility: PUB });
  const n = e.total();
  e.act('gov:setup', { list: [{ id: 'i_eskidevlet', kind: 'real' }] });
  e.act('item:delete', { id: 'i_eskidevlet' });
  assert.equal(e.total(), n);
});

test('komsuluk: devlet geldigi ulkenin ve onun komsularinin komsusu; goc ona da gider, gizli devlete gitmez; devletsiz haritada tablo aynen', () => {
  const c = scene({ fill: true });
  assert.equal(landNeighbours(c.s), neighboursOf);
  const id = c.state(EAST);
  const at = landNeighbours(c.s);
  assert.deepEqual(at(id), [...new Set(['TUR', ...neighboursOf('TUR')])].sort());
  assert.deepEqual(at('TUR'), [...neighboursOf('TUR'), id]);
  assert.ok(at('IRN').includes(id) && !at('EGY').includes(id));
  const other = c.state(cross(borderOf('IRQ'), box(38, 30, 42, 38)), { title: 'Batı Irak' });
  assert.ok(landNeighbours(c.s)(id).includes(other) && landNeighbours(c.s)(other).includes(id), 'iki devlet de');
  const before = c.people(id);
  const r = c.act('gov:crisis', { start: [{ kind: 'exodus', size: 3, targets: ['SYR'] }] });
  assert.ok(r.changed.govs.has(id) && c.people(id) > before, 'goc yeni devlete de gider');
  c.act('item:update', { id, patch: { visibility: ADM } });
  assert.equal(landNeighbours(c.s)('TUR').includes(id), false);
  assert.deepEqual(landNeighbours(c.s)(id), []);
});

test('gizlilik: yayinlanmamis devlet hicbir kartta, sonradan gizlenen devlet iliski satirinda ve sunumun eski kaydinda gorunmez; delege toprak payini okuyamaz', () => {
  const c = scene();
  const hidden = c.state(EAST, { visibility: ADM });
  for (const g of Object.values(c.s.govs)) assert.equal(JSON.stringify(g).includes(hidden), false);
  c.act('item:update', { id: hidden, patch: { visibility: PUB } });
  c.act('gov:update', { id: 'SYR', patch: { relations: [{ name: '', code: hidden, score: 3 }] } });
  assert.ok(c.s.govs.SYR.relations.some((x) => x.code === hidden));
  const round = copy(roundContent(c.s));
  c.act('item:update', { id: hidden, patch: { visibility: ADM } });
  const seen = filterStateFor({ ...c.s, session: { settings: c.s.settings } }, c.syr);
  assert.equal(JSON.stringify([seen.govs, seen.items]).includes(hidden), false);
  assert.equal(JSON.stringify(publicRoundView(buildFullState(c.s), round)).includes(hidden), false);
});

test('adini tasiyan taraf dogan devleti oynar; baska ulkeyi oynayan taraf yerinde kalir; delegenin cizdigi devlet kart dogurmaz', () => {
  const c = scene();
  const p = c.act('party:create', { name: 'Doğu Cumhuriyeti', account: { username: 'dogu', password: 'gizli-sifre' }, faction: {} }).data;
  const id = c.state(EAST, { title: 'Doğu Cumhuriyeti' });
  assert.deepEqual(c.s.govs[id].delegation.profiles, [p.profile.id]);
  const q = c.act('party:create', { name: 'Güney', account: { username: 'guney', password: 'gizli-sifre' }, faction: {} }).data;
  c.act('faction:update', { id: q.faction.id, patch: { country: 'IRQ' } });
  const b = c.state(SOUTH, { title: 'Güney' });
  assert.equal(c.s.govs[b].delegation, undefined);
  const d = scene();
  d.s.profiles = d.s.profiles.map((x) => (x.id === d.syr.id ? { ...x, canEdit: true } : x));
  const me = d.s.profiles.find((x) => x.id === d.syr.id);
  const st = d.state(box(-30, 30, -28, 32), { editors: [me.id] }); // denizde: kartsiz
  applyOp(d.s, me, { kind: 'item:update', id: st, patch: { geometry: EAST } }, {});
  assert.equal(d.s.govs[st], undefined);
});

test('pencerelerin sordugu paylar sunucunun kurdugu kartla ayni; satir: toplanan ve ortalanan gostergeler', () => {
  const c = scene({ countries: ['SYR'] });
  const id = c.state(EAST, { visibility: ADM });
  c.redraw('SYR', union(borderOf('SYR'), provinceGeom('TUR-2289')));
  const land = landParts(c.s);
  assert.deepEqual(Object.keys(land).sort(), ['SYR', 'TUR', id].sort());
  assert.equal(land[id].home, 'TUR');
  const row = landRow(id, land[id].parts, realData);
  c.act('gov:setup', { list: [{ id, kind: 'real' }] });
  assert.equal(c.people(id), row.get('SP.POP.TOTL')[0]);
  const two = landRow('X', [['TUR', 0.5, 0.5], ['SYR', 1, 1]], realData);
  assert.deepEqual(two.from, ['TUR', 'SYR']);
  near(two.get('SP.POP.TOTL')[0], FULL / 2 + 25620427, 1e-6, 'nufus');
  const [a, b, m] = [realData('TUR'), realData('SYR'), two].map((r) => r.get('SP.POP.GROW')[0]);
  assert.ok(m >= Math.min(a, b) && m <= Math.max(a, b));
  assert.equal(landRow('X', [['TWN', 1, 1]], realData), null);
});

test('ilin sahibi agirliginin yarisindan cogunu tutandir: istemcinin kurali sunucunun noktalariyla ayni sonucu verir', () => {
  const { fields, rows } = JSON.parse(fs.readFileSync(new URL('../../public/data/places.json', import.meta.url), 'utf8'));
  const at = Object.fromEntries(fields.map((f, i) => [f, i]));
  const places = rows.map((r) => ({ lng: r[at.lng], lat: r[at.lat], pop: r[at.pop] }));
  const has = (g, x, y) => geomHasPoint(g, x, y);
  let differ = 0;
  let moved = 0;
  for (const code of ['TUR', 'IRQ', 'ESP']) {
    const p = landPoints(code);
    for (const cut of [box(p.box[0], p.box[1], p.box[0] + (p.box[2] - p.box[0]) * 0.45, p.box[3]), box(p.box[0], p.box[1], p.box[2], p.box[1] + (p.box[3] - p.box[1]) * 0.6)]) {
      const held = p.codes.map(() => [0, 0]);
      for (let i = 0; i < p.x.length; i++) { const r = held[p.prov[i]]; r[1] += p.n[i]; if (has(cut, p.x[i], p.y[i])) r[0] += p.n[i]; }
      p.codes.forEach((prov, i) => {
        const geom = provinceGeom(prov);
        const xs = geom.coordinates.flat(geom.type === 'Polygon' ? 1 : 2);
        const b = [Math.min(...xs.map((q) => q[0])), Math.min(...xs.map((q) => q[1])), Math.max(...xs.map((q) => q[0])), Math.max(...xs.map((q) => q[1]))];
        const mine = majorityOwner(provincePoints(geom, b, places, has), (x, y) => (has(cut, x, y) ? 'yeni' : code));
        if (held[i][0] > held[i][1] / 2) moved++;
        const share = held[i][0] / held[i][1];
        if ((mine === 'yeni') !== (share > 0.5) && Math.abs(share - 0.5) > 0.1) differ++;
      });
    }
  }
  assert.ok(moved > 50);
  assert.equal(differ, 0);
});
