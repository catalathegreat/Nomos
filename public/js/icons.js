// Zorby Map ikon sistemi (docs/SPEC-v2.md C1-C5).
// Google My Maps semasi korunur: renkli kap (daire varsayilan) + beyaz glif.
//   mm:<id>  My Maps yeni set glifi, /mymaps/glyph/<id>.png maske olarak fg renginde boyanir
//   mmo:<id> My Maps eski set gorseli, /mymaps/older/<id>.png oldugu gibi <img>
//   zm:<ad>  Zorby ozel sembolu: My Maps glif stilinde satir ici SVG (24x24, duz dolgu, sade siluet)
// Cizimde renk: resolveColors(spec, palette). SPEC-v37 2: renk tarafin kimligidir; ikon koyarken kullanici rengi degil
// tarafi secer (secicide "Taraf" cipleri), ozel renk yalniz "Gelismis: ozel renk" altinda. Dost/dusman renkle kodlanmaz.
import { asset } from './asset.js';
import { ECHELONS, STATUSES, ICON_SHAPES, normalizeIcon, normalizeIconKey } from '/shared/schema.js';
import { resolveColors, darken } from '/shared/colors.js';
import { t, label, getLang } from '/shared/i18n.js';
import { el, clear, modal, escapeHtml } from './ui.js';
import { store } from './store.js';
import { setIconNamer } from '/shared/given-names.js';
import { colorButton, closeColorPopover, loadCatalog } from './colorpicker.js';
import { cardBadge, setIdColor } from './idbadge.js';

// ---------------------------------------------------------------- katalog yukleme (ust seviye)

