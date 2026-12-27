// SPEC-v23: yedekten geri yukleme. Bos, dolu, kilitli, bozuk ve kotu niyetli yedek; baslatici sorusu; tools/yedek.mjs;
// cift tiklanan sarmalayicilar. Kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Butun klasorler gecici.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createBackup, verifyBackup } from '../../server/local-backup-core.js';
import { restoreBackup } from '../../server/local-backup-restore.js';
import { acquireDataLock } from '../../server/lock.js';
import { main, geriYuklemeSor, yedekAyari, CIKIS } from '../../tools/yedek/yedek.mjs';
import { tmpDir, sil, yaz, ornekVeri, oturum, hamZip, yedekKayitlari, A, B, C, MED } from '../yardimcilar/v23-ortak.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const kur = (t, ad) => {
  const k = tmpDir(ad);
  t.after(() => sil(k));
  return { k, data: path.join(k, 'NomosMap', 'data'), dir: path.join(k, 'yedek') };
};
const agac = (kok, rel = '') => fs.readdirSync(path.join(kok, rel), { withFileTypes: true }).flatMap((e) => {
  const r = rel ? `${rel}/${e.name}` : e.name;
  return e.isDirectory() ? agac(kok, r) : [r];
}).sort();
const icerik = (kok) => Object.fromEntries(agac(kok).map((r) => [r, fs.readFileSync(path.join(kok, ...r.split('/'))).toString('latin1')]));
const hata = (code) => (e) => e.code === code && !!e.message && !!e.messageEn;

async function ornekYedek(data, dir, ek = {}) {
  ornekVeri(data);
  return createBackup({ dataDir: data, dir, now: new Date(2026, 10, 24, 14, 30).getTime(), ...ek });
}

// ---------------------------------------------------------------- geri yukleme

test('bos: veri klasoru hic yokken geri yuklenir; icerik (jeton disinda) birebir; gecici klasor ve kilit kalmaz', async (t) => {
  const { k, data, dir } = kur(t, 'bos');
  const r = await ornekYedek(data, dir);
  const onceki = icerik(data);
  sil(path.dirname(data));
  const g = await restoreBackup({ file: r.file, dataDir: data });
  assert.deepEqual([g.aside, g.counts.open, g.counts.archived, g.files], ['', 1, 1, 13]);
  const simdi = icerik(data);
  const beklenen = {};
  for (const [rel, v] of Object.entries(onceki)) {
    if (/^(backups|icon-cache|terrain-cache)\//.test(rel) || /\/backups\//.test(rel) || rel.endsWith('.tmp') || !rel.includes('/')) continue;
    beklenen[rel] = /"tokens":\[\{/.test(v) ? Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(v, 'latin1').toString('utf8')), tokens: [] })).toString('latin1') : v;
  }
  assert.deepEqual(simdi, beklenen);
  assert.deepEqual(fs.readdirSync(path.dirname(data)), ['data']);
  assert.deepEqual(fs.readdirSync(k).sort(), ['NomosMap', 'yedek'].sort());
});

test('bos: yalniz onbellek ve kurulum anahtari duran klasor; ikisi yerinde kalir, kenarda bos klasor birakilmaz', async (t) => {
  const { data, dir } = kur(t, 'onbellek');
  const r = await ornekYedek(data, dir);
  sil(data);
  yaz(data, 'icon-cache/1.png', 'ikon');
  yaz(data, 'kurulum-anahtari.txt', 'ANAHTAR');
  fs.mkdirSync(path.join(data, 'sessions'));
  const g = await restoreBackup({ file: r.file, dataDir: data });
  assert.equal(g.aside, '');
  assert.equal(fs.readFileSync(path.join(data, 'kurulum-anahtari.txt'), 'utf8'), 'ANAHTAR');
  assert.equal(fs.readFileSync(path.join(data, 'icon-cache', '1.png'), 'utf8'), 'ikon');
  assert.deepEqual(fs.readdirSync(path.dirname(data)), ['data']);
});

