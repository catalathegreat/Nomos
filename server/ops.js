// Zorby Map op'lari: dogrulama + duruma uygulama. Saf fonksiyonlar (ag/disk yok), test edilebilir.
//
// applyOp(session, profile, op, ctx?) ->
//   { changed: { items:Set, layers:Set, countries:Set, profiles:Set, groups:Set, palette:Set, factions:Set, unitTypes:Set,
//                battles:Set, relations:bool, session:bool },
//     broad: bool,          // true: etkilenen soketlere tam state gerekir
//     data,                 // ack verisi (delege icin zaten redakte)
//     log,                  // eklenen gunluk kaydi ya da null
//     kick: [{ profileId, reason, reasonEn }],
//     readOnly: bool }      // true: hicbir sey degismedi (rev artmadi, kaydetme gereksiz)
// Hata durumunda OpError FIRLATIR: message Turkce, messageEn Ingilizce (ikisi de kullaniciya gosterilebilir).
//
// Degismezlik kurali: var olan oge/katman/ulke/profil/grup/renk etiketi nesneleri YERINDE DEGISTIRILMEZ,
// yenisiyle degistirilir. realtime.js op oncesi dizilerin sig kopyasini alip eski/yeni gorunurlugu boyle
// karsilastirir.
import {
  normalizeItem, normalizeLayer, normalizeGroup, normalizeCountryOverride, normalizeVisibility, normalizePaletteEntry, normalizeFaction,
  normalizeUnitType, normalizeRelations, normalizeBattle, newId, publicProfile, validUsername, ROLES, LIMITS, ITEM_TYPES, normalizeBalance,
  storedBalance, normalizeGameDate, formatGameDate, normalizeConditions, normalizeForces, normalizeTimer, cleanTimerLabel, TIMER_MIN_MINUTES, TIMER_MAX_MINUTES,
  TIMER_EXTEND_MAX, TIMER_LABEL_MAX,
} from '../shared/schema.js';
import { normalizeFx } from '../shared/fx.js';
import { normalizeTies } from '../shared/ties.js';
import { normalizeCrises, ageCrises } from '../shared/crises.js';
import { besiege, siegeState } from '../shared/siege.js';
import { normalizePacts, prunePacts } from '../shared/pacts.js';
import { normalizeAgenda } from '../shared/agenda.js';
import { categoryName } from '../shared/given-names.js';
import { isProvinceCode, isOwnerValue, isItemOwner, baseOwnerOf, isIlBase } from '../shared/admin1.js';
import { borderBasePatchError } from '../shared/border-base.js';
import { checkEmbarked, keepEmbarked, cleanEmbarked } from '../shared/airwing.js';
import { registerTerritoryOps } from './territory.js';
import { registerImpactOps } from './ops-impact.js';
import { registerReinforceOps } from './ops-reinforce.js';
import { registerBulletinOps, pruneBulletinsAfterDelete } from './bulletins.js';
import { registerViewOps } from './views.js';
import { registerMultiOps } from './items-multi.js';
import { registerPreparedOps } from './prepared.js';
import { normalizeHomeView, normalizeViews } from '../shared/views.js';
import { settleBulletins } from '../shared/bulletins.js';
import { settleBulletinReads } from '../shared/bulletin-reads.js';
import { linkedClosure, linkedTarget as sharedLinkedTarget, refKey } from '../shared/linked.js';
import { normalizePrepared } from '../shared/prepared.js';
import { normalizeLastSeen, dropLastSeenParties } from '../shared/lastseen.js';
import { registerHistoryOps } from './undo.js';
import { registerLastSeenOps } from './lastseen.js';
import { settleBacks } from './map-notice.js';
import { recolorWorn, registerPartyOps } from './ops-party.js';
import { registerUnitOps, revealItems } from './ops-units.js';
import { hasUpkeep } from '../shared/upkeep-cost.js';
import { registerGovOps, cleanDelegation, settleGovs, planSettleOnDate, commitSettleOnDate, pullToDate, settlePartyArmies, settleOpened, settleBudgeted, settleHeads } from './ops-gov.js';
import { registerGovJoinOps, settleCountries } from './gov-join.js';
import { settleLand, renewShares, registerLandOps } from './land.js';
import { registerGovShareOps } from './gov-share.js';
import { registerGovTieOps } from './ops-gov-ties.js';
import { registerGovCrisisOps } from './ops-gov-crises.js';
import { registerGovEaseOps } from './ops-gov-ease.js';
import { registerGovPayOps } from './ops-gov-pay.js';
import { registerPactOps } from './ops-pacts.js';
import { markEntry, trimLog } from './chronicle-log.js';
import './catalog-names.js'; // SPEC-v48 A2
import { registerGovSetupOps, followPlayers } from './ops-gov-setup.js';
import { registerFxOps } from './ops-fx.js';
import { normalizeGovs } from '../shared/gov.js';
import { ECONOMY_KIND_KEYS } from '../shared/economy.js';
import { isCommand, keepOrder, linkOk, normalizeOrder, pruneLinks } from '../shared/command.js';
import { joinOrders, legacyOf } from '../shared/row-order.js';
import { sortByListOrder, hasListOrder } from '../shared/list-order.js';
import { SPLIT_TEXT, forcesStamp } from '../shared/units-split.js';
import { homeGeometry, geometryBounds, LNG_LIMIT } from '../shared/move.js';
import { unlinkedSignIns, takesPartyStyle, partyStyle, styleParty } from '../shared/party.js';
import { isAdmin, canEditEntity, canSeeEntity, viewOfItem, paletteIdsOf, effectiveVisibility, econContextFor } from '../shared/visibility.js';
import { hashPasswordSync, revokeProfileTokens } from './auth.js';
import { countryNameOf } from './country-names.js';
import { normalizeEra, eraOf } from '../shared/era.js';

// SPEC-v18 7: ops.js bolundu. Yardimcilar server/ops-helpers.js, savas simulasyonu server/ops-war.js, savas
// derinlestirme server/ops-war-depth.js; tasinan disa aktarimlar burada yeniden disa aktarilir (ice aktarma yollari ayni).
import {
  LOG_MAX, IMPORT_MAX_ITEMS, IMPORT_MAX_LAYERS, DELEGATE_ITEM_FIELDS, DELEGATE_CREATE_TYPES, fail, isObj, hasOwn,
  clampStr, validColor, checkTextFields, NAME_FIELDS, DISPLAY_NAME_FIELDS, PALETTE_TEXT_FIELDS, checkTextTypes,
  ITEM_TEXT_FIELDS, COUNTRY_TEXT_FIELDS, wrap, normalizeSettings, sessionMeta, intelSaltOf, profileNames, makeProfile,
  findProfileByUsername, adminCount, layerIdSet, layerById, paletteOf, warOf, layerVisibleTo, visiblePalette,
  checkPaletteRefs, paletteIdSet, maxOrder, uniqueIdIn, existingProfileIds, existingGroupIds, cleanGroupIds, deepCopy,
  fmtDate, keepRound, writtenHeader, pushSnapshot, mergeItemPatch, inheritOnLayerMove, stableJson, sameContent,
  pickFields, setTitle, setCountryTitle, cleanParties, WAR_ITEM_FIELDS, FORT_SET, keepsStamp, keepsCountryStamp,
  checkCountCap, checkPassword, USERNAME_ERR, USERNAME_TAKEN, removePaletteEntry, clearTagRefs, unlinkProfile, pruneTags, dropAdminParties,
  checkCommandCap, checkTier, LEGEND_ROW_404, LEGEND_ROW_CAP, keptReports,
} from './ops-helpers.js';
import { registerWarOps } from './ops-war.js';
import { registerWarDepthOps } from './ops-war-depth.js';
export {
  LOG_MAX, SNAPSHOT_MAX, IMPORT_MAX_ITEMS, IMPORT_MAX_LAYERS, DELEGATE_ITEM_FIELDS, DELEGATE_CREATE_TYPES, OpError,
  errorBody, normalizeSettings, sessionMeta, intelSaltOf, newSessionData, makeProfile, findProfileByUsername,
  layerVisibleTo, visiblePalette, roundContent, prepareRound, prepareAutoRound,
  SESSION_MAX_COUNTRIES, SESSION_MAX_LAYERS, SESSION_MAX_PROFILES, SESSION_MAX_GROUPS,
} from './ops-helpers.js';
export { BATTLE_SIDE_MAX, battleSides, strikeSides, strikeInput, battleInput } from './ops-war.js';

// ---------------------------------------------------------------- icerik temizligi

// { layers, items, countries, palette, factions, relations, unitTypes, battles } normalize; gecersiz varliklar atlanir.
//   checkLayers: ogenin/ulkenin katmani listede olmali (ice aktarma, geri yukleme)
//   keepTimes  : kaydedilmis updatedAt korunur
//   warn       : atlanan her varlik icin cagrilir (kind, id, mesaj)
export function sanitizeContent(src, { checkLayers = true, keepTimes = true, warn = null } = {}) {
  const note = (kind, id, e) => { if (warn) warn(kind, id, e && e.message ? e.message : String(e)); };
  const layers = [];
  const lids = new Set();
  (Array.isArray(src.layers) ? src.layers : []).forEach((raw, i) => {
    if (!isObj(raw)) { note('layer', '?', 'nesne değil'); return; }
    try {
      const l = normalizeLayer(raw, i);
      if (lids.has(l.id)) return;
      lids.add(l.id);
      layers.push(l);
    } catch (e) { note('layer', raw.id, e); }
  });
  const ctx = checkLayers ? { layerIds: lids } : {};
  const items = [];
  const iids = new Set();
  for (const raw of Array.isArray(src.items) ? src.items : []) {
    if (!isObj(raw)) { note('item', '?', 'nesne değil'); continue; }
    try {
      const it = normalizeItem(raw, ctx);
      if (iids.has(it.id)) continue;
      if (keepTimes && Number.isFinite(raw.updatedAt)) it.updatedAt = raw.updatedAt;
      iids.add(it.id);
      items.push(it);
    } catch (e) { note('item', raw.id, e); }
  }
  const countries = {};
  const rawC = isObj(src.countries) ? src.countries : {};
  for (const [code, raw] of Object.entries(rawC)) {
    if (!isObj(raw)) { note('country', code, 'nesne değil'); continue; }
    try {
      const ov = normalizeCountryOverride({ ...raw, code: raw.code || code }, ctx);
      if (keepTimes && Number.isFinite(raw.updatedAt)) ov.updatedAt = raw.updatedAt;
      countries[ov.code] = ov;
    } catch (e) { note('country', code, e); }
  }
  const palette = [];
  const cids = new Set();
  (Array.isArray(src.palette) ? src.palette : []).forEach((raw, i) => {
    if (!isObj(raw) || palette.length >= LIMITS.palette) return;
    const c = normalizePaletteEntry(raw, i);
    if (cids.has(c.id)) return;
    cids.add(c.id);
    palette.push(c);
  });
  const factions = [];
  const fids = new Set();
  (Array.isArray(src.factions) ? src.factions : []).forEach((raw, i) => {
    if (!isObj(raw) || factions.length >= LIMITS.factions) return;
    const f = normalizeFaction(raw, i);
    if (fids.has(f.id)) return;
    if (!f.name) f.name = `Taraf ${factions.length + 1}`;
    fids.add(f.id);
    factions.push(f);
  });
  const unitTypes = [];
  const uids = new Set();
  for (const raw of Array.isArray(src.unitTypes) ? src.unitTypes : []) {
    if (!isObj(raw) || unitTypes.length >= LIMITS.unitTypes) continue;
    try {
      const u = normalizeUnitType(raw);
      if (uids.has(u.id)) continue;
      if (!u.name) Object.assign(u, categoryName(u.category));
      uids.add(u.id);
      unitTypes.push(u);
    } catch (e) { note('unitType', raw.id, e); }
  }
  const battles = [];
  const bids = new Set();
  const listed = Array.isArray(src.battles) ? src.battles : [];
  const within = keptReports(listed); // SPEC-v44 1.6: tam raporlar ve toplam satirlari kendi siniriyla
  for (const raw of listed.filter((b) => within.has(b))) {
    const b = normalizeBattle(raw);
    if (!b) { note('battle', isObj(raw) ? raw.id : '?', 'bozuk rapor'); continue; }
    if (bids.has(b.id)) continue;
    bids.add(b.id);
    battles.push(b);
  }
  const relations = normalizeRelations(src.relations, fids);
  const balance = storedBalance(src.balance); // SPEC-v8 anahtarlari varsayilanda yazilmaz
  // SPEC-v13 M-3: kriz turunun oyun tarihi ve kosullari yalniz kayit tasiyorsa yazilir (eski tur ve proje kokunde yok)
  const dated = {};
  if (hasOwn(src, 'era')) dated.era = normalizeEra(src.era) || undefined;
  if (hasOwn(src, 'gameDate')) dated.gameDate = normalizeGameDate(src.gameDate, { era: dated.era }) || null;
  if (isObj(src.conditions)) dated.conditions = normalizeConditions(src.conditions);
  // SPEC-v39 Asama 3: kur tablosu yalniz kayit tasiyorsa (kayit noktasi, yedek); bozuk ya da bos tablo alan birakmaz
  // SPEC-v40 BR-05: bos tablo ({}) "o gun kur yoktu" demektir ve null olarak tasinir: donunce tablo bosalir
  const fx = normalizeFx(src.fx);
  if (fx) dated.fx = fx;
  else if (isObj(src.fx) && !Object.keys(src.fx).length) dated.fx = null;
  // SPEC-v41 5.4: yaptirimlar ve anlasmalar; bos liste "o gun bag yoktu" demektir
  if (Array.isArray(src.ties)) dated.ties = normalizeTies(src.ties) || [];
  if (Array.isArray(src.crises)) dated.crises = normalizeCrises(src.crises) || []; // SPEC-v42: ayni kural
  if (Array.isArray(src.pacts)) dated.pacts = normalizePacts(src.pacts) || []; // SPEC-v44: ayni kural
  if (Array.isArray(src.agenda)) dated.agenda = normalizeAgenda(src.agenda) || [];
  // v19: son bilinen konum isaretleri yalniz kayit tasiyorsa (kayit noktasi, yedek); kimlikler geri koyan tarafta ayiklanir
  if (Array.isArray(src.lastSeen)) dated.lastSeen = normalizeLastSeen(src.lastSeen);
  // SPEC-v35 1.7: hukumet kartlari yalniz kayit tasiyorsa (eski kayitta yok: geri yuklemede bugunku kalir). Devlet anahtari
  // ancak bu icerikteki devlet ogesine (polygon, kind: 'state') ait olabilir.
  if (isObj(src.govs)) dated.govs = normalizeGovs(src.govs, { stateIds: stateIdsOf(items) });
  return { layers, items, countries, palette, factions, relations, unitTypes, battles, balance, ...dated };
}

// SPEC-v35 1.1: hukumet karti sahibi olabilen devlet ogelerinin kimlikleri
export function stateIdsOf(items) {
  return new Set((Array.isArray(items) ? items : []).filter((it) => it && it.type === 'polygon' && it.kind === 'state').map((it) => it.id));
}

// Oge artik olmayan bir faction'a ya da birlik turune isaret etmesin: istemci ve motor bu varsayimla calisir.
// Yerinde degistirmez, yenisini koyar. Temizlenen oge sayisini doner.
// SPEC-v6: onarilabilir arac satirlari da ayni kurala, istihbarat listeleri ve faction taraflari olmayan profil/gruba
// isaret etmez. Bunlar delegenin gormedigi alanlar oldugu icin updatedAt degismez.
export function pruneWarRefs(s) {
  warOf(s);
  const fids = new Set(s.factions.map((f) => f.id));
  const uids = new Set(s.unitTypes.map((u) => u.id));
  const pids = existingProfileIds(s);
  const gids = existingGroupIds(s);
  let count = 0;
  s.items = s.items.map((it) => {
    const badFaction = !!it.factionId && !fids.has(it.factionId);
    // SPEC-v22: gemideki hava grubunda artik olmayan tur da ayiklanir. Duzeltme M-3: hava grubu kayit icin gecerli olur (proje
    // ice aktarma, kayit noktasi, diskten okuma): ucak gemisi olmayan satirda alan kalkar, gemiye binemeyen tur cikar, toplam
    // kapasiteye sigdirilir (shared/airwing.js cleanEmbarked)
    const wingOk = (x) => !Array.isArray(x.embarked) || x.embarked.every((e) => e && uids.has(e.typeId));
    const rows = Array.isArray(it.forces) ? cleanEmbarked(it.forces.filter((x) => uids.has(x.typeId))
      .map((x) => (wingOk(x) ? x : { ...x, embarked: x.embarked.filter((e) => e && uids.has(e.typeId)) })), s.unitTypes) : null;
    const badRows = !!rows && (rows.length !== it.forces.length || rows.some((x) => !it.forces.includes(x)));
    const fix = Array.isArray(it.repairs) ? it.repairs.filter((x) => uids.has(x.typeId)) : null;
    const badFix = !!fix && fix.length !== it.repairs.length;
    const heal = Array.isArray(it.recovering) ? it.recovering.filter((x) => uids.has(x.typeId)) : null; // SPEC-v9 1.4
    const badHeal = !!heal && heal.length !== it.recovering.length;
    const intel = isObj(it.intel) ? cleanParties(it.intel, pids, gids) : null;
    const badIntel = isObj(it.intel) && stableJson(intel) !== stableJson(it.intel);
    const sees = isObj(it.forcesFor) ? cleanParties(it.forcesFor, pids, gids) : null; // SPEC-v25 1.5
    const badSees = isObj(it.forcesFor) && stableJson(sees) !== stableJson(it.forcesFor);
    if (!badFaction && !badRows && !badFix && !badHeal && !badIntel && !badSees) return it;
    count++;
    const next = { ...it };
    if (badFaction) delete next.factionId;
    if (badRows) {
      if (rows.length) next.forces = rows;
      else delete next.forces;
    }
    if (badFix) {
      if (fix.length) next.repairs = fix;
      else delete next.repairs;
    }
    if (badHeal) {
      if (heal.length) next.recovering = heal;
      else delete next.recovering;
    }
    if (badIntel) {
      if (intel) next.intel = intel;
      else delete next.intel;
    }
    if (badSees) {
      if (sees) next.forcesFor = sees;
      else delete next.forcesFor;
    }
    return next;
  });
  // SPEC-v25 1.5: komutanlik baglari (hedef, taraf, dongu, derinlik); bagi olmayan dizide bedava
  const linked = pruneLinks(s.items);
  linked.forEach((it, i) => { if (it !== s.items[i]) count++; });
  s.items = linked;
  s.factions = s.factions.map((f) => {
    if (!isObj(f.parties)) return f;
    const parties = cleanParties(f.parties, pids, gids);
    if (stableJson(parties) === stableJson(f.parties)) return f;
    const next = { ...f };
    if (parties) next.parties = parties;
    else delete next.parties;
    return next;
  });
  // SPEC-v8 2. asama: esir defteri olmayan faction'a isaret etmez (eski proje, elle duzenlenmis dosya)
  s.factions = s.factions.map((f) => {
    if (!Array.isArray(f.held) || f.held.every((x) => fids.has(x.factionId))) return f;
    const held = f.held.filter((x) => fids.has(x.factionId));
    const next = { ...f };
    if (held.length) next.held = held;
    else delete next.held;
    return next;
  });
  // SPEC-v41 1: tarafin elle secilen ulkesi artik olmayan bir devlet ogesiyse secim kalkar (kendiliginden bulunana doner)
  if (s.factions.some((f) => isItemOwner(f.country))) {
    const states = stateIdsOf(s.items);
    s.factions = s.factions.map((f) => {
      if (!isItemOwner(f.country) || states.has(f.country)) return f;
      const { country: _c, ...next } = f; // eslint-disable-line no-unused-vars
      return next;
    });
  }
  pruneTags(s, null); // v24: lejant baglari (yalniz tagId tasiyan faction'a dokunur)
  return count;
}

