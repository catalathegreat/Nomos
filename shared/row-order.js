// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birlik satirlarinin sirasi (docs/SPEC-v26.md 3,
// docs/SPEC-v27.md 1).
// Bolme ve birlestirme ayni islevleri kullanir; onizleme (istemci) ve sunucu ayni sonucu verir. Saf kod; hicbir islev firlatmaz,
// hicbir modulu ice aktarmaz. Sayilar oyun puanidir.
//
// Iki katli sira bilgisi (SPEC-v27 1.3). Bir islemin sira bilgisi yalniz islemdeki ogelerden gelir (bolmede kaynak, birlesmede
// birlesenler); komitedeki baska ogelerin kayitlari okunmaz (SPEC-v27 1.3 a).
//   birinci kat  v26 bilgisi: komutanligin command.order kaydi ve ogelerin satirlari. SPEC-v26 3'un kurallariyla yazilir, tasinir,
//                duser; sira onceligi (esitlik bozma) yalniz bu kattan gelir.
//   ikinci kat   v27 kaydi: islemdeki ogelerin ust duzey rowOrder alani. Birinci katin anahtarlari arasinda yalniz birinci katla
//                (ve kendinden once gelenlerle) celismeyen sira kisitlarini ekler; birinci kat anahtarlarinin onceligine dokunmaz.
// Kayit bicimi (iki katta ayni, istege bagli, delegeye gitmez):
//   { forces?: [typeId], repairs?: [anahtar], recovering?: [anahtar], embarked?: { gemiTuru: [typeId] } }
// anahtar: tarihsiz satirda typeId, tarihlide `${typeId}|${readyOn}` (normalizeRepairs'in birlestirme anahtari).

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);

export const ORDER_LISTS = Object.freeze(['forces', 'repairs', 'recovering']);

// Satirin sira anahtari
export const rowKey = (x) => (isObj(x) ? (x.readyOn ? `${x.typeId}|${x.readyOn}` : x.typeId) : '');
export const keysOf = (rows) => list(rows).filter(isObj).map(rowKey);

// Siralarin ortak sirasi. seqs: birinci kat anahtar dizileri, oncelik sirasiyla. Her dizinin kendi sirasi korunur (ardisik iki
// anahtar bir kenar); birden cok anahtar siradaysa onceligi yuksek olan (ilk goruldugu dizi ve yer) once gelir; diziler celisirse
// (dongu) en yuksek oncelikli kalan anahtar alinir. Sonuc: her anahtar bir kez. extra bos iken sonuc 2a8b957 ile ayni.
// extra: ikinci kat diziler, oncelik sirasiyla. Bir dizinin her (once, sonra) cifti, o ana kadarki kenarlarla dongu kurmuyorsa kenar
// olur; kurarsa atlanir. Ikinci kat oncelige (esitlik bozmaya) katilmaz; yalniz birinci katin bos biraktigi yerde karar verir ve
// sonuc birinci katin sirasindan en az sapar (vade sirasi, graphOf). Yalniz ikinci katta gecen anahtar (golge) kisitlarina gore yer alir.
export const mergeOrder = (seqs, extra = []) => graphOf(seqs, extra).order;

