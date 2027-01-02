# Birlik kataloğu: puanlama standardı ve veri biçimi

Zorby Map kurgusal bir Model BM kriz haritasıdır; savaş simülasyonu soyut 0-100 oyun puanlarıyla çalışır. Bu belge, 1950'lerden 2026'ya kadar Batı ve Doğu bloklarının önemli ekipman ve birim tiplerini hazır katalog şablonu olarak puanlayacak araştırmacılar için ortak ölçektir. Her araştırmacı aynı çapalara bakarak puan verir; böylece farklı ellerden çıkan kategoriler aynı dili konuşur.

Puanlar oyun değeridir. Kataloğa gerçek teknik veri yazılmaz: zırh kalınlığı, delme değeri, motor gücü, harp başlığı ağırlığı, radar kesit alanı gibi sayılar ne `desc` alanına ne de puan gerekçesine girer. Hız sınıfı (Mach 2 gibi), kalibre ve ağırlık sınıfı da `desc` alanına yazılmaz; kalibre adda künye olarak kalabilir (bölüm 5). Kataloğa giren bilgiler şunlardır: ad, üretici ülke, blok, hizmet yılları, kategori, 0-100 puanlar, çarpan, herkese açık yaklaşık azami menzil (km) ve iki dilde 1-2 cümlelik kısa tanım. Kaynak adresleri yalnız araştırma dosyasında durur, uygulamaya girmez.

Kalibrasyon kayıtları `docs/katalog/capalar.json` dosyasındadır (142 kayıt, 26 kategori). Bu belgedeki çapa tabloları o dosyadan `shared/units.js` içindeki `combatValue` formülüyle hesaplanmıştır. Çapa dosyası yalnız puan, çarpan ve menzil kalibrasyonu taşır; `desc`, `sources` ve `serviceTo` alanlarını araştırmacı doldurur. Radar, karargâh, ikmal ve EW çapalarının hizmet yılları yaklaşıktır ve araştırmada doğrulanır.

## 1. Kapsam kuralı

### 1.1 "Önemli" ne demek

Bir sistem ya da birim tipi aşağıdaki ölçütlerden en az birini karşılıyorsa kataloğa girer:

1. Çok sayıda üretilmiş ya da kullanılmış olması. Kaba eşikler: kara aracı, çekili top, havan ve piyade silahında 1000 adet; savaş uçağında 300; bombardıman uçağında 50; helikopterde 200; İHA'da 100; kamikaze İHA'da (tek kullanımlık mühimmat) 1000; gemi sınıfında 8 gemi (kruvazör ve üstünde 3, uçak gemisinde her sınıf); denizaltı sınıfında 8 (nükleerde 4); SAM, radar ve EW sisteminde 10 kullanıcı ülke ya da kendi bloğunun standart sistemi olmak.
2. Savaş etkisinin büyük olması: Kore, Vietnam, 1967 ve 1973 Arap-İsrail savaşları, İran-Irak, Afganistan, 1991 Körfez, Yugoslavya, Çeçenya, 2003 Irak, Suriye, Libya, 2020 Dağlık Karabağ, 2014 sonrası ve 2022 sonrası Ukrayna, Kızıldeniz gibi çatışmalarda belirleyici ya da simge hâline gelmiş olması.
3. Dönemini tanımlaması: bir kuşağın ya da kavramın ilki veya blok standardı olması (ilk seri üretim piyade muharebe aracı BMP-1, ilk operasyonel gizli uçak F-117, ilk MANPADS'ler gibi).
4. Günümüzde yaygın olması ya da 2015 sonrasında hizmete girmiş amiral sistem olması (sayısı az olsa da T-14, Su-57, J-20, Type 055 gibi).
5. Uçak gemisi hava grubu (v22): katalogdaki bir uçak gemisinin tipik hava grubunun ana unsuru olan gemi konuşlu savaş uçağı, helikopter ya da İHA olması (Su-33, Yak-38, Ka-25, Z-18F). Adet eşiği aranmaz; kayıt o geminin önerilen hava grubunda (`suggestedWing`) yer almalıdır.

Bir ölçüt karşılanmıyorsa kayıt açılmaz. Şüphede kalınan kayıt `rationale` alanına hangi ölçütle girdiği yazılarak eklenir.

### 1.2 Kapsam dışı

- Hizmete girmemiş prototipler ve iptal edilen programlar (MBT-70, YF-23, RAH-66, S-70 Okhotnik test aşamasında kaldıkça). 2026 itibarıyla seri teslimatı başlamamış sistemler de dışarıdadır.
- Stratejik nükleer sistemler: kıtalararası balistik füzeler, balistik füze denizaltıları (SSBN), stratejik füze savunma kalkanları. Seyir füzesi denizaltıları (SSGN) ve taktik balistik füzeler kapsamdadır.
- Kategorisi olmayan platformlar: havadan erken uyarı uçakları (E-3, A-50), deniz karakol uçakları (P-3, P-8), kıyı savunma füze bataryaları, çekili tanksavar topları ve geri tepmesiz toplar, amfibi ve lojistik gemileri. Bunlar ileride yeni kategori açılırsa ele alınır. İstisna: sabit kanatlı vurucu grup (STOVL uçak ya da silahlı İHA) taşıyan amfibi hücum gemileri `carrier` kategorisine girer (1.7).
- Bağlantısız üreticilerin özgün tasarımları (Hindistan, Brezilya, Güney Afrika, Arjantin vb.). Bir blok tasarımının lisanslı üretimi ya da türevi önemliyse tasarım soyunun bloğunda girer (Yugoslav M-84 Doğu).

### 1.3 Blok ve köken

- `bloc: "west"`: NATO üyeleri ve Batı yanlısı üreticiler (ABD, İngiltere, Fransa, Almanya, İtalya, Türkiye, İsrail, İsveç, Finlandiya, Japonya, Güney Kore, Avustralya vb.).
- `bloc: "east"`: SSCB ve Rusya, Varşova Paktı ülkelerinin yerli üretimi, Çin Halk Cumhuriyeti, Kuzey Kore, İran ve Sovyet ya da Rus çizgisindeki üreticiler. 1991 sonrası Ukrayna kendi üretimi Sovyet soyundan geliyorsa (T-84, BTR-4) tasarım soyuna göre Doğu, 2014 sonrası Batı desteğiyle kurulan birim tipleri (Bölgesel Savunma gibi) Batı sayılır; kararsız kalınan durum `rationale` alanına yazılır.
- Milis, özel kuvvet, karargâh ve ikmal gibi birim tiplerinde blok, birimin bağlı olduğu devlet ya da desteklendiği bloktur.
- `origin`: ISO 3166-1 alpha-2, büyük harf. Artık var olmayan devletlerde ISO'nun eski kodları kullanılır: SSCB `SU`, Çekoslovakya `CS`, Doğu Almanya `DD`, Yugoslavya `YU`. Batı Almanya `DE`. Çok uluslu programlarda program lideri ya da en büyük iş payına sahip ülke yazılır (Tornado ve Eurofighter için `GB`, MILAN için `FR`); ortaklar `desc` içinde anılabilir. Lisanslı üretimde köken tasarımcı ülkedir; lisans üreticisi ancak kendi varyantını ayrı kayıt olarak açarsa köken olur (Polonya PT-91 `PL`).

### 1.4 Dönem kapsamı

Bir kayıt, `serviceFrom` yılının düştüğü onyılı temsil eder (giriş onyılı). 1950'den önce hizmete girmiş ama 1950'lerde yaygın olan sistemler (M2HB, M1 Garand dönemi piyade, T-34-85, 82-BM-37) 1950'leri temsil eder.

Her kategori için hedef: Batı ve Doğu için ayrı ayrı 1950'ler, 1960'lar, 1970'ler, 1980'ler, 1990'lar, 2000'ler, 2010'lar ve 2020'lerin her birinde en az bir kayıt. Yani kategori başına en az 16 kayıt. Önerilen büyüklük kategori başına 20-35 kayıt; büyük kategorilerde (tank, ifv, fighter, sam, warship, helicopter) 30-50.

Bir onyıl doldurulamıyorsa kategori dosyasının yanına `docs/katalog/arastirma/<kategori>.bosluklar.md` yazılır ve nedeni tek satırla belirtilir. Beklenen ve kabul edilen boşluklar:

- manpads: 1950'ler her iki blokta boş (teknoloji 1960'larda doğdu).
- atgm: 1950'lerde Doğu boş olabilir (Batı'da Fransız SS-10 var).
- missile_ship: 1950'lerde Batı'nın adanmış füze gemisi yok.
- drone: 1950'lerde iki blokta da muharip İHA yok (yalnız hedef uçakları); keşif İHA'sı 1960'larda başlar.
- helicopter: 1950'lerde Doğu'da silahlı helikopter yok sayılabilir.
- bomber: 2000'ler ve 2010'larda Batı'da yeni tip yok. Bu onyıllar modernizasyon varyantıyla temsil edilir (1.5).
- ew: 1950'ler ve 1960'lar için açık kaynak zayıf; bulunamazsa boş kalır.
- loitering_munition: 1950'ler-1980'ler iki blokta boş (seri üretilen ilk gezinen mühimmat Harpy, 1990'lar); Doğu 1990'lar ve 2000'ler boş (ilk yerli Doğu sistemi 2017).
- carrier: Doğu 1950'ler boş (Sovyetler ve Çin'in uçak gemisi yok); Doğu 2000'ler boş (yeni gemi hizmete girmedi).

Yeni tip çıkmayan onyıllar, puanları belirgin değişen modernizasyon varyantlarıyla doldurulabilir. Uydurma kayıtla doldurulmaz.

### 1.5 Varyantlar

Varyant, aşağıdaki iki koşuldan biri tutuyorsa ayrı kayıt olur; tutmuyorsa tek kayıtta kalır:

- En az iki puan alanında 10 ya da daha fazla puanlık fark var.
- `combatValue` farkı 6 puanı geçiyor ve varyantlar arasında en az 5 yıl var.

Örnekler: T-72A, T-72B, T-72B3, T-72B3M; F-16A, F-16C Blok 50, F-16V; Patriot PAC-2 ve PAC-3 MSE; M1A1, M1A2, M1A2 SEPv3 ayrı kayıtlardır. MiG-21MF ile MiG-21bis yakınsa tek kayıtta birleşir.

Varyant kaydının `serviceFrom` değeri o varyantın hizmete girdiği yıldır (modernizasyon paketinin yılı). Uzun ömürlü ama bölünmemiş bir kaydın puanları, ad ya da parantez içi notta belirtilen yapılandırmaya göre verilir; belirtilmemişse en yaygın yapılandırmaya göre. Varyant kaydı isteğe bağlı `variantOf` alanında taban kaydın `id` değerini taşıyabilir.

Gemi uyumu (v22): aynı tipin gemiden kalkan modeli, puan farkı yukarıdaki eşiği tutmasa da ayrı kayıt olur, yalnız kalkış biçimi farklıysa (kara pisti, mancınık ve iniş kancası, kısa kalkış ve dikey iniş) ve bir uçak gemisinin önerilen hava grubunda yer alıyorsa. Neden: motor hava grubundaki her hava aracını kendi kaydıyla uçurur; gemi kaydında kara modelinin adı ve menzili görünmemelidir. Örnek: F-35B ve F-35C, F-35A'dan ayrı kayıttır (`variantOf: fighter-f-35a`). Rafale ve F/A-18 gibi kara ve gemi modeli aynı kayıtta kalan tiplerde kayıt bölünmez.

### 1.6 Ekipman olmayan kategoriler ve "bir adet" ne demek

Motor, ikonun altındaki her satırı `{ typeId, count }` olarak okur ve sayıyla çarpar. Katalog kaydı bu yüzden tek bir birimin, yani bir adedin tanımıdır. Ad, sayıyı ikinci kez çarpacak bir büyüklük adı taşımaz.

| Kategori | Bir adet | Kayıt neyi tanımlar |
|---|---|---|
| infantry, militia, special_forces | 1 asker | Birim tipi: "Sovyet motorlu piyade (AK-74, 1980'ler)", "ABD Ranger (2000'ler)", "Besic gönüllüsü (1980'ler)". "Takım", "bölük" gibi büyüklük adı konmaz; sayı askerdir. |
| machine_gun | 1 silah ve ekibi | Silah tipi (PKM, M2HB) |
| atgm, manpads | 1 atıcı (ekip ya da araç) | Sistem tipi |
| tank, ifv | 1 araç | Araç tipi ve varyantı |
| artillery, mortar | 1 tüp | Silah tipi |
| rocket_artillery | 1 rampa aracı | Sistem tipi (taktik balistik füze rampaları dahil) |
| aa_gun | 1 silah ya da araç | Sistem tipi |
| sam | 1 batarya (ateş birimi) | Sistem tipi; S-300 ve S-400'de "divizion" ateş birimi bataryaya denk tutulur |
| radar, ew | 1 istasyon ya da kompleks | Sistem tipi |
| fighter, bomber, helicopter, drone | 1 hava aracı | Tip ve varyant |
| loitering_munition | 1 mühimmat | Tip; mühimmat saldırıdan sonra harcanır (`kamikaze` atış biçimi). FPV gibi genel tiplerde dönem ve üretici ülke |
| warship, missile_ship, submarine | 1 gemi | Sınıf (gerekirse alt sınıf: Flight I, Blok III) |
| carrier | 1 gemi ve tipik hava grubu | Sınıf; soyut hava grubu kaydın içindedir (`damage`, `command`, menzil). Ayrıca eklenen `fighter` ikonları ek filo sayılır. v22: `airWingMax` ve `suggestedWing` gemideki hava araçlarını tek tek tanımlamak için tavan ve öneridir (2.5 carrier) |
| hq | 1 komuta yeri | Kademe ve dönem: "Sovyet tümen komuta yeri (1980'ler)", "ABD tugay taktik harekât merkezi (2000'ler)" |
| logistics | 1 ikmal birliği | Kademe ve dönem: tabur ya da tugay; kademe büyüklüğü `capacity` puanına ve menzile yansır |

