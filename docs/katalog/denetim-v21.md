# Katalog v21: kamikaze İHA ve uçak gemisi verisi

Zorby Map kurgusal bir Model BM kriz haritasıdır; puanlar soyut oyun değeridir, gerçek teknik veri iddiası taşımaz. Bu rapor v21 veri dalının (`v21-veri`) katalog işini özetler. Kararlar `KARARLAR.md` (v21 bölümü), kurallar `STANDART.md` (1.7, 2.2, 2.5, 3, 4), kategori ayrıntısı `arastirma/loitering_munition.notlar.md` ve `arastirma/carrier.notlar.md` içindedir.

## Sonuç

Katalog 24 kategori ve 958 kayıttan 26 kategori ve 984 kayda çıktı (Batı 532, Doğu 452). Uygulama kopyasına `exclude` kaydı (Besic) girmediği için `tools/katalog_uret.mjs` 983 kayıt yazar.

| Kategori | Toplam | Batı | Doğu | Taşınan | Eklenen |
|---|---|---|---|---|---|
| loitering_munition | 17 | 10 | 7 | 9 (drone'dan) | 8 |
| carrier | 35 | 26 | 9 | 17 (warship'ten) | 18 |
| drone (sonra) | 30 | 16 | 14 | 9 çıktı | 0 |
| warship (sonra) | 59 | 32 | 27 | 17 çıktı | 0 |

Onyıl dağılımı (Batı / Doğu, hizmete giriş yılına göre):

| Kategori | 1950'ler | 1960'lar | 1970'ler | 1980'ler | 1990'lar | 2000'ler | 2010'lar | 2020'ler |
|---|---|---|---|---|---|---|---|---|
| loitering_munition | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 | 1 / 0 | 1 / 0 | 2 / 1 | 6 / 6 |
| carrier | 7 / 0 | 3 / 1 | 2 / 1 | 4 / 1 | 1 / 1 | 3 / 0 | 5 / 3 | 1 / 2 |

Boşlukların nedenleri `SIRALAMA.md` "Kalan boşluklar" tablosunda ve kategori notlarında: gezinen mühimmat sınıfı 1990'larda doğdu, Doğu'nun ilk yerli sistemi 2017; Doğu'nun 1950'lerde uçak gemisi yoktu, 2000'lerde de yeni gemi hizmete girmedi. Uydurma kayıtla doldurulmadı.

## Taşınanlar

drone'dan `loitering_munition`'a (9): Harop (kalibrasyonda `build.mjs` ile ekleniyordu), Switchblade 300, Switchblade 600, Lancet-3, Shahed-136, Shahed-238, An-196 Liutyi, Ukrayna FPV, Rus fiber optik FPV.

warship'ten `carrier`'a (17): Midway, Essex SCB-27, Forrestal, Kitty Hawk, Enterprise, Clemenceau, Nimitz, Invincible, Charles de Gaulle, Queen Elizabeth, Gerald R. Ford, Moskva, Kiev, Admiral Kuznetsov, Liaoning, Shandong, Fujian.

Her taşınan kaydın kimliği yeni önekle açıldı (`loitering-munition-<ad>`, `carrier-<ad>`), eski kimlik `rationale` alanında. Ad, yıl, blok, köken, tanım ve kaynaklar korundu; puanlar yeni alanlarla (kamikaze İHA'da `speed` ve `countermeasures`, uçak gemisinde `command` ve hava grubu olarak `damage`) baştan verildi. Kamikaze İHA'nın çarpanı 0,7'den 1'e, uçak gemisinin menzili top menzilinden hava grubu yarıçapına geçti.

## Eklenenler

Her kayıtta en az iki kaynak var; hizmet yılı 2. geçiş ölçütüne göre (ilk doğrulanmış hizmete giriş).

- Kamikaze İHA, Batı: IAI Harpy (IL, 1994), WB Warmate (PL, 2017), STM Kargu-2 (TR, 2020), AEVEX Phoenix Ghost (US, 2022), STM Alpagu (TR, 2023).
- Kamikaze İHA, Doğu: ASN-301 (CN, 2017), Shahed-131 (IR, 2021), ZALA KUB-BLA (RU, 2022).
- Uçak gemisi, Batı: Colossus (GB, 1944), Audacious (GB, 1951), Centaur (GB, 1953), Hermes (GB, 1959), Tarawa (US, 1976), Garibaldi (IT, 1985), Príncipe de Asturias (ES, 1988), Wasp (US, 1989), Chakri Naruebet (ES, 1997), Cavour (IT, 2009), Hyūga (JP, 2009), Juan Carlos I (ES, 2010), America (US, 2014), Izumo (JP, 2015), TCG Anadolu (TR, 2023).
- Uçak gemisi, Doğu: Admiral Gorshkov (Baku, SU, 1987; Kiev varyantı), INS Vikramaditya (RU, 2013), Shahid Bagheri (IR, 2025).

Açılmayanlar ve nedenleri kategori notlarında: Type 076 (hizmete girişi doğrulanmadı), Izumo F-35B varyantı (dönüşüm bitmedi), Trieste (F-35B sertifikası doğrulanmadı), CH-901, Arash, Hero-120 ve Kuzey Kore kamikaze İHA'ları (hizmet yılı doğrulanmadı), helikopter taşıyan amfibi gemiler (standart 1.2), Hindistan'ın yerli Vikrant'ı (bağlantısız özgün tasarım).

## Çapalar

`capalar.json` 131 kayıttan 142 kayda çıktı. `drone-shahed-136` drone çapası olmaktan çıktı (kayıt taşındı). Eklenen 12 çapa:

- loitering_munition: Harop, Switchblade 600, Ukrayna FPV (Batı); Shahed-136, Lancet-3, Rus fiber optik FPV (Doğu).
- carrier: Nimitz, Invincible, Essex SCB-27 (Batı); Fujian, Admiral Kuznetsov, Moskva (Doğu).

Çapa tabloları `STANDART.md` 2.5'te, değerler `combatValue` formülüyle hesaplandı.

## Betik değişiklikleri

- `betikler/ek-kategoriler.mjs` (yeni, GEÇİCİ): iki kategorinin tanımı, orkestratörün kararıyla aynı (label, group, targetClass, fire, rangeKm, attrs, weights, targets). `shared/units.js` değiştirilmedi.
- `betikler/load.mjs`: units.js'in tanımadığı kategorileri ek tablodan alır ve listenin sonuna, `loitering_munition` sonra `carrier` sırasıyla ekler. Bu kategoriler için units.js `combatValue` ile aynı formülü kullanır. units.js kategoriyi tanımlıyorsa ek tablo yok sayılır. Kamikaze İHA çarpan 1 denetimine eklendi.
- `betikler/build.mjs`: Harop'u drone'a ekleyen `add()` çağrısı kaldırıldı (kayıt araştırma dosyasında).
- `betikler/caps.mjs`: menzil tavanı `loitering_munition` 2000, `carrier` 1200; drone'un 0,7 istisnası kalktı.
- `betikler/md.mjs`: iki kategorinin Türkçe adı, boş onyıl nedenleri, kategori sayısı artık sabit 24 değil. Dosyanın CRLF satır sonu korundu.

## Doğrulama

- `node docs/katalog/betikler/dump.mjs`: 0 hata, 981 araştırma kaydı (build.mjs üç kayıt ekler: CH-4B, A-6E, Ohio SSGN).
- `build.mjs`, `md.mjs`, `check.mjs` hatasız; `caps.mjs` yalnız önceden var olan uyarıları verir (Sarandoy ve SPN-30 tek kaynak, ondalık menziller).
- Bu dalda `test/v20-katalog-veri.test.js` üç testte düşer: `tools/katalog_uret.mjs` kategorileri `shared/units.js`'ten okur ve iki yeni kategoriyi tanımaz; `public/data/katalog.json` da yeniden üretilmedi (kod dosyası, bu dalın işi değil).
- Benzetim: geçici bir kopyada units.js'e iki kategori yukarıdaki tanımla listenin sonuna eklendi. `build.mjs` ve `md.mjs` bu daldaki `katalog.json` ve `SIRALAMA.md` ile bayt bayt aynı çıktıyı verdi; `tools/katalog_uret.mjs` 983 kayıt yazdı ve `test/v20-katalog-veri.test.js` 10 testin hepsini geçti.
- Kod ve testlerde taşınan eski kimliklere (`drone-shahed-136`, `warship-nimitz` vb.) başvuru yok.

## Birleştirici için

1. `shared/units.js`'e iki kategoriyi `UNIT_CATEGORIES` listesinin sonuna, önce `loitering_munition` sonra `carrier` olmak üzere ekleyin (tanım `betikler/ek-kategoriler.mjs` ile aynı).
2. `betikler/ek-kategoriler.mjs` dosyasını ve `betikler/load.mjs`'teki "GECICI (v21)" satırlarını silin (`UNIT_CATEGORIES` ve `combatValue` yine units.js'ten gelir).
3. `node docs/katalog/betikler/build.mjs`, `node docs/katalog/betikler/md.mjs`, ardından `node tools/katalog_uret.mjs` koşun; `katalog.json` ve `SIRALAMA.md` değişmemeli, `public/data/katalog.json` 983 kayıtla yeniden yazılır.
4. Bir kategorinin tanımı (ağırlık ya da alan) units.js'te farklı olursa değerler değişir; o durumda iki üretim yeniden koşulur ve `STANDART.md` 2.5'teki çapa tabloları güncellenir.

## Birleştirme sonucu (dal v21)

- `shared/units.js` iki kategoriyi zaten listenin sonunda, `loitering_munition` sonra `carrier` sırasıyla ve bu tabloyla aynı tanımla taşıyordu (kamikaze ve uçak gemisi commitleri).
- `betikler/ek-kategoriler.mjs` silindi. `betikler/load.mjs` artık `UNIT_CATEGORIES` ve `combatValue` değerlerini yalnız units.js'ten alır. Kod dalındaki "araştırma dosyası yoksa kategoriyi atla" süzgeci de kalktı: her kategorinin araştırma dosyası olmak zorunda.
- `build.mjs`, `md.mjs`, `check.mjs` ve `caps.mjs` hatasız koştu. `katalog.json` ve `SIRALAMA.md` bu daldaki hâliyle bayt bayt aynı çıktı. `tools/katalog_uret.mjs` `public/data/katalog.json` dosyasını 983 kayıtla yeniden yazdı: 26 kategori, kamikaze İHA 17 (Batı 10, Doğu 7), uçak gemisi 35 (Batı 26, Doğu 9). Kayıtların hepsi `normalizeUnitType`'tan puanı, çarpanı, menzili ve değeri değişmeden geçiyor.
- `test/v20-katalog-veri.test.js` içindeki iki kategori için "veri gelene dek boş olabilir" istisnası kaldırıldı. Test artık iki kategorinin her iki blokta da kaydı olmasını istiyor. Duman `s20` senaryosuna da iki kategoriyi Batı ve Doğu'da süzüp birer kayıt ekleyen bir adım eklendi.


## Sonraki değişiklik: v21 denetimi (23 Kasım)

Bu belge birleştirme anının sayılarını anlatır. v21 denetiminin 1. geçişi (`docs/denetim/v21-2026-11-22/duzeltme.md`, V-1..V-10) Ukrayna fiber optik FPV kaydını ekledi: araştırma kataloğu 985 kayıt (Batı 533, Doğu 452), `tools/katalog_uret.mjs` 984 kayıt yazar; kamikaze İHA 18 (Batı 11, Doğu 7), uçak gemisi 35 (Batı 26, Doğu 9). Aynı geçişte bazı yıl, menzil ve hız puanları kaynakla düzeltildi.
