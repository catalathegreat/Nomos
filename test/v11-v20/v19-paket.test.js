// v19 paket kolu (22 Kasim karari): klasor ya da zip oldugu gibi gonderilince Windows, macOS, Linux ve sunucuda calissin.
// Kapsam: Node surumu denetimi (tools/node-surumu.cjs), paket durumu ve deneme kipi (tools/baslat.mjs --dry-run),
// tarayici/pano/cloudflared komutlari isletim sistemine gore, macOS veri klasoru (server/data-home.js), zip'te
// calistirilabilir bit ve satir sonlari (tools/paketle.mjs), baslatici dosyalari, .gitattributes, deploy/ ornekleri.
// Hicbir test npm kurmaz, internete cikmaz ya da sunucu acmaz; gecici klasorler os.tmpdir() altinda.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { localDataDir } from '../../server/data-home.js';
import { paketle, zipYaz } from '../../tools/uretim/paketle.mjs';
import {
  paketDurumu, kurulumIsaretiYaz, KURULUM_ISARETI, tarayiciKomutu, panoKomutlari, cloudflaredYollari, portListesi,
} from '../../tools/baslat/baslat.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const { uygunMu, ENGINES } = require('../../tools/baslat/node-surumu.cjs');

const BAT = 'Nomos Başlat.bat';
const COMMAND = 'Nomos Başlat.command';
const SH = 'Nomos Başlat.sh';
const UNIX = 'tools/baslat-unix.sh';

function tmp(ad) {
  const base = path.join(os.tmpdir(), 'nomos-v19-paket');
  fs.mkdirSync(base, { recursive: true });
  return fs.mkdtempSync(path.join(base, `${ad}-`));
}
function yaz(root, rel, data) {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, data);
  return abs;
}
const oku = (rel) => fs.readFileSync(path.join(ROOT, ...rel.split('/')));

// Git Bash / sistem sh'i: yoksa kabuk testleri atlanir
function shYolu() {
  const adaylar = process.platform === 'win32'
    ? ['sh', 'C:\\Program Files\\Git\\usr\\bin\\sh.exe', 'C:\\Program Files\\Git\\bin\\sh.exe'] : ['sh', '/bin/sh'];
  for (const c of adaylar) {
    const r = spawnSync(c, ['-c', 'echo tamam'], { encoding: 'utf8' });
    if (!r.error && r.status === 0 && r.stdout.trim() === 'tamam') return c;
  }
  return null;
}
const SH_YOLU = shYolu();

// ------------------------------------------------------------------ Node surumu

test('node-surumu: package.json engines ile ayni kural, sinirlar dogru', () => {
  const pkg = JSON.parse(oku('package.json').toString('utf8'));
  assert.equal(ENGINES, pkg.engines.node, 'denetim kurali package.json engines ile ayni kalmali');
  for (const v of ['22.15.0', '22.20.1', '23.5.0', '23.11.0', '24.0.0', '24.19.0', '25.1.0', 'v24.1.0', '30.0.0']) {
    assert.equal(uygunMu(v), true, v);
  }
  for (const v of ['22.14.9', '22.0.0', '23.4.0', '20.18.0', '18.20.4', '16.0.0', '8.9.0', '', 'abc', undefined]) {
    assert.equal(uygunMu(v), false, String(v));
  }
});

