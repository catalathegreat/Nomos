// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Taraf islemleri (v24, docs/tasarim-v24/
// taraf-tasarim.md 12): party:create, party:update, party:link, party:joinVisibility, party:legend, faction:relations.
// Hepsi yalniz Kriz Masasi (admin: true). Kural: ONCE her sey dogrulanir, SONRA yazilir (applyOp geri sarmaz); reddedilen
// istek oturumu bayt bayt ayni birakir. Varliklar yerinde degistirilmez, yenisi konur.
// Saklanan bir "taraf" kaydi yoktur: giris profiles'ta, ordu factions'ta, lejant satiri palette'te durur (shared/party.js).
// Sifre yalniz ozetlenir: gunluge, geri al sirasina, yamaya ve yanita girmez.
// Moduller: yalniz ops-helpers.js, lastseen.js ve auth.js (ops.js ve savas modulleri alinmaz).
import crypto from 'node:crypto';
import {
  normalizeFaction, normalizeGroup, normalizeHex, normalizeVisibility, normalizeParties, publicProfile, validUsername, ROLES, LIMITS,
  PARTY_IDS_MAX,
} from '../shared/schema.js';
import { RELATIONS, DEFAULT_RELATION, relationKey, relationOf } from '../shared/units.js';
import { isAdmin, intelNotesOf } from '../shared/visibility.js';
import { followsColor, hasVisibleText, joinKind, nextColor, signInHasColor } from '../shared/party.js';
import { partyRecolor, wornCounts } from '../shared/party-paint.js';
import {
  fail, isObj, hasOwn, checkTextFields, DISPLAY_NAME_FIELDS, makeProfile, findProfileByUsername, existingProfileIds,
  existingGroupIds, cleanGroupIds, maxOrder, uniqueIdIn, setTitle, paletteOf, checkCountCap, checkPassword, checkPartyCount,
  USERNAME_ERR, USERNAME_TAKEN, addPartyTag, checkPartyCountry, syncPartyTag, removePaletteEntry, setIntelNotes, REQ_ID_RE, createReqMemory, LEGEND_ROW_CAP,
} from './ops-helpers.js';
import { hashPasswordSync } from './auth.js';
import { dropMarks } from './lastseen.js';

export { REQ_ID_RE, REQ_MAX, REQ_TTL_MS } from './ops-helpers.js';
export const RELATIONS_MAX = 4950; // 100 ordunun butun ciftleri

const PARTY_404 = ['Taraf bulunamadı', 'Party not found'];
const SIGNIN_404 = ['Giriş bulunamadı', 'Sign-in not found'];
const NAME_ERR = ['Tarafın adını yazın', 'Enter the name of the party'];
const NAME_LONG = [`Ad en fazla ${LIMITS.name} karakter olabilir`, `The name can be at most ${LIMITS.name} characters`];
const NO_ADMIN = ['Kriz Masası hesabı bir tarafın girişi olamaz', 'A Crisis Staff account cannot be the sign-in of a party'];

// Taraf adi: gorunen en az bir karakter, en cok LIMITS.name. Doner: kirpilmis ad
function checkName(v) {
  if (!hasVisibleText(v)) fail(...NAME_ERR);
  if (v.trim().length > LIMITS.name) fail(...NAME_LONG);
  return v.trim();
}

function checkColor(v) {
  const hex = normalizeHex(v);
  if (!hex) fail('Geçersiz renk', 'Invalid color');
  return hex;
}

const isBlank = (v) => v === undefined || v === null || v === '';
const isRelation = (v) => RELATIONS.some((x) => x.key === v);
const linkedIds = (f) => (isObj(f.parties) && Array.isArray(f.parties.profiles) ? f.parties.profiles : []);

// ---- reqId (ops-helpers.js createReqMemory): yanit gelmeyince yeniden basilan party:create ikinci tarafi dogurmaz. Ayni reqId
// baska icerikle gelirse ilk sonuc sameRequest: false ile doner: istemci karti sifresiz acar. Icerik yalniz surece ozgu
// anahtarla ozetlenir.
const requests = createReqMemory();
const SECRET = crypto.randomBytes(32);
const digestOf = (op) => crypto.createHmac('sha256', SECRET).update(JSON.stringify([op.name, op.color, op.account, op.group, op.faction,
  op.relations, op.legend])).digest('base64url');

