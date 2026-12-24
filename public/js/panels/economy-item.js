// Zorby Map: kurgusal Model BM kriz haritasi. Ikon panelindeki "Ulkeye etkisi" bolumu (docs/SPEC-v35.md 4.3, SPEC-v36 6.1): bir ikonu
// bir ulkeye baglar (tesis yapar), turunu, bagli oldugu ulkeyi, etkilerini (istikrar gibi kart dereceleri ve sayilari), aylik gelir
// ve giderini, notunu duzenler. Glifi taninan ikonda tek tikla oneri (tur, ulke ve hazir etki). Tek durum: ikonun ustteki durum
// yongalari etkiyi surer (hasarli yarim, yok edilmis ve planlanan sifir); bu bolumde yalniz "Kapali" anahtari kalir. Rakamlar
// komitenin kendi senaryosudur; turun varsayilan para rakami yoktur ("Kucuk / Orta / Buyuk" tutari kartin kendisinden turetir).
// Yalniz Kriz Masasi yazar (item:update ile butun economy alani); delege tek satir ozet okur, rakam ve etkiyi yalniz sunucu
// gonderdiyse (sahibin delegasyonu, economyView) gorur. inspector.js bolumu forceForm kalibiyla (h) cagirir ve yeniden cizim
// imzasina economySig'i katar. data-field adlari "economy.<alan>" test sozlesmesidir. SPEC-v39 13 Asama 2 U3: tutarlar sahibin para
// birimiyle yazilir (simge onde ya da arkada; public/js/fx-panel.js) ve kur varsa aylik netin dolar karsiligi ("yaklasik $75 B").
// Zararsiz arayuz kodu.
import { store } from '../store.js';
import { el, toast } from '../ui.js';
import { svgIcon } from '../map.js';
import { markLocal, markWrite } from '../offline.js';
import { t, label, pick } from '/shared/i18n.js';
import {
  ECONOMY_KINDS, economyKind, facilityNet, normalizeEconomy, ECONOMY_NOTE_MAX, ECONOMY_AMOUNT_MAX, facilityCondition, kindForGlyph,
  presetEffects, effectsForKindChange, amountPresets, AMOUNT_PRESETS, newFacility, amountSize, amountsForKindChange,
} from '/shared/economy.js';
import { EFFECT_FIELDS, EFFECTS_MAX, EFFECT_LEVEL_STEP_MAX, normalizeEffects, sameEffects } from '/shared/effects.js';
import { isOwnerValue, isItemOwner } from '/shared/admin1.js';
import { HIDDEN_OWNER } from '/shared/visibility.js';
import * as M from '../gov-model.js';
import { bigMoney, withEcho } from '../num-echo.js';
import { siegeControls, isSiege } from '../siege-ui.js'; // SPEC-v41 4.5
import { moreMenu } from '../gov-dialog.js';
import { openGovDialog, govCardOf, ownerGone, ownerName } from '../gov-names.js';
import { costNow, payerRow } from './forces.js'; // SPEC-v46 1
import { moneyLabel, signedLabel, shortMoney, currencyLabel, usdHint, fxNow, fxSig } from '../fx-panel.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const AMOUNT_TOP = ECONOMY_AMOUNT_MAX - 1;

let openState = null; // bolum acik mi (yeniden cizimde korunur; ilk kez acik gelir)
let numbersOpen = false; // "Rakamlar" alt bolumu
let draft = null; // { id, kind, owner, other }: tesis yapilmadan once secilenler (araya giren yeniden cizim secimi silmesin)
let askedFor = ''; // "+ Ulkeye etkisi" ile istenen sade isaret: bolum o ikonda acik gelir

// ---------------------------------------------------------------- yardimcilar

const kindOptions = () => ECONOMY_KINDS.map((k) => ({ value: k.key, label: label(k) }));

// Ikonun glifinden tur onerisi (zm:mine_site -> Maden; SPEC-v36 2.4 ek eslemesi dahil); bilinmeyen glif "Diger"
export function suggestKind(item) {
  const key = item && isObj(item.icon) ? item.icon.key : '';
  return kindForGlyph(key) || 'custom';
}

// Glif taniniyor mu (tek tik oneri)
export function recognizedKind(item) {
  const key = item && isObj(item.icon) ? item.icon.key : '';
  return kindForGlyph(key);
}

// Sade isaret icin bolumu istemek (inspector "+ Ekle" satiri): bir sonraki cizimde bolum acik gelir
export function requestEconomyCard(id) {
  askedFor = id || '';
  openState = true;
}

// Ikonun bulundugu ulke (countries.js countryAt, h.countries ile gelir); bulunamazsa ''
export function suggestOwner(item, h) {
  const c = h && h.countries;
  const g = item && item.geometry;
  if (!c || typeof c.countryAt !== 'function' || !g || g.type !== 'Point' || !Array.isArray(g.coordinates)) return '';
  try {
    const code = c.countryAt({ lat: g.coordinates[1], lng: g.coordinates[0] });
    return isOwnerValue(code) ? code : '';
  } catch {
    return '';
  }
}

// Sahibin gorunen adi: ulkede countries.js getCountryName (Kriz Masasinin verdigi ad dahil; h.countries ile gelir), devlette
// ve gizli sahipte hukumet karti penceresinin adlandiricisi
function ownerLabel(owner, h) {
  if (!owner) return t('Bağlı değil', 'Not linked');
  const c = h && h.countries;
  if (/^[A-Z]{3}$/.test(owner) && c && typeof c.getCountryName === 'function') {
    try { const n = c.getCountryName(owner); if (n) return n; } catch { /* ad okunamadi */ }
  }
  return ownerName(owner);
}