// Profil ya da grup silinince (SPEC-v6 1): istihbarat ve taraf listelerinden temizle, degisenleri yamaya ekle
function prunePartiesAfterDelete(s, r) {
  const items = s.items;
  const factions = s.factions;
  pruneWarRefs(s);
  s.items.forEach((it, i) => { if (it !== items[i]) r.changed.items.add(it.id); });
  s.factions.forEach((f, i) => { if (f !== factions[i]) r.changed.factions.add(f.id); });
  pruneBulletinsAfterDelete(s, r); // SPEC-v9 2.1: kriz bulteninin gorunurluk listeleri
  pruneDeskLists(s, r);
  // v19: son bilinen konum isaretleri artik olmayan profile ya da gruba ait olmaz; kimsesi kalmayan isaret silinir
  const marks = Array.isArray(s.lastSeen) ? s.lastSeen : [];
  if (marks.length) {
    const pids = new Set(s.profiles.map((p) => p.id));
    const gids = new Set(s.groups.map((g) => g.id));
    const gone = {
      profiles: marks.flatMap((m) => m.for.profiles.filter((id) => !pids.has(id))),
      groups: marks.flatMap((m) => m.for.groups.filter((id) => !gids.has(id))),
    };
    const next = dropLastSeenParties(marks, gone);
    if (next !== marks) {
      const kept = new Map(next.map((m) => [m.id, m]));
      for (const m of marks) if (kept.get(m.id) !== m) r.changed.lastSeen.add(m.id);
      if (next.length) s.lastSeen = next; else delete s.lastSeen;
    }
  }
  // 1. gecis G-2: silinen profilin bulten okumalari da hemen gider (oturum dosyasina ve yedeklere yazilmasin)
  settleBulletinReads(s);
}

// Anlasmalarin gorunurlugu ve ulkelerin delegasyonu silinmis giris ya da kabine tasimaz: giris silinince ve eski bir kayda donulunce
function pruneDeskLists(s, r) {
  if (s.settings && s.settings.pacts) { // SPEC-v44 2.1: anlasmalarin gorunurluk listeleri
    const pacts = prunePacts(s.settings.pacts, new Set(s.profiles.map((p) => p.id)), new Set(s.groups.map((g) => g.id)));
    if (pacts !== s.settings.pacts) { s.settings = { ...s.settings, pacts }; r.changed.session = true; }
  }
  // SPEC-v44 3.5 (BR-06): ulkenin delegasyonunda olu kimlik kalmaz
  for (const [id, card] of Object.entries(isObj(s.govs) ? s.govs : {})) {
    const next = cleanDelegation(s, { ...card });
    if (JSON.stringify(next.delegation) === JSON.stringify(card.delegation)) continue;
    s.govs[id] = next;
    r.changed.govs.add(id);
  }
}

// Diskten okunan (eski surum olabilecek) oturumu bugunku semaya tazeler. Yerinde degistirir.
export function upgradeSession(s, warn = (msg) => console.warn(msg)) {
  for (const k of ['profiles', 'groups', 'layers', 'items', 'snapshots', 'log', 'tokens']) {
    if (!Array.isArray(s[k])) s[k] = [];
  }
  if (!isObj(s.countries)) s.countries = {};
  if (!Number.isFinite(s.rev)) s.rev = 0;
  s.name = typeof s.name === 'string' ? s.name.slice(0, LIMITS.name) : '';
  s.nameEn = typeof s.nameEn === 'string' ? s.nameEn.slice(0, LIMITS.name) : '';
  if (!s.name && !s.nameEn) { s.name = 'Kriz Oturumu'; s.nameEn = 'Crisis Session'; }
  s.settings = normalizeSettings(isObj(s.settings) ? s.settings : {});
  const content = sanitizeContent(s, {
    checkLayers: false,
    keepTimes: true,
    warn: (kind, id, msg) => warn(`[db] ${s.id}: bozuk ${kind} atlandı (${String(id).slice(0, 40)}): ${msg}`),
  });
  s.layers = content.layers;
  s.items = content.items;
  s.countries = content.countries;
  s.palette = content.palette;
  // SPEC-v5 oncesi oturumlar bos savas listeleriyle yuklenir
  s.factions = content.factions;
  s.relations = content.relations;
  s.unitTypes = content.unitTypes;
  s.battles = content.battles;
  s.balance = content.balance; // SPEC-v6 oncesi oturumlar varsayilan denge ayarlariyla yuklenir
  // SPEC-v35 1.1: hukumet kartlari; eski oturumda alan yok ve eklenmez, bos ya da bozuk alan kalkar (diske bos yazilmaz)
  if (hasOwn(s, 'govs')) { const govs = content.govs || {}; if (Object.keys(govs).length) s.govs = govs; else delete s.govs; }
  intelSaltOf(s); // SPEC-v6 3: sirri olmayan eski oturum bir kez alir, sonraki kayitta diske yazilir
  s.groups = s.groups.filter(isObj).map((g) => normalizeGroup(g));
  s.profiles = s.profiles.filter((p) => isObj(p) && typeof p.username === 'string' && typeof p.id === 'string').map((p) => {
    const [displayName, displayNameEn] = profileNames(
      typeof p.displayName === 'string' ? p.displayName : '',
      typeof p.displayNameEn === 'string' ? p.displayNameEn : '',
      p.username,
    );
    const out = { ...p, displayName, displayNameEn, groupIds: Array.isArray(p.groupIds) ? p.groupIds : [] };
    // SPEC-v15 5: acilis gorunumu; eski kayitta yok ve eklenmez, bozuksa duzeltilir ya da silinir
    // Kriz Masasi profilinde alan tutulmaz (proje ice aktarimi sessionFromProject ile ayni kural)
    if (hasOwn(out, 'homeView')) { const hv = out.role === 'admin' ? null : normalizeHomeView(out.homeView); if (hv) out.homeView = hv; else delete out.homeView; }
    return out;
  });
  // SPEC-v15 5: Kriz Masasinin kayitli gorunumleri; bozuk satir duser, bos liste alanla birlikte kalkar
  if (hasOwn(s, 'views')) { const views = normalizeViews(s.views); if (views.length) s.views = views; else delete s.views; }
  // Profiller ve gruplar temizlendikten sonra: istihbarat ve taraf listeleri onlara gore temizlenir (SPEC-v6)
  const pruned = pruneWarRefs(s);
  if (pruned) warn(`[db] ${s.id}: ${pruned} öğede artık olmayan taraf ya da birlik türü bağı temizlendi`);
  // SPEC-v9 2.1: kriz bulteni; eski oturumda alan yok, bos liste alanla birlikte kalkar (diske bos yazilmaz)
  settleBulletins(s, { profileIds: new Set(s.profiles.map((p) => p.id)), groupIds: new Set(s.groups.map((g) => g.id)) });
  // v19 okundu bilgisi: bultenlerden ve profillerden sonra (olmayanin kaydi duser); eski oturuma alan eklenmez
  settleBulletinReads(s);
  // v19 son bilinen konum (shared/lastseen.js): eski oturumda alan yok ve eklenmez; bozuk satir duser, olmayan profil ve
  // grup isaretten cikar, kimsesi kalmayan isaret ve bos liste alanla birlikte kalkar
  if (hasOwn(s, 'lastSeen')) {
    const marks = normalizeLastSeen(s.lastSeen, { profileIds: new Set(s.profiles.map((p) => p.id)), groupIds: new Set(s.groups.map((g) => g.id)) });
    if (marks.length) s.lastSeen = marks; else delete s.lastSeen;
  }
  // SPEC-v16 6: hazir guncellemeler; eski oturumda alan yok ve eklenmez, bos liste alanla birlikte kalkar. Bultenden sonra:
  // bir bultene bagli gorsel pakette ikinci kez sahiplenilmez.
  if (hasOwn(s, 'prepared')) {
    const prepared = normalizePrepared(s.prepared, { profileIds: new Set(s.profiles.map((p) => p.id)), groupIds: new Set(s.groups.map((g) => g.id)), bulletins: s.bulletins });
    if (prepared.length) s.prepared = prepared; else delete s.prepared;
  }
  // SPEC-v14 2.1: geri sayim; eski oturumda alan yok ve eklenmez. Bozuk ya da bitisi 12 saatten eski olan duser.
  if (hasOwn(s, 'timer')) {
    const timer = normalizeTimer(s.timer, Date.now());
    if (timer) s.timer = timer; else delete s.timer;
  }
  settleBacks(s); // v50: son geri donus haberi
  s.snapshots = s.snapshots.filter((n) => isObj(n)).map((n) => ({
    ...n,
    name: typeof n.name === 'string' ? n.name : '',
    nameEn: typeof n.nameEn === 'string' ? n.nameEn : '',
  }));
  return s;
}

// ---------------------------------------------------------------- op'lar

const H = {};

// ---- ogeler

// 14 Aralik (kullanici karari): duzenleme izinli tarafa oge ya da nokta kotasi YOK. Eskiden taraf basina 600 oge,
// 100 000 toplam nokta ve oge basina 10 000 nokta siniri vardi; bir tarafa 50-100 kisi girdiginden kaldirildi. Delege
// artik Kriz Masasiyla ayni sinirlara tabidir: oge basina LIMITS.coords (shared/schema.js) ve asagidaki komite tavani.

// Oturum buyukluk tavani (gece denetimi Y-1): Kriz Masasi dahil herkes icin, komitenin tamami icin. Giris istemeyen
// komite acmada acan kisi Kriz Masasi oldugundan sinirsiz buyuyen oturum butun sunucuyu durduruyordu. Tavanlar gercek
// kullanimin cok ustunde (en buyuk ornek KML birkac bin nokta); yalniz buyuten islem reddedilir, kucultme ve geri
// yukleme her zaman gecer.
export const SESSION_MAX_ITEMS = 20000;
export const SESSION_MAX_COORDS = 3000000;
// Gece dogrulamasi O-1: nokta tavani ulke degisikliklerinin sekillerini (geometry ve taslak geometry) de sayar; ayrica
// kayit sayilari ve metin hacmi. Gercek kullanim: haritada 242 ulke, komitede onlarca katman ve profil, birkac yuz
// ogede birkac bin karakter aciklama. Tavanlar bunun en az on kati.
export const SESSION_MAX_TEXT = 20000000; // oge ve ulke metin alanlarinin (baslik, ad, aciklama, gorsel adresi) toplam karakteri

// Normalize edilmis geometrideki koordinat cifti sayisi
function pointCount(g) {
  const walk = (c) => (Array.isArray(c) ? (typeof c[0] === 'number' ? 1 : c.reduce((n, x) => n + walk(x), 0)) : 0);
  return g && typeof g === 'object' ? walk(g.coordinates) : 0;
}

const SIZE_TEXT_KEYS = ['title', 'titleEn', 'name', 'nameEn', 'description', 'descriptionEn', 'imageUrl'];
function textCount(o) {
  if (!o || typeof o !== 'object') return 0;
  let n = 0;
  for (const k of SIZE_TEXT_KEYS) if (typeof o[k] === 'string') n += o[k].length;
  return n;
}

// Oge ya da ulke kaydi -> { coords, text }. Kayitlar yerinde degistirilmez (her degisiklik yeni nesne), bu yuzden
// olcu nesne basina bir kez hesaplanir; tavan denetimi her op'ta butun koordinatlari yeniden saymaz. Ulke kaydinda
// taslak (pending) da sayilir: yayinlanana kadar ikinci bir sekil ve ad tasir.
const entitySizes = new WeakMap();
function sizeOf(e) {
  if (!e || typeof e !== 'object') return { coords: 0, text: 0 };
  let m = entitySizes.get(e);
  if (!m) {
    m = { coords: pointCount(e.geometry), text: textCount(e) };
    if (e.pending && typeof e.pending === 'object') {
      m.coords += pointCount(e.pending.geometry);
      m.text += textCount(e.pending);
    }
    entitySizes.set(e, m);
  }
  return m;
}
function pointsOfItem(it) { return sizeOf(it).coords; }
function textOfItem(it) { return sizeOf(it).text; }

export function sessionSize(s) {
  let coords = 0;
  let text = 0;
  for (const it of s.items) { const m = sizeOf(it); coords += m.coords; text += m.text; }
  const countries = isObj(s.countries) ? Object.values(s.countries) : [];
  for (const ov of countries) { const m = sizeOf(ov); coords += m.coords; text += m.text; }
  return {
    items: s.items.length,
    coords,
    text,
    countries: countries.length,
    layers: Array.isArray(s.layers) ? s.layers.length : 0,
    profiles: Array.isArray(s.profiles) ? s.profiles.length : 0,
    groups: Array.isArray(s.groups) ? s.groups.length : 0,
  };
}

// SPEC-v37 4.1: Kriz Masasi payi. Delegenin buyuten islemi komite tavanlarinin %90'inda durur; kalan pay yalniz Kriz Masasinin.
// Taraf kotasi degildir (komite geneli): tek delegenin komiteyi kilitlemesini onler. Kucultme ve silme her zaman gecer.
export const STAFF_RESERVE_SHARE = 0.9;
const STAFF_RESERVE_TEXT = {
  items: ['Komite neredeyse dolu; yeni öğe için Kriz Masasına başvurun', 'The committee is almost full; ask the Crisis Staff to add new items'],
  coords: ['Komite neredeyse dolu (nokta sınırı); daha büyük şekil için Kriz Masasına başvurun',
    'The committee is almost full (point limit); ask the Crisis Staff for larger shapes'],
  text: ['Komite neredeyse dolu (metin sınırı); daha uzun metin için Kriz Masasına başvurun',
    'The committee is almost full (text limit); ask the Crisis Staff for longer text'],
};

// addItems: eklenecek oge sayisi; addCoords / addText: eklenecek (ya da buyuyen) koordinat ve metin karakteri sayisi.
// Buyumeyen islem hic sorulmaz; tavanin ustundeki eski oturumda da kucultme ve silme gecer. P: islemi yapan profil; verilmezse
// (yalniz Kriz Masasi islemleri, or. birlik bolme) ya da Kriz Masasi ise tavanin tamami, oteki profilde %90'i (SPEC-v37 4.1).
function checkSessionCap(s, addItems, addCoords, addText = 0, P = null) {
  if (addItems <= 0 && addCoords <= 0 && addText <= 0) return;
  const now = sessionSize(s);
  if (P && !isAdmin(P)) {
    const share = (max) => Math.floor(max * STAFF_RESERVE_SHARE);
    if (addItems > 0 && now.items + addItems > share(SESSION_MAX_ITEMS)) fail(...STAFF_RESERVE_TEXT.items);
    if (addCoords > 0 && now.coords + addCoords > share(SESSION_MAX_COORDS)) fail(...STAFF_RESERVE_TEXT.coords);
    if (addText > 0 && now.text + addText > share(SESSION_MAX_TEXT)) fail(...STAFF_RESERVE_TEXT.text);
    return;
  }
  if (addItems > 0 && now.items + addItems > SESSION_MAX_ITEMS) {
    fail(`Bu komitede en fazla ${SESSION_MAX_ITEMS} öğe olabilir; yenisi için eskilerden silin`,
      `This committee can have at most ${SESSION_MAX_ITEMS} items; delete old ones to add more`);
  }
  if (addCoords > 0 && now.coords + addCoords > SESSION_MAX_COORDS) {
    fail(`Bu komitenin öğelerinde ve ülke şekillerinde toplam en fazla ${SESSION_MAX_COORDS} nokta olabilir; eskilerden silin ya da şekilleri sadeleştirin`,
      `This committee's items and country shapes can have at most ${SESSION_MAX_COORDS} points in total; delete old ones or simplify the shapes`);
  }
  if (addText > 0 && now.text + addText > SESSION_MAX_TEXT) {
    fail(`Bu komitenin başlık ve açıklamalarında toplam en fazla ${SESSION_MAX_TEXT} karakter olabilir; uzun açıklamaları kısaltın ya da eski öğeleri silin`,
      `This committee's titles and descriptions can have at most ${SESSION_MAX_TEXT} characters in total; shorten long descriptions or delete old items`);
  }
}

// SPEC-v25 1.9: kopyanin kaynak kimlikleri (istek sirasiyla) ya da null: copyOf yok ya da pano baska komitenin. Uzunluk tutmazsa ret
export function copySources(s, op, n) {
  if (op.copyOf === undefined || op.copyOf === null) return null;
  if (!Array.isArray(op.copyOf) || op.copyOf.length !== n || !op.copyOf.every((x) => typeof x === 'string')) {
    fail('Kopyanın kaynak listesi geçersiz', 'The source list of the copy is invalid');
  }
  return op.copySid === s.id ? op.copyOf : null;
}

