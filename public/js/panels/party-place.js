// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v24 "Birlik koy" (docs/tasarim-v24/akis.md 4.7):
// kart dugmesi isaret aracini taraf baglamiyla acar; konan ikon tarafin renginde, factionId ile ve yalniz o tarafin
// girislerine acik dogar. Baglam haritada yazili cipte durur (kim gorecek secilir, × cikar) ve arac birakilinca biter.
// Yalniz Kriz Masasinin kendi gorunumunde. Kimlikler konma aninda guncel karttan okunur (shared/party.js partyCards).
// SPEC-v37 2: her isaret koyusta (arac cubugu, sag tik, Shift+tik) taraf sorulur, renk sorulmaz. Secicide ordulu taraflarin
// cipleri ve "Tarafsiz"; son secilen taraf 'zorby.lastParty'. Secilen tarafla ikon factionId ve tarafin rengiyle dogar,
// gorunurluk olagan aracta katmandan (bugunku gibi; secicinin "Kimler görebilir?" satirindan degisir), "Birlik koy"da "Yalniz bu taraf". Tarafsiz ikon notr gri. Delegeye
// hicbir sey sorulmaz: ikonun rengi kendi rengi (me.color), factionId yok.
import { el } from '../ui.js';
import { store } from '../store.js';
import { svgIcon } from '../map.js';
import { markWrite } from '../offline.js';
import { cardBadge } from '../idbadge.js';
import { t, pick, getLang } from '/shared/i18n.js';
import { partyCards } from '/shared/party.js';
import { ownViewers } from '/shared/command.js';
import { canSeeEntity, effectiveVisibility } from '/shared/visibility.js';

let placing = null; // { factionId, vis: 'party' | 'layer', seed }; seed: ikon secici acilirken verilen renk alanlari
// Bu koyusta secicide secilen taraf (Kriz Masasi): { factionId ('' tarafsiz), seed (secildigi andaki renk alanlari) }
let choice = null;
// SPEC-v49 P-3: olagan aracta "Yalniz bu taraf" denen taraflar (bu sekmede; secicideki satirda hep yazar). Hazir hal katman gibi (SPEC-v37 2.4)
const onlyOwn = new Set();
const visOf = (fid) => (placing ? placing.vis : onlyOwn.has(fid) ? 'party' : 'layer');
const LAST_PARTY_KEY = 'zorby.lastParty';
// Tarafsiz ikonun notr grisi (icons.js NEUTRAL_PARTY_COLOR ile ayni; ikon modulunu burada yuklememek icin kopya)
const NEUTRAL_PARTY_COLOR = '#64748b';
const HEX6 = /^#[0-9a-fA-F]{6}$/;
let chip = null;
let requestTool = () => false;
let bound = false;

const canWrite = () => store.isAdmin() && !store.isViewingAs();
const liveCard = () => (placing ? partyCards(store.raw, { lang: getLang() }).find((c) => c.factionId === placing.factionId) || null : null);

export const isPlacing = () => !!placing;

// Yalniz bu tarafin gorecegi gorunurluk: dogrudan girisleri (ortak giris dahil); hic girisi yoksa bagli kabineleri;
// o da yoksa null (katmanin ayari). Kendi girisi olan tarafta kabine acilmaz: dar olan secilir, masa genisletebilir.
export function placementVisibility(card) {
  const own = ownViewers(store.raw, card.factionId); // SPEC-v25 0.7: tek kural
  return own.profiles.length || own.groups.length ? { mode: 'custom', allowedProfiles: [...own.profiles], allowedGroups: [...own.groups] } : null;
}

const COLOR_KEYS = ['paletteId', 'color', 'color2', 'pattern', 'fg', 'border'];
const partyColors = (card) => ({ paletteId: '', color: card.color, color2: '', pattern: 'solid', fg: '' });
const neutralColors = () => ({ paletteId: '', color: NEUTRAL_PARTY_COLOR, color2: '', pattern: 'solid', fg: '' });

// Ikona baglanabilen taraflar: yalniz ordulu kartlar (ordusuz taraf, basin, gozlemci ikona baglanamaz; SPEC-v37 2.5)
export function armyCards() {
  return partyCards(store.raw, { lang: getLang() }).filter((c) => c.army && c.factionId);
}
const cardById = (fid) => (fid ? armyCards().find((c) => c.factionId === fid) || null : null);