// Ulke secicisi: haritadaki ulkeler (Natural Earth, kaldirilan yok), Kriz Masasinin ulke kayitlari ve devletler; basta "Bagli degil".
// Bugunku sahip listede yoksa (silinmis devlet) adiyla eklenir.
export function ownerOptions(h, current = '') {
  const out = new Map();
  const c = h && h.countries;
  const removed = (code) => { try { return !!(c && typeof c.isCountryRemoved === 'function' && c.isCountryRemoved(code)); } catch { return false; } };
  try {
    if (c && typeof c.forEachBaseFeature === 'function') {
      c.forEachBaseFeature((f, code) => { if (/^[A-Z]{3}$/.test(code) && !removed(code)) out.set(code, ownerLabel(code, h)); });
    }
  } catch { /* ulke listesi okunamadi */ }
  const v = store.view();
  for (const code of Object.keys(v.countries || {})) if (/^[A-Z]{3}$/.test(code) && !out.has(code) && !removed(code)) out.set(code, ownerLabel(code, h));
  for (const it of v.items || []) {
    if (it && it.type === 'polygon' && it.kind === 'state' && isItemOwner(it.id)) {
      // SPEC-v46 3: haritada kurulan ulke listede de ulkedir; yalniz ayni adli baska bir ulke varsa ayirt edilir
      const name = pick(it, 'title') || t('Adsız ülke', 'Untitled country');
      out.set(it.id, [...out.values()].includes(name) ? t('{name} (yeni ülke)', '{name} (new country)', { name }) : name);
    }
  }
  if (current && !out.has(current)) out.set(current, ownerLabel(current, h));
  const list = [...out].map(([value, text]) => ({ value, label: text || value })).sort((a, b) => a.label.localeCompare(b.label, M.LOCALE));
  return [{ value: '', label: t('Bağlı değil (kimseyi etkilemez)', 'Not linked (affects no one)') }, ...list];
}

// Sahibin para birimi (kart gorunuyorsa): kod ya da eski serbest ad
function currencyOf(owner, desk) {
  if (!owner || owner === HIDDEN_OWNER) return '';
  const card = govCardOf(owner, desk);
  return card && typeof card.currency === 'string' ? card.currency : '';
}
// Birimli yazim (SPEC-v39): simge onde ya da arkada; aylik netin yaninda kur varsa dolar karsiligi
const money = (v, code) => moneyLabel(v, code, fxNow());
const signed = (v, code) => signedLabel(v, code, fxNow());
const netText = (v, code) => { const u = usdHint(v, code, fxNow()); return u ? `${signed(v, code)} (${u})` : signed(v, code); };

const fieldRowOf = (h) => (h && typeof h.fieldRow === 'function'
  ? h.fieldRow
  : (text, control) => el('div.insp-field', {}, el('span.insp-label', {}, text), control));
const readRowOf = (h) => (h && typeof h.readRow === 'function'
  ? h.readRow
  : (text, value) => el('div.insp-field.ro', {}, el('span.insp-label', {}, text), el('div.insp-value', {}, String(value))));

// Aylik tutar kutusu (inceleme 2a bulgu 3). type="number" binlik ayiricili yazimi gecersiz sayardi; metin kutusu hukumet karti
// penceresiyle ayni okuyucuyu kullanir (M.parseAmountText: arayuz dilinin binlik ayiricisi, bosluklar ve SPEC-v36 6.4 kisaltmalari
// "12 Mn", "1,5 Mr", "300 B"). Bos kutu 0'dir; sayi olmayan ya da sinir disindaki yazim reddedilir ve kutu onceki degere doner.
export function parseAmount(text) {
  const s = String(text ?? '').trim();
  if (!s) return 0;
  const n = M.parseAmountText(s);
  return n === null || n < 0 || n > AMOUNT_TOP ? null : n;
}

function amountControl(field, value, aria, unit, onChange) {
  const inp = el('input.input.insp-num.eco-amount', { type: 'text', inputmode: 'decimal', autocomplete: 'off', dataset: { field }, 'aria-label': aria, placeholder: t('ör. 2 Mn', 'e.g. 2M') });
  let last = value;
  const show = (v) => (Number.isFinite(v) ? M.groupedText(v) : '');
  inp.value = show(value);
  inp.zmSetValue = (v) => { last = v; inp.value = show(v); };
  inp.addEventListener('change', () => {
    const n = parseAmount(inp.value);
    if (n === null) {
      toast(t('Sıfır ya da pozitif bir tutar yazın (ör. 2 Mn).', 'Enter zero or a positive amount (e.g. 2M).'), 'error');
      inp.value = show(last);
      return;
    }
    if (n === last) { inp.value = show(n); return; }
    last = n;
    onChange(n);
  });
  return withEcho(markWrite(inp), bigMoney(unit));
}

// Yerel (gondermeyen) secim listesi
function localSelect(field, options, value, onChange, aria = '') {
  const sel = el('select.input', { dataset: { field }, ...(aria ? { 'aria-label': aria } : {}) });
  for (const o of options) sel.append(el('option', { value: o.value }, o.label));
  sel.value = value;
  sel.addEventListener('change', () => onChange(sel.value));
  return markLocal(sel);
}

// ---------------------------------------------------------------- yazim

// Butun economy alani gider (sunucu yamayi alanla degistirir); yeni deger canli ogeden kurulur, cizim anindaki kopyadan degil.
// Gonderilen deger sunucunun yazacagi bicimdir (normalizeEconomy: varsayilan deger yazilmaz).
export function writeEconomy(id, h, build) {
  const cur = h && typeof h.liveItem === 'function' ? h.liveItem(id) : null;
  if (!cur || !isObj(cur.economy)) return null;
  const next = normalizeEconomy(build({ ...cur.economy }));
  if (!next) return null;
  return h.sendItem(id, { economy: next });
}

