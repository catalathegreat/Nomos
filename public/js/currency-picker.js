// Zorby Map: kurgusal Model BM kriz haritasi. Para birimi secici (docs/SPEC-v39.md 2.1, 7.5): gomulu ISO listesinden (shared/currencies.js)
// kod, Turkce ve Ingilizce ad, simge, takma ad ya da ulke adiyla arama. Gruplar: Onerilen (sahip ulkenin parasi), Komitede kullanilanlar
// (kuru yaninda), bolgeler. Her satirda kod cipi, simge, ad, ulke kodu cipleri ve kur ya da "kur yok" rozeti (bayrak gorseli yok).
// Eski serbest ad icin "listeden sec" onerisi; "Kurgusal para olustur" (ad, simge, kod, "1 $ = x" adimlayicisi). Arama kutusundaki
// serbest yazi eski yol olarak serbest ad yazar. Kurlar komitenin kurgusudur. Zararsiz kod.
import { el, modal, toast, errorMessage } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { t, label } from '/shared/i18n.js';
import {
  CURRENCIES, CURRENCY_REGIONS, currencyByCode, currenciesOfCountry, matchCurrencyName, searchCurrencies, seedRate, foldText,
} from '/shared/currencies.js';
import { perUsd, customOf, suggestedCurrency } from '/shared/fx.js';
import * as M from './gov-model.js';
import * as ST from './gov-stepper.js';

export { suggestedCurrency };
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const CODE_RE = /^[A-Z]{3}$/;
export const CUSTOM_RATE_PRESETS = Object.freeze([1, 0.5, 10, 100, 1000]);
// Kur adimi orandir: kucuk %5, buyuk %25; 4 anlamli basamak; 0,000001 ile 1.000.000.000 arasi
export function rateStep(v, dir, big = false) {
  if (!num(v) || v <= 0 || !dir) return undefined;
  const f = dir > 0 ? (big ? 1.25 : 1.05) : (big ? 0.8 : 0.95);
  const n = Number((v * f).toPrecision(4));
  return n >= 1e-6 && n <= 1e9 && n !== v ? n : undefined;
}

const lang = () => t('tr', 'en');
export const nameOf = (rec) => (rec ? (lang() === 'en' ? rec.nameEn || rec.name : rec.name || rec.nameEn) : '');

// Kayit (gomulu ya da kurgusal) ve gosterimi
export function recordOf(code, fx = null) {
  const rec = currencyByCode(code);
  if (rec) return { code, name: nameOf(rec), symbol: rec.symbol || '', countries: rec.countries, custom: false };
  const c = customOf(fx, code);
  if (c) return { code, name: lang() === 'en' ? c.nameEn || c.name : c.name, symbol: c.symbol || '', countries: [], custom: true };
  return null;
}

// Kur rozeti: oturumda kur varsa "1 $ = 40 ₺"; yoksa baslangic kuru "(başlangıç)"; o da yoksa "kur yok"
export function rateBadge(code, fx = null) {
  if (code === 'USD') return t('taban para', 'base currency');
  const r = recordOf(code, fx);
  const sym = r && r.symbol ? r.symbol : code;
  const p = perUsd(fx, code);
  if (p !== null) return M.pairText(p, sym);
  const s = seedRate(code);
  if (s !== null) return t('{p} (başlangıç)', '{p} (starting rate)', { p: M.pairText(s, sym) });
  return t('kur yok', 'no rate');
}

