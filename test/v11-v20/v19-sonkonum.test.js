// v19 sonkonum kolu: son bilinen konum (22 Kasim 2026 karari). Istihbarat acilisi geri alinirken Kriz Masasi "Son bilinen
// konumu birak" secerse, ikonu artik goremeyen her taraf icin o tarafin geri alma anina kadar gordugu konum ve gorunum
// donmus bir isaret olarak yalniz o tarafa kalir. Kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi: birlik
// sayilari kullanicinin kendi yazdigi oyun degerleridir.
// Canli sunucu testleri os.tmpdir() altinda gecici veri klasoruyle 127.0.0.1'de port 0'da acilir; ag ve tunel yok.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { applyOp, newSessionData, makeProfile, upgradeSession, OP_KINDS, roundContent } from '../../server/ops.js';
import { buildFullState, captureState, SOCKET_TOKEN_PARAM } from '../../server/realtime.js';
import { createHistory, captureHistory, historyClass } from '../../server/undo.js';
import { filterStateFor } from '../../shared/visibility.js';
import {
  LAST_SEEN_MAX, normalizeLastSeen, viewOfLastSeen, lastSeenSees,
} from '../../shared/lastseen.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'sekmeAnahtari_v19sonk01';
const TAB2 = 'sekmeAnahtari_v19sonk02';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const NOTE = 'KM notu: gece taarruza gececek';
const opError = (fn, re) => assert.throws(fn, (e) => re.test(e.message) && typeof e.messageEn === 'string' && e.messageEn.length > 0);
const viewOf = (s, p) => filterStateFor(buildFullState(s), p);
const isAdminP = (p) => p.role === 'admin';

// Uc faction: Mavi (taraflari "Mavi Kabine" grubu ve da2; da gruba uye), Kizil (db), Sari (hedef ikonun sahibi; dc).
// Hedef ikon gizli katmanda; aciklamasi ve gizli birlik sayilari var. Op akisi realtime.js'tekiyle ayni: once goruntu,
// applyOp, sonra siraya yazim.
function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Son konum v19', admin });
  const mk = (username, displayName, role = 'delegate') => makeProfile({ username, displayName, role, passHash: FAKE_HASH });
  const da = mk('mavi', 'Mavi Delege');
  const da2 = mk('mavi2', 'Mavi Delege 2');
  const db = mk('kizil', 'Kızıl Delege');
  const dc = mk('sari', 'Sarı Delege');
  s.profiles.push(da, da2, db, dc);
  const history = createHistory();
  let clock = 2_000_000;
  const act = (kind, payload = {}, { by = admin, tab = TAB, ctx = {} } = {}) => {
    clock += 5000;
    const before = isAdminP(by) ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    if (before) history.record(s, { profile: by, tab, op: { kind, ...payload }, res, before, now: clock });
    return res;
  };
  const run = (kind, payload = {}, opts) => act(kind, payload, opts);
  const hist = (dir, tab = TAB) => act(dir === 'undo' ? 'history:undo' : 'history:redo', {}, { tab, ctx: { history: history.forTab(s, admin, tab) } });
  const hidden = run('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const group = run('group:create', { group: { name: 'Mavi Kabine' } }).data.group;
  run('profile:update', { id: da.id, patch: { groupIds: [group.id] } });
  const fa = run('faction:create', { faction: { name: 'Mavi Ordu' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl Ordu' } }).data.faction;
  const fc = run('faction:create', { faction: { name: 'Sarı Ordu' } }).data.faction;
  run('faction:update', { id: fa.id, patch: { parties: { profiles: [da2.id], groups: [group.id] } } });
  run('faction:update', { id: fb.id, patch: { parties: { profiles: [db.id], groups: [] } } });
  run('faction:update', { id: fc.id, patch: { parties: { profiles: [dc.id], groups: [] } } });
  const tank = run('unitType:create', { unitType: { name: 'Tank Modeli', category: 'tank' } }).data.unitType;
  run('session:update', { patch: { settings: { gameDate: '2031-05-04' } } });
  const base = run('item:create', {
    item: {
      type: 'marker', layerId: hidden.id, geometry: pt(35.5, 33.89), title: 'Sarı Üs', titleEn: 'Yellow Base',
      factionId: fc.id, forces: [{ typeId: tank.id, count: 213 }], description: NOTE, descriptionEn: 'Staff note',
      imageUrl: 'https://example.org/us.png', icon: { key: 'zm:infantry', color: '#f59e0b' },
    },
  }).data.item;
  const P = () => ({ da: s.profiles.find((p) => p.id === da.id), da2, db, dc });
  const marks = () => (Array.isArray(s.lastSeen) ? s.lastSeen : []);
  const itemOf = (id) => s.items.find((i) => i.id === id) || null;
  return { s, admin, run, act, hist, hidden, open, group, fa, fb, fc, tank, base, P, marks, itemOf };
}

// ================================================================ veri modeli ve istemsiz varsayilan

test('varsayilan: isaretsiz geri alma bugunku gibi, oturumda lastSeen alani hic olusmaz', () => {
  const { s, run, fa, base, marks } = setup();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id });
  assert.equal('lastSeen' in s, false);
  assert.equal(marks().length, 0);
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id, lastSeen: false });
  assert.equal('lastSeen' in s, false, 'lastSeen false da isaret birakmaz');
  assert.equal('lastSeen' in buildFullState(s), false, 'tam durumda da alan yok (eski istemci ve testler ayni bicimi gorur)');
  assert.ok(OP_KINDS.includes('lastSeen:delete'));
});

