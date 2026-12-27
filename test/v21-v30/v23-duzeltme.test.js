// SPEC-v23 duzeltme 1. gecis: yedegin dayanikliligi (D-1 ... D-12) ve kullanimi (U-1 ... U-10). Kurgusal Model BM kriz
// haritasi; zararsiz egitim yazilimi. Butun klasorler gecici; gercek ev klasorune ve kullanicinin verisine dokunulmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  createBackup, listBackups, verifyBackup, backupsToDelete, backupFileName, openCommittees, hasCommittees, GAP_MAX_MS, TOTAL_MAX_BYTES,
} from '../../server/local-backup-core.js';
import { restoreBackup, asideFolders } from '../../server/local-backup-restore.js';
import {
  createLocalBackup, resolveLocalBackup, isSyncedPath, defaultBackupDir, runInWorker, folderLine, offLine, failureNotice, reasonOf, RECHECK_MS,
} from '../../server/local-backup.js';
import { createZipWriter } from '../../server/zip.js';
import { peekDataHome, MOVED_MARKER } from '../../server/data-home.js';
import { main, geriYuklemeSor, yedekAyari, terminalSor, temiz, IPTAL, LISTE_KISA, CIKIS } from '../../tools/yedek/yedek.mjs';
import { haricMi, paketDosyalari, paketle, veriKlasoruMu, yedekDosyasiMi } from '../../tools/uretim/paketle.mjs';
import { tmpDir, sil, yaz, ornekVeri, oturum, zipOku, hamZip, yedekKayitlari, bekle, A, B, C, MED } from '../yardimcilar/v23-ortak.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const oku = (rel) => fs.readFileSync(path.join(ROOT, ...rel.split('/')), 'utf8').replace(/\r\n/g, '\n');
const SAAT = 3600e3;
const GUN = 24 * SAAT;
const MB = 1024 * 1024;
const SIMDI = new Date(2026, 10, 24, 14, 0, 0).getTime();
const ESC = String.fromCharCode(27);
const kur = (t, ad) => {
  const k = tmpDir(ad);
  t.after(() => sil(k));
  return { k, data: path.join(k, 'NomosMap', 'data'), dir: path.join(k, 'yedek') };
};
const agac = (kok, rel = '') => fs.readdirSync(path.join(kok, rel), { withFileTypes: true }).flatMap((e) => {
  const r = rel ? `${rel}/${e.name}` : e.name;
  return e.isDirectory() ? agac(kok, r) : [r];
}).sort();
const hataVer = (code) => { throw Object.assign(new Error(code), { code }); };
const acik = (dir) => ({ enabled: true, dir, isDefault: true, reason: '', notes: [] });
const manifest = (file) => JSON.parse(zipOku(fs.readFileSync(file))['manifest.json'].data);

// ---------------------------------------------------------------- D-1 okunamayan dosya

test('D-1: okunamayan gorsel yedegi durdurmaz; komiteler ve oteki dosyalar yedekte, dosya sayilir ve adi yazilir', async (t) => {
  const { data, dir } = kur(t, 'd1');
  ornekVeri(data);
  yaz(data, `sessions/${B}.json`, oturum(B));
  const gorsel = `media/${A}/${MED}`;
  for (const code of ['EPERM', 'EIO', 'EBUSY', 'UNKNOWN']) {
    sil(dir);
    const r = await createBackup({ dataDir: data, dir, faults: { read: (rel, adim) => { if (rel === gorsel && adim === 'read') hataVer(code); } } });
    assert.equal(r.made, true, code);
    assert.deepEqual([r.counts.unreadable, r.unread, r.latest.unreadable], [1, [gorsel], 1], code);
    const z = zipOku(fs.readFileSync(r.file));
    assert.ok(!z[`veri/${gorsel}`] && z[`veri/sessions/${A}.json`] && z[`veri/sessions/${B}.json`] && z[`veri/media/${A}/${MED}.m`], code);
    await verifyBackup(r.file);
    assert.deepEqual([manifest(r.file).unreadable, manifest(r.file).counts.unreadable], [[gorsel], 1]);
    assert.equal((await listBackups(dir))[0].unreadable, 1);
  }
});

test('D-1: oturum dosyasi okunamazsa oteki komiteler yine yedeklenir; gecici kilit birkac denemede asilir', async (t) => {
  const { data, dir } = kur(t, 'd1b');
  yaz(data, `sessions/${A}.json`, oturum(A));
  yaz(data, `sessions/${B}.json`, oturum(B));
  const r = await createBackup({ dataDir: data, dir, faults: { read: (rel, adim) => { if (rel.startsWith(`sessions/${A}`) && adim === 'read') hataVer('EIO'); } } });
  assert.deepEqual([r.counts.open, r.counts.unreadable], [1, 1]);
  let n = 0;
  const r2 = await createBackup({ dataDir: data, dir, force: true, faults: { read: (rel, adim) => { if (rel.startsWith(`sessions/${A}`) && adim === 'read' && n++ < 2) hataVer('EBUSY'); } } });
  assert.deepEqual([r2.counts.open, r2.counts.unreadable, n], [2, 0, 3]);
});

test('D-1: listelenemeyen klasor ve bakilamayan dosya da sayilir; hicbir komite okunamiyorsa yedek yazilmaz, eskisi durur', async (t) => {
  const { data, dir } = kur(t, 'd1c');
  ornekVeri(data);
  const ilk = await createBackup({ dataDir: data, dir, now: SIMDI });
  const r = await createBackup({
    dataDir: data, dir, now: SIMDI + 1, force: true,
    faults: { read: (rel, adim) => { if ((rel === `snapshots/${A}` && adim === 'list') || (rel === `history/${A}.json` && adim === 'stat')) hataVer('EACCES'); } },
  });
  assert.deepEqual([...r.unread].sort(), [`history/${A}.json`, `snapshots/${A}`]);
  await verifyBackup(r.file);
  const once = fs.readdirSync(dir).sort();
  for (const adim of ['read', 'list']) {
    await assert.rejects(createBackup({ dataDir: data, dir, force: true, faults: { read: (rel, x) => { if (x === adim) hataVer('EIO'); } } }),
      (e) => e.code === 'NOMOS_SOURCE' && !!e.messageEn, adim);
  }
  assert.deepEqual(fs.readdirSync(dir).sort(), once, 'eski yedekler ve klasor aynen');
  await verifyBackup(ilk.file);
  const n = reasonOf('NOMOS_SOURCE');
  assert.match(n.tr, /veri klasöründeki/);
  assert.doesNotMatch(n.tr + n.en, /yedek klasörü|backup folder/);
});

test('D-1: buyuk gorsel yazilirken okunamaz olursa yarim kayit zip\'te kalmaz', async (t) => {
  const { data, dir } = kur(t, 'd1d');
  yaz(data, `sessions/${A}.json`, oturum(A));
  yaz(data, `media/${A}/${MED}`, Buffer.alloc(40 * MB, 'nomos'));
  yaz(data, `media/${A}/${MED}x`.replace(/x$/, '9'), 'son');
  let n = 0;
  const r = await createBackup({ dataDir: data, dir, faults: { read: (rel, adim) => { if (adim === 'stream' && ++n % 2 === 0) hataVer('EIO'); } } });
  assert.equal(r.counts.unreadable, 1);
  assert.ok(n >= 10, 'birkac kez denendi');
  await verifyBackup(r.file);
  assert.ok(fs.statSync(r.file).size < MB, 'yarim baytlar kesildi');
  assert.equal(zipOku(fs.readFileSync(r.file))[`veri/media/${A}/${MED}9`].data.toString(), 'son');
});

test('D-1: zip yazicisi yarida dusen kaydin yerini siradakiyle doldurur, ayni ad yeniden denenebilir', async (t) => {
  const { k } = kur(t, 'zip');
  const f = path.join(k, 'a.zip');
  const fh = await fsp.open(f, 'wx');
  const w = createZipWriter(fh);
  await w.add({ name: 'bir', data: Buffer.from('1') });
  const parca = async function* () { yield Buffer.alloc(5000, 1); throw new Error('okunamadi'); };
  await assert.rejects(w.addStored({ name: 'iki', size: 9000, crc: 0 }, parca()), /okunamadi/);
  await assert.rejects(w.addStored({ name: 'iki', size: 10, crc: 0 }, [Buffer.alloc(20)]), (e) => e.code === 'NOMOS_CHANGED');
  await w.add({ name: 'iki', data: Buffer.from('2') });
  await assert.rejects(w.add({ name: 'IKI', data: Buffer.from('3') }), /aynı ad/, 'yazilmis ad yeniden kullanilamaz');
  const n = await w.finish();
  await fh.close();
  assert.equal(fs.statSync(f).size, n);
  const z = zipOku(fs.readFileSync(f));
  assert.deepEqual(Object.entries(z).map(([ad, e]) => [ad, e.data.toString()]), [['bir', '1'], ['iki', '2']]);
});

