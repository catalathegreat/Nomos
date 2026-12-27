// SPEC-v15 4, kol B: savas bilancosunun sunucu tarafi. Kurgusal Model BM kriz haritasi masa oyunu; "kayip" oyunun
// soyut puanidir. storeReport yeni raporlara yalniz basis ikonlari icin unitFactions yazar (catisma ve uzaktan vurus),
// normalizeBattle alani temizler, alan delege kopyasina hic gitmez, geri al / kriz turu / proje dosyasi bilancoyu
// izler. Motor gercektir (shared/combat.js simulateBattle).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { filterStateFor } from '../../shared/visibility.js';
import { normalizeBattle } from '../../shared/schema.js';
import { simulateBattle } from '../../shared/combat.js';
import { tallyReports } from '../../shared/casualty.js';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const KM = 111.19;
const TAB = 'sekmeAnahtari_0000001';
const ctx = { simulate: simulateBattle };

function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Bilanço', admin });
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const o = makeProfile({ username: 'gozlemci', displayName: 'Gözlemci', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d, o);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, c = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, c);
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const hist = (dir) => act(dir === 'undo' ? 'history:undo' : 'history:redo', {}, { history: history.forTab(s, admin, TAB) });
  const layer = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = act('faction:create', { faction: { name: 'Kuzey' } }).data.faction;
  const fb = act('faction:create', { faction: { name: 'Güney' } }).data.faction;
  const fc = act('faction:create', { faction: { name: 'Batı' } }).data.faction;
  act('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  act('faction:relation', { a: fc.id, b: fb.id, relation: 'hostile' });
  act('faction:relation', { a: fa.id, b: fc.id, relation: 'ally' });
  const type = (name, category, extra = {}) => act('unitType:create', { unitType: { name, category, ...extra } }).data.unitType;
  const inf = type('Piyade', 'infantry');
  const tank = type('Tank', 'tank');
  const how = type('Obüs', 'artillery', { rangeKm: 30 });
  const jet = type('Jet', 'fighter', { scores: { stealth: 0 } });
  const sam = type('SAM', 'sam', { rangeKm: 60, scores: { detection: 90 } });
  const mk = (title, factionId, km, forces, north = 0) => act('item:create', {
    item: { type: 'marker', layerId: layer.id, title, factionId, forces, geometry: { type: 'Point', coordinates: [35 + km / KM, 33 + north / KM] } },
  }).data.item;
  return { s, admin, d, o, act, hist, fa, fb, fc, inf, tank, how, jet, sam, mk };
}

const tallyOf = (s) => tallyReports(s.battles, { factions: s.factions, itemFactions: new Map(s.items.map((it) => [it.id, it.factionId])) });

test('battle:simulate: unitFactions her basis ikonunu simulasyon anindaki tarafiyla tasir (iki tarafli yan dahil)', () => {
  const { s, act, fa, fb, fc, inf, tank, mk } = scene();
  const a1 = mk('Kuzey Tugay', fa.id, 0, [{ typeId: inf.id, count: 800 }]);
  const a2 = mk('Batı Zırhlı', fc.id, 0.5, [{ typeId: tank.id, count: 30 }]);
  const b1 = mk('Güney Alay', fb.id, 1, [{ typeId: inf.id, count: 400 }, { typeId: tank.id, count: 60 }]);
  const b = act('battle:simulate', { sideA: [a1.id, a2.id], sideB: [b1.id], rounds: 6, seed: 7 }, ctx).data.battle;
  assert.deepEqual(b.unitFactions, { [a1.id]: fa.id, [a2.id]: fc.id, [b1.id]: fb.id });
  assert.deepEqual(Object.keys(b.unitFactions).sort(), b.basis.map((x) => x.itemId).sort(), 'yalniz basis kimlikleri');
  // ikon sonradan baska tarafa gecse de rapor simulasyon anini tutar; bilanco ona gore yazar
  act('item:update', { id: a2.id, patch: { factionId: fa.id } });
  act('battle:apply', { id: b.id });
  const t = tallyOf(s);
  const lostC = b.sides[0].units.find((u) => u.itemId === a2.id).lines.reduce((n, l) => n + Math.max(0, l.lost - (l.damaged || 0)), 0);
  assert.ok(lostC > 0, 'Bati zirhlisi arac kaybeder');
  assert.equal(t.rows.find((r) => r.factionId === fc.id).vehicles, lostC);
});

