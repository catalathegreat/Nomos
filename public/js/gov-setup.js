// Zorby Map: kurgusal Model BM kriz haritasi. Ulke durumu kart yokken: dort adimli kurulum (docs/SPEC-v39.md 7.1, SPEC-v42.md 2). 1) Para
// birimi: sahip ulkenin parasi secili gelir ("Türk lirası ₺ · 1 $ = 40 ₺"), "Değiştir" seciciyi acar; devlet ogesinde "Kurgusal para oluştur".
// 2) Ulke tipi x buyukluk: v38'in uc hazir profil karti (gov.profile.<p>) tip secer, buyukluk cipleri Kucuk / Orta / Buyuk. 3) Kim oynuyor:
// adi tutan taraf secili gelir. 4) Ince ayar: alti ana gosterge adimlayiciyla. "Bitti" tek gov:setup gonderir (tek geri al adimi). Her adim
// atlanabilir: dogrudan "Bitti" orta gelirli, orta buyuklukte, sahip ulkenin parasiyla kurar. "Boş başla" ve "Excel'den al" kalir. Butun degerler
// komitenin kurgusal baslangicidir. SPEC-v43 2.1: verisi olan ulkede ilk kart "Gerçek veri"dir ve secili gelir (parcalari gov-real-ui.js cizer);
// o secimde buyukluk ve ince ayar yerine bos alan anahtari ve acilis degerleri durur. Zararsiz kod.
import { el } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { t } from '/shared/i18n.js';
import { LEVELS, levelIndex } from '/shared/gov.js';
import * as M from './gov-model.js';
import * as ST from './gov-stepper.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);

// Kurulumun durumu (pencere boyunca): { cur: kod | '' | null (null: oneri), custom: yeni kurgusal paranin tanimi | null ("Bitti" ile kartla
// ayni islemde olusur), kind, size, tune: {}, party: taraf kimligi | '' (kimse) | null (null: adi tutan taraf), all: butun taraflar acik,
// fill: resmi degeri olmayan alanlar (gov-real-ui.js FILL_MODES) }
export function newSetupState() {
  return { cur: null, custom: null, kind: '', size: '', tune: {}, party: null, all: false, fill: 'cash' };
}

// Adimin secimleriyle kurulum yamasi. cur: secili kod ('' para birimsiz); perUsd: o kodun kuru (oturumda ya da baslangic kuru)
export function setupPatchOf(st, { cur = '', perUsd = null } = {}) {
  return M.setupPatch({ kind: st.kind || 'middle', size: st.size || 'm', currency: cur || '', perUsd, tune: st.tune });
}

// Ince ayar adimi (yeni deger ya da undefined)
function tuneStep(def, view, dir, big) {
  const v = view[def.key];
  if (def.kind === 'level') {
    const i = levelIndex(v) + (dir > 0 ? 1 : -1);
    return i >= 0 && i < LEVELS.length ? LEVELS[i].key : undefined;
  }
  if (!num(v)) return undefined;
  if (def.kind === 'money') return M.stepValue('money', v, dir, { min: 0, max: null, step: 0.05, big: 0.25, scaled: true }, { big });
  return M.stepValue('percent', v, dir, { min: def.min, max: def.max, step: def.step, big: def.big, scaled: false }, { big });
}

function tuneText(def, v, unit) {
  if (def.kind === 'level') return M.levelLabel(v);
  if (def.kind === 'money') return M.moneyText(v, unit);
  return M.percentText(v);
}

