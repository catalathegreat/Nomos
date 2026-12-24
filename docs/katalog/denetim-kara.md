# Hazır katalog veri denetimi: kara kategorileri (22 Kasım 2026)

Kurgusal Model BM kriz haritası Zorby Map için hazırlanan birlik kataloğunun kara kısmı denetlendi. Puanlar soyut oyun değeridir; denetim gerçek teknik veri eklemedi. Kapsam: `tank`, `ifv`, `infantry`, `militia`, `special_forces`, `machine_gun`. Yalnız bu altı kategorinin `arastirma/<kategori>.json` ve `<kategori>.notlar.md` dosyaları değişti; kod, çapa dosyası ve betikler olduğu gibi kaldı.

## Yöntem

- Hizmet yılı, köken ve ad her kayıtta iki yoldan karşılaştırıldı. Birincisi kaydın kendi Vikipedi kaynağının bilgi kutusu (service, origin, dates alanları). İkincisi MilitaryFactory sayfası (ekipman) ya da GlobalSecurity ve resmî kurum sitesi (birlik tipleri).
- Eklenen her ikinci kaynak adresi curl ile açıldı ve sayfanın ilgili sistemi ya da birliği andığı kontrol edildi (HTTP 200 ve içerik eşleşmesi).
- Puanlar `check.mjs` çıktısıyla ve kategori içinde dönem ve nesil sırasına göre gözden geçirildi.
- Her düzenlemeden sonra altı dosya `JSON.parse` ile okundu; `dump.mjs` doğrulaması 0 hata verdi (953 kayıt, bütün katalog). Dosyaların biçimi korundu: tank, ifv ve militia tam girintili, öteki üçünde `scores` ve `sources` satır içi, satır sonları LF.
- Web arama kotası denetimin ortasında doldu. Kalan ikinci kaynaklar GlobalSecurity dizin sayfalarında gezinerek ve resmî site adresleri doğrudan denenerek arandı. Bulunamayanlar aşağıda ve kayıtların `rationale` alanında yazılı.

## Sayılar

| Kategori | Denetlenen | İkinci kaynak eklenen | Alan düzeltmesi yapılan kayıt | Eklenen | Çıkarılan | Tek kaynakta kalan |
|---|---|---|---|---|---|---|
| tank | 74 | 64 | 6 | 2 | 0 | 0 |
| ifv | 71 | 66 | 1 | 0 | 0 | 0 |
| infantry | 39 | 1 | 0 | 0 | 0 | 3 |
| militia | 24 | 12 | 3 | 0 | 0 | 7 |
| special_forces | 25 | 9 | 1 (yalnız not) | 0 | 0 | 4 |
| machine_gun | 37 | 31 | 4 | 1 | 0 | 2 |
| Toplam | 270 | 183 | 15 | 3 | 0 | 16 |

Denetim öncesi bu altı kategoride 199 tek kaynaklı kayıt vardı; 16'sı kaldı. Kayıt sayısı 270'ten 273'e çıktı. Çıkarılan kayıt yok; Besic dosyada kalıp `exclude` ile işaretlendi.

## tank

Düzeltilenler:

| Kayıt | Değişiklik | Neden | Kaynak |
|---|---|---|---|
| Type 74 | `serviceTo` null -> 2024; kaynak `Type_74` -> `Type_74_tank` | Tek kullanıcı Japonya 2024'te hizmetten çekti. Eski bağlantı anlam ayrımı sayfasına gidiyordu. | en.wikipedia.org/wiki/Type_74_tank, MilitaryFactory armor_id=95 |
| M60T Sabra | `origin` TR -> IL | Standart 1.3: köken tasarımcı ülkedir. Modernizasyonu IMI tasarladı, Türkiye kullanıcı. Tanım Türkiye'yi zaten anıyor. | MilitaryFactory armor_id=522 (İsrail), Vikipedi |
| T-84, BM Bulat, BM Oplot | `bloc` east -> west | KARARLAR'daki Ukrayna kuralının gerekçesi (2014 sonrası Batı yanlısı üretici) BTR-4'e açıkça uygulanıyor. Aynı üretici grubunun (KMDB, Malışev) tankları tutarlılık için aynı bloğa alındı. Orkestratör onayı gerekir; geri alma yalnız `bloc` alanıdır. | KARARLAR.md |
| T-14 Armata | `rationale` | KARARLAR: kalır. Tanım sınırlı ve doğrulanmamış seri teslimatı zaten yazıyor; gerekçedeki "orkestratöre not" karara çevrildi. | KARARLAR.md |

Eklenenler:

| Kayıt | Blok, yıl | Değer | Neden | Kaynak |
|---|---|---|---|---|
| M47 Patton | Batı US, 1952 | 30,8 (M48'in altında) | 8000'i aşan üretim, 1965 Hint-Pakistan ve 1967 savaşları (ölçüt 1-2); Türkiye'nin en kalabalık tanklarından | Vikipedi, MilitaryFactory armor_id=33 |
| Type 62 hafif tankı (WZ131) | Doğu CN, 1963 | 21,9 (PT-76 ile Type 59 arası) | Doğu 1960'lar yalnız iki kayıttı; 1500'ü aşan üretim, 1979 Çin-Vietnam Savaşı | Vikipedi, MilitaryFactory armor_id=172 |

İkinci kaynak: tek kaynaklı 64 kaydın hepsine MilitaryFactory sayfası eklendi (varyantlarda aile sayfası). Yıl karşılaştırmasında düzeltme gerektiren başka fark çıkmadı. MilitaryFactory'nin farklı yıl verdiği ama Vikipedi'nin kayıtla uyuştuğu durumlarda kayıt korundu: Type 69 (MF 1982 Type 69-II yılı; Vikipedi 1972), T-80B (MF 1982; Vikipedi ve kayıt 1978), K1 (MF 1986; kayıt 1987), M1A1 (MF 1986; kayıt 1985), Karrar (MF 2018 ilk teslim planı; Vikipedi 2020), M60T (MF ilk teslim 2005; Vikipedi 2007).

## ifv

- BTR-4 `bloc` east -> west (KARARLAR, köken UA). Gerekçe metni buna göre yeniden yazıldı.
- 66 tek kaynaklı kayda MilitaryFactory sayfası, BTR-82A'ya GlobalSecurity `btr-82.htm`, ZBD-05'e GlobalSecurity `zbd-2000.htm` eklendi.
- LAV-25 kökeni KARARLAR'la zaten uyumlu (CA).
- Hizmet yılları Vikipedi bilgi kutusuyla uyumlu; düzeltme gerekmedi.

## infantry

- 75. Ranger Alayı'na GlobalSecurity `75rr.htm` eklendi.
- Yıl ve blok farkı çıkmadı.
- Tek kaynakta kalanlar: Rus seferber askeri (2022), Kuzey Kore askeri (Kursk, 2024), Doğu Alman NVA motorlu tüfek askeri (1974).

## militia

| Kayıt | Değişiklik | Neden |
|---|---|---|
| Besic gönüllüsü | `"exclude": true`, gerekçe | KARARLAR: uygulama kopyasına girmez, çapa olarak dosyada kalır |
| Kuzey İttifakı | `bloc` east -> west; `desc`, `descEn`, gerekçe | KARARLAR: Batı. Tanım artık 1990'lardaki Rus ve İran desteğini, 2001'deki ABD ortaklığını yazıyor |
| Venezuela Bolivarcı Milisi | gerekçe | KARARLAR: Doğu (blok zaten Doğu'ydu) |

- İkinci kaynak eklenen 12 kayıt: Ukrayna Bölgesel Savunma, Kaitseliit, Polonya WOT, Peşmerge, Zemessardze, Hemvärnet, Rus BARS, Kuzey İttifakı, Suriye NDF, Küba MTT, Venezuela milisi, Çin halk milisi. Küba MTT'nin 1 Mayıs 1980 kuruluşu GlobalSecurity ile doğrulandı.
- Tek kaynakta kalanlar: Dhofar fırkası, Türk köy korucusu, Irak Uyanış (Sahve), Viet Cong, Doğu Alman İşçi Sınıfı Muharebe Grupları, Kuzey Kore Kızıl Muhafızları, Afgan Sarandoy.
- Yeni boşluk: Kuzey İttifakı Batı'ya geçince Doğu 1990'lar boşaldı. Tacikistan Halk Cephesi (1992-1997, Rusya destekli hükümet milisi) incelendi; yalnız Vikipedi doğruluyor ve standart 1.1'deki çatışmalardan değil, eklenmedi. Gerekçe `militia.notlar.md` içinde.

## special_forces

- İkinci kaynak eklenen 9 kayıt: Delta (2010), Rus SSO, Ukrayna HUR, Ukrayna SSO, KSK, GROM, SEAL (1962), Yeşil Bereliler (1952), GRU Spetsnaz (1950). KSK (20 Eylül 1996), GROM (13 Temmuz 1990) ve Yeşil Bereliler (1952) kuruluşları bu kaynaklarla doğrulandı.
- Rus SSO çapasına not düşüldü: GlobalSecurity komutanlığın 2012 başında kurulduğunu yazıyor. Çapa yılı (2013) değiştirilmedi.
- Tek kaynakta kalanlar: Bordo Bereliler (1992), ÇHKO özel harekât (2005), GSG 9 (1972), Kuzey Kore 124. Birlik (1968).

## machine_gun

| Kayıt | Değişiklik | Neden | Kaynak |
|---|---|---|---|
| Type 77 | `serviceFrom` 1980 -> 1977 | Kayıtta "yaklaşık" yazıyordu; iki kaynak 1977 veriyor | Vikipedi, MilitaryFactory smallarms_id=209 |
| Daewoo K3 | `serviceFrom` 1989 -> 1991 | Kayıtta "yaklaşık" yazıyordu; iki kaynak 1991 veriyor | Vikipedi, MilitaryFactory smallarms_id=387 |
| Bren | ad "Bren (L4, 7,62 mm)" -> "Bren (7,7 mm ve L4 7,62 mm)", `nameEn` aynı biçimde | Kayıt 1938 yıllı ilk sürümü ve Kore kullanımını da kapsıyor; eski ad yalnız 1950'lerin sonundaki L4'ü anıyordu | Kaydın kendi tanımı |
| RPL-20 | `desc`, `descEn`, gerekçe | KARARLAR: kalır, tanımda teslimat beyanlarının çelişkili olduğu yazılır | KARARLAR.md |

Eklenen: QJZ-89 (12,7 mm), Doğu CN, 1989, değer 56,3 (Type 77 ile QJZ-171 arası). Type 77 düzeltmesi Doğu 1980'leri boşaltıyordu; QJZ-89 ÇHKO standardı ve QJZ-171 kaydında öncül olarak anılıyor. Kaynaklar: Vikipedi, MilitaryFactory smallarms_id=1368, weaponsystems.net (ikisi de 1989).

- 31 kayda MilitaryFactory ikinci kaynağı eklendi (M2HB, AA-52, RPK-74 dahil).
- Tek kaynakta kalanlar: Bren, Kongsberg Protector / CROWS.
- Batı 1970'ler boşluğu sürüyor. MilitaryFactory M240'ı 1977 yılıyla ayrı listeliyor, ama FN MAG'ın lisans türevi ve varyant eşiğini geçmiyor.

## Puan denetimi

Çapalara dokunulmadı; puan değişikliği yapılmadı. Bulgular:

- Aynı alt sınıfta eski sistemin yeni ve üstün sistemden yüksek kaldığı çift yok. `check.mjs`'in işaretlediği eski > yeni çiftleri farklı alt sınıflar arasında: ana muharebe tankı ile tekerlekli tank avcısı (Centauro II), IFV ile MRAP ya da hafif araç (Tigr, M1114, MaxxPro, Kirpi, ACV, Griffon, AMPV), ağır makineli ile hafif makineli (KPV ile RPK-74).
- Batı ve Doğu arasındaki farklar çapa çiftleriyle orantılı. Örnek: T-72B ile Leopard 2A4 arasında 16, T-90M ile M1A2 SEPv3 arasında 12 puan. Aynı nesilde gerekçesiz sapma bulunmadı.
- Sınırda kalan iki çift değiştirilmeden bırakıldı. K21 (2009, 58,0), CV90'ın (1994, 59,7) biraz altında; fark K21'in hafif yüzer zırhından geliyor. T-90 (1992, 60,9) de T-80U'nun (1985) altında; T-72 soyu ve erken atış kontrolü nedeniyle bu kabul edilebilir.
- Çarpanlar altı kategoride de 1. Menziller tavan içinde; namludan atılan füzeli tanklar ve ATGM'li IFV'ler kaynak menzilini taşıyor.
- `build.mjs`'in T-80U için uyguladığı kalibrasyon düzeltmesi (zırh 66, isabet 65) araştırma dosyasına işlenmedi. Betik onu her üretimde uyguluyor; çakışma olmasın diye dokunulmadı.

## Kalan belirsizlikler (orkestratöre)

1. T-84, BM Bulat ve BM Oplot'un Batı'ya alınması KARARLAR'ın Ukrayna kuralını BTR-4 dışına genişletiyor. Kural yalnız listelenen sistemler için düşünüldüyse bu üç kaydın `bloc` alanı `east`e geri çekilmeli.
2. M60T Sabra kökeni IL oldu. Türkiye kendi varyantı sayılsın isteniyorsa (PT-91 örneğindeki gibi) TR'ye dönülebilir; ancak tasarım Türkiye'de yapılmadı.
3. Militia Doğu 1990'lar boş. Uygun aday için ikinci kaynak bulunamadı.
4. 16 kayıt tek kaynakta. Hepsinin `rationale` alanında "ikinci kaynak bulunamadı" notu var. Web arama kotası dolduğu için yalnız doğrudan site taraması yapılabildi; kota yenilenince bu 16 kayıt için ikinci bir tur önerilir.
5. MilitaryFactory sayfaları varyantlarda aile sayfasıdır (T-72B, M1A2 SEPv3 gibi). Köken ve aile doğrulaması güçlü, varyant yılı için Vikipedi asıl kaynak olmaya devam ediyor.
6. XM250 için MilitaryFactory M250 adını ve 2025 yılını veriyor; kayıt Military Times'a dayanarak 2024 ilk birlik teslimini koruyor.
7. `docs/katalog/betikler/dump.txt` doğrulama sırasında `dump.mjs` tarafından üretilen bir çıktı dosyasıdır; commit'e girmemeli.
