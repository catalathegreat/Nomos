// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 cekirdek, harita tarafi: tarafin ulkesi (1), isgal ve
// abluka (4.5, 4.6), izleyiciye gore kopya, ulkeler arasi baglarin ve alacaklinin gizliligi, yukleme yollari, geri al, birlesme ve
// komsuluk tablosu. Her islemden sonra dort izleyicinin yamasi uygulanir ve taze tam durumla karsilastirilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile, upgradeSession, roundContent } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { templateFromSession, sessionFromTemplate } from '../../server/template.js';
import { sessionFromProject, PROJECT_FORMAT } from '../../server/routes.js';
import { filterStateFor } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';
import { countryOfParty, partiesOfCountry, partyCountryIndex } from '../../shared/party-country.js';
import { worldInputs, siegeOf } from '../../shared/world-inputs.js';
import { legacy } from '../yardimcilar/v41-ortak.js';
import { econView } from '../../shared/econ-link.js';
import { normalizeEconomy, facilityNet, presetEffects, facilityCondition } from '../../shared/economy.js';
import { normalizeGov, redactGov } from '../../shared/gov.js';
import { addShock } from '../../shared/shocks.js';
import { normalizeTies } from '../../shared/ties.js';
import { neighboursOf, NEIGHBOUR_CODES } from '../../shared/neighbours.js';
import { neighbourTable, moduleText } from '../../tools/uretim/komsular.mjs';
import fs from 'node:fs';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'sekmeAnahtari_v41har01';
const D = '2026-03-01';
const SQ = { type: 'Polygon', coordinates: [[[20, -25], [24, -25], [24, -21], [20, -21], [20, -25]]] };
const ser = (x) => JSON.stringify(x);
const CARD = () => ({
  currency: 'USD',
  econ: { gdp: 1e12, gdpGrowth: 3, inflation: 8, interestRate: 10, population: 30e6, laborForce: 14e6, employed: 12e6, unemployed: 1.4e6, exports: 2e11, imports: 2e11, budget: 1e11, tariff: 5,
    foreignOwnership: 20, debt: 3e11 },
  welfare: { stability: 'moderate', portAccess: 'high', socialServices: 'moderate', education: 'moderate', governmentControl: 'moderate' }, health: { epidemicRisk: 'low' },
  baseIncome: 2e10, baseExpense: 1.9e10,
});

