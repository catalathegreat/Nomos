// Zorby Map: kurgusal Model BM kriz haritasi. Savas simulasyonu islemleri (SPEC-v5; SPEC-v18 7 ile server/ops.js'ten
// tasindi): taraflar, birlik tipleri, catisma girdisi ve catisma islemleri. Hepsi yalniz Kriz Masasi. Zararsiz kod.
import {
  normalizeFaction, normalizeUnitType, normalizeBattle, normalizeHex, LIMITS, normalizeBalance, normalizeGameDate,
  normalizeConditions, VETERANCY_MAX, BATTLES_MAX, PRISONERS_MAX, normalizeRepairs, addGameDays, normalizeRecovering, isCatalogId,
} from '../shared/schema.js';
import { eraOf } from '../shared/era.js';
import { RELATIONS, POSTURES, DEFAULT_RELATION, relationKey, relationOf, unitCategory } from '../shared/units.js';
import { categoryName, mapSame, withCatalogName, withTypeName } from '../shared/given-names.js';
import { nameBook } from '../shared/paired-names.js';
import { strikePlan, STRIKE_SALVOS_DEFAULT, STRIKE_SALVOS_MAX } from '../shared/strike.js';
import { checkSorties, withSorties, embarkedAfterOf, typeChangeError } from '../shared/airwing.js';
import { fxTimeline } from '../shared/battlefx.js';
import { planAdvance, advanceNotes, seaNotes, advanceExposure, exposureNotes } from '../shared/advance.js';
import { BATTLE_SIDE_MAX, STRIKE_SHOOTERS_MAX, sideProblem } from '../shared/battle-limits.js';
import { commandIndex, ancestorsOf, descendantsOf, isCommand, LINK_TEXT } from '../shared/command.js';
import {
  facilityDamage, facilityOutcome, isFacility, isSettlement, isStructureLine, structureLine, structureType,
} from '../shared/facility-damage.js';
import { coverTitle, coverTitleEn, effectiveVisibility } from '../shared/visibility.js';
import { reportTotal } from '../shared/casualty.js';
import { crewLoss } from '../shared/crew.js';
import { partReturn, peopleOf, prisonerHomes } from '../shared/prisoners.js';
import { replacementCost } from '../shared/reinforce.js';
import { unitTypesOf } from '../shared/army.js';
import { placeNear } from '../shared/civil.js';
import { siegeState } from '../shared/siege.js';
import { shipsNear, landingNotes } from '../shared/landing.js';
import { retreatNow } from './retreat.js';
import { planWarImpact, placeAt } from './ops-impact.js';
import {
  fail, isObj, hasOwn, clampStr, checkTextFields, FACTION_TEXT_FIELDS, UNIT_TYPE_TEXT_FIELDS, wrap, intelSaltOf, warOf,
  maxOrder, uniqueIdIn, existingProfileIds, existingGroupIds, fmtDate, stableJson, sameContent, pickFields, setTitle,
  cleanParties, FORT_SET, sameForDelegates, paletteOf, removePaletteEntry, syncPartyTag, checkPartyCount, checkPartyCountry,
  keptReports, usesInWing, showsType,
} from './ops-helpers.js';

const H = {};

// ---- savas simulasyonu (SPEC-v5). Hepsi yalniz Kriz Masasi; hicbiri delegeye gitmez.

H['faction:create'] = { admin: true, fn(s, P, op, r) {
  if (s.factions.length >= LIMITS.factions) {
    fail(`En fazla ${LIMITS.factions} tarafın ordusu olabilir`, `At most ${LIMITS.factions} parties can have an army`);
  }
  if (!isObj(op.faction)) fail('Taraf bilgisi eksik ya da geçersiz', 'Party data is missing or invalid');
  const raw = op.faction;
  checkTextFields(raw, FACTION_TEXT_FIELDS);
  const faction = normalizeFaction(raw, maxOrder(s.factions) + 1);
  delete faction.held; // esir defteri yalniz faction:prisoners ve battle:apply ile yazilir (SPEC-v8 2. asama)
  delete faction.tagId; // lejant bagi yalniz party:create ve party:legend ile yazilir (v24)
  setFactionParties(s, faction, raw.parties);
  if (!Number.isFinite(raw.order)) faction.order = maxOrder(s.factions) + 1;
  if (!faction.name) faction.name = `Taraf ${s.factions.length + 1}`;
  faction.id = uniqueIdIn(new Set(s.factions.map((f) => f.id)), faction.id, 'f');
  s.factions = [...s.factions, faction];
  r.changed.factions.add(faction.id);
  r.target = faction.id;
  setTitle(r, faction.name, faction.name);
  r.data = { faction };
} };

H['faction:update'] = { admin: true, fn(s, P, op, r) {
  const idx = s.factions.findIndex((f) => f.id === op.id);
  if (idx < 0) fail('Taraf bulunamadı', 'Party not found');
  if (!isObj(op.patch)) fail('Değişiklik bilgisi eksik', 'Change data is missing');
  checkTextFields(op.patch, FACTION_TEXT_FIELDS);
  if (hasOwn(op.patch, 'color') && !normalizeHex(op.patch.color)) fail('Geçersiz renk', 'Invalid color');
  // SPEC-v41 1: country: ulke kodu, devlet ogesi, '-' (ulkesi yok) ya da null/'' (kendiliginden)
  if (hasOwn(op.patch, 'country')) checkPartyCountry(s, op.patch.country);
  const old = s.factions[idx];
  const faction = normalizeFaction({ ...old, ...pickFields(op.patch, ['name', 'color', 'description', 'order', 'country']) }, old.order);
  faction.id = old.id;
  if (!faction.name) faction.name = old.name;
  if (hasOwn(op.patch, 'links')) {
    setFactionParties(s, faction, changedParties(old, op.patch));
    r.fields = Object.keys(op.patch).map((k) => (k === 'links' ? 'parties' : k)).slice(0, 40); // gunluk bugunku alan adiyla yazar
  } else if (hasOwn(op.patch, 'parties')) {
    if (op.patch.parties !== null && !isObj(op.patch.parties)) fail(...PARTIES_ERR);
    setFactionParties(s, faction, op.patch.parties);
  }
  s.factions = s.factions.map((f, i) => (i === idx ? faction : f));
  r.changed.factions.add(faction.id);
  syncPartyTag(s, r, old, faction); // v24: lejant etiketi adi ve rengi izler
  r.target = faction.id;
  setTitle(r, faction.name, faction.name);
  r.data = { faction };
} };

const PARTIES_ERR = ['Tarafın giriş listesi geçersiz', 'The sign-in list of the party is invalid'];

// v24 duzeltme S-5: patch.links = { add?: { profiles?, groups? }, remove?: { profiles?, groups? } }. Yalniz verilen kimlikler
// eklenir ve cikar; arada oteki masanin ekledigi giris dusmez (patch.parties butun listeyi yazar). Ikisi birlikte verilmez.
function changedParties(old, patch) {
  const { links } = patch;
  if (hasOwn(patch, 'parties') || !isObj(links) || !Object.keys(links).length) fail(...PARTIES_ERR);
  const part = (side, kind) => {
    const x = links[side];
    if (x === undefined) return [];
    if (!isObj(x) || (x[kind] !== undefined && !Array.isArray(x[kind]))) fail(...PARTIES_ERR);
    return (x[kind] || []).filter((id) => typeof id === 'string');
  };
  const cur = isObj(old.parties) ? old.parties : {};
  const next = (kind) => {
    const gone = new Set(part('remove', kind));
    return [...new Set([...(Array.isArray(cur[kind]) ? cur[kind] : []), ...part('add', kind)])].filter((id) => !gone.has(id));
  };
  return { profiles: next('profiles'), groups: next('groups') };
}

// Faction'in gozu olan taraflar (SPEC-v6 1): olmayan profil ve grup kimlikleri atilir; bos liste alani kaldirir
// v24 (E13): 200'den cok kimlik sessizce kirpilmaz, reddedilir
function setFactionParties(s, faction, raw) {
  if (isObj(raw)) {
    for (const k of ['profiles', 'groups']) checkPartyCount(new Set(Array.isArray(raw[k]) ? raw[k].filter((x) => typeof x === 'string') : []).size);
  }
  const parties = isObj(raw) ? cleanParties(raw, existingProfileIds(s), existingGroupIds(s)) : null;
  if (parties) faction.parties = parties;
  else delete faction.parties;
}

// Ogeler silinmez: faction bagi bosalir (updatedAt degismez, delegenin kopyasi ayni kalir); iliskileri silinir
H['faction:delete'] = { admin: true, fn(s, P, op, r) {
  const old = s.factions.find((f) => f.id === op.id);
  if (!old) fail('Taraf bulunamadı', 'Party not found');
  s.factions = s.factions.filter((f) => f.id !== old.id);
  s.items = s.items.map((it) => {
    if (it.factionId !== old.id) return it;
    const { factionId, ...next } = it;
    r.changed.items.add(it.id);
    return next;
  });
  const relations = {};
  for (const [key, rel] of Object.entries(s.relations)) {
    if (key.split('|').includes(old.id)) r.changed.relations = true;
    else relations[key] = rel;
  }
  s.relations = relations;
  // SPEC-v8 2. asama: oteki faction'larin elindeki bu faction'a ait esir satiri da silinir
  s.factions = s.factions.map((f) => {
    if (!isObj(f) || !Array.isArray(f.held) || !f.held.some((x) => x.factionId === old.id)) return f;
    const held = f.held.filter((x) => x.factionId !== old.id);
    const next = { ...f };
    if (held.length) next.held = held;
    else delete next.held;
    r.changed.factions.add(f.id);
    return next;
  });
  r.changed.factions.add(old.id);
  r.data = { count: r.changed.items.size };
  // v24 (E3): tarafin lejant etiketi ayni adimda silinir; silinen tarafin adi hicbir delegede kalmaz
  const tag = old.tagId ? paletteOf(s).find((c) => c.id === old.tagId) : null;
  if (tag) removePaletteEntry(s, r, tag);
  r.target = old.id;
  setTitle(r, old.name, old.name);
} };

// { id, factionId, count } (SPEC-v8 2. asama): id faction'inin elindeki factionId faction'ina ait esir sayisini yazar; 0 satiri
// siler ("Serbest birak"). Yalniz Kriz Masasi; factionlar delegeye gitmez. Degismeyen deger rev artirmaz
// SPEC-v46 O11: to: azalan sayi kadar esir bu birlige doner (shared/prisoners.js prisonerHomes) ve iyilesenler listesine yazilir; ayni geri al adimi
H['faction:prisoners'] = { admin: true, fn(s, P, op, r) {
  const holder = s.factions.find((f) => f.id === op.id);
  const owner = s.factions.find((f) => f.id === op.factionId);
  if (!holder || !owner) fail('Taraf bulunamadı', 'Party not found');
  if (holder.id === owner.id) fail('Bir taraf kendi insanlarını esir tutamaz', 'A party cannot hold its own people as prisoners');
  const n = typeof op.count === 'number' ? op.count : NaN;
  if (!Number.isInteger(n) || n < 0 || n > PRISONERS_MAX) {
    fail(`Esir sayısı 0 ile ${PRISONERS_MAX.toLocaleString('tr-TR')} arasında tam sayı olmalı`,
      `The prisoner count must be a whole number between 0 and ${PRISONERS_MAX.toLocaleString('en-GB')}`);
  }
  const list = Array.isArray(holder.held) ? holder.held : [];
  const cur = (list.find((x) => x.factionId === owner.id) || { count: 0 }).count;
  r.target = holder.id;
  setTitle(r, `Esir sayısı güncellendi: ${holder.name}`, `Prisoner count updated: ${holder.name}`);
  r.data = { faction: holder };
  if (cur === n) { r.readOnly = true; return; }
  // Var olan satir yerinde degisir (liste sirasi kayar degil), yeni satir sona eklenir
  // SPEC-v49 S-7: yerine donen birlige sigmayan (murettebati eksik kalan) esirler defterde kalir
  const left = op.to !== undefined ? cur - freePrisoners(s, r, { holder, owner, to: op.to, count: cur - n }) : n;
  let held = cur ? list.map((x) => (x.factionId === owner.id ? { ...x, count: left } : x)).filter((x) => x.count > 0)
    : [...list, { factionId: owner.id, count: n }];
  const faction = { ...holder };
  if (r.freed) held = held.map((x) => (x.factionId === owner.id ? withUnits(x, (x.units || []).filter((u) => u.id !== r.freed)) : x));
  if (held.length) faction.held = held;
  else delete faction.held;
  s.factions = s.factions.map((f) => (f.id === holder.id ? faction : f));
  r.changed.factions.add(holder.id);
  r.data = { ...r.data, faction };
} };

