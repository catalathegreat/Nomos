// v24 duzeltme 1. gecis, sunucu ve cekirdek (docs/denetim/v24-2026-11-24/duzeltme.md S-1 ile S-7). Kurgusal Model BM kriz
// haritasi; zararsiz egitim yazilimi. Islemler gercek kurallardan (server/ops.js applyOp, server/undo.js) gecer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { captureState, buildFullState } from '../../server/realtime.js';
import { createHistory, captureHistory, HISTORY_STEP_BYTES } from '../../server/undo.js';
import { filterStateFor } from '../../shared/visibility.js';
import { joinCounts, partyCards, recolorCounts, recolorStepBytes } from '../../shared/party.js';
import { REQ_TTL_MS } from '../../server/ops-party.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'duzeltmeSekmesi_0001';
const TAB2 = 'duzeltmeSekmesi_0002';
const PW = 'Cok-Gizli-Sifre-9173';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });

function scene(limits) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  const admin2 = makeProfile({ username: 'masa2', displayName: 'İkinci Masa', role: 'admin', passHash: HASH });
  const s = newSessionData({ name: 'Taraf', admin });
  s.profiles.push(admin2);
  let history = createHistory(limits);
  let clock = 1_000_000;
  let n = 0;
  const act = (kind, payload = {}, { by = admin, tab = by === admin2 ? TAB2 : TAB, ctx = {} } = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, by, { kind, ...payload }, { passHash: HASH, ...ctx });
    const recorded = history.record(s, { profile: by, tab, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return { res, recorded, data: res.data };
  };
  const hist = (dir, { by = admin, tab = by === admin2 ? TAB2 : TAB } = {}) => {
    const out = act(`history:${dir}`, {}, { by, tab, ctx: { history: history.forTab(s, by, tab) } });
    return { ...out.data.history, changed: out.res.changed };
  };
  const create = (name, o = {}, opts) => act('party:create', {
    name, color: '#2563eb', account: { username: `u${++n}x`, password: PW }, faction: {}, ...o,
  }, opts).data;
  const closed = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const mk = (extra = {}) => act('item:create', { item: { type: 'marker', layerId: closed.id, geometry: pt(), icon: { color: '#2563eb' }, ...extra } }).data.item;
  const desk2 = { by: admin2 };
  return {
    s, admin, admin2, desk2, act, hist, create, closed, mk,
    // kalici gecmisten yeniden yukle (disk dosyasi uzerinden)
    reload() {
      const text = history.dump(s).text;
      history = createHistory({ load: () => JSON.parse(text) });
    },
    fac: (id) => s.factions.find((x) => x.id === id) || null,
    item: (id) => s.items.find((x) => x.id === id) || null,
    prof: (id) => s.profiles.find((x) => x.id === id) || null,
    tag: (id) => { const f = s.factions.find((x) => x.id === id); return (f && s.palette.find((c) => c.id === f.tagId)) || null; },
    see: (id) => filterStateFor(buildFullState(s), s.profiles.find((x) => x.id === id)),
    stats: () => history.info(s, admin, TAB),
  };
}
const tryIt = (f) => { try { f(); return null; } catch (e) { return e; } };

// ---------------------------------------------------------------- S-1

// Lejantta bagli etiket ile ordu ayni adi ve rengi tasir
function agree(x, id, name, color) {
  const f = x.fac(id);
  assert.deepEqual([f.name, f.color], [name, color], 'ordu');
  const c = x.tag(id);
  assert.deepEqual([c.name, c.color], [name, color], 'lejant satiri');
}

test('S-1 D2: lejant arada kapatilip acildi; ad ve renk geri ve ileri alininca bugunku etiket de izler, yama etiketi tasir', () => {
  const x = scene();
  const { faction: f } = x.create('Eski Ad', { legend: true });
  x.act('party:update', { factionId: f.id, patch: { name: 'Yeni Ad', color: '#14b8a6' } });
  x.act('party:legend', { factionId: f.id, on: false }, x.desk2);
  x.act('party:legend', { factionId: f.id, on: true }, x.desk2);
  const u = x.hist('undo');
  agree(x, f.id, 'Eski Ad', '#2563eb');
  assert.ok(u.changed.palette.has(x.tag(f.id).id), 'lejant yamasi gider');
  assert.equal(x.see(x.s.profiles[2].id).palette.map((c) => c.name).join(), 'Eski Ad', 'delege de ayni adi gorur');
  const r = x.hist('redo');
  agree(x, f.id, 'Yeni Ad', '#14b8a6');
  assert.equal(r.skippedCount, 0, 'adimin uclari bugunku etiketi tasir');
  x.hist('undo');
  x.reload();
  x.hist('redo');
  agree(x, f.id, 'Yeni Ad', '#14b8a6');
});

