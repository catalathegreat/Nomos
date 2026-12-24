// Testlerde sabit bekleme ("40 ms bekle, sonra bak") yerine olay ya da kosul bekleyen yardimcilar (gelistirme plani 19).
// Dosya adi .test.js ile bitmez: npm test onu ayrica kosturmaz, testler ice aktarir.
//
// bariyer(istemci): istemcinin soketinden sunucuya ack'li bir istek gider ve yaniti beklenir. Socket.io ayni baglantida
// sirayi korur ve sunucu yayini (broadcast) op'un ack'inden once, ayni adimda yazar; bu yuzden bariyer dondugunde
// sunucunun bu istemciye o ana kadar gonderdigi her mesaj gelmistir. "Delegeye hicbir sey gitmedi" iddiasi bariyerden
// sonra kurulur: yavas makinede de yanlislikla gecmez. Istek bilinmeyen bir op turudur; sunucu onu iki dilli hatayla
// reddeder, oturum degismez. Kriz Masasi disindaki profillerde op sikligi sinirina (10 sn'de 50) sayilir.
//
// kosulBekle(fn): fn dogru (truthy) donene kadar kisa araliklarla yeniden bakar; donen degeri verir, sure dolarsa
// aciklamali hatayla duser. Sunucunun kendi zamanlayicisiyla olan isler (diske yazim, soket kopmasi, yeniden acilan
// surec) icin.

export const BARIYER_OP = 'test:bariyer';

export function bariyer(istemci, ms = 3000) {
  const sock = istemci && istemci.sock ? istemci.sock : istemci;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('bariyer: sunucu yanit vermedi')), ms);
    sock.emit('op', { kind: BARIYER_OP }, (res) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

// Birden cok istemci icin sirayla bariyer
export async function bariyerler(...istemciler) {
  for (const c of istemciler) await bariyer(c);
}

export async function kosulBekle(fn, { ms = 3000, aralik = 5, ne = 'kosul' } = {}) {
  const son = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > son) throw new Error(`${ne} ${ms} ms icinde saglanmadi`);
    await new Promise((r) => setTimeout(r, aralik));
  }
}
