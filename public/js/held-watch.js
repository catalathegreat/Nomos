// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Isgal altindaki iller (docs/SPEC-v46.md 2). Kriz Masasi listeyi sunucudan
// alir (GET gov-held; il agirliklari orada durur) ve motora baglar; oteki izleyici yalniz kendi ulkesinin kopyasinda yazani okur (card.held).
// Haritadaki isaretler (held-map.js) ilk il isgal edilince iner. Hicbir sey yazmaz.
import { store } from './store.js';
import { api } from './api.js';
import { bring } from './late.js';
import { dropToast } from './ui.js';
import { setHeldLegend } from './legend.js';
import { ownerName } from './gov-names.js';
import { pick } from '/shared/i18n.js';

const WAIT_MS = 150;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const previewing = () => !!(store.isPreviewing && store.isPreviewing());
const desk = () => store.isAdmin() && !(store.isOtherEye && store.isOtherEye()) && !previewing();

let rows = []; // Kriz Masasi: shared/world-inputs.js heldRows satirlari
let sig = '[]';
let timer = 0;
let seq = 0;
let linked = false;
let told = false; // ilk listeden sonra masaya haber verilir
let map = null;

export const heldRowsNow = () => (store.isAdmin() && !previewing() ? rows : []);
export const heldRow = (code) => (desk() ? rows.find((r) => r.code === code) || null : null);

// Izleyicinin gordugu isgal: il -> { owner, holder, by? } (bilmedigi taraf ''; by: tutanin gordugu renk etiketinin adi). Ayni ili iki ulkenin parcasinda da tutulabilir: ilki yeter
export function heldSeen() {
  const out = new Map();
  const put = (code, x) => { if (!out.has(code)) out.set(code, x); };
  if (desk()) for (const r of rows) { if (!r.doubt) put(r.code, { owner: r.owner, holder: r.holder }); }
  else if (!previewing()) {
    for (const [id, card] of Object.entries(store.view().govs || {})) {
      if (!isObj(card) || !isObj(card.held)) continue;
      const tag = (c) => ((store.view().palette || []).find((x) => x.id === (card.held.by || {})[c]));
      for (const c of card.held.lost || []) put(c, { owner: id, holder: '', by: pick(tag(c), 'name') });
      for (const c of card.held.held || []) put(c, { owner: '', holder: id });
    }
  }
  return out;
}

// Isgal olabilir mi: yeni kurallari acik bir kart ve dusman ya da ateskesteki iki taraf (shared/world-inputs.js sidesOf)
export function heldPossible(raw) {
  return !!raw && isObj(raw.govs) && isObj(raw.relations) && Object.values(raw.relations).some((r) => r === 'hostile' || r === 'ceasefire')
    && Object.values(raw.govs).some((c) => isObj(c) && isObj(c.model) && isObj(c.model.anc) && c.model.anc.up === 1);
}

let drawn = null; // held-map.js
let shown = '';
async function draw() {
  const seen = heldSeen();
  const key = JSON.stringify([...seen]);
  if (key === shown || (!seen.size && !drawn)) return;
  shown = key;
  setHeldLegend(seen.size > 0);
  if (!drawn) drawn = bring(() => import('./held-map.js')).catch((e) => { console.error('[isgal] harita', e); drawn = null; shown = ''; return null; });
  const m = await drawn;
  if (m && map) m.drawHeld(map, heldSeen());
}

// Masa birligi tasirken ilin dustugunu haritanin baska yerinde de okur; delegeye ayni haberi eco-notify.js verir
function tell(was, next) {
  const name = (r) => (r.holder ? ownerName(r.holder) : ((store.raw.factions || []).find((f) => f.id === r.party) || {}).name || '');
  const at = (list, on) => new Map(list.filter((r) => !r.doubt && (on ? r.lost : r.party)).map((r) => [r.code, r]));
  const [a, b, a0, b0] = [at(was, true), at(next, true), at(was), at(next)];
  const row = (r) => [r.code, r.owner, name(r)];
  const ov = (store.raw && store.raw.countries) || {};
  // SPEC-v49 P-1: kimsenin tutmadigi ilde eksik goren delegasyon; isgal haberi degildir
  const sure = new Set(was.flatMap((r) => (r.doubt || []).map((x) => `${r.code} ${x.id}`)));
  const doubt = next.flatMap((r) => (r.doubt || []).filter((x) => !sure.has(`${r.code} ${x.id}`)).map((x) => ({ code: r.code, owner: r.owner, ...x })));
  const diff = { moved: [], held: [], doubt, lost: [...b.values()].filter((r) => (a.get(r.code) || {}).owner !== r.owner).map(row),
    // delegasyon birligi gormuyor: kayip islenmez, masa yine de isgali okur
    unseen: [...b0.values()].filter((r) => !r.lost && !a0.has(r.code)).map(row),
    freed: [...a0.values()].filter((r) => !b0.has(r.code) && !b.has(r.code) && [undefined, '', r.owner].includes((ov[r.code] || {}).owner)).map(row) }; // el degistirdiyse isgal onunla biter
  if (!diff.lost.length) dropToast('land'); // biten isgalin haberi ekranda kalmaz
  if (diff.lost.length || diff.unseen.length || diff.freed.length || doubt.length) bring(() => import('./land-news.js')).then((m) => m.tellLand(diff)).catch((e) => console.error('[toprak haberi]', e));
}

function publish(next) {
  const s = JSON.stringify(next);
  const was = rows;
  const news = told;
  told = true;
  if (s !== sig) {
    sig = s;
    rows = next;
    if (news) tell(was, next);
    store.emit('siege'); // ulke penceresi, ikon ve il paneli ayni olayla tazelenir
  }
  draw();
}

async function compute() {
  timer = 0;
  if (!store.isAdmin() || previewing()) { told = false; draw(); return; }
  if (!heldPossible(store.raw)) { publish([]); return; }
  if (!linked) {
    linked = true;
    (await import('/shared/world-inputs.js')).linkLandHeld(heldRowsNow);
  }
  const mine = ++seq;
  try {
    const { held } = await api.govHeld();
    if (mine === seq) publish(Array.isArray(held) ? held : []);
  } catch { draw(); } // baglanti yok: son bilinen liste kalir
}
const schedule = () => { if (!timer) timer = setTimeout(compute, WAIT_MS); };

// Testler: beklemeden
export function flushHeld() { if (timer) clearTimeout(timer); return compute(); }

export function initHeldWatch(c) {
  if (!c || !c.store) return;
  map = c.map || null;
  store.on('change', (d) => { if (d && (d.full || d.preview)) told = false; if (!d || !d.meta) schedule(); });
  for (const e of ['viewAs', 'preview', 'connection']) store.on(e, schedule);
  schedule();
}
export const init = initHeldWatch;
