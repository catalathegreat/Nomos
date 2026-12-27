// SPEC-v13 bolum 2.2 (motor kolu): M-1 temasa ilerlemede hedef ikonun sonradan yer degistirmesi, M-2 onarim ve yarali
// satirlarinda kullanilan birlik turunun silinmesi, M-3 kriz turuna donuste oyun tarihi ve kosullar, M-4 rapor siniri ve
// geri almada "rapor listeden cikti" nedeni.
// Kurgusal Model BM kriz haritasi ve masa oyunu: birlik puanlarini kullanici yazar, gercek dunya silah verisi yoktur.
// Zararsiz oyun yaziliminin kalite denetiminde bulunan kusurlarin testleri.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simulateBattle } from '../../shared/combat.js';
import { haversineKm } from '../../shared/strike.js';
import { planAdvance, classifyUnit, advanceNotes, reportGapKm, STAY_REASONS } from '../../shared/advance.js';
import { UNIT_CATEGORIES, defaultScores } from '../../shared/units.js';
import { normalizeBattle, LIMITS } from '../../shared/schema.js';
import { applyOp, newSessionData, makeProfile, roundContent, sanitizeContent } from '../../server/ops.js';
import { captureState, buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { advanceScenarios, planPrint, planDefects, ADV_TYPES } from '../yardimcilar/v13-advance-senaryo.js';

const FAKE = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const KM = 111.19;
const src = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const EM_DASH = new RegExp(String.fromCharCode(0x2014));

// ---------------------------------------------------------------- M-1

// Dogrulayicinin v1-advance.mjs kurulumu (sunucu yolu: applyOp + battle:simulate { advance: true }, arazi bos)
function chase(postureB = 'attack') {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE });
  const s = newSessionData({ name: 'M1', admin });
  const run = (kind, p = {}) => applyOp(s, admin, { kind, ...p }, { simulate: simulateBattle, terrain: {} });
  const layer = run('layer:create', { layer: { name: 'L', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Sarı' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const T = {};
  for (const [n, c] of [['inf', 'infantry'], ['mortar', 'mortar'], ['tank', 'tank'], ['hq', 'hq']]) {
    T[n] = run('unitType:create', { unitType: { name: n, category: c } }).data.unitType;
  }
  const mk = (title, f, east, north, forces, extra = {}) => run('item:create', { item: {
    type: 'marker', layerId: layer.id, title, factionId: f.id, forces, ...extra,
    geometry: { type: 'Point', coordinates: [Math.round((east / KM) * 1e6) / 1e6, Math.round((north / KM) * 1e6) / 1e6 + 10] },
  } }).data.item;
  const havan = mk('A-Havan', fa, 0, 0, [{ typeId: T.mortar.id, count: 8 }]);
  const siper = mk('A-Siper', fa, 0, 90, [{ typeId: T.inf.id, count: 400 }], { fort: 'trench' });
  const hq = mk('B-Karargah', fb, 25, 0, [{ typeId: T.hq.id, count: 1 }]);
  const tank = mk('B-Tank', fb, 25, 90, [{ typeId: T.tank.id, count: 15 }]);
  const res = run('battle:simulate', { sideA: [havan.id, siper.id], sideB: [hq.id, tank.id], postureA: 'attack', postureB, rounds: 6, seed: 9, advance: true });
  const b = res.data.battle;
  const pos = new Map([havan, siper, hq, tank].map((it) => [it.id, { lng: it.geometry.coordinates[0], lat: it.geometry.coordinates[1] }]));
  for (const m of b.moves || []) pos.set(m.itemId, { lng: m.to[0], lat: m.to[1] });
  return { s, b, havan, hq, tank, pos, moveOf: (id) => (b.moves || []).find((m) => m.itemId === id) };
}

test('M-1 V1: iki yan Taarruzda karargah havanin hedefiyken cepheyi izlemez; havan menzilde, rapor son mesafeyi yazar', () => {
  const { b, havan, hq, pos, moveOf } = chase('attack');
  const mv = moveOf(havan.id);
  assert.ok(mv, 'havan ilerledi');
  assert.equal(mv.targetId, hq.id);
  assert.equal(moveOf(hq.id), undefined, 'karargah yurumedi (eskiden 53 km izleyip havani 52 km geride birakiyordu)');
  const final = haversineKm(pos.get(havan.id), pos.get(hq.id));
  assert.ok(final <= 7, `havan son konumda menzilde (7 km): ${final}`);
  assert.ok(Math.abs(final - mv.gapKm) < 0.01, `gapKm son mesafe: ${mv.gapKm} / ${final}`);
  const stay = (b.stayed || []).find((x) => x.itemId === hq.id);
  assert.deepEqual(stay, { itemId: hq.id, reason: 'engaged', targetId: havan.id });
  assert.equal(b.notes.some((n) => /Menzil dışı kaldı: A-Havan/.test(n.tr)), false, 'menzil disi notu yok');
  const note = b.notes.find((n) => n.tr.startsWith('Yerinde kaldı: B-Karargah'));
  assert.ok(note, 'neden notu');
  assert.match(note.tr, /ona ilerleyen: A-Havan/);
  assert.match(note.en, /^Held its position: B-Karargah \(advanced on by A-Havan\)/);
  assert.equal(EM_DASH.test(note.tr + note.en), false);
});

test('M-1 V2: B Savunmadayken plan eskisiyle ayni (havan 6,3 km, karargah yerinde, not degismez)', () => {
  const { b, havan, hq, moveOf } = chase('defend');
  assert.equal(moveOf(havan.id).gapKm, 6.3);
  assert.equal(moveOf(hq.id), undefined);
  assert.equal((b.stayed || []).some((x) => x.reason === 'engaged'), false);
  assert.ok(b.notes.some((n) => n.tr === 'İlerleme: A-Havan, 18,3 km ilerledi; B-Karargah ile arasında 6,3 km kaldı.'), JSON.stringify(b.notes.map((n) => n.tr)));
});

// Analizcinin fuzz-adv.mjs ureteci (tohum 11): ornek no'ya kadar ayni sirayla uretilir
function analystSample(want) {
  let st = 11 >>> 0;
  const R = () => { st = (Math.imul(st, 1103515245) + 12345) >>> 0; return st / 4294967296; };
  const pick = (a) => a[Math.floor(R() * a.length)];
  const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
  const types = UNIT_CATEGORIES.map((c) => ({ id: c.key, name: c.key, category: c.key, scores: defaultScores(c.key), multiplier: 1, rangeKm: null, targets: null }));
  const land = ['infantry', 'tank', 'artillery', 'mortar', 'hq', 'logistics', 'ew', 'sam', 'fighter', 'warship'].filter((k) => types.some((t) => t.id === k));
  for (let i = 0; i <= want; i++) {
    const geo = pick(['eq', 'anti', 'pole', 'same', 'far']);
    const base = geo === 'anti' ? { lat: int(-60, 60), lng: 179.95 } : geo === 'pole' ? { lat: 89.7, lng: int(-180, 180) } : { lat: int(-60, 60), lng: int(-170, 170) };
    const spread = geo === 'same' ? 0 : geo === 'far' ? 4 : 0.4;
    const mk = (id, side) => {
      let lng = base.lng + (R() - 0.5) * spread + (side ? (geo === 'same' ? 0 : 0.2) : 0);
      if (geo === 'anti' && side) lng -= 360;
      const lat = Math.max(-90, Math.min(90, base.lat + (R() - 0.5) * spread * (geo === 'pole' ? 0.2 : 1)));
      return { itemId: id, lat, lng, lines: Array.from({ length: int(1, 2) }, () => ({ typeId: pick(land), count: pick([0, 1, 10]) })),
        ...(R() < 0.1 ? { fort: 'trench' } : {}), ...(R() < 0.1 ? { reserve: true } : {}) };
    };
    const A = Array.from({ length: int(1, 8) }, (_, k) => mk(`a${k}`, 0));
    const B = Array.from({ length: int(1, 8) }, (_, k) => mk(`b${k}`, 1));
    const sides = [{ posture: pick(['attack', 'attack', 'defend']), units: A }, { posture: pick(['attack', 'defend', 'dug_in']), units: B }];
    if (i === want) return { sides, types };
  }
  return null;
}

test('M-1 analizci ornekleri #49, #1669, #2501: hedef ikon yerinde kalir, ilerleyen menzilde, gapKm son mesafe', () => {
  // [ornek, ilerleyen, hedef, ilerleyenin menzili]: karargah izlemesi, destek kovalamasi, ihtiyattaki karsi ikon
  for (const [no, mover, target, reach] of [[49, 'a0', 'b0', 7], [1669, 'a0', 'b0', 1], [2501, 'b2', 'a0', 1]]) {
    const { sides, types } = analystSample(no);
    const p = planAdvance({ sides, unitTypes: types });
    const mv = p.moves.find((m) => m.itemId === mover);
    assert.ok(mv && mv.targetId === target, `#${no} ${mover} -> ${target}`);
    assert.equal(p.moves.some((m) => m.itemId === target), false, `#${no} hedef yurumedi`);
    const st = p.stayed.find((x) => x.itemId === target);
    assert.deepEqual(st, { itemId: target, reason: 'engaged', targetId: mover }, `#${no}`);
    const final = haversineKm(mv.to, p.positions.get(target));
    assert.ok(final <= reach + 1e-6, `#${no} son mesafe ${final} menzil ${reach}`);
    assert.ok(Math.abs(final - mv.gapKm) < 0.006, `#${no} gapKm ${mv.gapKm} / ${final}`);
  }
});

test('M-1 esdegerlik: 3000 tohumlu senaryoda yalniz kusurlu planlar degisti (taban duzeltmeden once yazildi)', () => {
  const base = JSON.parse(readFileSync(new URL('../fixtures/v13-advance-taban.json', import.meta.url), 'utf8'));
  const list = advanceScenarios(base.n, base.seed);
  const tally = { same: 0, gapOnly: 0, fixed: 0, oneSide: 0 };
  for (const [i, full, nogap, movedFlag, defect] of base.rows) {
    const sc = list[i];
    const p = planAdvance({ sides: structuredClone(sc.sides), unitTypes: ADV_TYPES });
    const both = sc.sides.every((x) => x.posture === 'attack');
    if (defect) {
      assert.equal(both, true, `#${i} kusur yalniz iki yan Taarruzda`);
      assert.notEqual(planPrint(p, { gap: false }), nogap, `#${i} kusurlu plan degisti`);
      assert.equal(planDefects(p, sc.sides, classifyUnit).defect, false, `#${i} kusur kalkti`);
      tally.fixed++;
    } else if (movedFlag) {
      // hedefi sonradan kalkan ama ilerleyeni menzilde birakan yuruyus (ortada bulusma): yalniz gapKm son mesafeye iner
      assert.equal(planPrint(p, { gap: false }), nogap, `#${i} yuruyusler ayni`);
      tally.gapOnly++;
    } else {
      assert.equal(planPrint(p), full, `#${i} plan birebir ayni`);
      tally.same++;
      if (!both) tally.oneSide++;
    }
    // her yuruyusun gapKm degeri son konumlara gore
    for (const m of p.moves) assert.ok(Math.abs(haversineKm(m.to, p.positions.get(m.targetId)) - m.gapKm) < 0.006, `#${i} ${m.itemId} gapKm ${m.gapKm}`);
  }
  assert.deepEqual(tally, { same: 2693, gapOnly: 278, fixed: 29, oneSide: 1802 }, JSON.stringify(tally));
});

test('M-1 rapor tablosu: ara son konuma gore (eski raporun bayat gapKm degeri de duzelir); basis yoksa kayitli deger', () => {
  const report = {
    advance: true,
    basis: [{ itemId: 'a1', lat: 0, lng: 0 }, { itemId: 'b1', lat: 0, lng: 0.2 }],
    moves: [
      { itemId: 'a1', from: [0, 0], to: [0.1, 0], km: 11.1, targetId: 'b1', gapKm: 6.3 },
      { itemId: 'b1', from: [0.2, 0], to: [0.6, 0], km: 44.5, targetId: 'b2', gapKm: 40, follow: true },
    ],
  };
  const expect = Math.round(haversineKm({ lat: 0, lng: 0.1 }, { lat: 0, lng: 0.6 }) * 100) / 100;
  assert.equal(reportGapKm(report, report.moves[0]), expect);
  const homeOnly = { ...report, moves: [report.moves[0]] };
  assert.equal(reportGapKm(homeOnly, report.moves[0]), Math.round(haversineKm({ lat: 0, lng: 0.1 }, { lat: 0, lng: 0.2 }) * 100) / 100, 'hedef yurumediyse eski yeri');
  assert.equal(reportGapKm({ advance: true, moves: report.moves }, report.moves[0]), 6.3, 'basis yoksa kayitli deger');
  assert.equal(reportGapKm({ ...report, basis: [] }, report.moves[0]), 6.3, 'hedef basis disinda: kayitli deger');
  assert.equal(reportGapKm({}, { gapKm: undefined }), null);
  const body = src('public/js/battle.js');
  assert.match(body, /const gap = reportGapKm\(report, m\);/);
  assert.match(body, /x\.reason === 'engaged'\) return t\('/);
});

test('M-1 yeni neden: sema korur, not iki dilli ve uyari kutusuna girmez', () => {
  assert.equal(STAY_REASONS.at(-1), 'engaged');
  const n = normalizeBattle({
    id: 'b_x', sides: [{ key: 'A', units: [] }, { key: 'B', units: [] }], notes: [], advance: true,
    stayed: [{ itemId: 'i1', reason: 'engaged', targetId: 'i2' }],
  });
  assert.deepEqual(n && n.stayed, [{ itemId: 'i1', reason: 'engaged', targetId: 'i2' }]);
  const notes = advanceNotes({ attacking: true, moves: [], stayed: [{ itemId: 'i1', reason: 'engaged', targetId: 'i2' }] }, (id) => `İkon ${id}`);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].warn, undefined);
  assert.equal(notes[0].tr, 'Yerinde kaldı: İkon i1 (ona ilerleyen: İkon i2). Karşı kuvvetten bir ikon ona ilerledi; yürüseydi o ikon menzil dışında kalırdı.');
  assert.equal(notes[0].en, 'Held its position: İkon i1 (advanced on by İkon i2). An opposing icon advanced on it; moving away would have left that icon out of range.');
});

// ---------------------------------------------------------------- M-2, M-4 (geri alma zinciri)

const TAB = 'sekmeAnahtari_v13motor01';
function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE });
  const s = newSessionData({ name: 'Motor', admin });
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, ctx = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    clock += 5000;
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: clock });
    return res;
  };
  const undo = () => act('history:undo', {}, { history: history.forTab(s, admin, TAB) }).data.history;
  const layer = act('layer:create', { layer: { name: 'L', visibility: { mode: 'public' } } }).data.layer;
  return { s, admin, act, undo, layer };
}

