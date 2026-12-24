// Zorby Map: kurgusal Model BM kriz haritasi. Savas derinlestirme islemleri (SPEC-v6 3; SPEC-v18 7 ile server/ops.js'ten
// tasindi): onarim, iyilesme, ikmal, denge, istihbarat acma, kapama ve tarama. Hepsi yalniz Kriz Masasi. Zararsiz kod.
import {
  normalizeVisibility, LIMITS, normalizeBalance, storedBalance, NEW_SESSION_BALANCE, normalizeGameDate, normalizeParties, normalizeForces,
  BALANCE_KEYS, formatGameDate,
} from '../shared/schema.js';
import { RELATIONS, relationOf, unitCategory } from '../shared/units.js';
import { haversineKm } from '../shared/strike.js';
import { effectiveVisibility, intelNotesOf } from '../shared/visibility.js';
import { dropMarks, leaveMarks } from './lastseen.js';
import {
  fail, isObj, intelSaltOf, layerById, existingProfileIds, existingGroupIds, stableJson, sameContent, pickFields,
  setTitle, cleanParties, keepsStamp, sameForDelegates, setIntelNotes,
} from './ops-helpers.js';
import { itemName, itemNameEn, conditionsOf, balanceOf } from './ops-war.js';

const H = {};

// ---- savas derinlestirme (SPEC-v6 3). Hepsi yalniz Kriz Masasi.

// item:repair ve item:recover ortak adimi (aksam incelemesi SAVAS-4): hazir satirlari birlik listesine ekler. Sonuc
// normalizeForces([...forces, ...back]) ile ayni, tek farkla: LIMITS.forceLines dolu iken listede olmayan turun satiri atilmaz,
// left'e girer (cagiran onu repairs/recovering'de birakir). count gercekten eklenen sayidir (forceCount kirpmasi dahil).
function returnToForces(forces, back) {
  const out = normalizeForces(forces);
  const byType = new Map(out.map((x) => [x.typeId, x]));
  const left = [];
  let count = 0;
  for (const x of back) {
    const n = Math.floor(Number(x.count) || 0);
    let row = byType.get(x.typeId);
    if (!row) {
      if (out.length >= LIMITS.forceLines) { left.push(x); continue; }
      row = { typeId: x.typeId, count: 0 };
      byType.set(x.typeId, row);
      out.push(row);
    }
    const before = row.count;
    row.count = Math.min(LIMITS.forceCount, row.count + n);
    count += row.count - before;
  }
  return { forces: out, count, left };
}

// SPEC-v44 1.1: item:repair ve item:recover tek govde (field: oge alani, sozler). Ikisi de { id } ya da { ids } alir.
const BACK = {
  repairs: {
    none: ['Bu ikonda onarılabilir araç yok', 'This icon has no repairable vehicles'],
    noneMany: ['Seçilen birliklerde onarılabilir araç yok', 'The selected units have no repairable vehicles'],
    wait: (d) => [`Bu ikondaki araçların onarımı henüz bitmedi; ilk araçlar ${d} tarihinde hazır olur`,
      `The repairs on this icon are not finished yet; the first vehicles are ready on ${d}`],
    waitMany: (d) => [`Araçların onarımı henüz bitmedi; ilk araçlar ${d} tarihinde hazır olur`,
      `The repairs are not finished yet; the first vehicles are ready on ${d}`],
    full: [`Bu ikonun birlik listesi dolu (en çok ${LIMITS.forceLines} satır); araçlar birliğe dönemedi`,
      `This icon's unit list is full (at most ${LIMITS.forceLines} lines); the vehicles could not return`],
    still: (n, d) => [`${n} araç hâlâ onarımda; ilk araçlar ${d} tarihinde hazır olur`,
      `${n} ${n === 1 ? 'vehicle is' : 'vehicles are'} still under repair; the first are ready on ${d}`],
    stay: (n) => [`${n} araç birlik listesi dolu olduğu için (en çok ${LIMITS.forceLines} satır) onarım listesinde kaldı`,
      `${n} ${n === 1 ? 'vehicle stayed' : 'vehicles stayed'} on the repair list because the unit list is full (at most ${LIMITS.forceLines} lines)`],
  },
  recovering: {
    none: ['Bu ikonda iyileşen yaralı yok', 'This icon has no recovering wounded'],
    noneMany: ['Seçilen birliklerde iyileşen yaralı yok', 'The selected units have no recovering wounded'],
    wait: (d) => [`Bu ikondaki yaralılar henüz iyileşmedi; ilk yaralılar ${d} tarihinde döner`,
      `The wounded on this icon have not recovered yet; the first return on ${d}`],
    waitMany: (d) => [`Yaralılar henüz iyileşmedi; ilk yaralılar ${d} tarihinde döner`,
      `The wounded have not recovered yet; the first return on ${d}`],
    full: [`Bu ikonun birlik listesi dolu (en çok ${LIMITS.forceLines} satır); yaralılar birliğe dönemedi`,
      `This icon's unit list is full (at most ${LIMITS.forceLines} lines); the wounded could not return`],
    still: (n, d) => [`${n} yaralı hâlâ iyileşiyor; ilk yaralılar ${d} tarihinde döner`,
      `${n} wounded ${n === 1 ? 'is' : 'are'} still recovering; the first return on ${d}`],
    stay: (n) => [`${n} yaralı birlik listesi dolu olduğu için (en çok ${LIMITS.forceLines} satır) iyileşenler listesinde kaldı`,
      `${n} wounded stayed on the recovering list because the unit list is full (at most ${LIMITS.forceLines} lines)`],
  },
};
const hasBack = (it, field) => it.type === 'marker' && Array.isArray(it[field]) && it[field].length > 0;

