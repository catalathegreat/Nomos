// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz masa oyunu). Pencere acikken bildirimin yeri (SPEC-v48 A1).
// CSS'in verdigi yer (base.css: dar ekranda en ust, genis ekranda sol alt) pencerenin basligina, alt dugmelerine ya da pencere icindeki
// sekmelere, eylem satirina ve odaktaki kutuya degiyorsa bildirim bos bir yere tasinir: pencerenin ustu, alti, yoksa icerik alaninda ilk bos
// aralik. Pencere hic oynamaz. Gecerli yer korunur: bildirim kendiliginden gezinmez. Olcu yalniz pencere ve bildirim birlikte varken alinir.
export const GAP = 8;
const LEAST = 48; // bundan dar araliga bildirim sigmaz
const KEEP = '[role="tablist"], .gov-loan-actions, .gov-setup-done, .gov-many-foot, .btn.primary, .btn.danger';

// need: bildirim yigininin dogal boyu; view { top, bottom, width }: gorunen alan (telefonda klavyenin ustu); box, head, foot, keep: dikdortgenler.
// Doner: { top, left, right, max } (max yalniz hicbir aralik yetmezse: yigin o boyda kendi icinde kayar)
export function toastSpot({ need, view, box, head = null, foot = null, keep = [] }) {
  const out = { left: 2 * GAP, right: 2 * GAP };
  const within = { left: Math.max(GAP, box.left + GAP), right: Math.max(GAP, view.width - box.right + GAP) };
  const lo = Math.max(head ? head.bottom : box.top, view.top);
  const hi = Math.min(foot ? foot.top : box.bottom, view.bottom);
  const inside = [];
  let at = lo;
  for (const r of [...keep].sort((a, b) => a.top - b.top)) {
    if (r.bottom <= lo || r.top >= hi) continue;
    if (r.top > at) inside.push([at, r.top, within]);
    at = Math.max(at, r.bottom);
  }
  if (hi > at) inside.push([at, hi, within]);
  const slots = [[view.top, box.top, out], [box.bottom, view.bottom, out], ...inside].map(([a, b, side]) => ({ top: a + GAP, size: b - a - 2 * GAP, ...side }));
  const fit = slots.find((s) => s.size >= need);
  if (fit) return { top: fit.top, left: fit.left, right: fit.right, max: 0 };
  const widest = slots.reduce((a, b) => (b.size > a.size ? b : a));
  const s = widest.size >= LEAST || !head ? widest : { top: lo + GAP, size: hi - lo - 2 * GAP, ...within };
  return { top: s.top, left: s.left, right: s.right, max: Math.max(LEAST, s.size) };
}

const cross = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const rectOf = (n) => { const r = n ? n.getBoundingClientRect() : null; return r && r.width > 0 && r.height > 0 ? r : null; };

export function installToastPlace({ doc = document, win = window } = {}) {
  const root = doc.getElementById('toast-root');
  const modals = doc.getElementById('modal-root');
  if (!root || !modals || typeof win.ResizeObserver !== 'function') return null;
  const vv = win.visualViewport;
  let last = null; // { box, width, spot }: bu pencerede, bu ekran genisliginde secilen yer
  let queued = false;

  const write = (s) => {
    const css = s ? {
      top: `${Math.round(s.top)}px`, bottom: 'auto', left: `${Math.round(s.left)}px`, right: `${Math.round(s.right)}px`, maxWidth: 'none', alignItems: 'center',
      maxHeight: s.max ? `${Math.floor(s.max)}px` : '', overflowY: s.max ? 'auto' : '',
    } : { top: '', bottom: '', left: '', right: '', maxWidth: '', alignItems: '', maxHeight: '', overflowY: '' };
    for (const [k, v] of Object.entries(css)) if (root.style[k] !== v) root.style[k] = v;
  };
  const viewNow = () => {
    const top = vv ? vv.offsetTop : 0;
    return { top, bottom: top + (vv ? vv.height : win.innerHeight), width: doc.documentElement.clientWidth };
  };

  function place() {
    queued = false;
    const top = modals.lastElementChild;
    const box = top ? top.querySelector('.modal') : null;
    if (!box || !root.childElementCount) { last = null; write(null); return; }
    const view = viewNow();
    const inner = (sel) => rectOf([...box.children].find((c) => c.classList.contains(sel)));
    const head = inner('modal-head');
    const foot = inner('modal-foot');
    const active = doc.activeElement;
    const field = active && box.contains(active) && active.matches('input, textarea, select') ? [active] : [];
    const keep = [...box.querySelectorAll(KEEP), ...field].filter((n) => !n.closest('.modal-head, .modal-foot')).map(rectOf).filter(Boolean);
    const free = () => {
      const r = rectOf(root);
      return !r || (r.top >= view.top && r.bottom <= view.bottom && ![head, foot, ...keep].some((x) => x && cross(r, x)));
    };
    if (last && last.box === box && last.width === view.width && !last.spot.max) { write(last.spot); if (free()) return; }
    write(null);
    last = null;
    if (free()) return;
    // yigin once pencerenin icindeki genislikte olculur: dar yerde metin daha cok satira kirilir
    const r = rectOf(box);
    write({ top: 0, left: Math.max(GAP, r.left + GAP), right: Math.max(GAP, view.width - r.right + GAP), max: 0 });
    const spot = toastSpot({ need: root.offsetHeight, view, box: r, head, foot, keep });
    last = { box, width: view.width, spot };
    write(spot);
  }
  const schedule = () => {
    if (queued) return;
    queued = true;
    win.requestAnimationFrame(place);
  };

  const sizes = new win.ResizeObserver(schedule);
  const inner = new win.MutationObserver(schedule); // pencerenin boyu ayniyken icerik degisir (sekme, yeni satir): dugme bildirimin altina kayabilir
  const watch = () => {
    sizes.disconnect();
    inner.disconnect();
    sizes.observe(root);
    const box = modals.lastElementChild && modals.lastElementChild.querySelector('.modal');
    if (box && root.childElementCount) {
      for (const n of [box, ...box.children]) sizes.observe(n);
      inner.observe(box, { childList: true, subtree: true });
    }
    schedule();
  };
  const mo = new win.MutationObserver(watch);
  mo.observe(root, { childList: true });
  mo.observe(modals, { childList: true });
  for (const ev of ['scroll', 'focusin', 'animationend', 'toggle']) modals.addEventListener(ev, schedule, { capture: true, passive: true });
  win.addEventListener('resize', schedule);
  if (vv) { vv.addEventListener('resize', schedule); vv.addEventListener('scroll', schedule); }
  watch();
  return { place, schedule };
}
