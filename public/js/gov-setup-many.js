// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). "Ülkeleri kur" penceresi (docs/SPEC-v42.md 2.1): komitenin ulkeleri
// tek pencerede, tek islemle (gov:setup) kurulur. Adaylar haritadan kendiliginden gelir: adi bir ulkeyle ayni olan taraf, birlik ya da tesis olan
// ulke, il ya da sinir degisikligi, devlet ogesi; aramayla her ulke eklenir. Her ulke bir karo; tip, buyukluk ve oynayan taraf dokununca
// degisir. SPEC-v43 2.1: resmi verisi olan ulke "Gerçek veri" secili gelir (nufusu ve GSYIH'si karoda yazar), otekilerde hazir secim aynidir:
// gercek ulkeye gore tip ya da buyukluk onerilmez. Hazir ulkeler ayni pencereden gercek verilere gecer. Yalniz Kriz Masasi.
import { store } from './store.js';
import { op } from './api.js';
import { el, modal, toast, errorMessage } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { popupMenu } from './map.js';
import { showCountries } from './homeview.js';
import { t } from '/shared/i18n.js';
import { START_PROFILES, SETUP_SIZES } from '/shared/gov-setup.js';
import { isGovKey, isStateKey, offMap } from '/shared/gov.js';
import { provinceCountry, isProvinceCode } from '/shared/admin1.js';
import { foldName } from '/shared/party-country.js';
import { neighboursOf } from '/shared/neighbours.js';
import { paintSteps } from '/shared/party-paint.js';
import { partiesOf, partyNamed, partyName, signInText, commonNames } from './gov-player.js';
import { ownerName, ownerColor, namesOf, govIcon, isDesk } from './gov-dialog.js';
import * as RE from './gov-real-ui.js';

export const SETUP_MAX = 250; // server/ops-gov-setup.js ile ayni
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const REAL = { key: 'real', icon: 'globe', label: RE.REAL_NAME };
const KINDS = [REAL, ...START_PROFILES];
const KIND_SHORT = { real: RE.REAL_NAME, rich: t('Zengin', 'Rich'), middle: t('Orta gelirli', 'Middle income'), fragile: t('Kırılgan', 'Fragile') };
const REASONS = { party: t('tarafı var', 'has a party'), unit: t('birlik var', 'has units'), facility: t('tesis var', 'has a facility'), border: t('sınırı değişti', 'border changed'), state: t('yeni ülke', 'new country'), first: '', added: t('eklendi', 'added'), bulk: t('eklendi', 'added') };

// ---------------------------------------------------------------- saf model

// Adaylar: [{ id, why }] (ilk neden). all: [{ code, names }] haritadaki ulkeler; at(nokta): noktanin ulkesi ya da ''. Karti olan ulke de gelir.
export function setupCandidates(state, { all, at, first = '' }) {
  const out = new Map();
  const known = new Set(all.map((x) => x.code));
  const states = (state.items || []).filter((it) => isObj(it) && it.type === 'polygon' && it.kind === 'state');
  const isState = new Set(states.map((it) => it.id));
  const add = (id, why) => { if (id && isGovKey(id) && !out.has(id) && (isStateKey(id) ? isState.has(id) : known.has(id)) && !offMap(state, id)) out.set(id, why); };
  add(first, 'first');
  const parties = partiesOf(state);
  const byName = new Map();
  const put = (n, id) => { const k = foldName(n); if (k) byName.set(k, byName.has(k) && byName.get(k) !== id ? '' : id); };
  for (const x of all) for (const n of x.names) put(n, x.code);
  for (const it of states) for (const n of [it.title, it.titleEn]) put(n, it.id);
  for (const p of parties) {
    add(byName.get(foldName(p.name)) || byName.get(foldName(p.nameEn)), 'party');
    if (p.faction && p.faction.country !== '-') add(p.faction.country, 'party');
  }
  for (const it of states) add(it.id, 'state');
  const seen = new Map(); // ayni noktadaki ikonlar bir kez aranir
  for (const it of state.items || []) {
    if (!isObj(it) || it.type !== 'marker') continue;
    if (isObj(it.economy) && it.economy.owner) { add(it.economy.owner, 'facility'); continue; }
    if (!((Array.isArray(it.forces) && it.forces.length) || it.factionId || (isObj(it.icon) && it.icon.echelon && it.icon.echelon !== 'none')) || !it.geometry) continue;
    const [x, y] = it.geometry.coordinates;
    const key = `${x.toFixed(2)},${y.toFixed(2)}`;
    if (!seen.has(key)) seen.set(key, at([x, y]) || '');
    add(seen.get(key), 'unit');
  }
  for (const [code, ov] of Object.entries(state.countries || {})) {
    if (!isObj(ov)) continue;
    if (isProvinceCode(code)) { if (ov.owner) { add(provinceCountry(code), 'border'); add(ov.owner, 'border'); } } else if (ov.geometry || (isObj(ov.pending) && ov.pending.geometry)) add(code, 'border');
  }
  return [...out].map(([id, why]) => ({ id, why }));
}