test('S-1 renk: lejant renk degisiminden sonra acildi, geri alinca etiket rengi ordununki olur; elle boyanan etiket kalir', () => {
  const x = scene();
  const { faction: f } = x.create('Kuzey');
  x.act('party:update', { factionId: f.id, patch: { color: '#14b8a6' } });
  x.act('party:legend', { factionId: f.id, on: true }, x.desk2);
  x.hist('undo');
  agree(x, f.id, 'Kuzey', '#2563eb');
  x.hist('redo');
  agree(x, f.id, 'Kuzey', '#14b8a6');
  x.act('palette:update', { id: x.tag(f.id).id, patch: { color: '#111111' } }, x.desk2);
  x.hist('undo');
  assert.equal(x.fac(f.id).color, '#2563eb');
  assert.equal(x.tag(f.id).color, '#111111', 'bilerek verilen etiket rengi ezilmez');
});

test('S-1 D3: lejanta hic yazilmamis ad geri ya da ileri almayla delegelere acilmaz; ordu ve lejant ayni kalir', () => {
  const x = scene();
  const { faction: f } = x.create('Gizli Ad');
  x.act('party:update', { factionId: f.id, patch: { name: 'Acik Ad' } });
  x.act('party:legend', { factionId: f.id, on: true }, x.desk2);
  const u = x.hist('undo');
  assert.equal(u.applied, 0);
  assert.equal(u.skipped[0].why, 'widened');
  agree(x, f.id, 'Acik Ad', '#2563eb');
  assert.doesNotMatch(JSON.stringify(x.see(x.s.profiles[2].id).palette), /Gizli Ad/);
  // ileri alma da ayni kural
  const y = scene();
  const { faction: g } = y.create('Bir');
  y.act('party:update', { factionId: g.id, patch: { name: 'Iki' } });
  y.hist('undo');
  y.act('party:legend', { factionId: g.id, on: true }, y.desk2);
  assert.equal(y.hist('redo').applied, 0);
  agree(y, g.id, 'Bir', '#2563eb');
});

test('S-1 D: faction:update adi atlanirsa etiket de atlanir; arada yalniz esir alindiysa ad ve etiket birlikte doner (v49)', () => {
  const x = scene();
  const { faction: f } = x.create('Kuzey', { legend: true });
  const g = x.create('Güney').faction;
  x.act('faction:update', { id: f.id, patch: { name: 'Yeni Kuzey' } });
  x.act('faction:prisoners', { id: f.id, factionId: g.id, count: 5 }, x.desk2);
  x.hist('undo');
  agree(x, f.id, 'Kuzey', '#2563eb');
  assert.deepEqual(x.s.factions.find((y) => y.id === f.id).held, [{ factionId: g.id, count: 5 }]);
  const y = scene();
  const k = y.create('Kuzey', { legend: true }).faction;
  y.act('faction:update', { id: k.id, patch: { name: 'Yeni Kuzey' } });
  y.act('faction:update', { id: k.id, patch: { name: 'Öteki Kuzey' } }, y.desk2);
  y.hist('undo');
  agree(y, k.id, 'Öteki Kuzey', '#2563eb');
});

// ---------------------------------------------------------------- S-2

function intelScene(n = 3, limits) {
  const x = scene(limits);
  const a = x.create('Kuzey');
  const b = x.create('Güney');
  const items = Array.from({ length: n }, () => x.mk());
  for (const it of items) x.act('intel:reveal', { itemId: it.id, factionId: a.faction.id });
  x.act('intel:reveal', { itemId: items[0].id, factionId: b.faction.id });
  return { x, a, b, items };
}

