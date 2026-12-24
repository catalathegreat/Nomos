# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s24: tek adimda taraf (v24).
# Olcut (docs/tasarim-v24/taraf-tasarim.md 0, 4, 9): tek taraf en cok 3 tik ve 1 kutu; iki taraf ve Dusman iliskisi en cok 8
# islem (tik + dolan kutu + Enter); ayni is yalniz klavyeyle yapilir. Kartta gorunen sifreyle delege ikinci baglamda girer ve
# oteki tarafin adini gormez. Hizli ek Enter karti kapatmaz; odak "Taraf ekle"ye doner; silinen taraf listeden kalkar.
# Ad ve renk geri alininca delegenin ekrani da sayfa yenilenmeden doner, kartta "Eşitle" cikmaz (25 Kasim istegi).
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec

KUZEY, GUNEY, TEK = 'Dumanlı Kuzey', 'Sisli Güney', 'Puslu Batı'
YENI = 'Berrak Doğu'
ROZET = "() => document.querySelector('#user-menu .party-badge').style.getPropertyValue('--id')"

# Gercek (guvenilir) tik, dolan kutu ve Enter sayaci
SAYAC = """() => {
  if (window.__s24) { window.__s24.tik = 0; window.__s24.enter = 0; window.__s24.kutu = 0; return; }
  const c = window.__s24 = { tik: 0, enter: 0, kutu: 0 };
  let son = null;
  document.addEventListener('click', (e) => { if (e.isTrusted && e.detail > 0) c.tik++; }, true);
  document.addEventListener('keydown', (e) => { if (e.isTrusted && e.key === 'Enter' && !e.repeat) { c.enter++; son = null; } }, true);
  document.addEventListener('input', (e) => {
    const n = e.target;
    if (!e.isTrusted || !n.matches('input:not([type=checkbox]):not([type=radio]):not([type=color]), textarea')) return;
    if (n !== son) { c.kutu++; son = n; }
  }, true);
}"""
OKU = '() => ({ ...window.__s24 })'
ODAK = "() => (document.activeElement && document.activeElement.dataset && document.activeElement.dataset.field) || ''"


def odakta(m, alan):
    ortak.bekle(m, lambda: m.evaluate(ODAK) == alan, ne=f'odak {alan}')


def ekle_ac(m):
    m.locator(S['taraf_ekle']).click()
    odakta(m, 'np.name')


def alan(m, ad_):
    return m.locator(sec('taraf_alan', alan=ad_))


def kapat(m):
    alan(m, 'kart.kapat').click()
    m.locator(S['pencere']).wait_for(state='detached')


def kart(m, isim):
    return m.locator(S['taraf_karti']).filter(has_text=isim)


