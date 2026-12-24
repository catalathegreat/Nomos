# SPEC-v39: birimli girişler, para birimi listesi, kur, dövizli borç ve birbirine bağlı ülke ekonomisi

Tarih: 15 Aralık 2026. Kurgusal oyun modu, zararsız: Zorby Map bir MUN kriz komitesi için kurgusal harita oyunu. Bu
belgedeki bütün rakamlar, kurlar, katsayılar ve örnekler komitenin kurgusudur; hiçbir gerçek ülkenin verisi ya da tahmini
değildir.

Dayanak: `docs/denetim/v39-2026-12-15/kesif-model.md` (bugünkü modelin haritası), `tasarim-arayuz.md` (arayüz önerisi),
`tasarim-model.md` (bağ modeli önerisi). Bu şartname ikisini birleştirir; çeliştikleri yerde seçim ve gerekçe bölüm 16'dadır.
Uygulama sırasında ana oturumun verdiği kararlar (K-A ... K-F ve Aşama 3) ilgili maddelere işlendi; listesi bölüm 16.1'dedir.
`dosya:satır` atıfları 15 Aralık 2026 çalışma kopyasındandır.

## İstek (kullanıcının sözleri)

"Şu an her şey boşluklara yazarak oluyor. Yani dolduracağım kısımda yüzde mi yazacağım, düz bir sayı mı yazacağım, herhangi
bir para birimi mi yazacağım, hiçbir şey belli değil. Bunları oldukça basitleştir. Direkt olarak yazılacak birim orada olsun.
Mesela para biriminden direkt güncel dünyadaki bütün para birimleri arasından seçim yapalım. O şekilde olsun. Aynı şekilde kur
oranı içinde paradan paraya kur oranı belirlensin. Dış borç gibi yerlerde mesela borç hangi para birimiyle alınmış? Mesela
dolar üzerinden alındıysa 100.000 dolar borcun varsa paranın dolardaki kurunun değişimine göre dış borcun ekonomiye etkisi de
ve yükü de değişiyor olsun otomatik olarak kur güncellendikçe. Bu tarz otomatik ve daha basit bir hale getir.
Bu dediğim sadece bir örnek. Eklediğin ülkeyle alakalı verilerin hepsi için bu tarz sistemler oluştur. Her şey çok daha basit,
çok daha kullanıcı dostu ve çok daha anlaması kolay olsun. Diğer veriler ve etkiler için de yine aynı şekilde birbirleri
arasında bağlantı kur. Bütün veriler birbirini etkileyecek düzeyde olsun. Değişimler birbirlerini otomatik etkilesin. Ve
herhangi bir şekilde şu anki gibi Excel tablosu doldurur gibi bir sürü yazı yazmak zorunda bıraktırma insanları."

Bugün (keşif 0, 1.4): 21 ekonomi alanı ve 8 sayı/metin alanı serbest metin kutusu; birim kutunun üstünde yazmıyor; para birimi
40 karakterlik serbest metin; kur yalnız serbest not; borcun hangi parayla alındığı yok; zaman yalnız kasayı yürütüyor; alanların
çoğu birbirinden bağımsız.

## 0. Kısa özet

| Konu | Karar |
| --- | --- |
| Giriş | Her sayı alanı tek bileşen: birimli adımlayıcı `[-] 12,5 %/yıl [+]`. Boş alanda hazır değer çipleri. Kesin sayı için kalem: kutu yalnız sayı alır, birim kutunun dışında sabit yazar. Yeni serbest metin girilmez |
| Para birimi | Gömülü liste `shared/currencies.js` (ISO 4217 dolaşımdaki paralar + XDR, 155 kayıt, TR+EN ad, simge, ülkeler). Kartta `currency` alanı aynı kalır; değer listedeki bir kodsa kod sayılır |
| Kur | Komite geneli tek tablo `settings.fx`, USD tabanlı (`1 USD = x birim`). Paradan paraya kur iki sayının oranı; tutarsız çift oluşamaz. Kriz Masası herhangi bir çifti ayarlar. "Kuru belirle" ve çift ayarı sessizdir; ekonomiyi yalnız "Kur şoku" sarsar |
| Başlangıç kuru | Gömülü, tarihli, tek resmi kaynaktan alınmış değer (bölüm 17) ve beş resmi sabit kur bağı; para kullanılırken oturumda kuru yoksa aynı işlemde yazılır. Değer yoksa boş kalır ("kur belirle"), 1 yazılmaz, tahmin yazılmaz |
| Dövizli borç | Yeni isteğe bağlı liste `loans`: her kalem kendi parasında. Yerel karşılık, faiz yükü, borç/GSYİH kurla anında değişir; oyun tarihi ilerleyince faiz kasadan düşer, vadede anapara ödenir |
| Bağlı ekonomi | Yeni isteğe bağlı `model` nesnesi. 40 bağ (B1-B40) ve 15 derece kuralı (R1-R15); öksüz alan yok (4.3.2). Kriz Masasının yazdığı değer "denge"dir (çapa); model yalnız değişimin sonucunu ekler. Yeni kartta açık doğar, eski kartta tek düğmeyle açılır |
| Ne zaman | Anında: gösterimde hesaplanır, karta yazılmaz (v36 etki kalıbı). Tarih ilerleyince: kasa, borç, GSYİH, nüfus, fiyat endeksi, dereceler (sunucu, bugünkü kasa işlemesiyle aynı işlem ve aynı geri al adımı) |
| Neden değişti | Her etkin değerde "Neden?" dökümü (taban + tesis + bağ payları + zamanla kayma); tarih ilerleyince özet bildirimi; kasa satırında kalem dökümü |
| Eski kayıt | Bayt bayt aynı yüklenir ve kaydedilir. Alan silinmez, türü değişmez; yeni alanlar yalnız doluyken yazılır |
| Gizlilik | Kur tablosu herkese açık. `loans` ekonomiyle gizlenir. `model` yalnız Kriz Masasında; delegasyon dökümü, öteki izleyici yalnız etkin değeri görür. Bağlar gizli bölümler düştükten sonra hesaplanır |
| Uygulama | 3 aşama, en çok 3 paralel uygulayıcı, dosyalar ayrık (bölüm 14) |

## 1. İlkeler

1. Birim her zaman görünür ve yazılmaz. Kullanıcı "%", "USD", "Mn" yazmaz; birim çipi ve dönem çipi kutunun dışında durur.
2. Önce seç, sonra ayarla, en son yaz. Boş alan hazır değer çipiyle dolar; dolu alan -/+ ile oynar; kesin sayı gerekirse kalem.
3. Kriz Masasının yazdığı değer dengedir. Bağlı ekonomi yalnız sapmaların sonucunu ekler; kart açıldığı an ekran değişmez.
   Taban hiçbir zaman model tarafından üzerine yazılmaz. İstisna, doğası gereği zamanla değişen stoklardır: kasa (bugün de
   böyle), GSYİH, nüfus ve kişi sayıları, borç kalemleri.
4. Hesaplanan her şey hesaplanır, yazılmaz. Çevrim, oran, toplam, faiz yükü, bağ payı karta yazılmaz; kur değişince kartlara
   tek bayt yazılmadan her ekran güncellenir.
5. Her sayının bir "Neden?" dökümü vardır; döküm satırlarının toplamı ekrandaki değere eşittir.
6. Sunucu otoritesi. Karta ya da kur tablosuna yazan her şey sunucuda, tek işlemde, önce doğrulanıp sonra yazılır. İstemci
   aynı saf modülle yalnız gösterim hesaplar.
7. Delegelere emir yok. Kaldıraçlar (faiz, gümrük, kur, ücret, borç) yalnız Kriz Masasındadır. Delegeler sonuçları görür.
8. Az soru. Para birimi sahip ülkeden önerilir; kurulum üç tıklamadır; hiçbir adım zorunlu soru sormaz.
9. Her görünür metin TR+EN. Renk anlam taşımaz; ton her zaman yazıyla da söylenir (`toneText`, `gov-model.js:857-862`).
10. Ağ yok, yeni npm bağımlılığı yok. Para listesi ve başlangıç kurları depoda gömülü.
11. Gerçek zamanlı simülasyon: "tur" kavramı yoktur; zaman oyun tarihi +1 gün/hafta/ay ile ilerler.

## 2. Veri biçimi

### 2.1 Para birimi: `currency` alanının yeni okunuşu

- Alan değişmez: serbest metin, en çok 40 karakter (`shared/gov.js:155, 379-380`).
- Okuma kuralı (`shared/fx.js currencyInfo(card, fx)`):

```
c = card.currency
c boş                                           -> { kind: 'none' }
c gömülü listede tam eşleşen kod (3 büyük harf) -> { kind: 'iso', code: c }
c settings.fx.custom içinde bir kod             -> { kind: 'custom', code: c }
aksi                                            -> { kind: 'legacy', name: c }   // "Rand", "Pula", "$", "Kurgu"
```

- Seçiciden seçim karta yalnız kodu yazar (`currency: 'ZAR'`). Dünya karosu ve yan panel değişmeden "ZAR" okur.
- Eski serbest ad kendiliğinden koda çevrilmez. Seçicide en üstte "Kayıtlı ad: Rand (kur yok)" ve altında takma ad eşleşmesinden
  gelen tek öneri: "Güney Afrika randı (ZAR) yap" (`gov.currency.adopt`). Tık Kriz Masasınındır.
- `legacy` kartta döviz bağları ve borç kalemleri kapalıdır; ekranda "Para birimini listeden seçin" çipi.
- `currencyNote` aynen kalır ve yüklenir. Kod seçili ve kur varsa kutusu "Not" katlanır satırına iner.

### 2.2 Gömülü para listesi: `shared/currencies.js` (yeni, saf, bağımlılıksız)

- Kapsam: ISO 4217 List One'daki dolaşımdaki ulusal ve bölgesel paralar + XDR (IMF kredisi kalemleri için). Çıkarılanlar: fon
  ve hesap birimleri (BOV, CHE, CHW, CLF, COU, MXV, USN, UYI, UYW, XUA, XSU, XBA-XBD), test ve "birim yok" kodları (XTS, XXX),
  değerli metaller (XAU, XAG, XPD, XPT), dolaşımdan çekilmiş ya da fiilen kullanılmayan kodlar (ANG yerine XCG, ZWL yerine
  ZWG, SLL yerine SLE, HRK ve BGN yerine EUR; CUC, SVC). VES ve VED'in ikisi de listededir. Toplam 155 kayıt; liste tarihi
  `CURRENCY_LIST_DATE` (15 Aralık 2026).
- Kayıt:

| Alan | Örnek | Açıklama |
| --- | --- | --- |
| `code` | `'TRY'` | ISO harf kodu, benzersiz |
| `num` | `949` | ISO sayısal kodu (Excel eşlemesi) |
| `name`, `nameEn` | `'Türk lirası'`, `'Turkish lira'` | İki dilli ad |
| `symbol` | `'₺'` | Kısa simge; yoksa kod gösterilir |
| `minor` | `2` | Küsurat basamağı (JPY 0, KWD 3) |
| `countries` | `['TUR']` | Yasal ödeme aracı olduğu ISO3 kodları; `countries-50m.geojson` `iso` yazımıyla aynı |
| `region` | `'me'` | `eu, me, as, af, am, oc, intl` (seçicide grup; `intl` yalnız XDR) |
| `alias` | `['lira', 'tl']` | Küçük harf, aksansız eş adlar (eski ad ve Excel eşlemesi) |
| `seed` | `49.001` ya da yok | Başlangıç kuru: 1 USD kaç birim. Kaynakta ve `PEGS`'te yoksa alan yazılmaz |
| `peg` | `{ to: 'INR', ratio: 1 }` ya da yok | Resmi sabit kur bağı (yalnız başlangıç kuru için) |

- Modül sabitleri: `CURRENCY_LIST_DATE`, `FX_SEED = { date, source }`, `PEGS`, `FX_PEG_SOURCE`, `CURRENCIES` (dondurulmuş), `currencyByCode`,
  `currenciesOfCountry(iso3)`, `matchCurrencyName(text)` (kod, sayısal kod, tek anlamlı simge, takma ad; birden çok eşleşmede
  `null`), `searchCurrencies(q, { lang, ownerIso3 })` (`foldText`, `countries-capitals.js:263` ile Türkçe harf katlama).
- Boyut: yaklaşık 26 KB ham. İstemcide dinamik `import()` ile yüklenir (Dünya paneli kurulurken ve gov penceresi açılırken);
  sunucu doğrudan içe aktarır.
- Başlangıç kurları tek bir resmi kaynaktan ve tek bir tarihtendir (bölüm 17; adı ve tarihi `FX_SEED`'te). Çalışma anında ağ
  kullanılmaz. Kaynakta kendi satırı olmayan beş para resmi 1:1 bağlı olduğu paranın aynı kaynaktaki kuruyla tohumlanır
  (`PEGS`, K-E): PAB = USD, BTN = INR, FKP, GIP ve SHP = GBP. Bağ yalnız başlangıç kurudur, oyunda yürümez (12.2). Geri kalan
  kodun `seed`'i yazılmaz; tahmin yazılmaz.

### 2.3 Kur tablosu: `settings.fx` (komite geneli, herkese açık)

```json
"settings": {
  "gameDate": "2026-03-01",
  "fx": {
    "rates": {
      "TRY": { "perUsd": 40, "ref": 38.5, "refAt": "2026-02-10", "was": 38.5 },
      "EUR": { "perUsd": 0.92 },
      "QZB": { "perUsd": 12 }
    },
    "custom": [ { "code": "QZB", "name": "Zorbi", "nameEn": "Zorbi", "symbol": "Z" } ]
  }
}
```

| Anahtar | Anlam | Sınır |
| --- | --- | --- |
| `rates.KOD.perUsd` | 1 USD kaç birim. USD hiç yazılmaz (her zaman 1) | `1e-6 <= x <= 1e9`, 6 anlamlı basamak |
| `rates.KOD.ref` | Kur şokunun referansı (2.3.1); yoksa `perUsd` sayılır | aynı |
| `rates.KOD.refAt` | `ref`'in yazıldığı oyun tarihi; yoksa sönüm yok | tarih |
| `rates.KOD.was` | Son değişiklikten önceki `perUsd` (ok ve "önce" yazısı; hesaba girmez) | aynı |
| `custom` | Kurgusal paralar | en çok 40; kod 3 büyük harf ve gömülü listede yok; ad <= 40, simge <= 4 |

- `rates` en çok 200 kod, tablo en çok 16 KB. Tablo yalnız doluyken yazılır; boşsa `settings`'te anahtar yok.
- Yer seçimi gerekçesi: `settings` her izleyiciye gider (kur gizli değil), geri al ayarları anahtar başına karşılaştırır
  (`server/undo.js:365-369`), oyun tarihi ve kasa işlemesi zaten aynı işlemde `settings`'e yazar. Yeni üst koleksiyon
  `upgradeSession`, `sanitizeContent`, şablon, yedek, kayıt noktası yollarının hepsine ayrıca eklenmeyi isterdi.
- `server/ops-helpers.js normalizeSettings`: `fx` `TYPED_SETTINGS`'e girer (bugünkü serbest ek ayar döngüsü nesneyi zaten
  atar, `:150-156`) ve `normalizeFx` (`shared/fx.js`) ile yazılır; konumu `borderBase`'den sonra. `session:update` yamasındaki
  `fx` reddedilir: kur yalnız `fx:update` ile ve 2.3.2'deki tohumlamayla değişir (kayıt noktasına ya da yedeğe dönüş: bölüm 11).