test('isaretli geri alma: faction basina tek isaret, yalniz ikonu kaybeden kimlikler, gordukleri alanlar donar', () => {
  const { s, run, fa, base, P, marks, group } = setup();
  const { da, da2 } = P();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  const seenBefore = viewOf(s, da).items.find((i) => i.id === base.id);
  assert.ok(seenBefore, 'acilisla da ikonu gorur');
  const res = run('intel:conceal', { itemId: base.id, factionId: fa.id, lastSeen: true });
  assert.equal(res.readOnly, false);
  assert.equal(marks().length, 1);
  const m = marks()[0];
  assert.match(m.id, /^ls_[a-z0-9]{6,24}$/);
  assert.equal(m.itemId, base.id);
  assert.equal(m.factionId, fa.id);
  assert.deepEqual([...m.for.profiles].sort(), [da2.id].sort());
  assert.deepEqual(m.for.groups, [group.id]);
  assert.equal(typeof m.at, 'number');
  assert.equal(m.gameDate, '2031-05-04');
  assert.deepEqual(m.view.geometry, seenBefore.geometry);
  assert.equal(m.view.title, 'Sarı Üs');
  assert.equal(m.view.titleEn, 'Yellow Base');
  assert.deepEqual(m.view.forcesView, seenBefore.forcesView, 'tahmini sayi taraf ne gorduyse o');
  assert.ok(m.view.forcesView.every((r) => r.approx === true));
  assert.notEqual(m.view.forcesView[0].count, 213, 'kesin sayi donmaz');
  // Gormedigi ve gizli alanlar asla isarete girmez
  const blob = JSON.stringify(m.view);
  for (const bad of [NOTE, 'Staff note', 'example.org', base.factionId, '"forces"', 'visibility', 'intel']) {
    assert.equal(blob.includes(bad), false, `isarette ${bad} olmamali`);
  }
  assert.equal(m.view.icon.paletteId || '', '', 'renk etiketi kimligi donmaz (cozulmus renk saklanir)');
});

