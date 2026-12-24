// Haritayi yazdir (SPEC-v14 6). Kurgusal Model BM kriz haritasi; zararsiz arayuz kodu. Sunucuya hicbir sey yazmaz.
// Yaklasim: hazirlik kipi + window.print(). body.zm-printing sabit A4 yatay yaprak kurar (print.css, 277 x 190 mm);
// harita yeniden boyutlanir, yalniz yuklenmekte olan doseme katmanlari ve iki kare beklenir, sonra basilir. Donus
// afterprint, matchMedia('print') degisimi ya da "Kapat" dugmesinden ilki ile olur.
// Gizlilik: delege ve gozlemci zaten suzulmus durumu gorur. Kriz Masasinin varsayilani "Herkese acik gorunum"dur ve
// ayri suzgec yazilmaz: gecici store.setPresenting(true) mevcut PUBLIC_VIEWER suzgecini kullanir. Sira: zm-printing
// sinifi setPresenting(true)'dan ONCE konur (present.js sinifi gorunce kendi ogelerini kurmaz), donuste en son kalkar.
// "Tam gorunum" secilirse kagida zorunlu "GIZLI OGELER DAHIL" satiri basilir.
// present.js yalniz body.zm-printing sinifina bakar, bu dosyayi ice aktarmaz.
import { store } from './store.js';
import { el, toast, modal } from './ui.js';
import { getMap, setBasemap } from './map.js';
import { gameDateOf, conditionsText, fmtGameDate } from './gamedate.js';
import { legendEntries } from './legend.js';
import { isFxPlaying } from './battlefx.js';
import { t, pick } from '/shared/i18n.js';

const LS_LIGHT_BASE = 'zorby.print.lightBase';
// doseme bekleme ust siniri: salonda beklemek bos kareden daha kotu
export const PRINT_WAIT_MS = 6000;
// kagit lejantinda en fazla satir; fazlasi "+n taraf daha" (SPEC-v38: lejant yalniz taraflar)
export const PRINT_LEGEND_MAX = 24;

// ---------------------------------------------------------------- saf yardimcilar

// Koyu altligin acik esi (map.js BASEMAPS anahtarlari). Uydu ve zaten acik altlik: null (dokunulmaz).
const DARK_TO_LIGHT = {
  'political-dark': 'political-light',
  'carto-dark': 'esri-light',
  'carto-dark-nolabels': 'carto-light-nolabels',
  'offline-dark': 'offline-light',
};
export function darkToLight(key) {
  return Object.prototype.hasOwnProperty.call(DARK_TO_LIGHT, key) ? DARK_TO_LIGHT[key] : null;
}

