# Ortam Degiskenleri / Environment Variables

Nomos'un calismasini etkileyen ortam degiskenleri bu sayfada toplanmistir.
Bu sayfa, bu degiskenlerin amacina, ornek degerlerine, gerekli/istege bagli
olmalarina ve varsayilan degerlerine kisa bir referansDIR.

This page collects the environment variables that affect how Nomos runs.
It is a short reference to their purpose, example values, required/optional
status and defaults.

Bu dosya Turkce ve Ingilizce ikiye ayrilmamistir; her degisken icin her iki
dil de ayni anda verilmistir.

This file is not split into separate Turkish/English sections; every variable
is documented in both languages at once.

---

## 1. Hizli referans / Quick reference

| Degisken / Variable | Amac / Purpose | Ornek deger / Example | Gerekli? / Required? | Varsayilan / Default |
|---------------------|----------------|-----------------------|----------------------|----------------------|
| `NOMOS_SETUP_KEY` | Komite acma ve proje dosyasi icme anahtari. Uzun, rastgele olmali (`openssl rand -base64 24`).<br/>Setup key for creating committees and importing project files. Long and random (`openssl rand -base64 24`). | `s3cr3t-r4nd0m-k3y` | **Evet / Yes** (prod icin zorunlu / mandatory in production) | (yok / none) |
| `NOMOS_PUBLIC_URL` | Davet ekrani / QR'da gosterilen site adresi (tunel URL'si). `https://` ile baslamali.<br/>Site address shown on the invite screen / QR code (tunnel URL). Must start with `https://`. | `https://harita.ornek.com` | Hayir / No | (baslatici ayarlar / set by starter script) |
| `NOMOS_DOMAIN` | Sunucunun alan adi, `https://` olmadan. DNS'de IP'ye A kaydi olmali.<br/>Server domain name, without `https://`. An A record to the server IP must exist in DNS. | `harita.ornek.com` | Hayir / No | (yok / none) |
| `NOMOS_DATA_DIR` | Komiteler, yedekler ve arazi onbellegi icin veri klasoru.<br/>Data directory for committees, backups and terrain cache. | `/var/lib/nomos-map/data` | Hayir / No | Yerel OneDrive-disi klasor veya `data/` |
| `NOMOS_WAR_HEAP_MB` | Savas iscisi bellek tavani (MB). 64-8192 arasi.<br/>Battle worker memory limit (MB). Range 64-8192. | `512` | Hayir / No | `1024` |
| `NOMOS_IDLE_UNLOAD_MIN` | Bos komitelerin bellekten cikarilma suresi (dakika). `0` = kapali; 5-1440.<br/>Minutes after which idle committees are unloaded from memory. `0` = off; range 5-1440. | `30` | Hayir / No | `0` (kapali / off) |
| `NOMOS_CSP` | `Content-Security-Policy` basligi. `1` = acik, `0` = kapali.<br/>Content-Security-Policy header. `1` = on, `0` = off. | `1` | Hayir / No | `1` (acik / on) |
| `NOMOS_NO_LAN` | `1` / `true` / `yes` / `evet` = yerel ag (Wi-Fi) adresi yazilmaz.<br/>`1` / `true` / `yes` / `evet` = LAN address not published. | `1` | Hayir / No | Hayir (yayinli / on, published) |
| `TRUST_PROXY` | Gercek ziyaretci IP'si icin vekil ayari (arkada cloudflared/Caddy varsa). `loopback` veya vekil sayisi.<br/>Real visitor IP proxy setting (when behind cloudflared/Caddy). `loopback` or number of proxies. | `loopback` | Hayir / No | Kapali / Off |
| `NOMOS_SETUP_KEY_LOCAL` | Yerel kurulum anahtari muafiyeti. Yayinda yok; `0` = digerlerinde de kapatir.<br/>Local setup-key exemption. None in production; `0` = disables it elsewhere too. | `1` | Hayir / No | `1` (acik / on) |
| `NOMOS_TERRAIN_CACHE_MB` | Arazi doseme onbellegi tavani (MB). En az 16.<br/>Terrain tile cache limit (MB). Minimum 16. | `512` | Hayir / No | `512` |
| `NOMOS_SOCKET_MAX_MB` | Soket paket boyut tavani (MB). 1-200. 20 MB'ya yakin degerler buyuk iceri aktarmayi kesirebilir.<br/>Socket packet size limit (MB). Range 1-200. Values close to 20 MB can break large imports. | `25` | Hayir / No | `25` |
| `NOMOS_EVENT_LIMIT_SCALE` | Baglanti basina olay sikligi siniri carpani. `0` = kapali; 1-20.<br/>Per-connection event rate limit factor. `0` = off; range 1-20. | `1` | Hayir / No | `1` |
| `NOMOS_BACKUP_DIR` | Ikinci (harici) yedek klasoru, mutlak yol. Belirtilmezse otomatik yerel klasor kullanilir.<br/>Second (external) backup folder, absolute path. If unset, an automatic local folder is used. | `/var/backups/nomos-map` | Hayir / No | Otomatik yerel klasor |
| `NODE_ENV` | Calisma ortami. `production` = kurulum anahtari ve soket jetonu zorunlu.<br/>Runtime environment. `production` = setup key and socket token required. | `production` | Hayir / No | Gelistirme / development |
| `PORT` | Sunucu portu.<br/>Server port. | `3000` | Hayir / No | `3000` |
| `HOST` | Sunucu dinleme adresi.<br/>Server listen address. | `0.0.0.0` | Hayir / No | `0.0.0.0` |

