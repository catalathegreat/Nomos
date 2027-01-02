# Hazır birlik kataloğu: orkestratör kararları (22 Kasım 2026)

Kurgusal Model BM kriz haritası; gerçek zamanlı çalışan bir harita simülasyonu. Bu belge araştırma ve kalibrasyonun
açık bıraktığı soruların kararlarını tutar. Standart: `STANDART.md`. Sıralama: `SIRALAMA.md`.

## Kullanıcının kuralları

- Her kategoride birliği sıfırdan oluşturma bugünkü gibi kalır. Hazır katalog ona ek bir seçenektir; eski akış
  silinmez, değişmez.
- Katalog ayrıntılı ve eksiksiz bitirilir: 1950-2026, Batı ve Doğu, 24 kategorinin hepsi, günümüzdekiler dahil.
- Puanlar oyun değeridir (0-100). Kataloğa gerçek teknik veri girmez.

## Açık kararlar

| Konu | Karar |
|---|---|
| T-14 Armata, J-35A | Kalır. Tanımda seri teslimatın sınırlı ya da yeni olduğu yazılır. |
| Ukrayna sistemleri (Stugna-P, BTR-4, Bohdana, Grom, Ukrayna FPV, Bukovel-AD) | Blok Batı (2014 sonrası Batı yanlısı üretici). Köken UA. |
| Kuzey İttifakı | Blok Batı (2001'de ABD ile birlikte). Tanımda 1990'lardaki desteğin farklı olduğu yazılır. |
| Venezuela milisi | Blok Doğu (Rusya ve Çin çizgisinde). |
| SEPECAT Jaguar | Köken GB (İngiliz-Fransız ortak; tanımda yazılır). |
| Eurocopter Tiger, Roland | Köken FR (Fransız-Alman ortak; tanımda yazılır). |
| Sa'ar 6 | Köken IL (gövde Almanya'da yapıldı; tanımda yazılır). |
| JF-17 | Blok Doğu, köken CN (Çin-Pakistan ortak; tanımda yazılır). |
| LAV-25 | Köken CA. |
| Besic (İran) | Uygulama kopyasına girmez: standart, devletlerin terör örgütü saydığı yapıları dışarıda bırakır. Çapa tablosunda yalnız ölçek örneği olarak kalabilir. |
| RPL-20, KN-25 | Kalır. Tanımda teslimat beyanlarının çelişkili olduğu yazılır. |
| NASAMS ve Patriot çarpanı | Standarttaki "bataryadaki hazır füze" kuralı iki sisteme aynı ölçüyle uygulanır; veri denetimi ikisini birlikte gözden geçirir. 1994 NASAMS'ın PAC-2'nin üstünde kalması kuraldan çıkıyorsa gerekçesi yazılır, çıkmıyorsa düzeltilir. |
| Tek kaynaklı kayıtlar (477) | Veri denetimi her kaydın hizmet yılını, kökenini ve bloğunu ikinci bir kaynakla doğrular; bulamazsa nedenini yazar. |
| Boşluk notu dosya adı | `<kategori>.notlar.md` kullanılır. |

## Düzeltme 1. geçiş kararları (22 Kasım 2026)

Ürün ve veri denetiminin (`docs/denetim/katalog-2026-11-22/`) karar isteyen bulguları. Gerekçe `duzeltme.md` dosyasında.

| Konu | Karar |
|---|---|
| Kalibre ve ağırlık sınıfı (V-3) | Adda künye olarak kalır ("ZU-23-2 (23 mm, çekili)", "2,5 tonluk kamyon"). Tanımda yazılmaz, sözcükle anlatılır (ağır havan, ikiz toplu, orta kamyon). Hız sınıfı ("Mach 2") tanımda da yazılmaz, "ses üstü" denir. Kural STANDART 5'te, denetimi `betikler/load.mjs` ve `test/v20-katalog-veri.test.js`'te. |
| Iowa zırhlıları modern muhriplerin önünde (V-9) | Kabul. Standart gemi ölçeğinde `health` 100'ü zırhlı savaş gemisine, `armor` 85'i Iowa'ya veriyor; yüksek değer bu ölçeğin sonucu. Oyunda Iowa dayanıklı ama sensör ve isabeti zayıf bir gemidir; sıra savaş değerini gösterir, aynı rolde üstünlük iddiası değildir. |
| Zumwalt sınıfı (V-11) | Kayıt açıldı (ölçüt 4, 2015 sonrası amiral sistem). |
| Akıncı ve TB3 (V-8) | Akıncı MQ-9A çapasının düzeyine çekildi, TB3 MQ-1C ve Wing Loong II'nin altına alındı. Altay T1 değişmedi: K2 soyundan top ve atış kontrolüyle 2025 tankı; puanların tahmini olduğu kaydının gerekçesinde yazılı. |

