// SPEC-v12 bolum 2: Kriz Masasi icin geri al / ileri al (server/undo.js, public/js/undo.js).
// Kurgusal Model BM kriz haritasi oyunu: birlik puanlarini kullanici yazar, gercek dunya silah verisi yoktur.
// Zararsiz bir oyun aracinin "yaptigimi geri al" ozelliginin testleri. Canli sunucular os.tmpdir() altinda,
// 127.0.0.1 port 0'da acilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyOp, newSessionData, makeProfile, OP_KINDS } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import {
  createHistory, captureHistory, historyClass, HISTORY_KINDS, HISTORY_MAX_STEPS, validTabKey,
} from '../../server/undo.js';

const src = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const TAB = 'sekmeAnahtari_0000001';
const TAB2 = 'sekmeAnahtari_0000002';

// realtime.js'in op akisinin aynisi: op oncesi goruntu, applyOp, siraya yazim
function scene(limits) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const admin2 = makeProfile({ username: 'masa2', displayName: 'İkinci Masa', role: 'admin', passHash: FAKE_HASH });
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const s = newSessionData({ name: 'Geri al', admin });
  s.profiles.push(admin2, d);
  const history = createHistory(limits);
  let clock = 1_000_000;
  const tick = (ms = 5000) => { clock += ms; return clock; };
  const act = (kind, payload = {}, { by = admin, tab = TAB, ctx = {}, at = tick() } = {}) => {
    const before = isAdminP(by) ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    const recorded = before ? history.record(s, { profile: by, tab, op: { kind, ...payload }, res, before, now: at }) : null;
    return { res, recorded, data: res.data };
  };
  const hist = (dir, { by = admin, tab = TAB } = {}) => {
    const kind = dir === 'undo' ? 'history:undo' : 'history:redo';
    return act(kind, {}, { by, tab, ctx: { history: history.forTab(s, by, tab) } });
  };
  const open = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const mk = (extra = {}, opts) => act('item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(), ...extra } }, opts).data.item;
  const itemOf = (id) => s.items.find((x) => x.id === id) || null;
  return { s, admin, admin2, d, history, act, hist, open, mk, itemOf, tick, info: (tab = TAB, by = admin) => history.info(s, by, tab) };
}
const isAdminP = (p) => p.role === 'admin';

// ---------------------------------------------------------------- 1. siniflandirma

test('siniflandirma: H tablosundaki her islem HISTORY_KINDS listesinde; bilinmeyen islem geri alinmaz', () => {
  const missing = OP_KINDS.filter((k) => !Object.prototype.hasOwnProperty.call(HISTORY_KINDS, k));
  assert.deepEqual(missing, [], `siniflandirilmamis islemler: ${missing.join(', ')}`);
  const stale = Object.keys(HISTORY_KINDS).filter((k) => !OP_KINDS.includes(k));
  assert.deepEqual(stale, [], `listede olup H'de olmayan: ${stale.join(', ')}`);
  for (const v of Object.values(HISTORY_KINDS)) assert.ok(['undo', 'no', 'clear'].includes(v));
  assert.equal(historyClass('yeni:islem'), 'no');
  assert.equal(historyClass(undefined), 'no');
  assert.equal(historyClass('__proto__'), 'no');
  // karar 5: hesaplar, bultenler, turlar, simulasyon geri alinmaz; tura ve yedege donus temizler
  for (const k of ['profile:create', 'profile:update', 'group:delete', 'bulletin:add', 'snapshot:create', 'battle:simulate', 'session:archive']) {
    assert.equal(historyClass(k), 'no', k);
  }
  assert.equal(historyClass('snapshot:restore'), 'clear');
  assert.equal(historyClass('backup:restore'), 'clear');
  // karar 4
  for (const k of ['item:update', 'battle:apply', 'faction:relation', 'session:balance', 'intel:reveal', 'battle:delete', 'country:update']) {
    assert.equal(historyClass(k), 'undo', k);
  }
});

test('sekme anahtari bicimi: 16-64 guvenli karakter', () => {
  assert.equal(validTabKey(TAB), true);
  assert.equal(validTabKey('kisa'), false);
  assert.equal(validTabKey('a'.repeat(65)), false);
  assert.equal(validTabKey('bosluk var 1234567890'), false);
  assert.equal(validTabKey(12345678901234567), false);
});

// ---------------------------------------------------------------- 2. temel geri al / ileri al

test('ikon tasi, geri al eski yerine, ileri al yeni yerine; ayni nesne ve updatedAt doner', () => {
  const { s, act, hist, mk, itemOf, info } = scene();
  const a = mk({ title: 'A Ordusu' });
  const before = itemOf(a.id);
  act('item:update', { id: a.id, patch: { geometry: pt(36, 34) } });
  const moved = itemOf(a.id);
  assert.deepEqual(moved.geometry.coordinates, [36, 34]);
  const i1 = info();
  assert.equal(i1.undo, 3); // katman, oge, tasima
  assert.deepEqual(i1.undoStep, { action: 'item:update', target: a.id, title: 'A Ordusu', titleEn: 'A Ordusu', fields: ['geometry'], hint: 'move' });
  const u = hist('undo');
  assert.equal(itemOf(a.id), before, 'eski nesne aynen geri konur');
  assert.equal(u.data.history.applied, 1);
  assert.equal(u.res.log.action, 'history:undo');
  assert.deepEqual(u.res.log.of, { action: 'item:update', fields: ['geometry'], hint: 'move' });
  assert.equal(u.res.log.title, 'A Ordusu');
  assert.ok(u.res.changed.items.has(a.id));
  assert.equal(info().redo, 1);
  hist('redo');
  assert.equal(itemOf(a.id), moved);
  const rev = s.rev;
  // bos sira: oturum degismez
  hist('redo');
  assert.equal(s.rev, rev);
});