// Bir ikonun donecek satirlari. Artik olmayan birlik turu atlanir. SPEC-v8 8: denge repairDays > 0 ve oyun tarihi varken yalniz
// readyOn'u gelmis (ya da readyOn tasimayan) satirlar doner. Yazmaz; next yeni ogedir.
function takeBack(s, old, field) {
  const known = new Set(s.unitTypes.map((u) => u.id));
  const today = balanceOf(s).repairDays > 0 ? normalizeGameDate(s.settings && s.settings.gameDate) : null;
  const ready = (x) => !today || typeof x.readyOn !== 'string' || x.readyOn <= today;
  const rows = old[field].filter((x) => known.has(x.typeId) && x.count > 0);
  const back = rows.filter(ready);
  const waiting = rows.filter((x) => !ready(x));
  // SAVAS-4: satir tavanina sigmayan satir listede kalir (left), count gercekten eklenen sayidir
  const { forces, count, left } = returnToForces(old.forces || [], back);
  const keep = new Set([...waiting, ...left]);
  const remain = old[field].filter((x) => keep.has(x));
  const next = { ...old, updatedAt: Date.now() };
  delete next[field];
  if (remain.length) next[field] = remain;
  if (forces.length) next.forces = forces;
  if (count > 0 && old.status === 'destroyed') next.status = 'damaged'; // imha edilmis ikon geri alinca hasarli
  if (sameForDelegates(old, next, intelSaltOf(s))) next.updatedAt = old.updatedAt;
  return { back, waiting, left, count, next, first: waiting.map((x) => x.readyOn).sort()[0], stuck: back.length > 0 && left.length === back.length };
}

const sumOf = (rows) => rows.reduce((n, x) => n + x.count, 0);
function setWarning(r, list) {
  if (!list.length) return;
  r.data.warning = list.map((x) => x[0]).join('. ');
  r.data.warningEn = list.map((x) => x[1]).join('. ');
}

function bringBack(field, s, op, r) {
  const W = BACK[field];
  if (op.ids !== undefined) { bringBackMany(field, s, op, r); return; }
  const idx = s.items.findIndex((i) => i.id === op.id);
  if (idx < 0) fail('Öğe bulunamadı', 'Item not found');
  const old = s.items[idx];
  if (!hasBack(old, field)) fail(...W.none);
  const x = takeBack(s, old, field);
  if (!x.back.length && x.waiting.length) fail(...W.wait(formatGameDate(x.first)));
  if (x.stuck) fail(...W.full);
  s.items[idx] = x.next;
  r.changed.items.add(x.next.id);
  r.target = x.next.id;
  setTitle(r, x.next.title, x.next.titleEn, x.next.type);
  r.data = { item: x.next, count: x.count };
  const warn = [];
  if (x.waiting.length) { r.data.waiting = sumOf(x.waiting); warn.push(W.still(r.data.waiting, formatGameDate(x.first))); }
  if (x.left.length) { r.data.left = sumOf(x.left); warn.push(W.stay(r.data.left)); }
  setWarning(r, warn);
}

