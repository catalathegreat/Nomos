// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Firefox duman s10/s11 kararsizligi (v33 sonrasi):
// girisin hemen ardindan acilan hesap menusu kendiliginden kapaniyor, geri gelmiyordu. Neden: ust cubuk hesap dugmesini
// yeniden cizer (updateTopbar -> renderUserMenu; tam durum, profil ya da grup yamasi), hemen ardindan tembel yuklenen bir
// kol satir kaydeder; yeniden acma eski dugmeye bagliydi ve eski dugme belgede olmadigi icin menu acilmiyordu.
// Cozum: account-menu.js menuReopener; menu hep son cizilen dugmenin acicisiyla yeniden acilir ve dugme yeniden cizilince
// acik menu yeni dugmeye bagli yeniden acilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { menuReopener } from '../../public/js/account-menu.js';

// popupMenu benzeri sahte: acilan menu dugumu belgede (isConnected), close dugumu kaldirir
function fakeMenus() {
  const log = [];
  let open = null;
  const opener = (name) => () => {
    if (open) open.close();
    const node = { isConnected: true };
    const h = { node, by: name, close() { node.isConnected = false; log.push(`kapat:${name}`); if (open === h) open = null; } };
    open = h;
    log.push(`ac:${name}`);
    return h;
  };
  return { log, opener, get open() { return open; } };
}

test('menuReopener: yalniz acik menu yeniden acilir; once kapat sonra son acici', () => {
  const m = fakeMenus();
  const r = menuReopener();
  const ac1 = m.opener('dugme1');
  r.setOpener(() => r.opened(ac1()));
  assert.equal(r.refresh(), false, 'kapali menu: is yok');
  assert.deepEqual(m.log, []);
  r.opened(ac1());
  assert.equal(r.isOpen(), true);
  assert.equal(r.refresh(), true);
  assert.deepEqual(m.log, ['ac:dugme1', 'kapat:dugme1', 'ac:dugme1']);
  assert.equal(r.isOpen(), true);
  // kullanici menuyu kendisi kapatir (dis tik): sonraki kayit menuyu acmaz
  m.open.close();
  assert.equal(r.refresh(), false);
  assert.equal(m.open, null);
  r.opened(null); // ayni dugmeye ikinci tik popupMenu'den null doner
  assert.equal(r.isOpen(), false);
});

test('hata senaryosu: menu acik, dugme yeniden cizilir, ardindan satir kaydi gelir: menu acik kalir ve yeni dugmeye bagli', () => {
  const m = fakeMenus();
  const r = menuReopener();
  const ac1 = m.opener('dugme1');
  r.setOpener(() => r.opened(ac1()));
  r.opened(ac1()); // kullanici girisin hemen ardindan menuyu acti
  // updateTopbar -> renderUserMenu: yeni dugme, yeni acici; acik menu yeni dugmeye bagli yeniden acilir
  const ac2 = m.opener('dugme2');
  r.setOpener(() => r.opened(ac2()));
  assert.equal(r.refresh(), true);
  assert.equal(m.open.by, 'dugme2');
  // tembel kol satir kaydeder (onAccountMenuRowsChange): menu yine acik, yine yeni dugmede
  for (let i = 0; i < 5; i++) assert.equal(r.refresh(), true);
  assert.ok(m.open && m.open.node.isConnected, 'menu acik');
  assert.equal(m.open.by, 'dugme2');
});

test('main-account.js menuReopener kullanir: dugme cizilince acici guncellenir ve acik menu yenilenir', () => {
  const src = fs.readFileSync(new URL('../../public/js/main-account.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(src, /const userMenu = menuReopener\(\);/);
  assert.match(src, /userMenu\.setOpener\(openUserMenu\);\n(\s+\/\/[^\n]*\n)?\s+userMenu\.refresh\(\);/);
  // asil neden (izleme): fare basiliyken dugme yeniden cizilince click gelmiyordu. Dugme korunur, tik son aciciyi cagirir
  assert.match(src, /const fresh = !userBtn \|\| userBtn\.parentNode !== box;/);
  assert.match(src, /if \(btn\.dataset\.sig !== sig\) \{/, 'icerik yalniz degisince yenilenir');
  assert.match(src, /btn\.addEventListener\('click', \(\) => userMenu\.open\(\)\);/);
  const body = src.slice(src.indexOf('export function renderUserMenu()'));
  assert.doesNotMatch(body.slice(0, body.indexOf('const sig =')), /clear\(box\);\n\s+const me/, 'dugme her cizimde silinmez');
  assert.doesNotMatch(src, /cur\.anchor && cur\.anchor\.isConnected/, 'eski dugmeye bagli yeniden acma kalmadi');
});

test('menuReopener.open: dugmenin tiki hep son cizimin acicisini cagirir', () => {
  const r = menuReopener();
  const calls = [];
  r.open(); // acici yokken sessiz
  r.setOpener(() => calls.push(1));
  r.open();
  r.setOpener(() => calls.push(2)); // dugme korunur, acici yeni cizimden
  r.open();
  assert.deepEqual(calls, [1, 2]);
});
