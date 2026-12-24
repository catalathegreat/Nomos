// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz arayuz kodu.
// SPEC-v17 6 (kol D): dosemeler yuklenemezse cevrimdisi sade altliga gecici gecis.
// - Denetleyici temel doseme katmanlarinin tileloadstart/tileload/tileerror/tileabort olaylarini tile-health'e verir.
//   Katman 'load' olayi dinlenmez (U-18: hatali dosemelerde de gelir).
// - Gecis gecicidir: apply(..., { persist: false }) ile; kayitli tercih (localStorage zorby.basemap) degismez,
//   kendiliginden geri donus yoktur. Bildirim sekme basina bir kez (sessionStorage zorby.bmFallbackNoted).
// - "Yeniden dene" tercih edilen altligi yine persist olmadan dener; yine dusulurse yine gecilir (deneme basina bir
//   gecis), bildirim yerine tek satir.
// - Gecici durumda programli istekler (tema, oturum ayari, yazdirma donusu) yalniz cevrimdisi ciftin koyu ya da
//   acik olanini secer; kullanicinin secicideki secimi (reason 'user') yeni bilincli secimdir ve durumu bitirir.
import { createTileHealth } from './tile-health.js';
import { el, toast } from './ui.js';
import { t } from '/shared/i18n.js';

export const NOTED_KEY = 'zorby.bmFallbackNoted';
export const NOTICE_MS = 12000;

export function isOfflineKey(key) {
  return key === 'offline-dark' || key === 'offline-light';
}

// Acik zeminli altligin esi acik, digerlerinin (uydu dahil) koyu cevrimdisi altlik
export function offlineVariantFor(def) {
  return def && def.light ? 'offline-light' : 'offline-dark';
}

// Kriz Masasi "Oturum varsayılanı yap": gecici durumda pasif (komiteyi yanlislikla cevrimdisina almasin)
export function sessionDefaultState(active) {
  if (!active) return { disabled: false, hint: '' };
  return {
    disabled: true,
    hint: t('Altlık şu an geçici olarak çevrimdışı; önce yeniden deneyin.',
      'The basemap is temporarily offline right now; try again first.'),
  };
}

function safeSession() {
  try { return globalThis.sessionStorage || null; } catch { return null; }
}

