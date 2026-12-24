# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s59: dokunma olcusu, buyuk sayi, bildirimin yeri (SPEC-v47 D1-D3)
#  - 375 px: sag panelde (birlik, tesis, alan, ulke, il, coklu secim; masa ve delege) her dugme ve kutu en az 44 px, yana tasma yok
#  - birlik sayisi ve tutar yazilirken okunur hali gorunur ("60.000", "1,2 Mr"); kutu sayiyi kesmez
#  - 1264, 1366, 1439 px: ulke penceresi acikken bildirim pencereye degmez
#  - 320-1440 px, yedi pencere (SPEC-v48 A1): bildirim basligi, kapatma dugmesini, alt dugmeleri ve sekmeleri ortmez, kendi dugmesine
#    basilir, pencere yerinden oynamaz
import os

import ortak
from ortak import SenaryoHatasi
from secici import S

SIFRE = 'Duman-59-Deneme'
IL = 'TUR-2289'
TUR_VE_IL = (('country', 'TUR', 'ülke / country'), ('country', IL, 'il / province'))
SEC_JS = "([kind, id]) => window.zorbyStore.select({ kind, id })"
COKLU_JS = "(ids) => window.zorbyStore.selectMany(ids)"
GORUNUM_JS = "() => { import('/js/map.js').then((m) => { m.getMap().setView([36.4, 36.6], 8, { animate: false }); }); }"
TABAN_JS = "() => import('/js/countries-core.js').then((m) => m.loadedBorderBase())"
# Soz donmez: Chromium ara sira bekleyen dinamik import sozunu toplayip evaluate'i dusuruyor
DURUM_AC = "(id) => { import('/js/gov-dialog.js').then((m) => { m.openGovDialog(id); }); }"
BILDIRIM_JS = """() => { import('/js/ui.js').then((m) => { m.toast('İdlip işgal altında: Suriye buradan vergi alamıyor. Aylık net: -113 Mn, önce -669 Mn', 'info', 60000, { action: { label: 'Haritada göster', onClick() {} } });
  m.toast('Kaydedilemedi: sunucuya ulaşılamıyor, yeniden deneniyor', 'error'); }); }"""
# Etiketli kutuda dokunma alani etikettir; "?" dairesinin alani ::after ile buyur
DAR_JS = """() => { const out = []; const p = document.querySelector('#right-panel');
  for (const d of p.querySelectorAll('details')) d.open = true;
  for (const e of p.querySelectorAll('button, input, select, textarea, summary, a[href], [role=button]')) {
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    if (!r.width || !r.height || cs.visibility === 'hidden' || cs.opacity === '0') continue;
    let [w, h] = [r.width, r.height];
    const l = ['checkbox', 'radio'].includes(e.type) && e.closest('label');
    if (l) { const q = l.getBoundingClientRect(); w = Math.max(w, q.width); h = Math.max(h, q.height); }
    if (e.classList.contains('zm-help')) { const m = parseFloat(getComputedStyle(e, '::after').top); w -= 2 * m; h -= 2 * m; }
    if (w < 43.5 || h < 43.5) out.push(`${e.tagName.toLowerCase()}.${[...e.classList].join('.')} ${Math.round(w)}x${Math.round(h)} ${(e.textContent || e.ariaLabel || '').trim().slice(0, 30)}`);
  }
  const tasma = Math.max(p.scrollWidth - p.clientWidth, document.documentElement.scrollWidth - innerWidth);
  if (tasma > 0) out.push(`yana taşma / overflow ${tasma}px`);
  return { dar: out, dolu: p.getBoundingClientRect().height > 100 && p.querySelectorAll('button').length > 0 }; }"""
KESIK_JS = "(sel) => { const e = document.querySelector(sel); return e.scrollWidth - e.clientWidth; }"
DEGEN_JS = """() => { const m = document.querySelector('#modal-root .modal').getBoundingClientRect();
  const t = [...document.querySelectorAll('#toast-root > .toast')].map((x) => x.getBoundingClientRect()).filter((r) => r.width);
  return { say: t.length, degen: t.filter((r) => r.right > m.left && r.left < m.right && r.bottom > m.top && r.top < m.bottom).length, tasan: t.filter((r) => r.left < 0 || r.top < 0 || r.bottom > innerHeight).length }; }"""

