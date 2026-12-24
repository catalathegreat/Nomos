// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v22: ucak gemisinin hava grubu (gemideki hava
// araclari). Sunucu, motor ve istemci ayni kurallari bu dosyadan alir: hangi tur gemiye binebilir, kapasite, sorti secimi ve
// ozetler. Saf fonksiyonlar: ag, disk, saat yok. Sayilar ve kapasiteler oyun degeridir, gercek teknik veri degildir.
//
// Veri (ikon birlik satiri): { typeId, count, embarked?: [{ typeId, count }] }. embarked yalniz ucak gemisi satirinda anlamlidir.
// Alan yoksa motor v21'in soyut hava grubunu kurar (shared/combat.js CARRIER_WING); alan varsa (bos dizi dahil) soyut hava
// grubu kurulmaz, gemideki hava araclari kendi turleriyle kalkar. Bos dizi "hava grubu tanimli, gemide ucak yok" demektir:
// butun hava grubu dusurulmus gemi soyut hava grubunu geri kazanmaz.
// Birlik turu (yalniz ucak gemisi): airWingMax?: 0-200, gemi basina tasinabilecek en cok hava araci. Yoksa AIR_WING_MAX_DEFAULT.
// Sorti secimi (catisma ve uzaktan vurus girdisi): { [itemId]: { [gemiTuruId]: { [havaAraciTuruId]: kalkan sayi } } }. Verilmeyen
// tur hepsiyle kalkar; 0 secilen tur gemide kalir.
import { unitCategory } from './units.js';

// Gemiye binebilen kategoriler: savas ucagi, helikopter, yeniden kullanilabilir IHA. Bombardiman ucagi ucak gemisinden kalkmaz;
// kamikaze IHA bir muhimmattir (harcanir, kendi adiminda saldirir), hava grubu degildir: kamikaze tasiyan gemi icin muhimmat
// ayri bir kamikaze satiri olarak ikona eklenir.
export const EMBARK_CATEGORIES = Object.freeze(['fighter', 'helicopter', 'drone']);
// Gemi basina varsayilan en cok hava araci: hafif gemi (20 civari) ile buyuk filo gemisi (70 civari) arasinda orta boy bir
// gemi. Katalogdan gelen gemi kendi degerini (airWingMax) tasir; Kriz Masasi kartta degistirebilir.
export const AIR_WING_MAX_DEFAULT = 40;
export const AIR_WING_MAX_LIMIT = 200;
// Bir gemi satirinda en cok kac farkli hava araci turu
export const EMBARKED_LINES_MAX = 12;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const byIdOf = (unitTypes) => (unitTypes instanceof Map ? unitTypes : new Map((unitTypes || []).map((u) => [u.id, u])));
const whole = (v) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export const isCarrierType = (type) => !!type && type.category === 'carrier';
export const canEmbark = (type) => !!type && EMBARK_CATEGORIES.includes(type.category);

// Gemi basina kapasite: kartin airWingMax'i ya da varsayilan
export function airWingMaxOf(type) {
  const v = type ? Number(type.airWingMax) : NaN;
  return Number.isFinite(v) ? Math.max(0, Math.min(AIR_WING_MAX_LIMIT, Math.round(v))) : AIR_WING_MAX_DEFAULT;
}

// Satirin toplam kapasitesi: gemi sayisi x gemi basina kapasite
export function wingCapacity(row, type) {
  return whole(row && row.count) * airWingMaxOf(type);
}

export function embarkedTotal(list) {
  return (Array.isArray(list) ? list : []).reduce((n, e) => n + whole(e && e.count), 0);
}

// Kapasite gostergesi: { used, max, over }. Arayuz "48/64" yazar, over iken iki dilli uyari (capacityText)
export function wingLoad(row, type) {
  const used = embarkedTotal(row && row.embarked);
  const max = wingCapacity(row, type);
  return { used, max, over: used > max };
}

export function capacityText(used, max) {
  return {
    tr: `Hava grubu kapasiteyi aşıyor: ${used}/${max}. Gemi sayısını artırın ya da hava aracı çıkarın.`,
    en: `The air wing exceeds capacity: ${used}/${max}. Add ships or remove aircraft.`,
  };
}