// SPEC-v42 3.3: ikon, birlik turu ve birlik tek islemde dogar: { item, unitType, count }. Ayni katalog kaydindan tur komitede varsa o
// kullanilir (iki hizli koyus iki tur acmaz). Biri gecersizse hicbiri yazilmaz; geri al ucunu birlikte kaldirir
function createWithType(s, P, op, r) {
  const before = s.unitTypes;
  const { unitType, count, ...rest } = op;
  let have = isObj(unitType) && unitType.catalogId ? s.unitTypes.find((u) => u.catalogId === unitType.catalogId) : null;
  const made = { changed: { unitTypes: new Set() } };
  try {
    if (!have) {
      H['unitType:create'].fn(s, P, { unitType }, made);
      have = made.data.unitType;
    }
    H['item:create'].fn(s, P, { ...rest, item: isObj(op.item) ? { ...op.item, forces: [{ typeId: have.id, count }] } : op.item }, r);
  } catch (e) {
    s.unitTypes = before;
    throw e;
  }
  for (const id of made.changed.unitTypes) r.changed.unitTypes.add(id);
}

// v49 H-8: yeni ogenin sekli -180..180 dunyasina getirilir (harita birkac tur cevrilmisken cizilen de). Var olan oge kendi
// cercevesinde kalir, yalniz kabul edilen araligin disina tasinan geri gelir. Bozuk sekil oldugu gibi doner, normalizeItem reddeder.
function homed(geometry, { onlyFar = false } = {}) {
  try {
    const b = onlyFar ? geometryBounds(geometry) : null;
    return onlyFar && (!b || (b[0] >= -LNG_LIMIT && b[2] <= LNG_LIMIT)) ? geometry : homeGeometry(geometry);
  } catch { return geometry; }
}

H['item:create'] = { admin: false, fn(s, P, op, r) {
  if (op.unitType !== undefined && isAdmin(P)) { createWithType(s, P, op, r); return; }
  const raw = op.item;
  if (!isObj(raw)) fail('Öğe bilgisi eksik', 'Item data is missing');
  checkTextTypes(raw, ITEM_TEXT_FIELDS);
  const admin = isAdmin(P);
  const input = { ...raw };
  if (!admin) {
    if (P.role !== 'delegate' || !P.canEdit) fail('Öğe oluşturma yetkiniz yok', 'You are not allowed to create items');
    if (!DELEGATE_CREATE_TYPES.includes(raw.type)) fail('Bu öğe tipini oluşturamazsınız', 'You cannot create this item type');
    const layer = layerById(s, raw.layerId);
    if (!layer || !layerVisibleTo(s, P, layer)) fail('Katman bulunamadı', 'Layer not found');
    if (layer.locked) fail('Bu katman kilitli', 'This layer is locked');
    delete input.id;
    delete input.createdAt;
    input.createdBy = P.id;
    input.editors = [];
    delete input.linked; // birlikte yayin baglari yalniz Kriz Masasinin (D V-3)
    for (const k of WAR_ITEM_FIELDS) delete input[k]; // savas alanlari yalniz Kriz Masasinin (SPEC-v5 1)
    delete input.economy; // SPEC-v35 1.5: ekonomik tesis yalniz Kriz Masasinin (delege kendi butcesine para yazan ikon kuramaz)
    input.visibility = { mode: 'custom', allowedProfiles: [P.id], allowedGroups: [] };
  } else {
    if (!ITEM_TYPES.includes(raw.type)) {
      const ty = clampStr(raw.type, 20);
      fail(`Bilinmeyen öğe tipi: ${ty}`, `Unknown item type: ${ty}`);
    }
    input.createdBy = P.id;
    if (Array.isArray(raw.editors)) {
      const pids = existingProfileIds(s);
      input.editors = raw.editors.filter((x) => pids.has(x));
    }
    checkWarFields(s, raw.type, input);
    checkEconomyFields(s, raw.type, input);
    // SPEC-v25 1.9: tohum ve kesin sayi listesi yalniz unit:split ve komutanlik islemlerinden; bag yalniz bu komitenin kopyasinda
    delete input.intelSeed;
    delete input.forcesFor;
    const from = copySources(s, op, 1);
    if (!from) delete input.commandId;
    // SPEC-v27 1.7 b: sira kaydi istekten hic okunmaz (rowOrder ve v26 command.order); bu komitenin kopyasinda kaynak ogeninki
    // sunucuda alinir: v26 kaydi komutanlik kopyasinda command.order olarak (v26 gibi), oteki kopyada rowOrder'a katilir
    delete input.rowOrder;
    delete input.siege; // SPEC-v44 1.5: yalniz oyun tarihiyle yazilir
    delete input.toll; // SPEC-v47 C5: yalniz battle:apply yazar
    if (isObj(input.command)) input.command = keepOrder(null, input.command);
    const source = from ? s.items.find((it) => it.id === from[0]) : null;
    const legacy = source ? legacyOf(source) : null;
    if (legacy && isObj(input.command)) input.command = { ...input.command, order: legacy }; // birinci kat: v26 ile ayni (SPEC-v27 1.7 b)
    const order = source ? normalizeOrder(legacy && !isObj(input.command) ? joinOrders([legacy], [source.rowOrder]) : source.rowOrder) : null;
    if (order) input.rowOrder = order;
  }
  input.geometry = homed(input.geometry);
  const item = wrap(() => normalizeItem(input, { layerIds: layerIdSet(s) }));
  if (admin && item.command) checkCommandCap(s);
  if (item.commandId && !r.many && !linkOk(item, (id) => s.items.find((x) => x.id === id))) delete item.commandId;
  checkSessionCap(s, 1, pointsOfItem(item), textOfItem(item), P);
  if (paletteIdsOf(item).length) {
    checkPaletteRefs(item, admin ? paletteIdSet(s) : new Set(visiblePalette(s, P).map((c) => c.id)));
  }
  item.id = uniqueIdIn(new Set(s.items.map((i) => i.id)), item.id, 'i');
  s.items.push(item);
  r.changed.items.add(item.id);
  r.target = item.id;
  setTitle(r, item.title, item.titleEn, item.type);
  r.data = { item: admin ? item : viewOfItem(P, item, layerById(s, item.layerId), s.unitTypes, intelSaltOf(s), econContextFor(s, P)) };
} };

H['item:update'] = { admin: false, fn(s, P, op, r) {
  const idx = s.items.findIndex((i) => i.id === op.id);
  if (idx < 0) fail('Öğe bulunamadı', 'Item not found');
  const old = s.items[idx];
  const oldLayer = layerById(s, old.layerId);
  const admin = isAdmin(P);
  // Delege icin once gorunurluk: goremedigi oge her durumda "bulunamadi" (denetim A-3, varlik kahini olmasin)
  if (!admin && !canSeeEntity(P, old, oldLayer)) fail('Öğe bulunamadı', 'Item not found');
  if (!isObj(op.patch)) fail('Değişiklik bilgisi eksik', 'Change data is missing');
  checkTextTypes(op.patch, ITEM_TEXT_FIELDS);
  let patch;
  if (!admin) {
    if (!canEditEntity(P, old)) fail('Bu öğeyi düzenleme yetkiniz yok', 'You are not allowed to edit this item');
    if (oldLayer && oldLayer.locked) fail('Bu katman kilitli', 'This layer is locked');
    patch = pickFields(op.patch, DELEGATE_ITEM_FIELDS);
    // son-kabul D-2: izinli alan kalmadiysa sessizce "ok" donup gunluge yazmak yerine reddet (rev ve gunluk yok)
    if (!Object.keys(patch).length) fail(NO_FIELD_RIGHT_TR, NO_FIELD_RIGHT_EN);
  } else {
    patch = { ...op.patch };
    for (const k of ['id', 'type', 'createdAt', 'createdBy', 'updatedAt']) delete patch[k];
    if (Array.isArray(patch.editors)) {
      const pids = existingProfileIds(s);
      patch.editors = patch.editors.filter((x) => pids.has(x));
    }
    // SPEC-v22: embarked anahtari olmayan satir eski hava grubunu korur (eski istemci); embarked: null kaldirir
    // Duzeltme U-1: yalniz ucak gemisi satirina tasinir; eski gecersiz durum kotuye gitmedikce yamayi kilitlemez (oldForces)
    // SPEC-v25 1.10: panelin yamasi bir onceki birlik listesine gore yazildi; arada bolundu ya da degistiyse birim cogaltmaz
    if (hasOwn(patch, 'forces') && op.expectForces !== undefined && op.expectForces !== null && op.expectForces !== forcesStamp(old.forces)) {
      fail(SPLIT_TEXT.changed.tr, SPLIT_TEXT.changed.en);
    }
    if (Array.isArray(patch.forces)) patch.forces = keepEmbarked(old.forces, patch.forces, s.unitTypes);
    checkWarFields(s, old.type, patch, old.forces, old.payer);
    checkEconomyFields(s, old.type, patch, old.economy);
    checkCommandPatch(s, old, patch);
    delete patch.cover; // SPEC-v44 1.7: yalniz ikonla birlikte dogar
    delete patch.siege; // SPEC-v44 1.5: yalniz oyun tarihiyle yazilir
    delete patch.toll; // SPEC-v47 C5: yalniz battle:apply yazar
    delete patch.rowOrder; // SPEC-v27 1.7: sira kaydi yamadan okunmaz; eskisi kalir (normalizeItem satirlarin tasidigini atar)
  }
  if (typeof patch.title === 'string' && patch.title !== old.title && !hasOwn(patch, 'titleEn')) patch.titleEn = ''; // SPEC-v48 A2: eski Ingilizce ad kalmaz
  delete patch.listOrder; // SPEC-v31 3: panel sirasi yalniz item:reorder'dan; eskisi kalir (katman degisirse applyOp duzeltir)
  if (patch.geometry) patch.geometry = homed(patch.geometry, { onlyFar: true });
  const merged = mergeItemPatch(old, patch);
  const item = inheritOnLayerMove(old, wrap(() => normalizeItem(merged, { layerIds: layerIdSet(s) })), patch);
  if (isCommand(item) && !isCommand(old)) {
    if (!item.factionId) fail(SPLIT_TEXT.party.tr, SPLIT_TEXT.party.en);
    checkCommandCap(s);
    checkTier(s.items, item);
  }
  if (paletteIdsOf(item).length) {
    // Delege yalniz zaten gorebildigi etiketleri kullanabilir (gizli etiketin adi ona boyle sizmasin)
    checkPaletteRefs(item, admin ? paletteIdSet(s) : new Set(visiblePalette(s, P).map((c) => c.id)), 'fail', old);
  }
  if (item.title !== old.title || item.titleEn !== old.titleEn) delete item.cover; // SPEC-v44 1.7: elle verilen ada dokunulmaz
  item.id = old.id;
  item.createdAt = old.createdAt;
  item.createdBy = old.createdBy;
  // son-kabul D-2: delegenin yamasi ogede hicbir seyi degistirmiyorsa (yalniz izinsiz alanlar ya da ayni degerler)
  // rev ve gunluk kaydi olusmaz; istemci iki dilli hatayi gosterir
  if (!admin && sameContent(old, item)) fail(NO_FIELD_RIGHT_TR, NO_FIELD_RIGHT_EN);
  // SPEC-v36 3: delege etkili ikonun durumunu degistiremez, onu tasiyamaz (normalize sonrasi karsilastirilir: ayni degeri yeniden
  // gonderen tam yama gecer)
  if (!admin && isObj(old.economy) && ((item.status || '') !== (old.status || '') || stableJson(item.geometry) !== stableJson(old.geometry))) {
    fail(ECON_LOCK_EDIT[0], ECON_LOCK_EDIT[1]);
  }
  checkSessionCap(s, 0, pointsOfItem(item) - pointsOfItem(old), textOfItem(item) - textOfItem(old), P);
  // Yalniz delegenin gormedigi savas alanlari degistiyse onun kopyasi (updatedAt dahil) ayni kalir: yama gitmez
  // SPEC-v35 1.5: tesis rakamlari da delegeye gitmez (yalniz sahibin delegasyonuna); yalniz onlar degistiyse damga korunur. v49 D-1: gorunurluk,
  // duzenleyen ve bag da
  if (admin && keepsStamp(s, old, item)) item.updatedAt = old.updatedAt;
  s.items[idx] = item;
  r.changed.items.add(item.id);
  r.target = item.id;
  setTitle(r, item.title, item.titleEn, item.type);
  r.data = { item: admin ? item : viewOfItem(P, item, layerById(s, item.layerId), s.unitTypes, intelSaltOf(s), econContextFor(s, P)) };
} };

// SPEC-v46 1: giderini odeyen ulke: ulke kodu, devlet, '-' (kimse) ya da null (tarafinin ulkesi)
function checkPayer(s, type, input) {
  const { payer } = input;
  if (payer === null || payer === '') return;
  if (type !== 'marker') fail('Birlikler yalnız ikonlara eklenebilir', 'Units can only be added to icons');
  if (isItemOwner(payer)) { if (!stateIdsOf(s.items).has(payer)) input.payer = null; } // silinmis devlet yok sayilir (kopya, baska komitenin panosu)
  else if (payer !== '-' && !(isOwnerValue(payer) && countryNameOf(payer))) fail('Gideri ödeyecek ülke bulunamadı', 'The country that pays the cost was not found');
}

// SPEC-v25 1.8: bagin yolu command:assign; tohum yazilmaz, forcesFor yalniz kaldirilir; baglisi olan komutanlik buradan kaldirilamaz
function checkCommandPatch(s, old, patch) {
  delete patch.commandId;
  delete patch.intelSeed;
  if (hasOwn(patch, 'forcesFor') && patch.forcesFor !== null) delete patch.forcesFor;
  if (patch.command === undefined) { delete patch.command; return; }
  if (patch.command !== null && !isObj(patch.command)) fail('Komutanlık bilgisi geçersiz', 'The command data is invalid');
  if (isObj(patch.command)) patch.command = keepOrder(old.command, patch.command); // SPEC-v26 3: sira kaydi yamadan yazilmaz, eskisi kalir
  if (patch.command === null && isCommand(old) && s.items.some((it) => it.commandId === old.id)) {
    fail("Bağlı birlikleri olan komutanlık buradan kaldırılamaz; Komutanlığı kaldır'ı kullanın",
      'A command with attached units cannot be removed here; use Remove command');
  }
}

function checkWarFields(s, type, input, oldForces = null, oldPayer = undefined) {
  warOf(s);
  const { factionId, forces, forcesHidden } = input;
  // Onarilabilir araclar ve iyilesen yaralilar var olan birlik turune, istihbarat listesi var olan profil/gruba isaret eder
  if (input.repairs !== undefined && input.repairs !== null) {
    if (!Array.isArray(input.repairs)) fail('Onarılabilir araç listesi geçersiz', 'The repairable vehicle list is invalid');
    const known = new Set(s.unitTypes.map((u) => u.id));
    if (input.repairs.some((row) => !isObj(row) || !known.has(row.typeId))) fail('Birlik türü bulunamadı', 'Unit type not found');
  }
  if (input.recovering !== undefined && input.recovering !== null) {
    if (!Array.isArray(input.recovering)) fail('İyileşen yaralı listesi geçersiz', 'The list of recovering wounded is invalid');
    const known = new Set(s.unitTypes.map((u) => u.id));
    if (input.recovering.some((row) => !isObj(row) || !known.has(row.typeId))) fail('Birlik türü bulunamadı', 'Unit type not found');
  }
  if (isObj(input.intel)) input.intel = cleanParties(input.intel, existingProfileIds(s), existingGroupIds(s)) || undefined;
  const extras = (FORT_SET.has(input.fort) || input.cutOff === true || input.shaken === true || (Array.isArray(input.repairs) && input.repairs.length)
    || (Array.isArray(input.recovering) && input.recovering.length)
    || isObj(input.intel) || (Number(input.ammo) < 100) || Number(input.veterancy) > 0 || Number(input.battles) > 0);
  if (type !== 'marker' && extras) fail('Birlikler yalnız ikonlara eklenebilir', 'Units can only be added to icons');
  const hasFaction = factionId !== undefined && factionId !== null && factionId !== '';
  const hasForces = forces !== undefined && forces !== null;
  if (input.payer !== undefined && input.payer !== oldPayer) checkPayer(s, type, input);
  if (hasFaction && !s.factions.some((f) => f.id === factionId)) fail('Taraf bulunamadı', 'Party not found');
  if (hasForces) {
    if (!Array.isArray(forces)) fail('Birlik listesi geçersiz', 'The unit list is invalid');
    if (forces.length > LIMITS.forceLines) {
      fail(`Bir ikonda en fazla ${LIMITS.forceLines} birlik satırı olabilir`, `An icon can have at most ${LIMITS.forceLines} unit rows`);
    }
    const known = new Set(s.unitTypes.map((u) => u.id));
    for (const row of forces) {
      if (!isObj(row) || !known.has(row.typeId)) fail('Birlik türü bulunamadı', 'Unit type not found');
    }
    // SPEC-v22: ucak gemisinin hava grubu (tur, kategori, kapasite)
    const wingError = checkEmbarked(normalizeForces(forces), s.unitTypes, oldForces);
    if (wingError) fail(wingError.tr, wingError.en);
  }
  if (type !== 'marker' && (hasFaction || (hasForces && forces.length) || forcesHidden === true)) {
    fail('Birlikler yalnız ikonlara eklenebilir', 'Units can only be added to icons');
  }
}

// SPEC-v35 1.5: ekonomik tesis alani (yalniz Kriz Masasi yolu). Yoksa ya da null (kaldir) ise sorulmaz. Yalniz ikonda; tur
// bilinmeli; sahip gecerli bir ulke kodu ya da var olan devlet ogesi; gelir ve gider sifir ya da pozitif sayi.
// Duzeltme K4: degismeyen sahip yeniden aranmaz (oldEconomy). Silinen ya da sablona gelmeyen devlete ait tesis, sahibi
// degistirilmeden duzenlenebilir (devlet silmesi geri alinabilir; sahip kendiliginden silinmez).
function checkEconomyFields(s, type, input, oldEconomy = null) {
  const e = input.economy;
  if (e === undefined || e === null) return;
  if (type !== 'marker') fail('Ekonomik tesis yalnız ikonlara eklenebilir', 'An economic facility can only be added to icons');
  if (!isObj(e)) fail('Tesis bilgisi geçersiz', 'The facility data is invalid');
  if (!ECONOMY_KIND_KEYS.includes(e.kind)) fail('Tesis türü geçersiz', 'The facility kind is invalid');
  if (e.owner !== undefined && e.owner !== null && e.owner !== '') {
    if (!isOwnerValue(e.owner)) fail('Tesisin sahibi geçersiz', 'The facility owner is invalid');
    const kept = isObj(oldEconomy) && oldEconomy.owner === e.owner; // bugunku kayit zaten bu sahibi tasiyor
    if (!kept && isItemOwner(e.owner)) {
      const it = s.items.find((i) => i.id === e.owner);
      if (!it || it.type !== 'polygon' || it.kind !== 'state') fail('Tesisin sahibi olan ülke bulunamadı', 'The country that owns the facility was not found');
    } else if (!kept && !countryNameOf(e.owner)) fail(`Ülke bulunamadı: ${e.owner}`, `Country not found: ${e.owner}`);
  }
  for (const k of ['income', 'upkeep']) {
    const v = e[k];
    if (v === undefined || v === null) continue;
    if (!(typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e15)) {
      fail('Aylık gelir ve gider sıfır ya da pozitif bir sayı olmalı', 'Monthly income and expense must be zero or a positive number');
    }
  }
  if (e.note !== undefined && e.note !== null && typeof e.note !== 'string') fail('Tesis notu metin olmalı', 'The facility note must be text');
  // SPEC-v36 2.1: etki listesi dizi, satirlari nesne olmali; icerik normalizeEconomy'de kirpilir (hedef beyaz listede, en cok 8)
  if (e.effects !== undefined && e.effects !== null && (!Array.isArray(e.effects) || !e.effects.every(isObj))) {
    fail('Etki listesi geçersiz', 'The effect list is invalid');
  }
}