test('node-surumu: bu Node ile 0 koduyla cikar, eski surum ES5 sozdizimiyle okunur', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'node-surumu.cjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  // Eski Node da dosyayi ayristirabilmeli: let/const, ok islevi, sablon dizgisi yok
  const src = oku('tools/node-surumu.cjs').toString('utf8').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(src, /\b(let|const|class)\s|=>|`/, 'node-surumu.cjs ES5 kalmali');
});

// ------------------------------------------------------------------ veri klasoru

test('localDataDir: macOS Application Support, eski ~/.local/share varsa o; Linux XDG ya da ~/.local/share; Windows ayni', () => {
  const yok = () => false;
  assert.equal(localDataDir({}, 'darwin', '/Users/a', yok), path.join('/Users/a', 'Library', 'Application Support', 'NomosMap', 'data'));
  // Geriye uyum: daha once ~/.local/share/zorby-map/data kullanilmissa yer degismez (komiteler kaybolmus gibi gorunmesin)
  const eski = path.join('/Users/a', '.local', 'share', 'zorby-map', 'data');
  assert.equal(localDataDir({}, 'darwin', '/Users/a', (p) => p === eski), eski);
  assert.equal(localDataDir({ XDG_DATA_HOME: '/x' }, 'darwin', '/Users/a', yok), path.join('/x', 'zorby-map', 'data'));
  assert.equal(localDataDir({ XDG_DATA_HOME: '/x' }, 'linux', '/h', yok), path.join('/x', 'zorby-map', 'data'));
  assert.equal(localDataDir({}, 'linux', '/h', yok), path.join('/h', '.local', 'share', 'zorby-map', 'data'));
  assert.equal(localDataDir({}, 'linux', '', yok), null);
  assert.equal(localDataDir({ LOCALAPPDATA: 'C:\\L' }, 'win32', 'C:\\H', yok), path.join('C:\\L', 'NomosMap', 'data'));
  assert.equal(localDataDir({}, 'win32', 'C:\\H', yok), null);
});

// ------------------------------------------------------------------ paket durumu

function sahteKurulum({ kur = true } = {}) {
  const root = tmp('kurulum');
  yaz(root, 'package.json', JSON.stringify({ name: 'zorby-map', version: '1.0.0', dependencies: { express: '^4' }, devDependencies: { 'socket.io-client': '^4' } }));
  yaz(root, 'package-lock.json', JSON.stringify({
    name: 'zorby-map', lockfileVersion: 3,
    packages: {
      '': { name: 'zorby-map' },
      'node_modules/express': { version: '4.22.3' },
      'node_modules/@turf/helpers': { version: '7.4.0' },
      'node_modules/express/node_modules/ms': { version: '2.0.0' },
      'node_modules/socket.io-client': { version: '4.8.4', dev: true },
      'node_modules/fsevents': { version: '2.3.3', optional: true },
      'node_modules/yalniz-dev-ya-da-istege-bagli': { version: '1.0.0', devOptional: true },
    },
  }));
  if (kur) {
    yaz(root, 'node_modules/express/package.json', '{"name":"express","version":"4.22.3"}');
    yaz(root, 'node_modules/@turf/helpers/package.json', '{"name":"@turf/helpers","version":"7.4.0"}');
    yaz(root, 'node_modules/express/node_modules/ms/package.json', '{"name":"ms","version":"2.0.0"}');
  }
  return root;
}

test('paketDurumu: tam kurulumda gerekmez; dev ve istege bagli paketler sayilmaz', () => {
  const root = sahteKurulum();
  try {
    const d = paketDurumu(root);
    assert.deepEqual({ gerekli: d.gerekli, eksik: d.eksik, uyumsuz: d.uyumsuz, platformFarki: d.platformFarki, baglanti: d.baglanti },
      { gerekli: false, eksik: [], uyumsuz: [], platformFarki: false, baglanti: false });
    assert.equal(d.komut, 'npm ci');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('paketDurumu: node_modules yok, eksik ya da eski surumlu paket kurulum ister', () => {
  const bos = sahteKurulum({ kur: false });
  const eksik = sahteKurulum();
  const eski = sahteKurulum();
  try {
    const a = paketDurumu(bos);
    assert.equal(a.gerekli, true);
    assert.deepEqual(a.eksik.sort(), ['@turf/helpers', 'express', 'express/node_modules/ms']);
    fs.rmSync(path.join(eksik, 'node_modules', '@turf'), { recursive: true });
    assert.deepEqual(paketDurumu(eksik).eksik, ['@turf/helpers']);
    // Yarim kopya: klasor var ama package.json yok
    fs.rmSync(path.join(eski, 'node_modules', 'express', 'node_modules', 'ms', 'package.json'));
    fs.writeFileSync(path.join(eski, 'node_modules', 'express', 'package.json'), '{"name":"express","version":"4.18.0"}');
    const c = paketDurumu(eski);
    assert.equal(c.gerekli, true);
    assert.deepEqual(c.uyumsuz, ['express']);
    assert.deepEqual(c.eksik, ['express/node_modules/ms']);
  } finally {
    for (const r of [bos, eksik, eski]) fs.rmSync(r, { recursive: true, force: true });
  }
});

test('paketDurumu: kilit dosyasi yoksa package.json dependencies denetlenir ve npm install onerilir', () => {
  const root = sahteKurulum();
  try {
    fs.rmSync(path.join(root, 'package-lock.json'));
    let d = paketDurumu(root);
    assert.equal(d.gerekli, false);
    assert.equal(d.komut, 'npm install');
    fs.rmSync(path.join(root, 'node_modules', 'express'), { recursive: true });
    d = paketDurumu(root);
    assert.deepEqual(d.eksik, ['express']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('paketDurumu: yerel derlenen paket varsa baska isletim sisteminin kurulumu yenilenir, saf JS kurulum tasinir', () => {
  const root = sahteKurulum();
  try {
    // Saf JS: isaret baska isletim sisteminden olsa da kurulum gecerli (internet istemeden acilir)
    kurulumIsaretiYaz(root, { platform: 'win32', arch: 'x64' });
    assert.equal(paketDurumu(root, { platform: 'darwin', arch: 'arm64' }).gerekli, false);
    const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
    lock.packages['node_modules/express'].hasInstallScript = true;
    fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify(lock));
    let d = paketDurumu(root, { platform: 'darwin', arch: 'arm64' });
    assert.equal(d.platformFarki, true);
    assert.equal(d.gerekli, true);
    assert.equal(paketDurumu(root, { platform: 'win32', arch: 'x64' }).gerekli, false, 'ayni isletim sisteminde gecerli');
    // Isaret yoksa (elle kopyalanmis klasor) yerel derlenen paket icin bilinmiyor sayilir: yenilenir
    fs.rmSync(path.join(root, 'node_modules', KURULUM_ISARETI));
    d = paketDurumu(root, { platform: 'win32', arch: 'x64' });
    assert.equal(d.platformFarki, true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('paketDurumu: node_modules bir bag (junction/symlink) ise baglanti bildirilir', () => {
  const root = sahteKurulum();
  const hedef = sahteKurulum();
  try {
    fs.rmSync(path.join(root, 'node_modules'), { recursive: true });
    fs.symlinkSync(path.join(hedef, 'node_modules'), path.join(root, 'node_modules'), 'junction');
    const d = paketDurumu(root);
    assert.equal(d.baglanti, true);
    assert.equal(d.gerekli, false);
  } finally {
    fs.rmSync(path.join(root, 'node_modules'), { force: true });
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(hedef, { recursive: true, force: true });
  }
});

test('paketDurumu: bu projenin kurulumu tam (gercek package-lock.json)', () => {
  const d = paketDurumu(ROOT);
  assert.deepEqual(d.eksik, []);
  assert.deepEqual(d.uyumsuz, []);
  assert.equal(d.toplam > 100, true, `kilitte zorunlu paket sayisi ${d.toplam}`);
});

// ------------------------------------------------------------------ isletim sistemine gore komutlar

test('tarayici, pano ve cloudflared komutlari isletim sistemine gore', () => {
  const u = 'http://localhost:3000';
  assert.deepEqual(tarayiciKomutu(u, 'win32'), { cmd: 'cmd', args: ['/c', 'start', '', u] });
  assert.deepEqual(tarayiciKomutu(u, 'darwin'), { cmd: 'open', args: [u] });
  assert.deepEqual(tarayiciKomutu(u, 'linux'), { cmd: 'xdg-open', args: [u] });
  assert.deepEqual(panoKomutlari('darwin').map((k) => k.cmd), ['pbcopy']);
  assert.deepEqual(panoKomutlari('linux').map((k) => k.cmd), ['wl-copy', 'xclip', 'xsel']);
  assert.ok(cloudflaredYollari('darwin').includes('/opt/homebrew/bin/cloudflared'));
  assert.ok(cloudflaredYollari('linux').includes('/usr/bin/cloudflared'));
  assert.ok(cloudflaredYollari('win32').some((p) => /Program Files/.test(p)));
});

test('portListesi: varsayilan 3000-3003 ve 3080; NOMOS_PORT verilmisse yalniz o', () => {
  assert.deepEqual(portListesi({}), [3000, 3001, 3002, 3003, 3080]);
  assert.deepEqual(portListesi({ NOMOS_PORT: '3285' }), [3285]);
  assert.deepEqual(portListesi({ NOMOS_PORT: 'abc' }), [3000, 3001, 3002, 3003, 3080]);
  assert.deepEqual(portListesi({ NOMOS_PORT: '70000' }), [3000, 3001, 3002, 3003, 3080]);
});

// ------------------------------------------------------------------ deneme kipi

function denemeOrtami(dataDir) {
  return { ...process.env, NOMOS_DATA_DIR: dataDir, NOMOS_NO_TUNNEL: '1', NOMOS_NO_BROWSER: '1', NOMOS_PORT: '3286' };
}

test('baslat --dry-run: plani yazar, hicbir sey kurmaz, sunucu acmaz, veri klasorune yazmaz', () => {
  const data = tmp('deneme-veri');
  try {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'baslat.mjs'), '--dry-run'], { encoding: 'utf8', env: denemeOrtami(data), timeout: 60000 });
    assert.equal(r.status, 0, r.stderr + r.stdout);
    for (const s of ['Deneme kipi', 'Dry run', 'Node.js', 'Paketler', 'Packages', data, '3286', 'cloudflared']) {
      assert.ok(r.stdout.includes(s), `ciktida yok: ${s}\n${r.stdout}`);
    }
    assert.deepEqual(fs.readdirSync(data), [], 'deneme kipi veri klasorune dokunmamali');
  } finally { fs.rmSync(data, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------ zip: calistirilabilir bit ve satir sonu

function zipKayitlari(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = {};
  for (let i = 0; i < count; i++) {
    const madeBy = buf.readUInt16LE(p + 4);
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const ext = buf.readUInt32LE(p + 38);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    const lnlen = buf.readUInt16LE(off + 26);
    const lxlen = buf.readUInt16LE(off + 28);
    const body = buf.subarray(off + 30 + lnlen + lxlen, off + 30 + lnlen + lxlen + csize);
    out[name] = { madeBy, mode: ext >>> 16, data: method === 8 ? zlib.inflateRawSync(body) : Buffer.from(body) };
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

test('paketle: .sh ve .command 0755 ve LF, .bat CRLF, digerleri 0644 ve birebir; zip Unix yapimli', () => {
  const root = tmp('zip-kok');
  const out = tmp('zip-cikti');
  try {
    yaz(root, 'package.json', '{"name":"zorby-map","version":"1.2.3"}\n');
    yaz(root, BAT, '@echo off\nnode tools\\baslat.mjs\r\n:etiket\n');
    yaz(root, COMMAND, '#!/bin/sh\r\nexec sh tools/baslat-unix.sh\r\n');
    yaz(root, SH, '#!/bin/sh\nexec sh tools/baslat-unix.sh\n');
    yaz(root, UNIX, '#!/bin/sh\r\necho a\r\n');
    yaz(root, 'deploy/kurulum.sh', '#!/bin/sh\necho b\n');
    yaz(root, 'BENİ OKU.txt', 'satir\r\nsatir\r\n');
    yaz(root, 'server/index.js', 'a\r\nb\n');
    const res = paketle({ root, outDir: out, tarih: new Date(2026, 10, 22) });
    const k = zipKayitlari(fs.readFileSync(res.file));
    const z = (rel) => k[`zorby-map/${rel}`];
    for (const rel of [COMMAND, SH, UNIX, 'deploy/kurulum.sh']) {
      assert.equal(z(rel).mode, 0o100755, `${rel}: mod ${z(rel).mode.toString(8)}`);
      assert.ok(!z(rel).data.includes(0x0d), `${rel}: CR kalmamali`);
      assert.ok(z(rel).data.toString('utf8').startsWith('#!/bin/sh\n'), rel);
    }
    assert.equal(z(BAT).mode, 0o100644);
    assert.equal(z(BAT).data.toString('utf8'), '@echo off\r\nnode tools\\baslat.mjs\r\n:etiket\r\n', '.bat her satirda CRLF');
    for (const rel of ['package.json', 'BENİ OKU.txt', 'server/index.js']) {
      assert.equal(z(rel).mode, 0o100644, rel);
      assert.ok(z(rel).data.equals(fs.readFileSync(path.join(root, ...rel.split('/')))), `${rel}: icerik birebir`);
    }
    for (const e of Object.values(k)) assert.equal(e.madeBy >> 8, 3, 'yapan sistem Unix (3): macOS ve Linux modu okur');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('zipYaz: mode verilmeyen kayit 0644', () => {
  const k = zipKayitlari(zipYaz([{ name: 'a/b.txt', data: Buffer.from('x'), mtime: new Date(2026, 0, 1) }]));
  assert.equal(k['a/b.txt'].mode, 0o100644);
});

test('paketle: gercek projenin zipinde baslaticilar calistirilabilir, LF ve pakette', () => {
  const out = tmp('zip-gercek');
  try {
    const res = paketle({ root: ROOT, outDir: out });
    const k = zipKayitlari(fs.readFileSync(res.file));
    for (const rel of [COMMAND, SH, UNIX, 'tools/yedekle.sh']) {
      const e = k[`zorby-map/${rel}`];
      assert.ok(e, `pakette yok: ${rel}`);
      assert.equal(e.mode, 0o100755, rel);
      assert.ok(!e.data.includes(0x0d), `${rel}: CR`);
    }
    for (const rel of [BAT, 'tools/node-surumu.cjs', 'deploy/zorby-map.service', 'deploy/Caddyfile.node', 'deploy/zorby-map.env.ornek']) {
      assert.ok(k[`zorby-map/${rel}`], `pakette yok: ${rel}`);
    }
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------ baslatici dosyalari

test('baslaticilar: .bat CRLF ve surum denetimli, .command/.sh LF ve ortak betigi cagirir', () => {
  const bat = oku(BAT).toString('utf8');
  assert.ok(!/[^\r]\n/.test(bat), '.bat her satiri CRLF');
  assert.match(bat, /node tools\\node-surumu\.cjs/);
  assert.match(bat, /node tools\\baslat\.mjs %\*/);
  for (const rel of [COMMAND, SH, UNIX]) {
    const s = oku(rel).toString('utf8');
    assert.ok(s.startsWith('#!/bin/sh\n'), `${rel}: #!/bin/sh`);
    assert.ok(!s.includes('\r'), `${rel}: CR olmamali`);
  }
  for (const rel of [COMMAND, SH]) assert.match(oku(rel).toString('utf8'), /tools\/baslat-unix\.sh/);
  const unix = oku(UNIX).toString('utf8');
  for (const s of ['tools/node-surumu.cjs', 'tools/baslat.mjs', 'brew install node', 'https://nodejs.org']) {
    assert.ok(unix.includes(s), `${UNIX}: ${s}`);
  }
});

