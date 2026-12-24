# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s39: ulke kurulumu, para birimi, kur tahtasi,
# dovizli borc ve bagli ekonomi (SPEC-v39 4.8, 6, 7, 10, 15; ana oturum kararlari K-A, K-B). Uc baglam: masa, Turkiye delegasyonu ve
# 375 px telefonda Kriz Masasi. Butun kurlar ve tutarlar komitenin kurgusudur. Olcut:
#  - kurulum arayuzden: sahip ulkenin parasi (TRY) kendiliginden onerilir, "Orta gelirli" x "Orta", "Bitti"; yazi kutusu yoktur; kart
#    bagli ekonomisi acik dogar, kur ayni islemde tohumlanir (K-A)
#  - yan paneldeki para cipinden kur tahtasina gidilir; "Kuru belirle" ile senaryo kuru 40 olur (sessiz ayar: sok payi yok, K-B)
#  - "Borç al" penceresi arayuzden: cipler (USD, hazir tutar, faiz, vade, alacakli) ve kalemle tam 100.000 USD, %6 (kullanicinin ornegi;
#    yazi kutusu yalniz kaleme basinca acilir); kasaya tutar x 40 = 4.000.000 girer
#  - "-%20" kur soku cipi: kur 50; borc panosunda 4 Mn -> 5 Mn lira ve aylik faiz 20.000 -> 25.000 lira ekrandan okunur; "Neden?"de (enflasyon) kur satiri okunur (bagin
#    kimligi ve payi motorun tablosundan bulunur, burada yazili degildir); "Neyden etkilenir" adi o degerin sayfasina gecer
#  - "Tüm veriler" telefonda: ekonomi karosunda acik yazi kutusu yok, kalem acar, Esc kapatir; tasma yok, hedefler 44 px
#  - oyun tarihi dugmesiyle +1 ay: kasa ve defter (src.fxi, ekrandaki "dış faiz") degisir; Ctrl+Z tarihi, kasayi ve defteri birlikte
#    geri getirir; ikinci Ctrl+Z soku da geri alir
#  - delegasyon ulke durumunu ve tahtayi salt okunur gorur: kaldirac, kalem, adimlayici, belirle, sok ve cift ayari yok
#  - 375 px: kurulum, Durum, borc panosu, borc penceresi, Neden? ve kur tahtasi yatay tasmaz; dokunma hedefleri en az 44 px
import ortak
from ortak import SenaryoHatasi
from secici import S

SIFRE = 'Duman-39-Deneme'
ULKE = 'TUR'
TEL_ULKE = 'BWA'
BOLUM_AC = '[data-part="fold.{}"]:not([open]) > summary'  # v41: kaldiraclar, borc ve baglar kapali bolumde gelir
ALAN = '[data-field="{}"]'
PENCERE = '#modal-root .modal.gov-modal'
BORC_PENCERE = '#modal-root .modal.gov-loan-modal'
NEDEN = '#modal-root .modal.gov-why-modal'
TAHTA = '#panel-updates .fx-board'
GOV_JS = "(id) => { const g = window.zorbyStore.raw.govs && window.zorbyStore.raw.govs[id]; return g ? JSON.parse(JSON.stringify(g)) : null; }"
FX_JS = "() => { const s = window.zorbyStore.raw.session && window.zorbyStore.raw.session.settings; return s && s.fx ? JSON.parse(JSON.stringify(s.fx)) : null; }"
TARIH_JS = "() => (window.zorbyStore.raw.session && window.zorbyStore.raw.session.settings && window.zorbyStore.raw.session.settings.gameDate) || null"
SEC_JS = "(id) => window.zorbyStore.select({ kind: 'country', id })"
# Gosterimdeki hesap (istemci ayni saf modulu kullanir) ve ekrandaki yazim: son kalemin yerel karsiligi ve aylik faizi (ilk kalem kurulumun
# dolar borcudur, SPEC-v42 2.5)
HESAP_JS = """async (id) => { const m = await import('/shared/econ-link.js'); const G = await import('/js/gov-model.js');
  const s = window.zorbyStore.raw; const g = s.govs && s.govs[id]; if (!g || !g.loans || !g.loans.length) return null;
  const st = s.session.settings; const v = m.econView(g, { fx: st.fx, gameDate: st.gameDate, state: s }); const u = G.currencyUnit(g.currency, st.fx);
  const bag = m.LINKS.find((l) => l.from.includes('fx') && l.to.includes('econ.inflation')).id;
  const satir = ((v.why['econ.inflation'] || {}).links || []).find((l) => l.id === bag);
  const son = v.loans[v.loans.length - 1];
  return { borc: son.local, faiz: son.monthly, yazi: G.moneyText(son.local, u), enf: v.card.econ.inflation, bag, pay: satir ? satir.v : 0 }; }"""
