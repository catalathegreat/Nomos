// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v47 C2: birlik kartinda her puanin altindaki cumle motorun
// hesabindan uretilir. Cumledeki sayi ayni motorla yeniden hesaplanir; elle yazilmis puan ya da yuzde kalmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({ resolve: (s, c, next) => (s.startsWith('/shared/') ? next(new URL(`.${s}`, ROOT).href, c) : next(s, c)) });
globalThis.localStorage = { getItem: () => 'tr', setItem() {}, removeItem() {} };
globalThis.window = globalThis;
const i18n = await import('../../shared/i18n.js');
const { scoreHint } = await import('../../public/js/panels/score-hints.js');
const { UNIT_CATEGORIES } = await import('../../shared/units.js');
const { NEW_SESSION_BALANCE, BALANCE_DEFAULTS } = await import('../../shared/schema.js');
const { armorFactor, buildLine } = await import('../../shared/combat-factors.js');
const { realArmorFactor, netChance } = await import('../../shared/combat-real.js');

const both = (fn) => ['tr', 'en'].map((lang) => { i18n.setLang(lang, { reload: false }); return fn(); });
const pct = (v) => Math.round(v * 100);

test('C2: her kategorinin her puaninda iki dilde tek cumle var; yer tutucu, uzun cizgi, ikinci cumle yok', () => {
  for (const balance of [NEW_SESSION_BALANCE, BALANCE_DEFAULTS]) {
    for (const c of UNIT_CATEGORIES) {
      for (const attr of c.attrs) {
        for (const text of both(() => scoreHint({ category: c.key }, attr, balance))) {
          assert.ok(text.length > 40, `${c.key}.${attr}`);
          assert.doesNotMatch(text, /[{}—–]|NaN|undefined|Infinity/, `${c.key}.${attr}: ${text}`);
          assert.equal((text.match(/[.!?](?=\s|$)/g) || []).length, 1, `tek cumle: ${text}`);
        }
      }
    }
  }
  assert.equal(scoreHint({ category: 'tank' }, 'jamming', {}), '', 'kartin tasimadigi puan');
  assert.equal(scoreHint({ category: 'yok' }, 'armor', {}), '');
});

test('C2: sayilar motorun sonucu: zirh, karistirma, can; denge degisince cumle de degisir', () => {
  i18n.setLang('tr', { reload: false });
  const armor = (b) => scoreHint({ category: 'tank' }, 'armor', b);
  const cuts = (f) => [50, 80, 100].map((a) => pct(1 - f(85, a)));
  const [a, b, c] = cuts(realArmorFactor);
  assert.ok(armor(NEW_SESSION_BALANCE).includes(`50 puan %${a}, 80 puan %${b}, 100 puan %${c} keser`), armor(NEW_SESSION_BALANCE));
  const [x, y, z] = cuts(armorFactor);
  assert.match(armor(NEW_SESSION_BALANCE), /açık arazide tüfek/, 'gercekci savasta sehirde piyade zirha isler');
  assert.doesNotMatch(armor(BALANCE_DEFAULTS), /açık arazide/);
  assert.ok(armor(BALANCE_DEFAULTS).includes(`50 puan %${x}, 80 puan %${y}, 100 puan %${z} keser`));
  assert.notEqual(armor(BALANCE_DEFAULTS), armor(NEW_SESSION_BALANCE));
  const jam = scoreHint({ category: 'ew' }, 'jamming', NEW_SESSION_BALANCE);
  for (const j of [50, 80, 100]) assert.ok(jam.includes(`${j} puanda %${pct(netChance(50, { detection: 50, jam: j }, true))}`), jam);
  const hp = (v) => buildLine({ typeId: 't', count: 1 }, {}, {}, new Map([['t', { id: 't', category: 'infantry', scores: { health: v } }]])).hp;
  assert.ok(scoreHint({ category: 'infantry' }, 'health', {}).includes(`${(hp(100) / hp(50)).toFixed(1).replace('.', ',')} katı`));
});

test('C2: metinde elle yazilmis sayi yok; aciklama tembel iner ve "?" dugmesinin yerini alir', () => {
  const src = readFileSync(new URL('public/js/panels/score-hints.js', ROOT), 'utf8');
  const texts = [...src.matchAll(/\bt\('((?:[^'\\\n]|\\.)*)',\s*'((?:[^'\\\n]|\\.)*)'/g)].flatMap((m) => [m[1], m[2]]);
  assert.ok(texts.length > 50);
  for (const x of texts) assert.doesNotMatch(x, /\d/, x);
  const war = readFileSync(new URL('public/js/panels/war.js', ROOT), 'utf8');
  assert.match(war, /import\('\.\/score-hints\.js'\)/);
  assert.doesNotMatch(war, /from '\.\/score-hints\.js'|`score:/);
});