Piyade ailesinde kayıt, dönemin ve ordunun tipik askeridir: ana tüfek, takım silahları, koruma, eğitim düzeyi. Örnekler: "Sovyet motorlu piyade (AK-74, 1980'ler)", "ABD 75. Ranger Alayı (2000'ler)", "Spetsnaz GRU (1980'ler)", "Besic gönüllüsü (İran-Irak Savaşı)". EW'de kayıt kara konuşlu sistemdir (Krasukha-4, R-330Zh Zhitel, KORAL); EA-18G gibi uçaklar EW kategorisine girmez. İkmalde kayıt dönemin tipik ikmal birliğidir, karargâhta tugay, tümen ya da kolordu komuta unsurudur.

### 1.7 Sınıflandırma sınır kuralları

Kayıt, ana silahına ve rolüne göre tek kategoriye konur. Sık karşılaşılan sınırlar:

- Taarruz uçakları (A-10, Su-25), hafif taarruz uçakları (Super Tucano) ve avcı-bombardıman uçakları (F-15E, Su-34): `fighter`. Resmî olarak bombardıman uçağı sayılan tipler (Il-28, Su-24, F-111, H-6, Tu-16, B-52) ve ağır ateş desteği uçağı AC-130: `bomber`.
- Silahlı nakliye helikopterleri yalnız silahlı varyantı önemliyse `helicopter` (Mi-8TV, UH-1C). Denizaltı savunma ve gemisavar helikopterleri v22'den beri yalnız bir uçak gemisinin tipik hava grubunda yer alıyorsa `helicopter` kategorisine girer (Ka-25, Ka-27, SH-3, SH-60B/F, MH-60R, Merlin, Z-18F; ölçüt 5). Yalnız fırkateyn ya da kara konuşlu deniz helikopterleri (Lynx HAS, Mi-14) bu kuralla açılmaz. Silahsız erken uyarı, nakliye ve arama kurtarma helikopterleri (Ka-31, Z-18J, CH-46, MV-22) açılmaz; gemide yer kaplarlar ama katalogda karşılıkları yoktur.
- Topçu ve füzeli melez hava savunma: ana silah topsa `aa_gun` (Tunguska), füzeyse `sam` (Pantsir-S1). Araç üstü kısa menzilli füze sistemleri (Strela-10, Avenger, Chaparral) `sam`; MANPADS yalnız insan taşınabilir sistemdir.
- Taktik balistik füze rampaları (FROG-7, Scud-B, Tochka-U, Iskander-M, Lance, ATACMS, Fateh-110): `rocket_artillery`.
- Kendinden hareketli ATGM araçları (9P148, M901 ITV): `atgm`. Tekerlekli tank avcıları ve hafif tanklar (Centauro, 2S25 Sprut-SD, M10 Booker): `tank`. MRAP, keşif aracı ve hava indirme aracı (BRDM-2, BMD, Kirpi): `ifv`.
- Kendinden hareketli havanlar ve top-havanlar (2S4, 2S9 Nona, AMOS): `mortar`.
- Pasif yer tespit sistemleri (Kolchuga, Vera-NG): `radar`.
- Hava savunma ağırlıklı kruvazör ve muhripler (Ticonderoga, Arleigh Burke, Type 052D, Type 055): `warship`. Füze botları, füze korvetleri ve gemisavar füze salvosu etrafında tasarlanmış kruvazörler (Osa, Tarantul, Buyan-M, Karakurt, Kynda, Slava, Kirov): `missile_ship`.
- Kamikaze İHA'lar ve gezinen mühimmatlar, yani tek kullanımlık her hava mühimmatı (Shahed-131/136/238, Lancet, KUB-BLA, Switchblade, Harpy, Harop, Warmate, Kargu, Alpagu, Liutyi, FPV kamikaze): `loitering_munition`. Yeniden kullanılan silahlı ya da keşif İHA'sı `drone` kalır. Kimlik `loitering-munition-` önekiyle açılır; drone'dan taşınan kaydın eski kimliği `rationale` alanına yazılır.
- Uçak gemileri: `carrier`. Hafif uçak gemileri ve helikopter gemileri de bu kategoridedir: uçuş güvertesi gövdenin en az yarısını kaplayan, hangarı on ve üstü hava aracı alan ve ana silahı hava grubu olan gemi (Moskva, Kiev, Invincible, Hyūga, Izumo). Uçuş güvertesi kıçta kalan helikopterli kruvazör (Jeanne d'Arc, Vittorio Veneto) `warship` sınıfıdır. Amfibi hücum gemisi yalnız sabit kanatlı vurucu grup (STOVL uçak ya da silahlı İHA) taşıyorsa `carrier` olur (Tarawa, Wasp, America, Juan Carlos I, TCG Anadolu); yalnız helikopter taşıyan amfibi gemi kapsam dışıdır (1.2). Kimlik `carrier-` önekiyle açılır; warship'ten taşınan kaydın eski kimliği `rationale` alanına yazılır.

## 2. Puan ölçeği

### 2.1 Genel ilkeler

1. Motor her puanı 50'de nötr kabul eder; 50'nin üstü avantaj, altı dezavantajdır. 50, kategorinin bütün döneminde ortalama ve olgun sistem demektir.
2. Puanlar kategori içinde görelidir ve tüm dönemler tek ölçektedir: 2026'dan geriye bakılır. T-55 1958'de çağının iyi tankıydı, ama tank ölçeğinde 25-40 bandında kalır.
3. Bant: o alanda en iyi günümüz sistemi 90-98, 1950'lerin temel sistemi 15-35. 100 teorik tavandır ve verilmez. 0, alan için hiçbir yetenek yok demektir (silahsız keşif İHA'sında `damage: 0`).
4. Puanlar tam sayıdır. Puan yazmadan önce kayıt, kategorinin çapa tablosundaki en yakın iki çapa arasına konur ve gerekçe bu çapalara göre yazılır ("T-72B ile Leopard 2A4 arasında; zırhta T-72B'ye yakın").
5. Çapa kayıtlar sabittir. Araştırmacı çapa sistemi kendi dosyasına alırken puanları en fazla 5 oynatabilir ve nedenini `rationale` alanına yazar. Daha büyük bir değişiklik gerekiyorsa orkestratöre not düşülür.
6. Bir alanda kaynak yoksa puan 50'ye sabitlenmez; aynı dönem ve aynı sınıftaki çapaya göre tahmin edilir ve `rationale` içinde "tahmini" diye işaretlenir. Bunlar oyun puanıdır, resmî veri iddiası taşımaz.

### 2.2 Kategoriler arası ortak ölçekli alanlar

Motor bazı alanları kategoriler arasında doğrudan karşılaştırır. Bu alanlarda "kategori içinde göreli" kuralı geçerli değildir; ortak, mutlak ölçek kullanılır.

- `armor` (tank, ifv, helicopter, warship, missile_ship, carrier): Motor, atış yapanın delme gücünü hedefin zırh puanıyla karşılaştırır (`shared/combat-factors.js`, `armorFactor`). Delme gücü kategori profilinden gelir ve `damage` ile 0,7-1,3 kat arasında oynar: piyade yaklaşık 4-8, makineli 8-16, IFV 25-45, tank 60-110, ATGM 70-130. Zırh puanı sorulmayan sınıflarda motorun varsayılanı kara aracı 15, hava aracı 5, gemi 30'dur. Ortak ölçek: 10 hafif saçlı araç, 15-20 ağır makineliye ancak dayanan zırhlı personel taşıyıcı, 25 1950'lerin ana muharebe tankı, 40-45 ek zırhlı IFV ya da Sovyet ilk kuşak kompozit, 55-60 1980'lerin kompozit ya da reaktif zırhlı tankı, 70 Leopard 2A4 sınıfı, 80 T-90M, 90-95 günümüzün en iyi ağır tankı. Helikopterde 5-40, gemide 15-35 (zırhlı eski kruvazör ve zırhlı güverteli uçak gemisinde 55-85). Uçak gemisinde: 10 ticari gövde, 15-25 zırhsız hafif uçak gemisi ve amfibi hücum gemisi, 30-50 zırhlı hangar güverteli savaş dönemi ya da orta gemi, 55-60 zırhlı uçuş güverteli süper uçak gemisi. Bu yüzden modern gemi ve helikopterlerin `combatValue` tavanı tanklardan düşük kalır; bu bilinçli bir sonuçtur.
- `stealth` (fighter, bomber, helicopter, drone, loitering_munition, submarine) ve `detection` (radar, sam, manpads, aa_gun, warship, missile_ship, carrier, drone): Motor `gap = stealth - detection` hesaplar; fark 15 ve üstündeyse hedef görülmez, altındaysa görülme şansı farkla artar (`shared/intel.js`). Göz ve optikle bakan MANPADS ve uçaksavarda gizliliğin yarısı sayılır; savaş uçağı pilotu 40 puanlık zayıf bir sensör sayılır. Ortak ölçek:
  - `stealth`: 3-10 büyük, gizlilik önlemi olmayan uçak (B-52, Tu-95, F-4); 10-25 normal savaş uçağı ve helikopter; 30-45 imzası azaltılmış 4,5 kuşak (Rafale, Eurofighter), küçük İHA ve arazi örtüsünü kullanan modern taarruz helikopteri; 65-80 ikinci sınıf gizli tasarım (Su-57, J-20); 88-98 tam gizli tasarım (F-117, F-22, F-35, B-2). Kamikaze İHA'da: 30 jet motorlu büyük gövde, 40-50 orta boy pistonlu gövde (Shahed-136, Harop), 55-65 küçük taktik mühimmat (Lancet, Switchblade 600), 70-78 çok küçük mühimmat ve FPV; bu sınıf 4,5 kuşak bandının üstüne çıkabilir, çünkü radar ve gözle görülmesi gerçekten zordur. Denizaltıda: 35-45 1950'lerin dizel teknesi ve gürültülü ilk nükleerler, 50-65 1970'lerin nükleer teknesi, 70-80 sessiz dizel ve 1980'lerin nükleer teknesi, 85-92 AIP'li dizel ve sessiz modern nükleer, 93-97 Seawolf ve Virginia sınıfı.
  - `detection`: 25-35 1950'lerin radar ve sonarı; 45-55 1970'lerin sistemi; 65-75 1990'ların sistemi; 80-88 modern AESA ve çok bantlı sistemler; 90-95 gizliliğe karşı tasarlanmış ya da en iyi gemi sensör paketleri (Nebo-M, SPY-6). Uçak gemisinde keşif geminin radarıyla hava grubunun erken uyarı uçağını birlikte ölçer: sabit kanatlı erken uyarı uçağı (E-2, KJ-600) taşıyan gemi aynı dönemin helikopterle erken uyarı yapan gemisinden 5-15 puan yüksektir. MANPADS ve uçaksavarda yalnız göz 15-25, IFF ve uyarı bağlantısı 40-50, termal nişangâh ve ağ uyarısı 65-75.
  - Kontrol: F-35A (95) ile S-400 (88) arasındaki fark 7; görülme şansı yaklaşık üçte bir. Aynı uçak 1970'lerin Kub sistemine (45) görünmez. F-16C (22) her dönemin radarına görünür. Puanlar bu sonuçları üretmelidir.
- `jamming` (ew): Karıştırma, kapsamdaki düşman ağ sensörünün keşif puanını `0,3 x jamming` kadar düşürür. 100 puanlık karıştırıcı 30 puan siler. Ölçek: 25 1960'ların basit karıştırıcısı, 45-55 1970-80'lerin kara EW sistemi, 70 2000'lerin çok bantlı sistemi, 80-90 günümüzün en güçlü radar karıştırıcıları.
- Piyade ailesi (infantry, militia, special_forces): Üç kategorinin motor profili neredeyse aynıdır. Bu yüzden ortak ölçek kullanılır: milis puanları piyadeyle, özel kuvvet puanları da piyadeyle karşılaştırılabilir olmalıdır. En iyi milis 60'larda kalır, özel kuvvet 1950'lerde bile 55-65'ten başlar. "En iyi 90-98" bandı milise uygulanmaz.
- `detection` alanı sıfırdan büyük İHA, gemi ve SAM motorda ağ sensörü olur. Gerçek zamanlı sensörü olmayan, rotası önceden programlanan mühimmata 0-10 verilir.

### 2.3 Alan sözlüğü

Her alanın genel anlamı aşağıdadır. Kategoriye özgü anlam bölüm 2.5'teki tablolarda verilir.

