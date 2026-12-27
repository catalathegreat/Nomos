// Nomos: kurgusal Model BM kriz haritasi (gercek zamanli harita simulasyonu). Zararsiz egitim yazilimi.
// v19 dogrulama notu D-6: kayit beklemesi her yeni degisiklikte bastan baslamaz. Pes pese gelen degisiklikler
// yazimi ertelemez; ilk kaydedilmemis degisiklikten en gec saveDelay sonra diske yazilir. Boylece sunucu sert
// kapatilirsa kaybolabilecek sure kayit beklemesiyle sinirli kalir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDb } from '../../server/db.js';
import { newSessionData, makeProfile } from '../../server/ops.js';

const FAKE = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('kayit beklemesi: surekli degisiklik yazimi ertelemez; ilk degisiklikten en gec bekleme kadar sonra diske yazilir (D-6)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v19-kayit-'));
  const writes = [];
  const db = createDb(dir, { saveDelayMs: 120, faults: { sessionWrite: () => { writes.push(Date.now()); } } });
  try {
    db.load();
    const admin = makeProfile({ username: 'masa', displayName: 'Kriz', role: 'admin', passHash: FAKE });
    const s = { ...newSessionData({ name: 'Test', admin }), id: 's_kayitbek01', code: 'KAYITBEK' };
    db.add(s);
    await db.flush();
    writes.length = 0;
    // 40 ms arayla 15 degisiklik (toplam ~600 ms): eski davranista bekleme her seferinde bastan baslar ve yazim
    // ancak son degisiklikten 120 ms sonra (~720 ms) olurdu
    const t0 = Date.now();
    for (let i = 0; i < 15; i++) {
      s.name = `Test ${i}`;
      db.save(s.id);
      await sleep(40);
    }
    assert.ok(writes.length >= 2, `surekli degisiklikte birden cok yazim beklenir, ${writes.length} yazim oldu`);
    assert.ok(writes[0] - t0 < 400, `ilk yazim ilk degisiklikten ${writes[0] - t0} ms sonra; en gec ~bekleme olmali`);
    await db.flush();
    const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'sessions', `${s.id}.json`), 'utf8'));
    assert.equal(onDisk.name, 'Test 14', 'son hal diske yazildi');
  } finally {
    await db.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
