// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v36 4 sunucu: birliksiz tesisi uzaktan vurmak (yapi
// satiri), ayni tohum ayni rapor ve hazir rapor esitligi, yan hasar, denge facilityDamage, battle:apply ile tek geri al adimi,
// atlanan tesisler, bulten gizliligi ve bilanco. Motor gercektir; arazi yoktur, duz sayilir. Rakamlar oyun dengesidir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile, strikeSides, strikeInput } from '../../server/ops.js';
import { createWarRunner, readyKey } from '../../server/war-runner.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { simulateBattle } from '../../shared/combat.js';
import { civilianEstimate, newsText } from '../../shared/civil.js';
import { tallyReports, UNKNOWN_FACTION } from '../../shared/casualty.js';
import { STRUCTURE_TYPE_ID } from '../../shared/facility-damage.js';
import { v45Rules } from '../yardimcilar/eski-denge.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const KM = 111.19;
const TAB = 'sekmeAnahtari_0000036';

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = v45Rules(newSessionData({ name: 'Tesis hasarı', admin })); // yan hasar puanlari eski kuralla; yenisi v46-d2-savas.test.js
  const history = createHistory();
  let clock = 1_000_000;
  const run = (kind, payload = {}, ctx = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    clock += 5000;
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: clock });
    return res;
  };
  const undo = () => run('history:undo', {}, { history: history.forTab(s, admin, TAB) });
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const secret = run('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey', color: '#2563eb' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Güney', color: '#c2410c' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const type = (name, category, extra = {}) => run('unitType:create', { unitType: { name, category, ...extra } }).data.unitType;
  const how = type('Obüs', 'artillery', { rangeKm: 30 });
  const inf = type('Piyade', 'infantry');
  const tank = type('Tank', 'tank');
  const mk = (title, km, extra = {}, north = 0, layer = open) => run('item:create', {
    item: { type: 'marker', layerId: layer.id, title, ...extra, geometry: { type: 'Point', coordinates: [35 + km / KM, 33 + north / KM] } },
  }).data.item;
  const ctx = () => ({ simulate: simulateBattle, civil: { civilianEstimate, newsText, places: [] } });
  const item = (id) => s.items.find((x) => x.id === id);
  return { s, admin, run, undo, open, secret, fa, fb, how, inf, tank, mk, ctx, item };
}

const base = (k) => k.mk('Üs', 0, { factionId: k.fa.id, forces: [{ typeId: k.how.id, count: 200 }] });
const plant = (k, title = 'Rafineri', km = 20, extra = {}, layer = undefined) => k.mk(title, km, { economy: { kind: 'refinery', owner: 'BWA' }, ...extra }, 0, layer);

test('birliksiz tesis uzaktan vurulur: yapi satiri, ayni tohum ayni rapor, tarafsiz hedef notu, dogrudan hasar', () => {
  const k = setup();
  const shooter = base(k);
  const target = plant(k);
  const res = k.run('battle:strike', { shooters: [shooter.id], target: target.id, seed: 4 }, k.ctx());
  const b = res.data.battle;
  const again = k.run('battle:strike', { shooters: [shooter.id], target: target.id, seed: 4 }, k.ctx()).data.battle;
  const strip = (x) => ({ ...x, id: '', createdAt: 0 });
  assert.deepEqual(strip(again), strip(b), 'ayni tohum ayni rapor');
  assert.equal(b.strike.target, target.id);
  const line = b.sides[1].units[0].lines[0];
  assert.equal(line.typeId, STRUCTURE_TYPE_ID);
  assert.equal(line.structure, true);
  assert.ok(line.lost > 0);
  assert.equal(b.facilities[0].itemId, target.id);
  assert.equal(b.facilities[0].direct, true);
  assert.equal(b.facilities[0].damage, Math.min(100, Math.round((100 * line.lost) / line.before)));
  assert.ok(b.notes.some((n) => /Tesisin tarafı yok/.test(n.tr) && /no party/.test(n.en)));
  assert.equal(s0(k).unitTypes.some((u) => u.id === STRUCTURE_TYPE_ID), false, 'sentetik tur oturuma yazilmaz');
  assert.equal(b.unitFactions && b.unitFactions[target.id], undefined);
  assert.deepEqual(b.basis.find((x) => x.itemId === target.id).lines, [], 'dayanak ikonun kendi satirlari');
  assert.match(res.log.title, /^Kuzey \/ Rafineri$/, 'tarafi olmayan tesis kendi adiyla');
});
const s0 = (k) => k.s;

