# Nomos Map kılavuzu

[README](../../README.md) · [Ortam değişkenleri](ORTAM-DEGISKENLERI.md) · [Geliştirme](GELISTIRME.md) · [Yayınlama](../YAYIN.md)

## Başlatma

**En kolay yol:** masaüstündeki **Nomos Map** simgesine (ya da proje klasöründeki `Zorby Map Başlat.bat` dosyasına) çift
tıklayın. macOS'ta `Zorby Map Başlat.command` dosyasına çift tıklanır, Linux'ta klasörde açılan bir terminale
`sh "Zorby Map Başlat.sh"` yazılır; üçü de aynı başlatıcıyı (`tools/baslat.mjs`) çalıştırır. Siyah bir pencere açılır
(macOS ve Linux'ta Terminal penceresi), site tarayıcınızda kendiliğinden açılır ve pencerede herkesin girebileceği bir
`https://....trycloudflare.com` adresi yazar (panoya da kopyalanır). Bu adresi delegelere gönderin.

- Pencere açık kaldıkça site çalışır; pencereyi kapatınca site kapanır.
- İnternet adresi her açılışta değişir. Komiteler, haritalar ve şifreler değişmez.
- Site zaten açıksa ikinci bir kopya açılmaz, açık olan gösterilir.
- İnternet adresi açılınca pencerede bir **kurulum anahtarı** da yazar (ilk açılışta üretilir, veri klasöründeki
  `kurulum-anahtari.txt` dosyasında saklanır). Kendi bilgisayarınızdan komite açmak değişmez; anahtar yalnız başka bir
  cihazdan (internet adresi ya da Wi-Fi üzerinden) komite açarken ya da proje dosyası içe aktarırken sorulur. Anahtarı
  delegelere vermeyin. İnternet adresi yoksa kurulum anahtarı da yoktur: site yalnız bu bilgisayarda ve Wi-Fi'da
  açıldıysa aynı Wi-Fi ağındaki herkes anahtarsız komite açabilir.
- İlk açılışta gereken paketler kendiliğinden kurulur. Node.js 22.15 ya da üstü yüklü olmalı (güncel LTS sürümü yeter).
  Başlatıcı sunucuyu açmadan önce Node sürümüne bakar; Node yoksa ya da eskiyse nasıl kurulacağını söyler, Windows'ta
  winget, macOS'ta Homebrew varsa onunla kurmayı önerir. Linux'ta kendisi kurmaz, nodejs.org yolunu yazar. Testler
  (`npm test`) de bu sürümü ister.
- `node_modules` eksik, yarım kopyalanmış ya da eski bir sürümden kalmışsa başlatıcı paketleri `npm ci` ile yeniden
  kurar (internet gerekir). Bugünkü paketlerin hepsi saf JavaScript olduğu için başka bir işletim sisteminden gelen
  `node_modules` da çalışır. `--dry-run` (ör. `node tools/baslat.mjs --dry-run`) hiçbir şey kurmadan ve sunucu açmadan
  ne yapacağını yazar.

**Elle başlatmak isteyenler için:**

```bash
npm install
```

```bash
npm start
```

Sunucu açılınca konsola kendi bilgisayarınız için `http://localhost:3000` ve aynı Wi-Fi'daki delegeler için
`http://192.168.x.x:3000` gibi bir yerel ağ adresi yazar.

## Demo oturumu

Sunucu çalışırken:

```bash
node tools/seed_demo.mjs http://localhost:3000
```

Örnek bir Lübnan krizi kurar: Kriz Masası, iki kabine grubu, dört delege/gözlemci girişi, taraflar ve her biri farklı
taraflara görünen öğeler. Katılım kodunu konsola yazar; kullanıcı adları ve deneme şifreleri `tools/seed_demo.mjs`
dosyasının başında. Gerçek bir komitede bu şifreleri kullanmayın.

Betik yalnız hiç komitesi olmayan bir sunucuya yazar. Komitesi olan bir sunucuya demo eklemek gerçekten istiyorsanız
sona `--zorla` ekleyin.

## Paylaşım paketi

```bash
npm run paketle
```

Uygulamayı başka birine göndermek için `paket/zorby-map-<sürüm>-<tarih>.zip` dosyasını üretir. Harita verisi
(`public/data`) pakete girer; sizin komiteleriniz (`data/`), ham veri (`raw/`),
`node_modules` ve `.git` girmez. Claude ya da başka bir araç gerekmez; Node.js dışında ek bir program da gerekmez. Alan
kişi zip'i bir klasöre açar ve kendi sisteminin başlatıcısını kullanır: Windows'ta `Zorby Map Başlat.bat`, macOS'ta
`Zorby Map Başlat.command` (çift tık), Linux'ta `sh "Zorby Map Başlat.sh"`. Paketler ilk açılışta kurulur. Zip'te
`.command` ve `.sh` çalıştırılabilir izinle yazılır. Zip WhatsApp ya da Mail gibi bir uygulamayla geldiyse macOS imzasız
başlatıcıyı karantinaya alır ve çift tıklayınca "hasar görmüş olduğu için açılamıyor" der (tarayıcıdan inende
"doğrulanamadı" der); dosya bozuk değildir. O
zaman Terminal'de `sh` yazıp bir boşluk bırakılır ve `Zorby Map Başlat.command` dosyası pencereye sürüklenir. Başlatıcı
karantinayı görürse yalnız kendi klasöründeki işareti kaldırmayı sorar; adımlar paketteki `BENİ OKU.txt` dosyasında.

Zip şart değildir: klasörü olduğu gibi (USB bellek, bulut klasörü) göndermek de olur. `node_modules` yoksa, yarımsa ya
da başka bir sürümden kalmışsa başlatıcı onu yeniden kurar. Aynı klasör ya da aynı zip evdeki bilgisayarda da sunucuda
da kullanılır; sunucu yolu için yukarıdaki `docs/YAYIN.md` bağlantısına bakın.

## Kullanım

1. **Komiteyi kur.** Giriş ekranında "Yeni oturum oluştur": komite adı, adınız, kullanıcı adınız ve şifreniz. Ekrana 8
   karakterli bir katılım kodu çıkar (22 Kasım 2026'dan önce açılan komitelerin 6 karakterli kodu aynen çalışır). Kod ve
   adres daha sonra da üst bardaki **Davet et** düğmesinde durur.
2. **Tarafları ekle.** Sol paneldeki **Taraflar** sekmesinde "Taraf ekle"ye basıp adını yazın; rengi, delegelerin
   kullanıcı adı ve şifresi ile ordusu birlikte hazırlanır. Enter ekler ve sıradakine geçer, boş Enter bitirir; sonunda
   giriş kartları tek pencerede çıkar (şifreyi yalnız o sekme bilir, kartları o an kopyalayın ya da yazdırın). Basın ya da
   gözlemci gibi savaşta yer almayan taraf için "Ordusu olsun", Kriz Masasının oynattığı güç için "Delegeler girebilsin"
   kapatılır. Kullanıcı adı, şifre, rol, kabine, yetki ve lejant "Gelişmiş"tedir. Aynı kullanıcı adıyla o tarafın bütün
   delegeleri girer ve varsayılan olarak yalnız görür.
   Renk sorulmaz, kendiliğinden verilir; başka bir ton isteyen için pencerede katlanır "Gelişmiş: renk" satırı vardır.
   Her taraf bir karttır: karta basınca girişleri, ilişkileri, "Birlik koy" ve "Gözüyle bak" açılır. Rengi değiştirmek
   için plakaya basın ya da ayrıntıdaki katlanır "Gelişmiş: renk" satırını açın; ordu, giriş ve o rengi taşıyan ikonlar
   tek adımda boyanır ve Ctrl+Z hepsini birlikte geri alır. Bir tarafa ikinci
   giriş (İstihbarat, Savunma) "Giriş ekle" ile açılır. "Birlik koy" ikonu tarafın renginde ve yalnız o tarafın göreceği
   şekilde koyar.
   Çok taraf varsa ⋯ menüsündeki "Toplu taraf ekle" her satıra bir ad ya da `kullanici_adi:sifre:Görünen ad:kabine`
   satırlarını önizlemeyle ekler; tabloda renk sütunu yoktur, her satır birbirinden ayrı bir ton alır. Tarafları
   "Kabine A", "NATO Üyeleri" gibi kabinelere (grup) koyabilirsiniz; kabinenin rozet rengi de kendiliğinden verilir
   (değiştirmek kabine kartının katlanır "Gelişmiş: renk" satırında).
   Giriş, taraf ya da kabine silinirken pencere oyuncusuz kalacak ülkeyi adıyla söyler; silindikten sonra bildirimdeki "Ülkeyi aç"
   yeni tarafını seçtirir. Aynı adla açılan yeni giriş ülkeye kendiliğinden bağlanmaz.
   Eski komiteler olduğu gibi açılır: giriş ve ordular ayrı kart durur, sekme başında "Eşleştir" önerilir, siz
   onaylamadan hiçbir şey değişmez.
   Yanlış şifre, kullanıcı adı ya da kod denemeleri sayılmaz ve kimseyi kilitlemez. Sunucu şifreleri sırayla denetler;
   sırayı önce ağlar, sonra her ağın içindeki adresler ve hesaplar arasında adil paylaştırır. Ağ bir IPv4 adresi ya da
   bir IPv6 /48 bloğudur: bir ev, okul ya da barındırma hesabına verilen IPv6 bloğunun içindeki binlerce adres tek ağ
   sayılır. Bu yüzden başka bir ağdan yapılan yoğun deneme sizin girişinizi birkaç saniye geciktirir: tek makineden
   6.000 eşzamanlı bağlantıyla yapılan selde 1-5 saniye, 10.000 bağlantıda 9 saniye ölçüldü. Deneme yapan daha çok
   bağlantı açtıkça ya da sunucunun makinesi başka işle meşgulken bu süre uzar; o sırada yalnız giriş değil sunucunun
   bütün yanıtları yavaşlar. Böyle bir sel kodda değil, tünel ya da ağ katmanında karşılanır. Deneme aynı anda pek çok
   ağdan gelip sıra dolsa da sunucu fazlasını en çok deneme yapan ağdan düşürür; sizin girişiniz reddedilmez, sıraya
   girer, ama beklemesi deneme yapan ağ sayısıyla doğrusal uzar. Selin bağlantı sayısı da önemlidir: bağlantılar
   5.000'in altındayken sunucu saniyede 85-110 şifre denetler ve bin ayrı ağ 3.000 bağlantıyla 9-13 saniye ölçüldü.
   5.000'i aşan bağlantılar yanıt alıp hemen yeniden geldiği için hız saniyede 12 dolayına iner. Tek makineden 6.000
   bağlantıyla 25 ağda yaklaşık 2,5, 100 ağda yaklaşık 8,5, 256 ağda 20-22 saniye ölçüldü; bin ağda giriş sel sürdükçe
   dönmeyebilir. Sel durunca kuyruktaki istekler saniyede 85-110 hızla erir: deneme yapan bağlantılarını kapatırsa
   giriş 1-2 saniyede, açık tutarsa bin ağda 9-14 saniyede tamamlanır. Aynı ağdan (aynı okul internetinden) yoğun deneme sürerken o ağdaki
   girişler "Sunucu şu an çok yoğun" uyarısı alabilir ya da gecikebilir: sunucu aynı adresten gelen istekleri
   birbirinden ayıramaz. Deneme durduğu an girilir, bekletme süresi yoktur. Yoğun denemeler sunucu konsoluna yalnız
   bilgi amaçlı satır olarak düşer (bir hesaba 10 dakikada 50, bir komiteye 200, bütün sunucuya 1.000 yanlış deneme ya
   da yoğunluk yanıtı).
3. **Haritayı hazırla.** Komite boş başlar. Harita ilk açılışta gördüğünüz ülke ve birlikleri içine alır; siz gezdirdikten sonra son yeriniz hatırlanır. **Harita** sekmesinde "Katman" düğmesiyle katmanlarınızı açın (katman yokken
   haritaya bir şey koyarsanız ilk katman kendiliğinden açılır). Araçlar haritanın üstündeki yüzen çubukta: Seç, İşaret,
   Alan, Çizgi, Cephe oku, Menzil, Metin, Ölç ve **Sınırlar** menüsü.
4. **Ülkeler ve sınırlar.** Bir ülkeye tıklayınca adını, rengini ve açıklamasını değiştirebilirsiniz. Sınır değiştirmenin
   en hızlı yolu **Toprak aktar**: toprak verecek ülkeyi seçin, aktarılacak bölgenin çevresini kabaca çizin ve toprağın
   hangi ülkeye ya da yeni ülkeye geçeceğini seçin. Yalnız seçtiğiniz ülkenin çizim içinde kalan kısmı el değiştirir;
   çizim komşu ülkelere ya da denize taşsa da onlara dokunulmaz. "Sınırı düzenle" yalnız ekranda görünen kısmın noktalarını açar, böylece Rusya gibi
   büyük ülkelerde de akıcı çalışır. "Böl", "Birleştir", "İl aktar" ve "Yeni ülke kur" da aynı menüde. Ülke değişiklikleri önce yalnız Kriz Masasına
   görünür; sağ paneldeki "Herkese yayınla" ile açılır. Birleştirme penceresindeki "Ülke durumu da katılsın" kutusu açık
   gelir: nüfus, GSYİH, kasa, borç, dış ticaret ve aylık gelir gider kurla çevrilip toplanır, borç kalemleri ve tesisler
   kalan ülkeye geçer, oranlar kalan ülkeninki kalır. Süren bir olay iki ülkeden yalnız birine dokunuyorsa toplam yine yerinde kalır: olayın etkisi
   kendi payı kadar sürer, olay bitince kalkar. Birleşme yayın bekliyorsa ülke durumları da yayınla katılır.
5. **Kimler görebilir?** Yeni eklenen her öğe eklendiği katmanın görünürlüğünü alır: katman herkese açıksa öğe de açık
   başlar. Bir öğeye tıklayınca sağ paneldeki **Kimler görebilir?** listesinden değiştirebilirsiniz (Katman gibi, Herkes,
   Sadece Kriz Masası, Seçili taraflar). Sol panelde öğeleri sürükleyip başka bir katmanın üstüne bırakarak taşıyabilirsiniz;
   taşınan öğe yeni katmanın görünürlüğünü alır. Katmanın ⋯ menüsündeki "Kimler görebilir?" ile bütün katmanı tek seferde
   açıp kapatabilirsiniz.
   **Katman içinde sıra.** Harita panelinde bir katmanın öğeleri eklenme sırasıyla başlar; Kriz Masası bu sırayı
   değiştirebilir. Bir satırı aynı katmandaki başka bir satırın üstüne sürükleyin: farenin satırın üst yarısında ya da alt
   yarısında olmasına göre satırın üstünde ya da altında ince bir çizgi çıkar, bırakınca öğe oraya gelir. Ctrl ile
   seçilmiş birkaç satır kendi aralarındaki sırayla birlikte taşınır. Başka bir katmanın satırlarına bırakmak öğeyi o
   katmana o konumda taşır; katman başlığına ya da bloğun boş yerine bırakmak katmanın sonuna taşır. Liste uzunsa
   sürüklerken kenara gelince kendiliğinden kayar. Sürüklemeden de olur: satırın ⋯ düğmesi, sağ tık ya da dokunmatikte
   uzun basma "Yukarı taşı",
   "Aşağı taşı", "En üste" ve "En alta"yı açar; odaktaki satırda **Alt+↑** ve **Alt+↓** bir adım taşır. Arama kutusu
   doluyken ve kilitli katmanda sıralama kapalıdır (menüde nedeni yazar). Her sıralama tek adımdır, **Ctrl+Z** geri alır.
   Sıra yalnız paneldeki listeyi değiştirir: haritada hangi öğenin hangisinin üstünde çizildiği aynı kalır. Delegeler
   yalnız gördükleri öğeleri aynı sırayla görür; kendileri sıralayamaz. Satırın solundaki ⋮⋮ tutamağı sürüklenebildiğini
   gösterir; telefonda ve tablette satırı tutamağından sürükleyin (satırın geri kalanı listeyi kaydırır), tutamağa kısa
   dokunuş satırın menüsünü açar. Katmana bağlı ülke ve il satırları katmanın başında ad sırasıyla durur, sıralanmaz;
   başka bir katmana sürüklenebilir.
   **Katmanların sırası.** Yeni katman listenin en altına gelir. Katmanı başlığından (ya da başlığın solundaki ⋮⋮
   tutamağından) tutup yukarı ya da aşağı sürükleyin: bırakacağınız yerde iki katman arasında ince bir çizgi çıkar,
   imlecin üstünde katmanın adı görünür. Açık ve uzun bir katmanın satırları üzerindeyken imleç o katmanın üst
   yarısındaysa katman onun üstüne, alt yarısındaysa altına gider; çizgi ekranın dışında kalırsa panelin kenarında "↑
   Üstüne: ..." ya da "↓ Altına: ..." işareti çıkar. Liste uzunsa kenara gelince kendiliğinden kayar; **Esc** vazgeçer.
   Telefonda ve tablette tutamaktan sürükleyin ya da tutamağa dokunun: katmanın menüsü açılır. Katmanın ⋯ menüsünde
   "Yukarı taşı", "Aşağı taşı", "En üste taşı" ve "En alta taşı" vardır. Katmanın başlığına tıklayın (ya da başlıktaki
   bir düğmeye): **Alt+↑** ve **Alt+↓** katmanı bir adım taşır, taşınan katman panelde görünür kalır. Her taşıma tek
   adımdır, **Ctrl+Z** geri alır. Katman sırası haritayı da etkiler: üst üste binen alan, çember, çizgi ve oklardan
   listede üstteki katmanınki üstte çizilir.
   İşaretler ve birlik simgeleri katman sırasından etkilenmez. (Google My Maps'te katman sırası çizimi değiştirmez;
   burada değiştirir.) Delegeler katmanları Kriz Masasının sırasıyla görür, kendileri sıralayamaz.
6. **Bir tarafın gözünden bak.** Üst bardaki **Gözüyle bak** menüsü haritayı seçtiğiniz tarafın (delege ya da gözlemci)
   ekranındaki haliyle gösterir. Bu kipte harita salt okunurdur ve sol panelde yalnız o tarafın göreceği iki sekme kalır:
   Harita ve Gelişmeler. Taraflar, Savaş ve Geçmiş sekmeleri kipten çıkınca geri gelir.
7. **Delegeler katılır.** Giriş ekranında "Oturuma katıl": kod, kullanıcı adı, şifre. Değişiklikler herkesin ekranına
   anında düşer. Bir delegeye öğe taşıma izni vermek için öğenin "Diğer ayarlar" bölümündeki "Bu öğeyi düzenleyebilir"
   listesini kullanın. "Öğe ekleyebilir" izni verilen delegeler haritaya kendi notlarını koyabilir; bunları yalnız kendileri
   ve Kriz Masası görür. Delegeye renk ya da taraf sorulmaz: koyduğu ikon, alan, çizgi ve ok kendi tarafının rengindedir.
   Hesap menüsündeki "Ben kimim" penceresinde "Tarafınızın eklediği öğeler" satırı, aynı girişle giren bütün delegelerin
   eklediklerini sayar.
   Bir komitede en çok 20.000 öğe olur; nokta ve metin için de birer üst sınır vardır. Delegeler bu sınırların %90'ında
   durur (öğede 18.000) ve "Komite neredeyse dolu; yeni öğe için Kriz Masasına başvurun" uyarısını alır. Kalan pay yalnız
   Kriz Masasınındır: tek bir delege komiteyi kilitleyemez. Bu bir taraf kotası değildir, taraf başına sınır yoktur.

Üst bardaki güneş/ay düğmesi açık ve koyu tema arasında, **TR | EN** düğmesi sitenin dili arasında geçiş yapar. Dil yalnız
sitenin kendi yazılarını değiştirir; başlık ve açıklamaları komite hangi dildeyse o dilde yazarsınız.

Hesap menüsündeki "Yazı boyutu…" arayüz yazısını ve harita etiketlerini Normal, Büyük ve Daha büyük olarak ayrı ayrı
büyütür. Tercih yalnız o tarayıcıda saklanır; başkalarının ekranı değişmez, sunucuya bir şey gitmez. Sunum kipinde
etiketleri sunum ölçeği belirler, yazdırılan sayfa her zaman normal boyuttadır.

### Sağ tık ve kısayollar

Haritada sağ tıklayınca (dokunmatik ekranda uzun basınca) tıkladığınız yere göre bir menü açılır. Boş haritada
"Buraya işaret ekle", metin, menzil çemberi, çizim, yapıştır ve koordinatları kopyala; bir öğede kopyala, kes, çoğalt,
katmana taşı, kimler görebilir, durum ve sil; bir ülkede yeniden adlandır, renk, Toprak aktar, sınırı düzenle, böl,
birleştir. Delegeler yalnız izinli seçenekleri görür.

Seçili öğe **Ctrl+C** ile kopyalanır, **Ctrl+X** ile kesilir, **Ctrl+V** ile farenin olduğu yere yapıştırılır
(başka bir sekmedeki komiteye de). Yapıştırılan öğe katmanının görünürlüğünü alır. **Ctrl+D** çoğaltır, **Delete** siler.
Harita panelinde Kriz Masası odaktaki öğe satırını **Alt+↑** ve **Alt+↓** ile katman içinde bir sıra yukarı ya da aşağı
taşır; satırın ⋯ düğmesi ve sağ tık "Yukarı taşı", "Aşağı taşı", "En üste" ve "En alta"yı açar. Katman başlığına
tıklandıktan sonra (ya da başlıktaki bir düğme odaktayken) **Alt+↑** ve **Alt+↓** katmanın kendisini taşır.

Kriz Masası Seç aracındayken öğelere **Shift+tık** ile birden çok öğe seçer (aynı öğeye yeniden Shift+tık seçimden
çıkarır); dokunmatikte uzun basma menüsündeki "Seçime ekle" ve Harita panelinde satırlarda Ctrl+tık ya da Ctrl+Enter de
aynı işi görür. Sağdaki seçim panelinden görünürlük, durum, taraf ve katman toplu değişir; Kaydır düğmeleri
grubu birlikte taşır, **Delete** onay sorup hepsini siler, **Esc** seçimi temizler. Kilitli katmandaki öğe ve ülkeler
seçime girmez; delegeler tekli seçimle çalışır. Seçili bir öğe değişince panel yalnız o öğenin satırını yeniler; 500 öğe
seçiliyken Kaydır'a basınca liste ve odak yerinde kalır.

Seç aracında Shift ile boş haritadan ya da bir ülkenin üstünden sürükleyerek kutu içine tamamen giren öğeleri seçime
ekleyebilirsiniz. Seçili öğelerden birini Shift'siz sürüklemek hepsini birlikte taşır; Esc ya da fare tekerleği taşımayı
iptal eder, Ctrl+Z tek adımda geri alır. Çoklu seçimde **Ctrl+D** ve paneldeki "Çoğalt" bütün seçimi tek adımda
çoğaltır. Kriz Masasının çok öğeli yapıştırması da tek adımdır; bir seferde en çok 500 öğe yapıştırılır. Telefonda
paneldeki "Çoklu seç" (Q) açıkken bir öğeye dokunmak onu seçime ekler ya da seçimden çıkarır.

### Bölme, birleştirme ve komutanlıklar

Bu işleri yalnız Kriz Masası yapar; her biri tek adımda geri alınır (Ctrl+Z).

**Birliği böl** (D ya da Özellikler'deki düğme): 10.000'lik bir tümeni 10 alaya ya da 300'lük takımlara ayırmak için
pencerenin üstündeki hazır boyutlara (Kolordu, Tümen, Tugay, Alay, Tabur, Takım; düzenlenebilir), "[n] eşit parça" ya
da "Parça başına [n]" kutusuna basın. Tabloda her satır bir parça grubudur: adet, ad kalıbı ("{ad} {n}"), nasıl
bölüneceği (Eşit pay, Yüzde, Sayı) ve rozet. "Birini ayır" bir satırdan tek parçayı ayırır; sayısını ya da yüzdesini
ayrıca yazarsınız. Alttaki satır toplamı gösterir ("Toplam 10.000 = 10.000"). Birlik türleri parçalara oranla dağılır,
toplam hiç değişmez. Ana ikon varsayılan olarak komutanlık olur ve parçalar ona bağlanır; isterseniz kalanla birlik
olarak kalır ya da ilk parçanın yerini alır. Bir bölmede en çok 200 parça olur. Parçalar ana ikonun çevresine, var olan
ikonlardan ve birbirinden en az seçtiğiniz aralık kadar uzağa konur. Yandaki bir birliğe ya da başka bir bölmenin
parçalarına doğru yayılmaz, boş yer varsa o kümenin içine girmez; parçalar dışa kayarsa ya da yer yetmezse pencere bunu
söyler. Bölüp sonra geri birleştirirseniz birlik türleri eski sırasıyla döner.

**Birlikleri birleştir** (J): iki ya da daha çok birlik seçin. Pencere kalacak ikonu, adı, toplamı ve kimin göreceğini
sorar. Yalnız aynı tarafın birlikleri birleşir.

**Komutanlık (HQ)** istediğiniz kadar konur ve seviyesi seçilir: Ordular grubu, Ordu, Kolordu, Tümen, Tugay, Alay,
Tabur, Bölük, Takım ya da kendi yazdığınız bir ad. Seçili birliklerden kurmak için Shift+K (adı seviyeye göre önerilir,
örneğin "1. Ordu Komutanlığı"). Boş bir yere koymak için Harita panelindeki **Komutanlıklar** bölümünde "Koy" ya da
sağ tık. Birliği ya da alt komutanlığı bağlamak için K. Başka tarafın birliği bağlanmaz; pencere bunu yazar.
Komutanlıklar bölümü her tarafın ağacını gösterir. Bir komutanlığa çift tıklamak ya da onu seçip H'ye basmak bütün
bağlı birlikleri alt kademeleriyle birlikte seçer. Y bağ çizgilerini açıp kapatır.

**Toplu saldırı ve cephe savaşı:** birlikleri ya da bir komutanlığı seçip F'ye basın ve düşman ikonuna tıklayın
(ya da "Listeden seç"). Çatışma penceresinin en üstündeki "Çatışmanın boyu" seçimi masanındır: **Küçük** (yalnız
seçilenler; varsayılan), **Komutanlıkla saldırı** (seçili komutanlığın bütün birlikleri) ve **Cephe savaşı** (hedef de
bir komutanlığa bağlıysa iki komutanlığın bütün birlikleri). Birlikleri tek tek ya da komutanlık başlığıyla çıkarıp
ekleyebilirsiniz. Bir yanda en çok 120 birlik olur. Rapor başlığı iki komutanlığın adını yazar.

**Delegeler** kendi taraflarının ağacını Kriz Masası gibi ama salt okunur görür: seviye, bağlı birlikler ve görebildikleri
toplam güç. Bunun için komutanlık ikonu o tarafa görünür olmalıdır ("Kimler görebilir?"). Düşmanın komutanlık bağı ve
seviyesi delegeye hiç gitmez; ikonu görse bile. Delege bölemez, bağlayamaz, saldıramaz.

**Kısayollar:** "?" bütün listeyi aranabilir biçimde açar. Sık kullanılanlar: D böl, J birleştir, K bağla, Shift+K
komutanlık kur, H komutanlığın birliklerini seç, F saldır, U uzaktan vur, Q çoklu seç, O seçime odaklan, N ve Shift+N
sonraki ve önceki birlik, E son çatışma raporu, Ctrl+A ekrandaki birlikler, / ara, 0 açılış görünümü, + ve - yakınlaş,
oklar seçimi kaydırır (Ctrl+ok haritayı gezdirir). Ctrl+1..9 seçimi gruba atar, Ctrl+Shift+1..9 gruba ekler, 1..9
grubu geri çağırır; Alt+1..5 sol paneldeki sekmeleri açar.

### Geri al ve ileri al

Kriz Masası son hamlelerini geri alabilir. Üst bardaki sola dönük ok ya da **Ctrl+Z** (Mac'te ⌘Z) bir adım geri alır;
sağa dönük ok, **Ctrl+Y** ya da **Ctrl+Shift+Z** ileri alır. Okun üstünde durunca hangi hamlenin geri alınacağı yazar.
Telefonda üst barda yalnız geri al oku durur, ileri al kullanıcı menüsündedir. Delegeler ve gözlemciler geri alamaz.

Her tarayıcı sekmesinin kendi sırası vardır. Başka bir sekmede ya da başka bir Kriz Masası hesabıyla yapılan hamle sizin
Ctrl+Z'nizle geri alınmaz. Geri alınan değişiklik herkesin ekranına düşer. Bu arada biri aynı alanı değiştirdiyse o kısım
olduğu gibi kalır ve bildirim bunu söyler. Başka bir alanı değiştirdiyse engel olmaz: siz tarafın adını geri alırsınız, öteki masanın
aldığı esirler yerinde durur. Geçmiş belleğin sınırına dayanırsa en çok yer tutan sekmenin en eski adımı düşer: bir
masanın uzun tarih ilerletmesi öteki masanın küçük adımlarını silmez. Geri alma, o ana kadar görmeyen bir tarafa bir şey açacaksa da (arada katman
herkese açıldı, taraf bir gruba eklendi, katman gizliyken içine öğe kondu) dokunulmaz. Tarafın rengi bunun
dışındadır: renk geri alınınca o tarafın renginde duran her şey, arada çizilen ve boyanan dahil, tarafla birlikte döner. Çizilirken
ya da geri alınırken başka bir taraf da aynı rengi taşıyorsa yalnız o değişiklikte boyananlar döner; sonradan çizilenin hangi tarafa ait olduğu belli
olmadığından ona dokunulmaz (ikonlar kendi tarafını izler). İki masa renk değişikliklerini hangi sırayla geri alırsa alsın baştaki renkler gelir;
hepsi yinelenince de geri almadan önceki hal. "Sonuçları haritaya uygula" ya bütün olarak geri alınır ya hiç.

Geri alınmayanlar: girişler ve gruplar (şifreler dahil), bültenler ve görselleri, kayıt noktası almak, simülasyon ve
tarama. Tek istisna: tarafın adı ya da rengi geri alınınca girişlerin o hamleyle değişen adı ve rengi de döner; arada giriş
ayarlarından değiştirdiğiniz ya da hamleden sonra eklediğiniz giriş olduğu gibi kalır ve bildirim bunu söyler. Kayıt
noktasına ya da otomatik yedeğe dönüş Ctrl+Z ile geri alınamaz ve geri alma geçmişini siler. Sekme başına en çok 100
adım tutulur; her tarih ilerletme ayrı adımdır; çok büyük bir hamle (dev bir içe aktarma gibi) sıraya girmez ve bu söylenir. Bir metin kutusunun içindeyken
Ctrl+Z yalnız o kutudaki yazıyı geri alır. Ülke durumu ve Excel'den alma pencereleri açıkken Ctrl+Z ve Ctrl+Y çalışır;
öteki pencerelerde önce pencereyi kapatın. Alan, çizgi, ok, bölme çizgisi, toprak aktarma ve ölçüm yarım dururken **Ctrl+Z** ya da
**Backspace** yalnız son konan noktayı geri alır, sınır düzenlerken son düğüm hareketini; haritadaki kayda dokunmaz. Nokta kalmayınca araç açık kalır.

Geri alma geçmişi komiteyle birlikte kaydedilir (veri klasöründe `history/<komite>.json`): sunucu kapanıp açılınca,
komite arşivden geri gelince ya da sayfayı yenileyince Ctrl+Z kaldığı yerden çalışır. Tarayıcı da kapandıysa aynı Kriz
Masası hesabıyla açılan ilk sekme sırayı devralır; başka bir Kriz Masası hesabı devralmaz. Diske komite başına en çok
4 MB yazılır (ülkelerin ve birliklerin yalnız değişen alanları saklanır; 215 ülke ve 2.000 birlikte bir aylık adım yaklaşık 150 KB), sığmazsa Kriz Masası bir kez uyarılır. Sıraya girip dosyaya sığmayan büyük bir hamle sunucu açık kaldıkça geri alınabilir, ama sunucu yeniden
açılınca o hamle ve öncesi sırada olmaz. Proje dosyası, otomatik yedek, komite kopyası ve şablon geri alma geçmişini
taşımaz. Geçmiş dosyası yalnız sunucuda durur, delegelere hiçbir yoldan gitmez.

### Renkler

Renk tarafın kimliğidir: rengi değil tarafı seçersiniz, renk taraftan gelir. Tarafın rengi tek yerde, Taraflar
sekmesindeki kartının katlanır "Gelişmiş: renk" satırında (plakaya basmak onu açar) değişir; o tarafa bağlı ikonlar
kendiliğinden boyanır. Yeni tarafa ve yeni Kriz Masası
hesabına, toplu eklenen her satıra ve yeni kabineye renk kendiliğinden verilir: 22 ayırt edilebilir tondan (renk körlüğünde de ayrılan açık ve koyu çiftler) en az
kullanılanı, tonlar bitince var olanlara en uzak olanı. Tarafsız gri hiçbir zaman önerilmez; eski komitelerin renkleri
değişmez. Tonlardan biri olmayan taraf rengi ("Başka renk…") her yerde "Özel renk" diye yazar, renk kodu yazılmaz. Renk dost, düşman ya da başka
bir ilişki anlamı taşımaz. (Taraflar arasındaki ilişkiler Savaş sekmesindeki **Taraflar ve ilişkileri** bölümünde tutulur ve haritanın rengini etkilemez.)
Taraf rengini gören, ikonun kime ait olduğunu anlar; sahibi belli olmasın istenen ikonu "Tarafsız" koyun. Bir tarafı
lejanta koymak için kartının ⋯ menüsündeki "Lejantta göster" tarafın adını ve rengini herkesin lejantına yazar (kapalı
gelir).

Çizgi, ok ve alanda sağ paneldeki **Taraf** çipleri öğeyi tarafın rengine boyar; öğe tarafa bağlanmaz, savaş ve birlik
hesabına girmez. "Tarafsız" nötr gridir. Kriz Masasının yeni çizdiği çizgi, ok ve alan son seçtiği tarafın renginde
başlar. Delege bir şey seçmez: çizdiği kendi renginde kalır. Lejant yalnız tarafları gösterir.

Ülke ve il panelinde de renk değil taraf sorulur: "Ad ve görünüm" kartında **Taraf** çipleri ülkeyi ya da ili tarafın
rengine boyar (taraf ülkeye bağlanmaz), "Tarafsız" boyayı kaldırır. Metin etiketinin yazı rengi katlanır "Gelişmiş: yazı
rengi" satırındadır; yeni metin bugünkü gibi açık renk yazı ve koyu haleyle başlar.

Lejantta bir tarafın satırına basınca harita o tarafın öğelerine gider. Kriz Masasında bunlar tarafa bağlı ikonlar,
tarafın rengine boyanmış ok, çizgi ve alanlar ve taraf çipiyle boyanmış ülke ve illerdir. Delege ve gözlemci tarafların ordu bilgisini görmez; onlarda satır,
haritada zaten gördükleri, rengi tarafın rengiyle aynı, düz (desensiz, özel renk verilmemiş) ikon, ok, çizgi ve alanları
bulur; taraf çipiyle boyanmış ülke ve iller de gelir. "Görünür öğesi yok" yalnız böyle bir öğe gerçekten yoksa yazar.

Delege panelde renk adı okumaz. Kendi tarafının birliğinde tarafının adı "(siz)" ile yazar. Başka bir ikonda taraf adı yalnız o taraf
lejantta açıksa ve ikon onun rengindeyse yazar; lejantta olmayan tarafın ikonunda yalnız renk durur.

**Gelişmiş: özel renk.** Taraf dışında bir renk gerekirse ikon seçicide ve sağ panelde katlanır "Gelişmiş: özel renk"
satırı açılır. Özel renk verilen ikon tarafın rengini artık izlemez. Aynı ülkenin iki farklı grubunu ayırmak için burada
ikinci bir renk ve desen seçebilirsiniz: ikonlarda ikiye bölünmüş, şeritli, halkalı; bölgelerde taralı, kafes, noktalı.
Arayüzde renk etiketi yoktur; renk taraftan gelir. Eski komitelerde bir renk etiketine bağlı öğeler haritada ve KML'de
aynı renkte çizilmeye devam eder.

### Nasıl yapılır?

Hesap menüsündeki Yardım > "Nasıl yapılır?" işleri üç adımlık kısa kartlarla anlatır: Kriz Masasında ülkeleri kurma, taraf ekleme,
birlik koyma, toprak verme ve yeni ülke kurma, çatışma, haber, tarihi ilerletme, anlaşma, katmanları sıralama, kaydetme ve geri alma; delegede ülkesi, öteki ülkeler, haberler ve harita.
"Göster" ilgili yeri açar ya da düğmeyi işaretler, hiçbir şeyi değiştirmez. Delegenin ilk girişte gördüğü "Ben kimim" penceresinde
"Ülkem" ve "Dünya" düğmeleri vardır; görünen bir şey yoksa sıfır yazmaz. "Ülke" satırı oynadığı ülkeyi yazar; bir ülkeye bağlı
değilse bunu ve kasayı neden göremediğini söyler.

### İkonlar

İkon seçici Google My Maps'in ikon setini aynı görünüşle sunar: yedi kategoride 399 ikon ve My Maps'in eski setindeki 763
ikon. Bunlara ek olarak Zorby'ye özel 100'ü aşkın askerî ve siyasi sembol var: zırhlı birlik, piyade, topçu, füze rampası,
İHA, denizaltı, uçak gemisi, büyükelçilik, darbe, suikast, mülteci kampı, siber saldırı ve benzerleri. Her ikona taraf (rengi taraftan gelir),
kap şekli, boyut, birlik büyüklüğü (Tabur, Tugay, Tümen, Kolordu...) ve karargâh işareti verilebilir.

**İkon koyarken taraf.** İşaret aracıyla ikon seçici açılınca alt çubuğun ilk satırı **Taraf**tır: ordusu olan
tarafların çipleri (rozet ve ad, tarafın renginde). En başta "Tarafsız", ardından son seçtiğiniz en çok üç taraf, sonra
öteki taraflar gelir. Sekizden çok taraf varsa çiplerin üstünde "Taraf ara" kutusu çıkar: yazdıkça süzer, Enter ilk
eşleşen tarafı seçer, Esc aramayı temizler. Klavyede çip grubu tek Tab durağıdır; ok tuşları, Home ve End çipler
arasında gezer, Boşluk ya da Enter seçer. Telefonda çipler ve arama kutusu en az 44 piksel yüksekliktedir. Rengi değil
tarafı seçersiniz; hiçbir düğmede
renk kodu yazmaz. Tarafla konan ikon tarafın rengini alır ve taraf rengi değişince kendiliğinden boyanır. Panelindeki Taraf
çipi o tarafı gösteren ok, çizgi, alan, daire, il ve ülkeler de öyle; özel renk verilmiş, desenli ya da iki renkli olan kalır. Tarafsız ikon
nötr gridir. Taraf ikonu gizlemez: kimin göreceği yine katmandan gelir. Taraf çiplerinin altındaki "Kimler görebilir?" satırı bu
tarafın ikonu görüp görmeyeceğini yazar, "Yalnız bu taraf görsün" tek tıkla değiştirir (bu sekmede o taraf için hatırlanır). Önceden
konmuş birlikleri birlikte seçip "Kimler görebilir?" menüsünden "Kendi tarafı görsün" demek her birini yalnız kendi tarafına açar.
Taraflar sekmesindeki "Birlik koy" ise seçiciyi o
taraf seçili açar ve ikonu yalnız o tarafın göreceği şekilde koyar. Seçici son seçilen tarafı bu tarayıcıda hatırlar;
taraf silindiyse "Tarafsız" gelir. Shift+tık son ikonu son tarafla doğrudan koyar. Ordusu olmayan taraflar (basın,
gözlemci) listede çıkmaz; hiç ordulu taraf yoksa yalnız "Tarafsız" ve "Taraf ekle…" (Taraflar penceresini açar) görünür.

Savaş birliği olan bir ikonda (piyade, tank, uçak, gemi) tarafın altında **Birlik** ve **Kaç tane?** satırları çıkar;
bina ve not ikonlarında çıkmaz. Bu tarafın aynı türden son birliği ya da komitede başka tarafa ait olmayan ilk uygun tür seçili
gelir; başka bir tarafın kullandığı ya da başka bir ülkenin yapımı tür listede durur ama seçili gelmez. Yanında katalogdan öneriler
görünür (oyun tarihi varsa o yıl hizmette olanlar), tarafın ülkesinin ürettikleri öndedir; "Katalogdan seç…" hepsini
açar, seçim sizindir. Sayı için türe uygun dört düğme vardır, başka bir sayı ikonun panelinden yazılır. İkon, birlik türü
ve birlik tek işlemle konur ve tek Ctrl+Z ile birlikte kalkar. "Birliksiz" yalnız ikonu koyar ve sonraki ikonlarda da
seçili gelir. Son seçim bu sekmede hatırlanır: haritaya sağ tıklayıp (telefonda basılı tutup) "Aynısını koy" ya da
Shift+tık aynı birliği pencere açmadan koyar.
Tarafı olan birlik ikonu "Türkiye Tank 1" gibi numaralı bir adla doğar; adı siz yazarsanız ona dokunulmaz. Numarayı Kriz
Masası ve o tarafın kendi girişleri görür ("Tank 1"). Öteki taraflar yalnız ikonun adını ("Zırhlı / Tank") okur; ordunun adını
öğrenemez, numaradan kaç birlik olduğunu sayamaz.
Kendi tarafının da göremediği bir birliğin numarası yalnız Kriz Masasındadır.
Delegeye bu satırlar gösterilmez: delegenin ikonu kendi tarafının rengindedir. Delegenin ikonu tarafa bağlanmadığı için
tarafın rengi sonradan değişirse boyanmaz.

Haritadaki bir ikonun tarafı sağ panelde "Ad ve görünüm" kartının Görünüm satırının altındaki taraf çiplerinden değişir
(sade işarette de); bağlı birlikleri olan komutanlıkta önce ne olacağı sorulur. Birlikler bölümünde taraf yalnız yazı
olarak görünür. Alan, çizgi, ok ve menzilde panelde renk yerine taraf çipleri durur: seçilen tarafın rengi şekle
kopyalanır, tarafın rengi sonradan değişirse şekil boyanmaz. Kriz Masası çoklu seçimde "Taraf" düğmesiyle seçili
ikonların tarafını tek adımda değiştirir (renk taraftan gelir, Ctrl+Z tek adımda geri alır). Menüdeki sıra çiplerle
aynıdır: "Tarafsız", son seçtiğiniz en çok üç taraf, sonra ötekiler. Seçimdeki ok, çizgi, alan ve
menzil de tarafın rengini alır (tarafa bağlanmaz, metin atlanır); "Tarafsız" yalnız bir tarafın renginde olan şekli griye
boyar, özel renkli şekil olduğu gibi kalır.
Bağlı birlikleri olan komutanlık ve bir komutanlığa bağlı birlik bu toplu yolda atlanır; sayısı menüde "(2 atlanır)" gibi
yazar, onları panelden tek tek değiştirin.

**Karargâh işareti yalnız görünüştür.** İkon seçicideki ya da sağ paneldeki "Karargâh" kutusu simgenin sol üstüne bir bayrak
(direk ve flama) koyar; birlik büyüklüğü rozeti bayrağın sağında durur, haritada kalabalıkta rozet bir köşeye kaçsa da
bayrağı örtmez. Savaş simülasyonu, komutanlık ağacı ve bölme penceresi bu kutuya bakmaz: bir birliğin savaşta ve
komutanlıkta karargâh sayılması için birlik türü "Karargâh / komuta" seçilir. Kutunun yanında "Yalnız görünüş" yazar;
üstüne gelince bu açıklama çıkar. Sağ paneldeki "?" düğmesi aynı açıklamayı kutunun altında açar (dokunmatik
ekranda da).

My Maps sembolleri ilk kullanıldığında Google'dan alınıp sunucuda saklanır. Kriz sırasında internet kesilebilecekse
önceden hesap menüsündeki "Öteki dosya işlemleri" altında "Tüm ikonları çevrimdışı indir"i çalıştırın.

### Google My Maps'ten taşıma

My Maps'te haritanızı açın, menüden "KML/KMZ'ye aktar"ı seçin ve "KML dosyası olarak dışa aktar" kutusunu işaretleyin.
Nomos Map'te hesap menüsünde "Öteki dosya işlemleri" altından "KML / GeoJSON içe aktar". Klasörler katman olur; ikonlar kodu ve rengiyle birebir gelir.
Başlıktaki `[DESTROYED]`, `[Disorganized]` gibi etiketler ve yalnız `???` yazan açıklamalar durum alanına çevrilir.
Zorby'den dışa aktarılan KML tekrar My Maps'e yüklenebilir. 180. meridyeni aşan çizgi ve alanlar (Pasifik) dosyaya -180 ile 180 arası
boylamla, bölünmeden yazılır; geri alınca aynı yere gelir.

### Altlık haritalar

Varsayılan altlık "Siyasi (koyu)" ya da "Siyasi (açık)": içinde hiçbir ülke adı ve sınırı olmayan sade bir kabartma
harita. Ülke adlarını ve sınırlarını uygulama kendisi, komitedeki güncel duruma göre çizer: bir ülkenin adı değişince
yeni ad görünür, ilhak edilen ülkenin adı ve eski sınırı kaybolur. Altlık seçici haritanın sağ üst köşesindedir. Diğerleri:
OSM (bina ve kapı numarasına kadar), Esri cadde
haritası, uydu + yol + yer adları, topoğrafik haritalar, koyu "komuta merkezi" görünümü ve sınır çizgisi olmayan
altlıklar. CartoDB Dark Matter artık anahtarsız döşeme vermediği için koyu görünümde Esri Dark Gray kullanılıyor.
Yerleşim yeri adları ayrı bir katmanda, seçili dilde gösterilir. Haritanın kaynak yazısı ölçeğin üstüne binecek kadar uzunsa küçük bir
© düğmesine iner; dokununca açılır.

**Çevrimdışı sade altlık.** Altlık menüsündeki "Çevrimdışı sade (koyu)" ve "Çevrimdışı sade (açık)" internet istemez:
yalnız kara ve deniz çizilir, ülke sınırları, adlar ve yerleşim adları yerinde kalır. Harita döşemeleri yüklenemezse
(salonda internet yok ya da kesildi) harita kendiliğinden bu altlığa geçer ve bir kez bildirir; bildirimdeki "Yeniden
dene" tercih ettiğiniz altlığı yeniden dener. Geçiş geçicidir: tercihiniz değişmez, sayfa yenilenince tercih edilen
altlık yeniden denenir. Kriz Masası salonun zayıf internetini korumak için çevrimdışı altlığı "Oturum varsayılanı yap"
ile herkesin varsayılanı yapabilir.

### İl ve vilayet sınırları

Kriz Masası bir ülkeyi seçip sağ paneldeki "İl sınırları" satırından Kapalı, Yalnız Kriz Masası ya da Herkes seçer;
istediği kadar ülkede açabilir. Açılan ülkenin illeri haritada ince kesikli çizgiyle görünür. İl ülke gibi tıklanır,
seçilir, adlandırılır, boyanır (dolgu ve kontur), etiketlenir ve gizlenir; aynı panel, aynı "Kimler görebilir?", aynı
"Herkese yayınla" ve aynı Geri al kullanılır. İl değişikliği ülke değişikliği gibi görünürlük alır: delege yalnız
kendisine açık değişikliği görür, değişikliği görmeyen delege ili orijinal hâliyle görür. Boyanmış il, ülkenin il
sınırları kapatılsa da haritada kalır. İlin sınırı ve başkenti değiştirilemez; bölme, birleştirme, toprak aktarma ve
sınır düzenleme ülkeler içindir. Tek illi ülkelerde satır çıkmaz.

Veri Natural Earth 10m admin-1'dir (kamu malı), ülke başına ayrı ve inceltilmiş dosyalar olarak `public/data/admin1/`
altında durur ve yalnız gerektiğinde yüklenir: sayfanın ilk açılışında hiçbir il dosyası indirilmez. Dosyalar
`raw/` altındaki ham dosyadan `node tools/admin1_data.mjs` ile yeniden üretilir.

### Gelişmeler ve kriz bülteni

Sol paneldeki **Gelişmeler** sekmesi herkese açıktır. Üstte Kriz Masasının kısa duyuruları (kriz bülteni) en yenisi başta
durur. Kriz Masası duyuruyu bu sekmede yazar, öğelerdeki gibi kimin göreceğini seçer (Herkes, Sadece Kriz Masası, Seçili
taraflar), sonra düzenleyebilir ya da silebilir. Delegeler bülteni yalnız okur; yanıt yazamaz. Altta "Haritadaki
yenilikler" son bakışınızdan beri görünür olan, değişen ya da artık görünmeyen öğeleri ve ülke değişikliklerini
listeler; "Haritada göster" öğeye
gider ve onu birkaç saniye hafifçe vurgular. Bu listede neyi gördüğünüz bu tarayıcıda tutulur, ilk girişte liste boş
başlar. Bir öğenin yalnız kimlere açık olduğu ya da kimin düzenleyebildiği değişirse onu zaten görenlere haber gitmez; yeni
gören onu "Yeni" diye bulur. Bültendeki ve öğe ya da ülke açıklamasındaki internet adresine (http, https)
dokununca yeni sekmede açılır. Tek işlemde değişen dört ve daha çok ülke, örneğin kurulumda boyananlar, listede tek satırdır.
Yeni imzalanan ve sona eren anlaşmalar da (yaptırım ve ticaret anlaşması dahil) bu listeye ve sekmedeki sayıya girer; onları gören herkese,
tarafı olmasa da, bir kez bildirilir. Okunmadan sona eren anlaşmanın satırı kaybolmaz, "sona erdi" diye durur. Ülkeye giden harita ana karayı gösterir: Fransa'da Guyana'ya, Hollanda'da Karayipler'e açılmaz.

Delege ve gözlemcide okunmamış bülten varken bültenler Dünya bölümünün üstünde durur. Bir bülten birkaç saniye ekranda
kalınca okunmuş sayılır ve sayıdan düşer; siz okurken hiçbir şey yer değiştirmez, paneli kapatıp açınca eski sıra döner.
Komiteye sonradan giren delege hiç açmadığı bültenleri okunmamış bulur; aynı tarayıcıda okuduğu yeniden okunmamış olmaz.

**Dünya.** Gelişmeler sekmesindeki "Dünya" bölümü, oyunlardaki dünya ekranı gibi, görebildiğiniz her ülke
durumunu bir karo olarak gösterir: ülkenin haritadaki rengi, adı, istikrar ölçeri (renk, "iyi / dikkat / risk" yazısı ve
son değişikliğin oku), kasa ve son değişikliğin yönü ("arttı", "azaldı") ve GSYİH. Tutarlar ülkenin kendi parasıyla yazar, kuru
bilinen parada altında dolar karşılığı durur. Karolar istikrara, kasaya, GSYİH'ye ya da ada göre sıralanır; kasa ve
GSYİH sırası dolar karşılığına bakar, kuru olmayan ülkeler sonra gelir; ilk bakışta altı karo, fazlası "Tümünü göster"
ile açılır. Karoya dokunmak haritayı o ülkeye götürür ve ülke durumunu açar. Altta "Dünyadan haberler" sessizce birikir:
istikrarı değişen ("Botsvana istikrarı Yüksek → Orta") ya da kasasının yönü dönen ülke ("kasası azalmaya başladı") tek satır
olarak yazar (yön ilk kez öğrenildiğinde haber yazmaz, yalnız bilinen yön dönünce yazar); bildirim ve ses yoktur,
haberler yalnız bu sekmenin belleğindedir. Tarih ilerleyince Kriz Masası burada ve tarih bildiriminde "Bültene yaz" düğmesini
görür: ayın öne çıkan haberleri (istikrarı değişen, kasası eksiye düşen, parası ya da fiyatları sarsılan, ekonomisi küçülmeye
başlayan ülkeler) iki dilli taslak olarak bülten kutusuna gelir. Taslakta yalnız herkesin görebildiği bilgi vardır; kutuyu siz
düzenler, kimin göreceğini seçer ve gönderirsiniz. Gün gün ilerlerken taslak bir aya kadar birikir. Bölüm yalnız size zaten açık olanı gösterir: gizli bölümler, kasa
hareketleri, tesis rakamları, taban gelir ve gider bu bölümde hiç yazmaz. Bölümün ikinci sekmesi "Kurlar" kur tahtasıdır
(aşağıda "Para birimi, kurlar, borç ve bağlı ekonomi"). Delegasyonundaki ülke "Ülkeniz" diye işaretlidir. Bölüm
katlanır; delege ve gözlemcide açık, Kriz Masasında kapalı başlar (bülten kutusu üstte kalsın), seçim bu tarayıcıda
hatırlanır. Çatışma raporundaki "Bültene gönder" haber metnini, Geçmiş sekmesinde bir kayıt noktasının "Karşılaştır"
penceresi de iki kayıt arasındaki farkın özetini yazma kutusuna koyar. O pencerenin "Ülkelerin durumu" bölümü ülke ülke yazar:
istikrar, kasa, GSYİH, enflasyon, büyüme ve paranın değeri; bülten metnine bunlardan yalnız herkese açık olanlar girer. Yayınlamadan önce görünürlüğü siz seçersiniz.
Bültenler yedeğe ve proje dosyasına girer, kayıt noktalarına girmez: bir kayda geri dönmek bültenlere dokunmaz.

Kriz Masası her bültenin altında kaç tarafın okuduğunu görür ("3/4 taraf okudu"); özete tıklayınca giriş giriş durum ve
saat açılır. Bir bülten Gelişmeler panelinde bir delegenin ekranında birkaç saniye (en az 1,5 saniye, kartın en az
yarısı) göründüğünde, sekme öndeyken, o taraf okumuş sayılır. Paneli açmak ya da bildirim balonunu görmek okuma
sayılmaz. Bülten düzenlenince eski okumalar "önceki sürümü okudu" olarak gösterilir. Yalnız bülteni bugün görebilen
taraflar sayılır; Kriz Masası ve gözlemciler sayılmaz, yalnız Kriz Masasına açık bültende satır çıkmaz. Delegeler kimin
okuduğunu görmez; "Ben kimim" penceresinde yalnız bu bilginin Kriz Masasına gittiği söylenir. Okumalar komite dosyasında
ve otomatik yedekte saklanır, proje dosyasına ve şablona girmez.

Yazma kutusundaki "Kaynak" yongaları haberin kimden geldiğini tek dokunuşla söyler: Kriz Masası, Gazete, BM ya da Sızıntı.
Hiçbiri seçili gelmez; seçilene yeniden basmak kaldırır. Seçince kartın ve sunum kartının başlığı ona göre yazar ("Gazete
haberi", "Sızdırılan bilgi"). Bülteni gören herkes kaynağı da okur. Hazır güncellemede de seçilebilir.

Çatışma raporundaki haber metni en yakın yerleşimi yazar ("Tadmur yakınlarında çatışma"; en çok 60 km). Savunan birliğin yeri
herkese açık değilse yer adı metne girmez; raporda "Yeri ekle" düğmesi çıkar, isterseniz siz eklersiniz. Sivil kayıplı haber sivil kaybın
olduğu yeri yazar; savunanın yeri herkese açık değilse rapor bunu hatırlatır.

Bültene görsel de eklenebilir. Kriz Masası yazma kutusunda "Ekle: görsel, konum" satırını açıp "Görsel ekle" ile, sürükleyip bırakarak ya da yapıştırarak
bir bültene en çok 4 görsel koyar: PNG, JPEG, WebP ya da GIF, görsel başına 15 MB, komite başına toplam 300 MB (sınırlar
`ZORBY_MEDIA_MAX_MB` ve `ZORBY_MEDIA_TOTAL_MB` ile değişir). Yalnız görselden oluşan bülten de olur. Görseli, bülteni
görebilen taraflar görür. Küçük görsele tıklayınca büyür; "Orijinali indir" dosyayı yüklendiği haliyle verir.

Yazma kutusundaki "Konum ve cihaz bilgisini sil" kutusu varsayılan olarak açıktır: JPEG ve PNG fotoğraflardaki çekim
yeri, tarih ve cihaz bilgisi (EXIF, XMP, IPTC, yorum) yüklemeden önce tarayıcıda silinir. Görüntü yeniden sıkıştırılmaz,
kalite aynı kalır; fotoğrafın yan dönmemesi için yalnız yön bilgisi bırakılır. WebP ve GIF dosyalarına dokunulmaz. Kutu
kapatılırsa dosya bayt bayt aynen yüklenir ve içindeki bilgi indirene de gider. Tercih o tarayıcıda hatırlanır.

Görseller proje dosyasına ve otomatik yedeğe girmez. Taşımak için "Proje dosyasını indir" penceresinde "Görselleri de
indir"i işaretleyin: bülten görselleri ayrı bir .zip dosyası olarak iner (şifrelenmez). Proje dosyasından açılan yeni
komitede Kriz Masası olarak kullanıcı menüsündeki "Görsel yedeğini yükle" ile bu dosyayı verin; sunucu dosyayı denetler ve
görselleri bültenlerine geri bağlar. Yalnız görselden oluşan bültenler de geri gelir.

**Hazır güncellemeler.** Kriz Masası bir gelişmeyi oturumdan önce hazırlayıp oturumda tek tıkla yayınlayabilir. Gelişmeler
sekmesindeki "Hazır güncellemeler" bölümünü yalnız Kriz Masası görür. "Yeni hazır güncelleme" yazma kutusunu paket kipine
alır: not, görseller, konum ve kimin göreceği bülten gibi yazılır, ama kaydetmek yayınlamaz. Paket ilk kaydetmede doğar, vazgeçerseniz boş
kayıt kalmaz. Yazılmış bir taslak "Hazır
olarak sakla" ile de pakete döner. "Ayarlar" penceresinde yalnız Kriz Masasının gördüğü bir başlık, yayında açılacak öğeler,
ülke değişiklikleri ve katmanlar ("Seçili öğeyi ekle" haritadaki seçimi alır) ve "Yayından önce kayıt noktası al"
seçilir. Aynı pencerede "Yayınlanınca ülkelere ne olsun?" altına en çok beş hazır olay eklenir (petrol şoku, grev gibi; "Olay
başlat" ile aynı seçim): bültenle birlikte başlarlar, başlayana kadar delegeler haberdar olmaz. "Yayınla" önce bir onay penceresi
açar: kimin göreceğini, haritada neyin açılacağını, ülkelere ne olacağını, neyin atlanacağını söyler.
Onaydan sonra bülten çıkar, listedeki öğeler bültenin kitlesine açılır ve paket listeden kalkar. Açılış kitleyi yalnız
genişletir, zaten açık bir öğeyi daraltmaz. Yayın geri alınamaz; zamanlı ya da kendiliğinden yayın yoktur. Paketler
otomatik yedeğe ve proje dosyasına girer, kayıt noktalarına girmez. Paket görselleri proje dosyasına ve görsel yedeğine
girmez; proje dosyasından açılan komitede paket görselsiz gelir.

**Anlaşmalar ve kararlar.** Gelişmeler sekmesindeki bu bölümde ateşkes, barış, ittifak, yaptırım, ticaret anlaşması ve BM kararı
tarihiyle durur. Kriz Masası "Anlaşma ya da karar yaz" ile türü ve tarafları (ya da ülkeleri) seçer; kısa metin ve bitiş günü isteğe
bağlıdır. "Ne değişecek?" satırları yürürlüğe koymadan önce yazar: ateşkes, barış ve ittifak Savaş sekmesindeki taraf ilişkisini,
yaptırım ve ticaret anlaşması ülkeler arasındaki bağı aynı işlemde değiştirir. "Haritadaki ilişkiyi de değiştir" kapatılırsa yalnız
kayda geçer. Ctrl+Z hepsini birlikte geri alır. Dost olan iki taraf ateşkesle ya da barışla bozulmaz.

Kimin göreceği bülten gibi seçilir; hazır seçim ilgili tarafların girişleridir. Görenler tarafların adını ve metni okur,
değiştiremez. Taraflardan biri göremedikleri ya da silinmiş bir ülkeyse kayıt
onlara hiç gitmez; kart bunu söyler. Yaptırım ve ticaret bağı ayrıca, iki ülkeyi de
gören herkesin ülke ekranında durur. Süresi dolan anlaşma kendiliğinden bitmez: masaya haber verilir, "Uzat" ya da "Sona erdir"
dersiniz. Sona erdirirken ilişkinin neye döneceği yazar (ateşkes Düşman, ittifak Tarafsız olur, yaptırım ve ticaret bağı kalkar);
başka bir anlaşmanın koruduğu ilişki kalır. Kayıt "Sona erenler" altında durur.

**Yaklaşan işler** (yalnız Kriz Masası). Aynı sekmede onarımı bitecek araçlar, dönecek yaralılar, vadesi gelecek borçlar, bitecek
anlaşmalar, yoldaki birlikler ve "Hatırlatma ekle" ile yazdıklarınız oyun tarihine göre tek listededir. Tarihin üstüne basınca açılan
kutu ve "Tarihi ilerlet…" penceresi, gideceğiniz güne kadar nelerin günü geleceğini yazar. Gün gelince bildirim çıkar ve satırda tek
düğme durur: Onar, Dönsünler, Sona erdir, Taşı, Tamam. Yaralısı ya da onarımı günü gelen iki ve daha çok birlik varsa listenin üstünde
"3 birliğin yaralıları dönsün" gibi tek düğme de çıkar; Ctrl+Z hepsini birden geri alır. Hiçbiri kendiliğinden yapılmaz; yalnız borç vadesi eskisi gibi kendiliğinden
ödenir ve listede haberi durur. Onarım ve yaralılar, denge ayarındaki onarım süresi 0 ise beklemediği için listeye girmez.

"Şuraya kaç günde varır?" birliğin sağ tık menüsünde ve panelindedir. Haritada gidilecek yere tıklayınca uzaklıktan ve en yavaş
birlikten bir gün sayısı önerir (piyade günde 30 km, tank 60 km, savaş gemisi 600 km gibi oyun ölçüleri; kuş uçuşu). Günü
değiştirebilirsiniz. "Hatırlat" birliği oynatmaz: o gün gelince listede "Taşı" düğmesi çıkar. Delegeler bu listeyi, hatırlatmaları
ve varış yerini hiçbir yerden göremez.

Anlaşmalar ve hatırlatmalar yedeğe, proje dosyasına ve kayıt noktasına girer; kayda dönünce o günkü hâlleriyle gelir. Şablona
anlaşmalar girer, hatırlatmalar yalnız oyun tarihi de alınırsa girer.

### Bildirimler ve ses

Yeni bülten gelince tarayıcıda kısa bir uyarı sesi çalar; telefonda destekleniyorsa (Android) titreşir. Ses varsayılan
olarak açıktır; tarayıcılar etkileşimden önce ses çalmadığı için giriş tıklamasıyla ya da sayfadaki ilk dokunuşla
çalışmaya başlar. Sekme arka plandayken ya da pencere odakta değilken sistem bildirimi de gösterilebilir: hesap
menüsünden "Bildirimler ve ses" penceresini açıp "Bildirim izni iste" düğmesine basın. Aynı pencerede ses ve titreşim
kapatılır, "Sesi dene" ile ses denenir. Bildirime dokununca uygulama öne gelir ve bülten açılır. Delege ve gözlemci
girişten birkaç saniye sonra, o tarayıcıda bir kez, bu pencereye götüren kısa bir ipucu görür.

- Delege yalnız kendisine görünen bülten için uyarı alır. Bildirimde bülten metni yoktur: yalnız komite adı ve yeni
  bülten sayısı.
- Kriz Masası kendi yayımladığı bültende ses duymaz; başka bir Kriz Masası hesabının bülteninde duyar.
- Sistem bildirimi yalnız güvenli bağlantıda çalışır: paylaşılan https bağlantısı ve bu bilgisayarın kendi adresi
  (localhost). Yerel ağdaki http adresinde (Wi-Fi) yalnız ses çalar.
- iPhone ve iPad'de sistem bildirimi yalnız ana ekrana eklenmiş uygulamada çalışır (Paylaş, Ana Ekrana Ekle; iOS 16.4
  ve sonrası). Safari sekmesinde ses çalmaya devam eder.
- Uygulama açık bir sekmede çalışırken haber verir; telefon kilitliyken ya da tarayıcı kapalıyken bildirim gelmeyebilir.
- Ayarlar yalnız o tarayıcıda saklanır, sunucuya bir şey gitmez. Bildirim işçisi (`public/sw.js`) sayfaları önbelleğe
  almaz ve istekleri yakalamaz.

### Oturum akışı: salon, tarihi ilerletme, telefon

Üst bardaki **Davet et** penceresi katılım adresini QR koduyla da gösterir; delegeler telefonla okutup girer. Hesap
menüsündeki "Sunum kipi (projeksiyon)" panelleri gizler ve yalnız herkese açık içeriği gösterir; sayfa yenilenince de sunum sürer. Sunum başlığında komite
adı, oyun tarihi, saat, ikon ölçeği (1x, 1,5x, 2x) ve QR düğmesi durur; yeni yayınlanan herkese açık bülten birkaç
saniyeliğine kart olarak çıkar. "Haritayı yazdır…" (Ctrl+P) haritayı kâğıda ya da PDF'e verir.

Sunum ekranı başka bir sekmeden yönetilebilir. Projeksiyondaki sekme bir Kriz Masası hesabıyla Sunum kipindeyken öteki
Kriz Masası sekmelerinin üst barında bağlı sunum ekranı sayısını gösteren bir yonga durur. Yongadaki "Şu anki görünümümü
gönder" projeksiyonu sizin baktığınız yere götürür, "Kartı kapat" açık bülten kartını kapatır. Kayıtlı görünümler
menüsündeki "Sunuma gönder" ve herkese açık bülten kartındaki "Sunumda göster" de aynı ekrana gider. Komutlar yalnız
Sunum kipindeki Kriz Masası sekmelerine ulaşır; delegelerin haritası oynamaz. Gönderdiğiniz konumu bütün salon görür:
gizli bir öğeyi ele vermeyen bir yer seçin.

Sunum ekranında bir ülkeye dokununca sol altta büyük harfli bir kart açılır: istikrar, kasa, GSYİH ve işsizlik ya da enflasyon.
Kart yalnız herkese açık değerleri gösterir; gizli bölüm, aylık net ve oynayan taraf yazmaz. Tarih ilerleyince yenilenir; aynı
ülkeye, boş bir yere ya da X'e dokununca kapanır.

Kriz ekibi birden çok kişiyse kimin neyle uğraştığı haritada görünür. Bir Kriz Masası üyesi öğe seçince öteki üyeler o
öğelerin yanında onun adını taşıyan küçük bir yonga görür; aynı öğeyi siz de seçerseniz sağ panelde bir not çıkar. Bu
yalnız bilgidir: öğeyi kilitlemez ve hiçbir yere kaydedilmez. Delegeler, gözlemciler ve sunum ekranı yongaları görmez.

Kriz Masası üst bardaki saat yongasından geri sayım kurar (1-180 dakika, isteğe bağlı etiket), uzatır ya da durdurur.
Geri sayımı delegeler ve sunum ekranı da görür, yalnız Kriz Masası değiştirir. Telefonda yonga haritanın üstünde yüzer.
Üst çubuktaki komite adı geri sayım açıkken de okunur kalır: masaüstünde çubuk sığmadığında önce saat ve kayıt yazıları,
sonra marka adı, düğme yazıları ve logo kademe kademe gizlenir (demo komitesinin adıyla 1280 px'te ad için en az
142 px kaldı). Telefonda ad sağ düğmelerin arasına sığmıyorsa üst çubuğun ikinci satırına iner ve tamamı görünür.

Gelişmeler panelinde en çok üç bülten sabitlenebilir; sabit bültenler listenin başında durur. Tarayıcı sekmesinin başlığı
okunmamış bülten sayısını gösterir.

Oyunda zamanı ileri almak istediğinizde Geçmiş sekmesindeki "Tarihi ilerlet…" (hesap menüsünde de var) dört işi tek
pencerede toplar: kayıt noktası al, oyun tarihini ilerlet (varsayılan 1 gün; "+1 gün", "+1 hafta", "+1 ay", "+3 ay" düğmeleri var), günün saatini ve havayı seç, önceki
kayıtla karşılaştırıp özeti bülten kutusuna koy. Önerilen kayıt adı "Kayıt 4" gibidir; numara eski komitelerdeki
"Tur 3 sonu" gibi adların numarasından da devam eder. Adımlar tek tek işaretlenir. Biri hata verirse yapılanlar
"Yapıldı" olarak kalır ve "Kalanları uygula" ile sürdürülür. Özet yayınlanmaz: iki dilli taslak olarak yazma kutusuna
gelir ve görünürlüğü "Sadece Kriz Masası" ile başlar. Geri al tarihi ve koşulları geri alır; alınan kayıt noktası durur.
Komitede ülke durumu varsa pencerede "Kasalar tarihle birlikte kendiliğinden güncellenir" bilgisi durur: tarih
ilerleyince kasalar da işlenir, bağlı ekonomisi açık ülkede GSYİH, nüfus ve dereceler de değişir. Ayrı bir adım yoktur
(aşağıda "Ülke durumu ve ekonomik tesisler" ve "Tarih ilerleyince").

**Kayıt oynatıcısı** (yalnız Kriz Masası). Geçmiş sekmesindeki "Kayıt noktaları" başlığında "Kayıtları oynat" ya da bir
kayıt satırındaki göz düğmesi ("Önizle"), kayıt noktalarını sırayla salt okunur gösterir; canlı harita değişmez, kimseye
bir şey gitmez. "Önceki" ve "Sonraki" düğmeleri, sol ve sağ ok, PageUp ve PageDown (sunum kumandası), Home, End ve "Kayda
git" listesiyle gezilir; son adım "Şimdi" canlı durumdur. Esc ya da "Çık" ile çıkılır. Önizleme açıkken düzenleme, geri
al ve yazdırma kapalıdır; Savaş paneli canlı durumu gösterir. Sunum kipinde şerit kayıt adını yazmaz ("Kayıt 2 / 3") ve
yalnız hem kayıtta hem bugün herkese açık olanlar görünür. Bültenler kayıt noktalarına girmez.

Savaş sekmesindeki **Bilanço** bölümü haritaya uygulanmış çatışma raporlarından taraf başına kayıp, ölü, yaralı, esir,
araç ve sivil kayıp toplamlarını çıkarır. Aralığı siz seçersiniz: tüm oturum, son kayıt noktasından beri, iki kayıt arası
ya da oyun tarihi aralığı. "Büyüt" tabloyu pencerede açar, "Bültene gönder" nötr bir özeti taslak olarak yazma kutusuna
koyar. Kapalı başlık kişi ve araç kaybını tek satırda yazar; baştan sona sıfır olan sütun tabloda görünmez.
Sayılar gizli birliklerin kayıplarını da içerir; kimin göreceğini yayınlamadan önce seçin. Hava grubu seçilmiş uçak
gemisinden düşürülen ya da batan gemiyle giden hava araçları geminin tarafına araç kaybı olarak sayılır; soyut hava grubunun
kaybı kalıcı olmadığından sayılmaz. Yok olan araç, uçak ve gemilerin mürettebatı kişi kaybının içindedir; tablonun altında
kaç kişi olduğu yazar.

Listede en son 50 rapor ayrıntısıyla durur. Daha eski uygulanmış çatışmalar "Eski çatışmalar" altında tarih, taraflar ve kayıp
toplamıyla kalır; bilanço ve kronoloji onları saymayı sürdürür. Kronoloji her çatışmada tarafların asker ve araç kaybını da yazar. Uygulanmamış eski rapor iz bırakmadan silinir.

Kriz Masası Taraflar sekmesinde bir tarafın ⋯ menüsündeki "Bu görünümü açılış yap" ile o tarafa bir açılış görünümü
atar. Delege ilk girişte haritayı orada açar, sonra sağ alttaki "Benim bölgem" düğmesiyle oraya döner. Delege bu konumu
görür; gizli bir öğeyi ele vermeyen bir yer seçin. Aynı köşedeki "Kayıtlı görünümler" düğmesi Kriz Masasına yer imleri
verir (en çok 20) ve sunumda 1-9 tuşları ilk dokuz görünüme gider. Kayıtlı görünümler delegelere gitmez.

Bülten bir yere ya da öğeye bağlanabilir: yazma kutusunun "Ekle" satırında "Harita merkezini kullan" ya da "Seçili öğeyi bağla", haritada
sağ tık menüsünde "Bültene iliştir". Kartta "Haritada göster" düğmesi çıkar. Öğeye bağlı bültende düğmeyi yalnız o öğeyi
görebilen taraflar görür; öğe gizliyse konum da gitmez.

Telefonda delege ve gözlemci ekranın altında iki büyük sekme bulur: Harita ve Gelişmeler. Okunmamış bülten sayısı
Gelişmeler sekmesinde rozet olarak durur. Dokunmatik ekranda geri tuşu açık pencereyi kapatır; açık pencere yoksa her zamanki gibi
önceki sayfaya döner.

Düzenleme izni olan delegenin koyduğu öğeyi, Kriz Masası başkalarına açana kadar yalnız o girişi kullananlar ve Kriz Masası görür;
öğenin paneli bunu yazar.

### Ülke durumu ve ekonomik tesisler

Ülke durumu (eski adı "Hükümet kartı") gerçek ya da kurgusal bir ülkenin ekonomisini, refahını, kurumlarını, dış
ilişkilerini, kabinesini ve siyasi partilerini tek yerde tutar. Gerçek ülkeler Dünya Bankası'nın resmi nüfus ve ekonomi
değerleriyle başlayabilir; para birimi listesi ve başlangıç kurları da resmidir. İlk günden sonrası komitenin kendi
senaryosudur: faiz, borç ve bağlı ekonomi hesapları bu sayılardan çıkar, gerçek bir ülke için tahmin değildir.

Ülke durumunu yalnız Kriz Masası oluşturur ve düzenler, ama herkes görür. Haritada bir ülkeye tıklayın; sağ paneldeki
"Ülke durumu" bölümünde "Ülke durumunu oluştur"a basın (haritada doğan yeni ülkenin panelinde de aynı bölüm var). Pencere
"Bu ülke nasıl başlasın?" diye sorar ve dört adım gösterir. Hiçbirinde yazı yazılmaz:

1. Para birimi. Ülkenin kendi parası ve kuru seçili gelir; "Değiştir" listeyi açar. Yeni ülkede düğmenin adı
   "Kurgusal para oluştur"dur.
2. Ülke tipi ve büyüklük. Resmi verisi olan ülkede ilk kart "Gerçek veri"dir ve seçili gelir (aşağıda). Hazır tipler:
   "Zengin sanayi ülkesi", "Orta gelirli ülke" ya da "Kırılgan ülke"; küçük (5 milyon), orta
   (30 milyon) ya da büyük (120 milyon kişi). Seçim yaklaşık 60 alanı birbirine uygun doldurur: nüfus, GSYİH, gelir ve
   gider, kasa, borç, ticaret, ücretler, faiz, gümrük, yaş yapısı, dereceler.
3. Kim oynuyor? Adı ülkeyle aynı olan taraf seçili gelir; başka bir taraf ya da "Kimse" seçilir. Seçilen tarafın
   girişleri ülkenin delegasyonu olur: kasasını ve "Neden?" sayfasını görürler.
4. İnce ayar. GSYİH, enflasyon, işsizlik oranı, borç / GSYİH, istikrar ve kasa eksi ve artı düğmeleriyle oynatılır.
   Enflasyonu değiştirince ülkenin faizi de ona göre doğar. Gerçek veride bu adım yerine "Böyle başlayacak" durur: açılış
   değerleri ve yılları.

"Bitti: ülkeyi kur" ülkeyi tek işlemde doğurur (Ctrl+Z tek adımda geri alır) ve bağlı ekonomiyi açar. Böylece bir ülke
üç tıkta kurulur: tip, büyüklük, "Bitti". Adımlar atlanabilir; doğrudan "Bitti"ye basarsanız ülke gerçek verisiyle,
verisi yoksa orta gelirli ve orta büyüklükte doğar. Hazır tiplerin değerleri oyun dengesi için seçilmiş kurgusal başlangıçlardır. Paranın kuru yoksa tutarlar
dolar ölçeğinde önerilir ve ekran bunu söyler. Altta iki küçük yol daha var: "Boş başla" "Tüm veriler"in Ekonomi
sayfasını açar, "Excel'den al…" komitenin dosyasını okur. Boş başlanan ülke ilk alanı doldurduğunuzda doğar.

Yeni ülke borcunun bir kısmını dolarla doğurur: orta gelirli ülkede %40, kırılgan ülkede %30. Toplam borç ve aylık net
değişmez, ama para değer kaybederse borç yükü ağırlaşır; yüksek enflasyon da dolar borcunu eritmez. Zengin ülkede, parası dolar olan ya da kuru bilinmeyen ülkede
bu kalem yoktur. Durumu olan öteki ülkelerle ilişki nötr başlar (5/10) ve listeye satır yazılmaz; karşı ülke bu ülkeye daha
önce puan verdiyse yeni ülke o puanla doğar.

**Gerçek veri.** 215 ülke ve bölge Dünya Bankası'nın en yeni resmi değerleriyle kurulabilir: nüfus, GSYİH, büyüme,
enflasyon, faiz, ticaret, bütçe, borç, iş gücü, sağlık, eğitim ve yönetişim puanları. Değerler pakete gömülüdür, program
çalışırken internetten veri almaz. Her değerin yılı yanında yazar; "Neden?" sayfası "Başlangıç: %34,9 · Dünya Bankası, 2025"
diye başlar, "Tüm veriler"de aynı not alanın altındadır. "Kaynaklar" düğmesi bütün göstergeleri, yılları ve lisansı açar.
Dereceler resmi puanın oyun basamağına çevrilmiş hâlidir ve ikisi birlikte yazar.

Resmi değeri olmayan alan tahmin edilmez, boş kalır. Kasa hiçbir ülkede yayımlanmadığı için kadranı "Resmi değeri yok" der;
"Oyun değeri ver" tek dokunuşla doldurur, "Elle gir" tutarı sorar. "Yalnız kasa ve bütçeyi doldur" kasayı, aylık geliri ve gideri,
"Boş alanları oyun değeriyle doldur (n)" hepsini ülkenin gelir grubunun hazır tipinden, kendi GSYİH'sine oranlayarak doldurur.
Kurulumda "Resmi değeri olmayan alanlar" aynı işi sorar: "Yalnız kasa ve bütçe" (hazır seçim: giderin sonucu ve delegenin gördüğü
para kasayla belli olur), "Boş kalsın" ve "Hepsini doldur". Böyle dolan alan "oyun değeri" diye yazar.

GSYİH'si yayımlanmayan ülkede (Kuzey Kore gibi) aylık bütçe denk dolar. Boş kasa, bir tutar verilene kadar boş kalır. Aylık açığın tamamı, takviye ve afet bedeli, vadesi gelen borç iç borca yazılır; fazla
birikmez. Boş kasaya yardım ya da borç gelirse o para kasada görünür ve harcanır; bitince açık yine borca yazılır. Toplam borcu yayımlanmayan ülkede oyunda alınan borç ayrı toplanır: borç oranı "dış borç ve başından beri alınan ₺..."
diye yazar. Faiz yalnız bu borcun alışılmışı aşan kısmına işler ve ay başında borca eklenir. Bu tutarı yalnız Kriz Masası ve ülkenin delegasyonu görür; öteki girişler yalnız dış borcu okur. Dış borcu da bilinmiyorsa ve kasa eksideyse "yalnız eksi kasa biliniyor" der.

Boş bir derece (liman erişimi, sosyal hizmetler gibi) ekranda boş kalır, ama sonuç doğurur: motor onu yalnız değişimi ölçmek için
"Orta" sayar. Limanı ablukaya alınan, salgın geçiren ya da tesis kazanan ülkede ticaret, büyüme ve istikrar böylece oynar; "Neden?"
satırının altında "başlangıç derecesi bilinmiyor" yazar. Dereceyi ilk kez yazmak başka hiçbir sayıyı sıçratmaz.

Çoğu ülke açık vererek başlar. Açılıştaki aylık açık her ay yeni borçla kapanır ve aylık nette "Yeni borç" diye görünür; alınan
borç o ayın gerçek açığını aşmaz (vergi artınca önce borçlanma azalır), sonradan açılan fark kasadan düşer, kasa bitince iç borca yazılır.
Açılış açığı GSYİH'nin %10'unu aşan ülkede (Ukrayna gibi) üstü "Dış destek (oyun değeri)" satırıdır, borca yazılmaz. Kriz Masası satırın altındaki "Değiştir…"
ile desteği azaltır, artırır ya da kapatır; kapanınca açık kasadan düşer. Kamu gideri ülkenin
açılıştaki kişi başı büyümesini izler: olaysız ülke kendiliğinden zenginleşmez. Borcun ortalama faizi de gerçek değeriyle başlar; politika faizi oynayınca aynı farkla oynar.

Önceden kurulmuş bir ülkede "Gerçek verilere geçir…" değişecek değerleri gösterir ve onayla geçirir: resmi değeri olan
alanlar değişir, kasa, listeler ve para birimi kalır. Ülke başka bir büyüklükten geliyorsa resmi değeri olmayan ücret, borç
tavanı, gelir ve çalışan sayısı gibi değerler yeni büyüklüğüne oranlanır. Her biri tek Ctrl+Z ile döner. Verisi olmayan yerlerde
(Tayvan, Vatikan, Batı Sahra) hazır tipler kullanılır ve ekran nedenini yazar. Yeni ülkede ve toprağı değişmiş ülkede gerçek veri
elindeki toprağın payına göre hesaplanır; nüfus ve GSYİH gibi büyüklüklerde yıl yerine "oyun hesabı" yazar, kaynak satırı hangi ülkelerin
verisinden geldiğini söyler. Parasının kuru bilinmeyen ülke
dolarla kurulur. Oyun tarihi 2015'ten önceyse hazır tip seçili gelir; gerçek veri yine seçilebilir. Delegeler yılları ve
kaynağı görür, değiştiremez; gizli bölümün kaynağı onlara gitmez.

**Ülkeleri kur.** Komitenin bütün ülkeleri tek pencerede kurulur: Gelişmeler sekmesinde Dünya bölümündeki "Ülkeleri
kur…", hiç ülke yokken başlangıç kartının ikinci işi ya da bir ülkenin kurulum ekranındaki "Birden çok ülke kur…". Ülkeler kendiliğinden gelir: adı bir ülkeyle aynı olan
taraf, haritada birliği ya da tesisi olan ülke, ili ya da sınırı değişen ülke ve haritada doğan yeni ülkeler. Başka bir ülke adıyla
eklenir: tam ad ilk sırada durur, Enter onu ekler, yeni karo listenin başına gelir. Kısa ve resmi adlar da bulur ("KKTC", "DPRK", "Islamic Republic of Iran").
"Komşularını ekle" seçili ülkelerin kara komşularını, "Bütün ülkeler" resmi verisi olan bütün ülkeleri ekler; "Eklenenleri çıkar" ikisini de geri alır. Her ülke bir karodur; tipi ve büyüklüğü dokundukça, oynayan taraf listeden değişir. Resmi verisi olan ülke "Gerçek
veri" seçili gelir, karosunda nüfusu ve GSYİH'si yazar; ötekiler orta gelirli ve orta büyüklükte gelir, uygulama onlara tip
önermez. "Hepsine uygula" seçilen bütün ülkelere aynı tipi ve büyüklüğü verir, "Resmi değeri olmayan alanlar" seçimi de
oradadır. Durumu zaten olan ülke "Hazır" satırında yazar ve değişmez; istenirse aynı satırdaki "Gerçek verilere geçir…" ile
seçilenler birlikte geçer. "n ülkeyi kur" tek işlemdir (en çok
250 ülke), Ctrl+Z hepsini birden geri alır. "Haritada taraf renginde boya" kutusu açık gelir: kurulan ülke, oynayan tarafının renginde görünür ve bunu herkes görür. Renk
sorulmaz. Önceden kurulmuş ülkeler için aynı işi "Hazır" satırındaki "Taraf renginde boya" yapar; elle boyadığınız ülke değişmez. Bir il el değiştirince yeni sahibinin rengini alır.

**Masanın önerileri.** Gelişmeler sekmesinin başında, yalnız gerektiğinde ve yalnız Kriz Masasında iki satır çıkar. "Ülkesine bağla"
adı bir ülkeyle aynı olan ama o ülkeyi oynamayan tarafları bağlar (Taraflar sekmesinde de durur; "Ülkesi yok" denen taraf
önerilmez). "Kasa ve bütçeyi doldur" kasası ya da aylık bütçesi boş gerçek ülkeleri doldurur. İkisi de tek Ctrl+Z ile döner;
"Hayır" satırı o ülkeler için bu tarayıcıda kapatır.

**Kim oynuyor?** Kurulmuş ülkede aynı seçim Durum ekranının başında durur; "Değiştir" taraf düğmelerini açar. Taraf
değişince eski tarafın girişleri delegasyondan çıkar, yenisininkiler girer; Ayarlar'dan elle eklenen girişler kalır.
"Kimse" delegasyonu boşaltır. Ülkeyi oynayan bir tarafa sonradan giriş eklenirse o giriş de ülkeyi kendiliğinden görür;
taraftan çıkan ya da başka tarafa geçen giriş artık görmez. Kabineyle verilen delegasyona dokunulmaz. Ülkeye yalnız elle bağlanmış, girişleri delegasyonda olmayan
tarafa eklenen giriş de ülkeyi görmez; girişi olmayan bağlı tarafın ilk girişi görür. Arada öteki masa girişleri taşıdıysa Ctrl+Z
tarafı bugünkü girişleriyle geri getirir.

Ülke durumu doğduktan sonra Kriz Masası dışındaki herkes (delegeler, gözlemciler, sunum ekranı) onu salt okunur görür.
Ülke panelindeki "Haritadaki görünümü kimler görür?" kutusu yalnız haritadaki adı, rengi ve sınırı kapsar; ülke durumunun
kime açık olduğu özette ayrıca yazar.
Kartı olmayan bir ülkenin panelinde delege "Kriz Masası bu ülke için henüz durum girmedi." yazısını görür.

Kartı olan ülkenin panelinin en üstünde kısa bir özet durur: haritadaki rengin şeridi, delegasyon, para çipi
("₺ TRY · 1 $ = 40 ₺"; dokununca son değişim ve "Kurlar" düğmesi), dört kadran, en çok üç uyarı ve hemen altında
"Ülke durumunu aç". Onun altında "Bu ülkeyi etkileyenler" listesi gelir (en çok beş satır; satıra tıklamak ikonu
haritada gösterir). Delegasyonda olan delege üst çubuğun sağındaki **Ülkem** düğmesiyle haritayı kendi ülkesine getirir
ve ülke durumunu açar; Kriz Masası, gözlemci ve delegasyonu olmayan delege bu düğmeyi görmez.

**Durum ekranı.** Pencere her açılışta tek bir ekranla açılır, sekme şeridi yoktur. Yukarıdan aşağıya:

- Başlık: ülkenin adı, haritadaki rengi şerit olarak ve delegasyon.
- Kadranlar: Kasa (aylık net okuyla), İstikrar, GSYİH (büyüme okuyla), İşsizlik oranı ya da o yoksa Enflasyon, Borç /
  GSYİH (dövizli payla) ve Kur ("1 $ = 40 ₺", son değişimin okuyla). Boş kadran çizilmez (gerçek veriyle kurulan ülkede
  Kriz Masası "Resmi değeri yok" yazan kadranı görür). Kasa ayrıdır: boşken de durur; delegasyon "Kriz Masası henüz girmedi" yazısını
  ve ayda ne girip çıktığını okur. Parası dolar olan ülkede kur kadranı yoktur. Resmi değerle başlayan
  kadranda yılı yazar; değer oyunda değişince yılın yerine "oyun hesabı" gelir. İllerden kurulan yeni ülkede resmi yıl hiç yazmaz.
- Uyarılar, en çok üç tane: "Kasa 4 ayda biter", "Liman hasarlı: gelir ve etki yarıda", "Yolsuzluk çok yüksek", "Borç
  tavanına yakın: kullanım %85" gibi. Uyarıya dokununca ilgili karo açılır; tesis uyarısı pencereyi kapatıp haritada
  ikonu gösterir. Fazlası "+2 uyarı" diye yazar.
- Vergi ve kamu harcaması (bağlı ekonomi açıkken; yalnız Kriz Masası değiştirir): "Çok düşük"ten "Çok yüksek"e beş basamak. Bir basamak yukarısının ve
  aşağısının etkisi altında yazar. Aynı kollar "Ekonomi ve kasa" sayfasında da durur.
- Uyarıların yanında, yalnız varken: işgal ya da abluka altındaki tesisler, siyasi sarsıntı ve barındırılan mülteci. Son
  ikisini Kriz Masası ve ülkenin delegasyonu görür.
- Aylık net: üç büyük sayı, "Her ay gelen", "Her ay giden" ve "Ay sonunda kalan" (kasası boş ülkede "Her ay borca eklenen"). Delegede bu üç sayı en üsttedir.
  Altında kalemler: artıda gelir, tesisler, gümrük, alacak faizi ve yeni borç; eksi tarafta gider, ordu, iç ve dış borç faizi;
  işgal varsa onun satırı. Her biri kendi tutarıyla. Yalnız Kriz Masası ve ülkenin delegasyonu görür.
- Üç kapalı bölüm; kapalıyken özetini yazar, dokununca açılır. "Faiz, gümrük, ücret ve kur" (yalnız Kriz Masası): her
  düğmenin ne yapacağı basmadan önce yazar, "Faiz oranı +0,25 puan: enflasyon -0,06 puan" gibi. "Borç" ve "Yaptırım ve
  anlaşmalar" aşağıda ayrı anlatılır. Bağlı ekonomi kapalıysa üstlerinde "Aç" satırı durur.
- Grup karoları: Kasa, ücret ve mülkiyet; Büyüme ve fiyatlar, Ticaret, Nüfus ve iş gücü, Devlet ve güvenlik, Altyapı,
  Üretim, Sosyal yaşam, Suç ve sömürü, Sağlık, Nüfus yapısı. Karo grubun genel durumunu tek çubukta ve en zayıf alanını
  ("en zayıf: Demiryolu") gösterir. Dokununca açılır; alanlar büyük sayı ve ölçer olarak görünür. Boş alan çizilmez.
  Kriz Masası karoda "Eksik: 3" gibi bir çip görür; çip boş alanları hazır değerleriyle açar, "Tüm veriler"e gitmeden
  doldurulur. Hiç dolu alanı olmayan gruplar altta "Boş gruplar:" satırında çip olarak durur.
- Haberler: son üç olay ve son etki bildirimleri, en yenisi önce. Etki bildirimleri yalnız o sekmenin belleğindedir,
  sayfa yenilenince boşalır.
- Etkileyenler: ülkeyi etkileyen ikonlar.
- En altta "Tüm veriler": Ekonomi ve kasa, Toplum, Siyaset, Olaylar ve Kriz Masasında Ayarlar. Bunlar ayrıntılı giriş
  sayfalarıdır; "Durum" düğmesi ekrana geri getirir.

**Telefonda.** Aynı ekran kısa gelir. Vergi ve harcama, son tarih ilerlemesi ve öteki bölümler kapalı başlar, dokununca açılır (aylık net delegede açık gelir);
karolar ikişerli durur. Bir kolun etkisi sayı yerine okla yazar ("aylık net ▲ büyüme ▼"); oka dokununca sayılar ve nedenleri açılır.

**Renk ve yön.** Her alanın bir yönü vardır: yüksek iyi (istikrar, eğitim), yüksek kötü (yolsuzluk, enflasyon) ya da
nötr. Ölçerler bu yöne göre yeşil, sarı ya da kırmızıdır. Renk hiç tek başına kalmaz: yanında "iyi", "dikkat" ya da
"risk" yazar. Nötr alan gri kalır. Bu renkleri sistem verir, kimseye sorulmaz.

**Eğilim.** Kriz Masası bir sayıyı ya da dereceyi değiştirince eski değer saklanır. Kadranda ve karo satırında ▲ ya da
▼ ve "önce Orta" gibi bir yazı çıkar. Yalnız son değişiklik tutulur. Bu sürümden önce yazılmış değerde, ilk kez girilen
alanda, metin değerde ve Excel'den alınan değerde ok çıkmaz. Kasanın oku aylık netten gelir. Gizli bölümün eğilimi de
gizlidir.

**Gidiş.** Oyun tarihi ilerledikçe ülkenin beş göstergesi (istikrar, enflasyon, büyüme, kasa, GSYİH) her ay başında saklanır.
Kadranın altında küçük bir çizgi ve başlangıç değeri durur; dokununca büyük çizgi açılır: "15/01/2026 gününden bu yana: %34,9 →
%37,9 (+3 puan)", en yüksek ve en düşük ay, istenirse bütün aylar. Parmakla, fareyle ya da sağ ve sol ok tuşlarıyla her ay okunur.
En çok son 60 ay tutulur. Herkes yalnız kendisine açık göstergeyi görür: gizli bir bölümün çizgisi gitmez, bölüm sonradan açılsa da
gizliyken geçen aylar boş kalır; haritada gizli duran bir ülke açıklandığında da öyle. Kasa hareketleri gizliyse kasanın çizgisi de gizlidir. Ctrl+Z çizgiyi de geri alır; tarih geri alınıp "Bugünkü hâlleriyle
buradan devam et" seçilirse o günden sonrası silinir. Gerçek verilere geçen ülkenin çizgisi baştan başlar.

**Kriz Masasının düzenlemesi.** Her sayının birimi yanında yazar; "%", "₺" ya da "yıllık" yazmanız gerekmez. Kadranda ve
karo satırında eksi (-) ve artı (+) düğmeleri vardır: derecede bir basamak; yüzdede alana göre (enflasyon ve büyümede
0,5 puan, faizde 0,25); parada ve kişide değerin yaklaşık %5'i. Shift ile tıklamak büyük adım atar, düğmeyi basılı
tutmak hızlandırır. Kalem düğmesi kesin sayı kutusunu açar; kutu yalnız sayı alır, para ve kişide "Bin", "Mn", "Mr",
"Tn" çipleri ölçeği seçer ("12 Mn" yazımı da okunur). Boş alanda kutu yerine "hazır:" çipleri durur: enflasyon için %2,
%6, %15; borç için GSYİH'nin %30'u, %60'ı gibi. Tek dokunuş yazar. Durum ekranının "..." menüsünde
"Kasaya ekle / çıkar…", "Gelir ve giderleri şimdi işle", "Kasa defteri" (kasa hareketlerini açar) ve "Excel'den al…"
durur. Delege ve gözlemci aynı ekranı salt okunur görür: eksi, artı, kalem, hazır çip, kaldıraç ve "..." yoktur.
Telefonda (720 px altı) ekran tek sütundur, kadranlar ikişer dizilir ve düğmeler parmakla basılacak büyüklüktedir.

Değişiklik ayrıca kaydedilmez: yazdığınız alan 600 ms sonra kendiliğinden gider ve yalnız o alanı değiştirir. Siz yazarken
başka biri kredi alır ya da tarihi ilerletirse ikisi de kalır. Bağlantı yokken yazılan saklanır ve bağlantı gelince
gönderilir; bu arada aynı alanı başkası değiştirdiyse yalnız o alan gönderilmez ve haber verilir. Aynı liste satırını iki
kişi değiştirirse son yazan geçer ve ona haber verilir. "Tüm veriler" sayfalarında:

- Büyük sayı yazarken okunur hâli kutunun yanında görünür ("60.000", "= ₺1,2 Mr"); birlik sayısı, esir ve tesis tutarı kutularında da.
- Sayı kutuları binlik ayırıcıyla yazılabilir ("1.500.000", "1 500 000"); Türkçe arayüzde ondalık virgüldür ("12,5").
  Birlik, uçak, esir ve bölme sayılarında iki ayırıcı da binliktir: "60.000" ve "60,000" altmış bindir.
  "12 Mn", "1,5 Mr", "300 B" gibi kısaltmalar da okunur. Sayı olmayan yazı kaydedilmez, kutu "Yalnız sayı" der; açıklama
  için "Komitenin kendi satırları"nı kullanın. Eski komiteden gelen metin değer ("8-12%") olduğu gibi durur,
  "metin değer" diye işaretlenir ve içindeki sayılar tek dokunuşluk düğme olur.
- Öteki alanlardan çıkarılabilen değer (dış ticaret dengesi, işsizlik oranı, çalışan sayısı, bakmakla yükümlü olunanlar
  gibi) "hesaplanan" yazısıyla kendiliğinden gösterilir; isterseniz "Elle yaz" ile üstüne yazarsınız. Oranlar ikonların
  etkisi varsa görünen değerlerle hesaplanır.
- Toplamı 100 olan paylar (yaş yapısı, kentsel nüfus, yabancı sahiplik) kaydırılan tek bir çubuktur; yaşta "Genç",
  "Dengeli" ve "Yaşlı" hazırları vardır.
- Eskiden yazıyla tutulan dört alanın (ortalama ömür, iş günü süresi, kırsal / kentsel nüfus, yerli / yabancı sahiplik)
  artık sayı karşılığı var. Eski yazı silinmez: sayı satırının altında "eski not" olarak durur, "Sayıya çevir" ya da
  "Notu sil" ile kapatılır.
- Dereceler altı bölmeli bir çubuktur: Yok, Yetersiz, Düşük, Orta, Yüksek, Çok yüksek. Seçili bölmeye yeniden basmak
  değeri siler. Toplum sayfasında alanlar katlanır gruplardadır ("Altyapı 5/7"); "Yalnız dolu alanlar" boş alanları
  gizler, "+ Alan ekle" birini geri getirir.
- Listelerde (dış ilişkiler, bölgeler, kabine, siyasi partiler, güvenlik kurumları, olaylar) satır eklenir, silinir,
  yukarı ve aşağı taşınır. Dış ilişki satırına ülke adı yazılırsa (iki dilden birinde, örneğin "Namibya" ya da
  "Namibia") haritadaki ülkeye bağlanır; başka bir ad serbest ad olarak kalır. İlişki puanı 0-10 arasıdır.
- Her alan bölümünün sonundaki "Komitenin kendi satırları" kataloğunda olmayan bilgiyi etiket ve değer olarak tutar.
- Ayarlar (yalnız Kriz Masası): Delegasyon, Gizli bölümler, herkesin okuduğu not ve "Ülke durumunu sil…".

**Gizli kalanlar.** Ülke durumunu Kriz Masası dışındaki herkes görür; eski "Kartı kimler görür?" seçicisi kalktı.
Ayarlar'daki Delegasyon bölümünde seçilen taraflar bu ülkenin delegasyonudur: kartın tamamını ve tesis rakamlarını okur,
düzenleyemez. "Gizli bölümler"de işaretlenen bölümleri yalnız Kriz Masası ve delegasyon görür; ekonomi gizliyse taban
gelir/gider, kasa hareketleri ve borç kalemleri de gizlidir. Refah gizli değilse rakipler istikrarın şu anki değerini
görür, ama nedenini (ikonların etkisini) görmez. Kasa hareketleri listesini (kasa defteri) her zaman yalnız Kriz Masası
ve o ülkenin delegasyonu görür; öteki taraflar kasayı ve borcu yaklaşık görür (kasa 123,4 Mr yerine "~120 Mr", borç 10,72 Tn yerine "~10,7 Tn"). Gizli bir ordunun
gideri böylece ne kasadan ne borçtan okunur; uzun oyunda aylar içindeki gidiş yine kaba bir fikir verebilir. Görmediği ülkenin kartı delegeye gitmez.
Eski komitelerde "Sadece Kriz Masası" ya da "Seçili taraflar" ayarlı kartlar bu sürüm gelince herkese açılır; gizli
kalması gereken bölümü "Gizli bölümler"den kapatın.

Haritadaki bir ikon bir ülkeye bağlanınca o ülkenin durumunu etkiler: aylık gelir ya da gider getirir, istikrar gibi
dereceleri ya da GSYİH, işsizlik gibi sayıları değiştirir. Böyle ikonlara tesis denir. Kriz Masası bir ikonu seçince
ikon panelinde "Ülkeye etkisi" bölümü çıkar. Glifi tanınan ikonda (maden, rafineri, liman, sahra hastanesi gibi) bölüm
bir öneriyle açık gelir: tür ikonun glifinden, ülke ikonun bulunduğu yerden önerilir ve "Tesis yap" türü, ülkeyi ve
türün hazır etkisini tek tıkla koyar. Başka bir tür ya da ülke "Tür ya da ülke başka" altında seçilir. "Tüm veriler"deki
Ekonomi ve kasa sayfasının "Tesisler ve etkiler" bölümünden de tesis konur: türü seçip "Haritaya koy"a basın ve haritaya
tıklayın (ülkesi o kart olur).

Her türün hazır bir etkisi vardır: kamu kurumu genel istikrar +1, maden madencilik +1, huzursuzluk odağı istikrar -1 ve
devlet denetimi -1 gibi. Banka, ticaret merkezi ve "Diğer" türünün hazır etkisi yoktur. Etki düzenleyicide "+ Etki ekle"
ile en çok sekiz etki yazılır: derecede -3 ile +3 arası basamak, sayıda tutar. "Hazır etkiyi koy" türün listesine döner.
Bölümün başındaki yongalar etkileri, "Ülke durumunda şimdi" satırı kartta neyin değiştiğini gösterir. Gelir, gider ve not
"Rakamlar" alt bölümündedir; yeni tesis ülkenin GSYİH'sinden (yoksa taban gelirinden)
hesaplanan "Orta" tutarla doğar. Türün altındaki "Yok / Küçük / Orta / Büyük" düğmeleri bunu tek dokunuşla değiştirir;
ülke durumunda GSYİH yoksa tutar 0'dır ve düğmeler çıkmaz. Huzursuzluk, kaçakçılık, kirlilik ve abluka para kazandırmaz.
Tür değişince hazır boy yeni türe uyar, elle yazılmış tutara dokunulmaz. "..." menüsündeki "Tesisi kaldır" ikonu haritada bırakır, yalnız ülkeye etkisini siler.

Tesisin tek durumu vardır ve ikonun üstteki durum yongalarından seçilir. Çalışan tesis tam etki verir. Hasarlı tesisin
geliri ve etkileri yarıya iner, gideri aynı kalır; yarım basamak dereceyi değiştirmez ("+0,5" yazılır). Yok edilen
("İmha Edildi") ya da planlanan tesisin geliri, gideri ve etkisi yoktur; ikon silinince de etki kalkar. Bölümdeki
"Kapalı" anahtarı tesisi Kriz Masası kararıyla durdurur: gelir, gider ve etki yok. Hasarlı ya da yok edilmiş tesiste
"Onar" düğmesi ikonu Aktif yapar ve eski bir kayıttan kalan tesis hasarını da siler; Kapalı ayarına dokunmaz. Sahibi
değişince, katman silinince, Ctrl+Z'de ve kayıt noktasına dönünce etki kendiliğinden doğru çıkar.

Kriz Masasının kartta yazdığı değer taban olarak kalır ve ezilmez; görünen değer, tabana etkilerin eklenmesiyle çıkan
etkin değerdir. İstikrar kadranı "Yüksek" altında "taban Orta, +1", derece satırı "şu an Yüksek (+1)" gibi yazar. Taban
boşsa ya da metinse etki uygulanmaz ve satır "Taban girilmedi, N etki bekliyor" der.

Kim neyi görür: Kriz Masası tabanı, etkin değeri ve her ikonun etkisini görür. Ülkenin delegasyonu kartın etkin
değerlerini ve kendi ülkesinin ikonlarının rakamlarını ve etkilerini görür; göremediği ikonların etkisi ad ve yer
verilmeden tek bir toplam olarak yazılır. Öteki delegeler, gözlemciler ve sunum ekranı yalnız etkin değeri görür; taban
ve döküm gitmez. Gizli bölümün ne değeri ne etkisi gider. İkonu gören herkes türünü, bağlı olduğu ülkeyi ve durumunu
görür. Delege, ülkeye etkisi olan bir ikonun durumunu değiştiremez, onu taşıyamaz ve silemez.

Haritada etkili ikonun sol üst köşesinde küçük bir rozet durur: sikke paranın, sütun istikrarın yönünü okla gösterir,
öteki derece etkileri tek bir noktadır. Hasarlı tesiste rozetin çerçevesi kesik, yok edilmiş, planlanan ya da kapalı
tesiste üstü çizilidir. İpucu yazıyla anlatır: "Botsvana · ayda +2,6 Mn Rand · Genel istikrar +1 · Hasarlı: yarısı".
Rozeti Kriz Masası ve kendi ülkesinin ikonlarında o ülkenin delegasyonu görür; rakip delege yalnız işgal ve abluka
işaretini görür, sunum ekranı ve "Gözüyle bak" hiçbirini görmez. Rozeti görenler için haritanın sağ üstünde "Etki gözü" düğmesi çıkar: açıkken etkisi olmayan her şey solar.
Yalnız görünümü değiştirir. Bir ikonun değişmesi ya da silinmesi bir ülkenin etkin derecesini ya da aylık netini
değiştirince Kriz Masasına ve o ülkenin delegasyonuna kısa bir bildirim gelir: "Gaborone Üniversitesi hasar aldı:
Botsvana istikrarı Yüksek → Orta". Birden çok değişiklik tek bildirimde toplanır.
Delegasyon savaş yorgunluğunu, toprakla birlikte değişen nüfusu ve ülkesine dokunan yaptırım ya da anlaşmayı da böyle okur.

Aylık gelir ve gider: tesislerin aylık neti ile Ekonomi ve kasa sayfasındaki taban gelir (vergi vb.) ve taban gider
(maaşlar vb.) toplanır; Kasa kadranında "ayda" satırı olarak görünür. Borç kalemi varsa dış borç faizi, bağlı ekonomi
açıksa gümrük ve iç borç faizi de bu toplama girer. Taban gelir ve gider kutusu bugünkü tutarı gösterir, yazdığınız da
bugünkü tutardır; sonraki aylarda fiyatlarla birlikte büyür. Tesis rakamları sahibi olan ülkenin parasıyla yazılır. Bağlı olduğu ülke silinen
tesisin panelinde "Sahibi yok" yazar ve yeni ülkesi listeden seçilir; ülke silinirken pencere kaç tesisin sahipsiz kalacağını söyler.

Kasa oyun tarihiyle kendiliğinden işlenir. Yeni kart o günkü oyun tarihiyle başlar. Tarih ilerleyince (tarih yongası,
onun "+1 gün", "+1 hafta", "+1 ay" düğmeleri ya da "Tarihi ilerlet…") her kartın geçen günleri o takvim ayının gün
sayısına bölünerek sayılır, tutar kasaya eklenir ve "Kasa hareketleri" tablosuna bir satır yazılır. Aynı günler iki kez
işlenmez. Ctrl+Z tarihi ve kasaları birlikte geri alır: arada öteki masa bir ülkeye yazdıysa onun yazdığı kalır, gerisi döner; bir
ülke dönemiyorsa tarih de dönmez ve nedeni yazar. Tarih elle geri alınırsa kasaya dokunulmaz. Böylece tesis sonradan yok
edilse de geçmiş günlerin geliri kaybolmaz. Aralık 3660 günden uzunsa ya da kasa sınırı aşılıyorsa o kart atlanır ve
kısa bir uyarı hangi ülkeler olduğunu söyler. Elle işlemek için Durum ekranının "..." menüsünde "Gelir ve giderleri
şimdi işle" yedek olarak durur. Eski bir kayıttan gelen ve henüz başlamamış kart tarih ilk ilerlediğinde kendiliğinden
başlar; beklemeden başlatmak için "Bugünden başlat" düğmesi vardır. "Kasaya ekle / çıkar…" penceresinde tutar pozitif
yazılır, sonra "Ekle" ya da "Çıkar" seçilir. Kasa sayı değil metin olarak yazılmışsa (örneğin "12 Million Rand / month")
ilk işleme ya da elle hareket 0'dan başlar ve metin yerine sayı yazılır; Ctrl+Z metni geri getirir.

Bir yıldan uzun ileri atlayış önce sorar ve kaç ülkenin kaç yıl işleneceğini yazar. Tarih, ülkelerin işlendiği günün
gerisine yazılınca iki yol sunulur: "Son ilerlemeyi geri al" (son hamleniz tarih ilerletmeyse; kasalar ve değerler de
döner) ve "Bugünkü hâlleriyle buradan devam et" (kasalar kalır, ekonomi yeni tarihten sürer). Pencere kaçırılırsa ülke
durumunda "Ekonomi duruyor" satırı ve aynı düğme durur.

Haritada gizli ülke (birleşen ya da elle gizlenen) Dünya listesinde yer almaz ve tarih ilerleyince işlenmez. Ülke durumu
silinmez: ülke haritaya geri gelince o günkü tarihten sürer, aradaki aylar işlenmez.

Toprakla birlikte ülke durumu da el değiştirir. Her ilin sabit bir nüfus ve GSYİH payı vardır; ülke, elinde tuttuğu yerlerin
toplamıdır. Yayındaki sınır nasıl değişirse değişsin (il ya da toprak aktarmak, bölmek, birleştirmek, geri getirmek, sınırı elle
düzenlemek, ülke çizmek ya da silmek, değişiklikleri sıfırlamak) pay kendiliğinden işlenir; binde yarımdan küçük fark sayılmaz.
Süren bir olay veren ülkenin gelirini kısıyorsa alan ülke de kısılmış geliri alır: toplam şişmez. Olay bitince iki ülke de olaysız gelirine döner. Taslak beklerken ülkelerden biri haritadan
kaldırılırsa pay yine işlenir, masanın seçtiği oran da uygulanır; sonuç önce yayınlayıp sonra kaldırmakla aynıdır.
Toprak geri verilince iki ülke de eski değerlerine döner: arada kur, savaş ya da elle giriş kartları değiştirmiş olsa da gelen kadar
gider. Kimsenin olmayan ya da durumu girilmemiş bir ülkeye geçen toprağın payı ülkenin durumundan düşer, toprak dönünce geri gelir. Durumu girilmemiş bir
ülkeden gelen toprak, o ülkenin resmi verisindeki payı kadar nüfus ve GSYİH getirir. Yalnız masanın gördüğü sınır ve ülke sayılmaz.

Toprak aktar, İl aktar ve Böl pencerelerinde "Ülke durumu da paylaşılsın" kutusu açık gelir. Pencere "Türkiye: nüfusun %1,4,
GSYİH'nin %1,5 kadarı, 1 tesis → Suriye" diye yazar, geçecek nüfusu, GSYİH'yi, kasayı ve borcu gösterir; tek kaydırıcıyla değişir,
kutu kapatılırsa ülke durumları oynamaz. Elle düzenlenen sınırdan sonra ne kadarının geçtiği yazar; "Ekonomiyi değiştirme" yeni
sınırı bırakır, ülke durumlarını eski hâline getirir. Nüfus ve kişi sayıları, GSYİH, kasa, borç, dış ticaret, taban gelir ve gider paylaşılır, alandaki
tesisler geçer. Oranlar ve dereceler yerinde kalır; bağlı ekonomide devir tek başına sarsıntı sayılmaz. Para birimleri
farklıysa kurla çevrilir; kur yoksa para paylaşılmaz ve pencere bunu söyler. Bölmede yeni ülke kendi payıyla, eski
ülkenin derece, oran ve para birimiyle doğar. "Halkı sarssın" işaretlenirse veren ülke kaybın
büyüklüğüne göre bir siyasi sarsıntı yaşar (6 ayda yarıya iner); iki taraf düşmansa ya da ülke savaş yorgunuysa işaretli
gelir. Delegelere açık ülkede durum, sınırla aynı yayında değişir: yayından önce kimse bir şey okuyamaz, atılan taslak iz
bırakmaz. Hepsi tek Ctrl+Z ile geri döner. Arada başka biri iki ülkeden birinin paylaşılan sayılarını değiştirdiyse geri alma bütünüyle
durur ve nedenini yazar: yarısı dönseydi nüfus ve para iki kez sayılırdı.

**Yeni ülke.** Haritada doğan ülke öteki ülkeler gibidir. Bölünse de, illerden kurulsa da, elle çizilse de yayınlandığı an nüfusu, GSYİH'si,
bütçesi, parası, komşuları ve ilişkileriyle gelir; değerler toprağının payından hesaplanır, birkaç ülkeden toprak aldıysa payları toplanır.
Toprağın geldiği ülkenin durumu yoksa pay resmi verisinden alınır. Adını taşıyan bir taraf varsa ülkeyi o oynar. En hızlı yol Sınırlar ›
"Yeni ülke kur": illeri seçin, adını yazın. Elle çizdiğiniz alanın panelinde "Bu alanı ülke yap" düğmesi durur. Paneli ülke panelidir, sol listede "Ülkeler" grubunda durur; haritadaki adına ya da toprağına sağ
tık da ülke menüsünü açar. Ülke çoğaltılamaz, kopyası yapışırsa sıradan bir alan olur. Siliyorsanız onay toprağın ne olacağını sorar: hazır
seçim toprağı, nüfusu ve ekonomisiyle geldiği ülkeye döndürür; "Sahipsiz kalsın" seçilirse değeri toprak yeniden sahiplenilene kadar bekler.
Aynı soru çoklu seçimde, Ctrl+X'te ve katman silerken de çıkar: kaç ülke olursa olsun tek pencere, tek işlem, tek Ctrl+Z. Toprağın geldiği ülke
başka bir ülkeyle birleşip kalktıysa toprak, onun gerisini elinde tutan ülkeye gider. Ctrl+X ile kesilen ülke Ctrl+V ile ülke olarak eski yerine
döner; ekonomisi toprağından yeniden hesaplanır, kabinesi ve notları gelmez (onlar için Ctrl+Z).
Elle sahibi yazılmamış ilin ülkesi, topraklarının çoğunu tutandır. Resmi verisi olmayan yerde (Tayvan gibi) ülke kurulum ekranıyla başlar.

Eski bir komitede toprak değiştiği hâlde ülke durumu değişmemiş olabilir. Açılışta hiçbir şey yeniden hesaplanmaz; ülke penceresinde
"Haritadaki toprağının resmi nüfusu 47 Mn, kartta 60 Mn" satırı çıkar. "Haritaya göre yeniden hesapla" iki sayıyı gösterip onay ister:
nüfus ve GSYİH resmi değerlere gelir, kasa, borç ve ticaret GSYİH ile aynı oranda değişir, oranlar ve dereceler kalır.

İşgal ve abluka kendiliğinden hesaplanır. Bağlı ekonomisi açık bir ülkenin tesisine 15 km'den yakın düşman kara birliği
oradaki dost birliklerden güçlüyse tesis "İşgal altında" olur: gelir ve etki durur, gider sürer. Düşman gemileri limana
100 km'den yakın ve dost gemilerden güçlüyse liman "Abluka altında" olur: gelir dörtte bire iner, ülkenin liman erişimi
geçici olarak düşer. Birlik gidince kendiliğinden biter. Ateşkeste ordular yerinde kaldığı için işgal sürer, abluka kalkar; barışta ikisi de biter. Haritadaki rozette küçük bir bayrak ya da yasak işareti durur (anlamı lejantta yazar),
tesis paneli nedenini ve gelire etkisini yazar, ülke penceresi kaç tesisin işgalde olduğunu söyler. Tesis panelindeki
"Çevredeki birlikler etkilesin" işareti tek tesis için bunu kapatır. Ülkenin delegasyonunun görmediği birlik sayılmaz;
Kriz Masasına "Gizli bir birlik burayı tutuyor" önerisi çıkar ve "İşgal edildi say" ile tek dokunuşla sayılır. Birliği
görmeyen izleyici tesisi eski hâliyle görür. Abluka ikonu bir ülkeye bağlanınca liman erişimini iki basamak düşürür.

**İşgal altındaki il.** Bir ilin içinde düşman kara gücü, ülkenin ve müttefiklerinin oradaki gücünden büyükse il işgal altındadır. Haritada il
taranır ve bayrak alır. İli gerçekte kimse tutmuyorsa ama bir delegasyon karşı tarafın birliğini görmediği için tuttuğunu sanıyorsa masa
"İl işgal altında değil" okur; kimin yanıldığı ve neyi görmediği yazar, il aktarma önerilmez. Sınır değişmez, ülkenin kartına bir şey yazılmaz. Ülke o ilin payı kadar vergiyi alamaz; tutan ülke bunun yarısını
alır, toplamda da en çok kendi vergi gelirinin yarısı kadar. Ekonomisi gizli ülkenin ilinde bu pay ilin resmi GSYİH'sinden hesaplanır:
düşmanı gizli geliri kendi kazancından okuyamaz. Ülkesiz milis tutuyorsa vergiyi kimse almaz. Birlik gidince biter. Aylık dökümde "İşgal
altındaki 3 il" ve "Elde tutulan 3 il" satırları, ülke penceresinde illerin listesi durur; ile dokununca harita oraya gider. Her
delegasyon yalnız gördüğü birliklere göre hesaplanan işgali görür: görmediği bir birliği haritasından da parasından da okuyamaz.
İlin paneli kimin tuttuğunu ve ayda kaç para alınamadığını yazar. "İli aktar → Suriye" il aktar penceresini hazır alıcıyla açar; onaylamadan
toprak değişmez. Kural, yeni hesapları açılmış ülkelerde çalışır (eski komitede ilk tarih ilerlemesinden sonra) ve taraflar
arasında Düşman ya da Ateşkes ilişkisi ister (barış işgali bitirir). İşgal başlayınca ve bitince masaya ve iki ülkenin delegasyonuna tek bildirim gider: hangi il, hangi ülkenin, kim
tutuyor. Delege tutanın adını yalnız lejantta duran bir tarafın rengindeki birliği görüyorsa okur. İl el değiştirince ya da haritada
yeni bir ülke kurulunca bunu gören bütün delegeler adıyla okur. Delegasyon kasasından bir kerede çıkan ya da giren tutarı da bildirimden öğrenir.

Savaş tesise de hasar verir. Uzaktan vuruşun hedefi birliksiz bir tesis olabilir (doğrudan vuruş). Çatışma ve vuruş
raporlarında ateş alan ikonların 2 km içindeki tesisler tam, 8 km'ye doğru azalarak yan hasar puanı alır; tesis
çatışmaya taraf olarak girmez. Rapor penceresindeki "Tesis hasarı" bloğu her tesisin puanını ve sonucunu gösterir. Sonuç
uygulanınca 30 puan tesisi hasarlı, 100 puan ya da zaten hasarlı tesiste 60 puan yok edilmiş yapar; planlanan,
doğrulanmamış ya da yeri değişmiş ikona dokunulmaz. Ctrl+Z bunu sonuçla birlikte geri alır. Savaş sekmesinin denge
ayarlarındaki "Tesislere savaş hasarı" bu hasarı ölçekler: 1 varsayılan, 2 iki kat, 0 kapatır. "Gerçekçi savaş" açıkken (yeni
komitede böyle gelir) çevredeki tesis, aynı ateşle doğrudan vurulsa alacağı hasarın en çok yarısını, yani en çok 50 puan alır: hasarlı
olur ama yıkılmaz. Bir tesisi yok etmek için onu hedef seçin.

Excel'den alma: Durum ekranının "..." menüsündeki (kart yokken kurulum adımlarının altındaki) "Excel'den al…" komitenin
kendi ülke dosyasını (.xlsx) ya da Excel veya Google E-Tablolar'dan kopyalanan tabloyu okur. Politics (alanlar, dış
ilişkiler, bölgeler), Ministries (kabine), Parties (siyasi partiler), Military ("Personnel Status" bloğu: güvenlik
kurumları) ve Status (olaylar) sayfaları tanınır; yoklama (Roll Call) sayfaları ve Military sayfasının birlik bloğu
alınmaz. Etiketler İngilizce ya da Türkçe olabilir; tanınmayan satır "Komitenin kendi satırları"na gider. Önce önizleme
görünür: hangi alanın alındığı, metin olarak alınanlar ve uyarılar. Kartta değeri olan alanlar için "Mevcut değerlerin
üzerine yaz" ya da "Yalnız boş alanları doldur" seçilir; ikincisinde liste satırları sona eklenir, kartta zaten olan
satır ikinci kez eklenmez. Sayı olarak okunamayan değer karttaki sayının yerine geçmez; önizleme "karttaki değer kalır" der. "Ülke durumuna aktar" tek işlemle yazar, Ctrl+Z geri alır. Kasa hareketleri, delegasyon,
gizli bölümler ve not içe aktarmayla değişmez; alınan değerler eğilim oku bırakmaz. Çok büyük ya da bozuk dosya iki
dilli bir nedenle reddedilir.

Yüzde alanlarında hücrenin biçimine bakılır. Excel'de yüzde biçimli bir hücredeki 0,8 %80 olarak alınır. Yüzde biçimi
olmayan hücreye düz yazılmış 0,8 ise %0,8 kalır ve önizlemede "Yüzde biçimi yok" notu çıkar; %80 için hücreye 80 ya da
%80 yazın. Kopyalanan tabloda "80%" ve "%80" 80 olarak okunur. Tutarlarda "300 Mr", "2,5 Mn", "$12.5 billion", "12,5 milyar $",
"1,25E+12" ve eksi yerine parantez "(250.000)" tanınır. "B" tek başına okunmaz: Türkçede bin, İngilizcede milyar demektir.

Dosyadaki para birimi listeden tanınır: "Rand", "ZAR" ya da "R" Güney Afrika randı olur; birden çok paraya uyan ya da
listede olmayan ad yazıldığı gibi kalır. Başka paradaki tutar, iki paranın da kuru biliniyorsa kartın parasına çevrilir
ve önizlemede "Tutar kurla kartın para birimine çevrildi" notu çıkar; bilinmiyorsa metin olarak alınır. Dosyada
"1 ZAR = 0.054 USD" gibi bir kur satırı varsa önizlemede "Kura uygula" düğmesi görünür; siz basmadan kur değişmez. Borç
kalemleri Excel'den alınmaz, yalnız toplam borç alınır. Alanın sınırları dışındaki sayı (günde 500 saat çalışma, iş gücünü aşan
işsiz) alınmaz, önizlemede söylenir. Bağlı ekonomi açıkken alınan değerler şok sayılmaz: ekranda dosyadaki gibi görünür ve
yeni denge olur.

### Para birimi, kurlar, borç ve bağlı ekonomi

Bu bölümdeki her değişikliği yalnız Kriz Masası yapar ve Ctrl+Z geri alır. Delegeler sonucu görür. Buradaki bütün
rakamlar kurgusal örnektir.

#### Para birimi

Ülkenin parası listeden seçilir: kurulumda ya da "Tüm veriler" altında Ekonomi ve kasa sayfasındaki "Para birimi"
düğmesinden. Listede 155 para birimi var (dolaşımdaki ulusal ve bölgesel paralar ile IMF kredileri için XDR). Kod, ad,
simge ya da ülke adıyla aranır; ülkenin kendi parası "Önerilen" başlığında en üsttedir. Kurgusal bir ülke için
"+ Kurgusal para oluştur" ad, simge, üç harfli kod ve kur sorar.

Bir para komitede ilk kez seçilince ya da o parayla ilk borç girilince resmi başlangıç kuru kendiliğinden yazılır.
Kaynak: U.S. Treasury Reporting Rates of Exchange, 30 Eylül 2026. 144 paranın (dolar dahil) kuru bu kaynaktandır.
Beşinin kuru (PAB, BTN, FKP, GIP, SHP) bağlı olduğu paranın resmi 1:1 sabit kurundan gelir. Kalan altısı (AWG, KPW, MOP,
VED, XDR, XPF) için başlangıç kuru yoktur; ekran "kur yok" der ve kuru Kriz Masası belirler. Program kur tahmin etmez,
çalışırken internetten kur çekmez.

Eski komitelerde elle yazılmış ad ("Rand") olduğu gibi durur. O ülkede kur ve dövizli borç kapalıdır;
"listeden seç: ZAR?" çipine basınca açılır. Para zaten kodla yazılmışsa ("ZAR") ama kuru yoksa kur tahtasındaki satırda
"Resmi başlangıç kuru" düğmesi çıkar, tek tık yeter.

#### Kurlar

Kur tahtası Gelişmeler sekmesindeki Dünya bölümünün "Kurlar" sekmesidir. Her satırda para, kuru ("1 $ = 40 ₺"), son
değişim ve parayı kaç ülkenin, kaç borç kaleminin kullandığı yazar. Delege ve gözlemci yalnız gördüğü bir ülkenin ya da
borcun kullandığı paraları ve Kriz Masasının elle eklediği, gizli hiçbir yerde kullanılmayan paraları okur. Gizli bir
ülkenin ya da gizli bir borcun parası onlara gitmez; ülke ya da borç açılınca satır da gelir. Satıra dokunan Kriz
Masası iki ayrı eylem bulur:

| Eylem | Ne yapar | Ne zaman kullanılır |
|---|---|---|
| **Kuru belirle** (sessiz) | Yeni kur olduğu gibi kabul edilir, ekonomi sarsılmaz | Senaryoyu kurarken, yanlış kuru düzeltirken |
| **Kur şoku** (ekonomiyi sarsar) | Para birden değer kaybeder ya da kazanır; enflasyon, ihracat ve ithalat etkilenir, etki 6 ayda yarıya iner | Oyunda kriz çıkarken |

İki eylemde de dövizli borcun yükü yeni kurla hesaplanır. Şokun enflasyon ve ticaret etkisi yalnız bağlı ekonomisi açık
ülkede görülür. Şok çipleri -%20 ile +%20 arasındadır, "Özel" başka bir yüzde alır; üstüne gelince sonucu önceden söyler
("-%20: 1 $ = 50 ₺ olur; Türkiye dış borcu +%25"). Şok çipleri Durum ekranının "Faiz, gümrük, ücret ve kur" bölümünde de vardır. Satırdaki
"Yeni denge" kalan şok etkisini sıfırlar.

- "Çift ayarı" iki para arasındaki kuru doğrudan yazar: "1 EUR = 55 TRY". Soldaki para oynar; soldaki dolar ise sağdaki.
  Bu da sessizdir.
- "Çevirici" herkese açıktır ve hiçbir şeyi değiştirmez: tutarı ve iki parayı seçin, karşılığı yazar.
- "+ Para ekle" henüz kimsenin kullanmadığı bir parayı tahtaya koyar.

Kur iki yoldan oynar: Kriz Masasının kararıyla ve tarih ilerlerken kendiliğinden. Her ay başında, bir parayı kullanan ve
ekonomisi bağlı ülkelerin enflasyonu ile doların enflasyonu arasındaki fark kadar para değer kaybeder ya da kazanır. Birden çok
ülke kullanıyorsa GSYİH'si büyük olanın payı büyüktür. Doların enflasyonu yılda %2 sayılır, ABD'nin bağlı ekonomisi varsa
onunki okunur. Reel faizi düşen, istikrarı azalan ya da borcunu ödeyemeyen ülkenin parası biraz daha hızlı değer yitirir; euro gibi
ortak paralar bundan etkilenmez. Bu kayma şok sayılmaz, satırda "son ay, kendiliğinden" yazar; açık satır nedenini söyler. Dolar ve bağlı
ülkesi olmayan para yerinde durur. Kriz Masası kuru her zaman elle değiştirebilir.

%5'ten büyük değişiklikte herkese kısa bir bildirim gider. O parayla borcu olan ülkenin delegasyonu ve Kriz Masası borç yükünün ne kadar değiştiğini de okur.
Ay başında birden çok para kayarsa hepsi tek cümlededir, delegenin kendi parası önce yazar.

#### Dövizli borç

Durum ekranındaki Borç bölümünde her borç ayrı bir kalemdir ve kendi parasında durur: 100.000 dolar borç, kur ne olursa
olsun 100.000 dolardır. Ülkenin parasındaki karşılığı, aylık faizi ve borcun GSYİH'ye oranı kurla birlikte anında
değişir. Türkiye'nin yıllık %6 faizle 100.000 dolar borcu olsun:

| | 1 $ = 40 ₺ | 1 $ = 50 ₺ (-%20 şok) |
|---|---|---|
| Borcun karşılığı | ₺4.000.000 | ₺5.000.000 |
| Aylık faiz | ₺20.000 | ₺25.000 |

- "+ Yeni borç al": para, tutar, faiz, vade ve alacaklı çiplerden seçilir, yazı yazılmaz. "Borcu al" tutarı o günkü
  kurla kasaya ekler.
- Alacaklı bir kurum ya da durumu girilmiş bir ülke olabilir. Ülke seçilince para onun kasasından çıkar; faiz, ödeme ve vadesi
  gelen anapara da onun kasasına girer. İki kasa aynı işlemde oynar, Ctrl+Z ikisini birden geri alır. Alacaklı ülkenin Borç
  bölümünde "Verilen borçlar" yazar. Var olan kalemin alacaklısını değiştirmek kasalara dokunmaz. Borçlu ile alacaklı birleşince
  aralarındaki borç kapanır. Alacaklı ülke silinip toprağı geri dönerse alacağı da toprağın çoğunu alan ülkeye geçer, borçlu o ülkeyse borç
  kapanır; toprağı sahipsiz kalırsa borç alacaklısız sürer.
- "+ Var olan borcu kaydet": senaryo başlarken zaten duran borç içindir. Kasaya dokunmaz, borç toplamına ve faize girer; ülkenin alışılmış borcu
  sayılır, istikrarı düşürmez.
- "Öde": %10, %25, "Tamamı" ya da ayarladığınız tutar o günkü kurla kasadan düşer. Kasa yetmiyorsa uyarır ama
  engellemez.
- "Kaydı sil": yanlış girilen kalemi siler. Kasa ve kasa defteri değişmez.

Bölümün özet satırında aylık faiz, bu yıl ödenecek anapara ve bu yıl yenilenecek borç ayrı yazar. Ödenecek olan kalemlerin bu
yılki vadesidir ve günü gelince kasadan düşer. Kaleme bölünmemiş borcun yıllık payı ise yenilenir: kasadan düşmez, borç aynı
kalır.

Kasa bitince aylık açık iç borca yazılır; boşalan kasa tek başına istikrarı indirmez. İstikrarı borcun yükü indirir. Yük, toplam borcun GSYİH'ye
oranının ülkenin alışılmış oranını aşan kısmıdır. Alışılmış oran başlangıçtaki borç ve başlangıç açığıyla birikecek olan borçtur; fiyatlar ve ekonomi
büyüdükçe birlikte oynar. 15 puanı geçince istikrar bir, 40 puanı geçince iki basamak iner; faizin gelirdeki payı da ayrıca sayılır. Yük 60 puanı ya
da faiz gelirin yarısını geçince borç veren kalmaz: açık kasadan düşer, kasa eksiye iner ve ülke sonunda borcunu ödeyemez. Borç bölümü "Ek borç yükü"
satırında yazar. Elle ya da bir ödemeyle eksiye inen kasa, borç bulunabiliyorsa her ay başında en çok bir aylık gelir kadar iç borca döner. Önceki
sürümde açılmış bir komitede ülkenin ilk ay başındaki borcu alışılmış sayılır; hiçbir sayı o gün sıçramaz.

GSYİH'si girilmemiş ülkede yük gelire göre ölçülür, eşikler aynıdır. İhracat ve ithalat orada da fiyatları ve büyümeyi izler. Yıllık gelir GSYİH'nin dörtte biri sayılır; GSYİH'si sonradan silinen ülkede silindiği
günkü pay kullanılır, yük o gün değişmez. O ülkede geliri elle değiştirmek ordu giderini, dış desteği ve yükü oynatmaz. Gelir de boşsa aylık gider kullanılır. İkisi de boşsa yük ölçülemez: kasa borç yazılmadan eksiye iner. Ekran GSYİH
tahmini göstermez, yükün neye göre ölçüldüğünü yazar. Böyle bir ülke GSYİH'si bilinen ülkeyle birleşirse ya da ona toprak verirse payı gelirinden
hesaplanır ve toplam GSYİH'nin yanında "oyun hesabı" yazar. Geliri de gideri de boşsa hiçbir şey hesaplanmaz, pencere bunu söyler.

Borç tavanı her ay başında ekonomiyle birlikte büyür. GSYİH'ye oranı böylece yerinde kalır, yüksek enflasyon tavanı eritmez.

Eksi kasa da borçtur. Toplam borca girer, bağlı ekonomi açıksa ülkenin faizini işletir. Altı aylık geliri aşınca "Borcunu
ödeyemiyor" uyarısı çıkar, faize beş puan eklenir (enflasyonun altında da kalmaz), istikrar ve hizmetler bir basamak daha iner.

Ödeyememenin sonucu ay başında başlar. Dış borcun faizi ödenmez, kalemin tutarına eklenir; vadesi gelen anapara bir yıl ertelenir.
Alacaklı ülkenin kasasına para girmez, onun ekranında kalemin yanında "ödenmiyor" yazar. Ülkenin parası değer yitirir, fiyatları artar,
büyümesi 1,5 puan düşer ve istikrarı bir basamak daha inebilir. Eksi kasa 24 aylık gelirden büyümez: üstü ödenmeyen giderdir ve kamu
hizmetini düşürür. Eksi kasa dört aylık gelirin altına inince ülke yeniden öder.

Kriz Masası Borç bölümündeki "Borcu yapılandır" ile ülkeyi bu durumdan çıkarabilir: dış kalemlerin faizi yarıya iner ve vadesi beş yıl
uzar, eksi kasa faizi yarıya inen iç borca yazılır, kasa sıfırdan başlar. Tek işlemdir, Ctrl+Z geri alır. Delege uyarıyı okur, düğmeyi
görmez.

Faiz, vade, alacaklı ve not sonradan değişir; para ve tutar değişmez, tutar yalnız ödemeyle azalır. Kuru olmayan
paradaki kalem toplama girmez ve "kur yok" diye işaretlenir. "Kaleme bölünmemiş borç" satırı ülkenin kendi parasındaki
eski toplam borçtur, kaleme çevirmeniz gerekmez.

#### Ülkeden ülkeye para

Ülke penceresinde "Başka ülkeye para ver…" iki ülkeyi, türü (hibe ya da borç), para birimini ve tutarı sorar; borçta faiz ve vade de seçilir. Para
verenin kasasından düşer, alanın kasasına o günkü kurla girer; pencere iki kasanın öncesini ve sonrasını gösterir. Borçta kalem, alacaklısı yazılı
olarak doğar. Verenin kasası boşsa para onun iç borcuna yazılır, yetmiyorsa kasa eksiye iner; pencere hangisinin olacağını söyler. Kasası boş alanın
kasası bu tutarla açılır. Tek işlemdir, Ctrl+Z iki ülkeyi birlikte geri alır. İki ülkenin delegasyonu kendi kasa hareketlerinde satırı okur;
görmediği bir devletin adı "Gizli devlet" diye yazar. Bu arada öteki masa kasalardan birini oynattıysa Ctrl+Z yalnız bu ödemeyi geri alır.

#### Bağlı ekonomi

Bağlı ekonomi açıkken değerler birbirini etkiler. Faizi artırın: enflasyon düşer, büyüme yavaşlar, işsizlik artar.
Gümrük gelir getirir ama fiyatları artırır, ithalatı ve ihracatı azaltır; istikrar ile yolsuzluk büyümeye, büyüme işsizliğe, GSYİH vergi gelirine
yansır. Öteki alanlar da boşta durmaz:

| Bu değişince | Şunlar oynar |
|---|---|
| Asgari ücret | Ortalama ücret, enflasyon, işsizlik, çalışma koşulları |
| Ulaşım, demiryolu, enerji, iletişim | Büyüme; enerji ayrıca enflasyon ve ihracat |
| Tarım, maden, imalat, liman, dış ilişkiler | İhracat, oradan büyüme ve işsizlik; tarım ayrıca enflasyon ve kıtlık riski, imalat büyüme |
| Yıkım: altyapı ve üretim derecelerinin toplam kaybı | GSYİH o gün küçülür (basamak başına %1,5, en çok %40), işsizlik artar; derece dönünce geri gelir |
| Yeni ya da kaybedilen tesis | GSYİH ve istihdam; tesislerin neti GSYİH'nin %15'ini aşınca üstü yarım sayılır |
| İhracat | Büyüme, işsizlik, vergi geliri |
| İthalat | Azalınca büyüme ve vergi geliri düşer, fiyatlar artar, kıtlık riski büyür |
| Taban gider | Kesilince kasa rahatlar; sosyal hizmetler, eğitim ve büyüme düşer |
| Politika faizi | Enflasyon ve büyüme hemen; iç borcun faizi yavaş, farkın yılda yaklaşık dörtte biri. Faizi indirmek fiyatları, artırmanın düşürdüğünden daha sert iter; büyümeye katkısı da yaklaşık 15 ayda söner. Düşük faiz, düşük vergi ve harcama büyümeyi birlikte en çok 1,5 puan artırır |
| Gümrük | Gelir, fiyatlar, ithalat ve ihracat; artan her puan ihracatı %0,6 kısar. %40'ın üstünde ithalatı da iki kat kısar, gelir artık artmaz |
| Kasa ve borç yükü | İstikrar ve sosyal hizmetler: alışılmışı aşan borç GSYİH'nin 15 puanını geçince bir, 40 puanını geçince iki basamak düşürür. Borç veren kalmayınca eksiye düşen kasa da düşürür |
| Borcun GSYİH'ye oranı | Başlangıçtakini 25 puandan çok aşınca yatırımcı güveni düşer, yeni borç pahalanır; borç tavanı da aşıldıysa iki kat |
| Enflasyon | Büyüme, ücretler, derece kuralları; ay başlarında kur. Eksiyse (deflasyon) büyüme düşer. %10'un üstündeyken kasanın ya da borç yükünün düzelmesi istikrarı artırmaz |
| Su dağıtımı | Temiz su ve kıtlık riski, oradan beslenme, salgın riski ve bebek ölümü |
| Yargı, sınır güvenliği, devlet denetimi | Yolsuzluk, kaçakçılık, zorla çalıştırma, vergi geliri |
| Eğitim, çocuk işçiliği | Okuryazarlık (yavaş, ayda 0,3 puan), oradan büyüme |
| Doktor, hastane, karantina, konut | Salgın riski, bebek ölümü, ortalama ömür; konut ayrıca yangın riski |
| Nüfusun birden değişmesi (göç, kayıp) | GSYİH, iş gücü ve vergi geliri aynı yönde; kamu gideri daha yavaş izler |
| Yaş yapısı, bakmakla yükümlü olunan | Kamu gideri, iş gücü |
| Bölge istikrarı, kaçakçılık, kıtlık, çalışma koşulları | Genel istikrar; istikrardan da yatırım ve büyüme |
| Savaş yorgunluğu (asker ve sivil kaybı) | Büyüme ve yatırımcı güveni düşer, fiyatlar biraz artar; büyük kayıpta istikrar. Barışta 180 günde yarıya iner |
| Siyasi sarsıntı (toprak kaybı, seçim, hükümetin düşmesi, darbe girişimi) | Büyüme, yatırımcı güveni, istikrar; aynı hızla söner. Darbe girişimi devlet denetimini de düşürür |
| Ordunun büyümesi | Aylık nette "Ordu" gideri, iş gücü, büyüme. Ordu, ülkeyle hangi sırayla bağlanırsa bağlansın gideriyle gelir ("Birliğin gideri"); eski komitede ülke ilk tarih ilerlemesine kadar eskisi gibidir ve o gün haritada olan ordu bütçede sayılır |
| Liman erişimi | İthalat da ihracat gibi; abluka altındaki liman bunu düşürür |
| Vergi | Gelir bir yana; büyüme, yatırımcı güveni ve istikrar öbür yana. Aylık geliri girilmemiş ülkede kol işlemez, harcama kolu da aylık gider girilmeden |
| Kamu harcaması | Gider ve enflasyon; sosyal hizmetler, eğitim ve büyüme |
| Salgın riski | Artınca büyüme düşer; sağlık, nüfus ve gider zaten izler |
| Hükümet desteği (hükümetteki partilerin oranı) | İstikrar, devlet denetimi ve yatırımcı güveni |
| Yaptırım, ticaret anlaşması | Karşı tarafın büyüklüğüyle orantılı ihracat ve ithalat; ticaretin %30'undan çoğu giderse istikrar da sarsılabilir |
| Başka ülkelerin çöküşü | İhracat: büyük ekonominin çöküşü herkesi, komşunun ve anlaşmalı ülkeninki daha çok etkiler. Ekonomisi gizli ülke sayılmaz |
| En üst dereceye çıkan kıtlık ya da salgın | Nüfus: ay başında can kaybı |
| Başka ülkeye verilen borç | Faizi ve vadesinde anaparası alacaklının kasasına girer |
| Çöken ya da savaştan yorulan komşu | Mülteci gelir: nüfus, kamu gideri ve sosyal hizmet yükü. Gelenler önce işsizdir, uyum sağladıkça çalışır ve üretir |
| Hazır olay (petrol şoku, gıda krizi, salgın, durgunluk, grev, kapanan ticaret yolu, afet, bereketli yıl) | Fiyatlar, büyüme, ticaret, gelir ve ilgili dereceler; etki karta yazılmaz, zamanla söner. Petrol alan kaybeder, satan kazanır |

Tek ama çok büyük bir şok dengeli ülkeyi de sarsar: paranın %30'dan çok değer kaybetmesi, enerjinin üç basamak düşmesi ya da salgın
riskinin "Çok yüksek"e çıkması istikrarı bir basamak indirir.

Savaşın, ordunun ve ülkeler arası bağların payını denge ayarlarındaki "Savaşın ülkelere etkisi" ölçekler: Kapalı, Az (yarısı), Hazır,
Çok (iki katı). Ülkeler arası borç bu ayara bağlı değildir: para iki kasada her zaman birlikte oynar. Eski bir komitede bu yenilikler ilk tarih ilerlemesiyle başlar; o güne kadar hiçbir sayı oynamaz.
Yıkımın, ödeyememenin, borç oranının ve dünya ekonomisinin payı o ülkede ilk ay başından sayılır; o güne kadarki yıkım ve borç başlangıç kabul edilir.

İşgal altındaki tesis ve il ile abluka altındaki liman da hesaba girer (kuralları "Ülke durumu ve ekonomik tesisler" bölümünde).
Taraflar arasında Düşman ilişkisi ve tarafın ülkesi gerekir.

Tek bir küçük değişiklik ülkeyi uçuruma sürüklemez: yakın çevresini oynatır ve orada söner. Yalnız kabine, parti ideolojisi, olay satırları ve eski
metin alanları hiçbir şeyi oynatmaz; ekranda "yalnız bilgidir" yazar. Kriz Masasının yazdığı değer denge sayılır ve silinmez, ekranda dengenin üstüne gelen sonuç görünür. Bu yüzden
açtığınız an hiçbir değer oynamaz; tek istisna etkisi süren bir kur şokudur.

- Yeni kurulan ülkede açık başlar. Eski komitelerdeki ülkelerde kapalıdır, "Aç" demedikçe hiçbir şey değişmez. "Aç"
  düğmesinin yanında aylık netin nasıl değişeceği yazar, çünkü açılınca iç borç faizi ve ordunun gideri de eklenir.
- Boş bir alanı ilk kez doldurmak sarsıntı değildir: yazdığınız değer o an denge sayılır. Bölge istikrarı
  ve güvenlik kurumları listesine ve dış ilişkilere serbest bir adla satır eklemek ya da silmek de öyle. Haritadaki bir ülkeyle ilişki ise satır yokken
  nötrdür: 5'ten başka bir puan vermek değişikliktir, etkisi durumu olan bütün ülkelere bölünür. Dolu bir değeri değiştirince etkiler başlar.
- "Yeni denge" ("Diğer işlemler" içinde): ekrandaki değerler yeni başlangıç olur, etkiler bundan sonra buradan ölçülür. Aylık net aynı kalır.
- "Bağlı ekonomiyi kapat" ("Diğer işlemler" içinde, onay sorar): bağ payları kalkar, oranlar ve dereceler Kriz Masasının yazdığı değere döner. Geçen zaman geri gitmez: GSYİH ve nüfus kaldığı yerde durur; gelir, gider, ücretler ve dış ticaret de bugünkü fiyatlarla kalır.

#### Siyaset: partiler, seçim, kabine

"Tüm veriler" altındaki Siyaset sayfasının üstünde hükümetin desteği durur: hükümetteki partilerin toplamı ve çubuğu. Her
partinin desteği tek kaydırıcıyla verilir, "Hükümette" işareti partiyi hükümete alır. Destek 30 puan oynayınca devlet
denetimi bir basamak oynar, istikrar da etkilenir; 45 puanlık düşüş istikrarı iki basamak indirir. Yatırımcı güveni desteği her puanda
izler. Hiç oran girilmemiş ülkede bu bağ çalışmaz.

- "Seçim…": oyları ve yeni hükümeti girersiniz. "Hükümet düştü…": yeni hükümette kimlerin olduğunu seçersiniz. İkisi de tek
  işlemdir: hükümeti değiştirir, Olaylar'a bir satır yazar ve siyasi sarsıntı başlatır (seçimde 20, hükümet düşünce 45 puan).
  Sarsıntı büyümeyi ve yatırımcı güvenini düşürür, 180 günde yarıya iner. Ctrl+Z üçünü birden geri alır.
- Kabine koltuk koltuk durur. Hazır görev düğmesi ("Savunma Bakanı") yeni koltuk açar; adı yazılmamış koltuk "Boş koltuk"
  görünür. Hazır görevlerin adı iki dilde okunur.
- Dış ilişki puanı iki ülkede birden yazılır: Türkiye'de Suriye 3 olunca Suriye'nin listesinde Türkiye de 3 olur. İki ülkenin de
  durumu girilmiş olmalıdır. Haritaya bağlı her ülke bir karodur: puan kaydırıcıyla değişir, adına basınca ülke değiştirilir. Listede yalnız yazdığınız ilişkiler
  durur; ötekiler "12 ülkeyle ilişki nötr (5/10)" satırındadır, açıp kaydırınca karo olur. Karoyu silmek ilişkiyi nötre döndürür. "Dış ilişkiler" bölümü gizli olan ülkenin puanı, bölümü açık olan ülkeye yazılmaz.

#### Yaptırım, ticaret anlaşması ve mülteci

Dünya listesindeki her karonun altında ve ülke durumu penceresinde "Yaptırım uygula" ve "Ticaret anlaşması" düğmeleri vardır.
Karşı ülkeyi seçersiniz, yaptırımda yönü de ("uygular", "hedef olur", "karşılıklı"); iki ülkenin dış ticaretinin ne kadar
oynayacağı onaylamadan önce yazar. Yaptırım hedefin ihracat ve ithalatını uygulayanın büyüklüğüyle orantılı azaltır (bir ülke en
çok %25, hepsi %60), uygulayan da biraz kaybeder. Anlaşma iki tarafın ticaretini en çok %15 artırır. Aynı iki ülke arasında
yaptırım ile anlaşma birlikte durmaz: yenisi eskisini kaldırır. Yaptırım uygulayan ya da gören ülke başka bir ülkeyle birleşip haritadan
kalkınca yaptırım kalan ülkede sürer; ülke geri getirilince eski hâline döner. Yaptırım sürerken hedef ülke yeni pazarlar bulur: kaybettiği ihracatın
üçte biri yaklaşık iki yılda geri gelir.

İki ülkenin tarafları Düşman olunca Kriz Masasına bir kez "Ticareti kes" önerisi gelir. "Hayır" derseniz o çift için yeniden
sorulmaz.

İstikrarı "Yetersiz"e ya da "Yok"a düşen veya savaştan çok yorulan ülkeden her ay başında komşularına mülteci gider (nüfusun binde biri
ya da üçü; sürdükçe azalır, iki yılda yarıya iner). Başlangıçta zaten o derecede olan ülke göç vermez. Bir komşu
ayda nüfusunun en çok binde 5'i kadarını alır, kalanı yurt dışına gider. Tarih ilerleyince Kriz Masası kısa bir özet görür; kaç
kişinin barındırıldığı gittikleri ülkenin Durum ekranında yazar.

#### Hazır olaylar

Gelişmeler sekmesindeki Dünya bölümünde ve ülke durumu penceresinde "Olay başlat" düğmesi vardır; yalnız Kriz Masası görür.
Açılan pencerede hiçbir şey yazmadan üç seçim yaparsınız:

1. Olay: petrol şoku, gıda krizi, salgın, küresel durgunluk, büyük grev, ticaret yolunun kapanması, doğal afet, darbe girişimi,
   para krizi, göç dalgası, dış yardım ya da bereketli yıl.
2. Ağırlık: Hafif, Orta, Ağır.
3. Ülkeler: bir ya da birkaç ülke; petrol şoku, gıda krizi, salgın ve bereketli yıl "Bütün dünya" için de başlatılabilir. Küresel
   durgunluk hep bütün dünyayı etkiler.

"Ne olacak?" en çok etkilenen altı ülkede enflasyonun, büyümenin, istikrarın, aylık netin, gerekiyorsa kasanın, kurun ve nüfusun
nereye gideceğini oklarla yazar; istikrar önümüzdeki iki ay içinde ineceği ya da çıkacağı derecedir. "Başlat" tek işlemdir, Ctrl+Z bütününü geri alır. Yalnız bağlı ekonomisi açık ülke etkilenir
(dış yardım, afetin kasadan çıkan gideri, para krizi ve göç dalgası dışında); seçim hiçbir ülkeye işlemiyorsa pencere nedenini yazar. Bağlı ekonomisi
kapalı eski ülkeler adıyla yazılır; ülkenin ekranındaki "Aç" düğmesiyle açılır.

Süren olay Dünya bölümünde kart olarak durur: adı, ağırlığı, nerede olduğu ve kalan etkisinin çubuğu. Oyun tarihi ilerledikçe etki
söner, biten olay listeden kendiliğinden düşer; "Bitir" hemen bitirir. Altı ay içinde yeniden başlatılan para krizi yarım işler, önizleme bunu yazar. Para krizlerinin toplam kaybı paranın gerçek değerinin beşte dördünde durur; kuru elle yeniden belirlerseniz bu sınır baştan başlar. Dış yardım, para krizi, göç dalgası ve darbe girişimi bir kez
işlenir, listede durmaz. Oyun tarihi girilmemişse olay siz bitirene kadar sürer.

Olay başlayınca çıkan bildirimdeki "Bülten yaz", bülten kutusuna kısa bir haber metni koyar. Metin kendiliğinden gitmez: düzenler,
kimlerin göreceğini seçer ve gönderirsiniz.

#### Neden?

Etkilenen her değerin yanında bir "?" düğmesi vardır. Açılan "Neden?" penceresi sayıyı satır satır açıklar: Kriz Masası
tabanı, tesis etkisi, kurun, faizin ya da gümrüğün payı, en altta ekrandaki değer. Satırların toplamı o değere eşittir.
Altında değerin neyden etkilendiği ve neyi etkilediği yazar. Kriz Masası bir değeri buradan "Sabitle" ile dondurur;
bağlı ekonominin payı o değere artık uygulanmaz.

#### Tarih ilerleyince

- Her ülkede aylık net kasaya işlenir. Borç kalemi varsa faizi de düşer, vadesi gelen borç kasadan tek seferde ödenir.
- Bağlı ekonomi açıksa GSYİH büyüme ve enflasyonla, nüfus artış hızıyla değişir; fiyatlar ve nüfus arttıkça kamu gideri
  büyür. Ücretler alışılmış enflasyonu kendiliğinden izler, beklenmedik enflasyona ise gecikmeyle yetişir: arada alım
  gücü düşer.
- Her ay başında on altı derece en çok bir basamak oynayabilir. İstikrar, sosyal hizmetler ve eğitim kasaya, enflasyona ve
  işsizliğe bakar; yolsuzluk ve kaçakçılık yargıya ve sınır güvenliğine; salgın, kıtlık, beslenme, konut ve yangın riski
  suya, tarıma ve sağlık hizmetine. Çoğunda tek bir küçük kötüleşme yetmez, iki neden birikince derece oynar. Durum
  düzelince dereceler geri gelir. Toplam kayma iki basamağı geçmez (yalnız istikrar, borcunu ödeyemeyen ve savaştan en çok yorulan ülkede
  birer basamak daha inebilir); "Neden?" hedefi önceden söyler ("Hedef Düşük: ay başında bir basamak iner.").
- Süren kur şokunun etkisi azalır; kurun kendisi ay başlarında kayar. Uzun bir atlayışta da her ayın faizi
  ve vadesi o ayın kuruyla işlenir.
- Kuru olmayan paradaki borç kaleminin faizi ve vadesi işlenmez, kısa bir uyarı hangi ülke olduğunu söyler.

Sonuç kısa bir bildirimle gelir (kasa farkı, dış faiz, değişen derece, GSYİH) ve Durum ekranında "Son tarih ilerlemesi"
başlığında durur. Ekonomi küçülürken fiyatlar yüzünden büyüyen GSYİH yazılmaz, "ekonomi küçülüyor" yazar. Ctrl+Z tarihi,
kasaları, borçları, kurları ve dereceleri birlikte geri alır (bu arada başka bir Kriz Masası sekmesinin bir ülkeye yazdığı kalır; geri dönemeyen
bir ülke varsa tarih de dönmez ve nedeni yazar); delegeler "Oyun tarihi geri alındı" bildirimini görür. Tarih geri giderse hiçbiri
değişmez.

#### Kim neyi görür

| | Kriz Masası | Ülkenin delegasyonu | Öteki delegeler ve gözlemciler |
|---|---|---|---|
| Kur tahtası ve çevirici | değiştirir | okur | okur (gizli yerde kullanılan paralar dışında) |
| Ekrandaki değerler | değiştirir | okur | okur (gizli bölümler dışında) |
| Borç kalemleri | değiştirir | okur | ekonomi gizli değilse okur |
| Toplam borç, aylık faiz, bu yılın anaparası | görür | aynı sayıyı okur | ekonomi ve kasa hareketleri gizli değilse okur; borç ve faiz yaklaşık ("~") |
| Aylık net dökümü, "Neden?", tarih özeti | görür | görür | görmez |
| Savaş yorgunluğu | görür | nedenleriyle görür | ekonomi ve kasa hareketleri gizli değilse sayıyı okur |
| Ordunun büyümeye ve iş gücüne payı | görür | görür | görmez (gizli birlik anlaşılmasın) |
| Yaptırım ve ticaret anlaşmaları | değiştirir | iki ülkeyi de görüyorsa okur | iki ülkeyi de görüyorsa okur |
| Anlaşmalar ve kararlar | yazar, bitirir | masa ona açtıysa okur | masa ona açtıysa okur |
| Yaklaşan işler, hatırlatmalar | kullanır | görmez | görmez |
| Vergi ve kamu harcaması | değiştirir | okur | ekonomi gizli değilse okur |
| Siyasi sarsıntı, barındırılan mülteci | görür | görür | görmez |
| Süren olayların listesi | başlatır, bitirir | görmez; kendi ülkesinin "Neden?" dökümünde payını okur | görmez |
| Kaldıraçlar, "Aç", "Yeni denge", "Bağlı ekonomiyi kapat", "Sabitle" | kullanır | yok | yok |

Delegasyonun aylık net dökümünde tesisler tek toplamdır: göremediği bir tesis varsa payı bu toplamın içindedir, adı ve
yeri yazmaz. Gizli bir bölümden gelen etki öteki izleyicilere hiç gitmez; onların gördüğü enflasyon bu yüzden Kriz
Masasınınkinden biraz farklı olabilir. Kur tahtası herkese açık olduğu için bir paranın ay ay kayması, ekonomisi gizli ülkenin
enflasyonu hakkında fikir verir.

### Uzun oturumlar: kayıt, yedek, devam

Komiteler saatlerce, günlerce sürebilir; hiçbir şeyi elle kaydetmeniz gerekmez.

- **Veri klasörü.** Aşağıda `data/` diye geçen klasör `%LOCALAPPDATA%\ZorbyMap\data`'dır; OneDrive onu eşitlemez, böylece
  kayıtlar dosya kilidine takılmaz. macOS'ta `~/Library/Application Support/ZorbyMap/data` (daha önce
  `~/.local/share/zorby-map/data` kullanılmışsa orası), Linux'ta `$XDG_DATA_HOME/zorby-map/data` ya da
  `~/.local/share/zorby-map/data`. Başlatıcı açılışta yolunu yazar. Eski sürümler komiteleri proje klasöründeki `data`
  altında tutuyordu: bu sürüm ilk açılışta onları yeni yere kopyalar, her dosyayı boyut ve SHA-256 ile karşılaştırır, eski
  klasörü değiştirmeden yedek olarak bırakır ve içine nereye taşındığını yazan bir not koyar. Kopya tutmazsa o açılışta eski
  klasörle çalışılır ve bir sonraki açılışta yeniden denenir. Yeni yerde zaten komite varsa hiçbir şey birleştirilmez.
- **Her değişiklik anında kaydedilir.** Her oturum `data/sessions/` altında bir dosyadır. Üst barda "Kaydedildi 14:32"
  yazar. Siteyi kapatıp günler sonra açtığınızda komite olduğu gibi durur; şifreler de geçerlidir.
- **Kaldığınız yerden devam.** Giriş ekranındaki "Kaldığınız yerden devam edin" kartları bu tarayıcıda girdiğiniz
  oturumları gösterir; çoğu zaman tek tıkla girersiniz.
- **Otomatik yedek.** Değişiklik olan her oturum 10 dakikada bir `data/backups/` altına yedeklenir. Son 24 saatin bütün
  yedekleri ve 7 güne kadar her saatin bir yedeği saklanır; en yeni 10 yedek hep kalır, bir günden uzun aradan önceki son yedek de yeniden başlayınca 30 gün daha durur. **Geçmiş** sekmesindeki "Otomatik yedekler"den herhangi birine
  geri dönebilirsiniz; oyun tarihi, gün saati ve hava da o güne döner. Geri dönmeden önce o anki hali de kaydedilir.
- **Dosya başka bir programdayken.** Yedekleme, virüs taraması ya da OneDrive bir komitenin dosyasını o an kilitli
  tutuyorsa dosya bozuk sayılmaz ve hiçbir şeye dokunulmaz: komite arka planda yeniden denenir, giriş ekranı nedenini
  yazar, dosya açılınca komite kendiliğinden gelir.
- **Bu bilgisayardaki ikinci yedek**. Veri klasörü silinir ya da bozulursa elde ayrı bir kopya kalsın diye
  sunucu, ev klasörünün kökündeki `Zorby Map Yedekleri` klasörüne (Linux'ta `~/zorby-map-yedekler`) bütün komiteleri
  taşıyan tek bir zip yazar: açılışta, değişiklik oldukça en çok 30 dakikada bir, komite arşivlenmeden ya da silinmeden
  önce ve düzgün kapanışta. Her yedek yazıldıktan sonra baştan sona geri okunup doğrulanır; değişiklik yoksa yeni dosya
  yazılmaz. Son 24 saatin hepsi, 30 gün günde bir, 6 ay haftada bir tutulur; toplam en çok 2 GB, en az 5 yedek hep kalır
  (2 GB dolarsa son iki yedek ve önceki üç günün en yenileri) ve komiteler toplu silinirse son dolu yedek korunur. Süreler
  uygulamanın kullanıldığı zamana göre sayılır: bilgisayarın saati kaysa da eski yedekler bir anda silinmez. Okunamayan bir
  dosya yedeği durdurmaz: yedek o dosyasız alınır, Kriz Masası uyarılır ve dosya okunur olunca yeniden alınır; eksik yedek tam
  yedeğin yerini almaz. Değişiklik yokken son yedek açılışta ve günde bir yeniden okunur, diskte bozulmuşsa yenisi alınır.
  Diskte 500 MB'tan az yer kalacaksa yazılmaz ve Kriz Masası uyarılır.
  Kriz Masası son yedeğin saatini "Kaydedildi" ayrıntısında görür; klasör yolu yalnız sunucunun kendi bilgisayarından
  açılan oturumda yazar, delegeye hiçbiri gitmez. Yedekte şifre özetleri vardır, kurulum anahtarı yoktur; giriş
  jetonlarının özetleri oturum dosyalarından ve yanlarındaki `.bak`, `-eski-`, `.bozuk-` kopyalarından çıkarılır (ayrıştırılamayan
  dosyada metinden, elden geldiğince). Dosyayı paylaşmayın.
- **Yedekten geri yükleme.** Veri klasöründe hiç komite yoksa başlatıcı en yeni yedeği geri yüklemeyi sorar. Elle: siteyi
  kapatıp "Nomos Map Yedekten Geri Yükle" (`.bat`, `.command`, `.sh`) dosyasını çalıştırın ya da `node tools/yedek.mjs`
  (`liste`, `geri-yukle <dosya ya da no>`, `simdi`; `--dry-run` ne yapılacağını yazar, hiçbir şey yazmaz). Dolu veri klasörü
  ezilmez: onaylarsanız aynı yerde `data-onceki-<zaman>` adıyla kenara alınır; ona dönmek için site kapalıyken `data`
  klasörünün adını değiştirip kenardakinin adını `data` yapın. Eski proje klasöründeki `data/` henüz taşınmadıysa araç onu
  kullanır. `npm test`, ortamda kalıcı tanımlı `ZORBY_BACKUP_DIR` ve `ZORBY_DATA_DIR` değişkenlerini yok sayar. Yeni bilgisayara taşımak için yedek dosyasını oradaki yedek klasörüne kopyalayıp geri yükleyin. Sunucu
  (Docker, VPS) kurulumunda bu yedek kapalıdır; orada `tools/yedekle.sh` yolu sürer (`docs/YAYIN.md` 7). Bir komitenin dosyası bozulmuş ve otomatik yedeği
  kalmamışsa giriş ekranı "şifre hatalı" yerine bunu yazar; o komiteyi ikinci yedekten geri yükleyin.
- **Kayıt noktaları.** Geçmiş sekmesindeki "Kayıt noktası al" haritanın o anki hâlini adıyla saklar (ör. "Kayıt 3");
  "Bu kayda geri dön" ile ona dönersiniz. Dönüşü herkes tek satırla okur: bağlı olan o an, bağlı olmayan sonraki girişinde bir kez. Kaydın adını yalnız Kriz Masası görür. Ülke durumları ve kurlar da kayıttaki hâline döner; kurların kayda girmediği
  eski bir kayıtta bugünkü kurlar kalır. Her kayıt noktası `data/snapshots/` altında ayrı bir dosyadır; sayısı arttıkça
  kayıt yavaşlamaz. En çok 50 kayıt tutulur: dolunca önce en eski otomatik kayıt ("Geri yükleme öncesi") düşer; otomatik kalmadıysa en eski
  elle alınan silinir ve pencere adını önceden söyler. Eski sürümlerin verdiği adlar ("Tur 3 sonu") olduğu gibi kalır.
- **Komiteyi şablon olarak kopyalama.** Kriz Masası hesap menüsünde "Öteki dosya işlemleri" altındaki "Şablon dosyası
  indir (.zorby)…" ile bu komitenin haritası yeni bir komite için dosyaya alınır. Katmanlar, öğeler (gizliler gizli
  kalır), ülke değişiklikleri, ülke durumları ve kurlar, birlik kataloğu, taraflar (ordu ve ilişki), denge ayarları,
  kayıtlı görünümler ve hazır güncellemeler gelir. Girişler, günlük, bültenler, kayıt noktaları, çatışma raporları ve
  taraf girişlerinin ya da silinmiş girişlerin çizdiği öğeler gelmez; ordusu olmayan taraflar (ör. basın, gözlemci) da
  gelmez. "Seçili taraflar" görünürlüğü olan her şey "Sadece Kriz Masası" olur. Oyun öncesi birlik sayıları için kaynak
  olarak ilk kayıt noktasını seçin. Dosya giriş ekranındaki "Proje dosyasından aç" ile açılır: komite adını ve Kriz
  Masası hesabını yazarsınız, yeni komite yeni bir katılım koduyla kurulur. Oyun tarihi eklenmezse kurlar bugünkü
  değeriyle yerleşmiş sayılır (süren kur şoku kapanır) ve borç vadeleri boş gelir. Tarih eklenirse ilk ilerletmede o ay da işlenir.
- **Kronoloji.** Kriz Masası hesap menüsünde "Öteki dosya işlemleri" altındaki "Kronoloji indir (.html)…" komitenin bültenlerini,
  anlaşmalarını, sınır değişikliklerini ve seçimlerini zaman sırasıyla tek bir HTML dosyasına indirir. "Yalnız herkese açık olanlar"
  kipi delegelerin bugün görebildiklerini içerir ve dağıtılabilir: herkese açık olmayan anlaşma, gizlenmiş ülkenin sınırı ve gizli
  siyaset bölümünün seçimi yazmaz. Geri alınan işlem ve yayınlanmamış taslak hiçbir kipte yazmaz. Sınır ve seçim satırları bu sürümden
  sonra yapılan işlemler için çıkar. "Kriz Masası arşivi" kipi hazır olayları, gizli bültenleri, kayıt noktası adlarını, çatışma özetlerini ve bilançoyu
  da içerir; dosyanın adı ve başı bunu söyler, delegelere verilmez. Görseller küçük boyutta, konum bilgisi silinerek
  gömülür. Dosya internet istemez, tarayıcıda açılır ve yazdırılabilir.
- **Arşivle ve sil.** Hesap menüsündeki "Komiteyi arşivle" komiteyi `data/archive/` altına kaldırır; giriş ekranındaki
  "Arşivdeki komiteyi aç" ile Kriz Masası bilgilerinizle geri gelir. "Komiteyi sil" komitenin adını yazmanızı ister ve
  dosyaları `data/trash/` altına taşır; oradan elle kurtarılabilir.
- **Bu sürüme geçiş.** Eski sürümde kaydedilmiş komitelerin kayıt noktaları ilk açılışta ayrı dosyalara taşınır; her komitenin eski
  dosyası önce `data/migration-backup/` altına kopyalanır ve silinmez. Bu sürümle açtıktan sonra eski bir sürümü aynı
  `data` klasörüyle çalıştırmayın: eski sürüm yeni biçimdeki kayıt noktalarını geri yükleyemez.
  Eski sürümden açık kalmış tarayıcı sekmeleri güncellenen sunucuya bağlanamaz (bağlantı el sıkışması değişti):
  güncellemeden sonra herkesten sayfayı bir kez yenilemesini isteyin.
- **Proje dosyası.** Hesap menüsündeki "Proje dosyasını indir" bütün oturumu tek bir `.zorby` dosyasına yazar, isterseniz
  şifreler (AES-GCM). Giriş ekranındaki "Proje dosyasından aç" ile başka bir bilgisayarda da açılır; kullanıcı adları ve
  şifreler geçerli kalır. Çok kayıt noktası olan büyük komitede dosya 40 MB sınırını aşabilir: pencerede "Kayıt noktaları da dosyada olsun" işaretini
  kaldırın. Dosyada okunamayan kayıt varsa atlanır ve yeni kodun altında sayısı yazar.

### Savaş simülasyonu

Sol paneldeki **Savaş** sekmesi yalnız Kriz Masasına görünür. Delegelere taraf listesi, ilişki, puan ya da rapor gitmez.

Ordusu olan taraflar **Taraflar ve ilişkileri** bölümünde kendiliğinden listelenir; aralarındaki ilişkiyi yazılı düğmeyle
seçin: dost, tarafsız, ateşkes ya da düşman. Dört ve daha çok tarafta tarafsız çiftler "Tarafsız ilişkiler" katındadır. Taraf oyundaki güçtür: haritadaki birlikler onun ordusudur, delegeler onun
girişiyle (kullanıcı adı ve şifre) katılır. Taraf eklemek ve giriş açmak Taraflar sekmesinin işidir (buradaki "Taraf ekle" de
aynı pencereyi açar). Ad, renk, giriş bağları ve esirler bölümün altındaki kapalı başlıktadır.

Sonra **Birlik kataloğu** bölümünde birlik türlerini tanımlayın. Adı siz verirsiniz (T-64, F-16, Leopard), kategorisini
seçersiniz. Her kategori kendine uygun 0-100 puanları sorar: can, hasar, hız, zırh, menzil, manevra, gizlilik, keşif ve
benzerleri. Çarpan ve menzili değiştirebilirsiniz; savaş değeri bunlardan hesaplanır. Sıfırdan oluşturma ("Kategoriden
başlat") her kategoride bugünkü gibidir.

İsterseniz **Hazır katalogdan ekle** ile hazır bir türden başlayabilirsiniz. Katalog 1950'den 2026'ya, Batı ve Doğu
bloklarından, 26 kategorinin hepsinde yaklaşık 980 kayıt içerir ve oyun puanlarıyla gelir. Pencerede kategori, blok, "şu
yılda hizmette" yılı, dönem aralığı, üreten ülke ve adla süzer (arama üreten ülkenin adını da bulur), değere, ada ya da yıla göre sıralarsınız. Satıra basınca
kayıt işaretlenir; sağdaki küçük ok kısa tanımı ve puanları açar. Seçtiklerinizi tek seferde eklersiniz; komitede zaten olan kayıt yeniden eklenmez ("Yine de
ekle" denmedikçe). Eklenen tür sıradan bir türdür: puanlarını, çarpanını, menzilini ve adını sonradan değiştirebilirsiniz.
Tür, eklendiği andaki arayüz dilinde adlandırılır; Çoğalt ile yapılan kopya katalog bağı taşımaz.
Katalog gerçek teknik veri içermez; puanlar oyun değeridir ve ölçüsü `docs/katalog/STANDART.md` belgesindedir. Bir ikona
birlik satırı eklerken listedeki **Katalogdan seç…** aynı pencereyi tek seçimle ve ikonun kategorisiyle süzülü açar (tank ikonunda yalnız tanklar; "Bütün
kategoriler" hepsini getirir). Burada satıra basmak seçer ve ayrıntıyı açar, çift tıklama ya da Enter ekler.

Bir ikona tıklayıp sağ panelden tarafını seçin ve birlik satırları ekleyin (ör. 500 piyade, 50 tank). Bir ikon tek bir
kişi değil geniş bir birlik sayılır. İkonu görebilen taraf ona tıklayınca birliklerin adını, türünü ve sayısını görür; puanlar gizli kalır. "Birlik listesini delegelerden gizle" ile o ikonun listesini kapatabilirsiniz.

Savaş sekmesindeki **Yeni çatışma** ya da ikonun sağ tık menüsündeki **Çatışma başlat** ile iki kuvveti, duruşlarını (taarruz, savunma, mevzide) ve adım sayısını seçin. Motor sonucu puanlardan
ve gerçek coğrafyadan hesaplar: yükseklik farkı, eğim, görüş hattı, mesafe, engebe, şehir ve su. Yüksekte olan avantajlıdır,
siper piyadenin kaybını azaltır, sırtın ardındaki birlikler önce düşük etkiyle ateş eder ve adımlar geçtikçe birbirini bulur.
Hedefleme kuralları kategoriye bağlıdır: MANPADS ve hava savunması yalnız havayı, ATGM önce araçları vurur, makineli tüfek
piyadeye etkilidir, tank karadaki her şeyi hedefler. Topçu, füze gemisi, uçak ve hava savunması menzilleri içinde çatışmaya
katılır. Gizlilik keşfi açık farkla geçerse uçak görülmez, fark küçükse daha az görülür ve daha az ateş alır.
Penceredeki "Kabaca güç" çubukları o anki seçimi motora birkaç kez denettirir: duruş, arazi, menzil, silah eşleşmesi, tahkimat,
cephane, ikmal, tecrübe ve hava sayılır; bir şeyi değiştirince yenilenir. Çubuğun ipucu neyin sayıldığını yazar. Şans sayılmaz:
iki çubuk birbirine yakınsa sonuç dönebilir.

Çatışma penceresindeki **Birlikleri temas mesafesine yaklaştır** kutusu işaretli gelir. İşaretliyken Taarruz duruşundaki
kuvvetin tahkimatsız kara ikonları karşı ikonlara atış menziline kadar ilerler, bir çatışmada en çok 300 km. Sonuçları
haritaya uygulayınca ikonlar yeni yerlerinde kalır. Düz yolu 2 km'den uzun suyla kesilen ikon kara üzerinden dolaşan bir
yol arar; bulursa o yoldan yürür (yol 300 km sınırına sayılır), bulamazsa ilerlemez. Yalnız karargâh, ikmal ya da
elektronik harp birliğinden oluşan ikonlar ilerleyen dost ikonları menzillerinde tutacak kadar arkadan gelir ve cephenin
gerisinde kalır. Tahkimatlı ikon ve gemi taşıyan ikon ilerlemez; rapor nedenini yazar. İhtiyata ayrılan ikona yürünmez. Kutu kapalıyken hiçbir ikon oynamaz: doğrudan
atışlı birlikler 15 km'den (temas mesafesi) uzaktaysa ateş edemez ve pencere bunu simüle etmeden önce söyler. Bir tarafın
görebildiği ikon, o tarafın göremediği bir hedefe yürüyecekse pencere ve rapor uyarır. Çünkü ikonun yeni yeri gizli
hedefin konumunu ele verir.

**Denizden çıkarma.** İlerleme yolu denizden geçiyorsa pencerede "Denizden çıkarma" kutusu belirir. İşaretlerseniz birlik suyu
geçip karşı kıyıya çıkar. İlk üç adımda ateşi zayıf, kaybı fazladır. Geçiş yoluna 60 km'den yakın düşman gemisi kaybı daha da artırır, dost gemi
azaltır. Kutusuz kalmış bir raporda "Denizden çıkarma ile yeniden simüle et" düğmesi aynı işi görür.

**Geri çekilme.** Kırılan yanın birlikleri için raporda "Kırılan birlikler geri çekilsin" kutusu açık gelir; son seçiminiz komitede
hatırlanır. Sonuç uygulanınca birlik karşı ikonlardan en az 10 km uzaklaşır. Harita uzaktan bakıyorsa mesafe ikon boyuna göre artar, en
çok 40 km olur. Denize ya da başka bir düşmanın yanına çekilmez. Yer yoksa birlik yerinde kalır ve rapor bunu söyler; tahkimatlı birlik ile şehir
ve tesis ikonları da kıpırdamaz. Çekileceği yerin yanında delegesinin görmediği bir düşman varsa birlik yine yerinde kalır: başka yöne dönseydi
gizli birliğin yeri anlaşılırdı. "Haritada göster" okları çizer. Hepsi uygulamayla aynı adımdadır, tek Ctrl+Z ile döner.

Çatışma başlatmadan da vurabilirsiniz. Obüs, roketatar, savaş veya füze gemisi, savaş uçağı ya da bombardıman uçağı olan bir
ikona sağ tıklayıp **Uzaktan vur** deyin (ya da hedefe sağ tıklayıp **Bu hedefi uzaktan vur**), menzildeki hedefi ve salvo
sayısını seçin. "Gerçekçi savaş" açıkken (yeni komitede böyle gelir) hedefin ve 15 km çevresindeki dostlarının topçusu, roketatarı ve
gemisi, menzili yetiyorsa yerden ve denizden vuranlara cevap verir (uçakla, uçak gemisinin hava grubuyla ya da kamikazeyle vurana değil); vuranı gören bir radar cevabı iki katına çıkarır. Pencere "Karşı ateş bekleniyor" diye
adlarını önceden yazar. Kapalıyken hedefteki kara birlikleri karşılık veremez. Yerdeki uçaklar da vurulur. Uçak gönderirseniz saldırı biçimini
seçersiniz: **Uzaktan** uçak hedefe 40 km kala füze ve güdümlü bomba bırakır, etkisi uçağın isabet puanına bağlıdır (100 puanda tam etki),
MANPADS ve uçaksavar ulaşamaz, uzun menzilli SAM ulaşır. **Yakından** tam isabet verir ama kısa menzilli hava savunması da ateş eder. **Radar avı** daha uzaktan atar ve ateşi önce radara sonra SAM'a yöneltir: radar düşerse hava savunması
yalnız kendi keşfiyle görür; radar ve SAM dışındaki birliklere karşı zayıftır. Bölgedeki düşman savaş uçakları uçuşu karşılamaya kalkar ve
bombalar erken bırakılır; yanına eskort savaş uçağı koymazsanız bombardıman uçakları korumasız kalır, rapor hava üstünlüğünün
kimde olduğunu yazar. Menzildeki düşman hava savunması siz seçmeden ateş eder; pencere bunların adını ve hedefin kendi hava savunmasını simülasyondan önce gösterir, rapor sessiz kalanın nedenini yazar.
Cephanesi biten ikonun önleme uçakları kalkmaz, MANPADS ve uçaksavarı ateş etmez; SAM'i ve radarı görmeye devam eder, SAM
ateş edemez. Pencere, cephanesi biten vurucu ikonu da simülasyondan önce yazar.
Havan ve MANPADS yalnız normal çatışmada ateş eder. Denizaltı, "Gerçekçi savaş" açıkken uzaktan vurabilir: yalnız denizdeki birliği,
birliksiz tesisi ve şehri. Aynı ayarla helikopter, İHA ve denizaltı 40 km içindeki denizaltıyı arar.
Birliği olmayan bir şehir ya da başkent ikonu da vurulabilir: sağ tıklayıp **Uzaktan vur** deyin. Şehrin kendisi hasar almaz;
rapor yalnız sivil kaybı ve çevredeki tesislerin hasarını yazar.

Rapor, her birlik satırı için öncesi, sonrası ve kaybı, etkenleri ve adım günlüğünü gösterir. Sonuçta küçük bir şans payı
vardır; "Yeniden simüle et" aynı orduları yeniden dövüştürür. **Sonuçları haritaya uygula** kayıpları ikonlardaki sayılara işler. Rapor açıkken
ikonun yeri ya da birlik sayısı değişmişse uygulama reddedilir, yeniden simüle etmeniz gerekir. İlişkisi düşman olmayan
taraflar (dost, tarafsız, ateşkes) için penceredeki uyarıda **Düşman yap** ilişkiyi değiştirir
(seçiminiz yerinde kalır, Ctrl+Z geri alır); ilişkiye dokunmadan denemek için "Bu ilişkiye rağmen simüle et" kutusunu işaretleyin.

**Sonuçları haritaya uygula** sonucu hemen kaydeder, sonra çatışmayı herkesin haritasında oynatır: mermiler, füzeler, patlamalar,
uçaklar. Sekmeyi kapatsanız da sonuç kalır. İkonlar animasyon bitene kadar eski yerinde ve sayısında görünür; "Atla" yalnız sizin
ekranınızda bitirir. Ctrl+Z beklemez, geri alınca animasyon herkeste durur. Delege yalnız görme izni olan ikonlardaki ateşi görür; gizli bir
topçunun yeri belli olmaz, yalnız düşen mermi görünür. Simülasyon sonuçları kimseye gitmez, "Haritada izle" animasyonu yalnız
sizin ekranınızda oynatır.

Kazanan birlik karşı tarafın ülkesine ait bir ildeyse uygulanmış raporda "Ver: Kırşehir → Suriye" gibi bir düğme durur: "İl
aktar" penceresi o il ve o alıcıyla açılır. Siz onaylamadan sınır değişmez. Ülkesi olmayan kazananda düğme yoktur.

Uygulanmamış rapor listede "Uygulanmadı" işareti taşır. Haberi "Bültene gönder" ile yollarsanız metin kutuya Türkçe ve İngilizce
iki paragraf olarak gelir; uzun adlı büyük koalisyonlarda yinelenen adlar "ABD ve müttefikleri" biçiminde kısalır, sonuç, toplam kayıp ve
esir sayısı hep yazılır. Bildirimdeki "Sonuçları uygula" düğmesi sonucu haritaya yazar. Çatışmadan sonra üst üste binen birlikler (karşı taraf da aynı taraf da) ekranda yan yana açılır; kayıtlı yerleri
değişmez, yakınlaşınca kendi yerlerinde görünürler.

**Toplu bakım.** Çoklu seçimde, komutanlık panelinde ve uygulanmış raporda "Hepsini ikmal et", "Hazır olanları onar" ve "Yaralılar
dönsün" düğmeleri çıkar; yapacak işi olmayan düğme görünmez. Her biri tek işlemdir ve tek Ctrl+Z ile döner. Bildirim kaç birliğin
etkilendiğini, kaçının neden atlandığını yazar (ikmal hattı kesik, onarımı sürüyor, birlik listesi dolu).

**Savaş ülkelere işler.** Raporun başındaki "Ülkelere etkisi" bölümü, uygulamadan önce her ülkede ne olacağını yazar: ölenler,
savaş yorgunluğu, büyüme ve istikrarın ay başında düşüp düşmeyeceği. Asker kaybı birliğin giderini ödeyen ülkeden (seçilmemişse
tarafın ülkesinden), sivil kayıp ise
yerleşimin bugünkü haritada bulunduğu ülkeden düşer; yaralı ve esir yalnız yorar, kazanan daha az yorulur.
Yok olan tank, uçak ve geminin mürettebatı da asker kaybıdır (tankta 4, savaş uçağında 1, savaş gemisinde 200 kişi; oyun
katsayısıdır) ve yitirilen teçhizat ülkeyi ayrıca yorar. İnsansız hava aracında ve onarılacak araçta kişi kaybı yoktur. "Sonuçlar ülkelere
işlensin" kutusu açık gelir, kaldırırsanız yalnız harita değişir. Uzaktan vuruş ve cephe savaşı da aynıdır. Ctrl+Z hepsini
birlikte geri alır; arada tarih ilerlemiş ya da öteki masa ülkenin durumunu değiştirmiş olsa da yalnız savaşın payı döner.
Ülke penceresinin Durum ekranında "Savaş yorgunluğu" kadranı görünür ve barışta söner.

Tarafın ülkesi Taraflar sekmesindeki kartta yazar: "Ülkesi: Suriye (kendiliğinden)". Uygulama onu girişlerin delegasyonundan ya da
tarafın adından bulur; "Değiştir" ile başka ülke ya da "Ülkesi yok" seçilir. Yeni taraf penceresinde de "Ülkesi" sorulur. Delege bu
bağı görmez.

**Birliğin gideri.** Haritadaki her birliğin aylık bir gideri vardır. Birliği seçince sayıların sonunda "aylık gider", altında "Türkiye
öder (tarafının ülkesi)" yazar. "Değiştir" ile başka bir ülke ya da "Ülkesi yok (milis)" seçilir; her ülkenin altında ona ayda kaça geleceği
durur. Çoklu seçimde özetin altında ülke ülke toplam aylık gider yazar; aynı iş "Giderini kim öder?" düğmesindedir. Savaş kaybı ve takviye bedeli de seçilen ülkeye yazılır; işgal ve
ilişkiler tarafa göre kalır. Delegeler seçimi görmez.

Gider türe, birliğin puanına ve ülkenin kişi başı gelirine bağlıdır: T-55 M1A2'den, MiG-15 F-22'den ucuzdur; aynı asker zengin ülkede daha
pahalıdır. Maaşlar ülkenin geliriyle, bakım dolarla gider, bu yüzden kur şokunda ordu pahalanır. Onarımda ve iyileşmede bekleyenler ile
gemideki uçaklar sayılır; planlanan ve imha edilen birlik sayılmaz. Sayılar oyun değeridir. Katalog satırında ve ikon koyarken de birimin
aylık gideri yazar. Ülke durumu girilmemiş ya da bağlı ekonomisi kapalı ülkede panel nedenini söyler.

GSYİH'si girilmemiş ülkede ordunun gideri "oyun hesabı" ile yazılır: ülkenin geliri ve nüfusundan, gelir de boşsa birliklerin dolar tutarından
bulunur ve kasadan düşer. Önceki sürümde açılmış bir komitede bu gider ilk ay başında başlar; o güne dek hiçbir sayı oynamaz. Kasası, geliri ve gideri
boş ülkede gider yazılmaz.

Ülke penceresinde "Ordunun dökümü" en pahalı beş türü ve toplamı gösterir, yalnız Kriz Masasında; ülkenin delegasyonu yalnız toplamı görür.
Eski komiteden gelen ülkede o gün haritada olan birlikler "zaten bütçede" sayılır; "Tamamını gidere yaz" onları da gidere ekler.
Resmi gideri bilinen ülkede ordunun altında "Resmi gider savunmayı zaten içeriyor" ve Dünya Bankası'nın oranı yazar; haritadaki ordu bunun üstüne eklenir.
Asker taşıyan bir ikon "Ülkeye etkisi" bölümünde tesis olarak da işlenebilir; gelirsiz başlar.

**Takviye et.** Birlik panelindeki ve çoklu seçimdeki düğme hazır büyüklükler sunar: +%25, +%50 ve çatışmada verilen kayıplar
için "Eksikleri tamamla" (uçak gemisinde düşen hava araçları da kapasite içinde yerine konur). Pencere bedeli ve kasanın ne olacağını yazar; kasa yetmezse uyarır, engellemez. Bedel
birliğin türüne ve puanına göredir; pencere aylık giderin ne kadar artacağını da yazar. Kasası boş ülkede bedel iç borca geçer. Askerler iş
gücünden ayrılır.
Ülkesi olmayan ya da bağlı ekonomisi kapalı taraf bedelsiz takviye alır; sayıyı elle yazmak da bedelsizdir.

**Oyun tarihi ve koşullar.** Haritanın üstündeki çipe tıklayıp oyun tarihini GG/AA/YYYY olarak girersiniz (1/3/2027 de olur),
saati (gündüz, gece) ve havayı (açık, yağmurlu, sisli, fırtınalı) seçersiniz. Tarih satırının altındaki "+1 gün", "+1 hafta"
ve "+1 ay" düğmeleri tarihi tek basışta ileri alır; ay eklenince gün ayın son gününe kırpılır (31 Ocak + 1 ay = 28 Şubat).
Tarih hiç girilmemişse bu düğmeler pasiftir. Kasalar bu yolla da işlenir. Herkes çipi anında görür, değiştiremez. Gece ve kötü
hava çatışmayı etkiler: gece doğrudan ateş ve gözle görme zayıflar, yağmur ve sis uçakları ve topçuyu yavaşlatır, fırtınada uçaklar
zor kalkar.

**Birliğin durumu.** İkonun Birlikler bölümünde, yalnız Kriz Masası için:
- *Tahkimat:* Siper gelen ateşi %25, savunma ağı %40 azaltır; çatışmada da uzaktan bombardımanda da geçerli. Çatışma
  penceresindeki "Mevzide" duruşundan ayrıdır, ikisi birlikte işler. Birliği gören taraf ikonda kalkan rozeti ve "Siperde" yazısı görür.
- *Cephane:* Çatışmada ateş, çatışma başındaki cephaneyle hesaplanır; "Gerçekçi savaş" kapalıysa çatışma boyunca düşmez, açıksa uzun
  çatışmada azalır (aşağıda). Ateş edilen her adım için
  harcama sayılır; rapor yeni değeri gösterir, sonuç uygulanınca ikona yazılır ve bu harcama sonraki çatışmayı etkiler:
  raporda "cephane 0" yazan obüs bir sonraki çatışmada ateş edemez. %30'un
  altında ateş zayıflar, cephane bitince hava savunması, topçu ve gemi ateş edemez, uçak kalkmaz. "İkmal et" doldurur.
  "İkmal hattı kesik" işaretli birlik zayıflar ve ikmal alamaz.
- *Kuşatma:* İkmal hattı kesik birlik oyun tarihi ilerledikçe erir: günde 2 cephane ve 1 moral puanı kaybeder. Morali düşen birlik
  daha zayıf ateş eder, kuvveti daha erken kırılır. Cephanesi bitince ya da morali %40'a inince Kriz Masası ikonda beyaz bayrak ve
  "Teslim olabilir" yazısı görür; delegeler görmez. Kendiliğinden teslim olmaz. Hat açılınca erime biter, gün sayısı sıfırlanır.
  Yanındaki "Teslim al" düğmesi kimin teslim aldığını sorar (kuşatan taraf hazır seçilidir) ve kaç esir yazılacağını gösterir. Birlik
  haritadan kalkar, aylık gideri durur, askerleri ve araçlarının mürettebatı esir defterine yazılır. Tesis ya da şehirdeki birlik
  teslim olunca yeri haritada kalır. Tek Ctrl+Z geri alır.
- *Çevrilen birlik:* 30 km içinde, dört yönün en az üçünde daha güçlü düşman kara birliği olan ve dışarıdaki bir dost birliğe
  ulaşamayan birlik çevrilmiş sayılır. Birliğin panelinde ve Savaş sekmesinin başında "İkmalini kes" düğmesi çıkar; tarih
  ilerleyince ya da sonuç uygulanınca yeni çevrilen birlik bildirilir. İkmali yalnız siz kesersiniz, delegeler hiçbirini görmez.
- *Deneyim:* Acemi, Tecrübeli, Kıdemli, Elit. Ateş edip sağ çıkan birlik her iki çatışmada bir kademe yükselir.
- *Onarım:* Kaybedilen araç, uçak ve gemilerin bir kısmı onarılabilir kalır; "N aracı onar" ile geri gelirler.

**Sivil kayıp ve haber bülteni.** Şehre yakın vuruşlarda rapor tahmini sivil kaybı ve hangi tarafın ateşinden geldiğini yazar.
Rapordaki haber bülteni metnini "Kopyala" ile alıp komiteyle paylaşabilirsiniz.

**İstihbarat.** Taraf eklerken açılan giriş o tarafa bağlıdır; bağı Savaş sekmesindeki "Girişler" satırından (giriş ve grup) değiştirebilirsiniz. "Sensörlerle tara" tarafın
radarlarının, SAM'lerinin, gemi ve İHA'larının gördüğü düşman ikonlarını listeler; "Girişlerine göster" ikonu o girişlere açar.
Böyle açılan ikonda birlik sayıları tahmini görünür ("~200"). İkonda gizli olmayan bir birlik (tank, piyade, gemi) varsa ikon
görülür; tek gizli uçak yanındaki tankları saklamaz. Yalnız gizli birliklerden (uçak, denizaltı) oluşan ikonun yanında
çatışmada adım başına görülme şansı yazar.

Tarama seçenekleri taramanın neye bakacağını belirler: temas keşfi (15 km içindeki ikonlar birbirini görür), gözle keşif
(MANPADS ve uçaksavar), çatışmadaki gibi tarama (karıştırılan ya da cephanesiz sensör görmez), dost tarafların
sensörleri, ilişkisi Tarafsız ya da Ateşkes olan taraflar. Sonucun altındaki tarama raporu görülmeyen ikonları nedeniyle, tarama
dışında kalan ikonları ve hiç taranmayan taraf çiftlerini listeler. "Girişlerine göster" onay penceresi kimin neyi
göreceğini yazar. Açıklama ve görsel yalnız kutu işaretlenirse gider; kutu yalnız o açılışın girişlerini etkiler, ikonun
daha önce açıldığı girişler olduğu gibi kalır. "Menzilleri haritada göster" sensörlerin menzil halkalarını yalnız sizin
ekranınızda çizer (kimseye gitmez, kaydedilmez). Daha önce açılmış ama artık hiçbir sensörün görmediği ikonlar tarama
sonucundaki "Açık ama artık görülmüyor" listesinde durur. Açılışı oradan ya da ikonun Özellikler panelindeki "İstihbarat
açılışını geri al" ile geri alırsınız. Açılmış bir ikonu çoğaltırsanız kopya açılışı
taşımaz: kopyayı yalnız açılıştan önce görenler görür.

Son bilinen konum. Kriz Masası bir istihbarat açılışını geri alırken onay penceresinde "Son bilinen konumu bırak"
kutusunu işaretleyebilir (varsayılan işaretsiz; kutu yalnız nokta öğede ve ikonu kaybedecek bir taraf varsa çıkar).
İşaretlenirse ikonu artık göremeyen taraf, o ana kadar gördüğü konumu ve görünümü (ikon, ad, tahmini sayı) soluk ve
hareketsiz bir işaret olarak görmeye devam eder; işaret "son görüldü" zamanını oyun tarihi ve gerçek saatle yazar. Asıl
ikon sonra taşınsa, değişse ya da silinse de işaret değişmez ve tarafın görmediği hiçbir bilgiyi taşımaz. Kriz Masası
işaretleri haritada ve Savaş sekmesinin İstihbarat bölümünde görür, kimin için olduğunu okur, tek tek ya da toplu
kaldırır; kaldırma Geri al ile geri gelir. İstihbarat o tarafa yeniden açılınca işaret kendiliğinden kalkar. Komite
başına en çok 500 işaret tutulur. İşaretler kayıt noktası, yedek ve proje dosyasıyla birlikte saklanır, şablona girmez;
eski kayıtlar değişmeden açılır.

**Denge ayarları.** Savaş sekmesinden genel kayıp hızı, hava savunması gücü, uzaktan atış ve önleme mesafeleri, tahkimat
oranları, sivil kayıp ve cephane tüketimi değiştirilebilir; "Varsayılana dön" geri alır. "Sivil kayıpta ateş gücü payı"
0 iken sivil kayıp hedefe gelen ateşin güç düzeyinden hesaplanır ve çok büyük bombardımanda bir yerden sonra artmaz; 1 iken
top, roket ve hava vuruşunun gerçek hasarıyla doğru orantılıdır. Yeni komitede 1 gelir; eski komite kendi ayarıyla açılır.
İki ayarda da aynı saldırı tek ikonla ya da 12 ikonla yapılınca sivil kayıp yaklaşık aynıdır. "Fırtına etkisi" 1 iken fırtınada uçakların yarısı kalkar ve ateşleri yarıya iner; 0 fırtınayı etkisiz,
1,5 daha sert yapar. "Deniz doğrudan ateşi keser" yeni komitede açık gelir; açıkken aralarında 2 km'den uzun deniz olan
kara birlikleri birbirine doğrudan ateş edemez (topçu, gemi ve uçak etkilenmez) ve karada duran gemi ateş edemez.
"Savaşın ülkelere etkisi" dört seçenektir: Kapalı, Az, Hazır, Çok.
"Kuşatmada erime" de öyle: Kapalı, Yavaş, Hazır, Hızlı. Yeni komitede Hazır gelir, eski komitede siz açana kadar kapalıdır.

**Roket ve füze önleme.** Roketatar kategorisinin (hazır katalogdaki balistik füzeler de bu kategoridedir) ve füze gemisinin
yere ya da denize atışını, hedefi ya da yolu menzilinde tutan SAM, uçaksavar ve gemi kısmen önler; çatışmada da uzaktan
vuruşta da. Atış çoğaldıkça savunma doyar: 40 hava savunma 60 roketatarın atışının yarıya yakınını, 5 SAM ancak birkaçını
keser. Önleyen birlik cephane harcar, cephanesi bitmişse önlemez; aynı adımda uçağa ya da kamikazeye de ateş ediyorsa payı
düşer. Top, havan, tank, denizaltı ve uçak atışı önlenmez, MANPADS ve savaş uçağı önlemez. Raporda atılan, önlenen ve isabet
eden atış ayrı tabloda durur (adım başına roketatar bir, füze gemisi dört atış sayılır; delegeye gitmez). Denge
ayarlarındaki "Füze ve roket önleme" (1) kapasiteyi ölçekler, 0 kapatır. Savunmasız hedefte sonuç değişmez.

**Sonucun okunuşu.** Raporun özet satırında nötr bir sonuç çipi durur: kesin zafer, ağır bedelli zafer, üstünlük ama karar
yok, çıkmaz, karşılıklı yıpranma, karşılıklı çöküş ya da temas sonuçsuz. Kayıplar olabildiği yerde ölü, yaralı ve esir
olarak ayrılır; araçlarda terk edilip ele geçen teçhizat ve mürettebatın ölü, yaralı ve esiri yazılır. Kırılan yanın esirleri raporda "Esirleri alan" çipinde
görünür, bültene bir cümle eklenir ve sonuç uygulanınca o tarafın **esir defterine** işlenir. Savaş sekmesinde her
tarafın "Elindeki esirler" listesi vardır; sayıyı değiştirebilir, elle satır ekleyebilirsiniz. "Serbest bırak" kaç esirin
hangi birliğe döneceğini sorar: önce esirlerin geldiği birlik önerilir, dönenler onun iyileşenler listesine yazılır. Teslim alınmış
birlik en başta önerilir ve eski yerine, silahları ve araçlarıyla geri gelir; esirlerinin bir kısmı bırakılırsa o oranda döner (mürettebatı tamamlanamayanlar esir kalır), yerinde yeni bir birlik varsa yanına ayrı ikon olarak konur. Tek
Ctrl+Z birliği ve defteri birlikte geri alır.

**Kaybı yerine koymanın tutarı.** Raporda iki yanın kaybını bugünkü fiyatla yerine koymanın tutarı yazar. Onarılacak araçlar ve
birliğe dönecek yaralılar sayılmaz. Sonuç uygulanınca birliğin kendi tarafından, ülkeyi oynayan girişler (ülkenin delegasyonu) kendi
birliğinin tutarını ikonun panelinde okur. Rakip görmez; bağlı olduğu ülke kendisine söylenmemiş taraf da görmez, çünkü para birimi o ülkeyi ele verirdi.

**Çekilme ve sarsılma.** Yanı kırılan ve satırı kalan ikon, sonuç uygulanınca *sarsılmış* olur: sonraki çatışmada ateşi
%10 düşer. Bir sonraki çatışmada yanı kırılmadan çarpışırsa toparlanır; Kriz Masası ikonun Birlikler bölümünden de
kaldırabilir. Uzaktan vuruş sarsılmışlığı değiştirmez. Sarsılmışlık delegelere hiçbir yoldan gitmez.
Kriz Masası haritasında sarsılmış ikonun sol alt köşesinde kırık çizgili küçük bir daire durur (anlamı ipucunda yazar);
sunum kipinde ve "bu tarafın gözüyle bak" kipinde görünmez.

**İhtiyat.** Çatışma penceresinde bir ikonu "İhtiyat" işaretlerseniz çatışmaya seçtiğiniz adımda (varsayılan 3. adım) ya da
yanı %25 kayba ulaşınca girer. Girene kadar ateş etmez, hedef olmaz, görmez. Her kuvvette en az bir ikon baştan girmelidir.

**Karargâh.** Katalogda "Karargâh / komuta" kategorisinden bir birlik türü açıp bir ikona koyarsanız, o ikonun **komuta
alanındaki** dost ikonların ateşi komuta puanıyla artar (100 puanda +%10). Karargâh ateş etmez ama vurulabilir; düşerse
alanındaki ikonların ateşi %8 azalır. Haritada seçili ikonun halkası "komuta alanı" yazar.

**İki ayar daha** (0 iken eski kurallar geçerlidir; yeni komitede ilki 1 gelir): "Moral ve dayanıklılık etkisi" her yanın
kırılma eşiğini (normalde %60 kayıp) moral, deneyim, ikmal, tahkimat ve duruşa göre oynatır, raporda "Kırılma eşiği" çipi
çıkar. "Deneyim kuralı" 1 iken birlik deneyim kazanmak için ateş almış ve yanı kırılmamış olmalıdır.

**İkmal birliği.** Katalogda "İkmal / lojistik birliği" kategorisinden bir tür açıp bir ikona koyarsanız, **ikmal alanındaki**
(varsayılan 30 km) dost ikonlar çatışmada daha az cephane harcar: kapasite 100'de yarısı kadar. İkmal birliği ateş etmez ama
vurulabilir.

**Dört ayar daha**: "Taarruzda tahkimat payı" (1) taarruzdaki yanın siperinin
ve savunma ağının ne kadar koruduğunu belirler; 0,5 yarı korur. "Birleşik silahlar etkisi" (yeni komitede 1) açıkken 15 km içinde piyade,
zırhlı, topçu ve hava bir arada olan ikon daha sert ateş eder, piyadesi yanında olan zırhlı tanksavar füzesinden daha az
etkilenir. "İkmal birliği kapsamı" (0) 1 olunca "İkmal et" yalnız bir ikmal birliğinin alanındaki dost ikonlara çalışır.
"Onarım süresi" (yeni komitede 30 gün) oyun tarihi varken araçların kaç gün sonra onarılabileceğini söyler; bekleyen satırın yanında hazır
olacağı tarih görünür.

Elektronik harp birliği de katalogdan açılır ("Elektronik harp" kategorisi, Hava savunma ve keşif grubunda). Ateş etmez;
**karıştırma alanındaki** (varsayılan 80 km) düşman radarlarının ve ağ sensörlerinin keşfi karıştırma puanına göre düşer
(100 puanda 30 puan). Birden çok varsa en güçlüsü sayılır. Radar avında radar gibi aranır. Haritadaki halkası "karıştırma
alanı" yazar.

**Kamikaze İHA** ("Kamikaze İHA" kategorisi, Hava grubunda; varsayılan menzil 100 km) bir muhimmattır: her biri bir kez
saldırır ve harcanır. Çatışmada menzilindeki düşmana, en çok araç ve gemiye dalar; muhimmat adımlara bölünerek kalkar.
Henüz kalkmamış muhimmat yerdedir: topçu, tank ve hava saldırısı onu araç gibi vurabilir (yerde vurulan muhimmat kayıptır,
ama yanın kayıp oranına girmez). Uzaktan vur penceresinde de seçilir, saldırının adı "Kamikaze saldırısı" olur; pencere
ikonu seçtirir, silah türünü değil: kamikaze ile topçu taşıyan ikonda saldırı eski adla çıkar, yalnız kamikazeyi göndermek
için muhimmatı ayrı bir ikona alın. Yolu ve hedefi kapsayan hava savunması onu düşürür: uçaksavar en verimli, MANPADS
ondan az ama SAM'dan çok, SAM daha az; gemi yakın savunmasıyla (birkaç uçaksavar kadar), savaş uçağı da önler. Önlenen pay
çatışmanın adım sayısına bağlı değildir. Elektronik harp sağ kalanların bir
kısmını karıştırır ve isabetini düşürür; karşı tedbir puanı yüksek muhimmat buna direnir. Savunmasız hedefte büyük hasar
verir, güçlü katmanlı savunmada çoğu düşürülür. Düşürülen ve karıştırılan da sayıdan düşer; sonuç uygulanınca harcanan
muhimmat ikondan silinir ama kayıp sayılmaz. Raporda gönderilen, düşürülen, karıştırılan, isabet eden ve verdirilen kayıp
ayrı tabloda durur (delegeye gitmez). Denge ayarlarındaki "Kamikaze İHA önleme gücü" (1) önleme kapasitesini ölçekler.

**Uçak gemisi** ("Uçak gemisi" kategorisi, Deniz grubunda; varsayılan menzil 600 km, hava grubunun muharebe yarıçapı)
saldırı ateşi yapmaz, yalnız yakın savunmasıyla kendisine dalan uçağa ve kamikazeye ateş eder; hava grubu menzilindeki
düşmana uçak gibi saldırır. Geminin radar ve erken uyarı erişimi 150 km'dir (600 km hava grubunun yarıçapıdır, gözcülük
erişimi değil). Hava grubunun büyüklüğü komuta puanından gelir
(gemi başına 50 puanda 12 uçak), vuruş gücü hasar puanından. SAM, uçaksavar, MANPADS, gemi ateşi ve karşılamaya çıkan savaş
uçakları hava grubundan uçak düşürür; düşen uçak o çatışmada uçmaz, gemi o kadar zayıf vurur, ama gemi harcanmaz ve uçak
kaybı tabloya, kayıp oranına ve bilançoya girmez. Batan geminin uçakları onunla gider. Gemi kendisi büyük bir deniz
hedefidir: can, zırh ve karşı tedbir puanı dayanıklılığını belirler. Uzaktan vur penceresinde de seçilir; yalnız uçak gemisi
vurursa saldırının adı "Uçak gemisi hava saldırısı" olur. Savunmadaki uçak gemisi gelen uçuşu savaş uçağı gibi karşılar.
Hava grubu uçak gibi cephane harcar (ateş ettiği her adımda 25 puan) ve gemi satırı ikonun ilerlemesini durdurur: gemiyi ayrı bir
deniz ikonunda tutun. Raporda hava grubunun uçak sayısı, düşen uçak ve verdirilen kayıp ayrı tabloda durur (delegeye gitmez). Hazır katalogda
Batı'dan 26, Doğu'dan 9 uçak gemisi ve Batı'dan 11, Doğu'dan 7 kamikaze İHA var; blok süzgeciyle ayrılırlar. Sıfırdan
oluşturulan türde Doğu ve Batı gemileri türün adıyla ayrılır.

**Uçak gemisinin hava grubunu seçmek**. Yukarıdaki soyut hava grubu, hava grubu seçilmemiş gemide aynen çalışır.
İkonun Birlikler bölümünde uçak gemisi satırının altında bir "Hava grubu" bölümü var: gemide hangi savaş uçağı, helikopter
ve İHA türünden kaç tane taşındığı orada seçilir ("Katalogdan seç" de çalışır). Bombardıman uçağı ve kamikaze İHA gemiye
binmez; kamikaze taşıyan gemi için muhimmat ikona ayrı bir satır olarak eklenir. Kapasite, gemi sayısı çarpı türün
kartındaki "Gemi başına hava aracı (en çok)" değeridir (boş bırakılırsa 40). Gösterge "48/64" gibi yazar; kapasite aşılırsa
iki dilli uyarı çıkar ve değişiklik kaydedilmez, gemi sayısını düşürmek de aynı denetimden geçer. Hazır katalogdan gelen
gemide kayıt önerilen bir hava grubu taşıyorsa "Önerilen hava grubunu ekle" düğmesi görünür ve komitede olmayan türleri de
ekler. Hava grubu seçilen gemide soyut hava grubu kurulmaz: her hava aracı kendi türüyle, menziliyle ve puanlarıyla gemiden
kalkar, o türün bütün kuralları (hava savunması, karşılama, it dalaşı, hava üstünlüğü, uzaktan atış, cephane) aynen işler.
Çatışma başlat ve Uzaktan vur pencerelerinde "Uçak gemisinden kalkacak hava araçları" bölümü her tür için kaç tanesinin
kalkacağını sorar. Varsayılan hepsidir; 0 seçilen tür gemide kalır ve çatışmaya girmez. Uçuşu karşılayan gemide yalnız savaş
uçakları listelenir. Raporun tür tür tablosunda gemide, kalkan, düşürülen, batan gemiyle giden ve verdirilen kayıp durur.
Sonuç uygulanınca düşürülen ve gemiyle giden hava araçları gemiden kalıcı olarak düşer. Batan gemi, gemideki ve havadaki hava
araçlarını gemi kaybı oranında götürür: inecek güverte kalmaz. "Yeniden simüle et" aynı kalkış seçimiyle koşar. İkonu gören
delege hava grubunu gemi satırının altında ad, tür ve sayı olarak görür; puan, kapasite, kalkış seçimi ve rapor ona gitmez.
"Hava grubunu kaldır" gemiyi soyut hava grubuna döndürür. Hava aracı kalmamış (boş) hava grubuyla gemi saldırmaz.
Kartın kapasitesi gemilerdeki hava grubunun altına indirilemez; hava grubu taşıyan gemi türünün ve gemideki bir türün
kategorisi de hava grubu kaldırılmadan gemiye uymayan bir kategoriye çevrilemez (iki dilli hata, kaç ikonun etkilendiğini
söyler). Kapasite üstünde kalan hava aracı kalkmaz. İkonun menzil şeridi ve haritadaki menzil halkası hava grubu seçilen
gemide gemideki hava araçlarının en uzun menzilini gösterir, değerine hava araçları da katılır. Raporda "Uçan" sütunu kalkıp
havada bulunan hava araçlarını sayar: menzilinde hedef bulamasa da düşürülen hava aracı uçmuş sayılır ve gemiden düşer.
Pencere, bütün türleri 0 seçilen geminin saldırmayacağını söyler; rapor da gemide tutulan hava grubunu tabloda gösterir.
Denge notu: hazır katalogdaki önerilen hava grubu gerçek bir gemi grubudur (34-54 hava aracı) ve aynı geminin soyut hava
grubundan (gemi başına 6 + 0,12 x komuta, yani 10-17 uçak) birkaç kat güçlü vurur. Dengelenmiş bir komitede öneriyi
eklemeden önce iki tarafın gemilerini birlikte düşünün.

İki ayar daha (0 iken eski kurallar geçerlidir; yeni komitede 1 ve 0,6 gelir). "Çatışmada hava üstünlüğü" 1 olunca her adımda iki yanın
havadaki savaş uçağı gücü karşılaştırılır; bir yan 1,5 kat ve daha güçlüyse öteki yanın yere saldıran uçaklarının etkisi en
çok yarıya iner, raporda "Hava üstünlüğü" notu çıkar. "Yaralıların dönüş payı" 0'dan büyükse sonuç uygulanınca yaralıların
o kadarı ikonda "iyileşen yaralılar" olarak bekler; Özellikler panelinde onarım düğmesinin yanındaki "Yaralılar döner"
düğmesi onları birliğe katar (onarım süresi ve oyun tarihi varsa o gün dolunca).

**Gerçekçi savaş.** Yeni komitede açık gelir; eski komite siz açana kadar eski kurallarla ve birebir aynı sonuçlarla çalışır
(Savaş sekmesi, Denge ayarları). Açıkken:

- Piyade 4 km'den yakında zırha işler: açık arazide az, şehirde ve engebede belirgin.
- Taarruz eden ilk adımlarda daha sert vurur. İki yan da savunmadaysa doğrudan ateş yarıya iner.
- Duran iki birliğin arasındaki mesafe menzile yaklaştıkça ateş kademeli değişir, ikonu biraz kaydırmak sonucu sıçratmaz.
- Altı adımdan uzun çatışmada cephane bittikçe ateş söner. Cephanesi eksik başlayan birlik daha erken zayıflar.
- SAM ve uçaksavar kamikaze İHA'ya karşı daha güçlüdür: 4 batarya ile 12 uçaksavar, 100 İHA'lık dalganın yarısından çoğunu düşürür.
- Kamikaze İHA'ları tek ikonla ya da on ikonla yollamak aynı sonucu verir.
- Karıştırma puanı 50'nin üstünde de işe yarar: karıştırılan sensör hemen kör olmaz, gördüğü pay puan arttıkça azalır.
- Tank zırhı, tank topuna karşı 50 puandan sonra da belirgin fark yaratır; her yeni puanın kazancı biraz daha küçüktür.
- Şehir savaşında sivil kayıp çatışmanın büyüklüğüyle artar.
- Raporun başında "Neden böyle bitti" altında en çok üç neden yazar: belirleyici birlik, sayı üstünlüğü, zırha işlemeyen piyade gibi.

"Uçak ve denizaltıya ateş görülen pay kadar" da yeni komitede açıktır. Uçağın ve denizaltının görülüp görülmediği zarla değil, ne
kadarının görüldüğüyle hesaplanır; hava kuvvetini on ikona ya da tek ikona koymak sonucu değiştirmez.
Düşman uçakları da sortilerini ikon sayısına göre değil, ikonlardaki kuvvete ve uzaklığa göre paylaştırır.

Yeni komitede şu ayarlar da açık gelir: yaralıların %60'ı döner, araçlar 30 günde onarılır, deniz doğrudan ateşi keser, hava
üstünlüğü, birleşik silahlar ve moral etkisi işler.

**Saat, hava ve süre.** Çatışma ve vuruş pencerelerinde saat ve hava yalnız o hesap için değiştirilebilir; seçmezseniz komiteninki
geçer. Rapor çatışmanın yaklaşık kaç gün sürdüğünü yazar (bir adım yarım gün). Sonuç uygulanınca yanındaki "Tarihi 3 gün ilerlet"
düğmesi oyun tarihini o kadar ileri alır; basmazsanız tarih değişmez.

Birlik kartında her puanın altında tek cümle, o puanın savaşta neyi değiştirdiğini ve nereden sonra değiştirmediğini yazar.
Cümledeki sayılar komitenizin denge ayarıyla motordan hesaplanır.

Arazi verisi ilk çatışmada internetten indirilir ve sunucuda saklanır. İnternet yoksa motor düz arazi varsayar ve bunu raporda yazar.