// SPEC-v47 C1: teslim alinmis birlik yerine doner. Insanlarinin hepsi birakildiysa oldugu gibi, bir kismi birakildiysa o oranda (shared/
// prisoners.js partReturn); donen insan sayisini dondurur. Saklanan hali defterden silinir (kalan esirler sayi olarak durur). Ikmal
// hatti acik, moral tam doner. Insani esir alinmis garnizonun yeri hala haritadaysa birlik oraya girer
function returnUnit(s, r, { holder, owner, home, count: asked }) {
  const n = (v) => [v.toLocaleString('tr-TR'), v.toLocaleString('en-GB')];
  const { item } = home;
  if (asked > home.from) fail(`${itemName(item)} birliğine en çok ${n(home.from)[0]} esir dönebilir`, `At most ${n(home.from)[1]} prisoners can return to ${item.titleEn || itemName(item)}`);
  const types = unitTypesOf(s);
  const { people: count, ...rows } = partReturn(item, types, asked);
  if (!count) fail('Bu kadar az esirle birlik yeniden kurulamaz', 'The unit cannot be rebuilt from so few prisoners');
  const pids = existingProfileIds(s);
  const gids = existingGroupIds(s);
  const at = s.items.findIndex((x) => x.id === item.id);
  const here = at >= 0 ? s.items[at] : null;
  const into = !!here && here.type === 'marker' && here.factionId === owner.id && !Object.keys(rows).some((k) => (here[k] || []).length); // bosalan garnizon
  const next = into ? { ...here } : { ...item, id: uniqueIdIn(new Set(s.items.map((x) => x.id)), item.id, 'i') };
  if (here && !into) { // yer bu arada baskasinin ya da yeni garnizonlu: yalniz birlik doner; tesis, komutanlik ve sehir haritada zaten duruyor
    delete next.economy;
    delete next.command;
    if (isSettlement(next)) next.icon = { ...next.icon, key: 'zm:infantry' };
  }
  for (const k of ['cutOff', 'siege', 'toll', 'commandId', ...Object.keys(rows)]) delete next[k];
  for (const [k, list] of Object.entries(rows)) if (list.length) next[k] = list;
  for (const k of into ? RETURN_FIELDS : []) if (item[k] !== undefined) next[k] = item[k];
  for (const k of ['intel', 'intelNotesFor', 'forcesFor']) {
    if (!isObj(next[k])) continue;
    const who = cleanParties(next[k], pids, gids);
    if (who) next[k] = who; else delete next[k];
  }
  if (!next.intel) for (const k of ['intelNotes', 'intelNotesFor', 'intelInherit']) delete next[k];
  if (!s.layers.some((l) => l.id === next.layerId)) {
    const near = s.items.find((x) => x.factionId === owner.id) || null;
    next.layerId = near ? near.layerId : (s.layers[0] || fail('Birliğin döneceği katman yok', 'There is no layer for the unit to return to')).id;
  }
  if (next.payer && next.payer !== '-' && !(isObj(s.govs) && isObj(s.govs[next.payer]))) delete next.payer; // odeyen ulke bu arada kalkti ya da birlesti
  next.updatedAt = Date.now();
  if (into) s.items[at] = next; else s.items.push(next);
  r.changed.items.add(next.id);
  r.freed = item.id;
  const left = n(count);
  setTitle(r, `Birlik geri döndü: ${itemName(next)} (${left[0]} esir, bırakan ${holder.name})`, `Unit returned: ${next.titleEn || itemName(next)} (${left[1]} ${count === 1 ? 'prisoner' : 'prisoners'}, released by ${holder.name})`);
  r.data.item = next;
  r.data.returned = count;
  return count;
}
const RETURN_FIELDS = ['fort', 'ammo', 'shaken', 'veterancy', 'battles', 'forcesHidden', 'payer'];

function freePrisoners(s, r, { holder, owner, to, count }) {
  const home = prisonerHomes(s, holder.id, owner.id).find((x) => x.id === to);
  if (!home || !(count > 0)) fail('Esirler bu birliğe dönemez', 'The prisoners cannot return to this unit');
  if (home.back) return returnUnit(s, r, { holder, owner, home, count });
  const i = s.items.findIndex((x) => x.id === to);
  const old = s.items[i];
  const readyOn = repairReadyOn(s, null);
  const next = { ...old, recovering: normalizeRecovering([...(Array.isArray(old.recovering) ? old.recovering : []), { typeId: home.typeId, count, ...(readyOn ? { readyOn } : {}) }]), updatedAt: Date.now() };
  if (sameForDelegates(old, next, intelSaltOf(s))) next.updatedAt = old.updatedAt;
  s.items[i] = next;
  r.changed.items.add(next.id);
  setTitle(r, `${count.toLocaleString('tr-TR')} esir döndü: ${itemName(old)}`, `${count.toLocaleString('en-GB')} ${count === 1 ? 'prisoner' : 'prisoners'} returned: ${old.titleEn || itemName(old)}`);
  r.data.item = next;
  return count;
}

// Defter satirinin teslim alinmis birlikleri; bossa alan yazilmaz
function withUnits(row, units) {
  const { units: _old, ...rest } = row; // eslint-disable-line no-unused-vars
  return units.length ? { ...rest, units } : rest;
}

// { a, b, relation }: iliski sirasiz; varsayilan (tarafsiz) saklanmaz
H['faction:relation'] = { admin: true, fn(s, P, op, r) {
  const fa = s.factions.find((f) => f.id === op.a);
  const fb = s.factions.find((f) => f.id === op.b);
  if (!fa || !fb) fail('Taraf bulunamadı', 'Party not found');
  if (fa.id === fb.id) fail('Bir taraf kendisiyle ilişki kuramaz', 'A party cannot have a relation with itself');
  if (!RELATIONS.some((x) => x.key === op.relation)) fail('Geçersiz ilişki', 'Invalid relation');
  const key = relationKey(fa.id, fb.id);
  r.target = key;
  setTitle(r, `${fa.name} / ${fb.name}`, `${fa.name} / ${fb.name}`);
  r.data = { relations: s.relations };
  if (relationOf(s.relations, fa.id, fb.id) === op.relation) { r.readOnly = true; return; }
  const relations = { ...s.relations };
  if (op.relation === DEFAULT_RELATION) delete relations[key];
  else relations[key] = op.relation;
  s.relations = relations;
  r.changed.relations = true;
  r.data = { relations };
} };

// SPEC-v22: airWingMax (yalniz ucak gemisi; normalizeUnitType oteki kategoride atar, null alani kaldirir)
const UNIT_TYPE_FIELDS = ['name', 'nameEn', 'category', 'scores', 'multiplier', 'rangeKm', 'targets', 'notes', 'airWingMax'];

// Tek tur: { unitType }. SPEC-v20 3: hazir katalogdan toplu ekleme ayni islemle, tek istekte { unitTypes: [...] } (tek
// gunluk satiri, tek geri alma adimi). Butun liste once dogrulanir; bir kayit gecersizse ya da tavan asilacaksa hicbir
// tur eklenmez. catalogId istege bagli: verilmisse bicimi dogrulanir (gecersizse red), ayni catalogId'li tur varsa yine
// eklenir ("yine de ekle"; tekrar denetimi istemcide). Delegeye gitmez.
function newUnitType(s, raw, ids) {
  if (!isObj(raw)) fail('Birlik türü bilgisi eksik ya da geçersiz', 'Unit type data is missing or invalid');
  checkTextFields(raw, UNIT_TYPE_TEXT_FIELDS);
  if (raw.catalogId !== undefined && raw.catalogId !== null && !isCatalogId(raw.catalogId)) {
    fail('Geçersiz katalog kimliği', 'Invalid catalog id');
  }
  const unitType = wrap(() => normalizeUnitType(raw));
  if (!unitType.name) Object.assign(unitType, categoryName(unitType.category));
  unitType.id = uniqueIdIn(ids, unitType.id, 'u');
  ids.add(unitType.id);
  return unitType;
}

H['unitType:create'] = { admin: true, fn(s, P, op, r) {
  const many = hasOwn(op, 'unitTypes');
  if (many && (!Array.isArray(op.unitTypes) || op.unitTypes.length > LIMITS.unitTypes)) {
    fail('Birlik türü bilgisi eksik ya da geçersiz', 'Unit type data is missing or invalid');
  }
  if (many && !op.unitTypes.length) fail('Eklenecek birlik türü yok', 'No unit types to add');
  const list = many ? op.unitTypes : [op.unitType];
  if (s.unitTypes.length >= LIMITS.unitTypes) {
    fail(`En fazla ${LIMITS.unitTypes} birlik türü tanımlanabilir`, `At most ${LIMITS.unitTypes} unit types can be defined`);
  }
  const room = LIMITS.unitTypes - s.unitTypes.length;
  if (list.length > room) {
    fail(`En fazla ${LIMITS.unitTypes} birlik türü tanımlanabilir; komitede ${room} türlük yer var, ${list.length} tür seçildi`,
      `At most ${LIMITS.unitTypes} unit types can be defined; the committee has room for ${room}, ${list.length} were selected`);
  }
  const ids = new Set(s.unitTypes.map((u) => u.id));
  const added = list.map((raw) => newUnitType(s, raw, ids));
  s.unitTypes = [...s.unitTypes, ...added];
  for (const u of added) r.changed.unitTypes.add(u.id);
  if (!many) {
    const [unitType] = added;
    r.target = unitType.id;
    setTitle(r, unitType.name, unitType.nameEn);
    r.data = { unitType };
    return;
  }
  r.target = added[0].id;
  setTitle(r, `${added.length} birlik türü eklendi`, added.length === 1 ? '1 unit type added' : `${added.length} unit types added`);
  r.data = { unitTypes: added };
} };

H['unitType:update'] = { admin: true, fn(s, P, op, r) {
  const idx = s.unitTypes.findIndex((u) => u.id === op.id);
  if (idx < 0) fail('Birlik türü bulunamadı', 'Unit type not found');
  if (!isObj(op.patch)) fail('Değişiklik bilgisi eksik', 'Change data is missing');
  checkTextFields(op.patch, UNIT_TYPE_TEXT_FIELDS);
  const old = s.unitTypes[idx];
  const patch = pickFields(op.patch, UNIT_TYPE_FIELDS);
  if (isObj(patch.scores)) patch.scores = { ...old.scores, ...patch.scores };
  if (patch.name !== undefined && patch.nameEn === undefined) patch.nameEn = ''; // SPEC-v48 A2: eski Ingilizce ad kalmaz
  const unitType = wrap(() => normalizeUnitType({ ...old, ...patch }));
  unitType.id = old.id;
  if (!unitType.name) { unitType.name = old.name; if (old.nameEn) unitType.nameEn = old.nameEn; }
  if (patch.name !== undefined && withCatalogName(unitType) !== unitType) unitType.nameEn = unitType.name; // elle yazilan katalog adi cevrilmez
  // Duzeltme M-2/M-3/U-1/U-2: kart degisikligi var olan hava gruplarini gecersiz kilmaz (kategori, kapasite; iki dilli hata)
  const wingError = typeChangeError(old, unitType, s.items);
  if (wingError) fail(wingError.tr, wingError.en);
  s.unitTypes = s.unitTypes.map((u, i) => (i === idx ? unitType : u));
  // delegenin ozeti (ad, kategori) degismis olabilir
  for (const it of s.items) if (showsType(it, old.id)) r.changed.items.add(it.id);
  r.changed.unitTypes.add(unitType.id);
  r.target = unitType.id;
  setTitle(r, unitType.name, unitType.nameEn);
  r.data = { unitType };
} };

H['unitType:delete'] = { admin: true, fn(s, P, op, r) {
  const old = s.unitTypes.find((u) => u.id === op.id);
  if (!old) fail('Birlik türü bulunamadı', 'Unit type not found');
  // SPEC-v22: ucak gemisinin hava grubundaki tur de kullanimdadir
  const used = s.items.filter((it) => (it.forces || []).some((x) => x.typeId === old.id || usesInWing(x, old.id))).length;
  if (used) {
    fail(`Bu birlik türü ${used} öğede kullanılıyor; önce o öğelerden kaldırın`,
      `This unit type is used in ${used} ${used === 1 ? 'item' : 'items'}; remove it from ${used === 1 ? 'that item' : 'those items'} first`);
  }
  // SPEC-v13 M-2: onarilabilir arac (repairs) ve iyilesen yarali (recovering) satirlari da turu kullanir. Silinseydi
  // satirlar ikonda sahipsiz kalir, o ikondaki geri almalar "bagli kayit yok" diye duserdi (undo.js missingRef)
  const has = (it, k) => (Array.isArray(it[k]) ? it[k] : []).some((x) => x && x.typeId === old.id);
  const waiting = s.items.filter((it) => has(it, 'repairs') || has(it, 'recovering'));
  if (waiting.length) {
    const fix = waiting.some((it) => has(it, 'repairs'));
    const heal = waiting.some((it) => has(it, 'recovering'));
    const where = fix && heal ? ['onarılabilir araçlar ve iyileşen yaralılar', 'repairable vehicles and recovering wounded']
      : fix ? ['onarılabilir araçlar', 'repairable vehicles'] : ['iyileşen yaralılar', 'recovering wounded'];
    const first = itemName(waiting[0]);
    const firstEn = waiting[0].titleEn || first;
    const more = waiting.length - 1;
    fail(`Bu birlik türü "${first}" ikonunda ${where[0]} arasında bekliyor${more ? ` (ve ${more} ikonda daha)` : ''}. Önce onları birliğe döndürün.`,
      `This unit type is waiting among the ${where[1]} on the icon "${firstEn}"${more ? ` (and on ${more} more ${more === 1 ? 'icon' : 'icons'})` : ''}. Return them to the unit first.`);
  }
  // SPEC-v47 C1: esir defterinde bekleyen birlik de turu kullanir
  const captive = s.factions.flatMap((f) => (f.held || []).flatMap((x) => x.units || [])).find((it) => has(it, 'forces') || has(it, 'repairs') || has(it, 'recovering') || (it.forces || []).some((x) => usesInWing(x, old.id)));
  if (captive) {
    fail(`Bu birlik türü teslim olan "${itemName(captive)}" birliğinde kullanılıyor. Önce o birliğin esirlerini serbest bırakın.`,
      `This unit type is used by the surrendered unit "${captive.titleEn || itemName(captive)}". Release the prisoners of that unit first.`);
  }
  s.unitTypes = s.unitTypes.filter((u) => u.id !== old.id);
  r.changed.unitTypes.add(old.id);
  r.target = old.id;
  setTitle(r, old.name, old.nameEn);
  r.data = {};
} };