test('dolu: onaysiz dokunulmaz; onayla mevcut klasor oldugu gibi "-onceki-" adina tasinir, hicbir sey silinmez', async (t) => {
  const { data, dir } = kur(t, 'dolu');
  const r = await ornekYedek(data, dir);
  yaz(data, `sessions/${A}.json`, oturum(A, { name: 'Bugunku' }));
  fs.rmSync(path.join(data, '.lock'));
  const once = icerik(data);
  await assert.rejects(restoreBackup({ file: r.file, dataDir: data }), hata('NOMOS_NOT_EMPTY'));
  assert.deepEqual(icerik(data), once);
  // dolu klasorde yedek hic acilmaz: bozuk yedekte de neden doluluktur
  const bozuk = path.join(dir, 'bozuk.zip');
  fs.writeFileSync(bozuk, 'x');
  await assert.rejects(restoreBackup({ file: bozuk, dataDir: data }), hata('NOMOS_NOT_EMPTY'));
  const now = new Date(2026, 10, 24, 15, 0, 1).getTime();
  const g = await restoreBackup({ file: r.file, dataDir: data, moveAside: true, now });
  assert.equal(g.aside, `${data}-onceki-2026-11-24 15-00-01`);
  assert.deepEqual(icerik(g.aside), once, 'kenardaki klasor birebir (onbellek ve anahtar dahil)');
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, 'sessions', `${A}.json`))).name, `Komite ${A}`);
  assert.equal(fs.existsSync(path.join(data, 'kurulum-anahtari.txt')), false, 'anahtar yeniden uretilir');
  assert.deepEqual(fs.readdirSync(path.dirname(data)).sort(), ['data', path.basename(g.aside)]);
  // ayni saniyede ikinci kez: ad cakismaz
  const g2 = await restoreBackup({ file: r.file, dataDir: data, moveAside: true, now });
  assert.equal(g2.aside, `${data}-onceki-2026-11-24 15-00-01 (2)`);
});

test('kilitli: sunucu calisirken reddedilir, hicbir sey degismez', async (t) => {
  const { data, dir } = kur(t, 'kilit');
  const r = await ornekYedek(data, dir);
  fs.rmSync(path.join(data, '.lock'));
  const kilit = acquireDataLock(data);
  t.after(() => kilit.release());
  const once = icerik(data);
  await assert.rejects(restoreBackup({ file: r.file, dataDir: data, moveAside: true }), hata('NOMOS_LOCKED'));
  assert.deepEqual(icerik(data), once);
  assert.deepEqual(fs.readdirSync(path.dirname(data)), ['data']);
});

test('bozuk yedek: reddedilir, veri klasoru ve gecici klasor kalmaz', async (t) => {
  const { k, data, dir } = kur(t, 'bozuk');
  const r = await ornekYedek(data, dir);
  sil(data);
  const f = path.join(k, 'b.zip');
  const b = fs.readFileSync(r.file);
  b[Math.floor(b.length / 3)] ^= 0xff;
  fs.writeFileSync(f, b);
  await assert.rejects(restoreBackup({ file: f, dataDir: data }), (e) => ['NOMOS_BAD_BACKUP', 'NOMOS_NOT_BACKUP'].includes(e.code) && !!e.messageEn);
  assert.deepEqual(fs.readdirSync(path.dirname(data)), []);
  fs.writeFileSync(f, 'zip degil');
  await assert.rejects(restoreBackup({ file: f, dataDir: data }), hata('NOMOS_NOT_BACKUP'));
  // sonradan yeniden paketlenmis gibi: gecerli zip ama manifest yok
  fs.writeFileSync(f, hamZip([{ ad: 'veri/sessions/a.json', data: '{}' }]));
  await assert.rejects(restoreBackup({ file: f, dataDir: data }), hata('NOMOS_NOT_BACKUP'));
});

test('yerine koyma duserse veri klasoru eski halinde kalir; arada komite yazilirsa vazgecilir', async (t) => {
  const { data, dir } = kur(t, 'takas');
  const r = await ornekYedek(data, dir);
  fs.rmSync(path.join(data, '.lock'));
  const once = icerik(data);
  await assert.rejects(restoreBackup({ file: r.file, dataDir: data, moveAside: true, faults: { betweenRenames: () => { throw new Error('takas dustu'); } } }), /takas/);
  assert.deepEqual(icerik(data), once);
  assert.deepEqual(fs.readdirSync(path.dirname(data)), ['data']);
  sil(data);
  await assert.rejects(restoreBackup({ file: r.file, dataDir: data, faults: { beforeSwap: () => yaz(data, `sessions/${B}.json`, '{}') } }), hata('NOMOS_NOT_EMPTY'));
  assert.deepEqual(agac(data), [`sessions/${B}.json`]);
});