const pad2 = (n) => String(n).padStart(2, '0');
// gercek saat, oyun tarihiyle ayni sira: GG/AA/YYYY SS:dd
export function fmtPrintedAt(d) {
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const profileName = (p) => (p ? (pick(p, 'displayName') || p.username || '') : '');

// Gorunum secenekleri. Ilk eleman varsayilandir. Delege ve gozlemci: tek "own" (secim gosterilmez).
// Kriz Masasi: "public" (varsayilan), taraf gozundeyse "viewas", her zaman "full". Sunumdaysa yalniz "public".
export function printModes({ admin = false, presenting = false, viewAsId = null, viewAsName = '' } = {}) {
  if (!admin) return [{ key: 'own', label: t('Kendi görünümüm', 'My own view') }];
  const pub = { key: 'public', label: t('Herkese açık görünüm (delegelere dağıtılabilir)', 'Public view (can be handed out to delegates)') };
  if (presenting) return [pub];
  const out = [pub];
  if (viewAsId) out.push({ key: 'viewas', label: t('{name} gözüyle (şu anki görünüm)', 'As seen by {name} (current view)', { name: viewAsName || '?' }) });
  out.push({ key: 'full', label: t('Tam görünüm: gizli öğeler dahil (yalnız Kriz Masası için)', 'Full view: includes hidden items (for the Crisis Staff only)') });
  return out;
}

// Kagit basligi. Hepsi etkin dilde tek dil.
export function printHeaderModel({ session, me, viewAsProfile = null, mode = 'own', gameDate = '', conditions = '', now = new Date(), hiddenLayers = 0 } = {}) {
  const title = pick(session, 'name') || t('(adsız oturum)', '(untitled session)');
  const date = fmtGameDate(gameDate);
  const dateLine = date ? [date, conditions].filter(Boolean).join(' · ') : '';
  let viewerLine;
  let note;
  let warn = '';
  if (mode === 'public') {
    viewerLine = t('Herkese açık görünüm', 'Public view');
    note = t('Bu çıktı yalnız bütün katılımcıların görebildiklerini gösterir.', 'This printout shows only what every participant can see.');
  } else if (mode === 'viewas') {
    viewerLine = t('{name} gözüyle', 'As seen by {name}', { name: profileName(viewAsProfile) || '?' });
    note = t('Bu çıktı yalnız bu tarafın görebildiklerini gösterir.', 'This printout shows only what this party can see.');
  } else if (mode === 'full') {
    viewerLine = t('Kriz Masası tam görünümü', 'Crisis Staff full view');
    note = t('Bu çıktı Kriz Masasının gördüğü her şeyi gösterir.', 'This printout shows everything the Crisis Staff can see.');
    warn = t('GİZLİ ÖĞELER DAHİL. Delegelere dağıtmayın.', 'INCLUDES HIDDEN ITEMS. Do not hand out to delegates.');
  } else {
    const name = profileName(me);
    viewerLine = me && me.role === 'observer' ? t('Gözlemci: {name}', 'Observer: {name}', { name }) : t('Taraf: {name}', 'Party: {name}', { name });
    note = t('Bu çıktı yalnız sizin görebildiklerinizi gösterir.', 'This printout shows only what you can see.');
  }
  if (hiddenLayers > 0) note = `${note} ${t('Kapattığınız katmanlar çıktıda yok.', 'Layers you turned off are not in the printout.')}`;
  return { title, dateLine, printedAt: t('Yazdırıldı: {when}', 'Printed: {when}', { when: fmtPrintedAt(now) }), viewerLine, note, warn };
}

// Kagit lejanti: tavan asilinca son satir "+n taraf daha" olur
export function legendRows(entries, max = PRINT_LEGEND_MAX) {
  const list = Array.isArray(entries) ? entries : [];
  if (list.length <= max) return { rows: list, more: '' };
  const rows = list.slice(0, max - 1);
  return { rows, more: t('+{n} taraf daha', '+{n} more parties', { n: list.length - rows.length }) };
}

// Ctrl+P / Cmd+P karari. Metin kutusundayken de yakalanir (K-17: metin kutusunda Ctrl+P'nin baska anlami yok).
// 'ignore' tarayiciya birak, 'swallow' yut (hazirlik ya da pencere zaten acik), 'modal' baska pencere acik, 'open'.
export function printKeyAction({ key, ctrl = false, meta = false, alt = false, shift = false, inApp = false, busy = false, modalOpen = false } = {}) {
  if (!(ctrl || meta) || alt || shift || String(key || '').toLowerCase() !== 'p') return 'ignore';
  if (!inApp) return 'ignore';
  if (busy) return 'swallow';
  if (modalOpen) return 'modal';
  return 'open';
}

// Secilen gorunumun store hedefi. public: sunum yolu (PUBLIC_VIEWER); viewas: oldugu gibi; full: taraf gozunden cik.
export function modeTarget(mode, saved) {
  if (mode === 'public') return { presenting: true, viewAsId: null };
  if (mode === 'full') return { presenting: false, viewAsId: null };
  return { presenting: !!saved.presenting, viewAsId: saved.viewAsId || null };
}

// Donus hedefi: yazdirma oncesindeki hal; saklanan taraf bu arada silindiyse taraf gozune donulmez.
export function restoreTarget(saved, profiles = []) {
  const id = saved.viewAsId || null;
  const lost = !!id && !profiles.some((p) => p && p.id === id);
  return { presenting: !!saved.presenting, viewAsId: lost ? null : id, lost };
}

// Yalniz isLoading() === true olan katmanlarin load olayi beklenir (doseme olmayan izgara null doner). Ust sinir
// dolunca { timedOut: true } ve dinleyiciler birakilir.
export function waitForLayers(layers, ms = PRINT_WAIT_MS) {
  const pending = (layers || []).filter((l) => l && typeof l.isLoading === 'function' && typeof l.once === 'function' && l.isLoading() === true);
  if (!pending.length) return Promise.resolve({ timedOut: false });
  return new Promise((resolve) => {
    const handlers = new Map();
    let finished = false;
    let timer = null;
    const finish = (timedOut) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      for (const [l, fn] of handlers) { try { l.off('load', fn); } catch { /* katman kalkmis */ } }
      handlers.clear();
      resolve({ timedOut });
    };
    for (const l of pending) {
      const fn = () => { handlers.delete(l); if (!handlers.size) finish(false); };
      handlers.set(l, fn);
      l.once('load', fn);
    }
    timer = setTimeout(() => finish(true), ms);
  });
}

