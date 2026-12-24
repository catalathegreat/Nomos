# Veri denetimi (destek): atgm, mortar, artillery, rocket_artillery, hq, logistics

Kurgusal Model BM kriz haritası Zorby Map için hazır birlik kataloğunun veri denetimi; puanlar soyut oyun değeridir. Tarih: 22 Kasım 2026. Dayanak: `STANDART.md`, `KARARLAR.md`, `SIRALAMA.md`. Yalnız `arastirma/<kategori>.json` ve `<kategori>.notlar.md` dosyaları değişti; `katalog.json` ve `SIRALAMA.md` yeniden üretilmedi.

## Özet

| Kategori | Denetlenen | İkinci kaynak eklenen | Düzeltilen | Eklenen | Çıkarılan | Son sayı (Batı / Doğu) |
|---|---|---|---|---|---|---|
| atgm | 47 | 38 | 4 | 1 | 0 | 48 (28 / 20) |
| mortar | 26 | 20 | 4 | 0 | 0 | 26 (13 / 13) |
| artillery | 46 | 35 | 2 | 3 | 0 | 49 (27 / 22) |
| rocket_artillery | 35 | 25 | 5 | 2 | 0 | 37 (16 / 21) |
| hq | 19 | 12 | 1 (not) | 0 | 0 | 19 (8 / 11) |
| logistics | 21 | 14 | 0 | 0 | 0 | 21 (10 / 11) |
| Toplam | 194 | 144 | 16 | 6 | 0 | 200 |

Denetim sonunda tek kaynaklı kayıt yalnız bir tane kaldı (`hq-cin-bolge-komutanligi-2016`). İkinci kaynaklar Army Technology, GlobalSecurity, FAS, Army Recognition, Military Factory, CSIS Missile Threat, designation-systems.net, ABD Ordusu sayfaları, Roketsan, Patria ve NATO sayfalarından geldi. Her eklenen adres arama sonucunda görüldü ve hizmet yılını, kökeni ya da adı doğruluyor. `load.mjs` doğrulaması 0 hata veriyor, `check.mjs` bu kategorilerde yeni ad tekrarı göstermiyor.

Biçim notu: dosyalar aynı girinti düzeniyle yeniden yazıldı. `artillery.json` ve `rocket_artillery.json` içindeki birkaç `variantOf` satırında satır başında duran virgül standart JSON düzenine çekildi; içerik değişmedi.

## atgm

Düzeltilen:

- `atgm-stugna-p`: blok Doğu'dan Batı'ya çevrildi (KARARLAR.md: 2014 sonrası Batı yanlısı üretici, köken UA). Kabul 20 Nisan 2011 Army Recognition ile doğrulandı.
- `atgm-falanga`: hizmet yılı 1964'ten 1960'a çekildi. Kaynak: FAS (1960); GlobalSecurity tablosu 1962.
- `atgm-konkurs`: isabet 55'ten 58'e çıktı. Aynı telli SACLOS sınıfındaki TOW çapasıyla (60) arasındaki 5 puanlık fark gerekçesizdi; MILAN (58) düzeyine geldi.
- `atgm-konkurs-m`: isabet 58'den 62'ye çıktı. Termal nişangâhlı aynı sınıf TOW-2/2A (65) ile arasındaki fark gerekçesizdi. Değer yaklaşık 56,9'dan 58,1'e çıkıyor.

Eklenen: `atgm-rbs-56-bill` (RBS 56 BILL, 1988, SE, Batı). Üstten saldırı kavramının ilk seri üretim sistemi (ölçüt 3); Batı 1980'ler ince onyılını güçlendiriyor. Puan TOW-2 ile MILAN 3 arasında, değer 57,6. Kaynaklar: Army Technology, GlobalSecurity.

