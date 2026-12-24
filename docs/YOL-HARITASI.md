# Zorby Map yol haritası (15 Kasım 2026)

Bu plan "projeye ne eklenebilir, ne daha iyi yapılabilir" sorusunun cevabıdır. Hata düzeltmeleri burada değil,
`docs/SPEC-v13.md` içinde. Önceki plan (`docs/GELISTIRME-PLANI.md`) tümüyle yapıldığı için bu belge onun yerini alır.

## Nasıl çıkarıldı

Uygulama bir kriz görevlisi gibi baştan sona kullanıldı: yeni komite açıldı, taraflar eklendi, harita kuruldu, bülten
yayınlandı, çatışma koşturuldu, kayıt noktası alındı; sonra aynı komiteye delege (masaüstü ve telefon) ve gözlemci olarak
girildi. Ölçüt gerçek bir oturumdu: iki üç saat, 10-30 delege, tek kriz görevlisi ya da küçük bir ekip, bir projeksiyon,
telefonla katılanlar. Nerede zaman kaybediliyor, ne elle yapılıyor, ne eksik? Ham liste ve gözlemler
`docs/denetim/analiz-2026-11-15b/urun-fikirleri.md` dosyasında (29 fikir).

Plan kurallarınızın içinde kalır: delegeler emir veremez, genel hareket ve cephe sistemi yok, hazır silah ya da ordu
verisi yok, renk anlam taşımaz, her metin Türkçe ve İngilizce, kayıtlı komiteler bozulmaz.

Büyüklükler: küçük yarım gün ya da azı, orta bir iki gün, büyük ise ayrı bir tasarım aşaması ister.

## Önerdiğim sıra

| Sıra | Paket | Ne kazandırır | Büyüklük | Karar gerekir mi |
|---|---|---|---|---|
| 1 | Salonda hemen fark edilecekler | Projeksiyon ve telefon deneyimi belirgin iyileşir | 8 küçük iş | Biri, küçük |
| 2 | Tarihi ilerletme ve oturum akışı | Her 20-30 dakikada tekrarlanan işler kısalır | 5 küçük ve orta iş | Biri |
| 3 | Büyük işler | Hazırlık ve anlatım araçları | 8 orta ve büyük iş | İkisi |
| 4 | Karar bekleyenler | Aşağıda soru soru | Değişir | Hepsi |
| 5 | Teknik sağlık | Sonraki aşamalar hızlanır, gerileme azalır | 4 iş | Biri |

Paket 1 yapıldı (15 Kasım 2026, `docs/SPEC-v14.md`, kapanış belgesi `docs/denetim/paket1-2026-11-15/README.md`).
Geri sayımı delegeler de görüyor.

Paket 2 yapıldı (15 Kasım 2026, `docs/SPEC-v15.md`, kapanış belgesi `docs/denetim/paket2-2026-11-15/README.md`).
"Tarihi ilerlet" penceresinde varsayılan gün artışı 1 gün.

Paket 3'ün ilk yarısı yapıldı (16 Kasım 2026, `docs/SPEC-v16.md`, kapanış belgesi
`docs/denetim/paket3a-2026-11-15/README.md`): haritada çoklu seçim, hazır kriz güncellemeleri, sunum ekranını uzaktan
yönetme ve kriz ekibinde "kim düzenliyor". İki açık soruda bu belgedeki öneriler uygulandı: hazır güncellemeler yalnız
elle yayınlanır, sunum komutları yalnız sunum ekranına gider.

Paket 3'ün ikinci yarısı yapıldı (16 Kasım 2026, `docs/SPEC-v17.md`, denetim raporları
`docs/denetim/paket3b-2026-11-16/`): komiteyi şablon olarak kopyalama, kayıt oynatıcısı, komite kronolojisi ve
çevrimdışı sade altlık. Aynı gün arayüzden "tur" sözcüğü kalktı: harita gerçek zamanlı bir simülasyondur, sıra tabanlı
bir oyun değildir. Haritanın kaydedilen anı artık "kayıt noktası", çatışma hesabının iç adımı "adım"
(`docs/denetim/paket3b-2026-11-16/v17-adlandirma.md`).