GENISLIKLER = ((320, 568), (375, 812), (414, 896), (768, 1024), (1024, 768), (1263, 800), (1264, 720), (1366, 768), (1440, 900))
PENCERELER = (
    ('ülke / country', "import('/js/gov-dialog.js').then((m) => { m.openGovDialog('TUR'); })"),
    ('çatışma / battle', "import('/js/battle.js').then((m) => { m.openBattleDialog({ size: 'big' }); })"),
    ('rapor / report', "import('/js/battle.js').then((m) => { m.openReport(window.zorbyStore.raw.battles.at(-1).id); })"),
    ('katalog / catalog', "import('/js/panels/war-catalog.js').then((m) => { m.openCatalogWindow({}); })"),
    ('para gönder / give money', "import('/js/gov-pay.js').then((m) => { m.openPayDialog({ owner: 'TUR' }); })"),
    ('nasıl oynanır / how to play', "import('/js/howto.js').then((m) => { m.openHowTo(); })"),
    ('onay / confirmation', "import('/js/ui.js').then((m) => { m.confirmBox('Bu ikon silinsin mi?'); })"),
)
KAPAT_JS = "() => { for (const x of document.querySelectorAll('#modal-root .modal-head .icon-btn')) x.click(); for (const x of document.querySelectorAll('#toast-root .toast-x')) x.click(); }"
IKI_BILDIRIM_JS = """() => { import('/js/ui.js').then((m) => { m.toast('Kaydedilemedi: sunucuya ulaşılamıyor, yeniden deneniyor', 'error', 60000);
  m.toast('İdlip işgal altında: Suriye buradan vergi alamıyor. Aylık net: -113 Mn, önce -669 Mn', 'info', 60000, { action: { label: 'Haritada göster', onClick() {} } }); }); }"""
# Acilis gecisi (4-8 px kayma) surerken olculmez
DURUYOR = "if (document.getAnimations().some((a) => a.playState === 'running' && a.effect.getTiming().iterations !== Infinity)) return null;"
KUTU_JS = """() => { """ + DURUYOR + """ const m = document.querySelector('#modal-root > :last-child .modal'); if (!m) return null; const r = m.getBoundingClientRect();
  return [r.x, r.y, r.width, r.height].map(Math.round).join(' ') + ' ' + m.querySelectorAll('.modal-body *').length; }"""
# Bildirimin ortmemesi gerekenler: baslik (kapatma dugmesi icinde), alt dugmeler, pencere icindeki sekmeler ve eylem satiri. Bildirimin her dugmesi
# gercekten ustte mi: dugmenin ortasindaki oge kendisi olmali
ORTEN_JS = """() => { """ + DURUYOR + """ const m = document.querySelector('#modal-root > :last-child .modal');
  const al = (n) => { const r = n.getBoundingClientRect(); return { n, l: r.left, r: r.right, t: r.top, b: r.bottom }; };
  const dolu = (q) => q.r - q.l > 0 && q.b - q.t > 0;
  const t = [...document.querySelectorAll('#toast-root > .toast')].map(al).filter(dolu);
  const govde = al(m.querySelector('.modal-body'));
  const ic = [...m.querySelectorAll('.modal-body :is([role=tablist], .gov-loan-actions, .btn.primary)')].map(al).filter(dolu)
    .map((q) => ({ ...q, t: Math.max(q.t, govde.t), b: Math.min(q.b, govde.b) })).filter(dolu);
  const korunan = [...m.querySelectorAll('.modal-head, .modal-foot')].map(al).filter(dolu).concat(ic);
  const kotu = [];
  for (const a of t) for (const k of korunan) if (a.l < k.r - 0.5 && a.r > k.l + 0.5 && a.t < k.b - 0.5 && a.b > k.t + 0.5) kotu.push('örtülen / covered: ' + (k.n.className || k.n.tagName));
  for (const b of document.querySelectorAll('#toast-root > .toast button')) { const q = al(b); if (!dolu(q)) continue;
    const ust = document.elementFromPoint((q.l + q.r) / 2, (q.t + q.b) / 2); if (ust !== b && !b.contains(ust)) kotu.push('basılmıyor / not clickable: ' + b.className); }
  for (const b of m.querySelectorAll('.modal-foot .btn')) if (b.scrollWidth > b.clientWidth + 1) kotu.push('düğme yazısı taşıyor / button text overflows: ' + b.textContent);
  for (const a of t) if (a.l < 0 || a.t < 0 || a.r > innerWidth + 0.5 || a.b > innerHeight + 0.5) kotu.push('ekran dışı / off screen');
  return { say: t.length, kotu }; }"""


