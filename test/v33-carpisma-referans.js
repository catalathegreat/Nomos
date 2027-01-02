// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v33 3.6 referansi: v33 oncesi (526eb13)
// render.js placeCollisions'in birebir kopyasi (dogrusal tarama). Izgarali surum bununla rastgele sahnelerde karsilastirilir.
// Dosya adi .test.js ile bitmez: npm test onu ayrica kosturmaz.
// Kutu ile yerlesmis aday degiyor mu? Adayin sekli (shape) varsa onunla: ic dikdortgenlerin uzakligi yaricaptan kisa mi
const touches = (a, b, shape = null) => {
  if (shape && shape.rr > 0) {
    const dx = Math.max(0, shape.left - a.right, a.left - shape.right);
    const dy = Math.max(0, shape.top - a.bottom, a.top - shape.bottom);
    return dx * dx + dy * dy < shape.rr * shape.rr;
  }
  const o = shape || b;
  return a.left < o.right && a.right > o.left && a.top < o.bottom && a.bottom > o.top;
};

// Adaylar sirayla yerlesir (saf; sinanir). Aday: { node, rect | null, owner, fixed, shape?, spots?, avoid?, alts?, shiftable?, dy0? }.
// Sabit aday hep kalir; digeri yerlesmis bir kutuya (baska ogenin ya da sahipsiz) degerse once yerlerini dener, sigmazsa soner.
//   shape  yerlesince engel olarak kutu yerine bu sekil kullanilir (ikonlar, iconShape)
//   spots  [{ pos, rect, home?, late? }] sirayla denenen yerler (seviye rozeti, badgeSpots); sabit adayda ilki. late olanlar butun
//          adaylar yerlestikten sonra ikinci geciste denenir (ayni ogenin yalniz ikonu muaf)
//   avoid  sahibi ayni olsa da degmemesi gereken kutular (rozetin kendi adi, komutanlik ve durum rozetleri)
//   alts   dikey kaymalar (ulke adlari)
// Doner: { hide: [[dugum, gizli mi]], shifts: [[dugum, onceki kayma, yeni kayma]], spots: [[dugum, yer]] }
export function placeCollisionsRef(cands) {
  const placed = [];
  const hits = (c, rect) => placed.some((p) => (p.owner === null || p.owner !== c.owner) && touches(rect, p.rect, p.shape))
    || (c.avoid || []).some((a) => touches(rect, a));
  // ikinci gecis: her sey yerlesti; ayni ogenin yalniz ikonu (shape) muaf, gorunen kendi adi da engel (gizlenen ad yer tutmaz)
  const hitsLate = (c, rect) => placed.some((p) => (p.owner === null || p.owner !== c.owner || !p.shape) && touches(rect, p.rect, p.shape));
  // kose yeri (home: kendi ikonunun merkezi) baska bir ikona kendi ikonundan yakin dusmesin: rozet komsunun sanilmasin
  const mid = (g) => [(g.left + g.right) / 2, (g.top + g.bottom) / 2];
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
  const strays = (c, x) => {
    if (!x.home) return false;
    const m = mid(x.rect);
    const own = d2(x.home, m);
    return placed.some((p) => p.shape && p.owner !== c.owner && d2(mid(p.shape), m) <= own);
  };
  const hide = [];
  const shifts = [];
  const spots = [];
  const late = [];
  const moved = (rect, d) => ({ left: rect.left, right: rect.right, top: rect.top + d, bottom: rect.bottom + d });
  for (const c of cands) {
    let dy = 0;
    if (c.spots && c.spots.length && c.rect) {
      const spot = c.fixed ? c.spots[0] : c.spots.find((x) => !x.late && !strays(c, x) && !hits(c, x.rect));
      spots.push([c.node, spot ? spot.pos : c.spots[0].pos]);
      if (!spot) {
        hide.push([c.node, true]);
        if (!c.fixed && c.spots.some((x) => x.late)) late.push([c, hide.length - 1, spots.length - 1]);
        continue;
      }
      c.rect = spot.rect;
    } else if (c.rect && !c.fixed && hits(c, c.rect)) {
      const alt = (c.alts || []).find((d) => !hits(c, moved(c.rect, d)));
      if (alt === undefined) {
        hide.push([c.node, true]);
        if (c.shiftable) shifts.push([c.node, c.dy0, 0]);
        continue;
      }
      dy = alt;
      c.rect = moved(c.rect, dy);
    }
    if (c.shiftable) shifts.push([c.node, c.dy0, dy]);
    hide.push([c.node, false]);
    if (c.rect) placed.push(c);
  }
  // alt koseler (late): ilk geciste kendi adinin yerini tutar; adlar yerlestikten sonra, ad gizlendiyse ya da yer varsa
  for (const [c, hi, si] of late) {
    const spot = c.spots.find((x) => x.late && !strays(c, x) && !hitsLate(c, x.rect));
    if (!spot) continue;
    c.rect = spot.rect;
    hide[hi] = [c.node, false];
    spots[si] = [c.node, spot.pos];
    placed.push(c);
  }
  return { hide, shifts, spots };
}
