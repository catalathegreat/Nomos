# SPEC-v36: ikonların ülkeye etkisi, otomatik hasar ve daha sade arayüz

Kurgusal oyun modu, zararsız. Zorby Map, Model BM kriz komiteleri için kurgusal kriz haritası; zararsız eğitim yazılımı.

Dal `v36-etki` (master bf40b3c üstünde). Keşif raporları: `docs/denetim/v36-2026-12-14/` (`etki.md`, `hasar.md`,
`ekonomi-ux.md`, `arayuz-genel.md`). Bu belge onların kararlarını birleştirir; çelişkide bu belge geçerlidir.

## 0. İstek

Kullanıcı 14 Aralık 2026'da iki şey istedi; ikisini de sormadan sonuna kadar yapmamı söyledi:

1. Uygulamanın ve v35 özelliklerinin bütün arayüzü daha kullanıcı dostu, oyun havasında ve basit olsun; kullanıcıyı
   yormasın.
2. Haritadaki ikonlardan hangisinin ekonomik getiri ya da götürü sağladığı, hangisinin istikrar gibi kart bilgilerini
   nasıl etkilediği bulunabilsin. İkon hasar alınca ya da silinince bu etki kendiliğinden kalksın. Örnek: istikrarı
   artıran kamu kurumu hasar alınca ya da yok edilince istikrar düşsün. Tersine, ekonomiye zarar veren ya da istikrarı
   düşüren bir şey hasar alınca ya da yok edilince olumsuz etkisi de kalksın. Hepsi otomatik.

v35'in iki bilinçli sınırı kalkıyor: "tesisler dereceleri değiştirmez" ve "savaş tesise kendiliğinden hasar vermez".

## 1. Temel karar: etki karta yazılmaz, hesaplanır

- Kartta Kriz Masasının yazdığı değer **taban** olarak kalır ve hiç ezilmez.
- Görünen değer **etkin** değerdir: `etkin = taban + Σ (etki × durum çarpanı)`. Kayıtta saklanmaz, her gösterimde aynı
  saf modülle (`shared/effects.js`) hesaplanır.
- Sonuç: ikon silinince, katman silinince, hasar alınca, yok edilince, sahibi değişince, Ctrl+Z'de ve kayıt noktasına
  dönüşte etki ek kod olmadan doğru çıkar. Kart dosyası, `gov:*` işlemleri ve kart boyutu değişmez.

## 2. Veri

### 2.1 Etki listesi

`item.economy.effects = [{ section, key, amount }]`, isteğe bağlı; boşsa alan yazılmaz (eski kayıtlar bayt bayt aynı).

- En çok 8 satır (`EFFECTS_MAX`). Aynı hedef iki kez gelirse ilki kalır. `amount` 0 olan satır düşer.
- Hedefler beyaz listeden (`EFFECT_FIELDS`, `shared/effects.js`):
  - welfare ve health bölümlerinin bütün **derece** alanları (21 + 9). `amount` tam sayı basamak, -3..+3.
  - Sayı alanları: `econ.gdp`, `econ.exports`, `econ.imports` (para, >= 0), `econ.unemployed`, `econ.employed` (kişi,
    tam sayı, >= 0), `econ.gdpGrowth`, `econ.inflation` (puan, -100..1000), `econ.employmentRate`, `welfare.literacy`,
    `health.infantMortality` (puan, 0..100), `health.doctors`, `health.hospitals` (>= 0). `|amount|` makul sınırda
    (para ve kişi için 1e15, puan için 100).
  - Kasa, borç, borç tavanı ve vadesi hedef olamaz: onlar para akışıyla değişir, çift sayılırdı. Nüfus yapısı, ücret,
    faiz, gümrük, metin alanları da dışarıda.
- Etki, ikonun `economy.owner`'ının kartına uygulanır. Bir ikon tek ülkeyi etkiler.
- `economy` her işarete (birlik ikonu dahil) eklenebilir; yalnız gelir ve gider olmadan da var olabilir (isyan ikonu gibi).
  Çokgen, çizgi ve daire v36 dışında.

### 2.2 Durum çarpanı (tek kaynak)

`facilityCondition(item)` (`shared/economy.js`): ikonun kendi `status` alanı ve `economy.state`'in kötüsü.