async function loadTr() {
  try {
    const res = await fetch(asset('/data/mymaps-tr.json'));
    if (!res.ok) return {};
    const data = await res.json();
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

const [CATALOG, TRDATA] = await Promise.all([loadCatalog(), loadTr()]);
const TR_CATS = (TRDATA && TRDATA.categories) || {};
const TR_ICONS = (TRDATA && TRDATA.icons) || {};
const TR_OLDER = (TRDATA && TRDATA.older) || {};
const NEWER_ALL = (CATALOG && CATALOG.newerAll) || {};
const OLDER_ALL = (CATALOG && CATALOG.older) || {};

// ---------------------------------------------------------------- SVG cizim yardimcilari

const n2 = (v) => Math.round(v * 100) / 100;
const P = (d) => `<path d="${d}"/>`;
const L = (d, w = 2) => `<path d="${d}" fill="none" stroke-width="${w}"/>`;
const LD = (d, w, dash) => `<path d="${d}" fill="none" stroke-width="${w}" stroke-dasharray="${dash}" stroke-linecap="butt"/>`;
const C = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`;
const OC = (cx, cy, r, w = 2) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke-width="${w}"/>`;
const R = (x, y, w, h, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;
// "kesik" parcalar kap renginde boyanir (--zm-cut): glifte bosluk etkisi verir
const X = (d) => `<path class="zc" d="${d}"/>`;
const XC = (cx, cy, r) => `<circle class="zc" cx="${cx}" cy="${cy}" r="${r}"/>`;
const XR = (x, y, w, h, rx = 0) => `<rect class="zc" x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;
const XL = (d, w = 1) => `<path class="zcs" d="${d}" fill="none" stroke-width="${w}"/>`;
const G = (tf, inner) => `<g transform="${tf}">${inner}</g>`;

function starPath(cx, cy, Ro, Ri, n = 5, rot = -90) {
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const rad = ((rot + (i * 180) / n) * Math.PI) / 180;
    const rr = i % 2 === 0 ? Ro : Ri;
    d += `${i === 0 ? 'M' : 'L'}${n2(cx + rr * Math.cos(rad))} ${n2(cy + rr * Math.sin(rad))}`;
  }
  return `${d}Z`;
}

function sectorPath(cx, cy, r0, r1, a0, a1) {
  const p = (r, a) => {
    const rad = (a * Math.PI) / 180;
    return `${n2(cx + r * Math.cos(rad))} ${n2(cy + r * Math.sin(rad))}`;
  };
  return `M${p(r0, a0)}L${p(r1, a0)}A${r1} ${r1} 0 0 1 ${p(r1, a1)}L${p(r0, a1)}A${r0} ${r0} 0 0 0 ${p(r0, a0)}Z`;
}

// Yerel eksende +x yonunde fuze; merkez (cx,cy), aci derece
function missile(cx, cy, len, w, ang) {
  const h = len / 2; const a = w / 2; const nose = w * 1.6;
  const d = `M${n2(-h)} ${n2(-a)}H${n2(h - nose)}L${n2(h)} 0L${n2(h - nose)} ${n2(a)}H${n2(-h)}Z`
    + `M${n2(-h)} ${n2(-a)}l${n2(-w * 0.3)} ${n2(-w * 0.9)}h${n2(w * 1.5)}l${n2(w * 0.6)} ${n2(w * 0.9)}Z`
    + `M${n2(-h)} ${n2(a)}l${n2(-w * 0.3)} ${n2(w * 0.9)}h${n2(w * 1.5)}l${n2(w * 0.6)} ${n2(-w * 0.9)}Z`;
  return `<path transform="translate(${cx} ${cy}) rotate(${ang})" d="${d}"/>`;
}

function trefoil(cx, cy, r0, r1, cut) {
  let s = cut ? XC(cx, cy, r0 * 0.55) : C(cx, cy, r0 * 0.55);
  for (const a of [-90, 30, 150]) {
    const d = sectorPath(cx, cy, r0, r1, a - 30, a + 30);
    s += cut ? X(d) : P(d);
  }
  return s;
}

function virus() {
  let s = C(12, 12, 5.2);
  for (let i = 0; i < 8; i++) {
    const a = (i * 45 * Math.PI) / 180;
    const p = (r) => `${n2(12 + r * Math.cos(a))} ${n2(12 + r * Math.sin(a))}`;
    s += L(`M${p(4.6)}L${p(8)}`, 1.8) + C(n2(12 + 8.6 * Math.cos(a)), n2(12 + 8.6 * Math.sin(a)), 1.5);
  }
  return s + XC(10.2, 10.6, 1.1) + XC(13.7, 13.2, 1.3) + XC(10.6, 14.2, 0.8);
}

function biohazard() {
  let s = '';
  for (const deg of [-90, 30, 150]) {
    const a = (deg * Math.PI) / 180;
    s += C(n2(12 + 4.4 * Math.cos(a)), n2(12 + 4.4 * Math.sin(a)), 4.6);
  }
  for (const deg of [-90, 30, 150]) {
    const a = (deg * Math.PI) / 180;
    s += XC(n2(12 + 6.1 * Math.cos(a)), n2(12 + 6.1 * Math.sin(a)), 3.3);
  }
  return s + `<circle class="zcs" cx="12" cy="12" r="3.4" fill="none" stroke-width="1.1"/>` + XC(12, 12, 1.5);
}

const PLANE_STRAIGHT = 'M12 4.6c.6 0 .9.6.9 1.4V10l5.8 3v1.5l-5.8-1.5v3.3l1.8 1.3v1.1L12 18.1l-2.7.6v-1.1l1.8-1.3V13l-5.8 1.5V13l5.8-3V6c0-.8.3-1.4.9-1.4z';
const PLANE_FIGHTER = 'M12 4.2l1.1 3.2v3l5.6 5v1.6l-5.6-2.2v2.6l2 1.6v1.2L12 18.6l-3.1.8v-1.2l2-1.6v-2.6l-5.6 2.2v-1.6l5.6-5v-3z';
const BOLT = 'M14.2 1.4L4.6 13.6h6.2L9.4 22.6l10-13.2h-6.4z';
const TRACK = R(2.5, 14.2, 19, 5.6, 2.8) + XC(5.6, 17, 1.1) + XC(9.1, 17, 1.1) + XC(12.6, 17, 1.1) + XC(16.1, 17, 1.1) + XC(19.2, 17, 1.1);
const TRUCK_CAB = P('M2.2 17V13l1.8-3h3.6v7z') + X('M3.4 13l1.1-1.9h2v1.9z') + R(7.8, 15, 14, 2, 0.4);
const TRUCK_WHEELS = C(5, 18.4, 1.9) + C(12, 18.4, 1.9) + C(18.4, 18.4, 1.9) + XC(5, 18.4, 0.7) + XC(12, 18.4, 0.7) + XC(18.4, 18.4, 0.7);
const COLUMNS = R(4.2, 10.4, 2.4, 7.8) + R(8.6, 10.4, 2.4, 7.8) + R(13, 10.4, 2.4, 7.8) + R(17.4, 10.4, 2.4, 7.8) + R(2.6, 18.8, 18.8, 2.6, 0.4);
const RIFLE = L('M12 1.5V18', 1.7) + P('M10.8 15.8h2.4l.7 6.4h-3.8z') + P('M12 8.4h1.8v3.2H12z');
const PICK = L('M12 7v15', 1.8) + P('M4.4 6.6C7 4.2 9.4 3 12 3s5 1.2 7.6 3.6l-.9 1C16.6 5.9 14.4 5.2 12 5.2S7.4 5.9 5.3 7.6z');

// Bulunamayan glifler icin yedek: harita igne glifi
const FALLBACK_ART = P('M12 1.8a7.4 7.4 0 0 0-7.4 7.4c0 5.4 7.4 13 7.4 13s7.4-7.6 7.4-13A7.4 7.4 0 0 0 12 1.8z') + XC(12, 9.2, 2.7);

// ---------------------------------------------------------------- Zorby ozel sembolleri (C4)
// Z(anahtar, Turkce ad, English name, arama etiketleri, en yakin My Maps kodu, cizim)

const Z = (key, tr, en, tags, mm, art) => ({ key: `zm:${key}`, short: key, kind: 'zm', label: tr, labelEn: en, tags, mm: String(mm), art });
const HORSE = P('M4 13c2-1.6 6-1.6 9-.8l2.6-4.2 2.4-.6.3 1.8 2.7 2.3-1.3 1.6-2.8-1-1.4 4.2H7z')
  + L('M7.5 15l-2 6.5M10 15l.8 6.5M14 15l-.8 6.5M16 14.5l2.5 7', 1.7);
const RIDER = C(11, 5.2, 1.8) + P('M9.4 7.4h3l.6 4.6H9.2z');
const MAN = C(9, 5, 2.2) + P('M7 9h4l1 6h-1.5l.5 7H9.5L9 17l-.5 5H7l.5-7H6z');

const ZORBY_CATEGORIES = [
  {
    key: 'zm-land', label: 'Kara', labelEn: 'Land', icons: [
      Z('hoplite', 'Hoplit', 'Hoplite', 'hoplit mızrak kalkan hoplite spear shield phalanx', 1588,
        P('M6 7a4 4 0 0 1 8 0v2h-2.5V7.5h-3V9H6z') + L('M6.5 3.5c2-2 5-2 7 0', 1.6)
        + L('M10 17l-2 5M12 17l2 5', 2)
        + C(10, 14, 5) + XL('M8 16.5l2-5 2 5', 1.2)
        + L('M19 22V4', 1.4) + P('M19 1l1.5 3.5h-3z')),
      Z('numidian_cavalry', 'Numidya Süvarisi', 'Numidian cavalry', 'numidya süvari numidian', 1588,
        HORSE + RIDER + C(8, 10, 2.6) + L('M10 10L20 2', 1.2)),
      Z('cavalry', 'Süvari', 'Cavalry', 'süvari atlı cavalry', 1588,
        HORSE + RIDER + L('M13 9l5-7', 1.8)),
      Z('archer', 'Okçu', 'Archer', 'okçu yay archer bow', 1588,
        MAN + L('M15 3c5 4 5 12 0 16', 1.6) + L('M15 3v16M10 11h11', 1)),
      Z('slinger', 'Sapancı', 'Slinger', 'sapancı sapan slinger', 1588,
        MAN + L('M10 10l6-6c3-1 5 1 5 4', 1.2) + C(21, 9, 1.8)),
      Z('horse', 'At', 'Horse', 'at horse', 1588,
        HORSE),
      Z('ox', 'Öküz', 'Ox', 'öküz ox kağnı', 1588,
        R(4, 10, 12, 7, 3) + C(18, 11, 3) + L('M16 9c-2-1-2-3-1-5M20 9c2-1 2-3 1-5', 1.5) + L('M6 16v6M9 16v6M13 16v6M15 16v6', 1.8)),
      Z('horse_scout', 'Atlı Keşif', 'Mounted scout', 'atlı keşif gözcü scout', 1523,
        HORSE + RIDER + L('M12 6h7', 2.4)),
      Z('javelin', 'Ciritçi', 'Javelin thrower', 'cirit javelin peltast', 1588,
        MAN + L('M3 10L22 3', 1.4) + P('M23 2.6l-4 .2 1.3 2.8z')),
      Z('ballista', 'Balista', 'Ballista', 'balista ballista', 1588,
        L('M5 4c6 3 8 9 5 16', 2) + L('M5 4l5 16M4 15l18-7', 1.2) + L('M11 13l-3 9M13 12l4 10', 1.6)),
      Z('catapult', 'Mancınık', 'Catapult', 'mancınık catapult', 1588,
        R(3, 16, 18, 2.5, 1) + C(6, 20, 2) + C(18, 20, 2) + L('M8 16L18 5', 2.2) + C(19, 4, 2.6) + L('M13 16V9', 1.6)),
      Z('siege_tower', 'Kuşatma Kulesi', 'Siege tower', 'kuşatma kulesi siege tower', 1588,
        P('M7 19L9 2h6l2 17z')
        + XL('M8.6 7h6.8M8 13h8', 1.3) + C(8, 21, 2) + C(16, 21, 2)),
      Z('armor', 'Zırhlı / Tank', 'Armour / Tank', 'tank zırhlı tugay armored mbt', 1722,
        TRACK + P('M4.2 14.2l1.4-3h12.8l1.4 3z') + P('M7.6 11.2V8.9c0-.8.6-1.4 1.4-1.4h4.8c.8 0 1.4.6 1.4 1.4v2.3z') + L('M14.6 9.2h7.2', 1.8)),
      Z('mechanized', 'Mekanize Piyade (ZPT)', 'Mechanized infantry (APC)', 'zırhlı personel taşıyıcı apc ifv mekanize', 1859,
        P('M2.5 15.6v-3.4l2.6-3.4h10.6l2.2 2.6h3.6v4.2z') + P('M8 8.8V7.2h4.6v1.6z') + L('M12.6 7.8h5', 1.3)
        + C(5.6, 17, 2.3) + C(10.4, 17, 2.3) + C(15.2, 17, 2.3) + C(19.6, 17, 2.3)
        + XC(5.6, 17, 0.8) + XC(10.4, 17, 0.8) + XC(15.2, 17, 0.8) + XC(19.6, 17, 0.8)),
      Z('artillery', 'Çekili Topçu', 'Towed artillery', 'obüs top topçu howitzer gun', 1588,
        L('M10 14.2L21 6.2', 2.6) + P('M6.6 11.8l4-2.6 2 2.8-4 2.6z') + C(9.2, 16.2, 3.4) + XC(9.2, 16.2, 1.3) + L('M9.2 16.2L2.8 20.6', 2)),
      Z('sp_artillery', 'Kundağı Motorlu Top', 'Self-propelled artillery', 'obüs fırtına howitzer spg', 1722,
        TRACK + P('M4.2 14.2l1.4-3h12.8l1.4 3z') + P('M6 11.2V8.2h8.2l2 3z') + L('M14.6 9L21.6 3.8', 2)),
      Z('rocket_artillery', 'Çok Namlulu Roketatar', 'Multiple rocket launcher', 'roket mlrs çnra katyuşa grad himars', 1856,
        TRUCK_CAB + G('rotate(-28 15 12)', R(8.5, 9.8, 13, 4.6, 0.6) + XL('M9.5 11.3h11M9.5 12.9h11', 0.7)) + TRUCK_WHEELS),
      Z('missile', 'Balistik Füze Rampası', 'Ballistic missile launcher', 'füze tel scud balistik rampa', 1856,
        TRUCK_CAB + missile(14.6, 10.6, 15, 2.8, -30) + L('M10.4 15.4l2.4-2.8', 1.4) + TRUCK_WHEELS),
      Z('sam', 'Hava Savunma Füzesi (SAM)', 'Surface-to-air missile (SAM)', 'sam füze hava savunma s-400 patriot', 1856,
        P('M4 21.4l1.6-3.6h12.8l1.6 3.6z') + L('M8 17.6l3-4', 1.6) + missile(9.5, 9.5, 13, 2.4, -60) + missile(14.2, 10.6, 13, 2.4, -60)),
      Z('air_defense', 'Uçaksavar', 'Anti-aircraft gun', 'uçaksavar hava savunma aa gun flak', 1588,
        P('M5 21.4l2-3.6h10l2 3.6z') + C(12, 15.6, 3) + L('M10.8 14L6.2 4.2', 1.6) + L('M13.6 13.6L9 3.8', 1.6)),
      Z('radar', 'Radar', 'Radar', 'radar erken uyarı early warning', 1529,
        P('M4 6.5c0 6.4 5.1 11.5 11.5 11.5z') + L('M9.4 12.8L15.8 6.4', 1.5) + C(16.4, 5.8, 1.5)
        + P('M8.4 22l2-4.6h2.6l2 4.6z') + L('M18.2 2.6a4.5 4.5 0 0 1 3.2 3.2', 1.4)),
      // SPEC-v9 1.3: elektronik harp (karistirma araci): kamyon, kasa, anten diregi ve iki yanda kirik dalga
      Z('ew', 'Elektronik Harp', 'Electronic warfare', 'elektronik harp karıştırma karistirma jammer jamming ew', 1529,
        TRUCK_CAB + R(8.4, 9.4, 12.4, 5.2, 0.6) + XL('M10 12h9', 0.8) + L('M14.6 9.4V3.6', 1.4)
        + L('M10.2 2.6l1.6 1.4-1.6 1.4 1.6 1.4', 1.1) + L('M19 2.6l-1.6 1.4 1.6 1.4-1.6 1.4', 1.1) + TRUCK_WHEELS),
      Z('elephant', 'Savaş Fili', 'War elephant', 'savaş fili war elephant', 1588,
        R(7, 8, 13, 9, 4) + C(7.5, 9.5, 4) + L('M4.5 10C2 13 2 18 4.5 20', 2.2) + L('M9 16v5.5M13 16v5.5M18 16v5.5', 2.6) + XL('M9 7c3 2 2 6-1 6', 1)),
      Z('legionary', 'Lejyoner', 'Legionary', 'lejyoner roma legionarius', 1588,
        MAN + R(12.5, 9, 7, 11, 2) + XL('M16 10v9M13.5 14.5h5', 1) + L('M4 8v12', 1.6)),
      Z('airborne', 'Paraşütçü / Hava İndirme', 'Paratroopers / Airborne', 'paraşüt hava indirme airborne', 1838,
        P('M3 11.2a9 8.4 0 0 1 18 0c-.8-.8-2.1-.8-3 0-.9-.8-2.1-.8-3 0-.9-.8-2.1-.8-3 0-.9-.8-2.1-.8-3 0-.9-.8-2.2-.8-3 0z')
        + L('M3.4 11.4l7.4 6.6M20.6 11.4l-7.4 6.6M9 11.3l2.4 6.5M15 11.3l-2.4 6.5', 1) + C(12, 17.4, 1.5) + P('M10.6 19h2.8l.4 3.2h-3.6z')),
      Z('mountain', 'Dağ Birliği', 'Mountain troops', 'dağ komando alpin mountain', 1634,
        P('M1.5 20.5l7-12 3.6 5.4 3-4.2 7.4 10.8z') + X('M8.5 8.5l-2.4 4.1 1.5-.5 1 1 1.1-1.2 1.2.6z')),
      Z('lancer', 'Mızraklı Süvari', 'Lancer cavalry', 'süvari atlı mızrak lancer cavalry horse', 1588,
        P('M4 12.5c2-1.6 6-1.6 9-.8l2.6-4.2 2.4-.6.3 1.8 2.7 2.3-1.3 1.6-2.8-1-1.4 4.2H7z')
        + L('M7.5 14l-2 7M10 14.5l.8 6.5M14 14.5l-.8 6.5M16 14l2.5 6.5', 1.7)
        + C(11, 5.2, 1.8) + P('M9.4 7.4h3l.6 4.6H9.2z')
        + L('M3 11.5L22 2.5', 1.2)),
      Z('sniper', 'Keskin Nişancı', 'Sniper', 'keskin nişancı dürbünlü tüfek sniper', 1588,
        P('M1.8 15.2l3.8-1.9h8.8l.8-.9h7.2v1.7h-6.6l-1.3 1.3H8.8l-2.6 3.4H3.2z') + R(6.5, 9.4, 6.4, 2.2, 1.1)
        + L('M8 11.6v1.2M11.4 11.6v1.2', 1) + L('M16 14l-1.6 5M16 14l1.6 5', 1.1)),
      Z('engineer', 'İstihkâm', 'Engineers', 'istihkam kürek çekiç mühendis engineer', 1551,
        G('rotate(45 12 12)', L('M12 22V10.6', 2) + P('M9.2 11.4V6.2L12 2.4l2.8 3.8v5.2z'))
        + G('rotate(-45 12 12)', L('M12 22V7', 2) + R(8.2, 3, 7.6, 4.2, 0.8))),
      Z('logistics', 'Lojistik / İkmal', 'Logistics / Supply', 'lojistik ikmal depo cephane supply depot', 1722,
        R(2.5, 12.5, 8.6, 8.6, 1) + R(12.9, 12.5, 8.6, 8.6, 1) + R(7.7, 3.3, 8.6, 8.6, 1) + XL('M2.5 16.8h8.6M12.9 16.8h8.6M7.7 7.6h8.6', 1)),
      Z('field_hospital', 'Sahra Hastanesi', 'Field hospital', 'sahra hastanesi revir medical', 1807,
        P('M1.8 20.5L12 4.5l10.2 16z') + XR(10.7, 11.2, 2.6, 7.6, 0.3) + XR(8, 13.7, 8, 2.6, 0.3)),
      Z('recon', 'Keşif', 'Reconnaissance', 'keşif dürbün recon scout', 1523,
        R(3.5, 9.2, 7, 10.6, 3.2) + R(13.5, 9.2, 7, 10.6, 3.2) + R(10, 10.6, 4, 3.4, 1) + R(4.6, 5.2, 4.8, 4.6, 1) + R(14.6, 5.2, 4.8, 4.6, 1)
        + XC(7, 15.6, 2.1) + XC(17, 15.6, 2.1)),
      Z('military_police', 'Askerî Polis / Jandarma', 'Military police / Gendarmerie', 'jandarma polis askeri inzibat', 1657,
        P('M12 2l8.2 3.1v6.1c0 5.1-3.4 9-8.2 10.8C7.2 20.2 3.8 16.3 3.8 11.2V5.1z') + X(starPath(12, 11.4, 4.6, 1.9))),
      Z('border_post', 'Sınır Karakolu / Mevzi', 'Border outpost', 'karakol gözetleme kulesi mevzi outpost', 1621,
        P('M5.5 2.8h13L16.6 6H7.4z') + R(7.2, 6, 9.6, 4.4, 0.5) + XR(8.8, 7, 6.4, 2, 0.3) + L('M8.4 10.4L6.4 21.6M15.6 10.4l2 11.2M7.5 15.6h9', 1.8)),
      Z('hq', 'Karargâh', 'Headquarters', 'karargah komuta merkezi command', 1591,
        P('M3.5 21.5V10.4L12 5.6l8.5 4.8v11.1z') + XR(10.5, 15.4, 3, 6.1, 0.4) + XR(6.3, 12, 2.6, 2.4, 0.3) + XR(15.1, 12, 2.6, 2.4, 0.3)
        + L('M12 5.6V1.6', 1.2) + P('M12.4 1.6h4.4l-1.1 1.4 1.1 1.4h-4.4z')),
      Z('checkpoint', 'Kontrol Noktası', 'Checkpoint', 'kontrol noktası bariyer barikat roadblock', 1541,
        R(2.5, 8.5, 2.8, 12.5, 1) + R(1.5, 20, 5, 2, 0.8) + R(5.3, 9.2, 17, 3.2, 1.6)
        + X('M8.6 9.2h2.4l-2 3.2H6.6zM13.6 9.2H16l-2 3.2h-2.4zM18.6 9.2H21l-2 3.2h-2.4z')),
      Z('bunker', 'Sığınak / Tahkimat', 'Bunker / Fortification', 'sığınak tahkimat bunker siper', 1598,
        P('M2.5 19.6a9.5 8.6 0 0 1 19 0z') + XR(7.4, 13.2, 9.2, 2, 1) + R(1, 19.6, 22, 2.4, 1.2)),
      Z('nuclear_warhead', 'Nükleer Başlık', 'Nuclear warhead', 'nükleer silah atom bombası warhead', 1641,
        P('M8.2 21V11.2C8.2 7 10 3.6 12 2.4c2 1.2 3.8 4.6 3.8 8.8V21z') + P('M8.2 16.4L5 19.8v1.8h3.2zM15.8 16.4l3.2 3.4v1.8h-3.2z')
        + trefoil(12, 13.4, 1.3, 3.5, true)),
    ],
  },
  {
    key: 'zm-goods', label: 'Ticaret Malları', labelEn: 'Trade goods', icons: [
      Z('grape', 'Üzüm', 'Grape', 'üzüm grape', 1588,
        C(8, 9, 2.6) + C(13.2, 9, 2.6) + C(18, 9.5, 2.2) + C(10.5, 13.5, 2.6) + C(15.5, 13.5, 2.6) + C(13, 18, 2.6) + L('M13 6.5V2.5M13 4c3-2 5-1 6 0', 1.4)),
      Z('ingot', 'Külçe', 'Ingot', 'külçe ingot', 1588,
        P('M5 8h6l2 5H3z') + P('M13 8h6l2 5h-10z') + P('M9 15h6l2 5H7z')),
      Z('coin', 'Sikke', 'Coin', 'sikke coin', 1588,
        C(12, 12, 9.5) + XC(12, 12, 6.5) + C(12, 12, 4.8)),
      Z('olive', 'Zeytin', 'Olive', 'zeytin olive', 1588,
        L('M3 21C9 15 13 10 20 4', 1.4) + C(8.5, 11, 3) + C(16, 15, 3) + P('M13 9c0-5 4-7 8-7 0 5-3 8-8 7z')),
      Z('pearl', 'İnci', 'Pearl', 'i̇nci pearl', 1588,
        P('M2 13c2 11 18 11 20 0-5 3-15 3-20 0z') + C(12, 9, 4.5)),
      Z('wool', 'Yün', 'Wool', 'yün wool', 1588,
        C(8, 9, 4) + C(13, 7.5, 4) + C(17, 11, 4) + C(14, 15, 4.5) + C(8, 14.5, 4.5) + L('M9 18v4M14 18v4', 1.6)),
      Z('silk', 'İpek', 'Silk', 'i̇pek silk', 1588,
        R(6, 5, 12, 14, 1) + R(4, 2.5, 16, 3, 1) + R(4, 18.5, 16, 3, 1) + XL('M6 9l12 2M6 13l12 2', 1)),
    ],
  },
  {
    key: 'zm-air', label: 'Hava', labelEn: 'Air', icons: [
      Z('airbase', 'Hava Üssü', 'Air base', 'hava üssü havaalanı pist airfield', 1504,
        G('translate(12 9.2) scale(.95) translate(-12 -11.6)', P(PLANE_STRAIGHT)) + R(2.5, 18.6, 19, 2.8, 1) + XL('M5.5 20h2.5M10.8 20h2.5M16 20h2.5', 0.9)),
      Z('fighter', 'Savaş Uçağı', 'Fighter jet', 'savaş uçağı jet filo f-16 squadron', 1750,
        G('translate(12 12) scale(1.38) translate(-12 -11.6)', P(PLANE_FIGHTER))),
      Z('bomber', 'Bombardıman Uçağı', 'Bomber', 'bombardıman stratejik bomber', 1750,
        G('translate(12 12) scale(1.3) translate(-12 -10.8)', P('M12 6.6l7.8 6.8-2 1.6-2-1.3-1.8 1.3-2-1.3-2 1.3-1.8-1.3-2 1.3-2-1.6z'))),
      Z('transport', 'Nakliye Uçağı', 'Transport aircraft', 'nakliye kargo uçağı cargo airlift', 1504,
        G('translate(12 12) scale(1.38) translate(-12 -11.6)', P(PLANE_STRAIGHT)) + R(6.4, 14.6, 1.6, 2.4, 0.6) + R(16, 14.6, 1.6, 2.4, 0.6)),
      Z('helicopter', 'Helikopter', 'Helicopter', 'helikopter nakliye helicopter', 1593,
        P('M4.5 13.2c0-2.6 2.4-4.4 5.6-4.4h3.2c2.2 0 3.5 1.4 3.5 3.3v1.8c0 1-.8 1.8-1.8 1.8H6.5c-1.1 0-2-1.1-2-2.5z')
        + X('M13.3 9.8h1.1c1 0 1.7.8 1.7 1.8v.8h-2.8z') + L('M16.5 11.5H22', 1.6) + L('M21.6 9.4v4.2', 1.4)
        + L('M3 6.5h16M11.5 6.5v2.4', 1.4) + L('M6.5 18.3h9.5M8.5 15.8v2.5M13.5 15.8v2.5', 1.3)),
      Z('attack_helicopter', 'Taarruz Helikopteri', 'Attack helicopter', 'taarruz helikopteri atak apache', 1593,
        P('M3.5 13c0-1.6 1.5-2.8 3.4-2.8h6.3c2 0 3.3 1.2 3.3 2.6v.6c0 .9-.7 1.6-1.6 1.6H5.4c-1.1 0-1.9-.9-1.9-2z')
        + X('M7 11.2h2l.6 1.6H6.6zM10.4 11.2h2.2l.6 1.6h-2.6z') + R(7.6, 15.2, 7, 1.4, 0.7) + C(8.4, 17.4, 1.2) + C(13.6, 17.4, 1.2)
        + L('M3.6 14.4L1.6 15', 1.1) + L('M16 12h6M21.6 10v4', 1.5) + L('M2.5 7.5h17M10.5 7.5v2.8', 1.4)),
      Z('uav', 'İHA / SİHA', 'UAV / Armed drone', 'iha siha drone insansız bayraktar', 1750,
        R(11, 3, 2, 16, 1) + P('M2 9.5l10-1 10 1v1.8l-10-.6-10 .6z') + L('M12 18.5l-3.5 2.5M12 18.5l3.5 2.5', 1.6) + C(12, 4, 1.8)),
      // SPEC-v21: kamikaze IHA (delta kanatli muhimmat, burnu asagi dalis)
      Z('kamikaze', 'Kamikaze İHA', 'Kamikaze drone', 'kamikaze iha loitering munition şahed shahed lancet switchblade dolanan mühimmat', 1750,
        P('M12 21.5L3 7.2l9 2.6 9-2.6z') + R(11, 2.4, 2, 9, 1) + L('M12 21.5v-4', 1.4)),
      Z('awacs', 'Erken Uyarı Uçağı (AWACS)', 'Airborne early warning (AWACS)', 'awacs erken uyarı radar uçağı', 1750,
        G('translate(12 12) scale(1.38) translate(-12 -11.6)', P(PLANE_STRAIGHT)) + C(12, 14.6, 3.6) + XC(12, 14.6, 2.6) + C(12, 14.6, 1.5)),
      Z('cruise_missile', 'Seyir Füzesi', 'Cruise missile', 'seyir füzesi tomahawk kalibr', 1856,
        G('rotate(-35 12 12)', P('M3 10.5h14.5l4.5 1.5-4.5 1.5H3z') + P('M3 10.5L1.4 7.6h2.2l2.6 2.9zM3 13.5l-1.6 2.9h2.2l2.6-2.9z')
          + P('M10.4 10.5l2.1-4.6h1.7l-.7 4.6zM10.4 13.5l2.1 4.6h1.7l-.7-4.6z'))),
      Z('no_fly_zone', 'Uçuşa Yasak Bölge', 'No-fly zone', 'uçuşa yasak bölge hava sahası no fly', 1898,
        G('translate(12 12) scale(.62) translate(-12 -11.6)', P(PLANE_STRAIGHT)) + OC(12, 12, 9.2, 2.2) + L('M5.5 5.5l13 13', 2.2)),
    ],
  },
  {
    key: 'zm-sea', label: 'Deniz', labelEn: 'Sea', icons: [
      Z('naval_base', 'Deniz Üssü', 'Naval base', 'deniz üssü donanma çapa anchor navy', 1623,
        OC(12, 4.4, 1.9, 1.7) + L('M12 6.3V20.6', 2.2) + L('M8 9.6h8', 2) + L('M4.6 13.6c.2 4.4 3.4 7.2 7.4 7.2s7.2-2.8 7.4-7.2', 2.2)
        + P('M2.6 14.8l1.8-3.6 2.2 3z') + P('M21.4 14.8l-1.8-3.6-2.2 3z')),
      Z('carrier', 'Uçak Gemisi', 'Aircraft carrier', 'uçak gemisi görev grubu carrier strike group', 1622,
        P('M2.4 14.6h19.4l-2.4 4.2H4.8z') + R(1, 12.8, 22, 1.8, 0.4) + P('M15.2 12.8V8.6h3.2v4.2z') + L('M16.8 8.6V5.4M15.4 6.6h2.8', 1.2)
        + XL('M4 13.7h2.4M7.8 13.7h2.4', 0.7)),
      Z('destroyer', 'Muhrip', 'Destroyer', 'muhrip savaş gemisi warship', 1814,
        P('M1.2 14.2h21.6l-3.4 4.4H5z') + P('M6.8 14.2v-2.6h3V9.4h3.8v2.2h2.6v2.6z') + L('M11.7 9.4V4.6M9.9 6.2h3.6', 1.2)
        + P('M3.4 14.2v-1.6h2.4v1.6z') + L('M4.6 12.8l-2.6-1', 1.1) + L('M17.6 13.4l2.4-1.4', 1.1)),
      Z('frigate', 'Fırkateyn', 'Frigate', 'fırkateyn korvet savaş gemisi', 1814,
        P('M2.8 14.4h18.4l-2.8 4H5.6z') + P('M7.6 14.4v-3.6h5.8l1.4 2H17v1.6z') + L('M10.5 10.8V5.6M8.8 7.4h3.4', 1.2) + L('M5 13.6L3 12.6', 1.1)),
      Z('submarine', 'Denizaltı', 'Submarine', 'denizaltı submarine', 1863,
        P('M2.2 14.2c0-1.9 1.6-3.1 3.5-3.1h12.4c2 0 3.6 1.3 3.6 3.1s-1.6 3.1-3.6 3.1H5.7c-1.9 0-3.5-1.2-3.5-3.1z')
        + P('M8.2 11.1V7.4h4.6l1.2 3.7z') + L('M10.4 7.4V4.2h1.8', 1.3) + P('M20 14.2l2.6-3.4v6.8z')),
      Z('amphibious', 'Çıkarma Gemisi', 'Landing ship', 'amfibi çıkarma gemisi landing amphibious', 1881,
        P('M1.6 12.6h15.8l4.8 3-2.6 3.6H4z') + P('M3.2 12.6V9.4h4.2V7.2h2.8v5.4z') + L('M1.8 21.6q1.7-1.2 3.4 0t3.4 0 3.4 0 3.4 0 3.4 0', 1.4)),
      Z('patrol_boat', 'Karakol Botu', 'Patrol boat', 'karakol botu hücumbot sahil güvenlik', 1569,
        P('M2.8 14.6h17.6l-2.6 3.6H5.6z') + P('M7.2 14.6v-3.2h5.4l2.2 3.2z') + XR(8.4, 12.2, 2.4, 1.4, 0.3) + L('M9.4 11.4V7.8', 1.2) + L('M18 14l2.4-1.6', 1.2)),
      Z('naval_mine', 'Deniz Mayını', 'Naval mine', 'mayın deniz mayını sea mine', 1627,
        C(12, 13, 6.2) + L('M12 4.2v2.2M12 19.6v2.2M3.2 13h2.2M18.6 13h2.2M5.8 6.8l1.6 1.6M18.2 6.8l-1.6 1.6M5.8 19.2l1.6-1.6M18.2 19.2l-1.6-1.6', 1.9)
        + C(12, 4, 1.2) + C(3, 13, 1.2) + C(21, 13, 1.2) + C(12, 22, 1.2) + XC(10, 11, 1.2)),
      Z('blockade', 'Deniz Ablukası', 'Naval blockade', 'abluka deniz ablukası blockade', 1898,
        P('M4 15.4h16l-2.4 3.4H6.4z') + P('M8.8 15.4v-2.6h5.4v2.6z') + LD('M2.5 7.5h19', 2.2, '2.4 1.6') + L('M2.5 4.8v5.4M21.5 4.8v5.4', 1.8)),
      Z('coastal_battery', 'Kıyı Bataryası', 'Coastal battery', 'kıyı bataryası sahil topçusu gemisavar', 1588,
        P('M1.5 21.5v-6.4l3.4-2.4h5.2l2.2 3v5.8z') + P('M3.6 12.7v-2c0-1 .8-1.8 1.8-1.8h3.2c1 0 1.8.8 1.8 1.8v2z') + L('M10 9.6l8.6-3.8', 2)
        + L('M13.4 20.2q1.4-1 2.8 0t2.8 0 2.8 0M13.4 16.8q1.4-1 2.8 0t2.8 0 2.8 0', 1.4)),
      Z('cargo_ship', 'Ticaret Gemisi / Tanker', 'Merchant ship / Tanker', 'ticaret gemisi tanker konteyner cargo', 1537,
        P('M1.6 14.6h20.8l-2.8 4.2H4.4z') + R(4, 11, 3.2, 3.4, 0.3) + R(7.6, 11, 3.2, 3.4, 0.3) + R(11.2, 11, 3.2, 3.4, 0.3) + R(7.6, 7.4, 3.2, 3.4, 0.3)
        + P('M15.6 14.6V8.2h3.8v6.4z') + XR(16.4, 9.2, 2.2, 1.4, 0.2)),
    ],
  },
  {
    key: 'zm-political', label: 'Siyasi', labelEn: 'Political', icons: [
      Z('capital', 'Başkent', 'Capital', 'başkent capital city', 1502,
        OC(12, 12, 8.8, 2.2) + P(starPath(12, 12.5, 5.8, 2.5))),
      Z('parliament', 'Parlamento / Meclis', 'Parliament', 'meclis parlamento tbmm parliament congress', 1548,
        R(2.5, 19.4, 19, 2.2, 0.4) + R(3.5, 10.2, 17, 2, 0.3) + R(4.6, 12.6, 2, 6.4) + R(8.6, 12.6, 2, 6.4) + R(13.4, 12.6, 2, 6.4) + R(17.4, 12.6, 2, 6.4)
        + P('M6.4 10.2a5.6 5.4 0 0 1 11.2 0z') + L('M12 4.8V2.4', 1.3) + C(12, 2.2, 0.9)),
      Z('presidential', 'Cumhurbaşkanlığı', 'Presidential palace', 'cumhurbaşkanlığı saray devlet başkanı president palace', 1548,
        P('M1.8 21.5v-8.2h4.4v-3h11.6v3h4.4v8.2z') + XR(10.6, 16.4, 2.8, 5.1, 0.4) + XR(3.4, 15, 1.8, 2.4, 0.2) + XR(18.8, 15, 1.8, 2.4, 0.2)
        + XR(7.6, 12.6, 1.8, 2.4, 0.2) + XR(14.6, 12.6, 1.8, 2.4, 0.2) + P('M9.6 10.3V7.6h4.8v2.7z') + L('M12 7.6V2', 1.2) + P('M12.4 2h4.6l-1.2 1.5 1.2 1.5h-4.6z')),
      Z('government', 'Hükümet Binası / Bakanlık', 'Government building / Ministry', 'hükümet bakanlık valilik ministry', 1548,
        P('M2.8 9.4L12 3.6l9.2 5.8z') + COLUMNS),
      Z('embassy', 'Büyükelçilik', 'Embassy', 'büyükelçilik elçilik diplomatik embassy', 1574,
        P('M3 21.5v-8.6h11.6v8.6z') + P('M2 13.2l6.8-4.6 6.8 4.6z') + XR(7.6, 16.6, 2.4, 4.9, 0.3) + L('M18.4 21.5V3', 1.6) + P('M19 3h3.8l-1.1 2 1.1 2H19z')),
      Z('consulate', 'Konsolosluk', 'Consulate', 'konsolosluk konsolos consulate', 1574,
        P('M4 21.5v-7.8h12v7.8z') + P('M3 14l7-4.4 7 4.4z') + XR(8.8, 17.2, 2.4, 4.3, 0.3) + L('M10 9.6V3.4', 1.4) + P('M10.6 3.4h4l-1 1.6 1 1.6h-4z')
        + XR(5.6, 15.4, 1.8, 1.8, 0.2) + XR(12.6, 15.4, 1.8, 1.8, 0.2)),
      Z('un', 'Birleşmiş Milletler', 'United Nations', 'bm birleşmiş milletler un barış gücü unifil', 1639,
        OC(12, 10.6, 5.4, 1.6) + '<ellipse cx="12" cy="10.6" rx="2.2" ry="5.4" fill="none" stroke-width="1.3"/>' + L('M6.6 10.6h10.8M7.6 7.6h8.8M7.6 13.6h8.8', 1.2)
        + L('M4.4 8c-.4 6.2 2.8 10.6 7.6 12.4M19.6 8c.4 6.2-2.8 10.6-7.6 12.4', 1.8)
        + C(4.6, 11, 1) + C(5.6, 14.4, 1) + C(7.6, 17.4, 1) + C(19.4, 11, 1) + C(18.4, 14.4, 1) + C(16.4, 17.4, 1)),
      Z('intl_org', 'Uluslararası Örgüt', 'International organization', 'uluslararası örgüt nato ab au ittifak alliance', 1639,
        C(12, 12, 9) + XL('M3 12h18M12 3c-3.2 3-3.2 15 0 18M12 3c3.2 3 3.2 15 0 18M4.4 7.4h15.2M4.4 16.6h15.2', 1.2)),
      Z('border_crossing', 'Sınır Kapısı', 'Border crossing', 'sınır kapısı gümrük geçiş border gate customs', 1724,
        R(2.4, 7.6, 2.6, 13.6, 1) + R(5, 8.2, 15.8, 2.8, 1.4) + X('M8.4 8.2h2.2l-1.8 2.8H6.6zM13.2 8.2h2.2l-1.8 2.8h-2.2zM18 8.2h2.2l-1.8 2.8h-2.2z')
        + P('M8.2 15.6h7.6v-2.6l4.4 4.2-4.4 4.2v-2.6H8.2z')),
      Z('ceasefire_line', 'Ateşkes Hattı', 'Ceasefire line', 'ateşkes beyaz bayrak mütareke truce ceasefire', 1574,
        LD('M1.5 20.5h21', 2.2, '3 2') + L('M8.5 20V3', 1.8) + P('M9.2 3.2h11l-2.6 3.6 2.6 3.6h-11z')),
      Z('buffer_zone', 'Tampon Bölge', 'Buffer zone', 'tampon bölge askerden arındırılmış dmz buffer', 1541,
        L('M3.5 3v18M20.5 3v18', 2.4) + L('M6.5 8.5l5-5M6.5 14l10.5-10.5M6.5 19.5l11-11M10.5 21l7-7M16 21l1.5-1.5', 1.5)),
      Z('election', 'Seçim / Sandık', 'Election / Ballot box', 'seçim sandık oy referandum election vote ballot', 1548,
        P('M8 2.6h7.4l1.6 1.6v8.4H8z') + XL('M10 7.4l1.6 1.6 3-3', 1.3) + R(3.5, 11, 17, 10.5, 1.2) + XR(7.6, 11, 8.8, 1.6, 0.6)),
      Z('coup', 'Darbe', 'Coup d\'état', 'darbe cunta askeri yönetim coup junta', 1625,
        P('M2.8 9.4L12 3.6l9.2 5.8z') + COLUMNS + XL('M14.2 6.8L9 14.2h3.2l-1.8 7.4 6-9.2h-3.3l1.9-5.6z', 3) + P('M14.2 6.8L9 14.2h3.2l-1.8 7.4 6-9.2h-3.3l1.9-5.6z')),
      Z('negotiation', 'Müzakere / Görüşme', 'Negotiations / Talks', 'müzakere görüşme diplomasi zirve talks summit', 1826,
        P('M2 4h11a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 13 13H7l-3.5 3v-3H2A1.5 1.5 0 0 1 .5 11.5v-6A1.5 1.5 0 0 1 2 4z')
        + XL('M11 10h11a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 22 19h-1.5v3L17 19h-6a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 11 10z', 2.4)
        + P('M11 10h11a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 22 19h-1.5v3L17 19h-6a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 11 10z')),
      Z('court', 'Mahkeme / Adalet', 'Court / Justice', 'mahkeme adalet uluslararası ceza divan court tribunal', 1552,
        L('M12 3.6v15.6', 1.8) + L('M5 6.8h14', 1.8) + C(12, 3.6, 1.4) + P('M2.4 14h5.8a2.9 2.9 0 0 1-5.8 0z') + P('M15.8 14h5.8a2.9 2.9 0 0 1-5.8 0z')
        + L('M5 6.8L2.6 14M5 6.8L8 14M19 6.8L16 14M19 6.8l2.4 7.2', 1) + R(7.6, 19, 8.8, 2.4, 1)),
      Z('star', 'Yıldız', 'Star', 'yıldız star', 1502, P(starPath(12, 12.8, 9.6, 4))),
      Z('flag', 'Bayrak', 'Flag', 'bayrak flag kontrol', 1574, L('M5.5 22.5V2.5', 2) + P('M6.2 3h14l-3.2 4.2 3.2 4.2h-14z')),
    ],
  },
  {
    key: 'zm-intel', label: 'İstihbarat', labelEn: 'Intelligence', icons: [
      Z('safehouse', 'Güvenli Ev', 'Safe house', 'güvenli ev gizli üs safe house', 1603,
        P('M12 3L2.5 11h2.5v10h14V11h2.5z') + XC(12, 13.5, 1.8) + X('M11.2 14.5l-.8 3.5h3.2l-.8-3.5z')),
      Z('intel_center', 'İstihbarat Merkezi', 'Intelligence centre', 'istihbarat merkezi mit cia intelligence', 1529,
        P('M4.5 21.5V11h15v10.5z') + XR(6.6, 13.2, 2.4, 2.2, 0.2) + XR(10.8, 13.2, 2.4, 2.2, 0.2) + XR(15, 13.2, 2.4, 2.2, 0.2) + XR(10.6, 17.4, 2.8, 4.1, 0.3)
        + P('M8 2.6c0 4 3.3 7.2 7.2 7.2z') + L('M11 6.4l3.6-3.6', 1.3) + C(15, 2.6, 1.1) + L('M11.2 9.4V11', 1.6)),
      Z('agent', 'Ajan / Kaynak', 'Agent / Source', 'ajan casus kaynak muhbir spy informant', 1628,
        R(4.6, 8.4, 14.8, 1.7, 0.85) + P('M7.8 8.6l.9-4.6c.1-.6.6-1 1.2-1h4.2c.6 0 1.1.4 1.2 1l.9 4.6z') + XR(8.4, 6.6, 7.2, 1.1, 0.3)
        + C(12, 12.4, 2.8) + XR(9.2, 11.6, 5.6, 1.4, 0.7) + P('M4.6 21.6c0-4.2 3.2-6.6 7.4-6.6s7.4 2.4 7.4 6.6z') + X('M12 15.2l-1.4 2.4 1.4 4 1.4-4z')),
      Z('surveillance', 'Gözetleme', 'Surveillance', 'gözetleme izleme takip göz surveillance observation', 1535,
        P('M1.5 12C4 7 8 5 12 5s8 2 10.5 7C20 17 16 19 12 19S4 17 1.5 12z') + XC(12, 12, 4.4) + C(12, 12, 2.4)),
      Z('sigint', 'Dinleme (SIGINT)', 'Signals intelligence (SIGINT)', 'dinleme telefon sinyal sigint wiretap elektronik', 1529,
        L('M5 14.2v-2.4a7 7 0 0 1 14 0v2.4', 2.2) + R(3.2, 13.2, 4.2, 7.6, 1.6) + R(16.6, 13.2, 4.2, 7.6, 1.6) + L('M9.4 6.6a3.6 3.6 0 0 1 5.2 0', 1.2)),
      Z('dead_drop', 'Gizli Teslim Noktası', 'Dead drop', 'gizli teslim noktası paket dead drop', 1885,
        R(3, 12.4, 18, 9, 1.2) + XL('M3 15.4h18', 1) + P('M10.4 1.8h3.2v5.2h3l-4.6 4.6-4.6-4.6h3z')),
      Z('question', 'Bilinmeyen / Soru İşareti', 'Unknown / Question mark', 'soru bilinmeyen doğrulanmamış unknown', 1594,
        L('M8.4 8.6a3.7 3.7 0 1 1 5.6 3.1c-1.3.8-2 1.5-2 3.1v.8', 2.8) + C(12, 19.4, 1.8)),
    ],
  },
  {
    key: 'zm-crisis', label: 'Kriz', labelEn: 'Crisis', icons: [
      Z('protest', 'Protesto / Gösteri', 'Protest / Demonstration', 'protesto gösteri miting pankart', 1625,
        R(3.5, 2.8, 17, 9.6, 1.2) + XL('M6.5 6h11M6.5 9.2h7.5', 1.4) + R(10.9, 12.4, 2.2, 9.4, 0.6)),
      Z('riot', 'İsyan / Ayaklanma', 'Riot / Uprising', 'isyan ayaklanma devrim yumruk riot uprising revolt', 1625,
        P('M7.2 11.6V6.4c0-.9.6-1.5 1.4-1.5s1.4.6 1.4 1.5v-.8c0-.9.6-1.5 1.4-1.5s1.4.6 1.4 1.5v.4c0-.9.6-1.5 1.4-1.5s1.4.6 1.4 1.5v.8c0-.9.6-1.5 1.4-1.5s1.4.6 1.4 1.5v6.2c0 3.2-1.8 5.4-4.4 6V22H9.8v-3.2c-1.6-1-2.6-2.8-2.6-5.2z')
        + XL('M10 6.2v4M12.8 5.8v4.4M15.6 6.2v4.2', 0.9) + XL('M7.2 12.6c1.6-.2 3.4.2 4.6 1.4', 1)),
      Z('hostage', 'Rehine', 'Hostage', 'rehine kaçırma esir hostage kidnapping', 1628,
        C(12, 5, 2.8) + P('M5.6 21.8v-6.6c0-3.4 2.8-5.8 6.4-5.8s6.4 2.4 6.4 5.8v6.6z')
        + '<circle class="zcs" cx="9.8" cy="16.6" r="1.7" fill="none" stroke-width="1.3"/><circle class="zcs" cx="14.2" cy="16.6" r="1.7" fill="none" stroke-width="1.3"/>'
        + XL('M11.5 16.6h1', 1.2)),
      Z('assassination', 'Suikast', 'Assassination', 'suikast hedef nişangah assassination target', 1556,
        OC(12, 12, 7.2, 2.2) + L('M12 1.8v5.4M12 16.8v5.4M1.8 12h5.4M16.8 12h5.4', 2.2) + C(12, 12, 1.7)),
      Z('terror_attack', 'Terör Saldırısı', 'Terrorist attack', 'terör saldırısı bomba patlama attack', 1564,
        P(starPath(12, 12, 10.4, 5, 11, -90)) + XR(10.9, 6.6, 2.2, 7, 1.1) + XC(12, 16.4, 1.3)),
      Z('explosion', 'Patlama', 'Explosion', 'patlama infilak explosion blast', 1564,
        P(starPath(12, 12, 10.4, 4.4, 9, -90)) + X(starPath(12, 12, 5, 2.4, 9, -70))),
      Z('car_bomb', 'Bombalı Araç', 'Car bomb (VBIED)', 'bombalı araç araç bombası vbied', 1564,
        P('M2.2 19.2v-3.6l2-4.2c.3-.7 1-1.1 1.8-1.1h12c.8 0 1.5.4 1.8 1.1l2 4.2v3.6z') + XR(6, 11.8, 4.8, 3, 0.4) + XR(13.2, 11.8, 4.8, 3, 0.4)
        + C(6.4, 19.4, 2.2) + C(17.6, 19.4, 2.2) + XC(6.4, 19.4, 0.8) + XC(17.6, 19.4, 0.8) + P(starPath(12, 5.2, 4.8, 2.2, 8, -90))),
      Z('refugee_camp', 'Mülteci Kampı', 'Refugee camp', 'mülteci kampı göç çadır refugee camp', 1765,
        P('M1.8 20.8L12 4l10.2 16.8z') + X('M12 10.8l-3.4 10h6.8z')),
      Z('humanitarian_corridor', 'İnsani Koridor', 'Humanitarian corridor', 'insani koridor tahliye güvenli geçiş evacuation', 1639,
        L('M2 5h20M2 19h20', 2.2) + P('M2.8 10.4h11.4V7.4l7 4.6-7 4.6v-3H2.8z')),
      Z('humanitarian', 'İnsani Yardım', 'Humanitarian aid', 'insani yardım kızılay yardım aid relief', 1639,
        P('M12 13.6C7.2 10.4 7.4 6.4 9.8 5.9c1.2-.3 1.9.5 2.2 1.2.4-.7 1.1-1.5 2.3-1.2 2.3.5 2.5 4.5-2.3 7.7z')
        + P('M2.5 15.5l4-1.5c1-.4 2-.4 3 0l3.5 1.4h3.2c.8 0 1.3.6 1.3 1.2 0 .7-.6 1.2-1.3 1.2H12l4.5.3 4.3-2.3c.7-.4 1.5-.1 1.7.6.2.5 0 1-.4 1.3L16.5 21H9L2.5 19z')),
      Z('epidemic', 'Salgın', 'Epidemic', 'salgın virüs pandemi hastalık epidemic outbreak', 1524, virus()),
      Z('chemical', 'Kimyasal Saldırı', 'Chemical attack', 'kimyasal silah gaz chemical sarin', 1544,
        P('M8.8 2.4h6.4v1.8h-.9v5.1l5.7 9.5c.8 1.3-.1 2.9-1.7 2.9H5.7c-1.6 0-2.5-1.6-1.7-2.9l5.7-9.5V4.2h-.9z') + XC(10.4, 16.6, 1.2) + XC(13.6, 15, 0.9) + XC(12.8, 18.4, 0.8)),
      Z('biological', 'Biyolojik Tehdit', 'Biological hazard', 'biyolojik silah biohazard bioweapon', 1524, biohazard()),
      Z('clash', 'Silahlı Çatışma', 'Armed clash', 'çatışma muharebe sıcak temas clash firefight', 1588,
        G('rotate(40 12 12)', RIFLE) + G('rotate(-40 12 12)', RIFLE)),
    ],
  },
  {
    key: 'zm-economy', label: 'Ekonomi / Enerji', labelEn: 'Economy / Energy', icons: [
      Z('oil_field', 'Petrol Sahası', 'Oil field', 'petrol sahası kuyu oil well', 1581,
        R(2.5, 19.8, 19, 2, 0.6) + L('M8.8 19.8l3.2-9.6 3.2 9.6', 1.8) + P('M3.4 9.6l15.6-3.8.5 2.1-15.6 3.8z') + P('M2 8.6l2.5-.7 1.8 4.9-2.5.7z')
        + L('M5.2 12.4v7.4', 1.4) + C(19.6, 6.4, 1.8) + C(12, 10.4, 1.2)),
      Z('gas', 'Doğalgaz', 'Natural gas', 'doğalgaz gaz lng natural gas', 1571,
        G('translate(12 12) scale(1.5) translate(-12 -11.4)', P('M12 4.8c1 3.2 4.3 4.7 4.3 8.8a4.3 4.3 0 0 1-8.6 0c0-2.1 1.1-3.4 2.1-4.2 0 1.6.7 2.6 1.5 2.9-.3-2.6-.2-5.2.7-7.5z'))),
      Z('pipeline', 'Boru Hattı', 'Pipeline', 'boru hattı istasyon vana pipeline', 1703,
        R(1.5, 10, 21, 5, 1) + R(5.4, 8.6, 2.4, 7.8, 0.6) + R(16.2, 8.6, 2.4, 7.8, 0.6) + OC(12, 4.6, 2.6, 1.5) + L('M12 7.2V10', 1.8) + L('M9.4 4.6h5.2M12 2v5.2', 1)),
      Z('refinery', 'Rafineri', 'Refinery', 'rafineri petrokimya refinery', 1565,
        R(3.5, 9, 4.4, 12.5, 0.6) + R(9.8, 5, 4.4, 16.5, 0.6) + R(16.1, 11.5, 4.4, 10, 0.6) + XL('M3.5 12.4h4.4M9.8 9h4.4M9.8 13h4.4M16.1 15h4.4', 1)
        + L('M12 5V3', 1.2) + P('M12 .4c.6.9 1.2 1.3 1.2 2a1.2 1.2 0 0 1-2.4 0c0-.7.6-1.1 1.2-2z')),
      Z('power_plant', 'Elektrik Santrali', 'Power plant', 'elektrik santrali enerji termik power plant', 1660, P(BOLT)),
      Z('nuclear', 'Nükleer Tesis', 'Nuclear facility', 'nükleer tesis reaktör santral uranyum nuclear reactor', 1641, trefoil(12, 12, 3.4, 9.8, false)),
      Z('port', 'Liman', 'Port', 'liman rıhtım vinç port harbour', 1623,
        L('M4.5 18V3.5h13', 2.2) + L('M4.5 8l4.5-4.5', 1.5) + L('M15.5 3.5v5', 1.2) + R(13.2, 8.5, 4.6, 3.4, 0.4) + P('M2 16.6h20l-2.4 5H4.4z')),
      Z('dam', 'Baraj', 'Dam', 'baraj su hes dam', 1892,
        P('M4.5 2.5h4.4l3.6 19H4.5z') + L('M13.4 7.6q1.4-1 2.8 0t2.8 0 2.8 0M14.2 12q1.4-1 2.8 0t2.8 0M15 16.4q1.4-1 2.8 0t2.8 0', 1.6)),
      Z('factory', 'Sanayi / Fabrika', 'Industry / Factory', 'fabrika sanayi bölgesi üretim factory industry', 1565,
        G('translate(12 12) scale(1.3) translate(-12 -12.4)', P('M5.6 18.2v-7l3.4 2.4v-2.4l3.4 2.4v-2.4l3.4 2.4V6.6h2.6v11.6z'))),
      Z('mine_site', 'Maden Ocağı', 'Mine (mining site)', 'maden ocağı kazma madencilik mining', 1551,
        G('rotate(35 12 12)', PICK) + G('rotate(-35 12 12)', PICK)),
      Z('central_bank', 'Merkez Bankası / Banka', 'Central bank / Bank', 'merkez bankası banka finans rezerv bank', 1756,
        P('M2.8 9.4L12 3.6l9.2 5.8z') + XC(12, 7.4, 1.4) + COLUMNS),
      Z('stock_exchange', 'Borsa / Ticaret', 'Stock exchange / Trade', 'borsa ticaret ekonomi piyasa market trade', 1570,
        L('M3 2.5v18.5h18.5', 2) + L('M6.4 16.4l4.4-5 3.4 3 6.2-7.4', 2.2) + P('M16.4 5.6h5.2v5.2z')),
      Z('wind_farm', 'Rüzgâr Santrali', 'Wind farm', 'rüzgar santrali türbin yenilenebilir wind', 1736,
        P('M11.3 10h1.4l.9 11.6h-3.2z') + C(12, 9, 1.5) + G('rotate(0 12 9)', P('M12 8.4c-.7-2.6-.6-5.2 0-7.2.6 2 .7 4.6 0 7.2z'))
        + G('rotate(120 12 9)', P('M12 8.4c-.7-2.6-.6-5.2 0-7.2.6 2 .7 4.6 0 7.2z')) + G('rotate(240 12 9)', P('M12 8.4c-.7-2.6-.6-5.2 0-7.2.6 2 .7 4.6 0 7.2z'))
        + R(7, 21, 10, 1.4, 0.7)),
      Z('grain_silo', 'Tahıl Deposu / Gıda', 'Grain silo / Food supply', 'tahıl buğday silo gıda kıtlık grain food', 1566,
        P('M3.5 21.5V9.6a3.6 3.6 0 0 1 7.2 0v11.9z') + P('M13.3 21.5V7.4a3.6 3.6 0 0 1 7.2 0v14.1z')
        + XL('M3.5 13h7.2M3.5 17h7.2M13.3 11h7.2M13.3 15h7.2M13.3 19h7.2', 0.9)),
      Z('telecom', 'İletişim Kulesi', 'Telecom tower', 'iletişim radyo kule anten telecom tower', 1529,
        L('M12 6.8L7.4 21.6M12 6.8l4.6 14.8M8.9 16.8h6.2M10.2 12.4h3.6', 1.8) + C(12, 5.6, 1.7) + L('M8 2.4a5 5 0 0 0 0 6.4M16 2.4a5 5 0 0 1 0 6.4', 1.5)),
      Z('water', 'Su Kaynağı', 'Water supply', 'su kaynağı arıtma su krizi water', 1703,
        P('M12 2.5c3.5 4.8 6.5 8.3 6.5 12a6.5 6.5 0 0 1-13 0c0-3.7 3-7.2 6.5-12z') + XL('M8.8 14.6a3.4 3.4 0 0 0 2.6 3.2', 1.3)),
    ],
  },
  {
    key: 'zm-cyber', label: 'Siber', labelEn: 'Cyber', icons: [
      Z('cyber_attack', 'Siber Saldırı', 'Cyber attack', 'siber saldırı hack hacker cyber attack', 1820,
        R(2.5, 3.5, 19, 13, 1.5) + XR(4.3, 5.3, 15.4, 9.4, 0.6) + P('M13.2 6l-4 5h2.6l-1.2 4 4.2-5.4h-2.6z') + P('M9 16.5h6l1 3.5H8z') + R(6, 20, 12, 1.6, 0.8)),
      Z('data_center', 'Veri Merkezi', 'Data centre', 'veri merkezi sunucu server data center', 1609,
        R(4, 2.6, 16, 5.2, 1) + R(4, 9.4, 16, 5.2, 1) + R(4, 16.2, 16, 5.2, 1) + XC(7, 5.2, 1) + XC(7, 12, 1) + XC(7, 18.8, 1) + XL('M11 5.2h6M11 12h6M11 18.8h6', 1.2)),
      Z('satellite', 'Uydu', 'Satellite', 'uydu keşif uydusu gps satellite', 1856,
        G('rotate(-40 12 12)', R(9.4, 8.8, 5.2, 6.4, 1) + R(1.4, 9.9, 6.6, 4.2, 0.4) + R(16, 9.9, 6.6, 4.2, 0.4) + L('M8 12h1.4M14.6 12H16', 1.2)
          + XL('M4.7 9.9v4.2M19.3 9.9v4.2', 0.8))),
      Z('propaganda', 'Propaganda / Medya', 'Propaganda / Media', 'propaganda medya megafon basın media', 1725,
        P('M2.6 9.2h3.6L16 3.6v16.8l-9.8-5.6H2.6z') + R(5.4, 14.6, 2.6, 6, 1) + L('M18.6 8.6a5 5 0 0 1 0 6.8M20.9 6.2a8.4 8.4 0 0 1 0 11.6', 1.6)),
      Z('tv_station', 'Televizyon / Yayın Kuruluşu', 'TV / Broadcaster', 'televizyon yayın kanal tv broadcaster', 1725,
        R(2.2, 7.4, 19.6, 13.4, 1.8) + XR(4.2, 9.4, 12.4, 9.4, 0.8) + XC(19, 11.2, 0.9) + XC(19, 14.2, 0.9) + L('M8 2.4l4 4.6 4-4.6', 1.6)),
      Z('network', 'Ağ / İletişim Düğümü', 'Network node', 'ağ internet düğüm network', 1895,
        L('M12 5L5 18.6M12 5l7 13.6M5 18.6h14M12 5v8.6', 1.6) + C(12, 4.6, 2.8) + C(4.8, 18.8, 2.8) + C(19.2, 18.8, 2.8) + C(12, 13.6, 2)),
      Z('disinformation', 'Dezenformasyon', 'Disinformation', 'dezenformasyon yalan haber trol fake news', 1638,
        P('M4 3.5h16a2 2 0 0 1 2 2v9.4a2 2 0 0 1-2 2h-7.6l-5 4.2v-4.2H4a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2z') + XR(10.9, 5.6, 2.2, 6.2, 1.1) + XC(12, 14, 1.3)),
      Z('blackout', 'Elektrik Kesintisi', 'Power outage', 'elektrik kesintisi karartma blackout', 1660,
        P(BOLT) + XL('M4.4 1.6l18 18', 4) + L('M3 3l18 18', 2.2)),
      Z('internet_shutdown', 'İnternet Kesintisi', 'Internet shutdown', 'internet kesintisi erişim engeli shutdown', 1895,
        L('M3.2 9.4a12.4 12.4 0 0 1 17.6 0M6.2 12.6a8 8 0 0 1 11.6 0M9.1 15.8a3.8 3.8 0 0 1 5.8 0', 2.2) + C(12, 19.2, 1.7)
        + XL('M5.4 1.8l16 18.4', 4) + L('M4 3l16 18.4', 2.2)),
    ],
  },
];

// v1 anahtarlari (oneksiz) ve yeniden adlandirilanlar
const ZM_ALIASES = { 'zm:carrier_group': 'zm:carrier', 'zm:pipeline_station': 'zm:pipeline' };

// ---------------------------------------------------------------- tanim dizini

const DEFS = new Map();

// Kap sekli sabit olan My Maps ikonlari: Pin her zaman damla igne, Point kucuk nokta,
// "Shapes" kategorisindeki bos sekiller kabin kendisi olarak cizilir (My Maps'teki gibi glifsiz).
const FORCED = {
  1899: { shape: 'pin', glyph: 'dot' },
  1739: { shape: 'point', glyph: 'none' },
  1498: { shape: 'square-small', glyph: 'none' },
  1499: { shape: 'circle', glyph: 'none' },
  1500: { shape: 'square', glyph: 'none' },
  1501: { shape: 'diamond', glyph: 'none' },
};

function prettyName(name) {
  const s = String(name || '').replace(/_4x$/, '').replace(/[-_]+/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

function mmDef(id, title, catKey) {
  const key = `mm:${id}`;
  let d = DEFS.get(key);
  if (!d) {
    const en = title || prettyName(NEWER_ALL[id]) || `My Maps ${id}`;
    d = { key, id: String(id), kind: 'mm', name: NEWER_ALL[id] || '', label: TR_ICONS[id] || en, labelEn: en, tags: '', category: catKey, categories: [], forced: FORCED[id] || null };
    DEFS.set(key, d);
  }
  if (catKey && !d.categories.includes(catKey)) d.categories.push(catKey);
  return d;
}

function mmoDef(id) {
  const key = `mmo:${id}`;
  let d = DEFS.get(key);
  if (!d) {
    const tr = TR_OLDER[id] || {};
    const en = tr.en || prettyName(OLDER_ALL[id]) || `My Maps ${id}`;
    d = { key, id: String(id), kind: 'mmo', name: OLDER_ALL[id] || '', label: tr.tr || en, labelEn: en, tags: OLDER_ALL[id] || '', category: 'mmo', categories: ['mmo'], forced: null };
    DEFS.set(key, d);
  }
  return d;
}

function slug(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export const ICON_CATEGORIES = [];

for (const cat of ZORBY_CATEGORIES) {
  const icons = [];
  for (const d of cat.icons) {
    const def = { ...d, category: cat.key, categories: [cat.key], forced: null };
    DEFS.set(def.key, def);
    icons.push(def);
  }
  ICON_CATEGORIES.push({ key: cat.key, label: cat.label, labelEn: cat.labelEn, group: 'zm', icons });
}

// My Maps kategorisinin adi bir Zorby kategorisiyle ayniysa (ornegin iki "Kriz") ikisine de "(My Maps)" eki gelir;
// cakismayanlar "Google My Maps" grup basligi altinda oldugu gibi kalir (D-10).
const ZORBY_CAT_NAMES = new Set(ZORBY_CATEGORIES.flatMap((c) => [c.label, c.labelEn]).map((s) => String(s).toLocaleLowerCase('tr')));
function mmCategory(cat) {
  const clash = [cat.label, cat.labelEn].some((s) => ZORBY_CAT_NAMES.has(String(s).toLocaleLowerCase('tr')));
  return clash ? { ...cat, label: `${cat.label} (My Maps)`, labelEn: `${cat.labelEn} (My Maps)` } : cat;
}

const IN_CATEGORY = new Set();
for (const cat of Array.isArray(CATALOG.categories) ? CATALOG.categories : []) {
  const key = `mm-${slug(cat.name)}`;
  const icons = (cat.icons || []).map((ic) => { IN_CATEGORY.add(String(ic.id)); return mmDef(String(ic.id), ic.title, key); });
  ICON_CATEGORIES.push(mmCategory({ key, label: TR_CATS[cat.name] || cat.name, labelEn: cat.name, group: 'mm', icons }));
}
{
  const others = Object.keys(NEWER_ALL).filter((id) => !IN_CATEGORY.has(id)).map((id) => mmDef(id, '', 'mm-other'));
  if (others.length) ICON_CATEGORIES.push(mmCategory({ key: 'mm-other', label: TR_CATS.Other || 'Diğer', labelEn: 'Other', group: 'mm', icons: others }));
  const older = Object.keys(OLDER_ALL).sort((a, b) => Number(a) - Number(b)).map(mmoDef);
  if (older.length) ICON_CATEGORIES.push({ key: 'mmo', label: TR_CATS['Classic My Maps icons'] || 'Eski My Maps ikonları', labelEn: 'Classic My Maps icons', group: 'mmo', icons: older });
}

// v1'deki "pin" anahtari: My Maps igne gorunumu
DEFS.set('zm:pin', { key: 'zm:pin', short: 'pin', kind: 'zm', label: 'İğne', labelEn: 'Pin', tags: 'pin iğne', mm: '1899', art: '', category: 'mm-shapes', categories: [], forced: FORCED[1899] });

function canonicalKey(key) {
  const k = normalizeIconKey(key);
  return ZM_ALIASES[k] || k;
}

// Tanimsiz anahtar -> My Maps igne (mm:1899) tanimi
export function getIconDef(key) {
  const k = canonicalKey(key);
  const hit = DEFS.get(k);
  if (hit) return hit;
  let m = /^mm:(\d+)$/.exec(k);
  if (m) return mmDef(m[1], '', '');
  m = /^mmo:(\d+)$/.exec(k);
  if (m) return mmoDef(m[1]);
  return DEFS.get('mm:1899') || mmDef('1899', 'Pin', 'mm-shapes');
}

// Kapsiz cizgi simge (v24, birlik satirlari): yerlesik zm: gliflerinin guvenilir SVG dizesi, currentColor ile boyanir.
// Baska ikon ailesi ya da bilinmeyen anahtar icin bos dize
export function bareGlyphHTML(key) {
  const def = DEFS.get(canonicalKey(key));
  return def && def.kind === 'zm' && def.art ? zmGlyphSvg(def.art, 'currentColor') : '';
}

// Uygulamanin ikondan verdigi ad iki dilde (shared/given-names.js; SPEC-v48 A2)
setIconNamer((key) => {
  const d = getIconDef(key);
  return { tr: d.label || d.labelEn, en: d.labelEn || d.label };
}, () => ICON_CATEGORIES.flatMap((c) => c.icons.map((d) => d.key)));

// Etkin dildeki ikon adi
export function iconLabel(key) {
  return label(getIconDef(key));
}

export function isMyMapsNewerId(id) {
  return Object.prototype.hasOwnProperty.call(NEWER_ALL, String(id));
}

export function isMyMapsOlderId(id) {
  return Object.prototype.hasOwnProperty.call(OLDER_ALL, String(id));
}

// KML disa aktarimi icin My Maps karsiligi: { kind: 'mm'|'mmo', id, name }
export function myMapsRef(key) {
  const d = getIconDef(key);
  if (d.kind === 'mmo') return { kind: 'mmo', id: d.id, name: d.name };
  if (d.kind === 'mm') return { kind: 'mm', id: d.id, name: d.name };
  const id = d.mm && isMyMapsNewerId(d.mm) ? d.mm : '1899';
  return { kind: 'mm', id, name: NEWER_ALL[id] || '' };
}

export function echelonShort(key) {
  const e = ECHELONS.find((x) => x.key === key);
  if (!e) return '';
  return getLang() === 'en' ? (e.shortEn || e.short || '') : (e.short || e.shortEn || '');
}

// Askeri ikon: Zorby'nin Kara / Hava / Deniz kategorilerindeki semboller (ticaret gemisi haric).
// My Maps ikonlari ve Zorby'nin diger kategorileri askeri sayilmaz: secicide birlik buyuklugu ve
// karargah bunlarda varsayilan olarak kapali gelir (son-kabul D-8).
const MILITARY_CATS = new Set(['zm-land', 'zm-air', 'zm-sea']);
const NON_MILITARY_KEYS = new Set(['zm:cargo_ship']);
export function isMilitaryIcon(key) {
  const d = getIconDef(key);
  if (d.kind !== 'zm' || NON_MILITARY_KEYS.has(d.key)) return false;
  return (d.categories || []).some((c) => MILITARY_CATS.has(c));
}

function paletteNow() {
  try { return store.view().palette || []; } catch { return []; }
}

export function iconColor(spec) {
  return resolveColors(spec || {}, paletteNow()).color;
}

// ---------------------------------------------------------------- arama

const TR_FOLD = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
export function foldTr(s) {
  return String(s || '').toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, (c) => TR_FOLD[c] || c)
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
}

let searchIndex = null;
function buildIndex() {
  const catNames = new Map(ICON_CATEGORIES.map((c) => [c.key, `${c.label} ${c.labelEn}`]));
  searchIndex = [];
  const seen = new Set();
  for (const cat of ICON_CATEGORIES) {
    for (const d of cat.icons) {
      if (seen.has(d.key)) continue;
      seen.add(d.key);
      const cats = (d.categories || []).map((k) => catNames.get(k) || '').join(' ');
      searchIndex.push({ d, name: foldTr(`${d.label} ${d.labelEn}`), hay: foldTr(`${d.label} ${d.labelEn} ${d.tags || ''} ${d.name || ''} ${d.short || ''} ${d.id || ''} ${cats}`) });
    }
  }
}

// Turkce ve Ingilizce adlarda, etiketlerde ve kategori adlarinda arar (Turkce karakterden bagimsiz).
export function searchIcons(q, { limit = 2000 } = {}) {
  const words = foldTr(q).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  if (!searchIndex) buildIndex();
  const hits = [];
  for (const e of searchIndex) {
    if (words.every((w) => e.hay.includes(w))) {
      const score = (e.name.startsWith(words[0]) ? 0 : e.name.includes(words[0]) ? 1 : 2) + (e.d.kind === 'zm' ? 0 : e.d.kind === 'mm' ? 0.2 : 0.4);
      hits.push({ d: e.d, score });
    }
  }
  hits.sort((a, b) => a.score - b.score);
  return hits.slice(0, limit).map((h) => h.d);
}

// ---------------------------------------------------------------- cizim (C3)

// g: zm glif kutusu / genislik. My Maps PNG glifleri ~%20 saydam kenar payi tasir (96 px'te icerik ~57 px),
// bu yuzden mm kutusu G_MM kat daha buyuk tutulur; iki tur ayni kapta ayni gorunur buyuklukte durur.
const G_MM = 1.42;
const SHAPES = {
  circle: { w: 24, h: 24, gx: 12, gy: 12, g: 0.57, d: 'M12 1.4a10.6 10.6 0 1 1 0 21.2a10.6 10.6 0 1 1 0-21.2z' },
  square: { w: 24, h: 24, gx: 12, gy: 12, g: 0.59, d: 'M6.5 2h11a4.5 4.5 0 0 1 4.5 4.5v11a4.5 4.5 0 0 1-4.5 4.5h-11A4.5 4.5 0 0 1 2 17.5v-11A4.5 4.5 0 0 1 6.5 2z' },
  'square-small': { w: 24, h: 24, gx: 12, gy: 12, g: 0.38, d: 'M8 5h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z' },
  diamond: { w: 24, h: 24, gx: 12, gy: 12, g: 0.44, d: 'M12 1L23 12 12 23 1 12z' },
  pin: { w: 24, h: 30, gx: 12, gy: 11.2, g: 0.52, d: 'M12 29.2S2.2 18.6 2.2 11.2a9.8 9.8 0 0 1 19.6 0c0 7.4-9.8 18-9.8 18z' },
  point: { w: 24, h: 24, gx: 12, gy: 12, g: 0, d: 'M12 4a8 8 0 1 1 0 16a8 8 0 1 1 0-16z' },
  none: { w: 24, h: 24, gx: 12, gy: 12, g: 0.88, d: '' },
};

function circleOverlay(cx, cy, Rr, pattern, c2) {
  const p = (deg) => {
    const a = (deg * Math.PI) / 180;
    return `${n2(cx + Rr * Math.cos(a))} ${n2(cy + Rr * Math.sin(a))}`;
  };
  if (pattern === 'split') return `<path d="M${p(-45)}A${Rr} ${Rr} 0 0 1 ${p(135)}Z" fill="${c2}"/>`;
  if (pattern === 'ring') return `<circle cx="${cx}" cy="${cy}" r="${n2(Rr - 1.7)}" fill="none" stroke="${c2}" stroke-width="2.6"/>`;
  const hb = Rr * 0.32;
  const a = Math.sqrt(Rr * Rr - hb * hb);
  return `<path d="M${n2(cx - a)} ${n2(cy - hb)}H${n2(cx + a)}A${Rr} ${Rr} 0 0 1 ${n2(cx + a)} ${n2(cy + hb)}H${n2(cx - a)}A${Rr} ${Rr} 0 0 1 ${n2(cx - a)} ${n2(cy - hb)}Z" fill="${c2}"/>`;
}

function rectOverlay(x0, y0, x1, y1, r, pattern, c2) {
  if (pattern === 'split') {
    const k = r - r / Math.SQRT2;
    return `<path d="M${n2(x1 - k)} ${n2(y0 + k)}A${r} ${r} 0 0 1 ${x1} ${y0 + r}V${y1 - r}A${r} ${r} 0 0 1 ${x1 - r} ${y1}H${x0 + r}A${r} ${r} 0 0 1 ${n2(x0 + k)} ${n2(y1 - k)}Z" fill="${c2}"/>`;
  }
  if (pattern === 'ring') {
    const i = 1.8;
    return `<rect x="${x0 + i}" y="${y0 + i}" width="${n2(x1 - x0 - 2 * i)}" height="${n2(y1 - y0 - 2 * i)}" rx="${n2(Math.max(0.5, r - 1.4))}" fill="none" stroke="${c2}" stroke-width="2.6"/>`;
  }
  const hb = (y1 - y0) * 0.16; const cy = (y0 + y1) / 2;
  return `<rect x="${x0}" y="${n2(cy - hb)}" width="${x1 - x0}" height="${n2(hb * 2)}" fill="${c2}"/>`;
}

function diamondOverlay(pattern, c2) {
  if (pattern === 'split') return `<path d="M17.5 6.5L23 12 12 23 6.5 17.5z" fill="${c2}"/>`;
  if (pattern === 'ring') return `<path d="M12 3.6L20.4 12 12 20.4 3.6 12z" fill="none" stroke="${c2}" stroke-width="2.6" stroke-linejoin="round"/>`;
  return `<path d="M4.2 8.8h15.6L23 12l-3.2 3.2H4.2L1 12z" fill="${c2}"/>`;
}

function patternOverlay(shape, pattern, c2) {
  if (!c2 || pattern === 'solid') return '';
  const pt = ['split', 'stripe', 'ring'].includes(pattern) ? pattern : 'stripe';
  switch (shape) {
    case 'circle': return circleOverlay(12, 12, 10.6, pt, c2);
    case 'pin': return circleOverlay(12, 11.2, 9.8, pt, c2);
    case 'point': return circleOverlay(12, 12, 8, pt, c2);
    case 'square': return rectOverlay(2, 2, 22, 22, 4.5, pt, c2);
    case 'square-small': return rectOverlay(5, 5, 19, 19, 3, pt, c2);
    case 'diamond': return diamondOverlay(pt, c2);
    default: return '';
  }
}

const OUTLINE_DARK = '#0f172a';

// Karargah bayragi (SPEC-v32). Simgenin sol ust bos kosesinden yukari cikan direk ve ucunda catal uclu flama; seviye rozeti
// flamanin sagindan baslar (ust yer), koseye kacarsa bayragin kosesi (sol ust) aday olmaz (render.js badgeSpots). Bayrak
// kendi SVG katmanindadir (.zm-ic-hq), glifin ve imha X'inin ustunde; ikonun kutusu ve bagla noktasi degismez.
// Olcek: u = ikon genisliginin kap kutusuna orani (kap cizimiyle ayni); bayrak icin uf = u, HQ_UF_MIN ile HQ_UF_MAX arasina
// sikistirilir: en kucuk boyutta flama okunur kalir (16 px'te ~8 x 6 px), en buyukte simgeyi ezmez.
// Beyaz flama + koyu kontur: koyu ve acik altlikta, iki temada secilir. Renk anlam tasimaz.
const HQ_UF_MIN = 0.9;
const HQ_UF_MAX = 2.5;
export const HQ_HINT_TR = 'Simgeye karargâh bayrağı ekler; yalnız görünüştür. Savaşta ve komutanlıkta karargâh sayılması için birlik türü Karargâh / komuta seçilir.';
export const HQ_HINT_EN = 'Adds a headquarters flag to the symbol; it is only visual. For combat and the command tree to count it as a headquarters, choose the unit type Headquarters / command.';
export function hqHint() {
  return t(HQ_HINT_TR, HQ_HINT_EN);
}

// Bayrak geometrisi, ikon kutusuna gore px (sol ust 0,0). Doner: { pole, pennant, box, badgeX, x, base, top, fw, fh, ps, ow }.
// box: bayrak SVG'sinin kutusu (konturlar dahil); badgeX: karargahli ikonda seviye rozetinin sol kenari (--zm-hq-x).
export function hqFlagGeom(shapeKey, w, h) {
  const sh = SHAPES[shapeKey] || SHAPES.circle;
  const u = w / sh.w;
  const uf = Math.min(HQ_UF_MAX, Math.max(HQ_UF_MIN, u));
  const [ox, oy] = shapeKey === 'pin' ? [1.2, 1.4] : [0, 0];
  const x = n2((3 + ox) * u); // direk ekseni
  const base = n2((4 + oy) * (h / sh.h)); // direk alt ucu: kabin sol ust bos kosesi
  const top = n2(oy * u - 8 * uf); // direk ust ucu = flama ust kenari
  const fw = n2(9 * uf);
  const fh = n2(6 * uf);
  const ps = n2(Math.max(1.8, 1.3 * uf)); // direk kalinligi (koyu kontur)
  const ow = n2(Math.max(1, 0.6 * uf)); // flama konturu
  const pole = { left: n2(x - ps / 2), right: n2(x + ps / 2), top: n2(top - ow / 2), bottom: base };
  const pennant = { left: n2(x - ow / 2), right: n2(x + fw + ow / 2), top: n2(top - ow / 2), bottom: n2(top + fh + ow / 2) };
  const box = { left: Math.min(pole.left, pennant.left), top: pennant.top, right: pennant.right, bottom: Math.max(base, pennant.bottom) };
  return { pole, pennant, box, badgeX: n2(box.right + 2), x, base, top, fw, fh, ps, ow };
}

function hqFlagSvg(g) {
  const { box, x, base, top, fw, fh, ps, ow } = g;
  const bw = n2(box.right - box.left);
  const bh = n2(box.bottom - box.top);
  const notch = n2(fh * 0.32);
  return `<svg class="zm-ic-hq" xmlns="http://www.w3.org/2000/svg" viewBox="${box.left} ${box.top} ${bw} ${bh}" width="${bw}" height="${bh}"`
    + ` style="left:${box.left}px;top:${box.top}px;width:${bw}px;height:${bh}px" aria-hidden="true">`
    + `<path d="M${x} ${top}H${n2(x + fw)}L${n2(x + fw - notch)} ${n2(top + fh / 2)}L${n2(x + fw)} ${n2(top + fh)}H${x}Z" fill="#fff" stroke="${OUTLINE_DARK}" stroke-width="${ow}" stroke-linejoin="round"/>`
    + `<path d="M${x} ${base}V${n2(top - ow / 2)}" stroke="${OUTLINE_DARK}" stroke-width="${ps}"/>`
    + `<path d="M${x} ${n2(base - ps * 0.25)}V${n2(top + ow / 2)}" stroke="#fff" stroke-width="${n2(ps * 0.42)}"/></svg>`;
}

const DESTROYED_X = '<svg class="zm-ic-x" viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true">'
  + '<path d="M1 1L9 9M9 1L1 9" stroke="#dc2626" stroke-width="1.3" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>';

const failedGlyphs = new Set();
const failedOlder = new Set();
const probed = new Set();
const renderCache = new Map();

// v49 F-7: inmeyen My Maps simgesinin yerine uygulamanin ayni anlamdaki kendi cizimi (karsiligi tekse), yoksa igne
let ownArt = null;
export function standInArt(id) {
  if (!ownArt) {
    ownArt = new Map();
    for (const c of ZORBY_CATEGORIES) for (const d of c.icons) ownArt.set(d.mm, ownArt.has(d.mm) ? FALLBACK_ART : d.art);
  }
  return ownArt.get(String(id)) || FALLBACK_ART;
}

const glyphUrl = (id) => `/mymaps/glyph/${id}.png`;
const olderUrl = (id) => `/mymaps/older/${id}.png`;

function zmGlyphSvg(art, fg) {
  return `<svg class="zm-zg" viewBox="0 0 24 24" fill="${fg}" stroke="${fg}" stroke-width="0" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${art}</svg>`;
}

// Cevrimdisi ve onbellekte olmayan glif: once yoklanir, yuklenemezse yerine standInArt konur.
function probeGlyph(id) {
  if (probed.has(id) || typeof Image === 'undefined') return;
  probed.add(id);
  const img = new Image();
  img.onerror = () => {
    failedGlyphs.add(id);
    renderCache.clear();
    if (typeof document === 'undefined') return;
    for (const node of document.querySelectorAll(`.zm-glyph[data-g="${id}"]`)) {
      const fg = node.style.backgroundColor || '#ffffff';
      const span = document.createElement('span');
      span.innerHTML = zmGlyphSvg(standInArt(id), fg);
      node.replaceWith(span.firstChild);
    }
  };
  img.src = glyphUrl(id);
}

if (typeof document !== 'undefined') {
  document.addEventListener('error', (e) => {
    const tg = e.target;
    if (!tg || tg.tagName !== 'IMG' || !tg.classList || !tg.classList.contains('zm-older')) return;
    failedOlder.add(tg.dataset.g);
    renderCache.clear();
    const span = document.createElement('span');
    span.innerHTML = zmGlyphSvg(FALLBACK_ART, '#64748b');
    tg.replaceWith(span.firstChild);
  }, true);
}

function clampSize(v) {
  return Math.round(Math.min(96, Math.max(12, Number(v) || 36)));
}

// spec + durum -> { html, w, h, ax, ay } (cipa ortada; igne icin ucta)
export function renderIcon(spec, { size, status = 'active' } = {}) {
  const n = normalizeIcon(spec || {});
  const def = getIconDef(n.key);
  const px = clampSize(size || n.size);
  const st = STATUSES.some((s) => s.key === status) ? status : 'active';
  const pal = paletteNow();
  const rc = resolveColors(n, pal);
  const entry = rc.entry;
  const explicitFg = (entry && entry.fg) || n.fg || '';
  const lang = getLang();
  const shapeKey = def.kind === 'mmo' ? 'none' : (def.forced ? def.forced.shape : (ICON_SHAPES.includes(n.shape) ? n.shape : 'circle'));
  const cacheKey = [def.key, shapeKey, px, n.echelon, n.headquarters ? 1 : 0, rc.color, rc.color2, rc.pattern, rc.fg, rc.border, explicitFg, st, lang].join('|');
  const hit = renderCache.get(cacheKey);
  if (hit) return hit;

  const destroyed = st === 'destroyed';
  const color = destroyed ? '#6b7280' : rc.color;
  const color2 = destroyed ? '' : rc.color2;
  const border = destroyed ? '#374151' : rc.border;
  const fg = destroyed ? '#e5e7eb' : rc.fg;
  const sh = SHAPES[shapeKey] || SHAPES.circle;
  let w = px; let h = px;
  if (shapeKey === 'pin') h = Math.round(px * 1.25);
  if (shapeKey === 'point') { w = Math.max(10, Math.round(px * 0.5)); h = w; }
  const sx = w / sh.w; const sy = h / sh.h;
  const dash = st === 'disorganized' ? ' stroke-dasharray="3 2"' : '';

  // kap
  let svg = '';
  if (sh.d && def.kind !== 'mmo') {
    svg += `<path d="${sh.d}" fill="${color}"/>`;
    svg += patternOverlay(shapeKey, rc.pattern, color2);
    svg += `<path d="${sh.d}" fill="none" stroke="${border}" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"${dash}/>`;
  }
  const box = `<svg class="zm-ic-bg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sh.w} ${sh.h}" width="${w}" height="${h}" overflow="visible" aria-hidden="true">${svg}</svg>`;

  // glif
  let glyph = '';
  const noneShape = shapeKey === 'none';
  const glyphColor = noneShape && !explicitFg ? color : fg;
  const cut = noneShape ? darken(color, 0.55) : color;
  const forcedGlyph = def.forced ? def.forced.glyph : '';
  if (def.kind === 'mmo') {
    const gs = px;
    const inner = failedOlder.has(def.id)
      ? zmGlyphSvg(FALLBACK_ART, '#64748b')
      : `<img class="zm-older" src="${olderUrl(def.id)}" alt="" draggable="false" loading="lazy" data-g="${def.id}">`;
    glyph = `<span class="zm-ic-g" style="left:0;top:0;width:${gs}px;height:${gs}px">${inner}</span>`;
  } else if (forcedGlyph === 'dot') {
    const r = Math.max(2, Math.round(px * 0.13));
    glyph = `<span class="zm-ic-g zm-ic-dot" style="left:${n2(sh.gx * sx - r)}px;top:${n2(sh.gy * sy - r)}px;width:${r * 2}px;height:${r * 2}px;background:${fg}"></span>`;
  } else if (forcedGlyph !== 'none') {
    const useMask = def.kind === 'mm' && !failedGlyphs.has(def.id);
    const frac = useMask ? sh.g * G_MM : sh.g;
    const gs = Math.max(6, Math.round(w * frac));
    const left = n2(sh.gx * sx - gs / 2); const top = n2(sh.gy * sy - gs / 2);
    let inner;
    if (useMask) {
      probeGlyph(def.id);
      const url = glyphUrl(def.id);
      inner = `<span class="zm-glyph" data-g="${def.id}" style="-webkit-mask-image:url(${url});mask-image:url(${url});background-color:${glyphColor}"></span>`;
    } else {
      inner = zmGlyphSvg(def.kind === 'zm' && def.art ? def.art : def.kind === 'mm' ? standInArt(def.id) : FALLBACK_ART, glyphColor);
    }
    glyph = `<span class="zm-ic-g${noneShape ? ' bare' : ''}" style="left:${left}px;top:${top}px;width:${gs}px;height:${gs}px;--zm-cut:${cut}">${inner}</span>`;
  }

  // rozetler
  let overlays = '';
  const ech = echelonShort(n.echelon);
  if (ech) overlays += `<span class="zm-ic-ech${n.headquarters ? ' hq' : ''}">${escapeHtml(ech)}</span>`;
  if (destroyed) overlays += DESTROYED_X;
  const hqGeom = n.headquarters ? hqFlagGeom(shapeKey, w, h) : null;
  if (hqGeom) overlays += hqFlagSvg(hqGeom);
  if (st === 'damaged') overlays += `<span class="zm-ic-badge zm-ic-dmg" title="${escapeHtml(t('Hasarlı', 'Damaged'))}"></span>`;
  if (st === 'unverified') overlays += '<span class="zm-ic-badge zm-ic-unv">???</span>';
  const fs = Math.max(8, Math.min(13, Math.round(px * 0.3)));
  const html = `<span class="zm-ic zm-shape-${shapeKey} zm-kind-${def.kind} st-${st}" style="width:${w}px;height:${h}px;--zm-ech-fs:${fs}px${hqGeom ? `;--zm-hq-x:${hqGeom.badgeX}px` : ''}">${box}${glyph}${overlays}</span>`;
  const out = { html, w, h, ax: Math.round(w / 2), ay: shapeKey === 'pin' ? h : Math.round(h / 2) };
  // SPEC-v32 duzeltme 3: karargahli ikonda bayrak geometrisi (hqFlagGeom); ikonun ustune tasan bayragi hesaba katan cizimler
  // (yonga, son konum saati) okur. Karargahsiz ikonda alan yok.
  if (hqGeom) out.hq = hqGeom;
  if (renderCache.size > 1500) renderCache.clear();
  renderCache.set(cacheKey, out);
  return out;
}

// Secici onizlemesi: kutu sabit (64 px yuksek), buyuk boyutlar 40 px'e kucultulur, gercek boyut yanda yazar. Igne bicimli
// karargahli ikon 1,25 kat yuksek ve bayragi ustune tasar: 40 px'te bayrak ve rozet kutunun ust kenarinin disina cikiyordu
// (SPEC-v32 duzeltme 3 K2); o ikon 32 px'e kadar kucultulur.
const PREVIEW_MAX = 40;
const PREVIEW_MAX_HQ_PIN = 32;
export function previewIcon(spec) {
  const r = renderIcon(spec, { size: Math.min(spec.size, PREVIEW_MAX) });
  return r.hq && r.h > r.w ? renderIcon(spec, { size: Math.min(spec.size, PREVIEW_MAX_HQ_PIN) }) : r;
}

export function iconHTML(spec, opts = {}) {
  return renderIcon(spec, opts).html;
}

export function leafletIcon(item, opts = {}) {
  const r = renderIcon(item && item.icon, { status: item && item.status });
  return window.L.divIcon({
    html: r.html,
    className: opts.selected ? 'zm-icon selected' : 'zm-icon',
    iconSize: [r.w, r.h],
    iconAnchor: [r.ax, r.ay],
    tooltipAnchor: [Math.round(r.w / 2 - r.ax), Math.round(-r.ay)],
    popupAnchor: [Math.round(r.w / 2 - r.ax), Math.round(-r.ay)],
  });
}

// ---------------------------------------------------------------- ikon secici (C5)

const RECENT_KEY = 'zorby.recentIcons';
const CAT_KEY = 'zorby.iconCategory';
const CHUNK = 160;

function loadRecent() {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.filter((k) => typeof k === 'string').slice(0, 18) : [];
  } catch { return []; }
}

