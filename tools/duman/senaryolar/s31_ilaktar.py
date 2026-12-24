# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s31: il aktarma (docs/SPEC-v29.md 3, 4, 5.6-5.11).
# Yeni tabanli (settings.borderBase 'il') demo komitesinde:
#  - ulke panelinin "⋯" menusunden "Il aktar…": yer adiyla arama ("Antakya" Hatay ilini bulur), alici listesinde Suriye "Sinir
#    komsusu" olarak once; 1366x768'de birinci kat kaydirmasiz; birincil dugme sonucu soyler; Ver tek country:batch: Hatay ilinin
#    sahibi Suriye (taslak), Turkiye ve Suriye sinirlari taslakta; bildirimdeki "Geri al" tek adimda hepsini geri alir
#  - haritadan: sag tikta "Bu ili ver: Hatay…" pencereyi Hatay secili acar; "Haritadan sec" ile Kilis haritada tiklanip eklenir,
#    Esc secim kipini bitirir (pencere acik kalir); iki il Suriye'ye verilir
#  - delege (Kabine A) yayina kadar ne yeni sahibi ne taslagi gorur (durum ve soket cerceveleri); "Herkese yayinla" sonrasi Hatay'in
#    paneli Suriye yazar; delegede il aktarma girisi (panel dugmesi, sag tik satiri) yoktur
#  - telefonda (375x812) pencere yana tasmaz, dugmeler 44 px; alici satirlarinda ad ayni hizadan baslar (v29 duzeltme 2 K3)
#  - il panelinin eylem satiri (Ulkeyi sec, Haritada goster, Baska ulkeye ver…, Degisiklikleri sifirla) panelden tasmaz:
#    masada TR ve EN 1366x768, telefonda 375x812 (v29 duzeltme 2 K1)
#  - alici kendiliginden listenin ilk satiri (sinir komsusu), secili satir listede gorunur; il secili degilken alici yok ve
#    birincil dugme kapali, nedenli; masanin elle sectigi alici il eklenince korunur. Uc yol: il paneli, ulke paneli + arama,
#    Haritadan sec (v29 duzeltme 3, dogrulama K1)
# Demo komitesi yeni tabanda dogar (tools/seed_demo.mjs, SPEC-v29 2.2); masa ve delege yalniz countries-il (kisa hali, pack.json) ister (iki
# dosya ayni anda yuklenmez). Birlesimden once burada duran 50m -> il yonlendirmesi kaldirildi; istemci dosyayi kendisi secer.
import ortak
from ortak import SenaryoHatasi
from secici import S, sec

HATAY = 'TUR-2289'
KILIS = 'TUR-4841'
MARDIN = 'TUR-3041'
SANLIURFA = 'TUR-3017'
ANTAKYA = (36.2, 36.16)  # enlem, boylam
KILIS_NOKTA = (36.72, 37.12)

DURUM_JS = """(kod) => { const r = window.zorbyStore.raw; const h = r.countries[kod] || null;
  const g = (c) => { const o = r.countries[c]; return !!(o && (o.geometry || (o.pending && o.pending.geometry))); };
  return { var: !!h, owner: h ? h.owner || null : null, pending: h && h.pending ? h.pending.owner || null : null, tur: g('TUR'), syr: g('SYR'),
    base: (r.session.settings || {}).borderBase || null }; }"""
PIKSEL_JS = """async ([lat, lng]) => { const { getMap } = await import('/js/map.js'); const m = getMap();
  const p = m.latLngToContainerPoint([lat, lng]); const r = m.getContainer().getBoundingClientRect(); return [r.left + p.x, r.top + p.y]; }"""