| Koşul | Kaynak | Gelir | Gider | Etki |
|---|---|---|---|---|
| ok | varsayılan, `active`, `unverified`, `disorganized` | 1 | tam | 1 |
| damaged | `status === 'damaged'` ya da eski `economy.state === 'damaged'` | 0,5 | tam | 0,5 |
| closed | `economy.state === 'closed'` (Kriz Masası kapattı) | 0 | 0 | 0 |
| destroyed | `status === 'destroyed'` | 0 | 0 | 0 |
| planned | `status === 'planned'` (henüz yapılmadı) | 0 | 0 | 0 |

- `facilityNet`, `ownerMonthly`, `pending`, istemci `viewMonthly`/`facilityRows` ve rozet bunu kullanır.
- Bilinçli davranış değişikliği: `status` hasarlı, yok edilmiş ya da planlanan eski tesisin geliri v36'da değişir.
- `economy.state` alanı kayıt uyumu için okunmaya devam eder. Arayüzde tesis bölümünde yalnız "Kapalı" anahtarı kalır;
  hasar ve yok olma ikonun üstteki durum yongalarından seçilir (tek "Durum").

### 2.3 Etkin değer kuralı (`applyEffects`)

- Derece: `toplam = Σ amount × çarpan` (0,5'in katı). Gösterilen derece `LEVEL_KEYS[kırp(taban + trunc(toplam), 0..5)]`
  (sıfıra doğru kesme). Örnek: taban Orta, kurum +1: çalışıyor Yüksek; hasarlı Orta (+0,5 yazılır); yok edildi ya da
  silindi Orta. İsyan -1: çalışıyor Düşük; hasarlı Orta; yok edildi Orta.
- Sayı: `taban + toplam`, `EFFECT_FIELDS` sınırına kırpılır; kişi alanında yuvarlanır. Hesaplanan oranlar (`computed`:
  işsizlik oranı, dış ticaret) etkin kartla hesaplanır.
- Taban yoksa ya da metinse etki uygulanmaz, değer uydurulmaz; döküm "Taban girilmedi, N etki bekliyor" der.
- Döküm (`explain`): alan başına `{ base, value, sum, applied, parts: [{ id, amount, factor }], other }`.

### 2.4 Tür ve hazır etkiler

- `ECONOMY_KINDS` sonuna beş tür (sıra korunur): `unrest` Huzursuzluk odağı / Unrest hotspot, `smuggling` Kaçakçılık
  ağı / Smuggling network, `pollution` Kirlilik kaynağı / Pollution source, `health` Sağlık kurumu / Health facility,
  `security` Güvenlik kurumu / Security post. Glifler `public/js/icons.js` içinde var olanlardan seçilir.
- Tür başına hazır etki (yalnız derece, ölçekten bağımsız): mine madencilik +1; oil, gas enerji üretimi +1; refinery,
  factory imalat +1; power enerji üretimi +1 ve dağıtımı +1; port liman erişimi +1; farm tarım +1 ve kıtlık riski -1;
  telecom iletişim +1; water su dağıtımı +1 ve temiz su +1; institution genel istikrar +1; bank, market, custom yok;
  unrest istikrar -1 ve devlet denetimi -1; smuggling uyuşturucu kaçakçılığı +1 ve yolsuzluk +1; pollution sanitasyon -1
  ve temiz su -1; health salgın riski -1 ve karantina +1; security sınır güvenliği +1.
- Para için hazır rakam yok (v35 kuralı). Bunun yerine tesis bölümünde "Küçük / Orta / Büyük" düğmeleri tutarı sahibin
  kartından türetir (GSYİH varsa aylık GSYİH'nin binde 2 / %1 / %3'ü; yoksa taban gelirin %2 / %10 / %30'u; ikisi de
  yoksa düğme yok). Kamu kurumu, sağlık ve güvenlik türlerinde gideri doldurur.
- Glif eşlemesi genişler (`suggestKind`): nükleer, baraj, rüzgar -> power; boru hattı -> gas; veri merkezi, yayın ->
  telecom; meclis, cumhurbaşkanlığı, hükümet, mahkeme -> institution; isyan, protesto -> unrest; sahra hastanesi ->
  health; sınır kapısı, kontrol noktası -> security (yalnız `icons.js`'te gerçekten var olan anahtarlar).
- Tür değişince: etkiler eski türün hazır listesine birebir eşitse yenisiyle değişir; elle değiştirilmişse korunur.

### 2.5 Kayıt ve kopyalar

- Şablon: `economy.state` bugünkü gibi sıfırlanır, `effects` korunur (senaryo yapısı). Proje dosyası, yedek, kayıt
  noktası `economy` ile birlikte taşır. KML dışa aktarma bugünkü gibi `economy`'yi atar.
- Bilinmeyen yeni tür eski sürümde düşer (ileri uyum verilmiyor, not edilir).

## 3. Görünürlük ve yetki

- Kriz Masası ham durumdan istemcide hesaplar (taban, etkin, döküm, bütün ikonlar).
- Sahibin delegasyonu (`card.delegation`): sunucu `viewOfGov` alanları **etkin** değerle gönderir ve ek `eff`
  dökümünü verir; döküm yalnız delegasyonun görebildiği ikonları adlandırır, göremediklerinin toplamı tek `other`
  sayısıdır (ad, yer, sayı yok).
- Kartı gören öteki izleyici (delege, sunum): yalnız **etkin** değer; taban ve döküm gitmez (fark gizli ikonu ele
  verirdi). Gizli bölümün (`secret`) ne değeri ne etkisi gider.
- `economyViewOf`: `effects` yalnız sahibin delegasyonuna (`income`, `upkeep`, `note` ile aynı kural). Türetilmiş durum
  (`state`: damaged/closed/destroyed/planned, ok ise yok) ikonu gören herkese.
- Gerçek zamanlı yama: değişen ya da silinen her ikonun önceki ve sonraki `economy.owner`'ı kart yaması adayıdır;
  `sameForDelegates` türetilmiş durumu karşılaştırır. `effects` karşılaştırılmaz (aşama 1 düzeltmesi B6): etkiler
  gelir gibi yalnız delegasyona giden rakamdır; damga oynasaydı rakibe boş yama giderdi. Delegasyon yamayı kopya
  karşılaştırmasıyla yine alır, kartın etkin değeri kart yamasıyla gider.
- Geri al "widened" kuralı (`undo.js econFigureViewers`) `effects`'i rakam sayar.
- Delege kilidi (yeni): `economy`'si olan ikonda delege `status` değiştiremez, ikonu silemez ve taşıyamaz
  ("Bu ikonun ülkeye etkisi var; yalnız Kriz Masası değiştirebilir"). `unit:merge` birleşen öteki ikonlardan biri
  tesisse reddedilir.

## 4. Otomatik hasar (savaş)

- Birliği olan tesis: çatışma ve vuruş `status`'u zaten `damaged`/`destroyed` yapıyor; 2.2 sayesinde gelir ve etki
  kendiliğinden düşer.
- Doğrudan hedef: uzaktan vuruşun (`battle:strike`) hedefi birliksiz tesis olabilir. Sunucu motor girdisine sentetik bir
  "yapı" satırı ekler (`hq` kategorili sentetik tür, `structure: true` satır bayrağı). Motor değişikliği yalnız bu
  bayrak: bayraksız girdide çıktı bayt bayt aynı (eşdeğerlik testleri değişmez), tohum ve `readyReport` eşitliği
  korunur. Rapor okuyan her yer (`afterCounts`, `unitExtras`, `spentCounts`, `addPrisoners`, bilanço, rapor penceresi)
  yapı satırını tek bir `isStructureLine` yardımcısıyla atlar. Çatışmaya (`battle:simulate`) tesis taraf olarak girmez.
- Yan hasar: her raporda ateş alan ikonların çevresindeki tesislere hasar puanı (`shared/facility-damage.js`, sivil kayıp
  ateş gücü hesabının ikizi; `civil.js` çıktısı değişmez). 2 km içinde tam, 8 km'ye doğru azalan. Denge ayarı
  `facilityDamage` (0..3, varsayılan 1; 0 kapatır), denge panelinde görünür.
- Rapor `facilities: [{ itemId, damage, direct, lat, lng }]` taşır (en çok 200); rapor penceresi "Tesis hasarı" bloğu
  gösterir. `battle:apply` aynı geri al adımında uygular: puan 30 ve üstü `damaged`, 100 ya da zaten hasarlıyken 60 ve
  üstü `destroyed`; `planned`/`unverified` ve konumu değişmiş ikona dokunulmaz.
- Bülten metni gizli tesisin adını yazmaz.

## 5. Kasa kendiliğinden işlenir

- Kart oluşurken oyun tarihi varsa `settledThrough` o gün olur (ilk "Bugünden başlat" adımı kalkar).
- Oyun tarihi ileri gidince (`session:update` ile `gameDate`, tarih yongası ya da "Tarihi ilerlet") sunucu aynı işlemde
  bütün kartları yeni tarihe kadar işler; başlamamış kartları o günden başlatır. Tek geri al adımı: Ctrl+Z tarihi ve
  kasaları birlikte geri alır. Tarih geri giderse kasaya dokunulmaz.
- Böylece tesis sonradan yok edilince geçmiş günlerin geliri geriye dönük kaybolmaz. Elle "Gelir ve giderleri işle"
  "..." menüsünde yedek olarak kalır; "Tarihi ilerlet" penceresindeki 5. adım "Kasalar tarihle birlikte kendiliğinden
  güncellenir" bilgisine döner.

## 6. Arayüz

Kural: her metin `t('tr','en')`; "tur/round" ve "faction" yok; renk anlam taşımaz (yön işaret, simge ve yazıyla);
delege hiçbir yeni yerde yazamaz; mevcut `data-field` sözleşmeleri korunur ya da testleriyle birlikte bilinçli değişir.

### 6.1 İkon paneli: "Ülkeye etkisi"
- Bölüm adı "Ekonomi" yerine "Ülkeye etkisi" / "Effect on a country"; "Sahibi" yerine "Bağlı olduğu ülke".
- Glifi tanınan ikonda bölüm tek satırlık öneriyle açık gelir: "Bu ikon bir Maden gibi görünüyor. Botsvana'ya bağlı
  tesis yapılsın mı? [Tesis yap]". Tek tık türü, sahibi ve hazır etkiyi koyar. Tanınmayan ikonda kapalı "+ Etki ekle".
- Dolu bölüm: kısa özet (tür, ülke, aylık net, etki yongaları "İstikrar +1"), altında "Kartta şimdi: Genel istikrar
  Orta -> Yüksek". Etki düzenleyici: alan seçici (gruplu), derecede `−` / değer / `+` adımlayıcı, sayıda kutu, sil.
  Gelir, gider, not, Küçük/Orta/Büyük "Rakamlar" alt bölümünde. "Tesisi kaldır" "..." menüsünde.
- Tek durum: üstteki ikon durum yongaları; bölümde açıklama satırı ("Hasarlı: gelir ve etkiler yarıda") ve "Kapalı"
  anahtarı. Delege görünümü tek satır özet; rakam ve etki yalnız sahibin delegasyonunda.
- Boş "Birlikler" ve "Ülkeye etkisi" kartları tesis olmayan sıradan işarette tek "+ Ekle" satırında toplanır.

### 6.2 Harita
- Rozet sol üste taşınır (hasar köşesi sağ üstte kalır). En çok iki "simge + yön oku": para (sikke) ve istikrar
  (sütun); öteki derece etkileri tek nokta. Hasarlıda kesik çerçeve, yok edilmiş/planlanan/kapalıda üstü çizili.
  İpucu yazıyla: "Botsvana · ayda +2,6 Mn Rand · Genel istikrar +1 · Hasarlı: yarısı".
- Rozeti Kriz Masası ve sahibin delegasyonu (kendi ülkesinin ikonlarında) görür; rakip, sunum ve "Gözüyle bak" görmez.
- "Etki gözü" düğmesi (harita sağ üst, katman düğmesinin yanında): açıkken etkisi olmayan her şey solar; alt şerit
  "Etki gözü açık: yalnız ülkelere etkisi olan ikonlar parlak. [Kapat]". Yalnız görünüm.
- Lejantta etkili ikon varsa bir satır rozetin anlamını anlatır.

### 6.3 Ülke paneli
- Kart özeti ülke panelinin en üstüne çıkar; Ad, Açıklama, Renk, Başkent, İl sınırları kapalı "Ad ve görünüm" kartına
  (Kriz Masası).
- Özette istikrar altı bölmeli ölçerle "Yüksek (taban Orta, +1)"; kasa ve "ayda +1,3 Mn"; "Bu ülkeyi etkileyenler" listesi
  (en çok 5 satır: glif, ad, etki, durum; tıklayınca haritada gösterir, pencere açılmaz; fazlası "Hepsi (N)").

### 6.4 Kart penceresi
- Sekmeler 6: Özet, Ekonomi ve kasa, Toplum, Siyaset, Olaylar, Ayarlar. Eski anahtarlar (`treasury`, `health`,
  `relations`, `regions`, `cabinet`, `parties`, `security`, `visibility`) `TAB_ALIAS` ile yeni sekmeye ve alt bölüme
  yönlenir. Şeritte taşma varsa kenarda solma.
- Özet "oyun kartı": istikrar ölçeri ve döküm, kasa ve aylık net, Etkiler listesi, son 3 olay, kasa durumu tek satır.
  Not, Excel'den al, Kartı sil "Ayarlar" sekmesine ya da başlıktaki "..." menüsüne.
- Derece satırı: altı bölmeli tek çubuk (bölmeler yine `button[aria-pressed]`, `data-field="gov.<bölüm>.<alan>.<derece>"`),
  sağda seçili adın yazısı; etki varsa "şu an Yüksek (+1)" notu. Alan grupları katlanır ("Altyapı 5/7"); Kriz Masasında
  "Yalnız dolu alanlar" (dolu kartta varsayılan açık) ve "+ Alan ekle".
- Para ve kişi kutusu odak dışında binlik ayırıcılı; "12 Mn", "1,5 Mr", "300 B" kısaltmaları okunur.
- Kart yokken Özet "Hızlı başlangıç": Para birimi, Kasa, Taban gelir, Taban gider, Genel istikrar, GSYİH ve Excel'den al.
- "Tesisler ve kasa" tablosu "Tesisler ve etkiler" olur: Ad, Tür, Durum, Aylık net, Etkiler, Haritada göster;
  telefonda kart listesi. Kasaya ekle/çıkar penceresinde "Ekle" ve "Çıkar" iki düğme, pozitif tutar.

### 6.5 Bildirim
- Kriz Masasında ve o ülkenin delegasyonunda, bir ikonun değişmesi ya da silinmesi etkin dereceyi ya da aylık neti
  değiştirince kısa bildirim: "Gaborone Üniversitesi hasar aldı: Botsvana istikrarı Yüksek -> Orta". Birden çok
  değişiklik tek özet bildirimde. İlk tam durumda, yeniden bağlanmada, kayıt noktası önizlemesinde ve "Gözüyle bak"ta
  bildirim yok. Hesap istemcinin kendi görünümünden (gizlilik kendiliğinden korunur).

### 6.6 Genel arayüz (kademeli, her biri küçük)
- Üst çubuk: oturum kodu "Davet et" penceresine; telefonda yazısız simgeler azalır. Hesap menüsü satır sınırı korunur.
- Çatışma penceresi: bir tarafta seçilen birlik ötekinde sönük ve yazılı; "satır" yerine "birlik türü"; pasif "Simüle et"
  yanında neden; seçili birlikten açılınca o birlik A'da işaretli.
- "Kabaca güç" çubuğu (v50): sayıyı savaş motoru verir. Pencere seçim, duruş, adım, saat, hava, ihtiyat ya da sorti değişince
  `battle:preview { op, wait? }` sorar (yalnız Kriz Masası; işlem değildir, hiçbir şey saklanmaz). Sunucu girdiyi "Simüle et" ile
  aynı adımlardan kurar, motoru kalıcı bir işçide sabit tohumlarla birkaç kez dener ve yalnız `{ ratio, silent, terrain, merged }`
  döner. Arazi ya da yürüyüş yolu 150 ms içinde tam gelmezse `terrain: false` döner, çubuk eksikle başlar ve pencere `wait` ile bir
  kez daha sorar. Yan başına 16'dan çok birlikte yakın birlikler birleştirilir. Yanıt yoksa çubuk v49'un kaba değeridir; bağlantı
  kopup gelince pencere kendiliğinden yeniden sorar.
- Taraflar/Savaş sekmesi: anlaşılır bant metni, yazısız "↗" yerine yazılı düğme, "Bilanço" başlığına özet.
- Kriz Masası için kapatılabilir "Başlangıç" kartı (görev listesi: ülkeye tıkla ve kart aç, tesis koy, tarihi ilerlet;
  tamamlanan işaretlenir; kapatma yerel ayarda). "Komutanlıklar" tanıtımı ilk kapatıştan sonra gizli kalır.
- Telefon: durum yongaları tek satır kaydırmalı ya da seçim listesi; bildirim tek satır.

## 7. Kabul ölçütleri

1. `applyEffects`: 2.3'teki örnekler; kırpma; taban yok/metin.
2. Kamu kurumu +1: çalışıyor -> Yüksek, Hasarlı -> Orta, İmha -> Orta, silinince Orta, Ctrl+Z ile Yüksek.
   İsyan -1 tersi.
3. Hasarlı tesisin geliri yarım, imha/planlanan/kapalıda gelir ve gider 0.
4. Delegasyon dışı izleyicide taban ve döküm yok; gizli bölümün etkisi yok; delegasyonda gizli ikon yalnız `other`.
5. Kriz Masası tesisi Hasarlı yapınca public kartı gören delegeye kart yaması gider, `economy` gitmez.
6. Delege `economy`'li ikonun durumunu değiştiremez, silemez, taşıyamaz.
7. Birliksiz tesis uzaktan vurulabilir; aynı tohum aynı rapor; bayraksız girdide motor çıktısı değişmez.
8. Yan hasar uzaklık bantları; `facilityDamage: 0` iken rapor alanı yok; `battle:apply` ve Ctrl+Z tek adım.
9. Oyun tarihi ilerleyince kasalar kendiliğinden işlenir; Ctrl+Z tarih ve kasaları birlikte geri alır.
10. Eski komite dosyası açılıp kaydedilince bayt bayt aynı.
11. Duman s34: tesis yap (tek tık öneri), etkiyi gör, Hasarlı yap -> istikrar düşer ve bildirim, imha ve silme,
    Ctrl+Z; delegasyon ve rakip görünümü; Etki gözü; 390 px taşma yok. Üç tarayıcı.
12. Tam test ve tam duman üç tarayıcıda yeşil.

## 8. Uygulama planı

| Aşama | Kapsam | Dosyalar (sahip) |
|---|---|---|
| 1A | Çekirdek ve sunucu: 2, 3, 5 | `shared/effects.js` (yeni), `shared/economy.js`, `shared/gov.js`, `shared/visibility.js`, `server/ops.js`, `server/ops-gov.js`, `server/realtime.js`, `server/undo.js`, `server/ops-helpers.js`, `server/template.js`, `shared/units-merge.js` |
| 1B | Savaş: 4 | `server/ops-war.js`, `shared/combat.js`, `shared/civil.js`, `shared/facility-damage.js` (yeni), `shared/strike.js`, `shared/schema.js` (rapor ve denge), `public/js/battle.js`, `public/js/attack.js`, `public/js/panels/war*.js` |
| 2A | Ekonomi arayüzü: 6.1-6.5 | `public/js/gov-model.js`, `gov-dialog.js`, `panels/gov-card.js`, `panels/economy-item.js`, `panels/inspector.js`, `render.js`, `roundend.js`, yeni `eco-lens.js` ve `eco-notify.js`, `css/gov.css` |
| 2B | Genel arayüz: 6.6 | `main-topbar.js`, `battle.js` (yalnız pencere metinleri), `panels/party-match.js`, `panels/war.js`, sol panel ve başlangıç kartı, telefon CSS |
| 3 | Bağımsız inceleme, düzeltme, duman s34, kapanış | |

1A ve 1B paralel (dosyaları ayrık). 2A ve 2B paralel (2B `inspector.js`, gov ve economy dosyalarına dokunmaz; 1B
bittikten sonra `battle.js`'e dokunur). Her aşama düzeltme olmadan düşen testlerle korunur; her aşamadan sonra tam test.

## 9. Bilinçli sınırlar

- Etki yalnız işaret ikonlarında; çokgen, çizgi ve daire etkisiz.
- Bir ikon tek ülkeyi etkiler; "A'nın ikonu B'yi etkiler" için ikonun bağlı ülkesi B seçilir.
- Liste satırlarındaki dereceler (bölge istikrarı, güvenlik kurumu) etki hedefi değil.
- Kartın Olaylar listesine otomatik satır yazılmaz; etkiler bildirimle ve Etkiler listesindeki durumla izlenir.
- Kasa, borç ve tavan etki hedefi değil; para gelir/giderle değişir.
- Çatışmada tesis taraf olarak savaşmaz; yalnız doğrudan vuruş ve yan hasar alır.
