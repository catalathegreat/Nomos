// Zorby Map: kurgusal Model BM kriz haritasi. Ulke ve devlet panelindeki "Ülke durumu" ozeti (docs/SPEC-v35.md 4.1, SPEC-v36 6.3,
// SPEC-v37 3.8): pencereyle ayni dil: harita rengi serit, dort manset kadrani (Kasa ve aylik net, Istikrar, GSYIH, Issizlik orani ya
// da Enflasyon), en cok uc uyari, hemen altinda "Ülke durumunu aç", "Bu ulkeyi etkileyenler" listesi (tiklayinca haritada gosterir,
// pencere acilmaz). Kasa SPEC-v36 5'ten beri tarihle kendiliginden islenir; elle isleme "..." altinda yedektir. Kart yoksa Kriz
// Masasina "Ülke durumunu oluştur", delegeye bos durum yazisi (SPEC-v37 1.4); kart varsa Kriz Masasi disindaki herkes salt okunur
// ozeti gorur. Rakamlar komitenin kendi senaryosudur. inspector.js bolumu forceForm kalibiyla (h) cagirir ve yeniden cizim imzasina
// govSig'i katar. SPEC-v39 13 Asama 2 U3: para birimli tutar ("Kasa ₺1 Mr") ve kartin para cipi ("₺ TRY · 1 $ = 40 ₺"; acilir pencerede
// son degisim ve Kurlar baglantisi, public/js/fx-panel.js); kur degisince imza degisir. Zararsiz arayuz kodu.
import { store } from '../store.js';
import { el } from '../ui.js';
import { markLocal, markWrite } from '../offline.js';
import { t, label } from '/shared/i18n.js';
import { isGovKey, isStateKey, GOV_SECTIONS } from '/shared/gov.js';
import { effectiveVisibility } from '/shared/visibility.js';
import { formatGameDate } from '/shared/schema.js';
import * as M from '../gov-model.js';
import {
  openGovDialog, srcTag, settleOwner, govCardOf, isDesk, gameDateNow, influencerList, moreMenu, govIcon, statusHead, dialNode, dialGrid, warningList, frozenLine,
} from '../gov-dialog.js';
import { focusItem } from '../render.js';
import { currencyLabel, fxChip, fxNow, fxSig } from '../fx-panel.js';

let openState = null; // kart acik mi (yeniden cizimde korunur; ilk kez acik gelir)
const INF_MAX = 5;

// Bolumun verisi; null: hukumet karti olamaz (il kodu, gecersiz anahtar)
export function govModel(owner) {
  if (!isGovKey(owner)) return null;
  const desk = isDesk();
  const card = govCardOf(owner, desk);
  const date = gameDateNow();
  const state = desk ? store.raw : store.view();
  const sum = card ? M.summaryOf(card, { state, owner, gameDate: date, desk }) : null;
  // SPEC-v39 4.1: olcer ve ozet ekranda gorunen etkin degerle (bag paylari ve derece kaymalari dahil); dokum tesis etkilerinden
  const view = card ? { ...M.cardView(card, { state, owner, desk }), card: M.shownCard(card, { state, owner, desk }) } : null;
  if (sum) sum.currency = currencyLabel(sum.currency, fxNow()); // kadran, ozet ve bekleyen tutar ayni birimle: simge (₺), yoksa kod
  const inf = card ? M.influencers(state, owner, { desk }) : [];
  return { owner, desk, card, date, sum, view, inf };
}

// Yeniden cizim imzasi (inspector.js signature): kartin damgasi, gorunen ozet degerleri ve etkileyen ikonlar (durum, etki). Ikon hasar
// alinca kartin damgasi degismez; liste ve olcer imzaya girdigi icin panel yine tazelenir.
export function govSig(owner) {
  try {
    const m = govModel(owner);
    if (!m) return '';
    if (!m.card) return m.desk ? 'yeni' : 'bos';
    const inf = m.inf.map((r) => [r.id, r.title, r.condition, r.net, r.effects]);
    const st = m.view && m.view.explain ? m.view.explain['welfare.stability'] || null : null;
    return JSON.stringify([m.desk, Number.isFinite(m.card.updatedAt) ? m.card.updatedAt : 0, m.card.settledThrough || '', m.date, m.sum, inf, st, m.view.card, m.card.delegation || null, fxSig(m.card.currency)]);
  } catch {
    return '';
  }
}

