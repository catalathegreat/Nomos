// SPEC-v6 sunucu tarafi (docs/SPEC-v6.md 1 ve 3): sema, yeni op'lar, battle:apply ekleri, gorunurluk (fortView, tahmini
// forcesView), delegeye sizinti, kriz turu / yedek / proje dosyasi tasima ve gercek sunucuyla socket testi.
// Kurgusal Model BM kriz oyunu: savas mekanigi oyun dengesidir, gercek silah verisi yoktur.
// Motor sahtedir (ctx.simulate); sivil kayip ve istihbarat yardimcilari (shared/civil.js, shared/intel.js) GERCEKTIR.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import {
  applyOp, newSessionData, makeProfile, upgradeSession, normalizeSettings, OP_KINDS,
} from '../../server/ops.js';
import { buildFullState, parsePlaces, PLACES_FILE } from '../../server/realtime.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { filterStateFor, viewOfItem, approxCount, approxSkew } from '../../shared/visibility.js';
import { bariyer } from '../yardimcilar/bekle.js';
import {
  normalizeItem, normalizeFaction, normalizeBalance, normalizeGameDate, formatGameDate, normalizeConditions,
  BALANCE_DEFAULTS, NEW_SESSION_BALANCE, BALANCE_LIMITS,
} from '../../shared/schema.js';

// Motor yapicisinin dosyalari: gercek fonksiyonlarla cagrilir. Yoksa bu testler acik bir mesajla duser.
const civil = await import('../../shared/civil.js').catch(() => null);
const intel = await import('../../shared/intel.js').catch(() => null);
const need = (mod, name) => assert.ok(mod, `shared/${name}.js henuz yok (motor yapicisi yazacak)`);

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
// Yalniz zaman damgasi farki icin (updatedAt): yayin ve sizinti beklemeleri bariyerle (test/bekle.js, plan 19)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const SECRET_KEYS = ['"cover"', '"ammo"', '"cutOff"', '"veterancy"', '"battles"', '"repairs"', '"intel"', '"parties"', '"balance"', '"fort"',
  '"factionId"', '"forces"', '"forcesHidden"', '"ammoAfter"', '"ammoBefore"', '"veteranGain"', '"civilians"', 'lossRate', 'interceptKm',
  // SPEC-v8 2: sarsilma, rapor ekleri ve yeni denge anahtarlari
  '"shaken"', '"withdrew"', '"recovered"', '"breakPct"', '"cohesion"', '"veteranRule"',
  // SPEC-v25 1.7 ("command" birlik kategorisi ve puan adi olarak da gecer: anahtar bicimiyle aranir)
  '"command":', '"commandId"', '"intelSeed"', '"forcesFor"',
  // SPEC-v27 1.6: satir sirasi kaydi
  '"rowOrder"'];
const noSecrets = (text, extra = []) => {
  for (const k of [...SECRET_KEYS, ...extra]) assert.equal(text.includes(k), false, `${k}: ${text.slice(0, 500)}`);
};

// Sahte motor: her satir yarisini kaybeder, kaybin yarisi onarilabilir; ikonlar cephane harcar ve deneyim kazanir.
// replay: A'nin ilk ikonundan B'nin ilk ikonuna guclu topcu atisi (sivil kayip hesabi bunu okur).
function fakeSimulate({ ammoAfter = 40, damagedShare = 0.5 } = {}) {
  const calls = [];
  const fn = (input) => {
    calls.push(input);
    const from = input.sides[0].units[0].itemId;
    const to = input.sides[1].units[0].itemId;
    return {
      id: 'b_motordenid',
      seed: input.seed,
      rounds: input.rounds,
      conditions: input.conditions,
      sides: input.sides.map((side) => ({
        key: side.key,
        posture: side.posture,
        factions: [],
        units: side.units.map((u) => ({
          itemId: u.itemId,
          title: u.title,
          ammoAfter,
          veteranGain: true,
          lines: u.lines.map((l) => {
            const lost = Math.floor(l.count / 2);
            return { typeId: l.typeId, name: 'x', category: 'tank', before: l.count, after: l.count - lost, lost, damaged: Math.floor(lost * damagedShare) };
          }),
        })),
      })),
      summary: { winner: 'A', text: 'Sonuç', textEn: 'Result' },
      notes: [{ tr: 'Motor notu', en: 'Engine note' }],
      roundsLog: [{ round: 1, events: [{ tr: 'Tur olayı', en: 'Round event' }] }],
      replay: { rounds: [{ shots: [{ from, to, fx: 'shell', power: 5 }, { from, to, fx: 'rocket', power: 5 }] }], ends: [] },
      applied: false,
    };
  };
  fn.calls = calls;
  return fn;
}

