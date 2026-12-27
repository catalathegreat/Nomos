// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v31 duzeltme 2 (sunucu): bagimsiz dogrulayicinin
// bulgulari. B1: siralanmamis katmanin ilk siralamasi (ve geri alinisi) yalniz gizli ogeyi tasiyorsa delegeye hicbir cerceve
// gitmez (alan yalniz gorunen sira dizi sirasindan farkliysa tasinir; tam durum ve yama ayni kural). B3: siralama geri
// alininca sonradan eklenen oge sonda kalir; aradaki baska sekme degisikligi de. B4: buyuk ve yinelenen ids/moveIds
// dogrusal. B2: siralanmamis katmanda siralama disi islem katmani profil basina suzmez; siralanmis katmanda baslik degisikligi
// yalniz o ogeyi dogru numarayla gonderir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile, sessionMeta } from '../../server/ops.js';
import * as RT from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { normalizeItem, publicProfile } from '../../shared/schema.js';
import { filterStateFor } from '../../shared/visibility.js';
import { sortByListOrder } from '../../shared/list-order.js';

const { captureState } = RT;
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = () => ({ type: 'Point', coordinates: [35.5, 33.9] });
const TAB = 'sekmeAnahtari_duz2_0001';
const TAB2 = 'sekmeAnahtari_duz2_0002';

