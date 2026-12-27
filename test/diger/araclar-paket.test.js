// Gelistirme plani 17: npm run paketle. Zip burada bagimsiz bir okuyucuyla (merkez dizin + yerel baslik) acilir:
// dosya listesi, haric tutulanlar, UTF-8 adlar, crc ve icerik kaynakla birebir mi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { paketle, paketDosyalari, haricMi, zipYaz, tarihDamgasi, KOK_KLASOR } from '../../tools/uretim/paketle.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Zip'i merkez dizinden okur; her kayit icin yerel basligi da dogrular ve icerigi acar
function zipOku(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  assert.ok(eocd >= 0, 'merkez dizin sonu bulunamadi');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  let p = buf.readUInt32LE(eocd + 16);
  assert.equal(p + cdSize, eocd, 'merkez dizin boyu tutarsiz');
  const out = [];
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50, 'merkez dizin kaydi imzasi');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    p += 46 + nlen + xlen + clen;
    assert.equal(buf.readUInt32LE(off), 0x04034b50, `${name}: yerel baslik imzasi`);
    const lnlen = buf.readUInt16LE(off + 26);
    const lxlen = buf.readUInt16LE(off + 28);
    assert.equal(buf.subarray(off + 30, off + 30 + lnlen).toString('utf8'), name, 'yerel ad merkezdekiyle ayni');
    const body = buf.subarray(off + 30 + lnlen + lxlen, off + 30 + lnlen + lxlen + csize);
    assert.ok(method === 0 || method === 8, `${name}: yontem ${method}`);
    const data = method === 8 ? zlib.inflateRawSync(body) : Buffer.from(body);
    assert.equal(data.length, usize, `${name}: boyut`);
    assert.equal(zlib.crc32(data) >>> 0, crc, `${name}: crc`);
    out.push({ name, flags, data });
  }
  return out;
}

function sahteProje() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-paket-'));
  const yaz = (rel, text) => {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  };
  yaz('package.json', JSON.stringify({ name: 'zorby-map', version: '9.8.7' }));
  yaz('README.md', '# Nomos\n'.repeat(50));
  yaz('Nomos Başlat.bat', '@echo off\r\n');
  yaz('BENİ OKU.txt', 'oku\n');
  yaz('server/index.js', 'export const x = 1;\n');
  yaz('public/index.html', '<!doctype html>\n');
  yaz('public/data/places.json', '{"rows":[]}');
  yaz('docs/SPEC.md', 'spec\n');
  yaz('docs/build/plan.md', 'plan\n');
  yaz('ornekler/lebanon.kml', '<kml/>');
  // pakete girmemesi gerekenler
  yaz('data/sessions/s_gercek.json', '{"gizli":"KOMITE_SIRRI"}');
  yaz('raw/ne_50m.geojson', '{}');
  yaz('docs/denetim/A.md', 'denetim\n');
  yaz('docs/denetim/scratch-A/x.mjs', 'x\n');
  yaz('node_modules/express/index.js', 'x\n');
  yaz('.git/HEAD', 'ref\n');
  yaz('.claude/launch.json', '{}');
  yaz('public/.DS_Store', 'x');
  yaz('sunucu.log', 'log\n');
  yaz('paket/zorby-map-0.0.1-2026-01-01.zip', 'eski');
  return root;
}

test('paketle: haric kurallari', () => {
  for (const rel of ['data', 'data/sessions/a.json', 'raw/x', 'node_modules/a/b.js', 'docs/denetim', 'docs/denetim/A.md',
    'docs/build', 'docs/build/x.md',
    '.git/HEAD', '.gitignore', 'public/.DS_Store', 'paket/x.zip', 'npm-debug.log', 'deploy/.env', 'deploy/.gitignore']) {
    assert.equal(haricMi(rel), true, rel);
  }
  for (const rel of ['public/data/places.json', 'docs/SPEC.md', 'docs/builder.md', 'server/db.js', 'database.md', 'rawdata.txt',
    'docs/denetimler.md', 'tools/paketle.mjs', '.dockerignore', 'Dockerfile', 'deploy/compose.yaml', 'deploy/ornek.env']) {
    assert.equal(haricMi(rel), false, rel);
  }
});

