// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Taraf karti ve pencerelerinin ortak parcalari (v24,
// docs/tasarim-v24/taraf-tasarim.md 3, 4.4, 7): rozet, plaka, ton secici, iliski ozeti, dugmeli bildirim.
// Renk yalniz kimliktir: dost, dusman ve durum icin renk yok; iliski dort yazili dugmedir (party-relation.js). Saf kurallar shared/party.js'te.
import { store } from '../store.js';
import { el, toast } from '../ui.js';
import { svgIcon } from '../map.js';
import { setIdColor } from '../idbadge.js';
import { runHistory } from '../undo.js';
import { PARTY_TONES, toneOf, partyCards } from '/shared/party.js';
import { normalizeHex } from '/shared/schema.js';
import { RELATIONS, DEFAULT_RELATION } from '/shared/units.js';
import { t, label, getLang } from '/shared/i18n.js';

// Kart listesi ve pencereler yalniz Kriz Masasinin kendi gorunumunde calisir (taraf-tasarim.md 13.6)
export const atDesk = () => store.isAdmin() && !store.isViewingAs();

export const cardsNow = () => partyCards(store.raw, { lang: getLang() });
export const cardOf = (id) => cardsNow().find((c) => c.id === id) || null;
// Kart ve giris adi etkin dilde (iki dilli eski girislerde Ingilizcesi)
export const cardName = (c) => (getLang() === 'en' ? (c.nameEn || c.name) : c.name);
// Ton disi renk ("Başka renk…", eski ozel renk): hex kodu kullaniciya yazilmaz (v38 kisim 2 inceleme-2)
export const toneName = (color) => { const x = toneOf(color); return x ? label(x) : t('Özel renk', 'Custom color'); };
export const relationLabel = (key) => { const x = RELATIONS.find((r) => r.key === key); return x ? label(x) : ''; };

// Kucuk rozet: renk ve komitede benzersiz harf; yaninda her zaman tam ad yazar
export function markBadge(mark, color, cls = '') {
  return setIdColor(el(`span.party-badge${cls ? '.' + cls : ''}`, { 'aria-hidden': 'true' }, mark), color);
}

// Pencere basligi: solda canli plaka, yaninda baslik ve tek satir aciklama. Doner: { paint({ mark, color, sub }) }
export function dialogHead(ctx, { mark = '', color = '', sub = '', live = false } = {}) {
  const head = ctx.box.querySelector('.modal-head');
  const title = head.querySelector('h3');
  const close = head.querySelector('button');
  const plate = el('span.party-plate', { 'aria-hidden': 'true' });
  const line = el('span.party-dlg-sub', live ? { role: 'status' } : {});
  for (const n of [...head.childNodes]) head.removeChild(n);
  head.classList.add('party-dlg-head');
  head.append(plate, el('div.party-dlg-text', {}, title, line), close);
  const paint = (next) => {
    if (next.mark !== undefined) plate.textContent = next.mark;
    if (next.color !== undefined) { setIdColor(head, next.color); setIdColor(plate, next.color); }
    if (next.sub !== undefined && line.textContent !== next.sub) line.textContent = next.sub;
  };
  paint({ mark, color, sub });
  return { paint };
}

// Pencere dugmelerine kalici alan adi ve simge (sira: actions ile ayni)
export function footButtons(ctx, specs) {
  const list = [...ctx.box.querySelector('.modal-foot').querySelectorAll('button')];
  return specs.map((s, i) => {
    const b = list[i];
    if (!b || !s) return b;
    b.type = 'button';
    if (s.field) b.dataset.field = s.field;
    if (s.icon) {
      const text = b.textContent;
      b.textContent = '';
      b.append(svgIcon(s.icon), ` ${text}`);
    }
    return b;
  });
}

// Ac/kapa satiri: simge, ad, altinda ne olacagini soyleyen satir, sagda anahtar (role=switch)
export function switchRow({ id, icon, name, checked = true, field = '' }) {
  const hint = el('span.hint', { id: `${id}-d` });
  const input = el('input', { type: 'checkbox', role: 'switch', id, checked, 'aria-labelledby': `${id}-l`, 'aria-describedby': `${id}-d`, dataset: field ? { field } : undefined });
  const node = el('div.party-switch', {},
    svgIcon(icon),
    el('label.party-switch-text', { for: id }, el('b', { id: `${id}-l` }, name), hint),
    el('label.switch', {}, input, el('span.switch-track')));
  return { node, input, hint };
}

let toneSeq = 0;

