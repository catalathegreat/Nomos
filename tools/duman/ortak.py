# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman takiminin ortak ortami (SPEC-v18 3).
# Gecici klasor, sunucu sureci, demo komitesi, hesaplar, tarayici baglami, kayit ve kanit burada.
# Kurallar: Python uyku cagrisi yok (route kuruluyken butun istekleri askida tutar); her bekleme bir kosula bagli. Sifreler hicbir
# ciktiya, dosya adina ya da kanita yazilmaz (K-12). Playwright izi kullanilmaz. Yalniz kendi baslattigimiz PID durdurulur.
import json
import os
import queue
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

DEPO = Path(__file__).resolve().parents[2]
BURASI = Path(__file__).resolve().parent
ONEK = 'zorby-duman-'
KANIT_ONEK = 'zorby-kanit-'
YASAK_PORTLAR = (3077, 3215, 3216, 3217)
CIKIS = {'tamam': 0, 'dustu': 1, 'ortam': 2, 'kullanim': 3, 'guvenlik': 4}
KILIT = '.lock'
# Sunucu gunlugunde olay sikligi siniri satiri (K2 kolu "[sınır]" onekiyle yazar; SPEC-v18 8 madde 1)
SINIR_SATIRI = re.compile(r'\[s[ıi]n[ıi]r\]', re.IGNORECASE)
HESAP_SATIRI = re.compile(r'^//\s+([A-Za-z0-9_.-]+) / (\S+)\s+\((.+)\)$')


def yavas_carpani(ortam=None):
    ortam = os.environ if ortam is None else ortam
    try:
        v = float(ortam.get('ZORBY_DUMAN_YAVAS') or 1)
    except ValueError:
        v = 1.0
    return v if v >= 1 else 1.0


YAVAS = yavas_carpani()


# Pencereler ek parcalari inince bir kez yeniden cizilir: kaydirma tam o anda yapilirsa Playwright eski dugumu bulamaz ve (tiklamanin
# tersine) kendisi yeniden denemez. Ogeyi en cok 5 kez yeniden arar; durmadan yeniden cizilen ekran yine duser.
def kaydirma_dayanikli(sinif, kez=5):
    asil = sinif.scroll_into_view_if_needed

    def kaydir(self, **kw):
        for i in range(kez):
            try:
                return asil(self, **kw)
            except Exception as e:  # noqa: BLE001
                if 'not attached' not in str(e) or i == kez - 1:
                    raise
    sinif.scroll_into_view_if_needed = kaydir

# v19 1. gecis U-4: koşunun tarayıcı motoru (kos.py --tarayici). Senaryolar motor farkını buradan okur.
MOTORLAR = ('chromium', 'firefox', 'webkit')
MOTOR = 'chromium'


def motor_sec(ad):
    global MOTOR
    if ad not in MOTORLAR:
        raise ValueError(ad)
    MOTOR = ad
    return MOTOR


def cerceve_metni(p, motor=None):
    """WebSocket cercevesinin metni. Firefox'ta Playwright metin cercevesini latin-1 olarak cozulmus UTF-8 baytlari
    halinde verir ('Başkent' yerine iki baytlı bozuk harf); uygulama dogru calisir, yalniz yakalanan kopya bozuktur. Yeniden cozulur;
    cozulemiyorsa (zaten dogru metin) oldugu gibi kalir."""
    if isinstance(p, bytes):
        return p.decode('utf-8', 'ignore')
    if (motor or MOTOR) != 'firefox' or not isinstance(p, str):
        return p
    try:
        return p.encode('latin-1').decode('utf-8')
    except (UnicodeEncodeError, UnicodeDecodeError):
        return p


class GuvenlikHatasi(Exception):
    """Guvenlik bekcisi reddetti (cikis 4)."""


class KurulumHatasi(Exception):
    """Senaryonun konusu degil, kurulum dustu (seed, hesaplar, sunucu)."""


class SenaryoHatasi(AssertionError):
    """Gecme olcutu tutmadi."""


def iki(tr, en):
    return f'{tr} / {en}'


def yaz(tr, en, akim=None):
    akim = akim or sys.stdout
    print(f'  {tr}\n  {en}', file=akim, flush=True)


# ---------------------------------------------------------------- hesaplar

