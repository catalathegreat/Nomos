// Zorby Map: kurgusal Model BM kriz haritasi. Ulke durumunun birimli giris parcalari (docs/SPEC-v39.md 3.3, 3.4): birimli adimlayici
// [-] deger BIRIM [+], basili tutunca hizlanma, Shift ile buyuk adim, klavye (oklar, PageUp/PageDown, Home/End), hazir deger cipleri,
// olcek cipleri (Bin / Mn / Mr / Tn), metin deger rozeti ve toplami 100 olan paylarin bolme cubugu. Birim kutunun disinda sabit
// yazidir; kullanici "%", "Mn" ya da para birimi yazmaz. Yalniz gorunum ve olay: yazim, sinir ve deger hesabi cagirandadir
// (gov-dialog.js, gov-model.js). Rakamlar komitenin kendi senaryosudur. Zararsiz kod.
import { el, showFieldError } from './ui.js';
import { markWrite, markLocal } from './offline.js';
import { t } from '/shared/i18n.js';

const HOLD_MS = 600; // basili tutma bu kadar sonra hizlanir
const REPEAT_MS = 150; // hizlanmada adim araligi
const BIG_AFTER = 10; // bu kadar adimdan sonra buyuk adim

// ---------------------------------------------------------------- basili tutma

// Basili tutma bir dugmeye degil pencereye baglidir: her adimda pencere yeniden cizilir ve basilan dugme yenisiyle degisir. Birakma
// (pointerup) ve iptal pencereden dinlenir; hizlanmadan sonra gelen tik ikinci adim olmasin diye kisa sure yutulur.
let hold = null;
let swallowUntil = 0;
function stopHold() {
  if (!hold) return;
  clearTimeout(hold.timer);
  clearInterval(hold.tick);
  if (hold.fired) swallowUntil = performance.now() + 400;
  hold = null;
}
let bound = false;
function bindRelease() {
  if (bound || typeof globalThis.addEventListener !== 'function') return;
  bound = true;
  for (const ev of ['pointerup', 'pointercancel', 'blur']) globalThis.addEventListener(ev, stopHold);
}

// Adim dugmesi: tik kucuk adim, Shift+tik buyuk adim, basili tutma 600 ms sonra 150 ms'de bir adim (10 adimdan sonra buyuk).
// onStep({ big }) adimi yazar; sinira gelince (onStep false donerse) tekrar durur.
export function stepButton({ field, dir, name, disabled = false, tip = '', icon = null, onStep }) {
  const text = dir < 0 ? t('{f}: azalt', '{f}: decrease', { f: name }) : t('{f}: artır', '{f}: increase', { f: name });
  const b = el('button.gov-step', {
    type: 'button', dataset: { field }, title: disabled && tip ? `${text} (${tip})` : text, 'aria-label': text, disabled,
    onclick: (e) => {
      if (performance.now() < swallowUntil) return;
      onStep({ big: !!(e && e.shiftKey) });
    },
  }, icon || (dir < 0 ? '−' : '+'));
  // birakma pencereden dinlenir; yeni cizilen dugmenin uzerinde birakmak da durdurur (pencere olayi yoksa)
  b.addEventListener('pointerup', stopHold);
  b.addEventListener('pointercancel', stopHold);
  b.addEventListener('pointerdown', (e) => {
    if (e && e.button !== undefined && e.button !== 0) return;
    stopHold();
    bindRelease();
    const h = { n: 0, fired: false, timer: 0, tick: 0 };
    hold = h;
    h.timer = setTimeout(() => {
      h.tick = setInterval(() => {
        if (hold !== h) return;
        h.fired = true;
        h.n += 1;
        if (onStep({ big: h.n > BIG_AFTER, hold: true }) === false) stopHold();
      }, REPEAT_MS);
    }, HOLD_MS);
  });
  return markWrite(b);
}

