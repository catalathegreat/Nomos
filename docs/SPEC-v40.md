# SPEC-v40: site ayakta kalsın, yanlış çalışanlar düzelsin

Tarih: 16 Aralık 2026. Kurgusal oyun modu, zararsız: Zorby Map bir MUN kriz komitesi için kurgusal harita oyunudur. Bütün sayılar ve
katsayılar oyun verisidir. Dayanak: `docs/denetim/genel-2026-12-16/README.md` (Paket 0 ve Paket 1). Kodlar oradaki maddelerdir; yeniden
üretim adımları aynı klasördeki raporlardadır. Paket 2, 3 ve 4 bu şartnamenin dışındadır.

## Ortak kurallar

- Eski kayıtlar olduğu gibi açılır; açılışta hiçbir kart ya da ayar yeniden yazılmaz. Yeni alanlar isteğe bağlıdır ve yalnız doluyken yazılır.
- Yeni npm bağımlılığı, ağ isteği ve yeni doldurulacak kutu yok. Ekran metni TR ve EN; "tur", "round", "faction" geçmez; renk sorulmaz.
- Her işlem tek Ctrl+Z ile döner. Delegenin göremediği hiçbir şey yeni bir alandan sızmaz.
- Taraf başına kişi, bağlantı ya da öğe sınırı eklenmez. Delege emir ya da istek gönderemez.
- Her madde için önce bugünkü yanlış sonucu gösteren test yazılır, sonra düzeltilir.

## 1. Site ayakta kalsın (Paket 0, bitti)

1.1 engine.io 6.6.13, ws 8.23.2; ayrıca http sunucusunda yükseltme soketine hata yakalayıcı. 1.2 Sunucu ayrı süreçte; çökerse aynı portta ve
aynı tünelin arkasında yeniden açılır (`tools/site-bekcisi.mjs`, `tools/site-sureci.mjs`). 1.3 Site açıkken uyku engeli (`tools/uyanik.mjs`).

## 2. Ekonomi (A1)

Katsayılar `LINKS` tablosunda kalır; yeni bağ B41'den devam eder, her yeni bağın "Neden?" cümlesi ve README satırı olur. Çapa ilkesi (SPEC-v39
4.2) sürer: hiçbir değer değişmemişse hiçbir yeni bağ bir şey oynatmaz. Kararlılık testleri (SPEC-v39 4.9) geçmeye devam eder.
Verilen katsayılar başlangıçtır; ölçüt tabloyu tutturmaktır.

