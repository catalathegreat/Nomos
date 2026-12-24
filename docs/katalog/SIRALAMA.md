# Birlik kataloğu: kategori sıralamaları

Zorby Map kurgusal bir Model BM kriz haritasıdır; buradaki puanlar soyut oyun değeridir, gerçek teknik veri iddiası taşımaz. Bu belge `docs/katalog/katalog.json` dosyasının insan okuru için özetidir. Puanlama kuralları `docs/katalog/STANDART.md` içindedir.

Katalogda 26 kategoride 1002 kayıt var: Batı 545, Doğu 457. Değer `shared/units.js` içindeki `combatValue` ile hesaplandı (kategori ağırlıklı ortalama x çarpan). Sıralama standardın 6. bölümüne göre yapıldı: değer azalan, eşitlikte yeni hizmet yılı önce, o da eşitse Türkçe ada göre. Klasman harfleri: S 85 ve üstü, A 72-84,9, B 58-71,9, C 44-57,9, D 30-43,9, E 30'un altı. Harfler yalnız kategori içinde karşılaştırılır.

Yıllar sütununda "hizmette", sistemin 2026'da en az bir ülkede aktif olduğunu gösterir.

## Kapsam özeti

Hücrelerde Batı / Doğu kayıt sayısı vardır. Onyıl, hizmete giriş yılına göredir; 1950 öncesi giren ama 1950'lerde yaygın olan sistemler 1950'ler sütunundadır.

| Kategori | Toplam | Batı | Doğu | 1950'ler | 1960'lar | 1970'ler | 1980'ler | 1990'lar | 2000'ler | 2010'lar | 2020'ler |
|---|---|---|---|---|---|---|---|---|---|---|---|
| infantry | 39 | 21 | 18 | 4 / 3 | 3 / 2 | 1 / 3 | 3 / 2 | 1 / 2 | 4 / 1 | 3 / 2 | 2 / 3 |
| militia | 24 | 13 | 11 | 1 / 4 | 2 / 1 | 2 / 1 | 1 / 2 | 2 / 0 | 1 / 1 | 3 / 1 | 1 / 1 |
| special_forces | 25 | 15 | 10 | 3 / 1 | 1 / 1 | 2 / 1 | 1 / 1 | 3 / 1 | 2 / 2 | 2 / 1 | 1 / 2 |
| machine_gun | 38 | 18 | 20 | 7 / 7 | 2 / 2 | 0 / 3 | 1 / 1 | 2 / 2 | 3 / 1 | 2 / 1 | 1 / 3 |
| atgm | 48 | 28 | 20 | 3 / 0 | 3 / 3 | 6 / 6 | 3 / 2 | 5 / 4 | 2 / 1 | 4 / 2 | 2 / 2 |
| tank | 76 | 44 | 32 | 6 / 5 | 7 / 3 | 5 / 4 | 7 / 5 | 7 / 3 | 5 / 3 | 3 / 6 | 4 / 3 |
| ifv | 71 | 44 | 27 | 4 / 3 | 6 / 6 | 5 / 3 | 7 / 3 | 6 / 4 | 8 / 3 | 4 / 4 | 4 / 1 |
| artillery | 49 | 27 | 22 | 3 / 3 | 4 / 1 | 6 / 5 | 1 / 6 | 4 / 1 | 3 / 2 | 4 / 1 | 2 / 3 |
| mortar | 26 | 13 | 13 | 3 / 4 | 3 / 0 | 1 / 2 | 0 / 3 | 1 / 1 | 1 / 1 | 3 / 1 | 1 / 1 |
| rocket_artillery | 37 | 16 | 21 | 1 / 2 | 2 / 4 | 2 / 3 | 1 / 1 | 2 / 1 | 3 / 4 | 2 / 4 | 3 / 2 |
| manpads | 26 | 14 | 12 | 0 / 0 | 1 / 1 | 2 / 1 | 4 / 3 | 3 / 1 | 1 / 3 | 3 / 3 | 0 / 0 |
| aa_gun | 24 | 11 | 13 | 2 / 5 | 1 / 2 | 2 / 1 | 1 / 1 | 1 / 1 | 1 / 1 | 2 / 0 | 1 / 2 |
| sam | 57 | 26 | 31 | 2 / 2 | 3 / 6 | 4 / 3 | 1 / 5 | 4 / 1 | 1 / 3 | 5 / 9 | 6 / 2 |
| radar | 25 | 11 | 14 | 1 / 2 | 1 / 1 | 1 / 2 | 1 / 3 | 2 / 1 | 1 / 2 | 3 / 3 | 1 / 0 |
| fighter | 91 | 53 | 38 | 9 / 3 | 10 / 4 | 12 / 6 | 6 / 6 | 3 / 3 | 5 / 5 | 4 / 8 | 4 / 3 |
| bomber | 28 | 15 | 13 | 3 / 3 | 5 / 2 | 2 / 1 | 1 / 3 | 2 / 0 | 1 / 1 | 1 / 1 | 0 / 2 |
| helicopter | 38 | 22 | 16 | 1 / 0 | 4 / 2 | 3 / 3 | 5 / 2 | 4 / 1 | 2 / 3 | 3 / 4 | 0 / 1 |
| drone | 30 | 16 | 14 | 0 / 0 | 1 / 1 | 1 / 2 | 1 / 1 | 3 / 1 | 5 / 1 | 3 / 7 | 2 / 1 |
| warship | 59 | 32 | 27 | 3 / 4 | 4 / 2 | 5 / 6 | 4 / 2 | 4 / 2 | 3 / 3 | 4 / 5 | 5 / 3 |
| missile_ship | 28 | 14 | 14 | 0 / 0 | 1 / 4 | 4 / 1 | 1 / 3 | 3 / 1 | 4 / 2 | 0 / 2 | 1 / 1 |
| submarine | 57 | 31 | 26 | 3 / 5 | 5 / 4 | 5 / 5 | 3 / 3 | 5 / 2 | 6 / 3 | 1 / 4 | 3 / 0 |
| hq | 19 | 8 | 11 | 1 / 2 | 1 / 2 | 1 / 1 | 1 / 1 | 1 / 1 | 1 / 1 | 1 / 2 | 1 / 1 |
| logistics | 21 | 10 | 11 | 1 / 3 | 2 / 1 | 1 / 1 | 1 / 1 | 1 / 1 | 1 / 1 | 1 / 2 | 2 / 1 |
| ew | 13 | 6 | 7 | 0 / 0 | 0 / 0 | 0 / 1 | 2 / 0 | 0 / 1 | 0 / 1 | 2 / 4 | 2 / 0 |
| loitering_munition | 18 | 11 | 7 | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1 / 0 | 1 / 0 | 2 / 2 | 7 / 5 |
| carrier | 35 | 26 | 9 | 7 / 0 | 3 / 1 | 2 / 1 | 4 / 1 | 1 / 1 | 3 / 0 | 5 / 3 | 1 / 2 |

## Kalan boşluklar

Aşağıdaki onyıllarda ilgili blokta kayıt yoktur. Boşluklar uydurma kayıtla doldurulmadı (standart 1.4).

