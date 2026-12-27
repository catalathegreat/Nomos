// SPEC-v12 inceleme duzeltmeleri (docs/denetim/v12-2026-11-15/v12-duzeltme.md). Kurgusal Model BM kriz haritasi oyunu:
// birlik puanlarini kullanici yazar, gercek dunya silah verisi yoktur. Zararsiz bir oyun aracinin kendi kalite ve
// gizlilik denetiminin regresyon testleri. Her test inceleyicinin ozgun senaryosunu (ayni adimlar) kurar.
// Canli sunucular os.tmpdir() altinda, 127.0.0.1 port 0'da acilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { intelNotesOf } from '../../shared/visibility.js';
import { stripMetadata, isMetadataFree, crc32 } from '../../shared/photometa.js';

const src = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const TAB = 'sekmeAnahtari_0000001';
const TAB2 = 'sekmeAnahtari_0000002';

// realtime.js'in op akisinin aynisi (test/v12-gerial.test.js scene ile ayni kalip)
function scene(limits) {
  const admin = makeProfile({ username: 'kriz_masasi', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const d = makeProfile({ username: 'karsi_komite', displayName: 'Karşı Komite', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const sv = makeProfile({ username: 'savunma_bakani', displayName: 'Savunma Bakanı', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const o = makeProfile({ username: 'gozlemci', displayName: 'Gözlemci', role: 'observer', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Düzeltme', admin });
  s.profiles.push(d, sv, o);
  const history = createHistory(limits);
  let clock = 1_000_000;
  const tick = (ms = 5000) => { clock += ms; return clock; };
  const act = (kind, payload = {}, { by = admin, tab = TAB, ctx = {}, at = tick() } = {}) => {
    const before = by.role === 'admin' ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    const recorded = before ? history.record(s, { profile: by, tab, op: { kind, ...payload }, res, before, now: at }) : null;
    return { res, recorded, data: res.data };
  };
  const hist = (dir, { tab = TAB } = {}) => act(dir === 'undo' ? 'history:undo' : 'history:redo', {}, { tab, ctx: { history: history.forTab(s, admin, tab) } });
  const itemOf = (id) => s.items.find((x) => x.id === id) || null;
  return { s, admin, d, sv, o, history, act, hist, itemOf, tick, info: (tab = TAB) => history.info(s, admin, tab) };
}

// ================================================================ G-1: araya giren gorunurluk degisikligi

test('G-1: gizli katmanda silinen oge, katman sonradan herkese acildiysa geri alinmaz (widened); delege ve gozlemci gormez', () => {
  const { s, act, hist, itemOf } = scene();
  const secret = act('layer:create', { layer: { name: 'Gizli Operasyonlar', visibility: { mode: 'admin' } } }).data.layer;
  const it = act('item:create', { item: { type: 'marker', layerId: secret.id, title: 'GIZLI-TEST-ADI', geometry: pt(), visibility: { mode: 'inherit' } } }).data.item;
  act('item:delete', { id: it.id });
  // ikinci sekme katmani herkese acar
  act('layer:update', { id: secret.id, patch: { visibility: { mode: 'public', isPublic: true, allowedProfiles: [], allowedGroups: [] } } }, { tab: TAB2 });
  const u = hist('undo');
  assert.equal(u.data.history.applied, 0);
  assert.equal(u.data.history.dropped, true);
  assert.deepEqual(u.data.history.skipped.map((x) => x.why), ['widened']);
  assert.equal(itemOf(it.id), null, 'oge geri gelmedi');
  assert.equal(u.res.readOnly, true, 'rev ve gunluk yok');
  // katman eski haline donunce (ikinci sekme geri alir) oge yine geri alinabilir; adim ise dustu (yeni hamle gerekir)
  hist('undo', { tab: TAB2 });
  assert.equal(s.layers.find((l) => l.id === secret.id).visibility.mode, 'admin');
});

test('G-1: grup uyeligi araya girerse (taraf gruba eklendi) gruba ozel ogenin silinmesi geri alinmaz', () => {
  const { act, hist, itemOf, d } = scene();
  const g = act('group:create', { group: { name: 'Konsey' } }).data.group;
  const layer = act('layer:create', { layer: { name: 'Konsey katmanı', visibility: { mode: 'custom', allowedGroups: [g.id] } } }).data.layer;
  const it = act('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Konsey notu', geometry: pt() } }).data.item;
  act('item:delete', { id: it.id });
  act('profile:update', { id: d.id, patch: { groupIds: [g.id] } }, { tab: TAB2 });
  const u = hist('undo');
  assert.equal(u.data.history.applied, 0);
  assert.equal(u.data.history.skipped[0].why, 'widened');
  assert.equal(itemOf(it.id), null);
});

test('G-1: gorunurluk degismediyse ya da yalniz yeni taraf eklendiyse geri alma eskisi gibi calisir', () => {
  const { act, hist, itemOf } = scene();
  const open = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const secret = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const a = act('item:create', { item: { type: 'marker', layerId: open.id, title: 'Açık öğe', geometry: pt() } }).data.item;
  const b = act('item:create', { item: { type: 'marker', layerId: secret.id, title: 'Gizli öğe', geometry: pt() } }).data.item;
  act('item:delete', { id: a.id });
  // sonradan acilan yeni taraf herkese acik ogeyi zaten gorurdu: genisleme sayilmaz
  act('profile:create', { username: 'yeni_taraf', password: 'v12-duzelt-1', role: 'delegate' }, { tab: TAB2 });
  assert.equal(hist('undo').data.history.applied, 1);
  assert.ok(itemOf(a.id));
  // Kriz Masasinin kendi gizlemesini geri almak (gizli -> acik) beklenen bir acilistir: kayit aninda da acikti
  act('item:update', { id: b.id, patch: { layerId: open.id } });
  act('item:update', { id: b.id, patch: { layerId: secret.id } });
  assert.equal(hist('undo').data.history.applied, 1);
  assert.equal(itemOf(b.id).layerId, open.id);
});

test('G-1 canli: ozgun senaryo; delegeye ve gozlemciye oge yamasi gitmez', async () => {
  const L = await liveServer();
  const { bariyer } = await import('../yardimcilar/bekle.js');
  try {
    const created = await L.post('/api/sessions', { name: 'Canlı gizlilik', adminUsername: 'kriz_masasi', adminPassword: 'v12-duzelt-123' });
    const a1 = await L.connect(created.token, TAB);
    const a2 = await L.connect(created.token, TAB2);
    const layer = (await a1.ok('layer:create', { layer: { name: 'Gizli Operasyonlar', visibility: { mode: 'admin' } } })).data.layer;
    await a1.ok('profile:create', { username: 'karsi_komite', password: 'v12-duzelt-456', role: 'delegate' });
    await a1.ok('profile:create', { username: 'gozlemci', password: 'v12-duzelt-789', role: 'observer' });
    const dl = await L.post('/api/login', { code: created.code, username: 'karsi_komite', password: 'v12-duzelt-456' });
    const ol = await L.post('/api/login', { code: created.code, username: 'gozlemci', password: 'v12-duzelt-789' });
    const d = await L.connect(dl.token, TAB);
    const o = await L.connect(ol.token, TAB);
    const cr = await a1.ok('item:create', { item: { type: 'marker', layerId: layer.id, title: 'GIZLI-TEST-ADI', geometry: pt(), visibility: { mode: 'inherit' } } });
    await a1.ok('item:delete', { id: cr.data.item.id });
    await a2.ok('layer:update', { id: layer.id, patch: { visibility: { mode: 'public', isPublic: true, allowedProfiles: [], allowedGroups: [] } } });
    await bariyer(d);
    await bariyer(o);
    const md = d.mark();
    const mo = o.mark();
    const un = await a1.ok('history:undo');
    assert.equal(un.data.history.applied, 0);
    assert.equal(un.data.history.skipped[0].why, 'widened');
    await bariyer(d);
    await bariyer(o);
    assert.equal(JSON.stringify(d.since(md)).includes('GIZLI-TEST-ADI'), false, 'delege gormedi');
    assert.equal(JSON.stringify(o.since(mo)).includes('GIZLI-TEST-ADI'), false, 'gozlemci gormedi');
  } finally {
    await L.close();
  }
});

// ================================================================ G-2: istihbarat acilisi ve faction taraflari

test('G-2: faction taraflari arada degistiyse conceal geri alinmaz, reveal ileri alinmaz; eski taraf ikonu yeniden gormez', () => {
  const { s, act, hist, itemOf, d, sv } = scene();
  const secret = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const f2 = act('faction:create', { faction: { name: 'Lübnan Ordusu' } }).data.faction;
  act('faction:update', { id: f2.id, patch: { parties: { profiles: [d.id], groups: [] } } }, { tab: TAB2 });
  const ev = act('item:create', { item: { type: 'marker', layerId: secret.id, title: 'Darbe Planlama Evi', description: 'GIZLI-ACIKLAMA', geometry: pt() } }).data.item;
  act('intel:reveal', { itemId: ev.id, factionId: f2.id, notes: true });
  assert.ok(itemOf(ev.id).intel.profiles.includes(d.id));
  act('intel:conceal', { itemId: ev.id, factionId: f2.id });
  assert.equal(itemOf(ev.id).intel, undefined);
  // ikinci sekme: faction artik yalniz savunma_bakani
  act('faction:update', { id: f2.id, patch: { parties: { profiles: [sv.id], groups: [] } } }, { tab: TAB2 });
  const u = hist('undo');
  assert.equal(u.data.history.applied, 0);
  assert.equal(u.data.history.skipped[0].why, 'widened');
  assert.equal(itemOf(ev.id).intel, undefined, 'karsi_komite ikonu yeniden gormez');
  const vis = itemOf(ev.id).visibility || {};
  assert.equal((vis.allowedProfiles || []).includes(d.id), false);
  // ileri alma yolu: reveal'in kendisi geri alinip faction degisince ileri alinmaz
  const { act: act2, hist: hist2, itemOf: itemOf2, d: d2, sv: sv2 } = scene();
  const L2 = act2('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const fx = act2('faction:create', { faction: { name: 'F' } }).data.faction;
  act2('faction:update', { id: fx.id, patch: { parties: { profiles: [d2.id], groups: [] } } }, { tab: TAB2 });
  const ev2 = act2('item:create', { item: { type: 'marker', layerId: L2.id, title: 'Ev', geometry: pt() } }).data.item;
  act2('intel:reveal', { itemId: ev2.id, factionId: fx.id });
  hist2('undo');
  assert.equal(itemOf2(ev2.id).intel, undefined);
  act2('faction:update', { id: fx.id, patch: { parties: { profiles: [sv2.id], groups: [] } } }, { tab: TAB2 });
  const r = hist2('redo');
  assert.equal(r.data.history.applied, 0);
  assert.equal(itemOf2(ev2.id).intel, undefined);
  void s;
});

test('G-2: taraflar degismediyse aciklamali acilisin geri alinmasi intelNotesFor ve intelInherit ile birebir doner', () => {
  const { act, hist, itemOf, d, sv } = scene();
  const secret = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const fa = act('faction:create', { faction: { name: 'A' } }).data.faction;
  const fb = act('faction:create', { faction: { name: 'B' } }).data.faction;
  act('faction:update', { id: fa.id, patch: { parties: { profiles: [d.id], groups: [] } } });
  act('faction:update', { id: fb.id, patch: { parties: { profiles: [sv.id], groups: [] } } });
  const ev = act('item:create', { item: { type: 'marker', layerId: secret.id, title: 'Ev', description: 'not', geometry: pt() } }).data.item;
  act('intel:reveal', { itemId: ev.id, factionId: fa.id, notes: true });
  act('intel:reveal', { itemId: ev.id, factionId: fb.id, notes: false });
  const both = itemOf(ev.id);
  assert.deepEqual(both.intelNotesFor, { profiles: [d.id], groups: [] });
  assert.equal(both.intelInherit, true);
  act('intel:conceal', { itemId: ev.id, factionId: fa.id });
  assert.equal(hist('undo').data.history.applied, 1);
  assert.equal(itemOf(ev.id), both, 'ayni nesne geri geldi');
  hist('undo');
  hist('undo');
  assert.equal(itemOf(ev.id).intel, undefined);
  assert.equal(itemOf(ev.id).intelInherit, undefined);
});

// ================================================================ M-1: battle:apply bolunmez

function fakeSimulateCaptured() {
  return (input) => ({
    id: 'b_x', seed: input.seed, rounds: input.rounds,
    sides: input.sides.map((side) => ({
      key: side.key, posture: side.posture, factions: [],
      units: side.units.map((u) => ({
        itemId: u.itemId, title: u.title, ammoAfter: 40, veteranGain: true,
        lines: u.lines.map((l) => {
          const lost = Math.floor(l.count / 2);
          return { typeId: l.typeId, name: 'x', category: 'infantry', before: l.count, after: l.count - lost, lost, killed: lost, wounded: 0, captured: 10 };
        }),
      })),
    })),
    summary: { winner: 'A', text: 'S', textEn: 'R' }, notes: [], roundsLog: [], replay: { rounds: [{ shots: [] }], ends: [] }, applied: false,
  });
}

test('M-1: kismi geri alinamayan battle:apply hic geri alinmaz; rapor uygulanmis kalir, esir defteri ikinci kez yazilmaz', () => {
  const { s, act, hist, itemOf, info } = scene();
  const L1 = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = act('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = act('faction:create', { faction: { name: 'Kızıl' } }).data.faction;
  act('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const inf = act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const mk = (extra) => act('item:create', { item: { type: 'marker', layerId: L1.id, geometry: pt(), ...extra } }).data.item;
  const blue = mk({ title: 'Mavi', factionId: fa.id, forces: [{ typeId: inf.id, count: 400 }], geometry: pt(35.5, 33.9), ammo: 100 });
  const red = mk({ title: 'Kızıl', factionId: fb.id, forces: [{ typeId: inf.id, count: 400 }], geometry: pt(35.51, 33.9), ammo: 100 });
  const b = act('battle:simulate', { sideA: [blue.id], sideB: [red.id] }, { ctx: { simulate: fakeSimulateCaptured() } }).data.battle;
  const idx = s.battles.findIndex((x) => x.id === b.id);
  const rep = s.battles[idx];
  // A yani B'den esir alir
  s.battles[idx] = { ...rep, sides: rep.sides.map((sd, i) => (i === 1 ? { ...sd, captor: fa.id } : sd)) };
  act('battle:apply', { id: b.id });
  const held = () => JSON.stringify(s.factions.find((f) => f.id === fa.id).held);
  assert.equal(held(), JSON.stringify([{ factionId: fb.id, count: 10 }]));
  const blueAfter = itemOf(blue.id);
  // baska sekme esirleri birakir (v49: tarafin adini degistirmesi artik engel degil, test/v49-k2-gerial.test.js)
  act('faction:prisoners', { id: fa.id, factionId: fb.id, count: 0 }, { tab: TAB2 });
  const u = hist('undo');
  assert.equal(u.data.history.applied, 0);
  assert.equal(u.data.history.dropped, true);
  assert.deepEqual(u.data.history.skipped.map((x) => [x.kind, x.why]), [['factions', 'changed']]);
  assert.equal(s.battles.find((x) => x.id === b.id).applied, true, 'rapor uygulanmis kalir');
  assert.equal(itemOf(blue.id), blueAfter, 'ikon kayiplari yerinde');
  assert.equal(held(), undefined);
  assert.throws(() => act('battle:apply', { id: b.id }), /zaten uygulandı/);
  assert.equal(held(), undefined, 'esir yeniden yazilmadi');
  assert.equal(info().undo > 0, true);
});

// ================================================================ M-2: tahmini bellek (ortak sekil bir kez)

test('M-2: 200 x 4.000 koseli poligonlu buyuk komitede 30 poligonluk toplu guncelleme siraya girer; bellek tavanlari korunur', () => {
  const { s, act, history, admin, info } = scene();
  const L1 = act('layer:create', { layer: { name: 'Büyük', visibility: { mode: 'public' } } }).data.layer;
  const ring = [];
  for (let i = 0; i <= 4000; i++) {
    const a = (i / 4000) * Math.PI * 2;
    ring.push([35 + Math.cos(a), 34 + Math.sin(a)]);
  }
  ring[ring.length - 1] = ring[0];
  const base = act('item:create', { item: { type: 'marker', layerId: L1.id, title: 'Kalıp', geometry: pt() } }).data.item;
  const items = [];
  for (let i = 0; i < 2000; i++) {
    const big = i % 10 === 0;
    items.push({ ...base, id: `i_olcum${i}`, title: `Öğe ${i}`, ...(big ? { type: 'polygon', geometry: { type: 'Polygon', coordinates: [ring] } } : {}) });
  }
  s.items = items;
  const polys = items.filter((x) => x.type === 'polygon').map((x) => x.id);
  const n = info().undo;
  const r20 = act('items:bulkUpdate', { ids: polys.slice(0, 20), patch: { status: 'damaged' } });
  assert.equal(r20.recorded.queued, true, JSON.stringify(r20.recorded));
  const r30 = act('items:bulkUpdate', { ids: polys.slice(0, 30), patch: { status: 'active' } });
  assert.equal(r30.recorded.queued, true, JSON.stringify(r30.recorded));
  assert.equal(info().undo, n + 2);
  const st = history.stats(s);
  assert.ok(st.bytes < 30 * 1024 * 1024, `${st.bytes}`);
  // ortak sekil: toplu guncelleme kayitli sekil nesnesini degistirmez
  assert.equal(s.items.find((x) => x.id === polys[0]).geometry, items[0].geometry);
  // sekli degistiren hamle eskisi gibi sayilir: tek adim tavani asilinca siraya girmez
  const small = scene({ stepMaxBytes: 300 * 1024 });
  const L2 = small.act('layer:create', { layer: { name: 'B', visibility: { mode: 'public' } } }).data.layer;
  const p = small.act('item:create', { item: { type: 'polygon', layerId: L2.id, geometry: { type: 'Polygon', coordinates: [ring] } } }).data.item;
  const moved = ring.map(([x, y]) => [x + 0.01, y]);
  const rr = small.act('item:update', { id: p.id, patch: { geometry: { type: 'Polygon', coordinates: [moved] } } });
  assert.equal(rr.recorded.tooBig, true);
  void admin;
});

// ================================================================ M-4: eksik testler (mutasyon denetiminde yasayanlar)

test('M-4 (a): sekme 1 oge siler, sekme 2 katmani siler, sekme 1 geri alir: missing, oge gelmez', () => {
  const { act, hist, itemOf } = scene();
  const L1 = act('layer:create', { layer: { name: 'Geçici', visibility: { mode: 'public' } } }).data.layer;
  const it = act('item:create', { item: { type: 'marker', layerId: L1.id, title: 'Öğe', geometry: pt() } }).data.item;
  act('item:delete', { id: it.id });
  act('layer:delete', { id: L1.id }, { tab: TAB2 });
  const u = hist('undo');
  assert.equal(u.data.history.applied, 0);
  assert.equal(u.data.history.skipped[0].why, 'missing');
  assert.equal(itemOf(it.id), null);
});

test('M-4 (b): birlestirme penceresinde baska sekme ayni alani degistirirse iki adim olur; geri alma onun degerini ezmez', () => {
  const { act, hist, itemOf, tick, info } = scene();
  const L1 = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const a = act('item:create', { item: { type: 'marker', layerId: L1.id, title: 'A', geometry: pt() } }).data.item;
  const n = info().undo;
  const t0 = tick();
  act('item:update', { id: a.id, patch: { title: 'A ' } }, { at: t0 });
  act('item:update', { id: a.id, patch: { title: 'X' } }, { at: t0 + 200, tab: TAB2 });
  act('item:update', { id: a.id, patch: { title: 'A O' } }, { at: t0 + 400 });
  assert.equal(info().undo, n + 2, 'zincir koptu: iki adim');
  hist('undo');
  assert.equal(itemOf(a.id).title, 'X', 'oteki sekmenin degeri korunur');
});

test('M-4 (c): conceal geri alinmadan once acilan taraf silinmisse intel alani geri gelmez', () => {
  const { act, hist, itemOf, d } = scene();
  const secret = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const f = act('faction:create', { faction: { name: 'F' } }).data.faction;
  act('faction:update', { id: f.id, patch: { parties: { profiles: [d.id], groups: [] } } });
  const ev = act('item:create', { item: { type: 'marker', layerId: secret.id, title: 'Ev', geometry: pt() } }).data.item;
  act('intel:reveal', { itemId: ev.id, factionId: f.id, notes: true });
  act('intel:conceal', { itemId: ev.id }); // butun taraflar (faction bagi yok)
  act('profile:delete', { id: d.id }, { tab: TAB2 });
  hist('undo');
  const now = itemOf(ev.id);
  assert.equal(now.intel, undefined);
  assert.equal(now.intelNotes, undefined);
  assert.equal(now.intelNotesFor, undefined);
});

test('M-4: intelNotesOf aciklama listesini intel listesiyle kesistirir', () => {
  const e = { intel: { profiles: ['a'], groups: ['g1'] }, intelNotes: false, intelNotesFor: { profiles: ['a', 'b'], groups: ['g1', 'g2'] } };
  assert.deepEqual(intelNotesOf(e), { profiles: ['a'], groups: ['g1'] });
});

// ================================================================ G-3, G-4: fotograf ust bilgisi

const u16 = (n) => [(n >> 8) & 255, n & 255];
const seg = (marker, body) => Buffer.from([0xff, marker, ...u16(body.length + 2), ...body]);
const txt = (s) => [...Buffer.from(s, 'latin1')];
function jpegWith({ between = [], beforeEoi = [], app2 = null } = {}) {
  const sof = seg(0xc2, [8, 0, 8, 0, 8, 1, 1, 0x11, 0]); // asamali, 8x8, tek bilesen
  const dqt = seg(0xdb, [0, ...new Array(64).fill(1)]);
  const dht = seg(0xc4, [0, ...new Array(16).fill(0)]);
  const sos = seg(0xda, [1, 1, 0, 0, 63, 0]);
  const scan = Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), seg(0xe0, txt('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),
    ...(app2 ? [seg(0xe2, txt(app2))] : []),
    dqt, sof, dht, sos, scan, ...between, sos, scan, ...beforeEoi, Buffer.from([0xff, 0xd9]),
  ]);
}

test('G-3: asamali JPEG\'de taramalar arasina ve EOI oncesine konan APP1/COM cikar; FPXR APP2 cikar, ICC kalir', () => {
  const gps = seg(0xe1, txt('Exif\0\0MM\0*sahte GPS 41.0N 29.0E'));
  const com = seg(0xfe, txt('COM-GIZLI'));
  const f = jpegWith({ between: [gps], beforeEoi: [com], app2: 'FPXR\0' + 'x'.repeat(20) });
  assert.equal(isMetadataFree(f), false, 'temiz sayilmaz');
  const r = stripMetadata(f);
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  const out = Buffer.from(r.bytes);
  for (const s of ['sahte GPS', 'COM-GIZLI', 'FPXR']) assert.equal(out.includes(Buffer.from(s)), false, s);
  assert.equal(isMetadataFree(out), true, 'ikinci gecis temiz');
  assert.ok(out.includes(Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56])), 'tarama verisi duruyor');
  const icc = jpegWith({ app2: 'ICC_PROFILE\0\x01\x01profil' });
  assert.equal(isMetadataFree(icc), true, 'ICC kalir');
});

function pngChunk(type, data) {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([head, body, crc]);
}

test('G-3: PNG caBX ve bilinmeyen yardimci parcalar cikar; pHYs, sRGB ve tRNS kalir', () => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 2;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const f = Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('sRGB', Buffer.from([0])), pngChunk('pHYs', Buffer.alloc(9)),
    pngChunk('caBX', Buffer.from('C2PA kamera seri 12345')), pngChunk('prVt', Buffer.from('uretici notu')),
    pngChunk('IDAT', Buffer.from([0x78, 0x9c, 0x63, 0, 0, 0, 1, 0, 1])), pngChunk('IEND', Buffer.alloc(0))]);
  assert.equal(isMetadataFree(f), false);
  const out = Buffer.from(stripMetadata(f).bytes);
  assert.equal(out.includes(Buffer.from('caBX')), false);
  assert.equal(out.includes(Buffer.from('prVt')), false);
  for (const k of ['sRGB', 'pHYs', 'IDAT', 'IEND']) assert.ok(out.includes(Buffer.from(k)), k);
  assert.equal(isMetadataFree(out), true);
});

test('G-4: 30 MB 0xFF dolgulu JPEG ayiklamasi uzun surmez', () => {
  const head = jpegWith();
  const body = head.subarray(0, head.length - 2); // EOI'siz
  const fill = Buffer.alloc(30 * 1024 * 1024, 0xff);
  const f = Buffer.concat([body, fill, Buffer.from([0xd9])]);
  const t0 = performance.now();
  const r = stripMetadata(f);
  const ms = performance.now() - t0;
  console.log(`# G-4: 30 MB dolgu ${ms.toFixed(0)} ms`);
  assert.equal(r.ok, true);
  assert.ok(ms < 400, `${ms} ms`);
});

// ================================================================ G-5: gorsel yedegi yuvasi komite basina

test('G-5: bir komitenin damla damla yuklemesi oteki komitenin geri yuklemesini bekletmez; yavas yukleme 408 alir', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { startServer } = await import('../../server/index.js');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v12-duzelt-'));
  const srv = await startServer({
    port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0,
    // v34: ilk sure payi 1,5 sn (600 ms yukte B ve ikinci A denemesine yetmeyebiliyordu; yavas yukleme yine 408 alir)
    limits: { mediaIdleMs: 30000, mediaRestoreGraceMs: 1500, mediaRestoreMinBps: 4096 },
  });
  const base = `http://127.0.0.1:${srv.port}`;
  const post = async (url, body) => {
    const res = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return res.json();
  };
  try {
    const A = await post('/api/sessions', { name: 'Yeni komite', adminUsername: 'masa', adminPassword: 'v12-duzelt-123' });
    const B = await post('/api/sessions', { name: 'Demo komitesi', adminUsername: 'masa', adminPassword: 'v12-duzelt-123' });
    // A: 10 MB beyan, araliklarla tek bayt (ozgun senaryo: 20 sn'de bir; burada esik kisaltildi)
    const slow = new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1', port: srv.port, path: `/api/sessions/${A.sessionId}/media-archive`, method: 'POST',
        headers: { Authorization: `Bearer ${A.token}`, 'Content-Type': 'application/zip', 'Content-Length': String(10 * 1024 * 1024) },
      });
      const timer = setInterval(() => { if (!req.destroyed) req.write(Buffer.from([1])); }, 150);
      const guard = setTimeout(() => { clearInterval(timer); req.destroy(); reject(new Error('sunucu yavas yuklemeyi kesmedi')); }, 8000);
      req.on('response', (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => { clearInterval(timer); clearTimeout(guard); req.destroy(); resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }); });
      });
      req.on('error', () => {});
      req.write(Buffer.from('PK\u0003\u0004'));
    });
    // v34: A'nin yuklemesi yuvayi tutana kadar beklenir (sabit 200 ms yukte yetmiyordu: ikinci A denemesi yuvayi bos bulup
    // 503 yerine 400 aliyordu). Sunucu yuvayi alinca komitenin medya klasorunde gecici yedek dosyasini acar.
    const yuvaTutuldu = () => {
      const walk = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          if (e.isDirectory() ? walk(path.join(d, e.name)) : /^yedek-[0-9a-f]+\.tmp$/.test(e.name)) return true;
        }
        return false;
      };
      try { return walk(dataDir); } catch { return false; }
    };
    for (let i = 0; i < 500 && !yuvaTutuldu(); i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(yuvaTutuldu(), 'A\'nin yavas yuklemesi yuvayi tuttu');
    const restoreB = async () => {
      const res = await fetch(`${base}/api/sessions/${B.sessionId}/media-archive`, {
        method: 'POST', headers: { Authorization: `Bearer ${B.token}`, 'Content-Type': 'application/zip' }, body: Buffer.from('PK bozuk arsiv'),
      });
      return res.status;
    };
    const first = await restoreB();
    assert.notEqual(first, 503, 'B bekletilmedi');
    assert.equal(first, 400, 'bozuk arsiv dogrulamada reddedilir');
    // ayni komite ikinci kez: komite yuvasi dolu
    const again = await fetch(`${base}/api/sessions/${A.sessionId}/media-archive`, {
      method: 'POST', headers: { Authorization: `Bearer ${A.token}`, 'Content-Type': 'application/zip' }, body: Buffer.from('PK'),
    });
    assert.equal(again.status, 503);
    const r = await slow;
    assert.equal(r.status, 408, r.body);
    assert.notEqual(await restoreB(), 503);
  } finally {
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ================================================================ yardimci: canli sunucu

async function liveServer() {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { io: ioc } = await import('socket.io-client');
  const { startServer } = await import('../../server/index.js');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v12-duzelt-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, body) => {
    const res = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    assert.ok(res.ok, `${url}: ${data.error}`);
    return data;
  };
  const connect = (token, tab) => new Promise((resolve, reject) => {
    const auth = tab ? { token, tab } : { token };
    const sock = ioc(base, { auth, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    c.ok = async (kind, payload) => {
      const r = await c.op(kind, payload);
      assert.equal(r.ok, true, `${kind}: ${r.error}`);
      return r;
    };
    c.mark = () => c.msgs.length;
    c.since = (from, event) => c.msgs.slice(from).filter((m) => !event || m.event === event).map((m) => m.data);
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
    socks.push(sock);
  });
  const close = async () => {
    for (const x of socks) x.close();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  };
  return { post, connect, close };
}

// ================================================================ istemci (Node'da, sahte DOM). Canli testlerden SONRA.

async function clientEnv() {
  const { registerHooks } = await import('node:module');
  const ROOT = new URL('../../', import.meta.url);
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
      return next(specifier, context);
    },
  });
  const mem = new Map([['nomos.lang', 'tr']]);
  globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const ss = new Map();
  globalThis.sessionStorage = { getItem: (k) => (ss.has(k) ? ss.get(k) : null), setItem: (k, v) => ss.set(k, String(v)), removeItem: (k) => ss.delete(k) };
  globalThis.window = globalThis;
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  class FakeNode {}
  class FakeEl extends FakeNode {
    constructor(tag) {
      super();
      this.tagName = String(tag).toUpperCase();
      this.children = []; this.attrs = {}; this.dataset = {}; this.style = {}; this.listeners = {};
      this.disabled = false; this.hidden = false; this.id = ''; this.className = ''; this.title = ''; this.textContent = '';
      const cls = new Set();
      this.classList = { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c), toggle: () => {} };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
    removeEventListener() {}
    append(...n) { for (const x of n) { if (x && typeof x === 'object') { x.parentNode = this; this.children.push(x); } } }
    prepend(...n) { for (const x of n) { x.parentNode = this; this.children.unshift(x); } }
    remove() {}
    closest() { return null; }
    querySelectorAll() { return []; }
    querySelector() { return null; }
    focus() {}
  }
  globalThis.Node = FakeNode;
  const byId = new Map();
  const app = new FakeEl('section'); app.id = 'screen-app';
  const right = new FakeEl('div'); right.id = 'topbar-right';
  const toastRoot = new FakeEl('div'); toastRoot.id = 'toast-root';
  for (const n of [app, right, toastRoot]) byId.set(n.id, n);
  globalThis.document = {
    documentElement: new FakeEl('html'),
    body: new FakeEl('body'),
    activeElement: null,
    createElement: (tag) => new FakeEl(tag),
    createTextNode: (text) => { const n = new FakeNode(); n.textContent = String(text); return n; },
    getElementById: (id) => byId.get(id) || null,
    querySelector: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  await import('../../shared/i18n.js');
  const storeMod = await import('../../public/js/store.js');
  const undo = await import('../../public/js/undo.js');
  const pw = await import('../../public/js/pendingwrites.js');
  const log = await import('../../public/js/panels/log.js');
  const toastText = () => JSON.stringify(toastRoot.children.map(function flat(n) { return [n.textContent, ...(n.children || []).map(flat)]; }));
  return { right, toastRoot, toastText, store: storeMod.store, undo, pw, log };
}

