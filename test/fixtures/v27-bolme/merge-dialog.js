// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). "Birlikleri birlestir" penceresi (docs/SPEC-v25.md 4, 7.6).
// Toplamlar ve gorunurluk etkisi sunucuyla ayni islevlerden gelir (shared/units-merge.js); istek secimi, damgalari (expect) ve acilan
// gorunurlugun ozetini (expose) tasir, sayilari tasimaz. Sayilar oyun puanidir.
import { store } from './store.js';
import { op } from './api.js';
import { el, errorMessage, modal, toast } from './ui.js';
import { itemTitle } from './render.js';
import { localeCompare } from './map.js';
import { markWrite } from './offline.js';
import { fmtNum, forceStats, unitTypeName } from './battle.js';
import { modLabel } from './modkey.js';
import { label, pick, t } from '/shared/i18n.js';
import { STATUSES, VETERANCY_LEVELS } from '/shared/schema.js';
import { COMMAND_LEVELS, closedToOwnSide, isCommand, revealPlan } from '/shared/command.js';
import { seedSiblings, unitStamp } from '/shared/units-split.js';
import { mergeExposure, mergePlan, mergedState } from '/shared/units-merge.js';

// ---------------------------------------------------------------- saf yardimcilar

const totalOf = (it) => (Array.isArray(it && it.forces) ? it.forces : []).reduce((n, x) => n + Math.max(0, Number(x && x.count) || 0), 0);

// Kalacak ikon onerisi: secimdeki komutanlik (birden coksa birimi cok olan), yoksa en buyuk birlik
export function suggestInto(items, want = null) {
  if (want && items.some((it) => it.id === want)) return want;
  const pool = items.some(isCommand) ? items.filter(isCommand) : items;
  const best = pool.reduce((b, it) => (b === null || totalOf(it) > totalOf(b) ? it : b), null);
  return best ? best.id : null;
}

export function profileNames(state, ids) {
  const byId = new Map((state.profiles || []).map((p) => [p.id, p]));
  return [...new Set(ids || [])].map((id) => byId.get(id)).filter(Boolean).map((p) => pick(p, 'displayName') || p.username || '').sort(localeCompare);
}

// 4.6, 4.3 uyarilari. plan: mergePlan sonucu (sayilar sunucuyla ayni: plan.notes)
export function mergeWarnings(state, ids, plan) {
  const n = plan.notes || {};
  const byId = new Map((state.items || []).map((it) => [it.id, it]));
  const out = [];
  if (n.bulletins) out.push(t('{n} bülten yutulan ikonlara bağlı; bağ taşınmaz.', n.bulletins === 1 ? '{n} bulletin is tied to an absorbed icon; the link is not moved.' : '{n} bulletins are tied to absorbed icons; the links are not moved.', { n: n.bulletins }));
  if (n.prepared) out.push(t('{n} hazır güncelleme yutulan ikonlara bağlı; bağ taşınmaz.', n.prepared === 1 ? '{n} prepared update is tied to an absorbed icon; the link is not moved.' : '{n} prepared updates are tied to absorbed icons; the links are not moved.', { n: n.prepared }));
  if (n.lastSeen) out.push(t('{n} son bilinen konum işareti yutulan ikonlardan kalma; olduğu gibi durur.', n.lastSeen === 1 ? '{n} last known position mark comes from an absorbed icon and stays as it is.' : '{n} last known position marks come from absorbed icons and stay as they are.', { n: n.lastSeen }));
  if (n.linked) out.push(t('{n} varlık yutulan ikonlarla birlikte yayınlanıyor; bu bağ kalkar.', n.linked === 1 ? '{n} entity is published together with an absorbed icon; that link is dropped.' : '{n} entities are published together with absorbed icons; those links are dropped.', { n: n.linked }));
  if (n.reports) out.push(t('{n} uygulanmamış rapor bu birlikleri içeriyor, artık uygulanamaz.', n.reports === 1 ? '{n} unapplied report includes these units and can no longer be applied.' : '{n} unapplied reports include these units and can no longer be applied.', { n: n.reports }));
  const texts = (n.described || []).map((id) => byId.get(id)).filter(Boolean);
  if (texts.length) out.push(t('Açıklaması ya da görseli silinecek birlikler: {names}. Açıklamalar birleştirilmez.', 'Units whose description or image will be deleted: {names}. Descriptions are not merged.', { names: texts.map((it) => itemTitle(it)).sort(localeCompare).join(', ') }));
  if (plan.freed) out.push(t('Yutulan komutanlıklara bağlı {n} öğe kalan ikona bağlanır.', plan.freed === 1 ? '{n} item attached to absorbed commands moves to the icon that stays.' : '{n} items attached to absorbed commands move to the icon that stays.', { n: plan.freed }));
  if (seedSiblings(state.items || [], ids).length) {
    out.push(t('Bu birliklerin istihbarat tahmini başka birliklerle ortak: kesin sayıyı gören taraf kardeşlerinin sayısını da hesaplayabilir.',
      'These units share their intelligence estimate with other units: a party that sees the exact number can work out the siblings too.'));
  }
  return out;
}

