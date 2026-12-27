// SPEC-v23 duzeltme 2. gecis (V-1 ... V-4): buyuk JSON dosyalari, saklama tabani, zip bombasi siniri, paket. Kurgusal Model
// BM kriz haritasi; zararsiz egitim yazilimi. Butun klasorler gecici; gercek ev klasorune ve kullanicinin verisine dokunulmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { createBackup, verifyBackup, listBackups, backupsToDelete, backupFileName, DATA_DIRS, KEEP_LAST, TOTAL_MAX_BYTES } from '../../server/local-backup-core.js';
import { restoreBackup } from '../../server/local-backup-restore.js';
import { acquireDataLock, LOCK_FILE } from '../../server/lock.js';
import { createZipWriter, openZip, pumpZipEntry, readZipEntry, ZipError, ZIP_BUFFER_MAX } from '../../server/zip.js';
import { main, geriYuklemeSor, CIKIS } from '../../tools/yedek/yedek.mjs';
import { paketDosyalari, veriKlasoruMu } from '../../tools/uretim/paketle.mjs';
import { tmpDir, sil, yaz, ornekVeri, oturum, zipOku, hamZip, yedekKayitlari, sha, A, B, C, MED } from '../yardimcilar/v23-ortak.js';

const SAAT = 3600e3;
const GUN = 24 * SAAT;
const MB = 1024 * 1024;
const SIMDI = new Date(2026, 10, 24, 14, 0, 0).getTime();
const kur = (t, ad) => {
  const k = tmpDir(ad);
  t.after(() => sil(k));
  return { k, data: path.join(k, 'NomosMap', 'data'), dir: path.join(k, 'yedek') };
};

// Sikistirilabilir ama bos olmayan buyuk JSON (gercek komite gibi: 2-5 kat kuculur)
function buyukJson(id, mb) {
  const items = [];
  for (let n = 0; n < mb * MB;) {
    const s = { id: `it_${items.length}`, name: `Birlik ${items.length}`, note: `${crypto.randomBytes(64).toString('hex')} ${'kıyı savunması '.repeat(30)}` };
    items.push(s);
    n += Buffer.byteLength(JSON.stringify(s)) + 1;
  }
  return JSON.stringify({ id, name: `Komite ${id}`, savedAt: 1, items, tokens: [] });
}

// ---------------------------------------------------------------- V-1 32 MB ustu sikistirilmis kayit

test('V-1: 32 MB ustu JSON dosyalari (oturum, gecmis, kayit noktasi) yedegi durdurmaz; yedek ve geri yukleme birebir', async (t) => {
  const { data, dir } = kur(t, 'v1');
  const buyuk = buyukJson(A, 34);
  assert.ok(Buffer.byteLength(buyuk) > ZIP_BUFFER_MAX);
  const dosyalar = {
    [`history/${A}.json`]: JSON.stringify({ v: 1, tabs: [buyuk.slice(0, 33 * MB)] }),
    [`sessions/${A}.json`]: buyuk,
    [`sessions/${B}.json`]: oturum(B, { tokens: [] }),
    [`snapshots/${A}/n_round00001.json`]: buyuk,
    [`snapshots/${A}/n_round00002.json`]: '{"id":"n_round00002"}',
    [`media/${A}/${MED}`]: crypto.randomBytes(1000),
  };
  for (const [rel, v] of Object.entries(dosyalar)) yaz(data, rel, v);
  const r = await createBackup({ dataDir: data, dir });
  assert.deepEqual([r.made, r.counts.open, r.counts.damaged, r.counts.unreadable], [true, 2, 0, 0]);
  assert.equal(zipOku(fs.readFileSync(r.file))[`veri/sessions/${A}.json`].method, 8, 'sikistirilmis kayit sinaniyor');
  sil(data);
  const g = await restoreBackup({ file: r.file, dataDir: data });
  assert.equal(g.files, Object.keys(dosyalar).length);
  for (const [rel, v] of Object.entries(dosyalar)) assert.equal(sha(fs.readFileSync(path.join(data, ...rel.split('/')))), sha(Buffer.from(v)), rel);
});

