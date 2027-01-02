# SPEC-v46: birliğin gerçek gideri, toprağa göre ekonomi, tam ülke olarak doğan devlet ve genel onarım

Tarih: 18 Aralık 2026. Sahibin isteği (özet): birlik ülkeye bağlanınca türüne ve puanına göre gerçekçi gider yazsın, ülkesiz milis kalabilsin; ülke, elindeki toprağa ve duruma göre
ekonomisini kendiliğinden yeniden hesaplasın; bölünerek ya da çizilerek doğan ülke haritadaki ülkelerden farksız olsun; bütün dinamikler denetlensin, bulunan her şey çözülsün.
İş listesi ve bulgular: `docs/denetim/v46-2026-12-18/liste.md` (kodlar K1-K8, Y1-Y11, O1-O19, düşükler) ve yanındaki raporlar. Bu belge istek 1-3'ün tasarımıdır.

Ana oturumun kararları:
- "Ülkeleri kur"da hazır seçim "Yalnız kasa ve bütçe": sahibi boş alan istemişti, ama delegelerin parayı görememesinden yakındı ve gider ancak kasa varken sonuç doğuruyor. Dolan alan "oyun değeri" diye
  yazar; "Boş kalsın" durur. SPEC-v44 9 bu yüzden değişir.
- v45 dalından alınanlar: "Her ay gelen / giden / kalan", boş kasa kadranı, "Ülkesine bağla" önerisi. Aylık parayı herkese açmak ALINMAZ.
- Ortak kurallar: SPEC-v42 bölüm 0 ve SPEC-v44 bölüm 0 geçerli. Eski komite bayt bayt aynı açılır.

Kurgusal oyun modu, zararsız: bütün sayılar soyut oyun verisidir. Kaynak: altı denetim raporu ve `curut.md` ölçümleri. Dosya ve satırlar `C:/wt/z46` (454ae8d).
"Denendi" yazan her satır bu incelemede çalıştırıldı (`C:/wt/denetim46/curut/`). Öteki katsayılar başlangıç değeridir; uygularken aynı betiklerle yeniden ölçülmeli.

## 0. Ortak temel: tek kapı

Üç isteğin de eski komitelerde ekranı sıçratmaması gerekir. Bunun için tek bayrak yeter: `model.anc.up = 1`.

- Yeni kurulan ya da doğan kart bayrakla doğar. Bütün yeni kurallar yalnız bayraklı kartta çalışır.
- Eski kart ilk tarih ilerlemesinde açılır (bugünkü `openGate`, `shared/econ-link.js:1739`, aynı yer). Açılırken o anki ekran denge sayılır.
- `anc.army` alanı kalkmaz. Motor onu v41 bağlarının anahtarı olarak okuyor (`gateOpen`, `:487`); silinirse savaş yorgunluğu, vergi ve politika bağları da kapanır. Yeni kartta değeri 0 yazılır.
- Yazılacak alanlar: `anc.up`, `anc.mil` (yalnız eski kart), `land` (bölüm 2), ikonda `payer` (bölüm 1). Dördü de `ANC_ORDER`, `normalizeGov` ve `shared/schema.js` içine bir kerede girsin; kollar sonra ayrılsın.

## 1. Birliğin gideri (istek 1)

### Kural

Haritadaki her birliğin aylık bir gideri vardır. Gider hiçbir yere yazılmaz, haritadan hesaplanır; ödeyen ülkenin "Ordu" satırında durur.

| Durum | Kim öder |
| --- | --- |
| İkonda seçim yok | tarafının ülkesi (bugünkü bağ: elle, delegasyon ya da ad) |
| İkonda bir ülke seçili | o ülke, birliğin tarafı olsa da olmasa da |
| İkonda "Ülkesi yok (milis)" | kimse |
| Taraf ülkesiz, ikonda seçim yok | kimse |

`payer` isteğe bağlı bir ikon alanıdır: yok, `'-'` ya da sahip kimliği. Bölme, çoğaltma ve birleştirme onu taşır. Delege kopyasından silinir. Ülkesi silinmiş bir devletse yok sayılır.
Savaş kaybı (`warLosses`) ve takviye bedeli de aynı `payerOf(item)` işlevini okur. İşgal, kuşatma ve ilişki tarafa bağlı kalır; onlara dokunulmaz.