const BATTLE_REPLAYS_KEPT = 10; // oturum dosyasi sismesin: eski raporlarin animasyon kaydi atilir, rapor kalir
const BATTLE_RECENT_KEPT = 5; // v13 duzeltme RS-2: rapor siniri asilinca bekleyen son raporlar korunur
export { BATTLE_SIDE_MAX }; // SPEC-v25 2.4, 6.1: yan tavanlari shared/battle-limits.js'te
const CIVIL_ROWS_MAX = 480; // SPEC-v25 6.3: iki yanin butun ikonlari iki kez
const BATTLE_ROUNDS_DEFAULT = 6;
const BATTLE_ROUNDS_MAX = 20;
const BATTLE_DAMAGED_LOSS = 0.3; // bu oranin ustunde kayip veren oge 'damaged' olur (SPEC-v5 4)

export function itemName(it) { return it.title || it.titleEn || it.id; }
export const itemNameEn = (it) => it.titleEn || itemName(it);

function relationText(rel, a, b) {
  if (a === b) return [`${a} iki yanda birden yer alıyor.`, `${a} is on both sides.`];
  if (rel === 'ceasefire') return [`${a} ile ${b} arasında ateşkes var.`, `There is a ceasefire between ${a} and ${b}.`];
  if (rel === 'ally') return [`${a} ile ${b} dost.`, `${a} and ${b} are allies.`];
  return [`${a} ile ${b} düşman değil, ilişki tarafsız.`, `${a} and ${b} are not hostile, the relation is neutral.`];
}

// Istegin iki yanini dogrular: { a:[oge], b:[oge], notes:[{ tr, en }] }. Hata iki dilli firlar.
// realtime.js arazi verisini istemeden once de cagirir: gecersiz istek ag beklemeden doner.
// SPEC-v11 karar 1-3: op.advance === true ise plan alani da doner (temasa ilerleme; shared/advance.js planAdvance).
// ctx.advanceBlocked deniz engeline takilan ikonlardir (server/war-runner.js doldurur; istemci ctx veremez). advance
// alani yoksa ya da true degilse plan hic kurulmaz: donen nesne ve motor girdisi eskisiyle birebir aynidir.
export function battleSides(s, op, ctx = null) {
  warOf(s);
  const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string'))] : []);
  const idsA = ids(op.sideA);
  const idsB = ids(op.sideB);
  if (!idsA.length || !idsB.length) fail('Çatışmanın iki yanına da en az bir öğe seçin', 'Select at least one item for both sides of the battle');
  for (const list of [idsA, idsB]) if (list.length > BATTLE_SIDE_MAX) checkSide(list, s); // once sayi: ogeler aranmadan
  if (idsA.some((id) => idsB.includes(id))) fail('Aynı öğe iki yanda birden olamaz', 'The same item cannot be on both sides');
  const a = idsA.map((id) => battleItem(s, id));
  const b = idsB.map((id) => battleItem(s, id));
  checkSide(a, s);
  checkSide(b, s);
  const out = { a, b, notes: relationNotes(s, a, b, op), ...reserveOf(op, idsA, idsB), ...sortiesOf(s, op, [...a, ...b]), ...frontOf(s, op, a, b) };
  if (op.advance === true) out.plan = advancePlanOf(s, op, out, ctx);
  if (out.plan && op.landing === true) out.landing = true; // SPEC-v44 1.4: "Yeniden simüle et" secimi korusun
  return out;
}

// SPEC-v25 6.1: oge tavani; 40'tan cok ogede satir tavani da
function checkSide(items, s) {
  const problem = sideProblem(items, s.unitTypes);
  if (problem) fail(problem.tr, problem.en);
}

// SPEC-v25 6.4: cephe savasi { fronts?: { a?: komutanlik kimligi, b?: ... } }. Komutanlik var olmali ve o yandaki en az bir ogenin
// kendisi ya da herhangi bir kademeden ustu olmali. Donen { front } yalniz raporda saklanir (report.front; ad ve gruplar oturumun
// kendi durumundan, istekten degil); motor girdisine, basis'e ve rowsKey'e girmez: bag degismesi bekleyen raporu dusurmez.
// Gruplar: ogenin kendisi komutanliksa kendisi, degilse dogrudan bagli oldugu komutanlik; once secilen komutanlik ve alti (onden
// sirali), sonra oteki komutanliklar yandaki sirayla. Komutanligi olmayan oge gruba girmez.
function frontOf(s, op, a, b) {
  if (op.fronts === undefined || op.fronts === null) return {};
  const none = () => fail(LINK_TEXT.missing.tr, LINK_TEXT.missing.en);
  if (!isObj(op.fronts)) none();
  const front = {};
  let index = null;
  for (const [key, items] of [['a', a], ['b', b]]) {
    const id = op.fronts[key];
    if (id === undefined || id === null) continue;
    if (!index) index = commandIndex(s.items);
    const head = typeof id === 'string' ? index.byId.get(id) : null;
    if (!isCommand(head)) none();
    if (!items.some((it) => it.id === id || ancestorsOf(index, it.id).some((up) => up.id === id))) {
      fail('Komutanlığın bu yanda birliği yok', 'The command has no units on this side');
    }
    const groups = new Map([head, ...descendantsOf(index, id, { units: false })].map((x) => [x.id, []]));
    for (const it of items) {
      const own = isCommand(it) ? it : ancestorsOf(index, it.id)[0];
      if (!own) continue;
      if (!groups.has(own.id)) groups.set(own.id, []);
      groups.get(own.id).push(it.id);
    }
    const names = (x) => ({ name: clampStr(itemName(x), LIMITS.title), ...(itemNameEn(x) !== itemName(x) ? { nameEn: clampStr(itemNameEn(x), LIMITS.title) } : {}) });
    front[key] = {
      commandId: id, ...names(head), level: head.command.level, ...(head.command.levelText ? { levelText: head.command.levelText } : {}),
      groups: [...groups].filter(([, list]) => list.length).map(([gid, itemIds]) => ({ commandId: gid, ...names(index.byId.get(gid)), itemIds })),
    };
  }
  return Object.keys(front).length ? { front } : {};
}

// SPEC-v22: sorti secimi { sorties?: { [itemId]: { [gemiTuruId]: { [turId]: n } } } }. Her ucak gemisi icin hangi turden kac hava
// araci kalkar; verilmeyen tur hepsiyle kalkar, gemide olandan fazlasi reddedilir (shared/airwing.js checkSorties). Secim yoksa
// hicbir alan donmez, motor girdisi v21 ile ayni kalir. items: secimin ait olabilecegi ikonlar
function sortiesOf(s, op, items) {
  const res = checkSorties(op.sorties, items, s.unitTypes);
  if (res.error) fail(res.error.tr, res.error.en);
  return res.sorties ? { sorties: res.sorties } : {};
}

// Temasa ilerleme plani (SPEC-v11 karar 3): motor girdisindeki birimlerle ayni bicimden kurulur. Saf ve belirlenimci:
// isciye giden girdi ile handler'in yeniden kurdugu girdi ayni plani gorur (war-runner.js readyReport esitligi).
// Inceleme M-1: ihtiyat ikonu birimde reserve: true tasir (motor girdisindeki gibi); plan onu capa secmez.
function advancePlanOf(s, op, { a, b, reserveA, reserveB }, ctx) {
  const unit = (res) => (it) => engineUnit(it, liveRows(s, it), null, !!(res && res.has(it.id)));
  return planAdvance({
    sides: [
      { posture: postureOf(op.postureA, 'attack'), units: a.map(unit(reserveA)) },
      { posture: postureOf(op.postureB, 'defend'), units: b.map(unit(reserveB)) },
    ],
    unitTypes: s.unitTypes,
    blocked: ctx && isObj(ctx.advanceBlocked) ? ctx.advanceBlocked : null,
    // SPEC-v12 3.2: denizin cevresinden dolasan yollar (server/war-runner.js doldurur; istemci ctx veremez)
    routes: ctx && isObj(ctx.advanceRoutes) ? ctx.advanceRoutes : null,
    landings: op.landing === true ? ((ctx && ctx.advanceLandings) || {}) : null, // SPEC-v44 1.4 (server/war-runner.js doldurur)
  });
}

// SPEC-v44 1.4: cikan yan taarruzdaki yandir (ikisi de taarruzdaysa A). Doner: ikon o yanda mi
export function landingSide({ a, b }, op) {
  const ids = new Set((postureOf(op.postureA, 'attack') === 'attack' ? a : b).map((it) => it.id));
  return (id) => ids.has(id);
}

// Cikan birliklerin gecis yoluna yakin gemiler { itemId: { foe, own } }; cikarma yoksa bos
function landingShips(s, { a, b, plan }) {
  const out = {};
  const party = (list) => new Set(list.map((it) => it.factionId));
  const [pa, pb] = [party(a), party(b)];
  const inA = new Set(a.map((it) => it.id));
  for (const m of plan ? plan.moves : []) {
    if (m.landing !== true) continue;
    const own = inA.has(m.itemId) ? pa : pb;
    out[m.itemId] = shipsNear({
      items: s.items, unitTypes: s.unitTypes, relations: s.relations, factionId: s.items.find((it) => it.id === m.itemId).factionId, own, foe: own === pa ? pb : pa,
    }, m.from, m.to);
  }
  return out;
}

// Ihtiyat (SPEC-v8 2. asama): { reserveA?: [itemId], reserveB?: [itemId], reserveRound?: int }. Ihtiyat kendi yaninin listesinde
// olmali, her yanda en az bir ikon baslangicta catismaya girmeli; tur 2 ile catismanin tur sayisi arasinda, verilmezse 3 (tur
// sayisindan buyukse tur sayisi). Ihtiyat yoksa hicbir alan donmez, motor girdisi bugunkuyle ayni kalir
function reserveOf(op, idsA, idsB) {
  const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string'))] : []);
  const resA = ids(op.reserveA);
  const resB = ids(op.reserveB);
  if (!resA.length && !resB.length) return {};
  if (resA.some((id) => !idsA.includes(id)) || resB.some((id) => !idsB.includes(id))) {
    fail('İhtiyat seçilen öğe kendi kuvvetinde olmalı', 'A reserve item must be in its own force');
  }
  if (resA.length >= idsA.length || resB.length >= idsB.length) {
    fail('Her kuvvette en az bir ikon çatışmaya baştan girmeli', 'Each force needs at least one icon in the battle from the start');
  }
  const rounds = battleRounds(op);
  if (rounds < RESERVE_ROUND_MIN) fail('İhtiyat için çatışma en az 2 adım sürmeli', 'Reserves need a battle of at least 2 steps');
  const has = op.reserveRound !== undefined && op.reserveRound !== null && op.reserveRound !== '';
  const n = has ? Number(op.reserveRound) : Math.min(RESERVE_ROUND_DEFAULT, rounds);
  if (!Number.isInteger(n) || n < RESERVE_ROUND_MIN || n > rounds) {
    fail(`İhtiyatın gireceği adım 2 ile ${rounds} arasında olmalı`, `The reserve step must be between 2 and ${rounds}`);
  }
  return { reserveA: new Set(resA), reserveB: new Set(resB), reserveRound: n };
}

const RESERVE_ROUND_MIN = 2;
const RESERVE_ROUND_DEFAULT = 3;

function fightingItem(s, id) {
  const it = s.items.find((x) => x.id === id);
  if (!it) fail('Öğe bulunamadı', 'Item not found');
  const [name, nameEn] = [itemName(it), itemNameEn(it)];
  if (it.type !== 'marker') fail(`"${name}" bir ikon değil`, `"${nameEn}" is not an icon`);
  if (!s.factions.some((f) => f.id === it.factionId)) fail(`"${name}" öğesinin tarafı yok`, `"${nameEn}" has no party`);
  const types = new Set(s.unitTypes.map((u) => u.id));
  if (!(it.forces || []).some((x) => x.count > 0 && types.has(x.typeId))) fail(`"${name}" öğesinde birlik yok`, `"${nameEn}" has no units`);
  return it;
}

// SPEC-v36 4: tesis (ekonomisi olan ikon) savasan ikon degilse (tarafi ya da birligi yok) uzaktan vurusta yapi satiriyla hedef olur.
// Birligi ve tarafi olan tesis bugunku gibi savasan ikondur. Catismaya (battle:simulate) tesis taraf olarak girmez
// SPEC-v44 1.3: birliksiz yerlesim ikonu da ayni yoldan hedeftir
export function isStructureTarget(s, it) {
  if (!isFacility(it) && !isSettlement(it)) return false;
  const types = new Set(s.unitTypes.map((u) => u.id));
  return !(s.factions.some((f) => f.id === it.factionId) && (it.forces || []).some((x) => x.count > 0 && types.has(x.typeId)));
}