// Sahne: masa, iki delege (TUR ve GRC delegasyonu), bagsiz delege, gozlemci. Yama yolu her islemden sonra tam durumla ayni olmali
function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Harita', admin });
  const mk = (username, role = 'delegate') => makeProfile({ username, displayName: username, role, passHash: FAKE_HASH });
  const tur = mk('turkiye');
  const grc = mk('yunanistan');
  const other = mk('bagsiz');
  const obs = mk('basin', 'observer');
  s.profiles.push(tur, grc, other, obs);
  const who = [tur, grc, other, obs];
  const history = createHistory();
  let clock = 1_000_000;
  const full = (p) => filterStateFor(buildFullState(s), p);
  const views = new Map(who.map((p) => [p.id, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]));
  const held = new Map(who.map((p) => [p.id, full(p)]));
  let sent = new Map();
  const act = (kind, payload = {}, { ctx = {}, by = admin } = {}) => {
    const st = captureState(s);
    const before = captureHistory(s, st);
    const res = applyOp(s, by, { kind, ...payload }, kind.startsWith('history:') ? { history: history.forTab(s, admin, TAB) } : ctx);
    history.record(s, { profile: by, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    const out = res.broad ? who.map(() => null) : computeViewerPatches(s, st, res, who.map((p) => [p, views.get(p.id)]));
    sent = new Map(who.map((p, i) => [p.id, out[i]]));
    who.forEach((p, i) => {
      if (res.broad) { held.set(p.id, full(p)); return; }
      const h = held.get(p.id);
      const patch = out[i];
      if (patch) {
        const items = new Map(h.items.map((x) => [x.id, x]));
        for (const x of (patch.items || {}).upsert || []) items.set(x.id, x);
        for (const id of (patch.items || {}).remove || []) items.delete(id);
        const govs = { ...(h.govs || {}) };
        for (const x of (patch.govs || {}).upsert || []) govs[x.id] = x;
        for (const id of (patch.govs || {}).remove || []) delete govs[id];
        held.set(p.id, { ...h, items: [...items.values()], govs, session: patch.session ? { ...h.session, ...patch.session } : h.session });
      }
      const want = full(p);
      const now = held.get(p.id);
      const byId = (a) => Object.fromEntries(a.map((x) => [x.id, x]));
      assert.deepEqual(byId(now.items), byId(want.items), `${p.username} ${kind}: ikonlar`);
      assert.deepEqual(now.govs || {}, want.govs || {}, `${p.username} ${kind}: kartlar`);
      assert.deepEqual(now.session.settings, want.session.settings, `${p.username} ${kind}: ayarlar`);
    });
    return res;
  };
  act('session:update', { patch: { settings: { gameDate: D } } });
  act('layer:create', { layer: { name: 'Harita' } });
  act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } });
  act('unitType:create', { unitType: { name: 'Gemi', category: 'warship' } });
  const [foot, ship] = s.unitTypes.map((u) => u.id);
  const faction = (name, parties) => act('faction:create', { faction: { name, ...(parties ? { parties } : {}) } }).data.faction.id;
  const item = (o) => act('item:create', { item: { type: 'marker', layerId: s.layers[0].id, title: 'x', visibility: { mode: 'public' }, ...o } }).data.item.id;
  const unit = (factionId, count, at, o = {}) => item({ geometry: { type: 'Point', coordinates: at }, factionId, forces: [{ typeId: o.sea ? ship : foot, count }], title: 'Birlik', ...(o.vis ? { visibility: o.vis } : {}) });
  const fac = (kind, owner, at, o = {}) => item({ geometry: { type: 'Point', coordinates: at }, title: kind, economy: { kind, owner, income: 1e9, upkeep: 1e8, ...(presetEffects(kind) ? { effects: presetEffects(kind) } : {}), ...o } });
  const gov = (id, extra = {}) => act('gov:update', { id, patch: { ...CARD(), ...extra, model: { on: true } } });
  const view = (id) => econView({ ...s.govs[id], id }, { fx: s.settings.fx, gameDate: s.settings.gameDate, state: s });
  // Karti ya da ayari islemsiz yazar (islemleri sonraki kollarda); izleyiciler taze durumu almis sayilir
  const raw = (fn) => { fn(s); for (const p of who) held.set(p.id, full(p)); };
  return { s, admin, tur, grc, other, obs, act, raw, full, faction, unit, fac, item, gov, view, sent: (p) => sent.get(p.id), undo: () => act('history:undo'), redo: () => act('history:redo') };
}
const only = (...ps) => ({ mode: 'custom', allowedProfiles: ps.map((p) => p.id), allowedGroups: [] });
const deleg = (...ps) => ({ profiles: ps.map((p) => p.id), groups: [] });

// ---------------------------------------------------------------- tarafin ulkesi (1)