function saveRecent(key) {
  const list = [key, ...loadRecent().filter((k) => k !== key)].slice(0, 18);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* yerel depo kapali */ }
}

let lastSpec = null;
// Son kabul edilen askeri ikonun birlik buyuklugu ve karargah ayari (D-8): askeri olmayan bir ikondan
// askeri bir ikona donulunce geri gelir.
let lastMilUnit = null;

const SHAPE_CHOICES = [
  { key: 'circle', label: 'Daire', labelEn: 'Circle', svg: '<circle cx="12" cy="12" r="9"/>' },
  { key: 'square', label: 'Kare', labelEn: 'Square', svg: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/>' },
  { key: 'diamond', label: 'Elmas', labelEn: 'Diamond', svg: '<path d="M12 2.5L21.5 12 12 21.5 2.5 12z"/>' },
  { key: 'pin', label: 'İğne', labelEn: 'Pin', svg: '<path d="M12 22.5S4.5 14.6 4.5 9a7.5 7.5 0 0 1 15 0c0 5.6-7.5 13.5-7.5 13.5z"/>' },
  { key: 'none', label: 'Kapsız', labelEn: 'No container', svg: '<path d="M4 4l16 16M20 4L4 20" fill="none" stroke-width="2"/>' },
];

// ---------------------------------------------------------------- taraf cipleri (SPEC-v37 2)

// Tarafsiz ikonun sabit notr grisi (normalizeIcon varsayilaniyla ayni ton); sorulmaz
export const NEUTRAL_PARTY_COLOR = '#64748b';

// Taraf secildiginde ikona yazilan renk alanlari: tarafin rengi duz, renk etiketi / ikinci renk / piktogram / kenar bos
export function partyColorSpec(color) {
  return { paletteId: '', color: color || NEUTRAL_PARTY_COLOR, color2: '', pattern: 'solid', fg: '', border: '' };
}

// Son secilen taraflar (v38 kisim 2, kesif madde 8): ciplerden ve coklu secimin Taraf menusunden yapilan ONAYLANAN her secimde
// basa yazilir, en cok 3 (v38 T5: vazgecilen ya da reddedilen secim yazilmaz). Yalniz bu tarayicinin tercihi (kayda yazilmaz).
// Liste bossa ikon koyma ve panelin ortak son taraf anahtari ('zorby.lastParty') tohumlar.
const RECENT_PARTIES_KEY = 'zorby.recentParties';
const RECENT_PARTIES_MAX = 3;
// Bundan cok taraf varsa ciplerin ustunde ad arama kutusu cikar
export const PARTY_SEARCH_AFTER = 8;

export function recentParties() {
  let list = [];
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_PARTIES_KEY) || '[]');
    if (Array.isArray(v)) list = v.filter((x) => typeof x === 'string' && x);
  } catch { list = []; }
  if (!list.length) {
    let last = '';
    try { last = localStorage.getItem('zorby.lastParty') || ''; } catch { last = ''; }
    if (last) list = [last];
  }
  return [...new Set(list)].slice(0, RECENT_PARTIES_MAX);
}