// SPEC-v36 4: catismanin yani savasan ikondur; birliksiz tesis nedeniyle reddedilir (uzaktan vurulabilir)
function battleItem(s, id) {
  const it = s.items.find((x) => x.id === id);
  if (it && isStructureTarget(s, it)) {
    const [name, nameEn] = [itemName(it), itemNameEn(it)];
    if (isSettlement(it)) fail(`"${name}" bir yerleşim: birliği olmadan çatışmaya girmez, uzaktan vurulabilir`, `"${nameEn}" is a settlement: without units it does not join a battle; it can be struck from afar`);
    fail(`"${name}" bir tesis: tesis çatışmaya girmez, uzaktan vurulabilir`, `"${nameEn}" is a facility: a facility does not join a battle; it can be struck from afar`);
  }
  return fightingItem(s, id);
}

// Uzaktan vurusun hedefi: savasan ikon ya da birliksiz tesis. Yok edilmis tesis ve denge facilityDamage 0 iken tesis hedef olamaz
function strikeTarget(s, id) {
  const it = s.items.find((x) => x.id === id);
  if (!it || !isStructureTarget(s, it)) return fightingItem(s, id);
  if (isSettlement(it)) return it; // kendisi hasar almaz: durumu ve tesis hasari ayari sorulmaz
  const [name, nameEn] = [itemName(it), itemNameEn(it)];
  if (it.status === 'destroyed') fail(`"${name}" tesisi zaten yok edilmiş`, `The facility "${nameEn}" is already destroyed`);
  if (!(balanceOf(s).facilityDamage > 0)) {
    fail('Denge ayarlarında tesis hasarı kapalı (0); tesis uzaktan vurulamaz', 'Facility damage is off in the balance settings (0); a facility cannot be struck');
  }
  return it;
}

// Tesisin bagli oldugu ulkenin adi (yalniz Kriz Masasinin raporundaki yan adi): devlet ogesinin basligi, ulke degisikligindeki ad,
// yoksa kod. Bagli ulkesi yoksa bos
function ownerLabelOf(s, owner) {
  if (typeof owner !== 'string' || !owner) return null;
  const state = s.items.find((x) => x.id === owner);
  if (state) return { factionName: itemName(state), factionNameEn: itemNameEn(state) };
  const ov = (isObj(s.countries) && s.countries[owner]) || {};
  return { factionName: ov.name || ov.nameEn || owner, factionNameEn: ov.nameEn || ov.name || owner };
}

// Dusman olmayan iki yan force olmadan reddedilir; force ile rapora not dusulur
function relationNotes(s, a, b, op) {
  const factions = new Map(s.factions.map((f) => [f.id, f]));
  const notes = [];
  const seen = new Set();
  for (const fa of new Set(a.map((it) => it.factionId))) {
    for (const fb of new Set(b.map((it) => it.factionId))) {
      if (!factions.has(fa) || !factions.has(fb)) continue; // SPEC-v36 4: tarafi olmayan tesis hedefi (strikeSides notu yazar)
      const key = relationKey(fa, fb);
      const rel = relationOf(s.relations, fa, fb);
      if (seen.has(key) || (fa !== fb && rel === 'hostile')) continue;
      seen.add(key);
      const [tr, en] = relationText(rel, factions.get(fa).name, factions.get(fb).name);
      if (op.force !== true) fail(`${tr} Çatışmayı yine de simüle etmek için zorlayın.`, `${en} Force the simulation to run it anyway.`);
      notes.push({ tr: `Zorlanarak simüle edildi: ${tr}`, en: `Simulated by force: ${en}` });
    }
  }
  return notes;
}

const approachOf = (op) => (op.approach === 'close' || op.approach === 'sead' ? op.approach : 'standoff');

// Uzaktan vurus istegini dogrular (SPEC-v5 7): { a:[vuranlar], b:[hedef], notes, plan }. battleSides ile ayni bicim: realtime.js
// arazi on adimi ikisini de kullanir.
export function strikeSides(s, op) {
  warOf(s);
  const ids = Array.isArray(op.shooters) ? [...new Set(op.shooters.filter((x) => typeof x === 'string'))] : [];
  if (!ids.length || typeof op.target !== 'string' || !op.target) fail('Vuracak birlik ve hedef seçin', 'Select the striking units and a target');
  if (ids.length > STRIKE_SHOOTERS_MAX) fail(`Bir vuruşta en fazla ${STRIKE_SHOOTERS_MAX} birlik olabilir`, `A strike can have at most ${STRIKE_SHOOTERS_MAX} units`);
  if (ids.includes(op.target)) fail('Bir öğe kendini vuramaz', 'An item cannot strike itself');
  const a = ids.map((id) => fightingItem(s, id));
  checkSide(a, s); // SPEC-v25 6.1
  const target = strikeTarget(s, op.target);
  const structure = isStructureTarget(s, target); // SPEC-v36 4
  const sidesOf = [...new Set(a.map((it) => it.factionId))];
  if (sidesOf.some((x) => sidesOf.some((y) => x !== y && relationOf(s.relations, x, y) === 'hostile'))) {
    fail('Birbirine düşman taraflar aynı vuruşta yer alamaz', 'Parties hostile to each other cannot strike together');
  }
  // SPEC-v22: sorti secimi plani da degistirir (gemiden kalkan hava araclarinin menzili); once butun ikonlarda dogrulanir, plandan
  // sonra yalniz vuranlarda ve karsilayanlarda olabilir
  const markers = s.items.filter((it) => it.type === 'marker');
  const { sorties = null } = sortiesOf(s, op, markers);
  const plan = strikePlan({
    items: markers, unitTypes: s.unitTypes, relations: s.relations, shooterIds: ids, targetId: op.target, approach: approachOf(op),
    balance: s.balance, // SPEC-v6 2: plan da motorla ayni uzakliklari kullanir
    ...(sorties ? { sorties } : {}),
  });
  // SPEC-v22 3: karsilayanin butun savas ucaklari 0 secilince ikon plandan duser (ucusu karsilamaz); secimi yine gecerlidir. Izin
  // verilen ikonlar secimsiz planin karsilayanlari ile vuranlardir
  if (op.sorties !== undefined && op.sorties !== null) {
    const open = strikePlan({ items: markers, unitTypes: s.unitTypes, relations: s.relations, shooterIds: ids, targetId: op.target, approach: approachOf(op), balance: s.balance });
    sortiesOf(s, op, [...plan.shooters, ...plan.defenders, ...open.defenders].map((x) => x.item));
  }
  for (const shooter of plan.shooters) {
    if (shooter.strikeRows.length) continue;
    const [name, nameEn] = [itemName(shooter.item), itemNameEn(shooter.item)];
    // SPEC-v46 O9
    if (shooter.seaOnly) fail(`"${name}" karadaki birliği vuramaz: denizaltı uzaktan yalnız gemiyi, birliksiz tesisi ve şehri vurur`, `"${nameEn}" cannot strike units on land: from afar a submarine only strikes ships, facilities without units and cities`);
    if (shooter.outOfRange) fail(`"${name}" hedefe menzil dışında`, `"${nameEn}" is out of range of the target`);
    fail(`"${name}" öğesinde uzaktan vurabilen birlik yok`, `"${nameEn}" has no units that can strike from afar`);
  }
  const notes = relationNotes(s, a, [target], op);
  if (structure && !s.factions.some((f) => f.id === target.factionId)) {
    notes.push(isSettlement(target)
      ? { tr: 'Yerleşimin tarafı yok; vuruş Kriz Masasının kararıyla yapıldı.', en: 'The settlement has no party; the strike was made on the Crisis Desk\'s decision.' }
      : { tr: 'Tesisin tarafı yok; vuruş Kriz Masasının kararıyla yapıldı.', en: 'The facility has no party; the strike was made on the Crisis Desk\'s decision.' });
  }
  return { a, b: [target], notes, plan, ...(sorties ? { sorties } : {}), ...(structure ? { structure: true } : {}) };
}

const postureOf = (v, fallback) => (POSTURES.some((x) => x.key === v) ? v : fallback);
// SPEC-v22: hava grubu tanimli satir embarked tasir (sel: ikonun sorti secimi, shared/airwing.js withSorties). Alan yoksa satir
// eskisiyle bayt bayt ayni { typeId, count }
const liveRows = (s, it, sel = null) => {
  const types = new Set(s.unitTypes.map((u) => u.id));
  const rows = (it.forces || []).filter((x) => x.count > 0 && types.has(x.typeId))
    .map((x) => (Array.isArray(x.embarked) ? { typeId: x.typeId, count: x.count, embarked: x.embarked } : { typeId: x.typeId, count: x.count }));
  return rows.some((x) => x.embarked) ? withSorties(rows, sel) : rows;
};

const moraleOf = (it, drain) => {
  const siege = siegeState(it, drain);
  return siege && siege.morale < 100 ? { morale: siege.morale } : {};
};

// Motor girdisi (SPEC-v5 3). Faction adlari rapor metinleri icindir. SPEC-v6 2: tahkimat, cephane, ikmal ve deneyim
// yalniz varsayilan disindaysa eklenir (motor eksik alani varsayilan sayar; eski girdi birebir ayni kalir).
// drain (SPEC-v44 1.5): denge siegeDrain; kusatmada eriyen moral yalniz 100'un altindayken eklenir
const engineUnit = (it, lines, role = null, reserve = false, drain = 0) => ({
  itemId: it.id,
  title: itemName(it),
  ...(itemNameEn(it) !== itemName(it) ? { titleEn: itemNameEn(it) } : {}), // SPEC-v48 A2
  factionId: it.factionId,
  lat: it.geometry.coordinates[1],
  lng: it.geometry.coordinates[0],
  lines,
  ...(role ? { role } : {}),
  ...(FORT_SET.has(it.fort) ? { fort: it.fort } : {}),
  ...(Number.isFinite(it.ammo) && it.ammo < 100 ? { ammo: it.ammo } : {}),
  ...(it.cutOff === true ? { cutOff: true } : {}),
  ...(it.veterancy > 0 ? { veterancy: it.veterancy } : {}),
  ...(it.shaken === true ? { shaken: true } : {}), // SPEC-v8 2
  ...moraleOf(it, drain),
  ...(reserve ? { reserve: true } : {}), // SPEC-v8 2. asama: catismaya sonradan girer
});

// Oturumun savas kosullari ve denge ayarlari (SPEC-v6 2): her motor girdisine eklenir
export const conditionsOf = (s) => normalizeConditions(s.settings && s.settings.conditions);
// SPEC-v46 SA-18: yalniz bu catismanin saati ve havasi ({ time, weather }); verilmezse komiteninki. Secim raporda kalir (ownConditions)
const ownConditions = (op) => (isObj(op.conditions) ? { ownConditions: true } : {});
const battleConditions = (s, op) => (isObj(op.conditions) ? normalizeConditions(op.conditions) : conditionsOf(s));
export const balanceOf = (s) => normalizeBalance(s.balance);

const engineSeed = (op) => {
  const seed = Number(op.seed);
  return Number.isFinite(seed) ? Math.abs(Math.trunc(seed)) % 2147483648 : Math.floor(Math.random() * 2147483648);
};

export function strikeInput(s, op, { b, plan, structure = false }, ctx) {
  const salvos = Number(op.salvos);
  // SPEC-v36 4: birliksiz tesis (SPEC-v44 1.3: ya da yerlesim) hedefi sentetik yapi satiriyla girer; tur yalniz bu girdide gecer. Yan adi bagli oldugu ulke
  const owner = structure ? ownerLabelOf(s, b[0].economy && b[0].economy.owner) : null;
  const drain = balanceOf(s).siegeDrain;
  const target = structure
    ? { ...engineUnit(b[0], [structureLine(b[0])]), ...(owner || {}) }
    : engineUnit(b[0], liveRows(s, b[0]), null, false, drain);
  return {
    mode: 'strike',
    approach: approachOf(op),
    sides: [
      { key: 'A', posture: 'attack', units: [
        ...plan.shooters.map((x) => engineUnit(x.item, x.rows, null, false, drain)),
        ...plan.observers.map((x) => engineUnit(x.item, x.rows, 'observer', false, drain)),
      ] },
      { key: 'B', posture: postureOf(op.posture, 'defend'), units: [
        target,
        ...plan.defenders.map((x) => engineUnit(x.item, x.rows, 'screen', false, drain)),
      ] },
    ],
    unitTypes: structure ? [...s.unitTypes.map(withTypeName), structureType(b[0])] : mapSame(s.unitTypes, withTypeName),
    factions: s.factions,
    terrain: isObj(ctx.terrain) ? ctx.terrain : {},
    rounds: Number.isFinite(salvos) ? Math.max(1, Math.min(STRIKE_SALVOS_MAX, Math.round(salvos))) : STRIKE_SALVOS_DEFAULT,
    seed: engineSeed(op),
    conditions: battleConditions(s, op),
    balance: balanceOf(s),
  };
}