Gider bağlanınca hemen doğar, çözülünce hemen kalkar. Ülkeyi ayırıp geri bağlamak, "Yeni denge", "Gerçek verilere geçir", bağlı ekonomiyi kapatıp açmak, birleştirmek, gizleyip geri getirmek onu değiştirmez.
Bunu sağlamanın en kısa yolu: bayraklı kartta `settlePartyArmies` (`server/ops-gov.js:933`), şablon kaydırması (`server/template.js:198`) ve yeni devletin ordu çapası (`shared/gov-share.js:418`) çalışmasın; `rebase` orduyu tabana katmasın (`econ-link.js:1833`); açılış açığı (`openingDeficit`) ordusuz hesaplansın.

### Hesap

```
kb      = kişi başı GSYİH, $ (etkin değer ve kur; kuru olmayan parada 10.000 $, sonuç GSYİH oranı olarak uygulanır)
ucret   = 1,2 x max(600, kb)
yerel   = kırp((kb / 90.000)^0,5, 0,12, 1,15)
nitelik = kırp((puan / ref)^us, 0,12, 2,5)
egitim  = kırp(puan / 66, 0,5, 1,5)          yalnız piyade, milis, özel kuvvet; ötekilerde 1
yıllık  = 1,4 x (kişi x ucret x maas x egitim + bakım x nitelik x yerel)
aylık   = yıllık / 12 x "Savaşın ülkelere etkisi"
takviye = kişi x ucret x maas x egitim + bakım x nitelik x alış
```

`puan` = `combatValue` (çarpan dahil); elle açılan türde de vardır, hazır kart 50 puandır. `maas`: milis 0,4, özel kuvvet 1,5, ötekiler 1. Planlanan ve imha edilen birlik 0. Gemideki uçak dahil.
Onarımda ya da iyileşmede bekleyen araç ve asker tam gider yazar (bugün yazmıyor: 200 tankın yarısı onarıma girince gider yarıya iniyor).
Üst sınır GSYİH'nin %40'ı. Yuvarlama yapılmaz; oranın nüfusu çapa nüfusu olduğu için günlük oynama yoktur (`flow.armyK`).

| Kategori | kişi | bakım Mn $ | ref | üs | alış (yıl) | mürettebat |
| --- | --- | --- | --- | --- | --- | --- |
| infantry | 1 | 0,015 | 80 | 1,5 | 3 | 1 |
| militia | 1 | 0,005 | 60 | 1,5 | 3 | 1 |
| special_forces | 1 | 0,1 | 80 | 2 | 3 | 1 |
| machine_gun | 3 | 0,02 | 55 | 1,5 | 3 | bugünkü sayım |
| atgm | 3 | 0,06 | 70 | 2 | 3 | bugünkü sayım |
| mortar | 5 | 0,05 | 55 | 2 | 3 | bugünkü sayım |
| manpads | 2 | 0,05 | 62 | 2 | 3 | bugünkü sayım |
| tank | 4 | 0,6 | 85 | 2 | 14 | 4 |
| ifv | 3 | 0,2 | 53 | 2 | 18 | 3 |
| artillery | 6 | 0,3 | 68 | 2 | 14 | 6 |
| rocket_artillery | 5 | 0,6 | 60 | 2 | 9 | 4 |
| aa_gun | 5 | 0,35 | 65 | 2 | 14 | 4 |
| sam (batarya) | 80 | 8 | 89 | 2 | 45 | 20 |
| radar | 15 | 2,5 | 65 | 2 | 12 | 8 |
| ew | 10 | 1,5 | 60 | 2 | 12 | 5 |
| fighter | 20 | 4 | 60 | 2,8 | 8 | 1 |
| bomber | 45 | 20 | 60 | 3 | 8 | 4 |
| helicopter | 8 | 1,4 | 72 | 2 | 22 | 3 |
| drone | 10 | 3 | 55 | 2,5 | 8 | 0 |
| loitering_munition | 0,1 | 0,0015 | 50 | 2 | 25 | 0 |
| warship | 300 | 40 | 70 | 2,5 | 45 | 200 |
| missile_ship | 55 | 12 | 50 | 2,5 | 20 | 45 |
| submarine | 130 | 75 | 80 | 3 | 45 | 90 |
| carrier | 3.200 | 240 | 80 | 3 | 45 | 2.500 |
| hq | 120 | 4 | 60 | 1 | 3 | 40 |
| logistics | 400 | 12 | 60 | 1 | 3 | 100 |

