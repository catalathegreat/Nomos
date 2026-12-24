// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Komutanlik (docs/SPEC-v25.md 1, 2.1, 5.3, 5.4).
// Veri ve bag kurallari shared/command-base.js'te (buradan yeniden acilir); bu dosya gorunurluk isleri: kendi tarafin
// gorenleri, delege agaci, "kendi tarafina goster" plani. Sunucu, istemci ve "Gozuyle bak" ayni islevleri kullanir.
// Saf kod: DOM, ag ve saat yok; hicbir islev firlatmaz. state: oturum ya da istemcinin ham durumu ({ items, layers, factions,
// profiles, groups }).
import { normalizeParties, normalizeVisibility } from './schema.js';
import { canSeeEntity, effectiveVisibility, intelNotesOf, isAdmin, seesOnlyByIntel, seesWith, setIntelNotes, sightOf } from './visibility.js';
import { fnv1a32 } from './move.js';
import { COMMAND_LEVELS, commandIndex, isCommand, linkRoots } from './command-base.js';

export * from './command-base.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const strings = (v) => list(v).filter((x) => typeof x === 'string' && x);

// Anahtar sirasindan bagimsiz kararli metin (tanimsiz alan yazilmaz)
export function stableText(v) {
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : stableText(x))).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableText(v[k])}`).join(',')}}`;
  }
  return v === undefined ? 'null' : JSON.stringify(v);
}

// ---------------------------------------------------------------- kendi taraf (0.7)

const factionOf = (state, factionId) => (factionId ? list(state && state.factions).find((f) => isObj(f) && f.id === factionId) || null : null);

// Tarafin var olan dogrudan girisleri (Kriz Masasi haric) ve var olan kabineleri
function linkedOf(state, faction) {
  const parties = faction && isObj(faction.parties) ? faction.parties : {};
  const profiles = new Set(list(state && state.profiles).filter((p) => isObj(p) && !isAdmin(p)).map((p) => p.id));
  const groups = new Set(list(state && state.groups).filter(isObj).map((g) => g.id));
  return {
    profiles: [...new Set(strings(parties.profiles))].filter((id) => profiles.has(id)),
    groups: [...new Set(strings(parties.groups))].filter((id) => groups.has(id)),
  };
}

// "Kendi tarafina ac" kumesi -> { profiles: [id], groups: [id] }: ordunun dogrudan girisleri; hic girisi yoksa kabineleri;
// o da yoksa bos (v24 placementVisibility kurali)
export function ownViewers(state, factionId) {
  const own = linkedOf(state, factionOf(state, factionId));
  return own.profiles.length ? { profiles: own.profiles, groups: [] } : { profiles: [], groups: own.groups };
}

// Profilin kendi taraflari (agacin kapsami): dogrudan bagli ya da bagli kabinenin uyesi -> Set faction kimligi
export function ownFactionsOf(state, profile) {
  const out = new Set();
  if (!isObj(profile) || isAdmin(profile)) return out;
  const groups = new Set(strings(profile.groupIds));
  for (const f of list(state && state.factions)) {
    if (!isObj(f) || !isObj(f.parties)) continue;
    if (strings(f.parties.profiles).includes(profile.id) || strings(f.parties.groups).some((g) => groups.has(g))) out.add(f.id);
  }
  return out;
}

// ---------------------------------------------------------------- delege gorunumu (5.4)

const layerMap = (state) => new Map(list(state && state.layers).filter(isObj).map((l) => [l.id, l]));

// [{ id, level, levelText?, parent, units: [itemId] }]: profilin kendi taraflarinin GORDUGU komutanliklari ve onlara bagli
// GORDUGU birlikleri. Gizli ara komutanlik atlanir (en yakin gorunen ust); gizli birlik hicbir satirda yoktur; hic gorunen
// ustu olmayan birlik ve bagsiz birlik listede yoktur. Kriz Masasi, bagsiz giris ve sunum bos liste alir.
// parts: commandParts(state) sonucu ya da onu veren islev; cok profil icin bir kez kurulur (server/realtime.js, yama basina)
export function commandView(state, profile, parts = null) {
  const own = ownFactionsOf(state, profile);
  if (!own.size) return [];
  const src = typeof parts === 'function' ? parts() : parts || commandParts(state);
  if (!src) return [];
  const { index } = src;
  // kendi taraflarinin satirlari, dizideki sirayla
  const mine = (key) => {
    const lists = [...own].map((id) => src[key].get(id)).filter(Boolean);
    return lists.length < 2 ? lists[0] || [] : lists.flat().sort((a, b) => a.at - b.at);
  };
  const out = new Map();
  for (const x of mine('commands')) {
    const { it } = x;
    if (!seesWith(profile, it, x.vis)) continue;
    const row = { id: it.id, level: it.command.level };
    if (it.command.levelText) row.levelText = it.command.levelText;
    row.parent = null;
    row.units = [];
    out.set(it.id, row);
  }
  if (!out.size) return [];
  // en yakin gorunen ust; kademe basina hatirlanir
  const anchors = new Map();
  const anchorOf = (id) => {
    if (out.has(id)) return id; // cogu birligin ustu dogrudan gorunur
    const known = anchors.get(id);
    if (known !== undefined) return known;
    const path = [];
    let at = id;
    let found = null;
    const walked = new Set();
    while (at !== undefined && !walked.has(at)) {
      if (out.has(at)) { found = at; break; }
      if (anchors.has(at)) { found = anchors.get(at); break; }
      walked.add(at);
      path.push(at);
      at = index.parentOf.get(at);
    }
    for (const x of path) anchors.set(x, found);
    return found;
  };
  for (const row of out.values()) {
    const up = index.parentOf.get(row.id);
    if (up !== undefined) row.parent = anchorOf(up);
  }
  for (const x of mine('units')) {
    const anchor = anchorOf(x.up);
    if (anchor && seesWith(profile, x.it, x.vis)) out.get(anchor).units.push(x.it.id);
  }
  return [...out.values()];
}