test('tarafin ulkesi: elle secim, "-", giris, ad (TR/EN, harf katlama), birden cok aday ve kartsiz ulke', () => {
  const k = scene();
  const { s } = k;
  k.gov('TUR', { delegation: deleg(k.tur) });
  k.gov('GRC', { delegation: deleg(k.grc) });
  k.gov('SYR');
  const byName = k.faction('SURİYE');
  const byNameEn = k.faction('syria');
  const bySign = k.faction('Kuzey Birliği', deleg(k.tur));
  const both = k.faction('Karma', deleg(k.tur, k.grc));
  const none = k.faction('Milis');
  const noCard = k.faction('Irak');
  const I = partyCountryIndex(s);
  assert.deepEqual([byName, byNameEn, bySign, both, none, noCard].map((id) => I.of(id).owner), ['SYR', 'SYR', 'TUR', '', '', '']);
  assert.equal(I.of(bySign).auto, true);
  k.act('faction:update', { id: both, patch: { country: 'IRQ' } });
  assert.deepEqual(partyCountryIndex(s).of(both), { owner: 'IRQ', auto: false });
  k.act('faction:update', { id: byName, patch: { country: '-' } });
  assert.equal(countryOfParty(s, byName), '');
  assert.deepEqual(partiesOfCountry(s, 'SYR'), [byNameEn]);
  k.act('faction:update', { id: byName, patch: { country: null } });
  assert.equal(countryOfParty(s, byName), 'SYR');
  assert.equal('country' in s.factions.find((f) => f.id === byName), false);
  assert.throws(() => k.act('faction:update', { id: byName, patch: { country: 'XXQ' } }));
  assert.throws(() => k.act('faction:update', { id: byName, patch: { country: 'i_yokyokyok' } }));
  // devlet ogesi: silinince secim kalkar (yuklemede de)
  const st = k.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: s.layers[0].id, title: 'Kuzey', geometry: SQ } }).data.item.id;
  k.act('faction:update', { id: none, patch: { country: st } });
  assert.equal(countryOfParty(s, none), st);
  k.act('item:delete', { id: st });
  assert.equal(countryOfParty(s, none), '');
  assert.equal(upgradeSession(JSON.parse(ser(s)), () => {}).factions.find((f) => f.id === none).country, undefined);
  // istemcinin durumunda da ayni sonuc (profiles publicProfile, ayarlar session.settings)
  const full = buildFullState(s);
  assert.deepEqual([...partyCountryIndex(full).all], [...partyCountryIndex(s).all]);
});

test('v46 oncesi kart: tarafi ulkeye baglamak tek basina gider dogurmaz: ordu capasi kayar; tek geri al', () => {
  const k = scene();
  k.gov('TUR');
  legacy(k);
  const f = k.faction('Ordu');
  k.unit(f, 400000, [33, 39]);
  const net = k.view('TUR').money.monthly;
  k.act('faction:update', { id: f, patch: { country: 'TUR' } });
  assert.equal(k.s.govs.TUR.model.anc.army, 400000);
  assert.equal(k.view('TUR').money.monthly, net);
  k.undo();
  assert.equal(k.s.govs.TUR.model.anc.army, 0);
  assert.equal(k.view('TUR').money.monthly, net);
  k.redo();
  k.unit(f, 100000, [33, 39]);
  assert.ok(k.view('TUR').money.parts.army > 0, 'sonradan eklenen birlik giderdir');
  k.act('faction:delete', { id: f });
  assert.equal(k.s.govs.TUR.model.anc.army, 0);
  assert.ok(Math.abs(k.view('TUR').money.monthly - net) < 1e-3);
});

// ---------------------------------------------------------------- isgal ve abluka (4.5, 4.6)

function war() {
  const k = scene();
  k.gov('TUR', { delegation: deleg(k.tur) });
  k.gov('GRC', { delegation: deleg(k.grc) });
  const a = k.faction('T', deleg(k.tur));
  const b = k.faction('G', deleg(k.grc));
  k.act('faction:relation', { a, b, relation: 'hostile' });
  return { ...k, a, b };
}
const stateOf = (k, p, id) => k.full(p).items.find((x) => x.id === id).economyView.state;

