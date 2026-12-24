# Veri denetimi: hava savunma ve deniz kategorileri (22 Kasım 2026)

Kurgusal Model BM kriz haritası Zorby Map'in hazır birlik kataloğu için yapılan veri denetimi. Puanlar soyut oyun değeridir. Kapsam: `sam`, `radar`, `ew`, `warship`, `missile_ship`, `submarine`. Yalnız `docs/katalog/arastirma/<kategori>.json` ve `<kategori>.notlar.md` dosyaları değişti.

## Yöntem

- Her kaydın hizmet yılı, kökeni, bloğu ve adı dosyadaki kaynaklarla ve dönem kronolojisiyle karşılaştırıldı. Şüpheli yıllar (Bloodhound Mk 2, HQ-22, S-350, Amiral Ronarc'h, Sa'ar 4.5, Steregushchiy, Doğan) ikinci kaynağın metninden okundu.
- Tek kaynaklı kayıtlara Vikipedi dışı ikinci kaynak eklendi: GlobalSecurity, CSIS Missile Threat, Air Power Australia, FAS, Lockheed Martin, IAI, Naval Technology, Naval Group, Air Defense Radar Museum. Eklenen her adresin HTTP durum kodu ve sayfa başlığı denetlendi (IAI sayfası otomatik istemciye standart dışı kod döndürdü; arama sonucunda görülen resmî ürün sayfasıdır).
- Puanlar standarttaki çapalara, aynı kategorideki dönem sırasına ve çarpan kuralına göre tarandı. Çapa puanlarına dokunulmadı.
- Her düzenlemeden sonra JSON ayrıştırıldı; `load.mjs` doğrulaması 0 hata verdi, `check.mjs` çalıştırıldı. Bu altı kategoride ad tekrarı yalnız bilinen varyant çiftleri (Patriot, Iowa, Arleigh Burke, Los Angeles). "Eski kayıt yeni kayıttan yüksek" çiftlerinin hepsi farklı alt sınıflar arasında (uçak gemisi ile korvet, Kirov ile füze korveti, nükleer tekne ile İran kıyı denizaltısı, uzun menzilli S-300 ile kısa ve orta menzilli İran ve Çin sistemleri).
- Web arama bütçesi denetimin ortasında doldu. Sonraki adresler yalnız bilinen sitelerin sayfa düzeninden türetilip durum koduyla doğrulandı; EW boşluklarının araştırması bu yüzden yarım kaldı.

## Sayılar

| Kategori | Denetlenen | İkinci kaynak eklenen | Alan düzeltilen | Eklenen | Çıkarılan | Yeni toplam | Tek kaynaklı kalan |
|---|---|---|---|---|---|---|---|
| sam | 54 | 42 | 4 | 3 | 0 | 57 | 0 |
| radar | 25 | 14 | 0 | 0 | 0 | 25 | 1 |
| ew | 13 | 1 | 0 | 0 | 0 | 13 | 1 |
| warship | 70 | 17 | 0 | 5 | 0 | 75 | 1 |
| missile_ship | 28 | 5 | 1 | 0 | 0 | 28 | 0 |
| submarine | 56 | 12 | 0 | 0 | 0 | 56 | 0 |
| Toplam | 246 | 91 | 5 | 8 | 0 | 254 | 3 |

"Alan düzeltilen" yıl, köken, çarpan ya da puan değişikliğidir. Yalnız gerekçesi düzeltilen iki kayıt (Roland, HQ-22) bu sütuna sayılmadı.

## sam