// SPEC-v36 3: ulkeye etkisi olan (economy alani olan) ikonun durumu, konumu ve varligi yalniz Kriz Masasinin
const ECON_LOCK_EDIT = ['Bu ikonun ülkeye etkisi var; yalnız Kriz Masası değiştirebilir', 'This icon has an effect on a country; only the Crisis Staff can change it'];
const ECON_LOCK_DELETE = ['Bu ikonun ülkeye etkisi var; yalnız Kriz Masası silebilir', 'This icon has an effect on a country; only the Crisis Staff can delete it'];

const NO_FIELD_RIGHT_TR = 'Bu alanları değiştirme yetkiniz yok';
const NO_FIELD_RIGHT_EN = 'You are not allowed to change these fields';

H['item:delete'] = { admin: false, fn(s, P, op, r) {
  const idx = s.items.findIndex((i) => i.id === op.id);
  if (idx < 0) fail('Öğe bulunamadı', 'Item not found');
  const old = s.items[idx];
  if (!isAdmin(P)) {
    if (!canSeeEntity(P, old, layerById(s, old.layerId))) fail('Öğe bulunamadı', 'Item not found');
    if (P.role !== 'delegate' || old.createdBy !== P.id) {
      fail('Yalnız kendi oluşturduğunuz öğeleri silebilirsiniz', 'You can only delete items you created');
    }
    // Silme, olusturma ve duzenleme ile ayni izne bagli (son-guvenlik Y-1): canEdit geri alinan delege kendi
    // ogesini de silemez; editors listesi silme hakki vermez (yukaridaki createdBy sarti).
    if (!P.canEdit) fail('Öğe silme yetkiniz yok', 'You are not allowed to delete items');
    // SPEC-v25 1.11: komutanlik yapilan ikon (bagli olup olmadigina bakilmaz)
    if (isCommand(old)) fail('Bu öğeyi yalnız Kriz Masası silebilir', 'Only Crisis Staff can delete this item');
    // SPEC-v36 3: ulkeye etkisi olan ikon
    if (isObj(old.economy)) fail(ECON_LOCK_DELETE[0], ECON_LOCK_DELETE[1]);
    const layer = layerById(s, old.layerId);
    if (layer && layer.locked) fail('Bu katman kilitli', 'This layer is locked');
  }
  s.items.splice(idx, 1);
  r.changed.items.add(old.id);
  r.target = old.id;
  setTitle(r, old.title, old.titleEn, old.type);
  r.data = {};
} };

const BULK_FIELDS = ['layerId', 'visibility', 'status', 'editors', 'style', 'icon', 'factionId', 'payer', 'cutOff'];
// SPEC-v37 2.4: tarafsiz ikonun sabit notr rengi (sorulmaz)
export const NEUTRAL_ICON_COLOR = '#64748b';

// SPEC-v37 2.3 / 2.9: taraf secilince ikon tarafin rengine boyanir (etiket bagi, ikinci renk, desen ve yazi rengi kalkar);
// tarafsiz (faction null) ikon notr gri. Doner: icon yamasi (var olan icon yamasinin ustune)
function followsOldFaction(s, item) {
  const f = item.factionId ? s.factions.find((x) => x.id === item.factionId) : null;
  const ic = isObj(item.icon) ? item.icon : {};
  return !!f && !ic.paletteId && String(ic.color || '').toLowerCase() === String(f.color || '').toLowerCase();
}

function factionIcon(base, faction) {
  return { ...(isObj(base) ? base : {}), paletteId: '', color: faction ? faction.color : NEUTRAL_ICON_COLOR, color2: '', pattern: 'solid', fg: '' };
}

// patch.style / patch.icon kismi birlestirilir (or. { style:{ paletteId }, icon:{ paletteId } });
// icon yalniz marker ogelerine uygulanir.
// SPEC-v37 2.9: patch.factionId (yalniz Kriz Masasi; islem zaten admin): var olan ordulu tarafin kimligi ya da '' (tarafsiz).
// Ikonlarda tek ikondaki item:update kurallari aynen: taraf var olmali, ikon tarafin rengine boyanir; tarafi degisen komutanlik ve
// birliklerin gecersiz kalan baglari applyOp'ta (settleLinks) ayni adimda kalkar. SPEC-v38 Kisim 2: ok, cizgi, alan ve menzil
// tek oge panelindeki taraf cipi gibi tarafin rengine boyanir (partyStyle; factionId yazilmaz); tarafsizda yalniz bir tarafin
// rengini tasiyan stil notr griye doner. Metin atlanir. Hepsi tek geri al adimi.
H['items:bulkUpdate'] = { admin: true, fn(s, P, op, r) {
  if (isObj(op.reveal)) { revealItems(s, op, r); return; } // SPEC-v49 P-3: "Kendi tarafı görsün"
  if (!Array.isArray(op.ids) || !op.ids.length) fail('Öğe listesi boş', 'The item list is empty');
  if (!isObj(op.patch)) fail('Değişiklik bilgisi eksik', 'Change data is missing');
  const patch = pickFields(op.patch, BULK_FIELDS);
  checkTextTypes(patch, [['layerId', 'Katman', 'Layer'], ['factionId', 'Taraf', 'Party']]);
  let faction;
  if (hasOwn(patch, 'factionId')) {
    if (patch.factionId === null || patch.factionId === '') faction = null;
    else {
      faction = s.factions.find((f) => f.id === patch.factionId);
      if (!faction) fail('Taraf bulunamadı', 'Party not found');
    }
    patch.factionId = faction ? faction.id : '';
  }
  if (hasOwn(patch, 'payer')) checkPayer(s, 'marker', patch); // birligi olmayan ogeye yazilmaz
  if (hasOwn(patch, 'cutOff') && typeof patch.cutOff !== 'boolean') delete patch.cutOff;
  for (const k of ['style', 'icon']) if (hasOwn(patch, k) && !isObj(patch[k])) delete patch[k];
  if (!Object.keys(patch).length) fail('Toplu güncellemede değiştirilebilir alan yok', 'The bulk update contains no editable field');
  if (Array.isArray(patch.editors)) {
    const pids = existingProfileIds(s);
    patch.editors = patch.editors.filter((x) => pids.has(x));
  }
  const pal = paletteIdSet(s);
  for (const k of ['style', 'icon']) {
    const pid = patch[k] && patch[k].paletteId;
    if (pid && (typeof pid !== 'string' || !pal.has(pid))) fail(...LEGEND_ROW_404);
  }
  const ids = new Set(op.ids.filter((x) => typeof x === 'string'));
  const lids = layerIdSet(s);
  const updates = [];
  // SPEC-v16 3.1 (K-1): keepVisibility: true iken katman tasimasinda her ogenin tasimadan onceki etkin gorunurlugu acik
  // deger olarak yazilir ('inherit' ise eski katmaninki kopyalanir); bayrak yokken gorunurluk yeni katmandan devralinir.
  const keepVis = op.keepVisibility === true && hasOwn(patch, 'layerId') && !hasOwn(patch, 'visibility');
  let markers = 0;
  let styled = 0;
  s.items.forEach((old, idx) => {
    if (!ids.has(old.id)) return;
    const own = { ...patch };
    if (!hasUpkeep({ ...old, status: '' })) { delete own.payer; delete own.cutOff; }
    if (keepVis && own.layerId !== old.layerId) own.visibility = effectiveVisibility(old, layerById(s, old.layerId));
    if (old.type !== 'marker') {
      delete own.icon;
      delete own.factionId;
      if (faction !== undefined && takesPartyStyle(old)) {
        styled++;
        if (faction) own.style = { ...(own.style || {}), ...partyStyle(faction.color) };
        else if (styleParty(old, s.factions)) own.style = { ...(own.style || {}), ...partyStyle(NEUTRAL_ICON_COLOR) };
      }
    } else {
      markers++;
      // tarafsiz yapilirken yalniz eski tarafin rengini izleyen ikon griye doner; elle verilmis ozel renk kalir (tek ikon
      // yolu public/js/panels/forces.js applyFaction ile ayni, inceleme D7)
      if (faction) own.icon = factionIcon(own.icon, faction);
      else if (faction === null && followsOldFaction(s, old)) own.icon = factionIcon(own.icon, null);
    }
    if (!Object.keys(own).length) return;
    const item = inheritOnLayerMove(old, wrap(() => normalizeItem(mergeItemPatch(old, own), { layerIds: lids })), own);
    item.id = old.id;
    item.createdAt = old.createdAt;
    item.createdBy = old.createdBy;
    // v12 duzeltme M-2: toplu guncelleme sekle dokunmaz; kayitli (zaten normallestirilmis) sekil nesnesi aynen kalir.
    // Geri alma gunlugu ortak sekli bir kez sayar (server/undo.js bytesOfAfter); buyuk poligonlar iki kez tutulmaz.
    if (old.geometry && item.geometry && item.geometry.type === old.geometry.type) item.geometry = old.geometry;
    // SPEC-v37 2.9: item:update ile ayni; yalniz delegenin gormedigi alan degistiyse (taraf, odeyen, ikmal; renk zaten tarafin rengi) kopyasi ayni kalir
    if (keepsStamp(s, old, item)) item.updatedAt = old.updatedAt;
    updates.push([idx, item]);
  });
  if (faction !== undefined && !markers && !styled) {
    fail('Taraf yalnız ikon, ok, çizgi ve alanlara verilebilir', 'A party can only be given to icons, arrows, lines and areas');
  }
  for (const [idx, item] of updates) { s.items[idx] = item; r.changed.items.add(item.id); }
  r.target = '';
  setTitle(r, `${updates.length} öğe`, `${updates.length} ${updates.length === 1 ? 'item' : 'items'}`);
  r.data = { count: updates.length };
} };

// ---- katmanlar

H['layer:create'] = { admin: true, fn(s, P, op, r) {
  if (op.layer !== undefined && !isObj(op.layer)) fail('Katman bilgisi geçersiz', 'Layer data is invalid');
  const raw = isObj(op.layer) ? op.layer : {};
  checkTextFields(raw, NAME_FIELDS);
  checkCountCap(s, 'layers');
  const layer = normalizeLayer(raw, maxOrder(s.layers) + 1);
  if (!Number.isFinite(raw.order)) layer.order = maxOrder(s.layers) + 1;
  layer.id = uniqueIdIn(layerIdSet(s), layer.id, 'l');
  s.layers.push(layer);
  r.changed.layers.add(layer.id);
  r.target = layer.id;
  setTitle(r, layer.name, layer.nameEn);
  r.data = { layer };
} };

H['layer:update'] = { admin: true, fn(s, P, op, r) {
  const idx = s.layers.findIndex((l) => l.id === op.id);
  if (idx < 0) fail('Katman bulunamadı', 'Layer not found');
  if (!isObj(op.patch)) fail('Değişiklik bilgisi eksik', 'Change data is missing');
  checkTextFields(op.patch, NAME_FIELDS);
  const old = s.layers[idx];
  const patch = pickFields(op.patch, ['name', 'nameEn', 'order', 'locked', 'visibility']);
  const layer = normalizeLayer({ ...old, ...patch }, old.order);
  layer.id = old.id;
  s.layers[idx] = layer;
  r.changed.layers.add(layer.id);
  if (hasOwn(patch, 'visibility')) r.broad = true;
  r.target = layer.id;
  setTitle(r, layer.name, layer.nameEn);
  r.data = { layer };
} };

H['layer:delete'] = { admin: true, fn(s, P, op, r) {
  const idx = s.layers.findIndex((l) => l.id === op.id);
  if (idx < 0) fail('Katman bulunamadı', 'Layer not found');
  const old = s.layers[idx];
  const move = op.moveItemsTo;
  const now = Date.now();
  if (move !== undefined && move !== null && move !== '') {
    if (move === old.id || !layerById(s, move)) fail('Hedef katman bulunamadı', 'Target layer not found');
    s.items = s.items.map((it) => {
      if (it.layerId !== old.id) return it;
      r.changed.items.add(it.id);
      // tasinan icerik yeni katmanin gorunurlugunu alir (SPEC-v3 7, her yoldan ayni)
      return { ...it, layerId: move, visibility: normalizeVisibility({ mode: 'inherit' }), updatedAt: now };
    });
    for (const [code, ov] of Object.entries(s.countries)) {
      if (ov.layerId !== old.id) continue;
      s.countries[code] = { ...ov, layerId: move, visibility: normalizeVisibility({ mode: 'inherit' }), updatedAt: now };
      r.changed.countries.add(code);
    }
  } else {
    s.items = s.items.filter((it) => {
      if (it.layerId !== old.id) return true;
      r.changed.items.add(it.id);
      return false;
    });
    // Ulke degisiklikleri (ornegin elle duzenlenmis bir sinir) silinmez, katmansiz kalir (S Y-5). Gorunurlugu
    // 'inherit' ise artik yalniz Kriz Masasi gorur; elle 'public'/'custom' yapilmissa o gecerli kalir.
    for (const [code, ov] of Object.entries(s.countries)) {
      if (ov.layerId !== old.id) continue;
      s.countries[code] = { ...ov, layerId: '', updatedAt: now };
      r.changed.countries.add(code);
    }
  }
  s.layers.splice(idx, 1);
  r.changed.layers.add(old.id);
  r.target = old.id;
  setTitle(r, old.name, old.nameEn);
  r.data = {};
} };

// Siralama: listede verilenler bu sirayla, listede olmayanlar eski siralariyla arkaya
function reorderList(list, ids, changedSet) {
  const existing = new Set(list.map((x) => x.id));
  const listed = [];
  for (const id of ids) if (typeof id === 'string' && existing.has(id) && !listed.includes(id)) listed.push(id);
  const rest = list.filter((x) => !listed.includes(x.id)).sort((a, b) => a.order - b.order).map((x) => x.id);
  const pos = new Map([...listed, ...rest].map((id, i) => [id, i]));
  return list.map((x) => {
    const order = pos.get(x.id);
    if (x.order === order) return x;
    changedSet.add(x.id);
    return { ...x, order };
  });
}

H['layer:reorder'] = { admin: true, fn(s, P, op, r) {
  if (!Array.isArray(op.ids)) fail('Katman sırası eksik', 'Layer order is missing');
  s.layers = reorderList(s.layers, op.ids, r.changed.layers);
  r.target = '';
  setTitle(r, 'Katman sırası', 'Layer order');
  r.data = {};
} };

// SPEC-v31 3: katman icinde oge sirasi. { layerId, ids: [yeni sirayla], moveIds?: [baska katmandan buraya gelecekler] }.
// Katmandaki BUTUN ogelere (gizliler dahil) listOrder = 0..n-1: once ids (katmanda olmayan ve yinelenen atlanir), sonra
// ids'de olmayanlar bugunku panel sirasiyla. moveIds once bugunku katman degistirme yolundan (items:bulkUpdate: gorunurluk
// yeni katmandan, butun kurallar aynen) gecer; ikisi tek islem, tek gunluk satiri, tek geri al adimidir. Degeri zaten dogru
// oge ayni nesne kalir; hicbir sey degismezse islem yazilmaz (salt okunur). updatedAt oynamaz.
H['item:reorder'] = { admin: true, fn(s, P, op, r) {
  const layer = typeof op.layerId === 'string' ? layerById(s, op.layerId) : null;
  if (!layer) fail('Katman bulunamadı', 'Layer not found');
  if (!Array.isArray(op.ids)) fail('Öğe sırası eksik', 'Item order is missing');
  if (op.moveIds !== undefined && op.moveIds !== null && !Array.isArray(op.moveIds)) fail('Taşınacak öğe listesi geçersiz', 'The list of items to move is invalid');
  if (layer.locked) fail('Bu katman kilitli', 'This layer is locked');
  // bugunku panel sirasi: katmanin ogeleri, sonra (sirasi olmayan) gelenler moveIds sirasiyla
  const current = sortByListOrder(s.items.filter((it) => it.layerId === layer.id)).map((it) => it.id);
  const byId = new Map(s.items.map((it) => [it.id, it]));
  // Duzeltme 2 B4: yinelenen kimlikler Set ile atlanir (buyuk girdide dogrusal sure)
  const moving = [];
  const movingSet = new Set();
  for (const id of Array.isArray(op.moveIds) ? op.moveIds : []) {
    const it = typeof id === 'string' ? byId.get(id) : null;
    if (it && it.layerId !== layer.id && !movingSet.has(id)) { movingSet.add(id); moving.push(id); }
  }
  if (moving.length) {
    H['items:bulkUpdate'].fn(s, P, { ids: moving, patch: { layerId: layer.id } }, r);
    r.listOrderSet = true; // applyOp'un "yeni gelene max+1" kurali bu islemde calismaz: sira burada yazilir
  }
  const members = new Set([...current, ...moving]);
  const listed = [];
  const seen = new Set();
  for (const id of op.ids) if (typeof id === 'string' && members.has(id) && !seen.has(id)) { seen.add(id); listed.push(id); }
  const pos = new Map([...listed, ...current.filter((id) => !seen.has(id)), ...moving.filter((id) => !seen.has(id))].map((id, i) => [id, i]));
  let changed = 0;
  s.items = s.items.map((it) => {
    if (it.layerId !== layer.id) return it;
    const n = pos.get(it.id);
    if (it.listOrder === n) return it;
    changed++;
    r.changed.items.add(it.id);
    return { ...it, listOrder: n };
  });
  r.listOrderSet = true;
  if (!changed && !moving.length) { r.readOnly = true; r.data = {}; return; }
  r.target = layer.id;
  setTitle(r, 'Öğe sırası', 'Item order');
  r.data = { count: changed, moved: moving.length };
} };