export function rememberRecentParty(fid) {
  if (!fid) return;
  const next = [fid, ...recentParties().filter((x) => x !== fid)].slice(0, RECENT_PARTIES_MAX);
  try { localStorage.setItem(RECENT_PARTIES_KEY, JSON.stringify(next)); } catch { /* yerel depo kapali */ }
}

// Cip sirasi: son secilen (en cok 3, en yenisi once) taraflar, sonra kalanlar kendi sirasiyla. Tarafsiz bunlardan da once gelir
export function orderParties(list, recent = recentParties()) {
  const ids = new Set(list.map((p) => p.factionId));
  const front = recent.filter((fid) => ids.has(fid)).slice(0, RECENT_PARTIES_MAX);
  const byId = new Map(list.map((p) => [p.factionId, p]));
  return [...front.map((fid) => byId.get(fid)), ...list.filter((p) => !front.includes(p.factionId))];
}

// Ad aramasi: buyuk/kucuk harf ve Turkce harf farki gozetmez (ı/i, ş/s ...)
const foldName = (s) => String(s || '').toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');

// Taraf cipleri: once "Tarafsiz", sonra son secilen en cok 3 taraf, sonra oteki ordulu taraflar (rozet + ad, tarafin renginde).
// Hex kodu hicbir yerde yazmaz. 8'den cok taraf varsa ustte ad arama kutusu: yazinca suzer, Enter ilk eslesen cipi secer.
// Klavye: grup tek Tab duragidir (roving tabindex); ok tuslari, Home ve End cipler arasinda gezer, Bosluk / Enter secer.
// parties: [{ factionId, name, color, mark }]; selected: factionId, '' (tarafsiz) ya da null (hicbiri: ozel renk);
// onPick(factionId) secim degisince. onPick false ya da false'a cozulen (veya reddedilen) bir soz donerse secim onaylanmamistir
// (komutanlik penceresinde vazgecildi, sunucu reddetti): son secilenlere yazilmaz (v38 T5).
// onAdd verilir ve hic taraf yoksa "Taraf ekle…" baglantisi cikar. Doner: { el, set(factionId), value() }
export function partyChips({ parties = [], selected = '', onPick = null, onAdd = null, neutral = true, ariaLabel = '' } = {}) {
  const groupLabel = ariaLabel || t('Taraf', 'Party');
  const wrap = el('div.zm-party-chips', { role: 'radiogroup', 'aria-label': groupLabel });
  const list = Array.isArray(parties) ? parties.filter((p) => p && p.factionId) : [];
  const norm = (fid) => (fid === null ? null : list.some((p) => p.factionId === fid) ? fid : '');
  let cur = norm(selected);
  const btns = [];
  const shown = () => btns.filter((b) => !b.hidden);
  // tek Tab duragi: secili cip, yoksa (ya da suzgecte gizliyse) ilk gorunen cip
  const syncTabs = (stop = null) => {
    const vis = shown();
    const at = stop && vis.includes(stop) ? stop : vis.find((b) => b.dataset.party === cur) || vis[0] || null;
    for (const b of btns) b.setAttribute('tabindex', b === at ? '0' : '-1');
  };
  const paint = () => {
    for (const b of btns) {
      const on = b.dataset.party === cur;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
    }
    syncTabs();
  };
  const choose = (fid) => {
    if (cur === fid) return;
    cur = fid;
    paint();
    const r = typeof onPick === 'function' ? onPick(fid) : undefined;
    if (r && typeof r.then === 'function') r.then((ok) => { if (ok !== false) rememberRecentParty(fid); }, () => {});
    else if (r !== false) rememberRecentParty(fid);
  };
  const chip = (fid, name, color, badge) => {
    const b = el(`button.zm-party-chip${fid ? '' : '.is-neutral'}`, {
      type: 'button', role: 'radio', title: name, dataset: { party: fid, name: foldName(name) },
      onclick: () => choose(fid),
    }, badge, el('span.zm-party-chip-name', {}, name));
    setIdColor(b, color);
    btns.push(b);
    wrap.append(b);
  };
  if (neutral) chip('', t('Tarafsız', 'Unaligned'), NEUTRAL_PARTY_COLOR, el('span.zm-party-chip-dot', { 'aria-hidden': 'true' }));
  for (const p of orderParties(list)) chip(p.factionId, p.name || t('Adsız taraf', 'Untitled party'), p.color, cardBadge({ mark: p.mark, name: p.name, color: p.color }, 'sm'));
  if (!list.length && typeof onAdd === 'function') {
    wrap.append(el('button.zm-party-add', {
      type: 'button', title: t('Taraflar penceresini açar', 'Opens the parties window'), onclick: () => onAdd(),
    }, t('Taraf ekle…', 'Add a party…')));
  }
  wrap.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (step === undefined && e.key !== 'Home' && e.key !== 'End') return;
    const vis = shown();
    const from = e.target && typeof e.target.closest === 'function' ? e.target.closest('.zm-party-chip') : null;
    const at = vis.indexOf(from);
    if (!vis.length || at < 0) return;
    e.preventDefault();
    const next = e.key === 'Home' ? vis[0] : e.key === 'End' ? vis[vis.length - 1] : vis[(at + step + vis.length) % vis.length];
    syncTabs(next);
    next.focus();
  });
  paint();
  const api = { el: wrap, set(fid) { cur = norm(fid); paint(); }, value: () => cur };
  if (list.length <= PARTY_SEARCH_AFTER) return api;

  // cok taraf: ad arama kutusu
  const none = el('div.zm-party-none', { hidden: true }, t('Bu adla taraf yok.', 'No party has this name.'));
  const search = el('input.input.zm-party-search', {
    type: 'search', placeholder: t('Taraf ara', 'Search parties'), 'aria-label': t('Taraf ara', 'Search parties'), autocomplete: 'off',
  });
  const filter = () => {
    const q = foldName(search.value.trim());
    for (const b of btns) b.hidden = !!q && !String(b.dataset.name || '').includes(q);
    none.hidden = !q || shown().length > 0;
    syncTabs();
  };
  search.addEventListener('input', filter);
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = shown()[0];
      if (first) choose(first.dataset.party);
    } else if (e.key === 'ArrowDown') {
      const first = shown()[0];
      if (first) { e.preventDefault(); syncTabs(first); first.focus(); }
    } else if (e.key === 'Escape' && search.value) {
      // ilk Esc yalniz aramayi temizler (pencere kapanmaz)
      e.preventDefault();
      e.stopPropagation();
      search.value = '';
      filter();
    }
  });
  api.el = el('div.zm-party-pick', {}, search, wrap, none);
  api.search = search;
  return api;
}