| Kayıt | Değişiklik | Değer | Neden ve kaynak |
|---|---|---|---|
| Bristol Bloodhound Mk 2 | serviceFrom 1958 -> 1964 | 32,6 | Ad ve puanlar Mk 2'yi tanımlıyor; 1958 Mk 1'in yılıydı. Vikipedi ve GlobalSecurity Mk 2'nin 1964'te RAF hizmetine girdiğini yazıyor. Kayıt 1960'lar Batı sütununa geçti. |
| NASAMS | çarpan 1,2 -> 1,1 | 78,1 -> 71,6 | KARARLAR: hazır füze kuralı Patriot ile aynı ölçüyle. Kayıt 1994 giriş yılını temsil ediyor; o dönemin bataryası 3 takım x 3 rampa x 6 füze = 54 (missilery.info), yani 32-63 bandı. 1,2 NASAMS II'nin 12 rampalı düzeniydi. Değer artık PAC-2'nin (72,5) altında; 1994 NASAMS'ın PAC-2'yi geçmesi kuraldan çıkmıyordu. |
| Pantsir-S1 | çarpan 1,1 -> 1,2 | 71,2 -> 77,7 | Rus ordusu bataryası 6 araç x 12 füze = 72 (StrategyPage, Army Recognition). Standart 64 ve üstüne 1,2 veriyor; aynı kuralla 60-80 füzeli Iron Dome 1,2'ydi. Önceki değer kuralın iki sisteme farklı uygulanmasıydı. |
| AN/TWQ-1 Avenger | hasar 50 -> 35 | 55,0 -> 50,6 | Hasar 50 standartta S-75, Kub ve Hawk sınıfının ölçüsü. Stinger'ın harp başlığı Chaparral (30) ve Strela-10 (30) bandında. M-SHORAD'ın 60'ı Hellfire içerdiği için ayrı kaldı. |
| Roland | gerekçe | 39,8 | Çarpan gerekçesi araç başına yazılmıştı. Kural bataryadaki hazır füzedir: 4 araç x 2 = 8, sonuç aynı (0,8). Köken FR ve Fransız-Alman ortaklığı tanımda (KARARLAR). |
| HQ-22 | gerekçe, kaynak | 67,3 | GlobalSecurity 2017 geçit töreninde hizmette gösterildiğini, Vikipedi (IISS) 2019'u yazıyor. 2019 tutuldu, aralık gerekçeye yazıldı. |

Patriot PAC-2 çapası (1,0, standart örneği) ve PAC-3 MSE (1,1, karışık GEM-T ve MSE bataryası) değişmedi. NASAMS ile birlikte gözden geçirildi; üçü de aynı ölçüye bağlı.

Eklenenler:

| Kayıt | Blok, köken, yıl | Değer | Gerekçe ve kaynak |
|---|---|---|---|
| MIM-3 Nike Ajax | Batı, US, 1954-1970 | 29,6 | Dünyanın ilk operasyonel SAM sistemi (ölçüt 3), yaklaşık 200 batarya (ölçüt 1). Bloodhound 1964'e geçince Batı 1950'lerde yalnız Nike Hercules kalıyordu. Vikipedi, FAS. |
| S-25 Berkut | Doğu, SU, 1955-1986 | 35,1 | İlk Sovyet SAM sistemi (ölçüt 3). Araştırma notu "sabit Moskova savunması" diye dışarıda bırakmıştı; standart 1.2 sabit hava savunmasını dışlamıyor (Nike Hercules da sabit), stratejik dışlama yalnız balistik füze savunma kalkanları için. Ateş birimi alay, yaklaşık 60 rampa (1,1). Vikipedi, GlobalSecurity. |
| S-350 Vityaz | Doğu, RU, 2020 | 87,2 | S-300PS'in halefi, kabul Aralık 2019, ilk teslim Şubat 2020 (TASS); Ukrayna'da kullanıldı (ölçüt 2, 4). Doğu 2020'lerde yalnız S-500 vardı. Batarya 4-8 rampa x 12 füze (1,2). Vikipedi, GlobalSecurity, TASS. |

