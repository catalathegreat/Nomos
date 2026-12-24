// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulkeler arasi baglar (docs/SPEC-v41.md 5.4): yaptirim ve ticaret
// anlasmasi. Ulke durumu penceresinde "Yaptırım ve anlaşmalar" bolumu, Dunya listesindeki ulkede rozetler ve iki dugme, baglanacak ulkeyi
// ciple secen pencere ve taraflar Dusman olunca masaya tek dokunusluk oneri ("ticareti kes"). Yalniz Kriz Masasi yazar (gov:tie); oteki
// izleyici sunucunun gonderdigi listeyi okur (iki ulkeyi de goruyorsa). Butun rakamlar komitenin kurgusudur.
import { store } from './store.js';
import { op } from './api.js';
import { el, modal, toast, errorMessage } from './ui.js';
import { markLocal, markWrite } from './offline.js';
import { t } from '/shared/i18n.js';
import { offMap, isGovKey } from '/shared/gov.js';
import { ownerName, ownerColor, baseNamesOf, isDesk } from './gov-names.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const stateNow = () => (isDesk() ? store.raw : store.view()) || {};
const settingsOf = (state) => (state && isObj(state.session) && isObj(state.session.settings) ? state.session.settings : {});
export const tiesNow = (state = stateNow()) => { const { ties } = settingsOf(state); return Array.isArray(ties) ? ties.filter((x) => !offMap(state, x.a) && !offMap(state, x.b)) : []; }; // birlesen ulkenin bagi kalan ulkede (SPEC-v47 A3)

// ---------------------------------------------------------------- saf model

// Bir ulkenin baglari: { by (bu ulkenin yaptirim uyguladiklari), from (bu ulkeye uygulayanlar), trade }: sahip kimlikleri
export function tiesOf(ties, owner) {
  const out = { by: [], from: [], trade: [] };
  for (const x of Array.isArray(ties) ? ties : []) {
    if (!isObj(x)) continue;
    if (x.kind === 'trade') { if (x.a === owner) out.trade.push(x.b); else if (x.b === owner) out.trade.push(x.a); } else if (x.a === owner) out.by.push(x.b);
    else if (x.b === owner) out.from.push(x.a);
  }
  return out;
}
export const hasTies = (x) => x.by.length + x.from.length + x.trade.length > 0;
const pairKey = (a, b) => [a, b].sort().join('|');

// Baglanabilecek ulkeler: karti olan ve haritada duran (kartsiz ulkeyle bagin etkisi olmaz)
export function tieTargets(state, owner, nameOf = ownerName) {
  const govs = state && isObj(state.govs) ? state.govs : {};
  return Object.keys(govs).filter((id) => id !== owner && isGovKey(id) && isObj(govs[id]) && !offMap(state, id))
    .map((id) => ({ id, name: nameOf(id) || id })).sort((a, b) => a.name.localeCompare(b.name));
}

// Taraflari Dusman olan ama aralarinda yaptirim bulunmayan ulke ciftleri: [{ a, b, key }]. index: shared/party-country.js
// partyCountryIndex; ayni cift bir kez cikar. Iki ulkenin de karti olmali.
export function hostilePairs(state, index) {
  const govs = state && isObj(state.govs) ? state.govs : {};
  const here = (id) => id && isObj(govs[id]) && !offMap(state, id);
  const cut = new Set(tiesNow(state).filter((x) => x.kind === 'sanction').map((x) => pairKey(x.a, x.b)));
  const out = new Map();
  for (const [k, rel] of Object.entries(state && isObj(state.relations) ? state.relations : {})) {
    if (rel !== 'hostile') continue;
    const [a, b] = k.split('|').map((f) => index.of(f).owner);
    if (!here(a) || !here(b) || a === b) continue;
    const key = pairKey(a, b);
    if (!out.has(key)) { const [x, y] = key.split('|'); out.set(key, { a: x, b: y, key, cut: cut.has(key) }); }
  }
  return [...out.values()];
}