test('D-1: yedek klasorune yazma hatasi kaynak hatasi sayilmaz (disk dolu: ENOSPC, kucuk ve buyuk dosyada)', async (t) => {
  for (const boy of [100, 40 * MB]) {
    const { data, dir } = kur(t, 'd1e');
    yaz(data, `sessions/${A}.json`, oturum(A));
    yaz(data, `media/${A}/${MED}`, Buffer.alloc(boy, 1));
    const asil = fsp.open;
    fsp.open = async (...a) => {
      const fh = await asil(...a);
      if (String(a[0]).endsWith('.tmp')) { const w = fh.write.bind(fh); fh.write = async (buf, ...x) => (buf.length >= Math.min(boy, MB) && buf[0] === 1 ? hataVer('ENOSPC') : w(buf, ...x)); }
      return fh;
    };
    try {
      await assert.rejects(createBackup({ dataDir: data, dir }), (e) => e.code === 'ENOSPC' && reasonOf(e.code).key === 'space', String(boy));
    } finally { fsp.open = asil; }
    assert.deepEqual(fs.readdirSync(dir), []);
  }
});

test('D-1: gercek izin kaydi (Windows icacls): okunamayan gorsel atlanir', { skip: process.platform !== 'win32' && 'yalniz Windows' }, async (t) => {
  const { data, dir } = kur(t, 'd1f');
  ornekVeri(data);
  const f = path.join(data, 'media', A, MED);
  const kim = spawnSync('whoami', { encoding: 'utf8' }).stdout.trim();
  if (spawnSync('icacls', [f, '/deny', `${kim}:(R)`]).status !== 0) { t.skip('icacls yok'); return; }
  try {
    const r = await createBackup({ dataDir: data, dir });
    assert.deepEqual(r.unread, [`media/${A}/${MED}`]);
    await verifyBackup(r.file);
  } finally { spawnSync('icacls', [f, '/remove:d', kim]); }
});

test('D-1: eksik yedekten sonra veri degismese de dosya okunur olunca yeniden alinir; hala okunmuyorsa yeni dosya yazilmaz', async (t) => {
  const { data, dir } = kur(t, 'd1g');
  ornekVeri(data);
  const gorsel = `media/${A}/${MED}`;
  const bozuk = { read: (rel, adim) => { if (rel === gorsel && (adim === 'read' || adim === 'probe')) hataVer('EIO'); } };
  await createBackup({ dataDir: data, dir, now: SIMDI, faults: bozuk });
  const ayni = await createBackup({ dataDir: data, dir, now: SIMDI + 1, faults: bozuk });
  assert.deepEqual([ayni.made, ayni.reason, ayni.latest.unreadable, ayni.unread], [false, 'unchanged', 1, [gorsel]]);
  const tam = await createBackup({ dataDir: data, dir, now: SIMDI + 2 });
  assert.deepEqual([tam.made, tam.counts.unreadable], [true, 0]);
  assert.equal((await createBackup({ dataDir: data, dir, now: SIMDI + 3 })).reason, 'unchanged');
});

test('D-1: Kriz Masasi bir kez uyarilir, neden "eksik"; tam yedek alininca kalkar; metin yol tasimaz', async (t) => {
  const { data, dir } = kur(t, 'd1h');
  const bildirim = [];
  const uyari = [];
  let eksik = 2;
  const run = (o) => ({ promise: Promise.resolve({ made: true, name: 'x.zip', counts: { open: 1, archived: 0 }, unread: ['media/s_gizli01/a', 'b'], latest: { name: 'x.zip', createdAt: o.now, counts: {}, unreadable: eksik } }), cancel() {} });
  const lb = createLocalBackup({ dataDir: data, policy: acik(dir), run, log: () => {}, warn: (l) => uyari.push(l) });
  lb.onFailure((n) => bildirim.push(n));
  await lb.backup();
  await lb.backup();
  assert.deepEqual([bildirim.length, uyari.length], [1, 1]);
  assert.match(uyari[0], /media\/s_gizli01\/a/);
  assert.equal(lb.info().failure.reason.key, 'partial');
  assert.match(bildirim[0].message, /eksik alındı[\s\S]*okunamadı/);
  assert.match(bildirim[0].messageEn, /incomplete/);
  assert.ok(!JSON.stringify(bildirim[0]).includes('s_gizli01'));
  eksik = 0;
  await lb.backup();
  assert.deepEqual([bildirim.length, bildirim[1], lb.info().failure], [2, null, null]);
});

const yedek = (createdAt, ids = ['a'], bytes = 1000, ek = {}) => ({ name: backupFileName(createdAt, true), createdAt, bytes, committees: ids.map((id) => ({ id })), ...ek });
const kalanlar = (l, ...a) => { const g = backupsToDelete(l, ...a); return l.filter((b) => !g.has(b.name)); };

test('D-1 saklama: eksik yedek tam yedegin yerini almaz (son bes, gun temsilcisi, korunan komite, 2 GB)', () => {
  const eksik = { unreadable: 3 };
  // bugun yalniz eksikler, onceki gunlerde tam: son bes tam yedek ve tam gun temsilcileri kalir
  const tam = Array.from({ length: 20 }, (_, i) => yedek(SIMDI - 40 * GUN - i * SAAT));
  const eks = Array.from({ length: 40 }, (_, i) => yedek(SIMDI - i * GUN - 60e3, ['a'], 1000, eksik));
  const kalan = kalanlar([...eks, ...tam], SIMDI);
  assert.deepEqual(kalan.filter((b) => !b.unreadable), tam.slice(0, 5));
  // ayni gunde eksik daha yeni: gunun tam yedegi de kalir
  const g5 = yedek(SIMDI - 5 * GUN);
  const g5e = yedek(SIMDI - 5 * GUN + SAAT, ['a'], 1000, eksik);
  const ara = Array.from({ length: 9 }, (_, i) => yedek(SIMDI - i * SAAT / 2));
  assert.ok(kalanlar([...ara, g5e, g5], SIMDI).includes(g5));
  // komiteyi tasiyan son tam yedek, eksik daha yenide gecse de korunur
  const son = yedek(SIMDI - 100 * GUN - 2 * SAAT, ['k']);
  const gunluk = Array.from({ length: 100 }, (_, i) => yedek(SIMDI - i * GUN, ['a']));
  const eksikK = yedek(SIMDI - 100 * GUN - SAAT, ['k'], 1000, eksik);
  assert.ok(kalanlar([...gunluk, eksikK, son, yedek(SIMDI - 100 * GUN - 1)], SIMDI).includes(son));
  // 2 GB: zorunlu yerler 3 tam + 2 eksik
  const buyukTam = Array.from({ length: 6 }, (_, i) => yedek(SIMDI - 3 * GUN - i * GUN, ['a'], 700 * MB));
  const buyukEksik = Array.from({ length: 6 }, (_, i) => yedek(SIMDI - i * SAAT, ['a'], 700 * MB, eksik));
  const b = kalanlar([...buyukEksik, ...buyukTam], SIMDI);
  assert.deepEqual([b.filter((x) => !x.unreadable).length, b.filter((x) => x.unreadable).length], [3, 2]);
  assert.ok(b.includes(buyukEksik[0]) && b.includes(buyukTam[0]));
});

// ---------------------------------------------------------------- D-2 yedek surerken tasima

const tasi = (data, nere) => {
  const hedef = path.join(data, nere);
  fs.mkdirSync(hedef, { recursive: true });
  for (const [kaynak, ad] of [[`snapshots/${A}`, 'snapshots'], [`media/${A}`, 'media'], [`history/${A}.json`, 'history.json'], [`sessions/${A}.json`, `${A}.json`]]) {
    fs.renameSync(path.join(data, ...kaynak.split('/')), path.join(hedef, ad));
  }
};
function tasimaVerisi(data) {
  ornekVeri(data);
  for (let i = 0; i < 4; i++) yaz(data, `media/${A}/md_abcdefghijkl0${i}`, `gorsel${i}`);
}

test('D-2: yedek gorselleri okurken arsivlenen ya da silinen komite yedekte iki yerde ve eksik olmaz', async (t) => {
  for (const [nere, yer] of [[`archive/${A}`, 'archive'], [`trash/${A}-2026-11-24T02-51-40-123Z`, 'trash']]) {
    const { data, dir } = kur(t, 'd2');
    tasimaVerisi(data);
    let n = 0;
    const r = await createBackup({ dataDir: data, dir, faults: { afterFile: (rel) => { if (rel === `media/${A}/md_abcdefghijkl01` && !n++) tasi(data, nere); } } });
    const adlar = Object.keys(zipOku(fs.readFileSync(r.file))).filter((x) => x.includes(A));
    assert.ok(!adlar.some((x) => x.startsWith('veri/sessions/') && x.endsWith(`${A}.json`)), `${yer}: acik kopya yok`);
    assert.equal(adlar.filter((x) => x.startsWith(`veri/${nere}/media/`)).length, 7, `${yer}: butun gorseller`);
    assert.equal(adlar.filter((x) => x.startsWith('veri/media/')).length, 0);
    assert.deepEqual([r.counts.open, r.counts.archived, r.counts.deleted], yer === 'archive' ? [0, 2, 1] : [0, 1, 2]);
    await verifyBackup(r.file);
  }
});

