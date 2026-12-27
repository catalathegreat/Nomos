// SPEC-v11 birlesme sonrasi inceleme duzeltmeleri (docs/denetim/analiz-2026-11-14/v11-duzeltme.md).
// Bulgu kimlikleri: GV-* (guvenlik), M-* (motor), A-* (arayuz); uc inceleme raporu ayni klasorde.
// Kurgusal Model BM kriz haritasi oyunu: birlik puanlarini kullanici yazar, gercek dunya silah verisi yoktur.
// Zararsiz bir oyun aracinin kalite ve gizlilik testleri. Sunucular os.tmpdir() altinda, 127.0.0.1 port 0'da acilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import zlib from 'node:zlib';
import { registerHooks } from 'node:module';
import { io as ioc } from 'socket.io-client';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState, SOCKET_TOKEN_PARAM } from '../../server/realtime.js';
import { startServer } from '../../server/index.js';
import { filterStateFor } from '../../shared/visibility.js';
import * as adv from '../../shared/advance.js';
import { haversineKm } from '../../shared/strike.js';
import { simulateBattle } from '../../shared/combat.js';
import { defaultScores } from '../../shared/units.js';
import * as intel from '../../shared/intel.js';
import { mediaFileName, MEDIA_NAME_MAX } from '../../shared/bulletins.js';
import { createMediaStore, contentDisposition } from '../../server/media.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const tmp = (p = 'nomos-duzeltme-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const netFetch = globalThis.fetch;
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const EM_DASH = new RegExp(String.fromCharCode(0x2014));
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const itemOf = (s, id) => s.items.find((i) => i.id === id);
const viewOf = (s, p) => filterStateFor(buildFullState(s), p);
const seenBy = (s, p, id) => viewOf(s, p).items.find((i) => i.id === id) || null;