test('S-2: intel:conceal { factionId, all } tarafin butun acilislarini TEK islem ve TEK adimda kapatir; oteki tarafinki kalir', () => {
  const { x, a, b, items } = intelScene();
  const before = x.stats().undo;
  const log = x.s.log.length;
  const out = x.act('intel:conceal', { factionId: a.faction.id, all: true });
  assert.equal(out.data.count, 3);
  assert.equal(x.stats().undo, before + 1);
  assert.equal(x.s.log.length, log + 1);
  assert.match(out.res.log.title, /^3 ikon \/ Kuzey$/);
  assert.match(out.res.log.titleEn, /^3 icons \/ Kuzey$/);
  assert.equal(x.see(a.profile.id).items.length, 0);
  assert.equal(x.see(b.profile.id).items.length, 1, 'oteki tarafin acilisi durur');
  assert.equal(x.item(items[1].id).intel, undefined);
  x.hist('undo');
  assert.equal(x.see(a.profile.id).items.length, 3);
  x.hist('redo');
  assert.equal(x.see(a.profile.id).items.length, 0);
  // hicbiri yoksa yazmaz; tek basina kapatmakla ayni sonuc
  const again = x.act('intel:conceal', { factionId: a.faction.id, all: true });
  assert.equal(again.res.readOnly, true);
  const one = intelScene();
  for (const it of one.items) one.x.act('intel:conceal', { itemId: it.id, factionId: one.a.faction.id });
  const shape = (z) => z.x.s.items.map((it) => [it.visibility, !!it.intel]);
  assert.deepEqual(shape(one).map(String).length, shape({ x }).length);
  assert.deepEqual(one.x.s.items.map((it) => [it.visibility.mode, !!it.intel]), x.s.items.map((it) => [it.visibility.mode, !!it.intel]));
});

test('S-2: toplu kapatmanin geri alinisinda arada degisen ikon atlanir, otekiler doner; ret noktalari iki dilli', () => {
  const { x, a, items } = intelScene();
  x.act('intel:conceal', { factionId: a.faction.id, all: true });
  x.act('item:update', { id: items[1].id, patch: { title: 'Arada' } }, x.desk2);
  const u = x.hist('undo');
  assert.deepEqual([u.applied, u.skippedCount], [2, 1]);
  assert.equal(x.see(a.profile.id).items.length, 2);
  for (const payload of [{ all: true }, { all: true, factionId: 'f_yok00001' }, { all: 1, factionId: a.faction.id }, { all: true, factionId: a.faction.id, itemId: items[0].id }, { all: true, factionId: a.faction.id, lastSeen: true }]) {
    const snap = JSON.stringify(x.s);
    const e = tryIt(() => applyOp(x.s, x.admin, { kind: 'intel:conceal', ...payload }, {}));
    assert.ok(e && e.messageEn && e.message !== e.messageEn, JSON.stringify(payload));
    assert.equal(JSON.stringify(x.s), snap);
  }
  const d = tryIt(() => applyOp(x.s, x.prof(a.profile.id), { kind: 'intel:conceal', factionId: a.faction.id, all: true }, {}));
  assert.match(d.message, /Kriz Masası/);
});

// ---------------------------------------------------------------- S-3

test('S-3: joinVisibility istihbarati kopyalarken hedefin eski son bilinen konum isareti kalkar; geri al ikisini birlikte getirir', () => {
  const x = scene();
  const a = x.create('Kuzey');
  const b = x.create('', { account: { username: 'kuzey2', password: PW }, faction: { id: a.faction.id } });
  const it = x.mk();
  const other = x.mk();
  x.act('intel:reveal', { itemId: it.id, factionId: a.faction.id });
  x.act('intel:conceal', { itemId: it.id, factionId: a.faction.id, lastSeen: true });
  x.act('faction:update', { id: a.faction.id, patch: { links: { remove: { profiles: [b.profile.id] } } } });
  for (const i of [it, other]) x.act('intel:reveal', { itemId: i.id, factionId: a.faction.id });
  assert.deepEqual(x.s.lastSeen.map((m) => m.for.profiles), [[b.profile.id]]);
  x.act('party:joinVisibility', { from: a.profile.id, to: b.profile.id });
  const see = () => { const v = x.see(b.profile.id); return [v.items.length, (v.lastSeen || []).length]; };
  assert.deepEqual(see(), [2, 0], 'ikon ve isaret birlikte gorunmez');
  x.hist('undo');
  assert.deepEqual(see(), [0, 1]);
  x.hist('redo');
  assert.deepEqual(see(), [2, 0]);
  // ikon atlanirsa isareti de atlanir (bolunmez), oteki ikon yine kapanir
  x.act('item:update', { id: it.id, patch: { visibility: { mode: 'custom', allowedProfiles: [b.profile.id], allowedGroups: [] } } }, x.desk2);
  const u = x.hist('undo');
  assert.equal(u.applied, 1);
  assert.deepEqual(see(), [1, 0]);
});

