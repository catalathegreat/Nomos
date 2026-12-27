// Gelistirme plani 18: denetimlerdeki rastgele senaryo betikleri kalici test oldu. Hepsi tohumlu (her kosuda ayni
// senaryolar) ve test basina 1-3 sn. Kaynak betikler docs/denetim/genel-2026-11-08/ altinda:
//   1. motor degismezleri       scratch-savas-depo/fuzz.mjs      (NaN yok, negatif yok, after<=before, rapor-tablo, belirlenimcilik)
//   2. op atomikligi            scratch-sunucu/fuzz-atomik.mjs   (rastgele op dizisinde reddedilen op durumu degistirmez)
//   3. savas sisi yama yolu     scratch-sunucu/tutarlilik.mjs    (delegeye giden yama tam durumla tutarli, gizli alan yok)
// Bir test duserse mesajdaki tohum ve adim numarasi senaryoyu yeniden uretir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { simulateBattle } from '../../shared/combat.js';
import { UNIT_CATEGORIES } from '../../shared/units.js';
import { detections } from '../../shared/intel.js';
import { filterStateFor } from '../../shared/visibility.js';
import { applyOp, newSessionData, makeProfile, OP_KINDS } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { startServer } from '../../server/index.js';
import { unitStamp } from '../../shared/units-split.js';
import { reinforcePlans } from '../../shared/reinforce.js';
import { bariyer } from '../yardimcilar/bekle.js';

// Tohumlu ureteç (denetim betikleriyle ayni dogrusal esliksel ureteç)
function rng(seed) {
  let s = seed >>> 0;
  const R = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  R.pick = (a) => a[Math.floor(R() * a.length)];
  R.int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
  return R;
}

// ---------------------------------------------------------------- 1. motor degismezleri

function battleMaker(R) {
  const { pick, int } = R;
  const makeTypes = () => UNIT_CATEGORIES.map((c, i) => {
    const scores = {};
    for (const k of c.attrs) if (R() < 0.9) scores[k] = R() < 0.1 ? pick([0, 100]) : int(0, 100);
    const t = { id: `t${i}`, name: `${c.key}-tip`, category: c.key, scores };
    if (R() < 0.3) t.multiplier = pick([0.1, 0.5, 2, 5, 10]);
    if (R() < 0.2) t.rangeKm = pick([0, 1, 50, 300]);
    if (R() < 0.15) t.targets = { infantry: R(), vehicle: R(), air: R(), sea: R() };
    return t;
  });
  const makeUnit = (id, types, side, at) => ({
    itemId: id, title: `Ikon ${id}`, factionId: `f${side}`, lat: at.lat + (R() - 0.5) * 0.6, lng: at.lng + (R() - 0.5) * 0.6,
    lines: Array.from({ length: int(1, 3) }, () => ({ typeId: R() < 0.03 ? 'yok' : pick(types).id, count: pick([0, 1, 2, 5, 20, 100, 1000, int(1, 300)]) })),
    ...(R() < 0.2 ? { fort: pick(['trench', 'network', 'x']) } : {}),
    ...(R() < 0.2 ? { ammo: pick([0, 5, 29, 60]) } : {}),
    ...(R() < 0.1 ? { cutOff: true } : {}),
    ...(R() < 0.15 ? { veterancy: int(0, 4) } : {}),
  });
  const makeTerrain = (list) => {
    const t = {};
    for (const a of list) for (const b of list) {
      if (a.factionId === b.factionId || R() < 0.3) continue;
      const clear = R() < 0.6;
      t[`${a.itemId}|${b.itemId}`] = {
        available: R() < 0.95, ...(R() < 0.5 ? { distanceKm: R() * 40 } : {}),
        losClear: clear, losPartial: !clear && R() < 0.5, ...(R() < 0.5 ? { losShare: R() } : {}),
        elevA: int(0, 1500), elevB: int(0, 1500), slopeDeg: (R() - 0.5) * 30,
        ruggedA: R(), ruggedB: R(), urbanA: R() < 0.2, urbanB: R() < 0.2, waterA: R() < 0.05, waterB: R() < 0.05,
      };
    }
    return t;
  };
  const conditions = () => (R() < 0.5 ? { conditions: { time: pick(['day', 'night']), weather: pick(['clear', 'rain', 'fog', 'storm']) } } : {});
  const factions = [{ id: 'f0', name: 'Kirmizi' }, { id: 'f1', name: 'Mavi' }];
  return {
    normal(i) {
      const types = makeTypes();
      const A = Array.from({ length: int(1, 4) }, (_, k) => makeUnit(`a${k}`, types, 0, { lat: 36, lng: 36 }));
      const B = Array.from({ length: int(1, 4) }, (_, k) => makeUnit(`b${k}`, types, 1, { lat: 36.1, lng: 36.1 }));
      return {
        sides: [{ key: 'A', posture: pick(['attack', 'defend', 'dug_in', 'x']), units: A }, { key: 'B', posture: pick(['attack', 'defend', 'dug_in']), units: B }],
        unitTypes: types, factions, terrain: R() < 0.8 ? makeTerrain([...A, ...B]) : {}, rounds: pick([1, 3, 6, 20, 0, -3, 'x', null]), seed: i,
        ...conditions(),
        ...(R() < 0.3 ? { balance: { lossRate: pick([0.25, 1, 3]), airDefense: pick([0.25, 3]), ammoUse: pick([0, 3]) } } : {}),
      };
    },
    // Uzaktan vurus: A yaninda vuranlar (+ gozcu), B yaninda hedef ve savunma perdesi
    strike(i) {
      const types = makeTypes();
      const strikeCats = types.filter((t) => ['artillery', 'rocket_artillery', 'warship', 'missile_ship', 'fighter', 'bomber'].includes(t.category));
      const radar = types.find((t) => t.category === 'radar');
      const shooters = Array.from({ length: int(1, 3) }, (_, k) => ({
        itemId: `s${k}`, title: `Vuran ${k}`, factionId: 'f0', lat: 35 + R() * 1.2, lng: 35 + R() * 1.2,
        lines: [{ typeId: pick(strikeCats).id, count: pick([1, 2, 4, 12, 40]) }, ...(R() < 0.2 ? [{ typeId: radar.id, count: 1 }] : [])],
        ...(R() < 0.2 ? { ammo: pick([0, 10, 50]) } : {}),
      }));
      const target = makeUnit('t0', types, 1, { lat: 36.2, lng: 36.2 });
      const screens = Array.from({ length: int(0, 3) }, (_, k) => {
        const t = pick(types.filter((x) => ['sam', 'manpads', 'aa_gun', 'radar', 'fighter', 'warship'].includes(x.category)));
        return { itemId: `d${k}`, title: `Savunma ${k}`, factionId: 'f1', lat: 35.8 + R() * 0.6, lng: 35.8 + R() * 0.6, role: 'screen', lines: [{ typeId: t.id, count: pick([1, 3, 8]) }] };
      });
      const observers = R() < 0.3 ? [{ itemId: 'o0', title: 'Gozcu', factionId: 'f0', lat: 36.21, lng: 36.21, role: 'observer', lines: [{ typeId: types[0].id, count: 10 }] }] : [];
      return {
        mode: 'strike', approach: pick(['standoff', 'close', 'sead']),
        sides: [{ key: 'A', posture: 'attack', units: [...shooters, ...observers] }, { key: 'B', posture: pick(['defend', 'dug_in', 'attack']), units: [target, ...screens] }],
        unitTypes: types, factions, terrain: R() < 0.7 ? makeTerrain([...shooters, target, ...screens]) : {}, rounds: pick([1, 2, 3]), seed: 100000 + i,
        ...conditions(),
      };
    },
  };
}

