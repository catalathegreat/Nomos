// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; SPEC-v22 3: ucak gemisinin hava grubu arayuzunun saf
// islevleri. DOM istemez, Node testinde sinanir (test/v22-hava-grubu-arayuz.test.js). Kurallar shared/airwing.js'ten gelir
// (sunucu ve motor ayni kodu kullanir); burada yalniz arayuzun yama, gosterge, oneri, sorti secimi ve rapor satiri isleri var.
// Sayilar ve kapasiteler oyun degeridir, gercek teknik veri degildir.
import { t, pick } from '/shared/i18n.js';
import {
  canEmbark, isCarrierType, wingLoad, capacityText, checkEmbarked, embarkedTotal,
} from '/shared/airwing.js';
import { addedMap } from './war-catalog-core.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const byIdOf = (unitTypes) => (unitTypes instanceof Map ? unitTypes : new Map((unitTypes || []).map((u) => [u.id, u])));
const whole = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const copyWing = (list) => list.map((e) => ({ typeId: e.typeId, count: e.count }));

// { tr, en } -> etkin dildeki metin
export const wingText = (msg) => (msg ? t(msg.tr, msg.en) : '');

// ---------------------------------------------------------------- birlik listesi yamasi

// item:update birlik listesi: satirlar { typeId, count } olarak yeniden kurulur, hava grubu (embarked) satirla birlikte kopya
// olarak gider. Alan yoksa satir eskisiyle ayni; null acik kaldirma isaretidir (sunucu alani yazmaz, eski hava grubunu korumaz).
// Duzeltme U-1: unitTypes verilirse ucak gemisi olmayan satirdaki hava grubu (kart sonradan degisti) acikca kaldirilir: ikonun
// birlik listesi kilitlenmez
export function forcesPatch(forces, unitTypes = null) {
  const byId = unitTypes ? byIdOf(unitTypes) : null;
  return (Array.isArray(forces) ? forces : []).map((x) => {
    const row = { typeId: x.typeId, count: x.count };
    if (Array.isArray(x.embarked)) row.embarked = byId && !isCarrierType(byId.get(x.typeId)) ? null : copyWing(x.embarked);
    else if (x.embarked === null) row.embarked = null;
    return row;
  });
}

// Satirin turu degisti: yeni tur ucak gemisiyse hava grubu kalir (kapasiteyi sunucu denetler), degilse acikca kaldirilir
export function retypeRow(row, typeId, unitTypes) {
  const out = { typeId, count: row.count };
  if (!Array.isArray(row.embarked)) return out;
  out.embarked = isCarrierType(byIdOf(unitTypes).get(typeId)) ? copyWing(row.embarked) : null;
  return out;
}

// ---------------------------------------------------------------- hava grubu duzenleme

// Gemiye binebilen turler (savas ucagi, helikopter, IHA), komitedeki sirayla
export function wingTypeList(unitTypes) {
  return (unitTypes || []).filter(canEmbark);
}

export function wingAdd(list, typeId, n = 1) {
  const out = copyWing(list);
  const at = out.find((e) => e.typeId === typeId);
  if (at) at.count += whole(n);
  else out.push({ typeId, count: whole(n) });
  return out;
}

export function wingSet(list, typeId, n) {
  return copyWing(list).map((e) => (e.typeId === typeId ? { typeId, count: whole(n) } : e));
}

export function wingRemove(list, typeId) {
  return copyWing(list).filter((e) => e.typeId !== typeId);
}

