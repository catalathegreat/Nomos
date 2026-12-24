# SPEC-v43: gerçek ülkeler resmi verilerle (E-13)

Tarih: 17 Aralık 2026. Kurgusal oyun modu, zararsız: Zorby Map bir MUN kriz komitesi için kurgusal harita oyunudur. Sahibin kararı (17 Aralık):
gerçek ülkeler Dünya Bankası'nın nüfus ve ekonomi verileriyle gelir, kaynağı ve yılı yanında yazar, verisi olmayan alan boş kalır. Uydurma
devletlerde ve isteyen masada bugünkü hazır tipler kalır. Temel: `docs/SPEC-v39.md` 4-5, `docs/SPEC-v42.md` 2.

## 0. Kurallar

- Tahmin yok: resmi değeri olmayan alan boş kalır. "Oyun değeriyle doldur" ayrı ve bilinçli bir seçimdir; öyle dolan alan "oyun değeri" diye yazılır.
- Eski kayıt olduğu gibi açılır, hiçbir şey yazılmaz. Her işlem tek Ctrl+Z. Çalışırken ağ isteği yok: veri pakete gömülüdür. Yeni npm bağımlılığı yok.
- SPEC-v42 bölüm 0'ın öteki kuralları geçerlidir (oyun gibi ekran, delege hiçbir şey değiştiremez, renk sorulmaz, TR ve EN, "tur/round/faction" yok).

## 1. Veri

1.1 Kaynak: Dünya Bankası, World Development Indicators ve Worldwide Governance Indicators, CC BY 4.0, `api.worldbank.org/v2`, 17 Aralık 2026'da alındı.
Ham yanıtlar depoya girmez; `tools/ulke-verisi.mjs` ham klasörden `public/data/ulke-verisi.json` üretir (küçük: anahtar sırası, değer ve yıl). Dosyada alınma
tarihi, kaynak güncelleme tarihi, gösterge kodları ve lisans yazar. Üretici aynı girdiden bayt bayt aynı çıktıyı verir.
1.2 En yeni yıl alınır; 2016'dan eski değer kullanılmaz (boş). Gelir, gider ve faiz ödemesi aynı yıldan alınır (üçünün de dolu olduğu en yeni yıl; faiz yoksa ikisi).
1.3 Kod eşlemesi: haritadaki `SDS` = SSD, `KOS` = XKX, `PSX` = PSE. Veri vermeyen yerler (Tayvan, Vatikan, Batı Sahra ve küçük adalar) ve tartışmalı bölgeler:
"resmi veri yok", hazır tipler kullanılır. Birleşik değerler (Manş Adaları) bölüştürülmez.

