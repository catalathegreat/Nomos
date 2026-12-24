// Renk secici (docs/SPEC-v2.md B2, SPEC-v3 3.3). SPEC-v37 2: ikonun rengi tarafindan gelir; bu secici yalniz "Gelismis: ozel renk"
// satirlarindan acilir. Dost/dusman renkle kodlanmaz.
// Sade duzen: My Maps'in 30 rengi; "Daha fazla" acilinca renk yuvasi (zemin, ikinci renk, piktogram, kenar), taban izgara,
// ozel renk ve desen. v38: renk etiketi kavrami arayuzden tamamen kalkti (renk yalniz tarafin kimligidir). Eski bir etikete
// bagli spec acilinca secici etiketin cozulmus rengini gosterir; kullanici herhangi bir renk secince paletteId '' olur.
// colorField(spec, onChange, opts): satir ici denetim.
// colorButton(spec, onChange, opts): renk ornegi dugmesi; tiklayinca colorField yuzen kartta acilir.
// openColorPicker(spec, opts): modal.
// Ayrica My Maps katalogunu tek kez yukleyen loadCatalog() burada durur (icons.js de kullanir).
import { asset } from './asset.js';
import { normalizeColorSpec, normalizeHex } from '/shared/schema.js';
import { resolveColors, contrastText, BASE_SWATCHES, swatchSVG, PATTERNS } from '/shared/colors.js';
import { t, label } from '/shared/i18n.js';
import { el, clear, modal } from './ui.js';
import { store } from './store.js';

// ---------------------------------------------------------------- My Maps katalogu

let catalogPromise = null;

// /data/mymaps-catalog.json, bir kez indirilir. Hata olursa bos katalog doner (uygulama calismaya devam eder).
export function loadCatalog() {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      try {
        const res = await fetch(asset('/data/mymaps-catalog.json'));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        return data && typeof data === 'object' ? data : {};
      } catch (e) {
        console.warn('[colorpicker] My Maps katalogu yuklenemedi', e);
        return {};
      }
    })();
  }
  return catalogPromise;
}

// My Maps'in 30 renklik ikon paleti -> ['#880e4f', ...]
export async function myMapsPalette() {
  const c = await loadCatalog();
  return (Array.isArray(c.palette) ? c.palette : [])
    .map((h) => normalizeHex(`#${String(h).replace('#', '')}`, ''))
    .filter(Boolean);
}

// ---------------------------------------------------------------- renk adi (v37 inceleme D20)

// Hazir rengin dugme adi: taban izgarada birebir varsa onun adi (swatchName), yoksa sirasiyla "Renk 3". Hex kodu ad olmaz
export function swatchLabel(hex, index) {
  return swatchName(hex) || t('Renk {n}', 'Color {n}', { n: (Number(index) || 0) + 1 });
}

// ---------------------------------------------------------------- tur ayarlari

const DEFAULT_COLOR = { icon: '#64748b', area: '#dc2626', line: '#f59e0b', label: '#f8fafc' };
const MORE_KEY = 'zorby.colorMore';

const KIND_PATTERNS = {
  icon: ['solid', 'split', 'stripe', 'ring'],
  area: ['solid', 'hatch', 'cross', 'dots', 'stripe'],
  line: [],
  label: [],
};

function normKind(kind) {
  if (kind === 'country' || kind === 'polygon' || kind === 'circle') return 'area';
  if (kind === 'arrow') return 'line';
  return DEFAULT_COLOR[kind] ? kind : 'icon';
}

