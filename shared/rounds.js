// Zorby Map: kurgusal Model BM kriz haritasi. Otomatik kriz turu tanima, sunucu ve istemci icin tek kopya (SPEC-v17
// 2.1, K-8). Bu turda yalniz yeni kod (A, B, C) kullanir; public/js/rounds.js, server/snapshots.js ve panels/log.js
// icindeki eski kopyalar yerinde kalir (test ayni karari verdiklerini denetler).

// Sunucunun otomatik "geri yukleme oncesi" turu (eski surum dosyalarinda auto alani yok, addan taninir)
export const AUTO_ROUND_RE = /^(Geri yükleme öncesi|Before restore)/i;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

export function isAutoRound(round) {
  if (!isObj(round)) return false;
  return round.auto === true || AUTO_ROUND_RE.test(String(round.name || '')) || AUTO_ROUND_RE.test(String(round.nameEn || ''));
}

// Elle kaydedilmis turlar (otomatik olmayanlar), listedeki sirayla
export function manualRounds(list) {
  return (Array.isArray(list) ? list : []).filter((x) => isObj(x) && typeof x.id === 'string' && !isAutoRound(x));
}