const fortText = (fort) => (fort === 'network' ? t('Savunma ağı', 'Defense network') : fort === 'trench' ? t('Siper', 'Trench') : t('yok', 'none'));

// 7.6 sonuc durumu satirlari: [ad, deger]
export function resultRows(item) {
  const ammo = item.ammo === undefined || item.ammo === null ? 100 : item.ammo;
  const rows = [
    [t('Cephane', 'Ammunition'), t('%{n}', '{n}%', { n: fmtNum(ammo) })],
    [t('Deneyim', 'Experience'), label(VETERANCY_LEVELS.find((x) => x.key === (Number(item.veterancy) || 0))) || String(item.veterancy || 0)],
    [t('Tahkimat', 'Fortification'), fortText(item.fort)],
    [t('Durum', 'Status'), label(STATUSES.find((s) => s.key === (item.status || 'active'))) || ''],
  ];
  if (item.cutOff) rows.push([t('İkmal', 'Supply'), t('hattı kesik', 'line cut')]);
  if (item.shaken) rows.push([t('Moral', 'Morale'), t('sarsılmış', 'shaken')]);
  if (isCommand(item)) rows.push([t('Komutanlık', 'Command'), item.command.levelText || label(COMMAND_LEVELS.find((x) => x.key === item.command.level)) || '']);
  return rows;
}

// Pencerenin hali -> unit:merge govdesi (expect haric)
export function mergeRequest(st, exposure) {
  const body = { ids: [...st.ids], into: st.into, visibility: st.visibility };
  const into = store.rawItem(st.into);
  if (into && st.title.trim() && st.title.trim() !== itemTitle(into)) body.title = st.title.trim();
  if (st.unhide) body.forcesHidden = false;
  if (st.dissolve && st.canDissolve) body.dissolve = true;
  if (exposure && (exposure.gains.length || exposure.hiddenPower.length)) body.expose = exposure.key;
  return body;
}

// ---------------------------------------------------------------- pencere

let seq = 0;
let opened = false;

// into: kalacak ikon (verilmezse secimdeki komutanlik, yoksa en buyuk); dissolve: komutanlik kalksin. Doner: Promise<bool>
export async function openMergeDialog(ids, { into = null, dissolve = false } = {}) {
  if (opened || !store.isAdmin() || store.isViewingAs()) return false;
  const list = [...new Set(Array.isArray(ids) ? ids : [])].map((id) => store.rawItem(id)).filter((it) => it && it.type === 'marker');
  if (list.length < 2) {
    toast(t('Birleştirmek için en az iki birlik seçin', 'Select at least two units to merge'), 'warn');
    return false;
  }
  opened = true;
  try { return await runDialog(list, into, dissolve); } finally { opened = false; }
}