// Duzenlenebilir renk yuvalari (slot). empty: bos deger ne anlama gelir.
function slotsFor(kind, { allowPattern, allowFg }) {
  const s = [];
  if (kind === 'icon') {
    s.push({ key: 'color', label: t('Zemin', 'Background'), long: t('Zemin rengi', 'Background color') });
    if (allowPattern) s.push({ key: 'color2', label: t('İkinci renk', 'Second color'), long: t('Desenin ikinci rengi', 'Second color of the pattern'), empty: t('Yok', 'None') });
    if (allowFg) s.push({ key: 'fg', label: t('Piktogram', 'Pictogram'), long: t('Piktogram rengi', 'Pictogram color'), empty: t('Otomatik', 'Automatic') });
    s.push({ key: 'border', label: t('Kenar', 'Border'), long: t('Kenar rengi', 'Border color'), empty: t('Otomatik', 'Automatic') });
  } else if (kind === 'area') {
    s.push({ key: 'color', label: t('Dolgu', 'Fill'), long: t('Dolgu rengi', 'Fill color') });
    if (allowPattern) s.push({ key: 'color2', label: t('Desen', 'Pattern'), long: t('Desen rengi', 'Pattern color'), empty: t('Yok', 'None') });
    s.push({ key: 'border', label: t('Kontur', 'Outline'), long: t('Kontur rengi', 'Outline color'), empty: t('Otomatik', 'Automatic') });
  } else if (kind === 'line') {
    s.push({ key: 'color', label: t('Çizgi', 'Line'), long: t('Çizgi rengi', 'Line color') });
    s.push({ key: 'color2', label: t('İkinci çizgi', 'Second line'), long: t('İkinci (ince) çizgi rengi', 'Second (thin) line color'), empty: t('Yok', 'None') });
    s.push({ key: 'border', label: t('Gölge', 'Shadow'), long: t('Kontur gölgesi rengi', 'Outline shadow color'), empty: t('Otomatik', 'Automatic') });
  } else {
    s.push({ key: 'color', label: t('Metin', 'Text'), long: t('Metin rengi', 'Text color') });
    s.push({ key: 'color2', label: t('Hale', 'Halo'), long: t('Hale rengi', 'Halo color'), empty: t('Otomatik (koyu)', 'Automatic (dark)') });
  }
  return s;
}

function paletteNow() {
  try { return store.view().palette || []; } catch { return []; }
}

function patternLabel(key) {
  return label(PATTERNS.find((p) => p.key === key)) || key;
}

function loadMoreOpen() {
  try { return localStorage.getItem(MORE_KEY) === '1'; } catch { return false; }
}

function saveMoreOpen(on) {
  try { localStorage.setItem(MORE_KEY, on ? '1' : '0'); } catch { /* yerel depo kapali */ }
}

// ---------------------------------------------------------------- satir ici denetim