// "Onar" (son inceleme): ikonun durumu Aktif olur ve eski kayittan kalan economy.state 'damaged' silinir; tek item:update.
// "Kapali" (economy.state 'closed') Kriz Masasinin kendi karari: dokunulmaz. Yalniz Kriz Masasi kartinda (facilityCard) cagrilir.
export function repairPatch(item) {
  if (!item || !isObj(item.economy)) return null;
  const patch = { status: 'active' };
  if (item.economy.state === 'damaged') {
    const n = { ...item.economy };
    delete n.state;
    const next = normalizeEconomy(n);
    if (next) patch.economy = next;
  }
  return patch;
}
function repairFacility(id, h) {
  const cur = h && typeof h.liveItem === 'function' ? h.liveItem(id) : null;
  const patch = repairPatch(cur);
  return patch ? h.sendItem(id, patch) : null;
}

// Asker tasiyan ikon (SPEC-v46 1): bolumun basinda giderini odeyen ulke durur; tesis yalniz istenirse ve gelirsiz dogar
const armed = (item) => ['forces', 'repairs', 'recovering'].some((k) => Array.isArray(item[k]) && item[k].length > 0);

// Tesis yapar: tur, bagli ulke, turun hazir etkisi (SPEC-v36 6.1 tek tik) ve "Orta" tutar (SPEC-v42 3.4)
function makeFacility(item, h, kind, owner) {
  const economy = newFacility(kind, owner, owner ? govCardOf(owner, true) : null);
  if (!economy) return null;
  if (armed(item)) { delete economy.income; delete economy.upkeep; }
  draft = null;
  askedFor = '';
  openState = true;
  return h.sendItem(item.id, { economy });
}

// ---------------------------------------------------------------- etki duzenleyici (SPEC-v36 6.1)

// Alan secicinin gruplari: Toplum sekmesinin gruplari (yalniz etki hedefi olabilenler), sonra ekonomi sayilari. taken: baska
// satirin kullandigi hedefler ('bolum.alan'); o secenekler pasif gelir (ayni hedef iki kez yazilinca normalizeEffects ikincisini
// sessizce atardi; 2A inceleme).
export function effectFieldGroups(taken = null) {
  const off = (id) => !!(taken && taken.has(id));
  const used = new Set();
  const out = [];
  for (const g of M.FIELD_GROUPS) {
    const keys = g.keys.filter((k) => EFFECT_FIELDS.has(`${g.section}.${k}`));
    if (!keys.length) continue;
    keys.forEach((k) => used.add(`${g.section}.${k}`));
    out.push({ label: g.label, options: keys.map((k) => ({ value: `${g.section}.${k}`, label: M.effectFieldLabel(g.section, k), disabled: off(`${g.section}.${k}`) })) });
  }
  const rest = [...EFFECT_FIELDS.keys()].filter((id) => !used.has(id));
  if (rest.length) out.push({ label: t('Ekonomi sayıları', 'Economy figures'), options: rest.map((id) => { const [s, k] = id.split('.'); return { value: id, label: M.effectFieldLabel(s, k), disabled: off(id) }; }) });
  return out;
}

function fieldSelect(field, value, onChange, taken = null) {
  const sel = el('select.input.eco-fx-field', { dataset: { field }, 'aria-label': t('Etkilenen alan', 'Affected field') });
  for (const g of effectFieldGroups(taken)) {
    sel.append(el('optgroup', { label: g.label }, ...g.options.map((o) => el('option', { value: o.value, disabled: o.disabled || undefined }, o.label))));
  }
  sel.value = value;
  sel.addEventListener('change', () => {
    // pasif secenek klavye ya da betikle secilse de ayni hedef ikinci kez yazilmaz: uyar ve geri al
    if (taken && taken.has(sel.value)) {
      toast(t('Bu alanın etkisi zaten var; o satırın tutarını değiştirin.', 'This field already has an effect; change the amount on that row.'), 'error');
      sel.value = value;
      return;
    }
    onChange(sel.value);
  });
  return markWrite(sel);
}

// Sayi etkisinin tutari gecerli mi: '' ya da kisa neden. Sinir shared/effects.js ile ayni (derece ve puan dahil, para ve sayi haric);
// gecersiz tutar normalizeEffects'te satiri sessizce dusururdu (2A inceleme: enflasyona 150 yazinca satir kayboluyordu).
export function effectAmountProblem(section, key, n) {
  const f = EFFECT_FIELDS.get(`${section}.${key}`);
  if (!f) return t('Bu alan etki alamaz.', 'This field cannot take an effect.');
  if (typeof n !== 'number' || !Number.isFinite(n) || n === 0 || (f.type === 'count' && Math.round(n) === 0)) {
    return t('Sıfırdan farklı bir sayı yazın; eksi değer azaltır.', 'Enter a non-zero number; a negative value lowers.');
  }
  const inclusive = f.type === 'level' || f.type === 'percent';
  if (inclusive ? Math.abs(n) > f.amountMax : Math.abs(n) >= f.amountMax) {
    return f.type === 'percent'
      ? t('En çok ±{m} puan yazılabilir.', 'At most ±{m} points.', { m: f.amountMax })
      : t('Tutar çok büyük.', 'The amount is too large.');
  }
  return '';
}

// Etki listesini yazar (normalize: 0 olan satir duser, en cok 8)
function writeEffects(id, h, list) {
  return writeEconomy(id, h, (x) => { const n = { ...x }; const fx = normalizeEffects(list); if (fx) n.effects = fx; else delete n.effects; return n; });
}