test('S-3: isaret arada degistiyse ikonu da oldugu gibi kalir (bolunmez)', () => {
  const x = scene();
  const a = x.create('Kuzey');
  const b = x.create('', { account: { username: 'kuzey2', password: PW }, faction: { id: a.faction.id } });
  const c = x.create('Güney');
  const it = x.mk();
  x.act('faction:update', { id: a.faction.id, patch: { links: { add: { profiles: [c.profile.id] } } } });
  x.act('intel:reveal', { itemId: it.id, factionId: a.faction.id });
  x.act('intel:conceal', { itemId: it.id, factionId: a.faction.id, lastSeen: true });
  x.act('faction:update', { id: a.faction.id, patch: { links: { remove: { profiles: [b.profile.id, c.profile.id] } } } });
  x.act('intel:reveal', { itemId: it.id, factionId: a.faction.id });
  x.act('party:joinVisibility', { from: a.profile.id, to: b.profile.id });
  assert.deepEqual(x.s.lastSeen.map((m) => m.for.profiles), [[c.profile.id]], 'isaret ucuncu giriste kalir');
  x.act('lastSeen:delete', { itemId: it.id }, x.desk2);
  const u = x.hist('undo');
  assert.equal(u.applied, 0);
  assert.equal(x.see(b.profile.id).items.length, 1);
});

// ---------------------------------------------------------------- S-4

test('S-4: geri al Kriz Masasi yapilan girisi yeniden tarafin girisi yapmaz; eski kayittaki bag renk geri alinirken degismez', () => {
  const x = scene();
  const a = x.create('Kuzey');
  const b = x.create('', { account: { username: 'kuzey2', password: PW }, faction: { id: a.faction.id } });
  x.act('faction:delete', { id: a.faction.id });
  x.act('profile:update', { id: a.profile.id, patch: { role: 'admin', password: 'Uzun-Sifre-123456' } });
  x.hist('undo');
  assert.deepEqual(x.fac(a.faction.id).parties.profiles, [b.profile.id]);
  const it = x.mk();
  x.act('intel:reveal', { itemId: it.id, factionId: a.faction.id });
  assert.equal(JSON.stringify(x.item(it.id).visibility).includes(a.profile.id), false);
  // v23 kaydi: Kriz Masasi kimligi zaten listede; ilgisiz geri alma onu yazmaz
  const y = scene();
  const c = y.create('Eski');
  y.s.factions = y.s.factions.map((f) => ({ ...f, parties: { profiles: [c.profile.id, y.admin2.id], groups: [] } }));
  y.act('party:update', { factionId: c.faction.id, patch: { color: '#14b8a6' } });
  y.hist('undo');
  assert.deepEqual(y.fac(c.faction.id).parties.profiles, [c.profile.id, y.admin2.id]);
});

test('S-4: kayit noktasina ve yedege donus Kriz Masasi kimligini taraf listesinden atar', () => {
  const x = scene();
  const a = x.create('Kuzey');
  const b = x.create('Güney');
  x.act('snapshot:create', { name: 'S1' });
  x.act('profile:update', { id: a.profile.id, patch: { role: 'admin', password: 'Uzun-Sifre-123456' } });
  x.act('snapshot:restore', { id: x.s.snapshots[0].id });
  assert.equal(x.fac(a.faction.id).parties, undefined);
  assert.deepEqual(x.fac(b.faction.id).parties.profiles, [b.profile.id]);
});

// ---------------------------------------------------------------- S-5

