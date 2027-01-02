# SPEC-v47: v46'dan kalan her şey

Tarih: 19 Aralık 2026. Sahibin isteği: "yapacak ne kaldı, her şeyi yap bitir". Kurgusal oyun modu, zararsız: bütün sayılar soyut oyun verisidir.
Temel: `17e7379`. Kaynak: `docs/denetim/v46-2026-12-18/` içindeki "Kalan" bölümleri.

## 0. Ortak kurallar

- SPEC-v42, SPEC-v44 ve SPEC-v46'nın 0. bölümleri geçerli. Eski komite bayt bayt aynı açılır; yeni alan isteğe bağlıdır ve boşken kayda yazılmaz.
- Delege emir ya da istek gönderemez. Hiçbir şey kendiliğinden yayınlanmaz, sınır ve birlik kendiliğinden değişmez. Renk sorulmaz. Kişi, bağlantı ve öğe kotası eklenmez.
- Gizli birlik, gizli ülke ve masaya özel para bilgisi delegeye hiçbir yoldan (yama, bildirim, defter, hata metni) sızmaz.
- Arayüz TR ve EN (`t('tr','en')`); 375 ve 1366 px; açık ve koyu. Uzun tire yok. "tur", "round", "faction" görünmez.
- Her işlem tek Ctrl+Z ile geri gelir ve günlüğe okunur bir satır yazar.
- Her düzeltmenin, düzeltme geri alınınca düşen bir testi olur.

## A. Toprak ve ülke

1. **Toplu silme toprağı da sorar.** Çoklu seçim, Ctrl+X ve katman silme, tek ülke silmedeki soruyla aynı sonucu verir: toprak geldiği ülkelere döner (hazır seçim) ya da sahipsiz kalır. Birden çok ülke tek pencerede, tek işlemde, tek geri alışta. Silinenler arasında toprak alıp vermiş ülkeler varsa toprak en sonda ayakta kalan ülkeye gider. Toplam nüfus, GSYİH ve kasa eksi borç korunur. Kesip yapıştırınca ülke toprağıyla geri gelir.
2. **İşgal bildirimi.** Bir ilin işgali başlayınca ve bitince ilgili ülkenin masasına ve o ili görebilen delegeye bildirim: il, ülke, tutan. Aynı işlemde birden çok il tek bildirimdir. Tutanı görmeyen delege tutanın adını okumaz; işgali bugün göremeyen delegeye yeni bilgi gitmez.
3. **Yaptırım birleşmede yaşar.** Yaptırım uygulayan ya da gören ülke birleşip kalkınca bağ kalan ülkeye geçer (aynısı varsa güçlü olan kalır, kendine yaptırım olmaz). Geri getirince eski hâl döner.
4. **Olay sürerken devir.** Alan ülkenin geliri olaylı değerden yazılır; toplam gelir şişmez (r2 Kalan 4). v50'de değişti: taban olaysız tutarla bölünür, olayın payı `model.mix` alanında durur ve olayla biter; birleşmede de aynı (`shared/event-mix.js`).
5. **"Devlet" sözü.** Kullanıcının gördüğü yerde "ülke"ye döner ("state" de "country"). Gerçek anlamı olan yerler kalır (devlet denetimi, devlet bütçesi, devlet başkanı, resmi ülke adları).
6. **Pay önizlemesi.** Dünya boyunda tek parça 9 saniye sürüyor: 2 saniyenin altına iner, sayılar değişmez.

## B. Para