// SPEC-v44 1.1: { ids } bir kerede. Donecegi olmayan ikon sayilmaz. Yanit: { count: donen sayi, units: etkilenen ikon, waiting: hicbir
// satiri hazir olmayan ikon, first: onlarin ilk tarihi, full: listesi dolu ikon, part?: bir kismi donen ikon }. Hicbiri donmezse iki dilli hata.
function bringBackMany(field, s, op, r) {
  const W = BACK[field];
  if (!Array.isArray(op.ids) || !op.ids.length) fail('Birlik seçin', 'Select the units');
  const ids = new Set(op.ids.filter((x) => typeof x === 'string'));
  const done = [];
  const data = { count: 0, units: 0, waiting: 0, full: 0 };
  s.items.forEach((it, i) => {
    if (!ids.has(it.id) || !hasBack(it, field)) return;
    const x = takeBack(s, it, field);
    if (!x.back.length && x.waiting.length) {
      data.waiting++;
      if (!data.first || x.first < data.first) data.first = x.first;
    } else if (x.stuck) data.full++;
    else if (x.back.length) {
      done.push([i, x.next]);
      data.units++;
      data.count += x.count;
      if (x.waiting.length || x.left.length) data.part = (data.part || 0) + 1;
    }
  });
  if (!done.length) {
    if (data.waiting) fail(...W.waitMany(formatGameDate(data.first)));
    fail(...(data.full ? W.full : W.noneMany));
  }
  for (const [i, next] of done) { s.items[i] = next; r.changed.items.add(next.id); }
  r.target = done.length === 1 ? done[0][1].id : '';
  setTitle(r, `${done.length} ikon`, `${done.length} ${done.length === 1 ? 'icon' : 'icons'}`);
  r.data = data;
}

// { id } ya da { ids }: onarilabilir araclar birlik listesine doner
H['item:repair'] = { admin: true, fn(s, P, op, r) { bringBack('repairs', s, op, r); } };
// SPEC-v9 1.4: { id } ya da { ids }: iyilesen yaralilar birlik listesine doner
H['item:recover'] = { admin: true, fn(s, P, op, r) { bringBack('recovering', s, op, r); } };

// SPEC-v8 8: ikmal birligi kapsami. Kapsam veren: faction'i olan, imha edilmemis, ikmal birligi (kategori logistics) satiri
// sayisi 0'dan buyuk ikon; yaricap o satirin turunun menzili (yoksa kategorinin 30 km'si), birden coksa en genisi. Dost: ayni
// faction ya da iliskisi 'ally'
function supplyDepots(s) {
  const types = new Map(s.unitTypes.map((u) => [u.id, u]));
  const out = [];
  for (const it of s.items) {
    if (it.type !== 'marker' || !it.factionId || it.status === 'destroyed' || !it.geometry || !Array.isArray(it.geometry.coordinates)) continue;
    let km = -1;
    for (const x of it.forces || []) {
      const u = types.get(x.typeId);
      const cat = u ? unitCategory(u.category) : null;
      if (!cat || cat.key !== 'logistics' || !(x.count > 0)) continue;
      km = Math.max(km, Number.isFinite(u.rangeKm) && u.rangeKm >= 0 ? u.rangeKm : cat.rangeKm);
    }
    if (km >= 0) out.push({ factionId: it.factionId, lng: it.geometry.coordinates[0], lat: it.geometry.coordinates[1], km });
  }
  return out;
}

function inSupplyRange(s, depots, it) {
  if (!it.factionId || !it.geometry || !Array.isArray(it.geometry.coordinates)) return false;
  const at = { lng: it.geometry.coordinates[0], lat: it.geometry.coordinates[1] };
  return depots.some((d) => relationOf(s.relations, d.factionId, it.factionId) === 'ally' && haversineKm(d, at) <= d.km);
}

