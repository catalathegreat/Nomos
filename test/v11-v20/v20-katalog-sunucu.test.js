// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; SPEC-v20 3: hazir katalogun sunucu tarafi.
// unitType'a istege bagli catalogId (a-z0-9-, en cok 80; yoksa alan yazilmaz), unitType:create'in tek istekte toplu
// bicimi (unitTypes dizisi, tek adim, tavan), sifirdan olusturmanin bugunku gibi calismasi ve gizlilik: catalogId
// delegeye gitmez, proje dosyasi ve ice aktarma alani korur, eski kayitlar degismeden acilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { applyOp, newSessionData, makeProfile, sanitizeContent } from '../../server/ops.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { filterStateFor, viewOfItem } from '../../shared/visibility.js';
import { normalizeUnitType, isCatalogId, LIMITS } from '../../shared/schema.js';
import { unitCategory, defaultScores } from '../../shared/units.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'sekmeAnahtari_0000001';
const ESKI_ALANLAR = ['id', 'name', 'category', 'scores', 'multiplier', 'rangeKm', 'targets', 'notes'];

function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Katalog', admin });
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(d);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, c = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, c);
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const hist = () => act('history:undo', {}, { history: history.forTab(s, admin, TAB) });
  return { s, admin, d, act, hist };
}

const katalogTuru = (id, ek = {}) => ({
  name: 'Katalog türü', category: 'tank', scores: { health: 70, damage: 71, armor: 72, speed: 60, accuracy: 65, defense: 62 },
  multiplier: 1.1, rangeKm: 4, notes: 'Kısa tanım.\nShort description.\nHazır katalog: 1985-günümüz, Rusya', catalogId: id, ...ek,
});

test('sema: catalogId gecerliyse yazilir, gecersizse ve yoksa alan hic yazilmaz; eski kayit degismeden acilir', () => {
  const eski = { id: 'u_eskitur12345', name: 'T-64', category: 'tank', scores: { health: 60 }, multiplier: 1, rangeKm: 3, targets: null, notes: '' };
  const a = normalizeUnitType(eski);
  assert.deepEqual(Object.keys(a), ESKI_ALANLAR);
  assert.equal(JSON.stringify(normalizeUnitType(a)), JSON.stringify(a), 'eski kayit bayt bayt ayni');
  assert.equal(normalizeUnitType({ ...eski, catalogId: 'tank-t-72b' }).catalogId, 'tank-t-72b');
  assert.equal(normalizeUnitType({ ...eski, catalogId: 'a'.repeat(80) }).catalogId, 'a'.repeat(80));
  for (const bad of ['', 'Tank-T72', 'tank_t72', 'tank t72', 'a'.repeat(81), 42, null, {}, ['x'], 'tank-ş']) {
    assert.equal('catalogId' in normalizeUnitType({ ...eski, catalogId: bad }), false, JSON.stringify(bad));
    assert.equal(isCatalogId(bad), false, JSON.stringify(bad));
  }
  // ice aktarma (proje dosyasi, sablon) alani korur; eski kayitta alan dogmaz
  const content = sanitizeContent({ unitTypes: [eski, { ...eski, id: 'u_katalogtur123', catalogId: 'tank-t-72b' }] }, { checkLayers: false });
  assert.equal('catalogId' in content.unitTypes[0], false);
  assert.equal(content.unitTypes[1].catalogId, 'tank-t-72b');
});

test('sifirdan olusturma bugunku gibi: catalogId yok, ayni alanlar, kategori varsayilanlari, bos ad kategori adi', () => {
  const { s, act } = scene();
  const u = act('unitType:create', { unitType: { name: 'T-64', category: 'tank', scores: defaultScores('tank'), multiplier: 1, rangeKm: 3, targets: null, notes: '' } }).data.unitType;
  assert.deepEqual(Object.keys(u), ESKI_ALANLAR);
  assert.equal(u.name, 'T-64');
  const bos = act('unitType:create', { unitType: { category: 'sam' } }).data.unitType;
  assert.equal(bos.name, unitCategory('sam').label);
  assert.equal(bos.rangeKm, unitCategory('sam').rangeKm);
  assert.equal('catalogId' in bos, false);
  // duzenleme akisi ayni: ad, puan, kategori
  const upd = act('unitType:update', { id: u.id, patch: { name: 'T-64BV', scores: { armor: 80 } } }).data.unitType;
  assert.equal(upd.name, 'T-64BV');
  assert.equal(upd.scores.armor, 80);
  assert.equal(s.unitTypes.length, 2);
  assert.throws(() => act('unitType:create', { unitType: { name: 'X', category: 'yok' } }), /Bilinmeyen birlik kategorisi/);
});

test('tek ekleme catalogId ile; gecersiz catalogId iki dilli reddedilir; duzenleme alani korur ve degistiremez', () => {
  const { s, act } = scene();
  const u = act('unitType:create', { unitType: katalogTuru('tank-t-90a') }).data.unitType;
  assert.equal(u.catalogId, 'tank-t-90a');
  assert.equal(u.multiplier, 1.1);
  assert.throws(() => act('unitType:create', { unitType: katalogTuru('Tank T90') }),
    (e) => e.message === 'Geçersiz katalog kimliği' && e.messageEn === 'Invalid catalog id');
  assert.equal(s.unitTypes.length, 1);
  const upd = act('unitType:update', { id: u.id, patch: { name: 'Benim T-90', multiplier: 2, catalogId: 'baska-kayit' } }).data.unitType;
  assert.equal(upd.catalogId, 'tank-t-90a', 'duzenleme katalog bagini korur, yamayla degismez');
  assert.equal(upd.name, 'Benim T-90');
  assert.equal(upd.multiplier, 2);
  // "yine de ekle": ayni catalogId ikinci kez eklenebilir (tekrar denetimi istemcide)
  const iki = act('unitType:create', { unitType: katalogTuru('tank-t-90a') }).data.unitType;
  assert.notEqual(iki.id, u.id);
  assert.equal(iki.catalogId, 'tank-t-90a');
});