## Düzeltme 2. geçiş kararları (22 Kasım 2026)

Son doğrulamanın (`docs/denetim/katalog-2026-11-22/dogrulama.md`) notları. Gerekçe `duzeltme.md` dosyasında.

| Konu | Karar |
|---|---|
| Hizmet yılı ölçütü (D-3, D-4) | `serviceFrom` hizmete giriş yılıdır: geminin sancak ve flama çekmesi, uçak ve kara sisteminde birliğe ilk doğrulanmış seri teslim. Fabrika teslimi, ilk uçuş ve devlet testi için teslim sayılmaz. Sınıf kaydında yıl, hangi ülkede olursa olsun sınıfın ilk hizmete giren gemisinin yılıdır. Tu-160M 2025 (ilk birlik teslimi), FDI 2025 (Yunan Kimon, 18 Aralık 2025). |
| Tek kaynaklı kayıtlar | 20 kayıttan 18'ine ikinci kaynak eklendi. Sarandoy ve SPN-30 tek kaynakta kaldı; nedeni kayıtların gerekçesinde ve kategori notunda. |
| Araştırma betikleri | Yollar betiğin kendi konumundan çözülür (`import.meta.url`); betikler hangi depodan koşulursa o deponun `docs/katalog` klasörüne yazar. Ara çıktılar (`log.json`, `dump.txt`) depoya girmez. |

## v21 kararları: kamikaze İHA ve uçak gemisi kategorileri (22 Kasım 2026)

Kullanıcı kuralı: İHA işinden sonra gemilere uçak gemisi de eklenir, Batı ve Doğu olarak. Kategori tanımları orkestratörün kararıdır (`loitering_munition`, `carrier`; STANDART 2.5). Veri raporu `denetim-v21.md`.