test('hazir rapor esitligi: prepare isci girdisi ile handlerin yeniden kurdugu girdi ayni (gercek motor, isci)', async () => {
  const k = setup();
  const shooter = base(k);
  const target = plant(k);
  const op = { kind: 'battle:strike', shooters: [shooter.id], target: target.id, salvos: 2 };
  const ctx = {};
  const runner = createWarRunner();
  try {
    await runner.prepare({ s: k.s, sid: 'v36', op, ctx, war: { simulateBattle }, terrainForBattle: async () => ({}) });
  } finally { runner.close(); }
  assert.ok(Number.isInteger(op.seed), 'tohum sabitlendi');
  assert.notEqual(ctx.simulate, simulateBattle, 'isci sonucu');
  const one = strikeInput(k.s, op, strikeSides(k.s, op), ctx);
  const two = strikeInput(k.s, op, strikeSides(k.s, op), ctx);
  assert.equal(readyKey(one), readyKey(two));
  assert.ok(one.unitTypes.some((u) => u.id === STRUCTURE_TYPE_ID));
  const direct = simulateBattle(one);
  const res = applyOp(k.s, k.admin, op, { ...ctx, civil: { civilianEstimate, newsText, places: [] } });
  assert.deepEqual(res.data.battle.sides, direct.sides);
  assert.equal(res.data.battle.facilities[0].itemId, target.id);
});

test('catisma tesisi taraf olarak almaz; yok edilmis tesis ve denge 0 iken tesis vurulamaz; tarafli tesiste iliski kurali', () => {
  const k = setup();
  const shooter = base(k);
  const target = plant(k);
  const foe = k.mk('Düşman', 3, { factionId: k.fb.id, forces: [{ typeId: k.inf.id, count: 100 }] });
  plant(k, 'Yakın Tesis', 3.5);
  const err = (kind, payload, re) => assert.throws(() => k.run(kind, payload, k.ctx()), (e) => e.name === 'OpError' && !!e.messageEn && re.test(e.message));
  err('battle:simulate', { sideA: [shooter.id], sideB: [target.id] }, /"Rafineri" bir tesis: tesis çatışmaya girmez, uzaktan vurulabilir/);
  const owned = plant(k, 'Kuzey Fabrikası', 21, { factionId: k.fb.id });
  err('battle:simulate', { sideA: [owned.id], sideB: [foe.id] }, /tesis çatışmaya girmez/);
  // tarafli tesis: iliski kurali bugunku gibi (dusman degilse zorlamak gerekir)
  const own = plant(k, 'Kendi Tesisi', 22, { factionId: k.fa.id });
  err('battle:strike', { shooters: [shooter.id], target: own.id }, /iki yanda/);
  const forced = k.run('battle:strike', { shooters: [shooter.id], target: own.id, force: true }, k.ctx()).data.battle;
  assert.ok(forced.notes.some((n) => n.tr.startsWith('Zorlanarak')));
  assert.ok(k.run('battle:strike', { shooters: [shooter.id], target: owned.id }, k.ctx()).data.battle.facilities.length);
  k.run('item:update', { id: target.id, patch: { status: 'destroyed' } });
  err('battle:strike', { shooters: [shooter.id], target: target.id }, /zaten yok edilmiş/);
  k.run('item:update', { id: target.id, patch: { status: 'active' } });
  k.run('session:balance', { patch: { facilityDamage: 0 } });
  err('battle:strike', { shooters: [shooter.id], target: target.id }, /tesis hasarı kapalı/);
  // denge 0: tesisin yanindaki birlik vurulunca rapor alani yok
  const b = k.run('battle:strike', { shooters: [shooter.id], target: foe.id, seed: 2 }, k.ctx()).data.battle;
  assert.equal('facilities' in b, false);
  k.run('session:balance', { patch: { facilityDamage: 1 } });
  const c = k.run('battle:strike', { shooters: [shooter.id], target: foe.id, seed: 2 }, k.ctx()).data.battle;
  assert.ok(c.facilities.length > 0, 'acikken yan hasar var');
  assert.ok(c.facilities.every((x) => !x.direct), 'birlik hedefinde dogrudan hasar yok');
});