GORUNUM_JS = """async ([lat, lng, z]) => { const { getMap } = await import('/js/map.js'); getMap().setView([lat, lng], z, { animate: false }); }"""
# noktayi haritanin verilen ekran konumuna kaydirir (pencerenin solunda tiklanabilsin)
KAYDIR_JS = """async ([lat, lng, x, y]) => { const { getMap } = await import('/js/map.js'); const m = getMap();
  const p = m.latLngToContainerPoint([lat, lng]); const r = m.getContainer().getBoundingClientRect();
  m.panBy([p.x - (x - r.left), p.y - (y - r.top)], { animate: false }); }"""
TABAN_JS = "() => import('/js/countries-core.js').then((m) => m.loadedBorderBase())"
IL_YUKLU_JS = "(kod) => import('/js/countries-core.js').then((m) => !!m.provinceFeature(kod))"
SIGAR_JS = """() => { const m = document.querySelector('#modal-root .modal.zm-pt-modal'); const b = m.querySelector('.modal-body');
  return { tasma: b.scrollHeight - b.clientHeight, belge: document.documentElement.scrollWidth - window.innerWidth,
    sol: Math.round(m.getBoundingClientRect().left) }; }"""
TELEFON_JS = """() => { const m = document.querySelector('#modal-root .modal.zm-pt-modal'); const b = m.querySelector('.modal-body');
  const kucuk = [...m.querySelectorAll('.btn, .icon-btn, .zm-pt-row, .zm-pt-opt, .input')].filter((x) => x.getClientRects().length
    && x.getBoundingClientRect().height < 43.5).map((x) => `${x.className} ${Math.round(x.getBoundingClientRect().height)}`);
  return { belge: document.documentElement.scrollWidth - window.innerWidth, govde: b.scrollWidth - b.clientWidth, kucuk }; }"""
# il panelinin eylem satiri: dugme sayisi, satirin ve kaydirilabilir kapsayicinin yatay tasmasi, kapsayicinin disina cikan dugmeler
SATIR_JS = """() => { const b = document.querySelector('#inspector .insp-pt-give'); if (!b || !b.getClientRects().length) return null;
  const row = b.parentElement; let sc = row.parentElement;
  while (sc && sc !== document.body) { if (/(auto|scroll|hidden)/.test(getComputedStyle(sc).overflowX)) break; sc = sc.parentElement; }
  const v = sc.getBoundingClientRect();
  const disari = [...row.children].filter((x) => x.getClientRects().length).filter((x) => { const q = x.getBoundingClientRect();
    return q.right > v.right + 0.5 || q.left < v.left - 0.5; }).map((x) => x.textContent.trim());
  return { dugme: row.children.length, satir: row.scrollWidth - row.clientWidth, kaydirma: sc.scrollWidth - sc.clientWidth, disari }; }"""
# alici satirlari: adin sol kenari ve etiketin radyo sutununda olup olmadigi (dar ekranda grid iki sutun)
ALICI_JS = """() => [...document.querySelectorAll('#modal-root .zm-pt-opt')].filter((x) => x.getClientRects().length).slice(0, 8).map((x) => {
  const i = x.querySelector('input').getBoundingClientRect(); const n = x.querySelector('.zm-pt-optname').getBoundingClientRect();
  const t = x.querySelector('.zm-pt-tag'); const tr = t ? t.getBoundingClientRect() : null;
  return { ad: Math.round(n.left - x.getBoundingClientRect().left), etiketRadyoAltinda: !!tr && tr.left < i.right - 0.5 }; })"""


# alici listesi: ilk satir, secili satir, secili satir listenin kutusunda gorunur mu; birincil dugme ve ozet
ALICI_SECIM_JS = """() => { const m = document.querySelector('#modal-root .modal.zm-pt-modal'); if (!m) return null;
  const opts = [...m.querySelectorAll('.zm-pt-opt')]; const c = opts.find((o) => o.querySelector('input').checked);
  const kutu = m.querySelector('.zm-pt-recv').getBoundingClientRect(); const r = c ? c.getBoundingClientRect() : null;
  const b = m.querySelector('.modal-foot .btn.primary');
  const ulke = opts.filter((o) => o.dataset.key !== 'new'); // ilk satir "Yeni bir ülke kur" (SPEC-v46 3.5); hazir secim ilk ulkedir
  return { ilk: ulke.length ? ulke[0].dataset.key : null, ilkEtiket: ulke.length ? ulke[0].innerText : '', secili: c ? c.dataset.key : null,
    gorunur: !!r && r.height > 0 && r.top >= kutu.top - 0.5 && r.bottom <= kutu.bottom + 0.5,
    kapali: !!b && b.disabled, neden: b ? b.title : '', ozet: m.querySelector('.zm-pt-summary').innerText,
    dugme: b ? b.innerText.trim() : '' }; }"""


