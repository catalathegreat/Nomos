# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s32: katman icinde oge sirasi (SPEC-v31).
# Kriz Masasi herkese acik bir katmana dort acik (S1-S4) ve bir yalniz Kriz Masasi (SG) oge koyar. Paneldeki S1 satirini S4'un alt
# yarisina surukler: sira S2 S3 S4 S1 (yerlestirme cizgisi birakmadan once gorunur); sag tik menusunun ilk satiri (Yukari tasi) S1'i
# bir yukari alir; Ctrl+Z menudeki adimi geri alir, Ctrl+Y yeniden uygular; odakli satirda Alt+Yukari bir adim tasir. Delege
# (savunma_bakani) ayni katmanda yalniz acik ogeleri ayni goreli sirada gorur; aldigi listOrder 0..k-1 bosluksuz, satirlarinda
# siralama denetimi (⋯) yok; gizli ogenin siralanmasi delegeye cerceve gondermez. Secici metni yok: data-* ve sinif adlari.
import json

import ortak
from ortak import SenaryoHatasi

KUR_JS = """async () => {
  const { op } = await import('/js/api.js');
  const layer = (await op('layer:create', { layer: { name: 'Sıra Denemesi', visibility: { mode: 'public' } } })).layer;
  const ids = {};
  for (const [k, vis] of [['S1', 'inherit'], ['S2', 'inherit'], ['SG', 'admin'], ['S3', 'inherit'], ['S4', 'inherit']]) {
    const it = (await op('item:create', { item: { type: 'marker', layerId: layer.id, title: k, visibility: { mode: vis },
      geometry: { type: 'Point', coordinates: [35.4 + Object.keys(ids).length * 0.05, 33.8] } } })).item;
    ids[k] = it.id;
  }
  return { layer: layer.id, ids };
}"""

# Katman blogundaki oge satirlarinin basliklari, panel sirasiyla
SIRA_JS = """(lid) => [...document.querySelectorAll(`#layers-host .layer[data-layer="${lid}"] .item-row[data-id]`)]
  .map((r) => r.querySelector('.item-title').textContent.trim())"""
# Delegenin deposundaki ham listOrder degerleri (katman), panel sirasiyla
DELEGE_JS = """(lid) => zorbyStore.raw.items.filter((i) => i.layerId === lid).map((i) => [i.title, i.listOrder])"""


def esit(ad, deger, beklenen):
    if deger != beklenen:
        raise SenaryoHatasi(f'{ad}: {deger!r}, beklenen / expected {beklenen!r}')


def satir(sayfa, oge_id):
    return sayfa.locator(f'#layers-host .item-row[data-id="{oge_id}"]')


