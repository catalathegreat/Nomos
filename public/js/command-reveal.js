// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). "Kendi tarafina goster" secenegi (docs/SPEC-v25.md 5.3):
// bolme, birlestirme, komutanlik kurma ve baglama pencereleri ayni blogu kullanir. Kurallar shared/command.js'te (closedToOwnSide,
// revealPlan, ownViewers); burada yalniz cizim ve secim. Hicbir sey yazmaz: value() istegin reveal alanini verir.
import { store } from './store.js';
import { el } from './ui.js';
import { seedWarning } from './panels/party-visibility.js';
import { t, pick } from '/shared/i18n.js';
import { closedToOwnSide, ownViewers, revealPlan, treeLosses } from '/shared/command.js';
import { seedSiblings } from '/shared/units-split.js';

let seq = 0;
const uniq = (list) => [...new Set(list)];
const rawFaction = (id) => (store.raw.factions || []).find((f) => f.id === id) || null;
const nameOfProfile = (id) => { const p = (store.raw.profiles || []).find((x) => x.id === id); return p ? pick(p, 'displayName') || p.username : ''; };
const nameOfGroup = (id) => { const g = (store.raw.groups || []).find((x) => x.id === id); return g ? pick(g, 'name') : ''; };
const nameText = (x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? pick(x, 'name') || pick(x, 'displayName') || x.username || '' : '');

// Kendi tarafin gorenlerinin adlari (0.7): girisler, yoksa kabineler
export function ownViewerNames(factionId) {
  const own = ownViewers(store.raw, factionId);
  return [...own.profiles.map(nameOfProfile), ...own.groups.map(nameOfGroup)].filter(Boolean);
}

export const hasOwnViewers = (factionId) => {
  const own = ownViewers(store.raw, factionId);
  return own.profiles.length + own.groups.length > 0;
};

// Kapali ogeler ve tarafi; kapali yoksa ya da tarafin girisi ve kabinesi yoksa null (secenek hic cikmaz, 5.3d)
export function closedInfo(ids) {
  const list = uniq((Array.isArray(ids) ? ids : []).filter((id) => store.rawItem(id)));
  const closed = closedToOwnSide(store.raw, list);
  const all = uniq([...closed.hidden, ...closed.approx, ...closed.strength]);
  if (!all.length) return null;
  const owner = store.rawItem(all[0]);
  const factionId = owner ? owner.factionId : '';
  if (!factionId || !hasOwnViewers(factionId)) return null;
  return { ids: list, closed, all, factionId };
}

// 5.3a sayim satirlari
export function closedLines({ hidden, approx, strength }) {
  return [
    hidden.length ? t('{n} birliği kendi tarafı görmüyor', hidden.length === 1 ? '{n} unit is not seen by its own side' : '{n} units are not seen by their own side', { n: hidden.length }) : '',
    approx.length ? t('{n} birliği yalnız tahminle görüyor', approx.length === 1 ? '{n} is seen only as an estimate' : '{n} are seen only as estimates', { n: approx.length }) : '',
    strength.length ? t('{n} birliğin gücü gizli', strength.length === 1 ? '{n} has hidden strength' : '{n} have hidden strength', { n: strength.length }) : '',
  ].filter(Boolean);
}

// Kabine uyeleri: adlar; baska tarafa da bagli uye isaretlenir (5.3c)
function cabinetMembers(factionId, groupIds) {
  const others = (p) => (store.raw.factions || []).filter((f) => f.id !== factionId && f.parties
    && ((f.parties.profiles || []).includes(p.id) || (f.parties.groups || []).some((g) => (p.groupIds || []).includes(g))));
  return (store.raw.profiles || []).filter((p) => p.role !== 'admin' && (p.groupIds || []).some((g) => groupIds.includes(g))).map((p) => {
    const also = others(p).map((f) => f.name).filter(Boolean);
    const name = pick(p, 'displayName') || p.username;
    return also.length ? t('{n} (ayrıca {p})', '{n} (also {p})', { n: name, p: also.join(', ') }) : name;
  });
}

// 3.13: ayni tahmin tohumunu paylasan birlikler; "goster" kesin sayi acinca kardesler de hesaplanabilir
const hasSeedSiblings = (ids) => seedSiblings(store.raw.items, ids).length > 0;

