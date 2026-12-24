# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s23: bu bilgisayardaki ikinci
# yedek (SPEC-v23). Sunucu yedegi gecici zorby-duman- klasorune yazar (gercek ev klasorune hic dokunulmaz).
#  - sunucu yedegi kendiliginden alir; Kriz Masasi "Kaydedildi" ayrintisinda "Bu bilgisayardaki son yedek: SS:DD" ve
#    klasor yolunu gorur; EN'de ayni satirlar Ingilizce; 375 px'te kutu ve uzun yol pencereye sigar
#  - uzaktan (tunel basligiyla) giren Kriz Masasi "Sunucu bilgisayarındaki son yedek" der ve klasor yolunu gormez
#  - yedek alinamayinca (klasorun yerinde bir dosya) Kriz Masasina bir kez iki dilli bildirim gelir, ayrintida uyari cikar;
#    sorun kalkinca uyari kalkar ve yeni yedek yazilir
#  - delege cercevelerinde, DOM'unda ve deposunda yedek bilgisi, klasor yolu ve bildirim yok; ayrintisinda satir yok
import os
import re
import shutil

import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, ad

SAAT = re.compile(r'\d{1,2}[:.]\d{2}')
SIG_JS = """() => { const b = document.querySelector('.save-info'); if (!b) return 'kutu yok / no box';
  const w = window.innerWidth; const r = b.getBoundingClientRect();
  if (r.left < -1 || r.right > w + 1) return `kutu taşıyor / box off screen ${r.left} ${r.right}`;
  if (document.documentElement.scrollWidth > w + 1) return `belge yatay taşıyor / page overflows ${document.documentElement.scrollWidth}`;
  const disari = [...b.querySelectorAll('p')].filter((p) => p.scrollWidth > p.clientWidth + 1).length;
  return disari ? `taşan ${disari} satır / ${disari} overflowing lines` : null; }"""


def yedekler(o):
    try:
        return sorted(n for n in os.listdir(o.sunucu.yedek) if n.startswith('Zorby Map ') and n.endswith('.zip'))
    except (FileNotFoundError, NotADirectoryError):
        return []


def ayrinti(sayfa, kosul, ne):
    """Kaydedildi kutusunu acar, ikinci yedek satirlari kosulu saglayana kadar (kapatip acarak) bekler; satirlari dondurur."""
    def satirlar():
        if sayfa.locator(S['kayit_kutusu']).count() == 0:
            sayfa.locator(S['kayit_yongasi']).click()
        return [x.strip() for x in sayfa.locator(S['ikinci_yedek']).all_inner_texts()]

    def dene():
        s = satirlar()
        if s and kosul(s):
            return s
        if s:
            kapat(sayfa)  # kutu her acilista yeniden sorar
        return None

    return ortak.bekle(sayfa, dene, ms=20000, ne=ne)


def kapat(sayfa):
    if sayfa.locator(S['kayit_kutusu']).count():
        sayfa.keyboard.press('Escape')
        sayfa.locator(S['kayit_kutusu']).wait_for(state='detached')


def degistir(o, yakinlik):
    o.hazirla('islemler', {'islemler': [{'kind': 'session:update', 'patch': {'settings': {'zoom': yakinlik}}}]})


