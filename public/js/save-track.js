// Zorby Map: kurgusal Model BM kriz haritasi. Ust cubuk kayit durumunun ("Kaydediliyor…" / "Kaydedildi") saf karari;
// main.js trackSave kullanir, Node testinde dogrudan sinanir (v17 son dogrulama Y-5, R3-5b). DOM yok, store yok.
// Zararsiz arayuz kodu.

// Yamada harita verisi var mi (tam durum yeni yazim degildir)
export function patchHasData(d) {
  if (!d || d.full) return false;
  const list = (x) => !!(x && ((x.upsert && x.upsert.length) || (x.remove && x.remove.length)));
  return list(d.items) || list(d.countries) || !!d.layers || !!d.profiles || !!d.groups || !!d.palette || !!d.war;
}

// store 'change' ayrintisi bekleyen bir yazim mi? confirmed: bu yamayla sunucu kaydi onayladi (session.savedAt ilerledi).
// Yalniz meta oturum yamasi (kayit saati, kilit, SPEC-v13 I-1 kayit hatasi) yeni degisiklik degildir. v17 duzeltme R3-5:
// kayit onizlemesinin adimi (store.setPreview, d.preview) yazim degildir.
export function isWriteChange(d, confirmed) {
  if (d && d.preview) return false;
  return patchHasData(d) || !!(d && d.session && !d.meta && !confirmed);
}
