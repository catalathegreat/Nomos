// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v17 B: tur oynaticisi (serit, klavye, yukleme, hata). Yalniz Kriz
// Masasi; roundplay-entry.js bir dugmeye basilinca import() ile yukler. Zararsiz arayuz kodu.
// - Tur icerigi GET /api/sessions/:sid/rounds/:rid ile gelir (Authorization basligi; jeton adrese yazilmaz). Tur listesi
//   var olan snapshot:list ile (salt okunur op). Oynatici hicbir sey yazmaz, delegeye hicbir sey gitmez, yalniz acildigi
//   sekmede gorunur (K-16).
// - Gosterim store.setPreview ile: harita tura gore cizilir, canli yamalar raw'a yazilmaya devam eder. Son adim "Simdi"
//   (canli durum, yine salt okunur). Bellekte en cok 3 tur (LRU); cikista bosaltilir.
// - Serit metni ve ekran okuyucu duyurusu roundplay-core.js stripText'ten: sunumda tur adi hic gecmez (K-3).
// - Klavye: sol/sag ok, PageUp/PageDown (sunum kumandasi), Home, End, Esc. Esc sirasi: acik pencere > sunum karti/QR >
//   acik menu > oynatici > sunum kipi (present.js once tuketir, main.js defaultPrevented'a bakar).
// - Silinen ya da bozuk tur adimi atlanir ve bildirilir; baglanti hatasinda "Yeniden dene".
import { el, clear } from './ui.js';
import { svgIcon } from './map.js';
import { op, loadAuth } from './api.js';
import { t, errorText } from '/shared/i18n.js';
import { mapSame, withPointName } from '/shared/given-names.js';
import { playlist, stripText, stripStatusText, gotoOptions, dateText, keyAction, createRoundCache, nextIndex, planLift, NOW_KEY } from './roundplay-core.js';

const P = {
  open: false,
  store: null,
  opener: null,
  steps: [],
  skipped: 0,
  idx: 0,
  dir: 1,
  cache: createRoundCache(),
  bad: new Set(),
  gone: new Set(), // baska sekmede silinen (gosterilirken bellekte kalan) turlar; ayrilinca listeden duser (R2-3)
  autoCollapsed: false, // dar ekranda sol cekmeceyi oynatici kapatti (cikista geri acilir; R2-2, R3-2)
  seq: 0,
  ctrl: null,
  prefetching: '',
  msg: '',
  retry: null,
  loading: false,
  lastLogT: 0,
  offs: [],
  // olcum (tarayici kabulu): son adim gecisinin ve son yuklemenin suresi (ms)
  timings: { stepMs: 0, loadMs: 0, steps: 0 },
  dom: null,
  lift: null,
};

const presenting = () => !!(P.store && P.store.isPresenting());

// ---------------------------------------------------------------- sunucu

async function fetchRound(id, signal) {
  const s = P.store.raw.session;
  const token = loadAuth()?.token || '';
  const url = `/api/sessions/${encodeURIComponent(s.id)}/rounds/${encodeURIComponent(id)}`;
  let res;
  try {
    res = await fetch(url, { headers: { Accept: 'application/json', Authorization: `Bearer ${token}` }, cache: 'no-store', signal });
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    const err = new Error(t('Bağlantı yok; bu kayıt yüklenemedi', 'No connection; this save point could not be loaded'));
    err.status = 0;
    throw err;
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || !body.round || !body.round.data) {
    const err = new Error(body && body.error ? errorText(body) : t('Sunucu hatası ({s})', 'Server error ({s})', { s: res.status }));
    err.status = res.status;
    throw err;
  }
  return body.round;
}

async function loadList() {
  const r = await op('snapshot:list', {});
  const list = mapSame((r && r.snapshots) || [], withPointName);
  const pl = playlist(list);
  P.skipped = pl.skipped;
  return pl.steps;
}

// ---------------------------------------------------------------- serit

