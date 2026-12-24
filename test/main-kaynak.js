// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; test yardimcisi: bolunmus istemci kabugunun dosyalari.
// v19'da public/js/main.js betikle yedi dosyaya bolundu (docs/denetim/v19-2026-11-22/bolme-main.md). Kaynak metnini okuyan
// testler olumlu iddiada kodun yeni yerini (tek dosya) okur. Sayim ve olumsuz iddia ("tek cagri", "X kalmadi", "tek dilli
// t() yok") eski main.js'in tamamina denk olan butun bolme dosyalarina bakar: MAIN_FILES ve mainAll(read).
export const MAIN_FILES = Object.freeze([
  'public/js/main.js',
  'public/js/main-app.js',
  'public/js/main-common.js',
  'public/js/main-panels.js',
  'public/js/main-landing.js',
  'public/js/main-topbar.js',
  'public/js/main-account.js',
]);

// read: testin kendi okuyucusu (satir sonu normallestirmesi ayni kalsin diye)
export function mainAll(read) {
  return MAIN_FILES.map((rel) => read(rel)).join('\n');
}
