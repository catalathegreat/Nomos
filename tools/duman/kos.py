# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman takiminin komut satiri (SPEC-v18 3).
# Senaryo kesfi, sira, ortak son denetim, ozet tablo ve cikis kodu. node tools/duman/kos.mjs bunu -I -B ile cagirir.
# Cikis: 0 hepsi gecti, 1 en az bir senaryo dustu (ya da kosu kesildi), 2 ortam eksik, 3 kullanim hatasi,
# 4 guvenlik bekcisi reddetti.
import importlib.util
import json
import os
import signal
import sys
import time
import traceback
import unittest
from dataclasses import dataclass, field
from pathlib import Path

BURASI = Path(__file__).resolve().parent
sys.path.insert(0, str(BURASI))  # -I betik klasorunu yola koymaz

import ortak  # noqa: E402
import denetim  # noqa: E402
from ortak import CIKIS, GuvenlikHatasi, KurulumHatasi, iki, yaz  # noqa: E402


@dataclass
class Senaryo:
    ad: str
    baslik: tuple
    kos: object
    cekirdek: bool = False
    basarim: bool = False
    dosya: str = ''
    yedek: bool = False  # sunucu ikinci yedegi gecici klasore yazar (SPEC-v23, s23)
    sinir_izni: bool = False  # sunucu gunlugunde [sınır] satirina izin (bilerek sinir sinayan senaryo; bugun hicbiri)


@dataclass
class Sonuc:
    ad: str
    baslik: tuple
    durum: str = 'gecti'  # gecti | dustu | guvenlik | kesildi
    sure_ms: float = 0
    neden: str = ''
    olcum: dict = field(default_factory=dict)
    birim: dict = field(default_factory=dict)
    sayac: dict = field(default_factory=dict)
    sinir: int = 0
    engellenen: object = None
    kanit: list = field(default_factory=list)


def senaryolari_bul(klasor=None):
    """senaryolar/sNN_*.py dosyalarindaki SENARYO kayitlari, ada gore sirali."""
    klasor = Path(klasor or BURASI / 'senaryolar')
    out = []
    for p in sorted(klasor.glob('s[0-9][0-9]_*.py')):
        spec = importlib.util.spec_from_file_location(f'duman_{p.stem}', p)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        s = getattr(mod, 'SENARYO', None)
        if isinstance(s, dict):
            s = Senaryo(**s, dosya=p.name)
        if s is not None:
            out.append(s)
    return sorted(out, key=lambda s: s.ad)


def secim_yap(hepsi, argumanlar):
    """Doner: (secilenler, hata). Adlar acikca verilmisse yalniz onlar; --cekirdek yalniz on iki; --basarim
    isaretlileri de ekler; varsayilan kosu basarim senaryolarini almaz."""
    adlar = [a for a in argumanlar if not a.startswith('--')]
    bilinen = {s.ad: s for s in hepsi}
    bilinmeyen = [a for a in adlar if a not in bilinen]
    if bilinmeyen:
        return [], iki(f'bilinmeyen senaryo: {", ".join(bilinmeyen)}', f'unknown scenario: {", ".join(bilinmeyen)}')
    if adlar:
        return [bilinen[a] for a in adlar], ''
    if '--cekirdek' in argumanlar:
        return [s for s in hepsi if s.cekirdek], ''
    if '--basarim' in argumanlar:
        return list(hepsi), ''
    return [s for s in hepsi if not s.basarim], ''


SECENEKLER = {'--cekirdek', '--basarim', '--liste', '--birim', '--gorunur', '--sakla', '--json'}
# v19 1. gecis U-4: degerli secenek. --tarayici chromium|firefox|webkit (ya da --tarayici=firefox); varsayilan chromium.
DEGERLI = ('--tarayici',)


def degerli_ayikla(argv):
    """Doner: (secenekler {ad: deger}, kalan argumanlar, hata). Deger bir sonraki arguman ya da '=' sonrasi."""
    out, kalan, i = {}, [], 0
    while i < len(argv):
        a = argv[i]
        ad, esit, deger = a.partition('=')
        if ad in DEGERLI:
            if not esit:
                if i + 1 >= len(argv) or argv[i + 1].startswith('--'):
                    return {}, [], iki(f'{ad} bir değer ister', f'{ad} needs a value')
                deger = argv[i + 1]
                i += 1
            out[ad] = deger
        else:
            kalan.append(a)
        i += 1
    motor = out.get('--tarayici', 'chromium')
    if motor not in ortak.MOTORLAR:
        return {}, [], iki(f'bilinmeyen tarayıcı: {motor} (chromium, firefox, webkit)', f'unknown browser: {motor} (chromium, firefox, webkit)')
    out['--tarayici'] = motor
    return out, kalan, ''