// 5.3: null (kapali oge yok, sorulmaz) ya da { node, value(), showing(), refresh(), state() }.
//   value() -> istegin reveal alani ({ key, strength?, cabinets? }) ya da undefined (gizli birak ya da acilacak bir sey yok)
//   opts: { onChange(), initial: { show, strength, cabinets }, compact }
export function revealBlock(ids, { onChange = null, initial = null, compact = false } = {}) {
  let info = closedInfo(ids);
  if (!info) return null;
  const st = { show: true, strength: true, cabinets: false, ...(initial || {}) };
  const name = `zm-reveal-${++seq}`;
  const node = compact ? el('div.cmd-reveal.compact', { role: 'group', dataset: { field: 'reveal' } }) : el('fieldset.cmd-reveal', { dataset: { field: 'reveal' } });
  let plan = { changes: [], names: [], key: '' };

  const changed = () => { paint(); if (onChange) onChange(); };
  const box = (type, checked, text, on, field) => {
    const input = el('input', { type, name: type === 'radio' ? name : undefined, dataset: { field } });
    input.checked = checked;
    input.addEventListener('change', () => on(input.checked));
    return el('label.check', {}, input, el('span', {}, text));
  };

  function paint() {
    const faction = rawFaction(info.factionId);
    const own = ownViewers(store.raw, info.factionId);
    const cabs = faction && faction.parties && Array.isArray(faction.parties.groups) ? faction.parties.groups.filter((g) => nameOfGroup(g)) : [];
    const canCab = own.profiles.length > 0 && cabs.length > 0;
    const hiddenPower = info.all.some((id) => (store.rawItem(id) || {}).forcesHidden);
    plan = revealPlan(store.raw, info.ids, { strength: st.strength, cabinets: canCab && st.cabinets });
    const names = plan.names.map(nameText).filter(Boolean);
    const shownNames = names.length ? names : ownViewerNames(info.factionId);
    const inherits = info.all.some((id) => { const v = (store.rawItem(id) || {}).visibility; return !v || v.mode === 'inherit'; });
    const active = node.contains(document.activeElement) ? (document.activeElement.dataset || {}).field : '';
    const cabNote = t('Üyeler: {m}. Kabineye sonradan giren de görür.', 'Members: {m}. Anyone who joins the cabinet later sees it too.',
      { m: cabinetMembers(info.factionId, canCab ? cabs : own.groups).join(', ') || t('henüz yok', 'none yet') });
    node.replaceChildren(...[
      el(compact ? 'span.cmd-reveal-title' : 'legend', {}, closedLines(info.closed).join(' · ')),
      box('radio', st.show, t('Kendi tarafına göster: {n}', 'Show to their own side: {n}', { n: shownNames.join(', ') }), (on) => { if (on) { st.show = true; changed(); } }, 'reveal.show'),
      st.show && hiddenPower ? el('div.cmd-reveal-sub', {}, box('checkbox', st.strength, t('Güç sayılarını da', 'Strength numbers too'), (on) => { st.strength = on; changed(); }, 'reveal.strength')) : null,
      st.show && canCab ? el('div.cmd-reveal-sub', {}, box('checkbox', st.cabinets, t('Kabineleri de ekle: {c}', 'Add cabinets too: {c}', { c: cabs.map(nameOfGroup).join(', ') }),
        (on) => { st.cabinets = on; changed(); }, 'reveal.cabinets'), st.cabinets ? el('p.hint', {}, cabNote) : null) : null,
      st.show && !own.profiles.length ? el('p.hint', {}, cabNote) : null,
      st.show && inherits ? el('p.hint', {}, t('Katmandan görünürlük alan ikon bundan sonra katmanı izlemez.', 'An icon that takes its visibility from the layer no longer follows the layer.')) : null,
      st.show && hasSeedSiblings(info.all) ? el('p.hint', {}, seedWarning()) : null,
      box('radio', !st.show, t('Gizli bırak', 'Keep hidden'), (on) => { if (on) { st.show = false; changed(); } }, 'reveal.keep'),
    ].filter(Boolean));
    if (active) {
      const back = [...node.querySelectorAll('input')].find((x) => x.dataset && x.dataset.field === active);
      if (back) { try { back.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
    }
  }
  paint();
  return {
    node,
    // ozet, pencerenin GOSTERDIGI kumenindir (5.3d); refresh yeniden hesaplar
    value: () => (st.show && plan.key && plan.changes.length
      ? { key: plan.key, ...(st.strength ? { strength: true } : {}), ...(st.cabinets ? { cabinets: true } : {}) } : undefined),
    showing: () => st.show,
    changes: () => (st.show ? plan.changes : []),
    state: () => ({ ...st }),
    refresh() {
      const next = closedInfo(ids);
      if (next) { info = next; paint(); } else { plan = { changes: [], names: [], key: '' }; node.hidden = true; }
    },
  };
}

// ---------------------------------------------------------------- 5.3f: kendi tarafinin listesinden cikacak birlikler

// ids commandId'ye baglaninca kendi tarafindaki bir girisin listesinden dusecek birlikler. changes: pencerede secilen "goster" planinin
// degisiklikleri ({ id, next }); acilan ust komutanlik birligi listede tutar
export function leavesOwnTree(ids, commandId, changes = []) {
  const lost = treeLosses(store.raw, ids, commandId);
  if (!lost.length || !changes.length) return lost;
  const next = new Map(changes.filter((c) => c && c.next).map((c) => [c.id, c.next]));
  const still = new Set(treeLosses({ ...store.raw, items: store.raw.items.map((it) => next.get(it.id) || it) }, ids, commandId));
  return lost.filter((id) => still.has(id));
}

export const leavesText = (n) => t('{n} birlik kendi tarafının komutanlık listesinden çıkacak', n === 1 ? "{n} unit will leave its own side's command list" : "{n} units will leave their own side's command list", { n });