// 22 ton (shared/party.js PARTY_TONES; gercek radyo girdileri: oklar tarayicidan) ve "Başka renk…". Kullanilan tonun icinde o tarafin harfi, altta yaziyla
// ton adi ve kimin kullandigi. Ayni ton engellenmez.
//   color, suggested: hex; selfId: kendi karti; key: data-field oneki; labelledBy: baslik kimligi; onPick(hex)
export function toneField({ color, suggested = '', selfId = '', key = 'new', labelledBy = '', onPick, write = (n) => n }) {
  let cur = normalizeHex(color, '#64748b');
  const group = `party-tone-${++toneSeq}`;
  const info = el('span.hint.party-tone-info');
  const inputs = new Map();
  const used = new Map();
  const tones = el('div.party-tones', { role: 'radiogroup', 'aria-labelledby': labelledBy || undefined });
  for (const x of PARTY_TONES) {
    const input = write(el('input', {
      type: 'radio', name: group, value: x.hex, dataset: { field: `sw.${key}.${x.hex}` },
      onchange: () => { if (input.checked) choose(x.hex); },
    }));
    const letter = el('span.party-tone-used', { 'aria-hidden': 'true' });
    inputs.set(x.hex, input);
    used.set(x.hex, letter);
    tones.append(setIdColor(el('label.party-tone', { title: label(x) }, input, letter, svgIcon('check', 'party-tone-check')), x.hex));
  }
  const other = write(el('button.btn.sm.ghost', { type: 'button', dataset: { field: `sw.${key}.other` }, onclick: pickOther }, svgIcon('palette'), ` ${t('Başka renk…', 'Other color…')}`));
  const node = el('div.party-tone-field', {}, tones, el('div.party-tone-foot', {}, info, other));

  function choose(hex) { cur = normalizeHex(hex, cur); paint(); onPick(cur); }
  async function pickOther() {
    const m = await import('../colorpicker.js');
    const spec = await m.openColorPicker({ color: cur }, { allowPattern: false, allowFg: false, title: t('Başka renk', 'Other color') });
    if (spec && normalizeHex(spec.color) && normalizeHex(spec.color) !== cur) choose(spec.color);
  }
  function paint() {
    const cards = cardsNow().filter((c) => c.id !== selfId);
    for (const x of PARTY_TONES) {
      const by = cards.filter((c) => c.color === x.hex);
      const input = inputs.get(x.hex);
      input.checked = x.hex === cur;
      input.setAttribute('aria-label', by.length
        ? t('{tone}, {names} kullanıyor', '{tone}, used by {names}', { tone: label(x), names: by.map(cardName).join(', ') }) : label(x));
      used.get(x.hex).textContent = by.length ? by[0].mark : '';
    }
    const same = cards.filter((c) => c.color === cur);
    info.textContent = [toneName(cur), suggested && suggested === cur ? t('öneri', 'suggested') : '',
      same.length ? t('ayrıca {names} kullanıyor', 'also used by {names}', { names: same.map(cardName).join(', ') }) : ''].filter(Boolean).join(' · ');
  }
  paint();
  return { node, text: () => info.textContent, set: (hex, sug = suggested) => { cur = normalizeHex(hex, cur); suggested = sug; paint(); } };
}

// Kapali iliski satirinin ozeti: yalniz Tarafsiz olmayanlar
export function relationSummary(list) {
  const set = list.filter((x) => x.relation && x.relation !== DEFAULT_RELATION);
  return set.length ? set.map((x) => `${x.name}: ${relationLabel(x.relation)}`).join(', ') : t('herkesle Tarafsız', 'Neutral with everyone');
}

// Dugmeli bildirim (Kaldır, Geri al): dugme basilinca kapanir. Odak bildirimdeyken kendiliginden kapanmaz.
export function actionToast(text, actionLabel, fn, kind = 'ok', ms = 9000) {
  const node = toast(text, kind, ms);
  if (!node) return node;
  node.classList.add('party-toast');
  node.append(el('button.btn.sm.party-toast-act', { type: 'button', onclick: (e) => { e.stopPropagation(); node.remove(); fn(); } }, actionLabel));
  return node;
}

const stepSig = () => JSON.stringify([store.history && store.history.undo, store.history && store.history.undoStep]);

// "Geri al" dugmeli bildirim. Arada baska hamle yapildiysa dugme onu geri almasin: soyler, ust cubuga birakir
export function undoToast(text, ms) {
  const sig = stepSig();
  if (!store.history || !store.history.undo) return toast(text, 'ok');
  return actionToast(text, t('Geri al', 'Undo'), () => {
    if (stepSig() !== sig) {
      toast(t('Bu arada başka bir hamle yapıldı; üst çubuktaki Geri al düğmesini kullanın.', 'Something else was done in the meantime; use Undo in the top bar.'), 'warn');
      return;
    }
    runHistory('undo');
  }, 'ok', ms);
}