// v24 duzeltme S-6: hatirlanan sonucun BUGUNKU hali. Arada silinen kayit yanita girmez; acilan hicbir sey kalmadiysa null:
// istek bilinmiyor sayilir ve yeniden islenir (var olmayan girisin karti acilmasin). join: var olan orduya giris (ordu bu
// istekle dogmadi, durmasi yetmez).
function aliveResult(s, hit) {
  const { profile, faction, group } = hit.data;
  const p = profile ? s.profiles.find((x) => x.id === profile.id) : null;
  const f = faction ? s.factions.find((x) => x.id === faction.id) : null;
  if (!p && (hit.join || !f)) return null;
  const g = group ? s.groups.find((x) => x.id === group.id) : null;
  return { ...(g ? { group: g } : {}), ...(p ? { profile: publicProfile(p) } : {}), ...(f ? { faction: f } : {}) };
}

// peek true: yalniz reqId'nin sonucu sorulur (bilinmiyorsa { known: false }).
// { reqId?, name, color?, account: null|{ username, password, role?, canEdit?, groupIds?, displayName?, displayNameEn? },
//   group: null|{ name }, faction: null|{ id }|{}, relations?: { [factionId]: iliski }, legend? }
// Ret sirasi tasarim 12. Var olan orduya baglanirken renk ve ad ordunun kalir; iliski ve lejant yalniz yeni orduyla.
function createParty(s, P, op, r, ctx) {
  const now = Date.now();
  const reqId = isBlank(op.reqId) ? '' : op.reqId;
  if (reqId && (typeof reqId !== 'string' || !REQ_ID_RE.test(reqId))) fail('İstek kimliği geçersiz', 'The request id is invalid');
  const before = reqId ? requests.recall(s, P, reqId, now) : null;
  const alive = before ? aliveResult(s, before) : null;
  if (alive) {
    r.readOnly = true;
    r.data = { ...alive, replay: true, sameRequest: before.digest === digestOf(op) };
    return;
  }
  // v24 duzeltme K3: yaniti kaybolan istegin sonucu sorulur, hicbir sey acilmaz (pencere kapanirken)
  if (op.peek === true) {
    r.readOnly = true;
    r.data = { known: false };
    return;
  }
  for (const k of ['account', 'group', 'faction', 'relations']) {
    if (!isBlank(op[k]) && !isObj(op[k])) fail('Taraf bilgisi geçersiz', 'The party data is invalid');
  }
  const account = isObj(op.account) ? op.account : null;
  const join = isObj(op.faction) && !isBlank(op.faction.id); // 0 ve false da kimlik sayilir: bulunamaz, reddedilir
  const army = isObj(op.faction) && !join;
  // ad, renk
  const name = join && isBlank(op.name) ? '' : checkName(op.name);
  const color = isBlank(op.color) ? nextColor(s) : checkColor(op.color);
  if (!account && !army) {
    if (join) fail('Tarafa eklenecek giriş bilgisi eksik', 'The sign-in to add to the party is missing');
    fail('En az biri gerekli: giriş ya da ordu', 'At least one is needed: a sign-in or an army');
  }
  // giris
  let username = '';
  let role = 'delegate';
  if (account) {
    if (account.role === 'admin') fail('Taraf eklerken Kriz Masası rolü verilemez', 'The Crisis Staff role cannot be given when adding a party');
    role = isBlank(account.role) ? 'delegate' : account.role;
    if (!ROLES.includes(role)) fail('Geçersiz rol', 'Invalid role');
    checkTextFields(account, DISPLAY_NAME_FIELDS);
    username = typeof account.username === 'string' ? account.username.trim() : '';
    if (!validUsername(username)) fail(...USERNAME_ERR);
    if (findProfileByUsername(s, username)) fail(...USERNAME_TAKEN);
    checkPassword(account.password);
    checkCountCap(s, 'profiles');
  }
  // kabine
  let groupName = '';
  if (isObj(op.group)) {
    if (!account) fail('Kabine yalnız girişle birlikte açılır', 'A cabinet is created only together with a sign-in');
    if (!hasVisibleText(op.group.name)) fail('Kabinenin adını yazın', 'Enter the name of the cabinet');
    if (op.group.name.trim().length > LIMITS.name) fail(...NAME_LONG);
    groupName = op.group.name.trim();
    checkCountCap(s, 'groups');
  }
  // ordu
  if (army && s.factions.length >= LIMITS.factions) {
    fail(`Bu komitede en fazla ${LIMITS.factions} taraf ordusu olabilir`, `This committee can have at most ${LIMITS.factions} party armies`);
  }
  const target = join ? s.factions.find((f) => f.id === op.faction.id) : null;
  if (join && !target) fail(...PARTY_404);
  if (army) checkPartyCountry(s, op.faction.country); // SPEC-v46 1: yeni tarafin ulkesi ya da '-' (milis)
  // iliskiler
  const rel = isObj(op.relations) ? Object.entries(op.relations) : [];
  if (rel.length > LIMITS.factions) fail('Taraf bilgisi geçersiz', 'The party data is invalid');
  const known = new Set(s.factions.map((f) => f.id));
  for (const [fid, value] of rel) {
    if (!known.has(fid)) fail(...PARTY_404);
    if (!isRelation(value)) fail('Geçersiz ilişki', 'Invalid relation');
  }
  const legend = op.legend === true;
  if (!army && (rel.length || legend)) {
    fail('İlişki ve lejant yalnız yeni bir orduyla birlikte verilir', 'Relations and the legend row can be given only with a new army');
  }
  if (legend && paletteOf(s).length >= LIMITS.palette) {
    fail(...LEGEND_ROW_CAP());
  }
  if (target) checkPartyCount(linkedIds(target).length + 1);

  // ---- yazim: buradan sonra ret yok
  const out = {};
  let group = null;
  if (groupName) {
    group = normalizeGroup({ name: groupName, nameEn: '', color: target ? target.color : color });
    group.id = uniqueIdIn(existingGroupIds(s), group.id, 'g');
    s.groups = [...s.groups, group];
    r.changed.groups.add(group.id);
    out.group = group;
  }
  let profile = null;
  if (account) {
    const shown = hasVisibleText(account.displayName) ? account.displayName.trim() : (name || target.name);
    profile = makeProfile({
      username,
      displayName: shown,
      displayNameEn: hasVisibleText(account.displayNameEn) ? account.displayNameEn.trim() : '',
      role,
      passHash: (ctx && ctx.passHash) || hashPasswordSync(account.password),
      groupIds: [...cleanGroupIds(s, account.groupIds), ...(group ? [group.id] : [])],
      canEdit: role === 'delegate' && account.canEdit === true,
      color: target ? target.color : color,
    });
    profile.id = uniqueIdIn(existingProfileIds(s), profile.id, 'p');
    s.profiles = [...s.profiles, profile];
    r.changed.profiles.add(profile.id);
    out.profile = publicProfile(profile);
  }
  let faction = null;
  if (army) {
    faction = normalizeFaction({ name, color, ...(op.faction.country ? { country: op.faction.country } : {}), ...(profile ? { parties: { profiles: [profile.id], groups: [] } } : {}) }, maxOrder(s.factions) + 1);
    faction.id = uniqueIdIn(known, faction.id, 'f');
    if (legend) faction.tagId = addPartyTag(s, r, faction).id;
    s.factions = [...s.factions, faction];
    const changed = rel.filter(([, value]) => value !== DEFAULT_RELATION);
    if (changed.length) {
      const relations = { ...s.relations };
      for (const [fid, value] of changed) relations[relationKey(faction.id, fid)] = value;
      s.relations = relations;
      r.changed.relations = true;
    }
  } else if (target) {
    faction = { ...target, parties: addLinks(target, [profile.id]) };
    s.factions = s.factions.map((f) => (f.id === target.id ? faction : f));
  }
  if (faction) {
    r.changed.factions.add(faction.id);
    out.faction = faction;
  }
  const title = target ? `${target.name}: ${profile.displayName}` : name;
  if (target) r.fields = ['signIn']; // gunlukte "taraf ekledi" yerine "giris ekledi" yazar
  r.target = faction ? faction.id : profile.id;
  setTitle(r, title, title);
  r.data = out;
  if (reqId) requests.remember(s, P, reqId, { data: out, join, digest: digestOf(op) }, now);
}

