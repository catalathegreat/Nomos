# Zorby Map'i kalıcı bir sunucuya taşımak

Bu rehber Zorby Map'i kendi bilgisayarınızdan (siyah pencere + geçici `trycloudflare.com` adresi) 7/24 açık, kendi alan
adınızla çalışan bir sunucuya taşır. Hesap açma, alan adı ve ödeme adımlarını sizin yapmanız gerekiyor; gerisi komut
kopyalayıp yapıştırmaktan ibaret.

Üç yol var:

- **Önerilen yol: küçük bir sanal sunucu (VPS) + Docker Compose + Caddy.** Sabit fiyat, kalıcı disk, uyku yok. Caddy
  HTTPS sertifikasını kendisi alır ve yeniler. İşletim sistemi güncellemeleri sizde, ama otomatik güncelleme açılınca
  neredeyse kendi kendine işler.
- Docker kurmadan aynı VPS'te Node.js, bir systemd hizmeti ve Caddy ile (3.9). Adımlar biraz daha uzun, sonuç aynı.
- **Yedek yol: Fly.io.** Sunucu yönetmek istemezseniz. Daha az komut, ama disk tek makineye bağlı ve site dışı yedek
  burada daha da önemli.

Neden tek sunucu: Zorby Map bütün komiteleri tek süreçte, bellekte tutar ve diske yazar. Aynı anda iki kopya çalışamaz
(ikincisi "zaten çalışıyor" deyip kapanır). Bu yüzden "otomatik ölçekleme", "2 replika" gibi seçenekleri açmayın.

## İçindekiler