// Gemideki hava grubunun okunur ozeti (arayuz ve delege ozeti): [{ typeId, name, category, count }]. Bilinmeyen tur atlanir
export function embarkedSummary(row, unitTypes) {
  const byId = byIdOf(unitTypes);
  const out = [];
  for (const e of Array.isArray(row && row.embarked) ? row.embarked : []) {
    const u = e ? byId.get(e.typeId) : null;
    if (!u) continue;
    out.push({ typeId: u.id, name: u.name, ...(u.nameEn ? { nameEn: u.nameEn } : {}), category: u.category, count: whole(e.count) });
  }
  return out;
}

// Kalkacak sayi: secim yoksa hepsi, secim gemidekinden buyuk olamaz
export function launchedOf(entry) {
  const aboard = whole(entry && entry.count);
  if (!entry || entry.sortie === undefined || entry.sortie === null) return aboard;
  return Math.min(aboard, whole(entry.sortie));
}

// Varsayilan sorti secimi (hepsi kalkar): { [gemiTuruId]: { [turId]: sayi } }. Hava grubu tanimli gemi yoksa bos nesne
export function defaultSorties(item, unitTypes) {
  const byId = byIdOf(unitTypes);
  const out = {};
  for (const row of (item && item.forces) || []) {
    if (!row || !Array.isArray(row.embarked) || !isCarrierType(byId.get(row.typeId)) || !(row.count > 0)) continue;
    const sel = {};
    for (const e of row.embarked) if (e && canEmbark(byId.get(e.typeId))) sel[e.typeId] = whole(e.count);
    out[row.typeId] = sel;
  }
  return out;
}

// Ikonun birlik listesindeki hava gruplarini dogrular (sunucu item:create/update): null ya da { tr, en }. Kurallar: hava grubu
// yalniz ucak gemisi satirinda; turler var olmali ve gemiye binebilmeli; toplam satirin kapasitesini asmamali.
// Duzeltme U-1/U-2: oldForces (item:update'te ikonun eski birlik listesi) verilirse var olan gecersiz durum (kart sonradan
// degisti, geri alindi) yamayi kilitlemez: kotuye gitmeyen satir kabul edilir. Ucak gemisi olmayan satirdaki ya da gemiye
// binemeyen hava araci artmadikca, kapasite asimi (gemideki - kapasite) buyumedikce yama gecer; durumu duzelten (sayi azaltan,
// gemi ekleyen, tur cikaran) her duzenleme kabul edilir
export function checkEmbarked(forces, unitTypes, oldForces = null) {
  const byId = byIdOf(unitTypes);
  const prevOf = (typeId) => (Array.isArray(oldForces)
    ? oldForces.find((x) => isObj(x) && x.typeId === typeId && Array.isArray(x.embarked)) : null) || null;
  const prevCount = (prev, typeId) => {
    const p = prev ? prev.embarked.find((x) => isObj(x) && x.typeId === typeId) : null;
    return p ? whole(p.count) : -1;
  };
  for (const row of Array.isArray(forces) ? forces : []) {
    if (!isObj(row) || row.embarked === undefined || row.embarked === null) continue;
    if (!Array.isArray(row.embarked)) return { tr: 'Hava grubu listesi geçersiz', en: 'The air wing list is invalid' };
    const ship = byId.get(row.typeId);
    const prev = prevOf(row.typeId);
    if (!isCarrierType(ship)) {
      if (prev && row.embarked.every((e) => isObj(e) && whole(e.count) <= prevCount(prev, e.typeId))) continue;
      return { tr: 'Hava grubu yalnız uçak gemisi satırına eklenebilir', en: 'An air wing can only be added to an aircraft carrier row' };
    }
    if (row.embarked.length > EMBARKED_LINES_MAX) {
      return { tr: `Bir uçak gemisinde en fazla ${EMBARKED_LINES_MAX} hava aracı türü olabilir`, en: `A carrier can hold at most ${EMBARKED_LINES_MAX} aircraft types` };
    }
    for (const e of row.embarked) {
      const u = isObj(e) ? byId.get(e.typeId) : null;
      if (!u) return { tr: 'Birlik türü bulunamadı', en: 'Unit type not found' };
      if (!canEmbark(u) && whole(e.count) > prevCount(prev, e.typeId)) {
        return {
          tr: `"${u.name}" uçak gemisine binemez: hava grubunda yalnız savaş uçağı, helikopter ve İHA olur`,
          en: `"${u.nameEn || u.name}" cannot embark: an air wing holds only fighters, helicopters and drones`,
        };
      }
    }
    const { used, max, over } = wingLoad(row, ship);
    if (!over) continue;
    const was = prev ? wingLoad({ ...prev, count: prev.count }, ship) : null;
    if (was && used - max <= was.used - was.max) continue;
    return capacityText(used, max);
  }
  return null;
}