test('delege durumu: yalniz kendi isareti; asil ogenin gizli alanlari ve oteki taraflarin isaretleri yok', () => {
  const { s, run, fa, fb, base, P, marks } = setup();
  const { da, da2, db, dc } = P();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  run('intel:conceal', { itemId: base.id, lastSeen: true });
  assert.equal(marks().length, 2, 'factionsiz geri alma: faction basina bir isaret');
  const ma = marks().find((m) => m.factionId === fa.id);
  const mb = marks().find((m) => m.factionId === fb.id);
  assert.ok(ma && mb);
  for (const p of [da, da2]) {
    const st = viewOf(s, p);
    assert.equal(st.items.some((i) => i.id === base.id), false, 'asil oge artik gitmez');
    assert.equal(st.lastSeen.length, 1);
    const v = st.lastSeen[0];
    assert.deepEqual(Object.keys(v).sort(), ['at', 'gameDate', 'id', 'view']);
    assert.equal(v.id, ma.id);
    const blob = JSON.stringify(st);
    for (const bad of [mb.id, db.id, NOTE, base.id, fa.id, fb.id, 'intelSalt']) assert.equal(blob.includes(bad), false, `${p.username}: ${bad}`);
  }
  const sb = viewOf(s, db);
  assert.deepEqual(sb.lastSeen.map((x) => x.id), [mb.id]);
  assert.equal(JSON.stringify(sb).includes(ma.id), false);
  assert.equal('lastSeen' in viewOf(s, dc), false, 'isareti olmayan delegeye alan gitmez');
  // Kriz Masasi butun isaretleri ham haliyle gorur
  assert.equal(viewOf(s, s.profiles[0]).lastSeen.length, 2);
  // tek isaret icin ayni kural
  assert.equal(viewOfLastSeen(dc, ma), null);
  assert.equal(lastSeenSees(da, ma), true);
  assert.equal(lastSeenSees(db, ma), false);
});

test('isaret donmustur: asil oge tasinir, degisir, silinir; isaret aynen kalir', () => {
  const { s, run, fa, base, P, marks } = setup();
  const { da } = P();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id, lastSeen: true });
  const frozen = JSON.stringify(marks()[0]);
  run('item:update', { id: base.id, patch: { geometry: pt(36.2, 34.4), title: 'Yeni Ad', icon: { key: 'zm:armor', color: '#16a34a' } } });
  assert.equal(JSON.stringify(marks()[0]), frozen);
  run('item:delete', { id: base.id });
  assert.equal(JSON.stringify(marks()[0]), frozen);
  const v = viewOf(s, da).lastSeen[0];
  assert.deepEqual(v.view.geometry, pt(35.5, 33.89));
  assert.equal(v.view.title, 'Sarı Üs');
});

test('herkese acik ikonda geri alma kimseyi kor etmez: isaret olusmaz; acilistan once goren taraf isaret almaz', () => {
  const { s, run, fa, open, marks } = setup();
  const pub = run('item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(), title: 'Açık Üs' } }).data.item;
  run('intel:reveal', { itemId: pub.id, factionId: fa.id });
  const res = run('intel:conceal', { itemId: pub.id, factionId: fa.id, lastSeen: true });
  assert.equal(res.readOnly, false);
  assert.equal(marks().length, 0);
  assert.equal('lastSeen' in s, false);
});

test('yeniden acilis o tarafin isaretini kendiliginden kaldirir, oteki tarafinki kalir', () => {
  const { run, fa, fb, base, marks } = setup();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  run('intel:conceal', { itemId: base.id, lastSeen: true });
  assert.equal(marks().length, 2);
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  assert.deepEqual(marks().map((m) => m.factionId), [fb.id]);
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  assert.equal(marks().length, 0);
});

test('lastSeen:delete: tek tek, ogeye gore ve toplu; yalniz Kriz Masasi; bos istekte rev artmaz', () => {
  const { s, run, act, fa, fb, base, P, marks } = setup();
  const { da } = P();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  run('intel:conceal', { itemId: base.id, lastSeen: true });
  const [m1, m2] = marks();
  opError(() => act('lastSeen:delete', { ids: [m1.id] }, { by: da }), /yalnız Kriz Masası/);
  opError(() => run('lastSeen:delete', {}), /hangi/i);
  opError(() => run('lastSeen:delete', { ids: 'x' }), /hangi/i);
  const rev = s.rev;
  const none = run('lastSeen:delete', { ids: ['ls_yokyokyok'] });
  assert.equal(none.readOnly, true);
  assert.equal(s.rev, rev);
  const one = run('lastSeen:delete', { ids: [m1.id] });
  assert.equal(one.readOnly, false);
  assert.equal(one.log.action, 'lastSeen:delete');
  assert.deepEqual(marks().map((m) => m.id), [m2.id]);
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id, lastSeen: true });
  assert.equal(marks().length, 2);
  run('lastSeen:delete', { itemId: base.id });
  assert.equal(marks().length, 0);
  assert.equal('lastSeen' in s, false, 'son isaret gidince alan kalkar');
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id, lastSeen: true });
  run('lastSeen:delete', { all: true });
  assert.equal(marks().length, 0);
});