// { ids }: cephane 100'e doner (alan silinir). Ikmal hatti kesik ikon ikmal alamaz; digerleri yine alir. Hicbiri
// alamazsa iki dilli hata. Yanit: { count: ikmal alan, blocked: hatti kesik, full: zaten tam }.
// SPEC-v8 8: denge supplyRange 1 iken yalniz bir ikmal birliginin kapsamindaki dost ikon ikmal alir; disaridakiler outside
// (yalniz 0'dan buyukken yazilir) ve iki dilli uyari ya da hata. supplyRange 0 (varsayilan) bugunku gibi
H['item:resupply'] = { admin: true, fn(s, P, op, r) {
  if (!Array.isArray(op.ids) || !op.ids.length) fail('İkmal edilecek ikon seçin', 'Select the icons to resupply');
  const ids = new Set(op.ids.filter((x) => typeof x === 'string'));
  const found = s.items.filter((it) => ids.has(it.id) && it.type === 'marker');
  if (!found.length) fail('Öğe bulunamadı', 'Item not found');
  const blocked = found.filter((it) => it.cutOff === true);
  const full = found.filter((it) => it.cutOff !== true && !(Number.isFinite(it.ammo) && it.ammo < 100));
  const needs = found.filter((it) => it.cutOff !== true && Number.isFinite(it.ammo) && it.ammo < 100);
  const depots = balanceOf(s).supplyRange >= 1 ? supplyDepots(s) : null;
  const refill = depots ? needs.filter((it) => inSupplyRange(s, depots, it)) : needs;
  const outside = depots ? needs.filter((it) => !refill.includes(it)) : [];
  const outsideTr = outside.length === 1 ? 'İkmal birliği kapsamında olmayan ikon ikmal alamaz'
    : `${outside.length} ikon bir ikmal birliğinin kapsamında değil, ikmal alamazlar`;
  const outsideEn = outside.length === 1 ? 'An icon outside the reach of a logistics unit cannot be resupplied'
    : `${outside.length} icons are outside the reach of a logistics unit and cannot be resupplied`;
  if (!refill.length && outside.length && !full.length) {
    if (!blocked.length) fail(outsideTr, outsideEn);
    fail(`${outsideTr}; ${blocked.length} ikonun ikmal hattı kesik`, `${outsideEn}; ${blocked.length} ${blocked.length === 1 ? 'icon has its' : 'icons have their'} supply line cut`);
  }
  if (!refill.length && blocked.length && !full.length) {
    fail(blocked.length === 1 ? 'İkmal hattı kesik ikon ikmal alamaz' : `${blocked.length} ikonun ikmal hattı kesik, ikmal alamazlar`,
      blocked.length === 1 ? 'An icon whose supply line is cut cannot be resupplied' : `${blocked.length} icons have their supply line cut and cannot be resupplied`);
  }
  for (const it of refill) {
    const i = s.items.indexOf(it);
    const next = { ...it };
    delete next.ammo; // delegenin gormedigi alan: updatedAt degismez
    s.items[i] = next;
    r.changed.items.add(next.id);
  }
  r.data = { count: refill.length, blocked: blocked.length, full: full.length };
  if (blocked.length) {
    r.data.warning = `${blocked.length} ikonun ikmal hattı kesik, ikmal alamadı`;
    r.data.warningEn = `${blocked.length} ${blocked.length === 1 ? 'icon has its' : 'icons have their'} supply line cut and could not be resupplied`;
  }
  if (outside.length) {
    r.data.outside = outside.length;
    const tr = `${outside.length} ikon bir ikmal birliğinin kapsamında değil, ikmal alamadı`;
    const en = `${outside.length} ${outside.length === 1 ? 'icon is' : 'icons are'} outside the reach of a logistics unit and could not be resupplied`;
    r.data.warning = r.data.warning ? `${r.data.warning}; ${tr}` : tr;
    r.data.warningEn = r.data.warningEn ? `${r.data.warningEn}; ${en}` : en;
  }
  r.target = refill.length === 1 ? refill[0].id : '';
  setTitle(r, `${refill.length} ikon`, `${refill.length} ${refill.length === 1 ? 'icon' : 'icons'}`);
  if (!refill.length) r.readOnly = true; // hepsi zaten tam: rev ve gunluk yok
} };

// { patch } ya da { reset: true }: denge ayarlari (oturum kokunde balance). Delegeye hic gitmez.
H['session:balance'] = { admin: true, fn(s, P, op, r) {
  if (op.reset !== true && !isObj(op.patch)) fail('Değişiklik bilgisi eksik', 'Change data is missing');
  const old = normalizeBalance(s.balance);
  const balance = op.reset === true ? normalizeBalance(NEW_SESSION_BALANCE) : normalizeBalance({ ...old, ...pickFields(op.patch, BALANCE_KEYS) });
  r.target = s.id;
  setTitle(r, 'Denge ayarları', 'Balance settings');
  r.data = { balance };
  // Saklanan denge varsayilan SPEC-v8 anahtarlarini tasimaz (storedBalance); yanit ve yama tam nesne
  if (stableJson(balance) === stableJson(old)) { s.balance = storedBalance(old); r.readOnly = true; return; }
  s.balance = storedBalance(balance);
  r.changed.balance = true;
} };