`kişi` kadrodur: gidere ve iş gücüne (B57, B58) girer. `mürettebat` aracın içindekilerdir: yalnız savaş kaybına girer (SA-01). Bir uçağı kaybetmek 20 kişi öldürmez; iki sütun bu yüzden ayrı.
Mürettebat sayıları ve `alış` kaynaklı değildir, oyun katsayısıdır. `ARMY_WEIGHT` ve `powerOf` işgal hesabı için aynen kalır.

### Denenen değerler (hazır 50 puanlı kart, $ / ay)

| Birim | Türkiye | ABD | Suriye | 100 puan / 20 puan |
| --- | --- | --- | --- | --- |
| Piyade | 2.366 | 10.413 | 202 | 3,6 |
| Milis | 991 | 4.263 | 93 | 3,7 |
| Tank | 21.425 | 74.636 | 3.425 | 3,8 |
| Savaş uçağı | 179.384 | 532.162 | 36.204 | 7,5 |
| SAM bataryası | 342.199 | 1.302.873 | 45.720 | 2,9 |
| Savaş gemisi | 1.695.772 | 5.793.373 | 280.365 | 5,7 |
| Denizaltı | 1.309.457 | 3.774.686 | 273.201 | 9,9 |

Puan arttıkça gider hiçbir kategoride düşmüyor (1-100 tarandı). Nüfusunun binde üçü piyade, yanında orantılı tank, uçak ve top olan ordu 212 ülkede GSYİH'nin %0,40'ı ile %2,82'si arasında, ortancası %0,51.
Ülke ölçeğinde `ordu/07_ulke.mjs` yeniden koşuldu: Türkiye %1,40, ABD %1,06, Rusya %2,49, Suriye %3,10. ABD bilerek düşük: üs ve genel gider taban giderin içinde.

### Reddedilen seçenekler

- `ARMY_WEIGHT` x puan (SA-14): tek satırla olur, ama denizaltıyı gemiden ucuz, ikmal birliğini 8 asker sayar; piyade giderini puan fazla oynatır.
- "Haritadaki ordu bu bütçenin içinde" anahtarı (OR-12): ülke başına ikinci bir kavram. İstek "eklensin" diyor. Yalnız bilgi satırı kalır: "Resmi gider savunmayı zaten içeriyor: GSYİH'nin %1,9'u (Dünya Bankası, 2025)". Değeri olmayan ülkede satır yok.
- Puana gerçek sistem istisnası yazmak (TB2, RQ-4). Model puanla çalışır; sapma bilinen sınırdır.

### Paranın sonucu: kasa

Gider satırı tek başına yetmez; 215 gerçek ülkenin kasası boş doğuyor ve boş kasa hiçbir açığı hissetmiyor. İki parça:

1. "Ülkeleri kur" penceresinde üç seçenek, hazır olanı ilki: "Yalnız kasa ve bütçe" (boşsa kasa, taban gelir, taban gider), "Boş kalsın", "Hepsini doldur". Dolan alan ekranda bugünkü "oyun değeri" etiketiyle durur; resmi değer hiç ezilmez.
   `FILL_ONE` (`shared/gov-real.js:127`) ve `readList` (`server/ops-gov-setup.js:66`) hazır: listeye iki alan eklenir, yeni ülkede de kabul edilir. 69 ülkede vergi kolunun boşa dönmesi (EK-03) de burada biter.
2. Kasası yine de boş kartta o ayın eksi neti ay başında iç borca girer. Denendi, tek satır: `if (noCash) raised += max(-net, -fin)` (`shared/econ-time.js:720`). Türkiye, 16.000 F-16, 36 ay: borç %15 yerine %25; ABD, 40.000 F-16: %120 yerine %130. Gün gün, ay ay ve tek atlayış 1 milyarda birden az farklı.
   Aynı satır EK-05'i boş kasada çözer: açılış açığından az borç gerekiyorsa az alınır. Kasası dolu kartta aynı sınır `fin` kalemine konur. İç borcu bilinmeyen ülkede toplam, "Komite başından beri alınan borç" adıyla `model.raised` içinde kalır ve borç oranına "başından beri" notuyla girer.
   Yalnız 2. parça yetmez: aynı denemede istikrar 60 ayda hiç oynamadı. Kasa dolu iken 36. ayda bir basamak düştü. 1. parça bu yüzden hazır seçim.

Takviye de boş kasada bugün bedelsiz (50 F-35: 0 $; kasa dolu: 111,6 Mn $, `shared/reinforce.js:105`). Bedel aynı borca yazılsın.

### Ekran

