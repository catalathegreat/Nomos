# Veri denetimi: hava kategorileri (22 Kasım 2026)

Kurgusal Model BM kriz haritası Zorby Map'in hazır birlik kataloğu için yapılan veri denetimi. Puanlar soyut oyun değeridir. Kapsam: `fighter`, `bomber`, `helicopter`, `drone`, `manpads`, `aa_gun`. Yalnız `docs/katalog/arastirma/<kategori>.json` ve `<kategori>.notlar.md` dosyaları değişti.

## Yöntem

- Her kaydın hizmet yılı, kökeni, bloğu ve adı, dosyadaki iki kaynakla ve dönem kronolojisiyle karşılaştırıldı. Şüpheli yıllar web aramasıyla ikinci kaynaktan doğrulandı.
- Tek kaynaklı ve yalnız Vikipedi kaynaklı kayıtlara Vikipedi dışı bir kaynak eklendi (FAS, GlobalSecurity, Army Recognition, Army Technology, üretici ya da ordu sayfası). Eklenen adreslerin hepsi arama sonucunda görülen sayfalardır. Altı kategoride tek kaynaklı ya da yalnız Vikipedi kaynaklı kayıt kalmadı.
- Puanlar standarttaki çapalara ve aynı kategorideki dönem sırasına göre tarandı. Çapa puanlarına dokunulmadı.
- Her düzenlemeden sonra JSON ayrıştırıldı; `load.mjs` doğrulaması (0 hata), `check.mjs` ve `caps.mjs` çalıştırıldı. `caps.mjs` yalnız `manpads-hn-5 4.4` için ondalık uyarısı veriyor; bu, kayan nokta yuvarlamasından gelen yanlış alarmdır.

## Sayılar

| Kategori | Denetlenen | İkinci kaynak eklenen | Alan düzeltilen | Eklenen | Çıkarılan | Yeni toplam |
|---|---|---|---|---|---|---|
| fighter | 79 | 4 | 7 | 1 | 0 | 80 |
| bomber | 28 | 3 | 3 | 0 | 0 | 28 |
| helicopter | 31 | 1 | 0 | 0 | 0 | 31 |
| drone | 36 | 8 | 1 | 1 | 0 | 37 |
| manpads | 26 | 20 | 1 | 0 | 0 | 26 |
| aa_gun | 24 | 19 | 1 | 0 | 0 | 24 |
| Toplam | 224 | 55 | 13 | 2 | 0 | 226 |

## fighter

Düzeltilenler:

| Kayıt | Değişiklik | Değer | Neden ve kaynak |
|---|---|---|---|
| F-14A Tomcat | isabet 62 -> 70 | 50,5 -> 51,6 | AWG-9 darbe Doppler radar ve aktif radar güdümlü AIM-54, ölçekte 75 bandıdır. Yarı aktif füzeli 1979 F-15C'nin (66) altında kalması tutarsızdı. |
| F-15C Eagle | hasar 65 -> 60 | 60,4 -> 59,5 | Aynı kuşak Su-27S çapasıyla (55) gerekçesiz 10 puan fark vardı; 1979 yapılandırmasında kara taarruzu yok. |
| Chengdu J-10A | hasar 55 -> 62, isabet 60 -> 70 | 52,8 -> 55,4 | 2004 uçağı, darbe Doppler radar ve aktif radar güdümlü PL-12 ile 1979 F-16A ile eş puandaydı. Şimdi F-16A ile F-16C Blok 50 arasında. |
| JF-17 Thunder | hasar 45 -> 55, isabet 50 -> 62, karşı tedbir 35 -> 40 | 44,2 -> 48,3 | Gerekçe "MiG-29 ile F-16A arasında" diyordu, değer ikisinin de 6-7 puan altındaydı. Blok II'nin SD-10 aktif radar füzesi isabete yansıtıldı; gerekçe "FA-50 ile MiG-29 arasında" olarak düzeltildi. |
| SEPECAT Jaguar | köken FR -> GB | | KARARLAR. Tanımda İngiliz-Fransız ortaklığı zaten yazılı. |
| Shenyang J-35A | tanım | | KARARLAR: seri teslimatın yeni ve sınırlı olduğu iki dilde yazıldı. |
| Lightning F.6 | gerekçe | | F.1'in 1960 giriş yılı ile F.6 (1965) puanları ayrımı yazıldı (BAE Systems mirası, RAF). |

Eklenen: F-8E Crusader (Batı, US, 1957-1999, değer 31,0). Araştırma notunda "ölçüt 1-2'ye yakın" diye bırakılmıştı; 1.200'ü aşan üretim ve Vietnam it dalaşları nedeniyle açıldı. Kaynak: Vikipedi, GlobalSecurity (Fransa 1999 sonunda Rafale M ile değiştirdi), ABD Donanması Tarih ve Miras Komutanlığı.