test('.gitattributes: kabuk betikleri LF, .bat oldugu gibi; git dizininde calistirilabilir bit', (t) => {
  // 1. gecis P-5: paketten acilan kopyada .gitattributes yoktur (tools/paketle.mjs noktali yollari almaz); atlanir
  if (!fs.existsSync(path.join(ROOT, '.gitattributes'))) { t.skip('paket kopyasi: .gitattributes yok'); return; }
  const ga = oku('.gitattributes').toString('utf8');
  assert.match(ga, /^\*\.sh\s+text\s+eol=lf$/m);
  assert.match(ga, /^\*\.command\s+text\s+eol=lf$/m);
  assert.match(ga, /^\*\.bat\s+-text$/m);
  const r = spawnSync('git', ['ls-files', '-s', '--', COMMAND, SH, UNIX, 'tools/yedekle.sh'], { cwd: ROOT, encoding: 'utf8' });
  if (r.error || r.status !== 0 || !r.stdout.trim()) return; // git yoksa (zip'ten acilmis kopya) atlanir
  const satirlar = r.stdout.trim().split('\n');
  assert.equal(satirlar.length, 4, r.stdout);
  for (const s of satirlar) assert.match(s, /^100755 /, s);
});

test('kabuk betikleri sh -n ile ayristirilir', { skip: !SH_YOLU && 'sh yok' }, () => {
  for (const rel of [COMMAND, SH, UNIX, 'tools/yedekle.sh']) {
    const r = spawnSync(SH_YOLU, ['-n', rel], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, `${rel}: ${r.stderr}`);
  }
});