// Var olan girislere ekler (tekrarsiz); kabineler korunur
function addLinks(faction, profileIds) {
  const cur = normalizeParties(faction.parties) || { profiles: [], groups: [] };
  return { profiles: [...new Set([...cur.profiles, ...profileIds])], groups: cur.groups };
}

// Girisin kimligi dogrulanir: var, Kriz Masasi degil. Doner: profil
function signIn(s, id) {
  const p = typeof id === 'string' ? s.profiles.find((x) => x.id === id) : null;
  if (!p) fail(...SIGNIN_404);
  if (isAdmin(p)) fail(...NO_ADMIN);
  return p;
}

// v50: Taraf cipi bu taraflari gosteren ulke, il ve cizimler (shared/party-paint.js partyRecolor). changes: [{ id, from, to }]; taraflarin
// kaydi yazildiktan sonra, hepsi icin bir kez cagrilir. Doner: boyananlarin sayilari; sifir olan yazilmaz (yalniz Kriz Masasinin yanitina girer)
export function recolorWorn(s, r, changes) {
  const list = partyRecolor(s, changes);
  const items = new Map();
  for (const { coll, id, after } of list) {
    if (coll === 'items') items.set(id, after); else s.countries[id] = after;
    r.changed[coll].add(id);
  }
  if (items.size) s.items = s.items.map((it) => items.get(it.id) || it);
  return Object.fromEntries(Object.entries(wornCounts(list)).filter(([, n]) => n));
}