def sinir_karari(sonuc, senaryo, ilk_satir=''):
    """SPEC-v18 8 madde 1 (duzeltme D-2): sunucu gunlugunde sinir satiri 0 olmali. Gecen senaryo sinir satiri varsa
    duser (neden satirinda sayi ve ilk satir); sinir_izni olan senaryo ve zaten dusmus senaryo degismez."""
    if sonuc.sinir > 0 and sonuc.durum == 'gecti' and not getattr(senaryo, 'sinir_izni', False):
        sonuc.durum = 'dustu'
        sonuc.neden = iki(f'sunucu günlüğünde {sonuc.sinir} sınır satırı (beklenen 0): {ilk_satir[:300]}',
                          f'{sonuc.sinir} limit lines in the server log (expected 0)')
    return sonuc


def cikis_kodu(sonuclar):
    if any(s.durum == 'guvenlik' for s in sonuclar):
        return CIKIS['guvenlik']
    if any(s.durum in ('dustu', 'kesildi') for s in sonuclar):
        return CIKIS['dustu']
    return CIKIS['tamam']


DURUM_METNI = {'gecti': 'geçti / passed', 'dustu': 'düştü / failed', 'guvenlik': 'güvenlik / safety', 'kesildi': 'kesildi / interrupted'}


def ozet_tablo(sonuclar):
    bas = ['Senaryo / Scenario', 'Sonuç / Result', 'Süre / Time', 'Sınır satırı / Limit lines', 'Sayfa hatası / Page errors',
           'CSP', 'Konsol / Console', 'Kesilen dış istek / Blocked (tarayıcı, sunucu)']
    satirlar = []
    for s in sonuclar:
        satirlar.append([s.ad, DURUM_METNI.get(s.durum, s.durum), f'{s.sure_ms / 1000:.1f} sn', str(s.sinir),
                         str(s.sayac.get('sayfa_hatasi', 0)), str(s.sayac.get('csp', 0)), str(s.sayac.get('konsol', 0)),
                         f'{s.sayac.get("kesilen", 0)}, {s.engellenen if s.engellenen is not None else "-"}'])
    gen = [max(len(bas[i]), *(len(r[i]) for r in satirlar)) if satirlar else len(bas[i]) for i in range(len(bas))]
    cizgi = lambda r: '| ' + ' | '.join(r[i].ljust(gen[i]) for i in range(len(r))) + ' |'  # noqa: E731
    out = [cizgi(bas), '|' + '|'.join('-' * (g + 2) for g in gen) + '|']
    out += [cizgi(r) for r in satirlar]
    return '\n'.join(out)