Teknik sağlık yapıldı (21 Kasım 2026, `docs/SPEC-v18.md`, kapanış belgesi
`docs/denetim/teknik-saglik-2026-11-16/README.md`). Aşağıdaki 1, 2, 4, 5 ve 6. maddeler tamam; 2. maddeden yalnız
`server/ops.js` bölündü, öteki büyük dosyalar sonraya kaldı. 3. madde (Firefox, Safari, gerçek telefon) sizin
elinizde. Bu işten çıkan küçük işler `docs/SPEC-v18.md` bölüm 10.5'te.

22 Kasım kararlarının işi yapıldı (`docs/SPEC-v19.md`, uygulama raporları `docs/denetim/v19-2026-11-22/`): bülten
okundu bilgisi, bildirim sesi ve sistem bildirimi, son bilinen konum, kalıcı geri alma geçmişi, il ve vilayet
sınırları, üst çubukta komite adı ve çoklu seçim panelinin artımlı çizimi, paket ve sunucu.

Paket ve sunucu. Aynı klasör ya da aynı zip her yerde kullanılır: Windows'ta `Zorby Map Başlat.bat`, macOS'ta
`Zorby Map Başlat.command`, Linux'ta `sh "Zorby Map Başlat.sh"`. Başlatıcı Node sürümüne ve paketlere bakar, eksikse
kurar; Claude ya da başka bir araç gerekmez. Kalıcı sunucu için Docker yolu aynı kaldı, Docker'sız yol eklendi
(`deploy/zorby-map.service`, `deploy/Caddyfile.node`, `docs/YAYIN.md` 3.9). Gerçek bir Mac, Linux masaüstü, systemd ve
Docker bu makinede yok; bu yollar birim testleri ve Git Bash ile sınandı.

