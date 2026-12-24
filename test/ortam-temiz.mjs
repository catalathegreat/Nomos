// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; npm test ortami (SPEC-v23 duzeltme D-5).
// "npm test" bu dosyayi test kosucusuna ve her test surecine once yukler (package.json, --import). Kullanici yedek ya da
// veri klasorunu ortamda kalici tanimladiysa testlerin actigi yuzlerce deneme sunucusu oraya yazmasin: degiskenler silinir.
// Degiskeni sinayan testler kendi gecici klasoruyle yeniden tanimlar. Dosya adi .test.js ile bitmez.
for (const k of Object.keys(process.env)) {
  if (['ZORBY_BACKUP_DIR', 'ZORBY_DATA_DIR'].includes(k.toUpperCase())) delete process.env[k];
}