def geri_al(o, masa, delege):
    """Ad ve renk degisikligi, Ctrl+Z ve Ctrl+Y: delegenin hesap dugmesi (ad, rozet rengi) canli izler."""
    def ekran(isim, renk):
        ortak.bekle(delege, lambda: isim in delege.locator(S['kullanici_dugmesi']).inner_text() and delege.evaluate(ROZET) == renk,
                    ne=f'delegenin ekranı: {isim} {renk}')

    def hamle(is_):
        once = masa.locator(S['geri_al']).get_attribute('title')
        is_()
        ortak.bekle(masa, lambda: masa.locator(S['geri_al']).get_attribute('title') != once, ne='geri al sırası')

    def menu(isim, satir):
        kart(masa, isim).first.locator(S['taraf_karti_menu']).click()
        masa.locator(S['menu']).get_by_role('menuitem', name=ad(satir), exact=True).click()

    def adlandir():
        menu(KUZEY, 'adi_degistir')
        odakta(masa, 'rn.name')
        alan(masa, 'rn.name').fill(YENI)
        alan(masa, 'rn.go').click()
        masa.locator(S['pencere']).wait_for(state='detached')

    def boya():
        masa.locator(S['taraf_tonu']).last.click()

    delege.evaluate('() => { window.__s24d = 1; }')
    ilk = delege.evaluate(ROZET)
    hamle(adlandir)
    ekran(YENI, ilk)
    menu(YENI, 'rengi_degistir')
    masa.locator(S['taraf_tonu']).last.wait_for()
    son = masa.locator(S['taraf_tonu']).last.locator('input').get_attribute('value')
    if son == ilk:
        raise SenaryoHatasi('denenecek ton zaten tarafın rengi / the tone to try is already in use')
    hamle(boya)
    ekran(YENI, son)
    for tus, isim, renk in (('z', YENI, ilk), ('z', KUZEY, ilk), ('y', YENI, ilk), ('y', YENI, son), ('z', YENI, ilk), ('z', KUZEY, ilk)):
        hamle(lambda: masa.keyboard.press(f'Control+{tus}'))
        ekran(isim, renk)
        if masa.locator('#panel-profiles [data-field^="eq"]').count() or ad('esitle') in masa.locator(S['bildirim']).inner_text():
            raise SenaryoHatasi('giriş geri dönmedi: Eşitle çıktı / the sign-in did not go back: Match appeared')
    if delege.evaluate('() => window.__s24d') != 1:
        raise SenaryoHatasi('delegenin sayfası yenilendi / the delegate page was reloaded')
    kart(masa, KUZEY).first.locator(S['taraf_karti_ad']).click()


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    masa.locator(sec('sekme', ad='profiles')).click()
    masa.locator(S['taraf_ekle']).wait_for()
    masa.evaluate(SAYAC)

    # 1. tek taraf: Taraf ekle, ad, Ekle ve bitir, kartı kapat
    ekle_ac(masa)
    masa.keyboard.type(TEK)
    alan(masa, 'np.add').click()
    odakta(masa, 'kart.kopyala')
    kapat(masa)
    kart(masa, TEK).wait_for()
    s = masa.evaluate(OKU)
    o.olc('tek_taraf_tik', s['tik'], 3, birim='')
    o.olc('tek_taraf_kutu', s['kutu'], 1, birim='')
    if s['enter']:
        raise SenaryoHatasi(f'tek taraf fareyle Enter istemez / a single party by mouse needs no Enter: {s}')

    # 2. iki taraf ve Dusman iliskisi
    masa.evaluate(SAYAC)
    ekle_ac(masa)
    masa.keyboard.type(KUZEY)
    masa.keyboard.press('Enter')
    ortak.bekle(masa, lambda: '1' in masa.locator(S['taraf_pencere_alt']).inner_text(), ne='ilk taraf eklendi')
    masa.keyboard.type(GUNEY)
    alan(masa, 'np.rels').click()
    satir = masa.locator('#modal-root .party-rel').filter(has_text=KUZEY)
    satir.get_by_role('radio', name=ad('dusman'), exact=True).click()
    alan(masa, 'np.add').click()
    odakta(masa, 'kart.kopyala')
    bilgi = {}
    for i in range(masa.locator(S['taraf_kart_satiri']).count()):
        h = masa.locator(S['taraf_kart_satiri']).nth(i).locator('td').all_inner_texts()
        bilgi[h[0].strip().splitlines()[-1].strip()] = (h[1].strip(), h[2].strip())
    kapat(masa)
    s = masa.evaluate(OKU)
    o.olc('iki_taraf_islem', s['tik'] + s['kutu'] + s['enter'], 8, birim='')
    kullanici, sifre = bilgi[KUZEY]
    o.ek_sifreler += [v[1] for v in bilgi.values()]
    if len(sifre) != 10:
        raise SenaryoHatasi('kartta üretilen şifre yok / the generated password is not on the card')
    kart(masa, GUNEY).locator(S['taraf_karti_ad']).click()
    ortak.bekle(masa, lambda: f'{KUZEY}: {ad("dusman")}' in kart(masa, GUNEY).inner_text(), ne='ilişki kartta')

    # 3. delege karttaki bilgilerle girer; oteki tarafin adi ona hic gitmez
    _, delege, kayit = o.baglam('yeni-delege')
    o.giris_ham(delege, kullanici, sifre)
    if KUZEY not in delege.locator(S['kullanici_dugmesi']).inner_text():
        raise SenaryoHatasi('delegenin hesap düğmesinde taraf adı yok / the party name is missing on the account button')
    cerceve = '\n'.join(kayit.cerceve)
    if KUZEY not in cerceve:
        raise SenaryoHatasi('çerçeve yakalama çalışmıyor / frame capture does not work')
    if GUNEY in cerceve or TEK in cerceve or GUNEY in delege.locator('body').inner_text():
        raise SenaryoHatasi('delegeye öteki tarafın adı gitti / another party name reached the delegate')

    geri_al(o, masa, delege)

    # 4. yalniz klavye: ekle, adini yaz, Enter, bos Enter; hizli ek Enter'lar karti kapatmaz; Esc kapatir, odak geri doner
    masa.evaluate(SAYAC)
    masa.locator(S['taraf_ekle']).focus()
    masa.keyboard.press('Enter')
    odakta(masa, 'np.name')
    masa.keyboard.type('Klavye Tarafı')
    for _ in range(4):
        masa.keyboard.press('Enter')
    odakta(masa, 'kart.kopyala')
    masa.keyboard.press('Enter')
    if alan(masa, 'kart.kapat').count() != 1:
        raise SenaryoHatasi('hızlı Enter giriş kartını kapattı / a quick Enter closed the sign-in card')
    masa.keyboard.press('Escape')
    masa.locator(S['pencere']).wait_for(state='detached')
    odakta(masa, 'act.addProfile')
    if masa.evaluate(OKU)['tik']:
        raise SenaryoHatasi('klavye akışında tık sayıldı / a click was counted in the keyboard flow')
    kart(masa, 'Klavye Tarafı').wait_for()

    # 5. dis tik pencereyi kapatmaz, Esc bir kez sorar
    ekle_ac(masa)
    masa.keyboard.type('Yarım')
    masa.mouse.click(20, 400)
    masa.keyboard.press('Escape')
    if alan(masa, 'np.name').input_value() != 'Yarım':
        raise SenaryoHatasi('yazılan ad sorulmadan kapandı / the typed name was dropped without asking')
    masa.keyboard.press('Escape')
    masa.locator(S['pencere']).wait_for(state='detached')

    # 6. tarafi sil: ilk odak Vazgec'te; taraf listeden kalkar, delegenin oturumu kapanir
    kart(masa, KUZEY).first.locator(S['taraf_karti_menu']).click()
    masa.locator(S['menu_tehlike']).click()
    odakta(masa, 'del.no')
    alan(masa, 'del.go').click()
    masa.locator(S['pencere']).wait_for(state='detached')
    ortak.bekle(masa, lambda: KUZEY not in masa.locator('#panel-profiles').inner_text(), ne='taraf listeden kalktı')
    delege.locator(S['katil_form']).wait_for()


SENARYO = dict(ad='s24', baslik=('Tek adımda taraf', 'A party in one step'), kos=kos)