H['layer:applyVisibility'] = { admin: true, fn(s, P, op, r) {
  const idx = s.layers.findIndex((l) => l.id === op.id);
  if (idx < 0) fail('Katman bulunamadı', 'Layer not found');
  const old = s.layers[idx];
  const layer = { ...old, visibility: normalizeVisibility(op.visibility, { forLayer: true }) };
  s.layers[idx] = layer;
  r.changed.layers.add(layer.id);
  let count = 0;
  if (op.resetItems) {
    const now = Date.now();
    const inherit = normalizeVisibility({ mode: 'inherit' });
    s.items = s.items.map((it) => {
      if (it.layerId !== layer.id) return it;
      count++;
      r.changed.items.add(it.id);
      const next = { ...it, visibility: { ...inherit, allowedProfiles: [], allowedGroups: [] }, updatedAt: now };
      return keepsStamp(s, it, next, old, layer) ? { ...next, updatedAt: it.updatedAt } : next;
    });
    for (const [code, ov] of Object.entries(s.countries)) {
      if (ov.layerId !== layer.id) continue;
      count++;
      const next = { ...ov, visibility: { ...inherit, allowedProfiles: [], allowedGroups: [] }, updatedAt: now };
      s.countries[code] = keepsCountryStamp(s, ov, next, old) ? { ...next, updatedAt: ov.updatedAt } : next;
      r.changed.countries.add(code);
    }
  }
  r.broad = true;
  r.target = layer.id;
  setTitle(r, layer.name, layer.nameEn);
  r.data = { count };
} };

// ---- ulke degisiklikleri

const COUNTRY_FIELDS = ['name', 'nameEn', 'description', 'descriptionEn', 'style', 'geometry', 'hidden', 'visibility', 'layerId', 'linked', 'capital', 'pending', 'draftOnly', 'owner'];
// Bunlardan biri dogrudan degisirse kayit artik yalniz taslak tasiyan bir kayit degildir (draftOnly kalkar)
const COUNTRY_MAIN_FIELDS = ['name', 'nameEn', 'description', 'descriptionEn', 'style', 'geometry', 'hidden', 'layerId', 'capital', 'owner'];

function countryCode(v) {
  const code = typeof v === 'string' ? v.trim().toUpperCase() : '';
  if (!/^[A-Z0-9-]{2,8}$/.test(code)) fail('Geçersiz ülke kodu', 'Invalid country code');
  return code;
}

// v19: il degisikligi ulke degisikliginin ayni kaydidir ama ilin siniri ve baskenti degistirilemez (shared/admin1.js)
function checkProvincePatch(patch) {
  const pend = isObj(patch.pending) ? patch.pending : {};
  if ((patch.geometry !== undefined && patch.geometry !== null) || (patch.capital !== undefined && patch.capital !== null)
    || (pend.geometry !== undefined && pend.geometry !== null) || (pend.capital !== undefined && pend.capital !== null)) {
    fail('İlin sınırı ve başkenti değiştirilemez; ad, renk, görünürlük ve gizleme değiştirilebilir',
      'A province border and capital cannot be changed; its name, color, visibility and hiding can');
  }
}

// v29 (SPEC-v29 3): ilin sahibi. Yalniz il kodunda; deger gecerli bir ulke kodu ya da var olan devlet ogesi
// (kind: 'state'); null sahipligi siler (taban sahibine doner). Ana alanda ve taslakta ayni kural.
function checkOwnerPatch(s, code, patch) {
  const pend = isObj(patch.pending) ? patch.pending : {};
  for (const v of [patch.owner, pend.owner]) {
    if (v === undefined || v === null) continue;
    if (!isProvinceCode(code)) fail('Sahiplik yalnız il için yazılır', 'Ownership can only be set on a province');
    if (!isOwnerValue(v)) fail('İlin sahibi geçersiz', 'The province owner is invalid');
    if (isItemOwner(v)) {
      const it = s.items.find((i) => i.id === v);
      if (!it || it.type !== 'polygon' || it.kind !== 'state') fail('İlin sahibi olan ülke bulunamadı', 'The country that owns the province was not found');
    } else if (!countryNameOf(v)) fail(`Ülke bulunamadı: ${v}`, `Country not found: ${v}`);
  }
}

// SPEC-v29 4.1 (birlesim): eski tabanli komitede (settings.borderBase yok) ilin sahibi yazilmaz; "Eski komitede hicbir
// davranis degismez", il aktarma once gecirme ister (istemcide girisler sonuk, ayni neden). Onceden yazilmis sahiplik
// (il aktarmadan sonra gecirme geri alininca kalan) korunur; sahibe geri verme (alanin silinmesi, taslakta null) serbest.
function checkOldBaseOwner(s, old, ov) {
  if (isIlBase(s.settings) || !isProvinceCode(ov.code)) return;
  const was = old && old.owner;
  const wasPending = old && isObj(old.pending) ? old.pending.owner : undefined;
  const now = ov.owner;
  const nowPending = isObj(ov.pending) ? ov.pending.owner : undefined;
  if ((now && now !== was) || (nowPending && nowPending !== wasPending)) {
    fail('Bu komite eski sınır verisini kullanıyor; önce Hesap menüsü › Komite › Sınırları illere oturt.',
      'This committee uses the old border data; first use Account menu › Committee › Fit borders to provinces.');
  }
}

// Sahip taban sahibiyle ayniysa alan yazilmaz (bayt uyumu); taslakta "yayinda taban sahibine don" (null) olur
function dropBaseOwner(s, ov) {
  if (!isProvinceCode(ov.code)) return ov;
  const base = baseOwnerOf(ov.code, s.settings);
  let out = ov;
  if (hasOwn(out, 'owner') && (!out.owner || out.owner === base)) { out = { ...out }; delete out.owner; }
  if (out.pending && hasOwn(out.pending, 'owner') && out.pending.owner === base) out = { ...out, pending: { ...out.pending, owner: null } };
  return out;
}

H['country:update'] = { admin: true, fn(s, P, op, r) {
  const code = countryCode(op.code);
  if (!isObj(op.patch)) fail('Değişiklik bilgisi eksik', 'Change data is missing');
  if (isProvinceCode(code)) checkProvincePatch(op.patch);
  checkOwnerPatch(s, code, op.patch);
  const old = s.countries[code];
  // Katman istege bagli (SPEC-v3 2): yeni degisiklik katmansiz baslar; 'inherit' o zaman yalniz Kriz Masasi demektir
  const base = old || { code, layerId: '' };
  const lidIn = op.patch.layerId;
  if (lidIn !== undefined && lidIn !== null && typeof lidIn !== 'string') fail('Katman bulunamadı', 'Layer not found');
  checkTextTypes(op.patch, COUNTRY_TEXT_FIELDS);
  if (isObj(op.patch.pending)) checkTextTypes(op.patch.pending, COUNTRY_TEXT_FIELDS);
  const patch = pickFields(op.patch, COUNTRY_FIELDS);
  if (hasOwn(patch, 'pending') && patch.pending !== null && !isObj(patch.pending)) {
    fail('Taslak bilgisi geçersiz', 'The draft data is invalid');
  }
  const merged = { ...base, ...patch, code };
  // ana alan dogrudan degisirse kayit gercek olur: 'yalniz taslak' isareti kalkar
  if (merged.draftOnly && !Object.prototype.hasOwnProperty.call(op.patch, 'draftOnly') && COUNTRY_MAIN_FIELDS.some((k) => Object.prototype.hasOwnProperty.call(patch, k))) delete merged.draftOnly;
  if (isObj(patch.style)) merged.style = { ...(base.style || {}), ...patch.style };
  merged.pending = mergePending(base, patch);
  const ov = dropBaseOwner(s, inheritOnLayerMove(old, wrap(() => normalizeCountryOverride(merged, { layerIds: layerIdSet(s) })), patch));
  checkOldBaseOwner(s, old, ov);
  checkPaletteRefs(ov, paletteIdSet(s), 'fail', old);
  if (ov.pending && ov.pending.style) {
    const holder = { style: ov.pending.style };
    const prevStyle = old && old.pending && old.pending.style ? { style: old.pending.style } : old;
    checkPaletteRefs(holder, paletteIdSet(s), 'fail', prevStyle);
    ov.pending = { ...ov.pending, style: holder.style };
  }
  // Yalniz Kriz Masasina ait alanlar (taslak, baglar) degistiyse delegenin gordugu kopya (updatedAt dahil) ayni
  // kalir: yama gitmez, birlestirme hazirliginin zamani sizmaz
  if (!old) checkCountCap(s, 'countries');
  checkSessionCap(s, 0, sizeOf(ov).coords - sizeOf(old).coords, sizeOf(ov).text - sizeOf(old).text, P);
  if (old && keepsCountryStamp(s, old, ov)) ov.updatedAt = old.updatedAt;
  s.countries[code] = ov;
  r.changed.countries.add(code);
  // Elle yeniden gosterilen ulke, ertelenmis birlesme gizlemesiyle sonraki yayinda yine gizlenmesin (kapanis B-1)
  if (patch.hidden === false && old && old.hidden) clearHideLinks(s, code, r);
  r.target = code;
  setCountryTitle(r, ov, code, s);
  r.data = { country: ov };
} };

// country:update patch'inin taslak kismi (SPEC-v4 7). pending: null taslagi siler; nesne eski taslakla anahtar
// anahtar birlestirilir (anahtar icindeki null bir degerdir: geometry/capital icin "orijinale/varsayilana don").
// Taslaktaki kismi stil, eski taslak stili (yoksa ana stil) ile birlestirilir; istemci etkin hali
// { ...ov, ...ov.pending } diye kurdugu icin taslak stili tam stil olmali. Elle "Haritaya geri getir"
// (patch.hidden === false) taslaktaki gizlemeyi de kaldirir; yoksa Kriz Masasi ulkeyi hala gizli gorurdu.
function mergePending(base, patch) {
  const prev = isObj(base.pending) ? base.pending : null;
  let next;
  if (!hasOwn(patch, 'pending')) next = prev ? { ...prev } : null;
  else if (patch.pending === null) next = null;
  else {
    next = { ...(prev || {}), ...patch.pending };
    if (isObj(patch.pending.style)) {
      next.style = { ...((prev && prev.style) || base.style || {}), ...patch.pending.style };
    }
  }
  if (next && patch.hidden === false && hasOwn(next, 'hidden')
    && !(isObj(patch.pending) && hasOwn(patch.pending, 'hidden'))) delete next.hidden;
  return next;
}

// Taslagi ana alanlara uygular (publish:linked). Taslak degerleri zaten normalize edilmistir.
function applyPending(ov) {
  // yayinla birlikte taslak ana alanlara gecer; 'yalniz taslak' isareti de kalkar (kayit artik gercek)
  const { pending, draftOnly, ...next } = ov;
  if (!isObj(pending)) return next;
  for (const k of ['geometry', 'hidden', 'name', 'nameEn', 'style']) {
    if (hasOwn(pending, k)) next[k] = pending[k];
  }
  if (hasOwn(pending, 'capital')) {
    if (pending.capital) next.capital = pending.capital;
    else delete next.capital;
  }
  // v29: ilin sahibi; null taban sahibine doner (alan silinir)
  if (hasOwn(pending, 'owner')) {
    if (pending.owner) next.owner = pending.owner;
    else delete next.owner;
  }
  return next;
}

// Bu ulkeyi isaret eden 'hide' bag kayitlarini duz baga cevirir (bag kalir, gizleme kalkar)
function clearHideLinks(s, code, r) {
  const hits = (l) => l && l.kind === 'country' && l.id === code && l.hide;
  const strip = (e) => (Array.isArray(e.linked) && e.linked.some(hits)
    ? { ...e, linked: e.linked.map((l) => (hits(l) ? { kind: l.kind, id: l.id } : l)) }
    : null);
  for (const [c, ov] of Object.entries(s.countries)) {
    const next = strip(ov);
    if (next) { s.countries[c] = next; r.changed.countries.add(c); }
  }
  s.items = s.items.map((it) => {
    const next = strip(it);
    if (!next) return it;
    r.changed.items.add(it.id);
    return next;
  });
}

H['country:reset'] = { admin: true, fn(s, P, op, r) {
  const code = countryCode(op.code);
  const old = s.countries[code];
  if (old && isProvinceCode(code) && isOwnerValue(old.owner)) {
    // v29: aktarilmis ilin sahipligi toprakla birliktedir; "Degisiklikleri sifirla" ad, renk, gizleme ve taslagi siler,
    // yayinlanmis sahiplik (ve kimin gordugu) kalir. Sahipligi geri almak icin il geri verilir (il aktarma).
    s.countries[code] = normalizeCountryOverride({
      code, layerId: old.layerId, visibility: old.visibility, owner: old.owner, ...(old.linked ? { linked: old.linked } : {}),
    }, { layerIds: layerIdSet(s) });
    r.changed.countries.add(code);
  } else if (old) {
    delete s.countries[code];
    r.changed.countries.add(code);
  }
  r.target = code;
  setCountryTitle(r, old, code);
  r.data = {};
} };

// ---- birlikte yayin (D V-3)

// { entityKind: 'country'|'item', id, visibility }: varliga ve bagli kumenin TAMAMINA ayni gorunurlugu TEK islemde
// uygular (tek rev, tek gunluk kaydi, tek yayin; yarim yayin olmaz). Kume `linked` baglarinin gecisli kapanisidir
// (son-kabul Y-1): bolme ve Toprak aktar pes pese kullanilinca zincir A -> B -> C olur; BFS ile hepsi izlenir,
// donguler ve tekrarlar bir kez sayilir, en fazla PUBLISH_LINKED_MAX varlik (asilirsa hicbir sey yazilmaz).
// Once butun hedefler dogrulanip hesaplanir, sonra hepsi birlikte yazilir. Listede olup artik bulunmayan oge ya da
// degisikligi olmayan ulke atlanir (data.skipped). Kumede herhangi bir bag ulkeye `hide: true` diyorsa
// (son-kabul O-3, birlestirme) o ulke ayni gorunurlukle birlikte hidden:true olur. Gorunurlugu (ve gizliligi)
// zaten istenen olan varlik yeniden yazilmaz. Baglar korunur: sonraki "Herkese yayinla" yine ayni kumeyi acar.
// Istemcinin op(kind, payload) yardimcisi { kind, ...payload } gonderir; payload'daki `kind: 'country'|'item'` op
// adini ezer. Bu "ezilmis" bicim ({ kind: 'country'|'item', id, visibility }) applyOp'ta publish:linked'e cevrilir.
export const PUBLISH_LINKED_KINDS = ['country', 'item'];

// Varlik arama ve gecisli kapanis shared/linked.js'te (SPEC-v16 6: hazir guncelleme yayini ayni islevi kullanir)
const linkedTarget = sharedLinkedTarget;

const visKey = (v) => JSON.stringify(normalizeVisibility(v));
export const PUBLISH_LINKED_MAX = 200;

H['publish:linked'] = { admin: true, fn(s, P, op, r) {
  const kind = op.entityKind;
  if (!PUBLISH_LINKED_KINDS.includes(kind)) fail('Yayınlanacak varlık türü geçersiz', 'The kind of entity to publish is invalid');
  if (!isObj(op.visibility)) fail('Görünürlük bilgisi eksik', 'Visibility data is missing');
  // Gecisli kapanis (BFS). Atlanan baglar bag basina sayilir; ayni eksik varliga iki bag iki kez sayilmaz.
  const closure = linkedClosure(s, kind, op.id, PUBLISH_LINKED_MAX);
  if (!closure) {
    if (kind === 'item') fail('Öğe bulunamadı', 'Item not found');
    fail('Ülke değişikliği bulunamadı', 'Country change not found');
  }
  const vis = normalizeVisibility(op.visibility);
  const key = visKey(vis);
  if (closure.tooMany) {
    fail(`Bağlı küme çok büyük: en fazla ${PUBLISH_LINKED_MAX} varlık birlikte yayınlanabilir`,
      `The linked set is too large: at most ${PUBLISH_LINKED_MAX} entities can be published together`);
  }
  const { targets, missing, hideCodes } = closure;
  const main = targets[0];
  const skipped = missing.size;
  const now = Date.now();
  const published = [];
  const applied = [];
  for (const tg of targets) {
    const hide = tg.kind === 'country' && hideCodes.has(refKey('country', tg.id));
    const draft = tg.kind === 'country' && isObj(tg.entity.pending);
    const willHide = hide || (draft && tg.entity.pending.hidden === true);
    published.push(willHide ? { kind: tg.kind, id: tg.id, hidden: true } : { kind: tg.kind, id: tg.id });
    if (!draft && visKey(tg.entity.visibility) === key && (!hide || tg.entity.hidden === true)) continue;
    // Sira (SPEC-v4 7): once taslak ana alanlara uygulanir ve silinir, sonra gorunurluk, sonra eski hide bagi
    const base = draft ? applyPending(tg.entity) : tg.entity;
    if (draft) applied.push(tg.id);
    const next = { ...base, visibility: { ...vis, allowedProfiles: [...vis.allowedProfiles], allowedGroups: [...vis.allowedGroups] }, updatedAt: now };
    if (hide) next.hidden = true;
    if (tg.kind === 'item' ? keepsStamp(s, tg.entity, next) : keepsCountryStamp(s, tg.entity, next)) next.updatedAt = tg.entity.updatedAt;
    if (tg.kind === 'item') {
      s.items[tg.idx] = next;
      r.changed.items.add(tg.id);
    } else {
      s.countries[tg.id] = next;
      r.changed.countries.add(tg.id);
    }
  }
  const count = r.changed.items.size + r.changed.countries.size;
  if (!count) r.readOnly = true; // hepsi zaten bu gorunurlukte: rev artmaz, yayin yok
  r.target = main.id;
  if (kind === 'item') setTitle(r, main.entity.title, main.entity.titleEn, main.entity.type);
  else setCountryTitle(r, main.entity, main.id);
  r.data = { published, count, skipped, applied };
} };

// ---- renk etiketleri (paleti)