// Catismanin tur sayisi: battleInput ve ihtiyat dogrulamasi ayni kurali kullanir
function battleRounds(op) {
  const rounds = Number(op.rounds);
  return Number.isFinite(rounds) ? Math.max(1, Math.min(BATTLE_ROUNDS_MAX, Math.round(rounds))) : BATTLE_ROUNDS_DEFAULT;
}

export function battleInput(s, op, { a, b, reserveA, reserveB, reserveRound, plan, sorties = null }, ctx) {
  const landed = landingShips(s, { a, b, plan });
  // SPEC-v11: plan varsa ilerleyen ikon motora planlanan noktadan verilir (motor degismez). Plan yoksa birim aynen kalir
  const placed = (u) => {
    const p = plan ? plan.positions.get(u.itemId) : null;
    return p && (p.lat !== u.lat || p.lng !== u.lng) ? { ...u, lat: p.lat, lng: p.lng, ...(landed[u.itemId] ? { landing: landed[u.itemId] } : {}) } : u;
  };
  const drain = balanceOf(s).siegeDrain;
  const unit = (res) => (it) => placed(engineUnit(it, liveRows(s, it, sorties && sorties[it.id]), null, !!(res && res.has(it.id)), drain));
  return {
    sides: [
      { key: 'A', posture: postureOf(op.postureA, 'attack'), units: a.map(unit(reserveA)) },
      { key: 'B', posture: postureOf(op.postureB, 'defend'), units: b.map(unit(reserveB)) },
    ],
    unitTypes: mapSame(s.unitTypes, withTypeName), // SPEC-v48 A2
    factions: s.factions,
    terrain: isObj(ctx.terrain) ? ctx.terrain : {},
    rounds: battleRounds(op),
    ...(reserveRound ? { reserveRound } : {}), // SPEC-v8 2. asama: yalniz ihtiyat varken
    // Inceleme A-6: motor hicbir kurali bununla degistirmez; yalniz "Menzil disi" notu zaten isaretli kutuyu onermez
    ...(plan ? { advance: true } : {}),
    seed: engineSeed(op),
    conditions: battleConditions(s, op),
    balance: balanceOf(s),
  };
}

// { sideA, sideB, postureA, postureB, rounds, seed?, force?, fronts? }. Motor ve arazi verisi ctx'ten gelir (realtime.js on adimi;
// istemci ctx veremez): ctx.simulate = simulateBattle, ctx.terrain = { "<ogeA>|<ogeB>": pairTerrain }.
// basis: raporun dayandigi konum ve sayilar; battle:apply bunlar degistiyse reddeder.
// SPEC-v11: { ..., advance?: true } temasa ilerleme. basis ikonlarin ESKI (haritadaki) konumunu tutar: battle:apply "rapordan
// sonra tasindi mi" diye ona bakar; yeni konumlar report.moves icindedir.
H['battle:simulate'] = { admin: true, fn(s, P, op, r, ctx) {
  const sides = battleSides(s, op, ctx);
  const input = battleInput(s, op, sides, ctx);
  const home = new Map([...sides.a, ...sides.b].map((it) => [it.id, it.geometry.coordinates]));
  const basis = input.sides.flatMap((x) => x.units).map((u) => ({ itemId: u.itemId, lat: home.get(u.itemId)[1], lng: home.get(u.itemId)[0], lines: u.lines }));
  // SPEC-v22 3: sorti secimi rapora yazilir ("Yeniden simule et" ayni secimle kosar); secim yoksa alan yok
  storeReport(s, r, sides, input, basis, ctx, { ...ownConditions(op), ...advanceFields(s, sides, input, ctx), ...(sides.sorties ? { sorties: sides.sorties } : {}), ...(sides.front ? { front: sides.front } : {}),
    ...(ctx.retreat ? { retreat: ctx.retreat } : {}) }); // SPEC-v44 1.2 (server/war-runner.js hesaplar)
} };

// SPEC-v11 karar 2-3: raporun ilerleme alanlari ve sunucu notlari. Plan yoksa (advance istenmedi) bos nesne: rapor
// eskisiyle ayni kalir. moves: [{ itemId, from: [lng, lat], to: [lng, lat], km, targetId, gapKm }];
// stayed: [{ itemId, reason: shared/advance.js STAY_REASONS'tan biri, km?, targetId?, waterKm?, approx? }].
// headNotes: storeReport iliski notlarinin ardina, motor notlarinin onune yazar (rapor alani degildir).
// Inceleme GV-2: yuruyen ikonu gorup hedefini goremeyen taraf varsa ilk not gorunurluk uyarisidir (warn): ikonun yeni
// yeri gizli hedefin konumunu ele verir, Kriz Masasi oynatmadan ve uygulamadan once bilmeli.
function advanceFields(s, sides, input, ctx) {
  const book = nameBook();
  const titles = new Map([...sides.a, ...sides.b].map((it) => [it.id, book.mark(itemName(it), itemNameEn(it))]));
  // Analiz S-6: deniz motor kuralini degistirmez; arazi kaydi su tasiyorsa rapor bunu soyler
  // SPEC-v12 3.3: "Deniz dogrudan atesi keser" aciksa motor suyu engel sayar ve kendi notunu yazar; bu notlar yazilmaz
  // SPEC-v27 2.7: prepare motor iscideyken ayni girdiyle hesapladiysa (ctx.seaReady, ayni arazi nesnesi) o notlar kullanilir. Taze
  // girdi hazirlanan girdiden farkliysa storeReport'taki readyReport op'u reddeder; op basariliysa girdi ve notlar aynidir
  const ready = isObj(ctx.seaReady) && isObj(input.terrain) && ctx.seaReady.terrain === input.terrain && Array.isArray(ctx.seaReady.notes) ? ctx.seaReady.notes : null;
  const sea = ready || seaNotes({ sides: input.sides, unitTypes: input.unitTypes, terrain: input.terrain, balance: input.balance });
  const plan = sides.plan;
  if (!plan) return sea.length ? { headNotes: sea } : {};
  const pair = (p) => [p.lng, p.lat];
  // SPEC-v12: via dolasma yolunun ara noktalari ([[lng, lat], ...]), follow cepheyi izleyen destek ikonu
  const moves = plan.moves.map((m) => ({
    itemId: m.itemId, from: pair(m.from), to: pair(m.to), km: m.km, targetId: m.targetId, gapKm: m.gapKm,
    ...(Array.isArray(m.via) && m.via.length ? { via: m.via.map(pair) } : {}), ...(m.follow === true ? { follow: true } : {}),
    ...(m.landing === true ? { landing: true, waterKm: m.waterKm } : {}), // SPEC-v44 1.4
  }));
  const ships = new Map(input.sides.flatMap((x) => x.units).filter((u) => u.landing).map((u) => [u.itemId, u.landing]));
  const landed = plan.moves.filter((m) => m.landing === true).map((m) => ({ name: titles.get(m.itemId), seaKm: m.waterKm || 0, ...ships.get(m.itemId) }));
  const exposed = advanceExposure(plan.moves, { items: s.items, layers: s.layers, profiles: s.profiles });
  const partyName = (id, lang) => {
    const p = s.profiles.find((x) => x.id === id);
    if (!p) return id;
    return (lang === 'en' ? (p.displayNameEn || p.displayName) : (p.displayName || p.displayNameEn)) || p.username || id;
  };
  return {
    advance: true,
    ...(sides.landing ? { landing: true } : {}),
    ...(moves.length ? { moves } : {}),
    ...(plan.stayed.length ? { stayed: plan.stayed.map((x) => ({ ...x })) } : {}),
    headNotes: [...book.open([
      ...exposureNotes(exposed, (id) => titles.get(id), partyName),
      ...advanceNotes(plan, (id) => titles.get(id), { approx: ctx.advanceApprox === true, landing: sides.landing === true }), ...landingNotes(landed),
    ]), ...sea],
  };
}

// { shooters, target, posture, salvos, approach, seed?, force? }. Rapor battle:simulate raporu gibi saklanir ve battle:apply ile uygulanir.
// basis vuranlarin ve hedefin butun satirlaridir: yalniz vuran satirlar motora gitse de ikon degistiyse rapor uygulanmaz.
H['battle:strike'] = { admin: true, fn(s, P, op, r, ctx) {
  const sides = strikeSides(s, op);
  const input = strikeInput(s, op, sides, ctx);
  // Onleme ucaklari da kayip verebilir: onlarin ikonu da raporun dayanagidir
  const fighters = sides.plan.defenders.filter((x) => x.fighters).map((x) => x.item);
  const basis = [...sides.a, ...sides.b, ...fighters].map((it) => engineUnit(it, liveRows(s, it))).map((u) => ({ itemId: u.itemId, lat: u.lat, lng: u.lng, lines: u.lines }));
  storeReport(s, r, sides, input, basis, ctx, {
    strike: {
      shooters: sides.a.map((it) => it.id), target: sides.b[0].id, posture: input.sides[1].posture, salvos: input.rounds, approach: input.approach,
      ...(sides.sorties ? { sorties: sides.sorties } : {}), // SPEC-v22 3: "Yeniden simule et" ayni secimle
    },
    ...ownConditions(op),
  });
} };

function storeReport(s, r, sides, input, basis, ctx, extra = {}) {
  if (typeof ctx.simulate !== 'function') fail('Savaş motoru kullanılamıyor', 'The combat engine is not available');
  // SPEC-v27 2.7: prepare ayni ham raporu temizlediyse (ctx.normalized, readyReport'un ilk cagrida verdigi nesne) o kopya kullanilir
  const raw = ctx.simulate(input);
  const report = isObj(ctx.normalized) && ctx.normalized.raw === raw && raw !== undefined ? ctx.normalized.report : normalizeBattle(raw);
  if (!report) fail('Savaş motoru geçerli bir rapor üretmedi', 'The combat engine did not produce a valid report');
  const { headNotes = [], ...fields } = extra; // SPEC-v11: sunucunun ilerleme ve deniz notlari (advanceFields)
  const { front = null, ...plain } = fields;
  Object.assign(report, plain);
  report.id = uniqueIdIn(new Set(s.battles.map((b) => b.id)), report.id, 'b');
  report.createdAt = report.createdAt || Date.now();
  report.applied = false;
  report.notes = [...sides.notes, ...headNotes, ...report.notes];
  report.basis = basis;
  // SPEC-v15 4 (bilanco): simulasyon anindaki birim tarafi, yalniz basis ikonlari icin; alan yalniz doluyken yazilir
  {
    const fid = new Map(input.sides.flatMap((x) => x.units).map((u) => [u.itemId, u.factionId]));
    const stamped = basis.filter((b) => typeof fid.get(b.itemId) === 'string' && fid.get(b.itemId)).map((b) => [b.itemId, fid.get(b.itemId)]);
    if (stamped.length) report.unitFactions = Object.fromEntries(stamped);
  }
  Object.assign(report, civilOf(s, report, input, ctx, sides));
  // SPEC-v36 4: tesis hasari (dogrudan hedef ve yan hasar); denge facilityDamage 0 iken ya da hasar yoksa alan yazilmaz
  const facilities = facilitiesOf(s, report, input, sides);
  if (facilities.length) report.facilities = facilities;
  if (front) report.front = front; // SPEC-v25 6.4: haber metni kurulduktan sonra (bulten komutanlik adi tasimaz)
  // Simulasyon anindaki oyun tarihi (rapor ozeti ve bulten ayni tarihi gosterir)
  if (s.settings && normalizeGameDate(s.settings.gameDate)) report.gameDate = s.settings.gameDate;
  // SPEC-v13 M-4: sinir asilinca once uygulanmamis en eski raporlar atilir (uygulanmis raporun kayiplari geri alinabilsin,
  // tur karsilastirmasi onu bulsun); hepsi uygulanmissa en eskisi. Yeni rapor atilmaz
  // SPEC-v44 1.6: dusen uygulanmis raporun yerinde kayip toplami kalir (reportTotal); toplamlar siniri doldurmaz
  const whole = [...s.battles, report];
  const pool = whole.filter((b) => !b.total);
  const over = Math.max(0, pool.length - LIMITS.battles);
  // v13 duzeltme RS-2: son BATTLE_RECENT_KEPT rapor (Kriz Masasinin uzerinde calistigi, oynatilan ya da sirada
  // bekleyen) ilk turda atilmaz; once eski uygulanmamis, sonra uygulanmis en eski, en son (hepsi yeni ve
  // uygulanmamissa) en eski.
  const recent = new Set(pool.slice(-BATTLE_RECENT_KEPT));
  const free = (b) => b !== report;
  const drop = new Set();
  for (const b of pool) if (drop.size < over && free(b) && !b.applied && !recent.has(b)) drop.add(b);
  for (const b of pool) if (drop.size < over && free(b) && b.applied) drop.add(b);
  for (const b of pool) if (drop.size < over && free(b)) drop.add(b);
  const dropped = pool.filter((b) => drop.has(b));
  const tallyOpts = { factions: s.factions, itemFactions: new Map(s.items.map((it) => [it.id, it.factionId])) };
  const next = whole.filter((b) => !drop.has(b) || b.applied).map((b) => (drop.has(b) ? reportTotal(b, tallyOpts) : b));
  const within = keptReports(next);
  for (const b of next) if (!within.has(b)) dropped.push(b);
  const all = next.filter((b) => within.has(b));
  s.battles = all.map((b, i) => {
    if (i >= all.length - BATTLE_REPLAYS_KEPT || !b.replay) return b;
    const { replay, ...rest } = b;
    return rest;
  });
  for (const b of dropped) r.changed.battles.add(b.id);
  r.changed.battles.add(report.id);
  r.target = report.id;
  // SPEC-v36 4: tarafi olmayan tesis hedefi kendi adiyla
  const names = (list, nameOf) => [...new Set(list.map((it) => {
    const f = s.factions.find((x) => x.id === it.factionId);
    return f ? f.name : nameOf(it);
  }))].join(', ');
  setTitle(r, ...[itemName, itemNameEn].map((of) => `${names(sides.a, of)} / ${names(sides.b, of)}`));
  r.data = { battle: report };
}

