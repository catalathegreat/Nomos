// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Isgal ve abluka izleyicisi (docs/SPEC-v41.md 4.5, 4.6): Kriz
// Masasinin ekraninda hangi tesisin isgal ya da abluka altinda oldugunu ortak hesaptan (shared/world-inputs.js siegeOf) bulur ve
// rozetlere, ikon paneline ve ulke penceresine verir (gov-model.js setSiege). Yalniz okur; hicbir sey yazmaz. Delege kendi kopyasindaki
// economyView.state'i okur, burada hesap yapilmaz. Motor yalniz gerektiginde yuklenir (bagli ekonomisi acik ulkenin tesisi ve dusman
// iliski varsa).
import { store } from './store.js';
import * as M from './gov-model.js';
import { refreshEcoBadges } from './render.js';
import { loadFxLib } from './fx-text.js';

const WAIT_MS = 120;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Hesaba gerek var mi: capasi yazilmis bagli kartin tesisi ve en az bir dusman ya da ateskes iliskisi (ateskeste isgal surer)
export function siegePossible(raw) {
  if (!raw || !isObj(raw.govs) || !isObj(raw.relations) || !Object.values(raw.relations).some((r) => r === 'hostile' || r === 'ceasefire')) return false;
  const owners = new Set(Object.entries(raw.govs).filter(([, c]) => isObj(c) && isObj(c.model) && isObj(c.model.anc) && Number.isFinite(c.model.anc.army)).map(([id]) => id));
  return owners.size > 0 && (raw.items || []).some((it) => it && it.type === 'marker' && isObj(it.economy) && owners.has(it.economy.owner));
}

const desk = () => store.isAdmin() && !store.isViewingAs() && !(typeof store.isPreviewing === 'function' && store.isPreviewing());
let timer = 0;
let engine = null; // worldInputs
let sig = '';
let first = true; // acilistaki ilk hesap: zaten suren abluka "yeni oldu" diye bildirilmez (eco-notify.js tabanini yeniler)

function publish(siege) {
  const next = siege ? JSON.stringify([[...siege.map].sort(), siege.hidden, ...(siege.doubt && siege.doubt.size ? [[...siege.doubt]] : [])]) : '';
  const same = next === sig;
  sig = next;
  M.setSiege(siege);
  if (same) return;
  refreshEcoBadges();
  store.emit('siege');
}
function opened() {
  if (first) store.emit('siegeLoad');
  first = false;
}

async function compute() {
  timer = 0;
  if (!desk() || !siegePossible(store.raw)) { publish(null); opened(); return; }
  if (!engine) {
    if (!(await loadFxLib())) return; // ulke adlari (tarafin ulkesi) ve motor
    engine = (await import('/shared/world-inputs.js')).worldInputs;
    if (!desk()) { publish(null); return; }
  }
  try { publish(engine(store.raw).siege); } catch (e) { console.error('[isgal]', e); publish(null); }
  opened();
}

function schedule() {
  if (!timer) timer = setTimeout(compute, WAIT_MS);
}

// Testler: beklemeden hesaplar
export function flushSiege() { if (timer) clearTimeout(timer); return compute(); }

// Baglamsiz cagri hicbir sey kurmaz (test ve modul kaydi)
export function initSiegeWatch(c) {
  if (!c || !c.store) return;
  store.on('change', (d) => { if (!d || !d.meta) schedule(); });
  store.on('viewAs', schedule);
  store.on('preview', schedule);
  schedule();
}
export const init = initSiegeWatch;