// Duzeltme M-3: kayit icin gecerli hava grubu (proje ice aktarma, kayit noktasi, diskten okuma; server/ops.js pruneWarRefs).
// Ucak gemisi olmayan satirdan alan kalkar, gemiye binemeyen ya da bilinmeyen tur cikar, toplam kapasiteye sigdirilir
// (fitEmbarked). Degisiklik yoksa ayni dizi doner (cagiran degisti mi diye kimlikle bakar)
export function cleanEmbarked(forces, unitTypes) {
  if (!Array.isArray(forces)) return forces;
  const byId = byIdOf(unitTypes);
  let changed = false;
  const out = forces.map((row) => {
    if (!isObj(row) || !Array.isArray(row.embarked)) return row;
    const ship = byId.get(row.typeId);
    if (!isCarrierType(ship)) {
      changed = true;
      const { embarked, ...rest } = row;
      return rest;
    }
    const kept = row.embarked.filter((e) => isObj(e) && canEmbark(byId.get(e.typeId)));
    const fit = fitEmbarked(kept, wingCapacity(row, ship));
    const same = fit.length === row.embarked.length && fit.every((e, i) => e.typeId === row.embarked[i].typeId && e.count === row.embarked[i].count);
    if (same) return row;
    changed = true;
    return { ...row, embarked: fit };
  });
  return changed ? out : forces;
}

// Duzeltme M-2/M-3/U-1/U-2: birlik turu kartinin degisikligi var olan hava gruplarini gecersiz kilmasin (sunucu unitType:update).
// Doner null ya da { tr, en }. Reddedilenler: hava grubu tasiyan ucak gemisi turunun kategorisini degistirmek; hava grubundaki
// turu gemiye binemeyen kategoriye gecirmek; kapasiteyi (airWingMax) kullanimdaki hava grubunun altina indirmek
export function typeChangeError(oldType, nextType, items) {
  const rows = (items || []).map((it) => ({ it, forces: Array.isArray(it && it.forces) ? it.forces.filter(isObj) : [] }));
  const icons = (test) => rows.filter((x) => x.forces.some(test)).length;
  if (isCarrierType(oldType) && !isCarrierType(nextType)) {
    const n = icons((row) => row.typeId === oldType.id && Array.isArray(row.embarked));
    if (n) {
      return {
        tr: `Bu tür ${n} ikonda hava grubu taşıyor; kategorisini değiştirmeden önce o ikonlarda "Hava grubunu kaldır"ı kullanın`,
        en: `This type carries an air wing on ${n} ${n === 1 ? 'icon' : 'icons'}; use "Remove the air wing" on ${n === 1 ? 'that icon' : 'those icons'} before changing its category`,
      };
    }
  }
  if (canEmbark(oldType) && !canEmbark(nextType)) {
    const n = icons((row) => Array.isArray(row.embarked) && row.embarked.some((e) => isObj(e) && e.typeId === oldType.id && whole(e.count) > 0));
    if (n) {
      return {
        tr: `Bu tür ${n} ikonda bir uçak gemisinin hava grubunda; bu kategori gemiye binemez. Önce hava grubundan çıkarın`,
        en: `This type is in a carrier's air wing on ${n} ${n === 1 ? 'icon' : 'icons'}; that category cannot embark. Remove it from the air wing first`,
      };
    }
  }
  if (isCarrierType(oldType) && isCarrierType(nextType) && airWingMaxOf(nextType) < airWingMaxOf(oldType)) {
    const max = airWingMaxOf(nextType);
    const tight = rows.filter((x) => x.forces.some((row) => row.typeId === oldType.id && Array.isArray(row.embarked)
      && whole(row.count) > 0 && embarkedTotal(row.embarked) > whole(row.count) * max));
    if (tight.length) {
      const need = Math.max(...tight.flatMap((x) => x.forces.filter((row) => row.typeId === oldType.id && Array.isArray(row.embarked) && whole(row.count) > 0)
        .map((row) => Math.ceil(embarkedTotal(row.embarked) / whole(row.count)))));
      const n = tight.length;
      return {
        tr: `Bu kapasite ${n} ikondaki hava grubuna yetmiyor: gemi başına en az ${need} olmalı (ya da önce hava araçlarını azaltın)`,
        en: `This capacity is too small for the air wing on ${n} ${n === 1 ? 'icon' : 'icons'}: it must be at least ${need} per ship (or remove aircraft first)`,
      };
    }
  }
  return null;
}