test('tavan: LAST_SEEN_MAX dolu iken isaretli geri alma iki dilli hatayla reddedilir, oturum degismez', () => {
  const { s, run, fa, base, marks } = setup();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  const filler = { id: 'ls_dolgu00000', itemId: 'i_baskabaska', for: { profiles: [s.profiles[1].id], groups: [] }, at: 1, view: { geometry: pt(), title: 'x' } };
  s.lastSeen = Array.from({ length: LAST_SEEN_MAX }, (_, i) => ({ ...filler, id: `ls_dolgu${String(i).padStart(5, '0')}` }));
  const before = JSON.stringify(s.items);
  opError(() => run('intel:conceal', { itemId: base.id, factionId: fa.id, lastSeen: true }), /En fazla/);
  assert.equal(JSON.stringify(s.items), before, 'reddedilen istek ikonu da degistirmez');
  assert.equal(marks().length, LAST_SEEN_MAX);
});

// ================================================================ geri al / ileri al (Ctrl+Z)

test('Ctrl+Z: isaretli geri almayi geri al ikonu yeniden acar ve isareti kaldirir; ileri al isareti ayni nesneyle geri koyar', () => {
  const { s, run, hist, fa, base, P, marks } = setup();
  const { da } = P();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id, lastSeen: true });
  const m = marks()[0];
  hist('undo');
  assert.equal(marks().length, 0);
  assert.ok(viewOf(s, da).items.some((i) => i.id === base.id));
  hist('redo');
  assert.equal(marks().length, 1);
  assert.equal(marks()[0], m, 'ayni nesne (zaman damgasi degismez)');
  assert.equal(viewOf(s, da).items.some((i) => i.id === base.id), false);
});

test('Ctrl+Z: isaret silmeyi ve yeniden acilisin kaldirdigi isareti geri getirir', () => {
  const { run, hist, fa, base, marks } = setup();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id, lastSeen: true });
  const m = marks()[0];
  run('lastSeen:delete', { all: true });
  assert.equal(marks().length, 0);
  hist('undo');
  assert.equal(marks()[0], m);
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  assert.equal(marks().length, 0);
  hist('undo');
  assert.equal(marks()[0], m, 'acilisi geri almak isareti geri getirir');
  assert.equal(historyClass('lastSeen:delete'), 'undo');
});

test('Ctrl+Z tutarli: ikon baska sekmede degistiyse geri alma bolunmez (isaret de kalir)', () => {
  const { run, act, hist, fa, base, marks, itemOf } = setup();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id, lastSeen: true });
  act('item:update', { id: base.id, patch: { title: 'Başka sekme' } }, { tab: TAB2 });
  const res = hist('undo');
  assert.equal(res.data.history.applied, 0);
  assert.equal(marks().length, 1, 'ikon atlaninca isaret de yerinde');
  assert.equal(itemOf(base.id).intel, undefined, 'ikon acilmadi');
});