// Son secilen taraf ('' tarafsiz). Silinmis taraf tarafsiza duser
export function lastParty() {
  let fid = '';
  try { fid = localStorage.getItem(LAST_PARTY_KEY) || ''; } catch { fid = ''; }
  return cardById(fid) ? fid : '';
}
export function rememberParty(fid) {
  try { localStorage.setItem(LAST_PARTY_KEY, fid || ''); } catch { /* yerel depo kapali */ }
}

// Delegenin kendi rengi (gecerli hex degilse '')
function myColor() {
  const me = store.raw && store.raw.me;
  return me && HEX6.test(String(me.color || '')) ? String(me.color).toLowerCase() : '';
}
const isDelegate = () => !store.isAdmin() && typeof store.canAuthor === 'function' && store.canAuthor();

// Ikon secicinin acilis hali. Kriz Masasi: son ikon (Birlik koyda yoksa piyade) secili tarafin renginde; secili taraf
// "Birlik koy" baglaminin tarafi, yoksa son secilen taraf, o da yoksa tarafsiz (notr gri). Delege: son ikon kendi renginde.
// Son ikon yoksa null: secici kendi varsayilan ikonuyla acilir ve rengi secili taraftan alir (placingPicker)
export function placingSpec(prev) {
  if (!canWrite()) {
    choice = null;
    const mine = isDelegate() ? myColor() : '';
    if (!mine || !prev) return prev;
    return { ...prev, ...partyColors({ color: mine }), ...(prev.border ? { border: '' } : {}) };
  }
  const card = liveCard();
  const fid = card ? card.factionId : lastParty();
  const seed = fid ? partyColors(cardById(fid)) : neutralColors();
  choice = { factionId: fid, seed };
  if (placing) placing.seed = seed;
  if (!prev && !card) return null;
  return { ...(prev || { key: 'zm:infantry' }), ...seed, ...(prev && prev.border ? { border: '' } : {}) };
}

// Ikon secicinin taraf secenekleri (icons.js openIconPicker opts). Delege: yalniz sabit renk (hicbir sey sorulmaz)
export function placingPicker() {
  if (!canWrite()) return isDelegate() ? { fixedColor: myColor() } : {};
  const sel = choice ? choice.factionId : lastParty();
  const see = seeRow();
  see.sync(sel);
  return {
    party: {
      list: () => armyCards().map((c) => ({ factionId: c.factionId, name: pick(c, 'name'), color: c.color, mark: c.mark })),
      selected: sel,
      onPick: (fid) => {
        const c = cardById(fid);
        choice = { factionId: c ? fid : '', seed: c ? partyColors(c) : neutralColors() };
        rememberParty(choice.factionId);
        see.sync(choice.factionId);
      },
      see: see.el,
      // SPEC-v37 2.5: hic ordulu taraf yoksa "Taraf ekle…" Taraflar penceresini acar; eklenen ordu secili gelir
      onAdd: async () => {
        const m = await import('./party-dialog.js');
        const r = await m.openPartyDialog();
        return r && r.faction && r.faction.id ? r.faction.id : '';
      },
    },
  };
}

// Yeni ikonun katmani (draw.js targetLayerId ile ayni sira); yoksa acilacak katman yalniz masaya gorunur
function layerNow() {
  const v = store.view();
  const active = store.activeLayerId ? v.layersById.get(store.activeLayerId) : null;
  return active && !active.locked ? active : v.layers.find((l) => !l.locked) || null;
}
// Katman gibi dogan birligi kim gorur: 'all', 'party' ya da ''
function seenByLayer(card) {
  const layer = layerNow();
  if (!layer) return '';
  const it = { type: 'marker', layerId: layer.id, visibility: { mode: 'inherit' } };
  if (effectiveVisibility(it, layer).mode === 'public') return 'all';
  const own = ownViewers(store.raw, card.factionId);
  const eyes = [...(store.raw.profiles || []).filter((p) => own.profiles.includes(p.id)), ...own.groups.map((g) => ({ id: '', role: 'delegate', groupIds: [g] }))];
  return eyes.length && eyes.every((p) => canSeeEntity(p, it, layer)) ? 'party' : '';
}