def alici_ilk_secili(sayfa, ne):
    def bak():
        d = sayfa.evaluate(ALICI_SECIM_JS)
        return d if d and d['secili'] and d['secili'] == d['ilk'] and d['gorunur'] and 'Sınır komşusu' in d['ilkEtiket'] else None
    try:
        return ortak.bekle(sayfa, bak, ms=15000, ne=ne)
    except SenaryoHatasi as e:
        raise SenaryoHatasi(f'{e} {sayfa.evaluate(ALICI_SECIM_JS)}') from e


def vazgec(p):
    p.locator('.modal-foot .btn').first.click()
    p.wait_for(state='detached')


def alici_varsayilan(masa):
    # (a) il paneli "Baska ulkeye ver…": il secili acilir, alici ilk satir
    masa.evaluate(f"() => window.zorbyStore.select({{ kind: 'country', id: '{HATAY}' }})")
    masa.locator(S['ins_il_ver']).click()
    p = pencere_bekle(masa)
    alici_ilk_secili(masa, 'K1 il paneli: alıcı ilk satır / province panel: first receiver')
    vazgec(p)
    # (b) ulke paneli + arama: il secilmeden alici yok, dugme kapali ve nedenli; il secilince ilk satir; elle secim korunur
    masa.evaluate("() => window.zorbyStore.select({ kind: 'country', id: 'TUR' })")
    masa.locator(S['ins_diger']).click()
    masa.locator(S['acilir_satir'], has_text='İl aktar…').click()
    p = pencere_bekle(masa)
    d = ortak.bekle(masa, lambda: (lambda x: x if x and 'Önce en az bir il seçin' in x['ozet'] else None)(masa.evaluate(ALICI_SECIM_JS)),
                    ms=15000, ne='K1 il seçilmeden neden / reason before a province')
    if d['secili'] or not d['kapali'] or 'il seçin' not in d['neden']:
        raise SenaryoHatasi(f'K1 il seçilmeden alıcı seçili ya da düğme açık / receiver chosen or button enabled: {d}')
    p.locator(S['il_ara']).fill('nusaybin')
    p.locator(sec('il_satiri', kod=MARDIN)).wait_for()
    p.locator(S['il_ara']).press('Enter')
    ortak.bekle(masa, lambda: p.locator(sec('il_satiri', kod=MARDIN) + ' input').is_checked(), ne='Mardin işaretli / Mardin checked')
    d = alici_ilk_secili(masa, 'K1 ülke paneli + arama: alıcı ilk satır / country panel + search: first receiver')
    if 'Ver: Mardin → ' not in d['dugme'] or 'Virjin' in d['dugme']:
        raise SenaryoHatasi(f'K1 birincil düğme / primary button: {d}')
    # elle secilen alici (Irak) ikinci il eklenip liste yeniden dizilince korunur
    p.locator(sec('alici_satiri', taraf='country:IRQ')).locator('input').check()
    p.locator(S['il_ara']).fill('sanliurfa')
    p.locator(sec('il_satiri', kod=SANLIURFA)).wait_for()
    p.locator(S['il_ara']).press('Enter')
    ortak.bekle(masa, lambda: (lambda x: x if x and '2 il' in x['ozet'] else None)(masa.evaluate(ALICI_SECIM_JS)), ms=15000, ne='K1 iki il / two provinces')
    d = masa.evaluate(ALICI_SECIM_JS)
    if d['secili'] != 'country:IRQ' or not d['gorunur']:
        raise SenaryoHatasi(f'K1 elle seçilen alıcı korunmadı ya da görünmüyor / manual receiver not kept or not visible: {d}')
    vazgec(p)
    # (c) Haritadan sec: ulke panelinden il secilmeden acilir, haritada Kilis'e tiklanir
    masa.evaluate("() => window.zorbyStore.select(null)")
    masa.evaluate(GORUNUM_JS, [36.5, 38.0, 8])
    masa.evaluate("() => import('/js/province-transfer-ui.js').then((m) => { m.openProvinceTransfer({ country: 'TUR' }); })")
    p = pencere_bekle(masa)
    sol = masa.evaluate(SIGAR_JS)['sol']
    masa.evaluate(KAYDIR_JS, [*KILIS_NOKTA, max(420, sol - 240), 380])
    p.locator(S['il_haritadan']).click()
    x, y = masa.evaluate(PIKSEL_JS, list(KILIS_NOKTA))
    masa.mouse.click(x, y)
    ortak.bekle(masa, lambda: p.locator(sec('il_satiri', kod=KILIS)).count() == 1 and p.locator(sec('il_satiri', kod=KILIS) + ' input').is_checked(),
                ms=15000, ne='K1 Kilis haritadan / Kilis from the map')
    masa.keyboard.press('Escape')
    alici_ilk_secili(masa, 'K1 Haritadan seç: alıcı ilk satır / pick on the map: first receiver')
    vazgec(p)
    bildirimleri_kapat(masa)