test('S-5: faction:update links yalniz verilen kimlikleri ekler ve cikarir; arada eklenen giris dusmez', () => {
  const x = scene();
  const a = x.create('Kuzey');
  const b = x.create('', { account: { username: 'kuzey2', password: PW }, faction: { id: a.faction.id } });
  const c = x.create('', { account: { username: 'kuzey3', password: PW }, faction: { id: a.faction.id } }, x.desk2);
  const out = x.act('faction:update', { id: a.faction.id, patch: { links: { remove: { profiles: [b.profile.id] } } } });
  assert.deepEqual(x.fac(a.faction.id).parties.profiles, [a.profile.id, c.profile.id]);
  assert.deepEqual(out.res.log.fields, ['parties'], 'gunluk bugunku alan adiyla yazar');
  x.hist('undo');
  assert.deepEqual(x.fac(a.faction.id).parties.profiles, [a.profile.id, b.profile.id, c.profile.id]);
  const g = x.act('group:create', { group: { name: 'Kabine' } }).data.group;
  x.act('faction:update', { id: a.faction.id, patch: { links: { add: { groups: [g.id, 'g_yok00001'] }, remove: { profiles: ['p_yok00001'] } } } });
  assert.deepEqual(x.fac(a.faction.id).parties, { profiles: [a.profile.id, b.profile.id, c.profile.id], groups: [g.id] });
  for (const bad of [{ links: null }, { links: [] }, { links: {} }, { links: { add: 5 } }, { links: { remove: { profiles: 'x' } } }, { links: { add: { profiles: [a.profile.id] } }, parties: null }]) {
    const snap = JSON.stringify(x.s);
    const e = tryIt(() => applyOp(x.s, x.admin, { kind: 'faction:update', id: a.faction.id, patch: bad }, {}));
    assert.ok(e && e.messageEn, JSON.stringify(bad));
    assert.equal(JSON.stringify(x.s), snap);
  }
  const many = Array.from({ length: 201 }, (_, i) => `p_dolgu${i}`);
  x.s.profiles = [...x.s.profiles, ...many.map((id) => ({ ...x.prof(a.profile.id), id, username: id }))];
  assert.match(tryIt(() => applyOp(x.s, x.admin, { kind: 'faction:update', id: a.faction.id, patch: { links: { add: { profiles: many } } } }, {})).message, /en çok 200/);
});

// ---------------------------------------------------------------- S-6

test('S-6: reqId yaniti silinmis tarafi basari diye dondurmez; kalan kayitlar bugunku halleriyle doner', () => {
  const x = scene();
  const req = (over = {}) => ({ reqId: 'istek_000000001', name: 'Kuzey', color: '#2563eb', account: { username: 'kuzey', password: PW }, faction: {}, ...over });
  const one = x.act('party:create', req()).data;
  x.act('faction:delete', { id: one.faction.id }, x.desk2);
  x.act('profile:delete', { id: one.profile.id }, x.desk2);
  const two = x.act('party:create', req()).data;
  assert.equal(two.replay, undefined, 'kayit bilinmiyor sayilir, taraf yeniden acilir');
  assert.ok(x.prof(two.profile.id) && x.fac(two.faction.id));
  assert.equal(partyCards(x.s).length, 1);
  // yalniz giris silindiyse ikinci ordu dogmaz; yanit kalan orduyu bugunku adiyla verir
  x.act('party:update', { factionId: two.faction.id, patch: { name: 'Kuzey B' } }, x.desk2);
  x.act('profile:delete', { id: two.profile.id }, x.desk2);
  const three = x.act('party:create', req()).data;
  assert.deepEqual([three.replay, three.profile, three.faction.name], [true, undefined, 'Kuzey B']);
  assert.equal(x.s.factions.length, 1);
  // yalniz ordu silindiyse giris doner
  const y = scene();
  const p = y.act('party:create', req()).data;
  y.act('faction:delete', { id: p.faction.id }, y.desk2);
  const q = y.act('party:create', req()).data;
  assert.deepEqual([q.replay, q.faction, q.profile.id], [true, undefined, p.profile.id]);
  assert.equal(q.profile.passHash, undefined);
  // var olan orduya giris: giris silindiyse ordunun durmasi yetmez
  const k = y.create('Doğu');
  const join = { reqId: 'istek_000000002', name: '', account: { username: 'dogu2', password: PW }, faction: { id: k.faction.id } };
  const j = y.act('party:create', join).data;
  y.act('profile:delete', { id: j.profile.id }, y.desk2);
  const j2 = y.act('party:create', join).data;
  assert.equal(j2.replay, undefined);
  assert.ok(y.prof(j2.profile.id));
});

