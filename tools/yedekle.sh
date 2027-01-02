#!/bin/sh
# Zorby Map gunluk site disi yedek (docs/YAYIN.md "Yedek ve geri yukleme"). POSIX sh; Linux sunucuda calisir.
#
# Kullanim:
#   sh tools/yedekle.sh VERI_KLASORU HEDEF_KLASOR
# Ornek (Docker Compose, birim adi "zorby_zorby-data"):
#   sudo sh tools/yedekle.sh /var/lib/docker/volumes/zorby_zorby-data/_data /root/zorby-yedek
#
# Ne yapar:
#   - VERI_KLASORU'nu .lock, icon-cache/ ve terrain-cache/ haric (ikisi yeniden indirilebilir onbellek)
#     HEDEF_KLASOR/zorby-yedek-YYYYMMDD-HHMMSS.tar.gz olarak paketler.
#   - Paketi acip icindekileri listeleyerek dogrular; bozuksa siler ve 1 koduyla cikar.
#   - RCLONE_HEDEF verilmisse (ornek: b2:zorby-yedek) paketi rclone ile oraya kopyalar.
#   - HEDEF_KLASOR'de yalniz bu betigin urettigi en yeni YEDEK_SAKLA (varsayilan 14) paketi tutar; baska dosyaya dokunmaz.
# Sunucu calisirken alinabilir: oturum dosyalari atomik yazilir (gecici dosya + yeniden adlandirma), paket her dosyanin
# ya eski ya yeni tam halini alir. Gecici .tmp dosyalari pakete girmez.
#
# Zamanlama (root crontab, her gece 03:30):
#   30 3 * * * sh /opt/zorby-map/tools/yedekle.sh /var/lib/docker/volumes/zorby_zorby-data/_data /root/zorby-yedek >> /var/log/zorby-yedek.log 2>&1
set -eu

if [ "$#" -ne 2 ]; then
  echo "Kullanim / Usage: sh tools/yedekle.sh VERI_KLASORU HEDEF_KLASOR" >&2
  exit 2
fi

VERI=$1
HEDEF=$2
SAKLA=${YEDEK_SAKLA:-14}

if [ ! -d "$VERI" ]; then
  echo "Veri klasoru bulunamadi / Data folder not found: $VERI" >&2
  exit 1
fi
if [ ! -d "$VERI/sessions" ]; then
  echo "Bu bir Zorby Map veri klasoru degil (sessions/ yok) / Not a Zorby Map data folder (no sessions/): $VERI" >&2
  exit 1
fi
case "$SAKLA" in
  ''|*[!0-9]*) echo "YEDEK_SAKLA bir sayi olmali / must be a number: $SAKLA" >&2; exit 2 ;;
esac
if [ "$SAKLA" -lt 1 ]; then
  echo "YEDEK_SAKLA en az 1 olmali / must be at least 1" >&2
  exit 2
fi

mkdir -p "$HEDEF"
ZAMAN=$(date -u +%Y%m%d-%H%M%S)
PAKET="$HEDEF/zorby-yedek-$ZAMAN.tar.gz"
GECICI="$PAKET.yaziliyor"

tar -C "$VERI" \
  --exclude='./.lock' \
  --exclude='./icon-cache' \
  --exclude='./terrain-cache' \
  --exclude='*.tmp' \
  -czf "$GECICI" .

if ! tar -tzf "$GECICI" >/dev/null 2>&1; then
  rm -f "$GECICI"
  echo "Yedek paketi dogrulanamadi, silindi / The backup archive could not be verified and was removed" >&2
  exit 1
fi
mv "$GECICI" "$PAKET"
BOYUT=$(du -h "$PAKET" | cut -f1)
echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) yedek alindi / backup taken: $PAKET ($BOYUT)"

if [ -n "${RCLONE_HEDEF:-}" ]; then
  if command -v rclone >/dev/null 2>&1; then
    rclone copy "$PAKET" "$RCLONE_HEDEF"
    echo "site disina kopyalandi / copied off-site: $RCLONE_HEDEF"
  else
    echo "UYARI: RCLONE_HEDEF verildi ama rclone kurulu degil; yalniz yerel yedek alindi / WARNING: rclone is not installed; local backup only" >&2
  fi
fi

# Eski paketler: yalniz zorby-yedek-*.tar.gz, en yeni SAKLA tanesi kalir (adlar zamana gore siralanir)
ESKI=$(ls -1 "$HEDEF" | grep -E '^zorby-yedek-[0-9]{8}-[0-9]{6}\.tar\.gz$' | sort -r | tail -n +"$((SAKLA + 1))" || true)
for f in $ESKI; do
  rm -f "$HEDEF/$f"
  echo "eski yedek kaldirildi / old backup removed: $f"
done