// commandView'in profilden bagimsiz parcalari: dizin, taraf basina komutanliklar ve bagli birlikler (cozulmus gorunurlukle,
// dizideki sirayla); komutanlik yoksa null
export function commandParts(state) {
  const items = list(state && state.items);
  if (!items.some(isCommand)) return null;
  const layers = layerMap(state);
  const index = commandIndex(items);
  const commands = new Map();
  const units = new Map();
  let at = 0;
  for (const it of index.byId.values()) {
    at++;
    const up = index.parentOf.get(it.id);
    const to = isCommand(it) ? commands : up === undefined ? null : units;
    if (!to || !it.factionId) continue;
    if (!to.has(it.factionId)) to.set(it.factionId, []);
    to.get(it.factionId).push({ it, at, up, vis: effectiveVisibility(it, layers.get(it.layerId)) });
  }
  return { index, commands, units };
}

// ---------------------------------------------------------------- kendi tarafina goster (5.3)

// Kabine tek basina bakinca (uyenin ortak gordugu)
const groupViewer = (id) => ({ id: '', role: 'delegate', groupIds: [id] });
const viewerOf = (state, kind, id) => (kind === 'group' ? groupViewer(id) : list(state && state.profiles).find((p) => isObj(p) && p.id === id) || null);

// Ogenin guc satiri ya da tahkimati var mi (yoksa gizli liste hicbir seyi saklamaz)
const hasPower = (it) => list(it.forces).some((x) => isObj(x) && x.count > 0) || it.fort === 'trench' || it.fort === 'network';

const targetsOf = (state, ids) => {
  const want = new Set(strings(ids));
  return list(state && state.items).filter((it) => isObj(it) && want.has(it.id) && it.type === 'marker' && it.factionId);
};

// Kendi tarafin gorenlerinden biri icin en kotu durum: { hidden: [id], approx: [id], strength: [id] } (gormeyen var / yalniz
// tahminle goren var / ikonu goren ama gucu gizli olan var). Girisi ve kabinesi olmayan taraf sayilmaz
export function closedToOwnSide(state, ids) {
  const out = { hidden: [], approx: [], strength: [] };
  const layers = layerMap(state);
  for (const it of targetsOf(state, ids)) {
    const own = ownViewers(state, it.factionId);
    const levels = [...own.profiles.map((id) => ['profile', id]), ...own.groups.map((id) => ['group', id])]
      .map(([kind, id]) => sightOf(viewerOf(state, kind, id), it, layers.get(it.layerId)));
    if (!levels.length) continue;
    const worst = Math.min(...levels);
    if (worst === 0) out.hidden.push(it.id);
    else if (worst === 2) out.approx.push(it.id);
    else if (worst === 1 && hasPower(it)) out.strength.push(it.id);
  }
  return out;
}

const union = (a, b) => [...new Set([...a, ...b])];