def satir_olc(sayfa, ne, en_az):
    olc = ortak.bekle(sayfa, lambda: sayfa.evaluate(SATIR_JS), ms=15000, ne=f'{ne}: il paneli / province panel')
    if olc['dugme'] < en_az or olc['satir'] > 0 or olc['kaydirma'] > 0 or olc['disari']:
        raise SenaryoHatasi(f'{ne}: il panelinin eylem satırı taşıyor / the province action row overflows: {olc}')


def esit(ad, deger, beklenen):
    if deger != beklenen:
        raise SenaryoHatasi(f'{ad}: {deger!r}, beklenen / expected {beklenen!r}')


def taban_istekleri(ctx):
    istekler = []
    ctx.on('request', lambda r: istekler.append(r.url.split('?')[0].rsplit('/', 1)[-1]) if '/data/countries-' in r.url else None)
    return istekler


def taban_dosyasi(sayfa, istekler, ne):
    ortak.bekle(sayfa, lambda: sayfa.evaluate(TABAN_JS) == 'il', ms=15000, ne=f'{ne}: il tabanı yüklendi / il base loaded')
    esit(f'{ne}: istenen ülke dosyaları / requested country files', sorted(set(istekler)), ['countries-il.pack.json'])


def bildirimleri_kapat(p):
    for x in p.locator(S['bildirim_kapat']).all():
        try:
            x.click(timeout=1000)
        except Exception:  # noqa: BLE001 bildirim kendiliginden kapandi
            pass


def durum(sayfa, kod, kosul, ne):
    return ortak.bekle(sayfa, lambda: (lambda d: d if kosul(d) else None)(sayfa.evaluate(DURUM_JS, kod)), ms=15000, ne=ne)


def pencere_bekle(sayfa):
    p = sayfa.locator(S['il_aktar_penceresi'])
    p.wait_for()
    return p


def ver(sayfa, p, etiket):
    dugme = p.locator(S['pencere_birincil'])
    ortak.bekle(sayfa, lambda: not dugme.is_disabled() and dugme.inner_text().strip() == etiket, ms=15000, ne=f'birincil düğme: {etiket}')
    dugme.click()
    p.wait_for(state='detached', timeout=20000)