- Birlik panelinde özetin beşinci değeri: "aylık gider ₺1,1 Mn", altında "Türkiye öder (tarafının ülkesi) · Değiştir". Ülkesizde "Ülkesi yok, gideri yok".
- Asker taşıyan ikonda "Ülkeye etkisi" kartının başında bu satır durur. "Tesis olarak da işle" altta kalır ve askerli ikonda gelirsiz doğar. Bugün 12.000 milis "Bağlı olduğu ülke: Lübnan" ile bağlanınca Lübnan ayda 1,94 trilyon L£ **kazanıyor**.
- Takviye penceresi, birlik ekleme ve katalog satırında birim gideri. Ülke penceresinde "Ordu" satırına basınca en pahalı beş tür ve toplam: yalnız Kriz Masası. Ülkenin delegasyonu yalnız toplamı görür.
- Yeni taraf penceresinde "Ülkesi: Kendiliğinden / Yok (milis) / ülke". GSYİH'si bilinmeyen ülkede: "Kuzey Kore'nin GSYİH'si girilmemiş: gider hesaplanamıyor".

### Eski komite

İlk tarih ilerlemesinde `anc.mil` = yeni modelin gideri - ekrandaki bugünkü gider (GSYİH payı). "Ordu" satırı oynamaz, altında "₺X'i zaten bütçede" ve tek düğme durur: "Tamamını gidere yaz". Sonradan bağlanan ya da eklenen birlik tam gider yazar.

## 2. Toprak değişince ekonomi (istek 2)

### Kural

Her ilin sabit bir nüfus ve GSYİH ağırlığı vardır. Bir ülke elinde tuttuğu yerlerin toplamıdır. Savaş, vergi ve zamanla değişen her şey bu toplamın üstünde çarpan olarak kalır.

1. `tools/il-payi.mjs` bir kez üretir: `public/data/il-payi.json` (4.596 il, 82 KB, gzip 33 KB). `k` yerleşim payı, `a` alan payı, `u` resmi kent payı: nüfus = 0,8u x k + (1 - 0,8u) x kök(k x a), toplamı 1'e çekilir; GSYİH = 0,75k + 0,25 x nüfus payı. Yerleşimi olmayan ilin tabanı alanının %2'si.
2. İlin ağırlığı sabit noktalara dağılır (%70 yerleşimlere, kalanı eşit aralıklı), ülke başına yaklaşık 4.000 nokta. Sahiplik `server/country-at.js` kuralıyla okunur. Yeniden ölçüldü: kurulum 11-98 ms (ülke başına bir kez), bir değişiklik 0,4-1,0 ms, tam kırpmadan farkı en çok 0,17 puan. Sunucuya turf girmez.
3. Tek kanca: `applyOp` sonunda, bugünkü `settleCountries` yerinde (`server/ops.js:2196`). Yayındaki sınırı değişen her ülke ve devlet için önceki ve sonraki nokta sahipliği karşılaştırılır; her (veren, alan) çifti için mevcut `applyShare` çalışır. Nüfus ve GSYİH ayrı pay alır. Binde yarımdan küçük fark işlenmez. Geri al, kayıt dönüşü ve açılış bu yoldan geçmez.
4. Pencereler kalır. Kaydırıcı ve "Ülke durumu da paylaşılsın" masanın üstüne yazması içindir; istemci yalnız elle değişen payı yollar.

On beş yolun hepsi (il, çizim, elle sınır, bölme, birleştirme, geri getirme, sıfırlama, devlet çizme ve silme) böylece aynı satırdan geçer.

### Düzeltme: köken ağırlığı

Toprak raporundaki "verip geri almak birebir başa döner" sözü yalnız iki kart da resmi değerindeyken doğru. Ülkeler bu değerden ayrılınca (kur, savaş, elle giriş) aynı kural yine bozuluyor. Hatay'ın GSYİH'si, beş gidiş geliş:

| Türkiye / Suriye kartının resmi değere oranı | Raporun kuralı, Suriye | Köken ağırlığıyla |
| --- | --- | --- |
| 1,0 / 1,0 | 1,000 kat | 1,0000 |
| 0,8 / 1,1 | 0,740 kat | 1,0000 |
| 1,5 / 0,7 | 2,092 kat | 1,0000 |
| 1,0 / 0,2 | 4,821 kat | 1,0000 |