def hesaplari_oku(metin):
    """seed_demo.mjs basligindaki '//   kullanici / sifre   (rol)' satirlari -> {kullanici: (sifre, rol)}."""
    out = {}
    for satir in (metin or '').splitlines():
        m = HESAP_SATIRI.match(satir.rstrip())
        if m:
            out[m.group(1)] = (m.group(2), m.group(3).strip())
    return out


def seed_hesaplari():
    return hesaplari_oku((DEPO / 'tools' / 'seed_demo.mjs').read_text(encoding='utf-8'))


def maskele(metin, sifreler):
    s = str(metin)
    for p in sorted({x for x in sifreler if x}, key=len, reverse=True):
        s = s.replace(p, '***')
    return s


# ---------------------------------------------------------------- yol ve ortam bekcileri

def _bicim(yol, platform):
    import ntpath
    import posixpath
    s = (ntpath if platform == 'win32' else posixpath).normpath(str(yol))
    if platform == 'win32':
        s = s.replace('/', '\\').lower()
    return s.rstrip('\\/')


def _icinde(cocuk, ata, platform):
    c = _bicim(cocuk, platform)
    a = _bicim(ata, platform)
    sep = '\\' if platform == 'win32' else '/'
    return c == a or c.startswith(a + sep)


def yasak_kokler(ortam=None, platform=None):
    """Kullanicinin gercek veri klasorlerinin YOLLARI; bu klasorlere hic dokunulmaz, yalniz metin karsilastirilir."""
    import ntpath
    import posixpath
    ortam = os.environ if ortam is None else ortam
    j = (ntpath if (platform or sys.platform) == 'win32' else posixpath).join
    out = []
    if ortam.get('LOCALAPPDATA'):
        out.append(j(ortam['LOCALAPPDATA'], 'ZorbyMap'))
    if ortam.get('XDG_DATA_HOME'):
        out.append(j(ortam['XDG_DATA_HOME'], 'zorby-map'))
    if ortam.get('HOME'):
        out.append(j(ortam['HOME'], '.local', 'share', 'zorby-map'))
    if ortam.get('USERPROFILE'):
        out.append(j(ortam['USERPROFILE'], 'AppData', 'Local', 'ZorbyMap'))
    return out


def yol_guvenli_mi(yol, depo=DEPO, ortam=None, platform=None, disk=True):
    """(ok, neden). disk=False iken yalniz metin denetimi (birim testleri ve yasak yollar icin)."""
    platform = platform or sys.platform
    if not yol or not str(yol).strip():
        return False, iki('veri klasörü verilmedi', 'no data folder was given')
    yol = str(yol)
    mutlak = re.match(r'^(?:[A-Za-z]:[\\/]|\\\\)', yol) if platform == 'win32' else yol.startswith('/')
    if not mutlak:
        return False, iki('veri klasörü mutlak yol değil', 'the data folder is not an absolute path')
    if re.search(r'(^|[\\/])\.\.([\\/]|$)', yol):
        return False, iki('veri klasörü yolunda .. var', 'the data folder path contains ..')
    ad = re.split(r'[\\/]', yol.rstrip('\\/'))[-1]
    if not (ad.lower() if platform == 'win32' else ad).startswith(ONEK):
        return False, iki(f'veri klasörünün adı {ONEK} ile başlamıyor', f'the data folder name does not start with {ONEK}')
    if _icinde(yol, depo, platform):
        return False, iki('veri klasörü deponun içinde', 'the data folder is inside the repository')
    for k in yasak_kokler(ortam, platform):
        if _icinde(yol, k, platform):
            return False, iki('veri klasörü kullanıcının yerel Zorby Map klasörü', "the data folder is the user's local Zorby Map folder")
    if not disk:
        return True, ''
    if not os.path.isdir(yol):
        return False, iki('veri klasörü yok', 'the data folder does not exist')
    gercek = os.path.realpath(yol)
    if _icinde(gercek, depo, platform):
        return False, iki('veri klasörü deponun içine bağlanıyor', 'the data folder links into the repository')
    for k in yasak_kokler(ortam, platform):
        if _icinde(gercek, k, platform):
            return False, iki('veri klasörü kullanıcının klasörüne bağlanıyor', "the data folder links to the user's folder")
    if os.listdir(yol):
        return False, iki('veri klasörü boş değil', 'the data folder is not empty')
    return True, ''