test('isgal: dusman kara birligi 15 km icinde ve dosttan guclu; gelir ve etki 0, gider surer; birlik gidince biter; karta ve ikona yazilmaz', () => {
  const k = war();
  const oil = k.fac('oil', 'TUR', [30, 39], { effects: [{ section: 'welfare', key: 'stability', amount: 1 }] });
  assert.equal(k.view('TUR').card.welfare.stability, 'high');
  const net = k.view('TUR').money.parts.fac;
  const saved = ser([k.s.govs.TUR, k.s.items.find((x) => x.id === oil)]);
  const u = k.unit(k.b, 1000, [30.1, 39]); // ~8,6 km
  assert.equal(worldInputs(k.s).condition(k.s.items.find((x) => x.id === oil)), 'occupied');
  assert.equal(k.view('TUR').card.welfare.stability, 'moderate');
  assert.equal(k.view('TUR').money.parts.fac, -1e8);
  assert.equal(net, 9e8);
  assert.equal(ser([k.s.govs.TUR, k.s.items.find((x) => x.id === oil)]), saved, 'hicbir sey yazilmaz');
  for (const p of [k.tur, k.grc, k.other]) assert.equal(stateOf(k, p, oil), 'occupied', p.username);
  assert.equal(k.full(k.tur).govs.TUR.money.parts.fac, -1e8);
  const guard = k.unit(k.a, 3000, [30, 39.05]);
  assert.equal(stateOf(k, k.tur, oil), undefined, 'dost birlik daha guclu');
  k.act('item:delete', { id: guard });
  k.act('item:update', { id: u, patch: { geometry: { type: 'Point', coordinates: [30.3, 39] } } });
  assert.equal(stateOf(k, k.tur, oil), undefined, '15 km disinda');
  k.act('item:update', { id: u, patch: { geometry: { type: 'Point', coordinates: [30.05, 39] } } });
  assert.equal(stateOf(k, k.tur, oil), 'occupied');
  k.act('faction:relation', { a: k.a, b: k.b, relation: 'ceasefire' });
  assert.equal(stateOf(k, k.tur, oil), 'occupied', 'SPEC-v47: ateskeste ordu yerinde kalir, isgal surer');
  k.undo();
  k.act('faction:relation', { a: k.a, b: k.b, relation: 'neutral' });
  assert.equal(stateOf(k, k.tur, oil), undefined, 'baris isgali bitirir');
  k.undo();
  assert.equal(stateOf(k, k.tur, oil), 'occupied');
  const it = k.s.items.find((x) => x.id === oil);
  k.act('item:update', { id: oil, patch: { economy: { ...it.economy, nearby: false } } });
  assert.equal(stateOf(k, k.tur, oil), undefined, '"Çevredeki birlikler etkilesin" kapali');
});

test('abluka: dusman gemisi limana 100 km icinde; gelir dortte bir, liman erisimi etkisi yok ve iki basamak dusuk; ithalat ve ihracat duser; isgal once gelir', () => {
  const k = war();
  const port = k.fac('port', 'TUR', [27, 38.4]);
  const a = k.view('TUR');
  assert.equal(a.card.welfare.portAccess, 'veryHigh');
  k.unit(k.b, 5, [26.2, 38.4], { sea: true }); // ~70 km
  const b = k.view('TUR');
  assert.equal(stateOf(k, k.tur, port), 'blockaded');
  assert.equal(b.card.welfare.portAccess, 'low', 'taban Yüksek, liman etkisi yok, iki basamak dusuk');
  assert.equal(b.money.parts.fac, 0.25e9 - 1e8);
  assert.ok(b.card.econ.imports < a.card.econ.imports && b.card.econ.exports < a.card.econ.exports);
  // iki limandan biri: bir basamak
  k.fac('port', 'TUR', [36, 36.6]);
  assert.equal(k.view('TUR').card.welfare.portAccess, 'high', 'taban + calisan liman 1 - abluka 1');
  k.unit(k.b, 400, [27.02, 38.4]);
  assert.equal(stateOf(k, k.tur, port), 'occupied');
  // abluka kara birligiyle olmaz, petrol sahasi gemiyle isgal edilmez
  const oil = k.fac('oil', 'TUR', [26.3, 38.4]);
  assert.equal(stateOf(k, k.tur, oil), undefined);
});

