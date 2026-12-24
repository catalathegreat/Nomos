// Oge kopyasinin temizlik kurali: kopyala/yapistir (draw.js) ve "Cogalt" (render.js duplicateItem, Ctrl+D, sag tik
// menusu, Ozellikler paneli) ayni listeyi kullanir (gece duzeltme D-1). DOM ve Leaflet istemez; Node testinde sinanir.
// Kurgusal Model BM kriz haritasi oyunu; savas alanlari soyut oyun puanidir.

// Savas gecmisi (catisma, onarim, istihbarat, deneyim, cephane, kusatma, sarsilma) kopyaya gecmez; yeni oge temiz
// baslar. Yeni bir savas gecmisi alani eklenirse buraya (server/ops.js WAR_ITEM_FIELDS ile karsilastirilir).
// SPEC-v11 karar 7: intelNotes (istihbarat acilisinin aciklama bayragi) intel listesiyle birlikte atilir.
// SPEC-v12 3.4: intelNotesFor (aciklamayi goren acilis taraflari) da.
// SPEC-v25 5.15: intelSeed ve forcesFor da; command ve commandId tasarimdir, kalir (bagin kurali: copyOf, kol 1).
// SPEC-v27 1.7: rowOrder (bolme gecmisi) da; sunucu istekteki kaydi okumaz, ayni komitenin kopyasina kaynaginkini kendisi yazar.
export const WAR_HISTORY_FIELDS = Object.freeze(['intel', 'battles', 'repairs', 'veterancy', 'ammo', 'cutOff', 'siege', 'toll', 'shaken', 'recovering', 'intelNotes', 'intelInherit', 'intelNotesFor', 'intelSeed', 'forcesFor', 'rowOrder']);

// Her kopyada atilan kimlik, sahiplik ve sunucunun gorunum icin hesapladigi alanlar
const ALWAYS_DROP = ['id', 'createdBy', 'canEdit', 'mine', 'pending', 'published', 'forcesView', 'fortView', 'tollView'];
// Yalniz panoda atilanlar: yapistirilan oge hedef katmanin gorunurlugunu alir (SPEC-v3 7). "Cogalt" ayni katmanda
// kalir, gorunurluk, duzenleyiciler ve yayin baglari korunur (gizli bir ogenin kopyasi herkese acilmasin).
const CLIPBOARD_DROP = ['editors', 'visibility', 'linked'];

export const CLIP_DROP = Object.freeze([...ALWAYS_DROP, ...CLIPBOARD_DROP, ...WAR_HISTORY_FIELDS]);
export const DUPLICATE_DROP = Object.freeze([...ALWAYS_DROP, ...WAR_HISTORY_FIELDS]);

// Kaynak ikonun istihbarat acilisiyla ("Taraflarina goster") gorunurluge eklenen kimlikleri: intel listesi yalniz
// bunlari tutar (server/ops.js intel:reveal). Liste yoksa ya da bozuksa bos.
function intelIds(item) {
  const intel = item && typeof item.intel === 'object' && item.intel ? item.intel : {};
  const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  return { profiles: ids(intel.profiles), groups: ids(intel.groups) };
}

// Inceleme GV-1: kopya intel listesini tasimaz; ozel gorunurlugu oldugu gibi tasirsa acilan taraf kopyayi "zaten izinli"
// sayilip kesin sayi ve aciklamayla gorur. Kopya acilis ONCESI gorunurluge doner (intel:conceal ile ayni kural): acilisla
// eklenen kimlikler cikarilir, kimse kalmazsa "yalniz Kriz Masasi". Donen: gorunurluk degisti mi
function dropIntelSharing(copy, item) {
  const vis = copy.visibility;
  if (!vis || typeof vis !== 'object' || vis.mode !== 'custom') return false;
  const { profiles, groups } = intelIds(item);
  if (!profiles.length && !groups.length) return false;
  const allowedProfiles = (Array.isArray(vis.allowedProfiles) ? vis.allowedProfiles : []).filter((id) => !profiles.includes(id));
  const allowedGroups = (Array.isArray(vis.allowedGroups) ? vis.allowedGroups : []).filter((id) => !groups.includes(id));
  copy.visibility = allowedProfiles.length || allowedGroups.length ? { ...vis, allowedProfiles, allowedGroups } : { mode: 'admin' };
  return true;
}

