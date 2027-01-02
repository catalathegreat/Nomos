#!/bin/sh
# Zorby Map baslaticisi, macOS ve Linux (v19 paket). Windows'taki "Zorby Map Başlat.bat" ile ayni isi yapar:
#   1. Node.js var mi ve surumu yeterli mi (tools/node-surumu.cjs, package.json engines ile ayni kural). Yoksa ya da
#      eskiyse nasil kurulacagini iki dilli yazar; macOS'ta Homebrew varsa sorup "brew install node" ile kurar,
#      yoksa nodejs.org'u acar.
#   2. Gerisini tools/baslat.mjs yapar: paketler eksikse ya da baska bir surumden kaldiysa npm ci, veri klasoru,
#      sunucu, Wi-Fi adresi, tarayici; cloudflared varsa internet adresi (tunel).
# Kullanim: "Zorby Map Başlat.command" (macOS, cift tik), "Zorby Map Başlat.sh" (Linux) ya da dogrudan
#   sh tools/baslat-unix.sh [--dry-run]
# --dry-run: hicbir sey kurmaz ve sunucu acmaz, yalniz ne yapilacagini yazar.
# Calistirilabilir bit gerekmez: sarmalayicilar bu dosyayi "sh" ile cagirir.

# Bu dosya tools/ altinda: proje klasorune gec (cift tikta calisma klasoru ev klasorudur). Dis komut kullanmadan.
case "$0" in
  */*) BETIK_KLASORU=${0%/*} ;;
  *) BETIK_KLASORU=. ;;
esac
cd "$BETIK_KLASORU/.." || exit 1

# macOS'ta cift tiklanan Terminal penceresi Homebrew'u ve nodejs.org kurulumunu PATH'te bulmayabilir
for d in /opt/homebrew/bin /usr/local/bin; do
  case ":$PATH:" in
    *":$d:"*) ;;
    *) [ -d "$d" ] && PATH="$PATH:$d" ;;
  esac
done
export PATH

ISLETIM=$(uname -s 2>/dev/null || echo bilinmiyor)

# --dry-run deneme kipi: hicbir sey kurulmaz ve degistirilmez (karantina isareti de kaldirilmaz)
case " $* " in
  *" --dry-run "*) DENEME=1 ;;
  *) DENEME=0 ;;
esac

# "Zorby Map Yedekten Geri Yükle" de buradan gecer (--geri-yukle): iletiler ona gore
case " $* " in
  *" --geri-yukle "*) SONRA_TR="yedekten geri yükleme"; SONRA_EN="restoring a backup"; DOSYA="Zorby Map Yedekten Geri Yükle" ;;
  *) SONRA_TR="Zorby Map"; SONRA_EN="Zorby Map"; DOSYA="Zorby Map Başlat" ;;
esac

# Girdi bir terminal mi? Degilse (test, uzak kabuk borusu) soru sorulmaz, "Enter" beklenmez
if [ -t 0 ]; then TERMINAL=1; else TERMINAL=0; fi

say() { printf '  %s\n  %s\n' "$1" "$2"; }

bekle() {
  if [ "$TERMINAL" = 1 ]; then
    printf '\n  Kapatmak için Enter / Press Enter to close '
    read -r _ || true
  fi
}

sor() {
  # $1: soru. Cevap evet ise 0 doner
  [ "$TERMINAL" = 1 ] || return 1
  printf '  %s ' "$1"
  read -r cevap || return 1
  case "$cevap" in
    [eEyY]|evet|Evet|EVET|yes|Yes|YES) return 0 ;;
    *) return 1 ;;
  esac
}

node_kur_yolu() {
  echo ""
  if [ "$ISLETIM" = Darwin ]; then
    if command -v brew >/dev/null 2>&1; then
      if sor "Homebrew ile şimdi kurulsun mu (brew install node)? / Install it now with Homebrew? [E/Y = evet/yes, H/N = hayır/no]"; then
        # Homebrew'un eski bir node'u varsa "install" yukseltmez, "upgrade" gerekir
        if { brew list node >/dev/null 2>&1 && brew upgrade node; } || brew install node; then
          echo ""
          say "Node.js kuruldu; $SONRA_TR başlıyor." "Node.js is installed; starting $SONRA_EN."
          return 0
        fi
      fi
    fi
    say "Node.js'i https://nodejs.org adresinden (LTS sürümü, macOS Installer) kurun, sonra \"$DOSYA\" dosyasına yeniden çift tıklayın." \
      "Install Node.js (LTS, macOS Installer) from https://nodejs.org, then double-click \"$DOSYA\" again."
    if [ "$TERMINAL" = 1 ] && command -v open >/dev/null 2>&1; then open "https://nodejs.org/" >/dev/null 2>&1 || true; fi
  else
    say "Node.js'i https://nodejs.org/en/download adresindeki yolla (nvm ya da resmi paket) kurun; dağıtımın kendi paketi eski olabilir. Sonra \"$DOSYA\" dosyasını yeniden çalıştırın." \
      "Install Node.js the way https://nodejs.org/en/download shows (nvm or the official package); your distribution's own package may be too old. Then run \"$DOSYA\" again."
  fi
  return 1
}

# v23 mac karantina: internetten (WhatsApp, tarayici, e-posta) gelen klasordeki imzasiz betiklere macOS karantina
# isareti koyar; cift tik "hasar gormus oldugu icin acilamiyor" der. Betik Terminal'den sh ile calistiysa isaret
# hala klasordedir: kullaniciya sorulur, evet derse YALNIZ bu proje klasorundeki isaret kaldirilir (bir dahaki cift
# tik calisir). Sistem guvenlik ayarina dokunulmaz; sorusuz hicbir sey degismez.
if [ "$ISLETIM" = Darwin ] && command -v xattr >/dev/null 2>&1 \
  && xattr -p com.apple.quarantine "Zorby Map Başlat.command" >/dev/null 2>&1; then
  echo ""
  say "Bu klasör internetten geldiği için Mac onu karantinaya almış; bu yüzden çift tıklayınca \"hasar görmüş\" ya da \"doğrulanamadı\" uyarısı çıkabilir. Dosyalar bozuk değil." \
    "This folder came from the internet, so the Mac quarantined it; that is why double-clicking may show a \"damaged\" or \"cannot be verified\" warning. The files are not broken."
  if [ "$DENEME" = 0 ] && sor "Bu klasördeki karantina işareti kaldırılsın mı (bir dahaki sefere çift tıklama çalışır)? / Remove the quarantine mark from this folder (double-click will work next time)? [E/Y = evet/yes, H/N = hayır/no]"; then
    if xattr -dr com.apple.quarantine "$PWD" 2>/dev/null; then
      say "Karantina işareti kaldırıldı." "The quarantine mark was removed."
    else
      say "Karantina işareti kaldırılamadı; $SONRA_TR yine de başlıyor." "The quarantine mark could not be removed; starting $SONRA_EN anyway."
    fi
  fi
fi
# v23 mac karantina sonu

if ! command -v node >/dev/null 2>&1; then
  echo ""
  say "Zorby Map için Node.js gerekiyor; bu bilgisayarda yok." "Zorby Map needs Node.js, which is not on this computer."
  if ! node_kur_yolu; then bekle; exit 1; fi
fi

if ! node tools/node-surumu.cjs; then
  say "Zorby Map için daha yeni bir Node.js gerekiyor." "Zorby Map needs a newer Node.js."
  if ! node_kur_yolu; then bekle; exit 1; fi
  if ! node tools/node-surumu.cjs; then bekle; exit 1; fi
fi

# Ctrl+C sunucuya da gider; sunucu verileri yazip kendisi kapanir. Bu kabuk onu bekler, sonra pencereyi tutar.
trap ':' INT
node tools/baslat.mjs "$@"
DURUM=$?
trap - INT
bekle
exit "$DURUM"
