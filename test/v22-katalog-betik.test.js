// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v22 7: arastirma betiginin (docs/katalog/betikler/
// load.mjs validate) ucak gemisi hava grubu denetimi uygulamanin kurallariyla ayni: kategoriler, azami sayi ve gemi satirindaki
// tur siniri shared/airwing.js'ten; tools/katalog_uret.mjs'in reddettigi oneri (bos dizi, dislanan kayit) arastirma betiginde de
// hata. Puanlar oyun degeridir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadAll, validate, WING_CATS } from '../docs/katalog/betikler/load.mjs';
import { EMBARK_CATEGORIES, AIR_WING_MAX_LIMIT, EMBARKED_LINES_MAX } from '../shared/airwing.js';

// Arastirma dosyalari + build.mjs'in kalibrasyon eklemeleri (fighter-a-6e gibi; uretilen docs/katalog/katalog.json'da)
const URETILEN = JSON.parse(fs.readFileSync(new URL('../docs/katalog/katalog.json', import.meta.url), 'utf8'));
const temiz = () => {
  const all = JSON.parse(JSON.stringify(loadAll()));
  for (const [k, rs] of Object.entries(URETILEN.categories)) {
    const var_ = new Set(all[k].map((r) => r.id));
    for (const r of rs) if (!var_.has(r.id)) all[k].push(JSON.parse(JSON.stringify(r)));
  }
  return all;
};
const hatalar = (all) => validate(all, { wingRefs: true }).errs.join('\n');

const ARASTIRMA = new URL('../docs/katalog/arastirma', import.meta.url);
const VAR = fs.existsSync(ARASTIRMA);

test('arastirma betigi: bugunku veri hatasiz; kategoriler uygulamanin EMBARK_CATEGORIES listesi', { skip: !VAR && 'arastirma verisi bu kopyada yok' }, () => {
  assert.deepEqual([...WING_CATS], [...EMBARK_CATEGORIES]);
  assert.equal(hatalar(temiz()), '');
});

test('arastirma betigi: uygulama kopyasinin reddettigi hava grubu onerisi burada da hata', { skip: !VAR && 'arastirma verisi bu kopyada yok' }, () => {
  const ilk = (all) => all.carrier.find((r) => r.suggestedWing.length);
  let all = temiz();
  ilk(all).suggestedWing = [];
  assert.match(hatalar(all), /suggestedWing bos/);

  all = temiz();
  const f = all.fighter.find((r) => ilk(all).suggestedWing.some((w) => w.catalogId === r.id)) || all.helicopter[0];
  const g = all.carrier.find((r) => r.suggestedWing.some((w) => w.catalogId === f.id));
  f.exclude = true;
  assert.ok(g, 'oneride gecen bir kayit');
  assert.match(hatalar(all), new RegExp(`suggestedWing dislanan kayit ${f.id}`));

  all = temiz();
  const gemi = ilk(all);
  const turler = [...all.fighter, ...all.helicopter].slice(0, EMBARKED_LINES_MAX + 1);
  gemi.suggestedWing = turler.map((r) => ({ catalogId: r.id, count: 1 }));
  gemi.airWingMax = AIR_WING_MAX_LIMIT;
  assert.match(hatalar(all), new RegExp(`suggestedWing ${EMBARKED_LINES_MAX + 1} tur > ${EMBARKED_LINES_MAX}`));

  all = temiz();
  ilk(all).airWingMax = AIR_WING_MAX_LIMIT + 1;
  assert.match(hatalar(all), new RegExp(`airWingMax ${AIR_WING_MAX_LIMIT + 1}`));

  all = temiz();
  ilk(all).suggestedWing[0].catalogId = 'Gecersiz Kimlik';
  assert.match(hatalar(all), /suggestedWing kimlik bicimi Gecersiz Kimlik/);
});