# Dokunma hedefleri ve tasma: kap icindeki gorunur dugme, cip, secim ve yazi kutulari. Doner: { tasan: [...], kucuk: [...] }
TELEFON_JS = """(sec) => { const kap = [...document.querySelectorAll(sec)].pop(); if (!kap) return { yok: true, tasan: [], kucuk: [] };
  const w = window.innerWidth; const tasan = []; const kucuk = []; const ad = (n) => (n.dataset && n.dataset.field) || n.className || n.tagName;
  const gorunur = (n) => { if (n.checkVisibility && !n.checkVisibility()) return false; const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(n).visibility !== 'hidden'; };
  for (const n of [kap, ...kap.querySelectorAll('*')]) { if (!gorunur(n)) continue; const r = n.getBoundingClientRect();
    if (r.right > w + 1 || r.left < -1) tasan.push(ad(n) + ' ' + Math.round(r.left) + '-' + Math.round(r.right)); }
  // bolme cubugunun tutamaci dar cizilir, dokunma alani ::before ile 44 px'tir (gov.css)
  for (const n of kap.querySelectorAll('button:not(.gov-split-knob), summary, select, input:not([type=hidden])')) { if (!gorunur(n)) continue; const r = n.getBoundingClientRect();
    if (r.height < 43.5 || r.width < 43.5) kucuk.push(ad(n) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); }
  for (const n of kap.querySelectorAll('button, .gov-loan-val, .gov-unit, .fx-rate')) { if (!gorunur(n)) continue;
    if (n.scrollWidth > n.clientWidth + 2 && getComputedStyle(n).overflowX !== 'visible') tasan.push('kesik ' + ad(n)); }
  return { tasan: [...new Set(tasan)].slice(0, 12), kucuk: [...new Set(kucuk)].slice(0, 20) }; }"""


def kur(o):
    t1 = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Türkiye Heyeti 39', 'color': '#2563eb', 'account': {'username': 'turkiye39', 'password': SIFRE}, 'faction': {}},
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-03-01'}}},
    ]})[0]
    return t1['profile']['id']


def kart(sayfa, ulke=ULKE):
    return sayfa.evaluate(GOV_JS, ulke)


def kurlar(sayfa, kod='TRY'):
    return ((sayfa.evaluate(FX_JS) or {}).get('rates') or {}).get(kod) or {}


def yakin(a, b):
    return isinstance(a, (int, float)) and isinstance(b, (int, float)) and abs(a - b) <= max(1e-6 * abs(b), 0.01)


def kasa(sayfa, ulke=ULKE):
    return ((kart(sayfa, ulke) or {}).get('econ') or {}).get('budget')


def duz(metin):
    return (metin or '').replace('\u00a0', ' ').replace('\u202f', ' ')


def kutusuz(sayfa, kap, ne):
    """Kullanici istegi: hicbir sey yazmak gerekmez. Kap icinde gorunur yazi kutusu olmamali."""
    n = sayfa.locator(kap + ' input:visible, ' + kap + ' textarea:visible').count()
    if n:
        raise SenaryoHatasi(ortak.iki(f'{ne}: {n} yazı kutusu var', f'{ne}: {n} text boxes'))


