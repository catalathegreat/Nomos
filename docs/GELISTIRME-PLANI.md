# Zorby Map geliştirme planı (8 Kasım 2026)

Bu plan, 8 Kasım genel denetiminden (`docs/denetim/genel-2026-11-08/`) ve düzeltme turunda bilerek ertelenen işlerden çıktı.
Hatalar ayrıca düzeltildi; burada kalanlar ya büyük iş, ya sizin kararınızı isteyen konular, ya da mevcut özelliği daha iyi
yapan geliştirmeler. Delege emir sistemi ile hareket ve cephe sistemi kararınız gereği planda yok.

Her maddede neden önemli olduğu, kabaca ne kadar iş olduğu (küçük, orta, büyük) ve sizden bir karar gerekip gerekmediği yazıyor.

## Önce yapılmasını önerdiklerim

1-4. maddeler 8 Kasım'da yapıldı (`docs/SPEC-v7.md`). Kalan küçük not: en büyük çatışmada arazi hesabı artık her çiftten sonra
sunucuya nefes payı bırakıyor. 9 Kasım ölçümü: 40'a 40 ikonluk çatışmada (1.600 çift, gerçek şehir ve ülke verisi)
arazi hesabı 0,7-0,8 saniye sürdü ve sunucuyu bir seferde en çok 6 ms tuttu; sunucu açıldıktan sonraki ilk çatışmada şehir ve
ülke dosyaları bir kez okunurken bu 60 ms'ye çıkıyor. Ayrı iş parçacığına almaya gerek görülmedi.

### 1. Kriz turlarını ayrı dosyalarda saklamak (orta)

Her kriz turu şu an oturum dosyasının içinde haritanın tam bir kopyası olarak duruyor. Ölçümde 30 turlu sıradan bir komite
14 MB'a, büyük bir komite 50 turda 234 MB'a çıktı. Dosya büyüdükçe her kayıt sunucuyu kısa süre durduruyor ve indirilen proje
dosyası geri yüklenemeyecek kadar büyüyebiliyor. Turlar ayrı dosyalara taşınınca kayıt süresi tur sayısından bağımsız olur.
Karar gerekmez.

### 2. Oturum silme ve arşivleme (orta)

Kriz Masası eski komiteleri silemiyor; bütün oturumlar her açılışta belleğe yükleniyor. Dönemler boyunca biriken komiteler
açılışı yavaşlatır. Kriz Masasına "Arşivle" ve "Sil" eklenir, arşivdeki komite belleğe yüklenmez ama geri açılabilir.
Silme geri alınamaz olacağı için onay penceresiyle gelir. Karar gerekmez.

### 3. Toprak aktar, birleştir, böl işlemlerini tek adıma indirmek (orta)

Bu işlemler şu an tarayıcıdan sunucuya birkaç ayrı adım olarak gidiyor. Bu turda yarım kalırsa geri alınacak hale getirildi,
ama Geçmiş sekmesinde tek bir toprak aktarma hâlâ dört satır görünüyor ve bağlantı tam o anda koparsa telafi de gidemez.
Sunucuda tek işlem olunca yarım kalma ihtimali biter, Geçmiş'te tek satır görünür. Karar gerekmez.

### 4. Büyük çatışmayı sunucuyu dondurmadan hesaplamak (orta)

İzin verilen en büyük çatışma (iki yanda 40 ikon, çok satır, 20 tur) sunucuyu 20 ile 30 saniye kilitliyor; o sırada bütün
delegelerin ekranı donuyor. Hesap ayrı bir iş parçacığına alınır, Kriz Masası "hesaplanıyor" görür, diğerleri etkilenmez.
Karar gerekmez.

### 5. Veri klasörünü OneDrive dışına almak (küçük, karar sizin)

