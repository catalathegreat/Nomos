// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz arayuz kodu). Buyuk sayinin okunur hali, kutunun altinda ve yazarken (docs/SPEC-v47.md D2):
// uzun sayida basamak sayilmaz. Kutu degismez; ekran okuyucu kutunun kendisini okur.
import { el } from './ui.js';
import { fmtNum } from './unit-text.js';
import { moneyText, parseAmountText, parseCount } from './gov-model.js';
export { parseCount };

const BIG = 10000;

// Birlik, esir: "60000" -> "60.000"
export function bigCount(text) {
  const n = parseCount(text);
  const shown = n !== null && n >= BIG ? fmtNum(Math.round(n)) : '';
  return shown === String(text).trim() ? '' : shown; // kutuda zaten boyle yaziyor
}

// Tam sayi kutusu (v49 F-1). type="number" kutusu "60.000"i 60, "1.200.000"i 1 okuyordu; metin kutusunu parseCount okur. Telefonda yine rakam
// klavyesi cikar, yukari ve asagi ok yine birer artirir (min ve max icinde).
export function countBox(sel, attrs = {}) {
  const box = el(sel, { ...attrs, type: 'text', inputmode: 'numeric', autocomplete: 'off', size: '8' }); // size: genisligi verilmeyen yerde satiri doldurmasin
  box.addEventListener('keydown', (e) => {
    const by = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    if (!by || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    const edge = (k, none) => { const v = box.getAttribute(k); return v === null || v === '' ? none : Number(v); };
    const next = Math.min(edge('max', Infinity), Math.max(edge('min', 0), Math.round(parseCount(box.value) || 0) + by));
    if (String(next) === box.value) return;
    box.value = String(next);
    for (const ev of ['input', 'change']) box.dispatchEvent(new Event(ev, { bubbles: true }));
  });
  return box;
}

// Tutar: "1200000000" -> "= ₺1,2 Mr" (bir milyondan kucukse binlik ayracli)
export function bigMoney(unit = '') {
  return (text) => {
    const n = parseAmountText(String(text ?? ''));
    return n === null || Math.abs(n) < BIG ? '' : `= ${moneyText(n, unit)}`;
  };
}

// box'in altina konacak satir; show(kutu metni) -> yazi ya da ''. Kutuyu betik de degistiriyorsa zmPaint() yeniler
export function numEcho(box, show = bigCount) {
  const out = el('span.num-echo', { 'aria-hidden': 'true' });
  const paint = () => { out.textContent = show(box.value); };
  for (const ev of ['input', 'change']) box.addEventListener(ev, paint);
  out.zmPaint = paint;
  paint();
  return out;
}

// Kutu ve okunur hali tek parca (kendi yerinde duran kutular icin)
export const withEcho = (box, show) => el('span.num-box', {}, box, numEcho(box, show));
