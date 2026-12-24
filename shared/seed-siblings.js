// Zorby Map: kurgusal Model BM kriz haritasi. Bolunmus birliklerin ortak tahmin tohumu (docs/SPEC-v25.md 3.13). Saf, zararsiz kod.
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);

// 3.13: ayni tahmin tohumunu paylasan OTEKI ogeler (ids disinda). Gorunurluk, "goster" ve birlestirme pencerelerinin uyarisi sayar
export function seedSiblings(items, ids) {
  const all = list(items).filter(isObj);
  const want = new Set(list(ids));
  const keyOf = (it) => it.intelSeed || it.id;
  const keys = new Set(all.filter((it) => want.has(it.id)).map(keyOf));
  const shared = new Set(all.map((it) => it.intelSeed).filter(Boolean));
  return all.filter((it) => !want.has(it.id) && keys.has(keyOf(it)) && shared.has(keyOf(it))).map((it) => it.id);
}
