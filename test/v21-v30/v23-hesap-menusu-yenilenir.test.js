// Nomos: kurgusal Model BM kriz haritasi (gercek zamanli harita simulasyonu). Zararsiz egitim yazilimi.
// 23 Kasim: Firefox duman kosusunda s10 seyrek dustu: hesap menusu girisin hemen ardindan acilinca "Sablon dosyasi
// indir" satiri yoktu. Neden: sablon ve kronoloji satirlari tembel yuklenen kollardan registerAccountMenuRows ile
// gelir; menu bu kayittan once acildiysa acik kaldigi surece satir eklenmiyordu (yavas telefonda kullanici da gorur).
// Cozum: account-menu.js kayit degisimini duyurur; main-account.js acik hesap menusunu kapatip yeni satirlarla
// yeniden acar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerAccountMenuRows, accountMenuRows, onAccountMenuRowsChange } from '../../public/js/account-menu.js';

test('hesap menusu: yeni satir kaydi dinleyicilere duyurulur; aboneligi birakan haber almaz', () => {
  const gelen = [];
  const birak = onAccountMenuRowsChange((section) => gelen.push(section));
  registerAccountMenuRows('file', () => [{ label: 'deneme' }]);
  assert.deepEqual(gelen, ['file']);
  assert.ok(accountMenuRows('file', {}).some((r) => r.label === 'deneme'));
  // gecersiz kayit duyurulmaz
  registerAccountMenuRows('yok', () => []);
  registerAccountMenuRows('file', 'islev degil');
  assert.deepEqual(gelen, ['file']);
  // hata atan dinleyici digerlerini ve kaydi bozmaz
  const birak2 = onAccountMenuRowsChange(() => { throw new Error('dinleyici hatasi'); });
  const orijinal = console.error;
  console.error = () => {};
  try { registerAccountMenuRows('view', () => []); } finally { console.error = orijinal; }
  assert.deepEqual(gelen, ['file', 'view']);
  birak();
  birak2();
  registerAccountMenuRows('committee', () => []);
  assert.deepEqual(gelen, ['file', 'view'], 'birakilan abonelik haber almaz');
});

test('hesap menusu: main-account.js acik menuyu yeni satirlar gelince kapatip yeniden acar', () => {
  const src = fs.readFileSync(new URL('../../public/js/main-account.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(src, /import \{[^}]*onAccountMenuRowsChange[^}]*\} from '\.\/account-menu\.js'/);
  assert.match(src, /onAccountMenuRowsChange\(/, 'kayit degisimine abone');
  // v33 sonrasi: yeniden acma menuReopener'da (yalniz acik menu, once kapat sonra son dugmenin acicisi; davranis testi
  // v34-hesap-menusu-dugme.test.js)
  assert.match(src, /onAccountMenuRowsChange\(\(\) => \{ userMenu\.refresh\(\); \}\);/, 'kayit degisiminde acik menu yenilenir');
  assert.match(src, /userMenu\.opened\(handle\);/, 'acilan menu kaydedilir');
});
