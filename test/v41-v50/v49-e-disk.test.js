// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol E, saglamlik turu: dolu disk (ENOSPC benzetimi), yarim kalan
// dosya degistirme (rename EPERM), kapanis sirasinda yazma, cok buyuk komite.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createDb, renameWithRetry } from '../../server/db.js';
import { shutdownWithTimeout } from '../../tools/baslat/baslat.mjs';
import { ac, bagla, bekle, kadar, komite, op, rest, tmp } from '../yardimcilar/v49-e-ortak.js';

const err = (code) => Object.assign(new Error(`${code} benzetimi`), { code });
function sessiz(t) { const w = [console.warn, console.error, console.log]; const out = []; console.warn = console.error = console.log = (...a) => out.push(a.join(' ')); t.after(() => { [console.warn, console.error, console.log] = w; }); return out; }
// Dolu disk: gecici dosya acilir, birkac bayt yazilir, gerisi ENOSPC. dolu() true iken butun .tmp yazimlari duser
function doluDisk(t, dolu) {
  const open = fsp.open;
  t.mock.method(fsp, 'open', async (file, flags, ...r) => {
    const fh = await open.call(fsp, file, flags, ...r);
    if (flags === 'w' && /\.tmp$/.test(String(file)) && dolu()) fh.writeFile = async () => { await fh.write('{"yarim":'); throw err('ENOSPC'); };
    return fh;
  });
}
const gecici = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).filter((n) => /\.tmp(\.2)?$/.test(n));

test('dolu disk: yarim gecici dosya birikmez, ana dosya saglam kalir, yer acilinca son hal yazilir', async (t) => {
  const dir = tmp(t);
  const a = await ac(t, dir, { dbOptions: { retryDelaysMs: [30], saveDelayMs: 5 } });
  const k = await komite(a.base);
  const m = await bagla(t, a.base, k.token);
  await a.srv.db.flush();
  const file = path.join(dir, 'sessions', `${k.sessionId}.json`);
  const once = fs.readFileSync(file);
  const out = sessiz(t);
  let dolu = true;
  doluDisk(t, () => dolu);
  assert.equal((await op(m, 'layer:create', { layer: { name: 'dolu diskte' } })).ok, true);
  for (let i = 0; i < 4; i++) { await a.srv.backups.backupSession(a.srv.db.get(k.sessionId), { force: true }).catch(() => {}); await bekle(40); }
  assert.equal((await op(m, 'snapshot:create', { name: 'K' })).ok, false, 'kayit noktasi alinmis gibi gorunmez');
  assert.deepEqual(fs.readFileSync(file), once);
  assert.deepEqual(gecici(dir), [], 'dolu diski yarim dosyalar daha da doldurmaz');
  assert.ok(a.srv.db.saveError(k.sessionId), 'masa uyarilir');
  assert.equal((await rest(a.base, '/api/health')).status, 503);
  dolu = false;
  await kadar(() => !a.srv.db.saveError(k.sessionId));
  assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).layers.some((l) => l.name === 'dolu diskte'));
  assert.ok(out.some((l) => l.includes('yeniden çalışıyor')));
});

test('dolu diskte kapanis: kaydedilemeyen komite varsa baslatici soyler ve 1 ile cikar', async (t) => {
  const dir = tmp(t);
  const a = await ac(t, dir, { dbOptions: { retryDelaysMs: [30] } });
  const k = await komite(a.base);
  const m = await bagla(t, a.base, k.token);
  await a.srv.db.flush();
  sessiz(t);
  doluDisk(t, () => true);
  await op(m, 'layer:create', { layer: { name: 'A' } });
  const uyari = [];
  let kod = null;
  assert.equal(await shutdownWithTimeout(a.srv, { exit: (c) => { kod = c; }, warn: (...x) => uyari.push(x) }), 1);
  assert.equal(kod, 1);
  assert.equal(uyari.length, 1);
  assert.match(uyari[0][0], /Diske yazılamadı: son değişiklikler kaydedilemedi/);
  assert.match(uyari[0][1], /Could not write to disk/);
  assert.equal(await shutdownWithTimeout({ close: async () => ({ unsaved: 0 }) }, { exit: () => {}, warn: () => assert.fail('uyari yok') }), 0);
});

