// SPEC-v8 arayuz (docs/SPEC-v8.md 4): rapor penceresinin sonuc kategorisi ve kirilma esigi cipleri, catisma penceresinin sabit
// faction sirasi (istemci denetimi D4), denge ayarlarinin yeni satirlari, inspector'daki sarsilma kutusu. Kurgusal Model BM kriz
// oyunu; savas mekanigi oyun dengesidir. Istemci modulleri test/v6-arayuz-duzeltme.test.js'teki gibi Node'da yuklenir; DOM
// gerektiren cizim yerine saf yardimcilar ve kaynak sinanir, cizim tarayicida denendi (docs/build/gece-savas.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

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
const forces = await import('../../public/js/panels/forces.js');
const { simulateBattle, OUTCOME_LABELS } = await import('../../shared/combat.js');
const { BALANCE_LIMITS } = await import('../../shared/strike.js');
const src = (rel) => readFileSync(new URL(rel, ROOT), 'utf8');

function inLang(lang, fn) {
  const prev = i18n.getLang();
  i18n.setLang(lang, { reload: false });
  try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
}

const side = (key, lossPct, extra = {}) => ({ key, lossPct, broken: false, wiped: false, units: [{ itemId: key, lines: [{ before: 10, after: 9, lost: 1 }] }], ...extra });

test('rapor: sonuc kategorisi cipi iki dilli; eski rapor (outcome yok) turetilir; vurusta cip yok', () => {
  const fresh = { sides: [side('A', 10), side('B', 70, { broken: true })], summary: { winner: 'A', outcome: 'decisive' } };
  assert.equal(inLang('tr', () => battle.outcomeText(fresh)), 'Kesin zafer');
  assert.equal(inLang('en', () => battle.outcomeText(fresh)), 'Decisive victory');
  const old = { sides: [side('A', 30), side('B', 70, { broken: true })], summary: { winner: 'A' } };
  assert.equal(battle.reportOutcome(old), 'costly');
  assert.equal(inLang('tr', () => battle.outcomeText(old)), OUTCOME_LABELS.costly.tr);
  assert.equal(inLang('en', () => battle.outcomeText(old)), OUTCOME_LABELS.costly.en);
  // Bozuk kayitli kategori yok sayilir, rapordan turetilir
  assert.equal(battle.reportOutcome({ ...old, summary: { winner: 'A', outcome: 'zafer!' } }), 'costly');
  assert.equal(battle.outcomeText({ mode: 'strike', sides: [side('A', 0), side('B', 40)], summary: { outcome: 'strike' } }), '');
  assert.equal(battle.outcomeText({}), '');
});

test('rapor: kirilma esigi cipi yalniz breakPct varken; iki dilli', () => {
  assert.equal(inLang('tr', () => battle.breakText({ breakPct: 68 })), 'Kırılma eşiği %68');
  assert.equal(inLang('en', () => battle.breakText({ breakPct: 68 })), 'Break point 68%');
  assert.equal(battle.breakText({ lossPct: 40 }), '');
  assert.equal(battle.breakText(null), '');
  // Gercek motor: cohesion acikken rapor breakPct tasir, cip metni ondan
  const card = (id, category) => ({ id, name: id, category, scores: {}, multiplier: 1, rangeKm: null, targets: null });
  const r = simulateBattle({
    sides: [{ key: 'A', posture: 'attack', units: [{ itemId: 'a', title: 'a', lat: 0, lng: 0, lines: [{ typeId: 't', count: 50 }] }] },
      { key: 'B', posture: 'dug_in', units: [{ itemId: 'b', title: 'b', lat: 0, lng: 0.02, lines: [{ typeId: 'i', count: 300 }] }] }],
    unitTypes: [card('t', 'tank'), card('i', 'infantry')], rounds: 6, seed: 4, balance: { cohesion: 1 }, conditions: {},
  });
  assert.equal(inLang('tr', () => battle.breakText(r.sides[1])), `Kırılma eşiği %${r.sides[1].breakPct}`);
});

test('catisma penceresi: faction sirasi acilista bir kez kurulur, oteki yanda secim yapinca degismez (istemci D4)', () => {
  const f = (id) => ({ id });
  const list = [f('x'), f('y'), f('z')];
  // Acilis: karsi yanda secim yok, rank hep 0: faction listesi sirasi
  const first = battle.stableOrder(null, list, () => 0);
  assert.deepEqual(first, ['x', 'y', 'z']);
  // Sonra karsi yanda z ile dusman olan bir ikon secildi: sira korunur
  assert.deepEqual(battle.stableOrder(first, list, (x) => (x.id === 'z' ? 3 : 0)), ['x', 'y', 'z']);
  // Ikondan acilan pencere: acilista dusman basta
  assert.deepEqual(battle.stableOrder(null, list, (x) => (x.id === 'z' ? 3 : 0)), ['z', 'x', 'y']);
  // Yeni faction sona eklenir, kaybolan cikar
  assert.deepEqual(battle.stableOrder(['x', 'y', 'z'], [f('y'), f('z'), f('w')], () => 0), ['y', 'z', 'w']);
  const body = src('public/js/battle.js');
  assert.match(body, /st\.order\[side\] = stableOrder\(st\.order\[side\], present, rank\)/);
  assert.match(body, /order: \{ a: null, b: null \}/);
});

test('denge ayarlari: dayaniklilik ve deneyim kurali satirlari iki dilli, sinirlar motorun tablosundan; aciklama notu', () => {
  const panel = src('public/js/panels/war.js');
  assert.match(panel, /\{ key: 'cohesion', tr: 'Moral ve dayanıklılık etkisi', en: 'Morale and cohesion effect', step: 0\.05 \}/);
  assert.match(panel, /\{ key: 'veteranRule', tr: 'Deneyim kuralı \(0 ya da 1\)', en: 'Experience rule \(0 or 1\)', step: 1 \}/);
  assert.ok(panel.includes('her yan %60 kayıpta kırılır') && panel.includes('every side breaks at 60% losses'));
  assert.ok(panel.includes('ateş almadan deneyim kazanılmaz') && panel.includes('no experience is gained without taking fire'));
  assert.deepEqual(BALANCE_LIMITS.cohesion, [0, 2]);
  assert.deepEqual(BALANCE_LIMITS.veteranRule, [0, 1]);
});

test('inspector: sarsilma kutusu yalniz Kriz Masasi govdesinde, aciklamasi iki dilli', () => {
  const body = src('public/js/panels/forces.js');
  assert.match(body, /h\.checkControl\('shaken', item\.shaken, t\('Sarsılmış \(son çatışmada çekildi\)', 'Shaken \(withdrew in the last battle\)'\)/);
  assert.match(body, /h\.sendItem\(item\.id, \{ shaken: val \}\)/);
  // Salt okunur liste (delege) sarsilmayi hic okumaz
  const ro = body.slice(body.indexOf('function readOnlyList'), body.indexOf('function applyFaction'));
  assert.ok(!ro.includes('shaken'));
  assert.match(inLang('tr', () => forces.shakenHint()), /%10/);
  assert.match(inLang('en', () => forces.shakenHint()), /10%/);
});