| Alan | Genel anlam |
|---|---|
| `health` | Can ve dayanıklılık: isabet aldıktan sonra savaşmaya devam edebilme. Boyut, yedeklilik, mürettebat korunması, onarılabilirlik, piyadede kişisel koruma ve sıhhi tahliye. |
| `damage` | Hasar: tek atışın ya da salvonun öldürücülüğü. Kalibre, harp başlığı sınıfı, mühimmat kuşağı, faydalı yük. Delme gücünü de belirler. |
| `speed` | Hız ve hareket kabiliyeti: yol ve arazi hızı, geçiş yeteneği, uçakta azami hız, denizaltıda batık hız. |
| `defense` | Savunma: gelen ateşi azaltan aktif ve pasif önlemler (zırh dışında). Piyadede mevzi ve savunma becerisi, tankta beka ve aktif koruma, karargâhta koruma unsuru. |
| `armor` | Zırh: delmeye karşı pasif koruma, ortak ölçekte (2.2). |
| `accuracy` | İsabet: atış kontrol, nişangâh, güdüm, hedef tespit ve takip zinciri. |
| `morale` | Moral ve eğitim: birim tipinin eğitim düzeyi, motivasyonu, kayba dayanma (2.4). |
| `concealment` | Gizlenme: kara ve deniz unsurunun fark edilmeme becerisi. Küçük boy, alçak siluet, kamuflaj, ısı ve elektromanyetik imza, dağılma. |
| `rateOfFire` | Atış hızı: birim zamanda atış ya da angajman sayısı, yeniden dolum, eş zamanlı hedef kanalı. |
| `detection` | Keşif: sensörün kalitesi ve menzil içindeki görme gücü, ortak ölçekte (2.2). |
| `maneuver` | Manevra: hava aracının dönüş ve çeviklik becerisi. |
| `stealth` | Gizlilik: hava aracı ve denizaltının sensörlere görünmezliği, ortak ölçekte (2.2). |
| `countermeasures` | Karşı tedbir: uyarı alıcıları, karıştırıcılar, fişek ve chaff, yakın savunma ve aldatıcılar. Kamikaze İHA'da karıştırmaya (EW) dayanıklılık. |
| `command` | Komuta: karargâhın kapsamındaki dost ikonların ateşine katkısı (motor: ateş x (1 + 0,1 x komuta / 100)). Uçak gemisinde hava grubunun büyüklüğü ve sorti gücü. |
| `capacity` | Kapasite: ikmal birliğinin kapsamındaki ikonların cephane harcamasını azaltma gücü (motor: harcama x (1 - 0,5 x kapasite / 100)). |
| `jamming` | Karıştırma: düşman ağ sensörlerinin keşfini düşürme gücü, ortak ölçekte (2.2). |

### 2.4 Moral ve eğitim varsayılanları

`morale` yalnız piyade, milis ve özel kuvvette sorulur. Birim tipine göre başlangıç bandı aşağıdadır; savaş deneyimi, motivasyon ve dönem koşuluna göre bant içinde ya da 5 puan dışına çıkılabilir, gerekçe yazılır.