test('S-6: faction.id yanlis turde yeni ordu acmaz', () => {
  const x = scene();
  for (const id of [0, false, NaN, 5, true, [], {}]) {
    const e = tryIt(() => x.act('party:create', { name: 'N', color: '#2563eb', account: { username: 'qq1', password: PW }, faction: { id } }));
    assert.match(String(e && e.message), /Taraf bulunamadı/, String(id));
  }
  assert.equal(x.s.factions.length, 0);
  assert.ok(x.create('Bos kimlik', { faction: { id: '' } }).faction, 'bos kimlik yeni ordudur');
});

// ---------------------------------------------------------------- S-7

test('S-7: renk adiminin tahmini sunucunun saydigiyla birebir; uyari yalniz gercekten siraya girmeyecekse', () => {
  const run = (mode, { parties = 4, seen = 2, n = 6, desc = 60, legend = false, color = '#2563eb' } = {}) => {
    const x = scene();
    const a = x.create('Kuzey', { legend });
    const ps = [a.profile.id];
    for (let i = 1; i < parties; i++) ps.push(x.create(`T${i}`).profile.id);
    for (let i = 0; i < n; i++) {
      x.mk({ factionId: a.faction.id, icon: { color }, description: 'x'.repeat(desc), visibility: mode === 'custom' ? { mode, allowedProfiles: ps.slice(0, seen), allowedGroups: [] } : { mode } });
    }
    const est = recolorStepBytes(x.s, a.faction.id);
    return { x, a, est };
  };
  for (const mode of ['public', 'admin', 'custom', 'inherit']) {
    for (const legend of [false, true]) {
      const { x, a, est } = run(mode, { legend });
      // tavan tam tahmin: siraya girer; bir bayt eksik: girmez
      const exact = scene({ stepMaxBytes: est });
      Object.assign(exact.s, structuredClone(x.s));
      assert.equal(exact.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } }).recorded.queued, true, `${mode} ${legend}`);
      const less = scene({ stepMaxBytes: est - 1 });
      Object.assign(less.s, structuredClone(x.s));
      assert.equal(less.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } }).recorded.tooBig, true, `${mode} ${legend}`);
    }
  }
  const big = (count, seen) => {
    const { x, a } = run('public', { n: 1, parties: 40 });
    const [one] = x.s.items;
    x.s.items = Array.from({ length: count }, (_, i) => ({ ...one, id: `i_kopya${i}`, ...(seen ? { visibility: { mode: 'custom', allowedProfiles: x.s.profiles.slice(2, 2 + seen).map((p) => p.id), allowedGroups: [] } } : {}) }));
    return recolorCounts(x.s, a.faction.id).tooBig;
  };
  assert.equal(big(1500, 0), false, 'herkese acikta gorenler listesi tutulmaz');
  assert.equal(big(6000, 0), true);
  assert.ok(HISTORY_STEP_BYTES > 0);
});

test('S-7: joinCounts yeni girisin secilen kabinelerini sayar', () => {
  const x = scene();
  const g = x.act('group:create', { group: { name: 'G' } }).data.group;
  const b = x.create('B');
  x.mk({ visibility: { mode: 'custom', allowedProfiles: [b.profile.id], allowedGroups: [g.id] } });
  x.mk({ visibility: { mode: 'custom', allowedProfiles: [b.profile.id], allowedGroups: [] } });
  assert.equal(joinCounts(x.s, b.profile.id, '').plain, 2);
  const counted = joinCounts(x.s, b.profile.id, '', { groupIds: [g.id] });
  const n = x.create('', { account: { username: 'bb', password: PW, groupIds: [g.id] }, faction: { id: b.faction.id } });
  assert.deepEqual(counted, x.act('party:joinVisibility', { from: b.profile.id, to: n.profile.id }).data);
});

test('S-7: BENI OKU surum karisiminda lejant satirini yazar', (t) => {
  const file = new URL('../BENİ OKU.txt', import.meta.url);
  if (!fs.existsSync(file)) return t.skip('BENİ OKU.txt is not tracked in git');
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /lejant/i);
  assert.ok(text.split('\n').slice(0, -1).every((l) => l.endsWith('\r')), 'CRLF kalir');
});

// ---------------------------------------------------------------- K3, K6: sunucu ucu