class Ortam:
    """Senaryoya verilen ortam: kendi sunucusu, demo komitesi, hesaplar, baglamlar, olcumler."""

    def __init__(self, tarayici, hesaplar, senaryo):
        self.tarayici = tarayici
        self.hesaplar = hesaplar
        self.senaryo = senaryo
        self.sunucu = None
        self.kod = None
        self.baglamlar = []
        self.kayitlar = []
        self.olcum = {}
        self.birim = {}
        self.ek_sifreler = []  # senaryonun kendi urettigi gecici sifreler (kanitta maskelenir)

    @property
    def sifreler(self):
        return [v[0] for v in self.hesaplar.values()] + self.ek_sifreler

    def sifre(self, kullanici):
        return self.hesaplar[kullanici][0]

    def baglam(self, ad, kip='masa', dil='tr', tema='dark', boyut=None):
        ctx, sayfa, kayit = ortak.baglam(self.tarayici, self.sunucu.adres, ad=ad, kip=kip, dil=dil, tema=tema, boyut=boyut)
        self.baglamlar.append(ctx)
        self.kayitlar.append(kayit)
        return ctx, sayfa, kayit

    def giris(self, sayfa, kullanici, kod=None, hedef=3000):
        """Demo hesabiyla giris; giris suresi olculur (hedef 3 sn). Kriz Masasi disinda "Ben kimim" kapatilir."""
        admin = 'admin' in self.hesaplar[kullanici][1]
        ms = ortak.giris(sayfa, self.sunucu.adres, kod or self.kod, kullanici, self.sifre(kullanici), kimim=not admin)
        self.olc(f'giris_{kullanici}', ms, hedef)
        return ms

    def giris_ham(self, sayfa, kullanici, sifre, kimim=True, hedef=3000):
        """Senaryonun kendi actigi hesapla giris (sifre maskelenecekler listesine girer)."""
        if sifre not in self.ek_sifreler:
            self.ek_sifreler.append(sifre)
        ms = ortak.giris(sayfa, self.sunucu.adres, self.kod, kullanici, sifre, kimim=kimim)
        self.olc(f'giris_{kullanici}', ms, hedef)
        return ms

    def olc(self, ad, deger, hedef=None, birim='ms'):
        """Olcum kaydi; hedef verilmisse asilinca senaryo duser. birim ozet satirinda yazilir."""
        self.olcum[ad] = round(deger)
        self.birim[ad] = birim
        if hedef is not None and deger > hedef:
            raise ortak.SenaryoHatasi(iki(f'{ad} {deger:.0f} {birim}, hedef {hedef} {birim}', f'{ad} {deger:.0f} {birim}, target {hedef} {birim}'))

    def ekran(self, sayfa, ad):
        """Istenirse (ZORBY_DUMAN_EKRAN=<klasor>) adimin ekran goruntusu: <senaryo>-<motor>-<ad>.png. Degisken yoksa hicbir sey yazilmaz."""
        klasor = os.environ.get('ZORBY_DUMAN_EKRAN')
        if not klasor:
            return
        Path(klasor).mkdir(parents=True, exist_ok=True)
        sayfa.screenshot(path=os.path.join(klasor, f'{self.senaryo.ad}-{ortak.MOTOR}-{ad}.png'), animations='disabled')

    def hazirla(self, tarif, girdi=None):
        g = {'kod': self.kod, 'kullanici': 'kriz_masasi', 'sifre': self.sifre('kriz_masasi')}
        g.update(girdi or {})
        return self.hazirla_ham(tarif, g)

    def hazirla_ham(self, tarif, girdi):
        return self.sunucu.hazirla(tarif, girdi)


def senaryo_kos(s, tarayici, hesaplar, kanit_kok, secenek):
    sonuc = Sonuc(s.ad, s.baslik)
    t0 = time.perf_counter()
    o = Ortam(tarayici, hesaplar, s)
    try:
        with ortak.Sunucu(yedek=s.yedek) as srv:
            o.sunucu = srv
            o.kod = srv.seed()
            o.olcum['sunucu_hazir'] = round(srv.sure_ms.get('hazir', 0))
            o.olcum['seed'] = round(srv.sure_ms.get('seed', 0))
            try:
                s.kos(o)
                sorun, sayac = denetim.son_denetim(o.kayitlar, srv.adres)
                sonuc.sayac = sayac
                if sorun:
                    raise ortak.SenaryoHatasi('; '.join(sorun))
                if secenek.get('sakla'):
                    kanit_kok[0] = kanit_kok[0] or ortak.kanit_klasoru()
                    sayfalar = [(k.ad, p) for k in o.kayitlar for p in k.sayfalar if not p.is_closed()]
                    sonuc.kanit = ortak.kanit(kanit_kok[0], s.ad, sayfalar, o.kayitlar, o.sifreler)
            except KeyboardInterrupt:
                raise
            except GuvenlikHatasi:
                raise
            except Exception as e:  # noqa: BLE001 senaryo dustu: kanit
                if not sonuc.sayac:
                    sonuc.sayac = denetim.son_denetim(o.kayitlar, srv.adres)[1]
                sonuc.durum = 'dustu'
                sonuc.neden = ortak.maskele(f'{type(e).__name__}: {e}', o.sifreler)[:1500]
                kanit_kok[0] = kanit_kok[0] or ortak.kanit_klasoru()
                sayfalar = [(k.ad, p) for k in o.kayitlar for p in k.sayfalar if not p.is_closed()]
                sonuc.kanit = ortak.kanit(kanit_kok[0], s.ad, sayfalar, o.kayitlar, o.sifreler)
                if secenek.get('ayrinti'):
                    print(ortak.maskele(traceback.format_exc(), o.sifreler), file=sys.stderr)
            finally:
                for ctx in o.baglamlar:
                    try:
                        ctx.close()
                    except Exception:  # noqa: BLE001
                        pass
            sonuc.sinir = srv.sinir_satiri_sayisi()
            sinir_karari(sonuc, s, (srv.sinir_satirlari() or [''])[0])
        sonuc.engellenen = srv.engellenen
    except GuvenlikHatasi as e:
        sonuc.durum = 'guvenlik'
        sonuc.neden = str(e)
    except KurulumHatasi as e:
        sonuc.durum = 'dustu'
        sonuc.neden = iki('kurulum hatası (senaryo değil)', 'setup error (not the scenario)') + ': ' + ortak.maskele(str(e), o.sifreler)
    except KeyboardInterrupt:
        sonuc.durum = 'kesildi'
        sonuc.neden = iki('koşu kesildi', 'the run was interrupted')
        for ctx in o.baglamlar:
            try:
                ctx.close()
            except Exception:  # noqa: BLE001
                pass
        sonuc.sure_ms = (time.perf_counter() - t0) * 1000
        raise KesildiHatasi(sonuc)
    sonuc.olcum = o.olcum
    sonuc.birim = o.birim
    sonuc.sure_ms = (time.perf_counter() - t0) * 1000
    return sonuc