// { itemId, factionId, notes? }: istihbarat ikonu faction'in taraflarina acar. Gorunurluk 'custom' olur ve eski aciklik korunur
// (herkese aciksa degismez); intel listesine bu acilisla ikonu gorecek kimlikler eklenir (bu taraflar tahmini sayilari gorur).
// notes (SPEC-v11 karar 7, SPEC-v12 3.4): yalniz bu faction'in taraflarini etkiler. true ise bu taraflar aciklamayi ve gorseli
// de gorur; false ise gormez; verilmezse yeni acilan taraf gormez, daha once acilmis taraflarin ayari oldugu gibi kalir.
H['intel:reveal'] = { admin: true, fn(s, P, op, r) {
  const idx = s.items.findIndex((i) => i.id === op.itemId);
  if (idx < 0) fail('Öğe bulunamadı', 'Item not found');
  const old = s.items[idx];
  if (old.type !== 'marker') fail(`"${itemName(old)}" bir ikon değil`, `"${itemNameEn(old)}" is not an icon`);
  const faction = s.factions.find((f) => f.id === op.factionId);
  if (!faction) fail('Taraf bulunamadı', 'Party not found');
  const parties = isObj(faction.parties) ? cleanParties(faction.parties, existingProfileIds(s), existingGroupIds(s)) : null;
  if (!parties) {
    fail(`"${faction.name}" tarafı için giriş ya da grup seçilmemiş; önce Savaş sekmesinde bu tarafın girişlerini seçin`,
      `No sign-ins or groups are set for "${faction.name}"; first choose the sign-ins of this party in the War tab`);
  }
  const union = (a, b) => [...new Set([...(a || []), ...b])];
  const intelOld = normalizeParties(old.intel) || { profiles: [], groups: [] };
  const eff = effectiveVisibility(old, layerById(s, old.layerId));
  const base = eff.mode === 'custom' ? eff : { allowedProfiles: [], allowedGroups: [] };
  // intel listesine yalniz ikonu bu acilisla gorecek kimlikler girer: ozel gorunurlukte zaten izinli olan taraf kesin
  // sayiyi gormeye devam eder (shared/visibility.js seesOnlyByIntel). Herkese acik ikonda hepsi girer (gizli listede
  // tahmini sayiyi bunlar gorur).
  const fresh = eff.mode === 'public' ? parties : {
    profiles: parties.profiles.filter((id) => !base.allowedProfiles.includes(id)),
    groups: parties.groups.filter((id) => !base.allowedGroups.includes(id)),
  };
  const intel = { profiles: union(intelOld.profiles, fresh.profiles), groups: union(intelOld.groups, fresh.groups) };
  const next = { ...old };
  if (intel.profiles.length || intel.groups.length) {
    next.intel = intel;
    // SPEC-v11 karar 7 (IST-6), SPEC-v12 3.4: ikonu yalniz acilisla goren taraf, aciklamayi goren kimlikler arasinda degilse
    // aciklamayi ve gorseli almaz (shared/visibility.js redactEntity). Ayar taraf basinadir: bu acilis yalniz kendi
    // faction'inin intel listesindeki taraflarini etkiler, oteki taraflarin ayari (eski kayittaki "herkes" ya da "hicbiri"
    // dahil, intelNotesOf ile okunur) aynen kalir. Yeni acilan taraf, notes true verilmedikce aciklamayi gormez.
    const mine = { profiles: parties.profiles.filter((id) => intel.profiles.includes(id)), groups: parties.groups.filter((id) => intel.groups.includes(id)) };
    const cur = intelNotesOf(old);
    let notes = cur;
    if (op.notes === true) notes = { profiles: union(cur.profiles, mine.profiles), groups: union(cur.groups, mine.groups) };
    else if (op.notes === false) {
      notes = { profiles: cur.profiles.filter((id) => !mine.profiles.includes(id)), groups: cur.groups.filter((id) => !mine.groups.includes(id)) };
    }
    setIntelNotes(next, notes);
  }
  // Gorunurluk yalniz yeni bir taraf eklenirken yazilir: butun taraflar zaten izinliyse ikon kipini (ornegin 'inherit')
  // korur (inceleme M-8). Katmandan miras alan ikon ozel kipe gecerken intelInherit isaretlenir; acilis tumuyle geri
  // alininca intel:conceal ikonu yeniden katmanina baglar.
  if (eff.mode !== 'public' && (fresh.profiles.length || fresh.groups.length)) {
    if (normalizeVisibility(old.visibility).mode === 'inherit') next.intelInherit = true;
    next.visibility = normalizeVisibility({
      mode: 'custom',
      allowedProfiles: union(base.allowedProfiles, parties.profiles),
      allowedGroups: union(base.allowedGroups, parties.groups),
    });
  }
  r.target = old.id;
  setTitle(r, `${itemName(old)} / ${faction.name}`, `${itemNameEn(old)} / ${faction.name}`);
  // v19 son bilinen konum: bu faction'in taraflari ikonu yeniden goruyor; bu ikondan kalan isaretleri kendiliginden kalkar
  const marksGone = dropMarks(s, r, parties, (m) => m.itemId === old.id);
  if (sameContent(old, next)) { r.readOnly = !marksGone; r.data = { item: old, changed: false }; return; }
  next.updatedAt = keepsStamp(s, old, next) ? old.updatedAt : Date.now();
  s.items[idx] = next;
  r.changed.items.add(next.id);
  r.data = { item: next, changed: true };
} };