// ---------------------------------------------------------------- oneri (U6)

let PC = null; // shared/party-country.js: ilk gerektiginde yuklenir
export async function loadPartyCountry() {
  if (!PC) { PC = await import('/shared/party-country.js'); PC.linkCountryNames(baseNamesOf); }
  return PC;
}
// "Hayır" denen ciftler bu tarayicida, komite basina durur; taraflar Dusman olmaktan cikinca silinir (yeniden dusman olurlarsa sorulur)
const noKey = () => `zorby.tieNo.${(store.raw && store.raw.session && store.raw.session.id) || ''}`;
let noMem = new Map();
function refused() {
  const k = noKey();
  if (!noMem.has(k)) {
    let v = [];
    try { v = JSON.parse((globalThis.localStorage && localStorage.getItem(k)) || '[]'); } catch { v = []; }
    noMem.set(k, new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []));
  }
  return noMem.get(k);
}
function saveRefused(set) {
  noMem.set(noKey(), set);
  try { if (globalThis.localStorage) { if (set.size) localStorage.setItem(noKey(), JSON.stringify([...set])); else localStorage.removeItem(noKey()); } } catch { /* bu sekmede gecerli */ }
}
export function refuseTie(key) {
  saveRefused(new Set([...refused(), key]));
  dropAsk();
  store.emit('tieAsk');
}
// Masanin acik onerileri (taraf ulkesi modulu yuklendiyse)
export function tieSuggestions(owner = '') {
  if (!PC || !isDesk()) return [];
  const all = hostilePairs(store.raw, PC.partyCountryIndex(store.raw));
  const no = refused();
  const hostile = new Set(all.map((x) => x.key));
  if ([...no].some((k) => !hostile.has(k))) saveRefused(new Set([...no].filter((k) => hostile.has(k))));
  return all.filter((x) => !x.cut && !refused().has(x.key) && (!owner || x.a === owner || x.b === owner));
}
const askText = (x) => t('{a} ile {b} artık düşman.', '{a} and {b} are now hostile.', { a: ownerName(x.a), b: ownerName(x.b) });
export const cutTrade = (x) => sendTie({ a: x.a, b: x.b, type: 'sanction', both: true });
export function suggestionRow(x) {
  return el('div.tie-ask', { role: 'note', dataset: { ask: x.key } }, el('span.tie-ask-text', {}, askText(x)),
    el('span.tie-ask-btns', {},
      markWrite(el('button.btn.sm.primary', { type: 'button', dataset: { field: `tie.ask.yes.${x.key}` }, onclick: () => cutTrade(x).then(keepFocus),
        'aria-label': t('{a} ile {b} arasında ticareti kes', 'Cut trade between {a} and {b}', { a: ownerName(x.a), b: ownerName(x.b) }) }, t('Ticareti kes', 'Cut trade'))),
      markLocal(el('button.btn.sm.ghost', { type: 'button', dataset: { field: `tie.ask.no.${x.key}` }, onclick: () => { refuseTie(x.key); keepFocus(); } }, t('Hayır', 'No')))));
}

