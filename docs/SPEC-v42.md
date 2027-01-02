# SPEC-v42: daha az yazı, daha az tıklama (hızlı ülke kurulumu, hazır olaylar, katalog)

Tarih: 16 Aralık 2026. Kurgusal oyun modu, zararsız: Zorby Map bir MUN kriz komitesi için kurgusal harita oyunudur. Bütün sayılar ve
katsayılar oyun verisidir. Dayanak: `docs/denetim/genel-2026-12-16/README.md` Paket 3 (E-17, D-14, D-07, E-14, E-15, B-06, D-11, D-12,
D-13, D-15). E-13 (gerçek ülkelerin resmi verileri) bu işte YOK: sahibinin kararını bekliyor. Bu yüzden hiçbir yerde gerçek bir ülkeye göre
büyüklük ya da tip önerilmez; seçim masanındır, hazır değer her ülkede aynıdır. Motor temeli: `docs/SPEC-v39.md` 4-5, `docs/SPEC-v41.md`.

## 0. Ortak kurallar

- Eski kayıt olduğu gibi açılır, açılışta hiçbir şey yazılmaz, hiçbir sayı sıçramaz. Yeni alanlar isteğe bağlı, yalnız doluyken yazılır.
- Masadan yazı ve sayı istenmez: seçer, basar. Ekranlar oyun gibi: kart, simge, derece. Form ya da tablo görünümü yok. Önemli iş üç
  dokunuşta biter. Telefonda (375 px) de rahat kullanılır.
- Her işlem tek Ctrl+Z ile döner. "30 kez +1 gün = +1 ay" ve "24 kez +1 ay = +24 ay" korunur.
- Delege hiçbir şeyi değiştiremez, istek ya da emir gönderemez. Göremediği birlik, taraf, ülke ya da hazırlık yeni bir alandan, bildirimden
  veya "Neden?" satırından okunmaz.
- Renk sorulmaz, yalnız taraf. Taraf başına kişi, bağlantı ya da öğe sınırı eklenmez. Yeni npm bağımlılığı ve ağ isteği yok. Metinler TR ve
  EN; "tur", "round", "faction" görünen metinde geçmez. Düz tırnak, uzun çizgi yok.
- Yeni davranışın testi ve README satırı vardır.

## 1. Kol O: hazır olaylar (E-15, B-06)

