// SPEC-v8 2. asama arayuz (docs/SPEC-v8.md 7): catisma penceresinde ihtiyat kutusu ve tur secimi, rapor tablosunda kayip turleri
// satiri ve ihtiyat etiketi, esirleri alan faction cipi, "Yeniden simule et" ihtiyat secimini korur, Savas sekmesinde esir defteri
// ve karargah karti. Kurgusal Model BM kriz oyunu; savas mekanigi oyun dengesidir. Istemci modulleri test/v8-arayuz-savas.test.js
// gibi Node'da yuklenir; DOM gerektiren cizim yerine saf yardimcilar ve kaynak sinanir, cizim tarayicida denendi
// (docs/build/gece-savas.md).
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
const { store } = await import('../../public/js/store.js');
const battle = await import('../../public/js/battle.js');
const war = await import('../../public/js/panels/war.js');
const src = (rel) => readFileSync(new URL(rel, ROOT), 'utf8');

function inLang(lang, fn) {
  const prev = i18n.getLang();
  i18n.setLang(lang, { reload: false });
  try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
}

test('rapor: kayip turleri satiri iki dilli; arac satirinda ele gecen; eski satir bos', () => {
  const inf = { category: 'infantry', lost: 120, killed: 36, wounded: 54, captured: 30 };
  assert.equal(inLang('tr', () => battle.casualtyText(inf)), '36 ölü · 54 yaralı · 30 esir');
  assert.equal(inLang('en', () => battle.casualtyText(inf)), '36 killed · 54 wounded · 30 captured');
  assert.equal(inLang('tr', () => battle.casualtyText({ category: 'infantry', lost: 5, wounded: 3, killed: 2 })), '2 ölü · 3 yaralı');
  assert.equal(inLang('tr', () => battle.casualtyText({ category: 'tank', lost: 10, damaged: 4, captured: 3 })), '3 ele geçirildi');
  assert.equal(inLang('en', () => battle.casualtyText({ category: 'tank', lost: 10, damaged: 4, captured: 3 })), '3 captured');
  assert.equal(battle.casualtyText({ category: 'infantry', lost: 7 }), '', 'eski rapor satiri');
  assert.equal(battle.casualtyText({ category: 'tank', lost: 7, killed: 7 }), '', 'aracta olu yazilmaz');
  const body = src('public/js/battle.js');
  assert.match(body, /kinds \? el\('span\.rep-repairable\.rep-kinds', \{\}, kinds\) : null/);
});

test('rapor: ihtiyat etiketi ve esirleri alan faction cipi iki dilli', () => {
  assert.equal(inLang('tr', () => battle.reserveText({ joinedRound: 3 })), 'İhtiyat: 3. adımda girdi');
  assert.equal(inLang('en', () => battle.reserveText({ joinedRound: 3 })), 'Reserve: joined at step 3');
  assert.equal(inLang('tr', () => battle.reserveText({ joinedRound: 0 })), 'İhtiyat: girmedi');
  assert.equal(inLang('en', () => battle.reserveText({ joinedRound: 0 })), 'Reserve: not committed');
  assert.equal(battle.reserveText({ itemId: 'x' }), '');
  store.raw.factions = [{ id: 'f_aaaaaaaa', name: 'Mavi Ordu', color: '#123456' }];
  assert.equal(inLang('tr', () => battle.captorText({ captor: 'f_aaaaaaaa' })), 'Esirleri alan: Mavi Ordu');
  assert.equal(inLang('en', () => battle.captorText({ captor: 'f_aaaaaaaa' })), 'Prisoners taken by: Mavi Ordu');
  assert.equal(battle.captorText({ captor: 'f_silinmis' }), '', 'silinmis faction icin cip yok');
  assert.equal(battle.captorText({}), '');
  store.raw.factions = [];
});

test('catisma penceresi: ihtiyat parametreleri yalniz secili ikonlardan; her kuvvette baslangicta bir ikon kalmali', () => {
  const st = { a: new Set(['a1', 'a2']), b: new Set(['b1']), reserve: { a: new Set(['a2', 'gone']), b: new Set() } };
  assert.deepEqual(battle.reserveParams(st, 4), { reserveA: ['a2'], reserveRound: 4 });
  assert.equal(battle.reserveIssue(st), '');
  st.reserve.b.add('b1');
  assert.equal(inLang('tr', () => battle.reserveIssue(st)), 'Her kuvvette en az bir ikon çatışmaya baştan girmeli.');
  assert.equal(inLang('en', () => battle.reserveIssue(st)), 'Each force needs at least one icon in the battle from the start.');
  const none = { a: new Set(['a1']), b: new Set(['b1']), reserve: { a: new Set(), b: new Set() } };
  assert.deepEqual(battle.reserveParams(none, 3), {}, 'ihtiyatsiz istek bugunkuyle ayni');
  const body = src('public/js/battle.js');
  assert.match(body, /t\('İhtiyat', 'Reserve'\)/);
  assert.match(body, /t\('İhtiyatın gireceği adım:', 'Reserves join at step:'\)/);
  assert.match(body, /\.\.\.reserveParams\(st, rr\),/);
  // Ikon kuvvetten cikarilinca ihtiyat secimi de duser
  assert.match(body, /mine\.delete\(item\.id\); st\.reserve\[side\]\.delete\(item\.id\);/);
});