// Iki faction, uc delege (da: Mavi tarafi, grup uzerinden; da2: Mavi tarafi; db: Kizil tarafi), bir gozlemci.
// Gizli katmanda Kizil ussu ve Mavi tugay (test/v11-istihbarat.test.js ile ayni kurulum)
function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Düzeltme v11', admin });
  const da = makeProfile({ username: 'mavi', displayName: 'Mavi Delege', role: 'delegate', passHash: FAKE_HASH });
  const da2 = makeProfile({ username: 'mavi2', displayName: 'Mavi Delege 2', role: 'delegate', passHash: FAKE_HASH });
  const db = makeProfile({ username: 'kizil', displayName: 'Kızıl Delege', role: 'delegate', passHash: FAKE_HASH });
  const obs = makeProfile({ username: 'izle', displayName: 'Gözlemci', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(da, da2, db, obs);
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const hidden = run('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const group = run('group:create', { group: { name: 'Mavi Kabine' } }).data.group;
  run('profile:update', { id: da.id, patch: { groupIds: [group.id] } });
  const fa = run('faction:create', { faction: { name: 'Mavi Ordu' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl Ordu' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  run('faction:update', { id: fa.id, patch: { parties: { profiles: [da2.id], groups: [group.id] } } });
  run('faction:update', { id: fb.id, patch: { parties: { profiles: [db.id], groups: [] } } });
  const tank = run('unitType:create', { unitType: { name: 'Tank Modeli', category: 'tank' } }).data.unitType;
  const inf = run('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const mk = (extra) => run('item:create', { item: { type: 'marker', layerId: hidden.id, geometry: pt(), ...extra } }).data.item;
  const blue = mk({ title: 'Mavi Tugay', factionId: fa.id, forces: [{ typeId: tank.id, count: 40 }, { typeId: inf.id, count: 200 }], geometry: pt(35.6, 33.8) });
  const base = mk({
    title: 'Kızıl Üs', factionId: fb.id, forces: [{ typeId: tank.id, count: 213 }, { typeId: inf.id, count: 300 }], geometry: pt(35.5, 33.89),
    description: 'KM notu: gece taarruza gececek', descriptionEn: 'Staff note: attacks at night', imageUrl: 'https://example.org/us.png',
  });
  const profiles = () => ({ da: s.profiles.find((p) => p.id === da.id), da2, db, obs });
  return { s, admin, run, open, hidden, group, fa, fb, tank, inf, mk, blue, base, profiles };
}

// ================================================================ GV-1 / M-3 / A-1: "Cogalt" istihbarat sinirini atlamaz

test('GV-1: istihbaratla acilmis ikonun kopyasi acilan tarafa gitmez; acilistan once goren taraf kopyayi gorur', async () => {
  const { cleanItemCopy } = await import('../../public/js/itemcopy.js');
  const { s, run, fa, base, profiles } = setup();
  const { da, da2, db, obs } = profiles();
  // db ikonu ozel gorunurlukle zaten goruyor; Mavi taraflari yalniz istihbarat acilisiyla gorecek
  run('item:update', { id: base.id, patch: { visibility: { mode: 'custom', allowedProfiles: [db.id] } } });
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  const src = itemOf(s, base.id);
  assert.equal(seenBy(s, da, base.id).description, '', 'asil ikon: acilan taraf aciklamayi gormez');
  assert.equal(seenBy(s, da, base.id).forcesView.every((x) => x.approx === true), true, 'asil ikon: tahmini sayi');
  // "Cogalt" (render.js duplicateItem) ayni temizligi kullanir ve sonucu item:create ile gonderir
  const copy = cleanItemCopy(src, { keepSharing: true });
  assert.equal(copy.visibility.mode, 'custom');
  assert.deepEqual([copy.visibility.allowedProfiles, copy.visibility.allowedGroups], [[db.id], []], 'kopya acilis oncesi gorunurluge doner');
  assert.equal('intel' in copy, false);
  assert.equal('intelNotes' in copy, false);
  const made = run('item:create', { item: { ...copy, title: 'Kızıl Üs (kopya)' } }).data.item;
  for (const p of [da, da2, obs]) assert.equal(seenBy(s, p, made.id), null, 'acilan taraf ve gozlemci kopyayi hic gormez');
  const text = JSON.stringify([viewOf(s, da), viewOf(s, da2)]);
  for (const leak of ['KM notu', 'Staff note', 'us.png', '(kopya)']) assert.equal(text.includes(leak), false, leak);
  assert.deepEqual(seenBy(s, db, made.id).forcesView.map((x) => x.count), [213, 300], 'onceden goren taraf kopyayi kesin sayiyla gorur');
  assert.deepEqual(src.visibility.allowedGroups.length + src.visibility.allowedProfiles.length, 3, 'kaynak degismez');
  // yalniz acilisla gorulen ikon: kopya "yalniz Kriz Masasi" olur
  const { s: s2, run: run2, fa: fa2, base: base2, profiles: profiles2 } = setup();
  run2('intel:reveal', { itemId: base2.id, factionId: fa2.id, notes: true });
  const copy2 = cleanItemCopy(itemOf(s2, base2.id), { keepSharing: true });
  assert.deepEqual(copy2.visibility, { mode: 'admin' });
  const made2 = run2('item:create', { item: copy2 }).data.item;
  for (const p of Object.values(profiles2())) assert.equal(seenBy(s2, p, made2.id), null);
  // intel listesi olmayan ya da bozuk kaynakta gorunurluk aynen kalir (gece duzeltme D-1 davranisi)
  const plain = { id: 'i_x', type: 'marker', visibility: { mode: 'custom', allowedProfiles: ['p2'], allowedGroups: ['g1'] }, geometry: pt() };
  assert.deepEqual(cleanItemCopy(plain, { keepSharing: true }).visibility, plain.visibility);
  assert.deepEqual(cleanItemCopy({ ...plain, intel: { x: 1 } }, { keepSharing: true }).visibility, plain.visibility);
  assert.deepEqual(cleanItemCopy({ ...plain, intel: null }, { keepSharing: true }).visibility, plain.visibility);
  // herkese acik ikonda gorunurluk degismez (tahmini sayi listesi zaten kopyaya gecmez)
  const pub = cleanItemCopy({ ...plain, visibility: { mode: 'public' }, intel: { profiles: ['p2'], groups: [] } }, { keepSharing: true });
  assert.deepEqual(pub.visibility, { mode: 'public' });
  // kullanici bilgilendirilir (iki dilli) ve Cogalt'in tek yolu yine bu kural
  const render = read('public/js/render.js');
  assert.match(render, /const copy = cleanItemCopy\(src, \{ keepSharing: true \}\);/);
  assert.match(render, /İstihbarat açılışı kopyaya taşınmadı/);
  assert.match(render, /The intelligence reveal was not copied/);
});

// ================================================================ GV-3: aciklama kutusu onceki acilislari etkilemez
// SPEC-v12 3.4 kurali degistirdi: ayar artik acilan taraf basina, GV-3 uyarilari (revealNotesEffect) kalkti. Ayrintili
// testler test/v12-istihbarat2.test.js icinde; burada yalniz eski senaryonun yeni sonucu ve pencerenin kalan kurallari.

test('GV-3 (SPEC-v12 3.4): ikinci faction a aciklamali acilis ilk tarafa aciklama acmaz; onay penceresi sade', () => {
  const { s, run, fa, fb, base, profiles } = setup();
  const { da, db } = profiles();
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  assert.equal(seenBy(s, da, base.id).description, '');
  run('intel:reveal', { itemId: base.id, factionId: fb.id, notes: true });
  assert.equal(seenBy(s, da, base.id).description, '', 'ilk taraf etkilenmez');
  assert.equal(seenBy(s, db, base.id).description, 'KM notu: gece taarruza gececek');
  assert.equal('revealNotesEffect' in intel, false);
  const war = read('public/js/panels/war.js');
  assert.equal(/warnWiden|revealNotesEffect/.test(war), false);
  // A-7: "kalicidir" denmez; A-12: ilk odak "Vazgec" dugmesinde
  assert.equal(/Açılış kalıcıdır|reveal is permanent/.test(war), false);
  assert.match(war, /İkon siz geri alana kadar açık kalır/);
  assert.match(war, /The icon stays revealed until you undo it/);
  assert.match(war, /autoFocusInput: false,\n\s+onOpen: \(mctx\) => \{ const cancel = mctx\.box\.querySelector\('\.modal-foot \.btn'\); if \(cancel\) cancel\.focus\(\); \},/);
  assert.match(read('public/js/ui.js'), /const first = autoFocusInput \? box\.querySelector\('input, select, textarea'\) : null;/);
  // A-8: jargon yok
  assert.equal(/ağ sensörü|yarım sensör|keşfi 0 sensör/.test(war + read('shared/intel.js')), false);
  assert.deepEqual(intel.SCAN_HOW.network, { label: 'sensörle', labelEn: 'by sensor' });
});

// ================================================================ motor: temasa ilerleme plani (M-1, M-4, M-5, M-6, M-7)

const KM = 111.19; // ekvatorda bir derece (km)
const card = (id, category, over = {}) => ({ id, name: id, category, scores: defaultScores(category), multiplier: 1, rangeKm: null, targets: null, ...over });
const TYPES = [card('inf', 'infantry'), card('tank', 'tank'), card('how', 'artillery'), card('ship', 'warship'), card('jet', 'fighter')];
const unit = (itemId, km, spec, extra = {}) => ({
  itemId, title: itemId, lat: (extra.north || 0) / KM, lng: km / KM, lines: Object.entries(spec).map(([typeId, count]) => ({ typeId, count })),
  ...(extra.fort ? { fort: extra.fort } : {}), ...(extra.reserve ? { reserve: true } : {}),
});
const plan = (a, b, opts = {}) => adv.planAdvance({
  sides: [{ posture: opts.postureA || 'attack', units: a }, { posture: opts.postureB || 'defend', units: b }], unitTypes: TYPES,
});
const gapOf = (p, x, y) => haversineKm(p.positions.get(x), p.positions.get(y));

test('M-1: ihtiyat ikonu capa secilmez; taarruz eden cepheyi gecip ihtiyata yurumez', () => {
  // A1 ve A2 biner piyade (0 ve -3 km), B1 cephede 25 km, B2 43 km'de ve ihtiyatta
  const a = [unit('a1', 0, { inf: 1000 }), unit('a2', -3, { inf: 1000 })];
  const b = [unit('b1', 25, { inf: 1000 }), unit('b2', 43, { inf: 1000 }, { reserve: true })];
  const p = plan(a, b);
  assert.deepEqual(p.moves.map((m) => [m.itemId, m.targetId]).sort(), [['a1', 'b1'], ['a2', 'b1']], 'iki hareketin capasi da cephedeki B1');
  assert.ok(gapOf(p, 'a1', 'b1') <= 1 && gapOf(p, 'a2', 'b1') <= 1);
  // ihtiyat bayragi olmadan eski kural: her capaya bir ikon (A2 ihtiyata yuruyordu)
  const legacy = plan(a, [b[0], { ...b[1], reserve: undefined }]);
  assert.ok(legacy.moves.some((m) => m.targetId === 'b2'));
  // tek taarruz ikonu ihtiyata daha yakin olsa da cephedeki ikona gider
  const lone = plan([unit('a1', 60, { inf: 1000 })], b);
  assert.equal(lone.moves[0].targetId, 'b1');
  // destek ikonu da ihtiyati hedef almaz
  const sup = plan([unit('a1', 120, { how: 12 })], b);
  assert.equal(sup.moves[0].targetId, 'b1');
  // karsi yanin hepsi ihtiyatsa (sunucu izin vermez) liste bos kalmaz
  assert.equal(plan(a, [unit('b2', 43, { inf: 1000 }, { reserve: true })]).moves.length, 2);
  // sunucu: battle:simulate plani ihtiyat bayragiyla kurar; motor sonucu artik tersine donmez
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'İhtiyat', admin });
  const run = (kind, payload = {}) => applyOp(s, admin, { kind, ...payload }, { simulate: simulateBattle });
  const layer = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Güney' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const inf = run('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  const mk = (title, f, km) => run('item:create', { item: {
    type: 'marker', layerId: layer.id, title, factionId: f.id, geometry: { type: 'Point', coordinates: [r6(km / KM), 0] }, forces: [{ typeId: inf.id, count: 1000 }],
  } }).data.item;
  const a1 = mk('A1', fa, 0);
  const a2 = mk('A2', fa, -3);
  const b1 = mk('B1', fb, 25);
  const b2 = mk('B2', fb, 43);
  const rep = run('battle:simulate', { sideA: [a1.id, a2.id], sideB: [b1.id, b2.id], reserveB: [b2.id], reserveRound: 4, rounds: 6, seed: 5, advance: true }).data.battle;
  assert.deepEqual(rep.moves.map((m) => m.targetId), [b1.id, b1.id]);
  const far = rep.notes.filter((n) => n.tr.startsWith('Menzil dışı kaldı')).map((n) => n.tr).join(' ');
  assert.equal(/B1|A1|A2/.test(far), false, `cephedeki ikonlar menzil disinda kalmaz: ${far}`);
  assert.equal(rep.summary.winner, 'A', 'cepheye yuruyen taarruz ustun gelir (ihtiyata yururken sonuc tersine donuyordu)');
  // istemci onizlemesi ayni alani verir
  const battle = read('public/js/battle.js');
  assert.match(battle, /advanceUnit\(store\.rawItem\(id\), res\(side\)\.has\(id\)\)/);
  assert.match(battle, /\.\.\.\(reserve \? \{ reserve: true \} : \{\}\),/);
});

test('M-4: menzilin birkac metre disindaki ikon da ilerler (tam ates), zaten menzildeki oynamaz', () => {
  for (const km of [1.0001, 1.0051, 1.02, 1.03, 1.5]) {
    const p = plan([unit('a1', 0, { inf: 1000 })], [unit('b1', km, { inf: 1000 })]);
    assert.equal(p.moves.length, 1, `${km} km: ilerler`);
    assert.ok(gapOf(p, 'a1', 'b1') <= 1, `${km} km: varista tam menzilde (${gapOf(p, 'a1', 'b1')})`);
  }
  for (const km of [0.9901, 0.999]) assert.equal(plan([unit('a1', 0, { inf: 1000 })], [unit('b1', km, { inf: 1000 })]).moves.length, 0, `${km} km`);
  // tank: 3 km menzil, 3,00-3,03 km bandi
  const t = plan([unit('a1', 0, { tank: 30 })], [unit('b1', 3.01, { tank: 30 })]);
  assert.equal(t.moves.length, 1);
  assert.ok(gapOf(t, 'a1', 'b1') <= 3);
  // onizleme de ayni seyi soyler
  const look = adv.advanceOutlook({ sides: [{ posture: 'attack', units: [unit('a1', 0, { inf: 1000 })] }, { posture: 'defend', units: [unit('b1', 1.01, { inf: 1000 })] }], unitTypes: TYPES });
  assert.ok(look.units.get('a1').move && look.units.get('a1').afterKm <= 1);
});

test('M-5: varis noktalari ust uste binmez (destek ikonlari, menzildeki dost, capraz eslesme); 12 ikona kadar 0,5 km aralik', () => {
  const minGap = (p, ids) => {
    let best = Infinity;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) best = Math.min(best, gapOf(p, ids[i], ids[j]));
    return best;
  };
  // ayni hattaki iki topcu ikonu ayni noktaya gelmez; ikisi de menzilinde kalir
  const sup = plan([unit('a1', 80, { how: 12 }), unit('a2', 100, { how: 12 })], [unit('b1', 0, { inf: 500 })]);
  assert.equal(sup.moves.length, 2);
  assert.ok(minGap(sup, ['a1', 'a2']) >= adv.ADVANCE_MIN_KM, `${minGap(sup, ['a1', 'a2'])}`);
  const range = TYPES.find((x) => x.id === 'how').rangeKm ?? 30;
  for (const id of ['a1', 'a2']) assert.ok(gapOf(sup, id, 'b1') <= range, `${id} menzilde`);
  // zaten menzilde duran a1 yuva tutar: arkadan gelen a2 yanina degil siradaki yuvaya konur
  const held = plan([unit('a1', 0.9, { inf: 500 }), unit('a2', 20, { inf: 500 })], [unit('b1', 0, { inf: 500 })]);
  assert.deepEqual(held.moves.map((m) => m.itemId), ['a2']);
  assert.ok(gapOf(held, 'a1', 'a2') >= adv.ADVANCE_MIN_KM, `${gapOf(held, 'a1', 'a2')}`);
  assert.ok(gapOf(held, 'a2', 'b1') <= 1, 'tam menzil korunur');
  // iki Taarruz, capraz eslesen ciftler: orta noktalar cakismaz
  const cross = plan(
    [unit('a1', 0, { inf: 500 }, { north: 0.3 }), unit('a2', 0, { inf: 500 }, { north: -0.3 })],
    [unit('b1', 30, { inf: 500 }, { north: -0.3 }), unit('b2', 30, { inf: 500 }, { north: 0.3 })], { postureB: 'attack' },
  );
  assert.ok(minGap(cross, ['a1', 'a2']) >= adv.ADVANCE_MIN_KM && minGap(cross, ['b1', 'b2']) >= adv.ADVANCE_MIN_KM,
    `${minGap(cross, ['a1', 'a2'])} / ${minGap(cross, ['b1', 'b2'])}`);
  // tek capaya 12 ikon: hepsi tam menzilde ve en az 0,5 km arayla; 13+ ikonda tam menzil korunur, koordinatlar farkli kalir
  const many = (n) => Array.from({ length: n }, (_, i) => unit(`a${String(i).padStart(2, '0')}`, 20 + i, { inf: 100 }));
  const p12 = plan(many(12), [unit('b1', 0, { inf: 500 })]);
  assert.ok(minGap(p12, many(12).map((u) => u.itemId)) >= adv.ADVANCE_MIN_KM);
  const p40 = plan(many(40), [unit('b1', 0, { inf: 500 })]);
  assert.equal(p40.moves.length, 40);
  for (const m of p40.moves) assert.ok(gapOf(p40, m.itemId, 'b1') <= 1);
  assert.equal(new Set(p40.moves.map((m) => `${m.to.lat},${m.to.lng}`)).size, 40);
  // ayni girdi ayni plan (belirlenimli)
  assert.deepEqual(plan(many(12), [unit('b1', 0, { inf: 500 })]).moves, p12.moves);
});

test('M-6: ilerlemeyen ikon nedensiz kalmaz (gemi, capa yok, harita kenari); notlar iki dilli; 300 km notu celismez', () => {
  // karsi yanda yalniz gemi: yaklasilacak kara ikonu yok
  const sea = plan([unit('a1', 0, { inf: 500 })], [unit('b1', 40, { ship: 4 })]);
  assert.deepEqual(sea.stayed.map((x) => [x.itemId, x.reason]), [['a1', 'no_anchor']]);
  // gemi + piyade ayni ikonda: gemi satiri yuzunden sabit
  const mixed = plan([unit('a1', 0, { ship: 2, inf: 500 })], [unit('b1', 40, { inf: 500 })]);
  assert.deepEqual(mixed.stayed.map((x) => [x.itemId, x.reason]), [['a1', 'ship']]);
  assert.equal(plan([unit('a1', 0, { ship: 2, inf: 500 })], [unit('b1', 0.8, { inf: 500 })]).stayed.length, 0, 'menzildeyse not yok');
  assert.equal(plan([unit('a1', 0, { ship: 2 })], [unit('b1', 40, { inf: 500 })]).stayed.length, 0, 'yalniz gemi: bugunku gibi nedensiz (uzaktan vurus penceresinin isi)');
  // boylami 539,95 olan ikon: 15 km'lik yol "300 km siniri" degil, harita kenari
  const edge = adv.planAdvance({
    sides: [{ posture: 'attack', units: [{ itemId: 'a1', lat: 0, lng: 539.95, lines: [{ typeId: 'inf', count: 500 }] }] },
      { posture: 'defend', units: [{ itemId: 'b1', lat: 0, lng: 539.95 + 15 / KM, lines: [{ typeId: 'inf', count: 500 }] }] }],
    unitTypes: TYPES,
  });
  assert.deepEqual(edge.stayed.map((x) => x.reason), ['edge']);
  // 300,2 km: not "301 km ... en cok 300 km" der (yuvarlama celiskisi yok)
  const far = plan([unit('a1', 0, { inf: 500 })], [unit('b1', 301.2, { inf: 500 })]);
  assert.equal(far.stayed[0].reason, 'far');
  assert.equal(far.stayed[0].km, 301);
  // SPEC-v13 M-1: 'engaged' sona eklendi (test/v13-motor.test.js)
  assert.deepEqual([...adv.STAY_REASONS], ['fort', 'water', 'far', 'unchecked', 'no_anchor', 'ship', 'edge', 'engaged']);
  const name = (id) => `İkon ${id}`;
  const notes = adv.advanceNotes({ attacking: true, moves: [], stayed: [...sea.stayed, ...mixed.stayed.map((x) => ({ ...x, itemId: 'a2' })), ...edge.stayed.map((x) => ({ ...x, itemId: 'a3' })), ...far.stayed.map((x) => ({ ...x, itemId: 'a4' }))] }, name);
  assert.equal(notes.length, 4);
  for (const n of notes) {
    assert.ok(n.warn === true && n.tr.startsWith('İlerlemedi: ') && n.en.startsWith('Did not advance: '), n.tr);
    assert.equal(EM_DASH.test(n.tr + n.en), false);
  }
  assert.ok(notes.some((n) => n.tr.includes('İkon a4 301 km') && n.tr.includes('en çok 300 km')));
  assert.ok(notes.some((n) => n.tr.includes('yaklaşılacak kara ikonu yok') && n.en.includes('no ground icon to move up to')));
  assert.ok(notes.some((n) => n.tr.includes('gemi satırı taşıyor') && n.en.includes('carries ship lines')));
  assert.ok(notes.some((n) => n.tr.includes('haritanın dışına') && n.en.includes('falls off the map')));
  // sema yeni nedenleri korur; istemci rapor satiri ve cip her nedeni iki dilde yazar
  const schema = read('shared/schema.js');
  assert.match(schema, /const STAY_REASONS = new Set\(\['fort', 'water', 'far', 'unchecked', 'no_anchor', 'ship', 'edge', 'engaged'\]\);/);
  const battle = read('public/js/battle.js');
  for (const key of ['ship', 'no_anchor', 'edge']) assert.match(battle, new RegExp(`x\\.reason === '${key}'\\) return t\\('`));
  // A-6: ilerleme istenmisken motorun "Menzil disi" notu isaretli kutuyu yeniden onermez
  const input = (advance) => ({
    sides: [{ key: 'A', posture: 'attack', units: [unit('a1', 0, { inf: 500 }, { fort: 'trench' })] }, { key: 'B', posture: 'defend', units: [unit('b1', 40, { inf: 500 })] }],
    unitTypes: TYPES, factions: [], terrain: {}, rounds: 3, seed: 3, ...(advance ? { advance: true } : {}),
  });
  const withBox = simulateBattle(input(false)).notes.find((n) => n.tr.startsWith('Menzil dışı kaldı'));
  const noBox = simulateBattle(input(true)).notes.find((n) => n.tr.startsWith('Menzil dışı kaldı'));
  assert.ok(withBox.tr.includes('"Birlikleri temas mesafesine yaklaştır"') && withBox.en.includes('"Move units into contact"'));
  assert.ok(!noBox.tr.includes('seçeneği') && noBox.tr.includes('ikonu elle taşıyın') && noBox.en.includes('move the icon by hand'), noBox.tr);
  const strip = (r) => JSON.stringify({ ...r, notes: r.notes.filter((n) => !n.tr.startsWith('Menzil dışı kaldı')) });
  assert.equal(strip(simulateBattle(input(true))), strip(simulateBattle(input(false))), 'alan yalniz not metnini degistirir, hicbir kurali degil');
});

test('M-7: 300 km yolda da ornek araligi 0,5 km (2 km su kurali hizalamaya bagli degil)', () => {
  assert.equal(adv.ADVANCE_PATH_POINTS, 601);
  for (const km of [127, 200, 299, 300]) {
    const s = adv.pathSamples({ lat: 0, lng: 0 }, { lat: 0, lng: km / KM });
    assert.ok(s.stepKm <= adv.ADVANCE_PATH_STEP_KM + 0.001, `${km} km: adim ${s.stepKm}`);
    assert.ok(s.points.length <= adv.ADVANCE_PATH_POINTS);
  }
  assert.ok((adv.ADVANCE_PATH_POINTS - 1) * adv.ADVANCE_PATH_STEP_KM >= adv.ADVANCE_MAX_KM);
});

// ================================================================ GV-2 / M-2 / A-2: gizli hedefe yuruyus uyarisi

test('GV-2: gorunen ikon gizli hedefe yururse rapor ve plan Kriz Masasini uyarir; ters yon ve acik hedefte uyari yok', () => {
  const { s, run, open, hidden, fa, fb, inf, profiles } = setup();
  const { da, da2, db, obs } = profiles();
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  const mk = (title, f, km, layer, extra = {}) => run('item:create', { item: {
    type: 'marker', layerId: layer.id, title, factionId: f.id, geometry: { type: 'Point', coordinates: [r6(km / KM), 0] }, forces: [{ typeId: inf.id, count: 800 }], ...extra,
  } }).data.item;
  const seen = mk('Açık Tugay', fa, 0, open);
  const secret = mk('Gizli Hedef', fb, 25, hidden);
  const sim = (a, b, extra = {}) => applyOp(s, s.profiles[0], { kind: 'battle:simulate', sideA: [a.id], sideB: [b.id], rounds: 3, seed: 4, advance: true, ...extra }, { simulate: simulateBattle }).data.battle;
  const rep = sim(seen, secret);
  assert.equal(rep.moves.length, 1);
  const warn = rep.notes[0];
  assert.equal(warn.warn, true, 'ilk not gorunurluk uyarisi');
  assert.ok(warn.tr.startsWith('Görünürlük: Açık Tugay ikonunu ') && warn.tr.includes('görüyor ama hedefi Gizli Hedef ikonunu görmüyor'), warn.tr);
  assert.ok(warn.tr.includes('yeni yeri hedefin konumunu ele verir') && warn.tr.includes('"Birlikleri temas mesafesine yaklaştır"'), warn.tr);
  assert.ok(warn.en.startsWith('Visibility: ') && warn.en.includes('can see Açık Tugay but not its target Gizli Hedef') && warn.en.includes('gives away where the target is'), warn.en);
  for (const p of [da, da2, db, obs]) assert.ok(warn.tr.includes(p.displayName), `${p.displayName} adiyla yazilir`);
  assert.equal(warn.tr.includes('Kriz Masası'), false, 'Kriz Masasi her seyi gorur, listede yok');
  assert.equal(EM_DASH.test(warn.tr + warn.en), false);
  // saf fonksiyon: kimler okuyabilir
  const exp = adv.advanceExposure(rep.moves, { items: s.items, layers: s.layers, profiles: s.profiles });
  assert.deepEqual(exp.map((x) => [x.itemId, x.targetId]), [[seen.id, secret.id]]);
  assert.deepEqual([...exp[0].viewers].sort(), [da.id, da2.id, db.id, obs.id].sort());
  // hedef yalniz Kizil tarafina acilirsa uyari yalniz onu goremeyenleri sayar
  run('item:update', { id: secret.id, patch: { visibility: { mode: 'custom', allowedProfiles: [db.id] } } });
  const part = sim(seen, secret);
  assert.ok(part.notes[0].warn && !part.notes[0].tr.includes('Kızıl Delege') && part.notes[0].tr.includes('Mavi Delege'), part.notes[0].tr);
  // hedef herkese aciksa uyari yok
  run('item:update', { id: secret.id, patch: { visibility: { mode: 'public' } } });
  assert.equal(sim(seen, secret).notes.some((n) => n.tr.startsWith('Görünürlük:')), false);
  // ters yon: gizli ikon acik hedefe yurur; kimse yuruyeni gormez, uyari yok (yuruyus delegeye zaten gitmez)
  const hid = mk('Gizli Kol', fa, -5, hidden);
  const redOpen = mk('Açık Kızıl', fb, 30, open);
  const rev = sim(hid, redOpen);
  assert.equal(rev.moves[0].itemId, hid.id);
  assert.equal(rev.notes.some((n) => n.tr.startsWith('Görünürlük:')), false);
  // advance istenmediyse plan ve uyari yok
  run('item:update', { id: secret.id, patch: { visibility: { mode: 'admin' } } });
  assert.equal(sim(seen, secret, { advance: false }).notes.some((n) => n.tr.startsWith('Görünürlük:')), false);
  // cok yuruyus: ilk ucu adlariyla, kalani sayiyla
  const rows = Array.from({ length: 5 }, (_, i) => ({ itemId: `a${i}`, targetId: 'b', viewers: ['p1'] }));
  const [many] = adv.exposureNotes(rows, (id) => id, () => 'Taraf');
  assert.ok(many.tr.includes('(ve 2 yürüyüş daha)') && many.en.includes('(and 2 more marches)'), many.tr);
  assert.deepEqual(adv.exposureNotes([], (id) => id, (id) => id), []);
  assert.deepEqual(adv.advanceExposure(null, {}), []);
  assert.deepEqual(adv.advanceExposure([{ itemId: 'yok', targetId: 'yok2' }], { items: s.items, layers: s.layers, profiles: s.profiles }), []);
});

// ================================================================ M-8: geri alinan acilis ikonu katmanina geri baglar

test('M-8: intel:conceal katmandan miras alan ikonu yeniden "inherit" yapar; elle verilen gorunurluk ve eski kayit korunur', () => {
  const { s, run, hidden, fa, fb, base, mk, profiles } = setup();
  const { da, da2, db } = profiles();
  const visOf = (id) => itemOf(s, id).visibility;
  // 1. katmani "yalniz Kriz Masasi", ikon miras aliyor: ac, geri al -> yine miras
  assert.equal(visOf(base.id).mode, 'inherit');
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  assert.equal(visOf(base.id).mode, 'custom');
  assert.equal(itemOf(s, base.id).intelInherit, true);
  for (const p of [da, da2]) {
    const v = seenBy(s, p, base.id);
    assert.ok(v && !('intelInherit' in v), 'bayrak delegeye gitmez');
  }
  run('intel:conceal', { itemId: base.id });
  assert.equal(visOf(base.id).mode, 'inherit', 'ikon yeniden katmanini izler');
  assert.equal('intelInherit' in itemOf(s, base.id), false);
  // katman sonradan Kizil tarafina acilirsa ikon da acilir (eskiden "yalniz Kriz Masasi" olarak takili kaliyordu)
  run('layer:update', { id: hidden.id, patch: { visibility: { mode: 'custom', allowedProfiles: [db.id] } } });
  assert.ok(seenBy(s, db, base.id));
  assert.equal(seenBy(s, da, base.id), null);
  // 2. katman ozel [db]: ac, geri al -> miras; katman degisince eski taraf artik gormez
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  assert.deepEqual([visOf(base.id).mode, visOf(base.id).allowedProfiles.includes(db.id)], ['custom', true]);
  run('intel:conceal', { itemId: base.id, factionId: fa.id });
  assert.equal(visOf(base.id).mode, 'inherit');
  run('layer:update', { id: hidden.id, patch: { visibility: { mode: 'custom', allowedProfiles: [da2.id] } } });
  assert.equal(seenBy(s, db, base.id), null, 'ikon katmani izler: eski taraf gormez');
  assert.ok(seenBy(s, da2, base.id));
  // 3. iki faction'a acik, biri geri alindi: ikon ozel kalir (oteki acilis suruyor), ikincisi de alininca miras
  run('layer:update', { id: hidden.id, patch: { visibility: { mode: 'admin' } } });
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id });
  assert.equal(visOf(base.id).mode, 'custom');
  assert.equal(itemOf(s, base.id).intelInherit, true);
  run('intel:conceal', { itemId: base.id, factionId: fb.id });
  assert.equal(visOf(base.id).mode, 'inherit');
  // 4. acilistan sonra gorunurluk elle degistirildi (katmandan farkli): elle verilen deger korunur, ikon daha gorunur olmaz
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  const cur = visOf(base.id);
  run('item:update', { id: base.id, patch: { visibility: { mode: 'custom', allowedProfiles: [...cur.allowedProfiles, db.id], allowedGroups: cur.allowedGroups } } });
  run('intel:conceal', { itemId: base.id });
  assert.deepEqual([visOf(base.id).mode, visOf(base.id).allowedProfiles], ['custom', [db.id]]);
  // 5. acikca "yalniz Kriz Masasi" verilmis ikon miras kipine DONMEZ (katman sonradan acilirsa sizmasin)
  const own = mk({ title: 'Kendi ayarı', factionId: fb.id, forces: itemOf(s, base.id).forces, visibility: { mode: 'admin' } });
  run('intel:reveal', { itemId: own.id, factionId: fa.id });
  assert.equal('intelInherit' in itemOf(s, own.id), false);
  run('intel:conceal', { itemId: own.id });
  assert.equal(visOf(own.id).mode, 'admin');
  run('layer:update', { id: hidden.id, patch: { visibility: { mode: 'public' } } });
  assert.equal(seenBy(s, da, own.id), null);
  // 6. butun taraflar zaten izinliyse acilis ikonun kipini degistirmez
  run('layer:update', { id: hidden.id, patch: { visibility: { mode: 'custom', allowedProfiles: [db.id] } } });
  const inh = mk({ title: 'Mirasçı', factionId: fa.id, forces: itemOf(s, base.id).forces });
  const res = run('intel:reveal', { itemId: inh.id, factionId: fb.id });
  assert.equal(res.readOnly, true, 'Kizil tarafi katmandan zaten goruyor: degisiklik yok');
  assert.equal(visOf(inh.id).mode, 'inherit');
  // 7. bayragi olmayan eski kayit bugunku gibi (ozel kalir); kopya bayragi tasimaz
  const legacy = mk({ title: 'Eski', factionId: fb.id, forces: itemOf(s, base.id).forces });
  run('intel:reveal', { itemId: legacy.id, factionId: fa.id });
  const i = s.items.findIndex((x) => x.id === legacy.id);
  const { intelInherit, ...rest } = s.items[i];
  assert.equal(intelInherit, true);
  s.items[i] = rest;
  run('intel:conceal', { itemId: legacy.id });
  assert.equal(visOf(legacy.id).mode, 'custom');
});

// ================================================================ gorsel deposu (GV-7, GV-10, GV-6 saf kismi)

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}
// Gercek, acilabilir PNG (deneme gorseli burada uretilir; ag ve dis dosya yok)
function png(w = 8, h = 6, seed = 1) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (w * 3 + 1) + 1 + x * 3] = (x * 31 + y * 7 + seed * 17) & 255;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))]);
}
const SID = 's_duzeltme01';

