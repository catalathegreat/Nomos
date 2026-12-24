// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Isgal ve abluka ekran parcalari (docs/SPEC-v41.md 4.5, 4.6):
// ikon panelindeki durum kutusu ("Isgal altinda", nedeni, gelire etkisi, "Isgal edildi say", "Çevredeki birlikler etkilesin") ve ulke
// penceresindeki ozet serit. Yazim panelden gelen write ile (writeEconomy: butun economy alani, nearby korunur). Delege yalniz kendi
// kopyasinda yazani okur: birlik adi ve oneri yalniz Kriz Masasinda.
import { store } from './store.js';
import { el } from './ui.js';
import { markWrite, markLocal } from './offline.js';
import { t, pick } from '/shared/i18n.js';
import { CONDITIONS } from '/shared/effects.js';
import { NO_SIEGE } from '/shared/economy.js';
import * as M from './gov-model.js';
import { SIEGE_SVG } from './siege-mark.js';

const SIEGE = ['occupied', 'blockaded'];
export const isSiege = (c) => SIEGE.includes(c);

const icon = (c) => el('span.siege-ico', { 'aria-hidden': 'true', html: SIEGE_SVG[c] });

const namesOf = (ids) => {
  const list = ids.map((id) => store.rawItem(id)).filter(Boolean).map((it) => pick(it, 'title') || t('Adsız birlik', 'Untitled unit'));
  return list.slice(0, 3).join(', ') + (list.length > 3 ? ` +${list.length - 3}` : '');
};
const held = (c) => (c === 'occupied' ? t('İşgal edildi say', 'Count as occupied') : t('Abluka altında say', 'Count as blockaded'));
const setState = (write, state) => write((x) => { const n = { ...x }; if (state) n.state = state; else delete n.state; return n; });

// Ikon paneli, Kriz Masasi. write(build): economy alanini yazar; money(v): aylik tutar yazisi. Doner: dugum listesi
export function siegeControls(item, condition, { write, money }) {
  const e = item.economy;
  const out = [];
  const W = M.siegeNow();
  const byHand = isSiege(e.state);
  if (isSiege(condition)) {
    const foes = W && !byHand ? namesOf(W.by(item.id)) : '';
    const why = byHand ? t('Kriz Masası böyle saydı.', 'Set by the Crisis Staff.')
      : condition === 'occupied' ? t('Yakında daha güçlü düşman birliği var: {list}', 'A stronger enemy unit is close: {list}', { list: foes })
        : t('Limanın önünde daha güçlü düşman gemileri var: {list}', 'Stronger enemy ships are off the port: {list}', { list: foes });
    const blind = W && !byHand && W.doubt ? W.doubt.get(item.id) : null; // SPEC-v49 P-1
    const income = Number.isFinite(e.income) ? e.income : 0;
    out.push(el('div.siege-box', { dataset: { siege: condition }, role: 'status' },
      icon(condition),
      el('div.siege-text', {},
        el('strong', {}, M.conditionLabel(condition)),
        el('span', {}, why),
        blind ? el('span', {}, t('Gerçekte tutulmuyor: ülkenin delegasyonu buradaki {list} birliğini görmüyor.', 'It is not really held: the delegation of the country cannot see {list} here.', { list: namesOf(blind) })) : null,
        income > 0 ? el('span', {}, t('Aylık gelir: {a} yerine {b}', 'Monthly income: {b} instead of {a}', { a: money(income), b: money(income * CONDITIONS[condition].income) })) : null,
        byHand ? null : el('span.siege-soft', {}, t('Birlik gidince kendiliğinden biter.', 'Ends on its own when the unit leaves.'))),
      byHand ? markWrite(el('button.btn.small', { type: 'button', dataset: { field: 'economy.siege.hand' }, onclick: () => setState(write, '') },
        e.state === 'occupied' ? t('İşgal bitti', 'Occupation over') : t('Abluka bitti', 'Blockade over'))) : null));
  }
  const hint = W && !byHand ? W.hidden.find((h) => h.id === item.id) : null;
  if (hint) {
    out.push(el('div.siege-box.siege-hidden', { dataset: { siege: 'hidden' } },
      icon(hint.condition),
      el('div.siege-text', {},
        el('strong', {}, hint.condition === 'occupied' ? t('Gizli bir birlik burayı tutuyor', 'A hidden unit holds this place') : t('Gizli gemiler limanı kapatıyor', 'Hidden ships are closing the port')),
        el('span', {}, t('{list}. Ülkenin delegasyonu görmediği için sayılmadı.', '{list}. Not counted because the delegation of the country cannot see it.', { list: namesOf(W.by(item.id, true)) }))),
      markWrite(el('button.btn.small.primary', { type: 'button', dataset: { field: 'economy.siege.hand' }, onclick: () => setState(write, hint.condition) }, held(hint.condition)))));
  }
  if (e.owner && !NO_SIEGE.has(e.kind)) {
    const near = el('input', { type: 'checkbox', dataset: { field: 'economy.nearby' } });
    near.checked = e.nearby !== false;
    near.addEventListener('change', () => write((x) => { const n = { ...x }; if (near.checked) delete n.nearby; else n.nearby = false; return n; }));
    out.push(el('label.insp-check.eco-nearby', { title: t('Düşman kara birliği 15 km içinde daha güçlüyse tesis işgal, düşman gemileri 100 km içinde daha güçlüyse liman abluka altında sayılır.',
      'The facility counts as occupied when a stronger enemy land unit is within 15 km, and a port as blockaded when stronger enemy ships are within 100 km.') },
    markWrite(near), el('span', {}, t('Çevredeki birlikler etkilesin', 'Nearby units affect it'))));
  }
  return out;
}

