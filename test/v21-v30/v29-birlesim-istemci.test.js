// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v29 birlesim dikisleri, istemci: il aktarma
// girisleri komitenin tabanini (settings.borderBase, kol A) okur ve yuklu ulke dosyasinin tabanini da bekler. Gecirmeden
// hemen sonra yeni dosya inene kadar (countries-core switchBorderBase) giris sonuk ve nedenli; dosya inince acilir. Kayit
// dugmesi de ayni karari son anda yeniden sorar (pencere acikken taban degisebilir: Geri al, ikinci masa). Sahne:
// v25-komutanlik-ortak.js (sahte DOM ve store).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ctx, setWorld, delegateWorld, map } from '../yardimcilar/v25-komutanlik-ortak.js';

const PT = await import('../../public/js/province-transfer-ui.js');
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const IL = { id: 's_k3', rev: 1, name: 'Deneme', settings: { borderBase: 'il' } };
let core;

before(async () => {
  setWorld();
  core = await import('../../public/js/countries-core.js');
  try { core.initCountries({ ...ctx(), map }); } catch { /* L.canvas sahnede yok */ }
});

test('dikis: giris karari taban ayari + yuklu dosyanin tabani; gecis surerken sonuk ve nedenli, dosya inince acik', () => {
  const R = PT.transferBlockReason;
  const il = { borderBase: 'il' };
  assert.match(R({ fullAdmin: false, settings: il, loaded: true, loadedBase: 'il' }), /yalnız Kriz Masası/);
  assert.match(R({ fullAdmin: true, settings: {}, loaded: true, loadedBase: '' }), /eski sınır verisini kullanıyor/);
  assert.match(R({ fullAdmin: true, settings: { borderBase: '50m' }, loaded: true, loadedBase: '' }), /eski sınır verisini kullanıyor/);
  assert.match(R({ fullAdmin: true, settings: il, loaded: false, loadedBase: null }), /henüz yüklenmedi/);
  // gecirme yazildi, yeni dosya henuz inmedi: ulke geometrileri hala 50m (il aktarma denetimi bunlarla yanlis duserdi)
  assert.match(R({ fullAdmin: true, settings: il, loaded: true, loadedBase: '' }), /yeni sınır verisine geçiyor/);
  assert.equal(R({ fullAdmin: true, settings: il, loaded: true, loadedBase: 'il' }), '');
  // geri alma: ayar eski tabana dondu, il dosyasi hala yuklu
  assert.match(R({ fullAdmin: true, settings: {}, loaded: true, loadedBase: 'il' }), /eski sınır verisini kullanıyor/);
});

test('dikis: provinceTransferBlocked cekirdegin yuklu tabanini okur (loadedBorderBase); sahnede henuz yuklu degil', () => {
  assert.equal(typeof core.loadedBorderBase, 'function');
  assert.equal(core.loadedBorderBase(), null, 'sahnede ulke dosyasi inmedi');
  setWorld({ session: IL });
  assert.match(PT.provinceTransferBlocked(), /henüz yüklenmedi/);
  setWorld();
  assert.match(PT.provinceTransferBlocked(), /eski sınır verisini kullanıyor/);
  delegateWorld();
  assert.match(PT.provinceTransferBlocked(), /yalnız Kriz Masası/);
  setWorld();
  const src = read('public/js/province-transfer-ui.js');
  assert.match(src.slice(src.indexOf('export function provinceTransferBlocked')), /loadedBase: loadedBorderBase\(\)/);
});

test('dikis: Ver dugmesi kayittan once karari yeniden sorar; sonukse kayit yok, neden pencerede', () => {
  const src = read('public/js/province-transfer-ui.js');
  const click = src.slice(src.indexOf("{ label: t('Ver', 'Give'), kind: 'primary', onClick: async () => {"));
  const body = click.slice(0, click.indexOf('applyProvinceTransfer('));
  assert.match(body, /const blocked = provinceTransferBlocked\(\);\n\s+if \(blocked\) \{ error\.textContent = blocked; error\.hidden = false; return false; \}/);
  assert.ok(body.indexOf('provinceTransferBlocked()') < body.indexOf('computeFor('), 'hesaptan once');
});

test('dikis: pencere acilisindaki "ili goster" ucusu, harita arada oynatildiysa yapilmaz (s31 firefox yarisi)', () => {
  // Acilistan 60 ms sonra secili il gorunmuyorsa harita ona ucar. Kullanici (ya da duman senaryosu) bu arada haritayi
  // kaydirdiysa ucus onun yerini bozuyordu: firefox tam takiminda "Haritadan sec" tiki Kilis yerine Halep'e dustu.
  const src = read('public/js/province-transfer-ui.js');
  const open = src.slice(src.indexOf('onOpen: (m) => {'), src.indexOf('} finally {', src.indexOf('onOpen: (m) => {')));
  assert.match(open, /const openedAt = viewKey\(\);/);
  assert.match(open, /if \(preview\) setTimeout\(\(\) => \{ if \(preview && viewKey\(\) === openedAt\) showOnMap\(preview\); \}, 60\);/);
});
