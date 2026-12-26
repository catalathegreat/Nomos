// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v41 bolum 4, ekran: masanin notlarinin
// toprak planina yazilmasi (countries-share.js; payi SPEC-v46 2 ile sunucu bulur), isgal ve abluka izleyicisi, ikon paneli, ulke penceresi ozeti ve gizlilik. Planlar ve
// durumlar GERCEK sunucu kurallariyla calisir (server/ops.js); sahte olan yalniz sayfa (v25-komutanlik-ortak.js).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ctx, field, setWorld, store, map } from '../yardimcilar/v25-komutanlik-ortak.js';

const PT = await import('../../public/js/province-transfer-ui.js');
const CS = await import('../../public/js/countries-share.js');
const CD = await import('../../public/js/countries-draft.js');
const SW = await import('../../public/js/siege-watch.js');
const SU = await import('../../public/js/siege-ui.js');
const M = await import('../../public/js/gov-model.js');
const RD = await import('../../public/js/render.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const PUB = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const sq = (x, y, w = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]]] });
const marker = (id, lng, lat, economy = { kind: 'oil', owner: 'TUR' }) => ({ id, type: 'marker', title: id, geometry: { type: 'Point', coordinates: [lng, lat] }, economy });

before(async () => {
  setWorld();
  (await import('../../public/js/render.js')).initRender(ctx());
  (await import('../../public/js/pick.js')).initPick(ctx());
  (await import('../../public/js/draw.js')).initDraw(ctx());
  const core = await import('../../public/js/countries-core.js');
  try { core.initCountries({ ...ctx(), map }); } catch { /* L.canvas sahnede yok */ }
});

const IL = { id: 's_t1', rev: 1, name: 'Deneme', settings: { borderBase: 'il' } };
const NAMED = {
  TUR: { code: 'TUR', layerId: '', name: 'Türkiye', nameEn: 'Turkey', visibility: PUB },
  SYR: { code: 'SYR', layerId: '', name: 'Suriye', nameEn: 'Syria', visibility: PUB },
};
const RES = { ok: true, area: 5.5e9, receiverGeom: sq(36, 35, 2), givers: [{ key: 'country:TUR', geom: sq(30, 37, 3), whole: false, area: 5.5e9 }] };
const NOTE = { was: [0.07, 0.06], want: [0, 0], keep: ['i_liman0001'], shock: true };
const entry = (o = {}) => ({ entries: [{ from: 'TUR', ...NOTE, ...o }] });

test('4.3 plan: masanin notu verenin taslaginda, sinirla birlikte; acik olmayan ulkede de taslak; ikinci devir birincinin yanina ve sonraki sirayla', async () => {
  setWorld({ session: IL, countries: { ...NAMED } });
  const b = await PT.buildProvincePlan(['TUR-2289'], 'country:SYR', RES, '', entry());
  const tur = b.plan.countries.get('TUR');
  assert.deepEqual(tur.pending.govShare, [{ n: 1, from: 'TUR', ...NOTE, into: 'SYR' }]);
  assert.ok(tur.pending.geometry && b.plan.countries.get('SYR').pending.geometry);
  assert.equal(b.plan.steps.some((s) => s.kind.startsWith('gov:')), false, 'hemen calisan adim yok');
  // masa hicbir seyi degistirmediyse not yok, pay haritadan; sinir yine taslakta
  const auto = await PT.buildProvincePlan(['TUR-2289'], 'country:SYR', RES, '', { entries: [] });
  assert.doesNotMatch(JSON.stringify(auto.plan.steps), /govShare|gov:/);
  assert.ok(auto.plan.countries.get('TUR').pending.geometry);
  const off = await PT.buildProvincePlan(['TUR-2289'], 'country:SYR', RES, '', null);
  assert.doesNotMatch(JSON.stringify(off.plan.steps), /govShare|gov:/);
  // yalniz masaya acik ulkede sinir dogrudan yazilirdi: durum da degisecekse ikisi de taslakta
  setWorld({ session: IL, countries: { TUR: { ...NAMED.TUR, visibility: { mode: 'admin' } }, SYR: { ...NAMED.SYR, pending: { geometry: sq(1, 1), govShare: [{ n: 4, from: 'SYR', into: 'LBN', share: 0.1 }] } } } });
  const c = await PT.buildProvincePlan(['TUR-2289'], 'country:SYR', RES, '', entry());
  assert.equal(c.plan.countries.get('TUR').pending.govShare[0].n, 5, 'yayin bekleyen devirlerden sonra');
  assert.equal(c.plan.countries.get('TUR').geometry, undefined);
  assert.equal(c.plan.countries.get('SYR').pending.govShare.length, 1, 'eski devir kalir');
});

test('4.2 plan: yeni devlete not yeni kimlikle; butun topragi gidende birlesme yolu (govInto)', async () => {
  setWorld({ session: IL, countries: { ...NAMED } });
  const st = await PT.buildProvincePlan(['TUR-2289'], 'new', RES, 'Antakya', entry());
  const id = st.plan.steps.find((s) => s.kind === 'item:create').item.id;
  assert.deepEqual(st.plan.countries.get('TUR').pending.govShare, [{ n: 1, from: 'TUR', ...NOTE, into: id }]);
  const whole = { ...RES, givers: [{ key: 'country:TUR', geom: null, whole: true, area: 1 }] };
  const j = await PT.buildProvincePlan(['TUR-2289'], 'country:SYR', whole, '', { entries: [{ from: 'TUR', join: true }] });
  assert.equal(j.plan.countries.get('TUR').pending.govInto, 'SYR');
  assert.equal(j.plan.countries.get('TUR').pending.govShare, undefined);
});

test('4.3 plan: veren devlet ogesiyse not ayni islemin adiminda, silinecekse once; ulkeye giden devletin notu sahipsiz araliga; eski devir yeni sahibine', () => {
  const state = (id, title) => ({ id, type: 'polygon', kind: 'state', title, layerId: 'l1', geometry: sq(30, 37), visibility: PUB });
  const items = [state('i_a00000001', 'A'), state('i_b00000001', 'B')];
  setWorld({ session: IL, items, countries: { ...NAMED } });
  const plan = CD.newPlan();
  CD.planItemDelete(plan, 'i_a00000001');
  CS.planShares(plan, { entries: [{ from: 'i_a00000001', was: [1, 1], want: [0, 0] }] }, { kind: 'item', id: 'i_b00000001' });
  assert.deepEqual(plan.steps, [{ kind: 'gov:share', from: 'i_a00000001', was: [1, 1], want: [0, 0], into: 'i_b00000001' }, { kind: 'item:delete', id: 'i_a00000001' }]);
  const p1 = CD.newPlan();
  CS.planShares(p1, { entries: [{ from: 'i_a00000001', was: [0.3, 0.3], want: [0, 0] }] }, { kind: 'country', id: 'SYR' });
  assert.deepEqual(p1.steps, [{ kind: 'gov:share', from: 'i_a00000001', was: [0.3, 0.3], want: [0, 0], into: '' }], 'ulkenin siniri yayinla degisir: toprak arada sahipsiz');
  // devlet butunuyle SYR'ye gecerse onu doguran eski (payi yazili) devir dogrudan SYR'ye; ayni topragi yeniden soran pencerenin eski notu duser
  const pending = { geometry: sq(30, 37, 3), govShare: [{ n: 1, from: 'TUR', into: 'i_a00000001', share: 0.2, born: true }, { n: 2, from: 'TUR', into: 'i_a00000001', was: [0.1, 0.1], want: [0, 0] }] };
  setWorld({ session: IL, items, countries: { TUR: { ...NAMED.TUR, pending } } });
  const p3 = CD.newPlan();
  CD.planItemDelete(p3, 'i_a00000001');
  CS.planShares(p3, { entries: [{ from: 'i_a00000001', join: true }] }, { kind: 'country', id: 'SYR' });
  assert.deepEqual(p3.countries.get('TUR').pending.govShare.map((x) => x.into), ['SYR', 'SYR']);
  assert.deepEqual(p3.steps.map((s) => s.kind), ['gov:join', 'item:delete', 'country:update']);
  const p4 = CD.newPlan();
  CS.planShares(p4, { entries: [], gone: ['i_a00000001'] }, { kind: 'country', id: 'SYR' });
  assert.deepEqual(p4.countries.get('TUR').pending.govShare.map((x) => [x.n, x.into]), [[1, 'SYR']]);
});

test('4.1 pencere bolumu: sunucunun payi, tutarlar, kaydirici, notlar; kutu kapaninca not; durumu olmayan ulkede bolum hic cizilmez', async () => {
  const { el } = await import('../../public/js/ui.js');
  const core = await import('../../public/js/countries-core.js');
  const was = core.ctx.op;
  const asked = [];
  let shares = [{ from: 'TUR', share: [0.25, 0.2], home: null, items: ['i_liman0001'], small: false }];
  core.ctx.op = async (kind, payload) => { asked.push([kind, payload]); return { shares }; };
  try {
    const card = (id, currency, o = {}) => ({ id, currency, econ: { population: 8e6, gdp: 4e12, budget: 1e11, ...o }, baseIncome: 1e10 });
    const world = (o = {}) => setWorld({ session: { ...IL, settings: { ...IL.settings, fx: { v: 1, rates: { TRY: { perUsd: 40 } } } } }, countries: { ...NAMED }, items: [{ ...marker('i_liman0001', 31, 37.5), layerId: 'l1', visibility: PUB }],
      govs: { TUR: card('TUR', 'TRY'), SYR: card('SYR', 'SYP', { gdp: undefined }) }, ...o });
    world();
    const p = CS.sharePanel({ ui: { el } });
    const side = { kind: 'country', id: 'TUR', name: 'Türkiye', geom: sq(30, 36, 10) };
    const into = { kind: 'country', id: 'SYR', name: 'Suriye' };
    const view = { givers: [{ side, piece: sq(30, 36, 5), whole: false }], into, newName: '' };
    const done = p.set(view);
    assert.equal(p.busy(), true, 'hesap surerken onay yok');
    assert.equal(p.value(), null);
    await done;
    assert.equal(p.busy(), false);
    assert.equal(p.node.hidden, false);
    assert.deepEqual(asked[0], ['gov:land', { into: 'SYR', piece: { type: 'MultiPolygon', coordinates: [sq(30, 36, 5).coordinates] } }]);
    assert.match(p.node.textContent, /Türkiye: nüfusun %25, GSYİH'nin %20 kadarı, 1 tesis → Suriye/);
    assert.match(p.node.textContent, /Nüfus2\sMn/);
    assert.match(p.node.textContent, /İki para arasında kur yok: para paylaşılmaz/);
    assert.match(p.node.textContent, /toprak yayınlanınca değişir/);
    assert.deepEqual(p.value(), { entries: [], gone: [] }, 'pay haritadan: gonderilecek not yok');
    const slider = field(p.node, 'share.part');
    globalThis.requestAnimationFrame = globalThis.requestAnimationFrame || ((f) => { f(); return 0; });
    // kaydirici karesel: kucuk paylar da fareyle secilir; para payi ayni oranda; kaydirilan pay alan taraf degisince yerinde kalir
    assert.equal(slider.value, '50.3');
    await p.set({ ...view, into: { kind: 'country', id: 'LBN', name: 'Lübnan' } });
    assert.deepEqual(p.value().entries, []);
    const moved = field(p.node, 'share.part');
    for (const [v, share] of [['0', 0.001], ['10', 0.01], ['32', 0.101], ['100', 0.99]]) { moved.value = v; fire(moved, 'input'); assert.deepEqual(p.value().entries, [{ from: 'TUR', was: [0.25, 0.2], want: [share, (0.2 * share) / 0.25] }]); }
    moved.value = '32';
    fire(moved, 'input');
    await p.set(view);
    assert.equal(p.value().entries[0].want[0], 0.101);
    assert.match(p.node.textContent, /nüfusun %10, GSYİH'nin %8,1 kadarı/);
    const n = asked.length;
    await p.set({ ...view, newName: 'x' });
    assert.equal(asked.length, n, 'ayni parca ve alan yeniden sorulmaz');
    const on = field(p.node, 'share.on');
    on.checked = false;
    fire(on, 'change');
    assert.deepEqual(p.value().entries, [{ from: 'TUR', was: [0.25, 0.2], want: [0, 0], keep: ['i_liman0001'] }]);
    on.checked = true;
    // iller parca yerine kodlariyla sorulur; alanin durumu yoksa soylenir
    await p.set({ ...view, givers: [{ ...view.givers[0], provinces: ['TUR-2289'] }], into: { kind: 'country', id: 'LBN', name: 'Lübnan' } });
    assert.deepEqual(asked.at(-1), ['gov:land', { into: 'LBN', provinces: ['TUR-2289'] }]);
    assert.match(p.node.textContent, /Lübnan için ülke durumu yok: yalnız veren azalır/);
    // pay cok kucuk; karti olmayan verenin topragi resmi veriden
    shares = [{ from: 'TUR', share: [0.0002, 0.0001], home: null, items: [], small: true }, { from: 'IRQ', share: [0.1, 0.1], home: null, items: [], small: false }];
    await p.set({ ...view, givers: [{ side, piece: sq(30, 36, 1), whole: false }] });
    assert.match(p.node.textContent, /pay binde yarımdan az, ülke durumu değişmez/);
    assert.match(p.node.textContent, /için ülke durumu yok: Suriye bu toprağın resmi verisindeki nüfus ile büyür/); // SPEC-v48: Suriye'nin GSYIH'si bos, bos kalir
    // butun topragi giden ulke var olan tarafa katilir, sunucuya sorulmaz
    const m = asked.length;
    await p.set({ givers: [{ side, piece: sq(30, 36, 10), whole: true }], into });
    assert.equal(asked.length, m);
    assert.match(p.node.textContent, /Türkiye: ülke durumunun tamamı, 1 tesis → Suriye/);
    assert.deepEqual(p.value().entries, [{ from: 'TUR', join: true }]);
    // yalniz derecesi olan eski kart: sayi yok, kaydirici yok
    shares = [{ from: 'TUR', share: [0.25, 0.2], home: null, items: [], small: false }];
    world({ items: [], govs: { TUR: { id: 'TUR', welfare: { stability: 'low' } }, SYR: card('SYR', 'SYP') } });
    await p.set(view);
    assert.match(p.node.textContent, /Türkiye: paylaşılacak sayı yok → Suriye/);
    assert.equal(field(p.node, 'share.part'), null);
    world({ items: [], govs: undefined });
    await p.set(view);
    assert.equal(p.node.hidden, true);
    assert.equal(p.value(), null);
  } finally { core.ctx.op = was; }
});

// ---------------------------------------------------------------- isgal ve abluka ekrani

function siegeScene() {
  const masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  const s = newSessionData({ name: 'İşgal', admin: masa });
  const own = makeProfile({ username: 'turkiye', displayName: 'Türkiye', role: 'delegate', passHash: HASH });
  const rival = makeProfile({ username: 'suriye', displayName: 'Suriye', role: 'delegate', passHash: HASH });
  s.profiles.push(own, rival);
  const act = (kind, payload = {}) => applyOp(s, masa, { kind, ...payload }, {}).data;
  act('session:update', { patch: { settings: { gameDate: '2027-01-01' } } });
  const layer = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  act('gov:update', { id: 'TUR', patch: { currency: 'TRY', delegation: { profiles: [own.id] }, econ: { population: 8e7, gdp: 4e13, budget: 2e12 }, welfare: { stability: 'moderate', portAccess: 'moderate', energyProduction: 'moderate' }, baseIncome: 1e12, baseExpense: 1e12, model: { on: true } } });
  const [a, b] = ['Türk', 'Suriye'].map((name) => act('faction:create', { faction: { name } }).faction.id);
  act('faction:update', { id: a, patch: { country: 'TUR' } });
  act('faction:relations', { set: [{ a, b, relation: 'hostile' }] });
  const type = (category) => act('unitType:create', { unitType: { name: category, category } }).unitType.id;
  const types = { land: type('infantry'), sea: type('warship') };
  const put = (o) => act('item:create', { item: { type: 'marker', layerId: layer, icon: { key: 'zm:oil_field' }, ...o, geometry: { type: 'Point', coordinates: o.at } } }).item.id;
  const oil = put({ title: 'Saha', at: [41, 38], economy: { kind: 'oil', owner: 'TUR', income: 3e9, upkeep: 1e8, effects: [{ section: 'welfare', key: 'energyProduction', amount: 1 }] } });
  const port = put({ title: 'Liman', at: [36, 36], economy: { kind: 'port', owner: 'TUR', income: 4e9 } });
  const unit = (title, at, kind, more = {}) => put({ title, at, factionId: b, forces: [{ typeId: types[kind], count: 5000 }], ...more });
  const show = async (who = masa) => {
    const st = buildFullState(s);
    store.setState({ ...filterStateFor(st, who), ...(who === masa ? { profiles: st.profiles } : {}) });
    await SW.flushSiege();
  };
  return { s, act, masa, own, rival, oil, port, unit, show, put };
}
const asRaw = (id) => store.rawItem(id);

test('4.5 ekran: birlik konunca masada isaret, panelde neden ve gelir; ulke penceresinde ozet; birlik gidince biter', async () => {
  const c = siegeScene();
  SW.initSiegeWatch(ctx());
  await c.show();
  assert.equal(M.siegeNow() ? M.siegeNow().map.size : 0, 0);
  const u = c.unit('4. Tümen', [41.05, 38], 'land');
  const ships = c.unit('Filo', [35.7, 36], 'sea');
  await c.show();
  assert.deepEqual([...M.siegeNow().map].sort(), [[c.oil, 'occupied'], [c.port, 'blockaded']].sort());
  const badge = RD.markerBadgesHtml(asRaw(c.oil));
  assert.match(badge, /data-eco="siege"/);
  assert.match(RD.economyBadge(asRaw(c.oil)).tip, /İşgal altında: etkisiz/);
  assert.match(RD.economyBadge(asRaw(c.port)).tip, /Abluka altında: geliri dörtte bir/);
  const sent = [];
  const box = SU.siegeControls(asRaw(c.oil), M.conditionOf(asRaw(c.oil)), { write: (f) => sent.push(f({ ...asRaw(c.oil).economy })), money: (v) => `${v / 1e9} Mr` });
  assert.match(box[0].textContent, /İşgal altında.*4\. Tümen.*3 Mr yerine 0 Mr/);
  // "Çevredeki birlikler etkilesin" kapaninca yalniz nearby yazilir, oteki alanlar korunur; acilinca alan kalkar
  const near = box.map((n) => field(n, 'economy.nearby')).find(Boolean);
  assert.equal(near.checked, true);
  near.checked = false;
  fire(near, 'change');
  assert.deepEqual(sent[0], { ...asRaw(c.oil).economy, nearby: false });
  const strip = SU.siegeStrip({ owner: 'TUR', rows: M.facilityRows(store.raw, 'TUR', { desk: true }), desk: true, onShow() {}, write() {} });
  assert.match(strip.textContent, /1 tesis işgal altında, 1 liman abluka altında/);
  assert.match(strip.textContent, /Saha.*Liman/);
  c.act('items:delete', { ids: [u, ships] });
  await c.show();
  assert.equal(M.siegeNow() ? M.siegeNow().map.size : 0, 0);
  assert.equal(SU.siegeStrip({ owner: 'TUR', rows: M.facilityRows(store.raw, 'TUR', { desk: true }), desk: true, onShow() {}, write() {} }), null);
});

test('4.6 ekran: gizli birlik sayilmaz, masaya oneri; tek dokunusla sayilir ve biter; delege birligi, oneriyi ve nedeni okuyamaz', async () => {
  const c = siegeScene();
  c.unit('Hayalet Tugay', [41.05, 38], 'land', { visibility: { mode: 'admin' } });
  c.unit('Hayalet Filo', [35.7, 36], 'sea', { visibility: { mode: 'admin' } });
  await c.show();
  assert.equal(M.siegeNow().map.size, 0);
  assert.deepEqual(M.siegeNow().hidden.map((h) => [h.id, h.condition]).sort(), [[c.oil, 'occupied'], [c.port, 'blockaded']].sort());
  for (const [id, state, name] of [[c.oil, 'occupied', 'Hayalet Tugay'], [c.port, 'blockaded', 'Hayalet Filo']]) {
    const sent = [];
    const box = SU.siegeControls(asRaw(id), M.conditionOf(asRaw(id)), { write: (f) => sent.push(f({ ...asRaw(id).economy })), money: String });
    assert.match(box[0].textContent, new RegExp(name));
    fire(field(box[0], 'economy.siege.hand'), 'click');
    assert.deepEqual(sent[0], { ...asRaw(id).economy, state });
    c.act('item:update', { id, patch: { economy: sent[0] } });
    assert.equal(c.s.items.find((x) => x.id === id).economy.state, state, 'sunucu elle sayilani saklar');
  }
  await c.show();
  assert.equal(M.conditionOf(asRaw(c.oil)), 'occupied');
  assert.deepEqual(M.siegeNow().hidden, [], 'sayilan tesiste oneri kalmaz');
  const port = M.facilityRows(store.raw, 'TUR', { desk: true }).find((r) => r.id === c.port);
  assert.deepEqual([port.condition, port.net], ['blockaded', 1e9]);
  assert.equal(M.effectiveCard(store.raw.govs.TUR, store.raw, 'TUR').card.welfare.portAccess, 'inadequate', 'elle abluka da liman erisimini dusurur');
  // delege: hal gorunur, birlik adi ve oneri yok
  for (const who of [c.own, c.rival]) {
    await c.show(who);
    assert.equal(M.siegeNow(), null);
    assert.doesNotMatch(JSON.stringify(store.raw), /Hayalet/);
    const row = M.facilityRows(store.view(), 'TUR').find((r) => r.id === c.oil);
    assert.equal(row.condition, 'occupied');
    const strip = SU.siegeStrip({ owner: 'TUR', rows: M.facilityRows(store.view(), 'TUR'), desk: false, onShow() {}, write() {} });
    assert.match(strip.textContent, /1 tesis işgal altında/);
    assert.equal(strip.querySelectorAll('[data-field$=".count"]').length, 0);
  }
  // rakipte rozet yalniz isaret: yon, rakam ve etki yok
  const m = RD.economyBadge(store.view().itemsById.get(c.oil)).model;
  assert.deepEqual([m.siege, m.money, m.stab, m.other, m.nominal], ['occupied', null, null, false, 0]);
  await c.show();
  const end = SU.siegeControls(asRaw(c.oil), 'occupied', { write: (f) => c.act('item:update', { id: c.oil, patch: { economy: f({ ...asRaw(c.oil).economy }) } }), money: String });
  assert.match(end[0].textContent, /Kriz Masası böyle saydı/);
  fire(field(end[0], 'economy.siege.hand'), 'click');
  assert.equal(c.s.items.find((x) => x.id === c.oil).economy.state, undefined);
});

test('4.7 abluka ikonu: haritadaki abluka glifi tek tikla tesis olur ve liman erisimini iki basamak dusurur', async () => {
  const c = siegeScene();
  const E = await import('../../shared/economy.js');
  assert.equal(E.kindForGlyph('zm:blockade'), 'blockade');
  const id = c.put({ title: 'Abluka hattı', at: [35.5, 36.2], icon: { key: 'zm:blockade' }, economy: { kind: 'blockade', owner: 'TUR', effects: E.presetEffects('blockade') } });
  await c.show();
  const { card } = M.effectiveCard(store.raw.govs.TUR, store.raw, 'TUR');
  assert.equal(card.welfare.portAccess, 'inadequate');
  assert.match(RD.economyBadge(asRaw(id)).tip, /Dış liman erişimi -2|liman/i);
  // tesis olmayan turde cevre isareti yok
  const nodes = SU.siegeControls(asRaw(id), 'ok', { write() {}, money: String });
  assert.equal(nodes.some((n) => field(n, 'economy.nearby')), false);
});

test('kaynak: baglam notu, em dash yok, LF, her t( iki argumanli, yasak sozcuk yok; stil yalniz tema belirtecleri ve 44 px; motor acilista yuklenmez', () => {
  for (const f of ['public/js/countries-share.js', 'public/js/siege-watch.js', 'public/js/siege-ui.js', 'public/js/siege-mark.js', 'public/css/share.css', 'shared/gov-share.js', 'shared/share-entry.js', 'server/gov-share.js', 'server/land.js', 'server/land-owner.js', 'server/land-points.js', 'shared/land-weights.js']) {
    const src = read(f);
    assert.match(src.split('\n')[0], /Nomos: kurgusal Model BM kriz haritasi/, f);
    assert.equal(/—|\r/.test(src), false, `${f}: em dash ya da CRLF`);
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) assert.equal(m[2], ',', `${f}: tek dilli t('${m[1]}')`);
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'/g)) {
      assert.doesNotMatch(`${m[1]} ${m[2]}`, /fact[iıİI]on/iu);
      assert.doesNotMatch(m[2], /\b[Rr]ounds?\b/);
      assert.doesNotMatch(m[1], /(^|[^\p{L}])[Tt]ur(lar)?(ı|u|da|dan|a)?(?![\p{L}])/u);
    }
  }
  const css = read('public/css/share.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual(css.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi) || [], []);
  assert.match(css.slice(css.indexOf('@media (max-width: 720px)')), /min-height: 44px/);
  // para listesi ve bag motoru (shared/gov-share.js) yalniz pencere acilinca: statik ice aktarma yok
  for (const f of ['public/js/countries-share.js', 'public/js/siege-watch.js', 'shared/schema.js']) assert.doesNotMatch(read(f), /^import[^;]*(gov-share|world-inputs|econ-link)\.js/m, f);
});