test('battle:apply: hasar ve yok etme ayni geri al adiminda; Ctrl+Z hepsini geri alir; birlik yazimi yapi satirini gormez', () => {
  const k = setup();
  const shooter = base(k);
  const target = plant(k);
  const near = k.mk('Maden', 21, { economy: { kind: 'mine', owner: 'BWA' } });
  const b = k.run('battle:strike', { shooters: [shooter.id], target: target.id, seed: 1, salvos: 3 }, k.ctx()).data.battle;
  const row = (id) => b.facilities.find((x) => x.itemId === id);
  assert.equal(row(target.id).damage, 100);
  assert.ok(row(near.id).damage >= 30 && row(near.id).damage < 100, `yan hasar ${row(near.id).damage}`);
  const before = { t: k.item(target.id), n: k.item(near.id), s: k.item(shooter.id) };
  const res = k.run('battle:apply', { id: b.id });
  assert.equal(k.item(target.id).status, 'destroyed');
  assert.equal(k.item(near.id).status, 'damaged');
  assert.ok(res.changed.items.has(target.id) && res.changed.items.has(near.id));
  assert.equal(res.data.facilities, 2);
  assert.match(res.log.title, /2 tesis hasar aldı/);
  assert.match(res.log.titleEn, /2 facilities were damaged/);
  for (const k2 of ['forces', 'repairs', 'recovering', 'battles']) assert.equal(k2 in k.item(target.id), false, k2);
  assert.equal(k.item(target.id).economy.kind, 'refinery', 'ekonomi alanina dokunulmaz');
  assert.equal('state' in k.item(target.id).economy, false);
  // tek adim
  k.undo();
  assert.equal(k.item(target.id), before.t);
  assert.equal(k.item(near.id), before.n);
  assert.equal(k.s.battles.find((x) => x.id === b.id).applied, false);
  // yeniden uygulanabilir
  k.run('battle:apply', { id: b.id });
  assert.equal(k.item(near.id).status, 'damaged');
});

test('battle:apply: planlanan ve dogrulanmamis ikona dokunulmaz; konumu degismis ve silinmis tesis atlanir (baslik soyler); hasarliyken 60 yok eder', () => {
  const k = setup();
  const shooter = base(k);
  const target = plant(k);
  const planned = k.mk('Planlanan', 20.5, { status: 'planned', economy: { kind: 'farm', owner: 'BWA' } });
  const unver = k.mk('Belirsiz', 19.5, { status: 'unverified', economy: { kind: 'farm', owner: 'BWA' } });
  const moved = k.mk('Taşınan', 20.2, { economy: { kind: 'farm', owner: 'BWA' } });
  const gone = k.mk('Silinen', 19.8, { economy: { kind: 'farm', owner: 'BWA' } });
  const hurt = k.mk('Hasarlı', 20.1, { status: 'damaged', economy: { kind: 'custom', owner: 'BWA' } });
  const b = k.run('battle:strike', { shooters: [shooter.id], target: target.id, seed: 1, salvos: 2 }, k.ctx()).data.battle;
  const ids = new Set(b.facilities.map((x) => x.itemId));
  for (const it of [planned, unver, moved, gone, hurt]) assert.ok(ids.has(it.id), it.title);
  assert.ok(b.facilities.find((x) => x.itemId === hurt.id).damage >= 60);
  k.run('item:update', { id: moved.id, patch: { geometry: { type: 'Point', coordinates: [35.3, 33] } } });
  k.run('item:delete', { id: gone.id });
  const res = k.run('battle:apply', { id: b.id });
  assert.equal(k.item(planned.id).status, 'planned');
  assert.equal(k.item(unver.id).status, 'unverified');
  assert.equal(k.item(moved.id).status, 'active', 'tasinan tesis atlandi');
  assert.equal(k.item(hurt.id).status, 'destroyed', 'hasarliyken 60 ve ustu');
  assert.equal(res.data.facilitiesSkipped, 2);
  assert.match(res.log.title, /2 tesis değiştiği için atlandı/);
  assert.match(res.log.titleEn, /2 facilities were skipped because they changed/);
  assert.equal(k.s.battles.find((x) => x.id === b.id).applied, true, 'rapor yine uygulanir');
});