// Ikon secici (SPEC-v3 3.3): ustte arama, solda kategoriler, ortada buyuk izgara,
// altta tek satir "Taraf · Sekil · Boyut · Birlik buyuklugu · Karargah" ve onizleme.
// SPEC-v37 2: opts.party verilirse (Kriz Masasi koyarken) alt cubugun ilk satiri Taraf cipleridir:
//   { list(): [{ factionId, name, color, mark }], selected, onPick(factionId), onAdd(): Promise<factionId | ''>, see?: "Kimler görebilir?" satiri }
// opts.unit (SPEC-v42 3.3; panels/unit-place.js): taraf satirinin altindaki "Birlik" alani; ikon ya da taraf degisince sync cagrilir.
// opts.fixedColor verilirse (delege) taraf ve renk alani yoktur, ikon o renkte doner. Iki kipte de ozel renk ancak
// kapali "Gelismis: ozel renk" satirinda (delegede o da yok). Ana cubukta "Renk" alani ve hex kodu yoktur.
export function openIconPicker(spec, opts = {}) {
  const partyMode = !!(opts && opts.party && typeof opts.party.list === 'function');
  const fixed = opts && typeof opts.fixedColor === 'string' ? opts.fixedColor : null;
  const delegateMode = !partyMode && fixed !== null;
  const start = spec && spec.key ? spec : (lastSpec || { key: 'mm:1899', color: '#0288d1' });
  let cur = normalizeIcon(start);
  let partyId = partyMode ? String(opts.party.selected || '') : '';
  const partyList = () => (partyMode ? (opts.party.list() || []).filter((p) => p && p.factionId) : []);
  const partyOf = (fid) => (fid ? partyList().find((p) => p.factionId === fid) || null : null);
  if (partyMode && partyId && !partyOf(partyId)) partyId = '';
  // Taraf ya da sabit renk: renk alanlari oradan (secici acilirken son ikonun eski rengi kalmaz)
  if (partyMode) cur = normalizeIcon({ ...cur, ...partyColorSpec(partyOf(partyId) ? partyOf(partyId).color : '') });
  else if (fixed) cur = normalizeIcon({ ...cur, ...partyColorSpec(fixed) });
  // Birlik buyuklugu / karargah: askeri ikonda hep acik. Askeri olmayan ikonda kapali gelir, "Birlik buyuklugu
  // goster" ile tek tikla acilir; ikon zaten bir birlik ayari tasiyorsa (ornegin My Maps kamyonu + Tugay) acik baslar.
  const hasUnit = (s) => (s.echelon && s.echelon !== 'none') || !!s.headquarters;
  let unitShown = hasUnit(cur);
  let milMemo = isMilitaryIcon(cur.key) ? { echelon: cur.echelon, headquarters: !!cur.headquarters } : lastMilUnit;
  let saved = '';
  try { saved = localStorage.getItem(CAT_KEY) || ''; } catch { /* yerel depo kapali */ }
  const startDef = getIconDef(cur.key);
  let category = (spec && spec.key && startDef.category) || saved || ICON_CATEGORIES[0].key;
  if (!ICON_CATEGORIES.some((c) => c.key === category)) category = ICON_CATEGORIES[0].key;
  let query = '';
  let modalCtx = null;
  let currentList = [];
  let rendered = 0;
  let observer = null;
  let recolorTimer = null;

  const catList = el('nav.zm-pick-cats', { 'aria-label': t('İkon kategorileri', 'Icon categories') });
  const search = el('input.input.zm-pick-search', {
    type: 'search',
    placeholder: t('İkon ara (ör. tank, liman, suikast)', 'Search icons (e.g. tank, port, assassination)'),
    'aria-label': t('İkon ara', 'Search icons'),
  });
  const recentRow = el('div.zm-pick-recent');
  const heading = el('div.zm-pick-heading');
  const grid = el('div.zm-pick-grid', { role: 'listbox', 'aria-label': t('İkonlar', 'Icons') });
  const sentinel = el('div.zm-pick-sentinel', { 'aria-hidden': 'true' });
  const empty = el('div.zm-pick-empty', { hidden: true }, t('Aramayla eşleşen ikon yok.', 'No icons match your search.'));
  const preview = el('div.zm-pick-preview-icon');
  const previewLabel = el('div.zm-pick-preview-label');

  // --- ozel renk (dugme + yuzen kart): SPEC-v37 2.1 yalniz kapali "Gelismis: ozel renk" satirinda
  const colorBtn = colorButton(cur, (next) => {
    cur = { ...cur, paletteId: next.paletteId, color: next.color, color2: next.color2, pattern: next.pattern, fg: next.fg, border: next.border };
    refresh(false);
    clearTimeout(recolorTimer);
    recolorTimer = setTimeout(recolorGrid, 60);
  }, { allowPattern: true, allowFg: true, kind: 'icon', title: t('Özel renk', 'Custom color') });
  const advField = el('details.zm-pick-field.zm-pick-adv', {},
    el('summary.zm-pick-k.zm-pick-adv-sum', {}, t('Gelişmiş: özel renk', 'Advanced: custom color')), colorBtn.el);
  advField.addEventListener('toggle', () => { if (!advField.open) closeColorPopover(); });
  // delege: hicbir sey sorulmaz; sutun yeri korunur (denetimler kaymaz)
  if (delegateMode) advField.classList.add('is-void');

  // --- taraf (SPEC-v37 2.1-2.5): ordulu taraflarin cipleri + Tarafsiz; hic taraf yoksa "Taraf ekle…"
  const partyField = partyMode ? el('div.zm-pick-field.zm-pick-party', {}, el('span.zm-pick-k', {}, t('Taraf', 'Party'))) : null;
  let chips = null;
  function pickParty(fid) {
    partyId = fid || '';
    const p = partyOf(partyId);
    cur = { ...cur, ...partyColorSpec(p ? p.color : '') };
    colorBtn.set(cur);
    if (typeof opts.party.onPick === 'function') opts.party.onPick(partyId);
    refresh(false);
    clearTimeout(recolorTimer);
    recolorTimer = setTimeout(recolorGrid, 60);
  }
  function renderParties() {
    if (!partyField) return;
    if (chips) chips.el.remove();
    chips = partyChips({
      parties: partyList(), selected: partyId, onPick: pickParty, ariaLabel: t('Taraf', 'Party'),
      onAdd: typeof opts.party.onAdd === 'function' ? async () => {
        const fid = await opts.party.onAdd();
        renderParties();
        if (fid && partyOf(fid)) { chips.set(fid); pickParty(fid); }
      } : null,
    });
    partyField.append(chips.el, ...(opts.party.see ? [opts.party.see] : []));
  }
  renderParties();

  // --- sekil (yalniz ikon; ad ipucunda)
  const shapeWrap = el('div.zm-seg.zm-pick-shapes', { role: 'radiogroup', 'aria-label': t('Şekil', 'Shape') });
  const shapeBtns = {};
  for (const s of SHAPE_CHOICES) {
    const b = el('button.zm-seg-btn', {
      type: 'button', role: 'radio', title: label(s), 'aria-label': label(s),
      onclick: () => { cur.shape = s.key; refresh(true); },
    }, el('span.zm-shape-ic', { html: `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="currentColor">${s.svg}</svg>` }));
    shapeBtns[s.key] = b;
    shapeWrap.append(b);
  }
  // Not icin yer hep ayrilidir (T23): gizlemek yerine bosken gorunmez yapilir, denetimler kaymaz.
  const shapeNote = el('span.zm-pick-note.is-empty', { 'aria-hidden': 'true' });

  // --- birlik buyuklugu
  const echSel = el('select.input.zm-pick-echelon', {
    'aria-label': t('Birlik büyüklüğü', 'Unit size'),
    onchange: () => { cur.echelon = echSel.value; refresh(false); },
  }, ...ECHELONS.map((e) => {
    const sh = getLang() === 'en' ? (e.shortEn || e.short) : (e.short || e.shortEn);
    return el('option', { value: e.key }, sh ? `${label(e)} (${sh})` : label(e));
  }));

  // --- boyut
  const sizeOut = el('output.zm-pick-size-out');
  const sizeIn = el('input.zm-pick-size', {
    type: 'range', min: '16', max: '96', step: '2', 'aria-label': t('İkon boyutu', 'Icon size'),
    oninput: () => { cur.size = Number(sizeIn.value); refresh(false); },
  });

  // --- karargah
  const hqIn = el('input', { type: 'checkbox' });
  hqIn.addEventListener('change', () => { cur.headquarters = hqIn.checked; refresh(false); });
  // SPEC-v32 3.6: kutu yalniz gorunustur; anlami title'da tam, kutunun ustunde kisa ipucu olarak yazilir
  const hqLabel = el('label.zm-check', { title: hqHint() }, hqIn, t('Karargâh', 'Headquarters'));

  // --- askeri olmayan ikonda birlik buyuklugu / karargah: kapali, tek tikla acilir (D-8)
  const unitShowBtn = el('button.btn.zm-pick-unit-show-btn', {
    type: 'button', 'aria-expanded': 'false',
    onclick: () => { unitShown = true; refresh(false); echSel.focus(); },
  }, t('Birlik büyüklüğü göster', 'Show unit size'));
  const unitHideBtn = el('button.zm-pick-unit-hide', {
    type: 'button', 'aria-expanded': 'true',
    'aria-label': t('Birlik büyüklüğünü gizle', 'Hide unit size'),
    title: t('Birlik büyüklüğünü ve karargâhı kaldırır', 'Removes unit size and headquarters'),
    onclick: () => {
      unitShown = false;
      cur.echelon = 'none';
      cur.headquarters = false;
      refresh(false);
      unitShowBtn.focus();
    },
  }, t('Gizle', 'Hide'));

  const field = (k, ...kids) => el('div.zm-pick-field', {}, el('span.zm-pick-k', {}, k), ...kids);
  const echField = el('div.zm-pick-field.zm-pick-unit', {},
    el('span.zm-pick-k.zm-pick-k-row', {}, el('span', {}, t('Birlik büyüklüğü', 'Unit size')), unitHideBtn), echSel);
  const hqField = el('div.zm-pick-field.zm-pick-hq', {}, el('span.zm-pick-k.zm-pick-hq-hint', { title: hqHint() }, t('Yalnız görünüş', 'Visual only')), hqLabel);
  const unitShowField = el('div.zm-pick-field.zm-pick-unit-show', {},
    el('span.zm-pick-k', { 'aria-hidden': 'true' }, ' '), unitShowBtn);
  const bar = el('div.zm-pick-bar', {},
    el('div.zm-pick-preview', {}, preview, previewLabel),
    el(`div.zm-pick-opts${partyMode ? '.has-party' : ''}`, {},
      partyField,
      opts.unit ? opts.unit.el : null,
      advField,
      field(t('Şekil', 'Shape'), shapeWrap),
      field(t('Boyut', 'Size'), el('span.zm-pick-size-wrap', {}, sizeIn, sizeOut)),
      echField,
      hqField,
      unitShowField,
      shapeNote));

  const body = el('div.zm-picker', {},
    el('div.zm-pick-top', {}, search),
    catList,
    el('div.zm-pick-main', {}, recentRow, heading, el('div.zm-pick-scroll', {}, grid, sentinel, empty)),
    bar);

  function cellSpec(def) {
    return { ...cur, key: def.key, echelon: 'none', headquarters: false, size: 36 };
  }

  function makeCell(def, small = false) {
    const on = def.key === canonicalKey(cur.key);
    return el(`button.zm-pick-cell${small ? '.small' : ''}${on ? '.active' : ''}`, {
      type: 'button', role: 'option', title: label(def), 'aria-selected': String(on), dataset: { key: def.key },
      onclick: () => choose(def),
      ondblclick: () => { choose(def); finish(); },
    },
    el('span.zm-pick-cell-icon', { html: iconHTML(cellSpec(def), { size: small ? 26 : 34 }) }),
    small ? null : el('span.zm-pick-cell-label', {}, label(def)));
  }

  // Ikon degisince birlik ayari (D-8): askeri -> askeri olmayan: echelon 'none', karargah yok, denetimler kapanir
  // (askeri ayar akilda tutulur). Askeri olmayan -> askeri: kullanici gorunur bir ayar secmediyse son askeri ayar
  // geri gelir. Askeri olmayan -> askeri olmayan: kullanicinin acik/kapali tercihi ve degerleri korunur.
  function choose(def) {
    const wasMil = isMilitaryIcon(cur.key);
    const isMil = isMilitaryIcon(def.key);
    if (wasMil && !isMil) {
      milMemo = { echelon: cur.echelon, headquarters: !!cur.headquarters };
      cur.echelon = 'none';
      cur.headquarters = false;
      unitShown = false;
    } else if (!wasMil && isMil) {
      if (!(unitShown && hasUnit(cur)) && milMemo) {
        cur.echelon = milMemo.echelon;
        cur.headquarters = !!milMemo.headquarters;
      }
      unitShown = hasUnit(cur);
    }
    cur.key = def.key;
    refresh(false);
    markActive();
  }

  function accept() {
    const out = normalizeIcon(cur);
    lastSpec = { ...out };
    if (isMilitaryIcon(out.key)) lastMilUnit = { echelon: out.echelon, headquarters: out.headquarters };
    saveRecent(out.key);
    return out;
  }

  function finish() {
    if (!modalCtx) return;
    modalCtx.close(accept());
  }

  function renderCats() {
    clear(catList);
    let lastGroup = '';
    const groupTitle = { zm: t('Zorby sembolleri', 'Zorby symbols'), mm: 'Google My Maps', mmo: t('Klasik', 'Classic') };
    for (const c of ICON_CATEGORIES) {
      if (c.group !== lastGroup) {
        catList.append(el('div.zm-pick-group', {}, groupTitle[c.group] || ''));
        lastGroup = c.group;
      }
      const on = c.key === category && !query;
      catList.append(el(`button.zm-pick-cat${on ? '.active' : ''}`, {
        type: 'button', 'aria-pressed': String(on),
        onclick: () => {
          category = c.key; query = ''; search.value = '';
          try { localStorage.setItem(CAT_KEY, c.key); } catch { /* yerel depo kapali */ }
          renderCats(); renderGrid();
        },
      }, el('span', {}, label(c)), el('span.zm-pick-count', {}, String(c.icons.length))));
    }
  }

  function renderRecent() {
    clear(recentRow);
    const keys = loadRecent();
    if (!keys.length) { recentRow.hidden = true; return; }
    recentRow.hidden = false;
    recentRow.append(el('span.zm-pick-k', {}, t('Son kullanılanlar', 'Recently used')));
    const row = el('div.zm-pick-recent-row');
    for (const k of keys) row.append(makeCell(getIconDef(k), true));
    recentRow.append(row);
  }

  function appendChunk() {
    const end = Math.min(currentList.length, rendered + CHUNK);
    const frag = document.createDocumentFragment();
    for (let i = rendered; i < end; i++) frag.append(makeCell(currentList[i]));
    grid.append(frag);
    rendered = end;
    sentinel.hidden = rendered >= currentList.length;
  }

  function renderGrid() {
    clear(grid);
    rendered = 0;
    if (query.trim()) {
      currentList = searchIcons(query);
      heading.textContent = t('Arama sonuçları: {n}', 'Search results: {n}', { n: currentList.length });
    } else {
      const cat = ICON_CATEGORIES.find((c) => c.key === category) || ICON_CATEGORIES[0];
      currentList = cat ? cat.icons : [];
      heading.textContent = cat ? label(cat) : '';
    }
    empty.hidden = currentList.length > 0;
    appendChunk();
    const scroller = grid.parentElement;
    if (scroller) scroller.scrollTop = 0;
    if (typeof IntersectionObserver === 'undefined') {
      while (rendered < currentList.length) appendChunk();
    }
  }

  function recolorGrid() {
    for (const cell of body.querySelectorAll('.zm-pick-cell')) {
      const def = getIconDef(cell.dataset.key);
      if (def.kind === 'mmo') continue;
      const holder = cell.querySelector('.zm-pick-cell-icon');
      if (holder) holder.innerHTML = iconHTML(cellSpec(def), { size: cell.classList.contains('small') ? 26 : 34 });
    }
  }

  function markActive() {
    const key = canonicalKey(cur.key);
    for (const c of body.querySelectorAll('.zm-pick-cell')) {
      const on = c.dataset.key === key;
      c.classList.toggle('active', on);
      c.setAttribute('aria-selected', String(on));
    }
  }

  function refresh(regrid) {
    const def = getIconDef(cur.key);
    const forced = def.forced ? def.forced.shape : (def.kind === 'mmo' ? 'none' : '');
    for (const [k, b] of Object.entries(shapeBtns)) {
      const on = forced ? false : k === (cur.shape || 'circle');
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
      b.disabled = !!forced;
    }
    shapeNote.classList.toggle('is-empty', !forced);
    shapeNote.setAttribute('aria-hidden', String(!forced));
    shapeNote.textContent = def.kind === 'mmo'
      ? t('Klasik ikon hazır görseldir; şekil ve renk uygulanmaz.', 'Classic icons are ready-made images; shape and color do not apply.')
      : t('Bu ikonun şekli sabittir.', 'This icon has a fixed shape.');
    colorBtn.el.disabled = def.kind === 'mmo';
    if (opts.unit) opts.unit.sync(def.key, partyId);
    const mil = isMilitaryIcon(def.key);
    const unitOpen = mil || unitShown;
    echField.hidden = !unitOpen;
    hqField.hidden = !unitOpen;
    unitShowField.hidden = unitOpen;
    unitHideBtn.hidden = mil;
    unitShowBtn.setAttribute('aria-expanded', String(unitOpen));
    echSel.value = cur.echelon;
    hqIn.checked = !!cur.headquarters;
    sizeIn.value = String(cur.size);
    sizeOut.textContent = `${cur.size} px`;
    // Onizleme kutusu sabit; buyuk boyutlar kutuya sigacak kadar kucultulur, gercek boyut yanda yazar (previewIcon).
    preview.innerHTML = previewIcon(cur).html;
    const parts = [label(def)];
    const e = ECHELONS.find((x) => x.key === cur.echelon);
    if (e && e.key !== 'none') parts.push(label(e));
    if (cur.headquarters) parts.push(t('Karargâh', 'Headquarters'));
    // SPEC-v38: arayuzde renk etiketi yok; etikete bagli eski ikonda da etiketin adi onizlemede yazmaz
    const party = partyMode ? partyOf(partyId) : null;
    if (party) parts.push(party.name);
    // nokta onundeki sozcuge bagli (bolunmez bosluk): dar sutunda tek basina bir satira dusmez (duzeltme 4)
    previewLabel.textContent = parts.filter(Boolean).join('\u00a0· ');
    previewLabel.title = previewLabel.textContent;
    if (regrid) recolorGrid();
  }

  search.addEventListener('input', () => { query = search.value; renderCats(); renderGrid(); });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (currentList[0]) choose(currentList[0]);
    }
  });

  renderCats();
  renderRecent();
  renderGrid();
  refresh(false);

  return modal({
    title: t('İkon seç', 'Choose icon'),
    body,
    wide: true,
    onOpen: (ctx) => {
      modalCtx = ctx;
      ctx.box.classList.add('zm-picker-modal');
      if (typeof IntersectionObserver !== 'undefined') {
        observer = new IntersectionObserver((entries) => {
          if (entries.some((en) => en.isIntersecting) && rendered < currentList.length) appendChunk();
        }, { root: grid.parentElement, rootMargin: '300px' });
        observer.observe(sentinel);
      }
      setTimeout(() => {
        search.focus();
        const act = grid.querySelector('.zm-pick-cell.active');
        if (act && act.scrollIntoView) act.scrollIntoView({ block: 'nearest' });
      }, 40);
    },
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Seç', 'Select'),
        kind: 'primary',
        onClick: () => accept(),
      },
    ],
  }).then((v) => {
    if (observer) observer.disconnect();
    clearTimeout(recolorTimer);
    closeColorPopover();
    return v && typeof v === 'object' ? normalizeIcon(v) : null;
  });
}