// Aramaya uyan ilk alti ulke. Tam ad en onde, sonra yazilanla baslayan: "abd" + Enter ABD'yi ekler, ABD Virjin Adalari'ni degil; "nijer" Nijerya'yi degil
export function countryHits(list, text) {
  const q = foldName(text);
  const rank = (x) => Math.min(...x.names.map((n) => { const k = foldName(n); return k === q ? 0 : k.startsWith(q) ? 1 : k.includes(q) ? 2 : 3; }));
  return q ? list.map((x) => [x, rank(x)]).filter((x) => x[1] < 3).sort((a, b) => a[1] - b[1]).slice(0, 6).map((x) => x[0]) : [];
}

// Secili ulkelerin kara komsulari (listede olan ve henuz eklenmemis): komsusu kurulmayan ulkenin gocmeni yurt disina yazilir
export const nearOf = (ids, all, taken) => {
  const known = new Set(all.map((x) => x.code));
  return [...new Set(ids.flatMap(neighboursOf))].filter((id) => known.has(id) && !taken(id));
};

// ---------------------------------------------------------------- pencere

let C = null; // countries.js (harita katmani)
const allCountries = () => {
  const out = [];
  C.forEachBaseFeature((f, code) => { if (/^[A-Z]{3}$/.test(code) && !C.isCountryRemoved(code)) { const n = C.getCountryNames(code); out.push({ code, names: [n.tr, n.en, ...commonNames(code)] }); } });
  return out;
};
const cards = () => (isObj(store.raw.govs) ? store.raw.govs : {});
const step = (list, key) => list[(list.findIndex((x) => x.key === key) + 1) % list.length].key;

