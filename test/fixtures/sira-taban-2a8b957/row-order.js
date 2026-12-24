// SPEC-v27 1.6 bekcisi: 2a8b957'deki shared/row-order.js dosyasinin donmus kopyasi (degisiklik yok). v26 bolmesinin sira kaydini
// (komutanligin command.order'i) testte birebir uretmek icin (test/v27-satir-sirasi.test.js, v26 parcalari). Degistirme.
// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birlik satirlarinin sirasi (docs/SPEC-v26.md 3).
// Bolme ve birlestirme ayni islevleri kullanir; onizleme (istemci) ve sunucu ayni sonucu verir. Saf kod; hicbir islev firlatmaz,
// hicbir modulu ice aktarmaz. Sayilar oyun puanidir.
//
// Sira kaydi (komutanligin command.order'i, istege bagli, delegeye gitmez):
//   { forces?: [typeId], repairs?: [anahtar], recovering?: [anahtar], embarked?: { gemiTuru: [typeId] } }
// anahtar: tarihsiz satirda typeId, tarihlide `${typeId}|${readyOn}` (normalizeRepairs'in birlestirme anahtari).

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);

export const ORDER_LISTS = Object.freeze(['forces', 'repairs', 'recovering']);

// Satirin sira anahtari
export const rowKey = (x) => (isObj(x) ? (x.readyOn ? `${x.typeId}|${x.readyOn}` : x.typeId) : '');
export const keysOf = (rows) => list(rows).filter(isObj).map(rowKey);

// Siralarin ortak sirasi. seqs: anahtar dizileri, oncelik sirasiyla. Her dizinin kendi sirasi korunur (ardisik iki anahtar bir kenar);
// birden cok anahtar siradaysa onceligi yuksek olan (ilk goruldugu dizi ve yer) once gelir; diziler celisirse (dongu) en yuksek
// oncelikli kalan anahtar alinir. Sonuc: her anahtar bir kez. Oncelikli dizinin kendi sirasi her zaman korunur.
export function mergeOrder(seqs) {
  const rank = new Map();
  for (const seq of list(seqs)) for (const k of list(seq)) if (!rank.has(k)) rank.set(k, rank.size);
  const next = new Map([...rank.keys()].map((k) => [k, new Set()]));
  const need = new Map([...rank.keys()].map((k) => [k, 0]));
  for (const seq of list(seqs)) {
    let prev;
    const seen = new Set();
    for (const k of list(seq)) {
      if (seen.has(k)) continue;
      seen.add(k);
      if (prev !== undefined && !next.get(prev).has(k)) {
        next.get(prev).add(k);
        need.set(k, need.get(k) + 1);
      }
      prev = k;
    }
  }
  const keys = [...rank.keys()];
  const out = [];
  const done = new Set();
  while (out.length < keys.length) {
    let pick = keys.find((k) => !done.has(k) && need.get(k) <= 0);
    if (pick === undefined) pick = keys.find((k) => !done.has(k));
    done.add(pick);
    out.push(pick);
    for (const k of next.get(pick)) need.set(k, need.get(k) - 1);
  }
  return out;
}

// rows'u order anahtar sirasina dizer (order'da olmayan anahtar sona, kendi sirasiyla; yeni dizi)
export function sortRows(rows, order) {
  const at = new Map(order.map((k, i) => [k, i]));
  const of = (x) => (at.has(rowKey(x)) ? at.get(rowKey(x)) : Infinity);
  return list(rows).map((x, i) => [x, i]).sort((a, b) => of(a[0]) - of(b[0]) || a[1] - b[1]).map((x) => x[0]);
}

const sameSeq = (a, b) => a.length === b.length && a.every((k, i) => k === b[i]);
const wingsOf = (forces) => new Map(list(forces).filter((x) => isObj(x) && Array.isArray(x.embarked)).map((x) => [x.typeId, keysOf(x.embarked)]));

// Bolme sonrasi sira kaydi. source: bolunen oge, receivers: satir alan ogeler (ana ikon ve parcalar), old: kaynaktaki eski kayit.
// Bir dizi yalniz bir alicinin bos olmayan sirasi kaynaginkinden farkliysa (bilgi kayboluyorsa) ya da eski kayitta varsa yazilir;
// eski kayitla birlesir (kaynagin sirasi once). Yazilacak bir sey yoksa null
export function splitOrder(source, receivers, old) {
  const prev = isObj(old) ? old : {};
  const out = {};
  const lost = (src, seqs) => seqs.some((seq) => seq.length > 0 && !sameSeq(seq, src));
  for (const k of ORDER_LISTS) {
    const src = keysOf(source && source[k]);
    if (lost(src, list(receivers).map((r) => keysOf(r && r[k]))) || list(prev[k]).length) out[k] = mergeOrder([src, list(prev[k])]);
  }
  const embarked = {};
  const was = isObj(prev.embarked) ? prev.embarked : {};
  const srcWings = wingsOf(source && source.forces);
  const recWings = list(receivers).map((r) => wingsOf(r && r.forces));
  for (const ship of new Set([...srcWings.keys(), ...Object.keys(was)])) {
    const src = srcWings.get(ship) || [];
    if (lost(src, recWings.map((w) => w.get(ship) || [])) || list(was[ship]).length) embarked[ship] = mergeOrder([src, list(was[ship])]);
  }
  if (Object.keys(embarked).length) out.embarked = embarked;
  for (const k of Object.keys(out)) if (Array.isArray(out[k]) && !out[k].length) delete out[k];
  return Object.keys(out).length ? out : null;
}

// Birden cok kaydin birlesimi (ilk kayit once); hic kayit yoksa null
export function joinOrders(orders) {
  const all = list(orders).filter(isObj);
  if (!all.length) return null;
  if (all.length === 1) return all[0];
  const out = {};
  for (const k of ORDER_LISTS) {
    const seqs = all.map((o) => list(o[k])).filter((x) => x.length);
    if (seqs.length) out[k] = mergeOrder(seqs);
  }
  const ships = [...new Set(all.flatMap((o) => (isObj(o.embarked) ? Object.keys(o.embarked) : [])))];
  if (ships.length) {
    out.embarked = {};
    for (const ship of ships) out.embarked[ship] = mergeOrder(all.map((o) => list(isObj(o.embarked) ? o.embarked[ship] : null)));
  }
  return out;
}
