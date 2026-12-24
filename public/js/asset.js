// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v44 3.4: surum damgali dosya adresi (sunucu: server/static-stamp.js). Zararsiz kod.
// Sayfa /v/<damga>/js/ altindan acildiysa veri dosyalari da oradan istenir: tarayici bir kez indirir, guncellemede adres degisir.
export const pageBuild = (/^\/v\/([^/]+)\/js\//.exec(new URL(import.meta.url).pathname) || [])[1] || '';
export const asset = (url) => (pageBuild ? `/v/${pageBuild}${url}` : url);