def telefon_denetimi(sayfa, kap, ne):
    r = sayfa.evaluate(TELEFON_JS, kap)
    if r.get('yok'):
        raise SenaryoHatasi(ortak.iki(f'{ne}: ekran yok', f'{ne}: screen missing'))
    tasma = sayfa.evaluate('() => document.documentElement.scrollWidth - window.innerWidth')
    if r['tasan'] or tasma > 0:
        raise SenaryoHatasi(ortak.iki(f'{ne}: 375 px yatay taşma {tasma} {r["tasan"]}', f'{ne}: overflow at 375 px'))
    if r['kucuk']:
        raise SenaryoHatasi(ortak.iki(f'{ne}: 44 px altı dokunma hedefi {r["kucuk"]}', f'{ne}: touch targets under 44 px'))


def borc_al(sayfa, tikla):
    """"Yeni borç al" penceresi: cipler, sonra kalemle tam 100.000 ve %6. Doner: pencerenin onizleme metni."""
    bp = sayfa.locator(BORC_PENCERE)
    bp.wait_for()
    kutusuz(sayfa, BORC_PENCERE, 'borç penceresi')
    for alan in ('gov.loan.cur.USD', 'gov.loan.amount.0', 'gov.loan.rate.1', 'gov.loan.due.10', 'gov.loan.from.0'):
        tikla(bp.locator(ALAN.format(alan)))
        ortak.bekle(sayfa, lambda a=alan: bp.locator(ALAN.format(a)).get_attribute('aria-pressed') == 'true', ne=f'{alan} seçildi / chosen')
    for ad, yazi, beklenen in (('amount', '100.000', '100'), ('rate', '6', '%6')):
        tikla(bp.locator(ALAN.format(f'gov.loan.{ad}.edit')))
        kutu = bp.locator(ALAN.format(f'gov.loan.{ad}.exact'))
        kutu.fill(yazi)
        if ad == 'amount':
            telefon_mu = sayfa.evaluate('() => window.innerWidth <= 720')
            if telefon_mu:
                telefon_denetimi(sayfa, BORC_PENCERE, 'telefonda açık tutar kutusu')
        kutu.press('Enter')
        kutu.wait_for(state='detached')
        ortak.bekle(sayfa, lambda a=ad, b=beklenen: b in duz(bp.locator(ALAN.format(f'gov.loan.{a}')).text_content()), ne=f'{ad} {yazi} yazıldı / written')
    kutusuz(sayfa, BORC_PENCERE, 'borç penceresi')
    return duz(bp.locator('.gov-loan-preview').inner_text())