class KesildiHatasi(Exception):
    def __init__(self, sonuc):
        super().__init__('kesildi')
        self.sonuc = sonuc


def birim_testleri(sessiz=True):
    yukleyici = unittest.TestLoader()
    takim = yukleyici.discover(str(BURASI), pattern='test_ortak.py', top_level_dir=str(BURASI))
    r = unittest.TextTestRunner(verbosity=0 if sessiz else 2, stream=open(os.devnull, 'w') if sessiz else sys.stderr).run(takim)
    return r.wasSuccessful(), r.testsRun, [str(t[0]) for t in r.failures + r.errors]


def _kesme_isleyicisi(*_):
    """Ctrl+C ve Ctrl+Break. KeyboardInterrupt'i Playwright'in olay dongusune firlatmak (ozellikle Ctrl+Break'te surucu
    da sinyali alip kapanirken) kosuyu askida birakiyordu; bu yuzden temizlik burada dogrudan yapilir: acik sunucularin
    standart girdisi kapanir, klasorleri silinir, surec 1 koduyla cikar. Tarayici, surucunun borusu kapaninca kapanir."""
    try:
        yaz('Koşu kesiliyor; sunucular kapatılıyor, geçici klasörler siliniyor.',
            'Interrupting the run; closing servers, removing temporary folders.')
        ortak.acil_temizlik()
        yaz('Koşu kesildi.', 'The run was interrupted.')
    finally:
        os._exit(CIKIS['dustu'])


