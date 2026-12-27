// SPEC-v6 birlesme (docs/build/v6-birlesme.md): motor, sunucu ve arayuz arasindaki uyusma kararlari.
// Kurgusal Model BM kriz oyunu: savas mekanigi oyun dengesidir, gercek silah verisi yoktur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { normalizeBalance as schemaBalance, BALANCE_DEFAULTS, BALANCE_LIMITS } from '../../shared/schema.js';
import { normalizeBalance as engineBalance, DEFAULT_BALANCE, BALANCE_LIMITS as ENGINE_LIMITS, strikePlan } from '../../shared/strike.js';
import { simulateBattle } from '../../shared/combat.js';
import { newsText } from '../../shared/civil.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Birleşme', admin });
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH });
  const d2 = makeProfile({ username: 'delege2', displayName: 'Delege 2', role: 'delegate', passHash: FAKE_HASH });
  s.profiles.push(d, d2);
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const hidden = run('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const tank = run('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).data.unitType;
  return { s, admin, d, d2, run, hidden, fa, fb, tank };
}
const viewItem = (s, p, id) => filterStateFor(buildFullState(s), p).items.find((i) => i.id === id) || null;

test('intel:reveal: birlik listesi acik ikonda da yalniz istihbaratla goren taraf tahmini sayi gorur', () => {
  const { s, d, d2, run, hidden, fa, fb, tank } = setup();
  run('faction:update', { id: fa.id, patch: { parties: { profiles: [d.id, d2.id] } } });
  // d2 ikonu zaten goruyor (ozel gorunurluk), d hic gormuyor; liste acik (varsayilan)
  const it = run('item:create', { item: {
    type: 'marker', layerId: hidden.id, geometry: pt(), title: 'Üs', factionId: fb.id,
    visibility: { mode: 'custom', allowedProfiles: [d2.id] }, forces: [{ typeId: tank.id, count: 213 }],
  } }).data.item;
  assert.equal(viewItem(s, d, it.id), null);
  assert.equal(viewItem(s, d2, it.id).forcesView[0].count, 213);
  run('intel:reveal', { itemId: it.id, factionId: fa.id });
  const raw = s.items.find((x) => x.id === it.id);
  assert.deepEqual(raw.intel, { profiles: [d.id], groups: [] }, 'zaten izinli taraf intel listesine girmez');
  const vd = viewItem(s, d, it.id);
  assert.equal(vd.forcesView[0].approx, true);
  assert.notEqual(vd.forcesView[0].count, 213);
  assert.equal(viewItem(s, d2, it.id).forcesView[0].count, 213, 'eski taraf kesin sayiyi gormeye devam eder');
  assert.equal(viewItem(s, d2, it.id).forcesView[0].approx, undefined);
  // ayni ikon her seferinde ayni tahmin
  assert.deepEqual(viewItem(s, d, it.id).forcesView, vd.forcesView);
});

test('intel listesi degisince updatedAt ilerler (acik listede kimin tahmini gordugu degisir)', () => {
  const { s, d, run, hidden, fa, fb, tank } = setup();
  run('faction:update', { id: fa.id, patch: { parties: { profiles: [d.id] } } });
  const it = run('item:create', { item: { type: 'marker', layerId: hidden.id, geometry: pt(), title: 'Üs', factionId: fb.id, forces: [{ typeId: tank.id, count: 50 }] } }).data.item;
  const before = s.items.find((x) => x.id === it.id).updatedAt;
  const res = run('intel:reveal', { itemId: it.id, factionId: fa.id });
  assert.equal(res.data.changed, true);
  assert.ok(s.items.find((x) => x.id === it.id).updatedAt >= before);
});

test('denge: sema ve motor ayni varsayilan ve sinirlari kullanir, motor sunucunun degerini degistirmez', () => {
  assert.deepEqual({ ...BALANCE_DEFAULTS }, { ...DEFAULT_BALANCE });
  assert.deepEqual(Object.fromEntries(Object.entries(BALANCE_LIMITS)), Object.fromEntries(Object.entries(ENGINE_LIMITS)));
  let x = 12345;
  const rnd = () => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return x / 0x100000000; };
  for (let i = 0; i < 500; i++) {
    const raw = {};
    for (const [k, [lo, hi]] of Object.entries(BALANCE_LIMITS)) if (rnd() < 0.8) raw[k] = lo - 1 + rnd() * (hi - lo + 2);
    const stored = schemaBalance(raw);
    assert.deepEqual(engineBalance(stored), stored);
  }
});