Komiteleriniz `zorby-map\data` klasöründe, yani OneDrive'ın eşitlediği Masaüstü altında. Sunucu her değişiklikten 0,3 saniye
sonra dosyayı yeniden yazıyor; OneDrive bunu sürekli yüklemeye çalışır ve dosyayı kilitlediği anda kayıt gecikebilir.
Öneri: yeni komiteler `%LOCALAPPDATA%\ZorbyMap` gibi eşitlenmeyen bir yerde dursun, eski klasör bir kez taşınsın. Gerçek
komitelerinize dokunduğu için sizin onayınız olmadan yapılmayacak.

## Delege ve telefon deneyimi

### 6. Araç çubuğu telefonda (küçük, karar sizin)

Telefonda dokunma alanları büyütüldü, ama haritanın üstündeki dokuz araç düğmesi 40 piksel genişlikte 375 piksellik ekrana
sığmıyor. İki seçenek var: araç çubuğu iki satır olur ya da yana kaydırılır. Delegeler zaten çizim yapmadığı için bu daha çok
telefondan çalışan Kriz Masasını ilgilendiriyor.

### 7. "Taraf gözüyle bak" kipini belirginleştirmek (küçük)

Bu kip şu an yalnız üst çubuktaki küçük bir çipten anlaşılıyor; Kriz Masası unutup kendini delege görünümünde sanabilir.
Haritanın çevresine renkli bir çerçeve ve büyük bir "Kendi görünümüne dön" düğmesi eklenir.

### 8. Taraf eklenince giriş kartını hemen göstermek (küçük)

Yeni taraf eklenince şifre yalnız o anda biliniyor, ama şu an yalnız bir bildirim çıkıyor. Kartı hemen açıp yazdırılabilir
göstermek, şifrenin kaybolmasını önler.

### 9. Büyük haritada yalnız ekrandakini çizmek (orta)

1000'den fazla işarette tarayıcı 24 bin öğe tutuyor, kaydırma yer yer takılıyor. Ekran dışındaki işaretler çizilmezse eski
bilgisayarlarda da akıcı olur.

### 10. Kısayol listesi (küçük)

Kısayollar (Ctrl+C, Ctrl+V, Delete...) hazır ve iki dilli ama hiçbir yerde gösterilmiyor. "?" tuşu ya da hesap menüsünden
açılan bir pencere eklenir.

## Kriz Masası iş akışı

### 11. Toprak aktar penceresinde iki ülkeyi birlikte göstermek (orta)

Şu an toprağı veren ülke, işlemi başlattığınız ülke oluyor. Pencerede "Veren" ve "Alan" yan yana görünür ve ikisi de
değiştirilebilir olursa yön karışıklığı biter.

### 12. Başlangıç kartına savaş adımı (küçük)

Giriş kartı üç adımda bitiyor; savaş kullanan bir komitede faction ve birlik türü kurulumu keşfedilmiyor. İsteğe bağlı bir
dördüncü adım eklenir.

### 13. Uzaktan vur penceresinde kendi tarafını hedef listesinden çıkarmak (küçük)

Pencere ilk açıldığında vuracak birlik seçilmeden kendi ikonlarınız da hedef listesinde görünüyor; seçince doğru daralıyor.

### 14. Kayıt durumunda dosya boyutu uyarısı (küçük)

"Kaydedildi 14:32" yazısının yanında, oturum 10 MB'ı geçince bir uyarı çıkar. 1. madde yapılsa da büyük çizimler için yararlı.

## Savaş sistemi

### 15. İngilizce raporda ikon adları (karar sizin)

Rapor ve notlar ikonun tek kutudaki adını kullanıyor; komite Türkçe ad verdiyse İngilizce arayüzde de Türkçe görünür. Bu,
"kullanıcının yazdığı içerik tek kutu" kuralınızın doğal sonucu. Değiştirmek için ikonlara isteğe bağlı ikinci ad gerekir; bunu
kuralınız gereği önermiyorum, yalnız bilmeniz için yazdım.

### 16. Denge ayarlarına iki değer daha (küçük, karar sizin)

