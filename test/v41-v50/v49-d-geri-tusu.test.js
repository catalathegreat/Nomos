// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol D, D-10: dokunmatikte geri tusu en ustteki pencereyi kapatir;
// baska yolla kapanan pencere gecmiste iz birakmaz. Sahte gecmis tarayici gibidir: pushState hemen, go() sonra islenir.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const H = { list: [null], at: 0, left: false, pushes: 0 };
const pops = [];
globalThis.addEventListener = (type, fn) => { if (type === 'popstate') pops.push(fn); };
globalThis.history = {
  get state() { return H.list[H.at]; },
  pushState(s) { H.pushes++; H.list = [...H.list.slice(0, H.at + 1), structuredClone(s)]; H.at++; },
  go(n) { setTimeout(() => { if (H.at + n < 0) { H.left = true; return; } if (!H.list[H.at + n] && H.list[H.at + n] !== null) return; H.at += n; for (const f of pops) f({}); }, 5); },
  back() { history.go(-1); },
};
const { trackModal } = await import('../../public/js/modal-back.js');
// sabit sure degil zamanlayici turlari: yuklu makinede de zincir (ac, git, olay, denkle) bitmis olur
const settle = async () => { for (let i = 0; i < 15; i++) await new Promise((ok) => setTimeout(ok, 6)); };
const open = (refuse = () => false) => {
  const w = { open: true };
  const off = trackModal(() => { if (!refuse()) w.close(); });
  w.close = () => { if (!w.open) return; w.open = false; off(); };
  return w;
};
const back = async () => { history.back(); await settle(); };

test('geri tusu pencereyi kapatir, sayfadan cikarmaz; sonraki geri tusu sayfadan cikar', async () => {
  const w = open(); await settle();
  assert.equal(H.at, 1);
  await back();
  assert.deepEqual([w.open, H.at, H.left], [false, 0, false]);
  await back();
  assert.equal(H.left, true);
  H.left = false;
});

test('dugme ya da Esc ile kapanan pencere adimini geri alir; ileri tusu bos adimda kalmaz', async () => {
  const w = open(); await settle();
  w.close(); await settle();
  assert.equal(H.at, 0);
  history.go(1); await settle();
  assert.equal(H.at, 0);
});

test('pencere icinden pencere: geri tusu sirayla kapatir', async () => {
  const a = open(); await settle();
  const b = open(); await settle();
  await back();
  assert.deepEqual([a.open, b.open, H.at], [true, false, 1]);
  await back();
  assert.deepEqual([a.open, H.at, H.left], [false, 0, false]);
});

test('biri kapanip oteki acilirken gecmis oynamaz', async () => {
  const a = open(); await settle();
  const before = H.pushes;
  a.close(); const b = open(); await settle();
  assert.deepEqual([H.pushes, H.at], [before, 1]);
  await back();
  assert.deepEqual([b.open, H.at], [false, 0]);
});

test('geri alinirken yeni pencere acilir: adim yine bir tane', async () => {
  const a = open(); await settle();
  a.close(); await new Promise((ok) => setTimeout(ok, 2)); const b = open(); await settle();
  assert.equal(H.at, 1);
  b.close(); await settle();
  assert.equal(H.at, 0);
});

test('kapanmayi reddeden pencere (kaydedilmemis metin, suren islem) acik kalir ve korumasi surer', async () => {
  let dirty = true;
  const w = open(() => dirty); await settle();
  await back();
  assert.deepEqual([w.open, H.at, H.left], [true, 1, false]);
  // reddeden pencere ustune soru acar: geri tusu once soruyu kapatir
  const ask = open(); await settle();
  await back();
  assert.deepEqual([ask.open, w.open, H.at], [false, true, 1]);
  dirty = false;
  await back();
  assert.deepEqual([w.open, H.at], [false, 0]);
});

test('sayfanin baska durum bilgisi korunur', async () => {
  H.list[0] = { x: 1 };
  const w = open(); await settle();
  assert.deepEqual(history.state, { x: 1, zmModal: 1 });
  w.close(); await settle();
  assert.deepEqual(history.state, { x: 1 });
});

test('sayfa pencere acikken yenilendiyse kalan adim kullaniciyi bir kez bosa bastirmaz', async () => {
  H.list = [null, { zmModal: 1 }]; H.at = 1; H.left = false;
  const n = pops.length;
  const fresh = await import('../../public/js/modal-back.js?yeni');
  pops.splice(0, n); // eski sayfanin dinleyicisi yok
  await back();
  assert.equal(H.left, true);
  // yeniden yuklenen sayfada acilan pencere var olan adimi kullanir
  H.list = [null, { zmModal: 1 }]; H.at = 1; H.left = false;
  const again = await import('../../public/js/modal-back.js?yeni2');
  pops.splice(0, 1);
  let shut = false;
  const off = again.trackModal(() => { shut = true; off(); }); await settle();
  assert.equal(H.at, 1);
  await back();
  assert.deepEqual([shut, H.at, H.left], [true, 0, false]);
  assert.ok(fresh);
});