// Secicide taraf ciplerinin altindaki "Kimler görebilir?" satiri: hali yazar, tek tikla "Yalniz bu taraf" ve geri
function seeRow() {
  const text = el('span', { role: 'status' });
  let now = { fid: '', own: false };
  const flip = el('button.zm-force-more', { type: 'button', dataset: { field: 'party.see' }, onclick: () => {
    const { fid, own } = now;
    if (placing) { placing.vis = own ? 'layer' : 'party'; paintChip(); } else if (own) onlyOwn.delete(fid); else onlyOwn.add(fid);
    sync(fid);
  } });
  const row = el('p.zm-force-note.zm-party-see', { hidden: true }, text, ' ', flip);
  const sync = (fid) => {
    const card = cardById(fid);
    row.hidden = !card;
    if (!card) return;
    const can = !!placementVisibility(card);
    const own = can && visOf(fid) === 'party';
    const n = pick(card, 'name');
    const by = own ? '' : seenByLayer(card);
    text.textContent = own ? t('Kimler görebilir? Yalnız bu taraf: {n}', 'Who can see this? Only this party: {n}', { n })
      : !can ? t('Kimler görebilir? Katman gibi; bu tarafın girişi yok', 'Who can see this? Same as layer; this party has no sign-in')
        : by === 'all' ? t('Kimler görebilir? Katman gibi: herkes', 'Who can see this? Same as layer: everyone')
          : by ? t('Kimler görebilir? Katman gibi: {n} görür', 'Who can see this? Same as layer: {n} sees it', { n })
            : t('Kimler görebilir? Katman gibi: {n} görmez', 'Who can see this? Same as layer: {n} does not see it', { n });
    flip.hidden = !can;
    flip.textContent = own ? t('Katman gibi yap', 'Make it same as layer') : t('Yalnız bu taraf görsün', 'Show only to this party');
    now = { fid, own };
  };
  return { el: row, sync };
}

// Panelin "Degistir" dugmesiyle acilan secici (v37 inceleme D15): delegeye koyustaki gibi hicbir sey sorulmaz, renk kendi rengi
// (Gelismis: ozel renk satiri da yok). Kriz Masasi ve gozuyle bakis: secenek yok (undefined), secici bugunku gibi
export function changePicker() {
  return !canWrite() && isDelegate() ? { fixedColor: myColor() } : undefined;
}

// Konacak isaretin taraf alanlari. Secilen tarafla: factionId ve tarafin o anki rengi (secicide bilerek degisen renk kalir);
// "Birlik koy"da gorunurluk yalniz o taraf (masa degistirebilir). Tarafsiz: factionId yok, notr gri. Secim yoksa
// (delege, gozuyle bakis) yalniz { icon: spec }
export function placingItem(spec) {
  const ch = choice || (placing ? { factionId: placing.factionId, seed: placing.seed } : null);
  if (!ch) return { icon: spec };
  const { seed } = ch;
  const own = !!seed && COLOR_KEYS.some((k) => (spec[k] || '') !== (seed[k] || ''));
  const card = cardById(ch.factionId);
  if (!card) return { icon: own ? spec : { ...spec, ...neutralColors() } };
  const vis = visOf(card.factionId) === 'party' ? placementVisibility(card) : null;
  return {
    icon: own ? spec : { ...spec, ...partyColors(card) },
    factionId: card.factionId,
    ...(vis ? { visibility: vis } : {}),
  };
}

// Saklanan "son ikon" tarafin rengini tasimaz: sonraki olagan isaret eski rengiyle baslar
export function lastIconAfter(prev, spec) {
  if (!placing || !prev) return spec;
  const out = { ...spec };
  for (const k of COLOR_KEYS) if (prev[k] !== undefined) out[k] = prev[k];
  return out;
}

// Ilk "Birlik koy" katmani da acar: katman yalniz masaya gorunur ama birlik o tarafa aciktir (v24 duzeltme K10). Baglam yoksa
// ya da birlik katman gibi gorunecekse cagiranin metni
export function newLayerHint(plain) {
  const card = placing ? liveCard() : cardById(choice && choice.factionId);
  if (!card || visOf(card.factionId) !== 'party' || !placementVisibility(card)) return plain;
  return t('Katman yalnız size görünür; koyduğunuz birliği bu taraf da görür: {n}.', 'The layer is visible only to you; the unit you place is also seen by this party: {n}.', { n: pick(card, 'name') });
}

export function stopPlacing() {
  placing = null;
  choice = null;
  if (chip) chip.remove();
  chip = null;
}

