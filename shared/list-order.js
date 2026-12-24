// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v31: katman icinde oge sirasi (listOrder).
// Istege bagli ust duzey oge alani; yalniz sol paneldeki sirayi belirler, haritadaki cizim sirasi (dizi sirasi) degismez.
// Kural (sunucu, istemci ve delege suzmesi ayni islevi kullanir): ayni katmanda listOrder'i olanlar artan listOrder'la,
// esitlikte dizi sirasiyla; listOrder'i olmayanlar sonra, dizi sirasiyla. Katmanda hic alan yoksa dizi sirasi aynen.

export const hasListOrder = (it) => !!it && typeof it.listOrder === 'number' && Number.isFinite(it.listOrder);

// Tek katmanin ogeleri panel sirasiyla. Girdi degismez; hicbirinde alan yoksa AYNI dizi doner (kopya yok).
export function sortByListOrder(items) {
  let any = false;
  for (const it of items) if (hasListOrder(it)) { any = true; break; }
  if (!any) return items;
  const ordered = [];
  const rest = [];
  items.forEach((it, i) => { (hasListOrder(it) ? ordered : rest).push([it, i]); });
  ordered.sort((a, b) => (a[0].listOrder - b[0].listOrder) || (a[1] - b[1]));
  return [...ordered.map((p) => p[0]), ...rest.map((p) => p[0])];
}

// Karisik katmanli oge listesi (dizi sirasiyla) -> Map(id -> 0..k-1). Yalniz en az bir ogesinde alan olan katmanlarin
// ogeleri numaralanir (o katmanda alani olmayan oge de sondaki yerini alir); hic alani olmayan katman Map'e girmez.
// Delegeye giden kopyada (filterStateFor, sunucu yamasi) bu numara ham degerin yerine gecer: gizli ogenin varligi ve
// yeri siradaki bosluktan anlasilmaz.
// onlyMoved (izleyici kopyasi, duzeltme 2 B1): siralanmis sira girdinin (gorunen ogelerin) dizi sirasiyla ayniysa o katman
// Map'e girmez, alan hic gitmez. Boylece alanin varligi yalniz gorunen veriden belirlenir: yalniz gizli ogeyi tasiyan ilk
// siralama ve geri alinisi delegenin kopyasini degistirmez (aksi halde "katmanda gormedigim bir oge siralandi" anlasilirdi).
export function listOrderRanks(items, { onlyMoved = false } = {}) {
  const byLayer = new Map();
  for (const it of items) {
    if (!it) continue;
    let list = byLayer.get(it.layerId);
    if (!list) { list = []; byLayer.set(it.layerId, list); }
    list.push(it);
  }
  const out = new Map();
  for (const list of byLayer.values()) {
    const sorted = sortByListOrder(list);
    if (sorted === list) continue;
    if (onlyMoved && sorted.every((it, i) => it === list[i])) continue;
    sorted.forEach((it, i) => out.set(it.id, i));
  }
  return out;
}

// Suzulmus bir oge listesini (or. sablon, tur onizlemesi) kendi icinde yeniden numaralar: alani olan katmanlarda 0..k-1,
// olmayanlarda alan yok. Girdi degismez; degeri degisen oge kopyalanir, digerleri ayni nesne.
export function renumberListOrder(items, opts) {
  const ranks = listOrderRanks(items, opts);
  return items.map((it) => {
    if (!it) return it;
    if (ranks.has(it.id)) {
      const n = ranks.get(it.id);
      return it.listOrder === n ? it : { ...it, listOrder: n };
    }
    if (!Object.prototype.hasOwnProperty.call(it, 'listOrder')) return it;
    const { listOrder: _drop, ...rest } = it; // eslint-disable-line no-unused-vars
    return rest;
  });
}

// Iki oge nesnesi yalniz listOrder'da mi ayrisiyor? Sunucu yamasi (realtime.js) ve harita cizimi (render.js) bunu kullanir:
// yalniz panel sirasi degisen oge haritada yeniden cizilmez, delegeye numarasi ayniysa gitmez. deep: false iken ust duzey
// alanlar ayni deger ya da ayni nesne olmali (sunucu: degismeyen alanlar ayni nesneyi paylasir); true iken ic ice degerler
// yapisal karsilastirilir (istemci: yama JSON'dan gelir, her alan yeni nesnedir).
const LIST_ORDER = new Set(['listOrder']);
export function onlyListOrderDiffers(a, b, deep = false) {
  return onlyFieldsDiffer(a, b, LIST_ORDER, deep);
}

// Genel bicim (SPEC-v33 3.4, harita yalniz geometri degisen isareti yerinde tasir): skip kumesindeki ust duzey alanlar
// disinda iki nesne ayni mi. deep onlyListOrderDiffers'taki anlamda.
export function onlyFieldsDiffer(a, b, skip, deep = false) {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return a === b;
  if (a === b) return true;
  let count = 0;
  for (const k in b) {
    if (skip.has(k)) continue;
    if (a[k] !== b[k] && !(deep && sameValue(a[k], b[k]))) return false;
    count++;
  }
  for (const k in a) if (!skip.has(k)) count--;
  return count === 0;
}

function sameValue(x, y) {
  if (x === y) return true;
  if (!x || !y || typeof x !== 'object' || typeof y !== 'object') return false;
  if (Array.isArray(x)) {
    if (!Array.isArray(y) || x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (!sameValue(x[i], y[i])) return false;
    return true;
  }
  if (Array.isArray(y)) return false;
  let n = 0;
  for (const k in y) {
    if (!sameValue(x[k], y[k])) return false;
    n++;
  }
  for (const k in x) n--; // eslint-disable-line no-unused-vars
  return n === 0;
}