test('A1: soket "history" olayi geri al modulu yuklenmeden gelse de dugmeler acilista dogru durumu gosterir', async () => {
  const E = await clientEnv();
  const { store, undo } = E;
  // api.js iki yolu da store.setHistory ile yazar (durum saklanir)
  const api = src('public/js/api.js');
  assert.match(api, /socket\.on\('history', \(h\) => store\.setHistory\(h \|\| \{\}\)\)/);
  assert.match(api, /if \(res && res\.ok && res\.history\) store\.setHistory\(res\.history\)/);
  store.raw.me = { id: 'p1', role: 'admin', username: 'masa' };
  store.connected = true;
  // sayfa yenilendi: sunucu sira durumunu yollar, undo.js henuz dinlemiyor
  store.setHistory({ undo: 1, redo: 0, undoStep: { action: 'item:update', title: 'A', hint: 'move' } });
  undo.initUndo();
  const [ub, rb] = E.right.children[0].children;
  assert.equal(ub.disabled, false, 'geri al etkin');
  assert.equal(rb.disabled, true);
  assert.match(ub.title, /A taşındı/);
});

test('M-3: zaman asimina ugrayan metin yazimi, geri almadan once sonuclanir; geri alinan metin sonradan yeniden gonderilmez', async () => {
  const E = await clientEnv();
  const { store, undo, pw } = E;
  store.raw.me = { id: 'p1', role: 'admin', username: 'masa' };
  store.connected = true;
  undo.setHistoryState({ undo: 1, redo: 0, undoStep: { action: 'item:update', title: 'A' } });
  // ozgun senaryo (yazim.mjs): ilk gonderim sunucuya yazilir ama yanit zaman asimina ugrar
  let server = 'eski metin';
  const sent = [];
  let first = true;
  const q = pw.createWriteQueue({ delay: 20, onChange: (c) => store.setPending('inspector', c) });
  const off = store.onFlushPending(() => q.settleAll());
  q.schedule('item:x:description', {
    value: 'yeni metin', read: () => server,
    send: async (v) => { sent.push(v); server = v; if (first) { first = false; const e = new Error('timeout'); e.code = 'timeout'; throw e; } },
  });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(q.isUnsent('item:x:description'), true);
  // Ctrl+Z: once bekleyen yazim sonuclanir (sunucuda zaten "yeni metin" var: kuyruktan duser), sonra geri alma istenir
  await undo.runHistory('undo');
  assert.equal(q.has('item:x:description'), false);
  server = 'eski metin'; // geri alma sunucuda uygulandi
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(sent, ['yeni metin'], 'geri alinan metin yeniden gonderilmedi');
  off();
  // hala gonderilemeyen yazim varsa geri alma yapilmaz ve soylenir
  const q2 = pw.createWriteQueue({ delay: 20, onChange: (c) => store.setPending('inspector2', c) });
  const off2 = store.onFlushPending(() => q2.settleAll());
  q2.schedule('item:y:title', {
    value: 'yeni', read: () => 'eski',
    send: async () => { const e = new Error('timeout'); e.code = 'timeout'; throw e; },
  });
  await new Promise((r) => setTimeout(r, 60));
  E.toastRoot.children.length = 0;
  await undo.runHistory('undo');
  assert.match(E.toastText(), /Gönderilemeyen bir yazım var/);
  q2.clear();
  off2();
});

