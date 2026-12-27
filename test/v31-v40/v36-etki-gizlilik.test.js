// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v36 asama 1A, gorunurluk (SPEC 3, 7.4, 7.5): delegasyon
// disi izleyiciye yalniz etkin deger (taban ve dokum yok), gizli bolumun etkisi yok, delegasyonda gizli ikon yalniz 'other'; tesisin
// etkileri yalniz sahibin delegasyonuna, turetilmis durum herkese; gercek zamanli kart yamasi (owner adaylari, etkisiz degisiklikte
// yama yok), sameForDelegates ve geri alin "widened" kurali etkileri rakam sayar. Rakamlar komitenin kurgusal senaryosudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { sameForDelegates } from '../../server/ops-helpers.js';
import { filterStateFor, viewOfItem, econContextFor, viewOfGov } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 25, lat = -22) => ({ type: 'Point', coordinates: [lng, lat] });
const W = (key, amount) => ({ section: 'welfare', key, amount });
const TAB = 'sekmeAnahtari_v36giz01';
const TAB2 = 'sekmeAnahtari_v36giz02';

function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Etki Gizlilik', admin });
  const d1 = makeProfile({ username: 'botsvana', displayName: 'Botsvana Heyeti', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const d2 = makeProfile({ username: 'namibya', displayName: 'Namibya Heyeti', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(d1, d2);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { by = admin, tab = TAB, ctx = {} } = {}) => {
    const before = by.role === 'admin' ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    if (before) history.record(s, { profile: by, tab, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = () => act('history:undo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  const pub = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const hid = act('layer:create', { layer: { name: 'Masa', visibility: { mode: 'admin' } } }).data.layer;
  const facility = (economy, { layer = pub, ...extra } = {}) => act('item:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(), title: 'Tesis', economy, ...extra } }).data.item;
  const full = (by) => filterStateFor(buildFullState(s), by);
  // Kriz Masasinin yaptigi islemin delegelere giden yamalari (sunucunun yayin yolu)
  const patches = (kind, payload, who = [d1, d2]) => {
    const before = captureState(s);
    const res = act(kind, payload);
    return computeViewerPatches(s, before, res, who.map((p) => [p, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]));
  };
  return { s, admin, d1, d2, act, undo, pub, hid, facility, full, patches };
}

const hasKey = (v, key) => JSON.stringify(v).includes(`"${key}"`);

// ---------------------------------------------------------------- SPEC 7.4

test('7.4: delegasyon disi izleyici yalniz etkin degeri gorur (taban ve dokum yok); sunum kipi de; Kriz Masasi ham karti alir', () => {
  const { s, act, d1, d2, facility, full, admin } = scene();
  act('gov:update', { id: 'BWA', patch: { visibility: { mode: 'public' }, delegation: { profiles: [d1.id] }, welfare: { stability: 'moderate' }, econ: { unemployed: 5000 } } });
  facility({ kind: 'institution', owner: 'BWA', effects: [W('stability', 1), { section: 'econ', key: 'unemployed', amount: -2000 }] });
  const other = full(d2).govs.BWA;
  assert.equal(other.welfare.stability, 'high');
  assert.equal(other.econ.unemployed, 3000);
  assert.equal('eff' in other, false, 'dokum yok');
  assert.equal(JSON.stringify(other).includes('moderate'), false, 'taban gitmez');
  assert.equal(JSON.stringify(other).includes('5000'), false);
  const pubView = filterStateFor(buildFullState(s), PUBLIC_VIEWER).govs.BWA;
  assert.equal(pubView.welfare.stability, 'high');
  assert.equal('eff' in pubView, false);
  const mine = full(d1).govs.BWA;
  assert.equal(mine.welfare.stability, 'high');
  assert.equal(mine.eff['welfare.stability'].base, 'moderate', 'delegasyon tabani dokumde gorur');
  assert.equal(mine.eff['econ.unemployed'].value, 3000);
  assert.equal(full(admin).govs.BWA.welfare.stability, 'moderate', 'Kriz Masasi ham durumdan istemcide hesaplar');
  assert.equal(s.govs.BWA.welfare.stability, 'moderate');
});

test('7.4: gizli bolumun ne degeri ne etkisi gider; delegasyon gizli bolumu etkin degerle gorur', () => {
  const { act, d1, d2, facility, full } = scene();
  act('gov:update', { id: 'BWA', patch: { visibility: { mode: 'public' }, delegation: { profiles: [d1.id] }, secret: ['welfare'], welfare: { stability: 'moderate' }, health: { housing: 'low' } } });
  facility({ kind: 'custom', owner: 'BWA', effects: [W('stability', 1), { section: 'health', key: 'housing', amount: 1 }] });
  const other = full(d2).govs.BWA;
  assert.equal('welfare' in other, false);
  assert.equal(other.health.housing, 'moderate', 'acik bolum etkin');
  assert.equal(hasKey(other, 'eff') || JSON.stringify(other).includes('stability'), false, 'gizli bolumun etkisi ve adi yok');
  const mine = full(d1).govs.BWA;
  assert.equal(mine.welfare.stability, 'high');
});

test('7.4: delegasyonda goremedigi ikon yalniz other toplamidir (kimlik, ad yok); gordugu ikon adlandirilir', () => {
  const { act, d1, facility, full, hid } = scene();
  act('gov:update', { id: 'BWA', patch: { delegation: { profiles: [d1.id] }, welfare: { stability: 'moderate', corruption: 'low' } } });
  const open = facility({ kind: 'institution', owner: 'BWA', effects: [W('stability', 1)] });
  const secret = facility({ kind: 'smuggling', owner: 'BWA', effects: [W('stability', -1), W('corruption', 1)] }, { layer: hid, title: 'Gizli Kacakci Agi', status: 'damaged' });
  const mine = full(d1).govs.BWA;
  assert.deepEqual(mine.eff['welfare.stability'].parts, [{ id: open.id, amount: 1, factor: 1 }]);
  assert.equal(mine.eff['welfare.stability'].other, -0.5);
  assert.equal(mine.welfare.stability, 'moderate', '+1 - 0,5 = 0,5: Orta');
  assert.deepEqual(mine.eff['welfare.corruption'].parts, []);
  assert.equal(mine.eff['welfare.corruption'].other, 0.5);
  const text = JSON.stringify(full(d1));
  assert.equal(text.includes(secret.id), false, 'gizli ikonun kimligi hicbir yerde yok');
  assert.equal(text.includes('Gizli Kacakci'), false);
});

test('3: economyView etkileri yalniz sahibin delegasyonuna verir; turetilmis durum (ikonun status alanindan) herkese', () => {
  const { s, act, d1, d2, facility, full } = scene();
  act('gov:update', { id: 'BWA', patch: { delegation: { profiles: [d1.id] }, currency: 'Pula' } });
  const f = facility({ kind: 'institution', owner: 'BWA', income: 5, effects: [W('stability', 1)] }, { status: 'damaged' });
  const v1 = full(d1).items.find((x) => x.id === f.id).economyView;
  const v2 = full(d2).items.find((x) => x.id === f.id).economyView;
  assert.deepEqual(v1, { kind: 'institution', owner: 'BWA', state: 'damaged', income: 5, effects: [W('stability', 1)] });
  assert.deepEqual(v2, { kind: 'institution', owner: 'BWA', state: 'damaged' });
  // tek oge kopyasi (op yaniti) da ayni kural
  const it = s.items.find((x) => x.id === f.id);
  assert.deepEqual(viewOfItem(d2, it, s.layers.find((l) => l.id === it.layerId), s.unitTypes, '', econContextFor(s, d2)).economyView, v2);
  act('item:update', { id: f.id, patch: { status: 'active' } });
  assert.equal('state' in full(d2).items.find((x) => x.id === f.id).economyView, false, 'calisan tesiste durum alani yok');
  act('item:update', { id: f.id, patch: { status: 'planned' } });
  assert.equal(full(d2).items.find((x) => x.id === f.id).economyView.state, 'planned');
  // econ baglami verilmezse etki uygulanmaz (guvenli varsayilan: taban gider, dokum yok)
  act('gov:update', { id: 'BWA', patch: { visibility: { mode: 'public' }, welfare: { stability: 'low' } } });
  assert.equal(viewOfGov(d2, s.govs.BWA, {}).welfare.stability, 'low');
});

// ---------------------------------------------------------------- SPEC 7.5 gercek zamanli yama

test('7.5: Kriz Masasi tesisi Hasarli yapinca public karti goren delegeye kart yamasi gider, economy gitmez; konum degisince kart yamasi yok', () => {
  const { act, d1, d2, facility, patches, hid } = scene();
  act('gov:update', { id: 'BWA', patch: { visibility: { mode: 'public' }, delegation: { profiles: [d1.id] }, welfare: { stability: 'moderate' } } });
  const f = facility({ kind: 'institution', owner: 'BWA', income: 9, effects: [W('stability', 1)] });
  const [p1, p2] = patches('item:update', { id: f.id, patch: { status: 'damaged' } });
  assert.deepEqual(p2.govs.upsert.map((g) => [g.id, g.welfare.stability]), [['BWA', 'moderate']]);
  assert.equal(hasKey(p2, 'economy'), false, 'ham tesis alani gitmez');
  assert.equal(hasKey(p2, 'effects'), false, 'etkiler delegasyon disina gitmez');
  assert.equal(hasKey(p2, 'eff'), false);
  assert.equal(p2.items.upsert[0].economyView.state, 'damaged');
  assert.equal(p1.govs.upsert[0].eff['welfare.stability'].sum, 0.5, 'delegasyona dokum');
  // etkisiz degisiklik (konum): kart yamasi gitmez
  const [q1, q2] = patches('item:update', { id: f.id, patch: { geometry: pt(26, -21) } });
  assert.equal(q1.govs, undefined);
  assert.equal(q2.govs, undefined);
  assert.ok(q2.items.upsert.length, 'konum yine gider');
  // silinen ikon da aday (onceki owner)
  act('item:update', { id: f.id, patch: { status: 'active' } });
  const [, s2] = patches('item:delete', { id: f.id });
  assert.deepEqual(s2.govs.upsert.map((x) => x.welfare.stability), ['moderate'], 'silinince Orta');
  assert.deepEqual(s2.items.remove, [f.id]);
  // gizli katmandaki tesis: delegasyon disina yalniz kart yamasi (ikon yok), etkin deger degisir
  const g = facility({ kind: 'unrest', owner: 'BWA', effects: [W('stability', -1)] }, { layer: hid });
  const [, r2] = patches('item:update', { id: g.id, patch: { status: 'destroyed' } });
  assert.equal(r2.items, undefined);
  assert.deepEqual(r2.govs.upsert.map((x) => x.welfare.stability), ['moderate'], 'Dusuk -> Orta');
  assert.equal(JSON.stringify(r2).includes(g.id), false, 'gizli ikonun kimligi yamada yok');
});

test('7.5: sahip degisince eski ve yeni ulkenin karti yamalanir; yalniz rakam degisince delegasyon disina yama yok', () => {
  const { act, d1, d2, facility, patches } = scene();
  for (const id of ['BWA', 'ZAF']) act('gov:update', { id, patch: { visibility: { mode: 'public' }, welfare: { stability: 'moderate' } } });
  act('gov:update', { id: 'BWA', patch: { delegation: { profiles: [d1.id] } } });
  const f = facility({ kind: 'institution', owner: 'BWA', income: 9, effects: [W('stability', 1)] });
  const [, p2] = patches('item:update', { id: f.id, patch: { economy: { kind: 'institution', owner: 'ZAF', income: 9, effects: [W('stability', 1)] } } });
  assert.deepEqual(p2.govs.upsert.map((x) => [x.id, x.welfare.stability]).sort(), [['BWA', 'moderate'], ['ZAF', 'high']]);
  const [q1, q2] = patches('item:update', { id: f.id, patch: { economy: { kind: 'institution', owner: 'ZAF', income: 10, effects: [W('stability', 1)] } } });
  assert.equal(q2, null, 'yalniz rakam: delegasyon disina hicbir sey');
  assert.equal(q1, null, 'ZAF delegasyonu yok');
  void d2;
});

// ---------------------------------------------------------------- sameForDelegates, geri al

// v36 1A incelemesi: etkiler gelir ve gider gibi yalniz delegasyona giden rakamdir; ortak damgayi oynatmaz (test/v36-etki-duzeltme)
test('3: sameForDelegates turetilmis durumu karsilastirir; yalniz rakam ya da yalniz etki ayni sayilir', () => {
  const base = { id: 'i_x', type: 'marker', title: 'T', economy: { kind: 'mine', owner: 'BWA', income: 5 } };
  assert.equal(sameForDelegates(base, { ...base, economy: { ...base.economy, income: 6 } }), true);
  assert.equal(sameForDelegates(base, { ...base, economy: { ...base.economy, effects: [W('mining', 1)] } }), true);
  assert.equal(sameForDelegates(base, { ...base, economy: { ...base.economy, state: 'damaged' } }), false);
  // eski economy.state damaged ile status damaged ayni turetilmis durumdur; status zaten ortak alan
  const a = { ...base, status: 'damaged' };
  assert.equal(sameForDelegates(a, { ...a, economy: { ...a.economy, state: 'damaged' } }), true);
});

test('3: geri al "widened" kurali etkileri rakam sayar: delegasyona sonradan giren eski etkiyi geri almayla gormez', () => {
  const skippedWhy = (r) => r.data.history.skipped.map((x) => `${x.kind}:${x.why}`);
  const { s, act, undo, d1, facility } = scene();
  const g = act('group:create', { group: { name: 'Botsvana heyeti' } }).data.group;
  act('gov:update', { id: 'BWA', patch: { delegation: { profiles: [], groups: [g.id] }, currency: 'Pula' } });
  const f = facility({ kind: 'institution', owner: 'BWA', effects: [W('stability', 1)] });
  act('item:update', { id: f.id, patch: { economy: { kind: 'institution', owner: 'BWA', effects: [W('stability', 2)] } } });
  act('profile:update', { id: d1.id, patch: { groupIds: [g.id] } }, { tab: TAB2 });
  assert.deepEqual(skippedWhy(undo()), ['items:widened']);
  assert.deepEqual(s.items.find((x) => x.id === f.id).economy.effects, [W('stability', 2)]);
});