1. [Maliyet](#1-maliyet)
2. [Hazırlık](#2-hazırlık)
3. [Önerilen yol: VPS](#3-önerilen-yol-vps)
4. [İlk açılış ve kurulum anahtarı](#4-ilk-açılış-ve-kurulum-anahtarı)
5. [Mevcut komiteleri taşımak](#5-mevcut-komiteleri-taşımak)
6. [Güncelleme](#6-güncelleme)
7. [Yedek ve geri yükleme](#7-yedek-ve-geri-yükleme)
8. [İzleme](#8-izleme)
9. [Yedek yol: Fly.io](#9-yedek-yol-flyio)
10. [Sorun giderme](#10-sorun-giderme)

## 1. Maliyet

Fiyatlar **Kasım 2026 itibarıyla yaklaşık** değerlerdir; sağlayıcılar 2026'da fiyatlarını birkaç kez değiştirdi. Hesap
açmadan önce resmi sayfadan doğrulayın.

| Seçenek | Yaklaşık aylık | Not |
|---|---|---|
| DigitalOcean Basic Droplet, 2 GB RAM, 1 vCPU, 50 GB disk | 12 $ + haftalık yedek 2,4 $ | Türkiye'ye en yakın bölge Frankfurt ya da Amsterdam |
| Hetzner Cloud CX23, 2 vCPU, 4 GB RAM, 40 GB disk | 5,99 € (KDV hariç) | En ucuzu; denetim sırasında resmi sayfa planları "şu an mevcut değil" gösteriyordu |
| Fly.io, paylaşımlı 1 vCPU, 1 GB RAM, 3 GB disk | 7-8 $ | Yedek yol (bölüm 9) |
| Alan adı (`.com`) | yılda 10-15 $ | Cloudflare Registrar, Namecheap gibi |

Kaynaklar (denetim raporu `docs/denetim/gece-2026-11-09/yayin.md` bölüm 4):

- Hetzner: https://www.hetzner.com/cloud/cost-optimized ve https://www.hetzner.com/cloud/regular-performance
- Fly.io fiyat güncellemesi: https://fly.io/pricing-update/ , disk belgesi: https://docs.fly.io/volumes/overview
- DigitalOcean (ikincil kaynaklar): https://www.temperstack.com/plans/digitalocean/ ,
  https://compasspicks.pages.dev/articles/digitalocean-review

Ücretsiz planları (Render ücretsiz, Oracle Always Free) önermiyoruz: biri 15 dakika sonra uyuyup diski sıfırlıyor, öbürü
boşta görünen makineyi geri alabiliyor. İkisinde de komiteler kaybolabilir.

## 2. Hazırlık

Gerekenler:

- Bir banka kartı (sağlayıcı ve alan adı için).
- Kendi bilgisayarınızda Zorby Map klasörü (bu depo) ve Node.js (zaten kurulu).
- Bir SSH anahtarı. Windows'ta PowerShell'i açıp şunu yazın, sorulara Enter ile geçin:

  ```powershell
  ssh-keygen -t ed25519
  ```

  Ortaya çıkan `C:\Users\<adınız>\.ssh\id_ed25519.pub` dosyasının içeriği "açık anahtar"dır; sağlayıcı isteyince bunu
  yapıştıracaksınız. `id_ed25519` (uzantısız) dosyası gizlidir, kimseyle paylaşmayın.

Bu rehberde alan adı örneği `harita.ornek.com`. Her yerde kendi adınızla değiştirin.

## 3. Önerilen yol: VPS

### 3.1 Alan adı

1. Bir alan adı alın (ör. Cloudflare Registrar ya da Namecheap). Zorby Map için bir alt alan adı kullanacağız:
   `harita.ornek.com`.
2. DNS ayarlarını şimdilik açık bırakın; sunucunun IP adresini öğrenince geri döneceksiniz (3.4).

### 3.2 Sunucu hesabı ve makine

DigitalOcean ya da Hetzner'da hesap açın ve yeni bir makine oluşturun:

- İşletim sistemi: **Ubuntu 24.04 LTS**
- Boyut: **en az 2 GB RAM** (1 GB'ta büyük bir çatışma hesabı belleği zorlar)
- Bölge: Frankfurt (ya da Amsterdam, Nürnberg)
- Kimlik doğrulama: **SSH anahtarı** (2. bölümdeki `.pub` dosyasının içeriği). Şifreyle girişi seçmeyin.
- Sağlayıcının **yedek** seçeneğini açın (DigitalOcean'da "Backups", Hetzner'da "Backups"). Makinenin tamamını haftalık ya
  da günlük kopyalar; en kolay ikinci güvencedir.

Makine açılınca sağlayıcı bir **IP adresi** gösterir (ör. `203.0.113.10`). Not alın.

### 3.3 Güvenlik duvarı

Sağlayıcının panelinde bir güvenlik duvarı (DigitalOcean: "Networking > Firewalls", Hetzner: "Firewalls") oluşturup bu
makineye bağlayın. Gelen bağlantılarda **yalnız** şunlara izin verin:

| Port | Ne için |
|---|---|
| 22 (TCP) | SSH, sunucuya bağlanmak |
| 80 (TCP) | HTTP, sertifika alımı ve HTTPS'e yönlendirme |
| 443 (TCP ve UDP) | HTTPS |

3000 portunu açmayın. Uygulama zaten dışarıya açılmıyor; yalnız Caddy 80 ve 443'te dinliyor.

### 3.4 DNS kaydı

Alan adınızın DNS panelinde bir kayıt ekleyin:

| Tür | Ad | Değer |
|---|---|---|
| A | `harita` | sunucunun IP adresi |

Cloudflare DNS kullanıyorsanız ilk kurulumda bulut simgesini **gri** (yalnız DNS) bırakın. Caddy sertifikayı aldıktan
sonra isterseniz turuncuya çevirebilirsiniz (WebSocket destekleniyor). Kaydın yayılması birkaç dakika sürebilir.

### 3.5 Sunucuya bağlanmak ve Docker'ı kurmak

Kendi bilgisayarınızda PowerShell'den bağlanın:

```powershell
ssh root@203.0.113.10
```

Sunucuda sırayla:

```bash
apt update && apt -y upgrade
apt -y install docker.io docker-compose-v2 unattended-upgrades unzip
systemctl enable --now docker
dpkg-reconfigure -plow unattended-upgrades
```

Son komut otomatik güvenlik güncellemelerini açar ("Yes" deyin). Docker'ın çalıştığını görmek için:

```bash
docker compose version
```

### 3.6 Zorby Map'i sunucuya kopyalamak

Kendi bilgisayarınızda, Zorby Map klasöründe bir paylaşım paketi üretin. Paket komitelerinizi içermez, yalnız programı:

```powershell
npm run paketle
```

`paket` klasöründe `zorby-map-<sürüm>-<tarih>.zip` oluşur. Sunucuya gönderin (dosya adını kendinizinkiyle değiştirin):

```powershell
scp paket\zorby-map-1.0.0-2026-11-09.zip root@203.0.113.10:/opt/
```

Sunucuda açın:

```bash
cd /opt && unzip -o zorby-map-1.0.0-2026-11-09.zip
cd /opt/zorby-map/deploy
```

### 3.7 Ayar dosyası

```bash
cp ornek.env .env
openssl rand -base64 24
nano .env
```

`openssl` satırı rastgele bir dize basar; onu kurulum anahtarı olarak kullanın. `.env` dosyasında:

- `ZORBY_DOMAIN=harita.ornek.com` (kendi alan adınız, `https://` olmadan)
- `ZORBY_SETUP_KEY=` sonrasına az önceki rastgele dize
- `ZORBY_WAR_HEAP_MB=512` (2 GB'lık makine için; değiştirmeyin)

Kaydedip çıkın (nano'da Ctrl+O, Enter, Ctrl+X). Kurulum anahtarını parola yöneticinize de yazın.

### 3.8 Başlatmak

```bash
docker compose up -d --build
docker compose logs -f app
```

İlk derleme birkaç dakika sürer. Günlükte şuna benzer bir satır görmelisiniz:

```
Zorby Map çalışıyor / is running  (0 oturum yüklendi / sessions loaded, veri / data: /data/sessions)
```

Ctrl+C ile günlükten çıkın (site çalışmaya devam eder). Tarayıcıda `https://harita.ornek.com` adresini açın. Sertifika ilk
istekte alınır; ilk açılış birkaç saniye sürebilir.

Kullanılan dosyalar: `Dockerfile` (imaj), `deploy/compose.yaml` (uygulama + Caddy), `deploy/Caddyfile` (HTTPS ve vekil).
Uygulama verisi `zorby_zorby-data` adlı Docker biriminde durur; makineyi yeniden başlatmak ya da imajı yenilemek veriyi
silmez.

### 3.9 Docker'sız: Node.js ve systemd

Docker kurmak istemezseniz aynı makinede Zorby Map doğrudan Node.js ile, bir systemd hizmeti olarak çalışır. Ayarlar
Docker imajıyla aynıdır (`NODE_ENV=production`, kurulum anahtarı her istekte sorulur, yerel ağ adresi yazılmaz). Uygulama
yalnız `127.0.0.1:3000`'i dinler; dışarıya Caddy açar ve HTTPS sertifikasını o alır. 3.1-3.4 (alan adı, makine,
güvenlik duvarı, DNS) aynen geçerli; 3.5'teki Docker satırı yerine şunlar:

```bash
apt update && apt -y upgrade
apt -y install unattended-upgrades unzip caddy
dpkg-reconfigure -plow unattended-upgrades
curl -fsSL https://deb.nodesource.com/setup_24.x -o /tmp/nodesource_setup.sh
bash /tmp/nodesource_setup.sh
apt -y install nodejs
```

Ubuntu'nun kendi `nodejs` paketi Zorby Map için eski (en az 22.15 gerekir); bu yüzden NodeSource deposu. Komut değiştiyse
güncelini https://nodejs.org/en/download sayfasında "Linux" altında bulursunuz.

Zip'i 3.6'daki gibi `/opt` altına açın, sonra:

```bash
cd /opt/zorby-map
node tools/node-surumu.cjs && echo tamam
useradd --system --home /var/lib/zorby-map --shell /usr/sbin/nologin zorby
npm ci --omit=dev --no-audit --no-fund
install -d -m 700 /etc/zorby-map
install -m 600 deploy/zorby-map.env.ornek /etc/zorby-map/zorby-map.env
openssl rand -base64 24
nano /etc/zorby-map/zorby-map.env
```

`zorby-map.env` dosyasında `ZORBY_SETUP_KEY=` sonrasına rastgele dizeyi, `ZORBY_PUBLIC_URL=` sonrasına
`https://harita.ornek.com` (kendi alan adınız) yazın. Örnek anahtarla sunucu açılmaz. Sonra hizmeti ve Caddy'yi açın
(`ALAN=` satırına kendi alan adınızı yazın):

```bash
cp deploy/zorby-map.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now zorby-map
journalctl -u zorby-map -n 20
ALAN=harita.ornek.com
sed "s/harita.ornek.com/$ALAN/" deploy/Caddyfile.node > /etc/caddy/Caddyfile
systemctl reload caddy
```

Günlükte "Zorby Map çalışıyor" satırı görünmeli; site
`https://harita.ornek.com` adresinde açılır.

Bu kurulumda farklı olanlar:

- Komiteler `/var/lib/zorby-map` altında (systemd oluşturur ve `zorby` kullanıcısına verir). Yedek betiği:
  `sh /opt/zorby-map/tools/yedekle.sh /var/lib/zorby-map /root/zorby-yedek` (crontab satırı 7. bölümdeki gibi, yalnız
  veri klasörü bu). Geri yüklemede `docker compose stop app` yerine `systemctl stop zorby-map`, `chown -R 1000:1000`
  yerine `chown -R zorby:zorby /var/lib/zorby-map`, sonunda `systemctl start zorby-map`.
- Güncelleme: yeni zip'i `/opt` altına açın (`/etc/zorby-map/zorby-map.env` yerinde kalır), sonra
  `cd /opt/zorby-map && npm ci --omit=dev --no-audit --no-fund && systemctl restart zorby-map`.
- Komiteleri taşırken (5. bölüm Yol B) hedef `/var/lib/zorby-map`, kullanıcı `zorby:zorby`.
- Günlük: `journalctl -u zorby-map -f`. Durdurmak: `systemctl stop zorby-map` (son kayıt ve yedek yazılır).
- Node başka bir yerdeyse (`command -v node`) birim dosyasındaki `ExecStart=/usr/bin/node` satırını değiştirin.
- Bellek ayarları birim dosyasındaki `Environment=` satırlarında (2 GB'lık makine için hazır).

### 3.10 Geçici deneme: başlatıcıyla

Herhangi bir Linux makinede (sunucu dahil) klasörde `sh "Zorby Map Başlat.sh"` evdeki bilgisayardaki gibi çalışır: Node
sürümüne bakar, paketleri kurar, siteyi açar; `cloudflared` kuruluysa geçici bir `trycloudflare.com` adresi verir.
Terminal kapanınca site de kapanır ve adres her açılışta değişir. Kalıcı kurulum için 3.5-3.8 ya da 3.9.

Dikkat: kurulum anahtarını (4. bölüm) başlatıcı yalnız `cloudflared` ile internet adresi açarken üretir. `cloudflared`
yoksa (ya da `ZORBY_NO_TUNNEL=1` ile) anahtar yoktur ve site bütün ağ arayüzlerinde (`0.0.0.0`) dinler. Evde bu "aynı
Wi-Fi" demektir; genel IP adresi olan bir sunucuda ise internetteki herkes anahtarsız komite açabilir. Sunucuda tünelsiz
denemeyi şu iki yoldan biriyle yapın:

- Yalnız sunucunun kendisinden: `HOST=127.0.0.1 sh "Zorby Map Başlat.sh"` (kendi bilgisayarınızdan erişmek için
  `ssh -L 3000:127.0.0.1:3000 root@<sunucu>`; port 3000 doluysa başlatıcı başka bir port seçer ve pencerede yazar).
- Dışarıya açıksa anahtarla: `ZORBY_SETUP_KEY=<uzun rastgele anahtar> sh "Zorby Map Başlat.sh"`; komite açarken bu
  anahtar sorulur.

Genel IP adresli makinede kalıcı yol 3.5-3.9'dur.

## 4. İlk açılış ve kurulum anahtarı

Sitede "Yeni oturum oluştur" formunda bir **Kurulum anahtarı** alanı görünür. `.env`'deki `ZORBY_SETUP_KEY` değerini
yazın. Anahtar yalnız komite açarken ve proje dosyası içe aktarırken sorulur; delegeler giriş yaparken hiç görmez.

- Anahtarı **delegelere vermeyin**. Delegelere adres ve katılım kodu yeter.
- Anahtar olmadan adresi bulan biri komite açamaz, sunucuyu dolduramaz.
- Anahtarı yalnız güvendiğiniz düzenleyicilere verin. Anahtarı bilen biri saatte 20 komite açabilir ve her komitede canlı
  bağlantı tutabilir; aynı ağdan bütün komitelerdeki toplam `ZORBY_SOCKETS_PER_IP_TOTAL` ile sınırlıdır (varsayılanı yığın
  tavanının dörtte biri, bağlantı başına yaklaşık 15 KB; Docker'da 13.107, Fly'da 8.738). Birden çok ağdan gelen biri bu
  sınırı her ağ için ayrı kullanır; bellek `docker stats` ile izlenir (8. bölüm).
- Yeni komitenin Kriz Masası şifresi en az 8 karakter olmalı.
- Anahtarı değiştirmek için `.env`'i düzenleyip `docker compose up -d` çalıştırın.
- `ornek.env`'deki örnek değeri (`buraya-uzun-rastgele-bir-anahtar-yazin`) değiştirmeyi unutursanız sunucu açılmaz ve
  günlükte iki dilli bir hata yazar. 16 karakterden kısa anahtar için de günlükte uyarı çıkar.
- Docker imajında (`NODE_ENV=production`) anahtar her istekte sorulur; sunucunun kendi içinden gelen istek de muaf değil.
  Kendi bilgisayarında (başlatıcıyla ya da `npm start`) çalışan kurulumda bu bilgisayardan açılan komite anahtar istemez;
  bunun için adres çubuğunda `localhost` ya da `127.0.0.1` olmalı (makine adıyla ya da Wi-Fi adresiyle açılınca anahtar
  sorulur).
  Önüne başlık eklemeyen bir aracı koyduysanız (nginx'in varsayılan `proxy_pass`'i, `ssh -R`, socat, TCP tünelleri)
  internetten gelen istek de yerel görünür; o zaman `ZORBY_SETUP_KEY_LOCAL=0` verin.

## 5. Mevcut komiteleri taşımak

### Yol A: proje dosyasıyla (önerilen, komite komite)

1. Kendi bilgisayarınızda Zorby Map'i her zamanki gibi açın, komiteye Kriz Masası olarak girin.
2. Hesap menüsünden **Proje dosyasını indir**. Bir `.zorby` dosyası iner (isterseniz şifreleyin).
3. Yeni sitede giriş ekranındaki **Proje dosyasından aç** ile dosyayı seçin; kurulum anahtarı sorulur.
4. Kullanıcı adları, şifreler, katmanlar, birlikler ve kayıt noktaları korunur. **Katılım kodu yenilenir:** delegelere yeni
   adresi ve yeni kodu gönderin.

Dosya çok büyükse indirirken "geri yüklenemez" uyarısı çıkar (sınır 40 MB). O zaman eski kayıt noktalarını silip yeniden
indirin ya da Yol B'yi kullanın.

### Yol B: bütün veri klasörü (katılım kodları değişmez)

Bütün komiteler, kodları, otomatik yedekler ve arşiv tek seferde gider.

1. Kendi bilgisayarınızda Zorby Map'i **kapatın** (siyah pencereyi kapatın).
2. Dosya Gezgini'nde `%LOCALAPPDATA%\ZorbyMap\data` klasörünü açın, içindekileri seçip zip yapın (`data.zip`). `.lock`
   dosyası varsa zip'e koymayın.
3. Sunucuya gönderin ve yerleştirin:

   ```powershell
   scp data.zip root@203.0.113.10:/opt/
   ```

   ```bash
   cd /opt/zorby-map/deploy
   docker compose stop app
   V=/var/lib/docker/volumes/zorby_zorby-data/_data
   unzip -o /opt/data.zip -d "$V"
   rm -f "$V/.lock"
   chown -R 1000:1000 "$V"
   docker compose start app
   docker compose logs --tail=20 app
   ```

   Günlükte "N oturum yüklendi" sayısı komite sayınızla aynı olmalı.
4. Taşıdıktan sonra iki yeri birden kullanmayın: yerel kopya artık eski kalır.

## 6. Güncelleme

Komite sırasında güncelleme yapmayın; delegeler birkaç saniyelik kopma yaşar ve açık sekmeler "Zorby Map güncellendi,
sayfayı yenileyin" bandını görür.

1. Kendi bilgisayarınızda yeni paketi üretin (`npm run paketle`) ve 3.6'daki gibi sunucuya kopyalayıp açın. `.env`
   dosyanız `deploy` klasöründe kalır, zip onu ezmez.
2. Sunucuda:

   ```bash
   cd /opt/zorby-map/deploy
   docker compose up -d --build
   docker compose logs --tail=20 app
   ```

Eski sürüme dönmek için önceki zip'i açıp aynı komutu çalıştırın. Komite verisi birimde durduğu için kaybolmaz; ama bir
sürümün açtığı veriyi daha eski bir sürümle açmayın (README "Bu sürüme geçiş").

## 7. Yedek ve geri yükleme

Zorby Map her değişikliği anında diske yazar ve 10 dakikada bir komite yedeği alır, ama bunların hepsi **aynı diskte**.
Disk bozulursa ya da makine silinirse birlikte gider. Üç katman öneriyoruz:

1. **Sağlayıcının makine yedeği** (3.2'de açtınız).
2. **Günlük yedek paketi**: `tools/yedekle.sh` veri klasörünü (kilit ve indirilebilir önbellekler hariç) tarih damgalı bir
   `.tar.gz` yapar, en yeni 14 paketi tutar:

   ```bash
   mkdir -p /root/zorby-yedek
   sh /opt/zorby-map/tools/yedekle.sh /var/lib/docker/volumes/zorby_zorby-data/_data /root/zorby-yedek
   ```

   Her gece çalışması için `crontab -e` ile şu satırı ekleyin:

   ```
   30 3 * * * sh /opt/zorby-map/tools/yedekle.sh /var/lib/docker/volumes/zorby_zorby-data/_data /root/zorby-yedek >> /var/log/zorby-yedek.log 2>&1
   ```

3. **Site dışı kopya**: aynı diskteki paket yetmez. Bir nesne deposu hesabı açın (Backblaze B2 ya da Hetzner Storage Box),
   `apt install rclone` ile rclone'u kurup `rclone config` ile bağlayın, crontab satırının başına hedefi ekleyin:

   ```
   30 3 * * * RCLONE_HEDEF=b2:zorby-yedek sh /opt/zorby-map/tools/yedekle.sh /var/lib/docker/volumes/zorby_zorby-data/_data /root/zorby-yedek >> /var/log/zorby-yedek.log 2>&1
   ```

Ek güvence: büyük bir oturumdan önce Kriz Masası olarak "Proje dosyasını indir".

Kendi bilgisayarınızda çalışan sunucunun "bu bilgisayardaki ikinci yedeği" (ev klasöründeki `Zorby Map Yedekleri`,
`docs/SPEC-v23.md`) sunucu kurulumunda kapalıdır: `NODE_ENV=production` ya da `ZORBY_DATA_DIR` verilmişse alınmaz, yukarıdaki
üç katman onun yerini tutar. Yine de isterseniz `ZORBY_BACKUP_DIR` ile veri klasörünün dışında tam yollu bir klasör verin (iç
içe klasör reddedilir). İki kurulumda da klasörün ayrıca yazılabilir yapılması gerekir. (Bu satırlar gerçek bir sunucuda
denenmedi.)

Docker: `deploy/compose.override.yaml` dosyası açın (`docker compose` onu kendiliğinden okur); `.env`'e yazmak yetmez.

```yaml
services:
  app:
    environment:
      ZORBY_BACKUP_DIR: /yedek
    volumes:
      - /srv/zorby-yedek:/yedek
```

```bash
install -d -m 700 -o 1000 -g 1000 /srv/zorby-yedek
cd /opt/zorby-map/deploy && docker compose up -d
```

systemd: birim yalnız `StateDirectory`'ye yazabilir (`ProtectSystem=strict`); klasörü ayrıca açmak gerekir.

```bash
install -d -m 700 -o zorby -g zorby /var/backups/zorby-map
systemctl edit zorby-map        # açılan dosyaya şu üç satır:
#   [Service]
#   Environment=ZORBY_BACKUP_DIR=/var/backups/zorby-map
#   ReadWritePaths=/var/backups/zorby-map
systemctl restart zorby-map
```

Evdeki bilgisayardan sunucuya geçerken o bilgisayarın en yeni yedek dosyası da kullanılabilir. Makinede Node.js gerekir (Docker
imajında `tools/` yoktur). Geri yükleme klasörü root olarak yazar; son satır sahibini düzeltir.

```bash
# Docker
cd /opt/zorby-map/deploy && docker compose stop app && cd ..
V=/var/lib/docker/volumes/zorby_zorby-data/_data
ZORBY_DATA_DIR=$V node tools/yedek.mjs geri-yukle "/root/Zorby Map 2026-11-24 14-30.zip" --onayla
chown -R 1000:1000 "$V" && cd deploy && docker compose up -d

# systemd
systemctl stop zorby-map && cd /opt/zorby-map
ZORBY_DATA_DIR=/var/lib/zorby-map node tools/yedek.mjs geri-yukle "/root/Zorby Map 2026-11-24 14-30.zip" --onayla
chown -R zorby:zorby /var/lib/zorby-map && systemctl start zorby-map
```

Sunucudaki klasörde komite varsa silinmez, yanına `_data-onceki-<zaman>` (Docker) ya da `zorby-map-onceki-<zaman>` (systemd) adıyla
alınır.

### Geri yükleme

```bash
cd /opt/zorby-map/deploy
docker compose stop app
V=/var/lib/docker/volumes/zorby_zorby-data/_data
mkdir -p /root/eski-veri && cp -a "$V/." /root/eski-veri/
tar -xzf /root/zorby-yedek/zorby-yedek-20261109-033000.tar.gz -C "$V"
rm -f "$V/.lock"
chown -R 1000:1000 "$V"
docker compose start app
```

`cp -a` satırı geri yüklemeden önceki hali `/root/eski-veri` altına kaydeder; hiçbir şey kaybolmaz. Tek bir komitenin
otomatik yedeğine dönmek için bunlara gerek yok: sitede Geçmiş sekmesi, "Otomatik yedekler".

**İlk ay en az bir kez geri yüklemeyi deneyin** (ör. ayrı bir test makinesinde). Denenmemiş yedek, yedek sayılmaz.

## 8. İzleme

- **Sağlık adresi:** `https://harita.ornek.com/api/health`. Her şey yolundaysa `{"ok":true,...}`, veri klasörü başka bir
  sunucuya geçtiyse ya da kayıtlar art arda diske yazılamıyorsa 503 döner.
- Ücretsiz bir izleme servisinde (UptimeRobot, Better Stack) bu adres için 5 dakikalık denetim kurun; site düşünce e-posta
  gelir.
- Günlük: `docker compose logs --tail=100 app`. Docker günlük dosyalarını 10 MB x 3 ile sınırlar.
- **Erişim günlüğü:** `deploy/Caddyfile` istek satırlarını yazmaz (Caddy'de `log` yönergesi yok). Tarayıcı oturum
  jetonunu soket bağlantısının adres sorgusunda (`zt=...`) gönderir; günlüğü okuyabilen biri o jetonla girebilir.
  Caddy'ye `log` eklerseniz ya da nginx gibi başka bir vekilde erişim günlüğü açarsanız sorgu dizgisini maskeleyin:
  nginx'te `$request` yerine `$uri` yazan bir `log_format`, Caddy'de `log` altında `format filter` ile `request>uri`
  alanından `zt` parametresini silen `query` süzgeci.
- Disk: `df -h /`. Zorby Map boş yer 512 MB'ın altına inince yeni komite açmayı durdurur (eski komiteler çalışmaya devam
  eder) ve arşiv ile çöp kutusunda 1000 komiteye varınca da durur. Sunucu hiçbir şeyi kendiliğinden silmez; yer açmak
  için `/var/lib/docker/volumes/zorby_zorby-data/_data/trash` altındaki eski klasörleri elle silebilirsiniz.
  Tek istisna arazi önbelleği (`terrain-cache/`, kullanıcı verisi değil): `ZORBY_TERRAIN_CACHE_MB` (varsayılan 512)
  aşılınca en uzun süredir kullanılmayan yükseklik döşemeleri silinir. Küçük diskte daha küçük bir değeri
  `deploy/compose.yaml` içinde `environment:` altına `ZORBY_TERRAIN_CACHE_MB` satırıyla verin.
- Bellek: `docker stats zorby-app-1`. Docker kurulumu `ZORBY_IDLE_UNLOAD_MIN=30` verir: 30 dakikadır kimsenin bağlı
  olmadığı ve kullanmadığı komite son hâliyle diske yazılır, değiştiyse yedeği alınır ve bellekten çıkar. Biri girince,
  katılım kodunu yazınca ya da bağlanınca diskten geri yüklenir; büyük bir komitede bu ilk erişim yaklaşık bir saniye
  sürer. Hiçbir şey silinmez. Günlükte her çıkarma ve geri yükleme için iki dilli tek satır vardır ("bellekten
  çıkarıldı", "diskten yeniden yüklendi"). Kapatmak için `.env`'e `ZORBY_IDLE_UNLOAD_MIN=0` yazıp
  `docker compose up -d`. Süreç belleği (RSS) çıkarmadan sonra hemen küçülmeyebilir; boşalan yer yeniden yüklenen
  komitelere kullanılır. Fly.io kurulumunda (`deploy/fly.toml`) bu değişken verilmemiştir, yani kapalıdır.

## 9. Yedek yol: Fly.io

Sunucu yönetmek istemezseniz. `deploy/fly.toml` hazır.

1. https://fly.io adresinde hesap açın ve kart ekleyin. Kendi bilgisayarınıza `flyctl`'i kurun (resmi belgedeki
   PowerShell komutuyla), sonra `fly auth login`.
2. `deploy/fly.toml` dosyasında `app = "zorby-map-ornek"` ve `ZORBY_PUBLIC_URL` satırındaki adı kendi seçeceğiniz benzersiz
   bir adla değiştirin.
3. Zorby Map klasöründe:

   ```powershell
   fly apps create zorby-map-adiniz
   fly volumes create zorby_data --region fra --size 3 --config deploy/fly.toml
   fly secrets set ZORBY_SETUP_KEY=<openssl rand -base64 24 ile ürettiğiniz anahtar> --config deploy/fly.toml
   fly deploy --config deploy/fly.toml --dockerfile Dockerfile
   ```

4. Site `https://zorby-map-adiniz.fly.dev` adresinde açılır. Kendi alan adınız için: `fly certs add harita.ornek.com
   --config deploy/fly.toml`; komutun söylediği DNS kaydını ekleyin ve `ZORBY_PUBLIC_URL`'i güncelleyip yeniden
   `fly deploy` çalıştırın.

Dikkat:

- `fly.toml`'da `auto_stop_machines = "off"` ve tek makine kalmalı. Makine sayısını artırmayın.
- Fly diski tek makineye bağlıdır ve kopyalanmaz. Fly günlük disk görüntüsü alıyor, ama site dışı yedek için düzenli
  "Proje dosyasını indir" ya da `fly ssh console` ile veri klasörünü (`/data`) indirmek gerekir.
- Güncelleme: yeni kodla aynı `fly deploy` komutu.

## 10. Sorun giderme

| Belirti | Neden ve çözüm |
|---|---|
| Tarayıcı sertifika hatası veriyor | DNS kaydı henüz yayılmadı ya da 80/443 kapalı. `docker compose logs caddy` bakın, birkaç dakika bekleyin |
| "Kurulum anahtarı yanlış" | `.env`'deki değerle aynı yazın (baştaki ve sondaki boşluk önemsiz). Değiştirdiyseniz `docker compose up -d` |
| "Çok fazla deneme" | Komite açmada yanlış kurulum anahtarı denemeleri bir saat sayılır; bekleyin. Komite açma ve proje dosyası içe aktarma ağ başına (IPv4 adresi ya da IPv6 /64) saatte en çok 20'dir. Girişte yanlış deneme sayılmaz, bu uyarı girişte çıkmaz |
| "Sunucu şu an çok yoğun" (girişte) | Şifre doğrulama kuyruğu o ağ (IPv4 adresi ya da IPv6 /48 bloğu) ya da o adres ve hesap için dolu: aynı ağdan çok sayıda giriş denemesi sürüyor. Sunucu genelindeki sıra (5.000 bekleyen) dolduğunda yanıtı en çok bekleyeni olan ağ alır; başka ağlardan gelen giriş sıraya girer, bekleme deneme yapan ağ sayısıyla ve selin bağlantı sayısıyla uzar (README adım 2). Bekletme süresi yoktur; birkaç saniye sonra yeniden deneyin. Uzun sürerse sunucu günlüğündeki `[giriş]` satırlarına bakın. Tünel ya da vekil arkasında `TRUST_PROXY` ayarlı değilse bütün ziyaretçiler tek adres sayılır |
| "Bu hesapla bu ağdan çok sık giriş yapıldı" | Aynı ağdan aynı hesapla bir dakikada 90'dan fazla başarılı giriş yapıldı. Bir dakika bekleyin. Yalnız doğru şifre sayılır |
| Günlükte "zaten çalışıyor" | Aynı veri klasörünü ikinci bir kopya açmaya çalışıyor. Tek `app` servisi kalsın |
| Site açılıyor ama bağlantı kopuk görünüyor | Caddy dışında bir vekil kullanıyorsanız WebSocket'i geçirmesi gerekir |
| Haritada "Bu komitede bu ağdan aynı anda çok fazla bağlantı açık" | Bu komiteye aynı ağ adresinden açık canlı bağlantı sayısı sınırda (`ZORBY_SOCKETS_PER_IP`, varsayılan 300). Sınır komite ve ağ çifti başınadır: aynı okul ağındaki başka komiteler bu sayıya girmez, kendi sınırlarıyla bağlanır. Tek bir taraf girişi en çok 120 bağlantı açabildiği için tek bir taraf sınırı kendi başına dolduramaz. Fazla sekmeler kapanınca bağlantı kendiliğinden yeniden denenir; gerçekten daha çok delege varsa `.env`'e daha büyük bir `ZORBY_SOCKETS_PER_IP` yazın. Tünel ya da vekil arkasında `TRUST_PROXY` ayarlı değilse bütün ziyaretçiler tek adres sayılır |
| Haritada "Bu ağdan sunucudaki bütün komitelere aynı anda çok fazla bağlantı açık" | Aynı ağın (IPv4 adresi ya da IPv6 /64) bütün komitelere birlikte açık bağlantısı sınırda (`ZORBY_SOCKETS_PER_IP_TOTAL`; varsayılanı yığın tavanından gelir: Docker'da 13.107, Fly'da 8.738). Sınır yalnız o ağı durdurur; sunucunun belleğini tek bir ağın tüketmemesi içindir. Aynı okul ağından 20 komite, her birinde 300 bağlantıyla bile buna sığar. Olağan bir konferansta görülüyorsa günlükte o ağdan açılmış komitelere bakın; gerçekten gerekiyorsa `.env`'e daha büyük bir değer yazın ve `docker stats` ile belleği izleyin (bağlantı başına yaklaşık 15 KB yığın) Tünel ya da vekil arkasında `TRUST_PROXY` ayarlı değilse bütün ziyaretçiler tek adres sayılır ve bu sınır bütün sunucuya ortak olur; Docker kurulumunda `deploy/compose.yaml` bunu ayarlar. |
| Bir tarafın delegeleri haritaya bağlanamıyor, "Bu hesapla aynı anda çok fazla bağlantı açık" | Bir taraf girişinin bütün delegeleri birlikte en çok 120 bağlantı açabilir (`ZORBY_SOCKETS_PER_PROFILE`). Girişin şifresini bilen biri çok sayıda sekmeyle bu sınırı doldurabilir. Kriz Masası **Taraflar** sekmesinde o girişin şifresini değiştirince girişin bütün oturumları kapanır ve bağlantılar boşalır; yeni şifreyi yalnız o tarafın delegelerine verin |
| Günlükte `TRUST_PROXY=true` uyarısı | `compose.yaml`'daki değer `"1"` olmalı. `true` herkesin IP uydurmasına izin verir |
| Sunucu açılmıyor, günlükte "örnek değer" | `.env`'deki `ZORBY_SETUP_KEY` hâlâ `ornek.env`'deki örnek. Rastgele bir anahtar yazıp `docker compose up -d` |
| "Bu komitenin proje dosyası şu anda hazırlanıyor" | Aynı komitenin indirmesi sürüyor. Bitmesini bekleyin; okunmayan indirme 60 saniye sonra kesilir |

Ortam değişkenlerinin tam listesi README'deki "Ortam değişkenleri" bölümünde.