// Kurulum ekrani. o: { head (baslik dugumu), st (newSetupState), curLine: { text, note } (secili paranin satiri), isState,
// real: { card, on, fill, start } (gov-real-ui.js dugumleri) | null, kind (gecerli tip), note (tip adiminin notu),
// unit (secili paranin gosterimi), perUsd, cur, player ("Kim oynuyor?" dugumu), onCur(), onChange(), onDone(), alt ([dugum]: oteki yollar), busy }
export function setupScreen(o) {
  const st = o.st;
  const real = o.real && o.real.on ? o.real : null;
  const patch = setupPatchOf(st, { cur: o.cur, perUsd: o.perUsd });
  const view = M.setupView(patch);
  const out = [o.head];
  out.push(el('div.gov-quick', {}, o.icon ? o.icon('flag', 'gov-quick-ico') : null,
    el('div.gov-quick-text', {},
      el('h4.gov-quick-title', {}, t('Bu ülke nasıl başlasın?', 'How should this country start?')),
      el('p', {}, t('Her adım atlanabilir; "Bitti" ile ülke durumu oluşur ve bağlı ekonomi açılır.',
        'Every step can be skipped; "Done" creates the country status and switches the linked economy on.')))));
  // 1. para birimi
  out.push(el('section.gov-setup-step', { dataset: { step: '1' } },
    el('h5.gov-setup-title', {}, t('1. Para birimi', '1. Currency')),
    el('div.gov-setup-cur', {},
      el('span.gov-setup-cur-text', {}, o.curLine.text),
      o.curLine.note ? el('span.gov-presets-note', {}, o.curLine.note) : null,
      markLocal(el('button.btn.sm', { type: 'button', dataset: { field: 'gov.setup.cur' }, onclick: () => o.onCur() },
        o.isState && !o.cur ? t('Kurgusal para oluştur', 'Create a fictional currency') : t('Değiştir', 'Change'))))));
  // 2. tip x buyukluk
  const kinds = el('div.gov-profiles', { role: 'group', 'aria-label': t('Ülke tipi', 'Country type') }, o.real ? o.real.card : null, ...M.START_PROFILES.map((p) => profileCard(o, p)));
  const sizes = el('div.gov-presets.gov-setup-sizes', { role: 'group', 'aria-label': t('Büyüklük', 'Size') }, el('span.gov-presets-lab', {}, t('büyüklük:', 'size:')),
    ...M.SETUP_SIZES.map((sz) => {
      const on = (st.size || 'm') === sz.key && !!(st.size || o.kind);
      return markLocal(el(`button.gov-chip${on ? '.on' : ''}`, {
        type: 'button', dataset: { field: `gov.setup.size.${sz.key}` }, 'aria-pressed': on ? 'true' : 'false',
        onclick: () => { st.size = sz.key; st.tune = {}; o.onChange(); },
      }, t('{s} · {n} kişi', '{s} · {n} people', { s: sz.label, n: M.moneyText(sz.pop) })));
    }));
  out.push(el('section.gov-setup-step', { dataset: { step: '2' } },
    el('h5.gov-setup-title', {}, t('2. Ülke tipi ve büyüklük', '2. Country type and size')), o.note ? el('p.gov-note', { dataset: { part: 'real-note' } }, o.note) : null, kinds, real ? real.fill : sizes,
    real ? null : el('p.gov-note', {}, t('Seçim yaklaşık 60 alanı birbirine uygun doldurur: nüfus, GSYİH, gelir ve gider, kasa, borç, ticaret, ücretler, iş gücü, yaş yapısı, faiz, gümrük, sağlık ve dereceler.',
      'The choice fills about 60 fields consistently: population, GDP, income and spending, treasury, debt, trade, wages, workforce, age structure, interest, tariffs, health and levels.'))));
  // 3. kim oynuyor
  out.push(el('section.gov-setup-step', { dataset: { step: 'player' } }, el('h5.gov-setup-title', {}, t('3. Kim oynuyor?', '3. Who plays it?')), o.player));
  // 4. ince ayar
  const rows = real ? [] : M.SETUP_TUNE.map((def) => {
    const v = view[def.key];
    const name = def.label;
    return el('div.gov-setup-tune', { dataset: { tune: def.key } },
      el('span.gov-mrow-lab', {}, name),
      el('span.gov-setup-val', {}, tuneText(def, v, o.unit)),
      el('div.gov-steps', {}, ...[-1, 1].map((dir) => ST.stepButton({
        field: `gov.setup.tune.${def.key}.${dir < 0 ? 'down' : 'up'}`, dir, name, icon: dir < 0 ? '−' : '+',
        disabled: tuneStep(def, view, dir, false) === undefined,
        onStep: (x) => {
          const n = tuneStep(def, M.setupView(setupPatchOf(st, { cur: o.cur, perUsd: o.perUsd })), dir, !!(x && x.big));
          if (n === undefined) return false;
          if (def.key === 'gdp') st.tune = { gdp: n }; // GSYIH'ye bagli tutarlar yeniden hesaplanir
          else st.tune = { ...st.tune, [def.key]: n };
          o.onChange();
          return true;
        },
      }))));
  });
  if (real) out.push(el('section.gov-setup-step', { dataset: { step: '3' } }, el('h5.gov-setup-title', {}, t('4. Böyle başlayacak', '4. It will start like this')), real.start));
  else out.push(el('section.gov-setup-step', { dataset: { step: '3' } },
    el('h5.gov-setup-title', {}, t('4. İnce ayar', '4. Fine tuning')), el('div.gov-setup-tunes', {}, ...rows),
    el('p.gov-note', {}, o.perUsd || !o.cur ? t('Örnek başlangıç; istediğiniz gibi değiştirin.', 'A sample start; change it as you like.')
      : t('Örnek başlangıç; kur olmadığı için tutarlar USD ölçeğinde.', 'A sample start; amounts are on a USD scale because there is no rate.'))));
  out.push(el('div.gov-actions.gov-setup-done', {},
    markWrite(el('button.btn.primary', { type: 'button', dataset: { field: 'gov.setup.done' }, disabled: !!o.busy, onclick: () => o.onDone() },
      t('Bitti: ülkeyi kur', 'Done: set up the country')))));
  out.push(el('div.gov-start-alt', {}, ...o.alt));
  return out;
}

