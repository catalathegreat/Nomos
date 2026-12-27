// Nomos: kurgusal Model BM kriz haritasi. SPEC-v18 bolum 7 (K5): server/ops.js bolmesinin kalici bekcisi.
// Zararsiz sunucu kodu. Yeniden disa aktarim kopya degil ayni nesne; OP_KINDS sirasi ve sayisi; savas islemlerinin
// sayisi (K-18); yeni modullerde baglam notu; moduller arasi dongu yok; satir sonlari LF. Bayt bayt tasima denetimi bir
// kerelik betiktir: docs/denetim/teknik-saglik-2026-11-16/bolme-betikleri/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ops from '../../server/ops.js';
import * as helpers from '../../server/ops-helpers.js';
import * as war from '../../server/ops-war.js';
import * as depth from '../../server/ops-war-depth.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const NEW = ['server/ops-helpers.js', 'server/ops-war.js', 'server/ops-war-depth.js'];
const ALL = ['server/ops.js', ...NEW];

// Bolmeden once ops.js'in kendisinin bildirdigi, simdi yeni modullerden yeniden disa aktardigi adlar
const FROM_HELPERS = [
  'LOG_MAX', 'SNAPSHOT_MAX', 'IMPORT_MAX_ITEMS', 'IMPORT_MAX_LAYERS', 'DELEGATE_ITEM_FIELDS', 'DELEGATE_CREATE_TYPES',
  'OpError', 'errorBody', 'normalizeSettings', 'sessionMeta', 'intelSaltOf', 'newSessionData', 'makeProfile',
  'findProfileByUsername', 'layerVisibleTo', 'visiblePalette', 'roundContent', 'prepareRound', 'prepareAutoRound',
];
const FROM_WAR = ['BATTLE_SIDE_MAX', 'battleSides', 'strikeSides', 'strikeInput', 'battleInput'];

test('K5: ops.js yeniden disa aktardigi adlari kopya degil ayni nesne olarak verir', () => {
  for (const n of FROM_HELPERS) {
    assert.ok(Object.hasOwn(helpers, n), `ops-helpers.js ${n} disa aktarir`);
    assert.notEqual(ops[n], undefined, `ops.js ${n} disa aktarir`);
    assert.equal(ops[n], helpers[n], `${n} ayni nesne`);
  }
  for (const n of FROM_WAR) {
    assert.ok(Object.hasOwn(war, n), `ops-war.js ${n} disa aktarir`);
    assert.notEqual(ops[n], undefined, `ops.js ${n} disa aktarir`);
    assert.equal(ops[n], war[n], `${n} ayni nesne`);
  }
  assert.equal(ops.OpError, helpers.OpError, 'OpError tek sinif');
  assert.ok(new helpers.OpError('a', 'b') instanceof ops.OpError);
  // ops.js'te bildirilmeyen her disa aktarim tam bir yeni modulden ve ayni nesne
  const own = new Set([...read('server/ops.js').matchAll(/^export (?:async )?(?:function\*?|const|let|class) ([\w$]+)/gm)].map((m) => m[1]));
  for (const n of Object.keys(ops).filter((x) => !own.has(x))) {
    const from = [helpers, war, depth].filter((m) => Object.hasOwn(m, n));
    assert.equal(from.length, 1, `${n} tek bir yeni modulden gelir`);
    assert.equal(ops[n], from[0][n], `${n} ayni nesne`);
  }
});

