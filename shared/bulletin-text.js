// Zorby Map: kurgusal Model BM kriz haritasi. Uygulamanin urettigi bulten metinleri icin ortak bicim (SPEC-v15 2).
// Tur sonu ozeti ve bilanco metni tek kutuda iki dilli gider: Turkce paragraf, bos satir, Ingilizce paragraf.
// Bu, kullanici icerigini iki kutuya bolmek degildir; tek metin alani vardir ve Kriz Masasi yayinlamadan once duzenler.

import { BULLETIN_TEXT_MAX } from './bulletins.js';

// Her paragrafa dusen karakter butcesi (aradaki iki satir sonu dusulur)
export function paragraphBudget(max = BULLETIN_TEXT_MAX) {
  const m = Number.isFinite(max) && max > 4 ? Math.floor(max) : BULLETIN_TEXT_MAX;
  return Math.floor((m - 2) / 2);
}

function cut(s, n) {
  const chars = Array.from(s);
  return chars.length <= n ? s : `${chars.slice(0, Math.max(0, n - 1)).join('').trimEnd()}…`;
}

// tr ve en paragraflarini birlestirir. Ikisi birlikte sigmiyorsa butcesini asan taraf sonundan kirpilir ("…"); oteki kisaysa kalan yeri ona
// kalir. Akilli kirpma ("ve 3 taraf daha", shared/civil.js newsText) cagiranin isidir; burasi yalniz son emniyet. Biri bossa oteki tek basina doner.
export function joinBilingual(tr, en, max = BULLETIN_TEXT_MAX) {
  const a = String(tr == null ? '' : tr).trim();
  const b = String(en == null ? '' : en).trim();
  const m = Number.isFinite(max) && max > 4 ? Math.floor(max) : BULLETIN_TEXT_MAX;
  if (!a || !b) return cut(a || b, m);
  const n = paragraphBudget(m);
  const room = (x) => Math.max(n, m - 2 - x.length);
  return `${cut(a, room(b))}\n\n${cut(b, room(a))}`;
}
