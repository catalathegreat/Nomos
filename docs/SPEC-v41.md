# SPEC-v41: savaş, toprak, siyaset ve ekonomi birbirine bağlı

Tarih: 16 Aralık 2026. Kurgusal oyun modu, zararsız: Zorby Map bir MUN kriz komitesi için kurgusal harita oyunudur. Bütün sayılar ve
katsayılar oyun verisidir. Kaynak istek (v39): "Bütün veriler birbirini etkileyecek düzeyde olsun. Değişimler birbirlerini otomatik etkilesin."
Dayanak: `docs/denetim/genel-2026-12-16/README.md` Paket 2 (E-07, E-09, E-11/D-06/U3, E-12, BR-10, B-04, U4, U5, U6). Motor temeli:
`docs/SPEC-v39.md` 4-5 ve `docs/SPEC-v40.md` 2.

## 0. Ortak kurallar

- Eski kayıt olduğu gibi açılır, açılışta hiçbir şey yazılmaz ve hiçbir sayı sıçramaz. Yeni alanlar isteğe bağlı, yalnız doluyken yazılır.
- Yeni bağlar yalnız bağlı ekonomisi açık kartta çalışır (stok değişimi, yani ölen ya da göçen kişi, her kartta yazılır).
- Kriz Masasından yeni sayı istenmez. Uygulama hesaplar, masa en fazla bir kutuyu kapatır ya da bir düğmeye basar. Ülke ekranı oyun gibi kalır.
- Her işlem tek Ctrl+Z ile döner; tarih ilerlemesinde olanlar tarih adımının parçasıdır. "30 kez +1 gün = +1 ay", "24 kez +1 ay = +24 ay" korunur.
- Delege hiçbir şeyi değiştiremez, istek ya da emir gönderemez. Göremediği birlik, taraf, ülke ya da ilişki yeni alandan, bildirimden veya "Neden?"
  satırından okunmaz. Kendi delegasyonu toplamı görür (gizli tesis kuralının aynısı: SPEC-v36 3), adını ve yerini görmez.
- Renk sorulmaz, taraf başına sınır eklenmez, yeni npm bağımlılığı ve ağ isteği yoktur. Metinler TR ve EN; "tur", "round", "faction" geçmez.
- Her yeni bağın tavanı, "Neden?" cümlesi, README satırı ve testi vardır. SPEC-v39 4.9 kararlılık testleri geçer. Kat sayılar başlangıçtır;
  ölçüt tablosunu tutturmak esastır.
- Tek ana düğme: denge ayarlarında "Savaşın ülkelere etkisi" (`economyImpact`, 0 kapalı, 1 hazır, en çok 2). Bölüm 2, 3 ve 5.4'ün paylarını
  çarpar; 0 iken bunların hiçbiri karta yazmaz ve hesaba girmez. Alacaklı ülkeli borç bu ayara bağlı değildir: ana para ve faiz iki kasada her
  zaman birlikte oynar.

## 1. Bu taraf hangi ülke?

`shared/party-country.js` `countryOfParty(state, factionId)`:
1. Tarafta elle seçim varsa o (`faction.country`: ülke kodu ya da devlet öğesi; `'-'` "Ülkesi yok", örneğin milis).
2. Yoksa kendiliğinden: girişlerinden en az biri tam bir ülkenin delegasyonundaysa o ülke; o da yoksa taraf adı bir ülke kartının adıyla (TR ya da
   EN, harf katlama) birebir aynıysa o ülke. Birden çok aday varsa ya da kart yoksa boş.

Birden çok taraf aynı ülkeye bağlanabilir. Taraf penceresinde tek satır: "Ülkesi: Türkiye (kendiliğinden)" ve değiştir. Delege bu bağı görmez.

## 2. Savaş ülkeye işler

2.1 `battle:apply` aynı işlemde (kutu: "Sonuçlar ülkelere işlensin", açık gelir; `impact: false` ile kapanır):
- Asker kaybı, tarafın ülkesinden düşer: nüfus ve iş gücü (ölenler; yaralı ve esir ayrı). Sivil kayıp, yerleşimin bulunduğu ülkeden düşer
  (bugünkü harita: el değiştiren il ve taşınan sınır dahil), taraftan değil.