const PALETTE_FIELDS = ['name', 'nameEn', 'description', 'descriptionEn', 'color', 'color2', 'pattern', 'fg', 'public', 'order'];

H['palette:create'] = { admin: true, fn(s, P, op, r) {
  const pal = paletteOf(s);
  if (pal.length >= LIMITS.palette) {
    fail(...LEGEND_ROW_CAP());
  }
  if (!isObj(op.entry)) fail('Renk etiketi bilgisi eksik ya da geçersiz', 'Color tag data is missing or invalid');
  const raw = op.entry;
  checkTextFields(raw, PALETTE_TEXT_FIELDS);
  const entry = normalizePaletteEntry(raw, maxOrder(pal) + 1);
  if (!Number.isFinite(raw.order)) entry.order = maxOrder(pal) + 1;
  if (!entry.name && !entry.nameEn) { entry.name = 'Yeni renk etiketi'; entry.nameEn = 'New color tag'; }
  entry.id = uniqueIdIn(paletteIdSet(s), entry.id, 'c');
  s.palette = [...pal, entry];
  r.changed.palette.add(entry.id);
  r.target = entry.id;
  setTitle(r, entry.name, entry.nameEn);
  r.data = { entry };
} };

H['palette:update'] = { admin: true, fn(s, P, op, r) {
  const pal = paletteOf(s);
  const idx = pal.findIndex((c) => c.id === op.id);
  if (idx < 0) fail(...LEGEND_ROW_404);
  if (!isObj(op.patch)) fail('Değişiklik bilgisi eksik', 'Change data is missing');
  const old = pal[idx];
  checkTextFields(op.patch, PALETTE_TEXT_FIELDS);
  const entry = normalizePaletteEntry({ ...old, ...pickFields(op.patch, PALETTE_FIELDS) }, old.order);
  entry.id = old.id;
  if (!entry.name && !entry.nameEn) { entry.name = old.name; entry.nameEn = old.nameEn; }
  s.palette = pal.map((c, i) => (i === idx ? entry : c));
  r.changed.palette.add(entry.id);
  if (!entry.public) clearTagRefs(s, r, entry.id); // v24: gizlenen etiket artik tarafin lejant satiri degil
  r.target = entry.id;
  setTitle(r, entry.name, entry.nameEn);
  r.data = { entry };
} };

H['palette:delete'] = { admin: true, fn(s, P, op, r) {
  const pal = paletteOf(s);
  const entry = pal.find((c) => c.id === op.id);
  if (!entry) fail(...LEGEND_ROW_404);
  removePaletteEntry(s, r, entry);
  clearTagRefs(s, r, entry.id); // v24: silinen etiketi gosteren lejant bagi da duser
  r.target = entry.id;
  setTitle(r, entry.name, entry.nameEn);
  r.data = { count: r.changed.items.size + r.changed.countries.size };
} };

H['palette:reorder'] = { admin: true, fn(s, P, op, r) {
  if (!Array.isArray(op.ids)) fail('Renk etiketi sırası eksik', 'Color tag order is missing');
  s.palette = reorderList(paletteOf(s), op.ids, r.changed.palette);
  r.target = '';
  setTitle(r, 'Renk etiketi sırası', 'Color tag order');
  r.data = {};
} };

// ---- profiller

H['profile:create'] = { admin: true, fn(s, P, op, r, ctx) {
  const username = typeof op.username === 'string' ? op.username.trim() : '';
  if (!validUsername(username)) fail(...USERNAME_ERR);
  if (findProfileByUsername(s, username)) fail(...USERNAME_TAKEN);
  checkTextFields(op, DISPLAY_NAME_FIELDS);
  const role = op.role === undefined ? 'delegate' : op.role;
  if (!ROLES.includes(role)) fail('Geçersiz rol', 'Invalid role');
  checkPassword(op.password, role === 'admin');
  checkCountCap(s, 'profiles');
  const profile = makeProfile({
    username,
    displayName: op.displayName,
    displayNameEn: op.displayNameEn,
    role,
    passHash: ctx.passHash || hashPasswordSync(op.password),
    groupIds: cleanGroupIds(s, op.groupIds),
    canEdit: !!op.canEdit,
    color: op.color,
    index: s.profiles.length,
  });
  profile.id = uniqueIdIn(existingProfileIds(s), profile.id, 'p');
  s.profiles.push(profile);
  r.changed.profiles.add(profile.id);
  r.target = profile.id;
  setTitle(r, profile.displayName, profile.displayNameEn);
  r.data = { profile: publicProfile(profile) };
} };

H['profile:update'] = { admin: true, fn(s, P, op, r, ctx) {
  const idx = s.profiles.findIndex((p) => p.id === op.id);
  if (idx < 0) fail('Giriş bulunamadı', 'Sign-in not found');
  if (!isObj(op.patch)) fail('Değişiklik bilgisi eksik', 'Change data is missing');
  checkTextFields(op.patch, DISPLAY_NAME_FIELDS);
  const old = s.profiles[idx];
  const patch = op.patch;
  const next = { ...old, groupIds: [...(old.groupIds || [])] };
  let becameAdmin = false;
  if (hasOwn(patch, 'username')) {
    const u = typeof patch.username === 'string' ? patch.username.trim() : '';
    if (!validUsername(u)) fail(...USERNAME_ERR);
    const other = findProfileByUsername(s, u);
    if (other && other.id !== old.id) fail(...USERNAME_TAKEN);
    next.username = u;
  }
  if (hasOwn(patch, 'displayName') || hasOwn(patch, 'displayNameEn')) {
    [next.displayName, next.displayNameEn] = profileNames(
      hasOwn(patch, 'displayName') ? patch.displayName : next.displayName,
      hasOwn(patch, 'displayNameEn') ? patch.displayNameEn : next.displayNameEn,
      next.username,
    );
  }
  if (hasOwn(patch, 'role')) {
    if (!ROLES.includes(patch.role)) fail('Geçersiz rol', 'Invalid role');
    if (old.role === 'admin' && patch.role !== 'admin' && adminCount(s) <= 1) {
      fail('Son Kriz Masası (admin) hesabının rolü değiştirilemez', 'The role of the last Crisis Staff (admin) account cannot be changed');
    }
    next.role = patch.role;
    // SPEC-v15 5: Kriz Masasi profilinde acilis gorunumu olmaz; rol degisince alan duser (geri donunce eskisi gelmez)
    if (next.role === 'admin') delete next.homeView;
    becameAdmin = next.role === 'admin' && old.role !== 'admin';
  }
  if (hasOwn(patch, 'groupIds')) next.groupIds = cleanGroupIds(s, patch.groupIds);
  if (hasOwn(patch, 'canEdit')) next.canEdit = !!patch.canEdit;
  if (hasOwn(patch, 'color')) {
    if (!validColor(patch.color)) fail('Geçersiz renk', 'Invalid color');
    next.color = patch.color;
  }
  const pw = patch.password;
  if (pw !== undefined && pw !== null && pw !== '') {
    checkPassword(pw, next.role === 'admin');
    next.passHash = ctx.passHash || hashPasswordSync(pw);
    revokeProfileTokens(s, old.id);
    r.kick.push({
      profileId: old.id,
      reason: 'Şifreniz değiştirildi. Lütfen yeniden giriş yapın.',
      reasonEn: 'Your password was changed. Please sign in again.',
    });
  }
  s.profiles[idx] = next;
  // v49 F-6: ordusuz tarafin rengi girisindedir; ordulu tarafinki party:update ile degisir (partyRecolor ordulu girisi taraf saymaz)
  const worn = next.color !== old.color ? recolorWorn(s, r, [{ id: old.id, from: old.color, to: next.color }]) : {};
  if (becameAdmin) unlinkProfile(s, r, next.id); // v24 (E17): Kriz Masasi hesabi hicbir tarafin girisi degildir
  r.changed.profiles.add(next.id);
  r.target = next.id;
  setTitle(r, next.displayName, next.displayNameEn);
  r.data = { profile: publicProfile(next), ...worn };
} };

H['profile:delete'] = { admin: true, fn(s, P, op, r) {
  const idx = s.profiles.findIndex((p) => p.id === op.id);
  if (idx < 0) fail('Giriş bulunamadı', 'Sign-in not found');
  const old = s.profiles[idx];
  if (old.id === P.id) fail('Kendi hesabınızı silemezsiniz', 'You cannot delete your own account');
  if (old.role === 'admin' && adminCount(s) <= 1) {
    fail('Son Kriz Masası (admin) hesabı silinemez', 'The last Crisis Staff (admin) account cannot be deleted');
  }
  s.profiles.splice(idx, 1);
  prunePartiesAfterDelete(s, r);
  revokeProfileTokens(s, old.id);
  r.kick.push({
    profileId: old.id,
    reason: 'Girişiniz Kriz Masası tarafından silindi.',
    reasonEn: 'Your sign-in was deleted by the Crisis Staff.',
  });
  r.changed.profiles.add(old.id);
  r.target = old.id;
  setTitle(r, old.displayName, old.displayNameEn);
  r.data = {};
} };

// ---- gruplar

H['group:create'] = { admin: true, fn(s, P, op, r) {
  if (!isObj(op.group)) fail('Grup bilgisi eksik ya da geçersiz', 'Group data is missing or invalid');
  checkTextFields(op.group, NAME_FIELDS);
  checkCountCap(s, 'groups');
  const g = normalizeGroup(op.group);
  g.id = uniqueIdIn(existingGroupIds(s), g.id, 'g');
  s.groups.push(g);
  r.changed.groups.add(g.id);
  r.target = g.id;
  setTitle(r, g.name, g.nameEn);
  r.data = { group: g };
} };

H['group:update'] = { admin: true, fn(s, P, op, r) {
  const idx = s.groups.findIndex((g) => g.id === op.id);
  if (idx < 0) fail('Grup bulunamadı', 'Group not found');
  if (!isObj(op.patch)) fail('Değişiklik bilgisi eksik', 'Change data is missing');
  const old = s.groups[idx];
  checkTextFields(op.patch, NAME_FIELDS);
  const g = normalizeGroup({ ...old, ...pickFields(op.patch, ['name', 'nameEn', 'color']) });
  g.id = old.id;
  s.groups[idx] = g;
  r.changed.groups.add(g.id);
  r.target = g.id;
  setTitle(r, g.name, g.nameEn);
  r.data = { group: g };
} };

H['group:delete'] = { admin: true, fn(s, P, op, r) {
  const idx = s.groups.findIndex((g) => g.id === op.id);
  if (idx < 0) fail('Grup bulunamadı', 'Group not found');
  const old = s.groups[idx];
  s.groups.splice(idx, 1);
  s.profiles = s.profiles.map((p) => {
    if (!(p.groupIds || []).includes(old.id)) return p;
    r.changed.profiles.add(p.id);
    return { ...p, groupIds: p.groupIds.filter((x) => x !== old.id) };
  });
  prunePartiesAfterDelete(s, r);
  r.changed.groups.add(old.id);
  r.target = old.id;
  setTitle(r, old.name, old.nameEn);
  r.data = {};
} };

// ---- oturum

H['session:update'] = { admin: true, fn(s, P, op, r) {
  if (!isObj(op.patch)) fail('Değişiklik bilgisi eksik', 'Change data is missing');
  checkTextFields(op.patch, NAME_FIELDS);
  // Once butun degerler yerel degiskende kurulur ve dogrulanir, en sonda birlikte atanir: reddedilen istek adi yarim
  // degistirmesin (genel denetim O-2)
  const hasName = hasOwn(op.patch, 'name');
  const hasNameEn = hasOwn(op.patch, 'nameEn');
  const name = hasName ? clampStr(op.patch.name, LIMITS.name).trim() : (s.name || '');
  const nameEn = hasNameEn ? clampStr(op.patch.nameEn, LIMITS.name).trim() : (s.nameEn || '');
  if ((hasName || hasNameEn) && !name && !nameEn) fail('Oturum adı boş olamaz', 'Session name cannot be empty');
  const oldSettings = s.settings || {};
  let settings = oldSettings;
  if (hasOwn(op.patch, 'settings')) {
    const st = op.patch.settings;
    if (!isObj(st)) fail('Geçersiz ayarlar', 'Invalid settings');
    if (hasOwn(st, 'era')) {
      const era = normalizeEra(st.era);
      if (!era) fail('Era geçersiz', 'The era is invalid');
      if (era !== eraOf(oldSettings) && ((Array.isArray(s.layers) && s.layers.length)
        || (Array.isArray(s.items) && s.items.length) || Object.keys(isObj(s.countries) ? s.countries : {}).length)) {
        fail('Harita içeriği varsa era değiştirilemez', 'The era cannot be changed once map content exists');
      }
    }
    // SPEC-v39 2.3: kur tablosu yalniz fx:update ile (ve para secimi/borc isleminin tohumlamasiyla) degisir
    if (hasOwn(st, 'pacts') || hasOwn(st, 'agenda')) fail('Anlaşmalar ve hatırlatmalar buradan değiştirilemez; Gelişmeler panelini kullanın', 'Agreements and reminders cannot be changed here; use the Updates panel');
    if (hasOwn(st, 'crises')) fail('Olaylar buradan değiştirilemez; Gelişmeler panelini kullanın', 'Events cannot be changed here; use the Updates panel');
    if (hasOwn(st, 'ties')) fail('Yaptırım ve ticaret anlaşmaları buradan değiştirilemez; ülke penceresini kullanın', 'Sanctions and trade agreements cannot be changed here; use the country window');
    if (hasOwn(st, 'fx')) fail('Kurlar buradan değiştirilemez; Kurlar sekmesini kullanın', 'Exchange rates cannot be changed here; use the Exchange rates tab');
    // SPEC-v29 2.3: sinir tabani yalniz eski tabandan 'il'e, durduran kayit (elle degismis sinir, devlet ogesi) yokken
    if (hasOwn(st, 'borderBase')) {
      const err = borderBasePatchError(s, st.borderBase, oldSettings, (c) => { const n = countryNameOf(c); return n ? [n.nameTr || n.name, n.name || n.nameTr] : null; });
      if (err) fail(err[0], err[1]);
    }
    // Harita seti olusturularda secilir; acik oturumda degistirilemez (yeni komite icin server/routes.js).
    if (hasOwn(st, 'mapSet')) fail('Harita seti olusturulduktan sonra degistirilemez', 'The map set cannot be changed after the session is created');
    settings = normalizeSettings(st, oldSettings);
  }
  // Gunluk kaydina neyin degistigi yazilir (genel denetim D-4): ['name', 'gameDate', 'conditions', ...]
  const fields = [];
  if (name !== (s.name || '')) fields.push('name');
  if (nameEn !== (s.nameEn || '')) fields.push('nameEn');
  for (const k of new Set([...Object.keys(oldSettings), ...Object.keys(settings)])) {
    if (stableJson(oldSettings[k]) !== stableJson(settings[k])) fields.push(k);
  }
  r.target = s.id;
  if (!fields.length) {
    // hicbir sey degismezse (or. yalniz artik saklanmayan bir ayar geldi) rev ve gunluk yok
    setTitle(r, s.name, s.nameEn);
    r.data = { session: sessionMeta(s, { admin: true }) };
    r.readOnly = true;
    return;
  }
  // SPEC-v36 5: oyun tarihi ileri gidince kasalar ayni islemde islenir (plan once, yazim sonra; tek geri al adimi)
  // SPEC-v40 BR-02: op.fromHere (yalniz tarih islenmis gunun gerisine yazilirken): ulkeler bugunku halleriyle o gunden devam eder.
  // Alani gondermeyen eski istemcide tarih bugunku gibi yalniz yazilir.
  const settle = fields.includes('gameDate') ? planSettleOnDate(s, oldSettings.gameDate, settings.gameDate) : null;
  s.name = name;
  s.nameEn = nameEn;
  s.settings = settings;
  const settled = commitSettleOnDate(s, r, settle);
  // SPEC-v42 1.2: sonmus olay listeden duser (geri al tarihle birlikte getirir); tarihsiz baslayan olay ilk tarihten soner
  if (fields.includes('gameDate') && s.settings.crises) {
    const crises = ageCrises(s.settings.crises, s.settings.gameDate);
    if (crises !== s.settings.crises) s.settings = normalizeSettings({ crises }, s.settings);
  }
  const pulled = op.fromHere === true && fields.includes('gameDate') && s.settings.gameDate ? pullToDate(s, r, s.settings.gameDate) : [];
  const siege = fields.includes('gameDate') ? siegeOnDate(s, r, oldSettings.gameDate, op.fromHere === true) : null;
  // gunlukte "oyun tarihini degistirdi" satiri hangi tarihe gectigini yazar
  const day = fields.length === 1 && fields[0] === 'gameDate' ? formatGameDate(s.settings.gameDate) : '';
  setTitle(r, day || s.name, day || s.nameEn);
  r.data = {
    session: sessionMeta(s, { admin: true }), ...(settled ? { settle: settled } : {}), ...(pulled.length ? { fromHere: pulled } : {}), ...(siege ? { siege } : {}),
  };
  r.fields = fields;
  r.changed.session = true;
} };

// SPEC-v44 1.5: tarih ilerleyince ikmal hatti kesik birlikler erir (ayni islem, ayni geri al). Delegenin gormedigi alanlar: damga degismez.
// Doner: null ya da { units: eriyen ikon, surrender: [bu adimda teslim sinirina gelen ikonun kimligi] }. fromHere: islenmis gun yeni tarihe cekilir
function siegeOnDate(s, r, from, fromHere) {
  const to = s.settings.gameDate;
  const rate = normalizeBalance(s.balance).siegeDrain;
  if (!to || !(rate > 0)) return null;
  const out = { units: 0, surrender: [] };
  const quiet = new Set(); // yalniz masanin alani degisen ikonlar: delege yamasi onlara bakmaz (realtime.js viewerPatch)
  r.quiet = quiet;
  s.items.forEach((it, i) => {
    if (fromHere && it.siege && it.siege.through > to) {
      s.items[i] = { ...it, siege: { ...it.siege, through: to } };
      r.changed.items.add(it.id);
      return;
    }
    const next = besiege(it, from, to, rate);
    if (!next) return;
    s.items[i] = next;
    r.changed.items.add(it.id);
    quiet.add(it.id);
    out.units += 1;
    const was = siegeState(it, rate);
    if (siegeState(next, rate).surrender && !(was && was.surrender)) out.surrender.push(it.id);
  });
  return out.units ? out : null;
}

