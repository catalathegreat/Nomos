// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Kendiliginden birlik adi (docs/SPEC-v44.md 1.7, D-18): yeni birlik ikonu
// masada "Türkiye Tank 1" gibi dogar. Ordu adi delegeye gitmez (v24) ve numara gizli birligi ele verirdi; bu yuzden ikon yaninda
// `cover: { name, party, f? }` tasir:
//   name   oteki herkesin okudugu ad: ikonun kendi adi ("Zırhlı / Tank", v44 oncesinin adi)
//   party  adin basindaki taraf adi; f: numarayi okuyabilen taraf (faction kimligi). f'nin girisleri adi taraf adi olmadan okur ("Tank 1")
// Kurali shared/visibility.js coverTitle uygular. Kendi girisleri bosluk gormez: numara, ikonu gorecek kendi girislerinin gordukleri arasindaki
// ilk bos sayidir. Dogarken kendi tarafinin goremedigi birlikte f yoktur: sonradan acilsa da numarasi yalniz masadadir. Elle ad verilince
// cover kalkar (server/ops.js item:update).
import { canSeeEntity, isAdmin } from './visibility.js';
import { ownFactionsOf } from './command.js';
import { LIMITS } from './schema.js';
import { unitNoun } from './given-names.js';

const list = (v) => (Array.isArray(v) ? v : []);
const numberAfter = (title, name) => {
  const n = typeof title === 'string' && title.startsWith(`${name} `) ? Number(title.slice(name.length + 1)) : 0;
  return Number.isInteger(n) ? n : 0;
};

export { unitNoun };

// { factionId, visibility? }: konacak isaretin alanlari; layerId: girecegi katman; label ve labelEn: ikonun adi. Doner: { title, titleEn?, cover } ya da null
export function autoUnitName(state, { factionId, visibility, layerId, label, labelEn = '' }) {
  const noun = unitNoun(label);
  const faction = list(state.factions).find((f) => f && f.id === factionId);
  if (!faction || !faction.name || !noun) return null;
  const nameOf = (x) => `${faction.name} ${x}`.slice(0, LIMITS.title - 8).trim();
  const name = nameOf(noun);
  const nameEn = unitNoun(labelEn) ? nameOf(unitNoun(labelEn)) : '';
  const layers = new Map(list(state.layers).map((l) => [l.id, l]));
  const sees = (p, it) => canSeeEntity(p, it, layers.get(it.layerId));
  const groups = list(faction.parties && faction.parties.groups).map((g) => ({ id: '', role: 'delegate', groupIds: [g] }));
  const own = [...list(state.profiles).filter((p) => !isAdmin(p) && ownFactionsOf(state, p).has(factionId)), ...groups];
  // Girisi olmayan taraf: siradan bir delegenin gorecegi kadar
  const mine = (own.length ? own : [{ id: '', role: 'delegate', groupIds: [] }]).filter((p) => sees(p, { type: 'marker', layerId, visibility: visibility || { mode: 'inherit' } }));
  const used = new Set();
  for (const it of list(state.items)) {
    // eski kayitta ad tek dilde: masanin o gunku dili hangisiyse
    const n = Math.max(...[name, nameEn].flatMap((x) => (x ? [it && it.title, it && it.titleEn].map((v) => numberAfter(v, x)) : [])));
    if (!(n >= 1)) continue;
    if (mine.length && (!it.cover || it.cover.f !== factionId || !mine.every((p) => sees(p, it)))) continue;
    used.add(n);
  }
  let n = 1;
  while (used.has(n)) n++;
  return { title: `${name} ${n}`, ...(nameEn ? { titleEn: `${nameEn} ${n}` } : {}), cover: { name: label, ...(labelEn ? { nameEn: labelEn } : {}), party: faction.name, ...(mine.length ? { f: factionId } : {}) } };
}