// 5.3 plani. strength: guc sayilari da; cabinets: ordunun girisi varken kabineleri de. Doner:
//   changes [{ id, next: ogenin yeni hali, visibility: bool (gorunurluk degisti), profiles, groups (yeni gorenler), strengthProfiles, strengthGroups }]
//   names   [{ kind: 'profile'|'group', id, name, nameEn, also: [bagli oldugu oteki taraflar], members? [{ id, name, nameEn, also }] }]
//   key     acilacak (oge, kimlik, guc) kumesinin ozeti; hic degisiklik yoksa da kararli
// updatedAt oynamaz; 'public' ogenin gorunurlugune dokunulmaz.
export function revealPlan(state, ids, { strength = false, cabinets = false } = {}) {
  const layers = layerMap(state);
  const changes = [];
  const who = new Map();
  const facts = [];
  for (const it of targetsOf(state, ids)) {
    const faction = factionOf(state, it.factionId);
    const base = ownViewers(state, it.factionId);
    const own = { profiles: base.profiles, groups: cabinets && base.profiles.length ? linkedOf(state, faction).groups : base.groups };
    if (!own.profiles.length && !own.groups.length) continue;
    const layer = layers.get(it.layerId) || null;
    const hidden = it.forcesHidden === true;
    const level = (kind, id) => sightOf(viewerOf(state, kind, id), it, layer);
    const weak = (kind) => (id) => {
      const viewer = viewerOf(state, kind, id);
      return !canSeeEntity(viewer, it, layer) || seesOnlyByIntel(viewer, it, layer);
    };
    const eff = effectiveVisibility(it, layer);
    const open = eff.mode === 'public';
    const cur = eff.mode === 'custom' ? eff : { allowedProfiles: [], allowedGroups: [] };
    const addP = open ? [] : own.profiles.filter(weak('profile'));
    const addG = open ? [] : own.groups.filter(weak('group'));
    const next = { ...it };
    // gizli listede guc istenmiyorsa kendi girisi tahminini kaybetmesin: listeden ancak kesin gorecekse cikar
    const intel = open || (hidden && !strength) ? null : normalizeParties(it.intel);
    const dropP = intel ? intel.profiles.filter((id) => own.profiles.includes(id) && level('profile', id) < 3) : [];
    const dropG = intel ? intel.groups.filter((id) => own.groups.includes(id) && level('group', id) < 3) : [];
    if (dropP.length || dropG.length) {
      const notes = intelNotesOf(it);
      const keep = normalizeParties({ profiles: intel.profiles.filter((id) => !dropP.includes(id)), groups: intel.groups.filter((id) => !dropG.includes(id)) });
      if (keep) {
        next.intel = keep;
        setIntelNotes(next, notes);
      } else { delete next.intel; delete next.intelNotes; delete next.intelNotesFor; }
    }
    if (addP.length || addG.length || dropP.length || dropG.length) delete next.intelInherit;
    const widen = addP.some((id) => !cur.allowedProfiles.includes(id)) || addG.some((id) => !cur.allowedGroups.includes(id));
    if (widen) {
      next.visibility = normalizeVisibility({
        mode: 'custom', allowedProfiles: union(cur.allowedProfiles, addP), allowedGroups: union(cur.allowedGroups, addG),
      });
    }
    let strP = [];
    let strG = [];
    if (strength && hidden && hasPower(it)) {
      strP = own.profiles.filter((id) => level('profile', id) < 3);
      strG = own.groups.filter((id) => level('group', id) < 3);
      if (strP.length || strG.length) {
        const old = normalizeParties(it.forcesFor) || { profiles: [], groups: [] };
        next.forcesFor = { profiles: union(old.profiles, strP), groups: union(old.groups, strG) };
      }
    }
    if (!widen && !dropP.length && !dropG.length && !strP.length && !strG.length) continue;
    changes.push({ id: it.id, next, visibility: widen, profiles: addP, groups: addG, strengthProfiles: strP, strengthGroups: strG });
    for (const id of union(union(addP, strP), dropP)) who.set(`p:${id}`, ['profile', id, it.factionId]);
    for (const id of union(union(addG, strG), dropG)) who.set(`g:${id}`, ['group', id, it.factionId]);
    const withMembers = (gs) => [...gs].sort().map((g) => [g, membersOf(state, g).map((p) => p.id).sort()]);
    facts.push([it.id, [...addP].sort(), withMembers(addG), [...strP].sort(), withMembers(strG), [...dropP].sort(), [...dropG].sort()]);
  }
  facts.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { changes, names: [...who.values()].map((x) => nameRow(state, ...x)), key: fnv1a32(stableText(facts)) };
}

const membersOf = (state, groupId) => list(state && state.profiles).filter((p) => isObj(p) && !isAdmin(p) && strings(p.groupIds).includes(groupId));
const profileRow = (state, p, factionId) => {
  const name = String(p.displayName || p.displayNameEn || p.username || '');
  return { id: p.id, name, nameEn: String(p.displayNameEn || name), also: [...ownFactionsOf(state, p)].filter((f) => f !== factionId) };
};
function nameRow(state, kind, id, factionId) {
  if (kind === 'profile') return { kind, ...profileRow(state, viewerOf(state, kind, id) || { id }, factionId) };
  const g = list(state && state.groups).find((x) => isObj(x) && x.id === id) || {};
  const name = String(g.name || g.nameEn || '');
  const also = list(state && state.factions).filter((f) => isObj(f) && f.id !== factionId && isObj(f.parties) && strings(f.parties.groups).includes(id)).map((f) => f.id);
  return { kind, id, name, nameEn: String(g.nameEn || name), also, members: membersOf(state, id).map((p) => profileRow(state, p, factionId)) };
}