// Sivil kayip ve haber bulteni (SPEC-v6 2 ve 3). shared/civil.js ve yerlesim listesi ctx.civil'de gelir
// ({ civilianEstimate, newsText, places }; realtime.js yukler, istemci veremez). Modul yoksa ya da hata verirse rapor
// sivil kayipsiz ve bultensiz saklanir: catisma yine sonuclanir.
// terrainUrban: { <ogeId>: true } kentsel arazideki ogeler (realtime arazi on adiminin urbanA/urbanB bilgisi).
// terrainWater: { <ogeId>: true } suda duran ogeler (waterA/waterB); denizdeki hedef sivil kayip yazmaz.
// Her satirin `by` alani vuran yanin anahtaridir (report.sides[].key): bulten kaybi dogru yana yazar.
// Arazi kaydindan kentsel ve suda duran ogeler: { terrain, terrainUrban, terrainWater }. Saf.
// SPEC-v26 4.5: anahtar yalniz kayitta kentsel ya da su isareti varken bolunur (120 x 120'de 14.400 kayit); sonuc ayni
// SPEC-v27 2.7: server/war-runner.js prepare'i motor iscideyken bir kez hesaplar (ctx.terrainMarks); civilOf ayni arazi nesnesi
// icin yeniden hesaplamaz (kiyi cephesinde kayitlarin yarisi su isareti tasir)
export function terrainMarks(terrain) {
  const terrainUrban = {};
  const terrainWater = {};
  const src = isObj(terrain) ? terrain : {};
  for (const key of Object.keys(src)) {
    const rec = src[key];
    if (!isObj(rec) || !(rec.urbanA === true || rec.urbanB === true || rec.waterA === true || rec.waterB === true)) continue;
    const [x, y] = key.split('|');
    if (rec.urbanA === true) terrainUrban[x] = true;
    if (rec.urbanB === true) terrainUrban[y] = true;
    if (rec.waterA === true) terrainWater[x] = true;
    if (rec.waterB === true) terrainWater[y] = true;
  }
  return { terrain, terrainUrban, terrainWater };
}

// SPEC-v36 4: bulten taslagi delegeye gidebilir. Uzaktan vurusun hedefi herkese acik olmayan bir tesisse (katmani ya da kendi
// gorunurlugu public degil; birliksiz ya da garnizonlu) bultende adi "bir tesis" / "a facility" olur; rapor penceresi (yalniz Kriz
// Masasi) adi gosterir. Duzeltme 1B-2: ad yalniz motorun hedef basligini yazdigi kaliplarda degisir (shared/combat.js vurus ozeti),
// duz alt dize degistirme yok: saldiranin adi ve oteki sozcukler korunur. Hedef yanin etiketi adin kendisiyse (tarafi ve sahibi
// olmayan tesis) o da gizlenir; saldiran yanin etiketine dokunulmaz. Gizli tesis yoksa null
function hiddenFacilityName(s, report, sides) {
  const it = report && report.mode === 'strike' && sides && Array.isArray(sides.b) && sides.b.length === 1 ? sides.b[0] : null;
  if (!isFacility(it) && !(sides.structure && isSettlement(it))) return null;
  const layer = s.layers.find((l) => l.id === it.layerId) || null;
  if (effectiveVisibility(it, layer).mode === 'public') return null;
  return itemName(it) ? { tr: itemName(it), en: itemNameEn(it) } : null;
}
// SPEC-v44 1.7: kendiliginden adli hedefin taraf adi ve numarasi da bultene girmez
function newsMask(s, report, sides) {
  const it = report && report.mode === 'strike' && sides && Array.isArray(sides.b) && sides.b.length === 1 ? sides.b[0] : null;
  const hidden = hiddenFacilityName(s, report, sides);
  if (hidden) return { name: hidden.tr, nameEn: hidden.en, word: isSettlement(it) ? ['bir yerleşim', 'a settlement'] : ['bir tesis', 'a facility'] };
  const open = coverTitle(it);
  return open ? { name: itemName(it), nameEn: itemNameEn(it), word: [open, coverTitleEn(it) || open] } : null;
}
const reEscape = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const HIDE_TR = (name) => new RegExp(`(^|: |, )${reEscape(name)}(?= hedefin)`, 'g');
const HIDE_EN = (name) => new RegExp(`(reached |hits on |happen: |attack on |strike on |attacked |struck )${reEscape(name)}(?=[ .:]|$)`, 'g');
// Tek dilin raporu: lang 'tr' ise TR ozeti ve etiket Turkce, 'en' ise Ingilizce gizlenir (newsText etiketi iki dilde ayni kullanir)
function newsReportOf(report, { name, nameEn, word: [tr, en] }, lang) {
  const word = lang === 'en' ? en : tr;
  const sum = isObj(report.summary) ? report.summary : {};
  const swap = (text, re) => (typeof text === 'string' ? text.replace(re, (m, pre) => `${pre}${word}`) : text);
  const sidesOut = Array.isArray(report.sides) ? report.sides.map((x, i) => (i === 1 && isObj(x) && x.label === name ? { ...x, label: word, labelEn: undefined } : x)) : report.sides;
  return { ...report, sides: sidesOut, summary: { ...sum, text: swap(sum.text, HIDE_TR(name)), textEn: swap(sum.textEn, HIDE_EN(nameEn)) } };
}

// SPEC-v36 4: raporun tesis hasari listesi (shared/facility-damage.js; saf). Dogrudan hedef yan hasar almaz. Hata raporu durdurmaz:
// rapor tesis hasarsiz saklanir
function facilitiesOf(s, report, input, sides) {
  try {
    return facilityDamage({
      report, items: s.items.filter((it) => it.type === 'marker'), balance: input.balance, unitTypes: s.unitTypes,
      exclude: sides && sides.structure ? [sides.b[0].id] : null,
    });
  } catch (e) {
    console.warn(`[savas] tesis hasarı hesaplanamadı: ${e && e.message}`);
    return [];
  }
}

// SPEC-v44 1.3: 30 km icinde bilinen yerlesim yoksa kayip uzaktaki bir sehrin degil ikonun adiyla yazilir; ikon herkese acik degilse adsiz
function townName(it, places, hidden) {
  const [lng, lat] = it.geometry.coordinates;
  const near = placeNear({ lat, lng }, places);
  if (near && near.factor > 0) return {};
  return hidden ? { place: '', placeEn: '' } : { place: clampStr(it.title || it.titleEn, LIMITS.name), placeEn: clampStr(it.titleEn || it.title, LIMITS.name) };
}

// SPEC-v44 2.3: haberde yazilacak yerlesim, savunanin (yoksa iki yanin) ikonlarindan. Yalniz yeri herkese acik ikondan okunur; hicbiri acik
// degilse open false: ad metne girmez, Kriz Masasi rapordaki dugmeyle kendisi ekler (news.near). Yerlesim yoksa null
function newsPlace(s, report, sides, civil) {
  if (typeof civil.nearestPlace !== 'function' || !Array.isArray(civil.places)) return null;
  const held = report.mode === 'strike' ? (report.sides || []).slice(1, 2) : (report.sides || []).filter((x) => x && x.posture !== 'attack');
  const ids = new Set((held.length === 1 ? held : report.sides || []).flatMap((x) => (x && Array.isArray(x.units) ? x.units : []).map((u) => u && u.itemId)));
  const items = (report.mode === 'strike' && sides && Array.isArray(sides.b) ? sides.b : s.items.filter((it) => ids.has(it.id))).filter((it) => it.geometry && it.geometry.type === 'Point');
  const layers = new Map(s.layers.map((l) => [l.id, l]));
  const open = items.filter((it) => effectiveVisibility(it, layers.get(it.layerId) || null).mode === 'public');
  const near = civil.nearestPlace((open.length ? open : items).map((it) => ({ lat: it.geometry.coordinates[1], lng: it.geometry.coordinates[0] })), civil.places);
  return near ? { tr: clampStr(near.place.nameTr || near.place.name, LIMITS.name), en: clampStr(near.place.name, LIMITS.name), open: open.length > 0 } : null;
}

// Yan adi iki dilliyse (tarafi olmayan hedef) Ingilizce bultenin raporu
const englishLabels = (report) => (Array.isArray(report.sides) && report.sides.some((x) => x && x.labelEn)
  ? { ...report, sides: report.sides.map((x) => (x && x.labelEn ? { ...x, label: x.labelEn } : x)) } : null);
const mergeNews = (tr, en) => (isObj(tr) && isObj(en) ? { tr: tr.tr, en: en.en } : tr);

function civilOf(s, report, input, ctx, sides = null) {
  const out = { civilians: [], news: null };
  const civil = ctx.civil;
  if (!civil || typeof civil.civilianEstimate !== 'function') return out;
  const marks = isObj(ctx.terrainMarks) && isObj(input.terrain) && ctx.terrainMarks.terrain === input.terrain
    && isObj(ctx.terrainMarks.terrainUrban) && isObj(ctx.terrainMarks.terrainWater) ? ctx.terrainMarks : terrainMarks(input.terrain);
  const { terrainWater } = marks;
  // SPEC-v44 1.3: vurulan yerlesim ikonu haritadaki yerlesim listesinde olmasa da (kurgusal sehir) kentsel dokudur
  const town = sides && sides.structure && isSettlement(sides.b[0]) ? sides.b[0].id : '';
  const terrainUrban = town ? { ...marks.terrainUrban, [town]: true } : marks.terrainUrban;
  const byId = new Map(s.items.map((it) => [it.id, it]));
  try {
    const list = civil.civilianEstimate({
      report,
      items: s.items.filter((it) => it.type === 'marker'),
      places: Array.isArray(civil.places) ? civil.places : [],
      balance: input.balance,
      terrainUrban,
      terrainWater,
      unitTypes: s.unitTypes,
    });
    out.civilians = (Array.isArray(list) ? list : []).filter((x) => isObj(x) && typeof x.itemId === 'string' && Number(x.casualties) > 0)
      .slice(0, CIVIL_ROWS_MAX).map((x) => ({
        itemId: x.itemId.slice(0, 64),
        place: clampStr(x.place, LIMITS.name),
        placeEn: clampStr(x.placeEn ?? x.place, LIMITS.name),
        ...(x.itemId === town ? townName(byId.get(town), civil.places, hiddenFacilityName(s, report, sides)) : {}),
        casualties: Math.round(Number(x.casualties)),
        ...(typeof x.by === 'string' && x.by ? { by: x.by.slice(0, 32) } : {}),
        ...placeAt(byId.get(x.itemId), Array.isArray(civil.places) ? civil.places : []), // SPEC-v41 2.1: kaybin dusecegi ulke
      }));
    if (typeof civil.newsText === 'function') {
      const hidden = newsMask(s, report, sides);
      const said = out.civilians.some((c) => c.place || c.placeEn); // sivil kaybin yeri zaten yaziyor; savunan gizliyse rapor masayi uyarir
      const near = newsPlace(s, report, sides, civil);
      const newsOf = (rep) => civil.newsText({ report: rep, civilians: out.civilians, gameDate: (s.settings && s.settings.gameDate) || null, place: near && near.open && !said ? near : null,
        spare: near && !near.open && !said ? Math.max(near.tr.length, near.en.length) + 25 : 0 }); // rapordaki "Yeri ekle" cumlesinin payi
      const en = englishLabels(report);
      const news = hidden ? mergeNews(newsOf(newsReportOf(report, hidden, 'tr')), newsOf(englishLabels(newsReportOf(report, hidden, 'en')) || newsReportOf(report, hidden, 'en')))
        : en ? mergeNews(newsOf(report), newsOf(en)) : newsOf(report);
      if (isObj(news) && (typeof news.tr === 'string' || typeof news.en === 'string')) {
        out.news = { tr: clampStr(news.tr ?? news.en, LIMITS.notes), en: clampStr(news.en ?? news.tr, LIMITS.notes), ...(near && !near.open ? { near: { tr: near.tr, en: near.en, ...(said ? { said } : {}) } } : {}) };
      }
    }
  } catch (e) {
    console.warn(`[savas] sivil kayıp hesaplanamadı: ${e && e.message}`);
  }
  return out;
}

// SPEC-v22: hava grubu tanimli satirda gemideki hava araclari da anahtara girer (sorti secimi girmez); alan yoksa eski anahtar
const wingKey = (list) => stableJson(list.filter((e) => e && e.count > 0).map((e) => [e.typeId, e.count]).sort((x, y) => (x[0] < y[0] ? -1 : 1)));
const rowsKey = (rows) => stableJson(rows.filter((x) => x.count > 0).map((x) => (Array.isArray(x.embarked) ? [x.typeId, x.count, wingKey(x.embarked)] : [x.typeId, x.count]))
  .sort((x, y) => (x[0] < y[0] ? -1 : 1)));

