# Nomos Map

**Türkçe** · [English](#english)

*Bu proje, Zorby Map projesinin bir çatısıdır.*

Zorby Map, Model BM kriz komiteleri (Crisis / JCC) için ortak bir harita. Google My Maps kadar kolay kullanılıyor, üstüne
bir "savaş sisi" katmanı ekliyor: Kriz Masası haritaya koyduğu her şeyin kimlere görüneceğini seçiyor, her delege yalnız
kendisine açılanı görüyor. Gizli bir öğe delegenin tarayıcısına hiç gönderilmiyor; süzme sunucuda yapılıyor.

## Başlatma

**En kolay yol:** masaüstündeki **Zorby Map** simgesine (ya da proje klasöründeki `Zorby Map Başlat.bat` dosyasına) çift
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

### Ortam değişkenleri

| Değişken | Varsayılan | Ne işe yarar |
|---|---|---|
| `PORT` | `3000` | Sunucunun dinlediği port |
| `HOST` | `0.0.0.0` | Yalnız bu bilgisayardan erişilsin isterseniz `127.0.0.1` |
| `ZORBY_DATA_DIR` | `%LOCALAPPDATA%\ZorbyMap\data` | Oturum dosyaları, yedekler ve ikon önbelleğinin yazıldığı klasör. Verilmezse OneDrive'ın eşitlemediği yerel klasör kullanılır: macOS'ta `~/Library/Application Support/ZorbyMap/data` (daha önce `~/.local/share/zorby-map/data` kullanılmışsa orası), Linux'ta `$XDG_DATA_HOME/zorby-map/data` ya da `~/.local/share/zorby-map/data` |
| `ZORBY_BACKUP_DIR` | ev klasöründe `Zorby Map Yedekleri` | Bu bilgisayardaki ikinci yedeğin klasörü (tam yol). `0`, `off` ya da `kapali`: kapalı. Verilmezse varsayılan veri klasörüyle çalışan yerel sunucuda açıktır; `ZORBY_DATA_DIR` verilmiş ya da `NODE_ENV=production` olan kurulumda kapalıdır. Veri klasörüyle iç içe bir klasör reddedilir. Ayrıntı: "Uzun oturumlar" bölümü |
| `TRUST_PROXY` | kapalı | Barındırma servisi ya da tünel arkasında: `1` (tek ara sunucu) ya da `loopback` (cloudflared). Ayarlanmazsa bütün delegeler tek kişi sayılır ve aynı hesapla dakikada en çok 600 başarılı giriş sınırını birlikte paylaşır, giriş kuyruğunda da tek adres sayılır (başka bir yerden gelen yoğun deneme herkesin girişini yavaşlatır); sunucu böyle yönlendirilmiş bir istek gördüğünde konsola bir kez uyarı yazar. **Asla `true` yazmayın:** o zaman herkes `X-Forwarded-For` başlığıyla IP uydurup başarılı giriş ve komite açma sınırlarını atlar (sunucu açılışta uyarır) |
| `ZORBY_SETUP_KEY` | yok | Kurulum anahtarı. Verilirse bu bilgisayar dışından (yönlendirme başlığı taşıyan ya da loopback olmayan istek) komite açma ve proje dosyası içe aktarma bu anahtarı ister. Başlatıcı tünel açarken kendisi üretir; yayında (`NODE_ENV=production`) verilmezse sunucu açılışta uyarır. 16 karakterden kısa anahtar için de uyarır; `deploy/ornek.env`'deki örnek değer verilirse sunucu hiç açılmaz |
| `ZORBY_SETUP_KEY_LOCAL` | açık | Bu bilgisayardan (loopback, yönlendirme başlığı yok, adres çubuğunda `localhost` ya da `127.0.0.1`) gelen isteğin kurulum anahtarı olmadan komite açabilmesi. `0`: kapalı. Başlık eklemeyen bir aracı (nginx'in varsayılan `proxy_pass`'i, `ssh -R`, socat, TCP tünelleri) internetten gelen isteği de yerel gösterir; öyle bir kurulumda `0` verin. `NODE_ENV=production` iken (Docker imajı) bu muafiyet hiç yoktur |
| `ZORBY_PUBLIC_URL` | yok | Davet ekranında gösterilen internet adresi (`https://alanadi`). Başlatıcı tünel adresini buraya yazar |
| `ZORBY_NO_TUNNEL` | kapalı | Yalnız başlatıcı (`Zorby Map Başlat.bat`, `.command`, `.sh`, `tools/baslat.mjs`) okur. `1`: internet tüneli açılmaz, komite yalnız bu bilgisayardan ve aynı Wi-Fi ağından açılır |
| `ZORBY_NO_BROWSER` | kapalı | Yalnız başlatıcı okur. `1`: sunucu açılınca tarayıcı kendiliğinden açılmaz (adres konsolda yazar) |
| `ZORBY_HANG_SECONDS` | `180` | Yalnız başlatıcı okur. Site bu kadar saniye boyunca hiç yanıt vermezse (donarsa) kapatılıp aynı adreste yeniden açılır; `0`: donma denetlenmez. Portu sonradan başka bir program tuttuysa site kapatılmaz, pencereye yazılır |
| `ZORBY_ALLOW_SLEEP` | kapalı | Yalnız başlatıcı okur. Site açıkken bilgisayar kendiliğinden uykuya geçmez; `1`: bu engel kurulmaz |
| `ZORBY_TUNNEL_PROTOCOL` | `http2` | Yalnız başlatıcı okur. cloudflared'in Cloudflare'e bağlanma yolu (`--protocol`): `http2` (TCP), `quic` (UDP) ya da `auto`. QUIC (UDP 7844) bazı kurum ağlarında kapalı olduğu için varsayılan `http2`; tünel bağlanamıyorsa `quic` deneyin |
| `ZORBY_PORT` | yok | Yalnız başlatıcı okur. Başlatıcının sırayla denediği portlar (3000, 3001, 3002, 3003, 3080) yerine yalnız bu port denenir. Başka bir programın kullandığı port (yalnız `localhost`ta dinlese bile) kendiliğinden atlanır; bu değişken belirli bir port istediğinizde işe yarar |
| `ZORBY_NO_LAN` | kapalı | `1`: davet ekranı ve açılış mesajı yerel ağ (Wi-Fi) adresi önermez. Docker ve VPS'te açık (iç adres ya da sunucunun çıplak IP'si gösterilmesin) |
| `ZORBY_MAX_STORED` | `1000` | Arşiv ve çöp kutusundaki komite sayısı bu sınıra varınca yeni komite açılmaz (hiçbir şey silinmez). En az 1; `0` ya da geçersiz değer varsayılana döner (sınırsız seçeneği yok). Komite açma ve içe aktarma diskte 512 MB'tan az boş yer varken de durur |
| `ZORBY_WAR_HEAP_MB` | `1024` | Savaş hesabını yapan iş parçacığının bellek tavanı (MB, 64-8192). Küçük makinede düşürün (2 GB'lık makinede 512) |
| `ZORBY_CSP` | kapalı | `1`: tarayıcıya içerik güvenlik politikası (CSP) başlığı gider. Docker imajında, systemd biriminde ve başlatıcıda açık; başlatıcıda `0` verilirse kapalı kalır |
| `ZORBY_SOCKET_AUTH` | açık | `0`: soket el sıkışmasında jeton istenmez. **Yalnız geliştirme denemesi içindir**; `NODE_ENV=production` iken yok sayılır (sunucu açılışta uyarır) |
| `ZORBY_SOCKET_MAX_MB` | `25` | Tek bir canlı bağlantı mesajının üst sınırı (MB, 1-200). En büyük mesaj KML/GeoJSON içe aktarmasıdır: arayüz 20 MB'a kadar olanı gönderir. 21'in altındaki değerde büyük içe aktarmalar sunucuya ulaşmaz (sunucu açılışta uyarır); büyük dosya aktarılmayacaksa düşürülebilir. Aynı girişle dakikada en çok 30 yeni bağlantı kurulur, sonrakiler pencere bitince kendiliğinden bağlanır |
| `ZORBY_SOCKETS_PER_TOKEN` | `6` | Aynı girişle (bir tarayıcı) aynı anda açık en çok canlı bağlantı, yani sekme. Fazlası iki dilli bildirim alır ve biraz sonra kendiliğinden yeniden dener; oturum kapanmaz |
| `ZORBY_SOCKETS_PER_PROFILE` | sınırsız | Bir tarafın girişiyle aynı anda açık en çok canlı bağlantı. Varsayılan olarak sınır yok: bir tarafa 50 ya da 100 delege, kişi başına telefon ve bilgisayarla girer. Yalnız bir sayı yazılırsa o tavan uygulanır |
| `ZORBY_SOCKETS_PER_IP` | ağ toplamıyla aynı | Bir komiteye aynı ağ adresinden (ör. bir okulun ortak çıkışı ya da tünel arkasındaki bir salon) aynı anda açık en çok canlı bağlantı. 22 Kasım 2026'dan beri sınır komite ve ağ çifti başınadır; adın anlamı "komite ve ağ başına" oldu, adı değişmedi. 14 Aralık 2026'dan beri varsayılanı ağ toplamının varsayılanına (yığın bütçesinden, bir alttaki satır) eşittir: bir salondaki bütün delegeler tek ortak adresten gelir ve 300 bir komitenin kalabalık taraflarını dışarıda bırakıyordu. Bu yüzden varsayılan ayarda aynı ağdan giren komiteler birbirinden ayrılmaz: bütün bağlantıları aynı ağ toplamına sayılır ve bir komitenin bağlantıları o toplamı doldurursa aynı ağdan öteki komitelere girenler de bekler. Komiteleri birbirinden ayırmak için bu değeri ağ toplamından küçük bir sayı yapın (örneğin ağ toplamını aynı ağdan açılacak komite sayısına bölün) |
| `ZORBY_SOCKETS_PER_IP_TOTAL` | yığın bütçesinden (Docker 13.107, Fly 8.738) | Aynı ağın (IPv4 adresi ya da IPv6 /64) sunucudaki bütün komitelere birlikte açık tutabileceği en çok canlı bağlantı. Yalnız o ağı durdurur, başka ağlardan girenler etkilenmez. Varsayılan, `--max-old-space-size` yığın tavanının dörtte birinin bağlantı başına 15 KB'a bölümüdür; aynı okul ağından açılan 20 komitenin her biri 300 bağlantıyla bile sığar, tek bir ağ ise sunucunun belleğini tüketemez. Fazlası iki dilli bildirim alır ve biraz sonra kendiliğinden yeniden dener |
| `ZORBY_EVENT_LIMIT_SCALE` | `1` | Bağlantı başına olay sıklığı sınırının çarpanı (1-20; `0` kapatır). Bir sekme 10 saniyede çok sayıda istek ya da çok büyük paket gönderirse fazlası işlenmez ve iki dilli uyarı çıkar; sürerse bağlantı kesilir ve kendiliğinden yeniden kurulur. Eşikler delegede 250 / 500 olay ve 8 / 16 MB, Kriz Masasında 3000 / 6000 olay ve 64 / 96 MB; olağan kullanım 10 saniyede 50 olayın altında kalır. Salonda beklenmedik bir kesme görülürse değeri büyütün ya da `0` yazın (sunucu açılışta uyarır); sunucu günlüğündeki `[sınır]` satırları kaynağı gösterir |
| `ZORBY_MEDIA_MAX_MB` | `15` | Gelişmeler bültenine eklenen tek görselin üst sınırı (MB, 1-200). Geçersiz ya da aralık dışı değer varsayılana döner |
| `ZORBY_MEDIA_TOTAL_MB` | `300` | Bir komitenin bütün bülten görsellerinin toplam üst sınırı (MB, 1-20000). Görseller veri klasöründe `media/<komite>/` altında ayrı dosyalarda durur; arşivlenen ya da silinen komiteyle birlikte taşınır ama proje dosyasına ve otomatik yedeğe girmez. Komiteyi başka bir sunucuya taşırken bu klasörü de kopyalayın |
| `ZORBY_MEDIA_UPLOAD_MAX_S` | `180` | Tek bir görsel yüklemesinin toplam süre sınırı (saniye, 30-600). Aşılırsa yükleme kesilir ve yeri boşalır; 30 saniye hiç veri gelmezse kesme kuralı ayrıca geçerlidir. Geçersiz ya da aralık dışı değer varsayılana döner |
| `ZORBY_TERRAIN_CACHE_MB` | `512` | Arazi önbelleğinin (`terrain-cache/`, savaş hesabındaki yükseklik döşemeleri) disk tavanı (MB, en az 16). Aşılınca en uzun süredir kullanılmayan döşemeler silinir, gerekirse yeniden indirilir; önbellek kullanıcı verisi değildir |
| `ZORBY_IDLE_UNLOAD_MIN` | `0` (kapalı) | Boştaki komiteyi bellekten çıkarma (dakika, 5-1440). Odasında kimse bağlı değilse, bekleyen kayıt ya da süren çatışma hesabı yoksa ve bu kadar dakikadır kimse kullanmadıysa komite son hâliyle diske yazılır, değiştiyse yedeği alınır ve bellekten çıkar; giriş, katılım kodu, bağlantı ya da indirme ilk geldiğinde diskten geri yüklenir (büyük komitede yaklaşık bir saniye). Hiçbir şey silinmez; diske yazılamazsa komite bellekte kalır. Oturum sınırı çıkarılmış komiteleri de sayar. Docker kurulumu (`deploy/compose.yaml`) `30` verir |
| `NODE_ENV` | yok | Yayında `production` |

Kalıcı bir sunucuya (VPS ya da Fly.io) taşımak için adım adım rehber: [`docs/YAYIN.md`](docs/YAYIN.md). Linux VPS'te iki yol
var: Docker ile `deploy` klasöründe `cp ornek.env .env`, `.env`'i doldurup `docker compose up -d --build` (3.5-3.8);
Docker'sız Node.js, `deploy/zorby-map.service` (systemd) ve HTTPS için `deploy/Caddyfile.node` (3.9). İkisi de aynı
klasörle ya da aynı zip'le çalışır.

### Demo oturumu

Sunucu çalışırken:

```bash
node tools/seed_demo.mjs http://localhost:3000
```

Örnek bir Lübnan krizi kurar: Kriz Masası, iki kabine grubu, dört delege/gözlemci girişi, taraflar ve her biri farklı
taraflara görünen öğeler. Katılım kodunu konsola yazar; kullanıcı adları ve deneme şifreleri `tools/seed_demo.mjs`
dosyasının başında. Gerçek bir komitede bu şifreleri kullanmayın.

Betik yalnız hiç komitesi olmayan bir sunucuya yazar. Komitesi olan bir sunucuya demo eklemek gerçekten istiyorsanız
sona `--zorla` ekleyin.

### Paylaşım paketi

```bash
npm run paketle
```

Uygulamayı başka birine göndermek için `paket/zorby-map-<sürüm>-<tarih>.zip` dosyasını üretir. Harita verisi
(`public/data`) pakete girer; sizin komiteleriniz (`data/`), ham veri (`raw/`), denetim dosyaları (`docs/denetim`),
`node_modules` ve `.git` girmez. Claude ya da başka bir araç gerekmez; Node.js dışında ek bir program da gerekmez. Alan
kişi zip'i bir klasöre açar ve kendi sisteminin başlatıcısını kullanır: Windows'ta `Zorby Map Başlat.bat`, macOS'ta
`Zorby Map Başlat.command` (çift tık), Linux'ta `sh "Zorby Map Başlat.sh"`. Paketler ilk açılışta kurulur. Zip'te
`.command` ve `.sh` çalıştırılabilir izinle yazılır. Zip WhatsApp ya da Mail gibi bir uygulamayla geldiyse macOS imzasız
başlatıcıyı karantinaya alır ve çift tıklayınca "hasar görmüş olduğu için açılamıyor" der (tarayıcıdan inende
"doğrulanamadı" der); dosya bozuk değildir. O
zaman Terminal'de `sh` yazıp bir boşluk bırakılır ve `Zorby Map Başlat.command` dosyası pencereye sürüklenir. Başlatıcı
karantinayı görürse yalnız kendi klasöründeki işareti kaldırmayı sorar; adımlar `BENİ OKU.txt` dosyasında.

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
Zorby Map'te hesap menüsünde "Öteki dosya işlemleri" altından "KML / GeoJSON içe aktar". Klasörler katman olur; ikonlar kodu ve rengiyle birebir gelir.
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
- **Bu bilgisayardaki ikinci yedek** (SPEC-v23). Veri klasörü silinir ya da bozulursa elde ayrı bir kopya kalsın diye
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
  kapatıp "Zorby Map Yedekten Geri Yükle" (`.bat`, `.command`, `.sh`) dosyasını çalıştırın ya da `node tools/yedek.mjs`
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

**Uçak gemisinin hava grubunu seçmek** (SPEC-v22). Yukarıdaki soyut hava grubu, hava grubu seçilmemiş gemide aynen çalışır.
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

## Geliştirme

```bash
npm test
```

`npm test` iki aşamalıdır. Önce bütün testler paralel koşar, sonra `test/basarim/` içindeki süre testleri (arazi adımı,
il aktarma) tek tek koşar: bunlar duvar saatiyle süre sınırı koyar ve takımın kendi yükü ölçümü bozmasın diye ayrıdır.
İlk aşama düşerse ikincisi koşmaz. Çıktıda iki özet çıkar; toplam test sayısı ikisinin toplamıdır. `npm test -- ...` ile
verilen ek argümanlar yalnız ikinci aşamaya gider.

Tarayıcı deneme takımı: `npm run duman` (tek senaryo `npm run duman -- s04`, yalnız çekirdek `npm run duman -- --cekirdek`,
liste `npm run duman -- --liste`, başka motor `npm run duman -- --tarayici firefox` ya da `--tarayici webkit`).
Makinede kurulu Python 3 ve Playwright (Chromium; öteki motorlar için Firefox ve WebKit) gerekir; depo bağımlılığı değildir,
betik hiçbir şey kurmaz ve `npm test`'e girmez (Python ya da Playwright yoksa çıkış kodu 2; Windows'ta Python Install
Manager'ın kendiliğinden kurulumu yoklama sırasında kapalıdır). Her senaryo sistemin geçici
klasöründe `zorby-duman-` önekli bir klasörde kendi sunucusunu port 0 ile yalnız 127.0.0.1'de açar, demo komitesini kurar
ve dış istekleri keser; iş bitince sunucuyu kapatıp klasörü siler (koşu yarıda kesilse de sunucu kapanırken klasörü
siler). Gerçek komitelere ve yerel veri klasörüne dokunmaz. Sunucu günlüğünde olay sınırı satırı (`[sınır]`) çıkan senaryo
düşer.
Düşen senaryonun ekran görüntüsü, DOM dökümü ve son konsol satırları (şifreler maskeli) çıktıda yazan `zorby-kanit-`
klasöründedir. Çıkış kodları: 0 geçti, 1 düştü, 2 ortam eksik, 3 kullanım hatası, 4 güvenlik bekçisi reddetti.

**Dosyaların saklanması.** Sayfa kod, stil ve veri dosyalarını sürüm damgalı adresten ister (`/v/<yapı kimliği>/js/...`,
`server/static-stamp.js`). Damga dosyaların içerik özetidir; böyle bir adres hiç değişmediği için tarayıcı onu bir yıl saklar ve ikinci
girişte yalnız sayfanın kendisini ve durumu ister. `index.html` hiç saklanmaz: yeni sürümde damga ve onunla bütün adresler
değişir, eski dosya kalmaz. Sunucu açıkken değişen ya da başka damgayla istenen dosya verilir ama saklanmaz. Kod yorumsuz gider
(diskteki dosya değişmez, satır numaraları aynıdır), ülke sınırları kayıpsız kısa biçimde iner. Delege yalnız haritayı, Harita ve
Gelişmeler sekmelerini indirir; özellikler paneli, ülke penceresi, sağ tık menüsü ve yazdırma ilk kullanıldığında iner. Kriz Masasının
panelleri delegeye hiç istenmez (`public/js/main-panels.js` `DESK_ONLY` ve `ON_NEED`). Bağlantı koptuğu anda yapılan ilk dokunuş
kaybolmaz: parça bağlantı gelince iner ve açılır; inemezse "Sayfayı yenile" düğmesi çıkar (`public/js/late.js`). Ölçüm: `python tools/giris-yuku.py`.

Testler görünürlük kuralını, bütün işlemleri ve gerçek bir sunucuya bağlanan admin ve delegelerle uçtan uca sızıntı
senaryolarını kapsar. Veri şeması `docs/SPEC.md` 2. bölüm; kullanıcı istekleri `docs/ISTEKLER.md`; denetim raporları
`docs/denetim/`, düzeltme raporları `docs/build/`. Teknik sözleşmeler sırayla birbirinin üstüne gelir, çelişkide yenisi geçerlidir:

| Belge | Konu |
|---|---|
| `docs/SPEC.md` | Temel sözleşme: modüller, veri şeması, görünürlük kuralı |
| `docs/SPEC-v2.md` | İki dil, renk ve birim sembolleri |
| `docs/SPEC-v3.md` | Sade arayüz, iki tema, tek kutucuk, boş başlangıç, uzun oturum |
| `docs/SPEC-v4.md` | Seçim, sağ tık menüsü, kopyala-yapıştır, canlı ülke adları ve sınırlar |
| `docs/SPEC-v5.md` | Savaş simülasyonu, uzaktan vuruş |
| `docs/SPEC-v6.md` | Tahkimat, cephane ve ikmal, sivil kayıp, istihbarat, koşullar, deneyim, onarım, denge, oyun tarihi |
| `docs/SPEC-v7.md` | Uzun komite güvenliği: kayıt noktaları ayrı dosyada, komiteyi arşivleme ve silme, toprak işlemleri tek işlem, büyük çatışma sunucuyu dondurmaz |
| `docs/SPEC-v8.md` | Savaş derinliği: nötr eşdeğerlik, ihtiyat, karargâh, kayıp türleri ve esir defteri, taarruzda tahkimat, birleşik silahlar, ikmal birliği, onarım süresi |
| `docs/SPEC-v9.md` | Akşam aşaması: denge anahtarları, hava üstünlüğü, elektronik harp, yaralıların dönüşü; kriz bülteni, Gelişmeler paneli, kayıt karşılaştırması; boştaki komiteyi bellekten çıkarma |
| `docs/SPEC-v10.md` | Arayüz elden geçirme: tasarım sistemi (mürekkep mavisi vurgu) ve paneller |
| `docs/SPEC-v11.md` | Analiz aşaması düzeltmeleri: çatışmada temas mesafesine yaklaşma, istihbarat taraması ve tarama raporu, taraf gözüyle bakarken yalnız o tarafın sekmeleri, görselli bülten |
| `docs/SPEC-v12.md` | Geri al / ileri al (yalnız Kriz Masası) ve kalan işler: su çevresinden dolaşma, deniz doğrudan ateşi keser ayarı, sensör menzil halkaları, görsellerle proje yedeği |
| `docs/SPEC-v13.md` | 15 Kasım tam analizinin doğrulanan bulgularının düzeltmeleri (güvenlik, motor, arayüz, işletim); yeni özellik yok |
| `docs/SPEC-v14.md` | Yol haritası Paket 1: davette QR, oturum saati ve geri sayım, sunum ekranı, sabit bülten, sekme başlığı, haritayı yazdır |
| `docs/SPEC-v15.md` | Yol haritası Paket 2: tarihi ilerletme penceresi, savaş bilançosu, taraf başına açılış görünümü ve kayıtlı görünümler, bülteni haritaya iliştirme, telefonda alt sekme çubuğu |
| `docs/SPEC-v16.md` | Yol haritası Paket 3, ilk yarı: haritada çoklu seçim, sunum ekranını uzaktan yönetme, kriz ekibinde "kim düzenliyor", hazır kriz güncellemeleri |
| `docs/SPEC-v17.md` | Yol haritası Paket 3, ikinci yarı: komiteyi şablon olarak kopyalama, kayıt oynatıcısı, komite kronolojisi, çevrimdışı sade altlık |
| `docs/SPEC-v18.md` | Teknik sağlık: tarayıcı deneme takımı, bağlantı başına olay sıklığı sınırı, büyük komitede harita paneli, yazı boyutu tercihi, `server/ops.js` bölünmesi |
| `docs/SPEC-v19.md` | 22 Kasım kararları: bülten okundu bilgisi, bildirim sesi ve sistem bildirimi, son bilinen konum, kalıcı geri alma geçmişi, il ve vilayet sınırları, üst çubukta komite adı ve artımlı çoklu seçim paneli, macOS ve Linux başlatıcısı ve Docker'sız sunucu |
| `docs/SPEC-v21.md` | Yeni birlik kategorileri: kamikaze İHA (Kamikaze saldırısı) ve uçak gemisi |
| `docs/SPEC-v22.md` | Uçak gemisinin hava grubu: gemideki hava araçlarını ve çatışmada kalkacakları Kriz Masası seçer |
| `docs/SPEC-v23.md` | Bu bilgisayardaki ikinci yedek ve yedekten geri yükleme |
| `docs/SPEC-v24.md` | Tek adımda taraf (giriş, ordu ve renk birlikte), eski komitede eşleştirme, renkli ve sade menüler |
| `docs/SPEC-v25.md` | Birliği bölme ve birleştirme, komutanlık ağacı, cephe savaşı, klavye kısayolları |
| `docs/SPEC-v26.md` | v25'te kalan dört konu: rozetler, kümeler, satır sırası, büyük çatışmanın hızı |
| `docs/SPEC-v27.md` | Satır sırası, kıyıdan ilerleme ve geniş cephe |
| `docs/SPEC-v28.md` | Sade pencereler: bölme, "İkiye böl", gruplu sağ tık menüsü |
| `docs/SPEC-v29.md` | İl sınırları ülkeye tam oturur; il başka ülkeye aktarılır |
| `docs/SPEC-v30.md` | Harita 180. meridyende yırtılmaz |
| `docs/SPEC-v31.md` | Katman içinde öğe sırası |
| `docs/SPEC-v32.md` | Karargâh bayrağı ve rozetlerin yeri |
| `docs/SPEC-v33.md` | Harita kaydırırken ve ikon taşırken takılmanın giderilmesi |
| `docs/SPEC-v35.md` | Ülke kartı, kasa ve ekonomik tesisler, Excel'den alma |
| `docs/SPEC-v36.md` | İkonların ülkeye etkisi, kendiliğinden hasar |
| `docs/SPEC-v37.md` | Ülke durumu herkese açık, ikonda renk yerine taraf, Durum ekranı |
| `docs/SPEC-v38.md` | Arayüzde renk etiketi yok, yalnız taraf; Dünya bölümü |
| `docs/SPEC-v39.md` | Birimli girişler, para birimleri, kurlar, dövizli borç, bağlı ekonomi |
| `docs/SPEC-v40.md` | Genel incelemenin düzeltmeleri: ayakta kalma ve yanlış çalışanlar |
| `docs/SPEC-v41.md` | Savaş, toprak, ordu, siyaset ve ülkeler arası bağlar |
| `docs/SPEC-v42.md` | Ülkeleri toplu kurma, kim oynuyor, hazır olaylar |
| `docs/SPEC-v43.md` | Gerçek ülkeler resmi nüfus ve ekonomi değerleriyle |
| `docs/SPEC-v44.md` | Kriz Masasının ve delegenin günlük işi; ülkenin gidişi, ayın haberleri, hızlı ilk giriş |
| `docs/SPEC-v46.md` | Birliğin gideri, toprağa göre ekonomi, haritada doğan ülke, işgal altındaki il, gerçekçi savaş |
| `docs/SPEC-v47.md` | v46'dan kalanlar: birlikte silinen ülkelerin toprağı, ülkeden ülkeye para, teslim alma, telefon |

```
server/        Express + Socket.io, işlem doğrulama, profil bazlı süzme, otomatik yedek, ikon vekili
shared/        sunucu ve tarayıcının ortak kodu: şema, görünürlük kuralı, iki dil, renk
public/js/     tarayıcı modülleri (derleme adımı yok)
public/data/   Natural Earth ülke, il (admin1/) ve yerleşim yeri verisi, My Maps ikon kataloğu
public/sw.js   bildirim işçisi (önbellek ve istek yakalama yok)
tools/         tek tıkla başlatıcı (Windows, macOS, Linux), yedekten geri yükleme, demo oturumu, veri hazırlama, paketleme
deploy/        Docker Compose + Caddy, Docker'sız systemd birimi ve Caddy örneği
```

Harita verisi: [Natural Earth](https://www.naturalearthdata.com/) (kamu malı). My Maps ikon kataloğu Google My Maps
düzenleyicisinin kendi tablolarından çıkarıldı; ikon görselleri Google'a aittir ve depoya konmaz.

Gerçek ülkelerin nüfus ve ekonomi değerleri (`public/data/ulke-verisi.json`): [Dünya Bankası](https://data.worldbank.org/),
World Development Indicators ve Worldwide Governance Indicators, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/),
17 Aralık 2026'da alındı. Değerler oyunun birimlerine çevrildi ve yuvarlandı; üretici `tools/ulke-verisi.mjs`.
İllerin nüfus ve GSYİH payları (`public/data/il-payi.json`) resmi istatistik değildir: yerleşim, alan ve kent payından
`tools/il-payi.mjs` hesaplar.

---

<a id="english"></a>

# Zorby Map (English)

[Türkçe](#zorby-map) · **English**

Zorby Map is a shared map for Model UN crisis committees (Crisis / JCC). It is as easy to use as Google My Maps and adds
a "fog of war" layer on top: the Crisis Staff chooses who can see what they put on the map, and each delegate sees only
what has been opened to them. A hidden item never reaches the delegate's browser, because filtering happens on the server.

## Starting it

**Easiest way:** double-click the **Zorby Map** icon on the desktop (or `Zorby Map Başlat.bat` in the project folder).
On macOS double-click `Zorby Map Başlat.command`; on Linux type `sh "Zorby Map Başlat.sh"` in a terminal opened in the
folder. All three run the same launcher (`tools/baslat.mjs`). A black window opens (a Terminal window on macOS and
Linux), the site opens in your browser by itself, and the window shows an `https://....trycloudflare.com`
address anyone can use (it is also copied to the clipboard). Send that address to the delegates.

- The site runs while the window is open; closing the window shuts the site down.
- The internet address changes on every start. Committees, maps and passwords stay the same.
- If the site is already running, a second copy does not start; the running one is shown.
- When the internet address opens, the window also shows a **setup key** (created on first start and kept in
  `kurulum-anahtari.txt` in the data folder). Creating a committee on your own computer does not change; the key is asked
  only when someone creates a committee or imports a project file from another device. Do not give it to delegates.
  Without an internet address there is no setup key: if the site opened only on this computer and Wi-Fi, anyone on
  the same Wi-Fi can create a committee without a key.
- On first start the required packages install themselves. Node.js 22.15 or later must be installed (the current LTS is
  fine). The launcher checks the Node version before starting the server; if Node is missing or too old it says how to
  install it and offers winget on Windows or Homebrew on macOS when available. On Linux it does not install anything
  itself and prints the nodejs.org address. The tests (`npm test`) need this version too.
- If `node_modules` is missing, half copied or left over from an older version, the launcher reinstalls the packages
  with `npm ci` (needs internet). All current packages are plain JavaScript, so a `node_modules` folder coming from
  another operating system works too. `--dry-run` (e.g. `node tools/baslat.mjs --dry-run`) prints what it would do
  without installing anything or starting a server.

**To start it by hand:**

```bash
npm install
```

```bash
npm start
```

The server prints `http://localhost:3000` for your own computer and a local network address such as
`http://192.168.x.x:3000` for delegates on the same Wi-Fi.

### Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port the server listens on |
| `HOST` | `0.0.0.0` | Use `127.0.0.1` to allow access from this computer only |
| `ZORBY_DATA_DIR` | `%LOCALAPPDATA%\ZorbyMap\data` | Folder for session files, backups and the icon cache. If not set, a local folder OneDrive does not sync is used: `~/Library/Application Support/ZorbyMap/data` on macOS (or `~/.local/share/zorby-map/data` if an earlier version already used it), `$XDG_DATA_HOME/zorby-map/data` or `~/.local/share/zorby-map/data` on Linux |
| `ZORBY_BACKUP_DIR` | `Zorby Map Yedekleri` in the home folder | Folder of the second backup on this computer (full path). `0`, `off` or `kapali`: off. If not set, it is on for a local server that uses the default data folder and off when `ZORBY_DATA_DIR` is set or `NODE_ENV=production`. A folder nested with the data folder is refused. Details: "Long sessions" below |
| `TRUST_PROXY` | off | Behind a hosting service or tunnel: `1` (one proxy) or `loopback` (cloudflared). If unset, all delegates count as one visitor and share the limit of 600 successful sign-ins per minute with the same account and count as one address in the sign-in queue (heavy guessing from anywhere slows everyone's sign-in); the server prints a warning once when it sees such a forwarded request. **Never set `true`:** then anyone can fake their IP with an `X-Forwarded-For` header and skip the successful sign-in and committee limits (the server warns at startup) |
| `ZORBY_SETUP_KEY` | none | Setup key. If set, creating a committee or importing a project file from outside this computer (a request with a forwarding header or not from loopback) asks for this key. The launcher creates one when it opens the tunnel; in production (`NODE_ENV=production`) the server warns at startup if it is missing. It also warns about a key shorter than 16 characters; with the sample value from `deploy/ornek.env` the server does not start |
| `ZORBY_SETUP_KEY_LOCAL` | on | Lets requests from this computer (loopback, no forwarding header, `localhost` or `127.0.0.1` in the address bar) create committees without the setup key. `0`: off. A proxy that adds no headers (nginx's default `proxy_pass`, `ssh -R`, socat, TCP tunnels) makes internet requests look local too; set `0` in such a setup. With `NODE_ENV=production` (the Docker image) this exemption never applies |
| `ZORBY_PUBLIC_URL` | none | Internet address shown in the invite window (`https://domain`). The launcher writes the tunnel address here |
| `ZORBY_NO_TUNNEL` | off | Read only by the launcher (`Zorby Map Başlat.bat`, `.command`, `.sh`, `tools/baslat.mjs`). `1`: no internet tunnel is opened; the committee is reachable only from this computer and the same Wi-Fi network |
| `ZORBY_NO_BROWSER` | off | Read only by the launcher. `1`: the browser is not opened automatically when the server starts (the address is printed in the console) |
| `ZORBY_HANG_SECONDS` | `180` | Read only by the launcher. If the site gives no response at all for this many seconds (it is frozen), it is closed and reopened at the same address; `0`: freezes are not checked. If another program took the port later, the site is not closed and the window says so |
| `ZORBY_ALLOW_SLEEP` | off | Read only by the launcher. While the site is open the computer does not go to sleep by itself; `1`: sleep is not blocked |
| `ZORBY_TUNNEL_PROTOCOL` | `http2` | Read only by the launcher. How cloudflared connects to Cloudflare (`--protocol`): `http2` (TCP), `quic` (UDP) or `auto`. The default is `http2` because QUIC (UDP 7844) is blocked on some institution networks; if the tunnel cannot connect, try `quic` |
| `ZORBY_PORT` | none | Read only by the launcher. Only this port is tried instead of the ports the launcher tries in turn (3000, 3001, 3002, 3003, 3080). A port used by another program is skipped by itself, even if that program listens only on `localhost`; this variable is for when you want a particular port |
| `ZORBY_NO_LAN` | off | `1`: the invite window and startup message do not suggest local network (Wi-Fi) addresses. On in Docker and on a VPS |
| `ZORBY_MAX_STORED` | `1000` | When the archive and trash hold this many committees, no new committee can be created (nothing is deleted). At least 1; `0` or an invalid value falls back to the default (there is no unlimited option). Creating and importing also stop when the disk has less than 512 MB free |
| `ZORBY_WAR_HEAP_MB` | `1024` | Memory cap of the thread that calculates battles (MB, 64-8192). Lower it on a small machine (512 on a 2 GB machine) |
| `ZORBY_CSP` | off | `1`: sends a Content Security Policy header. On in the Docker image, the systemd unit and the launcher; with `0` the launcher leaves it off |
| `ZORBY_SOCKET_AUTH` | on | `0`: the socket handshake does not require a token. **For development tests only**; ignored with `NODE_ENV=production` (the server warns at startup) |
| `ZORBY_SOCKET_MAX_MB` | `25` | Upper limit of a single live connection message (MB, 1-200). The largest message is a KML/GeoJSON import: the interface sends up to 20 MB. Below 21, large imports do not reach the server (the server warns at startup); lower it only if no large files will be imported. At most 30 new connections per minute with the same sign-in; later ones connect on their own when the window ends |
| `ZORBY_SOCKETS_PER_TOKEN` | `6` | Most live connections (that is, tabs) open at once with the same sign-in (one browser). Extra ones get a bilingual notice and retry by themselves a little later; the session stays open |
| `ZORBY_SOCKETS_PER_PROFILE` | unlimited | Most live connections open at once with a party's sign-in. By default there is no limit: 50 or 100 delegates join one party, each with a phone and a laptop. A limit applies only if you set a number |
| `ZORBY_SOCKETS_PER_IP` | same as the network total | Most live connections open at once to one committee from the same network address (e.g. a school's shared exit or a hall behind the tunnel). Since 22 November 2026 the limit is per committee and network; the name now means "per committee and network", it was not renamed. Since 14 December 2026 its default equals the default network total (from the heap budget, next row): all delegates in a hall come from one shared address, and 300 left the crowded parties of a committee outside. So with the default setting committees joining from the same network are not kept apart: all their connections count towards the same network total, and if one committee's connections fill that total, people joining other committees from the same network wait too. To keep committees apart, set this value below the network total (for example the network total divided by the number of committees opened from that network) |
| `ZORBY_SOCKETS_PER_IP_TOTAL` | from the heap budget (Docker 13,107, Fly 8,738) | Most live connections one network (an IPv4 address or an IPv6 /64) can keep open to all committees on the server together. It only stops that network; people coming from other networks are not affected. The default is a quarter of the `--max-old-space-size` heap limit divided by 15 KB per connection: 20 committees opened from the same school network still fit with 300 connections each, while a single network cannot use up the server's memory. Extra ones get a bilingual notice and retry by themselves a little later |
| `ZORBY_EVENT_LIMIT_SCALE` | `1` | Multiplier of the per-connection event rate limit (1-20; `0` switches it off). If a tab sends very many requests or very large packets within 10 seconds, the extra ones are not processed and a bilingual notice appears; if it goes on, the connection is closed and reconnects by itself. Thresholds: 250 / 500 events and 8 / 16 MB for delegates, 3000 / 6000 events and 64 / 96 MB for the Crisis Staff; normal use stays under 50 events in 10 seconds. If an unexpected cut happens in the room, raise the value or set `0` (the server warns at startup); `[limit]` lines in the server log show the source |
| `ZORBY_MEDIA_MAX_MB` | `15` | Upper limit of a single image attached to an Updates bulletin (MB, 1-200). An invalid or out-of-range value falls back to the default |
| `ZORBY_MEDIA_TOTAL_MB` | `300` | Upper limit for all bulletin images of one committee together (MB, 1-20000). Images are kept as separate files under `media/<committee>/` in the data folder; they move with an archived or deleted committee but are not part of project files or automatic backups. Copy that folder too when you move a committee to another server |
| `ZORBY_MEDIA_UPLOAD_MAX_S` | `180` | Total time limit for a single image upload (seconds, 30-600). When it runs out the upload is cut and its slot is freed; the rule that cuts an upload after 30 seconds without any data still applies. An invalid or out-of-range value falls back to the default |
| `ZORBY_TERRAIN_CACHE_MB` | `512` | Disk cap of the terrain cache (`terrain-cache/`, elevation tiles for battle calculations) (MB, at least 16). Above it the tiles unused for the longest time are deleted and downloaded again if needed; the cache is not user data |
| `ZORBY_IDLE_UNLOAD_MIN` | `0` (off) | Unloading idle committees from memory (minutes, 5-1440). When nobody is connected to a committee, no save or battle calculation is pending and nobody has used it for this many minutes, the committee is written to disk in its latest state, backed up if it changed and unloaded from memory; the first sign-in, join code lookup, connection or download reloads it from disk (about a second for a large committee). Nothing is deleted; if it cannot be written to disk the committee stays in memory. The session limit also counts unloaded committees. The Docker setup (`deploy/compose.yaml`) sets `30` |
| `NODE_ENV` | none | `production` when hosted |

Step-by-step guide (in Turkish) for moving to a permanent server (VPS or Fly.io): [`docs/YAYIN.md`](docs/YAYIN.md). On a
Linux VPS there are two ways: with Docker, in the `deploy` folder run `cp ornek.env .env`, fill in `.env`, then
`docker compose up -d --build` (3.5-3.8); without Docker, Node.js with `deploy/zorby-map.service` (systemd) and
`deploy/Caddyfile.node` for HTTPS (3.9). Both work from the same folder or the same zip.

### Demo session

With the server running:

```bash
node tools/seed_demo.mjs http://localhost:3000
```

This sets up a sample Lebanon crisis: Crisis Staff, two cabinet groups, four delegate/observer sign-ins, parties and
items that are visible to different parties. It prints the join code; usernames and test passwords are at the top of
`tools/seed_demo.mjs`. Do not use these passwords in a real committee.

The script only writes to a server that has no committees yet. If you really want to add the demo to a server that
already has committees, add `--zorla` at the end.

### Sharing package

```bash
npm run paketle
```

Builds `paket/zorby-map-<version>-<date>.zip` for sending the app to someone else. The map data (`public/data`) is
included; your committees (`data/`), raw data (`raw/`), audit files (`docs/denetim`), `node_modules` and `.git` are not.
No Claude or other tool is needed, and no extra program besides Node.js. The recipient extracts the zip into a folder
and uses the launcher for their system: `Zorby Map Başlat.bat` on Windows, `Zorby Map Başlat.command` on macOS
(double-click), `sh "Zorby Map Başlat.sh"` on Linux. The packages are installed on first launch. In the zip
`.command` and `.sh` are stored with the executable bit. If the zip arrived through an app such as WhatsApp or Mail,
macOS quarantines the unsigned launcher and a double-click says it "is damaged and can't be opened" (a browser download
says it "cannot be verified"); the file is not broken. Then type `sh` and a space in Terminal and drag `Zorby Map Başlat.command` into the window. When the launcher
sees the quarantine it asks whether to remove the mark from its own folder only; the steps are in `BENİ OKU.txt`.

The zip is optional: sending the folder as it is (USB stick, cloud folder) works too. If `node_modules` is missing,
incomplete or left over from another version, the launcher reinstalls it. The same folder or the same zip is used on a
home computer and on a server; for the server, see the `docs/YAYIN.md` link above.

## Using it

1. **Set up the committee.** On the start screen, "Create a new session": committee name, your name, your username and
   password. An 8-character join code appears (committees created before 22 November 2026 keep their 6-character code,
   which still works). The code and address are always available later under **Invite** in the top bar.
2. **Add the parties.** In the **Parties** tab of the left panel, press "Add party" and type its name; its color, the
   delegates' username and password, and its army are prepared together. Enter adds it and moves on to the next one, an
   empty Enter finishes; at the end the sign-in cards appear in one window (only that browser tab knows the passwords, so
   copy or print the cards then). For a party that takes no part in war, such as the press or an observer, turn off "Has an
   army"; for a power played by the Crisis Staff, turn off "Delegates can sign in". Username, password, role, cabinet,
   permission and legend are under "Advanced". All of a party's delegates sign in with the same username and, by default,
   can only view.
   No color is asked: it is given by itself, and whoever wants another tone opens the folded "Advanced: color" row in the
   window. Each party is a card: pressing it opens its sign-ins, relations, "Place unit" and "View as". To change the
   color, press the plate or open the folded "Advanced: color" row in the details; the army, the sign-in and the icons of
   that color are repainted in one step, and Ctrl+Z undoes all of them together. A second sign-in for a party (Intelligence, Defence) is added with "Add sign-in". "Place unit" puts an icon in
   the party's color that only that party sees.
   For many parties, "Bulk add parties" in the ⋯ menu adds one name per line, or lines of
   `username:password:Display name:cabinet`, with a preview; the table has no color column and each line gets its own
   tone. You can put parties into cabinets (groups) such as "Cabinet A" or "NATO Members"; a cabinet's badge color is
   given by itself too (change it in the folded "Advanced: color" row of the cabinet card).
   When a sign-in, a party or a cabinet is deleted, the window names the country that will be left without a player; afterwards "Open the
   country" in the notice lets you pick its new party. A new sign-in with the same name is not linked to the country by itself.
   Older committees open as they are: sign-ins and armies stay on separate cards, "Match" is suggested at the top of the
   tab, and nothing changes unless you confirm.
   Wrong password, username or code attempts are not counted and lock no one out. The server checks passwords in turn
   and shares the turns fairly, first between networks and then between the addresses and accounts inside each network.
   A network is one IPv4 address or one IPv6 /48 block: the thousands of addresses in the IPv6 block given to a home, a
   school or a hosting account count as one network. So heavy guessing from another network delays your sign-in by a few
   seconds: 1-5 seconds were measured for a flood from one machine with 6,000 connections at once, 9 seconds with 10,000
   connections. The delay grows as the guesser opens more connections or while the server's machine is busy with other
   work; meanwhile every response of the server slows down, not only sign-in. Such a flood is handled at the tunnel or
   network layer, not in the code. Even when guessing comes from many networks at once and the queue fills up, the
   server drops the excess from the network that is guessing the most; your sign-in is not refused and gets a place in
   the queue, but its wait grows linearly with the number of guessing networks. The number of connections in the flood
   matters too: below 5,000 connections the server checks 85-110 passwords per second, and a thousand separate networks
   with 3,000 connections took 9-13 seconds. Connections beyond 5,000 get an answer and come straight back, so the rate
   drops to about 12 per second. From one machine with 6,000 connections, about 2.5 seconds were measured with 25
   networks, about 8.5 seconds with 100 networks and 20-22 seconds with 256 networks; with a thousand networks the
   sign-in may not return while the flood lasts. When the flood stops, the queue drains at 85-110 per second: if the
   guesser closes its connections, sign-in completes within 1-2 seconds; if it keeps them open, within 9-14 seconds
   with a thousand networks. While heavy guessing comes
   from the same network (the same school internet), sign-ins from that network may get "The server is very busy right
   now" or be delayed: the server cannot tell requests from one address apart. Sign-in works again as soon as the
   guessing stops; there is no waiting period. Heavy guessing shows up in the server console as information-only lines
   (50 wrong attempts on one account, 200 on one committee or 1,000 wrong attempts or busy responses on the whole server
   within 10 minutes).
3. **Prepare the map.** A committee starts empty. On the first opening the map frames the countries and units you can see; once you have moved it, your last view is remembered. In the **Map** tab, use the "Layer" button to create your layers (if you place
   something while there is no layer, the first layer is created for you). The tools are on the floating bar above the map:
   Select, Marker, Area, Line, Front arrow, Range, Text, Measure and the **Borders** menu.
4. **Countries and borders.** Click a country to change its name, color and description. The fastest way to move a border
   is **Transfer territory**: select the country that gives up land, roughly draw around the area to move, and choose which
   country, or a new one, receives it. Only the selected country's land inside the drawing changes hands; if the drawing
   spills into neighbouring countries or the sea, they are left untouched. "Edit border" opens only the vertices in the visible part of the map, so it stays smooth even for
   large countries like Russia. "Split", "Merge", "Transfer provinces" and "Set up a new country" are in the same menu. Country changes are first visible only to the
   Crisis Staff; "Publish to everyone" in the right panel opens them. The box "Join the country statuses too" in the merge
   window is on by default: population, GDP, treasury, debt, foreign trade and monthly income and expenses are converted
   and added up, debt items and facilities go to the remaining country, and rates stay those of the remaining country. If
   an ongoing event touches only one of the two countries, the total still holds: the event keeps its share until it ends,
   then it is gone. If the merge is waiting to be published, the country statuses are joined when it is published.
5. **Who can see it?** Every new item takes the visibility of the layer it is added to: if the layer is public, the item
   starts public too. Click an item and change it with **Who can see this?** in the right panel (Same as layer, Everyone,
   Crisis Staff only, Selected parties). In the left panel you can drag items onto another layer to move them; a moved item
   takes its new layer's visibility. "Who can see it?" in a layer's ⋯ menu opens or closes a whole layer at once.
   **Order within a layer.** In the Map panel a layer's items start in the order they were added; the Crisis Staff can
   change that order. Drag a row onto another row of the same layer: a thin line appears above or below that row,
   depending on whether the pointer is in its upper or lower half, and the item lands there when you drop it. Several rows
   picked with Ctrl move together and keep their order among themselves. Dropping on the rows of another layer moves the
   item to that layer at that spot; dropping on the layer header or on the empty part of its block moves it to the end of
   the layer. A long list scrolls by itself when you drag near its edge. You can also do it without dragging: the row's
   ⋯ button, right-click or a long
   press on touch screens opens "Move up", "Move down", "Move to top" and "Move to bottom"; on a focused row **Alt+↑** and
   **Alt+↓** move it one step. Ordering is off while the search box has text and in a locked layer (the menu says why).
   Each reorder is a single step that **Ctrl+Z** undoes. The order only changes the list in the panel: which item is drawn
   on top of which on the map stays the same. Delegates see the items they can see in the same order; they cannot reorder.
   The ⋮⋮ grip on the left of a row shows that it can be dragged; on phones and tablets drag the row by its grip (the rest
   of the row scrolls the list), and a short tap on the grip opens the row's menu. Country and province rows tied to a
   layer stay at the top of the layer in name order and cannot be reordered; they can be dragged to another layer.
   **Order of the layers.** A new layer goes to the bottom of the list. Grab a layer by its header (or by the ⋮⋮ grip on
   the left of the header) and drag it up or down: a thin line between two layers shows where it will land, and the
   layer's name follows the pointer. Over the rows of an open, long layer the dragged layer goes above it when the
   pointer is in its upper half and below it in its lower half; if that line is off screen, a "↑ Above: ..." or "↓
   Below: ..." marker appears at the edge of the panel. A long list scrolls by itself near its edge; **Esc** cancels. On
   phones and tablets drag the grip, or tap it to open the layer's menu. The layer's ⋯ menu has "Move up", "Move down",
   "Move to top" and "Move to bottom". Click the layer's header (or a button in it), then **Alt+↑** and **Alt+↓** move
   the layer one step and the panel keeps it in view. Each move is a single step that **Ctrl+Z** undoes. The layer order
   also affects the map: where areas, circles, lines and arrows overlap, the one from the layer higher in the list is
   drawn on top.
   Markers and unit symbols are not affected by the layer order. (In Google My Maps the layer order does not change the
   drawing; here it does.) Delegates see the layers in the Crisis Staff's order and cannot reorder them.
6. **See through a party's eyes.** **View as** in the top bar shows the map exactly as the chosen party (a delegate or an
   observer) sees it. The map is read-only in this mode, and the left panel keeps only the two tabs that party would have:
   Map and Updates. The Parties, War and History tabs come back when you leave the mode.
7. **Delegates join.** On the start screen, "Join a session": code, username, password. Changes appear on everyone's screen
   at once. To let a delegate move an item, use "Can edit this item" under the item's "More settings". Delegates allowed to
   add items can place their own notes on the map; only they and the Crisis Staff see these. Delegates are never asked
   for a color or a party: the icons, areas, lines and arrows they place take their own party's color. In the "Who am I"
   window of the account menu, the "Items your party added" row counts what every delegate using the same sign-in added.
   A committee holds at most 20,000 items, and points and text have a ceiling too. Delegates stop at 90% of these
   ceilings (18,000 items) and get "The committee is almost full; ask the Crisis Staff to add new items". The rest is
   kept for the Crisis Staff alone, so a single delegate cannot lock the committee. This is not a party quota; there is no
   limit per party.

The sun/moon button in the top bar switches between light and dark themes, and **TR | EN** switches the site's language.
The language changes only the site's own text; you write titles and descriptions in whatever language the committee uses.

"Text size…" in the account menu enlarges the interface text and the map labels separately (Normal, Large, Larger). The
choice is stored only in that browser; nobody else's screen changes and nothing goes to the server. In presentation mode
the presentation scale sets the labels, and printed pages always use the normal size.

### Right-click and shortcuts

Right-click on the map (long-press on touch screens) to open a menu for whatever you clicked. On the empty map: add a
marker, text, range circle, drawing tools, paste and copy coordinates; on an item: copy, cut, duplicate, move to layer,
who can see it, status and delete; on a country: rename, color, Transfer territory, edit border, split and merge.
Delegates only see the options they are allowed to use.

Press **Ctrl+C** to copy the selected item, **Ctrl+X** to cut it and **Ctrl+V** to paste it where the mouse is (also into
a committee open in another tab). A pasted item takes its layer's visibility. **Ctrl+D** duplicates, **Delete** deletes.
In the Map panel the Crisis Staff moves the focused item row one place up or down within its layer with **Alt+↑** and
**Alt+↓**; the row's ⋯ button and right-click open "Move up", "Move down", "Move to top" and "Move to bottom". After a
click on a layer header (or with a button in it focused), **Alt+↑** and **Alt+↓** move the layer itself.

With the select tool, the Crisis Staff can pick several items with **Shift+click** (Shift+click an item again to drop
it); on touch screens "Add to selection" in the long-press menu does the same, and so do Ctrl+click or Ctrl+Enter on rows
in the Map panel. The selection panel on the right changes visibility, status, party and layer for all of them at
once; the Nudge buttons shift the group together, **Delete** asks first and then deletes them all, and **Esc** clears the
selection. Items on a locked layer and countries cannot be selected; delegates keep single selection. When a selected
item changes, the panel refreshes only that item's row; with 500 items selected, Nudge leaves the list and the focus
where they were.

With the select tool, Shift-drag from empty map or over a country to add every item fully inside the box to the
selection. Dragging one of the selected items without Shift moves them all together; Esc or the mouse wheel cancels, and
Ctrl+Z undoes it in one step. With several items selected, **Ctrl+D** and "Duplicate" in the panel copy the whole
selection in one step. A multi-item paste by the Crisis Staff is one step too, up to 500 items at a time. On a phone,
while "Multi-select" (Q) in the panel is on, tapping an item adds it to the selection or drops it.

### Splitting, merging and commands

Only the Crisis Staff does these; each one undoes in a single step (Ctrl+Z).

**Split unit** (D or the button in Properties): to turn a 10,000-strong division into 10 regiments or into platoons of
300, use the ready sizes at the top of the window (Corps, Division, Brigade, Regiment, Battalion, Platoon; editable), or
the "[n] equal parts" and "[n] per part" boxes. Each row of the table is a group of parts: count, name pattern
("{ad} {n}"), how to split (Equal share, Percent, Number) and badge. "Set one apart" takes a single part out of a row so you
can type its own number or percentage. The line at the bottom shows the total ("Total 10,000 = 10,000"). Unit types are
shared out in proportion and the total never changes. By default the main icon becomes a command and the parts are
attached to it; it can also stay as a unit with the remainder, or the first part can take its place. One split makes at
most 200 parts. The parts are placed around the main icon, at least the chosen distance away from existing icons and
from each other. They do not spread towards a nearby unit, and while there is free room they stay out of the parts of
another split; if the parts are moved outward or there is not enough room, the window says so. If you split and later
merge back, the unit types return in their old order.

**Merge units** (J): select two or more units. The window asks which icon stays, the name, and who will see it, and shows
the total. Only units of the same side merge.

**Commands (HQ)** can be placed as many times as you like, each with its own level: Army group, Army, Corps, Division,
Brigade, Regiment, Battalion, Company, Platoon, or a name of your own. Shift+K builds one from the selected units (the name
follows the level, for example "1. Ordu Komutanlığı"). To place one on empty map, use "Place" in the **Commands** section
of the Map panel or right-click. K attaches a unit or a lower command. A unit of another side is not attached, and the
window says so. The Commands section shows each side's tree. Double-clicking a command, or selecting it and pressing H,
selects every attached unit down through the lower levels. Y turns the link lines on and off.

**Massed attack and front battles:** select units or a command, press F and click an enemy icon (or "Pick from a list").
"Battle size" at the top of the battle window is the Crisis Staff's choice: **Small** (only the selection; the
default), **Command attack** (every unit of the selected command) and **Front battle** (when the target also
belongs to a command, every unit of both commands). Units can be taken out or added one by one or by command heading. A
side holds at most 120 units. The report title names both commands.

**Delegates** see their own side's tree like the Crisis Staff, but read-only: level, attached units and the strength they
are allowed to see. For that the command icon must be visible to that side ("Who can see it?"). The enemy's command links and
levels never reach a delegate, even when the icon itself is visible. Delegates cannot split, attach or attack.

**Shortcuts:** "?" opens the full, searchable list. The common ones: D split, J merge, K attach, Shift+K create a command,
H select a command's units, F attack, U ranged strike, Q multi-select, O focus the selection, N and Shift+N next and
previous unit, E last battle report, Ctrl+A units on screen, / search, 0 opening view, + and - zoom, arrows nudge the
selection (Ctrl+arrow pans the map). Ctrl+1..9 assigns the selection to a group, Ctrl+Shift+1..9 adds to it, 1..9 recalls
it; Alt+1..5 opens the tabs of the left panel.

### Undo and redo

Crisis Staff can undo their recent moves. The left-pointing arrow in the top bar or **Ctrl+Z** (⌘Z on a Mac) undoes one
step; the right-pointing arrow, **Ctrl+Y** or **Ctrl+Shift+Z** redoes it. Hover over an arrow to see which move it will
undo. On a phone only the undo arrow stays in the top bar; redo is in the user menu. Delegates and observers cannot undo.

Each browser tab has its own list. A move made in another tab or with another Crisis Staff account is not undone by your
Ctrl+Z. An undone change reaches everyone's screen. If someone changed the same field in the meantime, that part is left
as it is and the message says so. A change to another field is no obstacle: you undo the party's name, and the prisoners the
other desk took stay in place. When the history reaches its memory limit, the oldest step of the tab that takes the most
space is dropped: one desk advancing the date for a long time does not erase the small steps of the other desk. It is also left alone if undoing would show something to a party that could not see it
until now (a layer was made public meanwhile, a party joined a group, items were placed in a layer while it was hidden). A party's color is the exception: when a color change is undone, everything in that party's
color goes back with it, including what was drawn or painted in the meantime. If another party has that color too, either when something was drawn
or when the change is undone, only what the change itself had painted goes back; what was drawn later stays, since it is not clear whose it is (icons
follow their own party). Two desks can undo their color changes in any order and the original colors return; redoing everything brings back
exactly what was there before. "Apply results to the map" is undone as a whole or
not at all.

Not undone: sign-ins and groups (passwords included), bulletins and their images, taking a save point, simulations
and scans. The one exception: when a party's name or color is undone, the sign-in names and colors changed by that move
also go back; what you changed in the sign-in settings in the meantime, and a sign-in added after the move, stay as they
are and the notice says so. Going back to a save point or an automatic backup cannot be undone with Ctrl+Z and clears the
undo history. Each tab keeps at most 100 steps; every date advance is a step of its own; a very large move (such as a huge import) is not added, and you are told so. Inside a
text box, Ctrl+Z only undoes the typing in that box. Ctrl+Z and Ctrl+Y also work while the country status or the Excel
import window is open; close any other window first. While an area, line, arrow, split line, land transfer or measurement is half drawn,
**Ctrl+Z** or **Backspace** only takes back the last point, and the last vertex move while a border is being edited; the saved map is not touched. With no
points left the tool stays on.

The undo history is saved with the committee (`history/<committee>.json` in the data folder): after the server restarts,
the committee comes back from the archive or the page is reloaded, Ctrl+Z continues where it left off. If the browser
was closed too, the first tab opened with the same Crisis Staff account takes over the list; another Crisis Staff
account does not. At most 4 MB per committee is written to disk (only the changed fields of countries
and units are stored; with 215 countries and 2,000 units a monthly step takes about 150 KB); if it does not fit, the Crisis Staff is told once. A large move that is in the list but does not fit in
the file can be undone while the server keeps running, but after a restart that move and the ones before it are no
longer in the list. Project files, automatic
backups, committee copies and templates do not carry the undo history. The history file stays on the server and never
reaches delegates.

### Colors

A color is a party's identity: you pick the party, not the color, and the color comes from the party. A party's color is
set in one place, the folded "Advanced: color" row of its card in the Parties tab (pressing the plate opens it); icons
linked to that party are repainted by themselves. A new party, a new Crisis Staff account, each bulk-added line and a new
cabinet get their color by themselves: the least used of 22 distinguishable tones (light and
dark pairs that stay apart for color-blind eyes too), and once all tones are taken, the one furthest from the colors in
use. The unaligned grey is never suggested; the colors of older committees do not change. A party color that is not one
of the tones ("Other color…") is named "Custom color" everywhere; no color code is written. A
color carries no meaning of friend, enemy or any other relation. (Relations between parties live in **Parties and relations** in the War tab and never affect map colors.)
Whoever sees a party color knows whose the icon is; place an icon as "Unaligned" if its owner should not show. To put a
party in the legend, "Show in the legend" in its card's ⋯ menu writes the party's name and color in everyone's legend
(off by default).

On lines, arrows and areas, the **Party** chips on the right panel paint the item in the party's color; the item is not
linked to the party and does not count in battles or units. "Unaligned" is a neutral gray. A new line, arrow or area
drawn by the Crisis Staff starts in the color of the party chosen last. Delegates choose nothing: what they draw keeps
their own color. The legend shows parties only.

The country and province panel also asks for a party, not a color: the **Party** chips in the "Name and appearance" card
paint the country or province in the party's color (the party is not linked to the country), and "Unaligned" removes the
paint. A text label's color is in the folding "Advanced: text color" row; a new label still starts with light text and a
dark halo.

Clicking a party's row in the legend takes the map to that party's items. For the Crisis Staff these are the icons linked
to the party, the arrows, lines and areas painted in its color and the countries and provinces painted with its chip. Delegates and observers do not see the parties' army
data; for them the row finds the icons, arrows, lines and areas they already see on the map in exactly the party's color,
plain (no pattern, no custom color), and the countries and provinces painted with its chip. "No visible item" only shows
when there really is none.

Delegates do not read color names in the panel. On a unit of their own party the name of the party is written with "(you)". On any other
icon the party is named only if that party is shown in the legend and the icon has its color; otherwise only the color is there.

**Advanced: custom color.** If you need a color other than a party's, the folding "Advanced: custom color" row opens in
the icon picker and on the right panel. An icon given a custom color no longer follows its party's color. To separate
two groups from the same country, add a second color and a pattern there: split, striped or ringed for icons; hatched,
crosshatched or dotted for regions. There are no color tags in the interface; the color comes from the party. Items
linked to a color tag in older committees keep being drawn in the same color on the map and in KML.

### How do I do it?

Help > "How do I do it?" in the account menu explains tasks on short cards of three steps: for the Crisis Staff setting up countries,
adding a party, placing a unit, giving land and setting up a new country, battles, news, advancing the date, agreements, arranging the layers, saving and undoing; for delegates their country, the
other countries, the news and the map. "Show me" opens the place or marks the button and changes nothing. The "Who am I" window that a
delegate sees at the first sign-in has "My country" and "World" buttons, and writes no zeros when there is nothing to see. Its "Country"
line names the country the delegate plays; a delegate who is not linked to one reads that there, and why the treasury is hidden.

### Icons

The icon picker offers the Google My Maps icon set with the same look: 399 icons in seven categories and the 763 icons of
the classic My Maps set. On top of these, Zorby has more than 100 military and political symbols of its own: armoured
unit, infantry, artillery, missile launcher, drone, submarine, aircraft carrier, embassy, coup, assassination, refugee
camp, cyber attack and more. Every icon can have a party (its color comes from the party), container shape, size, unit size (Battalion, Brigade,
Division, Corps...) and a headquarters mark.

**The party when placing an icon.** When the Marker tool opens the icon picker, the first row of its bottom bar is
**Party**: chips for the parties that have an army (badge and name, in the party's color). "Unaligned" comes first, then
up to three parties you chose last, then the others. With more than eight parties a "Search parties" box shows above the
chips: typing filters them, Enter picks the first match, Esc clears the search. On the keyboard the chip group is a single
Tab stop; the arrow keys, Home and End move between chips, Space or Enter picks one. On phones the chips and the search
box are at least 44 pixels tall. You
pick the party, not the color; no button shows a color code. An icon placed with a party takes the party's color and is
repainted by itself when that color changes; so are the arrows, lines, areas, circles,
provinces and countries whose Party chip shows that party; one with a custom color, a pattern or two colors stays as it is. An unaligned icon is neutral grey. A party does not hide an icon: who sees
it still comes from the layer. The "Who can see this?" line under the parties says whether this party will see the icon, and "Show only to
this party" changes it in one click (remembered for that party in this tab). For units already on the map, select them together and choose
"Show to their own party" in the "Who can see this?" menu: each one opens to its own party only. "Place unit" in the Parties tab opens the picker with that party chosen and places the
icon so that only that party sees it. The picker remembers the last party in this browser; if that party was deleted,
"Unaligned" comes up. Shift+click places the last icon with the last party directly. Parties without an army (press,
observers) are not listed; if no party has an army, only "Unaligned" and "Add a party…" (opens the parties window) show.

On an icon that stands for a combat unit (infantry, tank, aircraft, ship) two rows appear under the party: **Unit** and
**How many?**. Building and note icons do not have them. This party's last unit of the same category, or else the first
suitable type in the committee that belongs to no other party, comes up selected; a type another party uses or another country makes stays
in the list but is not selected for you. Suggestions from the catalog stand next to them (those in service in the game year, if there is a
game date), starting with what the party's own country makes, and "Pick from the catalog…" opens them all; the
choice is yours. There are four number buttons that suit the type; type any other number in the icon's panel. The icon,
the unit type and the unit are placed in one action and one Ctrl+Z removes them together. "No unit" places only the icon
and stays selected for the next icons. The last choice is remembered in this tab: right-click the map (press and hold on a
phone) and choose "Place the same", or Shift+click, to place the same unit without the window.
A unit icon with a party gets a numbered name such as "Türkiye Tank 1"; if you type the name yourself, it is left alone. The
Crisis Staff and that party's own sign-ins see the number ("Tank 1"). Other parties read only the name of the icon ("Armour /
Tank"): they learn neither the name of the army nor how many units there are. The number of a unit that its own party cannot see either stays with the Crisis Staff.
Delegates do not get these rows: a delegate's icon takes their own party's color. Since a delegate's icon is not linked
to the party, it is not repainted if the party's color changes later.

The party of an icon on the map is changed with the party chips under the Appearance row of the "Name and appearance"
card on the right panel (on a plain marker too); for a command with linked units you are asked first what should happen.
In the Units section the party shows only as text. Areas, lines, arrows and range rings have party chips instead of a
color on the panel: the chosen party's color is copied to the shape, and the shape is not repainted if the party's color
changes later. With a multi-selection the Crisis Staff changes the party of the selected icons in one step with the
"Party" button (the color comes from the party, Ctrl+Z undoes it in one step). The menu has the same order as the
chips: "Unaligned", the up to three parties you picked last, then the others. Arrows, lines, areas and range rings in
the selection take the party's color too (they are not linked to the party, text is skipped); "Unaligned" turns grey only
a shape in a party's color, and a shape with a custom color stays as it is. A command with linked units and
a unit linked to a command are skipped on this bulk path; the menu shows how many, such as "(2 skipped)". Change those one
by one on the panel.

**The headquarters mark is only visual.** The "Headquarters" box in the icon picker or on the right panel puts a flag
(staff and pennant) on the top left of the symbol; the unit size badge sits to the right of the flag, and on a crowded
map the badge never covers the flag even when it moves to a corner. The war simulation, the command tree and the split
window do not look at this box: for a unit to count as a headquarters in combat and in the command tree, choose the
unit type "Headquarters / command". The box says "Visual only" next to it; hover over it for this explanation. On the right panel the "?" button opens the
same explanation under the box (on touch screens too).

My Maps symbols are fetched from Google the first time they are used and stored on the server. If the internet may drop
during the crisis, run "Download all icons for offline use" from the account menu beforehand.

### Moving from Google My Maps

In My Maps, open your map, choose "Export to KML/KMZ" and tick "Export as KML instead of KMZ". In Zorby Map, use
"Import KML / GeoJSON" from the account menu. Folders become layers and icons arrive with their exact code and color.
Tags such as `[DESTROYED]` or `[Disorganized]` in titles, and descriptions that only say `???`, become the item's status.
KML exported from Zorby can be loaded back into My Maps. Lines and areas that cross the 180th meridian (the Pacific) are written in one piece
with longitudes between -180 and 180, and land in the same place when imported again.

### Base maps

The default base map is "Political (dark)" or "Political (light)": a plain relief map with no country names or borders.
The app draws country names and borders itself from the committee's current state: when a country is renamed the new
name appears, and an annexed country's name and old border disappear. The base map picker is in the top-right corner of
the map. The others: OSM (down to buildings and house numbers), Esri
street map, satellite with roads and place names, topographic maps, a dark "command centre" view and base maps without
border lines. CartoDB Dark Matter no longer serves tiles without a key, so the dark view uses Esri Dark Gray. Settlement
names are a separate layer shown in the selected language. When the map credit is too long to fit beside the scale bar it folds into a
small © button; touch it to read it.

**Offline plain basemap.** "Offline plain (dark)" and "Offline plain (light)" in the basemap menu need no internet:
only land and sea are drawn, while country borders, names and settlement labels stay in place. If the map tiles cannot
load (no internet in the room, or it drops), the map switches to this basemap by itself and says so once; "Try again"
in the notice retries your chosen basemap. The switch is temporary: your choice is kept, and reloading the page tries
the chosen basemap again. The Crisis Staff can make the offline basemap everyone's default with "Make session default"
to spare a weak room connection.

### Province borders

The Crisis Staff selects a country and, in the "Province borders" row of the right panel, chooses Off, Crisis Staff
only or Everyone; this can be done for as many countries as needed. The provinces of an opened country appear on the
map as thin dashed lines. A province is clicked, selected, renamed, painted (fill and outline), labelled and hidden like
a country, with the same panel, the same "Who can see this?", the same "Publish to everyone" and the same Undo. A
province change carries visibility like a country change: a delegate sees only the changes open to them, and a delegate
who cannot see the change sees the original province. A painted province stays on the map even after the country's
province borders are closed. A province's border and capital cannot be changed; splitting, merging, territory transfer
and border editing are for countries. Countries with a single province do not show the row.

The data is Natural Earth 10m admin-1 (public domain), stored as separate simplified files per country under
`public/data/admin1/` and loaded only when needed: no province file is downloaded when the page first opens. The files
are regenerated from the raw file in `raw/` with `node tools/admin1_data.mjs`.

### Updates and the crisis bulletin

The **Updates** tab in the left panel is open to everyone. At the top, the Crisis Staff's short announcements (the crisis
bulletin) are listed newest first. The Crisis Staff writes them in this tab, chooses who can see each one the same way as
for items (Everyone, Crisis Staff only, Selected parties), and can edit or delete them later. Delegates can only read the
bulletin; they cannot reply. Below it, "New on the map" lists the items and country changes that became visible, changed
or are no longer visible since your last look; "Show on map" goes to the item and gently highlights it for a few seconds. What you have
seen in this list is remembered in this browser, and the list starts empty the first time you sign in. When only who can see an item
or who can edit it changes, those who already see it get no news; whoever sees it for the first time finds it as "New". Tapping a web
address (http, https) in a bulletin or in the description of an item or a country opens it in a new tab. Four or more countries changed
in one action, such as countries painted during setup, take a single row.

For delegates and observers, bulletins sit above the World section while any of them is unread. A bulletin counts as read
once it has been on screen for a few seconds and then leaves the count; nothing moves while you read, and the usual order
returns when you close and reopen the panel. A delegate who joins later finds the bulletins they have never opened
unread; what was read in the same browser does not become unread again.

**World.** The "World" section of the Updates tab shows, like the world screen of a strategy game, every
country status you can see as a tile: the country's map color, its name, a stability meter (color, the words
"good / watch / risk" and an arrow for the last change), the treasury and the direction of its last change ("rose", "fell") and GDP.
Amounts are in the country's own currency, with the value in dollars below when its rate is known. Tiles sort by
stability, treasury, GDP or name; treasury and GDP are compared in dollars and countries without a rate come later; six
show at first and "Show all" opens the rest. Tapping a tile brings the map to that country and opens its status. Below,
"World news" collects quietly: a country whose stability changes ("Botsvana stability High ->
Moderate") or whose treasury turns ("treasury started to fall") gets one line (a direction learned for the first time is not
news, only a known direction that turns); there is no notification or sound, and the news lives only in this tab's
memory. When the date moves on, the Crisis Staff sees a "Write a bulletin" button here and in the date notification: the main news
of the month (countries whose stability changed, whose treasury went into the red, whose currency or prices were shaken or whose
economy started to shrink) goes into the bulletin box as a bilingual draft. The draft holds only what everyone can see; you edit it,
choose who can read it and send it. Going day by day, the draft builds up for as long as a month. The section shows only what is already open to you: secret sections, treasury movements, facility figures and
base income and expenses never appear here. The second tab of the section, "Exchange rates", is the rate board (see
"Currency, exchange rates, debt and the linked economy" below). The country of your delegation is marked "Yours". The
section folds; it starts open for delegates and observers and closed for the Crisis Staff (so the bulletin box stays on
top), and the choice is remembered in this browser. "Post to bulletin" in a battle report puts its news text into the
writing box, and the "Compare" window of a save point in the History tab does the same with a summary of what changed
between two save points. The "Country statuses" part of that window goes country by country: stability, treasury, GDP, inflation,
growth and the value of the currency; only the public ones enter the bulletin text. You choose who can see it before publishing. Bulletins are kept in backups and project files
but not in save points: going back to a save point leaves the bulletin as it is.

The Crisis Staff sees how many parties have read each bulletin ("3 of 4 parties have read it"); clicking the summary
shows each sign-in's status and time. A bulletin counts as read for a party once it has been on a delegate's screen in the
Updates panel for a few seconds (at least 1.5 seconds, at least half of the card) while the tab is in front. Opening the
panel or seeing the notification bubble does not count. When a bulletin is edited, earlier reads show as "read an
earlier version". Only parties that can see the bulletin today are counted; the Crisis Staff and observers are not, and
a bulletin open only to the Crisis Staff shows no such line. Delegates do not see who has read what; the "Who am I"
window only tells them that the Crisis Staff sees this. Reads are kept in the committee file and in automatic backups,
not in project files or templates.

The "Source" chips in the writing box say in one tap where the news comes from: Crisis Staff, Newspaper, UN or Leak. None is
chosen at first; pressing the chosen one again clears it. The title of the card and of the presentation card follows it ("Newspaper
report", "Leaked information"). Everyone who sees the bulletin reads its source too. Prepared updates can have one as well.

The news text of a battle report names the nearest settlement ("Clashes ... near Palmyra"; at most 60 km away). When the place of the
defending unit is not public, the name is left out; the report shows an "Add the place" button and you add it if you want to. News with
civilian losses names where the losses were; if the defending unit is not public, the report reminds you.

A bulletin can carry images too. With "Add image" under the "Add: image, location" line of the writing box, by drag and drop or by pasting, the Crisis Staff
attaches up to 4 images to a bulletin: PNG, JPEG, WebP or GIF, 15 MB per image, 300 MB per committee in total (the limits
change with `ZORBY_MEDIA_MAX_MB` and `ZORBY_MEDIA_TOTAL_MB`). A bulletin may consist of images only. The parties who can
see the bulletin see its images. Clicking a thumbnail enlarges it; "Download original" hands over the file exactly as it
was uploaded.

The "Remove location and device details" box in the writing box is on by default: the location, date and device data
inside JPEG and PNG photos (EXIF, XMP, IPTC, comments) are removed in the browser before upload. The picture is not
recompressed and keeps its quality; only the orientation is kept so the photo does not turn sideways. WebP and GIF files
are left alone. With the box off the file is uploaded byte for byte and its data reach whoever downloads it. The choice is
remembered in that browser.

Images are not part of project files or automatic backups. To move them, tick "Also download the images" in the
"Download project file" window: the bulletin images download as a separate .zip file (not encrypted). In the new
committee opened from the project file, choose "Upload image backup" in the user menu as Crisis Staff and give it that file;
the server checks it and attaches the images to their bulletins again. Image-only bulletins come back too.

**Prepared updates.** The Crisis Staff can prepare a development before the session and publish it with one click during
the session. Only the Crisis Staff sees the "Prepared updates" section of the Updates tab. "New prepared update" switches
the writing box to package mode: the note, images, location and audience are written as for a bulletin, but saving does
not publish anything. The package is created on the first save; if you cancel, nothing empty is left behind. A draft already in the box becomes a package with "Keep as prepared". The "Settings" window holds a
title that only the Crisis Staff sees, the items, country changes and layers to reveal ("Add the selected item" takes the
selection on the map) and "Take a save point before publishing". Under "What should happen to countries on publishing?" you
can add up to five ready-made events (an oil shock or a strike, chosen as in "Start an event"): they start together with the
bulletin and delegates learn nothing before that. "Publish" first opens a confirmation that says who will see it, what will be
revealed on the map, what will happen to countries and what will be skipped. After confirming, the bulletin goes out, the listed
items open to the bulletin's audience and the package leaves the list. Revealing only widens an audience; it never narrows
an item that is already visible. Publishing cannot be undone, and nothing is ever published on a timer or by itself.
Packages are kept in automatic backups and project files but not in save points. Package images are not part of project
files or the image backup; in a committee opened from a project file the package arrives without its images.

**Agreements and decisions.** This section of the Updates tab keeps ceasefires, peace, alliances, sanctions, trade agreements and UN
resolutions with their dates. With "Record an agreement" the Crisis Staff chooses the kind and the sides (or countries); a short
text and an end date are optional. The "What will change?" lines are written before you put it into force: a ceasefire, peace or
alliance changes the relation of the parties in the War tab, and sanctions or a trade agreement change the tie between the
countries, in the same step. With "Change the relation on the map too" switched off it is only recorded. Ctrl+Z undoes all of it
together. A ceasefire or peace never breaks two sides that are already allies.

You choose who sees it as for a bulletin; the default is the sign-ins of the sides concerned. They read the names of the sides and
the text and cannot change anything. If one side is a country they cannot see or that was deleted, the record is never
sent to them; the card says so. A sanction or trade
tie also stays on the country screen of everyone who sees both countries. An agreement whose time is up does not end by itself: the
desk is told, and you choose "Extend" or "End". Ending it says what the relation turns into (a ceasefire becomes Hostile, an alliance
Neutral, the sanction or trade tie is removed); a relation that another agreement still covers stays. The record stays under "Ended".

**Upcoming tasks** (Crisis Staff only). On the same tab, vehicles whose repair will finish, wounded who will return, debts falling
due, agreements about to end, units on their way and the reminders you write with "Add a reminder" are in one list, by game date. The
box that opens from the date, and the "Advance the date…" window, say what falls due up to the day you are going to. When the day
comes there is a notice and the row has a single button: Repair, Bring back, End, Move, Done. Nothing happens by itself; only a debt
is still paid on its own and the list just mentions it. Repairs and wounded are not listed when the repair time in the balance
settings is 0, because nothing has to wait.

"How many days to a place?" is in the right-click menu and the panel of a unit. Click the destination on the map and it suggests a
number of days from the distance and the slowest unit (game figures such as 30 km a day for infantry, 60 km for tanks, 600 km for a
warship; straight line). You can change the number. "Remind me" does not move the unit: on that day a "Move" button appears in the
list. Delegates cannot see the list, the reminders or the destination anywhere.

Agreements and reminders are kept in backups, project files and save points, and returning to a save point brings them back as they
were. A template keeps the agreements; it keeps the reminders only if the game date is taken too.

### Notifications and sound

When a new bulletin arrives, a short alert sound plays in the browser; on phones that support it (Android), the device
vibrates. Sound is on by default; since browsers do not play sound before an interaction, it starts with the sign-in
click or the first tap on the page. A system notification can also be shown while the tab is in the background or the
window is not focused: open "Notifications and sound" from the account menu and press "Ask for notification
permission". The same window turns sound and vibration off, and "Try the sound" plays it once. Tapping the notification
brings the app forward and opens the bulletin. Delegates and observers see a short hint leading to this window a few
seconds after signing in, once per browser.

- A delegate is alerted only for bulletins they can see. The notification never contains the bulletin text: only the
  committee name and the number of new bulletins.
- The Crisis Staff does not hear a sound for its own bulletins; it does for bulletins from another Crisis Staff account.
- System notifications work only on a secure connection: the shared https link and the address of this computer itself
  (localhost). On a local network http address (Wi-Fi) only the sound plays.
- On iPhone and iPad, system notifications work only in an app added to the Home Screen (Share, Add to Home Screen;
  iOS 16.4 or later). In a Safari tab the sound keeps playing.
- The app alerts you while it runs in an open tab; with the phone locked or the browser closed, notifications may not
  arrive.
- Settings are stored only in that browser and nothing is sent to the server. The notification worker
  (`public/sw.js`) does not cache pages or intercept requests.

### Running the session: the room, advancing the date, phones

The **Invite** window in the top bar also shows the join address as a QR code, so delegates can scan it with a phone.
"Presentation mode (projector)" in the account menu hides the panels and shows public content only; it stays on when the page is reloaded. The presentation
header carries the committee name, the game date, the clock, the icon scale (1x, 1.5x, 2x) and a QR button; a newly
published public bulletin appears as a card for a few seconds. "Print the map…" (Ctrl+P) sends the map to paper or PDF.

The presentation screen can be driven from another tab. While the projector tab is in Presentation mode under a Crisis
Staff account, the other Crisis Staff tabs show a chip in the top bar with the number of connected presentation screens.
"Send my current view" in that chip moves the projector to where you are looking, and "Close the card" closes an open
bulletin card. "Send to the presentation" in the saved views menu and "Show on the presentation screen" on a public bulletin card
reach the same screen. Commands go only to Crisis Staff tabs in Presentation mode; delegates' maps do not move. The whole
room sees the position you send, so pick a spot that does not give away a hidden item.

Touching a country on the presentation screen opens a large card in the bottom left corner: stability, treasury, GDP and
unemployment or inflation. The card shows public values only; a secret section, the monthly net and the playing party are not on
it. It follows the date and closes when you touch the same country, an empty place or the X.

When the crisis team has more than one member, the map shows who is working on what. When one Crisis Staff member selects
items, the others see a small chip with that member's name next to those items; if you select the same item, a note
appears in the right panel. This is information only: it does not lock the item and nothing is saved. Delegates,
observers and the presentation screen never see the chips.

The Crisis Staff starts a countdown from the clock chip in the top bar (1 to 180 minutes, optional label), extends it or
stops it. Delegates and the presentation screen see the countdown too; only the Crisis Staff can change it. On a phone
the chip floats over the map. The committee name in the top bar stays readable while the countdown is on: on desktop,
when space runs out, the bar first hides the clock and save labels, then step by step the brand name, button labels and
the logo (with the demo committee's name, at least 142 px were left for the name at 1280 px). On phones, if the name
does not fit between the right-hand buttons, it moves to a second line of the top bar and is shown in full.

Up to three bulletins can be pinned in the Updates panel; pinned bulletins stay at the top of the list. The browser tab
title shows the number of unread bulletins.

When you move the game clock forward, "Advance the date…" in the History tab (also in the account menu) gathers four
jobs in one window: take a save point, advance the game date (1 day by default, with "+1 day", "+1 week", "+1 month" and "+3 months" buttons), pick the time of day and the weather,
and compare with the previous save point and put the summary in the bulletin box. The suggested name looks like
"Save point 4" ("Kayıt 4" in Turkish); the number also continues from names such as "Tur 3 sonu" in older committees.
Each step has its own checkbox. If one fails, the finished steps stay marked "Done" and "Apply the rest" carries on. The
summary is not published: it arrives in the compose box as a bilingual draft whose visibility starts as
"Crisis Staff only". Undo reverts the date and the conditions; the save point stays. If the committee has country
statuses, the window shows the note "Treasuries update by themselves with the date": the treasuries are processed as the
date moves on, with no separate step; where the linked economy is on, GDP, population and levels change too (see
"Country status and economic facilities" and "When the date moves on" below).

**Save point player** (Crisis Staff only). "Play save points" in the "Save points" header of the History tab, or the eye
button ("Preview") on a save point row, shows the save points in order, read-only; the live map does not change and
nothing is sent to anyone. Move with "Previous" and "Next", the left and right arrows, PageUp and PageDown (presentation
clicker), Home, End and the "Go to save point" list; the last step, "Now", is the live state. Leave with Esc or "Exit".
While previewing, editing, undo and printing are off; the War panel shows the live state. In presentation mode the strip
does not show save point names ("Save point 2 of 3") and only what is public both in the save point and today is shown.
Bulletins are not stored in save points.

The **Tally** section of the War tab adds up losses, killed, wounded, captured, vehicles and civilian losses per party
from the battle reports applied to the map. You choose the range: whole session, since the last save point, between
two save points, or a game date range. "Enlarge" opens the table in a window; "Post to bulletin" puts a neutral summary in
the compose box as a draft. The closed heading gives people and vehicles lost in one line, and a column that is zero
throughout is not shown. The counts include losses of hidden units, so choose who can see it before publishing.
Aircraft from a carrier with a chosen air wing that are shot down or lost with their ship count as vehicles lost for the
ship's party; the abstract air wing is not counted, since its losses are not permanent. The crews of lost vehicles, aircraft and
ships are part of the people lost; a line under the table says how many.

The list keeps the latest 50 reports in full. Older applied battles stay under "Older battles" with their date, parties and total
losses, and the tally and the chronicle keep counting them. The chronicle also gives each party's personnel and vehicle losses per battle. An old report that was never applied is deleted without a trace.

In the Parties tab the Crisis Staff gives a party an opening view with "Use this view as their opening view" in that
party's ⋯ menu. The delegate's map opens there on first entry, and the "My area" button at the bottom right returns to
it. The delegate sees this location, so pick a place that does not give away a hidden item. The "Saved views" button in
the same corner gives the Crisis Staff bookmarks (up to 20), and keys 1-9 jump to the first nine while presenting. Saved
views are never sent to delegates.

A bulletin can be attached to a place or an item: "Use the map centre" or "Link the selected item" under "Add" in the compose box,
or "Attach to a bulletin" in the map's right-click menu. The card then shows a "Show on map" button. For a bulletin
linked to an item, only parties who can see that item get the button; if the item is hidden, the location is not sent
either.

On a phone, delegates and observers get two large tabs at the bottom of the screen: Map and Updates. The number of
unread bulletins sits on the Updates tab as a badge. On a touch screen the back button closes the open window; with no window open it
goes to the previous page as usual.

An item placed by a delegate with editing rights is seen only by people using that sign-in and the Crisis Staff until the Crisis
Staff shares it with others; the item's panel says so.

### Country status and economic facilities

The country status (formerly the "Government sheet") keeps the economy of a real or fictional country, its welfare,
institutions, foreign relations, cabinet and political parties in one place. Real countries can start with the official
population and economy figures of the World Bank; the list of currencies and the starting rates are official too. From the
first day on, everything is the committee's own scenario: interest, debt and the linked economy are calculated from these
numbers, and they are not estimates for a real country.

Only the Crisis Staff creates and edits a country status, but everyone can see it. Click a country on the map and press
"Set up the country status" in the "Country status" section of the right panel (the panel of a new country born on the map has the same
section). The window asks "How should this country start?" and shows four steps. None of them needs typing:

1. Currency. The country's own currency and its rate are already chosen; "Change" opens the list. For a new country the
   button is called "Create a fictional currency".
2. Country type and size. For a country with official data the first card is "Real data", and it comes selected (see
   below). The ready types: "Rich industrial country", "Middle-income country" or "Fragile country"; small (5 million),
   medium (30 million) or large (120 million people). The choice fills about 60 fields that fit each other: population,
   GDP, income and spending, treasury, debt, trade, wages, interest, tariffs, age structure, levels.
3. Who plays it? The party with the same name as the country is already chosen; pick another one or "Nobody". The
   sign-ins of that party become the delegation of the country: they see its treasury and the "Why?" page.
4. Fine tuning. GDP, inflation, unemployment rate, debt / GDP, stability and treasury move with minus and plus buttons.
   With real data this step is replaced by "It will start like this": the opening values and their years.

"Done: set up the country" creates the country in a single change (Ctrl+Z undoes it in one step) and switches the linked
economy on. So a country takes three clicks: type, size, "Done". Every step can be skipped; pressing "Done" right away
creates the country with its real data or, if there is none, as a middle-income country of medium size. The values of the ready types are fictional starting points chosen for game balance. If the
currency has no rate, amounts are suggested on a dollar scale and the screen says so. Two small paths sit below:
"Start blank" opens the Economy page under "All data", and "Import from Excel…" reads the committee's file. A country
started blank comes into being when you fill in the first field.

A new country owes part of its debt in dollars: 40% in a middle-income country, 30% in a fragile country. The total debt
and the monthly net stay the same, but a falling currency makes the burden heavier, and high inflation does not erode a dollar debt. A rich country, a country whose
currency is the dollar and a country without a known rate have no such item. Relations with the other countries that have a
status start neutral (5/10) and no rows are written; if another country had already scored this one, the new country starts with that score.

**Real data.** 215 countries and territories can be set up with the latest official World Bank values: population, GDP,
growth, inflation, interest, trade, budget, debt, workforce, health, education and governance scores. The figures ship with
the program, which downloads nothing while it runs. The year is written next to each value; the "Why?" page opens with
"Start: 34.9% · World Bank, 2025", and "All data" shows the same note under the field. "Sources" lists every indicator, the
years and the licence. Levels are the official score turned into a step of the game, and both are shown.

A field without an official value is not estimated: it stays empty. No country publishes its treasury, so that dial says "No
official value"; "Use game value" fills it in one tap and "Enter" asks for the amount. "Fill only the treasury and budget" fills the
treasury, monthly income and spending; "Fill the empty fields with game values (n)" fills them all from the ready type of the
country's income group, scaled to its own GDP. "Fields without an official value" on the setup screen asks the same: "Treasury and
budget only" (selected at first: the treasury is what gives spending a result and what the delegate sees), "Leave empty" and "Fill
them all". Such a field is marked "game value".

Where GDP is not published (North Korea, for example) the monthly budget is filled balanced. An empty treasury stays empty until you give it an amount. The whole monthly shortfall, reinforcement and disaster costs and a debt that
falls due go into the domestic debt; a surplus does not add up. Aid or a loan paid into an empty treasury shows there and is spent first; when it
runs out the shortfall goes into the debt again. Where the total debt is not published, what is borrowed during the game is
counted on its own: the debt ratio says "external debt and ₺... borrowed since the start", and only the part above the usual debt carries interest, added to the debt at the start of the month. Where
external debt is not known either and the treasury is in the red, it says "only the overdraft is known".

An empty level (such as port access or social services) stays empty on the screen but still has results: the engine treats it as
"Moderate", only to measure change. So trade, growth and stability move in a country whose port is blockaded, that goes through an epidemic or
gains a facility, and the "Why?" line says "its starting level is unknown". Entering the level for the first time moves no other number.

Most countries start with a deficit. The monthly gap of the first day is covered by new debt every month and shows in the
monthly net as "New borrowing"; what is borrowed never exceeds the real shortfall of that month (higher taxes first reduce borrowing), and any
later change comes out of the treasury and, once that is empty, goes into the domestic debt. Where the opening deficit is above 10% of GDP (Ukraine, for example), the part
above it is the line "Foreign support (game value)" and is not added to the debt. With "Change…" under the monthly net the Crisis Staff lowers it, raises it or
switches it off; the shortfall then comes out of the treasury. Public spending follows the opening growth per person: without events a country does not grow rich by itself.
The average rate on the debt also starts at its real
value and moves by as many points as the interest rate does.

On a country set up earlier, "Switch to the real data…" shows what will change and asks first: fields with an official
value change, while the treasury, the lists and the currency stay. If the country comes from another size, values without an
official figure, such as wages, the debt limit, income and the number of employed, are scaled to its new size. Each step is undone by one Ctrl+Z.
Places without data (Taiwan, the Vatican, Western Sahara) use the ready types, and the screen says why. For a new country, or one whose
land changed, the real data is worked out from the share of the land it holds; sizes such as population and GDP say "game estimate" instead
of a year, and the source line names the countries whose data was used. A
country whose currency has no known rate is set up in dollars. If the game date is before 2015 a ready type comes selected;
the real data can still be chosen. Delegates see the years and the source but cannot change anything, and the source of a
secret section does not reach them.

**Set up the countries.** All countries of the committee are set up in one window: "Set up the countries…" in the World
section of the Updates tab, the second task of the getting-started card while there are no countries, or "Set up several countries…" on the setup screen of a country. The countries come by
themselves: a party with the name of a country, a country with units or facilities on the map, a country whose provinces
or border changed, and new countries born on the map. Any other country is added by name: the full name comes first, Enter adds it, and the new
tile goes to the top of the list. Short and official names are found too ("DPRK", "Islamic Republic of Iran").
"Add their neighbours" adds the land neighbours of the chosen countries, "All countries" adds every country with official data, and "Remove the added ones" takes both back. Each country is a tile; its type and size change
as you tap them, and the party that plays it is picked from a list. A country with official data comes with
"Real data" selected and shows its population and GDP on the tile; the others start as middle-income and medium, and the app
suggests no type for them. "Apply to all" gives every chosen country the same type and size, and holds the "Fields without an
official value" choice. A country that already has a status is listed under "Ready" and does not change, unless you use
"Switch to the real data…" on the same line. "Set up n countries" is a single change
(at most 250 countries), and Ctrl+Z undoes them all at once. "Paint in the party color on the map" comes ticked: a new country shows in the color of the party that plays it, and everyone
sees it. No color is asked. For countries set up earlier, "Paint in party colors" on the "Ready" line does the same; a country you painted by hand does not change. A province that changes hands takes
the color of its new owner.

**Suggestions for the desk.** At the top of the Updates tab, only when needed and only for the Crisis Staff, two lines appear. "Link to
its country" links the parties that carry the name of a country they do not play (it is in the Parties tab too; a party marked
"No country" is not suggested). "Fill the treasury and budget" fills the real countries whose treasury or monthly budget is empty. Each is undone
by one Ctrl+Z; "No" hides the line for those countries in this browser.

**Who plays it?** On a country that is already set up the same choice sits at the top of the Status screen; "Change"
opens the party buttons. When the party changes, the sign-ins of the old party leave the delegation and those of the new
one join; sign-ins added by hand under Settings stay. "Nobody" empties the delegation. A sign-in added later to a party
that plays a country sees that country by itself; one that leaves the party or moves to another no longer does. A
delegation given through a cabinet is not touched. A sign-in added to a party that is only linked to the country by hand,
while its other sign-ins are not in the delegation, does not see it either; the first sign-in of a linked party without any
does. If the other desk moved sign-ins in the meantime, Ctrl+Z brings the party back with its sign-ins of today.

Once it exists, everyone outside the Crisis Staff (delegates, observers, the presentation screen) can read the country
status. On the panel of a country without a card, delegates see "The Crisis Staff has not set the status of this country
yet." The "Who sees how it looks on the map?" box in the country panel covers only the name, color and border on the map;
who can read the country status is written separately in the summary.

The panel of a country with a card starts with a short summary: a strip in the country's map color, the delegation, a
currency chip ("₺ TRY · 1 $ = 40 ₺"; tap it for the last change and the "Exchange rates" button), four dials, up to
three warnings and right below them "Open the country status". Under that comes the "Affecting this country" list (up to
five rows; clicking a row shows the icon on the map). A delegate in a delegation can press **My country** on the right
of the top bar to bring the map to their country and open its status; the Crisis Staff, observers and delegates without
a delegation do not see this button.

**The status screen.** The window always opens on a single screen, with no tab strip. From top to bottom:

- Header: the country's name, its map color as a strip, and the delegation.
- Dials: Treasury (with a monthly net arrow), Stability, GDP (with a growth arrow), Unemployment rate or, if that is
  missing, Inflation, Debt / GDP (with the foreign share) and Exchange rate ("1 $ = 40 ₺", with an arrow for the last
  change). An empty dial is not drawn (on a country set up with real data the Crisis
  Staff sees it as "No official value"). The treasury is different: it is there even when empty, and the delegation reads "Not entered by the
  Crisis Staff yet" and what comes in or goes out each month. A dial that started from an official value shows its year; once the game changes the value, "game estimate" takes its place. A new country made from provinces never shows an official year; a country that uses the dollar has no exchange rate dial.
- Warnings, at most three: such as "The treasury runs out in 4 months", "Port is damaged: income and effects
  halved", "Corruption very high", "Close to the debt limit: 85% used". Tapping a warning opens the matching tile; a
  facility warning closes the window and shows the icon on the map. The rest show as "+2 warnings".
- Taxes and public spending (while the linked economy is on; only the Crisis Staff changes them): five steps from "Very low" to "Very high". The effect of one step up
  and one step down is written below. The same levers are on the "Economy and treasury" page.
- Next to the warnings, only when there is something to show: occupied or blockaded facilities, political turmoil and
  refugees hosted. The Crisis Staff and the country's delegation see the last two.
- Monthly net: three large figures (at the top of the window for a delegate), "Comes in each month", "Goes out each month" and "Left at the end of the month" ("Added to the debt
  each month" when the treasury is empty), seen only by the Crisis Staff and the country's delegation. Below them the items: income,
  facilities, tariffs, interest received and new borrowing on the plus side; spending, the army, domestic and foreign debt
  interest on the minus side; a line for occupied provinces if there are any. Each has its own amount.
- Three closed sections that show a summary and open when tapped. "Interest, tariffs, wages and exchange rate" (Crisis Staff
  only): what a button will do is written before you press it, for example "Interest rate +0.25 pts: inflation -0.06 pts".
  "Debt" and "Sanctions and agreements" are explained separately below. While the linked economy is off, a "Switch on" line
  sits above them.
- Group tiles: Treasury, wages and ownership; Growth and prices, Trade, Population and workforce, State and security,
  Infrastructure, Production, Social life, Crime and exploitation, Health, Population structure. A tile shows the
  group's overall state on one bar and its weakest field ("weakest: Rail transport"). Tapping it opens it; the fields
  show as large numbers and gauges. Empty fields are not drawn. The Crisis Staff sees a chip such as "Missing: 3" on a
  tile; it opens the empty fields with ready values, so they can be filled without going to "All data". Groups with no
  value at all wait as chips in the "Empty groups:" row below.
- Headlines: the last three events and the latest effect notifications, newest first. Effect notifications live only in
  that tab's memory and are gone after a page reload.
- Affecting this country: the icons that affect the country.
- At the bottom, "All data": Economy and treasury, Society, Politics, Events and, for the Crisis Staff, Settings. These
  are the detailed entry pages; the "Status" button brings the screen back.

**Color and direction.** Every field has a direction: high is good (stability, education), high is bad (corruption,
inflation), or neutral. Gauges are green, amber or red by that direction. Color is never alone: "good", "watch" or "risk"
is written next to it. A neutral field stays grey. The system picks these colors; nobody is asked.

**On a phone.** The same screen comes shorter. Taxes and spending, the last date step and the other sections start
closed and open on touch (the monthly net is open for a delegate); tiles stand in pairs. The effect of a lever is written with arrows instead of numbers ("monthly net ▲
growth ▼"); touching the arrows opens the figures and the reasons.

**Trend.** When the Crisis Staff changes a number or a level, the old value is kept. The dial and the tile row then show
▲ or ▼ and a note such as "was Moderate". Only the last change is kept. No arrow appears for values written before this
version, for a field entered for the first time, for text values and for values imported from Excel. The treasury's
arrow comes from the monthly net. The trend of a secret section is secret too.

**Course over time.** As the game date moves on, five indicators of the country (stability, inflation, growth, treasury, GDP) are
kept at the start of every month. A small line and the starting value sit under the dial; tapping it opens the large line:
"Since 15/01/2026: 34.9% → 37.9% (+3 points)", the highest and the lowest month and, if you want, all months. Each month can be
read with a finger, the mouse or the left and right arrow keys. At most the last 60 months are kept. Everyone sees only the
indicators open to them: the line of a secret section is not sent, and if the section is opened later, the months that passed while
it was secret stay blank; the same goes for a country that was hidden on the map and is revealed later. If the treasury movements are secret, so is the line of the treasury. Ctrl+Z undoes the line too; if the date is moved back and "Continue from here as they are" is chosen,
everything after that day is dropped. The line of a country switched to the real data starts again.

**Editing by the Crisis Staff.** Every number has its unit next to it; you never type "%", "₺" or "a year". The dials
and tile rows have minus (-) and plus (+) buttons: one step on a level; on a percentage it depends on the field (0.5
points for inflation and growth, 0.25 for interest); about 5% of the value on money and people. Shift+click takes a big
step and holding the button down speeds up. The pencil button opens a box for the exact number; the box accepts numbers
only, and for money and people the chips "K", "M", "B" and "T" choose the scale (typing "12M" works too). An empty field
shows "ready:" chips instead: 2%, 6% or 15% for inflation, 30% or 60% of GDP for debt, and so on. One tap writes the
value. The "..." menu of the status screen holds "Add to / take from the treasury…", "Process income and expenses
now", "Treasury ledger" (opens the treasury movements) and "Import from Excel…". Delegates and observers see the same
screen read only: no minus, plus, pencil, ready chips, levers or "...". On a phone (below 720 px) the screen is one
column, the dials sit in pairs and the buttons are large enough for a finger.

There is no separate save: the field you type in is sent by itself after 600 ms and changes only that field. If someone
else takes a loan or advances the date while you are typing, both stay. Changes made while offline are kept and sent when
the connection returns; if someone else changed the same field meanwhile, only that field is not sent and you are told
so. If two people change the same list row, the later one wins and is told so. On the "All data" pages:

- A large number is shown in readable form next to the box as you type ("60,000", "= ₺1.2bn"), also for unit counts, prisoners and
  facility amounts.
- Number boxes accept thousands separators ("1,500,000", "1 500 000"); in the English interface the decimal mark is a
  point ("12.5"). In unit, aircraft, prisoner and split counts both separators mean thousands: "60.000" and "60,000" are sixty
  thousand. Short forms such as "12M", "1.5B" and "300K" are read too. Text that is not a number is not saved and
  the box says "Numbers only"; use "The committee's own rows" for explanations. A text value from an older committee
  ("8-12%") stays as it is, is marked "text value", and the numbers in it become one-tap buttons.
- A value that follows from other fields (trade balance, unemployment rate, number of employed, dependents and so on) is
  shown by itself with the word "calculated"; "Type by hand" lets you overwrite it. When icons have an effect, the rates
  use the values shown.
- Shares that add up to 100 (age structure, urban population, foreign ownership) are a single bar you drag; age has the
  ready choices "Young", "Balanced" and "Ageing".
- Four fields that used to be text (life expectancy, working day length, rural / urban population, domestic / foreign
  ownership) now have a number. The old text is not deleted: it stays below the number as "old note", with
  "Turn into a number" and "Delete the note".
- Levels are a bar of six segments: None, Inadequate, Low, Moderate, High, Very high. Pressing the selected segment
  again clears the value. On the Society page fields sit in folding groups ("Infrastructure 5/7"); "Only filled fields"
  hides the empty ones and "+ Add a field" brings one back.
- Lists (foreign relations, regions, cabinet, political parties, security institutions, events) let you add, delete and
  move rows up and down. A foreign relation row whose name is a country name in either language (for example "Namibia"
  or "Namibya") is linked to that country on the map; any other name stays a free name. Relation scores go from 0 to 10.
- "The committee's own rows" at the end of each field section hold information that is not in the catalogue as a label
  and a value.
- Settings (Crisis Staff only): Delegation, Secret sections, the note everyone reads, and "Delete the country status…".

**What stays hidden.** Everyone outside the Crisis Staff sees the country status; the old "Who can see the sheet?"
picker is gone. The parties chosen under Delegation in Settings are this country's delegation: they read the whole card
and the facility figures, and they cannot edit. Sections ticked under "Secret sections" are seen only by the Crisis
Staff and the delegation; if the economy is secret, the base income/expenses, the treasury movements and the debt items
are secret too. If welfare is not secret, rivals see the current value of stability but not its cause (the effect of
icons). The list of treasury movements (the treasury ledger) is always seen only by the Crisis Staff and that country's
delegation; other parties see the treasury and the debt only roughly (a treasury of "~120bn" instead of 123.4bn, a debt of "~10.7tn" instead of 10.72tn), so the
cost of a hidden army cannot be read from either; over a long game the trend may still give a vague idea. A delegate never gets the card of a country they cannot see. In
older committees, cards set to "Crisis Staff only" or "Selected parties" open to everyone when this version arrives;
close any section that should stay hidden under "Secret sections".

When an icon on the map is linked to a country, it affects that country's status: it brings monthly income or expenses
and changes levels such as stability, or figures such as GDP and unemployment. Such icons are called facilities. When
the Crisis Staff selects an icon, the icon panel shows an "Effect on a country" section. For an icon whose glyph is
recognised (a mine, a refinery, a port, a field hospital and so on) the section opens with a suggestion: the kind comes
from the glyph, the country from where the icon stands, and "Make it a facility" sets the kind, the country and the
kind's ready effect in one click. Another kind or country is chosen under "Different kind or country". A facility can
also be placed from the "Facilities and effects" part of the Economy and treasury page under "All data": choose the kind,
press "Place on the map" and click the map (that card's country is linked).

Every kind has a ready effect: a public institution gives overall stability +1, a mine gives mining +1, an unrest
hotspot gives stability -1 and government control -1, and so on. Bank, trade centre and "Other" have no ready effect. In
the effect editor "+ Add an effect" adds up to eight effects: a step from -3 to +3 on a level, an amount on a number.
"Use the ready effect" goes back to the kind's list. The chips at the top of the section show the effects, and the "In
the country status now" line shows what changes on the card. Income, expenses and the note are in the "Figures" part;
a new facility starts with the "Medium" amount worked out from the country's GDP (or else its base income). The "None /
Small / Medium / Large" buttons under the kind change it with one press; if the country status has no GDP the amount is 0
and the buttons do not show. Unrest, smuggling, pollution and a blockade earn nothing. When the kind changes a ready size
moves to the new kind, and an amount entered by hand is left alone. "Remove the facility" in the "..." menu leaves the icon on the map and removes only its effect on the
country.

A facility has a single status, picked from the icon's status chips at the top. A working facility gives its full
effect. A damaged facility gives half its income and effects and keeps its full expenses; half a step does not change a
level ("+0.5" is shown). A destroyed or planned facility has no income, expenses or effect, and deleting the icon
removes the effect too. The "Closed" switch in the section stops the facility by the Crisis Staff's decision: no income,
expenses or effect. On a damaged or destroyed facility the "Repair" button sets the icon to Active and also clears
facility damage left from an old save; it leaves the Closed setting alone. When the owner changes, a layer is deleted,
Ctrl+Z is used or a save point is restored, the effect comes out right by itself.

The value the Crisis Staff writes on the card stays as the base and is never overwritten; the value shown is the
effective value, the base plus the effects. The Stability dial shows "base Moderate, +1" under "High", and a level row
shows "now High (+1)". If the base is empty or text, no effect is applied and the row says "No base set, N effects
waiting".

Who sees what: the Crisis Staff sees the base, the effective value and every icon's effect. The country's delegation
sees the card's effective values and the figures and effects of its own country's icons; the effect of icons it cannot
see is given as a single total, without names or places. Other delegates, observers and the presentation screen see only
the effective value; neither the base nor the breakdown is sent. Nothing of a secret section is sent, neither its values
nor its effects. Everyone who sees an icon sees its kind, its linked country and its status. A delegate cannot change
the status of an icon that affects a country, move it or delete it.

On the map a small badge sits at the top left of an icon with an effect: a coin shows the direction of money and a
column the direction of stability with arrows, and other level effects are a single dot. A damaged facility's badge has
a dashed frame; a destroyed, planned or closed one is struck through. The tooltip says it in words: "Botswana · +2.6M
Rand a month · Overall stability +1 · Damaged: half". The Crisis Staff sees the badges, and so does a country's
delegation on its own country's icons; rival delegates see only the occupation and blockade marks, the presentation
screen and "View as" see none. Whoever sees badges with figures also gets an "Effect lens" button at the top right of the
map: while it is on, everything without an effect fades. It only changes the view. When changing or deleting an icon changes a country's effective level or monthly net,
the Crisis Staff and that country's delegation get a short notification: "Gaborone University was damaged: Botswana
stability High → Moderate". Several changes are gathered in one notification.
The delegation also reads its war fatigue, a population that changed with territory, and sanctions or agreements that touch its country.

Monthly income and expenses: the monthly net of the facilities is added to the base income (taxes etc.) and base
expenses (salaries etc.) on the Economy and treasury page and shown on the Treasury dial as "a month". Foreign debt
interest joins the sum when there are debt items, and tariffs and domestic debt interest when the linked economy is on.
The base income and expenses boxes show today's amount, and what you type is today's amount too; it then grows with prices.
Facility figures are written in the currency of the country that owns the facility. When the country a facility is linked to has been deleted,
its panel says "no owner" and its new country is picked from the list; the window that deletes a country says how many facilities lose their owner.

The treasury is processed with the game date by itself. A new card starts on the current game date. When the date moves
on (the date chip, its "+1 day", "+1 week" and "+1 month" buttons, or "Advance the date…"), every card's days in between
are counted, each day being the monthly amount divided by the number of days in that calendar month; the amount is added
to the treasury and a row is written to the "Treasury movements" table. The same days are never processed twice. Ctrl+Z
undoes the date and the treasuries together; if the date goes back, the treasury is left alone. So a facility destroyed
later does not take back the income of the days before. If the gap is longer than 3660 days or the treasury limit would
be exceeded, that card is skipped and a short warning names the countries. "Process income and expenses now" stays in
the "..." menu of the status screen as a fallback for processing by hand. A card from an old save that has not started
yet starts by itself the first time the date moves on; "Start from today" starts it without waiting. In the "Add to /
take from the treasury…" window the amount is written as a positive number, then you choose "Add" or "Take". If the
treasury was written as text rather than a number (for example "12 Million Rand / month"), the first processing or
manual movement starts from 0 and replaces the text with a number; Ctrl+Z brings the text back.

A jump of more than a year asks first and says how many countries will be processed for how many years. When the date is
moved behind the day the countries were processed up to, two ways are offered: "Undo the last advance" (if your last move
was a date advance; the treasuries and values go back too) and "Continue from here as they are" (the treasuries stay and
the economy goes on from the new date). If you miss the window, the country status keeps a line saying the economy is
standing still, with the same button.

A country hidden on the map (merged or hidden by hand) is not in the World list and is not processed when the date moves
on. Its country status is not deleted: when the country comes back to the map it goes on from the date of that day, and
the months in between are not processed.

The country status changes hands with the territory. Every province has a fixed share of population and GDP; a country is the
sum of the places it holds. However the published border changes (transferring provinces or territory, splitting, merging,
bringing back, editing the border by hand, drawing or deleting a country, resetting changes), the share is applied on its own;
a difference under 0.05% does not count. If an ongoing event is cutting the income of the giving country, the receiver gets the reduced income
too, so the total does not swell. When the event ends, both countries go back to their income without it. If one of the countries is taken off the map while the draft is waiting, the share still applies, and so
does the rate the Crisis Staff chose; the result is the same as publishing first and removing it afterwards. When the territory is given back both countries return to their old values: even if
exchange rates, war or manual entries changed the cards in between, as much leaves as came. The share of land that belongs to
nobody, or goes to a country without a status, leaves the status of the country and comes back with the land. Land that comes from a country without a
status brings the population and GDP it has in the official data of that country. Borders and countries only the Crisis Staff can
see do not count.

In the Transfer territory, Transfer provinces and Split windows the "Share the country status too" box starts ticked. The
window says "Turkey: 1.4% of the population, 1.5% of the GDP, 1 facility → Syria" and shows the population, GDP, treasury and
debt that go over; a single slider changes it, and with the box off the country statuses do not move. After a border edited by
hand the message says how much went over; "Keep the economy" leaves the new border and puts the country statuses back.
Population and head counts, GDP, treasury,
debt, foreign trade, base income and expenses are shared, and the facilities in the area go over. Rates and levels stay
where they are; in the linked economy a transfer is not a shock by itself. If the currencies differ, the amounts are
converted at the exchange rate; without a rate the money is not shared and the window says so. After a split the new country
is born with its share and with the levels, rates and currency of the old one. With "Shake the
public" ticked the giving country goes through political turmoil in proportion to the loss (it halves in 6 months); it
starts ticked when the two sides are hostile or the country is tired of war. For a country delegates can see, the status
changes in the same publication as the border: nobody can read anything before it, and a discarded draft leaves no trace.
One Ctrl+Z brings everything back. If someone else changed the shared numbers of one of the two countries in the meantime, the undo
stops as a whole and says why: going back halfway would count people and money twice.

**A new country.** A country born on the map is like any other. Whether it was split off, made from provinces or drawn by hand, the moment
it is published it comes with its people, GDP, budget, currency, neighbours and relations; the values are worked out from the share of its
land, and if it took land from several countries their shares are added up. If the country the land comes from has no status, the share is taken
from its official data. If a party carries its name, that party plays it. The fastest way is Borders › "Set up a new country": pick the
provinces and type the name. It uses the country panel and stands in the "Countries" group of the left list; a right-click on it opens the
country menu. A country cannot be duplicated; a pasted copy is a plain area. When you delete it, the confirmation asks what happens to its land: by
default the land goes back, with its people and economy, to the country it came from; with "Leave it unclaimed" its value waits until the land is
claimed again. The same question comes up for a multiple selection, for Ctrl+X and when a layer is deleted: one window, one action and one Ctrl+Z
however many countries there are. If the country the land came from was merged into another one, the land goes to the country that holds the rest of
it. A country cut with Ctrl+X goes back to its place as a country with Ctrl+V; its economy is worked out again from its land, its cabinet and notes
do not come (use Ctrl+Z for those). A province with no owner set by hand belongs to whoever holds most of it. Where there is no official data (Taiwan, for
example) the country starts with the set-up screen.

In an old committee the territory may have changed while the country status did not. Nothing is recalculated when it opens; the
country window shows the line "Official population of its land on the map 47m, on the card 60m". "Recalculate from the map" shows
both figures and asks for confirmation: population and GDP move to the official values, treasury, debt and trade change in
proportion to the GDP, rates and levels stay.

Occupation and blockade are worked out on their own. When an enemy land unit within 15 km of a facility of a country with
the linked economy is stronger than the friendly units there, the facility becomes "Occupied": income and effects stop,
expenses go on. When enemy ships within 100 km of a port are stronger than the friendly ships, the port becomes
"Blockaded": income falls to a quarter and the port access of the country drops for the time being. It ends on its own
when the unit leaves. In a ceasefire the armies stay where they are, so an occupation goes on while a blockade is lifted; peace ends both. The badge on the map carries a small flag or a no-entry mark (the legend explains them), the facility panel says why and what it
does to the income, and the country window says how many facilities are occupied. The "Nearby units affect it" tick in the
facility panel switches this off for a single facility. A unit the delegation of the country cannot see is not counted;
the Crisis Staff gets the suggestion "A hidden unit holds this place" and counts it with one press of "Count as occupied".
A viewer who cannot see the unit sees the facility as before. A blockade icon linked to a country lowers its port access
by two steps.

**Occupied provinces.** A province is occupied when the enemy land force inside it is stronger than the force of the country and its allies
there. The province is hatched on the map and gets a flag. The border does not change and nothing is written on the country's card. The
country cannot collect the taxes of that province; the holder gets half of them, and at most half of its own tax income in total. If the
economy of the owner is secret, that share is worked out from the official GDP of the province, so the holder cannot read the hidden income.
When a militia without a country holds it, nobody gets the taxes. It ends when the unit leaves. The monthly breakdown has the lines "3
occupied provinces" and "3 provinces held", and the country window lists them; press one to go there on the map. Each delegation sees only the
occupation worked out from the units it can see: it cannot read a hidden unit from its map or from its money. The province panel says who
holds it and how much cannot be collected a month. "Transfer to Syria" opens the transfer window with the receiver ready; no land moves
until you confirm. When nobody really holds the province but a delegation believes so because it cannot see the other side's unit, the Crisis
Staff reads "The province is not occupied" with who is mistaken and what it cannot see, and no transfer is suggested. The rule works for countries whose new calculations are open (in an old committee, after the date first moves on) and
needs a Hostile or Ceasefire relation between the parties (peace ends the occupation). When an occupation begins and when it ends, the Crisis Staff and the delegations of both countries
get a single notice: which province, whose, and who holds it. A delegate reads the name of the holder only when it sees a unit in the colour of a
party that stands in the legend.

War damages facilities too. The target of a stand-off strike can be a facility without units (a direct hit). In battle
and strike reports, facilities within 2 km of the icons under fire get full collateral damage points, fading out towards
8 km; a facility never takes part in a battle as a side. The "Facility damage" block in the report window shows each
facility's points and outcome. When the result is applied, 30 points make a facility damaged, and 100 points, or 60 on
an already damaged one, destroy it; planned, unverified or moved icons are not touched. Ctrl+Z undoes it together with
the result. "War damage to facilities" in the War tab's balance settings scales this damage: 1 is the default, 2 doubles
it, 0 turns it off. With "Realistic war" on (the value in a new committee) a nearby facility takes at most half the damage the
same fire would do as a direct strike, so at most 50 points: it is damaged but not destroyed. To destroy a facility, pick it as the target.

Importing from Excel: "Import from Excel…" in the "..." menu of the status screen (below the setup steps while there is
no card) reads the committee's own country file (.xlsx) or a table copied from Excel or Google Sheets. The Politics
(fields, foreign relations, regions), Ministries (cabinet), Parties (political parties), Military (the
"Personnel Status" block: security institutions) and Status (events) sheets are recognised; Roll Call sheets and the
unit block of the Military sheet are not imported. Labels may be in English or Turkish; an unrecognised row goes to
"The committee's own rows". A preview comes first: which fields are taken, what is taken as text, and the warnings. For
fields that already have a value choose "Overwrite existing values" or "Only fill empty fields"; with the second, list
rows are added to the end and a row already on the card is not added twice. A value that cannot be read as a number does not
replace a number on the card; the preview says that the value in the country status stays. "Import into the country status" writes
everything in a single action and Ctrl+Z undoes it. Treasury movements, the delegation, secret sections and the note do
not change on import, and imported values leave no trend arrow. A file that is too large or damaged is refused with a
reason in both languages.

Percentage fields look at the format of the cell. In a cell with a percent format in Excel, 0.8 is taken as 80%. A plain
0.8 typed into a cell without a percent format stays 0.8% and the preview notes "No percent format"; for 80%, type 80 or
80% in the cell. In a copied table, "80%" and "%80" are read as 80. Amounts such as "300 Mr", "2.5 Mn", "$12.5 billion",
"12.5 bn $", "1.25E+12" and a negative in brackets, "(250,000)", are recognised. A lone "B" is not read: it means thousand in
Turkish and billion in English.

The currency in the file is recognised from the list: "Rand", "ZAR" or "R" becomes the South African rand; a name that
fits several currencies or none stays as written. An amount in another currency is converted to the card's currency when
both rates are known, and the preview notes "The amount was converted to the sheet currency at the exchange rate";
otherwise it is taken as text. If the file has a rate row such as "1 ZAR = 0.054 USD", the preview shows an
"Apply to the rates" button; no rate changes until you press it. Debt items are not imported from Excel, only the total
debt. A number outside the limits of its field (500 working hours a day, more unemployed than the labour force) is not
taken, and the preview says so. While the linked economy is on, imported values are not a shock: they show exactly as in the file and become the
new balance.

### Currency, exchange rates, debt and the linked economy

Only the Crisis Staff makes the changes in this section, and Ctrl+Z undoes them. Delegates see the results. All figures
here are fictional examples.

#### Currency

A country's currency is picked from a list: during setup, or with the "Currency" button on the Economy and treasury page
under "All data". The list has 155 currencies (national and regional currencies in circulation, plus XDR for IMF loans).
Search by code, name, symbol or country; the country's own currency is at the top under "Suggested". For a fictional
country, "+ Create a fictional currency" asks for a name, a symbol, a three-letter code and a rate.

When a currency is chosen in the committee for the first time, or the first debt is entered in it, its official starting
rate is written by itself. Source: U.S. Treasury Reporting Rates of Exchange, 30 September 2026. The rates of 144
currencies (the dollar included) come from this source. Five (PAB, BTN, FKP, GIP, SHP) use their official 1:1 peg to
another currency. The remaining six (AWG, KPW, MOP, VED, XDR, XPF) have no starting rate; the screen says "no rate" and
the Crisis Staff sets one. The program never guesses a rate and never fetches rates from the internet.

In older committees a name typed by hand ("Rand") stays as it is. Exchange rates and foreign debt are off for that
country until you press the "pick from the list: ZAR?" chip. If the currency is already a code ("ZAR") but has no rate,
its row on the rate board has an "Official starting rate" button; one click is enough.

#### Exchange rates

The rate board is the "Exchange rates" tab of the World section in the Updates tab. Each row shows a currency, its rate
("1 $ = 40 ₺"), the last change, and how many countries and debt items use it. Delegates and observers read only the
currencies used by a country or debt they can see, and those the Crisis Staff added by hand that nothing secret uses. The
currency of a hidden country or a secret debt is not sent to them; when the country or the debt is opened, the row comes with
it. When the Crisis Staff opens a row, it finds two separate actions:

| Action | What it does | When to use it |
|---|---|---|
| **Set the rate** (quiet) | The new rate is simply accepted and the economy is not shaken | While building the scenario, or to correct a wrong rate |
| **Currency shock** (shakes the economy) | The currency suddenly loses or gains value; inflation, exports and imports react and the effect halves in 6 months | When a crisis breaks out in play |

Both actions recalculate the burden of foreign debt at the new rate. The effect of a shock on inflation and trade shows
only in countries with the linked economy on. Shock chips go from -20% to +20%, and "Custom" takes another percentage;
hovering over a chip tells the result in advance ("-20%: becomes 1 $ = 50 ₺; Turkey external debt +25%"). The "Interest,
tariffs, wages and exchange rate" section of the status screen has the same chips. "New balance" in the row clears what is left of a shock.

- "Pair setting" writes the rate between two currencies directly: "1 EUR = 55 TRY". The left currency moves, or the
  right one if the left is the dollar. This is quiet too.
- "Converter" is open to everyone and changes nothing: choose an amount and two currencies and read the result.
- "+ Add a currency" puts a currency on the board that nobody uses yet.

Rates move in two ways: by a decision of the Crisis Staff, and by themselves as the date moves on. At the start of
each month a currency loses or gains value by the gap between the inflation of the linked countries that use it and the
inflation of the dollar. If several countries use it, the one with the larger GDP weighs more. The inflation of the dollar
counts as 2% a year, or is read from the USA if its linked economy is on. The currency of a country whose real interest falls, whose
stability drops or that cannot pay its debt loses value a little faster; shared currencies such as the euro are not affected by that.
This drift is not a shock: the row says "last month, by itself", and an open row explains it. The dollar and a currency without a linked country stay where they
are. The Crisis Staff can always change a rate by hand.

A change of more than 5% sends everyone a short notification. The delegation of a country with debt in that currency, and
the Crisis Staff, also read how much the debt burden changed. When several currencies drift at the start of a month they are in one
sentence, and a delegate's own currency comes first.

#### Foreign debt

In the Debt section of the status screen every debt is a separate item in its own currency: a debt of 100,000 dollars
stays 100,000 dollars whatever the rate. Its value in the country's currency, its monthly interest and the debt to GDP
ratio change with the rate at once. Say Turkey owes 100,000 dollars at 6% a year:

| | 1 $ = 40 ₺ | 1 $ = 50 ₺ (-20% shock) |
|---|---|---|
| Value of the debt | ₺4,000,000 | ₺5,000,000 |
| Monthly interest | ₺20,000 | ₺25,000 |

- "+ Take a new loan": currency, amount, interest, due date and creditor are picked from chips, without typing.
  "Take the loan" adds the amount to the treasury at the current rate.
- The creditor can be an institution or a country whose status is set up. With a country, the money leaves its treasury, and interest,
  repayments and the principal at maturity go into it. Both treasuries move in the same step and Ctrl+Z restores both. The Debt
  section of the lender shows "Money lent". Changing the creditor of an existing item does not touch the treasuries.
  When borrower and lender merge, the debt between them is closed. If the lending country is deleted and its land goes back, its claim passes to the country that gets most of the land (a debt of that country itself is closed); if the land stays without an owner, the debt goes on without a creditor.
- "+ Record an existing debt" is for a debt that is already there when the scenario starts. It leaves the treasury alone
  and counts in the debt total and the interest. It is part of the usual debt of the country and does not lower stability.
- "Repay": 10%, 25%, "All" or an amount you set leaves the treasury at the current rate. If the treasury is not enough
  you are warned, not stopped.
- "Delete record" removes an item entered by mistake. The treasury and its ledger do not change.

The summary line of the section gives the monthly interest, the principal due this year and the debt renewed this year
separately. The principal due is what the items owe this year, and it leaves the treasury on its day. The yearly share of
debt not split into items is renewed: it does not leave the treasury and the debt stays the same.

When the treasury runs out, the monthly shortfall goes into the domestic debt; an empty treasury alone does not lower stability. The burden of the debt does: the part
of the debt to GDP ratio above what is usual for the country. The usual ratio is the opening debt plus the debt the opening deficit will build up, and it moves with prices
and the economy. Past 15 points stability drops one step, past 40 two; the share of interest in income counts as well. Past 60 points, or when interest takes more than
half of income, nobody lends: the shortfall comes out of the treasury, the treasury goes negative and in the end the country cannot pay its debt. The Debt section shows it
in the line "Extra debt burden". A treasury pushed below zero by hand or by a payment becomes domestic debt at the start of each month, at most one month of income a
month, as long as somebody lends. In a committee opened in the previous version, the debt at the first start of a month counts as usual; no number jumps that day.

Where GDP is not entered, the burden is measured against income, with the same limits. Exports and imports follow prices and growth there too. Yearly income is taken as a quarter of GDP; if the GDP was deleted later, its share
on that day is used and the burden does not change that day. In such a country, changing income by hand does not move the army cost, the foreign support or the burden. If income is empty too, monthly spending is used. If both are empty the burden cannot be measured: the treasury
goes negative and no debt is added. The screen never shows an estimated GDP; it says what the burden was measured against. If such a country merges with one whose GDP is
known, or gives land to it, its part is worked out from its income and the total GDP is marked "game estimate". If both income and spending are empty nothing is worked out and the window says so.

The debt limit grows with the economy at the start of every month. Its ratio to GDP stays the same, so high inflation does not wear it away.

A negative treasury is debt too. It counts in the total debt and, while the linked economy is on, pays the country's
interest. Beyond six months of income the warning "Cannot pay its debt" appears, five points are added to the interest (and
it never stays below inflation), and stability and services fall by one more level.

The consequences start at the beginning of the next month. Interest on foreign debt is not paid and is added to the item; principal that
falls due is put off for a year. Nothing reaches the treasury of the lender, whose screen says "not being paid" next to the item. The
currency of the country loses value, prices rise, growth falls by 1.5 points and stability can fall one step further. The negative
treasury does not grow beyond 24 months of income: anything above that is unpaid spending and lowers public services. Once the negative
treasury is below four months of income, the country pays again.

The Crisis Staff can end this with "Restructure the debt" in the Debt section: the interest on foreign items is halved and their due
dates move five years on, the negative treasury becomes domestic debt at half the interest, and the treasury starts from zero. It is one
step and Ctrl+Z undoes it. Delegates read the warning but do not see the button.

Interest, due date, creditor and note can be changed later; the currency and the amount cannot, and the amount only goes
down by repaying. An item in a currency without a rate stays out of the total and is marked "no rate".
"Debt not split into items" is the older total debt in the country's own currency; there is no need to turn it into
items.

#### Money between countries

"Give money to another country…" in the country window asks for the two countries, the type (grant or loan), the currency and the amount; a loan also has interest and a due
date. The money leaves the treasury of the giver and enters that of the receiver at the rate of that day; the window shows both treasuries before and after. A loan is
recorded with its lender. If the treasury of the giver is empty the money goes into its domestic debt, and if it is not enough the treasury goes negative; the window says
which. The empty treasury of a receiver opens with the amount. It is one step: Ctrl+Z undoes both countries together, and if the other desk has moved one of the treasuries
since, only this payment is undone. The delegation of each country reads the line in its own treasury movements; a state it cannot see appears as "Hidden state".

#### Linked economy

While the linked economy is on, values affect each other. Raise the interest rate: inflation falls, growth slows,
unemployment rises. Tariffs bring income but raise prices and cut imports and exports; stability and corruption act on growth, growth on
unemployment, GDP on tax income. The other fields are linked too:

| When this changes | These move |
|---|---|
| Minimum wage | Average wage, inflation, unemployment, working conditions |
| Transport, rail, energy, communications | Growth; energy also moves inflation and exports |
| Agriculture, mining, manufacturing, ports, foreign relations | Exports, and through them growth and unemployment; agriculture also moves inflation and famine risk, manufacturing also moves growth |
| Destruction: the total loss in infrastructure and production levels | GDP shrinks the same day (1.5% per step, 40% at most) and unemployment rises; it comes back with the levels |
| A new or lost facility | GDP and employment; when the net income of facilities passes 15% of GDP, the part above it counts half |
| Exports | Growth, unemployment, tax income |
| Imports | When they fall, growth and tax income fall, prices rise and the famine risk grows |
| Base spending | Cutting it relieves the treasury; social services, education and growth fall |
| Policy interest rate | Inflation and growth at once; interest on domestic debt slowly, about a quarter of the gap a year. Cutting it pushes prices up harder than raising it pulls them down, and the boost to growth fades in about 15 months. A low interest rate, low taxes and spending together add at most 1.5 points to growth |
| Tariffs | Income, prices, imports and exports; every point added cuts exports by 0.6%. Above 40% they cut imports twice as hard too and income stops rising |
| The treasury and the debt burden | Stability and social services: debt above the usual level lowers them one step past 15 points of GDP, two past 40. Once nobody lends, a treasury below zero lowers them too |
| The debt to GDP ratio | When it passes its starting level by more than 25 points, investor confidence falls and new debt is dearer; twice as much if the debt limit is exceeded too |
| Inflation | Growth, wages, level rules; the exchange rate at the start of each month. Below zero (deflation) it lowers growth. Above 10%, a better treasury or debt burden does not raise stability |
| Water distribution | Clean water and famine risk, and through them nutrition, epidemic risk and infant mortality |
| Judiciary, border security, government control | Corruption, trafficking, forced labour, tax income |
| Education, child labour | Literacy (slowly, 0.3 points a month), and through it growth |
| Doctors, hospitals, quarantine, housing | Epidemic risk, infant mortality, life expectancy; housing also moves fire risk |
| A sudden change in population (migration, losses) | GDP, labour force and tax income in the same direction; public spending follows more slowly |
| Age structure, dependents | Public spending, labour force |
| Regional stability, trafficking, famine, working conditions | Overall stability, and through it investment and growth |
| War fatigue (military and civilian losses) | Growth and investor confidence fall, prices rise a little; stability after heavy losses. It halves in 180 days of peace |
| Political turmoil (lost land, an election, a fallen government, a coup attempt) | Growth, investor confidence, stability; fades at the same pace. A coup attempt lowers government control too |
| A larger army | An "Army" cost in the monthly net, labour force, growth. An army brings its cost whichever comes first, the army or the country ("The cost of a unit"); in an older committee the country stays as it was until the date first moves on, and the army on the map that day counts as already in the budget |
| Port access | Imports as well as exports; a blockaded port lowers it |
| Taxes | Income on one side; growth, investor confidence and stability on the other. The lever does nothing until the monthly income is entered, nor does the spending lever until the monthly spending is |
| Public spending | Expenses and inflation; social services, education and growth |
| Epidemic risk | Growth falls when it rises; health, population and spending already follow |
| Support for the government (the share of the parties in it) | Stability, government control and investor confidence |
| Sanctions, trade agreements | Exports and imports, in proportion to the size of the other economy; losing more than 30% of trade can shake stability too |
| The collapse of other countries | Exports: the collapse of a large economy hits everyone, that of a neighbour or trade partner more. A country with a secret economy is not counted |
| Famine or epidemic risk at the highest level | Population: lives are lost at the start of each month |
| Money lent to another country | Interest, and the principal at maturity, go to the lender's treasury |
| A neighbour that collapsed or is worn out by war | Refugees arrive: population, public spending and pressure on social services. At first they have no jobs; as they settle in they work and produce |
| Ready-made event (oil shock, food crisis, epidemic, recession, strike, closed trade route, disaster, boom year) | Prices, growth, trade, income and the levels concerned; the effect is not written to the card and fades with time. Oil buyers lose, sellers gain |

One very large shock shakes a balanced country too: a currency that loses more than 30% of its value, energy falling by three steps or
the epidemic risk reaching "Very high" lowers stability by one step.

The share of war, armies and ties between countries is scaled by "Effect of war on countries" in the balance settings: Off, Low
(half), Standard, High (double). Lending between countries does not depend on it: the money always moves in both treasuries. In an older committee these links start with the first date step; until then no number moves.
There the share of destruction, unpaid debt, the debt ratio and the world economy counts from the first start of a month; destruction and debt from before that day are taken as the starting point.

Occupied facilities and provinces and blockaded ports count too (the rules are under "Country status and economic facilities").
The parties must be Hostile and the party must belong to a country.

One small change does not send a country over a cliff: it moves what is close to it and fades out there. Only the
cabinet, party ideology, event lines and the old text fields move nothing; the screen says they are "for information only". The value the Crisis Staff writes counts as the balance and is never erased; the screen
shows the result on top of it. That is why no value moves at the moment you switch it on, except where a currency shock is
still fading.

- It starts on in a newly set up country. In countries from older committees it is off, and nothing changes until you
  press "Switch on". Next to that button you read how the monthly net will change, because domestic debt interest and the cost of
  the army are then included.
- Filling an empty field for the first time is not a shock: the value you enter counts as the balance from that moment.
  The same goes for adding or removing a row in regional stability or the security institutions, or a foreign relation with a free
  name. A relation with a country on the map is neutral while it has no row: giving it a score other than 5 is a change, and its
  effect is divided over all countries that have a status.
  Effects start when you change a value that is already there.
- "New balance" (under "More actions"): the values on the screen become the new starting point, and effects are measured from there. The monthly
  net stays the same.
- "Switch off the linked economy" (under "More actions", asks first): link effects leave the screen, and rates and levels go back to the values the Crisis Staff wrote. Elapsed time is
  not undone: GDP and population stay where they are, and income, spending, wages and trade stay at today's prices.

#### Politics: parties, elections, cabinet

At the top of the Politics page under "All data" you see the support for the government: the total of the parties in it, and a bar.
One slider sets the support of a party, and "In government" puts the party in the government. When support moves by 30 points,
government control moves by one step and stability is affected too; a fall of 45 points lowers stability by two steps. Investor
confidence follows support point by point. In a country with no support figures this link does not run.

- "Election…": you set the votes and the new government. "Government fell…": you choose who is in the new government. Each is a single
  step: it changes the government, writes a line under Events and starts political turmoil (20 points for an election, 45 when the
  government falls). Turmoil lowers growth and investor confidence and halves in 180 days. Ctrl+Z undoes all three together.
- The cabinet is shown seat by seat. A ready-made office button ("Defence Minister") adds a seat; a seat without a name shows as
  "Vacant seat". The ready-made offices read in both languages.
- A foreign relations score is written for both countries: when Syria is 3 in Turkey, Turkey becomes 3 in the list of Syria. Both
  countries need a status. The score of a country whose "Foreign relations" section is secret is not written to a country whose
  section is open. The list shows only the relations you wrote; the rest are in the line "Neutral with 12 countries (5/10)": open it and
  move a slider to make a tile. Deleting a tile makes the relation neutral again.

#### Sanctions, trade agreements and refugees

Under each tile of the World list, and in the country status window, there are "Impose sanctions" and "Trade agreement" buttons. You
choose the other country and, for sanctions, the direction ("imposes", "is the target", "mutual"); how much the foreign trade of both
countries will move is written before you confirm. Sanctions cut the target's exports and imports in proportion to the size of the
country that imposes them (25% at most from one country, 60% from all), and that country loses a little too. An agreement raises the
trade of both sides by up to 15%. Sanctions and an agreement do not stand together between the same two countries: the new one
removes the old one. When a country that imposes or is under sanctions is merged into another one and leaves the map, the sanctions go on with the
country that remains; when it is brought back, everything returns to how it was. While sanctions last, the target finds new markets: a third of the exports it lost comes back in about two years.

When the parties of two countries become Hostile, the Crisis Staff gets one suggestion to "Cut trade". If you press "No", you are not
asked again for that pair.

At the start of each month refugees leave a country whose stability has fallen to "Inadequate" or "None" or that is worn out by war, and go
to its neighbours (0.1% or 0.3% of the population; it slows down and halves in two years). A country that started at that level loses no one.
A neighbour takes in at most 0.5% of its population a month; the rest go abroad. When the date moves on the Crisis Staff sees a short summary, and the status screen of the host country says how many people it hosts.

#### Ready-made events

The World section of the Updates tab and the country status window have a "Start an event" button that only the Crisis Staff sees. In the
window you make three choices without typing anything:

1. The event: oil shock, food crisis, epidemic, global recession, major strike, trade route closed, natural disaster, coup attempt,
   currency crisis, refugee wave, foreign aid or boom year.
2. The weight: Light, Medium, Severe.
3. The countries: one or several. An oil shock, food crisis, epidemic or boom year can also start for "The whole world". A global
   recession always affects the whole world.

"What will happen?" shows with arrows where inflation, growth, stability and the monthly net will go in the six most affected countries,
and the treasury, exchange rate and population where they change; stability is the level it will reach within the next two months. "Start" is a single step and Ctrl+Z undoes all of it. Only countries
with the linked economy switched on are affected (except by foreign aid, the relief cost of a disaster, a currency crisis and a refugee wave); if your choice would
affect no country, the window says why.

An ongoing event stays in the World section as a card: its name, weight, place and a bar for the effect that is left. The effect fades as
the game date moves on and a finished event leaves the list by itself; "End" ends it at once. A currency crisis started again within six months has half the
effect, and the preview says so. Currency crises together take at most four fifths of the real value of a currency; setting the rate by hand restarts that limit. Foreign aid, a currency crisis, a refugee
wave and a coup attempt are applied once and do not stay in the list. Without a game date an event lasts until you end it.

"Write a bulletin" in the notice that appears after the start puts a short news text in the bulletin box. It is not sent by itself: you
edit it, choose who can see it and send it.

#### Why?

Every value that is affected has a "?" button next to it. The "Why?" window explains the number line by line: the Crisis
Staff baseline, facility effects, the share of the exchange rate, interest or tariffs, and the shown value at the
bottom. The lines add up to that value. Below them you read what the value is affected by and what it affects. The
Crisis Staff can freeze a value here with "Pin"; the linked economy then no longer acts on it.

#### When the date moves on

- In every country the monthly net goes into the treasury. Interest on debt items is paid too, and a debt that falls due
  is repaid from the treasury in one go.
- With the linked economy on, GDP moves with growth and inflation and the population with its growth rate; as prices and
  the population rise, public spending grows. Wages follow the usual inflation by themselves but catch up with
  unexpected inflation only later, and purchasing power falls in between.
- At the start of each month sixteen levels can move by at most one step. Stability, social services and education look
  at the treasury, inflation and unemployment; corruption and trafficking at the judiciary and border security; epidemic,
  famine, malnutrition, housing and fire risk at water, agriculture and health care. For most of them one small setback
  is not enough: a level moves when two causes add up. When things improve, the levels come back. The total shift never
  exceeds two steps (only stability can fall one step further in a country that cannot pay its debt and one more where war fatigue is at
  its highest), and "Why?" names the target in advance ("Target Low: it moves down one step at the start of the
  month.").
- What is left of a currency shock fades; the rate itself drifts at the start of each month. In a long
  jump too, the interest and due dates of each month are processed at the rate of that month.
- For a debt item in a currency without a rate, interest and due date are not processed; a short warning names the
  country.

The result comes as a short notification (change in the treasury, external interest, levels that changed, GDP) and stays
on the status screen under "Last date step". While an economy shrinks, GDP that grows only through prices is not given; it
says "economy shrinking" instead. Ctrl+Z undoes the date, treasuries, debts, rates and levels together (what another Crisis Staff tab wrote to a country
meanwhile stays; if a country cannot go back, the date does not go back either and the reason is written), and delegates are
told "The game date was moved back". If the date
goes back, none of them change.

#### Who sees what in the economy

| | Crisis Staff | The country's delegation | Other delegates and observers |
|---|---|---|---|
| Rate board and converter | changes | reads | reads (except currencies used only in secret) |
| Values on the screen | changes | reads | reads (except secret sections) |
| Debt items | changes | reads | reads unless the economy is secret |
| Total debt, monthly interest, this year's principal | sees | reads the same number | reads them unless the economy or the treasury movements are secret; debt and interest are approximate ("~") |
| Monthly net breakdown, "Why?", date summary | sees | sees | does not see |
| War fatigue | sees | sees it with its causes | reads the number unless the economy or the treasury movements are secret |
| The army's share in growth and the labour force | sees | sees | does not see (so that a hidden unit cannot be inferred) |
| Sanctions and trade agreements | changes | reads if it sees both countries | reads if they see both countries |
| Agreements and decisions | writes, ends | reads if the desk opened it to them | reads if the desk opened it to them |
| Upcoming tasks, reminders | uses | does not see | does not see |
| Taxes and public spending | changes | reads | reads unless the economy is secret |
| Political turmoil, refugees hosted | sees | sees | does not see |
| List of ongoing events | starts, ends | does not see it; reads its share in the "Why?" breakdown of its own country | does not see |
| Levers, "Switch on", "New balance", "Switch off the linked economy", "Pin" | uses | none | none |

In the delegation's monthly net breakdown the facilities are a single total: if there is one the delegation cannot see,
its share is inside that total, without a name or place. An effect that comes from a secret section is never sent to
other viewers, so the inflation they see can differ a little from the Crisis Staff's. Because the rate board is open to
everyone, the monthly drift of a currency gives an idea of the inflation of a country whose economy is secret.

### Long sessions: saving, backups, picking up again

Committees can run for hours or days; you never need to save by hand.

- **Data folder.** The folder written as `data/` below is `%LOCALAPPDATA%\ZorbyMap\data`; OneDrive does not sync it, so
  saving never waits on a file lock. On macOS it is `~/Library/Application Support/ZorbyMap/data` (or
  `~/.local/share/zorby-map/data` if an earlier version already used it), on Linux `$XDG_DATA_HOME/zorby-map/data` or
  `~/.local/share/zorby-map/data`. The launcher prints its path at start. Older versions kept committees in the `data`
  folder inside the project: at its first start this version copies them to the new place, compares every file by size and
  SHA-256, leaves the old folder untouched as a backup and puts a note in it saying where they went. If the copy does not
  match, that start runs on the old folder and the move is tried again next time. If the new place already has committees,
  nothing is merged.
- **Every change is saved immediately.** Each session is a file under `data/sessions/`. The top bar shows "Saved 14:32".
  Close the site and open it days later: the committee is exactly as you left it, and passwords still work.
- **Pick up where you left off.** The "Pick up where you left off" cards on the start screen list the sessions you joined
  in this browser; usually one click gets you back in.
- **Automatic backups.** Every session with changes is backed up to `data/backups/` every 10 minutes. All backups from the
  last 24 hours and one backup per hour for up to 7 days are kept; the newest 10 always stay, and the last one before a break of over a day stays for 30 days after work resumes. Go back to any of them from "Automatic backups" in the
  **History** tab; the game date, time of day and weather return to that moment too. The current state is saved first.
- **When another program holds the file.** If a backup, a virus scan or OneDrive is holding a committee's file at that
  moment, the file is not treated as damaged and nothing is touched: the server keeps retrying in the background, the
  start screen says why, and the committee comes back by itself once the file can be read.
- **Second backup on this computer** (SPEC-v23). So that a separate copy remains if the data folder is deleted or damaged,
  the server writes a single zip with all committees to the `Zorby Map Yedekleri` folder in the home folder
  (`~/zorby-map-yedekler` on Linux): at start, at most every 30 minutes while things change, before a committee is archived
  or deleted, and on a clean shutdown. Every backup is read back and verified from start to end after it is written; if
  nothing changed, no new file is written. All of the last 24 hours, one per day for 30 days and one per week for 6 months
  are kept; at most 2 GB in total, at least 5 backups always stay (when the 2 GB are full: the last two and the newest of
  each of the three days before), and if committees disappear all at once the last full backup is protected. The periods
  count the time the app was in use: if the computer's clock jumps, the old backups are not deleted all at once. An
  unreadable file does not stop the backup: it is taken without that file, the Crisis Staff is warned, and it is taken
  again once the file can be read; an incomplete backup never takes the place of a full one. While nothing changes, the last
  backup is read again at start and once a day, and replaced if it was damaged on the disk. If less than 500 MB of disk
  space would remain, nothing is written and the Crisis Staff is warned. The Crisis
  Staff sees the time of the last backup in the "Saved" details; the folder path is shown only to a session opened on the
  server's own computer, and delegates get none of it. A backup holds password hashes but no setup key; the hashes of
  sign-in tokens are removed from the session files and the `.bak`, `-eski-` and `.bozuk-` copies next to them (in a file that
  cannot be parsed, from its text, as far as possible). Do not share the file.
- **Restoring a backup.** If the data folder has no committees, the launcher asks whether to restore the newest backup. By
  hand: close the site and run "Zorby Map Yedekten Geri Yükle" (`.bat`, `.command`, `.sh`) or `node tools/yedek.mjs`
  (`liste` lists, `geri-yukle <file or number>` restores, `simdi` takes one now; `--dry-run` says what would be done and
  writes nothing). A data folder with committees is not overwritten: if you confirm, it is set aside next to it as
  `data-onceki-<time>`; to go back to it, rename the `data` folder while the site is closed and rename the one set aside to
  `data`. If the old `data/` in the project folder has not been moved yet, the tool uses it. `npm test` ignores
  `ZORBY_BACKUP_DIR` and `ZORBY_DATA_DIR` set permanently in the environment. To move to a new computer, copy the backup file into
  the backup folder there and restore it. On a server (Docker, VPS) this backup is off; `tools/yedekle.sh` is used there
  (`docs/YAYIN.md` 7). If a committee's file is damaged and no automatic backup is left, the sign-in screen says so instead of
  "password incorrect"; restore that committee from the second backup.
- **Save points.** "Take a save point" in the History tab stores the current map under a name (e.g. "Save point 3");
  "Return to this save point" goes back to it. Everyone reads one line about it: those connected at that moment, and those who were not, once on their next sign-in. Only Crisis Staff see the save point's name. Country statuses and exchange rates go back with it; an older save point
  that was made before rates were stored leaves the current rates as they are. Each save point is a separate file under
  `data/snapshots/`, so saving does not slow down as they pile up. At most 50 are kept: when the list is full, the oldest
  automatic one ("Before restore") goes first; if none is left, the oldest one you took is deleted and the window names it beforehand. Names given by older versions ("Tur 3 sonu") stay as
  they are.
- **Copying a committee as a template.** In the Crisis Staff account menu, "Download template file (.zorby)…" saves this
  committee's map to a file for a new committee. Layers, items (hidden ones stay hidden), country changes, country
  statuses and exchange rates, the unit catalog, parties (army and relations), balance settings, saved views and
  prepared updates are included. Sign-ins, the log, bulletins, save points, battle reports and items drawn by party
  sign-ins or by deleted sign-ins are not; parties without an army (e.g. press, observers) are not included either.
  Anything visible to "Selected parties" becomes "Crisis Staff only". For unit counts before play, choose the first save
  point as the source. Open the file with "Open from project file" on the sign-in screen: you enter the committee name
  and the Crisis Staff account, and the new committee is created with a new join code. Without the game date,
  exchange rates count as settled at their current value (a running currency shock ends) and debt due dates come empty. With the game date, the first move of the date processes that month too.
- **Chronicle.** "Download chronicle (.html)…" in the File group of the Crisis Staff account menu saves the committee's
  bulletins, agreements, border changes and elections in time order as a single HTML file. "Public content only" holds what
  delegates can see today and can be shared: an agreement that is not public, the border of a hidden country and an election of a
  secret politics section are left out. Undone steps and unpublished drafts are left out of both. Border and election rows appear for
  steps made after this version. "Crisis Staff archive" also holds ready-made events, hidden bulletins, save point names, battle summaries and the casualty tally;
  its file name and first line say so, and it is not for delegates. Images are embedded at a small size with location
  data removed. The file needs no internet, opens in a browser and can be printed.
- **Archive and delete.** "Archive committee" in the account menu moves the committee to `data/archive/`; "Open an archived
  committee" on the start screen brings it back with your Crisis Staff details. "Delete committee" asks you to type the
  committee's name and moves its files to `data/trash/`, where they can still be recovered by hand.
- **Upgrading to this version.** Save points of committees saved by an older version are moved to separate files at the first start;
  each committee's old file is first copied to `data/migration-backup/` and never deleted. After opening your data with this
  version, do not run an older version on the same `data` folder: it cannot restore save points in the new format.
  Browser tabs left open from an older version cannot connect to the updated server (the connection handshake changed):
  ask everyone to reload the page once after an update.
- **Project file.** "Download project file" in the account menu writes the whole session to a single `.zorby` file,
  optionally encrypted with a password (AES-GCM). "Open from project file" on the start screen opens it on another computer;
  usernames and passwords keep working. In a large committee with many save points the file can pass the 40 MB limit: clear
  "Include the save points" in the window. Entries that cannot be read are skipped and their number is written under the new code.

### War simulation

The **War** tab in the left panel is visible to the Crisis Staff only. Delegates never receive the party list, relations, scores or reports.

Parties that have an army are listed under **Parties and relations** by themselves; set the relation between them with a
written button: ally, neutral, ceasefire or hostile. With four or more parties the neutral pairs sit in the "Neutral relations" fold. A party is a power in the game: the units on the map are its army, and
delegates join with its sign-in (username and password). Adding parties and sign-ins is done in the Parties tab ("Add party"
here opens the same window). Name, color, sign-in links and prisoners are under the closed heading at the end of the section.

Then define unit types in the **Unit catalog**. You give the name (T-64, F-16, Leopard) and pick a category. Each category
asks for its own 0-100 scores: health, damage, speed, armor, range, maneuver, stealth, detection and so on. Multiplier and
range can be changed; the combat value is computed from these. Creating a type from scratch ("Start from a category") works
in every category as it always has.

If you like, **Add from the ready catalog** lets you start from a ready-made type. The catalog covers 1950 to 2026, the
Western and Eastern blocs and all 26 categories, about 980 records, and comes with game scores. In the window you filter by
category, bloc, "in service in year", a period range, producer country and name (the search finds the producer country too), and sort by value, name or year. Pressing a
row ticks the record; the small arrow on the right opens a short description and the scores. You add your selection in one go; a record already in the committee is not added
again (unless you choose "Add anyway"). An added type is an ordinary type: you can change its scores, multiplier, range
and name later. A type is named in the interface language active when it is added, and a copy made with Duplicate
carries no catalog link. The catalog holds no real technical data; the scores are game values and their scale is described in
`docs/katalog/STANDART.md`. When you add a unit row to an icon, **Pick from the catalog…** in the list opens the same
window for a single pick, filtered by the icon's category (only tanks on a tank icon; "All categories" brings back the
rest). There, pressing a row selects it and opens the details, and a double click or Enter adds it.

Click an icon, choose its party in the right panel and add unit rows (for example 500 infantry, 50 tanks). An icon counts
as a wide formation, not a single point. A party that can see the icon sees the name, type and count of its units when it clicks on it; scores stay hidden. "Hide
the unit list from delegates" closes the list for that icon.

Use **New battle** in the War tab, or **Start a battle** in the right-click menu of an icon, to pick the two forces, their posture (attacking, defending, dug in) and the number of steps. The
engine works out the result from the scores and real geography: elevation difference, slope, line of sight, distance,
roughness, cities and water. The high side has the advantage, cover reduces infantry losses, and units behind a ridge start
with weak fire and find each other as the steps pass. Targeting depends on the category: MANPADS and air defense hit only air,
ATGMs go for vehicles first, machine guns work against infantry, tanks target everything on the ground. Artillery, missile
ships, aircraft and air defense join within their ranges. If stealth clearly beats detection the aircraft stays unseen; with a
small margin it is seen less and takes less fire.
The "Rough strength" bars in the window have the engine try the current selection a few times: posture, terrain, range, weapon
match-ups, fortification, ammunition, supply, experience and weather count; they refresh when you change something. The bar's tip
says what was counted. Luck is not counted: if the two bars are close, the result can go either way.

The **Move units into contact** box in the battle window comes ticked. While it is ticked, the unfortified ground icons of
a force in the Attack posture advance to firing range of the opposing icons, at most 300 km in one battle. When you apply
the results to the map the icons stay at their new positions. An icon whose straight route is cut by more than 2 km of
water looks for a way around over land; if it finds one it marches along it (the route counts toward the 300 km limit),
otherwise it does not advance. Icons made only of headquarters, logistics or electronic warfare units follow far enough to
keep the advancing friendly icons in their range and stay behind the front. A fortified icon and an icon carrying ships do
not advance; the report says why. Nobody marches on an icon held in reserve. With
the box unticked no icon moves: direct-fire units further than 15 km (contact distance) cannot fire, and the window says
so before you simulate. If an icon that a party can see is about to march on a target that party cannot see, the window
and the report warn you, because the icon's new position gives away where the hidden target is.

**Landing from the sea.** When the way forward crosses the sea, the window shows a "Landing from the sea" box. Tick it and the
unit crosses and comes ashore on the far side. In the first three steps it fires less and loses more. Enemy ships within 60 km of
the crossing raise its losses further, friendly ships lower them. In a report made without the box, "Simulate again with a
landing" does the same.

**Falling back.** For the units of a side that broke, the report shows a "Broken units fall back" box. It comes ticked, and your last choice is
remembered in the committee. When the result is applied, the unit moves at least 10 km away from the opposing icons. With the map zoomed out the distance grows
with the size of the icon, up to 40 km. It does not fall back into the sea or next to another enemy. If there is no room it
stays where it is and the report says so; fortified units and city or facility icons do not move either. The unit also holds its position when an enemy
its delegates cannot see is next to the place it would fall back to: turning another way would give the hidden unit away. "Show on map" draws the
arrows. All of it is part of the same action as applying the result, so one Ctrl+Z undoes it.

You can also strike without starting a battle. Right-click an icon with a howitzer, rocket artillery, a warship or missile
ship, a fighter or a bomber and choose **Ranged strike** (or right-click the target and choose **Strike this target**), then
pick a target in range and the number of salvos. With "Realistic war" on (the value in a new committee) the artillery, rockets and
ships of the target and of its friends within 15 km answer units that fire from land or sea if they are in range (not aircraft, a carrier's air wing or kamikaze drones); a radar that sees the striker
doubles the answer. The window names them in advance under "Counter-fire expected". When it is off, ground units at the target
cannot answer. Aircraft on the ground can be hit. If you send aircraft you pick how they attack: **Stand-off** releases missiles and guided bombs 40 km from the target, with an
effect that depends on the accuracy score (full effect at 100), out of reach of MANPADS and anti-aircraft guns but not long-range SAMs. **Close** gives full accuracy but short-range
air defense fires too. **Radar hunt** fires from further out, going for radars first and then SAMs: lose the radar and the air defense
sees only with its own detection; it is weak against units other than radars and SAMs. Enemy fighters in the area scramble to meet the raid and
bombs are released early; without escort fighters your bombers fly unprotected, and the report says who holds air superiority. Enemy air defense in range opens fire without you selecting it; the window names these units and the target's own air defense before you
simulate and the report says why silent ones held fire.
Fighters on an icon with no ammunition left do not scramble and its MANPADS and anti-aircraft guns do not fire; its SAMs and
radars still see, but the SAMs cannot fire. The window also names any striking icon that has run out of ammunition before you simulate.
Mortars and MANPADS fire only in normal battles.
A city or capital icon without units can be struck too: right-click it and choose **Ranged strike**. The city itself takes no
damage; the report lists only civilian casualties and damage to nearby facilities.

The report shows before, after and losses for each unit row, the factors and the step log. The result has a small element
of chance; "Simulate again" fights the same armies once more. **Apply results to the map** writes the losses into the counts
on the icons. If an icon's position or unit counts changed after the report, applying is refused and you need to simulate
again. For parties whose relation is not hostile (ally, neutral, ceasefire), **Make them hostile** in the window's warning changes the
relation (your selection stays and Ctrl+Z undoes it); to try it without touching the relation, tick "Simulate despite this relation".

**Apply results to the map** saves the result at once, then plays the battle on everyone's map: shells, missiles, explosions,
aircraft. The result stays even if you close the tab. Icons keep their old place and numbers until the animation ends; "Skip" ends it
on your screen only. Ctrl+Z does not have to wait, and undoing stops the animation for everyone. A delegate sees fire only at icons they are allowed to see; the
position of a hidden battery stays hidden and only the falling shell shows. Simulations go to nobody, and "Watch on the map"
plays the animation on your screen alone.

If the winning unit stands in a province of the other party's country, the applied report has a button such as "Transfer Kırşehir to
Syria": the "Transfer provinces" window opens with that province and receiver. The border does not change until you confirm. A winner
without a country gets no button.

A report that has not been applied is marked "Not applied" in the list. If you send its news with "Post to bulletin", the "Apply
results" button in the notification writes the result to the map. Units (opposing or of the same party) that end up on top of each other after a battle
are spread side by side on the screen; their stored places do not change, and they are drawn in place when you zoom in.

**Upkeep in bulk.** A multiple selection, the command panel and an applied report show "Resupply all", "Repair those ready" and
"Return the wounded"; a button with nothing to do is not shown. Each is one action and one Ctrl+Z. The notification says how many
units were affected and how many were skipped and why (supply line cut, still under repair, unit list full).

**War reaches the countries.** The "Effect on countries" section at the top of the report says, before you apply it, what will happen
in each country: the dead, war fatigue, growth, and whether stability will fall at the start of the month. Military losses
come out of the country that pays for the unit (the party's country unless you chose another), civilian losses out of the country the settlement is in on today's map; the wounded and the
captured only add fatigue, and the winner tires less. The crew of a lost tank, aircraft or ship counts as military losses too (4 in a
tank, 1 in a fighter, 200 in a warship; these are game figures), and the lost equipment adds fatigue of its own. Drones and vehicles
that can be repaired cost no lives. "Apply the results to the countries" starts ticked; untick it and only
the map changes. Stand-off strikes and front battles work the same way. Ctrl+Z undoes everything together;
if the date has moved on or another desk has edited the country in the meantime, only the share of the battle is taken back. The
Status screen of the country window shows a "War fatigue" dial that fades in peacetime.

The country of a party is on its card in the Parties tab: "Country: Syria (automatic)". The app finds it from the delegation of the
sign-ins or from the name of the party; "Change" picks another country or "No country". The window for a new party asks for its
country too. Delegates do not see this link.

**The cost of a unit.** Every unit on the map has a monthly cost. Select a unit: "monthly cost" closes the row of figures and below it stands
"Turkey pays (its party's country)". "Change" picks another country or "No country (militia)", and each country shows what the unit would cost it a
month. With several units selected, the summary gives the total monthly cost per country and the same choice is under "Who pays for it?". War losses and reinforcement costs go to the chosen country
too; occupation and relations still follow the party. Delegates do not see the choice.

The cost depends on the type, the scores of the unit and the income per person of the country: a T-55 is cheaper than an M1A2, a MiG-15 cheaper
than an F-22, and the same soldier costs more in a rich country. Pay follows the income of the country and upkeep is in dollars, so a currency
shock makes the army more expensive. Troops waiting for repair or recovery and aircraft aboard ships count; planned and destroyed units do
not. All figures are game values. Catalog rows and the icon picker show the monthly cost as well. If a country has no status or its linked
economy is off, the panel says so.

Where GDP is not entered the army cost is a "game estimate": it is worked out from the income and population of the country, or from the dollar cost
of the units if income is empty too, and it leaves the treasury. In a committee opened in an earlier version this cost starts at the first start of a
month; no number moves before that. If treasury, income and spending are all empty, no cost is written.

In the country window "Army breakdown" lists the five most expensive types and the total, for the Crisis Staff only; the delegation of the
country sees only the total. In a country that comes from an older committee, the units on the map that day count as "already in the budget";
"Write all of it as spending" adds them too. Where the official spending is known, a line under the army says "The official spending already
includes defence" with the World Bank share; the army on the map comes on top of it. An icon that carries troops can also be made a facility under "Effect on a country"; it starts
without income.

**Reinforce.** The button in the unit panel and in a multiple selection offers ready sizes: +25%, +50%, and "Replace losses" for what
was lost in battle (aircraft lost from a carrier are replaced too, within its capacity). The window shows the cost and what happens to the treasury; if the money is short it warns you but does not
stop you. The cost depends on the type and scores of the unit, and the window also says how much the monthly cost will rise. In a
country with an empty treasury the cost goes to domestic debt. The soldiers leave the labour force. A party without a country, or whose country has the
linked economy switched off, is reinforced free of charge; typing a count by hand is free too.

**Game date and conditions.** Click the chip at the top of the map to enter the game date as DD/MM/YYYY (1/3/2027 works too)
and pick the time (day, night) and weather (clear, rain, fog, storm). The "+1 day", "+1 week" and "+1 month" buttons under
the date move it on with one press; when a month is added, the day is cut to the last day of the month (31 January + 1
month = 28 February). While no date has been entered these buttons are disabled. Treasuries are processed this way too.
Everyone sees the chip at once and cannot change it. Night and
bad weather affect battles: night weakens direct fire and visual detection, rain and fog slow aircraft and artillery, and in a storm
aircraft barely take off.

**Unit state.** In the Units section of an icon, for the Crisis Staff only:
- *Fortification:* trenches cut incoming fire by 25%, a defence network by 40%, in battles and against stand-off strikes alike. It is
  separate from the "Dug in" posture in the battle window, and the two stack. A party that sees the icon gets a shield badge and the words "In trenches".
- *Ammunition:* in a battle, fire is worked out from the ammunition at the start; with "Realistic war" off it does not drop during the
  battle, with it on it fades in a long one (below). Every step the unit fires counts as spending; the report shows the new value,
  applying the result writes it to the icon, and the spending affects the next battle: a howitzer the report shows at "ammo 0"
  cannot fire in the next one. Below 30% fire weakens; with no ammunition left air defense, artillery and ships cannot
  fire and aircraft stay on the ground. "Resupply" refills it. A unit marked "Supply line cut" is weaker and cannot be
  resupplied.
- *Siege:* A unit whose supply line is cut wears down as the game date moves on: it loses 2 points of ammunition and 1 point of
  morale a day. With low morale it fires less and its force breaks sooner. When its ammunition runs out or its morale falls to
  40%, the Crisis Staff sees a white flag on the icon and "May surrender"; delegates do not. It never surrenders by itself. When the line is
  open again the wear stops and the day count starts over. The "Accept surrender" button beside it asks which party takes the unit (the
  surrounding party is already chosen) and shows how many prisoners will be recorded. The unit leaves the map, its monthly cost stops, and
  its soldiers and vehicle crews go into the prisoner ledger. When the unit stood on a facility or a city, the place stays on the map.
  One Ctrl+Z undoes it.
- *Encircled units:* A unit counts as encircled when stronger enemy land units stand within 30 km on at least three of the four sides and
  no friendly unit outside can reach it. A "Cut its supply" button appears in the unit panel and at the top of the War tab, and a newly
  encircled unit is announced when the date moves on or a result is applied. Only you cut the supply; delegates see none of this.
- *Experience:* Green, Trained, Veteran, Elite. A unit that fires and survives moves up a level every two battles.
- *Repair:* part of the lost vehicles, aircraft and ships stay repairable; "Repair N vehicles" brings them back.

**Civilian losses and news bulletin.** For strikes near cities the report estimates civilian casualties and which side's fire caused
them. Use "Copy" on the report's news bulletin to share it with the committee.

**Intelligence.** A sign-in created with a party is already linked to it; you can change the link (sign-ins and groups) on the "Sign-ins" line in the War tab. "Scan with sensors" lists the
enemy icons seen by the party's radars, SAMs, ships and drones; "Show to its sign-ins" reveals an icon to them. Unit counts
on an icon revealed this way are estimates ("~200"). An icon with any non-stealthy unit (tanks, infantry, ships) is seen; a single
stealth aircraft does not hide the tanks next to it. For an icon made only of stealthy units (aircraft, submarines) the list
shows its chance to be seen each battle step.

The scan options decide what the scan looks at: contact (icons within 15 km see each other), visual detection (MANPADS and
AA guns), scanning as in battle (a jammed or out-of-ammunition sensor does not see), the sensors of allied parties, and
parties with a Neutral or Ceasefire relation. The scan report under the result lists the icons that were not seen with the reason, the
icons left out of the scan and the pairs of parties that were not scanned at all. The "Show to its sign-ins" confirmation
says who will see what. The description and image are sent only if the box is ticked; the box affects only the sign-ins of
that reveal, and the sign-ins the icon was revealed to earlier stay as they are. "Show ranges on the map" draws the sensors'
range rings on your screen only (nothing is sent or saved). Icons that were revealed earlier but that no sensor sees any
more are listed under "Revealed but no longer seen" in the scan result. You undo a reveal from there or with "Undo the
intelligence reveal" in the icon's Properties panel. If you duplicate a revealed icon, the
copy does not carry the reveal: only those who saw the icon before the reveal see the copy.

Last known position. When the Crisis Staff undoes an intelligence reveal, the confirmation window offers a "Leave the
last known position" box (unticked by default; it appears only for point items and only if some party would lose the
icon). If it is ticked, the party that can no longer see the icon keeps seeing the position and look it saw until then
(icon, name, estimated count) as a faded mark that does not move; the mark shows when it was last seen, with the game
date and the real time. The mark does not change if the real icon is later moved, edited or deleted, and it carries
nothing the party did not already see. The Crisis Staff sees the marks on the map and in the Intelligence section of the
War tab, can read who each mark is for, and can remove them one by one or all at once; Undo brings a removed mark back.
When the intelligence is revealed to that party again, its mark goes away by itself. A committee keeps at most 500
marks. Marks are kept with save points, backups and project files but not in templates; older saves open unchanged.

**Balance settings.** In the War tab you can change the overall loss rate, air defense strength, stand-off and interception
distances, fortification rates, civilian losses and ammunition use; "Reset to defaults" undoes it. With "Firepower share in
civilian casualties" at 0, civilian losses come from the power level of the fire reaching the target and stop growing beyond
a point in a very large bombardment; at 1 they are proportional to the real damage of artillery, rockets and air strikes. A
new committee starts at 1; an older committee opens with its own setting. With either value the same attack causes about the
same civilian losses whether it comes from one icon or twelve. With "Storm effect" at 1, half of the aircraft take off in a storm and their fire is
halved; 0 makes storms harmless, 1.5 harsher. "Sea blocks direct fire" is on in a new committee; when it is on, land units with
more than 2 km of sea between them cannot fire directly at each other (artillery, ships and aircraft are not affected) and
a ship standing on land cannot fire. "Effect of war on countries" has four settings: Off, Low, Standard, High.
So does "Wear under siege": Off, Slow, Standard, Fast. A new committee starts at Standard; in an older one it stays off until you turn it on.

**Rocket and missile interception.** SAMs, anti-aircraft guns and ships that have the target or the route within range stop
part of the fire of rocket artillery (the ballistic missiles in the ready catalog are in this category too) and of missile
ships against land and sea targets, in battles and in ranged strikes. The more that are fired, the more the defense is
saturated: 40 air defense units stop nearly half of the fire of 60 launchers, 5 SAMs only a few. A unit that intercepts
spends ammunition and cannot intercept without it; its share drops when it also fires at aircraft or kamikaze drones in the
same step. Artillery, mortar, tank, submarine and aircraft fire is not intercepted, and MANPADS and fighters do not
intercept. The report shows the number fired, intercepted and hit in a separate table (per step a launcher counts as one
shot and a missile ship as four; it does not go to delegates). "Missile and rocket interception" (1) in the balance settings
scales the capacity and 0 turns it off. Results against an undefended target do not change.

**Reading the result.** The report's summary line carries a neutral outcome chip: decisive victory, costly victory,
advantage with no decision, stalemate, mutual attrition, mutual collapse or no result. Where possible, losses are split
into killed, wounded and prisoners; for vehicles, equipment abandoned and captured is listed, and so are the killed, wounded and
captured of the crew. The broken side's prisoners
appear in the report's "Prisoners taken by" chip, the bulletin gets one sentence, and applying the result writes them into
that party's **prisoner ledger**. In the War tab each party has a "Prisoners held" list; you can change a count or add a
row by hand. "Release" asks how many go back and to which unit: the unit they were taken from comes first, and those who return join
its recovering list. A surrendered unit is offered at the top and comes back to its old place with its weapons and vehicles, or in
proportion if only some of its people are released (those who cannot make up a full crew stay prisoners). One Ctrl+Z undoes both.

**Withdrawal and shaken units.** An icon whose side broke and which still has lines becomes *shaken* when the result is
applied: its fire drops by 10% in the next battle. It recovers after a battle in which its side does not break; the Crisis
Staff can also clear it in the icon's Units section. Ranged strikes do not change it. Shaken status never reaches delegates.
On the Crisis Staff map a shaken icon carries a small circle with a jagged line in its bottom-left corner (the tooltip says
what it means); it is hidden in presentation mode and in "view as this party".

**Reserves.** Mark an icon as "Reserve" in the battle window and it joins at the step you pick (step 3 by default) or
once its side has lost 25%. Until then it does not fire, cannot be targeted and does not see. Each force needs at least
one icon in the battle from the start.

**Headquarters.** Create a unit type in the "Headquarters / command" category and put it on an icon: friendly icons in its
**command area** fire harder by its command score (+10% at 100). A headquarters does not fire but can be hit; if it falls,
icons in its area fire 8% less. On the map, the selected icon's ring reads "command area".

**Two more settings** (at 0 the old rules apply; the first one is 1 in a new committee): "Morale and cohesion effect" moves
each side's break point (normally 60% losses) with morale, experience, supply, fortification and posture, and the report
shows a "Break point" chip. With "Experience rule" at 1 a unit only gains experience if it took fire and its side did not
break.

**Logistics units.** Create a unit type in the "Logistics unit" category and put it on an icon: friendly icons in its
**supply area** (30 km by default) spend less ammunition in battle, half as much at capacity 100. A logistics unit does not
fire but can be hit.

**Four more settings**: "Fortification share when attacking" (1) sets how
much trenches and defensive networks protect an attacking side; 0.5 protects by half. "Combined arms effect" (1 in a
new committee) makes an icon with infantry, armour, artillery and air within 15 km fire harder, and armour with infantry beside it
takes less from anti-tank missiles. With "Logistics unit reach" (0) at 1, "Resupply" only works for friendly icons inside the
area of a logistics unit. "Repair time" (30 days in a new committee) sets, when a game date is set, how many days pass before vehicles can be
repaired; a waiting row shows the date it will be ready.

Electronic warfare units are also created in the catalog (the "Electronic warfare" category, in the Air defense and sensors
group). They do not fire; enemy radars and network sensors inside the **jamming area** (80 km by default) lose detection by
the jamming score (30 points at 100). With several of them, the strongest counts. Radar hunts seek them out like radars. On
the map their ring reads "jamming area".

A **kamikaze drone** (the "Kamikaze drone / loitering munition" category, in the Air group; 100 km range by default) is a
munition: each one attacks once and is spent. In a battle it dives on enemies within range, mostly vehicles and ships, and
the munitions launch spread over the steps. Munitions not yet launched sit on the ground: artillery, tanks and air attacks
can hit them like vehicles (munitions destroyed on the ground are losses, but stay out of the side's loss rate). It can also
be picked in the Ranged strike window, where the attack is called a "Kamikaze attack"; the window picks the icon, not the
weapon type, so an icon carrying both kamikaze drones and artillery strikes under the old name: put the munitions on a
separate icon to send them alone. Air defense covering its route and target brings it down: anti-aircraft guns work best,
MANPADS less but more than SAMs, SAMs less; ships help with their close-in defense (as much as a few anti-aircraft guns),
and fighters too. The share stopped does not depend on the number of steps. Electronic warfare jams part of the survivors and spoils their accuracy; a munition with a
high countermeasures score resists that. Against an undefended target it does heavy damage; against a strong layered defense
most are shot down. Those shot down or jammed are spent as well; when the result is applied the spent munitions leave the
icon but do not count as losses. The report has a separate table with sent, shot down, jammed, hit and losses caused (it does
not go to delegates). "Kamikaze drone interception strength" (1) in the balance settings scales the interception capacity.

An **aircraft carrier** (the "Aircraft carrier" category, in the Naval group; 600 km range by default, the combat radius of
its air wing) makes no attacks itself; its close-in defense only fires at aircraft and kamikaze drones diving on it, and its
air wing attacks enemies within range like aircraft. The ship's radar and early-warning reach is 150 km (600 km is the wing's
radius, not a spotting range). Wing size comes from the
command score (12 aircraft per ship at 50), striking power from damage. SAMs, anti-aircraft guns, MANPADS, ship fire and
scrambling fighters shoot aircraft down; aircraft lost do not fly again in that battle, so the carrier strikes weaker, but
the ship is not spent and air wing losses stay out of the table, the loss rate and the casualty tally. Aircraft on a sunken
ship go down with it. The ship itself is a large naval target: its health, armor and countermeasures scores decide how much
it takes. It can also be picked in the Ranged strike window; when only carriers strike, the attack is called a "Carrier air
strike". A defending carrier meets an incoming flight the way fighters do. The air wing spends ammunition like aircraft (25 points
for each step it fires) and a ship line stops its icon from advancing: keep the carrier on a separate naval icon. The report has a separate table with the wing's
aircraft, aircraft lost and losses caused (it does not go to delegates). The ready catalog has 26 Western and 9 Eastern
carriers and 11 Western and 7 Eastern kamikaze drones, told apart by the bloc filter. In a type built from scratch,
Eastern and Western carriers are told apart by the type's name.

**Choosing a carrier's air wing** (SPEC-v22). The abstract air wing above still works on a carrier without a chosen air
wing. In the Units section of an icon, a carrier line has an "Air wing" section below it: there you pick how many of which
fighter, helicopter and drone types the ship carries ("Pick from the catalog" works too). Bombers and kamikaze drones do not
embark; for a ship carrying kamikaze drones, add the munitions to the icon as a separate line. Capacity is the number of
ships times "Aircraft per ship (max)" on the type card (40 when left empty). The indicator reads like "48/64"; over capacity
a warning appears in both languages and the change is not saved, and lowering the ship count goes through the same check.
On a ship from the ready catalog whose record carries a suggested air wing, an "Add the suggested air wing" button appears and
also adds the types the committee does not have yet. A carrier with a chosen air wing gets no abstract wing: each aircraft
takes off with its own type, range and scores, and all the rules of that type (air defense, interception, dogfights, air
superiority, stand-off fire, ammunition) apply unchanged. In the Start a battle and Ranged strike windows, the "Aircraft
taking off from carriers" section asks how many of each type take off. The default is all; a type set to 0 stays aboard and
takes no part. A carrier meeting an incoming flight lists only its fighters. The report's type-by-type table shows aboard,
took off, shot down, lost with the ship and losses caused. When the result is applied, aircraft shot down or lost with the
ship are removed from the carrier for good. A sunken ship takes the aircraft aboard and in the air with it in proportion to
the ships lost: there is no deck left to land on. "Simulate again" runs with the same take-off choice. A delegate who sees the
icon sees the air wing below the ship line as name, type and count; scores, capacity, the take-off choice and the report do
not go to them. "Remove the air wing" returns the ship to the abstract air wing. A ship whose air wing is empty does not
attack. The card's capacity cannot be lowered below the air wings on ships, and the category of a carrier type carrying an
air wing, or of a type aboard, cannot be changed to one that does not fit until the air wing is removed (the error in both
languages says how many icons are affected). Aircraft over capacity do not take off. On a carrier with a chosen air wing, the
icon's range strip and the range ring on the map show the longest range of the aircraft aboard, and their value is added.
In the report, the "Took off" column counts aircraft that took off and were in the air: an aircraft shot down counts as
having flown even if it found no target in range, and it is removed from the ship. The window says when a ship with every
type set to 0 will not attack, and the report shows the air wing kept aboard in the table. Balance note: a suggested air wing
from the ready catalog is a real ship's air wing (34-54 aircraft) and strikes several times harder than the same ship's
abstract wing (6 + 0.12 x command per ship, that is 10-17 aircraft). In a balanced committee, consider both sides' ships
before adding it.

Two more settings (at 0 the old rules apply; a new committee starts at 1 and 0.6). With "Air superiority in battle" at 1, each
step compares the fighter strength both sides have in the air; if one side is 1.5 times stronger or more, the other side's
ground-attack aircraft lose up to half of their effect, and the report gets an "Air superiority" note. With "Share of wounded
who return" above 0, that share of the wounded waits on the icon as "recovering wounded" once the result is applied; the
"Wounded return" button next to the repair button in the Properties panel brings them back to the unit (once the repair
time has passed, if a game date is set).

**Realistic war.** It is on in a new committee; an older committee keeps the old rules and exactly the same results until you turn it
on (War tab, Balance settings). When it is on:

- Infantry within 4 km can hurt armour: a little in the open, clearly in cities and rough ground.
- The attacker hits harder in the first steps. If both sides are on the defensive, direct fire is halved.
- Fire changes gradually as the distance nears a unit's range, so moving an icon slightly does not make the result jump.
- In battles longer than six steps fire fades as ammunition runs out. A unit that starts short of ammunition weakens sooner.
- SAMs and anti-aircraft guns are stronger against kamikaze drones: 4 batteries and 12 guns bring down more than half of a wave of 100.
- Sending kamikaze drones on one icon or on ten gives the same result.
- The jamming score keeps working above 50: a jammed sensor does not go blind at once, the share it sees falls as the score rises.
- Tank armour keeps making a clear difference against tank guns above 50 points; each further point gains a little less.
- In city fighting civilian losses grow with the size of the battle.
- At the top of the report "Why it ended this way" gives up to three reasons, such as the decisive unit, superior numbers or
  infantry that could not hurt armour.

"Fire on aircraft and submarines by share seen" is also on in a new committee. Whether aircraft and submarines are seen is no longer a
roll; the engine works out how much of them is seen. Putting an air force on ten icons or on one does not change the result.
Enemy aircraft also share out their sorties by the strength on each icon and its distance, not by the number of icons.

These settings also start on in a new committee: 60% of the wounded return, vehicles are repaired in 30 days, the sea blocks direct
fire, and air superiority, combined arms and morale effects apply.

A submarine can strike from afar with "Realistic war" on, but only units at sea, facilities without units and cities. With the same
setting helicopters, drones and submarines hunt submarines within 40 km.

**Time, weather and duration.** In the battle and strike windows you can change the time of day and the weather for that calculation
only; otherwise the committee's apply. The report says roughly how many days the battle lasted (a step is half a day). Once the result is
applied, the "Advance the date 3 days" button beside it moves the game date on by that much; if you do not press it the date stays.

On a unit card, one sentence under each score says what that score changes in battle and from where on it changes nothing. The numbers
in it are worked out by the engine with your committee's balance settings.

**Cost of replacing the losses.** The report gives the cost of replacing each side's losses at today's prices. Vehicles that can be
repaired and wounded who will return are not counted. Once the result is applied, the sign-ins of the unit's own side that play the paying
country (its delegation) read the cost for their own unit in the icon's panel. The other side does not see it, and neither does a party that has not
been told which country it is tied to: the currency would give that country away.

Terrain data is downloaded on the first battle and kept on the server. Without internet the engine assumes flat ground and
says so in the report.

## Development

```bash
npm test
```

`npm test` has two stages. First all tests run in parallel, then the timing tests in `test/basarim/` (terrain step,
province transfer) run one by one: they put a wall-clock limit on a step and run apart so that the suite's own load does
not distort the measurement. If the first stage fails, the second does not run. The output has two summaries; the total
test count is their sum. Extra arguments given with `npm test -- ...` go to the second stage only.

Browser test suite: `npm run duman` (one scenario `npm run duman -- s04`, core only `npm run duman -- --cekirdek`, list
`npm run duman -- --liste`, another engine `npm run duman -- --tarayici firefox` or `--tarayici webkit`). It needs
Python 3 and Playwright (Chromium; Firefox and WebKit for the other engines) installed on the machine; they are not repository
dependencies, the script installs nothing and it is not part of `npm test` (without Python or Playwright it exits with
code 2; on Windows the automatic install of the Python Install Manager is switched off while probing). Each scenario
starts its own server on port 0, on 127.0.0.1 only, in a `zorby-duman-` folder under the system temporary folder, sets up
the demo committee and blocks outbound requests; afterwards it closes the server and removes the folder (the server also
removes it when it shuts down after an interrupted run). It never touches real committees or the local data folder. A
scenario fails if an event limit line (`[limit]`) appears in the server log. For a failed scenario, the screenshot, DOM dump and
last console lines (passwords masked) are in the `zorby-kanit-` folder printed in the output. Exit codes: 0 passed,
1 failed, 2 environment missing, 3 usage error, 4 a safety guard refused.

**Caching of files.** The page asks for code, style and data files at an address with a version stamp (`/v/<build id>/js/...`,
`server/static-stamp.js`). The stamp is a digest of the file contents; since such an address never changes, the browser keeps it for a
year and the second visit only asks for the page itself and the state. `index.html` is never stored: a new version changes the stamp
and with it every address, so no old file remains. A file that changes while the server is running, or is asked for with another
stamp, is served but not stored. Code is sent without comments (the file on disk does not change and line numbers stay the same), and
country borders travel in a shorter lossless form. A delegate downloads only the map and the Map and Updates tabs; the properties panel,
the country window, the right-click menu and printing arrive on first use. The panels of the Crisis Staff are never requested for a
delegate (`DESK_ONLY` and `ON_NEED` in `public/js/main-panels.js`). A first tap made while the connection is down is not lost: the part
arrives and opens when the connection is back; if it cannot be loaded, a "Reload the page" button appears (`public/js/late.js`). Measurement: `python tools/giris-yuku.py`.

The tests cover the visibility rule, every operation, and end-to-end leak scenarios with an admin and delegates
connected to a real server. Data schema: section 2 of `docs/SPEC.md`; user requirements: `docs/ISTEKLER.md`; audit reports:
`docs/denetim/`, fix reports: `docs/build/`. The technical contracts build on each other; where they conflict, the newer one wins:

| Document | Topic |
|---|---|
| `docs/SPEC.md` | Base contract: modules, data schema, visibility rule |
| `docs/SPEC-v2.md` | Two languages, color and unit symbols |
| `docs/SPEC-v3.md` | Simple interface, two themes, single box, empty start, long sessions |
| `docs/SPEC-v4.md` | Selection, right-click menu, copy and paste, live country names and borders |
| `docs/SPEC-v5.md` | Battle simulation, stand-off strikes |
| `docs/SPEC-v6.md` | Fortification, ammunition and supply, civilian losses, intelligence, conditions, experience, repair, balance, game date |
| `docs/SPEC-v7.md` | Long-committee safety: save points in separate files, archiving and deleting a committee, territory changes as one operation, large battles do not freeze the server |
| `docs/SPEC-v8.md` | Battle depth: neutral equivalence, reserves, headquarters, loss types and prisoner ledger, fortification in the attack, combined arms, supply unit, repair time |
| `docs/SPEC-v9.md` | Evening stage: balance switches, air superiority, electronic warfare, return of the wounded; crisis bulletin, Updates panel, save point comparison; unloading idle committees from memory |
| `docs/SPEC-v10.md` | Interface overhaul: design system (ink blue accent) and panels |
| `docs/SPEC-v11.md` | Analysis stage fixes: closing to contact range in battle, intelligence scan and scan report, only that party's tabs while viewing as a party, bulletins with images |
| `docs/SPEC-v12.md` | Undo / redo (Crisis Staff only) and remaining work: routing around water, "sea blocks direct fire" setting, sensor range rings, project backup with images |
| `docs/SPEC-v13.md` | Fixes for the verified findings of the 15 November full analysis (security, engine, interface, operations); no new features |
| `docs/SPEC-v14.md` | Roadmap Package 1: QR code in the invite, session clock and countdown, presentation screen, pinned bulletin, tab title, print the map |
| `docs/SPEC-v15.md` | Roadmap Package 2: advance-the-date window, war tally, per-party opening view and saved views, attaching a bulletin to the map, bottom tab bar on phones |
| `docs/SPEC-v16.md` | Roadmap Package 3, first half: multiple selection on the map, driving the presentation screen remotely, "who is editing" for the crisis team, prepared crisis updates |
| `docs/SPEC-v17.md` | Roadmap Package 3, second half: copying a committee as a template, save point player, committee chronicle, offline plain basemap |
| `docs/SPEC-v18.md` | Technical health: browser test suite, per-connection event rate limit, map panel in large committees, text size preference, splitting `server/ops.js` |
| `docs/SPEC-v19.md` | 22 November decisions: bulletin read receipts, alert sound and system notifications, last known position, persistent undo history, province borders, committee name in the top bar and an incremental multi-selection panel, macOS and Linux launchers and a server setup without Docker |
| `docs/SPEC-v21.md` | New unit categories: kamikaze drone (kamikaze attack) and aircraft carrier |
| `docs/SPEC-v22.md` | Carrier air wing: the Crisis Staff picks the aircraft aboard and which take off in a battle |
| `docs/SPEC-v23.md` | Second backup on this computer and restoring from it |
| `docs/SPEC-v24.md` | A party in one step (sign-in, army and color together), matching in older committees, colorful and simpler menus |
| `docs/SPEC-v25.md` | Splitting and merging units, command tree, front battles, keyboard shortcuts |
| `docs/SPEC-v26.md` | Four leftovers of v25: badges, clusters, row order, speed of large battles |
| `docs/SPEC-v27.md` | Row order, advancing from the coast and wide fronts |
| `docs/SPEC-v28.md` | Simpler windows: splitting, "Split in half", grouped right-click menu |
| `docs/SPEC-v29.md` | Province borders fit the country exactly; a province can be given to another country |
| `docs/SPEC-v30.md` | The map does not tear at the 180th meridian |
| `docs/SPEC-v31.md` | Order of items within a layer |
| `docs/SPEC-v32.md` | Place of the headquarters flag and badges |
| `docs/SPEC-v33.md` | Removing stutter while panning the map and dragging icons |
| `docs/SPEC-v35.md` | Country card, treasury and economic facilities, import from Excel |
| `docs/SPEC-v36.md` | Effects of icons on countries, automatic damage |
| `docs/SPEC-v37.md` | Country status open to everyone, party instead of color on icons, the Status screen |
| `docs/SPEC-v38.md` | No color labels in the interface, only parties; the World section |
| `docs/SPEC-v39.md` | Inputs with units, currencies, exchange rates, foreign debt, linked economy |
| `docs/SPEC-v40.md` | Fixes of the general review: staying up, and things that worked wrongly |
| `docs/SPEC-v41.md` | War, territory, army, politics and ties between countries |
| `docs/SPEC-v42.md` | Setting up countries together, who plays whom, ready-made events |
| `docs/SPEC-v43.md` | Real countries with official population and economy figures |
| `docs/SPEC-v44.md` | Everyday work of the Crisis Staff and the delegates; the country's course, the news of the month, a fast first sign-in |
| `docs/SPEC-v46.md` | The cost of a unit, the economy by territory, countries born on the map, occupied provinces, realistic war |
| `docs/SPEC-v47.md` | What v46 left: the land of countries deleted together, money from country to country, surrender, the phone |

```
server/        Express + Socket.io, operation validation, per-profile filtering, automatic backups, icon proxy
shared/        code shared by server and browser: schema, visibility rule, two languages, color
public/js/     browser modules (no build step)
public/data/   Natural Earth country, province (admin1/) and settlement data, My Maps icon catalogue
public/sw.js   notification worker (no cache, no request interception)
tools/         one-click launcher (Windows, macOS, Linux), restoring backups, demo session, data preparation, packaging
deploy/        Docker Compose + Caddy, systemd unit and Caddy example without Docker
```

Map data: [Natural Earth](https://www.naturalearthdata.com/) (public domain). The My Maps icon catalogue was extracted
from the Google My Maps editor's own tables; the icon images belong to Google and are not stored in this repository.

Population and economy figures of real countries (`public/data/ulke-verisi.json`): [World Bank](https://data.worldbank.org/),
World Development Indicators and Worldwide Governance Indicators, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/),
retrieved on 17 December 2026. Values were converted to the units of the game and rounded; the generator is
`tools/ulke-verisi.mjs`. The population and GDP shares of provinces (`public/data/il-payi.json`) are not official
statistics: `tools/il-payi.mjs` works them out from settlements, area and the urban share.