// Kabukta calistirma: Node'u PATH'ten cikarip (sh'in kendi klasoru kalir) ya da sahte eski Node koyup baslaticinin
// iki dilli yonlendirmesini ve cikis kodunu dener. Girdi terminal olmadigi icin soru sorulmaz, "Enter" beklenmez.
function shKlasoru() {
  if (path.isAbsolute(SH_YOLU)) return path.dirname(SH_YOLU);
  const komut = process.platform === 'win32' ? 'cygpath -w "$(dirname "$(command -v sh)")"' : 'dirname "$(command -v sh)"';
  return spawnSync(SH_YOLU, ['-c', komut], { encoding: 'utf8' }).stdout.trim();
}
// Ortamdaki PATH'i (Windows'ta Path de olabilir) tek bir PATH ile degistirir
function yalnizPath(p, env = process.env) {
  const out = { ...env };
  for (const k of Object.keys(out)) if (k.toLowerCase() === 'path') delete out[k];
  out.PATH = p;
  return out;
}
// sh'e verilecek betik yolu: Windows'ta ters bolu yerine / (Git Bash ikisini de acar, $0 icinde / arar)
const shYol = (p) => p.split(path.sep).join('/');
// betik macOS'ta /opt/homebrew/bin ve /usr/local/bin klasorlerini PATH'e ekler; oralarda node varsa "Node yok" denemesi gercek sunucuyu baslatir
const SISTEM_NODE_YOLU = ['/opt/homebrew/bin/node', '/usr/local/bin/node'].some((p) => fs.existsSync(p));