// Duzeltme U-3: hava grubu tanimli gemi satirinin erisimi gemideki hava araclarinin (sayisi > 0, gemiye binebilen) en uzun
// menzilidir (shared/strike.js uzaktan vurus plani ile ayni kural: kartta menzil yoksa kategorinin menzili). Hava grubu tanimsiz
// satirda null: kartin menzili gecerli (soyut hava grubu)
export function wingReachKm(row, unitTypes) {
  if (!row || !Array.isArray(row.embarked)) return null;
  const byId = byIdOf(unitTypes);
  let km = 0;
  for (const e of row.embarked) {
    const u = isObj(e) && whole(e.count) > 0 ? byId.get(e.typeId) : null;
    if (!canEmbark(u)) continue;
    const cat = unitCategory(u.category);
    km = Math.max(km, Number.isFinite(u.rangeKm) && u.rangeKm >= 0 ? u.rangeKm : (cat ? cat.rangeKm : 0));
  }
  return km;
}

// Sorti secimini dogrular. raw: { [itemId]: { [gemiTuruId]: { [turId]: sayi } } }; items: catismadaki ikonlar. Doner
// { sorties } (temiz kopya, yalniz hava grubu tanimli gemiler) ya da { error: { tr, en } }. Verilmeyen ya da bos secim
// { sorties: null } (hepsi kalkar; motor girdisi v21 ile ayni kalir)
export function checkSorties(raw, items, unitTypes) {
  if (raw === undefined || raw === null) return { sorties: null };
  const bad = { error: { tr: 'Sorti seçimi geçersiz', en: 'The sortie selection is invalid' } };
  if (!isObj(raw)) return bad;
  const byId = byIdOf(unitTypes);
  const itemById = new Map((items || []).map((it) => [it.id, it]));
  const out = {};
  for (const [itemId, ships] of Object.entries(raw)) {
    const it = itemById.get(itemId);
    if (!it) {
      return { error: { tr: 'Sorti seçimi çatışmada olmayan bir ikona ait', en: 'The sortie selection belongs to an icon that is not in the battle' } };
    }
    if (!isObj(ships)) return bad;
    for (const [shipId, sel] of Object.entries(ships)) {
      const row = ((it.forces || []).find((x) => x && x.typeId === shipId)) || null;
      if (!row || !Array.isArray(row.embarked) || !isCarrierType(byId.get(shipId))) {
        return { error: { tr: 'Sorti seçimi hava grubu olmayan bir satıra ait', en: 'The sortie selection belongs to a row without an air wing' } };
      }
      if (!isObj(sel)) return bad;
      for (const [typeId, n] of Object.entries(sel)) {
        const e = row.embarked.find((x) => x && x.typeId === typeId);
        if (!e) return { error: { tr: 'Seçilen hava aracı gemide yok', en: 'The selected aircraft is not on the carrier' } };
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) return bad;
        if (n > whole(e.count)) {
          const u = byId.get(typeId);
          const name = u ? u.name : typeId;
          const nameEn = (u && u.nameEn) || name;
          return {
            error: {
              tr: `"${name}" için gemide ${whole(e.count)} hava aracı var, ${n} kalkamaz`,
              en: `The carrier has ${whole(e.count)} of "${nameEn}", ${n} cannot take off`,
            },
          };
        }
        ((out[itemId] || (out[itemId] = {}))[shipId] || (out[itemId][shipId] = {}))[typeId] = n;
      }
    }
  }
  return { sorties: Object.keys(out).length ? out : null };
}