- Savaş yorgunluğu: `card.shocks.war = { v, at }`. `v`, 100 bin kişi başına ağırlıklı kayıptır (asker 1, sivil 3); yeni kayıp eklenmeden önce
  eski değer söndürülür. Yarı ömür 180 oyun günü; tarih yoksa sönmez. Gösterilen değer 0-100: `min(100, 30 × log10(1 + v / 3))` (ayarlanabilir).
- Yorgunluk büyümeyi ve yatırımcı güvenini düşürür, fiyatları az artırır, istikrar kuralına (R1) bant olarak girer. Kazanan taraf daha az yorulur.
  Enflasyon bandı yorgunluğun fiyat payını okumaz: aynı kayıp istikrarda iki kez sayılmaz.
2.2 Uzaktan vuruş ve cephe savaşı da aynı yoldan. Rapor, uygulamadan önce "Ülkelere etkisi" bölümünde ne olacağını kısaca yazar.
2.3 Ülke penceresinde Durum ekranında tek satır ya da kadran: "Savaş yorgunluğu 31, sönüyor". Yorgunluk 0 ise görünmez. Herkese açık kısım:
    etkin değerler; yorgunluğun kendisini ekonomisi açık ülkede herkes, nedenlerini delegasyon görür.

| Senaryo (30 milyonluk orta ülke) | Beklenen |
| --- | --- |
| 50 asker kaybı | Görünür hiçbir derece ve 0,1 puandan büyük hiçbir oran değişmez |
| 5.000 asker kaybı | Yorgunluk 15-35, büyüme 0,3-1 puan düşer, istikrar tek başına düşmez |
| 30.000 asker ve 3.000 sivil | Yorgunluk 45'ten çok, büyüme en az 1,5 puan düşer, istikrar 2 ay içinde en az bir basamak iner |
| Aynı kayıp tek çatışmada ya da 10 çatışmada (aynı gün) | Aynı sonuç (yuvarlama payıyla) |
| 24 ay barış | Yorgunluk 10'un altına iner, dereceler geri gelir |

## 3. Ordu ülkeye mal olur

3.1 Ülkenin tarafındaki haritadaki birliklerden asker eşdeğeri hesaplanır (`shared/army.js`: tür grubuna göre sabit ağırlık tablosu; raporlardaki kişi
sayımıyla çelişmez). Taban gider açılıştaki orduyu içerir: model açılırken `anc.army` yazılır. v41 öncesi kartta çapa ilk tarih ilerlemesinde yazılır,
yani ekranda sıçrama olmaz. Sonraki fark aylık gidere girer: asker eşdeğeri başına yıllık gider, kişi başı GSYİH'nin katıdır (başlangıç 2,5). Kaybedilen
birlik gideri azaltır. Aylık net dökümünde "Ordu" satırı (`parts.army`).
3.2 Çapanın üstünde askere alınan kişi iş gücünden çekilir (büyüme ve işsizlik bağlarıyla).
3.3 Takviye: birlik panelinde "Takviye et" düğmesi ve hazır büyüklükler (+%25, +%50, ilk kuruluş sayısı biliniyorsa "Eksikleri tamamla"). Ülkesi
varsa bedel kasadan düşer (defter satırı), kişi iş gücünden. Önizleme bedeli yazar; kasa yetmezse uyarır, engellemez. Çoklu seçimde de çalışır.
Sayıyı elle yazmak bedelsiz kalır. Ülkesi olmayan taraf bedelsiz takviye alır.
Ölçüt: 2 milyon asker eşdeğeri eklenen 80 milyonluk ülkede aylık net belirgin bozulur, büyüme düşer; 10 bin askerde fark küçüktür.

## 4. Toprak, işgal ve abluka