test('GV-7: dosya adi kesilirken emoji yarim kalmaz; indirme basligi bozuk adla da kurulur', () => {
  const grin = String.fromCodePoint(0x1f600);
  const name = `${'x'.repeat(115)}${grin}yy.png`;
  const out = mediaFileName(name, 'image/png');
  assert.ok(out.length <= MEDIA_NAME_MAX, String(out.length));
  assert.equal(out.isWellFormed(), true, 'yarim vekil birim yok');
  assert.doesNotThrow(() => encodeURIComponent(out));
  assert.ok(out.endsWith('.png') && out.startsWith('x'.repeat(115)));
  // kesim emojinin tam ortasina gelmeyen adlar degismez
  assert.equal(mediaFileName(`rapor ${grin}.png`, 'image/png'), `rapor ${grin}.png`);
  assert.equal(mediaFileName('a'.repeat(300), 'image/jpeg').length, MEDIA_NAME_MAX);
  // eski kayitta kalmis bozuk ad (yarim birimle biten) indirmeyi dusurmez
  const broken = `${'x'.repeat(115)}\ud83d.png`;
  let header = '';
  assert.doesNotThrow(() => { header = contentDisposition(broken, true); });
  assert.match(header, /^attachment; filename="x{115}_?\.png"; filename\*=UTF-8''x{115}\.png$/);
  assert.equal(contentDisposition('\ud83d', true).startsWith('attachment; filename="'), true);
  assert.equal(contentDisposition(`harita ${grin}.png`, true).includes("filename*=UTF-8''harita%20%F0%9F%98%80.png"), true, 'tam emoji korunur');
});