def kos(o):
    _, masa, mk = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    _, delege, dk = o.baglam('delege')
    o.giris(delege, 'savunma_bakani')

    ortak.bekle(masa, lambda: yedekler(o), ms=20000, ne='yedek dosyası yazıldı / a backup file was written')
    tr = ayrinti(masa, lambda s: len(s) == 2, 'son yedek ve klasör satırı')
    if not (tr[0].startswith(ad('son_yedek')) and SAAT.search(tr[0])):
        raise SenaryoHatasi(f'son yedek satırı / last backup line: {tr}')
    if o.sunucu.yedek not in tr[1]:
        raise SenaryoHatasi(f'klasör yolu / folder path: {tr}')
    # 375 px: kutu ve uzun yol pencerede
    kapat(masa)
    masa.set_viewport_size({'width': 375, 'height': 760})
    ayrinti(masa, lambda s: len(s) == 2, '375 px satırlar')
    ortak.bekle(masa, lambda: masa.evaluate(SIG_JS) is None, ne=f'375 px: {masa.evaluate(SIG_JS)}')
    kapat(masa)
    masa.set_viewport_size({'width': 1280, 'height': 800})

    # Ingilizce arayuz ve tunel basligi: uzaktaki Kriz Masasi zamani gorur, yolu gormez
    uctx, uzak, uk = o.baglam('uzak', dil='en')
    uctx.set_extra_http_headers({'X-Forwarded-For': '203.0.113.7'})
    o.giris(uzak, 'kriz_masasi')
    en = ayrinti(uzak, lambda s: len(s) == 1, 'uzak: tek satır')
    if not (en[0].startswith(ad('son_yedek_uzak', 'en')) and SAAT.search(en[0])):
        raise SenaryoHatasi(f'uzak Kriz Masası satırı / remote line: {en}')
    kapat(uzak)
    uctx.set_extra_http_headers({})
    en2 = ayrinti(uzak, lambda s: len(s) == 2, 'yerel İngilizce satırlar')
    if not en2[0].startswith(ad('son_yedek', 'en')):
        raise SenaryoHatasi(f'İngilizce satır / English line: {en2}')
    kapat(uzak)

    # Yedek klasorunun yerine bir dosya: yedek alinamaz
    def bosalt():
        shutil.rmtree(o.sunucu.yedek, ignore_errors=True)
        return not os.path.exists(o.sunucu.yedek)
    ortak.bekle(masa, bosalt, ne='yedek klasörü kaldırıldı')
    with open(o.sunucu.yedek, 'w', encoding='utf-8') as f:
        f.write('engel')
    degistir(o, 7)
    ortak.bekle(masa, lambda: ad('yedek_alinamadi') in masa.locator(S['bildirim']).inner_text(), ms=20000, ne='yedek alınamadı bildirimi')
    ortak.bekle(uzak, lambda: ad('yedek_alinamadi', 'en') in uzak.locator(S['bildirim']).inner_text(), ms=20000, ne='İngilizce bildirim')
    uyari = ayrinti(masa, lambda s: len(s) >= 2 and ad('ikinci_yedek_alinamiyor') in s[0], 'ayrıntıda uyarı')
    if 'zorby-duman-' in uyari[0]:
        raise SenaryoHatasi(f'uyarı yol taşıyor / the warning carries a path: {uyari}')
    kapat(masa)
    n = sum('localBackupFailed' in c for c in mk.cerceve)
    if n != 1:
        raise SenaryoHatasi(f'Kriz Masasına {n} bildirim çerçevesi, 1 olmalıydı / {n} notice frames, expected 1')

    # Sorun kalkar: yeni yedek yazilir, uyari kalkar
    os.unlink(o.sunucu.yedek)
    degistir(o, 6)
    ortak.bekle(masa, lambda: yedekler(o), ms=20000, ne='yedek yeniden yazıldı')
    ayrinti(masa, lambda s: ad('ikinci_yedek_alinamiyor') not in s[0] and len(s) == 2, 'uyarı kalktı')
    kapat(masa)

    # Delege: ayrintida yedek satiri yok; cerceve, DOM ve depoda iz yok
    delege.locator(S['kayit_yongasi']).click()
    delege.locator(S['kayit_kutusu']).wait_for()
    if delege.locator(S['ikinci_yedek']).count():
        raise SenaryoHatasi('delege yedek satırı görüyor / the delegate sees the backup line')
    r = denetim.gizli_tara(dk, delege, ('localBackup', 'zorby-duman-', 'Zorby Map 20', ad('son_yedek'), ad('son_yedek_uzak'), ad('yedek_alinamadi')))
    if not denetim.gizli_yok_mu(r):
        raise SenaryoHatasi(f'yedek bilgisi delegede / backup details reached the delegate: {r}')
    kapat(delege)
    if any('zorby-duman-' in c for c in mk.cerceve + uk.cerceve):
        raise SenaryoHatasi('klasör yolu soket çerçevesinde / the folder path is in a socket frame')


SENARYO = dict(ad='s23', baslik=('Bu bilgisayardaki ikinci yedek', 'Second backup on this computer'), kos=kos, yedek=True)