let ask = null; // acik bildirim: { node, key }
// Cift kabul ya da reddedildiyse (baska masada da) bildirimi kalkar: eski dugme yeniden basilmasin
function dropAsk() {
  if (!ask || tieSuggestions().some((x) => x.key === ask.key)) return;
  if (ask.node) ask.node.remove();
  ask = null;
}
let seen = null; // son bakista dusman olan ciftler
let lastRel = null;
// Iliskiler degisince yeni dusman ciftler icin bir kez bildirim (ilk yuklemede ve onizlemede yok)
async function watch(first) {
  if (!isDesk() || (typeof store.isPreviewing === 'function' && store.isPreviewing())) return;
  dropAsk();
  const rel = store.raw.relations;
  if (!first && rel === lastRel) return;
  lastRel = rel;
  if (!rel || !Object.values(rel).includes('hostile')) { seen = new Set(); return; }
  try { await loadPartyCountry(); } catch { return; }
  const open = tieSuggestions();
  const fresh = first || !seen ? [] : open.filter((x) => !seen.has(x.key));
  seen = new Set(hostilePairs(store.raw, PC.partyCountryIndex(store.raw)).map((x) => x.key));
  store.emit('tieAsk');
  if (fresh.length === 1) ask = { key: fresh[0].key, node: toast(askText(fresh[0]), 'info', 12000, { action: { label: t('Aralarındaki ticareti kes', 'Cut trade between them'), onClick: () => cutTrade(fresh[0]) } }) };
  else if (fresh.length > 1) toast(t('{n} ülke çifti artık düşman: ticareti kesmek için Gelişmeler sekmesindeki Dünya listesine bakın.', '{n} pairs of countries are now hostile: see the World list in the Updates tab to cut trade.', { n: fresh.length }), 'info', 9000);
}
let bound = false;
export function initGovTies() {
  if (bound) return;
  bound = true;
  store.on('change', (d) => { if (!d || d.full) { seen = null; watch(true); } else watch(false); });
  watch(true);
}

// ---------------------------------------------------------------- islem

export async function sendTie(p) {
  try {
    await op('gov:tie', p);
    const off = p.on === false;
    toast(p.type === 'trade' ? (off ? t('Ticaret anlaşması bitti. Ctrl+Z geri alır.', 'The trade agreement ended. Ctrl+Z undoes it.') : t('Ticaret anlaşması yapıldı. Ctrl+Z geri alır.', 'The trade agreement is in force. Ctrl+Z undoes it.'))
      : off ? t('Yaptırım kaldırıldı. Ctrl+Z geri alır.', 'The sanctions were lifted. Ctrl+Z undoes it.')
        : p.both ? t('Aralarındaki ticaret kesildi: karşılıklı yaptırım. Ctrl+Z geri alır.', 'Trade between them was cut: mutual sanctions. Ctrl+Z undoes it.')
          : t('Yaptırım uygulandı. Ctrl+Z geri alır.', 'The sanctions are in force. Ctrl+Z undoes it.'), 'ok');
    return true;
  } catch (e) {
    toast(errorMessage(e), 'error', 6000);
    return false;
  }
}

// ---------------------------------------------------------------- gosterim

const ROWS = Object.freeze([
  { key: 'from', tone: 'bad', label: t('Yaptırım uygulayan', 'Sanctioned by') },
  { key: 'by', tone: 'bad', label: t('Yaptırım uyguladığı', 'Sanctions against') },
  { key: 'trade', tone: 'good', label: t('Ticaret anlaşması', 'Trade agreement with') },
]);
// Baglarin kaldirilmasi: satirin anahtari ve karsi ulkeden gov:tie yuku
const payloadOf = (key, owner, other) => (key === 'trade' ? { a: owner, b: other, type: 'trade' } : key === 'by' ? { a: owner, b: other, type: 'sanction' } : { a: other, b: owner, type: 'sanction' });

// Baglarin bugunku toplam etkisi: "-%12" (yaptirim kaybi ve anlasma kazanci birlikte); degisim yoksa ''
export function tradeText(x) {
  if (!x) return '';
  const p = Math.round(((1 - (x.cut || 0)) * (1 + (x.gain || 0)) - 1) * 1000) / 10;
  if (!p) return '';
  const v = Math.abs(p).toLocaleString(t('tr-TR', 'en-GB'));
  return p < 0 ? t('-%{v}', '-{v}%', { v }) : t('+%{v}', '+{v}%', { v });
}