// { itemId, factionId? }: istihbarat acilisini geri alir (SPEC-v11 karar 7, IST-7). intel listesi yalniz acilisla eklenen
// kimlikleri tutar (intel:reveal): bunlar hem listeden hem ozel gorunurlukten cikar, acilistan once ikonu zaten goren taraf
// etkilenmez. factionId verilirse yalniz o faction'in taraflari, verilmezse listedeki herkes geri alinir. Liste bosalinca
// intelNotes bayragi da silinir; ozel gorunurlukte kimse kalmadiysa ikon "yalniz Kriz Masasi" olur. Herkese acik ikonda
// gorunurluk degismez (yalniz tahmini sayi listesi silinir).
// SPEC-v12 3.4: geri alinan kimlikler aciklamayi gorenler listesinden de cikar; kalan taraflarin ayari degismez.
// Inceleme M-8 C kenari (bilerek guvenli taraf): intel listesindeki kimlik ozel gorunurlukten de cikar, acilis sirasinda
// ikon herkese acik olup gorunurluk sonradan elle ozel yapilmis olsa bile. O kimlik ikonu "yalniz acilisla goren" sayilir
// (tahmini sayi); geri almayla kesin sayiya ve aciklamaya yukselmez. Onay penceresi kimin goremeyecegini adiyla yazar
// (shared/intel.js concealEffect).
// v24 duzeltme S-2: { factionId, all: true } tarafin butun acilislarini tek islemde ve tek geri al adiminda kapatir ("Tarafı
// sil"); isaret birakmaz.
H['intel:conceal'] = { admin: true, fn(s, P, op, r) {
  if (op.all !== undefined) { concealAll(s, op, r); return; }
  const idx = s.items.findIndex((i) => i.id === op.itemId);
  if (idx < 0) fail('Öğe bulunamadı', 'Item not found');
  const old = s.items[idx];
  if (old.type !== 'marker') fail(`"${itemName(old)}" bir ikon değil`, `"${itemNameEn(old)}" is not an icon`);
  const hasFaction = op.factionId !== undefined && op.factionId !== null && op.factionId !== '';
  const faction = hasFaction ? s.factions.find((f) => f.id === op.factionId) : null;
  if (hasFaction && !faction) fail('Taraf bulunamadı', 'Party not found');
  const intelOld = normalizeParties(old.intel);
  if (!intelOld) fail(`"${itemName(old)}" istihbaratla açılmamış`, `"${itemNameEn(old)}" has not been revealed by intelligence`);
  const parties = faction && isObj(faction.parties) ? normalizeParties(faction.parties) : null;
  const drop = !faction ? intelOld : {
    profiles: intelOld.profiles.filter((id) => !!parties && parties.profiles.includes(id)),
    groups: intelOld.groups.filter((id) => !!parties && parties.groups.includes(id)),
  };
  r.target = old.id;
  const tail = faction ? ` / ${faction.name}` : '';
  setTitle(r, `${itemName(old)}${tail}`, `${itemNameEn(old)}${tail}`);
  if (!drop.profiles.length && !drop.groups.length) { r.readOnly = true; r.data = { item: old, changed: false }; return; }
  const next = concealedItem(s, old, intelOld, drop);
  // v19 son bilinen konum (server/lastseen.js): istenirse ikonu artik goremeyen taraflar icin donmus isaret. Tavan
  // doluysa iki dilli hata atar ve hicbir sey yazilmaz (ikon da degismez).
  const marks = op.lastSeen === true ? leaveMarks(s, r, old, next, drop, faction) : [];
  next.updatedAt = keepsStamp(s, old, next) ? old.updatedAt : Date.now();
  s.items[idx] = next;
  r.changed.items.add(next.id);
  r.data = { item: next, changed: true, ...(marks.length ? { lastSeen: marks.map((m) => m.id) } : {}) };
} };

function concealAll(s, op, r) {
  const faction = typeof op.factionId === 'string' ? s.factions.find((f) => f.id === op.factionId) : null;
  if (!faction) fail('Taraf bulunamadı', 'Party not found');
  if (op.all !== true || op.itemId !== undefined || op.lastSeen === true) fail('Toplu kapatma isteği geçersiz', 'The bulk conceal request is invalid');
  const parties = isObj(faction.parties) ? normalizeParties(faction.parties) : null;
  const done = new Map();
  for (const old of parties ? s.items : []) {
    const intelOld = old.type === 'marker' ? normalizeParties(old.intel) : null;
    if (!intelOld) continue;
    const drop = {
      profiles: intelOld.profiles.filter((id) => parties.profiles.includes(id)),
      groups: intelOld.groups.filter((id) => parties.groups.includes(id)),
    };
    if (!drop.profiles.length && !drop.groups.length) continue;
    const next = concealedItem(s, old, intelOld, drop);
    next.updatedAt = keepsStamp(s, old, next) ? old.updatedAt : Date.now();
    done.set(old.id, next);
  }
  const n = done.size;
  r.target = faction.id;
  setTitle(r, `${n} ikon / ${faction.name}`, `${n} ${n === 1 ? 'icon' : 'icons'} / ${faction.name}`);
  r.data = { count: n };
  if (!n) { r.readOnly = true; return; }
  s.items = s.items.map((it) => done.get(it.id) || it);
  for (const id of done.keys()) r.changed.items.add(id);
}