// SPEC-v40 5 (D-05): ulke durumunu kim okur (yalniz Kriz Masasina yazilir). Haritadaki gorunurluk ayari ulke kartini gizlemez; devlet
// karti ise devlet ogesiyle birlikte gorunur ya da gizlenir (shared/visibility.js viewOfGov).
export function govAudience(owner, card = null) {
  if (isStateKey(owner)) {
    const it = store.rawItem(owner);
    const layer = it ? (store.raw.layers || []).find((l) => l.id === it.layerId) || null : null;
    if (!it || effectiveVisibility(it, layer).mode !== 'public') {
      return t('Ülke durumunu yalnız bu ülkeyi haritada görenler okur.', 'Only those who can see this country on the map can read the country status.');
    }
  }
  const keys = card && Array.isArray(card.secret) ? card.secret : [];
  const secret = GOV_SECTIONS.filter((s) => keys.includes(s.key)).map((s) => label(s));
  return secret.length
    ? t('Ülke durumunu herkes okur; gizli bölümleri ({list}) yalnız delegasyonu görür.', 'Everyone can read the country status; only its delegation sees the secret sections ({list}).', { list: secret.join(', ') })
    : t('Ülke durumunu herkes okur.', 'Everyone can read the country status.');
}

const readRowOf = (h) => (h && typeof h.readRow === 'function'
  ? h.readRow
  : (text, value) => el('div.insp-field.ro', {}, el('span.insp-label', {}, text), el('div.insp-value', {}, String(value))));

// Kapali kartin ozet satiri: istikrar once (oyunun ana olcusu), sonra kasa
function sumLine(sum, view) {
  const parts = [];
  const stab = view && view.card && view.card.welfare ? view.card.welfare.stability : undefined;
  if (M.levelLabel(stab)) parts.push(t('İstikrar {v}', 'Stability {v}', { v: M.levelLabel(stab) }));
  const budget = M.moneyText(sum.budget, sum.currency);
  if (budget) parts.push(t('Kasa {v}', 'Treasury {v}', { v: sum.rough ? M.near(budget) : budget }));
  if (!parts.length && Number.isFinite(sum.unemploymentRate)) parts.push(t('İşsizlik {v}', 'Unemployment {v}', { v: M.percentText(sum.unemploymentRate) }));
  return parts.join(' · ');
}

// Kasanin tek satirlik durumu (Kriz Masasi): tarihle kendiliginden islenir; bekleyen varsa (tarihle isleme atlandi) tutar yazilir
function treasuryState(m, readRow) {
  const out = [];
  const p = m.sum.pending || {};
  const frozen = M.frozenText(m.card, m.date, p); // SPEC-v40 BR-02
  if (frozen) out.push(frozenLine(frozen));
  else if (m.card.settledThrough) {
    if (p.days) {
      out.push(readRow(t('Bekleyen', 'Pending'), t('{a} ({n} gün, {d} sonrası)', p.days === 1 ? '{a} (1 day, after {d})' : '{a} ({n} days, after {d})',
        { a: M.signedText(p.amount, m.sum.currency), n: p.days, d: formatGameDate(m.card.settledThrough) })));
    } else if (M.blankCashNote(m.card)) out.push(el('p.insp-muted.gov-auto', {}, M.blankCashNote(m.card)));
    else {
      out.push(el('p.insp-muted.gov-auto', {}, t('Kasa tarih ilerleyince kendiliğinden güncellenir. Son: {d}', 'The treasury updates by itself when the date moves on. Last: {d}',
        { d: formatGameDate(m.card.settledThrough) || m.card.settledThrough })));
    }
  }
  return out;
}

