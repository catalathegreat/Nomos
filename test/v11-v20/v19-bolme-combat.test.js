// Nomos: kurgusal Model BM kriz haritasi. v19 (22 Kasim): shared/combat.js bolmesinin kalici bekcisi.
// Zararsiz egitim yazilimi. Yeniden disa aktarim kopya degil ayni nesne ve disa aktarim sayisi; yeni modullerde baglam
// notu; moduller arasi dongu yok; tarayicida yuklenebilirlik (yalniz goreli, shared/ icinde kalan belirtecler); paket
// listesi; satir sonlari LF. Bayt bayt tasima denetimi bir kerelik betiktir: docs/denetim/v19-2026-11-22/bolme-betikleri/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as combat from '../../shared/combat.js';
import * as tables from '../../shared/combat-tables.js';
import * as factors from '../../shared/combat-factors.js';
import * as report from '../../shared/combat-report.js';
import * as strike from '../../shared/strike.js';
import * as units from '../../shared/units.js';
import { paketDosyalari } from '../../tools/uretim/paketle.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const NEW = ['shared/combat-tables.js', 'shared/combat-factors.js', 'shared/combat-report.js'];
const ALL = ['shared/combat.js', ...NEW];

test('combat bolmesi: combat.js disa aktarimlari ayni sayida ve kopya degil ayni nesne', () => {
  // Bolmeden once 122 ad. Motora yeni disa aktarim eklenirse bu sayi bilerek guncellenir; tasimada bir yeniden disa
  // aktarimin dusmesini burasi yakalar. SPEC-v21: +3 (KAMIKAZE_INTERCEPT, KAMIKAZE_JAM_LOSS, KAMIKAZE_JAM_ACC), +2 (CARRIER_WING,
  // CARRIER_CIWS_KM), v21 duzeltme +3 (KAMIKAZE_SHARED_FIRE, CARRIER_FLAK, CARRIER_SENSOR_KM)
  assert.equal(Object.keys(combat).length, 130);
  const src = read('shared/combat.js');
  const own = new Set([...src.matchAll(/^export (?:async )?(?:function\*?|const|let|class) ([\w$]+)/gm)].map((m) => m[1]));
  assert.deepEqual([...own], ['simulateBattle'], 'combat.js kendisi yalniz simulateBattle\'i bildirir');
  const legacy = ['DEFAULT_BALANCE', 'BALANCE_LIMITS', 'normalizeBalance', 'haversineKm', 'MIN_ROUNDS', 'MAX_ROUNDS', 'DEFAULT_ROUNDS'];
  for (const n of legacy) {
    const from = Object.hasOwn(strike, n) ? strike : units;
    assert.equal(combat[n], from[n], `${n} strike/units nesnesi`);
  }
  for (const n of Object.keys(combat).filter((x) => !own.has(x) && !legacy.includes(x))) {
    const from = [tables, factors, report].filter((m) => Object.hasOwn(m, n));
    assert.equal(from.length, 1, `${n} tek bir yeni modulden gelir`);
    assert.equal(combat[n], from[0][n], `${n} ayni nesne`);
  }
  // Disaridan kullanilan adlar (public/js/battle.js, server/chronicle.js, shared/intel.js, shared/civil.js) yerinde
  for (const n of ['outcomeOf', 'OUTCOMES', 'OUTCOME_LABELS', 'RESERVE_ROUND_MIN', 'RESERVE_TRIGGER', 'defaultReserveRound',
    'detectionChance', 'conditionEffects', 'jammedDetection', 'ammoFactor', 'STEALTH_SAFE_GAP', 'MAX_SENSOR_DETECTION',
    'CONTACT_KM', 'VISUAL_STEALTH', 'REPLAY_FULL_VALUE', 'SEA_BLOCK_KM']) {
    assert.notEqual(combat[n], undefined, `combat.js ${n} disa aktarir`);
  }
  // Bolmede disa aktarilmaya baslanan ic adlar combat.js'ten disari sizmaz
  for (const n of ['clamp', 'pct', 'createRng', 'buildSide', 'pairView', 'replayRound', 'fxOf', 'SENSOR_MIN_COUNT', 'PROFILES']) {
    assert.equal(Object.hasOwn(combat, n), false, `${n} combat.js'ten disa aktarilmaz`);
  }
});

test('combat bolmesi: yeni modullerin ilk satiri baglam notu; dort dosya da LF', () => {
  for (const rel of NEW) {
    assert.match(read(rel).split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi\. /, `${rel} baglam notu`);
  }
  for (const rel of [...ALL, 'test/v19-bolme-combat.test.js']) assert.equal(read(rel).includes('\r'), false, `${rel} LF`);
});

// Dosyanin ice aktarma belirtecleri (statik, export-from ve dinamik import())
function specifiers(rel) {
  const text = read(rel);
  const out = [];
  const re = /(?:^|\n)\s*(?:import|export)\s[^;]*?\sfrom\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(text))) out.push(m[1] || m[2] || m[3]);
  return out;
}
const resolve = (rel, spec) => path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));

test('combat bolmesi: tarayicida yuklenir; belirtecler goreli, shared/ icinde ve dosya var (/shared altindan sunulur)', () => {
  for (const rel of ALL) {
    for (const spec of specifiers(rel)) {
      assert.ok(spec.startsWith('./'), `${rel}: ${spec} goreli ve ayni klasorde (tarayici ciplak belirteci ve node: cozemez)`);
      const target = resolve(rel, spec);
      assert.ok(target.startsWith('shared/') && fs.existsSync(path.join(ROOT, target)), `${rel}: ${spec} -> ${target} var`);
    }
  }
  // Tarayici motoru /shared/combat.js adresinden alir; sunucu shared/ klasorunu /shared altinda sunar, CSP 'self'
  assert.match(read('public/js/battle.js'), /from '\/shared\/combat\.js';/);
  assert.match(read('server/index.js'), /app\.use\('\/shared', stat\(path\.join\(ROOT, 'shared'\), true\)\);/);
  assert.match(read('server/index.js'), /"script-src 'self'",/);
});

test('combat bolmesi: dongu yok; yeni moduller combat.js\'e hicbir yoldan ulasmaz, tables yeni modul almaz', () => {
  for (const start of NEW) {
    const seen = new Set();
    const stack = [start];
    while (stack.length) {
      const rel = stack.pop();
      if (seen.has(rel) || !rel.endsWith('.js') || !fs.existsSync(path.join(ROOT, rel))) continue;
      seen.add(rel);
      for (const dep of specifiers(rel).filter((s) => s.startsWith('.')).map((s) => resolve(rel, s))) {
        assert.notEqual(dep, 'shared/combat.js', `${start} -> ... -> ${rel} shared/combat.js'i ice aktariyor`);
        stack.push(dep);
      }
    }
  }
  const direct = Object.fromEntries(ALL.map((rel) => [rel, specifiers(rel).map((s) => resolve(rel, s))]));
  assert.equal(direct['shared/combat-tables.js'].some((x) => NEW.includes(x)), false, 'combat-tables yeni modul almaz');
  assert.equal(direct['shared/combat-factors.js'].includes('shared/combat-report.js'), false, 'combat-factors combat-report\'u almaz');
  for (const rel of NEW) assert.ok(direct['shared/combat.js'].includes(rel), `combat.js ${rel}'i alir`);
});

test('combat bolmesi: yeni moduller paylasim paketine girer', () => {
  const list = paketDosyalari();
  for (const rel of ALL) assert.ok(list.includes(rel), `${rel} pakette`);
});