İkinci kaynak eklenen 42 kayıt: Nike Hercules, Bloodhound, Hawk, I-Hawk, Chaparral, Rapier, Rapier 2000, Crotale, Crotale NG, Roland, Avenger, PAC-2, PAC-3 MSE, SPYDER, SAMP/T, Iron Dome, KM-SAM, David's Sling, S-75, S-125, Krug, Kub, S-200, HQ-2, Strela-1, Osa, Strela-10, S-300PT, S-300PS, S-300PMU, Buk-M1, Buk-M2, Buk-M3, Tor, Tor-M2U, S-300V, S-300V4, HQ-7, S-400, Pantsir-S1, HQ-17, HQ-22.

## radar

Puan, yıl ve köken düzeltmesi yok. Dönem sırası tutarlı; pasif sistemlerin (Kolchuga, VERA) yüksek değeri gizlenme 90'dan geliyor ve araştırma notunda gerekçeli.

İkinci kaynak eklenen 14 kayıt: AN/FPS-20 (Air Defense Radar Museum), AN/TPS-43 (FAS), AN/FPS-117 ve AN/TPS-77 (Lockheed Martin), AN/MPQ-64 Sentinel (GlobalSecurity), EL/M-2084 (IAI), P-12, P-14, P-18, P-19 (Air Power Australia, alçak bant radarları), P-40 ve 36D6 (Air Power Australia, arama radarları), 96L6 ve Nebo-M (GlobalSecurity).

## ew

Puan ve yıl düzeltmesi yok. R-330Zh Zhitel kaydına Vikipedi eklendi (birinci kaynak üreticinin ihracat sayfası).

## warship

Puan, yıl ve köken düzeltmesi yok. Aynı alt sınıfta dönem sırası ve Batı-Doğu eşleri (Kashin ile Adams, Kresta II ile Belknap, Type 054A ile Type 23, Steregushchiy ile Ada, Type 055 ile Burke Flight III) tutarlı.

Eklenenler:

| Kayıt | Blok, köken, yıl | Değer | Gerekçe ve kaynak |
|---|---|---|---|
| Midway sınıfı uçak gemisi | Batı, US, 1945-1992 | 43,7 | Uçak gemisinde her sınıf kapsamda (1.1); zırhlı uçuş güvertesi (zırh 55). Vikipedi, GlobalSecurity. |
| Kitty Hawk sınıfı uçak gemisi | Batı, US, 1961-2009 | 51,6 | Uçak gemisi sınıfı, Vietnam'dan Irak'a. Araştırmada kayıt sınırı için elenmişti. Vikipedi, GlobalSecurity. |
| USS Enterprise (CVN-65) | Batı, US, 1961-2012 | 49,0 | İlk nükleer uçak gemisi (ölçüt 3). serviceTo aktif hizmetten çekilme yılı. Vikipedi, GlobalSecurity. |
| Type 22 fırkateyn | Batı, GB, 1979 | 46,5 | 14 gemi, Falkland (ölçüt 1, 2); Romanya ve Şili'de hizmette. Vikipedi, GlobalSecurity. |
| Type 053H3 fırkateyn | Doğu, CN, 1998 | 44,5 | 10 gemi (ölçüt 1); Doğu 1990'larda yalnız iki kayıt vardı. Vikipedi gemi listesi, GlobalSecurity. |

İkinci kaynak eklenen 17 kayıt: Clemenceau, Leander, Lupo, Bremen, Yavuz, Charles de Gaulle, Queen Elizabeth, Krivak I, Grisha, Steregushchiy, Admiral Grigorovich, Admiral Gorshkov, Shandong, Independence LCS (GlobalSecurity), Type 45 ve Mogami (Naval Technology), Amiral Ronarc'h (Naval Group; teslim 17 Ekim 2025 doğrulandı).

## missile_ship

| Kayıt | Değişiklik | Neden |
|---|---|---|
| Sa'ar 6 | köken DE -> IL | KARARLAR. Gövdenin Almanya'da Braunschweig tasarımı temelinde yapıldığı tanımda zaten yazılı; gerekçe güncellendi. |