test('D-2: gorseli ve kayit noktasi olmayan komite de yedek surerken tasinirsa iki yerde kalmaz', async (t) => {
  const { data, dir } = kur(t, 'd2a');
  yaz(data, `sessions/${A}.json`, oturum(A));
  yaz(data, `sessions/${B}.json`, oturum(B));
  yaz(data, `archive/${C}/${C}.json`, oturum(C));
  let n = 0;
  const r = await createBackup({ dataDir: data, dir, faults: { afterFile: (rel) => {
    if (rel !== `sessions/${B}.json` || n++) return;
    fs.mkdirSync(path.join(data, 'archive', A));
    fs.renameSync(path.join(data, 'sessions', `${A}.json`), path.join(data, 'archive', A, `${A}.json`));
  } } });
  const z = Object.keys(zipOku(fs.readFileSync(r.file))).filter((x) => x.includes(A));
  assert.deepEqual(z, [`veri/archive/${A}/${A}.json`]);
  assert.deepEqual([r.counts.open, r.counts.archived, n], [1, 2, 2]);
});

test('D-2: tasimanin ortasinda biten yedek (gorseller gitmis, komite dosyasi yerinde) bastan alinir', async (t) => {
  const { data, dir } = kur(t, 'd2b');
  tasimaVerisi(data);
  const hedef = path.join(data, 'archive', A);
  fs.mkdirSync(hedef, { recursive: true });
  const adimlar = [
    () => fs.renameSync(path.join(data, 'media', A), path.join(hedef, 'media')),
    () => fs.renameSync(path.join(data, 'sessions', `${A}.json`), path.join(hedef, `${A}.json`)),
  ];
  const r = await createBackup({ dataDir: data, dir, faults: { afterFile: (rel) => { if (rel === `media/${A}/md_abcdefghijkl00` || (adimlar.length === 1 && rel === `history/${A}.json`)) adimlar.shift()?.(); } } });
  const z = Object.keys(zipOku(fs.readFileSync(r.file)));
  assert.ok(z.includes(`veri/archive/${A}/${A}.json`) && !z.includes(`veri/sessions/${A}.json`), z.join());
  assert.equal(z.filter((x) => x.startsWith(`veri/archive/${A}/media/`)).length, 7);
});

test('D-2: yedek surerken art arda silinen gorsel yedegi sonsuza dek dusurmez; ucuncu tur kabul edilir', async (t) => {
  const { data, dir } = kur(t, 'd2c');
  tasimaVerisi(data);
  let tur = 0;
  const r = await createBackup({ dataDir: data, dir, faults: { afterFile: (rel) => { if (rel === `sessions/${A}.json`) sil(path.join(data, 'media', A, `md_abcdefghijkl0${tur++}`)); } } });
  assert.deepEqual([r.made, tur], [true, 3]);
  await verifyBackup(r.file);
});

// ---------------------------------------------------------------- D-3 buyuk veride gecmis

test('D-3: buyuk yedeklerde gecmis birkac saate inmez (gunde 16 yedek, 10 gun)', () => {
  for (const [mb, enAz] of [[200, 7], [326, 4], [420, 3], [700, 3]]) {
    let l = [];
    let now = 0;
    for (let g = 0; g < 10; g++) {
      for (let i = 0; i < 16; i++) {
        now = new Date(2026, 10, 1, 9).getTime() + g * GUN + i * SAAT / 2;
        l.push(yedek(now, ['a'], mb * MB));
        l = kalanlar(l, now);
      }
    }
    const enEski = (now - Math.min(...l.map((b) => b.createdAt))) / GUN;
    assert.ok(enEski >= enAz, `${mb} MB: ${enEski.toFixed(1)} gun`);
    assert.ok(l.length >= 5, `${mb} MB: en az bes`);
    assert.ok(l.some((b) => b.createdAt === now) && l.filter((b) => now - b.createdAt <= SAAT / 2).length === 2, 'son ikisi');
    if (mb <= 400) assert.ok(l.reduce((n, b) => n + b.bytes, 0) <= TOTAL_MAX_BYTES);
  }
});

// ---------------------------------------------------------------- D-4 saat kaymasi

test('D-4 saklama: saat bir kez ileri (1 yil) ya da geri (2020) kayinca gecmis silinmez', () => {
  const l = [];
  for (let i = 0; i < 16; i++) l.push(yedek(SIMDI - i * SAAT / 2, ['a'], 1000, { order: 1000 - i }));
  for (let g = 1; g <= 16; g++) l.push(yedek(SIMDI - g * GUN, ['a'], 1000, { order: 900 - g }));
  const ileri = yedek(SIMDI + 365 * GUN, ['a'], 1000, { order: 2000 });
  assert.equal(kalanlar([...l, ileri], ileri.createdAt).length, 33, 'ileri kaymis saatle alinan yedek hicbirini sildirmez');
  const duzeldi = yedek(SIMDI + SAAT / 2, ['a'], 1000, { order: 2001 });
  assert.equal(kalanlar([...l, ileri, duzeldi], duzeldi.createdAt).length, 34, 'saat duzelince de');
  const ikinci = yedek(SIMDI + 365 * GUN + SAAT, ['a'], 1000, { order: 2001 });
  const k = kalanlar([...l, ileri, ikinci], ikinci.createdAt);
  assert.ok(k.filter((b) => b.createdAt <= SIMDI).length >= 17, `saat kayik kalsa da gun temsilcileri durur: ${k.length}`);
  const geri = yedek(new Date(2020, 0, 1, 12).getTime(), ['a'], 1000, { order: 2000 });
  assert.equal(kalanlar([...l, geri], geri.createdAt).length, 33);
  assert.equal(kalanlar([...l, geri, { ...duzeldi }], duzeldi.createdAt).length, 34);
  const sonra = yedek(SIMDI + SAAT, ['a'], 1000, { order: 2002 });
  assert.ok(kalanlar([...l, geri, duzeldi, sonra], sonra.createdAt).filter((b) => b.createdAt <= SIMDI && b !== geri).length >= 17);
  // saati kaymis tek yedek sonrakilerin saklamasini durdurmaz: ondan onceki gun de zamanla seyrelir
  const once = Array.from({ length: 12 }, (_, i) => yedek(SIMDI - 41 * GUN - i * SAAT / 2, ['a'], 1000, { order: 100 - i }));
  const gunler = Array.from({ length: 40 }, (_, i) => yedek(SIMDI - (39 - i) * GUN, ['a'], 1000, { order: 300 + i }));
  assert.ok(kalanlar([...once, { ...ileri, order: 200 }, ...gunler], SIMDI).filter((b) => once.includes(b)).length <= 1);
  assert.equal(GAP_MAX_MS, 8 * GUN);
});

test('D-4: gelecek tarihli yedek varken degisiklik denetimi calisir, yeni yedek one gecer, baslatici yeniyi onerir', async (t) => {
  const { data, dir } = kur(t, 'd4');
  yaz(data, `sessions/${A}.json`, oturum(A, { name: 'ESKI HAL' }));
  const simdi = Date.now();
  const ileri = await createBackup({ dataDir: data, dir, now: simdi + 730 * GUN });
  for (let i = 0; i < 4; i++) assert.equal((await createBackup({ dataDir: data, dir, now: simdi + i })).reason, 'unchanged', String(i));
  yaz(data, `sessions/${A}.json`, oturum(A, { name: 'YENI HAL' }));
  const yeni = await createBackup({ dataDir: data, dir, now: simdi + 10 });
  assert.equal(yeni.made, true);
  for (let i = 0; i < 3; i++) assert.equal((await createBackup({ dataDir: data, dir, now: simdi + 20 + i })).reason, 'unchanged');
  assert.deepEqual((await listBackups(dir)).map((b) => b.name), [yeni.name, ileri.name]);
  assert.ok(manifest(yeni.file).order > manifest(ileri.file).order);
  sil(data);
  const sorular = [];
  const cikti = [];
  await geriYuklemeSor({ dataDir: data, dir, terminal: true, sor: async (q) => { sorular.push(q); return 'h'; }, out: (s) => cikti.push(s), err: (s) => cikti.push(s) });
  assert.match(cikti.join('\n'), /YENI HAL/);
  assert.doesNotMatch(cikti.join('\n'), /ESKI HAL/);
  // baska kaynagin gelecek tarihli yedegi bugun sayilir, kaynaklar kendi sirasini korur
  fs.writeFileSync(path.join(dir, 'baska.zip'), hamZip(yedekKayitlari([{ path: `sessions/${B}.json`, data: oturum(B) }], { source: 'baska', createdAt: simdi - GUN })));
  assert.deepEqual((await listBackups(dir, { now: simdi + 100 })).map((b) => b.name), [yeni.name, ileri.name, 'baska.zip']);
});

// ---------------------------------------------------------------- D-5 testler ve kaynak sirasi