test('M-2: onarim ya da yarali satirinda kullanilan tur silinmez; hata ikonu adiyla soyler (iki dilli)', () => {
  const { s, act, undo, layer } = scene();
  const fa = act('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const inf = act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const tank = act('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).data.unitType;
  const it = act('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Tugay', titleEn: 'Brigade', factionId: fa.id,
    geometry: { type: 'Point', coordinates: [35.55, 33.06] }, forces: [{ typeId: inf.id, count: 100 }],
    repairs: [{ typeId: tank.id, count: 4 }], recovering: [{ typeId: tank.id, count: 2 }] } }).data.item;
  // dogrulayicinin canli senaryosu: yalniz repairs/recovering'de kullanilan tur
  assert.throws(() => act('unitType:delete', { id: tank.id }), (e) => {
    assert.equal(e.message, 'Bu birlik türü "Tugay" ikonunda onarılabilir araçlar ve iyileşen yaralılar arasında bekliyor. Önce onları birliğe döndürün.');
    assert.equal(e.messageEn, 'This unit type is waiting among the repairable vehicles and recovering wounded on the icon "Brigade". Return them to the unit first.');
    return true;
  });
  assert.ok(s.unitTypes.some((u) => u.id === tank.id), 'tur duruyor');
  // forces kurali aynen
  assert.throws(() => act('unitType:delete', { id: inf.id }), /Bu birlik türü 1 öğede kullanılıyor/);
  // zincir kirilmaz: ad degisikligi ve olusturma geri alinir
  act('item:update', { id: it.id, patch: { title: 'Tugay 2' } });
  const u1 = undo();
  assert.equal(u1.applied > 0 && !u1.dropped, true, JSON.stringify(u1));
  assert.equal(s.items.find((x) => x.id === it.id).title, 'Tugay');
  const u2 = undo();
  assert.equal(u2.dropped, false, JSON.stringify(u2));
  assert.equal(s.items.some((x) => x.id === it.id), false, 'olusturma geri alindi');
  // tek liste ve birden cok ikon
  const g1 = act('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Bir', factionId: fa.id, geometry: { type: 'Point', coordinates: [35, 33] }, recovering: [{ typeId: tank.id, count: 1 }] } }).data.item;
  act('item:create', { item: { type: 'marker', layerId: layer.id, title: 'İki', factionId: fa.id, geometry: { type: 'Point', coordinates: [35, 33] }, recovering: [{ typeId: tank.id, count: 1 }] } });
  assert.throws(() => act('unitType:delete', { id: tank.id }), (e) => {
    assert.equal(e.message, 'Bu birlik türü "Bir" ikonunda iyileşen yaralılar arasında bekliyor (ve 1 ikonda daha). Önce onları birliğe döndürün.');
    assert.equal(e.messageEn, 'This unit type is waiting among the recovering wounded on the icon "Bir" (and on 1 more icon). Return them to the unit first.');
    return true;
  });
  assert.ok(g1);
  // hicbir yerde kullanilmayan tur silinir ve geri alinir
  const spare = act('unitType:create', { unitType: { name: 'Yedek', category: 'tank' } }).data.unitType;
  act('unitType:delete', { id: spare.id });
  assert.equal(s.unitTypes.some((u) => u.id === spare.id), false);
});