test('Ctrl+Z: isareti baska sekme sildiyse gizlemeyi geri almak ikonu yine tarafa acar (hedef "isaret yok" zaten saglanmis)', () => {
  // 1. gecis G-3: eskiden isaret "degisti" sayiliyor ve bolunmez adimin tamami atlaniyordu
  const { s, run, act, hist, fa, base, P, marks, itemOf } = setup();
  const { da } = P();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id, lastSeen: true });
  act('lastSeen:delete', { all: true }, { tab: TAB2 });
  assert.equal(marks().length, 0);
  const res = hist('undo');
  assert.deepEqual(res.data.history.skipped, [], 'atlanan yok');
  assert.ok(res.data.history.applied >= 1);
  assert.ok(itemOf(base.id).intel, 'ikon tarafa yeniden acildi');
  assert.ok(viewOf(s, da).items.some((i) => i.id === base.id));
  assert.equal(marks().length, 0, 'isaret geri gelmez');
  hist('redo');
  assert.equal(viewOf(s, da).items.some((i) => i.id === base.id), false, 'ileri al yine gizler');
});

test('Ctrl+Z ile geri gelen isaret o an ikonu istihbaratla goren tarafa yeniden gitmez', () => {
  const { s, run, hist, fa, base, P, marks } = setup();
  const { da } = P();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id, lastSeen: true });
  run('lastSeen:delete', { all: true });
  run('intel:reveal', { itemId: base.id, factionId: fa.id }, { tab: TAB2 });
  const rev = s.rev;
  const res = hist('undo'); // isaret silmeyi geri al: taraf ikonu zaten goruyor
  assert.equal(marks().length, 0);
  assert.equal(res.data.history.applied, 0, 'hicbir sey geri konmadi: adim "geri alindi" demez');
  assert.deepEqual(res.data.history.skipped.map((x) => [x.kind, x.why]), [['lastSeen', 'changed']]);
  assert.match(res.data.history.skipped[0].name, /^Son bilinen konum: Sarı Üs/);
  assert.equal(s.rev, rev, 'oturum degismedi');
  assert.equal('lastSeen' in viewOf(s, da), false);
});

test('Ctrl+Z tavani asmaz: isaret silmeyi geri almak tavan doluysa atlanir (limit), oturum degismez', () => {
  const { s, run, hist, fa, base, marks } = setup();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id, lastSeen: true });
  run('lastSeen:delete', { all: true });
  const filler = { id: 'ls_dolgu00000', itemId: 'i_baskabaska', for: { profiles: [s.profiles[1].id], groups: [] }, at: 1, view: { geometry: pt(), title: 'x' } };
  s.lastSeen = Array.from({ length: LAST_SEEN_MAX }, (_, i) => ({ ...filler, id: `ls_dolgu${String(i).padStart(5, '0')}` }));
  const res = hist('undo');
  assert.equal(res.data.history.applied, 0);
  assert.deepEqual(res.data.history.skipped.map((x) => [x.kind, x.why]), [['lastSeen', 'limit']]);
  assert.equal(marks().length, LAST_SEEN_MAX);
});

// ================================================================ yukleme, silme, kayit noktasi

