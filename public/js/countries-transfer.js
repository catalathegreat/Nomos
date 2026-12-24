// Zorby Map: kurgusal Model BM kriz haritasi. Toprak aktarma: veren ve alan secimi, aktarma penceresi ve kaydi
// (v19: public/js/countries.js'ten tasindi). Zararsiz arayuz kodu.
import { withBusy, yieldToBrowser } from './render.js';
import { ensureItemLayerId } from './draw.js';
import { t, pick } from '/shared/i18n.js';
import { effectiveVisibility } from '/shared/visibility.js';
import { isProvinceCode } from '/shared/admin1.js';
import {
  NEW_OVERRIDE_VISIBILITY, ctx, map, store, group, loaded, countryCodesOf, scrollInspectorTop,
} from './countries-core.js';
import { bboxOf, geoErrorText, polygonsOf, fromPolygons, shiftLng, alignLngs, checkSize, settleBorder } from './countries-geo.js';
import {
  isCountryRemoved, getCountryName, effectiveCountryGeometry, isFullAdmin, defaultCountryLayerId, layerById, entityOf,
  sameRef, linkedOf, newPlan, planCountryChange, planItemCreate, planItemUpdate, planItemDelete, planLinkAll, sendPlan,
  sideNames, pendingOf, chainHasDraft,
} from './countries-draft.js';
import { fmtCount } from './countries-border.js';
import { foldText } from './countries-capitals.js';
import { sharePanel, planShares, joinField } from './countries-share.js';
import { seamPlacedGeometry, viewFrameOf, seamDrawGeometry } from './world-seam.js';

// ---------------------------------------------------------------- toprak aktar (SPEC-v4 10)
//
// Secili ulke (ya da poligon oge) VERENdir. Kullanici aktarilacak bolgenin cevresini kabaca cizer; aktarilan parca
// = cizilen alan ∩ verenin etkin geometrisi. Veren bu parcayi kaybeder (difference), alan ulke/devlet onu kazanir
// (union). Cizimin veren disinda kalan kismi (ucuncu ulkeler, deniz, bos alan) hicbir seyi degistirmez: ucuncu
// ulkelerin sinirina dokunulmaz. Secim yoksa cizimin ortustugu ulkelerden veren sorulur (tek ulkeyse sorulmaz).

export function bboxHit(a, b) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}
export function alignTo(geom, ref) {
  const b = bboxOf(ref);
  return alignLngs(geom, (b[0] + b[2]) / 2);
}

const TRANSFER_MIN_M2 = 1e4; // 0,01 km2: daha kucuk kesisme "verenin topragina girmiyor" sayilir
const GIVER_MIN_SHARE = 0.002; // secim yokken: en buyuk ortusmenin binde ikisinden kucuk kenar kirintisi veren adayi olmaz
const WHOLE_SLACK_M2 = 1e6; // verenin disarida kalan kismi 1 km2'den (ve alaninin binde birinden) kucukse tamami gider
const CONTACT_KM = 5; // alan ulke listesi: aktarilan parcaya bu kadar yakin olanlar "sinir komsusu"

function areaOf(geom) {
  try { return geom ? turf.area(turf.feature(geom)) : 0; } catch { return 0; }
}

// Alan metni: ≈1.234 km² (kucuk alanlarda bir ondalik)
function fmtArea(m2) {
  const km = m2 / 1e6;
  const digits = km >= 100 ? 0 : 1;
  const v = km > 0 && km < 0.1 ? 0.1 : km;
  return Number(v).toLocaleString(t('tr-TR', 'en-GB'), { maximumFractionDigits: digits });
}

export function canTransfer() {
  if (!isFullAdmin()) { ctx.ui.toast(t('Toprak aktarma yalnız Kriz Masası içindir', 'Transferring territory is for the Crisis Staff only'), 'error'); return false; }
  if (!loaded) { ctx.ui.toast(t('Ülke sınırları henüz yüklenmedi', 'Country borders have not loaded yet'), 'error'); return false; }
  return true;
}

function itemSide(item) {
  return { kind: 'item', id: item.id, name: pick(item, 'title') || t('Adsız bölge', 'Untitled area'), geom: item.geometry, item };
}

// Secili veren: kaldirilmamis ulke ya da geometrisi olan poligon oge (devlet/bolge). Yoksa null.
function selectedGiverSide() {
  const s = store && store.selection;
  if (!s) return null;
  if (s.kind === 'country') {
    if (isCountryRemoved(s.id) || isProvinceCode(s.id)) return null;
    const geom = effectiveCountryGeometry(s.id);
    return geom ? { kind: 'country', id: s.id, name: getCountryName(s.id), geom } : null;
  }
  if (s.kind === 'item') {
    const item = store.rawItem(s.id);
    if (item && item.type === 'polygon' && item.geometry) return itemSide(item);
  }
  return null;
}

// Arac ipucu icin: secili verenin adi (yoksa '')
export function transferGiverName() {
  const g = isFullAdmin() ? selectedGiverSide() : null;
  return g ? g.name : '';
}