- `server/undo.js SETTING_NAMES`'e `fx: ['Kurlar', 'Exchange rates']`.

#### 2.3.1 Kur şoku referansı ve sönümü

Kur şokunun enflasyon ve ticaret etkisi geçicidir; referans zamanla güncel kura yaklaşır. Hesap saftır, tarih ilerleyince
tabloya yazılmaz:

```
gün      = max(0, oyun tarihi - refAt)          (refAt ya da oyun tarihi yoksa 0)
w        = 0.5 ^ (gün / 180)
refEtkin = ref^w × perUsd^(1 - w)               (geometrik; ref yoksa perUsd)
dep      = kırp((1 - refEtkin / perUsd) × 100, -100, 90)     (değer kaybı %, eksi = değer kazancı)
```

Kuru değiştirmenin iki ayrı yolu vardır (K-B):

- Kur şoku (`fx:update { shock }`, `applyShock`): sunucu önce eski kurla `refEtkin`'i hesaplar, `ref = refEtkin`, `refAt = oyun
  tarihi`, `was = eski perUsd`, sonra `perUsd = yeni` yazar. Arka arkaya şoklar birikir ve 6 ayda yarıya söner.
- Kur ayarı (`fx:update { rates }` ve `{ pair }`, `calibrateRate`): `perUsd = ref = yeni`, `refAt = oyun tarihi`, `was = eski
  perUsd`. `dep` sıfırdır, B3-B5 pay vermez; sönmekte olan eski şok da biter.

Borç yükü (B1, B2) iki yolda da güncel kurla hesaplanır. İlk kez yazılan kod iki yolda da `{ perUsd }` olur. Kur tahtasında
satır başına "Yeni denge" (`fx.ref.<KOD>`) `ref = perUsd` yazar.

#### 2.3.2 Kodun oturuma girişi (tohumlama)

Kural (K-A): bir işlem bir kodu kullanırken `rates[kod]` yoksa sunucu aynı işlemde gömülü `seed`'i `{ perUsd: seed }` olarak
yazar. Kodu başka kartın kullanıp kullanmadığına bakılmaz. Tohumlayan işlemler:

- `gov:update`: kartın `currency`'si yeni bir koda değişince (eski serbest ad koda çevrilince de) ve yama bağlı ekonomiyi
  açınca. Para değişmeyen yazım tohumlamaz.
- `gov:loan` `take`, `record`, `repay`: kartın ve kalemin parası. `remove` tohumlamaz.
- `gov:model` `on`: kartın ve bütün kalemlerinin parası (çapalar kurla hesaplanır).

Yükleme hiçbir şey yazmaz (bayt uyumu): v38'den kodu yazılı gelen kartın kuru bu işlemlerden birinde ya da tahtadan gelir. O
andan sonra kur Kriz Masasınındır; gömülü tablo o kod için bir daha okunmaz, liste sonraki sürümde güncellense de eski oturumun
kuru kaymaz. `seed` yoksa hiçbir şey yazılmaz; ekranda "kur yok" çipi ve `[kur belirle]` (tahtaya götürür). Borç penceresi
önizlemeyi sunucunun yazacağı aynı başlangıç kuruyla hesaplar.

### 2.4 Kartın yeni isteğe bağlı alanları

#### 2.4.1 Yeni bölüm alanları (bölüm sonuna; `shared/gov.js:29` kuralı)

| Bölüm.anahtar | Tür | Birim | Neden |
| --- | --- | --- | --- |
| `econ.foreignOwnership` | percent | ekonominin %'si (yabancı) | `ownership` metninin sayı karşılığı |
| `econ.popGrowth` | percent | %/yıl | Nüfus zamanla değişsin |
| `welfare.workHours` | number | saat/gün | `workday` metninin sayı karşılığı |
| `welfare.urbanShare` | percent | nüfusun %'si (kentsel) | `ruralUrban` metninin sayı karşılığı |
| `health.lifeYears` | number | yıl | `lifeExpectancy` metninin sayı karşılığı |

Eski metin alanları (`ownership`, `workday`, `ruralUrban`, `lifeExpectancy`) silinmez, türü değişmez. Sayı alanında metin
saklayan normalize kuralı (`shared/gov.js:205-212`) aynen kalır (eski kayıt ve Excel yolu). Katalog sözleşmesi bilinçli
güncellenir: econ 23, welfare 26, health 14, people 3.

#### 2.4.2 `loans`: borç kalemleri (üst alan, liste)

```json
"loans": [
  { "k": "d7q2", "cur": "USD", "amount": 100000, "rate": 6, "due": "2031-03-01", "from": "IMF", "note": "Liman kredisi" },
  { "k": "a1b9", "cur": "EUR", "amount": 2500000, "rate": 3.5 }
]
```

| Alan | Kural |
| --- | --- |
| `k` | 4 karakter `[a-z0-9]`, kartta benzersiz; sunucu üretir (`data-field` ve "Öde" hedefi) |
| `cur` | zorunlu; gömülü ya da `custom` kod (kartın kendi kodu da olabilir) |
| `amount` | zorunlu; kalan anapara, `cur` cinsinden, `0 < x < 1e18` (para sınırı, K-C) |
| `rate` | isteğe bağlı; yıllık faiz %, 0..100 |
| `due` | isteğe bağlı; vade (`normalizeGameDate`); yoksa vadesiz (yalnız faiz) |
| `from` | isteğe bağlı; ülke kodu ya da en çok 80 karakter ("IMF", "Eurobond") |
| `note` | isteğe bağlı; en çok 120 karakter |

- En çok 40 kalem. Bu kart başına veri tavanıdır, taraf ya da delege kotası değildir. 40 kalem yaklaşık 5 KB.
- Kalem `gov:update` ile eklenmez ve silinmez, parası ve tutarı değişmez (K-F). Düz `gov:update` yaması bütün kalemleri taşır ve
  yalnız faiz, vade, alacaklı ve notu değiştirir; eksik kalem, geçersiz faiz ya da vade iki dilli hatayla reddedilir. Kalem
  `gov:loan` ile doğar, azalır ve silinir (4.7).
- `econ.debt`, `econ.debtDue`, `econ.debtLimit` aynen kalır. Kalem varken `econ.debt`'in etiketi "Kaleme bölünmemiş borç
  (yerel)" olur ve "Toplam borç" hesaplanan satırdır (bölüm 5).
- Gizlilik: `SECTION_EXTRA_KEYS.econ`'a eklenir (`shared/gov.js:127`).

#### 2.4.3 `model`: bağlı ekonomi durumu (üst alan, yalnız sunucu yazar)

```json
"model": {
  "v": 1,
  "since": "2026-03-01",
  "anc": { "i": 45, "pi": 20, "tar": 10, "gdp": 1.2e12, "stab": 3, "cor": 2, "wage": 30000,
           "n": { "econ.minWage": 13500, "welfare.literacy": 90 },
           "lv": { "health.malnutrition": 2, "health.sanitation": 3, "health.cleanWater": 3 },
           "m": { "relations": 6.5, "regions": 3 },
           "b": { "inf": 1, "un": 1, "cash": 0, "wage": 0, "debt": 0 } },
  "price": 1.0831,
  "wage": 1.0702,
  "pop": 1.0012,
  "off": { "welfare.stability": -1 },
  "slow": { "welfare.literacy": -0.4 },
  "pin": ["econ.inflation"],
  "last": { "date": "2026-04-01", "d": { "econ.gdp": [1.2e12, 1.21e12], "welfare.stability": ["moderate", "low"] } }
}
```

| Anahtar | Anlam | Sınır |
| --- | --- | --- |
| `v` | Sürüm; yalnız `1`. `model` yoksa bağlı ekonomi kapalı | |
| `since` | Açıldığı oyun tarihi (yoksa yazılmaz) | tarih |
| `anc` | Çapalar: açılış anındaki etkin değerler. `i` faiz, `pi` enflasyon, `tar` gümrük, `gdp` GSYİH, `stab` istikrar sırası, `cor` yolsuzluk sırası, `wage` ortalama ücret (yoksa asgari), `n` öteki sayı sürücüleri (`MODEL_NUM_ANCHORS`), `lv` istikrar ve yolsuzluk dışındaki bütün derecelerin sırası, `m` liste ortalamaları (dış ilişkiler, bölge istikrarı, güvenlik kurumlarının üç derecesi), `b` bant numaraları (4.4). Verisi olmayan çapa yazılmaz | sonlu sayılar |
| `price` | Fiyat endeksi (açılışta 1; enflasyonla büyür) | 1e-3..1e9 |
| `wage` | Ücret endeksi (B18); 1 ise yazılmaz | 1e-3..1e9 |
| `pop` | Nüfus endeksi (B36; kamu gideri nüfusla büyür); 1 ise yazılmaz | 1e-3..1e9 |
| `off` | Derece kaymaları (yalnız sıfır olmayan) | tam sayı, -2..+2 |
| `slow` | Yavaş bağ payı (B39, okuryazarlık); sıfırsa yazılmaz | ±10 puan |
| `pin` | "Sabitle" denen alanlar: bağ payı uygulanmaz | en çok 20 bilinen anahtar |
| `last` | Son tarih ilerlemesinin özeti ("Neden değişti?") | en çok 12 satır |

Tipik boyut 1,3 KB (bütün alanları dolu kartta yaklaşık 1,8 KB).

#### 2.4.4 Kasa hareketi satırı

`ROWS.ledger` (`shared/gov.js:259`) iki isteğe bağlı alan kazanır; eski satırlar aynen kalır:

- `src`: tarih ilerlemesi satırında aylık netin kalemleri, tam sayı, yalnız sıfır olmayanlar:
  `{ inc, exp, fac, tar, int, fxi }` (gelir, gider, tesis, gümrük, iç faiz, dış faiz).
- `loan`: borç işlemi satırında `{ k, kind, cur, amt, perUsd }`; `kind`: `take | repay | due`. Görünen metin istemcide iki dilli
  üretilir ("Borç alındı: 100.000 USD (kur 40)"); karta metin yazılmaz.

### 2.5 Anahtar sırası ve bayt uyumu

`normalizeGov`, `withStamp` ve `server/ops-gov.js:84-89` sırası:

```
id, updatedAt, visibility, delegation, secret, currency, currencyNote, econ, welfare, health, people, extra,
relations, regions, cabinet, parties, security, events, baseIncome, baseExpense, loans, settledThrough, settleCarry,
ledger, model, notes, prev
```

Kurallar:

1. `loans`, `model`, yeni bölüm alanları ve satır alanları yalnız doluyken yazılır. `prev` sonda kalır.
2. `settings.fx` boşsa yazılmaz. v38 ve öncesi bir oturum dosyası yükle, normalize et, kaydet sonrası bayt bayt aynıdır.
3. Hiçbir var olan alanın türü ya da anlamı değişmez. `currency` serbest metin kalır; sayı alanı metin saklayabilir. Tek sınır
   değişikliği: para değerleri `|x| < 1e18` (`GOV_LIMITS.money`, K-C; IDR, IRR gibi paralarda büyük ekonomiler 1e15'i aşar).
   Para dışı sayılar 1e15'te, tesis aylık tutarı da 1e15'te kalır. Sınır yalnız genişledi, eski kayıt aynı yüklenir.
4. Yeni alanlar `normalizeGov`, `GOV_PATCH_KEYS`, `LIST_KEYS`, `checkPatch` (`server/ops-gov.js:22-31, 118-125`),
   `normalizeSettings` ve şablon listelerine aynı değişiklikte girer; girmezse ilk yüklemede sessizce düşer (keşif 4).
5. Geri sürüm desteklenmez: v39 kaydını v38 ile açmak `fx`, `loans`, `model` alanlarını düşürür (bilinçli sınır).

### 2.6 Eski kayıt okununca ekran

| Eski durum | Yükleme | Ekran |
| --- | --- | --- |
| `currency: 'Rand'` | aynen | "Rand" + "listeden seç: ZAR?" çipi; döviz bağları ve kalemler kapalı |
| `currency: 'USD'` | aynen | USD kodu sayılır |
| `currencyNote: '1 ZAR = 1.41 USD'` | aynen | Not olarak görünür; çift ve oran okunabiliyorsa "kura uygula" çipi (Kriz Masası tıklar, `fx:update`) |
| `econ.debt` dolu, `loans` yok | aynen | "Toplam borç" bugünkü değer |
| `model` yok | aynen | "Bağlı ekonomi kapalı" şeridi + `[Aç]`; kasa işlemesi bugünkü yoldan |
| Sayı alanında metin ("8-12%") | aynen | "metin değer" rozeti; altında okunan sayılar düğme olarak `[8] [10] [12] [sil]` |
| Eski metin alanı dolu (`lifeExpectancy: '72 yıl'`) | aynen | Yeni sayı kontrolünün altında "eski not: 72 yıl" + `[sayıya çevir]` + `[notu sil]` |
| Yaş payları toplamı 103 | aynen | "toplam %103" + `[100'e tamamla]` (oransal); kendiliğinden düzeltme yok |

## 3. Birim gösterimi ve girdi denetimleri

### 3.1 Alan meta tablosu: `shared/gov-units.js` (yeni, saf)

`GOV_FIELDS` değişmez; birim, dönem, aralık, adım ve hazır değerler yanında ayrı bir dondurulmuş tablodadır:

```js
// 'bolum.alan' -> { unit, period?, min?, max?, step, big, presets?, rel?, input }
'econ.inflation': { unit: 'pct.rate', period: 'year', min: -100, max: 1000, step: 0.5, big: 5, presets: [2, 6, 15, 40, 100], input: 'stepper' },
'econ.debt':      { unit: 'money.stock', min: 0, step: 0.05, big: 0.25, rel: 'gdp', presets: [0.3, 0.6, 1.0, 1.5], input: 'stepper' },
```

Parada ve kişide `step`/`big` değerin oranıdır (bugünkü yuvarlanmış %5 adımı, `gov-model.js:938-953` ve `niceStep`); yüzde ve
sayıda mutlak adımdır. `rel` hazır değerin neye göre hesaplandığıdır. `stepRange`, `stepValue` ve `SHARE_PERCENT`
(`gov-model.js:919-953`) bu tablodan türetilir; iki ayrı doğruluk kaynağı kalmaz. Meta aralıkları yalnız yeni girişi sınırlar;
aralık dışındaki eski değer olduğu gibi yüklenir ve gösterilir.

### 3.2 Birim türleri

| Birim | Ekranda | Değişimin adı | Girdi |
| --- | --- | --- | --- |
| `money.stock` | para çipi `[₺]` | yüzde ("+%5") | adımlayıcı; kalemde ölçek çipleri `[Bin] [Mn] [Mr] [Tn]` |
| `money.year` | `[₺ /yıl]` | yüzde | aynı |
| `money.month` | `[₺ /ay]` | yüzde | aynı |
| `pct.rate` | sıfır merkezli gösterge, `%/yıl`, işaretli | puan ("+2 puan") | adımlayıcı |
| `pct.share` | 0-100 dolum çubuğu, `%` | puan | adımlayıcı ya da bölme çubuğu |
| `pct.tax` | 0'dan başlayan çubuk, `%` | puan | adımlayıcı |
| `people` | "12,4 Mn kişi" | yüzde | adımlayıcı; kalemde `[Bin] [Mn] [Mr]` |
| `per` | "/ 10 bin kişi", "/ 100 bin kişi" | sayı | adımlayıcı |
| `years`, `hours` | "yıl", "saat/gün" | sayı | adımlayıcı + hazır kartlar |
| `level` | bugünkü 6 bölmeli çubuk (`gov-dialog.js:864-895`) | basamak | çubuk |

Para gösterimi her yerde birimli: simge tutarın önünde ("₺12 Mn /yıl", "R12 Mn", "R$12 Mn"); kod, eski serbest ad ve yalnız
harften oluşan çok karakterli simge arkada ("12 Mn ZAR", "12 Mn kr"). Kural tek yerdedir (`gov-model.js withUnit`).
Kart kod taşıyor, para USD değil ve kur varsa altında soluk ikinci satır "≈ $300.000". Bebek ölümü yüzde olarak saklanır,
çip iki birimi birlikte yazar: "%4,5 · binde 45 (canlı doğum)".

### 3.3 Birimli adımlayıcı (tek bileşen, `public/js/gov-stepper.js`)

```
 Enflasyon                                      dikkat
 [ - ]   12,5   %/yıl   [ + ]      önce %10 (+2,5 puan)   (?)
```

- Tıklama küçük adım, Shift+tıklama büyük adım; basılı tutma (fare ya da dokunma) 600 ms sonra hızlanır (150 ms'de bir adım,
  10 adımdan sonra büyük adım). Klavye: oklar küçük, PageUp/PageDown büyük, Home/End sınır. Rol `spinbutton`,
  `aria-valuetext` birimli metin ("12,5 yüzde, yıllık").
- Değere tıklamak kalemi açar: `inputmode=decimal`, yalnız sayı. Para ve kişide ölçek çipleri; büyüklüğe göre biri seçili
  gelir. Bugünkü kısaltma okuma ("12 Mn", "1,5 Mr", `gov-model.js:82-100`) kutuda çalışır. Sayıya çevrilemeyen yazı
  saklanmaz; altında "yalnız sayı; açıklama için Not ekle" yazar (bölümün `extra` satırları).
- Sınıra gelen düğme pasifleşir, ipucu sınırı söyler ("en çok 100").
- Tıklamalar istemcide 600 ms birleştirilir (`gov-dialog.js:33` kalıbı): bir birleşmiş yazım tek geri al adımı.
- Boş alanda adımlayıcı yerine 3-5 hazır değer çipi (`gov.preset.<bölüm>.<alan>.<i>`); para hazırları GSYİH'ye (Y) ve
  nüfusa (N) göre hesaplanır. GSYİH yoksa para çipleri "önce GSYİH'yi girin" der.
- Bağ payı olan alanda kutuda her zaman etkin değer görünür. Kalemle yazılan değer görülen değerdir; istemci tabanı geriye çözer
  (`taban = yazılan - tesis payı - bağ payı`; çarpanlı alanda `yazılan / çarpan`; derecede basamak farkı) ve yanıt satırı
  "taban X olarak kaydedildi" yazar.

### 3.4 Bölme çubuğu (toplamı 100 olan paylar)

Yaş dağılımı (iki tutamaç), kentsel pay, yabancı sahiplik (tek tutamaç). Tutamaç `role=slider`, ok 1 puan, PageUp 10 puan; bir
tutamaç yalnız iki komşu payı oynatır, toplam bozulmaz. Hazırlar: yaş genç (42/55/3), dengeli (25/65/10), yaşlı (14/64/22).

### 3.5 Alan alan tablo

"Türetilmiş" sütunu: H = kartta boşsa hesaplanır ve "hesaplanan" rozetiyle, giriş olmadan gösterilir (kartta değer varsa elle
değer kazanır); B = bağlı ekonomide bağ payı alır (bölüm 4); Z = oyun tarihi ilerleyince stok olarak değişir; - = yok.
Para birimi `₺` örnektir; kartın kendi parası yazar.

| Alan | Birim | Girdi | Sınır | Hazır değerler | Türetilmiş |
| --- | --- | --- | --- | --- | --- |
| econ.gdp | ₺ /yıl | adımlayıcı | >= 0 | N × kişi başı {1.000, 8.000, 45.000} USD, kurla yerel | B (tesis), Z (B14 ile büyür) |
| econ.gdpGrowth | %/yıl | adımlayıcı | -100..1000 | -3, 0, 2, 5, 8 | B (B9-B12) |
| econ.inflation | %/yıl | adımlayıcı | -100..1000 | 2, 6, 15, 40, 100 | B (B3, B8) |
| econ.interestRate | %/yıl | adımlayıcı (±0,25 / ±2) | -100..1000 | 1, 5, 10, 25, 50 | - (kaldıraç) |
| econ.population | kişi | adımlayıcı | >= 0 | 5 Mn, 30 Mn, 120 Mn | Z (popGrowth) |
| econ.minWage | ₺ /ay | adımlayıcı | >= 0 | ortalama ücretin %40, 50, 60'ı | - (kaldıraç) |
| econ.avgWage | ₺ /ay | adımlayıcı | >= 0 | (Y / N / 12) × 0,5 / 0,8 / 1,2 | - (kaldıraç) |
| econ.budget | ₺ | adımlayıcı | sınırsız (eksi olabilir) | taban giderin 1, 3, 6 ayı | Z (kasa işlemesi) |
| econ.exports | ₺ /yıl | adımlayıcı | >= 0 | Y'nin %10, 25, 50'si | B (B4, B14) |
| econ.imports | ₺ /yıl | adımlayıcı | >= 0 | Y'nin %10, 25, 50'si | B (B5, B6, B14) |
| econ.tariff | % | adımlayıcı | 0..1000 | 0, 5, 10, 25 | - (kaldıraç) |
| econ.ownership | eski metin | salt okunur + `[sayıya çevir]` | 200 karakter | - | - |
| econ.debtLimit | ₺ | adımlayıcı | >= 0 | Y'nin %60, 90, 120'si | - |
| econ.debt | ₺ | adımlayıcı | >= 0 | Y'nin %30, 60, 100, 150'si | - (kalem varken "kaleme bölünmemiş") |
| econ.debtDue | ₺ /yıl | adımlayıcı | >= 0 | Y'nin %3, 8, 15'i | kalem varken gösterim H (5.2) |
| econ.laborForce | kişi | adımlayıcı | 0..nüfus | N'nin %45, 50, 55'i | Z |
| econ.employmentRate | % | adımlayıcı | 0..100 | 40, 55, 70 | H (`employed / laborForce`), B (B13) |
| econ.employed | kişi | adımlayıcı | 0..iş gücü | "hesapla" | H (`laborForce - unemployed - subsistence`), B, Z |
| econ.subsistence | kişi | adımlayıcı | >= 0 | iş gücünün %5, 20, 40'ı | Z |
| econ.unemployed | kişi | adımlayıcı | 0..iş gücü | iş gücünün %5, 10, 20'si | H (`laborForce - employed - subsistence`), B (B13), Z |
| econ.dependents | kişi | adımlayıcı | >= 0 | "hesapla" | H (`population × (age0to14 + age65plus) / 100`), Z |
| econ.foreignOwnership (yeni) | % (yabancı) | bölme çubuğu | 0..100 | 5, 20, 40 | - |
| econ.popGrowth (yeni) | %/yıl | adımlayıcı (±0,1 / ±1) | -10..10 | -0,5, 0,5, 1,5, 3 | - |
| welfare 21 derece | 6 basamak | çubuk | 6 basamak | bugünkü | B (tesis); stability, socialServices, education R kuralları (4.4) |
| welfare.workday | eski metin | salt okunur + `[sayıya çevir]` | 200 | - | - |
| welfare.ruralUrban | eski metin | salt okunur + `[sayıya çevir]` | 200 | - | - |
| welfare.literacy | % | adımlayıcı (±1 / ±10) | 0..100 | 50, 75, 90, 99 | B (tesis) |
| welfare.workHours (yeni) | saat/gün | kart seçimi + adımlayıcı (±0,5) | 4..16 | 6, 8, 10, 12 | - |
| welfare.urbanShare (yeni) | % (kentsel) | bölme çubuğu | 0..100 | 20, 45, 70, 90 | - |
| health.doctors | / 10 bin kişi | adımlayıcı (±0,5 / ±5) | >= 0 | 2, 10, 25, 40 | B (tesis) |
| health.hospitals | / 100 bin kişi | adımlayıcı (±0,1 / ±1) | >= 0 | 0,5, 2, 5 | B (tesis) |
| health.infantMortality | % · binde | adımlayıcı (±0,1 / ±1) | 0..100 | 0,3, 1, 3, 6 | B (tesis, B17) |
| health.lifeExpectancy | eski metin | salt okunur + `[sayıya çevir]` | 200 | - | - |
| health 9 derece | 6 basamak | çubuk | 6 basamak | bugünkü | B (tesis); malnutrition, epidemicRisk R kuralları |
| health.lifeYears (yeni) | yıl | adımlayıcı (±1 / ±5) | 20..100 | 55, 65, 72, 80 | - |
| people.age0to14/15to64/65plus | % | bölme çubuğu (iki tutamaç) | 0..100, toplam 100 | genç, dengeli, yaşlı | H (eksik tek pay `100 - öteki ikisi`) |
| currency | kod (ya da eski ad) | seçici (5.1) | 40 | sahip ülkenin parası | - |
| currencyNote | not | katlanır metin | 80 | - | - |
| baseIncome, baseExpense | ₺ /ay | adımlayıcı | > 0 | Y × {%15, 25, 35} / 12 | B (B14, B15) |
| loans[].cur | kod | çipler: kartın parası, USD, EUR, CNY, XDR, "diğer..." | liste | - | - |
| loans[].amount | kalemin parası | borç alma ve ödeme penceresinde adımlayıcı + çip; panoda salt okunur (K-F) | 0 < x < 1e18 | Y'nin %2, 5, 10'u (kurla) | Z (vadede düşer) |
| loans[].rate | %/yıl | çip + adımlayıcı (±0,25) | 0..100 | 2, 5, 10, 15 | - |
| loans[].due | tarih | çip (1, 5, 10, 30 yıl; oyun tarihine eklenir) + takvim | oyun tarihi | - | - |
| loans[].from | ülke ya da ad | çipler (IMF, Dünya Bankası, Eurobond, Yerel tahvil); başka ad için not | 80 | - | - |
| relations[].score | 0-10 | kaydırıcı (bugünkü) | 0..10 | - | - |
| regions[].level, security[] dereceleri | 6 basamak | 6 bölmeli çubuk (`select` yerine) | 6 basamak | - | - |
| events[].date | tarih | `type=date` (bugünkü) | - | yeni satıra oyun tarihi | - |
| extra, cabinet, parties, notes, events[].text | metin | metin (doğası gereği) | bugünkü | - | - |

Hesaplanan göstergeler (kartta alan yok, `calc.*`): işsizlik oranı ve dış ticaret dengesi (bugün var), toplam borç, borç/GSYİH,
tavan kullanımı, aylık faiz yükü, faiz/gelir, kişi başı GSYİH ve USD karşılığı, reel faiz (`interestRate - inflation`), alım
gücü (model açıkken).

## 4. Bağlantı ağı

### 4.1 Katmanlar ve hesap sırası

Saf işlev `econView(card, ctx)` (`shared/econ-link.js`); `ctx = { fx, gameDate }` ve bugünkü etki bağlamı:

```
1. Türetilmiş alanlar (H): yaş payı, çalışan/işsiz, istihdam oranı, bakmakla yükümlü
2. Tesis etkileri: applyEffects (shared/effects.js, değişmez)
3. Derece kaymaları: etkin derece = kırp(taban + trunc(etki) + off, 0..5)
4. Borç kimlikleri (B1, B2): her zaman, model kapalı olsa da
5. Anlık bağlar B3-B40, sabit sırayla (`LINK_ORDER`): ücret, nüfus yapısı -> ticaret -> enflasyon -> yatırım -> büyüme ->
   istihdam -> sağlık -> para akışı  (yalnız model açıkken)
6. Hesaplanan göstergeler (calc), derece hedefleri (eq) ve aylık net dökümü
```

Dönüş: `{ card, why: { 'bölüm.alan': { base, fac, links: [{ id, v }], off?, pinned?, value } }, calc, eq, money: { monthly,
parts } }`. Girdi değişmez; uygulanacak bir şey yoksa aynı nesne döner (v36 kalıbı). Bir bağ sürücüsü ve hedefi sayı olarak
varsa çalışır; yoksa `reason: 'noData'` ile atlanır, değer uydurulmaz. `pin` listesindeki alana bağ payı uygulanmaz (döküm
"sabitlendi" yazar); sürücü olarak etkin değeriyle okunmaya devam eder. Anlık katman sıralı ve döngüsüzdür.

### 4.2 Çapa ilkesi

- `gov:model { on: true }`: sunucu sürücülerin o anki etkin değerlerini `anc`'ye yazar, `price = 1`. Açılışta bütün kalıcı bağ
  payları sıfırdır. Tek istisna kur şokudur (B3-B5): referans komite genelidir (2.3.1); açılış anında sönmemiş bir şok varsa
  payı hemen görünür ve döküm bunu söyler.
- Bağ payı `k × (sürücü - çapa)` biçimindedir. Faiz 45'ten 50'ye çekilirse sapma 5 puandır; sapma sürdükçe etki sürer.
- Boş alan ilk kez dolunca (`gov:update`, `syncAnchors`) o değer denge sayılır: çapası yazılır, hiçbir şey oynamaz ve alan
  yazıldığı gibi görünür. Birlikte dolan alanlarda taban, değerler oturana kadar yeniden çözülür; ücret çapası ücret endeksine, kişi
  sayısının çapası nüfus endeksine bölünür; dolan alanın bandı sıçrarsa (faiz yazılınca faiz yükü) bant çapası aynı farkı koruyacak
  biçimde kayar. Listeye satır ekleme ya da silme ortalamayı değiştirir ama şok sayılmaz; çapa aynı farkı koruyacak
  biçimde kayar. Dolu bir değerin değişmesi sapmadır, çapaya dokunmaz.
- "Yeni denge" (`gov:model { rebase: true }`): ekrandaki etkin değerler tabana yazılır, çapalar güncele çekilir, `off` ve `slow`
  tabana katılıp silinir. Aylık net aynı kalır: ölçek, vergi toplama ve gümrük payı `baseIncome`'a, fiyat, nüfus ve risk payı
  `baseExpense`'e katılır, endeksler 1 olur. Kriz Masası "bu artık normal" der. Tek işlem, geri alınır.
- "Kapat" (`gov:model { on: false }`): `model` silinir, ekran tabana döner, kasa işlemesi model dışı yola geçer. Geri alınır.
  v49 (E-1): geçen zaman geri gitmez. GSYİH gibi gelir, gider, ücret ve dış ticaret tabanı da bugünkü fiyata çekilir (`closeModel`).
- Eski kartta açarken tek bilgi satırı, soru yok: "Açınca faiz, kur, gümrük ve dereceler birbirini etkiler; oyun tarihi
  ilerleyince GSYİH, nüfus ve dereceler kendiliğinden değişir. İç borç faizi aylık nete girer: aylık net X -> Y. Taban
  giderinize faiz dahilse düşürün."

### 4.3 Bağ tablosu

Gösterim: `dep` kartın parasının değer kaybı % (2.3.1; kart parası USD ya da kur yoksa 0). `di = i - anc.i`,
`dτ = tariff - anc.tar`, `h(x) = max(0, x - 10)`, `idx` derece sırası (0-5). `s = kırp(gdp_etkin / anc.gdp, 0.25, 4)` ekonomi
ölçeği; 0,25-4 sınırı gerçek büyümeye uygulanır (fiyat artışı sınırda takılmaz: `s = kırp(oran / price, 0,25, 4) × price`).
"Ne zaman" sütunu: A = anında (gösterimde, karta yazılmaz), T = oyun tarihi ilerleyince (sunucu yazar).

#### 4.3.1 Para, faiz ve kur bağları (B1-B17)

| Kimlik | Sürücü -> hedef | Formül | Tavan | Ne zaman | Model kapalıyken |
| --- | --- | --- | --- | --- | --- |
| B1 | Kur -> borç kaleminin yerel karşılığı | `yerel = amount × perUsd(kart) / perUsd(cur)` | - | A | çalışır |
| B2 | Kur -> dış faiz | `aylık = Σ amount × rate / 100 / 12`, yerel paraya B1 ile | - | A (gösterim), T (kasadan düşer) | çalışır |
| B3 | Kur şoku -> enflasyon | `+0,3 × dep` | ±30 puan | A (sönüm tarihle) | yok |
| B4 | Kur şoku -> ihracat | `× kırp(1 + 0,004 × dep, 0,5, 2)` | çarpan | A | yok |
| B5 | Kur şoku -> ithalat | `× kırp(1 - 0,003 × dep, 0,5, 1,5)` | çarpan | A | yok |
| B6 | Gümrük -> ithalat | `× kırp(1 - 0,005 × dτ, 0,5, 1,5)` | çarpan | A | yok |
| B7 | Gümrük -> gelir | `+ dτ / 100 × ithalat_etkin / 12` aylık | ±ithalat/12 | A, T | yok |
| B8 | Faiz -> enflasyon | `-0,25 × di` | ±15 puan | A | yok |
| B9 | Faiz -> büyüme | `-0,15 × di` | ±5 puan | A | yok |
| B10 | Enflasyon -> büyüme | `-0,05 × (h(π_etkin) - h(anc.pi))` | ±5 puan | A | yok |
| B11 | İstikrar -> büyüme | `+0,5 × (idx(stability) - anc.stab)` | ±2,5 puan | A | yok |
| B12 | Yolsuzluk -> büyüme | `-0,3 × (idx(corruption) - anc.cor)` | ±1,5 puan | A | yok |
| B13 | Büyüme -> işsizlik (Okun) | `Δu = -0,4 × (büyüme_etkin - anc.n.gdpGrowth)` puan: bağ payları, elle yazım ve tesis etkisi birlikte; `ΔU = laborForce × Δu / 100`; `unemployed + ΔU`, `employed - ΔU`, `employmentRate` aynı farkla | ±10 puan | A | yok |
| B14 | GSYİH -> vergi geliri ve ticaret | `gelir = baseIncome × s`; ihracat ve ithalat tabanı `× s` | s 0,25..4 | A | yok |
| B15 | Fiyatlar -> kamu gideri | `gider = baseExpense × price` | - | A (price T ile büyür) | yok |
| B16 | Faiz -> iç borç faizi | `aylık = econ.debt × i_etkin / 100 / 12` | i 0..100 | A, T | yok |
| B17 | Sağlık dereceleri -> bebek ölümü | `+0,1 × (malnutrition, sanitation, cleanWater'ın anc.lv'ye göre kötüleşen basamak toplamı - iyileşen)` | ±2 puan | A | yok |

#### 4.3.2 Öteki alanların bağları (B18-B40)

`Δ` sürücünün çapaya göre farkıdır: derecede basamak, sayıda puan ya da `%` (çapaya göre yüzde), listede ortalama. Aynı hedefe giden
küçük sürücüler tek bağda toplanır ve "Neden?" satırı yalnız değişenleri sayar ("Altyapı zayıfladı: demiryolu, enerji üretimi").

| Kimlik | Sürücü -> hedef | Formül | Tavan |
| --- | --- | --- | --- |
| B18 | Fiyatlar -> asgari ve ortalama ücret | `× model.wage` (4.6) | - |
| B19 | Asgari ücret -> ortalama ücret | `× (1 + 0,003 × Δ%)` | 0,7..1,5 |
| B20 | Ücretler -> enflasyon | `+0,1 × Δ%` (fiyat uyarlaması hariç) | ±5 puan |
| B21 | Tarım; enerji üretimi ve dağıtımı -> enflasyon | `-0,6 × (Δtarım + 0,5 × Δenerji)` | ±4 puan |
| B22 | Kara ulaşımı, demiryolu, enerji üretimi, enerji dağıtımı, iletişim -> büyüme | `+0,2 × ΣΔ` | ±2 puan |
| B23 | Okuryazarlık -> büyüme | `+0,05 × Δ` | ±1 puan |
| B24 | Yabancı sahiplik payı -> büyüme | `+0,03 × Δ` | ±1 puan |
| B25 | Çalışma saati, çalışma koşulları, geçimlik tarım payı, kentsel pay -> büyüme | `0,3 × Δsaat + 0,1 × Δkoşul - 0,04 × Δgeçimlik + 0,02 × Δkent` | ±1,5 puan |
| B26 | Bu yıl ödenecek borç -> büyüme | `-0,01 × Δ%` | ±1 puan |
| B27 | Asgari ücret -> işsizlik, çalışan, istihdam oranı | `+0,05 × Δ%` puan | ±3 puan |
| B28 | Liman, maden, imalat, tarım -> ihracat | `× (1 + 0,04 × ΣΔ)` | 0,5..1,5 |
| B29 | Dış ilişkiler ortalaması -> ihracat | `× (1 + 0,03 × Δ)` | 0,7..1,3 |
| B30 | Doktor, hastane, salgın riski -> bebek ölümü | `-0,1 × (0,04 × Δ%doktor + 0,04 × Δ%hastane - Δsalgın)` | ±1 puan |
| B31 | Beslenme, temiz su, salgın, sosyal hizmetler, doktor, hastane -> ortalama ömür | `0,3 yıl` her basamağa; doktor ve hastanede %25 bir basamak sayılır | ±5 yıl |
| B32 | İstikrar, bölge istikrarı, yolsuzluk, zorla çalıştırma, iki kaçakçılık, gümrük -> yabancı sahiplik | `2 × Δistikrar + 2 × Δbölge - Δötekiler - 0,1 × Δgümrük` | ±15 puan |
| B33 | Ömür, bebek ölümü, kıtlık riski, istikrar -> nüfus artışı | `0,03 × Δömür - 0,05 × Δbebek - 0,1 × Δkıtlık + 0,1 × Δistikrar` | ±1,5 puan |
| B34 | 15-64 yaş payı -> iş gücü, çalışan, işsiz, geçimlik | `× pay / çapa` | 0,5..1,5 |
| B35 | 0-14 ve 65+ payı -> bakmakla yükümlü olunan | `× pay / çapa` (kartta boşsa zaten yaş paylarından hesaplanır) | 0,5..2 |
| B36 | Nüfus, nüfus artışı, bakmakla yükümlü olunan -> kamu gideri | `× (0,7 × nüfus oranı + 0,3 × yükümlü oranı) × model.pop` | 0,25..4 |
| B37 | Devlet denetimi, yolsuzluk, kayıtlı istihdam -> vergi geliri | `× (1 + 0,01 × (2 × Δdenetim - Δyolsuzluk + 0,5 × Δkayıtlı))` | 0,7..1,3 |
| B38 | Yangın ve salgın riski -> kamu gideri | `× (1 + 0,01 × ΣΔ)` | 0,9..1,1 |
| B39 | Eğitim, çocuk işçiliği -> okuryazarlık (yavaş, T) | hedef `3 × Δeğitim - 1,5 × Δçocuk`; ay başında en çok 0,1 puan | ±10 puan |
| B40 | İhracat, ithalat -> büyüme | `+0,1 × x`; `x = ((ihracat - anc) - (ithalat - anc)) / anc.gdp × 100`. Tutarlar sabit fiyatlıdır: ölçek (B14), kur şoku (B4, B5) ve gümrük payı (B6) girmez, B28 ve B29 girer | ±2 puan |

B37'deki `Δkayıtlı`: kayıtlı çalışanın, açılıştaki (nüfusla büyüyen) iş gücüne oranının farkı. Payda bugünkü iş gücü değildir; iş gücü
artınca vergi geliri düşmez. Çalışan sayısı ve istihdam oranı ikisi de doluysa çapadan çok ayrılan okunur.

Bilinçli istisnalar (`UNLINKED`, bekçi testiyle sabit): borç tavanı (yalnız uyarı üretir) ve dört eski metin alanı (sayı kardeşleri
bağlıdır). Anlık bağ derece yazmaz; dereceler yalnız ay başında kurallarla oynar.

Hedef başına toplam tavan: enflasyon payları ±40, büyüme payları ±8, işsizlik oranı ±10 puan. Sonuç meta aralığında kalır.
Ticaret "sabit fiyatlı hacim" olarak yorumlanır (ekranda dipnot): değer kaybında ihracat artar, ithalat azalır; ithalat
faturasının büyümesi enflasyon payıyla (B3) gelir. Katsayılar tek tabloda (`LINKS`, `shared/econ-link.js`); test ve döküm
cümleleri oradan okunur.

### 4.4 Derece kuralları (R1-R15, oyun tarihi ilerleyince)

Bant sürücüleri (büyük kötü). Verisi olmayan bant çapa bandı sayılır (fark 0). `d_x = bant(şimdi) - anc.b.x`.

| Bant | 0 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- | --- |
| `inf` enflasyon % | <= 10 | <= 25 | <= 60 | <= 150 | > 150 |
| `un` işsizlik oranı % | <= 7 | <= 15 | <= 25 | > 25 | |
| `cash` kasa | net >= 0 ya da kasa >= 12 aylık açık | 3-12 ay; ya da kasa eksi ama net >= 0 | < 3 ay ya da kasa eksi ve net < 0 | | |
| `wage` alım gücü `W = (avgWage / anc.wage) / price` | >= 0,9 | >= 0,75 | >= 0,6 | < 0,6 | |
| `debt` faiz / gelir % | <= 10 | <= 25 | <= 50 | > 50 | |

`inf` ve `un` sınırları `NUMBER_BANDS` (`gov-model.js:825-832`) ile aynı renk ve uyarıyı verir. `tr()` sıfıra doğru yuvarlar.

Her kuralda `eq = kırp(tr(Σ ağırlık × fark), -2, 2)`. Fark: bantta `d_x`, derecede basamak, listede ortalama. Ağırlığı yarım olan
sürücüde tek basamak hedefi oynatmaz; iki neden birlikte ya da iki basamak oynatır. Küçük şok bu yuvarlamada söner.

| Kimlik | Hedef (yön) | Sürücüler (ağırlık) |
| --- | --- | --- |
| R1 | `welfare.stability` (iyi) | `cash` (-1), `inf`, `un`, `wage`, `debt` (-0,5); bölge istikrarı (+1), güvenlik personelinin morali (+1); kıtlık, uyuşturucu ve insan kaçakçılığı (-0,5); çalışma koşulları, sosyal hizmetler, devlet denetimi (+0,5) |
| R2 | `health.malnutrition` (kötü) | `wage`, `inf`, kıtlık riski (+0,5); sosyal hizmetler (-0,5) |
| R3 | `welfare.socialServices` (iyi) | `cash` (-1) |
| R4 | `welfare.education` (iyi) | `cash` (-0,5) |
| R5 | `health.epidemicRisk` (kötü) | karantina (-1); kent sağlığı, temiz su, konut (-0,5); doktor ve hastane (%50 azalış +0,5) |
| R6 | `welfare.corruption` (kötü) | yargı, devlet denetimi (-0,5); güvenlik kurumlarının siyasallaşması (+1) |
| R7 | `welfare.drugTrafficking` (kötü) | sınır güvenliği (-1), yargı (-0,5), güvenlik kurumlarının etkinliği (-1) |
| R8 | `welfare.humanTrafficking` (kötü) | sınır güvenliği, yargı (-0,5); `wage` (+0,5) |
| R9 | `welfare.workingConditions` (iyi) | asgari ücret (her %20 için +1, en çok 2); çalışma saati (saat başına -0,5); `un` (-0,5) |
| R10 | `welfare.forcedLabour` (kötü) | yargı (-1), insan kaçakçılığı (+0,5) |
| R11 | `health.childLabour` (kötü) | `wage` (+0,5), eğitim (-0,5) |
| R12 | `health.famineRisk` (kötü) | tarım (-1), su dağıtımı (-0,5) |
| R13 | `health.cleanWater` (iyi) | su dağıtımı (+1) |
| R14 | `health.housing` (iyi) | kentsel pay (her 10 puan için -1), `cash` (-0,5) |
| R15 | `health.fireRisk` (kötü) | konut (-1) |

Derece -> derece zinciri döngüsüzdür (test). Ay başında bütün kurallar aynı andaki durumdan okunur; kural sırası sonucu değiştirmez.

Hareket kuralı: oyun tarihi bir takvim ayı başını (ayın 1'i) her geçişinde her kuralın `off` değeri `eq`'ya bir basamak
yaklaşır. `off` -2..+2, etkin derece 0..5'e kırpılır. Böylece 30 kez "+1 gün" ile bir kez "+1 ay" aynı basamakları verir.
Ekranda anlık görünen: hedef ve yön ("İstikrar: Orta, hedef Düşük: ay başında bir basamak iner; nedenler: enflasyon bandı,
kasa").

### 4.5 Aylık net

```
gelir     = baseIncome × s × vergi toplama                   (B14, B37; model kapalıysa baseIncome; GSYİH boşsa s yerine price)
gider     = baseExpense × price × nüfus × risk               (B15, B36, B38; model kapalıysa baseExpense)
tesis     = Σ tesis neti (shared/economy.js:141-146, değişmez)
gümrük    = B7                                               (model kapalıysa 0)
iç faiz   = B16                                              (model kapalıysa 0)
dış faiz  = Σ kalem aylık faizi, kurla yerel paraya (B2)    (her zaman; kuru eksik kalem dışarıda)
aylık net = gelir - gider + tesis + gümrük - iç faiz - dış faiz
```

Model kapalı ve kalemsiz kartta `ownerMonthly` bugünkü `baseIncome - baseExpense + tesis`tir (aynı kod yolu). Ekranda net bir
döküm çubuğudur: artıda gelir, tesis, gümrük; eksi tarafta gider, iç faiz, dış faiz.

### 4.6 Oyun tarihi ilerleyince (sunucu)

Yer: `settlePlan` (`server/ops-gov.js:330-369`) model açık ya da kalemli kart için yeni saf işlev `settleCard`
(`shared/econ-time.js`) çağırır; öteki kartlar bugünkü yoldan geçer. `commitSettleOnDate` aynı işlemde yazar; tek geri al adımı.
Tarih geri giderse hiçbir şey değişmez; 3660 gün tavanı ve kasa sınırı kuralı korunur. Kur tablosuna tarih ilerlerken yazılmaz
(şok sönümü hesaplanır, 2.3.1).

Aralık takvim ayı sınırlarından alt adımlara bölünür. Her alt adımda (gün sayısı `d`), adımın başındaki durumdan:

1. `econView` (anlık bağlar, o günün kur şoku sönümüyle).
2. Kasa: aylık net bugünkü gün bölüştürme ve artık taşımasıyla (`shared/economy.js:199-244`); satıra `src` dökümü.
3. Borç kalemleri: `due <= adım sonu` olan kalemin anaparası o anki kurla kasadan düşer, kalem silinir, satır `loan.kind = due`.
   Kendiliğinden yeniden borçlanma yok. Kuru eksik kalemin faizi ve vadesi işlenmez; sonuçta `skippedLoans` döner.
4. Model açıksa GSYİH: `f = kırp((1 + g/100) × (1 + π/100), 0,5, 3) ^ (d/365)` (g, π etkin); `econ.gdp` sayıysa `× f`.
5. Model açıksa fiyat: `price × (1 + kırp(π, -50, 1000)/100) ^ (d/365)`.
6. Model açıksa ve `popGrowth` sayıysa nüfus: `population`, `laborForce`, `employed`, `unemployed`, `subsistence`, `dependents`
   (yalnız sayı olarak saklananlar) `(1 + pg/100) ^ (d/365)` ile ölçeklenir.
   Nüfus artışı etkin değerdir (B33). Aynı çarpan `model.pop`'a işlenir (nüfus alanı boş olsa da).
   Ücret endeksi `model.wage` alışılmış enflasyonla (`anc.pi`) büyür; ay başında fiyatlarla arasındaki oranın 1/12'sini kapatır.
   Sapma yokken alım gücü sabit kalır; enflasyon alışılmışın üstündeyse alım gücü düşer ve yeni bir düzeyde durur.
7. Model açıksa ay başı geçildiyse dereceler: R1-R15 (4.4) ve okuryazarlığın yavaş payı (B39).
8. Özet: değişen alanların `[önce, sonra]` çiftleri `model.last`'e (en çok 12). Kasa gibi `econ.gdp` ve nüfus için de elle
   yazım eğilimi (`prev`) düşer (`addToTreasury` kalıbı, `server/ops-gov.js:142-155`).

Para tutarları sonlu ve `|x| < 1e18`, öteki sayılar `|x| < 1e15` denetiminden geçer; geçmeyen kart bugünkü gibi atlanır ve
bildirimde sayılır. `skippedLoans` de bildirimde ülke ve kod adıyla söylenir.

### 4.7 İşlem anında sunucu yazımları

| İşlem | Yetki | Yazdığı | Tek işlemde ek |
| --- | --- | --- | --- |
| `gov:update` (bugünkü) | Kriz Masası | alanlar | Kur tohumlama (2.3.2). İşlem düzeyinde `customCurrency: { code, name, nameEn?, symbol?, perUsd? }`: yamada kartın parası olarak seçilen kurgusal parayı aynı işlemde kur tablosuna ekler (karta yazılmaz). `model: { on: true }` bağlı ekonomiyi açar |
| `fx:update` (yeni, `server/ops-fx.js`) | Kriz Masası | `settings.fx` | `{ rates?: { KOD: perUsd \| null }, pair?: { a, b, x }, shock?: { code, pct }, rebase?: KOD, custom?: { add \| remove } }`; `rates` ve `pair` kur ayarı, `shock` kur şoku (2.3.1) |
| `gov:loan` (yeni) | Kriz Masası | `loans`, kasa, defter | `take`: kalem + kasaya kurla yerel karşılık + satır. `record`: yalnız kalem (senaryo kurulumu). `repay`: kısmi ya da tam, o anki kurla kasadan; kalan, paranın ondalık basamağına yuvarlanır (JPY 0, KWD 3, kurgusal 2), en küçük birimin yarısının altında kalan sıfır sayılır ve kalem kapanır. `remove` ("Kaydı sil", K-F): yalnız kalem; kasa ve defter değişmez. Kalemin faiz, vade, alacaklı ve not değişikliği düz `gov:update` |
| `gov:model` (yeni) | Kriz Masası | `model` | `on`, `off`, `rebase`, `pin`, `unpin` |
| `session:update` tarih | Kriz Masası | tarih | 4.6 |

Çift ayarı "1 A = x B": A oynar, B sabit: `perUsd(A) = perUsd(B) / x`; A USD ise B oynar: `perUsd(B) = x`. Şok "v %" (eksi =
değer kaybı): `perUsd = perUsd / (1 + v/100)`. USD satırında şok düğmesi yoktur (taban). `take` iki kuru da ister (kartın parası
ve kalem parası); biri tohumlanamıyorsa düğme pasif ve "kur belirle" bağlantısı. Kasa yetmiyorsa `repay` uyarır ama engellemez.

### 4.8 Kullanıcının örneği, sayılarla (kurgusal)

Kart parası TRY, `perUsd(TRY) = 40`, kalem `{ cur: 'USD', amount: 100000, rate: 6 }`, model açık.

- Yerel karşılık `100000 × 40 = 4.000.000 ₺`; aylık faiz `100000 × 0,06 / 12 = 500 $ = 20.000 ₺`.
- Kriz Masası kur tahtasında TRY'ye "-%20" basar: `perUsd = 40 / 0,8 = 50`. Hiçbir kutuya yazı yazılmadı.
- Anında: yerel karşılık `5.000.000 ₺` (+%25; genel kural `d / (100 - d)`), aylık faiz `25.000 ₺`, borç/GSYİH artar; `dep = 20`:
  enflasyon `+6` puan (geçici), ihracat `× 1,08`, ithalat `× 0,94`; enflasyon 10'u aşıyorsa büyüme B10 ile düşer, işsizlik B13
  ile artar.
- +1 ay: kasadan `25.000 ₺` dış faiz düşer (dökümde "dış faiz 25.000 ₺ (500 $)"); fiyat endeksi yüksek enflasyonla büyür,
  alım gücü düşer; bant değiştiyse ay başında istikrar bir basamak iner.
- 180 gün sonra kur şokunun enflasyon payı yaklaşık yarıya iner (`dep ≈ 10,6`).

### 4.9 Kararlılık

- Anlık katman sıralı ve döngüsüzdür; derece kaymaları ve fiyat endeksi yalnız tarih ilerleyince değişir.
- Zaman katmanında kur kendiliğinden hareket etmez; kurun da içinde olduğu pekiştiren döngü yoktur.
- İstikrar -> büyüme -> işsizlik -> istikrar bandı: `off` ±2'de durur, ayda en çok bir basamak; tek yönlü, salınım yok.
- Küçük şok söner: bir derece bir basamak kötüleşince 24 ayda en çok üç başka derece birer basamak, büyüme ve enflasyon en çok 1 puan
  oynar; geri çevrilince 24 ay içinde bütün dereceler geri gelir (30 derece × 3 profil, `test/v39-bag-tam.test.js`). Kasa ve GSYİH
  stok olduğu için aradaki fark kalır.
- Kasa eksi -> istikrar -> büyüme -> GSYİH -> gelir -> kasa: kriz senaryosu; GSYİH yıllık çarpanı en az 0,5, `off` ±2; Kriz
  Masasına bugünkü "Kasa N ayda biter" uyarısı.
- Otomatik merkez bankası (faizi kendiliğinden değiştiren kural) yoktur: faiz oyuncuların ve Kriz Masasının kararıdır.

## 5. Dövizli borç ve borç göstergeleri

### 5.1 Hesap

```
conv(a, A, B)    = a × perUsd(B) / perUsd(A)                     perUsd(USD) = 1; biri yoksa null ("kur yok")
yerel(L)         = conv(L.amount, L.cur, C)                      C kartın parası
toplamBorç       = econ.debt (yoksa 0) + Σ yerel(L)              kuru eksik kalem dışarıda; toplam "eksik" işaretli
dövizliPay       = Σ_{L.cur ≠ C} yerel(L) / toplamBorç
borç/GSYİH %     = toplamBorç / gdp_etkin × 100
tavanKullanımı % = toplamBorç / debtLimit × 100
aylıkDışFaiz     = Σ conv(L.amount × L.rate / 100 / 12, L.cur, C)
faiz/gelir %     = (aylıkDışFaiz + iç faiz) / gelir × 100
```

Ton eşikleri (`NUMBER_BANDS` kalıbı): `calc.debtRatio [60, 100]`, `calc.debtLimitUse [80, 100]`, `calc.interestToIncome
[10, 25]`.

### 5.2 Bu yıl ödenecek

Kalem yoksa `econ.debtDue` (bugünkü). Kalem varsa hesaplanan satır: `econ.debtDue (elle) + Σ_{oyun tarihi <= due < +365 gün}
yerel(L) + 12 × aylıkDışFaiz (+ 12 × iç faiz, model açıksa)`; döküm elle girilen tabanı ayrıca gösterir, adımlayıcı tabanı
oynatır. Kalem yoksa eski kartta ekrandaki her sayı bugünküyle aynıdır.

## 6. "Neden değişti" açıklaması

1. Neden? sayfası: her kadran, karo satırı ve adımlayıcıda `(?)` (`gov.why.<bölüm>.<alan>`). Örnek:

```
Enflasyon  %31,25                                  (yön: kötü)
  Kriz Masası tabanı             %20,00
  Tesis etkisi (2 tesis)         +1,00
  Kur %20 değer kaybetti         +6,00   geçici, 6 ayda yarıya iner
  Faiz 5 puan yükseldi           -1,25
  Toplam bağ payı tavanı (±40)   aşılmadı
  Neyi etkiler: büyüme (B10), fiyat endeksi, alım gücü, istikrar (ay başında)
  [Sabitle] [Yeni denge]
```

   Satırlar `LINKS` tablosundaki iki dilli cümle şablonlarından üretilir (`{dep}`, `{di}` yer tutucuları). Satırların toplamı
   değere eşittir. Derece satırında kayma ve hedef: "Zamanla -1 (enflasyon bandı kötüleşti, kasa bandı kötüleşti)". "Neyi
   etkiler / neyden etkilenir" listesi aynı tablodan okunur (ayrı bağ haritası çizilmez).
2. Tarih ilerleme özeti: `model.last` ve kalem dökümünden bildirim (`eco-notify.js` kalıbı): "31/03/2026: Türkiye kasa
   -₺4,1 Mn (dış faiz ₺2 Mn), İstikrar Orta -> Düşük, GSYİH +%1,2". Kriz Masası bütün kartlarınkini, delegasyon kendi kartınınkini görür.
3. Kasa defteri: tarih satırında `src` kalemleri; borç satırında işlem, tutar, kur.
4. Kur bildirimi: bir para %5'ten fazla oynarsa herkese şokta "ZAR %10 değer kaybetti", kur ayarında "ZAR kuru yeniden
   belirlendi: 1 $ = 18 R". Yabancı para kalemi olan kartın delegasyonuna ve Kriz Masasına ikisinde de ayrıca "dış borç yükü
   +%11,1" (B1 ve B2 her zaman güncel kurla).
5. Kaldıraç önizlemesi: `econView` yamalı kartla çalıştırılır, en etkili üç fark düğmenin yanında yazar ("Faiz oranı +0,25 puan: aylık
   net -₺1,2 Mr, enflasyon -0,06 puan, büyüme -0,04 puan"), fazlası "ve n değer daha" ile Neden? sayfasında açılır. Ayrı formül yazılmaz.
6. Neden? sayfasında yediden çok etki varsa ilk beşi açık, kalanı toplamıyla katlıdır; "Neyden etkilenir / Neyi etkiler" adları o değerin
   sayfasını aynı pencerede açar, "Geri" döner.

## 7. Ekranlar

### 7.1 Kriz Masası: kurulum (kart yokken)

Bugünkü üç profil ekranı (`gov-dialog.js:1244-1276`) üç tıklık kuruluma dönüşür (`public/js/gov-setup.js`); her adım atlanabilir:

1. Para birimi: sahip ülkenin parası seçili gelir ("Türk lirası ₺, 1 $ = 40 ₺"); `[değiştir]` seçiciyi açar. Devlet öğesi
   kartında öneri "Kurgusal para oluştur".
2. Ülke tipi × büyüklük: v38'in üç profil kartı (`gov.profile.<p>`; kart artık ülkeyi hemen doğurmaz, tipi seçer) ×
   `[Küçük 5 Mn] [Orta 30 Mn] [Büyük 120 Mn]`. Seçim yaklaşık 60 alanı
   tutarlı doldurur: nüfus, GSYİH (nüfus × kişi başı USD hazırı × kur), taban gelir/gider (GSYİH payı), kasa, borç, ticaret,
   ücretler, iş gücü, yaş yapısı, enflasyon, faiz, gümrük, nüfus artışı ve bugünkü derece profilleri. Kur yoksa tutarlar USD
   ölçeğinde önerilir ve ekranda yazar.
3. İnce ayar: 6 ana gösterge (GSYİH, enflasyon, işsizlik, borç/GSYİH, istikrar, kasa) adımlayıcı olarak; `[Bitti]`.

Bağlı ekonomi açık doğar (`model` yazılır, çapalar o anki değerler). Hazırlar "örnek başlangıç; istediğiniz gibi değiştirin"
diye yazar. "Bitti" hepsini tek `gov:update` ile gönderir (yamada `model: { on: true }`, kurgusal para seçildiyse işlemde
`customCurrency`): tek işlem, tek geri al adımı. Doğrudan "Bitti" orta gelirli, orta büyüklükte ve sahip ülkenin parasıyla kurar.
"Excel'den al" ve "Boş başla" kalır.

### 7.2 Kriz Masası: Durum ekranı

- Manşet kadranları: Kasa (aylık net oku), İstikrar, GSYİH (büyüme), İşsizlik, Enflasyon + yeni Borç/GSYİH ve Kur ("1 $ = 40
  ₺", değişim oku). Bugünkü `data-stat` adları korunur; yeniler `debtRatio`, `fx`.
- Kaldıraç şeridi: Faiz, Gümrük, asgari ve ortalama ücret (adımlayıcı, doluysa), Kur şoku (`[-%20] [-%10] [-%5] [+%5] [+%10]`)
  ve yanında sessiz "Kuru belirle" (tahtaya götürür), `[Borç al]`. Her biri önizleme ipuçlu (6.5).
- Aylık net döküm çubuğu (4.5).
- Borç panosu (7.4).
- Grup karoları: v37 karoları + her grubun altında "Eksik: N" çipi (`gov.missing.<grup>`); açılınca boş alanlar hazır değer
  çipleriyle. Kriz Masası Durum ekranından ayrılmadan kartı doldurur. Hesaplanan alan "hesaplanan" rozetiyle, girişsiz.
- Bağlı ekonomi şeridi: kapalıysa `[Aç]` (4.2 bilgi satırıyla), açıksa `[Yeni denge] [Kapat]`.

### 7.3 "Tüm veriler" sekmeleri

Sayı alanları kutu olarak açılmaz: konu karolarında okunur değer, birim, `[-][+]`, kalem ve "?"; kutu yalnız kaleme basınca açılır (Enter ya
da dışarı tıklama yazar, Esc vazgeçer). Her sekmede yalnız ilk karo açık gelir, kapalı karoda ilk iki değer yazar. Görünen değer etkin
değerdir, farklıysa altında "taban %8" yazar; kalemle yazılan değer görünen değer olur. Boş satır hazır çipleriyle.
"Yalnız dolu alanlar" ve "+ Alan ekle" kalır; yeni sayı alanı doluysa eski metin alanı "+ Alan ekle"de çıkmaz, yeni kart dört
eski metin alanını hiç doğurmaz. Sekme başında para birimi ve kur tek çip: `[ZAR · 1 $ = 18,4 R]`. Liste derecelerinde (`regions`,
`security`) `select` yerine 6 bölmeli çubuk.

### 7.4 Borç panosu (Ekonomi > Borç grubu)

```
 Borç / Debt
 Toplam 3,84 Mr ₺   GSYİH'nin %58'i (iyi)   dövizli pay %48
 [■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■■░░░░░░|]  tavan 4,5 Mr (kullanım %85, dikkat)
 Aylık faiz 9,2 Mn ₺ · bu yıl ödenecek 110 Mn ₺
 ┌ IMF - Liman kredisi ─────────────────────────┐ ┌ Eurobond ──────────────────────┐
 │ [USD] 100 Mn   ≈ 4,0 Mr ₺                     │ │ [XDR] 250 Mn   kur yok          │
 │ faiz [-] %6 [+] /yıl  vade 30 Haz 2033 (2 yıl)│ │ toplama girmedi [kur belirle]   │
 │ aylık faiz ≈ 20 Mn ₺       [öde] [kaydı sil]  │ │              [öde] [kaydı sil]  │
 └───────────────────────────────────────────────┘ └─────────────────────────────────┘
 Kaleme bölünmemiş borç: 2,0 Mr ₺  [-][+]
 [ + Yeni borç al ]   [ + Var olan borcu kaydet ]
```

"Yeni borç al" penceresi yazısızdır: para çipleri, tutar çipleri (GSYİH'nin %2, 5, 10'u, kurla) ya da adımlayıcı, faiz çipleri,
vade çipleri, alacaklı çipleri. "Öde": `[%10] [%25] [Tamamı]` ya da adımlayıcı. "Kaydı sil" onay ister ve "kasaya dokunmaz"
der (K-F). Kalemin tutarı panoda adımlayıcı değildir; borç alma ve ödemeyle değişir. Kart parası `legacy` ise pano "Önce para birimini
listeden seçin" der.

### 7.5 Para birimi seçici (`public/js/currency-picker.js`)

`gov.currency` artık düğmedir (yan panelin odak isteği `gov-card.js:99` aynı adla çalışır). Arama kutusu (kod, TR/EN ad, simge,
takma ad, ülke adı); gruplar: Önerilen (sahip ülke), Komitede kullanılanlar (kuru yanında), Bölgeler; satırda kur ya da "kur
yok" rozeti; `[+ Kurgusal para oluştur]`. Kurgusal para: ad TR, ad EN (boşsa TR), 1-4 karakter simge, kod (adından `Q` ile
başlayan boş kod önerilir, değiştirilebilir), kur tek adımlayıcı "1 $ = [x]" ve hazırlar `[= 1 $] [0,5] [10] [100] [1000]`.
"Oluştur ve seç" kart parası için tek işlemdir (`gov:update` + `customCurrency`, 4.7), tek geri al adımıdır; kurulumda seçim
"Bitti"ye kadar bekler. Arama kutusunda Enter: yazı tek bir paraya eşleşiyorsa (`matchCurrencyName`) o kod seçilir ("lira" yazan
kur ve borç bağlarını yanlışlıkla kapatmasın), eşleşmiyorsa bugünkü gibi serbest ad yazılır. Serbest ad düğmesi
(`gov.currency.custom`) her durumda vardır.

### 7.6 Kur tahtası (Dünya paneli, yeni "Kurlar / Exchange rates" sekmesi, `public/js/fx-panel.js`)

```
 Kurlar / Exchange rates          Başlangıç: <kaynak>, <tarih>. Oyundaki kurlar komitenin kurgusudur.
 TRY  Türk lirası      1 $ = 50,0 ₺    ▼ -%20 (önce 40)   şok payı %20 (sönüyor)   kullanan: 1 ülke, 0 kalem
      Kuru belirle (sessiz)          [-] 1 $ = 50 ₺ [+]
      Kur şoku (ekonomiyi sarsar)    [-%20] [-%10] [-%5] [+%5] [+%10] [+%20] [Özel]      [Yeni denge]
 EUR  Euro             1 € = 1,09 $    ─                                       kullanan: 4 ülke, 2 kalem
 MGA  Madagaskar ariarisi  kur yok  [Resmi başlangıç kuru: 1 $ = 4.370 Ar]  [Kur belirle]
 Çevirici:  [100.000] [USD v] ⇄ [TRY v] = 5.000.000 ₺
 Çift ayarı (sessiz): 1 [TRY v] = [-] 0,0182 [+] [EUR v]     (soldaki para oynar)
```

Tahtanın başında iki eylemin farkı tek notta yazar (K-B). Sabit kur bağı olan parada satırın içinde bağ notu durur (K-E).
Gösterim kuralı: sayı 1'den büyük kalacak yönde yazılır ("1 $ = 50 ₺", "1 € = 1,09 $"). Satırdaki "kullanan" sütunu ve şok
düğmesinin ipucu etkiyi tıklamadan önce söyler ("-%10: Türkiye dış borcu +%11,1"). Her kartın para çipine tıklamak küçük açılır
pencere verir ("1 $ = 50 ₺, son değişim -%20") ve `[Kurlar]` bağlantısı. Delege ve gözlemci tahtayı salt okunur görür.

### 7.7 Delege (delegasyon)

Kendi kartında Durum ekranının aynısı, salt okunur: kadranlar, döküm çubuğu, borç panosu, Neden? (sunucunun ürettiği `why`
dökümü, v36 `eff` kalıbı), tarih ilerleme özeti. Döküm çubuğunda tesisler tek toplamdır (9.5). Kaldıraç, hazır çip, kalem, Eksik çipi, "Aç/Kapat/Yeni denge" yoktur. Başka
ülkelerin kartında öteki izleyici kuralı. Kur tahtası salt okunur.

### 7.8 Gözlemci ve öteki izleyici

Etkin değerler, birimler, kur tahtası. Neden? dökümü, `model`, bağ payları, kalem dökümü (ekonomi gizliyse kalemler de)
gitmez. Sunum kipi ve "gözüyle bak" aynı kuralı izler.

### 7.9 Telefon (genişlik <= 720 px)

Pencereler tam ekran sayfa; adımlayıcı düğmeleri en az 44 px; hazır çipler iki satıra sarar; basılı tutma hızlanması dokunmada
çalışır; Neden? alt çekmece; kur tahtası tek sütun kart listesi, şok düğmeleri satırın altında ikinci sıra; borç kalemleri alt
alta; bölme çubuğu tutamaçları 44 px dokunma alanı. 375 px genişlikte hiçbir düğme kesilmez, yatay kaydırma yoktur.

### 7.10 `data-field` adları (yeni, kararlı)

| Ad | Öğe |
| --- | --- |
| `gov.currency` | para birimi düğmesi (eski adı korunur) |
| `gov.currency.search`, `gov.currency.opt.<KOD>`, `gov.currency.custom`, `gov.currency.adopt`, `gov.currency.new` | seçici |
| `gov.preset.<bölüm>.<alan>.<i>`, `gov.scale.<bölüm>.<alan>.k\|M\|B\|T` | hazır çip, ölçek çipi |
| `gov.split.people.age.0\|1`, `gov.split.welfare.urbanShare`, `gov.split.econ.foreignOwnership` | bölme çubuğu |
| `gov.legacy.<bölüm>.<alan>.adopt\|clear`, `gov.text.<bölüm>.<alan>.<i>` | eski metin çevirme, metin değerden sayı seçimi |
| `gov.loans.<k>.cur\|amount\|rate\|due\|from\|note\|repay`, `gov.loans.take`, `gov.loans.record`, `gov.loan.ok` | borç |
| `gov.edit.<bölüm>.<alan>`, `gov.<bölüm>.<alan>`, `gov.val.<bölüm>.<alan>`, `gov.scale.<bölüm>.<alan>.full` | kalem, açık kutu, okunur değer, "tam" çipi |
| `gov.lever.<alan>.up\|down\|more`, `gov.lever.fx.<-20\|-10\|-5\|5\|10>` | kaldıraç şeridi |
| `gov.why.<bölüm>.<alan>`, `gov.why.go.<düğüm>`, `gov.why.back`, `gov.pin.<bölüm>.<alan>`, `gov.model.on\|off\|rebase`, `gov.missing.<grup>` | açıklama ve model |
| `fx.rate.<KOD>.up\|down\|exact`, `fx.shock.<KOD>.<pct>`, `fx.ref.<KOD>`, `fx.conv.*`, `fx.pair.*`, `fx.tab` | kur tahtası |
| `gov.setup.cur`, `gov.setup.size.<s\|m\|l>`, `gov.setup.tune.<gösterge>.down\|up`, `gov.setup.done`; ülke tipi `gov.profile.<rich\|middle\|fragile>` | kurulum |

Var olan adlar (`gov.step.*`, `gov.row.*`, `gov.edit.*`, `gov.exact.*`, `gov.<bölüm>.<alan>`, `gov.<bölüm>.<alan>.<derece>`,
`gov.profile.*`, `gov.blank`) aynı öğelere bağlı kalır; `s33_hukumet.py` ve `s34_etki.py` değişmeden geçer. Kurulumun tip seçimi
bu yüzden ayrı bir ad almaz: `gov.profile.<p>` tipi seçer, büyüklük seçilmediyse orta sayılır.

## 8. Excel'den alma uyumu

- "Currency / Para birimi" satırı ve tutarlardaki para sözcükleri `matchCurrencyName` ile koda eşlenir (sıra: tam kod, sayısal
  kod, tek anlamlı simge `€ -> EUR`, `₺ -> TRY`, `$ -> USD`, takma ad). Tek anlamlı eşleşme kod yazar; değilse bugünkü gibi serbest
  ad.
- `currencyOther` tutarları (`shared/gov-import.js:719-735`): iki para da kod ve kurları (oturumda ya da `seed`) varsa kartın
  parasına çevrilir, uyarı "X tutarı kurla çevrildi"; değilse bugünkü gibi metin.
- "Exchange rate / Kur" satırı bugünkü gibi `currencyNote`'a gider; "1 ZAR = 0.054 USD" kalıbına uyuyorsa ön izlemede "kura
  uygula" önerisi çıkar (yazmaz; Kriz Masası tıklar).
- Eski metin alanları: tek anlamlı sayı yeni sayı alanına ("72 years" -> `lifeYears 72`), ötekiler eski metin alanına gider.
  Aralık ("53-55 Years") bilgi kaybolmasın diye metin kalır.
- Borç kalemleri Excel'den alınmaz (biçim belirsiz); `econ.debt` bugünkü gibi dolar.
- Sayı alanındaki tanınmayan değer bugünkü gibi metin olarak alınır ve ekranda "metin değer" rozetiyle çevrilmeyi bekler.
- Testler (`test/v35-xlsx.test.js:341-350, 464-465, 526-535, 614`) yalnız eşlemenin başarılı olduğu durumlar için bilinçli
  güncellenir; eşlenemeyen durumun bugünkü sonucu aynı kalır.

## 9. Gizlilik

| Veri | Kriz Masası | Delegasyon | Öteki izleyici, gözlemci |
| --- | --- | --- | --- |
| `settings.fx` | yazar | okur | okur |
| `currency` | yazar | okur | okur (bugünkü gibi) |
| `loans` | yazar | okur | ekonomi gizli değilse okur; gizliyse düşer (`SECTION_EXTRA_KEYS.econ`) |
| `model` | ham kart | gitmez | gitmez |
| Etkin değerler | istemci hesabı | sunucu `viewOfGov` | sunucu `viewOfGov` |
| Neden? dökümü (`why`), aylık net dökümü (`money`), göstergeler (`calc`), son tarih özeti (`last`) | istemci hesabı | sunucu ek alanı (`eff` gibi) | gitmez |
| Kasa defteri (`src`, `loan`) | okur | okur | gitmez (defter zaten gitmez) |
| Tarih özeti bildirimi | hepsi | kendi kartı | gitmez |
| Kur bildirimi | okur | okur (+ kendi borç yükü) | okur (yalnız kur) |

Kurallar:

1. `viewOfGov` (`shared/visibility.js:501-514`) sırası: `redactGov` -> `applyEffects` -> `econView` -> `model` silinir. Gizli
   bölümdeki sürücü kopyada yoktur, bağı `noData` ile atlanır; öteki izleyici gizli ekonominin izini bağ payından okuyamaz. Bunun
   bedeli bilinçlidir: gizli bölüm sürücüsü olan bir değer öteki izleyicide Kriz Masasındakinden farklı görünebilir.
2. Ham karttan hesaplanmış derece kaymaları (`off`) uygulanır; bunlar o derecenin kendi değeridir, nedeni gitmez. Zamanla
   değişen stoklar (GSYİH, nüfus) tabana yazıldığı için görünür; nedenleri gitmez.
3. Kur ya da oyun tarihi değişince `server/realtime.js` önceki ve sonraki kur tablosunu karşılaştırır, o parayı kullanan (kartın
   parası ya da kalem parası) kartların delege görünümünü yeniden üretir (önbellek kart başına iki sınıf: delegasyon, öteki).
   Kartlar `r.changed.govs`'a eklenmez: o liste her kartı Kriz Masasına tam kopya gönderirdi ve geri al onu üretmez.
4. `fx:update`, `gov:loan`, `gov:model` yalnız Kriz Masası (`ADMIN_ONLY` kalıbı, `server/ops-gov.js:25`).
5. Delegasyonun aylık net dökümünde `money.parts.fac` sahibin bütün tesislerinin toplamıdır, delegasyonun göremediği tesisler
   dahil. Bilinçli karar: kasa gerçekte bu tutarla değişir ve dökümün toplamı ekrandaki nete eşit kalır. Gizli tesisin adı, yeri
   ve tek tek rakamı gitmez (v36 `eff` "öteki" toplamıyla aynı düzey).

## 10. Geri al

- Her yazım tek işlemdir ve tek geri al adımıdır: `gov:update` (kur tohumlaması ve kurgusal para dahil), `fx:update`, `gov:loan`, `gov:model`,
  oyun tarihi ilerletme (tarih, kartlar, kasa, defter, kalemler birlikte).
- Adımlayıcı ve şok düğmesi tıklamaları 600 ms birleştirilir; şoklar çarpımla (iki kez -%10 tek bir -%19 şokudur).
- `server/undo.js` kartları anahtarla, ayarları anahtar başına karşılaştırır; `fx` için ek iş yalnız `SETTING_NAMES` adıdır.
- Sabitle ve Yeni denge geri alınır; Kapat geri alınınca `model` aynen döner.

## 11. Şablon, yedek, kayıt noktası

- `server/template.js pickSettings` `fx`'i taşır (`rates`, `custom`; `was` düşer). Kart sıfırlama listesine (`:43`)
  `model.last` eklenir; `loans`, `model.anc`, `price`, `off`, `pin` senaryonun parçası olarak kalır.
- Kayıt noktası (`roundContent`) ve otomatik yedek (`server/backup.js`) kur tablosunu da taşır: alan adı `fx`, yalnız doluyken
  yazılır. Geri dönüşte kartlar, kalemler ve kur birlikte gelir; `fx` taşımayan eski kayıtta bugünkü kur kalır. Kayıt
  noktasından şablon da o kaydın kurunu alır.
- Proje içe aktarma: `settings` ve `govs` zaten taşınıyor; yeni anahtarlar beyaz listelere girdiği sürece geçer. Her yükleme yolu için gidiş-dönüş testi şarttır (`server/db.js`, `server/template.js`, `server/routes.js`,
  `server/backup.js`, `server/snapshots.js`).

## 12. Sınırlar ve bilinçli olarak yapılmayanlar

1. Kur kendiliğinden hareket etmez (serbest kur kayması, rastgele dalgalanma yok); her değişim Kriz Masasının kararıdır.
2. Oyunda yürüyen sabit kur bağı (peg) yok; bağlı para elle oynatılır. `PEGS` yalnız başlangıç kurunu verir (2.2).
3. Taban para USD'dir ve değiştirilemez; USD'nin kendisine şok verilemez, USD kullanan kartta kur şoku bağları sıfırdır. "1 TRY
   = x EUR" gibi her çift çeviricide ve çift ayarında vardır.
4. Kur geçmişi ve grafiği yok; yalnız son değişim (`was`).
5. Otomatik merkez bankası yok.
6. Borç anaparası vadede tek seferde ödenir; taksitli (doğrusal) ödeme yok; vadesi gelen kalem kendiliğinden yenilenmez.
7. Tesise para birimi alanı yok (`docs/SPEC-v35.md:332`); tesis sahibinin biriminde sayılır.
8. Ülkeler arası ikili ticaret akışı yok; ihracat ve ithalat ülke toplamıdır.
9. Bağ haritası çizimi yok; Neden? sayfasındaki "neyi etkiler / neyden etkilenir" listesi var.
10. Katılım oranı, işsizlik oranı ve geçimlik payı için yeni girdi alanı yok; kişi sayıları kalır, hazır çipler oransal öneri verir.
11. Komite geneli "model şiddeti" ayarı yok; katsayılar `LINKS` tablosunda.
12. Eski metin alanları kendiliğinden sayıya çevrilmez; sayı kutusuna yeni metin girilmez (Excel yolu hariç).
13. Gizli bölümün bağ payı öteki izleyiciye hesaplanmaz (9.1).
14. Delegelere kaldıraç yok; taraf ya da delege başına kota yok (`loans` 40 kalem kart başına veri tavanıdır).
15. v39 kaydının v38 ile açılması desteklenmez.
16. Bayrak görseli yok (Windows bayrak emojisi çizmez); seçicide ülke kodu çipi.

## 13. Uygulama aşamaları ve dosya sahipliği

Taraf/parti dosyalarında çalışan öteki ajanla çakışmamak için `party*`, `faction*`, `server/ops-party.js`, `shared/party.js` ve
`shared/visibility.js` içindeki `markPartyRows` bölgesine dokunulmaz. `shared/visibility.js` değişikliği yalnız `viewOfGov`
işlevidir ve Aşama 2'de, parti işi depoya girdikten sonra yapılır. Her uygulayıcı yalnız kendi sütunundaki dosyaları
değiştirir; başkasının dosyasını yalnız içe aktarır. Her aşama kendi testleri yeşil olmadan bitmez.

### Aşama 1 (3 paralel uygulayıcı)

| Uygulayıcı | İçerik | Dosyalar (yalnız bunlar) |
| --- | --- | --- |
| U1 Veri ve sunucu | İlk teslim (ilk gün): `GOV_FIELDS`'e 5 yeni alan. Sonra para listesi ve başlangıç kurları; `loans`, `model`, ledger satır alanları normalize; anahtar sırası; gizlilik listesi; `settings.fx` normalize ve `TYPED_SETTINGS`; `fx:update`, `gov:loan`, `gov:model`; kur tohumlama; `session:update` fx reddi; undo adı; şablon | `shared/currencies.js` (yeni), `shared/gov.js`, `server/ops-helpers.js`, `server/ops-fx.js` (yeni), `server/ops-gov.js` (yalnız yama listeleri ve yeni işlemler; `settlePlan`'a dokunmaz), `server/ops.js` (kayıt), `server/undo.js`, `server/template.js`; testler `test/v39-para-birimi.test.js`, `test/v39-veri.test.js`, `test/v39-sunucu.test.js`, güncellenen `test/v35-gov-cekirdek.test.js`, `test/v17-sablon-cekirdek.test.js` |
| U2 Birimli giriş | Meta tablosu; birimli adımlayıcı, hazır çipler, ölçek çipleri, bölme çubuğu, metin değer rozeti; `stepRange`/`stepValue` meta'dan; "Tüm veriler" sekmeleri; Durum karolarında Eksik çipi; liste dereceleri çubuğa; yüzde/puan yazımı | `shared/gov-units.js` (yeni), `public/js/gov-stepper.js` (yeni), `public/js/gov-model.js`, `public/js/gov-dialog.js`, `public/css/gov.css`; testler `test/v39-birim.test.js`, güncellenen `test/v35-gov-arayuz.test.js`, `test/v36-arayuz-model.test.js`, `test/v37-ulke-durumu.test.js` |
| U3 Bağ motoru (saf) | İlk teslim: `shared/fx.js` (`normalizeFx`, `currencyInfo`, `conv`, `refEffective`, `depreciation`, `applyShock`, `solvePair`). Sonra `econView`, `LINKS`, `RULES`, bantlar, döküm şablonları; `settleCard` (alt adımlı zaman katmanı) | `shared/fx.js` (yeni), `shared/econ-link.js` (yeni), `shared/econ-time.js` (yeni); testler `test/v39-kur.test.js`, `test/v39-bag.test.js`, `test/v39-zaman.test.js` |

U2'nin ihtiyaç duyduğu yeni alanlar U1'in ilk teslimiyle, U1'in ihtiyaç duyduğu `shared/fx.js` U3'ün ilk teslimiyle gelir.
Veri biçimi bu belgede sabittir; U3 karta ve `settings.fx`'e bu belgedeki biçimle yazılmış nesneler üzerinden çalışır.

### Aşama 2 (3 paralel uygulayıcı, Aşama 1 birleştikten sonra)

| Uygulayıcı | İçerik | Dosyalar (yalnız bunlar) |
| --- | --- | --- |
| U1 Entegrasyon | Kasa işlemesinde `settleCard` dalı; `ownerMonthly` model ve kalem dalı (kapalı kart yolu aynı); `viewOfGov` sırası ve `why`; kur değişince etkilenen kartların görünümü; Excel eşleme ve çevrim | `server/ops-gov.js` (`settlePlan`, `planSettleOnDate`, `commitSettleOnDate`), `shared/economy.js`, `shared/visibility.js` (yalnız `viewOfGov`), `server/realtime.js`, `server/ops-fx.js`, `shared/gov-import.js`, `public/js/io/gov-import-ui.js`; testler `test/v39-zaman-sunucu.test.js`, `test/v39-gizlilik.test.js`, `test/v39-yukleme-yollari.test.js`, güncellenen `test/v35-xlsx.test.js` |
| U2 Kart ekranları | Para seçici, kurulum, kaldıraç şeridi ve önizleme, aylık net döküm çubuğu, borç panosu ve pencereleri, Neden? sayfası, bağlı ekonomi şeridi, yeni kadranlar, uyarılar (`statusWarnings`: borç tavanı, faiz/gelir, kur yok, kuru eksik kalem), telefon düzeni | `public/js/gov-dialog.js`, `public/js/gov-model.js`, `public/js/currency-picker.js` (yeni), `public/js/gov-setup.js` (yeni), `public/js/gov-loans.js` (yeni), `public/js/gov-why.js` (yeni), `public/css/gov.css`; testler `test/v39-arayuz.test.js`, güncellenen `test/v38-dunya-profil.test.js` |
| U3 Kur tahtası ve çevre | Kur tahtası, çevirici, çift ayarı, para çipi açılır penceresi; Dünya paneli sekmesi ve çapa karşılığı sıralaması; yan panel ve tesis panelinde birimli para; tarih özeti ve kur bildirimleri; duman senaryosu | `public/js/fx-panel.js` (yeni), `public/js/world-panel.js`, `public/js/panels/gov-card.js`, `public/js/panels/economy-item.js`, `public/js/eco-notify.js`, `public/css/world.css`, `tools/duman/senaryolar/s39_kurborc.py` (yeni); testler `test/v39-kur-arayuz.test.js` |

### Aşama 3 (tek uygulayıcı): kabul

Tam test, üç duman senaryosu, bayt uyumu fikstürleri, ölçüm, telefon görünümü (375 px), kullanıcı yardım metni ve bu
belgeye `FX_SEED` kaynağı ve tarihinin yazılması. Bulunan hata, dosyanın sahibine (Aşama 2 sütunu) döner.

## 14. Kabul ölçütleri

1. v35-v38 biçiminde oturum dosyaları (testte üretilen fikstürler) yükle, normalize et, kaydet sonrası bayt bayt aynıdır;
   `settings.fx`, `loans`, `model` ve yeni alanlar yoktur.
2. Ülke ekranında hiçbir sayı alanı serbest metin kutusu olarak açılmaz; her sayı alanında birim ve dönem kutunun dışında
   görünür; kalem kutusu sayı dışı yazıyı saklamaz.
3. Para birimi listeden seçilir: TR ve EN adla, simgeyle, ülke adıyla bulunur; sahip ülkenin parası önerilir; seçim karta kodu
   yazar ve aynı işlemde kuru tohumlar.
4. Kur tahtasında her çift kuru tutarlıdır (`conv(conv(a, A, B), B, A) = a`, göreli 1e-9); "1 A = x B" yalnız A'yı oynatır.
5. Bölüm 4.8'deki örnek birebir: kur 40 -> 50 ile yerel borç 5.000.000 ₺, aylık faiz 25.000 ₺, enflasyon +6 puan, ihracat
   ×1,08, ithalat ×0,94; +1 ay sonra kasadan 25.000 ₺ dış faiz düşer ve defter satırında `src.fxi` yazar.
6. Bağlı ekonomi açıldığı an (sönmemiş kur şoku yokken) ekrandaki hiçbir değer değişmez.
7. Her etkin değerin Neden? dökümünün satır toplamı ekrandaki değere eşittir.
8. Model kapalı ve kalemsiz kartın kasa işlemesi bugünküyle aynı sonucu verir (aynı tutar, satır, artık).
9. 30 kez "+1 gün" ile bir kez "+1 ay" aynı derece basamaklarını, sürekli değerlerde göreli 1e-6 içinde aynı sonucu verir.
10. 10 yıllık sabit girdi benzetiminde değerler sınırlı kalır, enflasyon işareti en çok bir kez değişir, `off` ±2'de durur.
11. Öteki izleyiciye `model`, `why`, defter gitmez; gizli ekonomide `loans` ve ondan türeyen toplamlar gitmez; gizli sürücülü bağ
    `noData` olur.
12. Her yazım tek geri al adımıdır; geri al kur, kasa, defter, kalemler ve tarihi birlikte döndürür.
13. Delege hiçbir yeni işlemi çağıramaz; delege ekranında kaldıraç, hazır çip ve kalem yoktur.
14. Yeni her görünür metnin TR ve EN karşılığı vardır (meta tablosu ve para listesi için tam kapsama testi).
15. 375 px genişlikte kur tahtası, borç panosu, kurulum ve adımlayıcılar kesilmeden ve yatay kaydırmasız kullanılır.
16. Ölçüm: 600 kart (her biri model açık, 20 kalem) için 3660 günlük tek ilerletme sunucuda 1 sn'nin altında; kur değişikliğinde
    görünüm yeniden üretimi 100 ms'nin altında. En kötü durumda (her kartın parasında sönmekte olan kur şoku) ilerletmenin tavanı
    2 sn'dir (K-D; `test/basarim/v39-zaman-basarim.test.js`).
    Alt adımlar bağ motorunu dökümsüz çalıştırır (`simOf`); motor kart başına bir kez kurulur.
17. Tam test yeşil; `s33_hukumet.py`, `s34_etki.py` değişmeden ve `s39_kurborc.py` geçer.

18. Öksüz alan yok: 66 alanın ve dış ilişkiler, bölge istikrarı, güvenlik kurumları listelerinin her biri bir bağda ya da kuralda
    yer alır; istisna yalnız `UNLINKED` listesidir. Kriz Masasının değiştirdiği her alan en geç iki ay içinde başka bir değeri oynatır
    (kasa eşikle: kaç aylık açığa yettiği değişince).
19. Küçük şok söner ve geri çevrilince dereceler geri gelir (4.9).
20. Üç hazır profil × üç büyüklük müdahalesiz 60 ay ilerletilince zengin ve orta gelirli ülkede hiçbir derece oynamaz; kırılgan ülkede
    kasa bir yıl içinde eksiye düşer, istikrar ve sosyal hizmetler birer basamak iner, hiçbir değer saçmalaşmaz. Her profilin borç
    tavanı borcunun üstündedir.
21. Boş alanı doldurmak ve listeye satır eklemek hiçbir değeri oynatmaz; "Yeni denge" ekrandaki değerleri ve aylık neti korur.

## 15. Test listesi

Saf modüller:

- `test/v39-para-birimi.test.js`: kodlar benzersiz ve 3 büyük harf; TR ve EN ad dolu; `minor` 0/2/3; `countries` kodları
  `countries-50m.geojson`'da var; çıkarılan kodlar yok, XDR var; `seed` ya yok ya pozitif; `FX_SEED` tarih ve kaynak taşır;
  arama "rand", "Güney Afrika", "south africa", "₺", "ırak" beklenen kodu ilk sırada verir; `matchCurrencyName` çok anlamlıda
  `null`; sahip ülke önerisi.
- `test/v39-kur.test.js`: `normalizeFx` sınırları, USD yazılmaz, boş tablo yazılmaz, 16 KB tavanı, kurgusal kod listeyle
  çakışamaz; çapraz kur ve gidiş-dönüş; çift ayarı; şok formülü; `refEffective` 0 günde `ref`, 180 günde geometrik orta; art
  arda şokta `ref` birikimi; `currencyInfo` dört türü.
- `test/v39-bag.test.js`: her türetme formülü; her bağın değeri ve tavanı (`LINKS`'ten tablo güdümlü); hedef toplam tavanları;
  açılışta payların sıfırı; `pin`; `noData`; DAG sırası; Neden? satır toplamı; model kapalıyken yalnız B1, B2 ve türetmeler;
  4.8 örneği.
- `test/v39-bag-tam.test.js`: 14.18-14.21 (öksüz alan ve etki bekçileri, çevrimsizlik, sönme, profil benzetimi, boş alanın dolması).
- `test/v39-inceleme-a4.test.js`: B13, B37, B40 yönleri; yıllar sonra dolan alan ve bant çapaları; nüfus boşken gün ve ay eşitliği; tutar yazımı.
- `test/v39-zaman.test.js`: kalemsiz, model kapalı kartta `settleCard` yok (yol ayrımı); faiz gün gün ve ay toplamı aylık faize
  eşit; vadede anapara o anki kurla; kuru eksik kalem `skippedLoans`; GSYİH, fiyat, nüfus çarpanları ve kırpmaları; R1-R15 ve
  ay başı kuralı; 30 × 1 gün = 1 × 30 gün; 10 yıllık benzetim; `model.last` en çok 12.
- `test/v39-birim.test.js`: meta tablosu her sayısal alanı kapsar; `stepRange`/`stepValue` meta ile aynı; hazır değerler Y ve
  N'den doğru; yüzde/puan yazımı TR ve EN; bölme çubuğu toplamı 100, "100'e tamamla" oransal; eski metinden sayı çıkarma
  ("72 yıl" -> 72, "%80 yerli" -> yabancı 20, "8-12%" -> [8, 10, 12]); kalem kutusu metni reddeder, "12 Mn" okur.

Veri ve sunucu:

- `test/v39-veri.test.js`: yeni alanlar yalnız doluyken; anahtar sırası; `prev` sonda; `loans` ve `model` sınırları ve bozuk
  girdi; ledger `src` ve `loan`; v35-v38 kart ve oturum fikstürleri bayt bayt.
- `test/v39-sunucu.test.js`: `gov:update` kod seçince tohumlama aynı işlemde, kuru olan kodda tohumlama yok; `fx:update`
  doğrulama ve `ref/refAt/was`; `session:update` içindeki `fx` reddi; `gov:loan take/record/repay` (kasa, defter, kur yokken
  `take` reddi); `gov:model on/off/rebase/pin`; reddedilen istek oturumu bayt bayt aynı bırakır; delege yetkisizliği; her biri
  tek geri al adımı.
- `test/v39-zaman-sunucu.test.js`: tarih ilerletme kartlar, kasa, defter, kalemler tek adım; tarih geri giderken değişiklik yok;
  3660 gün tavanı; altın test (model kapalı, kalemsiz kart bugünküyle aynı). Ölçüm (kabul 16) seri aşamadadır:
  `test/basarim/v39-zaman-basarim.test.js`.
- `test/v39-kararlar.test.js`: K-A, K-B, K-C, K-E, K-F. `test/v39-a3-sunucu.test.js`: kayıt noktası ve yedekte kur, tohumlama
  yolları, `customCurrency`, kısmi ödeme yuvarlaması.
- `test/v39-gizlilik.test.js`: öteki izleyiciye `model`/`why` gitmez; gizli ekonomide `loans` ve borç göstergeleri gitmez;
  gizli sürücülü bağ `noData`; gizli ekonomiyle ve onsuz öteki izleyici görünümü aynı bağ paylarını verir; delegasyon `why` alır.
- `test/v39-yukleme-yollari.test.js`: oturum dosyası, şablon, proje, yedek, kayıt noktası gidiş-dönüşünde yeni alanlar düşmez.
- `server/realtime.js`: kur değişince o parayı kullanan kartların görünümleri gönderilir, kullanmayanlar gönderilmez.
- Güncellenen: `test/v35-xlsx.test.js` (eşleme ve çevrim; eşlenemeyen durum aynı), `test/v35-gov-cekirdek.test.js` (econ 23,
  welfare 26, health 14), `test/v17-sablon-cekirdek.test.js` (`fx` taşınır, `model.last` sıfırlanır).

Arayüz (`data-field` ile):

- `test/v35-gov-arayuz.test.js` bilinçli güncellenir: `typeIn('gov.currency', 'Pula')` yerine seçicinin serbest ad yolu
  (`gov.currency.custom`) aynı `{ currency: 'Pula' }` yamasını üretir; kutu metni kabul etmez (ayrıştırıcı içe aktarmada
  test edilir).
- `test/v39-arayuz.test.js`: seçicide arama ve seçim `currency: 'ZAR'`; eski adı benimseme; hazır çip tek `gov:update`; Shift
  büyük adım; ölçek çipi; Eksik çipi boş alanları açar; kurulum üç tık ve tek geri al; borç penceresinde hiç yazı yazmadan
  "Yeni borç al"; Neden? satırları; kaldıraç önizlemesi; delege görünümünde kaldıraç yok.
- `test/v39-kur-arayuz.test.js`: şok düğmesi tek `fx:update`; çift ayarı; çevirici; "kur yok" satırı; salt okunur delege tahtası.
- `test/v36-arayuz-model.test.js`, `test/v37-ulke-durumu.test.js`: `FIELD_GROUPS`, `ECON_GROUPS`, `FIELD_DIRECTION` yeni
  alanları tam bir kez kapsar (yön: `lifeYears` iyi, `popGrowth`, `workHours`, `urbanShare`, `foreignOwnership` nötr).
- `test/v38-dunya-profil.test.js`: profil yaması para birimi taşıyabilir; Dünya karosu `fx` okur.

Duman: `s39_kurborc.py`: kart kur (TUR, TRY önerisi, Orta × Orta), 100.000 USD borç al, TRY'ye -%20 şok, Neden?'de "Kur" satırı,
+1 ay ilerlet, defterde dış faiz satırı, borç panosunda 5.000.000 ₺, geri al. `s33_hukumet.py`, `s34_etki.py` değişmeden geçer.

## 16. Birleştirme kararları (iki öneri çeliştiğinde)

| Konu | `tasarim-arayuz.md` | `tasarim-model.md` | Seçilen ve gerekçe |
| --- | --- | --- | --- |
| Kur tablosunun yeri | yeni üst koleksiyon `s.fx` | `settings.fx` | `settings.fx`: herkese zaten gider, geri al anahtar başına karşılaştırır, beş yükleme yoluna yeni koleksiyon eklemek gerekmez |
| Kur gösterimi | 1 birim = x USD, çapa değiştirilebilir | 1 USD = x birim | `perUsd`, taban sabit USD: piyasa alışkanlığı ("1 $ = 40 ₺"); çapa değiştirme yalnız yazımı değiştiriyordu, bir kavram daha eklemeye değmez. Gösterimde sayı 1'den büyük kalacak yön seçilir |
| Kur şoku referansı | para başına `ref`, yalnız "Yeni denge" ile | kart başına geçici çapa, tarih ilerleyince yazılır | Para başına `ref` + hesaplanan sönüm (yarılanma 180 gün): tek yer, tarih ilerlerken tabloya yazım yok, şok kendiliğinden söner |
| Serbest kur kayması | yok | ihraççının enflasyonuyla kayar | Yok: ihraççı ataması, USD enflasyonu ve pekiştiren döngü getiriyordu; kur Kriz Masasının ana kaldıracı kalır |
| Borç listesi adı ve sınırı | `loans`, 40, dizin | `debts`, 20, `k` kimliği | `loans` (`econ.debt` ile karışmaz), 40, `k` kimliği (sıra değişince "Öde" hedefi kaymaz) |
| Anapara ödemesi | vadede tek seferde | vadeye doğrusal | Vadede tek seferde: anlatması kolay; kısmi ödeme "Öde" ile |
| Borç işlemleri | tek `gov:loan` | `gov:borrow` + `gov:repay` | Tek `gov:loan` (`take`, `record`, `repay`): "var olan borcu kaydet" senaryo kurulumu için şart |
| Bağ modelinin kapsamı | yalnız kur geçişi (aşama 6) | 22 bağ, 8 derece kuralı, endeksler | Kullanıcı "bütün veriler birbirini etkilesin" dedi; model önerisi alındı ama sadeleştirildi: 17 bağ, 5 derece kuralı, tek endeks (`price`), `nom` yerine GSYİH oranı |
| Derece hareketi | yok | baskı birikimi (`press`, farklı süreler) | Ay başında bir basamak: `press` alanı yok, Kriz Masası "ay başında iner" diye okur |
| Yeni girdi alanları | 4 metin kardeşi | 4 metin kardeşi + katılım, işsizlik oranı, geçimlik payı, yabancı pay, nüfus artışı | 4 metin kardeşi + `popGrowth`: her yeni oran alanı doldurulacak bir alan daha ve elle/türetilmiş çatışması demekti |
| Giriş bileşeni | birimli adımlayıcı + hazır çip | kaydırıcı ağırlıklı | Adımlayıcı + hazır çip (tek bileşen); kaydırıcı yalnız toplamı 100 olan paylarda (bölme çubuğu) |
| Sayı kutusunda metin | yeni metin saklanmaz | belirsiz | Saklanmaz; eski metin yüklenir ve tek tıkla çevrilir |
| Kur ekranı yeri | Dünya paneli sekmesi | üst çubukta yeni pencere | Dünya paneli sekmesi: üst çubuğa yeni düğme eklenmez |
| Bağ haritası | ipucu listesi | 10 düğümlü şema | Liste (Neden? içinde): çizim bileşeni gerekmez |
| Delegasyonun `model`'i | - | delegasyon okur | Gitmez; delegasyon sunucunun `why` dökümünü alır (v36 `eff` kalıbı) |
| Model şiddeti ayarı | - | isteğe bağlı | Yok: bir ayar daha |
| Ölçüm hedefi | - | 300 ms | 1 sn: 600 kart × 121 alt adım gerçekçi bütçesi |

### 16.1 Uygulama sırasında verilen kararlar

| Karar | İçerik | Madde |
| --- | --- | --- |
| K-A | Kullanılan kodun kuru yoksa gömülü başlangıç kuru aynı işlemde yazılır; yükleme yazmaz | 2.3.2 |
| K-B | Kur ayarı (`rates`, `pair`) sessizdir, kur şoku (`shock`) ekonomiyi sarsar; borç yükü ikisinde de güncel kurla | 2.3.1, 4.7, 7.6 |
| K-C | Para değerlerinin sınırı 1e18, öteki sayılar 1e15 | 2.4.2, 2.5, 4.6 |
| K-D | Tarih ilerletme en kötü durumda en çok 2 sn | 14.16 |
| K-E | Resmi 1:1 sabit kurlu beş para (PAB, BTN, FKP, GIP, SHP) bağlı olduğu paranın kuruyla tohumlanır | 2.2, 12.2 |
| K-F | Borç kalemi `gov:update` ile silinmez, parası ve tutarı değişmez; "Kaydı sil" `gov:loan remove` | 2.4.2, 4.7, 7.4 |
| Aşama 3 | Kayıt noktası ve otomatik yedek kur tablosunu taşır | 11 |
| Aşama 3 | Kurgusal para oluştur ve seç tek işlem (`customCurrency`) | 4.7, 7.5 |
| Aşama 3 | Kısmi ödemede kalan, paranın ondalık basamağına yuvarlanır | 4.7 |
| Aşama 3 | Delegasyonun aylık net dökümü gizli tesisleri yalnız toplam olarak sayar | 9.5 |
| Adlar | Ülke tipi `gov.profile.<p>`; duman senaryosu `s39_kurborc.py` (senaryo adı bekçisi `sNN_[a-z]+.py` ister) | 7.10, 15 |
| Aşama 4 | Bütün alanlar bağlı: 17 bağ -> 40, 5 derece kuralı -> 15. Küçük sürücüler tek başlıkta toplanır; ücretler alışılmış enflasyonu izler; kamu gideri nüfusla büyür; kasa bandının istikrardaki ağırlığı 1 | 4.3.2, 4.4, 4.6 |
| Aşama 4 | Kurulum 62 alanı, 30 derecenin hepsiyle doldurur (bağların verisi eksik kalmasın); kırılgan ülkede faiz %12, borç tavanı GSYİH'nin %110'u | 7.1 |
| Aşama 4 | Tutarda kısaltma 1 milyondan başlar ("$100.000", "₺4 Mn"); binin üstünde kuruş yazılmaz. "B" (Bin) yalnız girişte okunur | 3, 7 |
| Çipler | Tahtada şok çipleri altılı ve "Özel"; kaldıraç şeridinde beşli | 7.2, 7.6 |

## 17. Başlangıç kurlarının kaynağı ve tarihi

- Kaynak: U.S. Treasury, Treasury Reporting Rates of Exchange; kayıt tarihi 30 Eylül 2026 (`FX_SEED`). Okunduğu gün 15 Aralık 2026;
  okunan adres ve satırlar `docs/denetim/v39-2026-12-15/fx-kaynak.txt`'tedir. Aynı ülkede iki satır varsa 30 Eylül 2026 tarihli
  satır alındı.
- 155 paranın 144'ü (USD = 1 dahil) bu kaynaktan, 5'i resmi sabit kur bağından (`PEGS`, K-E) tohumlanır. KYD'nin kaynakta kendi
  satırı vardır (0,82).
- Kaynakta olmayan altı para kursuz başlar: AWG, KPW, MOP, VED, XDR, XPF. Ekranda "kur yok" yazar, Kriz Masası tahtadan belirler.
- Kurlar depoda gömülüdür; çalışma anında ağ yoktur. Kaynağın sonraki sürümü yeni oturumları etkiler, eski oturumun kuru kaymaz.
