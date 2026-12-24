// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). "Takviye et" (docs/SPEC-v41.md 3.3): birlik panelinde ve coklu
// secimde dugme; kucuk pencerede uc hazir buyukluk, her birinin yaninda gelecek birim ve bedel. Plan shared/reinforce.js'ten (sunucu ayni
// plani yeniden kurar); kasa yetmezse uyarir, engellemez. Yalniz Kriz Masasi.
import { store } from './store.js';
import { op } from './api.js';
import { el, modal, toast } from './ui.js';
import { markWrite } from './offline.js';
import { registerUnitAction } from './unit-registry.js';
import { baseNamesOf, ownerName } from './gov-names.js';
import { itemTitle } from './render.js';
import { LOCALE, moneyText, currencyUnit } from './gov-model.js';
import { t } from '/shared/i18n.js';

const atDesk = () => store.isAdmin() && !store.isViewingAs();
const n = (v) => new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 }).format(v);
const SIZE_TEXT = { p25: () => t('+%25', '+25%'), p50: () => t('+%50', '+50%'), full: () => t('Eksikleri tamamla', 'Replace losses') };

// Bedelin satirlari: [{ text, short }] ("Türkiye öder: ₺1,2 Mr (kasa ₺40 Mr -> ₺38,8 Mr)"); short: kasa yetmiyor
export function costLines(plan, nameOf, unitOf = (c) => c) {
  const out = plan.payers.filter((p) => p.cost > 0 && !p.blank).map((p) => {
    const cur = unitOf(p.currency);
    const [a, b] = [moneyText(p.before, cur), moneyText(p.after, cur)];
    return {
      short: p.after < 0,
      // bedel kasanin yaninda cok kucukse iki tutar ayni yazilir: ok anlamsiz kalir
      text: a === b ? t('{o}: {c} (kasada {a} var)', '{o}: {c} (treasury holds {a})', { o: nameOf(p.owner), c: moneyText(p.cost, cur), a }) : t('{o}: {c} (kasa {a} → {b})', '{o}: {c} (treasury {a} → {b})', { o: nameOf(p.owner), c: moneyText(p.cost, cur), a, b }),
    };
  });
  const blank = plan.payers.filter((p) => p.blank).map((p) => ({ text: p.cost ? t('{o}: {c} (kasası boş, borca yazılır)', '{o}: {c} (its treasury is empty, added to its debt)', { o: nameOf(p.owner), c: moneyText(p.cost, unitOf(p.currency)) })
    : t('{o}: kasası boş, bedel düşülmez', '{o}: its treasury is empty, no cost is taken', { o: nameOf(p.owner) }), short: false }));
  if (!out.length && !blank.length) return [{ text: t('Bedelsiz: kasadan para düşmez', 'Free of charge: nothing leaves a treasury'), short: false }];
  out.push(...blank);
  for (const p of plan.payers) if (p.monthly > 0) out.push({ text: t('{o}: aylık gideri {v} artar', '{o}: its monthly cost rises by {v}', { o: nameOf(p.owner), v: moneyText(p.monthly, unitOf(p.currency)) }), short: false });
  if (plan.free) out.push({ text: t('{n} birim bedelsiz gelir', plan.free === 1 ? '{n} troop comes free of charge' : '{n} troops come free of charge', { n: n(plan.free) }), short: false });
  return out;
}