// mergeOrder'in cizgesi: { order, cmp }. cmp(a, b): iki anahtar arasinda kenar yolu var mi (bir yonde ya da otekinde; bilinen sira)
export function graphOf(seqs, extra = []) {
  const rank = new Map();
  for (const seq of [...list(seqs), ...list(extra)]) for (const k of list(seq)) if (!rank.has(k)) rank.set(k, rank.size);
  // birinci kat anahtarlari rank'ta once gelir; firstN ve sonrasi golge (yalniz ikinci katta)
  const firstN = new Set(list(seqs).flatMap((seq) => list(seq))).size;
  const keys = [...rank.keys()];
  const n = keys.length;
  const words = Math.max(1, Math.ceil(n / 32));
  const next = keys.map(() => new Set());
  const need = new Array(n).fill(0);
  const edge = (a, b) => {
    if (next[a].has(b)) return;
    next[a].add(b);
    need[b]++;
  };
  for (const seq of list(seqs)) {
    let prev = -1;
    const seen = new Set();
    for (const k of list(seq)) {
      if (seen.has(k)) continue;
      seen.add(k);
      const i = rank.get(k);
      if (prev >= 0) edge(prev, i);
      prev = i;
    }
  }
  // birinci katin kendi sirasi (2a8b957 ile ayni acgozlu siralama): en dusuk rank'li girebilir anahtar; donguda en dusuk rank'li kalan
  const plain = [];
  {
    const left = need.slice();
    const done = new Array(n).fill(false);
    for (let c = 0; c < firstN; c++) {
      let pick = -1;
      for (let k = 0; k < firstN; k++) if (!done[k] && left[k] <= 0) { pick = k; break; }
      if (pick < 0) for (let k = 0; k < firstN; k++) if (!done[k]) { pick = k; break; }
      done[pick] = true;
      plain.push(pick);
      for (const m of next[pick]) left[m]--;
    }
  }
  // Birinci kat dongulu (diziler celisiyor) ise v26'nin cozumu (plain) birinci katin tek sirasidir: celisen ciftleri ikinci kat degistirmez
  {
    const at = new Array(n).fill(-1);
    plain.forEach((k, i) => { at[k] = i; });
    if (next.some((to, k) => [...to].some((m) => at[m] < at[k]))) {
      for (const to of next) to.clear();
      need.fill(0);
      for (let i = 0; i + 1 < plain.length; i++) edge(plain[i], plain[i + 1]);
    }
  }
  // erisim bit kumeleri (kesin torunlar)
  const reach = keys.map(() => new Uint32Array(words));
  const has = (x, y) => (reach[x][y >>> 5] >>> (y & 31)) & 1;
  for (let s = 0; s < n; s++) {
    const stack = [...next[s]];
    while (stack.length) {
      const k = stack.pop();
      if (has(s, k)) continue;
      reach[s][k >>> 5] |= 1 << (k & 31);
      for (const m of next[k]) stack.push(m);
    }
  }
  const dedupe = new Set();
  let added = 0;
  for (const seq of list(extra)) {
    const ks = [...new Set(list(seq))].map((k) => rank.get(k));
    const sig = ks.join(',');
    if (ks.length < 2 || dedupe.has(sig)) continue;
    dedupe.add(sig);
    for (let i = 0; i < ks.length; i++) {
      for (let j = i + 1; j < ks.length; j++) {
        const x = ks[i];
        const y = ks[j];
        if (has(x, y) || has(y, x)) continue; // zaten biliniyor ya da celisiyor
        edge(x, y);
        added++;
        const add = reach[y].slice();
        add[y >>> 5] |= 1 << (y & 31);
        for (let z = 0; z < n; z++) if (z === x || has(z, x)) for (let w = 0; w < words; w++) reach[z][w] |= add[w];
      }
    }
  }
  // Ikinci kat bir kisit eklemediyse sonuc birinci katin sirasidir (2a8b957). Ekledinse siralama birinci katin sirasina (pos) gore
  // yapilir (SPEC-v27 1.3 c); bir anahtarin vadesi kendisinin ve torunlarinin en kucuk pos'udur (golgenin pos'u yok). Girebilir
  // anahtarlardan vadesi en kucuk olan alinir (esitlikte pos): ikinci katin one cektigi anahtar, onu bekleyen anahtarin yerine gecer;
  // aradaki baska anahtar one atlamaz. Ikinci kat birinci katin sirasiyla tutarliysa birinci kat anahtarlari o siradadir.
  let out;
  if (!added && firstN === n) out = plain.map((k) => keys[k]);
  else {
    const pos = new Array(n).fill(Infinity);
    plain.forEach((k, i) => { pos[k] = i; });
    const due = pos.map((v, k) => { let m = v; for (let d = 0; d < n; d++) if (has(k, d) && pos[d] < m) m = pos[d]; return m; });
    const better = (a, b) => (due[a] !== due[b] ? due[a] < due[b] : pos[a] !== pos[b] ? pos[a] < pos[b] : a < b);
    out = [];
    const done = new Array(n).fill(false);
    for (let c = 0; c < n; c++) {
      let pick = -1;
      for (let k = 0; k < n; k++) if (!done[k] && need[k] <= 0 && (pick < 0 || better(k, pick))) pick = k;
      if (pick < 0) for (let k = 0; k < n; k++) if (!done[k] && (pick < 0 || better(k, pick))) pick = k;
      done[pick] = true;
      out.push(keys[pick]);
      for (const m of next[pick]) need[m]--;
    }
  }
  const at = (k) => (rank.has(k) ? rank.get(k) : -1);
  return {
    order: out,
    cmp: (a, b) => { const x = at(a); const y = at(b); return a === b || (x >= 0 && y >= 0 && (has(x, y) === 1 || has(y, x) === 1)); },
  };
}