def sira(sayfa, lid):
    return sayfa.evaluate(SIRA_JS, lid)


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    for x in masa.locator('#toast-root .toast-x').all():
        x.click()
    kur = masa.evaluate(KUR_JS)
    lid, ids = kur['layer'], kur['ids']
    masa.locator('#left-tabs [data-tab="layers"]').click()
    satir(masa, ids['S4']).wait_for()
    esit('ilk sıra / initial order', sira(masa, lid), ['S1', 'S2', 'SG', 'S3', 'S4'])

    # 5: surukle-birak, alt yari: S1 -> S4'un altina. Birakmadan once yerlestirme cizgisi
    kaynak = satir(masa, ids['S1'])
    hedef = satir(masa, ids['S4'])
    # uzun demo listesinde hedef satir ortaya: iki satir da gorunur alanda (fare gorunur alanin disina suruklenemez). v38'de
    # Harita panelinin altindaki renk etiketleri bolumu (#panel-palette) kalkti; bu katman artik listenin sonunda ve blogu ortalamak
    # mumkun degil: S4 satirinin alt kismi panelin altinda kaliyordu, surukleme kenar kaydirmasini (AUTO_SCROLL_EDGE) baslatip
    # hedef noktayi durum cubuguna dusuruyordu. Satiri ortalamak en fazla kaydirmaya kirpilir: satir tam gorunur, liste daha fazla
    # kaymaz. Panel kaydirmadan hemen sonra bir kez daha cizilip ~30 px uzayabiliyor; satir tam gorunene kadar yeniden ortalanir
    # (docs/denetim/v38-2026-12-15/duman-duzeltme.md)
    alt = masa.evaluate("document.getElementById('panel-layers').getBoundingClientRect().bottom")
    for _ in range(3):
        masa.evaluate(f"""document.querySelector('#layers-host .item-row[data-id="{ids['S4']}"]').scrollIntoView({{ block: 'center' }})""")
        ortak.kararli(masa, lambda: (hedef.bounding_box() or {}).get('y'), ne='blok yerleşti')  # satir yeniden cizilirken kutusu yok
        kutu = hedef.bounding_box()
        if kutu['y'] + kutu['height'] <= alt + 0.5:
            break
    else:
        raise SenaryoHatasi(f'hedef satır panelin altında kaldı / the target row is below the panel: {kutu["y"] + kutu["height"]:.0f} > {alt:.0f}')
    kaynak.hover()
    masa.mouse.down()
    masa.mouse.move(kutu['x'] + 30, kutu['y'] + kutu['height'] * 0.5, steps=6)
    masa.mouse.move(kutu['x'] + 30, kutu['y'] + kutu['height'] * 0.8, steps=4)
    cizgi = ortak.bekle(masa, lambda: masa.evaluate(
        f"""document.querySelector('#layers-host .item-row[data-id="{ids['S4']}"]').classList.contains('drop-after')"""),
        ms=3000, ne='yerleştirme çizgisi')
    masa.mouse.up()
    if not cizgi:
        raise SenaryoHatasi('yerleştirme çizgisi görünmedi / the drop line did not show')
    ortak.bekle(masa, lambda: sira(masa, lid) == ['S2', 'SG', 'S3', 'S4', 'S1'], ne='sürükleme sırası')

    # menu: sag tik, ilk satir (Yukari tasi) S1'i bir yukari alir
    satir(masa, ids['S1']).click(button='right')
    menu = masa.locator('.menu-pop[role=menu]')
    menu.wait_for()
    satirlar = menu.locator('.menu-item')
    esit('menü satırı / menu rows', satirlar.count(), 4)
    esit('Aşağı taşı sönük (son satır) / Move down disabled', satirlar.nth(1).is_disabled(), True)
    satirlar.nth(0).click()
    ortak.bekle(masa, lambda: sira(masa, lid) == ['S2', 'SG', 'S3', 'S1', 'S4'], ne='menü: yukarı taşı')

    # Ctrl+Z menudeki adimi geri alir, Ctrl+Y yeniden
    masa.locator('#map').focus()
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: sira(masa, lid) == ['S2', 'SG', 'S3', 'S4', 'S1'], ne='Ctrl+Z')
    masa.keyboard.press('Control+y')
    ortak.bekle(masa, lambda: sira(masa, lid) == ['S2', 'SG', 'S3', 'S1', 'S4'], ne='Ctrl+Y')

    # Alt+Yukari odakli satirda bir adim; odak satirda kalir
    satir(masa, ids['S1']).focus()
    masa.keyboard.press('Alt+ArrowUp')
    ortak.bekle(masa, lambda: sira(masa, lid) == ['S2', 'SG', 'S1', 'S3', 'S4'], ne='Alt+Yukarı')
    esit('odak satırda / focus on the row', masa.evaluate("document.activeElement.dataset.id"), ids['S1'])

    # Delege: ayni goreli sira, 0..k-1, denetim yok
    _, delege, dk = o.baglam('delege')
    o.giris(delege, 'savunma_bakani')
    delege.locator('#left-tabs [data-tab="layers"]').click()
    satir(delege, ids['S4']).wait_for()
    esit('delege sırası / delegate order', sira(delege, lid), ['S2', 'S1', 'S3', 'S4'])
    degerler = sorted(v for _, v in delege.evaluate(DELEGE_JS, lid))
    esit('delege listOrder', degerler, [0, 1, 2, 3])
    esit('delegede ⋯ yok / no row menu', delege.locator('#layers-host .item-row .row-more').count(), 0)
    esit('delegede sürükleme yok / not draggable', delege.locator('#layers-host .item-row[draggable="true"]').count(), 0)

    # gizli ogenin siralanmasi delegeye cerceve gondermez. Engel: ardindan acik bir oge siralanir; soket sirali oldugu icin
    # delege onu aldiginda gizli siralamanin (gitseydi) cercevesi de gelmis olurdu
    once = len(dk.cerceve)
    masa.evaluate("""async ([lid, ids]) => { const { op } = await import('/js/api.js');
      await op('item:reorder', { layerId: lid, ids: [ids.SG, ids.S2, ids.S1, ids.S3, ids.S4] }); }""", [lid, ids])
    ortak.bekle(masa, lambda: sira(masa, lid)[0] == 'SG', ne='gizli öğe en üstte')
    satir(masa, ids['S4']).focus()
    masa.keyboard.press('Alt+ArrowUp')
    ortak.bekle(delege, lambda: sira(delege, lid) == ['S2', 'S1', 'S4', 'S3'], ne='delege yeni sırayı aldı')
    yamalar = [c for c in dk.cerceve[once:] if '"patch"' in c and '"items"' in c]
    esit('delegeye giden yama (yalnız açık sıralama) / patches to the delegate', len(yamalar), 1)
    if any(ids['SG'] in c for c in dk.cerceve[once:]):
        raise SenaryoHatasi('gizli öğe delegeye gitti / the hidden item reached the delegate')
    degerler = sorted(v for _, v in delege.evaluate(DELEGE_JS, lid))
    esit('delege listOrder (2)', degerler, [0, 1, 2, 3])
    o.olc('delege_cerceve', len(dk.cerceve) - once, birim='')
    o.olc('delege_sira', len(json.dumps(sira(delege, lid))), birim='')


SENARYO = dict(ad='s32', baslik=('Katman içinde sıra', 'Order within a layer'), kos=kos)