test('gizlilik: sahibinin delegasyonunun gormedigi birlik sayilmaz, masaya oneri; birligi gormeyen izleyicide tesis eski halinde durur', () => {
  const k = war();
  const oil = k.fac('oil', 'TUR', [30, 39]);
  const before = ser(k.full(k.tur));
  const hid = k.unit(k.b, 5000, [30.02, 39], { vis: only(k.grc) });
  assert.equal(ser(k.sent(k.tur)), 'null', 'delegasyona hicbir ileti gitmez');
  assert.equal(ser({ ...k.full(k.tur), session: null }), ser({ ...JSON.parse(before), session: null }));
  assert.equal(stateOf(k, k.grc, oil), undefined);
  assert.deepEqual(siegeOf(k.s).hidden, [{ id: oil, owner: 'TUR', condition: 'occupied' }]);
  // delegasyon gorunce sayilir; gormeyen ucuncu izleyicide tesis calisir durur ve ona ileti gitmez
  k.act('item:update', { id: hid, patch: { visibility: only(k.grc, k.tur) } });
  assert.equal(stateOf(k, k.tur, oil), 'occupied');
  assert.equal(stateOf(k, k.grc, oil), 'occupied');
  for (const p of [k.other, k.obs, PUBLIC_VIEWER]) assert.equal(stateOf(k, p, oil), undefined);
  assert.deepEqual(siegeOf(k.s).hidden, []);
  // SPEC-v49 P-1: sahibi kendi guclu birligini gormuyorsa tesis onda isgalli durur, masa gercegi okur; birlik gorununce biter
  assert.equal(siegeOf(k.s).doubt.size, 0);
  const own = k.unit(k.a, 9000, [30, 39.01], { vis: only(k.grc) });
  assert.equal(stateOf(k, k.tur, oil), 'occupied');
  assert.deepEqual([...siegeOf(k.s).doubt], [[oil, [own]]]);
  k.act('item:update', { id: own, patch: { visibility: only(k.grc, k.tur) } });
  assert.deepEqual([siegeOf(k.s).map.size, siegeOf(k.s).doubt.size], [0, 0]);
  k.act('item:delete', { id: own });
  // ucuncu izleyici zayif birligi gorur, sonucu belirleyen gizli birligi gormez: isgal yazilmaz
  k.unit(k.a, 100, [30, 39.02]);
  k.unit(k.b, 10, [30, 39.03]);
  assert.equal(stateOf(k, k.other, oil), undefined);
  assert.equal(stateOf(k, k.tur, oil), 'occupied');
  // delegasyonu olmayan ulkede butun birlikler sayilir
  k.act('faction:update', { id: k.a, patch: { country: 'TUR' } });
  k.act('gov:update', { id: 'TUR', patch: { delegation: null } });
  k.act('item:update', { id: hid, patch: { visibility: only(k.grc) } });
  assert.equal(worldInputs(k.s).siege.map.get(oil), 'occupied');
  // masa "işgal edildi say": economy.state herkese acik
  const it = k.s.items.find((x) => x.id === oil);
  k.act('item:update', { id: oil, patch: { economy: { ...it.economy, state: 'occupied' } } });
  assert.equal(stateOf(k, k.obs, oil), 'occupied');
});

test('v41 oncesi kart: birlik tesisin yaninda olsa da hicbir sayi oynamaz; ilk tarih ilerlemesinden sonra sayilir', () => {
  const k = war();
  const oil = k.fac('oil', 'TUR', [30, 39]);
  k.unit(k.b, 5000, [30.02, 39]);
  const { army: _a, ...anc } = k.s.govs.TUR.model.anc; // eslint-disable-line no-unused-vars
  k.raw((x) => { x.govs = { ...x.govs, TUR: { ...x.govs.TUR, model: { ...x.govs.TUR.model, anc } } }; });
  const s = upgradeSession(JSON.parse(ser(k.s)), () => {});
  assert.equal(ser(s), ser(k.s), 'acilista yazilmaz');
  assert.equal(filterStateFor(buildFullState(s), k.tur).items.find((x) => x.id === oil).economyView.state, undefined);
  assert.equal(worldInputs(s).of('TUR').facilityNets[0], 9e8);
  applyOp(s, k.admin, { kind: 'session:update', patch: { settings: { gameDate: '2026-03-02' } } });
  assert.equal(s.govs.TUR.model.anc.army, 0);
  assert.equal(filterStateFor(buildFullState(s), k.tur).items.find((x) => x.id === oil).economyView.state, 'occupied');
});

test('abluka ikonu turu: hazir etki liman erisimi -2; alan sozlugu: nearby yalniz false, state occupied', () => {
  assert.deepEqual(presetEffects('blockade'), [{ section: 'welfare', key: 'portAccess', amount: -2 }]);
  assert.deepEqual(normalizeEconomy({ kind: 'port', nearby: true }), { kind: 'port' });
  assert.deepEqual(normalizeEconomy({ kind: 'port', nearby: false, state: 'occupied' }), { kind: 'port', state: 'occupied', nearby: false });
  assert.equal(facilityNet({ economy: { kind: 'port', income: 100, upkeep: 30, state: 'occupied' } }), -30);
  assert.equal(facilityCondition({ id: 'x', status: 'destroyed', economy: {} }, new Map([['x', 'occupied']])), 'destroyed');
  const k = scene();
  k.gov('TUR');
  k.fac('blockade', 'TUR', [27, 38], { income: 0, upkeep: 0 });
  assert.equal(k.view('TUR').card.welfare.portAccess, 'low');
});