1.1 Kayıt: komite geneli `settings.crises: [{ id, kind, size: 1|2|3, targets: [sahip...], at? }]` (`shared/crises.js`, saf). Tavan 60 (veri
tavanı). `targets` boş ise bütün ülkeler. Yalnız Kriz Masasına gider (`settings.ties` süzmesi gibi); delege ve gözlemci listeyi almaz.
1.2 Etki karta yazılmaz, hesaplanır: motor olayın yaşına göre sönen bir pay okur (SPEC-v41 `shocks` gibi; tarih yoksa sönmez). Sönen olay
(payı %5'in altı) tarih ilerlerken listeden düşer. Anlık olaylar (aşağıda "bir kez") başladığı anda karta, kasaya ya da kura işlenir ve listede
durmaz. Yeni bağlar yalnız bağlı ekonomisi açık kartta çalışır; `economyImpact` bu payı ölçeklemez (savaş değil).
1.3 Türler (katsayılar başlangıç; ölçüt 1.4 esastır):

| Tür | Kime | Etki | Süre |
| --- | --- | --- | --- |
| Petrol şoku (`oil`) | Hepsi ya da seçilenler | Alıcı: fiyat artar, büyüme düşer, ithalat pahalanır. Üretici (petrol ve gaz tesisleri ile enerji üretimi derecesinden hesaplanır): ihracat, gelir ve büyüme artar. Tek formül, işaret ülkeden gelir | yarı ömür 180 gün |
| Gıda krizi (`food`) | Hepsi ya da seçilenler | Tarımı zayıf ülkede fiyat artar, kıtlık riski ve yetersiz beslenme yükselir, istikrar sarsılır; tarımı güçlü ülkede ihracat artar | 180 |
| Salgın (`epidemic`) | Seçilenler ya da hepsi | Salgın riski yükselir, büyüme düşer, sağlık gideri artar; sağlık dereceleri ve karantina hafifletir | 120 |
| Küresel durgunluk (`recession`) | Hepsi | İhracat, büyüme ve yatırımcı güveni düşer, işsizlik artar; dışa açık ülke daha çok etkilenir | 270 |
| Büyük grev (`strike`) | Seçilen | Üretim ve büyüme düşer, istikrar sarsılır | 45 |
| Ticaret yolu kapandı (`route`) | Seçilenler | Liman erişimi 1-3 basamak düşer, ithalat ve ihracat azalır | 90 |
| Doğal afet (`disaster`) | Seçilen | Bir kez: kasadan GSYİH'nin küçük payı; sönen: büyüme düşer, kara ulaşımı ve konut geriler | 120 |
| Darbe girişimi (`coup`) | Seçilen | Bir kez: siyasi sarsıntı (`shocks.crisis`, yeni kaynak adı); devlet denetimi geçici düşer | sarsıntının kendi süresi |
| Para krizi (`currency`) | Seçilen | Bir kez: ülkenin parasında değer kaybı (`fx:shock` yolu). Aynı parayı kullanan ülkeler önizlemede yazılır | kur sistemi |
| Göç dalgası (`exodus`) | Seçilen kaynak | Bir kez: nüfusun %0,5 / %1 / %2'si komşulara geçer (SPEC-v41 mülteci yolu; toplam nüfus korunur, sığmayan yurt dışına) | kalıcı yük |
| Dış yardım (`aid`) | Seçilen | Bir kez: kasaya GSYİH'nin %0,5 / %1,5 / %3'ü, defter satırı | anlık |
| Bereketli yıl (`boom`) | Seçilen ya da hepsi | Büyüme ve yatırımcı güveni artar, fiyat biraz düşer | 270 |

1.4 Ölçütler (30 milyonluk orta ülke, 0 yazılmış başka etki yok): hafif olay tek başına istikrar derecesini düşürmez; ağır petrol şoku enflasyonu 3-10
puan artırır, büyümeyi 1-4 puan düşürür; ağır salgın büyümeyi en az 2 puan düşürür; aynı olay iki kez başlatılırsa etki tavana takılır
(SPEC-v39 4.9 kararlılık testleri geçer); bütün olaylar bir yıl sonra belirgin sönmüştür ve 24 ayda dereceler geri gelir; petrol şokunda
üretici ile alıcının aylık neti ters yönde değişir. Hiçbir ölçüt tabloyu kendi sönümünden uzun yaşayan gizli bir taban kaymasına çevirmez.
1.5 İşlemler: `gov:crisis { start: [{ kind, size, targets }] }` (en çok 5 olay, hepsi tek geri al), `gov:crisis { end: id }`. Doğrulama tam, kısmi
yazım yok. Kartsız ülke atlanır; hiçbir hedefin kartı yoksa açık hata.
1.6 Ekran: Gelişmeler > Dünya bölümünde masaya "Olay başlat" düğmesi ve süren olayların küçük kartları (simge, ad, ağırlık, kalan etki çubuğu,
"Bitir"). Pencere üç adım tek ekranda: olay kartları (simge ve tek cümle), ağırlık (Hafif, Orta, Ağır), ülkeler (yongalar; "Bütün dünya"). Altta
"Ne olacak?": en çok etkilenen ülkeler için oklarla önizleme (enflasyon, büyüme, istikrar, aylık net), gerçek motordan hesaplanır. "Başlat" tek
işlem. Başlayınca bildirimde "Bülten yaz": bülten kutusunu hazır, kısa TR/EN metinle açar; kendiliğinden göndermez. Ülke penceresinde de
aynı düğme (hedef o ülke seçili).
1.7 "Neden?" satırı: "Petrol şoku: +4,2". Bunu kartın "Neden?" dökümünü zaten gören (masa, o ülkenin delegasyonu) okur.
1.8 Hazır güncelleme: pakete isteğe bağlı `crises: [{ kind, size, targets }]` (en çok 5). Hazırlama penceresinde "Yayınlanınca ülkelere ne olsun?"
satırı aynı seçiciyi açar; yayın onayında önizleme; yayınla birlikte aynı işlemde başlar ve tek geri alla (yayının bugünkü geri al davranışı
neyse ona uyarak) döner. Artık bulunmayan hedef atlanır ve sayısı söylenir. Pakette olay olduğu delegeye hiçbir yoldan gitmez.

## 2. Kol U: ülkeleri hızlı kurma ve kim oynuyor (E-17, D-14, D-07, E-14)

2.1 "Ülkeleri kur" penceresi (masa; Dünya bölümünde, kart yokken başlangıç kartında ve ülke kurulum ekranında bağlantı). Adaylar kendiliğinden
gelir: adı bir ülkeyle aynı olan taraflar ("Türkiye" tarafı, Türkiye), haritada il ya da sınır değişikliği, birlik ya da tesis olan ülkeler,
devlet öğeleri; arama ile herhangi bir ülke eklenir. Her ülke bir karo: ad, tarafı, tip ve büyüklük yongası (dokununca değişir). Üstte "Hepsine uygula":
tip ve büyüklük. "n ülkeyi kur" tek işlemdir. Zaten kartı olan ülke listede "hazır" durur ve değişmez.
2.2 Sunucu: `gov:setup { list: [{ id, kind, size, currency?, party? }] }` (en çok 250). Kurulum yaması istemcide değil ortak saf modülde
(`shared/gov-setup.js`; `public/js/gov-model.js` oradan okur, bugünkü dışa aktarmalar korunur) hesaplanır. Para birimi ülkenin kendi parası;
eksik kur bugünkü gibi tohumlanır. Toplam boyut tavanları (SPEC-v35) yalnız büyüten işlemi reddeder; ya hepsi ya hiçbiri. Tek geri al.
2.3 Kim oynuyor: tek ülke kurulumunda ve toplu pencerede "Kim oynuyor?" satırı: taraf yongaları, adı tutan taraf seçili gelir, "Kimse" seçilebilir.
Seçim, o tarafın girişlerini ülkenin delegasyonuna yazar ve gerekirse `faction.country`yi ayarlar. Satır ne olacağını söyler: "Türkiye'nin
3 girişi ülkenin kasasını ve 'Neden?' sayfasını görecek". Kurulmuş ülkede aynı satır ülke penceresinin Durum ekranında durur (Ayarlar'da gizli
değil). Delegasyonu elle kurulmuş eski kart değişmez.
2.4 Sonradan eklenen giriş: bir tarafa giriş eklenince ya da giriş taraf değiştirince, taraf bir ülkeyi oynuyorsa (o tarafın öteki girişleri
ülkenin delegasyonundaysa; ya da taraf ülkeye elle bağlı ve delegasyon boşsa) yeni giriş aynı işlemde delegasyona eklenir, ayrılan giriş eski
ülkenin delegasyonundan çıkar. Geri al tek adım. Grup üzerinden verilen delegasyon bozulmaz.
2.5 Yeni ülke dövizli borçla doğar: orta tipte borcun %40'ı, kırılganda %60'ı tek dolar kalemi (faizi profilin; alacaklı yazısı boş); toplam borç
yükü ve "kasa dengede" hedefi aynı kalır. Zengin tipte, parası USD olan ya da kuru olmayan ülkede kalem yok. Ölçüt: %50 değer kaybında orta
ülkenin borç yükü belirgin ağırlaşır.
2.6 Dış ilişki: yeni ülkenin listesine komitedeki öteki kartlı ülkeler 5 puanla (nötr) gelir, onların kartına da karşılığı yazılır (SPEC-v41 iki
yönlü kuralı). Şok sayılmaz, eski satır değişmez, satır sınırı aşılırsa kalan ülke sessizce atlanmaz, pencere söyler.