// Ikonun drop kimlikleri icin kapatilmis hali (updatedAt cagiranda)
function concealedItem(s, old, intelOld, drop) {
  const next = { ...old };
  const keep = normalizeParties({
    profiles: intelOld.profiles.filter((id) => !drop.profiles.includes(id)),
    groups: intelOld.groups.filter((id) => !drop.groups.includes(id)),
  });
  if (keep) {
    next.intel = keep;
    setIntelNotes(next, intelNotesOf(old));
  } else { delete next.intel; delete next.intelNotes; delete next.intelNotesFor; delete next.intelInherit; }
  const own = normalizeVisibility(old.visibility);
  if (own.mode === 'custom') {
    const allowedProfiles = own.allowedProfiles.filter((id) => !drop.profiles.includes(id));
    const allowedGroups = own.allowedGroups.filter((id) => !drop.groups.includes(id));
    next.visibility = normalizeVisibility(allowedProfiles.length || allowedGroups.length
      ? { mode: 'custom', allowedProfiles, allowedGroups } : { mode: 'admin' });
    // Inceleme M-8: ikon acilistan once katmanindan miras aliyorduysa (intelInherit) ve acilis tumuyle geri alindiysa,
    // kalan gorunurluk katmaninkiyle ayniysa ikon yeniden 'inherit' olur (katman sonradan degisirse onu izler). Arada
    // gorunurluk elle degistirildiyse (katmandan farkli) elle verilen deger korunur: ikon hicbir zaman daha gorunur olmaz.
    if (!keep && old.intelInherit === true) {
      const lay = effectiveVisibility({ visibility: { mode: 'inherit' } }, layerById(s, old.layerId));
      const now = next.visibility;
      const sameSet = (x, y) => x.length === y.length && x.every((id) => y.includes(id));
      const same = lay.mode === now.mode
        && (now.mode !== 'custom' || (sameSet(lay.allowedProfiles, now.allowedProfiles) && sameSet(lay.allowedGroups, now.allowedGroups)));
      if (same) next.visibility = normalizeVisibility({ mode: 'inherit' });
    }
  }
  return next;
}

// { options? }: hangi faction'in sensorleri hangi ikonu goruyor (shared/intel.js). Salt okunur, yalniz Kriz Masasi. Modul
// ctx'te gelir (ctx.scanReport; eski surumde yalniz ctx.detections; realtime.js yukler, istemci veremez).
// SPEC-v11 karar 5-6: options bir nesneyse tarama o seceneklerle yapilir ve temas satiri hangi yolla (how), hangi sensorle
// (sensor) ve muttefikse kimin uzerinden (via) goruldugunu yazar; options yoksa kural ve satir bugunkuyle aynidir. Yanit
// tarama raporunu da tasir: sensors, misses (gorulmeyen hedef ve nedeni), skipped (tarama disi ikon), pairs (taranmayan
// faction ciftleri), blind (sensoru olmayan factionlar). Yanittaki her kimlik oturumdaki oge, faction ve birlik turlerine
// karsi suzulur; bilinmeyen alan, yol ve neden kodu atilir. Oturuma hicbir sey yazilmaz.
const SCAN_HOWS = ['network', 'visual', 'contact'];
const SCAN_MISS_REASONS = ['out_of_range', 'stealth', 'class_air', 'class_submarine', 'jammed', 'sensor_down', 'grounded', 'no_detection'];
const SCAN_SKIP_REASONS = ['no_faction', 'no_forces', 'unknown_type', 'zero_count', 'no_point', 'destroyed'];
const SCAN_OPTION_KEYS = ['contact', 'visual', 'allies', 'jamming', 'strict'];
const SCAN_RELATION_KEYS = ['hostile', 'ceasefire', 'neutral']; // dost hicbir secenekle taranmaz
const SCAN_ROWS_MAX = 5000; // yanit boyu: cok buyuk oturumda rapor listeleri kesilir (truncated); temas listesi kesilmez

function scanOptionsOf(raw) {
  if (!isObj(raw)) return null;
  const out = {};
  for (const k of SCAN_OPTION_KEYS) out[k] = raw[k] === true;
  const picked = Array.isArray(raw.relations) ? SCAN_RELATION_KEYS.filter((k) => raw.relations.includes(k)) : [];
  out.relations = picked.length ? picked : ['hostile'];
  return out;
}

