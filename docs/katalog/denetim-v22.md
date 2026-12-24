# v22 katalog raporu: uçak gemisi hava grubu

Tarih: 23 Kasım 2026. Dal: `v22-veri`. Kapsam yalnız `docs/katalog/`. Zorby Map kurgusal bir Model BM kriz haritasıdır; puanlar soyut oyun değeridir.

Kullanıcı isteği: uçak gemisinin hangi hava aracından kaç tane taşıdığını Kriz Masası seçsin, saldırı ve çatışma o hava araçlarıyla yapılsın. Uygulama tasarımı v22 görev metnindedir. Bu rapor katalog tarafını anlatır: her uçak gemisine azami hava aracı sayısı ve önerilen hava grubu eklendi, önerinin ihtiyaç duyduğu gemi uçakları ve helikopterleri açıldı.

## 1. Sonuç

- 35 uçak gemisi kaydının hepsinde `airWingMax`, `suggestedWing` ve `wingRationale` var. Gemi gemi tablo: `arastirma/carrier.notlar.md` (v22 bölümü) ve `SIRALAMA.md` (carrier, "Hava grubu").
- 17 yeni kayıt: 10 `fighter`, 7 `helicopter`. Katalog 985 kayıttan 1002 kayda çıktı (Batı 545, Doğu 457).
- F-35A kaydının tanımı ve gerekçesi güncellendi (B ve C modelleri artık ayrı kayıt); puanları çapa olduğu için değişmedi.
- `build.mjs`, `md.mjs` ve `check.mjs` koştu. `katalog.json` ve `SIRALAMA.md` yeniden üretildi. Doğrulama hatası yok. `check.mjs` yeni kayıtlar için ne ad tekrarı ne de dönem sırası uyarısı veriyor.

## 2. Kurallar (STANDART ve KARARLAR v22)

| Kural | Yer |
|---|---|
| `airWingMax`: her kaynağın sayısından ikinci büyüğü (en az iki kaynağın ulaştığı en yüksek değer). Tek kaynak varsa o sayı, gerekçede "tek kaynak". Jet kanadıyla puanlanan kayıtta 1950 öncesi pervaneli tasarım rakamı alınmaz | STANDART 2.5 carrier, hava grubu alanları |
| `suggestedWing`: bir kaynağın gerçek hava grubu tablosundan, yalnız katalogdaki `fighter`, `helicopter`, `drone` kayıtları; kamikaze İHA ve `bomber` girmez; vekil ve atlanan tip gerekçede; dönem örtüşür; toplam azamiyi aşmaz | STANDART 2.5 carrier |
| `wingRationale`: 300 karakter; `rationale` 300 sınırında dolu olduğu için ayrı alan | STANDART 5 |
| Ölçüt 5: uçak gemisi hava grubunun ana unsuru olan gemi konuşlu hava aracı, adet eşiği yok | STANDART 1.1 |
| Gemi uyumu: kalkış biçimi farklı gemi modeli, puan eşiği tutmasa da ayrı kayıt (F-35B, F-35C) | STANDART 1.5 |
| Silahlı deniz helikopteri yalnız bir uçak gemisinin hava grubundaysa `helicopter`; ölçek: torpido 30, hafif gemisavar füzesi 45, yeni kuşak 60 | STANDART 1.7 ve helikopter bölümü |
| Doğrulama maddesi 9 | STANDART 5 |

Neden "ikinci büyük": kaynaklar azami sayıda çok ayrışıyor (Queen Elizabeth için 40, 60, 72; Anadolu için 18, 50, 110). Uygulamada `airWingMax` Kriz Masası'nın aşamayacağı tavandır; tek kaynağın iddiası tavan olursa oyun gerçekçi olmayan yükleri kabul eder, en küçük sayı alınırsa gerçek hava gruplarını reddeder. İkinci büyük, en az iki bağımsız kaynağın gördüğü en yüksek düzendir.

## 3. Gemi başına özet