// ---------------------------------------------------------------- ulkeler arasi baglar ve sarsintilarin gizliligi

test('gizlilik: bag iki ulkeyi de gorene gider, buyukluk payi hic gitmez; gizli alacakli adsiz; sarsinti ve politika ham gitmez', () => {
  const k = war();
  const st = k.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: k.s.layers[0].id, title: 'Gizli Cumhuriyet', geometry: SQ, visibility: only(k.grc) } }).data.item.id;
  k.gov(st);
  const set = (ties) => {
    const st0 = captureState(k.s);
    k.s.settings = { ...k.s.settings, ties: normalizeTies(ties) };
    const views = [k.tur, k.grc].map((p) => [p, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]);
    const changed = { items: new Set(), layers: new Set(), countries: new Set(), profiles: new Set(), groups: new Set(), palette: new Set(), factions: new Set(), unitTypes: new Set(), battles: new Set(), govs: new Set(), session: true };
    return computeViewerPatches(k.s, st0, { changed }, views);
  };
  const [p1, p2] = set([{ a: 'TUR', b: 'GRC', kind: 'sanction', w: 0.5, at: D }, { a: st, b: 'TUR', kind: 'sanction', w: 0.9 }]);
  assert.deepEqual(p1.session.settings.ties, [{ a: 'TUR', b: 'GRC', kind: 'sanction', at: D }]);
  assert.equal(p2.session.settings.ties.length, 2);
  assert.deepEqual(p1.govs.upsert.map((g) => g.id).sort(), ['GRC', 'TUR'], 'kartlarin etkin degeri ayni yamada');
  assert.equal(ser(k.full(k.tur)).includes(st), false, 'gizli devletin kimligi hicbir alanda yok');
  const why = k.full(k.tur).govs.TUR.why['econ.exports'].links.find((l) => l.id === 'B67');
  assert.equal(typeof why.d, 'number', 'delegasyon toplami gorur, adi gormez');
  assert.equal(k.full(k.other).govs.TUR.why, undefined);
  assert.equal(ser(filterStateFor(buildFullState(k.s), PUBLIC_VIEWER)).includes('"w"'), false);
  // yalniz gizli bag degisince onu gormeyene ayar iletisi gitmez
  const [q1] = set([{ a: 'TUR', b: 'GRC', kind: 'sanction', w: 0.5, at: D }, { a: st, b: 'TUR', kind: 'sanction', w: 0.9 }, { a: st, b: 'GRC', kind: 'trade' }]);
  assert.equal(q1 && q1.session, undefined, 'gizli bag eklenince TUR delegesine ayar gitmez');
  // alacakli gizli devlet
  k.s.govs = { ...k.s.govs, TUR: normalizeGov({ ...addShock(k.s.govs.TUR, 'war', 80, D), loans: [{ k: 'abcd', cur: 'USD', amount: 5, rate: 1, lender: st }], policy: { tax: 2 } }, 'TUR') };
  const g = k.full(k.tur).govs.TUR;
  assert.equal(g.loans[0].lender, 'gizli_000000');
  assert.equal(k.full(k.grc).govs.TUR.loans[0].lender, st);
  assert.ok(g.calc.warFatigue > 30 && k.full(k.other).govs.TUR.calc.warFatigue === g.calc.warFatigue);
  for (const p of [k.tur, k.other]) for (const x of ['shocks', 'model']) assert.equal(x in k.full(p).govs.TUR, false, x);
  k.s.govs = { ...k.s.govs, TUR: { ...k.s.govs.TUR, secret: ['econ'] } };
  const r = k.full(k.other).govs.TUR;
  for (const x of ['policy', 'loans', 'calc', 'econ']) assert.equal(x in r, false, x);
  assert.equal(redactGov(k.s.govs.TUR, {}).policy, undefined);
  assert.throws(() => k.act('session:update', { patch: { settings: { ties: [] } } }));
});

