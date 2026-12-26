// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 2 "İşgal": il duzeyinde isgal (server/land-occupied.js,
// shared/world-inputs.js landHeld). Gercek il ve ulke sinirlari, gercek ulke verisi; butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, provinceGeom, borderOf, box, cross, minus, copy, PUB, ADM } from '../yardimcilar/v46-toprak-ortak.js';
import { makeProfile } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { heldList } from '../../server/land-occupied.js';
import { registerLandRoutes } from '../../server/land.js';
import { worldInputs } from '../../shared/world-inputs.js';
import { filterStateFor } from '../../shared/visibility.js';
import { normalizeGov } from '../../shared/gov.js';
import { conv } from '../../shared/fx.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const [HATAY, ANTEP, ADANA] = ['TUR-2289', 'TUR-3016', 'TUR-3018'];
const AT = { [HATAY]: [36.17, 36.2], [ANTEP]: [37.38, 37.06], [ADANA]: [35.32, 37.0] };
const near = (a, b, eps = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg} ${a} / ${b}`);
const addM = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };

// Turkiye ve Suriye dusman, ikisinin de tarafi ve delegasyonu var. country: 3. ulke de kurulur
function war({ countries = ['TUR', 'SYR'], fill = true, ...o } = {}) {
  const c = scene({ countries, fill, ...o });
  const type = (category) => c.act('unitType:create', { unitType: { name: category, category } }).data.unitType.id;
  const types = { infantry: type('infantry'), fighter: type('fighter') };
  const party = (name, country) => { const id = c.act('faction:create', { faction: { name } }).data.faction.id; if (country) c.act('faction:update', { id, patch: { country } }); return id; };
  const relate = (a, b, relation) => c.act('faction:relations', { set: [{ a, b, relation }] });
  const T = party('Kuzey', 'TUR');
  const S = party('Güney', 'SYR');
  relate(T, S, 'hostile');
  const tur = makeProfile({ username: 'turkiye', displayName: 'Türkiye', role: 'delegate', passHash: HASH });
  c.s.profiles.push(tur);
  c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [tur.id] } } });
  const unit = (factionId, at, count = 9000, { category = 'infantry', ...x } = {}) => c.act('item:create', { item: { type: 'marker', layerId: c.layer, title: 'Birlik',
    geometry: { type: 'Point', coordinates: AT[at] || at }, factionId, forces: [{ typeId: types[category], count }], visibility: PUB, ...x } }).data.item.id;
  const held = () => heldList(c.s).map((r) => [r.code, r.owner, r.holder, r.lost, r.gain.join()]);
  const occ = (id) => c.view(id).money.parts.occ;
  const copyOf = (p, id) => filterStateFor(buildFullState(c.s), p).govs[id];
  return { ...c, tur, T, S, party, relate, unit, held, occ, copyOf };
}

test('dusman birlik ilde daha gucluyse il isgal altinda: sahibi vergi payini alamaz, tutan yarisini alir; hicbir sey karta yazilmaz, birlik gidince biter', () => {
  const c = war({ countries: ['TUR', 'GRC', 'SYR'] });
  const G = c.party('Batı', 'GRC');
  c.relate(c.T, G, 'hostile');
  const was = copy({ govs: c.s.govs, countries: c.s.countries });
  const id = c.unit(G, HATAY);
  assert.deepEqual(c.held(), [[HATAY, 'TUR', 'GRC', true, 'GRC']]);
  const [row] = heldList(c.s);
  near(row.share, 0.0145, 0.01, 'il-payi.json GSYIH payi');
  assert.deepEqual(row.units, [id]);
  const inc = c.view('TUR').money.parts.inc;
  near(c.occ('TUR'), -row.share * inc, 1e-9);
  near(c.occ('GRC'), conv((row.share * inc) / 2, 'TRY', 'EUR', c.s.settings.fx), 1e-6);
  // ekonomisi gizli ulkenin geliri dusmaninin kazancindan okunmaz: ilin resmi GSYIH'si, tutanin kendi vergi orani
  c.act('gov:update', { id: 'TUR', patch: { secret: ['econ'] } });
  const hidden = c.occ('GRC');
  near(hidden, (conv(row.usd, 'USD', 'EUR', c.s.settings.fx) * c.view('GRC').money.parts.inc) / c.gdp('GRC') / 2, 2e-3);
  c.act('gov:update', { id: 'TUR', patch: { baseIncome: c.s.govs.TUR.baseIncome * 2 } });
  assert.equal(c.occ('GRC'), hidden);
  for (let i = 0; i < 2; i++) c.undo();
  assert.deepEqual(copy({ govs: c.s.govs, countries: c.s.countries }), was, 'yalniz okunur');
  c.act('item:update', { id, patch: { geometry: { type: 'Point', coordinates: [34, 35.9] } } }); // deniz
  assert.deepEqual([c.held(), c.occ('TUR'), c.occ('GRC')], [[], undefined, undefined]);
});

test('guc kurali tesis isgalininki: savunan ve muttefik sayilir, tarafsiz ve ucak sayilmaz; milis tutarsa kimse kazanmaz; planlanan birlik tutmaz', () => {
  const c = war();
  const first = c.unit(c.S, HATAY, 9000);
  const def = c.unit(c.T, [36.2, 36.4], 5000);
  assert.equal(c.held().length, 1);
  const A = c.party('Dost');
  c.relate(A, c.T, 'ally');
  const ally = c.unit(A, [36.1, 36.1], 5000);
  assert.deepEqual(c.held(), [], 'savunan ve muttefigi birlikte daha guclu');
  c.act('item:delete', { id: ally });
  const N = c.party('Tarafsız');
  c.unit(N, [36.1, 36.1], 50000);
  assert.equal(c.held().length, 1, 'tarafsiz birlik sayilmaz');
  c.act('item:delete', { id: def });
  c.act('item:update', { id: first, patch: { status: 'planned' } });
  assert.deepEqual(c.held(), []);
  c.unit(c.S, ANTEP, 400, { category: 'fighter' });
  assert.deepEqual(c.held(), [], 'ucak il tutmaz');
  const M = c.party('Milis');
  c.act('faction:update', { id: M, patch: { country: '-' } });
  c.relate(M, c.T, 'hostile');
  c.unit(M, ADANA, 800);
  assert.deepEqual(c.held(), [[ADANA, 'TUR', '', true, '']]);
  assert.ok(c.occ('TUR') < 0);
  // iki dusman ayni ilde: guclu olan tutar
  c.unit(c.S, [35.5, 37.1], 900);
  assert.deepEqual(c.held(), [[ADANA, 'TUR', 'SYR', true, 'SYR']]);
});

test('kapilar: etki 0 iken ve kapisi acilmamis eski kartta isgal yok; eski kartta hicbir sayi oynamaz', () => {
  const c = war();
  const before = copy(c.view('TUR').money);
  c.unit(c.S, HATAY);
  c.act('session:balance', { patch: { economyImpact: 0 } });
  assert.deepEqual(c.held(), []);
  c.act('session:balance', { patch: { economyImpact: 1 } });
  assert.equal(c.held().length, 1);
  const g = c.s.govs.TUR;
  const { up: _u, ...anc } = g.model.anc; // eslint-disable-line no-unused-vars
  c.s.govs = { ...c.s.govs, TUR: normalizeGov({ ...g, model: { ...g.model, anc } }, 'TUR') };
  assert.deepEqual(c.held(), []);
  assert.equal(c.occ('TUR'), undefined);
  near(c.view('TUR').money.parts.inc, before.parts.inc);
});

test('gizlilik: sahibinin gormedigi birlik ona kayip, tutanin gormedigi birlik ona kazanc yazmaz; oteki ulkenin kopyasi isgalden hic degismez', () => {
  const c = war({ countries: ['TUR', 'SYR', 'GRC'] });
  const rival = makeProfile({ username: 'yunan', displayName: 'Yunanistan', role: 'delegate', passHash: HASH });
  c.s.profiles.push(rival);
  const seen = () => JSON.stringify([c.copyOf(rival, 'TUR'), c.copyOf(rival, 'SYR')], (k, v) => (['updatedAt'].includes(k) ? undefined : v));
  const id = c.unit(c.S, [38.5, 34.8]);
  const was = seen();
  const only = (p) => c.act('item:update', { id, patch: { visibility: { mode: 'custom', allowedProfiles: [p.id], allowedGroups: [] } } });
  c.act('item:update', { id, patch: { geometry: { type: 'Point', coordinates: AT[HATAY] } } });
  assert.equal(seen(), was);
  assert.deepEqual(c.copyOf(c.tur, 'TUR').held, { lost: [HATAY], held: [], gain: 0 });
  assert.deepEqual(c.copyOf(c.syr, 'SYR').held.held, [HATAY]);
  assert.equal(c.copyOf(rival, 'TUR').held, undefined);
  only(c.syr);
  assert.deepEqual(c.held(), [[HATAY, 'TUR', 'SYR', false, 'SYR']]);
  assert.deepEqual([c.copyOf(c.tur, 'TUR').held, c.occ('TUR')], [undefined, undefined]);
  only(c.tur);
  assert.deepEqual(c.held(), [[HATAY, 'TUR', 'SYR', true, '']]);
  assert.deepEqual([c.copyOf(c.syr, 'SYR').held, c.occ('SYR')], [undefined, undefined]);
  c.act('item:update', { id, patch: { visibility: ADM } });
  assert.deepEqual(c.held(), [[HATAY, 'TUR', 'SYR', false, '']], 'masa gorur, kimsenin parasi oynamaz');
  // savunan gizli birligi tutan ulke gormuyorsa parasindan okuyamaz
  c.act('item:update', { id, patch: { visibility: PUB } });
  c.unit(c.T, [36.2, 36.4], 90000, { visibility: { mode: 'custom', allowedProfiles: [c.tur.id], allowedGroups: [] } });
  assert.deepEqual(heldList(c.s).map((r) => [r.lost, r.gain]), [[false, ['SYR']]]);
});

test('birlik ile girince iki ulkenin delegesine kart yamasi gider; ilde kalan hareket gondermez', () => {
  const c = war();
  const id = c.unit(c.S, [38.5, 34.8]);
  const move = (at) => {
    const st = captureState(c.s);
    const res = c.act('item:update', { id, patch: { geometry: { type: 'Point', coordinates: at } } });
    return computeViewerPatches(c.s, st, res, [c.tur, c.syr].map((p) => [p, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]));
  };
  const cards = (out) => out.map((p) => (p && p.govs && p.govs.upsert ? p.govs.upsert.map((g) => [g.id, !!g.held]) : []));
  const enter = cards(move(AT[HATAY]));
  assert.ok(enter[0].some(([g, h]) => g === 'TUR' && h), JSON.stringify(enter));
  assert.ok(enter[1].some(([g, h]) => g === 'SYR' && h), JSON.stringify(enter));
  assert.deepEqual(cards(move([36.2, 36.3])), [[], []]);
  assert.ok(cards(move([38.5, 34.8]))[0].some(([g, h]) => g === 'TUR' && !h));
});

test('isgal karta karismaz: yeni denge, gercek veri, kapat ve ac, toprak devri ve gizleme isgal altindayken de ayni karti yazar', () => {
  const RUN = {
    denge: (c) => c.act('gov:model', { id: 'TUR', action: 'rebase' }),
    veri: (c) => c.act('gov:setup', { list: [{ id: 'TUR', kind: 'real', fill: true }] }),
    kapat: (c) => { c.act('gov:model', { id: 'TUR', action: 'off' }); c.act('gov:model', { id: 'TUR', action: 'on' }); },
    ver: (c) => c.give('TUR', 'SYR', provinceGeom(HATAY)),
    gizle: (c) => { c.act('country:update', { code: 'TUR', patch: { hidden: true, visibility: PUB } }); c.act('country:update', { code: 'TUR', patch: { hidden: false } }); },
  };
  const text = (g) => JSON.stringify(g, (k, v) => (['updatedAt', 'ledger', 'delegation', 'loans'].includes(k) ? undefined : v));
  for (const fill of [true, false]) for (const [name, run] of Object.entries(RUN)) {
    const [a, b] = [war({ fill }), war({ fill })];
    for (const [c, at] of [[a, [38.5, 34.8]], [b, HATAY]]) { c.unit(c.S, at); c.unit(c.S, at === HATAY ? ADANA : at); }
    run(a);
    run(b);
    for (const id of ['TUR', 'SYR']) {
      assert.equal(text(b.s.govs[id]), text(a.s.govs[id]), `${name} ${fill} ${id}`);
      // isgalin kazanci ya da kaybi o ayin acigini, dolayisiyla alinan borcu (fin) da oynatir (SPEC-v46 K4): ikisi disinda butce ayni
      const rest = (c) => { const m = c.view(id).money; return m.monthly - (m.parts.occ || 0) - (m.parts.fin || 0); };
      near(rest(b), rest(a), 1e-9, name);
    }
    assert.deepEqual(b.held().map((r) => r[0]), name === 'ver' ? [ADANA] : [HATAY, ADANA], 'verilen il artik isgal altinda degil');
  }
});

test('tutan ulke illerden en cok kendi gelirinin yarisini toplar; geliri girilmemisse GSYIH\'sinden', () => {
  for (const fill of [true, false]) {
    const c = war({ fill });
    for (const at of [HATAY, ANTEP, ADANA]) c.unit(c.S, at);
    const v = c.view('SYR');
    const own = fill ? v.money.parts.inc : (0.15 / 12) * v.card.econ.gdp;
    near(c.occ('SYR'), own / 2, 0.01, `${fill}`);
    assert.equal(worldInputs(c.s).of('SYR').land.held, 3);
  }
});

test('bolunmus ilde yalniz o ulkenin elindeki parca sayilir; kendi parcasinda duran birlik isgalci degildir; devletin ili de isgal edilir', () => {
  const c = war();
  const west = cross(provinceGeom(HATAY), box(35, 35, 36.25, 37.5));
  c.give('TUR', 'SYR', west);
  c.unit(c.S, [36.1, 36.15]);
  assert.deepEqual(c.held(), [], 'Suriye kendi topraginda');
  const whole = (() => { const d = war(); d.unit(d.S, [36.45, 36.3]); return heldList(d.s)[0].share; })();
  c.unit(c.S, [36.45, 36.3]);
  const [row] = heldList(c.s);
  assert.ok(row.share > 0.05 * whole && row.share < 0.95 * whole, `${row.share} / ${whole}`);
  // sinir kesilerek kurulan devlet: kendi tarafiyla
  const d = war();
  const east = cross(borderOf('TUR'), box(37.8, 34, 46, 43));
  const id = d.state(east);
  d.redraw('TUR', minus(borderOf('TUR'), east));
  const D = d.party('Doğu', id);
  d.relate(D, d.S, 'hostile');
  d.unit(d.S, [40.2, 37.9]);
  assert.equal(d.held().length, 1);
  assert.deepEqual(d.held()[0].slice(1), [id, 'SYR', true, 'SYR']);
  const s = heldList(d.s)[0].share;
  assert.ok(s > 0.03 && s < 0.5, `devletin icindeki pay: ${s}`);
});

test('on iki ay: kayip ay ay kasadan duser, deftere isgal kalemiyle yazilir; tek atlayis, ay ay ve gun gun iki ulkede de ayni sonucu verir', () => {
  const run = (occupied, step) => {
    const c = war();
    c.unit(c.S, occupied ? HATAY : [38.5, 34.8]);
    const go = (to) => c.act('session:update', { patch: { settings: { gameDate: to } } });
    if (step) for (let m = 0; m < 12; m += step) go(addM(c.s.settings.gameDate, step));
    else for (let d = new Date('2026-01-02T00:00:00Z'); d <= new Date('2027-01-01T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) go(d.toISOString().slice(0, 10));
    return c;
  };
  const [free, monthly, jump, daily] = [run(false, 1), run(true, 1), run(true, 12), run(true, 0)];
  const cash = (c, id) => c.s.govs[id].econ.budget;
  assert.ok(cash(monthly, 'TUR') < cash(free, 'TUR'));
  assert.ok(cash(monthly, 'SYR') > cash(free, 'SYR'));
  for (const c of [jump, daily]) for (const id of ['TUR', 'SYR']) near(cash(c, id), cash(monthly, id), 1e-7, id); // tutanin geliri her ay basinda yeniden bulunur
  assert.ok(monthly.s.govs.TUR.ledger.some((r) => r.src && r.src.occ < 0));
  assert.equal(free.s.govs.TUR.ledger.some((r) => r.src && r.src.occ), false);
});

test('GET gov-held yalniz Kriz Masasina cevap verir', () => {
  const c = war();
  c.unit(c.S, HATAY);
  const routes = {};
  let who = null;
  class HttpError extends Error { constructor(status) { super(String(status)); this.status = status; } }
  registerLandRoutes({ get: (path, fn) => { routes[path] = fn; } }, { tokenOf: () => who && { session: c.s, profile: who }, HttpError });
  const ask = (profile, sid = c.s.id) => {
    who = profile;
    let body = null;
    routes['/sessions/:sid/gov-held']({ params: { sid } }, { set() {}, json: (x) => { body = x; } });
    return body.held.map((r) => r.code);
  };
  assert.deepEqual(ask(c.admin), [HATAY]);
  assert.throws(() => ask(null), { status: 401 });
  assert.throws(() => ask(c.tur), { status: 404 });
  assert.throws(() => ask(c.admin, 'baska'), { status: 404 });
});