test('oge sil, geri al: ayni kimlikle ve eski sirasina yakin yere doner', () => {
  const { s, act, hist, mk, itemOf } = scene();
  const a = mk({ title: 'Bir' });
  const b = mk({ title: 'İki' });
  const c = mk({ title: 'Üç' });
  const obj = itemOf(b.id);
  act('item:delete', { id: b.id });
  assert.equal(itemOf(b.id), null);
  hist('undo');
  assert.equal(itemOf(b.id), obj);
  assert.deepEqual(s.items.map((x) => x.id), [a.id, b.id, c.id]);
  hist('redo');
  assert.equal(itemOf(b.id), null);
});

test('yeni hamle ileri alma sirasini siler; 100 adim tavani', () => {
  const { act, hist, mk, info } = scene();
  const a = mk({ title: 'A' });
  act('item:update', { id: a.id, patch: { title: 'B' } });
  hist('undo');
  assert.equal(info().redo, 1);
  act('item:update', { id: a.id, patch: { title: 'C' } });
  assert.equal(info().redo, 0);
  for (let i = 0; i < HISTORY_MAX_STEPS + 20; i++) act('item:update', { id: a.id, patch: { title: `T${i}` } });
  assert.equal(info().undo, HISTORY_MAX_STEPS);
});

test('delegenin hamlesi siraya girmez; sekme anahtari olmayan soketin hamlesi de girmez', () => {
  const { act, mk, info, d, open } = scene();
  const n = info().undo;
  act('item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(), title: 'Delege' } }, { by: d });
  assert.equal(info().undo, n);
  mk({ title: 'Anahtarsız' }, { tab: '' });
  assert.equal(info().undo, n);
});

test('iki sekme ve iki Kriz Masasi: her biri yalniz kendi hamlesini geri alir', () => {
  const { act, hist, mk, itemOf, admin2, info } = scene();
  const a = mk({ title: 'A' });
  const b = mk({ title: 'B' }, { tab: TAB2 });
  act('item:update', { id: a.id, patch: { title: 'A2' } });
  act('item:update', { id: b.id, patch: { title: 'B2' } }, { tab: TAB2 });
  act('item:update', { id: b.id, patch: { title: 'B3' } }, { by: admin2 });
  hist('undo', { tab: TAB2 });
  assert.equal(itemOf(a.id).title, 'A2', 'oteki sekmenin hamlesine dokunulmadi');
  // B'yi sonradan ikinci Kriz Masasi da degistirdi: catisma, atlanir
  assert.equal(itemOf(b.id).title, 'B3');
  hist('undo');
  assert.equal(itemOf(a.id).title, 'A');
  // baska profil ayni sekme anahtariyla baskasinin sirasina ulasamaz
  assert.equal(info(TAB, admin2).undo, 1);
});

// ---------------------------------------------------------------- 3. catisma kurali (karar 6)

test('catisma: delege araya girerse o oge atlanir, adlariyla doner; digerleri geri alinir', () => {
  const { act, hist, mk, itemOf, d, open, info } = scene();
  const a = mk({ title: 'Mavi Tugay', editors: [d.id] });
  const b = mk({ title: 'Kızıl Tugay' });
  act('items:bulkUpdate', { ids: [a.id, b.id], patch: { status: 'damaged' } });
  // delege (canEdit) a'nin ayni alanini degistirir (baska alani degissin: test/v49-k2-gerial.test.js)
  act('item:update', { id: a.id, patch: { description: 'delege notu', status: 'destroyed' } }, { by: d });
  const u = hist('undo');
  const h = u.data.history;
  assert.equal(h.applied, 1);
  assert.equal(h.skippedCount, 1);
  assert.deepEqual(h.skipped, [{ kind: 'items', name: 'Mavi Tugay', nameEn: 'Mavi Tugay', why: 'changed' }]);
  assert.equal(itemOf(a.id).description, 'delege notu');
  assert.equal(itemOf(a.id).status, 'destroyed');
  assert.notEqual(itemOf(b.id).status, 'damaged');
  // ileri al: yalniz geri alinan varlik doner
  hist('redo');
  assert.equal(itemOf(b.id).status, 'damaged');
  assert.equal(itemOf(a.id).description, 'delege notu');
  assert.equal(info().redo, 0);
});

test('catisma: hicbir varlik geri alinamazsa adim duser, oturum ve gunluk degismez', () => {
  const { s, act, hist, mk, d, info } = scene();
  const a = mk({ title: 'A', editors: [d.id] });
  act('item:update', { id: a.id, patch: { title: 'Masa' } });
  act('item:update', { id: a.id, patch: { title: 'Delege' } }, { by: d });
  const n = info().undo;
  const rev = s.rev;
  const logN = s.log.length;
  const u = hist('undo');
  assert.equal(u.data.history.dropped, true);
  assert.equal(u.data.history.applied, 0);
  assert.equal(s.rev, rev);
  assert.equal(s.log.length, logN);
  assert.equal(info().undo, n - 1);
  assert.equal(info().redo, 0);
});

test('esitlik: updatedAt gibi sunucu alanlari sayilmaz; icerik ayni olan yeni nesne catisma degildir', () => {
  const { s, act, hist, mk, itemOf } = scene();
  const a = mk({ title: 'A' });
  act('item:update', { id: a.id, patch: { title: 'B' } });
  // ayni icerik, yeni nesne ve yeni zaman damgasi (ornegin kayittan yeniden yukleme)
  const idx = s.items.findIndex((x) => x.id === a.id);
  s.items[idx] = { ...s.items[idx], updatedAt: s.items[idx].updatedAt + 999 };
  const u = hist('undo');
  assert.equal(u.data.history.applied, 1);
  assert.equal(itemOf(a.id).title, 'A');
});

test('bagimlilik: geri gelen oge silinmis katmana isaret ederse atlanir; kullanilan katmanin eklenmesi geri alinmaz', () => {
  const { act, hist, mk, itemOf, admin2 } = scene();
  const L = act('layer:create', { layer: { name: 'Yeni', visibility: { mode: 'public' } } }).data.layer;
  const a = mk({ title: 'Katmandaki', layerId: L.id });
  // baskasi katmana oge koyar; katman eklemeyi geri almak o ogeyi yetim birakirdi
  const other = mk({ title: 'Ötekinin', layerId: L.id }, { by: admin2 });
  act('item:delete', { id: a.id });
  hist('undo'); // a doner
  assert.ok(itemOf(a.id));
  hist('undo'); // a'nin eklenmesi geri alinir
  assert.equal(itemOf(a.id), null);
  const u = hist('undo'); // katman eklenmesi: hala kullaniliyor
  assert.equal(u.data.history.applied, 0);
  assert.equal(u.data.history.skipped[0].why, 'inUse');
  assert.ok(itemOf(other.id));
});

// ---------------------------------------------------------------- 4. birlestirme (karar 7)

test('birlestirme: ayni alana 1,5 sn icinde giden yazimlar tek adim; aralik ya da baska alan ayri adim', () => {
  const { act, hist, mk, itemOf, info, tick } = scene();
  const a = mk({ title: 'A' });
  const n = info().undo;
  let t = tick();
  for (const title of ['A ', 'A O', 'A Or', 'A Ordu']) act('item:update', { id: a.id, patch: { title } }, { at: (t += 400) });
  assert.equal(info().undo, n + 1);
  act('item:update', { id: a.id, patch: { title: 'A Ordusu' } }, { at: t + 5000 });
  assert.equal(info().undo, n + 2);
  act('item:update', { id: a.id, patch: { description: 'not' } }, { at: t + 5100 });
  assert.equal(info().undo, n + 3);
  hist('undo');
  hist('undo');
  assert.equal(itemOf(a.id).title, 'A Ordu');
  hist('undo');
  assert.equal(itemOf(a.id).title, 'A');
});

test('birlestirme: konum (surukleme) birlesmez, her birakis kendi adimi', () => {
  const { act, mk, info, tick } = scene();
  const a = mk({ title: 'A' });
  const n = info().undo;
  const t = tick();
  act('item:update', { id: a.id, patch: { geometry: pt(36, 34) } }, { at: t });
  act('item:update', { id: a.id, patch: { geometry: pt(36.1, 34) } }, { at: t + 300 });
  assert.equal(info().undo, n + 2);
});

// ---------------------------------------------------------------- 5. oturum alanlari ve savas

test('oyun tarihi, denge ve iliski geri alinir; etiket alanlari tasir', () => {
  const { s, act, hist, info } = scene();
  const fa = act('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = act('faction:create', { faction: { name: 'Kızıl' } }).data.faction;
  act('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  act('session:update', { patch: { settings: { gameDate: '2026-11-15' } } });
  assert.deepEqual(info().undoStep.fields, ['gameDate']);
  act('session:balance', { patch: { repairDays: 3 } });
  const bal = s.balance;
  hist('undo');
  assert.notEqual(s.balance.repairDays, 3);
  hist('undo');
  assert.equal(s.settings.gameDate, undefined);
  hist('undo');
  assert.equal(Object.keys(s.relations).length, 0);
  hist('redo');
  hist('redo');
  hist('redo');
  assert.equal(s.balance.repairDays, bal.repairDays);
  assert.equal(s.settings.gameDate, '2026-11-15');
  assert.equal(Object.values(s.relations)[0], 'hostile');
});

function fakeSimulate() {
  return (input) => ({
    id: 'b_motordenid', seed: input.seed, rounds: input.rounds,
    sides: input.sides.map((side) => ({
      key: side.key, posture: side.posture, factions: [],
      units: side.units.map((u) => ({
        itemId: u.itemId, title: u.title,
        lines: u.lines.map((l) => {
          const lost = Math.floor(l.count / 2);
          return { typeId: l.typeId, name: 'x', category: 'infantry', before: l.count, after: l.count - lost, lost, killed: lost, wounded: 0 };
        }),
      })),
    })),
    summary: { winner: 'A', text: 'Sonuç', textEn: 'Result' },
    notes: [], roundsLog: [], replay: { rounds: [{ shots: [] }], ends: [] }, applied: false,
  });
}

test('battle:apply tek adimda tam geri alinir: kayiplar, rapor uygulanmamis olur ve yeniden uygulanabilir', () => {
  const { s, act, hist, mk, itemOf, info } = scene();
  const fa = act('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = act('faction:create', { faction: { name: 'Kızıl' } }).data.faction;
  act('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const inf = act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const blue = mk({ title: 'Mavi Tabur', factionId: fa.id, forces: [{ typeId: inf.id, count: 400 }], geometry: pt(35.5, 33.9) });
  const red = mk({ title: 'Kızıl Tabur', factionId: fb.id, forces: [{ typeId: inf.id, count: 400 }], geometry: pt(35.51, 33.9) });
  const n = info().undo;
  const b = act('battle:simulate', { sideA: [blue.id], sideB: [red.id] }, { ctx: { simulate: fakeSimulate() } }).data.battle;
  assert.equal(info().undo, n, 'simulasyon siraya girmez');
  const blueObj = itemOf(blue.id);
  const redObj = itemOf(red.id);
  act('battle:apply', { id: b.id });
  assert.equal(itemOf(blue.id).forces[0].count, 200);
  assert.equal(s.battles.find((x) => x.id === b.id).applied, true);
  assert.equal(info().undoStep.action, 'battle:apply');
  const u = hist('undo');
  assert.equal(u.data.history.skippedCount, 0);
  assert.equal(itemOf(blue.id), blueObj);
  assert.equal(itemOf(red.id), redObj);
  assert.equal(s.battles.find((x) => x.id === b.id).applied, false);
  // yeniden uygulanabilir
  act('battle:apply', { id: b.id });
  assert.equal(itemOf(red.id).forces[0].count, 200);
});

test('battle:apply ilerleyen ikonu (moves) eski yerine dondurur', () => {
  const { s, act, hist, mk, itemOf } = scene();
  const fa = act('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = act('faction:create', { faction: { name: 'Kızıl' } }).data.faction;
  act('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const inf = act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const blue = mk({ title: 'Mavi Tabur', factionId: fa.id, forces: [{ typeId: inf.id, count: 400 }], geometry: pt(35.5, 33.9) });
  const red = mk({ title: 'Kızıl Tabur', factionId: fb.id, forces: [{ typeId: inf.id, count: 400 }], geometry: pt(35.51, 33.9) });
  const b = act('battle:simulate', { sideA: [blue.id], sideB: [red.id] }, { ctx: { simulate: fakeSimulate() } }).data.battle;
  // raporu yuruyuslu yap (temasa ilerleme ciktisi): realtime/motor yerine dogrudan
  const idx = s.battles.findIndex((x) => x.id === b.id);
  s.battles[idx] = { ...s.battles[idx], moves: [{ itemId: blue.id, from: [35.5, 33.9], to: [35.505, 33.9] }] };
  act('battle:apply', { id: b.id });
  assert.deepEqual(itemOf(blue.id).geometry.coordinates, [35.505, 33.9]);
  hist('undo');
  assert.deepEqual(itemOf(blue.id).geometry.coordinates, [35.5, 33.9]);
  assert.equal(itemOf(blue.id).forces[0].count, 400);
});

// ---------------------------------------------------------------- 6. temizleme ve tavanlar

test('kriz turuna donus butun siralari temizler', () => {
  const { act, mk, info } = scene();
  mk({ title: 'A' });
  act('snapshot:create', { name: 'Tur 1' });
  mk({ title: 'B' }, { tab: TAB2 });
  assert.ok(info().undo > 0 && info(TAB2).undo > 0);
  const snap = act('snapshot:list').data.snapshots[0];
  const r = act('snapshot:restore', { id: snap.id });
  assert.equal(r.recorded.cleared, true);
  assert.equal(info().undo, 0);
  assert.equal(info(TAB2).undo, 0);
});

test('tek adim tavanini asan hamle siraya girmez ve tooBig doner; komite tavani en eski adimlari dusurur', () => {
  const small = scene({ stepMaxBytes: 4000 });
  const n = small.info().undo;
  const r = small.act('item:create', { item: { type: 'marker', layerId: small.open.id, geometry: pt(), description: 'x'.repeat(5000) } });
  assert.equal(r.recorded.tooBig, true);
  assert.equal(small.info().undo, n);
  const tight = scene({ sessionBytes: 20000 });
  for (let i = 0; i < 30; i++) tight.mk({ title: `Öğe ${i}`, description: 'y'.repeat(300) });
  const st = tight.history.stats(tight.s);
  assert.ok(st.bytes <= 20000, `${st.bytes}`);
  assert.ok(tight.info().undo < 31);
  assert.ok(tight.info().undo > 3);
});

test('olcum: 2.000 ogeli buyuk oturumda siradan oge guncellemesinin ek maliyeti birkac ms', () => {
  const { s, act, mk, history, admin } = scene();
  const ring = [];
  for (let i = 0; i <= 4000; i++) {
    const a = (i / 4000) * Math.PI * 2;
    ring.push([35 + Math.cos(a), 34 + Math.sin(a)]);
  }
  ring[ring.length - 1] = ring[0];
  // 2.000 oge (ikiyuzu 4.000 koseli poligon); kurulum siraya yazmadan dogrudan
  const base = mk({ title: 'Kalip' });
  const items = [];
  for (let i = 0; i < 2000; i++) {
    const big = i % 10 === 0;
    items.push({ ...base, id: `i_olcum${i}`, title: `Öğe ${i}`, ...(big ? { type: 'polygon', geometry: { type: 'Polygon', coordinates: [ring] } } : {}) });
  }
  s.items = items;
  const target = items[1];
  const times = [];
  for (let k = 0; k < 40; k++) {
    const t0 = performance.now();
    const before = captureHistory(s, captureState(s));
    const op = { kind: 'item:update', id: target.id, patch: { title: `Yeni ${k}` } };
    const t1 = performance.now();
    const res = applyOp(s, admin, op);
    const t2 = performance.now();
    history.record(s, { profile: admin, tab: TAB, op, res, before, now: 1e9 + k * 5000 });
    const t3 = performance.now();
    times.push((t1 - t0) + (t3 - t2));
  }
  // buyuk poligonu degistirme
  const poly = items[0];
  const before = captureHistory(s, captureState(s));
  const op = { kind: 'item:update', id: poly.id, patch: { title: 'Büyük' } };
  const res = applyOp(s, admin, op);
  const t4 = performance.now();
  history.record(s, { profile: admin, tab: TAB, op, res, before, now: 2e9 });
  const polyMs = performance.now() - t4;
  times.sort((x, y) => x - y);
  const median = times[Math.floor(times.length / 2)];
  console.log(`# olcum: oge guncellemesi ek maliyet medyan ${median.toFixed(3)} ms, en kotu ${times[times.length - 1].toFixed(3)} ms; 4.000 koseli poligon kaydi ${polyMs.toFixed(3)} ms`);
  assert.ok(median < 5, `medyan ${median}`);
  assert.ok(polyMs < 20, `poligon ${polyMs}`);
  void act;
});

// ---------------------------------------------------------------- 7. canli (gercek sunucu, soket)

async function liveServer() {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { io: ioc } = await import('socket.io-client');
  const { startServer } = await import('../../server/index.js');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v12-gerial-'));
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

test('canli: tasima / silme geri al ve ileri al; delegeye ayni kimlikle doner; olay gunlugu "Geri alindi"', async () => {
  const L = await liveServer();
  const { bariyer } = await import('../yardimcilar/bekle.js');
  try {
    const created = await L.post('/api/sessions', { name: 'Canlı geri al', adminUsername: 'masa', adminPassword: 'v12-sifre-123' });
    const admin = await L.connect(created.token, TAB);
    const open = (await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).data.layer;
    await admin.ok('profile:create', { username: 'delege', password: 'v12-sifre-456', role: 'delegate' });
    const logged = await L.post('/api/login', { code: created.code, username: 'delege', password: 'v12-sifre-456' });
    const delegate = await L.connect(logged.token);
    const a = (await admin.ok('item:create', { item: { type: 'marker', layerId: open.id, title: 'A Ordusu', geometry: pt(35.5, 33.9) } })).data.item;
    const mv = await admin.ok('item:update', { id: a.id, patch: { geometry: pt(36, 34) } });
    assert.equal(mv.history.undo, 3);
    assert.equal(mv.history.undoStep.hint, 'move');
    await bariyer(delegate);
    let m = delegate.mark();
    const u = await admin.ok('history:undo');
    assert.equal(u.data.history.applied, 1);
    assert.equal(u.history.redo, 1);
    await bariyer(delegate);
    const up = delegate.since(m, 'patch').flatMap((p) => (p.items && p.items.upsert) || []);
    assert.deepEqual(up.find((x) => x.id === a.id).geometry.coordinates, [35.5, 33.9]);
    // olay gunlugu: "Geri alindi" kaydi asil hamlenin turunu tasir
    const logs = admin.msgs.filter((x) => x.event === 'patch').flatMap((p) => p.data.log || []);
    const entry = logs.find((e) => e.action === 'history:undo');
    assert.deepEqual(entry.of, { action: 'item:update', fields: ['geometry'], hint: 'move' });
    assert.equal(entry.title, 'A Ordusu');
    await admin.ok('history:redo');
    // sil, geri al: delege ayni kimligi yeniden gorur
    await admin.ok('item:delete', { id: a.id });
    await bariyer(delegate);
    m = delegate.mark();
    await admin.ok('history:undo');
    await bariyer(delegate);
    const back = delegate.since(m, 'patch').flatMap((p) => (p.items && p.items.upsert) || []);
    assert.equal(back.length, 1);
    assert.equal(back[0].id, a.id);
    assert.deepEqual(back[0].geometry.coordinates, [36, 34]);
  } finally {
    await L.close();
  }
});

test('canli: delege ve gozlemci history:undo kullanamaz; sekme anahtari baska profile sira acmaz; iki sekme ayri', async () => {
  const L = await liveServer();
  try {
    const created = await L.post('/api/sessions', { name: 'Canlı yetki', adminUsername: 'masa', adminPassword: 'v12-sifre-123' });
    const admin = await L.connect(created.token, TAB);
    const admin2tab = await L.connect(created.token, TAB2);
    const open = (await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).data.layer;
    await admin.ok('profile:create', { username: 'delege', password: 'v12-sifre-456', role: 'delegate', canEdit: true });
    await admin.ok('profile:create', { username: 'gozlem', password: 'v12-sifre-789', role: 'observer' });
    const dl = await L.post('/api/login', { code: created.code, username: 'delege', password: 'v12-sifre-456' });
    const ol = await L.post('/api/login', { code: created.code, username: 'gozlem', password: 'v12-sifre-789' });
    // anahtari tahmin eden delege
    const delegate = await L.connect(dl.token, TAB);
    const observer = await L.connect(ol.token, TAB);
    assert.equal(delegate.msgs.some((x) => x.event === 'history'), false, 'delegeye sira durumu gitmez');
    const a = (await admin.ok('item:create', { item: { type: 'marker', layerId: open.id, title: 'Birinci', geometry: pt() } })).data.item;
    const b = (await admin2tab.ok('item:create', { item: { type: 'marker', layerId: open.id, title: 'İkinci', geometry: pt(36, 34) } })).data.item;
    for (const c of [delegate, observer]) {
      for (const kind of ['history:undo', 'history:redo']) {
        const r = await c.op(kind);
        assert.equal(r.ok, false);
        assert.ok(r.error && r.errorEn, JSON.stringify(r));
      }
    }
    // ikinci sekme yalniz kendi hamlesini geri alir
    const u = await admin2tab.ok('history:undo');
    assert.equal(u.data.history.step.title, 'İkinci');
    const st = await admin.ok('session:info');
    void st;
    const items = (await admin.ok('history:undo')).data.history;
    assert.equal(items.step.title, 'Birinci');
    void a; void b;
    // anahtarsiz soket: siraya girmez, yanit history tasimaz
    const bare = await L.connect(created.token);
    const r = await bare.ok('item:create', { item: { type: 'marker', layerId: open.id, title: 'Anahtarsız', geometry: pt() } });
    assert.equal(r.history, undefined);
    const ru = await bare.op('history:undo');
    assert.equal(ru.ok, false);
  } finally {
    await L.close();
  }
});

test('canli: delege araya girerse atlanir; gizli katmandaki ogenin geri alinmasi delegeye hicbir olay gondermez', async () => {
  const L = await liveServer();
  const { bariyer } = await import('../yardimcilar/bekle.js');
  try {
    const created = await L.post('/api/sessions', { name: 'Canlı çatışma', adminUsername: 'masa', adminPassword: 'v12-sifre-123' });
    const admin = await L.connect(created.token, TAB);
    const open = (await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).data.layer;
    const hidden = (await admin.ok('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).data.layer;
    const dp = (await admin.ok('profile:create', { username: 'delege', password: 'v12-sifre-456', role: 'delegate', canEdit: true })).data.profile;
    const dl = await L.post('/api/login', { code: created.code, username: 'delege', password: 'v12-sifre-456' });
    const delegate = await L.connect(dl.token);
    const a = (await admin.ok('item:create', { item: { type: 'marker', layerId: open.id, title: 'Mavi Tugay', geometry: pt(), editors: [dp.id] } })).data.item;
    await admin.ok('item:update', { id: a.id, patch: { title: 'Mavi Tugay 2' } });
    await delegate.ok('item:update', { id: a.id, patch: { title: 'Mavi Tugay 3' } });
    const u = await admin.ok('history:undo');
    assert.equal(u.data.history.dropped, true);
    assert.deepEqual(u.data.history.skipped, [{ kind: 'items', name: 'Mavi Tugay 2', nameEn: 'Mavi Tugay 2', why: 'changed' }]);
    // gizli katman
    const h = (await admin.ok('item:create', { item: { type: 'marker', layerId: hidden.id, title: 'Gizli Kol', geometry: pt(37, 35) } })).data.item;
    await admin.ok('item:update', { id: h.id, patch: { geometry: pt(37.2, 35) } });
    await bariyer(delegate);
    const m = delegate.mark();
    await admin.ok('history:undo');
    await admin.ok('history:redo');
    await admin.ok('history:undo');
    await admin.ok('history:undo'); // olusturmanin geri alinmasi (silme)
    await admin.ok('history:redo');
    await bariyer(delegate);
    const leaked = delegate.since(m).filter((x) => x.event !== 'online');
    assert.deepEqual(leaked.filter((x) => x && (x.items || x.layers || x.log)), [], JSON.stringify(leaked));
    const raw = JSON.stringify(delegate.msgs);
    assert.equal(raw.includes(h.id), false);
    assert.equal(raw.includes('Gizli Kol'), false);
  } finally {
    await L.close();
  }
});

test('canli: catisma animasyonu oynarken geri al beklemez (SPEC-v46 O17); uygulanan vurus tek adimda geri alinir', async () => {
  const L = await liveServer();
  try {
    const created = await L.post('/api/sessions', { name: 'Canlı vuruş', adminUsername: 'masa', adminPassword: 'v12-sifre-123' });
    const admin = await L.connect(created.token, TAB);
    const open = (await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).data.layer;
    const fa = (await admin.ok('faction:create', { faction: { name: 'Mavi' } })).data.faction;
    const fb = (await admin.ok('faction:create', { faction: { name: 'Kızıl' } })).data.faction;
    await admin.ok('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
    const how = (await admin.ok('unitType:create', { unitType: { name: 'Obüs', category: 'artillery', rangeKm: 40 } })).data.unitType;
    const inf = (await admin.ok('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } })).data.unitType;
    const gun = (await admin.ok('item:create', { item: { type: 'marker', title: 'Batarya', layerId: open.id, factionId: fa.id, forces: [{ typeId: how.id, count: 50 }], geometry: pt(35, 33) } })).data.item;
    const tgt = (await admin.ok('item:create', { item: { type: 'marker', title: 'Hedef', layerId: open.id, factionId: fb.id, forces: [{ typeId: inf.id, count: 500 }], geometry: pt(35.2, 33) } })).data.item;
    const report = (await admin.ok('battle:strike', { shooters: [gun.id], target: tgt.id, seed: 3, salvos: 2 })).data.battle;
    const applied = await admin.ok('battle:apply', { id: report.id, play: true });
    assert.ok(applied.data.durationMs > 0);
    assert.equal(applied.history.undoStep.action, 'battle:apply');
    const u = await admin.ok('history:undo');
    assert.equal(u.data.history.skippedCount, 0);
    const again = await admin.ok('battle:apply', { id: report.id });
    assert.equal(again.history.undoStep.action, 'battle:apply', 'rapor yeniden uygulanabilir');
  } finally {
    await L.close();
  }
});

// ---------------------------------------------------------------- 8. istemci (Node'da, sahte DOM)
// Canli testlerden SONRA: tarayici globalleri (window, document) burada kurulur, socket.io-client'i etkilemesin.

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
  const storage = () => ({ getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) });
  globalThis.localStorage = storage();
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
      this.disabled = false; this.hidden = false; this.id = ''; this.className = ''; this.title = '';
      const cls = new Set();
      this.classList = { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c), toggle: () => {} };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
    append(...n) { for (const x of n) { x.parentNode = this; this.children.push(x); } }
    prepend(...n) { for (const x of n) { x.parentNode = this; this.children.unshift(x); } }
    remove() {}
    closest(sel) {
      const tags = ['INPUT', 'TEXTAREA', 'SELECT'];
      for (let n = this; n; n = n.parentNode) {
        if (!(n instanceof FakeEl)) break;
        if (tags.includes(n.tagName) || n.attrs.contenteditable === 'true') return n;
      }
      void sel;
      return null;
    }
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
  const docListeners = [];
  let modalOpen = false;
  globalThis.document = {
    documentElement: new FakeEl('html'),
    body: new FakeEl('body'),
    activeElement: null,
    createElement: (tag) => new FakeEl(tag),
    createTextNode: (text) => { const n = new FakeNode(); n.textContent = String(text); return n; },
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => (sel === '.modal-backdrop' && modalOpen ? {} : null),
    addEventListener: (ev, fn) => { if (ev === 'keydown') docListeners.push(fn); },
    removeEventListener: () => {},
  };
  const i18n = await import('../../shared/i18n.js');
  const storeMod = await import('../../public/js/store.js');
  const api = await import('../../public/js/api.js');
  const undo = await import('../../public/js/undo.js');
  const log = await import('../../public/js/panels/log.js');
  const press = (init, target = null) => {
    const e = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...init };
    for (const fn of docListeners) fn(e);
    return e;
  };
  const inLang = (lang, fn) => {
    const prev = i18n.getLang();
    i18n.setLang(lang, { reload: false });
    try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
  };
  return { FakeEl, right, toastRoot, store: storeMod.store, api, undo, log, press, inLang, setModal: (v) => { modalOpen = v; } };
}

test('istemci: hamle etiketleri iki dilli; gunluk satiri "Geri alindi: A Ordusu tasindi"', async () => {
  const E = await clientEnv();
  const both = (fn) => [E.inLang('tr', fn), E.inLang('en', fn)];
  assert.deepEqual(both(() => E.log.stepText({ action: 'item:update', title: 'A Ordusu', titleEn: 'A Army', hint: 'move' })),
    ['A Ordusu taşındı', 'A Army moved']);
  assert.deepEqual(both(() => E.log.stepText({ action: 'item:delete', title: 'marker' })), ['Adsız öğe silindi', 'Untitled item deleted']);
  assert.deepEqual(both(() => E.log.stepText({ action: 'session:update', fields: ['gameDate'] })), ['Oyun tarihi değiştirildi', 'Game date changed']);
  assert.deepEqual(both(() => E.log.stepText({ action: 'battle:apply', title: '2 öğe', titleEn: '2 items' })),
    ['Sonuçlar haritaya uygulandı (2 öğe)', 'Results applied to the map (2 items)']);
  // H tablosundaki her geri alinabilir islemin etiketi var
  for (const [kind, cls] of Object.entries(HISTORY_KINDS)) {
    if (cls !== 'undo') continue;
    const [tr, en] = both(() => E.log.stepText({ action: kind, title: 'X', titleEn: 'X' }));
    assert.ok(tr && en && !tr.includes(kind) && !/undefined|\{x\}/.test(tr + en), `${kind}: ${tr} / ${en}`);
  }
  // sonuc bildirimi
  const h = { dir: 'undo', step: { action: 'item:update', title: 'A Ordusu', hint: 'move' }, applied: 1, skipped: [], skippedCount: 0 };
  assert.deepEqual(both(() => E.undo.resultText(h).text), ['Geri alındı: A Ordusu taşındı', 'Undone: A Ordusu moved']);
  const sk = { ...h, dir: 'redo', skipped: [{ kind: 'items', name: 'Mavi Tugay', nameEn: 'Blue Brigade', why: 'changed' }], skippedCount: 3 };
  assert.deepEqual(both(() => E.undo.resultText(sk).text), [
    'İleri alındı: A Ordusu taşındı. Dokunulmayanlar: Mavi Tugay (sonradan değişti), 2 kayıt daha.',
    'Redone: A Ordusu moved. Left as they are: Blue Brigade (changed since), 2 more.',
  ]);
  assert.equal(E.undo.resultText({ ...sk, dropped: true, applied: 0 }).kind, 'warn');
  assert.match(E.inLang('tr', () => E.undo.resultText({ ...sk, dir: 'undo', dropped: true }).text), /^Geri alınamadı: A Ordusu taşındı\. Dokunduğu kayıtlar sonradan değişti: Mavi Tugay/);
  const lone = { ...h, dropped: true, applied: 0, skipped: [{ kind: 'items', name: 'A Ordusu', nameEn: 'A Army', why: 'changed' }], skippedCount: 1 };
  assert.deepEqual(both(() => E.undo.resultText(lone).text), [
    // v12 duzeltme A6: ikinci cumle ilkinin ("değiştirildi") tekrari degil
    'Geri alınamadı: A Ordusu taşındı. Bu arada yeniden düzenlendi; son hâli korundu.',
    'Could not undo: A Ordusu moved. It was edited again in the meantime; the latest version was kept.',
  ]);
  assert.deepEqual(both(() => E.undo.buttonTip('undo', { undo: 0, redo: 0 })), ['Geri alınacak hamle yok', 'Nothing to undo']);
  assert.match(E.inLang('tr', () => E.undo.buttonTip('undo', { undo: 2, undoStep: h.step })), /^Geri al: A Ordusu taşındı \(/);
  // gunluk kaydi
  const entry = { action: 'history:undo', title: 'A Ordusu', titleEn: 'A Army', of: { action: 'item:update', fields: ['geometry'], hint: 'move' } };
  const src2 = src('public/js/panels/log.js');
  // v12 duzeltme A7: gunluk satiri oteki satirlarin "kim + ne yapti" kalibinda ("Kriz Masası geri aldı: ...")
  assert.match(src2, /'history:undo': \['geri aldı:', 'undid:'\]/);
  assert.match(src2, /'history:redo': \['ileri aldı:', 'redid:'\]/);
  void entry;
});

test('istemci: kisayollar; metin kutusunda, pencere acikken ve delegede karismaz', async () => {
  const E = await clientEnv();
  const { store, undo, press, FakeEl } = E;
  assert.equal(undo.shortcutDir({ ctrlKey: true, key: 'z' }), 'undo');
  assert.equal(undo.shortcutDir({ metaKey: true, key: 'Z', shiftKey: true }), 'redo');
  assert.equal(undo.shortcutDir({ ctrlKey: true, key: 'y' }), 'redo');
  assert.equal(undo.shortcutDir({ ctrlKey: true, key: 'ı', code: 'KeyZ' }), 'undo', 'harf degilse fiziksel tus');
  assert.equal(undo.shortcutDir({ ctrlKey: true, altKey: true, key: 'z' }), '');
  assert.equal(undo.shortcutDir({ key: 'z' }), '');
  store.raw.me = { id: 'p1', role: 'admin', username: 'masa' };
  store.connected = true;
  undo.initUndo();
  const bar = E.right.children[0];
  assert.equal(bar.id, 'undo-bar');
  assert.equal(bar.hidden, false);
  const [ub, rb] = bar.children;
  assert.equal(ub.disabled, true, 'adim yokken soluk');
  assert.equal(ub.dataset.zmWrite, '1');
  undo.setHistoryState({ undo: 1, redo: 0, undoStep: { action: 'item:update', title: 'A', hint: 'move' } });
  assert.equal(ub.disabled, false);
  assert.equal(rb.disabled, true);
  assert.match(ub.title, /A taşındı/);
  // metin kutusu
  const input = new FakeEl('textarea');
  assert.equal(press({ ctrlKey: true, key: 'z' }, input).defaultPrevented, false);
  const editable = new FakeEl('div'); editable.attrs.contenteditable = 'true';
  const inner = new FakeEl('span'); editable.append(inner);
  assert.equal(press({ ctrlKey: true, key: 'z' }, inner).defaultPrevented, false);
  // pencere
  E.setModal(true);
  assert.equal(press({ ctrlKey: true, key: 'z' }).defaultPrevented, false);
  E.setModal(false);
  // v49 H-5: cizim araci acik ama yarim cizim yok: olagan geri alma. Yarim cizimde tusu draw.js once yakalar (v49-a-geri)
  store.tool = 'polygon';
  assert.equal(press({ ctrlKey: true, key: 'z' }).defaultPrevented, true);
  await new Promise((r) => setTimeout(r, 0));
  store.tool = 'select';
  // haritada: kisayol bizim (baglanti yok, op reddeder; bildirim gosterilir)
  assert.equal(press({ ctrlKey: true, key: 'z' }).defaultPrevented, true);
  await new Promise((r) => setTimeout(r, 0));
  // cevrimdisi: dugme kapali
  store.connected = false;
  store.emit('connection', false);
  assert.equal(ub.disabled, true);
  store.connected = true;
  store.emit('connection', true);
  assert.equal(ub.disabled, false);
  // delege: dugme yok, kisayol yok
  store.raw.me = { id: 'p2', role: 'delegate', username: 'd' };
  store.emit('change');
  assert.equal(bar.hidden, true);
  assert.equal(press({ ctrlKey: true, key: 'z' }).defaultPrevented, false);
  // taraf gozuyle bakma
  store.raw.me = { id: 'p1', role: 'admin', username: 'masa' };
  store.viewAsId = 'p2';
  store.emit('viewAs');
  assert.equal(bar.hidden, true);
  store.viewAsId = null;
  store.emit('viewAs');
  assert.equal(bar.hidden, false);
  // sunucu yeniden basladi: bos sira, dugmeler solar
  store.emit('history', { undo: 0, redo: 0 });
  assert.equal(ub.disabled, true);
});

test('istemci: sekme anahtari bir kez uretilir, sessionStorage\'da kalir, bicimi sunucunun kabul ettigi', async () => {
  const E = await clientEnv();
  const k = E.api.tabKey();
  assert.equal(validTabKey(k), true);
  assert.equal(E.api.tabKey(), k);
  assert.equal(globalThis.sessionStorage.getItem('nomos.tab'), k);
});