// Gemi satirinin hava grubunu degistirir. edit(list) yeni listeyi doner. Kurallar sunucuyla ayni (checkEmbarked: yalniz ucak
// gemisi satiri, gemiye binebilen tur, tur siniri, kapasite). Doner { forces (gonderilecek yama ya da null), error, load }
// Duzeltme U-2: eski liste de verilir; var olan asim ya da gecersiz tur, durumu kotuye goturmeyen duzenlemeyi engellemez
export function wingEdit(forces, index, unitTypes, edit) {
  const rows = forcesPatch(forces, unitTypes);
  const row = rows[index];
  if (!row) return { forces: null, error: null, load: null };
  row.embarked = edit(Array.isArray(row.embarked) ? row.embarked : []);
  const error = checkEmbarked([row], unitTypes, forces);
  if (error) return { forces: null, error, load: null };
  return { forces: rows, error: null, load: wingLoad(row, byIdOf(unitTypes).get(row.typeId)) };
}

// Kapasite asimi: null ya da { tr, en }
export function capacityError(row, type) {
  const { used, max, over } = wingLoad(row, type);
  return over ? capacityText(used, max) : null;
}

// Gemi sayisi degisiyor: hava grubu yeni kapasiteye sigmiyorsa uyari. 0 gemi serbest (satir hava grubuyla birlikte kalkar).
// Duzeltme U-2: asim zaten varsa (kart sonradan degisti) gemi eklemek ya da asimi buyutmeyen degisiklik serbest (sunucu kurali)
export function countCheck(row, type, nextCount) {
  if (!row || !Array.isArray(row.embarked) || !(nextCount > 0)) return null;
  const next = wingLoad({ ...row, count: nextCount }, type);
  if (!next.over) return null;
  const now = wingLoad(row, type);
  return now.over && next.used - next.max <= now.used - now.max ? null : capacityText(next.used, next.max);
}

// Duzeltme U-2: bolumun kalici durumu (cizimde gorunur, duzenleme beklemez): kapasite asimi ve gemiye binemeyen turler. Doner
// null ya da { tr, en }
export function wingStatus(row, unitTypes) {
  if (!row || !Array.isArray(row.embarked)) return null;
  const byId = byIdOf(unitTypes);
  const ship = byId.get(row.typeId);
  const bad = row.embarked.map((e) => (e ? byId.get(e.typeId) : null)).filter((u) => u && !canEmbark(u)).map((u) => pick(u, 'name'));
  const parts = [];
  if (bad.length) {
    parts.push({
      tr: `${bad.map((x) => `"${x}"`).join(', ')} artık uçak gemisine binemez (kategorisi değişti) ve kalkmaz. Hava grubundan çıkarın.`,
      en: `${bad.map((x) => `"${x}"`).join(', ')} can no longer embark (its category changed) and does not take off. Remove it from the air wing.`,
    });
  }
  if (isCarrierType(ship)) {
    const { used, max, over } = wingLoad(row, ship);
    if (over) {
      parts.push({
        tr: `${capacityText(used, max).tr} Kapasitenin üstündeki hava araçları kalkmaz.`,
        en: `${capacityText(used, max).en} Aircraft over capacity do not take off.`,
      });
    }
  }
  return parts.length ? { tr: parts.map((x) => x.tr).join(' '), en: parts.map((x) => x.en).join(' ') } : null;
}

// Duzeltme U-9: bolumun notu. Hava grubu tanimsiz gemi soyut hava grubuyla saldirir; tanimli ama bos gemi saldirmaz
export function wingHint(list) {
  if (!Array.isArray(list)) {
    return {
      tr: 'Hava grubu seçilmedi: gemi soyut bir hava grubuyla (komuta puanından) saldırır. Hava aracı ekleyince gemiden yalnız seçtikleriniz kalkar.',
      en: 'No air wing chosen: the ship attacks with an abstract air wing (from the command score). Once you add aircraft, only those take off from the ship.',
    };
  }
  if (!embarkedTotal(list)) {
    return {
      tr: 'Gemide hava aracı yok: gemi saldırmaz. Soyut hava grubuna dönmek için "Hava grubunu kaldır"ı kullanın.',
      en: 'No aircraft aboard: the ship does not attack. To return to the abstract air wing, use "Remove the air wing".',
    };
  }
  return {
    tr: 'Her hava aracı kendi türüyle, menziliyle ve puanlarıyla gemiden kalkar. Düşürülenler ve batan gemiyle gidenler rapor uygulanınca gemiden düşer.',
    en: 'Each aircraft takes off with its own type, range and scores. Aircraft shot down or lost with a sunk ship are removed from the carrier when the report is applied.',
  };
}

