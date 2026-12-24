# SPEC-v37: ülke durumu herkese açık, ikonda renk yerine taraf, oyun gibi ülke ekranı

Tarih: 15 Aralık 2026. Kurgusal oyun modu, zararsız: Zorby Map bir MUN kriz komitesi için kurgusal harita oyunu.

## İstek (kullanıcının sözleri)

1. "şu ülke istatistiklerini kriz masası dışında delegeler de herkes görebilsin ülke durumunu bakınca"
2. "Şu renk işi hala var bak çok sinirimi bozuyor sadece taraf işi olsun bu renk kodu falan istiyor hala ikon koyuyom falan
   bana sadece taraf sorun lan!"
3. "Başka yapacak ne var iyice bak"
4. "Ülkelerin sayı arayüzü excel kullanır gibi oldu iyice kullanıcılar nefret ediyor basit oyun gibi bir şey yap diyorum
   sana excel tablosu doldurur gibi yaptın bu iş için profesyonel örneklere ve oyunlara bak ve onun gibi bir arayüz oluştur"

Keşif raporları: `docs/denetim/v37-2026-12-15/kesif-*.md`. Kararları kullanıcı soru sevmediği için Claude verdi; her karar
aşağıda gerekçesiyle yazılı.

## Değişen eski kurallar

- **Renk tarafın kimliğidir.** Kullanıcı rengi değil tarafı seçer; renk taraftan gelir ve tek yerde, tarafın kendi
  kartında ayarlanır. Dost/düşman/ilişki yine renkle kodlanmaz. Eski "renk anlam taşımaz, Kriz Masası renk etiketleri
  (palet) tanımlar" kuralı arayüzün ön yüzünden kalkar; palet verisi ve işlemleri eski kayıtlar ve lejant için durur.
- **Ülke durumunda iyi/kötü yönü renkle de gösterilir** (yeşil/sarı/kırmızı), ama her zaman yazı ve okla birlikte (renk
  körlüğü). Bu renk sistemden, alanın yönünden türer; kullanıcıya hiçbir yerde sorulmaz.
- **Ülke kartı herkese açık doğar** (eski varsayılan: yalnız Kriz Masası).

## 1. Ülke durumu herkese açık

1.1 Kriz Masası dışındaki herkes (delege, gözlemci) her ülkenin/devletin kartını salt okunur görür. Kartın
`visibility` alanı artık okunmaz ve yazılmaz; eski kayıtta varsa yüklemede olduğu gibi durur (byte uyumu: yükleme hiçbir
şey yazmaz), ilk `gov:update` yazımında düşebilir. Ayarlar'daki "Kartı kimler görür?" seçicisi kalkar.

1.2 Gizli kalanlar (değişmez):
- "Gizli bölümler" (`secret`): Kriz Masası bir bölümü gizlerse yalnız delegasyon görür. Bu ayar kalır.
- Kasa hareketleri listesi (`ledger`): yalnız Kriz Masası ve o ülkenin delegasyonu görür. Rakip kasanın kendisini görür.
- Tesis rakamları, etki dökümü ve taban değer: yalnız delegasyon (v36 kuralı aynen).
- Gizli devletin kartı ve kimliği, `updatedAt`, `settledThrough`, `settleCarry`, `delegation`, `secret` listesi.
- Savaş sisi, birlik verisi, `intelSalt`: kart bunları taşımaz.

1.3 `server/undo.js` geri al kopyası aynı kuralı kullanır.

1.4 Boş durum: kartı olmayan ülkede delege "Kriz Masası bu ülke için henüz durum girmedi." görür.

1.5 Delegeye "Ülkem" kısayolu: delegasyonunda olduğu ilk kartı açan düğme (yoksa görünmez).

## 2. İkon koyarken yalnız taraf

2.1 İkon seçicinin alt çubuğunda "Renk" alanı yerine **"Taraf"** alanı ilk denetim olur: ordulu tarafların çipleri (rozet +
ad, tarafın renginde) ve en sonda **"Tarafsız"**. Hex kodu hiçbir düğmede yazmaz.

2.2 Varsayılan seçim: son seçilen taraf (`localStorage` `zorby.lastParty`); taraf silindiyse "Tarafsız". "Birlik koy" ile
açılınca o taraf seçili gelir. Shift+tık hızlı koyma son ikon + son tarafla koyar.