// Motor satirlari: hava grubu tanimli gemi satirinin embarked kopyasi, secilen sorti sortie alaninda (yalniz gemidekinden azsa;
// hepsi kalkiyorsa alan yazilmaz). sel: checkSorties ciktisinin ikon kismi ({ [gemiTuruId]: { [turId]: n } }) ya da null
export function withSorties(rows, sel) {
  return rows.map((row) => {
    if (!Array.isArray(row.embarked)) return row;
    const pick = sel && isObj(sel[row.typeId]) ? sel[row.typeId] : null;
    return {
      ...row,
      embarked: row.embarked.map((e) => {
        const n = pick && typeof pick[e.typeId] === 'number' ? pick[e.typeId] : null;
        return n !== null && n < whole(e.count) ? { typeId: e.typeId, count: whole(e.count), sortie: n } : { typeId: e.typeId, count: whole(e.count) };
      }),
    };
  });
}

// Birlik listesi yamasinda hava grubunu korur (sunucu item:update): yeni satirda embarked anahtari hic yoksa ve ayni turun eski
// satirinda hava grubu varsa eski hava grubu tasinir. Hava grubunu bilmeyen eski istemci (yalniz { typeId, count } yollayan) bir
// sayiyi degistirince gemideki hava araclari silinmesin. Bilerek kaldirmak icin embarked: null yollanir (alan yazilmaz).
// Duzeltme U-1: unitTypes verilirse yalniz ucak gemisi satirina tasinir; ucak gemisi olmayan satirdaki eski alan (kart sonradan
// degisti) birakilir, ikonun birlik listesi kilitlenmez
export function keepEmbarked(oldForces, nextForces, unitTypes = null) {
  if (!Array.isArray(nextForces) || !Array.isArray(oldForces)) return nextForces;
  const old = new Map(oldForces.filter((x) => x && Array.isArray(x.embarked)).map((x) => [x.typeId, x.embarked]));
  if (!old.size) return nextForces;
  const byId = unitTypes ? byIdOf(unitTypes) : null;
  return nextForces.map((x) => (isObj(x) && !Object.prototype.hasOwnProperty.call(x, 'embarked') && old.has(x.typeId)
    && (!byId || isCarrierType(byId.get(x.typeId)))
    ? { ...x, embarked: old.get(x.typeId).map((e) => ({ ...e })) } : x));
}

// Kapasiteyi asan hava araci kalmasin (battle:apply: gemi sayisi dustukten sonra yuvarlama farki). Fazlalik en kalabalik turden
// birer birer duser; sira korunur
export function fitEmbarked(list, cap) {
  const out = (Array.isArray(list) ? list : []).map((e) => ({ typeId: e.typeId, count: whole(e.count) }));
  let over = embarkedTotal(out) - Math.max(0, cap);
  while (over > 0) {
    let big = null;
    for (const e of out) if (e.count > 0 && (!big || e.count > big.count)) big = e;
    if (!big) break;
    big.count -= 1;
    over -= 1;
  }
  return out;
}

// Rapor satirlarindan (report.sides[].units[].lines[].wingAfter: { turId: kalan }) battle:apply'in yazacagi kalan sayilar:
// { itemId -> { gemiTuruId -> Map(turId -> after) } }. Alani tasimayan eski rapor bos doner
export function embarkedAfterOf(report) {
  const out = new Map();
  for (const side of Array.isArray(report && report.sides) ? report.sides : []) {
    for (const unit of Array.isArray(side && side.units) ? side.units : []) {
      for (const line of Array.isArray(unit && unit.lines) ? unit.lines : []) {
        if (!line || !isObj(line.wingAfter) || typeof line.typeId !== 'string') continue;
        const left = new Map();
        for (const [typeId, after] of Object.entries(line.wingAfter)) if (Number.isFinite(after)) left.set(typeId, Math.max(0, Math.floor(after)));
        if (!out.has(unit.itemId)) out.set(unit.itemId, new Map());
        out.get(unit.itemId).set(line.typeId, left);
      }
    }
  }
  return out;
}

// Rapordaki gemi kategorisinin hava grubu turu mu (arayuz rapor tablosu)
export const embarkCategoryOf = (key) => (EMBARK_CATEGORIES.includes(key) ? unitCategory(key) : null);
