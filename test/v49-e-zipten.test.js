// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol E, T-5: zip'in icinden (tek basina) acilan baslatici dosyasi
// Node'u suclamaz, zip'i cikarmayi soyler. Gecici klasorler Turkce karakterli; sunucu acilmaz, hicbir sey kurulmaz.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADLAR = ['Zorby Map Başlat', 'Zorby Map Yedekten Geri Yükle'];
const WIN = process.platform === 'win32';
const tmp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'zorby-Ödev ğüşıİç (1)-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }));
  return d;
};
// Her kosu gecici klasorden baslar, veri ve yedek yolu da oradadir: betik yanlis klasore duserse bile gercek veri klasorune ulasamaz
const kos = (d, cmd, args, opt = {}) => spawnSync(cmd, args, {
  cwd: d, encoding: 'utf8', timeout: 60000, ...opt,
  env: { ...process.env, ZORBY_NO_BROWSER: '1', ZORBY_NO_TUNNEL: '1', ZORBY_DATA_DIR: path.join(d, 'veri'), ZORBY_BACKUP_DIR: path.join(d, 'yedek'), ZORBY_PORT: '45999' },
});
const bat = (d, file) => kos(d, 'cmd.exe', ['/d', '/s', '/c', `""${file}""`], { input: 'HH\r\n', windowsVerbatimArguments: true });
const kabuk = (d, file) => kos(d, sh, [file.replaceAll('\\', '/')], { input: '' }); // Git sh'i $0'da / bekler
const sh = WIN ? ['C:\\Program Files\\Git\\usr\\bin\\sh.exe', 'sh'].find((c) => spawnSync(c, ['-c', 'exit 0']).status === 0) : '/bin/sh';
// Tam klasor benzetimi: gercek surum denetimi, yalniz adini yazan baslatici
function doldur(d) {
  fs.mkdirSync(path.join(d, 'tools'));
  for (const f of ['node-surumu.cjs', 'baslat-unix.sh']) fs.copyFileSync(path.join(ROOT, 'tools', f), path.join(d, 'tools', f));
  for (const f of ['baslat.mjs', 'yedek.mjs']) fs.writeFileSync(path.join(d, 'tools', f), `console.log('ACILDI ${f}', process.cwd().normalize('NFC') === ${JSON.stringify(fs.realpathSync(d))}.normalize('NFC'));\n`);
}

for (const ad of ADLAR) {
  test(`${ad}.bat: tek basina acilinca zip'i cikarmayi soyler; klasorde eskisi gibi acilir`, { skip: !WIN }, (t) => {
    const d = tmp(t);
    const file = path.join(d, `${ad}.bat`);
    fs.copyFileSync(path.join(ROOT, `${ad}.bat`), file);
    const r = bat(d, file);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /Once zip dosyasini bir klasore cikarin/);
    assert.match(r.stdout, /Extract the zip file to a folder first/);
    assert.doesNotMatch(r.stdout + r.stderr, /Node|kurulsun|MODULE_NOT_FOUND/);
    doldur(d);
    const ok = bat(d, file);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, ad === ADLAR[0] ? /ACILDI baslat\.mjs true/ : /ACILDI yedek\.mjs true/);
    assert.doesNotMatch(ok.stdout, /zip/i);
  });
  for (const uz of ['.command', '.sh']) {
    test(`${ad}${uz}: tek basina acilinca zip'i cikarmayi soyler; klasorde eskisi gibi acilir`, { skip: !sh }, (t) => {
      const d = tmp(t);
      const file = path.join(d, `${ad}${uz}`);
      fs.copyFileSync(path.join(ROOT, `${ad}${uz}`), file);
      const r = kabuk(d, file);
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stdout, /Önce zip dosyasını bir klasöre çıkarın/);
      assert.match(r.stdout, /Extract the zip file to a folder first/);
      assert.doesNotMatch(r.stderr, /No such file/);
      doldur(d);
      const ok = kabuk(d, file);
      assert.equal(ok.status, 0, ok.stdout + ok.stderr);
      assert.match(ok.stdout, /ACILDI baslat\.mjs true/);
    });
  }
}

test('dosya bicimi: .bat ASCII ve CRLF, kabuk dosyalari LF', () => {
  for (const ad of ADLAR) {
    const b = fs.readFileSync(path.join(ROOT, `${ad}.bat`));
    assert.ok(b.every((c) => c < 128), `${ad}.bat ASCII`);
    assert.equal(b.toString().split('\n').length, b.toString().split('\r\n').length, `${ad}.bat CRLF`);
    for (const uz of ['.command', '.sh']) assert.ok(!fs.readFileSync(path.join(ROOT, `${ad}${uz}`)).includes(13), `${ad}${uz} LF`);
  }
});
