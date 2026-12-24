# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s29: toplu saldiri ve cephe savasi (SPEC-v25 6).
# Kriz Masasi iki tarafa birer komutanlik agaci kurar (on kosul, sayfa icinden islemle), haritada iki birligi Shift+tik ile secer,
# fare dusman ikonundayken F'ye basar: pencere hemen acilir, boy "Kucuk" gelir ve B yani yalniz hedeftir (6.7, 11.7). "Cephe savasi"
# secilince iki komutanligin butun birlikleri girer; simulasyon raporu komutanlik gruplu acilir (6.14). Kabine B delegesinin
# cercevelerinde gizli komutanligin adi ve raporun cephe alani yok. Olcut: pencere F'den 2 sn icinde, rapor 15 sn icinde.
import time

import denetim
import ortak
from ortak import SenaryoHatasi

GIZLI = 'Cephe Kolordusu K4'
PENCERE = '#modal-root .modal.bat-modal'
RAPOR = '#modal-root .modal.rep-modal'

KUR_JS = """async (gizli) => {
  const { op } = await import('/js/api.js');
  const s = window.zorbyStore;
  const layer = s.raw.layers.find((l) => !l.locked).id;
  const T = (cat) => s.raw.unitTypes.find((u) => u.category === cat).id;
  const [fa, fb] = s.raw.factions;
  const mk = async (title, f, lng, lat, extra = {}) => (await op('item:create', { item: { type: 'marker', layerId: layer, title, factionId: f.id,
    geometry: { type: 'Point', coordinates: [lng, lat] }, icon: { key: 'zm:infantry', color: f.color }, visibility: { mode: 'admin' }, ...extra } })).item;
  const cmd = async (title, f, lng, lat, level) => { const it = await mk(title, f, lng, lat); await op('item:update', { id: it.id, patch: { command: { level } } }); return it; };
  const kol = await cmd(gizli, fa, 34.2, 31.0, 'corps');
  const a = [];
  for (let i = 0; i < 6; i++) a.push(await mk(`K4-A${i + 1}`, fa, 34.25 + (i % 3) * 0.05, 30.95 + Math.floor(i / 3) * 0.06, { forces: [{ typeId: T('infantry'), count: 300 }, { typeId: T('tank'), count: 12 }] }));
  await op('command:assign', { ids: a.map((x) => x.id), commandId: kol.id });
  const tumen = await cmd('Hedef Tümeni K4', fb, 34.6, 31.0, 'division');
  const b = [];
  for (let i = 0; i < 5; i++) b.push(await mk(`K4-B${i + 1}`, fb, 34.5 + (i % 3) * 0.05, 30.93 + Math.floor(i / 3) * 0.07, { forces: [{ typeId: T('militia'), count: 400 }] }));
  await op('command:assign', { ids: b.map((x) => x.id), commandId: tumen.id });
  const { getMap } = await import('/js/map.js');
  getMap().setView([31.0, 34.42], 10, { animate: false });
  return { a: a.map((x) => x.id), b: b.map((x) => x.id) };
}"""

# Isaretin ekran noktasi: harita etiketinin hemen ustu (Leaflet isaret capasi)
NOKTA_JS = """(baslik) => {
  const n = [...document.querySelectorAll('.leaflet-marker-icon.zm-item-title')].find((x) => x.textContent.trim() === baslik);
  if (!n) return null;
  const r = n.getBoundingClientRect();
  return [r.left + r.width / 2, r.top - 14];
}"""


def nokta(sayfa, baslik):
    return ortak.bekle(sayfa, lambda: sayfa.evaluate(NOKTA_JS, baslik), ne=f'{baslik} ikonu')


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    _, delege, dk = o.baglam('delege')
    o.giris(delege, 'karsi_komite')
    for x in masa.locator('#toast-root .toast-x').all():
        x.click()
    masa.evaluate(KUR_JS, GIZLI)

    # iki birlik: tik ve Shift+tik
    p1 = nokta(masa, 'K4-A1')
    masa.mouse.click(*p1)
    masa.keyboard.down('Shift')
    masa.mouse.click(*nokta(masa, 'K4-A2'))
    masa.keyboard.up('Shift')
    ortak.bekle(masa, lambda: masa.evaluate('zorbyStore.selectedItemIds().length') == 2, ne='iki birlik seçili')

    # fare dusman ikonundayken F: pencere hemen (6.5)
    hedef = nokta(masa, 'K4-B1')
    masa.mouse.move(*hedef)
    t0 = time.perf_counter()
    masa.keyboard.press('f')
    masa.locator(PENCERE).wait_for(timeout=5000)
    o.olc('f_pencere', (time.perf_counter() - t0) * 1000, hedef=2000)
    p = masa.locator(PENCERE)
    if not p.locator('[data-key="size:small"]').is_checked():
        raise SenaryoHatasi('boy Küçük gelmedi / the size did not default to Small')
    sayac = p.locator('.bat-col-count')
    if not sayac.nth(1).inner_text().startswith('1 /'):
        raise SenaryoHatasi(f'B yanı kendiliğinden genişledi / side B widened on its own: {sayac.nth(1).inner_text()}')

    # cephe savasi: iki komutanligin butun birlikleri
    t1 = time.perf_counter()
    p.locator('[data-key="size:front"]').check()
    ortak.bekle(masa, lambda: sayac.nth(0).inner_text().startswith('6 /') and sayac.nth(1).inner_text().startswith('5 /'), ne='cephe 6 x 5')
    o.olc('cephe_secimi', (time.perf_counter() - t1) * 1000, hedef=1500)
    t2 = time.perf_counter()
    p.locator('.modal-foot .btn.primary').click()
    rapor = masa.locator(RAPOR)
    rapor.wait_for(timeout=15000)
    o.olc('cephe_raporu', (time.perf_counter() - t2) * 1000, hedef=15000)
    if rapor.locator('details.rep-group').count() < 2:
        raise SenaryoHatasi('rapor komutanlık gruplu değil / the report is not grouped by command')
    baslik = rapor.locator('.rep-summary-title').inner_text()
    if '6 x 5' not in baslik:
        raise SenaryoHatasi(f'cephe başlığı / front title: {baslik}')
    rapor.locator('.modal-foot .btn').first.click()

    r = denetim.gizli_tara(dk, delege, (GIZLI, '"front"', 'fronts'))
    if not denetim.gizli_yok_mu(r):
        raise SenaryoHatasi(f'gizli komutanlık delegeye ulaştı / the hidden command reached the delegate: {r}')


SENARYO = dict(ad='s29', baslik=('Cephe savaşı', 'Front battle'), kos=kos)