// SPEC-v27 1.4: bir ogenin kaydi, satirlariyla birlikte bilgisini tasir. g: graphOf, rowKeys: ogenin satir anahtarlari, universe:
// kayda girebilecek anahtarlar. Satirda olmayan anahtarlar (N) hep girer; bir satir anahtari yalniz N'nin her anahtariyla sirasi
// biliniyorsa girer. Boylece kayit, satirlarin zaten tasidigi sira ile bilinmeyen sirayi birbirine baglamaz (uydurma sira yazmaz).
// Sira g.order'dir. N'nin kendi icinde sirasi bilinmeyen anahtarlar tek dizide kacinilmaz olarak bir sira alir.
export function fitRecord(g, rowKeys, universe) {
  const inU = new Set(universe);
  const rows = new Set(rowKeys);
  const keys = g.order.filter((k) => inU.has(k));
  const N = keys.filter((k) => !rows.has(k));
  return keys.filter((k) => !rows.has(k) || N.every((n) => g.cmp(k, n)));
}

// rows'u order anahtar sirasina dizer (order'da olmayan anahtar sona, kendi sirasiyla; yeni dizi)
export function sortRows(rows, order) {
  const at = new Map(order.map((k, i) => [k, i]));
  const of = (x) => (at.has(rowKey(x)) ? at.get(rowKey(x)) : Infinity);
  return list(rows).map((x, i) => [x, i]).sort((a, b) => of(a[0]) - of(b[0]) || a[1] - b[1]).map((x) => x[0]);
}

const wingsOf = (forces) => new Map(list(forces).filter((x) => isObj(x) && Array.isArray(x.embarked)).map((x) => [x.typeId, keysOf(x.embarked)]));
const sameSeq = (a, b) => a.length === b.length && a.every((k, i) => k === b[i]);
const wingOf = (rec, ship) => list(isObj(rec) && isObj(rec.embarked) ? rec.embarked[ship] : null);

// seq, rec'in butun anahtarlarini rec sirasiyla tasiyor mu (o zaman kayit bilgi tasimaz)
export function carries(seq, rec) {
  const want = new Set(rec);
  const sub = list(seq).filter((k) => want.has(k));
  return sub.length === rec.length && sub.every((k, i) => k === rec[i]);
}

// SPEC-v27 1.4: ogenin satirlarinin zaten tasidigi diziler kayittan duser (bilgi yok). Yeni nesne; kalan bir sey yoksa null
export function trimOrder(item, rec) {
  if (!isObj(rec)) return null;
  const out = {};
  for (const k of ORDER_LISTS) {
    const seq = list(rec[k]);
    if (seq.length && !carries(keysOf(item && item[k]), seq)) out[k] = [...seq];
  }
  if (isObj(rec.embarked)) {
    const wings = wingsOf(item && item.forces);
    const embarked = {};
    for (const ship of Object.keys(rec.embarked)) {
      const seq = list(rec.embarked[ship]);
      if (seq.length && !carries(wings.get(ship) || [], seq)) embarked[ship] = [...seq];
    }
    if (Object.keys(embarked).length) out.embarked = embarked;
  }
  return Object.keys(out).length ? out : null;
}

// Ogenin kayitlari: birinci kat (command.order) ve ikinci kat (rowOrder)
export const legacyOf = (item) => (isObj(item) && isObj(item.command) && isObj(item.command.order) ? item.command.order : null);

// SPEC-v27 1.3: bir birlesmenin sira bilgisi, yalniz islemdeki ogelerden. items: islemdeki ogeler, oncelik sirasiyla (into once).
// -> { first, own, second, named }
//   first   birinci kat kayitlar (islemdeki komutanliklarin command.order'i; SPEC-v26 3.5)
//   own     islemdeki ogelerin ikinci kat kayitlari (rowOrder); second ayni dizi
//   named   adi gecen sifir satirlarin korundugu butun kayitlar (iki kat)
export function tiersOf(items) {
  const all = list(items).filter(isObj);
  const first = all.map(legacyOf).filter(isObj);
  const own = all.map((it) => it.rowOrder).filter(isObj);
  return { first, own, second: own, named: [...first, ...own] };
}