## 3. Kol K: katalog, ilk birlik, tesis (D-11, D-12, D-13, D-15)

3.1 Tek seçimli katalogda satıra basmak seçer ve ayrıntıyı açar; "Ekle" hemen hazır olur; çift tıklama ya da Enter ekler. Çok seçimli pencerede satıra
basmak da işaretler; ayrıntı ayrı küçük düğmeyle açılır. Klavye ve ekran okuyucu adları korunur; dokunma alanı en az 40 px.
3.2 İkondan açılan katalog o ikonun kategorisiyle süzülü açılır (tek eşleme `shared/units.js` ya da katalog çekirdeğinde; bilinmeyen ikonda bugünkü gibi
hepsi). "Bütün kategoriler" tek dokunuş. Hatırlanan genel süzgeç bozulmaz. "Ülke" süzgecinin adı "Üreten ülke".
3.3 İlk birlik ikonla birlikte: birlik ikonu koyulurken (araç ya da sağ tık) aynı pencerede "Tür" ve "Kaç tane?" (hazır yongalar: 10, 30, 60, 100; türe uygun)
gelir. Öneri: bu tarafın aynı kategorideki son türü, yoksa komitedeki ilk uygun tür, yoksa kataloğun o kategorideki kayıtlarından masanın seçtiği.
Atlanabilir ("Birliksiz koy"); seçilen taraf, tür ve sayı sonraki ikon için hatırlanır (yalnız bu sekme). İkon, tür ve birlik tek işlem, tek geri al.
Ölçüt: boş komitede savaşabilen ilk birlik en çok 6 dokunuş; ikincisi en çok 2.
3.4 Tesis geliri doğarken "Orta" seçili (sahibin GSYİH'sinden; kart ya da GSYİH yoksa 0 ve bugünkü not). "Küçük, Orta, Büyük" düğmeleri kapalı "Rakamlar"
satırında değil, tür seçiminin hemen altında. Eski tesislerin tutarı değişmez; tür değişince elle yazılmış tutar ezilmez.

## 4. Aşamalar

1. Üç kol ana daldan paralel: O (çekirdek, sonra ekran), U, K. Her kola bağımsız sınama.
2. Birleştirme, birleşik sınama (yarı dolu eski kartla elle deneme, gizlilik, rastgele işlem), tam `npm test`, üç tarayıcıda duman.
Duman senaryoları: `s44_olaylar.py` (O), `s45_ulkekur.py` (U), `s46_ilkbirlik.py` (K).

## 5. Uygulama notları (SPEC'ten bilinçli sapmalar)

- 1.2: duran olaylarda derece etkisi "pay" değil basamaktır ve olay sönerken basamak basamak geri gelir. Petrol ve gıda olayının enflasyona
  eklediği pay 1 puanın altına inince derece kurallarının enflasyon bandı onu okumaz; ekrandaki enflasyon sönene kadar yazmaya devam eder.
- 1.3: darbe girişimi listede durmaz; devlet denetimi siyasi sarsıntının kendi süresiyle (180 gün) düşük kalır. Para krizinin kaybı kalıcıdır,
  yalnız enflasyon etkisi söner; üst üste başlatılırsa enflasyon tavana takılır, kurun kendisine tavan yoktur.
- 1.4: "24 ayda dereceler geri gelir" ölçütü orta ve zengin ülkenin ölçütüdür. Kırılgan ülkede tek başına başlayan olaylardan yalnız para
  krizi 24. ayda iz bırakır; afet ya da para krizi içeren bazı çiftler de bırakır (kasası zaten boşalan ülke borcunu ödeyemez hâle düşer).
- 1.8: yayın bugünkü gibi geri alınamaz; onunla başlayan olay da geri alınmaz, "Bitir" ile durur.
- 2.3: kurulmuş ülkede taraf seçimi için `gov:player { id, party }` işlemi eklendi (SPEC'te adı yoktu).
- 2.4: "elle bağlı ve delegasyon boşsa" kuralı yalnız tarafın ilk girişinde geçerlidir. Girişleri ülkeyi görmeyen tarafa sonradan eklenen giriş
  kasayı tek başına görmesin diye girmez.
- 2.5: kırılgan devlette dolar kaleminin payı %60 değil %30'dur. Dolar borcu yerel enflasyonla erimez; %60'ta hiçbir olay yokken ülke 31. ayda
  borcunu ödeyemez hâle düşüyor, istikrarı iki basamak iniyordu (SPEC-v39 ölçüt 20 ile çelişir). %40'ta 36., %30'da 40. ay. Yine de %30'un
  karşılığı GSYİH'nin %27'sidir, orta ülkede %20: kırılgan ülke kur kaybından daha çok etkilenir.
- 2.6: karşı kart bu ülkeye daha önce puan vermişse yeni kart 5 yerine onun puanını alır (o bölüm ya da devlet gizliyse 5).
- 3.4: huzursuzluk, kaçakçılık, kirlilik ve abluka 0 tutarla doğar.