İkinci kaynak: Lightning F.6 (BAE Systems), Sea Harrier FRS.1 (GlobalSecurity; Nisan 1980 girişi doğrulandı), Su-30MKK (GlobalSecurity; ilk 10 uçak Aralık 2000), Su-30SM (Airforce Technology; ilk iki uçak Kasım 2012).

## bomber

| Kayıt | Değişiklik | Değer | Neden ve kaynak |
|---|---|---|---|
| AC-130H Spectre | serviceFrom 1969 -> 1972 | 36,2 | USAF Hurlburt bilgi notu H modelinin 1972'de sahaya çıktığını, AC-130E'lerin H'ye dönüşümünün 1973'te sürdüğünü yazıyor. Kayıt 1960'lardan 1970'ler Batı sütununa geçti. Kaynak eklendi (GlobalSecurity AC-130H). |
| Su-24M | hasar 58 -> 62, isabet 50 -> 58 | 47,3 -> 49,4 | Puanlar M modeline göre verildiği hâlde lazer güdümlü mühimmatı olmayan 1967 F-111A ile aynı isabetteydi. Şimdi F-111A ile F-111F arasında. |
| Tu-95MSM | gerekçe | | 2015 tesliminin birinci aşama modernizasyon (Kh-101) olduğu, tam MSM paketinin 2020 sonrası geldiği yazıldı (Army Recognition, Janes). |

İkinci kaynak: Mirage IVA (Dassault; Ekim 1964 operasyonel), Canberra (BAE Systems; Mayıs 1951 ilk filo).

## helicopter

Puan ve yıl düzeltmesi yok. Alouette III kaydına GlobalSecurity eklendi. Diğer 30 kayıt iki kaynaklı; giriş yılları ve kökenler tutarlı. Tiger kökeni FR ve tanımda Fransız-Alman ortaklığı yazılı (KARARLAR).

## drone

| Kayıt | Değişiklik | Neden ve kaynak |
|---|---|---|
| ScanEagle | serviceFrom 2005 -> 2004 | ABD Deniz Piyadeleri Temmuz 2004, Donanma Temmuz 2005 (Naval Technology, Boeing-Insitu). |

Eklenen: An-196 Liutyi (Batı, köken UA, 2023, çarpan 0,7, değer 24,5). Önceki not blok belirsizliği yüzünden açmamıştı; KARARLAR Ukrayna sistemlerini Batı saydığı için açıldı. İlk seri parti Ağustos 2023, Rusya içindeki rafineri saldırıları (Vikipedi, Militarnyi, Euronews). Puanlar Shahed-136 çapasıyla eş bantta.

İkinci kaynak: AQM-34 (ABD Hava Kuvvetleri Ulusal Müzesi; 1964 Vietnam), Pchela-1T (StrategyPage), ScanEagle (Naval Technology), MQ-1C (Army Technology), TB2 (Baykar; 2014 envanter), WZ-7 (GlobalSecurity), Ukrayna FPV (Euromaidan Press), Rus fiber optik FPV (Vikipedi Ushkuynik KVN, RFE/RL).

## manpads

| Kayıt | Değişiklik | Neden ve kaynak |
|---|---|---|
| Type 91 | ad "Type 91 Kin-SAM" -> "Type 91 (SAM-2)", İngilizce "Type 91 (SAM-2, Hand Arrow)" | "Kin-SAM" araç üstü Type 93'ün adıdır. Japonya Savunma Bakanlığı beyaz kitabı Type 91'i "portable SAM (SAM-2)" diye listeler; GlobalSecurity aynı. |

İkinci kaynak eklenen 20 kayıt: Redeye ve Stinger (designation-systems.net), Stinger RMP (FAS), Blowpipe, Javelin, Type 91, Chiron, HN-5A, QW-1 (GlobalSecurity), RBS 70, Grom, Strela-2, Strela-3, Igla-1, Igla, Igla-S, Misagh-2, Verba (Army Recognition), Starstreak ve RBS 70 NG (Army Technology). Yıllar bu kaynaklarla uyumlu: Strela-2 1968, Strela-3 Ocak 1974, Igla-1 Mart 1981, Igla 1983, RBS 70 1977, Javelin 1984-85 kışı, Grom 1995, Starstreak 1997, Chiron 2005, RBS 70 NG 2011.

## aa_gun

| Kayıt | Değişiklik | Neden ve kaynak |
|---|---|---|
| KORKUT | serviceFrom 2016 -> 2019 | Seri üretim Mart 2017; Mayıs 2018'e planlanan ilk teslimat Mart 2019'da yapıldı, Kasım 2019'da toplam 13 sistem (GlobalSecurity, Daily Sabah, Army Recognition). Onyıl değişmedi. |