test('battle:strike: unitFactions yalniz basis (vuran, hedef); haritaya yazilmayan perdeleyici damgasiz', () => {
  const { act, fa, fb, jet, inf, sam, mk } = scene();
  const base = mk('Üs', fa.id, 0, [{ typeId: jet.id, count: 60 }]);
  const target = mk('Hedef', fb.id, 100, [{ typeId: inf.id, count: 500 }]);
  const shield = mk('Kalkan', fb.id, 50, [{ typeId: sam.id, count: 30 }], 20);
  const b = act('battle:strike', { shooters: [base.id], target: target.id, seed: 5, salvos: 3 }, ctx).data.battle;
  assert.ok(b.sides[1].units.some((u) => u.itemId === shield.id), 'perdeleyici raporda');
  assert.equal(shield.id in b.unitFactions, false);
  assert.equal(b.unitFactions[base.id], fa.id);
  assert.equal(b.unitFactions[target.id], fb.id);
  for (const id of Object.keys(b.unitFactions)) assert.ok(b.basis.some((x) => x.itemId === id));
});

test('normalizeBattle: bozuk unitFactions temizlenir, 480 giris siniri (SPEC-v25 6.3), eski rapor alan almaz', () => {
  const base = { id: 'b_aaaaaa', sides: [{ units: [] }, { units: [] }] };
  assert.equal('unitFactions' in normalizeBattle(base), false, 'alan yoksa eklenmez');
  for (const bad of [[], 'x', 5, null, { i_aaaaaa: 5 }, { 'kötü anahtar': 'f_aaaaaa' }, { i_aaaaaa: 'kötü değer' }, { __proto__x: 'f_aaaaaa' }]) {
    assert.equal('unitFactions' in normalizeBattle({ ...base, unitFactions: bad }), false, JSON.stringify(bad));
  }
  const mixed = normalizeBattle({ ...base, unitFactions: { i_aaaaaa: 'f_aaaaaa', i_bbbbbb: 7, X_cccccc: 'f_aaaaaa', i_dddddd: 'f_dddddd' } });
  assert.deepEqual(mixed.unitFactions, { i_aaaaaa: 'f_aaaaaa', i_dddddd: 'f_dddddd' });
  const many = Object.fromEntries(Array.from({ length: 530 }, (_, i) => [`i_${String(i).padStart(6, '0')}`, 'f_aaaaaa']));
  assert.equal(Object.keys(normalizeBattle({ ...base, unitFactions: many }).unitFactions).length, 480);
  const proto = normalizeBattle({ ...base, unitFactions: JSON.parse('{"__proto__": "f_aaaaaa", "i_aaaaaa": "f_aaaaaa"}') });
  assert.deepEqual(Object.keys(proto.unitFactions), ['i_aaaaaa']);
});

test('delege, gozlemci ve sunum kopyasinda battles ve unitFactions yok', async () => {
  const { s, d, o, act, fa, fb, inf, mk } = scene();
  const a1 = mk('Kuzey Tugay', fa.id, 0, [{ typeId: inf.id, count: 800 }]);
  const b1 = mk('Güney Alay', fb.id, 1, [{ typeId: inf.id, count: 400 }]);
  const b = act('battle:simulate', { sideA: [a1.id], sideB: [b1.id], seed: 3 }, ctx).data.battle;
  act('battle:apply', { id: b.id });
  const full = buildFullState(s);
  assert.ok(JSON.stringify(full).includes('"unitFactions"'), 'Kriz Masasi alir');
  // sunum kipinin izleyicisi (public/js/store.js PUBLIC_VIEWER ile ayni bicim)
  const PUBLIC_VIEWER = { id: '\u0000public-viewer', role: 'observer', username: '', displayName: '', displayNameEn: '', groupIds: [], canEdit: false };
  for (const p of [d, o, PUBLIC_VIEWER]) {
    const view = filterStateFor(structuredClone(full), p);
    const text = JSON.stringify(view);
    assert.equal('battles' in view, false, p.role || 'sunum');
    assert.equal(text.includes('unitFactions'), false);
    assert.equal(text.includes(b.id), false, 'rapor kimligi de gitmez');
  }
});