def kos(o):
    # il sinirlari acik (Turkiye ve Suriye herkese); taban demo tohumundan gelir, burada yazilmaz
    o.hazirla('islemler', {'islemler': [{'kind': 'session:update', 'patch': {'settings': {
        'admin1': {'TUR': 'public', 'SYR': 'public'}}}}]})
    cm, masa, _ = o.baglam('masa', boyut=(1366, 768))
    masa_ist = taban_istekleri(cm)
    o.giris(masa, 'kriz_masasi')
    cd, dlg, kd = o.baglam('delege')
    del_ist = taban_istekleri(cd)
    o.giris(dlg, 'savunma_bakani')
    esit('taban / base', masa.evaluate(DURUM_JS, HATAY)['base'], 'il')
    esit('delege tabanı / delegate base', dlg.evaluate(DURUM_JS, HATAY)['base'], 'il')
    taban_dosyasi(masa, masa_ist, 'masa')
    taban_dosyasi(dlg, del_ist, 'delege')
    bildirimleri_kapat(masa)
    masa.evaluate(GORUNUM_JS, [36.6, 36.6, 8])
    ortak.bekle(masa, lambda: masa.evaluate(IL_YUKLU_JS, HATAY), ms=15000, ne='Türkiye illeri yüklendi / provinces loaded')

    # 1. menuden: ulke paneli "⋯" › "Il aktar…", yer adiyla arama
    masa.evaluate("() => window.zorbyStore.select({ kind: 'country', id: 'TUR' })")
    masa.locator(S['ins_diger']).click()
    masa.locator(S['acilir_satir'], has_text='İl aktar…').click()
    p = pencere_bekle(masa)
    p.locator(S['il_ara']).fill('antakya')
    satir = p.locator(sec('il_satiri', kod=HATAY))
    satir.wait_for()
    if 'Antakya' not in satir.inner_text():
        raise SenaryoHatasi(f'yer adı satırı / place row: {satir.inner_text()!r}')
    satir.locator('input').check()
    suriye = p.locator(sec('alici_satiri', taraf='country:SYR'))
    ortak.bekle(masa, lambda: [x.get_attribute('data-key') for x in p.locator('.zm-pt-opt').all()[:2]] == ['new', 'country:SYR'], ms=15000, ne='yeni ülke, sonra Suriye / new country, then Syria')
    if 'Sınır komşusu' not in suriye.inner_text():
        raise SenaryoHatasi(f'sınır komşusu / neighbour: {suriye.inner_text()!r}')
    suriye.locator('input').check()
    ortak.bekle(masa, lambda: 'Türkiye → Suriye' in p.locator(S['il_ozet']).inner_text(), ms=15000, ne='özet / summary')
    olc = masa.evaluate(SIGAR_JS)
    if olc['tasma'] > 0 or olc['belge'] > 0:
        raise SenaryoHatasi(f'1366x768 birinci kat kaydırmasız değil / first floor scrolls: {olc}')
    ver(masa, p, 'Ver: Hatay → Suriye')
    d = durum(masa, HATAY, lambda x: x['pending'] == 'SYR' and x['tur'] and x['syr'], 'Hatay Suriye taslağında / Hatay drafted to Syria')
    esit('ana sahip yayına kadar yok / no main owner before publishing', d['owner'], None)
    son = masa.evaluate("() => window.zorbyStore.raw.log.slice(-1)[0].title")
    esit('günlük / log', son, 'Hatay el değiştirdi: Türkiye → Suriye')
    # delege: taslak ve yeni sahip gelmez
    ortak.bekle(dlg, lambda: dlg.evaluate(DURUM_JS, HATAY)['var'] is False, ne='delegede Hatay kaydı yok / no record for the delegate')

    # 2. bildirimdeki Geri al: tek adim, butun parcalar
    masa.locator(S['bildirim_geri_al']).first.click()
    durum(masa, HATAY, lambda x: not x['var'] and not x['tur'] and not x['syr'], 'geri alındı / undone')
    bildirimleri_kapat(masa)

    # 2b. alicinin kendiliginden secimi, uc yol (v29 duzeltme 3, dogrulama K1)
    alici_varsayilan(masa)

    # 3. haritadan: sag tik "Bu ili ver: Hatay…", sonra Haritadan sec ile Kilis
    masa.evaluate("() => window.zorbyStore.select(null)")
    # Hatay pencerenin solunda gorunur: pencere acilista haritayi kaydirmaz (ilin gorunur oldugu yerde ucus yok)
    masa.evaluate(GORUNUM_JS, [36.5, 38.0, 8])
    x, y = masa.evaluate(PIKSEL_JS, list(ANTAKYA))
    masa.mouse.click(x, y, button='right')
    menu = masa.locator(S['sag_tik_menusu'])
    menu.wait_for()
    menu.locator('.zm-cmenu-item', has_text='Bu ili ver: Hatay…').click()
    p = pencere_bekle(masa)
    ortak.bekle(masa, lambda: p.locator(sec('il_satiri', kod=HATAY) + ' input').is_checked(), ne='Hatay seçili açıldı / opened with Hatay')
    sol = masa.evaluate(SIGAR_JS)['sol']
    masa.evaluate(KAYDIR_JS, [*KILIS_NOKTA, max(420, sol - 240), 380])
    p.locator(S['il_haritadan']).click()
    esit('Haritadan seç basılı / pressed', p.locator(S['il_haritadan']).get_attribute('aria-pressed'), 'true')
    x, y = masa.evaluate(PIKSEL_JS, list(KILIS_NOKTA))
    masa.mouse.click(x, y)
    ortak.bekle(masa, lambda: p.locator(sec('il_satiri', kod=KILIS)).count() == 1 and p.locator(sec('il_satiri', kod=KILIS) + ' input').is_checked(),
                ms=15000, ne='Kilis haritadan eklendi / Kilis added from the map')
    masa.keyboard.press('Escape')
    esit('Esc seçim kipini bitirir / Esc ends picking', p.locator(S['il_haritadan']).get_attribute('aria-pressed'), 'false')
    if not p.is_visible():
        raise SenaryoHatasi('Esc pencereyi kapattı / Esc closed the dialog')
    p.locator(sec('alici_satiri', taraf='country:SYR')).locator('input').check()
    ver(masa, p, 'Ver: 2 il → Suriye')
    durum(masa, KILIS, lambda x: x['pending'] == 'SYR', 'Kilis taslakta / Kilis drafted')
    durum(masa, HATAY, lambda x: x['pending'] == 'SYR', 'Hatay taslakta / Hatay drafted')
    onceki = [c for c in kd.cerceve if '"owner"' in c]
    if onceki:
        raise SenaryoHatasi(f'delege yayından önce sahibi aldı / the delegate got the owner before publishing: {onceki[0][:200]}')
    bildirimleri_kapat(masa)

    # 4. yayin: Hatay'in paneli "Herkese yayinla" (bagli zincir: Turkiye, Suriye, Kilis birlikte)
    masa.evaluate(f"() => window.zorbyStore.select({{ kind: 'country', id: '{HATAY}' }})")
    masa.locator(S['yayinla_seridi']).click()
    onay = masa.locator(S['pencere']).last
    onay.wait_for()
    onay.locator(S['pencere_birincil']).click()
    onay.wait_for(state='detached')
    durum(masa, HATAY, lambda x: x['owner'] == 'SYR' and not x['pending'], 'yayınlandı / published')
    # il panelinin eylem satiri (kaydi olan ilde dort dugme) TR'de tasmaz
    satir_olc(masa, 'masa TR 1366x768', 4)
    durum(dlg, HATAY, lambda x: x['owner'] == 'SYR', 'delege yeni sahibi görür / the delegate sees the new owner')
    durum(dlg, KILIS, lambda x: x['owner'] == 'SYR', 'delege Kilis / delegate Kilis')
    dlg.evaluate(f"() => window.zorbyStore.select({{ kind: 'country', id: '{HATAY}' }})")
    ortak.bekle(dlg, lambda: 'Suriye' in dlg.locator(S['denetci']).inner_text(), ms=15000, ne='delege panelinde Suriye / Syria in the panel')
    esit('delegede il aktarma düğmesi yok / no transfer button for the delegate', dlg.locator(S['ins_il_ver']).count(), 0)
    dlg.evaluate("() => window.zorbyStore.select(null)")
    dlg.evaluate(GORUNUM_JS, [36.5, 36.6, 8])
    x, y = dlg.evaluate(PIKSEL_JS, list(ANTAKYA))
    dlg.mouse.click(x, y, button='right')
    dmenu = dlg.locator(S['sag_tik_menusu'])
    dmenu.wait_for()
    satirlar = dmenu.locator('.zm-cmenu-item').all_inner_texts()
    if any('il' in s.lower() and ('ver' in s.lower() or 'aktar' in s.lower()) for s in satirlar):
        raise SenaryoHatasi(f'delege sağ tıkında il aktarma / province transfer in the delegate menu: {satirlar}')
    dlg.keyboard.press('Escape')

    # 4b. EN masa: ayni satir tasmaz ("Give to another country…" ve "Reset changes" panelin icinde)
    ce, masa_en, _ = o.baglam('masa-en', dil='en', boyut=(1366, 768))
    o.giris(masa_en, 'kriz_masasi')
    ortak.bekle(masa_en, lambda: masa_en.evaluate(TABAN_JS) == 'il', ms=15000, ne='EN: il tabanı / il base')
    bildirimleri_kapat(masa_en)
    masa_en.evaluate(f"() => window.zorbyStore.select({{ kind: 'country', id: '{HATAY}' }})")
    satir_olc(masa_en, 'masa EN 1366x768', 4)
    ce.close()

    # 5. telefon: pencere yana tasmaz, dugmeler 44 px
    ct, tel, _ = o.baglam('telefon', kip='telefon', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    ortak.bekle(tel, lambda: tel.evaluate(TABAN_JS) == 'il', ms=15000, ne='telefon: il tabanı / phone: il base')
    bildirimleri_kapat(tel)
    tel.evaluate("() => import('/js/province-transfer-ui.js').then((m) => { m.openProvinceTransfer({ country: 'SYR' }); })")
    tp = pencere_bekle(tel)
    tp.locator(S['il_ara']).fill('hatay')
    tp.locator(sec('il_satiri', kod=HATAY)).wait_for()
    olc = tel.evaluate(TELEFON_JS)
    if olc['belge'] > 0 or olc['govde'] > 0 or olc['kucuk']:
        raise SenaryoHatasi(f'telefonda taşma ya da küçük hedef / overflow or small target on the phone: {olc}')
    tp.locator(sec('il_satiri', kod=HATAY) + ' input').check()
    ortak.bekle(tel, lambda: len(tel.evaluate(ALICI_JS)) >= 2 and 'Sınır komşusu' in tp.locator('.zm-pt-recv').inner_text(), ms=15000,
                ne='telefon: alıcı listesi / phone: receivers')
    alici = tel.evaluate(ALICI_JS)
    if len({a['ad'] for a in alici}) != 1 or any(a['etiketRadyoAltinda'] for a in alici):
        raise SenaryoHatasi(f'telefonda alıcı satırları hizasız / receiver rows misaligned on the phone: {alici}')
    tp.locator('.modal-foot .btn').first.click()
    tp.wait_for(state='detached')
    # telefonda il paneli: eylem satiri tasmaz
    tel.evaluate(f"() => window.zorbyStore.select({{ kind: 'country', id: '{HATAY}' }})")
    satir_olc(tel, 'telefon TR 375x812', 4)


SENARYO = dict(ad='s31', baslik=('İl aktarma', 'Province transfer'), kos=kos)