// Sahte motor: kayip yok, rapor gecerli (savas.test.js fakeSimulate ile ayni fikir)
function warScene() {
  const sc = scene();
  const { act, layer } = sc;
  const fa = act('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = act('faction:create', { faction: { name: 'Sarı' } }).data.faction;
  act('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const inf = act('unitType:create', { unitType: { name: 'P', category: 'infantry' } }).data.unitType;
  const mk = (f, lng) => act('item:create', { item: { type: 'marker', layerId: layer.id, title: `I${lng}`, factionId: f.id,
    geometry: { type: 'Point', coordinates: [lng, 33.06] }, forces: [{ typeId: inf.id, count: 5000 }] } }).data.item;
  const a = mk(fa, 35.55);
  const b = mk(fb, 35.554);
  const sim = (seed) => act('battle:simulate', { sideA: [a.id], sideB: [b.id], seed }, { simulate: simulateBattle, terrain: {} }).data.battle;
  return { ...sc, a, b, sim, count: () => sc.s.items.find((x) => x.id === a.id).forces[0].count };
}

test('M-4: uygulanmis raporun ardindan 50 simulasyon; uygulanmis rapor kalir, kayiplar geri alinir', () => {
  const { s, act, undo, sim, count } = warScene();
  const r1 = sim(3);
  act('battle:apply', { id: r1.id });
  const after = count();
  assert.ok(after < 5000);
  for (let k = 0; k < 50; k++) sim(10 + k);
  assert.equal(s.battles.length, LIMITS.battles);
  assert.ok(s.battles.some((b) => b.id === r1.id), 'uygulanmis rapor duruyor (eskiden atiliyordu)');
  const h = undo();
  assert.equal(h.step.action, 'battle:apply');
  assert.equal(h.dropped, false, JSON.stringify(h));
  assert.equal(count(), 5000);
});

test('M-4: 50 raporun hepsi uygulanmissa en eskisi atilir; geri almada neden "missing" (rapor listeden cikti)', () => {
  const { s, act, undo, sim, count } = warScene();
  const r1 = sim(3);
  act('battle:apply', { id: r1.id });
  // 49 rapor daha, hepsi uygulanmis sayilir (uygulanmis isareti dogrudan; sayilar degismesin)
  for (let k = 0; k < 49; k++) sim(10 + k);
  s.battles = s.battles.map((b) => ({ ...b, applied: true }));
  assert.equal(s.battles.length, 50);
  const newest = sim(99);
  assert.equal(s.battles.filter((b) => !b.total).length, 50);
  // SPEC-v44 1.6: raporun ayrintisi atildi, kayip toplami kucuk satir olarak kaldi
  assert.deepEqual(s.battles.filter((b) => b.total).map((b) => [b.id, b.basis, b.applied]), [[r1.id, undefined, true]], 'en eski (uygulanmis) rapor atildi');
  assert.ok(s.battles.some((b) => b.id === newest.id), 'yeni rapor duruyor');
  const before = count();
  const h = undo();
  assert.equal(h.step.action, 'battle:apply');
  assert.equal(h.dropped, true);
  assert.deepEqual(h.skipped.map((x) => [x.kind, x.why]), [['battles', 'missing']]);
  assert.equal(count(), before, 'bolunmez: hicbir sey yazilmadi');
});

test('M-4: siralama; once uygulanmamis en eski atilir, uygulanmis olanlar kalir', () => {
  const { s, act, sim } = warScene();
  const ids = [];
  for (let k = 0; k < 50; k++) ids.push(sim(k).id);
  act('battle:apply', { id: ids[0] });
  s.battles = s.battles.map((b) => (b.id === ids[2] ? { ...b, applied: true } : b));
  const res = act('battle:simulate', { sideA: [s.items[0].id], sideB: [s.items[1].id], seed: 77 }, { simulate: simulateBattle, terrain: {} });
  const kept = new Set(s.battles.map((b) => b.id));
  assert.ok(kept.has(ids[0]) && kept.has(ids[2]), 'uygulanmislar kaldi');
  assert.equal(kept.has(ids[1]), false, 'uygulanmamis en eski atildi');
  assert.ok(res.changed.battles.has(ids[1]));
});

test('M-4 istemci: rapor listeden ciktiginda bildirim nedeni soyler (iki dilli), mevcut metinler aynen', () => {
  const body = src('public/js/undo.js');
  assert.match(body, /missing: \['bağlı olduğu kayıt artık yok', 'what it belonged to is gone'\]/);
  assert.match(body, /why: \['rapor listeden çıktı', 'the report dropped off the list'\]/);
  assert.match(body, /alone: \['Çatışma raporu listeden çıktı \(silindi ya da en çok 50 rapor tutulduğu için yer açmak üzere atıldı\)\.',/);
  assert.match(body, /const why = one \? \(reportGone\(one\) \? REPORT_GONE\.alone : \(ALONE\[one\.why\] \|\| ALONE\.changed\)\) : null;/);
  assert.match(body, /const why = reportGone\(x\) \? REPORT_GONE\.why : \(WHY\[x\.why\] \|\| WHY\.changed\);/);
  // sunucu: bolunmez kural aynen
  const undoSrc = src('server/undo.js');
  assert.match(undoSrc, /const ATOMIC_KINDS = new Set\(\['battle:apply'\]\);/);
  assert.match(undoSrc, /if \(e\[A\] && e\.coll === 'battles' && \(!now \|\| \(now\.total && !e\[A\]\.total\)\)\) skipped\.push\(\{ e, why: 'missing' \}\);/);
});

// ---------------------------------------------------------------- M-3

function roundScene() {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE });
  const s = newSessionData({ name: 'M3', admin });
  const run = (kind, p = {}, ctx = {}) => applyOp(s, admin, { kind, ...p }, ctx);
  return { s, admin, run };
}

test('M-3: yeni kriz turu oyun tarihini ve kosullari saklar, tura donunce ikisi de doner; kamera ve altlik donmez', () => {
  const { s, run } = roundScene();
  run('session:update', { patch: { settings: { gameDate: '2026-04-10', conditions: { time: 'day', weather: 'clear' }, zoom: 7, baseLayer: 'carto-light' } } });
  const snap = run('snapshot:create', { name: 'Tur 1' }).data.snapshot;
  const saved = s.snapshots.find((n) => n.id === snap.id).data;
  assert.equal(saved.gameDate, '2026-04-10');
  assert.deepEqual(saved.conditions, { time: 'day', weather: 'clear' });
  run('session:update', { patch: { settings: { gameDate: '2026-04-20', conditions: { time: 'night', weather: 'fog' }, zoom: 9, baseLayer: 'osm' } } });
  const res = run('snapshot:restore', { id: snap.id });
  assert.equal(s.settings.gameDate, '2026-04-10');
  assert.equal(s.settings.conditions, undefined, 'gunduz/acik varsayilan: alan yazilmaz');
  assert.equal(s.settings.zoom, 9, 'kamera donmez');
  assert.equal(s.settings.baseLayer, 'osm', 'altlik donmez');
  assert.equal(res.changed.session, true);
  assert.equal(res.broad, true);
});

test('M-3: tarihsiz alinan tura donus tarihi kaldirir; alan tasimayan eski tur bugunku tarihi korur', () => {
  const { s, run } = roundScene();
  const bare = run('snapshot:create', { name: 'Tarihsiz' }).data.snapshot;
  assert.equal(s.snapshots.find((n) => n.id === bare.id).data.gameDate, null);
  run('session:update', { patch: { settings: { gameDate: '2026-05-01', conditions: { time: 'night', weather: 'storm' } } } });
  run('snapshot:restore', { id: bare.id });
  assert.equal(s.settings.gameDate, undefined, 'tarih kalkti');
  assert.equal(s.settings.conditions, undefined);
  // eski tur: alan yok
  run('session:update', { patch: { settings: { gameDate: '2026-06-01', conditions: { time: 'night', weather: 'rain' } } } });
  const old = run('snapshot:create', { name: 'Eski' }).data.snapshot;
  const head = s.snapshots.find((n) => n.id === old.id);
  delete head.data.gameDate;
  delete head.data.conditions;
  run('session:update', { patch: { settings: { gameDate: '2026-07-01', conditions: { time: 'night', weather: 'fog' } } } });
  const res = run('snapshot:restore', { id: old.id });
  assert.equal(s.settings.gameDate, '2026-07-01', 'eski tur bugunku gibi');
  assert.deepEqual(s.settings.conditions, { time: 'night', weather: 'fog' });
  assert.equal(res.changed.session, false);
});

test('M-3: tur dosyasi semadan gecer (bozuk tarih ve kosul ayiklanir); yedege donus alan tasiyorsa ayni kural, tasimiyorsa tarih kalir', () => {
  const clean = sanitizeContent({ gameDate: '2026-13-45', conditions: { time: 'gece', weather: 'storm' } });
  assert.equal(clean.gameDate, null);
  assert.deepEqual(clean.conditions, { time: 'day', weather: 'storm' });
  assert.equal(Object.hasOwn(sanitizeContent({}), 'gameDate'), false, 'alan yoksa yazilmaz');
  assert.equal(Object.hasOwn(sanitizeContent({}), 'conditions'), false);
  const { s, run } = roundScene();
  run('session:update', { patch: { settings: { gameDate: '2026-03-09', conditions: { time: 'night', weather: 'storm' } } } });
  const data = roundContent(s);
  const backup = (d) => ({ id: '20261115-101010-000', createdAt: 1, data: d });
  run('session:update', { patch: { settings: { gameDate: '2026-03-20' } } });
  run('backup:restore', { id: '20261115-101010-000' }, { backup: backup({ ...data, gameDate: '2026-03-01', conditions: { time: 'day', weather: 'clear' } }) });
  assert.equal(s.settings.gameDate, '2026-03-01');
  assert.equal(s.settings.conditions, undefined);
  const { gameDate, conditions, ...noDate } = data;
  run('session:update', { patch: { settings: { gameDate: '2026-03-25', conditions: { time: 'night', weather: 'fog' } } } });
  run('backup:restore', { id: '20261115-101010-000' }, { backup: backup(noDate) });
  assert.equal(s.settings.gameDate, '2026-03-25', 'bugunku yedek bicimi tarih tasimaz: tarih kalir');
  assert.deepEqual(s.settings.conditions, { time: 'night', weather: 'fog' });
});

test('M-3: kriz turu delegeye gitmez; tur karsilastirmasi yeni alanla calisir', () => {
  const { s, run } = roundScene();
  run('session:update', { patch: { settings: { gameDate: '2026-04-10' } } });
  const a = run('snapshot:create', { name: 'A' }).data.snapshot;
  run('session:update', { patch: { settings: { gameDate: '2026-04-11' } } });
  const b = run('snapshot:create', { name: 'B' }).data.snapshot;
  const cmp = run('snapshot:compare', { from: a.id, to: b.id }).data.compare;
  assert.equal(cmp.from.id, a.id);
  assert.equal(cmp.to.id, b.id);
  const cur = run('snapshot:compare', { from: a.id }).data.compare;
  assert.equal(cur.to.current, true);
  assert.ok(Array.isArray(s.snapshots) && s.snapshots.length === 2);
  // delege ve gozlemci gorunumunde turun icerigi (ve icindeki eski tarih) yok
  for (const role of ['delegate', 'observer']) {
    const p = makeProfile({ username: `g${role}`, role, passHash: FAKE });
    s.profiles.push(p);
    const view = JSON.stringify(filterStateFor(structuredClone(buildFullState(s)), p));
    assert.equal(view.includes('2026-04-10'), false, `${role}: eski tur tarihi gitmedi`);
    assert.ok(view.includes('2026-04-11'), `${role}: bugunku oyun tarihi herkese acik (SPEC-v6)`);
  }
});

test('M-3 istemci: onay metinleri tarih cumlesini soyler; "Ctrl+Z ile geri alinamaz" cumlesi korunur (log.js CRLF)', () => {
  const raw = readFileSync(new URL('../../public/js/panels/log.js', import.meta.url), 'utf8');
  assert.equal((raw.match(/\r\n/g) || []).length, (raw.match(/\n/g) || []).length, 'satir sonu CRLF kaldi');
  const l = raw.replace(/\r\n/g, '\n');
  assert.match(l, /Tüm katılımcıların haritası bu kayda döner\. Oyun tarihi, gün saati ve hava da o kayıttaki hâline döner \(eski kayıtlarda değişmez\)\. Bu dönüş Ctrl\+Z ile geri alınamaz/);
  assert.match(l, /Every participant\\'s map returns to this save point\. The game date, time of day and weather also return to how they were then \(older save points leave them as they are\)\. This cannot be undone with Ctrl\+Z/);
  // SPEC-v40 BR-03: otomatik yedek de tarihi geri getirir
  assert.match(l, /Tüm katılımcıların haritası, oyun tarihi, gün saati ve hava o güne döner\. Bu dönüş Ctrl\+Z ile geri alınamaz/);
  assert.match(l, /Every participant\\'s map, the game date, time of day and weather return to that moment\. This cannot be undone with Ctrl\+Z/);
  assert.equal((l.match(/Bu dönüş Ctrl\+Z ile geri alınamaz ve geri alma geçmişi silinir/g) || []).length, 2);
});

// ---------------------------------------------------------------- istemci (gercek modul, iki dil)

let clientMods = null;
async function client() {
  if (clientMods) return clientMods;
  const { registerHooks } = await import('node:module');
  const ROOT = new URL('../../', import.meta.url);
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
      return next(specifier, context);
    },
  });
  const memory = new Map([['nomos.lang', 'tr']]);
  globalThis.localStorage = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => { memory.set(k, String(v)); },
    removeItem: (k) => { memory.delete(k); },
  };
  globalThis.window = globalThis;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const i18n = await import('../../shared/i18n.js');
  const battle = await import('../../public/js/battle.js');
  const inLang = (lang, fn) => {
    const prev = i18n.getLang();
    i18n.setLang(lang, { reload: false });
    try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
  };
  clientMods = { battle, inLang };
  return clientMods;
}