// Toprak verebilecek taraflar: kaldirilmamis ulkeler ve devlet poligonlari (kind 'state'). v29 il aktarma da kullanir
export function territorySides() {
  const out = [];
  const codes = countryCodesOf(store.raw.countries);
  for (const code of codes) {
    if (isCountryRemoved(code)) continue;
    const geom = effectiveCountryGeometry(code);
    if (geom) out.push({ kind: 'country', id: code, name: getCountryName(code), geom });
  }
  for (const item of store.raw.items || []) {
    if (item.type === 'polygon' && item.kind === 'state' && item.geometry) out.push(itemSide(item));
  }
  return out;
}

// Secim yokken veren adaylari: cizimle ortusen ulke ve devlet poligonlari, ortusme alanina gore (buyukten kucuge)
async function giverCandidates(drawn) {
  const out = [];
  let n = 0;
  for (const s of territorySides()) {
    const d = alignTo(drawn, s.geom);
    if (!bboxHit(bboxOf(s.geom), turf.bbox(d))) continue;
    if (++n % 4 === 0) await yieldToBrowser();
    let piece = null;
    try { piece = clipOp('intersect', s.geom, d); } catch { piece = null; }
    const a = areaOf(piece);
    if (a >= TRANSFER_MIN_M2) out.push({ ...s, overlap: a });
  }
  out.sort((a, b) => b.overlap - a.overlap);
  const top = out.length ? out[0].overlap : 0;
  return out.filter((s) => s.overlap >= top * GIVER_MIN_SHARE);
}

// Verenden kesilecek parca. null: cizim verenin topragina girmiyor.
// { piece, rest, area, whole }: whole ise verenin tamami gider (rest null, piece verenin butun geometrisi).
// Cizimin 360 derece kaydirilmis kopyalari da kesime girer: 180. meridyeni kesen cizimde (or. Cukotka) verenin
// meridyenin obur yanindaki (eksi boylamli) parcasi da aktarilir (toprak aktar dogrulamasi B-1). Kopyalar 360 derece
// arali oldugu icin birbirine degmez; tek MultiPolygon yeter.
function withWorldCopies(geom) {
  const polys = polygonsOf(geom);
  const out = [];
  for (const dx of [0, 360, -360]) for (const p of polys) out.push(dx ? shiftLng(p, dx) : p);
  return { type: 'MultiPolygon', coordinates: out };
}

async function cutGiver(giver, drawn) {
  const aligned = alignTo(drawn, giver.geom);
  if (!bboxHit(bboxOf(giver.geom), turf.bbox(aligned)) && !bboxHit(bboxOf(giver.geom), turf.bbox(withWorldCopies(aligned)))) return null;
  const d = withWorldCopies(aligned);
  await yieldToBrowser();
  const piece = clipOp('intersect', giver.geom, d);
  const pieceArea = areaOf(piece);
  if (!piece || pieceArea < TRANSFER_MIN_M2) return null;
  await yieldToBrowser();
  const rest = clipOp('difference', giver.geom, d);
  const giverArea = areaOf(giver.geom);
  const restArea = areaOf(rest);
  const whole = !rest || restArea < Math.min(WHOLE_SLACK_M2, giverArea * 0.001);
  return whole
    ? { piece: giver.geom, rest: null, area: giverArea, whole: true }
    : { piece, rest, area: pieceArea, whole: false };
}

// Parcanin dis halkalarindan en fazla ~max ornek nokta (uzaklik olcumu icin)
function sampleRing(geom, max) {
  const rings = polygonsOf(geom).map((p) => p[0]);
  const total = rings.reduce((n, r) => n + r.length, 0) || 1;
  const step = Math.max(1, Math.ceil(total / max));
  const out = [];
  for (const r of rings) for (let i = 0; i < r.length; i += step) out.push(r[i]);
  return out;
}

// Duzlemsel yaklasik uzaklik (km): parcanin kenarindan (ornek noktalar) adayin en yakin dis halka dugumune
function nearestKm(geom, samples, shift, box) {
  if (!samples.length) return Infinity;
  const k = Math.cos((samples[0][1] * Math.PI) / 180) || 1e-6;
  let best = Infinity;
  for (const p of partsByBox(geom, box).near) {
    const ring = p[0];
    const step = Math.max(1, Math.floor(ring.length / 800));
    for (let i = 0; i < ring.length; i += step) {
      const x = ring[i][0] - shift;
      const y = ring[i][1];
      for (const q of samples) {
        const dx = (x - q[0]) * k;
        const dy = y - q[1];
        const d2 = dx * dx + dy * dy;
        if (d2 < best) best = d2;
      }
    }
  }
  return Number.isFinite(best) ? Math.sqrt(best) * 111.32 : Infinity;
}

// Koordinatlarin her biri cx'e en yakin 360 derece kopyasina (yalniz cx'in 180 derece cevresindeki geometri icin)
function unwrapNear(c, cx) {
  if (typeof c[0] === 'number') return [c[0] + 360 * Math.round((cx - c[0]) / 360), c[1]];
  return c.map((x) => unwrapNear(x, cx));
}

