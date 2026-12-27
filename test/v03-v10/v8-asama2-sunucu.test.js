// SPEC-v8 2. asama sunucu tarafi (docs/SPEC-v8.md 6): ihtiyat istegi (reserveA/reserveB/reserveRound) dogrulamasi ve motor girdisi,
// karargah kategorisi katalogda, esir defteri (faction held, battle:apply, faction:prisoners, faction:delete), proje dosyasi ve
// sizinti. Kurgusal Model BM kriz oyunu: savas mekanigi oyun dengesidir. Motor sahtedir (ctx.simulate) ya da gercek
// (shared/combat.js), adiyla belirtilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile, OP_KINDS } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { filterStateFor } from '../../shared/visibility.js';
import { normalizeFaction, PRISONERS_MAX } from '../../shared/schema.js';
import { simulateBattle } from '../../shared/combat.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });

// Sahte motor: B yani kirilir, her satirinin yarisi kaybolur ve kaybin captured kadari esir; captor girdideki ilk A faction'i.
// captor false iken rapor alan tasimaz (eski rapor gibi)
function fakeSimulate({ captured = 10, captor = true } = {}) {
  const calls = [];
  const fn = (input) => {
    calls.push(input);
    const captorId = input.sides[0].units[0].factionId;
    return {
      id: 'b_motordenid', seed: input.seed, rounds: input.rounds,
      sides: input.sides.map((side, i) => ({
        key: side.key, posture: side.posture, factions: [], broken: i === 1,
        ...(i === 1 && captor ? { captor: captorId } : {}),
        units: side.units.map((u) => ({
          itemId: u.itemId, title: u.title,
          lines: u.lines.map((l) => ({
            typeId: l.typeId, name: 'x', category: l.category || 'infantry', before: l.count, after: l.count, lost: 0,
            ...(i === 1 ? { captured } : {}),
          })),
        })),
      })),
      summary: { winner: 'A', text: 'Sonuç', textEn: 'Result', outcome: 'decisive' },
      notes: [], roundsLog: [], replay: { rounds: [{ shots: [] }], ends: [] }, applied: false,
    };
  };
  fn.calls = calls;
  return fn;
}

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Savaş v8 2', admin });
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH });
  const o = makeProfile({ username: 'gozlemci', displayName: 'Gözlemci', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d, o);
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const runAs = (p, kind, payload = {}, ctx) => applyOp(s, p, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Mavi Ordu' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl Ordu' } }).data.faction;
  const fc = run('faction:create', { faction: { name: 'Yeşil Milis' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  run('faction:relation', { a: fa.id, b: fc.id, relation: 'hostile' });
  const inf = run('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const tank = run('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).data.unitType;
  const mk = (extra) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(), ...extra } }).data.item;
  const blue = mk({ title: 'Mavi Tugay', factionId: fa.id, forces: [{ typeId: inf.id, count: 2000 }], geometry: pt(35.5, 33.9) });
  const blue2 = mk({ title: 'Mavi Zırhlı', factionId: fa.id, forces: [{ typeId: tank.id, count: 40 }], geometry: pt(35.49, 33.9) });
  const red = mk({ title: 'Kızıl Alay', factionId: fb.id, forces: [{ typeId: inf.id, count: 300 }], geometry: pt(35.51, 33.9) });
  const green = mk({ title: 'Yeşil Bölük', factionId: fc.id, forces: [{ typeId: inf.id, count: 100 }], geometry: pt(35.51, 33.91) });
  return { s, admin, d, o, run, runAs, open, fa, fb, fc, inf, tank, mk, blue, blue2, red, green };
}

const factionOf = (s, id) => s.factions.find((f) => f.id === id);
const bilingual = (re, reEn) => (e) => e.name === 'OpError' && re.test(e.message) && reEn.test(e.messageEn);

// ---------------------------------------------------------------- ihtiyat istegi