// Profil karti (tip secimi): simge, ad, tek cumle, kucuk onizleme. Dokununca tip secilir (buyukluk secilmediyse orta).
function profileCard(o, p) {
  const st = o.st;
  const pv = M.profilePreview(p.key);
  const lvl = M.levelLabel(pv.stability);
  const flow = pv.dir === 'up' ? t('kasa büyür', 'treasury grows') : pv.dir === 'down' ? t('kasa erir', 'treasury drains') : t('kasa dengede', 'treasury balanced');
  const on = (st.kind || o.kind) === p.key;
  const aria = [p.label, p.desc, t('İstikrar: {v}', 'Stability: {v}', { v: lvl }), flow].join(', ');
  return markLocal(el(`button.gov-profile${on ? '.on' : ''}`, {
    type: 'button', dataset: { field: `gov.profile.${p.key}`, profile: p.key }, 'aria-label': aria, 'aria-pressed': on ? 'true' : 'false',
    onclick: () => { st.kind = p.key; if (!st.size) st.size = 'm'; st.tune = {}; o.onChange(); },
  },
  el('span.gov-profile-top', { 'aria-hidden': 'true' }, o.icon ? o.icon(p.icon, 'gov-profile-ico') : null, el('span.gov-profile-name', {}, p.label)),
  el('span.gov-profile-desc', { 'aria-hidden': 'true' }, p.desc),
  el('span.gov-profile-preview', { 'aria-hidden': 'true' },
    el('span.gov-profile-stat', {}, o.icon ? o.icon('shield') : null, o.meter ? o.meter(pv.stability, pv.tone) : null, el('span', {}, lvl)),
    el('span.gov-profile-stat', {}, o.icon ? o.icon('coin') : null, o.arrow ? o.arrow(pv.dir) : null, el('span', {}, flow)))));
}