// Ulke paneli (buildCountry) ve devlet ogesi paneli (buildItem, kind: 'state') bolumu. h: inspector form yardimcilari (readRow)
export function govSection(owner, h = {}) {
  const m = govModel(owner);
  if (!m) return null;
  if (!m.card) {
    // SPEC-v37 1.4: delegeye bos durum; Kriz Masasina olusturma
    if (!m.desk) {
      return el('section.insp-sec.gov-card.gov-card-empty', { dataset: { gov: owner } },
        el('h4.insp-sec-title.zm-sec-label', {}, t('Ülke durumu', 'Country status')),
        el('p.insp-muted.gov-empty-text', {}, t('Kriz Masası bu ülke için henüz durum girmedi.', 'The Crisis Staff has not set the status of this country yet.')));
    }
    return el('section.insp-sec.gov-card.gov-card-new', { dataset: { gov: owner } },
      el('h4.insp-sec-title.zm-sec-label', {}, t('Ülke durumu', 'Country status')),
      h.soon ? el('p.insp-muted', { dataset: { part: 'gov-soon' } }, h.soon) : el('p.insp-muted', {}, t('Kasa, istikrar ve ülkeyi etkileyen ikonlar burada durur. {who} Gizlemek istediğiniz bölümü sonra "Gizli bölümler"den kapatırsınız.',
        'The treasury, stability and the icons affecting the country live here. {who} You can hide a section later in "Secret sections".', { who: govAudience(owner) })),
      el('div.insp-row-btns', {}, markLocal(el(`button.btn.small${h.soon ? '' : '.primary'}`, {
        type: 'button', dataset: { field: 'gov.create' },
        onclick: () => openGovDialog(owner, { tab: 'summary', focus: 'gov.currency' }),
      }, h.soon ? t('Yayından önce kur…', 'Set it up before publishing…') : t('Ülke durumunu oluştur', 'Set up the country status')))));
  }
  const sum = m.sum;
  const readRow = readRowOf(h);
  const det = el('details.insp-more.gov-card', { dataset: { gov: owner } });
  det.open = openState === null ? true : openState;
  det.addEventListener('toggle', () => { openState = det.open; });
  const line = sumLine(sum, m.view);
  const card = m.view.card || m.card;
  const body = [];
  // serit ve delegasyon (ulkenin adi panelin basliginda)
  body.push(statusHead(owner, m.card, m.desk, { withName: false }));
  if (m.desk) body.push(el('p.insp-muted.gov-audience', { dataset: { part: 'audience' } }, govAudience(owner, m.card)));
  // para cipi: simge, kod ve kur; dokununca son degisim ve "Kurlar" (SPEC-v39 7.6). Eski serbest adda yok.
  const chip = fxChip(card.currency, { desk: m.desk });
  if (chip) body.push(el('div.gov-fx-line', {}, chip));
  // dort manset kadrani, salt okunur (adimlayicilar pencerede). Delegasyonun neti "görünen" diye adlanir (yalniz gordugu tesisleri
  // toplar; SPEC-v35 son inceleme S-3)
  body.push(dialGrid(M.headlineDials(card, sum, m.view.explain, { netLabel: M.NET_LABEL(m.desk, true) }).map((d) => dialNode(d, { src: srcTag(m.card, d) })), { compact: true }));
  body.push(warningList(M.statusWarnings(card, sum, m.inf, { visible: !m.desk }), {
    onGroup: (g) => openGovDialog(owner, { focus: `gov.tile.${g}` }),
    onItem: (id) => focusItem(id),
  }));
  // ana eylem kadranlarin ve uyarilarin hemen altinda, etkileyenlerden once (2A inceleme: listenin altinda ekran disina dusuyordu)
  const btnRow = el('div.insp-row-btns', {}, markLocal(el('button.btn.small', {
    type: 'button', dataset: { field: 'gov.open' }, onclick: () => openGovDialog(owner),
  }, t('Ülke durumunu aç', 'Open the country status'))));
  body.push(btnRow);
  // bu ulkeyi etkileyenler: en cok 5 satir, tiklayinca haritada gosterir (pencere acilmaz). "Hepsi": tabloyu gorebilen izleyici
  // pencerenin "Tesisler ve etkiler" bolumune gider; Ekonomi sekmesi olmayan (rakam gormeyen) izleyicide liste yerinde uzar
  const table = m.desk || M.readOnlyTabs(m.card, m.inf).includes('econ');
  body.push(influencerList(m.inf, { max: INF_MAX, currency: sum.currency, onAll: table ? () => openGovDialog(owner, { tab: 'treasury' }) : null }));
  if (m.desk) {
    body.push(...treasuryState(m, readRow));
    const p = sum.pending || {};
    const st = M.settleState(m.card, m.date, p);
    const id = `gov-why-${owner}`;
    const settle = markWrite(el(`button.btn.small${st.start ? '.primary' : ''}`, {
      type: 'button', dataset: { field: 'gov.settle' }, disabled: !st.ok, onclick: () => settleOwner(owner),
    }, st.start ? t('Bugünden başlat', 'Start from today') : t('Gelir ve giderleri şimdi işle', 'Process income and expenses now')));
    const why = st.reason || (st.start ? t('Bu ülke eski bir kayıttan geldi; kasa bugünden başlayınca tarihle kendiliğinden güncellenir.',
      'This country comes from an old save; once it starts from today the treasury updates with the date by itself.') : '');
    const reason = why ? el('p.insp-muted.gov-reason', { id }, why) : null;
    if (reason) settle.setAttribute('aria-describedby', id);
    // baslamamis eski kart: baslatma gorunur ana is ("Ülke durumunu aç"in yaninda); oteki durumda elle isleme "..." altinda yedek, en sonda
    if (st.start) { btnRow.append(settle); body.splice(body.indexOf(btnRow) + 1, 0, reason); } else body.push(moreMenu('gov.more', [settle, reason]));
  }
  det.append(
    el('summary.insp-more-sum', {}, govIcon('flag', 'insp-sec-ico'),
      el('span.insp-more-title', {}, t('Ülke durumu', 'Country status')),
      line ? el('span.zm-sec-sum', {}, line) : null),
    el('div.insp-more-body.gov-card-body', {}, ...body.filter(Boolean)));
  return det;
}