// 33 MB sikistirilmis, 33 MB saklanan, kucuk kayit; hepsi ayni tutamaktan
async function zipKur(t, ad) {
  const { k } = kur(t, ad);
  const f = path.join(k, 'a.zip');
  const metin = Buffer.from(buyukJson(A, 33));
  const gorsel = crypto.randomBytes(33 * MB);
  const w = await fsp.open(f, 'wx');
  const z = createZipWriter(w);
  await z.add({ name: 'metin', data: metin });
  await z.add({ name: 'gorsel', data: gorsel, store: true });
  await z.add({ name: 'kucuk', data: Buffer.from('kucuk') });
  const size = await z.finish();
  await w.close();
  const fh = await fsp.open(f, 'r');
  t.after(() => fh.close().catch(() => {}));
  const kayit = Object.fromEntries((await openZip(fh, size)).map((e) => [e.name, e]));
  const topla = async (e) => {
    const h = crypto.createHash('sha256');
    let enBuyuk = 0;
    await pumpZipEntry(fh, e, async (c) => { h.update(c); enBuyuk = Math.max(enBuyuk, c.length); });
    return [h.digest('hex'), enBuyuk];
  };
  return { f, fh, kayit, topla, metin, gorsel };
}

test('V-1: buyuk kayit okunduktan sonra ortak tutamac acik kalir; parcalar kucuktur', async (t) => {
  const z = await zipKur(t, 'v1b');
  assert.deepEqual([z.kayit.metin.method, z.kayit.gorsel.method], [8, 0]);
  for (let i = 0; i < 2; i++) {
    for (const ad of ['metin', 'gorsel']) {
      const [ozet, enBuyuk] = await z.topla(z.kayit[ad]);
      assert.equal(ozet, sha(z[ad]), ad);
      assert.ok(enBuyuk <= 2 * MB, `${ad}: bellege topluca alinmaz (${enBuyuk})`);
      assert.ok(z.fh.fd >= 0, `${ad}: tutamac kapanmadi`);
      assert.equal((await readZipEntry(z.fh, z.kayit.kucuk)).toString(), 'kucuk');
    }
  }
});

test('V-1: alici hata verirse (disk dolu) ayni hata cikar, "dosya bozuk" denmez; tutamac acik kalir', async (t) => {
  const z = await zipKur(t, 'v1c');
  for (const ad of ['metin', 'gorsel']) {
    let n = 0;
    await assert.rejects(pumpZipEntry(z.fh, z.kayit[ad], async () => { if (++n === 3) throw Object.assign(new Error('dolu'), { code: 'ENOSPC' }); }), { code: 'ENOSPC' });
    assert.equal(n, 3, `${ad}: hatadan sonra parca gelmez`);
    assert.equal((await readZipEntry(z.fh, z.kayit.kucuk)).toString(), 'kucuk');
  }
});

test('V-1: bozuk, yarim ve sonunda fazlalik olan buyuk kayit iki dilli reddedilir ya da takilmadan biter', async (t) => {
  const { k } = kur(t, 'v1d');
  const f = path.join(k, 'a.zip');
  const metin = Buffer.from(buyukJson(A, 33));
  const govde = zlib.deflateRawSync(metin, { level: 1 });
  const iyi = { path: `sessions/${A}.json`, data: metin, method: 8, body: govde };
  const dene = async (ek) => {
    fs.writeFileSync(f, hamZip(yedekKayitlari([{ ...iyi, ...ek }, { path: `sessions/${B}.json`, data: oturum(B) }])));
    return verifyBackup(f);
  };
  assert.equal((await dene({})).files.length, 2, 'kontrol');
  const bozuk = Buffer.from(govde);
  bozuk.fill(0xff, 1000, 1100);
  for (const [ad, ek] of [['bozuk', { body: bozuk }], ['yarim', { body: govde.subarray(0, govde.length - 5000) }], ['CRC', { crc: 1 }], ['fazla acilan', { usize: metin.length - 1 }], ['eksik acilan', { usize: metin.length + 1 }]]) {
    await assert.rejects(dene(ek), (e) => e.code === 'NOMOS_BAD_BACKUP' && /dosya bozuk/.test(e.message) && /a file is damaged/.test(e.messageEn), ad);
  }
  // sikistirilmis akisin ardinda fazlalik: akis erken biter, okuma takilmaz (sonuc kucuk kayittakiyle ayni)
  assert.equal((await dene({ body: Buffer.concat([govde, Buffer.alloc(3 * MB, 7)]) })).files.length, 2);
  // bozuk buyuk kayittan sonra geri yukleme hicbir sey birakmaz
  fs.writeFileSync(f, hamZip(yedekKayitlari([{ ...iyi, body: bozuk }])));
  const hedef = path.join(k, 'NomosMap', 'data');
  await assert.rejects(restoreBackup({ file: f, dataDir: hedef }), { code: 'NOMOS_BAD_BACKUP' });
  assert.deepEqual(fs.readdirSync(path.join(k, 'NomosMap')), []);
});

// ---------------------------------------------------------------- V-2 zip bombasi siniri