| Alan | Gösterge | Çeviri |
| --- | --- | --- |
| GSYİH, ihracat, ithalat | NY.GDP.MKTP.CD, NE.EXP.GNFS.CD, NE.IMP.GNFS.CD | USD x komitedeki kur (yoksa başlangıç kuru) |
| büyüme, enflasyon, nüfus artışı | NY.GDP.MKTP.KD.ZG, FP.CPI.TOTL.ZG, SP.POP.GROW | % |
| nüfus, iş gücü, işsiz | SP.POP.TOTL, SL.TLF.TOTL.IN, SL.UEM.TOTL.ZS | işsiz = iş gücü x oran |
| yaş yapısı, kentsel pay, okuryazarlık | SP.POP.0014/1564/65UP.TO.ZS, SP.URB.TOTL.IN.ZS, SE.ADT.LITR.ZS | % |
| ömür, bebek ölümü, doktor | SP.DYN.LE00.IN, SP.DYN.IMRT.IN, SH.MED.PHYS.ZS | yıl; binde / 10; bin kişiye x 10 |
| gümrük | TM.TAX.MRCH.WM.AR.ZS | % |
| faiz oranı | FR.INR.LEND, yoksa FR.INR.DPST | %; hangisi olduğu yazılır (kredi / mevduat faizi) |
| taban gelir, taban gider | GC.REV.XGRT.GD.ZS, GC.XPN.TOTL.GD.ZS, GC.XPN.INTP.ZS | GSYİH payı / 12; faiz giderden ayrılır (motor borç faizini ayrıca işler); borç bilinmiyorsa ayrılmaz |
| borç | GC.DOD.TOTL.GD.ZS, DT.DOD.DPPG.CD | dış kamu borcu tek dolar kalemi; iç borç = toplam - dolar kalemi (eksi olmaz); toplam bilinmiyorsa yalnız dolar kalemi. Borcun faizi = faiz ödemesi / borç (biliniyorsa) |
| istikrar, yolsuzluk (ters), yargı, devlet denetimi | GOV_WGI_PV.SC, CC.SC, RL.SC, GE.SC (0-100) | altı eşit dilim |
| enerji dağıtımı, temiz su, kent sağlığı, iletişim | EG.ELC.ACCS.ZS, SH.H2O.SMDW.ZS (yoksa BASW), SH.STA.SMSS.ZS (yoksa BASS), IT.NET.USER.ZS | 20, 40, 60, 80, 95 eşikleri |
| yetersiz beslenme | SN.ITK.DEFC.ZS | FAO açlık haritasının altı sınıfı (2,5; 5; 15; 25; 35) |

Derece, resmi değerin oyun basamağına çevrilmiş hâlidir; ekranda iki değer birlikte yazar ("Orta, Dünya Bankası puanı 50/100, 2025").
1.4 Kasa, ücretler, sahiplik, borç tavanı, hastane ve öteki derecelerin kaynağı yok: boş.

## 2. Kurulum

2.1 "Ülkeleri kur" ve tek ülke kurulumunda dördüncü ve ilk seçenek "Gerçek veri". Verisi olan ülkede seçili gelir; karoda büyüklük yongası yerine nüfus ve
GSYİH yazar. Verisi olmayan ülkede ve devlet öğesinde seçenek görünmez, nedeni yazar. Oyun tarihi 2015'ten önceyse hazır tip seçili gelir ve
"veriler 2025 yılına ait" notu çıkar (masa yine seçebilir). "Hepsine uygula" satırında da vardır.
2.2 Anahtar: "Resmi değeri olmayan alanlar": "Boş kalsın" (hazır) ya da "Oyun değeriyle doldur" (ülkenin Dünya Bankası gelir grubunun hazır tipinden;
yüksek gelir zengin, orta gelir orta, düşük gelir kırılgan; tutarlar ülkenin kendi GSYİH'sine oranlanır). Kurulmuş ülkede de tek dokunuş: "Boş alanları oyun değeriyle doldur (n)".
2.3 İşlem: `gov:setup` satırında `kind: 'real'`, `fill?: true`; kurulmuş ülke için `refresh: true` (resmi alanlar yenilenir, ötekiler ve listeler kalır, yeni denge
yazılır). "Ülkeleri kur" penceresinde hazır ülkeler için "Gerçek verilere geçir" ve ülke penceresinde aynı düğme, onayla. Sunucu değeri dosyadan kendisi okur, istemciden sayı almaz.
2.4 Kur yoksa ülke USD ile kurulur ve not düşülür (yanlış ölçekte yerel tutar yazılmaz).

## 3. Gerçek bütçe açığı

Gerçek ülkelerin çoğu açık verir ve borçlanır; açık kasadan düşseydi olay yokken ülkeler bir iki yılda ödeyemez hâle gelirdi. Gerçek veriyle kurulan kartta başlangıçtaki aylık
açık her ay yeni borçla kapanır: `model.anc.fin` (GSYİH payı) kadar tutar kasaya borç olarak girer, iç borca eklenir (iç borç bilinmiyorsa yalnız kasa dengelenir).
"Aylık net" dökümünde kendi satırı ve "Neden?" cümlesi vardır. Açıkta sonradan olan değişim kasayı etkiler. Fazla veren ülkede yoktur.
Ölçüt: verisi yeten bütün ülkeler olaysız 36 ay ilerletilir; hiçbiri yalnız başlangıç açığı yüzünden ödeyemez hâle düşmez, hiçbirinin istikrarı ilk ay değişmez;
büyüme ve enflasyon açılıştaki resmi değerden 0,1 puandan çok sıçramaz. Uç ülkeler (çok yüksek enflasyon, eksi büyüme, çok küçük nüfus) listelenir.

## 4. Kaynak gösterimi

4.1 Kartta `real: { at, set, f: { 'bolum.alan': [ham değer, yıl, gösterge no] }, fill?: [...] }` (küçük). Masa bir değeri elle değiştirince kaynak satırı "başlangıçtaki resmi değer" olarak kalır.
4.2 Kadranda küçük yıl ("2025"), "Neden?" sayfasının başında "Başlangıç: %34,9 · Dünya Bankası, 2025". "Tüm veriler"de satır altında aynı not; boş alanda "Resmi değer yok".
"Kaynaklar" sayfası: göstergeler, yıllar, lisans satırı, "oyun için çevrildi ve yuvarlandı". README'de atıf (CC BY 4.0).
4.3 Gizlilik: gizli bölümün kaynağı da o izleyiciye gitmez.

## 5. Aşamalar

Tek kol (D), bağımsız sınama, birleşik test. Duman: `s47_gercekveri.py`.

## 6. Uygulama notları (çekirdek)

- 1.1: kaynağın hatalı satırları alınmaz, alan boş kalır. Somali'nin kamu geliri ve gideri (GSYİH'nin 792 ve 1.672 katı görünüyor), Yeni Zelanda'nın
  sıfır kredi faizi. Tayvan'ın yönetişim puanları Suriye'nin üç harfli koduyla geliyor; iki harfli kodu da tutmayan satır okunmaz.
