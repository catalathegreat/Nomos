// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 F-8: acilista o an okunamayan (baska programin kilitledigi) geri alma
// gecmisi bos sayilmaz: dosyanin ustune yazilmaz, arka planda yeniden okunur, o arada yapilan adimlarin altina girer.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { TAB, ac, bagla, bekle, kadar, komite, op, tmp } from '../yardimcilar/v49-e-ortak.js';

const err = () => Object.assign(new Error('EBUSY benzetimi'), { code: 'EBUSY' });
const sessiz = (t) => { const w = console.warn; const out = []; console.warn = (...a) => out.push(a.join(' ')); t.after(() => { console.warn = w; }); return out; };
const dosya = (dir, id) => path.join(dir, 'history', `${id}.json`);
const adlar = (a, k) => a.srv.db.get(k.sessionId).layers.map((l) => l.name);
const hist = (c) => { const o = { son: null }; c.s.on('history', (h) => { o.son = h; }); return o; };

// Uc adimli komite kapanir; gecmis dosyadadir
async function kur(t) {
  const dir = tmp(t, 'nomos-v49f-');
  const a = await ac(t, dir);
  const k = await komite(a.base);
  const m = await bagla(t, a.base, k.token);
  for (const n of ['bir', 'iki', 'uc']) await op(m, 'layer:create', { layer: { name: n } });
  m.s.close();
  await a.srv.close();
  return { dir, k, baytlar: fs.readFileSync(dosya(dir, k.sessionId)) };
}

test('kilitli gecmis: yeni kayit dosyayi ezmez; kilit kalkinca eski adimlar yenilerin altina girer ve dosyaya yazilir', async (t) => {
  const { dir, k, baytlar } = await kur(t);
  const out = sessiz(t);
  let kilitli = true;
  const a = await ac(t, dir, { dbOptions: { saveDelayMs: 10, faults: { historyRead: () => { if (kilitli) throw err(); } } } });
  const m = await bagla(t, a.base, k.token);
  const h = hist(m);
  const r = await op(m, 'layer:create', { layer: { name: 'dort' } });
  assert.equal(r.history.undo, 1, 'kilit surerken yalniz yeni adim');
  await a.srv.db.flush();
  await bekle(100);
  assert.deepEqual(fs.readFileSync(dosya(dir, k.sessionId)), baytlar, 'okunamayan dosyanin ustune yazilmadi');
  assert.equal(out.filter((x) => /şu an okunamadı.*could not be read right now/.test(x)).length, 1);
  kilitli = false;
  await kadar(() => h.son && h.son.undo === 4, 20000, 'gecmis gelmedi');
  assert.equal(h.son.undoStep.title, 'dort', 'dugmeler kendiliginden guncellenir');
  for (const n of ['dort', 'uc', 'iki']) {
    const u = await op(m, 'history:undo');
    assert.equal(u.data.history.applied, 1, n);
    assert.ok(!adlar(a, k).includes(n));
  }
  assert.ok(adlar(a, k).includes('bir'));
  m.s.close();
  await a.srv.close();
  // birlesen gecmis dosyada
  const b = await ac(t, dir);
  const m2 = await bagla(t, b.base, k.token);
  const u = await op(m2, 'history:redo');
  assert.equal(u.data.history.applied, 1);
  assert.deepEqual([u.history.undo, u.history.redo], [2, 2]);
});

test('kilit surerken kapanan sunucu eski gecmisi silmez; kayit noktasina donus ise bilerek siler', async (t) => {
  const { dir, k, baytlar } = await kur(t);
  sessiz(t);
  const kilit = { dbOptions: { saveDelayMs: 10, faults: { historyRead: () => { throw err(); } } } };
  let a = await ac(t, dir, kilit);
  let m = await bagla(t, a.base, k.token);
  await op(m, 'layer:create', { layer: { name: 'dort' } });
  m.s.close();
  await a.srv.close();
  assert.deepEqual(fs.readFileSync(dosya(dir, k.sessionId)), baytlar);
  a = await ac(t, dir, kilit);
  m = await bagla(t, a.base, k.token);
  const s = (await op(m, 'snapshot:create', { name: 'an' })).data;
  const geri = await op(m, 'snapshot:restore', { id: s.snapshot ? s.snapshot.id : s.id });
  assert.ok(geri.ok, JSON.stringify(geri));
  m.s.close();
  await a.srv.close();
  const b = await ac(t, dir);
  const m2 = await bagla(t, b.base, k.token, `${TAB}x`);
  const u = await op(m2, 'history:undo');
  assert.ok(u.data.history.empty || u.data.history.step.title !== 'uc', 'donusten onceki adimlar geri gelmez');
});
