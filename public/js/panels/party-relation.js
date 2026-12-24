// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v24: iki tarafin iliskisi dort yazili dugmedir
// (docs/tasarim-v24/taraf-tasarim.md 7). Ayni parca pencere, kart ayrintisi ve Savas > Taraflar ve iliskileri icindir.
// Hicbir iliskinin rengi yoktur; secili olan cerceve ve kalin yaziyla ayrilir.
import { el } from '../ui.js';
import { label } from '/shared/i18n.js';
import { RELATIONS, DEFAULT_RELATION } from '/shared/units.js';

// id: dugmelerin data-field koku (kalici: yeniden cizimde odak esine doner) ve etiketin kimligi; name: gorunen ad; badges:
// rozet dugumleri; onPick(anahtar) yalniz degisince; write: dugmeyi saran islev (markWrite). Tek sekme duragi; oklar yalniz
// odagi gezdirir (her ok bir islem ve bir geri al adimi olmasin), tik, Enter ve Bosluk secer.
export function relationRow({ id, name, badges = [], value = DEFAULT_RELATION, onPick, write = (n) => n }) {
  const labelId = `${id.replace(/[^\w-]/g, '_')}-l`;
  const cur = RELATIONS.some((r) => r.key === value) ? value : DEFAULT_RELATION;
  const btns = RELATIONS.map((r, i) => write(el('button', {
    type: 'button', role: 'radio', 'aria-checked': r.key === cur ? 'true' : 'false', tabindex: r.key === cur ? '0' : '-1',
    dataset: { field: `${id}.${r.key}` },
    onclick: () => { if (r.key !== cur) onPick(r.key); },
    onkeydown: (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      btns[(i + step + btns.length) % btns.length].focus();
    },
  }, label(r))));
  return el('div.party-rel', {},
    el('span.party-rel-name', { id: labelId }, ...badges, el('span', {}, name)),
    el('div.party-seg', { role: 'radiogroup', 'aria-labelledby': labelId }, ...btns));
}
