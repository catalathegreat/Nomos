// Savas sisi (Fog of War) kurali. TEK kaynak: sunucu delegeye gonderecegi veriyi bununla suzer,
// admin istemcisi "Su Delege Olarak Gor" kipinde ayni fonksiyonla ayni sonucu uretir.
import { normalizeVisibility, publicProfile } from './schema.js';
import { lastSeenFor } from './lastseen.js';
import { settingsForViewer, isItemOwner } from './admin1.js';
import { isCarrierType, canEmbark } from './airwing.js';
import { commandParts, commandView, ownFactionsOf } from './command.js';
import { hasListOrder, listOrderRanks } from './list-order.js';
import { copyWithout, redactGov } from './gov.js';
import { roughMoney } from './gov-track.js';
import { facilityCondition, facilityNet, isLinkedCard } from './economy.js';
import { effectsIndex, applyEffects, explainForViewer } from './effects.js';
import { pactsForViewer } from './pacts.js';
import { withCatalogName } from './given-names.js';

export function isAdmin(profile) {
  return !!profile && profile.role === 'admin';
}

// SPEC-v46 O3: ayni gorunurluk nesnesi her izleyici ve her islem icin yeniden temizlenmesin (2.000 oge x 50 izleyici). Varliklar yerinde
// degistirilmez; yine de icerigi yerinde oynayan nesne (arayuzun taslagi) taninsin diye kip, listeler ve uzunluklari karsilastirilir.
// Donen nesne paylasilir: cagiran degistirmez.
const cleanVis = [new WeakMap(), new WeakMap()]; // oge, katman
function cleanVisibility(v, forLayer = false) {
  if (!v || typeof v !== 'object' || typeof v.mode !== 'string') return normalizeVisibility(v, { forLayer });
  const [p, g] = [v.allowedProfiles, v.allowedGroups];
  const hit = cleanVis[+forLayer].get(v);
  if (hit && hit.mode === v.mode && hit.p === p && hit.g === g && hit.np === (p && p.length) && hit.ng === (g && g.length)) return hit.out;
  const out = normalizeVisibility(v, { forLayer });
  cleanVis[+forLayer].set(v, { mode: v.mode, p, g, np: p && p.length, ng: g && g.length, out });
  return out;
}

// Katman dahil ogenin gercek gorunurlugu ('inherit' cozulmus halde)
export function effectiveVisibility(entity, layer) {
  const v = cleanVisibility(entity && entity.visibility);
  if (v.mode !== 'inherit') return v;
  if (!layer) return normalizeVisibility({ mode: 'admin' }, { forLayer: true });
  return cleanVisibility(layer.visibility, true);
}

export function matchesVisibility(vis, profile) {
  if (!profile) return false;
  if (isAdmin(profile)) return true;
  switch (vis.mode) {
    case 'public': return true;
    case 'admin': return false;
    case 'custom': {
      if (vis.allowedProfiles.includes(profile.id)) return true;
      const groups = profile.groupIds || [];
      return vis.allowedGroups.some((g) => groups.includes(g));
    }
    default: return false;
  }
}

// Oge ya da ulke degisikligi bu profile gorunur mu?
export function canSeeEntity(profile, entity, layer) {
  if (!profile || !entity) return false;
  if (isAdmin(profile)) return true;
  return seesWith(profile, entity, effectiveVisibility(entity, layer));
}

// canSeeEntity'nin govdesi; vis: ogenin onceden cozulmus etkin gorunurlugu (ayni ogeye cok profil bakarken bir kez cozulur)
export function seesWith(profile, entity, vis) {
  if (!profile || !entity) return false;
  if (isAdmin(profile)) return true;
  if (entity.createdBy && entity.createdBy === profile.id) return true;
  if (Array.isArray(entity.editors) && entity.editors.includes(profile.id)) return true;
  return matchesVisibility(vis, profile);
}

export function canSeeLayerItself(profile, layer) {
  if (isAdmin(profile)) return true;
  return matchesVisibility(cleanVisibility(layer.visibility, true), profile);
}

// Delege bu ogeyi degistirebilir mi? (admin her zaman)
export function canEditEntity(profile, entity) {
  if (!profile || !entity) return false;
  if (isAdmin(profile)) return true;
  if (profile.role === 'observer') return false;
  if (Array.isArray(entity.editors) && entity.editors.includes(profile.id)) return true;
  return !!profile.canEdit && entity.createdBy === profile.id;
}

// Ikonu goren taraf birliklerini de gorur (SPEC-v5 1); Kriz Masasi ikon bazinda gizleyebilir. Yalniz ad, kategori, sayi gider;
// puan, carpan, menzil gitmez.
// unitTypes dizi ya da Map olabilir. Gosterilecek satir yoksa null.
// SPEC-v25 5.3b: liste gizliyken forcesFor kimlikleri (kendi tarafi) kesin sayiyi gorur; oteki herkese bugunku kural.
// SPEC-v6 3: istihbaratla acilan ikonu intel listesindeki taraf tahmini sayilarla gorur. Birlik listesi gizliyse intel
// tarafi tahmini, digerleri hicbir sey gormez. Liste aciksa ikonu yalniz istihbarat acilisi sayesinde goren taraf tahmini,
// ikonu zaten goren (herkese acik, eski aciklik, olusturan, editor) kesin sayiyi gorur.
// salt: oturumun istihbarat sirri (session.intelSalt); tahminin sapmasi onunla karisir, delege geri ceviremez.
const nameOf = (type) => { const u = withCatalogName(type); return u.nameEn ? { name: u.name, nameEn: u.nameEn } : { name: u.name }; };
function forcesViewOf(entity, unitTypes, profile = null, layer = null, salt = '') {
  if (!Array.isArray(entity.forces) || !unitTypes) return null;
  const sight = powerSight(profile, entity, layer);
  if (sight < 2) return null;
  const guess = sight === 2 ? approxOf(entity, salt) : null;
  const byId = unitTypes instanceof Map ? unitTypes : new Map(unitTypes.map((u) => [u.id, u]));
  const rows = [];
  for (const row of entity.forces) {
    const u = byId.get(row.typeId);
    if (!u || !(row.count > 0)) continue;
    const out = guess
      ? { ...nameOf(u), category: u.category, count: guess(row.count), approx: true }
      : { ...nameOf(u), category: u.category, count: row.count };
    // SPEC-v22: ucak gemisindeki hava grubu ayni kuralla (ad, kategori, sayi; tahmini gorende tahmini). Puan, kapasite, sorti gitmez
    const wing = embarkedViewOf(row, byId, guess);
    if (wing) out.embarked = wing;
    rows.push(out);
  }
  return rows.length ? rows : null;
}

// Duzeltme M-3: yalniz ucak gemisi satirinda ve gemiye binebilen tur (eski ya da bozuk kayitta baska satir hava grubu gostermez)
function embarkedViewOf(row, byId, approxOf) {
  if (!Array.isArray(row.embarked) || !isCarrierType(byId.get(row.typeId))) return null;
  const out = [];
  for (const e of row.embarked) {
    const u = e ? byId.get(e.typeId) : null;
    if (!canEmbark(u) || !(e.count > 0)) continue;
    out.push(approxOf ? { ...nameOf(u), category: u.category, count: approxOf(e.count), approx: true } : { ...nameOf(u), category: u.category, count: e.count });
  }
  return out.length ? out : null;
}

// Profil ikonun intel listesinde mi (kendi kimligi ya da gruplarindan biri)?
export function isIntelParty(profile, entity) {
  const intel = entity && entity.intel;
  if (!profile || !intel || typeof intel !== 'object') return false;
  if (Array.isArray(intel.profiles) && intel.profiles.includes(profile.id)) return true;
  const groups = profile.groupIds || [];
  return Array.isArray(intel.groups) && intel.groups.some((g) => groups.includes(g));
}

// Profil ikonu yalniz istihbarat acilisi sayesinde mi goruyor? intel kimlikleri ozel gorunurlukten cikarilinca
// goremiyorsa evet. intel:reveal intel listesine yalniz o ana kadar ikonu gormeyen kimlikleri ekler (server/ops.js).
export function seesOnlyByIntel(profile, entity, layer = null) {
  if (!isIntelParty(profile, entity) || isAdmin(profile)) return false;
  if (entity.createdBy && entity.createdBy === profile.id) return false;
  if (Array.isArray(entity.editors) && entity.editors.includes(profile.id)) return false;
  const vis = effectiveVisibility(entity, layer);
  if (vis.mode !== 'custom') return false;
  const ip = Array.isArray(entity.intel.profiles) ? entity.intel.profiles : [];
  const ig = Array.isArray(entity.intel.groups) ? entity.intel.groups : [];
  const base = {
    mode: 'custom',
    allowedProfiles: vis.allowedProfiles.filter((id) => !ip.includes(id)),
    allowedGroups: vis.allowedGroups.filter((id) => !ig.includes(id)),
  };
  return !matchesVisibility(base, profile);
}