test('battle:apply geri alininca bilanco bosalir, ileri alininca doner', () => {
  const { s, act, hist, fa, fb, inf, mk } = scene();
  const a1 = mk('Kuzey Tugay', fa.id, 0, [{ typeId: inf.id, count: 800 }]);
  const b1 = mk('Güney Alay', fb.id, 1, [{ typeId: inf.id, count: 400 }]);
  const b = act('battle:simulate', { sideA: [a1.id], sideB: [b1.id], seed: 3 }, ctx).data.battle;
  act('battle:apply', { id: b.id });
  const full = tallyOf(s);
  assert.equal(full.counted, 1);
  assert.ok(full.totals.personnel > 0);
  hist('undo');
  assert.equal(s.battles.find((x) => x.id === b.id).applied, false);
  assert.equal(tallyOf(s).counted, 0);
  assert.equal(tallyOf(s).rows.length, 0);
  hist('redo');
  assert.deepEqual(tallyOf(s).totals, full.totals);
});

test('kriz turuna donus: o turdan sonra uygulanan catisma bilancodan cikar', () => {
  const { s, act, fa, fb, inf, mk } = scene();
  const a1 = mk('Kuzey Tugay', fa.id, 0, [{ typeId: inf.id, count: 800 }]);
  const b1 = mk('Güney Alay', fb.id, 1, [{ typeId: inf.id, count: 400 }]);
  const first = act('battle:simulate', { sideA: [a1.id], sideB: [b1.id], seed: 3 }, ctx).data.battle;
  act('battle:apply', { id: first.id });
  const before = tallyOf(s);
  const round = act('snapshot:create', { name: 'Tur 1' }).data.snapshot;
  const second = act('battle:simulate', { sideA: [a1.id], sideB: [b1.id], seed: 4 }, ctx).data.battle;
  act('battle:apply', { id: second.id });
  assert.equal(tallyOf(s).counted, 2);
  act('snapshot:restore', { id: round.id });
  const after = tallyOf(s);
  assert.equal(after.counted, 1);
  assert.deepEqual(after.totals, before.totals);
});

test('proje dosyasi disa/ice aktarimi unitFactions alanini korur; eski bicimli rapor alan kazanmaz', () => {
  const { s, act, fa, fb, inf, mk } = scene();
  const a1 = mk('Kuzey Tugay', fa.id, 0, [{ typeId: inf.id, count: 800 }]);
  const b1 = mk('Güney Alay', fb.id, 1, [{ typeId: inf.id, count: 400 }]);
  const b = act('battle:simulate', { sideA: [a1.id], sideB: [b1.id], seed: 3 }, ctx).data.battle;
  act('battle:apply', { id: b.id });
  // eski bicimli rapor: unitFactions yok
  const old = structuredClone(s.battles[0]);
  old.id = 'b_eskirapor1';
  delete old.unitFactions;
  s.battles.push(old);
  const { tokens, ...rest } = s;
  void tokens;
  const back = sessionFromProject({ format: PROJECT_FORMAT, version: PROJECT_VERSION, ...JSON.parse(JSON.stringify(rest)) });
  assert.deepEqual(back.battles.find((x) => x.id === b.id).unitFactions, b.unitFactions);
  assert.equal('unitFactions' in back.battles.find((x) => x.id === 'b_eskirapor1'), false);
  // eski rapor taraf yedegiyle (yanin tek tarafi) ayni sayilari verir
  const t = tallyReports(back.battles, { factions: back.factions });
  assert.equal(t.counted, 2);
  for (const r of t.rows) assert.notEqual(r.factionId, '', 'belirsiz satir yok');
});