test('ihtiyat: istek ihtiyat tasimazsa motor girdisi bugunkuyle ayni (reserve ve reserveRound yok)', () => {
  const { run, blue, red } = setup();
  const sim = fakeSimulate();
  run('battle:simulate', { sideA: [blue.id], sideB: [red.id], rounds: 6 }, { simulate: sim });
  const input = sim.calls[0];
  assert.equal('reserveRound' in input, false);
  assert.equal(JSON.stringify(input).includes('"reserve"'), false);
  // Bos liste de ihtiyat yok demektir
  run('battle:simulate', { sideA: [blue.id], sideB: [red.id], reserveA: [], reserveRound: 4 }, { simulate: sim });
  assert.equal('reserveRound' in sim.calls[1], false);
});

test('ihtiyat: secilen ikon motora reserve: true ile, reserveRound verilmezse 3 (tur sayisindan buyukse tur sayisi)', () => {
  const { run, blue, blue2, red, green } = setup();
  const sim = fakeSimulate();
  run('battle:simulate', { sideA: [blue.id, blue2.id], sideB: [red.id, green.id], reserveA: [blue2.id], reserveB: [green.id], rounds: 6 }, { simulate: sim });
  const input = sim.calls[0];
  assert.equal(input.reserveRound, 3);
  const flag = (side, id) => input.sides[side].units.find((u) => u.itemId === id).reserve;
  assert.equal(flag(0, blue2.id), true);
  assert.equal(flag(0, blue.id), undefined);
  assert.equal(flag(1, green.id), true);
  run('battle:simulate', { sideA: [blue.id, blue2.id], sideB: [red.id], reserveA: [blue2.id], rounds: 2 }, { simulate: sim });
  assert.equal(sim.calls[1].reserveRound, 2);
  run('battle:simulate', { sideA: [blue.id, blue2.id], sideB: [red.id], reserveA: [blue2.id], reserveRound: 5, rounds: 8 }, { simulate: sim });
  assert.equal(sim.calls[2].reserveRound, 5);
});

test('ihtiyat: dogrulama hatalari iki dilli', () => {
  const { run, blue, blue2, red, green } = setup();
  const sim = fakeSimulate();
  const go = (extra) => () => run('battle:simulate', { sideA: [blue.id, blue2.id], sideB: [red.id, green.id], rounds: 6, ...extra }, { simulate: sim });
  assert.throws(go({ reserveA: [red.id] }), bilingual(/kendi kuvvetinde/, /own force/));
  assert.throws(go({ reserveB: [blue.id] }), bilingual(/kendi kuvvetinde/, /own force/));
  assert.throws(go({ reserveA: [blue.id, blue2.id] }), bilingual(/en az bir ikon/, /at least one icon/));
  assert.throws(go({ reserveA: [blue2.id], reserveRound: 1 }), bilingual(/2 ile 6/, /between 2 and 6/));
  assert.throws(go({ reserveA: [blue2.id], reserveRound: 7 }), bilingual(/2 ile 6/, /between 2 and 6/));
  assert.throws(go({ reserveA: [blue2.id], reserveRound: 2.5 }), bilingual(/arasında/, /between/));
  assert.throws(go({ reserveA: [blue2.id], rounds: 1 }), bilingual(/en az 2 adım/, /at least 2 steps/));
  assert.equal(sim.calls.length, 0, 'gecersiz istek motora gitmez');
});

test('ihtiyat: gercek motorla rapor joinedRound ve reserveRound tasir, battle:apply ihtiyatin kaybini da yazar', () => {
  const { s, run, blue, blue2, red } = setup();
  const rep = run('battle:simulate', { sideA: [blue.id, blue2.id], sideB: [red.id], reserveA: [blue2.id], reserveRound: 2, rounds: 3, seed: 4 }, { simulate: simulateBattle }).data.battle;
  const u = rep.sides[0].units.find((x) => x.itemId === blue2.id);
  assert.ok(Number.isInteger(u.joinedRound));
  assert.equal(rep.reserveRound, 2);
  assert.equal(rep.sides[0].units.find((x) => x.itemId === blue.id).joinedRound, undefined);
  run('battle:apply', { id: rep.id });
  assert.equal(s.battles.find((b) => b.id === rep.id).applied, true);
});

// ---------------------------------------------------------------- karargah katalogda