function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const obs = makeProfile({ username: 'izle', displayName: 'Gözlemci', role: 'observer', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Sıra', admin });
  s.profiles.push(d, obs);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { by = admin, tab = TAB, ctx = {} } = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    if (!res.readOnly) history.record(s, { profile: by, tab, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const hist = (dir, { by = admin, tab = TAB } = {}) => act(dir === 'undo' ? 'history:undo' : 'history:redo', {}, { by, tab, ctx: { history: history.forTab(s, by, tab) } });
  const layer = (name, extra = {}) => act('layer:create', { layer: { name, visibility: { mode: 'public' }, ...extra } }).data.layer;
  const mk = (layerId, title, extra = {}, by = admin) => act('item:create', { item: { type: 'marker', layerId, title, geometry: pt(), ...extra } }, { by }).data.item;
  const itemOf = (id) => s.items.find((x) => x.id === id) || null;
  const order = (layerId) => sortByListOrder(s.items.filter((it) => it.layerId === layerId)).map((it) => it.title);
  return { s, admin, d, obs, act, hist, layer, mk, itemOf, order };
}

const stateOf = (s) => ({
  session: sessionMeta(s, { admin: true }), me: null, profiles: s.profiles.map(publicProfile), groups: s.groups, layers: s.layers,
  items: s.items, countries: s.countries, palette: s.palette, log: s.log, online: [],
});

// Profilin sunucudaki hatirlanan kumesi (emitState gibi tam durumdan) ve istemci aynasi (tam durum + yamalar)
function viewer(s, profile) {
  const st = filterStateFor(stateOf(s), profile);
  const memo = new Map();
  for (const it of st.items) {
    if (!Number.isFinite(it.listOrder)) continue;
    if (!memo.has(it.layerId)) memo.set(it.layerId, new Map());
    memo.get(it.layerId).set(it.id, it.listOrder);
  }
  const items = st.items.map((x) => ({ ...x }));
  return {
    profile,
    view: { rev: 0, palette: null, layers: null, commands: null, listOrder: memo },
    frames: [],
    apply(p) {
      this.frames.push(p);
      if (!p || !p.items) return;
      for (const u of p.items.upsert || []) {
        const i = items.findIndex((x) => x.id === u.id);
        if (i >= 0) items[i] = u; else items.push(u);
      }
      for (const id of p.items.remove || []) {
        const i = items.findIndex((x) => x.id === id);
        if (i >= 0) items.splice(i, 1);
      }
    },
    panel: (layerId) => sortByListOrder(items.filter((x) => x.layerId === layerId)).map((x) => [x.title, x.listOrder]),
  };
}

// Islemi uygular ve her izleyicinin yamasini (broadcast ile ayni yoldan) hesaplar. Doner: [yama | null] izleyici sirasiyla
function deliver(s, viewers, fn) {
  const before = captureState(s);
  const res = fn();
  if (res.readOnly) return viewers.map(() => null);
  const out = RT.computeViewerPatches(s, before, res, viewers.map((v) => [v.profile, v.view]));
  out.forEach((p, i) => { if (p) viewers[i].apply(p); });
  return out;
}

// Ayna, sunucunun yeni tam durumuyla ayni mi (yeniden baglanan delege ayni sirayi ve numarayi gorur)
function sameAsFresh(s, v, layerId) {
  const fresh = filterStateFor(stateOf(s), v.profile).items.filter((x) => x.layerId === layerId);
  assert.deepEqual(v.panel(layerId), sortByListOrder(fresh).map((x) => [x.title, x.listOrder]), `${v.profile.role}: ayna = tam durum`);
}

// ---------------------------------------------------------------- B1

test('duzeltme 2 B1: siralanmamis katmanda yalniz gizli ogeyi tasiyan ilk siralama ve geri alinisi delegeye cerceve gondermez', () => {
  const { s, act, hist, layer, mk, d, obs, order } = scene();
  const L = layer('Cephe');
  const a = mk(L.id, 'a');
  const h = mk(L.id, 'gizli', { visibility: { mode: 'admin' } });
  const b = mk(L.id, 'b');
  const vs = [viewer(s, d), viewer(s, obs)];
  // tam durum: alansiz katman, alan yok
  for (const v of vs) assert.deepEqual(v.panel(L.id), [['a', undefined], ['b', undefined]]);
  // 1) ilk siralama: yalniz gizli oge en uste (gorunen sira a, b ayni)
  let out = deliver(s, vs, () => act('item:reorder', { layerId: L.id, ids: [h.id, a.id, b.id] }));
  assert.deepEqual(order(L.id), ['gizli', 'a', 'b']);
  assert.deepEqual(out, [null, null], 'ilk siralama: gorunen sira ayni, cerceve yok');
  for (const v of vs) sameAsFresh(s, v, L.id);
  // 2) sirali katmanda gizli ogeyi ortaya almak: cerceve yok
  out = deliver(s, vs, () => act('item:reorder', { layerId: L.id, ids: [a.id, h.id, b.id] }));
  assert.deepEqual(out, [null, null]);
  // 3) iki geri al: katman alansiz hale doner; gorunen sira hic degismedi, cerceve yok
  out = deliver(s, vs, () => hist('undo'));
  assert.deepEqual(out, [null, null], 'ilk geri al');
  out = deliver(s, vs, () => hist('undo'));
  assert.deepEqual(out, [null, null], 'ikinci geri al (alanin hic olmadigi hal)');
  assert.equal(s.items.some((it) => 'listOrder' in it), false);
  for (const v of vs) sameAsFresh(s, v, L.id);
  // 4) gorunen sira gercekten degisince yama gider ve ayna tam durumla ayni
  out = deliver(s, vs, () => act('item:reorder', { layerId: L.id, ids: [b.id, h.id, a.id] }));
  assert.ok(out.every((p) => p && p.items), 'gorunen sira degisti: yama gider');
  for (const v of vs) {
    assert.deepEqual(v.panel(L.id), [['b', 0], ['a', 1]]);
    sameAsFresh(s, v, L.id);
  }
  // 5) gorunen sira yeniden dizi sirasina donerse alan kalkar (tam durumla ayni kural)
  out = deliver(s, vs, () => act('item:reorder', { layerId: L.id, ids: [h.id, a.id, b.id] }));
  for (const v of vs) {
    assert.deepEqual(v.panel(L.id), [['a', undefined], ['b', undefined]]);
    sameAsFresh(s, v, L.id);
  }
});

test('duzeltme 2 B1: gizli oge eklenince ya da silinince alansiz gorunen katmana cerceve gitmez; tam durumda da alan yok', () => {
  const { s, act, layer, mk, d } = scene();
  const L = layer('Cephe');
  const a = mk(L.id, 'a'); const b = mk(L.id, 'b');
  const h = mk(L.id, 'gizli', { visibility: { mode: 'admin' } });
  // gizli oge en uste: katman siralandi ama delegenin gordugu sira (a, b) dizi sirasiyla ayni
  act('item:reorder', { layerId: L.id, ids: [h.id, a.id, b.id] });
  const v = viewer(s, d);
  assert.deepEqual(v.panel(L.id), [['a', undefined], ['b', undefined]], 'tam durumda alan yok');
  let out = deliver(s, [v], () => act('item:create', { item: { type: 'marker', layerId: L.id, title: 'gizli2', geometry: pt(), visibility: { mode: 'admin' } } }));
  assert.deepEqual(out, [null]);
  out = deliver(s, [v], () => act('item:delete', { id: h.id }));
  assert.deepEqual(out, [null]);
  sameAsFresh(s, v, L.id);
});

// ---------------------------------------------------------------- B3

test('duzeltme 2 B3: siralamadan sonra eklenen oge, siralama geri alininca sonda kalir (a, b, c, yeni)', () => {
  const { s, act, hist, layer, mk, d, order, itemOf } = scene();
  const L = layer('Cephe');
  const [a, b, c] = ['a', 'b', 'c'].map((t) => mk(L.id, t));
  act('item:reorder', { layerId: L.id, ids: [c.id, a.id, b.id] });
  assert.deepEqual(order(L.id), ['c', 'a', 'b']);
  const yeni = mk(L.id, 'delege-cizimi', {}, d);
  assert.equal(itemOf(yeni.id).listOrder, 3, 'sirali katmanda sona');
  hist('undo');
  assert.deepEqual(order(L.id), ['a', 'b', 'c', 'delege-cizimi']);
  assert.equal(s.items.some((it) => 'listOrder' in it), false, 'katman yeniden alansiz');
  // ileri al: eski siralama gelir, yeni oge sonda
  hist('redo');
  assert.deepEqual(order(L.id), ['c', 'a', 'b', 'delege-cizimi']);
  void s;
});

test('duzeltme 2 B3: araya baska sekmenin degisikligi girse de geri al sonrasi sira eski sira; oteki alan yerinde kalir (v49)', () => {
  const { s, act, hist, layer, mk, order, itemOf } = scene();
  const L = layer('Cephe');
  const [a, b, c] = ['a', 'b', 'c'].map((t) => mk(L.id, t));
  act('item:reorder', { layerId: L.id, ids: [c.id, a.id, b.id] });
  act('item:update', { id: c.id, patch: { title: 'c2' } }, { tab: TAB2 });
  const r = hist('undo');
  assert.equal(r.data.history.skipped.length, 0, 'baska sekmenin verdigi ad engel degil');
  assert.deepEqual(order(L.id), ['a', 'b', 'c2']);
  assert.equal('listOrder' in itemOf(c.id), false);
  void s;
});

test('duzeltme 2 B3: geri alinan siralamanin dokundugu alan ikinci sekmenin kendi geri alini bozmaz (catisma sayilmaz)', () => {
  const { s, act, hist, layer, mk, itemOf, order } = scene();
  const L = layer('Cephe');
  const [a, b] = ['a', 'b'].map((t) => mk(L.id, t));
  act('item:reorder', { layerId: L.id, ids: [b.id, a.id] });
  const yeni = act('item:create', { item: { type: 'marker', layerId: L.id, title: 'yeni', geometry: pt() } }, { tab: TAB2 }).data.item;
  hist('undo');
  assert.equal('listOrder' in itemOf(yeni.id), false);
  // ikinci sekme kendi cizimini geri alir: oge silinir (listOrder farki catisma degil)
  const r = hist('undo', { tab: TAB2 });
  assert.equal(itemOf(yeni.id), null, `ikinci sekmenin geri ali uygulandi: ${JSON.stringify(r.data.history.skipped)}`);
  assert.deepEqual(order(L.id), ['a', 'b']);
  void s;
});

test('duzeltme 2 B3: siralama disi adimin geri alinisi, arada degisen panel sirasini catisma saymaz ve bugunku sirayi korur', () => {
  const { act, hist, layer, mk, itemOf, order } = scene();
  const L = layer('Cephe');
  const [a, b, c] = ['a', 'b', 'c'].map((t) => mk(L.id, t));
  act('item:reorder', { layerId: L.id, ids: [a.id, b.id, c.id].reverse() });
  act('item:update', { id: a.id, patch: { title: 'a2' } }, { tab: TAB2 });
  act('item:reorder', { layerId: L.id, ids: [a.id, c.id, b.id] });
  assert.deepEqual(order(L.id), ['a2', 'c', 'b']);
  // ikinci sekmenin "baslik" adimi geri alinir: baslik doner, sira bugunku gibi kalir
  const r = hist('undo', { tab: TAB2 });
  assert.equal(r.data.history.skipped.length, 0, JSON.stringify(r.data.history.skipped));
  assert.equal(itemOf(a.id).title, 'a');
  assert.deepEqual(order(L.id), ['a', 'c', 'b']);
});

// ---------------------------------------------------------------- B4

test('duzeltme 2 B4: cok buyuk ve yinelenen ids/moveIds dizisi dogrusal surede islenir; sonuc yinelenmesiz ile ayni', () => {
  const { s, act, layer, admin } = scene();
  const A = layer('Büyük'); const B = layer('Kaynak');
  const now = Date.now();
  for (let i = 0; i < 2000; i++) s.items.push({ ...normalizeItem({ type: 'marker', layerId: A.id, title: `o${i}`, geometry: pt() }), id: `i_b4_${String(i).padStart(5, '0')}`, createdAt: now, updatedAt: now });
  for (let i = 0; i < 50; i++) s.items.push({ ...normalizeItem({ type: 'marker', layerId: B.id, title: `m${i}`, geometry: pt() }), id: `i_b4m_${String(i).padStart(3, '0')}`, createdAt: now, updatedAt: now });
  const ids = s.items.filter((it) => it.layerId === A.id).map((it) => it.id).reverse();
  const mids = s.items.filter((it) => it.layerId === B.id).map((it) => it.id);
  const big = [];
  for (let k = 0; k < 100; k++) big.push(...ids);
  const bigMove = [];
  for (let k = 0; k < 1000; k++) bigMove.push(...mids);
  const t0 = performance.now();
  applyOp(s, admin, { kind: 'item:reorder', layerId: A.id, ids: big, moveIds: bigMove });
  const ms = performance.now() - t0;
  console.log(`[v31 duzeltme 2 B4] ids ${big.length}, moveIds ${bigMove.length}: ${ms.toFixed(1)} ms`);
  const inA = sortByListOrder(s.items.filter((it) => it.layerId === A.id)).map((it) => it.id);
  assert.deepEqual(inA, [...ids, ...mids], 'once ids, sonra tasinanlar');
  assert.deepEqual(sortByListOrder(s.items.filter((it) => it.layerId === A.id)).map((it) => it.listOrder), inA.map((_, i) => i));
  assert.ok(ms < 400, `200.000 kimlik + 50.000 tasima ${ms} ms (karesel surede ~1 sn ustu)`);
  void act;
});

// ---------------------------------------------------------------- B2

test('duzeltme 2 B2: siralama disi islem (baslik) sirali ve siralanmamis katmanda yalniz o ogeyi, dogru numarayla gonderir', () => {
  const { s, act, layer, mk, d } = scene();
  const S = layer('Sirali'); const U = layer('Duz');
  const [a, b, c] = ['a', 'b', 'c'].map((t) => mk(S.id, t));
  mk(S.id, 'gizli', { visibility: { mode: 'admin' } });
  const [x] = ['x', 'y'].map((t) => mk(U.id, t));
  act('item:reorder', { layerId: S.id, ids: [c.id, a.id, b.id] });
  const v = viewer(s, d);
  let out = deliver(s, [v], () => act('item:update', { id: a.id, patch: { title: 'a2' } }));
  assert.deepEqual(out[0].items.upsert.map((it) => [it.title, it.listOrder]), [['a2', 1]], 'yalniz a, numarasi ayni');
  out = deliver(s, [v], () => act('item:update', { id: x.id, patch: { title: 'x2' } }));
  assert.deepEqual(out[0].items.upsert.map((it) => [it.title, 'listOrder' in it]), [['x2', false]]);
  sameAsFresh(s, v, S.id);
  sameAsFresh(s, v, U.id);
});