// spec: ColorSpec (ek alanlar korunur). onChange(yeniSpec) her degisiklikte cagrilir.
// onPreset(): "Daha fazla" kapaliyken hazir renk secilince cagrilir (yuzen kart kapanir).
export function colorField(spec, onChange, { allowPattern = true, allowFg = true, kind = 'icon', onPreset = null } = {}) {
  const k = normKind(kind);
  const extra = { ...(spec || {}) };
  let cur = normalizeColorSpec(spec || {}, DEFAULT_COLOR[k]);
  const patterns = allowPattern ? KIND_PATTERNS[k] : [];
  if (!patterns.includes(cur.pattern)) cur.pattern = 'solid';
  const slots = slotsFor(k, { allowPattern, allowFg });
  let slot = slots[0].key;
  let moreOpen = loadMoreOpen();

  const root = el('div.zm-cf', { dataset: { kind: k } });
  const preview = el('span.zm-cf-preview', { 'aria-hidden': 'true' });
  const summary = el('span.zm-cf-summary');
  const mmRow = el('div.zm-cf-mymaps', { role: 'group', 'aria-label': t('Renkler', 'Colors') });
  const moreBtn = el('button.zm-cf-more-btn', { type: 'button' });
  const moreBox = el('div.zm-cf-more');
  const slotBar = el('div.zm-cf-slots', { role: 'tablist', 'aria-label': t('Düzenlenen renk', 'Color being edited') });
  const baseGrid = el('div.zm-cf-grid');
  const nativeIn = el('input.zm-cf-native', { type: 'color', 'aria-label': t('Özel renk seç', 'Choose a custom color') });
  const hexIn = el('input.input.zm-cf-hex', {
    type: 'text', maxlength: '7', spellcheck: false, placeholder: '#rrggbb', 'aria-label': t('Onaltılık renk kodu', 'Hex color code'),
  });
  const emptyBtn = el('button.btn.small.zm-cf-empty', { type: 'button' });
  const quickFg = el('span.zm-cf-quick');
  const patternSec = el('div.zm-cf-sec');
  const patternRow = el('div.zm-cf-patterns', { role: 'radiogroup', 'aria-label': t('Desen', 'Pattern') });

  // --- yardimcilar
  function resolved() {
    return resolveColors(cur, paletteNow());
  }

  function linkedEntry() {
    return cur.paletteId ? paletteNow().find((p) => p.id === cur.paletteId) || null : null;
  }

  function emit() {
    render();
    if (typeof onChange === 'function') onChange({ ...extra, ...cur });
  }

  // Elle renk degisikligi: eski bir etikete bagliysa once onun renklerini kopyala, sonra ayir (paletteId '').
  function unlinkKeepingColors() {
    if (!cur.paletteId) return;
    const e = linkedEntry();
    if (e) cur = { ...cur, color: e.color, color2: e.color2 || '', pattern: e.pattern || 'solid', fg: e.fg || '' };
    cur.paletteId = '';
  }

  function setSlot(key, value) {
    unlinkKeepingColors();
    const hex = normalizeHex(value, '');
    if (key === 'color') cur.color = hex || cur.color;
    else cur[key] = hex;
    if (key === 'color2' && !hex && k !== 'line' && k !== 'label') cur.pattern = 'solid';
    if (key === 'color2' && hex && patterns.length && cur.pattern === 'solid') cur.pattern = patterns[1] || 'solid';
    emit();
  }

  function setPattern(p) {
    unlinkKeepingColors();
    cur.pattern = p;
    if (p !== 'solid' && !cur.color2) cur.color2 = contrastText(cur.color) === '#ffffff' ? '#ffffff' : '#0b1120';
    emit();
  }

  // Sade satirdaki hazir renk tek renktir: etiketten ya da onceki desenden kalan ikinci renk,
  // desen ve piktogram rengi sifirlanir (kenar kullanicinin kendi ayaridir, kalir).
  function chooseMain(hex) {
    // Etiketten gelen ikinci renk/desen/piktogram etiketle birlikte gider (B1); kullanicinin kendi verdigi hale,
    // ikinci cizgi ya da tarama deseni ise yalniz ana renk degisti diye silinmez (v3fix dogrulama K Y1).
    const wasLinked = !!cur.paletteId;
    unlinkKeepingColors();
    cur.color = normalizeHex(hex, '') || cur.color;
    if (wasLinked) {
      cur.color2 = '';
      cur.pattern = 'solid';
      cur.fg = '';
    }
    emit();
    presetPicked();
  }

  function presetPicked() {
    if (!moreOpen && typeof onPreset === 'function') onPreset();
  }

  function slotValue(key) {
    const r = resolved();
    if (key === 'color') return r.color;
    if (key === 'color2') return cur.paletteId ? r.color2 : cur.color2;
    if (key === 'fg') return cur.paletteId ? (linkedEntry()?.fg || '') : cur.fg;
    if (key === 'border') return cur.border;
    return '';
  }

  // target: 'main' -> her zaman ana renk; 'slot' -> "Daha fazla" bolumunde secili yuva. v37 inceleme D20: ipucu ve erisilebilir
  // ad hex degil, rengin adi (swatchLabel); hex kodu yalniz acik "Onaltilik renk kodu" kutusunda
  function swatchBtn(hex, name, target) {
    return el('button.zm-cf-sw', {
      type: 'button',
      title: name,
      'aria-label': name,
      dataset: { hex, target },
      style: { background: hex },
      onclick: () => (target === 'main' ? chooseMain(hex) : setSlot(slot, hex)),
    });
  }

  // --- statik bolumler
  for (const sw of BASE_SWATCHES) baseGrid.append(swatchBtn(sw.hex, label(sw), 'slot'));

  myMapsPalette().then((list) => {
    clear(mmRow);
    // Katalog yuklenemezse taban izgaranin ilk 30 rengi kullanilir: secici bos kalmaz.
    const hexes = list.length ? list : BASE_SWATCHES.slice(0, 30).map((s) => s.hex);
    hexes.forEach((hex, i) => mmRow.append(swatchBtn(hex, swatchLabel(hex, i), 'main')));
    markSwatches();
  });

  nativeIn.addEventListener('input', () => setSlot(slot, nativeIn.value));
  hexIn.addEventListener('change', () => {
    const v = hexIn.value.trim();
    const hex = normalizeHex(v.startsWith('#') ? v : `#${v}`, '');
    if (!hex) { hexIn.classList.add('invalid'); return; }
    hexIn.classList.remove('invalid');
    setSlot(slot, hex);
  });
  hexIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); hexIn.dispatchEvent(new Event('change')); } });
  emptyBtn.addEventListener('click', () => setSlot(slot, ''));

  quickFg.append(
    el('button.btn.small', { type: 'button', onclick: () => setSlot('fg', '#ffffff') }, t('Beyaz', 'White')),
    el('button.btn.small', { type: 'button', onclick: () => setSlot('fg', '#000000') }, t('Siyah', 'Black')),
  );

  moreBtn.addEventListener('click', () => {
    moreOpen = !moreOpen;
    saveMoreOpen(moreOpen);
    if (!moreOpen) slot = slots[0].key;
    render();
  });

  // Eski bir etikete bagli spec'te de gorunen (cozulmus) renk isaretlenir: kullanici rengi gorur, etiketi degil.
  function markSwatches() {
    const main = (resolved().color || '').toLowerCase();
    const sv = (slotValue(slot) || '').toLowerCase();
    for (const b of root.querySelectorAll('.zm-cf-sw')) {
      const v = b.dataset.target === 'main' ? main : sv;
      const on = !!v && b.dataset.hex === v;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }

  function renderSlots() {
    clear(slotBar);
    slotBar.hidden = slots.length < 2;
    const r = resolved();
    for (const s of slots) {
      const raw = slotValue(s.key);
      let shown = raw;
      if (!raw && s.key === 'fg') shown = r.fg;
      if (!raw && s.key === 'border') shown = r.border;
      const b = el(`button.zm-cf-slot${s.key === slot ? '.active' : ''}`, {
        type: 'button', role: 'tab', 'aria-selected': String(s.key === slot), title: s.long,
        onclick: () => { slot = s.key; render(); },
      },
      el(`span.zm-cf-dot${shown ? '' : '.is-empty'}`, { style: shown ? { background: shown } : {} }),
      el('span', {}, s.label),
      !raw && s.empty ? el('small.zm-cf-auto', {}, s.empty) : null);
      slotBar.append(b);
    }
  }

  function renderPatterns() {
    clear(patternRow);
    patternSec.hidden = !patterns.length;
    if (!patterns.length) return;
    const r = resolved();
    const active = cur.paletteId ? r.pattern : cur.pattern;
    for (const p of patterns) {
      const c2 = r.color2 || (contrastText(r.color) === '#ffffff' ? '#ffffff' : '#0b1120');
      const on = p === active;
      patternRow.append(el(`button.zm-cf-pat${on ? '.active' : ''}`, {
        type: 'button', role: 'radio', 'aria-checked': String(on), title: patternLabel(p),
        onclick: () => setPattern(p),
      },
      el('span', { html: swatchSVG({ color: r.color, color2: c2, pattern: p, border: r.border }, 20) }),
      el('span.zm-cf-pat-name', {}, patternLabel(p))));
    }
  }

  function render() {
    const r = resolved();
    preview.innerHTML = swatchSVG(r, 30);
    clear(summary).append(el('span.zm-cf-code', {}, swatchName(r.color) || t('Özel renk', 'Custom color')));
    moreBox.hidden = !moreOpen;
    moreBtn.setAttribute('aria-expanded', String(moreOpen));
    moreBtn.textContent = moreOpen ? t('Daha az', 'Less') : t('Daha fazla', 'More');
    if (moreOpen) {
      renderSlots();
      renderPatterns();
      const s = slots.find((x) => x.key === slot) || slots[0];
      const v = slotValue(s.key);
      const shown = v || (s.key === 'fg' ? r.fg : s.key === 'border' ? r.border : s.key === 'color2' ? '#ffffff' : r.color);
      nativeIn.value = normalizeHex(shown, '#000000');
      if (document.activeElement !== hexIn) hexIn.value = v || '';
      hexIn.placeholder = v ? '#rrggbb' : (s.empty || '#rrggbb');
      emptyBtn.hidden = !s.empty;
      emptyBtn.textContent = s.empty || '';
      emptyBtn.classList.toggle('active', !!s.empty && !v);
      quickFg.hidden = s.key !== 'fg';
    }
    markSwatches();
  }

  patternSec.append(el('div.zm-cf-k', {}, t('Desen', 'Pattern')), patternRow);
  moreBox.append(
    slotBar,
    baseGrid,
    el('div.zm-cf-row.zm-cf-custom', {}, nativeIn, hexIn, emptyBtn, quickFg),
    patternSec,
  );
  root.append(
    el('div.zm-cf-head', {}, preview, summary),
    el('div.zm-cf-sec', {}, el('div.zm-cf-k', {}, t('Renkler', 'Colors')), mmRow),
    moreBtn,
    moreBox,
  );

  // Palet verisi degisirse (eski bagli spec'in cozulmus rengi) bolum tazelenir; denetim DOM'dan cikinca abonelik biter.
  const off = store.on('change', (d) => {
    if (!root.isConnected) { if (root.dataset.mounted) off(); return; }
    root.dataset.mounted = '1';
    if (!d || d.full || d.palette) render();
  });
  setTimeout(() => { if (root.isConnected) root.dataset.mounted = '1'; }, 0);

  render();
  return root;
}