// ---------------------------------------------------------------- yukleme yollari, geri al, birlesme

function rich() {
  const k = war();
  k.act('faction:update', { id: k.b, patch: { country: 'GRC' } });
  k.act('gov:update', { id: 'TUR', patch: { policy: { tax: 1, spend: -2 }, parties: [{ name: 'A', support: 55, inGov: true }, { name: 'B', support: 45 }] } });
  k.raw((s) => {
    s.settings = { ...s.settings, ties: normalizeTies([{ a: 'TUR', b: 'GRC', kind: 'sanction', at: D, w: 0.5 }]) };
    let g = addShock(addShock(s.govs.TUR, 'war', 80, D), 'crisis', 30, D);
    g = normalizeGov({ ...g, loans: [{ k: 'abcd', cur: 'USD', amount: 1e9, rate: 5, due: '2027-01-01', lender: 'GRC' }], model: { ...g.model, guests: 12000 } }, 'TUR');
    s.govs = { ...s.govs, TUR: g };
  });
  k.act('session:balance', { patch: { economyImpact: 1.5 } });
  k.fac('port', 'TUR', [27, 38.4], { nearby: false });
  return k;
}
const assertRich = (s, label, dated = true) => {
  const g = s.govs.TUR;
  assert.deepEqual(g.policy, { tax: 1, spend: -2 }, label);
  assert.deepEqual(g.parties.map((p) => p.support), [55, 45], label);
  assert.equal(g.loans[0].lender, 'GRC', label);
  assert.equal(g.model.guests, 12000, label);
  assert.equal(g.model.anc.army, 0, label);
  assert.equal(g.model.anc.sup, 55, label);
  if (dated) assert.deepEqual(g.shocks, { war: { v: 80, at: D }, crisis: { v: 30, at: D } }, label);
  else assert.equal(g.shocks, undefined, label);
  assert.equal(s.settings.ties.length, 1, label);
  assert.equal(s.balance.economyImpact, 1.5, label);
  assert.equal(s.items.find((x) => x.economy).economy.nearby, false, label);
  assert.equal(s.factions[1].country, 'GRC', label);
};

test('yukleme yollari: oturum dosyasi bayt bayt ayni; sablon, kayit noktasi, yedek ve proje yeni alanlari tasir', () => {
  const k = rich();
  assertRich(k.s, 'oturum');
  const text = ser(k.s);
  assert.equal(ser(upgradeSession(JSON.parse(text), () => {})), text);
  for (const withDates of [true, false]) {
    const { doc } = templateFromSession(k.s, { withDates });
    const fresh = sessionFromTemplate(JSON.parse(ser(doc)), { name: 'Yeni', admin: k.admin });
    assertRich(fresh, `sablon ${withDates}`, withDates);
    assert.equal('at' in fresh.settings.ties[0], withDates);
  }
  const data = JSON.parse(ser(roundContent(k.s)));
  k.act('snapshot:create', { name: 'Önce' });
  const wipe = () => {
    k.raw((s) => { s.settings = { ...s.settings }; delete s.settings.ties; });
    k.act('gov:update', { id: 'TUR', patch: { policy: null, parties: null } });
    k.act('faction:update', { id: k.b, patch: { country: '-' } });
  };
  wipe();
  k.act('snapshot:restore', { id: k.s.snapshots.at(-1).id });
  assertRich(k.s, 'kayit noktasi');
  wipe();
  k.act('backup:restore', { id: '20261215-101010-000' }, { ctx: { backup: { id: '20261215-101010-000', createdAt: 1, data } } });
  assertRich(k.s, 'yedek');
  // bag tasiyan kayitta bos liste baglari siler, alani olmayan eski kayitta bugunku kalir
  const { ties: _t, ...old } = data; // eslint-disable-line no-unused-vars
  k.act('backup:restore', { id: '20261215-101010-000' }, { ctx: { backup: { id: '20261215-101010-000', createdAt: 1, data: old } } });
  assert.equal(k.s.settings.ties.length, 1);
  k.act('backup:restore', { id: '20261215-101010-000' }, { ctx: { backup: { id: '20261215-101010-000', createdAt: 1, data: { ...data, ties: [] } } } });
  assert.equal(k.s.settings.ties, undefined);
  const r = rich();
  const { profiles, groups } = r.s;
  const project = JSON.parse(ser({ format: PROJECT_FORMAT, version: 1, name: 'P', ...r.s, profiles, groups }));
  assertRich(sessionFromProject(project), 'proje');
});