Sivil kayıp çok büyük bombardımanda bir yerden sonra artmıyor (500 ile 5000 obüs aynı sivil kaybı veriyor), fırtınada uçağın
yere etkisi dörtte birine iniyor. İkisi de bilinçli denge seçimi; isterseniz Denge ayarlarına "sivil kayıp tavanı" ve "fırtına
etkisi" kaydırıcıları eklenir.

### 16b. Düzenleme izinli delegelerin öğe kotası (karar sizin)

Bu turda düzenleme izni olan delegelere sınır kondu: bir taraf profili en çok 200 öğe ve 50 bin nokta çizebilir. Profil 30-40
delegeyle paylaşıldığında bu kişi başı 5-7 öğe eder. Delegeleriniz haritaya çok not ekliyorsa sınır yükseltilebilir.

## Sağlamlık ve bakım

### 17. Paketleme komutu (küçük)

Başka birine göndermek için tek komut: uygulama verisi dahil, sizin komiteleriniz, denetim dosyaları ve bağımlılıklar hariç
temiz bir zip üretir.

### 18. Kalıcı rastgele denetim testleri (küçük)

Denetimlerde kullanılan rastgele senaryo betikleri (savaş motoru değişmezleri, işlemlerin yarım kalmaması, sızıntı yolları)
küçültülüp her test koşusuna eklenir. Sonraki değişiklikler aynı hataları yeniden getirirse hemen yakalanır.

### 19. Sızıntı testlerinde sabit bekleme yerine sonuç beklemek (küçük)

Bazı testler "40 ms bekle, sonra bak" diye çalışıyor; yavaş bir bilgisayarda yanlışlıkla geçebilirler. Gerçek olayı bekleyen
yapıya geçirilir.

### 20. Demo betiğine hedef koruması (küçük)

`seed_demo` denetim sırasında bir kez yanlış sunucuya demo komitesi yazdı. Betik yalnız boş ya da açıkça izin verilen
sunucuya yazacak hale gelir.

## Durum (8 Kasım)

1-4, 7-14 ve 17-20. maddeler yapıldı ve bağımsız olarak doğrulandı. 5. madde (veri klasörü) sizin onayınızla yapıldı:
yeni yer `%LOCALAPPDATA%\ZorbyMap\data`, eski klasör ilk açılışta doğrulanarak kopyalanır ve yedek olarak kalır
(`server/data-home.js`). 9 Kasım'da kalan kararlar da verildi: 6. maddede Kriz Masası ve düzenleme izinli delegenin araç
çubuğu 640 pikselin altında iki satır olur (düğmeler 44 piksel; üst satır çizim araçları, alt satır Ölç ve Sınırlar),
640-720 piksel arasında 44 piksellik tek satır, masaüstünde değişmez. 16. maddede Denge ayarlarına "Sivil kayıpta ateş
gücü payı" (varsayılan 0, bugünkü gibi) ve "Fırtına etkisi" (varsayılan 1, bugünkü gibi) eklendi
(`docs/SPEC-v6.md` 1). 16b'de taraf profilinin öğe kotası 200'den 600'e (30-40 delegede kişi başı 15-20), toplam nokta
kotası 50 binden 100 bine çıktı. 15. madde bilgi içindir. Planda açık madde kalmadı.

## Önerilen sıra

1. Hemen: 1 (kriz turları), 2 (oturum silme), 3 (tek adımlı toprak işlemleri), 4 (büyük çatışma). Dördü birlikte en uzun komite
   oturumlarını güvenli hale getirir.
2. Ardından küçük ve hızlı olanlar: 7, 8, 10, 12, 13, 14, 17, 18, 19, 20.
3. Sizin kararınızla: 5 (veri klasörü), 6 (araç çubuğu), 16 (denge değerleri).
4. Daha sonra: 9 (büyük harita çizimi) ve 11 (toprak aktar penceresi).