test('yedek veri klasorunun icindeyse reddedilir', async (t) => {
  const { data, dir } = kur(t, 'ici');
  const r = await ornekYedek(data, dir);
  const ic = path.join(data, 'yedek.zip');
  fs.copyFileSync(r.file, ic);
  await assert.rejects(restoreBackup({ file: ic, dataDir: data, moveAside: true }), hata('NOMOS_NESTED'));
});

// ---------------------------------------------------------------- kotu niyetli yedek

test('kotu niyetli zip: yol kacisi, baglanti, fazla dosya, tur, ust uste binme, bomba reddedilir; hicbir sey yazilmaz', async (t) => {
  const { k, data } = kur(t, 'kotu');
  const f = path.join(k, 'kotu.zip');
  const iyi = { path: `sessions/${A}.json`, data: oturum(A) };
  const dene = async (ad, zip, code = /NOMOS_(BAD|NOT)_BACKUP/) => {
    fs.writeFileSync(f, zip);
    await assert.rejects(restoreBackup({ file: f, dataDir: data }), (e) => code.test(e.code || '') && !!e.messageEn, ad);
    assert.equal(fs.existsSync(data), false, `${ad}: veri klasoru`);
    assert.deepEqual(fs.readdirSync(k).sort(), ['NomosMap', 'kotu.zip'], `${ad}: yan dosya`);
    assert.deepEqual(fs.readdirSync(path.join(k, 'NomosMap')), [], `${ad}: gecici klasor`);
  };
  fs.mkdirSync(path.join(k, 'NomosMap'));
  // gecerli olan gecer (karsilastirma): kontrol
  fs.writeFileSync(f, hamZip(yedekKayitlari([iyi])));
  await verifyBackup(f);

  const yol = (p) => hamZip(yedekKayitlari([iyi, { path: p, data: '{}' }]));
  for (const p of ['../kacti.json', 'sessions/../../kacti.json', '/etc/kacti.json', 'C:/kacti.json', 'C:kacti.json', 'sessions\\..\\..\\kacti.json',
    '\\\\sunucu\\pay\\a.json', 'sessions/a.json:akis', 'sessions/kacti.js', 'sessions/kacti.bat', 'media/x/kacti.exe', 'server/index.js', 'node_modules/a.json',
    'backups/a/a.json', 'kurulum-anahtari.txt', '.lock', 'sessions/.gizli.json', 'sessions/nul.json', 'sessions/', 'sessions/a.json ', 'icon-cache/a.json']) {
    await dene(`liste ve zip: ${p}`, yol(p));
  }
  // listede temiz, zip'te kacan ad
  for (const p of ['../kacti.json', 'veri/../kacti.json', '/kacti.json', 'C:\\kacti.json', `veri/sessions/${B}.json`]) {
    await dene(`zip adi: ${p}`, hamZip([...yedekKayitlari([iyi]), { ad: p, data: '{}' }]));
  }
  // yerel basliktaki ad farkli (merkez dizin temiz)
  await dene('yerel ad farkli', hamZip(yedekKayitlari([{ ...iyi, yerelAd: `veri/sessions/${A}.jsox` }])));
  await dene('sembolik bag', hamZip(yedekKayitlari([{ ...iyi, mode: 0o120777 }])));
  await dene('klasor kaydi', hamZip([...yedekKayitlari([iyi]), { ad: 'veri/sessions/x/', data: '', mode: 0o040755 }]));
  await dene('aygit dosyasi', hamZip(yedekKayitlari([{ ...iyi, mode: 0o060600 }])));
  await dene('sifreli', hamZip(yedekKayitlari([{ ...iyi, flags: 0x0801 }])));
  await dene('veri tanimlayici', hamZip(yedekKayitlari([{ ...iyi, flags: 0x0808 }])));
  await dene('bilinmeyen yontem', hamZip(yedekKayitlari([{ ...iyi, method: 14 }])));
  await dene('ayni ad iki kez', hamZip([...yedekKayitlari([iyi]), { ad: `veri/sessions/${A}.json`, data: '{}' }]));
  await dene('buyuk/kucuk harfle ayni ad', hamZip(yedekKayitlari([iyi, { path: `sessions/${A.toUpperCase()}.json`, data: '{}' }])));
  await dene('listede olup zip\'te olmayan', hamZip(yedekKayitlari([iyi], { liste: (l) => [...l, { path: `sessions/${B}.json`, size: 2, sha256: 'a'.repeat(64) }] })));
  await dene('ozet tutmuyor', hamZip(yedekKayitlari([iyi], { liste: (l) => l.map((x) => ({ ...x, sha256: 'a'.repeat(64) })) })));
  await dene('liste ozeti tutmuyor', hamZip(yedekKayitlari([iyi], { manifest: (m) => ({ ...m, listSha256: 'a'.repeat(64) }) })));
  await dene('baska surum', hamZip(yedekKayitlari([iyi], { manifest: (m) => ({ ...m, version: 2 }) })));
  await dene('baska bicim', hamZip(yedekKayitlari([iyi], { manifest: (m) => ({ ...m, format: 'x' }) })));
  await dene('JSON degil', hamZip(yedekKayitlari([{ path: `sessions/${A}.json`, data: '<html>' }])));
  // ust uste binen kayitlar (ayni veriyi iki kez gosteren merkez dizin)
  const bindir = yedekKayitlari([iyi, { path: `sessions/${B}.json`, data: oturum(A) }]);
  bindir[1].off = 0;
  await dene('ust uste binen', hamZip(bindir));
  // ic ice kayit: B'nin yerel basligi ve verisi A'nin saklanan verisinin icinde (yerel basliklar tutarli)
  const bAd = `veri/media/${A}/md_bbbbbbbbbbbb12`;
  const bVeri = Buffer.alloc(5000, 7);
  const bYerel = hamZip([{ ad: bAd, data: bVeri }]).subarray(0, 30 + Buffer.byteLength(bAd) + bVeri.length);
  const aVeri = Buffer.concat([Buffer.alloc(100, 1), bYerel]);
  const [aKayit, bKayit, liste, man] = yedekKayitlari([{ path: `media/${A}/${MED}`, data: aVeri }, { path: bAd.slice(5), data: bVeri }]);
  const onu = [liste, man].reduce((n, x) => n + 30 + Buffer.byteLength(x.ad) + Buffer.from(x.data).length, 0);
  const aBas = onu + 30 + Buffer.byteLength(aKayit.ad);
  await dene('ic ice kayit', hamZip([liste, man, aKayit, { ...bKayit, yalnizMerkez: true, off: aBas + 100 }]));
  await dene('biri fazla biri eksik (sayi ayni)', hamZip(yedekKayitlari([iyi, { path: `sessions/${B}.json`, data: '{}', zipAd: `veri/sessions/${C}.json` }])));
  // bomba: az bildirip cok acilan, cok bildiren, oran
  const bomba = Buffer.alloc(64 * 1024 * 1024);
  await dene('bildirilenden buyuk acilan', hamZip(yedekKayitlari([{ path: `media/${A}/${MED}`, data: bomba, method: 8, usize: 1000 }])));
  await dene('400 MB bildiren kucuk dosya (oran)', hamZip(yedekKayitlari([{ path: `media/${A}/${MED}`, data: 'x', method: 8, usize: 400 * 1024 * 1024 }])));
  await dene('tek dosya tavani', hamZip(yedekKayitlari([{ path: `media/${A}/${MED}`, data: 'x', method: 8, usize: 600 * 1024 * 1024 }])));
  await dene('toplam tavan', hamZip(yedekKayitlari(Array.from({ length: 20 }, (_, i) => ({ path: `media/${A}/md_abcdefghijkl${10 + i}`, data: 'x', method: 8, usize: 500 * 1024 * 1024 })))));
  // bildirdigi kadar acilan ama orani olagan disi gercek bomba (150 MB sifir, yaklasik 150 KB)
  const sifir = Buffer.alloc(150 * 1024 * 1024);
  await dene('gercek bomba (oran)', hamZip(yedekKayitlari([{ path: `media/${A}/${MED}`, data: sifir, method: 8 }])), /NOMOS_BAD_BACKUP/);
  // parca parca acilan (32 MB ustu) kayitta da bildirilenden fazlasi ve CRC
  await dene('akista bildirilenden buyuk', hamZip(yedekKayitlari([{ path: `media/${A}/${MED}`, data: bomba, method: 8, usize: 40 * 1024 * 1024 }])));
  fs.writeFileSync(f, hamZip(yedekKayitlari([{ path: `media/${A}/${MED}`, data: bomba, method: 8, usize: 40 * 1024 * 1024 }])));
  let uretilen = 0;
  await assert.rejects(verifyBackup(f, { onFile: (rel, c) => { uretilen += c ? c.length : 0; } }));
  assert.ok(uretilen <= 40 * 1024 * 1024, `bildirilenden fazlasi diske gitmez: ${uretilen}`);
  await dene('akista CRC', hamZip(yedekKayitlari([{ path: `media/${A}/${MED}`, data: bomba, method: 8, crc: 1 }])));
});