4.1 Pay: toprak aktarma, il aktarma ve bölmede "Ülke durumu da paylaşılsın" kutusu açık gelir. Pay haritadan hesaplanır: aktarılan alandaki
yerleşim nüfusunun ülkedekine oranı ile alan oranının karışımı (0,75 / 0,25; yerleşim yoksa alan). Pencere sonucu söyler ("Nüfusun %7'si, 2 tesis")
ve tek kaydırıcıyla değişir. Nüfus ve kişi sayıları, GSYİH, kasa, borç, ticaret, taban gelir ve gider paylaşılır; para birimi farklıysa kurla çevrilir,
kur yoksa para paylaşılmaz ve pencere söyler. Bağlı ekonomide iki tarafta da çapa kayar, toprak değişimi ayrıca şok sayılmaz. Alandaki tesislerin
sahibi değişir. Alan ülkenin kartı yoksa yalnız veren azalır ve tesisler geçer.
4.2 Bölmede yeni devlet payıyla birlikte kendi kartıyla doğar: dereceler, oranlar, para birimi ve bağlı ekonomi eskisinden gelir. Delegasyonu boştur.
4.3 Taslak (yayın bekleyen) işlemde durum yayınla birlikte değişir; delege önceden hiçbir şey okuyamaz (`govInto` yolu, SPEC-v40 B-01). Geri al tek adım.
4.4 Toprak kaybeden ülkede kaybın büyüklüğüne göre istikrar şoku (`shocks.crisis`, yarı ömür 180 gün). Barışçı devir kutusu yok: masa bedeli
"Ülke durumu" kutusundan ayrı tek işaretle kapatabilir ("Halkı sarssın", savaşla ilgiliyse açık gelir; karar uygulayana ait, gerekçesi raporda).
4.5 İşgal ve abluka kendiliğinden hesaplanır, karta ya da ikona yazılmaz: düşman (taraf ilişkisi Düşman) kara birliği tesise 15 km'den yakın ve
oradaki dost birlikten güçlüyse "İşgal altında": gelir ve etki 0. Düşman gemileri limana 100 km'den yakın ve dost gemilerden güçlüyse "Abluka altında":
gelir dörtte bir, liman erişimi etkisi 0, ülkede liman erişimi geçici 2 basamak düşük sayılır; ithalat da ihracat gibi liman erişimine bağlanır. Birlik
gidince kendiliğinden biter. Tesis panelinde "Çevredeki birlikler etkilesin" işareti (açık) tek tesis için kapatılabilir.
4.6 Gizlilik: yalnız tesisin sahibinin delegasyonunun gördüğü birlikler kendiliğinden sayılır. Göremediği düşman birliği varsa hesaba girmez, masaya
öneri çıkar ("Gizli bir birlik petrol sahasını tutuyor: İşgal edildi say"). Başka izleyici tesisi görüp birliği görmüyorsa kendi kopyasında tesis eski
hâliyle durur. Sahibi ya da sahibinin delegasyonu yoksa masa görür, sayılır.
4.7 Abluka ikonu ülkeye bağlanınca hazır etkisi gelir (yeni tür "Abluka": liman erişimi -2).

## 5. Vergi, harcama, siyaset ve ülkeler arası bağ