1. **Ülkeden ülkeye para.** Masa için tek işlem `gov:pay`: veren, alan, tutar, para birimi (verenin, alanın ya da $), tür: hibe ya da borç (faiz ve vade isteğe bağlı, kalem alacaklısıyla doğar). Verenin kasasından düşer, alanın kasasına o günkü kurla girer; iki ülkenin hareket listesine yazar. Kasası boş (bilinmeyen) ülkede pencere ne olacağını önceden yazar; para yoktan doğmaz, kaybolmaz. Verenin kasası yetmezse pencere uyarır ve eksi kalan tutarın nasıl karşılanacağını yazar (bugünkü kural neyse o). Pencere önce ve sonra iki kasayı gösterir, 375 px'te de rahattır. Ülke penceresinden tek düğme. Delege, iki ülkeden birinin hareketlerini bugün görebiliyorsa satırı görür; gizli ülkenin adı sızmaz.
2. **Kasa bitince uçurum yok.** Bugün kasa biten ülkenin istikrarı bir anda iki basamak iniyor; GSYİH'nin %1,5'i kadar ek ordu 60 ayda 215 ülkenin 120'sini düşürüyor. Gerçekte ülke açığını borçla taşır. Yeni kural: kasa bitince açık iç borca yazılır; istikrar ancak borç yükü (faiz / gelir ve borç / GSYİH) taşınmaz olunca kademeli iner. Hedefler (dolu kurulum): olaysız 60 ayda en çok 5 ülke, %1,5 ek orduyla 60 ayda en çok 45 ülke istikrar kaybeder; %6 ek ordu çoğunu yine sarsar; önlem almayan ülke bedelini eninde sonunda öder; faiz yükü ekranda görünür. Yalnız yeni kurallı kartta (`anc.up`); oyunda olan kart bir günde sıçramaz.
3. **Başlangıç açığının dış desteği.** Ukrayna gibi büyük açıkla başlayan ülkede GSYİH'nin %10'unu aşan açılış açığı "Dış destek (oyun değeri)" satırıdır: borca yazılmaz. Masa satırı kapatabilir ya da değiştirebilir; kapanınca açık kasaya işler.
4. **Küçükler.** Kasası boş alacaklıya dönen anapara sayılır (bağlı ekonomi kapalıyken de). Rakibin "Gidiş" çizgisi ve yuvarlanan her değer "yaklaşık" der. Yaklaşan işler, ödeyemeyen ülkenin vadesine "ödenecek" demez. +60 ay atlayışı v44'e göre en çok 1,2 kat sürer (sonuç 1e-9 içinde aynı).

## C. Birlik ve savaş

1. **Teslim al.** "Teslim olabilir" birliğin panelinde masa için düğme: kuşatan taraf hazır seçili, kaç esir yazılacağı görünür. Esir defteri yazılır, birlik haritadan kalkar, rapor ya da günlük satırı düşer, gideri durur; tek geri alış. "Serbest bırak" o esirleri de döndürebilir (birlik silindiyse yerine geri gelir ya da seçilen birliğe katılır).
2. **Bu puan ne yapar.** Birlik kartında her puanın altında tek cümle: neyi değiştirir, hangi sınırdan sonra değiştirmez. Cümle motorun sabitlerinden üretilir, elle yazılmış sayı olmaz.
3. **Puan boşa gitmesin.** Karıştırma 50 ile 100 arasında ve tank zırhı 50 ile 80 arasında ölçülebilir fark yaratır (azalan getiriyle). Eski rapor aynen okunur; yalnız yeni çatışma değişir.
4. **Kamikaze bölmesi.** 200 İHA'yı tek ikonla ya da on ikonla yollamak aynı sonucu verir (%5 içinde).
5. **Yerine koyma bedeli.** Savaş raporunda iki tarafın kaybını yerine koymanın tutarı yazar (masa ve birliğin kendi tarafı görür).
6. **Çatışmaya özel hava.** Çatışma ve vuruş penceresinde saat ve hava o çatışma için değiştirilebiliyor mu bak; değilse ekle (hazır seçim komiteninki).

## D. Arayüz ve altyapı

1. **Telefon.** Sağ panelin düğme ve kutuları 375 px'te en az 44 px. Yatay kayma yok.
2. **Büyük sayı.** Birlik sayısı ve para kutularında yazarken okunur değer görünür ("60.000", "1,2 Mr"); kutu beş ve daha çok basamağı kesmez.
3. **Bildirim.** 1264-1439 px'te ülke penceresi açıkken bildirim başlığın üstüne binmez.
4. **İlk giriş akını.** 110 delege aynı anda girince hepsi 3 saniyenin altında haritayı görür (bugün 5).
5. **Geri al dosyası.** Büyük birlik adımı yalnız değişen alanları tutar; 2.000 birlikte bir adım 300 KB'nin altında. Eski dosya okunur.
6. **Kararsız test.** `v17-kronoloji-sunucu` ara sıra "terminated" ile düşüyor: nedeni bulunur; kusur üründeyse ürün düzelir.
7. **Ölü kod.** Kullanılmayan içe aktarmalar ve dışa aktarmalar (v46 raporlarında sayılanlar) silinir. Testte ya da araçta kullanılan ad silinmez.

## Sınır

Gerçek telefon, Mac, gerçek komite ve kalıcı internet adresi bu belgenin dışında. v45 dalı (aylık parayı herkese açma) birleşmez.