Çözüm küçük: kartta `land: { TUR: [kn, kg] }`. Türkiye'den gelen noktaların ağırlığı, alanın kendi toprağına göre kaç kat değer taşıdığı. Gelirken yazılır (aynı kökenden ikinci parça ağırlıklı ortalamayla eklenir), giderken pay bununla hesaplanır: pay = (w x k) / toplam(w x k). Kendi kökeninde k = 1. Kökeni bütünüyle giden satır silinir. Delegeye gitmez.

### İşgal

Haritadaki sınır değişmez, hiçbir şey karta yazılmaz.

- Bir ilde düşman kara gücü, il sahibinin ve müttefiklerinin gücünden büyükse il işgal altındadır. Güç, ilişki ve gizlilik `siegeOf` kuralının aynısı (`shared/world-inputs.js:73`). Yalnız içinde düşman birlik duran illere bakılır.
- Sahibi o ilin GSYİH payı kadar vergi gelirini alamaz. Tutan ülke yarısını alır. Ülkesiz milis tutarsa kimse almaz.
- İki ülkenin dökümünde tek satır: "İşgal altındaki 4 il: -₺61 Mr/ay". İl panelinde ve çatışma raporunda tek düğme: "İli Suriye'ye aktar" (SA-03). Kendiliğinden toprak değişmez.

Yarı pay ölçülmedi; başlangıç değeridir.

### Yıkım

Altyapı ve üretim derecelerinin toplam kaybı GSYİH'yi doğrudan küçültür: basamak başına %1,5, en çok %40; derece dönünce geri gelir (EK-06). Bugün on derece "Yok"a inince GSYİH o gün %0 oynuyor.

### Eski komite

Açılışta hiçbir şey yazılmaz. Ülke penceresinde "Haritaya göre yeniden hesapla" düğmesi beklenen nüfusu gösterir, masa onaylar.

## 3. Yeni ülke (istek 3)

Kural: `kind: 'state'` öge her yerde ülkedir.

1. Kart her zaman doğar. Yayındaki haritada toprağı olan yeni devlet, kestiği toprağın payından tam kartla gelir. Verenin kartı yoksa hesap için geçici resmi kart kurulur (`newRealCard`), komiteye yazılmaz. Birden çok ülkeden toprak alan devlet en büyük paydan doğar, ötekiler `growCard` ile eklenir. Resmi veri de yoksa hazır tip ekranı açılır.
2. "Gerçek veri" devlette de çalışır: resmi değerler x eldeki ağırlık. Kaynak satırı: "Türkiye'nin resmi verisinden, elindeki toprağa göre. Oyun hesabı". Kayıt `real: { src: 'pay', from: ['TUR'] }`.
3. Aynı ölçek toprağı azalmış ülkenin kurulumunda ve "Gerçek verilere geçir"de de kullanılır. Bugün %21'i ayrılan Türkiye'de bu düğme toplam nüfusu 85,9 milyondan 103,9 milyona çıkarıyor.
4. Para birimi geldiği ülkeninki. Komşuları, noktalarının kökenindeki ülkeler ile onların tablodaki komşuları; ana ülkeyle birbirine komşu. İlişkiler kurulumdaki kural, hazır puan 5.
5. Panel ülke paneli: başlık "Ülke", toprak düğmeleri, il listesi; hasar durumu ve "Çoğalt" yok. Solda "Ülkeler" grubunda, listelerde ülkelerin arasında. "Yeni bir ülke kur" alıcı listesinin ilk satırı.
6. İlin sahibi, elle `owner` yoksa ağırlığının yarısından çoğunu tutandır; kayda yazılmaz.
7. Devlet bir ülkenin üstüne çizilirse nokta kuralı toprağı zaten ona sayar; çift sayım kalmaz. Silinince toprağı altındaki ülkeye döner. Sınır kesilmişse onayda hazır seçim: "Toprağı Türkiye'ye dönsün".
8. Gizli ya da yayınlanmamış devlet ekonomiyi oynatmaz; yoksa delege ana ülkenin nüfusundan anlardı. `visibility.js` içindeki ad koruması değişmez.

## 4. Ölçütler