5.1 İki yeni kaldıraç, yalnız Kriz Masasında: "Vergi" ve "Kamu harcaması" (`card.policy.tax`, `card.policy.spend`, -2..+2; "Çok düşük ... Çok
yüksek", 0 yazılmaz). Vergi: gelir, büyüme, yatırımcı güveni, istikrar. Harcama: gider, sosyal hizmetler, eğitim, büyüme, enflasyon.
Her yönün hem kazancı hem bedeli vardır; ikisini birden oynatıp bedelsiz kazanmak mümkün değildir (orta ve kırılgan ülkede 24 ay).
5.2 Tek ama çok büyük şok (E-09): %30 üstü değer kaybı, tek alanda en az üç basamaklık enerji kaybı ya da salgın riskinin "Çok yüksek"e çıkması orta ve zengin
ülkede de istikrarı bir basamak indirir. Salgın büyümeyi düşürür.
5.3 Siyaset: partiye destek oranı (tek kaydırıcı) ve "Hükümette" işareti. Hükümet desteği (hükümet partilerinin toplamı; hiç oran yoksa bağ yok)
istikrara ve devlet denetimine küçük pay verir. "Seçim" ve "Hükümet düştü" düğmeleri (Kriz Masası): yeni hükümeti seçtirir, olay satırı yazar,
geçici sarsıntı (`shocks.crisis`) başlatır. Siyaset sayfası destek çubuğu ve kartlarla oyun gibi görünür; kabine için hazır görev düğmeleri ve
boş koltuk görünümü. Eski kayıttaki parti ve kabine satırları kaybolmaz.
5.4 Ülkeler arası bağlar, komite geneli `settings.ties: [{ a, b, kind: 'sanction' | 'trade', at? }]` (yön: a uygular; trade iki yönlü):
- Yaptırım: hedefin ticareti, uygulayanın ekonomik büyüklüğüyle orantılı azalır (bir ülke en çok %25, hepsi en çok %60); uygulayan da küçük pay kaybeder.
- Ticaret anlaşması: iki tarafın ticareti birbirinin büyüklüğüyle orantılı artar (en çok %15).
- Düğmeler Dünya listesindeki ülkede ve ülke penceresinde: "Yaptırım uygula", "Ticaret anlaşması". Taraflar Düşman olunca masaya tek dokunuşluk
  öneri: "Türkiye ile Suriye arasında ticareti kes" (U6). Bağ, iki ülkeyi de gören izleyiciye görünür.
- Alacaklı ülke: borç kaleminde alacaklı, komitedeki bir ülke seçilebilir (`loan.lender`). Para iki kasada birden oynar, faiz ve anapara alacaklıya
  gelir olur. Alacaklının kartı yoksa bugünkü gibi. Borçlu ile alacaklı birleşince aralarındaki
  borç kapanır; alacaklı devlet silinirse kalem alacaklısız kalır. Çift sayım olmaz: iki kasanın toplamı (kur farkı hariç) değişmez. `economyImpact` bu
  payı ölçeklemez: yalnız savaş, ordu, takviye, yaptırım, anlaşma ve göç ona bağlıdır.
- Dış ilişki puanı iki yönlü yazılır: A'da B puanı değişince B'nin kartında A puanı da aynı olur (B, A'yı görmeyen bir izleyiciye açıksa A'nın adı
  gitmez). Yeni ilişki satırı yalnız iki kart da varsa doğar.
- Mülteci: istikrarı "Yok" olan ya da yorgunluğu 60'ı aşan ülkeden her ay başında nüfusun küçük bir payı (en çok %0,5) komşu ülkelere geçer; komşuda
  gider ve sosyal hizmet yükü olur. Komşuluk gömülü sınır verisinden üretilen küçük bir tablodan (`shared/neighbours.js`, araçla üretilir). Kartı
  olmayan komşuya giden kişi ve komşunun nüfusunun binde 5'ini aşan pay "yurt dışına" düşer. Toplam nüfus korunur.

## 6. Aşamalar

1. Çekirdek (tek kol): bölüm 1, motor bağları, ortak girdi yolu, alanların normalize ve gizlilik kuralları, `economyImpact`, tarih işlemesi. Arayüzsüz.
2. Üç paralel kol: S (bölüm 2, 3 sunucu ve ekran), T (bölüm 4), D (bölüm 5 ekranları ve sunucu işlemleri).
3. Her kola bağımsız sınama, birleştirme, birleşik sınama, tam `npm test`, üç tarayıcıda duman.

Ortak sözleşme (çekirdek yazar, kollar kullanır):

| Ad | İçerik |
| --- | --- |
| `shared/party-country.js` | `countryOfParty`, `partiesOfCountry` |
| `shared/army.js` | `armyOf(state, owner)`, birlik satırı ağırlığı, asker ve sivil kayıptan yorgunluk yükü |
| `shared/world-inputs.js` | Durumdan sahip başına motor girdisi: tesis etkileri ve netleri (işgal dahil), ordu, bağlar. Sunucu ve masa istemcisi aynı yoldan |
| `card.shocks` | `{ war?: { v, at? }, crisis?: { v, at? } }`; `addShock(card, kind, v, date)`, `shockNow(card, kind, date)` |
| `card.policy` | `{ tax?, spend? }` |
| `parties[].support`, `.gov` | 0-100 sayı; `true` |
| `settings.ties` | 5.4 |
| Bağ kimlikleri | B51'den devam eder; hepsi çekirdekte tanımlanır |