test('strikePlan: sunucunun ham oturum dengesi ile istemcinin sinirlanmis kopyasi ayni plani verir', () => {
  const unitTypes = [
    { id: 'u_jet', name: 'Jet', category: 'fighter' },
    { id: 'u_sam', name: 'SAM', category: 'sam' },
    { id: 'u_inf', name: 'Piyade', category: 'infantry' },
  ];
  const mk = (id, factionId, lng, lat, typeId, count) => ({
    id, type: 'marker', factionId, geometry: pt(lng, lat), forces: [{ typeId, count }],
  });
  const items = [mk('i_a', 'f_a', 33.0, 39.0, 'u_jet', 8), mk('i_b', 'f_b', 34.0, 39.5, 'u_inf', 500),
    mk('i_c', 'f_b', 34.3, 39.6, 'u_sam', 4), mk('i_d', 'f_b', 35.5, 39.5, 'u_jet', 6)];
  const relations = { 'f_a|f_b': 'hostile' };
  // istemci (public/js/battle.js balanceOf) sunucunun sakladigi degeri sinirlarla yeniden keser
  const clientClamp = (raw) => Object.fromEntries(Object.entries(BALANCE_DEFAULTS).map(([k, def]) => {
    const [lo, hi] = BALANCE_LIMITS[k];
    const n = Number(raw[k]);
    return [k, Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def];
  }));
  for (const raw of [{}, { standoffKm: 150, seadKm: 20, interceptKm: 20 }, { interceptKm: 600, standoffKm: 10 }, { lossRate: 3, trench: 0.6 }]) {
    const stored = schemaBalance(raw);
    for (const approach of ['standoff', 'close', 'sead']) {
      const args = { items, unitTypes, relations, shooterIds: ['i_a'], targetId: 'i_b', approach };
      const server = strikePlan({ ...args, balance: stored });
      const client = strikePlan({ ...args, balance: clientClamp(stored) });
      assert.deepEqual(JSON.parse(JSON.stringify(client)), JSON.parse(JSON.stringify(server)), `${approach} ${JSON.stringify(raw)}`);
      assert.ok(server.shooters[0].strikeRows.length > 0, 'plan bos degil');
    }
  }
  // denge plani gercekten degistiriyor (onleme ucagi 20 km sinirinda kalkmaz, 600 km'de kalkar)
  const fighters = (b) => strikePlan({ items, unitTypes, relations, shooterIds: ['i_a'], targetId: 'i_b', approach: 'close', balance: schemaBalance(b) })
    .defenders.filter((x) => x.fighters).length;
  assert.equal(fighters({ interceptKm: 20 }), 0);
  assert.equal(fighters({ interceptKm: 600 }), 1);
});