- 1.3'e ek üç gösterge: petrol ve doğal gaz geliri (NY.GDP.PETR.RT.ZS, NY.GDP.NGAS.RT.ZS) ve net enerji ithalatı (EG.IMP.CONS.ZS). Yalnız petrol şokunda
  ülkenin yerini belirler: enerji satan ülkede petrol ve gaz geliri üretici payıdır (`model.anc.oil`). Bunlar olmadan Suudi Arabistan petrol şokundan
  Almanya kadar zarar görüyordu.
- 1.3 borç: toplam borç bilinmiyorsa dolar kaleminin faizi yazılmaz (faiz giderin içinde kalır). Toplam biliniyor, faiz ödemesi bilinmiyorsa borcun faizi
  0 kabul edilir ve yazılmaz.
- 2.3: kurulmuş ülkede `fill: true` tek başına yalnız boş alanları doldurur. Yanıt: `created`, `updated`, `usd` (yerel para kuru yok, dolarla kuruldu), `noRate`
  (kurulmuş ülkenin parasının kuru yok, atlandı). Kuru olmayan paralar AWG, MOP, XPF ve KPW.
- 3: alınan borç ay boyunca `model.raised` alanında birikir, ay başında iç borca girer; böylece gün gün ilerlemek ay ay ilerlemekle aynı sonucu verir.
- 3'e ek iki çapa. `anc.dr`: borcun gerçek ortalama faizi; politika faizi değişince onunla aynı farkla oynar (yoksa Türkiye'nin %14,3'lük borç faizi
  kendiliğinden %57,6'ya tırmanırdı). `anc.tr`: ekonomisi nüfusundan yavaş büyüyen ülkede kamu gideri de o hızda kısılır; yoksa olaysız üç yılda
  Mozambik ve Yeni Kaledonya'nın istikrarı iki basamak düşüyordu.
