// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Anlasma ve karar penceresi (docs/SPEC-v44.md 2.1; yalniz Kriz
// Masasi, gerektiginde yuklenir): ne imzalaniyor (kart), kimler (yonga), ne zamana kadar, metin, kim gorur, "Ne değişecek?". Degisecekler
// sunucuyla ayni islevden (shared/pacts-plan.js). Duzenlemede yalniz metin, bitis gunu ve gorunurluk. endPact: sona erdirme onayi.
import { store } from './store.js';
import { op } from './api.js';
import { el, clear, modal, toast, guard, errorMessage } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { svgIcon } from './map.js';
import { t, pick, label, getLang, inLang } from '/shared/i18n.js';
import { joinBilingual } from '/shared/bulletin-text.js';
import { RELATIONS } from '/shared/units.js';
import { foldName, partyCountryIndex } from '/shared/party-country.js';
import { BULLETIN_TEXT_MAX, bulletinVisibility } from '/shared/bulletins.js';
import { editStamp } from '/shared/edit-stamp.js';
import { PACT_KINDS, PACT_TEXT_MAX, pactKind, sideOf } from '/shared/pacts.js';
import { pactEffects, pactEndEffects, pactProfiles } from '/shared/pacts-plan.js';
import { ownerName, ownerColor, closeGovDialog } from './gov-dialog.js';
import { loadPartyCountry, tieTargets } from './gov-ties.js';
import { cardsNow, cardName } from './panels/party-ui.js';
import { partyVisibilityPicker } from './panels/party-visibility.js';
import { fmtGameDate, gameDateOf } from './gamedate.js';
import { dayPicker, noDateText } from './agenda-panel.js';
import { pactIcon, pactName, pactWho, sideView, hiddenStates } from './pacts-panel.js';

const LINES = 6; // "Ne değişecek?" en cok bu kadar satir
const relName = (key) => label(RELATIONS.find((r) => r.key === key));
const step = (text, ...nodes) => el('section.cr-step', {}, el('h4.cr-step-title', {}, text), ...nodes);

// ---------------------------------------------------------------- ne degisecek

function effectLines(eff, end = false) {
  const side = (id) => sideView(id).name;
  const out = eff.relations.map((x) => t('{a} ile {b}: {x} → {y}', '{a} and {b}: {x} → {y}', { a: side(x.a), b: side(x.b), x: relName(x.from), y: relName(x.relation) }));
  for (const x of eff.ties) {
    const v = { a: ownerName(x.a), b: ownerName(x.b) };
    out.push(x.kind === 'trade' ? (end ? t('{a} ile {b}: ticaret bağı kalkar', '{a} and {b}: the trade tie is removed', v) : t('{a} ile {b}: ticaret artar', '{a} and {b}: trade grows', v))
      : end ? t('{a}, {b}: yaptırım kalkar', '{a}, {b}: the sanctions are lifted', v) : t('{a}, {b} ülkesine yaptırım uygular', '{a} imposes sanctions on {b}', v));
  }
  return out;
}
const lineNodes = (lines) => [...lines.slice(0, LINES), ...(lines.length > LINES ? [t('ve {n} değişiklik daha', 'and {n} more changes', { n: lines.length - LINES })] : [])].map((x) => el('p.pact-line', {}, x));
// Ac kapa yongasi: "Haritadaki ilişkiyi de değiştir"
function checkLine(field, text, on, set) {
  const b = markLocal(el('button.gov-chip.pact-switch', { type: 'button', role: 'switch', dataset: { field }, onclick: () => { on = !on; show(); set(on); } }, svgIcon('check'), text));
  const show = () => { b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); };
  show();
  return b;
}