H['intel:scan'] = { admin: true, fn(s, P, op, r, ctx) {
  const full = typeof ctx.scanReport === 'function';
  if (!full && typeof ctx.detections !== 'function') fail('İstihbarat modülü kullanılamıyor', 'The intelligence module is not available');
  r.readOnly = true;
  const input = {
    items: s.items.filter((it) => it.type === 'marker'),
    unitTypes: s.unitTypes,
    factions: s.factions,
    relations: s.relations,
    conditions: conditionsOf(s),
    balance: balanceOf(s),
  };
  const options = full ? scanOptionsOf(op.options) : null;
  const out = full ? ctx.scanReport(options ? { ...input, options } : input) : { detections: ctx.detections(input) };
  const rep = isObj(out) ? out : {};
  const items = new Set(s.items.map((it) => it.id));
  const factions = new Set(s.factions.map((f) => f.id));
  const types = new Set(s.unitTypes.map((u) => u.id));
  let truncated = false;
  // Temas listesi bugunku gibi kesilmez; yalniz rapor listeleri (sensors, misses, skipped, pairs) SCAN_ROWS_MAX ile sinirlanir
  const rows = (v, ok, cap = SCAN_ROWS_MAX) => {
    const list = (Array.isArray(v) ? v : []).filter((x) => isObj(x) && ok(x));
    if (list.length > cap) truncated = true;
    return list.length > cap ? list.slice(0, cap) : list;
  };
  const km = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
  const num = (x, k) => (Number.isFinite(x[k]) ? { [k]: x[k] } : {});
  const typeOk = (id) => id === null || types.has(id); // temas kesfinde birlik turu yoktur (null)
  const sensorOf = (x) => (isObj(x) && typeOk(x.typeId) && Number.isFinite(x.rangeKm)
    ? { typeId: x.typeId, rangeKm: x.rangeKm, ...num(x, 'detection') } : null);
  r.data = {
    detections: rows(rep.detections, (x) => factions.has(x.factionId) && items.has(x.itemId) && items.has(x.by), Infinity).map((x) => {
      const sensor = SCAN_HOWS.includes(x.how) ? sensorOf(x.sensor) : null;
      return {
        factionId: x.factionId, itemId: x.itemId, by: x.by, km: km(x.km),
        ...(Number.isFinite(x.chance) ? { chance: x.chance } : {}), // yalniz gizli birlikten olusan ikonda gorulme olasiligi
        ...(sensor ? { how: x.how, sensor } : {}),
        ...(sensor && factions.has(x.via) ? { via: x.via } : {}),
      };
    }),
  };
  if (!full) return;
  r.data.sensors = rows(rep.sensors, (x) => factions.has(x.factionId) && items.has(x.itemId) && SCAN_HOWS.includes(x.kind)
    && typeOk(x.typeId) && Number.isFinite(x.rangeKm)).map((x) => ({
    factionId: x.factionId, itemId: x.itemId, typeId: x.typeId, kind: x.kind, rangeKm: x.rangeKm, ...num(x, 'detection'),
    ...(SCAN_MISS_REASONS.includes(x.off) ? { off: x.off } : {}), ...num(x, 'jam'),
  }));
  r.data.misses = rows(rep.misses, (x) => factions.has(x.factionId) && items.has(x.itemId) && items.has(x.by)
    && SCAN_MISS_REASONS.includes(x.reason) && SCAN_HOWS.includes(x.how) && typeOk(x.typeId)).map((x) => ({
    factionId: x.factionId, itemId: x.itemId, reason: x.reason, how: x.how, by: x.by, typeId: x.typeId, km: km(x.km),
    rangeKm: Number.isFinite(x.rangeKm) ? x.rangeKm : null, ...num(x, 'stealth'), ...num(x, 'detection'),
    ...(x.air === true ? { air: true } : {}), ...(factions.has(x.via) ? { via: x.via } : {}),
  }));
  r.data.skipped = rows(rep.skipped, (x) => items.has(x.itemId) && SCAN_SKIP_REASONS.includes(x.reason))
    .map((x) => ({ itemId: x.itemId, reason: x.reason }));
  r.data.pairs = rows(rep.pairs, (x) => factions.has(x.a) && factions.has(x.b) && x.a !== x.b && RELATIONS.some((k) => k.key === x.relation))
    .map((x) => ({ a: x.a, b: x.b, relation: x.relation }));
  r.data.blind = (Array.isArray(rep.blind) ? rep.blind : []).filter((id) => typeof id === 'string' && factions.has(id));
  if (options) r.data.options = options;
  if (truncated) r.data.truncated = true;
} };

export function registerWarDepthOps(target) { Object.assign(target, H); }