test('A5: istek surerken gelen basislar yutulmaz, sirayla uygulanir (kod)', () => {
  const s = src('public/js/undo.js');
  assert.match(s, /if \(busy\) \{ if \(queued\.length < QUEUE_MAX\) queued\.push\(dir\); return; \}/);
  assert.match(s, /const next = ok \? queued\.shift\(\) : null;/);
});

test('A6, A7, A8: etiketler ve onay metinleri', async () => {
  const E = await clientEnv();
  const { log, undo } = E;
  assert.equal(log.stepText({ action: 'item:update', title: 'A Ordusu', fields: ['title', 'titleEn'] }), 'A Ordusu: adı değiştirildi');
  assert.equal(log.stepText({ action: 'item:update', title: 'A Ordusu', fields: ['description', 'descriptionEn'] }), 'A Ordusu: açıklaması değiştirildi');
  assert.equal(log.stepText({ action: 'item:update', title: 'A Ordusu', fields: ['title', 'status'] }), 'A Ordusu değiştirildi');
  assert.equal(log.actionLabel('history:undo'), 'geri aldı:');
  assert.equal(log.actionLabel('history:redo'), 'ileri aldı:');
  const w = undo.resultText({ dir: 'undo', dropped: true, applied: 0, step: { action: 'item:delete', title: 'GIZLI' }, skipped: [{ kind: 'items', name: 'GIZLI', why: 'widened' }], skippedCount: 1 });
  assert.match(w.text, /kimin görebileceği değişti/);
  const l = src('public/js/panels/log.js');
  assert.equal((l.match(/Bu dönüş Ctrl\+Z ile geri alınamaz ve geri alma geçmişi silinir/g) || []).length, 2);
  assert.equal((l.match(/This cannot be undone with Ctrl\+Z and the undo history is cleared/g) || []).length, 2);
});

