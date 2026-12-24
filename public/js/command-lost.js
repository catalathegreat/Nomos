// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Silme pencerelerinin "{n} birligin bagi kalkacak" sayimi
// (docs/SPEC-v25.md 5.15). Hafif modul: katman, taraf ve coklu silme pencereleri savas modullerini yuklemeden sayar. Saf; DOM yok.
import { childrenOf, commandIndex } from '/shared/command.js';
import { t } from '/shared/i18n.js';

// Bu ogeler silinince bagi kalkacak, kendileri silinmeyen oge sayisi. items: ham ogeler
export function linksLost(items, ids) {
  const gone = new Set(Array.isArray(ids) ? ids : []);
  const index = commandIndex(items);
  let n = 0;
  for (const id of gone) for (const ch of childrenOf(index, id)) if (!gone.has(ch.id)) n++;
  return n;
}

// Taraf silinince kalkacak baglar: o tarafin komutanliklarina bagli her sey (komutanlik ikonlari kalir)
export function partyLinks(items, factionId) {
  const index = commandIndex(items);
  let n = 0;
  for (const c of index.commands) if (c.factionId === factionId) n += childrenOf(index, c.id).length;
  return n;
}

// Taraf karti (5.8): { commands, linked } (linked: bagli birlik, alt komutanlik haric)
export function partyCommandCounts(items, factionId) {
  const index = commandIndex(items);
  const mine = index.commands.filter((c) => c.factionId === factionId);
  const isCmd = new Set(index.commands.map((c) => c.id));
  return { commands: mine.length, linked: mine.reduce((s, c) => s + childrenOf(index, c.id).filter((x) => !isCmd.has(x.id)).length, 0) };
}

// Penceredeki satir; yoksa ''
export const linksLostLine = (n) => (n ? t('{n} birliğin komutanlık bağı kalkacak.', n === 1 ? '{n} unit will lose its command link.' : '{n} units will lose their command links.', { n }) : '');
