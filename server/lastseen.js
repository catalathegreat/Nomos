// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Son bilinen konum isaretlerinin sunucu tarafi (v19,
// 22 Kasim 2026 karari; veri modeli ve suzme shared/lastseen.js). intel:conceal (lastSeen: true) isaret birakir, intel:reveal
// o tarafin isaretini kaldirir (server/ops-war-depth.js); Kriz Masasi lastSeen:delete ile tek tek ya da toplu kaldirir.
// Hepsi yalniz Kriz Masasi. Geri al / ileri al server/undo.js'te (LISTS 'lastSeen').
import { normalizeGameDate, newId } from '../shared/schema.js';
import { viewOfItem, canSeeEntity, isAdmin } from '../shared/visibility.js';
import { LAST_SEEN_MAX, lastSeenView, dropLastSeenParties } from '../shared/lastseen.js';
import { fail, isObj, intelSaltOf, layerById, setTitle } from './ops-helpers.js';

// Isaretlerden kimlikleri cikarir (match ile secilen isaretlerde); degisen ve silinen isaretler yamaya girer. Liste bosalinca
// alan kalkar (eski bicim). Doner: bir sey degisti mi.
export function dropMarks(s, r, parties, match) {
  const list = Array.isArray(s.lastSeen) ? s.lastSeen : [];
  const next = dropLastSeenParties(list, parties, match);
  if (next === list) return false;
  const kept = new Map(next.map((m) => [m.id, m]));
  for (const m of list) if (kept.get(m.id) !== m) r.changed.lastSeen.add(m.id);
  setMarks(s, next);
  return true;
}

export function setMarks(s, list) {
  if (list.length) s.lastSeen = list; else delete s.lastSeen;
}

// Geri alma aninda ikonu kaybeden her kimlik icin o kimligin gordugu kopya; ayni faction'a dusen ve ayni seyi goren
// kimlikler tek isarette toplanir. Kimlik: profil (gercek profil, kendi gruplariyla) ya da grup (yalniz o gruba uye
// sanal bir delege; grup uyesinin ortak gordugu). Gecici gorunurlukle bakilir: geri almadan once goruyor ve sonra
// goremiyor olmali. Herkese acik ikonda ya da baska yoldan goren tarafta isaret olusmaz.
export function marksFor(s, old, next, drop, faction, now) {
  const layer = layerById(s, old.layerId);
  const salt = intelSaltOf(s);
  const groups = new Map();
  const factionOf = (key, id) => {
    if (faction) return faction.id;
    const f = s.factions.find((x) => isObj(x.parties) && Array.isArray(x.parties[key]) && x.parties[key].includes(id));
    return f ? f.id : '';
  };
  const consider = (key, id, viewer) => {
    if (!viewer || isAdmin(viewer)) return;
    const seen = viewOfItem(viewer, old, layer, s.unitTypes, salt);
    if (!seen || canSeeEntity(viewer, next, layer)) return;
    const view = lastSeenView(seen, s.palette || []);
    if (!view) return;
    const fid = factionOf(key, id);
    const sig = `${fid}\n${JSON.stringify(view)}`;
    if (!groups.has(sig)) groups.set(sig, { fid, view, profiles: [], groups: [] });
    groups.get(sig)[key].push(id);
  };
  for (const id of drop.groups) consider('groups', id, { id: '', role: 'delegate', groupIds: [id] });
  for (const id of drop.profiles) consider('profiles', id, s.profiles.find((p) => p.id === id) || null);
  const gameDate = normalizeGameDate(s.settings && s.settings.gameDate);
  const taken = new Set((Array.isArray(s.lastSeen) ? s.lastSeen : []).map((m) => m.id));
  const out = [];
  for (const g of groups.values()) {
    let id = newId('ls');
    while (taken.has(id)) id = newId('ls');
    taken.add(id);
    const m = { id, itemId: old.id };
    if (g.fid) m.factionId = g.fid;
    m.for = { profiles: g.profiles, groups: g.groups };
    m.at = now;
    if (gameDate) m.gameDate = gameDate;
    m.view = g.view;
    out.push(m);
  }
  return out;
}

// intel:conceal (lastSeen: true) adimi: isaretleri kurar ve yazar. Ayni ikonda ayni kimligin eski isareti yenisiyle degisir.
// Tavan (LAST_SEEN_MAX) asilacaksa iki dilli hata; cagiran o ana kadar oturuma yazmamis olmali. Doner: yeni isaretler.
export function leaveMarks(s, r, old, next, drop, faction, now = Date.now()) {
  const marks = marksFor(s, old, next, drop, faction, now);
  if (!marks.length) return marks;
  const who = { profiles: marks.flatMap((m) => m.for.profiles), groups: marks.flatMap((m) => m.for.groups) };
  const list = Array.isArray(s.lastSeen) ? s.lastSeen : [];
  const rest = dropLastSeenParties(list, who, (m) => m.itemId === old.id);
  if (rest.length + marks.length > LAST_SEEN_MAX) {
    fail(`En fazla ${LAST_SEEN_MAX} son bilinen konum işareti tutulur; önce eskilerini kaldırın`,
      `At most ${LAST_SEEN_MAX} last known position marks are kept; remove old ones first`);
  }
  if (rest !== list) {
    const kept = new Map(rest.map((m) => [m.id, m]));
    for (const m of list) if (kept.get(m.id) !== m) r.changed.lastSeen.add(m.id);
  }
  setMarks(s, [...rest, ...marks]);
  for (const m of marks) r.changed.lastSeen.add(m.id);
  return marks;
}

export function registerLastSeenOps(H) {
  // { ids } | { itemId } | { all: true }: son bilinen konum isaretlerini kaldirir (v19). Yalniz Kriz Masasi. Bulunmayan
  // kimlik atlanir; hicbiri yoksa oturum degismez (rev ve gunluk yok).
  H['lastSeen:delete'] = { admin: true, fn(s, P, op, r) {
    const list = Array.isArray(s.lastSeen) ? s.lastSeen : [];
    let match;
    if (op.all === true) match = () => true;
    else if (Array.isArray(op.ids) && op.ids.length && op.ids.length <= LAST_SEEN_MAX && op.ids.every((x) => typeof x === 'string')) {
      const want = new Set(op.ids);
      match = (m) => want.has(m.id);
    } else if (typeof op.itemId === 'string' && op.itemId) match = (m) => m.itemId === op.itemId;
    else fail('Hangi işaretlerin kaldırılacağı belirtilmedi', 'It was not said which marks to remove');
    const gone = list.filter(match);
    r.target = s.id;
    const n = gone.length;
    setTitle(r, n === 1 ? 'Son bilinen konum işareti' : `${n} son bilinen konum işareti`,
      n === 1 ? 'Last known position mark' : `${n} last known position marks`);
    r.data = { removed: gone.map((m) => m.id) };
    if (!n) { r.readOnly = true; return; }
    for (const m of gone) r.changed.lastSeen.add(m.id);
    setMarks(s, list.filter((m) => !match(m)));
  } };
}
