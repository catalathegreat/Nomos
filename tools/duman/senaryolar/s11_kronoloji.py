# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s11: kronoloji.
# On kosul (soketle): bir herkese acik bulten, bir yalniz Kriz Masasi bulteni, bir kayit noktasi. Kriz Masasi hesap
# menusunden kronolojiyi iki kipte indirir (herkese acik, Kriz Masasi arsivi); dosyalar ag kapali bir tarayicida
# file:// ile acilir. Olcut: herkese acik kipte gizli baslik ve gizli bulten 0, <script> 0, dis kaynak 0; arsivde gizli
# bulten var (kiyas); acilan dosyanin dis istegi 0.
import os
import re

import ortak
from ortak import SenaryoHatasi
from secici import S, ad, DEMO_GIZLI_KABINE_A

ACIK = 'Duman kronoloji açık bülteni.'
GIZLI = 'Duman kronoloji gizli bülteni: yalnız Kriz Masası.'

DIS_KAYNAK_JS = """() => {
  const out = [];
  for (const n of document.querySelectorAll('[src],[href],[srcset],[poster],[data]')) {
    for (const a of ['src', 'href', 'srcset', 'poster', 'data']) {
      const v = n.getAttribute(a);
      if (v && /^(https?:)?\\/\\//i.test(v.trim())) out.push(a + '=' + v.slice(0, 80));
    }
  }
  for (const s of document.querySelectorAll('style')) if (/url\\(\\s*['"]?(https?:)?\\/\\//i.test(s.textContent)) out.push('style url');
  return out;
}"""


def indir(masa, o, kip, ad_):
    masa.locator(S['kullanici_dugmesi']).click()
    ortak.dosya_grubu(masa)
    masa.locator(S['menu']).get_by_role('menuitem', name=re.compile('^' + re.escape(ad('kronoloji_indir')))).click()
    p = masa.locator(S['pencere'])
    p.locator(S['kronoloji_secenek']).nth(0 if kip == 'public' else 1).locator('input').check()
    with masa.expect_download() as d:
        p.get_by_role('button', name=ad('indir'), exact=True).click()
    p.wait_for(state='detached')
    yol = os.path.join(o.sunucu.klasor, 'indirilen', ad_)
    os.makedirs(os.path.dirname(yol), exist_ok=True)
    d.value.save_as(yol)
    return yol


def kos(o):
    o.hazirla('islemler', {'islemler': [
        {'kind': 'bulletin:add', 'text': ACIK, 'visibility': {'mode': 'public'}},
        {'kind': 'bulletin:add', 'text': GIZLI, 'visibility': {'mode': 'admin'}},
        {'kind': 'snapshot:create', 'name': 'Açılış', 'nameEn': 'Opening'},
    ]})
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    acik_yol = indir(masa, o, 'public', 'kronoloji-acik.html')
    arsiv_yol = indir(masa, o, 'all', 'kronoloji-arsiv.html')

    acik = open(acik_yol, encoding='utf-8').read()
    arsiv = open(arsiv_yol, encoding='utf-8').read()
    if ACIK not in acik or GIZLI not in arsiv:
        raise SenaryoHatasi('kronoloji içeriği eksik / chronicle content missing (kıyas / control)')
    bulunan = [b for b in DEMO_GIZLI_KABINE_A + (GIZLI,) if b in acik]
    if bulunan:
        raise SenaryoHatasi(f'herkese açık kronolojide gizli içerik / hidden content in the public chronicle: {bulunan}')
    if re.search(r'<script\b', acik, re.IGNORECASE):
        raise SenaryoHatasi('herkese açık kronolojide <script> var / <script> in the public chronicle')

    # Ag kapali tarayici: yalniz file: ve data: serbest; her istek sayilir
    ctx = o.tarayici.new_context(viewport={'width': 1440, 'height': 900})
    o.baglamlar.append(ctx)
    istek = []

    def yonlendir(route):
        u = route.request.url
        if u.startswith('file:') or u.startswith('data:'):
            return route.continue_()
        istek.append(u[:200])
        return route.abort()

    ctx.route('**/*', yonlendir)
    sayfa = ctx.new_page()
    hatalar = []
    sayfa.on('pageerror', lambda e: hatalar.append(str(e)[:200]))
    for yol in (acik_yol, arsiv_yol):
        sayfa.goto('file:///' + yol.replace('\\', '/'))
        sayfa.wait_for_load_state('load')
        dis = sayfa.evaluate(DIS_KAYNAK_JS)
        if dis:
            raise SenaryoHatasi(f'kronolojide dış kaynak / external resource in the chronicle: {dis[:3]}')
    if istek or hatalar:
        raise SenaryoHatasi(f'kronoloji açılırken dış istek ya da hata / outbound request or error: {istek[:3]} {hatalar[:2]}')
    o.olc('kronoloji_dis_istek', len(istek), birim='')


SENARYO = dict(ad='s11', baslik=('Kronoloji', 'Chronicle'), kos=kos)