test('tarih ilerlemesi tek geri al: kasa, capa, goc, bag payi ve alacakli kasasi birlikte doner; ileri al aynisini verir', () => {
  const k = rich();
  const snap = () => ser([k.s.govs, k.s.settings]);
  const strip = (x) => x.replace(/"updatedAt":\d+,?/g, '');
  const a = strip(snap());
  k.act('session:update', { patch: { settings: { gameDate: '2027-02-10' } } });
  const b = strip(snap());
  assert.notEqual(a, b);
  assert.ok(k.s.govs.GRC.ledger.some((r) => r.loan && r.loan.kind === 'in'));
  k.undo();
  assert.equal(strip(snap()), a);
  k.redo();
  assert.equal(strip(snap()), b);
});

for (const old of [true, false]) test(`birlesme${old ? ' (v46 oncesi kartlar)' : ''}: katilan ulkenin sarsintisi ve ordusu hesaba girer, ekrandaki toplam sicramaz; alacakli kalan ulke olur`, () => {
  const k = war();
  k.unit(k.b, 250000, [22, 39]);
  if (old) k.raw(() => { for (const id of ['TUR', 'GRC']) legacy(k, id); });
  k.gov('IRQ');
  k.raw((s) => {
    s.govs = { ...s.govs, GRC: addShock(s.govs.GRC, 'war', 90, D), IRQ: { ...s.govs.IRQ, loans: [{ k: 'abcd', cur: 'USD', amount: 1e9, rate: 5, lender: 'GRC' }] } };
  });
  const [x, y] = ['TUR', 'GRC'].map((id) => k.view(id).money.parts);
  k.act('gov:join', { from: 'GRC', into: 'TUR' });
  const v = k.view('TUR');
  if (old) {
    assert.equal(v.money.parts.army, undefined, 'birlesme ordu gideri dogurmaz');
    assert.equal(k.s.govs.TUR.model.anc.army, 250000);
  } else {
    assert.ok(y.army > 0 && Math.abs(v.money.parts.army / y.army - 1) < 1e-6, 'katilan ordunun gideri aynen gecer');
    assert.equal(k.s.govs.TUR.model.anc.army, 0);
  }
  assert.equal(countryOfParty(k.s, k.b), 'TUR', 'katilan ulkenin tarafi kalan ulkenin olur');
  assert.ok(Math.abs(k.s.govs.TUR.shocks.war.v - 45) < 0.1, 'nufusla agirlikli yorgunluk');
  assert.ok(Math.abs(v.money.parts.exp / (x.exp + y.exp) - 1) < 0.01);
  assert.equal(k.s.govs.IRQ.loans[0].lender, 'TUR');
  k.undo();
  assert.equal(countryOfParty(k.s, k.b), 'GRC');
  assert.equal(k.s.govs.IRQ.loans[0].lender, 'GRC');
});

// ---------------------------------------------------------------- komsuluk tablosu

test('komsuluk: tablo aracla uretilenle ayni, simetrik; bilinen komsular', () => {
  assert.equal(fs.readFileSync(new URL('../../shared/neighbours.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'), moduleText(neighbourTable()));
  for (const a of NEIGHBOUR_CODES) for (const b of neighboursOf(a)) assert.ok(neighboursOf(b).includes(a), `${a} ${b}`);
  assert.deepEqual(neighboursOf('TUR'), ['ARM', 'AZE', 'BGR', 'GEO', 'GRC', 'IRN', 'IRQ', 'SYR']);
  assert.deepEqual(neighboursOf('ISL'), []);
  assert.deepEqual(neighboursOf('i_abcdefgh'), []);
});