// ---------------------------------------------------------------- renk dugmesi + yuzen kart

let openPop = null;
const NAME_MAX = 18;

// Taban rengin adi; taban renk degilse bos (SPEC-v37 2.1: hex kodu yazilmaz)
function swatchName(hex) {
  const h = String(hex || '').toLowerCase();
  const base = BASE_SWATCHES.find((x) => x.hex.toLowerCase() === h);
  return base ? label(base) : '';
}

function shorten(s, max) {
  const chars = [...String(s || '')];
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : chars.join('');
}

function closePopover() {
  if (openPop) openPop();
}

// Kart ya da modal acilinca odak secili renge gider (v3fix dogrulama K Y5): sade satirdaki secili renk, "Daha fazla"
// aciksa yuvadaki secili renk. Listede olmayan ozel renkte "Daha fazla" aciksa o rengi gosteren onaltilik kutu, kapaliysa
// renk listesinin basi; en son ilk gorunur dugme. Gizli dugmeler atlanir.
const FOCUS_ORDER = [
  '.zm-cf-sw.active[data-target="main"]',
  '.zm-cf-sw.active[data-target="slot"]',
  '.zm-cf-hex',
  '.zm-cf-mymaps .zm-cf-sw',
  'button',
];

function isShown(node) {
  return !!node && !node.disabled && !node.closest('[hidden]') && node.getClientRects().length > 0;
}