// Kapasite gostergesi: "48/64"
export function loadText(row, type) {
  const { used, max } = wingLoad(row, type);
  return `${used}/${max}`;
}

// ---------------------------------------------------------------- onerilen hava grubu (hazir katalog)

// Katalogdaki gemi kaydinin onerilen hava grubu (suggestedWing: [{ catalogId, count }]): katalogda olmayan ya da gemiye
// binemeyen giris atlanir. Doner { create: komitede olmayan kayitlar, entries: [{ catalogId, count x gemi }] } ya da null
// (oneri yok: dugme gizli kalir)
export function suggestedPlan(rec, records, unitTypes, ships = 1) {
  if (!rec || !Array.isArray(rec.suggestedWing) || !rec.suggestedWing.length) return null;
  const byId = new Map((records || []).map((r) => [r.id, r]));
  const have = addedMap(unitTypes);
  const create = [];
  const entries = [];
  for (const e of rec.suggestedWing) {
    const r = e ? byId.get(e.catalogId) : null;
    if (!r || !canEmbark(r) || !(whole(e.count) > 0)) continue;
    if (!have.has(r.id) && !create.includes(r)) create.push(r);
    entries.push({ catalogId: r.id, count: whole(e.count) * Math.max(1, whole(ships)) });
  }
  return entries.length ? { create, entries } : null;
}

// Duzeltme U-8: onerilen hava grubu gemiye sigiyor mu (turler komiteye eklenmeden once). Doner null ya da kapasite uyarisi
export function suggestedOverflow(row, ship, plan) {
  if (!row || !plan) return null;
  const add = plan.entries.reduce((n, e) => n + whole(e.count), 0);
  const used = embarkedTotal(Array.isArray(row.embarked) ? row.embarked : []) + add;
  const max = wingLoad(row, ship).max;
  return used > max ? capacityText(used, max) : null;
}

// Onerilen girisleri hava grubuna ekler (katalog kimligi -> komitedeki tur kimligi)
export function mergeSuggested(list, entries, catalogToType) {
  let out = copyWing(list || []);
  for (const e of entries) {
    const typeId = catalogToType.get(e.catalogId);
    if (typeId) out = wingAdd(out, typeId, e.count);
  }
  return out;
}

// ---------------------------------------------------------------- sorti secimi (catisma ve uzaktan vurus penceresi)

// Pencerenin listesi: ikonlardaki hava grubu tanimli ucak gemileri. Sayisi 0 olan tur ve gemisi kalmamis satir listede yok.
// fightersOnly: karsilayan ikon (uzaktan vurusun savunmasi) yalniz savas ucagi kaldirir
export function carrierWings(items, unitTypes, { fightersOnly = false } = {}) {
  const byId = byIdOf(unitTypes);
  const out = [];
  for (const it of items || []) {
    for (const row of (it && it.forces) || []) {
      const ship = row ? byId.get(row.typeId) : null;
      if (!isCarrierType(ship) || !Array.isArray(row.embarked) || !(row.count > 0)) continue;
      const entries = [];
      for (const e of row.embarked) {
        const u = e ? byId.get(e.typeId) : null;
        if (!canEmbark(u) || !(whole(e.count) > 0) || (fightersOnly && u.category !== 'fighter')) continue;
        entries.push({ typeId: u.id, name: pick(u, 'name'), category: u.category, aboard: whole(e.count) });
      }
      if (entries.length) out.push({ itemId: it.id, shipTypeId: ship.id, shipName: pick(ship, 'name'), ships: row.count, entries });
    }
  }
  return out;
}