// Klavye: oklar kucuk, PageUp/PageDown buyuk adim, Home/End sinir (role=spinbutton olan dugume). caret: yazi kutusunda sag/sol ok ve
// Home/End imleci oynatir (yalniz yukari/asagi ve PageUp/PageDown adimdir)
export function spinKeys(node, { onStep, onBound = null, caret = false }) {
  node.addEventListener('keydown', (e) => {
    let dir = 0;
    let big = false;
    if (caret && (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End')) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') dir = 1;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') dir = -1;
    else if (e.key === 'PageUp') { dir = 1; big = true; } else if (e.key === 'PageDown') { dir = -1; big = true; } else if ((e.key === 'Home' || e.key === 'End') && onBound) {
      e.preventDefault();
      onBound(e.key === 'End' ? 1 : -1);
      return;
    }
    if (!dir) return;
    e.preventDefault();
    onStep(dir, big || !!e.shiftKey);
  });
  return node;
}

// Spinbutton nitelikleri: deger, sinirlar ve birimli okunus ("12,5 yüzde, yıllık")
export function spinAttrs(node, { value, min = null, max = null, text = '' }) {
  node.setAttribute('role', 'spinbutton');
  if (typeof value === 'number' && Number.isFinite(value)) node.setAttribute('aria-valuenow', String(value));
  if (typeof min === 'number' && Number.isFinite(min)) node.setAttribute('aria-valuemin', String(min));
  if (typeof max === 'number' && Number.isFinite(max)) node.setAttribute('aria-valuemax', String(max));
  if (text) node.setAttribute('aria-valuetext', text);
  return node;
}

// ---------------------------------------------------------------- birimli adimlayici

// [-] BIRIM [+] (kalem): birim cipi spinbutton'dur (kadran ve karoda buyuk deger zaten ustte yazili) ve tiklaninca kalemi acar.
// shown verilirse ("Tüm veriler", borc penceresi) cipte okunur deger ve birim eki birlikte yazar: [-] ₺1,2 Tn /yıl [+] kalem. Yazi
// kutusu burada hic cizilmez; yalniz kaleme basilinca exactEditor acilir. steps: false ise yalniz kalem (bos alan ya da metin olarak
// saklanan sayi). Doner div.gov-steps.gov-stepper.
export function unitStepper({
  pre, id, name, unit = '', steps = true, down = {}, up = {}, onStep, onBound = null, spoken = '', value, range = null,
  shown = '', pen = null, onPen = null, after = null,
}) {
  const parts = [];
  if (steps) parts.push(stepButton({ field: `${pre}step.${id}.down`, dir: -1, name, disabled: !!down.disabled, tip: down.tip || '', icon: down.icon, onStep: (o) => onStep(-1, o) }));
  if (shown || unit) {
    const chip = el(`span.gov-unit.gov-sv${shown ? '.gov-sv-val' : ''}`, { tabindex: steps ? '0' : undefined, 'aria-label': name, dataset: { field: `${pre}val.${id}` } },
      ...(shown ? [el('b.gov-sv-num', {}, shown), unit ? el('span.gov-sv-unit', {}, unit) : null] : [unit]));
    if (steps) {
      spinAttrs(chip, { value, min: range ? range.min : null, max: range ? range.max : null, text: spoken });
      spinKeys(chip, { onStep: (dir, big) => onStep(dir, { big, key: true }), onBound });
    }
    if (onPen) chip.addEventListener('click', () => onPen());
    parts.push(chip);
  }
  if (steps) parts.push(stepButton({ field: `${pre}step.${id}.up`, dir: 1, name, disabled: !!up.disabled, tip: up.tip || '', icon: up.icon, onStep: (o) => onStep(1, o) }));
  if (pen) parts.push(pen);
  return el('div.gov-steps.gov-stepper', {}, ...parts, ...(after ? [after].flat().filter(Boolean) : []));
}

// ---------------------------------------------------------------- cipler

// Hazir deger cipleri (bos alan): "GSYİH'nin %30" gibi oneriler tek tikla yazilir. need: once girilmesi gereken alan ("önce GSYİH");
// note: kur yoksa "USD olceginde". Doner div.gov-presets ya da (cip ve neden yoksa) null.
export function presetRow({ base, chips = [], need = '', note = '', name = '', onPick }) {
  if (!chips.length && !need) return null;
  const box = el('div.gov-presets', { role: 'group', 'aria-label': t('{f}: hazır değerler', '{f}: ready values', { f: name }) });
  if (chips.length) {
    box.append(el('span.gov-presets-lab', {}, t('hazır:', 'ready:')));
    chips.forEach((c, i) => box.append(markWrite(el('button.gov-chip.gov-preset', {
      type: 'button', dataset: { field: `${base}.${i}` }, title: t('{f}: {v}', '{f}: {v}', { f: name, v: c.text }),
      onclick: () => onPick(c.value, i),
    }, c.text))));
  }
  if (need) box.append(el('span.gov-presets-need', {}, need));
  if (note) box.append(el('span.gov-presets-note', {}, note));
  return box;
}

// ---------------------------------------------------------------- kesin sayi kutusu (kalem)

// Kalem dugmesi: kutuyu acar ya da kapatir
export function penButton({ field, name, open = false, icon = '', onToggle }) {
  const text = t('{f}: kesin sayı yaz', '{f}: type the exact number', { f: name });
  return markLocal(el('button.gov-step.gov-pen', {
    type: 'button', dataset: { field }, title: text, 'aria-label': text, 'aria-expanded': open ? 'true' : 'false', onclick: () => onToggle(),
  }, icon || '✎'));
}

const FULL_MIN = 1e4; // olcek seciliyken bundan buyuk duz sayi yazilirsa ("1.200.000" ve Mr) tam sayi kastedilmistir

// Kesin sayi kutusu: yalniz sayi (inputmode=decimal); birim ya da para simgesi kutunun disinda sabit; para ve kiside olcek cipleri
// [tam | Bin | Mn | Mr | Tn]. Enter ya da kutudan cikmak (disari tiklama) yazar, Esc vazgecer; yazarken hicbir sey gonderilmez.
// Dokunulmamis kutu hicbir sey yazmaz. Sayiya cevrilemeyen ya da sinir disi yazi yazilmaz: altinda nedeni yazar, kutu acik kalir.
//  field, scaleBase: data-field adlari; value: acilistaki deger; scale ve choices: secili olcek ve secenekler ({ key, label });
//  format(value, scale): kutu metni; parse(text, scale): { value, error }; plain(text): olceksiz duz sayi ya da null;
//  echo(value): kutunun yanindaki karsilik ("= ₺12 Mn"); onDraft(value): yazarken her gecerli sayida (yalniz onizleme icin);
//  onCommit(value, { enter, scale }), onCancel({ esc, scale }).
// Doner div.gov-exact; zmCommit() kutuyu o an yazar (false: gecersiz yazi, kutu acik kaldi).
export function exactEditor({
  field, name, unit = '', value, scale = '', choices = [], scaleBase = '', format, parse, plain = () => null, echo = () => '', onDraft = null, onCommit, onCancel,
}) {
  let cur = scale;
  let touched = false;
  let picked = false;
  let done = false;
  const err = el('span.gov-err', { hidden: true });
  const out = el('span.gov-echo', {}, echo(value));
  const box = el('input.input.gov-input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', maxLength: 40, dataset: { field }, 'aria-label': unit ? `${name} (${unit})` : name });
  box.value = format(value, cur);
  const tall = (plain(box.value) ?? 0) >= FULL_MIN; // olcekli sayi zaten bu kadar buyuk ("2155099,225" Mn): buyukluk tam sayi yazildigi anlamina gelmez
  const chips = choices.length ? [{ key: '', label: t('tam', 'full') }, ...choices].map((c) => {
    const b = markLocal(el('button.gov-chip.gov-scale', {
      type: 'button', dataset: { field: `${scaleBase}.${c.key || 'full'}` }, title: c.key ? t('{s}: kutudaki sayı bu ölçekte', '{s}: the number in the box is on this scale', { s: c.label }) : t('Kutudaki sayı tam yazılır', 'The number in the box is the full number'),
      onclick: () => pick(c.key),
    }, c.label));
    b.addEventListener('mousedown', (e) => { if (e && e.preventDefault) e.preventDefault(); }); // odak kutuda kalir: cip kutuyu kapatmaz
    return { key: c.key, b };
  }) : [];
  const paint = () => {
    for (const c of chips) {
      c.b.classList.toggle('on', c.key === cur);
      c.b.setAttribute('aria-pressed', c.key === cur ? 'true' : 'false');
    }
  };
  const read = () => {
    const r = parse(box.value, cur);
    showFieldError(err, r.error || '', box);
    out.textContent = r.error ? '' : echo(r.value);
    if (onDraft && !done && !r.error && typeof r.value === 'number') onDraft(r.value);
    return r;
  };
  function pick(key) {
    const n = plain(box.value);
    if (!touched) box.value = format(value, key);
    else if (!cur && key && n !== null && Math.abs(n) >= 1000) box.value = format(n, key); // tam yazilmis sayi: yalniz gosterim degisir
    cur = key;
    picked = true;
    paint();
    if (touched) read();
    try { box.focus(); } catch { /* odak verilemedi */ }
  }
  const commit = (enter = false) => {
    if (done) return true;
    if (!touched) { done = true; onCancel({ esc: false, enter, scale: cur }); return true; }
    const r = read();
    if (r.error) return false;
    done = true;
    onCommit(r.value, { enter, scale: cur });
    return true;
  };
  box.addEventListener('input', () => {
    touched = true;
    const n = plain(box.value);
    if (cur && !picked && !tall && n !== null && Math.abs(n) >= FULL_MIN) { cur = ''; paint(); }
    read();
  });
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation(); // Esc pencereyi degil yalniz kutuyu kapatir
    if (e.key === 'Enter') { commit(true); return; }
    done = true;
    onCancel({ esc: true, enter: false, scale: cur });
  });
  const node = el('div.gov-exact', { role: 'group', 'aria-label': name }, box, unit ? el('span.gov-unit', {}, unit) : null,
    chips.length ? el('span.gov-scales', { role: 'group', 'aria-label': t('{f}: ölçek', '{f}: scale', { f: name }) }, ...chips.map((c) => c.b)) : null, out, err);
  node.addEventListener('focusout', (e) => {
    const to = e ? e.relatedTarget : null;
    if (to && node.contains(to)) return;
    if (typeof document.hasFocus === 'function' && !document.hasFocus()) return; // baska pencereye gecildi: kutu acik kalir, odak geri gelince surer
    commit(false);
  });
  paint();
  node.zmCommit = () => commit(false);
  return node;
}