test('D-5: npm test kullanicinin kalici NOMOS_BACKUP_DIR / NOMOS_DATA_DIR degiskenini test surecine gecirmez', (t) => {
  const { k } = kur(t, 'd5');
  const dir = path.join(k, 'kalici-yedek');
  const deneme = path.join(k, 'deneme.test.mjs');
  fs.writeFileSync(deneme, `
    import { test } from 'node:test';
    import { startServer } from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'index.js')).href)};
    test('sunucu', async () => {
      const s = await startServer({ port: 0, host: '127.0.0.1', quiet: true, dataDir: ${JSON.stringify(path.join(k, 'veri'))}, setupKey: '', backupIntervalMs: 0 });
      const r = await fetch('http://127.0.0.1:' + s.port + '/api/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'D', adminUsername: 'masa', adminPassword: 'deneme-sifre' }) });
      if (r.status !== 201) throw new Error('komite acilmadi ' + r.status);
      await s.close();
    });`);
  const komut = JSON.parse(oku('package.json')).scripts.test;
  assert.match(komut, /^node --import \.\/test\/ortam-temiz\.mjs --test /);
  const env = { ...process.env, NOMOS_BACKUP_DIR: dir, NOMOS_DATA_DIR: path.join(k, 'kalici-veri'), USERPROFILE: k, HOME: k, LOCALAPPDATA: k };
  delete env.NODE_TEST_CONTEXT;
  const kos = (args) => spawnSync(process.execPath, [...args, '--test', deneme], { cwd: ROOT, encoding: 'utf8', env, timeout: 60000 });
  const r = kos(['--import', './test/ortam-temiz.mjs']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.existsSync(dir), false, 'yedek klasoru olusmadi');
  // karsilastirma: koruma olmadan yazilir (deneme gercekten yedek alan bir sunucu)
  const r2 = kos([]);
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.ok(fs.readdirSync(dir).length >= 1);
});

async function kaynakKur(t) {
  const x = kur(t, 'kaynak');
  yaz(x.data, `sessions/${A}.json`, oturum(A, { name: 'BENIM' }));
  await createBackup({ dataDir: x.data, dir: x.dir, now: SIMDI - 5 * GUN });
  const baska = path.join(x.k, 'baska', 'data');
  yaz(baska, `sessions/${B}.json`, oturum(B, { name: 'BASKASI' }));
  await createBackup({ dataDir: baska, dir: x.dir, now: SIMDI - GUN });
  sil(x.data);
  const cikti = [];
  const ayar = (cevaplar, ek = {}) => ({ dataDir: x.data, dir: x.dir, terminal: true, sor: async () => cevaplar.shift() ?? '', out: (s) => cikti.push(s), err: (s) => cikti.push(s), ...ek });
  return { ...x, cikti, ayar };
}

test('D-5: baslatici once bu veri klasorunun yedegini onerir, baskasininkini soyleyerek; hayir denince nasil secilecegini yazar', async (t) => {
  const x = await kaynakKur(t);
  assert.equal(await geriYuklemeSor(x.ayar(['h'])), false);
  const m = x.cikti.join('\n');
  assert.match(m, /BENIM/);
  assert.doesNotMatch(m, /BASKASI|başka bir bilgisayarda/);
  assert.match(m, /Başka bir yedek seçmek için[\s\S]*To choose another backup/);
  // kendi yedegi bozuksa siradaki, kaynagi soylenerek onerilir
  x.cikti.length = 0;
  const f = (await listBackups(x.dir)).find((b) => b.committees[0].name === 'BENIM').file;
  const b = fs.readFileSync(f);
  b[70] ^= 0xff;
  fs.writeFileSync(f, b);
  assert.equal(await geriYuklemeSor(x.ayar(['e', 'h'])), false);
  assert.match(x.cikti.join('\n'), /BENIM[\s\S]*BASKASI[\s\S]*başka bir bilgisayarda[\s\S]*another computer/);
});

// ---------------------------------------------------------------- D-6, D-7 sessizlik

test('D-6: acik ve arsivli komite yok ama parcalar duruyorsa sormaz, yedegi iki dilli soyler', async (t) => {
  const { data, dir } = kur(t, 'd6');
  ornekVeri(data);
  await createBackup({ dataDir: data, dir, now: SIMDI });
  const ayar = (cikti, sorular) => ({ dataDir: data, dir, terminal: true, sor: async (q) => { sorular.push(q); return 'e'; }, out: (s) => cikti.push(s), err: (s) => cikti.push(s) });
  assert.equal(openCommittees(data), 2);
  let c = [];
  let s = [];
  assert.equal(await geriYuklemeSor(ayar(c, s)), false);
  assert.deepEqual([c, s], [[], []], 'komite varken tek satir yok');
  for (const d of ['sessions', 'archive', 'trash', '.lock']) sil(path.join(data, d));
  assert.deepEqual([openCommittees(data), hasCommittees(data)], [0, true]);
  const once = agac(data);
  c = []; s = [];
  assert.equal(await geriYuklemeSor(ayar(c, s)), false);
  assert.equal(s.length, 0, 'sorulmaz');
  assert.match(c.join('\n'), /24\.11\.2026 14:00 tarihli yedekte 2 komite var[\s\S]*Yedekten Geri Yükle[\s\S]*no open or archived committee/);
  assert.deepEqual(agac(data), once, 'hicbir sey degismez');
  // yalniz .bak kalmis komite aciktir (sunucu ondan acar)
  yaz(data, `sessions/${C}.json.bak`, oturum(C));
  assert.equal(openCommittees(data), 1);
});

test('D-7: geri yukleme iki yeniden adlandirmanin arasinda kesilmisse kenardaki klasor ve donus yolu soylenir', async (t) => {
  const { data, dir } = kur(t, 'd7');
  ornekVeri(data);
  const kenar = `${data}-onceki-2026-11-24 02-51-40`;
  fs.renameSync(data, kenar);
  fs.mkdirSync(`${data}-onceki-2026-11-25 00-00-00`); // komitesiz klasor anilmaz
  assert.deepEqual(asideFolders(data), [kenar]);
  for (const d of [dir, null]) {
    const c = [];
    assert.equal(await geriYuklemeSor({ dataDir: data, dir: d, terminal: true, sor: async () => 'h', out: (s) => c.push(s), err: (s) => c.push(s) }), false);
    const m = c.join('\n');
    assert.ok(m.includes(kenar), m);
    assert.match(m, /adını "data" yapın[\s\S]*rename that folder to "data"/);
  }
  const c = [];
  await main([], { env: { NOMOS_DATA_DIR: data, NOMOS_BACKUP_DIR: dir }, home: path.dirname(dir), terminal: true, sor: async () => '', out: (s) => c.push(s), err: (s) => c.push(s) });
  assert.ok(c.join('\n').includes(kenar), 'arac da soyler');
});

// ---------------------------------------------------------------- D-8, D-9, D-10