// Ordunun ad ve rengini degistirir: faction, hala eski rengi tasiyan ikonlar, lejant etiketi (cizim ve ulkeler: recolorWorn). Yalniz renk
// degisen ikonun updatedAt'i OYNAMAZ: renk tek basina "Haritadaki yenilikler" sayilmaz (yama yine gider). Doner: boyanan ikon sayisi
function rewriteFaction(s, r, old, next) {
  s.factions = s.factions.map((f) => (f.id === old.id ? next : f));
  r.changed.factions.add(old.id);
  syncPartyTag(s, r, old, next);
  if (old.color === next.color) return 0;
  let icons = 0;
  s.items = s.items.map((it) => {
    if (!followsColor(it, old.id, old.color)) return it;
    icons++;
    r.changed.items.add(it.id);
    return { ...it, icon: { ...it.icon, color: next.color } };
  });
  return icons;
}

// { factionId, profileIds?, patch: { name?, color? } }. Ordusuz tarafin adi ve rengi profile:update ile degisir.
// profileIds verilmezse: girislerden gorunen adi hala eski ordu adi olanlar yeni adi, rengi hala eski ordu rengi olanlar
// (ve karti bu ordu olanlar) yeni rengi alir. Verilirse: TAM o girisler yazilir (bos liste: hicbiri); ad penceresinin
// "girisin gorunen adi da degissin" kutusu ve "Giris rengi farkli, Esitle" bunu kullanir. Ad yazilirken iki dil birlikte:
// displayNameEn bosalir. Geri al girisin adini ve rengini de dondurur (server/undo.js signs); profil nesnesi siraya girmez.
// Ordu degismediyse (Esitle) gunluk ve adim alanlari 'signIn' ile baslar: etiket girisi soylesin.
function updateParty(s, P, op, r) {
  const old = s.factions.find((f) => f.id === op.factionId);
  if (!old) fail(...PARTY_404);
  if (!isObj(op.patch)) fail('Değişiklik bilgisi eksik', 'Change data is missing');
  const hasName = hasOwn(op.patch, 'name');
  const hasColor = hasOwn(op.patch, 'color');
  if (!hasName && !hasColor) fail('Değişiklik bilgisi eksik', 'Change data is missing');
  const name = hasName ? checkName(op.patch.name) : old.name;
  const color = hasColor ? checkColor(op.patch.color) : old.color;
  let picked = null;
  if (!isBlank(op.profileIds)) {
    if (!Array.isArray(op.profileIds) || op.profileIds.length > PARTY_IDS_MAX) fail(...SIGNIN_404);
    picked = new Set(op.profileIds);
    for (const id of picked) {
      signIn(s, id);
      if (!linkedIds(old).includes(id)) fail('Bu giriş bu tarafa bağlı değil', 'This sign-in is not linked to this party');
    }
  }
  // ---- yazim
  const linked = new Set(linkedIds(old));
  // Birden cok orduya bagli girisin karti order'i en kucuk ordudur: rengi kendiliginden yalniz o izler
  const home = (id) => s.factions.map((f, i) => [f, i]).filter(([f]) => linkedIds(f).includes(id))
    .sort((a, b) => (a[0].order - b[0].order) || (a[1] - b[1]))[0][0].id;
  const oldName = old.name.trim();
  const profiles = [];
  s.profiles.forEach((p, i) => {
    if (isAdmin(p) || !linked.has(p.id) || (picked && !picked.has(p.id))) return;
    const next = { ...p };
    if (hasName && (picked || (name !== old.name && String(p.displayName || '').trim() === oldName))) {
      next.displayName = name;
      next.displayNameEn = '';
    }
    if (hasColor && (picked || (color !== old.color && signInHasColor(p, old.color) && home(p.id) === old.id))) next.color = color;
    if (next.displayName !== p.displayName || next.displayNameEn !== p.displayNameEn || next.color !== p.color) profiles.push([i, next]);
  });
  const same = name === old.name && color === old.color;
  r.target = old.id;
  setTitle(r, name, name);
  if (same && !profiles.length) {
    r.readOnly = true;
    r.data = { faction: old, painted: 0, profiles: 0 };
    return;
  }
  let faction = old;
  let painted = 0;
  let worn = {};
  if (!same) {
    faction = { ...old, name, color };
    painted = rewriteFaction(s, r, old, faction);
    worn = recolorWorn(s, r, [{ id: old.id, from: old.color, to: color }]);
  }
  const was = s.profiles;
  if (profiles.length) {
    const list = was.slice();
    for (const [i, p] of profiles) { list[i] = p; r.changed.profiles.add(p.id); }
    s.profiles = list;
  }
  if (same) {
    r.fields = ['signIn', ...['name', 'color'].filter((k) => profiles.some(([i, p]) => (k === 'color' ? p.color !== was[i].color
      : p.displayName !== was[i].displayName || p.displayNameEn !== was[i].displayNameEn)))];
  }
  r.data = { faction, painted, ...worn, profiles: profiles.length };
}