// "Cogalt" kaynagin istihbarat acilisini kopyaya tasimadi mi (bildirim metni icin)
export function copyDropsIntel(item) {
  const { profiles, groups } = intelIds(item);
  return profiles.length > 0 || groups.length > 0;
}

// SPEC-v25 5.15: komutanlik bagi kopyaya ancak kaynak kimlikleri ve komitenin kimligiyle tasinir (sunucu sinar). ids: kaynak
// kimlikleri, istekteki ogelerle ayni sira; sid: bu komitenin kimligi. Islem govdesine yayilir: { copyOf, copySid } ya da {}
export function copyArgs(ids, sid) {
  const ok = Array.isArray(ids) && ids.length > 0 && ids.every((x) => typeof x === 'string' && x) && typeof sid === 'string' && !!sid;
  return ok ? { copyOf: [...ids], copySid: sid } : {};
}

// Panodaki ogelerin kaynak kimlikleri (clip.ids, clip.items ile ayni sira); eski pano ya da tutmayan uzunluk: null
export function copyIdsOf(clip) {
  const ids = clip && clip.ids;
  return Array.isArray(ids) && Array.isArray(clip.items) && ids.length === clip.items.length && ids.every((x) => typeof x === 'string' && x) ? [...ids] : null;
}

// Yapistirma isteginin kopya alanlari. Pano { v: 1, at, by, sid, ids, items } yazilir; sid panonun komitesi (sunucu bugunku
// komiteyle karsilastirir, tutmazsa bag duser)
export function clipArgs(clip) {
  return copyArgs(copyIdsOf(clip), clip && clip.sid);
}

// SPEC-v47 A1: kesilen ulke yapistirilinca kendi yerine ulke olarak doner (gorunurlugu ve duzeni yerinde), kopyalanan ise siradan alandir.
// cutStates: panoya yazilan [oge | null] (clip.items ile ayni sira); pastedStates: bugun geri gelebilecekler. Ayni ulke iki kez gelmez: asili ya da
// geri geleni haritadaysa (Ctrl+Z) yapistirilan yine siradan alandir. exists(id): oge haritada mi
const isState = (it) => !!it && it.type === 'polygon' && it.kind === 'state';
export const cutStates = (raws) => raws.map((it) => {
  if (!isState(it)) return null;
  const { linked: _l, ...copy } = cleanItemCopy(it, { keepSharing: true }); // eslint-disable-line no-unused-vars
  return { ...copy, kind: 'state' };
});
export function pastedStates(clip, sid, exists) {
  const list = clip && clip.sid && clip.sid === sid && Array.isArray(clip.states) && clip.states.length === clip.items.length ? clip.states : [];
  return (clip ? clip.items : []).map((_, i) => (list[i] && clip.ids && !exists(clip.ids[i]) && !exists((clip.back || [])[i]) ? list[i] : null));
}

// keepSharing true: "Cogalt" (gorunurluk/duzenleyici/yayin bagi kalir). Zaman alanlari (...At) her zaman atilir.
export function cleanItemCopy(item, { keepSharing = false } = {}) {
  const copy = JSON.parse(JSON.stringify(item));
  if (copy.type === 'polygon' && copy.kind === 'state') copy.kind = 'region'; // ulke cogalmaz: kopyasi asil ulkenin topragini alirdi (SPEC-v46 3.5)
  if (keepSharing) dropIntelSharing(copy, item);
  for (const k of keepSharing ? DUPLICATE_DROP : CLIP_DROP) delete copy[k];
  for (const k of Object.keys(copy)) if (/At$/.test(k)) delete copy[k];
  return copy;
}
