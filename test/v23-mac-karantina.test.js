// Zorby Map: kurgusal Model BM kriz haritasi (gercek zamanli harita simulasyonu). Zararsiz egitim yazilimi.
// 23 Kasim: WhatsApp'tan gelen paket Mac'te "Zorby Map Başlat.command hasar gormus oldugu icin acilamiyor" dedi.
// Neden: macOS internetten (ozellikle korumali uygulamalardan) gelen imzasiz dosyalara karantina isareti koyar;
// imzasiz, calistirilabilir bir betik icin bu uyari "Yine de Ac" secenegi sunmaz. Zip saglamdir (0755, UTF-8 ad).
// Cozum: (1) BENİ OKU Mac adimlari once Terminal'den "sh" ile baslatmayi anlatir, uyari cikarsa Cop Sepeti'ne
// tasimadan "Vazgec" ve karantinayi kaldirma yolunu verir; (2) baslatici macOS'ta karantinali klasoru gorurse
// kullaniciya sorar, evet derse yalniz kendi klasorundeki isareti kaldirir (bir dahaki cift tik calissin).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const oku = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('mac karantina: BENİ OKU (TR/EN) hasar uyarisinda Cop Sepeti yerine Vazgec, Terminal ile sh ve xattr yolu', () => {
  const b = oku('BENİ OKU.txt').replace(/\r\n/g, '\n');
  const mac = b.split(/\nmacOS\n/);
  assert.equal(mac.length, 3, 'iki dilde birer macOS bolumu');
  for (const [i, bolum] of mac.slice(1).entries()) {
    const s = bolum.split(/\nLinux\n/)[0];
    const dil = i === 0 ? 'TR' : 'EN';
    assert.match(s, /sh "[^"\n]*Zorby Map Başlat\.command"/, `${dil}: Terminal'den sh ile baslatma`);
    assert.match(s, /xattr -dr com\.apple\.quarantine/, `${dil}: karantina kaldirma komutu`);
    assert.match(s, dil === 'TR' ? /hasar görmüş/ : /damaged/, `${dil}: uyarinin kendisi adiyla aniliyor`);
    assert.match(s, dil === 'TR' ? /Vazgeç/ : /Cancel/, `${dil}: Cop Sepeti'ne degil Vazgec'e basilir`);
  }
});

test('mac karantina: baslatici yalniz macOS\'ta, yalniz kendi klasoru icin ve sorarak karantinayi kaldirir', () => {
  const s = oku('tools/baslat-unix.sh');
  assert.match(s, /com\.apple\.quarantine/, 'karantina isaretine bakiyor');
  const blok = s.slice(s.indexOf('# v23 mac karantina'), s.indexOf('# v23 mac karantina sonu'));
  assert.ok(blok.length > 0, 'karantina blogu isaretli');
  assert.match(blok, /\[ "\$ISLETIM" = Darwin \]/, 'yalniz macOS');
  // kaldirma yalniz "if sor ..." evet dalinda; sorusuz kaldirma yok
  assert.match(blok, /\n\s*if \[ "\$DENEME" = 0 \] && sor "[^\n]*\n\s*if xattr -dr com\.apple\.quarantine "\$PWD"/,
    'deneme kipinde degilse ve soru evet ise yalniz proje klasoru');
  // --dry-run deneme kipi algilaniyor (hicbir sey degistirilmez)
  assert.match(s, /\*" --dry-run "\*\) DENEME=1 ;;/, '--dry-run deneme kipini acar');
  assert.equal((blok.match(/xattr -dr/g) || []).length, 1, 'tek kaldirma yeri');
  assert.doesNotMatch(blok, /sudo|spctl|--master-disable/, 'sistem guvenlik ayarina dokunulmaz');
  // blok node denetiminden once: Node yoksa da ipucu cikar
  assert.ok(s.indexOf('# v23 mac karantina') < s.indexOf('if ! command -v node'), 'node denetiminden once');
});

test('mac karantina: baslatici sozdizimi gecerli (sh -n)', { skip: spawnSync('sh', ['-c', 'true']).status !== 0 && 'sh yok' }, () => {
  const r = spawnSync('sh', ['-n', path.join(ROOT, 'tools/baslat-unix.sh')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});