// Islemin "kendi tarafina goster" kapsami (5.3a): pencere ve sunucu ayni listeyi planlar. Birlestirmede [into] ve
// shared/units-merge.js mergedState
export function revealScope(kind, op) {
  const o = isObj(op) ? op : {};
  if (kind === 'unit:split') return strings([o.id]);
  if (kind === 'unit:merge') return strings([o.into]);
  if (kind === 'command:assign') return [...new Set([...strings(o.ids), ...strings([o.commandId])])];
  if (kind === 'command:create') return [...new Set([...strings(o.members), ...strings([o.itemId, o.parentId])])];
  return [];
}

// 5.3f: bu baglama yapilirsa kendi tarafindan en az bir girisin agacindan dusecek ogeler (hedef ve butun ustleri ona kapali).
// commandId null: bagi kaldirma (agactan duser)
export function treeLosses(state, ids, commandId) {
  const items = list(state && state.items);
  const index = commandIndex(items);
  const roots = linkRoots(index, ids, commandId);
  if (!roots.length) return [];
  const after = items.map((it) => {
    if (!isObj(it) || !roots.includes(it.id)) return it;
    const { commandId: gone, ...rest } = it; // eslint-disable-line no-unused-vars
    return commandId ? { ...rest, commandId } : rest;
  });
  const factions = new Set(roots.map((id) => index.byId.get(id).factionId));
  const lost = new Set();
  for (const p of list(state && state.profiles)) {
    if (!isObj(p) || ![...ownFactionsOf(state, p)].some((f) => factions.has(f))) continue;
    const rows = (src) => new Set(commandView({ ...state, items: src }, p).flatMap((c) => c.units));
    const now = rows(items);
    const then = rows(after);
    for (const id of now) if (!then.has(id)) lost.add(id);
  }
  return items.filter((it) => isObj(it) && lost.has(it.id)).map((it) => it.id);
}

// ---------------------------------------------------------------- kopya ve ad

// 5.15: pairs [{ from, to }] (kaynak ve kopya kimligi), items yeni ogeler -> items: ustu de kopyalandiysa kopyaya baglanir,
// kopyalanmadiysa eski ust kalir. Degismeyen dizide ayni dizi
export function remapLinks(pairs, items) {
  const to = new Map();
  for (const p of list(pairs)) if (isObj(p) && typeof p.from === 'string' && typeof p.to === 'string' && !to.has(p.from)) to.set(p.from, p.to);
  let changed = false;
  const out = list(items).map((it) => {
    const next = isObj(it) && it.commandId ? to.get(it.commandId) : undefined;
    if (!next || next === it.commandId || next === it.id) return it;
    changed = true;
    return { ...it, commandId: next };
  });
  return changed ? out : items;
}

const titleCase = (v, locale) => v.split(' ').map((w) => (w ? w[0].toLocaleUpperCase(locale) + w.slice(1) : w)).join(' ');

// 5.6 ad onerisi: tarafin o seviyedeki komutanlik sayisina gore, kullanilan ad atlanir. "1. Ordu Komutanlığı" / "Army Command 1"
export function nextCommandName(items, factionId, level, lang, levelText = '') {
  const pair = commandNamePair(items, factionId, level, levelText);
  return lang === 'en' ? pair.titleEn : pair.title;
}
// Ayni numarayla iki dilde (SPEC-v48 A2): { title, titleEn }
export function commandNamePair(items, factionId, level, levelText = '') {
  const spec = COMMAND_LEVELS.find((x) => x.key === level) || COMMAND_LEVELS[COMMAND_LEVELS.length - 1];
  const own = list(items).filter((it) => isCommand(it) && it.factionId === factionId);
  const text = String(levelText || '').trim();
  const [label, labelEn] = spec.key === 'custom' ? [text, text] : [titleCase(spec.label, 'tr'), titleCase(spec.labelEn, 'en')];
  const of = (n) => ({ title: label ? `${n}. ${label} Komutanlığı` : `${n}. Komutanlık`, titleEn: `${labelEn ? `${labelEn} ` : ''}Command ${n}` });
  const used = new Set(own.flatMap((it) => [it.title, it.titleEn]).filter(Boolean));
  let n = own.filter((it) => it.command.level === spec.key && (spec.key !== 'custom' || String(it.command.levelText || '') === text)).length + 1;
  while (used.has(of(n).title) || used.has(of(n).titleEn)) n++;
  return of(n);
}