function build() {
  const title = el('span.zm-rp-title');
  const badge = el('span.zm-rp-badge', {}, t('Salt okunur önizleme', 'Read-only preview'));
  const date = el('span.zm-rp-date');
  const note = el('span.zm-rp-note');
  const msg = el('span.zm-rp-msg', { hidden: true });
  const retry = el('button.btn.sm.zm-rp-retry', { type: 'button', hidden: true, onclick: () => go(P.idx, P.dir) }, t('Yeniden dene', 'Try again'));
  const prev = el('button.btn.zm-rp-prev', { type: 'button', onclick: () => step(-1) }, svgIcon('caretRight', 'zm-rp-flip'), el('span.zm-rp-lbl', {}, t('Önceki', 'Previous')));
  const next = el('button.btn.zm-rp-next', { type: 'button', onclick: () => step(1) }, el('span.zm-rp-lbl', {}, t('Sonraki', 'Next')), svgIcon('caretRight'));
  const gotoId = 'zm-rp-goto';
  const goto = el('select.zm-rp-goto', { id: gotoId, onchange: () => { const i = P.steps.findIndex((s) => s.key === goto.value); if (i >= 0) go(i, i >= P.idx ? 1 : -1); } });
  const gotoLabel = el('label.zm-rp-goto-lbl', { for: gotoId }, t('Kayda git', 'Go to save point'));
  const exit = el('button.btn.zm-rp-exit', { type: 'button', onclick: () => close() }, svgIcon('x'), el('span.zm-rp-lbl', {}, t('Çık', 'Exit')));
  const live = el('div.sr-only.zm-rp-live', { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const root = el('div#round-player.zm-noprint', { role: 'region', 'aria-label': t('Kayıt oynatıcısı', 'Save point player') },
    el('div.zm-rp-info', {}, badge, title, date),
    el('div.zm-rp-sub', {}, note, msg, retry),
    el('div.zm-rp-controls', {}, prev, next, el('span.zm-rp-goto-box', {}, gotoLabel, goto), exit),
    live);
  P.dom = { root, title, badge, date, note, msg, retry, prev, next, goto, exit, live };
  const wrap = document.getElementById('map-wrap') || document.body;
  wrap.append(root);
  watchLift(wrap, root);
}

// v17 duzeltme R3-1: serit haritanin alt kosesindeki denetimlerin (lejant, yakinlastirma, olcek, telefonda arac cubugu)
// ustune binmesin. Yalniz seridin gercekten ortecegi (yatayda kesisen ve seridin ustune tasan) gruplar seridin
// yuksekligi kadar yukari kaydirilir (CSS translate; bottom kurallarina dokunulmaz). Genis ekranda cakisma yoksa
// hicbir sey kaymaz.
// v17 son dogrulama Y-1: yeni yer roundplay-core.js planLift'ten; sag ust denetimlerle (altlik dugmesi) ve birbiriyle
// kesismez. Kisa ekranda dikey grup sigmazsa Leaflet kose grubu satir kipine (.zm-rp-liftrow) gecer.
const LIFT_TARGETS = ['.leaflet-bottom.leaflet-left', '.leaflet-bottom.leaflet-right', ':scope > #toolbar', ':scope > .zm-floatbar'];
const LIFT_ROW = new Set(['.leaflet-bottom.leaflet-left', '.leaflet-bottom.leaflet-right']);
const LIFT_OBSTACLES = [':scope > #basemap-container', ':scope > .zm-gamedate', '.leaflet-top.leaflet-left', '.leaflet-top.leaflet-right'];
function watchLift(wrap, strip) {
  const run = () => layoutLift(wrap, strip);
  P.lift = { wrap, run, ro: null };
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => run());
    ro.observe(strip);
    ro.observe(wrap);
    for (const sel of LIFT_TARGETS) { const n = wrap.querySelector(sel); if (n) ro.observe(n); }
    P.lift.ro = ro;
  }
  globalThis.addEventListener('resize', run);
  run();
}