test('yan hasar catismada da: garnizonlu tesis kendi ikonuna gelen atesten; uygulaninca birlik ve tesis durumu birlikte', () => {
  const k = setup();
  const attack = k.mk('Saldıran', 0, { factionId: k.fa.id, forces: [{ typeId: k.tank.id, count: 80 }, { typeId: k.how.id, count: 60 }] });
  const port = k.mk('Liman', 1.5, { factionId: k.fb.id, forces: [{ typeId: k.inf.id, count: 150 }], economy: { kind: 'port', owner: 'BWA' } });
  const plant2 = plant(k, 'Rafineri', 3);
  const far = plant(k, 'Uzak', 40);
  const b = k.run('battle:simulate', { sideA: [attack.id], sideB: [port.id], rounds: 6, seed: 3 }, k.ctx()).data.battle;
  const row = (id) => (b.facilities || []).find((x) => x.itemId === id);
  assert.ok(row(port.id) && row(port.id).damage > 0, 'garnizonlu tesis');
  assert.ok(row(plant2.id), 'yakindaki tesis');
  assert.equal(row(far.id), undefined, 'uzaktaki tesis yok');
  assert.ok(b.facilities.every((x) => !x.direct));
  k.run('battle:apply', { id: b.id });
  assert.ok(['damaged', 'destroyed'].includes(k.item(port.id).status) || row(port.id).damage < 30);
});

test('bulten: herkese acik olmayan tesisin adi yazilmaz; acik tesisin adi yazilir; rapor ozeti adi tasir', () => {
  const k = setup();
  const shooter = base(k);
  const hidden = plant(k, 'Gizli Nükleer Tesis', 20, {}, k.secret);
  const b = k.run('battle:strike', { shooters: [shooter.id], target: hidden.id, seed: 2 }, k.ctx()).data.battle;
  assert.match(b.summary.text, /Gizli Nükleer Tesis/, 'Kriz Masasinin ozeti');
  assert.equal(b.news.tr.includes('Gizli Nükleer Tesis'), false);
  assert.equal(b.news.en.includes('Gizli Nükleer Tesis'), false);
  assert.match(b.news.tr, /bir tesis/);
  assert.match(b.news.en, /a facility/);
  const shown = plant(k, 'Açık Liman', 21);
  const c = k.run('battle:strike', { shooters: [shooter.id], target: shown.id, seed: 2 }, k.ctx()).data.battle;
  assert.match(c.news.tr, /Açık Liman/);
});

test('bilanco: yapi satiri birlik kaybi ve taraf sayilmaz', () => {
  const k = setup();
  const shooter = base(k);
  const target = plant(k);
  const b = k.run('battle:strike', { shooters: [shooter.id], target: target.id, seed: 1, salvos: 3 }, k.ctx()).data.battle;
  k.run('battle:apply', { id: b.id });
  const report = k.s.battles.find((x) => x.id === b.id);
  const tally = tallyReports([report], { factions: k.s.factions });
  assert.equal(tally.counted, 1);
  const rows = tally.rows || [];
  assert.equal(rows.some((r) => r.factionId === UNKNOWN_FACTION), false, 'belirsiz taraf satiri yok');
  assert.equal(rows.reduce((n, r) => n + (r.vehicles || 0) + (r.damaged || 0) + (r.personnel || 0), 0), 0, 'kayip yok');
});

// Duzeltme 1B-1: ayni raporun birlik kaybi tesisi "zaten hasarli" yapmaz. Esik uygulamadan onceki halle olculur; iki sonucun agiri
test('battle:apply: garnizonlu tesiste ayni rapor iki kez sayilmaz; 60-99 puan calisan tesisi yok etmez, birlik kaybi da hasarli yapar', () => {
  const k = setup();
  const shooter = k.mk('Üs', 0, { factionId: k.fa.id, forces: [{ typeId: k.how.id, count: 120 }] });
  const port = k.mk('Liman', 15, { factionId: k.fb.id, forces: [{ typeId: k.inf.id, count: 300 }], economy: { kind: 'port', owner: 'BWA' } });
  const b = k.run('battle:strike', { shooters: [shooter.id], target: port.id, seed: 57, salvos: 3 }, k.ctx()).data.battle;
  const row = b.facilities.find((x) => x.itemId === port.id);
  assert.ok(row && !row.direct && row.damage >= 60 && row.damage < 100, `on kosul: yan hasar 60-99 (${row && row.damage})`);
  const res = k.run('battle:apply', { id: b.id });
  const left = (k.item(port.id).forces || []).reduce((n, x) => n + x.count, 0);
  assert.ok(left > 0 && left < 300 * 0.7, `on kosul: birlik kaybi hasarli yapar, birlik kalir (${left})`);
  assert.equal(k.item(port.id).status, 'damaged', 'calisan tesise 77 puan hasarli yapar, yok etmez');
  assert.equal(res.data.facilities, 1, 'baslik tesisi hasar almis sayar');
  // uygulamadan once zaten hasarli olan garnizonlu tesiste ayni puan yok eder
  k.undo();
  k.run('item:update', { id: port.id, patch: { status: 'damaged' } });
  k.run('battle:apply', { id: b.id });
  assert.equal(k.item(port.id).status, 'destroyed', 'onceden hasarliyken 60 ve ustu');
});