def main(argv):
    # Windows'ta Ctrl+C SIGINT, Ctrl+Break SIGBREAK verir; ikisi de ayni acil temizlige gider.
    signal.signal(signal.SIGINT, _kesme_isleyicisi)
    if hasattr(signal, 'SIGBREAK'):
        signal.signal(signal.SIGBREAK, _kesme_isleyicisi)
    try:
        sys.stdout.reconfigure(encoding='utf-8')
        sys.stderr.reconfigure(encoding='utf-8')
    except (AttributeError, ValueError):
        pass
    degerli, argv, hata = degerli_ayikla(list(argv))
    if hata:
        yaz(hata.split(' / ')[0], hata.split(' / ')[-1], sys.stderr)
        return CIKIS['kullanim']
    motor = ortak.motor_sec(degerli['--tarayici'])
    bilinmeyen_secenek = [a for a in argv if a.startswith('--') and a not in SECENEKLER]
    if bilinmeyen_secenek:
        yaz(f'Bilinmeyen seçenek: {" ".join(bilinmeyen_secenek)}', f'Unknown option: {" ".join(bilinmeyen_secenek)}', sys.stderr)
        return CIKIS['kullanim']
    hepsi = senaryolari_bul()
    if '--liste' in argv:
        for s in hepsi:
            isaret = 'çekirdek / core' if s.cekirdek else ('başarım / performance' if s.basarim else 'ek / extra')
            print(f'  {s.ad}  {s.baslik[0]} / {s.baslik[1]}  [{isaret}]')
        return CIKIS['tamam']
    ok, n, dusen = birim_testleri(sessiz='--birim' not in argv)
    if '--birim' in argv:
        print(f'  Birim testleri / Unit tests: {n}, {"geçti / passed" if ok else "düştü / failed"}')
        return CIKIS['tamam'] if ok else CIKIS['dustu']
    if not ok:
        yaz(f'Python birim testleri düştü ({len(dusen)}): {dusen[:3]}', f'Python unit tests failed ({len(dusen)})', sys.stderr)
        return CIKIS['dustu']
    secilen, hata = secim_yap(hepsi, argv)
    if hata:
        yaz(hata.split(' / ')[0], hata.split(' / ')[-1], sys.stderr)
        return CIKIS['kullanim']
    hesaplar = ortak.seed_hesaplari()
    if len(hesaplar) != 5:
        yaz('Kurulum hatası: seed_demo.mjs başlığından beş hesap okunamadı (senaryo değil).',
            'Setup error: five accounts could not be read from the seed_demo.mjs header (not a scenario).', sys.stderr)
        return CIKIS['dustu']
    silinen = ortak.artiklari_temizle()
    if silinen:
        print(f'  Önceki koşudan kalan klasör silindi / Leftover folders removed: {len(silinen)}')
    try:
        from playwright.sync_api import Locator, sync_playwright
    except ImportError:
        yaz('Playwright kurulu değil.', 'Playwright is not installed.', sys.stderr)
        return CIKIS['ortam']
    sonuclar = []
    kanit_kok = [None]
    t0 = time.perf_counter()
    kesildi = False
    ortak.kaydirma_dayanikli(Locator)
    try:
        with sync_playwright() as pw:
            try:
                tarayici = getattr(pw, motor).launch(headless='--gorunur' not in argv)
            except Exception as e:  # noqa: BLE001
                yaz(f'{motor} açılamadı: {str(e)[:200]}', f'{motor} could not start. Run: python -m playwright install {motor}', sys.stderr)
                return CIKIS['ortam']
            print(f'  Tarayıcı / Browser: {motor} {tarayici.version}', flush=True)
            try:
                for s in secilen:
                    print(f'  > {s.ad} {s.baslik[0]} / {s.baslik[1]}', flush=True)
                    r = senaryo_kos(s, tarayici, hesaplar, kanit_kok, {'ayrinti': '--json' not in argv, 'sakla': '--sakla' in argv})
                    sonuclar.append(r)
                    print(f'    {DURUM_METNI[r.durum]}  {r.sure_ms / 1000:.1f} sn' + (f'  {r.neden[:600]}' if r.neden else ''), flush=True)
            finally:
                tarayici.close()
    except KesildiHatasi as k:
        sonuclar.append(k.sonuc)
        kesildi = True
    except KeyboardInterrupt:
        kesildi = True
    toplam = (time.perf_counter() - t0) * 1000
    print()
    print(ozet_tablo(sonuclar))
    print(f'\n  Toplam / Total: {toplam / 1000:.1f} sn, {len(sonuclar)} senaryo / scenarios, {motor}'
          + (f', yavaş kip x{ortak.YAVAS:g} / slow mode' if ortak.YAVAS > 1 else ''))
    olcumler = {s.ad: (s.olcum, s.birim) for s in sonuclar}
    if '--json' in argv:
        print(json.dumps({'toplam_ms': round(toplam), 'kod': cikis_kodu(sonuclar), 'tarayici': motor, 'senaryolar': [
            {'ad': s.ad, 'durum': s.durum, 'sure_ms': round(s.sure_ms), 'sinir': s.sinir, 'sayac': s.sayac,
             'engellenen': s.engellenen, 'olcum': s.olcum, 'neden': s.neden} for s in sonuclar]}, ensure_ascii=False))
    else:
        for ad, (o, b) in olcumler.items():
            if o:
                print(f'  {ad}: ' + ', '.join(f'{k} {v} {b.get(k, "ms")}'.rstrip() for k, v in o.items()))
    yazilan_kanit = [k for s in sonuclar for k in s.kanit]
    if yazilan_kanit:
        print(f'\n  Kanıt klasörü / Evidence folder: {kanit_kok[0]}')
    if kesildi:
        yaz('Koşu kesildi; sunucu süreçleri kapatıldı, geçici klasörler silindi.',
            'The run was interrupted; server processes were closed, temporary folders removed.')
        return CIKIS['dustu']
    return cikis_kodu(sonuclar)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