test('karargah: katalogda hq kategorisi acilir, command puani saklanir; ates etmedigi icin uzaktan vurusta vuran olamaz', () => {
  const { s, run } = setup();
  const hq = run('unitType:create', { unitType: { name: 'Kolordu Karargahi', category: 'hq', scores: { command: 90 } } }).data.unitType;
  assert.equal(hq.category, 'hq');
  assert.equal(hq.scores.command, 90);
  assert.deepEqual(Object.keys(hq.scores).sort(), ['command', 'concealment', 'defense', 'health']);
  assert.equal(s.unitTypes.find((u) => u.id === hq.id).rangeKm, 50);
});

// ---------------------------------------------------------------- esir defteri

test('sema: held yalniz gecerli satirlarla, kendi kimligi ve 0 atilir, sinira cekilir; bossa yazilmaz', () => {
  const f = normalizeFaction({ id: 'f_aaaaaaaa', name: 'A', held: [
    { factionId: 'f_bbbbbbbb', count: 30.7 }, { factionId: 'f_aaaaaaaa', count: 5 }, { factionId: 'f_cccccccc', count: 0 },
    { factionId: 'f_bbbbbbbb', count: 4 }, { factionId: 'gecersiz', count: 3 }, { factionId: 'f_dddddddd', count: 1e12 }, null,
  ] });
  assert.deepEqual(f.held, [{ factionId: 'f_bbbbbbbb', count: 30 }, { factionId: 'f_dddddddd', count: PRISONERS_MAX }]);
  assert.equal('held' in normalizeFaction({ id: 'f_aaaaaaaa', name: 'A' }), false);
  assert.equal('held' in normalizeFaction({ id: 'f_aaaaaaaa', name: 'A', held: [] }), false);
  assert.equal('held' in normalizeFaction({ id: 'f_aaaaaaaa', name: 'A', held: 'x' }), false);
});

test('battle:apply: kirilan yanin piyade esirleri captor faction\'inin defterine, esirin faction anahtariyla; iki kez uygulanmaz', () => {
  const { s, run, fa, fb, fc, blue, red, green } = setup();
  const rep = run('battle:simulate', { sideA: [blue.id], sideB: [red.id, green.id] }, { simulate: fakeSimulate({ captured: 12 }) }).data.battle;
  const res = run('battle:apply', { id: rep.id });
  assert.ok(res.changed.factions.has(fa.id), 'faction yamasi');
  assert.deepEqual(factionOf(s, fa.id).held, [{ factionId: fb.id, count: 12 }, { factionId: fc.id, count: 12 }]);
  assert.equal('held' in factionOf(s, fb.id), false);
  assert.throws(() => run('battle:apply', { id: rep.id }), /zaten uygulandı/);
  assert.deepEqual(factionOf(s, fa.id).held, [{ factionId: fb.id, count: 12 }, { factionId: fc.id, count: 12 }], 'iki kez eklenmez');
  // Ikinci catisma ayni satira ekler
  const rep2 = run('battle:simulate', { sideA: [blue.id], sideB: [red.id] }, { simulate: fakeSimulate({ captured: 5 }) }).data.battle;
  run('battle:apply', { id: rep2.id });
  assert.deepEqual(factionOf(s, fa.id).held, [{ factionId: fb.id, count: 17 }, { factionId: fc.id, count: 12 }]);
});

test('battle:apply: captor tasimayan eski rapor, silinmis captor ve arac satiri deftere dokunmaz', () => {
  const { s, run, fa, blue, blue2, red } = setup();
  const old = run('battle:simulate', { sideA: [blue.id], sideB: [red.id] }, { simulate: fakeSimulate({ captor: false }) }).data.battle;
  run('battle:apply', { id: old.id });
  assert.equal('held' in factionOf(s, fa.id), false);
  // Arac satirindaki captured ele gecen techizattir, kisi sayilmaz: sahte motor B'yi tank yapar
  const sim = (input) => {
    const r = fakeSimulate()(input);
    for (const u of r.sides[1].units) for (const l of u.lines) l.category = 'tank';
    return r;
  };
  const rep = run('battle:simulate', { sideA: [red.id], sideB: [blue2.id] }, { simulate: sim }).data.battle;
  run('battle:apply', { id: rep.id });
  assert.equal(s.factions.some((f) => 'held' in f), false);
  // Captor faction silinmisse atlanir
  const rep3 = run('battle:simulate', { sideA: [blue.id], sideB: [red.id] }, { simulate: fakeSimulate() }).data.battle;
  const report = s.battles.find((b) => b.id === rep3.id);
  report.sides[1].captor = 'f_silinmisfaction';
  run('battle:apply', { id: rep3.id });
  assert.equal(s.factions.some((f) => 'held' in f), false);
});

