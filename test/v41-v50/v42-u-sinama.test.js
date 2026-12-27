// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v42 bolum 2, bagimsiz sinama: delegasyonun yanlis girise
// acilmamasi ve ayrilan giriste kapanmasi (iki masa, geri al, ileri al, gecmisin dosyadan donmesi), gizli devletin iliski satirindan sizmamasi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { scene } from '../yardimcilar/v41-ortak.js';
import { applyOp, makeProfile } from '../../server/ops.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { loadCountryNames, countryNameOf, COUNTRIES_GEOJSON } from '../../server/country-names.js';

loadCountryNames();
const OWNERS = ['TUR', 'SYR', 'GRC'];

// Iki masa (a, b) ayni komitede; her biri kendi geri al sirasiyla
function desks() {
  const c = scene();
  let history = createHistory();
  let now = 1e6;
  let n = 0;
  const run = (desk) => (kind, payload = {}) => {
    const tab = `sekme_${desk.repeat(6)}_000001`;
    const before = captureHistory(c.s, captureState(c.s));
    const res = applyOp(c.s, c.admin, { kind, ...payload }, kind.startsWith('history:') ? { history: history.forTab(c.s, c.admin, tab) } : {});
    history.record(c.s, { profile: c.admin, tab, op: { kind, ...payload }, res, before, now: (now += 5000) });
    return res;
  };
  const [a, b] = [run('a'), run('b')];
  const person = () => {
    const p = makeProfile({ username: `g${++n}`, displayName: `G${n}`, role: 'delegate', passHash: c.admin.passHash });
    c.s.profiles = [...c.s.profiles, p];
    return p.id;
  };
  const link = (act, id, how, ids) => act('faction:update', { id, patch: { links: { [how]: { profiles: ids } } } });
  const army = (name, ids = []) => {
    const id = a('faction:create', { faction: { name } }).data.faction.id;
    if (ids.length) link(a, id, 'add', ids);
    return id;
  };
  const move = (act, id, from, to) => { link(act, from, 'remove', [id]); link(act, to, 'add', [id]); };
  // sunucu kapanip acilir: gecmis dosyadan doner
  const restart = () => { const { text } = history.dump(c.s); history = createHistory({ load: () => JSON.parse(text) }); };
  return { restart, c, a, b, person, army, link, move, del: (o) => ((c.s.govs[o].delegation || {}).profiles || []).slice().sort() };
}
const skips = (r) => (r.data.history.skipped || []).map((x) => x.why);
const sorted = (...ids) => ids.sort();

test('oteki masa girisi tasidiktan ya da ekledikten sonra geri al ve ileri al: taraf bugunku girisleriyle doner', () => {
  const { c, a, b, person, army, link, move, del } = desks();
  const [x1, x2, y1, s1, x3] = [person(), person(), person(), person(), person()];
  const [X, Y, Z] = [army('X', [x1, x2]), army('Y', [y1]), army('Z', [s1])];
  a('gov:setup', { list: [{ id: 'SYR', party: Z }] });
  a('gov:setup', { list: [{ id: 'TUR', party: X }] });
  a('gov:player', { id: 'TUR', party: Y });
  move(b, x1, X, Z);
  link(b, X, 'add', [x3]);
  a('history:undo');
  assert.deepEqual(del('TUR'), sorted(x2, x3), 'gecen giris geri gelmez, yeni giris girer');
  assert.deepEqual(del('SYR'), sorted(s1, x1));
  a('history:redo');
  assert.deepEqual(del('TUR'), [y1]);
  a('history:undo');
  a('history:undo');
  assert.equal('TUR' in c.s.govs, false);
  move(b, x2, X, Z);
  a('history:redo');
  assert.deepEqual(del('TUR'), [x3], 'kurulumun ileri alinmasi');
});

