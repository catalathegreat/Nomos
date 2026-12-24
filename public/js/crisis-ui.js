// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Hazir olaylarin ekrani (docs/SPEC-v42.md 1.6, 1.8): "Olay başlat"
// penceresi (olay karti, agirlik, ulkeler, "Ne olacak?"), Dunya bolumunde suren olaylarin kartlari, ulke durumunda suren olay seridi ve
// hazir guncellemenin ayni pencereyle secilen olaylari. Yalniz Kriz Masasi: liste (settings.crises) oteki izleyiciye hic gitmez.
// Onizleme sunucuyla ayni islevden (shared/crises-plan.js; gec yuklenir). Butun rakamlar komitenin kurgusudur.
import { store } from './store.js';
import { op } from './api.js';
import { el, clear, modal, toast, errorMessage } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { svgIcon } from './map.js';
import { t, pick, inLang } from '/shared/i18n.js';
import { joinBilingual } from '/shared/bulletin-text.js';
import { LEVELS } from '/shared/gov.js';
import { foldName } from '/shared/party-country.js';
import { CRISIS_KINDS, CRISIS_SIZES, CRISIS_WHY, crisisKind, crisisShare } from '/shared/crises.js';
import * as M from './gov-model.js';
import { moneyLabel, shortMoney, rateText, fxNow } from './fx-text.js';
import { ownerName, ownerColor, isDesk, govIcon, closeGovDialog } from './gov-names.js';
import { tieTargets } from './gov-ties.js';

const ROWS_MAX = 6; // onizlemede en cok bu kadar ulke
const CARDS_FIRST = 3; // Dunya bolumunde ilk bakista bu kadar suren olay
const NAMES_MAX = 5;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const settingsNow = () => (store.raw.session && store.raw.session.settings) || {};
export const crisesNow = () => { const { crises } = settingsNow(); return isDesk() && Array.isArray(crises) ? crises : []; };

// ---------------------------------------------------------------- simge ve metin