export function endPact(p) {
  return loadPartyCountry().then(() => {
    const lines = effectLines(pactEndEffects(store.raw, p), true);
    let apply = true;
    const who = pactWho(p, 4);
    return modal({
      title: t('{k} sona ersin mi?', 'End the {k}?', { k: getLang() === 'en' ? pactName(p).toLowerCase() : pactName(p) }), extraClass: 'ag-modal', autoFocusInput: false,
      body: el('div.cr-form', {}, who ? el('p.pact-who', {}, who) : null,
        lines.length ? el('div.pact-lines', {}, ...lineNodes(lines)) : el('p.cr-note', {}, t('Haritadaki ilişki ve ticaret bağları değişmez; yalnız kayıt kapanır.', 'Relations and trade ties on the map do not change; only the record is closed.')),
        lines.length ? checkLine('pact.end.apply', t('Haritadaki ilişkiyi de değiştir', 'Change the relation on the map too'), true, (v) => { apply = v; }) : null),
      actions: [{ label: t('Vazgeç', 'Cancel'), value: null }, { label: t('Sona erdir', 'End'), kind: 'primary', onClick: async () => (await guard(op('pact:end', { id: p.id, ...(apply ? {} : { apply: false }) }), t('{k} sona erdi. Ctrl+Z geri alır.', '{k} ended. Ctrl+Z undoes it.', { k: pactName(p) }))) !== undefined }],
      onOpen: ({ box }) => { const b = box.querySelector('.btn.primary'); b.dataset.field = 'pact.end.ok'; markWrite(b); },
    });
  }).catch((e) => toast(errorMessage(e), 'error'));
}
export const deletePact = (p) => guard(op('pact:delete', { id: p.id }), t('Kayıt silindi. Ctrl+Z geri alır.', 'The record was deleted. Ctrl+Z undoes it.'));

// ---------------------------------------------------------------- pencere

// Secilebilecekler: yaptirim ve ticarette ulkeler once, otekilerde taraflar once. Ayni yeri iki kez yazmamak icin digeri yalniz karsiligi
// listede yoksa gelir (ulkesi olmayan taraf, tarafi olmayan ulke). Gozlemci girisi imzaci degildir
function choices(k, index) {
  const people = new Map((store.raw.profiles || []).map((p) => [p.id, p]));
  const parties = cardsNow().filter((c) => c.army || (people.get(c.profileId) || {}).role !== 'observer').map((c) => ({ id: c.id, name: cardName(c) || t('Adsız taraf', 'Untitled party'), color: c.color, owner: c.army ? index.of(c.id).owner : '' }));
  const countries = tieTargets(store.raw, '').map((c) => ({ ...c, color: ownerColor(c.id), owner: c.id }));
  if (k && k.tie) { const ids = new Set(countries.map((c) => c.id)); return [...countries, ...parties.filter((p) => !ids.has(p.owner))]; }
  const played = new Set(parties.map((p) => p.owner));
  return [...parties, ...countries.filter((c) => !played.has(c.id))];
}