test('yeniden simule et: ihtiyat secimi ve turu rapordan korunur; ihtiyatsiz raporda alan yok', () => {
  const report = {
    rounds: 6, reserveRound: 4,
    sides: [
      { key: 'A', posture: 'attack', units: [{ itemId: 'a1' }, { itemId: 'a2', joinedRound: 0 }] },
      { key: 'B', posture: 'defend', units: [{ itemId: 'b1' }, { itemId: 'b2', joinedRound: 4 }] },
    ],
  };
  const p = battle.paramsOf(report);
  assert.deepEqual(p.reserveA, ['a2']);
  assert.deepEqual(p.reserveB, ['b2']);
  assert.equal(p.reserveRound, 4);
  const plain = battle.paramsOf({ rounds: 6, sides: [{ key: 'A', units: [{ itemId: 'a1' }] }, { key: 'B', units: [{ itemId: 'b1' }] }] });
  assert.equal('reserveA' in plain || 'reserveB' in plain || 'reserveRound' in plain, false);
});

test('karargah: menzili komuta alanidir; ates menziline ve menzilli destek cipine girmez', () => {
  store.raw.unitTypes = [
    { id: 'u_hqhqhqhq', name: 'Karargah', category: 'hq', scores: {}, multiplier: 1, rangeKm: 50 },
    { id: 'u_infinfin', name: 'Piyade', category: 'infantry', scores: {}, multiplier: 1, rangeKm: 1 },
  ];
  const stats = battle.forceStats({ forces: [{ typeId: 'u_hqhqhqhq', count: 1 }, { typeId: 'u_infinfin', count: 100 }] });
  assert.equal(stats.commandKm, 50);
  assert.equal(stats.maxKm, 1);
  assert.equal(stats.supportKm, 0);
  store.raw.unitTypes = [];
  const panel = src('public/js/panels/war.js');
  assert.match(panel, /t\('Komuta alanı \(km\)', 'Command area \(km\)'\)/);
  assert.match(panel, /cat\.fire === 'command'/);
  assert.match(src('public/js/panels/forces.js'), /h\.readRow\(t\('Komuta alanı', 'Command area'\), fmtKm\(stats\.commandKm\)\)/);
});

test('Savas sekmesi: esir defteri listesi, sayi kutusu, onayli serbest birakma; oranlarin oyun dengesi oldugu cumlesi', () => {
  const f = { id: 'f_aaaaaaaa', held: [{ factionId: 'f_bbbbbbbb', count: 40 }, { factionId: 'f_cccccccc', count: 0 }, null, { count: 3 }] };
  assert.deepEqual(war.heldOf(f), [{ factionId: 'f_bbbbbbbb', count: 40 }]);
  assert.equal(war.heldTotal(f), 40);
  assert.equal(war.heldTotal({ id: 'x' }), 0);
  const panel = src('public/js/panels/war.js');
  assert.match(panel, /t\('Elindeki esirler: \{n\}', 'Prisoners held: \{n\}'/);
  assert.match(panel, /t\('Elindeki esirler: yok', 'Prisoners held: none'\)/);
  assert.match(panel, /t\('Serbest bırak', 'Release'\)/);
  assert.ok(panel.includes('freeDialog(f, owner, count)'), 'SPEC-v46 O11: serbest birakma penceresi sayiyi ve birligi sorar (public/js/prisoners-ui.js)');
  assert.match(panel, /op\('faction:prisoners', \{ id: holder\.id, factionId: owner\.id, count \}\)/);
  assert.ok(panel.includes('oyun dengesidir, gerçek istatistik değildir') && panel.includes('game balance, not real statistics'));
  // kullanici metinleri iki dilli: t('...') tek argumanli cagri yok
  for (const [name, text] of [['war.js', panel], ['battle.js', src('public/js/battle.js')]]) {
    assert.equal(/\bt\('[^']*'\)/.test(text), false, `${name}: tek dilli t()`);
  }
});