2.3 Seçilen tarafla konan ikon: `factionId` yazılır, `icon.color = tarafın rengi`, `paletteId/color2/fg` boş,
`pattern: 'solid'`. Görünürlük olağan araçta katmandan gelir (bugünkü gibi); "Birlik koy"da bugünkü gibi "Yalnız bu taraf".
Taraf rengi değişince ikon kendiliğinden boyanır (var olan `followsColor`).

2.4 Tarafsız ikon: `factionId` yok, renk sabit nötr gri `#64748b`. Sorulmaz.

2.5 Hiç ordulu taraf yoksa seçicide yalnız "Tarafsız" ve "Taraf ekle…" bağlantısı (Taraflar penceresini açar). Ordusuz
taraflar (basın, gözlemci) listede çıkmaz; ikona bağlanamazlar.

2.6 Delege: ona hiçbir şey sorulmaz. Seçicide taraf/renk alanı yok; ikon rengi delegenin kendi taraf rengi (`me.color`).
Alan/çizgi/ok çizen delegenin varsayılan rengi de kendi rengi.

2.7 Var olan ikonun paneli: "Görünüm" satırında **Taraf** seçimi (sade işarette de görünür), var olan `applyFaction` yolundan
(komutanlık kuralları korunur). Birlikler bölümündeki ikinci "Taraf" listesi kalkar ya da salt okunur yazıya iner. Özel
renk "Gelişmiş: özel renk" katlanır satırında kalır; özel renk verilen ikon taraf rengini izlemez (bugünkü kural).