function layoutLift(wrap, strip) {
  if (!strip.isConnected) return;
  const box = (n) => { const r = n.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
  const sr = box(strip);
  const wr = box(wrap);
  wrap.style.setProperty('--rp-lift', `${Math.round(sr.bottom - sr.top + (wr.bottom - sr.bottom) + 8)}px`);
  // olcum kaydirmasiz ve satir kipsiz yerlerde (ayni karede; boyama olmaz); satir kipindeki boyut ayrica olculur
  const nodes = [];
  for (const sel of LIFT_TARGETS) {
    const n = wrap.querySelector(sel);
    if (!n) continue;
    n.classList.remove('zm-rp-lift', 'zm-rp-liftrow');
    n.style.removeProperty('--rp-shift');
    nodes.push({ sel, n });
  }
  const targets = nodes.map(({ sel, n }) => {
    const t = { key: sel, rect: box(n) };
    if (LIFT_ROW.has(sel)) {
      n.classList.add('zm-rp-liftrow');
      t.rowRect = box(n);
      n.classList.remove('zm-rp-liftrow');
    }
    return t;
  });
  const obstacles = [];
  for (const sel of LIFT_OBSTACLES) for (const n of wrap.querySelectorAll(sel)) obstacles.push(box(n));
  const plan = planLift({ wrap: wr, strip: sr, targets, obstacles, gap: 8 });
  for (const { sel, n } of nodes) {
    const p = plan[sel];
    if (!p || !p.shift) continue;
    n.style.setProperty('--rp-shift', `${p.shift}px`);
    n.classList.add('zm-rp-lift');
    if (p.row) n.classList.add('zm-rp-liftrow');
  }
}

function unwatchLift() {
  const l = P.lift;
  if (!l) return;
  P.lift = null;
  if (l.ro) { try { l.ro.disconnect(); } catch { /* yok */ } }
  globalThis.removeEventListener('resize', l.run);
  l.wrap.style.removeProperty('--rp-lift');
  for (const n of l.wrap.querySelectorAll('.zm-rp-lift, .zm-rp-liftrow')) {
    n.classList.remove('zm-rp-lift', 'zm-rp-liftrow');
    n.style.removeProperty('--rp-shift');
  }
}

function position() {
  const rounds = P.steps.length - 1;
  const cur = P.steps[P.idx];
  return { round: cur ? cur.round : null, n: Math.min(P.idx + 1, rounds), m: rounds };
}

function render() {
  const d = P.dom;
  if (!d) return;
  const hadFocus = d.root.contains(document.activeElement);
  const { round, n, m } = position();
  const pres = presenting();
  const text = stripStatusText(stripText(round, { presenting: pres, n, m }), { loading: P.loading, failed: !!P.retry });
  d.title.textContent = text;
  d.title.title = text;
  const cur = P.steps[P.idx];
  const data = cur && cur.round ? P.cache.get(cur.key) : null;
  d.date.textContent = cur && cur.round ? (data ? dateText(data) : '') : dateText(null, P.store.raw.session);
  const notes = [t('Bültenler kayıt noktalarına girmez', 'Bulletins are not stored in save points')];
  if (P.skipped > 0) notes.push(t('{n} kaydın dosyası olmadığı için atlandı', '{n} save point(s) skipped because the file is missing', { n: P.skipped }));
  d.note.textContent = notes.join(' · ');
  d.msg.hidden = !P.msg;
  d.msg.textContent = P.msg;
  d.retry.hidden = !P.retry;
  d.prev.disabled = nextIndex(P.steps, P.idx, -1, P.bad) < 0;
  d.next.disabled = nextIndex(P.steps, P.idx, 1, P.bad) < 0;
  // "Tura git": sunumda numara (K-3)
  const opts = gotoOptions(P.steps, { presenting: pres });
  const sig = JSON.stringify(opts) + [...P.bad].join(',');
  if (d.goto.dataset.sig !== sig) {
    clear(d.goto);
    for (const o of opts) d.goto.append(el('option', { value: o.value, disabled: P.bad.has(o.value) }, o.label));
    d.goto.dataset.sig = sig;
  }
  if (cur) d.goto.value = cur.key;
  // odaktaki dugme pasiflestiyse (son adimda Sonraki) odak seritte kalir
  if (hadFocus && !d.root.contains(document.activeElement)) focusStrip();
}

function announce(extra = '') {
  const d = P.dom;
  if (!d) return;
  const { round, n, m } = position();
  const text = stripText(round, { presenting: presenting(), n, m });
  const said = stripStatusText(text, { failed: !!P.retry });
  d.live.textContent = '';
  setTimeout(() => { if (P.dom === d) d.live.textContent = extra ? `${said}. ${extra}` : said; }, 30);
}

// ---------------------------------------------------------------- adimlar

function step(dir) {
  const j = nextIndex(P.steps, P.idx, dir, P.bad);
  if (j >= 0) go(j, dir);
}

async function go(i, dir = 1) {
  if (!P.open) return;
  let target = P.steps[i];
  if (!target) return;
  // v17 duzeltme R2-3: baska sekmede silinen tur gosterilirken listede kalir; ondan ayrilinca duser
  const leaving = P.steps[P.idx];
  if (leaving && leaving !== target && P.gone.has(leaving.key)) {
    P.steps = P.steps.filter((s) => s !== leaving);
    P.gone.delete(leaving.key);
    P.bad.delete(leaving.key);
    P.cache.delete(leaving.key);
    i = P.steps.indexOf(target);
    target = P.steps[i];
  }
  P.idx = i;
  P.dir = dir;
  P.msg = '';
  P.retry = null;
  const seq = ++P.seq;
  if (P.ctrl) { P.ctrl.abort(); P.ctrl = null; }
  if (!target.round) {
    P.loading = false;
    show(NOW_KEY, null);
    return;
  }
  let data = P.cache.get(target.key);
  if (!data) {
    P.loading = true;
    render();
    // ok tusu basili tutulursa serit aninda guncellenir, istek durulunca gider (dakikada 60 sinirina takilmasin)
    await new Promise((r) => { setTimeout(r, 150); });
    if (seq !== P.seq || !P.open) return;
    const ctrl = new AbortController();
    P.ctrl = ctrl;
    const t0 = performance.now();
    try {
      const round = await fetchRound(target.key, ctrl.signal);
      data = round.data;
      P.cache.set(target.key, data);
      P.timings.loadMs = Math.round(performance.now() - t0);
    } catch (e) {
      if (seq !== P.seq || !P.open || (e && e.name === 'AbortError')) return;
      P.loading = false;
      if (e.status === 404 || e.status === 413) {
        // silinmis, bozuk ya da cok buyuk tur: adim atlanir ve bildirilir
        P.bad.add(target.key);
        const why = e.status === 413 ? e.message : t('Bu kaydın dosyası yok ya da bozuk; atlandı', "This save point's file is missing or damaged; skipped");
        const j = nextIndex(P.steps, i, dir, P.bad);
        const k = j >= 0 ? j : nextIndex(P.steps, i, -dir, P.bad);
        if (k >= 0) { await go(k, j >= 0 ? dir : -dir); P.msg = why; render(); announce(why); return; }
        P.msg = why;
        render();
        announce(why);
        return;
      }
      P.msg = e.message || t('Bu kayıt yüklenemedi', 'This save point could not be loaded');
      P.retry = true;
      render();
      announce(P.msg);
      return;
    } finally {
      if (P.ctrl === ctrl) P.ctrl = null;
    }
    if (seq !== P.seq || !P.open) return;
  }
  P.loading = false;
  show(target.key, data);
  prefetch(nextIndex(P.steps, i, dir, P.bad));
}

// Odak seritte: Sonraki, son adimda Onceki, o da yoksa Cik (pasif dugme odak alamaz)
function focusStrip() {
  const d = P.dom;
  if (!d) return;
  const target = [d.next, d.prev, d.exit].find((b) => b && !b.disabled);
  if (target) { try { target.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }
}

function show(key, data) {
  const t0 = performance.now();
  P.store.setPreview({ key, data });
  P.timings.stepMs = Math.round(performance.now() - t0);
  P.timings.steps += 1;
  render();
  announce();
}

// Oynatma yonundeki sonraki tur arkada yuklenir (ayni anda tek on yukleme)
async function prefetch(j) {
  const s = P.steps[j];
  if (!s || !s.round || P.cache.has(s.key) || P.bad.has(s.key) || P.prefetching) return;
  P.prefetching = s.key;
  try {
    const round = await fetchRound(s.key);
    if (P.open) P.cache.set(s.key, round.data);
  } catch { /* adima gelince yeniden denenir ya da atlanir */ } finally {
    P.prefetching = '';
  }
}

// Baska sekme tur sildi, kaydetti ya da adlandirdi: liste yenilenir. Gosterilen tur silindiyse bellekteki veriyle
// gorunmeye devam eder ve bildirilir; ondan ayrilinca listeden duser.
async function reloadList() {
  if (!P.open) return;
  let steps;
  try { steps = await loadList(); } catch { return; }
  if (!P.open) return;
  const cur = P.steps[P.idx];
  let idx = steps.findIndex((s) => s.key === (cur && cur.key));
  if (idx < 0 && cur && cur.round) {
    const at = (x) => (Number.isFinite(x.createdAt) ? x.createdAt : 0);
    const pos = steps.findIndex((s) => !s.round || at(s.round) > at(cur.round));
    steps.splice(pos < 0 ? steps.length - 1 : pos, 0, cur);
    idx = steps.indexOf(cur);
    P.bad.add(cur.key);
    P.gone.add(cur.key);
    P.msg = t('Bu kayıt başka bir sekmede silindi', 'This save point was deleted in another tab');
    announce(P.msg);
  }
  P.steps = steps;
  P.idx = idx < 0 ? steps.length - 1 : idx;
  for (const k of P.cache.keys()) if (!steps.some((s) => s.key === k)) P.cache.delete(k);
  render();
}

// ---------------------------------------------------------------- klavye

// v17 duzeltme R2-1, R3-3: hesap menusu (.menu-pop) ve sag tik menusu (.zm-cmenu) acikken tuslar menunundur (Esc
// yalniz menuyu kapatir; Home/End yalniz menude gezer)
function menuOpen() {
  return !!document.querySelector('.menu-pop, .zm-cmenu');
}

function onKey(e) {
  if (!P.open || e.defaultPrevented) return;
  if (document.querySelector('.modal-backdrop')) return;
  const act = keyAction(e);
  if (!act) return;
  if (menuOpen()) return;
  if (document.body.classList.contains('zm-printing')) return;
  e.preventDefault();
  e.stopPropagation();
  if (act === 'prev') step(-1);
  else if (act === 'next') step(1);
  else if (act === 'first') { const j = nextIndex(P.steps, -1, 1, P.bad); if (j >= 0) go(j, 1); }
  else if (act === 'last') go(P.steps.length - 1, 1);
  else if (act === 'exit') close();
}

// ---------------------------------------------------------------- ac ve kapa

function subscribe() {
  const s = P.store;
  P.offs.push(
    s.on('preview', (p) => { if (!p && P.open) close({ fromStore: true }); }),
    s.on('presenting', () => { render(); announce(); }),
    s.on('change', (d) => {
      if (!P.open) return;
      const cur = P.steps[P.idx];
      if (cur && !cur.round && d && d.session && P.dom) render(); // "Simdi" adiminda canli tarih
      if (d && d.full) { reloadList(); return; } // tam durum (tura geri don, yeniden baglanti) d.log tasimaz (R2-3)
      if (!d || !d.log) return;
      const fresh = (s.raw.log || []).filter((e) => Number(e.t) > P.lastLogT);
      P.lastLogT = Math.max(P.lastLogT, ...(s.raw.log || []).map((e) => Number(e.t) || 0));
      if (fresh.some((e) => String(e.action || '').startsWith('snapshot'))) reloadList();
    }),
  );
  document.addEventListener('keydown', onKey, true);
}

export async function openRoundPlayer({ store, startId = '', opener = null } = {}) {
  if (!store || !store.isAdmin() || store.isOtherEye()) return;
  if (P.open) {
    P.opener = opener || P.opener;
    if (startId) { const i = P.steps.findIndex((s) => s.key === startId); if (i >= 0) go(i, i >= P.idx ? 1 : -1); }
    focusStrip();
    return;
  }
  P.open = true;
  P.store = store;
  P.opener = opener;
  P.steps = [{ key: NOW_KEY, round: null }];
  P.idx = 0;
  P.bad = new Set();
  P.gone = new Set();
  P.cache.clear();
  P.msg = '';
  P.retry = null;
  P.lastLogT = Math.max(0, ...(store.raw.log || []).map((e) => Number(e.t) || 0));
  P.timings = { stepMs: 0, loadMs: 0, steps: 0 };
  build();
  document.body.classList.add('round-preview');
  // v17 duzeltme R2-2, R3-2: telefonda sol cekmece seridin ve haritanin ustunde kalmasin
  P.autoCollapsed = false;
  if (narrowScreen() && !document.body.classList.contains('left-collapsed')) {
    document.body.classList.add('left-collapsed');
    P.autoCollapsed = true;
  }
  subscribe();
  P.loading = true;
  render();
  try {
    P.steps = await loadList();
  } catch (e) {
    if (!P.open) return;
    P.loading = false;
    P.msg = t('Kayıt noktaları yüklenemedi: {m}', 'Save points could not be loaded: {m}', { m: errorText(e && e.body ? e.body : { error: e && e.message }) });
    render();
    return;
  }
  if (!P.open) return;
  const start = startId ? P.steps.findIndex((s) => s.key === startId) : 0;
  await go(start >= 0 ? start : 0, 1);
  // acilista odak seride (odak bu arada baska bir ogeye tasinmadiysa)
  const a = document.activeElement;
  if (P.dom && (P.autoCollapsed || !a || a === document.body || a === P.opener || P.dom.root.contains(a))) focusStrip();
}

function narrowScreen() {
  try { return !!(globalThis.matchMedia && globalThis.matchMedia('(max-width: 720px)').matches); } catch { return false; }
}

export function closeRoundPlayer() {
  close();
}

function close({ fromStore = false } = {}) {
  if (!P.open) return;
  P.open = false;
  P.seq += 1;
  if (P.ctrl) { P.ctrl.abort(); P.ctrl = null; }
  for (const off of P.offs) { try { off(); } catch { /* yok */ } }
  P.offs = [];
  document.removeEventListener('keydown', onKey, true);
  const hadFocus = P.dom && P.dom.root.contains(document.activeElement);
  unwatchLift();
  if (P.dom) P.dom.root.remove();
  P.dom = null;
  document.body.classList.remove('round-preview');
  P.cache.clear();
  P.bad.clear();
  P.gone.clear();
  // cekmeceyi oynatici kapattiysa geri acilir: odak acan dugmeye (cekmecede) donebilsin
  if (P.autoCollapsed) document.body.classList.remove('left-collapsed');
  P.autoCollapsed = false;
  if (!fromStore) P.store.setPreview(null);
  // odak acan dugmeye (panel yeniden cizilse de ayni dugum DOM'da kalir); o yoksa hesap dugmesine
  const target = P.opener && P.opener.isConnected ? P.opener : document.querySelector('#user-container button, #user-menu button');
  if ((hadFocus || document.activeElement === document.body) && target) {
    setTimeout(() => { try { target.focus({ preventScroll: true }); } catch { /* odak verilemedi */ } }, 0);
  }
}

// Yalniz testler ve tarayici kabulu icin
export function roundPlayerState() {
  return {
    open: P.open, idx: P.idx, keys: P.steps.map((s) => s.key), bad: [...P.bad], cached: P.cache.keys(), msg: P.msg,
    loading: P.loading, timings: { ...P.timings }, text: P.dom ? P.dom.title.textContent : '',
  };
}
