// SPEC-v25 9.2, 9.5, 9.6, 9.8: geri al bildirimleri (public/js/undo.js resultText, skippedText). Kurgusal Model BM kriz haritasi;
// zararsiz egitim yazilimi. Yanit bicimi test/v25-gerial-*.test.js sahnelerinde uretilenle aynidir (asagida biri gercekten uretilir).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene } from '../yardimcilar/v25-gerial-ortak.js';
import { clientEnv } from '../yardimcilar/v25-gerial-dom.js';

const { undo, i18n } = await clientEnv();
const both = (h) => {
  const out = ['tr', 'en'].map((lang) => { i18n.setLang(lang, { reload: false }); return undo.resultText(h).text; });
  i18n.setLang('tr', { reload: false });
  return out;
};
const step = (action, title = 'Ordu') => ({ action, title, titleEn: 'Army' });
const row = (name, why, o = {}) => ({ kind: 'items', name, nameEn: `${name}-en`, why, ...o });

test('9.5: geri gelmeyen baglarin sayisi iki dilde yazilir, bildirim uyari olur', () => {
  const h = { dir: 'undo', step: step('items:delete'), applied: 4, skipped: [], skippedCount: 0, lostLinks: 3 };
  const [tr, en] = both(h);
  assert.match(tr, /3 birliğin bağı geri gelmedi/);
  assert.match(en, /3 links were not restored/);
  assert.equal(undo.resultText(h).kind, 'warn');
  assert.match(both({ ...h, lostLinks: 1 })[1], /1 link was not restored/);
  assert.doesNotMatch(both({ ...h, lostLinks: undefined })[0], /bağı/);
  // atlananla birlikte
  const k = both({ ...h, skipped: [row('A', 'changed')], skippedCount: 1 });
  assert.match(k[0], /3 birliğin bağı geri gelmedi.*Dokunulmayanlar: A \(sonradan değişti\)/);
});

test('9.6: sonradan baglananlarin sayisi (tek kayit ve liste icinde)', () => {
  const [tr, en] = both({ dir: 'undo', step: step('command:create'), dropped: true, applied: 0, skipped: [row('HQ', 'inUse', { linked: 2 })], skippedCount: 1 });
  assert.match(tr, /^Geri alınamadı: .*Bu komutanlığa sonradan bağlanan 2 birlik var\.$/);
  assert.match(en, /^Could not undo: .*2 units were attached to this command later\.$/);
  assert.match(both({ dir: 'undo', step: step('command:create'), dropped: true, applied: 0, skipped: [row('HQ', 'inUse', { linked: 1 })], skippedCount: 1 })[1], /1 unit was attached/);
  const [t2, e2] = both({ dir: 'redo', step: step('items:delete'), applied: 1, skipped: [row('HQ', 'inUse', { linked: 4 })], skippedCount: 1 });
  assert.match(t2, /HQ \(bu komutanlığa sonradan bağlanan 4 birlik var\)/);
  assert.match(e2, /HQ-en \(4 units were attached to this command later\)/);
});

test('9.2: ince bag kaydi atlaninca bildirim bagi soyler; silinenler tek satirda sayiyla', () => {
  const h = { dir: 'undo', step: step('command:assign'), applied: 5, skipped: [row('A', 'changed', { link: true }), row('Öğe', 'missing', { link: true }), row('Öğe', 'missing', { link: true })], skippedCount: 4 };
  const [tr, en] = both(h);
  assert.match(tr, /A \(bağı sonradan değişti\), 2 öğe silinmiş, 1 kayıt daha/);
  assert.match(en, /A-en \(its link has changed since\), 2 items were deleted, 1 more/);
  const [t2, e2] = both({ ...h, dropped: true, applied: 0, skipped: [row('A', 'changed', { link: true })], skippedCount: 1 });
  assert.match(t2, /Bağı bu arada değişti; bugünkü bağı korundu\.$/);
  assert.match(e2, /Its link changed in the meantime; the current link was kept\.$/);
  const [t3, e3] = both({ ...h, dropped: true, applied: 0, skipped: [row('Öğe', 'missing', { link: true })], skippedCount: 1 });
  assert.match(t3, /1 öğe silinmiş\.$/);
  assert.match(e3, /1 item was deleted\.$/);
});

test('9.8: reddedilen bolme ve birlestirme engelleyen ilk 3 ogeyi adiyla yazar ve elle yolu gosterir', () => {
  const skipped = ['A', 'B', 'C', 'D', 'E'].map((n) => row(n, 'changed'));
  for (const kind of ['unit:split', 'unit:merge']) {
    const [tr, en] = both({ dir: 'undo', step: step(kind), dropped: true, applied: 0, skipped, skippedCount: 7 });
    assert.match(tr, /Engelleyen: A \(sonradan değişti\), B \(sonradan değişti\), C \(sonradan değişti\), 4 kayıt daha\. Gerekirse elle birleştirin ya da bölün\.$/, kind);
    assert.match(en, /Blocked by: A-en \(changed since\), B-en \(changed since\), C-en \(changed since\), 4 more\. Split or merge by hand if needed\.$/, kind);
  }
  // tek engel de adiyla
  assert.match(both({ dir: 'undo', step: step('unit:split'), dropped: true, applied: 0, skipped: [row('A', 'changed')], skippedCount: 1 })[0], /Engelleyen: A \(sonradan değişti\)\. Gerekirse elle/);
  // taraf degistirmede bolme yolu yazmaz
  const [t2] = both({ dir: 'undo', step: step('command:setFaction'), dropped: true, applied: 0, skipped: skipped.slice(0, 2), skippedCount: 2 });
  assert.match(t2, /Engelleyen: A \(sonradan değişti\), B \(sonradan değişti\)\.$/);
  // oteki bolunmez adimlar bugunku gibi
  assert.match(both({ dir: 'undo', step: step('battle:apply'), dropped: true, applied: 0, skipped: skipped.slice(0, 2), skippedCount: 2 })[0], /Dokunduğu kayıtlar sonradan değişti/);
});

test('gercek yanit: geri al islevinin ciktisi dogrudan metne doner', () => {
  const x = scene();
  const u = x.unit({ title: 'Ordu', forces: [{ typeId: 'u_piyade1', count: 100 }] });
  x.put(u);
  const { ids } = x.split(u.id, 4);
  for (const p of ids) x.edit(p, { status: 'damaged' }, x.desk2);
  const h = x.undo();
  assert.match(both({ ...h, dir: 'undo' })[0], /Engelleyen: Ordu 1 \(sonradan değişti\), Ordu 2 \(sonradan değişti\), Ordu 3 \(sonradan değişti\), 1 kayıt daha\. Gerekirse elle/);
});