// Alan taraf listesi: aktarilan parcaya sinir komsusu olanlar (temas alanina gore) en ustte, sonra yakindakiler
// (uzakliga gore), sonra digerleri (ada gore). Veren listede yoktur. v29 il aktarma penceresi de kullanir.
// SPEC-v30 duzeltme 2: 180'de kesik bicimli parca (Cukotka: -180..-169 ve 170..180) once dikissiz birlestirilir (world-seam.js
// seamDrawGeometry; boylam 160..191 gibi surekli). Yoksa kutusu butun dunya olur ve temas halkasi (turf.buffer, parcanin
// ortasinda, 0 boylaminda izdusum) dunyayi sarip Kanada'yi, Iskandinavya'yi "sinir komsusu" sayar. Birlesik parca 180'i
// astigi icin taraflar uc dunya kopyasinda (0, +-360) denenir. Kesik olmayan parcada yol eskisiyle ayni.
export async function receiverChoices(giver, piece0) {
  const piece = seamDrawGeometry(piece0) || piece0;
  const pb = turf.bbox(piece);
  const crosses = pb[0] < -180 || pb[2] > 180;
  const copies = crosses ? [0, 360, -360] : [0];
  const span = Math.max(pb[2] - pb[0], pb[3] - pb[1]);
  const m = Math.max(3, span);
  const box = [pb[0] - m, pb[1] - m, pb[2] + m, pb[3] + m];
  let ring = null;
  try {
    const simple = turf.simplify(turf.feature(piece), { tolerance: 0.005, highQuality: false });
    ring = turf.buffer(simple, CONTACT_KM, { units: 'kilometers' }).geometry;
    // turf.buffer sonucu -180..180'e sarar: 180'i asan parcanin halkasi parcanin cercevesine geri acilir
    if (crosses && ring) ring = { type: ring.type, coordinates: unwrapNear(ring.coordinates, (pb[0] + pb[2]) / 2) };
  } catch { ring = null; }
  const samples = sampleRing(piece, 300);
  const near = [];
  const far = [];
  let n = 0;
  for (const s of territorySides()) {
    if (s.kind === giver.kind && s.id === giver.id) continue;
    const sb = bboxOf(s.geom);
    const sbox = alignTo({ type: 'Polygon', coordinates: [[[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]], [box[0], box[1]]]] }, s.geom);
    const ab0 = turf.bbox(sbox);
    const abs = copies.map((d) => [ab0[0] + d, ab0[1], ab0[2] + d, ab0[3]]).filter((ab) => bboxHit(sb, ab));
    if (!abs.length) { far.push({ ...s, contact: 0, dist: Infinity }); continue; }
    if (++n % 4 === 0) await yieldToBrowser();
    let contact = 0;
    if (ring) {
      const r0 = alignTo(ring, s.geom);
      for (const d of copies) {
        const r = d ? { type: r0.type, coordinates: shiftLng(r0.coordinates, d) } : r0;
        if (!bboxHit(sb, turf.bbox(r))) continue;
        try { contact += areaOf(clipOp('intersect', s.geom, r)); } catch { /* temas yok sayilir */ }
      }
    }
    const dist = contact > 0 ? 0 : Math.min(...abs.map((ab) => nearestKm(s.geom, samples, ab[0] - box[0], ab)));
    near.push({ ...s, contact, dist });
  }
  const locale = t('tr', 'en');
  const byName = (a, b) => a.name.localeCompare(b.name, locale);
  const touching = near.filter((s) => s.contact > 0).sort((a, b) => b.contact - a.contact);
  const nearby = near.filter((s) => !(s.contact > 0)).sort((a, b) => a.dist - b.dist || byName(a, b));
  return [...touching, ...nearby, ...far.sort(byName)];
}

// Haritada aktarilacak parcanin onizlemesi (renk CSS'te: .zm-tr-preview). SPEC-v30: gorunum kopyasinda, 180'de dikissiz
// Pencere haritadaki isaretli parcayi ortmesin: il aktarma gibi saga (telefonda alta) yaslanir, perde bulandirmaz
export function besideMap(m) {
  const back = m && m.box && m.box.parentNode;
  if (back && back.classList) back.classList.add('zm-side-backdrop');
}
export function showTransferPreview(piece) {
  try {
    return L.geoJSON(seamPlacedGeometry(piece, viewFrameOf(map)), {
      pane: 'zMeasure', interactive: false, pmIgnore: true, snapIgnore: true,
      style: () => ({ className: 'zm-tr-preview', weight: 2.5, opacity: 1, fillOpacity: 0.35, dashArray: '6 4' }),
    }).addTo(map);
  } catch {
    return null;
  }
}

function kindText(side) {
  if (side.kind === 'country') return t('Ülke', 'Country');
  return side.item && side.item.kind === 'state' ? t('Ülke', 'Country') : t('Bölge', 'Area');
}

// ---------------------------------------------------------------- toprak aktar penceresi (gelistirme plani 11)
// Veren ve Alan yan yana durur, ikisi de degistirilebilir. Veren listesi cizimle ortusen taraflardir (ortusme alanina
// gore); veren degisince kesilen parca, haritadaki onizleme ve Alan listesi yeniden hesaplanir. "⇄" yonu cevirir: Alan
// taraf cizimle ortusuyorsa veren olur, eski veren alan olur. Kayit yine tek country:batch (applyTransfer).

const sideKey = (s) => `${s.kind}:${s.id}`;