Doğrulanan, değişmeyen başlıca yıllar: Javelin 1996, Akeron MP 2017-2018, Spike-LR 1997, Kornet 1998, NLAW 2009, TOW 1970, TOW-2 1983, TOW-2B 1991-1992, MILAN 1972, MILAN 3 1996, Konkurs 1974, Konkurs-M 1991, Metis 1979, Metis-M 1992, Fagot 1970, HOT 1974, Shturm-S 1979, HJ-73 1979, HJ-8 1985, HJ-9 1999, Swingfire 1969-2005, Dragon 1975, SS.10 1955, SS.11 1956, ENTAC 1957, Cobra 1960, Shmel 1960, Vigilant 1963, Malyutka 1963.

Kalan belirsizlikler: Fagot (FAS 1972-1973), Type 79 Jyu-MAT (tip numarası 1979, birlik teslimi 1984), M901 ITV (yıl 1977-1979 arası), Toophan (seri üretim 1988, kayıt 1987), Dragon serviceTo 2001 yaklaşık (ABD 2006'da eskimiş saydı).

## mortar

Düzeltilen:

- `mortar-2s31-vena`: 2014'ten 2010'a. Kaynak: Military Factory ve GlobalSecurity, ilk parti 2010.
- `mortar-mo-120-rt`: 1961'den 1964'e. Adındaki 61 tasarım yılı; GlobalSecurity seri üretimi 1964 veriyor. Fransız kabul yılı kaynaklarda çelişkili.
- `mortar-2b14-podnos`: isabet 38'den 45'e. 1983 tipinin 1952 M29'un (40) altında kalması dönem sırasını bozuyordu; L16 çapasının (50) altında kalıyor. Değer yaklaşık 50,2'den 51,6'ya.
- `mortar-2s41-drok`: puan değişmedi; rationale'e 2023 teslimatının deneysel parti olduğu ve seri teslimat sayısının açık kaynakta bulunmadığı yazıldı.

Eklenen: yok. Doğu 1960'lar boşluğu için Çin Type 67 82 mm havanı araştırıldı; yalnız dolaylı bir anma bulundu, yıl doğrulanamadı. Batı 1980'ler boşluğu sürüyor (M252, L16 türevi). Nedenler `mortar.notlar.md` içinde.

Kalan belirsizlikler: 2B14 yılı (1983 ya da 1985), M106 (1964 ya da 1965), 2S4 (1972 ya da 1975), M224 (1978 tek kaynakta). Drok standart 1.2 sıkı uygulanırsa çıkarılabilir; orkestratör kararı.

## artillery

Düzeltilen:

- `artillery-2a36-giatsint-b`: 1976'dan 1975'e (Military Factory, Army Recognition).
- `artillery-2s7-pion`: 1976'dan 1975'e (Army Recognition).

Eklenen:

- `artillery-m102` (M102, 1964, US, Batı): Vietnam'ın hafif obüsü; değer 37,2. Kaynaklar: GlobalSecurity, Military Factory.
- `artillery-amx-mk-f3` (AMX Mk F3, 1962, FR, Batı): yaygın ihraç edilen ilk Fransız kendinden hareketli 155 mm; değer 39,6. Kaynaklar: GlobalSecurity, Military Factory.
- `artillery-pll-09` (PLL-09, 2009, CN, Doğu): ÇHKO orta tugaylarının tekerlekli 122 mm obüsü; değer 52,8. Doğu 2000'ler ince onyılını güçlendiriyor. Kaynaklar: GlobalSecurity, Military Factory.

Puan denetimi: dönem sırasını bozan çift bulunmadı. M109A2 ile 2S3'ün aynı puanı ve Type 83'ün 2S3'ün altında kalması gerekçeli (rationale'de yazılı).