function applyTarget(s, target) {
  if (!!s.presenting !== !!target.presenting) s.setPresenting(!!target.presenting);
  if ((s.viewAsId || null) !== (target.viewAsId || null)) s.setViewAs(target.viewAsId || null);
}

// Hazirlik akisi. env: { store, map, tiny, body, baseKey(), setBase(key), mount(mode), unmount(), busy(stage),
// print(), frame(), toast(msg), focusBack(), timeoutMs }. Gercek ortam realEnv() ile kurulur; test sahte ortam verir.
// state: idle -> preparing -> printing -> printed -> done (iptal ya da donus her asamadan done'a gider).
export function createPrintJob(env, { mode = 'own', lightBase = false } = {}) {
  const s = env.store;
  let saved = null;
  let wake = null;
  const job = { state: 'idle', mode, start, cancel, restore };

  async function start() {
    if (job.state !== 'idle') return;
    const map = env.map;
    saved = {
      presenting: !!s.presenting, viewAsId: s.viewAsId || null,
      center: map.getCenter(), zoom: map.getZoom(), bounds: map.getBounds(),
      base: env.baseKey(), baseChanged: false,
    };
    job.state = 'preparing';
    s.select(null);
    // sinif ONCE: setPresenting(true) olayina bagli present.js baslik, serit ve kart kurmaz (SPEC-v14 3.7)
    env.body.classList.add('zm-printing');
    env.busy('preparing');
    applyTarget(s, modeTarget(mode, saved));
    const light = lightBase ? darkToLight(saved.base) : null;
    if (light) { env.setBase(light); saved.baseChanged = true; }
    env.mount(mode);
    map.invalidateSize({ pan: false });
    // masaustunde merkez ve yakinlastirma korunur (zoomSnap 0.5 ile fitBounds yarim basamak uzaklastirabilir);
    // dar ekranda ekranin gosterdigi alan yapraga yayilir
    if (env.tiny && saved.bounds) map.fitBounds(saved.bounds, { animate: false });
    else map.setView(saved.center, saved.zoom, { animate: false });
    const layers = [];
    map.eachLayer((l) => layers.push(l));
    const woke = new Promise((r) => { wake = r; });
    const r = await Promise.race([waitForLayers(layers, env.timeoutMs ?? PRINT_WAIT_MS), woke]);
    if (job.state !== 'preparing') return;
    await env.frame();
    await env.frame();
    if (job.state !== 'preparing') return;
    if (r && r.timedOut) env.toast(t('Bazı harita döşemeleri yüklenemedi; çıktıda boş kareler olabilir.', 'Some map tiles did not load; the printout may have blank squares.'));
    job.state = 'printing';
    env.busy('printed');
    try { env.print(); } catch (e) { console.error('[printmap] window.print hata verdi', e); }
    if (job.state === 'printing') job.state = 'printed';
  }

  // v14 duzeltme R4-9: aradaki bir adim firlatsa da sinif kalkar ve odak doner (durum 'done' oldugu icin "Kapat" ve
  // afterprint bir daha restore yapmaz; sayfa A4 yaprak duzeninde takili kalirdi). Hata konsola yazilir.
  function restore() {
    if (job.state === 'idle' || job.state === 'done') return;
    job.state = 'done';
    if (wake) wake(null);
    try {
      env.unmount();
      env.busy('off');
      const back = restoreTarget(saved, (s.raw && s.raw.profiles) || []);
      applyTarget(s, back);
      if (back.lost) {
        env.toast(t('Gözüyle baktığınız giriş yazdırma sırasında silindi; kendi görünümünüze dönüldü.',
          'The sign-in you were viewing as was deleted while printing; you are back in your own view.'));
      }
      if (saved.baseChanged) env.setBase(saved.base);
    } catch (e) {
      console.error('[printmap] donus adimi hata verdi', e);
    } finally {
      // sinif EN SON kalkar
      env.body.classList.remove('zm-printing');
      try {
        env.map.invalidateSize({ pan: false });
        env.map.setView(saved.center, saved.zoom, { animate: false });
      } catch (e) { console.error('[printmap] harita geri kurulamadi', e); }
      env.focusBack();
    }
  }

  function cancel() { restore(); }
  return job;
}