async function runDialog(list, into, dissolve) {
  const uid = `merge${++seq}`;
  const st = { ids: list.map((it) => it.id), into: suggestInto(list, into), title: '', titleTouched: false, visibility: 'keep', unhide: false, dissolve, canDissolve: false, agreed: '', reveal: { on: true, strength: true, cabinets: false } };
  st.title = itemTitle(store.rawItem(st.into));
  let serverError = '';
  let plan = null;
  let exposure = null;
  let open = null; // kendi tarafina goster plani (varsa)
  let blocked = '';
  let box = null;
  const layerOf = (it) => store.rawLayer(it.layerId);
  const stamps = () => st.ids.map((id) => store.rawItem(id)).filter(Boolean).map((it) => ({ id: it.id, key: unitStamp(it, layerOf(it)) }));
  let stampSig = JSON.stringify(stamps());

  const note = el('p.zm-split-note', { role: 'status', hidden: true });
  const unitsHost = el('fieldset.zm-merge-units');
  const title = el('input.input', { type: 'text', maxlength: '200', value: st.title, dataset: { merge: 'title' } });
  title.addEventListener('input', () => { st.title = title.value; st.titleTouched = true; paint(); });
  const totals = el('p.zm-split-total');
  const rowsHost = el('ul.zm-merge-rows');
  const stateHost = el('dl.zm-merge-state');
  const visHost = el('fieldset.zm-merge-vis');
  const extraHost = el('div.zm-merge-extra');
  const warnHost = el('ul.zm-split-warn');
  const error = el('p.zm-split-error', { role: 'alert', hidden: true });
  const body = el('div.zm-merge', {}, note, unitsHost, el('label.field', {}, el('span', {}, t('Ad', 'Name')), title), totals, rowsHost, stateHost, visHost, extraHost, warnHost, error);
  const say = (text) => { note.textContent = text; note.hidden = !text; };
  const okButton = () => (box ? box.querySelector('.modal-foot .btn.primary') : null);

  function check(text, checked, onChange, key) {
    const input = el('input', { type: 'checkbox', dataset: { merge: key } });
    input.checked = checked;
    input.addEventListener('change', () => onChange(input.checked));
    return el('label.check', {}, input, el('span', {}, text));
  }
  function radio(name, value, cur, nodes, onPick) {
    const input = el('input', { type: 'radio', name: `${uid}-${name}`, value, dataset: { [name]: value } });
    input.checked = cur === value;
    input.addEventListener('change', () => { if (input.checked) onPick(value); });
    return el('label.check', {}, input, el('span', {}, ...[nodes].flat()));
  }

  function paintUnits() {
    const items = st.ids.map((id) => store.rawItem(id)).filter(Boolean);
    unitsHost.replaceChildren(el('legend', {}, t('Kalacak ikon ({n} birlik birleşiyor)', 'The icon that stays ({n} units merge)', { n: items.length })),
      el('div.zm-merge-list', {}, ...items.map((it) => radio('into', it.id, st.into, [
        el('span.zm-merge-name', {}, itemTitle(it)),
        el('span.muted', {}, [t('{n} birim', '{n} troops', { n: fmtNum(totalOf(it)) }), isCommand(it) ? t('komutanlık', 'command') : ''].filter(Boolean).join(' · ')),
      ], (id) => {
        st.into = id;
        st.agreed = '';
        serverError = '';
        if (!st.titleTouched) { st.title = itemTitle(store.rawItem(id)); title.value = st.title; }
        paint();
      }))));
  }

  // Hesap: plan, gorunurluk etkisi, kendi tarafina goster
  function compute() {
    const locked = st.ids.map((id) => store.rawItem(id)).filter((it) => it && layerOf(it) && layerOf(it).locked);
    if (locked.length) {
      blocked = t('"{ad}" kilitli katmanda; önce katmanın kilidini açın', '"{ad}" is on a locked layer; unlock the layer first', { ad: itemTitle(locked[0]) });
      plan = null;
      return;
    }
    const opts = { title: st.title.trim(), dissolve: st.dissolve, ...(st.unhide ? { forcesHidden: false } : {}) };
    plan = mergePlan(store.raw, st.ids, st.into, { ...opts, visibility: st.visibility });
    blocked = plan.error ? t(plan.error.tr, plan.error.en) : '';
    if (plan.error) { plan = null; return; }
    exposure = mergeExposure(store.raw, st.ids, st.into, st.visibility, opts);
    const after = mergedState(store.raw, plan);
    const closed = exposure.ownSideLoses.length ? closedToOwnSide(after, [st.into]) : { hidden: [], approx: [], strength: [] };
    open = closed.hidden.length + closed.approx.length + closed.strength.length
      ? { closed, plan: revealPlan(after, [st.into], { strength: st.reveal.strength, cabinets: st.reveal.cabinets }) } : null;
    const probe = mergePlan(store.raw, st.ids, st.into, { ...opts, dissolve: true, visibility: st.visibility });
    st.canDissolve = !!probe.item && !isCommand(probe.item) && st.ids.some((id) => isCommand(store.rawItem(id)));
  }

  function namesLine(text, rows) {
    const names = profileNames(store.raw, rows);
    return names.length ? el('p.zm-merge-who', {}, t('{text}: {names}', '{text}: {names}', { text, names: names.join(', ') })) : null;
  }

  function paintVis() {
    if (!plan) { visHost.hidden = true; return; }
    const pickVis = (v) => { st.visibility = v; st.agreed = ''; serverError = ''; paint(); refocus(`[data-vis="${v}"]`); };
    const needs = exposure.gains.length > 0 || exposure.hiddenPower.length > 0;
    const key = exposure.key;
    const gainers = profileNames(store.raw, exposure.gains);
    const seen = st.visibility === 'common' && plan.item.visibility && plan.item.visibility.mode === 'custom' && !(plan.item.visibility.allowedProfiles || []).length && !(plan.item.visibility.allowedGroups || []).length;
    visHost.hidden = false;
    visHost.replaceChildren(el('legend', {}, t('Kim görecek', 'Who will see it')),
      radio('vis', 'keep', st.visibility, t('Kalan ikonunki gibi kalsın', 'Keep the visibility of the icon that stays'), pickVis),
      radio('vis', 'common', st.visibility, t('Ortak görünürlük: hepsini zaten görenler', 'Common visibility: those who already see all of them'), pickVis),
      ...[
        namesLine(t('Yeni görecek ya da daha kesin görecek', 'Will see it, or see it more exactly'), exposure.gains),
        namesLine(t('Artık göremeyecek ya da daha az görecek', 'Will no longer see it, or see less'), exposure.losses),
        exposure.isPublic ? el('p.zm-merge-who', {}, t('Birleşik birliği herkes görecek.', 'Everyone will see the merged unit.')) : null,
        seen && !(open && st.reveal.on) ? el('p.zm-merge-who', {}, t('Birleşik birliği hiçbir giriş görmeyecek', 'No sign-in will see the merged unit')) : null,
        exposure.losses.length ? el('p.muted', {}, t('Yalnız istihbaratla gören giriş kaybederse son bilinen konum işareti bırakılmaz.', 'If a sign-in that sees it only by intelligence loses it, no last known position mark is left.')) : null,
        needs ? check(gainers.length
          ? t('Gizli birliğin gücünün {n} girişe açılmasını onaylıyorum', gainers.length === 1 ? 'I confirm revealing a hidden unit\'s strength to {n} sign-in' : 'I confirm revealing a hidden unit\'s strength to {n} sign-ins', { n: gainers.length })
          : t('Gizli birliğin gücünün açılmasını onaylıyorum', 'I confirm revealing a hidden unit\'s strength'), st.agreed === key, (on) => { st.agreed = on ? key : ''; serverError = ''; paint(); refocus('[data-merge="expose"]'); }, 'expose') : null,
        ...revealNodes(),
      ].filter(Boolean));
  }

  // 4.3, 5.3: kendi tarafi kaybediyorsa "Kendi tarafina goster" (varsayilan acik)
  function revealNodes() {
    if (!open) return [];
    const r = st.reveal;
    const set = (patch, key) => { Object.assign(r, patch); serverError = ''; paint(); refocus(`[data-merge="${key}"]`); };
    const names = open.plan.names.map((x) => pick({ displayName: x.name, displayNameEn: x.nameEn }, 'displayName') || x.name);
    const faction = (store.raw.factions || []).find((f) => f.id === plan.item.factionId);
    const own = faction && faction.parties ? faction.parties : {};
    const both = (own.profiles || []).length > 0 && (own.groups || []).length > 0;
    return [
      check(t('Kendi tarafına göster', 'Show to their own side'), r.on, (on) => set({ on }, 'reveal'), 'reveal'),
      r.on && (plan.item.forcesHidden || open.closed.strength.length) ? check(t('Güç sayılarını da', 'Strength numbers too'), r.strength, (on) => set({ strength: on }, 'strength'), 'strength') : null,
      r.on && both ? check(t('Kabineleri de ekle (kabineye sonradan giren de görür)', 'Add cabinets too (later members also see it)'), r.cabinets, (on) => set({ cabinets: on }, 'cabinets'), 'cabinets') : null,
      r.on && names.length ? el('p.muted', {}, t('Görecek: {names}', 'Will see: {names}', { names: names.sort(localeCompare).join(', ') })) : null,
    ].filter(Boolean);
  }

  function refocus(sel) {
    const n = body.querySelector(sel);
    if (n) n.focus();
  }

  function paint() {
    compute();
    paintUnits();
    const ok = !!plan;
    for (const n of [totals, rowsHost, stateHost, extraHost, warnHost]) n.hidden = !ok;
    paintVis();
    if (ok) {
      const tm = new Map((store.raw.unitTypes || []).map((u) => [u.id, u]));
      const rows = (plan.item.forces || []).filter((x) => x.count > 0);
      totals.textContent = t('Toplam {n} birim, değer {v}', 'Total {n} troops, value {v}', { n: fmtNum(totalOf(plan.item)), v: fmtNum(forceStats(plan.item).value) });
      rowsHost.replaceChildren(...rows.map((x) => el('li', {}, `${unitTypeName(tm.get(x.typeId))}: ${fmtNum(x.count)}`)));
      stateHost.replaceChildren(...resultRows(plan.item).flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
      const hiddenAny = st.ids.some((id) => (store.rawItem(id) || {}).forcesHidden === true);
      extraHost.replaceChildren(...[
        hiddenAny ? check(t('Birlik listesi delegelerden gizli kalsın', 'Keep the unit list hidden from delegates'), !st.unhide, (on) => { st.unhide = !on; st.agreed = ''; paint(); refocus('[data-merge="hidden"]'); }, 'hidden') : null,
        st.ids.some((id) => isCommand(store.rawItem(id))) ? check(st.canDissolve ? t('Komutanlık kalksın', 'Remove the command')
          : t('Komutanlık kalksın (bağlı başka öğe olduğu için kalamaz)', 'Remove the command (not possible: other items are attached)'), st.dissolve && st.canDissolve, (on) => { st.dissolve = on; paint(); refocus('[data-merge="dissolve"]'); }, 'dissolve') : null,
      ].filter(Boolean));
      const dis = extraHost.querySelector('[data-merge="dissolve"]');
      if (dis) dis.disabled = !st.canDissolve;
      const warns = mergeWarnings(store.raw, st.ids, plan);
      warnHost.hidden = !warns.length;
      warnHost.replaceChildren(...warns.map((w) => el('li', {}, w)));
    }
    const err = serverError || blocked;
    error.textContent = err;
    error.hidden = !err;
    const needs = ok && (exposure.gains.length > 0 || exposure.hiddenPower.length > 0);
    const b = okButton();
    if (b) b.disabled = !ok || (needs && st.agreed !== exposure.key);
  }

  function refresh() {
    const left = st.ids.filter((id) => store.rawItem(id));
    const sig = JSON.stringify(stamps());
    if (left.length === st.ids.length && sig === stampSig) { paintUnits(); return; }
    stampSig = sig;
    st.ids = left;
    st.agreed = '';
    if (!left.includes(st.into)) st.into = suggestInto(left.map((id) => store.rawItem(id)));
    if (!st.titleTouched && st.into) { st.title = itemTitle(store.rawItem(st.into)); title.value = st.title; }
    serverError = '';
    paint();
    say(t('Birlikler bu arada değişti; önizleme yenilendi.', 'The units changed in the meantime; the preview was refreshed.'));
  }

  async function submit(ctx) {
    if (!plan) return false;
    const payload = { ...mergeRequest(st, exposure), expect: JSON.parse(stampSig) };
    if (open && st.reveal.on && open.plan.changes.length) {
      payload.reveal = { key: open.plan.key, ...(st.reveal.strength ? { strength: true } : {}), ...(st.reveal.cabinets ? { cabinets: true } : {}) };
    }
    const n = st.ids.length;
    let r;
    try {
      r = await op('unit:merge', payload);
    } catch (e) {
      serverError = errorMessage(e);
      paint();
      return false;
    }
    store.select({ kind: 'item', id: (r && r.id) || st.into });
    const text = t('{n} birlik birleşti. {mod}Z geri alır.', '{n} units merged. {mod}Z undoes it.', { n, mod: modLabel() });
    toast(text, 'ok');
    store.emit('multi:announce', text);
    ctx.close(true);
    return true;
  }

  paint();
  const off = store.on('change', (d) => { if (!d || !d.meta) refresh(); });
  try {
    const v = await modal({
      title: t('Birlikleri birleştir', 'Merge units'),
      body, wide: true, extraClass: 'zm-merge-modal', outsideCloses: false,
      actions: [{ label: t('Vazgeç', 'Cancel'), value: false }, { label: t('Birleştir', 'Merge'), kind: 'primary', onClick: submit, value: true }],
      onOpen: (ctx) => {
        box = ctx.box;
        ctx.afterWork = paint;
        const b = okButton();
        if (b) markWrite(b);
        paint();
      },
    });
    return v === true;
  } finally {
    off();
  }
}