- Para alanlarının sınırı 1e18'den 1e21'e çıktı (SPEC-v39 K-C): İran'ın riyalle GSYİH'si 5e17, %42 enflasyonla iki yılda sınıra takılıp ülke işlenmeden
  donuyordu.
- 4.1: `real.f` anahtarları alan adlarına ek olarak `baseIncome`, `baseExpense`, `debtRate` (faiz ödemesinin gider payı), `loans`, `oil`, `gas`. Elle ya da Excel'den
  değişen alan `fill` listesinden düşer.

## 7. Uygulama notları (ekran)

- 2.1: tek ülke kurulumunda "Gerçek veri" kartı tam satır, üç hazır tip altında. O seçimde büyüklük ve ince ayar yerine bu anahtar ve "Böyle başlayacak"
  karoları (yedi değer, yılları) durur. Oyun tarihi 2015'ten önceyse orta gelirli tip seçili gelir. Veri dosyası yalnız masada ve ilk ülke penceresi açılınca
  iner; inmezse ekran hazır tiplerle çalışır, sonraki pencerede yeniden denenir.
- 2.2: anahtar toplu pencerede bütün ülkeler için tektir. Ek işlem: kurulmuş ülkede `fill: ['econ.budget', ...]` yalnız o manşetleri doldurur (kasa, istikrar,
  GSYİH, enflasyon); değeri yine sunucu hesaplar ve alan "oyun değeri" diye işaretlenir. Kadrandaki "Oyun değeri ver" düğmesi budur.
- 2.3: "Gerçek verilere geçir" tek ülkede değişecek başlıca değerleri (bugünkü ve resmi) yazar, toplu pencerede ülkeler tek tek çıkarılabilir. Bağlı ekonomisi
  kapalı kart bu geçişte açılır; pencere bunu söyler. Geri al etiketleri ayrı: "gerçek veriler yüklendi", "oyun değeriyle dolduruldu".
- 4.2: boş manşet kadranı yalnız gerçek veriyle kurulan kartta ve yalnız masada çizilir; eski kartın görünümü değişmez. Toplam borcu bilinmeyen ülkede borç
  oranı "yalnız dış borç biliniyor" der ve "iyi" tonu almaz. Dünya listesinde boş değer "Kasa: resmi değeri yok" yazar; gizli bölümün boşluğu yazılmaz.

## 8. Uygulama notları (bağımsız sınama)

- 2.3 "ötekiler kalır" daraltıldı. Eski komitenin hazır tipli ülkesi gerçek büyüklüğüne geçince resmi değeri olmayan tutarlar eski ölçekte kalıyordu:
  Almanya'nın kurgusal borcu %100 faizle işliyor, istikrarı olaysız iki basamak iniyor, 139 ülkede çalışan sayısı iş gücünü aşıyordu. Kural: GSYİH iki
  kattan çok değiştiyse dış ticaret, iç borç, borç tavanı, bu yıl ödenecek borç, taban gelir ve gider ile kurulumun dolar kalemi GSYİH ile, ücretler kişi başı
  GSYİH ile oranlanır; çalışanlar her zaman resmi iş gücünden işsizler düşülünce kalana sığar. Kasa, masanın borç kalemleri ve listeler kalır.
- Bir aylık gideri karşılamayan kasa geçişte denge sayılmaz: yeni kurulan ülkedeki gibi istikrarı yalnız ödeyememe oynatır.
- Bağlı ekonomi kapatılıp açılınca açılış açığı, borcun ortalama faizi ve petrol payı kaynak kaydından geri gelir; ay içinde alınan borç kapatırken iç borca yazılır.
- 4.2: dış borcu merkezi yönetim borcunu aşan ülkede (Lesotho, Ukrayna, Moğolistan) borç oranının kaynağı dış borç göstergesidir. İç borcunu masanın yazdığı
  ülkede oranın yanında yıl yazmaz: toplam resmi değildir.
- Gerçek verilere geçiş "Dünyadan haberler"e düşmez. Tarihsiz şablonda kuruluş günü gelmez.