def pencere_yerleri(o):
    """Her genislikte her pencere: bildirim gelmeden once ve geldikten sonra pencere ayni yerde, ortulen yok."""
    _, s, _ = o.baglam('bildirim-yeri', boyut=(1440, 900), tema='light')
    o.giris(s, 'kriz_masasi')
    cek = os.environ.get('ZORBY_DUMAN_EKRAN')
    dusen = []
    for w, h in GENISLIKLER:
        s.set_viewport_size({'width': w, 'height': h})
        for ad, ac in PENCERELER:
            s.evaluate(f'() => {{ {ac}; }}')
            s.locator(S['pencere']).last.wait_for()
            once = ortak.kararli(s, lambda: s.evaluate(KUTU_JS), ne=f'{ad}: duran pencere / settled window')
            s.evaluate(IKI_BILDIRIM_JS)
            ortak.bekle(s, lambda: (s.evaluate(ORTEN_JS) or {}).get('say', 0) >= 2, ne='iki bildirim / two notices')
            son = ortak.kararli(s, lambda: s.evaluate(ORTEN_JS), ne=f'{ad}: duran bildirim / settled notice')
            if cek:
                s.screenshot(path=os.path.join(cek, f's59-{w}-{ad.split()[0]}.png'))
            if son['kotu']:
                dusen.append(f"{w} px, {ad}: {son['kotu'][:3]}")
            simdi = ortak.kararli(s, lambda: s.evaluate(KUTU_JS), ne=f'{ad}: duran pencere / settled window')
            if simdi != once:
                dusen.append(f'{w} px, {ad}: pencere oynadı / the window moved ({once} -> {simdi})')
            s.evaluate(KAPAT_JS)
            ortak.bekle(s, lambda: s.locator(S['pencere']).count() == 0, ne=f'{ad} kapandı / closed')
    # dar ekranda acilan pencere genis ekrana gecince bildirim yandaki yerine doner, icerigin ustunde kalmaz
    s.set_viewport_size({'width': 375, 'height': 812})
    s.evaluate(f'() => {{ {PENCERELER[0][1]}; }}')
    s.locator(S['pencere']).last.wait_for()
    s.evaluate(IKI_BILDIRIM_JS)
    ortak.bekle(s, lambda: s.evaluate(ORTEN_JS) == {'say': 2, 'kotu': []}, ne='375 px: iki bildirim boş yerde / two notices in a free place')
    s.set_viewport_size({'width': 1440, 'height': 900})
    ortak.bekle(s, lambda: s.evaluate(DEGEN_JS)['degen'] == 0, ms=3000, ne='1440 px: bildirim pencereye değmez / the notice does not touch the window')
    if dusen:
        raise SenaryoHatasi(f'{len(dusen)} yerde / places: ' + '; '.join(dusen[:30]))


def kur(o):
    t, kat, piy, _ = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Türkiye Heyeti 59', 'color': '#2563eb', 'account': {'username': 'turkiye59', 'password': SIFRE}, 'faction': {}},
        {'kind': 'layer:create', 'layer': {'name': 'Dokunma 59', 'visibility': {'mode': 'public'}}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Piyade 59', 'category': 'infantry'}},
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-03-01'}}},
    ]})
    k = kat['layer']['id']

    def oge(tip, geo, **ek):
        return {'kind': 'item:create', 'item': {'type': tip, 'layerId': k, 'geometry': geo, **ek}}
    out = o.hazirla('islemler', {'islemler': [
        {'kind': 'gov:setup', 'list': [{'id': 'TUR', 'kind': 'real', 'fill': True, 'party': t['faction']['id']}, {'id': 'SYR', 'kind': 'real', 'fill': True}]},
        oge('marker', {'type': 'Point', 'coordinates': [35, 39]}, title='4. Kolordu 59', icon={'key': 'zm:armor'}, factionId=t['faction']['id'], forces=[{'typeId': piy['unitType']['id'], 'count': 500}]),
        oge('marker', {'type': 'Point', 'coordinates': [34.6, 36.8]}, title='Liman 59', icon={'key': 'zm:factory'}, economy={'kind': 'port', 'owner': 'TUR', 'income': 1000}),
        oge('polygon', {'type': 'Polygon', 'coordinates': [[[30, 38], [32, 38], [32, 39], [30, 38]]]}, title='Bölge 59'),
        {'kind': 'country:update', 'code': IL, 'patch': {'visibility': {'mode': 'public'}}},
        oge('marker', {'type': 'Point', 'coordinates': [35.1, 39]}, title='Karşı 59', icon={'key': 'zm:armor'}, factionId=t['faction']['id'], forces=[{'typeId': piy['unitType']['id'], 'count': 400}]),
    ]})
    o.hazirla('islemler', {'islemler': [{'kind': 'battle:simulate', 'sideA': [out[1]['item']['id']], 'sideB': [out[5]['item']['id']], 'force': True}]})
    return [x['item']['id'] for x in out[1:4]]