// SPEC-v14 2.2: oturum geri sayimi. Kok alan s.timer = { id, label, startedAt, endsAt, durationMs } (ayarlarin icinde
// degil: normalizeSettings nesne degerleri siler). Yalniz Kriz Masasi kurar, uzatir, durdurur; herkes gorur.
//   start  { minutes 1-180, label? }  yeni kimlik; calisanin ustune yazar
//   extend { minutes 1-60 }           calisiyorsa endsAt += sure; dolmussa simdiden yeniden (kimlik ayni). Kalan <= 180 dk
//   label  { label }                  yalniz etiket; degismediyse readOnly
//   stop   {}                         alan silinir; geri sayim yoksa readOnly (iki sekme ayni anda bastiginda hata yok)
// Once dogrulama, en sonda atama: reddedilen istek alana dokunmaz. Yayin yalniz r.changed.timer ile (realtime.js:
// session: { timer } yamasi, meta sayilir). Gunluk kaydinin fields'i eylemdir (Gecmis paneli kurdu/uzatti/durdurdu).
const TIMER_ACTIONS = ['start', 'extend', 'label', 'stop'];
const TIMER_TEXT_FIELDS = [['label', 'Etiket', 'Label', TIMER_LABEL_MAX]];
H['session:timer'] = { admin: true, fn(s, P, op, r) {
  const action = typeof op.action === 'string' && TIMER_ACTIONS.includes(op.action) ? op.action : '';
  if (!action) fail('Geçersiz geri sayım işlemi', 'Invalid countdown action');
  const now = Date.now();
  const cur = isObj(s.timer) ? s.timer : null;
  const wholeMinutes = (min, max) => Number.isInteger(op.minutes) && op.minutes >= min && op.minutes <= max;
  r.target = s.id;
  r.fields = [action];
  let next = cur;
  if (action === 'start') {
    if (!wholeMinutes(TIMER_MIN_MINUTES, TIMER_MAX_MINUTES)) {
      fail('Süre 1 ile 180 dakika arasında bir tam sayı olmalı', 'The duration must be a whole number between 1 and 180 minutes');
    }
    checkTextFields(op, TIMER_TEXT_FIELDS);
    const endsAt = now + op.minutes * 60000;
    next = { id: newId('tm'), label: cleanTimerLabel(op.label), startedAt: now, endsAt, durationMs: endsAt - now };
  } else if (action === 'extend') {
    if (!wholeMinutes(TIMER_MIN_MINUTES, TIMER_EXTEND_MAX)) {
      fail('Uzatma 1 ile 60 dakika arasında bir tam sayı olmalı', 'An extension must be a whole number between 1 and 60 minutes');
    }
    if (!cur) fail('Çalışan bir geri sayım yok', 'There is no running countdown');
    const running = cur.endsAt > now;
    const startedAt = running ? cur.startedAt : now;
    const endsAt = (running ? cur.endsAt : now) + op.minutes * 60000;
    if (endsAt - now > TIMER_MAX_MINUTES * 60000) fail('Geri sayım en fazla 180 dakika olabilir', 'A countdown can be at most 180 minutes');
    next = { ...cur, startedAt, endsAt, durationMs: endsAt - startedAt };
  } else if (action === 'label') {
    if (!cur) fail('Çalışan bir geri sayım yok', 'There is no running countdown');
    // v14 duzeltme R1-3: eksik alan etiketi sessizce silmesin; bos etiket icin '' gonderilir
    if (typeof op.label !== 'string') fail('Etiket metin olmalı', 'Label must be text');
    checkTextFields(op, TIMER_TEXT_FIELDS);
    const label = cleanTimerLabel(op.label);
    if (label !== cur.label) next = { ...cur, label };
  } else {
    next = null;
  }
  const shown = (next || cur || {}).label || '';
  setTitle(r, shown || 'Geri sayım', shown || 'Countdown');
  if (next === cur) {
    r.readOnly = true;
    r.data = { timer: cur };
    return;
  }
  if (next) s.timer = next; else delete s.timer;
  r.changed.timer = true;
  r.data = { timer: next };
} };

// SPEC-v7 2: arsivleme ve silme. Burada yalniz yetki ve onay denetlenir; dosyalari realtime.js tasir (db.archive /
// db.trash) ve butun soketleri kapatir. Oturum rev'i ve gunlugu degismez (oturum bellekten cikar).
H['session:archive'] = { admin: true, fn(s, P, op, r) {
  r.readOnly = true;
  r.sessionAction = 'archive';
  r.target = s.id;
  r.data = {};
} };

// confirm oturum adiyla (TR ya da EN ad) birebir ayni olmali
H['session:delete'] = { admin: true, fn(s, P, op, r) {
  const confirm = typeof op.confirm === 'string' ? op.confirm : '';
  const names = [s.name, s.nameEn].filter((n) => typeof n === 'string' && n);
  if (!confirm || !names.includes(confirm)) {
    fail('Silmek için oturumun adını birebir yazın', 'Type the session name exactly to delete it');
  }
  r.readOnly = true;
  r.sessionAction = 'delete';
  r.target = s.id;
  r.data = {};
} };

// Gelistirme plani 14: kayit durumu. Sunucu her basarili diske yazimdan sonra dosyanin bayt sayisini tutar
// (server/db.js setSavedBytes, sayilamaz ozellik: dosyaya ve delegenin durumuna girmez). Kriz Masasi bunu bu salt
// okunur op ile sorar; rev, gunluk ve yayin yok. Delege ve gozlemci icin admin denetimi reddeder.
export const SESSION_WARN_BYTES = 10 * 1024 * 1024;
H['session:info'] = { admin: true, fn(s, P, op, r) {
  r.readOnly = true;
  r.target = s.id;
  const bytes = Number.isFinite(s.savedBytes) && s.savedBytes > 0 ? s.savedBytes : 0;
  r.data = {
    info: {
      savedAt: Number.isFinite(s.savedAt) ? s.savedAt : 0,
      savedBytes: bytes,
      warnBytes: SESSION_WARN_BYTES,
      warn: bytes > SESSION_WARN_BYTES,
    },
  };
} };

// ---- toplu ice aktarma

H['bulk:import'] = { admin: true, fn(s, P, op, r) {
  const rawLayers = op.layers === undefined ? [] : op.layers;
  const rawItems = op.items === undefined ? [] : op.items;
  if (!Array.isArray(rawLayers) || !Array.isArray(rawItems)) fail('İçe aktarma verisi geçersiz', 'Import data is invalid');
  if (rawItems.length > IMPORT_MAX_ITEMS) {
    fail(`Tek seferde en fazla ${IMPORT_MAX_ITEMS} öğe içe aktarılabilir`, `At most ${IMPORT_MAX_ITEMS} items can be imported at once`);
  }
  if (rawLayers.length > IMPORT_MAX_LAYERS) {
    fail(`Tek seferde en fazla ${IMPORT_MAX_LAYERS} katman içe aktarılabilir`, `At most ${IMPORT_MAX_LAYERS} layers can be imported at once`);
  }
  const map = new Map(); // istemcinin gecici katman id'si -> yeni id
  const lids = layerIdSet(s);
  let order = maxOrder(s.layers) + 1;
  const newLayers = [];
  for (const raw of rawLayers) {
    if (!isObj(raw)) continue;
    const layer = normalizeLayer({ ...raw, id: undefined }, order);
    layer.order = order++;
    layer.id = uniqueIdIn(lids, layer.id, 'l');
    lids.add(layer.id);
    if (typeof raw.id === 'string' && raw.id) map.set(raw.id, layer.id);
    newLayers.push(layer);
  }
  const pids = existingProfileIds(s);
  const pal = paletteIdSet(s);
  const iids = new Set(s.items.map((i) => i.id));
  const newItems = [];
  let skipped = 0;
  for (const raw of rawItems) {
    if (!isObj(raw)) { skipped++; continue; }
    const layerId = map.has(raw.layerId) ? map.get(raw.layerId) : raw.layerId;
    try {
      const item = normalizeItem({
        ...raw,
        id: undefined,
        layerId,
        linked: undefined, // dis dosyadaki baglar baska kimliklere isaret eder
        // ayni nedenle faction ve birlik baglari (SPEC-v6 alanlari dahil) da alinmaz
        ...Object.fromEntries(WAR_ITEM_FIELDS.map((k) => [k, undefined])),
        economy: undefined, // SPEC-v35: tesisin sahibi dis dosyada baska kimliklere isaret eder
        createdBy: P.id,
        editors: Array.isArray(raw.editors) ? raw.editors.filter((x) => pids.has(x)) : [],
      }, { layerIds: lids });
      checkPaletteRefs(item, pal, 'clear');
      item.id = uniqueIdIn(iids, item.id, 'i');
      iids.add(item.id);
      newItems.push(item);
    } catch {
      skipped++;
    }
  }
  checkCountCap(s, 'layers', newLayers.length);
  checkSessionCap(s, newItems.length, newItems.reduce((n, it) => n + pointsOfItem(it), 0),
    newItems.reduce((n, it) => n + textOfItem(it), 0), P);
  s.layers.push(...newLayers);
  s.items.push(...newItems);
  newLayers.forEach((l) => r.changed.layers.add(l.id));
  newItems.forEach((i) => r.changed.items.add(i.id));
  r.broad = true;
  r.target = '';
  setTitle(r, `${newLayers.length} katman, ${newItems.length} öğe`, `${newLayers.length} ${newLayers.length === 1 ? 'layer' : 'layers'}, ${newItems.length} ${newItems.length === 1 ? 'item' : 'items'}`);
  r.data = { layers: newLayers.length, items: newItems.length, skipped };
} };

// ---- anlik goruntuler (kriz turlari)

H['snapshot:create'] = { admin: true, fn(s, P, op, r, ctx) {
  checkTextFields(op, NAME_FIELDS);
  let snap;
  let more = {};
  if (ctx.rounds) {
    snap = writtenHeader(ctx.round);
    more = keepRound(s, r, snap);
  } else {
    snap = pushSnapshot(s, op.name, op.nameEn, P.id);
  }
  r.target = snap.id;
  setTitle(r, snap.name, snap.nameEn);
  r.data = { snapshot: { id: snap.id, name: snap.name, nameEn: snap.nameEn, createdAt: snap.createdAt }, ...more };
} };

// Kriz turunu yeniden adlandirir: { id, patch: { name?, nameEn? } } (denetim B O-3)
H['snapshot:update'] = { admin: true, fn(s, P, op, r) {
  const idx = (s.snapshots || []).findIndex((n) => n.id === op.id);
  if (idx < 0) fail('Kayıt noktası bulunamadı', 'Save point not found');
  if (!isObj(op.patch)) fail('Değişiklik bilgisi eksik', 'Change data is missing');
  checkTextFields(op.patch, NAME_FIELDS);
  const old = s.snapshots[idx];
  const name = hasOwn(op.patch, 'name') ? clampStr(op.patch.name, LIMITS.name).trim() : (old.name || '');
  const nameEn = hasOwn(op.patch, 'nameEn') ? clampStr(op.patch.nameEn, LIMITS.name).trim() : (old.nameEn || '');
  if (!name && !nameEn) fail('Kayıt noktasının adı boş olamaz', 'The save point name cannot be empty');
  const snap = { ...old, name, nameEn };
  s.snapshots[idx] = snap;
  // Dosyadaki ad da degisir (realtime.js); eski bicimdeki turun dosyasi yok
  if (!isObj(snap.data)) r.renamedRound = { id: snap.id, name, nameEn };
  r.target = snap.id;
  setTitle(r, snap.name, snap.nameEn);
  r.data = { snapshot: { id: snap.id, name: snap.name, nameEn: snap.nameEn, createdAt: snap.createdAt } };
} };

// Liste: basliklar. missing: turun dosyasi yok (yedekten kurulan oturum, elle silinen dosya); geri yuklenemez.
H['snapshot:list'] = { admin: true, fn(s, P, op, r, ctx) {
  r.readOnly = true;
  const files = ctx.roundFiles instanceof Set ? ctx.roundFiles : null;
  r.data = {
    snapshots: (s.snapshots || []).map((n) => {
      const inline = isObj(n.data);
      const out = {
        id: n.id,
        name: n.name,
        nameEn: n.nameEn || '',
        createdAt: n.createdAt,
        itemCount: inline && Array.isArray(n.data.items) ? n.data.items.length : (Number.isFinite(n.itemCount) ? n.itemCount : 0),
      };
      if (n.auto === true) out.auto = true;
      if (!inline && !(files && files.has(n.id))) out.missing = true;
      return out;
    }),
  };
} };

// Kayitli icerigi ({ layers, items, countries, palette, factions, relations, unitTypes, battles }) oturuma geri koyar.
// Kaydin tasimadigi alan (eski surum kayit) bugunku haliyle kalir. Once otomatik kriz turu
// "Geri yükleme öncesi" alinir: geri yukleme de geri alinabilsin. Eski surum veri bugunku semaya tazelenir.
// Dosya kipinde (ctx.rounds) otomatik turun dosyasini realtime.js onceden yazmistir (ctx.autoRound).
function restoreContent(s, P, raw, r, ctx = {}) {
  const src = isObj(raw) ? raw : {};
  const data = sanitizeContent(deepCopy(src), { checkLayers: false, keepTimes: true });
  let more = {};
  if (ctx.rounds) {
    more = keepRound(s, r, writtenHeader(ctx.autoRound));
  } else {
    const now = Date.now();
    pushSnapshot(s, `Geri yükleme öncesi (${fmtDate(now)})`, `Before restore (${fmtDate(now, 'en-GB')})`, P.id, true);
  }
  const oldItems = s.items;
  const oldLayers = s.layers;
  const oldCountries = s.countries;
  const oldPalette = paletteOf(s);
  const oldTags = new Set(warOf(s).factions.map((f) => f.tagId).filter(Boolean)); // v24: bugunku taraf etiketleri
  const oldParties = { profiles: s.profiles, factions: s.factions };
  s.layers = data.layers;
  s.items = data.items;
  s.countries = data.countries;
  // v1 goruntulerinde palet yoktur: o zaman bugunku palet korunur
  if (Array.isArray(src.palette)) s.palette = data.palette;
  warOf(s);
  if (Array.isArray(src.factions)) s.factions = data.factions;
  if (isObj(src.relations)) s.relations = data.relations;
  if (Array.isArray(src.unitTypes)) s.unitTypes = data.unitTypes;
  if (Array.isArray(src.battles)) {
    const old = new Map(s.battles.map((b) => [b.id, b]));
    s.battles = data.battles.map((b) => {
      const was = old.get(b.id);
      if (!was || b.roundsLog.length) return b;
      return { ...b, roundsLog: was.roundsLog, ...(was.replay ? { replay: was.replay } : {}) };
    });
  }
  // SPEC-v6: denge ayarlarini tasimayan (eski) kayitta bugunku ayar kalir
  if (isObj(src.balance)) { s.balance = data.balance; r.changed.balance = true; }
  // SPEC-v13 M-3: oyun tarihini ve kosullari tasiyan (yeni) kayitta onlar da doner; tasimayan eski kayitta bugunku kalir.
  // Kamera, altlik ve diger ayarlar degismez
  const dated = {};
  if (hasOwn(data, 'era')) dated.era = data.era;
  if (hasOwn(data, 'gameDate')) dated.gameDate = data.gameDate;
  if (hasOwn(data, 'conditions')) dated.conditions = data.conditions;
  // SPEC-v39 Asama 3: kur tablosunu tasiyan kayitta kur da doner (kartlar, borc kalemleri ve kur birlikte; tek geri al adimi);
  // tasimayan eski kayitta bugunku kur kalir. SPEC-v40 BR-05: yeni kayit bos tabloyu da tasir (null): donunce tablo bosalir
  if (hasOwn(data, 'fx')) dated.fx = data.fx;
  if (hasOwn(data, 'ties')) dated.ties = data.ties; // SPEC-v41 5.4: ayni kural
  if (hasOwn(data, 'crises')) dated.crises = data.crises; // SPEC-v42: ayni kural
  for (const k of ['pacts', 'agenda']) if (hasOwn(data, k)) dated[k] = data[k]; // SPEC-v44: ayni kural
  if (Object.keys(dated).length) {
    const next = normalizeSettings(dated, s.settings || {});
    if (stableJson(next) !== stableJson(s.settings || {})) { s.settings = next; r.changed.session = true; }
  }
  s.relations = normalizeRelations(s.relations, new Set(s.factions.map((f) => f.id)));
  pruneWarRefs(s);
  dropAdminParties(s);
  if (oldTags.size) pruneTags(s, r, oldTags); // v24: donulen kayitta sahibi olmayan taraf etiketi lejantta kalmaz
  // v19: isaretleri tasiyan (yeni) kayitta o anki isaretler doner; tasimayan eski kayitta bugunku isaretler kalir.
  // Tam durum gider (r.broad); olmayan profil ve gruplar ayiklanir.
  if (Array.isArray(data.lastSeen)) {
    const marks = normalizeLastSeen(data.lastSeen, { profileIds: new Set(s.profiles.map((p) => p.id)), groupIds: new Set(s.groups.map((g) => g.id)) });
    for (const m of [...(Array.isArray(s.lastSeen) ? s.lastSeen : []), ...marks]) r.changed.lastSeen.add(m.id);
    if (marks.length) s.lastSeen = marks; else delete s.lastSeen;
  }
  // SPEC-v35 1.7: hukumet kartlarini tasiyan kayitta kartlar da doner; tasimayan eski kayitta bugunku kartlar kalir. Iki durumda
  // da donulen ogelerde artik olmayan devletin karti duser.
  const oldGovs = isObj(s.govs) ? s.govs : {};
  const nextGovs = normalizeGovs(isObj(data.govs) ? data.govs : oldGovs, { stateIds: stateIdsOf(s.items) });
  for (const id of new Set([...Object.keys(oldGovs), ...Object.keys(nextGovs)])) {
    if (oldGovs[id] !== nextGovs[id]) r.changed.govs.add(id);
  }
  if (Object.keys(nextGovs).length) s.govs = nextGovs; else delete s.govs;
  pruneDeskLists(s, r); // kayittan sonra silinen giris ve kabine geri gelmez
  for (const x of [...oldItems, ...s.items]) r.changed.items.add(x.id);
  for (const x of [...oldLayers, ...s.layers]) r.changed.layers.add(x.id);
  for (const c of [...Object.keys(oldCountries), ...Object.keys(s.countries)]) r.changed.countries.add(c);
  for (const x of [...oldPalette, ...s.palette]) r.changed.palette.add(x.id);
  r.broad = true;
  // v24 (E10): donusle tarafindan ayrilan giris sayisi (arayuz yazar ve eslestirme onerir); yoksa yanit bos
  const unlinked = unlinkedSignIns(oldParties, s).length;
  return unlinked ? { unlinked, ...more } : more;
}