İkinci kaynak eklenen 19 kayıt: ZPU-4, S-60, KS-19, ZSU-57-2, M53/59, ZU-23-2, Shilka, Tunguska, M163 (FAS), Bofors L/70, M42, Gepard, GDF ve Skyguard, K30, KORKUT (GlobalSecurity), Type 87, MANTIS, PGZ-95 (Army Technology), Centurion C-RAM (ABD Ordusu C-RAM program sayfası). Doğrulanan yıllar: Bofors L/70 1951, M42 1953, Type 87 1987, C-RAM 2005, MANTIS 2011 (Luftwaffe; resmî kabul Kasım 2012).

## KARARLAR uygulaması

- Jaguar kökeni GB, J-35A tanım notu, JF-17 Doğu ve CN (tanımda ortaklık yazılı), Tiger FR (tanımda ortaklık yazılı), Ukrayna FPV ve Liutyi Batı ve UA.
- Besic ve `exclude` alanı bu altı kategoriyi ilgilendirmiyor (milis kategorisinde).
- NASAMS ve Patriot çarpanı `sam` kategorisinde; bu denetimin kapsamı dışında.

## Kalan boşluklar

| Kategori | Blok | Onyıl | Durum |
|---|---|---|---|
| manpads | Batı ve Doğu | 1950'ler | Standartta kabul edilen boşluk. |
| manpads | Batı | 2020'ler | Kapanmadı. Piorun 2 (Grzmot) geliştirme aşamasında; Ağustos 2026'daki büyük sözleşme mevcut Piorun için. NGSRI program aşamasında. |
| manpads | Doğu | 2020'ler | Kapanmadı. 2020-2026 arasında seri teslimatı başlamış yeni tip bulunamadı. |
| aa_gun | Doğu | 2010'lar | Kapanmadı. Rusya füzeli sistemlere geçti; Çin'de PGZ-09 (2009) ile Type 625 (2023) arasında top sistemi yok. |
| bomber | Doğu | 1990'lar | Kapanmadı. Yeni tip ya da eşiği geçen varyant yok. |
| bomber | Batı | 2020'ler | Kapanmadı. B-21'in ilk teslimi 2027'de bekleniyor. |
| helicopter | Doğu | 1950'ler | Standartta kabul edilen boşluk. |
| helicopter | Batı | 2020'ler | Kapanmadı. AW249 Fenice'nin ilk teslimi 2027'ye planlı (FlightGlobal, Mart 2026). |
| drone | Batı ve Doğu | 1950'ler | Standartta kabul edilen boşluk. |

## Kalan belirsizlikler

- Kaynaklar arasında farklı yıllar (değiştirilmedi): Stinger RMP üretimi 1987, birliğe ilk teslim 1989 (çapa yılı); Verba 2014 ya da 2015 (çapa yılı); Igla-S 2002 ya da 2004; QW-1 1992, ilk gösterim 1994; Pchela-1T 1997 ya da 2000; WZ-7 2018, kamuya açılış 2021; K30 Biho 1999 (Vikipedi), seri teslimat 2002-2007 (GlobalSecurity). K30 için 2002 alınırsa 1990'lar Batı `aa_gun` sütunu boşalır.
- Alt model yılı: bazı kayıtlar tipin ilk giriş yılını taşıyıp sonraki alt modelin puanlarını kullanıyor ve bunu gerekçede yazıyor (A-7D, Harrier GR.3, JH-7A, JAS 39C, Lightning F.6, Vulcan B.2, Su-24M, MiG-27K, Lynx AH.7, Gazelle HOT). Standart 1.5 varyant kaydına varyantın yılını öngörür; bunlar varyant eşiğinin altında tek kayıtta birleşmiş sayılıp ilk giriş yılında bırakıldı. Orkestratör alt model yılını isterse JH-7A (2004), Su-24M (1983) ve Vulcan B.2 (1960) onyıl değiştirir; JH-7A ve Su-24M değişirse Doğu 1990'lar `fighter` ve Doğu 1970'ler `bomber` sütunları incelir ya da boşalır.
- `build.mjs`: F-15C düzeltmesi isabeti 66 yapıyor ve gerekçeyi kendi metniyle değiştiriyor. Bu denetimin hasar düzeltmesi (60) katalogda kalır, ama gerekçe metni `build.mjs`'deki olur; orkestratör gerekçeyi güncellemek isteyebilir. A-6E, Harop ve CH-4B `build.mjs` ile eklendiği için araştırma dosyalarına alınmadı (aynı kimlik `add` adımını durdururdu).
- GlobalSecurity sayfaları doğrudan okumaya kapalı (403); eklenen GlobalSecurity adresleri arama sonuçlarında görülen sayfalardır, içerikleri arama özetinden doğrulandı.
- 2S38 Derivatsiya-PVO ve Type 625 için teslim edilen sayı açık değil; kayıtlar araştırma notundaki gerekçeyle duruyor.
