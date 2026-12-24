// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v30 duzeltme 2: surukleme sirasinda dunya
// atlamasi. Leaflet worldCopyJump, harita surukleniyorken merkez 180. meridyeni gecince paneli bir dunya genisligi kaydirir
// (Map.Drag._onPreDragWrap): merkez boylami 360 derece atlar. Cizim katmanlari (ulke ve il canvas'i, oge SVG'si, isaretler) ve
// SPEC-v30 yeniden konumlamasi yalniz moveend'de calistigi icin atlamadan birakmaya kadar her sey ekranin 360 derece
// disinda kaliyordu (siyasi harita kayboluyordu). Burada atlama aninda (yalniz o an, surukleme basina gecis sayisi kadar)
// bir kez moveend yayilir: canvas ve SVG cizicileri yeni konuma kurulur, ulke, il, oge, ad ve baskent katmanlari yeni
// kopyaya gecer. Surukleme disindaki hareketler (setView, ucus, tekerlek) atlama yapmaz; onlara dokunulmaz.
// Leaflet'e bagli degil: harita yalniz on/off, getCenter ve fire icin kullanilir (Node'da sinanir).

// Atlama esigi: suruklemede iki 'drag' olayi arasinda merkez 180 dereceden fazla degismez (bir ekran genisligi en cok
// birkac yuz derece, iki olay arasinda birkac piksel); worldCopyJump'in 360 derecelik atlamasi bunu hep asar.
export const JUMP_DEG = 180;

// Atlamasiz uzun surukleme (v30 son duzeltme): kaydirma parca ve oge basina yeniden konumlamada, gorunum cercevesine
// (gorunum + her yanda min(genislik * 0.5, 45) derece; countries-core ve render.js viewFrameOf(map, 0.5, 45)) gore secilir.
// Cercevenin disindaki parcalar eski kopyasinda kalir. Surukleme gorunumu cercevenin disina tasidiginda (merkez son
// yeniden konumlamadan bu yana pay kadar kaydiginda) bir kez moveend yayilir; boylece ekrana giren her parca dogru kopyada.
export const FRAME_PAD = 0.5;
export const FRAME_PAD_MAX = 45;
export const STEP_DEFAULT = 40; // sinirlar okunamazsa (zoom 3 payinin biraz alti)

export function stepDeg(map) {
  try {
    const b = map.getBounds && map.getBounds();
    if (!b) return STEP_DEFAULT;
    const w = b.getEast() - b.getWest();
    if (!Number.isFinite(w) || w <= 0) return STEP_DEFAULT;
    return Math.max(1, Math.min(w * FRAME_PAD, FRAME_PAD_MAX) * 0.9);
  } catch {
    return STEP_DEFAULT;
  }
}

// Surukleme ici yeniden konumlama yalniz bir sey degisecekse yayilir (Avrupa'da gezinirken is yok). Ulke ve oge katmanlari
// birer denetim kaydeder: bu gorunumde kopyasi degisecek parca/oge var mi (yan etkisiz). Denetim yoksa (testler) yayilir.
const checks = new Set();
export function addReshiftCheck(fn) {
  checks.add(fn);
  return () => checks.delete(fn);
}
// Yalniz testler: kayitli denetimler (gecici bosaltip geri koymak icin)
export const reshiftChecksForTest = () => checks;

function needReshift() {
  if (!checks.size) return true;
  for (const fn of checks) {
    try { if (fn()) return true; } catch { return true; }
  }
  return false;
}

export function installWorldJump(map) {
  let last = null;
  const lngOf = () => {
    try {
      const c = map.getCenter();
      return c && Number.isFinite(c.lng) ? c.lng : null;
    } catch {
      return null;
    }
  };
  let anchor = null; // son yeniden konumlamadaki merkez
  const onStart = () => { last = lngOf(); anchor = last; };
  const onDrag = () => {
    const c = lngOf();
    if (c === null) return;
    const jumped = last !== null && Math.abs(c - last) > JUMP_DEG;
    last = c;
    if (jumped) {
      anchor = c;
      map.fire('moveend', { worldJump: true });
      return;
    }
    if (anchor === null) { anchor = c; return; }
    if (Math.abs(c - anchor) > stepDeg(map)) {
      anchor = c;
      if (needReshift()) map.fire('moveend', { worldJump: true, dragStep: true });
    }
  };
  const onEnd = () => { last = null; anchor = null; };
  map.on('dragstart', onStart);
  map.on('drag', onDrag);
  map.on('dragend', onEnd);
  return () => {
    map.off('dragstart', onStart);
    map.off('drag', onDrag);
    map.off('dragend', onEnd);
  };
}