// ---------------------------------------------------------------- baslatici sorusu

async function soruKur(t, { adet = 1 } = {}) {
  const x = kur(t, 'soru');
  for (let i = 0; i < adet; i++) await ornekYedek(x.data, x.dir, { now: new Date(2026, 10, 24, 14, 30 + i).getTime(), force: true });
  sil(x.data);
  const cikti = [];
  const sorular = [];
  const sor = (cevaplar) => async (q) => { sorular.push(q); return cevaplar.shift() ?? ''; };
  return { ...x, cikti, sorular, ayar: (c, ek = {}) => ({ dataDir: x.data, dir: x.dir, terminal: true, sor: sor(c), out: (s) => cikti.push(s), err: (s) => cikti.push(s), ...ek }) };
}

test('baslatici sorusu: veri bos ve yedek var; iki dilli sorar, evet ile geri yukler, hayir ve bos cevap dokunmaz', async (t) => {
  const s = await soruKur(t);
  assert.equal(await geriYuklemeSor(s.ayar(['h'])), false);
  assert.equal(await geriYuklemeSor(s.ayar([''])), false);
  assert.equal(fs.existsSync(s.data), false);
  assert.match(s.sorular[0], /Geri yüklensin mi\? \/ Restore it\?/);
  assert.match(s.cikti.join('\n'), /24\.11\.2026 14:30 tarihli yedekte 2 komite var/);
  assert.match(s.cikti.join('\n'), /backup of 24\.11\.2026 14:30 has 2 committee/);
  assert.equal(await geriYuklemeSor(s.ayar(['E'])), true);
  assert.ok(fs.existsSync(path.join(s.data, 'sessions', `${A}.json`)));
  // artik dolu: bir daha sormaz
  const n = s.sorular.length;
  assert.equal(await geriYuklemeSor(s.ayar(['e'])), false);
  assert.equal(s.sorular.length, n);
});

