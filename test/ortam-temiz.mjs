// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; npm test ortami (SPEC-v23 duzeltme D-5).
// "npm test" bu dosyayi test kosucusuna ve her test surecine once yukler (package.json, --import). Kullanici yedek ya da
// veri klasorunu ortamda kalici tanimladiysa testlerin actigi yuzlerce deneme sunucusu oraya yazmasin: degiskenler silinir.
// Degiskeni sinayan testler kendi gecici klasoruyle yeniden tanimlar. Dosya adi .test.js ile bitmez.
for (const k of Object.keys(process.env)) {
  if (['ZORBY_BACKUP_DIR', 'ZORBY_DATA_DIR'].includes(k.toUpperCase())) delete process.env[k];
}

// Testler bilgisayarin diline bagli kalmasin (v49): ortam tarayici dilini Ingilizce gosterince varsayilan dili
// okuyan testler duser. Varsayilan dil burada Turkce sabitlenir; dilini sinayan testler kendileri setLang/localStorage verir.
try {
  Object.defineProperty(globalThis.navigator, 'language', { value: 'tr', configurable: true });
  Object.defineProperty(globalThis.navigator, 'languages', { value: ['tr'], configurable: true });
  // Kisayol etiketleri ve platforma gore degisen metinler testte makineden bagimsiz olsun (Ctrl, Windows kopyasi).
  Object.defineProperty(globalThis.navigator, 'platform', { value: 'Win32', configurable: true });
  Object.defineProperty(globalThis.navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', configurable: true });
} catch { /* navigator olmayan eski ortam */ }