test('K3: party:create peek yalniz sorar: bilinmeyen istek hicbir sey acmaz, bilinen istek ilk sonucu verir', () => {
  const x = scene();
  const req = { reqId: 'istek_000000003', name: 'Kuzey', color: '#2563eb', account: { username: 'kuzey', password: PW }, faction: {} };
  const snap = JSON.stringify(x.s);
  assert.deepEqual(x.act('party:create', { ...req, peek: true }).data, { known: false });
  assert.equal(JSON.stringify(x.s), snap);
  const one = x.act('party:create', req).data;
  const again = x.act('party:create', { ...req, peek: true }).data;
  assert.deepEqual([again.replay, again.sameRequest, again.profile.id], [true, true, one.profile.id]);
  assert.equal(x.s.factions.length, 1);
  assert.throws(() => applyOp(x.s, x.prof(one.profile.id), { kind: 'party:create', ...req, peek: true }, {}), /Kriz Masası/);
  assert.deepEqual(x.act('party:create', { ...req, peek: true }, x.desk2).data, { known: false }, 'baska masa sonucu goremez');
});

// 25 Kasim istegi: girisin adi ve rengi artik ordusuyla doner, geride kalan yalniz silinen giristir. Girisleri tasimayan eski
// adimin { name, color } yaniti test/v24-gerial-giris.test.js'te ("eski surumun yazdigi adim") aynen sinanir.
test('K6: girisin adi ve rengi geri donunce yanitta geride kalan yok; silinen giris yazar', () => {
  const x = scene();
  const a = x.create('Kuzey Cumhuriyeti');
  x.act('party:update', { factionId: a.faction.id, patch: { name: 'Kuzey Federasyonu' } });
  assert.equal(x.hist('undo').left, undefined);
  assert.equal(x.prof(a.profile.id).displayName, 'Kuzey Cumhuriyeti');
  assert.equal(x.hist('redo').left, undefined);
  x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
  assert.equal(x.hist('undo').left, undefined);
  assert.equal(x.prof(a.profile.id).color, '#2563eb');
  x.act('party:update', { factionId: a.faction.id, profileIds: [], patch: { name: 'Sessiz' } });
  assert.equal(x.hist('undo').left, undefined, 'girisin adi hic degismediyse bir sey kalmadi');
  x.act('faction:delete', { id: a.faction.id });
  x.act('profile:delete', { id: a.profile.id });
  assert.deepEqual(x.hist('undo').left, { signIns: 1 });
});

// ---------------------------------------------------------------- kuyruk: dogrulamada yasayan mutasyonlar

test('m11: joinVisibility yalniz kopyalanan ikonun isaretini kaldirir; hedefin baska ikondan kalan isareti durur', () => {
  const x = scene();
  const a = x.create('Kuzey');
  const b = x.create('', { account: { username: 'kuzey2', password: PW }, faction: { id: a.faction.id } });
  const it = x.mk();
  const other = x.mk();
  for (const i of [it, other]) {
    x.act('intel:reveal', { itemId: i.id, factionId: a.faction.id });
    x.act('intel:conceal', { itemId: i.id, factionId: a.faction.id, lastSeen: true });
  }
  x.act('faction:update', { id: a.faction.id, patch: { links: { remove: { profiles: [b.profile.id] } } } });
  x.act('intel:reveal', { itemId: it.id, factionId: a.faction.id });
  const marks = () => x.s.lastSeen.filter((m) => m.for.profiles.includes(b.profile.id)).map((m) => m.itemId);
  assert.deepEqual(marks().sort(), [it.id, other.id].sort());
  x.act('party:joinVisibility', { from: a.profile.id, to: b.profile.id });
  assert.deepEqual(marks(), [other.id]);
  assert.equal(x.see(b.profile.id).lastSeen.length, 1, 'delege o isareti gormeyi surdurur');
});