function focusSelected(root) {
  if (!root || !root.isConnected) return false;
  for (const sel of FOCUS_ORDER) {
    const b = [...root.querySelectorAll(sel)].find(isShown);
    if (b) {
      b.focus({ preventScroll: true });
      return true;
    }
  }
  return false;
}

// My Maps renkleri katalogdan gelir (ilk acilista ag gecikmesi olabilir): renkler dizildikten sonra odaklanir.
// Kullanici bu arada kartta bir sey tikladi ya da tusa bastiysa odak elinden alinmaz.
function focusSelectedSoon(root, delay = 0) {
  let touched = false;
  const mark = () => { touched = true; };
  root.addEventListener('pointerdown', mark, true);
  root.addEventListener('keydown', mark, true);
  myMapsPalette().then(() => setTimeout(() => {
    root.removeEventListener('pointerdown', mark, true);
    root.removeEventListener('keydown', mark, true);
    if (!touched) focusSelected(root);
  }, delay));
}

// Renk ornegi gosteren dugme; tiklayinca colorField yuzen kartta acilir (modalin icinde de calisir).
// onChange her degisiklikte cagrilir. Doner: { el, set(spec) }.
export function colorButton(spec, onChange, opts = {}) {
  const k = normKind(opts.kind || 'icon');
  let cur = { ...(spec || {}) };
  const sw = el('span.zm-cf-btn-sw', { 'aria-hidden': 'true' });
  const txt = el('span.zm-cf-btn-txt');
  const btn = el('button.zm-cf-btn', {
    type: 'button',
    'aria-haspopup': 'dialog',
    'aria-expanded': 'false',
    title: opts.title || t('Rengi değiştir', 'Change color'),
  }, sw, txt, el('span.zm-cf-btn-caret', { 'aria-hidden': 'true' }));

  // Dugme metni: taban rengin adi (en fazla 18 karakter); yoksa yalniz renk ornegi. v38: eski etiketin adi yazilmaz.
  // SPEC-v37 2.1: hex kodu hicbir dugme metninde, ipucunda ya da erisilebilir adda yazmaz.
  function paint() {
    const r = resolveColors(normalizeColorSpec(cur, DEFAULT_COLOR[k]), paletteNow());
    sw.innerHTML = swatchSVG(r, 18);
    const hex = String(r.color || '').toLowerCase();
    const base = BASE_SWATCHES.find((s) => s.hex.toLowerCase() === hex);
    const full = base ? label(base) : '';
    txt.textContent = shorten(full, NAME_MAX);
    txt.classList.toggle('is-swatch-only', !full);
    const head = opts.title || t('Rengi değiştir', 'Change color');
    btn.title = full ? `${head}: ${full}` : head;
  }

  function open() {
    closePopover();
    const field = colorField(cur, (next) => {
      cur = next;
      paint();
      if (typeof onChange === 'function') onChange(next);
    }, {
      ...opts,
      // Hazir renk tek tikla secilir: "Daha fazla" kapaliysa kart kapanir, odak dugmeye doner.
      onPreset: () => { closePopover(); btn.focus(); },
    });
    const pop = el('div.zm-cf-pop', { role: 'dialog', 'aria-label': opts.title || t('Renk seç', 'Choose color') }, field);
    document.body.append(pop);
    btn.setAttribute('aria-expanded', 'true');
    const place = () => {
      const r = btn.getBoundingClientRect();
      const w = pop.offsetWidth;
      const h = pop.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let left = Math.min(Math.max(8, r.left), vw - w - 8);
      let top = r.bottom + 6;
      if (top + h > vh - 8) top = r.top - h - 6;
      if (top < 8) top = Math.max(8, vh - h - 8);
      left = Math.max(8, left);
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
    };
    place();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
    if (ro) ro.observe(pop);
    const onDown = (e) => {
      if (pop.contains(e.target) || btn.contains(e.target)) return;
      close();
    };
    // Escape yalniz karti kapatir; arkadaki modal acik kalir.
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      close();
      btn.focus();
    };
    const onScroll = (e) => { if (!pop.contains(e.target)) place(); };
    function close() {
      if (openPop !== close) return;
      openPop = null;
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
      if (ro) ro.disconnect();
      pop.remove();
      btn.setAttribute('aria-expanded', 'false');
    }
    openPop = close;
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    focusSelectedSoon(field);
  }

  btn.addEventListener('click', () => {
    if (btn.getAttribute('aria-expanded') === 'true') closePopover();
    else open();
  });

  paint();
  return {
    el: btn,
    set(next) { cur = { ...(next || {}) }; paint(); },
    close: closePopover,
  };
}

// Acik renk kartini kapatir (ornegin ikon secici kapanirken)
export function closeColorPopover() {
  closePopover();
}

// ---------------------------------------------------------------- modal

// opts: { title, kind, allowPattern, allowFg } -> Promise<spec|null>
export function openColorPicker(spec, opts = {}) {
  let cur = { ...(spec || {}) };
  const field = colorField(spec || {}, (next) => { cur = next; }, {
    allowPattern: opts.allowPattern !== false,
    allowFg: opts.allowFg !== false,
    kind: opts.kind || 'icon',
  });
  return modal({
    title: opts.title || t('Renk seç', 'Choose color'),
    body: el('div.zm-cf-modal', {}, field),
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      { label: t('Uygula', 'Apply'), kind: 'primary', onClick: () => ({ ...cur }) },
    ],
    // ui.js modal'i 30 ms sonra ilk girdiye odaklanir; secili renk ondan sonra odagi alir (K Y5).
    onOpen: (ctx) => { ctx.box.classList.add('zm-cf-modal-box'); focusSelectedSoon(field, 60); },
  }).then((v) => (v && typeof v === 'object' ? v : null));
}