test('kapanis: suren islemin son hali yazilir', async (t) => {
  const dir = tmp(t);
  const a = await ac(t, dir, { dbOptions: { faults: { sessionWrite: () => bekle(60) } } });
  const k = await komite(a.base);
  const m = await bagla(t, a.base, k.token);
  const isler = [];
  for (let i = 0; i < 30; i++) isler.push(op(m, 'layer:create', { layer: { name: `k${i}` } }));
  await Promise.all(isler.slice(0, 15));
  const kapan = a.srv.close();
  isler.slice(15).forEach((p) => p.catch(() => {}));
  assert.deepEqual(await kapan, { unsaved: 0 });
  const bellek = a.srv.db.get(k.sessionId).layers.length;
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'sessions', `${k.sessionId}.json`), 'utf8')).layers.length, bellek);
  assert.ok(bellek >= 15);
  assert.deepEqual(gecici(dir), []);
});

test('rename EPERM: ana dosya hic yarim kalmaz; kilit surerse hata, gecici dosya kalmaz', async (t) => {
  const dir = tmp(t);
  const f = path.join(dir, 'a.json');
  fs.writeFileSync(f, 'eski');
  const asil = fsp.rename;
  let kilitli = true;
  t.mock.method(fsp, 'rename', async (x, y) => { if (kilitli && y === f) throw err('EPERM'); return asil.call(fsp, x, y); });
  fs.writeFileSync(`${f}.1.tmp`, 'yeni');
  await assert.rejects(renameWithRetry(`${f}.1.tmp`, f), { code: 'EPERM' });
  assert.equal(fs.readFileSync(f, 'utf8'), 'eski');
  assert.ok(!fs.existsSync(`${f}.1.tmp.2`));
  kilitli = false;
  await renameWithRetry(`${f}.1.tmp`, f);
  assert.equal(fs.readFileSync(f, 'utf8'), 'yeni');
});

test('arsivleme yarida kilide takilirsa tasinanlar geri gelir (geri alma da yeniden denenir)', async (t) => {
  const dir = tmp(t);
  const a = await ac(t, dir);
  const k = await komite(a.base);
  const m = await bagla(t, a.base, k.token);
  assert.equal((await op(m, 'snapshot:create', { name: 'K' })).ok, true);
  await a.srv.db.flush();
  sessiz(t);
  const asil = fsp.rename;
  let geri = 0;
  t.mock.method(fsp, 'rename', async (x, y) => {
    const arsive = String(y).includes(`${path.sep}archive${path.sep}`);
    if (arsive && String(x).endsWith(`${k.sessionId}.json`)) throw err('ENOSPC');
    if (!arsive && String(x).includes(`${path.sep}archive${path.sep}`) && geri++ === 0) throw err('EBUSY');
    return asil.call(fsp, x, y);
  });
  await assert.rejects(a.srv.db.archive(k.sessionId), /taşınamadı/);
  assert.ok(geri >= 2, 'ilk geri alma kilide takildi, yeniden denendi');
  assert.equal((await a.srv.db.snapshots.existing(k.sessionId)).size, 1, 'kayit noktasi komitenin yaninda');
});

test('acilis: cokmeden kalan yarim yedek ve kayit noktasi dosyalari silinir, saglamlar kalir', (t) => {
  const dir = tmp(t);
  const id = 's_abcdef01';
  for (const d of ['backups', 'snapshots']) {
    fs.mkdirSync(path.join(dir, d, id), { recursive: true });
    for (const n of ['x.json', 'x.json.9.ab.tmp', 'x.json.9.ab.tmp.2']) fs.writeFileSync(path.join(dir, d, id, n), '{}');
  }
  createDb(dir).load();
  assert.deepEqual(gecici(dir), []);
  for (const d of ['backups', 'snapshots']) assert.deepEqual(fs.readdirSync(path.join(dir, d, id)), ['x.json']);
  fs.writeFileSync(path.join(dir, 'backups', id, 'y.tmp'), '');
  sessiz(t);
  createDb(dir, { canWrite: () => false }).load();
  assert.equal(gecici(dir).length, 1, 'kilit baska sunucudaysa dokunulmaz');
});

test('metne cevrilemeyecek kadar buyuk komite kaydedilmis gibi gorunmez, sunucu ayakta kalir', async (t) => {
  const a = await ac(t, tmp(t), { dbOptions: { retryDelaysMs: [20] } });
  const k = await komite(a.base);
  await a.srv.db.flush();
  sessiz(t);
  const s = a.srv.db.get(k.sessionId);
  const once = s.savedAt;
  let buyuk = true;
  Object.defineProperty(s, 'buyuk', { enumerable: true, configurable: true, get() { if (buyuk) throw new RangeError('Invalid string length'); return undefined; } });
  a.srv.db.save(k.sessionId);
  await kadar(() => a.srv.db.saveError(k.sessionId));
  assert.equal(s.savedAt, once);
  assert.equal(a.srv.db.saveError(k.sessionId).lastSavedAt, once);
  buyuk = false;
  await kadar(() => !a.srv.db.saveError(k.sessionId));
});