test('M-1 istemci: ilerleme tablosu son mesafeyi ve yeni nedeni iki dilde yazar', async () => {
  const { battle, inLang } = await client();
  const report = {
    advance: true,
    sides: [{ key: 'A', units: [{ itemId: 'a1', title: 'Havan' }] }, { key: 'B', units: [{ itemId: 'b1', title: 'Karargâh' }] }],
    basis: [{ itemId: 'a1', lat: 0, lng: 0 }, { itemId: 'b1', lat: 0, lng: 0.15 }],
    moves: [{ itemId: 'a1', from: [0, 0], to: [0.1, 0], km: 11.1, targetId: 'b1', gapKm: 6.3 }],
    stayed: [{ itemId: 'b1', reason: 'engaged', targetId: 'a1' }],
  };
  const tr = inLang('tr', () => battle.advanceRows(report));
  assert.deepEqual(tr.moves, [{ name: 'Havan', km: '11,1 km', target: 'Karargâh', gap: '5,56 km' }]);
  assert.deepEqual(tr.stayed, [{ name: 'Karargâh', reason: 'Havan ona ilerledi; yürüseydi o ikon menzil dışında kalırdı' }]);
  const en = inLang('en', () => battle.advanceRows(report));
  assert.equal(en.moves[0].gap, '5.56 km');
  assert.equal(en.stayed[0].reason, 'Havan advanced on it; moving away would have left that icon out of range');
});
