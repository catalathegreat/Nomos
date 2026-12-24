# SPEC-v38: arayüzde renk etiketi yok, yalnız taraf

Tarih: 15 Aralık 2026. Kurgusal oyun modu, zararsız: Zorby Map bir MUN kriz komitesi için kurgusal harita oyunu.

## İstek (kullanıcının sözleri)

1. "LAN AMINA KOYİM COLOR TAG İŞİ HALA NİYE VAR YA SANA SADECE TARAF OLSUN DEMİYOR MUYUM"
2. "ONUN DIŞINDA BAŞKA NE VAR BİR DE YAPACAK"

v37 renk etiketlerini "Gelişmiş" altına indirmişti. Kullanıcı için bu yetmedi: kavram arayüzde hâlâ görünüyordu.

## Kural

1. Kullanıcıya görünen "renk etiketi / color tag" kavramı arayüzden tamamen kalkar. Renk yalnız tarafın kimliğidir;
   kullanıcıya renk değil taraf sorulur. Özel renk yalnız katlanmış "Gelişmiş: özel renk" satırında kalır; orada da renk
   etiketi listesi yoktur.
2. Veri modeli ve sunucu korunur: `state.palette`, `icon.paletteId`, `style.paletteId`, `palette:create/update/delete`,
   `faction.tagId` (tarafın lejant satırı palette'te durur), şablon ve proje içe aktarma verisi. Eski kayıtlar bayt bayt
   aynı yüklenir; alan ya da kayıt silinmez. Bir etikete bağlı eski öğe haritada ve KML'de aynı renkte çizilir
   (`resolveColors`).
3. Lejant yalnız tarafları gösterir: "Lejantta göster" açık tarafın (`faction.tagId`) herkese açık palet satırı. "Renk
   etiketleri" grubu ve tarafa bağlı olmayan etiket satırları gösterilmez. Ekonomi satırı (etki rozeti) olduğu gibi kalır.
   Kağıt lejantı (yazdır) aynı kaynaktan gelir; tavan aşılınca son satır "+n taraf daha".
4. Delege, gözlemci, sunum kipi ve "gözüyle bak": ordu listesi (`factions`) yine gitmez. Sunucu, izleyicinin zaten
   gördüğü herkese açık satır bir tarafın lejant satırıysa görünümde `party: true` yazar (`markPartyRows`,
   `shared/visibility.js`). Bayrak türetilmiştir: kayda yazılmaz, Kriz Masasının tam durumunda yoktur, taraf kimliği
   taşımaz. Tam durum (`filterStateFor`) ve yama yolu (`realtime.js paletteFor` / `paletteDiff`) aynı kuralı kullanır.
5. Çizgi, ok ve alan (menzil dahil; metin hariç): Kriz Masasının sağ panelinde "Taraf" çipleri (ordulu taraflar ve
   "Tarafsız"). Çipe basınca öğenin `style` rengi tarafın rengine boyanır: `paletteId` boşalır, `color` tarafın rengi,
   desen ve ikinci renk temizlenir, opaklık ve kalınlık korunur. Öğeye `factionId` yazılmaz (savaş ve birlik hesabına
   girmez). Aktif çip: rengi o tarafın rengine eşit, `paletteId` boş, desen düz. Renk düğmesi kapalı "Gelişmiş: özel renk"
   satırındadır. Seçilen çip son taraf olarak hatırlanır (`zorby.lastParty`).
6. Renk düğmesinin ve öğe özetinin adında etiket adı yazmaz: ad taban renkten gelir, yoksa yalnız örnek.
7. Yeni çizim: Kriz Masası kendi görünümünde yeni çizgi, ok, alan ya da menzil çizerken son seçilen taraf
   (`zorby.lastParty`, ikon koyma ve panel çipleriyle aynı anahtar) varsa o tarafın renginde başlar; yoksa son kullanılan
   stil. Hatırlanan stil hiçbir zaman `paletteId` taşımaz; etikete bağlı eski kayıt etiketin rengine düz renk olarak iner.
8. Delege (tam yetkisiz) kendi çizgisinde renk sorulmaz: v37'deki gibi kendi renginde başlar, panelde Taraf çipleri yoktur.

## Bilinçli sınırlar

- Tarafa bağlı olmayan eski etiketler lejantta hiç yazmaz. Bu renklerin anlamı lejanttan okunamaz; istenirse o öğeler bir
  tarafın rengine boyanır ya da taraf "Lejantta göster" ile açılır.
- (Kısım 2'de kaldırıldı: Kısım 2, B2 madde 1 delege, gözlemci ve "gözüyle bak" gezintisine rengi satırın rengine eşit,
  etiketsiz, düz öğeleri de ekledi.) Eskiden: delegenin lejant satırına basınca yalnız o etiketi kullanan öğeler gezilirdi
  (ordu listesi ona gitmez); taraf rengine boyanmış ama etikete bağlı olmayan öğeler bu gezintiye girmezdi.
- Çizgi ve alana taraf rengi kopyalanır; taraf rengi sonradan değişince bu öğeler kendiliğinden boyanmaz (factionId
  yazılmadığı için; v37 2.8 ile aynı).
- `party: true` bayrağı izleyiciye, gördüğü bir satırın taraf satırı olduğunu söyler. Herkese açık lejant satırı zaten
  tarafın adını ve rengini herkese yazdığı için yeni bir bilgi açmaz.
- v23 ya da daha eski sürümle kaydedilip tarafla bağı düşen lejant satırı artık lejantta görünmez; kartın menüsünden
  "Lejantta göster" yeniden açılır.

## Kısım 2

### Kısım 2, B2: lejant gezintisi, ülke ve il rengi, taraf çipleri

1. Lejant gezintisi (keşif madde 4, inceleme B3). Taraf satırına basınca: Kriz Masasında `factionId` yolu aynen kalır, ek
   olarak rengi satırın rengine eşit, `paletteId`'si boş, deseni düz ok, çizgi, alan ve menzil bulunur. Delege, gözlemci,
   sunum kipi ve "gözüyle bak"ta (ordu listesi yok, `factionId ''`) etikete bağlı eski öğeler ve rengi satırın rengine
   eşit, etiketsiz, düz görünen her işaret, ok, çizgi, alan ve menzil bulunur. Metin sayılmaz; izleyicinin kapattığı
   katman sayılmaz. Sunucu ve veri değişmez; izleyici bu rengi haritada zaten görüyor, yeni bilgi açılmaz. "tarafının
   görünür öğesi yok" yalnız eşleşen öğe gerçekten yoksa yazar. Satırın ipucu her izleyicide "{ad}: öğelerini göster".
   Ülke ve il de bulunur: etikete bağlıysa (eskisi gibi) ya da taraf çipiyle boyanmışsa (rengi satırın rengi, etiketsiz,
   düz, dolgusu görünür). Dolgusuz (boyasız) değişiklik sayılmaz. Bu madde "Bilinçli sınırlar"daki delege gezintisi
   sınırını kaldırır.
2. Ülke ve il paneli (keşif madde 6). "Renk" satırı yerine Taraf çipleri: önce "Tarafsız", sonra ordulu taraflar. Çipe
   basınca ülke değişikliğinin `style`'ı `{ paletteId: '', color: <taraf rengi>, color2: '', pattern: 'solid' }` ile
   birleşir (`sendCountryStyle`: ilk boyamada kontur otomatik, dolgu görünür). "Tarafsız" boyasız demektir: nötr renk,
   nötr kontur, dolgu 0. Ülke kaydına `factionId` ya da yeni alan yazılmaz. Seçili çip: rengi tarafın rengine eşit,
   etiketsiz, düz; boyasızda "Tarafsız"; özel renkte hiçbiri. Seçilen çip son taraf olarak hatırlanır. Özel renk katlanmış
   "Gelişmiş: özel renk" satırında (`data-field="country.advColor"`). Ülke paneli yalnız Kriz Masasında düzenlenir.
   v50: tarafın rengi değişince çipi o tarafı gösteren çizim (ok, çizgi, alan, menzil), il, ülke, devlet ve ülkenin
   taslağındaki renk de yeni renge geçer (`shared/party-paint.js partyRecolor`); ikonlarla tek işlem, tek geri al adımı. Çip ve bu
   kural aynı işlevi okur (`shared/party.js styleParty`, `landParty`): eşit renkli iki tarafta listede önce gelen sayılır; yalnız
   oynayanı o rengi taşıyan ülkede oynayan taraf geçerlidir. İkinci rengi olan stil özel renktir. Nötr gri çizim ve dolgusuz gri
   ülke, tarafın rengi gri olsa da "Tarafsız"dır ve boyanmaz. Yalnız renk yazılır; görünürlük, katman ve damga kalır.
   Geri ve ileri alma (`server/undo-tone.js`): geçmiş rengi değil, rengin nereden geldiğini tutar. Tarafın her renk değişikliği bir
   sürümdür; geri alma sürümü kapatır, yineleme açar. Kayıttaki renk ya bir sürüme bağlıdır ya da elle seçilmiştir; bağlı rengin
   değeri sürümden okunur. Renk adımının boyadığı o sürüme, çizilen ya da boyanan da rengi o an tek bir taraf taşıyorsa onun
   bugünkü sürümüne bağlanır; iki taraf taşıyorsa elle seçilmiş sayılır. Boyama, rengin gerçekten
   değişmesidir: yalnız kalınlığı, opaklığı ya da boyutu değişen öğenin bağı oynamaz (panel her ayarda rengi de gönderir). Geri alınırken
   başka bir taraf da o rengi taşıyorsa arada eklenen yerinde kalır, adımın kendi boyadığı döner. İkonun tarafı yazılı olduğundan o her zaman kendi tarafını izler. Masalar
   hangi sırayla geri alırsa alsın baştaki renkler döner, hepsi yinelenince de önceki hal; hiçbir öğe kendisinin ya da tarafının
   daha önce taşımadığı bir rengi almaz. Arada herkese açılmış kayıt da döner, çünkü yazılan yalnız tarafın rengidir. Öteki masa,
   çizimini tarafın rengi değişti diye geri alamaz duruma düşmez. Geçmiş dosyasında isteğe bağlı alanlar: adımda `ink` (iki ucun
   bağları) ve `vers` (açtığı sürüm), kökte `ink` (sürümler ve kuraldan ayrılan bağlar); eski sürüm bunları görmezden gelir.
3. Metin etiketi: "Yazı rengi" ön yüzden kalktı, katlanmış "Gelişmiş: yazı rengi" satırında (Kriz Masası ve delege).
   Varsayılan değişmez (açık renk yazı, koyu hale). Salt okunur panelde rengin örneği eskisi gibi görünür.
4. Taraf çipleri (`icons.js partyChips`, ikon seçici ve sağ panel; keşif madde 8). Sıra: "Tarafsız", son seçilen en çok 3
   taraf (en yenisi önce), sonra öteki taraflar kendi sırasıyla. Son seçilenler yalnız bu tarayıcıda
   (`zorby.recentParties`, liste boşsa `zorby.lastParty` tohumlar); kayda yazılmaz. Sıra çip grubu kurulurken belirlenir,
   seçim anında çipler yer değiştirmez. 8'den çok taraf varsa çiplerin üstünde "Taraf ara" kutusu: büyük/küçük harf ve
   Türkçe harf farkı gözetmeden ada göre süzer, Enter ilk eşleşen çipi seçer, eşleşme yoksa "Bu adla taraf yok." yazar,
   Esc önce aramayı temizler (pencere kapanmaz), aşağı ok ilk görünen çipe gider. Klavye: grup tek Tab durağı (roving
   tabindex: seçili çip, yoksa ilk görünen çip); ok tuşları, Home ve End görünen çipler arasında gezer ve başa sarar,
   seçmez; Boşluk ya da Enter seçer. Telefonda (720 px altı) çip ve arama kutusu en az 44 px, arama kutusu tam genişlik
   ve 16 px yazı, çip kabı genişliği aşmaz.

### Kısım 2, B3: Dünya bölümü ve hazır başlangıç profilleri

1. Dünya (keşif madde 10, `public/js/world-panel.js`, `public/css/world.css`). Gelişmeler sekmesinin başlığından hemen
   sonra "Dünya" bölümü (delege, gözlemci, sunum ve Kriz Masası). İzleyicinin elindeki kartlar karo olarak: ülkenin
   haritadaki rengi (sol kenar ve bayrak simgesi), ad, istikrar ölçeri (altı bölmeli, yöne göre renk, "iyi / dikkat /
   risk" yazısı, `prev` varsa ok), kasa ve yönü ("artıyor" / "azalıyor"), GSYİH. Delegasyon kartında "Ülkeniz" rozeti
   (`updatedAt` işareti, `myCountryOwner` ile aynı). Tablo değil, iki sütunlu karo ızgarası; ilk bakışta 6 karo,
   fazlası "Tümünü göster (n)". Sıralama: İstikrar (yüksek önce), Kasa (büyük önce), Ad; değeri olmayan sonda, eşitlikte
   ad; seçim `zorby.worldSort`. Karoya dokununca harita o ülkeye ya da devlet öğesine gider ve `openGovDialog` açılır.
2. Yalnız şu alanlar okunur: `welfare.stability`, `econ.budget`, `econ.gdp`, `currency`, `prev` (ve delegasyon işareti
   `updatedAt`). Delege ve gözlemci sunucunun süzdüğü kopyayı (`viewOfGov`) okur; gizli bölüm, kasa hareketleri, tesis
   rakamları, taban gelir ve gider, aylık net bu bölümde okunmaz ve yazılmaz. Kriz Masası ham kartı ikon etkileriyle
   (etkin değer) görür. Eğilim gov-dialog ile aynı kural: Kriz Masasında ham taban, ötekinde gösterilen etkin değer.
3. Kasa yönü: `prev['econ.budget']` varsa ondan; yoksa (tarih işlemesi kasa eğilimini düşürür) bu sekmenin gözlediği son
   kasa değişikliğinin yönü.
4. Sessiz haber akışı ("Dünyadan haberler"): istikrarı değişen ("{ülke} istikrarı Yüksek -> Orta") ya da kasasının yönü
   dönen ("{ülke} kasası azalıyor") ülke için tek satır; aynı yönde süren değişiklik haber değildir, ilk görülen ülkede
   haber yok. En yenisi üstte, en çok 8 satır gösterilir. Bildirim, ses ve rozet yok; yalnız bu sekmenin belleği, kayda
   yazılmaz. Tam durum (ilk yükleme, yeniden bağlanma), kayıt noktası önizlemesi ve "gözüyle bak" yalnız tabanı yeniler;
   izleyici değişince (giriş, Kriz Masası gözü, gözüyle bak) haberler temizlenir. Habere dokununca o ülke açılır.
5. Bölüm katlanır (`zorby.worldOpen`): delege ve gözlemcide açık, Kriz Masasında kapalı başlar (bülten kutusu üstte
   kalsın). `panels/updates.js` paneli baştan kurunca (gözüyle bak) bölüm yeniden eklenir. Telefonda iki sütun, dokunma
   hedefleri 44 px, 375 px'te yana taşma yok. Yükleme `main-app.js`te panel modüllerinden sonra.
6. Hazır başlangıç profilleri (keşif madde 9, `gov-model.js START_PROFILES`). Kart yokken Kriz Masasının Durum ekranı
   form değil üç karttır: "Zengin sanayi ülkesi", "Orta gelirli ülke", "Kırılgan devlet"; her birinde tek cümle, simge,
   istikrar ölçeri ve kasanın aylık yönü. Dokunuş tek `gov:update` gönderir (tek geri al adımı, yeni sunucu alanı yok):
   `baseIncome`, `baseExpense`, `econ` (`budget`, `gdp`, `gdpGrowth`, `inflation`) ve `welfare` (`stability`,
   `governmentControl`, `corruption`, `education`, `manufacturing`, `energyProduction`, `socialServices`). Para birimi
   yazılmaz (bugünkü varsayılan: boş). Değerler oyun dengesi için seçilmiş kurgusal başlangıçlardır:

   | Profil | Kasa | Taban gelir / gider (aylık) | GSYİH | Büyüme | Enflasyon | İstikrar |
   | --- | --- | --- | --- | --- | --- | --- |
   | Zengin sanayi ülkesi | 400 Mn | 60 Mn / 55 Mn | 1,5 Tn | %2 | %2,5 | Yüksek |
   | Orta gelirli ülke | 80 Mn | 12 Mn / 12 Mn | 300 Mr | %4 | %8 | Orta |
   | Kırılgan devlet | 5 Mn | 1,5 Mn / 2 Mn | 20 Mr | %-1 | %25 | Düşük |

   Bekleyen yazım önce gönderilir; bu arada kart doğduysa (ikinci sekme) profil uygulanmaz ve haber verilir. Altında küçük
   "Boş başla" ("Tüm veriler" Ekonomi sayfası; kart ilk alanla doğar) ve "Excel'den al…" (artık "..." içinde değil, görünür).
   Eski altı kutulu "Hızlı başlangıç" formu kalktı. Duman s33 "Boş başla" yolunu kullanır.

Bilinçli sınırlar (B3):

- Haber akışı yalnız sekme açıkken gözlenen değişiklikleri yazar; sayfa yenilenince boşalır. Kaçırılan değişiklik için
  karodaki ok (`prev`) kalır.
- Kasa yönü delegede yalnız görünen kasadan gelir; aylık net (delegasyona özel) kullanılmaz. Tarih işlemesi `prev`'i
  düşürdüğü için sekme yeni açıldıysa kasa yönü ancak bir sonraki değişiklikte görünür.
- Kartı olmayan ülke Dünya'da görünmez. Ülkeleri toplu başlatma penceresi (keşif madde 9'un ikinci yarısı) yapılmadı.

### Kısım 2, B1: taraf tonları, toplu Taraf ok ve alanlarda, lejant satırı dili, hesap rengi

1. Taraf tonları (keşif madde 1, `shared/party.js PARTY_TONES`): 22 ton. İlk 11 ton eski sırasıyla kalır, tarafsız gri
   (`#64748b`) listeden çıktı; sonraki 11 ton açık ve koyu çiftleri tamamlar: Buz mavisi, Camgöbeği, Fıstık yeşili, Zümrüt,
   Kahverengi, Ahududu, Deve tüyü, Açık mavi, Mor, Pembe, Nane. En yakın iki ton (OKLab; normal görüm, protan ve deutan
   içinde en küçüğü, `toneDistance`) 0,050: eski 12 tonun en yakın çiftiyle aynı. Normal görümde en yakın çift 0,085, griye
   en yakın ton 0,064. Kırmızı, uyarı ve tamam renkleri yine yok.
2. Öneri kuralı (`nextColor`, tek kaynak): hiç kullanılmamış ton varsa sırayla ilki; kullanılan bir renge (ton dışı özel
   renkler dahil) 0,05'ten yakın olan atlanır. Tonlar bitince en az kullanılanlar arasından var olan renklere en uzak olanı.
   Tarafsız gri hiçbir zaman önerilmez. Sunucu (renksiz `party:create`), taraf penceresi (`party-dialog.js`), toplu ekleme
   (`bulkRows`) ve Kriz Masası hesabı (`profiles.js randomColor`) aynı işlevi kullanır. Eski kayıttaki renkler değişmez;
   eski gri taraf adını korur ("Gri", `toneOf`), hex yazılmaz.
3. Toplu "Taraf" (keşif madde 2): `items:bulkUpdate { factionId }` işaretleri bugünkü gibi tarafa bağlar (komutanlık atlama
   kuralı aynen). Seçimdeki ok, çizgi, alan ve menzil (metin hariç) tek öğe panelindeki taraf çipi gibi boyanır:
   `style` yaması `partyStyle(renk)` = `paletteId: ''`, `color` tarafın rengi, `color2: ''`, `pattern: 'solid'`, `fg: ''`,
   `border: ''` (tek öğe yolundaki `partyColorSpec` ile aynı); opaklık ve kalınlık korunur, `factionId` yazılmaz.
   "Tarafsız" (`''`) bu şekillerden yalnız rengi bir tarafın rengine eşit, etiketsiz ve düz olanı (`styleParty`) tarafsız
   griye boyar; özel renkli ve desenli olan kalır. Hepsi tek işlem, tek geri al adımı. Seçimde hiç işaret yoksa ret kalktı;
   yalnız metin seçiliyse "Taraf yalnız ikon, ok, çizgi ve alanlara verilebilir" der. Menü notu: "İkonlar tarafa bağlanır;
   ok, çizgi ve alan tarafın rengini alır." Düğmenin alt yazısı şekillerin izlediği tarafı da sayar; hepsi özel renkse
   "Özel renk".
4. Sunucu hata metinleri (inceleme B4): "Renk etiketi bulunamadı" yerine "Lejant satırı bulunamadı / Legend row not found";
   300 tavanı "En fazla 300 lejant satırı olabilir / At most 300 legend rows are allowed" (`server/ops-helpers.js`
   `LEGEND_ROW_404`, `LEGEND_ROW_CAP`; `party:create`, `party:legend`, `palette:*`, `items:bulkUpdate`, taslak yolu).
5. Kriz Masası hesabı (keşif madde 6, yalnız `profiles.js`): "Kriz Masası hesabı ekle" penceresinde ve hesabın
   ayrıntısında "Renk" kutusu yok. Renk eklerken madde 2 kuralıyla verilir; eski hesabın rengi değişmez.

Bilinçli sınırlar (B1):

- 22 tonun hepsi renk körlüğünde birbirinden iyi ayrılmaz (iki boyutlu renk uzayında olanaksız); en yakın çift eski
  listeninkiyle aynıdır ve tonlar öneri sırasında en ayrık olandan başlar. Komitede 22'den çok taraf varsa tonlar tekrar eder.
- Toplu yolda şekle taraf rengi kopyalanır; taraf rengi sonradan değişirse şekil boyanmaz (v37 2.8 ile aynı).
- Kabine (grup) rozet rengi ve taraf penceresindeki "Başka renk…" düğmesi olduğu gibi kaldı. `server/undo.js` içindeki
  "Renk etiketi" türü adı ve `palette:create`'in "Renk etiketi bilgisi eksik", "Yeni renk etiketi", "Renk etiketi sırası"
  metinleri arayüzden ulaşılamadığı için değişmedi.

### Kısım 2, inceleme-2: bağımsız inceleme düzeltmeleri

1. Dünya karosundaki "Ülkeniz" rozeti yalnız delege gözünde çıkar (gerçek delege ya da Kriz Masasının "gözüyle bak"ı).
   Kriz Masasının kayıt noktası önizlemesinde (ham kartların hepsinde `updatedAt` durur) hiçbir karo "Ülkeniz" değildir;
   önizlemede eğilim okları Kriz Masasındaki gibi ham tabandan hesaplanır. Sunum kipi değişmez (herkese açık görünüm).
2. Tarafın rengi 22 tondan biri değilse (taraf penceresindeki "Başka renk…" ya da eski komitenin özel rengi) ton adının
   yerinde "Özel renk" yazar (`panels/party-ui.js toneName`: taraf kartının renk satırı, renk değişikliği ve silme
   bildirimleri). Kullanıcıya hex kodu yazılmaz. Eski gri taraf yine "Gri" adını taşır.

### Kısım 2, T1-T5: tasarım kararları (inceleme-2 soruları)

1. T1, Dünya haber akışı: kasa satırı ("{ülke} kasası artıyor / azalıyor") yalnız BİLİNEN yön dönünce yazar. Yön ilk kez
   öğrenildiğinde (önceki yön yok: `prev['econ.budget']` yok ve sekme henüz bir değişiklik gözlemedi) haber yazılmaz; karo
   yine yönü gösterir. Böylece tarih işlemesinden sonraki ilk "+1 ay" her ülke için satır doldurmaz
   (`world-panel.js worldNewsStep`: `if (dir && d !== dir)`). İstikrar satırı değişmedi.
2. T2, renk ön yüzde sorulmaz:
   - Yeni taraf penceresi (`panels/party-dialog.js`): ton ızgarası ön yüzden kalktı. Renk otomatik önerilir (`nextColor`,
     tek öneri işlevi) ve hazır seçilidir. Değiştirmek isteyen için ilişkilerin altında katlanır "Gelişmiş: renk"
     (`data-field="np.color"`) satırında 22 ton ve "Başka renk…"; özet seçili tonun adını ve "öneri"yi yazar, hex yazmaz.
     Var olan orduya bağlanan girişte satır gizlenir, yerine "Renk {taraf} tarafından gelir." yazar.
   - Taraf kartı (`panels/party-cards.js`): "Renk" satırı ayrıntının altında katlanır "Gelişmiş: renk" (`clr.{kart}`)
     içinde, özetinde ton adı ("Özel renk" ya da ton). Tonlar yalnız açılınca kurulur. Plakaya basmak ve ⋯ menüsündeki
     "Rengi değiştir" kartı bu satır açık getirir; açık/kapalı yalnız bu sekmenin belleği.
   - Toplu ekleme (`panels/party-bulk.js`): renk sütunu ve başlığı kalktı. Her satır `bulkRows` ile otomatik ton alır:
     satırlar arası çakışmasız, var olan taraflara uzak (aynı `leastUsed` kuralı). Rozet satırın tonunu gösterir.
   - Kabine (`panels/profiles.js`): yeni kabinenin rozet rengi sorulmaz; `shared/party.js nextGroupColor` (içinde
     `nextColor`, var olan kabinelerin renkleri de sayılır) verir, art arda eklenen kabineler ayrı ton alır. Toplu ekleme
     yolunda açılan kabineler de aynı işlevle ve döngüde birbirini sayarak renk alır. Kabine kartının üstünde yalnız
     rozet noktası durur; renk kutusu katlanır "Gelişmiş: renk" (`grp.color.{kabine}`) içinde.
   - Veri değişmedi: `color` alanları ve eski kayıtlar bayt bayt aynı; sunucu yolu aynı.
   - Bu madde Kısım 2, B1 "Bilinçli sınırlar"daki "kabine rozet rengi ve 'Başka renk…' olduğu gibi kaldı" maddesini günceller:
     ikisi de artık yalnız "Gelişmiş" içinde.
3. T3, çoklu seçim "Taraf" menüsü: sıra çiplerle aynı. Not satırından sonra "Tarafsız", ardından `orderParties`
   (`icons.js`; son seçilen en çok 3 taraf, en yenisi önce, sonra öteki ordulu taraflar kendi sırasıyla). Onaylanan
   toplu seçim (sunucu kabul etti) aynı `zorby.recentParties` listesine `rememberRecentParty` ile yazılır; "Tarafsız"
   yazılmaz.
4. T4: yukarıdaki "Bilinçli sınırlar" maddesine "Kısım 2'de kaldırıldı" notu eklendi.
5. T5, `partyChips` (`icons.js`): seçim artık `onPick`'ten önce yazılmaz. `onPick` `false` döner ya da `false`'a çözülen
   (veya reddedilen) bir söz dönerse seçim onaylanmamıştır ve "son seçilen"e yazılmaz; aksi halde yazılır (eşzamanlı
   dönüşte hemen, sözde çözülünce). Sağ panelde ikonun Taraf satırı komutanlık penceresinde vazgeçilince ya da işlem
   reddedilince (`guard` `undefined`) çipi geri alır ve `false` döner; ülke ve il satırı `sendCountryStyle` `false`
   dönünce aynısını yapar.

Bilinçli sınırlar (T):

- Kasa haberinin ilk yönü sessizdir: sekme açıldıktan sonraki ilk kasa değişikliği yalnız karodaki yönü yazar, haber
  olmaz. Sonraki dönüş haber olur.
- Taraf kartında plaka hâlâ "Rengi değiştir" kısayoludur; yalnız "Gelişmiş: renk" satırını açar, kendisi renk seçmez.
- `.pb-table .swatch-input` CSS kuralı kullanılmıyor ama eski bir testin (G-14) beklediği kaynak satırı olduğu için kaldı.