test('GV-10 ve GV-6 (depo): eszamanli iki kucuk gorunumden biri yazilir; silinmeye baslanan gorsel "yok" sayilir', async () => {
  const dir = tmp();
  try {
    const store = createMediaStore(dir);
    const head = await store.write(SID, store.newId(), png(40, 30, 2), { name: 'a.png' });
    const before = (await store.usage(SID)).bytes;
    const small = png(4, 3, 9);
    const results = await Promise.allSettled([store.writePreview(SID, head.id, small), store.writePreview(SID, head.id, small)]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'EEXIST');
    assert.equal((await store.usage(SID)).bytes, before + small.length, 'sayac bir kez artar');
    await assert.rejects(store.writePreview(SID, head.id, small), (e) => e.code === 'EEXIST', 'sonraki istek de reddedilir');
    // silme: isaret ilk await'ten once konur; o andan sonra stat "yok" der, kucuk gorunum yazilamaz
    assert.equal(store.removedRecently(SID, head.id), false);
    const other = await store.write(SID, store.newId(), png(10, 10, 3), { name: 'b.png' });
    const pending = store.remove(SID, [head.id]);
    assert.equal(store.removedRecently(SID, head.id), true, 'senkron adimda isaretlendi');
    assert.deepEqual(await store.stat(SID, [head.id, other.id]), { [other.id]: (await store.stat(SID, [other.id]))[other.id] });
    assert.equal(await pending, 1);
    assert.equal(store.removedRecently(SID, other.id), false);
    assert.equal(store.removedRecently('s_baska00001', head.id), false, 'isaret komiteye ozel');
    // kilit yokken hicbir sey silinmez ve isaretlenmez
    const locked = createMediaStore(dir, { canWrite: () => false });
    assert.equal(await locked.remove(SID, [other.id]), 0);
    assert.equal(locked.removedRecently(SID, other.id), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ================================================================ canli sunucu (GV-4, GV-5, GV-6, GV-8)

const ADMIN_PW = 'duzeltme-sifre-26';
const DELEGE_PW = 'delege-sifre-26';

async function withServer(opts, fn) {
  const dataDir = tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base, srv, dataDir,
    async http(method, url, body, { token } = {}) {
      const h = { Accept: 'application/json' };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      if (token) h.Authorization = `Bearer ${token}`;
      const res = await netFetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text, headers: res.headers };
    },
    async upload(sid, token, buf, { type = 'image/png', name = 'foto.png', of = '', headers = {} } = {}) {
      const h = { 'Content-Type': type, 'X-Nomos-Media-Name': encodeURIComponent(name), 'X-Nomos-Media-Size': '8,6', Authorization: `Bearer ${token}`, ...headers };
      if (of) h['X-Nomos-Media-Of'] = of;
      const res = await netFetch(`${base}/api/sessions/${sid}/media`, { method: 'POST', headers: h, body: buf });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text, headers: res.headers };
    },
    async media(sid, mid, token, query = '') {
      const res = await netFetch(`${base}/api/sessions/${sid}/media/${mid}${query}`, { headers: { Authorization: `Bearer ${token}` } });
      const buf = Buffer.from(await res.arrayBuffer());
      return { status: res.status, buf, headers: res.headers, text: buf.toString('utf8') };
    },
    connect(token) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
        socks.push(sock);
        const c = { sock, msgs: [] };
        sock.onAny((event, data) => c.msgs.push({ event, data }));
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        c.ok = async (kind, payload) => {
          const r = await c.op(kind, payload);
          assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
          return r.data;
        };
        c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
        c.patches = () => c.msgs.filter((m) => m.event === 'patch').map((m) => m.data);
        sock.once('state', () => resolve(c));
        sock.once('connect_error', reject);
      });
    },
  };
  try {
    await fn(api);
  } finally {
    for (const sock of socks) { sock.removeAllListeners(); sock.disconnect(); }
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function committee(api, name = 'Düzeltme Komitesi') {
  const created = await api.http('POST', '/api/sessions', { name, adminUsername: 'masa', adminPassword: ADMIN_PW });
  assert.equal(created.status, 201, created.text);
  const { sessionId: sid, code, token: adminToken } = created.data;
  const admin = await api.connect(adminToken);
  return { sid, code, admin, adminToken };
}

// Ham baglanti: basliklari ve govdenin bir kismini gonderir, sonra susar. Doner: { text(): gelen yanit, closed, end() }
function stalledUpload(api, sid, token, { declared = 4000, sent = 64 } = {}) {
  const { port } = new URL(api.base);
  const sock = net.connect(Number(port), '127.0.0.1');
  const state = { chunks: [], closed: false };
  sock.on('data', (d) => state.chunks.push(d));
  sock.on('close', () => { state.closed = true; });
  sock.on('error', () => { state.closed = true; });
  sock.write([
    `POST /api/sessions/${sid}/media HTTP/1.1`, `Host: 127.0.0.1:${port}`, `Authorization: Bearer ${token}`,
    'Content-Type: image/png', `Content-Length: ${declared}`, 'X-Nomos-Media-Size: 8,6', '', '',
  ].join('\r\n'));
  sock.write(png(8, 6, 1).subarray(0, sent));
  return { text: () => Buffer.concat(state.chunks).toString('latin1'), get closed() { return state.closed; }, end: () => sock.destroy() };
}
const until = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await fn()) return true; await wait(20); }
  return false;
};