// { links: [{ factionId, profileIds, take?: 'faction'|'profile' }] }: girisler ordulara EKLENIR (var olan girisler ve kabineler
// kalir). Bag kurmak hicbir ikonu acmaz. take 'profile': ordu girisin adini ve rengini alir (ikonlar ve lejant etiketi
// party:update ile ayni kuralla izler); yalniz ordunun tek girisi oluyorsa. Girisin kaydina dokunulmaz: adim tumuyle geri alinir.
function linkParty(s, P, op, r) {
  if (!Array.isArray(op.links) || !op.links.length || op.links.length > LIMITS.factions) fail('Eşleştirme listesi geçersiz', 'The matching list is invalid');
  const plan = [];
  const seen = new Set();
  for (const row of op.links) {
    if (!isObj(row)) fail('Eşleştirme listesi geçersiz', 'The matching list is invalid');
    const old = s.factions.find((f) => f.id === row.factionId);
    if (!old) fail(...PARTY_404);
    if (seen.has(old.id)) fail('Aynı taraf listede iki kez geçiyor', 'The same party appears twice in the list');
    seen.add(old.id);
    if (!Array.isArray(row.profileIds) || !row.profileIds.length) fail(...SIGNIN_404);
    const add = [...new Set(row.profileIds)].map((id) => signIn(s, id));
    const parties = addLinks(old, add.map((p) => p.id));
    checkPartyCount(parties.profiles.length);
    if (!isBlank(row.take) && row.take !== 'faction' && row.take !== 'profile') fail('Eşleştirme listesi geçersiz', 'The matching list is invalid');
    const next = { ...old };
    if (parties.profiles.length !== linkedIds(old).length) next.parties = parties;
    if (row.take === 'profile') {
      const real = parties.profiles.filter((id) => s.profiles.some((p) => p.id === id && !isAdmin(p)));
      if (real.length !== 1) {
        fail('Girişin adı ve rengi yalnız tek girişli tarafta alınabilir', 'The name and color of the sign-in can be taken only by a party with a single sign-in');
      }
      const p = add[0];
      next.name = (String(p.displayName || '').trim() || String(p.displayNameEn || '').trim() || p.username).slice(0, LIMITS.name);
      next.color = normalizeHex(p.color, old.color);
    }
    if (next.parties !== old.parties || next.name !== old.name || next.color !== old.color) plan.push([old, next]);
  }
  // ---- yazim
  const title = op.links.length === 1 ? s.factions.find((f) => f.id === op.links[0].factionId).name : '';
  r.target = op.links.length === 1 ? op.links[0].factionId : '';
  setTitle(r, title || `${op.links.length} taraf`, title || `${op.links.length} parties`);
  if (!plan.length) {
    r.readOnly = true;
    r.data = { linked: 0, painted: 0 };
    return;
  }
  let painted = 0;
  for (const [old, next] of plan) painted += rewriteFaction(s, r, old, next);
  const worn = recolorWorn(s, r, plan.map(([old, next]) => ({ id: old.id, from: old.color, to: next.color })));
  r.data = { linked: plan.length, painted, ...worn };
}