test('upgradeSession: eski oturum alan almaz; bozuk satir duser, olmayan kimlik ayiklanir', () => {
  const { s, run, fa, base, marks, P } = setup();
  const old = JSON.parse(JSON.stringify(s));
  upgradeSession(old, () => {});
  assert.equal('lastSeen' in old, false);
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id, lastSeen: true });
  const copy = JSON.parse(JSON.stringify(s));
  copy.lastSeen.push(null, { id: 'bozuk' }, { ...copy.lastSeen[0], id: 'ls_hayalet0001', for: { profiles: ['p_yokyokyok'], groups: [] } });
  copy.lastSeen.push({ ...copy.lastSeen[0], id: 'ls_koordinat01', view: { ...copy.lastSeen[0].view, geometry: { type: 'Point', coordinates: [999, 0] } } });
  upgradeSession(copy, () => {});
  assert.equal(copy.lastSeen.length, 1);
  assert.deepEqual(copy.lastSeen[0], JSON.parse(JSON.stringify(marks()[0])));
  const list = normalizeLastSeen('degil-dizi');
  assert.deepEqual(list, []);
  // profil silinince isaretten de cikar; kimse kalmazsa isaret silinir
  const { da2 } = P();
  run('profile:delete', { id: da2.id });
  assert.deepEqual(marks()[0].for.profiles, []);
  assert.equal(marks().length, 1, 'grup hala isaretin sahibi');
});

test('kayit noktasi isaretleri tasir; geri yukleme o anki isaretleri geri getirir', () => {
  const { s, run, fa, base, marks } = setup();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id, lastSeen: true });
  const content = roundContent(s);
  assert.equal(content.lastSeen.length, 1);
  const snap = run('snapshot:create', { name: 'Önce' }).data;
  assert.ok(snap);
  run('lastSeen:delete', { all: true });
  assert.equal(marks().length, 0);
  const id = s.snapshots[s.snapshots.length - 1].id;
  run('snapshot:restore', { id });
  assert.equal(marks().length, 1);
  assert.equal(marks()[0].itemId, base.id);
});

// ================================================================ canli sunucu: yamalar

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v19-sonkonum-'));
const ADMIN_PW = 'gizli-sifre-26';

async function withServer(fn, { dataDir = tmp(), keepDir = false } = {}) {
  const { startServer } = await import('../../server/index.js');
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const http = async (method, url, body, token = '') => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return res.json();
  };
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.opOk = async (kind, payload = {}) => {
      const r = await new Promise((res) => sock.emit('op', { kind, ...payload }, res));
      assert.equal(r.ok, true, `${kind}: ${r.error}`);
      return r.data;
    };
    c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
  });
  try {
    await fn({ http, connect, srv });
  } finally {
    for (const s of socks) { s.removeAllListeners(); s.disconnect(); }
    await srv.close();
    if (!keepDir) fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

const until = async (cond, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (cond()) return true; await new Promise((r) => { setTimeout(r, 15); }); }
  return cond();
};