test('paketle: sahte projede dosya listesi, surum ve tarihli ad, icerik birebir', () => {
  const root = sahteProje();
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-paket-cikti-'));
  try {
    const res = paketle({ root, outDir: out, tarih: new Date(2026, 10, 8, 12, 0, 0) });
    assert.equal(path.basename(res.file), 'zorby-map-9.8.7-2026-11-08.zip');
    assert.deepEqual(fs.readdirSync(out), ['zorby-map-9.8.7-2026-11-08.zip'], 'gecici dosya kalmamali');
    const kayitlar = zipOku(fs.readFileSync(res.file));
    const adlar = kayitlar.map((k) => k.name);
    assert.deepEqual(adlar, [
      'BENİ OKU.txt', 'Nomos Başlat.bat', 'README.md', 'docs/SPEC.md', 'ornekler/lebanon.kml',
      'package.json', 'public/data/places.json', 'public/index.html', 'server/index.js',
    ].map((n) => `${KOK_KLASOR}/${n}`));
    assert.deepEqual(res.files, adlar);
    for (const k of kayitlar) {
      assert.ok(k.flags & 0x0800, `${k.name}: UTF-8 bayragi`);
      const src = fs.readFileSync(path.join(root, ...k.name.slice(KOK_KLASOR.length + 1).split('/')));
      assert.ok(src.equals(k.data), `${k.name}: icerik`);
    }
    const hepsi = kayitlar.map((k) => k.data.toString('utf8')).join('\n');
    assert.ok(!hepsi.includes('KOMITE_SIRRI'), 'komite verisi pakete girmemeli');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('paketle: bos dosya ve sikismayan veri saklanir, sikisan deflate edilir', () => {
  const rnd = Buffer.alloc(4096);
  for (let i = 0; i < rnd.length; i++) rnd[i] = (i * 2654435761) >>> 24;
  const zip = zipYaz([
    { name: 'a/bos.txt', data: Buffer.alloc(0), mtime: new Date(2026, 0, 1) },
    { name: 'a/tekrar.txt', data: Buffer.from('nomos '.repeat(1000)), mtime: new Date(2026, 0, 1) },
    { name: 'a/rastgele.bin', data: rnd, mtime: new Date(1970, 0, 1) },
  ]);
  const k = zipOku(zip);
  assert.deepEqual(k.map((x) => x.name), ['a/bos.txt', 'a/tekrar.txt', 'a/rastgele.bin']);
  assert.equal(k[0].data.length, 0);
  assert.equal(k[1].data.toString(), 'nomos '.repeat(1000));
  assert.ok(k[2].data.equals(rnd));
  assert.ok(zip.length < 4096 + 6000, 'tekrarli metin sikismali');
  assert.equal(tarihDamgasi(new Date(2026, 0, 5)), '2026-01-05');
});

test('paketle: gercek projenin listesi uygulamayi ve public/data yi icerir, komite ve denetim dosyalarini icermez', () => {
  // data/ klasorunun icine girilmez: liste yalniz yurume kuraliyla uretilir (komiteler okunmaz)
  const list = paketDosyalari(ROOT);
  for (const need of ['package.json', 'package-lock.json', 'README.md', 'Nomos Başlat.bat', 'server/index.js', 'server/routes.js',
    'shared/visibility.js', 'public/index.html', 'public/data/places.json', 'public/data/countries-50m.geojson',
    // SPEC-v29 2.1: il tabanli ulke dosyasi ve taban sahiplik tablosu paylasim paketine girer
    'public/data/countries-il.geojson', 'public/data/admin1/owners.json',
    'tools/baslat.mjs', 'tools/paketle.mjs', 'Dockerfile', '.dockerignore', 'deploy/compose.yaml', 'deploy/Caddyfile',
    'tools/yedekle.sh']) {
    assert.ok(list.includes(need), `eksik: ${need}`);
  }
  for (const rel of list) {
    assert.ok(!/^(data|raw|node_modules|paket|\.git)(\/|$)/.test(rel), `haric olmaliydi: ${rel}`);
    assert.ok(!rel.startsWith('docs/denetim/'), `denetim dosyasi: ${rel}`);
    // tek istisna .dockerignore (yayin paketi); deploy/.env gibi noktali dosyalar asla
    if (rel !== '.dockerignore') assert.ok(!rel.split('/').some((p) => p.startsWith('.')), `noktali: ${rel}`);
  }
  assert.ok(list.some((r) => r.startsWith('public/js/')), 'istemci kodu');
});

test('paketle: gercek proje zip olarak yazilir ve liste zip ile ayni', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-paket-gercek-'));
  try {
    const res = paketle({ root: ROOT, outDir: out });
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    assert.match(path.basename(res.file), new RegExp(`^zorby-map-${pkg.version.replace(/\./g, '\\.')}-\\d{4}-\\d{2}-\\d{2}\\.zip$`));
    const kayitlar = zipOku(fs.readFileSync(res.file));
    assert.deepEqual(kayitlar.map((k) => k.name), res.files);
    assert.ok(res.files.includes(`${KOK_KLASOR}/public/data/places.json`));
    assert.ok(!res.files.some((n) => n.startsWith(`${KOK_KLASOR}/data/`)));
    const places = kayitlar.find((k) => k.name === `${KOK_KLASOR}/public/data/places.json`);
    assert.ok(places.data.equals(fs.readFileSync(path.join(ROOT, 'public', 'data', 'places.json'))));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