test('unix baslatici: Node yoksa iki dilli kurulum yolunu yazar ve 1 ile cikar', { skip: !SH_YOLU ? 'sh yok' : SISTEM_NODE_YOLU && 'makinede PATH e eklenen yolda node var' }, () => {
  const bin = shKlasoru();
  const r = spawnSync(SH_YOLU, [UNIX], { cwd: ROOT, encoding: 'utf8', env: yalnizPath(bin), input: '' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const s = r.stdout + r.stderr;
  assert.match(s, /Node\.js/);
  assert.match(s, /gerekiyor/);
  assert.match(s, /needs/);
  assert.match(s, /https:\/\/nodejs\.org/);
});

test('unix baslatici: eski Node surumunu ayirir, kurulum yolunu yazar ve 1 ile cikar', { skip: !SH_YOLU && 'sh yok' }, () => {
  const bin = tmp('sahte-node');
  try {
    // Sahte node: surum denetiminde eski Node gibi davranir (1 ile cikar)
    yaz(bin, 'node', '#!/bin/sh\nif [ "$1" = "tools/node-surumu.cjs" ]; then echo "  v18.20.4 eski / too old"; exit 1; fi\necho "baslat calismamali"; exit 7\n');
    fs.chmodSync(path.join(bin, 'node'), 0o755);
    const p = `${bin}${path.delimiter}${shKlasoru()}`;
    const r = spawnSync(SH_YOLU, ['-c', `PATH="$(cygpath -u -p '${p}' 2>/dev/null || echo '${p}')"; export PATH; exec sh ${UNIX}`],
      { cwd: ROOT, encoding: 'utf8', input: '' });
    const s = r.stdout + r.stderr;
    assert.equal(r.status, 1, s);
    assert.match(s, /v18\.20\.4/);
    assert.doesNotMatch(s, /baslat calismamali/);
    assert.match(s, /https:\/\/nodejs\.org/);
  } finally { fs.rmSync(bin, { recursive: true, force: true }); }
});

test('unix baslatici: .sh ve .command sarmalayicilari --dry-run ile baslat.mjs deneme kipine ulasir', { skip: !SH_YOLU && 'sh yok' }, () => {
  const data = tmp('sh-deneme');
  try {
    // cwd bilerek baska klasor: sarmalayici kendi klasorune gecmeli (macOS'ta cift tik ev klasorunde baslar)
    for (const rel of [SH, COMMAND]) {
      const sonuc = spawnSync(SH_YOLU, [shYol(path.join(ROOT, rel)), '--dry-run'], { cwd: os.tmpdir(), encoding: 'utf8', env: denemeOrtami(data), input: '', timeout: 60000 });
      assert.equal(sonuc.status, 0, `${rel}: ${sonuc.stdout}${sonuc.stderr}`);
      assert.match(sonuc.stdout, /Deneme kipi/, rel);
    }
    assert.deepEqual(fs.readdirSync(data), []);
  } finally { fs.rmSync(data, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------ deploy/ ornekleri

test('deploy: systemd birimi Docker imajinin ayarlarini tasir; Caddy ornegi yerel porta gider', () => {
  const unit = oku('deploy/zorby-map.service').toString('utf8');
  for (const s of ['Environment=NODE_ENV=production', 'Environment=HOST=127.0.0.1', 'Environment=NOMOS_DATA_DIR=/var/lib/zorby-map',
    'Environment=NOMOS_NO_LAN=1', 'Environment=NOMOS_CSP=1', 'Environment=TRUST_PROXY=1', 'EnvironmentFile=/etc/zorby-map/zorby-map.env',
    'ExecStart=/usr/bin/node server/index.js', 'KillSignal=SIGTERM', 'TimeoutStopSec=30', 'StateDirectory=zorby-map', 'User=nomos',
    'WorkingDirectory=/opt/zorby-map', 'Restart=on-failure', 'WantedBy=multi-user.target']) {
    assert.ok(unit.includes(s), `birimde yok: ${s}`);
  }
  assert.ok(!unit.includes('\r'), 'birim LF');
  const env = oku('deploy/zorby-map.env.ornek').toString('utf8');
  assert.match(env, /^NOMOS_SETUP_KEY=buraya-uzun-rastgele-bir-anahtar-yazin$/m, 'ornek anahtarla sunucu acilmaz (isSampleSetupKey)');
  assert.match(env, /^NOMOS_PUBLIC_URL=https:\/\//m);
  const caddy = oku('deploy/Caddyfile.node').toString('utf8');
  assert.match(caddy, /reverse_proxy 127\.0\.0\.1:3000/);
  assert.doesNotMatch(caddy, /^\s*log\b/m, 'erisim gunlugu kapali (zt jetonu)');
  // Docker imaji ayni ayarlarla kalir
  const df = oku('Dockerfile').toString('utf8');
  for (const s of ['NODE_ENV=production', 'NOMOS_DATA_DIR=/data', 'NOMOS_NO_LAN=1', 'NOMOS_CSP=1']) assert.ok(df.includes(s), `Dockerfile: ${s}`);
});