test('K5: OP_KINDS sayisi ve sirasi; savas islemleri ayni yerde bitisik blok (K-18)', () => {
  const w = {};
  war.registerWarOps(w);
  const d = {};
  depth.registerWarDepthOps(d);
  const kinds = [...Object.keys(w), ...Object.keys(d)];
  // Bolmeden onceki sayilar: savas simulasyonu 13, savas derinlestirme 7, toplam 76 islem. Yeni islem eklenirse bu
  // sayilar bilerek guncellenir; tasima sirasinda bir islemin kaybolmasini burasi yakalar.
  assert.equal(Object.keys(w).length, 13); // v46 O17: battle:play kalkti; v47 C1: unit:surrender
  assert.equal(Object.keys(d).length, 7);
  assert.equal(kinds.length, 20);
  assert.equal(ops.OP_KINDS.length, 119); // v47: unit:surrender, gov:pay, gov:aid; v46: battle:play yok, gov:land, gov:remap, gov:ease; v44: pact:* (4), agenda:* (3); v42: gov:crisis, gov:setup, gov:player; v41: battle:impact, unit:reinforce (sonda), gov:share, gov:tie, gov:politics; v19: lastSeen:delete; v24: party:* (5) ve faction:relations; v25: server/ops-units.js (6); v31: item:reorder; v35: gov:* (4, savas blogunun disinda); v39: gov:loan, gov:model, fx:update; v40: gov:fromHere, gov:join (savas blogunun disinda)
  assert.equal(new Set(ops.OP_KINDS).size, ops.OP_KINDS.length, 'islem adlari tekil');
  const at = ops.OP_KINDS.indexOf(kinds[0]);
  assert.equal(kinds[0], 'faction:create');
  assert.equal(kinds[kinds.length - 1], 'intel:scan');
  assert.equal(at, 36, 'savas blogu bitisik (v31: item:reorder katman islemlerinin yaninda, blok bir kaydi: 36-55)');
  assert.deepEqual(ops.OP_KINDS.slice(at, at + kinds.length), kinds, 'savas islemleri bitisik ve ayni sirada');
  assert.equal(ops.OP_KINDS[at - 1], 'snapshot:delete');
  assert.equal(ops.OP_KINDS[at + kinds.length], 'country:batch');
  for (const [k, h] of [...Object.entries(w), ...Object.entries(d)]) {
    assert.equal(h.admin, true, `${k} yalniz Kriz Masasi`);
    assert.equal(typeof h.fn, 'function', `${k} islevi`);
  }
});

test('K5: yeni modullerin ilk satiri baglam notu; dort dosya da LF', () => {
  for (const rel of NEW) {
    assert.match(read(rel).split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi\. /, `${rel} baglam notu`);
  }
  for (const rel of [...ALL, 'test/v18-bolme.test.js']) assert.equal(read(rel).includes('\r'), false, `${rel} LF`);
});

// Dosyanin goreli ice aktarmalari (statik, export-from ve dinamik import())
function relImports(rel) {
  const text = read(rel);
  const out = [];
  const re = /(?:^|\n)\s*(?:import|export)\s[^;]*?\sfrom\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(text))) {
    const spec = m[1] || m[2] || m[3];
    if (spec.startsWith('.')) out.push(path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec)));
  }
  return out;
}

test('K5: dongu yok; yeni moduller ops.js\'e hicbir yoldan ulasmaz, ops-helpers savas modullerini almaz', () => {
  for (const start of NEW) {
    const seen = new Set();
    const stack = [start];
    while (stack.length) {
      const rel = stack.pop();
      if (seen.has(rel) || !rel.endsWith('.js') || !fs.existsSync(path.join(ROOT, rel))) continue;
      seen.add(rel);
      for (const dep of relImports(rel)) {
        assert.notEqual(dep, 'server/ops.js', `${start} -> ... -> ${rel} server/ops.js'i ice aktariyor`);
        stack.push(dep);
      }
    }
  }
  const direct = Object.fromEntries(ALL.map((rel) => [rel, relImports(rel)]));
  assert.equal(direct['server/ops-helpers.js'].some((x) => NEW.includes(x)), false, 'ops-helpers yeni modul almaz');
  assert.equal(direct['server/ops-war.js'].includes('server/ops-war-depth.js'), false, 'ops-war ops-war-depth\'i almaz');
  assert.ok(direct['server/ops.js'].includes('server/ops-war.js') && direct['server/ops.js'].includes('server/ops-war-depth.js'));
});