test('baslatici sorusu: komite varsa, terminal yoksa, yedek yoksa, klasor calisan sunucudaysa sormaz', async (t) => {
  const s = await soruKur(t);
  assert.equal(await geriYuklemeSor(s.ayar(['e'], { terminal: false })), false);
  assert.match(s.cikti.join('\n'), /Yedekten Geri Yükle[\s\S]*To restore it/);
  assert.equal(await geriYuklemeSor(s.ayar(['e'], { dir: path.join(s.k, 'yok') })), false);
  assert.equal(await geriYuklemeSor(s.ayar(['e'], { dir: null })), false);
  for (const rel of [`trash/${C}-x/${C}.json`, `backups/${A}/x.json`, `sessions/${A}.json.bozuk-1`]) {
    yaz(s.data, rel, '{}');
    assert.equal(await geriYuklemeSor(s.ayar(['e'])), false, rel);
    sil(s.data);
  }
  const kilit = acquireDataLock(s.data);
  assert.equal(await geriYuklemeSor(s.ayar(['e'])), false);
  kilit.release();
  assert.equal(s.sorular.length, 0);
});

test('baslatici sorusu: en yeni yedek bozuksa bir oncekini onerir; komitesiz yedek onerilmez', async (t) => {
  const s = await soruKur(t, { adet: 2 });
  const yeni = path.join(s.dir, 'Nomos 2026-11-24 14-31.zip');
  const b = fs.readFileSync(yeni);
  b[60] ^= 0xff; // ilk dosyanin icerigi: manifest okunur, dogrulama duser
  fs.writeFileSync(yeni, b);
  fs.writeFileSync(path.join(s.dir, 'Nomos 2026-11-25 10-00.zip'), hamZip(yedekKayitlari([], { createdAt: Date.now(), manifest: (m) => ({ ...m, counts: { open: 0, archived: 0, deleted: 3 } }) })));
  assert.equal(await geriYuklemeSor(s.ayar(['e', 'e'])), true);
  assert.equal(s.sorular.length, 2);
  assert.match(s.cikti.join('\n'), /14:31[\s\S]*Yedek kabul edilmedi[\s\S]*14:30/);
  assert.deepEqual(fs.readdirSync(path.dirname(s.data)), ['data']);
});