test('tarafi geri almak arada eklenen girisi iceride birakmaz; oteki masanin sonraki secimi ezilmez', () => {
  const { a, b, person, army, link, del } = desks();
  const [x1, y1, z1, late] = [person(), person(), person(), person()];
  const [X, Y, Z] = [army('X', [x1]), army('Y', [y1]), army('Z', [z1])];
  a('gov:setup', { list: [{ id: 'TUR' }] });
  a('gov:player', { id: 'TUR', party: X });
  link(b, X, 'add', [late]);
  assert.deepEqual(del('TUR'), sorted(x1, late));
  a('history:undo');
  assert.deepEqual(del('TUR'), [], 'taraf artik oynamiyor: sonradan giren giris de gormez');
  a('gov:player', { id: 'TUR', party: Y });
  b('gov:player', { id: 'TUR', party: Z });
  assert.deepEqual(skips(a('history:undo')), ['changed']);
  assert.deepEqual(del('TUR'), [z1]);
});

test('girisi baglamayi geri almak, arada kurulan ulkeden de cikarir; elle kurulmus delegasyon aynen kalir', () => {
  const { a, b, person, army, link, del } = desks();
  const [x1, late, hand] = [person(), person(), person()];
  const [X, W] = [army('X', [x1]), army('W')];
  link(a, X, 'add', [late]);
  b('gov:setup', { list: [{ id: 'GRC', party: X }, { id: 'SYR' }] });
  a('history:undo');
  assert.deepEqual(del('GRC'), [x1]);
  a('history:redo');
  assert.deepEqual(del('GRC'), sorted(x1, late));
  // delegasyonu elle kurulmus giris bir tarafa baglanir, sonra baglanti geri alinir
  b('gov:update', { id: 'SYR', patch: { delegation: { profiles: [hand], groups: [] } } });
  link(b, W, 'add', [hand]);
  b('history:undo');
  assert.deepEqual(del('SYR'), [hand]);
});

test('elle bagli taraf: ayrilan giris ulkeden cikar; otekileri gormezken yeni giris tek basina girmez', () => {
  const { a, person, army, link, move, del } = desks();
  const [x1, x2, late, s1] = [person(), person(), person(), person()];
  const [X, Z] = [army('X', [x1, x2]), army('Z', [s1])];
  a('gov:setup', { list: [{ id: 'TUR' }, { id: 'SYR', party: Z }] });
  a('faction:update', { id: X, patch: { country: 'TUR' } });
  link(a, X, 'add', [late]);
  assert.deepEqual(del('TUR'), [], 'masa "Kimse" demis: ekran yalniz Kriz Masasi goruyor der');
  a('gov:update', { id: 'TUR', patch: { delegation: { profiles: [x1], groups: [] } } });
  move(a, x1, X, Z);
  assert.deepEqual(del('TUR'), [], 'x2 delegasyonda olmasa da ayrilan x1 cikar');
  assert.deepEqual(del('SYR'), sorted(s1, x1));
});

test('gecmis dosyadan donse de taraf bugunku girisleriyle doner; silinen giris delegasyona donmez', () => {
  const { restart, c, a, b, person, army, move, del } = desks();
  const [x1, x2, gone, s1] = [person(), person(), person(), person()];
  const [X, Z] = [army('X', [x1, x2, gone]), army('Z', [s1])];
  a('gov:setup', { list: [{ id: 'TUR', party: X }] });
  a('gov:player', { id: 'TUR', party: null });
  move(b, x1, X, Z);
  b('profile:delete', { id: gone });
  restart();
  a('history:undo');
  assert.deepEqual(del('TUR'), [x2]);
  assert.ok(c.s.profiles.every((p) => p.id !== gone));
});

test('gizli devlet: puani yeni karta yazilmaz, kurulmasi delegenin hicbir kartini degistirmez', () => {
  const { c, a, person, army } = desks();
  const p = person();
  const f = army('F', [p]);
  const layerId = a('layer:create', { layer: { name: 'H', visibility: { mode: 'public' } } }).data.layer.id;
  const state = (title, x) => a('item:create', { item: { type: 'polygon', kind: 'state', layerId, title, visibility: { mode: 'admin' },
    geometry: { type: 'Polygon', coordinates: [[[x, 10], [x + 2, 10], [x + 2, 12], [x, 10]]] } } }).data.item.id;
  const view = () => filterStateFor(buildFullState(c.s), c.s.profiles.find((x) => x.id === p)).govs;
  const one = state('Gizli Bir', 10);
  a('gov:setup', { list: [{ id: one }] });
  a('gov:update', { id: one, patch: { relations: [{ name: '', code: 'TUR', score: 1 }] } });
  a('gov:setup', { list: [{ id: 'TUR', party: f }, { id: 'SYR' }] });
  assert.equal(view().TUR.relations, undefined, 'gizli devletin puani yazilmaz; notr satir yok (SPEC-v46 O1)');
  const two = state('Gizli Iki', 20);
  c.s.govs = Object.fromEntries(Object.entries(c.s.govs).map(([id, g]) => [id, { ...g, updatedAt: 1000 }]));
  const before = JSON.stringify(view());
  a('gov:setup', { list: [{ id: two }] });
  assert.equal(c.s.govs.TUR.relations, undefined);
  assert.equal(JSON.stringify(view()), before, 'damga da oynamaz');
});