| Kod | Kural | Ölçüt (hazır profiller, orta büyüklük) |
| --- | --- | --- |
| E-01 | İhracat kaybı da ithalat kaybı da büyümeyi düşürür (B40 fark yerine iki ayrı pay); ithalat kaybı fiyatları artırır; büyük ithalat kaybı kıtlık riskine yarım ağırlıkla girer | Üç profilde de ithalat 0, ihracat 0 ve ikisi 0: büyüme düşer, işsizlik artar, enflasyon (ithalatta) artar. Gerçekçi abluka (liman Yok, ihracat ve ithalat yarı): orta ülkede büyüme en az 1 puan düşer, enflasyon en az 2 puan artar, 12 ay içinde net kötüleşir |
| E-02 | Ani nüfus değişimi GSYİH'yi, iş gücünü ve vergi gelirini aynı yönde oynatır; gider daha yavaş izler | Nüfus -%50, -%20, -%5: aylık net ve istikrar şoksuz hâlden iyi olmaz. Nüfus +%10: gelir de artar |
| E-03 | GSYİH tavanı fiyattan arınmış büyümeye uygulanır | Enflasyon %250 ve %400'de gerçek GSYİH ekrandaki büyümeyle aynı yönde ve oranda |
| E-04 | Ekonomisi açık ülkede rakip ve gözlemci, delegasyonla aynı faiz ve borç toplamlarını okur (toplamlar sunucudan; kalem ve defter ayrıntısı eklenmez). Ekonomi ya da defter gizliyse hiçbir yeni sayı gitmez | Aynı an, üç girişte aynı satırlar |
| E-05 | Eksi kasa borç toplamına girer ve ülkenin faizini işletir; eksi kasa 6 aylık geliri aşınca "Borcunu ödeyemiyor" uyarısı ve `cash` bandında bir basamak daha | 60 Mr $ vadesi gelip ödenemeyince borç / GSYİH düşmez; çok eksi kasada durum ay ay kötüleşir, 24 ayda sabit kalmaz |
| E-06 | Gümrük fiyatı artırır, ihracatı azaltır. Politika faizi iç borca yıllara yayılarak geçer (yılda yaklaşık dörtte bir). Çapanın altına inen reel faiz enflasyonu daha sert iter. Taban gider çapasına göre kesilirse sosyal hizmetler, eğitim ve büyüme düşer (yeni isteğe bağlı çapa; eski kartta yoksa bağ çalışmaz) | Faiz 0, gümrük 100, gider yarı: her biri kasaya yarar ama 12 ay içinde en az bir belirgin bedeli olur. Üçü birden kırılgan ülkeyi 6 ayda "Yüksek" istikrara çıkaramaz. Faiz +20 puan kırılgan ülkede neti bir anda -%155'e indirmez |
| E-08 | Kur enflasyonu izler: her ay başında, parayı kullanan ve ekonomisi bağlı ülkelerin GSYİH ağırlıklı enflasyonu ile doların enflasyonu (ABD kartı bağlıysa onunki, değilse %2) arasındaki fark kadar `perUsd` kayar. `ref` de aynı oranda kayar, yani bu kayma şok sayılmaz. USD hep 1'dir. Kimsenin kullanmadığı ve bağlı ülkesi olmayan para oynamaz. Kriz Masası kuru her zaman elle değiştirebilir. Kur tahtası nedeni söyler. Kurulumda yüksek enflasyon seçilince faiz de ona göre doğar | Kırılgan ülke %25, %60, %150 enflasyon: 24 ve 60 ayda dolar kişi başı, gerçek kişi başı büyümeden en çok yılda %2 ayrılır. Yüksek enflasyonlu ülke istikrarda düşük enflasyonludan iyi olmaz. Dövizli borcun yerel karşılığı kurla artar |
| E-10 | Kalemsiz ana borcun yıllık payı yenilenir; ekranda "bu yıl yenilenecek" yazar, kasadan düşmez. Açık veren ülkenin borcu E-05 ile artar | Metin ve "Neden?" satırı |
| D-04 | Anapara ve faiz ayrı satır; "bu yıl ödenecek" yalnız anapara, kalem olsa da olmasa da aynı tanım | İlk kalem sayıyı yalnız o kalemin bu yılki vadesi kadar oynatır |
| E-18 | İşsiz iş gücünü aşamaz; Excel ve sunucu girişi alan sınırlarına uyar (sınır dışı değer alınmaz, ön izlemede söylenir) | İşsizlik %100'ü geçmez; 500 saat reddedilir |

Zaman: "30 kez +1 gün = bir kez +1 ay" ve "24 kez +1 ay = bir kez +24 ay" kart, defter toplamı ve kur için korunur. Uzun atlayışta
kur aylar içinde kayar, o ayın faizi ve vadesi o ayın kuruyla işlenir. Defterde bir atlayış yine tek kasa satırıdır. Kur kayması tarih
işleminin parçasıdır, aynı Ctrl+Z ile döner.

## 3. Savaş (A2)

- U1: Hava savunması roket ve füzeyi önler; hem çatışma motorunda hem uzaktan vuruşta, kamikaze için yazılmış doyma hesabıyla. Rapor "atılan,
  önlenen, isabet eden" satırını yazar. Top mermisi önlenmez. Denge ayarlarına tek kaydırıcı: "Füze ve roket önleme" (0 kapalı, hazır değer 1).
  Ölçüt: 60 roket ya da balistik füzeye karşı 40 hava savunma ve 3 radar kaybı belirgin azaltır ama sıfırlamaz; az savunma doyar; savunmasız
  hedefte sonuç bugünküyle aynı tohumda aynı kalır. Dünyada hangi sistemin neyi önlediğine dair yeni gerçek veri eklenmez.
- U10: Aynı saldırı tek ikonla ya da 12 ikonla yapılsa da sivil kayıp yaklaşık aynıdır (hedef başına toplanır). "Sivil kayıpta ateş gücü
  payı" yeni komitede 1 doğar; eski komitenin ayarı değişmez.
- D-03: Bilançonun özet satırı araç kaybını da söyler; baştan sona sıfır olan sütun gizlenir.

## 4. Ülke, zaman, kayıt (A3)

- BR-01: `gov:update` alan düzeyinde yazım kabul eder: `set: { 'econ.inflation': 21, ... }` (`null` siler). Sunucu yalnız bu alanları değiştirir,
  sınır ve gizlilik kuralları aynıdır. Arayüz tek alanlık her yazımı bu biçimde gönderir; bağlantı kopukken yazılanlar da alan düzeyinde
  karşılaştırılır. Eski `patch` biçimi çalışır. Ölçüt: iki masa aynı ülkeye aynı anda (biri +1 ay ya da kredi) yazınca ikisi de kalır.