test('baslatici: soru eski klasorun tasinmasindan ve sunucudan once; yalniz yedek aciksa; varsayilan yer sunucuya bildirilir', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'baslat.mjs'), 'utf8');
  const i = src.indexOf('await geriYuklemeSor(');
  assert.ok(i > 0 && i < src.indexOf('home = prepareDataHome()') && i < src.indexOf('const site = createSiteSupervisor('));
  assert.match(src, /await geriYuklemeSor\(\{ dataDir: ayar\.dataDir, dir: ayar\.karar\.enabled \? ayar\.karar\.dir : null, pending: ayar\.pending, eski: ayar\.eski \}\)/);
  assert.match(src, /const varsayilanYer = !dataDir;\s+if \(!dataDir\) \{/);
  // SPEC-v40 1: sunucu ayri surecte; varsayilan yer oraya iletilir
  assert.match(src, /defaultHome: varsayilanYer,/);
  assert.match(src, /console\.log\(ready\.folderLine\)/);
  const sureci = fs.readFileSync(path.join(ROOT, 'tools', 'site-sureci.mjs'), 'utf8');
  assert.match(sureci, /startServer\(\{ port, quiet: true, dataDir, localBackup: \{ defaultHome \}, ownPort: !again \}\)/);
  assert.match(sureci, /folderLine: folderLine\(srv\.localBackup\)/);
});

// ---------------------------------------------------------------- tools/yedek.mjs

function arac(x, { terminal = false, cevaplar = [], env = {}, now = 0 } = {}) {
  const out = [];
  const sorular = [];
  const opt = {
    env: { NOMOS_DATA_DIR: x.data, NOMOS_BACKUP_DIR: x.dir, ...env }, home: path.join(x.k, 'ev'), terminal, now,
    sor: async (q) => { sorular.push(q); return cevaplar.shift() ?? ''; }, out: (s) => out.push(s), err: (s) => out.push(s),
    legacyDir: path.join(x.k, 'eski-proje', 'data'),
  };
  return { out, sorular, kos: (...argv) => main(argv, opt) };
}