| Gemi | Azami | Önerilen hava grubu |
|---|---|---|
| Colossus | 39 | 22 Sea Fury |
| Midway | 70 | 24 F-4E, 24 A-7, 10 A-6E, 4 SH-3 |
| Essex SCB-27 | 80 | 24 F9F Panther, 18 A-1 Skyraider |
| Audacious | 60 | 14 F-4E, 12 Buccaneer, 7 SH-3 |
| Centaur | 33 | 16 Sea Hawk |
| Forrestal | 92 | 24 F-4E, 24 A-7, 12 A-6E, 8 SH-3 |
| Hermes | 34 | 16 Sea Harrier, 18 SH-3 |
| Kitty Hawk | 90 | 24 F-4E, 24 A-7, 12 A-6E, 8 SH-3 |
| Enterprise | 90 | 24 F-14A, 24 A-7, 12 A-6E, 8 SH-3 |
| Clemenceau | 40 | 10 F-8, 16 Super Étendard, 2 Alouette III |
| Moskva | 14 | 14 Ka-25 |
| Nimitz | 90 | 24 F-14A, 24 F/A-18A, 10 A-6E, 6 SH-3 |
| Kiev | 30 | 12 Yak-38, 16 Ka-25 |
| Tarawa | 32 | 6 AV-8B, 6 AH-1W |
| Invincible | 22 | 8 Sea Harrier, 9 SH-3 |
| Garibaldi | 18 | 10 AV-8B, 1 SH-3 |
| Baku | 32 | 12 Yak-38, 20 Ka-27 |
| Príncipe de Asturias | 21 | 10 AV-8B, 4 SH-3 |
| Wasp | 30 | 6 AV-8B, 4 AH-1W |
| Admiral Kuznetsov | 49 | 24 Su-33, 10 Ka-27 |
| Chakri Naruebet | 12 | 6 Harrier GR.3, 6 SH-60B/F |
| Charles de Gaulle | 40 | 36 Rafale |
| Cavour | 24 | 8 AV-8B, 12 Merlin |
| Hyūga | 11 | 3 MH-60R |
| Juan Carlos I | 30 | 11 AV-8B |
| Liaoning | 40 | 24 J-15, 4 Z-18F |
| Vikramaditya | 34 | 24 MiG-29K, 3 Ka-27 |
| America | 29 | 6 F-35B, 4 AH-1Z |
| Izumo | 14 | 7 MH-60R |
| Queen Elizabeth | 60 | 36 F-35B, 4 Merlin |
| Gerald R. Ford | 89 | 36 F/A-18E/F, 12 F-35C, 6 MH-60R |
| Shandong | 40 | 36 J-15, 4 Z-18F |
| TCG Anadolu | 50 | 10 Bayraktar TB3 (oyun önerisi) |
| Fujian | 52 | 20 J-15T, 20 J-35A, 4 Z-18F (oyun önerisi) |
| Shahid Bagheri | 60 | 10 Mohajer-6 (oyun önerisi) |

Kaynaklar: her geminin Vikipedi sayfası (infobox "aircraft carried") ve Navypedia sayfası (yıl yıl hava grubu tablosu); gereken yerde GlobalSecurity, Naval Technology, HII ve Army Recognition. Her geminin kullanılan sayfaları `sources` listesinde, sayılar `wingRationale` alanında.

Vekiller (katalogda gemi modeli olmayan tip): F-4B/J ve Phantom FG.1 için F-4E; A-6A için A-6E; A-7A, A-7B ve A-7E için A-7D (Hava Kuvvetleri modeli); SH-60K ve SH-60J için MH-60R; AV-8S için Harrier GR.3; Ka-28 için Ka-27; J-35 için J-35A; Fujian'da Z-20 ailesi için Z-18F; S-70B için SH-60B/F; AV-8B+ için AV-8B. Silahsız MCH-101 vekilsiz atlandı (düzeltme V-5).

Atlanan tipler (katalogda yok, gemide yer kaplar): E-1, E-2, S-2, S-3, EA-6B, EA-18G, KA-6D, C-2, Gannet, Alizé, Étendard IVP, F4U Corsair, Firefly, Sea Venom, Sea Vixen, Scimitar, Super Frelon, Ka-31, Z-18J, Z-9C, Z-20, NH90, AB-212, CH-46, CH-53, MV-22, UH-1N/Y, MH-60S.

## 4. Eklenen kayıtlar