export async function openSetupMany({ first = '' } = {}) {
  if (!isDesk()) return undefined;
  C = C || await import('./countries.js');
  await RE.loadReal(); // inmezse hazir tiplerle
  let list = [];
  const at = ([lng, lat]) => C.countryAt({ lat, lng });
  const parties = partiesOf(store.raw);
  const used = new Set();
  const tiles = new Map(); // id -> { id, why, on, kind, size, party }
  // "Hepsine uygula"nin son secimi: sonradan eklenen ulke de onunla gelir. real: verisi olan ulke gercek veriyle (oyun tarihi cok eskiyse degil)
  const base = { kind: 'middle', size: 'm', real: !RE.oldDate(), fill: 'cash', paint: true };
  const kindOf = (id) => (base.real && RE.realOf(id) ? 'real' : base.kind);
  const tile = (id, why) => {
    const p = partyNamed(parties.filter((x) => !used.has(x.id)), [...namesOf(id), ...commonNames(id)]) || parties.find((x) => x.faction && x.faction.country === id && !used.has(x.id)) || null;
    if (p) used.add(p.id);
    tiles.set(id, { id, why, on: true, kind: kindOf(id), size: base.size, party: p ? p.id : '' });
  };
  // Sinirlar yuklenmeden acilan pencere yalniz devlet ogelerini bulur: yuklenince eksik adaylar eklenir, masanin secimleri kalir
  const collect = () => {
    list = allCountries();
    for (const x of setupCandidates(store.raw, { all: list, at, first })) if (!cards()[x.id] && !tiles.has(x.id)) tile(x.id, x.why);
    for (const [i, x] of [...tiles.values()].entries()) if (i >= SETUP_MAX) x.on = false;
  };
  collect();
  const st = { q: '', busy: false, readyOpen: false };
  const body = el('div.gov-many');
  let ref = null;

  const ready = () => Object.keys(cards()).filter((id) => isGovKey(id) && !offMap(store.raw, id));
  const picked = () => [...tiles.values()].filter((x) => x.on && !cards()[x.id]);
  const label = (arr, key) => arr.find((x) => x.key === key).label;

  function allBar() {
    const on = picked();
    const hasReal = on.some((x) => RE.realOf(x.id));
    const set = (key, v) => {
      if (key !== 'kind') base[key] = v; else { base.real = v === 'real'; if (v !== 'real') base.kind = v; }
      for (const x of on) if (key !== 'kind') x[key] = v; else if (v !== 'real' || RE.realOf(x.id)) x.kind = v;
    };
    const row = (arr, key, short, text) => el('div.gov-presets', { role: 'group', 'aria-label': text }, el('span.gov-presets-lab', {}, text),
      ...arr.map((p) => {
        const full = p.key === 'real' ? on.every((x) => x.kind === 'real' || !RE.realOf(x.id)) : on.length > 0 && on.every((x) => x[key] === p.key || (key === 'size' && x.kind === 'real'));
        return markLocal(el(`button.gov-chip${full ? '.on' : ''}`, { type: 'button', dataset: { field: `many.all.${key}.${p.key}` }, 'aria-pressed': full ? 'true' : 'false',
          onclick: () => { set(key, p.key); paint(`many.all.${key}.${p.key}`); } }, short(p)));
      }));
    return el('section.gov-many-all', { 'aria-label': t('Hepsine uygula', 'Apply to all') }, el('h5.gov-setup-title', {}, t('Hepsine uygula', 'Apply to all')),
      row(hasReal ? KINDS : START_PROFILES, 'kind', (p) => KIND_SHORT[p.key], t('tip:', 'type:')), on.some((x) => x.kind !== 'real') ? row(SETUP_SIZES, 'size', (p) => p.label, t('büyüklük:', 'size:')) : null,
      on.some((x) => x.kind === 'real') ? RE.fillSwitch({ on: base.fill, field: 'many.fill', onPick: (v) => { base.fill = v; paint(`many.fill.${v}`); } }) : null);
  }

  // Toplu ekleme (SPEC-v49 E-9): secili ulkelerin komsulari, resmi verisi olan butun ulkeler; eklenenler tek dugmeyle cikar
  function bulkBar() {
    const taken = (id) => tiles.has(id) || !!cards()[id];
    const on = picked().map((x) => x.id);
    const near = nearOf(on.length ? on : ready(), list, taken);
    const world = RE.realReady() ? list.map((x) => x.code).filter((id) => !taken(id) && RE.realOf(id)) : [];
    const added = [...tiles.values()].filter((x) => (x.why === 'added' || x.why === 'bulk') && !cards()[x.id]);
    const chip = (key, text, run, focus = key) => markLocal(el('button.gov-chip', { type: 'button', dataset: { field: `many.${key}` }, onclick: () => { run(); paint(`many.${focus}`); } }, text));
    const byName = new Intl.Collator(t('tr', 'en'));
    const put = (ids) => { for (const id of [...ids].sort((a, b) => byName.compare(ownerName(a), ownerName(b)))) tile(id, 'bulk'); };
    const row = [
      near.length ? chip('near', t('+ Komşularını ekle ({n})', '+ Add their neighbours ({n})', { n: near.length }), () => put(near)) : null,
      world.length ? chip('world', t('+ Bütün ülkeler ({n})', '+ All countries ({n})', { n: world.length }), () => put(world), 'clear') : null,
      added.length > 1 ? chip('clear', t('Eklenenleri çıkar ({n})', 'Remove the added ones ({n})', { n: added.length }), () => { for (const x of added) { tiles.delete(x.id); used.delete(x.party); } }, 'find') : null,
    ].filter(Boolean);
    return row.length ? el('div.gov-many-hits', { role: 'group', 'aria-label': t('Toplu ekle', 'Add in bulk') }, ...row) : null;
  }

  // Acik gelen kutu (SPEC-v49 P-11): yeni ulkeler oynayan tarafin renginde. Renk sorulmaz; tarafi olan ulke yoksa kutu da yok
  function paintBox() {
    if (!picked().some((x) => x.party)) return null;
    const box = markLocal(el('input', { type: 'checkbox', dataset: { field: 'many.paint' } }));
    box.checked = base.paint;
    box.addEventListener('change', () => { base.paint = box.checked; });
    return el('label.gov-check', {}, box, el('span', {}, t('Haritada taraf renginde boya', 'Paint in the party color on the map'), el('span.gov-note', {}, ` ${t('Herkes görür.', 'Everyone sees it.')}`)));
  }
  // Kurulmus ulkeler: ayni is, tek islem
  async function paintReady(steps) {
    try {
      await op('country:batch', { steps, title: 'Ülkeler tarafının renginde boyandı', titleEn: 'Countries painted in the color of their party' });
      toast(t('{n} ülke tarafının renginde boyandı. Ctrl+Z geri alır.', steps.length === 1 ? '1 country was painted in the color of its party. Ctrl+Z undoes it.' : '{n} countries were painted in the color of their party. Ctrl+Z undoes it.', { n: steps.length }), 'ok');
      paint('many.find');
    } catch (e) { toast(errorMessage(e), 'error', 8000); }
  }

  function card(x) {
    const name = ownerName(x.id);
    const color = ownerColor(x.id);
    const party = parties.find((p) => p.id === x.party) || null;
    const chip = (key, icon, text, aria, onclick) => markLocal(el('button.gov-many-chip', { type: 'button', dataset: { field: `many.${key}.${x.id}` }, 'aria-label': aria, title: aria, onclick }, govIcon(icon), el('span', {}, text)));
    const prof = KINDS.find((p) => p.key === x.kind);
    const real = RE.realOf(x.id);
    const size = real && x.kind === 'real' ? RE.sizeTexts(real) : null;
    const partyBtn = chip('party', 'flag', party ? partyName(party) : t('Kimse', 'Nobody'), t('{c}: oynayan taraf {p}, değiştir', '{c}: played by {p}, change', { c: name, p: party ? partyName(party) : t('kimse', 'nobody') }), (e) => {
      const pick = (id) => ({ label: id ? partyName(parties.find((p) => p.id === id)) : t('Kimse', 'Nobody'), hint: id ? signInText(parties.find((p) => p.id === id).members.length) : '', checked: x.party === id,
        onClick: () => { x.party = id; paint(`many.party.${x.id}`); } });
      popupMenu(e.currentTarget, [pick(''), ...parties.map((p) => pick(p.id))], { className: 'gov-many-menu' });
    });
    return el(`div.gov-many-tile${x.on ? '.on' : ''}`, { dataset: { many: x.id }, style: color ? { borderLeftColor: color } : undefined },
      markLocal(el('button.gov-many-name', { type: 'button', dataset: { field: `many.on.${x.id}` }, 'aria-pressed': x.on ? 'true' : 'false', onclick: () => { x.on = !x.on; paint(`many.on.${x.id}`); } },
        el('span.gov-many-check', { 'aria-hidden': 'true' }, x.on ? '✓' : ''), el('span.gov-many-title', {}, name), REASONS[x.why] ? el('span.gov-many-why', {}, REASONS[x.why]) : null)),
      x.on ? el('div.gov-many-chips', {},
        chip('kind', prof.icon, KIND_SHORT[x.kind], t('{c}: ülke tipi {v}, değiştir', '{c}: country type {v}, change', { c: name, v: prof.label }), () => { x.kind = step(real ? KINDS : START_PROFILES, x.kind); paint(`many.kind.${x.id}`); }),
        size ? el('span.gov-many-size', { dataset: { real: x.id } }, [size.people, size.gdp].filter(Boolean).join(' · ')) : chip('size', 'people', label(SETUP_SIZES, x.size), t('{c}: büyüklük {v}, değiştir', '{c}: size {v}, change', { c: name, v: label(SETUP_SIZES, x.size) }), () => { x.size = step(SETUP_SIZES, x.size); paint(`many.size.${x.id}`); }),
        parties.length ? partyBtn : null,
        !real && RE.realReady() ? el('span.gov-many-none', {}, t('resmi veri yok', 'no official data')) : null) : null);
  }

  // Arama: yazilan ada uyan ulkeler dugme olarak; basinca karo eklenir (Enter ilk sonucu ekler)
  const hits = el('div.gov-many-hits', { role: 'group', 'aria-label': t('Bulunan ülkeler', 'Countries found') });
  const search = el('input.input', { type: 'search', dataset: { field: 'many.find' }, autocomplete: 'off', placeholder: t('Başka ülke ekle: adını yazın', 'Add another country: type its name'), 'aria-label': t('Başka ülke ekle', 'Add another country') });
  const paintHits = () => {
    const q = foldName(search.value);
    const found2 = q.length < 2 ? [] : countryHits(list.filter((x) => !tiles.has(x.code)), search.value);
    hits.replaceChildren(...found2.map((x) => (cards()[x.code] ? el('span.gov-many-ready', {}, t('{c}: hazır', '{c}: ready', { c: ownerName(x.code) }))
      : markLocal(el('button.gov-chip', { type: 'button', dataset: { field: `many.add.${x.code}` }, onclick: () => add(x.code) }, `+ ${ownerName(x.code)}`)))));
    if (q.length >= 2 && !found2.length) hits.append(el('span.gov-note', {}, t('Bu adla eklenecek ülke yok.', 'No country to add with this name.')));
  };
  const add = (id) => { tile(id, 'added'); search.value = ''; paint('many.find'); };
  search.addEventListener('input', paintHits);
  search.addEventListener('keydown', (e) => { const b = hits.querySelector('button'); if (e.key === 'Enter' && b) { e.preventDefault(); b.click(); } });

  function foot() {
    const on = picked();
    const n = on.length;
    const people = new Set(on.flatMap((x) => (parties.find((p) => p.id === x.party) || { members: [] }).members));
    const lines = [];
    if (people.size) lines.push(t('{n} giriş, oynadığı ülkenin kasasını ve "Neden?" sayfasını görecek.', people.size === 1 ? '1 sign-in will see the treasury and the "Why?" page of its country.' : '{n} sign-ins will see the treasury and the "Why?" page of their countries.', { n: people.size }));
    if (n > SETUP_MAX) lines.push(t('Bir seferde en çok {n} ülke kurulur.', 'At most {n} countries can be set up at once.', { n: SETUP_MAX }));
    return el('div.gov-many-foot', {}, paintBox(), lines.length ? el('p.gov-note', { role: 'status' }, lines.join(' ')) : null,
      el('div.gov-loan-actions', {}, markLocal(el('button.btn', { type: 'button', dataset: { field: 'many.cancel' }, onclick: () => ref && ref.close(null) }, t('Vazgeç', 'Cancel'))),
        markWrite(el('button.btn.primary', { type: 'button', dataset: { field: 'many.ok' }, disabled: !n || n > SETUP_MAX || st.busy, onclick: () => send(on) },
          n ? t('{n} ülkeyi kur', n === 1 ? 'Set up 1 country' : 'Set up {n} countries', { n }) : t('Ülke seçin', 'Choose countries')))));
  }

  function paint(focus = '') {
    const scroll = body.parentNode ? body.parentNode.scrollTop : 0;
    const have = ready();
    const old = have.filter((id) => RE.realOf(id) && !cards()[id].real);
    const bare = paintSteps(store.raw, have);
    // Aramayla eklenen karo en ustte, arama kutusunun altinda: listenin sonuna eklenirse on ulkede ekranin disinda kaliyor, yanlis secim
    // gorulmuyordu. Toplu eklenenler adaylarin ardinda, adlarina gore
    const fresh = [...tiles.values()].filter((x) => !cards()[x.id]);
    const open = [...fresh.filter((x) => x.why === 'added').reverse(), ...fresh.filter((x) => x.why !== 'added' && x.why !== 'bulk'), ...fresh.filter((x) => x.why === 'bulk')];
    body.replaceChildren(
      el('div.gov-many-note', {}, el('p.gov-note', {}, RE.oldDate() ? RE.oldDateNote() : RE.realReady() ? t('Gerçek ülkeler Dünya Bankası\'nın resmi değerleriyle, ötekiler hazır bir tiple gelir. Karodaki düğmelere dokununca değişir.', 'Real countries come with official World Bank values, the others with a ready type. Tap the buttons on a tile to change it.')
        : t('Hepsi aynı hazır başlangıçla gelir; karodaki düğmelere dokununca değişir. Rakamlar kurgudur, sonra ülkenin ekranında ayarlanır.', 'All come with the same ready start; tap the buttons on a tile to change it. The figures are fictional and can be adjusted later on the screen of the country.'),
      ), RE.realReady() ? RE.sourcesButton() : null),
      search, hits, ...[bulkBar()].filter(Boolean), ...(open.length ? [allBar()] : []),
      ...(C.countriesReady() ? [] : [el('p.gov-note', { role: 'status' }, t('Ülke sınırları yükleniyor; öteki ülkeler birazdan gelir.', 'Country borders are loading; the other countries will appear shortly.'))]),
      open.length ? el('div.gov-many-grid', { role: 'group', 'aria-label': t('Kurulacak ülkeler', 'Countries to set up') }, ...open.map(card))
        : el('p.gov-many-empty', {}, t('Haritada kurulacak ülke bulunamadı: yukarıdan adıyla ekleyin.', 'No country to set up was found on the map: add one by name above.')),
      ...(have.length ? [el('div.gov-many-have', {}, el('p', {}, el('b', {}, t('Hazır ({n}): ', 'Ready ({n}): ', { n: have.length })), have.map((id) => ownerName(id)).sort((a, b) => a.localeCompare(b, t('tr', 'en'))).slice(0, st.readyOpen ? undefined : 12).join(', '),
        have.length > 12 && !st.readyOpen ? markLocal(el('button.btn.sm.ghost', { type: 'button', dataset: { field: 'many.ready' }, onclick: () => { st.readyOpen = true; paint(); } }, t('ve {n} ülke', 'and {n} more', { n: have.length - 12 }))) : null), old.length ? RE.switchButton(old, t('Gerçek verilere geçir…', 'Switch to the real data…')) : null,
        bare.length ? markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'many.paintReady' }, title: t('Herkes görür. Elle boyadığınız ülke değişmez.', 'Everyone sees it. A country you painted by hand does not change.'), onclick: () => paintReady(bare) },
          t('Taraf renginde boya ({n})', 'Paint in party colors ({n})', { n: bare.length }))) : null)] : []),
      foot());
    paintHits();
    if (body.parentNode) body.parentNode.scrollTop = scroll;
    const n = focus ? body.querySelector(`[data-field="${CSS.escape(focus)}"]`) : null;
    if (n) { try { n.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
  }

  async function send(on) {
    st.busy = true;
    paint();
    try {
      const r = await op('gov:setup', { list: on.map((x) => ({ id: x.id, kind: x.kind, ...(x.kind === 'real' ? RE.fillOf(base.fill) : { size: x.size }), ...(x.party ? { party: x.party } : {}) })), ...(base.paint ? { paint: true } : {}) });
      const n = r.created.length;
      const notes = [t(n === 1 ? '1 ülke kuruldu. Ctrl+Z geri alır.' : '{n} ülke kuruldu. Ctrl+Z hepsini geri alır.', n === 1 ? '1 country was set up. Ctrl+Z undoes it.' : '{n} countries were set up. Ctrl+Z undoes them all.', { n })];
      if (r.usd) notes.push(t('{l}: parasının kuru bilinmediği için dolarla kuruldu.', '{l}: set up in dollars because the currency has no known rate.', { l: r.usd.map(ownerName).join(', ') }));
      if (r.skipped) notes.push(t('{n} ülke bu arada kurulmuştu, değişmedi.', r.skipped.length === 1 ? '1 country had already been set up and did not change.' : '{n} countries had already been set up and did not change.', { n: r.skipped.length }));
      toast(notes.join(' '), notes.length > 1 ? 'warn' : 'ok', 8000);
      if (ref) ref.close(true);
      showCountries(r.created); // v49 P-8: kurulanlar ekranda degilse harita onlara gider
    } catch (e) {
      st.busy = false;
      paint('many.ok');
      toast(errorMessage(e), 'error', 8000);
    }
  }

  paint();
  const off = store.on('countriesLoaded', () => { collect(); if (!st.busy) paint(); });
  return modal({ title: t('Ülkeleri kur', 'Set up the countries'), body, wide: true, extraClass: 'gov-many-modal', actions: [], autoFocusInput: false, onOpen: (c) => { ref = c; } }).finally(off);
}