test('GV-4: sikistirilmis govde 415 alir (butce ve komite tavani dolanilamaz); bilinmeyen kodlama 500 degil', async () => {
  const big = Buffer.concat([png(8, 6, 1), Buffer.alloc(200 * 1024, 0)]); // sifirla doldurulmus: gzip ile cok kuculur
  const packed = zlib.gzipSync(big);
  assert.ok(packed.length < 2000 && big.length > 200000);
  await withServer({ limits: { mediaIpBytesPerHour: 600 * 1024, mediaTotalBytes: 500 * 1024 } }, async (api) => {
    const c = await committee(api);
    const used0 = await api.srv.db.media.usage(c.sid);
    for (const enc of ['gzip', 'deflate', 'br', 'zstd-yok', 'GZIP']) {
      const r = await api.upload(c.sid, c.adminToken, packed, { headers: { 'Content-Encoding': enc } });
      assert.equal(r.status, 415, `${enc}: ${r.text}`);
      assert.ok(r.data && r.data.error.includes('Sıkıştırılmış gövde') && r.data.errorEn.includes('compressed body'), r.text);
    }
    assert.deepEqual(await api.srv.db.media.usage(c.sid), used0, 'hicbir sey yazilmadi');
    // sikistirilmamis ayni govde butceden duser: ikincisi sigmaz (butce Content-Length ile ayni seyi sayar)
    assert.equal((await api.upload(c.sid, c.adminToken, big)).status, 201);
    assert.equal((await api.upload(c.sid, c.adminToken, big, { headers: { 'Content-Encoding': 'identity' } })).status, 201);
    const third = await api.upload(c.sid, c.adminToken, big);
    assert.ok(third.status === 429 || third.status === 507, `${third.status}`);
    assert.ok((await api.srv.db.media.usage(c.sid)).bytes <= 500 * 1024, 'komite tavani asilmadi');
  });
  assert.match(read('server/routes.js'), /express\.raw\(\{ type: \(\) => true, limit: max, inflate: false \}\)/);
});