function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Savaş v6', admin });
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const d2 = makeProfile({ username: 'delege2', displayName: 'Delege 2', role: 'delegate', passHash: FAKE_HASH });
  s.profiles.push(d, d2);
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const runAs = (p, kind, payload = {}, ctx) => applyOp(s, p, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const hidden = run('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const group = run('group:create', { group: { name: 'Koalisyon' } }).data.group;
  const fa = run('faction:create', { faction: { name: 'Mavi Ordu' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl Ordu' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const tank = run('unitType:create', { unitType: { name: 'Gizli Tank Modeli', category: 'tank', scores: { armor: 80 } } }).data.unitType;
  const inf = run('unitType:create', { unitType: { name: 'Gizli Piyade', category: 'infantry' } }).data.unitType;
  const mk = (extra) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(), ...extra } }).data.item;
  // Beyrut yakininda (buyuk sehir): sivil kayip hesabi icin
  const blue = mk({ title: 'Mavi Tugay', factionId: fa.id, forcesHidden: true, forces: [{ typeId: tank.id, count: 40 }, { typeId: inf.id, count: 200 }], geometry: pt(35.6, 33.8) });
  const red = mk({ title: 'Kızıl Alay', factionId: fb.id, forcesHidden: true, forces: [{ typeId: tank.id, count: 30 }, { typeId: inf.id, count: 300 }], geometry: pt(35.5, 33.89) });
  const sim = (ctx = { simulate: fakeSimulate() }, payload = {}) => run('battle:simulate', { sideA: [blue.id], sideB: [red.id], ...payload }, ctx);
  return { s, admin, d, d2, run, runAs, open, hidden, group, fa, fb, tank, inf, mk, blue, red, sim };
}

const itemOf = (s, id) => s.items.find((i) => i.id === id);
const viewOf = (s, p) => filterStateFor(buildFullState(s), p);
const opError = (fn, re) => assert.throws(fn, (e) => re.test(e.message) && typeof e.messageEn === 'string' && e.messageEn.length > 0);

// ---------------------------------------------------------------- sema

test('normalizeItem: SPEC-v6 alanlari yalniz ikonda, varsayilan deger yazilmaz, sayilar sinirlanir', () => {
  const base = { layerId: 'l_aaaaaaaa', geometry: pt() };
  const plain = normalizeItem({ ...base, type: 'marker', fort: '', ammo: 100, cutOff: false, veterancy: 0, battles: 0, repairs: [], intel: { profiles: [] } });
  for (const k of ['fort', 'ammo', 'cutOff', 'veterancy', 'battles', 'repairs', 'intel']) assert.equal(k in plain, false, k);
  const full = normalizeItem({
    ...base, type: 'marker', fort: 'network', ammo: -20, cutOff: true, veterancy: 9, battles: 3.7,
    repairs: [{ typeId: 'u_aaaaaaaa', count: 2 }, { typeId: 'u_aaaaaaaa', count: 3 }, { typeId: 'bozuk', count: 1 }, { typeId: 'u_bbbbbbbb', count: 0 }],
    intel: { profiles: ['p_aaaaaaaa', 'p_aaaaaaaa', 'kotu id'], groups: ['g_aaaaaaaa'] },
  });
  assert.equal(full.fort, 'network');
  assert.equal(full.ammo, 0);
  assert.equal(full.cutOff, true);
  assert.equal(full.veterancy, 3);
  assert.equal(full.battles, 3);
  assert.deepEqual(full.repairs, [{ typeId: 'u_aaaaaaaa', count: 5 }]);
  assert.deepEqual(full.intel, { profiles: ['p_aaaaaaaa'], groups: ['g_aaaaaaaa'] });
  assert.equal(normalizeItem({ ...base, type: 'marker', fort: 'bunker', ammo: 150 }).fort, undefined);
  assert.equal('ammo' in normalizeItem({ ...base, type: 'marker', ammo: 150 }), false, '100 ustu cephane 100 (alan yazilmaz)');
  assert.equal(normalizeItem({ ...base, type: 'marker', ammo: 101 }).ammo, undefined);
  assert.equal(normalizeItem({ ...base, type: 'marker', ammo: 99.6 }).ammo, undefined, '99,6 -> 100');
  // null, bos ve bosluklu metin, true eksik sayilir: tam cephane (0 degil)
  for (const v of [null, '', '  ', true, [], {}]) assert.equal('ammo' in normalizeItem({ ...base, type: 'marker', ammo: v }), false, JSON.stringify(v));
  assert.equal(normalizeItem({ ...base, type: 'marker', ammo: '40' }).ammo, 40, 'sayi metni kabul');
  assert.equal(normalizeItem({ ...base, type: 'marker', ammo: 0 }).ammo, 0, 'gercek 0 kalir');
  assert.equal(normalizeItem({ ...base, type: 'marker', ammo: 42.6 }).ammo, 43);
  const label = normalizeItem({ ...base, type: 'label', fort: 'trench', ammo: 5, cutOff: true });
  for (const k of ['fort', 'ammo', 'cutOff']) assert.equal(k in label, false, k);
  assert.deepEqual({ ...normalizeItem(full), updatedAt: 0 }, { ...full, updatedAt: 0 }, 'normalize kararli');
});

test('normalizeFaction: taraflar bossa yazilmaz; normalizeBalance sinir ve varsayilan', () => {
  assert.equal('parties' in normalizeFaction({ name: 'X', parties: { profiles: [], groups: [] } }), false);
  assert.deepEqual(normalizeFaction({ name: 'X', parties: { profiles: ['p_aaaaaaaa'] } }).parties, { profiles: ['p_aaaaaaaa'], groups: [] });
  assert.deepEqual(normalizeBalance(undefined), { ...BALANCE_DEFAULTS });
  const b = normalizeBalance({ lossRate: 99, airDefense: -1, standoffKm: 5, seadKm: 'x', interceptKm: 1000, trench: 0.333, network: 2, civilian: 1.5, ammoUse: 0, zz: 1 });
  assert.equal(b.lossRate, BALANCE_LIMITS.lossRate[1]);
  assert.equal(b.airDefense, BALANCE_LIMITS.airDefense[0]);
  assert.equal(b.standoffKm, 10);
  assert.equal(b.seadKm, 70);
  assert.equal(b.interceptKm, 600);
  assert.equal(b.trench, 0.33);
  assert.equal(b.network, 0.8);
  assert.equal(b.ammoUse, 0);
  assert.equal('zz' in b, false);
  // SPEC-v8 2: dayaniklilik ve deneyim kurali; varsayilan 0 (bugunku), sinirlar motorla ayni, deneyim kurali tam sayi
  assert.equal(BALANCE_DEFAULTS.cohesion, 0);
  assert.equal(BALANCE_DEFAULTS.veteranRule, 0);
  assert.deepEqual(BALANCE_LIMITS.cohesion, [0, 2]);
  assert.deepEqual(BALANCE_LIMITS.veteranRule, [0, 1]);
  const c = normalizeBalance({ cohesion: 5, veteranRule: 0.6 });
  assert.equal(c.cohesion, 2);
  assert.equal(c.veteranRule, 1);
  assert.equal(normalizeBalance({ cohesion: -1, veteranRule: 0.4 }).cohesion, 0);
  assert.equal(normalizeBalance({ cohesion: 0.333, veteranRule: 0.4 }).veteranRule, 0);
  assert.equal(normalizeBalance({ cohesion: 0.333 }).cohesion, 0.33);
  for (const v of [null, '', 'x', [], {}]) {
    assert.equal(normalizeBalance({ cohesion: v, veteranRule: v }).cohesion, 0, JSON.stringify(v));
    assert.equal(normalizeBalance({ cohesion: v, veteranRule: v }).veteranRule, 0, JSON.stringify(v));
  }
});

test('sema: yeni denge anahtarlari motorun tablosuyla ayni (varsayilan, sinir, tam sayi kurali)', async () => {
  const engine = await import('../../shared/strike.js');
  for (const k of ['cohesion', 'veteranRule']) {
    assert.equal(engine.DEFAULT_BALANCE[k], BALANCE_DEFAULTS[k], k);
    assert.deepEqual(engine.BALANCE_LIMITS[k], BALANCE_LIMITS[k], k);
  }
  for (const v of [0.4, 0.6, 1, 7, -2]) assert.equal(engine.normalizeBalance({ veteranRule: v }).veteranRule, normalizeBalance({ veteranRule: v }).veteranRule, String(v));
  assert.deepEqual(Object.keys(engine.DEFAULT_BALANCE).sort(), Object.keys(BALANCE_DEFAULTS).sort(), 'iki tablo ayni anahtarlar');
});

test('oyun tarihi ve kosullar: gecersiz tarih atilir, null kaldirir, kosul kismi birlesir ve varsayilanda yazilmaz', () => {
  assert.equal(normalizeGameDate('2026-11-08'), '2026-11-08');
  assert.equal(normalizeGameDate('2024-02-29'), '2024-02-29');
  for (const bad of ['2026-02-30', '2026-13-01', '08/11/2026', '2026-1-8', '', null, 20261108, '0000-01-01']) assert.equal(normalizeGameDate(bad), null, String(bad));
  assert.equal(formatGameDate('2026-11-08'), '08/11/2026');
  assert.equal(formatGameDate('bozuk'), '');
  assert.deepEqual(normalizeConditions({ time: 'night', weather: 'tsunami' }), { time: 'night', weather: 'clear' });
  let st = normalizeSettings({ gameDate: '2026-11-08', conditions: { time: 'night' } }, normalizeSettings({}));
  assert.equal(st.gameDate, '2026-11-08');
  assert.deepEqual(st.conditions, { time: 'night', weather: 'clear' });
  st = normalizeSettings({ conditions: { weather: 'fog' } }, st);
  assert.deepEqual(st.conditions, { time: 'night', weather: 'fog' }, 'kismi kosul eskisiyle birlesir');
  st = normalizeSettings({ gameDate: '2026-02-30' }, normalizeSettings({}));
  assert.equal('gameDate' in st, false, 'gecersiz tarih atilir (serbest ek ayar olarak da kalmaz)');
  st = normalizeSettings({ gameDate: '2026-11-08' }, st);
  st = normalizeSettings({ gameDate: 'bozuk' }, st);
  assert.equal(st.gameDate, '2026-11-08', 'yamadaki gecersiz tarih eski tarihi silmez');
  st = normalizeSettings({ gameDate: null, conditions: { time: 'day', weather: 'clear' } }, st);
  assert.equal('gameDate' in st, false);
  assert.equal('conditions' in st, false, 'varsayilan kosul yazilmaz');
  assert.equal('conditions' in normalizeSettings({ conditions: 'night' }), false);
});

// ---------------------------------------------------------------- yazma yetkisi

test('item:update: SPEC-v6 alanlarini yalniz Kriz Masasi yazar; delege denemesi iki dilli hata, olusturmada atilir', () => {
  const { s, d, run, runAs, open, blue, tank } = setup();
  run('item:update', { id: blue.id, patch: { editors: [d.id] } });
  const before = itemOf(s, blue.id);
  for (const patch of [{ fort: 'trench' }, { ammo: 10 }, { cutOff: true }, { veterancy: 3 }, { battles: 9 }, { repairs: [{ typeId: tank.id, count: 5 }] }, { intel: { profiles: [d.id] } }, { shaken: true }]) {
    opError(() => runAs(d, 'item:update', { id: blue.id, patch }), /yetkiniz yok/);
  }
  // izinli alanla birlikte gelirse savas alani sessizce atilir
  runAs(d, 'item:update', { id: blue.id, patch: { title: 'Yeni ad', ammo: 1, fort: 'network', intel: { profiles: [d.id] } } });
  const after = itemOf(s, blue.id);
  assert.equal(after.title, 'Yeni ad');
  for (const k of ['ammo', 'fort', 'intel']) assert.equal(k in after, false, k);
  assert.deepEqual(after.forces, before.forces);
  const own = runAs(d, 'item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(), fort: 'trench', ammo: 3, cutOff: true, veterancy: 2, battles: 4, repairs: [{ typeId: tank.id, count: 1 }], intel: { profiles: [d.id] } } }).data.item;
  const raw = itemOf(s, own.id);
  for (const k of ['fort', 'ammo', 'cutOff', 'veterancy', 'battles', 'repairs', 'intel']) assert.equal(k in raw, false, k);
  // Kriz Masasi yazar; ikon olmayan ogeye hata
  run('item:update', { id: blue.id, patch: { fort: 'trench', ammo: 55, cutOff: true, veterancy: 2, battles: 3, repairs: [{ typeId: tank.id, count: 4 }] } });
  const w = itemOf(s, blue.id);
  assert.deepEqual([w.fort, w.ammo, w.cutOff, w.veterancy, w.battles], ['trench', 55, true, 2, 3]);
  assert.deepEqual(w.repairs, [{ typeId: tank.id, count: 4 }]);
  const lbl = run('item:create', { item: { type: 'label', layerId: open.id, geometry: pt(), title: 'Etiket' } }).data.item;
  opError(() => run('item:update', { id: lbl.id, patch: { fort: 'trench' } }), /yalnız ikonlara/);
  opError(() => run('item:update', { id: blue.id, patch: { repairs: [{ typeId: 'u_yokyokyok', count: 1 }] } }), /Birlik türü bulunamadı/);
  // var olmayan profil istihbarat listesinden atilir
  run('item:update', { id: blue.id, patch: { intel: { profiles: [d.id, 'p_yokyokyok'], groups: ['g_yokyokyok'] } } });
  assert.deepEqual(itemOf(s, blue.id).intel, { profiles: [d.id], groups: [] });
});

test('updatedAt: delegenin gormedigi alanlar degisince ilerlemez; gorunen tahkimat degisince ilerler', async () => {
  const { s, run, blue, mk, fa, tank } = setup();
  const t0 = itemOf(s, blue.id).updatedAt;
  await sleep(5);
  for (const patch of [{ ammo: 20 }, { cutOff: true }, { veterancy: 1 }, { battles: 2 }, { repairs: [{ typeId: tank.id, count: 1 }] }, { fort: 'trench' }]) {
    run('item:update', { id: blue.id, patch });
    assert.equal(itemOf(s, blue.id).updatedAt, t0, JSON.stringify(patch));
  }
  // birlik listesi acik ikonda tahkimat delegeye fortView olarak gider: updatedAt ilerler
  const shown = mk({ title: 'Açık birlik', factionId: fa.id, forces: [{ typeId: tank.id, count: 5 }] });
  const t1 = itemOf(s, shown.id).updatedAt;
  await sleep(5);
  run('item:update', { id: shown.id, patch: { ammo: 10 } });
  assert.equal(itemOf(s, shown.id).updatedAt, t1, 'cephane gorunmez');
  run('item:update', { id: shown.id, patch: { fort: 'network' } });
  assert.ok(itemOf(s, shown.id).updatedAt > t1, 'tahkimat gorunur');
});

// ---------------------------------------------------------------- yeni op'lar

test("yeni op'lar listede ve yalniz Kriz Masasi icin", () => {
  const { d, runAs, blue, fa } = setup();
  for (const k of ['item:repair', 'item:resupply', 'session:balance', 'intel:reveal', 'intel:scan']) assert.ok(OP_KINDS.includes(k), k);
  for (const [kind, payload] of [['item:repair', { id: blue.id }], ['item:resupply', { ids: [blue.id] }], ['session:balance', { patch: { lossRate: 2 } }],
    ['intel:reveal', { itemId: blue.id, factionId: fa.id }], ['intel:scan', {}]]) {
    opError(() => runAs(d, kind, payload), /yalnız Kriz Masası/);
  }
});

test('item:repair: onarilabilir araclar birlik listesine doner, imha edilmis ikon hasarli olur', () => {
  const { s, run, blue, tank, inf } = setup();
  opError(() => run('item:repair', { id: blue.id }), /onarılabilir araç yok/);
  run('item:update', { id: blue.id, patch: { repairs: [{ typeId: tank.id, count: 7 }], status: 'destroyed', forces: [{ typeId: inf.id, count: 0 }] } });
  const res = run('item:repair', { id: blue.id });
  assert.equal(res.data.count, 7);
  const it = itemOf(s, blue.id);
  assert.equal('repairs' in it, false);
  assert.deepEqual(it.forces, [{ typeId: inf.id, count: 0 }, { typeId: tank.id, count: 7 }]);
  assert.equal(it.status, 'damaged');
  assert.equal(res.log.action, 'item:repair');
  opError(() => run('item:repair', { id: 'i_yokyokyok' }), /bulunamadı/);
});

test('item:resupply: cephane dolar, ikmal hatti kesik ikon alamaz ama digerleri alir; hepsi kesikse hata', () => {
  const { s, run, blue, red, mk, fb, tank } = setup();
  const third = mk({ title: 'Üçüncü', factionId: fb.id, forces: [{ typeId: tank.id, count: 3 }] });
  run('item:update', { id: blue.id, patch: { ammo: 10 } });
  run('item:update', { id: red.id, patch: { ammo: 20, cutOff: true } });
  const res = run('item:resupply', { ids: [blue.id, red.id, third.id] });
  assert.deepEqual([res.data.count, res.data.blocked, res.data.full], [1, 1, 1]);
  assert.match(res.data.warning, /kesik/);
  assert.match(res.data.warningEn, /cut/);
  assert.equal('ammo' in itemOf(s, blue.id), false);
  assert.equal(itemOf(s, red.id).ammo, 20);
  opError(() => run('item:resupply', { ids: [red.id] }), /hattı kesik/);
  const same = run('item:resupply', { ids: [third.id] });
  assert.equal(same.readOnly, true, 'zaten tam: rev ve gunluk yok');
  opError(() => run('item:resupply', { ids: [] }), /seçin/);
});

test('session:balance: sinirlanir, ayni deger rev artirmaz, varsayilana doner', () => {
  const { s, run } = setup();
  const rev = s.rev;
  const res = run('session:balance', { patch: { lossRate: 9, trench: 0.3, bilinmeyen: 4 } });
  assert.equal(s.balance.lossRate, 3);
  assert.equal(s.balance.trench, 0.3);
  assert.equal('bilinmeyen' in s.balance, false);
  assert.equal(res.changed.balance, true);
  assert.equal(s.rev, rev + 1);
  assert.equal(run('session:balance', { patch: { lossRate: 3 } }).readOnly, true);
  run('session:balance', { reset: true });
  // Saklanan denge varsayilan SPEC-v8 anahtarlarini tasimaz (gece dogrulamasi S-1); okunan hali tam varsayilan
  assert.deepEqual(normalizeBalance(s.balance), { ...NEW_SESSION_BALANCE }); // SPEC-v40 3: yeni komitenin dengesi
  opError(() => run('session:balance', {}), /eksik/);
});

test('intel:reveal: taraf eslemesi bossa hata; gizli ikon custom olur, eski aciklik korunur, acik ikon degismez', () => {
  const { s, d, d2, run, hidden, open, group, fa, fb, blue, red, tank } = setup();
  opError(() => run('intel:reveal', { itemId: red.id, factionId: fa.id }), /giriş ya da grup seçilmemiş/);
  run('faction:update', { id: fa.id, patch: { parties: { profiles: [d.id, 'p_yokyokyok'], groups: [group.id] } } });
  assert.deepEqual(s.factions.find((f) => f.id === fa.id).parties, { profiles: [d.id], groups: [group.id] });
  // gizli katmandaki dusman ikonu (inherit -> admin)
  const secret = run('item:create', { item: { type: 'marker', layerId: hidden.id, geometry: pt(), title: 'Gizli Üs', factionId: fb.id, forcesHidden: true, forces: [{ typeId: tank.id, count: 213 }] } }).data.item;
  assert.equal(viewOfItem(d, itemOf(s, secret.id), hidden, s.unitTypes), null);
  const res = run('intel:reveal', { itemId: secret.id, factionId: fa.id });
  const it = itemOf(s, secret.id);
  assert.equal(it.visibility.mode, 'custom');
  assert.deepEqual(it.visibility.allowedProfiles, [d.id]);
  assert.deepEqual(it.visibility.allowedGroups, [group.id]);
  assert.deepEqual(it.intel, { profiles: [d.id], groups: [group.id] });
  assert.equal(res.log.action, 'intel:reveal');
  assert.equal(run('intel:reveal', { itemId: secret.id, factionId: fa.id }).readOnly, true, 'ikinci kez: degisiklik yok');
  // custom ikonun eski izinleri korunur
  run('item:update', { id: red.id, patch: { visibility: { mode: 'custom', allowedProfiles: [d2.id] } } });
  run('intel:reveal', { itemId: red.id, factionId: fa.id });
  assert.deepEqual(itemOf(s, red.id).visibility.allowedProfiles, [d2.id, d.id]);
  // herkese acik (katmandan) ikonun gorunurlugu degismez, intel yine yazilir
  const pub = itemOf(s, blue.id);
  run('intel:reveal', { itemId: blue.id, factionId: fa.id });
  assert.deepEqual(itemOf(s, blue.id).visibility, pub.visibility);
  assert.deepEqual(itemOf(s, blue.id).intel, { profiles: [d.id], groups: [group.id] });
  assert.equal(open.visibility.mode, 'public');
  opError(() => run('intel:reveal', { itemId: blue.id, factionId: 'f_yokyokyok' }), /Taraf bulunamadı/);
});

test('intel:scan: gercek detections; salt okunur, modul yoksa iki dilli hata', () => {
  need(intel, 'intel');
  const { s, run, fa, fb, mk, red } = setup();
  opError(() => run('intel:scan', {}), /İstihbarat modülü/);
  const radar = run('unitType:create', { unitType: { name: 'Radar', category: 'radar', scores: { detection: 100 } } }).data.unitType;
  const eye = mk({ title: 'Radar Mevzii', factionId: fa.id, forces: [{ typeId: radar.id, count: 1 }], geometry: pt(35.52, 33.88) });
  const rev = s.rev;
  const res = run('intel:scan', {}, { detections: intel.detections });
  assert.equal(res.readOnly, true);
  assert.equal(s.rev, rev);
  assert.ok(Array.isArray(res.data.detections));
  const hit = res.data.detections.find((x) => x.factionId === fa.id && x.itemId === red.id);
  assert.ok(hit, JSON.stringify(res.data.detections));
  assert.equal(hit.by, eye.id);
  assert.ok(Number.isFinite(hit.km));
  assert.equal(res.data.detections.some((x) => x.factionId === fb.id && x.itemId === red.id), false, 'kendi ikonu dusman degil');
});

// ---------------------------------------------------------------- catisma

test('battle:simulate: motor girdisinde tahkimat, cephane, ikmal, deneyim, kosullar ve denge', () => {
  const { s, run, blue, red, sim } = setup();
  const plain = fakeSimulate();
  sim({ simulate: plain });
  const u0 = plain.calls[0].sides[0].units[0];
  for (const k of ['fort', 'ammo', 'cutOff', 'veterancy']) assert.equal(k in u0, false, `${k} varsayilanda gitmez`);
  assert.deepEqual(plain.calls[0].conditions, { time: 'day', weather: 'clear' });
  assert.deepEqual(plain.calls[0].balance, { ...NEW_SESSION_BALANCE }); // SPEC-v40 3: yeni komite
  run('item:update', { id: blue.id, patch: { fort: 'network', ammo: 25, cutOff: true, veterancy: 2 } });
  run('session:update', { patch: { settings: { conditions: { time: 'night', weather: 'storm' } } } });
  run('session:balance', { patch: { network: 0.5, lossRate: 2 } });
  const fake = fakeSimulate();
  sim({ simulate: fake });
  const u = fake.calls[0].sides[0].units[0];
  assert.deepEqual([u.fort, u.ammo, u.cutOff, u.veterancy], ['network', 25, true, 2]);
  assert.deepEqual(fake.calls[0].conditions, { time: 'night', weather: 'storm' });
  assert.equal(fake.calls[0].balance.network, 0.5);
  assert.equal(fake.calls[0].balance.lossRate, 2);
  assert.equal(fake.calls[0].sides[1].units[0].itemId, red.id);
  assert.equal(s.battles.length, 2);
});

test('battle:simulate: rapora gercek sivil kayip ve haber bulteni yazilir; modul yoksa bos', () => {
  need(civil, 'civil');
  const { s, run, sim, red } = setup();
  run('session:update', { patch: { settings: { gameDate: '2026-11-08' } } });
  const places = parsePlaces(JSON.parse(fs.readFileSync(PLACES_FILE, 'utf8')));
  assert.ok(places.length > 1000);
  const report = sim({ simulate: fakeSimulate(), civil: { civilianEstimate: civil.civilianEstimate, newsText: civil.newsText, places } }).data.battle;
  assert.ok(Array.isArray(report.civilians));
  const near = report.civilians.find((x) => x.itemId === red.id);
  assert.ok(near && near.casualties > 0, JSON.stringify(report.civilians));
  assert.ok(near.place && near.placeEn);
  assert.equal(near.placeEn, 'Beirut', 'Ingilizce ad');
  assert.equal(near.place, 'Beyrut', 'Turkce ad');
  assert.ok(report.news && typeof report.news.tr === 'string' && typeof report.news.en === 'string');
  assert.match(report.news.tr, /08\/11\/2026/);
  assert.deepEqual(report.conditions, { time: 'day', weather: 'clear' });
  const stored = s.battles.find((b) => b.id === report.id);
  assert.deepEqual(stored.civilians, report.civilians);
  // modul verilmezse catisma yine saklanir
  const bare = sim().data.battle;
  assert.deepEqual(bare.civilians, []);
  assert.equal(bare.news, null);
  // denge: civilian 0 sivil kaybi siler
  run('session:balance', { patch: { civilian: 0 } });
  const none = sim({ simulate: fakeSimulate(), civil: { civilianEstimate: civil.civilianEstimate, newsText: civil.newsText, places } }).data.battle;
  assert.deepEqual(none.civilians, []);
  assert.ok(none.news, 'sivil kayip yoksa askeri ozet bulteni');
});

test('battle:apply: cephane, catisma sayisi, deneyim ve onarilabilir araclar yazilir; basis etkilenmez', () => {
  const { s, run, blue, red, sim, tank, inf } = setup();
  run('item:update', { id: blue.id, patch: { battles: 1, veterancy: 0, repairs: [{ typeId: tank.id, count: 2 }] } });
  const r1 = sim({ simulate: fakeSimulate({ ammoAfter: 40 }) }).data.battle;
  run('battle:apply', { id: r1.id });
  const b1 = itemOf(s, blue.id);
  assert.equal(b1.ammo, 40);
  assert.equal(b1.battles, 2);
  assert.equal(b1.veterancy, 1, 'her 2 catismada +1');
  // tank 40 -> 20 kayip, yarisi (10) onarilabilir + onceki 2; piyade 200 -> 100 kayip, 50
  assert.deepEqual(b1.repairs, [{ typeId: tank.id, count: 12 }, { typeId: inf.id, count: 50 }]);
  assert.deepEqual(b1.forces, [{ typeId: tank.id, count: 20 }, { typeId: inf.id, count: 100 }]);
  const r0 = itemOf(s, red.id);
  assert.equal(r0.battles, 1);
  assert.equal('veterancy' in r0, false);
  // cephane, deneyim ve onarim alanlari sonraki raporun dayanagini bozmaz
  run('item:update', { id: red.id, patch: { ammo: 5, veterancy: 3 } });
  const r2 = sim({ simulate: fakeSimulate({ ammoAfter: 100 }) }).data.battle;
  run('item:update', { id: blue.id, patch: { repairs: [], ammo: 1 } });
  run('battle:apply', { id: r2.id });
  const b2 = itemOf(s, blue.id);
  assert.equal('ammo' in b2, false, 'cephane 100 alan silinir');
  assert.equal(b2.veterancy, 1);
  assert.equal(b2.battles, 3);
  assert.equal(itemOf(s, red.id).veterancy, 3, 'en cok 3');
});

// ---------------------------------------------------------------- SPEC-v6 denetimi duzeltmeleri (docs/denetim/v6-motor.md)

test('sema: denge alaninda null ve bos metin eksik sayilir (varsayilan), motorun normalizeBalance ile ayni', async () => {
  const engine = await import('../../shared/strike.js');
  for (const v of [null, '', '   ', true, [], {}]) {
    const raw = { civilian: v, ammoUse: v, lossRate: v, trench: v };
    const got = normalizeBalance(raw);
    assert.equal(got.civilian, BALANCE_DEFAULTS.civilian, `civilian ${JSON.stringify(v)}`);
    assert.equal(got.ammoUse, BALANCE_DEFAULTS.ammoUse);
    assert.equal(got.lossRate, BALANCE_DEFAULTS.lossRate);
    assert.equal(got.trench, BALANCE_DEFAULTS.trench);
    const eng = engine.normalizeBalance(raw);
    for (const k of ['civilian', 'ammoUse', 'lossRate', 'trench']) assert.equal(got[k], eng[k], `${k} motorla ayni`);
  }
  assert.equal(normalizeBalance({ civilian: 0 }).civilian, 0, 'gercek 0 kalir');
  // Op uzerinden: null sivil kaybi kapatmaz, bos cephane 0 yapmaz
  const { s, run, blue } = setup();
  run('session:balance', { patch: { civilian: 2 } });
  run('session:balance', { patch: { civilian: null, ammoUse: '' } });
  assert.equal(s.balance.civilian, 1, 'null -> varsayilan 1, 0 degil');
  assert.equal(s.balance.ammoUse, 1);
  run('item:update', { id: blue.id, patch: { ammo: 40 } });
  run('item:update', { id: blue.id, patch: { ammo: null } });
  assert.equal('ammo' in itemOf(s, blue.id), false, 'null -> tam cephane');
  run('item:update', { id: blue.id, patch: { ammo: 40 } });
  run('item:update', { id: blue.id, patch: { ammo: '' } });
  assert.equal('ammo' in itemOf(s, blue.id), false, "'' -> tam cephane");
  run('item:update', { id: blue.id, patch: { ammo: 250 } });
  assert.equal('ammo' in itemOf(s, blue.id), false, '250 -> 100');
});

test('battle:apply: cephane raporun harcadigi kadar duser; simulasyon ile uygulama arasindaki ikmal silinmez', () => {
  const { s, run, blue, red, sim } = setup();
  // Motor ikonun o anki cephanesinden 36 harcar (ammoBefore girdiden, ammoAfter = ammoBefore - 36)
  const spend = (amount) => {
    const base = fakeSimulate();
    const fn = (input) => {
      const rep = base(input);
      rep.sides.forEach((side, i) => side.units.forEach((u, j) => {
        const before = input.sides[i].units[j].ammo ?? 100;
        u.ammoBefore = before;
        u.ammoAfter = Math.max(0, before - amount);
      }));
      return rep;
    };
    fn.calls = base.calls;
    return fn;
  };
  run('item:update', { id: blue.id, patch: { ammo: 40 } });
  const r1 = sim({ simulate: spend(36) }).data.battle;
  assert.equal(r1.sides[0].units[0].ammoAfter, 4);
  run('item:resupply', { ids: [blue.id] });
  assert.equal('ammo' in itemOf(s, blue.id), false, 'ikmal: 100');
  run('battle:apply', { id: r1.id });
  assert.equal(itemOf(s, blue.id).ammo, 64, '100 - (40 - 4)');
  assert.equal(itemOf(s, red.id).ammo, 64, 'ikmalsiz ikon: 100 - 36');
  // Harcama cephaneden buyukse 0'da durur
  run('item:update', { id: blue.id, patch: { ammo: 100 } });
  const r2 = sim({ simulate: spend(80) }).data.battle;
  run('item:update', { id: blue.id, patch: { ammo: 50 } });
  run('battle:apply', { id: r2.id });
  assert.equal(itemOf(s, blue.id).ammo, 0, '50 - 80 -> 0');
  // ammoBefore tasimayan eski rapor: ammoAfter oldugu gibi yazilir
  const r3 = sim({ simulate: fakeSimulate({ ammoAfter: 33 }) }).data.battle;
  run('battle:apply', { id: r3.id });
  assert.equal(itemOf(s, blue.id).ammo, 33);
});

test('battle:strike: sunucu strikePlan e dengeyi verir (onleme mesafesi motor girdisindeki savunuculari belirler)', () => {
  const { s, run, open, fa, fb } = setup();
  const jet = run('unitType:create', { unitType: { name: 'Jet', category: 'fighter' } }).data.unitType;
  const inf = run('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const mk = (title, factionId, lng, lat, typeId) => run('item:create', { item: { type: 'marker', layerId: open.id, title, factionId, geometry: pt(lng, lat), forces: [{ typeId, count: 10 }] } }).data.item;
  const shooter = mk('Vurucu', fa.id, 0, 0, jet.id);
  const target = mk('Hedef', fb.id, 3, 0, inf.id);
  const cap = mk('Önleme', fb.id, 1.5, 150 / 111.19, jet.id);
  const strike = () => {
    const fake = fakeSimulate();
    run('battle:strike', { shooters: [shooter.id], target: target.id, approach: 'close' }, { simulate: fake });
    return fake.calls[0];
  };
  const screens = (input) => input.sides[1].units.filter((u) => u.role === 'screen').map((u) => u.itemId);
  assert.deepEqual(screens(strike()), [cap.id], 'varsayilan 200 km: onleme ucagi kalkar');
  run('session:balance', { patch: { interceptKm: 100 } });
  const short = strike();
  assert.deepEqual(screens(short), [], 'interceptKm 100: plan onleme ucagini almaz');
  assert.equal(short.balance.interceptKm, 100);
  run('session:balance', { patch: { interceptKm: 600 } });
  assert.deepEqual(screens(strike()), [cap.id]);
  void s;
});

test('istihbarat sirri: tahmin sir ile karisir; delegeye, kriz turuna ve yedege gitmez; Kriz Masasi meta sinda var', () => {
  const { s, d, run, group, fa, red } = setup();
  assert.match(s.intelSalt, /^[0-9a-f]{32}$/, 'yeni oturumda sir');
  run('profile:update', { id: d.id, patch: { groupIds: [group.id] } });
  run('faction:update', { id: fa.id, patch: { parties: { groups: [group.id] } } });
  run('intel:reveal', { itemId: red.id, factionId: fa.id });
  const dNow = s.profiles.find((p) => p.id === d.id);
  const full = buildFullState(s);
  assert.equal(full.session.intelSalt, s.intelSalt, 'Kriz Masasi meta sinda');
  const v = filterStateFor(full, dNow);
  assert.equal('intelSalt' in v.session, false, 'delege meta sinda yok');
  assert.equal(JSON.stringify(v).includes(s.intelSalt), false);
  const rv = v.items.find((x) => x.id === red.id);
  assert.deepEqual(rv.forcesView.map((x) => x.count), [approxCount(30, red.id, s.intelSalt), approxCount(300, red.id, s.intelSalt)]);
  // ayni ikon her seferinde ayni tahmin; "taraf gozuyle bak" (admin durumundan) ayni sonuc
  assert.deepEqual(filterStateFor(buildFullState(s), dNow).items.find((x) => x.id === red.id), rv);
  assert.deepEqual(filterStateFor(filterStateFor(full, s.profiles[0]), dNow).items.find((x) => x.id === red.id), rv);
  // kriz turu sirri tasimaz
  const snap = run('snapshot:create', { name: 'Tur' }).data.snapshot;
  assert.equal(JSON.stringify(s.snapshots.find((n) => n.id === snap.id)).includes(s.intelSalt), false);
  // eski oturum: upgradeSession sir verir, bozuk sir yenilenir, gecerli sir korunur
  const old = JSON.parse(JSON.stringify(s));
  delete old.intelSalt;
  assert.match(upgradeSession(old, () => {}).intelSalt, /^[0-9a-f]{32}$/);
  const kept = JSON.parse(JSON.stringify(s));
  assert.equal(upgradeSession(kept, () => {}).intelSalt, s.intelSalt);
  const broken = { ...JSON.parse(JSON.stringify(s)), intelSalt: 'kisa' };
  assert.notEqual(upgradeSession(broken, () => {}).intelSalt, 'kisa');
  // Geri cevirme: sirri bilmeyen delege acik kodla (sirsiz sapma) tahmini geri ceviremez
  const salt = s.intelSalt;
  let errSalted = 0;
  let errPlain = 0;
  const N = 400;
  for (let i = 0; i < N; i++) {
    const id = `i_${(i * 7919).toString(36).padStart(8, '0')}`;
    const n = 5000 + i * 37;
    errPlain += Math.abs(approxCount(n, id) / (1 + approxSkew(id)) - n) / n;
    errSalted += Math.abs(approxCount(n, id, salt) / (1 + approxSkew(id)) - n) / n;
    assert.equal(approxCount(n, id, salt), approxCount(n, id, salt), 'ayni tahmin');
    const sk = approxSkew(id, salt);
    assert.ok(sk >= -0.15 && sk <= 0.15);
  }
  assert.ok(errPlain / N < 0.02, `sirsiz tahmin geri cevrilebilir (eski acik): ${errPlain / N}`);
  assert.ok(errSalted / N > 0.04, `sirli tahmin geri cevrilemez: ${errSalted / N}`);
  assert.notEqual(approxSkew('i_aaaaaaaa', salt), approxSkew('i_aaaaaaaa'));
  assert.notEqual(approxSkew('i_aaaaaaaa', 'a'.repeat(32)), approxSkew('i_aaaaaaaa', 'b'.repeat(32)), 'baska oturum baska sapma');
});

test('sivil kayip sunucuda: satir vuran yani tasir; suda duran hedef (arazi kaydi) sivil kayip yazmaz', () => {
  need(civil, 'civil');
  const { blue, red, sim } = setup();
  const places = parsePlaces(JSON.parse(fs.readFileSync(PLACES_FILE, 'utf8')));
  const civ = { civilianEstimate: civil.civilianEstimate, newsText: civil.newsText, places };
  const land = sim({ simulate: fakeSimulate(), civil: civ }).data.battle;
  const row = land.civilians.find((x) => x.itemId === red.id);
  assert.ok(row && row.casualties > 0);
  assert.equal(row.by, 'A', 'Kizil Alay i A yani vurdu');
  const sea = sim({ simulate: fakeSimulate(), civil: civ, terrain: { [`${blue.id}|${red.id}`]: { available: true, waterB: true } } }).data.battle;
  assert.equal(sea.civilians.some((x) => x.itemId === red.id), false, 'denizdeki hedef sivil kayip yazmaz');
  assert.match(sea.news.tr, /Sivil kayıp bildirilmedi/);
});

// ---------------------------------------------------------------- gorunurluk

test('approxCount: sabit sapma, 10 alti en yakin 5 (en az 5), ustu 2 anlamli basamak; ayni ikon ayni tahmin', () => {
  for (const id of ['i_aaaaaaaa', 'i_bbbbbbbb', 'i_zzzzzzzz', 'i_k2k2k2k2']) {
    const skew = approxSkew(id);
    assert.ok(skew >= -0.15 && skew <= 0.15, `${skew}`);
    assert.equal(approxSkew(id), skew);
    for (const n of [1, 4, 9, 37, 213, 4321, 987654]) {
      const a = approxCount(n, id);
      assert.equal(approxCount(n, id), a, 'ayni tahmin');
      if (n * (1 + skew) < 10) assert.ok(a % 5 === 0 && a >= 5, `${n} -> ${a}`);
      else {
        const digits = String(a).replace(/0+$/, '').length;
        assert.ok(digits <= 2, `${n} -> ${a}`);
        assert.ok(Math.abs(a - n) <= n * 0.15 + 10 ** (Math.floor(Math.log10(n * 1.15)) - 1), `${n} -> ${a}`);
      }
    }
  }
  assert.notEqual(approxSkew('i_aaaaaaaa'), approxSkew('i_bbbbbbbb'));
});

test('fortView ve tahmini forcesView: liste acikken herkese kesin, gizliyken yalniz intel taraflarina tahmini', () => {
  const { s, d, d2, run, group, fa, blue, red, tank, inf } = setup();
  const layer = (it) => s.layers.find((l) => l.id === it.layerId);
  run('item:update', { id: blue.id, patch: { fort: 'trench', ammo: 3, cutOff: true, veterancy: 2, battles: 5, repairs: [{ typeId: tank.id, count: 1 }] } });
  // gizli liste: kimse ne birlik ne tahkimat gorur
  let v = viewOfItem(d, itemOf(s, blue.id), layer(blue), s.unitTypes);
  assert.equal(v.forcesView, undefined);
  assert.equal(v.fortView, undefined);
  noSecrets(JSON.stringify(v));
  // liste acik: kesin sayi ve fortView
  run('item:update', { id: blue.id, patch: { forcesHidden: false } });
  v = viewOfItem(d, itemOf(s, blue.id), layer(blue), s.unitTypes);
  assert.equal(v.fortView, 'trench');
  assert.deepEqual(v.forcesView, [{ name: 'Gizli Tank Modeli', category: 'tank', count: 40 }, { name: 'Gizli Piyade', category: 'infantry', count: 200 }]);
  noSecrets(JSON.stringify(v));
  // istihbaratla acilan gizli liste: grup uyesi tahmini gorur, digeri gormez
  run('profile:update', { id: d.id, patch: { groupIds: [group.id] } });
  const dNow = s.profiles.find((p) => p.id === d.id);
  run('faction:update', { id: fa.id, patch: { parties: { groups: [group.id] } } });
  run('item:update', { id: red.id, patch: { fort: 'network' } });
  run('intel:reveal', { itemId: red.id, factionId: fa.id });
  const rv = viewOfItem(dNow, itemOf(s, red.id), layer(red), s.unitTypes);
  assert.equal(rv.fortView, 'network');
  assert.equal(rv.forcesView.length, 2);
  for (const row of rv.forcesView) assert.equal(row.approx, true);
  assert.equal(rv.forcesView[0].count, approxCount(30, red.id));
  assert.equal(rv.forcesView[1].count, approxCount(300, red.id));
  assert.deepEqual(viewOfItem(dNow, itemOf(s, red.id), layer(red), s.unitTypes), rv, 'her seferinde ayni tahmin');
  noSecrets(JSON.stringify(rv));
  const other = viewOfItem(d2, itemOf(s, red.id), layer(red), s.unitTypes);
  assert.equal(other.forcesView, undefined);
  assert.equal(other.fortView, undefined);
  void inf;
});

test('sizinti: delege durumunda denge, taraflar, cephane, ikmal, deneyim, onarim, istihbarat yok', () => {
  const { s, d, d2, run, fa, blue, red, tank, sim } = setup();
  run('faction:update', { id: fa.id, patch: { parties: { profiles: [d.id] } } });
  run('session:balance', { patch: { lossRate: 2.5, interceptKm: 333 } });
  run('item:update', { id: blue.id, patch: { fort: 'trench', ammo: 7, cutOff: true, veterancy: 3, battles: 8, repairs: [{ typeId: tank.id, count: 9 }], shaken: true } });
  run('intel:reveal', { itemId: red.id, factionId: fa.id });
  sim();
  const adminView = viewOf(s, s.profiles[0]);
  assert.equal(adminView.balance.lossRate, 2.5, 'Kriz Masasi denge ayarini alir');
  assert.ok(adminView.factions.find((f) => f.id === fa.id).parties);
  for (const p of [d, d2]) {
    const st = viewOf(s, p);
    assert.equal('balance' in st, false);
    assert.equal('factions' in st, false);
    noSecrets(JSON.stringify(st), ['Mavi Ordu', 'Kızıl Ordu']);
  }
});

test('profil ve grup silinince taraf ve istihbarat listeleri temizlenir; updatedAt degismez', () => {
  const { s, d, d2, run, group, fa, red } = setup();
  run('faction:update', { id: fa.id, patch: { parties: { profiles: [d.id, d2.id], groups: [group.id] } } });
  run('intel:reveal', { itemId: red.id, factionId: fa.id });
  const t0 = itemOf(s, red.id).updatedAt;
  const res = run('profile:delete', { id: d2.id });
  assert.ok(res.changed.factions.has(fa.id));
  assert.ok(res.changed.items.has(red.id));
  assert.deepEqual(s.factions.find((f) => f.id === fa.id).parties, { profiles: [d.id], groups: [group.id] });
  assert.deepEqual(itemOf(s, red.id).intel, { profiles: [d.id], groups: [group.id] });
  run('group:delete', { id: group.id });
  run('profile:delete', { id: d.id });
  assert.equal('parties' in s.factions.find((f) => f.id === fa.id), false);
  assert.equal('intel' in itemOf(s, red.id), false);
  assert.equal(itemOf(s, red.id).updatedAt, t0);
});

// ---------------------------------------------------------------- tasima

test('kriz turu, proje dosyasi ve eski veri: denge ve yeni oge alanlari tasinir', () => {
  const { s, d, run, fa, blue, red, tank } = setup();
  run('faction:update', { id: fa.id, patch: { parties: { profiles: [d.id] } } });
  run('session:balance', { patch: { lossRate: 1.5 } });
  run('item:update', { id: blue.id, patch: { fort: 'trench', ammo: 30, cutOff: true, veterancy: 1, battles: 2, repairs: [{ typeId: tank.id, count: 3 }] } });
  run('intel:reveal', { itemId: red.id, factionId: fa.id });
  const snap = run('snapshot:create', { name: 'Tur 1' }).data.snapshot;
  const raw = s.snapshots.find((n) => n.id === snap.id);
  assert.equal(raw.data.balance.lossRate, 1.5);
  run('session:balance', { reset: true });
  run('item:update', { id: blue.id, patch: { fort: '', ammo: 100, cutOff: false, veterancy: 0, battles: 0, repairs: [] } });
  run('snapshot:restore', { id: snap.id });
  assert.equal(s.balance.lossRate, 1.5);
  const back = itemOf(s, blue.id);
  assert.deepEqual([back.fort, back.ammo, back.cutOff, back.veterancy, back.battles], ['trench', 30, true, 1, 2]);
  assert.deepEqual(back.repairs, [{ typeId: tank.id, count: 3 }]);
  assert.deepEqual(itemOf(s, red.id).intel, { profiles: [d.id], groups: [] });
  // denge tasimayan eski kriz turu bugunku ayari korur
  s.snapshots.push({ id: 'n_eskieskiesk', name: 'Eski', nameEn: '', createdAt: 1, by: '', data: { layers: s.layers, items: s.items } });
  run('session:balance', { patch: { lossRate: 2.2 } });
  run('snapshot:restore', { id: 'n_eskieskiesk' });
  assert.equal(s.balance.lossRate, 2.2);
  // proje dosyasi
  const { tokens, ...rest } = s;
  const project = { format: PROJECT_FORMAT, version: PROJECT_VERSION, ...JSON.parse(JSON.stringify(rest)) };
  const copy = sessionFromProject(project);
  assert.equal(copy.balance.lossRate, 2.2);
  assert.deepEqual(copy.items.find((i) => i.id === blue.id).repairs, [{ typeId: tank.id, count: 3 }]);
  assert.deepEqual(copy.factions.find((f) => f.id === fa.id).parties, { profiles: [d.id], groups: [] });
  assert.deepEqual(normalizeBalance(sessionFromProject({ ...project, balance: undefined }).balance), { ...BALANCE_DEFAULTS });
  // SPEC-v6 oncesi oturum: varsayilan denge, artik olmayan profil istihbarattan atilir
  const old = JSON.parse(JSON.stringify(s));
  delete old.balance;
  old.items.find((i) => i.id === red.id).intel = { profiles: [d.id, 'p_silinmissss'] };
  const up = upgradeSession(old, () => {});
  assert.equal(up.balance.lossRate, 1);
  assert.deepEqual(up.items.find((i) => i.id === red.id).intel, { profiles: [d.id], groups: [] });
});

// ---------------------------------------------------------------- canli

async function withServer({ war }, fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v6-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, war });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, body) => {
    const res = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    assert.ok(res.ok, `${url}: ${data.error}`);
    return data;
  };
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    c.ok = async (kind, payload) => {
      const r = await c.op(kind, payload);
      assert.equal(r.ok, true, `${kind}: ${r.error}`);
      return r.data;
    };
    c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
    c.patches = (from = 0) => c.msgs.slice(from).filter((m) => m.event === 'patch').map((m) => m.data);
    c.raw = () => JSON.stringify(c.msgs);
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
    socks.push(sock);
  });
  try {
    const created = await post('/api/sessions', { name: 'Canlı v6', adminUsername: 'masa', adminPassword: 'v6-sifre-123' });
    const admin = await connect(created.token);
    const layer = (await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const hidden = (await admin.ok('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    const dp = (await admin.ok('profile:create', { username: 'delege', password: 'v6-sifre-456', role: 'delegate', canEdit: true })).profile;
    const logged = await post('/api/login', { code: created.code, username: 'delege', password: 'v6-sifre-456' });
    const delegate = await connect(logged.token);
    await fn({ srv, base, admin, delegate, dp, layer, hidden, created, logged, connect, post });
  } finally {
    for (const sock of socks) sock.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('canli: SPEC-v6 alanlari ve denge delegeye hicbir yamada, durumda, yanitta, yedekte ya da proje dosyasinda gitmez', async () => {
  const simulate = fakeSimulate();
  await withServer({ war: { simulateBattle: simulate } }, async ({ srv, base, admin, delegate, dp, layer, hidden, created, logged, connect }) => {
    const fa = (await admin.ok('faction:create', { faction: { name: 'Mavi Ordu' } })).faction;
    const fb = (await admin.ok('faction:create', { faction: { name: 'Kızıl Ordu' } })).faction;
    await admin.ok('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
    const tank = (await admin.ok('unitType:create', { unitType: { name: 'Gizli Tank Modeli', category: 'tank' } })).unitType;
    const mk = async (title, factionId, lid, lng, count) => (await admin.ok('item:create', {
      item: { type: 'marker', layerId: lid, title, factionId, geometry: pt(lng), forcesHidden: true, forces: [{ typeId: tank.id, count }] },
    })).item;
    const a = await mk('Açık Üs', fa.id, layer.id, 35.5, 120);
    const b = await mk('Gizli Üs', fb.id, hidden.id, 35.6, 213);
    const markD = delegate.msgs.length;
    const markA = admin.msgs.length;
    // gormedigi alanlar: delegeye yama gitmez
    await admin.ok('item:update', { id: a.id, patch: { ammo: 15, cutOff: true, veterancy: 2, battles: 4, repairs: [{ typeId: tank.id, count: 3 }], fort: 'trench', shaken: true } });
    const bal = await admin.ok('session:balance', { patch: { lossRate: 2.5, interceptKm: 333 } });
    assert.equal(bal.balance.lossRate, 2.5);
    await bariyer(delegate);
    assert.equal(delegate.patches(markD).filter((p) => p.items).length, 0, 'gizli alan degisikligi delegeye yama gondermez');
    const markOwn = delegate.msgs.length;
    await admin.ok('faction:update', { id: fa.id, patch: { parties: { profiles: [dp.id] } } });
    const sup = await admin.op('item:resupply', { ids: [a.id] });
    assert.equal(sup.ok, false, 'ikmal hatti kesik');
    assert.ok(sup.errorEn);
    await bariyer(delegate);
    // SPEC-v44 2.5: giris tarafa baglaninca gordugu kendi ikonu yalniz "ours" isaretiyle bir kez gelir
    const own = delegate.patches(markOwn).filter((p) => p.items).flatMap((p) => p.items.upsert);
    assert.deepEqual(own.map((x) => [x.id, x.ours, 'factionId' in x, 'forces' in x, 'ammo' in x]), [[a.id, true, false, false, false]]);
    assert.ok(admin.patches(markA).some((p) => p.balance && p.balance.lossRate === 2.5), 'admin yamasinda denge');
    assert.ok(admin.patches(markA).some((p) => p.items?.upsert?.some((x) => x.id === a.id && x.cutOff === true)));
    // delege yazamaz
    const w = await delegate.op('item:update', { id: a.id, patch: { ammo: 100, fort: 'network' } });
    assert.equal(w.ok, false);
    assert.ok(w.error && w.errorEn);
    for (const kind of ['item:repair', 'item:resupply', 'session:balance', 'intel:reveal', 'intel:scan']) {
      const r = await delegate.op(kind, { id: a.id, ids: [a.id], patch: { lossRate: 3 }, itemId: a.id, factionId: fa.id });
      assert.equal(r.ok, false, kind);
      assert.match(r.errorEn, /Crisis Staff/);
    }
    // oyun tarihi ve kosullar herkese
    const markD2 = delegate.msgs.length;
    await admin.ok('session:update', { patch: { settings: { gameDate: '2026-11-08', conditions: { time: 'night', weather: 'rain' } } } });
    await bariyer(delegate);
    const sp = delegate.patches(markD2).find((p) => p.session);
    assert.equal(sp.session.settings.gameDate, '2026-11-08');
    assert.deepEqual(sp.session.settings.conditions, { time: 'night', weather: 'rain' });
    const bad = await admin.ok('session:update', { patch: { settings: { gameDate: '31/02/2026' } } });
    assert.equal(bad.session.settings.gameDate, '2026-11-08', 'gecersiz tarih atilir, eski tarih kalir');
    // istihbaratla acma: delege gizli ikonu tahmini sayilarla gorur
    const markD3 = delegate.msgs.length;
    await admin.ok('intel:reveal', { itemId: b.id, factionId: fa.id });
    await bariyer(delegate);
    const seen = delegate.patches(markD3).flatMap((p) => p.items?.upsert || []).find((x) => x.id === b.id);
    assert.ok(seen, 'acilan ikon delegeye gider');
    const salt = srv.db.get(created.sessionId).intelSalt;
    assert.match(salt, /^[0-9a-f]{32}$/, 'oturumun istihbarat sirri var');
    assert.deepEqual(seen.forcesView, [{ name: 'Gizli Tank Modeli', category: 'tank', count: approxCount(213, b.id, salt), approx: true }]);
    // catisma: motor girdisi ve rapor; delegeye savas verisi gitmez
    const rep = (await admin.ok('battle:simulate', { sideA: [a.id], sideB: [b.id], seed: 3 })).battle;
    const input = simulate.calls.at(-1);
    assert.deepEqual(input.conditions, { time: 'night', weather: 'rain' });
    assert.equal(input.balance.interceptKm, 333);
    assert.equal(input.sides[0].units[0].cutOff, true);
    assert.ok(Array.isArray(rep.civilians));
    assert.ok('news' in rep);
    if (civil) assert.ok(rep.news && rep.news.tr, 'gercek civil.js ile bulten');
    await admin.ok('battle:apply', { id: rep.id });
    // yeni baglanan delege: tam durum
    const fresh = await connect(logged.token);
    await bariyer(delegate);
    await bariyer(fresh);
    for (const c of [delegate, fresh]) noSecrets(c.raw(), ['Mavi Ordu', 'Kızıl Ordu', 'intelSalt', salt]);
    const st = fresh.state();
    assert.equal('balance' in st, false);
    assert.equal(st.session.settings.gameDate, '2026-11-08');
    assert.equal(st.items.find((x) => x.id === b.id).forcesView[0].approx, true);
    // admin tam durumu dengeyi tasir
    const adm2 = await connect((await (await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: created.code, username: 'masa', password: 'v6-sifre-123' }) })).json()).token);
    assert.equal(adm2.state().balance.lossRate, 2.5);
    // Kriz Masasi sirri alir: "taraf gozuyle bak" delegeyle ayni tahmini kurar
    assert.equal(adm2.state().session.intelSalt, salt);
    const asParty = filterStateFor(adm2.state(), { ...dp, groupIds: [] }).items.find((x) => x.id === b.id);
    assert.deepEqual(asParty.forcesView, st.items.find((x) => x.id === b.id).forcesView, 'taraf gozuyle bak = delege');
    // proje dosyasi: Kriz Masasi alir (denge ve yeni alanlarla), delege alamaz
    const exp = await fetch(`${base}/api/sessions/${created.sessionId}/export`, { headers: { Authorization: `Bearer ${created.token}` } });
    const project = await exp.json();
    assert.equal(project.balance.lossRate, 2.5);
    assert.equal(project.items.find((x) => x.id === a.id).cutOff, true);
    assert.equal('intelSalt' in project, false, 'istihbarat sirri proje dosyasina girmez');
    const denied = await fetch(`${base}/api/sessions/${created.sessionId}/export`, { headers: { Authorization: `Bearer ${logged.token}` } });
    assert.equal(denied.status, 403);
    noSecrets(await denied.text(), ['Mavi Ordu']);
    // yedek denge ve yeni alanlari tasir; geri yukleme dengeyi geri getirir
    const made = await srv.backups.backupSession(srv.db.get(created.sessionId), { force: true });
    const doc = await srv.backups.read(created.sessionId, made.id);
    assert.equal(doc.data.balance.lossRate, 2.5);
    assert.equal(doc.data.items.find((x) => x.id === b.id).intel.profiles[0], dp.id);
    assert.equal(JSON.stringify(doc).includes(salt), false, 'yedekte istihbarat sirri yok');
    await admin.ok('session:balance', { reset: true });
    await admin.ok('backup:restore', { id: made.id });
    assert.equal(srv.db.get(created.sessionId).balance.lossRate, 2.5);
    await bariyer(delegate);
    noSecrets(delegate.raw(), ['Mavi Ordu', 'Kızıl Ordu']);
  });
});

test('canli: intel:scan gercek detections ile calisir', async () => {
  need(intel, 'intel');
  await withServer({ war: { simulateBattle: fakeSimulate() } }, async ({ admin, layer, hidden }) => {
    const fa = (await admin.ok('faction:create', { faction: { name: 'A' } })).faction;
    const fb = (await admin.ok('faction:create', { faction: { name: 'B' } })).faction;
    await admin.ok('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
    const radar = (await admin.ok('unitType:create', { unitType: { name: 'Radar', category: 'radar', scores: { detection: 100 } } })).unitType;
    const tank = (await admin.ok('unitType:create', { unitType: { name: 'Tank', category: 'tank' } })).unitType;
    const eye = (await admin.ok('item:create', { item: { type: 'marker', layerId: layer.id, factionId: fa.id, geometry: pt(35.5), forces: [{ typeId: radar.id, count: 1 }] } })).item;
    const foe = (await admin.ok('item:create', { item: { type: 'marker', layerId: hidden.id, factionId: fb.id, geometry: pt(35.55), forces: [{ typeId: tank.id, count: 10 }] } })).item;
    const res = await admin.ok('intel:scan', {});
    assert.ok(res.detections.some((x) => x.factionId === fa.id && x.itemId === foe.id && x.by === eye.id), JSON.stringify(res));
  });
});