// Kayitlarin birlesimi: birinci kat once (kendi aralarinda SPEC-v26 3.5), ikinci kat yalniz celismeyen yerde. Hic kayit yoksa null;
// tek kayit varsa o kayit. Ikinci kat bosken 2a8b957 joinOrders ile ayni
export function joinOrders(first, second = []) {
  const P = list(first).filter(isObj);
  const S = list(second).filter(isObj);
  const all = [...P, ...S];
  if (!all.length) return null;
  if (all.length === 1) return all[0];
  const out = {};
  for (const k of ORDER_LISTS) {
    const p = P.map((o) => list(o[k])).filter((x) => x.length);
    const s = S.map((o) => list(o[k])).filter((x) => x.length);
    if (p.length || s.length) out[k] = mergeOrder(p, s);
  }
  const ships = [...new Set(all.flatMap((o) => (isObj(o.embarked) ? Object.keys(o.embarked) : [])))];
  if (ships.length) {
    out.embarked = {};
    for (const ship of ships) out.embarked[ship] = mergeOrder(P.map((o) => wingOf(o, ship)), S.map((o) => wingOf(o, ship)));
  }
  return out;
}

// SPEC-v26 3 (birinci kat, 2a8b957 ile ayni): bolme sonrasi komutanligin sira kaydi. source: bolunen oge, receivers: satir alan ogeler,
// old: kaynaktaki eski kayit. Bir dizi yalniz bir alicinin bos olmayan sirasi kaynaginkinden farkliysa (bilgi kayboluyorsa) ya da
// eski kayitta varsa yazilir; eski kayitla birlesir (kaynagin sirasi once). Yazilacak bir sey yoksa null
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

// SPEC-v27 1.4: bolmenin aday kaydi, dizi dizi ve gemi gemi. Birinci katta kaynagin satirlari ve v26 kaydi, ikinci katta kaynagin
// rowOrder'i; yalniz kaynagin anahtarlari (satir ya da kendi kaydi). Komitedeki baska ogelerin kayitlari okunmaz (1.3 a).
// -> { lists: { k: { g, universe, cand } }, wings: Map(gemi -> { g, universe, cand }), prev }
export function candidateOf(source) {
  const legacy = legacyOf(source) || {};
  const own = isObj(source) && isObj(source.rowOrder) ? source.rowOrder : {};
  const prev = joinOrders([legacy], [own]) || {};
  const one = (src, old, mineRec) => {
    const g = graphOf([src, old], [mineRec]);
    const universe = [...new Set([...src, ...old, ...mineRec])];
    const inU = new Set(universe);
    return { g, universe, cand: g.order.filter((x) => inU.has(x)) };
  };
  const lists = {};
  for (const k of ORDER_LISTS) lists[k] = one(keysOf(source && source[k]), list(legacy[k]), list(own[k]));
  const srcWings = wingsOf(source && source.forces);
  const ships = [...new Set([...srcWings.keys(), ...Object.keys(isObj(prev.embarked) ? prev.embarked : {})])];
  const wings = new Map(ships.map((ship) => [ship, one(srcWings.get(ship) || [], wingOf(legacy, ship), wingOf(own, ship))]));
  return { lists, wings, prev };
}

// SPEC-v27 1.3 b ve c: birinci kat kaydinin icerigi. base: SPEC-v26 3'un yazacagi kayit (kosul ve anahtarlar), g: dizi ya da gemi basina
// cizge sirasi (birinci kat once, ikinci kat yalniz bosluk doldurur). Sonuc base'in anahtarlarini, g'nin sirasiyla tasir: v26 bilgisinin
// belirledigi her cift v26 ile ayni, v26'nin bilgisiz biraktigi cifti ikinci kat belirler; ikinci kat yeni anahtar eklemez
export function legacyContent(base, listOrder, wingOrder) {
  if (!isObj(base)) return null;
  const out = {};
  const pick = (keys, order) => { const want = new Set(keys); const seq = list(order).filter((x) => want.has(x)); return seq.length === want.size ? seq : [...keys]; };
  for (const k of ORDER_LISTS) if (list(base[k]).length) out[k] = pick(base[k], listOrder(k));
  if (isObj(base.embarked)) {
    const embarked = {};
    for (const ship of Object.keys(base.embarked)) if (list(base.embarked[ship]).length) embarked[ship] = pick(base.embarked[ship], wingOrder(ship));
    if (Object.keys(embarked).length) out.embarked = embarked;
  }
  return Object.keys(out).length ? out : null;
}