test('canli: isaret yamasi yalniz sahibine gider, gizli alan tasimaz; silme yamasi ve yeni baglanti tam durumu', async () => {
  await withServer(async ({ http, connect }) => {
    const created = await http('POST', '/api/sessions', { name: 'Canlı', adminUsername: 'masa', adminPassword: ADMIN_PW });
    const A = await connect(created.token);
    const d1 = (await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate' })).profile;
    const d2 = (await A.opOk('profile:create', { username: 'delb', password: 'pw-delb', role: 'delegate' })).profile;
    const hidden = (await A.opOk('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    const f1 = (await A.opOk('faction:create', { faction: { name: 'Bir' } })).faction;
    const f2 = (await A.opOk('faction:create', { faction: { name: 'İki' } })).faction;
    await A.opOk('faction:update', { id: f1.id, patch: { parties: { profiles: [d1.id], groups: [] } } });
    await A.opOk('faction:update', { id: f2.id, patch: { parties: { profiles: [d2.id], groups: [] } } });
    const it = (await A.opOk('item:create', { item: { type: 'marker', layerId: hidden.id, geometry: pt(), title: 'Üs', description: NOTE } })).item;
    await A.opOk('intel:reveal', { itemId: it.id, factionId: f1.id });
    const login = async (u) => (await http('POST', '/api/login', { code: created.code, username: u, password: `pw-${u}` })).token;
    const D1 = await connect(await login('dela'));
    const D2 = await connect(await login('delb'));
    const n1 = D1.msgs.length;
    const n2 = D2.msgs.length;
    await A.opOk('intel:conceal', { itemId: it.id, factionId: f1.id, lastSeen: true });
    assert.ok(await until(() => D1.msgs.slice(n1).some((m) => m.event === 'patch' && m.data.lastSeen)));
    const p1 = D1.msgs.slice(n1).find((m) => m.event === 'patch' && m.data.lastSeen).data;
    assert.equal(p1.lastSeen.upsert.length, 1);
    assert.deepEqual(Object.keys(p1.lastSeen.upsert[0]).sort(), ['at', 'id', 'view']);
    assert.deepEqual(p1.items.remove, [it.id]);
    assert.equal(JSON.stringify(p1).includes(NOTE), false);
    const markId = p1.lastSeen.upsert[0].id;
    await new Promise((r) => { setTimeout(r, 150); });
    assert.equal(D2.msgs.slice(n2).some((m) => m.event === 'patch'), false, 'oteki delegeye yama gitmez');
    // yeni baglanti: tam durumda isaret
    const D1b = await connect(await login('dela'));
    assert.deepEqual(D1b.state().lastSeen.map((x) => x.id), [markId]);
    const D2b = await connect(await login('delb'));
    assert.equal('lastSeen' in D2b.state(), false);
    const m1 = D1.msgs.length;
    await A.opOk('lastSeen:delete', { ids: [markId] });
    assert.ok(await until(() => D1.msgs.slice(m1).some((m) => m.event === 'patch' && m.data.lastSeen)));
    const p2 = D1.msgs.slice(m1).find((m) => m.event === 'patch' && m.data.lastSeen).data;
    assert.deepEqual(p2.lastSeen.remove, [markId]);
    // Kriz Masasi yamasi ham isareti tasir
    assert.ok(A.msgs.some((m) => m.event === 'patch' && m.data.lastSeen && m.data.lastSeen.upsert?.[0]?.itemId === it.id));
  });
});

test('canli kalicilik: diske yazilir ve yeniden acilista gelir; proje dosyasi gidis-donusu; bozuk dosya yedekten isaretleriyle kurulur', async () => {
  const dataDir = tmp();
  try {
    let sid;
    let markId;
    let itemId;
    await withServer(async ({ http, connect, srv }) => {
      const created = await http('POST', '/api/sessions', { name: 'Kalıcı', adminUsername: 'masa', adminPassword: ADMIN_PW });
      sid = created.sessionId;
      const A = await connect(created.token);
      const d1 = (await A.opOk('profile:create', { username: 'dela', password: 'pw-dela', role: 'delegate' })).profile;
      const hidden = (await A.opOk('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
      const f1 = (await A.opOk('faction:create', { faction: { name: 'Bir' } })).faction;
      await A.opOk('faction:update', { id: f1.id, patch: { parties: { profiles: [d1.id], groups: [] } } });
      const it = (await A.opOk('item:create', { item: { type: 'marker', layerId: hidden.id, geometry: pt(), title: 'Üs', description: NOTE } })).item;
      itemId = it.id;
      // isaretsiz kayit: dosyada ve yedekte alan yok ya da bos (eski bicim)
      const file = path.join(dataDir, 'sessions', `${sid}.json`);
      await until(() => fs.existsSync(file));
      await A.opOk('intel:reveal', { itemId: it.id, factionId: f1.id });
      await A.opOk('intel:conceal', { itemId: it.id, factionId: f1.id, lastSeen: true });
      markId = srv.db.get(sid).lastSeen[0].id;
      assert.ok(await until(() => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).lastSeen?.[0]?.id === markId; } catch { return false; } }, 5000), 'isaret diske yazildi');
      // proje dosyasi gidis-donus: isaret ice aktarilan komitede de ayni kimlik ve sahiplikle durur
      const exp = await http('GET', `/api/sessions/${sid}/export`, undefined, created.token);
      assert.equal(exp.lastSeen[0].id, markId);
      const imp = await http('POST', '/api/sessions/import', { project: exp });
      assert.ok(imp.sessionId, JSON.stringify(imp));
      const s2 = srv.db.get(imp.sessionId);
      assert.deepEqual(s2.lastSeen, srv.db.get(sid).lastSeen, 'ice aktarilan komitede isaretler ayni');
      // bozuk satir ve olmayan profil ice aktarmada ayiklanir; isaretsiz eski proje dosyasi alan almaz
      const bad = structuredClone(exp);
      bad.lastSeen.push({ id: 'bozuk' }, { ...bad.lastSeen[0], id: 'ls_hayalet0001', for: { profiles: ['p_yokyokyok'], groups: [] } });
      const imp2 = await http('POST', '/api/sessions/import', { project: bad });
      assert.deepEqual(srv.db.get(imp2.sessionId).lastSeen.map((m) => m.id), [markId]);
      const { lastSeen, ...old } = structuredClone(exp);
      const imp3 = await http('POST', '/api/sessions/import', { project: old });
      assert.equal('lastSeen' in srv.db.get(imp3.sessionId), false);
      await srv.backups.backupSession(srv.db.get(sid), { force: true });
    }, { dataDir, keepDir: true });
    // yeniden acilis: diskten gelir
    await withServer(async ({ srv }) => {
      assert.deepEqual(srv.db.get(sid).lastSeen.map((m) => [m.id, m.itemId]), [[markId, itemId]]);
    }, { dataDir, keepDir: true });
    // bozuk dosya: yedekten kurulur, isaret kaybolmaz
    const file = path.join(dataDir, 'sessions', `${sid}.json`);
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, text.slice(0, Math.floor(text.length / 2)));
    await withServer(async ({ srv }) => {
      const s = srv.db.get(sid);
      assert.ok(s, 'yedekten kuruldu');
      assert.deepEqual(s.lastSeen.map((m) => m.id), [markId]);
    }, { dataDir });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ================================================================ istemci kaynak sozlesmesi

const src = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('istemci: geri alma onayinda "Son bilinen konumu birak" secenegi varsayilan isaretsiz, iki dilli; op lastSeen tasir', () => {
  const war = src('public/js/panels/war.js');
  const forces = src('public/js/panels/forces.js');
  assert.match(war, /export async function confirmConceal/);
  assert.match(war, /t\('Son bilinen konumu bırak', 'Leave the last known position'\)/);
  const dlg = war.slice(war.indexOf('export async function confirmConceal'), war.indexOf('export function notesSummaryText'));
  assert.match(dlg, /box\.checked = false;/, 'kutu varsayilan isaretsiz');
  assert.doesNotMatch(dlg, /box\.checked = true|checked: true/);
  assert.match(dlg, /lastSeen: offer && box\.checked/, 'kutu yalniz sunulduysa ve isaretliyse gecer');
  for (const s of [war, forces]) {
    assert.match(s, /confirmConceal\(/);
    assert.match(s, /op\('intel:conceal', \{[^}]*lastSeen: true \}\)/);
    // kutu bossa istek bugunkuyle birebir ayni (eski sunucu ve eski testler)
    assert.match(s, /ok\.lastSeen === true \? op\('intel:conceal'/);
  }
  // kutu yalniz ikonu kaybeden varsa ve oge noktaysa (davranisi istemci testinde: offersLastSeen)
  assert.match(forces, /\{ offer: offersLastSeen\(item, effect, lose\.length\) \}/);
  assert.match(war, /\{ offer: offersLastSeen\(item, effect, lose\.length\) \}/);
  const ls = src('public/js/lastseen.js');
  assert.match(ls, /t\('Son görüldü/);
  assert.match(ls, /lastSeen:delete/);
  assert.match(src('public/js/main-panels.js'), /'\.\/lastseen\.js'/);
  assert.match(src('public/js/panels/log.js'), /'lastSeen:delete':/);
  assert.match(src('public/js/store.js'), /patch\.lastSeen/);
});