test('D-8: is parcacigi disaridan durursa gecici dosya kalmaz (sahte ve gercek is parcacigi)', async (t) => {
  const { data, dir } = kur(t, 'd8');
  yaz(data, `sessions/${A}.json`, oturum(A));
  fs.mkdirSync(dir, { recursive: true });
  const sahte = (o) => { fs.writeFileSync(path.join(o.dir, o.tmpName), 'yarim'); return { promise: Promise.reject(Object.assign(new Error('olu'), { code: 'NOMOS_WORKER' })), cancel() {} }; };
  const lb = createLocalBackup({ dataDir: data, policy: acik(dir), run: sahte, log: () => {}, warn: () => {} });
  assert.equal((await lb.backup()).reason, 'error');
  assert.deepEqual(fs.readdirSync(dir), []);
  for (let i = 0; i < 8; i++) yaz(data, `media/${A}/md_abcdefghijkl${10 + i}`, Buffer.alloc(16 * MB, i));
  let olen = 0;
  const oldur = (o) => {
    const j = runInWorker(o);
    const yokla = setInterval(() => { if (fs.existsSync(path.join(o.dir, o.tmpName))) { clearInterval(yokla); olen++; j.cancel(); } }, 2);
    j.promise.catch(() => {}).finally(() => clearInterval(yokla));
    return j;
  };
  const lb2 = createLocalBackup({ dataDir: data, policy: acik(dir), run: oldur, log: () => {}, warn: () => {} });
  for (let i = 0; i < 2; i++) assert.equal((await lb2.backup()).reason, 'error');
  assert.equal(olen, 2);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('D-9: degisiklik yokken son yedek diskte bozulduysa yenisi alinir ve uyarilir; saglamsa yazilmaz', async (t) => {
  const { data, dir } = kur(t, 'd9');
  ornekVeri(data);
  const ilk = await createBackup({ dataDir: data, dir, now: SIMDI });
  const saglam = await createBackup({ dataDir: data, dir, now: SIMDI + 1, verifyLatest: true });
  assert.deepEqual([saglam.made, saglam.verified], [false, true]);
  const b = fs.readFileSync(ilk.file);
  b[65] ^= 0xff; // ilk dosyanin icerigi
  fs.writeFileSync(ilk.file, b);
  assert.equal((await createBackup({ dataDir: data, dir, now: SIMDI + 2 })).reason, 'unchanged', 'her yoklamada okunmaz');
  const yeni = await createBackup({ dataDir: data, dir, now: SIMDI + 60e3, verifyLatest: true });
  assert.deepEqual([yeni.made, yeni.damagedLatest], [true, ilk.name]);
  await verifyBackup(yeni.file);
  assert.ok(fs.existsSync(ilk.file), 'bozuk dosya yerinde');
});

test('D-9: acilista ve gunde bir dogrulanir; tasimadan once ve kapanista degil; uyari bir gun durur', async (t) => {
  const { data, dir } = kur(t, 'd9b');
  const cagri = [];
  let saat = 1e12;
  let bozuk = '';
  const run = (o) => {
    cagri.push(o.verifyLatest);
    const latest = { name: 'x.zip', createdAt: o.now, counts: {}, unreadable: 0 };
    return { promise: Promise.resolve(bozuk ? { made: true, name: 'x.zip', counts: { open: 1, archived: 0 }, latest, damagedLatest: bozuk } : { made: false, reason: 'unchanged', latest, verified: !!o.verifyLatest }), cancel() {} };
  };
  const bildirim = [];
  const lb = createLocalBackup({ dataDir: data, policy: acik(dir), run, now: () => saat, tickMs: 0, log: () => {}, warn: () => {} });
  lb.onFailure((n) => bildirim.push(n));
  lb.start();
  await bekle(() => cagri.length === 1);
  await lb.backup({ verify: true });
  saat += RECHECK_MS - 1;
  await lb.backup({ verify: true });
  saat += 1;
  await lb.beforeMove();
  bozuk = 'Nomos 2026-11-24 14-30.zip';
  await lb.backup({ verify: true });
  assert.deepEqual(cagri, [true, false, false, false, true]);
  bozuk = '';
  assert.match(bildirim[0].message, /bozulmuş bulundu ve yenisi alındı/);
  assert.match(bildirim[0].messageEn, /damaged on the disk/);
  await lb.backup();
  assert.equal(lb.info().failure.reason.key, 'damaged', 'sonradan baglanan da gorsun');
  saat += RECHECK_MS;
  await lb.backup();
  assert.equal(lb.info().failure, null);
  await lb.final();
  assert.equal(cagri.at(-1), false);
});

test('D-10: ayni anda iki yazici birbirinin yedegini ezmez (ayni ve farkli kaynak; sabit bag yokken de)', async (t) => {
  for (const faults of [null, { link: () => hataVer('ENOTSUP') }]) {
    for (const ayni of [true, false]) {
      const { k, data, dir } = kur(t, 'd10');
      const data2 = ayni ? data : path.join(k, 'iki', 'data');
      yaz(data, `sessions/${A}.json`, oturum(A));
      yaz(data2, `sessions/${B}.json`, oturum(B));
      const adlar = new Set();
      for (let i = 0; i < 6; i++) {
        const [x, y] = await Promise.all([data, data2].map((d) => createBackup({ dataDir: d, dir, now: SIMDI + i, force: true, faults })));
        assert.notEqual(x.name, y.name);
        adlar.add(x.name).add(y.name);
      }
      const kalan = fs.readdirSync(dir);
      assert.equal(adlar.size, 12, `${!!faults} ${ayni}`);
      for (const n of kalan) { assert.ok(adlar.has(n), n); await verifyBackup(path.join(dir, n)); }
      assert.equal(kalan.length, 12);
    }
  }
});

// ---------------------------------------------------------------- D-11, D-12

test('D-11: jeton ozetleri .bak, -eski- ve .bozuk- dosyalarindan da cikar; baska hicbir sey degismez', async (t) => {
  const { data, dir } = kur(t, 'd11');
  const jeton = (x) => [{ hash: `JETON${x}`, profileId: 'p1', createdAt: 1 }, { hash: `JETON${x}2`, profileId: 'p1', createdAt: 2 }];
  yaz(data, `sessions/${A}.json`, oturum(A, { tokens: jeton('ana') }));
  yaz(data, `sessions/${A}.json.bak`, oturum(A, { tokens: jeton('bak'), name: 'Öğe' }));
  yaz(data, `archive/${B}/${B}.json`, oturum(B, { tokens: jeton('arsiv') }));
  yaz(data, `archive/${B}/${B}.json-eski-2026-11-08T10-15-30-123Z`, oturum(B, { tokens: jeton('eski') }));
  const tam = oturum(C, { tokens: jeton('bozuk'), name: 'Öğe' });
  yaz(data, `sessions/${C}.json.bozuk-2026-11-08T10-15-30-123Z`, `${tam}<<bozuk`);
  yaz(data, `sessions/${C}.json`, `{"id":"${C}","tokens":[{"hash":"JETONyarim","profileId":"p1","crea`);
  const r = await createBackup({ dataDir: data, dir });
  const z = zipOku(fs.readFileSync(r.file));
  assert.ok(!Object.values(z).map((e) => e.data.toString('latin1')).join('\n').includes('JETON'));
  assert.deepEqual(JSON.parse(z[`veri/sessions/${A}.json.bak`].data), { ...JSON.parse(oturum(A, { name: 'Öğe' })), tokens: [] });
  assert.equal(z[`veri/sessions/${C}.json.bozuk-2026-11-08T10-15-30-123Z`].data.toString('utf8'), `${oturum(C, { tokens: [], name: 'Öğe' })}<<bozuk`);
  assert.equal(z[`veri/sessions/${C}.json`].data.toString(), `{"id":"${C}","tokens":[`);
  assert.ok(z[`veri/sessions/${A}.json.bak`].data.toString().includes('scrypt$OZET'), 'sifre ozeti kalir');
  assert.equal(r.counts.damaged, 1, 'bozuk sayisi yalniz ana dosyalar');
  await verifyBackup(r.file);
});

test('D-12: yedekteki adlardaki kontrol ve yon karakterleri ekrana gitmez (liste, secim, baslatici, hata)', async (t) => {
  const { data, dir, k } = kur(t, 'd12');
  fs.mkdirSync(dir, { recursive: true });
  const kotu = `${ESC}[2J${ESC}]0;baslik${String.fromCharCode(7)}${String.fromCharCode(0x202e)}${String.fromCharCode(0x9b)}Komite\r\nsahte satir`;
  fs.writeFileSync(path.join(dir, 'a.zip'), hamZip(yedekKayitlari([{ path: `sessions/${A}.json`, data: oturum(A) }], {
    manifest: (m) => ({ ...m, committees: [{ id: `${ESC}id`, where: 'sessions', name: kotu }] }),
  })));
  fs.writeFileSync(path.join(dir, 'b.zip'), hamZip(yedekKayitlari([{ path: `sessions/${A}.json`, data: oturum(A) }], { createdAt: 500, manifest: (m) => ({ ...m, version: `${ESC}[2J` }) })));
  const c = [];
  const opt = { env: { NOMOS_DATA_DIR: data, NOMOS_BACKUP_DIR: dir }, home: k, terminal: true, sor: async () => '1', out: (s) => c.push(s), err: (s) => c.push(s) };
  await main(['liste'], opt);
  await main([], { ...opt, sor: async () => '' });
  await main(['geri-yukle', '2'], opt);
  await geriYuklemeSor({ dataDir: data, dir, terminal: true, sor: async () => 'h', out: (s) => c.push(s), err: (s) => c.push(s) });
  const m = c.join('\n');
  assert.ok(m.includes('Komitesahte satir'), m);
  for (const n of [27, 7, 0x202e, 0x9b, 13]) assert.ok(!m.includes(String.fromCharCode(n)), String(n));
  assert.equal(temiz(`a${ESC}b${String.fromCharCode(0x200b)}ğ`), 'abğ');
});

// ---------------------------------------------------------------- U-1 paket

test('U-1: kenara alinan veri klasoru, baska adli veri klasoru ve adi degismis yedek pakete girmez', async (t) => {
  const { k } = kur(t, 'u1');
  const kok = path.join(k, 'proje');
  yaz(kok, 'package.json', '{"version":"1.0.0"}');
  yaz(kok, 'server/index.js', 'x');
  yaz(kok, 'ornekler/ornek.json', '{}');
  yaz(kok, 'sessions-notu.txt', 'x');
  const veri = path.join(kok, 'data');
  ornekVeri(veri);
  const r = await createBackup({ dataDir: veri, dir: path.join(k, 'yedek') });
  const g = await restoreBackup({ file: r.file, dataDir: veri, moveAside: true });
  assert.ok(path.basename(g.aside).startsWith('data-onceki-'));
  ornekVeri(path.join(kok, 'veriler', 'benim'));
  fs.mkdirSync(path.join(kok, 'belge'));
  fs.copyFileSync(r.file, path.join(kok, 'belge', 'son yedek.zip'));
  fs.copyFileSync(r.file, path.join(kok, 'konferans.bak'));
  yaz(kok, 'belge/baska.zip', hamZip([{ ad: 'a.txt', data: 'x' }]));
  yaz(kok, 'data-onceki-2026-11-24 02-52-40/kurulum-anahtari.txt', 'GIZLI');
  const atlanan = [];
  assert.deepEqual(paketDosyalari(kok, atlanan), ['belge/baska.zip', 'ornekler/ornek.json', 'package.json', 'server/index.js', 'sessions-notu.txt']);
  assert.deepEqual(atlanan, ['belge/son yedek.zip', 'konferans.bak', 'veriler/benim/']);
  const p = paketle({ root: kok, outDir: path.join(k, 'cikti') });
  assert.deepEqual(p.atlanan, atlanan);
  const ham = fs.readFileSync(p.file).toString('latin1');
  for (const s of ['kurulum-anahtari', 'onceki', A]) assert.ok(!ham.includes(s), s);
  assert.equal(haricMi('data-onceki-2026-11-24 02-52-40/sessions/s_a.json'), true);
  assert.equal(haricMi('docs/onceki-surum.md'), false);
  // bu deponun kendisinde yanlis alarm yok
  assert.deepEqual([veriKlasoruMu(path.join(ROOT, 'server')), veriKlasoruMu(path.join(ROOT, 'public')), yedekDosyasiMi(path.join(ROOT, 'package.json'))], [false, false, false]);
  const kendi = [];
  const dosyalar = paketDosyalari(ROOT, kendi);
  assert.deepEqual(kendi, []);
  assert.ok(dosyalar.includes('tools/yedek.mjs') && dosyalar.includes('test/ortam-temiz.mjs'));
  // v34: seri basarim asamasinin alt klasoru da pakette (zip'i alan iki asamali takimi kosar)
  assert.ok(dosyalar.includes('test/basarim/olcum.js') && dosyalar.includes('test/basarim/v29-il-aktar-basarim.test.js'));
});

test('U-1: depo ve Docker baglami kenara alinan ve gecici klasorleri tutmaz', () => {
  for (const s of ['*-onceki-20*', '.geri-yukleniyor-*', '.tasiniyor-*']) assert.ok(oku('.dockerignore').split('\n').includes(s), s);
  if (!fs.existsSync(path.join(ROOT, '.git'))) return;
  const git = (p) => spawnSync('git', ['check-ignore', '-q', p], { cwd: ROOT }).status;
  for (const p of ['data-onceki-2026-11-24 02-52-40/kurulum-anahtari.txt', '.geri-yukleniyor-data-1-ab/x', '.tasiniyor-data-1/x']) assert.equal(git(p), 0, p);
  assert.equal(git('server/index.js'), 1);
});

// ---------------------------------------------------------------- arac

function arac(x, { terminal = false, cevaplar = [], env = {}, now = 0 } = {}) {
  const out = [];
  const sorular = [];
  const opt = {
    env: { NOMOS_DATA_DIR: x.data, NOMOS_BACKUP_DIR: x.dir, ...env }, home: path.join(x.k, 'ev'), terminal, now, legacyDir: path.join(x.k, 'proje', 'data'),
    sor: async (q) => { sorular.push(q); return cevaplar.length ? cevaplar.shift() : ''; }, out: (s) => out.push(s), err: (s) => out.push(s),
  };
  return { out, sorular, metin: () => out.join('\n'), kos: (...argv) => main(argv, opt) };
}
const goruntu = (kok) => agac(kok).map((r) => [r, fs.statSync(path.join(kok, ...r.split('/'))).mtimeMs]);

test('U-2: --dry-run hicbir sey yazmaz (simdi, geri-yukle, secim, bos klasor); bilinmeyen bayrak ve fazla arguman 2 ile reddedilir', async (t) => {
  const x = kur(t, 'u2');
  ornekVeri(x.data);
  await createBackup({ dataDir: x.data, dir: x.dir, now: SIMDI });
  const once = goruntu(x.k);
  for (const argv of [['geri-yukle', '1', '--dry-run'], ['geri-yukle', '1', '--dry-run', '--onayla'], ['--dry-run'], ['simdi', '--dry-run'], ['liste', '--dry-run']]) {
    const a = arac(x, { terminal: true, cevaplar: ['1'] });
    assert.equal(await a.kos(...argv), CIKIS.tamam, argv.join(' '));
    if (argv[0] !== 'liste') assert.match(a.metin(), /Deneme kipi: hiçbir şey yazılmadı[\s\S]*Dry run: nothing was written/, argv.join(' '));
    assert.deepEqual(goruntu(x.k), once, argv.join(' '));
  }
  const g = arac(x);
  await g.kos('geri-yukle', '1', '--dry-run');
  assert.match(g.metin(), /Geri yüklenecek: 24\.11\.2026 14:00 yedeği, 2 komite[\s\S]*"-onceki-"[\s\S]*Yedek sağlam: 13 dosya/);
  const s = arac(x);
  await s.kos('simdi', '--dry-run');
  assert.match(s.metin(), /Yedeklenecek: 2 komite/);
  for (const argv of [['geri-yukle', '1', '--onyala'], ['simdi', '--zorla'], ['liste', 'fazla'], ['geri-yukle', '1', 'fazla'], ['simdi', '1']]) {
    assert.equal(await arac(x).kos(...argv), CIKIS.kullanim, argv.join(' '));
  }
  const y = kur(t, 'u2b');
  assert.equal(await arac(y, { terminal: true }).kos('--dry-run'), CIKIS.hata);
  assert.equal(fs.existsSync(y.dir), false);
  assert.deepEqual(goruntu(x.k), once);
  // baslatici uzerinden de (cift tiklanan Unix dosyalari): gercek surec
  const r = spawnSync(process.execPath, ['tools/baslat.mjs', '--geri-yukle', 'geri-yukle', '1', '--dry-run', '--onayla'], {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, NOMOS_DATA_DIR: x.data, NOMOS_BACKUP_DIR: x.dir, USERPROFILE: x.k, HOME: x.k, LOCALAPPDATA: x.k }, timeout: 60000,
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(goruntu(x.k), once);
});

test('U-3: peekDataHome baslaticinin kullanacagi klasoru yazmadan soyler', (t) => {
  const { k } = kur(t, 'u3');
  const eski = path.join(k, 'proje', 'data');
  const yeni = path.join(k, 'yerel', 'data');
  const bak = () => peekDataHome({ legacyDir: eski, targetDir: yeni });
  assert.deepEqual(bak(), { dir: yeni, pending: false, old: null });
  assert.deepEqual(peekDataHome({ legacyDir: eski, targetDir: null }), { dir: eski, pending: false, old: null });
  yaz(eski, 'icon-cache/a.png', 'x');
  assert.deepEqual(bak(), { dir: yeni, pending: false, old: null }, 'yalniz onbellek');
  const f = yaz(eski, `sessions/${A}.json`, oturum(A));
  fs.utimesSync(f, new Date(SIMDI), new Date(SIMDI));
  assert.deepEqual(bak(), { dir: eski, pending: true, old: { dir: eski, newestAt: SIMDI, moved: false } });
  yaz(eski, MOVED_MARKER, JSON.stringify({ to: yeni, at: SIMDI }));
  assert.deepEqual(bak(), { dir: yeni, pending: false, old: { dir: eski, newestAt: SIMDI, moved: true } });
  fs.rmSync(path.join(eski, MOVED_MARKER));
  yaz(yeni, `sessions/${B}.json`, oturum(B));
  assert.deepEqual([bak().dir, bak().pending], [yeni, false], 'yeni yerde komite var');
  sil(yeni);
  // cozulemeyen giris: tasima duser, sunucu eski klasorle calisir
  fs.symlinkSync(path.join(k, 'yok'), path.join(eski, 'bag'), 'junction');
  t.after(() => { try { fs.unlinkSync(path.join(eski, 'bag')); } catch { try { fs.rmdirSync(path.join(eski, 'bag')); } catch { /* yok */ } } });
  sil(path.join(eski, 'icon-cache'));
  sil(path.join(eski, 'sessions'));
  yaz(eski, `trash/${A}-x/${A}.json`, '{}');
  assert.deepEqual([bak().dir, bak().pending], [eski, true]);
  yaz(yeni, `sessions/${B}.json`, oturum(B));
  assert.deepEqual([bak().dir, bak().pending], [yeni, false]);
  assert.equal(fs.existsSync(path.join(eski, '.lock')), false, 'kilit ya da isaret yazmaz');
});

test('U-3: tasinmamis eski klasor varken sorulmaz ve arac o klasoru kullanir; tasinmis eskide komite varsa soru bunu ve zamanini soyler', async (t) => {
  const x = kur(t, 'u3b');
  const ev = path.join(x.k, 'ev');
  const eski = path.join(x.k, 'proje', 'data');
  const env = process.platform === 'win32' ? { LOCALAPPDATA: path.join(x.k, 'yerel') } : { XDG_DATA_HOME: path.join(x.k, 'yerel') };
  const f = yaz(eski, `sessions/${A}.json`, oturum(A, { name: 'ESKI KLASOR' }));
  fs.utimesSync(f, new Date(SIMDI), new Date(SIMDI));
  const ayar = yedekAyari({ env: { ...env, NOMOS_BACKUP_DIR: x.dir }, home: ev, legacyDir: eski });
  assert.deepEqual([ayar.dataDir, ayar.pending], [eski, true]);
  await createBackup({ dataDir: eski, dir: x.dir, now: SIMDI });
  const c = [];
  const s = [];
  const opt = { dir: x.dir, terminal: true, sor: async (q) => { s.push(q); return 'h'; }, out: (m) => c.push(m), err: (m) => c.push(m) };
  // eski klasor okunamiyorsa (hasCommittees bos gorse de) sorulmaz
  assert.equal(await geriYuklemeSor({ ...opt, dataDir: path.join(x.k, 'bos'), pending: true }), false);
  assert.deepEqual([s.length, c.length], [0, 0]);
  const a = arac(x, { env: { NOMOS_DATA_DIR: '', ...env } });
  yaz(eski, `sessions/${B}.json`, oturum(B));
  assert.equal(await main(['simdi'], { env: { ...env, NOMOS_BACKUP_DIR: x.dir }, home: ev, legacyDir: eski, out: (m) => a.out.push(m), err: (m) => a.out.push(m) }), CIKIS.tamam);
  assert.match(a.metin(), /\(2 komite/);
  assert.ok(a.metin().includes(eski));
  // tasinmis: bayat kopya soruda
  yaz(eski, MOVED_MARKER, JSON.stringify({ at: SIMDI }));
  const ayar2 = yedekAyari({ env: { ...env, NOMOS_BACKUP_DIR: x.dir }, home: ev, legacyDir: eski });
  assert.equal(ayar2.pending, false);
  assert.equal(await geriYuklemeSor({ ...opt, dataDir: ayar2.dataDir, pending: ayar2.pending, eski: { ...ayar2.eski, newestAt: SIMDI } }), false);
  const m = c.join('\n');
  assert.equal(s.length, 1);
  assert.match(m, /eski proje klasöründe 24\.11\.2026 14:00 tarihinde[\s\S]*old project folder also has committees/);
  assert.ok(m.includes(eski));
  assert.doesNotMatch(m, /Bu bilgisayarda hiç komite yok/);
});

test('U-4: secimde son 10 yedek, "hepsi" ile tumu; onay tarih, sayi ve adlari yazar; yanlis numarada bir kez daha sorulur', async (t) => {
  const x = kur(t, 'u4');
  fs.mkdirSync(x.dir, { recursive: true });
  for (let i = 0; i < 23; i++) {
    fs.writeFileSync(path.join(x.dir, `${i}.zip`), hamZip(yedekKayitlari([{ path: `sessions/${A}.json`, data: oturum(A) }], {
      createdAt: SIMDI - i * 60e3, manifest: (m) => ({ ...m, committees: [{ id: A, where: 'sessions', name: `Ad ${i}` }] }),
    })));
  }
  const satirlar = (a) => a.metin().split('\n').filter((s) => /^ {2}\d+\. /.test(s)).map((s) => Number(s.trim().split('.')[0]));
  const a = arac(x, { terminal: true, cevaplar: ['99', '1', 'h'] });
  assert.equal(await a.kos(), CIKIS.vazgecildi);
  assert.deepEqual(satirlar(a), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(LISTE_KISA, 10);
  assert.match(a.metin(), /ve 13 eski yedek daha[\s\S]*13 older backup/);
  assert.match(a.metin(), /böyle bir numara yok: 99[\s\S]*no such number/);
  assert.equal(a.sorular.length, 3);
  assert.match(a.metin(), /Geri yüklenecek: 24\.11\.2026 14:00 yedeği, 1 komite \(0\.zip\)\n {2}To be restored: backup of 24\.11\.2026 14:00, 1 committee\(s\) \(0\.zip\)\n {5}Ad 0/);
  const iki = arac(x, { terminal: true, cevaplar: ['99', 'abc', '1'] });
  assert.equal(await iki.kos(), CIKIS.vazgecildi, 'iki kez yanlis: biter');
  assert.equal(iki.sorular.length, 2);
  const h = arac(x, { terminal: true, cevaplar: ['hepsi', '23', 'e'] });
  assert.equal(await h.kos(), CIKIS.tamam);
  assert.deepEqual(satirlar(h).slice(10), Array.from({ length: 23 }, (_, i) => 23 - i), 'en yenisi sorunun hemen ustunde');
  assert.match(h.metin(), /Ad 22/);
  // az yedekte "hepsi" onerilmez
  for (let i = 5; i < 23; i++) fs.unlinkSync(path.join(x.dir, `${i}.zip`));
  sil(x.data);
  const az = arac(x, { terminal: true, cevaplar: [''] });
  await az.kos();
  assert.doesNotMatch(az.metin(), /hepsi/);
  // Ctrl+C aracta vazgecmedir
  assert.equal(await arac(x, { terminal: true, cevaplar: [IPTAL] }).kos(), CIKIS.vazgecildi);
  assert.equal(await arac(x, { terminal: true, cevaplar: ['1', IPTAL] }).kos(), CIKIS.vazgecildi);
  assert.equal(fs.existsSync(x.data), false);
});

// Sahte terminal: readline'in tus okudugu akis
function sahteTerminal() {
  const input = new PassThrough();
  const output = new PassThrough();
  input.isTTY = true;
  output.isTTY = true;
  input.setRawMode = () => input;
  output.columns = 80;
  output.resume();
  return { input, output };
}

test('U-5: soruda Ctrl+C "hayir" degil: baslatici hicbir seye dokunmadan cikar; Enter ve Ctrl+D bos cevap', async (t) => {
  for (const [yazilan, beklenen] of [['\x03', IPTAL], ['e\r', 'e'], ['\r', ''], ['\x04', '']]) {
    const tty = sahteTerminal();
    const p = terminalSor('? ', tty);
    setTimeout(() => tty.input.write(yazilan), 20);
    assert.equal(await p, beklenen, JSON.stringify(yazilan));
  }
  assert.equal(await terminalSor('? ', { input: new PassThrough(), output: new PassThrough() }), '');
  const x = await kaynakKur(t);
  const once = agac(x.k);
  assert.equal(await geriYuklemeSor(x.ayar([IPTAL])), IPTAL);
  assert.deepEqual(agac(x.k), once);
  const src = oku('tools/baslat.mjs');
  const i = src.indexOf('if (cevap === IPTAL) {');
  assert.ok(i > 0 && i < src.indexOf('home = prepareDataHome()'));
  assert.match(src.slice(i, i + 400), /site was not started[\s\S]*process\.exit\(0\)/);
});

test('U-6: sunucu rehberi iki kurulum icin tam satirlari verir (compose birimi, systemd ReadWritePaths, hedefli chown)', () => {
  const y = oku('docs/YAYIN.md');
  for (const s of ['compose.override.yaml', 'NOMOS_BACKUP_DIR: /yedek', '/srv/nomos-yedek:/yedek', '-o 1000 -g 1000 /srv/nomos-yedek', 'ReadWritePaths=/var/backups/zorby-map',
    'Environment=NOMOS_BACKUP_DIR=/var/backups/zorby-map', 'chown -R 1000:1000 "$V"', 'chown -R nomos:nomos /var/lib/zorby-map']) assert.ok(y.includes(s), s);
  assert.ok(!y.includes('eski hâline getirin (`chown'), 'hedefsiz chown');
  // rehberin dayandigi dosyalar: degisirse rehber de degissin
  assert.match(oku('deploy/zorby-map.service'), /ProtectSystem=strict[\s\S]*/);
  assert.match(oku('deploy/zorby-map.service'), /User=nomos/);
  assert.match(oku('deploy/compose.yaml'), /nomos-data:\/data/);
});

test('U-7: yedek zip\'i tek arguman olarak verilince geri yukler (terminalde onayla); bos listede klasor olusur', async (t) => {
  const x = kur(t, 'u7');
  ornekVeri(x.data);
  const r = await createBackup({ dataDir: x.data, dir: path.join(x.k, 'indirilen'), now: SIMDI });
  sil(x.data);
  const bos = arac(x, { terminal: true });
  assert.equal(await bos.kos(), CIKIS.hata);
  assert.ok(fs.statSync(x.dir).isDirectory());
  assert.ok(bos.metin().includes(`Bu klasörde yedek yok: ${x.dir}`));
  const hayir = arac(x, { terminal: true, cevaplar: ['h'] });
  assert.equal(await hayir.kos(r.file), CIKIS.vazgecildi);
  assert.match(hayir.metin(), /Geri yüklenecek: 24\.11\.2026 14:00 yedeği, 2 komite/);
  assert.equal(fs.existsSync(x.data), false);
  assert.equal(await arac(x, { terminal: true, cevaplar: ['e'] }).kos(r.file), CIKIS.tamam);
  assert.ok(fs.existsSync(path.join(x.data, 'sessions', `${A}.json`)));
  // dolu klasorde onaysiz dokunmaz
  assert.equal(await arac(x).kos(r.file), CIKIS.vazgecildi);
  assert.equal(await arac(x).kos(path.join(x.k, 'yok.zip')), CIKIS.kullanim);
  if (process.platform === 'win32') {
    const b = spawnSync('cmd', ['/d', '/s', '/c', `""${path.join(ROOT, 'Nomos Yedekten Geri Yükle.bat')}" "${r.file}" --dry-run < nul"`], {
      encoding: 'utf8', windowsVerbatimArguments: true, env: { ...process.env, NOMOS_DATA_DIR: x.data, NOMOS_BACKUP_DIR: x.dir, USERPROFILE: x.k, LOCALAPPDATA: x.k }, timeout: 60000,
    });
    assert.match(b.stdout, /Geri yüklenecek: 24\.11\.2026 14:00[\s\S]*Deneme kipi/, b.stdout + b.stderr);
  }
});

test('U-8: BENİ OKU yonleri, Linux ve Mac yolu, -onceki- donusu; Unix betigi geri yuklemede dogru dosyayi soyler', () => {
  const beniPath = path.join(ROOT, 'BENİ OKU.txt');
  if (fs.existsSync(beniPath)) {
    const b = oku('BENİ OKU.txt');
    const [tr, en] = b.split('\nEnglish\n');
    assert.ok(tr.indexOf('\nYEDEKLER\n') < tr.indexOf('(yukarıda YEDEKLER)'));
    assert.ok(en.indexOf('\nBACKUPS\n') < en.indexOf('(see BACKUPS above)'));
    assert.doesNotMatch(b, /aşağıda YEDEKLER|BACKUPS below|Linux \.sh\)/);
    for (const x of [tr, en]) {
      assert.ok(x.includes('sh "Nomos Yedekten Geri Yükle.sh"'));
      assert.match(x, /data-onceki-2026-11-24 15-00-01/);
    }
    assert.match(tr, /Git > Klasöre Git[\s\S]*klasörün adını "data" yapın/);
    assert.match(en, /Go > Go to Folder[\s\S]*set aside to "data"/);
  }
  const manual = oku('docs/tr/KILAVUZ.md') + '\n' + oku('docs/en/MANUAL.md');
  assert.match(manual, /kenardakinin adını `data` yapın[\s\S]*rename the one set aside to\s+`data`/);
  const sh = oku('tools/baslat-unix.sh');
  assert.match(sh, /--geri-yukle "\*\) SONRA_TR="yedekten geri yükleme"; SONRA_EN="restoring a backup"; DOSYA="Nomos Yedekten Geri Yükle"/);
  assert.doesNotMatch(sh, /Nomos yine de açılıyor|Nomos is starting anyway|bu dosyaya yeniden çift/);
});

// ---------------------------------------------------------------- U-9, U-10

test('U-9: kullanici adi nextcloud/dropbox/mega olan ev esitlenen sayilmaz; Drive\'ım, MEGA sayilir', () => {
  for (const [home, plat, beklenen] of [
    ['C:\\Users\\nextcloud', 'win32', 'C:\\Users\\nextcloud\\Nomos Yedekleri'], ['C:\\Users\\Dropbox', 'win32', 'C:\\Users\\Dropbox\\Nomos Yedekleri'],
    ['/home/nextcloud', 'linux', '/home/nextcloud/zorby-map-yedekler'], ['/Users/mega', 'darwin', '/Users/mega/Nomos Yedekleri'],
  ]) assert.equal(defaultBackupDir({}, plat, home), beklenen);
  for (const [p, plat, home] of [["G:\\Drive'ım\\x", 'win32', ''], ['C:\\Users\\a\\MEGA\\x', 'win32', 'C:\\Users\\a'], ['C:\\Users\\a\\Dropbox', 'win32', 'C:\\Users\\a'],
    ['D:\\Dropbox\\x', 'win32', 'D:\\Dropbox'], ['/mnt/Dropbox/ev/x', 'linux', '/mnt/Dropbox/ev'], ['/home/nextcloud/Dropbox/x', 'linux', '/home/nextcloud'], ['/home/dropbox/x', 'linux', '/home/baska']]) {
    assert.equal(isSyncedPath(p, {}, plat, home), true, p);
  }
  assert.equal(isSyncedPath('C:\\Users\\OneDrive\\x', { OneDrive: 'C:\\Users\\OneDrive' }, 'win32', 'C:\\Users\\OneDrive'), true, 'ortam degiskeni kullanici adindan once gelir');
});

test('U-9: yer bulunamadi metni ayar hatasindan ayri; son care yerinde uyari var', () => {
  const r = resolveLocalBackup({ dataDir: '/veri', env: { LOCALAPPDATA: 'C:\\Users\\x\\OneDrive\\L', OneDrive: 'C:\\Users\\x\\OneDrive' }, platform: 'win32', home: 'C:\\Users\\x\\OneDrive' });
  assert.deepEqual([r.enabled, r.reason], [false, 'no-place']);
  if (process.platform !== 'win32') {
    const s = resolveLocalBackup({ dataDir: '/veri', env: {}, platform: 'linux', home: '/mnt/Dropbox/nomos-v23-yok' });
    assert.match(s.notes[0][0], /NOMOS_BACKUP_DIR/);
    assert.match(s.notes[0][1], /synced/);
  }
  const src = oku('public/js/main-topbar.js');
  const govde = /export function localBackupLines\(b\) \{[\s\S]*?\n\}/.exec(src)[0].replace('export ', '');
  const yap = (dil) => new Function('t', 'savedWhen', `${govde}; return localBackupLines;`)((tr, en, v) => Object.entries(v || {}).reduce((m, [kk, d]) => m.replace(`{${kk}}`, d), dil === 'en' ? en : tr), () => '14:30');
  for (const [dil, yer, ayar, eksik, bozuk] of [['tr', /yerel bir klasör bulunamadı/, /ayarı geçersiz/, /İkinci yedek eksik: disk\. Okunabilen/, /^İkinci yedek: disk\.$/],
    ['en', /no local folder/, /setting is invalid/, /incomplete: disk\. Everything/, /^Second backup: disk\.$/]]) {
    const f = yap(dil);
    assert.match(f({ enabled: false, misconfigured: true, noPlace: true })[0].text, yer);
    assert.match(f({ enabled: false, misconfigured: true })[0].text, ayar);
    const hata = (kind) => f({ enabled: true, local: true, lastAt: 1, failed: { error: 'disk', errorEn: 'disk', kind } })[0];
    assert.match(hata('partial').text, eksik);
    assert.match(hata('damaged').text, bozuk);
    assert.match(hata('failed').text, /alınamıyor|cannot be taken/);
    assert.equal(hata('partial').warn, true);
  }
  const routes = oku('server/routes.js');
  assert.match(routes, /i\.reason === 'no-place' \? \{ noPlace: true \} : \{\}/);
  assert.match(routes, /kind: \['partial', 'damaged'\]\.includes\(i\.failure\.reason\.key\) \? i\.failure\.reason\.key : 'failed'/);
  for (const c of ['NOMOS_PARTIAL', 'NOMOS_DAMAGED', 'NOMOS_SOURCE', 'NOMOS_MOVING']) {
    const n = failureNotice(reasonOf(c));
    assert.ok(reasonOf(c).key !== 'other' && n.message && n.messageEn && n.message !== n.messageEn && n.code === 'localBackupFailed', c);
  }
});

test('U-10: deneme kipi kapali nedenini ve uyariyi yazar', (t) => {
  const { k, data } = kur(t, 'u10');
  const kos = (dir) => spawnSync(process.execPath, ['tools/baslat.mjs', '--dry-run'], {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, NOMOS_DATA_DIR: data, NOMOS_BACKUP_DIR: dir, NOMOS_NO_TUNNEL: '1', USERPROFILE: k, HOME: k, LOCALAPPDATA: k }, timeout: 60000,
  }).stdout;
  assert.match(kos(path.join(data, 'yedek')), /kapalı \/ off \(veri klasörüyle iç içe \/ nested with the data folder\)[\s\S]*iç içe, ikinci yedek alınmıyor[\s\S]*Warning/);
  assert.match(kos('goreli'), /kapalı \/ off \(NOMOS_BACKUP_DIR\)[\s\S]*tam yol olmalı/);
  assert.ok(kos(path.join(k, 'yedek')).includes(`Backup folder: ${path.join(k, 'yedek')}`));
  assert.deepEqual(fs.readdirSync(k), []);
  assert.match(offLine('no-place'), /yerel klasör bulunamadı/);
  assert.match(offLine('explicit-data'), /NOMOS_DATA_DIR/);
  assert.equal(offLine(''), '  Yedek klasörü / Backup folder: kapalı / off');
});

test('U-10: klasorde yalniz baska kaynaklarin yedegi varsa pencere satiri bunu soyler', async (t) => {
  const { k, data, dir } = kur(t, 'u10b');
  const baska = path.join(k, 'baska');
  yaz(baska, `sessions/${A}.json`, oturum(A));
  for (let i = 0; i < 3; i++) await createBackup({ dataDir: baska, dir, now: SIMDI + i * 60e3, force: true });
  const lb = createLocalBackup({ dataDir: data, policy: acik(dir), log: () => {}, warn: () => {} });
  await lb.ready;
  assert.equal(folderLine(lb), `  Yedek klasörü / Backup folder: ${dir} (bu kurulumun yedeği henüz yok, klasörde 3 yedek var / no backup of this installation yet, 3 backup(s) in the folder)`);
  yaz(data, `sessions/${B}.json`, oturum(B));
  await createBackup({ dataDir: data, dir, now: SIMDI });
  const lb2 = createLocalBackup({ dataDir: data, policy: acik(dir), log: () => {}, warn: () => {} });
  await lb2.ready;
  assert.match(folderLine(lb2), /son yedek \/ last backup: 24\.11\.2026 14:00\)$/);
  assert.ok(os.tmpdir());
});