// Basili fare ya da parmak birakilinca calisir: kutudan cikinca hemen yeniden cizmek, tiklanan dugmeyi tik gelmeden yok ederdi
let pressing = false;
let pressBound = false;
export function bindPress() {
  if (pressBound || typeof globalThis.addEventListener !== 'function') return;
  pressBound = true;
  globalThis.addEventListener('pointerdown', () => { pressing = true; }, true);
  for (const ev of ['pointerup', 'pointercancel', 'blur']) globalThis.addEventListener(ev, () => { pressing = false; }, true);
}
export function afterPress(fn) {
  const go = () => { if (pressing) setTimeout(go, 40); else fn(); };
  setTimeout(go, 40);
}

// Metin deger rozeti (eski kayit: sayi alaninda "8-12%"): rozet, metindeki sayilar secenek olarak ve "sil". Secenek tek tikla sayiya
// cevirir; hicbirine basilmazsa metin oldugu gibi kalir.
export function textValueRow({ base, text, choices = [], name = '', onPick = null, onClear = null }) {
  const box = el('div.gov-textval', { role: 'group', 'aria-label': t('{f}: metin değer', '{f}: text value', { f: name }) },
    el('span.gov-textval-badge', {}, t('metin değer', 'text value')), el('span.gov-textval-text', {}, text));
  if (onPick) {
    choices.forEach((c, i) => box.append(markWrite(el('button.gov-chip', {
      type: 'button', dataset: { field: `${base}.${i}` }, title: t('{v} olarak sayıya çevir', 'Turn into the number {v}', { v: c.text }),
      onclick: () => onPick(c.value),
    }, c.text))));
  }
  if (onClear) {
    box.append(markWrite(el('button.gov-chip.gov-chip-clear', {
      type: 'button', dataset: { field: `${base}.clear` }, onclick: () => onClear(),
    }, t('sil', 'clear'))));
  }
  return box;
}

