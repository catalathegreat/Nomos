// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Gelismeler sekmesinde "Anlaşmalar ve kararlar" (docs/SPEC-v44.md
// 2.1): suren anlasmalar kart olarak, sona erenler katli. Delege ve gozlemci yalniz okur (sunucunun suzdugu kopya, shared/pacts.js
// pactsForViewer) ve gorecek bir sey yoksa bolumu hic gormez. Kriz Masasinda imzala, duzenle ve bitir (pacts-dialog.js, gec yuklenir).
// foldSection: katlanan bolumun ortak iskeleti; yaklasan isler (agenda-panel.js) de kullanir.
import { store } from './store.js';
import { el, clear, toast, errorMessage } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { svgIcon } from './map.js';
import { t, pick } from '/shared/i18n.js';
import { pactKind, pactsOf, sideOf, stateSides } from '/shared/pacts.js';
import { matchesVisibility, canSeeEntity, effectiveVisibility } from '/shared/visibility.js';
import { bulletinVisibility } from '/shared/bulletins.js';
import { daysTo } from '/shared/agenda.js';
import { offMap } from '/shared/gov.js';
import { ownerName, ownerColor, isDesk } from './gov-names.js';
import { fmtGameDate, viewGameDate } from './gamedate.js';
import { viewerParties } from './party-count.js';

const FIRST = 4; // ilk bakista bu kadar suren anlasma

// ---------------------------------------------------------------- katlanan bolum

// o: { cls, key (secim hatirlanir), title, open() -> hazir durum, after: [secici] (ilk bulunanin altina konur) }
// Doner { draw(count, note, build), setOpen(on), host() }: draw(null) bolumu kaldirir; build(govde) yalniz acikken cagrilir
export function foldSection(o) {
  const store1 = `zorby.${o.key}Open`;
  let host = null;
  let last = null;
  const root = () => document.getElementById('panel-updates');
  const isOpen = () => {
    try { const v = localStorage.getItem(store1); if (v === '1' || v === '0') return v === '1'; } catch { /* okunamadi: hazir durum */ }
    return o.open();
  };
  const setOpen = (on) => { try { localStorage.setItem(store1, on ? '1' : '0'); } catch { /* bu sekmede gecerli degil */ } if (last) draw(...last); };
  const place = () => {
    const r = root();
    const head = r && (r.querySelector('.desk-asks') || r.querySelector('.upd-head')); // SPEC-v46 Y6: masanin onerileri basligin hemen altinda
    if (!head) return false;
    // Masada bu bolumler Dunya listesinin ustunde durur: on ulkede altina inmek iki ekran kaydirma istiyordu. Delegede Dunya'nin altinda
    const after = isDesk() ? o.after.filter((s) => s !== '.wld-section') : o.after;
    const at = after.map((s) => r.querySelector(s)).find(Boolean) || (r.dataset.bulletinFirst === '1' && r.querySelector('.upd-feed-section')) || head;
    if (!host) host = el(`section.hist-section.upd-section.upd-fold.${o.cls}`, { 'aria-labelledby': `${o.cls}-title` });
    if (host.previousElementSibling !== at) at.after(host);
    return true;
  };
  // Cizimde odak ayni dugmeye doner; dugme kalktiysa bolum basligina
  function draw(count, note, build) {
    last = [count, note, build];
    if (count === null) { if (host) host.remove(); return; }
    const a = document.activeElement;
    const f = host && a && host.contains(a) ? a.dataset.field || 'toggle' : '';
    if (!place()) return;
    const open = isOpen();
    const body = el('div.upd-fold-body', { id: `${o.cls}-body`, hidden: !open });
    clear(host).append(el('div.hist-head', {}, markLocal(el('button.hist-toggle.wld-toggle', {
      type: 'button', dataset: { field: `${o.key}.toggle` }, 'aria-expanded': open ? 'true' : 'false', 'aria-controls': `${o.cls}-body`, onclick: () => setOpen(!open),
    }, el('span.hist-caret', {}, svgIcon(open ? 'caretDown' : 'caretRight')),
    el('span.pane-title.zm-sec-label', { id: `${o.cls}-title` }, o.title, count ? el('span.hist-count', {}, String(count)) : null), note ? el('span.upd-fold-note', {}, note) : null))), body);
    if (open) build(body);
    if (f) { const n = host.querySelector(`[data-field="${f}"]`) || host.querySelector(`[data-field="${o.key}.toggle"]`); if (n) n.focus({ preventScroll: true }); }
  }
  return { draw, setOpen, host: () => host };
}