test('V-2: bellekte acilan kayitta bildirilen boyuttan fazla bayt uretilmez', async (t) => {
  const { k } = kur(t, 'v2');
  const f = path.join(k, 'bomba.zip');
  fs.writeFileSync(f, hamZip([{ ad: 'az', data: Buffer.alloc(200 * MB), method: 8, usize: 2 * MB }, { ad: 'sifir', data: Buffer.alloc(20000), method: 8, usize: 0 }, { ad: 'tam', data: Buffer.alloc(1000, 1), method: 8 }]));
  const fh = await fsp.open(f, 'r');
  t.after(() => fh.close());
  const kayit = Object.fromEntries((await openZip(fh, fs.statSync(f).size)).map((e) => [e.name, e]));
  let uretilen = 0;
  const gercek = zlib.inflateRawSync;
  t.mock.method(zlib, 'inflateRawSync', (...a) => { const out = gercek(...a); uretilen = Math.max(uretilen, out.length); return out; });
  for (const ad of ['az', 'sifir']) {
    assert.ok(kayit[ad].csize <= kayit[ad].size + 64, `${ad}: boyut denetiminde elenmez, acmaya gelir`);
    await assert.rejects(readZipEntry(fh, kayit[ad]), (e) => e instanceof ZipError && !!e.messageEn, ad);
    assert.equal(uretilen, 0, `${ad}: fazlasi hic uretilmedi`);
  }
  assert.equal((await readZipEntry(fh, kayit.tam)).length, 1000);
  assert.equal(uretilen, 1000);
});

// ---------------------------------------------------------------- V-2 oteki yasayan mutasyonlar

const icerik = (kok) => fs.readdirSync(kok, { recursive: true }).map(String).sort();

test('V-2: yedek, son adini almadan once diske islenir (fsync)', async (t) => {
  const { data, dir } = kur(t, 'v2f');
  yaz(data, `sessions/${A}.json`, oturum(A));
  const fh = await fsp.open(path.join(data, 'sessions', `${A}.json`), 'r');
  const tur = Object.getPrototypeOf(fh);
  await fh.close();
  let islenen = 0;
  const gercek = tur.sync;
  t.mock.method(tur, 'sync', function sync(...a) { islenen++; return gercek.apply(this, a); });
  let onceki = -1;
  const r = await createBackup({ dataDir: data, dir, faults: { link: () => { onceki = islenen; } } });
  assert.equal(r.made, true);
  assert.ok(onceki >= 1, `ad verilmeden once ${onceki} kez`);
  sil(data);
  islenen = 0;
  const g = await restoreBackup({ file: r.file, dataDir: data });
  assert.ok(islenen >= g.files, 'geri yuklenen her dosya da');
});

test('V-2: geri yuklemede kilit kaybedilirse vazgecilir; yer degistirirken yeni klasorde de kilit vardir', async (t) => {
  const { k, data, dir } = kur(t, 'v2k');
  ornekVeri(data);
  const r = await createBackup({ dataDir: data, dir });
  sil(path.join(k, 'NomosMap'));
  // kilit baskasina gecti
  await assert.rejects(restoreBackup({
    file: r.file, dataDir: data, faults: { beforeSwap: (gecici, hedef) => fs.writeFileSync(path.join(hedef, LOCK_FILE), JSON.stringify({ pid: process.pid, token: 'baskasi' })) },
  }), (e) => e.code === 'NOMOS_LOCK_LOST' && !!e.messageEn);
  assert.deepEqual(icerik(path.join(k, 'NomosMap')), ['data', path.join('data', LOCK_FILE)], 'baskasinin kilidine dokunulmaz, gecici klasor kalmaz');
  sil(path.join(k, 'NomosMap'));
  let kilitli = null;
  await restoreBackup({ file: r.file, dataDir: data, faults: { betweenRenames: (gecici) => { kilitli = fs.existsSync(path.join(gecici, LOCK_FILE)); } } });
  assert.equal(kilitli, true);
  acquireDataLock(data).release(); // sonunda birakilmis
});

test('V-2: geri yukleme icin bos yer yoksa hicbir sey yazilmaz', async (t) => {
  const { k, data, dir } = kur(t, 'v2y');
  ornekVeri(data);
  const r = await createBackup({ dataDir: data, dir });
  sil(data);
  await assert.rejects(restoreBackup({ file: r.file, dataDir: data, minFreeBytes: Number.MAX_SAFE_INTEGER }), (e) => e.code === 'NOMOS_NO_SPACE' && !!e.messageEn);
  assert.deepEqual(fs.readdirSync(path.join(k, 'NomosMap')), []);
});