// Ulke penceresi: "2 tesis işgal altında, 1 liman abluka altında" ve ikonlar; Kriz Masasinda gizli birlik onerileri. rows:
// gov-model.js facilityRows (delegede yalniz gordugu tesisler ve hallerin kendi kopyasindaki yazisi). Gosterilecek sey yoksa null
export function siegeStrip({ owner, rows, desk, onShow, write }) {
  const by = (c) => rows.filter((r) => r.condition === c);
  const a = by('occupied');
  const b = by('blockaded');
  const W = desk ? M.siegeNow() : null;
  const hints = W ? W.hidden.filter((h) => h.owner === owner && rows.some((r) => r.id === h.id)) : [];
  if (!a.length && !b.length && !hints.length) return null;
  const parts = [];
  if (a.length) parts.push(t('{n} tesis işgal altında', a.length === 1 ? '1 facility occupied' : '{n} facilities occupied', { n: a.length }));
  if (b.length) parts.push(t('{n} liman abluka altında', b.length === 1 ? '1 port blockaded' : '{n} ports blockaded', { n: b.length }));
  const name = (r) => r.title || M.KIND_LABEL(r.kind);
  const chip = (r) => markLocal(el('button.siege-chip', { type: 'button', dataset: { field: `gov.siege.${r.id}` }, title: t('Haritada göster', 'Show on map'), onclick: () => onShow(r.id) }, icon(r.condition), name(r)));
  return el('section.siege-strip', { dataset: { part: 'siege' }, 'aria-label': t('İşgal ve abluka', 'Occupation and blockade') },
    parts.length ? el('strong.siege-head', {}, parts.join(', ')) : null,
    a.length || b.length ? el('div.siege-chips', {}, ...[...a, ...b].map(chip)) : null,
    ...hints.map((h) => {
      const r = rows.find((x) => x.id === h.id);
      return el('div.siege-hint', {},
        el('span', {}, h.condition === 'occupied' ? t('Gizli bir birlik {x} tesisini tutuyor.', 'A hidden unit holds {x}.', { x: name(r) }) : t('Gizli gemiler {x} limanını kapatıyor.', 'Hidden ships are closing {x}.', { x: name(r) })),
        markWrite(el('button.btn.sm', { type: 'button', dataset: { field: `gov.siege.${h.id}.count` }, onclick: () => write(h.id, h.condition) }, held(h.condition))));
    }));
}