const ICONS = Object.freeze({
  oil: '<path d="M12 3.2c3.8 4.5 6 7.6 6 10.8a6 6 0 0 1-12 0c0-3.2 2.2-6.3 6-10.8z"/><path d="M9 14.3a3 3 0 0 0 2.6 3"/>',
  food: '<path d="M12 21V8.5M12 8.2c-1.6-1.5-1.6-3.6 0-5.7 1.6 2.1 1.6 4.2 0 5.7zM12 13.2c-3 0-4.7-1.6-4.7-4.6 3 0 4.7 1.6 4.7 4.6zM12 13.2c3 0 4.7-1.6 4.7-4.6-3 0-4.7 1.6-4.7 4.6zM12 18.4c-3 0-4.7-1.6-4.7-4.6 3 0 4.7 1.6 4.7 4.6zM12 18.4c3 0 4.7-1.6 4.7-4.6-3 0-4.7 1.6-4.7 4.6z"/>',
  epidemic: '<circle cx="12" cy="12" r="5"/><path d="M12 7V3M12 21v-4M7 12H3M21 12h-4M8.5 8.5L5.6 5.6M18.4 18.4l-2.9-2.9M15.5 8.5l2.9-2.9M5.6 18.4l2.9-2.9M10.8 3h2.4M10.8 21h2.4M3 10.8v2.4M21 10.8v2.4M10.4 11v.1M13.6 12.6v.1"/>',
  recession: '<path d="M4 19.5h16"/><path d="M5 5.5l4.5 4.5 3-3 6.5 8"/><path d="M14.8 15h4.2v-4.2"/>',
  strike: '<path d="M4 9.8v4.4h3l8.5 4V5.8L7 9.8z"/><path d="M18.3 9.2a4 4 0 0 1 0 5.6M8 14.5l1.3 5h2.4l-1-3.8"/>',
  route: '<circle cx="12" cy="5" r="2"/><path d="M12 7v13.5M8.5 10.5h7M5 13.5c.4 4 3.2 7 7 7s6.6-3 7-7M3.5 3.5l17 17"/>',
  disaster: '<path d="M3.5 11.5L12 4l8.5 7.5M5.5 10v10h13V10"/><path d="M12.8 8.5l-2.4 3.7h3.2l-2.4 3.6 1.2 4.2"/>',
  coup: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 16.8l-5.3 2.9 1.1-5.9-4.3-4.1 5.9-.8z"/>',
  currency: '<circle cx="9.5" cy="9.5" r="6"/><path d="M9.5 6.5v6M7.5 8.2h2.8a1.3 1.3 0 0 1 0 2.6H8.7M18.5 11.5v9M15.5 17.6l3 3 3-3"/>',
  exodus: '<circle cx="7.5" cy="7.5" r="2.7"/><path d="M2.8 18.5c.4-3.3 2.2-5.3 4.7-5.3s4.3 2 4.7 5.3M14.5 12h6.5M18 8.8l3.2 3.2-3.2 3.2"/>',
  aid: '<path d="M4.5 10.5V20h15v-9.5M3 6.8h18v3.7H3zM12 6.8V20M12 6.8C10.8 3.4 6.6 3 6.6 5.2c0 1.2 2.2 1.6 5.4 1.6zM12 6.8c1.2-3.4 5.4-3.8 5.4-1.6 0 1.2-2.2 1.6-5.4 1.6z"/>',
  boom: '<path d="M12 20v-8.5M12 14c0-3.9-2.6-6.2-7-6.2C5 11.7 7.6 14 12 14zM12 11.5c0-3.8 2.5-6.2 7-6.2 0 3.8-2.6 6.2-7 6.2zM6 20.5h12"/>',
});
export const crisisIcon = (key) => el('span.ico.gov-ico.cr-ico', {
  'aria-hidden': 'true',
  html: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[key] || ''}</svg>`,
});
export const crisisName = (key) => pick(crisisKind(key), 'label');
const sizeName = (size) => pick(CRISIS_SIZES[size - 1], 'label');
const worldName = () => t('Bütün dünya', 'The whole world');

const more = (names, max = NAMES_MAX) => (names.length > max ? t('{l} ve {n} ülke daha', '{l} and {n} more countries', { l: names.slice(0, max).join(', '), n: names.length - max }) : names.join(', '));
const targetNames = (c, max) => (c.targets.length ? more(c.targets.map((id) => ownerName(id) || t('artık yok', 'no longer exists')), max) : worldName());

// Haber cumleleri: bulten kutusuna konan kisa metin. Rakam ve agirlik yazilmaz; masa duzenler, kimin gorecegini secer ve kendi gonderir
const NEWS = Object.freeze({
  oil: ['Petrol fiyatları sıçradı. Petrol alan ülkeler pahalılıkla boğuşuyor, satan ülkelerin gelirleri artıyor.', 'Oil prices have jumped. Buyers struggle with rising costs while producers earn more.'],
  food: ['Gıda fiyatları hızla yükseliyor. Tarımı zayıf ülkelerde kıtlık kaygısı büyüyor.', 'Food prices are rising fast. Fears of famine grow where farming is weak.'],
  epidemic: ['Salgın yayılıyor. Hastaneler doldu, ekonomi yavaşlıyor.', 'An epidemic is spreading. Hospitals are full and the economy is slowing down.'],
  recession: ['Küresel durgunluk başladı. İhracat ve yatırımlar düşüyor, işsizlik artıyor.', 'A global recession has begun. Exports and investment are falling and unemployment is rising.'],
  strike: ['Büyük grev başladı. Üretim durdu, sokaklar hareketli.', 'A major strike has begun. Production has stopped and the streets are restless.'],
  route: ['Ticaret yolu kapandı. Gemiler limanlarda bekliyor, mallar gecikiyor.', 'The trade route is closed. Ships wait in port and goods are delayed.'],
  disaster: ['Doğal afet yaşandı. Yollar ve konutlar zarar gördü, yardım çalışmaları sürüyor.', 'A natural disaster has struck. Roads and housing are damaged and relief work continues.'],
  coup: ['Darbe girişimi yaşandı. Başkentte gerginlik sürüyor.', 'There has been a coup attempt. The capital remains tense.'],
  currency: ['Para birimi hızla değer kaybetti. Piyasalarda tedirginlik var.', 'The currency has lost value sharply. Markets are nervous.'],
  exodus: ['Göç dalgası başladı. Çok sayıda insan komşu ülkelere geçiyor.', 'A refugee wave has begun. Large numbers of people are crossing into neighbouring countries.'],
  aid: ['Dış yardım ulaştı. Para hazineye aktarıldı.', 'Foreign aid has arrived. The money has reached the treasury.'],
  boom: ['Bereketli bir yıl yaşanıyor. Üretim ve yatırım artıyor.', 'It is a boom year. Production and investment are rising.'],
});
// Oteki taslaklar gibi iki dilli: Turkce haberler, bos satir, Ingilizceleri (SPEC-v15 2)
export function crisisNews(starts) {
  store.view(); // gorunum onbellegi ekranin dilinde dolsun
  const say = (lang) => inLang(lang, () => starts.map((s) => `${s.targets.length ? targetNames(s) : t('Dünya', 'World')}: ${t(...NEWS[s.kind])}`).join('\n\n'));
  return joinBilingual(say('tr'), say('en'));
}

const pips = (size) => el('span.cr-size', {}, el('span.cr-pips', { 'aria-hidden': 'true' }, ...[1, 2, 3].map((i) => el(`i${i <= size ? '.on' : ''}`))), sizeName(size));

// Etki ne kadar surer: "Etkisi 6 ayda yarıya iner"
function lastsText(k) {
  if (!k.half) return t('Bir kez işlenir.', 'Applied once.');
  if (!settingsNow().gameDate) return t('Oyun tarihi yok: siz bitirene kadar sürer.', 'No game date: it lasts until you end it.');
  return t('Etkisi {n} ayda yarıya iner.', 'Its effect halves in {n} months.', { n: (k.half / 30).toLocaleString(M.LOCALE) });
}

// ---------------------------------------------------------------- islem

export async function startCrises(starts) {
  try {
    const r = await op('gov:crisis', { start: starts });
    const n = Math.max(0, ...((r && r.started) || []).map((x) => x.n));
    toast(t('{e} başladı: {n} ülke etkilendi. Ctrl+Z geri alır.', n === 1 ? '{e} started: {n} country affected. Ctrl+Z undoes it.' : '{e} started: {n} countries affected. Ctrl+Z undoes it.',
      { e: starts.map((s) => crisisName(s.kind)).join(', '), n }), 'ok', 12000, {
      slot: 'crisis', action: { label: t('Bülten yaz', 'Write a bulletin'), onClick: () => { closeGovDialog(); store.emit('bulletin:compose', crisisNews(starts)); } },
    });
    return true;
  } catch (e) {
    toast(errorMessage(e), 'error', 7000);
    return false;
  }
}
async function endCrisis(c) {
  try {
    await op('gov:crisis', { end: c.id });
    toast(t('{e} bitti. Ctrl+Z geri alır.', '{e} ended. Ctrl+Z undoes it.', { e: crisisName(c.kind) }), 'ok', undefined, { slot: 'crisis' });
  } catch (e) {
    toast(errorMessage(e), 'error', 6000);
  }
}

// ---------------------------------------------------------------- "Ne olacak?"

let PLAN = null; // shared/crises-plan.js: bag motorunu getirir, ilk gerektiginde yuklenir
export async function loadCrisisPlan() {
  if (!PLAN) PLAN = await import('/shared/crises-plan.js');
  return PLAN;
}

// Aylik net tam sayiya yuvarlanir, gelirin milyonda birinden kucugu (share: gelirin yuzdesi) sifirdir: dengede kurulan ulkede faizin kurusu
// "-€0,33" ya da "-€260" diye okunmasin (oteki ekranlar da yuvarlar)
const whole = (v, share) => (num(share) && Math.abs(share) < 1e-4 ? 0 : Math.round(v) || 0);
const signed = (text, up) => `${up ? '+' : '-'}${text}`;
// Bir ulkenin degisen gostergeleri: [{ key, label, from, to, up, good }]
export function effectParts(row, currency, fx, nextFx = fx) {
  const { before: a, after: b } = row;
  const out = [];
  const add = (key, label, from, to, up, good) => { if (from !== to) out.push({ key, label, from, to, up, good }); }; // yuvarlaninca ayni yazan deger gosterilmez
  const moved = (k, min) => num(a[k]) && num(b[k]) && Math.abs(b[k] - a[k]) >= min;
  const [r0, r1] = [rateText(currency, fx), rateText(currency, nextFx)];
  if (r0 !== r1) add('rate', t('Kur', 'Exchange rate'), r0, r1, false, false);
  if (moved('inflation', 0.05)) add('inflation', t('Enflasyon', 'Inflation'), M.percentText(a.inflation), M.percentText(b.inflation), b.inflation > a.inflation, b.inflation < a.inflation);
  if (moved('growth', 0.05)) add('growth', t('Büyüme', 'Growth'), M.percentText(a.growth), M.percentText(b.growth), b.growth > a.growth, b.growth > a.growth);
  if (moved('stability', 1)) add('stability', t('İstikrar', 'Stability'), M.levelLabel(LEVELS[a.stability].key), M.levelLabel(LEVELS[b.stability].key), b.stability > a.stability, b.stability > a.stability);
  if (moved('net', 1) && (a.share === null || b.share === null || Math.abs(b.share - a.share) >= 0.1)) add('net', t('Aylık net', 'Monthly net'), moneyLabel(whole(a.net, a.share), currency, fx), moneyLabel(whole(b.net, b.share), currency, fx), b.net > a.net, b.net > a.net);
  if (num(row.cash)) add('cash', t('Kasa', 'Treasury'), '', shortMoney(row.cash, currency, fx, { signed: true }), row.cash > 0, row.cash > 0);
  if (num(row.debt)) add('debt', t('Borç', 'Debt'), '', shortMoney(row.debt, currency, fx, { signed: true }), true, false);
  if (num(row.people)) add('people', t('Nüfus', 'Population'), '', signed(M.moneyText(Math.abs(row.people)), row.people > 0), row.people > 0, null);
  return out;
}

// starts: [{ kind, size, targets }]. Doner: { node, ok (en az bir ulkeye isler) }
export function crisisPreview(starts) {
  const box = el('div.cr-prev', { dataset: { part: 'preview' } });
  const note = (text, cls = '') => box.append(el(`p.cr-note${cls}`, {}, text));
  if (!PLAN) { note(t('Hesaplanıyor…', 'Calculating…')); return { node: box, ok: false }; }
  let r;
  try {
    r = PLAN.previewCrises(store.raw, starts);
  } catch (e) {
    console.error('[olay] onizleme hesaplanamadi', e);
    note(t('Önizleme hesaplanamadı; olay yine başlatılabilir.', 'The preview could not be calculated; the event can still be started.'));
    return { node: box, ok: true };
  }
  const { plan, rows } = r;
  const fx = fxNow();
  for (const x of plan.failed) note(t('{e} bu hâliyle hiçbir ülkeye işlemez: {w}.', '{e} would affect no country as it is: {w}.', { e: crisisName(x.kind), w: t(...CRISIS_WHY[x.why]) }), '.warn');
  if (plan.skipped.length) note(t('Bulunmayan ya da durumu girilmemiş {n} ülke atlanır.', '{n} countries that do not exist or have no status are skipped.', { n: plan.skipped.length }), '.warn');
  // Eski kartta bagli ekonomi kapalidir: olay o ulkeye sessizce islemiyordu. Ad ve acma yeri yazilir
  if (plan.off.length) note(t('Etkilenmez, bağlı ekonomisi kapalı: {l}. Ülkenin ekranında, aylık netin altındaki "Aç" düğmesiyle açılır.', 'Not affected, the linked economy is off: {l}. It is turned on with "Switch on" below the monthly net on the screen of the country.', { l: more(plan.off.map((id) => ownerName(id))) }), '.warn');
  for (const x of rows.slice(0, ROWS_MAX)) {
    const color = ownerColor(x.id);
    const parts = effectParts(x, (store.raw.govs[x.id] || {}).currency, fx, plan.fx);
    box.append(el('div.cr-eff', { dataset: { owner: x.id }, style: color ? { borderLeftColor: color } : undefined },
      el('span.cr-eff-name', {}, ownerName(x.id)),
      el('span.cr-eff-list', {}, ...(parts.length ? parts : [null]).map((p) => (p
        ? el(`span.cr-chg${p.good === null ? '' : p.good ? '.tone-good' : '.tone-bad'}`, { dataset: { key: p.key } }, el('span.cr-chg-lab', {}, p.label), p.from ? el('span.cr-chg-from', {}, p.from) : null,
          el('span.cr-chg-dir', { role: 'img', 'aria-label': p.up ? t('artar', 'rises') : t('düşer', 'falls') }, p.up ? '▲' : '▼'), el('b', {}, p.to))
        : el('span.cr-chg', {}, t('belirgin bir değişiklik yok', 'no clear change')))))));
  }
  if (rows.length > ROWS_MAX) note(t('ve {n} ülke daha', 'and {n} more countries', { n: rows.length - ROWS_MAX }));
  if (plan.again.length) note(t('{l} son altı ayda zaten değer yitirdi: bu kez etkisi daha küçük.', '{l} already lost value in the last six months: the effect is smaller this time.', { l: plan.again.join(', ') }));
  if (plan.floor.length) note(t('{l}: para krizlerinin toplam kaybı gerçek değerinin beşte dördünde durur, bu kriz ancak o sınıra kadar işler. Kurlar sekmesinde kuru yeniden belirleyince sınır baştan başlar.', '{l}: currency crises together take at most four fifths of the real value, so this one only goes up to that limit. Setting the rate again in the Exchange rates tab restarts the limit.', { l: plan.floor.join(', ') }));
  const hit = new Set(starts.filter((s) => s.kind === 'currency').flatMap((s) => s.targets));
  const shared = plan.codes.length ? rows.filter((x) => !hit.has(x.id) && plan.codes.includes((store.raw.govs[x.id] || {}).currency)).map((x) => ownerName(x.id)) : [];
  if (shared.length) note(t('Aynı parayı kullanıyor: {l}.', 'Uses the same currency: {l}.', { l: more(shared) }));
  const abroad = plan.moves.reduce((n, m) => (m.to === null ? n + m.n : n), 0);
  if (abroad) note(t('{n} kişi durumu girilmemiş ülkelere gider.', '{n} people go to countries without a status.', { n: M.moneyText(abroad) }));
  return { node: box, ok: plan.started.length > 0 };
}

// ---------------------------------------------------------------- pencere: olay, agirlik, ulkeler, ne olacak

// o: { owner (ulke penceresinden: o ulke secili gelir), onPick(start) (hazir guncelleme: baslatmaz, secimi verir) }
export function openCrisisDialog({ owner = '', onPick = null } = {}) {
  const st = { kind: '', size: 2, targets: owner ? [owner] : [] };
  let go = null;
  const start = () => {
    const k = crisisKind(st.kind);
    if (!k) return null;
    const targets = k.scope === 'all' ? [] : [...st.targets];
    return k.scope === 'pick' && !targets.length ? null : { kind: k.key, size: st.size, targets };
  };

  const press = (nodes, key) => nodes.forEach((n) => { const on = n.dataset.v === key; n.classList.toggle('on', on); n.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  const kinds = CRISIS_KINDS.map((k) => markLocal(el('button.cr-kind', {
    type: 'button', dataset: { field: `crisis.kind.${k.key}`, v: k.key }, 'aria-pressed': 'false', onclick: () => { st.kind = k.key; paint(); },
  }, crisisIcon(k.key), el('span.cr-kind-name', {}, pick(k, 'label')), el('span.cr-kind-desc', {}, pick(k, 'desc')))));
  const sizes = CRISIS_SIZES.map((s) => markLocal(el('button.cr-size-btn', {
    type: 'button', dataset: { field: `crisis.size.${s.size}`, v: String(s.size) }, 'aria-pressed': 'false', onclick: () => { st.size = s.size; paint(); },
  }, pips(s.size))));
  const about = el('p.cr-about', {}); // telefonda karttaki cumle yerine
  const lasts = el('span.cr-note', {});
  const find = el('input.input.cr-find', { type: 'search', dataset: { field: 'crisis.find' }, placeholder: t('Ülke ara', 'Find a country'), 'aria-label': t('Ülke ara', 'Find a country'), oninput: () => filter() });
  const grid = el('div.cr-countries', { role: 'group', 'aria-label': t('Ülkeler', 'Countries') });
  const hint = el('p.cr-note', {});
  const prev = el('div.cr-prev-host', { role: 'status' });
  const step = (text, ...nodes) => el('section.cr-step', {}, el('h4.cr-step-title', {}, text), ...nodes);
  const line = (text, ...nodes) => el('div.cr-line', {}, el('h4.cr-step-title', {}, text), ...nodes);
  const body = el('div.cr-form', {},
    step(t('Ne oluyor?', 'What happens?'), el('div.cr-kinds', { role: 'group', 'aria-label': t('Olay', 'Event') }, ...kinds), about),
    line(t('Ne kadar ağır?', 'How severe?'), el('div.cr-sizes', { role: 'group', 'aria-label': t('Ağırlık', 'Weight') }, ...sizes), lasts),
    el('section.cr-step', {}, line(t('Nerede?', 'Where?'), find), grid, hint),
    step(t('Ne olacak?', 'What will happen?'), prev));

  const world = markLocal(el('button.gov-chip.cr-country', { type: 'button', dataset: { field: 'crisis.to.all', v: '*' }, onclick: () => { st.targets = []; paint(); } }, svgIcon('globe'), worldName()));
  let chips = [];
  let listed = null;
  // Ulke yongalari yalniz liste degisince yeniden kurulur (pencere acikken baska masa ulke ekleyebilir)
  const list = () => {
    const all = tieTargets(store.raw, '').sort((a, b) => (b.id === owner) - (a.id === owner)); // acildigi ulke basta
    const sig = all.map((x) => x.id + x.name).join('|');
    if (sig === listed) return;
    listed = sig;
    const left = st.targets.filter((id) => all.some((x) => x.id === id));
    if (st.targets.length && !left.length) st.kind = ''; // secilen ulke kalmadi: secim kendiliginden "Bütün dünya" olmasin
    st.targets = left;
    if (all.length === 1) st.targets = [all[0].id];
    chips = all.map((x) => {
      const color = ownerColor(x.id);
      return markLocal(el('button.gov-chip.cr-country', {
        type: 'button', dataset: { field: `crisis.to.${x.id}`, v: x.id, name: x.name }, style: color ? { borderLeftColor: color } : undefined,
        onclick: () => { st.targets = st.targets.includes(x.id) ? st.targets.filter((id) => id !== x.id) : [...st.targets, x.id]; paint(); },
      }, x.name));
    });
    clear(grid).append(world, ...chips);
  };
  const filter = () => {
    const q = find.hidden ? '' : foldName(find.value);
    for (const c of chips) c.hidden = crisisKind(st.kind)?.scope === 'all' || (!!q && !foldName(c.dataset.name).includes(q));
  };
  const paint = () => {
    const k = crisisKind(st.kind);
    const scope = k ? k.scope : 'any';
    press(kinds, st.kind);
    press(sizes, String(st.size));
    about.textContent = k ? pick(k, 'desc') : '';
    lasts.textContent = k ? lastsText(k) : '';
    list();
    find.hidden = scope === 'all' || chips.length <= 12;
    filter();
    world.hidden = scope === 'pick';
    const all = scope === 'all' || (scope === 'any' && !st.targets.length);
    for (const c of [world, ...chips]) {
      const on = c === world ? all : !all && st.targets.includes(c.dataset.v);
      c.classList.toggle('on', on);
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    hint.textContent = !chips.length ? t('Önce bir ülkenin durumunu kurun: olaylar ülkelerin ekonomisini ve halkını etkiler.', 'First set up the status of a country: events affect the economy and people of countries.')
      : scope === 'pick' && !st.targets.length ? t('En az bir ülke seçin.', 'Choose at least one country.') : '';
    hint.hidden = !hint.textContent;
    const s = start();
    const p = s && chips.length ? crisisPreview([s]) : null;
    clear(prev).append(p ? p.node : el('p.cr-note', {}, t('Olayı ve ülkeyi seçince etkisi burada yazar.', 'Choose the event and the country to see the effect here.')));
    if (go) go.disabled = !s || (!onPick && !(p && p.ok));
  };

  const off = store.on('change', (d) => { if (!d || !d.meta) paint(); });
  loadCrisisPlan().then(paint, (e) => toast(errorMessage(e), 'error'));
  return modal({
    title: onPick ? t('Yayınla başlayacak olay', 'Event that starts with the update') : t('Olay başlat', 'Start an event'),
    body, wide: true, extraClass: 'cr-modal', autoFocusInput: false,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      { label: onPick ? t('Ekle', 'Add') : t('Başlat', 'Start'), kind: 'primary', onClick: async () => {
        const s = start();
        if (!s) return false;
        if (onPick) { onPick(s); return true; }
        return startCrises([s]);
      } },
    ],
    onOpen: ({ box }) => {
      const [cancel, ok] = box.querySelectorAll('.modal-foot button');
      cancel.dataset.field = 'crisis.cancel';
      ok.dataset.field = 'crisis.ok';
      go = onPick ? ok : markWrite(ok);
      paint();
    },
  }).finally(off);
}

// ---------------------------------------------------------------- Dunya bolumu, ulke penceresi, hazir guncelleme

let showAll = false;
// Dunya bolumundeki parca: dugme ve (varsa) suren olaylarin kartlari. onToggle: bolumu yeniden cizer
export function crisisWorld(onToggle) {
  const list = [...crisesNow()].reverse();
  const date = settingsNow().gameDate;
  const shown = showAll ? list : list.slice(0, CARDS_FIRST);
  return el('div.cr-world', { dataset: { part: 'crises' } },
    markWrite(el('button.btn.sm.cr-start', { type: 'button', dataset: { field: 'world.crisis' }, onclick: () => openCrisisDialog() }, govIcon('alert'), t('Olay başlat', 'Start an event'))),
    ...shown.map((c) => {
      const left = Math.round(crisisShare(c, date) * 100);
      const name = crisisName(c.kind);
      return el('div.cr-card', { dataset: { crisis: c.id, kind: c.kind } }, crisisIcon(c.kind),
        el('span.cr-card-text', {}, el('span.cr-card-name', {}, name, pips(c.size)), el('span.cr-card-where', { title: targetNames(c, 99) }, targetNames(c, 3))),
        markWrite(el('button.btn.sm.ghost', { type: 'button', dataset: { field: `world.crisis.end.${c.id}` }, 'aria-label': t('{e}: bitir', '{e}: end', { e: name }), onclick: () => endCrisis(c) }, t('Bitir', 'End'))),
        el('span.gov-bar.cr-left', { role: 'img', title: t('Kalan etki: {p}', 'Effect left: {p}', { p: M.percentText(left) }), 'aria-label': t('Kalan etki: {p}', 'Effect left: {p}', { p: M.percentText(left) }) }, el('i', { style: { width: `${left}%` } })));
    }),
    list.length > CARDS_FIRST ? markLocal(el('button.btn.sm.ghost', { type: 'button', dataset: { field: 'world.crisis.more' }, 'aria-expanded': showAll ? 'true' : 'false', onclick: () => { showAll = !showAll; onToggle(); } },
      showAll ? t('Daha az göster', 'Show fewer') : t('Bütün olaylar ({n})', 'All events ({n})', { n: list.length }))) : null);
}

// Ulke durumunda bu ulkeye dokunan suren olaylar (SPEC-v50: katilan ulkeden kalan payi surenler de); yoksa null
export function crisisStrip(owner) {
  const { model } = (store.raw.govs || {})[owner] || {};
  const on = new Set((model && model.mix ? model.mix : []).flatMap((m) => Object.keys(m.on)));
  const mine = crisesNow().filter((c) => !c.targets.length || c.targets.includes(owner) || on.has(c.id));
  if (!mine.length) return null;
  return el('div.gov-strip.tone-warn', { role: 'note', dataset: { part: 'crises' } }, govIcon('alert', 'gov-strip-ico'), el('span.gov-strip-name', {}, t('Süren olaylar', 'Ongoing events')),
    ...mine.slice(-4).map((c) => el('span.cr-mini', {}, crisisIcon(c.kind), crisisName(c.kind), pips(c.size))), mine.length > 4 ? el('span.gov-strip-note', {}, `+${mine.length - 4}`) : null);
}

// Hazir guncellemenin bir olayi: "Petrol şoku · Ağır · Bütün dünya". onRemove verilirse "Çıkar" dugmesi
export function crisisRow(s, onRemove = null) {
  const name = crisisName(s.kind);
  return el('div.cr-card.flat', { role: 'listitem', dataset: { kind: s.kind } }, crisisIcon(s.kind),
    el('span.cr-card-text', {}, el('span.cr-card-name', {}, name, pips(s.size)), el('span.cr-card-where', {}, targetNames(s))),
    onRemove ? el('button.btn.sm.ghost', { type: 'button', 'aria-label': t('Çıkar: {name}', 'Remove: {name}', { name }), onclick: onRemove }, t('Çıkar', 'Remove')) : null);
}