- Birliği kur, sonra ülkeye bağla; ya da tersi: gider aynı. Sekiz işlemin (ayır-bağla, yeni denge, gerçek veri, kapat-aç, birleştir, gizle-geri getir, bölünme, şablon) hiçbiri gideri sıfırlamaz.
- Verip geri almak iki kartı da başa döndürür; kart resmi değerden ayrılmışken de.
- On beş toprak yolunda haritadaki toplam nüfus korunur ("sahipsiz kalsın" hariç).
- Çizilen, bölünen ve illerden kurulan devletin üçünde de kart, para birimi, komşu ve ilişki vardır.
- Olaysız 36 ayda net artışı, kasası dolu Polonya'da %0,5'in altında (bugün %4,24; denenen tek satırla %0,15).
- 13 adımlık karma zincir (ordu, bölünme, kur krizi, tarih, toprak, birleşme) geri alınca her adımda aynı durum. Bugün doğru, bozulmamalı.
- Oynanmamış eski komite bayt bayt aynı; delege yayından önce fark görmez.

## 5. Uygularken değişen kararlar

Yukarıdaki metin tasarımın ilk hâlidir. Kodda farklı olan ya da sonradan eklenen kurallar burada; çelişkide bu bölüm geçerlidir. Gerekçe ve ölçüm `docs/denetim/v46-2026-12-18/` altındaki raporlarda.

| Konu | Tasarım | Uygulanan | Rapor |
| --- | --- | --- | --- |
| Eski kartta bütçede sayılan gider (`anc.mil`) | GSYİH payı | kişi başı GSYİH katı; kalan ordudan büyük olamaz, çapa değişince birlikte ölçeklenir | temel, kol-a1 |
| Kişi başı GSYİH'nin dolar karşılığı | o günkü değer | çapada durur (`anc.usd`); yalnız kur, toprak ve elle yazılan GSYİH oynatır. Gün gün ile tek atlayış böyle aynı kalır | kol-a1 |
| Boş kasada açık | ay başında iç borca | gün gün `model.raised`, ay başında iç borca. Ödeyememe, afet ve takviye de aynı yoldan; kasası hiç girilmemiş ülkenin kasası eksiye inmez | kol-c1, kol-c-sinama |
| Büyük açılış açığı | borca yazılır | GSYİH'nin %10'unu aşan kısmı "Dış destek", borca yazılmaz | kol-c2 |
| Ödeyememede kur | ayda %3 | eksi kasanın o ay büyüdüğü her aylık gelir için %2, en çok %3 | kol-c2 |
| Borç oranının baskısı | her +25 puanda | +25 puandan sonra başlar | kol-c2 |
| Y8, Y9, O12-O16'nın başlangıcı | kartın açıldığı gün | eski kartta ilk ay başı; o güne kadarki yıkım ve borç başlangıç sayılır | kol-c2 |
| Hangi sınır sayılır | yayındaki harita | yalnız herkese açık sınır; seçili girişlere açık değişiklik ekonomiyi oynatmaz | kol-b1 |
| Sahipsiz toprak | yazılmamıştı | karttan düşer, payı kartın kendi kodundaki `land` satırında bekler, sahiplenilince döner | kol-b1 |
| Silinen ülkenin toprağı | hazır seçim: geri dönsün | aynı, taslağa yazılmadan hemen. Çoklu seçimle ya da katmanıyla silinende yalnız uyarı yazar | kol-b2, kol-b3 |
| İşgal edilen ilin vergisi | tutan yarısını alır | tutan toplamda en çok kendi vergi gelirinin yarısını alır; kayıp sahibinin, kazanç tutanın gördüğü birliklerle hesaplanır | kol-b3 |
| Nötr ilişki | listede 5 puanlık satır | satır yazılmaz; yazılmayan ilişki nötr okunur | kol-d1 |
| Rakibin kasası (O5) | iki anlamlı basamak | iç borç ve borç toplamları da üç basamakla; ekranda başına "~" yazar | kol-a-sinama, capraz-r4 |
| Uçağın ve denizaltının görülmesi (Y10) | görülen hedef payı | buna ek, uçak sortisi ikon sayısına değil ikondaki kuvvete ve uzaklığa göre bölünür | kol-d-sinama |
| Şehirde piyadenin zırha etkisi | 25 | 42 | kol-d2 |
| Sonucu uygulamak (O17) | animasyondan sonra | hemen yazılır; `battle:play` kalktı | kol-d3 |
| Haritada doğan ülkenin adı | "Yeni devlet" | "Yeni ülke" | capraz-r4 |

Yeni işlemler: `gov:land` (pay önizlemesi), `gov:remap` (haritaya göre yeniden hesap), `gov:ease` (borcu yapılandır). Yeni okuma yolları: `GET gov-land/:owner`, `GET gov-held`; ikisi de yalnız Kriz Masasına.
Yeni denge anahtarları `spotShare` ve `realWar`: yeni komitede 1, kayıtta yoksa 0.