test('GV-5: askida birakilan yukleme zaman asimiyla kesilir ve yuvasi bosalir; bir komite otekileri kilitleyemez', async () => {
  // 1. bosta kalma suresi: yuva tek, baglanti susunca 408 + kapanis, sonra yukleme yeniden calisir
  await withServer({ limits: { mediaParallel: 1, mediaParallelPerSession: 1, mediaIdleMs: 250 } }, async (api) => {
    const c = await committee(api);
    await api.srv.db.media.usage(c.sid); // sayim hazir: askidaki istek yuvayi hemen alir
    const hang = stalledUpload(api, c.sid, c.adminToken);
    await wait(80);
    assert.equal((await api.upload(c.sid, c.adminToken, png())).status, 503, 'yuva doluyken 503');
    const cut = await until(() => hang.closed, 4000);
    hang.end(); // test dusse de sunucu kapanabilsin (acik baglanti srv.close'u bekletir)
    assert.ok(cut, 'askidaki baglanti sunucu tarafindan kapatildi');
    assert.match(hang.text(), /^HTTP\/1\.1 408 /);
    assert.ok(hang.text().includes('zaman aşımına') || hang.text().includes('timed out'), hang.text());
    const ok = await api.upload(c.sid, c.adminToken, png());
    assert.equal(ok.status, 201, ok.text);
    assert.equal(fs.readdirSync(path.join(api.dataDir, 'media', c.sid)).some((n) => n.endsWith('.tmp')), false);
    // govdesi akan yavas ama canli yukleme kesilmez: 3 parca, aralari sureden kisa
    const body = png(30, 30, 5);
    const { port } = new URL(api.base);
    const reply = await new Promise((resolve, reject) => {
      const sock = net.connect(Number(port), '127.0.0.1');
      const chunks = [];
      sock.on('data', (d) => { chunks.push(d); if (Buffer.concat(chunks).includes('\r\n\r\n')) { resolve(Buffer.concat(chunks).toString('latin1')); sock.destroy(); } });
      sock.on('error', reject);
      sock.write([
        `POST /api/sessions/${c.sid}/media HTTP/1.1`, `Host: 127.0.0.1:${port}`, `Authorization: Bearer ${c.adminToken}`,
        'Content-Type: image/png', `Content-Length: ${body.length}`, 'Connection: close', '', '',
      ].join('\r\n'));
      const third = Math.ceil(body.length / 3);
      (async () => {
        for (let i = 0; i < 3; i++) { sock.write(body.subarray(i * third, (i + 1) * third)); await wait(150); }
      })();
    });
    assert.match(reply, /^HTTP\/1\.1 201 /, 'aralikli ama suren yukleme tamamlanir');
  });
  // 2. komite basina yuva: A komitesi kendi yuvasini doldurur, B komitesi yukleyebilir
  await withServer({ limits: { mediaParallel: 3, mediaParallelPerSession: 1, mediaIdleMs: 5000 } }, async (api) => {
    const a = await committee(api, 'A Komitesi');
    const b = await committee(api, 'B Komitesi');
    await api.srv.db.media.usage(a.sid);
    const hang = stalledUpload(api, a.sid, a.adminToken);
    try {
      await wait(200); // askidaki istek yuvasini alsin (ilk kullanimda komitenin gorsel sayimi beklenir)
      assert.equal((await api.upload(a.sid, a.adminToken, png())).status, 503, 'A kendi yuvasini doldurdu');
      assert.equal(hang.text(), '', 'askidaki istek yanit almadi (yuvayi o tutuyor)');
      const other = await api.upload(b.sid, b.adminToken, png());
      assert.equal(other.status, 201, `B komitesi etkilenmez: ${other.text}`);
    } finally {
      hang.end();
    }
    assert.ok(await until(async () => (await api.upload(a.sid, a.adminToken, png(9, 9, 2))).status === 201, 3000), 'baglanti kopunca yuva geri verilir');
  });
});

test('GV-6: "Kaldir" ile "Yayinla" yarisi: silinen (ya da silinmek uzere olan) gorsel bultene baglanamaz', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api);
    const store = api.srv.db.media;
    const del = (mid) => api.http('DELETE', `/api/sessions/${c.sid}/media/${mid}`, undefined, { token: c.adminToken });
    const up = async (seed) => {
      const r = await api.upload(c.sid, c.adminToken, png(12, 12, seed));
      assert.equal(r.status, 201, r.text);
      return r.data.media;
    };
    const bulletinsOf = () => (api.srv.db.get(c.sid).bulletins || []);
    // (a) on adim dosyayi okudu, yayin uygulanmadan once DELETE geldi ve dosyayi sildi
    const m1 = await up(1);
    const realStat = store.stat;
    let hooked = null;
    store.stat = async (sid, ids) => {
      const out = await realStat(sid, ids);
      if (ids.includes(m1.id) && !hooked) hooked = await del(m1.id);
      return out;
    };
    const r1 = await c.admin.op('bulletin:add', { text: 'yaris a', visibility: { mode: 'public' }, media: [m1.id] });
    store.stat = realStat;
    assert.equal(hooked.status, 200, hooked.text);
    assert.equal(hooked.data.removed, 1);
    assert.equal(r1.ok, false, 'yayin reddedilir');
    assert.ok(/Görsel bulunamadı/.test(r1.error) && /not found/i.test(r1.errorEn), `${r1.error} / ${r1.errorEn}`);
    assert.equal(bulletinsOf().some((b) => (b.media || []).some((m) => m.id === m1.id)), false, 'bulten silinmis gorsele baglanmadi');
    // (b) DELETE "bagli degil" denetimini gecti, dosyayi silmeden once yayin geldi
    const m2 = await up(2);
    const realRemove = store.remove;
    let raced = null;
    store.remove = (sid, ids) => {
      const pending = realRemove(sid, ids); // isaret senkron konur
      if (!ids.includes(m2.id) || raced) return pending;
      raced = c.admin.op('bulletin:add', { text: 'yaris b', visibility: { mode: 'public' }, media: [m2.id] });
      return raced.then(() => pending);
    };
    const d2 = await del(m2.id);
    store.remove = realRemove;
    const r2 = await raced;
    assert.equal(d2.status, 200, d2.text);
    assert.equal(r2.ok, false, `yayin reddedilir: ${JSON.stringify(r2)}`);
    assert.equal(bulletinsOf().some((b) => (b.media || []).some((m) => m.id === m2.id)), false);
    assert.equal((await api.media(c.sid, m2.id, c.adminToken)).status, 404);
    // (c) yayin once uygulandiysa DELETE 409 alir, gorsel durur
    const m3 = await up(3);
    await c.admin.ok('bulletin:add', { text: 'once yayin', visibility: { mode: 'public' }, media: [m3.id] });
    assert.equal((await del(m3.id)).status, 409);
    assert.equal((await api.media(c.sid, m3.id, c.adminToken)).status, 200);
    // (d) ayni anda gonderilen 12 cift: hicbirinde hem silme hem yayin basarili olmaz (ya da dosya durur)
    for (let i = 0; i < 12; i++) {
      const m = await up(10 + i);
      const [pub, gone] = await Promise.all([c.admin.op('bulletin:add', { text: `yaris ${i}`, visibility: { mode: 'public' }, media: [m.id] }), del(m.id)]);
      const fileOk = (await api.media(c.sid, m.id, c.adminToken)).status === 200;
      assert.equal(pub.ok === true && !fileOk, false, `deneme ${i}: yayinlanan bultenin gorseli yok (DELETE ${gone.status})`);
      assert.equal(pub.ok === true, fileOk, `deneme ${i}: yayin ve dosya tutarli`);
    }
  });
});

