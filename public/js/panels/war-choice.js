// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Denge ayarinda sayi yerine yazili secenekler (docs/SPEC-v41.md 0,
// "Savaşın ülkelere etkisi"). Secili olan cerceve ve kalin yaziyla ayrilir; renk yok (party-relation.js ile ayni gorunum).
import { el } from '../ui.js';
import { markWrite } from '../offline.js';
import { t } from '/shared/i18n.js';

export const IMPACT_CHOICES = Object.freeze([
  { value: 0, tr: 'Kapalı', en: 'Off' }, { value: 0.5, tr: 'Az', en: 'Low' }, { value: 1, tr: 'Hazır', en: 'Standard' }, { value: 2, tr: 'Çok', en: 'High' },
]);

// SPEC-v44 1.5: ikmali kesik birligin erime hizi
export const SIEGE_CHOICES = Object.freeze([
  { value: 0, tr: 'Kapalı', en: 'Off' }, { value: 0.5, tr: 'Yavaş', en: 'Slow' }, { value: 1, tr: 'Hazır', en: 'Standard' }, { value: 2, tr: 'Hızlı', en: 'Fast' },
]);

// Oklar yalniz odagi gezdirir (her ok bir islem olmasin); tik, Enter ve Bosluk secer. Listede olmayan deger (eski kayit) secili gorunmez
export function choiceButtons({ field, text, choices, value, onPick }) {
  const at = choices.findIndex((c) => Math.abs(c.value - value) < 1e-9);
  const btns = choices.map((c, i) => markWrite(el('button', {
    type: 'button', role: 'radio', 'aria-checked': i === at ? 'true' : 'false', tabindex: i === Math.max(0, at) ? '0' : '-1', dataset: { field: `${field}.${c.value}` },
    onclick: () => { if (i !== at) onPick(c.value); },
    onkeydown: (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      btns[(i + step + btns.length) % btns.length].focus();
    },
  }, t(c.tr, c.en))));
  return el('div.party-seg', { role: 'radiogroup', 'aria-label': text }, ...btns);
}
