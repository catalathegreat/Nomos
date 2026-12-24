# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman takiminin ortak son denetimleri (SPEC-v18 3).
# Konsol, sayfa hatasi, CSP, kacak istek, yasakli sozcuk (v17 adlandirma), yatay tasma ve gizli baslik taramasi.
import re

# test/v17-adlandirma.test.js TR_TUR ve EN_ROUND kaliplarinin METNI, birebir (U-4; test/v18-duman.test.js
# iki metni karsilastirir). Python re \p{L} bilmez: harf sinifi calisma aninda Unicode karsiligina cevrilir.
TR_TUR_KAYNAK = r'(^|[^\p{L}])[Tt]ur(lar)?(ı|u|ın|un|a|da|dan|daki|la|ıyla|uyla|ının|unun|ına|una|ında|unda|ından|undan|ını|unu|lu|suz)?(?![\p{L}])'
EN_ROUND_KAYNAK = r'\b[Rr]ounds?\b'


def py_kalip(js_kaynak):
    """JS Unicode kalibini Python re'ye cevirir: [^\\p{L}] -> harf olmayan, [\\p{L}] -> harf."""
    s = js_kaynak.replace(r'[^\p{L}]', r'[\W\d_]').replace(r'[\p{L}]', r'[^\W\d_]')
    if r'\p{' in s:
        raise ValueError('cevrilemeyen Unicode sinifi')
    return s


TR_TUR = re.compile(py_kalip(TR_TUR_KAYNAK))
# JS'te u bayragi olmadan \b ASCII sozcuk siniridir
EN_ROUND = re.compile(EN_ROUND_KAYNAK, re.ASCII)


def yasakli_bul(metin):
    """Metindeki yasakli sozcuk eslesmeleri (kisa baglamla)."""
    out = []
    s = str(metin or '')
    for kalip in (TR_TUR, EN_ROUND):
        for m in kalip.finditer(s):
            a = max(0, m.start() - 25)
            out.append(s[a:m.end() + 25].replace('\n', ' '))
    return out


# Beklenen konsol hatalari: kesilen dis istekler (tarayici route) ve sunucunun dis istegi kesik oldugu icin
# My Maps ikon vekilinin yerel 404'u. Baska her konsol hatasi beklenmez.
def konsol_beklenen_mi(tur, metin, url, adres):
    if tur not in ('error', 'warning'):
        return True
    if metin.startswith('Failed to load resource'):
        if url and not url.startswith(adres):
            return True
        if url.startswith(adres + '/mymaps/glyph/') or url.startswith(adres + '/mymaps/'):
            return True
        return False
    if tur == 'warning':
        return True
    return False


def beklenmeyen_konsol(kayit, adres):
    return [f'{t}: {m} {u}'[:300] for (t, m, u) in kayit.konsol if not konsol_beklenen_mi(t, m, u, adres)]


GORUNUR_METIN_JS = """() => {
  const out = [document.body ? document.body.innerText : ''];
  for (const n of document.querySelectorAll('[title],[aria-label],[placeholder],[alt]')) {
    for (const a of ['title', 'aria-label', 'placeholder', 'alt']) { const v = n.getAttribute(a); if (v) out.push(v); }
  }
  out.push(document.title || '');
  return out.join('\\n');
}"""


def gorunur_metin(sayfa):
    return sayfa.evaluate(GORUNUR_METIN_JS)


def yatay_tasma(sayfa):
    """Yatay kaydirma var mi: belge genisligi pencereyi asiyor mu (px farki)."""
    return sayfa.evaluate('() => Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0) - window.innerWidth')


DEPO_AYRAC = '␞'  # depo kayitlari arasinda, deger icinde gecmeyen ayirac
DEPO_JS = """() => {
  const out = [];
  for (const st of [localStorage, sessionStorage]) {
    try { for (let i = 0; i < st.length; i++) { const k = st.key(i); out.push(k + '=' + st.getItem(k)); } } catch (e) {}
  }
  return out.join('␞');
}"""


def gizli_tara(kayit, sayfa, basliklar):
    """Delegenin aldigi WebSocket cercevelerinde, DOM'unda (oznitelikler dahil) ve tarayici deposunda gizli baslik var mi.
    Doner: {'cerceve': [...], 'dom': [...], 'depo': [...]} (bulunan basliklar)."""
    cerceve = '\n'.join(kayit.cerceve)
    dom = sayfa.content()
    depo = sayfa.evaluate(DEPO_JS)
    return {
        'cerceve': [b for b in basliklar if b in cerceve],
        'dom': [b for b in basliklar if b in dom],
        'depo': [f'{b} @ {satir.split("=", 1)[0]}' for b in basliklar for satir in depo.split(DEPO_AYRAC) if b in satir],
    }


def gizli_yok_mu(sonuc):
    return not (sonuc['cerceve'] or sonuc['dom'] or sonuc['depo'])


def son_denetim(kayitlar, adres):
    """Senaryo sonunda butun baglamlar icin ortak denetim. Doner: (sorunlar listesi, sayaclar)."""
    sorun = []
    sayac = {'sayfa_hatasi': 0, 'csp': 0, 'konsol': 0, 'kesilen': 0, 'kacak': 0}
    for k in kayitlar:
        sayac['sayfa_hatasi'] += len(k.sayfa_hatasi)
        sayac['csp'] += len(k.csp)
        bk = beklenmeyen_konsol(k, adres)
        sayac['konsol'] += len(bk)
        sayac['kesilen'] += len(k.kesilen)
        sayac['kacak'] += len(k.kacak)
        if k.sayfa_hatasi:
            sorun.append(f'{k.ad}: sayfa hatası / page error: {k.sayfa_hatasi[:2]}')
        if k.csp:
            sorun.append(f'{k.ad}: CSP ihlali / CSP violation: {k.csp[:2]}')
        if bk:
            sorun.append(f'{k.ad}: beklenmeyen konsol hatası / unexpected console error: {bk[:3]}')
        if k.kacak:
            sorun.append(f'{k.ad}: kesilmeyen dış istek / unblocked outbound request: {k.kacak[:2]}')
        for p in k.sayfalar:
            if p.is_closed():
                continue
            try:
                bul = yasakli_bul(gorunur_metin(p))
            except Exception:  # noqa: BLE001 sayfa gezinirken
                bul = []
            if bul:
                sorun.append(f'{k.ad}: arayüzde yasaklı sözcük / forbidden word in the interface: {bul[:3]}')
            if k.kip == 'telefon':
                try:
                    fark = yatay_tasma(p)
                except Exception:  # noqa: BLE001
                    fark = 0
                if fark > 0:
                    sorun.append(f'{k.ad}: yatay taşma / horizontal overflow: {fark} px')
    return sorun, sayac
