// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Yazilmayan dis iliski notrdur (SPEC-v46 O1): kartta satiri olmayan
// ulkeyle puan 5'tir, satir yazilmaz. Sunucu, motor ve istemci ayni kurali buradan okur.
import { offMap } from './gov.js';

export const NEUTRAL_SCORE = 5;

const rowsOf = (card) => (card && Array.isArray(card.relations) ? card.relations.filter((r) => r && Number.isFinite(r.score)) : []);
const codesOf = (card) => new Map(rowsOf(card).filter((r) => r.code).map((r) => [r.code, r.score]));
const namesOf = (card) => new Map(rowsOf(card).filter((r) => !r.code).map((r) => [r.name, r.score]));

// Durumu olan, haritada duran ve bu kartta satiri bulunmayan ulkeler. state: { govs, countries }
export function neutralCodes(state, owner, rows) {
  const have = new Set((rows || []).map((r) => r && r.code).filter(Boolean));
  return Object.keys((state && state.govs) || {}).filter((id) => id !== owner && !have.has(id) && !offMap(state, id));
}

// Yazimin iliski ortalamasina etkisi (puan): satir dogunca 5'ten yeni puana, silinince 5'e gecmis sayilir. Payda butun ulkelerdir; tek bir
// satir yazildi diye ortalama o satirin puani olmaz. Serbest adli satirin dogmasi ve silinmesi sarsinti degildir (SPEC-v39 4.2)
export function relationShift(old, card, state) {
  const [a, b] = [codesOf(old), codesOf(card)];
  const [p, q] = [namesOf(old), namesOf(card)];
  const score = (m, k) => (m.has(k) ? m.get(k) : NEUTRAL_SCORE);
  let sum = 0;
  for (const k of new Set([...a.keys(), ...b.keys()])) sum += score(b, k) - score(a, k);
  for (const [k, v] of q) if (p.has(k)) sum += v - p.get(k);
  const others = Object.keys((state && state.govs) || {}).filter((id) => id !== card.id && !offMap(state, id)).length;
  return sum ? sum / (Math.max(a.size, b.size, others) + q.size) : 0;
}