// Veren degisince Alan tarafinda secili kalacak anahtar: once istenen (yon cevirmede eski veren), sonra onceki secim,
// yoksa listenin basi (sinir komsusu). Veren kendisine toprak veremez. keys her zaman 'new' ile biter.
export function nextReceiverKey(prevKey, keys, giverKey, preferKey = null) {
  for (const k of [preferKey, prevKey]) if (k && k !== giverKey && keys.includes(k)) return k;
  return keys.find((k) => k !== giverKey) || 'new';
}

// opts: ui { el, modal }, givers [taraf + overlap], first (baslangic vereni), initial (first icin { cut, receivers }),
// preferReceiver (anahtar), notice (metin), compute(giver) -> Promise<{ cut, receivers }>, onPiece(piece|null),
// errorText(e), share (SPEC-v41 4: "Ülke durumu da paylaşılsın" bolumu, countries-share.js). Donus: null (vazgecildi) ya da
// { giver, cut, target (taraf; null = yeni devlet), newName, share }.
export function transferDialog({
  ui, givers, first, initial = null, preferReceiver = null, notice = '', compute, onPiece = () => {},
  errorText = (e) => String((e && e.message) || e), share = null,
}) {
  const { el } = ui;
  const uid = `zm-transfer-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const cache = new Map(); // veren anahtari -> Promise<{ cut, receivers }>
  if (initial) cache.set(sideKey(first), Promise.resolve(initial));
  const stateOf = (g) => {
    const k = sideKey(g);
    if (!cache.has(k)) {
      const p = Promise.resolve().then(() => compute(g));
      p.catch(() => cache.delete(k));
      cache.set(k, p);
    }
    return cache.get(k);
  };

  let giver = first;
  let cur = null; // secili verenin { cut, receivers }; hesaplanirken null
  let failed = '';
  let chosen = null; // Alan anahtari ('new' = yeni devlet / bolge)
  let token = 0;
  let primaryBtn = null;
  let rows = [];

  // ust serit: Veren ⇄ Alan
  const giverName = el('strong.zm-tr-side-name');
  const giverKind = el('span.zm-tr-kind');
  const recvName = el('strong.zm-tr-side-name');
  const recvKind = el('span.zm-tr-kind');
  const swapBtn = el('button.btn.zm-tr-swap', {
    type: 'button',
    title: t('Yönü çevir: alan taraf veren olur', 'Swap direction: the receiver becomes the giver'),
    'aria-label': t('Yönü çevir', 'Swap direction'),
    onclick: () => swap(),
  }, '⇄');
  const pair = el('div.zm-tr-pair', { role: 'group', 'aria-label': t('Aktarımın yönü', 'Direction of the transfer') },
    el('div.zm-tr-side.zm-tr-giver', {}, el('span.zm-tr-side-label', {}, t('Veren', 'Giver')), giverName, giverKind),
    swapBtn,
    el('div.zm-tr-side.zm-tr-receiver', {}, el('span.zm-tr-side-label', {}, t('Alan', 'Receiver')), recvName, recvKind));
  const info = el('div.zm-tr-info');

  // Veren sutunu
  const giverRadios = new Map();
  const giverList = el('div.zm-tr-list', { role: 'radiogroup', 'aria-label': t('Veren', 'Giver') });
  for (const g of givers) {
    const r = el('input', { type: 'radio', name: `${uid}-giver`, value: sideKey(g) });
    r.checked = sideKey(g) === sideKey(first);
    r.addEventListener('change', () => { if (r.checked) setGiver(g); });
    giverRadios.set(sideKey(g), r);
    giverList.append(el('label.zm-tr-opt', {}, r, el('span.zm-tr-name', {}, g.name),
      Number.isFinite(g.overlap) ? el('span.zm-tr-tag', {}, t('≈{a} km²', '≈{a} km²', { a: fmtArea(g.overlap) })) : null,
      el('span.zm-tr-kind', {}, kindText(g))));
  }
  const giverCol = el('section.zm-tr-col.zm-tr-col-giver', {},
    el('h4.zm-tr-col-head', {}, t('Veren', 'Giver'), el('span.zm-tr-col-hint', {}, t('çizimin girdiği topraklar', 'territory inside the drawing'))),
    giverList);

  // Alan sutunu
  const nameIn = el('input.input', { type: 'text', maxLength: 200, value: t('Yeni ülke', 'New country'), 'aria-label': t('Yeni ülkenin ya da bölgenin adı', 'Name of the new country or area') });
  nameIn.addEventListener('input', () => sync());
  const nameRow = el('label.field.zm-tr-newname', {}, el('span', {}, t('Adı', 'Name')), nameIn);
  const search = el('input.input.zm-tr-search', {
    type: 'search', placeholder: t('Ülke ara…', 'Search countries…'), autocomplete: 'off',
    'aria-label': t('Alan tarafı ara', 'Search for the receiving side'),
  });
  const list = el('div.zm-tr-list', { role: 'radiogroup', 'aria-label': t('Alan', 'Receiver') });
  const empty = el('p.zm-tr-empty', { hidden: true }, t('Eşleşen ülke yok', 'No matching country'));
  const status = el('p.zm-tr-status', { role: 'status', 'aria-live': 'polite', hidden: true });
  const recvCol = el('section.zm-tr-col.zm-tr-col-receiver', {},
    el('h4.zm-tr-col-head', {}, t('Alan', 'Receiver'), el('span.zm-tr-col-hint', {}, t('toprağı kim alır', 'who gets the territory'))),
    search, status, list, empty);

  const body = el('div.zm-tr', {}, pair, info, el('div.zm-tr-cols', {}, giverCol, recvCol), nameRow, share ? share.node : null);

  function receiverSide() {
    return cur && chosen && chosen !== 'new' ? cur.receivers.find((s) => sideKey(s) === chosen) || null : null;
  }

  function renderInfo() {
    info.replaceChildren();
    if (notice && sideKey(giver) === sideKey(first)) info.append(el('p.zm-tr-note.zm-tr-auto', {}, notice));
    if (!cur) return;
    const cut = cur.cut;
    const area = fmtArea(cut.area);
    info.append(el('p.zm-tr-lead', {}, cut.whole
      ? t('Çizim {name} topraklarının tamamını kapsıyor (≈{a} km²). Bu toprak kime geçsin?', 'The drawing covers all of the territory of {name} (≈{a} km²). Who should receive it?', { name: giver.name, a: area })
      : t('Bu alanda kalan {name} toprağı (≈{a} km²) kime geçsin?', 'Who should receive the territory of {name} inside this area (≈{a} km²)?', { name: giver.name, a: area })));
    info.append(cut.whole
      ? el('p.zm-tr-warn', {}, giver.kind === 'country'
        ? t('{name} haritadan kalkar (birleştirmedeki gibi).', '{name} will be removed from the map (as in a merge).', { name: giver.name })
        : t('"{name}" bölgesi silinir.', 'The area "{name}" will be deleted.', { name: giver.name }))
      : el('p.zm-tr-note', {}, t('Çizimin {name} dışında kalan kısmı (başka ülkeler, deniz) değişmez.', 'The part of the drawing outside {name} (other countries, sea) does not change.', { name: giver.name })));
  }

  function applyFilter() {
    const q = foldText(search.value).trim();
    let shown = 0;
    let firstShown = null;
    for (const x of rows) {
      const ok = x.key === 'new' || !q || x.hay.includes(q);
      x.row.hidden = !ok;
      if (ok && x.key !== 'new') { shown++; if (!firstShown) firstShown = x; }
    }
    empty.hidden = !cur || shown > 0;
    // secili satir suzgecte gizlendiyse ilk gorunen secilir: gorunmeyen bir taraf secili kalmasin
    const sel = rows.find((x) => x.key === chosen);
    if (sel && sel.row.hidden && firstShown) { firstShown.radio.checked = true; chosen = firstShown.key; }
  }

  function renderReceivers() {
    list.replaceChildren();
    rows = [];
    if (!cur) return;
    const choices = [...cur.receivers.map((s) => ({ key: sideKey(s), side: s })), { key: 'new', side: null }];
    for (const c of choices) {
      const r = el('input', { type: 'radio', name: `${uid}-receiver`, value: c.key });
      r.checked = c.key === chosen;
      r.addEventListener('change', () => { if (r.checked) { chosen = c.key; sync(); } });
      let tag = null;
      if (c.side && c.side.contact > 0) tag = el('span.zm-tr-tag.near', {}, t('Sınır komşusu', 'Borders it'));
      else if (c.side && Number.isFinite(c.side.dist)) tag = el('span.zm-tr-tag', {}, t('≈{d} km', '≈{d} km', { d: fmtCount(Math.max(1, Math.round(c.side.dist))) }));
      const text = c.side ? c.side.name : t('Yeni ülke / bölge', 'New country / area');
      const row = el(`label.zm-tr-opt${c.side ? '' : '.zm-tr-new'}`, {}, r, el('span.zm-tr-name', {}, text), tag, c.side ? el('span.zm-tr-kind', {}, kindText(c.side)) : null);
      rows.push({ row, radio: r, key: c.key, hay: c.side ? foldText(`${c.side.name} ${c.side.kind === 'country' ? c.side.id : ''}`) : '' });
      list.append(row);
    }
    applyFilter();
  }

  function sync() {
    giverName.textContent = giver.name;
    giverKind.textContent = kindText(giver);
    const target = receiverSide();
    if (!cur) {
      recvName.textContent = '…';
      recvKind.textContent = '';
    } else if (chosen === 'new') {
      recvName.textContent = nameIn.value.trim() || t('Yeni ülke / bölge', 'New country / area');
      recvKind.textContent = t('Yeni', 'New');
    } else {
      recvName.textContent = target ? target.name : '…';
      recvKind.textContent = target ? kindText(target) : '';
    }
    nameRow.hidden = !cur || chosen !== 'new';
    status.hidden = !!cur;
    status.textContent = failed || (cur ? '' : t('Hesaplanıyor…', 'Calculating…'));
    status.classList.toggle('error', !!failed);
    search.disabled = !cur;
    // yon cevirme: alan taraf da cizimle ortusuyorsa (veren listesindeyse)
    swapBtn.disabled = !(cur && target && giverRadios.has(chosen));
    const ready = () => { if (primaryBtn) primaryBtn.disabled = !cur || !!(share && share.busy()); };
    if (share) {
      const name = nameIn.value.trim();
      share.set(cur && (target || chosen === 'new') ? { givers: [{ side: giver, piece: cur.cut.piece, whole: cur.cut.whole }], into: target, newName: name } : null).then(ready);
    }
    ready();
  }

  async function setGiver(g, prefer = null) {
    giver = g;
    for (const [k, r] of giverRadios) r.checked = k === sideKey(g);
    const my = ++token;
    cur = null;
    failed = '';
    onPiece(null);
    renderInfo();
    renderReceivers();
    sync();
    let st;
    try {
      st = await stateOf(g);
    } catch (e) {
      if (my !== token) return;
      failed = errorText(e);
      sync();
      return;
    }
    if (my !== token) return;
    if (!st || !st.cut) {
      failed = t('Çizdiğiniz alan {name} topraklarına girmiyor.', 'The area you drew does not enter the territory of {name}.', { name: g.name });
      sync();
      return;
    }
    cur = st;
    chosen = nextReceiverKey(chosen, [...st.receivers.map(sideKey), 'new'], sideKey(g), prefer);
    onPiece(st.cut.piece);
    renderInfo();
    renderReceivers();
    sync();
  }

  function swap() {
    const target = receiverSide();
    if (!target || !giverRadios.has(chosen)) return;
    const next = givers.find((g) => sideKey(g) === chosen);
    if (next) setGiver(next, sideKey(giver));
  }

  search.addEventListener('input', () => { applyFilter(); sync(); });

  const done = ui.modal({
    title: t('Toprak aktar', 'Transfer territory'),
    body,
    wide: true,
    extraClass: 'zm-beside-map',
    onOpen: (m) => {
      besideMap(m);
      primaryBtn = (m && m.box && m.box.querySelector && m.box.querySelector('.modal-foot .btn.primary')) || null;
      sync();
    },
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      { label: t('Aktar', 'Transfer'), kind: 'primary', onClick: () => {
        if (!cur || (share && share.busy())) return false;
        // suzgecte gizlenen bir taraf secili kalmissa aktarilmaz: kullanici gormedigi tarafa toprak vermesin
        const sel = rows.find((x) => x.key === chosen);
        if (sel && sel.row.hidden) { search.focus(); return false; }
        const target = chosen === 'new' ? null : receiverSide();
        if (chosen !== 'new' && !target) return false;
        return { giver, cut: cur.cut, target, newName: nameIn.value.trim(), share: share ? share.value() : null };
      } },
    ],
  });
  setGiver(first, preferReceiver);
  return done.then((v) => (v && v.giver ? v : null));
}

// Cok parcali geometride islem yalniz kutusu degen parcalarda yapilir (Kanada 141, Rusya 101 parca):
// degmeyen adalar oldugu gibi geri eklenir.
function partsByBox(geom, box) {
  const near = [];
  const far = [];
  for (const p of polygonsOf(geom)) {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const c of p[0]) { if (c[0] < x0) x0 = c[0]; if (c[0] > x1) x1 = c[0]; if (c[1] < y0) y0 = c[1]; if (c[1] > y1) y1 = c[1]; }
    (bboxHit([x0, y0, x1, y1], box) ? near : far).push(p);
  }
  return { near, far };
}

function polysGeom(list) {
  return list.length === 1 ? { type: 'Polygon', coordinates: list[0] } : { type: 'MultiPolygon', coordinates: list };
}

export function clipOp(kind, geom, other) {
  const { near, far } = partsByBox(geom, turf.bbox(other));
  if (!near.length) {
    if (kind === 'difference') return geom;
    if (kind === 'intersect') return null;
  }
  const base = near.length ? turf.feature(polysGeom(near)) : null;
  let res;
  if (kind === 'intersect') {
    res = turf.intersect(turf.featureCollection([base, turf.feature(other)]));
    return res ? fromPolygons(polygonsOf(res.geometry)) : null;
  }
  if (kind === 'difference') {
    res = turf.difference(turf.featureCollection([base, turf.feature(other)]));
  } else {
    res = base ? turf.union(turf.featureCollection([base, turf.feature(other)])) : turf.feature(other);
  }
  return fromPolygons([...(res ? polygonsOf(res.geometry) : []), ...far]);
}

// Hesap: alan tarafin yeni geometrisi + verenin kalan geometrisi (null = tamami gitti)
async function computeTransfer(giver, cut, target) {
  let targetGeom;
  if (!target) {
    targetGeom = cut.piece;
  } else {
    await yieldToBrowser();
    targetGeom = clipOp('union', target.geom, alignTo(cut.piece, target.geom));
  }
  return {
    // SPEC-v46 K7: iki yeni sinir da kirintisiz (sonraki il aktarmayi kilitlemesin)
    targetGeom: checkSize(settleBorder(targetGeom, giver.geom, target && target.geom), target ? target.name : t('Yeni ülke', 'New country')),
    giverGeom: cut.rest ? checkSize(settleBorder(cut.rest, giver.geom), giver.name) : null,
  };
}

let transferBusy = false;

// Toprak aktar araci: cizilen alan geldi. false: islem yapilmadi (arac yeniden cizime hazir).
// Secili ulke (ya da bolge) baslangic verenidir; pencerede Veren ve Alan degistirilebilir (gelistirme plani 11).
export async function transferWithPolygon(drawnGeom) {
  if (transferBusy) return false;
  if (!canTransfer()) return false;
  if (!drawnGeom || (drawnGeom.type !== 'Polygon' && drawnGeom.type !== 'MultiPolygon')) return false;
  transferBusy = true;
  let preview = null;
  const showPiece = (piece) => {
    if (preview) { preview.remove(); preview = null; }
    if (piece) preview = showTransferPreview(piece);
  };
  try {
    const drawn = fromPolygons(polygonsOf(drawnGeom));
    if (!drawn) { ctx.ui.toast(t('Çizilen alan çok küçük', 'The drawn area is too small'), 'error'); return false; }
    // bir veren icin kesilen parca ve alan taraf listesi
    const stateFor = async (g) => {
      const cut = await cutGiver(g, drawn);
      return { cut, receivers: cut ? await receiverChoices(g, cut.piece) : [] };
    };
    const selected = selectedGiverSide();
    let givers;
    let first = null;
    let initial = null;
    let preferReceiver = null;
    try {
      givers = await withBusy(t('Örtüşen ülkeler aranıyor…', 'Finding overlapping countries…'), () => giverCandidates(drawn));
      first = selected ? givers.find((g) => sideKey(g) === sideKey(selected)) || null : null;
      if (selected && !first) {
        // secili taraf listede yok (devlet olmayan bolge ya da kenar kirintisi): cizimle ortusuyorsa listenin basina
        // girer; ortusmuyorsa veren cizimin girdigi taraf olur, secili taraf Alan'a onerilir (yon karisikligi)
        const st = await withBusy(t('Hesaplanıyor…', 'Calculating…'), () => stateFor(selected));
        if (st.cut) {
          first = { ...selected, overlap: st.cut.area };
          givers = [first, ...givers];
          initial = st;
        } else if (givers.length) {
          preferReceiver = sideKey(selected);
        } else {
          ctx.ui.toast(t('Çizdiğiniz alan {name} topraklarına girmiyor. Hiçbir şey değişmedi.', 'The area you drew does not enter the territory of {name}. Nothing changed.', { name: selected.name }), 'error', 6000);
          return false;
        }
      }
      if (!givers.length) {
        ctx.ui.toast(t('Çizdiğiniz alan hiçbir ülkenin topraklarına girmiyor', 'The area you drew does not enter the territory of any country'), 'error', 6000);
        return false;
      }
      if (!first) first = givers[0];
      if (!initial) initial = await withBusy(t('Hesaplanıyor…', 'Calculating…'), () => stateFor(first));
    } catch (e) {
      ctx.ui.toast(geoErrorText(e), 'error', 7000);
      return false;
    }
    if (!initial.cut) {
      ctx.ui.toast(t('Çizdiğiniz alan {name} topraklarına girmiyor. Hiçbir şey değişmedi.', 'The area you drew does not enter the territory of {name}. Nothing changed.', { name: first.name }), 'error', 6000);
      return false;
    }
    let notice = '';
    if (preferReceiver) {
      const asReceiver = initial.receivers.some((s) => sideKey(s) === preferReceiver);
      notice = asReceiver
        ? t('Seçili {name} çizimle örtüşmüyor: veren, çizimin girdiği {giver} oldu; {name} alan taraf olarak seçildi. Gerekirse değiştirin.',
          'The selected {name} does not overlap the drawing: the giver is {giver}, whose territory the drawing enters, and {name} is set as the receiver. Change them if needed.',
          { name: selected.name, giver: first.name })
        : t('Seçili {name} çizimle örtüşmüyor: veren, çizimin girdiği {giver} oldu. Gerekirse değiştirin.',
          'The selected {name} does not overlap the drawing: the giver is {giver}, whose territory the drawing enters. Change it if needed.',
          { name: selected.name, giver: first.name });
    }
    const answer = await transferDialog({
      ui: ctx.ui, givers, first, initial, preferReceiver, notice, compute: stateFor, onPiece: showPiece, errorText: geoErrorText,
      share: sharePanel({ ui: ctx.ui }),
    });
    if (!answer) return false;
    let res;
    try {
      res = await withBusy(t('Hesaplanıyor…', 'Calculating…'), () => computeTransfer(answer.giver, answer.cut, answer.target));
    } catch (e) {
      ctx.ui.toast(geoErrorText(e), 'error', 7000);
      return false;
    }
    showPiece(null);
    return await applyTransfer(answer.giver, answer.cut, answer.target, res, answer.newName, answer.share);
  } finally {
    showPiece(null);
    transferBusy = false;
  }
}

// ---------------------------------------------------------------- toprak aktarin kaydi (SPEC-v7 3)
// Alan taraf, veren taraf ve baglar tek `country:batch` op'uyla gider: sunucuda biri duserse hicbir sey degismez.
// Eski iki adimli yol ve istemci tarafi geri alma (genel denetim Y2: undoPlan, undoWrite) bununla kalkti.

async function applyTransfer(giver, cut, target, res, newName, share = null) {
  const opts = share ? { draft: true } : {}; // ulke durumu da degisiyorsa sinir da taslakta: ikisi ayni yayinda (SPEC-v41 4.3)
  const plan = newPlan();
  const refs = []; // etkilenen her sey: birlikte yayinlanir
  let targetRef = null;
  let giverDrafted = false;
  let ok = false;
  await withBusy(t('Kaydediliyor…', 'Saving…'), async () => {
    if (!target) {
      const layerId = defaultCountryLayerId() || await ensureItemLayerId();
      if (!layerId) { ctx.ui.toast(t('Yeni bölge için uygun bir katman yok', 'There is no suitable layer for the new area'), 'error'); return; }
      const id = planItemCreate(plan, {
        type: 'polygon', kind: 'state', layerId,
        ...(!newName || ['Yeni ülke', 'New country'].includes(newName) ? { title: 'Yeni ülke', titleEn: 'New country' } : { title: newName.slice(0, 200), titleEn: '' }),
        geometry: res.targetGeom,
        style: { paletteId: '', color: '#f59e0b', color2: '', pattern: 'solid', fg: '', border: '', fillOpacity: 0.3, opacity: 1, weight: 1.5, dashArray: '' },
        visibility: { ...NEW_OVERRIDE_VISIBILITY },
      });
      targetRef = { kind: 'item', id };
    } else if (target.kind === 'country') {
      // delegelerin gordugu alici ulkenin yeni siniri taslaga gider (SPEC-v4 7)
      planCountryChange(plan, target.id, { geometry: res.targetGeom }, opts);
      targetRef = { kind: 'country', id: target.id };
    } else {
      planItemUpdate(plan, target.id, { geometry: res.targetGeom });
      targetRef = { kind: 'item', id: target.id };
    }
    refs.push(targetRef);
    if (giver.kind === 'country') {
      // kalan sinir ya da (tamami gittiyse) haritadan kalkma: delegelerin gordugu ulkede taslak, yoksa dogrudan.
      // Baskent kurali (SPEC-v4 5) kendiliginden isler: baskent aktarilan parcadaysa verenin guncel sinirinda degildir.
      giverDrafted = planCountryChange(plan, giver.id, res.giverGeom ? { geometry: res.giverGeom } : { hidden: true, ...joinField(share, giver.id, targetRef.id) }, opts).draft;
      refs.push({ kind: 'country', id: giver.id });
    } else if (res.giverGeom) {
      planItemUpdate(plan, giver.id, { geometry: res.giverGeom });
      refs.push({ kind: 'item', id: giver.id });
    } else {
      // silinen bolgenin bag zinciri alan tarafa gecer: bagli degisiklikler kumeden kopmasin (Y-1)
      const links = linkedOf(store.rawItem(giver.id)).filter((r) => !r.hide && !sameRef(r, targetRef));
      planItemDelete(plan, giver.id);
      refs.push(...links);
    }
    planShares(plan, share, targetRef);
    // etkilenen taraflar birlikte yayinlanir: hangisinin panelinden yayinlanirsa digerleri de acilir (D Y-3)
    planLinkAll(plan, refs);
    const from = sideNames(giver);
    const to = target ? sideNames(target) : { tr: newName || 'Yeni ülke', en: newName || 'New country' };
    ok = await sendPlan(plan, `Toprak aktardı: ${from.tr} → ${to.tr}`, `Transferred territory: ${from.en} → ${to.en}`);
  });
  if (!ok || !targetRef) return false;
  const waiting = awaitsPublish(targetRef);
  const to = target ? target.name : (newName || t('Yeni ülke', 'New country'));
  const vars = { from: giver.name, to, a: fmtArea(cut.area) };
  const parts = [t('Toprak aktarıldı: {from} → {to} (≈{a} km²).', 'Territory transferred: {from} → {to} (≈{a} km²).', vars)];
  if (cut.whole) {
    parts.push(giver.kind !== 'country'
      ? t('"{from}" bölgesi silindi.', 'The area "{from}" was deleted.', vars)
      : giverDrafted
        ? t('{from} sizin haritanızdan kalktı; delegelerin haritasından yayınlanınca kalkar.', '{from} is removed from your map; it leaves the delegates\' map when published.', vars)
        : t('{from} haritadan kalktı.', '{from} was removed from the map.', vars));
  }
  if (waiting) parts.push(t('Değişiklik şu an yalnız Kriz Masasında görünür; panelden yayınlayın.', 'The change is visible only to the Crisis Staff for now; publish it from the panel.'));
  ctx.ui.toast(parts.join(' '), 'ok', waiting || cut.whole ? 8000 : 4500);
  if (store.tool === 'transfer') store.setTool('select');
  store.select(targetRef);
  scrollInspectorTop();
  return true;
}

// Islemin sonucu yayin bekliyor mu: varlik herkese acik degil, kumede taslak ya da herkese acik olmayan bag var
export function awaitsPublish(ref) {
  const ent = entityOf(ref);
  if (!ent) return false;
  if (effectiveVisibility(ent, layerById(ent.layerId)).mode !== 'public') return true;
  return chainHasDraft(ref) || pendingOf(ref).length > 0;
}
