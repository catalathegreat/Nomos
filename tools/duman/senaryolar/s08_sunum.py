# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s08: sunum ve uzaktan gonderme.
# Kriz Masasi iki sekme acar: biri hesap menusunden sunum kipinde (projeksiyon), oteki haritayi yakinlastirip ust
# cubuktaki sunum yongasindan "Su anki gorunumumu gonder" der. Olcut: sunum sekmesinin haritasi 2 sn icinde gonderilen
# gorunume gider. Gorunum, iki herkese acik ogenin etiketinin harita merkezine gore konumundan karsilastirilir (kap
# boyutundan bagimsiz: ayni merkez ve yakinlikta ayni ofset).
import time

import ortak
from ortak import SenaryoHatasi
from secici import S, ad

ETIKETLER = ('Beyrut (Başkent)', 'UNIFIL Karargâhı')

OFSET_JS = """(adlar) => {
  const m = document.querySelector('#map').getBoundingClientRect();
  const cx = m.left + m.width / 2, cy = m.top + m.height / 2;
  const out = {};
  for (const n of document.querySelectorAll('.leaflet-marker-icon.zm-item-title')) {
    const ad = (n.textContent || '').trim();
    if (adlar.includes(ad)) { const r = n.getBoundingClientRect(); out[ad] = [Math.round(r.left - cx), Math.round(r.top - cy)]; }
  }
  return Object.keys(out).length === adlar.length ? out : null;
}"""


def ofset(sayfa):
    return sayfa.evaluate(OFSET_JS, list(ETIKETLER))


def yakin(a, b, pay=3):
    return a and b and all(abs(a[k][0] - b[k][0]) <= pay and abs(a[k][1] - b[k][1]) <= pay for k in ETIKETLER)


def kos(o):
    ctx, sunum, _ = o.baglam('masa')
    o.giris(sunum, 'kriz_masasi')
    kumanda = ctx.new_page()
    kumanda.goto(o.sunucu.adres + '/')
    ortak.uygulama_hazir(kumanda)

    sunum.bring_to_front()
    sunum.locator(S['kullanici_dugmesi']).click()
    sunum.locator(S['menu']).get_by_role('menuitem', name=ad('sunum_kipi'), exact=True).click()
    sunum.locator(S['pencere']).get_by_role('button', name=ad('sunumu_baslat'), exact=True).click()
    ortak.bekle(sunum, lambda: sunum.evaluate("() => document.body.classList.contains('presenting')"), ne='sunum kipi açıldı')

    kumanda.bring_to_front()
    yonga = kumanda.locator(S['sunum_yongasi'])
    ortak.bekle(kumanda, lambda: yonga.get_attribute('aria-label') == ad('sunum_ekrani_bagli', n=1), ne='sunum ekranı bağlandı')
    once = ortak.kararli(kumanda, lambda: ofset(kumanda), ne='kumanda haritası')
    kumanda.locator(S['yakinlastir']).click()
    yeni = ortak.bekle(kumanda, lambda: (lambda v: v if v and not yakin(v, once) else None)(ofset(kumanda)), ne='kumanda yakınlaştı')
    yeni = ortak.kararli(kumanda, lambda: ofset(kumanda), ne='kumanda haritası durdu')
    if yakin(ofset(sunum), yeni):
        raise SenaryoHatasi('sunum ekranı göndermeden önce zaten aynı görünümde / the screen was already at the view')

    yonga.click()
    t0 = time.perf_counter()
    kumanda.locator(S['menu']).get_by_role('menuitem', name=ad('gorunumu_gonder'), exact=True).click()
    ortak.bekle(sunum, lambda: yakin(ofset(sunum), yeni), ne='sunum ekranı gönderilen görünümde')
    o.olc('sunum_gorunumu', (time.perf_counter() - t0) * 1000, hedef=2000)

    # v49 H-1: yenilenen sunum sekmesi yine sunumda acilir; masaya acik ikonlar projeksiyona cikmaz
    adet = "() => document.querySelectorAll('.leaflet-marker-icon.zm-icon').length"
    once = sunum.evaluate(adet)
    sunum.reload()
    sunum.locator('#present-exit').wait_for()
    if not sunum.evaluate("() => document.body.classList.contains('presenting')"):
        raise SenaryoHatasi('yenilenen sunum sekmesi kipten çıktı / the reloaded screen left presentation mode')
    ortak.bekle(sunum, lambda: sunum.evaluate(adet) == once, ne='yenilenen sunumda yalnız herkese açık ikonlar')


SENARYO = dict(ad='s08', baslik=('Sunum ve uzaktan gönderme', 'Presentation and remote send'), kos=kos)