// { from, to }: from girisine ozel gorunurlukle acik ikonlar to girisine de acilir. Istihbaratla acilmis ikonda acilis listesi
// (ve from'un gordugu aciklama ayari) BIRLIKTE kopyalanir: to de tahmini sayi gorur (E1). to'nun zaten gordugu ikona
// dokunulmaz. Katman, ulke, bulten, hazir guncelleme ve duzenleyenler disinda. Istihbaratli ikonda to'nun o ikondan kalan son
// bilinen konum isareti kalkar (intel:reveal ile ayni kural). updatedAt oynamaz: oteki delegelere hicbir sey gitmez. Doner: { plain, intel, notes }
function joinVisibility(s, P, op, r) {
  const from = signIn(s, op.from);
  const to = signIn(s, op.to);
  if (from.id === to.id) fail('Kaynak ve hedef aynı giriş', 'The source and the target are the same sign-in');
  const layers = new Map(s.layers.map((l) => [l.id, l]));
  const data = { plain: 0, intel: 0, notes: 0 };
  const next = new Map();
  const revealed = new Set();
  for (const old of s.items) {
    const layer = layers.get(old.layerId) || null;
    const kind = joinKind(old, from.id, to, layer);
    if (!kind) continue;
    data[kind]++;
    const it = { ...old };
    const own = normalizeVisibility(old.visibility);
    if (own.mode === 'custom') {
      it.visibility = normalizeVisibility({ mode: 'custom', allowedProfiles: [...own.allowedProfiles, to.id], allowedGroups: own.allowedGroups });
    }
    if (kind === 'intel') {
      revealed.add(old.id);
      const intel = normalizeParties(old.intel);
      const notes = intelNotesOf(old);
      const seesNotes = notes.profiles.includes(from.id);
      if (seesNotes) data.notes++;
      // Acilis listesi dolarsa kimlik sessizce kirpilir ve giris kesin sayiyi gorurdu: istek tumuyle reddedilir
      if (!intel.profiles.includes(to.id)) checkPartyCount(intel.profiles.length + 1);
      it.intel = { profiles: [...new Set([...intel.profiles, to.id])], groups: intel.groups };
      const kept = notes.profiles.filter((id) => id !== to.id);
      setIntelNotes(it, { profiles: seesNotes ? [...kept, to.id] : kept, groups: notes.groups });
    }
    next.set(old.id, it);
  }
  const title = String(to.displayName || to.displayNameEn || to.username);
  r.target = to.id;
  setTitle(r, title, to.displayNameEn || title);
  r.data = data;
  if (!next.size) { r.readOnly = true; return; }
  s.items = s.items.map((it) => next.get(it.id) || it);
  for (const id of next.keys()) r.changed.items.add(id);
  dropMarks(s, r, { profiles: [to.id], groups: [] }, (m) => revealed.has(m.itemId));
}