test('V-2: soru sorulurken veri klasorune komite gelirse ne baslatici ne arac dokunur; baska yedek onerilmez', async (t) => {
  const x = kur(t, 'v2s');
  ornekVeri(x.data);
  for (let i = 0; i < 2; i++) await createBackup({ dataDir: x.data, dir: x.dir, now: SIMDI + i * 60e3, force: true });
  const yedekler = await listBackups(x.dir);
  assert.equal(yedekler.length, 2);
  const yeni = path.join(x.data, 'sessions', `${C}.json`);
  for (const kip of ['baslatici', 'arac']) {
    sil(x.data);
    let soru = 0;
    const out = [];
    const sor = async (q) => {
      if (/Hangi yedek/.test(q)) return '1';
      soru++;
      yaz(x.data, `sessions/${C}.json`, oturum(C));
      return 'e';
    };
    const ortak = { sor, terminal: true, out: (s) => out.push(s), err: (s) => out.push(s) };
    const sonuc = kip === 'baslatici' ? await geriYuklemeSor({ dataDir: x.data, dir: x.dir, ...ortak })
      : await main([], { env: { NOMOS_DATA_DIR: x.data, NOMOS_BACKUP_DIR: x.dir }, home: path.join(x.k, 'ev'), legacyDir: path.join(x.k, 'proje', 'data'), ...ortak });
    assert.deepEqual([sonuc, soru], [kip === 'baslatici' ? false : CIKIS.hata, 1], kip);
    assert.deepEqual(fs.readdirSync(path.dirname(x.data)), ['data'], `${kip}: kenara tasinmaz`);
    assert.equal(fs.readFileSync(yeni, 'utf8'), oturum(C), kip);
    assert.deepEqual(fs.readdirSync(path.join(x.data, 'sessions')), [`${C}.json`], kip);
    assert.match(out.join(' '),/üstüne yazılmaz/);
  }
});

// ---------------------------------------------------------------- V-3 en az bes yedek

const yedek = (createdAt, ids = ['a'], bytes = 1000, ek = {}) => ({ name: backupFileName(createdAt, true), createdAt, bytes, committees: ids.map((id) => ({ id })), ...ek });
const kalanlar = (l, now = SIMDI) => { const g = backupsToDelete(l, now); return l.filter((b) => !g.has(b.name)); };
const eksik = { unreadable: 1 };

test('V-3: 2 GB dolunca da en az bes yedek kalir (tek eksik, cok eksik, tek tam)', () => {
  const dizi = (n, eksikler, adim = SAAT) => Array.from({ length: n }, (_, i) => yedek(SIMDI - i * adim, ['a'], 500 * MB, eksikler.includes(i) ? eksik : {}));
  for (const e of [[], [0], [0, 1], [0, 1, 2], [0, 1, 2, 3], [0, 1, 2, 3, 4], [1], [2, 3], [4], [1, 2, 3, 4]]) {
    const l = dizi(5, e);
    assert.deepEqual(kalanlar(l), l, `bes yedek, eksikler ${e}`);
    const on = dizi(10, e);
    assert.equal(kalanlar(on).length, 5, `on yedek, eksikler ${e}`);
  }
  // tek eksik: tamlara dort yer, gune yayilmis (son ikisi ve onceki iki gun)
  const l = [yedek(SIMDI, ['a'], 500 * MB, eksik), ...[1, 2, 3].map((s) => yedek(SIMDI - s * SAAT, ['a'], 500 * MB)),
    ...[1, 2, 3, 4].map((g) => yedek(SIMDI - g * GUN, ['a'], 500 * MB))];
  assert.deepEqual(kalanlar(l), [l[0], l[1], l[2], l[4], l[5]]);
  // eksik yer tamlarin arasindaki eksige gitmez: kalan yer yine tamin
  const a = [yedek(SIMDI, ['a'], 500 * MB, eksik), yedek(SIMDI - SAAT, ['a'], 500 * MB), yedek(SIMDI - 2 * SAAT, ['a'], 500 * MB, eksik), yedek(SIMDI - 3 * SAAT, ['a'], 500 * MB),
    ...[1, 2, 3].map((g) => yedek(SIMDI - g * GUN, ['a'], 500 * MB))];
  assert.deepEqual(kalanlar(a), [a[0], a[1], a[3], a[4], a[5]]);
  // tek tam yedek ve cok eksik: kalan dort yer eksiklerin, yine gune yayilmis
  const p = [...[0, 1, 2, 3].map((s) => yedek(SIMDI - s * SAAT, ['a'], 500 * MB, eksik)), ...[1, 2, 3].map((g) => yedek(SIMDI - g * GUN, ['a'], 500 * MB, eksik)), yedek(SIMDI - 4 * GUN, ['a'], 500 * MB)];
  assert.deepEqual(kalanlar(p), [p[0], p[1], p[4], p[5], p[7]]);
});