test('A3, A4: kullanici menusunde "Gorsel yedegini yukle" satiri; telefonda ileri al oku menude', () => {
  const m = src('public/js/main-account.js');
  assert.match(m, /label: t\('Görsel yedeğini yükle \(\.zip\)…', 'Upload image backup \(\.zip\)…'\), icon: 'upload'/);
  assert.match(m, /committee && tiny && !store\.isPresenting\(\) && \{\n\s+label: t\('İleri al', 'Redo'\)/);
  const css = src('public/css/shell.css');
  assert.match(css, /@media \(max-width: 560px\) \{\n\s+\.undo-bar \.undo-redo \{ display: none; \}/);
  const p = src('public/js/io/project.js');
  assert.match(p, /kullanıcı menüsünden "Görsel yedeğini yükle"yi seçin/);
});

// ================================================================ kapanis: son dogrulamanin biraktiklari (Y-1, N-1, A6)

test('Y-1: taraflar degisse de istihbarat acilisini GERI ALMAK ikonu gizler (daraltma reddedilmez); yeniden acmak reddedilir', () => {
  // dogrulayicinin ozgun senaryosu (guv/v_g2_daralt.mjs): Lubnan Ordusu taraflari karsi_komite, ikon acilir,
  // ikinci sekme taraflari savunma_bakani yapar, ilk sekme Ctrl+Z
  const { act, hist, itemOf, d, sv } = scene();
  const secret = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const f = act('faction:create', { faction: { name: 'Lübnan Ordusu' } }).data.faction;
  act('faction:update', { id: f.id, patch: { parties: { profiles: [d.id], groups: [] } } }, { tab: TAB2 });
  const ev = act('item:create', { item: { type: 'marker', layerId: secret.id, title: 'Darbe Planlama Evi', description: 'not', geometry: pt() } }).data.item;
  act('intel:reveal', { itemId: ev.id, factionId: f.id, notes: true });
  assert.ok(itemOf(ev.id).intel.profiles.includes(d.id));
  act('faction:update', { id: f.id, patch: { parties: { profiles: [sv.id], groups: [] } } }, { tab: TAB2 });
  const u = hist('undo');
  assert.equal(u.data.history.applied, 1, 'gizleme yonu uygulanir');
  assert.equal(u.data.history.skippedCount, 0);
  assert.equal(itemOf(ev.id).intel, undefined, 'karsi_komite artik ikonu gormez');
  assert.equal(((itemOf(ev.id).visibility || {}).allowedProfiles || []).includes(d.id), false);
  // ileri almak eski tarafa yeniden acardi: reddedilir
  const r = hist('redo');
  assert.equal(r.data.history.applied, 0);
  assert.equal(r.data.history.skipped[0].why, 'widened');
  assert.equal(itemOf(ev.id).intel, undefined);
});

test('Y-1: taraflar degisse de acilisi geri alma hamlesinin ILERI alinmasi (yine gizleme) uygulanir', () => {
  const { act, hist, itemOf, d, sv } = scene();
  const secret = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const f = act('faction:create', { faction: { name: 'F' } }).data.faction;
  act('faction:update', { id: f.id, patch: { parties: { profiles: [d.id], groups: [] } } }, { tab: TAB2 });
  const ev = act('item:create', { item: { type: 'marker', layerId: secret.id, title: 'Ev', geometry: pt() } }).data.item;
  act('intel:reveal', { itemId: ev.id, factionId: f.id });
  act('intel:conceal', { itemId: ev.id, factionId: f.id });
  assert.equal(hist('undo').data.history.applied, 1, 'taraflar ayniyken acilis geri gelir');
  assert.ok(itemOf(ev.id).intel.profiles.includes(d.id));
  act('faction:update', { id: f.id, patch: { parties: { profiles: [sv.id], groups: [] } } }, { tab: TAB2 });
  const r = hist('redo');
  assert.equal(r.data.history.applied, 1, 'gizleme yonu taraflar degisse de uygulanir');
  assert.equal(itemOf(ev.id).intel, undefined);
});

test('Y-1: aciklamayi yeni bir tarafa acan yon, taraflar degistiyse reddedilir (aciklama da acilis sayilir)', () => {
  const { act, hist, itemOf, d, sv } = scene();
  const secret = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const f = act('faction:create', { faction: { name: 'F' } }).data.faction;
  act('faction:update', { id: f.id, patch: { parties: { profiles: [d.id], groups: [] } } }, { tab: TAB2 });
  const ev = act('item:create', { item: { type: 'marker', layerId: secret.id, title: 'Ev', description: 'GIZLI-NOT', geometry: pt() } }).data.item;
  act('intel:reveal', { itemId: ev.id, factionId: f.id, notes: true });
  act('intel:reveal', { itemId: ev.id, factionId: f.id, notes: false }, { at: undefined });
  assert.deepEqual(intelNotesOf(itemOf(ev.id)).profiles, []);
  act('faction:update', { id: f.id, patch: { parties: { profiles: [d.id, sv.id], groups: [] } } }, { tab: TAB2 });
  // geri almak aciklamayi karsi_komite'ye yeniden acardi
  const u = hist('undo');
  assert.equal(u.data.history.applied, 0);
  assert.equal(u.data.history.skipped[0].why, 'widened');
  assert.deepEqual(intelNotesOf(itemOf(ev.id)).profiles, []);
});

test('N-1: yazip eski metne donunce birlesen adim bos kalir ve siradan cikar (Ctrl+Z bos adima takilmaz)', () => {
  // dogrulayicinin senaryosu (guv/v_noop.mjs): ad " M" eklenip birlestirme penceresinde eski ada doner
  const { act, hist, itemOf, info, tick } = scene();
  const L = act('layer:create', { layer: { name: 'Katman' } }).data.layer;
  const it = act('item:create', { item: { type: 'marker', layerId: L.id, title: 'Gozlem 33.3', geometry: pt() } }).data.item;
  const base = info().undo;
  const t0 = tick();
  act('item:update', { id: it.id, patch: { title: 'Gozlem 33.3 M' } }, { at: t0 });
  assert.equal(info().undo, base + 1);
  const back = act('item:update', { id: it.id, patch: { title: 'Gozlem 33.3' } }, { at: t0 + 800 });
  assert.equal(back.recorded.merged, true);
  assert.equal(back.recorded.vanished, true);
  assert.equal(info().undo, base, 'bos adim sirada kalmadi');
  assert.equal(info().undoStep.action, 'item:create');
  // siradaki geri alma gercek bir hamleyi geri alir
  const u = hist('undo');
  assert.equal(u.data.history.applied, 1);
  assert.equal(itemOf(it.id), null);
});

test('N-1: birlesen adim hala bir sey degistiriyorsa sirada kalir; bos adim dusunce bellek sayaci da duser', () => {
  const { act, info, tick, history, s } = scene();
  const L = act('layer:create', { layer: { name: 'Katman' } }).data.layer;
  const it = act('item:create', { item: { type: 'marker', layerId: L.id, title: 'A', geometry: pt() } }).data.item;
  const bytes0 = history.stats(s).bytes;
  const t0 = tick();
  act('item:update', { id: it.id, patch: { title: 'AB' } }, { at: t0 });
  const m = act('item:update', { id: it.id, patch: { title: 'ABC' } }, { at: t0 + 300 });
  assert.equal(m.recorded.merged, true);
  assert.equal(m.recorded.vanished, undefined);
  assert.equal(info().undo, 3);
  const z = act('item:update', { id: it.id, patch: { title: 'A' } }, { at: t0 + 600 });
  assert.equal(z.recorded.vanished, true);
  assert.equal(info().undo, 2);
  assert.equal(history.stats(s).bytes, bytes0);
  // denge ayari da ayni: deger eski haline donunce adim kalmaz
  const t1 = tick();
  act('session:balance', { patch: { lossRate: 1.5 } }, { at: t1 });
  assert.equal(info().undo, 3);
  const b = act('session:balance', { patch: { lossRate: 1 } }, { at: t1 + 400 });
  assert.equal(b.recorded.vanished, true);
  assert.equal(info().undo, 2);
});

test('A6 kapanis: ad degisikligi adimi eski adi, denge adimi ayarin anahtarini tasir', () => {
  const { act, hist, info, tick } = scene();
  const L = act('layer:create', { layer: { name: 'Katman' } }).data.layer;
  const it = act('item:create', { item: { type: 'marker', layerId: L.id, title: 'Gozlem R1', titleEn: 'Watch R1', geometry: pt() } }).data.item;
  act('item:update', { id: it.id, patch: { title: 'Gozlem R2', titleEn: 'Watch R2' } });
  const st = info().undoStep;
  assert.equal(st.title, 'Gozlem R2');
  assert.equal(st.was, 'Gozlem R1');
  assert.equal(st.wasEn, 'Watch R1');
  // birlesen yazimda ilk ad korunur
  const t0 = tick();
  act('item:update', { id: it.id, patch: { title: 'Gozlem R3' } }, { at: t0 });
  act('item:update', { id: it.id, patch: { title: 'Gozlem R34' } }, { at: t0 + 300 });
  assert.equal(info().undoStep.was, 'Gozlem R2');
  assert.equal(info().undoStep.title, 'Gozlem R34');
  // geri alma yaniti ve gunluk kaydi da tasir
  const u = hist('undo');
  assert.equal(u.data.history.step.was, 'Gozlem R2');
  assert.equal(u.res.log.of.was, 'Gozlem R2');
  // ad degismeyen guncellemede alan yok
  act('item:update', { id: it.id, patch: { description: 'not' } });
  assert.equal(info().undoStep.was, undefined);
  // denge
  act('session:balance', { patch: { supplyRange: 1 } }); // yeni komitede kapali dogan bir ayar (SPEC-v46 O10: seaBlocks acik dogar)
  assert.deepEqual(info().undoStep.fields, ['supplyRange']);
  act('session:balance', { reset: true });
  assert.deepEqual(info().undoStep.fields, ['supplyRange']);
});

test('A6 kapanis, istemci: etiket eski adi ve degisen denge ayarinin adini soyler', async () => {
  const E = await clientEnv();
  const i18n = await import('../../shared/i18n.js');
  const inLang = (lang, fn) => {
    const prev = i18n.getLang();
    i18n.setLang(lang, { reload: false });
    try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
  };
  const both = (fn) => [inLang('tr', fn), inLang('en', fn)];
  assert.deepEqual(both(() => E.log.stepText({ action: 'item:update', title: 'Gozlem R2', titleEn: 'Watch R2', fields: ['title', 'titleEn'], was: 'Gozlem R1', wasEn: 'Watch R1' })),
    ['Gozlem R2: adı değiştirildi (önceki ad: Gozlem R1)', 'Watch R2: name changed (was: Watch R1)']);
  assert.deepEqual(both(() => E.log.stepText({ action: 'item:update', title: 'Gozlem R2', fields: ['title'] })),
    ['Gozlem R2: adı değiştirildi', 'Gozlem R2: name changed']);
  // yalniz Ingilizce ad degistiyse Turkce etikette eski ad yinelenmez
  assert.deepEqual(both(() => E.log.stepText({ action: 'item:update', title: 'Beyrut', titleEn: 'Temp X', fields: ['titleEn'], was: 'Beyrut', wasEn: 'Beirut' })),
    ['Beyrut: adı değiştirildi', 'Temp X: name changed (was: Beirut)']);
  // ayar adlarini Savas paneli verir (war.js setBalanceNamer); verilmediyse genel etiket
  assert.deepEqual(both(() => E.log.stepText({ action: 'session:balance', fields: ['seaBlocks'] })),
    ['Denge ayarları değiştirildi', 'Balance settings changed']);
  E.log.setBalanceNamer((key) => (key === 'seaBlocks' ? ['Deniz doğrudan ateşi keser', 'Sea blocks direct fire'] : null));
  try {
    assert.deepEqual(both(() => E.log.stepText({ action: 'session:balance', fields: ['seaBlocks'] })),
      ['Denge ayarı değiştirildi: Deniz doğrudan ateşi keser', 'Balance setting changed: Sea blocks direct fire']);
    assert.deepEqual(both(() => E.log.stepText({ action: 'session:balance', fields: ['seaBlocks', 'lossRate'] })),
      ['Denge ayarları değiştirildi', 'Balance settings changed']);
    assert.deepEqual(both(() => E.log.stepText({ action: 'session:balance', fields: ['bilinmeyen'] })),
      ['Denge ayarları değiştirildi', 'Balance settings changed']);
  } finally {
    E.log.setBalanceNamer(null);
  }
  // Savas paneli adlari kendi tablosundan kaydeder (her ayarin adi var)
  const w = src('public/js/panels/war.js');
  assert.match(w, /setBalanceNamer\(\(key\) => \{/);
  assert.match(w, /import \{ setBalanceNamer \} from '\.\/log\.js';/);
});