test('yedek.mjs liste ve simdi', async (t) => {
  const x = kur(t, 'arac');
  const a = arac(x, { now: new Date(2026, 10, 24, 14, 30).getTime() });
  assert.equal(await a.kos('liste'), CIKIS.tamam);
  assert.match(a.out.join('\n'), /Bu klasörde yedek yok[\s\S]*no backups in this folder/);
  assert.equal(await a.kos('simdi'), CIKIS.tamam);
  assert.match(a.out.join('\n'), /Yedeklenecek komite yok/);
  ornekVeri(x.data);
  assert.equal(await a.kos('simdi'), CIKIS.tamam);
  assert.match(a.out.join('\n'), /Yedek alındı ve doğrulandı: Nomos 2026-11-24 14-30\.zip \(2 komite/);
  assert.equal(await a.kos('simdi'), CIKIS.tamam);
  assert.match(a.out.join('\n'), /değişiklik yok/);
  a.out.length = 0;
  assert.equal(await a.kos('liste'), CIKIS.tamam);
  const m = a.out.join('\n');
  assert.match(m, /1\. 24\.11\.2026 14:30 {2}2 komite \/ committee\(s\), çöpte \/ in trash: 1/);
  assert.ok(m.includes(`Komite ${A}`) && m.includes(x.dir) && m.includes(x.data));
  assert.ok(!m.includes('GIZLIKOD'));
  assert.equal(await a.kos('bilinmez'), CIKIS.kullanim);
  assert.equal(await a.kos('geri-yukle'), CIKIS.kullanim);
});

test('yedek.mjs geri-yukle: bos klasore; dolu klasorde onay ister (terminal E/H ya da --onayla); bulunamayan dosya', async (t) => {
  const x = kur(t, 'aracgeri');
  await ornekYedek(x.data, x.dir);
  sil(x.data);
  assert.equal(await arac(x).kos('geri-yukle', '1'), CIKIS.tamam, 'numarayla, bos klasore');
  assert.ok(fs.existsSync(path.join(x.data, 'sessions', `${A}.json`)));
  yaz(x.data, `sessions/${B}.json`, oturum(B));
  const once = icerik(x.data);
  const ad = 'Nomos 2026-11-24 14-30.zip';
  const terminalsiz = arac(x);
  assert.equal(await terminalsiz.kos('geri-yukle', ad), CIKIS.vazgecildi);
  assert.match(terminalsiz.out.join('\n'), /--onayla/);
  assert.equal(await arac(x, { terminal: true, cevaplar: ['h'] }).kos('geri-yukle', ad), CIKIS.vazgecildi);
  assert.deepEqual(icerik(x.data), once);
  assert.equal(await arac(x, { terminal: true, cevaplar: ['e'] }).kos('geri-yukle', ad), CIKIS.tamam);
  assert.equal(fs.existsSync(path.join(x.data, 'sessions', `${B}.json`)), false);
  assert.equal(fs.readdirSync(path.dirname(x.data)).filter((n) => n.startsWith('data-onceki-')).length, 1);
  assert.equal(await arac(x).kos('geri-yukle', path.join(x.dir, ad), '--onayla'), CIKIS.tamam, 'tam yol ve --onayla');
  assert.equal(await arac(x).kos('geri-yukle', 'yok.zip'), CIKIS.hata);
  assert.equal(await arac(x).kos('geri-yukle', '99', '--onayla'), CIKIS.hata);
});

test('yedek.mjs secim: listeden numara, onay, vazgecme; terminalsiz calismaz; sunucu acikken iki dilli ret', async (t) => {
  const x = kur(t, 'secim');
  await ornekYedek(x.data, x.dir);
  sil(x.data);
  assert.equal(await arac(x).kos(), CIKIS.kullanim);
  for (const c of [[''], ['9'], ['abc'], ['1', 'h']]) assert.equal(await arac(x, { terminal: true, cevaplar: c }).kos(), CIKIS.vazgecildi, c.join());
  assert.equal(fs.existsSync(x.data), false);
  const a = arac(x, { terminal: true, cevaplar: ['1', 'e'] });
  assert.equal(await a.kos(), CIKIS.tamam);
  assert.match(a.sorular[0], /Hangi yedek[\s\S]*Which backup/);
  assert.match(a.out.join('\n'), /Geri yüklendi: 2 komite[\s\S]*Restored: 2 committee/);
  const kilit = acquireDataLock(x.data);
  t.after(() => kilit.release());
  const b = arac(x, { terminal: true, cevaplar: ['1', 'e'] });
  assert.equal(await b.kos(), CIKIS.hata);
  assert.match(b.out.join('\n'), /Nomos şu anda açık[\s\S]*is running right now/);
});

test('yedek.mjs klasorler: sunucununkiyle ayni; elle calisinca kapali yedekte de varsayilan yere bakar; ic ice reddi', (t) => {
  const x = kur(t, 'ayar');
  const ev = path.join(x.k, 'ev');
  const sunucu = yedekAyari({ env: { NOMOS_DATA_DIR: x.data }, home: ev });
  assert.deepEqual([sunucu.dataDir, sunucu.karar.enabled], [x.data, false], 'baslatici: veri klasoru elle verilmisse sormaz');
  const elle = yedekAyari({ env: { NOMOS_DATA_DIR: x.data }, home: ev, elle: true });
  assert.equal(path.dirname(elle.karar.dir), ev);
  assert.equal(yedekAyari({ env: { NOMOS_DATA_DIR: x.data, NOMOS_BACKUP_DIR: 'off' }, home: ev, elle: true }).karar.enabled, true);
  assert.equal(yedekAyari({ env: { NOMOS_DATA_DIR: x.data, NOMOS_BACKUP_DIR: path.join(x.data, 'y') }, home: ev, elle: true }).karar.enabled, false);
  assert.equal(yedekAyari({ env: { NOMOS_DATA_DIR: x.data, NOMOS_BACKUP_DIR: x.dir }, home: ev }).karar.dir, x.dir);
  assert.equal(fs.existsSync(ev), false);
});

test('yedek.mjs gercek surecte calisir (paket kurulumu istemeyen moduller) ve baslat.mjs --geri-yukle ona gider', async (t) => {
  const x = kur(t, 'surec');
  await ornekYedek(x.data, x.dir);
  const env = {
    ...process.env, NOMOS_DATA_DIR: x.data, NOMOS_BACKUP_DIR: x.dir, USERPROFILE: x.k, HOME: x.k, LOCALAPPDATA: x.k, XDG_DATA_HOME: x.k,
  };
  for (const args of [['tools/yedek.mjs', 'liste'], ['tools/baslat.mjs', '--geri-yukle', 'liste']]) {
    const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', env, timeout: 60000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /Nomos 2026-11-24 14-30\.zip/);
    assert.doesNotMatch(r.stdout, /başlatılıyor/);
  }
  // yalniz Node: node_modules'tan hicbir sey yuklenmez
  for (const f of ['tools/yedek.mjs', 'server/local-backup.js', 'server/local-backup-core.js', 'server/local-backup-restore.js', 'server/local-backup-worker.js', 'server/zip.js', 'server/lock.js', 'server/data-home.js']) {
    for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/from '([^']+)'/g)) assert.match(m[1], /^(node:|\.)/, `${f}: ${m[1]}`);
  }
});