test('V-3: 2 GB dolmadan da aradaki eskimis eksik yedek yuzunden besin altina inilmez', () => {
  // 3 tam ve aralarinda, hicbir gun ya da hafta temsilcisi olmayan 2 eksik; hepsi ayni gunde
  const l = [0, 1, 2, 3, 4, 5].map((i) => yedek(SIMDI - 2 * GUN - i * 60e3, ['a'], 1000, [2, 3, 4].includes(i) ? eksik : {}));
  const kalan = kalanlar(l);
  assert.deepEqual(kalan, [l[0], l[1], l[2], l[3], l[5]], 'uc tam ve en yeni iki eksik');
});

test('V-3: rastgele dizilerde en az bes (ya da hepsi) kalir; en yeni ve en yeni tam silinmez; tam varken eksik onun yerine kalmaz', () => {
  let tohum = 20261124;
  const r = (n) => { tohum = (Math.imul(tohum, 1103515245) + 12345) & 0x7fffffff; return Math.floor(tohum / 0x80000000 * n); };
  for (let i = 0; i < 6000; i++) {
    const boy = [1000, 100 * MB, 500 * MB, 1200 * MB][r(4)];
    const oran = [0, 2, 5, 9][r(4)];
    const l = [];
    let at = SIMDI;
    for (let n = 1 + r(24); n > 0; n--) {
      l.push(yedek(at, r(8) ? ['a'] : ['a', `k${r(4)}`], boy + r(1000), r(10) < oran ? eksik : {}));
      at -= [60e3, 30 * 60e3, 5 * SAAT, GUN, 9 * GUN, 40 * GUN][r(6)] + r(60) * 1000 + 1000;
    }
    const kalan = kalanlar(l);
    const iz = JSON.stringify(l.map((b) => [(SIMDI - b.createdAt) / SAAT, b.unreadable || 0, b.bytes]));
    assert.ok(kalan.length >= Math.min(KEEP_LAST, l.length), `${kalan.length} kaldi: ${iz}`);
    assert.ok(kalan.includes(l[0]), `en yeni: ${iz}`);
    const tam = l.find((b) => !b.unreadable);
    if (tam) assert.ok(kalan.includes(tam), `en yeni tam: ${iz}`);
    assert.ok(kalan.filter((b) => !b.unreadable).length >= Math.min(3, l.filter((b) => !b.unreadable).length), `uc tam: ${iz}`);
    const toplam = kalan.reduce((n, b) => n + b.bytes, 0);
    if (boy <= 100 * MB) assert.ok(toplam <= TOTAL_MAX_BYTES, `2 GB: ${iz}`);
  }
});

// ---------------------------------------------------------------- V-4 paket

test('V-4: komite tasiyan klasorlerden yalniz biri kalmis veri klasoru de pakete girmez', (t) => {
  const { k } = kur(t, 'v4');
  const kok = path.join(k, 'proje');
  yaz(kok, 'package.json', '{"version":"1.0.0"}');
  const ornek = {
    sessions: `${A}.json`, archive: `${A}/${A}.json`, trash: `${A}-2026-11-08T10-15-30-123Z/${A}.json`, backups: `${A}/20261108-101530-123.json`,
    'migration-backup': `${A}-2026-11-08T10-15-30-123Z.json`, history: `${A}.json`, snapshots: `${A}/n_round00001.json`, media: `${A}/${MED}`,
  };
  assert.deepEqual(Object.keys(ornek).sort(), [...DATA_DIRS, 'backups'].sort(), 'yeni klasor eklenirse burada da sinansin');
  for (const [alt, rel] of Object.entries(ornek)) yaz(kok, `komiteler-${alt}/${alt}/${rel}`, '{"passHash":"scrypt$OZET"}');
  const atlanan = [];
  assert.deepEqual(paketDosyalari(kok, atlanan), ['package.json']);
  assert.deepEqual(atlanan, Object.keys(ornek).map((a) => `komiteler-${a}/`).sort());
  // ayni adli ama komite tasimayan klasorler (uygulamanin kendi klasorleri olabilir) pakete girer
  for (const alt of Object.keys(ornek)) yaz(kok, `uygulama/${alt}/simge.json`, '{}');
  assert.equal(veriKlasoruMu(path.join(kok, 'uygulama')), false);
  assert.equal(paketDosyalari(kok).filter((p) => p.startsWith('uygulama/')).length, Object.keys(ornek).length);
});