| Birim tipi | Bant |
|---|---|
| Zayıf motivasyonlu ya da aceleyle toplanmış zorunlu askerler | 25-40 |
| Varşova Paktı ve Çin zorunlu askerlik ana kitlesi (1950-1980'ler), 2020'ler Rus seferber askeri | 40-50 |
| Batı zorunlu askerlik ordusu (Bundeswehr, 1970-80'ler Türk piyadesi vb.) | 48-58 |
| Gönüllü profesyonel ordu (1973 sonrası ABD, İngiltere) | 62-75 |
| Seçkin birlikler (hava indirme, deniz piyadesi, Ranger, VDV) | 72-85 |
| Ulusal özel kuvvet (Yeşil Bereliler, Spetsnaz GRU, SAT, Maroon Bereliler) | 80-90 |
| Birinci kademe özel kuvvet (Delta, SAS, DEVGRU, Alfa) | 90-97 |
| Gerilla ve ideolojik milis | 55-80 (eğitim düşük, motivasyon yüksek) |
| Yerel öz savunma milisi, köy korucusu tipi | 35-55 |
| Eğitimli gönüllü milli savunma örgütü (Kaitseliit, Hemvärnet) | 60-72 |

### 2.5 Kategori ölçekleri ve çapa kayıtlar

Her kategoride önce alanların 25, 50, 75 ve 100 noktaları, sonra çapa kayıtlar gelir. 0 her alanda "yetenek yok" demektir; ayrıca yazılmadıkça bu anlamdadır. Çapa tabloları `combatValue` sırasıyla dizilmiştir; klasman harfleri bölüm 6'dadır.

#### infantry (Piyade)

Ağırlıklar: health 1, damage 1,2, speed 0,5, defense 1, morale 1, concealment 0,7. Bir adet bir askerdir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Kasksız ya da yalnız çelik kask, zayıf sıhhi destek (1950'ler) | Çelik kask ve parça yeleği, örgütlü sıhhi tahliye (1980'ler) | Seramik plakalı yelek, kevlar kask, bireysel ilk yardım | Tam koruma, hızlı helikopterle tahliye, en iyi saha tıbbı |
| damage | Kurmalı ya da yarı otomatik tüfek, sınırlı takım silahı | Piyade tüfeği, RPG ya da hafif tanksavar, hafif makineli | Optikli modern tüfek, bombaatar, hafif tanksavar füzesi | Termal optik, programlanabilir bombaatar, güçlü tanksavar ve İHA desteği |
| speed | Yaya, ağır yük | Motorize ya da mekanize tipin askeri | Hava hücum ya da hava indirme tipi | Helikopterle sürekli hareket eden seçkin birim |
| defense | Sınırlı mevzi becerisi, gece göremez | Düzenli mevzi doktrini, aktif kızılötesi | Gece görüş, iyi mevzi ve tahkimat becerisi | Termal gece görüş, dağınık savunma doktrini, İHA'ya karşı önlem |
| morale | Bölüm 2.4 | | | |
| concealment | Düz renk üniforma, görünür birlik | Kamuflaj üniforma, temel saha becerisi | Modern desen, gece görüşle hareket | Çok spektrumlu kamuflaj, ısı imzası azaltma |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | speed | defense | morale | concealment | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ABD piyadesi (M4A1, plakalı yelek, 2010'lar) | Batı US | 2010 | 85 | 85 | 50 | 80 | 72 | 75 | 1 | 1 | 77.1 | A |
| Rus motorlu piyade (AK-12, Ratnik, 2020'ler) | Doğu RU | 2020 | 72 | 75 | 55 | 70 | 52 | 68 | 1 | 1 | 66.5 | B |
| ABD piyadesi (M16A2, 1980'ler) | Batı US | 1984 | 50 | 58 | 50 | 55 | 65 | 50 | 1 | 1 | 55.5 | C |
| Sovyet motorlu piyade (AK-74, 1980'ler) | Doğu SU | 1980 | 40 | 55 | 55 | 48 | 45 | 45 | 1 | 1 | 47.8 | C |
| ABD piyadesi (M1 Garand, 1950'ler) | Batı US | 1950 | 25 | 33 | 38 | 38 | 55 | 30 | 1 | 1 | 36.6 | D |
| Sovyet tüfekçi (SKS/AK-47, 1950'ler) | Doğu SU | 1949 | 22 | 35 | 35 | 35 | 45 | 30 | 1 | 1 | 33.8 | D |

#### militia (Milis)

Ağırlıklar: health 1, damage 1, speed 0,5, defense 0,8, morale 1,2, concealment 1. Piyade ölçeği kullanılır (2.2). Bir adet bir kişidir. Devlete bağlı paramiliter yapılar, milli savunma gönüllüleri ve tarihsel gerilla tipleri tercih edilir; devletlerin terör örgütü saydığı yapılar kataloğa girmez.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Korumasız, sıhhi destek yok | Kask ve basit yelek, temel ilk yardım | Ordu standardında koruma | Kullanılmaz (milis tavanı 75 civarı) |
| damage | Karışık eski hafif silah | Piyade tüfeği ve RPG | Modern tüfek ve tanksavar | Kullanılmaz |
| speed | Yaya | Sivil araçlarla motorize | Teknik araçlarla hareketli | Kullanılmaz |
| defense | Hazırlıksız | Yerel arazi bilgisiyle mevzi | Düzenli savunma eğitimi | Kullanılmaz |
| morale | Bölüm 2.4 | | | |
| concealment | Açıkta toplanan kalabalık | Sivil ortama karışan küçük gruplar | Ormanda ya da kentte ustalaşmış gerilla | Tünel ve sığınak ağıyla yaşayan gerilla |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | speed | defense | morale | concealment | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Ukrayna Bölgesel Savunma gönüllüsü (2022) | Batı UA | 2022 | 55 | 55 | 45 | 58 | 80 | 62 | 1 | 1 | 61.3 | B |
| Estonya Savunma Birliği gönüllüsü (Kaitseliit, 2010'lar) | Batı EE | 2010 | 55 | 55 | 45 | 55 | 70 | 65 | 1 | 1 | 59.2 | B |
| Viet Cong yerel gerillası (1960'lar) | Doğu VN | 1960 | 22 | 35 | 45 | 40 | 70 | 82 | 1 | 1 | 50.5 | C |
| Besic gönüllüsü (İran-Irak Savaşı, 1980'ler) | Doğu IR | 1980 | 18 | 28 | 35 | 30 | 78 | 40 | 1 | 1 | 40.2 | D |

#### special_forces (Özel kuvvetler)

Ağırlıklar: health 1, damage 1,3, speed 0,7, defense 1, morale 1,2, concealment 1,2, accuracy 1. Piyade ölçeği kullanılır; 1950'lerin özel kuvvet askeri bile piyade ortalamasının üstündedir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Kullanılmaz (özel kuvvet 30'dan başlar) | 1980'lerin seçkin teçhizatı | Modern plakalı koruma ve tıbbi eğitim | En iyi koruma ve tahliye zinciri |
| damage | Kullanılmaz | Susturuculu ve hafif silahlar, patlayıcı | Optikli modern silahlar, hava desteği çağırma | En iyi silahlar ve hassas ateş desteği |
| speed | Yaya | Paraşüt ve hafif araç | Helikopterle sızma | Özel harekât havacılığı ile her an sızma |
| defense | Kullanılmaz | Küçük birim savunması | Gece üstünlüğü | Termal ve ağ destekli küçük birim savunması |
| morale | Bölüm 2.4 | | | |
| concealment | Kullanılmaz | İyi saha becerisi | Uzun süreli gizli keşif | Çok spektrumlu gizlenme, iz bırakmama |
| accuracy | Kullanılmaz | Eğitimli atıcı | Seçkin atıcı, optik | Birinci kademe atıcı, termal optik |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | speed | defense | morale | concealment | accuracy | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ABD Delta Force (2010'lar) | Batı US | 2010 | 90 | 92 | 80 | 85 | 96 | 92 | 95 | 1 | 1.5 | 90.7 | S |
| Rus Özel Harekât Kuvvetleri (SSO, 2010'lar) | Doğu RU | 2013 | 82 | 85 | 75 | 78 | 88 | 85 | 86 | 1 | 1.5 | 83.3 | A |
| İngiliz SAS (1980'ler) | Batı GB | 1980 | 50 | 68 | 65 | 60 | 92 | 78 | 78 | 1 | 1.5 | 71.1 | B |
| Sovyet GRU Spetsnaz (1980'ler) | Doğu SU | 1980 | 45 | 62 | 65 | 55 | 82 | 72 | 65 | 1 | 1.5 | 64.3 | B |
| ABD Özel Kuvvetleri, Yeşil Bereliler (1960'lar) | Batı US | 1952 | 35 | 50 | 60 | 50 | 85 | 65 | 60 | 1 | 1.5 | 58.4 | B |

#### machine_gun (Makineli tüfek / ağır makineli)

Ağırlıklar: health 0,7, damage 1,2, accuracy 0,8, rateOfFire 1,2, concealment 0,6. Bir adet bir silah ve ekibidir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | İki kişilik hafif ekip | Üç-dört kişilik ekip | Kalkanlı mevzi ya da araç üstü | Zırhlı uzaktan kumandalı silah istasyonu |
| damage | Ara fişekli hafif makineli | 7,62 mm tam güç genel amaçlı makineli | 12,7 mm ağır makineli | 14,5 mm ya da modern zırh delici 12,7 mm |
| accuracy | Demir nişangâh, iki ayak | Sehpa | Sehpa ve optik | Termal, lazer mesafe ölçer, uzaktan kumandalı istasyon |
| rateOfFire | Şarjörlü hafif makineli | Şeritli genel amaçlı makineli, hızlı namlu değişimi | Çok yüksek atış hızlı makineli (MG3) | Döner namlulu (M134) |
| concealment | Tekerlekli ağır makineli | Sehpalı genel amaçlı makineli | Hafif makineli | Çok küçük ekip |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | accuracy | rateOfFire | concealment | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Kord 6P58 (12,7 mm) | Doğu RU | 1998 | 45 | 76 | 62 | 55 | 45 | 1 | 2 | 59 | B |
| MG3 (7,62 mm) | Batı DE | 1959 | 35 | 48 | 52 | 75 | 60 | 1 | 1.2 | 55.5 | C |
| M2HB Browning (12,7 mm) | Batı US | 1933 | 45 | 75 | 55 | 50 | 30 | 1 | 1.8 | 54.1 | C |
| DShKM (12,7 mm) | Doğu SU | 1946 | 45 | 72 | 45 | 50 | 30 | 1 | 1.8 | 51.5 | C |
| PKM (7,62 mm) | Doğu SU | 1969 | 35 | 48 | 50 | 58 | 62 | 1 | 1 | 50.9 | C |

#### atgm (Tanksavar füzesi)

Ağırlıklar: health 0,7, damage 1,5, accuracy 1,2, concealment 0,8. Bir adet bir atıcıdır (ekip ya da araç).

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Açıktaki atıcı ekip | Sehpalı ekip, siper | Zırhlı araç üstü | Zırhlı araç ve aktif koruma |
| damage | Birinci kuşak tek harp başlıklı füze | İkinci kuşak SACLOS | Tandem harp başlıklı ağır füze | Üstten saldırı ya da en ağır tandem harp başlığı |
| accuracy | Elle güdüm (MCLOS) | Telli yarı otomatik güdüm (SACLOS) | Lazer hüzmesi ya da gelişmiş SACLOS | Ateşle ve unut, görüntülü arayıcı |
| concealment | Büyük araç rampası | Ağır sehpalı sistem | Hafif taşınabilir sistem | Yumuşak atışlı, ateşledikten sonra yer değiştiren hafif sistem |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | accuracy | concealment | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|
| FGM-148 Javelin | Batı US | 1996 | 40 | 85 | 92 | 80 | 1 | 2.5 | 78.5 | A |
| 9M133 Kornet | Doğu RU | 1998 | 40 | 82 | 72 | 58 | 1 | 5.5 | 67.6 | B |
| MILAN | Batı FR | 1972 | 35 | 48 | 58 | 68 | 1 | 2 | 52.5 | C |
| BGM-71A TOW | Batı US | 1970 | 40 | 50 | 60 | 50 | 1 | 3 | 51.2 | C |
| 9M14 Malyutka | Doğu SU | 1963 | 35 | 30 | 28 | 72 | 1 | 3 | 38.3 | D |

#### tank (Tank)

Ağırlıklar: health 1, damage 1,3, armor 1,3, speed 0,6, accuracy 1, defense 0,8. Bir adet bir araçtır. Zırh ortak ölçektedir (2.2).

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Hafif ya da küçük tank | T-72 sınıfı orta ağırlık | 60 ton sınıfı ağır tank, iyi bölmelendirme | Kullanılmaz (en iyi 90-95) |
| damage | 1950'lerin 90-100 mm topu ve mühimmatı | 1970'lerin 105-125 mm topu ve kinetik mühimmatı | 1990'ların 120-125 mm topu ve modern mühimmatı | Günümüzün en uzun namlulu topu ve en yeni mühimmatı |
| armor | 1950'lerin döküm ve haddelenmiş çeliği (T-55) | Kompozit ya da reaktif zırhlı 1980'ler tankı | Leopard 2A4 ile T-90A arası | Ortak ölçek tavanı |
| speed | Ağır ve yavaş (IS-3, M103) | T-55, T-62, M60 | Leopard 2, M1, T-80 | Kullanılmaz |
| accuracy | Optik, stadiametrik mesafe | Lazer mesafe ölçer ve balistik bilgisayar | Stabilize, termal, avcı-katil | Bağımsız komutan termali, dijital atış kontrol |
| defense | Temel (sis yok ya da ilkel) | Sis atıcı, NBC, yangın söndürme | Ayrık cephanelik, yumuşak öldürme önlemleri | Sert öldürme aktif koruma (Trophy, Afganit) |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | armor | speed | accuracy | defense | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| M1A2 SEPv3 | Batı US | 2020 | 92 | 92 | 94 | 72 | 94 | 82 | 1 | 4 | 89.4 | S |
| T-90M | Doğu RU | 2020 | 72 | 85 | 80 | 60 | 85 | 70 | 1 | 5 | 77.3 | A |
| Leopard 2A4 | Batı DE | 1985 | 70 | 68 | 70 | 78 | 75 | 62 | 1 | 3 | 70.1 | B |
| T-72B | Doğu SU | 1985 | 55 | 60 | 58 | 52 | 50 | 45 | 1 | 4 | 54.3 | C |
| M60A1 | Batı US | 1962 | 48 | 42 | 30 | 45 | 38 | 32 | 1 | 2 | 38.7 | D |
| T-55 | Doğu SU | 1958 | 40 | 30 | 25 | 48 | 25 | 25 | 1 | 1.5 | 30.9 | D |

#### ifv (Zırhlı personel / muharebe aracı)

Ağırlıklar: health 1, damage 0,9, armor 0,9, speed 0,8, accuracy 0,8. Bir adet bir araçtır. Zırh ortak ölçektedir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Açık üstlü ya da hafif zırhlı taşıyıcı | M113 ile BMP-1 arası | Ağır IFV (Bradley sonrası) | Ağır zırhlı personel taşıyıcı (Namer, T-15) |
| damage | Yalnız makineli | 25-30 mm top ya da top ve ilk kuşak ATGM | 30-40 mm programlanabilir mühimmat ve modern ATGM | Kullanılmaz (en iyi 85-90) |
| armor | Ortak ölçek: 10 hafif saç, 15-20 M113 ve BMP-1, 40-45 ek zırhlı Bradley, 65-75 Puma ve Namer | | | |
| speed | Yarı paletli ya da yavaş taşıyıcı | M113 | Hızlı yüzer IFV ya da tekerlekli araç | Kullanılmaz |
| accuracy | Pintle makineli | Stabilize gündüz ve gece nişangâhı | Termal atış kontrol | Avcı-katil, dijital atış kontrol |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | armor | speed | accuracy | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Puma | Batı DE | 2015 | 85 | 82 | 68 | 62 | 90 | 1 | 4 | 77.6 | A |
| M2A2 Bradley | Batı US | 1988 | 62 | 65 | 42 | 58 | 65 | 1 | 3.75 | 58.3 | B |
| BMP-3 | Doğu SU | 1987 | 55 | 72 | 30 | 62 | 55 | 1 | 4 | 54.6 | C |
| BMP-1 | Doğu SU | 1966 | 40 | 45 | 20 | 62 | 35 | 1 | 3 | 40 | D |
| M113A1 | Batı US | 1964 | 35 | 25 | 15 | 50 | 25 | 1 | 1.5 | 29.8 | E |
| BTR-152 | Doğu SU | 1950 | 25 | 20 | 10 | 40 | 20 | 1 | 1 | 22.7 | E |

#### artillery (Obüs / topçu)

Ağırlıklar: health 0,6, damage 1,4, accuracy 1, rateOfFire 0,8, speed 0,3. Bir adet bir tüptür.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Çekili hafif top | Çekili ağır top ya da hafif zırhlı obüs | Paletli zırhlı obüs | Modern zırhlı ve otomatik obüs |
| damage | 105-122 mm, 1950'lerin mühimmatı | 152-155 mm standart mühimmat | 155 mm uzun namlu ya da 203 mm | En yeni uzun namlu ve mühimmat kuşağı |
| accuracy | Elle hesap, haritadan atış | Bilgisayarlı atış idaresi | Araç üstü seyrüsefer ve otomatik nişan alma | Güdümlü mühimmatın rutin kullanımı |
| rateOfFire | Ağır, yavaş dolum | Dakikada birkaç atış, elle dolum | Yarı otomatik dolum, ani yaylım | Tam otomatik dolum, çoklu eş zamanlı isabet |
| speed | Kamyonla çekilen ağır top | Paletli obüs | Tekerlekli obüs (Caesar, Archer) | Kullanılmaz |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | accuracy | rateOfFire | speed | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|
| PzH 2000 (155 mm) | Batı DE | 1998 | 75 | 85 | 88 | 85 | 60 | 1 | 40 | 82.4 | A |
| 2S19M2 Msta-S (152 mm) | Doğu RU | 2013 | 70 | 75 | 75 | 65 | 55 | 1 | 29 | 70.9 | B |
| M109A6 Paladin (155 mm) | Batı US | 1994 | 62 | 65 | 72 | 45 | 55 | 1 | 30 | 61.6 | B |
| 2S3 Akatsiya (152 mm) | Doğu SU | 1971 | 55 | 55 | 48 | 40 | 52 | 1 | 18 | 50.1 | C |
| D-30 (122 mm, çekili) | Doğu SU | 1963 | 28 | 40 | 38 | 52 | 32 | 1 | 15 | 39.5 | D |
| M101A1 (105 mm, çekili) | Batı US | 1941 | 25 | 30 | 30 | 50 | 30 | 1 | 11 | 33.2 | D |

#### mortar (Havan)

Ağırlıklar: health 0,6, damage 1, accuracy 0,8, rateOfFire 1, concealment 0,7. Bir adet bir tüptür.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Elle taşınan havan | Çekili ağır havan | Zırhlı araç üstü havan | Zırhlı, otomatik kuleli havan |
| damage | 60 mm | 81-82 mm üst bandı ve 107 mm | 120 mm | 240 mm (2S4) |
| accuracy | Elle nişan | Optik ve atış cetveli | Bilgisayarlı atış kontrol | Güdümlü havan mühimmatı |
| rateOfFire | Çok ağır havan | 120 mm elle dolum | 81 mm hızlı elle dolum | Otomatik havan (2B9) ya da ikiz namlu kule |
| concealment | Araç üstü büyük sistem | 120 mm çekili | 81 mm | 60 mm |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | accuracy | rateOfFire | concealment | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Patria AMOS (120 mm, ikiz namlu) | Batı FI | 2013 | 70 | 80 | 85 | 92 | 35 | 1 | 10 | 74.8 | A |
| L16 (81 mm) | Batı GB | 1965 | 28 | 48 | 50 | 70 | 65 | 1 | 5.6 | 53.7 | C |
| 2B11 Sani (120 mm) | Doğu SU | 1981 | 30 | 70 | 45 | 50 | 45 | 1 | 7 | 50.1 | C |
| 82-BM-37 (82 mm) | Doğu SU | 1937 | 25 | 42 | 30 | 62 | 68 | 1 | 3 | 46.5 | C |
| M30 (4,2 inç / 107 mm) | Batı US | 1951 | 30 | 58 | 35 | 45 | 45 | 1 | 6.8 | 44 | C |

#### rocket_artillery (Çok namlulu roketatar ve taktik balistik füze)

Ağırlıklar: health 0,6, damage 1,5, accuracy 0,7, rateOfFire 0,9, speed 0,5. Bir adet bir rampa aracıdır. `damage` tek roket ya da füzenin öldürücülüğüdür; salvo büyüklüğü çarpandadır (bölüm 3).

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Korumasız hafif kamyon | Ağır kamyon | Paletli ya da zırhlı kabin | Tank şasili (TOS-1A) |
| damage | 107-122 mm roket | 220-227 mm roket | 300 mm roket | Taktik balistik füze harp başlığı |
| accuracy | Güdümsüz, 1950-60'lar | Güdümsüz, iyileştirilmiş | Yörünge düzeltmeli roket | Uydu güdümlü roket ya da modern balistik füze |
| rateOfFire | Tek füze, uzun yeniden dolum | Elle dolan salvo | Bölmeli hızlı dolum | Kullanılmaz (en iyi 80-85) |
| speed | Ağır, yavaş kurulum | Paletli rampa | Tekerlekli, ateşle ve kaç | Hava taşınabilir hızlı rampa |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | accuracy | rateOfFire | speed | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|
| BM-30 Smerch | Doğu SU | 1989 | 38 | 78 | 55 | 45 | 55 | 1.2 | 70 | 70.4 | B |
| M270 MLRS | Batı US | 1983 | 50 | 60 | 45 | 75 | 52 | 1.2 | 32 | 70 | B |
| 9K720 Iskander-M | Doğu RU | 2006 | 45 | 92 | 92 | 22 | 62 | 1 | 500 | 66.7 | B |
| M142 HIMARS (GMLRS) | Batı US | 2005 | 40 | 72 | 94 | 68 | 78 | 0.8 | 80 | 56.8 | C |
| BM-21 Grad | Doğu SU | 1963 | 30 | 38 | 30 | 55 | 62 | 1 | 20 | 42 | D |

#### manpads (Omuzdan atılan hava savunma)

Ağırlıklar: health 0,6, damage 1,2, accuracy 1,2, detection 0,6, concealment 0,8. Bir adet bir atıcı ekiptir. Keşif ortak ölçektedir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Tek atıcı | İki kişilik ekip | Koruma unsurlu ekip | Kullanılmaz |
| damage | İlk kuşak küçük harp başlığı | İkinci kuşak | Gelişmiş harp başlığı ve tapa | Kinetik çoklu ok ya da en yeni harp başlığı |
| accuracy | Soğutulmamış arka yarıküre arayıcı | Soğutulmuş her yönlü arayıcı | Çift bantlı, karşı tedbire dirençli | Üç bantlı ya da görüntülü arayıcı |
| detection | Yalnız göz | IFF ve uyarı bağlantısı | Termal nişangâh ve ağ uyarısı | Kullanılmaz |
| concealment | Sehpalı ağır sistem | Kullanılmaz | Hafif omuz sistemi | Kullanılmaz |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | accuracy | detection | concealment | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 9K333 Verba | Doğu RU | 2014 | 38 | 78 | 90 | 70 | 75 | 1 | 6.4 | 74.2 | A |
| FIM-92 Stinger (RMP) | Batı US | 1987 | 35 | 62 | 70 | 45 | 78 | 1 | 4.8 | 61.1 | B |
| 9K38 Igla | Doğu SU | 1983 | 35 | 60 | 62 | 40 | 78 | 1 | 5.2 | 57.7 | C |
| 9K32 Strela-2 | Doğu SU | 1968 | 30 | 25 | 25 | 25 | 80 | 1 | 3.4 | 35.7 | D |
| FIM-43 Redeye | Batı US | 1967 | 30 | 25 | 22 | 25 | 80 | 1 | 4.5 | 34.9 | D |

#### aa_gun (Uçaksavar)

Ağırlıklar: health 0,8, damage 1, accuracy 0,9, rateOfFire 1,2, detection 0,7. Bir adet bir silah ya da araçtır. Keşif ortak ölçektedir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Çekili top | Hafif zırhlı kendinden hareketli | Tank şasili zırhlı sistem | Kullanılmaz |
| damage | 14,5-20 mm | 23-30 mm | 35-57 mm ya da füze destekli | Programlanabilir parçacıklı 35 mm |
| accuracy | Optik nişan | Radar yönlendirmeli | Radar, lazer ve dijital atış kontrol | Ağ bağlantılı, programlanabilir mühimmat |
| rateOfFire | Ağır kalibre, yavaş | Tek ya da ikiz top | Dörtlü ya da çok yüksek hızlı top | Döner namlulu yüksek hız |
| detection | Optik | Yalnız takip radarı | Arama ve takip radarı | Modern ağ ve sensör füzyonu |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | accuracy | rateOfFire | detection | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 2K22 Tunguska | Doğu SU | 1982 | 62 | 65 | 72 | 80 | 70 | 1 | 8 | 70.5 | B |
| Flakpanzer Gepard (35 mm) | Batı DE | 1976 | 60 | 65 | 75 | 62 | 65 | 1 | 3.5 | 65.3 | B |
| ZSU-23-4 Shilka | Doğu SU | 1965 | 48 | 42 | 55 | 85 | 45 | 1 | 2.5 | 57.3 | C |
| M163 VADS (20 mm) | Batı US | 1968 | 40 | 30 | 40 | 85 | 35 | 1 | 1.6 | 48.8 | C |
| ZU-23-2 (23 mm, çekili) | Doğu SU | 1960 | 25 | 40 | 30 | 70 | 15 | 1 | 2.5 | 39.5 | D |
| S-60 (57 mm, çekili) | Doğu SU | 1950 | 28 | 62 | 35 | 22 | 35 | 1 | 6 | 36.3 | D |

#### sam (Hava savunma bataryası)

Ağırlıklar: health 0,8, damage 1,4, accuracy 1,2, detection 1,2, rateOfFire 0,6. Bir adet bir bataryadır. Keşif ortak ölçektedir. `combatValue` menzili içermez; uzun menzilli sistemin üstünlüğü `rangeKm` alanından gelir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Sabit ya da çekili rampalar | Kamyon üstü | Zırhlı paletli araçlar | Kullanılmaz |
| damage | İlk kısa menzilli sistemler | S-75, Kub, Hawk sınıfı | S-300PS, Patriot PAC-2 | Kullanılmaz (en iyi 90-95) |
| accuracy | Komuta güdümü (1950'ler) | Yarı aktif radar güdümü | Füze üzerinden takip | Aktif radar, çarparak imha |
| detection | Ortak ölçek | | | |
| rateOfFire | Tek hedef kanalı, yavaş dolum | İki-üç kanal | Çok kanallı | Kullanılmaz |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | accuracy | detection | rateOfFire | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|
| S-400 Triumf | Doğu RU | 2007 | 55 | 90 | 85 | 88 | 80 | 1.1 | 250 | 90 | S |
| MIM-104 Patriot (PAC-2) | Batı US | 1990 | 50 | 80 | 75 | 80 | 65 | 1 | 160 | 72.5 | A |
| Tor-M2U | Doğu RU | 2012 | 60 | 60 | 70 | 65 | 70 | 1.1 | 15 | 71.1 | B |
| 2K12 Kub | Doğu SU | 1967 | 55 | 48 | 50 | 45 | 30 | 1 | 24 | 46.8 | C |
| MIM-23 Hawk | Batı US | 1960 | 35 | 48 | 48 | 40 | 30 | 1 | 32 | 42.1 | D |
| S-75 Dvina | Doğu SU | 1957 | 30 | 50 | 30 | 35 | 20 | 0.8 | 45 | 28.3 | E |

#### radar (Radar)

Ağırlıklar: health 0,6, detection 1,5, concealment 0,5. Bir adet bir radar istasyonudur. Çarpan her zaman 1'dir (bölüm 3). Keşif ortak ölçektedir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Korumasız tek araç ya da sabit anten | Çok araçlı mobil sistem | Yedekli, sertleştirilmiş tesis | Kullanılmaz |
| detection | Ortak ölçek | | | |
| concealment | Büyük sabit istasyon | Römorklu mobil radar | Hızlı kurulan, düşük yakalanma olasılıklı radar | Pasif sistem (yayın yapmaz) |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | detection | concealment | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|
| 55Zh6M Nebo-M | Doğu RU | 2015 | 50 | 90 | 45 | 1 | 600 | 72.1 | A |
| AN/TPS-77 | Batı US | 1995 | 45 | 75 | 45 | 1 | 450 | 62.3 | B |
| P-18 | Doğu SU | 1971 | 35 | 45 | 40 | 1 | 250 | 41.7 | D |
| P-12 | Doğu SU | 1956 | 30 | 30 | 25 | 1 | 250 | 29 | E |
| AN/FPS-20 | Batı US | 1955 | 35 | 32 | 10 | 1 | 300 | 28.5 | E |

#### fighter (Savaş uçağı)

Ağırlıklar: health 0,7, damage 1,2, speed 0,8, accuracy 1, maneuver 1,2, stealth 1,2, countermeasures 0,9. Bir adet bir uçaktır. Gizlilik ortak ölçektedir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Küçük tek motorlu | F-16 ve MiG-23 sınıfı | Çift motorlu ağır avcı | Zırhlı taarruz uçağı (A-10) |
| damage | Top ve ilk kızılötesi füzeler, küçük bomba yükü | Radar güdümlü füze, orta yük | Hassas güdümlü mühimmat, ağır yük | En geniş modern silah yelpazesi |
| speed | Ses altı (A-10, F-86) | Mach 2 sınıfı | Mach 2,3 ve üstü | MiG-25 ve MiG-31 |
| accuracy | Optik nişangâh | Darbe radarı, yarı aktif füze | Darbe Doppler, aktif radar füzesi | AESA, sensör füzyonu, kask nişangâhı |
| maneuver | Ağır, sınırlı manevra | MiG-21 ve F-4 kuşağı | 4. kuşak (F-16, MiG-29) | İtki vektörlü (Su-35, F-22) |
| countermeasures | Uyarı alıcısı yok | Uyarı alıcısı, fişek ve chaff | Dahili karıştırma paketi | Entegre EW paketi, aldatıcılar |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | speed | accuracy | maneuver | stealth | countermeasures | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| F-35A Lightning II | Batı US | 2016 | 70 | 88 | 52 | 95 | 70 | 95 | 92 | 1 | 1090 | 81.7 | A |
| Su-57 | Doğu RU | 2020 | 72 | 80 | 82 | 80 | 92 | 70 | 80 | 1 | 1500 | 79.8 | A |
| F-16C Blok 50 | Batı US | 1991 | 50 | 70 | 60 | 75 | 82 | 22 | 60 | 1 | 550 | 60.1 | B |
| Su-27S | Doğu SU | 1985 | 65 | 55 | 75 | 60 | 85 | 10 | 45 | 1 | 1300 | 55.1 | C |
| F-4E Phantom II | Batı US | 1967 | 50 | 52 | 58 | 45 | 42 | 8 | 35 | 1 | 680 | 40 | D |
| MiG-21bis | Doğu SU | 1972 | 30 | 35 | 58 | 30 | 52 | 20 | 25 | 1 | 450 | 35.5 | D |
| F-86F Sabre | Batı US | 1952 | 30 | 20 | 15 | 22 | 48 | 18 | 5 | 1 | 460 | 23.2 | E |
| MiG-15bis | Doğu SU | 1950 | 30 | 22 | 15 | 15 | 45 | 20 | 5 | 1 | 350 | 22.4 | E |

#### bomber (Bombardıman uçağı)

Ağırlıklar: health 0,9, damage 1,6, speed 0,5, accuracy 0,9, maneuver 0,5, stealth 1,1, countermeasures 0,8. Bir adet bir uçaktır. Gizlilik ortak ölçektedir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Hafif bombardıman | Orta bombardıman | Ağır stratejik bombardıman | Kullanılmaz |
| damage | Hafif bombardıman yükü (Il-28) | Orta yük (Tu-16) | Ağır yük (Tu-22M3) | En ağır yük (B-52, B-1B) |
| speed | Turboprop ses altı | Jet ses altı (B-52) | Ses üstü (Tu-22M3) | Mach 2 sınıfı (Tu-160) |
| accuracy | Optik ve radar bombalama | Ataletsel seyrüsefer ve radar | Hassas güdümlü mühimmat | Uydu güdümlü mühimmat ve modern radar |
| maneuver | Ağır stratejik | Değişken kanatlı orta | Taktik bombardıman (Su-24, F-111) | Kullanılmaz |
| countermeasures | Yok denecek kadar az | Chaff, fişek, uyarı alıcısı | Güçlü dahili karıştırma | Entegre EW ve gizlilikle birlikte |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | speed | accuracy | maneuver | stealth | countermeasures | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| B-2A Spirit | Batı US | 1997 | 70 | 82 | 40 | 95 | 30 | 95 | 85 | 1 | 5000 | 77.3 | A |
| Tu-160 | Doğu SU | 1987 | 75 | 85 | 85 | 65 | 35 | 15 | 65 | 1 | 6000 | 62 | B |
| Tu-22M3 | Doğu SU | 1983 | 65 | 72 | 75 | 55 | 45 | 12 | 55 | 1 | 2000 | 54 | C |
| B-52H Stratofortress (1960'lar yapılandırması) | Batı US | 1961 | 85 | 85 | 40 | 40 | 20 | 5 | 45 | 1 | 7000 | 50.8 | C |
| Il-28 | Doğu SU | 1950 | 35 | 30 | 35 | 25 | 45 | 10 | 10 | 1 | 1000 | 25.6 | E |

#### helicopter (Taarruz helikopteri)

Ağırlıklar: health 0,8, damage 1,2, speed 0,6, armor 0,7, accuracy 1, maneuver 1, stealth 0,7, countermeasures 0,7. Bir adet bir helikopterdir. Zırh ve gizlilik ortak ölçektedir.

Gemi helikopterleri (v22, 1.7): `damage` torpido, derinlik bombası ve gemisavar füzesini ölçer: yalnız torpido ve derinlik bombası 30, ek olarak hafif gemisavar füzesi (Penguin, Hellfire) 45, yeni kuşak füze ve torpido birlikte 60. `accuracy` sonar ve radar paketidir: dalma sonarı 28-30, yeni sonar ve arama radarı 45-55, çok modlu radar ve sensör füzyonu 65-75. Zırh 5-10 (zırhsız büyük gövde).

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Zırhsız silahlı nakliye | AH-1 sınıfı | AH-64, Mi-28: çarpışmaya dayanıklı, yedekli | Kullanılmaz |
| damage | Roket ve makineli | TOW ya da Shturm ve roket | Hellfire ya da Ataka sınıfı ağır yük | Radar güdümlü yeni kuşak füzeler |
| speed | 1950-60'ların helikopteri | AH-1, UH-1 | Mi-24 | Kullanılmaz |
| armor | Ortak ölçek: 5 zırhsız, 15 dar gövdeli Cobra, 30-40 Apache, Mi-24, Mi-28 | | | |
| accuracy | Elle nişan | Stabilize optik nişangâh | FLIR ve lazer | Milimetre dalga radarı ve modern EO |
| maneuver | İlk kuşak | Mi-24 (ağır) | AH-64, Tiger | Eş eksenli rotor (Ka-50, Ka-52) |
| countermeasures | Yok | Fişek ve uyarı alıcısı | Egzoz soğutucu, füze uyarısı, karıştırıcı | Yönlendirilmiş kızılötesi karşı tedbir |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | speed | armor | accuracy | maneuver | stealth | countermeasures | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| AH-64E Apache Guardian | Batı US | 2011 | 80 | 92 | 60 | 32 | 93 | 75 | 35 | 82 | 1 | 200 | 72 | A |
| Mi-28NM | Doğu RU | 2019 | 75 | 82 | 65 | 40 | 82 | 75 | 22 | 75 | 1 | 200 | 67.2 | B |
| AH-64A Apache | Batı US | 1986 | 70 | 78 | 58 | 30 | 75 | 72 | 20 | 50 | 1 | 180 | 59.9 | B |
| Mi-24V | Doğu SU | 1976 | 60 | 58 | 72 | 35 | 50 | 45 | 12 | 40 | 1 | 160 | 47.3 | C |
| UH-1C Huey (silahlı) | Batı US | 1965 | 25 | 30 | 40 | 5 | 25 | 45 | 15 | 10 | 1 | 150 | 25.5 | E |

#### drone (İHA / SİHA)

Ağırlıklar: health 0,4, damage 0,9, accuracy 1,1, maneuver 0,5, stealth 1, detection 1. Bir adet bir hava aracıdır. Tek kullanımlık mühimmat v21'den beri `loitering_munition` kategorisindedir (1.7). Gizlilik ve keşif ortak ölçektedir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Küçük taktik İHA | Orta irtifa uzun havada kalış (MALE) | Büyük MALE ya da HALE | Jet motorlu SİHA |
| damage | Küçük harp başlığı | Hafif güdümlü mühimmat (TB2) | Hellfire ve güdümlü bomba (MQ-9) | Ağır güdümlü bomba yükü |
| accuracy | Uzaktan elle | EO ve basit güdüm | EO/IR ve lazer işaretleme | Çok sensörlü hassas güdüm |
| maneuver | Hantal | Kullanılmaz | Çevik küçük İHA | Jet SİHA |
| detection | 1960'ların film kamerası | Modern EO/IR | Sentetik açıklıklı radar ve EO | Çok sensörlü HALE (Global Hawk) |

Silahsız keşif İHA'sında `damage: 0`.

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | accuracy | maneuver | stealth | detection | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| MQ-9A Reaper | Batı US | 2007 | 50 | 65 | 85 | 25 | 22 | 82 | 1 | 1850 | 58.9 | B |
| Bayraktar TB2 | Batı TR | 2014 | 35 | 45 | 82 | 30 | 35 | 72 | 1 | 150 | 54.4 | C |
| Orlan-10 | Doğu RU | 2013 | 22 | 0 | 40 | 30 | 50 | 65 | 1 | 120 | 37.3 | D |
| AQM-34 Firebee (keşif) | Batı US | 1964 | 25 | 0 | 30 | 35 | 30 | 35 | 1 | 600 | 25.6 | E |

#### warship (Savaş gemisi)

Ağırlıklar: health 1,2, damage 1,2, armor 1, speed 0,5, accuracy 1, detection 1, countermeasures 0,8. Bir adet bir gemidir. Zırh ve keşif ortak ölçektedir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Korvet | Fırkateyn | Muhrip ve kruvazör | Zırhlı savaş gemisi |
| damage | 1940-50'lerin top donanımı | 1970'lerin fırkateyni: füze ve denizaltı savunma | Aegis sınıfı muhrip | Kullanılmaz (en iyi 88-92) |
| armor | Ortak ölçek: 15-25 zırhsız fırkateyn, 25-35 modern muhrip, 55-60 zırhlı kruvazör, 85 Iowa | | | |
| speed | 18 knot | 28 knot | 32-33 knot | 35 knot üstü |
| accuracy | Optik ya da ilk radar atış kontrol | 1970'lerin sistemi | Aegis ve eşdeğerleri | Kullanılmaz |
| countermeasures | Asgari | Chaff atıcı ve ESM | Gelişmiş ESM ve karıştırma, aldatıcı, yakın savunma | Kullanılmaz |

Uçak gemileri v21'den beri `carrier` kategorisindedir (1.7).

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | armor | speed | accuracy | detection | countermeasures | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Arleigh Burke sınıfı muhrip (Flight I) | Batı US | 1991 | 62 | 80 | 30 | 75 | 85 | 85 | 72 | 1 | 120 | 69.5 | B |
| Type 052D muhrip | Doğu CN | 2014 | 62 | 82 | 25 | 72 | 82 | 82 | 70 | 1 | 200 | 67.7 | B |
| Sverdlov sınıfı kruvazör | Doğu SU | 1952 | 70 | 45 | 60 | 68 | 32 | 30 | 10 | 1 | 30 | 45.1 | C |
| Krivak I sınıfı fırkateyn | Doğu SU | 1970 | 40 | 50 | 15 | 70 | 50 | 50 | 40 | 1 | 15 | 43.3 | D |
| Gearing sınıfı muhrip | Batı US | 1945 | 40 | 30 | 15 | 70 | 30 | 30 | 10 | 1 | 15 | 30.1 | D |

#### missile_ship (Füze gemisi)

Ağırlıklar: health 1, damage 1,5, armor 0,7, speed 0,6, accuracy 1,1, detection 1, countermeasures 0,8. Bir adet bir gemidir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Füze botu | Füze korveti | Füze kruvazörü | Nükleer füze kruvazörü |
| damage | İki füzeli bot | Dört-altı füzeli bot ya da korvet | 8-16 ağır füzeli korvet ya da kruvazör | 20 ve üstü ağır füze |
| armor | Ortak ölçek: 5-10 bot ve korvet, 25-45 kruvazör | | | |
| speed | 18-20 knot | 30 knot | 35 knot | 40 knot üstü |
| accuracy | 1960'ların füzesi | 1970'lerin sea-skimming füzesi | Modern füze ve hedefleme | Ağ destekli en yeni füze |
| countermeasures | Asgari | Chaff ve ESM | Yakın savunma ve karıştırma | Kullanılmaz |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | armor | speed | accuracy | detection | countermeasures | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Kirov sınıfı nükleer füze kruvazörü | Doğu SU | 1980 | 92 | 92 | 40 | 70 | 70 | 72 | 65 | 1 | 500 | 74.8 | A |
| Buyan-M sınıfı korvet | Doğu RU | 2013 | 30 | 72 | 10 | 60 | 85 | 45 | 45 | 1 | 300 | 53.1 | C |
| Kılıç sınıfı hücumbot | Batı TR | 1998 | 25 | 50 | 8 | 80 | 65 | 40 | 40 | 1 | 120 | 44.3 | C |
| Sa'ar 4 (Reshef) sınıfı füze botu | Batı IL | 1973 | 20 | 45 | 8 | 80 | 55 | 35 | 40 | 1 | 40 | 40.1 | D |
| Osa I sınıfı füze botu | Doğu SU | 1960 | 15 | 38 | 5 | 88 | 28 | 22 | 10 | 1 | 40 | 28.2 | E |
| Komar sınıfı füze botu | Doğu SU | 1960 | 10 | 22 | 5 | 85 | 25 | 15 | 5 | 1 | 40 | 21.5 | E |

#### submarine (Denizaltı)

Ağırlıklar: health 0,9, damage 1,4, speed 0,4, accuracy 1, stealth 1,4. Bir adet bir teknedir. Gizlilik ortak ölçektedir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Küçük kıyı dizel teknesi | Okyanus dizel teknesi | Çift gövdeli nükleer tekne | Kullanılmaz |
| damage | Düz giden torpido | Güdümlü torpido | Modern ağır torpido ve gemisavar füze | Ağır seyir füzesi salvosu (Oscar II, Yasen) |
| speed | Dizel batık hız | Kullanılmaz | Nükleer tekne | En hızlı nükleer tekneler (Alfa) |
| accuracy | 1950'lerin sonarı | 1970'lerin sonarı | Modern sonar ve atış kontrol | En yeni sonar ve sistem entegrasyonu |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | speed | accuracy | stealth | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Yasen sınıfı (Proje 885) | Doğu RU | 2014 | 80 | 92 | 75 | 88 | 88 | 1 | 300 | 86.7 | S |
| Virginia sınıfı (Blok I) | Batı US | 2004 | 70 | 85 | 72 | 92 | 95 | 1 | 50 | 85.5 | S |
| Los Angeles sınıfı (Flight I) | Batı US | 1976 | 60 | 75 | 65 | 75 | 75 | 1 | 40 | 71.6 | B |
| Kilo sınıfı (Proje 877) | Doğu SU | 1982 | 45 | 55 | 35 | 65 | 77 | 1 | 20 | 59.7 | B |
| Type 209 | Batı DE | 1971 | 35 | 55 | 35 | 55 | 70 | 1 | 25 | 54 | C |
| Whiskey sınıfı (Proje 613) | Doğu SU | 1951 | 30 | 25 | 25 | 25 | 35 | 1 | 10 | 28.6 | E |

#### hq (Karargâh / komuta)

Ağırlıklar: health 0,6, defense 0,8, concealment 1, command 1,5. Bir adet bir komuta yeridir. Kayıt kademe ve dönem taşır.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Çadır ve yumuşak araçlar | Zırhlı komuta araçları | Yedekli, zırhlı ve dağınık komuta yeri | Kullanılmaz |
| defense | Asgari muhafız | Organik güvenlik takımı, NBC | Zırhlı koruma ve organik hava savunma | Kullanılmaz |
| concealment | Büyük, sabit ve gürültülü komuta yeri | Kamuflajlı mobil komuta yeri | Dağınık, düşük yayınlı | Yayınını yöneten, sık yer değiştiren ağ |
| command | Telsiz, telefon, kâğıt harita | Kriptolu telsiz, ilk otomasyon | Dijital muharebe yönetimi, dost kuvvet takibi | Kullanılmaz (en iyi 90-95: istihbarat füzyonlu ağ komutası) |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | defense | concealment | command | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|
| ABD tugay taktik harekât merkezi (FBCB2/BFT, 2000'ler) | Batı US | 2003 | 55 | 60 | 40 | 80 | 1 | 40 | 61.8 | B |
| Rus tugay komuta unsuru (ESU TZ, 2010'lar) | Doğu RU | 2015 | 55 | 55 | 45 | 65 | 1 | 40 | 56.3 | C |
| Sovyet tümen komuta yeri (BMP-1KSh, 1980'ler) | Doğu SU | 1980 | 50 | 50 | 35 | 52 | 1 | 50 | 46.9 | C |
| ABD tugay taktik harekât merkezi (M577, 1960'lar) | Batı US | 1962 | 45 | 40 | 30 | 45 | 1 | 30 | 40.1 | D |
| Sovyet tümen komuta yeri (1950'ler) | Doğu SU | 1950 | 30 | 35 | 30 | 28 | 1 | 50 | 30.3 | D |

#### logistics (İkmal / lojistik birliği)

Ağırlıklar: health 0,6, concealment 0,8, capacity 1,5. Bir adet bir ikmal birliğidir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Korumasız hafif kamyon kolu | Ağır kamyon, refakat | Zırhlı kabinli ve MRAP korumalı lojistik araçları | Kullanılmaz |
| concealment | Uzun kamyon kolu | Dağınık ikmal | Küçük ve dağınık, gizlenmiş ikmal noktaları | Kullanılmaz |
| capacity | Hafif kamyon (1950'ler) | 1980'lerin standart kamyon filosu | Paletli yük sistemleri (HEMTT, PLS) | Kullanılmaz (en iyi 88-92: otomatik takip, modüler yük) |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | concealment | capacity | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|
| ABD tugay destek taburu (2020'ler) | Batı US | 2020 | 50 | 45 | 88 | 1 | 50 | 68.3 | B |
| ABD tümen destek taburu (HEMTT/PLS, 1990'lar) | Batı US | 1993 | 35 | 30 | 75 | 1 | 50 | 54.3 | C |
| Rus maddi-teknik destek tugayı (2010'lar) | Doğu RU | 2010 | 30 | 35 | 65 | 1 | 60 | 49.5 | C |
| Sovyet maddi destek taburu (Ural/KamAZ, 1980'ler) | Doğu SU | 1980 | 25 | 32 | 52 | 1 | 40 | 40.9 | D |
| ABD ikmal ve ulaştırma bölüğü (M35/M54, 1960'lar) | Batı US | 1962 | 22 | 30 | 40 | 1 | 30 | 33.5 | D |
| Sovyet tümen ikmal taburu (ZIL-151/GAZ-51, 1950'ler) | Doğu SU | 1950 | 20 | 30 | 28 | 1 | 30 | 26.9 | E |

#### ew (Elektronik harp)

Ağırlıklar: health 0,6, concealment 0,8, jamming 1,5. Bir adet bir sistemdir (kompleks). Karıştırma ortak ölçektedir.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Tek yumuşak araç | Çok araçlı kompleks | Zırhlı araç | Kullanılmaz |
| concealment | Büyük ve sürekli yayın yapan | Mobil, kısa süreli yayın | Küçük ya da İHA tabanlı | Kullanılmaz |
| jamming | Ortak ölçek | | | |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | concealment | jamming | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|
| 1RL257 Krasukha-4 | Doğu RU | 2014 | 50 | 30 | 88 | 1 | 250 | 64.1 | B |
| KORAL | Batı TR | 2016 | 45 | 35 | 80 | 1 | 150 | 60.3 | B |
| R-330Zh Zhitel | Doğu RU | 2008 | 40 | 35 | 70 | 1 | 30 | 54.1 | C |
| AN/MLQ-34 TACJAM | Batı US | 1985 | 45 | 30 | 55 | 1 | 80 | 46 | C |
| SPN-30 radar karıştırıcı | Doğu SU | 1975 | 30 | 25 | 45 | 1 | 80 | 36.4 | D |

#### loitering_munition (Kamikaze İHA)

Ağırlıklar: health 0,5, damage 1,5, speed 0,6, accuracy 1,2, stealth 1, countermeasures 0,8. Bir adet bir mühimmattır ve saldırıdan sonra harcanır (`kamikaze` atış biçimi). Gizlilik ortak ölçektedir (2.2). Kapsam: tek kullanımlık her hava mühimmatı; radar avcısı gezinen mühimmatlar (Harpy, Harop, ASN-301), tanksavar ve parçacıklı taktik mühimmatlar (Lancet, Switchblade, Warmate, Kargu), uzun menzilli tek yönlü saldırı İHA'ları (Shahed, Liutyi) ve FPV kamikaze İHA'ları. Seyir füzeleri ve havadan atılan güdümlü mühimmatlar kapsam dışıdır.

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Orta boy gövde (Harpy, ASN-301); tüpten atılan mini mühimmat ve FPV 5-10 | Kullanılmaz (en dayanıklı büyük gövde 30-35) | Kullanılmaz | Kullanılmaz |
| damage | Anti-personel küçük harp başlığı | Tanksavar harp başlığı (Lancet-3, Switchblade 600) | Ağır harp başlığı, sabit hedefe yıkıcı (Shahed-136, Harop) | Kullanılmaz (en iyi 80-85) |
| speed | Yavaş pistonlu uzun menzilli gövde (Shahed-136, Harpy) | Elektrikli taktik mühimmat (Lancet, Switchblade) | Çevik FPV, hızlı dalış | Jet motorlu gövde (Shahed-238 80-85) |
| accuracy | Yalnız önceden programlı rota | Uydu ve ataletsel seyrüsefer ya da yalnız radar yayınına bakan arayıcı | Canlı kamera ve operatörle EO/IR son evre güdümü; üreticinin iddia ettiği ama gösterilmemiş otomatik hedef tanıma 70-75 (gerekçede "iddia") | Gösterilmiş otomatik hedef tanıma ve makine görüşüyle son evre (en iyi 85-90) |
| stealth | Jet motorlu büyük gövde | Orta boy pistonlu gövde | Çok küçük mühimmat ve FPV | Kullanılmaz |
| countermeasures | Açık ticari telsiz bağlantısı, uydu sinyaline bağımlı | Şifreli ya da frekans atlamalı veri bağı, ataletsel yedek, çok kanallı uydu anteni; pasif radar arayıcısı 50-60 (yayını kesilen radarı kaybeder: Harpy, ASN-301, Harop) | Bağlantı kesilince görüntüyle otonom bitirme (gösterilmiş) | Fiber optik kablo ya da tam otonom güdüm (en iyi 90-95) |

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | damage | speed | accuracy | stealth | countermeasures | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Fiber optik FPV kamikaze İHA (Rus yapımı) | Doğu RU | 2024 | 5 | 40 | 65 | 65 | 75 | 92 | 1 | 20 | 58.6 | B |
| Switchblade 600 | Batı US | 2022 | 20 | 58 | 50 | 78 | 60 | 50 | 1 | 40 | 57.3 | C |
| IAI Harop | Batı IL | 2009 | 30 | 70 | 30 | 75 | 45 | 60 | 1 | 200 | 57.3 | C |
| ZALA Lancet-3 | Doğu RU | 2020 | 15 | 55 | 50 | 75 | 65 | 40 | 1 | 40 | 54.8 | C |
| Shahed-136 (Geran-2) | Doğu IR | 2021 | 30 | 75 | 25 | 50 | 45 | 50 | 1 | 2000 | 51.3 | C |
| FPV kamikaze İHA (Ukrayna yapımı) | Batı UA | 2023 | 5 | 40 | 75 | 62 | 75 | 20 | 1 | 15 | 48.7 | C |

Sınıflandırma: drone'dan taşınan kayıtlar `loitering-munition-` önekiyle yeniden açılır, eski kimlik `rationale` alanına yazılır (1.7). Çarpan her zaman 1, menzil tek yön menzildir (bölüm 3 ve 4).

#### carrier (Uçak gemisi)

Ağırlıklar: health 1,3, armor 0,8, damage 1,4, detection 1,2, countermeasures 0,9, speed 0,4, command 1. Bir adet bir gemidir; kayıt gemiyi ve tipik hava grubunu birlikte tanımlar, hava grubu uçak gibi saldırır (`carrier` atış biçimi). Zırh ve keşif ortak ölçektedir (2.2). Kapsam: uçak gemileri, hafif uçak gemileri, helikopter gemileri ve sabit kanatlı vurucu grup taşıyan amfibi hücum gemileri (sınır kuralı 1.7).

| Alan | 25 | 50 | 75 | 100 |
|---|---|---|---|---|
| health | Kullanılmaz (en küçük gemi 40-45: ticari gövdeden dönüştürülen Shahid Bagheri, Chakri Naruebet) | Hafif uçak gemisi (Invincible, Garibaldi) | Orta ve büyük konvansiyonel uçak gemisi (Clemenceau, Kuznetsov) | Nükleer süper uçak gemisi (en iyi 95-96) |
| armor | Ortak ölçek: 10 ticari gövde, 15-25 zırhsız hafif gemi, 30-50 zırhlı hangar güvertesi, 55-60 zırhlı uçuş güvertesi (2.2) | | | |
| damage | Yalnız denizaltı savunma helikopterleri | Küçük STOVL grubu ya da 1950'lerin jet kanadı | 1970-80'lerin tam mancınıklı kanadı | Kullanılmaz (en iyi 90-95: hassas güdümlü mühimmatlı yeni kuşak kanat) |
| detection | Ortak ölçek: 1950'lerin radarı 30-35; sabit kanatlı erken uyarı uçağı 5-15 ekler (2.2) | | | |
| countermeasures | Asgari | Chaff, ESM, yakın savunma topu | Gelişmiş ESM ve karıştırma, kendi kısa menzilli füzeleri | Kullanılmaz (en iyi 75-80) |
| speed | 18 knot | 28 knot | 32-33 knot | 35 knot üstü (bantlar arası doğrusal okunur: 22 knot 35, 27 knot 48, 30 knot 62) |
| command | Helikopter grubu ya da on uçaktan küçük grup | 20-30 uçaklık orta grup, kayakla kalkış | 60-70 uçaklık mancınıklı kanat | Kullanılmaz (en iyi 90-95: yüksek sortili elektromanyetik mancınıklı gemi) |

Helikopter gemisi ilkesi: helikopter gemisi (Moskva, Hyūga, Izumo) ortak ölçekli `detection` ve `countermeasures` alanlarında geminin gerçek radar ve savunma puanını alır; bu alanlar helikopter gemisi diye düşürülmez (2.2). Bu yüzden modern bir helikopter gemisinin değeri (`combatValue`) eski sabit kanatlı gemilerin ve aynı dönemin küçük amfibi hücum gemilerinin üstüne çıkabilir. Motor hava grubunun saldırısında yalnız `damage` ve `command` alanlarını kullanır, savaş sonucu bozulmaz. Değer ve klasman bu alt sınıfta hava gücünü göstermez: kaydın `desc` alanı değerin sensör ve savunmadan geldiğini yazar, `rationale` bu ilkeyi anar (denetim v21 V-3).

`damage` hava grubunun vurucu gücüdür. Geminin kendi ağır gemisavar füzeleri (Kiev'de Bazalt, Kuznetsov'da Granit) zayıf hava grubunu tamamlıyorsa `damage` alanına en fazla 10 puan eklenir ve gerekçede yazılır. Kendi kısa menzilli hava savunma füzesi ve yakın savunma topu `countermeasures` alanına yansır. Uzun ömürlü sınıfta puan, adda belirtilmedikçe sınıfın en yaygın hava grubu düzenine göre verilir (1.5).

Çapa kayıtlar:

| Kayıt | Blok | Yıl | health | armor | damage | detection | countermeasures | speed | command | Çarpan | Menzil km | combatValue | Klasman |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Nimitz sınıfı nükleer uçak gemisi | Batı US | 1975 | 95 | 55 | 85 | 78 | 65 | 78 | 88 | 1 | 900 | 79.7 | A |
| Fujian uçak gemisi (Type 003) | Doğu CN | 2025 | 92 | 55 | 82 | 85 | 70 | 62 | 76 | 1 | 1200 | 77.7 | A |
| Admiral Kuznetsov uçak gemisi | Doğu SU | 1991 | 82 | 45 | 55 | 60 | 50 | 68 | 45 | 1 | 850 | 58.4 | B |
| Essex sınıfı uçak gemisi (SCB-27 modernizasyonu) | Batı US | 1950 | 75 | 35 | 45 | 32 | 10 | 70 | 50 | 1 | 600 | 44.8 | C |
| Invincible sınıfı uçak gemisi | Batı GB | 1980 | 55 | 20 | 40 | 55 | 45 | 62 | 30 | 1 | 750 | 43.5 | D |
| Moskva sınıfı helikopter kruvazörü (Proje 1123) | Doğu SU | 1967 | 58 | 25 | 22 | 48 | 25 | 60 | 28 | 1 | 200 | 36.9 | D |

Sınıflandırma: warship'ten taşınan kayıtlar `carrier-` önekiyle yeniden açılır, eski kimlik `rationale` alanına yazılır (1.7).

Hava grubu alanları (v22). Uygulamada Kriz Masası gemi satırına hangi hava aracından kaç tane taşındığını yazabilir; o zaman motor soyut hava grubu yerine bu hava araçlarını kendi kayıtlarıyla uçurur. Katalog bunun için her `carrier` kaydında üç alan taşır:

- `airWingMax`: gemiye aynı anda konuşlanabilen en çok hava aracı, sabit kanat ve helikopter birlikte; 0-200 tam sayı. Kural: her kaynak bir sayı verir (açıklanan azami ya da kaynağın tablosundaki en büyük gerçek hava grubu); `airWingMax` bu sayıların ikinci büyüğüdür, yani en az iki kaynağın ulaştığı en yüksek değer. Tek kaynağın iddiası tek başına tavan olmaz. Yalnız bir kaynak sayı veriyorsa o sayı alınır ve gerekçede "tek kaynak" yazılır. Jet kanadıyla puanlanan kayıtta 1950 öncesi pervaneli dönemin tasarım rakamı alınmaz (Midway 137, Essex 100).
- `suggestedWing`: dönemin tipik hava grubu, `[{ "catalogId": "<kayıt kimliği>", "count": <adet> }]`. Yalnız katalogda bulunan `fighter`, `helicopter` ve `drone` kayıtları girer; kamikaze İHA (tek kullanımlık, gemiye dönmez) ve `bomber` (gemiden kalkmaz) girmez. Bileşim bir kaynağın gerçek hava grubu tablosundan alınır, yılı gerekçede yazılır; katalogda karşılığı olmayan tipler (erken uyarı, nakliye, tanker, elektronik harp uçağı) atlanır ve gerekçede anılır. Katalogda gemi modeli olmayan tip için en yakın kayıt vekil olur ve yazılır (F-4J için F-4E, SH-60K için MH-60R). Hava aracının hizmet dönemi geminin hizmet dönemiyle örtüşür. Toplam adet `airWingMax` değerini aşmaz. Resmî bileşim açıklanmamış gemide öneri oyun önerisidir ve gerekçe bunu açıkça yazar.
- `wingRationale`: en fazla 300 karakter. Her kaynağın verdiği azami sayı, seçilen değer, önerilen bileşimin kaynağı ve yılı, vekiller ve atlanan tipler. Hava grubu kaynakları `sources` listesine eklenir.

Önerilen hava grubu kaydın puanlarını değiştirmez: `damage`, `command` ve menzil hava grubu tanımlanmamış gemide motorun kullandığı soyut hava grubudur. Öneri kaydın puanladığı yapılandırmadan farklı bir yılın düzeni olabilir (Hermes 1959 puanı, 1982 Falkland önerisi); gerekçe bunu yazar.

## 3. Çarpan kuralı

Katalog kaydı bir adedin tanımıdır, çarpan varsayılan olarak 1'dir. Çarpan yalnız kategori içinde bir adedin büyüklüğü ya da sayısal etkisi belirgin farklıysa 0,6-2 aralığında değişir. Gerekçesi `rationale` alanına yazılır. Puanlarla çift sayım yapılmaz: çarpanın ölçtüğü şey (salvo büyüklüğü, hazır füze sayısı) puan alanına ikinci kez yansıtılmaz.

| Kategori | Kural |
|---|---|
| rocket_artillery | `damage` tek roketin öldürücülüğüdür, salvo çarpandadır. Tek füzeli taktik balistik füze rampası (Scud-B, Tochka-U, Luna-M, Lance) 0,8; iki füzeli rampa (Iskander-M) 1,0; hafif salvo (12 ve altı 107 mm roket, 6 güdümlü ağır roket taşıyan HIMARS, 4 ağır roketli rampa) 0,8; orta salvo (BM-21 sınıfı 30-40 roket) 1,0; ağır salvo (12-16 ağır roket: M270, BM-27, BM-30, TOS-1A, PHL-03) 1,2. |
| sam | Bataryadaki atışa hazır füze sayısı: 8 ve altı 0,8 (S-75); 9-31 1,0 (Hawk, Kub, Patriot PAC-2); 32-63 1,1 (S-400 ateş birimi, Tor bataryası); 64 ve üstü 1,2 (Iron Dome, NASAMS). Herkese açık tipik batarya düzeni esas alınır. |
| drone | 1. Tek kullanımlık mühimmat v21'de `loitering_munition` kategorisine taşındı; eski 0,7 kuralı kalktı. |
| loitering_munition | Her zaman 1. Motor mühimmatı saldırıdan sonra harcar (`kamikaze` atış biçimi); harcamayı dengeleyecek çarpan gerekmez. Harp başlığı büyüklüğü `damage` alanındadır. |
| carrier | 1. Hava grubunun büyüklüğü `command` alanındadır, çarpana ikinci kez yansıtılmaz. |
| radar | Her zaman 1. Motor radarın çarpanını keşif puanıyla çarpar (en fazla 200); 1'den büyük çarpan gizliliği anlamsız kılar. |
| infantry, militia, special_forces, hq, logistics, ew | Her zaman 1. Kademe farkı (tabur, tugay, tümen) puana ve menzile yansır. |
| Diğerleri | 1. Tek istisna kategori içinde açıkça çok farklı büyüklükte birim olması; bu durumda 0,6-2 arası ve gerekçeli. |

## 4. Menzil kuralı

`rangeKm`, herkese açık yaklaşık azami etkili menzildir. Uçaklarda muharebe yarıçapıdır (feribot menzili değil). Kaynak bulunamazsa kategori varsayılanı yazılır ve `rationale` içinde "varsayılan menzil" diye belirtilir. Kategori varsayılanından iki kattan fazla farklı değerler kaynakla desteklenir.

| Kategori | Varsayılan | Neye göre | Tavan |
|---|---|---|---|
| infantry, militia | 1 | Değiştirilmez | 1 |
| special_forces | 1,5 | Değiştirilmez | 1,5 |
| machine_gun | 1,8 | Etkili menzil: hafif makineli 0,8-1, genel amaçlı 1-1,2, ağır makineli 1,8-2 | 2,5 |
| atgm | 4 | Füzenin azami menzili | 10 (görüş hattı dışı sistemler ayrıca not edilir) |
| tank | 3 | Ana topun etkili menzili; namludan atılan füze varsa onun menzili | 6 |
| ifv | 2 | Ana silahın etkili menzili; entegre ATGM varsa onun menzili | 6 |
| artillery | 30 | Yaygın dağıtılan standart mühimmatla azami menzil (menzil artırıcı mermi standartsa o) | 70 |
| mortar | 7 | Standart mühimmatla azami menzil | 20 |
| rocket_artillery | 45 | Standart roket ya da füzenin azami menzili | 500 |
| manpads | 5 | Azami etkili menzil | 8 |
| aa_gun | 4 | Etkili eğik menzil; füzeli melezde füze menzili | 10 |
| sam | 60 | Standart füzenin azami angajman menzili | 400 |
| radar | 200 | Savaş uçağı boyutlu hedefe azami tespit menzili | 600 |
| fighter | 500 | Muharebe yarıçapı | 2000 |
| bomber | 1500 | Muharebe yarıçapı | 8000 |
| helicopter | 80 | Muharebe yarıçapı | 300 |
| drone | 150 | Operasyon yarıçapı ya da veri bağı menzili | 3000 |
| loitering_munition | 100 | Tek yön menzil (fırlatma noktasından hedefe). Harita ölçeği için tavan: daha uzun gerçek menzil (Shahed-136, Liutyi) tavana çekilir | 2000 |
| warship | 25 | Ana top ya da gemisavar füze menzili, hangisi büyükse | 200 |
| missile_ship | 150 | Gemisavar füze menzili | 500 |
| submarine | 40 | Ağır torpido menzili; gemisavar ya da seyir füzesi taşıyorsa gemisavar menzili | 500 |
| hq | 50 | Komuta alanı: tabur 15, tugay 30-40, tümen 50, kolordu ve ordu 100 | 150 |
| logistics | 30 | İkmal alanı: tabur 20-30, tugay 40-60, tümen 50 | 100 |
| ew | 80 | Herkese açık karıştırma menzili | 300 |
| carrier | 600 | Hava grubunun muharebe yarıçapı: ana vurucu uçağın katalogdaki yarıçapı (A-6 1000, F-14A 925, F/A-18 720-740, Rafale 1100, J-15 1000, Sea Harrier 750, AV-8B 550; kaydı olmayan gemi uçağında en yakın kayıt vekildir ve gerekçede yazılır: Fujian'da J-35 için J-35A); helikopter gemisinde helikopter yarıçapı (yaklaşık 200), silahlı İHA gemisinde İHA'nın menzili | 1200 |

Kara taarruz seyir füzelerinin 1000 km'yi aşan menzili (Tomahawk, Kalibr) oyun bölgesi ölçeğini bozar; gemi ve denizaltıda menzil gemisavar silahından alınır, kara taarruz yeteneği `desc` içinde anılır. Tavanı aşan gerçek değerler tavana çekilir ve `rationale` içinde belirtilir.

## 5. Veri biçimi

Her kategori ayrı dosyaya yazılır: `docs/katalog/arastirma/<kategori>.json`. Dosya adı `UNIT_CATEGORIES` anahtarıdır (alt çizgi korunur: `rocket_artillery.json`). Kategori tanımı yalnız `shared/units.js` içinden okunur (v21'de `loitering_munition` ve `carrier` oraya eklendi, araştırma sırasında kullanılan geçici tablo birleştirmede silindi). Her kategori bitince dosya kaydedilir; iş yarıda kalırsa kaybolmasın diye kayıtlar topluca değil, araştırıldıkça eklenir. Dosya UTF-8, kök bir dizidir.

```json
[
  {
    "id": "tank-t-55",
    "name": "T-55",
    "nameEn": "T-55",
    "category": "tank",
    "bloc": "east",
    "origin": "SU",
    "serviceFrom": 1958,
    "serviceTo": null,
    "scores": { "health": 40, "damage": 30, "armor": 25, "speed": 48, "accuracy": 25, "defense": 25 },
    "multiplier": 1,
    "rangeKm": 1.5,
    "desc": "Sovyetlerin en çok üretilen savaş sonrası tankı; Varşova Paktı ve Orta Doğu ordularının 1960-70'lerdeki bel kemiği.",
    "descEn": "The most widely produced Soviet post-war tank and the backbone of Warsaw Pact and Middle Eastern armies in the 1960s-70s.",
    "sources": ["https://...", "https://..."],
    "rationale": "1950'lerin temel tankı; tank ölçeğinin alt çapası. Optik nişangâh, çelik zırh."
  }
]
```

| Alan | Kural |
|---|---|
| `id` | `<kategori>-<kısa-ad>`, yalnız `a-z0-9-`. Kategori önekindeki alt çizgi tireye çevrilir (`special-forces-delta-2010`, `rocket-artillery-bm-21`). Bütün katalogda tekildir. Bu, katalog şablonunun anahtarıdır; uygulama birlik türü eklerken kendi kimliğini üretir. |
| `name` | Türkçe görünen ad, en fazla 120 karakter. Ekipmanda yaygın resmî ad (Latin harfleriyle: "9K32 Strela-2", "T-72B3"). Birim tipinde Türkçe tanım ve dönem parantezi. |
| `nameEn` | Her zaman yazılır. Aynıysa aynısı; NATO kod adı varsa parantez içinde ("9K32 Strela-2 (SA-7 Grail)"). |
| `category` | `UNIT_CATEGORIES` anahtarı. |
| `bloc` | `"west"` ya da `"east"` (1.3). |
| `origin` | ISO 3166-1 alpha-2, büyük harf; `SU`, `CS`, `DD`, `YU` eski kodları geçerli. |
| `serviceFrom` | Hizmete giriş yılı (varyantta varyantın yılı). 1930-2026. |
| `serviceTo` | 2026'da herhangi bir ülkede aktif hizmetteyse `null`; değilse bilinen son aktif hizmet yılı (yaklaşık). |
| `scores` | Kategorinin `attrs` listesindeki alanların hepsi, eksiksiz ve fazlasız; 0-100 tam sayı. |
| `multiplier` | Bölüm 3; 0,1-5 sınırında, pratikte 0,6-2. |
| `rangeKm` | Bölüm 4; 0-20000, en fazla iki ondalık. |
| `desc`, `descEn` | 1-2 cümle, her biri en fazla 220 karakter. Rol, dönem, öne çıktığı çatışma ya da kullanıcılar. Teknik sayı yok (zırh, delme, motor gücü, harp başlığı ağırlığı, hız değeri ya da Mach sınıfı, kalibre, ağırlık sınıfı); yerine sözcük yazılır (ses üstü, ağır havan, ikiz toplu, orta kamyon). Kalibre ve resmî sınıf adı `name` içinde künye olarak kalabilir ("ZU-23-2 (23 mm, çekili)"). İngilizce tanımda "round" sözcüğü yok (arayüz adlandırma kuralı; "shell", "360-degree"). Övgü sıfatı ve pazarlama dili yok. |
| `sources` | En az 1, tercihen 2 adres; `https://` ile başlar. Yalnız araştırma dosyasında kalır. |
| `rationale` | En fazla 300 karakter. Hangi çapalar arasında durduğu, önem ölçütü, tahmini alanlar, menzil ve çarpan gerekçesi. |
| `variantOf` | İsteğe bağlı: taban kaydın `id` değeri. |
| `airWingMax`, `suggestedWing`, `wingRationale` | Yalnız `carrier` kaydında ve orada zorunlu (2.5 carrier, hava grubu alanları). Başka kategoride bulunmaz. |

Kaynak önceliği: üretici ya da ordunun resmî sayfası, ABD Ordusu TRADOC ODIN (OE Data Integration Network) kayıtları, CSIS Missile Threat, FAS, Army Recognition, Military Today, Global Security, Oryx (çatışma kullanımı), Vikipedi (tek başına yeterli değil, ikinci bir kaynakla). İnternetten dosya indirilmez; yalnız sayfa okunur.

Doğrulama (her dosya için, birleştirmeden önce):

1. JSON geçerli, kök dizi.
2. `id` biçimi ve tekilliği, önekin `category` ile uyumu.
3. `scores` anahtarları kategorinin `attrs` listesiyle birebir aynı; değerler 0-100 tam sayı.
4. `multiplier` ve `rangeKm` sınırlar içinde; radar, piyade ailesi ve kamikaze İHA'da çarpan 1.
5. `serviceTo` boş değilse `serviceFrom` değerinden küçük değil.
6. `desc` ve `descEn` dolu, sınır içinde; em dash ve kıvrık tırnak yok; teknik sayı (Mach, mm, inç, ton) ve İngilizcede "round" yok (`betikler/load.mjs`).
7. `sources` en az bir `https://` adresi.
8. Çapa sistemler dosyada var ve puanları `capalar.json` değerinden en fazla 5 sapıyor.
9. Uçak gemisi hava grubu (v22): `airWingMax` 0-200 tam sayı; `suggestedWing` ögeleri yalnız `catalogId` ve `count` taşır, adet 1-200 tam sayı, kimlik tekrar etmez, kimlik katalogda `fighter`, `helicopter` ya da `drone` kaydıdır, hava aracının hizmet dönemi geminin dönemiyle örtüşür, toplam `airWingMax` değerini aşmaz; `wingRationale` dolu ve en fazla 300 karakter. Kimlik araması kalibrasyon eklemelerinden sonra `build.mjs` içinde yapılır (`validate(all, { wingRefs: true })`).

## 6. Sıralama ve klasman

Kategori içindeki sıralama `combatValue` azalan sırayla yapılır (`shared/units.js`: alanların kategori ağırlıklı ortalaması x çarpan, bir ondalık). Eşitlikte `serviceFrom` yeni olan önce gelir; o da eşitse `name` Türkçe alfabeye göre.

Klasman, `combatValue` değerinden türetilen harftir. Çarpan dahil olduğu için 100'ü geçen değer mümkündür ve S sayılır.

| Klasman | combatValue | Anlam |
|---|---|---|
| S | 85 ve üstü | Çağın zirvesi |
| A | 72-84,9 | Birinci sınıf |
| B | 58-71,9 | Güçlü, olgun |
| C | 44-57,9 | Orta |
| D | 30-43,9 | Eski ya da temel |
| E | 30'un altı | Hafif ya da eskimiş |

Ortak ölçekli alanlar (zırh, gizlilik, keşif) bazı kategorilerin tavanını aşağı çeker: modern savaş gemisi ve taarruz helikopteri A'da kalabilir, S'ye çıkmayabilir. Klasman kategori içinde okunur; farklı kategorilerin harfleri birbirine eşit güç anlamına gelmez.

## 7. Araştırma akışı

1. Kategorinin çapa tablosunu ve ölçeğini oku; çapa sistemleri dosyaya ilk kayıtlar olarak al.
2. Batı ve Doğu için her onyılın adaylarını çıkar (1.1 ölçütleri), sonra varyant kuralını uygula (1.5).
3. Her kaydı en yakın iki çapaya göre puanla; ortak ölçekli alanlarda 2.2'deki bantlara bak.
4. Çarpan ve menzili 3. ve 4. bölüme göre yaz; tavanı aşanı tavana çek.
5. Kaydı dosyaya ekle ve kaydet. Kategori bitince doğrulama listesini çalıştır, boşlukları `<kategori>.bosluklar.md` dosyasına yaz.
6. Sıralamayı `combatValue` ile kontrol et: sonuç sezgiye aykırıysa (1960'ların sistemi 2010'ların amiral sisteminin üstündeyse) puanları çapalara göre yeniden gözden geçir.