def olc(s, ad):
    ortak.bekle(s, lambda: s.evaluate(DAR_JS)['dolu'], ms=15000, ne=f'{ad}: sağ panel / right panel')
    # panelin acilis gecisi ve gec inen parcalar: olcu durulana dek
    dar = ortak.kararli(s, lambda: s.evaluate(DAR_JS), ne=f'{ad}: duran panel / settled panel')['dar']
    if dar:
        raise SenaryoHatasi(f'{ad}: 44 px altında / below 44 px: {dar[:6]}')


def yaz(s, alan, metin, beklenen):
    kutu = s.locator(f'#right-panel [data-field="{alan}"]')
    kutu.scroll_into_view_if_needed()
    kutu.fill(metin)
    satir = s.locator('#right-panel').locator('.num-echo, .war-force-big')
    ortak.bekle(s, lambda: beklenen in ' '.join(x.replace('\xa0', ' ') for x in satir.all_inner_texts()), ne=f'{metin} yazarken {beklenen} / readable while typing')
    if s.evaluate(KESIK_JS, f'#right-panel [data-field="{alan}"]') > 1:
        raise SenaryoHatasi(f'kutu sayıyı kesiyor / the box clips the number: {metin}')


def kos(o):
    birlik, liman, alan = kur(o)
    for kim, dil, tema in (('masa', 'tr', 'dark'), ('delege', 'en', 'light')):
        _, s, _ = o.baglam(f'telefon-{kim}', kip='telefon', boyut=(375, 812), dil=dil, tema=tema)
        if kim == 'masa':
            o.giris(s, 'kriz_masasi')
        else:
            o.giris_ham(s, 'turkiye59', SIFRE)
        s.evaluate(GORUNUM_JS)
        ortak.bekle(s, lambda: s.evaluate(TABAN_JS) == 'il', ms=15000, ne='il tabanı / il base')
        for tur, kimlik, ad in (('item', birlik, 'birlik / unit'), ('item', liman, 'tesis / facility'), ('item', alan, 'alan / area'), *TUR_VE_IL):
            s.evaluate(SEC_JS, [tur, kimlik])
            olc(s, f'{kim}, {ad}')
        if kim != 'masa':
            continue
        s.evaluate(COKLU_JS, [birlik, liman])
        olc(s, 'masa, çoklu seçim / multiple selection')
        s.evaluate(SEC_JS, ['item', birlik])
        olc(s, 'birlik / unit')
        yaz(s, 'forces.0.count', '60000', '60.000')
        yaz(s, 'forces.0.count', '9999999', '9.999.999')
        s.evaluate(SEC_JS, ['item', liman])
        olc(s, 'tesis / facility')
        yaz(s, 'economy.income', '1234567890', '1,2 Mr')

    for w, h in ((1264, 720), (1366, 768), (1439, 900)):
        _, s, _ = o.baglam(f'pencere{w}', boyut=(w, h))
        o.giris(s, 'kriz_masasi')
        s.evaluate(DURUM_AC, 'TUR')
        s.locator(S['pencere']).last.wait_for()
        s.evaluate(BILDIRIM_JS)
        ortak.bekle(s, lambda: s.evaluate(DEGEN_JS)['say'] >= 2, ne='iki bildirim / two notices')
        ortak.bekle(s, lambda: s.evaluate(DEGEN_JS)['degen'] == 0 and s.evaluate(DEGEN_JS)['tasan'] == 0, ms=3000, ne=f'{w} px: bildirim pencereye değmez / the notice does not touch the window')
    pencere_yerleri(o)


SENARYO = dict(ad='s59', baslik=('Dokunma ölçüsü, büyük sayı ve bildirim', 'Touch size, large numbers and notices'), kos=kos)