// Hesaplanan rozeti (SPEC-v39 3.5 "H"): kartta bos alanin oteki alanlardan hesaplanan degeri; giris yok
export function derivedBadge(text) {
  return el('span.gov-derived', {}, el('span.gov-derived-badge', {}, t('hesaplanan', 'calculated')), el('span.gov-derived-val', {}, text));
}

// ---------------------------------------------------------------- bolme cubugu (SPEC-v39 3.4)

// Toplami 100 olan paylar: parcalar yan yana, aralarinda tutamac (role=slider). Ok 1 puan, PageUp/PageDown 10 puan; bir tutamac
// yalniz iki komsu payi oynatir. Fareyle ya da dokunarak surukleme cubugun genisligine gore. parts: [{ label, value }]; handles:
// [{ field, name }]; onMove(handle, delta) yeni degerleri yazar. total 100 degilse "toplam %103" ve "100'e tamamla" (onFix).
export function splitBar({ field, name, parts, handles, onMove, total = 100, onFix = null, fixField = '', fmtPct = (v) => `%${v}` }) {
  const bar = el('div.gov-split-bar', { dataset: { field } });
  const segs = parts.map((p, i) => el(`span.gov-split-seg.s${i}`, { style: { flexGrow: String(Math.max(0, Number(p.value) || 0)) } },
    el('span.gov-split-lab', {}, `${p.label} ${fmtPct(p.value)}`)));
  let at = 0;
  segs.forEach((seg, i) => {
    bar.append(seg);
    if (i < handles.length) {
      const h = handles[i];
      at += Number(parts[i].value) || 0;
      const knob = markWrite(el('button.gov-split-knob', {
        type: 'button', role: 'slider', dataset: { field: h.field }, 'aria-label': h.name,
        'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(at * 10) / 10),
        'aria-valuetext': parts.map((p) => `${p.label} ${fmtPct(p.value)}`).join(', '),
      }));
      knob.addEventListener('keydown', (e) => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1
          : e.key === 'PageUp' ? 10 : e.key === 'PageDown' ? -10 : 0;
        if (!d) return;
        e.preventDefault();
        onMove(i, d);
      });
      // surukleme: tutamacin konumu cubugun genisligine oranla puan
      knob.addEventListener('pointerdown', (e) => {
        if (!bar.getBoundingClientRect || typeof globalThis.addEventListener !== 'function') return;
        const r = bar.getBoundingClientRect();
        if (!(r.width > 0)) return;
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        const start = at;
        let last = 0;
        const move = (ev) => {
          const x = Math.max(0, Math.min(100, ((ev.clientX - r.left) / r.width) * 100));
          const d = Math.round(x - start) - last;
          if (d) { last += d; onMove(i, d, { drag: true }); }
        };
        const up = () => { globalThis.removeEventListener('pointermove', move); globalThis.removeEventListener('pointerup', up); };
        globalThis.addEventListener('pointermove', move);
        globalThis.addEventListener('pointerup', up);
      });
      bar.append(knob);
    }
  });
  const sum = Math.round(total * 10) / 10;
  const foot = sum !== 100 ? el('div.gov-split-foot', {},
    el('span.gov-split-total', {}, t('toplam {v}', 'total {v}', { v: fmtPct(sum) })),
    onFix ? markWrite(el('button.gov-chip', { type: 'button', dataset: { field: fixField || `${field}.fix` }, onclick: () => onFix() }, t("100'e tamamla", 'Make it 100'))) : null) : null;
  return el('div.gov-split', { role: 'group', 'aria-label': name }, bar, foot);
}

export { markLocal };