H['snapshot:restore'] = { admin: true, fn(s, P, op, r, ctx) {
  const snap = (s.snapshots || []).find((n) => n.id === op.id);
  if (!snap) fail('Kayıt noktası bulunamadı', 'Save point not found');
  // Eski bicim: icerik baslikta. Yeni bicim: realtime.js dosyayi okuyup ctx.round'a koyar.
  const content = isObj(snap.data) ? snap.data
    : (isObj(ctx.round) && ctx.round.id === snap.id && isObj(ctx.round.data) ? ctx.round.data : null);
  if (!content) {
    fail('Bu kayıt noktasının dosyası yok ya da bozuk; geri yüklenemez',
      'This save point\'s file is missing or damaged; it cannot be restored');
  }
  const data = restoreContent(s, P, content, r, ctx);
  r.target = snap.id;
  setTitle(r, snap.name, snap.nameEn);
  r.data = data;
} };

// ---- otomatik yedekler (SPEC-v3 5). Disk isi server/backup.js'te; realtime.js yedek listesini ya da
// istenen yedegi ctx'e koyar (ctx.backups / ctx.backup). Istemci ctx veremez.

export const BACKUP_ID_RE = /^\d{8}-\d{6}-\d{3}$/;

H['backup:list'] = { admin: true, fn(s, P, op, r, ctx) {
  if (!Array.isArray(ctx.backups)) fail('Otomatik yedekler okunamadı', 'Automatic backups could not be read');
  r.readOnly = true;
  r.data = {
    backups: ctx.backups.map((b) => ({ id: b.id, createdAt: b.createdAt, itemCount: b.itemCount })),
  };
} };

H['backup:restore'] = { admin: true, fn(s, P, op, r, ctx) {
  const id = typeof op.id === 'string' ? op.id : '';
  const b = ctx.backup;
  if (!BACKUP_ID_RE.test(id) || !isObj(b) || b.id !== id || !isObj(b.data)) {
    fail('Otomatik yedek bulunamadı', 'Automatic backup not found');
  }
  const data = restoreContent(s, P, b.data, r, ctx);
  r.target = id;
  const at = Number.isFinite(b.createdAt) ? b.createdAt : Date.now();
  setTitle(r, `Otomatik yedek ${fmtDate(at)}`, `Automatic backup ${fmtDate(at, 'en-GB')}`);
  r.data = data;
} };

H['snapshot:delete'] = { admin: true, fn(s, P, op, r) {
  const idx = (s.snapshots || []).findIndex((n) => n.id === op.id);
  if (idx < 0) fail('Kayıt noktası bulunamadı', 'Save point not found');
  const [snap] = s.snapshots.splice(idx, 1);
  if (!isObj(snap.data)) r.removedRounds = [snap.id];
  r.target = snap.id;
  setTitle(r, snap.name, snap.nameEn);
  r.data = {};
} };

// Savas simulasyonu (SPEC-v5) server/ops-war.js'te, savas derinlestirme (SPEC-v6 3) server/ops-war-depth.js'te
// (SPEC-v18 7); kayit bu noktada kalir ki OP_KINDS sirasi degismesin
registerWarOps(H);
registerWarDepthOps(H);

// Cok adimli ulke islemleri (toprak aktar, birlestir, bol) tek op olarak server/territory.js'te (SPEC-v7 3)
registerTerritoryOps(H, { fail, setTitle });
// Kriz bulteni ve tur karsilastirmasi server/bulletins.js'te (SPEC-v9 2.1, 2.3)
registerBulletinOps(H, { fail, setTitle });
// SPEC-v15 5: acilis gorunumu ve kayitli gorunum islemleri (server/views.js)
registerViewOps(H, { fail, setTitle });
// SPEC-v16 3: coklu secim islemleri (server/items-multi.js, kol A): items:move, items:delete, items:createMany
registerMultiOps(H, { fail, setTitle, layerById, copySources });
// SPEC-v16 6: hazir kriz guncellemeleri (server/prepared.js, kol D): prepared:save, update, move, delete, publish
registerPreparedOps(H, {
  fail, setTitle, isObj, hasOwn, keepRound, writtenHeader, pushSnapshot, applyPending, keepsStamp, keepsCountryStamp,
});
// v19 son bilinen konum isaretleri (server/lastseen.js): lastSeen:delete
registerLastSeenOps(H);
// v24 taraf islemleri (server/ops-party.js): party:create, update, link, joinVisibility, legend ve faction:relations
registerPartyOps(H);
// SPEC-v25 birlik ve komutanlik islemleri (server/ops-units.js): unit:split, unit:merge, command:create, assign, dissolve, setFaction
registerUnitOps(H, { checkSessionCap, textOfItem });
// SPEC-v35 hukumet karti islemleri (server/ops-gov.js): gov:update, gov:reset, gov:settle, gov:ledger. Savas blogunun disinda
registerGovOps(H);
// SPEC-v40 B-01: birlesen ulkenin durumunun katilmasi (server/gov-join.js): gov:join
registerGovJoinOps(H);
// SPEC-v41 4: toprakla birlikte ulke durumunun paylasilmasi (server/gov-share.js): gov:share
registerGovShareOps(H);
// SPEC-v41 5.3, 5.4: yaptirim, ticaret anlasmasi, secim (server/ops-gov-ties.js): gov:tie, gov:politics
registerGovTieOps(H);
// SPEC-v42 1: hazir olaylar (server/ops-gov-crises.js): gov:crisis
registerGovCrisisOps(H);
// SPEC-v46 Y9: borcu yapilandirma (server/ops-gov-ease.js): gov:ease
registerGovEaseOps(H);
// SPEC-v47 B1, B3: ulkeden ulkeye para ve dis destek (server/ops-gov-pay.js): gov:pay, gov:aid
registerGovPayOps(H);
// SPEC-v39 4.7: kur tablosu (fx:update)
registerFxOps(H);
// Geri al / ileri al (SPEC-v12 2) server/undo.js'te: history:undo, history:redo
registerHistoryOps(H, { fail });
// SPEC-v41 2, 3.3: raporun ulkelere etkisinin onizlemesi (server/ops-impact.js) ve takviye (server/ops-reinforce.js)
registerImpactOps(H);
registerReinforceOps(H);
// SPEC-v42 2: ulkelerin kurulumu ve kim oynuyor (server/ops-gov-setup.js): gov:setup, gov:player
registerGovSetupOps(H);
// SPEC-v44 2.1, 2.2: anlasmalar ve yaklasan isler (server/ops-pacts.js): pact:*, agenda:*
registerPactOps(H);
// SPEC-v46 2: toprak payinin onizlemesi ve haritaya gore yeniden hesap (server/land.js): gov:land, gov:remap
registerLandOps(H);

export const OP_KINDS = Object.keys(H);

// ---------------------------------------------------------------- giris noktasi

export function emptyChanged() {
  return {
    items: new Set(),
    layers: new Set(),
    countries: new Set(),
    profiles: new Set(),
    groups: new Set(),
    palette: new Set(),
    factions: new Set(),
    unitTypes: new Set(),
    battles: new Set(),
    relations: false,
    session: false,
    balance: false, // SPEC-v6: yalniz Kriz Masasina giden denge ayarlari
    bulletins: new Set(), // SPEC-v9 2.1: kriz bulteni (profil basina gorunurluk farki realtime.js'te)
    timer: false, // SPEC-v14 2.2: yalniz geri sayim degisti (yama session: { timer }, herkese)
    views: false, // SPEC-v15 5: Kriz Masasinin kayitli gorunumleri degisti (yama session: { views }, yalniz Kriz Masasina)
    prepared: false, // SPEC-v16 6: hazir guncellemeler degisti (yama session: { prepared }, yalniz Kriz Masasina)
    lastSeen: new Set(), // v19: son bilinen konum isaretleri (profil basina sahiplik farki realtime.js'te)
    govs: new Set(), // SPEC-v35: hukumet kartlari (profil basina gorunurluk farki realtime.js'te)
  };
}

// SPEC-v25 1.6: islemin biraktigi gecersiz komutanlik baglari kalkar (silinen ya da tarafi degisen komutanlik); updatedAt oynamaz,
// degisen ogeler ayni yamaya ve ayni geri al adimina girer
function settleLinks(s, r) {
  const next = pruneLinks(s.items);
  if (next === s.items) return;
  next.forEach((it, i) => { if (it !== s.items[i]) r.changed.items.add(it.id); });
  s.items = next;
}

// SPEC-v31 3: katmana yeni gelen oge (olusturma, yapistirma, ice aktarma, bolme, birlestirme, baska katmandan tasima, katman
// silerken tasima). Siralanmis katmanda (kalan ogelerinden en az birinde listOrder var) gelenler dizi sirasiyla max+1, max+2...
// alir ve sonda gorunur; siralanmamis katmanda gelenin alani (istekten ya da eski katmandan) kalkar, alan eklenmez. Geri al,
// ileri al ve tur/yedek donusu kaydi oldugu gibi koyar.
const LIST_ORDER_KEEP = new Set(['history:undo', 'history:redo', 'snapshot:restore', 'backup:restore']);
function settleListOrder(s, r, itemsBefore) {
  const ids = r.changed.items;
  const prevLayer = new Map();
  for (const it of itemsBefore) if (ids.has(it.id)) prevLayer.set(it.id, it.layerId);
  const entered = new Map(); // katman -> [dizideki yer]
  s.items.forEach((it, idx) => {
    if (!ids.has(it.id)) return;
    if (prevLayer.has(it.id) && prevLayer.get(it.id) === it.layerId) return;
    if (!entered.has(it.layerId)) entered.set(it.layerId, []);
    entered.get(it.layerId).push(idx);
  });
  if (!entered.size) return;
  for (const [layerId, idxs] of entered) {
    const fresh = new Set(idxs);
    let max = -Infinity;
    s.items.forEach((it, idx) => {
      if (it.layerId === layerId && !fresh.has(idx) && hasListOrder(it) && it.listOrder > max) max = it.listOrder;
    });
    const sorted = max !== -Infinity;
    let next = sorted ? Math.floor(max) + 1 : 0;
    for (const idx of idxs) {
      const it = s.items[idx];
      if (sorted) {
        s.items[idx] = { ...it, listOrder: next++ };
      } else if (hasOwn(it, 'listOrder')) {
        const { listOrder: _drop, ...rest } = it; // eslint-disable-line no-unused-vars
        s.items[idx] = rest;
      }
    }
  }
}

// Duzeltme 2 B3: geri al ve ileri al kaydi oldugu gibi koyar; ama arada baska hamleler olduysa katman "yarim" kalabilir (bir
// kisminda listOrder var, bir kisminda yok) ve panel kurali alani olani one aldigi icin sira bozulurdu. Iki durum duzeltilir:
// (1) adim bu katmanda yerinde kalan bir ogenin alanini kaldirdiysa (siralamanin geri alinisi) katman yeniden siralanmamis
//     haldedir: sonradan gelen ya da atlanan (catisma) ogelerin alani da kalkar, sira dizi sirasina doner (sonradan eklenen
//     sonda kalir);
// (2) katmanin yerinde duran ogelerinin hicbirinde alan yoksa, bu adimla geri gelen ogenin alani kalkar (siralanmamis
//     katmana alanli oge girmez; settleListOrder ile ayni kural).
// Geri kalan yarim hal (siralanmis katmana alansiz oge geri geldi) panel kuralinda zaten sondadir. Degisen ogeler r.changed'e
// girer (yama ve kayit); geri al gecmisine yazilmaz (adimin kendisi degismez).
function settleUndoListOrder(s, r, itemsBefore) {
  const ids = r.changed.items;
  const prev = new Map();
  for (const it of itemsBefore) if (ids.has(it.id)) prev.set(it.id, it);
  const touched = new Set();
  for (const it of s.items) if (ids.has(it.id)) touched.add(it.layerId);
  for (const layerId of touched) {
    let withField = 0;
    let without = 0;
    let unsorted = false;
    let baseSorted = false;
    const entering = (it) => ids.has(it.id) && (!prev.has(it.id) || prev.get(it.id).layerId !== layerId);
    for (const it of s.items) {
      if (it.layerId !== layerId) continue;
      if (hasListOrder(it)) {
        withField++;
        if (!entering(it)) baseSorted = true;
      } else {
        without++;
        const was = prev.get(it.id);
        if (was && was.layerId === layerId && hasListOrder(was)) unsorted = true;
      }
    }
    if (!withField || !without || (!unsorted && baseSorted)) continue;
    s.items = s.items.map((it) => {
      if (it.layerId !== layerId || !hasOwn(it, 'listOrder')) return it;
      if (!unsorted && !entering(it)) return it;
      const { listOrder: _drop, ...rest } = it; // eslint-disable-line no-unused-vars
      ids.add(it.id);
      return rest;
    });
  }
}

export function applyOp(session, profile, op, ctx = {}) {
  if (!isObj(op) || typeof op.kind !== 'string') fail('Geçersiz işlem', 'Invalid operation');
  if (!profile) fail('Giriş bulunamadı', 'Sign-in not found');
  // publish:linked'in ezilmis bicimi (yukaridaki not): { kind: 'country'|'item', id, visibility }
  if (PUBLISH_LINKED_KINDS.includes(op.kind) && hasOwn(op, 'visibility')) op = { ...op, kind: 'publish:linked', entityKind: op.kind };
  const handler = hasOwn(H, op.kind) ? H[op.kind] : null;
  if (!handler) fail('Bilinmeyen işlem', 'Unknown operation');
  if (handler.admin && !isAdmin(profile)) fail('Bu işlem yalnız Kriz Masası (admin) içindir', 'This operation is for the Crisis Staff (admin) only');
  if (profile.role === 'observer') fail('Gözlemciler değişiklik yapamaz', 'Observers cannot make changes');
  paletteOf(session);
  warOf(session);
  const r = {
    changed: emptyChanged(), broad: false, data: {}, log: null, kick: [], readOnly: false, target: '', title: '', titleEn: '',
    land: { done: [], notes: [] }, // SPEC-v46 2: islemin kendi yazdigi paylar ve masanin notlari (server/land.js okur)
  };
  const itemsBefore = session.items.slice();
  // SPEC-v41 3.1: varliklar yerinde degistirilmez; sig kopyalar tarafin ulkesi degisti mi diye bakmaya yeter
  const partiesBefore = { items: itemsBefore, factions: session.factions.slice(), profiles: session.profiles.slice(), groups: session.groups,
    unitTypes: session.unitTypes.slice(), govs: isObj(session.govs) ? { ...session.govs } : {}, countries: { ...session.countries }, layers: session.layers.slice(), settings: session.settings };
  const countriesBefore = isObj(session.govs) || session.items.length || (isObj(session.settings) && session.settings.ties) ? { ...session.countries } : null;
  handler.fn(session, profile, op, r, ctx || {});
  if (!r.readOnly && (r.changed.items.size || r.changed.factions.size)) settleLinks(session, r);
  // SPEC-v40 B-01: haritaya donen ya da yayinla kalkan ulkenin durumu (kayit noktasi ve yedek kartlari kendi haliyle getirir)
  if (!r.readOnly && countriesBefore && op.kind !== 'snapshot:restore' && op.kind !== 'backup:restore') {
    settleCountries(session, r, countriesBefore, { undo: op.kind === 'history:undo' || op.kind === 'history:redo' });
  }
  if (!r.readOnly && op.kind !== 'snapshot:restore' && op.kind !== 'backup:restore' && op.kind !== 'history:undo' && op.kind !== 'history:redo') {
    if (r.changed.countries.size && isAdmin(profile)) renewShares(session, r, partiesBefore); // SPEC-v49
    if (r.changed.countries.size || r.changed.items.size || r.changed.layers.size) settleLand(session, r, partiesBefore, { desk: isAdmin(profile) }); // SPEC-v46 2
    followPlayers(session, r, partiesBefore); // SPEC-v42 2.4: tarafin girisleri degisti; ordunun ulkesi bunun ardindan bakilir
    settlePartyArmies(session, r, partiesBefore);
    if (op.kind === 'fx:update') settleHeads(session, r, partiesBefore); // SPEC-v46 1
    settleBudgeted(session, r, partiesBefore);
  }
  if (!r.readOnly && r.followBut) followPlayers(session, r, partiesBefore, r.followBut); // geri al: kendi kaydiyla donen kartlar haric
  if (!r.readOnly && r.opened) settleOpened(session, r, partiesBefore, r.opened); // SPEC-v46 0
  if (!r.readOnly && r.changed.items.size) settleGovs(session, r); // SPEC-v35 1.1: silinen ya da devlet olmaktan cikan ogenin karti
  if (!r.readOnly && r.changed.items.size && !r.listOrderSet && !LIST_ORDER_KEEP.has(op.kind)) settleListOrder(session, r, itemsBefore);
  if (!r.readOnly && r.changed.items.size && (op.kind === 'history:undo' || op.kind === 'history:redo')) settleUndoListOrder(session, r, itemsBefore);
  if (!r.readOnly) {
    session.rev = (Number.isFinite(session.rev) ? session.rev : 0) + 1;
    session.updatedAt = Date.now();
    const entry = {
      t: Date.now(),
      by: profile.id,
      byName: profile.displayName,
      byNameEn: profile.displayNameEn || '',
      action: op.kind,
      target: r.target || '',
      title: clampStr(r.title, LIMITS.title),
      titleEn: clampStr(r.titleEn || r.title, LIMITS.title),
    };
    // session:update: degisen alanlarin adlari (istemci gecmis etiketini buna gore kurar)
    if (Array.isArray(r.fields) && r.fields.length) entry.fields = r.fields.slice(0, 40);
    // history:undo / history:redo (SPEC-v12 2): geri ya da ileri alinan hamlenin turu ({ action, fields?, hint? })
    if (isObj(r.of) && typeof r.of.action === 'string') entry.of = r.of;
    markEntry(session, r, entry, partiesBefore); // SPEC-v44 2.4: kronolojinin toprak, olay ve secim izi
    if (!Array.isArray(session.log)) session.log = [];
    session.log.push(entry);
    trimLog(session.log, LOG_MAX);
    r.log = entry;
  }
  const { target, title, titleEn, fields, of, listOrderSet, mark, land, ...out } = r;
  return out;
}