- BR-02: İleri atlayış bir yıldan uzunsa onay ister ve kaç ülkenin kaç yıl işleneceğini söyler. Tarih, işlenmiş günün gerisine yazılınca
  pencere iki yol sunar: "Son ilerlemeyi geri al" (mümkünse) ve "Bugünkü hâlleriyle buradan devam et" (kartların `settledThrough` günü yeni
  tarihe çekilir, kasa değişmez). İkinci yol kaçırılırsa ülke penceresinde görünür tek satır ve düğme kalır; "kendiliğinden güncellenir"
  cümlesi o sırada yazmaz. Eski istemcinin düz tarih yazımı bugünkü gibi çalışır.
- BR-03: Otomatik yedekten dönünce oyun tarihi, gün saati ve hava da o günün olur. Eski yedekte `session.settings` içinden okunur. Onay metni
  iki dilde düzelir.
- BR-04: Tarihsiz şablonda kur şoku kapanır (bugünkü kur denge sayılır), borç vadeleri boşalır; şablon penceresi tek satırla söyler.
- BR-05: Yeni kayıt noktası ve yedek boş kur tablosunu da yazar; dönünce tablo boşalır. Alanı hiç olmayan eski kayıtta bugünkü kur kalır.
- BR-09: Her tarih ilerletme ayrı geri al adımıdır. Kutuya yazarken oluşan ara değerler yine tek adımdır.
- B-01: Haritada gizli ülke (birleşen ya da elle gizlenen) Dünya listesinde, sıralamalarda ve aylık işlemede yoktur; kartı silinmez. Geri gelince
  kartı döner, arada geçen aylar işlenmez. Birleştirme penceresinde açık gelen tek kutu: "Ülke durumu da katılsın". İki tarafta da kart varsa
  nüfus ve kişi sayıları, GSYİH, kasa, borç, ihracat, ithalat, taban gelir ve gider toplanır (para birimi farklıysa kurla çevrilir, kur yoksa para
  katılmaz ve pencere söyler), borç kalemleri ve tesislerin sahipliği geçer; oranlar kalan ülkeninki kalır. Bağlı ekonomide çapa yeniden kurulur,
  birleşme şok sayılmaz. Kalan ülkenin kartı yoksa yalnız tesisler geçer. Tek Ctrl+Z hepsini geri alır. Bölme ve il aktarma Paket 2'dedir.

## 5. Ekran ve sızıntı (A4)

- D-08: Delegede okunmamış bülten varken bültenler Dünya listesinin üstünde durur; okununca eski sıra döner (okurken yer değiştirmez). Komiteye
  sonradan giren delege, hiç açmadığı bültenleri okunmamış görür; aynı tarayıcıda okuduğu yeniden okunmamış olmaz.
- D-01: "Kapat" yerine "Bağlı ekonomiyi kapat", "Diğer işlemler" menüsünde ve onaylı. Pencerede tek "Kapat" kalır.
- D-02: Ülke penceresi açıkken Ctrl+Z ve Ctrl+Y (Mac'te Cmd) çalışır; bir yazı kutusunun içinde yazarken kutunun kendi geri alması kalır. "Ctrl+Z geri alır"
  yazan öteki pencerelerde de aynı.
- D-05: Ülke panelinde görünürlük kutusu yalnız haritadaki görünümü anlatır; ülke durumunun kime açık olduğu ayrı ve doğru yazar.
- S-1, S-3: Kur tablosundaki bir satır (kur ve kurgusal para) izleyiciye yalnız şu durumda gider: gördüğü bir kartın parası ya da gördüğü
  bir borç kalemi onu kullanıyorsa, ya da kimsenin gizli yerde kullanmadığı, masanın elle eklediği bir paraysa. Gizli devlet ya da gizli
  borç açılınca satır aynı yamada gelir. Ülke durumunun bugünkü gizlilik kuralları değişmez.
- S-2: Gizli geniş işlemden sonra delegenin gördüğü içerik aynıysa hiçbir ileti gitmez (`rev` karşılaştırmaya girmez, yamalardan sonra da doğru).

## 6. Kabul

Her kolun testleri `test/v40-*.test.js`. Birleşince tam `npm test`, üç tarayıcıda duman ve elle deneme. README ilgili yerleri günceller.