Kalan belirsizlikler: 2S5 (1975, 1978, 1981), 2S7M (1983 ya da 1986), 2A65 (1986-1987), M109A2 (1976 ya da 1979), M110A2 (1970'lerin sonu). Doğu 1960'lar, 1990'lar, 2010'lar ve Batı 1980'ler hâlâ tek kayıt.

## rocket_artillery

Düzeltilen:

- `rocket-artillery-t-122-sakarya`: 1997'den 1996'ya (Roketsan ürün sayfası).
- `rocket-artillery-luna-m`: 1962'den 1964'e (GlobalSecurity; Military Factory 1965).
- `rocket-artillery-scud-b`: 1964'ten 1962'ye (CSIS, GlobalSecurity, FAS; MAZ-543 rampası 1965).
- `rocket-artillery-bm-30`: 1989'dan 1987'ye (GlobalSecurity, Army Recognition; FAS 1989 Smerch-M). Çapa kayıt; yalnız yıl değişti, puanlar aynı.
- `rocket-artillery-kn-25`: KARARLAR.md gereği `desc` ve `descEn` içine teslimat beyanlarının çelişkili olduğu yazıldı.

Eklenen:

- `rocket-artillery-sergeant` (MGM-29 Sergeant, 1962-1979, US, Batı): tek füzeli rampa 0,8; değer 36,3. Kaynaklar: designation-systems.net, GlobalSecurity.
- `rocket-artillery-pluton` (Pluton, 1974-1993, FR, Batı): tek füzeli rampa 0,8; değer 45,8. Kaynaklar: CSIS, FAS.

Çarpan denetimi: çarpan kuralı bütün salvo ve füze rampalarına aynı ölçüyle uygulanmış (Chunmoo ve M270A1 on iki ağır roket 1,2; PHL-16 ve PULS sekiz-on ağır roket 1,0; HIMARS ve KN-25 0,8). Bora ve Tayfun araştırma dosyasında 0,8 kaldı: `betikler/build.mjs` ikisini kaynakla 1,0'a çekiyor. Dosyada da değiştirilirse build.mjs aynı düzeltmeyi ikinci kez kaydeder ve kaynağı çift ekler; bu yüzden dokunulmadı. Orkestratör isterse düzeltmeyi dosyaya taşıyıp build.mjs içindeki iki `fix` çağrısını kaldırabilir.

Kalan belirsizlikler: BM-24 (Military Factory 1949), Tornado-G (2011-2014), TOS-1A (2001 ya da 2003), Fateh-110 (2002 ya da 2004), M270A1 (ilk birlik 2002; kayıt GMLRS yapılandırması için 2005). Doğu 1980'ler ve 1990'lar hâlâ tek kayıt.

## hq

- On iki kayda ikinci kaynak eklendi; yıllar doğrulandı (M577 1962, MSE Şubat 1988, ARRC 1 Ekim 1992, FBCB2 2000-2003, COSVN 1961, CPV 1950-1958).
- `hq-cin-bolge-komutanligi-2016` tek kaynaklı kaldı. Denetimin sonunda web arama kotası doldu, ikinci kaynak aranamadı; neden rationale'e yazıldı.
- Puan ya da yıl düzeltmesi gerekmedi. Delta sistemi 2024'te resmen kabul edildi (CSIS); kayıt 2022 kullanımını temsil ettiği için yıl değişmedi.

## logistics

- On dört kayda ikinci kaynak eklendi; puan ya da yıl düzeltmesi gerekmedi.
- Kalan belirsizlik: MAN KAT1 (bir kaynak Bundeswehr girişini 1960'ların sonu veriyor, kayıt 1976).

## Orkestratöre notlar

- Değişiklikler yalnız araştırma dosyalarında. `katalog.json` ve `SIRALAMA.md` için `build.mjs` ve `md.mjs` yeniden çalıştırılmalı. Kapsam özeti tablosu da değişecek: atgm, artillery ve rocket_artillery sayıları arttı, Stugna-P Batı sütununa geçti.
- `SIRALAMA.md` "Açık kalan kararlar" bölümündeki Stugna-P ve KN-25 maddeleri bu denetimle uygulandı.
- 2S41 Drok için standart 1.2'nin sıkı uygulanıp uygulanmayacağı orkestratör kararıdır.