// o: { edit: anlasma }. Yoksa yeni anlasma
export async function openPactDialog({ edit = null } = {}) {
  try { await loadPartyCountry(); } catch (e) { toast(errorMessage(e), 'error'); return null; }
  const vis0 = edit ? bulletinVisibility(edit.visibility) : null;
  const st = { kind: edit ? edit.kind : '', sides: edit ? edit.sides : [], targets: (edit && edit.targets) || [], end: (edit && edit.end) || '', apply: true,
    see: !vis0 ? 'auto' : vis0.mode, profiles: vis0 ? vis0.allowedProfiles : [], groups: vis0 ? vis0.allowedGroups : [] };
  let ok = null;
  let index = partyCountryIndex(store.raw);
  const draft = () => ({ kind: st.kind, sides: st.sides, ...(pactKind(st.kind).aim ? { targets: st.targets } : {}) });
  const related = () => (st.kind ? pactProfiles(store.raw, draft(), index) : []);
  const sameSee = (a, b) => JSON.stringify(bulletinVisibility(a)) === JSON.stringify(bulletinVisibility(b));
  const visibility = () => {
    if (st.see === 'auto') { const ids = related(); return ids.length ? { mode: 'custom', allowedProfiles: ids, allowedGroups: [] } : { mode: 'admin' }; }
    return st.see === 'custom' ? { mode: 'custom', allowedProfiles: st.profiles, allowedGroups: st.groups } : { mode: st.see };
  };

  const kinds = PACT_KINDS.map((k) => markLocal(el('button.cr-kind', { type: 'button', dataset: { field: `pact.kind.${k.key}`, v: k.key }, onclick: () => setKind(k.key) },
    pactIcon(k.key), el('span.cr-kind-name', {}, pick(k, 'label')), el('span.cr-kind-desc', {}, pick(k, 'desc')))));
  const about = el('p.cr-about', {});
  const find = el('input.input.cr-find', { type: 'search', dataset: { field: 'pact.find' }, placeholder: t('Taraf ya da ülke ara', 'Find a party or country'), 'aria-label': t('Taraf ya da ülke ara', 'Find a party or country'), oninput: () => filter() });
  const who = el('div.pact-who-host', {});
  const text = el('textarea.input.pact-textarea', { rows: 2, maxLength: PACT_TEXT_MAX, dataset: { field: 'pact.text' }, placeholder: t('Kısa metin (isteğe bağlı)', 'Short text (optional)'), 'aria-label': t('Metin', 'Text'), oninput: () => check() });
  text.value = (edit && edit.text) || '';
  const seeHost = el('div.pact-see', {});
  const plan = el('div.pact-lines', { role: 'status' });
  const today = gameDateOf();
  const day = today ? dayPicker({ field: 'pact.end', get: () => st.end, set: (v) => { st.end = v; }, none: t('Süresiz', 'No end date'), label: t('Ne zamana kadar?', 'Until when?') }) : el('p.cr-note', {}, noDateText());
  const body = el('div.cr-form', {},
    edit ? el('div.pact-head', {}, pactIcon(edit.kind), el('span', {}, el('b', {}, pactName(edit)), el('span.pact-who', {}, pactWho(edit, 6)))) : step(t('Ne kararlaştırıldı?', 'What was agreed?'), el('div.cr-kinds.pact-kinds', { role: 'group', 'aria-label': t('Tür', 'Kind') }, ...kinds), about),
    edit ? null : who,
    step(t('Ne zamana kadar?', 'Until when?'), day), text,
    step(t('Kim görür?', 'Who sees it?'), seeHost),
    edit ? null : step(t('Ne değişecek?', 'What will change?'), plan));

  function setKind(key) {
    const was = pactKind(st.kind);
    st.kind = key;
    const k = pactKind(key);
    // ulke ve taraf listeleri yer degistirince secim karsiligina cevrilir
    const list = choices(k, index);
    const same = (id) => { if (list.some((x) => x.id === id)) return id; const s = sideOf(store.raw, id); const owner = s && (s.owner || (s.faction && index.of(s.faction).owner)); const y = owner && list.find((x) => x.owner === owner); return y ? y.id : null; };
    const move = (ids) => [...new Set(ids.map(same).filter(Boolean))];
    const all = move(was && was.aim && !k.aim ? [...st.sides, ...st.targets] : st.sides);
    if (k.aim && !(was && was.aim)) { st.sides = all.slice(0, 1); st.targets = all.slice(1); } else { st.sides = all; st.targets = k.aim ? move(st.targets) : []; }
    paintWho();
    paint();
  }
  // Yongalar; yaptirimda iki sira. Secilen yonga oteki siradan duser
  function paintWho() {
    if (edit) return;
    const k = pactKind(st.kind);
    clear(who);
    who.hidden = !k;
    if (!k) return;
    const list = choices(k, index);
    const grid = (key, name) => el('div.cr-countries', { role: 'group', 'aria-label': name }, ...list.map((x) => {
      const on = st[key].includes(x.id);
      return markLocal(el(`button.gov-chip.cr-country${on ? '.on' : ''}`, {
        type: 'button', dataset: { field: `pact.${key}.${x.id}`, name: x.name }, 'aria-pressed': on ? 'true' : 'false', style: x.color ? { borderLeftColor: x.color } : undefined,
        onclick: () => {
          const other = key === 'sides' ? 'targets' : 'sides';
          st[key] = on ? st[key].filter((id) => id !== x.id) : [...st[key], x.id];
          st[other] = st[other].filter((id) => id !== x.id);
          const at = who.querySelector('.cr-countries') ? [...who.querySelectorAll('.cr-countries')].map((g) => g.scrollTop) : [];
          paintWho();
          paint();
          [...who.querySelectorAll('.cr-countries')].forEach((g, i) => { g.scrollTop = at[i] || 0; });
          const n = who.querySelector(`[data-field="pact.${key}.${x.id}"]`);
          if (n) n.focus({ preventScroll: true });
        },
      }, x.name));
    }));
    const title = (s) => el('h4.cr-step-title', {}, s);
    find.hidden = list.length <= 12;
    if (!list.length) who.append(el('p.cr-note.warn', {}, t('Önce Taraflar sekmesinden taraf ekleyin ya da bir ülkenin durumunu kurun.', 'First add a party in the Parties tab or set up the status of a country.')));
    else if (k.aim) who.append(el('div.cr-line', {}, title(t('Kim uyguluyor?', 'Who imposes it?')), find), grid('sides', t('Uygulayan', 'Imposing side')), title(t('Kime?', 'Against whom?')), grid('targets', t('Hedef', 'Target')));
    else who.append(el('div.cr-line', {}, title(k.min ? t('Kimler arasında?', 'Between whom?') : t('Kimi ilgilendiriyor? (isteğe bağlı)', 'Whom does it concern? (optional)')), find), grid('sides', t('Taraflar', 'Sides')));
    filter();
  }
  function filter() {
    const q = find.hidden ? '' : foldName(find.value);
    for (const c of who.querySelectorAll('.cr-country')) c.hidden = !!q && !c.classList.contains('on') && !foldName(c.dataset.name).includes(q);
  }
  function paintSee() {
    const n = related().length;
    const opts = [...(edit ? [] : [['auto', t('İlgili taraflar', 'The sides concerned')]]), ['public', t('Herkes', 'Everyone')], ['admin', t('Yalnız Kriz Masası', 'Crisis Staff only')], ['custom', t('Seçili taraflar…', 'Selected parties…')]];
    const chips = opts.map(([key, name]) => markLocal(el(`button.gov-chip${st.see === key ? '.on' : ''}`, { type: 'button', dataset: { field: `pact.see.${key}` }, 'aria-pressed': st.see === key ? 'true' : 'false',
      onclick: () => { if (key === 'custom' && st.see === 'auto') st.profiles = related(); st.see = key; paintSee(); const b = seeHost.querySelector(`[data-field="pact.see.${key}"]`); if (b) b.focus({ preventScroll: true }); } }, name)));
    clear(seeHost).append(el('div.pact-chips', { role: 'group', 'aria-label': t('Kim görür?', 'Who sees it?') }, ...chips));
    if (st.see === 'custom') seeHost.append(partyVisibilityPicker({ state: store.raw, profileIds: st.profiles, prefix: 'pact', onChange: (next) => { st.profiles = next; } }).node);
    const k = pactKind(st.kind);
    if (st.see === 'auto' && k && (st.sides.length || !k.min) && !n) seeHost.append(el('p.cr-note', {}, st.sides.length ? t('Seçilenlerin girişi yok: yalnız Kriz Masası görür.', 'The chosen sides have no sign-in: only the Crisis Staff sees it.') : t('Taraf seçilmedi: yalnız Kriz Masası görür.', 'No side is chosen: only the Crisis Staff sees it.')));
    else if (st.see !== 'admin') seeHost.append(el('p.cr-note', {}, t('Görenler bütün tarafların adını ve metni okur; değiştiremez.', 'Those who see it read the names of all sides and the text; they cannot change it.')));
    const shut = st.see === 'admin' ? [] : hiddenStates({ sides: st.sides, targets: st.targets });
    if (shut.length) seeHost.append(el('p.cr-note.warn', { dataset: { part: 'pact.hidden' } }, t('{l} herkese açık değil: kayıt onu görmeyen tarafa gitmez.', '{l} is not public: the record does not reach a party that cannot see it.', { l: shut.map((id) => sideView(id).name).join(', ') })));
  }
  function paint() {
    const k = pactKind(st.kind);
    for (const n of kinds) { const on = n.dataset.v === st.kind; n.classList.toggle('on', on); n.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    about.textContent = k ? pick(k, 'desc') : '';
    text.placeholder = k && !k.min && !st.sides.length ? t('Kararın metni', 'Text of the decision') : t('Kısa metin (isteğe bağlı)', 'Short text (optional)');
    paintSee();
    clear(plan);
    const ready = k && (k.aim ? st.sides.length && st.targets.length : st.sides.length >= Math.max(k.min, 1));
    if (!edit && !ready) plan.append(el('p.cr-note', {}, !k ? t('Türü seçince burada yazar.', 'Choose the kind to see it here.') : k.min ? (k.aim ? t('Uygulayanı ve hedefi seçin.', 'Choose who imposes it and the target.') : t('En az iki taraf seçin.', 'Choose at least two sides.')) : t('Haritada bir şey değişmez; karar kayda geçer.', 'Nothing changes on the map; the decision is recorded.')));
    else if (!edit) {
      const eff = pactEffects(store.raw, draft(), index);
      const lines = effectLines(eff);
      if (lines.length) {
        plan.append(checkLine('pact.apply', t('Haritadaki ilişkiyi de değiştir', 'Change the relation on the map too'), st.apply, (v) => { st.apply = v; plan.classList.toggle('off', !v); }), ...lineNodes(lines));
        if (eff.ties.length && st.see !== 'public') plan.append(el('p.cr-note', {}, t('Ticaret bağını, iki ülkeyi de gören taraflar ülke ekranında okur.', 'Parties that see both countries read the trade tie on the country screen.')));
      } else plan.append(el('p.cr-note', {}, k.rel || k.tie ? t('Haritadaki ilişki ve bağlar aynı kalır; yalnız kayda geçer.', 'Relations and ties on the map stay as they are; it is only recorded.') : t('Haritada bir şey değişmez; karar kayda geçer.', 'Nothing changes on the map; the decision is recorded.')));
      if (k.tie && eff.nowhere.length) plan.append(el('p.cr-note.warn', {}, t('Ülkesi olmadığı için ticarete etkisi yok: {l}', 'No effect on trade because it has no country: {l}', { l: eff.nowhere.map((id) => sideView(id).name).join(', ') })));
      plan.classList.toggle('off', !st.apply);
    }
    check();
  }
  function check() {
    const k = pactKind(st.kind);
    if (ok) ok.disabled = !k || (k.aim ? !st.sides.length || !st.targets.length : st.sides.length < k.min) || (!st.sides.length && !text.value.trim());
  }
  let saving = false;
  async function save() {
    if (edit) {
      // SPEC-v46 Y7: yalniz degisen alan gider
      const see = visibility();
      const p = { id: edit.id, ifStamp: editStamp(edit), ...(text.value !== (edit.text || '') ? { text: text.value } : {}),
        ...(sameSee(see, edit.visibility) ? {} : { visibility: see }), ...(st.end !== (edit.end || '') ? { end: st.end || null } : {}) };
      saving = true; // kendi yamasi oteki masanin degisikligi sanilmasin
      const r = await guard(op('pact:update', p), t('Anlaşma değişti. Ctrl+Z geri alır.', 'The agreement changed. Ctrl+Z undoes it.'));
      saving = false;
      if (r === undefined) follow(); // ret: pencere acik kalir
      return r !== undefined;
    }
    const { kind, ...sides } = draft();
    try {
      const r = await op('pact:sign', { type: kind, ...sides, text: text.value, visibility: visibility(), ...(st.end ? { end: st.end } : {}), ...(st.apply ? {} : { apply: false }) });
      const p = r.pact;
      toast(t('{k} yürürlükte. Ctrl+Z geri alır.', '{k} in force. Ctrl+Z undoes it.', { k: pactName(p) }), 'ok', 12000, { slot: 'pact', action: { label: t('Bülten yaz', 'Write a bulletin'), onClick: () => { closeGovDialog(); store.emit('bulletin:compose', newsText(p)); } } });
      return true;
    } catch (e) { toast(errorMessage(e), 'error', 7000); return false; }
  }

  // SPEC-v46 Y7 (AL-01): duzenlenen kayit oteki masada degisti: gorunurluk guncele doner (gizlenen kayit acik duran pencereden yeniden
  // acilmasin), dokunulmamis alanlar guncelini alir
  function follow() {
    const list = ((store.raw.session || {}).settings || {}).pacts;
    const now = edit && Array.isArray(list) ? list.find((p) => p.id === edit.id) : null;
    if (!now || editStamp(now) === editStamp(edit)) return;
    if (text.value === (edit.text || '')) text.value = now.text || '';
    if (st.end === (edit.end || '')) st.end = now.end || '';
    const see = bulletinVisibility(now.visibility);
    Object.assign(st, { see: see.mode, profiles: see.allowedProfiles, groups: see.allowedGroups });
    edit = now;
    toast(t('Düzenlediğiniz anlaşma öteki masada değişti; pencere güncel görünürlüğünü gösteriyor.', 'The agreement you are editing changed at the other desk; the window shows its current visibility.'), 'info', 7000);
    paint();
  }
  const off = store.on('change', (d) => { if (d && d.meta) return; if (!saving) follow(); index = partyCountryIndex(store.raw); const live = (id) => !!sideOf(store.raw, id); if (!edit) { st.sides = st.sides.filter(live); st.targets = st.targets.filter(live); paintWho(); } paint(); });
  return modal({
    title: edit ? t('Anlaşmayı düzenle', 'Edit the agreement') : t('Anlaşma ya da karar', 'Agreement or decision'), body, wide: !edit, extraClass: 'cr-modal', autoFocusInput: false,
    actions: [{ label: t('Vazgeç', 'Cancel'), value: null }, { label: edit ? t('Kaydet', 'Save') : t('Yürürlüğe koy', 'Put into force'), kind: 'primary', onClick: save }],
    onOpen: ({ box }) => {
      const [cancel, b] = box.querySelectorAll('.modal-foot button');
      cancel.dataset.field = 'pact.cancel';
      b.dataset.field = 'pact.ok';
      ok = markWrite(b);
      paintWho();
      paint();
    },
  }).finally(off);
}

// Bulten kutusuna konan kisa haber; masa duzenler, kimin gorecegini secer ve kendi gonderir. Oteki taslaklar gibi iki dilli (SPEC-v15 2):
// Turkce satir, Ingilizce satir. Masanin yazdigi metin cevrilmez, sonda bir kez durur
export function newsText(p) {
  store.view(); // gorunum onbellegi ekranin dilinde dolsun
  const say = (lang) => inLang(lang, () => {
    const head = { ceasefire: t('Ateşkes ilan edildi', 'A ceasefire has been declared'), peace: t('Barış imzalandı', 'Peace has been signed'), alliance: t('İttifak kuruldu', 'An alliance has been formed'),
      sanction: t('Yaptırım kararı alındı', 'Sanctions have been imposed'), trade: t('Ticaret anlaşması imzalandı', 'A trade agreement has been signed'), resolution: t('BM kararı kabul edildi', 'A UN resolution has been adopted') }[p.kind];
    const w = pactWho(p);
    return `${head}${w ? `: ${w}` : ''}.${p.end ? ` ${t('Bitiş: {d}.', 'Ends: {d}.', { d: fmtGameDate(p.end) })}` : ''}`;
  });
  const own = p.text ? `\n\n${p.text}` : '';
  return `${joinBilingual(say('tr'), say('en'), BULLETIN_TEXT_MAX - own.length)}${own}`;
}