export async function openReinforce(ids) {
  if (!atDesk()) return;
  const [R, P] = await Promise.all([import('/shared/reinforce.js'), import('/shared/party-country.js')]);
  P.linkCountryNames(baseNamesOf);
  const items = ids.map((id) => store.rawItem(id)).filter((it) => R.canReinforce(it));
  if (!items.length) { toast(t('Seçimde takviye alabilecek birlik yok', 'No unit in the selection can be reinforced'), 'info'); return; }
  const list = items.map((it) => it.id);
  const fx = store.raw.session && store.raw.session.settings ? store.raw.session.settings.fx : null;
  const unitOf = (c) => (c ? currencyUnit(c, fx) : '');
  let plans = {};
  let size = 'p25';
  const cards = el('div.rf-sizes', { role: 'radiogroup', 'aria-label': t('Takviye büyüklüğü', 'Size of the reinforcement') });
  const cost = el('div.rf-cost', { role: 'status' });
  const hint = el('p.muted.small', {}, t('Bedeli ülke öder, askerler iş gücünden ayrılır. Büyüyen ordunun aylık gideri de artar.',
    'The country pays the cost and the soldiers leave the labour force. A larger army also costs more each month.'));
  const paint = () => {
    const plan = plans[size];
    cost.replaceChildren(...costLines(plan, ownerName, unitOf).map((x) => el(`p${x.short ? '.short' : ''}`, {}, x.text)));
    if (plan.payers.some((p) => !p.blank && p.after < 0)) cost.append(el('p.bat-warn', {}, t('Kasa yetmiyor: takviye yine gelir, kasa eksiye düşer.', 'The treasury is short: the reinforcement still comes and the treasury goes negative.')));
    hint.hidden = !plan.payers.some((p) => !p.blank || p.cost);
    for (const c of cards.children) c.classList.toggle('on', c.dataset.size === size);
  };
  // pencere acikken birlik ya da ulke degisirse plan yeniden kurulur
  const build = () => {
    plans = R.reinforcePlans(store.raw, list);
    if (!plans[size].count) size = R.REINFORCE_SIZES.map((s) => s.key).find((k) => plans[k].count) || 'p25';
    cards.replaceChildren(...R.REINFORCE_SIZES.map(({ key }) => {
      const { count } = plans[key];
      const input = el('input', { type: 'radio', name: 'rf-size', value: key, disabled: !count, dataset: { field: `rf.${key}` }, onchange: () => { size = key; paint(); } });
      input.checked = key === size;
      return el(`label.rf-size${count ? '' : '.none'}`, { dataset: { size: key } }, input, el('b', {}, SIZE_TEXT[key]()),
        el('span', {}, count ? t('+{n} birim', count === 1 ? '+{n} troop' : '+{n} troops', { n: n(count) })
          : key === 'full' ? t('çatışmada kaybı yok', 'no battle losses') : t('birlik çok küçük', 'the unit is too small')));
    }));
    paint();
  };
  build();
  // SPEC-v49 S-4: kaybi yalniz gemideki ucaklar olan secimde yeni gemi degil eksikler onerilir
  const { full } = plans;
  if (full.count && full.rows.every((r) => r.add.every((x) => !x.count))) { size = 'full'; for (const i of cards.querySelectorAll('input')) i.checked = i.value === size; paint(); }
  await modal({
    title: items.length === 1 ? t('Takviye: {u}', 'Reinforce: {u}', { u: itemTitle(items[0]) }) : t('Takviye: {n} birlik', 'Reinforce: {n} units', { n: items.length }),
    body: el('div.rf', {}, cards, cost, hint),
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Takviye et', 'Reinforce'), kind: 'primary',
        onClick: async () => {
          if (!plans[size].count) return false;
          let res;
          try { res = await op('unit:reinforce', { ids: list, size, stamp: plans[size].stamp }); } catch (e) { build(); throw e; }
          toast(t('Takviye geldi: +{n} birim', 'Reinforcements arrived: +{n}', { n: n(res && res.count ? res.count : plans[size].count) }), 'ok');
          return true;
        },
      },
    ],
  });
}

export function initReinforce() {
  registerUnitAction({
    id: 'reinforce', order: 125,
    build: ({ ids, items }) => {
      if (!atDesk() || !items.some((it) => it.type === 'marker' && it.factionId && it.status !== 'planned' && it.status !== 'destroyed' && (it.forces || []).some((x) => x && x.count > 0))) return null;
      return markWrite(el('button.btn.sm.zm-unit-btn', {
        type: 'button', dataset: { mselKey: 'unit-reinforce', field: 'unit-reinforce' }, title: t('Birliğe asker ve araç ekle; bedeli ülkesi öder', 'Add troops and vehicles; the country pays'),
        onclick: () => openReinforce(ids),
      }, el('span.zm-unit-btn-label', {}, t('Takviye et', 'Reinforce'))));
    },
  });
  // SPEC-v46 1: coklu secimde giderini odeyen ulke (tek birlikte panelin basinda kendi satiri var)
  registerUnitAction({
    id: 'payer', order: 126,
    build: ({ ids, items, place }) => {
      if (!atDesk() || place !== 'multi' || !items.some((it) => it.type === 'marker' && (it.forces || []).length)) return null;
      return markWrite(el('button.btn.sm.zm-unit-btn', {
        type: 'button', dataset: { mselKey: 'unit-payer', field: 'unit-payer' }, title: t('Giderini hangi ülke ödesin, ya da hiç kimse', 'Which country pays for them, or no one'),
        onclick: () => import('./army-cost.js').then((m) => m.openPayer(ids)),
      }, el('span.zm-unit-btn-label', {}, t('Giderini kim öder?', 'Who pays for it?'))));
    },
  });
}