// Duzeltme 1B-2: gizleme garnizonlu tesiste de; ad yalniz hedef basligi kalibinda degisir, saldiranin adi ve oteki sozcukler kalir
test('bulten: garnizonlu gizli tesisin adi yazilmaz; saldiranla ayni adli ya da sik sozcuk adli tesiste yalniz hedef gizlenir', () => {
  const k = setup();
  const shooter = base(k);
  const manned = plant(k, 'Gizli Nükleer Tesis', 20, { factionId: k.fb.id, forces: [{ typeId: k.inf.id, count: 10 }] }, k.secret);
  const a = k.run('battle:strike', { shooters: [shooter.id], target: manned.id, seed: 2 }, k.ctx()).data.battle;
  assert.match(a.summary.text, /Gizli Nükleer Tesis/, 'Kriz Masasinin ozeti adi tasir');
  for (const x of [a.news.tr, a.news.en]) assert.equal(x.includes('Gizli Nükleer Tesis'), false, x);
  assert.match(a.news.tr, /Kuzey, bir tesis hedefini/);
  assert.match(a.news.en, /Kuzey struck a facility from afar/);
  // saldiran tarafla ayni ad
  const twin = plant(k, 'Kuzey', 20.5, {}, k.secret);
  const b = k.run('battle:strike', { shooters: [shooter.id], target: twin.id, seed: 2 }, k.ctx()).data.battle;
  assert.ok(b.news.tr.startsWith('Kuzey, bir tesis hedefini uzaktan vurdu'), b.news.tr);
  assert.ok(b.news.en.startsWith('Kuzey struck a facility from afar'), b.news.en);
  // metinde baska yerde de gecen kisa ad: yalniz hedef basligi degisir
  const word = plant(k, 'tesis', 19.5, {}, k.secret);
  const c = k.run('battle:strike', { shooters: [shooter.id], target: word.id, seed: 2 }, k.ctx()).data.battle;
  const expectTr = c.summary.text.replace('Kuzey, tesis hedefini', 'Kuzey, bir tesis hedefini');
  assert.notEqual(expectTr, c.summary.text, 'on kosul: ozet hedef kalibini tasir');
  assert.ok(c.summary.text.split('tesis').length > 2, 'on kosul: ad ozetin baska yerinde de gecer');
  assert.ok(c.news.tr.startsWith(expectTr), c.news.tr);
});

test('SPEC-v48 A2: gizli tesisin Ingilizce adi da bultene girmez; acik tesis her dilde kendi adiyla', () => {
  const k = setup();
  const shooter = base(k);
  const fire = (target) => k.run('battle:strike', { shooters: [shooter.id], target: target.id, seed: 2 }, k.ctx()).data.battle;
  const hidden = plant(k, 'Gizli Rafineri', 20, { titleEn: 'Secret Refinery', economy: { kind: 'refinery' } }, k.secret);
  const a = fire(hidden);
  assert.match(a.summary.text, /Gizli Rafineri/);
  assert.match(a.summary.textEn, /Secret Refinery/);
  for (const x of [a.news.tr, a.news.en]) assert.doesNotMatch(x, /Gizli Rafineri|Secret Refinery/);
  assert.match(a.news.en, /a facility/);
  const b = fire(plant(k, 'Açık Liman', 21, { titleEn: 'Open Port' }));
  assert.match(b.news.tr, /Açık Liman/);
  assert.match(b.news.en, /Open Port/);
  assert.doesNotMatch(b.news.en, /Açık Liman/);
});