function readNoted(storage) {
  try {
    const v = JSON.parse(storage.getItem(NOTED_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

export function createFallbackController({
  basemaps,
  apply,
  now = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (h) => clearTimeout(h),
  storage = safeSession(),
  notify = showFallbackNotice,
  notifyAgain = showRetryFailed,
  healthOptions,
} = {}) {
  const health = createTileHealth(healthOptions);
  let active = false;
  let intended = null;
  let retrying = false;
  let watching = null; // { token, layers: [[layer, handlers]] }
  let timer = null;
  let token = 0;

  function unwatch() {
    if (timer) { clearTimer(timer); timer = null; }
    if (!watching) return;
    for (const [layer, handlers] of watching.layers) {
      for (const [type, fn] of handlers) layer.off(type, fn);
    }
    watching = null;
  }

  function schedule() {
    if (timer) return;
    const due = health.stallDueAt();
    if (due === null) return;
    const my = token;
    timer = setTimer(() => {
      timer = null;
      if (my !== token) return;
      check();
      if (my === token) schedule();
    }, Math.max(0, due - now()));
  }

  function check() {
    const v = health.verdict(now());
    if (v.fallback) fail();
  }

  function fail() {
    const from = watching && watching.key;
    token += 1;
    unwatch();
    const again = retrying;
    retrying = false;
    active = true;
    intended = from;
    const variant = offlineVariantFor(basemaps[from]);
    apply(variant, { persist: false, quiet: true, reason: 'fallback' });
    if (again) {
      notifyAgain();
      return;
    }
    let noted = [];
    if (storage) noted = readNoted(storage);
    if (noted.includes(from)) return;
    try { if (storage) storage.setItem(NOTED_KEY, JSON.stringify([...noted, from].slice(-20))); } catch { /* yok sayilir */ }
    notify({ onRetry: retry });
  }

  function retry() {
    if (!intended) return;
    apply(intended, { persist: false, quiet: true, reason: 'retry' });
  }

  return {
    // setBasemap basinda: istenen anahtar yerine gosterilecek anahtar
    resolve(key, reason = 'auto') {
      if (reason === 'user') {
        active = false; intended = null; retrying = false;
        return key;
      }
      if (reason === 'retry') {
        active = false; retrying = true;
        return key;
      }
      if (reason === 'fallback' || !active || isOfflineKey(key)) return key;
      intended = key;
      return offlineVariantFor(basemaps[key]);
    },
    // setBasemap sonunda: yeni temel katmanlari izle (cevrimdisi altlik izlenmez)
    watch(layers, key) {
      token += 1;
      unwatch();
      health.reset(now());
      if (isOfflineKey(key) || !Array.isArray(layers)) return;
      const my = token;
      const guardFn = (fn) => (e) => { if (my === token) fn(e); };
      const handlers = [
        ['tileloadstart', guardFn(() => { health.request(now()); schedule(); })],
        ['tileload', guardFn((e) => {
          const empty = !!(e && e.tile && e.tile.dataset && e.tile.dataset.zmEmpty === '1');
          if (empty) health.empty(now());
          else {
            health.load(now());
            retrying = false; // v17 duzeltme R4-6: "Yeniden dene" tuttu; sonraki dusus "yine" degildir
          }
        })],
        ['tileerror', guardFn(() => { health.error(now()); check(); })],
        ['tileabort', guardFn(() => { health.abort(now()); })],
      ];
      watching = { key, layers: [] };
      for (const layer of layers) {
        if (!layer || typeof layer.on !== 'function') continue;
        for (const [type, fn] of handlers) layer.on(type, fn);
        watching.layers.push([layer, handlers]);
      }
    },
    retry,
    stop() { token += 1; unwatch(); },
    isActive: () => active,
    intended: () => intended,
  };
}

// ---------------------------------------------------------------- bildirim

export function showFallbackNotice({ onRetry } = {}) {
  const root = document.getElementById('toast-root');
  if (!root) return null;
  const old = root.querySelector('.zm-bm-fallback');
  if (old) old.remove();
  let hover = false;
  let focus = false;
  let expired = false;
  const close = () => node.remove();
  const maybeClose = () => { if (expired && !hover && !focus) close(); };
  const node = el('div.toast.info.zm-bm-fallback', { role: 'status' },
    el('span.toast-text', {}, t('Altlık yüklenemedi; çevrimdışı sade altlığa geçildi.',
      'The basemap could not load; switched to the offline plain basemap.')),
    el('button.btn.sm.zm-bm-retry', {
      type: 'button',
      onclick: (e) => {
        e.stopPropagation();
        close();
        if (onRetry) onRetry();
        const btn = document.querySelector('#basemap-container button.basemap-btn');
        if (btn && btn.offsetParent !== null) btn.focus();
      },
    }, t('Yeniden dene', 'Try again')),
    el('button.toast-x', {
      type: 'button', title: t('Kapat', 'Close'), 'aria-label': t('Bildirimi kapat', 'Dismiss the notification'),
      onclick: (e) => { e.stopPropagation(); close(); },
    }));
  node.addEventListener('mouseenter', () => { hover = true; });
  node.addEventListener('mouseleave', () => { hover = false; maybeClose(); });
  node.addEventListener('focusin', () => { focus = true; });
  node.addEventListener('focusout', () => { focus = false; setTimeout(maybeClose, 0); });
  root.append(node);
  setTimeout(() => { expired = true; maybeClose(); }, NOTICE_MS);
  return node;
}

export function showRetryFailed() {
  const node = toast(t('Altlık yine yüklenemedi; çevrimdışı sade altlık açık kaldı.',
    'The basemap still could not load; the offline plain basemap stays on.'), 'info', 5000);
  // altlik menusu acikken gizlenir (offline-base.css, v17 duzeltme R3-14)
  if (node && node.classList) node.classList.add('zm-bm-again');
  return node || null;
}
