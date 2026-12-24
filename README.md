# Nomos Map

**Türkçe** · [English](#english)

![Nomos Map arayüzü](docs/ekran-goruntusu.png)

## Türkçe

Nomos Map, Zorby Map projesinin bir çatalıdır (fork). Model BM kriz komiteleri
(Crisis / JCC) için ortak bir haritadır; Google My Maps kadar kolay kullanılır ve sunucuda süzülen bir "savaş sisi"
katmanı ekler: Kriz Masası eklediği her şeyin kimlere görüneceğini seçer, her delege yalnız kendisine açılanı görür.
Gizli bir öğe delegenin tarayıcısına hiç gönderilmez.

### Başlatma

**En kolay yol:** proje klasöründeki `Zorby Map Başlat.bat` (Windows), `Zorby Map Başlat.command` (macOS) ya da
`sh "Zorby Map Başlat.sh"` (Linux) başlatıcısını çalıştırın. Bir terminal penceresi açılır, site tarayıcıda açılır ve
delegeler için `https://....trycloudflare.com` adresi yazılır. Node.js 22.15 ya da üstü gerekir.

**Elle başlatmak için:**

```bash
npm install
npm start
```

Sunucu `http://localhost:3000` ve aynı Wi-Fi'daki delegeler için yerel ağ adresini yazar.

Ayrıntılı kullanım: [Kılavuz](docs/tr/KILAVUZ.md) · [Ortam değişkenleri](docs/tr/ORTAM-DEGISKENLERI.md) ·
[Geliştirme](docs/tr/GELISTIRME.md) · [Yayınlama](docs/YAYIN.md)

### Lisans

Bu depoda henüz bir lisans dosyası yok; `package.json` lisansı `UNLICENSED` olarak duruyor.

## English

Nomos Map is a fork of the Zorby Map project. It is a shared map for Model UN crisis committees (Crisis / JCC), as easy
to use as Google My Maps and with a server-side "fog of war" layer on top: the Crisis Staff chooses who sees what they
put on the map, and each delegate sees only what has been opened to them. A hidden item never reaches the delegate's
browser, because filtering happens on the server.

### Starting it

**Easiest way:** run `Zorby Map Başlat.bat` (Windows), `Zorby Map Başlat.command` (macOS) or `sh "Zorby Map Başlat.sh"`
(Linux) in the project folder. A terminal window opens, the site opens in your browser and prints a
`https://....trycloudflare.com` address for delegates. Node.js 22.15 or later is required.

**To start it by hand:**

```bash
npm install
npm start
```

The server prints `http://localhost:3000` and a local network address for delegates on the same Wi-Fi.

More: [Manual](docs/en/MANUAL.md) · [Environment variables](docs/en/ENVIRONMENT.md) ·
[Development](docs/en/DEVELOPMENT.md) · [Deployment (Turkish)](docs/YAYIN.md)

### License

This repository has no license file yet; `package.json` is `UNLICENSED`.
