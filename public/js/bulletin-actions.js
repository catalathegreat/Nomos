// Zorby Map: kurgusal Model BM kriz haritasi. Bulten kartinin islem satiri icin uzatma noktasi (SPEC-v16 2.3).
// Gelismeler paneli (panels/updates.js) Kriz Masasi kartinin islem satirina bulletinActionExtras(b, view) ile disaridan
// kayitli dugmeleri ekler. Kol B "Sunumda goster" dugmesini buradan kaydeder. Zararsiz arayuz kodu.
//
// Saglayici: fn(b, view) -> DOM dugumu ya da null. Hata firlatan saglayici yutulur (kart yine cizilir).

const providers = [];

export function registerBulletinAction(fn) {
  if (typeof fn === 'function') providers.push(fn);
}

// Doner: dugum dizisi (null, undefined ve hata atanlar atlanir). Kayit yokken bos dizi; kart bugunku gibi kalir.
export function bulletinActionExtras(b, view) {
  const out = [];
  for (const fn of providers) {
    try {
      const node = fn(b, view);
      if (node !== null && node !== undefined) out.push(node);
    } catch (e) {
      console.error('[bulten] islem satiri saglayicisi hata verdi', e);
    }
  }
  return out;
}