// ---------------------------------------------------------------- DOM

let job = null;
let dialogOpen = false;
let fallbackHead = null;
let sheet = null; // { head, legend, foot, scale, scaleParent, scaleNext }
let busyEl = null;

const lsGet = (key, fallback) => {
  try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
};
const lsSet = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* gizli pencere */ }
};
const isTinyScreen = () => !!(window.matchMedia && window.matchMedia('(max-width: 560px)').matches);
const currentBase = () => (document.body && document.body.dataset && document.body.dataset.basemap) || '';

export function isPrinting() {
  return !!job && (job.state === 'preparing' || job.state === 'printing' || job.state === 'printed');
}

export function cancelPrint() {
  if (job) job.cancel();
}

function attributionText(map) {
  try {
    const box = map.attributionControl && map.attributionControl.getContainer();
    return box ? box.textContent.replace(/\s+/g, ' ').trim() : '';
  } catch { return ''; }
}

function headerFor(mode) {
  const viewAsProfile = mode === 'viewas' ? store.raw.profiles.find((p) => p.id === store.viewAsId) : null;
  let hidden = 0;
  for (const l of store.view().layers || []) if (!store.isLayerShown(l.id)) hidden++;
  const m = printHeaderModel({
    session: store.raw.session, me: store.raw.me, viewAsProfile, mode,
    gameDate: gameDateOf(), conditions: conditionsText(), now: new Date(), hiddenLayers: hidden,
  });
  return el('header#zm-print-head', {},
    el('div.zm-ph-titles', {},
      el('h1.zm-ph-title', {}, m.title),
      m.dateLine && el('p.zm-ph-date', {}, m.dateLine)),
    el('div.zm-ph-meta', {},
      el('p.zm-ph-viewer', {}, m.viewerLine),
      el('p.zm-ph-time', {}, m.printedAt)),
    el('p.zm-ph-note', {}, m.note),
    m.warn && el('p.zm-ph-warn', {}, m.warn));
}

function mountSheet(mode) {
  const wrap = document.getElementById('map-wrap');
  const map = getMap();
  if (!wrap || !map) return;
  const head = headerFor(mode);
  const { rows, more } = legendRows(legendEntries(store.view()));
  const legend = rows.length ? el('aside#zm-print-legend', { 'aria-label': t('Lejant', 'Legend') },
    el('h2.zm-pl-title', {}, t('Lejant', 'Legend')),
    el('ul.zm-pl-list', {}, rows.map((r) => el('li', {},
      el('span.zm-pl-swatch', { html: r.swatch, 'aria-hidden': 'true' }),
      el('span.zm-pl-text', {},
        el('span.zm-pl-name', {}, r.name),
        r.desc && el('span.zm-pl-desc', {}, r.desc))))),
    more && el('p.zm-pl-more', {}, more)) : null;
  // olcek cubugu altbilgiye tasinir (Leaflet kendi dugumlerini referansla gunceller), donuste yerine konur
  const scale = wrap.querySelector('.leaflet-control-scale');
  const foot = el('footer#zm-print-foot', {},
    el('span.zm-pf-scale'),
    el('span.zm-pf-attr', {}, attributionText(map)));
  sheet = { head, legend, foot, scale, scaleParent: scale ? scale.parentNode : null, scaleNext: scale ? scale.nextSibling : null };
  if (scale) foot.firstChild.append(scale);
  wrap.classList.toggle('zm-print-nolegend', !legend);
  wrap.append(head);
  if (legend) wrap.append(legend);
  wrap.append(foot);
}

function unmountSheet() {
  if (!sheet) return;
  const { head, legend, foot, scale, scaleParent, scaleNext } = sheet;
  if (scale && scaleParent) {
    try { scaleParent.insertBefore(scale, scaleNext && scaleNext.parentNode === scaleParent ? scaleNext : null); } catch { /* harita kalkmis */ }
  }
  head.remove();
  if (legend) legend.remove();
  foot.remove();
  const wrap = document.getElementById('map-wrap');
  if (wrap) wrap.classList.remove('zm-print-nolegend');
  sheet = null;
}