// Kurgusal paranin bos kod onerisi: "Q" + addan iki harf; listede ve komitede olmayan ilk kod
export function suggestCode(name, fx = null) {
  const letters = foldText(name).toUpperCase().replace(/[^A-Z]/g, '');
  const taken = (c) => !!currencyByCode(c) || !!customOf(fx, c);
  const pool = [...letters.slice(0, 2), ...letters.slice(2), ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  const first = pool[0] || 'A';
  for (const b of pool.slice(1).length ? pool.slice(1) : ['A']) {
    const c = `Q${first}${b}`;
    if (CODE_RE.test(c) && !taken(c)) return c;
  }
  for (const a of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') for (const b of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') if (!taken(`Q${a}${b}`)) return `Q${a}${b}`;
  return '';
}

// Secici. o: { current (kartin para alani), ownerIso3, fx, countryName(iso3) -> ad(lar), title, allowFree, startNew, used: [kod] (komitede
// kullanilan), onPick(sonuc) -> Promise }. sonuc: { code } | { free: ad } | { custom: { code, name, nameEn, symbol, perUsd } } (henuz
// olusturulmamis tanim: cagiran tek islemde olusturup secer).
// onPick hata atarsa pencere acik kalir. Doner: kapaninca cozulen Promise (secilen sonuc ya da null).
export function openCurrencyPicker(o = {}) {
  const fx = o.fx || null;
  const current = typeof o.current === 'string' ? o.current.trim() : '';
  const legacy = current && !currencyByCode(current) && !customOf(fx, current) ? current : '';
  const st = { q: '', mode: o.startNew ? 'new' : 'list', form: null };
  const body = el('div.gov-cur-picker', {});
  let ctxRef = null;
  const finish = async (res) => {
    try {
      await o.onPick(res);
    } catch (e) {
      toast(errorMessage(e), 'error', 6000);
      return;
    }
    if (ctxRef) ctxRef.close(res);
  };
  const search = el('input.input.gov-cur-search', {
    type: 'search', autocomplete: 'off', dataset: { field: 'gov.currency.search' },
    placeholder: t('Ara: kod, ad, simge ya da ülke', 'Search: code, name, symbol or country'), 'aria-label': t('Para birimi ara', 'Search currencies'),
  });
  search.addEventListener('input', () => { st.q = search.value; paintList(); });
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = search.value.trim();
    if (!q) return;
    // tam eslesen kod, simge ya da ad listeden secilir; oteki yazi eski yol: serbest ad
    const hit = matchCurrencyName(q);
    if (hit) finish({ code: hit });
    else if (o.allowFree !== false) finish({ free: q });
  });
  const listBox = el('div.gov-cur-list', { role: 'group', 'aria-label': t('Para birimleri', 'Currencies') });
  const optRow = (rec, extra = '') => {
    const r = recordOf(rec.code, fx);
    const on = rec.code === current;
    return markLocal(el(`button.gov-cur-opt${on ? '.on' : ''}`, {
      type: 'button', dataset: { field: `gov.currency.opt.${rec.code}` }, 'aria-pressed': on ? 'true' : 'false',
      onclick: () => finish({ code: rec.code }),
    },
    el('span.gov-cur-chip', {}, rec.code),
    r && r.symbol ? el('span.gov-cur-sym', {}, r.symbol) : null,
    el('span.gov-cur-name', {}, r ? r.name : rec.code),
    ...(r ? r.countries.slice(0, 3).map((c) => el('span.gov-cur-iso', { title: typeof o.countryName === 'function' ? String([o.countryName(c)].flat()[0] || c) : c }, c)) : []),
    el(`span.gov-cur-rate${/kur yok|no rate/.test(rateBadge(rec.code, fx)) ? '.none' : ''}`, {}, extra || rateBadge(rec.code, fx))));
  };
  // bos grup cizilmez; DOM append(null) ekrana "null" yazar, bu yuzden eklemeyi kendisi yapar
  const addGroup = (title, recs) => { if (recs.length) listBox.append(el('div.gov-cur-group', {}, el('h5.gov-cur-group-title', {}, title), ...recs.map((r) => optRow(r)))); };
  function paintList() {
    listBox.replaceChildren();
    const q = st.q.trim();
    if (q) {
      const hits = searchCurrencies(q, { lang: lang(), ownerIso3: o.ownerIso3 || '', countryName: o.countryName || null, limit: 30 });
      const customs = (fx && Array.isArray(fx.custom) ? fx.custom : []).filter((c) => foldText(`${c.code} ${c.name} ${c.nameEn || ''} ${c.symbol || ''}`).includes(foldText(q)));
      for (const c of customs) listBox.append(optRow({ code: c.code }));
      for (const r of hits) listBox.append(optRow(r));
      if (o.allowFree !== false) {
        listBox.append(markWrite(el('button.btn.sm.ghost.gov-cur-free', { type: 'button', dataset: { field: 'gov.currency.custom' }, onclick: () => finish({ free: q }) },
          t('Serbest ad olarak yaz: "{q}" (kur ve dövizli borç kapalı kalır)', 'Write as a free name: "{q}" (exchange rates and foreign debt stay off)', { q }))));
      }
      if (!hits.length && !customs.length) listBox.prepend(el('p.gov-note', {}, t('Listede bulunamadı.', 'Not found in the list.')));
      return;
    }
    const own = currenciesOfCountry(o.ownerIso3 || '');
    const sug = suggestedCurrency(o.ownerIso3 || '', fx);
    const ordered = sug ? [sug, ...own.filter((c) => c.code !== sug.code)] : own;
    addGroup(t('Önerilen', 'Suggested'), ordered);
    const used = [...new Set([...(Array.isArray(o.used) ? o.used : []), ...Object.keys(isObj(fx) && isObj(fx.rates) ? fx.rates : {})])]
      .filter((c) => !ordered.some((x) => x.code === c)).sort().map((code) => ({ code }));
    addGroup(t('Komitede kullanılanlar', 'Used in the committee'), used);
    for (const r of CURRENCY_REGIONS) addGroup(label(r), CURRENCIES.filter((c) => c.region === r.key));
  }
  function paintNew() {
    const f = st.form || (st.form = { name: '', nameEn: '', symbol: '', code: '', codeTouched: false, rate: 1 });
    const err = el('p.gov-err', { hidden: true, role: 'alert' });
    const box = (field, value, max, aria, on) => {
      const n = el('input.input.gov-input', { type: 'text', maxLength: max, autocomplete: 'off', dataset: { field }, 'aria-label': aria });
      n.value = value;
      n.addEventListener('input', () => on(n.value));
      return n;
    };
    const codeBox = box('gov.currency.new.code', f.code, 3, t('Kod (üç büyük harf)', 'Code (three capital letters)'), (v) => { f.code = v.toUpperCase(); f.codeTouched = true; });
    const nameBox = box('gov.currency.new.name', f.name, 40, t('Ad (Türkçe)', 'Name (Turkish)'), (v) => {
      f.name = v;
      if (!f.codeTouched) { f.code = suggestCode(v, fx); codeBox.value = f.code; }
    });
    const rateVal = el('span.gov-loan-val', { dataset: { field: 'gov.currency.new.rate' } }, M.rateNumText(f.rate));
    const setRate = (v) => { f.rate = v; rateVal.textContent = M.rateNumText(v); };
    const rateRow = el('div.gov-steps.gov-stepper', {},
      el('span.gov-unit', {}, '1 $ ='),
      ST.stepButton({ field: 'gov.currency.new.rate.down', dir: -1, name: t('Kur', 'Rate'), icon: '−', onStep: (x) => { const n = rateStep(f.rate, -1, !!(x && x.big)); if (n === undefined) return false; setRate(n); return true; } }),
      rateVal,
      ST.stepButton({ field: 'gov.currency.new.rate.up', dir: 1, name: t('Kur', 'Rate'), icon: '+', onStep: (x) => { const n = rateStep(f.rate, 1, !!(x && x.big)); if (n === undefined) return false; setRate(n); return true; } }));
    const presets = el('div.gov-presets', { role: 'group', 'aria-label': t('Hazır kurlar', 'Ready rates') }, el('span.gov-presets-lab', {}, t('hazır:', 'ready:')),
      ...CUSTOM_RATE_PRESETS.map((v, i) => markLocal(el('button.gov-chip', { type: 'button', dataset: { field: `gov.currency.new.rate.${i}` }, onclick: () => setRate(v) },
        v === 1 ? t('= 1 $', '= 1 $') : M.rateNumText(v)))));
    listBox.replaceChildren(el('div.gov-cur-new', {},
      el('p.gov-note', {}, t('Kurgusal para komitenin uydurmasıdır; kuru sonradan kur tahtasından değişir.', 'A fictional currency is invented by the committee; its rate can change later on the rate board.')),
      el('label.gov-cell', {}, el('span.gov-cell-lab', {}, t('Ad (Türkçe)', 'Name (Turkish)')), nameBox),
      el('label.gov-cell', {}, el('span.gov-cell-lab', {}, t('Ad (İngilizce; boşsa Türkçe ad)', 'Name (English; empty uses the Turkish name)')), box('gov.currency.new.nameEn', f.nameEn, 40, t('Ad (İngilizce)', 'Name (English)'), (v) => { f.nameEn = v; })),
      el('label.gov-cell', {}, el('span.gov-cell-lab', {}, t('Simge (1-4 karakter)', 'Symbol (1-4 characters)')), box('gov.currency.new.symbol', f.symbol, 4, t('Simge', 'Symbol'), (v) => { f.symbol = v; })),
      el('label.gov-cell', {}, el('span.gov-cell-lab', {}, t('Kod', 'Code')), codeBox),
      el('div.gov-cell', {}, el('span.gov-cell-lab', {}, t('Kur', 'Exchange rate')), rateRow, presets),
      err,
      el('div.gov-loan-actions', {},
        markLocal(el('button.btn', { type: 'button', dataset: { field: 'gov.currency.new.back' }, onclick: () => { st.mode = 'list'; paint(); } }, t('Listeye dön', 'Back to the list'))),
        markWrite(el('button.btn.primary', {
          type: 'button', dataset: { field: 'gov.currency.new.ok' },
          onclick: () => {
            const name = f.name.trim();
            const code = f.code.trim().toUpperCase();
            const bad = !name ? t('Ad yazın.', 'Enter a name.')
              : !CODE_RE.test(code) ? t('Kod üç büyük harf olmalı.', 'The code must be three capital letters.')
                : currencyByCode(code) ? t('{c} gerçek bir paranın kodu; başka bir kod seçin.', '{c} is the code of a real currency; choose another code.', { c: code })
                  : customOf(fx, code) ? t('{c} kodlu kurgusal para zaten var.', 'A fictional currency with the code {c} already exists.', { c: code }) : '';
            if (bad) { err.hidden = false; err.textContent = bad; return; }
            finish({ custom: { code, name, nameEn: f.nameEn.trim() || name, ...(f.symbol.trim() ? { symbol: f.symbol.trim() } : {}), perUsd: f.rate } });
          },
        }, t('Oluştur ve seç', 'Create and choose'))))));
  }
  function paint() {
    body.replaceChildren();
    if (legacy) {
      const hit = matchCurrencyName(legacy);
      const rec = hit ? recordOf(hit, fx) : null;
      body.append(el('div.gov-cur-legacy', {},
        el('span', {}, t('Kayıtlı ad: {n} (kur yok)', 'Saved name: {n} (no rate)', { n: legacy })),
        rec ? markWrite(el('button.btn.sm.primary', { type: 'button', dataset: { field: 'gov.currency.adopt' }, onclick: () => finish({ code: hit }) },
          t('{n} ({c}) yap', 'Make it {n} ({c})', { n: rec.name, c: hit }))) : null));
    }
    if (st.mode === 'new') {
      body.append(listBox);
      paintNew();
      return;
    }
    body.append(el('div.gov-cur-top', {}, search,
      markLocal(el('button.btn.sm', { type: 'button', dataset: { field: 'gov.currency.new' }, onclick: () => { st.mode = 'new'; paint(); } }, t('+ Kurgusal para oluştur', '+ Create a fictional currency')))));
    body.append(listBox);
    paintList();
  }
  paint();
  return modal({
    title: o.title || t('Para birimi', 'Currency'), body, extraClass: 'gov-cur-modal', actions: [{ label: t('Kapat', 'Close'), value: null }], autoFocusInput: false,
    onOpen: (ctx) => { ctxRef = ctx; setTimeout(() => { try { (st.mode === 'new' ? body.querySelector('input') : search).focus(); } catch { /* odak verilemedi */ } }, 30); },
  });
}