def kos(o):
    o.ek_sifreler.append(SIFRE)
    heyet = kur(o)
    _, masa, _ = o.baglam('masa', boyut=(1366, 768))
    o.giris(masa, 'kriz_masasi')

    # 1. kurulum arayuzden: para onerisi, ulke tipi, buyukluk, Bitti
    masa.evaluate(SEC_JS, ULKE)
    masa.locator('#inspector ' + ALAN.format('gov.create')).click()
    pen = masa.locator(PENCERE)
    pen.wait_for()
    ortak.bekle(masa, lambda: '(TRY)' in (pen.locator('.gov-setup-cur-text').text_content() or ''), ne='sahip ülkenin parası önerildi / the owner currency is suggested')
    kutusuz(masa, PENCERE, 'kurulum')
    # para birimi listesi: acilir, aranir, secmeden kapanir (ekrana dusen "null" gibi metinleri ortak.METIN_KACAGI_JS yakalar)
    pen.locator(ALAN.format('gov.setup.cur')).click()
    sec = masa.locator('dialog.gov-cur-modal, .gov-cur-modal').last
    ortak.bekle(masa, lambda: sec.locator('.gov-cur-group').count() > 3, ne='para birimi listesi açıldı / the currency list opened')
    o.ekran(masa, '00-para-listesi')
    sec.locator('input').first.fill('dolar')
    ortak.bekle(masa, lambda: 'USD' in (sec.locator('.gov-cur-list').text_content() or '') and sec.locator('.gov-cur-group').count() == 0, ne='arama süzdü / the search filtered the list')
    sec.get_by_role('button', name='Kapat').last.click()
    sec.wait_for(state='detached')
    pen.locator(ALAN.format('gov.profile.middle')).click()
    pen.locator(ALAN.format('gov.setup.size.m')).click()
    o.ekran(masa, '01-kurulum')
    if kart(masa) is not None:
        raise SenaryoHatasi('seçimler "Bitti"den önce karta yazıldı / the choices were written before "Done"')
    pen.locator(ALAN.format('gov.setup.done')).click()
    ortak.bekle(masa, lambda: (kart(masa) or {}).get('currency') == 'TRY', ne='kart doğdu / the sheet was created')
    if [x.get('cur') for x in kart(masa).get('loans') or []] != ['USD']:
        raise SenaryoHatasi('orta gelirli ülke dolar borcuyla doğmadı / the middle-income country started without a dollar debt')
    if not (kart(masa) or {}).get('model'):
        raise SenaryoHatasi('bağlı ekonomi kapalı doğdu / the linked economy started off')
    ortak.bekle(masa, lambda: isinstance(kurlar(masa).get('perUsd'), (int, float)), ne='TRY kuru tohumlandı / the TRY rate was seeded')
    pen.locator('[data-stat="budget"]').wait_for()
    kutusuz(masa, PENCERE, 'Durum')
    o.ekran(masa, '02-durum')
    karo = pen.locator('.gov-tile').nth(1)
    karo.locator('> summary').click()
    karo.evaluate('(n) => n.scrollIntoView({ block: "center" })')
    o.ekran(masa, '02a-durum-karo')
    # "Tüm veriler" masaustunde: hicbir sekmede acik sayi kutusu yok
    for i, sekme in enumerate(('econ', 'welfare')):
        pen.locator(ALAN.format(f'gov.tab.{sekme}')).first.click()
        ortak.bekle(masa, lambda a=sekme: pen.locator(f'[data-field^="gov.val.{a}."], [data-field^="gov.{a}."]').count() > 0, ne=f'{sekme} sekmesi / tab')
        if pen.locator('input[inputmode="decimal"]:visible').count():
            raise SenaryoHatasi(f'Tüm veriler {sekme}: açık sayı kutusu / an open number box')
        o.ekran(masa, f'02{"bc"[i]}-tum-veriler-{sekme}')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')

    # 2. yan paneldeki para cipinden kur tahtasi; "Kuru belirle" ile 40 (sessiz ayar)
    masa.evaluate(SEC_JS, ULKE)
    cip = masa.locator('#inspector ' + ALAN.format('fx.chip.TRY'))
    cip.wait_for()
    cip.click()
    masa.locator('#inspector ' + ALAN.format('fx.chip.TRY.board')).click()
    tahta = masa.locator(TAHTA)
    tahta.wait_for()
    satir = tahta.locator(ALAN.format('fx.row.TRY'))
    satir.wait_for()
    ortak.bekle(masa, lambda: satir.get_attribute('aria-expanded') == 'true', ne='TRY satırı açık / the TRY row is open')
    tahta.locator(ALAN.format('fx.rate.TRY.exact')).click()
    tahta.locator(ALAN.format('fx.rate.TRY.input')).fill('40')
    tahta.locator(ALAN.format('fx.rate.TRY.ok')).click()
    ortak.bekle(masa, lambda: kurlar(masa).get('perUsd') == 40, ne='kur 40 / the rate is 40')
    if kurlar(masa).get('ref', 40) != 40:
        raise SenaryoHatasi(f'kuru belirlemek şok sayıldı (K-B) / setting the rate counted as a shock: {kurlar(masa)}')
    o.ekran(masa, '03-kur-tahtasi')

    # 3. "Borç al" penceresi arayuzden
    masa.evaluate(SEC_JS, ULKE)
    masa.locator('#inspector ' + ALAN.format('gov.open')).click()
    pen.wait_for()
    once = kasa(masa)
    pen.locator(BOLUM_AC.format('debt')).click()
    pen.locator(ALAN.format('gov.loans.take')).click()
    metin = borc_al(masa, lambda n: n.click())
    if '1 USD = 40 TRY' not in metin:
        raise SenaryoHatasi(f'önizleme kuru yazmıyor / the preview lacks the rate: {metin}')
    o.ekran(masa, '04-borc-al')
    masa.locator(BORC_PENCERE + ' ' + ALAN.format('gov.loan.ok')).click()
    ortak.bekle(masa, lambda: len((kart(masa) or {}).get('loans') or []) == 2, ne='borç kalemi / the debt item')
    kalem = kart(masa)['loans'][1]
    if kalem.get('cur') != 'USD' or kalem.get('amount') != 100000 or kalem.get('rate') != 6 or kalem.get('due') != '2036-03-01' or kalem.get('from') != 'IMF':
        raise SenaryoHatasi(f'kalem seçimlerle aynı değil / the item differs from the choices: {kalem}')
    if not yakin(kasa(masa) - once, kalem['amount'] * 40):
        raise SenaryoHatasi(f'kasaya tutar x 40 girmedi / the amount did not reach the treasury at 40: {once} -> {kasa(masa)}')

    # 4. borc panosu: yerel karsilik; kaldirac seridinden "-%20" kur soku; ekrandaki karsilik degisir
    yerel = pen.locator(f'[data-loan="{kalem["k"]}"] .gov-loan-local')
    aylik = pen.locator(f'[data-loan="{kalem["k"]}"] .gov-loan-int')

    def ekranda(tutar, faiz, ne):
        # kullanicinin ornegi, ekrandan okunur (hesaptan degil)
        ortak.bekle(masa, lambda: tutar in duz(yerel.text_content() or '') and faiz in duz(aylik.text_content() or ''), ne=f'{ne}: {tutar}, aylık faiz / monthly interest {faiz}')

    def panoda(h):
        return duz(h['yazi']) in duz(yerel.text_content() or '')
    h40 = masa.evaluate(HESAP_JS, ULKE)
    if not yakin(h40['borc'], kalem['amount'] * 40) or not yakin(h40['faiz'], kalem['amount'] * 40 * 0.06 / 12):
        raise SenaryoHatasi(f'kur 40 ile yerel borç ya da faiz yanlış / local debt or interest wrong at 40: {h40}')
    ortak.bekle(masa, lambda: panoda(h40), ne='borç panosunda yerel karşılık / the local value on the debt board')
    ekranda('₺4 Mn', '₺20.000', 'kur 40 / rate 40')
    pen.locator('.gov-debt').scroll_into_view_if_needed()
    o.ekran(masa, '05-borc-panosu')
    pen.locator(BOLUM_AC.format('levers')).click()
    pen.locator(ALAN.format('gov.lever.fx.-20')).click()
    ortak.bekle(masa, lambda: kurlar(masa).get('perUsd') == 50, ne='şoktan sonra kur 50 / the rate is 50 after the shock')
    h50 = masa.evaluate(HESAP_JS, ULKE)
    if not yakin(h50['borc'], h40['borc'] * 1.25) or not yakin(h50['faiz'], h40['faiz'] * 1.25):
        raise SenaryoHatasi(f'şoktan sonra yerel borç ve faiz %25 artmadı / local debt and interest did not grow 25%: {h40} -> {h50}')
    ortak.bekle(masa, lambda: panoda(h50), ne='panoda yeni yerel karşılık / the new local value on the board')
    ekranda('₺5 Mn', '₺25.000', 'kur 50 / rate 50')
    o.ekran(masa, '05b-borc-panosu-sok')
    if not h50['pay'] > 0 or not h50['enf'] > h40['enf']:
        raise SenaryoHatasi(f'kur şoku enflasyonu artırmadı / the shock did not raise inflation: {h40} -> {h50}')

    # 5. "Neden?": enflasyonun dokumunde kur satiri
    pen.locator('.gov-dials, .gov-panel').first.evaluate('(n) => n.scrollIntoView({ block: "start" })')
    pen.locator(ALAN.format('gov.why.econ.inflation')).first.click()
    nd = masa.locator(NEDEN)
    nd.wait_for()
    kur_satiri = duz(nd.locator(f'[data-line="{h50["bag"]}"]').text_content() or '')
    if '%20' not in kur_satiri or f'+{h50["pay"]:.2f}'.replace('.', ',') not in kur_satiri:
        raise SenaryoHatasi(f'Neden?de kur satırı yok / no exchange rate line in Why?: {duz(nd.text_content() or "")}')
    o.ekran(masa, '06-neden')
    # "Neyden etkilenir": ad o degerin Neden? sayfasina gecer, "Geri" doner
    nd.locator(ALAN.format('gov.why.go.econ.interestRate')).click()
    ortak.bekle(masa, lambda: 'Faiz oranı' in (nd.locator('.modal-head h3').text_content() or ''), ne='Neden? faiz oranına geçti / Why? moved to the interest rate')
    nd.locator(ALAN.format('gov.why.back')).click()
    ortak.bekle(masa, lambda: 'Enflasyon' in (nd.locator('.modal-head h3').text_content() or ''), ne='Neden? geri döndü / Why? went back')
    masa.keyboard.press('Escape')
    nd.wait_for(state='detached')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')

    # 6. +1 ay (oyun tarihi dugmesi): dis faiz kasadan duser, defterde src.fxi ve ekranda "dış faiz"
    once_kart = kart(masa)
    masa.locator('.zm-gamedate').first.click()
    masa.locator('.zm-gd-step[data-step="month"]').click()
    ortak.bekle(masa, lambda: masa.evaluate(TARIH_JS) == '2026-04-01', ne='oyun tarihi +1 ay / the game date moved one month')
    ortak.bekle(masa, lambda: any('fxi' in (r.get('src') or {}) for r in (kart(masa) or {}).get('ledger') or []), ne='defterde dış faiz / foreign interest in the ledger')
    son = [r for r in kart(masa)['ledger'] if r.get('src')][-1]
    if not son['src']['fxi'] > h50['faiz'] * 0.9 or not yakin(kasa(masa) - once_kart['econ']['budget'], son['amount']):
        raise SenaryoHatasi(f'kasa ve defter tutmuyor / the treasury and the ledger differ: {son} {once_kart["econ"]["budget"]} -> {kasa(masa)}')
    masa.keyboard.press('Escape')
    masa.evaluate(SEC_JS, ULKE)
    masa.locator('#inspector ' + ALAN.format('gov.open')).click()
    pen.wait_for()
    pen.locator(ALAN.format('gov.more')).first.click()
    pen.locator(ALAN.format('gov.ledgerOpen')).click()
    ortak.bekle(masa, lambda: 'dış faiz -' in duz(pen.locator('.gov-table').first.text_content() or ''), ne='kasa defterinde dış faiz / foreign interest in the ledger table')
    o.ekran(masa, '07-kasa-defteri')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')

    # 7. geri al: +1 ay (tarih, kasa, defter, kart birlikte), sonra kur soku; ileri al ikisini de geri getirir
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(TARIH_JS) == '2026-03-01', ne='geri al tarihi döndürdü / undo restored the date')
    ortak.bekle(masa, lambda: kart(masa) == once_kart, ne='geri al kasayı ve defteri döndürdü / undo restored the treasury and the ledger')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: kurlar(masa).get('perUsd') == 40, ne='ikinci geri al şoku aldı / the second undo removed the shock')
    for beklenen in (lambda: kurlar(masa).get('perUsd') == 50, lambda: masa.evaluate(TARIH_JS) == '2026-04-01'):
        masa.keyboard.press('Control+y')
        ortak.bekle(masa, beklenen, ne='ileri al / redo')

    # 8. delegasyon: ulke durumu ve tahta salt okunur
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:update', 'id': ULKE, 'patch': {'delegation': {'profiles': [heyet], 'groups': []}}}]})
    _, dost, _ = o.baglam('dost', kip='delege')
    o.giris_ham(dost, 'turkiye39', SIFRE)
    ortak.bekle(dost, lambda: len((kart(dost) or {}).get('loans') or []) == 2, ne='delegasyon kalemi görür / the delegation sees the item')
    if 'model' in kart(dost):
        raise SenaryoHatasi('bağlı ekonominin iç durumu delegeye gitti / the linked economy state reached the delegate')
    dost.evaluate(SEC_JS, ULKE)
    dost.locator('#inspector ' + ALAN.format('gov.open')).click()
    dp = dost.locator(PENCERE)
    dp.wait_for()
    dp.locator('[data-stat="fx"]').wait_for()
    dp.locator(BOLUM_AC.format('debt')).click()
    dp.locator('.gov-loan').last.wait_for()
    for yasak in ('.gov-levers', '.gov-model', '.gov-step', '.gov-preset', '.gov-chip', 'input', 'select', '[data-field="gov.loans.take"]', '[data-field$=".repay"]'):
        if dp.locator(yasak).count():
            raise SenaryoHatasi(f'delegenin ülke durumu düzenlenebilir / the delegate status is editable: {yasak}')
    o.ekran(dost, '08-delege-durum')
    dp.locator(ALAN.format('gov.why.econ.inflation')).first.click()
    dn = dost.locator(NEDEN)
    dn.wait_for()
    if 'değer kaybetti' not in duz(dn.locator(f'[data-line="{h50["bag"]}"]').text_content() or '') or dn.locator(ALAN.format('gov.model.rebase')).count():
        raise SenaryoHatasi('delegenin Neden? dökümü yanlış / the delegate Why? view is wrong')
    dost.keyboard.press('Escape')
    dn.wait_for(state='detached')
    dost.keyboard.press('Escape')
    dp.wait_for(state='detached')
    dost.evaluate("() => window.zorbyStore.emit('openFx', 'TRY')")
    dt = dost.locator(TAHTA)
    dt.wait_for()
    dt.locator(ALAN.format('fx.row.TRY')).wait_for()
    ortak.bekle(dost, lambda: '50' in (dt.locator(ALAN.format('fx.row.TRY')).text_content() or ''), ne='delegasyon kuru görür / the delegation sees the rate')
    for yasak in ('[data-field^="fx.shock"]', '[data-field^="fx.rate"]', '[data-field^="fx.pair"]', '[data-field="fx.add"]'):
        if dt.locator(yasak).count():
            raise SenaryoHatasi(f'delege tahtası düzenlenebilir / the delegate board is editable: {yasak}')
    o.ekran(dost, '09-delege-tahta')

    telefon(o)