def ayni_yol(a, b):
    return os.path.normcase(os.path.realpath(str(a))) == os.path.normcase(os.path.realpath(str(b)))


def temiz_ortam(ortam=None):
    """K-11: ZORBY_ ile baslayan butun degiskenler (ve PORT, HOST) silinmis ortam."""
    ortam = dict(os.environ if ortam is None else ortam)
    for k in list(ortam):
        if k.upper().startswith('ZORBY_') or k.upper() in ('PORT', 'HOST'):
            del ortam[k]
    return ortam


def port_guvenli_mi(port):
    return isinstance(port, int) and 0 < port < 65536 and port not in YASAK_PORTLAR


def adres_kur(port):
    if not port_guvenli_mi(port):
        raise GuvenlikHatasi(iki(f'yasaklı ya da geçersiz port: {port}', f'forbidden or invalid port: {port}'))
    return f'http://127.0.0.1:{port}'


def adres_guvenli_mi(adres, port):
    """Adres http://127.0.0.1:<port> ve port sunucunun bildirdigi port mu (K-8)."""
    m = re.fullmatch(r'http://127\.0\.0\.1:(\d{1,5})', str(adres or ''))
    return bool(m) and int(m.group(1)) == port and port_guvenli_mi(port)


# ---------------------------------------------------------------- surec ve artik klasorler

def surec_yasiyor_mu(pid):
    """Windows'ta os.kill(pid, 0) surecu OLDURUR (TerminateProcess); bu yuzden OpenProcess ile yalniz sorulur."""
    if not isinstance(pid, int) or pid <= 0:
        return False
    if sys.platform == 'win32':
        import ctypes
        from ctypes import wintypes
        k32 = ctypes.WinDLL('kernel32', use_last_error=True)
        k32.OpenProcess.restype = wintypes.HANDLE
        k32.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
        h = k32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            return ctypes.get_last_error() == 5  # erisim reddi: surec var
        try:
            kod = wintypes.DWORD()
            if not k32.GetExitCodeProcess(h, ctypes.byref(kod)):
                return True
            return kod.value == 259  # STILL_ACTIVE
        finally:
            k32.CloseHandle(h)
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def artik_mi(klasor, yasiyor=surec_yasiyor_mu):
    """Temizlenebilir mi: adi zorby-duman- ile baslar, icinde veri kilidi var ve kilidin sahibi yasamiyor (K-10)."""
    klasor = Path(klasor)
    if not klasor.is_dir() or not klasor.name.startswith(ONEK):
        return False
    kilit = klasor / KILIT
    if not kilit.is_file():
        return False
    try:
        pid = json.loads(kilit.read_text(encoding='utf-8')).get('pid')
    except (OSError, ValueError, AttributeError):
        return False
    return isinstance(pid, int) and not yasiyor(pid)


def artiklari_temizle(kok=None, yasiyor=surec_yasiyor_mu):
    """Onceki coken kosunun zorby-duman- klasorleri; zorby-kanit- klasorlerine dokunulmaz."""
    kok = Path(kok or tempfile.gettempdir())
    silinen = []
    try:
        adaylar = [p for p in kok.iterdir() if p.name.startswith(ONEK)]
    except OSError:
        return silinen
    for p in adaylar:
        if artik_mi(p, yasiyor):
            shutil.rmtree(p, ignore_errors=True)
            if not p.exists():
                silinen.append(p.name)
    return silinen


def gecici_klasor():
    return tempfile.mkdtemp(prefix=ONEK)


def kanit_klasoru():
    return tempfile.mkdtemp(prefix=KANIT_ONEK)


def _sil(klasor):
    # Windows'ta kapanan surecin dosya tutamaklari bir an surebilir: kosula bagli birkac deneme
    for _ in range(20):
        shutil.rmtree(klasor, ignore_errors=True)
        if not os.path.exists(klasor):
            return True
        threading.Event().wait(0.1)
    return not os.path.exists(klasor)


def _okuyucu(akim, hedef, kuyruk):
    for ham in iter(akim.readline, b''):
        satir = ham.decode('utf-8', 'replace').rstrip('\r\n')
        hedef.append(satir)
        if kuyruk is not None:
            kuyruk.put(satir)
    if kuyruk is not None:
        kuyruk.put(None)