// SPEC-v21: raporda harcanan kamikaze muhimmati (line.spent): { itemId -> sayi }. Harcama kayip degildir; ikonun hasarli ya da yok
// edilmis sayilmasinda hesaba girmez. Alani tasimayan eski rapor bos doner
function spentCounts(report) {
  const out = new Map();
  for (const side of report.sides) {
    for (const unit of Array.isArray(side && side.units) ? side.units : []) {
      for (const line of Array.isArray(unit && unit.lines) ? unit.lines : []) {
        if (isStructureLine(line)) continue; // SPEC-v36 4
        const n = Math.floor(Number(line && line.spent));
        if (n > 0) out.set(unit.itemId, (out.get(unit.itemId) || 0) + n);
      }
    }
  }
  return out;
}

// Raporun kalan sayilarini ogelere yazar: { itemId -> { typeId -> after } }
function afterCounts(report) {
  const out = new Map();
  for (const side of report.sides) {
    for (const unit of Array.isArray(side && side.units) ? side.units : []) {
      if (!out.has(unit.itemId)) out.set(unit.itemId, new Map());
      for (const line of Array.isArray(unit.lines) ? unit.lines : []) {
        if (isStructureLine(line)) continue; // SPEC-v36 4: yapi birlik degil
        if (Number.isFinite(line.after)) out.get(unit.itemId).set(line.typeId, line.after);
      }
    }
  }
  return out;
}

// SPEC-v6 3: raporun ikon basina ek sonuclari: { itemId -> { ammoAfter?, ammoBefore?, veteranGain, damaged: Map(typeId -> n) } }.
// SPEC-v8 2: withdrew (yani kirildi, cekildi) ve recovered (sarsilmis ikon yani kirilmadan catisti)
function unitExtras(report) {
  const out = new Map();
  // Gece dogrulamasi O-1 karari: uzaktan vurus sarsilmisligi degistirmez. Karardan once uretilmis, henuz uygulanmamis vurus
  // raporu recovered tasiyabilir; uygulamada yok sayilir
  const strike = report.mode === 'strike';
  for (const side of Array.isArray(report.sides) ? report.sides : []) {
    for (const unit of Array.isArray(side && side.units) ? side.units : []) {
      if (!isObj(unit) || typeof unit.itemId !== 'string') continue;
      const ex = out.get(unit.itemId) || {
        ammoAfter: null, ammoBefore: null, veteranGain: false, withdrew: false, recovered: false, damaged: new Map(), wounded: new Map(),
      };
      if (Number.isFinite(unit.ammoAfter)) ex.ammoAfter = Math.max(0, Math.min(100, unit.ammoAfter));
      if (Number.isFinite(unit.ammoBefore)) ex.ammoBefore = Math.max(0, Math.min(100, unit.ammoBefore));
      if (unit.veteranGain === true) ex.veteranGain = true;
      if (unit.withdrew === true && !strike) ex.withdrew = true;
      if (unit.recovered === true && !strike) ex.recovered = true;
      for (const line of Array.isArray(unit.lines) ? unit.lines : []) {
        if (isStructureLine(line)) continue; // SPEC-v36 4: yapinin onarimi ve yaralisi yok
        // SPEC-v9 1.4: satirin yaralilari (kayip turleri, SPEC-v8 2. asama); kayiptan buyuk olamaz
        const w = Math.floor(Number(line && line.wounded));
        if (w > 0 && typeof line.typeId === 'string') {
          const lostW = Number.isFinite(line.lost) ? Math.max(0, Math.floor(line.lost)) : w;
          ex.wounded.set(line.typeId, (ex.wounded.get(line.typeId) || 0) + Math.min(w, lostW));
        }
        const n = Math.floor(Number(line && line.damaged));
        if (!(n > 0) || typeof line.typeId !== 'string') continue;
        // onarilabilir kisim kayiptan buyuk olamaz
        const lost = Number.isFinite(line.lost) ? Math.max(0, Math.floor(line.lost)) : n;
        ex.damaged.set(line.typeId, (ex.damaged.get(line.typeId) || 0) + Math.min(n, lost));
      }
      out.set(unit.itemId, ex);
    }
  }
  return out;
}

// battle:apply ek yazimi: harcanan cephane (ammoBefore - ammoAfter) ikonun SIMDIKI cephanesinden duser, veteranGain ->
// battles +1 ve her 2 catismada veterancy +1 (en cok 3), damaged -> repairs (ayni tur toplanir). Sonuc normalize kuralina
// uyar (100 cephane, 0 deneyim yazilmaz). Simulasyon ile uygulama arasinda yapilan ikmal boylece silinmez; ammoBefore
// tasimayan rapor ammoAfter'i oldugu gibi yazar. SPEC-v8 2: withdrew -> shaken true (tek kademe, birikmez); recovered ->
// shaken silinir. Bu alanlari tasimayan eski rapor sarsilmaya dokunmaz. SPEC-v8 8: readyOn verilirse (denge repairDays > 0 ve
// oyun tarihi var) yeni onarim satirlari o tarihte hazir olur; ayni tur ve ayni tarih toplanir, eski satirlar oldugu gibi kalir.
// SPEC-v9 1.4: woundedReturn > 0 ise satirin yaralilarindan round(wounded x woundedReturn) recovering listesine yazilir (ayni
// readyOn ve ayni birlestirme kurali). 0 iken (varsayilan) recovering'e hic dokunulmaz.
function withExtras(next, ex, old, readyOn = null, woundedReturn = 0) {
  if (!ex) return next;
  if (ex.ammoAfter !== null) {
    const now = Number.isFinite(old.ammo) ? Math.max(0, Math.min(100, old.ammo)) : 100;
    const spent = ex.ammoBefore !== null ? Math.max(0, ex.ammoBefore - ex.ammoAfter) : null;
    const ammo = Math.max(0, Math.min(100, Math.round(spent !== null ? now - spent : ex.ammoAfter)));
    if (ammo < 100) next.ammo = ammo;
    else delete next.ammo;
  }
  if (ex.veteranGain) {
    const battles = Math.min(BATTLES_MAX, (Number.isFinite(old.battles) ? old.battles : 0) + 1);
    next.battles = battles;
    if (battles % 2 === 0) next.veterancy = Math.min(VETERANCY_MAX, (Number.isFinite(old.veterancy) ? old.veterancy : 0) + 1);
  }
  if (ex.withdrew) next.shaken = true;
  else if (ex.recovered) delete next.shaken;
  if (ex.damaged && ex.damaged.size) {
    const repairs = normalizeRepairs([
      ...(Array.isArray(old.repairs) ? old.repairs : []),
      ...[...ex.damaged].map(([typeId, count]) => ({ typeId, count, ...(readyOn ? { readyOn } : {}) })),
    ]);
    if (repairs.length) next.repairs = repairs;
  }
  if (woundedReturn > 0 && ex.wounded && ex.wounded.size) {
    const back = [...ex.wounded].map(([typeId, n]) => ({ typeId, count: Math.round(n * woundedReturn) })).filter((x) => x.count > 0);
    const recovering = back.length ? normalizeRecovering([
      ...(Array.isArray(old.recovering) ? old.recovering : []),
      ...back.map((x) => ({ ...x, ...(readyOn ? { readyOn } : {}) })),
    ]) : [];
    if (recovering.length) next.recovering = recovering;
  }
  return next;
}

// Esir defteri (SPEC-v8 2. asama): kirilan yanin (raporda captor tasiyan yan) her ikonunun piyade sinifi ve murettebat captured toplami, captor
// faction'inin held listesine esirin ikonundaki faction anahtariyla eklenir. Silinmis faction, faction'i olmayan ikon ve captor
// ile ayni faction atlanir. captor tasimayan eski rapor deftere dokunmaz
function addPrisoners(s, report, r) {
  const fids = new Set(s.factions.map((f) => f.id));
  const gains = new Map(); // captor -> Map(esirin faction'i -> sayi)
  for (const side of Array.isArray(report.sides) ? report.sides : []) {
    const captor = side && typeof side.captor === 'string' ? side.captor : null;
    if (!captor || !fids.has(captor)) continue;
    for (const unit of Array.isArray(side.units) ? side.units : []) {
      if (!isObj(unit) || unit.role) continue;
      let n = 0;
      for (const line of Array.isArray(unit.lines) ? unit.lines : []) {
        if (isStructureLine(line)) continue; // SPEC-v36 4
        const cat = isObj(line) ? unitCategory(line.category) : null;
        const c = Math.floor(Number(line && line.captured));
        if (cat && cat.targetClass === 'infantry' && c > 0) n += c;
        n += crewLoss(line).captured; // SPEC-v46 Y1
      }
      const it = n > 0 ? s.items.find((x) => x.id === unit.itemId) : null;
      const owner = it && it.factionId;
      if (!owner || !fids.has(owner) || owner === captor) continue;
      if (!gains.has(captor)) gains.set(captor, new Map());
      gains.get(captor).set(owner, (gains.get(captor).get(owner) || 0) + n);
    }
  }
  if (!gains.size) return;
  s.factions = s.factions.map((f) => {
    const add = gains.get(f.id);
    if (!add) return f;
    const held = (Array.isArray(f.held) ? f.held : []).map((x) => ({ ...x }));
    for (const [owner, n] of add) {
      const row = held.find((x) => x.factionId === owner);
      if (row) row.count = Math.min(PRISONERS_MAX, row.count + n);
      else held.push({ factionId: owner, count: Math.min(PRISONERS_MAX, n) });
    }
    r.changed.factions.add(f.id);
    return { ...f, held };
  });
}

// Rapor hala uygulanabilir mi: bir kez uygulanir; dayandigi oge silinmis, tasinmis ya da sayisi degismisse hicbir sey yazilmaz
function applicableReport(s, id) {
  const report = s.battles.find((b) => b.id === id);
  if (!report) fail('Çatışma raporu bulunamadı', 'Battle report not found');
  if (report.applied) fail('Bu rapor haritaya zaten uygulandı', 'This report has already been applied to the map');
  if (!Array.isArray(report.basis) || !report.basis.length) fail('Bu rapor uygulanamıyor', 'This report cannot be applied');
  for (const base of report.basis) {
    const it = s.items.find((x) => x.id === base.itemId);
    if (!it) fail('Rapordaki bir öğe silinmiş; yeni bir simülasyon başlatın', 'An item in the report was deleted; start a new simulation');
    const [lng, lat] = it.geometry.coordinates;
    if (lng !== base.lng || lat !== base.lat || rowsKey(it.forces || []) !== rowsKey(base.lines)) {
      const [name, nameEn] = [itemName(it), itemNameEn(it)];
      fail(`"${name}" rapordan sonra değişti (konum ya da birlik sayısı); sonuçlar uygulanmadı. Yeniden simüle edin.`,
        `"${nameEn}" changed after the report (position or unit count); the results were not applied. Simulate again.`);
    }
  }
  return report;
}

// SPEC-v8 8: yeni onarim satirinin hazir olacagi oyun tarihi. Denge repairDays 0 ya da oyun tarihi yoksa null (hemen onarilir).
// Tarih catismanin oyun tarihidir (rapor.gameDate); rapor tasimiyorsa bugunku oyun tarihi
function repairReadyOn(s, report) {
  const days = balanceOf(s).repairDays;
  if (!(days > 0)) return null;
  const date = normalizeGameDate(report && report.gameDate) || normalizeGameDate(s.settings && s.settings.gameDate);
  return date ? addGameDays(date, days, { era: eraOf(s.settings) }) : null;
}