// Ikonun kimliginden ve oturumun istihbarat sirrindan turetilen sabit sapma (-0,15..+0,15): ayni ikon her seferinde ayni
// tahmini verir. Sir (salt) yalniz sunucuda ve Kriz Masasinda durur (server/ops.js intelSaltOf); delege ikon kimligini ve
// bu acik kodu bilse de sapmayi hesaplayamaz. Sir iki kez karisir (once ve sonra): ozet kimlikten once ve sonra sira bagli.
// Sirsiz cagri (eski veri, testler) eski FNV-1a sonucunu verir.
export const APPROX_SPREAD = 0.15;
export function approxSkew(id, salt = '') {
  let h = 0x811c9dc5;
  const key = String(salt || '');
  const s = key ? `${key}|${String(id || '')}|${key}` : String(id || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ((h / 0x100000000) * 2 - 1) * APPROX_SPREAD;
}

// Tahmini sayi: once sabit sapma, sonra yuvarlama (10'dan kucukse en yakin 5, en az 5; degilse 2 anlamli basamak).
export function approxCount(count, id, salt = '') {
  const n = Math.max(0, Number(count) || 0) * (1 + approxSkew(id, salt));
  if (n < 10) return Math.max(5, Math.round(n / 5) * 5);
  const step = 10 ** (Math.floor(Math.log10(n)) - 1);
  return Math.round(n / step) * step;
}

// SPEC-v25 3.7: ogenin tahmin islevi. Bolme parcasi kaynagin sapmasini tasir (intelSeed); sir (salt) hic dusmez.
export function approxOf(entity, salt = '') {
  const key = entity ? entity.intelSeed || entity.id : '';
  return (n) => approxCount(n, key, salt);
}

// Birlik listesi gizliyken kesin sayiyi goren kimlik mi (SPEC-v25 5.3b)?
export function isForcesParty(profile, entity) {
  const who = entity && entity.forcesFor;
  if (!profile || !who || typeof who !== 'object') return false;
  if (Array.isArray(who.profiles) && who.profiles.includes(profile.id)) return true;
  const groups = profile.groupIds || [];
  return Array.isArray(who.groups) && who.groups.some((g) => groups.includes(g));
}

// Ikonu goren profilin guc duzeyi: 1 gucu gormez, 2 tahmini, 3 kesin
function powerSight(profile, entity, layer = null) {
  if (entity.forcesHidden === true) return isForcesParty(profile, entity) ? 3 : isIntelParty(profile, entity) ? 2 : 1;
  return seesOnlyByIntel(profile, entity, layer) ? 2 : 3;
}

// SPEC-v25 4.3: profilin ogedeki duzeyi: 0 gormez, 1 ikonu gorur gucu gormez, 2 tahmini, 3 kesin
export function sightOf(profile, entity, layer = null) {
  if (!canSeeEntity(profile, entity, layer)) return 0;
  return isAdmin(profile) ? 3 : powerSight(profile, entity, layer);
}

// Delege birlik listesini (kesin ya da tahmini) goruyorsa tahkimati da gorur; liste gizliyse gitmez.
function fortViewOf(entity, profile) {
  if (entity.fort !== 'trench' && entity.fort !== 'network') return null;
  if (entity.forcesHidden === true && powerSight(profile, entity) < 2) return null;
  return entity.fort;
}

// SPEC-v6 1: delegeye hic gitmeyen ikon alanlari. SPEC-v8 2: sarsilma (shaken) da. SPEC-v9 1.4: iyilesen yaralilar (recovering)
// SPEC-v25 1.7: komutanlik, bag, tahmin tohumu, kesin sayiyi gorenler (kara liste: burada olmayan alan sizar)
// SPEC-v27 1.6: satir sirasi kaydi (rowOrder; bir parcanin kaydi kaynagin baska turlerini ele verir)
// SPEC-v35 1.5: ekonomik tesis (economy) da; yerine her zaman burada kurulan economyView gider (oge icinde saklanmaz)
const WAR_SECRET_FIELDS = ['factionId', 'forces', 'forcesHidden', 'forcesVisible', 'forcesView', 'fort', 'fortView',
  'ammo', 'cutOff', 'veterancy', 'battles', 'repairs', 'intel', 'shaken', 'recovering', 'intelNotes', 'intelInherit', 'intelNotesFor',
  'rowOrder', 'command', 'commandId', 'intelSeed', 'forcesFor', 'economy', 'economyView', 'cover', 'siege', 'payer', 'toll', 'tollView']; // SPEC-v44 1.7: numarasiz ad, 1.5: kusatma, SPEC-v46 1: giderini odeyen

// SPEC-v12 3.4: istihbarat acilisinda aciklamayi ve gorseli goren kimlikler { profiles, groups } (intel listesinin alt kumesi).
// Ayar acilan taraf basina tutulur (intelNotesFor); bir tarafa aciklamayla acmak otekini etkilemez. Okuma sirasi:
//   intelNotesFor doluysa o gecerlidir (intel listesinde olmayan kimlik sayilmaz);
//   yoksa eski tek bayrak: intelNotes false ise hicbiri, alan yoksa (ya da true ise) intel listesindeki herkes.
// Sunucu (server/ops.js intel:reveal, intel:conceal), sema ve Kriz Masasinin arayuzu ayni fonksiyonu kullanir.
export function intelNotesOf(entity) {
  const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const e = obj(entity);
  const intel = { profiles: ids(obj(e.intel).profiles), groups: ids(obj(e.intel).groups) };
  const own = { profiles: ids(obj(e.intelNotesFor).profiles), groups: ids(obj(e.intelNotesFor).groups) };
  if (own.profiles.length || own.groups.length) {
    return { profiles: intel.profiles.filter((id) => own.profiles.includes(id)), groups: intel.groups.filter((id) => own.groups.includes(id)) };
  }
  return e.intelNotes === false ? { profiles: [], groups: [] } : intel;
}

// Aciklamayi ve gorseli goren acilis taraflarini (SPEC-v12 3.4) ikona tek bicimde yazar (shared/schema.js normalizeWarExtras
// ile ayni kural): intel listesindeki herkes goruyorsa alan yok, kimse gormuyorsa yalniz intelNotes false, arasi icin
// intelNotesFor + intelNotes false. next.intel dolu olmalidir; notes listesinde intel disi kimlik varsa atilir.
export function setIntelNotes(next, notes) {
  const profiles = next.intel.profiles.filter((id) => notes.profiles.includes(id));
  const groups = next.intel.groups.filter((id) => notes.groups.includes(id));
  delete next.intelNotes;
  delete next.intelNotesFor;
  if (profiles.length === next.intel.profiles.length && groups.length === next.intel.groups.length) return;
  next.intelNotes = false;
  if (profiles.length || groups.length) next.intelNotesFor = { profiles, groups };
}

// Profil aciklamayi goren acilis taraflarindan mi (kendi kimligi ya da gruplarindan biri)?
function seesIntelNotes(profile, entity) {
  const notes = intelNotesOf(entity);
  if (notes.profiles.includes(profile.id)) return true;
  const groups = profile.groupIds || [];
  return notes.groups.some((g) => groups.includes(g));
}

// Profil { profiles, groups } listesinde mi (kendi kimligi ya da gruplarindan biri)?
export function inParties(parties, profile) {
  if (!profile || !parties || typeof parties !== 'object') return false;
  if (Array.isArray(parties.profiles) && parties.profiles.includes(profile.id)) return true;
  const groups = profile.groupIds || [];
  return Array.isArray(parties.groups) && parties.groups.some((g) => groups.includes(g));
}

// SPEC-v35 1.5: ikonu goren izleyici tesisin turunu, sahibini ve durumunu gorur; rakamlari (income, upkeep, note) yalniz sahibin
// delegasyonu (sahibin kartindaki delegation) gorur. Gizli devlete isaret eden sahip HIDDEN_OWNER olur (o zaman rakam da yok).
// econ: { govs, canSeeItem } (verilmezse devlet sahibi gizlenir, rakam gitmez: guvenli varsayilan)
// SPEC-v36 3: etkiler (effects) rakamlarla ayni kuralla yalniz sahibin delegasyonuna. state turetilmis durumdur (facilityCondition:
// damaged, closed, destroyed, planned; calisan tesiste alan yok) ve ikonu goren herkese gider.
export const ECONOMY_FIGURE_KEYS = Object.freeze(['income', 'upkeep', 'note', 'effects']);
// Turetilmis durum (calisan tesiste bos metin): economyView.state, sameForDelegates ve realtime ayni kurali kullanir
// siege (SPEC-v41 4.5): cevredeki birliklerden hesaplanan isgal ve abluka
export function economyStateOf(entity, siege = null) {
  const c = facilityCondition(entity, siege);
  return c === 'ok' ? '' : c;
}
// Tesisin kopyasi izleyiciye yalniz bu uc cevapla baglidir: sahibi gizli mi, rakamlari okur mu, isgali ya da ablukayi (siege) okur mu
function economySight(entity, profile, econ) {
  const e = entity && entity.economy;
  if (!e || typeof e !== 'object') return null;
  const owner = typeof e.owner === 'string' ? e.owner : '';
  const hidden = isItemOwner(owner) && !(econ && typeof econ.canSeeItem === 'function' && econ.canSeeItem(owner) === true);
  const card = owner && !hidden && econ && econ.govs && typeof econ.govs === 'object' ? econ.govs[owner] : null;
  // SPEC-v41 4.6: isgal ve abluka yalniz kendi gordugu birliklerle de ayni sonuca varan izleyiciye yazilir; oteki tesisi eski haliyle gorur
  return { hidden, figures: !!card && inParties(card.delegation, profile), siege: econ && typeof econ.siegeFor === 'function' ? econ.siegeFor(profile, entity.id) : null };
}
function economyViewOf(entity, sight) {
  if (!sight) return null;
  const e = entity.economy;
  const out = { kind: e.kind };
  if (typeof e.owner === 'string' && e.owner) out.owner = sight.hidden ? HIDDEN_OWNER : e.owner;
  const state = economyStateOf(entity, sight.siege);
  if (state) out.state = state;
  if (sight.figures) for (const k of ECONOMY_FIGURE_KEYS) if (e[k] !== undefined) out[k] = e[k];
  return out;
}

// SPEC-v44 1.7 (D-18): kendiliginden verilen adin delegeye giden hali; elle adlandirilan ogede ''. Taraf adi kimseye gitmez; numarayi yalniz
// birligin kendi tarafi (owns) okur, oteki izleyici kac birlik oldugunu saymasin
export function coverTitle(entity, owns = () => false) {
  const c = entity && entity.cover;
  if (!c || !String(entity.title).startsWith(`${c.party} `)) return '';
  return c.f && c.f === entity.factionId && owns(c.f) ? entity.title.slice(c.party.length + 1) : c.name;
}
// Ayni kural Ingilizce ad icin (SPEC-v48 A2). Eski kayitta ad tek dillidir: ''; numarali adin kendiliginden verildigi istemciye isaretle soylenir
export function coverTitleEn(entity, owns = () => false) {
  const c = entity && entity.cover;
  if (!c || !c.nameEn || !String(entity.titleEn || '').startsWith(`${c.party} `)) return '';
  return coverTitle(entity, owns) === c.name ? c.nameEn : entity.titleEn.slice(c.party.length + 1);
}

// Ulkenin rakamlarini okuyan giris mi: delegasyonunda ve (devlet ogesiyse) onu goruyor
function readsMoney(profile, owner, econ) {
  const card = econ && isPlain(econ.govs) && owner ? econ.govs[owner] : null;
  return isPlain(card) && inParties(card.delegation, profile) && (!isItemOwner(owner) || (typeof econ.canSeeItem === 'function' && econ.canSeeItem(owner) === true));
}

function redactEntity(profile, entity, unitTypes = null, layer = null, salt = '', econ = null, sight = economySight(entity, profile, econ)) {
  const out = { ...entity };
  out.canEdit = canEditEntity(profile, entity);
  out.mine = entity.createdBy === profile.id;
  delete out.visibility;
  delete out.editors;
  delete out.createdBy;
  // Birlikte yayinlanacak baglar baska (belki gizli) varliklarin kimligini tasir: delegeye gitmez (D V-3)
  delete out.linked;
  // Ulke taslagi (SPEC-v4 7) yalniz Kriz Masasinin: delege, gozlemci ve "delege gozuyle bak" yayina kadar gormez
  delete out.pending;
  // SPEC-v31 4: ham panel sirasi gizli ogelerin sayisini ve yerini ele verir. Tek oge kopyasinda hic gitmez; tam durumda
  // (filterStateFor) ve sunucu yamasinda (realtime.js) profilin gordugu ogeler arasindaki sira 0..k-1 olarak yeniden yazilir.
  delete out.listOrder;
  // Savas verisi yalniz Kriz Masasinin (SPEC-v5 1): delege faction'i ve puanlari gormez; birlik listesi acilmissa yalniz
  // ozet gider. forcesView oge icinde saklanmaz, her zaman burada kurulur.
  // SPEC-v6: cephane, ikmal, deneyim, onarim ve istihbarat listesi hic gitmez; tahkimat yalniz fortView olarak.
  const forcesView = forcesViewOf(entity, unitTypes, profile, layer, salt);
  const fortView = fortViewOf(entity, profile);
  const economyView = economyViewOf(entity, sight);
  for (const k of WAR_SECRET_FIELDS) delete out[k]; // forcesVisible eski kayitlarda kalmis olabilir
  const owns = (fid) => !!(econ && econ.owns && econ.owns(fid));
  const auto = coverTitle(entity, owns);
  if (auto) {
    out.title = auto;
    out.titleEn = coverTitleEn(entity, owns);
    if (!out.titleEn && auto !== entity.cover.name) out.autoName = true;
  }
  if (forcesView) out.forcesView = forcesView;
  if (fortView) out.fortView = fortView;
  if (economyView) out.economyView = economyView;
  // SPEC-v44 2.5 (D-09): izleyicinin kendi tarafinin birligi. Baska tarafin ikonunda alan yok; istemci onu yalniz lejanttaki renkten tanir
  if (entity.factionId && econ && typeof econ.ours === 'function' && econ.ours(profile, entity.factionId)) {
    out.ours = true;
    // SPEC-v47 C5: kendi birliginin son kaybini yerine koymanin tutari; gucu gizlenmis birlikte gitmez. Parasi odeyen ulkeyi ele verir: tarafin
    // masada baglandigi ulkeyi bilmeyen giris okumaz, yalniz o ulkenin delegasyonu okur
    if (entity.toll && entity.toll.f === entity.factionId && powerSight(profile, entity, layer) === 3 && readsMoney(profile, entity.toll.o, econ)) out.tollView = { cost: entity.toll.cost, code: entity.toll.code };
  }
  // SPEC-v11 karar 7 (IST-6), SPEC-v12 3.4: ikonu yalniz istihbarat acilisi sayesinde goren taraf, aciklamayi goren
  // kimlikler arasinda degilse (intelNotesOf) aciklamayi ve gorseli almaz (Kriz Masasinin notu karsi tarafa gitmesin).
  // Ikonu zaten goren taraf ve bayragi olmayan eski kayit bugunku gibi: aciklama gider.
  if (seesOnlyByIntel(profile, entity, layer) && !seesIntelNotes(profile, entity)) {
    out.description = '';
    out.descriptionEn = '';
    out.imageUrl = '';
  }
  return out;
}

// v29 (dogrulama K-3, D V-3 ilkesi): ilin sahibi (owner) izleyicinin goremedigi bir devlet ogesiyse ogenin kimligi gitmez;
// yerine hicbir ogeye ait olmayan sabit deger gider. Delege ili taban sahibine (or. Turkiye) yazmaz, "bir bolgenin" der
// (istemci ownerDisplayName: "Adsiz bolge"); hangi ogenin oldugu ve iki ilin ayni gizli ogeye ait olup olmadigi gizli kalir.
// canSeeItem verilmezse her oge sahibi gizlenir (guvenli varsayilan).
export const HIDDEN_OWNER = 'gizli_000000';
function hideItemOwner(out, canSeeItem) {
  if (out && isItemOwner(out.owner) && !(canSeeItem && canSeeItem(out.owner))) out.owner = HIDDEN_OWNER;
  return out;
}

const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function redactLayer(layer) {
  const out = { ...layer };
  delete out.visibility;
  return out;
}

// state: sunucunun tam durumu (tel bicimi)
//   { session, me, profiles[], groups[], layers[], items[], countries{code:override}, palette[], factions[], relations{},
//     unitTypes[], battles[], balance{}, log[], online[] }
// Donen deger ayni bicimdedir; admin icin tam kopya, digerleri icin suzulmus ve gizlilik alanlari silinmis. factions,
// relations, unitTypes, battles ve denge ayarlari (balance, SPEC-v6) delege kopyasinda hic yer almaz (SPEC-v5 1);
// "delege gozuyle bak" da ayni sonucu gorur.
// shared: ayni durumu art arda cok izleyici icin suzerken ortak parca (viewContext(state)); kartlarin gorunumu bir kez hesaplanir.
// Sunucu twinOf'u da ekler (server/state-wire.js wireContext): ayni icerikli ikon kopyalari izleyiciler arasinda tek nesne olur.
const once = (fn) => { let v; let done = false; return () => { if (!done) { v = fn(); done = true; } return v; }; };
export const viewContext = (state) => ({
  // SPEC-v48 D: ogelerin izleyiciden bagimsiz hazirligi. shared: kopyasi izleyiciye yalniz copyBits'in sordugu sorularla bagli oge
  itemFacts: once(() => {
    const layers = new Map(state.layers.map((l) => [l.id, l]));
    const of = (it) => ({ it, vis: effectiveVisibility(it, layers.get(it.layerId)), shared: !it.intel && !it.forcesHidden && !it.forcesFor && !it.toll, views: [] });
    return { rows: state.items.map(of), ordered: state.items.some(hasListOrder) };
  }),
  commandParts: once(() => commandParts(state)),
  fxUsage: once(() => fxUsage(state.govs)),
  effectsOf: effectsLookup(state),
  ...govLinkContext(state.session && state.session.settings, state.items, state),
});
// SPEC-v47 D4: ayni anlik goruntude ayni cevaplari alan izleyiciler ogenin tek kopyasini paylasir: duzenler mi, onun mu, kendi tarafi mi
// (numarali ad da buna bakar, coverTitle), tesisinde economySight'in uc cevabi
const copyBits = (profile, it, econ, sight) => (canEditEntity(profile, it) ? 1 : 0) + (it.createdBy === profile.id ? 2 : 0)
  + (it.factionId && econ.ours && econ.ours(profile, it.factionId) ? 4 : 0) + (sight ? (sight.hidden ? 8 : 0) + (sight.figures ? 16 : 0) + (sight.siege ? 32 : 0) : 0);
export function filterStateFor(state, profile, shared = null) {
  const pub = publicProfile(profile);
  if (isAdmin(profile)) {
    return { ...state, me: pub };
  }
  const layersById = new Map(state.layers.map((l) => [l.id, l]));
  const unitTypes = new Map((state.unitTypes || []).map((u) => [u.id, u]));
  // Istihbarat sirri yalniz Kriz Masasinin oturum meta'sinda gelir ("taraf gozuyle bak" sunucuyla ayni tahmini kurar)
  const salt = state.session && typeof state.session.intelSalt === 'string' ? state.session.intelSalt : '';
  const ctx = shared || viewContext(state);
  const facts = ctx.itemFacts();
  const rows = facts.rows.filter((f) => seesWith(profile, f.it, f.vis));
  const seen = rows.map((f) => f.it);
  // SPEC-v35 1.4, 1.5: tesis rakamlari ve hukumet kartlari gorulen ogelere ve kartlarin delegasyonuna gore
  const seenIds = new Set(seen.map((it) => it.id));
  // SPEC-v39 9: hukumet kartinin bagli ekonomi gorunumu icin kur tablosu, oyun tarihi ve tesis netleri (govLinkContext)
  const econ = { govs: isPlain(state.govs) ? state.govs : {}, canSeeItem: (id) => seenIds.has(id), owns: ownsLookup(state, profile), ...ctx };
  // SPEC-v31 4: panel sirasi gorunen ogeler arasinda 0..k-1 (alan hic olmayan katmanda alan gitmez). Duzeltme 2 B1: gorunen
  // sira dizi sirasiyla ayniysa da alan gitmez (sunucu yamasi ayni kurali kullanir: realtime.js listRanks)
  const ranks = facts.ordered ? listOrderRanks(seen, { onlyMoved: true }) : new Map();
  const items = rows.map((f) => {
    const { it } = f;
    const copy = (sight) => redactEntity(profile, it, unitTypes, layersById.get(it.layerId), salt, econ, sight);
    const sight = it.economy ? economySight(it, profile, econ) : null;
    if (econ.twinOf && f.shared && !ranks.has(it.id)) {
      const k = copyBits(profile, it, econ, sight);
      return f.views[k] || (f.views[k] = econ.twinOf(it, copy(sight)));
    }
    const out = copy(sight);
    if (ranks.has(it.id)) out.listOrder = ranks.get(it.id);
    return econ.twinOf ? econ.twinOf(it, out) : out;
  });
  const countries = {};
  for (const [code, ov] of Object.entries(state.countries || {})) {
    if (ov.draftOnly) continue; // yalniz taslak: yayina kadar varligi bile delegeye gitmez (Y-10)
    if (canSeeEntity(profile, ov, layersById.get(ov.layerId))) countries[code] = hideItemOwner(redactEntity(profile, ov), econ.canSeeItem);
  }
  const usedLayers = new Set(items.map((i) => i.layerId));
  Object.values(countries).forEach((c) => usedLayers.add(c.layerId));
  const layers = renumberOrder(state.layers
    .filter((l) => usedLayers.has(l.id) || canSeeLayerItself(profile, l))
    .map(redactLayer));
  const myGroups = new Set(profile.groupIds || []);
  // Kriz bulteni (SPEC-v9 2.1): yalniz gorebildikleri, visibility alani silinmis. Eski durumda alan yoksa bos liste.
  // SPEC-v15 6: oge bagi yalniz bu profilin o an gordugu ogeye gider; tek kaynak yukarida suzulmus items listesi.
  const canSeeItem = econ.canSeeItem;
  const bulletins = [];
  for (const b of Array.isArray(state.bulletins) ? state.bulletins : []) {
    const v = viewOfBulletin(profile, b, { canSeeItem });
    if (v) bulletins.push(v);
  }
  // savedAt (son diske yazim) yalniz Kriz Masasina: delege gormedigi islemlerin zamanini bundan okumasin.
  // intelSalt (SPEC-v6 3) tahmini sayinin sirridir: delegeye hic gitmez.
  const session = state.session && typeof state.session === 'object' ? { ...state.session } : state.session;
  if (session && typeof session === 'object') {
    delete session.savedAt;
    delete session.intelSalt;
    // SPEC-v15 5: Kriz Masasinin kayitli gorunumleri delegeye hic gitmez (bir yer imi gizli bir bolgeyi ima edebilir)
    delete session.views;
    // SPEC-v16 6: hazir kriz guncellemeleri delegeye hic gitmez (baslik, not, gorsel, acilis listesi, tur adi)
    delete session.prepared;
    // v19: yalniz Kriz Masasina acilmis il sinirlari delegeye gitmez (shared/admin1.js)
    // SPEC-v40 5: kur tablosunun yalniz bu izleyiciye acik satirlari
    if (session.settings) {
      const ties = tiesForViewer(session.settings.ties, econ.canSeeItem); // SPEC-v41 5.4: iki ulkeyi de gordugu baglar
      const pacts = viewerPacts(state, session.settings.pacts, profile, econ.canSeeItem);
      session.settings = settingsForViewer(session.settings, false);
      session.settings = withTies(withFx(session.settings, fxForViewer(session.settings.fx, econ.fxUsage(), profile, econ.canSeeItem)), ties);
      session.settings = withPacts(session.settings, pacts);
    }
  }
  // v19 son bilinen konum (shared/lastseen.js): yalniz bu profilin sahibi oldugu isaretler, kimin icin oldugu silinmis.
  // Isareti olmayan profile alan hic gitmez (bugunku tel bicimi).
  const lastSeen = lastSeenFor(profile, state.lastSeen);
  // SPEC-v25 5.4: profilin kendi tarafinin komutanlik agaci (yalniz gordugu ogeler). Bossa alan yok (bugunku tel bicimi).
  const commands = commandView(state, profile, econ.commandParts);
  // SPEC-v35 1.4: gorebildigi hukumet kartlari (viewOfGov). Bossa alan yok (bugunku tel bicimi).
  const govs = {};
  for (const [key, card] of Object.entries(econ.govs)) {
    const v = viewOfGov(profile, card, econ);
    if (v) govs[key] = v;
  }
  return {
    session,
    me: pub,
    profiles: [pub],
    groups: state.groups.filter((g) => myGroups.has(g.id)),
    layers,
    items,
    countries,
    palette: renumberOrder(markPartyRows(filterPalette(state.palette || [], items, Object.values(countries)), state.factions)),
    bulletins,
    ...(lastSeen.length ? { lastSeen } : {}),
    ...(commands.length ? { commands } : {}),
    ...(Object.keys(govs).length ? { govs } : {}),
    log: [],
    online: [],
  };
}

// Delegeye giden katman/renk etiketi listesinde `order` gorunen kumeye gore 0..n-1 olur: siradaki
// bosluklar gizli varliklarin sayisini ve yerini gostermesin (denetim A-5). Esit order'da dizideki sira
// korunur. Girdi dizisi ve nesneleri degismez; order'i degisenler kopyalanir. Sunucu yama yolu da bunu kullanir.
export function renumberOrder(list) {
  return list
    .map((x, i) => [x, i])
    .sort((a, b) => ((Number(a[0].order) || 0) - (Number(b[0].order) || 0)) || (a[1] - b[1]))
    .map(([x], i) => (x.order === i ? x : { ...x, order: i }));
}

// Ogenin ya da ulke degisikliginin kullandigi renk etiketleri
export function paletteIdsOf(entity) {
  const ids = [];
  if (entity && entity.icon && entity.icon.paletteId) ids.push(entity.icon.paletteId);
  if (entity && entity.style && entity.style.paletteId) ids.push(entity.style.paletteId);
  return ids;
}

// Delegeye yalniz herkese acik etiketler ve gorebildigi varliklarin kullandiklari gider:
// gizli bir fraksiyonun adi renk listesinden sizmaz.
export function filterPalette(palette, visibleItems, visibleCountries = []) {
  const unused = new Set(palette.filter((c) => !c.public).map((c) => c.id)); // hepsi herkese aciksa ogelere hic bakilmaz
  for (const list of [visibleItems, visibleCountries]) {
    for (const e of list) {
      if (!unused.size) return palette.slice();
      paletteIdsOf(e).forEach((id) => unused.delete(id));
    }
  }
  return palette.filter((c) => c.public || !unused.has(c.id));
}

// SPEC-v38: lejant yalniz taraflari gosterir. Ordu listesi (factions) delegeye gitmez; onun yerine izleyicinin zaten gordugu
// herkese acik etiket bir tarafin lejant satiriysa (faction.tagId) gorunumde `party: true` tasir. Turetilmis bayraktir:
// kayda yazilmaz, Kriz Masasinin tam durumunda yoktur, taraf kimligi tasimaz. Girdi nesneleri degismez.
export function markPartyRows(palette, factions) {
  const owned = new Set();
  for (const f of Array.isArray(factions) ? factions : []) if (f && typeof f.tagId === 'string' && f.tagId) owned.add(f.tagId);
  return palette.map((c) => (c.public === true && owned.has(c.id) ? { ...c, party: true } : c));
}

// Tek bir varligin bu profile nasil gidecegi: null = gormemeli. unitTypes: forcesView icin birlik turleri
// (verilmezse forcesView kurulmaz; gizli veri yine de gitmez). salt: oturumun istihbarat sirri (tahmini sayi icin).
// SPEC-v35 1.5: econ { govs, canSeeItem } tesis rakamlarini ve devlet sahibini cozer (verilmezse rakam gitmez, devlet sahibi gizli).
export function viewOfItem(profile, item, layer, unitTypes = null, salt = '', econ = null) {
  if (!canSeeEntity(profile, item, layer)) return null;
  return isAdmin(profile) ? item : redactEntity(profile, item, unitTypes, layer, salt, econ);
}

// SPEC-v36 3: sahip -> etki katkilari (shared/effects.js effectsIndex). Durumun butun ikonlarindan (izleyicinin goremedikleri dahil:
// etkin deger herkes icin aynidir), ilk sorulusta bir kez kurulur. Kart yoksa hic kurulmaz.
export function effectsLookup(state) {
  let index = null;
  return (owner) => {
    if (!index) index = effectsIndex(state && Array.isArray(state.items) ? state.items : []);
    return index.get(owner) || null;
  };
}

// SPEC-v44 1.7: taraf izleyicinin kendi tarafi mi (ilk sorulusta bir kez)
export function ownsLookup(state, profile) {
  let own = null;
  return (factionId) => (own || (own = ownFactionsOf(state, profile))).has(factionId);
}

// SPEC-v35 1.5: tek oge kopyasi icin econ baglami (op yaniti); canSeeItem tembel kurulur
export function econContextFor(state, profile) {
  let seen = null;
  return {
    govs: state && isPlain(state.govs) ? state.govs : {},
    owns: ownsLookup(state, profile),
    effectsOf: effectsLookup(state),
    ...govLinkContext(state && state.settings, state && state.items, state),
    canSeeItem(id) {
      if (!seen) {
        const layers = new Map((state && Array.isArray(state.layers) ? state.layers : []).map((l) => [l.id, l]));
        seen = new Set((state && Array.isArray(state.items) ? state.items : []).filter((it) => canSeeEntity(profile, it, layers.get(it.layerId))).map((it) => it.id));
      }
      return seen.has(id);
    },
  };
}

// SPEC-v35 1.4: hukumet karti bu profile nasil gider: null = gormemeli. Kriz Masasi ham karti alir. Delegasyon (card.delegation)
// kartin tamamini okur. SPEC-v37 1.1: oteki izleyici (rakip delege, gozlemci, sunum kipi PUBLIC_VIEWER) karti her zaman salt okunur
// gorur; kartin visibility alani artik okunmaz (eski kayitta durur). Gizli bolumler, kasa hareketleri, updatedAt ve gizlilik
// alanlari redactGov'da duser. Devlet kartinin anahtari devlet ogesinin kimligidir: ogeyi goremeyen izleyiciye kart hic gitmez
// (canSeeItem verilmezse devlet karti gitmez: guvenli varsayilan).
// SPEC-v36 3: alanlar etkin degerle gider (taban + ikon etkileri; effectsOf verilmezse taban). Etki gizli bolumler dustukten sonra
// uygulanir: gizli bolumun ne degeri ne etkisi gider. Delegasyon ek 'eff' dokumunu alir (gorebildigi ikonlar adiyla, goremediklerinin
// payi tek 'other' toplami); oteki izleyiciye taban ve dokum gitmez (fark gizli ikonu ele verirdi). Kriz Masasi ham karti alir.
// SPEC-v39 9.1: bagli ekonomisi acik ya da borc kalemi olan kartta sira redactGov -> etkiler -> econView -> model silinir. redactGov
// modeli zaten siler; capalar ve kaymalar ham karttan econView'a verilir, sonucta kopyada model yoktur. Gizli bolumdeki surucu kopyada
// olmadigi icin bagi noData ile atlanir (oteki izleyici gizli bolumun izini bag payindan okuyamaz). Kartta bos olan turetilmis
// alanlar (3.5 H) kopyaya yazilmaz: istemci etkin degerlerden kendisi turetir (eski tel bicimi). Delegasyon ayrica 'why' (Neden?
// dokumu), 'money' (aylik net dokumu), 'calc' (hesaplanan gostergeler) ve 'last' (son tarih ilerlemesinin ozeti) alir; oteki
// izleyiciye bunlar gitmez. ctx: { canSeeItem, effectsOf, fx, gameDate, facilityNetsOf, linkCache } (govLinkContext). Bag
// hesabi linkGovViews ile verilen islevle yapilir (sunucu shared/econ-link.js econView verir); verilmemisse bugunku yol.
export function viewOfGov(profile, card, ctx = {}) {
  const { canSeeItem, effectsOf } = ctx || {};
  if (!profile || !card || typeof card !== 'object') return null;
  if (isAdmin(profile)) return card;
  if (isItemOwner(card.id) && !(typeof canSeeItem === 'function' && canSeeItem(card.id) === true)) return null;
  const delegation = inParties(card.delegation, profile);
  // SPEC-v48 D: oteki izleyicilerin hepsine ayni giden kopya (linkedGovView): sunucunun tam durumunda (twinOf) ve yamalarinda (oneCopy) ayni anlik goruntude bir kez kurulur
  const same = !delegation && ctx && ctx.linkCache instanceof Map ? ctx.linkCache.get(card) : null;
  if (same && same.all) return same.all;
  // SPEC-v41: haritanin girdileri (isgal, ordu, baglar, alacaklar); motor verilmediyse yalniz tesis etkileri
  const world = linkView && ctx && typeof ctx.worldOf === 'function' ? ctx.worldOf(card.id) : null;
  const contribs = world ? world.contribs : typeof effectsOf === 'function' ? effectsOf(card.id) : null;
  if (linkView && isLinkedCard(card, world && world.lends)) return linkedGovView(card, delegation, contribs, ctx || {}, world);
  const red = hideRelationCodes(dropNeutral(redactGov(card, { delegation })), canSeeItem);
  const out = delegation ? red : roughMoneys(red, false);
  if (!contribs || !contribs.length) return out;
  const { card: eff0, explain } = applyEffects(out, contribs);
  const eff = prevWithEffects(eff0, contribs);
  if (!delegation) return eff;
  const shown = explainForViewer(explain, canSeeItem);
  return Object.keys(shown).length ? { ...eff, eff: shown } : eff;
}

// SPEC-v46 O5: baska ulkenin kasasi (iki anlamli basamak) ve ic borcu (uc; kasasi bos ulkede acik ve takviye oraya yazilir) yaklasik gider;
// egilimdeki eski deger de
const roughDebt = (v) => roughMoney(v, 3);
const tidy = (v) => Number(v.toPrecision(9)); // son basamaklarin oynamasi gizli bir degisikligi haber vermesin
function roughMoneys(view, debt) {
  const { econ, prev } = view;
  const num = (o, k) => isPlain(o) && typeof o[k] === 'number';
  const now = [num(econ, 'budget'), debt && num(econ, 'debt')];
  const was = [num(prev, 'econ.budget'), debt && num(prev, 'econ.debt')];
  if (!(now[0] || now[1] || was[0] || was[1])) return view;
  const out = { ...view };
  if (now[0] || now[1]) {
    out.econ = { ...econ };
    if (now[0]) out.econ.budget = roughMoney(econ.budget);
    if (now[1]) out.econ.debt = roughDebt(econ.debt);
  }
  if (was[0] || was[1]) {
    out.prev = { ...prev };
    if (was[0]) out.prev['econ.budget'] = roughMoney(prev['econ.budget']);
    if (was[1]) out.prev['econ.debt'] = roughDebt(prev['econ.debt']);
  }
  return out;
}
// Borc toplamlari o yuvarlak sayilardan: calc ve E gercek degerler, raised bu ay alinip ay basinda ic borca yazilacak tutar (o gune dek
// gorunmez). Ic borcu bilinmeyen ulkede komite basindan beri alinan borc (sinceStart) hic gitmez: ay basini beklemeden birikir ve sifirdan
// basladigi icin gizli bir takviyenin ya da ordunun tutarini kurusu kurusuna verirdi; toplam orada yalniz gorulen borctur
function roughTotals(calc, E, raised) {
  const out = { ...calc };
  delete out.sinceStart;
  const known = typeof E.debt === 'number';
  const over = typeof E.budget === 'number' && E.budget < 0 ? -E.budget : 0;
  if (typeof calc.totalDebt === 'number') {
    const loans = Math.max(0, calc.totalDebt - (known ? E.debt + raised : calc.sinceStart || 0) - over);
    const total = loans + (known ? roughDebt(E.debt) : 0) + roughMoney(over);
    if (!known && !(total > 0) && !calc.debtMissing) for (const x of ['totalDebt', 'debtRatio', 'debtLimitUse', 'foreignShare']) delete out[x];
    else {
      const k = total > 0 && calc.totalDebt > 0 ? total / calc.totalDebt : 1;
      out.totalDebt = tidy(total);
      for (const x of ['debtRatio', 'debtLimitUse']) if (typeof calc[x] === 'number') out[x] = tidy(calc[x] * k);
      if (typeof calc.foreignShare === 'number') out.foreignShare = Math.min(100, tidy(calc.foreignShare / k));
    }
  }
  if (typeof calc.intInterest === 'number') out.interestMonthly = tidy((calc.extInterest || 0) + roughDebt(calc.intInterest));
  else if (typeof calc.sinceInterest === 'number') out.interestMonthly = calc.extInterest || 0; // gizli gider o faizden de okunmasin
  return out;
}

// SPEC-v40 5 (S-1, S-3): kur tablosunun satirlari kart gibi suzulur; gizli bir devletin ya da gizli bir borcun parasi kur
// tahtasindan okunmasin. Satir (kur ve kurgusal para) izleyiciye su durumda gider: gordugu bir kartin parasi ya da gordugu bir borc
// kalemi onu kullaniyorsa; ya da hicbir kart kullanmiyor ve satiri masa elle eklemisse (fx.auto'da degilse). Yalniz gizli yerde
// kullanilan para gitmez. Boylece izleyicinin gordugu her tutarin kuru vardir: istemci eksik kurla hesap yapmaz. Isaretin kendisi
// (auto) hic gitmez. Hangi kartin ve bolumun gorundugu viewOfGov ve redactGov ile ayni kuraldir.
// fxUsage: izleyiciden bagimsiz parca (anlik goruntu basina bir kez). fxForViewer null donerse alan hic gitmez.
export function fxUsage(govs) {
  const codesOf = (c) => { // her kod bir kez
    const out = [];
    const add = (x) => { if (typeof x === 'string' && x && !out.includes(x)) out.push(x); };
    add(c.currency);
    if (Array.isArray(c.loans)) for (const l of c.loans) add(l && l.cur);
    return out;
  };
  const cards = [];
  const all = new Set();
  for (const card of Object.values(isPlain(govs) ? govs : {})) {
    if (!isPlain(card)) continue;
    const own = codesOf(card);
    if (!own.length) continue;
    for (const c of own) all.add(c);
    cards.push({ card, own, open: Array.isArray(card.secret) && card.secret.length ? codesOf(redactGov(card, {})) : own });
  }
  return { cards, all };
}
export function fxForViewer(fx, usage, profile, canSeeItem) {
  if (!isPlain(fx)) return null;
  const sees = new Set();
  for (const { card, own, open } of usage.cards) {
    if (isItemOwner(card.id) && !(typeof canSeeItem === 'function' && canSeeItem(card.id) === true)) continue;
    for (const c of inParties(card.delegation, profile) ? own : open) sees.add(c);
  }
  const auto = new Set(Array.isArray(fx.auto) ? fx.auto : []);
  const goes = (code) => sees.has(code) || (!usage.all.has(code) && !auto.has(code));
  const rates = Object.fromEntries(Object.entries(isPlain(fx.rates) ? fx.rates : {}).filter(([code]) => goes(code))
    .map(([code, e]) => { if (!isPlain(e) || e.par === undefined) return [code, e]; const { par: _p, ...rest } = e; return [code, rest]; })); // eslint-disable-line no-unused-vars
  const custom = (Array.isArray(fx.custom) ? fx.custom : []).filter((c) => c && goes(c.code));
  const out = { ...(Object.keys(rates).length ? { rates } : {}), ...(custom.length ? { custom } : {}) };
  return Object.keys(out).length ? out : null;
}
// Ayarlarin kur tablosu degistirilmis kopyasi (fx null: alan yok); degisecek bir sey yoksa ayni nesne
export function withFx(settings, fx) {
  if (!isPlain(settings) || (!fx && settings.fx === undefined)) return settings;
  const out = { ...settings };
  if (fx) out.fx = fx; else delete out.fx;
  return out;
}

// SPEC-v41 5.4: ulkeler arasi baglarin izleyiciye giden listesi: iki ulkeyi de gorene gider (devlet ogesi gorunmuyorsa bag hic gitmez);
// ekonomik buyukluk payi (w) gitmez. Bossa null
export function tiesForViewer(ties, canSeeItem) {
  const sees = (id) => !isItemOwner(id) || (typeof canSeeItem === 'function' && canSeeItem(id) === true);
  const out = (Array.isArray(ties) ? ties : []).filter((t) => isPlain(t) && sees(t.a) && sees(t.b)).map(({ w: _w, via: _v, more: _m, over: _o, ...t }) => t); // eslint-disable-line no-unused-vars
  return out.length ? out : null;
}
// SPEC-v44 2.1: bu izleyicinin gorebildigi anlasmalar (bulten kurali; goremedigi devletinki hic gitmez). Bossa null
export const viewerPacts = (state, pacts, profile, canSeeItem, lookup = undefined) => pactsForViewer(state, pacts, (p) => matchesVisibility(p.visibility, profile), canSeeItem, lookup);
export const withPacts = (settings, pacts) => withList(settings, 'pacts', pacts);
export const withTies = (settings, ties) => withList(settings, 'ties', ties);
function withList(settings, key, list) {
  if (!isPlain(settings) || (!list && settings[key] === undefined)) return settings;
  const out = { ...settings };
  if (list) out[key] = list; else delete out[key];
  return out;
}

// SPEC-v39: bagli kart gorunumunun hesabi. Sunucu (server/ops-gov.js) shared/econ-link.js econView'u verir. Istemci bu modulu
// acilista yukler; econ-link (ve para listesi) gov penceresiyle dinamik gelir (SPEC 2.2), bu yuzden ice aktarilmaz.
// SPEC-v41: worldFn shared/world-inputs.js worldInputs (motorla birlikte gelir)
let linkView = null;
let worldFn = null;
export function linkGovViews(fn, world = null) {
  linkView = typeof fn === 'function' ? fn : null;
  worldFn = linkView && typeof world === 'function' ? world : null;
}

// viewOfGov'un bagli ekonomi baglami: kur tablosu ve oyun tarihi (oturum ayarlari), sahibin tesis netleri (ikon dizisi sirasiyla,
// shared/economy.js facilitiesOf ile ayni), linkCache: kart -> sinif basina hesaplanmis gorunum (delegasyon ve oteki izleyici;
// ayni anlik goruntude profiller paylasir, kur degisince yuzlerce kart bir kez hesaplanir).
// SPEC-v41: state (durumun tamami) verilirse worldOf(sahip) haritanin girdilerini, siegeFor(profil, tesis) o izleyiciye yazilacak isgal
// ya da ablukayi verir; world() butun girdiler (realtime.js iki goruntuyu karsilastirir). Hepsi ilk sorulusta bir kez kurulur.
export function govLinkContext(settings, items, state = null) {
  const st = isPlain(settings) ? settings : {};
  let nets = null;
  let world = null;
  const worldNow = () => { if (!world && worldFn && state) world = worldFn(state); return world; };
  const own = new Map();
  return {
    world: worldNow,
    ours(profile, factionId) {
      if (!state) return false;
      if (!own.has(profile)) own.set(profile, ownFactionsOf(state, profile));
      return own.get(profile).has(factionId);
    },
    worldOf: (owner) => { const w = worldNow(); return w ? w.of(owner) : null; },
    siegeFor(profile, id) {
      const w = worldNow();
      return w && w.siege.map.has(id) && w.siege.seenBy(profile, id) ? w.siege.map : null;
    },
    fx: isPlain(st.fx) ? st.fx : null,
    gameDate: typeof st.gameDate === 'string' ? st.gameDate : '',
    facilityNetsOf(owner) {
      if (!nets) {
        nets = new Map();
        for (const it of Array.isArray(items) ? items : []) {
          if (!it || it.type !== 'marker' || !isPlain(it.economy) || typeof it.economy.owner !== 'string' || !it.economy.owner) continue;
          const o = it.economy.owner;
          if (!nets.has(o)) nets.set(o, []);
          nets.get(o).push(facilityNet(it));
        }
      }
      return nets.get(owner) || [];
    },
    linkCache: new Map(),
  };
}

// Icerigi ayni kopyalarin ortak anahtari (realtime.js metni izleyici basina yeniden kurmasin); yoksa kopyanin kendisi
const sameCopies = new WeakMap();
export const copyKey = (view) => sameCopies.get(view) || view;

// Herkese acik ekonomide oteki izleyicinin de okudugu toplamlar (borc panosunun satirlari)
const PUBLIC_TOTALS = Object.freeze(['totalDebt', 'debtMissing', 'debtRatio', 'debtLimitUse', 'foreignShare', 'interestMonthly', 'renewThisYear', 'dueThisYear',
  'warFatigue']); // SPEC-v41 2.3: yorgunlugu herkes, siyasi sarsintiyi ve nedenleri delegasyon gorur

// Kartin sinif basina (delegasyon ya da oteki izleyici) hesaplanan gorunumu; izleyicinin gordugu ogelere bagli kisim linkedGovView'da
function linkedBase(card, delegation, contribs, ctx, world, nets) {
  const red = redactGov(card, { delegation });
  const input = isPlain(card.model) ? { ...red, model: card.model, ...(card.shocks ? { shocks: card.shocks } : {}) } : red;
  const v = linkView(input, { fx: ctx.fx || null, gameDate: ctx.gameDate || '', contribs: contribs && contribs.length ? contribs : null, facilityNets: nets, brief: !delegation, closed: delegation ? null : card.secret, ...(world ? { world } : {}) });
  const { model: _m, shocks: _s, ...open } = dropNeutral(v.card); // eslint-disable-line no-unused-vars
  let view = open;
  const derived = new Map(); // bolum -> turetilmis alanlari
  for (const k of Array.isArray(v.derived) ? v.derived : []) {
    const [sec, key] = k.split('.');
    if (!isPlain(view[sec]) || !Object.prototype.hasOwnProperty.call(view[sec], key)) continue;
    if (derived.has(sec)) derived.get(sec).add(key); else derived.set(sec, new Set([key]));
  }
  for (const [sec, keys] of derived) {
    const o = copyWithout(view[sec], keys);
    if (Object.keys(o).length) view[sec] = o; else delete view[sec];
  }
  if (contribs && contribs.length) view = prevWithEffects(view, contribs);
  if (!delegation) view = roughMoneys(view, true);
  let extra = null;
  let explain = null;
  // SPEC-v40 E-04: ekonomisi ve kasa defteri acik ulkede oteki izleyici de ayni borc ve faiz toplamlarini okur (kendi gordugu kopyadan
  // hesaplanir: gizli bolumun payi karismaz). Dokum, aylik net ve defter eklenmez.
  const hidden = Array.isArray(card.secret) ? card.secret : [];
  if (!delegation && !hidden.includes('econ') && !hidden.includes('ledger') && isPlain(v.calc)) {
    const totals = {};
    const calc = roughTotals(v.calc, isPlain(v.card.econ) ? v.card.econ : {}, (isPlain(card.model) && card.model.raised) || 0);
    for (const k of PUBLIC_TOTALS) if (typeof calc[k] === 'number') totals[k] = calc[k];
    if (Object.keys(totals).length) extra = { calc: totals };
  }
  if (delegation) {
    extra = {};
    if (isPlain(v.why) && Object.keys(v.why).length) extra.why = v.why;
    if (v.money) extra.money = v.money;
    if (isPlain(v.calc) && Object.keys(v.calc).length) extra.calc = v.calc;
    const land = world && world.land; // SPEC-v46 2: isgal altindaki ve tutulan iller (harita isareti ve dokum satiri)
    if (land && v.money && v.money.parts.occ !== undefined) extra.held = { lost: land.lostAt, held: land.heldAt, gain: land.gain, ...(land.by ? { by: land.by } : {}) };
    if (isPlain(card.model) && isPlain(card.model.last)) extra.last = card.model.last;
    if (contribs && contribs.length) explain = applyEffects(red, contribs).explain;
  }
  return { view, extra, explain };
}

function linkedGovView(card, delegation, contribs, ctx, world = null) {
  const cache = ctx.linkCache instanceof Map ? ctx.linkCache : null;
  const slot = delegation ? 'd' : 'o';
  let entry = cache ? cache.get(card) : null;
  let base = entry ? entry[slot] : null;
  if (!base) {
    // SPEC-v41 0: ordunun payi (askere alinanlar) yalniz delegasyona. Oteki izleyici ekrandaki buyumenin oynadigi andan gizli bir birligin
    // haritaya kondugunu okumasin: onun kopyasi ordu degismemis gibi hesaplanir.
    // SPEC-v46 2: isgalin vergi kaybi ve kazanci da (birligi gormeyen, borctan okumasin)
    if (world && !delegation) world = { ...world, army: null, land: null };
    const nets = world ? world.facilityNets : typeof ctx.facilityNetsOf === 'function' ? ctx.facilityNetsOf(card.id) : [];
    // SPEC-v48 D: masa birlik tasidikca her anlik goruntude yuzlerce kart yeniden hesaplanmasin: girdileri ayni kalan kartin oteki izleyicilere
    // giden hesabi saklanir (ctx.linkMemo, yalniz sunucunun tam durumu). Karsilastirilan: linkedBase'in okudugu her sey
    const memo = !delegation && ctx.linkMemo ? ctx.linkMemo : null;
    const key = memo ? JSON.stringify([ctx.gameDate || '', contribs, nets, world && { ...world, army: undefined, land: undefined }]) : ''; // ikisi yukarida hep null
    const old = memo ? memo.get(card) : null;
    base = old && old.key === key && old.fx === ctx.fx && old.fn === linkView ? old.base : linkedBase(card, delegation, contribs, ctx, world, nets);
    if (memo) memo.set(card, { key, fx: ctx.fx, fn: linkView, base });
    if (cache) {
      if (!entry) { entry = {}; cache.set(card, entry); }
      entry[slot] = base;
    }
  }
  const hid = hideRelationCodes(base.view, ctx.canSeeItem);
  const out = { ...hid };
  if (!delegation) {
    if (hid === base.view) sameCopies.set(out, base); // gizli kimlik tasimiyorsa oteki izleyicilerin kopyalari ayni iceriktedir
    if (base.extra) Object.assign(out, base.extra);
    if (entry && (ctx.twinOf || ctx.oneCopy) && hideRelationCodes(base.view) === base.view) entry.all = out; // hicbir izleyicide gizlenecek kimlik yok
    return out;
  }
  const shown = base.explain ? explainForViewer(base.explain, ctx.canSeeItem) : {};
  if (Object.keys(shown).length) out.eff = shown;
  return Object.assign(out, base.extra);
}

// SPEC-v37 3.4: egilim (prev) tabandaki eski degerdir; izleyici alani etkin degerle gordugu icin prev de ayni etkilerle gider
// (ok ve "once" ayni olcekte karsilastirilir; aradaki fark gizli ikonun payini vermez). Kriz Masasi ham karti alir.
function prevWithEffects(view, contribs) {
  if (!isPlain(view.prev)) return view;
  const keys = Object.keys(view.prev);
  const pseudo = { id: view.id };
  for (const k of keys) {
    const [sec, key] = k.split('.');
    if (!isPlain(pseudo[sec])) pseudo[sec] = {};
    pseudo[sec][key] = view.prev[k];
  }
  const { card } = applyEffects(pseudo, contribs);
  const prev = {};
  for (const k of keys) {
    const [sec, key] = k.split('.');
    prev[k] = card[sec][key];
  }
  return { ...view, prev };
}

// Asama 1 duzeltmesi A-3: dis iliski satirindaki devlet kimligi, izleyici o devleti goremiyorsa HIDDEN_OWNER olur (il sahibi ve
// tesis sahibiyle ayni kural, hideItemOwner). Delegasyon da: kendi kartini okumak gizli devleti gormeyi gerektirmez.
// SPEC-v41 5.4: alacakli gizli devletse de ayni kural (borc gorunur, kime oldugu gorunmez).
// Bagli satirda yazili ad da devletin adidir (eski kayitlarda adla birlikte saklanir): kimlikle birlikte gider.
// SPEC-v46 O1: kurulumun v42-v45'te yazdigi notr satirlar (adsiz, 5 puan) izleyiciye gitmez; yazilmayan iliski zaten notr okunur (shared/neutral-relations.js)
function dropNeutral(out) {
  const idle = (x) => x && !x.name && x.code && x.score === 5;
  if (!out || !Array.isArray(out.relations) || !out.relations.some(idle)) return out;
  const { relations, ...rest } = out;
  const left = relations.filter((x) => !idle(x));
  return left.length ? { ...rest, relations: left } : rest;
}
export function hideRelationCodes(out, canSeeItem) {
  if (out && Array.isArray(out.loans) && out.loans.some((l) => l && isItemOwner(l.lender) && !(typeof canSeeItem === 'function' && canSeeItem(l.lender) === true))) {
    out = { ...out, loans: out.loans.map((l) => (l && isItemOwner(l.lender) && !(typeof canSeeItem === 'function' && canSeeItem(l.lender) === true) ? { ...l, lender: HIDDEN_OWNER } : l)) };
  }
  // SPEC-v47 B1: kasa satirinda gorulmeyen devletin kimligi de
  const unseen = (r) => r && isPlain(r.loan) && isItemOwner(r.loan.who) && !(typeof canSeeItem === 'function' && canSeeItem(r.loan.who) === true);
  if (out && Array.isArray(out.ledger) && out.ledger.some(unseen)) out = { ...out, ledger: out.ledger.map((r) => (unseen(r) ? { ...r, loan: { ...r.loan, who: HIDDEN_OWNER } } : r)) };
  if (!out || !Array.isArray(out.relations)) return out;
  const sees = (id) => typeof canSeeItem === 'function' && canSeeItem(id) === true;
  if (!out.relations.some((x) => x && isItemOwner(x.code) && !sees(x.code))) return out;
  return { ...out, relations: out.relations.map((x) => (x && isItemOwner(x.code) && !sees(x.code) ? { ...x, name: '', code: HIDDEN_OWNER } : x)) };
}

// Hukumet kartlarinin dis iliski satirlarinda gecen devlet kimlikleri (kimlik -> kart anahtarlari). realtime.js: devlet
// ogesinin gorunurlugu degisince bu kartlarin delege kopyasi da degisir.
export function govRelationRefs(govs) {
  const out = new Map();
  if (!isPlain(govs)) return out;
  for (const [key, card] of Object.entries(govs)) {
    const refs = [...(card && Array.isArray(card.relations) ? card.relations.map((x) => x && x.code) : []),
      ...(card && Array.isArray(card.loans) ? card.loans.map((l) => l && l.lender) : []), // SPEC-v41: alacakli devlet de
      ...(card && Array.isArray(card.ledger) ? card.ledger.map((r) => r && isPlain(r.loan) && r.loan.who) : [])]; // SPEC-v47 B1
    for (const code of refs) {
      if (!isItemOwner(code)) continue;
      if (!out.has(code)) out.set(code, new Set());
      out.get(code).add(key);
    }
  }
  return out;
}

// canSeeItem(id): izleyicinin o ogeyi gorup gormedigi (ilin sahibi gizli devlet ogesiyse kimligi gitmez, hideItemOwner)
export function viewOfCountry(profile, ov, layer, { canSeeItem } = {}) {
  if (ov && ov.draftOnly && !isAdmin(profile)) return null; // yalniz taslak kayit: yayina kadar gitmez (Y-10)
  const v = viewOfItem(profile, ov, layer);
  return v && !isAdmin(profile) ? hideItemOwner(v, canSeeItem) : v;
}

// Kriz bulteni (SPEC-v9 2.1) bu profile nasil gider: null = gormemeli. Katman yok; 'inherit' ya da bozuk gorunurluk
// yalniz Kriz Masasi sayilir. Delegeye yalniz { id, text, createdAt, updatedAt } gider (gorunurluk listesi baska
// taraflarin kimligini tasir). updatedAt yalniz metin degisince oynar (server/bulletins.js): gorunurlugu degisip yine
// goren delegenin kopyasi birebir ayni kalir, yama gitmez.
// SPEC-v11 karar 11: bultenin gorselleri varsa kucuk ust bilgi listesi (media) de gider; gorselsiz bultenin delege
// kopyasi bugunkuyle birebir aynidir (alan eklenmez). Gorsel baytlarini ayni suzgec korur (server/routes.js).
// SPEC-v15 6: haritaya ilistirme. Koordinat bagi (place) bulteni goren herkese gider (Kriz Masasi bilerek yazdi). Oge
// bagi (itemId) yalniz canSeeItem(itemId) === true iken gider; aksi halde anahtar hic yoktur (ne null ne bos dize).
// Ucuncu arguman verilmezse oge bagi hic gitmez (guvenli varsayilan: present.js ve routes.js cagrilari). Oge bagi
// varken (gorunmese de) place'e dusulmez: oge noktasini koordinat olarak acmanin yolu yok.
export function viewOfBulletin(profile, b, { canSeeItem } = {}) {
  if (!profile || !b || typeof b !== 'object') return null;
  if (isAdmin(profile)) return b;
  const vis = normalizeVisibility(b.visibility, { forLayer: true });
  if (!matchesVisibility(vis, profile)) return null;
  const out = { id: b.id, text: b.text, createdAt: b.createdAt, updatedAt: b.updatedAt };
  if (Array.isArray(b.media) && b.media.length) out.media = b.media;
  // SPEC-v14 4.1: sabitleme gorunurlugu degistirmez; yalniz zaten gorulen bultenin kopyasina isaret eklenir. Gorulmeyen
  // bulten sabitlenince iki kopya da null kalir ve delegeye hicbir sey gitmez (sabitlemenin varligi bile sizmaz).
  if (b.pinned === true) out.pinned = true;
  if (typeof b.itemId === 'string' && b.itemId) {
    if (typeof canSeeItem === 'function' && canSeeItem(b.itemId) === true) out.itemId = b.itemId;
  } else if (b.place && typeof b.place === 'object' && !Array.isArray(b.place)) {
    out.place = b.place;
  }
  if (typeof b.source === 'string' && b.source) out.source = b.source; // SPEC-v44 2.3
  return out;
}

export function viewOfLayer(profile, layer, hasVisibleContent) {
  if (isAdmin(profile)) return layer;
  if (hasVisibleContent || canSeeLayerItself(profile, layer)) return redactLayer(layer);
  return null;
}
