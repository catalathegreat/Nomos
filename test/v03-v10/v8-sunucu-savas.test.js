// SPEC-v8 sunucu tarafi (docs/SPEC-v8.md 3): sarsilma alani (shaken) semada, op'larda, motor girdisinde, battle:apply'da ve
// gorunurlukte; yeni denge anahtarlari op uzerinden. Kurgusal Model BM kriz oyunu: savas mekanigi oyun dengesidir.
// Motor sahtedir (ctx.simulate) ya da gercek (shared/combat.js), adiyla belirtilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { filterStateFor, viewOfItem } from '../../shared/visibility.js';
import { normalizeItem } from '../../shared/schema.js';
import { simulateBattle } from '../../shared/combat.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });

// Sahte motor: A yani kazanir; B'nin birimleri cekilir (withdrew), A'nin birimleri toparlanir (recovered). marks false iken
// rapor bu alanlari tasimaz (eski rapor gibi)
function fakeSimulate({ marks = true } = {}) {
  const calls = [];
  const fn = (input) => {
    calls.push(input);
    return {
      id: 'b_motordenid', seed: input.seed, rounds: input.rounds,
      sides: input.sides.map((side, i) => ({
        key: side.key, posture: side.posture, factions: [], broken: i === 1,
        units: side.units.map((u) => ({
          itemId: u.itemId, title: u.title,
          ...(marks && i === 1 ? { withdrew: true } : {}),
          ...(marks && i === 0 ? { recovered: true } : {}),
          lines: u.lines.map((l) => ({ typeId: l.typeId, name: 'x', category: 'infantry', before: l.count, after: l.count, lost: 0 })),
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
  const s = newSessionData({ name: 'Savaş v8', admin });
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH });
  const o = makeProfile({ username: 'gozlemci', displayName: 'Gözlemci', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d, o);
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const runAs = (p, kind, payload = {}, ctx) => applyOp(s, p, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Mavi Ordu' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl Ordu' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const inf = run('unitType:create', { unitType: { name: 'Gizli Piyade', category: 'infantry' } }).data.unitType;
  const tank = run('unitType:create', { unitType: { name: 'Gizli Tank', category: 'tank' } }).data.unitType;
  const mk = (extra) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(), ...extra } }).data.item;
  const blue = mk({ title: 'Mavi Tugay', factionId: fa.id, forces: [{ typeId: tank.id, count: 50 }], geometry: pt(35.5, 33.9) });
  const red = mk({ title: 'Kızıl Alay', factionId: fb.id, forces: [{ typeId: inf.id, count: 300 }], geometry: pt(35.52, 33.9) });
  return { s, admin, d, o, run, runAs, open, fa, fb, inf, tank, mk, blue, red };
}

const itemOf = (s, id) => s.items.find((i) => i.id === id);

test('sema: shaken yalniz ikonda ve yalniz true iken yazilir; eski ikon alansiz acilir', () => {
  const base = { layerId: 'l_aaaaaaaa', geometry: pt() };
  assert.equal(normalizeItem({ ...base, type: 'marker', shaken: true }).shaken, true);
  for (const v of [false, 'true', 1, null, undefined]) assert.equal('shaken' in normalizeItem({ ...base, type: 'marker', shaken: v }), false, String(v));
  assert.equal('shaken' in normalizeItem({ ...base, type: 'label', shaken: true }), false);
  assert.equal('shaken' in normalizeItem({ ...base, type: 'marker' }), false);
});

test('op: Kriz Masasi shaken yazar ve kaldirir; ikon olmayana reddedilir; delege yazamaz; delege kopyasi degismez', () => {
  const { s, d, run, runAs, open, blue } = setup();
  const t0 = itemOf(s, blue.id).updatedAt;
  run('item:update', { id: blue.id, patch: { shaken: true } });
  assert.equal(itemOf(s, blue.id).shaken, true);
  assert.equal(itemOf(s, blue.id).updatedAt, t0, 'delegenin gormedigi alan: updatedAt ayni');
  run('item:update', { id: blue.id, patch: { shaken: false } });
  assert.equal('shaken' in itemOf(s, blue.id), false);
  const label = run('item:create', { item: { type: 'label', layerId: open.id, geometry: pt(), title: 'Yazı' } }).data.item;
  assert.throws(() => run('item:update', { id: label.id, patch: { shaken: true } }), (e) => /ikonlara/.test(e.message) && /icons/.test(e.messageEn));
  // Delege alan yazamaz (izinli alan degil): ya reddedilir ya da alan yok sayilir
  const before = JSON.stringify(itemOf(s, blue.id));
  try { runAs(d, 'item:update', { id: blue.id, patch: { shaken: true } }); } catch { /* izinsiz */ }
  assert.equal(JSON.stringify(itemOf(s, blue.id)), before);
});

test('motor girdisi: sarsilmis ikon shaken: true ile gider, digerleri alansiz', () => {
  const { run, blue, red } = setup();
  run('item:update', { id: blue.id, patch: { shaken: true } });
  const sim = fakeSimulate();
  run('battle:simulate', { sideA: [blue.id], sideB: [red.id] }, { simulate: sim });
  const [a, b] = sim.calls[0].sides.map((x) => x.units[0]);
  assert.equal(a.shaken, true);
  assert.equal('shaken' in b, false);
});

test('battle:apply: withdrew sarsar, recovered toparlar; bu alanlari tasimayan eski rapor sarsilmaya dokunmaz', () => {
  const { s, run, blue, red } = setup();
  run('item:update', { id: blue.id, patch: { shaken: true } });
  const rep = run('battle:simulate', { sideA: [blue.id], sideB: [red.id] }, { simulate: fakeSimulate() }).data.battle;
  run('battle:apply', { id: rep.id });
  assert.equal(itemOf(s, red.id).shaken, true, 'cekilen ikon sarsildi');
  assert.equal('shaken' in itemOf(s, blue.id), false, 'kazanan sarsilmis ikon toparlandi');
  // Eski rapor: kimse sarsilmaz, sarsilmis kalan kalir
  run('item:update', { id: blue.id, patch: { shaken: true } });
  const old = run('battle:simulate', { sideA: [blue.id], sideB: [red.id] }, { simulate: fakeSimulate({ marks: false }) }).data.battle;
  run('battle:apply', { id: old.id });
  assert.equal(itemOf(s, blue.id).shaken, true);
  assert.equal(itemOf(s, red.id).shaken, true);
});

test('gercek motorla: kirilan yanin ikonu sarsilir, sonraki catismada ateşi %10 az ve notu raporda; kazanan sarsilmaz', () => {
  const { s, run, blue, red } = setup();
  const ctx = { simulate: simulateBattle };
  const rep = run('battle:simulate', { sideA: [blue.id], sideB: [red.id], rounds: 10, seed: 2 }, ctx).data.battle;
  const broken = rep.sides.find((x) => x.broken);
  assert.ok(broken, 'bir yan kirilir');
  run('battle:apply', { id: rep.id });
  const loser = broken.key === 'A' ? blue : red;
  const winner = broken.key === 'A' ? red : blue;
  assert.equal(itemOf(s, loser.id).shaken, true);
  assert.equal('shaken' in itemOf(s, winner.id), false);
  const next = run('battle:simulate', { sideA: [blue.id], sideB: [red.id], rounds: 1, seed: 3 }, ctx).data.battle;
  assert.ok(next.notes.some((n) => n.tr.startsWith('Sarsılmış: ') && n.en.startsWith('Shaken: ')), JSON.stringify(next.notes));
});

test('sizinti: shaken delegeye, gozlemciye ve "taraf gozuyle bak"a hicbir yoldan gitmez', () => {
  const { s, d, o, run, blue, red } = setup();
  run('item:update', { id: blue.id, patch: { shaken: true } });
  run('item:update', { id: red.id, patch: { shaken: true, forcesHidden: false } });
  const full = buildFullState(s);
  assert.equal(full.items.find((x) => x.id === blue.id).shaken, true, 'Kriz Masasi alir');
  for (const p of [d, o]) {
    // Sunucunun profile gonderdigi durum ve istemcinin "taraf gozuyle bak" suzgeci ayni fonksiyondur (shared/visibility.js)
    const st = filterStateFor(full, p);
    assert.equal(JSON.stringify(st).includes('"shaken"'), false, p.role);
    const item = viewOfItem(p, itemOf(s, red.id), s.layers.find((l) => l.id === itemOf(s, red.id).layerId), s.unitTypes);
    assert.equal('shaken' in item, false, p.role);
  }
  // Kriz Masasinin tam durumundan taraf gozuyle bakis (istemci admin durumunu suzer)
  const asParty = filterStateFor(structuredClone(full), { ...d, groupIds: [] });
  assert.equal(JSON.stringify(asParty).includes('"shaken"'), false);
});

test('tasima: shaken kriz turu ve proje dosyasiyla gelir; bilmeyen eski dosya alansiz acilir', () => {
  const { s, run, blue } = setup();
  run('item:update', { id: blue.id, patch: { shaken: true } });
  const snap = run('snapshot:create', { name: 'Tur 1' }).data.snapshot;
  run('item:update', { id: blue.id, patch: { shaken: false } });
  run('snapshot:restore', { id: snap.id });
  assert.equal(itemOf(s, blue.id).shaken, true);
  const { tokens, ...rest } = s;
  void tokens;
  const project = { format: PROJECT_FORMAT, version: PROJECT_VERSION, ...JSON.parse(JSON.stringify(rest)) };
  const back = sessionFromProject(project);
  assert.equal(back.items.find((x) => x.id === blue.id).shaken, true);
  const old = structuredClone(project);
  for (const it of old.items) delete it.shaken;
  assert.equal(sessionFromProject(old).items.some((x) => 'shaken' in x), false);
});

test('denge: yeni anahtarlar op uzerinden yazilir, sinira cekilir, motor girdisine gider', () => {
  const { s, run, blue, red } = setup();
  run('session:balance', { patch: { cohesion: 5, veteranRule: 1 } });
  assert.equal(s.balance.cohesion, 2);
  assert.equal(s.balance.veteranRule, 1);
  const sim = fakeSimulate();
  run('battle:simulate', { sideA: [blue.id], sideB: [red.id] }, { simulate: sim });
  assert.equal(sim.calls[0].balance.cohesion, 2);
  assert.equal(sim.calls[0].balance.veteranRule, 1);
  run('session:balance', { reset: true });
  // Varsayilana donen SPEC-v8 anahtari saklanmaz (gece dogrulamasi S-1); cohesion yeni komitede 1'dir (SPEC-v46 O10)
  assert.equal(s.balance.cohesion, 1);
  assert.equal('veteranRule' in s.balance, false);
});