Diger, isletme amacli degiskenler (baslatici ve araclarda kullanilir):
`NOMOS_PORT`, `NOMOS_NO_TUNNEL`, `NOMOS_NO_BROWSER`, `NOMOS_TUNNEL_PROTOCOL`,
`NOMOS_SOCKET_AUTH`, `NOMOS_HANG_SECONDS`, `NOMOS_PYTHON`. Bunlar icin ayrı bir
tablo yoktur; koddaki varsayilanlari gecerlidir.

Other, operations-focused variables (used by the starter script and tools):
`NOMOS_PORT`, `NOMOS_NO_TUNNEL`, `NOMOS_NO_BROWSER`, `NOMOS_TUNNEL_PROTOCOL`,
`NOMOS_SOCKET_AUTH`, `NOMOS_HANG_SECONDS`, `NOMOS_PYTHON`. No separate table
for them; the defaults in the code apply.

---

## 2. Onemli notlar / Important notes

### Kurulum anahtari / Setup key

`NOMOS_SETUP_KEY` tek gerekli degiskendir ve `NODE_ENV=production` (yayin /
Docker imaji) oldugunda **zorunludur**. Degilse sunucu baslatilirken uyari
verilir ve adresi bilen herkes komite acabilir.

`NOMOS_SETUP_KEY` is the only required variable and is **mandatory** when
`NODE_ENV=production` (production / Docker image). Otherwise the server warns
at startup and anyone who knows the address can create committees.

Uretim icin uzun, rastgele bir anahtar olusturun:

For production, generate a long, random key:

```bash
openssl rand -base64 24
```

Ornek deger (`buraya-uzun-rastgele-bir-anahtar-yazin` / `sample key`) asla
kullanilmaz; sunucu ornek anahtarla acilmayı reddeder (kod: `NOMOS_SETUP_KEY_SAMPLE`).

The sample value (`buraya-uzun-rastgele-bir-anahtar-yazin`) must never be used;
the server refuses to start with the sample key (code `NOMOS_SETUP_KEY_SAMPLE`).

`.env` dosyasi asla depoya veya herkese paylanmaz; sadece `.env.example` depodadir.

The `.env` file is never committed or shared; only `.env.example` is in the repository.

### Yayin / Production

`NODE_ENV=production` ikinde:
- `NOMOS_SETUP_KEY` gerekli.
- Soket el sıkismasi her zaman jeton ister (`NOMOS_SOCKET_AUTH=0` yok sayilir).
- `NOMOS_SETUP_KEY_LOCAL=0` gibi yerel muafiyetler etkisizdir.

With `NODE_ENV=production`:
- `NOMOS_SETUP_KEY` is required.
- The socket handshake always requires a token (`NOMOS_SOCKET_AUTH=0` is ignored).
- Local exemptions such as `NOMOS_SETUP_KEY_LOCAL=0` are ineffective.

### Vekil / Proxy arkasi

Sunucu bir tunel (cloudflared) veya vekil (Caddy) arkasi calisiyorsa
gercek ziyaretici IP'si icin `TRUST_PROXY` ayarlanmalidir. `loopback`
(tavsiye) ya da vekil sayisi (orn. `1`) yazin. `true` kullanilmamalidir;
her ziyaretcinin IP'sini uydurabilmesine neden olur ve giris sinirlari
bozulur.

When the server runs behind a tunnel (cloudflared) or a proxy (Caddy),
`TRUST_PROXY` must be set for real visitor IPs. Use `loopback` (recommended)
or the number of proxies (e.g. `1`). Do not use `true`; it lets every visitor
fake their IP and breaks sign-in limits.

### Veri ve yedek klasorleri / Data and backup folders

`NOMOS_DATA_DIR` komiteleri, yedekleri ve arazi onbesini tutar. Varsayilan
yer (OneDrive'e eslenmeyen bir yerel klasor, yoksa `data/`) yeterli ise
degistirmek gerekmez.

`NOMOS_DATA_DIR` holds committees, backups and the terrain cache. The default
location (a local folder not synced to OneDrive, or `data/`) is sufficient;
change it only if needed.

`NOMOS_BACKUP_DIR` verilen ise ikinci bir yedek buraya alinir. Mutlak yol
olmali.

`NOMOS_BACKUP_DIR`, if set, takes a second backup into that folder. Must be an
absolute path.

---

## 3. Nasil kullanilir / How to use

1. `.env.example` yani bu referansin kopyasini `.env` olarak kaydedin.
2. `NOMOS_SETUP_KEY` ile basli degerleri doldurun.
3. Sunucuyu `npm start` (ya da `Nomos Başlat` betigi) ile baslatın.

1. Copy `.env.example` (this reference) to `.env`.
2. Fill in the values, starting with `NOMOS_SETUP_KEY`.
3. Start the server with `npm start` (or the `Nomos Başlat` script).