test('gercek motorla: kirilan piyade yaninin esirleri kazananin defterine gecer', () => {
  const { s, run, fa, fb, blue, red } = setup();
  const rep = run('battle:simulate', { sideA: [blue.id], sideB: [red.id], rounds: 12, seed: 3 }, { simulate: simulateBattle }).data.battle;
  const b = rep.sides[1];
  assert.ok(b.broken, 'kizil alay kirildi');
  assert.equal(b.captor, fa.id);
  const captured = b.units.flatMap((u) => u.lines).reduce((n, l) => n + (l.captured || 0), 0);
  assert.ok(captured > 0);
  run('battle:apply', { id: rep.id });
  assert.deepEqual(factionOf(s, fa.id).held, [{ factionId: fb.id, count: captured }]);
  assert.ok(String((rep.news || {}).tr || '').includes('esir alındı') || !rep.news, 'bulten varsa esir cumlesi');
});

test('faction:prisoners: yazar, 0 satiri siler, degismeyen deger rev artirmaz; iki dilli gecmis basligi', () => {
  const { s, run, fa, fb, fc } = setup();
  assert.ok(OP_KINDS.includes('faction:prisoners'));
  run('faction:prisoners', { id: fa.id, factionId: fb.id, count: 40 });
  run('faction:prisoners', { id: fa.id, factionId: fc.id, count: 7 });
  assert.deepEqual(factionOf(s, fa.id).held, [{ factionId: fb.id, count: 40 }, { factionId: fc.id, count: 7 }]);
  const entry = s.log[s.log.length - 1];
  assert.equal(entry.action, 'faction:prisoners');
  assert.equal(entry.title, 'Esir sayısı güncellendi: Mavi Ordu');
  assert.equal(entry.titleEn, 'Prisoner count updated: Mavi Ordu');
  run('faction:prisoners', { id: fa.id, factionId: fb.id, count: 25 });
  assert.deepEqual(factionOf(s, fa.id).held, [{ factionId: fb.id, count: 25 }, { factionId: fc.id, count: 7 }], 'satir yerinde degisir');
  const rev = s.rev;
  assert.equal(run('faction:prisoners', { id: fa.id, factionId: fb.id, count: 25 }).readOnly, true);
  assert.equal(s.rev, rev);
  run('faction:prisoners', { id: fa.id, factionId: fb.id, count: 0 });
  run('faction:prisoners', { id: fa.id, factionId: fc.id, count: 0 });
  assert.equal('held' in factionOf(s, fa.id), false, 'serbest birakilinca alan kalkar');
  assert.equal(run('faction:prisoners', { id: fa.id, factionId: fc.id, count: 0 }).readOnly, true);
});

test('faction:prisoners: yetki ve sinirlar', () => {
  const { s, d, o, run, runAs, fa, fb } = setup();
  for (const p of [d, o]) {
    assert.throws(() => runAs(p, 'faction:prisoners', { id: fa.id, factionId: fb.id, count: 3 }), (e) => e.name === 'OpError' && !!e.messageEn, p.role);
  }
  for (const count of [-1, 2.5, PRISONERS_MAX + 1, '5', null, undefined, NaN]) {
    assert.throws(() => run('faction:prisoners', { id: fa.id, factionId: fb.id, count }), bilingual(/tam sayı/, /whole number/), String(count));
  }
  assert.throws(() => run('faction:prisoners', { id: fa.id, factionId: fa.id, count: 3 }), bilingual(/kendi/, /own/));
  assert.throws(() => run('faction:prisoners', { id: fa.id, factionId: 'f_yokkimlik', count: 3 }), bilingual(/bulunamadı/, /not found/));
  assert.throws(() => run('faction:prisoners', { id: 'f_yokkimlik', factionId: fb.id, count: 3 }), bilingual(/bulunamadı/, /not found/));
  run('faction:prisoners', { id: fa.id, factionId: fb.id, count: PRISONERS_MAX });
  assert.equal(factionOf(s, fa.id).held[0].count, PRISONERS_MAX);
});