| Kategori | Blok | Onyıl | Neden |
|---|---|---|---|
| militia | Doğu | 1990'lar | Kuzey İttifakı KARARLAR gereği Batı'ya geçince boşaldı; Tacikistan Halk Cephesi ikinci kaynakla doğrulanamadı. |
| machine_gun | Batı | 1970'ler | Yeni önemli Batı tipi yok; MAG, M60 ve MG3 kuşağı 1980'lerin 5,56 mm silahlarına kadar sürdü. |
| atgm | Doğu | 1950'ler | Standartta kabul edilen boşluk; ilk Sovyet füzesi 3M6 Shmel 1960'ta geldi. |
| mortar | Doğu | 1960'lar | Sovyetler bu onyılda yeni havan çıkarmadı; yeni kuşak 1970'te 2B9 ile başladı. |
| mortar | Batı | 1980'ler | M252 L16'nın lisans türevi ve varyant eşiğinin altında; başka önemli tip yok. |
| manpads | Batı | 1950'ler | Teknoloji 1960'larda doğdu (standartta kabul edilen boşluk). |
| manpads | Doğu | 1950'ler | Teknoloji 1960'larda doğdu (standartta kabul edilen boşluk). |
| manpads | Batı | 2020'ler | 2020-2026 arasında seri teslimatı başlamış yeni tip yok. |
| manpads | Doğu | 2020'ler | 2020-2026 arasında seri teslimatı başlamış yeni tip yok. |
| aa_gun | Doğu | 2010'lar | Tunguska-M1 varyant eşiğini geçmiyor; yeni tip yok. |
| radar | Doğu | 2020'ler | Hizmete girişi açık kaynakla doğrulanan yeni Doğu kara radarı bulunamadı. |
| bomber | Doğu | 1990'lar | Bu onyılda yeni Doğu tipi ya da eşiği geçen varyant yok. |
| bomber | Batı | 2020'ler | B-21'in birliğe ilk teslimi 2027'de bekleniyor. |
| helicopter | Doğu | 1950'ler | Doğu'da silahlı helikopter yok (standartta kabul edilen boşluk). |
| helicopter | Batı | 2020'ler | 2020-2026 arasında yeni Batı taarruz helikopteri ya da eşiği geçen varyant hizmete girmedi. |
| drone | Batı | 1950'ler | Muharip İHA yok (standartta kabul edilen boşluk). |
| drone | Doğu | 1950'ler | Muharip İHA yok (standartta kabul edilen boşluk). |
| missile_ship | Batı | 1950'ler | Batı'nın adanmış füze gemisi yok (standartta kabul edilen boşluk). |
| missile_ship | Doğu | 1950'ler | Komar ve P-15 füzesi 1960'ta hizmete girdi. |
| missile_ship | Batı | 2010'lar | Batı donanmaları fırkateyn ve korvete geçti; önem ölçütünü karşılayan yeni sınıf yok. |
| submarine | Doğu | 2020'ler | Yasen-M ve seri Lada tekneleri taban kayıtlarda; Çin'in yeni tipleri için hizmet yılı yok. |
| ew | Batı | 1950'ler | Açık kaynak zayıf (standartta kabul edilen boşluk). |
| ew | Doğu | 1950'ler | Açık kaynak zayıf (standartta kabul edilen boşluk). |
| ew | Batı | 1960'lar | Açık kaynak zayıf (standartta kabul edilen boşluk). |
| ew | Doğu | 1960'lar | Açık kaynak zayıf (standartta kabul edilen boşluk). |
| ew | Batı | 1970'ler | Doğrulanabilen kara EW sistemi bulunamadı. |
| ew | Doğu | 1980'ler | Doğrulanabilen kara EW sistemi bulunamadı. |
| ew | Batı | 1990'lar | Doğrulanabilen kara EW sistemi bulunamadı. |
| ew | Batı | 2000'ler | Doğrulanabilen kara EW sistemi bulunamadı. |
| ew | Doğu | 2020'ler | Pole-21, Tirada-2, Palantin gibi sistemlerin yılları çelişkili ya da belirsiz. |
| loitering_munition | Batı | 1950'ler | Seri üretilmiş gezinen mühimmat yok; sınıf 1990'larda Harpy ile doğdu. |
| loitering_munition | Doğu | 1950'ler | Seri üretilmiş gezinen mühimmat yok. |
| loitering_munition | Batı | 1960'lar | Seri üretilmiş gezinen mühimmat yok. |
| loitering_munition | Doğu | 1960'lar | Seri üretilmiş gezinen mühimmat yok. |
| loitering_munition | Batı | 1970'ler | Seri üretilmiş gezinen mühimmat yok. |
| loitering_munition | Doğu | 1970'ler | Seri üretilmiş gezinen mühimmat yok. |
| loitering_munition | Batı | 1980'ler | Harpy'nin ilk testi 1989; doğrulanan ilk teslim 1994 (1990'lar sütunu). |
| loitering_munition | Doğu | 1980'ler | Seri üretilmiş gezinen mühimmat yok. |
| loitering_munition | Doğu | 1990'lar | Doğu'nun yerli gezinen mühimmatı yok; Çin İsrail yapımı Harpy aldı (Batı kaydı). |
| loitering_munition | Doğu | 2000'ler | Hizmet yılı doğrulanan Doğu sistemi yok; ilk yerli sistem ASN-301 (2017). |
| carrier | Doğu | 1950'ler | Sovyetler ve Çin'in uçak gemisi yok. |
| carrier | Doğu | 2000'ler | Yeni Doğu uçak gemisi hizmete girmedi; Liaoning 2012. |

## Kalibrasyonda yapılan değişiklikler

Aşağıdaki değişiklikler araştırma dosyalarına (`docs/katalog/arastirma/`) işlenmedi; `betikler/build.mjs` onları her üretimde `katalog.json` içinde uygular. Veri denetiminin (22 Kasım 2026) araştırma dosyalarında yaptığı düzeltme ve eklemeler `denetim-kara.md`, `denetim-destek.md`, `denetim-hava.md` ve `denetim-savunma-deniz.md` dosyalarındadır. Çapa kayıtların puanlarına dokunulmadı.

### Puan ve çarpan düzeltmeleri

| Kayıt | Kategori | Değişiklik | Değer önce | Değer sonra | Gerekçe |
|---|---|---|---|---|---|
| T-80U (`tank-t-80u`) | tank | armor 62 -> 66, accuracy 62 -> 65 | 61,3 | 62,7 | Aynı kuşak Batı tankları (M1 1980, Leopard 2A4) karşısında zırh ve atış kontrolü düşük kalmıştı; Kontakt-5 ve 1G46 ile blok tarafsızlığı için ölçek eşitlendi. |
| F-15C Eagle (`fighter-f-15c`) | fighter | accuracy 72 -> 66 | 59,5 | 58,7 | 1979 giriş yılı yapılandırmasında aktif radar füzesi yok; isabet 1991 F-16C Blok 50 çapasıyla (75) aynı bantta kalmamalı. Su-27S ile aynı kuşak farkı makul düzeye indi. |
| Bora (Yıldırım-II) (`rocket-artillery-bora`) | rocket_artillery | çarpan 0,8 -> 1 | 50,0 | 62,5 | Rampa başına füze sayısı araştırmada tahminiydi (tek füze, 0,8). Kaynak iki kap gösteriyor; Iskander-M ile aynı kural (iki füzeli rampa 1,0). |
| Tayfun (`rocket-artillery-tayfun`) | rocket_artillery | çarpan 0,8 -> 1 | 52,2 | 65,2 | Rampa başına füze sayısı araştırmada tahminiydi (tek füze, 0,8). Kaynak Blok 1-3 için iki kap gösteriyor; Iskander-M ile aynı kural. |

### Eklenen kayıtlar

Her kategoride en bilinen beş Batı ve beş Doğu sistemi kontrol edildi. Eksik bulunanlar kaynakla eklendi:

| Kayıt | Kategori | Blok | Değer | Gerekçe |
|---|---|---|---|---|
| CH-4B Rainbow (`drone-ch-4b`) | drone | Doğu | 51,9 | Doğu silahlı İHA ihracatının Wing Loong ile birlikte iki ana sisteminden biri (ölçüt 1-2). Araştırmada eksikti. |
| A-6E Intruder (`fighter-a-6e`) | fighter | Batı | 36,8 | Bombardıman araştırmacısı A-6'yı fighter kategorisine bıraktı, fighter dosyasında yoktu. Vietnam'dan Körfez'e ABD donanmasının ana taarruz uçağı. |
| Ohio sınıfı (SSGN dönüşümü) (`submarine-ohio-ssgn`) | submarine | Batı | 84,8 | Standart 1.2 SSGN sınıflarını kapsıyor; Batının tek seyir füzesi denizaltısı sınıfı eksikti (Doğuda Oscar II ve Echo II var). |

### Denetim sonucu değişiklik gerektirmeyenler

- Biçim denetimi: 1002 kaydın hepsi standart 5. bölümdeki sekiz maddeyi geçti (alanlar eksiksiz, puanlar 0-100 tam sayı, blok ve ülke kodu geçerli, yıllar tutarlı, id tekil, en az bir kaynak, çapalar sapmasız). Menzil tavanı aşan ya da çarpan kuralına aykırı kayıt yok.
- Çifte kayıt: aynı adı taşıyan kayıtların hepsi farklı dönem ya da standart 1.5 eşiğini geçen varyant (ABD piyadesi 1950-2024, SAS 1950/1980/2003, Iowa 1943/1982 gibi). Ad benzerliği olan M-30 (Sovyet obüsü) ile M30 (ABD havanı) ve iki Type 63 (Çin zırhlısı ve roketatarı) farklı ekipmandır. Birleştirilecek kayıt çıkmadı.
- Eski kaydın yeni kayıttan yüksek kaldığı çiftler yalnız farklı alt sınıflar arasında (ağır tank ile tekerlekli tank avcısı, Bradley ile MRAP, Kirov ile füze korveti, Akula ile İran kıyı denizaltısı gibi). Aynı alt sınıfta dönem sırasını bozan kayıt yok.
- Iowa (1982 modernizasyonu) değeri Arleigh Burke Flight I'in biraz üstünde kalıyor; standart 2.2 zırhlı savaş gemisine 85 zırh öngördüğü için bilinçli bir sonuç olarak bırakıldı.
- NASAMS çarpanı veri denetiminde 1,1 oldu (KARARLAR: 1994 bataryasının hazır füze sayısı); 1994 NASAMS (71,6) PAC-2'nin (72,5) altında.

## Kararlar ve veri denetimi

Araştırmacıların açık bıraktığı noktalar `KARARLAR.md` içinde karara bağlandı; veri denetimi kararları araştırma dosyalarına işledi:

- T-14 Armata (tank) ve J-35A (fighter) kalır; tanımlarında seri teslimatın sınırlı ya da yeni olduğu yazılı.
- Blok: Ukrayna sistemleri (Stugna-P, BTR-4, 2S22 Bohdana, Ukrayna FPV İHA'sı, Bukovel-AD) Batı, köken UA; PZR Grom Batı; Kuzey İttifakı Batı; Venezuela Bolivarcı Milisi Doğu.
- Köken: Jaguar GB, Tiger FR, Roland FR, Sa'ar 6 IL, JF-17 CN (Doğu), LAV-25 CA.
- Besic gönüllüsü (İran-Irak Savaşı, 1980'ler): `exclude: true` ile işaretli. Katalogda çapa ve ölçek örneği olarak durur, uygulama kopyasına (`public/data/katalog.json`) girmez.
- RPL-20 (machine_gun) ve KN-25 (rocket_artillery) kalır; tanımlarında teslimat beyanlarının çelişkili olduğu yazılı.
- Tek kaynaklı kayıt sayısı 477'den 2 oldu. Kalanlarda ikinci kaynağın neden bulunamadığı `rationale` alanında ve denetim raporlarında yazılı.

## Kategori sıralamaları

### infantry (Piyade)

39 kayıt: Batı 21, Doğu 18.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | ABD 75. Ranger Alayı (2000'ler) | Batı | US | 2001-hizmette | 82,8 | A |
| 2 | ABD piyadesi (XM7, termal gece görüş, 2020'ler) | Batı | US | 2024-hizmette | 80,1 | A |
| 3 | ABD piyadesi (M4A1, plakalı yelek, 2010'lar) | Batı | US | 2010-hizmette | 77,1 | A |
| 4 | ABD deniz piyadesi (Felluce, 2000'ler) | Batı | US | 2004-hizmette | 74,8 | A |
| 5 | İngiliz piyadesi (SA80A2, Afganistan, 2000'ler) | Batı | GB | 2006-2014 | 71,5 | B |
| 6 | Alman piyadesi (G36, IdZ-ES, 2010'lar) | Batı | DE | 2012-hizmette | 71,3 | B |
| 7 | İsrail piyadesi (Tavor, 2000'ler) | Batı | IL | 2006-hizmette | 70,6 | B |
| 8 | Rus hava indirme askeri (VDV, 2010'lar) | Doğu | RU | 2014-hizmette | 70,0 | B |
| 9 | Çin piyadesi (QBZ-191, 2020'ler) | Doğu | CN | 2019-hizmette | 68,3 | B |
| 10 | Ukrayna mekanize piyadesi (Batı teçhizatlı, 2023) | Batı | UA | 2023-hizmette | 68,2 | B |
| 11 | Rus motorlu piyade (AK-12, Ratnik, 2020'ler) | Doğu | RU | 2020-hizmette | 66,5 | B |
| 12 | Türk piyadesi (MPT-76, 2010'lar) | Batı | TR | 2017-hizmette | 66,4 | B |
| 13 | ABD piyadesi (M16A2, Körfez Savaşı, 1990'lar) | Batı | US | 1991-2001 | 60,2 | B |
| 14 | İngiliz Paraşüt Alayı askeri (Falkland, 1980'ler) | Batı | GB | 1982-1990 | 57,5 | C |
| 15 | ABD piyadesi (M16A2, 1980'ler) | Batı | US | 1984-1991 | 55,5 | C |
| 16 | Rus sözleşmeli piyade (Gürcistan Savaşı, 2000'ler) | Doğu | RU | 2008-2014 | 53,3 | C |
| 17 | Sovyet hava indirme askeri (VDV, 1970-80'ler) | Doğu | SU | 1970-1991 | 53,2 | C |
| 18 | Güney Kore piyadesi (K2, 1980'ler) | Batı | KR | 1985-hizmette | 52,3 | C |
| 19 | Çin piyadesi (QBZ-95, 1990-2000'ler) | Doğu | CN | 1997-hizmette | 49,9 | C |
| 20 | Rus seferber askeri (2022) | Doğu | RU | 2022-hizmette | 49,7 | C |
| 21 | Kuzey Kore askeri (Kursk, 2024) | Doğu | KP | 2024-hizmette | 48,4 | C |
| 22 | Vietnam Halk Ordusu askeri (1960-70'ler) | Doğu | VN | 1965-1975 | 47,9 | C |
| 23 | Sovyet motorlu piyade (AK-74, 1980'ler) | Doğu | SU | 1980-1991 | 47,8 | C |
| 24 | İsrail piyadesi (FN FAL, Altı Gün Savaşı, 1960'lar) | Batı | IL | 1967-1973 | 47,6 | C |
| 25 | ABD piyadesi (M16, Vietnam, 1960'lar) | Batı | US | 1965-1973 | 46,4 | C |
| 26 | Batı Alman Panzergrenadier (G3, 1960-80'ler) | Batı | DE | 1960-1997 | 46,1 | C |
| 27 | Doğu Alman motorlu tüfek askeri (NVA, 1970-80'ler) | Doğu | DD | 1974-1990 | 45,5 | C |
| 28 | Fransız Yabancı Lejyonu askeri (Çinhindi ve Cezayir, 1950'ler) | Batı | FR | 1950-1962 | 44,8 | C |
| 29 | Türk piyadesi (G3, 1970-80'ler) | Batı | TR | 1974-2000 | 43,4 | D |
| 30 | ABD deniz piyadesi (Kore, 1950'ler) | Batı | US | 1950-1960 | 43,3 | D |
| 31 | Sovyet motorlu tüfek askeri (AKM, 1960'lar) | Doğu | SU | 1962-1979 | 41,7 | D |
| 32 | Rus zorunlu askeri (Çeçenya, 1990'lar) | Doğu | RU | 1994-1999 | 41,0 | D |
| 33 | İran ordusu piyadesi (İran-Irak Savaşı, 1980'ler) | Doğu | IR | 1980-1988 | 40,9 | D |
| 34 | İngiliz piyadesi (L1A1 SLR, 1950-60'lar) | Batı | GB | 1954-1985 | 39,5 | D |
| 35 | Çin Halk Gönüllü Ordusu askeri (Kore, 1950'ler) | Doğu | CN | 1950-1958 | 36,9 | D |
| 36 | ABD piyadesi (M1 Garand, 1950'ler) | Batı | US | 1950-1964 | 36,6 | D |
| 37 | Çin piyadesi (Type 56, Çin-Vietnam Savaşı, 1970'ler) | Doğu | CN | 1979-1990 | 36,2 | D |
| 38 | Kore Halk Ordusu askeri (1950'ler) | Doğu | KP | 1950-1953 | 34,5 | D |
| 39 | Sovyet tüfekçi (SKS/AK-47, 1950'ler) | Doğu | SU | 1949-1962 | 33,8 | D |

### militia (Milis)

24 kayıt: Batı 13, Doğu 11.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | Ukrayna Bölgesel Savunma gönüllüsü (2022) | Batı | UA | 2022-hizmette | 61,3 | B |
| 2 | Estonya Savunma Birliği gönüllüsü (Kaitseliit, 2010'lar) | Batı | EE | 2010-hizmette | 59,2 | B |
| 3 | Polonya Bölgesel Savunma askeri (WOT, 2010'lar) | Batı | PL | 2017-hizmette | 58,2 | B |
| 4 | Peşmerge (Kürdistan Bölgesel Yönetimi, 2014) | Batı | IQ | 2014-hizmette | 53,9 | C |
| 5 | Viet Cong yerel gerillası (1960'lar) | Doğu | VN | 1960-1976 | 50,5 | C |
| 6 | Letonya Ulusal Muhafızı (Zemessardze, 1990'lar) | Batı | LV | 1991-hizmette | 50,3 | C |
| 7 | Afgan mücahit savaşçısı (1980'ler) | Batı | AF | 1979-1992 | 50,3 | C |
| 8 | Rus BARS gönüllü yedek askeri (2022) | Doğu | RU | 2022-hizmette | 49,5 | C |
| 9 | Viet Minh bölge gerillası (1950'ler) | Doğu | VN | 1950-1954 | 48,9 | C |
| 10 | Kuzey İttifakı savaşçısı (Afganistan, 1990'lar) | Batı | AF | 1996-2001 | 45,8 | C |
| 11 | Suriye Ulusal Savunma Kuvvetleri milisi (2010'lar) | Doğu | SY | 2012-2024 | 45,6 | C |
| 12 | Küba Bölgesel Birlikler Milisi (MTT, 1980'ler) | Doğu | CU | 1980-hizmette | 44,2 | C |
| 13 | Dhofar fırka savaşçısı (Umman, 1970'ler) | Batı | OM | 1970-1976 | 44,2 | C |
| 14 | Türk köy korucusu (1980'ler) | Batı | TR | 1985-hizmette | 43,8 | D |
| 15 | İsveç Ev Muhafızı (Hemvärnet, 1950'ler) | Batı | SE | 1940-hizmette | 43,5 | D |
| 16 | Irak Uyanış milisi (Sahve, 2000'ler) | Batı | IQ | 2006-2013 | 43,1 | D |
| 17 | Güney Kore Vatan Yedek Kuvvetleri milisi (1960'lar) | Batı | KR | 1968-hizmette | 41,9 | D |
| 18 | Besic gönüllüsü (İran-Irak Savaşı, 1980'ler) | Doğu | IR | 1980-1988 | 40,2 | D |
| 19 | Doğu Alman İşçi Sınıfı Muharebe Grupları üyesi (1950-80'ler) | Doğu | DD | 1953-1990 | 38,7 | D |
| 20 | Venezuela Bolivarcı Milisi (2000'ler) | Doğu | VE | 2008-hizmette | 37,8 | D |
| 21 | Güney Vietnam Bölge ve Halk Kuvvetleri milisi (1960'lar) | Batı | VN | 1964-1975 | 37,2 | D |
| 22 | Kuzey Kore İşçi-Köylü Kızıl Muhafızı (1960'lar) | Doğu | KP | 1959-hizmette | 36,8 | D |
| 23 | Afgan Sarandoy milisi (1970-80'ler) | Doğu | AF | 1978-1992 | 34,5 | D |
| 24 | Çin halk milisi (Minbing, 1950-60'lar) | Doğu | CN | 1950-hizmette | 32,0 | D |

### special_forces (Özel kuvvetler)

25 kayıt: Batı 15, Doğu 10.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | ABD Delta Force (2010'lar) | Batı | US | 2010-hizmette | 90,7 | S |
| 2 | İngiliz SAS (Irak, 2000'ler) | Batı | GB | 2003-2009 | 87,0 | S |
| 3 | Rus Özel Harekât Kuvvetleri (SSO, 2010'lar) | Doğu | RU | 2013-hizmette | 83,3 | A |
| 4 | ABD Yeşil Bereliler (Afganistan, 2000'ler) | Batı | US | 2001-2021 | 80,4 | A |
| 5 | Ukrayna HUR özel harekât birimleri (2022) | Batı | UA | 2022-hizmette | 78,6 | A |
| 6 | FSB Alfa Grubu (2000'ler) | Doğu | RU | 2000-hizmette | 77,3 | A |
| 7 | Ukrayna Özel Harekât Kuvvetleri (SSO, 2010'lar) | Batı | UA | 2016-hizmette | 76,0 | A |
| 8 | Rus GRU Spetsnaz (Ukrayna, 2020'ler) | Doğu | RU | 2022-hizmette | 74,5 | A |
| 9 | Alman KSK (1990'lar) | Batı | DE | 1996-hizmette | 73,9 | A |
| 10 | Polonya GROM (1990'lar) | Batı | PL | 1990-hizmette | 72,0 | A |
| 11 | İngiliz SAS (1980'ler) | Batı | GB | 1980-2000 | 71,1 | B |
| 12 | Türk Özel Kuvvetler Komutanlığı, Bordo Bereliler (1990'lar) | Batı | TR | 1992-hizmette | 70,5 | B |
| 13 | ABD Delta Force (1970-80'ler) | Batı | US | 1977-1990 | 68,9 | B |
| 14 | Çin ÇHKO özel harekât kuvvetleri (2000'ler) | Doğu | CN | 2005-hizmette | 67,2 | B |
| 15 | KGB Alfa Grubu (1970-80'ler) | Doğu | SU | 1974-1991 | 65,5 | B |
| 16 | Rus GRU Spetsnaz (Çeçenya, 1990'lar) | Doğu | RU | 1994-2002 | 65,4 | B |
| 17 | Batı Alman GSG 9 (1970'ler) | Batı | DE | 1972-1990 | 65,1 | B |
| 18 | Sovyet GRU Spetsnaz (1980'ler) | Doğu | SU | 1980-1991 | 64,3 | B |
| 19 | ABD Donanması SEAL'leri (Vietnam, 1960'lar) | Batı | US | 1962-1975 | 62,8 | B |
| 20 | İsrail Sayeret Matkal (1950-70'ler) | Batı | IL | 1957-1980 | 62,1 | B |
| 21 | İngiliz SAS (Malaya, 1950'ler) | Batı | GB | 1950-1962 | 59,6 | B |
| 22 | ABD Özel Kuvvetleri, Yeşil Bereliler (1960'lar) | Batı | US | 1952-1975 | 58,4 | B |
| 23 | Kuzey Kore özel kuvvetleri (Kursk, 2024) | Doğu | KP | 2024-hizmette | 57,2 | C |
| 24 | Kuzey Kore 124. Birlik komandosu (1960'lar) | Doğu | KP | 1968-1972 | 56,9 | C |
| 25 | Sovyet GRU Spetsnaz (1950-60'lar) | Doğu | SU | 1950-1970 | 55,3 | C |

### machine_gun (Makineli tüfek)

38 kayıt: Batı 18, Doğu 20.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | Kongsberg Protector / CROWS (M2HB ile) | Batı | NO | 2004-hizmette | 65,9 | B |
| 2 | XM250 (6,8 mm) | Batı | US | 2024-hizmette | 59,9 | B |
| 3 | M134 Minigun (7,62 mm) | Batı | US | 1963-hizmette | 59,3 | B |
| 4 | Kord 6P58 (12,7 mm) | Doğu | RU | 1998-hizmette | 59,0 | B |
| 5 | QJZ-171 (12,7 mm) | Doğu | CN | 2020-hizmette | 58,4 | B |
| 6 | KPV / KPVT (14,5 mm) | Doğu | SU | 1949-hizmette | 58,1 | B |
| 7 | HK MG5 (7,62 mm) | Batı | DE | 2015-hizmette | 56,5 | C |
| 8 | NSV Utyos (12,7 mm) | Doğu | SU | 1971-hizmette | 56,4 | C |
| 9 | QJZ-89 (12,7 mm) | Doğu | CN | 1989-hizmette | 56,3 | C |
| 10 | MG3 (7,62 mm) | Batı | DE | 1959-hizmette | 55,5 | C |
| 11 | QJY-201 (7,62 mm) | Doğu | CN | 2021-hizmette | 55,1 | C |
| 12 | Negev NG7 (7,62 mm) | Batı | IL | 2012-hizmette | 55,0 | C |
| 13 | M2HB Browning (12,7 mm) | Batı | US | 1933-hizmette | 54,1 | C |
| 14 | Mk 48 (7,62 mm) | Batı | US | 2003-hizmette | 54,0 | C |
| 15 | Type 77 (12,7 mm) | Doğu | CN | 1977-hizmette | 53,6 | C |
| 16 | HK MG4 (5,56 mm) | Batı | DE | 2005-hizmette | 53,4 | C |
| 17 | PKP Pecheneg (7,62 mm) | Doğu | RU | 2001-hizmette | 53,4 | C |
| 18 | FN MAG (7,62 mm) | Batı | BE | 1958-hizmette | 51,8 | C |
| 19 | DShKM (12,7 mm) | Doğu | SU | 1946-hizmette | 51,5 | C |
| 20 | RPL-20 (5,45 mm) | Doğu | RU | 2025-hizmette | 51,2 | C |
| 21 | IWI Negev (5,56 mm) | Batı | IL | 1997-hizmette | 51,2 | C |
| 22 | PKM (7,62 mm) | Doğu | SU | 1969-hizmette | 50,9 | C |
| 23 | vz. 59 (7,62 mm) | Doğu | CS | 1959-hizmette | 50,6 | C |
| 24 | AA-52 (7,5 mm) | Batı | FR | 1952-hizmette | 50,0 | C |
| 25 | FN Minimi / M249 (5,56 mm) | Batı | BE | 1980-hizmette | 49,9 | C |
| 26 | QJY-88 (5,8 mm) | Doğu | CN | 1999-hizmette | 49,3 | C |
| 27 | M60 (7,62 mm) | Batı | US | 1957-hizmette | 48,6 | C |
| 28 | Daewoo K3 (5,56 mm) | Batı | KR | 1991-hizmette | 48,0 | C |
| 29 | Type 67 (7,62 mm) | Doğu | CN | 1967-hizmette | 47,6 | C |
| 30 | SG-43 / SGM Goryunov (7,62 mm) | Doğu | SU | 1943-hizmette | 47,4 | C |
| 31 | M1919A4/A6 Browning (7,62 mm) | Batı | US | 1943-hizmette | 46,8 | C |
| 32 | RPK-16 (5,45 mm) | Doğu | RU | 2018-hizmette | 46,4 | C |
| 33 | Type 62 (7,62 mm) | Batı | JP | 1962-hizmette | 44,6 | C |
| 34 | RP-46 (7,62 mm) | Doğu | SU | 1946-hizmette | 44,3 | C |
| 35 | RPD (7,62 mm) | Doğu | SU | 1944-hizmette | 43,9 | D |
| 36 | RPK-74 (5,45 mm) | Doğu | SU | 1974-hizmette | 41,5 | D |
| 37 | RPK (7,62 mm) | Doğu | SU | 1959-hizmette | 41,4 | D |
| 38 | Bren (7,7 mm ve L4 7,62 mm) | Batı | GB | 1938-hizmette | 40,7 | D |

### atgm (Tanksavar füzesi)

48 kayıt: Batı 28, Doğu 20.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | FGM-148 Javelin | Batı | US | 1996-hizmette | 78,5 | A |
| 2 | Akeron MP (MMP) | Batı | FR | 2018-hizmette | 77,6 | A |
| 3 | HJ-12 (Hongjian-12) | Doğu | CN | 2021-hizmette | 75,6 | A |
| 4 | AT-1K Raybolt (Hyungung) | Batı | KR | 2017-hizmette | 75,4 | A |
| 5 | KARAOK | Batı | TR | 2022-hizmette | 74,0 | A |
| 6 | Kornet-D (Tigr-M üstünde) | Doğu | RU | 2019-hizmette | 72,1 | A |
| 7 | OMTAS | Batı | TR | 2017-hizmette | 71,8 | B |
| 8 | Spike-LR | Batı | IL | 1997-hizmette | 71,7 | B |
| 9 | Type 01 LMAT | Batı | JP | 2001-hizmette | 71,1 | B |
| 10 | 9K123 Khrizantema-S | Doğu | RU | 2005-hizmette | 70,6 | B |
| 11 | Almas (kara konuşlu) | Doğu | IR | 2021-hizmette | 69,7 | B |
| 12 | Stugna-P (Skif) | Batı | UA | 2011-hizmette | 69,6 | B |
| 13 | MBDA Enforcer | Batı | DE | 2024-hizmette | 69,4 | B |
| 14 | 9M133 Kornet | Doğu | RU | 1998-hizmette | 67,6 | B |
| 15 | NLAW | Batı | SE | 2009-hizmette | 66,2 | B |
| 16 | BGM-71F TOW-2B | Batı | US | 1992-hizmette | 66,0 | B |
| 17 | Dehlavieh | Doğu | IR | 2012-hizmette | 65,0 | B |
| 18 | HJ-9 (Hongjian-9) | Doğu | CN | 1999-hizmette | 61,1 | B |
| 19 | MILAN 3 | Batı | FR | 1996-hizmette | 60,6 | B |
| 20 | BGM-71D/E TOW-2/2A | Batı | US | 1983-hizmette | 59,0 | B |
| 21 | 9K113M Konkurs-M | Doğu | SU | 1991-hizmette | 58,1 | B |
| 22 | RBS 56 BILL | Batı | SE | 1988-hizmette | 57,6 | C |
| 23 | 9K115-2 Metis-M | Doğu | RU | 1992-hizmette | 57,5 | C |
| 24 | Eryx | Batı | FR | 1994-hizmette | 55,6 | C |
| 25 | Type 87 Chu-MAT | Batı | JP | 1987-hizmette | 55,5 | C |
| 26 | 9K114 Shturm-S (9P149) | Doğu | SU | 1979-hizmette | 54,8 | C |
| 27 | HOT | Batı | FR | 1974-hizmette | 54,5 | C |
| 28 | M901 ITV | Batı | US | 1979-hizmette | 53,8 | C |
| 29 | MILAN | Batı | FR | 1972-hizmette | 52,5 | C |
| 30 | 9K113 Konkurs | Doğu | SU | 1974-hizmette | 51,6 | C |
| 31 | BGM-71A TOW | Batı | US | 1970-hizmette | 51,2 | C |
| 32 | HJ-8 (Hongjian-8) | Doğu | CN | 1985-hizmette | 51,1 | C |
| 33 | 9P148 Konkurs (BRDM-2) | Doğu | SU | 1977-hizmette | 51,1 | C |
| 34 | Toophan | Doğu | IR | 1987-hizmette | 49,3 | C |
| 35 | 9K111 Fagot | Doğu | SU | 1970-hizmette | 49,0 | C |
| 36 | 9K115 Metis | Doğu | SU | 1979-hizmette | 48,1 | C |
| 37 | Type 79 Jyu-MAT | Batı | JP | 1979-hizmette | 47,7 | C |
| 38 | Swingfire | Batı | GB | 1969-2005 | 46,3 | C |
| 39 | M47 Dragon | Batı | US | 1975-2001 | 45,5 | C |
| 40 | HJ-73 (Hongjian-73) | Doğu | CN | 1979-hizmette | 39,5 | D |
| 41 | 9M14 Malyutka | Doğu | SU | 1963-hizmette | 38,3 | D |
| 42 | Vickers Vigilant | Batı | GB | 1963-1975 | 37,0 | D |
| 43 | 3M11 Falanga | Doğu | SU | 1960-hizmette | 35,3 | D |
| 44 | Bölkow Cobra | Batı | DE | 1960-1980 | 35,1 | D |
| 45 | Nord SS.11 | Batı | FR | 1956-1985 | 33,5 | D |
| 46 | ENTAC | Batı | FR | 1957-1980 | 32,9 | D |
| 47 | 3M6 Shmel | Doğu | SU | 1960-1980 | 30,7 | D |
| 48 | Nord SS.10 | Batı | FR | 1955-1963 | 30,0 | D |

### tank (Tank)

76 kayıt: Batı 44, Doğu 32.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | M1A2 SEPv3 | Batı | US | 2020-hizmette | 89,4 | S |
| 2 | T-14 Armata | Doğu | RU | 2021-hizmette | 84,9 | A |
| 3 | Merkava Barak | Batı | IL | 2023-hizmette | 82,8 | A |
| 4 | Leopard 2A7 | Batı | DE | 2014-hizmette | 81,9 | A |
| 5 | K2 Black Panther | Batı | KR | 2014-hizmette | 81,2 | A |
| 6 | Altay T1 | Batı | TR | 2025-hizmette | 79,5 | A |
| 7 | Merkava Mk 4 | Batı | IL | 2004-hizmette | 77,7 | A |
| 8 | Leopard 2A6 | Batı | DE | 2001-hizmette | 77,5 | A |
| 9 | T-90M | Doğu | RU | 2020-hizmette | 77,3 | A |
| 10 | M1A2 Abrams | Batı | US | 1992-hizmette | 76,1 | A |
| 11 | Type 10 | Batı | JP | 2012-hizmette | 76,0 | A |
| 12 | Type 99A | Doğu | CN | 2011-hizmette | 75,4 | A |
| 13 | Challenger 2 | Batı | GB | 1998-hizmette | 73,7 | A |
| 14 | Leclerc | Batı | FR | 1992-hizmette | 73,4 | A |
| 15 | BM Oplot | Batı | UA | 2009-hizmette | 71,9 | B |
| 16 | M1A1 Abrams | Batı | US | 1985-hizmette | 71,2 | B |
| 17 | Leopard 2A4 | Batı | DE | 1985-hizmette | 70,1 | B |
| 18 | T-72B3M | Doğu | RU | 2017-hizmette | 68,3 | B |
| 19 | T-80BVM | Doğu | RU | 2017-hizmette | 67,7 | B |
| 20 | T-90A | Doğu | RU | 2004-hizmette | 67,0 | B |
| 21 | Type 99 | Doğu | CN | 2001-hizmette | 67,0 | B |
| 22 | Type 90 | Batı | JP | 1990-hizmette | 66,4 | B |
| 23 | M1 Abrams | Batı | US | 1980-hizmette | 64,8 | B |
| 24 | Merkava Mk 3 | Batı | IL | 1989-hizmette | 64,1 | B |
| 25 | T-84 | Batı | UA | 1999-hizmette | 63,9 | B |
| 26 | Challenger 1 | Batı | GB | 1983-2022 | 63,1 | B |
| 27 | T-80U | Doğu | SU | 1985-hizmette | 62,7 | B |
| 28 | Type 96B | Doğu | CN | 2016-hizmette | 62,5 | B |
| 29 | T-90 | Doğu | RU | 1992-hizmette | 60,9 | B |
| 30 | T-72B3 | Doğu | RU | 2012-hizmette | 60,8 | B |
| 31 | Karrar | Doğu | IR | 2020-hizmette | 60,2 | B |
| 32 | BM Bulat | Batı | UA | 2005-hizmette | 60,2 | B |
| 33 | C1 Ariete | Batı | IT | 1995-hizmette | 60,2 | B |
| 34 | K1 | Batı | KR | 1987-hizmette | 59,8 | B |
| 35 | M60T Sabra | Batı | IL | 2007-hizmette | 56,9 | C |
| 36 | PT-91 Twardy | Doğu | PL | 1995-hizmette | 55,3 | C |
| 37 | T-72B | Doğu | SU | 1985-hizmette | 54,3 | C |
| 38 | Centauro II | Batı | IT | 2021-hizmette | 54,2 | C |
| 39 | T-64BV | Doğu | SU | 1985-hizmette | 53,5 | C |
| 40 | T-80B | Doğu | SU | 1978-hizmette | 53,3 | C |
| 41 | Type 96 | Doğu | CN | 1997-hizmette | 53,2 | C |
| 42 | Type 15 | Doğu | CN | 2018-hizmette | 51,3 | C |
| 43 | M-84 | Doğu | YU | 1984-hizmette | 49,5 | C |
| 44 | T-72A | Doğu | SU | 1979-hizmette | 48,9 | C |
| 45 | Merkava Mk 1 | Batı | IL | 1979-hizmette | 48,7 | C |
| 46 | M60A3 | Batı | US | 1978-hizmette | 46,5 | C |
| 47 | Leopard 1A5 | Batı | DE | 1987-hizmette | 45,6 | C |
| 48 | T-64A | Doğu | SU | 1969-hizmette | 45,4 | C |
| 49 | Chieftain | Batı | GB | 1966-hizmette | 42,8 | D |
| 50 | T-72 Ural | Doğu | SU | 1973-hizmette | 42,6 | D |
| 51 | 2S25 Sprut-SD | Doğu | RU | 2005-hizmette | 42,4 | D |
| 52 | B1 Centauro | Batı | IT | 1991-hizmette | 42,3 | D |
| 53 | T-62M | Doğu | SU | 1983-hizmette | 42,1 | D |
| 54 | Strv 103 | Batı | SE | 1967-1997 | 40,9 | D |
| 55 | M48A5 | Batı | US | 1975-hizmette | 38,8 | D |
| 56 | M60A1 | Batı | US | 1962-hizmette | 38,7 | D |
| 57 | Leopard 1 | Batı | DE | 1965-hizmette | 38,4 | D |
| 58 | Type 74 | Batı | JP | 1975-2024 | 38,1 | D |
| 59 | T-10M | Doğu | SU | 1957-1996 | 35,9 | D |
| 60 | T-62 | Doğu | SU | 1961-hizmette | 35,7 | D |
| 61 | AMX-30 | Batı | FR | 1966-hizmette | 34,1 | D |
| 62 | M48 Patton | Batı | US | 1953-hizmette | 32,6 | D |
| 63 | Centurion Mk 3 | Batı | GB | 1948-hizmette | 32,6 | D |
| 64 | Type 69 | Doğu | CN | 1972-hizmette | 32,2 | D |
| 65 | T-55 | Doğu | SU | 1958-hizmette | 30,9 | D |
| 66 | M47 Patton | Batı | US | 1952-hizmette | 30,8 | D |
| 67 | Type 61 | Batı | JP | 1961-2000 | 29,1 | E |
| 68 | Type 59 | Doğu | CN | 1959-hizmette | 28,8 | E |
| 69 | M4A3E8 Sherman | Batı | US | 1944-2018 | 26,4 | E |
| 70 | M551 Sheridan | Batı | US | 1967-1996 | 26,3 | E |
| 71 | T-34-85 | Doğu | SU | 1944-hizmette | 24,8 | E |
| 72 | AMX-13 | Batı | FR | 1953-hizmette | 23,8 | E |
| 73 | M41 Walker Bulldog | Batı | US | 1953-hizmette | 22,4 | E |
| 74 | Type 62 hafif tankı (WZ131) | Doğu | CN | 1963-hizmette | 21,9 | E |
| 75 | FV101 Scorpion | Batı | GB | 1973-hizmette | 21,6 | E |
| 76 | PT-76 | Doğu | SU | 1951-hizmette | 19,8 | E |

### ifv (Zırhlı personel / muharebe aracı)

71 kayıt: Batı 44, Doğu 27.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | Puma | Batı | DE | 2015-hizmette | 77,6 | A |
| 2 | Lynx KF41 | Batı | DE | 2022-hizmette | 72,8 | A |
| 3 | Namer | Batı | IL | 2008-hizmette | 60,2 | B |
| 4 | CV90 | Batı | SE | 1994-hizmette | 59,7 | B |
| 5 | ZBD-04A | Doğu | CN | 2011-hizmette | 59,5 | B |
| 6 | M2A2 Bradley | Batı | US | 1988-hizmette | 58,3 | B |
| 7 | K21 | Batı | KR | 2009-hizmette | 58,0 | B |
| 8 | Eitan | Batı | IL | 2023-hizmette | 57,9 | C |
| 9 | Boxer | Batı | DE | 2011-hizmette | 56,3 | C |
| 10 | Type 19 | Doğu | CN | 2023-hizmette | 55,9 | C |
| 11 | BMP-3 | Doğu | SU | 1987-hizmette | 54,6 | C |
| 12 | Stryker Dragoon | Batı | US | 2018-hizmette | 54,5 | C |
| 13 | BMP-2M Berezhok | Doğu | RU | 2019-hizmette | 54,0 | C |
| 14 | BMD-4M | Doğu | RU | 2015-hizmette | 54,0 | C |
| 15 | VBCI | Batı | FR | 2008-hizmette | 53,2 | C |
| 16 | ZBD-04 | Doğu | CN | 1999-hizmette | 53,2 | C |
| 17 | M2 Bradley | Batı | US | 1981-hizmette | 52,8 | C |
| 18 | Dardo | Batı | IT | 1998-hizmette | 51,5 | C |
| 19 | ZBD-05 | Doğu | CN | 2005-hizmette | 51,0 | C |
| 20 | Patria AMV | Batı | FI | 2004-hizmette | 50,7 | C |
| 21 | BTR-4 | Batı | UA | 2009-hizmette | 49,8 | C |
| 22 | Type 89 | Batı | JP | 1989-hizmette | 49,3 | C |
| 23 | Warrior | Batı | GB | 1987-hizmette | 49,3 | C |
| 24 | ZBL-08 | Doğu | CN | 2008-hizmette | 48,6 | C |
| 25 | Marder 1 | Batı | DE | 1971-hizmette | 46,6 | C |
| 26 | BMP-2 | Doğu | SU | 1980-hizmette | 45,4 | C |
| 27 | BTR-82A | Doğu | RU | 2013-hizmette | 45,3 | C |
| 28 | BMD-3 | Doğu | RU | 1990-hizmette | 44,5 | C |
| 29 | VBMR Griffon | Batı | FR | 2019-hizmette | 44,0 | C |
| 30 | AMPV | Batı | US | 2023-hizmette | 43,8 | D |
| 31 | LAV-25 | Batı | CA | 1983-hizmette | 43,5 | D |
| 32 | ACV | Batı | US | 2020-hizmette | 42,5 | D |
| 33 | Achzarit | Batı | IL | 1988-hizmette | 42,1 | D |
| 34 | BTR-80A | Doğu | RU | 1994-hizmette | 41,4 | D |
| 35 | Stryker ICV | Batı | US | 2002-hizmette | 41,2 | D |
| 36 | AMX-10P | Batı | FR | 1973-hizmette | 40,6 | D |
| 37 | BMP-1 | Doğu | SU | 1966-hizmette | 40,0 | D |
| 38 | WZ551 | Doğu | CN | 1990-hizmette | 39,1 | D |
| 39 | FNSS ACV-15 | Batı | TR | 1992-hizmette | 38,6 | D |
| 40 | AIFV | Batı | US | 1977-hizmette | 36,9 | D |
| 41 | BMD-1 | Doğu | SU | 1969-hizmette | 36,0 | D |
| 42 | MaxxPro | Batı | US | 2007-hizmette | 35,2 | D |
| 43 | Type 96 APC | Batı | JP | 1996-hizmette | 35,1 | D |
| 44 | BMC Kirpi | Batı | TR | 2009-hizmette | 34,6 | D |
| 45 | BTR-80 | Doğu | SU | 1986-hizmette | 34,3 | D |
| 46 | Schützenpanzer HS.30 | Batı | DE | 1960-1983 | 34,0 | D |
| 47 | Wiesel 1 | Batı | DE | 1990-hizmette | 33,7 | D |
| 48 | Pbv 302 | Batı | SE | 1966-hizmette | 33,0 | D |
| 49 | BTR-70 | Doğu | SU | 1972-hizmette | 32,7 | D |
| 50 | VAB | Batı | FR | 1976-hizmette | 31,6 | D |
| 51 | TPz Fuchs | Batı | DE | 1979-hizmette | 31,3 | D |
| 52 | BTR-60PB | Doğu | SU | 1966-hizmette | 31,3 | D |
| 53 | Panhard AML | Batı | FR | 1961-hizmette | 31,1 | D |
| 54 | OT-64 SKOT | Doğu | CS | 1963-hizmette | 31,0 | D |
| 55 | K200 | Batı | KR | 1985-hizmette | 30,3 | D |
| 56 | FV432 | Batı | GB | 1963-hizmette | 30,1 | D |
| 57 | GAZ Tigr | Doğu | RU | 2005-hizmette | 29,8 | E |
| 58 | M113A1 | Batı | US | 1964-hizmette | 29,8 | E |
| 59 | BRDM-2 | Doğu | SU | 1962-hizmette | 29,7 | E |
| 60 | M1114 HMMWV | Batı | US | 1996-hizmette | 29,6 | E |
| 61 | V-100 Commando | Batı | US | 1964-hizmette | 28,5 | E |
| 62 | AMX-VCI | Batı | FR | 1957-hizmette | 27,3 | E |
| 63 | BTR-D | Doğu | SU | 1974-hizmette | 27,0 | E |
| 64 | FV603 Saracen | Batı | GB | 1952-hizmette | 27,0 | E |
| 65 | MT-LB | Doğu | SU | 1970-hizmette | 25,7 | E |
| 66 | M59 | Batı | US | 1954-1989 | 25,1 | E |
| 67 | Ferret | Batı | GB | 1952-hizmette | 24,7 | E |
| 68 | BTR-50P | Doğu | SU | 1954-hizmette | 24,0 | E |
| 69 | Type 63 | Doğu | CN | 1964-hizmette | 23,5 | E |
| 70 | BTR-152 | Doğu | SU | 1950-hizmette | 22,7 | E |
| 71 | BTR-40 | Doğu | SU | 1950-1989 | 22,1 | E |

### artillery (Obüs / topçu)

49 kayıt: Batı 27, Doğu 22.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | RCH 155 (155 mm, tekerlekli) | Batı | DE | 2025-hizmette | 84,2 | A |
| 2 | PzH 2000 (155 mm) | Batı | DE | 1998-hizmette | 82,4 | A |
| 3 | 2S35 Koalitsiya-SV (152 mm) | Doğu | RU | 2023-hizmette | 80,5 | A |
| 4 | Archer (155 mm, tekerlekli) | Batı | SE | 2016-hizmette | 79,0 | A |
| 5 | AHS Krab (155 mm) | Batı | PL | 2016-hizmette | 76,0 | A |
| 6 | PLZ-05 (155 mm) | Doğu | CN | 2008-hizmette | 74,5 | A |
| 7 | K9 Thunder (155 mm) | Batı | KR | 1999-hizmette | 74,2 | A |
| 8 | T-155 Fırtına (155 mm) | Batı | TR | 2004-hizmette | 73,5 | A |
| 9 | Zuzana 2 (155 mm, tekerlekli) | Batı | SK | 2019-hizmette | 72,1 | A |
| 10 | CAESAR (155 mm, kamyon üstü) | Batı | FR | 2008-hizmette | 71,0 | B |
| 11 | 2S19M2 Msta-S (152 mm) | Doğu | RU | 2013-hizmette | 70,9 | B |
| 12 | PCL-181 (155 mm, kamyon üstü) | Doğu | CN | 2020-hizmette | 70,1 | B |
| 13 | M109A7 Paladin (155 mm) | Batı | US | 2015-hizmette | 67,8 | B |
| 14 | 2S22 Bohdana (155 mm, tekerlekli) | Batı | UA | 2023-hizmette | 66,6 | B |
| 15 | 2S43 Malva (152 mm, tekerlekli) | Doğu | RU | 2023-hizmette | 62,9 | B |
| 16 | 2S19 Msta-S (152 mm) | Doğu | SU | 1989-hizmette | 62,7 | B |
| 17 | M777 (155 mm, çekili hafif) | Batı | GB | 2005-hizmette | 61,8 | B |
| 18 | M109A6 Paladin (155 mm) | Batı | US | 1994-hizmette | 61,6 | B |
| 19 | AS-90 (155 mm) | Batı | GB | 1993-hizmette | 61,6 | B |
| 20 | AMX-30 AuF1 (GCT 155 mm) | Batı | FR | 1980-hizmette | 57,3 | C |
| 21 | 2S7M Malka (203 mm) | Doğu | SU | 1986-hizmette | 56,3 | C |
| 22 | 2S5 Giatsint-S (152 mm) | Doğu | SU | 1976-hizmette | 54,8 | C |
| 23 | ShKH vz. 77 DANA (152 mm, tekerlekli) | Doğu | CS | 1981-hizmette | 53,1 | C |
| 24 | PLL-09 (122 mm, tekerlekli) | Doğu | CN | 2009-hizmette | 52,8 | C |
| 25 | 2A65 Msta-B (152 mm, çekili) | Doğu | SU | 1987-hizmette | 52,0 | C |
| 26 | Haubits FH77 (155 mm, çekili) | Batı | SE | 1978-hizmette | 51,4 | C |
| 27 | 2S7 Pion (203 mm) | Doğu | SU | 1975-hizmette | 51,4 | C |
| 28 | FH70 (155 mm, çekili) | Batı | GB | 1978-hizmette | 50,6 | C |
| 29 | M109A2 (155 mm) | Batı | US | 1979-hizmette | 50,1 | C |
| 30 | 2S3 Akatsiya (152 mm) | Doğu | SU | 1971-hizmette | 50,1 | C |
| 31 | M110A2 (203 mm, kendinden hareketli) | Batı | US | 1977-hizmette | 49,2 | C |
| 32 | M1989 Koksan (170 mm) | Doğu | KP | 1989-hizmette | 48,8 | C |
| 33 | 2A36 Giatsint-B (152 mm, çekili) | Doğu | SU | 1975-hizmette | 48,8 | C |
| 34 | PLZ-89 (122 mm) | Doğu | CN | 1990-hizmette | 47,6 | C |
| 35 | Type 83 (152 mm) | Doğu | CN | 1984-hizmette | 47,2 | C |
| 36 | 2S1 Gvozdika (122 mm) | Doğu | SU | 1972-hizmette | 45,5 | C |
| 37 | M198 (155 mm, çekili) | Batı | US | 1979-hizmette | 45,3 | C |
| 38 | M107 (175 mm, kendinden hareketli) | Batı | US | 1962-hizmette | 44,4 | C |
| 39 | M109 (155 mm, ilk sürüm) | Batı | US | 1963-hizmette | 42,9 | D |
| 40 | M-46 (130 mm, çekili) | Doğu | SU | 1954-hizmette | 42,0 | D |
| 41 | L118 Light Gun (105 mm) | Batı | GB | 1976-hizmette | 41,5 | D |
| 42 | D-20 (152 mm, çekili) | Doğu | SU | 1955-hizmette | 40,2 | D |
| 43 | AMX Mk F3 (155 mm, kendinden hareketli) | Batı | FR | 1962-hizmette | 39,6 | D |
| 44 | D-30 (122 mm, çekili) | Doğu | SU | 1963-hizmette | 39,5 | D |
| 45 | M114 (155 mm, çekili) | Batı | US | 1942-hizmette | 37,9 | D |
| 46 | M102 (105 mm, çekili) | Batı | US | 1964-hizmette | 37,2 | D |
| 47 | M-30 (122 mm, çekili) | Doğu | SU | 1939-hizmette | 33,3 | D |
| 48 | M101A1 (105 mm, çekili) | Batı | US | 1941-hizmette | 33,2 | D |
| 49 | OTO Melara Mod 56 (105 mm, dağ obüsü) | Batı | IT | 1957-hizmette | 32,3 | D |

### mortar (Havan)

26 kayıt: Batı 13, Doğu 13.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | Patria AMOS (120 mm, ikiz namlu) | Batı | FI | 2013-hizmette | 74,8 | A |
| 2 | Grkpbv 90 Mjölner (120 mm) | Batı | SE | 2019-hizmette | 73,2 | A |
| 3 | M120 Rak (120 mm) | Batı | PL | 2017-hizmette | 67,8 | B |
| 4 | 2S31 Vena (120 mm) | Doğu | RU | 2010-hizmette | 65,8 | B |
| 5 | M1287 AMPV havan aracı (120 mm) | Batı | US | 2023-hizmette | 64,3 | B |
| 6 | PLL-05 (120 mm) | Doğu | CN | 2008-hizmette | 60,6 | B |
| 7 | M1129 Stryker havan aracı (120 mm) | Batı | US | 2005-hizmette | 60,5 | B |
| 8 | 2S41 Drok (82 mm) | Doğu | RU | 2023-hizmette | 59,4 | B |
| 9 | 2S23 Nona-SVK (120 mm) | Doğu | SU | 1990-hizmette | 57,4 | C |
| 10 | 2S9 Nona-S (120 mm) | Doğu | SU | 1981-hizmette | 56,9 | C |
| 11 | L16 (81 mm) | Batı | GB | 1965-hizmette | 53,7 | C |
| 12 | Soltam K6 / M120 (120 mm) | Batı | IL | 1991-hizmette | 53,3 | C |
| 13 | 2B9 Vasilek (82 mm, otomatik) | Doğu | SU | 1970-hizmette | 53,2 | C |
| 14 | M224 (60 mm) | Batı | US | 1978-hizmette | 53,1 | C |
| 15 | 2B14 Podnos (82 mm) | Doğu | SU | 1983-hizmette | 51,6 | C |
| 16 | 2B11 Sani (120 mm) | Doğu | SU | 1981-hizmette | 50,1 | C |
| 17 | MO-120-RT (120 mm, yivli) | Batı | FR | 1964-hizmette | 49,6 | C |
| 18 | M29 (81 mm) | Batı | US | 1952-1987 | 49,6 | C |
| 19 | 2S4 Tyulpan (240 mm) | Doğu | SU | 1975-hizmette | 48,2 | C |
| 20 | 82-BM-37 (82 mm) | Doğu | SU | 1937-hizmette | 46,5 | C |
| 21 | 120-PM-43 (120 mm) | Doğu | SU | 1943-hizmette | 46,3 | C |
| 22 | M106 havan aracı (107 mm) | Batı | US | 1964-hizmette | 45,7 | C |
| 23 | M2 (60 mm) | Batı | US | 1940-hizmette | 45,0 | C |
| 24 | M30 (4,2 inç / 107 mm) | Batı | US | 1951-hizmette | 44,0 | C |
| 25 | M-160 (160 mm) | Doğu | SU | 1953-hizmette | 41,9 | D |
| 26 | M-240 (240 mm, çekili) | Doğu | SU | 1953-hizmette | 39,8 | D |

### rocket_artillery (Çok namlulu roketatar ve taktik balistik füze)

37 kayıt: Batı 16, Doğu 21.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | M270A1 (GMLRS) | Batı | US | 2005-hizmette | 86,1 | S |
| 2 | K239 Chunmoo | Batı | KR | 2015-hizmette | 84,7 | A |
| 3 | 9K515 Tornado-S (300 mm) | Doğu | RU | 2016-hizmette | 79,3 | A |
| 4 | PHL-03 (300 mm) | Doğu | CN | 2004-hizmette | 71,4 | B |
| 5 | PHL-16 (PCH-191) | Doğu | CN | 2019-hizmette | 70,6 | B |
| 6 | BM-30 Smerch | Doğu | SU | 1987-hizmette | 70,4 | B |
| 7 | PULS | Batı | IL | 2024-hizmette | 70,1 | B |
| 8 | M270 MLRS | Batı | US | 1983-hizmette | 70,0 | B |
| 9 | M142 HIMARS (PrSM) | Batı | US | 2023-hizmette | 69,2 | B |
| 10 | 9K720 Iskander-M | Doğu | RU | 2006-hizmette | 66,7 | B |
| 11 | TOS-1A Solntsepyok | Doğu | RU | 2003-hizmette | 66,6 | B |
| 12 | TOS-2 Tosochka | Doğu | RU | 2021-hizmette | 66,2 | B |
| 13 | Tayfun | Batı | TR | 2023-hizmette | 65,2 | B |
| 14 | M270 (MGM-140 ATACMS) | Batı | US | 1991-hizmette | 64,3 | B |
| 15 | Bora (Yıldırım-II) | Batı | TR | 2017-hizmette | 62,5 | B |
| 16 | Hwasong-11 (KN-23) | Doğu | KP | 2019-hizmette | 59,7 | B |
| 17 | M142 HIMARS (GMLRS) | Batı | US | 2005-hizmette | 56,8 | C |
| 18 | BM-27 Uragan (220 mm) | Doğu | SU | 1975-hizmette | 56,0 | C |
| 19 | 9K51M Tornado-G (122 mm) | Doğu | RU | 2014-hizmette | 49,2 | C |
| 20 | KN-25 (600 mm) | Doğu | KP | 2026-hizmette | 48,3 | C |
| 21 | RM-70 (122 mm) | Doğu | CS | 1972-hizmette | 46,4 | C |
| 22 | 9K79 Tochka (Tochka-U yapılandırması) | Doğu | SU | 1976-hizmette | 45,8 | C |
| 23 | Pluton | Batı | FR | 1974-1993 | 45,8 | C |
| 24 | DF-15 (M-9) | Doğu | CN | 1990-hizmette | 45,5 | C |
| 25 | T-122 Sakarya | Batı | TR | 1996-hizmette | 45,0 | C |
| 26 | Fateh-110 | Doğu | IR | 2002-hizmette | 44,8 | C |
| 27 | MGM-52 Lance | Batı | US | 1972-1992 | 44,6 | C |
| 28 | T-300 Kasırga | Batı | TR | 2000-hizmette | 43,2 | D |
| 29 | BM-21 Grad | Doğu | SU | 1963-hizmette | 42,0 | D |
| 30 | BM-24 (240 mm) | Doğu | SU | 1951-hizmette | 41,0 | D |
| 31 | LARS (110 mm) | Batı | DE | 1969-2000 | 40,3 | D |
| 32 | 9K72 Elbrus (R-17 Scud-B) | Doğu | SU | 1962-hizmette | 36,6 | D |
| 33 | MGM-29 Sergeant | Batı | US | 1962-1979 | 36,3 | D |
| 34 | 9K52 Luna-M | Doğu | SU | 1964-hizmette | 35,0 | D |
| 35 | MGR-1 Honest John | Batı | US | 1954-1991 | 30,8 | D |
| 36 | BM-14 (140 mm) | Doğu | SU | 1952-hizmette | 27,3 | E |
| 37 | Type 63 (107 mm) | Doğu | CN | 1963-hizmette | 23,3 | E |

### manpads (Omuzdan atılan hava savunma)

26 kayıt: Batı 14, Doğu 12.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | 9K333 Verba | Doğu | RU | 2014-hizmette | 74,2 | A |
| 2 | Piorun | Batı | PL | 2019-hizmette | 68,1 | B |
| 3 | Mistral 3 | Batı | FR | 2014-hizmette | 64,6 | B |
| 4 | FN-16 | Doğu | CN | 2010-hizmette | 63,4 | B |
| 5 | 9K338 Igla-S | Doğu | RU | 2004-hizmette | 62,9 | B |
| 6 | RBS 70 NG (Bolide) | Batı | SE | 2011-hizmette | 62,6 | B |
| 7 | Starstreak | Batı | GB | 1997-hizmette | 61,9 | B |
| 8 | FIM-92 Stinger (RMP) | Batı | US | 1987-hizmette | 61,1 | B |
| 9 | Type 91 (SAM-2) | Batı | JP | 1991-hizmette | 60,2 | B |
| 10 | KP-SAM Chiron (Shingung) | Batı | KR | 2005-hizmette | 59,4 | B |
| 11 | Misagh-3 | Doğu | IR | 2017-hizmette | 58,2 | B |
| 12 | 9K38 Igla | Doğu | SU | 1983-hizmette | 57,7 | C |
| 13 | FN-6 | Doğu | CN | 2000-hizmette | 56,9 | C |
| 14 | PZR Grom | Batı | PL | 1995-hizmette | 56,0 | C |
| 15 | FIM-92A Stinger | Batı | US | 1981-hizmette | 55,4 | C |
| 16 | Mistral 1/2 | Batı | FR | 1989-hizmette | 55,0 | C |
| 17 | Misagh-2 | Doğu | IR | 2006-hizmette | 53,7 | C |
| 18 | 9K310 Igla-1 | Doğu | SU | 1981-hizmette | 52,8 | C |
| 19 | QW-1 Vanguard | Doğu | CN | 1992-hizmette | 51,5 | C |
| 20 | RBS 70 | Batı | SE | 1977-hizmette | 46,0 | C |
| 21 | Javelin (Starburst dahil) | Batı | GB | 1984-hizmette | 42,9 | D |
| 22 | 9K34 Strela-3 | Doğu | SU | 1974-hizmette | 41,1 | D |
| 23 | HN-5A | Doğu | CN | 1985-hizmette | 36,8 | D |
| 24 | 9K32 Strela-2 | Doğu | SU | 1968-hizmette | 35,7 | D |
| 25 | FIM-43 Redeye | Batı | US | 1967-1995 | 34,9 | D |
| 26 | Blowpipe | Batı | GB | 1975-hizmette | 33,9 | D |

### aa_gun (Uçaksavar)

24 kayıt: Batı 11, Doğu 13.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | Skynex | Batı | DE | 2023-hizmette | 74,6 | A |
| 2 | Type 625 (PGL-625) | Doğu | CN | 2023-hizmette | 73,7 | A |
| 3 | KORKUT (35 mm) | Batı | TR | 2019-hizmette | 71,3 | B |
| 4 | MANTIS (NBS C-RAM) | Batı | DE | 2011-hizmette | 71,0 | B |
| 5 | 2K22 Tunguska | Doğu | SU | 1982-hizmette | 70,5 | B |
| 6 | PGZ-09 (35 mm) | Doğu | CN | 2009-hizmette | 68,6 | B |
| 7 | Type 87 (35 mm) | Batı | JP | 1987-hizmette | 66,7 | B |
| 8 | 2S38 Derivatsiya-PVO (57 mm) | Doğu | RU | 2024-hizmette | 65,8 | B |
| 9 | Flakpanzer Gepard (35 mm) | Batı | DE | 1976-hizmette | 65,3 | B |
| 10 | Centurion C-RAM (LPWS) | Batı | US | 2005-hizmette | 63,1 | B |
| 11 | PGZ-95 (25 mm) | Doğu | CN | 1999-hizmette | 59,2 | B |
| 12 | K30 Biho | Batı | KR | 1999-hizmette | 58,4 | B |
| 13 | ZSU-23-4 Shilka | Doğu | SU | 1965-hizmette | 57,3 | C |
| 14 | Oerlikon GDF 35 mm (Skyguard ile) | Batı | CH | 1976-hizmette | 56,5 | C |
| 15 | M163 VADS (20 mm) | Batı | US | 1968-hizmette | 48,8 | C |
| 16 | ZU-23-2 (23 mm, çekili) | Doğu | SU | 1960-hizmette | 39,5 | D |
| 17 | Bofors 40 mm L/70 | Batı | SE | 1951-hizmette | 39,4 | D |
| 18 | M42 Duster | Batı | US | 1953-1988 | 39,0 | D |
| 19 | Type 65/74 (ikiz 37 mm, çekili) | Doğu | CN | 1974-hizmette | 37,6 | D |
| 20 | M53/59 Praga (30 mm) | Doğu | CS | 1959-hizmette | 36,7 | D |
| 21 | S-60 (57 mm, çekili) | Doğu | SU | 1950-hizmette | 36,3 | D |
| 22 | ZSU-57-2 | Doğu | SU | 1955-hizmette | 35,9 | D |
| 23 | KS-19 (100 mm, çekili) | Doğu | SU | 1949-hizmette | 35,5 | D |
| 24 | ZPU-4 (14,5 mm) | Doğu | SU | 1949-hizmette | 32,3 | D |

### sam (Hava savunma bataryası)

57 kayıt: Batı 26, Doğu 31.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | S-500 Prometey | Doğu | RU | 2021-hizmette | 92,9 | S |
| 2 | S-400 Triumf | Doğu | RU | 2007-hizmette | 90,0 | S |
| 3 | MIM-104 Patriot (PAC-3 MSE) | Batı | US | 2016-hizmette | 89,4 | S |
| 4 | S-300V4 | Doğu | RU | 2014-hizmette | 87,4 | S |
| 5 | S-350 Vityaz | Doğu | RU | 2020-hizmette | 87,2 | S |
| 6 | SAMP/T (Aster 30) | Batı | FR | 2010-hizmette | 85,8 | S |
| 7 | Iron Dome | Batı | IL | 2011-hizmette | 84,5 | A |
| 8 | S-300PMU-1/PMU-2 | Doğu | RU | 1993-hizmette | 82,8 | A |
| 9 | David's Sling | Batı | IL | 2017-hizmette | 79,7 | A |
| 10 | HQ-9 | Doğu | CN | 2001-hizmette | 79,5 | A |
| 11 | KM-SAM Cheongung | Batı | KR | 2015-hizmette | 79,3 | A |
| 12 | S-300V | Doğu | SU | 1988-hizmette | 78,9 | A |
| 13 | Pantsir-S1 | Doğu | RU | 2012-hizmette | 77,7 | A |
| 14 | IRIS-T SLM | Batı | DE | 2022-hizmette | 76,9 | A |
| 15 | Sky Sabre (Land Ceptor/CAMM) | Batı | GB | 2021-hizmette | 75,7 | A |
| 16 | 9K317M Buk-M3 | Doğu | RU | 2016-hizmette | 75,5 | A |
| 17 | S-300PS | Doğu | SU | 1982-hizmette | 75,5 | A |
| 18 | SİPER Blok 1 | Batı | TR | 2024-hizmette | 73,1 | A |
| 19 | MIM-104 Patriot (PAC-2) | Batı | US | 1990-hizmette | 72,5 | A |
| 20 | NASAMS | Batı | NO | 1994-hizmette | 71,6 | B |
| 21 | Tor-M2U | Doğu | RU | 2012-hizmette | 71,1 | B |
| 22 | Hisar-O+ | Batı | TR | 2022-hizmette | 68,8 | B |
| 23 | Bavar-373 | Doğu | IR | 2019-hizmette | 68,6 | B |
| 24 | S-300PT | Doğu | SU | 1978-hizmette | 67,9 | B |
| 25 | 9K317 Buk-M2 | Doğu | RU | 2008-hizmette | 67,7 | B |
| 26 | HQ-22 | Doğu | CN | 2019-hizmette | 67,3 | B |
| 27 | HQ-17 | Doğu | CN | 2015-hizmette | 67,0 | B |
| 28 | HQ-16 | Doğu | CN | 2011-hizmette | 65,8 | B |
| 29 | SPYDER-SR | Batı | IL | 2008-hizmette | 64,7 | B |
| 30 | Hisar-A+ | Batı | TR | 2021-hizmette | 63,6 | B |
| 31 | M-SHORAD Inc 1 (SGT Stout) | Batı | US | 2021-hizmette | 63,3 | B |
| 32 | 9K330 Tor / Tor-M1 | Doğu | SU | 1986-hizmette | 62,7 | B |
| 33 | Rapier FSC (Rapier 2000) | Batı | GB | 1996-2021 | 61,5 | B |
| 34 | 3. Hordad (Sevvom Khordad) | Doğu | IR | 2014-hizmette | 58,2 | B |
| 35 | 9K37M1 Buk-M1 | Doğu | SU | 1983-hizmette | 58,2 | B |
| 36 | Crotale NG (VT-1) | Batı | FR | 1990-hizmette | 56,7 | C |
| 37 | AN/TWQ-1 Avenger | Batı | US | 1989-hizmette | 50,6 | C |
| 38 | MIM-23B I-Hawk | Batı | US | 1972-hizmette | 50,1 | C |
| 39 | 2K12 Kub | Doğu | SU | 1967-hizmette | 46,8 | C |
| 40 | Crotale | Batı | FR | 1971-hizmette | 45,8 | C |
| 41 | HQ-7 (FM-80/90) | Doğu | CN | 1988-hizmette | 45,4 | C |
| 42 | 9K33 Osa | Doğu | SU | 1972-hizmette | 45,4 | C |
| 43 | MIM-23 Hawk | Batı | US | 1960-hizmette | 42,1 | D |
| 44 | Rapier | Batı | GB | 1971-hizmette | 41,2 | D |
| 45 | Roland | Batı | FR | 1977-hizmette | 39,8 | D |
| 46 | S-200 Angara/Vega | Doğu | SU | 1967-hizmette | 38,9 | D |
| 47 | MIM-14 Nike Hercules | Batı | US | 1958-2007 | 38,5 | D |
| 48 | 9K35 Strela-10 | Doğu | SU | 1976-hizmette | 35,5 | D |
| 49 | S-25 Berkut | Doğu | SU | 1955-1986 | 35,1 | D |
| 50 | 2K11 Krug | Doğu | SU | 1965-2000 | 34,8 | D |
| 51 | MIM-72 Chaparral | Batı | US | 1969-hizmette | 33,2 | D |
| 52 | Bristol Bloodhound Mk 2 | Batı | GB | 1964-1999 | 32,6 | D |
| 53 | S-125 Neva/Pechora | Doğu | SU | 1961-hizmette | 30,8 | D |
| 54 | MIM-3 Nike Ajax | Batı | US | 1954-1970 | 29,6 | E |
| 55 | HQ-2 | Doğu | CN | 1967-hizmette | 29,2 | E |
| 56 | S-75 Dvina | Doğu | SU | 1957-hizmette | 28,3 | E |
| 57 | 9K31 Strela-1 | Doğu | SU | 1968-hizmette | 24,6 | E |

### radar (Radar)

25 kayıt: Batı 11, Doğu 14.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | 55Zh6M Nebo-M | Doğu | RU | 2015-hizmette | 72,1 | A |
| 2 | AN/TPS-80 G/ATOR | Batı | US | 2018-hizmette | 70,6 | B |
| 3 | TRML-4D | Batı | DE | 2022-hizmette | 69,4 | B |
| 4 | EL/M-2084 MMR | Batı | IL | 2011-hizmette | 67,9 | B |
| 5 | Ground Master 400 | Batı | FR | 2011-hizmette | 66,4 | B |
| 6 | VERA-E / VERA-NG | Batı | CZ | 2004-hizmette | 64,0 | B |
| 7 | JY-27A | Doğu | CN | 2016-hizmette | 63,3 | B |
| 8 | 96L6E | Doğu | RU | 2007-hizmette | 63,3 | B |
| 9 | 48Ya6-K1 Podlet-K1 | Doğu | RU | 2015-hizmette | 62,9 | B |
| 10 | AN/TPS-77 | Batı | US | 1995-hizmette | 62,3 | B |
| 11 | 1L119 Nebo-SVU | Doğu | RU | 2001-hizmette | 61,0 | B |
| 12 | AN/MPQ-64 Sentinel | Batı | US | 1997-hizmette | 57,9 | C |
| 13 | Kolchuga | Doğu | SU | 1987-hizmette | 57,1 | C |
| 14 | 55Zh6U Nebo-U | Doğu | RU | 1992-hizmette | 53,3 | C |
| 15 | 36D6 (ST-68U) | Doğu | SU | 1983-hizmette | 49,2 | C |
| 16 | AN/FPS-117 | Batı | US | 1983-hizmette | 47,9 | C |
| 17 | Giraffe (PS-70) | Batı | SE | 1977-hizmette | 46,3 | C |
| 18 | 1L13 Nebo-SV | Doğu | SU | 1985-hizmette | 45,6 | C |
| 19 | P-18 | Doğu | SU | 1971-hizmette | 41,7 | D |
| 20 | P-19 | Doğu | SU | 1974-hizmette | 41,5 | D |
| 21 | AN/TPS-43 | Batı | US | 1968-hizmette | 39,6 | D |
| 22 | P-40 (1S12) | Doğu | SU | 1966-hizmette | 38,1 | D |
| 23 | P-14 Lena | Doğu | SU | 1959-hizmette | 29,6 | E |
| 24 | P-12 | Doğu | SU | 1956-hizmette | 29,0 | E |
| 25 | AN/FPS-20 | Batı | US | 1955-1990 | 28,5 | E |

### fighter (Savaş uçağı)

91 kayıt: Batı 53, Doğu 38.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | F-22A Raptor | Batı | US | 2005-hizmette | 88,1 | S |
| 2 | F-35A Lightning II | Batı | US | 2016-hizmette | 81,7 | A |
| 3 | F-35C Lightning II | Batı | US | 2019-hizmette | 80,8 | A |
| 4 | Chengdu J-20 | Doğu | CN | 2017-hizmette | 80,1 | A |
| 5 | Su-57 | Doğu | RU | 2020-hizmette | 79,8 | A |
| 6 | Shenyang J-35A | Doğu | CN | 2025-hizmette | 79,4 | A |
| 7 | F-35B Lightning II | Batı | US | 2015-hizmette | 78,7 | A |
| 8 | Dassault Rafale | Batı | FR | 2006-hizmette | 71,4 | B |
| 9 | F-15EX Eagle II | Batı | US | 2024-hizmette | 70,1 | B |
| 10 | Eurofighter Typhoon | Batı | GB | 2003-hizmette | 68,7 | B |
| 11 | Su-35S | Doğu | RU | 2014-hizmette | 68,5 | B |
| 12 | JAS 39E Gripen | Batı | SE | 2022-hizmette | 67,7 | B |
| 13 | KAI KF-21 Boramae (Blok I) | Batı | KR | 2026-hizmette | 67,1 | B |
| 14 | Shenyang J-16 | Doğu | CN | 2015-hizmette | 67,1 | B |
| 15 | F-16V Blok 70/72 | Batı | US | 2023-hizmette | 65,5 | B |
| 16 | F/A-18E/F Super Hornet | Batı | US | 1999-hizmette | 64,2 | B |
| 17 | Chengdu J-10C | Doğu | CN | 2018-hizmette | 63,9 | B |
| 18 | Su-30SM | Doğu | RU | 2012-hizmette | 63,6 | B |
| 19 | Shenyang J-15T | Doğu | CN | 2024-hizmette | 63,4 | B |
| 20 | F-15E Strike Eagle | Batı | US | 1988-hizmette | 62,2 | B |
| 21 | Su-34 | Doğu | RU | 2014-hizmette | 60,7 | B |
| 22 | F-16C Blok 50 | Batı | US | 1991-hizmette | 60,1 | B |
| 23 | Su-30MKK | Doğu | RU | 2000-hizmette | 59,2 | B |
| 24 | F-15C Eagle | Batı | US | 1979-hizmette | 58,7 | B |
| 25 | JAS 39C Gripen | Batı | SE | 1996-hizmette | 58,2 | B |
| 26 | Mitsubishi F-2A | Batı | JP | 2000-hizmette | 57,8 | C |
| 27 | Shenyang J-11B | Doğu | CN | 2007-hizmette | 57,7 | C |
| 28 | Shenyang J-15 | Doğu | CN | 2013-hizmette | 57,3 | C |
| 29 | MiG-29K | Doğu | RU | 2010-hizmette | 56,1 | C |
| 30 | Chengdu J-10A | Doğu | CN | 2004-hizmette | 55,4 | C |
| 31 | Su-33 (Su-27K) | Doğu | RU | 1998-hizmette | 55,3 | C |
| 32 | Su-27S | Doğu | SU | 1985-hizmette | 55,1 | C |
| 33 | MiG-31BM | Doğu | RU | 2008-hizmette | 54,3 | C |
| 34 | F/A-18A Hornet | Batı | US | 1983-hizmette | 53,7 | C |
| 35 | F-16A Blok 15 | Batı | US | 1979-hizmette | 51,6 | C |
| 36 | F-14A Tomcat | Batı | US | 1974-hizmette | 51,6 | C |
| 37 | A-10C Thunderbolt II | Batı | US | 2007-hizmette | 50,9 | C |
| 38 | Mirage 2000C | Batı | FR | 1984-hizmette | 50,8 | C |
| 39 | F-117A Nighthawk | Batı | US | 1983-2008 | 50,7 | C |
| 40 | MiG-29 (9.12) | Doğu | SU | 1983-hizmette | 50,4 | C |
| 41 | MiG-31 | Doğu | SU | 1981-hizmette | 48,8 | C |
| 42 | KAI FA-50 Fighting Eagle | Batı | KR | 2013-hizmette | 48,4 | C |
| 43 | JF-17 Thunder (Blok I/II) | Doğu | CN | 2007-hizmette | 48,3 | C |
| 44 | Panavia Tornado IDS | Batı | GB | 1979-hizmette | 46,3 | C |
| 45 | MiG-23MLD | Doğu | SU | 1982-hizmette | 44,6 | C |
| 46 | Xian JH-7A | Doğu | CN | 1994-hizmette | 43,5 | D |
| 47 | A-10A Thunderbolt II | Batı | US | 1977-2010 | 43,1 | D |
| 48 | AV-8B Harrier II | Batı | US | 1985-hizmette | 42,8 | D |
| 49 | Saab 37 Viggen | Batı | SE | 1971-2005 | 42,7 | D |
| 50 | Su-25 | Doğu | SU | 1981-hizmette | 40,8 | D |
| 51 | MiG-27 | Doğu | SU | 1975-2023 | 40,3 | D |
| 52 | F-4E Phantom II | Batı | US | 1967-hizmette | 40,0 | D |
| 53 | IAI Kfir C.2 | Batı | IL | 1976-hizmette | 39,2 | D |
| 54 | Shenyang J-8II | Doğu | CN | 1990-hizmette | 38,5 | D |
| 55 | Su-17M4 | Doğu | SU | 1980-hizmette | 37,7 | D |
| 56 | Mirage F1C | Batı | FR | 1973-hizmette | 37,7 | D |
| 57 | A-6E Intruder | Batı | US | 1972-1997 | 36,8 | D |
| 58 | MiG-25P | Doğu | SU | 1972-2022 | 36,8 | D |
| 59 | MiG-21bis | Doğu | SU | 1972-hizmette | 35,5 | D |
| 60 | Su-15TM | Doğu | SU | 1971-1996 | 35,0 | D |
| 61 | F-5E Tiger II | Batı | US | 1972-hizmette | 34,6 | D |
| 62 | Dassault Super Étendard | Batı | FR | 1978-2016 | 34,3 | D |
| 63 | SEPECAT Jaguar | Batı | GB | 1973-hizmette | 34,2 | D |
| 64 | English Electric Lightning F.6 | Batı | GB | 1960-1988 | 34,1 | D |
| 65 | Blackburn Buccaneer | Batı | GB | 1962-1994 | 34,0 | D |
| 66 | Sea Harrier FRS.1 | Batı | GB | 1980-2016 | 33,6 | D |
| 67 | Saab 35 Draken | Batı | SE | 1960-2005 | 33,4 | D |
| 68 | Mirage IIIE | Batı | FR | 1961-hizmette | 32,8 | D |
| 69 | A-7D Corsair II | Batı | US | 1967-2014 | 32,4 | D |
| 70 | F-105D Thunderchief | Batı | US | 1960-1984 | 31,9 | D |
| 71 | F-8E Crusader | Batı | US | 1957-1999 | 31,0 | D |
| 72 | A-4 Skyhawk | Batı | US | 1956-hizmette | 29,9 | E |
| 73 | F-104G Starfighter | Batı | US | 1960-1995 | 29,8 | E |
| 74 | Chengdu J-7 | Doğu | CN | 1966-hizmette | 29,4 | E |
| 75 | Harrier GR.3 | Batı | GB | 1969-2006 | 28,9 | E |
| 76 | Nanchang Q-5 | Doğu | CN | 1970-hizmette | 27,6 | E |
| 77 | MiG-21F-13 | Doğu | SU | 1960-1990 | 27,6 | E |
| 78 | MiG-19S | Doğu | SU | 1955-1990 | 27,5 | E |
| 79 | F-5A Freedom Fighter | Batı | US | 1964-hizmette | 26,9 | E |
| 80 | Shenyang J-6 | Doğu | CN | 1964-hizmette | 26,9 | E |
| 81 | Su-7B | Doğu | SU | 1961-hizmette | 26,8 | E |
| 82 | F-100D Super Sabre | Batı | US | 1956-1988 | 25,8 | E |
| 83 | Hawker Hunter F.6 | Batı | GB | 1956-2014 | 25,8 | E |
| 84 | MiG-17F | Doğu | SU | 1953-hizmette | 25,2 | E |
| 85 | Douglas A-1 Skyraider (AD) | Batı | US | 1946-1985 | 23,7 | E |
| 86 | F-86F Sabre | Batı | US | 1952-1994 | 23,2 | E |
| 87 | Yak-38 | Doğu | SU | 1976-1991 | 22,9 | E |
| 88 | MiG-15bis | Doğu | SU | 1950-hizmette | 22,4 | E |
| 89 | Hawker Sea Hawk | Batı | GB | 1953-1983 | 21,2 | E |
| 90 | Hawker Sea Fury FB.11 | Batı | GB | 1947-1968 | 20,7 | E |
| 91 | Grumman F9F Panther | Batı | US | 1949-1969 | 20,5 | E |

### bomber (Bombardıman uçağı)

28 kayıt: Batı 15, Doğu 13.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | B-2A Spirit | Batı | US | 1997-hizmette | 77,3 | A |
| 2 | Tu-160M | Doğu | RU | 2025-hizmette | 67,5 | B |
| 3 | B-1B Lancer | Batı | US | 1986-hizmette | 65,3 | B |
| 4 | Tu-160 | Doğu | SU | 1987-hizmette | 62,0 | B |
| 5 | B-52H Stratofortress (hassas güdümlü yapılandırma) | Batı | US | 2001-hizmette | 57,4 | C |
| 6 | Tu-95MSM | Doğu | RU | 2015-hizmette | 56,3 | C |
| 7 | F-111F Aardvark (Pave Tack) | Batı | US | 1971-1996 | 56,1 | C |
| 8 | Xian H-6N | Doğu | CN | 2020-hizmette | 55,4 | C |
| 9 | Tu-22M3 | Doğu | SU | 1983-hizmette | 54,0 | C |
| 10 | Tu-95MS | Doğu | SU | 1981-hizmette | 51,3 | C |
| 11 | B-52H Stratofortress (1960'lar yapılandırması) | Batı | US | 1961-hizmette | 50,8 | C |
| 12 | Xian H-6K | Doğu | CN | 2009-hizmette | 50,3 | C |
| 13 | F-111A Aardvark | Batı | US | 1967-1996 | 49,6 | C |
| 14 | AC-130J Ghostrider | Batı | US | 2017-hizmette | 49,5 | C |
| 15 | Su-24M | Doğu | SU | 1974-hizmette | 49,4 | C |
| 16 | Avro Vulcan B.2 | Batı | GB | 1956-1984 | 44,0 | C |
| 17 | AC-130U Spooky II | Batı | US | 1995-2020 | 42,9 | D |
| 18 | Tu-95M | Doğu | SU | 1956-1992 | 42,8 | D |
| 19 | B-58 Hustler | Batı | US | 1960-1970 | 42,3 | D |
| 20 | Tu-22 | Doğu | SU | 1962-2000 | 40,4 | D |
| 21 | Mirage IVA | Batı | FR | 1964-1996 | 40,2 | D |
| 22 | Tu-16 | Doğu | SU | 1954-1994 | 37,0 | D |
| 23 | Xian H-6A | Doğu | CN | 1969-hizmette | 36,8 | D |
| 24 | AC-130H Spectre | Batı | US | 1972-2015 | 36,2 | D |
| 25 | B-47E Stratojet | Batı | US | 1953-1969 | 35,9 | D |
| 26 | English Electric Canberra | Batı | GB | 1951-2007 | 28,2 | E |
| 27 | Il-28 | Doğu | SU | 1950-hizmette | 25,6 | E |
| 28 | AC-47 Spooky | Batı | US | 1965-hizmette | 18,5 | E |

### helicopter (Taarruz helikopteri)

38 kayıt: Batı 22, Doğu 16.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | AH-64E Apache Guardian | Batı | US | 2011-hizmette | 72,0 | A |
| 2 | Ka-52M | Doğu | RU | 2023-hizmette | 67,7 | B |
| 3 | Mi-28NM | Doğu | RU | 2019-hizmette | 67,2 | B |
| 4 | AH-64D Apache Longbow | Batı | US | 1997-hizmette | 65,8 | B |
| 5 | Eurocopter Tiger (HAP/UHT) | Batı | FR | 2003-hizmette | 64,1 | B |
| 6 | Ka-52 Alligator | Doğu | RU | 2011-hizmette | 62,9 | B |
| 7 | Mi-28N | Doğu | RU | 2009-hizmette | 61,1 | B |
| 8 | AH-1Z Viper | Batı | US | 2010-hizmette | 59,9 | B |
| 9 | AH-64A Apache | Batı | US | 1986-hizmette | 59,9 | B |
| 10 | Ka-50 | Doğu | RU | 1995-2018 | 58,7 | B |
| 11 | T129 ATAK | Batı | TR | 2014-hizmette | 56,8 | C |
| 12 | CAIC Z-10 | Doğu | CN | 2009-hizmette | 55,5 | C |
| 13 | Mi-35M | Doğu | RU | 2005-hizmette | 54,3 | C |
| 14 | MH-60R Seahawk | Batı | US | 2006-hizmette | 49,5 | C |
| 15 | A129 Mangusta | Batı | IT | 1990-hizmette | 48,7 | C |
| 16 | AH-1W SuperCobra | Batı | US | 1986-hizmette | 47,6 | C |
| 17 | Mi-24V | Doğu | SU | 1976-hizmette | 47,3 | C |
| 18 | Harbin Z-19 | Doğu | CN | 2012-hizmette | 45,4 | C |
| 19 | Westland Lynx AH.7 (TOW) | Batı | GB | 1982-2018 | 43,6 | D |
| 20 | OH-58D Kiowa Warrior | Batı | US | 1991-hizmette | 42,0 | D |
| 21 | AW101 Merlin (deniz) | Batı | GB | 1999-hizmette | 41,3 | D |
| 22 | AH-1S/F Cobra (TOW) | Batı | US | 1977-hizmette | 41,0 | D |
| 23 | SH-60B/F Seahawk | Batı | US | 1984-hizmette | 38,7 | D |
| 24 | Mi-24A | Doğu | SU | 1972-1990 | 37,8 | D |
| 25 | Bo 105 PAH-1 | Batı | DE | 1980-2014 | 37,3 | D |
| 26 | SA 342M Gazelle (HOT) | Batı | FR | 1978-hizmette | 36,6 | D |
| 27 | MD 500MD Defender | Batı | US | 1976-hizmette | 34,4 | D |
| 28 | Z-18F | Doğu | CN | 2018-hizmette | 33,8 | D |
| 29 | Ka-27 | Doğu | SU | 1982-hizmette | 33,0 | D |
| 30 | AH-1G HueyCobra | Batı | US | 1967-1990 | 32,9 | D |
| 31 | Mi-17 (silahlı, Hip-H) | Doğu | SU | 1981-hizmette | 32,3 | D |
| 32 | Mi-8TV (silahlı) | Doğu | SU | 1969-hizmette | 26,3 | E |
| 33 | UH-1C Huey (silahlı) | Batı | US | 1965-1980 | 25,5 | E |
| 34 | Mi-2URP (silahlı) | Doğu | PL | 1976-hizmette | 25,2 | E |
| 35 | SH-3 Sea King | Batı | US | 1961-hizmette | 23,8 | E |
| 36 | Ka-25 | Doğu | SU | 1968-1996 | 23,3 | E |
| 37 | SA 316 Alouette III (silahlı) | Batı | FR | 1961-hizmette | 23,1 | E |
| 38 | Sikorsky H-34 (silahlı, Fransız Pirate) | Batı | US | 1956-1975 | 17,6 | E |

### drone (İHA / SİHA)

30 kayıt: Batı 16, Doğu 14.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | Bayraktar Akıncı | Batı | TR | 2021-hizmette | 58,9 | B |
| 2 | MQ-9A Reaper | Batı | US | 2007-hizmette | 58,9 | B |
| 3 | Wing Loong II | Doğu | CN | 2017-hizmette | 55,6 | C |
| 4 | MQ-1C Gray Eagle | Batı | US | 2009-hizmette | 54,7 | C |
| 5 | Bayraktar TB3 | Batı | TR | 2025-hizmette | 54,6 | C |
| 6 | Bayraktar TB2 | Batı | TR | 2014-hizmette | 54,4 | C |
| 7 | CH-4B Rainbow | Doğu | CN | 2015-hizmette | 51,9 | C |
| 8 | TAI Anka | Batı | TR | 2016-hizmette | 51,7 | C |
| 9 | Elbit Hermes 900 | Batı | IL | 2010-hizmette | 51,5 | C |
| 10 | Kronshtadt Orion | Doğu | RU | 2020-hizmette | 50,7 | C |
| 11 | Wing Loong I | Doğu | CN | 2011-hizmette | 48,3 | C |
| 12 | Elbit Hermes 450 | Batı | IL | 1998-hizmette | 47,0 | C |
| 13 | Qods Mohajer-6 | Doğu | IR | 2018-hizmette | 46,9 | C |
| 14 | MQ-1 Predator | Batı | US | 1995-hizmette | 45,6 | C |
| 15 | Shahed 129 | Doğu | IR | 2013-hizmette | 45,0 | C |
| 16 | ScanEagle | Batı | US | 2004-hizmette | 40,1 | D |
| 17 | Guizhou WZ-7 | Doğu | CN | 2018-hizmette | 39,3 | D |
| 18 | RQ-4 Global Hawk | Batı | US | 2001-hizmette | 38,7 | D |
| 19 | Orlan-10 | Doğu | RU | 2013-hizmette | 37,3 | D |
| 20 | IAI Heron | Batı | IL | 2005-hizmette | 37,0 | D |
| 21 | Harbin BZK-005 | Doğu | CN | 2007-hizmette | 35,5 | D |
| 22 | IAI Searcher | Batı | IL | 1992-hizmette | 34,7 | D |
| 23 | IAI Scout | Batı | IL | 1979-2004 | 32,7 | D |
| 24 | RQ-2 Pioneer | Batı | US | 1986-2007 | 32,6 | D |
| 25 | Yakovlev Pchela-1T | Doğu | RU | 1997-hizmette | 28,4 | E |
| 26 | Tu-143 Reys | Doğu | SU | 1976-hizmette | 25,7 | E |
| 27 | AQM-34 Firebee (keşif) | Batı | US | 1964-1979 | 25,6 | E |
| 28 | Tu-141 Strizh | Doğu | SU | 1979-hizmette | 22,4 | E |
| 29 | Qods Mohajer-1 | Doğu | IR | 1986-hizmette | 21,8 | E |
| 30 | Tu-123 Yastreb | Doğu | SU | 1964-1979 | 19,6 | E |

### warship (Savaş gemisi)

59 kayıt: Batı 32, Doğu 27.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | Arleigh Burke sınıfı muhrip (Flight III) | Batı | US | 2023-hizmette | 75,5 | A |
| 2 | Type 055 muhrip (Renhai) | Doğu | CN | 2020-hizmette | 74,9 | A |
| 3 | Maya sınıfı muhrip | Batı | JP | 2020-hizmette | 74,4 | A |
| 4 | Sejong the Great sınıfı muhrip (KDX-III) | Batı | KR | 2008-hizmette | 72,1 | A |
| 5 | Ticonderoga sınıfı kruvazör | Batı | US | 1983-hizmette | 70,5 | B |
| 6 | Iowa sınıfı zırhlı (1980'ler modernizasyonu) | Batı | US | 1982-1992 | 70,0 | B |
| 7 | Arleigh Burke sınıfı muhrip (Flight I) | Batı | US | 1991-hizmette | 69,5 | B |
| 8 | Zumwalt sınıfı muhrip | Batı | US | 2016-hizmette | 69,2 | B |
| 9 | Type 45 muhrip | Batı | GB | 2009-hizmette | 69,1 | B |
| 10 | Kongō sınıfı muhrip | Batı | JP | 1993-hizmette | 68,1 | B |
| 11 | Type 052D muhrip | Doğu | CN | 2014-hizmette | 67,7 | B |
| 12 | Álvaro de Bazán sınıfı fırkateyn (F100) | Batı | ES | 2002-hizmette | 66,3 | B |
| 13 | FREMM çok amaçlı fırkateyn | Batı | IT | 2012-hizmette | 65,7 | B |
| 14 | Admiral Gorshkov sınıfı fırkateyn (Proje 22350) | Doğu | RU | 2018-hizmette | 64,7 | B |
| 15 | Type 052C muhrip | Doğu | CN | 2005-hizmette | 63,5 | B |
| 16 | Amiral Ronarc'h sınıfı fırkateyn (FDI) | Batı | FR | 2025-hizmette | 62,3 | B |
| 17 | Type 054B fırkateyn | Doğu | CN | 2025-hizmette | 60,1 | B |
| 18 | İstanbul sınıfı fırkateyn (I sınıfı) | Batı | TR | 2024-hizmette | 58,0 | B |
| 19 | Admiral Grigorovich sınıfı fırkateyn (Proje 11356) | Doğu | RU | 2016-hizmette | 57,1 | C |
| 20 | Iowa sınıfı zırhlı (1950'ler yapılandırması) | Batı | US | 1943-1992 | 56,3 | C |
| 21 | Mogami sınıfı fırkateyn | Batı | JP | 2022-hizmette | 55,8 | C |
| 22 | Spruance sınıfı muhrip | Batı | US | 1975-2005 | 54,6 | C |
| 23 | Type 054A fırkateyn | Doğu | CN | 2008-hizmette | 53,9 | C |
| 24 | Type 23 fırkateyn | Batı | GB | 1990-hizmette | 53,9 | C |
| 25 | Sovremenny sınıfı muhrip (Proje 956) | Doğu | SU | 1980-hizmette | 52,8 | C |
| 26 | Kara sınıfı kruvazör (Proje 1134B) | Doğu | SU | 1971-2020 | 51,4 | C |
| 27 | Udaloy sınıfı muhrip (Proje 1155) | Doğu | SU | 1980-hizmette | 51,3 | C |
| 28 | Choe Hyon sınıfı muhrip | Doğu | KP | 2026-hizmette | 49,9 | C |
| 29 | La Fayette sınıfı fırkateyn | Batı | FR | 1996-hizmette | 49,1 | C |
| 30 | Yavuz sınıfı fırkateyn (MEKO 200TN) | Batı | DE | 1987-hizmette | 47,1 | C |
| 31 | Type 052 muhrip (Luhu) | Doğu | CN | 1994-hizmette | 46,7 | C |
| 32 | Type 22 fırkateyn (Broadsword) | Batı | GB | 1979-hizmette | 46,5 | C |
| 33 | Kresta II sınıfı kruvazör (Proje 1134A) | Doğu | SU | 1969-1993 | 46,5 | C |
| 34 | Bremen sınıfı fırkateyn (F122) | Batı | DE | 1982-2022 | 45,9 | C |
| 35 | Ada sınıfı korvet (MİLGEM) | Batı | TR | 2011-hizmette | 45,5 | C |
| 36 | Belknap sınıfı kruvazör | Batı | US | 1964-1995 | 45,5 | C |
| 37 | Steregushchiy sınıfı korvet (Proje 20380) | Doğu | RU | 2008-hizmette | 45,4 | C |
| 38 | Sverdlov sınıfı kruvazör | Doğu | SU | 1952-1992 | 45,1 | C |
| 39 | Type 053H3 fırkateyn (Jiangwei II) | Doğu | CN | 1998-hizmette | 44,5 | C |
| 40 | Independence sınıfı kıyı muharebe gemisi | Batı | US | 2010-hizmette | 44,3 | C |
| 41 | Oliver Hazard Perry sınıfı fırkateyn | Batı | US | 1977-hizmette | 43,9 | D |
| 42 | Type 42 muhrip | Batı | GB | 1975-2013 | 43,7 | D |
| 43 | Krivak I sınıfı fırkateyn | Doğu | SU | 1970-hizmette | 43,3 | D |
| 44 | Lupo sınıfı fırkateyn | Batı | IT | 1977-hizmette | 43,1 | D |
| 45 | Kashin sınıfı muhrip (Proje 61) | Doğu | SU | 1962-hizmette | 39,5 | D |
| 46 | Type 056 korvet (Jiangdao) | Doğu | CN | 2013-hizmette | 39,0 | D |
| 47 | Charles F. Adams sınıfı güdümlü füze muhribi | Batı | US | 1960-2003 | 38,7 | D |
| 48 | Knox sınıfı fırkateyn | Batı | US | 1969-hizmette | 38,4 | D |
| 49 | Type 051 muhrip (Luda) | Doğu | CN | 1971-2020 | 33,9 | D |
| 50 | Leander sınıfı fırkateyn | Batı | GB | 1963-2013 | 33,6 | D |
| 51 | Moudge sınıfı fırkateyn (Jamaran) | Doğu | IR | 2010-2026 | 32,3 | D |
| 52 | Grisha sınıfı korvet (Proje 1124) | Doğu | SU | 1970-hizmette | 32,0 | D |
| 53 | Koni sınıfı fırkateyn (Proje 1159) | Doğu | SU | 1978-hizmette | 31,9 | D |
| 54 | Daring sınıfı muhrip (1952) | Batı | GB | 1952-2007 | 31,5 | D |
| 55 | Kotlin sınıfı muhrip (Proje 56) | Doğu | SU | 1955-1992 | 31,0 | D |
| 56 | Gearing sınıfı muhrip | Batı | US | 1945-2014 | 30,1 | D |
| 57 | Type 053H fırkateyn (Jianghu) | Doğu | CN | 1975-hizmette | 28,2 | E |
| 58 | Skoryy sınıfı muhrip (Proje 30bis) | Doğu | SU | 1949-1984 | 27,7 | E |
| 59 | Riga sınıfı fırkateyn (Proje 50) | Doğu | SU | 1954-1995 | 24,6 | E |

### missile_ship (Füze gemisi)

28 kayıt: Batı 14, Doğu 14.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | Kirov sınıfı nükleer füze kruvazörü | Doğu | SU | 1980-hizmette | 74,8 | A |
| 2 | Sa'ar 6 sınıfı korvet | Batı | IL | 2020-hizmette | 65,1 | B |
| 3 | Slava sınıfı füze kruvazörü (Proje 1164) | Doğu | SU | 1982-hizmette | 64,6 | B |
| 4 | Karakurt sınıfı korvet (Proje 22800) | Doğu | RU | 2018-hizmette | 56,4 | C |
| 5 | Sa'ar 5 sınıfı korvet | Batı | IL | 1994-hizmette | 56,1 | C |
| 6 | Buyan-M sınıfı korvet (Proje 21631) | Doğu | RU | 2013-hizmette | 53,1 | C |
| 7 | Visby sınıfı korvet | Batı | SE | 2009-hizmette | 52,7 | C |
| 8 | Skjold sınıfı korvet | Batı | NO | 1999-hizmette | 52,2 | C |
| 9 | Roussen sınıfı hücumbot (Super Vita) | Batı | GB | 2005-hizmette | 48,1 | C |
| 10 | Yoon Youngha sınıfı füze botu (PKG) | Batı | KR | 2008-hizmette | 47,7 | C |
| 11 | Kresta I sınıfı füze kruvazörü (Proje 1134) | Doğu | SU | 1967-1994 | 45,5 | C |
| 12 | Sa'ar 4.5 sınıfı füze botu | Batı | IL | 1980-hizmette | 44,7 | C |
| 13 | Kılıç sınıfı hücumbot | Batı | TR | 1998-hizmette | 44,3 | C |
| 14 | Tarantul III sınıfı füze korveti (Proje 1241.1M) | Doğu | SU | 1987-hizmette | 43,7 | D |
| 15 | Kynda sınıfı füze kruvazörü (Proje 58) | Doğu | SU | 1962-2002 | 43,7 | D |
| 16 | Type 022 füze botu (Houbei) | Doğu | CN | 2004-hizmette | 43,2 | D |
| 17 | Hayabusa sınıfı füze botu | Batı | JP | 2002-hizmette | 42,1 | D |
| 18 | Pegasus sınıfı hidrofil füze gemisi | Batı | US | 1977-1993 | 41,6 | D |
| 19 | Shahid Soleimani sınıfı korvet | Doğu | IR | 2022-2026 | 40,8 | D |
| 20 | Sa'ar 4 (Reshef) sınıfı füze botu | Batı | IL | 1973-hizmette | 40,1 | D |
| 21 | Doğan sınıfı hücumbot (Lürssen FPB-57) | Batı | DE | 1977-hizmette | 37,4 | D |
| 22 | Nanuchka sınıfı füze korveti (Proje 1234) | Doğu | SU | 1970-hizmette | 36,7 | D |
| 23 | Type 037IG füze botu (Houxin) | Doğu | CN | 1991-hizmette | 36,0 | D |
| 24 | La Combattante IIa sınıfı füze botu (Type 148 Tiger) | Batı | FR | 1972-hizmette | 35,7 | D |
| 25 | Sa'ar 3 sınıfı füze botu | Batı | IL | 1969-1991 | 34,3 | D |
| 26 | Sina sınıfı hücumbot | Doğu | IR | 2003-hizmette | 32,0 | D |
| 27 | Osa I sınıfı füze botu (Proje 205) | Doğu | SU | 1960-hizmette | 28,2 | E |
| 28 | Komar sınıfı füze botu (Proje 183R) | Doğu | SU | 1960-2002 | 21,5 | E |

### submarine (Denizaltı)

57 kayıt: Batı 31, Doğu 26.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | Seawolf sınıfı | Batı | US | 1997-hizmette | 88,8 | S |
| 2 | Yasen sınıfı (Proje 885) | Doğu | RU | 2014-hizmette | 86,7 | S |
| 3 | Virginia sınıfı (Blok I) | Batı | US | 2004-hizmette | 85,5 | S |
| 4 | Ohio sınıfı (SSGN dönüşümü) | Batı | US | 2007-hizmette | 84,8 | A |
| 5 | Astute sınıfı | Batı | GB | 2010-hizmette | 84,7 | A |
| 6 | Suffren sınıfı (Barracuda) | Batı | FR | 2020-hizmette | 83,3 | A |
| 7 | Los Angeles sınıfı (688'i) | Batı | US | 1988-hizmette | 78,5 | A |
| 8 | Oscar II sınıfı (Proje 949A) | Doğu | SU | 1986-hizmette | 78,2 | A |
| 9 | Akula sınıfı (Proje 971) | Doğu | SU | 1984-hizmette | 75,9 | A |
| 10 | Taigei sınıfı | Batı | JP | 2022-hizmette | 74,2 | A |
| 11 | Dosan Ahn Changho sınıfı (KSS-III) | Batı | KR | 2021-hizmette | 73,3 | A |
| 12 | Sōryū sınıfı | Batı | JP | 2009-hizmette | 71,6 | B |
| 13 | Los Angeles sınıfı (Flight I) | Batı | US | 1976-hizmette | 71,6 | B |
| 14 | Trafalgar sınıfı | Batı | GB | 1983-2025 | 71,3 | B |
| 15 | Type 212A | Batı | DE | 2005-hizmette | 70,4 | B |
| 16 | Type 214 | Batı | DE | 2007-hizmette | 68,7 | B |
| 17 | Geliştirilmiş Kilo (Proje 636.3) | Doğu | RU | 2014-hizmette | 68,2 | B |
| 18 | Collins sınıfı | Batı | AU | 1996-hizmette | 67,4 | B |
| 19 | Lada sınıfı (Proje 677) | Doğu | RU | 2010-hizmette | 66,9 | B |
| 20 | Type 039A/B (Yuan) | Doğu | CN | 2006-hizmette | 66,9 | B |
| 21 | Type 093 (Shang) | Doğu | CN | 2006-hizmette | 66,4 | B |
| 22 | Dolphin sınıfı | Batı | DE | 1999-hizmette | 66,2 | B |
| 23 | Oyashio sınıfı | Batı | JP | 1998-hizmette | 65,4 | B |
| 24 | Scorpène sınıfı | Batı | FR | 2005-hizmette | 65,1 | B |
| 25 | Victor III sınıfı (Proje 671RTM) | Doğu | SU | 1979-hizmette | 64,7 | B |
| 26 | Gotland sınıfı | Batı | SE | 1996-hizmette | 63,0 | B |
| 27 | Swiftsure sınıfı | Batı | GB | 1973-2010 | 61,9 | B |
| 28 | Sturgeon sınıfı | Batı | US | 1967-2004 | 61,6 | B |
| 29 | Kilo sınıfı (Proje 877) | Doğu | SU | 1982-hizmette | 59,7 | B |
| 30 | Type 039 (Song) | Doğu | CN | 1999-hizmette | 56,0 | C |
| 31 | Rubis sınıfı | Batı | FR | 1983-hizmette | 55,3 | C |
| 32 | Victor I sınıfı (Proje 671) | Doğu | SU | 1967-1996 | 55,0 | C |
| 33 | Alfa sınıfı (Proje 705) | Doğu | SU | 1971-1996 | 54,9 | C |
| 34 | Type 209 | Batı | DE | 1971-hizmette | 54,0 | C |
| 35 | Permit (Thresher) sınıfı | Batı | US | 1961-1996 | 53,8 | C |
| 36 | Charlie I sınıfı (Proje 670) | Doğu | SU | 1968-1994 | 53,1 | C |
| 37 | Agosta sınıfı | Batı | FR | 1977-hizmette | 52,9 | C |
| 38 | Valiant sınıfı | Batı | GB | 1966-1994 | 52,0 | C |
| 39 | Tango sınıfı (Proje 641B) | Doğu | SU | 1972-2016 | 50,1 | C |
| 40 | Echo II sınıfı (Proje 675) | Doğu | SU | 1962-1994 | 47,0 | C |
| 41 | Type 206 | Batı | DE | 1973-hizmette | 46,8 | C |
| 42 | Skipjack sınıfı | Batı | US | 1959-1990 | 46,5 | C |
| 43 | Fateh sınıfı denizaltı | Doğu | IR | 2019-2026 | 44,4 | C |
| 44 | Oberon sınıfı | Batı | GB | 1960-2000 | 42,0 | D |
| 45 | Juliett sınıfı (Proje 651) | Doğu | SU | 1963-1994 | 41,2 | D |
| 46 | Type 035 (Ming) | Doğu | CN | 1974-hizmette | 40,7 | D |
| 47 | Type 091 (Han) | Doğu | CN | 1974-hizmette | 40,7 | D |
| 48 | Foxtrot sınıfı (Proje 641) | Doğu | SU | 1958-2014 | 39,4 | D |
| 49 | Daphné sınıfı | Batı | FR | 1964-2010 | 38,6 | D |
| 50 | November sınıfı (Proje 627) | Doğu | SU | 1958-1990 | 38,6 | D |
| 51 | USS Nautilus (SSN-571) | Batı | US | 1954-1980 | 36,5 | D |
| 52 | Romeo sınıfı (Proje 633 / Type 033) | Doğu | SU | 1958-hizmette | 33,6 | D |
| 53 | GUPPY dönüşümlü Balao/Tench sınıfı | Batı | US | 1947-hizmette | 33,6 | D |
| 54 | Sang-O sınıfı kıyı denizaltısı | Doğu | KP | 1991-hizmette | 33,4 | D |
| 55 | Ghadir sınıfı küçük denizaltı | Doğu | IR | 2007-hizmette | 32,1 | D |
| 56 | Zulu sınıfı (Proje 611) | Doğu | SU | 1952-1990 | 31,5 | D |
| 57 | Whiskey sınıfı (Proje 613) | Doğu | SU | 1951-2010 | 28,6 | E |

### hq (Karargâh / komuta)

19 kayıt: Batı 8, Doğu 11.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | Ukrayna tugay komuta noktası (Delta, Starlink, 2020'ler) | Batı | UA | 2022-hizmette | 63,3 | B |
| 2 | ABD tugay taktik harekât merkezi (FBCB2/BFT, 2000'ler) | Batı | US | 2003-hizmette | 61,8 | B |
| 3 | ABD tümen ana komuta yeri (CPOF, JBC-P, 2010'lar) | Batı | US | 2013-hizmette | 61,7 | B |
| 4 | Çin bölge komutanlığı müşterek komuta merkezi (2016 sonrası) | Doğu | CN | 2016-hizmette | 59,5 | B |
| 5 | Rus tugay komuta unsuru (ESU TZ, 2010'lar) | Doğu | RU | 2015-hizmette | 56,3 | C |
| 6 | NATO Müttefik Acil Müdahale Kolordusu karargâhı (ARRC, 1990'lar) | Batı | GB | 1992-hizmette | 53,1 | C |
| 7 | Rus ordu ileri komuta noktası (Ukrayna, 2020'ler) | Doğu | RU | 2022-hizmette | 49,5 | C |
| 8 | ABD tümen ana komuta yeri (MSE, SINCGARS, 1980'ler) | Batı | US | 1988-2003 | 47,9 | C |
| 9 | Sovyet tümen komuta yeri (BMP-1KSh, 1980'ler) | Doğu | SU | 1980-1991 | 46,9 | C |
| 10 | İngiliz zırhlı tugay karargâhı (FV436, Clansman, 1970'ler) | Batı | GB | 1976-2004 | 44,4 | C |
| 11 | Güney Vietnam Merkez Bürosu komutası (COSVN, 1960'lar) | Doğu | VN | 1961-1976 | 43,7 | D |
| 12 | Sovyet ordu komuta yeri (R-145BM, 1970'ler) | Doğu | SU | 1975-1991 | 42,8 | D |
| 13 | Rus ordu komuta yeri (2008 Gürcistan Savaşı) | Doğu | RU | 2008-2012 | 42,0 | D |
| 14 | ABD tugay taktik harekât merkezi (M577, 1960'lar) | Batı | US | 1962-1990 | 40,1 | D |
| 15 | Rus ordu grubu komuta yeri (Birinci Çeçen Savaşı, 1990'lar) | Doğu | RU | 1994-2000 | 38,5 | D |
| 16 | Sovyet alay komuta yeri (BTR-60PU, 1960'lar) | Doğu | SU | 1965-1990 | 37,4 | D |
| 17 | ABD tümen komuta yeri (Kore Savaşı, 1950'ler) | Batı | US | 1950-1960 | 32,4 | D |
| 18 | Çin Halk Gönüllüleri ordu karargâhı (Kore Savaşı, 1950'ler) | Doğu | CN | 1950-1958 | 31,8 | D |
| 19 | Sovyet tümen komuta yeri (1950'ler) | Doğu | SU | 1950-1965 | 30,3 | D |

### logistics (İkmal / lojistik birliği)

21 kayıt: Batı 10, Doğu 11.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | ABD tugay destek taburu (2020'ler) | Batı | US | 2020-hizmette | 68,3 | B |
| 2 | ABD muharebe ikmal kolu (MRAP korumalı, 2010'lar) | Batı | US | 2010-hizmette | 61,6 | B |
| 3 | ABD tugay destek taburu (modüler tugay, FMTV, 2000'ler) | Batı | US | 2004-hizmette | 59,3 | B |
| 4 | Çin Müşterek Lojistik Destek Kuvveti merkezi (2016 sonrası) | Doğu | CN | 2016-hizmette | 56,2 | C |
| 5 | ABD tümen destek taburu (HEMTT/PLS, 1990'lar) | Batı | US | 1993-2006 | 54,3 | C |
| 6 | Ukrayna tugay lojistiği (dağınık ikmal ve kargo İHA'ları, 2020'ler) | Batı | UA | 2022-hizmette | 53,4 | C |
| 7 | Rus maddi-teknik destek tugayı (2010'lar) | Doğu | RU | 2010-hizmette | 49,5 | C |
| 8 | ABD ileri destek taburu (HEMTT, 1980'ler) | Batı | US | 1985-2004 | 48,1 | C |
| 9 | Kuzey Vietnam 559. Grup (Ho Chi Minh yolu, 1960'lar) | Doğu | VN | 1959-1975 | 46,8 | C |
| 10 | Rus maddi-teknik destek tugayı (Ukrayna, 2020'ler) | Doğu | RU | 2022-hizmette | 44,5 | C |
| 11 | Sovyet maddi destek taburu (Ural/KamAZ, 1980'ler) | Doğu | SU | 1980-1991 | 40,9 | D |
| 12 | Rus ordu lojistiği (2008 Gürcistan Savaşı) | Doğu | RU | 2008-2010 | 40,3 | D |
| 13 | Bundeswehr ikmal taburu (MAN KAT1, 1970'ler) | Batı | DE | 1976-hizmette | 39,9 | D |
| 14 | Sovyet ordu maddi destek tugayı (Ural-4320, 1970'ler) | Doğu | SU | 1977-1991 | 38,3 | D |
| 15 | ABD ulaştırma taburu, zırhlı refakat kamyonlu (Vietnam, 1960'lar) | Batı | US | 1967-1973 | 36,8 | D |
| 16 | Sovyet maddi destek taburu (ZIL-131/Ural-375, 1960'lar) | Doğu | SU | 1966-1985 | 34,6 | D |
| 17 | ABD ikmal ve ulaştırma bölüğü (M35/M54, 1960'lar) | Batı | US | 1962-1985 | 33,5 | D |
| 18 | Rus maddi destek birliği (Birinci Çeçen Savaşı, 1990'lar) | Doğu | RU | 1994-2000 | 33,0 | D |
| 19 | ABD tümen ikmal taburu (2,5 tonluk kamyon, Kore Savaşı) | Batı | US | 1950-1960 | 28,4 | E |
| 20 | Çin Halk Gönüllüleri ikmal birliği (Kore Savaşı, 1950'ler) | Doğu | CN | 1950-1958 | 28,4 | E |
| 21 | Sovyet tümen ikmal taburu (ZIL-151/GAZ-51, 1950'ler) | Doğu | SU | 1950-1965 | 26,9 | E |

### ew (Elektronik harp)

13 kayıt: Batı 6, Doğu 7.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | 1RL257 Krasukha-4 | Doğu | RU | 2014-hizmette | 64,1 | B |
| 2 | KORAL | Batı | TR | 2016-hizmette | 60,3 | B |
| 3 | 1L269 Krasukha-2 | Doğu | RU | 2014-hizmette | 59,7 | B |
| 4 | RB-301B Borisoglebsk-2 | Doğu | RU | 2014-hizmette | 55,2 | C |
| 5 | RB-341V Leer-3 | Doğu | RU | 2015-hizmette | 54,3 | C |
| 6 | R-330Zh Zhitel | Doğu | RU | 2008-hizmette | 54,1 | C |
| 7 | ILGAR (MİLKAR-3A3) | Batı | TR | 2021-hizmette | 51,6 | C |
| 8 | Bukovel-AD | Batı | UA | 2016-hizmette | 49,8 | C |
| 9 | AN/MLQ-34 TACJAM | Batı | US | 1985-1997 | 46,0 | C |
| 10 | R-330B Mandat | Doğu | RU | 1998-hizmette | 43,4 | D |
| 11 | EDM4S Sky Wiper | Batı | LT | 2021-hizmette | 41,0 | D |
| 12 | SPN-30 radar karıştırıcı | Doğu | SU | 1975-hizmette | 36,4 | D |
| 13 | AN/TLQ-17A Traffic Jam | Batı | US | 1988-hizmette | 35,3 | D |

### loitering_munition (Kamikaze İHA)

18 kayıt: Batı 11, Doğu 7.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | Fiber optik FPV kamikaze İHA (Ukrayna yapımı) | Batı | UA | 2025-hizmette | 58,6 | B |
| 2 | Fiber optik FPV kamikaze İHA (Rus yapımı) | Doğu | RU | 2024-hizmette | 58,6 | B |
| 3 | Shahed-238 (Geran-3) | Doğu | IR | 2025-hizmette | 58,1 | B |
| 4 | Switchblade 600 | Batı | US | 2022-hizmette | 57,3 | C |
| 5 | IAI Harop | Batı | IL | 2009-hizmette | 57,3 | C |
| 6 | ZALA Lancet-3 | Doğu | RU | 2020-hizmette | 54,8 | C |
| 7 | Shahed-136 (Geran-2) | Doğu | IR | 2021-hizmette | 51,3 | C |
| 8 | AEVEX Phoenix Ghost | Batı | US | 2022-hizmette | 51,2 | C |
| 9 | STM Kargu-2 | Batı | TR | 2020-hizmette | 49,5 | C |
| 10 | An-196 Liutyi | Batı | UA | 2023-hizmette | 49,1 | C |
| 11 | FPV kamikaze İHA (Ukrayna yapımı) | Batı | UA | 2023-hizmette | 48,7 | C |
| 12 | STM Alpagu | Batı | TR | 2023-hizmette | 48,0 | C |
| 13 | IAI Harpy | Batı | IL | 1994-hizmette | 47,9 | C |
| 14 | ASN-301 | Doğu | CN | 2017-hizmette | 47,1 | C |
| 15 | Switchblade 300 | Batı | US | 2011-hizmette | 46,3 | C |
| 16 | WB Warmate | Batı | PL | 2017-hizmette | 46,0 | C |
| 17 | ZALA KUB-BLA | Doğu | RU | 2022-hizmette | 45,5 | C |
| 18 | Shahed-131 (Geran-1) | Doğu | IR | 2019-hizmette | 44,6 | C |

### carrier (Uçak gemisi)

35 kayıt: Batı 26, Doğu 9.

| Sıra | Ad | Blok | Ülke | Yıllar | Değer | Klasman |
|---|---|---|---|---|---|---|
| 1 | Gerald R. Ford sınıfı nükleer uçak gemisi | Batı | US | 2017-hizmette | 86,5 | S |
| 2 | Nimitz sınıfı nükleer uçak gemisi | Batı | US | 1975-hizmette | 79,7 | A |
| 3 | Fujian uçak gemisi (Type 003) | Doğu | CN | 2025-hizmette | 77,7 | A |
| 4 | Charles de Gaulle nükleer uçak gemisi | Batı | FR | 2001-hizmette | 68,3 | B |
| 5 | USS Enterprise (CVN-65) | Batı | US | 1961-2012 | 66,6 | B |
| 6 | Queen Elizabeth sınıfı uçak gemisi | Batı | GB | 2017-hizmette | 66,3 | B |
| 7 | Kitty Hawk sınıfı uçak gemisi | Batı | US | 1961-2009 | 65,5 | B |
| 8 | Shandong uçak gemisi (Type 002) | Doğu | CN | 2019-hizmette | 64,9 | B |
| 9 | Liaoning uçak gemisi (Type 001) | Doğu | CN | 2012-hizmette | 60,7 | B |
| 10 | Admiral Kuznetsov uçak gemisi | Doğu | SU | 1991-2017 | 58,4 | B |
| 11 | Forrestal sınıfı uçak gemisi | Batı | US | 1955-1998 | 58,4 | B |
| 12 | America sınıfı amfibi hücum gemisi | Batı | US | 2014-hizmette | 55,7 | C |
| 13 | INS Vikramaditya (Proje 11430) | Doğu | RU | 2013-hizmette | 55,6 | C |
| 14 | Admiral Gorshkov (Baku, Proje 11434) | Doğu | SU | 1987-1996 | 52,4 | C |
| 15 | Cavour | Batı | IT | 2008-hizmette | 52,1 | C |
| 16 | Midway sınıfı uçak gemisi | Batı | US | 1945-1992 | 51,2 | C |
| 17 | Audacious sınıfı uçak gemisi (Eagle, Ark Royal) | Batı | GB | 1951-1979 | 48,8 | C |
| 18 | Wasp sınıfı amfibi hücum gemisi | Batı | US | 1989-hizmette | 48,3 | C |
| 19 | Kiev sınıfı ağır uçak taşıyan kruvazör (Proje 1143) | Doğu | SU | 1975-1993 | 47,5 | C |
| 20 | Izumo sınıfı helikopter muhribi | Batı | JP | 2015-hizmette | 47,3 | C |
| 21 | Clemenceau sınıfı uçak gemisi | Batı | FR | 1961-2017 | 45,4 | C |
| 22 | Essex sınıfı uçak gemisi (SCB-27 modernizasyonu) | Batı | US | 1950-1991 | 44,8 | C |
| 23 | Hyūga sınıfı helikopter muhribi | Batı | JP | 2009-hizmette | 44,7 | C |
| 24 | Invincible sınıfı uçak gemisi | Batı | GB | 1980-2014 | 43,5 | D |
| 25 | TCG Anadolu | Batı | TR | 2023-hizmette | 43,4 | D |
| 26 | Juan Carlos I | Batı | ES | 2010-hizmette | 43,4 | D |
| 27 | HMS Hermes (R12) | Batı | GB | 1959-2017 | 42,2 | D |
| 28 | Giuseppe Garibaldi | Batı | IT | 1985-hizmette | 40,9 | D |
| 29 | Tarawa sınıfı amfibi hücum gemisi | Batı | US | 1976-2015 | 39,8 | D |
| 30 | Príncipe de Asturias | Batı | ES | 1988-2013 | 38,4 | D |
| 31 | Centaur sınıfı uçak gemisi | Batı | GB | 1953-1981 | 38,1 | D |
| 32 | Moskva sınıfı helikopter kruvazörü (Proje 1123) | Doğu | SU | 1967-1996 | 36,9 | D |
| 33 | HTMS Chakri Naruebet | Batı | ES | 1997-hizmette | 29,1 | E |
| 34 | Colossus sınıfı hafif uçak gemisi | Batı | GB | 1944-2001 | 27,3 | E |
| 35 | Shahid Bagheri (İHA gemisi) | Doğu | IR | 2025-hizmette | 26,7 | E |

#### Hava grubu

Azami: gemiye konuşlanabilen en çok hava aracı (`airWingMax`). Önerilen: dönemin tipik hava grubundan katalogda bulunan savaş uçağı, helikopter ve İHA kayıtları (`suggestedWing`). Kaynak ve gerekçe araştırma dosyasının `wingRationale` alanında.

| Ad | Azami | Önerilen hava grubu | Toplam |
|---|---|---|---|
| Gerald R. Ford sınıfı nükleer uçak gemisi | 89 | 36 F/A-18E/F Super Hornet, 12 F-35C Lightning II, 6 MH-60R Seahawk | 54 |
| Nimitz sınıfı nükleer uçak gemisi | 90 | 24 F-14A Tomcat, 24 F/A-18A Hornet, 10 A-6E Intruder, 6 SH-3 Sea King | 64 |
| Fujian uçak gemisi (Type 003) | 52 | 20 Shenyang J-15T, 20 Shenyang J-35A, 4 Z-18F | 44 |
| Charles de Gaulle nükleer uçak gemisi | 40 | 36 Dassault Rafale | 36 |
| USS Enterprise (CVN-65) | 90 | 24 F-14A Tomcat, 24 A-7D Corsair II, 12 A-6E Intruder, 8 SH-3 Sea King | 68 |
| Queen Elizabeth sınıfı uçak gemisi | 60 | 36 F-35B Lightning II, 4 AW101 Merlin (deniz) | 40 |
| Kitty Hawk sınıfı uçak gemisi | 90 | 24 F-4E Phantom II, 24 A-7D Corsair II, 12 A-6E Intruder, 8 SH-3 Sea King | 68 |
| Shandong uçak gemisi (Type 002) | 40 | 36 Shenyang J-15, 4 Z-18F | 40 |
| Liaoning uçak gemisi (Type 001) | 40 | 24 Shenyang J-15, 4 Z-18F | 28 |
| Admiral Kuznetsov uçak gemisi | 49 | 24 Su-33 (Su-27K), 10 Ka-27 | 34 |
| Forrestal sınıfı uçak gemisi | 92 | 24 F-4E Phantom II, 24 A-7D Corsair II, 12 A-6E Intruder, 8 SH-3 Sea King | 68 |
| America sınıfı amfibi hücum gemisi | 29 | 6 F-35B Lightning II, 4 AH-1Z Viper | 10 |
| INS Vikramaditya (Proje 11430) | 34 | 24 MiG-29K, 3 Ka-27 | 27 |
| Admiral Gorshkov (Baku, Proje 11434) | 32 | 12 Yak-38, 20 Ka-27 | 32 |
| Cavour | 24 | 8 AV-8B Harrier II, 12 AW101 Merlin (deniz) | 20 |
| Midway sınıfı uçak gemisi | 70 | 24 F-4E Phantom II, 24 A-7D Corsair II, 10 A-6E Intruder, 4 SH-3 Sea King | 62 |
| Audacious sınıfı uçak gemisi (Eagle, Ark Royal) | 60 | 14 F-4E Phantom II, 12 Blackburn Buccaneer, 7 SH-3 Sea King | 33 |
| Wasp sınıfı amfibi hücum gemisi | 30 | 6 AV-8B Harrier II, 4 AH-1W SuperCobra | 10 |
| Kiev sınıfı ağır uçak taşıyan kruvazör (Proje 1143) | 30 | 12 Yak-38, 16 Ka-25 | 28 |
| Izumo sınıfı helikopter muhribi | 14 | 7 MH-60R Seahawk | 7 |
| Clemenceau sınıfı uçak gemisi | 40 | 10 F-8E Crusader, 16 Dassault Super Étendard, 2 SA 316 Alouette III (silahlı) | 28 |
| Essex sınıfı uçak gemisi (SCB-27 modernizasyonu) | 80 | 24 Grumman F9F Panther, 18 Douglas A-1 Skyraider (AD) | 42 |
| Hyūga sınıfı helikopter muhribi | 11 | 3 MH-60R Seahawk | 3 |
| Invincible sınıfı uçak gemisi | 22 | 8 Sea Harrier FRS.1, 9 SH-3 Sea King | 17 |
| TCG Anadolu | 50 | 10 Bayraktar TB3 | 10 |
| Juan Carlos I | 30 | 11 AV-8B Harrier II | 11 |
| HMS Hermes (R12) | 34 | 16 Sea Harrier FRS.1, 18 SH-3 Sea King | 34 |
| Giuseppe Garibaldi | 18 | 10 AV-8B Harrier II, 1 SH-3 Sea King | 11 |
| Tarawa sınıfı amfibi hücum gemisi | 32 | 6 AV-8B Harrier II, 6 AH-1W SuperCobra | 12 |
| Príncipe de Asturias | 21 | 10 AV-8B Harrier II, 4 SH-3 Sea King | 14 |
| Centaur sınıfı uçak gemisi | 33 | 16 Hawker Sea Hawk | 16 |
| Moskva sınıfı helikopter kruvazörü (Proje 1123) | 14 | 14 Ka-25 | 14 |
| HTMS Chakri Naruebet | 12 | 6 Harrier GR.3, 6 SH-60B/F Seahawk | 12 |
| Colossus sınıfı hafif uçak gemisi | 39 | 22 Hawker Sea Fury FB.11 | 22 |
| Shahid Bagheri (İHA gemisi) | 60 | 10 Qods Mohajer-6 | 10 |