AKTIF_SUNUCULAR = set()  # acik Sunucu nesneleri (kesmede acil temizlik icin)


def acil_temizlik():
    """Ctrl+C / Ctrl+Break: Playwright'in olay dongusune dokunmadan, acik sunuculari kapatir ve gecici klasorleri siler.
    Yalniz kendi baslattigimiz surecler; donus yok, cagiran os._exit ile cikar."""
    for srv in list(AKTIF_SUNUCULAR):
        try:
            srv.__exit__(None, None, None)
        except Exception:  # noqa: BLE001 temizlik suruyor
            pass


class Sunucu:
    """tools/duman/sunucu.mjs'i alt surec olarak acar. Baglam yoneticisi: cikista kapatir ve klasoru siler."""

    def __init__(self, yedek=False):
        self.klasor = None
        self.yedek = None  # SPEC-v23: ikinci yedek klasoru (yalniz istenirse; o da zorby-duman- gecici klasoru)
        self.yedek_istendi = yedek
        self.proc = None
        self.port = None
        self.adres = None
        self.pid = None
        self.cikti = []
        self.hata = []
        self.kapanis = None
        self.sure_ms = {}

    def __enter__(self):
        t0 = time.perf_counter()
        self.klasor = gecici_klasor()
        AKTIF_SUNUCULAR.add(self)
        ok, neden = yol_guvenli_mi(self.klasor)
        if not ok:
            _sil(self.klasor)
            raise GuvenlikHatasi(neden)
        kuyruk = queue.Queue()
        if self.yedek_istendi:
            self.yedek = gecici_klasor()
        self.proc = subprocess.Popen(
            ['node', str(BURASI / 'sunucu.mjs'), '--veri', self.klasor, *(['--yedek', self.yedek] if self.yedek else [])], cwd=str(DEPO), env=temiz_ortam(),
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.pid = self.proc.pid
        threading.Thread(target=_okuyucu, args=(self.proc.stdout, self.cikti, kuyruk), daemon=True).start()
        threading.Thread(target=_okuyucu, args=(self.proc.stderr, self.hata, None), daemon=True).start()
        hazir = None
        akis_bitti = False
        son = time.monotonic() + 15 * YAVAS
        while hazir is None:
            kalan = son - time.monotonic()
            if kalan <= 0:
                break
            try:
                satir = kuyruk.get(timeout=kalan)
            except queue.Empty:
                break
            if satir is None:
                akis_bitti = True
                break
            if satir.startswith('{'):
                try:
                    j = json.loads(satir)
                except ValueError:
                    continue
                if j.get('ready'):
                    hazir = j
        if hazir is None:
            # Duzeltme D-3: stdout kapandiginda surec henuz bicilmemis olabilir (poll() None doner); cikis kodu beklenir
            kod = None
            if akis_bitti:
                try:
                    kod = self.proc.wait(timeout=5 * YAVAS)
                except subprocess.TimeoutExpired:
                    kod = None
            else:
                kod = self.proc.poll()
            self.__exit__(None, None, None)
            if kod == CIKIS['guvenlik']:
                raise GuvenlikHatasi(iki('sunucu başlatıcısı veri klasörünü reddetti', 'the server launcher refused the data folder'))
            raise KurulumHatasi(iki('sunucu hazır satırı gelmedi', 'the server ready line did not arrive') + ': ' + ' | '.join(self.hata[-5:]))
        port = hazir.get('port')
        if not port_guvenli_mi(port):
            self.__exit__(None, None, None)
            raise GuvenlikHatasi(iki(f'sunucu yasaklı port bildirdi: {port}', f'the server reported a forbidden port: {port}'))
        # K-9: kanit ters yonden; sunucunun actigi veri koku bizim gecici klasorumuz mu
        if not ayni_yol(hazir.get('veri', ''), self.klasor):
            self.__exit__(None, None, None)
            raise GuvenlikHatasi(iki('sunucunun açtığı veri kökü geçici klasör değil', 'the data root the server opened is not the temporary folder'))
        self.port = port
        self.adres = adres_kur(port)
        self.veri_koku = hazir.get('veri')
        self.sure_ms['hazir'] = (time.perf_counter() - t0) * 1000
        return self

    def __exit__(self, et, ev, tb):
        if self.proc is not None:
            try:
                if self.proc.stdin and not self.proc.stdin.closed:
                    self.proc.stdin.close()
            except OSError:
                pass
            try:
                self.proc.wait(timeout=10 * YAVAS)
            except subprocess.TimeoutExpired:
                self.proc.kill()  # yalniz kendi baslattigimiz PID
                self.proc.wait(timeout=10)
            for satir in self.cikti:
                if satir.startswith('{"closed"'):
                    try:
                        self.kapanis = json.loads(satir)
                    except ValueError:
                        pass
            self.proc = None
        if self.klasor:
            _sil(self.klasor)
        if self.yedek and os.path.basename(self.yedek).startswith(ONEK):
            if os.path.isfile(self.yedek):
                os.unlink(self.yedek)
            _sil(self.yedek)
        AKTIF_SUNUCULAR.discard(self)
        return False

    @property
    def engellenen(self):
        return (self.kapanis or {}).get('blocked')

    def sinir_satirlari(self):
        return [s for s in self.cikti + self.hata if SINIR_SATIRI.search(s)]

    def sinir_satiri_sayisi(self):
        return len(self.sinir_satirlari())

    def _node(self, betik, args, girdi=None, zaman=30):
        if not adres_guvenli_mi(self.adres, self.port):
            raise GuvenlikHatasi(iki('adres güvenli değil', 'the address is not safe'))
        r = subprocess.run(['node', str(betik), self.adres, *args], cwd=str(DEPO), env=temiz_ortam(),
                           input=(json.dumps(girdi) if girdi is not None else '').encode('utf-8'),
                           capture_output=True, timeout=zaman * YAVAS)
        return r.returncode, r.stdout.decode('utf-8', 'replace'), r.stderr.decode('utf-8', 'replace')

    def seed(self):
        """Demo komitesi; adres her zaman acik, zorlama bayragi yok (K-8). Doner: katilim kodu."""
        t0 = time.perf_counter()
        kod, out, err = self._node(DEPO / 'tools' / 'seed_demo.mjs', [])
        self.sure_ms['seed'] = (time.perf_counter() - t0) * 1000
        m = re.search(r'kod / code = ([A-Z0-9]{4,12})', out)
        if kod != 0 or not m:
            raise KurulumHatasi(iki(f'demo kurulumu düştü (çıkış {kod})', f'demo setup failed (exit {kod})') + ': ' + err.strip()[-300:])
        return m.group(1)

    def hazirla(self, tarif, girdi):
        kod, out, err = self._node(BURASI / 'hazirla.mjs', [tarif], girdi)
        if kod == CIKIS['guvenlik']:
            raise GuvenlikHatasi(iki('hazırlama tarifi adresi reddetti', 'the preparation recipe refused the address'))
        try:
            j = json.loads(out.strip().splitlines()[-1])
        except (ValueError, IndexError):
            j = {'ok': False, 'hata': err.strip()[-300:]}
        if kod != 0 or not j.get('ok'):
            raise KurulumHatasi(iki(f'hazırlama tarifi {tarif} düştü', f'preparation recipe {tarif} failed') + f': {j.get("hata")}')
        return j.get('sonuc')


# ---------------------------------------------------------------- tarayici kaydi

class Kayit:
    """Bir tarayici baglaminin konsol, sayfa hatasi, CSP ihlali, kesilen istek ve WebSocket cerceve kaydi."""

    def __init__(self, ad, kip):
        self.ad = ad
        self.kip = kip
        self.konsol = []
        self.sayfa_hatasi = []
        self.csp = []
        self.kesilen = []
        self.kacak = []  # yerel koken disina gidip kesilmeyen istek (olmamali)
        self.cerceve = []
        self.sayfalar = []


def baglam(tarayici, adres, ad='masa', kip='masa', dil='tr', tema='dark', boyut=None):
    """kip: 'masa' 1440x900 ya da 'telefon' 390x844 dokunmatik. boyut (genislik, yukseklik) istege bagli: baglam o
    boyutta acilir (s20: 375 px telefon). Firefox'ta dokunmatik sayfada set_viewport_size sekmeyi dusurur; boyut bu
    yuzden baglam kurulurken verilir. Doner: (context, page, kayit)."""
    ayar = {'locale': 'tr-TR' if dil == 'tr' else 'en-US', 'color_scheme': 'light' if tema == 'light' else 'dark'}
    if kip == 'telefon':
        ayar.update(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=3)
    else:
        ayar.update(viewport={'width': 1440, 'height': 900})
    if boyut:
        ayar['viewport'] = {'width': int(boyut[0]), 'height': int(boyut[1])}
    ctx = tarayici.new_context(**ayar)
    ctx.set_default_timeout(10000 * YAVAS)
    kayit = Kayit(ad, kip)

    def yonlendir(route):
        u = route.request.url
        if u.startswith(adres + '/') or u == adres or u.startswith('data:') or u.startswith('blob:'):
            return route.continue_()
        kayit.kesilen.append(u[:200])
        return route.abort()

    ctx.route('**/*', yonlendir)
    ctx.expose_binding('__dumanCsp', lambda src, v: kayit.csp.append(str(v)[:300]))
    ctx.add_init_script("document.addEventListener('securitypolicyviolation', function (e) {"
                        " try { window.__dumanCsp(e.violatedDirective + ' ' + e.blockedURI); } catch (x) {} });")
    ctx.add_init_script(METIN_KACAGI_JS)
    sayfa = ctx.new_page()
    sayfa_bagla(sayfa, kayit, adres)
    ctx.on('page', lambda p: sayfa_bagla(p, kayit, adres))
    return ctx, sayfa, kayit


# Ekrana dusen programci metni (DOM append(null) "null" yazar): konsol hatasi olur, senaryo duser.
METIN_KACAGI_JS = r"""(function () {
  var kotu = /^\s*(null|undefined)\s*$|\b(undefined|NaN)\b|\[object /;
  var atla = /^(SCRIPT|STYLE|TEXTAREA|NOSCRIPT)$/;
  function bak(n) {
    if (n.nodeType === 3) {
      var p = n.parentElement;
      if (kotu.test(n.data) && !(p && atla.test(p.tagName))) {
        console.error('metin kacagi: "' + n.data.trim().slice(0, 80) + '" <' + (p ? p.tagName + '.' + p.className : '?') + '>');
      }
    } else if (n.nodeType === 1 || n.nodeType === 11) {
      for (var c = n.firstChild; c; c = c.nextSibling) bak(c);
    }
  }
  new MutationObserver(function (l) {
    l.forEach(function (m) { if (m.type === 'characterData') bak(m.target); else m.addedNodes.forEach(bak); });
  }).observe(document, { childList: true, subtree: true, characterData: true });
})();"""


def sayfa_bagla(sayfa, kayit, adres):
    if sayfa in kayit.sayfalar:
        return
    kayit.sayfalar.append(sayfa)
    sayfa.on('console', lambda m: kayit.konsol.append((m.type, m.text[:500], (m.location or {}).get('url', ''))))
    sayfa.on('pageerror', lambda e: kayit.sayfa_hatasi.append(str(e)[:500]))

    def istek(r):
        u = r.url
        if not (u.startswith(adres) or u.startswith('data:') or u.startswith('blob:') or u.startswith('about:')):
            kayit.kacak.append(u[:200])

    sayfa.on('requestfinished', istek)

    def ws(w):
        def al(p):
            kayit.cerceve.append(cerceve_metni(p))
        w.on('framereceived', al)

    sayfa.on('websocket', ws)


def giris(sayfa, adres, kod, kullanici, sifre, kimim=False):
    """Giris kartindan katilir; uygulama kabugu ve bagli durumu bekler. kimim: delegenin ilk girisinde kendiliginden
    acilan "Ben kimim" penceresi beklenir ve kapatilir. Doner: sure (ms, pencere haric)."""
    from secici import S, A
    t0 = time.perf_counter()
    sayfa.goto(adres + '/')
    f = sayfa.locator(S['katil_form'])
    f.wait_for()
    f.locator(S['kod']).fill(kod)
    f.locator(S['kullanici']).fill(kullanici)
    f.locator(S['sifre']).fill(sifre)
    f.locator(S['gonder']).click()
    sayfa.duman_gonderim = time.perf_counter()  # giris gonderildigi an (s12 olcumu buradan sayar)
    uygulama_hazir(sayfa)
    ms = (time.perf_counter() - t0) * 1000
    if kimim:
        p = sayfa.locator(S['pencere'])
        p.wait_for()
        p.get_by_role('button', name=re.compile(f'^(?:{A["kapat"][0]}|{A["kapat"][1]})$')).last.click()
        p.wait_for(state='detached')
    return ms


PENCERE_ODAK_JS = """() => { const d = [...document.querySelectorAll('#modal-root [role=dialog]')].pop();
  return !!d && d.contains(document.activeElement); }"""


def dosya_grubu(sayfa):
    # v24: hesap menusunde seyrek dosya satirlari kapali grupta (docs/tasarim-v24/yonler.md 3.12); acilmadan tiklanmaz.
    # Acik birakilan grup menu yeniden acilinca da aciktir, ikinci tik kapatirdi.
    from secici import S
    b = sayfa.locator(S['menu_grubu'])
    b.wait_for()
    if b.get_attribute('aria-expanded') != 'true':
        b.click()


def pencere(sayfa):
    """En ustteki pencere, odagi icine yerlestikten sonra. ui.modal ilk alani 30 ms sonra odaklayip SECER; o andan once
    yazilan metin secili alanin uzerine yazilir (s02'de gorulen yaris). Doner: pencere konumlayicisi."""
    from secici import S
    p = sayfa.locator(S['pencere']).last
    p.wait_for()
    sayfa.wait_for_function(PENCERE_ODAK_JS)
    return p


def bekle(sayfa, kosul, ms=10000, ne='koşul / condition'):
    """kosul() dogru donene kadar bekler (Playwright olaylari bu arada islenir). Sabit bekleme degil: her yoklama bir
    kosula bagli; sure dolarsa aciklamali hata."""
    son = time.monotonic() + ms / 1000 * YAVAS
    while True:
        v = kosul()
        if v:
            return v
        if time.monotonic() > son:
            raise SenaryoHatasi(iki(f'{ne}: {ms} ms içinde sağlanmadı', f'{ne}: not met within {ms} ms'))
        sayfa.wait_for_timeout(25)


def uygulama_hazir(sayfa, isaret=True):
    from secici import S
    sayfa.locator(S['uygulama']).wait_for()
    sayfa.locator(S['bagli']).wait_for()
    if isaret:
        sayfa.locator(S['harita_isaret']).first.wait_for()


def kararli(sayfa, oku, ms=5000, ne='kararlı değer / stable value'):
    """oku() iki animasyon karesi arayla ayni degeri verene kadar bekler (yerlesen harita, biten canlandirma)."""
    onceki = oku()

    def ayni():
        nonlocal onceki
        sayfa.evaluate('() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))')
        simdi = oku()
        if simdi is not None and simdi == onceki:
            return simdi
        onceki = simdi
        return None

    return bekle(sayfa, ayni, ms=ms, ne=ne)


def kanit(klasor, ad, sayfalar, kayitlar, sifreler):
    """Dususte ekran goruntusu, DOM dokumu ve son 50 konsol satiri (sifreler maskeli)."""
    Path(klasor).mkdir(parents=True, exist_ok=True)
    yazilan = []
    for i, (bad, sayfa) in enumerate(sayfalar):
        temel = os.path.join(klasor, f'{ad}-{i}-{bad}')
        try:
            sayfa.screenshot(path=temel + '.png', full_page=True, timeout=5000)
            yazilan.append(temel + '.png')
        except Exception:  # noqa: BLE001 kapanmis sayfa
            pass
        try:
            Path(temel + '.html').write_text(maskele(sayfa.content(), sifreler), encoding='utf-8')
            yazilan.append(temel + '.html')
        except Exception:  # noqa: BLE001
            pass
    for k in kayitlar:
        satirlar = [f'{t} {m} {u}' for (t, m, u) in k.konsol[-50:]] + [f'pageerror {e}' for e in k.sayfa_hatasi[-10:]]
        p = os.path.join(klasor, f'{ad}-{k.ad}-konsol.txt')
        Path(p).write_text(maskele('\n'.join(satirlar), sifreler), encoding='utf-8')
        yazilan.append(p)
    return yazilan