function paintChip() {
  const card = liveCard();
  const host = document.getElementById('map-wrap');
  if (chip) chip.remove();
  chip = null;
  if (!card || !host) return;
  const who = [...card.accounts, ...card.alsoSees].map((a) => pick(a, 'name')).concat(card.accounts.length || card.alsoSees.length ? [] : card.groups.map((g) => pick(g, 'name')));
  let see;
  if (placementVisibility(card)) {
    see = el('select.input.sm', { 'aria-label': t('Kimler görebilir?', 'Who can see this?'), title: who.join(', ') },
      el('option', { value: 'party' }, t('Yalnız bu taraf görür', 'Only this party sees it')),
      el('option', { value: 'layer' }, t('Katman gibi', 'Same as layer')));
    see.value = placing.vis;
    see.addEventListener('change', () => { if (placing) placing.vis = see.value; });
  } else see = el('span.zm-place-see', {}, t('Girişi yok: katman gibi görünür', 'No sign-in: shown same as layer'));
  chip = el('div.zm-floatbar.zm-place-chip', { role: 'status' },
    cardBadge(card),
    el('span.zm-place-name', {}, t('{name} için birlik', 'Unit for {name}', { name: pick(card, 'name') })),
    see,
    el('button.icon-btn', {
      type: 'button', title: t('Birlik koymayı bitir', 'Stop placing units'), 'aria-label': t('Birlik koymayı bitir', 'Stop placing units'),
      onclick: () => { stopPlacing(); requestTool('select'); },
    }, '×'));
  host.append(chip);
}

// v49 P-8: tarafin ulkesi ekranda degilse harita oraya gider; birlik baska kitaya konmasin
const showHome = (factionId) => Promise.all([import('../army-cost.js'), import('../homeview.js')])
  .then(([A, H]) => { const owner = A.ownerOfParty(factionId); if (owner) H.showCountries([owner]); })
  .catch((e) => console.error('[birlik koy] ulkeye gidilemedi', e));

// Doner: baglam kuruldu mu
export function startPlacing(card) {
  if (!canWrite() || !card || !card.factionId) return false;
  stopPlacing();
  if (requestTool('marker') === false) return false;
  placing = { factionId: card.factionId, vis: 'party' };
  // klavyeyle: odak haritaya gecer, Enter haritanin ortasina koyar (draw.js)
  const mapBox = document.getElementById('map');
  if (mapBox && typeof mapBox.focus === 'function') mapBox.focus({ preventScroll: true });
  // telefonda harita gorunsun (bottombar.js ve battlefx.js ile ayni yol)
  if (window.matchMedia && window.matchMedia('(max-width: 720px)').matches) document.body.classList.add('left-collapsed');
  paintChip();
  showHome(card.factionId);
  return true;
}

// Kart dugmesi; ordusuz tarafta null
export function placeUnitButton(card) {
  if (!card || !card.army) return null;
  return markWrite(el('button.btn.sm', {
    type: 'button', dataset: { field: `act.placeUnit.${card.factionId}` },
    title: t('Haritaya bu tarafın renginde, yalnız bu tarafın gördüğü bir birlik koy', 'Put a unit on the map in this party\'s color, seen only by this party'),
    onclick: () => startPlacing(card),
  }, svgIcon('marker'), ` ${t('Birlik koy', 'Place unit')}`));
}

// SPEC-v25 5.6: kart dugmesi; yer secme kipi command-actions.js'te (tembel yuklenir: bu modulu draw.js de alir)
export function placeCommandButton(card) {
  if (!card || !card.army) return null;
  return markWrite(el('button.btn.sm', {
    type: 'button', dataset: { field: `act.placeCommand.${card.factionId}` },
    title: t('Haritaya bu tarafın komutanlığını (HQ) koy', 'Put a command (HQ) of this party on the map'),
    onclick: () => { if (canWrite()) import('../command-actions.js').then((m) => { m.startPlaceCommand({ factionId: card.factionId }); showHome(card.factionId); }); },
  }, svgIcon('flag'), ` ${t('Komutanlık koy', 'Place a command')}`));
}

// draw.js initDraw bir kez baglar
export function bindPlacing(deps) {
  requestTool = deps.requestTool;
  if (bound) return;
  bound = true;
  // gozuyle bakis, sunum ve onizleme araci 'select' yapar (store.js): baglam orada da biter
  store.on('tool', ({ tool }) => { if (tool !== 'marker') stopPlacing(); });
  store.on('change', (d) => {
    if (!placing || (d && d.meta)) return;
    if (!liveCard()) { stopPlacing(); return; }
    if (!d || d.full || d.war || d.profiles || d.groups) paintChip();
  });
}