// SPEC-v27 1.4 a (birinci kat): kosul ve anahtarlar SPEC-v26 3'un kurali (splitOrder, 2a8b957 ile ayni); sira aday cizgeden (candidateOf),
// yani kaynagin rowOrder'i yalniz v26 bilgisinin bos biraktigi cifti belirler. Yazilacak bir sey yoksa null
export function legacySplitOrder(source, receivers) {
  const base = splitOrder(source, receivers, legacyOf(source));
  if (!base) return null;
  const { lists, wings } = candidateOf(source);
  return legacyContent(base, (k) => lists[k].cand, (ship) => (wings.has(ship) ? wings.get(ship).cand : []));
}

// SPEC-v27 1.5 a (birinci kat): birlesen v26 kayitlarinin birlesimi (anahtarlar 2a8b957 joinOrders ile ayni); v26 kayitlarinin bos
// biraktigi cifti islemdeki ogelerin rowOrder'i belirler. Hic v26 kaydi yoksa null
export function legacyJoin(first, second = []) {
  const base = joinOrders(first);
  if (!isObj(base)) return null;
  const all = joinOrders(first, second) || {};
  return legacyContent(base, (k) => all[k], (ship) => (isObj(all.embarked) ? all.embarked[ship] : []));
}

// SPEC-v27 1.4 b (ikinci kat): bolme sonrasi alici basina rowOrder (ya da null). source: bolunen oge, receivers: satir alan ogeler
// (ana ikon ve parcalar), holder: kaynagin kimligini tasiyan alici. Alicinin kaydi aday cizgeden aliciya gore
// kurulur (fitRecord). Bir dizi aliciya yalniz o dizide satiri varsa (kimlik tasiyan alici icin: ya da kaynagin eski kaydinda varsa) ve
// satirlari kaydi tasimiyorsa (bilgi kayboluyorsa) yazilir.
export function splitOrders(source, receivers, holder) {
  const { lists, wings, prev } = candidateOf(source);
  // ayni satirli alicilar (esit bolmede cogu) ayni kaydi alir: aday cizge basina bir kez hesaplanir, her aliciya kopyasi
  const pick = (c, seq, isHolder, old) => {
    if (!c.cand.length || !(seq.length > 0 || (isHolder && old.length > 0))) return null;
    const memo = c.memo || (c.memo = new Map());
    const key = `${isHolder ? 1 : 0} ${seq.join(' ')}`;
    if (!memo.has(key)) { const rec = fitRecord(c.g, seq, c.universe); memo.set(key, rec.length && !carries(seq, rec) ? rec : null); }
    const rec = memo.get(key);
    return rec ? [...rec] : null;
  };
  return list(receivers).map((r) => {
    const isHolder = r === holder;
    const out = {};
    for (const k of ORDER_LISTS) { const rec = pick(lists[k], keysOf(r && r[k]), isHolder, list(prev[k])); if (rec) out[k] = rec; }
    const own = wingsOf(r && r.forces);
    const embarked = {};
    for (const [ship, c] of wings) { const rec = pick(c, own.get(ship) || [], isHolder, wingOf(prev, ship)); if (rec) embarked[ship] = rec; }
    if (Object.keys(embarked).length) out.embarked = embarked;
    return Object.keys(out).length ? out : null;
  });
}

// SPEC-v27 1.5 (ikinci kat): birlesmenin sonuc kaydi. Cizge: sonucun satirlari ve v26 kayitlari (birinci kat), islemdeki ogelerin
// rowOrder'lari (ikinci kat); kayitlarda adi gecen anahtarlarla, sonucun satirlarina gore (fitRecord). Hic kayit yoksa null
export function mergeRecord(first, own, item) {
  const P = list(first).filter(isObj);
  const S = list(own).filter(isObj);
  if (!P.length && !S.length) return null;
  const one = (rows, p, s) => {
    const universe = [...new Set([...p.flat(), ...s.flat()])];
    if (!universe.length) return [];
    return fitRecord(graphOf([rows, ...p], s), rows, universe);
  };
  const out = {};
  for (const k of ORDER_LISTS) {
    const seq = one(keysOf(item && item[k]), P.map((o) => list(o[k])), S.map((o) => list(o[k])));
    if (seq.length) out[k] = seq;
  }
  const ships = [...new Set([...P, ...S].flatMap((o) => (isObj(o.embarked) ? Object.keys(o.embarked) : [])))];
  const wings = wingsOf(item && item.forces);
  const embarked = {};
  for (const ship of ships) {
    const seq = one(wings.get(ship) || [], P.map((o) => wingOf(o, ship)), S.map((o) => wingOf(o, ship)));
    if (seq.length) embarked[ship] = seq;
  }
  if (Object.keys(embarked).length) out.embarked = embarked;
  return Object.keys(out).length ? out : null;
}