test('rapor: ates eden ikonda ammoBefore ve ammoAfter birlikte; sunucu raporu oyun tarihini tasir', () => {
  const unitTypes = [{ id: 'u_inf', name: 'Piyade', category: 'infantry' }];
  const unit = (itemId, lng, extra = {}) => ({ itemId, title: itemId, factionId: itemId === 'a' ? 'f_a' : 'f_b', lat: 39, lng, lines: [{ typeId: 'u_inf', count: 400 }], ...extra });
  const r = simulateBattle({
    sides: [{ key: 'A', posture: 'attack', units: [unit('a', 33, { ammo: 60 })] }, { key: 'B', posture: 'defend', units: [unit('b', 33.02)] }],
    unitTypes, factions: [{ id: 'f_a', name: 'A' }, { id: 'f_b', name: 'B' }], rounds: 4, seed: 7,
  });
  const a = r.sides[0].units[0];
  assert.equal(a.ammoBefore, 60);
  assert.ok(a.ammoAfter < 60);

  const { s, run, fa, fb, tank } = setup();
  run('session:update', { patch: { settings: { gameDate: '2026-11-08' } } });
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const x = run('item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(35, 33), factionId: fa.id, forces: [{ typeId: tank.id, count: 10 }] } }).data.item;
  const y = run('item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(35.01, 33), factionId: fb.id, forces: [{ typeId: tank.id, count: 10 }] } }).data.item;
  const rep = run('battle:simulate', { sideA: [x.id], sideB: [y.id] }, { simulate: simulateBattle }).data.battle;
  assert.equal(rep.gameDate, '2026-11-08');
  assert.ok(s.battles.length === 1);
});

test('newsText: ayni yerlesim bir kez sayilir, Ingilizce tekil/cogul uyar', () => {
  const report = { mode: 'battle', sides: [{ label: 'Alfa', units: [{ itemId: 'a' }] }, { label: 'Bravo', units: [{ itemId: 'b1' }, { itemId: 'b2' }] }], summary: {} };
  const one = newsText({ report, civilians: [{ itemId: 'b1', place: 'Köy', placeEn: 'Village', casualties: 1 }] });
  assert.match(one.en, /an estimated 1 civilian casualty\./);
  const merged = newsText({ report, civilians: [
    { itemId: 'b1', place: 'Kuneytire', placeEn: 'Quneitra', casualties: 3 },
    { itemId: 'b2', place: 'Kuneytire', placeEn: 'Quneitra', casualties: 1 },
  ] });
  assert.match(merged.tr, /tahminen 4 sivil/);
  assert.doesNotMatch(merged.tr, /Diğer yerleşimler/);
  assert.match(merged.en, /4 civilian casualties/);
  const two = newsText({ report, civilians: [
    { itemId: 'b1', place: 'Kuneytire', placeEn: 'Quneitra', casualties: 3 },
    { itemId: 'b2', place: 'Köy', placeEn: 'Village', casualties: 2 },
  ] });
  assert.match(two.tr, /Diğer yerleşimler: Köy \(2\)\. Toplam tahmini sivil kayıp: 5\./);
});

test('newsText: iki yanin ayni yerlesimdeki kaybi ayri yanlara yazilir (denetim: Kuneytire ~2 ve ~1)', () => {
  const report = { sides: [{ key: 'A', label: 'İsrail Ordusu', units: [{ itemId: 'a' }] }, { key: 'B', label: 'Lübnan Ordusu', units: [{ itemId: 'b' }] }], summary: {} };
  const civilians = [
    { itemId: 'b', place: 'Kuneytire', placeEn: 'Quneitra', casualties: 2, by: 'A' },
    { itemId: 'a', place: 'Kuneytire', placeEn: 'Quneitra', casualties: 1, by: 'B' },
  ];
  const n = newsText({ report, civilians, gameDate: '2027-01-15' });
  assert.equal(n.tr, '15/01/2027: İsrail Ordusu ile Lübnan Ordusu arasında Kuneytire yakınlarında çatışma. İsrail Ordusu kuvvetlerinin ateşi tahminen 2 sivil kayba, Lübnan Ordusu kuvvetlerinin ateşi tahminen 1 sivil kayba yol açtı.');
  assert.equal(n.en, '15/01/2027: Clashes between İsrail Ordusu and Lübnan Ordusu near Quneitra. Fire from İsrail Ordusu forces caused an estimated 2 civilian casualties and fire from Lübnan Ordusu forces an estimated 1 civilian casualty.');
  assert.doesNotMatch(n.tr, /tahminen 3 sivil/);
});

test('sunucu + gercek motor + gercek sivil modulu: rapor satiri vuran yani tasir, bulten iki yani ayri yazar', async () => {
  const civil = await import('../../shared/civil.js');
  const { s, run, fa, fb } = setup();
  const art = run('unitType:create', { unitType: { name: 'Obüs', category: 'artillery' } }).data.unitType;
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const mk = (lng, factionId) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(lng, 33.89), factionId, forces: [{ typeId: art.id, count: 300 }] } }).data.item;
  // Beyrut'un iki yaninda iki topcu birbirine ates eder
  const x = mk(35.45, fa.id);
  const y = mk(35.56, fb.id);
  const places = [{ name: 'Beirut', nameTr: 'Beyrut', lat: 33.89, lng: 35.5, pop: 2000000 }];
  const rep = run('battle:simulate', { sideA: [x.id], sideB: [y.id], seed: 4, rounds: 3 }, {
    simulate: simulateBattle, civil: { civilianEstimate: civil.civilianEstimate, newsText: civil.newsText, places },
  }).data.battle;
  const byItem = Object.fromEntries(rep.civilians.map((c) => [c.itemId, c]));
  assert.equal(byItem[y.id].by, 'A');
  assert.equal(byItem[x.id].by, 'B');
  assert.match(rep.news.tr, new RegExp(`Mavi kuvvetlerinin ateşi tahminen ${byItem[y.id].casualties} sivil kayba`));
  assert.match(rep.news.tr, new RegExp(`Kızıl kuvvetlerinin ateşi tahminen ${byItem[x.id].casualties} sivil kayba`));
  assert.match(rep.news.en, /Fire from (Mavi|Kızıl) forces caused an estimated \d+ civilian casualt(y|ies) and fire from (Mavi|Kızıl) forces/);
  void s;
});