2.8 Alan, çizgi, ok, menzil: pencere açılmaz (bugünkü gibi). Panelde "Renk" yerine taraf çipleri (seçilen tarafın rengini
`style.color`'a kopyalar; `factionId` yazılmaz) ve "Gelişmiş: özel renk".

2.9 Palet ("Renkler" bölümü), çoklu seçimdeki "Renk etiketi" ve katmandaki "Renk etiketine bağla…" ön yüzden kalkar,
"Gelişmiş" altına iner. Çoklu seçime **"Taraf"** toplu eylemi gelir; sunucuda `items:bulkUpdate` `factionId` alır ve tek
ikondaki taraf kurallarını (komutanlık, birlik alanları, delege yasağı) aynen uygular, rengi de taraftan boyar.

2.10 Lejant, KML, `paletteId`'li eski kayıtlar aynen çizilir. Veri şeması değişmez.

## 3. Ülke ekranı: oyun gibi

Örnekler: Hearts of Iron IV ve Civilization VI üst şeridi, Victoria 3'ün bilgi/eylem ayrımı, CK3'ün kademeli açması,
Supremacy 1914 / Call of War'un az kategori ve gazete dili, Plague Inc'in tek gerilim çubuğu, Democracy 4'ün yön okları
(kalabalığı değil). Desenler alınır, hiçbir oyunun görseli alınmaz.

3.1 Ad: "Hükümet kartı / Government sheet" yerine **"Ülke durumu / Country status"**. Tablo simgesi yok.

3.2 Pencere ilk açılışta tek **Durum** ekranıdır (sekme şeridi değil):
- **Başlık:** ülke adı, haritadaki rengi şerit olarak, delegasyon adı.
- **Manşet kadranları (4):** Kasa (aylık net okuyla), İstikrar, GSYİH (büyüme okuyla), İşsizlik ya da Enflasyon (dolu
  olan). Simge + büyük sayı + küçük ad. Boş kadran çizilmez.
- **Uyarılar (en çok 3):** "Kasa 4 ayda biter", "Liman hasarlı: gelir yarıda", "Yolsuzluk çok yüksek". Dokununca ilgili
  karo açılır ya da haritada ikona gider. Fazlası "+2 uyarı".
- **Grup karoları:** `FIELD_GROUPS` ve ekonomi için yeni gruplar (Kasa ve bütçe, Büyüme ve fiyatlar, Ticaret, Borç, Nüfus ve
  iş gücü). Her karo: simge, ad, grubun genel durumu tek çubukta (iyi/kötü yönüne göre), "en zayıf: Demiryolu". Dokununca
  açılır; içinde alanlar büyük ölçer/sayı olarak.
- **Haber bandı:** son 3 olay ve son etki bildirimleri manşet dilinde.
- **Etkileyenler:** var olan liste.
- Ekranın altında **"Tüm veriler"** (eski sekmeler: Ekonomi, Toplum, Siyaset, Olaylar; Kriz Masasında Ayarlar) ve Kriz
  Masasında "..." içinde "Excel'den al", kasa defteri.

3.3 Yön ve renk: her alan için yön (yüksek iyi / yüksek kötü / nötr) `gov-model.js`'de tek tabloda. Ölçer dolgusu yöne göre
yeşil/sarı/kırmızı, yanında yazı ("iyi", "risk") ve ▲/▼. Nötr alan gri kalır.

3.4 Eğilim: sunucu `gov:update` bir sayı ya da derece alanını değiştirince eski değeri kartta `prev['bolum.alan']` olarak
saklar (en çok alan sayısı kadar, yalnız son değişiklik). Ekran ▲/▼ ve "önce Orta" gösterir. `prev` bölümle aynı gizlilik
kuralıyla süzülür. Eski kayıtta `prev` yoksa ok çizilmez.

3.5 Kriz Masası eylemleri: kadranda ve karoda `−` / `+` adımlayıcılar (derecede bir basamak; parada ve yüzdede alana uygun
adım), kalem simgesi kesin sayı kutusunu açar. Yazım var olan `writeField` yolu ve 600 ms birleştirmesiyle gider. Metin
olarak saklanmış sayı alanında adımlayıcı yok, kalem var.

3.6 Telefon (720 px altı): tek sütun, kadranlar 2x2, karolar tam genişlik, dokunma hedefi en az 44 px, 375 px'te yatay taşma
yok.

3.7 Delege aynı Durum ekranını salt okunur görür; "1. satır" etiketleri, yukarı/aşağı/sil düğmeleri, boş alan, "girilmedi"
yazısı, doluluk sayacı görmez.

3.8 Yan paneldeki özet aynı dili kullanır: bayrak şeridi, 4 kadran, uyarılar, "Ülke durumunu aç".

3.9 Korunur: `data-field` adları (yeni denetimler yeni adlar alır), derece düğmelerinin `aria-pressed` yapısı ("Tüm veriler"
içinde), bölüm başına tek `gov:update`, üç yollu liste birleştirme, bağlantı yokken kuyruk, gizlilik süzgeci.

## 4. Başka yapılacaklar (tarama sonucu)

4.1 Komite tavanında Kriz Masası payı: delege işlemleri komite tavanlarının (`SESSION_MAX_ITEMS/COORDS/TEXT`) %90'ında durur;
kalan pay yalnız Kriz Masasınındır. Taraf kotası değildir; tek delegenin komiteyi kilitlemesini önler.

4.2 "Ben kimim" kartı: kota satırı yerine "Bu girişle eklenen öğeler" (sayı bu girişin eklediklerini sayar).

4.3 Oyun tarihi yongasında Kriz Masasına "+1 gün", "+1 hafta", "+1 ay" hızlı düğmeleri.

4.4 Excel'den almada yüzde: hücre Excel'de yüzde biçimindeyse 0,8 = %80; düz yazılmış 0,8 = %0,8.

4.5 Metin düzeltmeleri: `forces.js` delegeyi yanlış sekmeye yönlendiren metin; `README.md` bağlantı tavanı satırı;
`BENİ OKU.txt` ülke durumu ve "Bu sürümde yeni".

## 5. Bilinçli sınırlar

- Delegenin ikonu `factionId` taşımaz; taraf rengi değişince delege ikonları boyanmaz.
- Birlik (Ctrl+A, N, "Bu tarafın bütün birliklerini seç"): taraflı işaret ve birimi olan, komutanlık ya da komutanlığa bağlı,
  ya da ekonomik tesis olmayan askeri glifli ikon. Taraflı şehir, liman ya da tesis ikonu birlik sayılmaz.
- Taraf rengi ikonu görenin sahibi tanımasını sağlar; gizli istenen ikon "Tarafsız" konur.
- Gizli katmandaki tesisin etkisi kartın etkin değerinden dolaylı anlaşılabilir (v36'dan beri "Herkes" kartlarında vardı,
  artık bütün kartlarda).
- Eski komitelerdeki bütün kartlar sürüm gelince herkese açılır; gizlenmesi istenen bölüm "Gizli bölümler"den kapatılır.
- Rakip kasayı gördüğü için iki tarih arasındaki kasa farkından aylık neti, oradan da tesislerin toplam gelirini
  çıkarabilir (tek tesisli ülkede o tesisin rakamı). Gizlenmesi istenirse Kriz Masası ekonomi bölümünü "Gizli bölümler"den
  kapatır.
- Toplu "Taraf" ve tek ikondaki taraf seçimi aynı kuralı izler: tarafsız yapılan ikon yalnız eski tarafın rengini taşıyorsa
  griye döner, elle verilmiş özel renk kalır.