// Raporda NaN/Infinity olan sayi: yol ya da null
function badNumber(v, at = 'rapor') {
  if (typeof v === 'number') return Number.isFinite(v) ? null : at;
  if (!v || typeof v !== 'object') return null;
  for (const [k, x] of Object.entries(v)) {
    const r = badNumber(x, `${at}.${k}`);
    if (r) return r;
  }
  return null;
}

// Uretim zamani ve kimlik disinda rapor
const comparable = (rep) => { const { id, createdAt, ...rest } = rep; return JSON.stringify(rest); };

function checkReport(input, kind, tag) {
  const rep = simulateBattle(structuredClone(input));
  const again = simulateBattle(structuredClone(input));
  assert.equal(comparable(again), comparable(rep), `${tag}: ayni girdi ayni raporu vermeli (belirlenimcilik)`);
  const nan = badNumber(rep);
  assert.equal(nan, null, `${tag}: sayi NaN/Infinity: ${nan}`);
  const txt = JSON.stringify([rep.summary, rep.notes, rep.roundsLog]);
  const m = txt.match(/.{0,60}(NaN|undefined|Infinity|\[object).{0,30}/);
  assert.equal(m, null, `${tag}: metinde ${m && m[0]}`);
  for (const sd of rep.sides) {
    assert.ok(sd.lossPct >= 0 && sd.lossPct <= 100, `${tag}: ${sd.key} kayip yuzdesi ${sd.lossPct}`);
    for (const u of sd.units) {
      for (const l of u.lines) {
        assert.ok(Number.isInteger(l.before) && l.before >= 0, `${tag}: ${u.title}/${l.name} before ${l.before}`);
        assert.ok(Number.isInteger(l.after) && l.after >= 0 && l.after <= l.before, `${tag}: ${u.title}/${l.name} after ${l.after} before ${l.before}`);
        assert.equal(l.lost, l.before - l.after, `${tag}: ${u.title}/${l.name} lost = before - after`);
      }
      for (const k of ['ammoBefore', 'ammoAfter']) {
        if (u[k] !== undefined) assert.ok(u[k] >= 0 && u[k] <= 100, `${tag}: ${u.title} ${k} ${u[k]}`);
      }
    }
  }
  // Tur gunlugundeki kayiplar tablodaki kayba esit (gunluk kirpilmadiysa)
  const truncated = rep.roundsLog.some((r) => r.events.some((e) => /satırda daha kayıp var/.test(e.tr)));
  if (!truncated) {
    const sum = new Map();
    for (const r of rep.roundsLog) for (const e of r.events) {
      const mm = e.tr.match(/^(.*): (\d+) kayıp \(başlıca /);
      if (mm) sum.set(mm[1], (sum.get(mm[1]) || 0) + Number(mm[2]));
    }
    const lost = new Map();
    for (const sd of rep.sides) for (const u of sd.units) for (const l of u.lines) {
      const key = `${u.title} / ${l.name}`;
      // SPEC-v21: harcanan kamikaze muhimmati (spent) kayip gunlugune girmez
      lost.set(key, (lost.get(key) || 0) + l.lost - (l.spent || 0));
    }
    for (const [key, v] of lost) assert.equal(sum.get(key) || 0, v, `${tag}: gunluk ve tablo kaybi (${key})`);
    for (const key of sum.keys()) assert.ok(lost.has(key), `${tag}: gunlukte tabloda olmayan satir ${key}`);
  }
  if (kind === 'strike' && /gerçekleşmedi/.test(rep.summary.text)) {
    const hit = rep.sides[1].units.filter((u) => !u.role).flatMap((u) => u.lines).reduce((n, l) => n + l.lost, 0);
    assert.equal(hit, 0, `${tag}: vurus gerceklesmedi ama hedefte kayip`);
  }
  return rep;
}

test('rastgele: savas motoru degismezleri (normal catisma + uzaktan vurus, tohumlu)', () => {
  const SEED = 20261108;
  const R = rng(SEED);
  const make = battleMaker(R);
  let strikeMissed = 0;
  let lossy = 0;
  for (let i = 0; i < 300; i++) {
    const n = checkReport(make.normal(i), 'normal', `tohum ${SEED} normal #${i}`);
    if (n.sides.some((sd) => sd.lossPct > 0)) lossy++;
    const s = checkReport(make.strike(i), 'strike', `tohum ${SEED} vurus #${i}`);
    if (/gerçekleşmedi/.test(s.summary.text)) strikeMissed++;
  }
  // Uretecin gercekten catisma urettigi: senaryolarin cogunda kayip var
  assert.ok(lossy > 150, `kayipli catisma sayisi ${lossy}`);
  assert.ok(strikeMissed < 300, 'vuruslarin hepsi bos gecmemeli');
});

// ---------------------------------------------------------------- 2. op atomikligi

const FAKE = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });

function atomicSeed() {
  const admin = makeProfile({ username: 'kriz', role: 'admin', passHash: FAKE });
  const s = newSessionData({ name: 'Rastgele', admin });
  const run = (kind, payload = {}, ctx = {}) => applyOp(s, admin, { kind, ...payload }, { passHash: FAKE, ...ctx });
  const open = run('layer:create', { layer: { name: 'Acik', visibility: { mode: 'public' } } }).data.layer;
  const hid = run('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const g = run('group:create', { group: { name: 'Grup' } }).data.group;
  const del = run('profile:create', { username: 'del', password: 'abcd1234', canEdit: true, groupIds: [g.id] }).data.profile;
  run('profile:create', { username: 'obs', password: 'abcd1234', role: 'observer' });
  run('palette:create', { entry: { name: 'Etiket' } });
  const fa = run('faction:create', { faction: { name: 'A' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'B' } }).data.faction;
  run('faction:update', { id: fa.id, patch: { profiles: [del.id] } });
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const tank = run('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).data.unitType;
  const inf = run('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const mk = (x) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: pt(), ...x } }).data.item;
  const a = mk({ title: 'A1', factionId: fa.id, forces: [{ typeId: tank.id, count: 20 }, { typeId: inf.id, count: 100 }], geometry: pt(35.6, 33.8) });
  const b = mk({ title: 'B1', factionId: fb.id, forcesHidden: true, forces: [{ typeId: tank.id, count: 15 }], geometry: pt(35.55, 33.85) });
  run('item:create', { item: { type: 'polygon', layerId: hid.id, geometry: { type: 'Polygon', coordinates: [[[35, 33], [36, 33], [36, 34], [35, 33]]] } } });
  applyOp(s, s.profiles.find((p) => p.id === del.id), { kind: 'item:create', item: { type: 'marker', layerId: open.id, geometry: pt(), title: 'del' } });
  run('country:update', { code: 'LB', patch: { name: 'Lubnan', visibility: { mode: 'public' } } });
  run('snapshot:create', { name: 'tur1' });
  run('session:update', { patch: { settings: { gameDate: '2026-01-02' } } });
  run('gov:setup', { list: [{ id: 'TUR', kind: 'real', party: fa.id }, { id: 'SYR', kind: 'middle' }, { id: 'LBN', kind: 'real', fill: true }] });
  run('pact:sign', { type: 'ceasefire', sides: ['TUR', fb.id], visibility: { mode: 'public' } });
  run('agenda:add', { date: '2026-01-01', itemId: a.id, to: { lat: 33, lng: 35 } });
  run('view:save', { name: 'Ilk gorunum', view: { lat: 33.8, lng: 35.5, zoom: 9 } }); // SPEC-v15 5
  run('battle:simulate', { sideA: [a.id], sideB: [b.id], seed: 1, force: true }, { simulate: simulateBattle, terrain: {} });
  return s;
}

// Oturumun o anki varliklarindan kimlik secer (silinmisse yoksa uydurma kimlik: op reddedilir)
function liveIds(s, R) {
  const one = (list, f = () => true) => { const l = (list || []).filter(f); return l.length ? R.pick(l).id : 'x_yok123456'; };
  return {
    many: R() < 0.5, gov: R.pick([...Object.keys(s.govs || {}), 'TUR']), gov2: R.pick([...Object.keys(s.govs || {}), 'SYR']), free: R.pick(['DEU', 'EGY', 'JOR', 'IRQ']),
    item: one(s.items), item2: one(s.items), marker: one(s.items, (i) => i.type === 'marker'),
    layer: one(s.layers), layer2: one(s.layers), group: one(s.groups), pal: one(s.palette),
    del: one(s.profiles, (p) => p.role === 'delegate'), obs: one(s.profiles, (p) => p.role === 'observer'),
    fa: one(s.factions), fb: one(s.factions), ut: one(s.unitTypes), ut2: one(s.unitTypes),
    planOf: (id) => reinforcePlans(s, [id]).p25.stamp, cmd: one(s.items, (i) => !!i.command), stampOf: (id) => { const it = s.items.find((x) => x.id === id); return it ? unitStamp(it, s.layers.find((l) => l.id === it.layerId)) : ''; },
    snap: one(s.snapshots), battle: one(s.battles), view: one(s.views), pact: one(s.settings.pacts || []), todo: one(s.settings.agenda || []), prep: one(s.prepared), code: R.pick(['LB', 'SY', 'IL', 'JO', ...Object.keys(s.countries)]),
  };
}

function template(kind, I) {
  const T = {
    'item:create': { item: { type: 'marker', layerId: I.layer, geometry: pt(), title: 'yeni' } },
    'item:update': { id: I.item, patch: { title: 'x', geometry: pt(35.7, 33.7) } },
    'item:delete': { id: I.item },
    'items:bulkUpdate': { ids: [I.item, I.item2], patch: { status: 'damaged', layerId: I.layer2 } },
    'layer:create': { layer: { name: 'L' } },
    'layer:update': { id: I.layer, patch: { name: 'Yeni', visibility: { mode: 'custom', allowedProfiles: [I.del], allowedGroups: [] } } },
    'layer:delete': { id: I.layer, moveItemsTo: I.layer2 },
    'layer:reorder': { ids: [I.layer2, I.layer] },
    'layer:applyVisibility': { id: I.layer, visibility: { mode: 'admin' }, resetItems: true },
    'country:update': { code: I.code, patch: { name: 'Ulke', style: { fill: '#ff0000' }, pending: { name: 'taslak' } } },
    'country:reset': { code: I.code },
    'country:batch': { steps: [{ kind: 'country:update', code: I.code, patch: { name: 'Toprak' } }, { kind: 'item:update', id: I.item, patch: { title: 'adim' } }] },
    'publish:linked': { entityKind: 'item', id: I.item, visibility: { mode: 'public' } },
    'palette:create': { entry: { name: 'P2', color: '#123456' } },
    'palette:update': { id: I.pal, patch: { name: 'P3', public: true } },
    'palette:delete': { id: I.pal },
    'palette:reorder': { ids: [I.pal] },
    'profile:create': { username: 'yeni', password: 'abcd1234', role: 'delegate' },
    'profile:update': { id: I.del, patch: { displayName: 'D', groupIds: [I.group], password: 'yenisifre' } },
    'profile:delete': { id: I.obs },
    'group:create': { group: { name: 'G2' } },
    'group:update': { id: I.group, patch: { name: 'G3' } },
    'group:delete': { id: I.group },
    'session:update': { patch: { name: 'Ad', settings: { zoom: 5, gameDate: '2026-01-02' } } },
    'session:archive': { confirm: 'Rastgele' },
    'session:delete': { confirm: 'Rastgele' },
    'bulk:import': { layers: [{ id: 'tmp1', name: 'KML' }], items: [{ type: 'marker', layerId: 'tmp1', geometry: pt() }] },
    // SPEC-v44: anlasmalar ve yaklasan isler
    'pact:sign': { type: 'ceasefire', sides: [I.fa, I.fb], text: 'Ateşkes', visibility: { mode: 'public' } },
    // SPEC-v35 - v43: ulke durumu, kur, borc, olay, gercek veri
    'gov:setup': { list: [{ id: I.gov, kind: 'real', refresh: true, fill: I.many, party: I.fa }, { id: I.free, kind: I.many ? 'real' : 'middle', size: 's' }] },
    'gov:update': { id: I.gov, patch: { econ: { budget: 5e8 }, secret: ['econ'], delegation: { profiles: [I.del], groups: [I.group] } } },
    'gov:reset': { id: I.gov },
    'gov:settle': { ids: [I.gov], through: '2026-02-01' },
    'gov:fromHere': { ids: [I.gov] },
    'gov:ledger': { id: I.gov, amount: 1e6, note: 'elle' },
    'gov:loan': { id: I.gov, action: 'take', loan: { cur: 'USD', amount: 1e8, rate: 5, lender: I.gov2 } },
    'gov:model': { id: I.gov, action: I.many ? 'rebase' : 'off' },
    'gov:join': { from: I.gov, into: I.gov2 },
    'gov:share': { from: I.gov, into: I.gov2, share: 0.2 },
    'gov:land': { into: I.gov2, provinces: ['TUR-2289'] },
    'gov:remap': { id: I.gov },
    'gov:tie': { a: I.gov, b: I.gov2, type: 'sanction', on: true },
    'gov:politics': { id: I.gov, event: 'fell', rows: [] },
    'gov:crisis': { start: [{ kind: 'oil', size: 2, targets: [] }, { kind: 'exodus', size: 1, targets: [I.gov] }] },
    'gov:player': { id: I.gov, party: I.fa },
    'gov:ease': { id: I.gov },
    'gov:pay': { from: I.gov, to: I.gov2, amount: 1e6, cur: 'USD', mode: 'grant' },
    'gov:aid': { id: I.gov, share: 0 },
    'fx:update': { shock: { code: 'TRY', pct: -20 } },
    'bulletin:add': { text: 'Haber', source: 'press', visibility: { mode: 'public' } },
    'pact:update': { id: I.pact, text: 'yeni', visibility: { mode: 'custom', allowedProfiles: [I.del], allowedGroups: [] } },
    'pact:end': { id: I.pact },
    'pact:delete': { id: I.pact },
    'agenda:add': { date: '2026-01-01', itemId: I.marker, to: { lat: 33, lng: 35 } },
    'agenda:remove': { id: I.todo },
    'agenda:move': { id: I.todo },
    'snapshot:create': { name: 'tur2' },
    'snapshot:update': { id: I.snap, patch: { name: 'tur1b' } },
    'snapshot:list': {},
    'snapshot:restore': { id: I.snap },
    'snapshot:delete': { id: I.snap },
    'backup:list': {},
    'backup:restore': { id: '20260101-000000-000' },
    'faction:create': { faction: { name: 'C' } },
    'faction:update': { id: I.fa, patch: { name: 'AA', profiles: [I.del], groups: [I.group] } },
    'faction:delete': { id: I.fb },
    'faction:relation': { a: I.fa, b: I.fb, relation: 'ally' },
    'unitType:create': { unitType: { name: 'Top', category: 'artillery', rangeKm: 30 } },
    'unitType:update': { id: I.ut, patch: { name: 'Tank2', scores: { armor: 50 } } },
    'unitType:delete': { id: I.ut2 },
    'battle:simulate': { sideA: [I.marker], sideB: [I.item2], seed: 2, force: true },
    'battle:strike': { shooters: [I.marker], target: I.item2, salvos: 2, approach: 'standoff' },
    'battle:apply': { id: I.battle, play: true, ...(I.many ? { retreat: true } : {}) },
    'battle:delete': { id: I.battle },
    'item:repair': I.many ? { ids: [I.marker, I.item2] } : { id: I.marker },
    'item:recover': I.many ? { ids: [I.marker, I.item2] } : { id: I.marker },
    'battle:impact': { id: I.battle, retreat: I.many },
    'unit:reinforce': { ids: [I.marker], size: 'p25', stamp: I.planOf(I.marker) },
    'item:resupply': { ids: [I.marker, I.item2] },
    'session:balance': { patch: I.many ? { siegeDrain: 1, repairDays: 5 } : { lossRate: 1.2 } },
    'intel:reveal': { itemId: I.marker, factionId: I.fa },
    'intel:scan': {},
    'session:info': {},
    'session:timer': { action: 'start', minutes: 10, label: 'x' }, // SPEC-v14 2.2
    // SPEC-v15 5: acilis gorunumu ve Kriz Masasinin kayitli gorunumleri (kol C'nin istegi)
    'profile:homeView': { profileId: I.del, view: { lat: 33.8938, lng: 35.5018, zoom: 9 } },
    'view:save': { name: 'Gorunum', view: { lat: 33.5, lng: 35.7, zoom: 8 } },
    'view:update': { id: I.view, name: 'Yeni ad', view: { lat: 34, lng: 36, zoom: 7.5 } },
    'view:delete': { id: I.view },
    // SPEC-v16 3.1: coklu secim islemleri (kol A satirlari capanin ustunde durur)
    'items:move': { ids: [I.item, I.item2], dLng: 0.5, dLat: -0.25, nudge: true },
    'items:delete': { ids: [I.item, I.item2] },
    'items:createMany': { items: [{ type: 'marker', layerId: I.layer, geometry: pt(), title: 'kopya 1' }, { type: 'marker', layerId: I.layer, geometry: pt(), title: 'kopya 2' }] }, // SPEC-v16 3.3 (kol A3)
    // SPEC-v16 A: coklu secim (items:move, items:delete, items:createMany)
    // ---- SPEC-v16 kol ayraci (A ustune, D altina yazar; bu satir kalir) ----
    // SPEC-v16 D: hazir guncellemeler (prepared:*)
    // I.prep: canli bir paket varsa onun kimligi; yoksa uydurma kimlik (islem reddedilir, oturum degismemeli)
    'prepared:save': { title: 'Paket', text: 'not', visibility: { mode: 'public' }, reveal: { items: [I.item], layers: [I.layer], countries: [I.code] }, saveRound: true },
    'prepared:update': { id: I.prep || 'pr_yok1234567', text: 'yeni', reveal: { items: [I.item2] }, pinned: true },
    'prepared:move': { id: I.prep || 'pr_yok1234567', dir: -1 },
    'prepared:delete': { id: I.prep || 'pr_yok1234567' },
    'prepared:publish': { id: I.prep || 'pr_yok1234567', ifUpdatedAt: 0 },
    // v24 taraf islemleri (server/ops-party.js)
    'party:create': { reqId: '', name: 'Kuzey', color: '#2563eb', account: { username: 'kuzey', password: 'abcd1234', groupIds: [I.group] }, group: null, faction: {}, relations: { [I.fa]: 'hostile' }, legend: true },
    'party:update': { factionId: I.fa, patch: { name: 'Yeni ad', color: '#14b8a6' } },
    'party:link': { links: [{ factionId: I.fa, profileIds: [I.del] }] },
    'party:joinVisibility': { from: I.del, to: I.obs },
    'party:legend': { factionId: I.fa, on: true },
    'faction:relations': { set: [{ a: I.fa, b: I.fb, relation: 'ally' }] },
    // SPEC-v25 birlik ve komutanlik islemleri (server/ops-units.js); damgalar oturumdan (liveIds)
    'unit:split': { id: I.marker, rows: [{ count: 2, mode: 'equal', pattern: '{ad} {n}' }], rest: 'main', keep: 'command', command: { level: 'army' }, spreadKm: 5, expect: I.stampOf(I.marker) },
    'unit:merge': { ids: [I.marker, I.item2], into: I.marker, visibility: 'common', expect: [I.marker, I.item2].map((id) => ({ id, key: I.stampOf(id) })) },
    'command:create': { reqId: 'req-aaaaaaaa', itemId: I.marker, level: 'corps', members: [I.item2] },
    'command:assign': { ids: [I.item, I.item2], commandId: I.cmd },
    'command:dissolve': { id: I.cmd, children: 'parent' },
    'command:setFaction': { id: I.cmd, factionId: I.fb, expect: [{ id: I.cmd, key: I.stampOf(I.cmd) }] },
  };
  // Sablonu henuz yazilmamis yeni op turu da denenir: kimlik ve bos yama ile (mutasyon alanlari ekler)
  return T[kind] || { id: I.item, patch: {} };
}

function mutate(op, R, I) {
  const POOL = [null, undefined, 0, -1, 1.5, 1e308, NaN, Infinity, '', 'x', 'yoyo'.repeat(3000), true, false, [], [null], [1, 'a'], {}, { a: 1 },
    { type: 'Point', coordinates: [999, 999] }, { mode: 'custom', allowedProfiles: 5 }, '__proto__', 'constructor', [[[]]], { toString: 1 },
    I.item, I.layer, I.del, I.group, I.fa, I.ut, I.snap, I.battle, 'p_yok123456', [I.item, I.item]];
  const o = structuredClone(op);
  const n = 1 + Math.floor(R() * 3);
  for (let k = 0; k < n; k++) {
    let holder = o;
    let key = R.pick(Object.keys(o).length ? Object.keys(o) : ['x']);
    for (let d = 0; d < 3 && holder[key] && typeof holder[key] === 'object' && R() < 0.6; d++) {
      const keys = Object.keys(holder[key]);
      if (!keys.length) break;
      holder = holder[key];
      key = R.pick(keys);
    }
    if (R() < 0.15) key = R.pick(['extra', 'id', 'patch', 'visibility', 'forces', 'geometry', 'layerId', 'password', 'role', 'profiles', 'settings', 'name']);
    const v = R.pick(POOL);
    holder[key] = typeof v === 'object' && v !== null ? structuredClone(v) : v;
  }
  return o;
}

const ser = (s) => JSON.stringify(s, (k, v) => (v instanceof Set ? [...v] : v));

test('rastgele: op dizisinde reddedilen op oturumu degistirmez (tohumlu, her op turu)', () => {
  const ctx = () => ({ passHash: FAKE, simulate: simulateBattle, terrain: {}, detections, backups: [], backup: null });
  const tally = { ok: 0, rejected: 0 };
  const kinds = new Map();
  const seeds = process.env.TOHUM ? Array.from({ length: Number(process.env.TOHUM) }, (_, i) => i + 1) : [7, 1108, 424242]; // genis kosu: TOHUM=200
  for (const SEED of seeds) {
    const R = rng(SEED);
    const s = atomicSeed();
    for (let step = 0; step < 700; step++) {
      const kind = R.pick(OP_KINDS);
      const I = liveIds(s, R);
      const base = template(kind, I);
      const roll = R();
      const actor = roll < 0.75 ? s.profiles.find((p) => p.role === 'admin')
        : (roll < 0.92 ? s.profiles.find((p) => p.role === 'delegate') : s.profiles.find((p) => p.role === 'observer'));
      if (!actor) continue;
      const op = { kind, ...(R() < 0.25 ? structuredClone(base) : mutate(base, R, I)) };
      const shown = JSON.stringify(op, (k, v) => (typeof v === 'string' && v.length > 60 ? `${v.slice(0, 20)}...` : v)).slice(0, 240);
      const before = ser(s);
      try {
        // session:archive / session:delete burada yalniz istek doner (readOnly); dosya tasima sunucuda
        applyOp(s, actor, op, ctx());
      } catch (e) {
        tally.rejected++;
        const k = kinds.get(kind) || { ok: 0, rejected: 0 };
        k.rejected++; k.why = e.message;
        kinds.set(kind, k);
        if (ser(s) !== before) {
          const b = JSON.parse(before);
          const a = JSON.parse(ser(s));
          const keys = Object.keys({ ...a, ...b }).filter((x) => JSON.stringify(a[x]) !== JSON.stringify(b[x]));
          assert.fail(`tohum ${SEED} adim ${step}: reddedilen ${kind} (${actor.role}) oturumu degistirdi [${keys.join(', ')}]: `
            + `${e && e.message} / op ${shown}`);
        }
        continue;
      }
      tally.ok++;
      const k = kinds.get(kind) || { ok: 0, rejected: 0 };
      k.ok++;
      kinds.set(kind, k);
    }
  }
  if (process.env.DOKUM) console.log([...kinds].map(([k, v]) => `${k} ${v.ok}/${v.rejected}${v.ok ? '' : ` ${v.why}`}`).join('\n'));
  // Dizi gercekten iki yolu da yurudu: hem kabul hem ret var, op turlerinin cogu denendi
  assert.ok(tally.ok > 150 && tally.rejected > 300, JSON.stringify(tally));
  assert.ok(kinds.size >= OP_KINDS.length - 3, `denenen tur ${kinds.size}/${OP_KINDS.length}`);
});

// ---------------------------------------------------------------- 3. savas sisi yama yolu

// Delegeye hicbir mesajda gitmemesi gereken alanlar (shared/visibility.js redactEntity ve filterStateFor)
const SECRET_KEYS = new Set(['cover', 'visibility', 'allowedProfiles', 'allowedGroups', 'editors', 'createdBy', 'linked', 'pending', 'passHash',
  'intelSalt', 'savedAt', 'factionId', 'forces', 'forcesHidden', 'forcesVisible', 'fort', 'ammo', 'cutOff', 'siege', 'veterancy', 'repairs',
  'intel', 'draftOnly', 'command', 'commandId', 'intelSeed', 'forcesFor', 'rowOrder', 'payer', 'toll', 'land']);
const SECRET_TOP = ['factions', 'relations', 'unitTypes', 'battles', 'balance'];

function secretPath(v, at = '') {
  if (!v || typeof v !== 'object') return null;
  for (const [k, x] of Object.entries(v)) {
    if (!Array.isArray(v) && SECRET_KEYS.has(k)) return `${at}.${k}`;
    const r = secretPath(x, `${at}.${k}`);
    if (r) return r;
  }
  return null;
}

// Istemcinin store.applyPatch'i gibi ayna: tam durum gelince yenilenir, yama gelince uygulanir
function mirrorOf(c) {
  const m = { st: null, sent: { items: new Set(), layers: new Set(), palette: new Set(), countries: new Set() } };
  const upsert = (list, ups) => {
    for (const x of ups || []) {
      const i = list.findIndex((y) => y.id === x.id);
      if (i >= 0) list[i] = x; else list.push(x);
    }
  };
  const note = (st) => {
    for (const k of ['items', 'layers', 'palette']) for (const x of st[k] || []) m.sent[k].add(x.id);
    for (const code of Object.keys(st.countries || {})) m.sent.countries.add(code);
  };
  c.sock.on('state', (st) => { m.st = structuredClone(st); note(st); });
  c.sock.on('patch', (p) => {
    const r = m.st;
    for (const k of ['items', 'layers', 'palette', 'groups']) {
      if (!p[k]) continue;
      upsert(r[k], p[k].upsert);
      if (p[k].remove) r[k] = r[k].filter((x) => !p[k].remove.includes(x.id));
      if (k !== 'groups') for (const x of p[k].upsert || []) m.sent[k].add(x.id);
    }
    if (p.countries) {
      for (const x of p.countries.upsert || []) { r.countries[x.code] = x; m.sent.countries.add(x.code); }
      for (const code of p.countries.remove || []) delete r.countries[code];
    }
    if (p.session) r.session = { ...r.session, ...p.session };
  });
  return m;
}

const byId = (list) => (list || []).map((x) => JSON.stringify(x)).sort();
function comparable3(st) {
  const { rev, ...session } = st.session || {};
  return {
    session: JSON.stringify(session),
    items: byId(st.items), layers: byId(st.layers), palette: byId(st.palette), groups: byId(st.groups),
    countries: Object.keys(st.countries || {}).sort().map((k) => JSON.stringify(st.countries[k])),
  };
}

test('rastgele: savas sisi yama yolu delegenin tam durumuyla tutarli ve gizli alan icermez (gercek sunucu, tohumlu)', async () => {
  const SEED = 7;
  const R = rng(SEED);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-rastgele-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, body) => (await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    c.ok = async (kind, payload) => {
      const r = await c.op(kind, payload);
      assert.equal(r.ok, true, `${kind}: ${r.error}`);
      return r.data;
    };
    c.mirror = mirrorOf(c);
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
  });
  try {
    const created = await post('/api/sessions', { name: 'Sis', adminUsername: 'masa', adminPassword: 'gizli123' });
    const sid = created.sessionId;
    const A = await connect(created.token);
    const pw = 'abcd-1234';
    const g1 = (await A.ok('group:create', { group: { name: 'G1' } })).group;
    const g2 = (await A.ok('group:create', { group: { name: 'G2' } })).group;
    const prof = async (username, extra) => (await A.ok('profile:create', { username, password: pw, ...extra })).profile;
    const d1p = await prof('d1', { canEdit: true, groupIds: [g1.id] });
    const d2p = await prof('d2', { groupIds: [g2.id] });
    const d3p = await prof('d3', { groupIds: [g1.id, g2.id] });
    const obp = await prof('gozlem', { role: 'observer', groupIds: [g1.id] });
    const viewers = [];
    for (const p of [d1p, d2p, d3p, obp]) {
      const login = await post('/api/login', { code: created.code, username: p.username, password: pw });
      viewers.push({ p, c: await connect(login.token) });
    }
    const D1 = viewers[0].c;

    const vis = () => R.pick([{ mode: 'public' }, { mode: 'admin' }, { mode: 'inherit' },
      { mode: 'custom', allowedProfiles: [R.pick([d1p.id, d2p.id, d3p.id, obp.id])], allowedGroups: [] },
      { mode: 'custom', allowedProfiles: [], allowedGroups: [R.pick([g1.id, g2.id])] }]);
    const lvis = () => { const v = vis(); return v.mode === 'inherit' ? { mode: 'admin' } : v; };
    const layers = [];
    for (let i = 0; i < 5; i++) layers.push((await A.ok('layer:create', { layer: { name: `L${i}`, visibility: lvis() } })).layer.id);
    const pals = [];
    for (let i = 0; i < 4; i++) pals.push((await A.ok('palette:create', { entry: { name: `Etiket${i}`, public: i === 0 } })).entry.id);
    const fa = (await A.ok('faction:create', { faction: { name: 'Mavi' } })).faction;
    const fb = (await A.ok('faction:create', { faction: { name: 'Kizil' } })).faction;
    await A.ok('faction:update', { id: fa.id, patch: { parties: { profiles: [d1p.id], groups: [] } } });
    await A.ok('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
    const tank = (await A.ok('unitType:create', { unitType: { name: 'Tank', category: 'tank' } })).unitType;
    const items = [];
    const myItems = [];
    const countries = ['LB', 'SY', 'IL', 'JO', 'CY'];
    const p = () => pt(35 + R(), 33 + R());

    const adminOp = () => {
      const r = R();
      const it = items.length ? R.pick(items) : null;
      if (r < 0.22 || !it) {
        const item = R() < 0.6
          ? { type: 'marker', layerId: R.pick(layers), geometry: p(), title: `ikon${items.length}`, visibility: vis(), icon: { paletteId: R() < 0.4 ? R.pick(pals) : '' },
            factionId: R.pick([fa.id, fb.id]), forces: [{ typeId: tank.id, count: 1 + Math.floor(R() * 50) }], forcesHidden: R() < 0.5 }
          : { type: 'circle', layerId: R.pick(layers), geometry: p(), radiusKm: 5, title: `daire${items.length}`, visibility: vis(), style: { paletteId: R() < 0.4 ? R.pick(pals) : '' } };
        return A.op('item:create', { item }).then((a) => { if (a.ok) items.push(a.data.item.id); return a; });
      }
      if (r < 0.40) return A.op('item:update', { id: it, patch: R.pick([{ visibility: vis() }, { layerId: R.pick(layers) }, { title: `t${Math.floor(R() * 1e6)}` }, { geometry: p() }, { icon: { paletteId: R.pick(pals) } }, { forcesHidden: R() < 0.5 }]) });
      if (r < 0.48) return A.op('items:bulkUpdate', { ids: items.filter(() => R() < 0.3), patch: R.pick([{ visibility: vis() }, { layerId: R.pick(layers) }, { status: R.pick(['active', 'damaged']) }]) });
      if (r < 0.56) return A.op('layer:update', { id: R.pick(layers), patch: R.pick([{ visibility: lvis() }, { name: `L${Math.floor(R() * 99)}` }, { order: Math.floor(R() * 5) }]) });
      if (r < 0.60) return A.op('layer:applyVisibility', { id: R.pick(layers), visibility: lvis(), resetItems: R() < 0.5 });
      if (r < 0.66) return A.op('palette:update', { id: R.pick(pals), patch: R.pick([{ public: R() < 0.5 }, { name: `E${Math.floor(R() * 99)}` }]) });
      if (r < 0.74) return A.op('country:update', { code: R.pick(countries), patch: R.pick([{ visibility: vis() }, { name: `ulke${Math.floor(R() * 99)}` }, { layerId: R.pick(layers) }, { pending: { name: 'taslak' } }, { style: { paletteId: R.pick(pals) } }]) });
      if (r < 0.76) return A.op('profile:update', { id: R.pick([d1p.id, d2p.id, d3p.id, obp.id]), patch: { groupIds: [g1.id, g2.id].filter(() => R() < 0.5) } });
      // Grup yamasi yalniz uyelere gider; ulke sifirlama (silme yolu) gorenlerden kalkar
      if (r < 0.77) return A.op('group:update', { id: R.pick([g1.id, g2.id]), patch: { name: `grup${Math.floor(R() * 99)}` } });
      if (r < 0.78) return A.op('country:reset', { code: R.pick(countries) });
      if (r < 0.82) return A.op('intel:reveal', { itemId: it, factionId: R.pick([fa.id, fb.id]) });
      if (r < 0.86) return A.op('item:delete', { id: it }).then((a) => { if (a.ok) items.splice(items.indexOf(it), 1); return a; });
      if (r < 0.89) return A.op('layer:reorder', { ids: [...layers].sort(() => R() - 0.5) });
      if (r < 0.95) return A.op('publish:linked', { entityKind: 'item', id: it, visibility: vis() });
      return A.op('item:update', { id: it, patch: { editors: R() < 0.5 ? [d2p.id] : [] } });
    };
    const delegateOp = () => {
      const visible = D1.mirror.st.layers.map((l) => l.id);
      if ((R() < 0.4 || !myItems.length) && visible.length) {
        return D1.op('item:create', { item: { type: 'marker', layerId: R.pick(visible), geometry: p(), title: 'delege' } })
          .then((a) => { if (a.ok) { myItems.push(a.data.item.id); items.push(a.data.item.id); } return a; });
      }
      if (!myItems.length) return Promise.resolve({ ok: false });
      return D1.op('item:update', { id: R.pick(myItems), patch: { title: `d${Math.floor(R() * 1e5)}`, geometry: p() } });
    };

    // Her op'tan sonra her izleyicinin o an gormesi gereken kimlikler birikir: delegeye giden her kimlik bir an gorunur olmali
    const allowed = new Map(viewers.map((v) => [v.p.id, { items: new Set(), layers: new Set(), palette: new Set(), countries: new Set() }]));
    const expected = (pid) => {
      const s = srv.db.get(sid);
      const profile = s.profiles.find((x) => x.id === pid);
      return filterStateFor(buildFullState(s), profile);
    };
    const noteAllowed = () => {
      for (const v of viewers) {
        const st = expected(v.p.id);
        const a = allowed.get(v.p.id);
        for (const k of ['items', 'layers', 'palette']) for (const x of st[k]) a[k].add(x.id);
        for (const code of Object.keys(st.countries)) a.countries.add(code);
      }
    };
    noteAllowed();
    const checkpoint = async (step) => {
      for (const v of viewers) await bariyer(v.c);
      for (const v of viewers) {
        const want = comparable3(expected(v.p.id));
        const got = comparable3(v.c.mirror.st);
        for (const k of Object.keys(want)) assert.deepEqual(got[k], want[k], `tohum ${SEED} adim ${step}: ${v.p.username} aynasi ${k} tam durumdan farkli`);
      }
    };

    let ok = 0;
    // d1'in op'lari ve bariyerler op sikligi sinirinin (10 sn'de 50) altinda kalir: ~36 op + 4 bariyer
    for (let step = 1; step <= 240; step++) {
      const res = await adminOp();
      if (res.ok) ok++;
      if (R() < 0.15) {
        const d = await delegateOp();
        assert.ok(!/too fast/.test(d.errorEn || ''), 'delege op sikligi sinirina takilmamali');
      }
      noteAllowed();
      if (step % 60 === 0) await checkpoint(step);
    }
    assert.ok(ok > 160, `basarili admin op sayisi ${ok}`);

    // Delegeye giden her mesaj: gizli alan yok, Kriz Masasi verisi yok, gunluk ve cevrimici bos, hic gorunmemis kimlik yok
    for (const v of viewers) {
      let patches = 0;
      for (const m of v.c.msgs) {
        if (m.event !== 'state' && m.event !== 'patch') continue;
        if (m.event === 'patch') patches++;
        const where = secretPath(m.data);
        assert.equal(where, null, `${v.p.username} ${m.event} gizli alan tasiyor: ${where}`);
        for (const k of SECRET_TOP) assert.equal(m.data[k], undefined, `${v.p.username} ${m.event} ${k} tasiyor`);
        if (m.data.log) assert.deepEqual(m.data.log, [], `${v.p.username} ${m.event} gunluk tasiyor`);
        if (m.data.online) assert.deepEqual(m.data.online, [], `${v.p.username} ${m.event} cevrimici listesi tasiyor`);
      }
      assert.ok(patches > 5, `${v.p.username} yama yolu denenmeli (${patches} yama)`);
      const a = allowed.get(v.p.id);
      for (const k of ['items', 'layers', 'palette', 'countries']) {
        for (const id of v.c.mirror.sent[k]) assert.ok(a[k].has(id), `${v.p.username}: hic gorunur olmamis ${k} ${id} gitti`);
      }
    }
  } finally {
    for (const s of socks) s.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