export const sortieKey = (itemId, shipTypeId, typeId) => `${itemId}|${shipTypeId}|${typeId}`;

// Duzeltme U-4: hicbir hava araci kalkmayacak gemiler (butun turler 0 secildi). Catisma penceresi uyarir: gemi saldirmaz.
// titleOf(itemId) ikon adi. Doner [{ tr, en }]
export function groundedWarnings(wings, picks, titleOf) {
  const out = [];
  for (const w of wings || []) {
    if (!w.entries.length || w.entries.some((e) => pickOf(picks, w.itemId, w.shipTypeId, e) > 0)) continue;
    const name = `${titleOf(w.itemId)} / ${w.shipName}`;
    out.push({
      tr: `${name}: hiçbir hava aracı kalkmayacak, gemi saldırmaz.`,
      en: `${name}: no aircraft will take off, the ship will not attack.`,
    });
  }
  return out;
}

// Secilen sayi (secilmemisse hepsi), 0 ile gemideki arasina sigdirilir
export function pickOf(picks, itemId, shipTypeId, entry) {
  const key = sortieKey(itemId, shipTypeId, entry.typeId);
  if (!picks || !picks.has(key)) return entry.aboard;
  const n = Math.round(Number(picks.get(key)));
  return Number.isFinite(n) ? Math.min(entry.aboard, Math.max(0, n)) : entry.aboard;
}

// Istek alani: yalniz gemidekinden az secilen turler gider; hic yoksa null (istek bugunkuyle ayni, hepsi kalkar)
export function sortiesParam(wings, picks) {
  const out = {};
  for (const w of wings || []) {
    for (const e of w.entries) {
      const n = pickOf(picks, w.itemId, w.shipTypeId, e);
      if (n >= e.aboard) continue;
      ((out[w.itemId] || (out[w.itemId] = {}))[w.shipTypeId] || (out[w.itemId][w.shipTypeId] = {}))[e.typeId] = n;
    }
  }
  return Object.keys(out).length ? out : null;
}

// "Yeniden simule et": rapordaki secim canli hava grubuna sigdirilir (uygulamadan sonra sayilar dusmus olabilir). Olmayan ikon,
// gemi ya da tur atlanir; gemidekine esit ya da fazla secim "hepsi" demektir ve gitmez
export function clampSorties(raw, items, unitTypes) {
  if (!isObj(raw)) return null;
  const wings = carrierWings(items, unitTypes);
  const picks = new Map();
  for (const w of wings) {
    const sel = isObj(raw[w.itemId]) && isObj(raw[w.itemId][w.shipTypeId]) ? raw[w.itemId][w.shipTypeId] : null;
    if (!sel) continue;
    for (const e of w.entries) if (typeof sel[e.typeId] === 'number') picks.set(sortieKey(w.itemId, w.shipTypeId, e.typeId), sel[e.typeId]);
  }
  return sortiesParam(wings, picks);
}

// ---------------------------------------------------------------- rapor tablosu

// report.carrier satirlarindan hava grubu tanimli geminin tur tur satirlari: gemideki, kalkan, dusurulen, gemiyle giden,
// verdirilen kayip (yaklasik). Soyut hava grubu satiri (embarked yok) burada yok, eski tabloda kalir. titleOf(itemId) ikon adi
export function deckRows(report, titleOf) {
  const list = report && Array.isArray(report.carrier) ? report.carrier : [];
  const out = [];
  for (const x of list) {
    if (!isObj(x) || !Array.isArray(x.embarked)) continue;
    for (const e of x.embarked) {
      if (!isObj(e)) continue;
      out.push({
        name: `${titleOf(x.itemId)} / ${pick(x, 'name')}: ${pick(e, 'name')}`,
        screen: x.role === 'screen',
        aboard: whole(e.aboard), launched: whole(e.launched), lost: whole(e.lost), withShip: whole(e.withShip), inflicted: whole(e.inflicted),
      });
    }
  }
  return out;
}
