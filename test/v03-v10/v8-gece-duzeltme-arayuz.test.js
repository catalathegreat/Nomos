// Gece dogrulamasi (docs/denetim/gece-2026-11-09/dogrulama-savas.md) arayuz duzeltmeleri: D-5 catisma penceresinde varsayilan
// ihtiyat turu, D-7 EN tekil/cogul, karargah terimi "Komuta alanı / Command area", O-1 sarsilma ipucu, S-3 esir defteri metni.
// Kurgusal Model BM kriz oyunu; savas mekanigi oyun dengesidir. Istemci modulleri test/v8-asama2-arayuz.test.js gibi Node'da
// yuklenir; saf yardimcilar ve kaynak sinanir.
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
const { releaseText } = await import('../../public/js/prisoners-ui.js');
const forces = await import('../../public/js/panels/forces.js');
const src = (rel) => readFileSync(new URL(rel, ROOT), 'utf8');

function inLang(lang, fn) {
  const prev = i18n.getLang();
  i18n.setLang(lang, { reload: false });
  try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
}

test('D-5: ihtiyat turu kutuya dokunulmadikca min(3, tur sayisi); 2 turluk catismada 2 gider, reddedilmez', () => {
  assert.equal(battle.reserveRoundValue(2, '3', false), 2);
  assert.equal(battle.reserveRoundValue(6, '3', false), 3);
  assert.equal(battle.reserveRoundValue(20, '3', false), 3);
  assert.equal(battle.reserveRoundValue('2', '', false), 2);
  assert.equal(battle.reserveRoundValue(6, '5', true), 5, 'elle girilen deger korunur');
  assert.equal(battle.reserveRoundValue(2, '3', true), 3, 'elle girilen gecersiz deger yine hata verir (sunucu kurali)');
  const body = src('public/js/battle.js');
  assert.match(body, /const rr = reserveRoundValue\(n, reserveRound\.value, reserveTouched\);/);
  assert.match(body, /rounds\.addEventListener\('input', \(\) => \{\s*if \(!reserveTouched\) reserveRound\.value = /);
  assert.match(body, /reserveRound\.addEventListener\('input', \(\) => \{ reserveTouched = true; \}\);/);
});

test('D-7: esir serbest birakma cumlesi EN tekil/cogul (v47 r2: soru degil, defterdeki sayi)', () => {
  store.raw.factions = [{ id: 'f_aaaaaaaa', name: 'Mavi', color: '#123456' }, { id: 'f_bbbbbbbb', name: 'Kızıl', color: '#654321' }];
  const [holder, owner] = store.raw.factions;
  const one = inLang('en', () => releaseText(holder, owner, 1));
  assert.equal(one, 'Mavi holds 1 prisoner from Kızıl.');
  assert.equal(inLang('en', () => releaseText(holder, owner, 2)), 'Mavi holds 2 prisoners from Kızıl.');
  assert.equal(inLang('tr', () => releaseText(holder, owner, 1)), 'Mavi elinde 1 Kızıl esiri var.');
  store.raw.factions = [];
  assert.equal(/releases \{n\} prisoners/.test(src('public/js/prisoners-ui.js')), false);
});

test('karargah terimi: savas panellerinde ve notlarda "Komuta alanı / Command area"; "Command reach" kalmadi', () => {
  // v19: motor dort dosyaya bolundu (shared/combat.js, combat-tables.js, combat-factors.js, combat-report.js); hepsi taranir
  for (const rel of ['public/js/panels/war.js', 'public/js/panels/forces.js', 'public/js/battle.js', 'shared/combat.js',
    'shared/combat-tables.js', 'shared/combat-factors.js', 'shared/combat-report.js']) {
    const body = src(rel);
    assert.equal(/command reach|'s reach/i.test(body), false, rel);
  }
  assert.match(src('public/js/panels/war.js'), /t\('Komuta alanı \(km\)', 'Command area \(km\)'\)/);
  assert.match(src('public/js/panels/forces.js'), /t\('Komuta alanı', 'Command area'\)/);
});

test('O-1: sarsilma ipucu uzaktan vurusun saymadigini iki dilde soyler', () => {
  assert.match(inLang('tr', () => forces.shakenHint()), /uzaktan vuruş saymaz/);
  assert.match(inLang('en', () => forces.shakenHint()), /strikes do not count/);
});

test('S-3: bos esir defteri metni faction\'siz ikonun esirinin bultende sayilip deftere yazilmadigini soyler', () => {
  assert.match(inLang('tr', () => war.prisonersEmptyText()), /tarafı seçilmemiş ikonların esirleri haber bülteninde sayılır ama deftere yazılmaz/);
  assert.match(inLang('en', () => war.prisonersEmptyText()), /icons without a party are counted in the news bulletin but not listed/);
});