| Kayıt | Kategori | Blok | Yıllar | Değer | Klasman | Önerisinde olduğu gemiler | Kaynaklar |
|---|---|---|---|---|---|---|---|
| Hawker Sea Fury FB.11 | fighter | Batı GB | 1947-1968 | 20,7 | E | Colossus | Vikipedi, Military Factory |
| Grumman F9F Panther | fighter | Batı US | 1949-1969 | 20,5 | E | Essex SCB-27 | Vikipedi, Military Factory |
| Douglas A-1 Skyraider (AD) | fighter | Batı US | 1946-1985 | 23,7 | E | Essex SCB-27 | Vikipedi, GlobalSecurity |
| Hawker Sea Hawk | fighter | Batı GB | 1953-1983 | 21,2 | E | Centaur | Vikipedi, Military Factory |
| Blackburn Buccaneer | fighter | Batı GB | 1962-1994 | 34,0 | D | Audacious | Vikipedi, Military Factory |
| Dassault Super Étendard | fighter | Batı FR | 1978-2016 | 34,3 | D | Clemenceau | Vikipedi, Military Factory |
| Yak-38 | fighter | Doğu SU | 1976-1991 | 22,9 (düzeltmede 19,9'dan) | E | Kiev, Baku | Vikipedi, Military Factory, GlobalSecurity |
| Su-33 (Su-27K) | fighter | Doğu RU | 1998-hizmette | 55,3 | C | Admiral Kuznetsov | Vikipedi, Military Factory, GlobalSecurity |
| F-35B Lightning II | fighter | Batı US | 2015-hizmette | 78,7 | A | America, Queen Elizabeth | Vikipedi, GlobalSecurity (iki sayfa) |
| F-35C Lightning II | fighter | Batı US | 2019-hizmette | 80,8 | A | Gerald R. Ford | Vikipedi, GlobalSecurity (iki sayfa) |
| Ka-25 | helicopter | Doğu SU | 1968-1996 | 23,3 | E | Moskva, Kiev | Vikipedi, Military Factory, GlobalSecurity |
| Ka-27 | helicopter | Doğu SU | 1982-hizmette | 33,0 | D | Baku, Admiral Kuznetsov, Vikramaditya | Vikipedi, Military Factory, GlobalSecurity |
| SH-3 Sea King | helicopter | Batı US | 1961-hizmette | 23,8 | E | 10 gemi (Midway'den Príncipe de Asturias'a) | Vikipedi, Military Factory, GlobalSecurity |
| SH-60B/F Seahawk | helicopter | Batı US | 1984-hizmette | 38,7 | D | Chakri Naruebet | Vikipedi, Military Factory, GlobalSecurity |
| MH-60R Seahawk | helicopter | Batı US | 2006-hizmette | 49,5 | C | Hyūga, Izumo, Gerald R. Ford | Vikipedi, ABD Donanması |
| AW101 Merlin (deniz) | helicopter | Batı GB | 1999-hizmette | 41,3 | D | Cavour, Hyūga, Izumo, Queen Elizabeth | Vikipedi, Military Factory, GlobalSecurity |
| Z-18F | helicopter | Doğu CN | 2018-hizmette | 33,8 | D | Liaoning, Shandong, Fujian | Vikipedi, GlobalSecurity |

Puan dayanakları kayıtların `rationale` alanında: gemi uçakları savaş uçağı çapalarına (MiG-15bis, F-86F, A-4, Harrier GR.3, Su-27S, F-35A), gemi helikopterleri yeni deniz helikopteri ölçeğine ve UH-1C, Mi-8TV, AH-1W çapalarına göre. F-35B ve F-35C `variantOf: fighter-f-35a`, MH-60R `variantOf: helicopter-sh-60b`.

Açılmayanlar: Ka-52K (hizmete resmî girişi doğrulanmadı), F/A-18E/F, Rafale M, J-15, MiG-29K, AV-8B, Sea Harrier ve TB3 zaten katalogdaydı. Harrier GR.3 kaydı AV-8A ve AV-8S'i kapsar.

## 5. Doğrulama

`betikler/load.mjs` yeni alanları doğrular. Kural bozan kopya veriyle sınandı; her bozulma tam bir hata verdi, temiz veri sıfır:

| Bozulma | Hata |
|---|---|
| Toplam azamiyi aşar (Moskva azamisi 10) | `suggestedWing toplami 14 > airWingMax 10` |
| `airWingMax` 201 ya da 90,5 | `airWingMax 201`, `airWingMax 90.5` |
| Öneride bombardıman uçağı ya da kamikaze İHA | `kimlik yok ya da kategori fighter/helicopter/drone degil` |
| Katalogda olmayan kimlik | aynı |
| Dönem dışı (Colossus'ta F-35C) | `suggestedWing donem disi fighter-f-35c` |
| Adet 0, tekrar eden kimlik, fazla anahtar | `adet`, `tekrar`, `oge anahtar` |
| `airWingMax` ya da `wingRationale` eksik | `airWingMax undefined`, `wingRationale bos` |
| Başka kategoride hava grubu alanı | `airWingMax yalniz carrier kaydinda` |

Kimlik araması `build.mjs` içinde kalibrasyon eklemelerinden sonra yapılır (`validate(all, { wingRefs: true })`), çünkü A-6E kaydı araştırma dosyasında değil, `build.mjs` eklemesindedir. `dump.mjs` yalnız biçimi denetler.

## 6. Uygulayıcı kola notlar

- `tools/katalog_uret.mjs` uygulama kopyasına `airWingMax` ve `suggestedWing` alanlarını taşımalı; `wingRationale` ve `sources` taşınmamalı (kaynaklar uygulamaya girmez kuralı). `suggestedWing.catalogId` katalog kimliğidir; uygulama türü eklerken kendi kimliğini ürettiği için "Önerilen hava grubunu ekle" eşlemeyi katalog kimliği üzerinden yapmalı.
- `exclude: true` taşıyan kayıt öneride yok; önerideki her kimlik uygulama kopyasına girer.
- F-35A'nın `desc` ve `descEn` metni değişti: uygulama kopyası yeniden üretilince bu kaydın tanımı da değişir. Puanları ve menzili aynı.
- Amfibi hücum gemilerinde (Tarawa, Wasp, America, Juan Carlos I) azami sayı nakliye helikopterleri dahil verilir; önerinin toplamı azaminin çok altındadır. Bu bilinçli: kalan yer Kriz Masası'nın kararıdır.
- Katalog dışı uçak gemisi türü için varsayılan azami (görev metninde örnek 40) uygulamanın kararıdır; katalogda her gemide kaynaklı değer var.

## 7. Açık kalanlar

- Shahid Bagheri Mart 2026'da vuruldu ve yandı: haber tek kaynaklı değil (CENTCOM görüntüsü Naval News'te, gCaptain, Marine Insight, FlightGlobal, GlobalSecurity). Batıp batmadığı ve son durumu resmî olarak açıklanmadı; `serviceTo` boş kalır (KARARLAR durum notu, düzeltme V-3).
- Anadolu, Fujian ve Shahid Bagheri önerileri oyun önerisidir; resmî bileşim açıklanınca güncellenir.
- Ka-25 hizmet sonu (1996) ve Z-18F hizmete giriş yılı (2018, ailenin yılı) yaklaşık; gerekçede yazılı.
- Kaga ve Izumo F-35B düzeni, Cavour F-35B düzeni ve Trieste varyant eşiğine gelince ayrı kayıt olur (v21 kararı sürüyor); o zaman önerileri F-35B'li olur.

## 8. Düzeltme (23 Kasım, 1. geçiş)

Bağımsız veri incelemesinin (`docs/denetim/v22-2026-11-23/inceleme-veri.md`) bulguları kaynaklar yeniden okunarak kapandı; kararlar `docs/denetim/v22-2026-11-23/duzeltme.md` veri tablosunda.

- Azami sayı kuralı (kaynak başına en yüksek sayının ikinci büyüğü) dört gemide yeniden uygulandı: Forrestal 84'ten 92'ye (Vikipedi 86-92, Navypedia 93), Gerald R. Ford 75'ten 89'a (Vikipedi gövdede en çok 90, Navypedia 89), America 26'dan 29'a (Vikipedi 31, HII 29, Navypedia 26), Juan Carlos I 18'den 30'a (Vikipedi, İspanyol Donanması ve GlobalSecurity 30 helikopter; Navypedia 18).
- Izumo ve Hyūga önerisinden Merlin çıktı: Japon MCH-101 silahsız mayın ve nakliye helikopteridir (Vikipedi AW101).
- Yak-38 19,9'dan 22,9'a (isabet 30, hasar 26, manevra 32): R-60 ve Kh-23 taşır, artık 1940'ların pervaneli Sea Fury'sinin altında değil.
- Gerekçe metinleri: A-7 vekili (Midway, Forrestal, Kitty Hawk, Enterprise), Liaoning'in 2014 grubundaki Z-18F'nin deneme durumu ve Z-18F kaydının yılı, Fujian'da Z-20 yerine Z-18F vekili, Anadolu'da helikopter ile İHA'nın aynı güverteyi paylaşması.
- Shahid Bagheri durum notu: KARARLAR ve bölüm 7.
- `dump.mjs` 0 hata; `build.mjs`, `md.mjs`, `check.mjs`, `caps.mjs` koştu; `tools/katalog_uret.mjs` 1001 kayıt yazdı.