| Konu | Karar |
|---|---|
| Tek kullanımlık mühimmat | Shahed, Lancet, Switchblade, Harop, Liutyi, FPV kamikaze ve benzerleri `drone` kategorisinden `loitering_munition` kategorisine taşındı. Yeni kimlik `loitering-munition-<ad>`, eski kimlik `rationale` alanında. Çarpan 0,7'den 1'e: yeni atış biçimi mühimmatı harcar. |
| Uçak gemisi | Uçak gemileri ve Moskva `warship` kategorisinden `carrier` kategorisine taşındı. Yeni kimlik `carrier-<ad>`, eski kimlik `rationale` alanında. Kayıt artık gemiyi ve tipik hava grubunu birlikte tanımlar; `damage` hava grubunun vurucu gücü, menzil hava grubunun muharebe yarıçapıdır. |
| Helikopter gemileri (Moskva, Hyūga, Izumo) | `carrier`. Ölçüt: uçuş güvertesi gövdenin en az yarısı, hangar on ve üstü hava aracı, ana silah hava grubu. Kıçta helikopter güverteli kruvazörler (Jeanne d'Arc, Vittorio Veneto) `warship` sınıfındadır, eklenmedi. |
| Kiev ve Kuznetsov | `carrier`. Yak-38 ve Su-33 grubu zayıf vurucu; geminin ağır gemisavar füzeleri `damage` alanına en fazla 10 puan ekler. Kiev'in dördüncü gemisi Baku (Admiral Gorshkov) daha güçlü radar ve hava savunmasıyla varyant eşiğini geçtiği için ayrı kayıt (`variantOf: carrier-kiev`). |
| Invincible, Garibaldi, Príncipe de Asturias, Chakri Naruebet | `carrier` (hafif uçak gemisi, Harrier grubu). |
| Amfibi hücum gemileri | Sabit kanatlı vurucu grup (STOVL uçak ya da silahlı İHA) taşıyorsa `carrier`: Tarawa, Wasp, America, Juan Carlos I, TCG Anadolu. Yalnız helikopter taşıyanlar standart 1.2 gereği kapsam dışı kalır: Mistral, Type 075, Dokdo, Canberra, Iwo Jima. Trieste F-35B sertifikasyonu doğrulanınca yeniden bakılır. |
| Izumo dönüşümü | Tek kayıt, helikopter düzeni (2015). Kaga'nın ilk aşaması 2024'te bitti ama dönüşüm tamamlanmadı ve Japon F-35B'leriyle rutin uçuş yok; hizmet yılı ölçütü (2. geçiş kararları) bu yüzden ayrı varyant açtırmaz. Dönüşüm bitince F-35B varyantı açılır. |
| Type 076 Sichuan | Açılmadı: Ağustos 2026 itibarıyla son denemelerde, hizmete girişi doğrulanmadı. |
| Shahid Bagheri (İran) | Açıldı: Şubat 2025'te IRGC Donanması'na katıldı. Devlet donanmasıdır (İran Doğu bloğu); devlet dışı yapı kuralına girmez. Durum notu (v22 düzeltme V-3): Mart 2026'da vuruldu ve yandı (CENTCOM, birden çok kaynak); son durumu doğrulanmadı, `serviceTo` boş. |
| Blok dışı ülkelerin gemileri (Hindistan, Tayland, Brezilya, Arjantin, Endonezya) | Blok kuralı tasarım soyuna göre uygulanır (standart 1.2 ve 1.3). Başka bloğun gemisini kullanan ülke kaydı tasarım soyunun kaydında anılır: INS Viraat Hermes kaydında, Vikrant ve Minas Gerais Colossus kaydında, São Paulo Clemenceau kaydında, Gajah Mada Garibaldi kaydında. Rusya'da Kiev gövdesinden yeniden inşa edilen INS Vikramaditya ayrı tasarım sayıldı: Doğu, köken RU. Tayland'ın Chakri Naruebet gemisi İspanya'nın tasarımı ve yapımıdır, Tayland ABD müttefikidir: Batı, köken ES. Hindistan'ın yerli INS Vikrant'ı (2022) bağlantısız özgün tasarımdır, girmez. |
| Ortak ölçek | Kamikaze İHA'nın gizliliği 2.2 bandına eklendi (FPV ve mini mühimmat 70-78). Uçak gemisinin keşfi sabit kanatlı erken uyarı uçağıyla 5-15 puan artar. |
| Menzil tavanı | Kamikaze İHA 2000 (tek yön menzil; Shahed-136 ve Liutyi tavanda), uçak gemisi 1200 (hava grubu yarıçapı; Fujian'ın J-35A grubu tavanda). |
| Geçici kategori tablosu | `shared/units.js` iki kategoriyi tanımlayana kadar araştırma betikleri tanımı `betikler/ek-kategoriler.mjs` tablosundan okur. units.js'e aynı tanım `UNIT_CATEGORIES` listesinin sonuna, `loitering_munition` sonra `carrier` sırasıyla eklenince betikler units.js'i kullanır; birleştirici tabloyu ve `load.mjs`'teki ek satırları siler. Birleştirmede yapıldı: tablo silindi, betikler tanımı units.js'ten okur. |

## v22 kararları: uçak gemisi hava grubu (23 Kasım 2026)

Kullanıcı isteği: uçak gemisinin hangi hava aracından kaç tane taşıdığını Kriz Masası seçer, saldırı ve çatışma o hava araçlarıyla yapılır. Uygulama tasarımı orkestratörün kararıdır (v22 görev metni; bugünkü soyut hava grubu `docs/SPEC-v21.md` 2.2). Katalog bu iş için her uçak gemisine azami hava aracı sayısı ve önerilen hava grubu ekler; eksik gemi uçakları ve helikopterleri açılır. Veri raporu `denetim-v22.md`.

| Konu | Karar |
|---|---|
| Yeni alanlar | `carrier` kaydında `airWingMax` (0-200 tam sayı), `suggestedWing` (`[{ catalogId, count }]`) ve `wingRationale` (en fazla 300 karakter). Başka kategoride bulunmaz. `rationale` alanı 300 karakter sınırında dolu olduğu için hava grubunun gerekçesi ayrı alana yazıldı; uygulama kopyasına `airWingMax` ve `suggestedWing` taşınır, `wingRationale` ve kaynaklar taşınmaz (`tools/katalog_uret.mjs` uygulayıcı kolun işi). |
| Azami sayı kuralı | Her kaynak bir sayı verir (açıklanan azami ya da tablosundaki en büyük gerçek hava grubu); `airWingMax` bu sayıların ikinci büyüğüdür. Böylece tek kaynağın iddiası (Queen Elizabeth için savaşta 72, Anadolu için 110 TB3) tavan olmaz. Yalnız bir kaynak sayı veriyorsa o sayı (Essex SCB-27, Shahid Bagheri) ve gerekçede "tek kaynak". Jet kanadıyla puanlanan kayıtta 1950 öncesi pervaneli tasarım rakamı alınmaz (Midway 137, Essex 90-100). |
| Önerilen bileşim | Bir kaynağın gerçek hava grubu tablosundan (çoğu Navypedia), yılı gerekçede. Erken uyarı, nakliye, tanker ve elektronik harp uçağı katalogda olmadığı için atlanır, kapasiteyi kullanır. Katalogda gemi modeli olmayan tipte en yakın kayıt vekil: F-4B/J ve Phantom FG.1 için F-4E, A-6A için A-6E, A-7A/B/E için A-7D, SH-60K için MH-60R, AV-8S için Harrier GR.3, Ka-28 için Ka-27, J-35 için J-35A. Silahsız tipe silahlı vekil konmaz (v22 düzeltme V-5: Japon MCH-101 mayın ve nakliye helikopteridir, Merlin vekili kaldırıldı). |
| Oyun önerisi | Resmî bileşimi açıklanmamış üç gemide öneri oyun önerisidir ve gerekçe bunu yazar: Anadolu (10 TB3), Fujian (20 J-15T, 20 J-35A, 4 Z-18F; sabit kanat dağılımı eşit bölündü), Shahid Bagheri (10 Mohajer-6). Kendi tahminimiz azami sayıya girmez; azami sayı her gemide kaynaktan. |
| Kategoriler | Hava grubu yalnız `fighter`, `helicopter` ve `drone` kayıtlarından kurulur. Kamikaze İHA tek kullanımlıktır ve gemiye dönmez; `bomber` gemiden kalkmaz. Shahid Bagheri'nin açılışta gösterilen Shahed tipleri bu yüzden öneriye girmedi. |
| Gemi helikopterleri | STANDART 1.7'deki "denizaltı savunma helikopterleri dışarıda" kuralı daraltıldı: bir uçak gemisinin tipik hava grubunda yer alan silahlı deniz helikopteri `helicopter` kategorisine girer (yeni ölçüt 5). Açılan yedi kayıt: Ka-25, Ka-27, SH-3 Sea King, SH-60B/F Seahawk, MH-60R Seahawk, AW101 Merlin, Z-18F. Silahsız erken uyarı ve nakliye helikopterleri (Ka-31, Z-18J, CH-46, MV-22) açılmadı. Ölçek STANDART helikopter bölümünde: torpido ve derinlik bombası 30, hafif gemisavar füzesi 45, yeni kuşak 60. |
| Gemi uyumu | F-35B ve F-35C, F-35A'dan ayrı kayıt oldu (STANDART 1.5 gemi uyumu): puan farkı varyant eşiğini tutmuyor ama kalkış biçimi farklı ve gemideki hava aracı kara modelinin adı ve menziliyle görünmemeli. F-35A kaydının tanımı ve gerekçesi buna göre güncellendi; puanları (çapa) değişmedi. Rafale ve F/A-18 kara ve gemi modeli aynı kayıtta kaldı. |
| Eklenen gemi uçakları | Sea Fury, F9F Panther, A-1 Skyraider, Sea Hawk, Buccaneer, Super Étendard, Yak-38, Su-33, F-35B, F-35C. Her biri iki ya da üç kaynaklı, en az bir uçak gemisinin önerisinde. F4U Corsair, Firefly, Sea Venom, Sea Vixen, Scimitar, Étendard IV, Alizé, Gannet, E-2, S-3, EA-6B, Ka-31, NH90 açılmadı: öneriden atlandıkları gerekçede yazılı. |
| Ka-25 hizmet sonu | 1996, yaklaşık: Rus donanmasında Ka-27 ile değiştirildi, kesin yıl kaynakta yok; Moskva sınıfının hizmet sonu esas alındı. |
| Doğrulama | `betikler/load.mjs` yeni alanları doğrular (STANDART 5, madde 9). Kimlik araması `fighter-a-6e` gibi kalibrasyon eklemelerini görebilmek için `build.mjs` içinde `validate(all, { wingRefs: true })` ile yapılır; `dump.mjs` yalnız biçimi denetler. |
