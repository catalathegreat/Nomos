# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s07: coklu secim.
# Kriz Masasi Shift + surukle kutu secimiyle uc birligi secer (A Ordusu, B Ordusu, A Ordusu Topcusu), secim panelinden
# "Kaydir" (saga) yapar, sonra Ctrl+Z. Olcut: uc oge secimde; konumlar degisir; Ctrl+Z sonrasi ilk konumlara doner.
# Konum, ogenin harita etiketinin ekran konumundan okunur (Leaflet isaretinin capasi = ogenin noktasi); harita bu
# sirada kaymaz. Kutu bos haritada baslamali: demo komitesindeki 75 km'lik menzil cemberi birliklerin hepsini kaplar,
# bu yuzden harita bir basamak uzaklastirilir ve kutu cemberin disindan (guneydogu) cizilir.
import ortak
from ortak import SenaryoHatasi
from secici import S

BIRLIKLER = ('A Ordusu', 'B Ordusu', 'A Ordusu Topçusu')

NOKTA_JS = """(adlar) => {
  const out = {};
  for (const n of document.querySelectorAll('.leaflet-marker-icon.zm-item-title')) {
    const ad = (n.textContent || '').trim();
    if (adlar.includes(ad)) { const r = n.getBoundingClientRect(); out[ad] = [r.left, r.top]; }
  }
  return out;
}"""

# Uc noktayi da iceren en buyuk etkilesimli SVG sekli (menzil cemberi) ve harita kutusu
KAPSAYAN_JS = """(noktalar) => {
  let best = null;
  for (const p of document.querySelectorAll('#map path.zm-path.leaflet-interactive')) {
    const r = p.getBoundingClientRect();
    const icinde = noktalar.every(([x, y]) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
    if (icinde && (!best || r.width * r.height > best.width * best.height)) best = { right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }
  const m = document.querySelector('#map').getBoundingClientRect();
  return { sekil: best, harita: { right: m.right, bottom: m.bottom } };
}"""


def noktalar(masa):
    return masa.evaluate(NOKTA_JS, list(BIRLIKLER))


def uc_nokta(masa):
    p = noktalar(masa)
    return p if len(p) == 3 else None


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    # Bildirimler kutunun baslangic noktasini ortmesin
    for x in masa.locator(S['bildirim_kapat']).all():
        x.click()
    ortak.bekle(masa, lambda: uc_nokta(masa), ne='üç birliğin etiketi')
    olcek = masa.locator(S['yakinlik']).inner_text()
    masa.locator(S['uzaklastir']).click()
    ortak.bekle(masa, lambda: masa.locator(S['yakinlik']).inner_text() != olcek, ne='uzaklaştırma')
    ilk = ortak.kararli(masa, lambda: uc_nokta(masa), ne='harita durdu')
    xs = [p[0] for p in ilk.values()]
    ys = [p[1] for p in ilk.values()]
    k = masa.evaluate(KAPSAYAN_JS, list(ilk.values()))
    x1, y1 = max(xs) + 40, max(ys) + 40
    if k['sekil']:
        x1, y1 = max(x1, k['sekil']['right'] + 12), max(y1, k['sekil']['bottom'] + 12)
    if x1 > k['harita']['right'] - 60 or y1 > k['harita']['bottom'] - 10:
        raise SenaryoHatasi(f'kutu başlangıcı haritanın dışında / box start outside the map: {x1:.0f},{y1:.0f}')
    x0, y0 = min(xs) - 40, min(ys) - 40
    masa.keyboard.down('Shift')
    masa.mouse.move(x1, y1)
    masa.mouse.down()
    masa.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, steps=4)
    masa.mouse.move(x0, y0, steps=4)
    masa.mouse.up()
    masa.keyboard.up('Shift')

    panel = masa.locator(S['coklu_panel'])
    panel.wait_for()
    satir = panel.locator(S['coklu_satir'])
    ortak.bekle(masa, lambda: satir.count() >= 3, ne='kutu seçimi en az üç öğe')
    o.olc('secili_oge', satir.count(), birim='')

    masa.locator(S['coklu_kaydir'].format(yon='right')).click()
    kayan = ortak.bekle(masa, lambda: (lambda p: p if p and all(p[a][0] > ilk[a][0] + 0.5 for a in BIRLIKLER) else None)(uc_nokta(masa)),
                        ne='seçim sağa kaydı')
    o.olc('kayma', min(kayan[a][0] - ilk[a][0] for a in BIRLIKLER), birim='px')

    masa.keyboard.press('Control+z')
    geri = ortak.bekle(masa, lambda: (lambda p: p if p and all(abs(p[a][0] - ilk[a][0]) <= 1 and abs(p[a][1] - ilk[a][1]) <= 1 for a in BIRLIKLER) else None)(uc_nokta(masa)),
                       ne='Ctrl+Z sonrası ilk konumlar')
    if not geri:
        raise SenaryoHatasi('geri alma ilk konuma dönmedi / undo did not restore the positions')


SENARYO = dict(ad='s07', baslik=('Çoklu seçim', 'Multi-select'), kos=kos, cekirdek=True)