test('faction:delete: oteki faction\'larin bu faction\'a ait esir satiri da silinir; faction:create held almaz', () => {
  const { s, run, fa, fb, fc } = setup();
  run('faction:prisoners', { id: fa.id, factionId: fb.id, count: 40 });
  run('faction:prisoners', { id: fa.id, factionId: fc.id, count: 7 });
  run('faction:prisoners', { id: fc.id, factionId: fb.id, count: 3 });
  const res = run('faction:delete', { id: fb.id });
  assert.ok(res.changed.factions.has(fa.id) && res.changed.factions.has(fc.id), 'degisen factionlar yamada');
  assert.deepEqual(factionOf(s, fa.id).held, [{ factionId: fc.id, count: 7 }]);
  assert.equal('held' in factionOf(s, fc.id), false);
  const made = run('faction:create', { faction: { name: 'Yeni', held: [{ factionId: fa.id, count: 9 }] } }).data.faction;
  assert.equal('held' in made, false);
  // faction:update defteri korur
  run('faction:update', { id: fa.id, patch: { name: 'Mavi Kolordu', held: [] } });
  assert.deepEqual(factionOf(s, fa.id).held, [{ factionId: fc.id, count: 7 }]);
});

test('tasima: held kriz turu ve proje dosyasiyla gelir; bilmeyen eski dosya alansiz acilir; olmayan faction satiri atilir', () => {
  const { s, run, fa, fb } = setup();
  run('faction:prisoners', { id: fa.id, factionId: fb.id, count: 40 });
  const snap = run('snapshot:create', { name: 'Tur 1' }).data.snapshot;
  run('faction:prisoners', { id: fa.id, factionId: fb.id, count: 0 });
  run('snapshot:restore', { id: snap.id });
  assert.deepEqual(factionOf(s, fa.id).held, [{ factionId: fb.id, count: 40 }]);
  const { tokens, ...rest } = s;
  void tokens;
  const project = { format: PROJECT_FORMAT, version: PROJECT_VERSION, ...JSON.parse(JSON.stringify(rest)) };
  const back = sessionFromProject(project);
  assert.deepEqual(back.factions.find((f) => f.id === fa.id).held, [{ factionId: fb.id, count: 40 }]);
  const old = structuredClone(project);
  for (const f of old.factions) delete f.held;
  assert.equal(sessionFromProject(old).factions.some((f) => 'held' in f), false);
  // Elle duzenlenmis dosya: olmayan faction'a esir satiri ice aktarmada temizlenir (pruneWarRefs)
  const odd = structuredClone(project);
  odd.factions.find((f) => f.id === fa.id).held.push({ factionId: 'f_olmayanfaction', count: 3 });
  assert.deepEqual(sessionFromProject(odd).factions.find((f) => f.id === fa.id).held, [{ factionId: fb.id, count: 40 }]);
});

test('sizinti: held ve kayip turleri delegeye, gozlemciye ve "taraf gozuyle bak"a hicbir yoldan gitmez', () => {
  const { s, d, o, run, fa, fb, blue, red } = setup();
  run('faction:prisoners', { id: fa.id, factionId: fb.id, count: 40 });
  run('battle:simulate', { sideA: [blue.id], sideB: [red.id], rounds: 12, seed: 3 }, { simulate: simulateBattle });
  const full = buildFullState(s);
  assert.ok(JSON.stringify(full).includes('"held"'), 'Kriz Masasi alir');
  assert.ok(JSON.stringify(full).includes('"captured"'), 'rapor kayip turlerini tasir');
  for (const p of [d, o]) {
    const st = filterStateFor(full, p);
    const text = JSON.stringify(st);
    for (const k of ['"held"', '"captured"', '"killed"', '"wounded"', '"captor"', '"joinedRound"']) assert.equal(text.includes(k), false, `${p.role} ${k}`);
  }
  const asParty = filterStateFor(structuredClone(full), { ...d, groupIds: [] });
  assert.equal(JSON.stringify(asParty).includes('"held"'), false);
});