// { factionId, on }: tarafin lejant satiri. on: adi ve rengi herkesin lejantinda yazar (ikona baglanmaz); kapatinca etiket silinir
function legendParty(s, P, op, r) {
  const old = s.factions.find((f) => f.id === op.factionId);
  if (!old) fail(...PARTY_404);
  if (typeof op.on !== 'boolean') fail('Değişiklik bilgisi eksik', 'Change data is missing');
  const tag = old.tagId ? paletteOf(s).find((c) => c.id === old.tagId && c.public === true) : null;
  r.target = old.id;
  setTitle(r, old.name, old.name);
  if (op.on === !!tag) {
    r.readOnly = true;
    r.data = { faction: old };
    return;
  }
  const next = { ...old };
  if (op.on) next.tagId = addPartyTag(s, r, old).id;
  else {
    delete next.tagId;
    removePaletteEntry(s, r, tag);
  }
  s.factions = s.factions.map((f) => (f.id === old.id ? next : f));
  r.changed.factions.add(old.id);
  r.data = { faction: next };
}

// { set: [{ a, b, relation }] }: toplu iliski, tek adim. Varsayilan (tarafsiz) saklanmaz; ayni cift iki kez gelirse sonuncusu
function setRelations(s, P, op, r) {
  if (!Array.isArray(op.set) || !op.set.length || op.set.length > RELATIONS_MAX) fail('İlişki listesi geçersiz', 'The relation list is invalid');
  const byId = new Map(s.factions.map((f) => [f.id, f]));
  for (const row of op.set) {
    if (!isObj(row) || !byId.has(row.a) || !byId.has(row.b)) fail(...PARTY_404);
    if (row.a === row.b) fail('Bir taraf kendisiyle ilişki kuramaz', 'A party cannot have a relation with itself');
    if (!isRelation(row.relation)) fail('Geçersiz ilişki', 'Invalid relation');
  }
  const relations = { ...s.relations };
  const touched = new Set();
  for (const { a, b, relation } of op.set) {
    const key = relationKey(a, b);
    if (relation === DEFAULT_RELATION) delete relations[key]; else relations[key] = relation;
    touched.add(key);
  }
  const changed = [...touched].filter((key) => {
    const [a, b] = key.split('|');
    return relationOf(s.relations, a, b) !== relationOf(relations, a, b);
  });
  r.target = changed.length === 1 ? changed[0] : '';
  const pair = changed.length === 1 ? changed[0].split('|').map((id) => byId.get(id).name).join(' / ') : '';
  setTitle(r, pair || `${changed.length} ilişki`, pair || `${changed.length} relations`);
  r.data = { relations: s.relations, changed: changed.length };
  if (!changed.length) { r.readOnly = true; return; }
  s.relations = relations;
  r.changed.relations = true;
  r.data = { relations, changed: changed.length };
}

export function registerPartyOps(H) {
  H['party:create'] = { admin: true, fn: createParty };
  H['party:update'] = { admin: true, fn: updateParty };
  H['party:link'] = { admin: true, fn: linkParty };
  H['party:joinVisibility'] = { admin: true, fn: joinVisibility };
  H['party:legend'] = { admin: true, fn: legendParty };
  H['faction:relations'] = { admin: true, fn: setRelations };
}