function showBusy(stage) {
  if (stage === 'off') { if (busyEl) busyEl.remove(); busyEl = null; return; }
  const text = stage === 'printed'
    ? t('Yazdırma penceresi açıldı. İşiniz bitince "Kapat"a basın.', 'The print dialog was opened. Press "Close" when you are done.')
    : t('Yazdırma hazırlanıyor…', 'Preparing to print…');
  if (!busyEl) {
    busyEl = el('div#zm-print-busy', {},
      el('div.zm-pb-card', {},
        el('p.zm-pb-text', { role: 'status', 'aria-live': 'polite' }, text),
        el('p.zm-pb-hint.muted.small', {}, t('Esc ya da "Kapat" ile vazgeçebilirsiniz.', 'Press Esc or "Close" to cancel.')),
        el('button#zm-print-close.btn', { type: 'button', onclick: () => cancelPrint() }, t('Kapat', 'Close'))));
    document.body.append(busyEl);
    // renderPresenting sunum dugmesine odak verir (setTimeout 0); Kapat ondan sonra odak alir
    setTimeout(() => { const b = document.getElementById('zm-print-close'); if (b && isPrinting()) b.focus({ preventScroll: true }); }, 30);
  } else {
    const p = busyEl.querySelector('.zm-pb-text');
    if (p) p.textContent = text;
  }
}

function focusBack() {
  setTimeout(() => {
    const target = store.isPresenting()
      ? document.querySelector('#present-exit button')
      : document.querySelector('#user-menu .user-btn');
    try { if (target) target.focus({ preventScroll: true }); } catch { /* odak verilemedi */ }
  }, 30);
}

function realEnv() {
  return {
    store,
    map: getMap(),
    tiny: isTinyScreen(),
    body: document.body,
    baseKey: currentBase,
    setBase: (key) => { setBasemap(key, { persist: false, quiet: true }); },
    mount: mountSheet,
    unmount: unmountSheet,
    busy: showBusy,
    print: () => window.print(),
    frame: () => new Promise((r) => { requestAnimationFrame(() => r()); }),
    toast: (msg) => toast(msg, 'info', 7000),
    focusBack,
    timeoutMs: PRINT_WAIT_MS,
  };
}

// Menuden ve Ctrl+P'den acilan pencere. Kriz Masasinda gorunum secimi (varsayilan "Herkese acik gorunum", hatirlanmaz);
// koyu altlikta "Acik altlikla yazdir" kutusu (varsayilan isaretli, tercih zorby.print.lightBase).
export async function openPrintDialog() {
  if (dialogOpen || isPrinting()) return;
  if (!getMap()) return;
  if (isFxPlaying()) {
    toast(t('Çatışma oynatımı bitince yazdırabilirsiniz.', 'You can print when the battle playback ends.'), 'info');
    return;
  }
  if (store.tool && store.tool !== 'select') {
    toast(t('Önce çizimi bitirin ya da Esc ile bırakın.', 'Finish the drawing first or leave it with Esc.'), 'info');
    return;
  }
  const admin = store.isAdmin();
  const viewAsId = admin && !store.isPresenting() ? store.viewAsId : null;
  const viewAsProfile = viewAsId ? store.raw.profiles.find((p) => p.id === viewAsId) : null;
  const modes = printModes({ admin, presenting: store.isPresenting(), viewAsId, viewAsName: profileName(viewAsProfile) });
  const light = darkToLight(currentBase());
  const body = el('div.stack.zm-print-dialog');
  if (modes.length > 1) {
    body.append(el('fieldset.zm-print-modes', {},
      el('legend', {}, t('Hangi görünüm basılsın?', 'Which view should be printed?')),
      ...modes.map((m, i) => el('label.zm-print-mode', {},
        el('input', { type: 'radio', name: 'zm-print-mode', value: m.key, checked: i === 0 }),
        el('span', {}, m.label)))));
  }
  let lightBox = null;
  if (light) {
    lightBox = el('input', { type: 'checkbox', checked: lsGet(LS_LIGHT_BASE, true) !== false });
    body.append(el('label.zm-print-light', {}, lightBox, el('span', {}, t('Açık altlıkla yazdır (mürekkep tasarrufu)', 'Print with a light basemap (saves ink)'))));
  }
  body.append(el('p.muted.small', {}, t('Harita şu anki konum ve yakınlaştırmayla basılır. Tarayıcının yazdırma penceresinde yatay sayfa önerilir.',
    'The map is printed at the current position and zoom. Landscape is recommended in the browser print dialog.')));
  if (isTinyScreen()) body.append(el('p.muted.small', {}, t('Telefonda harita sayfaya göre genişletilir.', 'On a phone the map is widened to fit the page.')));
  dialogOpen = true;
  let choice = null;
  try {
    choice = await modal({
      title: t('Haritayı yazdır', 'Print the map'),
      body,
      autoFocusInput: false,
      actions: [
        { label: t('Vazgeç', 'Cancel'), value: null },
        {
          label: t('Yazdır', 'Print'), kind: 'primary',
          onClick: () => {
            const picked = body.querySelector('input[name="zm-print-mode"]:checked');
            const lightBase = !!(lightBox && lightBox.checked);
            if (lightBox) lsSet(LS_LIGHT_BASE, lightBase);
            return { mode: picked ? picked.value : modes[0].key, lightBase };
          },
        },
      ],
    });
  } finally {
    dialogOpen = false;
  }
  if (!choice || isPrinting()) return;
  // pencere kapanip odak geri donduktan sonra
  setTimeout(() => { startPrint(choice); }, 0);
}