İkinci kaynak eklenen 5 kayıt (GlobalSecurity): La Combattante IIa (Type 148), Doğan (1977 hizmete giriş doğrulandı), Sa'ar 4.5, Hayabusa, Yoon Youngha.

## submarine

Puan ve yıl düzeltmesi yok. İkinci kaynak eklenen 12 kayıt (GlobalSecurity): Echo II, Tango, Type 091, Oscar II, Sang-O, GUPPY, Type 209, Type 214, Sōryū, Suffren, Dosan Ahn Changho, Taigei.

Ohio sınıfı SSGN araştırma dosyasına eklenmedi: `build.mjs` onu kalibrasyonda ekliyor, aynı kimlik dosyada olursa yapım hata verir.

## Kalan boşluklar

| Kategori | Blok | Onyıl | Durum |
|---|---|---|---|
| sam | Batı | 1950'ler | Boşluk değildi, ince kalmıştı: Bloodhound 1960'lara geçti, Nike Ajax eklendi (Nike Hercules ile iki kayıt). |
| sam | Doğu | 1950'ler, 2020'ler | İnce kalmıştı, birer kayıtla güçlendi: S-25 ve S-350. |
| radar | Doğu | 2020'ler | Açık. Niobiy-SV, Nebo-SVU-M, JY-27V, YLC-8E için teslim yılı ikinci kaynakla doğrulanamadı. |
| missile_ship | Batı | 2010'lar | Açık. K130, Gowind ve Baynunah ya 2000'lerde başladı ya da 8 gemi eşiğini karşılamıyor. |
| missile_ship | iki blok | 1950'ler | Standartta kabul edilen boşluk. |
| submarine | Doğu | 2020'ler | Açık. Yasen-M ve seri Lada varyant eşiğinin altında; Çin'in yeni tipleri için hizmet yılı yok. |
| ew | Batı 1970'ler, Doğu 1980'ler, Batı 1990'lar ve 2000'ler, Doğu 2020'ler | | Açık. Air Power Australia'nın Sovyet kara EW listesi (SPN-2/3/4, SPN-40, Pelena) hizmet yılı vermiyor; web arama bütçesi doldu. Adaylar `ew.notlar.md` içinde. |

## Kalan belirsizlikler

- Tek kaynaklı üç kayıt: Giraffe (Saab sayfaları yalnız yeni sürümleri anlatıyor, Radartutorial otomatik istemciye 404 verdi), SPN-30 (yalnız Air Power Australia), Maya (GlobalSecurity'de sayfa yok, JMSDF sayfası betikle açılmıyor).
- Pantsir-S1'in 1,2 çarpanı onu Tor-M2U (71,1) ve Buk-M3 (75,5) üstüne taşıyor. Bu kuralın sonucu; Iron Dome ile aynı ölçü. Orkestratör kısa menzilli sistemlerin bu kadar yükselmesini istemezse kural metni değişmeli, tek kayıt değil.
- S-350'nin 1,2 çarpanı tipik bataryayı 6 rampa sayıyor (kaynak 4-8); 4 rampa kabul edilirse 1,1 ve değer 80'e yakın olur.
- S-25'in çarpanı ateş birimini alay sayıyor (60 rampa). Standart S-300 ve S-400'de divizionu bataryaya denk tutuyor, S-25 için açık hüküm yok.
- Hizmet yılları yaklaşık kalanlar (ikinci kaynakla da 1-3 yıl aralık): HQ-22 (2017-2019), Pantsir-S1 (CSIS 2003, Rus kabulü 2012), Sa'ar 4.5 (Aliya 1980, Hetz 1991), Steregushchiy (Şubat ya da Ekim 2008), Nike Ajax ve S-25 `serviceTo`.
- 2026 çatışmasıyla ilgili `serviceTo` değerleri (Moudge, Shahid Soleimani, Fateh 2026; Ghadir `null`) araştırmanın kaynaklarına dayanıyor, bu denetimde yeniden doğrulanmadı.
