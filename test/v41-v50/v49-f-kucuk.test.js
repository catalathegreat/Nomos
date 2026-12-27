// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol F: F-5 (bozuk JSON iletisi), F-9 (aradan onceki yedek).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { backupsToKeep, backupIdOf, timeOfBackupId, BACKUP_BREAK_KEEP_MS, BACKUP_KEEP_MIN } from '../../server/backup.js';
import { ac, bagla, komite, op, rest, tmp } from '../yardimcilar/v49-e-ortak.js';

const DK = 60000;
const SAAT = 60 * DK;
const GUN = 24 * SAAT;

test('F-5: bozuk JSON govdesi "Geçersiz JSON" okur; bozuk adres eskisi gibi "Geçersiz istek"', async (t) => {
  const a = await ac(t, tmp(t, 'nomos-v49f-'));
  for (const p of ['/api/login', '/api/sessions']) {
    const r = await rest(a.base, p, { method: 'POST', raw: '{"code": ' });
    assert.equal(r.status, 400);
    assert.deepEqual(r.j, { error: 'Geçersiz JSON', errorEn: 'Invalid JSON' });
  }
  const b = await rest(a.base, '/api/sessions/%E0/export');
  assert.deepEqual([b.status, b.j.error], [400, 'Geçersiz istek']);
});

// Sunucunun yaptigi gibi: her yedekten sonra budanir. Doner: klasorde kalan kimlikler
function calis(list, from, n, step = 10 * DK) {
  let ids = list;
  for (let i = 0; i < n; i++) {
    const now = from + i * step;
    ids = [...ids, backupIdOf(now)];
    const keep = backupsToKeep(ids, now);
    ids = ids.filter((id) => keep.has(id));
  }
  return ids;
}

test('F-9: uzun aradan sonra saatlerce calisilsa da aradan onceki son yedek 30 gun kalir, sonra duser', () => {
  const t0 = Date.UTC(2026, 9, 1, 9);
  let ids = calis([], t0, 30);
  const son = ids.at(-1);
  const back = timeOfBackupId(son) + 60 * GUN; // iki ay ara
  ids = calis(ids, back, 40); // 400 dakika
  assert.ok(ids.includes(son), 'aradan onceki son hal');
  assert.equal(ids.filter((id) => timeOfBackupId(id) < back).length, 1, 'yalniz biri');
  for (let g = 1; g <= 29; g++) ids = calis(ids, back + g * GUN, 6, 2 * SAAT); // her gun calisiliyor
  assert.ok(ids.includes(son), '29. gunde de durur');
  for (const g of [30, 31]) ids = calis(ids, back + g * GUN, 6, 2 * SAAT);
  assert.ok(!ids.includes(son), '30 gunden sonra duser');
  for (let g = 32; g <= 120; g++) {
    ids = calis(ids, back + g * GUN, 6, 2 * SAAT);
    assert.ok(ids.every((id) => back + g * GUN - timeOfBackupId(id) <= 8 * GUN), `${g}. gun: ara kaydindan artik kalmaz`);
  }
});

test('F-9: disk sinirli: araliksiz calismada fazladan dosya yok, haftalik oturumda ara basina en cok iki', () => {
  const t0 = Date.UTC(2026, 0, 1);
  const now = t0 + 40 * GUN;
  const uzun = Array.from({ length: 6 * 24 * 40 }, (_, i) => backupIdOf(now - i * 10 * DK));
  const eski = 6 * 24 + 1 + 24 * 6 + 1 + BACKUP_KEEP_MIN;
  assert.ok(backupsToKeep(uzun, now).size <= eski);
  // yarim yil boyunca haftada bir uc saat
  let ids = [];
  for (let h = 0; h < 26; h++) ids = calis(ids, t0 + h * 7 * GUN, 18);
  const haftalar = new Set(ids.map((id) => Math.floor((timeOfBackupId(id) - t0) / (7 * GUN))));
  assert.equal(haftalar.size, 1 + Math.floor(BACKUP_BREAK_KEEP_MS / (7 * GUN)) + 1, 'son bes haftanin son halleri');
  assert.ok(ids.length <= 18 + 3 + 2 * 6, `${ids.length}`);
  assert.ok(Array.from({ length: 4 }, (_, i) => 21 + i).every((h) => ids.includes(backupIdOf(t0 + h * 7 * GUN + 17 * 10 * DK))), 'her haftanin SON hali');
});

test('F-9, gercek klasor: 11 gun aradan sonra on iki yedek alininca "silinecek" katman hala donulebilir', async (t) => {
  const dir = tmp(t, 'nomos-v49f-');
  const a = await ac(t, dir);
  const k = await komite(a.base);
  const m = await bagla(t, a.base, k.token);
  await op(m, 'layer:create', { layer: { name: 'silinecek' } });
  await a.srv.backups.runOnce();
  const yd = path.join(dir, 'backups', k.sessionId);
  const [ilk] = fs.readdirSync(yd);
  const ara = backupIdOf(Date.now() - 11 * GUN);
  fs.renameSync(path.join(yd, ilk), path.join(yd, `${ara}.json`));
  await op(m, 'layer:delete', { id: a.srv.db.get(k.sessionId).layers.find((l) => l.name === 'silinecek').id });
  for (let i = 0; i < 12; i++) {
    await op(m, 'layer:create', { layer: { name: `yeni ${i}` } });
    await a.srv.backups.runOnce();
  }
  const list = await a.srv.backups.list(k.sessionId);
  assert.equal(list.length, 13);
  assert.ok((await a.srv.backups.read(k.sessionId, ara)).data.layers.some((l) => l.name === 'silinecek'));
});
