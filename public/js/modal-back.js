// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 D-10: dokunmatik ekranda geri tusu (ya da kenardan kaydirma) acik
// pencereyi kapatir, siteden cikarmaz. ui.js modal() yalniz dokunmatikte yukler. Yalniz pencereler: alt cubuk ve paneller icin geri tusuna
// dokunulmaz (Kasim karari).
// Her acik pencereye gecmiste bir adim duser; adimin kacinci oldugu history.state'te durur (adres degismez). Pencere baska yolla kapaninca
// adim geri alinir. Gecmis islemleri sirayla ve pencereler durulunca yapilir: biri kapanip oteki acilirken gecmis hic oynamaz.
import { pageLeaving } from './leaving.js';

const KEY = 'zmModal';
const stack = []; // acik pencerelerin kapatma istegi, en ustteki sonda
const read = () => Number(history.state && history.state[KEY]) || 0;
let depth = read(); // gecmisteki adim sayisi (sayfa pencere acikken yenilendiyse adim durur)
let pending = 0; // bizim istedigimiz geri gidis suruyor
let timer = 0;

const later = () => { timer ||= setTimeout(sync, 0); };
function sync() {
  timer = 0;
  if (pending || pageLeaving()) return;
  while (depth < stack.length) history.pushState({ ...history.state, [KEY]: ++depth }, '');
  if (depth > stack.length) {
    pending = setTimeout(() => { pending = 0; depth = read(); }, 1000); // olay gelmezse takilip kalmasin
    history.go(stack.length - depth);
  }
}

addEventListener('popstate', () => {
  const was = depth;
  depth = read();
  if (pending) { clearTimeout(pending); pending = 0; later(); return; }
  if (depth < was) {
    // yenilemeden kalan adim: kullanici cikmak istiyordu, ikinci kez bastirma
    if (!stack.length) { history.back(); return; }
    for (let n = was - depth; n > 0 && stack.length; n--) {
      const dismiss = stack[stack.length - 1];
      dismiss();
      if (stack.includes(dismiss)) break; // kapanmayi reddetti (yazilan kaybolmasin, islem suruyor): adim yeniden eklenir
    }
  }
  later();
});

// Acilan pencere; doner: pencere kapaninca cagrilacak islev
export function trackModal(dismiss) {
  const entry = () => dismiss();
  stack.push(entry);
  later();
  return () => {
    const i = stack.indexOf(entry);
    if (i >= 0) { stack.splice(i, 1); later(); }
  };
}