test('GV-8: gizli aciklama duzenlenince ikonu yalniz istihbaratla goren delegeye yama gitmez (updatedAt yan kanali)', async () => {
  await withServer({}, async (api) => {
    const c = await committee(api);
    const { admin } = c;
    const mkProfile = async (username) => (await admin.ok('profile:create', { username, password: DELEGE_PW, role: 'delegate' })).profile;
    const pa = await mkProfile('dela');
    const pb = await mkProfile('delb');
    const login = async (username) => (await api.http('POST', '/api/login', { code: c.code, username, password: DELEGE_PW })).data.token;
    const hidden = (await admin.ok('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    const fa = (await admin.ok('faction:create', { faction: { name: 'Mavi' } })).faction;
    const fb = (await admin.ok('faction:create', { faction: { name: 'Kızıl' } })).faction;
    await admin.ok('faction:update', { id: fa.id, patch: { parties: { profiles: [pa.id], groups: [] } } });
    const inf = (await admin.ok('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } })).unitType;
    const item = (await admin.ok('item:create', { item: {
      type: 'marker', layerId: hidden.id, title: 'Kızıl Üs', factionId: fb.id, geometry: pt(), forces: [{ typeId: inf.id, count: 300 }],
      description: 'ilk not', visibility: { mode: 'custom', allowedProfiles: [pb.id] },
    } })).item;
    await admin.ok('intel:reveal', { itemId: item.id, factionId: fa.id, notes: false });
    const da = await api.connect(await login('dela')); // ikonu yalniz istihbaratla gorur
    const db = await api.connect(await login('delb')); // ikonu ozel gorunurlukle gorur
    const mine = (cl) => cl.state().items.find((x) => x.id === item.id);
    assert.equal(mine(da).description, '');
    assert.equal(mine(db).description, 'ilk not');
    const stamp0 = mine(da).updatedAt;
    const touched = (cl) => cl.patches().filter((p) => JSON.stringify(p).includes(item.id));
    // Kriz Masasi gizli alanlari duzenler: aciklama ve gorsel
    await admin.ok('item:update', { id: item.id, patch: { description: 'MASA NOTU: guncellendi' } });
    await admin.ok('item:update', { id: item.id, patch: { imageUrl: 'https://example.invalid/gizli.png' } });
    assert.ok(await until(() => touched(db).length >= 2), 'aciklamayi goren taraf yamayi alir');
    await wait(150);
    assert.equal(touched(da).length, 0, `istihbaratla goren tarafa yama gitmez: ${JSON.stringify(touched(da))}`);
    assert.equal(da.patches().length, 0, 'rev artisi da gitmez');
    assert.equal(JSON.stringify(da.msgs).includes('MASA NOTU'), false);
    // gorebildigi bir alan degisince yama gider ve updatedAt o zaman guncellenir
    await admin.ok('item:update', { id: item.id, patch: { title: 'Kızıl Üs (taşındı)' } });
    assert.ok(await until(() => touched(da).length === 1));
    const got = touched(da)[0].items.upsert.find((x) => x.id === item.id);
    assert.equal(got.title, 'Kızıl Üs (taşındı)');
    assert.equal(got.description, '');
    assert.ok(got.updatedAt > stamp0);
    // taze baglanti: ayni gorunum, gizli alan yok
    const fresh = await api.connect(await login('dela'));
    assert.equal(mine(fresh).description, '');
    assert.equal(mine(fresh).imageUrl, '');
  });
});

// ================================================================ M-10: mutasyonla bulunan test bosluklari

test('M-10 (IS-8, IS-10): yalniz dost faction\'in sensoru paylasilir, tarafsizinki degil; esit sansta kendi sensoru yazilir', () => {
  const icard = (id, category, scores = {}) => ({ id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null });
  const types = [icard('rad', 'radar', { detection: 50 }), icard('inf', 'infantry')];
  const icon = (id, factionId, km, spec) => ({
    id, type: 'marker', factionId, geometry: { type: 'Point', coordinates: [km / KM, 0] }, forces: Object.entries(spec).map(([typeId, count]) => ({ typeId, count })),
  });
  const factions = [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }, { id: 'f4' }];
  const relations = { 'f1|f4': 'hostile', 'f1|f2': 'ally' }; // f1-f3 tarafsiz
  const scan = (items, options) => intel.scanReport({ items, unitTypes: types, factions, relations, options }).detections.filter((x) => x.factionId === 'f1');
  // f1'in sensoru yok. Dost f2'nin radari x1'i, tarafsiz f3'un radari x2'yi goruyor
  const items = [
    icon('own', 'f1', 0, { inf: 100 }), icon('ally', 'f2', 500, { rad: 1 }), icon('neut', 'f3', 900, { rad: 1 }),
    icon('x1', 'f4', 520, { inf: 100 }), icon('x2', 'f4', 920, { inf: 100 }),
  ];
  const shared = scan(items, { allies: true });
  assert.deepEqual(shared.map((x) => [x.itemId, x.by, x.via]), [['x1', 'ally', 'f2']], 'dostun gordugu gelir, tarafsizin gordugu gelmez');
  assert.deepEqual(scan(items, {}), [], 'secenek kapaliyken dostun sensoru da sayilmaz');
  // ikisi de ayni sansla goruyor, dostun radari daha yakin: satira kendi sensoru yazilir (via yok)
  const both = [icon('own', 'f1', 0, { rad: 1 }), icon('ally', 'f2', 90, { rad: 1 }), icon('x1', 'f4', 100, { inf: 100 })];
  const [hit] = scan(both, { allies: true });
  assert.equal(hit.by, 'own');
  assert.equal('via' in hit, false);
  assert.equal(hit.km, 100);
});

test('M-10 (KB-2): taraf gozuyle bak kipinde yonetici sekmeleri gizli ve acilamaz (davranis, kaynak metni degil)', async () => {
  const shell = await import('../../public/js/shell.js');
  const store = (admin, viewing) => ({ isAdmin: () => admin, isViewingAs: () => viewing });
  const TABS = [{ key: 'layers', admin: false }, { key: 'updates', admin: false }, { key: 'profiles', admin: true }, { key: 'war', admin: true }, { key: 'log', admin: true }];
  const allowed = (st) => TABS.filter((tab) => shell.leftTabAllowed(tab, shell.tabViewerOf(st))).map((tab) => tab.key);
  assert.deepEqual(shell.tabViewerOf(store(true, true)), { admin: true, viewing: true });
  assert.deepEqual(allowed(store(true, false)), ['layers', 'updates', 'profiles', 'war', 'log']);
  assert.deepEqual(allowed(store(true, true)), ['layers', 'updates'], 'kipte yalniz Harita ve Gelismeler');
  assert.deepEqual(allowed(store(false, false)), ['layers', 'updates'], 'delege');
  assert.deepEqual(shell.tabViewerOf(null), { admin: false, viewing: false });
  const main = read('public/js/main-app.js');
  assert.match(main, /const tabViewer = \(\) => tabViewerOf\(store\);/, 'main.js ayni yardimciyi kullanir');
  assert.match(main, /if \(pane\) pane\.hidden = !on \|\| !leftTabAllowed\(tab, tabViewer\(\)\);/);
  assert.match(main, /if \(!leftTabAllowed\(def, tabViewer\(\)\)\) return;/);
});

// ================================================================ istemci (bu bolum dosyanin SONUNDA durur)
// Istemci modulleri window, localStorage ve sahte fetch ister; canli sunucu testleri (gercek fetch) bundan once kosar.

let clientMods = null;
async function client() {
  if (clientMods) return clientMods;
  const memory = new Map([['nomos.lang', 'tr']]);
  globalThis.localStorage = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => { memory.set(k, String(v)); },
    removeItem: (k) => { memory.delete(k); },
  };
  globalThis.window = globalThis;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const i18n = await import('../../shared/i18n.js');
  const { store } = await import('../../public/js/store.js');
  const battle = await import('../../public/js/battle.js');
  const inLang = (lang, fn) => {
    const prev = i18n.getLang();
    i18n.setLang(lang, { reload: false });
    try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
  };
  clientMods = { i18n, store, battle, inLang };
  return clientMods;
}

test('GV-2 (istemci): catisma penceresi gizli hedefe yuruyusu simule etmeden once uyarir; ihtiyat onizlemede de capa olmaz', async () => {
  const { store, battle, inLang } = await client();
  const mk = (id, title, layerId, km, extra = {}) => ({
    id, type: 'marker', title, layerId, factionId: id[0] === 'a' ? 'f_a' : 'f_b', geometry: { type: 'Point', coordinates: [km / KM, 0] },
    forces: [{ typeId: 'inf', count: 800 }], visibility: { mode: 'inherit' }, ...extra,
  });
  const saved = { ...store.raw };
  try {
    store.raw.unitTypes = [card('inf', 'infantry', { name: 'Piyade', rangeKm: 1 })];
    store.raw.factions = [{ id: 'f_a', name: 'Kuzey' }, { id: 'f_b', name: 'Güney' }];
    store.raw.layers = [{ id: 'l_open', name: 'Açık', visibility: { mode: 'public' } }, { id: 'l_hid', name: 'Gizli', visibility: { mode: 'admin' } }];
    store.raw.profiles = [
      { id: 'p_admin', role: 'admin', username: 'masa', displayName: 'Kriz Masası' },
      { id: 'p_a', role: 'delegate', username: 'kabinea', displayName: 'Kabine A', groupIds: [] },
      { id: 'p_o', role: 'observer', username: 'gozcu', displayName: '', groupIds: [] },
    ];
    store.raw.items = [mk('a1', 'ACIK Kesif Taburu', 'l_open', 0), mk('b1', 'B Ordusu', 'l_hid', 25), mk('b2', 'B Ihtiyat', 'l_hid', 43)];
    const st = (extra = {}) => ({ a: new Set(['a1']), b: new Set(['b1']), postureA: 'attack', postureB: 'defend', advance: true, reserve: { a: new Set(), b: new Set() }, ...extra });
    const on = st();
    on.outlook = battle.battleOutlook(on);
    const tr = inLang('tr', () => battle.advanceAdvice(on));
    assert.deepEqual(tr.map((x) => x.tone), ['info', 'warn']);
    assert.ok(tr[1].text.startsWith('Görünürlük: ACIK Kesif Taburu ikonunu Kabine A, gozcu görüyor ama hedefi B Ordusu ikonunu görmüyor.'), tr[1].text);
    assert.ok(tr[1].text.includes('ikonun yeni yeri hedefin konumunu ele verir'));
    const en = inLang('en', () => battle.advanceAdvice(on));
    assert.ok(en[1].text.startsWith('Visibility: Kabine A, gozcu can see ACIK Kesif Taburu but not its target B Ordusu.'), en[1].text);
    // hedef herkese aciksa ya da kutu kapaliysa uyari yok
    store.raw.items[1].layerId = 'l_open';
    const open = st();
    open.outlook = battle.battleOutlook(open);
    assert.deepEqual(battle.advanceAdvice(open).map((x) => x.tone), ['info']);
    store.raw.items[1].layerId = 'l_hid';
    const off = st({ advance: false });
    off.outlook = battle.battleOutlook(off);
    assert.equal(battle.advanceAdvice(off).some((x) => x.text.startsWith('Görünürlük')), false);
    // M-1: onizleme ihtiyat ikonunu capa secmez (sunucuyla ayni plan)
    store.raw.items[0].geometry.coordinates = [60 / KM, 0]; // a1 ihtiyata (43 km) daha yakin
    const res = st({ b: new Set(['b1', 'b2']), reserve: { a: new Set(), b: new Set(['b2']) } });
    res.outlook = battle.battleOutlook(res);
    assert.equal(res.outlook.plan.moves[0].targetId, 'b1');
    const noRes = st({ b: new Set(['b1', 'b2']) });
    noRes.outlook = battle.battleOutlook(noRes);
    assert.equal(noRes.outlook.plan.moves[0].targetId, 'b2', 'ihtiyat isaretli degilken en yakin ikon capa');
    assert.deepEqual(battle.advanceUnit(store.raw.items[2], true).reserve, true);
    assert.equal('reserve' in battle.advanceUnit(store.raw.items[2]), false);
  } finally {
    Object.assign(store.raw, { unitTypes: saved.unitTypes || [], factions: saved.factions || [], layers: saved.layers || [], profiles: saved.profiles || [], items: saved.items || [] });
  }
});

test('A-10: toplu taraf eklemede listede iki kez gecen ad "zaten var" degil "iki kez geciyor" der (iki dilli)', async () => {
  const { store, inLang } = await client();
  const src = read('public/js/panels/profiles.js');
  assert.match(src, /const listed = new Map\(\);/);
  assert.match(src, /bu listede iki kez geçiyor \(ilk kez satır \{m\}\)', 'Line \{n\}: "\{u\}" appears twice in this list \(first on line \{m\}\)'/);
  let profiles = null;
  try { profiles = await import('../../public/js/panels/profiles.js'); } catch { profiles = null; }
  if (!profiles || typeof profiles.parseBulk !== 'function') return; // panel modulu DOM isterse kaynak denetimi yeter
  const saved = store.raw.profiles;
  try {
    store.raw.profiles = [{ id: 'p_1', username: 'mevcut', role: 'delegate' }];
    const text = 'deneme_bir:sifre-1234:Deneme Bir\nmevcut:sifre-1234:Var Olan\n\ndeneme_bir:sifre-9999:Yinelenen';
    const tr = inLang('tr', () => profiles.parseBulk(text));
    assert.equal(tr.rows.length, 1);
    assert.deepEqual(tr.errors, ['Satır 2: "mevcut" zaten var', 'Satır 4: "deneme_bir" bu listede iki kez geçiyor (ilk kez satır 1)']);
    const en = inLang('en', () => profiles.parseBulk(text));
    assert.deepEqual(en.errors, ['Line 2: "mevcut" already exists', 'Line 4: "deneme_bir" appears twice in this list (first on line 1)']);
  } finally {
    store.raw.profiles = saved;
  }
});

test('istemci kaynak: A-3 yayin surerken gorsel listesi kilitli; A-9, A-11, A-13, G-7 duzeltmeleri; metinlerde uzun tire yok', () => {
  const upd = read('public/js/panels/updates.js');
  assert.match(upd, /let submitting = false;/);
  // SPEC-v16 6 (K-8): submit() ilk satirda hazir guncelleme dalina ayrilir; o dal da ayni kilidi tasir (submitPrepared)
  assert.match(upd, /async function submit\(\) \{\n(?:  \/\/[^\n]*\n)*  if \(draft\.preparedId\) return submitPrepared\(\);\n  if \(submitting\) return;/);
  assert.match(upd, /async function submitPrepared\(\) \{\n  if \(submitting \|\| !draft\.preparedId\) return;/);
  assert.match(upd, /submitting = true;\n  renderAttachments\(\);[^\n]*\n  try \{/);
  assert.match(upd, /\} finally \{\n    submitting = false;/);
  assert.match(upd, /function removeAttachment\(item\) \{\n  if \(submitting\) return;/);
  assert.match(upd, /function resetDraft\(\) \{\n  if \(submitting\) return;/);
  assert.match(upd, /if \(!canWrite\(\) \|\| !mediaHost \|\| submitting\) return;/);
  assert.match(upd, /if \(!canWrite\(\) \|\| !textArea \|\| submitting\) return;/);
  assert.match(upd, /type: 'button', disabled: submitting, title: t\('Kaldır', 'Remove'\)/);
  // A-9: davet bilgi satirinin ikinci cumlesi telefonda gizli
  assert.match(read('public/js/main-app.js'), /el\('span\.invite-notice-hint', \{\}, hint\)/);
  assert.match(read('public/css/base.css'), /@media \(max-width: 720px\) \{ \.invite-notice-hint \{ display: none; \} \}/);
  // A-11: altlik secenekleri ok tuslariyla gezilir
  assert.match(read('public/js/map.js'), /b\.classList\.contains\('menu-item'\) \|\| b\.classList\.contains\('basemap-opt'\)/);
  // A-13: telefonda kuvvet listeleri kendi icinde kaymaz; pencere govdesinin kaydirmasi yeniden cizimde korunur
  assert.match(read('public/css/war.css'), /@media \(max-width: 720px\) \{[^}]*\}\s*\/\* inceleme A-13[^*]*\*\/\s*\.bat-list \{ max-height: none; overflow: visible; \}/);
  const battle = read('public/js/battle.js');
  assert.match(battle, /const pane = typeof cols\.closest === 'function' \? cols\.closest\('\.modal-body'\) : null;/);
  assert.match(battle, /if \(pane\) pane\.scrollTop = paneTop;/);
  // G-7 (SPEC-v36 6.6): Savas'taki "Taraf ekle" Taraflar sekmesine gider ve oradaki pencereyi acar; odak yeni kartta kalir
  const war = read('public/js/panels/war.js');
  assert.match(war, /store\.emit\('openLeftTab', 'profiles'\);\n  const \{ openPartyDialog \} = await import\('\.\/party-dialog\.js'\);\n  await openPartyDialog\(\);/);
  // proje kurali: duzyazida ve arayuz metninde uzun tire yok
  for (const rel of ['shared/advance.js', 'public/js/itemcopy.js', 'server/media.js', 'public/js/panels/updates.js', 'test/v11-duzeltme.test.js']) {
    assert.equal(EM_DASH.test(read(rel)), false, rel);
  }
});

// ================================================================ son dogrulama artiklari (v11-son-dogrulama.md)

test('M-5 artigi: iki Taarruzda ortada bulusan karsi ikonlar da ust uste binmez (dogrulayicinin senaryosu)', () => {
  const a = [unit('a1', 0, { inf: 500 }, { north: 0 }), unit('a2', 0.7, { inf: 500 }, { north: 2 })];
  const b = [unit('b1', 60.7, { inf: 500 }, { north: 2 }), unit('b2', 61.4, { inf: 500 }, { north: 4 })];
  const p = plan(a, b, { postureB: 'attack' });
  assert.equal(p.moves.length, 4);
  for (const [x, y] of [['a1', 'a2'], ['b1', 'b2']]) {
    assert.ok(gapOf(p, x, y) >= adv.ADVANCE_MIN_KM - 1e-6, `${x}-${y} ${gapOf(p, x, y)} km`);
  }
  // tam menzil korunur: her ilerleyen ikon hedefine piyade menzilinde (1 km)
  for (const m of p.moves) assert.ok(haversineKm(m.to, p.positions.get(m.targetId)) <= 1 + 1e-6, `${m.itemId} ${haversineKm(m.to, p.positions.get(m.targetId))}`);
});

test('gorunurluk uyarisi taraf adini dile gore yazar (nameOf ikinci parametre: tr / en)', () => {
  const rows = [{ itemId: 'i1', targetId: 'i2', viewers: ['p1'] }];
  const nameOf = (id, lang) => (lang === 'en' ? 'Minister of Defence' : 'Savunma Bakanı');
  const [note] = adv.exposureNotes(rows, (id) => id, nameOf);
  assert.match(note.tr, /Savunma Bakanı/);
  assert.doesNotMatch(note.tr, /Minister of Defence/);
  assert.match(note.en, /Minister of Defence/);
  assert.doesNotMatch(note.en, /Savunma Bakanı/);
});
