// Zorby Map: kurgusal Model BM kriz haritasi. Bulten kutusuna disaridan metin koymanin tek kurali (SPEC-v15 2).
// Catisma raporu, tur karsilastirmasi, tur sonu penceresi ve bilanco hepsi store.emit('bulletin:compose', metin)
// cagirir; Gelismeler paneli (panels/updates.js compose) kutuya ne yazacagina bu saf islevle karar verir.
// Kurallar:
// - Bir bulten duzenleniyorsa hicbir sey degismez ('blocked'): kaydedilmemis duzenleme silinmez, hazir metin
//   yayinlanmis bultenin icine karismaz. Kaynak metni yeniden uretebilir.
// - Kutuda yazi varsa yeni metin SONA eklenir (araya bos satir, toplam en cok max karakter): yarim taslak kaybolmaz.
// - Kutuda yazi yoksa metin konur.
// - Ilistirilmis konum, oge bagi ve gorseller hicbir durumda silinmez (bu islev onlara dokunmaz).
// Islev taslagi degistirmez; sonucu dondurur.

const str = (v) => (typeof v === 'string' ? v : '');

// Taslakta korunmasi gereken bir sey var mi (yazi, konum, oge bagi ya da gorsel)
export function draftHasContent(draft) {
  const d = draft && typeof draft === 'object' ? draft : {};
  return !!str(d.text).trim() || !!d.place || !!d.itemId || (Array.isArray(d.media) && d.media.length > 0);
}

// -> { action: 'blocked' | 'none' | 'set' | 'append', text, truncated }
export function mergeComposed(draft, incoming, max) {
  const d = draft && typeof draft === 'object' ? draft : {};
  const limit = Number.isFinite(max) && max > 0 ? Math.floor(max) : 2000;
  const old = str(d.text).replace(/\s+$/, '');
  // SPEC-v16 6: hazir guncelleme duzenlenirken de (draft.preparedId) disaridan gelen metin pakete karismaz
  if (d.editingId || d.preparedId) return { action: 'blocked', text: str(d.text), truncated: false };
  const add = String(incoming == null ? '' : incoming).trim();
  if (!add) return { action: 'none', text: str(d.text), truncated: false };
  if (!old.trim()) return { action: 'set', text: add.slice(0, limit), truncated: add.length > limit };
  const joined = `${old}\n\n${add}`;
  return { action: 'append', text: joined.slice(0, limit), truncated: joined.length > limit };
}