// Basilan dugme kalkinca odak sayfaya dusmesin: bolumun ilk dugmesine
function keepFocus() {
  const a = document.activeElement;
  if (a && a !== document.body) return;
  const n = document.querySelector('.gov-ties [data-field="gov.tie.sanction"]');
  if (n) { try { n.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
}

// Ulke durumu penceresindeki bolum. o: { owner, desk, shift ({ cut, gain } ya da null), impact, onPick(type) }. Gosterecek bir sey yoksa null
export function tiesSection(o) {
  const mine = tiesOf(tiesNow(), o.owner);
  const asks = o.desk ? tieSuggestions(o.owner) : [];
  if (!o.desk && !hasTies(mine)) return null;
  const box = el('section.gov-ties', { dataset: { part: 'ties' }, 'aria-label': t('Yaptırım ve anlaşmalar', 'Sanctions and agreements') });
  for (const r of ROWS) {
    if (!mine[r.key].length) continue;
    box.append(el('div.gov-tie-row', { dataset: { tie: r.key } }, el('span.gov-tie-lab', {}, r.label),
      el('span.gov-tie-list', {}, ...mine[r.key].map((id) => el(`span.gov-tie.tone-${r.tone}`, {}, el('span.gov-tie-name', {}, ownerName(id)),
        o.desk ? markWrite(el('button.gov-tie-x', { type: 'button', dataset: { field: `gov.tie.${r.key}.${id}.off` }, title: t('Kaldır', 'Remove'),
          'aria-label': t('{l}: {n}, kaldır', '{l}: {n}, remove', { l: r.label, n: ownerName(id) }), onclick: () => sendTie({ ...payloadOf(r.key, o.owner, id), on: false }).then(keepFocus) }, '×')) : null)))));
  }
  const sum = tradeText(o.shift);
  if (sum) box.append(el('p.gov-tie-sum', {}, t('İhracat ve ithalata etkisi: {v}', 'Effect on exports and imports: {v}', { v: sum })));
  else if (o.desk && hasTies(mine) && o.impact === 0) box.append(el('p.gov-note', {}, t('Denge ayarında "Savaşın ülkelere etkisi" 0: bağların etkisi yok.', '"Effect of war on countries" is 0 in the balance settings: the ties have no effect.')));
  if (o.desk) {
    for (const x of asks) box.append(suggestionRow(x));
    box.append(el('div.gov-tie-btns', {}, ...['sanction', 'trade'].map((type) => markWrite(el('button.btn.sm', {
      type: 'button', dataset: { field: `gov.tie.${type}` }, onclick: () => openTieDialog({ owner: o.owner, type }),
    }, type === 'trade' ? t('Ticaret anlaşması', 'Trade agreement') : t('Yaptırım uygula', 'Impose sanctions'))))));
  }
  return box;
}

// Kapali "Yaptırım ve anlaşmalar" bolumunun ozeti: "Karşılıklı yaptırım: Suriye · Ticaret anlaşması: Mısır"
export function tieHint(owner, ties = tiesNow()) {
  const mine = tiesOf(ties, owner);
  const both = mine.by.filter((id) => mine.from.includes(id));
  const rows = [[t('Karşılıklı yaptırım', 'Mutual sanctions'), both], ...ROWS.map((r) => [r.label, r.key === 'trade' ? mine.trade : mine[r.key].filter((id) => !both.includes(id))])];
  return rows.filter(([, ids]) => ids.length).map(([lab, ids]) => `${lab}: ${ids.map((id) => ownerName(id)).join(', ')}`).join(' · ');
}

// Dunya listesindeki karonun rozetleri (metin; adlar ipucunda). Bag yoksa []
export function tieBadges(owner, ties = tiesNow()) {
  const mine = tiesOf(ties, owner);
  return ROWS.filter((r) => mine[r.key].length).map((r) => {
    const names = mine[r.key].map((id) => ownerName(id));
    const short = { from: t('Yaptırım altında', 'Under sanctions'), by: t('Yaptırım uyguluyor', 'Imposing sanctions'), trade: t('Anlaşma', 'Agreement') }[r.key];
    return { key: r.key, tone: r.tone, text: names.length > 1 ? `${short}: ${names.length}` : short, full: `${r.label}: ${names.join(', ')}` };
  });
}

// ---------------------------------------------------------------- pencere: kiminle, hangi yonde

let WI = null; // shared/world-inputs.js (etki onizlemesi)
// Yeni bagin iki ulkeye etkisi: { a: metin, b: metin } ya da null (buyukluk bilinmiyor)
function preview(p) {
  if (!WI) return null;
  const st = settingsOf(store.raw);
  const list = tiesNow(store.raw).filter((x) => !(pairKey(x.a, x.b) === pairKey(p.a, p.b) && (x.kind !== p.type || p.type === 'trade')));
  const add = [{ a: p.a, b: p.b, kind: p.type }, ...(p.both ? [{ a: p.b, b: p.a, kind: p.type }] : [])];
  const ties = [...list.filter((x) => !add.some((y) => y.kind === x.kind && y.a === x.a && y.b === x.b)), ...add];
  const W = (x) => WI.worldInputs({ ...store.raw, session: { ...store.raw.session, settings: { ...st, ties: x } } });
  const now = W(tiesNow(store.raw));
  const next = W(ties);
  const ratio = (x) => (x ? (1 - x.cut) * (1 + x.gain) : 1);
  const of = (id) => { const t2 = next.of(id).ties; return t2 ? tradeText({ cut: 1 - ratio(t2) / ratio(now.of(id).ties), gain: 0 }) || t('değişmez', 'no change') : null; };
  const [x, y] = [of(p.a), of(p.b)];
  return x === null || y === null ? null : { a: x, b: y, impact: next.impact };
}

// o: { owner, type: 'sanction' | 'trade' }. Ulke ciple secilir, yon uc dugmeyle; etki islemden once yazar
export function openTieDialog({ owner, type }) {
  const trade = type === 'trade';
  const me = ownerName(owner);
  const targets = tieTargets(store.raw, owner);
  const st = { to: targets.length === 1 ? targets[0].id : '', dir: 'by', q: '' };
  const body = el('div.gov-tie-form', {});
  let ref = null;
  const payload = () => (trade ? { a: owner, b: st.to, type } : st.dir === 'from' ? { a: st.to, b: owner, type } : { a: owner, b: st.to, type, ...(st.dir === 'both' ? { both: true } : {}) });
  const paint = (focus = '') => {
    body.replaceChildren();
    const mine = tiesOf(tiesNow(store.raw), owner);
    if (!targets.length) {
      body.append(el('p.gov-note', {}, t('Önce başka bir ülkenin durumunu oluşturun: bağ iki ülkenin ticaretini etkiler.', 'First set up the status of another country: a tie affects the trade of both countries.')));
      return;
    }
    if (!trade) {
      const dirs = [['by', t('{n} uygular', '{n} imposes', { n: me })], ['from', t('{n} hedef olur', '{n} is the target', { n: me })], ['both', t('Karşılıklı', 'Mutual')]];
      body.append(el('div.gov-tie-dirs', { role: 'group', 'aria-label': t('Yön', 'Direction') }, ...dirs.map(([k, text]) => markLocal(el(`button.gov-chip${st.dir === k ? '.on' : ''}`, {
        type: 'button', dataset: { field: `tie.dir.${k}` }, 'aria-pressed': st.dir === k ? 'true' : 'false', onclick: () => { st.dir = k; paint(`tie.dir.${k}`); },
      }, text)))));
    }
    if (targets.length > 12) {
      const q = el('input.input', { type: 'search', dataset: { field: 'tie.find' }, placeholder: t('Ülke ara', 'Find a country'), 'aria-label': t('Ülke ara', 'Find a country') });
      q.value = st.q;
      q.addEventListener('input', () => { st.q = q.value; filter(); });
      body.append(q);
    }
    const grid = el('div.gov-tie-grid', { role: 'group', 'aria-label': t('Ülkeler', 'Countries') }, ...targets.map((x) => {
      const on = st.to === x.id;
      const color = ownerColor(x.id);
      const tag = mine.trade.includes(x.id) ? t('anlaşma var', 'agreement') : mine.by.includes(x.id) || mine.from.includes(x.id) ? t('yaptırım var', 'sanctions') : '';
      return markLocal(el(`button.gov-tie-pick${on ? '.on' : ''}`, {
        type: 'button', dataset: { field: `tie.to.${x.id}`, name: x.name }, 'aria-pressed': on ? 'true' : 'false', style: color ? { borderLeftColor: color } : undefined,
        onclick: () => { st.to = x.id; paint(`tie.to.${x.id}`); },
      }, el('span.gov-tie-pick-name', {}, x.name), tag ? el('span.gov-tie-pick-tag', {}, tag) : null));
    }));
    const fold = (v) => (PC ? PC.foldName(v) : v.trim().toLowerCase());
    const none = el('p.gov-note', {}, t('Bu adla ülke yok; yalnız durumu girilmiş ülkeler listelenir.', 'No country with this name; only countries with a status are listed.'));
    const filter = () => { const q = fold(st.q); let n = 0; for (const b of grid.children) { b.hidden = !!q && !fold(b.dataset.name).includes(q); if (!b.hidden) n++; } none.hidden = n > 0; };
    filter();
    body.append(grid, none);
    const line = el('div.gov-loan-preview', { role: 'status' });
    if (!st.to) line.append(el('p.gov-note', {}, t('Ülkeyi seçin; etkisi burada yazar.', 'Choose a country; the effect is shown here.')));
    else {
      const p = payload();
      const fx = preview(p);
      line.append(el('p', {}, fx && fx.impact !== 0 ? t('Dış ticaret: {a} {x}, {b} {y}', 'Foreign trade: {a} {x}, {b} {y}', { a: ownerName(p.a), b: ownerName(p.b), x: fx.a, y: fx.b })
        : fx ? t('Denge ayarında "Savaşın ülkelere etkisi" 0: etkisi olmaz.', '"Effect of war on countries" is 0 in the balance settings: it has no effect.')
          : WI ? t('Etkisi hesaplanamıyor: iki ülkenin de GSYİH\'si ve kuru gerekir.', 'The effect cannot be calculated: both countries need a GDP and an exchange rate.') : t('Hesaplanıyor…', 'Calculating…')));
      if (trade && (mine.by.includes(st.to) || mine.from.includes(st.to))) line.append(el('p.gov-note', {}, t('Aradaki yaptırım kalkar.', 'The sanctions between them are lifted.')));
      if (!trade && mine.trade.includes(st.to)) line.append(el('p.gov-note', {}, t('Aradaki ticaret anlaşması biter.', 'The trade agreement between them ends.')));
    }
    body.append(line);
    body.append(el('div.gov-loan-actions', {},
      markLocal(el('button.btn', { type: 'button', dataset: { field: 'tie.cancel' }, onclick: () => { if (ref) ref.close(null); } }, t('Vazgeç', 'Cancel'))),
      markWrite(el('button.btn.primary', { type: 'button', dataset: { field: 'tie.ok' }, disabled: !st.to, onclick: async () => { if (await sendTie(payload()) && ref) ref.close(true); } },
        trade ? t('Anlaşmayı yap', 'Make the agreement') : t('Yaptırımı uygula', 'Impose the sanctions')))));
    const n = focus ? body.querySelector(`[data-field="${focus}"]`) : null;
    if (n) { try { n.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
  };
  paint();
  if (!WI || !PC) Promise.all([import('/shared/world-inputs.js'), loadPartyCountry()]).then(([m]) => { WI = m; if (ref) paint(); }).catch(() => {});
  return modal({
    title: trade ? t('Ticaret anlaşması: {n}', 'Trade agreement: {n}', { n: me }) : t('Yaptırım: {n}', 'Sanctions: {n}', { n: me }),
    body, extraClass: 'gov-tie-modal', actions: [], autoFocusInput: false, onOpen: (c) => { ref = c; },
  });
}