def telefon(o):
    """9. 375 px dokunmatik Kriz Masasi: ayni akis Botsvana ile; her ekranda tasma ve dokunma hedefi denetimi."""
    _, tel, _ = o.baglam('telefon-masa', kip='telefon', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    tel.evaluate(SEC_JS, TEL_ULKE)
    tel.locator('#inspector ' + ALAN.format('gov.create')).tap()
    pen = tel.locator(PENCERE)
    pen.wait_for()
    ortak.bekle(tel, lambda: '(BWP)' in (pen.locator('.gov-setup-cur-text').text_content() or ''), ne='BWP önerildi / BWP is suggested')
    pen.locator(ALAN.format('gov.profile.fragile')).tap()
    pen.locator(ALAN.format('gov.setup.size.s')).tap()
    o.ekran(tel, '10-tel-kurulum')
    telefon_denetimi(tel, PENCERE, 'telefonda kurulum')
    pen.locator(ALAN.format('gov.setup.done')).tap()
    ortak.bekle(tel, lambda: (kart(tel, TEL_ULKE) or {}).get('currency') == 'BWP', ne='telefonda kart doğdu / the sheet was created on the phone')
    pen.locator('[data-stat="budget"]').wait_for()
    o.ekran(tel, '11-tel-durum')
    telefon_denetimi(tel, PENCERE, 'telefonda Durum')
    # "Tüm veriler": ekonomi karosu; kutu yalniz kalemle
    pen.locator(ALAN.format('gov.tab.econ')).tap()
    kasa_karo = PENCERE + ' [data-part="group.budget"]'
    pen.locator(ALAN.format('gov.val.econ.budget')).wait_for()
    kutusuz(tel, kasa_karo, 'telefonda Tüm veriler')
    o.ekran(tel, '11b-tel-tum-veriler')
    pen.locator('[data-part="group.growth"] > summary').tap()
    pen.locator('[data-part="group.debt"] > summary').evaluate('(n) => n.scrollIntoView({ block: "center" })')
    o.ekran(tel, '11c-tel-tum-veriler-buyume')
    telefon_denetimi(tel, kasa_karo, 'telefonda Tüm veriler')
    pen.locator(ALAN.format('gov.edit.econ.budget')).tap()
    tkutu = pen.locator(ALAN.format('gov.econ.budget'))
    tkutu.wait_for()
    telefon_denetimi(tel, kasa_karo, 'telefonda açık kalem kutusu')
    tkutu.press('Escape')
    tkutu.wait_for(state='detached')
    pen.locator(ALAN.format('gov.tab.summary')).tap()
    pen.locator('[data-stat="budget"]').wait_for()
    pen.locator(BOLUM_AC.format('debt')).tap()
    pen.locator(ALAN.format('gov.loans.take')).tap()
    borc_al(tel, lambda n: n.tap())
    o.ekran(tel, '12-tel-borc-al')
    telefon_denetimi(tel, BORC_PENCERE, 'telefonda borç penceresi')
    tel.locator(BORC_PENCERE + ' ' + ALAN.format('gov.loan.ok')).tap()
    ortak.bekle(tel, lambda: len((kart(tel, TEL_ULKE) or {}).get('loans') or []) == 2, ne='telefonda borç kalemi / the debt item on the phone')
    pen.locator('.gov-loan').last.wait_for()
    pen.locator('.gov-debt').evaluate('(n) => n.scrollIntoView({ block: "start" })')
    o.ekran(tel, '13-tel-borc-panosu')
    telefon_denetimi(tel, PENCERE + ' .gov-debt', 'telefonda borç panosu')
    pen.locator(BOLUM_AC.format('levers')).tap()
    pen.locator(ALAN.format('gov.lever.fx.-10')).tap()
    ortak.bekle(tel, lambda: isinstance(kurlar(tel, 'BWP').get('was'), (int, float)), ne='telefonda kur şoku / the shock on the phone')
    pen.locator(ALAN.format('gov.why.econ.inflation')).first.tap()
    nd = tel.locator(NEDEN)
    nd.wait_for()
    nd.locator('.gov-why-line', has_text='Kur %10').first.wait_for()
    o.ekran(tel, '14-tel-neden')
    telefon_denetimi(tel, NEDEN, 'telefonda Neden?')
    nd.get_by_role('button', name='Kapat').last.tap()
    nd.wait_for(state='detached')
    pen.locator(ALAN.format('gov.fx.board')).first.tap()
    pen.wait_for(state='detached')
    tahta = tel.locator(TAHTA)
    tahta.wait_for()
    satir = tahta.locator(ALAN.format('fx.row.BWP'))
    ortak.bekle(tel, lambda: satir.get_attribute('aria-expanded') == 'true', ne='BWP satırı açık / the BWP row is open')
    ortak.kararli(tel, lambda: tahta.evaluate('(n) => `${Math.round(n.getBoundingClientRect().left)}`'), ne='çekmece yerleşti / the drawer settled')
    o.ekran(tel, '15-tel-kur-tahtasi')
    telefon_denetimi(tel, TAHTA, 'telefonda kur tahtası')


SENARYO = dict(ad='s39', baslik=('Ülke kurulumu, kur ve dövizli borç', 'Country setup, exchange rates and foreign currency debt'), kos=kos)