// Tek etki satiri: alan secici, derecede "-" deger "+" adimlayici, sayida kutu, sil
function effectRow(item, h, list, i) {
  const e = list[i];
  const f = EFFECT_FIELDS.get(`${e.section}.${e.key}`);
  const base = `economy.effects.${i}`;
  const set = (patch) => writeEffects(item.id, h, list.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const taken = new Set(list.filter((_, k) => k !== i).map((x) => `${x.section}.${x.key}`));
  const sel = fieldSelect(`${base}.field`, `${e.section}.${e.key}`, (v) => {
    const [section, key] = v.split('.');
    const nf = EFFECT_FIELDS.get(v);
    if (!nf) return;
    // derece ile sayi arasinda gecince tutar yeni alanin olcusune doner (derecede +1)
    const amount = nf.type === 'level' ? (Number.isInteger(e.amount) && Math.abs(e.amount) <= EFFECT_LEVEL_STEP_MAX ? e.amount : 1) : (f && f.type === nf.type ? e.amount : 1);
    set({ section, key, amount });
  }, taken);
  let control;
  if (f && f.type === 'level') {
    const step = (d) => () => {
      const next = Math.max(-EFFECT_LEVEL_STEP_MAX, Math.min(EFFECT_LEVEL_STEP_MAX, e.amount + d));
      if (next === 0) { set({ amount: next + d }); return; } // 0 satiri silerdi: sifiri atlar (silmek icin cop)
      set({ amount: next });
    };
    control = el('span.eco-stepper', { role: 'group', 'aria-label': t('Etki basamağı', 'Effect steps') },
      markWrite(el('button.icon-btn.eco-step', { type: 'button', dataset: { field: `${base}.minus` }, 'aria-label': t('Bir basamak azalt', 'One step less'), title: t('Bir basamak azalt', 'One step less'), disabled: e.amount <= -EFFECT_LEVEL_STEP_MAX, onclick: step(-1) }, '\u2212')),
      el('span.eco-step-val', { 'aria-live': 'polite' }, M.effectAmountText(e)),
      markWrite(el('button.icon-btn.eco-step', { type: 'button', dataset: { field: `${base}.plus` }, 'aria-label': t('Bir basamak artır', 'One step more'), title: t('Bir basamak artır', 'One step more'), disabled: e.amount >= EFFECT_LEVEL_STEP_MAX, onclick: step(1) }, '+')));
  } else {
    const inp = el('input.input.insp-num.eco-fx-amount', { type: 'text', inputmode: 'decimal', autocomplete: 'off', dataset: { field: `${base}.amount` }, 'aria-label': t('Etki tutarı (eksi azaltır)', 'Effect amount (minus lowers)') });
    inp.value = M.groupedText(e.amount);
    inp.addEventListener('change', () => {
      const n = M.parseAmountText(inp.value);
      const why = effectAmountProblem(e.section, e.key, n);
      if (why) {
        toast(why, 'error');
        inp.value = M.groupedText(e.amount);
        return;
      }
      set({ amount: n });
    });
    control = withEcho(markWrite(inp), bigMoney());
  }
  const del = markWrite(el('button.icon-btn.eco-fx-del', {
    type: 'button', dataset: { field: `${base}.remove` }, 'aria-label': t('Etkiyi sil', 'Remove the effect'), title: t('Etkiyi sil', 'Remove the effect'),
    onclick: () => writeEffects(item.id, h, list.filter((_, k) => k !== i)),
  }, svgIcon('trash')));
  return el('div.eco-fx-row', { role: 'group', 'aria-label': M.effectText(e) }, sel, control, del);
}

// Yeni etki satirinin hedefi: once genel istikrar, sonra kullanilmayan ilk derece alani
function nextEffectTarget(list) {
  const used = new Set(list.map((e) => `${e.section}.${e.key}`));
  for (const id of ['welfare.stability', ...EFFECT_FIELDS.keys()]) {
    const f = EFFECT_FIELDS.get(id);
    if (f && f.type === 'level' && !used.has(id)) return { section: f.section, key: f.key, amount: 1 };
  }
  return null;
}

// "Kartta simdi" satiri: toplam butun ikonlarindir (bu ikonun payi yongada yazar). Taban ile su anki ayniysa ok yerine toplam:
// "Genel istikrar Orta (butun ikonlar +0,5)". 2A inceleme: "(+0,5)" tek basina bu tesisin yarim calistigi gibi okunuyordu.
export function nowLineText(name, base, now, sumText, fmt = (v) => v) {
  if (now === base) return t('{f} {a} (bütün ikonlar {s})', '{f} {a} (all icons {s})', { f: name, a: fmt(now), s: sumText || '0' });
  return t('{f} {a} → {b}', '{f} {a} → {b}', { f: name, a: fmt(base), b: fmt(now) });
}

// "Kartta simdi (butun ikonlarla): Genel istikrar Orta -> Yuksek" (Kriz Masasi, ham durumdan)
function nowLines(e, item) {
  const owner = e.owner;
  const fx = normalizeEffects(e.effects) || [];
  if (!fx.length || !owner) return null;
  const raw = govCardOf(owner, true);
  if (!raw) {
    return el('p.insp-muted.eco-hint', {}, t('{o} için ülke durumu yok: etki, ülke durumu açılıp alan girilince görünür.', 'There is no country status for {o}: the effect shows once a status with that field exists.', { o: ownerName(owner) }));
  }
  const { card, explain } = M.effectiveCard(raw, store.raw, owner);
  const lines = [];
  for (const x of fx) {
    const id = `${x.section}.${x.key}`;
    const row = explain[id];
    const name = M.effectFieldLabel(x.section, x.key);
    if (!row || !row.applied) { lines.push(t('{f}: taban girilmedi', '{f}: no base set', { f: name })); continue; }
    const fmt = (v) => (EFFECT_FIELDS.get(id).type === 'level' ? M.levelLabel(v) : M.groupedText(v));
    const now = isObj(card[x.section]) ? card[x.section][x.key] : row.value;
    lines.push(nowLineText(name, row.base, now, M.effectAmountText({ ...x, amount: row.sum }), fmt));
  }
  return el('div.eco-now', {}, el('span.eco-now-lab', {}, t('Ülke durumunda şimdi (bütün ikonlarla)', 'In the country status now (all icons)')), ...lines.map((l) => el('span.eco-now-line', {}, l)));
}

// ---------------------------------------------------------------- bolumler

// Kriz Masasi, bagli olmayan isaret. Glif taniniyorsa tek satir oneri ve [Tesis yap]; tanimiyorsa yalniz istendiginde (inspector
// "+ Ekle" satiri) tur ve ulke secicileriyle.
function newCard(item, h) {
  const known = recognizedKind(item);
  if (!known && askedFor !== item.id) return null;
  const fieldRow = fieldRowOf(h);
  if (!draft || draft.id !== item.id) draft = { id: item.id, kind: suggestKind(item), owner: suggestOwner(item, h), other: false, ownerSet: false };
  const d = draft;
  // v36 duman s34: panel ulke verisi gelmeden kurulduysa oneri bos ulkeyle kalmasin; kullanici ulkeyi kendisi secmediyse yeniden sorulur
  if (!d.owner && !d.ownerSet) d.owner = suggestOwner(item, h);
  const det = el('details.insp-more.eco-item.eco-new', { dataset: { economy: item.id } });
  det.open = true;
  det.addEventListener('toggle', () => { if (!det.open && askedFor === item.id) askedFor = ''; });
  const kindSel = localSelect('economy.new.kind', kindOptions(), d.kind, (v) => { d.kind = v; }, t('Tür', 'Kind'));
  const ownerSel = localSelect('economy.new.owner', ownerOptions(h, d.owner), d.owner, (v) => { d.owner = v; d.ownerSet = true; }, t('Bağlı olduğu ülke', 'Linked country'));
  const make = markWrite(el('button.btn.small.primary', {
    type: 'button', dataset: { field: 'economy.create' },
    onclick: () => makeFacility(item, h, kindSel.value || d.kind, ownerSel.value || (d.ownerSet ? '' : suggestOwner(item, h))),
  }, t('Tesis yap', 'Make it a facility')));
  const pickers = [fieldRow(t('Tür', 'Kind'), kindSel), fieldRow(t('Bağlı olduğu ülke', 'Linked country'), ownerSel)];
  const fx = presetEffects(d.kind);
  const body = [];
  const army = armed(item);
  if (army) {
    const also = el('details.eco-other', {}, el('summary', { dataset: { field: 'economy.also' } }, t('Tesis olarak da işle', 'Also make it a facility')), el('div.eco-body', {},
      el('p.insp-muted', {}, t('Hava üssü ya da liman gibi ülkenin durumunu da etkileyen birlikler için. Gelirsiz başlar.', 'For units that also affect the country, such as an air base or a port. It starts without income.')),
      ...pickers, el('div.insp-row-btns', {}, make)));
    also.open = d.other;
    also.addEventListener('toggle', () => { d.other = also.open; });
    body.push(payerRow(item), also);
  } else if (known && d.owner) {
    body.push(el('p.eco-suggest', {}, t('İkona göre tür: {k}. {o} ülkesine bağlı tesis yapılsın mı?', 'Kind from the icon: {k}. Make it a facility of {o}?',
      { k: M.KIND_LABEL(d.kind), o: ownerLabel(d.owner, h) })));
    if (fx) body.push(el('p.insp-muted.eco-hint', {}, t('Hazır etki: {fx}', 'Ready effect: {fx}', { fx: fx.map((e) => M.effectText(e)).join(', ') })));
    const other = el('details.eco-other', {}, el('summary', {}, t('Tür ya da ülke başka', 'Different kind or country')), el('div.eco-body', {}, ...pickers));
    other.open = d.other;
    other.addEventListener('toggle', () => { d.other = other.open; });
    body.push(el('div.insp-row-btns', {}, make), other);
  } else {
    body.push(el('p.insp-muted', {}, t('Bir ülkeye bağlanan ikon o ülkenin durumunu etkiler: istikrar gibi dereceleri ve kasasını. Hasar alınca etkisi yarıya iner, yok edilince kalkar.',
      'An icon linked to a country affects its status: levels such as stability, and its treasury. When damaged its effect halves; when destroyed it is gone.')));
    body.push(...pickers);
    if (!d.owner) body.push(el('p.insp-muted.eco-hint', {}, t('İkonun bulunduğu ülke bulunamadı; listeden seçin.', 'The country under the icon was not found; choose it from the list.')));
    body.push(el('div.insp-row-btns', {}, make));
  }
  det.append(
    el('summary.insp-more-sum', {}, svgIcon('box', 'insp-sec-ico'),
      el('span.insp-more-title', {}, t('Ülkeye etkisi', 'Effect on a country')),
      el('span.zm-sec-sum', {}, army ? t('tesis değil', 'not a facility') : known ? t('öneri', 'suggestion') : t('bağlı değil', 'not linked'))),
    el('div.insp-more-body.eco-body', {}, ...body));
  return det;
}

function summaryLine(e, net, currency, h) {
  if (ownerGone(e.owner)) return [M.KIND_LABEL(e.kind), t('sahibi yok, seçin', 'no owner, pick one')].join(' · ');
  const parts = [M.KIND_LABEL(e.kind), ownerLabel(e.owner, h)];
  if (net !== null) parts.push(t('{v}/ay', '{v}/month', { v: shortMoney(net, currency, fxNow(), { signed: true }) })); // baslikta kisa: "+262 Mr IQD/ay"; tam rakam "Rakamlar"da
  return parts.filter(Boolean).join(' · ');
}

// Etki yongalari: "Genel istikrar +1" (kosulun carpani uygulanmis haliyle; hasarlida "+0,5")
function effectChips(fx, factor, currency) {
  if (!fx.length) return null;
  const unit = currencyLabel(currency, fxNow());
  return el('ul.eco-chips', { 'aria-label': t('Etkiler', 'Effects') }, ...fx.map((e) => el('li.eco-chip', {}, M.effectText(e, factor, unit))));
}

// "Yok / Kucuk / Orta / Buyuk": tutari sahibin kartindan turetir (SPEC-v36 2.4); kart ya da taban yoksa dugme yok. Turun hemen altinda,
// o anki boy secili (SPEC-v42 3.4); elle yazilmis tutarda hicbiri secili degil
function sizeButtons(item, e, h) {
  const card = e.owner ? govCardOf(e.owner, true) : null;
  const p = amountPresets(card, e.kind);
  if (!p) return null;
  const on = amountSize(card, { kind: e.kind, [p.field]: e[p.field] }); // yalniz bu satirin alani: elle yazilmis oteki tutara dokunulmaz
  const names = { none: t('Yok', 'None'), small: t('Küçük', 'Small'), medium: t('Orta', 'Medium'), large: t('Büyük', 'Large') };
  const what = p.field === 'upkeep' ? t('gider', 'upkeep') : t('gelir', 'income');
  return el('div.eco-sizes', { role: 'group', 'aria-label': t('Aylık {w}', 'Monthly {w}', { w: what }) },
    el('span.eco-sizes-lab', {}, t('Aylık {w}', 'Monthly {w}', { w: what })),
    ...['none', ...AMOUNT_PRESETS.sizes].map((size) => markWrite(el('button.btn.small.eco-size', {
      type: 'button', dataset: { field: `economy.size.${size}` }, 'aria-pressed': String(on === size),
      title: t('{s}: ayda {v}', '{s}: {v} a month', { s: names[size], v: money(p[size] || 0, currencyOf(e.owner, true)) }),
      onclick: () => writeEconomy(item.id, h, (x) => ({ ...x, [p.field]: p[size] || 0 })),
    }, names[size]))),
    el('span.eco-sizes-now', {}, on ? '' : t('elle yazıldı', 'entered by hand')));
}

// Kriz Masasi, tesis: ozet ve etki yongalari, "Kartta simdi", tek durum notu ve "Kapali" anahtari, tur ve ulke, etki duzenleyici,
// "Rakamlar" alt bolumu (gelir, gider, not, aylik net), "Karti ac" ve "..." altinda "Tesisi kaldir"
function facilityCard(item, h) {
  const e = item.economy;
  const id = item.id;
  const fieldRow = fieldRowOf(h);
  const readRow = readRowOf(h);
  const currency = currencyOf(e.owner, true);
  const cond = M.conditionOf(item); // SPEC-v41 4.5: cevredeki birliklerle (isgal, abluka)
  const net = facilityNet(item, isSiege(cond) ? new Map([[id, cond]]) : null);
  const fx = normalizeEffects(e.effects) || [];
  const factor = M.CONDITION_FACTOR(cond);
  const det = el('details.insp-more.eco-item', { dataset: { economy: id } });
  det.open = openState === null ? true : openState;
  det.addEventListener('toggle', () => { openState = det.open; });
  const rows = [];
  if (armed(item)) {
    rows.push(payerRow(item));
    // eski kayit: birlik bu bolumden baglaninca tesis geliri dogmustu
    if (e.income) rows.push(el('div.ac-held', {}, el('p.hint', {}, t('Bu birlik tesis olarak ülkeye ayda {v} gelir yazıyor.', 'As a facility this unit adds {v} a month to the income of the country.', { v: money(e.income, currency) })),
      markWrite(el('button.btn.small', { type: 'button', dataset: { field: 'economy.noIncome' }, onclick: () => writeEconomy(id, h, (x) => ({ ...x, income: 0 })) }, t('Geliri kaldır', 'Remove the income')))));
  }
  rows.push(effectChips(fx, factor, currency));
  rows.push(nowLines(e, item));
  // tek durum (SPEC-v36 2.2): ikonun durum yongalari surer; burada aciklama ve "Kapali" anahtari
  // eski kayit (v35): hasar ikonun durumunda degil economy.state'te; durum yongasi Aktif gorunur, not bunu soyler
  const oldDamage = cond === 'damaged' && e.state === 'damaged' && item.status !== 'damaged';
  const why = oldDamage
    ? t('Hasarlı (eski kayıttan kalan tesis hasarı): gelir ve etkiler yarıda. İkonun durum yongası bu hasarı göstermez; Onar düğmesi düzeltir.',
      'Damaged (facility damage left from an old save): income and effects are halved. The icon status chips do not show this damage; the Repair button fixes it.')
    : isSiege(cond) ? '' : M.conditionNote(cond);
  rows.push(...siegeControls(item, cond, { write: (build) => writeEconomy(id, h, build), money: (v) => money(v, currency) }));
  if (why) rows.push(el('p.insp-muted.eco-hint.eco-cond', { dataset: { cond } }, why));
  if (cond === 'damaged' || cond === 'destroyed') {
    rows.push(el('div.insp-row-btns', {}, markWrite(el('button.btn.small', {
      type: 'button', dataset: { field: 'economy.repair' },
      title: t('İkonun durumu Aktif olur, tesis tam gelir ve etkiyle çalışır; Kapalı ayarına dokunulmaz (Ctrl+Z geri alır).',
        'The icon status becomes Active and the facility works with full income and effect; the Closed setting is kept (Ctrl+Z undoes it).'),
      onclick: () => repairFacility(id, h),
    }, t('Onar', 'Repair')))));
  }
  const closed = el('input', { type: 'checkbox', dataset: { field: 'economy.closed' } });
  closed.checked = e.state === 'closed';
  closed.addEventListener('change', () => writeEconomy(id, h, (x) => { const n = { ...x }; if (closed.checked) n.state = 'closed'; else delete n.state; return n; }));
  rows.push(el('label.insp-check.eco-closed', { title: t('Kriz Masası kapattı: gelir, gider ve etki yok', 'Closed by the Crisis Staff: no income, expenses or effects') },
    markWrite(closed), el('span', {}, t('Kapalı (gelir, gider ve etki durur)', 'Closed (income, expenses and effects stop)'))));
  if (ownerGone(e.owner)) rows.push(el('p.eco-orphan', { role: 'status' }, t('Sahibi yok: bağlı olduğu ülke silindi, geliri ve etkisi kimseye gitmiyor. Yeni ülkesini seçin.', 'No owner: the country it was linked to was deleted, so its income and effects go to no one. Pick its new country.')));
  rows.push(fieldRow(t('Bağlı olduğu ülke', 'Linked country'), h.selectControl('economy.owner', ownerOptions(h, e.owner || ''), e.owner || '',
    (v) => writeEconomy(id, h, (x) => { const n = { ...x }; if (v) n.owner = v; else delete n.owner; return n; }))));
  rows.push(fieldRow(t('Tür', 'Kind'), h.selectControl('economy.kind', kindOptions(), e.kind,
    (v) => writeEconomy(id, h, (x) => { const n = { ...x, kind: v, ...amountsForKindChange(x.owner ? govCardOf(x.owner, true) : null, x, v) }; const next = effectsForKindChange(x.effects, x.kind, v); if (next) n.effects = next; else delete n.effects; return n; }))));
  rows.push(sizeButtons(item, e, h));
  if (!e.owner) rows.push(el('p.insp-muted.eco-hint', {}, t('Bir ülkeye bağlı olmayan ikon kimseyi etkilemez.', 'An icon not linked to a country affects no one.')));
  // etki duzenleyici
  const fxBox = el('div.eco-fx', { role: 'group', 'aria-label': t('Etkiler', 'Effects') }, el('div.eco-fx-head', {}, t('Etkiler', 'Effects')));
  fx.forEach((_, i) => fxBox.append(effectRow(item, h, fx, i)));
  const nextFx = nextEffectTarget(fx);
  const addBtns = [];
  if (fx.length < EFFECTS_MAX && nextFx) {
    addBtns.push(markWrite(el('button.btn.small', { type: 'button', dataset: { field: 'economy.effects.add' }, onclick: () => writeEffects(id, h, [...fx, nextFx]) }, t('+ Etki ekle', '+ Add an effect'))));
  }
  const preset = presetEffects(e.kind);
  if (preset && !sameEffects(fx, preset)) {
    addBtns.push(markWrite(el('button.btn.small', {
      type: 'button', dataset: { field: 'economy.effects.preset' }, title: preset.map((x) => M.effectText(x)).join(', '),
      onclick: () => writeEffects(id, h, preset),
    }, t('Hazır etkiyi koy', 'Use the ready effect'))));
  }
  if (!fx.length) fxBox.append(el('p.insp-muted.eco-hint', {}, t('Etki yok: bu ikon ülkenin derecelerini değiştirmiyor.', 'No effect: this icon does not change the levels of the country.')));
  if (addBtns.length) fxBox.append(el('div.insp-row-btns', {}, ...addBtns));
  rows.push(fxBox);
  // Rakamlar
  const unit = currencyLabel(currency, fxNow());
  const amountRow = (key, text) => fieldRow(text, amountControl(`economy.${key}`, Number.isFinite(e[key]) ? e[key] : 0, text, unit,
    (v) => writeEconomy(id, h, (x) => ({ ...x, [key]: v }))));
  const note = el('textarea.input.insp-textarea.eco-note', { rows: 2, maxLength: ECONOMY_NOTE_MAX, dataset: { field: 'economy.note' } });
  note.value = e.note || '';
  note.addEventListener('change', () => {
    const v = note.value.trim();
    if (v === (e.note || '')) return;
    writeEconomy(id, h, (x) => { const n = { ...x }; if (v) n.note = v; else delete n.note; return n; });
  });
  const nums = el('details.eco-numbers', { dataset: { field: 'economy.numbers' } });
  nums.open = numbersOpen;
  nums.addEventListener('toggle', () => { numbersOpen = nums.open; });
  nums.append(el('summary', {}, t('Rakamlar: ayda {v}', 'Figures: {v} a month', { v: signed(net, currency) })),
    el('div.eco-body', {},
      amountRow('income', unit ? t('Aylık gelir ({c})', 'Monthly income ({c})', { c: unit }) : t('Aylık gelir', 'Monthly income')),
      amountRow('upkeep', unit ? t('Aylık gider ({c})', 'Monthly expenses ({c})', { c: unit }) : t('Aylık gider', 'Monthly expenses')),
      readRow(t('Aylık net', 'Monthly net'), netText(net, currency)),
      fieldRow(t('Not', 'Note'), markWrite(note), 'grow')));
  rows.push(nums);
  const btns = [];
  if (e.owner && govCardOf(e.owner, true)) {
    btns.push(markLocal(el('button.btn.small', {
      type: 'button', dataset: { field: 'economy.card' }, onclick: () => openGovDialog(e.owner, { tab: 'treasury' }),
    }, t('Ülke durumunu aç', 'Open the country status'))));
  }
  const remove = markWrite(el('button.btn.small.danger', {
    type: 'button', dataset: { field: 'economy.remove' },
    title: t('İkon haritada kalır; yalnız ülkeye etkisi silinir (Ctrl+Z geri alır).', 'The icon stays on the map; only its effect on the country is removed (Ctrl+Z undoes it).'),
    onclick: () => { openState = null; return h.sendItem(id, { economy: null }); },
  }, t('Tesisi kaldır', 'Remove the facility')));
  rows.push(el('div.insp-row-btns', {}, ...btns, moreMenu('economy.more', [remove])));
  det.append(
    el('summary.insp-more-sum', {}, svgIcon('box', 'insp-sec-ico'),
      el('span.insp-more-title', {}, t('Ülkeye etkisi', 'Effect on a country')),
      el('span.zm-sec-sum', {}, summaryLine(e, net, currency, h))),
    el('div.insp-more-body.eco-body', {}, ...rows.filter(Boolean)));
  return det;
}

// Delege, gozlemci ve "Gozuyle bak": tek satir ozet (tur, ulke, durum); rakam ve etki yalniz sunucu gonderdiyse (sahibin delegasyonu)
function readOnlySection(item, h) {
  const e = M.viewEconomy(item); // onizlemede Kriz Masasinin ham economy alani (v35 son inceleme)
  if (!e || !economyKind(e.kind)) return null;
  const readRow = readRowOf(h);
  const numbers = e.income !== undefined || e.upkeep !== undefined;
  const fx = normalizeEffects(e.effects) || [];
  const owner = typeof e.owner === 'string' ? e.owner : '';
  const currency = numbers || fx.length ? currencyOf(owner, false) : '';
  const view = { economy: e, status: item.status }; // SPEC-v36 2.2: ikonun durumu da carpana girer (asama 1 acik kalani)
  const cond = facilityCondition(view);
  const line = [M.KIND_LABEL(e.kind), ownerLabel(owner, h), M.conditionLabel(cond)].filter(Boolean).join(' · ');
  const rows = [el('p.eco-ro-line', {}, line)];
  if (cond !== 'ok') rows.push(el('p.insp-muted.eco-hint', {}, M.conditionNote(cond)));
  if (fx.length) rows.push(effectChips(fx, M.CONDITION_FACTOR(cond), currency));
  if (numbers) {
    rows.push(readRow(t('Aylık gelir', 'Monthly income'), money(Number.isFinite(e.income) ? e.income : 0, currency)));
    rows.push(readRow(t('Aylık gider', 'Monthly expenses'), money(Number.isFinite(e.upkeep) ? e.upkeep : 0, currency)));
    rows.push(readRow(t('Aylık net', 'Monthly net'), netText(facilityNet(view), currency)));
  }
  if (typeof e.note === 'string' && e.note) rows.push(readRow(t('Not', 'Note'), e.note));
  if (owner && owner !== HIDDEN_OWNER && govCardOf(owner, false)) {
    rows.push(el('div.insp-row-btns', {}, markLocal(el('button.btn.small', {
      type: 'button', dataset: { field: 'economy.card' }, onclick: () => openGovDialog(owner),
    }, t('Ülke durumunu aç', 'Open the country status')))));
  }
  const sec = typeof h.section === 'function'
    ? h.section(t('Ülkeye etkisi', 'Effect on a country'), ...rows)
    : el('section.insp-sec', {}, el('h4.insp-sec-title.zm-sec-label', {}, t('Ülkeye etkisi', 'Effect on a country')), ...rows);
  sec.classList.add('eco-item', 'eco-ro');
  return sec;
}

// buildItem bolumu: yalniz isaret (marker). Kriz Masasi baglar ve duzenler; oteki izleyici yalniz okur. Sade isarette (glif
// taninmiyor, istenmedi) null: inspector bos birlik karti ile birlikte tek "+ Ekle" satiri gosterir.
export function economySection(model, h = {}) {
  const item = model && model.item;
  if (!item || item.type !== 'marker') return null;
  if (!model.fullAdmin) return readOnlySection(item, h);
  return isObj(item.economy) ? facilityCard(item, h) : newCard(item, h);
}

// Yeniden cizim imzasi (inspector.js signature): tesis alanlari ogenin kendisindedir (flat); burada yalniz ogenin disindan gelenler,
// yani sahibin gorunen adi, kartinin varligi, para birimi ve "Kartta simdi" satirinin dayandigi etkin deger
export function economySig(model) {
  try {
    const item = model && model.item;
    if (!item || item.type !== 'marker') return '';
    const desk = !!model.fullAdmin;
    const C = desk && armed(item) ? costNow() : null; // gider ya da odeyen degisince panel tazelenir
    const paid = C ? C.costSig(item) : '';
    const e = desk ? item.economy : item.economyView;
    if (!isObj(e) || !e.owner) return desk && !isObj(e) ? `bos|${askedFor === item.id ? 1 : 0}|${paid}` : '';
    const card = govCardOf(e.owner, desk);
    const now = desk && card && Array.isArray(e.effects) ? M.effectiveCard(card, store.raw, e.owner).explain : 0;
    const cur = currencyOf(e.owner, desk);
    const W = desk ? M.siegeNow() : null;
    const siege = W ? [W.map.get(item.id) || '', W.hidden.some((x) => x.id === item.id), W.by(item.id), W.by(item.id, true), ...(W.doubt && W.doubt.has(item.id) ? [W.doubt.get(item.id)] : [])] : 0;
    const sig = [e.owner, ownerName(e.owner), !!card, cur, now, desk && card ? [card.econ && card.econ.gdp, card.baseIncome] : 0, ...(paid ? [paid] : [])];
    if (siege) sig.push(siege);
    if (cur) sig.push(fxSig(cur)); // SPEC-v39: kur ya da para listesi degisince tutarlar yeniden yazilir
    return JSON.stringify(sig);
  } catch {
    return '';
  }
}
