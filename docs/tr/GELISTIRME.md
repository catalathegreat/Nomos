# Nomos Map: geliştirme

[README](../../README.md) · [Kılavuz](KILAVUZ.md) · [Ortam değişkenleri](ORTAM-DEGISKENLERI.md)

```bash
npm test
```

`npm test` iki aşamalıdır. Önce bütün testler paralel koşar, sonra `test/basarim/` içindeki süre testleri (arazi adımı,
il aktarma) tek tek koşar: bunlar duvar saatiyle süre sınırı koyar ve takımın kendi yükü ölçümü bozmasın diye ayrıdır.
İlk aşama düşerse ikincisi koşmaz. Çıktıda iki özet çıkar; toplam test sayısı ikisinin toplamıdır. `npm test -- ...` ile
verilen ek argümanlar yalnız ikinci aşamaya gider.

Tarayıcı deneme takımı: `npm run duman` (tek senaryo `npm run duman -- s04`, yalnız çekirdek `npm run duman -- --cekirdek`,
liste `npm run duman -- --liste`, başka motor `npm run duman -- --tarayici firefox` ya da `--tarayici webkit`).
Makinede kurulu Python 3 ve Playwright (Chromium; öteki motorlar için Firefox ve WebKit) gerekir; depo bağımlılığı değildir,
betik hiçbir şey kurmaz ve `npm test`'e girmez (Python ya da Playwright yoksa çıkış kodu 2; Windows'ta Python Install
Manager'ın kendiliğinden kurulumu yoklama sırasında kapalıdır). Her senaryo sistemin geçici
klasöründe `zorby-duman-` önekli bir klasörde kendi sunucusunu port 0 ile yalnız 127.0.0.1'de açar, demo komitesini kurar
ve dış istekleri keser; iş bitince sunucuyu kapatıp klasörü siler (koşu yarıda kesilse de sunucu kapanırken klasörü
siler). Gerçek komitelere ve yerel veri klasörüne dokunmaz. Sunucu günlüğünde olay sınırı satırı (`[sınır]`) çıkan senaryo
düşer.
Düşen senaryonun ekran görüntüsü, DOM dökümü ve son konsol satırları (şifreler maskeli) çıktıda yazan `zorby-kanit-`
klasöründedir. Çıkış kodları: 0 geçti, 1 düştü, 2 ortam eksik, 3 kullanım hatası, 4 güvenlik bekçisi reddetti.

**Dosyaların saklanması.** Sayfa kod, stil ve veri dosyalarını sürüm damgalı adresten ister (`/v/<yapı kimliği>/js/...`,
`server/static-stamp.js`). Damga dosyaların içerik özetidir; böyle bir adres hiç değişmediği için tarayıcı onu bir yıl saklar ve ikinci
girişte yalnız sayfanın kendisini ve durumu ister. `index.html` hiç saklanmaz: yeni sürümde damga ve onunla bütün adresler
değişir, eski dosya kalmaz. Sunucu açıkken değişen ya da başka damgayla istenen dosya verilir ama saklanmaz. Kod yorumsuz gider
(diskteki dosya değişmez, satır numaraları aynıdır), ülke sınırları kayıpsız kısa biçimde iner. Delege yalnız haritayı, Harita ve
Gelişmeler sekmelerini indirir; özellikler paneli, ülke penceresi, sağ tık menüsü ve yazdırma ilk kullanıldığında iner. Kriz Masasının
panelleri delegeye hiç istenmez (`public/js/main-panels.js` `DESK_ONLY` ve `ON_NEED`). Bağlantı koptuğu anda yapılan ilk dokunuş
kaybolmaz: parça bağlantı gelince iner ve açılır; inemezse "Sayfayı yenile" düğmesi çıkar (`public/js/late.js`). Ölçüm: `python tools/giris-yuku.py`.

Testler görünürlük kuralını, bütün işlemleri ve gerçek bir sunucuya bağlanan admin ve delegelerle uçtan uca sızıntı
senaryolarını kapsar. Veri şeması `docs/SPEC.md` 2. bölüm; kullanıcı istekleri `docs/ISTEKLER.md`; denetim raporları
Veri şeması `docs/SPEC.md` 2. bölüm; kullanıcı istekleri `docs/ISTEKLER.md`; teknik sözleşmeler sırayla birbirinin üstüne gelir, çelişkide yenisi geçerlidir:

| Belge | Konu |
|---|---|
| `docs/SPEC.md` | Temel sözleşme: modüller, veri şeması, görünürlük kuralı |
| `docs/SPEC-v36.md` | İkonların ülkeye etkisi, kendiliğinden hasar |
| `docs/SPEC-v37.md` | Ülke durumu herkese açık, ikonda renk yerine taraf, Durum ekranı |
| `docs/SPEC-v38.md` | Arayüzde renk etiketi yok, yalnız taraf; Dünya bölümü |
| `docs/SPEC-v39.md` | Birimli girişler, para birimleri, kurlar, dövizli borç, bağlı ekonomi |
| `docs/SPEC-v40.md` | Genel incelemenin düzeltmeleri: ayakta kalma ve yanlış çalışanlar |
| `docs/SPEC-v41.md` | Savaş, toprak, ordu, siyaset ve ülkeler arası bağlar |
| `docs/SPEC-v42.md` | Ülkeleri toplu kurma, kim oynuyor, hazır olaylar |
| `docs/SPEC-v43.md` | Gerçek ülkeler resmi nüfus ve ekonomi değerleriyle |
| `docs/SPEC-v44.md` | Kriz Masasının ve delegenin günlük işi; ülkenin gidişi, ayın haberleri, hızlı ilk giriş |
| `docs/SPEC-v46.md` | Birliğin gideri, toprağa göre ekonomi, haritada doğan ülke, işgal altındaki il, gerçekçi savaş |
| `docs/SPEC-v47.md` | v46'dan kalanlar: birlikte silinen ülkelerin toprağı, ülkeden ülkeye para, teslim alma, telefon |

```
server/        Express + Socket.io, işlem doğrulama, profil bazlı süzme, otomatik yedek, ikon vekili
shared/        sunucu ve tarayıcının ortak kodu: şema, görünürlük kuralı, iki dil, renk
public/js/     tarayıcı modülleri (derleme adımı yok)
public/data/   Natural Earth ülke, il (admin1/) ve yerleşim yeri verisi, My Maps ikon kataloğu
public/sw.js   bildirim işçisi (önbellek ve istek yakalama yok)
tools/         tek tıkla başlatıcı (Windows, macOS, Linux), yedekten geri yükleme, demo oturumu, veri hazırlama, paketleme
deploy/        Docker Compose + Caddy, Docker'sız systemd birimi ve Caddy örneği
```

Harita verisi: [Natural Earth](https://www.naturalearthdata.com/) (kamu malı). My Maps ikon kataloğu Google My Maps
düzenleyicisinin kendi tablolarından çıkarıldı; ikon görselleri Google'a aittir ve depoya konmaz.

Gerçek ülkelerin nüfus ve ekonomi değerleri (`public/data/ulke-verisi.json`): [Dünya Bankası](https://data.worldbank.org/),
World Development Indicators ve Worldwide Governance Indicators, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/),
17 Aralık 2026'da alındı. Değerler oyunun birimlerine çevrildi ve yuvarlandı; üretici `tools/ulke-verisi.mjs`.
İllerin nüfus ve GSYİH payları (`public/data/il-payi.json`) resmi istatistik değildir: yerleşim, alan ve kent payından
`tools/il-payi.mjs` hesaplar.