// ---------------------------------------------------------------- simge ve metin

const ICONS = Object.freeze({
  ceasefire: '<path d="M6 21V4M6 4.5c3-1.6 5.5 1.4 11.5-.2v8c-6 1.6-8.5-1.4-11.5.2"/>',
  peace: '<path d="M3.5 13.5c4.5 0 6-2.3 7.5-5.5 1-2.2 2.6-3.5 4.7-3.5a3 3 0 0 1 2.8 2l2 .7-1.9 1.1c.2 5.4-2.7 9.2-8.1 9.2-3 0-5.2-1.2-7-4z"/><path d="M10.5 17.5l-1.5 3M11 8c.2 2.7 1.6 4.3 4 5"/>',
  alliance: '<path d="M2.5 8l4-2 5 2 5-2 5 2v7l-3 1"/><path d="M11.5 8L8 11.2c.9 1.3 2.7 1.2 3.8 0l1.2-1 5.5 4.6c-.2 1.6-1.6 2-2.6 1.4.1 1.5-1.6 2.2-2.8 1.3-.3 1.2-1.9 1.5-2.8.6L5 14.5H2.5"/>',
  sanction: '<circle cx="12" cy="12" r="8.5"/><path d="M6 18L18 6"/>',
  trade: '<path d="M4 8.5h14l-3.5-3.5"/><path d="M20 15.5H6l3.5 3.5"/>',
  resolution: '<path d="M6 3h9l3 3v15H6z"/><path d="M9 9h6M9 12.5h6M9 16h3"/>',
});
export const pactIcon = (key) => el('span.ico.gov-ico.cr-ico', {
  'aria-hidden': 'true', html: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[key] || ''}</svg>`,
});
export const pactName = (p) => pick(pactKind(p.kind), 'label');

// Tarafin adi ve rengi: masada kimlik, oteki izleyicide { n, e } ya da ulke
export function sideView(side, state = isDesk() ? store.raw : store.view()) {
  const s = typeof side === 'string' ? sideOf(state, side) : { name: side.n, nameEn: side.e };
  if (s && s.owner) return { name: ownerName(s.owner), color: ownerColor(s.owner) };
  return s && s.name ? { name: t(s.name, s.nameEn || s.name), color: s.color || '' } : { name: t('Eski taraf', 'Former party'), color: '' };
}
const names = (list, max = 99) => { const all = (list || []).map((x) => sideView(x).name); return all.length > max ? `${all.slice(0, max).join(', ')} +${all.length - max}` : all.join(', '); };
// "Türkiye, Suriye" ya da yaptirimda "Türkiye → Suriye"
export const pactWho = (p, max) => (p.targets ? `${names(p.sides, max)} → ${names(p.targets, max)}` : names(p.sides, max));

export function daysText(n) {
  return n === 0 ? t('bugün', 'today') : n === 1 ? t('yarın', 'tomorrow') : n > 0 ? t('{n} gün sonra', 'in {n} days', { n }) : t('{n} gün geçti', n === -1 ? '{n} day ago' : '{n} days ago', { n: -n });
}
function whenText(p, today, desk) {
  const out = [];
  if (p.at) out.push(fmtGameDate(p.at));
  if (p.over) out.push(p.over === true || p.over === p.at ? t('sona erdi', 'ended') : t('{d} günü sona erdi', 'ended on {d}', { d: fmtGameDate(p.over) }));
  else if (p.end) out.push(t('bitiş {d}', 'ends {d}', { d: fmtGameDate(p.end) }) + (today && p.end > today ? ` (${daysText(daysTo(today, p.end))})` : ''));
  if (desk) out.push(seenText(p));
  return out.join(' · ');
}
const layerOf = (it) => (it ? (store.raw.layers || []).find((l) => l.id === it.layerId) || null : null);
// Herkesin gormedigi (ya da silinmis) devlet taraflar: onu gormeyene kayit hic gitmez (shared/pacts.js pactsForViewer)
export const hiddenStates = (p) => stateSides(store.raw, p).filter((id) => { const it = store.rawItem(id); return !it || effectiveVisibility(it, layerOf(it)).mode !== 'public'; });
// Masada: kimler goruyor
function seenText(p) {
  const v = bulletinVisibility(p.visibility);
  const states = stateSides(store.raw, p).map((id) => store.rawItem(id));
  if (v.mode === 'public' && !hiddenStates(p).length) return t('Herkes görür', 'Everyone sees it');
  const sees = (x) => matchesVisibility(v, x) && states.every((it) => canSeeEntity(x, it, layerOf(it)));
  const n = viewerParties((store.raw.profiles || []).filter((x) => x.role !== 'admin' && sees(x)), store.raw.factions).length;
  return n ? t('{n} taraf görür', n === 1 ? '{n} party sees it' : '{n} parties see it', { n }) : t('Yalnız Kriz Masası görür', 'Only the Crisis Staff sees it');
}

// ---------------------------------------------------------------- bolum

let PL = null; // shared/pacts-plan.js: yalniz masada, anlasma haritayla uyusuyor mu
const dialog = () => import('./pacts-dialog.js');
const openWith = (fn) => dialog().then(fn, (e) => toast(errorMessage(e), 'error'));
const busyDue = (p, today) => !p.over && !!p.end && !!today && p.end <= today;

function card(p, { desk, today, index }) {
  const due = busyDue(p, today);
  const off = desk && PL && !p.over && !p.free ? PL.pactEffects(store.raw, p, index) : null;
  const button = (field, text, onClick, cls = '') => markWrite(el(`button.btn.sm${cls}`, { type: 'button', dataset: { field: `pacts.${field}.${p.id}` }, 'aria-label': `${text}: ${pactName(p)}`, onclick: onClick }, text));
  return el(`div.cr-card.pact-card${due ? '.due' : ''}${p.over ? '.over' : ''}`, { role: 'listitem', dataset: { pact: p.id, kind: p.kind } }, pactIcon(p.kind),
    el('span.cr-card-text', {}, el('span.cr-card-name', {}, pactName(p), due ? el('span.pact-due', {}, t('Süresi doldu', 'Expired')) : null),
      p.sides.length || p.targets ? el('span.pact-who', {}, pactWho(p)) : null),
    p.text ? el('p.pact-text', {}, p.text) : null,
    el('p.pact-when', {}, whenText(p, today, desk)),
    off && (off.relations.length || off.ties.length) ? el('p.cr-note.warn', {}, t('Haritadaki ilişki ya da ticaret bağı artık bu anlaşmaya uymuyor.', 'The relation or trade tie on the map no longer matches this agreement.')) : null,
    desk ? el('div.pact-btns', {}, ...(p.over
      ? [button('delete', t('Kaydı sil', 'Delete the record'), () => openWith((m) => m.deletePact(p)), '.ghost')]
      : [button('edit', due ? t('Uzat', 'Extend') : t('Düzenle', 'Edit'), () => openWith((m) => m.openPactDialog({ edit: p }))),
        button('end', t('Sona erdir', 'End'), () => openWith((m) => m.endPact(p)), due ? '.primary' : '')])) : null);
}

const fold = foldSection({ cls: 'pact-section', key: 'pacts', title: t('Anlaşmalar ve kararlar', 'Agreements and decisions'), open: () => !isDesk(), after: ['.wld-section'] });
let showAll = false;
let showOver = false;
let sig = '';

function paint(force = false) {
  const desk = isDesk();
  const state = desk ? store.raw : store.view();
  const list = pactsOf(state);
  const today = viewGameDate();
  const now = JSON.stringify([desk, list, today, showAll, showOver, desk ? [state.relations, (state.session.settings || {}).ties, (state.factions || []).map((f) => [f.id, f.name, f.country, f.parties]), (state.profiles || []).map((p) => [p.id, p.groupIds]), list.map(seenText)] : 0,
    list.length ? [(state.items || []).filter((x) => x.kind === 'state').map((x) => [x.id, x.title, x.titleEn]), state.countries ? Object.values(state.countries).map((c) => [c.code, c.name, c.nameEn]) : 0] : 0]);
  if (!force && now === sig && (!list.length && !desk ? true : fold.host() && fold.host().isConnected)) return;
  sig = now;
  if (!desk && !list.length) { fold.draw(null); return; }
  const live = list.filter((p) => !p.over).sort((a, b) => ((a.end || '9') < (b.end || '9') ? -1 : (a.end || '9') > (b.end || '9') ? 1 : 0));
  const over = list.filter((p) => p.over).reverse();
  const due = live.filter((p) => busyDue(p, today)).length;
  fold.draw(live.length, due ? t('{n} süresi doldu', '{n} expired', { n: due }) : '', (body) => {
    const o = { desk, today, index: desk && PL && live.length ? PL.partyIndex(store.raw) : null };
    if (desk) {
      body.append(markWrite(el('button.btn.sm.cr-start', { type: 'button', dataset: { field: 'pacts.new' }, onclick: () => openWith((m) => m.openPactDialog()) }, svgIcon('plus'), t('Anlaşma ya da karar yaz', 'Record an agreement'))));
      if (!PL && live.some((p) => !p.free)) import('/shared/pacts-plan.js').then((m) => { PL = m; paint(true); }, () => {});
    }
    const shown = showAll ? live : live.slice(0, FIRST);
    if (shown.length) body.append(el('div.pact-list', { role: 'list' }, ...shown.map((p) => card(p, o))));
    const more = (field, text, on, flip) => body.append(markLocal(el('button.btn.sm.ghost', { type: 'button', dataset: { field: `pacts.${field}` }, 'aria-expanded': on ? 'true' : 'false', onclick: () => { flip(); paint(); } }, text)));
    if (live.length > FIRST) more('more', showAll ? t('Daha az göster', 'Show fewer') : t('Tümünü göster ({n})', 'Show all ({n})', { n: live.length }), showAll, () => { showAll = !showAll; });
    if (over.length) {
      more('over', t('Sona erenler ({n})', 'Ended ({n})', { n: over.length }), showOver, () => { showOver = !showOver; });
      if (showOver) body.append(el('div.pact-list', { role: 'list' }, ...over.map((p) => card(p, o))));
    }
  });
}

// "Ateşkes: Kuzey, Güney", "Yaptırım sona erdi: ABD → İran" (bildirim ve Gelismeler listesindeki satir)
export function pactLine(p) {
  const who = p.sides.length ? pactWho(p, 3) : p.text;
  return p.over ? t('{k} sona erdi: {w}', '{k} ended: {w}', { k: pactName(p), w: who }) : `${pactName(p)}: ${who}`;
}
// Delege ve gozlemci: yeni ya da biten anlasmanin cumleleri. was: kimlik -> { over } (null: ilk goruntu, haber yok). told: ulkeler arasi
// bagin turu (yaptirim, ticaret) ve yeni gorunen anlasma -> bu izleyiciye eco-notify.js mi soyluyor ya da soyledi (tieTeller). Silinen kayit (geri al) soylenmez
export function pactNews(was, list, told = () => false) {
  if (!was) return [];
  return list.filter((p) => (was.has(p.id) ? !was.get(p.id) && p.over : !p.over) && !told(pactKind(p.kind).tie, was.has(p.id) ? null : p)).map(pactLine);
}
// eco-notify.js kendi ulkesinin bagi degisen delegeye "ABD, İran ülkesine yaptırım uyguluyor" der (econSnapshot ile ayni kart secimi). Ona
// anlasma bildirimi ikinci kez gitmez; bagi degistirmeyen imzada ve tarafi olmayan izleyicide (v49 Z-4) haber buradandir.
// Once dar acilan anlasmayi da boyledir: bag herkese gider, kayit sonradan gorununce bagi coktan okumus tarafa ikinci kez soylenmez.
// before, now: { ties, own, names } (names: izleyicinin adi; taraf olarak yazilan imzacinin kimligi gelmez, yalniz adi)
export function tieTeller(before, now) {
  const key = (x) => `${x.kind}:${x.a}:${x.b}`;
  const touched = new Set();
  for (const [a, b] of [[before.ties, now.ties], [now.ties, before.ties]]) {
    const have = new Set(b.map(key));
    for (const x of a) if (!have.has(key(x)) && (now.own.has(x.a) || now.own.has(x.b))) touched.add(x.kind);
  }
  const isMe = (s) => typeof s === 'object' && now.names.has(s.n);
  const mine = (list, id) => now.own.has(id) && list.some((s) => s === id || isMe(s));
  const other = (list, id) => list.some((s) => s === id || (typeof s === 'object' && !isMe(s)));
  const heard = (p) => before.ties.some((x) => {
    if (x.kind !== pactKind(p.kind).tie) return false;
    const to = p.targets || p.sides;
    return [[x.a, x.b, p.sides, to], [x.b, x.a, to, p.sides]].some(([me, they, from, at]) => mine(from, me) && other(at, they));
  });
  return (kind, p) => touched.has(kind) || (!!p && heard(p));
}
export const tiesSeen = (view) => ({
  ties: ((view.session && view.session.settings) || {}).ties || [],
  own: new Set(Object.entries(view.govs || {}).filter(([id, c]) => c && Number.isFinite(c.updatedAt) && !offMap(view, id)).map(([id]) => id)),
  names: new Set([(view.me || {}).displayName].filter(Boolean)),
});
let known = null;
let tied = null;
function tell(full) {
  const quiet = isDesk() || store.isOtherEye() || store.isPreviewing();
  const view = quiet ? null : store.view();
  const list = quiet ? [] : pactsOf(view);
  const now = quiet ? null : tiesSeen(view);
  const lines = full || quiet || !tied ? [] : pactNews(known, list, tieTeller(tied, now));
  tied = now;
  known = quiet ? null : new Map(list.map((p) => [p.id, !!p.over]));
  if (lines.length) toast(lines.join('. '), 'info', undefined, { slot: 'pact', action: { label: t('Göster', 'Show'), onClick: openPacts } });
}

// Baska yerden (bildirim, yaklasan isler) bolumu acar
export function openPacts() {
  store.emit('openLeftTab', 'updates');
  fold.setOpen(true);
  const h = fold.host();
  if (h) setTimeout(() => h.scrollIntoView({ block: 'nearest' }), 60);
}

let bound = false;
export function initPactsPanel(c) {
  if (!c || !c.store || bound) return;
  bound = true;
  const later = () => setTimeout(() => paint(true), 0); // panels/updates.js paneli bastan kurduktan sonra
  store.on('change', (d) => { if (d && d.meta) return; paint(); tell(!!(d && (d.full || d.preview))); });
  for (const e of ['viewAs', 'preview']) store.on(e, () => { later(); tell(true); });
  store.on('leftTab', (key) => { if (key === 'updates') paint(); });
  store.on('countriesLoaded', () => paint(true));
  paint(true);
  tell(true);
}
export const init = initPactsPanel;