test('m13: toplu kapatma kabineye acilani da kapatir (yalniz kabineli taraf, girisle birlikte kabine); oteki kabineninki kalir', () => {
  for (const withSignIn of [false, true]) {
    const x = scene();
    const g = x.act('group:create', { group: { name: 'Kabine A' } }).data.group;
    const h = x.act('group:create', { group: { name: 'Kabine B' } }).data.group;
    const member = x.create('Üye', { account: { username: 'uye', password: PW, groupIds: [g.id] }, faction: null }).profile;
    const far = x.create('Uzak', { account: { username: 'uzak', password: PW, groupIds: [h.id] }, faction: null }).profile;
    const a = x.create('Kuzey', withSignIn ? {} : { account: null });
    const b = x.create('Güney', { account: null });
    x.act('faction:update', { id: a.faction.id, patch: { links: { add: { groups: [g.id] } } } });
    x.act('faction:update', { id: b.faction.id, patch: { links: { add: { groups: [h.id] } } } });
    const it = x.mk();
    for (const id of [a.faction.id, b.faction.id]) x.act('intel:reveal', { itemId: it.id, factionId: id });
    assert.equal(x.see(member.id).items.length, 1);
    assert.equal(x.act('intel:conceal', { factionId: a.faction.id, all: true }).data.count, 1);
    assert.deepEqual(x.item(it.id).intel, { profiles: [], groups: [h.id] });
    assert.equal(x.see(member.id).items.length, 0, 'kabine uyesi artik gormez');
    assert.equal(x.see(far.id).items.length, 1);
    x.hist('undo');
    assert.equal(x.see(member.id).items.length, 1);
  }
});

test('m18: geri alinan adla esitlenen lejant satirinda bugunku Ingilizce ad kalmaz', () => {
  const x = scene();
  const { faction: f, profile } = x.create('Eski Ad', { legend: true });
  x.act('party:update', { factionId: f.id, patch: { name: 'Yeni Ad' } });
  x.act('party:legend', { factionId: f.id, on: false }, x.desk2);
  x.act('party:legend', { factionId: f.id, on: true }, x.desk2);
  x.act('palette:update', { id: x.tag(f.id).id, patch: { nameEn: 'New Name' } }, x.desk2);
  assert.equal(x.tag(f.id).nameEn, 'New Name');
  x.hist('undo');
  agree(x, f.id, 'Eski Ad', '#2563eb');
  assert.equal(x.tag(f.id).nameEn, '');
  assert.doesNotMatch(JSON.stringify(x.see(profile.id).palette), /New Name/);
  // yalniz renk esitlenince Ingilizce ad yerinde kalir
  const y = scene();
  const { faction: k } = y.create('Kuzey');
  y.act('party:update', { factionId: k.id, patch: { color: '#14b8a6' } });
  y.act('party:legend', { factionId: k.id, on: true }, y.desk2);
  y.act('palette:update', { id: y.tag(k.id).id, patch: { nameEn: 'North' } }, y.desk2);
  y.hist('undo');
  agree(y, k.id, 'Kuzey', '#2563eb');
  assert.equal(y.tag(k.id).nameEn, 'North');
});

test('s04: reqId sonucu REQ_TTL_MS dolunca unutulur: sorunca bilinmez, ayni istek yeniden islenir', (t) => {
  const x = scene();
  let now = 1_800_000_000_000;
  t.mock.method(Date, 'now', () => now);
  const req = { reqId: 'istek_000000004', name: 'Kuzey', color: '#2563eb', account: null, faction: {} };
  const one = x.act('party:create', req).data;
  now += REQ_TTL_MS - 1;
  assert.equal(x.act('party:create', { ...req, peek: true }).data.faction.id, one.faction.id, 'sure dolmadan bilinir');
  now += 1;
  assert.deepEqual(x.act('party:create', { ...req, peek: true }).data, { known: false });
  const two = x.act('party:create', req).data;
  assert.equal(two.replay, undefined);
  assert.notEqual(two.faction.id, one.faction.id);
  assert.equal(x.s.factions.length, 2);
});

test('V-4: adsiz faction:create "Taraf N" adini verir (ops.js sema duzeltmesiyle ayni kalip); verilen ad oldugu gibi', () => {
  const x = scene();
  assert.deepEqual(['', '   ', undefined].map((name) => x.act('faction:create', { faction: { name } }).data.faction.name), ['Taraf 1', 'Taraf 2', 'Taraf 3']);
  const { res, data } = x.act('faction:create', { faction: { name: 'Kuzey' } });
  assert.equal(data.faction.name, 'Kuzey');
  assert.equal(res.log.title, 'Kuzey');
  assert.doesNotMatch(JSON.stringify([x.s.log, x.s.factions.map((f) => f.name)]).replace(/faction:create/g, ''), /Faction/);
});