test('toplu ekleme: tek istek, tek gunluk satiri, tek geri alma adimi; benzersiz kimlikler', () => {
  const { s, act, hist } = scene();
  act('unitType:create', { unitType: { name: 'Elle', category: 'infantry' } });
  const logBefore = s.log.length;
  const res = act('unitType:create', { unitTypes: [katalogTuru('tank-a'), katalogTuru('tank-b', { category: 'ifv', scores: {} }), katalogTuru('tank-c')] });
  assert.equal(res.data.unitTypes.length, 3);
  assert.deepEqual(res.data.unitTypes.map((u) => u.catalogId), ['tank-a', 'tank-b', 'tank-c']);
  assert.equal(new Set(s.unitTypes.map((u) => u.id)).size, 4);
  assert.equal(s.unitTypes.length, 4);
  assert.equal(s.log.length, logBefore + 1);
  assert.equal(s.log.at(-1).action, 'unitType:create');
  assert.match(s.log.at(-1).title, /3 birlik türü eklendi/);
  assert.match(s.log.at(-1).titleEn, /3 unit types added/);
  assert.equal(res.changed.unitTypes.size, 3);
  hist();
  assert.equal(s.unitTypes.length, 1, 'tek geri alma uc turu birden kaldirir');
  assert.equal(s.unitTypes[0].name, 'Elle');
});

test('toplu ekleme: tavan asilacaksa ve tek kayit gecersizse hicbir tur eklenmez; bos ve bicimsiz liste reddedilir', () => {
  const { s, act } = scene();
  s.unitTypes = Array.from({ length: LIMITS.unitTypes - 2 }, (_, i) => normalizeUnitType({ id: `u_dolu${String(i).padStart(6, '0')}`, name: `T${i}`, category: 'tank' }));
  assert.throws(() => act('unitType:create', { unitTypes: [katalogTuru('a'), katalogTuru('b'), katalogTuru('c')] }),
    (e) => /500/.test(e.message) && /2/.test(e.message) && /500/.test(e.messageEn));
  assert.equal(s.unitTypes.length, LIMITS.unitTypes - 2);
  act('unitType:create', { unitTypes: [katalogTuru('a'), katalogTuru('b')] });
  assert.equal(s.unitTypes.length, LIMITS.unitTypes);
  assert.throws(() => act('unitType:create', { unitType: katalogTuru('d') }), /En fazla 500/);

  const t = scene();
  assert.throws(() => t.act('unitType:create', { unitTypes: [katalogTuru('a'), { category: 'yok' }] }), /Bilinmeyen birlik kategorisi/);
  assert.throws(() => t.act('unitType:create', { unitTypes: [katalogTuru('a'), katalogTuru('B C')] }), /Geçersiz katalog kimliği/);
  assert.throws(() => t.act('unitType:create', { unitTypes: [katalogTuru('a'), 'x'] }), /Birlik türü bilgisi/);
  assert.throws(() => t.act('unitType:create', { unitTypes: [katalogTuru('a', { name: 'x'.repeat(200) })] }), /Ad/);
  assert.throws(() => t.act('unitType:create', { unitTypes: [] }), (e) => /Eklenecek birlik türü yok/.test(e.message) && /No unit types to add/.test(e.messageEn));
  assert.throws(() => t.act('unitType:create', { unitTypes: 'x' }), /Birlik türü bilgisi/);
  assert.equal(t.s.unitTypes.length, 0);
});

test('gizlilik: catalogId delegeye gitmez (durum, ikon birlik ozeti); proje dosyasi alani korur', () => {
  const { s, admin, d, act } = scene();
  const layer = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const [u] = act('unitType:create', { unitTypes: [katalogTuru('tank-gizli-kimlik')] }).data.unitTypes;
  const it = act('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Tugay', forces: [{ typeId: u.id, count: 40 }], geometry: { type: 'Point', coordinates: [35, 33] } } }).data.item;
  const full = buildFullState(s, []);
  const forD = filterStateFor(structuredClone(full), d);
  assert.ok(!JSON.stringify(forD).includes('tank-gizli-kimlik'));
  assert.equal(forD.unitTypes, undefined);
  const view = viewOfItem(d, s.items.find((x) => x.id === it.id), layer, s.unitTypes, '');
  assert.deepEqual(view.forcesView, [{ name: u.name, category: 'tank', count: 40 }]);
  const forA = filterStateFor(structuredClone(full), admin);
  assert.equal(forA.unitTypes[0].catalogId, 'tank-gizli-kimlik');
  const { tokens, ...rest } = s;
  void tokens;
  const back = sessionFromProject({ format: PROJECT_FORMAT, version: PROJECT_VERSION, ...JSON.parse(JSON.stringify(rest)) });
  assert.equal(back.unitTypes[0].catalogId, 'tank-gizli-kimlik');
});