function startPrint(choice) {
  if (isPrinting() || isFxPlaying()) return;
  job = createPrintJob(realEnv(), choice);
  job.start().catch((e) => {
    console.error('[printmap] hazirlik hata verdi', e);
    if (job) job.restore();
  });
}

// ---------------------------------------------------------------- tarayici menusunden yazdirma (yedek)
// Hazirliktan gecmeyen baski: baslik blogu senkron eklenir (Kriz Masasi tam gorunumde uyari satiriyla). Lejant bu
// yolda basilmaz; altbilgi notu menuyu gosterir.
function fallbackMode() {
  if (!store.isAdmin()) return 'own';
  if (store.isPresenting()) return 'public';
  if (store.viewAsId) return 'viewas';
  return 'full';
}

function onBeforePrint() {
  if (isPrinting() || fallbackHead || !document.body.classList.contains('in-app')) return;
  const wrap = document.getElementById('map-wrap');
  if (!wrap) return;
  const head = headerFor(fallbackMode());
  head.id = 'zm-print-fallback';
  head.append(el('p.zm-ph-hint', {}, t('Lejantlı çıktı için hesap menüsünden "Haritayı yazdır"ı kullanın.',
    'For a printout with the legend, use "Print the map" in the account menu.')));
  wrap.append(head);
  fallbackHead = head;
}

// Saf (v14 kapanis R4-4): afterprint yalniz baski asamasindaki isi geri alir. Hazirlik surerken baska bir yoldan gelen
// afterprint (tarayici menusunden yazdirma) hazirlanan isi yarida kesmez.
export function restoresAfterPrint(state) {
  return state === 'printing' || state === 'printed';
}

function onAfterPrint() {
  if (fallbackHead) { fallbackHead.remove(); fallbackHead = null; }
  if (job && restoresAfterPrint(job.state)) setTimeout(() => { if (job) job.restore(); }, 0);
}

// MODULES'tan bir kez cagrilir
export function initPrintMap() {
  if (initPrintMap.done) return;
  initPrintMap.done = true;
  window.addEventListener('keydown', (e) => {
    const act = printKeyAction({
      key: e.key, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, shift: e.shiftKey,
      inApp: document.body.classList.contains('in-app'),
      busy: dialogOpen || isPrinting(),
      modalOpen: !!document.querySelector('.modal-backdrop'),
    });
    if (act === 'ignore') return;
    e.preventDefault();
    e.stopPropagation();
    if (act === 'open') openPrintDialog();
    else if (act === 'modal') toast(t('Önce açık pencereyi kapatın.', 'Close the open window first.'), 'info');
  }, true);
  // hazirlik surerken Esc: yakalama asamasinda tuketilir (sunumdan cikis ve oynatma atlama calismaz), iptal edilir
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isPrinting()) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    cancelPrint();
  }, true);
  window.addEventListener('beforeprint', onBeforePrint);
  window.addEventListener('afterprint', onAfterPrint);
  try {
    const mq = window.matchMedia && window.matchMedia('print');
    if (mq && mq.addEventListener) {
      mq.addEventListener('change', (e) => {
        if (!e.matches && job && (job.state === 'printing' || job.state === 'printed')) setTimeout(() => { if (job) job.restore(); }, 0);
      });
    }
  } catch { /* matchMedia yok */ }
}

export { initPrintMap as init };
