// Zorby Map: kurgusal Model BM kriz haritasi. Kriz turu listesi icin ortak saf yardimcilar (SPEC-v15 2).
// "Onceki tur" tanimi tek yerde durur: tur sonu penceresi (roundend.js) ve bilanco araligi (panels/war-tally.js)
// ayni turu gormeli. Girdi snapshot:list yanitindaki basliklardir: { id, name, nameEn, createdAt, auto?, missing? }.
// panels/log.js bu turda kendi kopyasini (AUTO_SNAPSHOT_RE) tutar; test ikisinin ayni oldugunu denetler.

// Sunucunun otomatik "geri yukleme oncesi" goruntusu
export const AUTO_ROUND_RE = /^(Geri yükleme öncesi|Before restore)/i;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

export function isAutoRound(x) {
  if (!isObj(x)) return false;
  return x.auto === true || AUTO_ROUND_RE.test(String(x.name || '')) || AUTO_ROUND_RE.test(String(x.nameEn || ''));
}

export const ROUNDS_MAX = 50; // server/ops-helpers.js SNAPSHOT_MAX (test esitligi denetler)
// Liste doluysa yeni kayitta sunucunun dusurecegi kayit (server/ops-helpers.js addRound): en eski otomatik, yoksa en eski elle alinan
export function roundToDrop(list) {
  if (!Array.isArray(list) || list.length < ROUNDS_MAX) return null;
  return list.find((x) => isObj(x) && x.auto === true) || list[0];
}

// Elle kaydedilmis turlar (otomatik olmayanlar), listedeki sirayla
export function manualRounds(list) {
  return (Array.isArray(list) ? list : []).filter((x) => isObj(x) && typeof x.id === 'string' && !isAutoRound(x));
}

// v17 adlandirma: kayit adindaki numara. Yeni oneri "Kayıt N" / "Save point N"; eski komitelerin "Tur N sonu",
// "Tur N", "Round N", "End of round N" adlari da taninir (kullanici icerigi, oldugu gibi kalir). Yoksa 0.
export const ROUND_NAME_NUMBER_RE = /^\s*(?:Tur|Kayıt|Kayit|Round|End of round|Save point)\s+(\d{1,6})(?:\s+sonu)?\s*$/iu;

// SPEC-v48 A2: onerilen ad iki dilde yazilir; baska ad kullanicinindir, tek kutu
const GIVEN_NAME_RE = /^(?:Kayıt|Save point) (\d{1,6})$/u;
export function savePointNames(name) {
  const m = GIVEN_NAME_RE.exec(name);
  if (m) return { name: `Kayıt ${m[1]}`, nameEn: `Save point ${m[1]}` };
  return ['Kayıt noktası', 'Save point'].includes(name) ? { name: 'Kayıt noktası', nameEn: 'Save point' } : { name, nameEn: '' };
}

export function roundNameNumber(x) {
  if (!isObj(x)) return 0;
  let best = 0;
  for (const v of [x.name, x.nameEn]) {
    const m = ROUND_NAME_NUMBER_RE.exec(String(v || ''));
    if (m) best = Math.max(best, Number(m[1]));
  }
  return best;
}

// "Kayıt {n}" onerisindeki n: elle kaydedilmis kayit sayisi ile adlardaki en buyuk numaradan buyugu + 1
// (panels/log.js createSnapshot ayni yardimciyi kullanir)
export function nextRoundNumber(list) {
  const manual = manualRounds(list);
  return Math.max(manual.length, ...manual.map(roundNameNumber)) + 1;
}

// En yeni, elle kaydedilmis, dosyasi duran tur. excludeId (yeni kaydedilen tur) atlanir. Esit zamanda listede sonra
// gelen kazanir. Yoksa null.
export function previousRound(list, excludeId) {
  let best = null;
  for (const x of manualRounds(list)) {
    if (x.missing === true || x.id === excludeId) continue;
    const at = Number.isFinite(x.createdAt) ? x.createdAt : 0;
    const bestAt = best && Number.isFinite(best.createdAt) ? best.createdAt : 0;
    if (!best || at >= bestAt) best = x;
  }
  return best;
}