Tarayıcı uyumu. Firefox, Safari ve gerçek telefonda çalışma 22 Kasım kararıyla bu aşamanın işidir; Firefox ve WebKit
(Safari'nin motoru) ile deneme birleşik hâlin denetiminde yapılır, sonucu `docs/SPEC-v19.md` kapanış bölümüne yazılır.
Gerçek bir iPhone ve Android telefonla deneme yine sizin elinizde (Teknik sağlık madde 3).

## Paket 1: salonda hemen fark edilecekler

Durum: sekiz madde de yapıldı.

1. Davette QR kodu. Davet penceresinde ve sunum kipinde katılım adresinin QR kodu olur; şifre koda girmez. Bugün
   telefonla katılan her delege adresi elle yazıyor.
2. Oturum saati ve geri sayım. Üst çubukta ve sunum kipinde saat, isteğe bağlı geri sayım ("Kriz güncellemesine 10 dk").
   Divan süreyi ayrı bir telefonda tutmak zorunda kalmaz.
3. Sunumda bülten. Herkese açık yeni bülten projeksiyonda birkaç saniye büyük kart olarak görünür, sonra altta şerit
   olarak kalır. Bugün sunum kipi yalnız haritayı gösteriyor.
4. Projeksiyon okunurluğu. Sunum kipinde etiket ve ikon büyütme (1x, 1,5x, 2x), başlıkta komite adı ve oyun tarihi.
   12 piksellik etiket salonun arkasından okunmuyor.
5. Sabit bülten. Bir bülten listenin başında sabit kalır (arka plan belgesi, oturum kuralları). Sonradan katılan delege
   temel metni bulur.
6. Okunmamış sayısı sekme başlığında. "(2) Lübnan Krizi" gibi. Telefonu masada duran delege yeni bülteni kaçırmaz.
7. Haritayı yazdır. Hesap menüsünde tek düğme: komite adı, oyun tarihi, lejant ve "yalnız gördükleriniz" notuyla.
   Delegeler tebliğ yazarken haritanın kopyasını istiyor.
8. README'nin geliştirici tablosu SPEC-v7'den v13'e tamamlanır.

## Paket 2: tarihi ilerletme ve oturum akışı

Durum: beş madde de yapıldı.

1. "Tarihi ilerlet" penceresi. Tek pencerede kayıt noktası al, oyun tarihini ilerlet, saat ve havayı seç, karşılaştırma metnini
   bültene koy. Bugün bu iş dört ayrı yerde yapılıyor. Karar: varsayılan gün artışı (önerim 1 gün).
2. Savaş bilançosu. Faction başına toplam kayıp, yaralı, esir ve sivil kayıp; nötr özeti bültene gönderme. Sayılar
   bugün raporlardan elle toplanıyor.
3. Taraf başına açılış görünümü. Kriz Masası her tarafa bir başlangıç görünümü atar; delege girince ya da "Benim
   bölgem" düğmesiyle oraya gider. Aynı altyapı Kriz Masasına kayıtlı görünümler (yer imleri) verir.
4. Bülteni haritaya iliştirme. Bülten bir yere ya da öğeye bağlanır, kartta "Haritada göster" çıkar. Bağlı öğe delegeye
   görünmüyorsa konum da gitmez.
5. Telefonda alt sekme çubuğu. Delege için Harita ve Gelişmeler altta iki büyük sekme olur; bugün Gelişmeler'e ulaşmak
   menü açmayı gerektiriyor.

## Paket 3: büyük işler

Durum: sekiz madde de yapıldı (1, 2, 3 ve 8 `docs/SPEC-v16.md`; 4, 5, 6 ve 7 `docs/SPEC-v17.md`).

1. Haritada çoklu seçim. Shift ile ya da kutu çizerek birden çok öğe seçip birlikte taşıma, görünürlük, durum, renk
   etiketi değiştirme ve silme. Bir tugayın altı ikonunu kaydırmak bugün altı ayrı sürükleme. Geri alma tek adım olur.
2. Hazır kriz güncellemeleri. Oturumdan önce paket hazırlanır: bülten metni ve görselleri, açılacak öğeler, isteğe bağlı
   kayıt noktası. Oturumda tek tıkla yayınlanır. Karar: zamanlı kendiliğinden yayın olsun mu, yoksa yalnız elle mi (önerim
   yalnız elle; kendiliğinden yayın yanlış anda patlayabilir).
3. Sunum ekranını uzaktan yönetme. Kriz Masası kendi bilgisayarından projeksiyon sekmesine görünüm ya da bülten
   gönderir; kimse projeksiyon bilgisayarına koşmaz. Karar: aynı "buraya bak" komutu delege ekranlarına da gitsin mi
   (yalnız kamera gider, veri gitmez).
4. Komiteyi şablon olarak kopyalama. Harita, birlik kataloğu, factionlar ve denge ayarları gelir; hesaplar, geçmiş ve
   bültenler gelmez. Her yıl aynı haritayla başlayan konferanslar için.
5. Kayıt oynatıcısı. Kayıt noktaları salt okunur önizlemeyle sırayla oynatılır; kapanışta "kriz nasıl gelişti" anlatımı
   haritayı değiştirmeden yapılır.
6. Komite kronolojisi. Bültenler, kayıt noktaları ve çatışma özetleri zaman sırasıyla tek dosyada; "yalnız herkese açık"
   seçeneğiyle delegelere de verilebilir.
7. Çevrimdışı sade altlık. Yerel kara ve deniz verisinden çizilen, internet istemeyen altlık; döşeme yüklenemezse
   harita kendiliğinden ona geçer. Salonun interneti zayıfladığında harita boş kalmaz.
8. Kriz ekibinde "kim düzenliyor". Birden çok Kriz Masası hesabı çalışırken seçili öğenin yanında küçük bir "X
   düzenliyor" yongası. Delegeye hiçbir şey gitmez.

## Sizden karar bekleyenler

Her birinde önerimi de yazdım; "önerdiğin gibi" demeniz yeterli.

| Konu | Soru | Önerim |
|---|---|---|
| Sabit internet adresi | Her açılışta değişen adres yerine sabit adres ister misiniz? Bir tünel hesabı ya da alan adı gerekir; hesabı sizin açmanız gerekir. | Çok günlük konferans yapıyorsanız evet. |

22 Kasım 2026 kararlarınız: okundu bilgisi eklendi (Kriz Masası hangi tarafın okuduğunu görür, delegeye "Ben kimim"
penceresinde tek satırla söylenir); yeni bültende hem bilgisayarda hem telefonda bildirim sesi çalar (öneriden farklı
olarak ses varsayılan açık, sistem bildirimi yine yalnız kullanıcı düğmeye basınca izin ister); son bilinen konum
eklendi (Kriz Masası geri alırken seçer, varsayılan "kalmasın"); Ctrl+Z geçmişi sunucu kapanıp açılınca da korunuyor
(öneri "şimdilik hayır"dı); il ve vilayet sınırları her ülke için geldi ve ülke gibi tıklanıp boyanıyor (Natural Earth
verisi ülke başına inceltildi, yalnız gerektiğinde yüklenir); teknik işlerin tamamı istendi, üst çubuk ve çoklu seçim
yapıldı, dosya bölme de ayrı olarak yapıldı; eski bütün komiteler silindi (test amaçlıydılar), yeni komiteler 8 karakterli kodla açılıyor, girişte deneme
sınırı yok ve kimse ortak bir sınırı doldurarak başkasını dışarıda bırakamıyor; uygulama Firefox, Safari ve telefon
benzetiminde denendi ve çalışır hâle getirildi (gerçek cihaz denemesi sizin elinizde); proje bir sunucuya yüklenince oradan çalışıyor, başka birine gönderilen klasör ya
da zip de Claude olmadan kendi başına açılıyor ve ikisi ayrı bir sürüm değil, aynı dosya. İkinci kopya klasörü ve
sabit internet adresi bekletildi. (İkinci kopya 24 Kasım'da karara bağlandı, aşağıda; sabit adres tabloda duruyor.)

24 Kasım 2026 kararınız ("komiteler her serveri açan bilgisayarın kendisinde bir yerde yedeklensin ve kaydedilsin şimdilik,
bir servera geçene kadar böyle idare etsin bi"): komiteler, sunucuyu açan bilgisayarın ev klasöründeki "Zorby Map
Yedekleri"ne de yedekleniyor ve tek tıkla geri yüklenebiliyor (`docs/SPEC-v23.md`). USB belleğe ya da buluta otomatik kopya
seçimi sunucuya geçiş konusuyla birlikte sonraya kaldı; o zamana kadar yedek dosyası elle kopyalanabilir.

24 Kasım 2026'daki ikinci isteğiniz (tarafı tek adımda kurmak, menüleri renklendirip sadeleştirmek) yapıldı (`docs/SPEC-v24.md`,
tasarım ve kararlar `docs/tasarim-v24/`, uygulama raporu `docs/denetim/v24-2026-11-24/uygulama.md`): tarafın adını yazmanız yetiyor,
rengi, delege girişi ve ordusu birlikte doğuyor; "faction" sözcüğü arayüzden kalktı. Seçtiğiniz görünüm 1. öneri. Eski komiteler
olduğu gibi açılıyor, ayrı duran giriş ve ordular için "Eşleştir" öneriliyor. Gerçek telefon, projeksiyon ve ekran okuyucu denemesi
sizin elinizde.

25 Kasım 2026 isteğinizle ("Rengi ya da adı geri alınca delegenin girişi de otomatik dönsün") Ctrl+Z artık tarafın rengini ya da
adını geri alırken delegenin girişini de döndürüyor, Ctrl+Y yeniden uyguluyor; "Eşitle"ye basmak gerekmiyor. Delegenin ekranı sayfa
yenilenmeden değişiyor. Arada giriş ayarlarından elle değiştirdiğiniz ad ya da renk ezilmiyor, bildirim hangisinin kaldığını yazıyor.
Hamleden sonra eklediğiniz giriş eski adı ya da rengi hiç taşımadığı için dönmüyor; bildirim bunu da yazıyor, kartta "Eşitle" çıkıyor
(`docs/denetim/v24-2026-11-24/gerial-giris.md`).

21 Kasım 2026 kararınızla girişteki yanlış denemeye dayalı kilitler tamamen kaldırıldı: yanlış şifre, kullanıcı adı ya da kod sayılmıyor ve kimseyi kilitlemiyor. Şifre denetimi sırası önce ağlar (bir IPv4 adresi ya da bir IPv6 /48 bloğu), sonra ağın içindeki adresler ve hesaplar arasında adil paylaşılıyor; başka ağdan yapılan yoğun deneme, IPv6 bloğundaki her adresi ayrı kullansa da, bir girişi birkaç saniye geciktiriyor: tek makineden 6.000 eşzamanlı bağlantılı selde 1-5 saniye, 10.000 bağlantıda 9 saniye ölçüldü. Deneme yapan daha çok bağlantı açtıkça süre uzuyor ve o sırada sunucunun bütün yanıtları yavaşlar; böyle bir sel tünel ya da ağ katmanında karşılanır. Deneme aynı anda pek çok ağdan gelip sıra dolarsa fazlası en çok deneme yapan ağdan düşürülüyor; giriş reddedilmiyor, sıraya giriyor, ama beklemesi deneme yapan ağ sayısıyla ve selin bağlantı sayısıyla uzuyor. Bağlantılar 5.000'in altındayken bin ayrı ağ 3.000 bağlantıyla 9-13 saniye ölçüldü. 5.000'i aşan bağlantılar yanıt alıp hemen yeniden geldiği için doğrulama hızı saniyede 85-110'dan 12 dolayına iniyor: 6.000 bağlantıyla 25 ağda yaklaşık 2,5, 100 ağda yaklaşık 8,5, 256 ağda 20-22 saniye ölçüldü; bin ağda giriş sel sürdükçe dönmeyebiliyor. Sel durunca kuyruk saniyede 85-110 hızla eriyor: deneme yapan bağlantılarını kapatırsa giriş 1-2 saniyede, açık tutarsa bin ağda 9-14 saniyede tamamlanıyor. Aynı ağdan yoğun deneme sürerken o ağın girişleri "Sunucu şu an çok yoğun" uyarısı alabiliyor, deneme durunca hemen geçiyor. Bilinen bedel: eski IP sınırı komite kodu taramasını da yavaşlatıyordu; artık tek makineden saniyede birkaç bin kod sorgulanabiliyor (sunucuda 10 komite varsa birinin kodunu bulmak ortalama 6 saat kadar). Kod taraması için önlem 22 Kasım'da kararlaştırıldı, aşağıda (ayrıntı `docs/denetim/giris-siniri-2026-11-21/uygulama.md` ve `duzeltme.md`).

22 Kasım 2026 kararınızla ("önerdiğin gibi yap") haritaya bağlantı sınırı komite ve ağ çiftine bağlandı, böylece başka bir komiteyi açan kimse bu komitenin delegelerini haritadan dışarıda bırakamıyor; aynı ağın bütün komitelerdeki toplamına yalnız sunucunun belleğini korumak için yüksek bir sınır kondu (Docker'da 13.107, Fly'da 8.738 bağlantı; aynı okul ağından 20 komite, her birinde 300 bağlantıyla sığar ve sınır başka ağları etkilemez), ve yeni komitelerin katılım kodu 8 karakter oldu: sunucudaki 10 komite yeni kodluysa birinin kodunu taramayla bulmak ortalama 4-7 saat yerine 5-10 ay sürüyor (süre sunucunun makinesine bağlı; ölçümlerde saniyede 4.300-7.100 sorgu). 22 Kasım öncesi komitelerin 6 karakterli kodu aynen çalışıyor ve onlar için bu süre değişmedi; yeni kod isteyen Kriz Masası komiteyi proje dosyasıyla dışa ve içe aktarabilir (ayrıntı `docs/denetim/kod-soket-2026-11-22/uygulama.md` ve `duzeltme.md`).

22 Kasım 2026 kararınızla hazır birlik kataloğu eklendi (`docs/SPEC-v20.md`). Birlik kataloğu bölümünde sıfırdan
oluşturma ("Kategoriden başlat") her kategoride bugünkü gibi kalıyor; yanına "Hazır katalogdan ekle" geldi. Katalog
1950-2026 arasını, Batı ve Doğu bloklarını, 24 kategorinin hepsini kapsıyor (yaklaşık 950 kayıt); puanlar oyun değeri,
gerçek teknik veri yok, eklenen tür sonradan elle değiştirilebiliyor. Puanlama ölçüsü `docs/katalog/STANDART.md`.

## Teknik sağlık

1. Tarayıcı duman testleri depoya girsin. Her denetimde yeniden yazılan betiklerin çekirdeği (komite aç, taraf ekle, öğe
   koy, delege görür, bülten, çatışma) `tools/` altında isteğe bağlı komut olur. Karar: Python gerektirir, `npm test`
   dışında kalır; önerim evet.
2. Büyük dosyaları bölme. `server/ops.js` 3.286, `shared/combat.js` 2.336, `public/js/main.js` 2.305 satır. Davranış
   değişmeden taşıma; sonraki aşamalarda paralel çalışmayı kolaylaştırır.
3. Firefox, Safari ve gerçek dokunmatik cihaz denemesi. 22 Kasım'da Firefox, WebKit (Safari'nin motoru) ve telefon
   benzetimiyle denendi; deneme takımı üç motorda koşar (`npm run duman -- --tarayici firefox` ya da `webkit`). Gerçek
   bir iPhone ve Android telefonla on dakikalık deneme sizin elinizde; bulduklarınızı düzeltirim.
4. Yazı boyutu tercihi. Arayüz yazısını ve harita etiketlerini kullanıcı başına büyütme.
5. Soket başına olay sıklığı sınırı. Bir soket saniyede binlerce olay yollarsa sunucu bir saniye kadar gecikiyor; veri
   sızmıyor ama oturum takılıyor (Paket 3 incelemesi, R1-4). Aşan soket uyarılır, sürerse bağlantısı kesilir.
6. Büyük seçimde harita paneli. 500 öğe seçiliyken ilgisiz her yama harita panelinin listesini yeniden kuruyor ve harita
   50-85 ms takılıyor. Listeyi yalnız görünen satırlar için kurmak bunu ve büyük komitelerdeki genel yavaşlığı giderir.
7. Teknik sağlıktan kalanlar (21 Kasım 2026, 22 Kasım'da güncellendi). Üst çubuk ve çoklu seçim bitti
   (`docs/SPEC-v19.md`): çarpan 1'de geri sayım açıkken 800 px'te komite adı 147-158 px, telefonda ad üst çubuğun
   ikinci satırında ve tamamı görünüyor; 500 öğe seçiliyken seçili öğe değişince panel yalnız o satırı yeniliyor (panel
   çizimi en çok 1,6 ms). Dosya bölme de bitti (22 Kasım): `shared/combat.js` dört, `public/js/main.js` yedi,
   `public/js/countries.js` dokuz dosyaya davranış değişmeden bölündü; her bölmeyi bağımsız bir doğrulayıcı eski ve yeni
   hâli parça parça karşılaştırarak kabul etti (`docs/denetim/v19-2026-11-22/bolme-*.md`). `simulateBattle` tek bir
   1.526 satırlık işlev olduğu için `combat.js` 1.588 satırda kaldı; onu bölmek ayrı bir tasarım ister.

## Plana bilerek almadıklarım

- Delegenin Kriz Masasına not, istek ya da direktif göndermesi. Kriz komitelerinde yaygın, ama "delege emir veremez"
  kuralınızın tam üstünde duruyor.
- Delegenin birlik yürütmesi, rota çizmesi, genel hareket ya da cephe sistemi.
- Ülke ordusu şablonları. (Hazır birlik değerleri bu listedeydi; 22 Kasım kararıyla isteğe bağlı hazır katalog olarak
  eklendi, yukarıda.)
- Dost ve düşman renklendirmesi.
- Çatışmaları sıraya koyup art arda simüle etme. Kullanıcının kararı (16 Kasım 2026): gerek yok; bu bir oyun
  değil, çatışmalar teker teker simüle edilir.
- Kullanıcı içeriğinin kendiliğinden çevirisi.

Mac ve Linux başlatıcısı bu listedeydi; 22 Kasım kararıyla eklendi (yukarıda "Paket ve sunucu").