// SPEC-v44 1.2: { retreat: true } kirilan birlikler raporun yazdigi yere cekilir; false: kutu kapali (secim raporda kalir: done); alansiz istek bugunku gibi
// SPEC-v46 O17: { play: true } sonucu hemen yazar ve animasyonu herkese yollar (SPEC-v5 8; yayini realtime.js profil profil suzer). Cizelge
// uygulamadan onceki yerlerden kurulur; ekranlar ikonlari animasyon bitene dek eski halinde gosterir (store.js hold).
// SPEC-v41 2: { id, impact?: false } ayni islemde asker ve sivil kaybi ulkelere isler (server/ops-impact.js); impact false iken yalniz harita.
H['battle:apply'] = { admin: true, fn(s, P, op, r) {
  const report = applicableReport(s, op.id);
  const fx = op.play === true ? fxTimeline(report, s.items) : null;
  if (fx) r.fx = fx;
  const toCountries = op.impact === false ? null : planWarImpact(s, report);
  const idx = s.battles.indexOf(report);
  const readyOn = repairReadyOn(s, report);
  const woundedReturn = balanceOf(s).woundedReturn; // SPEC-v9 1.4 (0 iken recovering yazilmaz)
  const after = afterCounts(report);
  const spent = spentCounts(report);
  const wingsLeft = embarkedAfterOf(report); // SPEC-v22: gemideki hava grubunun kalan sayilari
  const extras = unitExtras(report);
  const tolls = replacementCost(s, report).items; // SPEC-v47 C5: birligin kendi tarafinin okudugu tutar
  const now = Date.now();
  const updates = [];
  const done = new Set();
  // SPEC-v11 karar 2: rapor yuruyus tasiyorsa (report.moves) ikon yeni yerine yazilir. applicableReport ikonun hala
  // rapordaki eski yerinde durdugunu dogruladi; konum siradan bir oge yamasi olarak profil profil suzulup yayinlanir
  const marches = new Map((Array.isArray(report.moves) ? report.moves : []).map((m) => [m.itemId, m.to]));
  // SPEC-v36 4: tesislerin uygulamadan onceki konumu ve hali (yuruyen garnizonlu tesis raporun yazdigi yerde aranir; esik ayni raporun
  // birlik kaybindan once olculur)
  const home = facilityHomes(s, report);
  const pullback = report.retreat && op.retreat === true ? retreatNow(s, report.retreat, report.basis.map((x) => x.itemId)) : null;
  let moved = 0;
  for (const base of report.basis) {
    const i = s.items.findIndex((x) => x.id === base.itemId);
    const it = s.items[i];
    const left = after.get(it.id) || new Map();
    const wingLeft = wingsLeft.get(it.id) || new Map();
    const rows = (it.forces || []).filter((x) => x.count > 0).map((x) => {
      const row = {
        typeId: x.typeId,
        count: left.has(x.typeId) ? Math.max(0, Math.min(x.count, Math.floor(left.get(x.typeId)))) : x.count,
      };
      // SPEC-v22: dusurulen ve batan gemiyle giden hava araclari gemiden kalici duser; rapor tasimayan tur aynen kalir. Alan
      // yoksa satir eskisiyle bayt bayt ayni. Duzeltme M-2: yalniz raporun yazdigi uygulanir; gemi kaybindan sonra kapasiteye
      // sigdirma motorda yapilir (wingAfter, fazlasi raporda "gemiyle giden")
      if (Array.isArray(x.embarked)) {
        const back = wingLeft.get(x.typeId);
        row.embarked = x.embarked.map((e) => ({ typeId: e.typeId, count: back && back.has(e.typeId) ? Math.min(e.count, back.get(e.typeId)) : e.count }));
      }
      return row;
    });
    const before = base.lines.reduce((n, x) => n + x.count, 0);
    const kept = rows.filter((x) => x.count > 0);
    const remaining = kept.reduce((n, x) => n + x.count, 0);
    const next = withExtras({ ...it, updatedAt: now }, extras.get(it.id), it, readyOn, woundedReturn);
    if (kept.length) next.forces = kept;
    else delete next.forces;
    // SPEC-v21: harcanan kamikaze muhimmati kayip sayilmaz (spent yoksa 0: eski kural birebir)
    const used = Math.min(spent.get(it.id) || 0, before - remaining);
    const lost = before - remaining - used;
    if (!remaining && lost > 0) next.status = 'destroyed';
    else if (before - used > 0 && lost / (before - used) > BATTLE_DAMAGED_LOSS && it.status !== 'destroyed') next.status = 'damaged';
    // Gideri elle baska ulkeye bagli birlikte yazilmaz: para birimi odeyeni ele verirdi
    const toll = tolls.get(it.id);
    if (toll && toll.cost > 0 && toll.from === 'party') next.toll = { cost: toll.cost, code: toll.currency, f: it.factionId, o: toll.owner };
    else delete next.toll;
    const to = (pullback && pullback.to.get(it.id)) || marches.get(it.id);
    if (to && it.type === 'marker' && (to[0] !== it.geometry.coordinates[0] || to[1] !== it.geometry.coordinates[1])) {
      next.geometry = { type: 'Point', coordinates: [to[0], to[1]] };
      if (!pullback || !pullback.to.has(it.id)) moved += 1;
    }
    if (sameForDelegates(it, next, intelSaltOf(s))) next.updatedAt = it.updatedAt;
    updates.push([i, next]);
    done.add(it.id);
  }
  // Raporda olup dayanakta olmayan ikonlar (vuruste perdeleyen hava savunmasi): birlik sayilari yazilmaz, yalniz
  // cephane ve deneyim (SPEC-v6 3). Silinmis ya da artik ikon olmayan oge atlanir.
  for (const [id, ex] of extras) {
    if (done.has(id)) continue;
    const i = s.items.findIndex((x) => x.id === id && x.type === 'marker');
    if (i < 0) continue;
    const it = s.items[i];
    const next = withExtras({ ...it }, { ...ex, damaged: null, wounded: null }, it);
    if (sameContent(it, next)) continue;
    if (!sameForDelegates(it, next, intelSaltOf(s))) next.updatedAt = now;
    updates.push([i, next]);
  }
  for (const [i, next] of updates) { s.items[i] = next; r.changed.items.add(next.id); }
  const fac = applyFacilityDamage(s, report, r, now, home); // SPEC-v36 4: ayni geri al adimi
  addPrisoners(s, report, r);
  const war = toCountries ? toCountries(r) : null;
  const battle = { ...report, applied: true, appliedAt: now, ...(report.retreat ? { retreat: pullback ? pullback.report : { ...report.retreat, ...(op.retreat === false ? { done: false } : {}) } } : {}), ...(war && war.rows.length ? { impact: war.rows } : {}) };
  s.battles = s.battles.map((b, i) => (i === idx ? battle : b));
  r.changed.battles.add(battle.id);
  r.target = battle.id;
  const count = updates.length;
  const items = [`${count} öğe`, `${count} ${count === 1 ? 'item' : 'items'}`];
  // SPEC-v36 4: baslik tesis sonucunu da soyler ("2 tesis hasar aldı", "1 tesis değiştiği için atlandı")
  const retreated = pullback ? pullback.to.size : 0;
  const tail = [
    ...(retreated ? [[`${retreated} birlik geri çekildi`, `${retreated} ${retreated === 1 ? 'unit' : 'units'} fell back`]] : []),
    ...(fac.hit ? [[`${fac.hit} tesis hasar aldı`, `${fac.hit} ${fac.hit === 1 ? 'facility was' : 'facilities were'} damaged`]] : []),
    ...(fac.skipped ? [[`${fac.skipped} tesis değiştiği için atlandı`, `${fac.skipped} ${fac.skipped === 1 ? 'facility was' : 'facilities were'} skipped because ${fac.skipped === 1 ? 'it' : 'they'} changed`]] : []),
    ...(war && war.rows.length ? [[`${war.rows.length} ülkeye işlendi`, `${war.rows.length} ${war.rows.length === 1 ? 'country' : 'countries'} affected`]] : []),
  ];
  const head = moved ? [`${items[0]}, ${moved} ikon ilerledi`, `${items[1]}, ${moved} ${moved === 1 ? 'icon' : 'icons'} advanced`] : items;
  setTitle(r, [head[0], ...tail.map((x) => x[0])].join(', '), [head[1], ...tail.map((x) => x[1])].join(', '));
  r.data = { battle, count, ...(fx ? { durationMs: fx.durationMs } : {}), ...(moved ? { moved } : {}), ...(retreated ? { retreated } : {}), ...(fac.hit ? { facilities: fac.hit } : {}), ...(fac.skipped ? { facilitiesSkipped: fac.skipped } : {}), ...(war && war.stray.length ? { stray: war.stray } : {}), ...(war && war.bare.length ? { bare: war.bare } : {}) };
} };

// SPEC-v36 4: raporun tesis satirlarindaki ikonlarin uygulamadan onceki konumu ve kendisi { itemId -> { at: [lng, lat], it } }.
// Ogeler yerinde degistirilmez (battle:apply yeni nesne yazar): it uygulamadan onceki haldir
function facilityHomes(s, report) {
  const out = new Map();
  for (const f of Array.isArray(report.facilities) ? report.facilities : []) {
    const it = isObj(f) ? s.items.find((x) => x.id === f.itemId) : null;
    const c = it && it.geometry && it.geometry.coordinates;
    if (Array.isArray(c)) out.set(it.id, { at: [c[0], c[1]], it });
  }
  return out;
}
const STATUS_RANK = { damaged: 1, destroyed: 2 };
const statusRank = (x) => STATUS_RANK[x] || 0;

// SPEC-v36 4: raporun tesis hasari battle:apply'in kendi adiminda. Puan 30 ve ustu hasarli, 100 ya da zaten hasarliyken 60 ve ustu yok
// edildi (shared/facility-damage.js facilityOutcome). Yalniz item.status yazilir. Silinmis, ekonomisi kalmamis ya da konumu rapordan
// farkli tesis atlanir (skipped); planlanan, dogrulanmamis ve zaten yok edilmis ikona dokunulmaz. Delegenin gordugu bir sey
// degismediyse updatedAt korunur (sameForDelegates)
// Duzeltme 1B-1: esik ("zaten hasarli") uygulamadan onceki hal ile olculur. Garnizonlu tesisin ayni raporla gelen birlik kaybi
// (yukaridaki dayanak dongusu, BATTLE_DAMAGED_LOSS) ikinci kez sayilmaz; iki sonucun agiri yazilir (yok edildi > hasarli)
function applyFacilityDamage(s, report, r, now, home) {
  const out = { hit: 0, skipped: 0 };
  for (const f of Array.isArray(report.facilities) ? report.facilities : []) {
    if (!isObj(f)) continue;
    const i = s.items.findIndex((x) => x.id === f.itemId);
    const it = i >= 0 ? s.items[i] : null;
    const was = home.get(f.itemId);
    const at = was && was.at;
    if (!it || !isFacility(it) || !at || at[0] !== f.lng || at[1] !== f.lat) { out.skipped += 1; continue; }
    const status = facilityOutcome(was.it, f.damage);
    if (!status) continue;
    out.hit += 1;
    if (statusRank(it.status) >= statusRank(status)) continue; // dayanak ayni ya da agir sonucu zaten yazdi
    const next = { ...it, status, updatedAt: now };
    if (sameForDelegates(it, next, intelSaltOf(s))) next.updatedAt = it.updatedAt;
    s.items[i] = next;
    r.changed.items.add(next.id);
  }
  return out;
}

H['battle:delete'] = { admin: true, fn(s, P, op, r) {
  const old = s.battles.find((b) => b.id === op.id);
  if (!old) fail('Çatışma raporu bulunamadı', 'Battle report not found');
  s.battles = s.battles.filter((b) => b.id !== old.id);
  r.changed.battles.add(old.id);
  r.target = old.id;
  const when = Number.isFinite(old.createdAt) ? old.createdAt : Date.now();
  setTitle(r, `Çatışma ${fmtDate(when)}`, `Battle ${fmtDate(when, 'en-GB')}`);
  r.data = {};
} };

// SPEC-v47 C1: { id, to }: ikmali kesik ve direnci biten birligi (shared/siege.js surrender) to tarafi teslim alir. Insanlari esir defterine
// yazilir, birlik haritadan kalkar (gideri durur) ve defterde saklanir: "Serbest birak" onu yerine dondurebilir. Tesis, yerlesim ve komuta
// yeri haritada kalir, yalniz birligi gider. Tek islem, tek geri al
H['unit:surrender'] = { admin: true, fn(s, P, op, r) {
  const i = s.items.findIndex((x) => x.id === op.id && x.type === 'marker');
  if (i < 0) fail('Birlik artık haritada değil', 'The unit is no longer on the map');
  const old = s.items[i];
  const owner = s.factions.find((f) => f.id === old.factionId);
  const holder = s.factions.find((f) => f.id === op.to);
  if (!owner || !holder) fail('Taraf bulunamadı', 'Party not found');
  if (owner.id === holder.id) fail('Bir taraf kendi insanlarını esir tutamaz', 'A party cannot hold its own people as prisoners');
  const siege = siegeState(old, balanceOf(s).siegeDrain);
  if (!siege || !siege.surrender || !(old.forces || []).some((x) => x.count > 0)) fail('Bu birlik teslim olacak durumda değil', 'This unit is not ready to surrender');
  const people = peopleOf(old, unitTypesOf(s));
  if (people > 0) {
    const held = (holder.held || []).map((x) => ({ ...x }));
    const row = held.find((x) => x.factionId === owner.id);
    if (row) { row.count = Math.min(PRISONERS_MAX, row.count + people); row.units = [...(row.units || []).filter((x) => x.id !== old.id), old]; }
    else held.push({ factionId: owner.id, count: Math.min(PRISONERS_MAX, people), units: [old] });
    s.factions = s.factions.map((f) => (f.id === holder.id ? { ...f, held } : f));
    r.changed.factions.add(holder.id);
  }
  const stays = isFacility(old) || isSettlement(old) || isCommand(old);
  if (stays) {
    const next = { ...old, updatedAt: Date.now() };
    for (const k of ['forces', 'repairs', 'recovering', 'cutOff', 'siege', 'toll', ...RETURN_FIELDS]) delete next[k];
    s.items[i] = next;
  } else s.items.splice(i, 1);
  r.changed.items.add(old.id);
  r.target = old.id;
  const [name, nameEn] = [itemName(old), itemNameEn(old)];
  setTitle(r, people ? `${name} teslim oldu: ${people.toLocaleString('tr-TR')} esir (${holder.name})` : `${name} teslim oldu (${holder.name})`,
    people ? `${nameEn} surrendered: ${people.toLocaleString('en-GB')} ${people === 1 ? 'prisoner' : 'prisoners'} (${holder.name})` : `${nameEn} surrendered (${holder.name})`);
  r.data = { count: people, faction: s.factions.find((f) => f.id === holder.id) };
} };

export function registerWarOps(target) { Object.assign(target, H); }
