// Zorby Map: kurgusal Model BM kriz haritasi. Kriz ekibinde "kim duzenliyor" cekirdegi (SPEC-v16 5, kol C). Zararsiz kod.
// Saf islevler ve sabitler; sunucu (server/presence.js) ve istemci (public/js/presence.js) ayni kurali kullanir.
// Kalici veri yok; yalniz haber verir, yazma kilidi yok.

import { t, getLang } from './i18n.js';

// Bir sekmenin yayabilecegi en fazla secili oge (istemci keser, sunucu ilk bu kadar gecerli kimligi alir; K-3, U-18)
export const PRESENCE_IDS_MAX = 50;
// Kimlik kurali (U-16): dize, en cok 64 karakter, session.items icinde var
export const PRESENCE_ID_MAX_LEN = 64;
// Sunucunun tek olayda bakacagi en fazla ham eleman (uzun dizi reddedilmez, yalniz bastan bu kadarina bakilir)
export const PRESENCE_SCAN_MAX = 2000;
// Soket basina hiz siniri: 5 sn'de 10 olay; asilirsa son durum saklanir ve pencere bitince bir kez yayilir
export const PRESENCE_WINDOW_MS = 5000;
export const PRESENCE_RATE_MAX = 10;
// windowRate sayac anahtari (socket.data icinde; clock ve rejects baskasinin)
export const PRESENCE_RATE_KEY = 'presenceRate';
// Istemci secim degisince bu kadar bekleyip yollar
export const PRESENCE_SEND_DEBOUNCE_MS = 250;
// Not satirinda adi yazilan en fazla kisi; fazlasi "{n} kisi daha"
export const PRESENCE_NOTE_NAMES_MAX = 3;

// raw: istemciden gelen ham dizi. exists: (id) => boolean ya da Set. Doner: tekrarsiz, gecerli ilk `max` kimlik.
// Dizi olmayan girdi bos dizi verir; dizi ne kadar uzun olursa olsun reddedilmez (K-3).
export function cleanPresenceIds(raw, exists, max = PRESENCE_IDS_MAX) {
  if (!Array.isArray(raw)) return [];
  const has = typeof exists === 'function' ? exists : exists instanceof Set ? (id) => exists.has(id) : () => false;
  const out = [];
  const seen = new Set();
  const n = Math.min(raw.length, PRESENCE_SCAN_MAX);
  for (let i = 0; i < n && out.length < max; i++) {
    const id = raw[i];
    if (typeof id !== 'string' || !id || id.length > PRESENCE_ID_MAX_LEN || seen.has(id)) continue;
    seen.add(id);
    if (has(id)) out.push(id);
  }
  return out;
}

export function sameIds(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// entries: [{ key, profileId, ids }] (oteki sekmeler). myKey: bu sekmenin anahtari (kendi yankisi atlanir). meId: bu
// sekmenin profili (ayni profilin oteki sekmesi self: true). showProfile(profileId): profil var ve Kriz Masasi mi.
// exists(itemId): oge su an var mi. Doner: Map<itemId, [{ key, profileId, self }]>
export function presenceByItem(entries, { myKey = null, meId = null, showProfile = () => true, exists = () => true } = {}) {
  const out = new Map();
  for (const e of entries || []) {
    if (!e || !e.key || e.key === myKey || !Array.isArray(e.ids) || !e.ids.length) continue;
    if (!showProfile(e.profileId)) continue;
    const who = { key: e.key, profileId: e.profileId, self: !!meId && e.profileId === meId };
    for (const id of e.ids) {
      if (!exists(id)) continue;
      if (!out.has(id)) out.set(id, []);
      out.get(id).push(who);
    }
  }
  return out;
}

// list: ayni ogede (ya da birlesik) kayitlar. Doner: { self, others: [profileId] } (others tekrarsiz, gelis sirasiyla)
export function presencePeople(list) {
  let self = false;
  const others = [];
  for (const w of list || []) {
    if (w.self) self = true;
    else if (!others.includes(w.profileId)) others.push(w.profileId);
  }
  return { self, others, count: others.length + (self ? 1 : 0) };
}

// Harita yongasinin metni. nameOf(profileId): gorunen ad (kullanici icerigi; cagiran textContent ile yazar)
export function presenceChipText(list, nameOf) {
  const { self, others, count } = presencePeople(list);
  if (!count) return '';
  if (!others.length) return t('Siz (başka sekme)', 'You (another tab)');
  if (others.length === 1 && !self) return t('{name} düzenliyor', '{name} is editing', { name: nameOf(others[0]) });
  return t('{n} kişi düzenliyor', '{n} people are editing', { n: count });
}

// Adlari dile gore baglar: en cok PRESENCE_NOTE_NAMES_MAX ad, fazlasi "{n} kisi daha"; self varsa sona "baska bir sekmeniz"
export function presenceNames(others, self, nameOf) {
  const parts = others.slice(0, PRESENCE_NOTE_NAMES_MAX).map((id) => nameOf(id));
  const more = others.length - parts.length;
  if (more > 0) parts.push(t('{n} kişi daha', '{n} more', { n: more }));
  if (self) parts.push(t('başka bir sekmeniz', 'another of your tabs'));
  try {
    return new Intl.ListFormat(getLang() === 'en' ? 'en' : 'tr', { style: 'long', type: 'conjunction' }).format(parts);
  } catch {
    return parts.join(', ');
  }
}

// #presence-note satiri. myIds: bu sekmenin secili ogeleri. byItem: presenceByItem sonucu. Doner: metin ya da ''.
export function presenceNoteText(myIds, byItem, nameOf) {
  const ids = Array.isArray(myIds) ? myIds : [];
  const hit = [];
  for (const id of ids) if (byItem && byItem.has(id)) hit.push(...byItem.get(id));
  const { self, others } = presencePeople(hit);
  if (!self && !others.length) return '';
  const multi = ids.length > 1;
  if (!others.length) {
    return multi
      ? t('Seçili öğelerden bazıları başka bir sekmenizde de açık; son kaydeden geçerli olur.', 'Some of the selected items are also open in another of your tabs; the last save wins.')
      : t('Bu öğe başka bir sekmenizde de açık; son kaydeden geçerli olur.', 'This item is also open in another of your tabs; the last save wins.');
  }
  const names = presenceNames(others, self, nameOf);
  if (multi) {
    return t('Seçili öğelerden bazıları {name} tarafından da düzenleniyor; son kaydeden geçerli olur.',
      'Some of the selected items are also being edited by {name}; the last save wins.', { name: names });
  }
  if (others.length === 1 && !self) {
    return t('Bu öğe {name} tarafından da düzenleniyor; son kaydeden geçerli olur.', '{name} is also editing this item; the last save wins.', { name: names });
  }
  return t('Bu öğe {name} tarafından da düzenleniyor; son kaydeden geçerli olur.', '{name} are also editing this item; the last save wins.', { name: names });
}