// ---------------------------------------------------------------- sarmalayicilar

test('sarmalayicilar: .bat CRLF ve yedek.mjs, .command/.sh LF ve calistirilabilir, hicbiri komut satirinda onay vermez', () => {
  const AD = 'Nomos Yedekten Geri Yükle';
  const bat = fs.readFileSync(path.join(ROOT, `${AD}.bat`), 'utf8');
  assert.ok(!/[^\r]\n/.test(bat), 'CRLF');
  assert.ok(bat.includes('call node tools\\yedek.mjs %*\r\n'));
  assert.ok(bat.includes('chcp 65001') && bat.includes('tools\\node-surumu.cjs'));
  for (const u of ['command', 'sh']) {
    const s = fs.readFileSync(path.join(ROOT, `${AD}.${u}`), 'utf8');
    assert.ok(!s.includes('\r') && s.startsWith('#!/bin/sh\n'), u);
    assert.ok(s.includes('tools/baslat-unix.sh" --geri-yukle "$@"'), u);
    assert.doesNotMatch(s, /--onayla/);
  }
  assert.doesNotMatch(bat, /--onayla/);
  const r = spawnSync('git', ['-c', 'core.quotepath=off', 'ls-files', '-s', '--', `${AD}.command`, `${AD}.sh`], { cwd: ROOT, encoding: 'utf8' });
  if (r.error || r.status !== 0 || !r.stdout.trim()) return; // paketten acilmis kopya
  const satirlar = r.stdout.trim().split('\n');
  assert.equal(satirlar.length, 2, r.stdout);
  for (const s of satirlar) assert.match(s, /^100755 /, s);
});
