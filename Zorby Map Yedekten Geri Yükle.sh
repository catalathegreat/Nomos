#!/bin/sh
# Zorby Map yedekten geri yukleme (Linux, SPEC-v23). Terminalde: sh "Zorby Map Yedekten Geri Yükle.sh".
# Node denetimini tools/baslat-unix.sh yapar, gerisi tools/yedek.mjs'te (yedek listesi, secim, onay).
case "$0" in
  */*) KLASOR=${0%/*} ;;
  *) KLASOR=. ;;
esac
if [ ! -f "$KLASOR/tools/baslat-unix.sh" ]; then
  # Dosya zip'ten tek basina cikarilmis: oteki dosyalar yok
  printf '\n  %s\n  %s\n' "Önce zip dosyasını bir klasöre çıkarın, sonra o klasördeki bu dosyayı açın; tek başına çalışmaz." \
    "Extract the zip file to a folder first, then open this file in that folder; it does not run on its own."
  if [ -t 0 ]; then printf '\n  Kapatmak için Enter / Press Enter to close '; read -r _ || true; fi
  exit 1
fi
exec sh "$KLASOR/tools/baslat-unix.sh" --geri-yukle "$@"
