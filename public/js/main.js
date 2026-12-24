// Zorby Map acilisi: giris ekrani (kaldiginiz yerden devam), uygulama kabugu, ust bar (kayit durumu, davet,
// delege gozuyle bak, tema, dil, hesap menusu), sol panel sekmeleri, baslangic karti, durum cubugu.
// Arayuz metinleri iki dillidir: t('Türkçe', 'English'). Kullanicinin yazdigi icerik tek kutudur (docs/SPEC-v3.md).
// v19: main.js bolundu. Giris noktasi yalniz boot'u cagirir; kabuk public/js/main-app.js, ortak yardimcilar
// main-common.js, panel kayit tablosu main-panels.js, giris ekrani main-landing.js, ust cubuk main-topbar.js, hesap
// menusu main-account.js. Dis modullerin degerlendirme sirasi main-app.js'in import listesinde korunur.
import { boot } from './main-app.js';

boot();