test('butun ulkeler kuruluyken tek ulkenin kurulumu da tek Ctrl+Z ile doner', () => {
  const { c, a } = desks();
  const codes = JSON.parse(fs.readFileSync(COUNTRIES_GEOJSON, 'utf8')).features.map((f) => f.id || f.properties.code).filter((x) => /^[A-Z]{3}$/.test(x) && countryNameOf(x));
  a('gov:setup', { list: codes.slice(1).map((id) => ({ id })) });
  const before = JSON.stringify(c.s.govs);
  a('gov:setup', { list: [{ id: codes[0] }] });
  a('history:undo');
  assert.equal(JSON.stringify(c.s.govs), before);
});

// Iki masa rastgele: kurar, oynayan tarafi degistirir, giris ekler, tasir, siler, geri ve ileri alir. Her adimda: bir tarafin (yalniz o
// tarafta olan) girisleri bir ulkeyi ya hep birlikte gorur ya hic. Genis kosu: TOHUM=400 ADIM=60
test('rastgele iki masa: taraf ulkeyi ya butun girisleriyle oynar ya hic', () => {
  for (let seed = 1; seed <= (Number(process.env.TOHUM) || 25); seed++) {
    let z = seed;
    const r = () => { z = (z + 0x6d2b79f5) >>> 0; let t = Math.imul(z ^ (z >>> 15), 1 | z); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const one = (l) => l[Math.floor(r() * l.length)];
    const { c: { s }, a, b, person, army, link } = desks();
    const F = [0, 1, 2, 3].map((i) => army(`F${i}`, [person(), person()]));
    const of = (f) => ((f.parties || {}).profiles || []).filter((id) => s.profiles.some((p) => p.id === id));
    for (let i = 0; i < (Number(process.env.ADIM) || 50); i++) {
      const act = one([a, b]);
      const x = r();
      try {
        if (x < 0.12) act('gov:setup', { list: OWNERS.filter((o) => !(s.govs || {})[o]).slice(0, 1 + Math.floor(r() * 3)).map((id) => ({ id, party: one(F) })) });
        else if (x < 0.27) act('gov:player', { id: one(OWNERS), party: one([...F, null]) });
        else if (x < 0.5) {
          const [from, to] = [one(s.factions), one(F)];
          const p = one(of(from));
          if (!p || from.id === to) continue;
          link(act, from.id, 'remove', [p]);
          if (r() < 0.8) link(act, to, 'add', [p]);
        } else if (x < 0.6) link(act, one(F), 'add', [person()]);
        else if (x < 0.64) act('profile:delete', { id: one(s.profiles.filter((p) => p.role !== 'admin')).id });
        else if (x < 0.7) act('gov:update', { id: one(OWNERS), patch: { baseIncome: Math.floor(r() * 1e9) } });
        else act(x < 0.9 ? 'history:undo' : 'history:redo');
      } catch (e) { if (!e.expose) throw e; }
      for (const o of OWNERS) {
        const ids = ((((s.govs || {})[o] || {}).delegation || {}).profiles) || [];
        assert.ok(ids.every((id) => s.profiles.some((p) => p.id === id)), `tohum ${seed}/${i} ${o}: silinmis giris`);
        for (const f of s.factions) {
          const only = of(f).filter((id) => s.factions.filter((y) => of(y).includes(id)).length === 1);
          const seen = only.filter((id) => ids.includes(id)).length;
          assert.ok(!seen || seen === only.length, `tohum ${seed}/${i} ${o} ${f.name}: ${seen}/${only.length}`);
        }
      }
    }
  }
});
