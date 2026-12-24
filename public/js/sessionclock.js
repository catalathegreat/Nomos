// Oturum saati ve geri sayim (SPEC-v14 2.3, 2.4; tasarim docs/denetim/paket1-2026-11-15/tasarim-saat.md). Kurgusal Model
// BM kriz haritasi; zararsiz arayuz kodu.
// Herkes salonun saatini (sunucu saati ve saat dilimi) ve varsa geri sayimi gorur; yalniz Kriz Masasi kurar, uzatir,
// durdurur (sunucu islemi session:timer, admin). Yerlesim:
//   - masaustu (720 px ve ustu, CLOCK_BAR_MIN_PX; v14 kapanisinda 560'tan yukseltildi): ust cubukta #session-info
//     ardina #tb-clock. Delegede duz metin, Kriz Masasinda dugme; dugme acilir kutuyu acar.
//   - dar pencere ve telefon (720 px alti): ust cubukta yonga yok (CSS gizler). Geri sayim calisiyor ya da dolmussa #map-wrap icinde
//     oyun tarihi cipinin altinda kucuk yuzen yonga (.tb-clock.is-float). Geri sayim yokken kutuya hesap menusundeki
//     "Geri sayim..." maddesinden (main.js, openTimerPanel) ulasilir.
//   - sunum: kendi kutusu yok; present-slots.js uzerinden present.js basligindaki yuvaya cizer.
// Kalan sure her adimda endsAt - sunucuSaati ile yeniden hesaplanir; sayac eksiltilmez. Sunucu saati 'clock' soket
// olayindan uc ornekle ogrenilir ve performance.now() capasiyla akar: saati yanlis telefon da dogru sayar.
// Dongu kendini yeniden kuran tek setTimeout; her adimda yalniz metni degisen dugum yazilir. Yapi (dugme ya da metin,
// etiket, durum sinifi) yalniz durum imzasi degisince kurulur.
// Erisilebilirlik: gorunen rakamlar aria-hidden; yaninda dakikada bir degisen sr-only metin. Tek canli bolge #clock-live
// yalniz uc anda konusur: kuruldu, doldu, durduruldu. Sayfa acildiginda zaten dolmus geri sayim duyurulmaz.
import { store } from './store.js';
import { op, clockSample } from './api.js';
import { el, clear, guard } from './ui.js';
import { svgIcon } from './map.js';
import { markWrite, syncOfflineControls } from './offline.js';
import { registerPresentSlot } from './present-slots.js';
import { t } from '/shared/i18n.js';
import { TIMER_MIN_MINUTES, TIMER_MAX_MINUTES, TIMER_LABEL_MAX } from '/shared/schema.js';

const MIN_MS = 60000;
// dolan geri sayim bu kadar sonra delege ve sunum yongasinda yalniz saate doner (Kriz Masasinda kalir)
export const TIMER_SHOW_EXPIRED_MS = 15 * MIN_MS;
// en fazla bu gecikmeli saat ornegi kullanilir
const CLOCK_MAX_RTT_MS = 5000;
const CLOCK_SAMPLES = 3;
const CLOCK_SAMPLE_GAP_MS = 250;
const CLOCK_RESYNC_MS = 10 * MIN_MS;
// adim siniri gectikten hemen sonra uyansin (zamanlayici erken donerse rakam bir adim gec kalmasin)
const TICK_SLACK_MS = 15;
const PRESETS = [5, 10, 15, 20];

// ---------------------------------------------------------------- saf yardimcilar (test/v14-saat-istemci.test.js)

const pad2 = (n) => String(n).padStart(2, '0');

function localTz(ms = Date.now()) {
  return -new Date(ms).getTimezoneOffset();
}

// ms (sunucu saati) ve tzMin (sunucunun saat dilimi farki, dakika) -> "14:05". Intl saat dilimine guvenilmez: elle.
export function fmtClock(ms, tzMin) {
  if (!Number.isFinite(ms)) return '--:--';
  const tz = Number.isFinite(tzMin) ? tzMin : localTz(ms);
  const d = new Date(ms + tz * MIN_MS);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

// Kalan sure -> "09:41"; 60 dakika ve ustu "1:05:09"; sifir ve eksi "00:00". Saniye yukari yuvarlanir: "00:00" tam
// bitis aninda gorunur.
export function fmtRemaining(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '00:00';
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}

function validTimer(timer) {
  return !!timer && typeof timer === 'object' && Number.isFinite(timer.endsAt) && typeof timer.id === 'string' && !!timer.id;
}

// -> { kind: 'none' | 'running' | 'expired' | 'stale', remainingMs }. stale: 15 dakikadan uzun suredir dolmus.
export function timerState(timer, nowMs) {
  if (!validTimer(timer) || !Number.isFinite(nowMs)) return { kind: 'none', remainingMs: 0 };
  const rem = timer.endsAt - nowMs;
  if (rem > 0) return { kind: 'running', remainingMs: rem };
  if (-rem >= TIMER_SHOW_EXPIRED_MS) return { kind: 'stale', remainingMs: 0 };
  return { kind: 'expired', remainingMs: 0 };
}

// Yonganin gosterecegi durum: stale geri sayim delege ve sunumda hic gorunmez, Kriz Masasinda "doldu" olarak kalir
// (kaldirabilsin diye).
export function shownKind(state, editable) {
  if (!state) return 'none';
  if (state.kind === 'stale') return editable ? 'expired' : 'none';
  return state.kind;
}

// samples: [{ now, tz, p0, p1 }] (api.js clockSample). En kucuk gecikmeli ornekten capa:
// { server, perf, rtt, tz }; sunucu saati = server + (performance.now() - perf). Ornek yoksa null.
export function clockOffset(samples) {
  let best = null;
  for (const s of Array.isArray(samples) ? samples : []) {
    if (!s || !Number.isFinite(s.now) || !Number.isFinite(s.p0) || !Number.isFinite(s.p1)) continue;
    const rtt = s.p1 - s.p0;
    if (rtt < 0 || rtt > CLOCK_MAX_RTT_MS) continue;
    if (!best || rtt < best.rtt) best = { server: s.now, perf: s.p0 + rtt / 2, rtt, tz: Number.isFinite(s.tz) ? s.tz : localTz(s.now) };
  }
  return best;
}

// Bir sonraki adima kalan ms (0 < sonuc <= 60000). Geri sayimda bitise hizali bir sonraki saniye siniri (kalan saniye
// tam orada degisir) ya da daha yakinsa dakika siniri; yalniz saatte bir sonraki dakika siniri.
export function nextTickDelay(nowMs, running, endsAt = 0) {
  const now = Number.isFinite(nowMs) ? nowMs : 0;
  let toMinute = MIN_MS - (((now % MIN_MS) + MIN_MS) % MIN_MS);
  if (toMinute <= 0) toMinute = MIN_MS;
  if (!running) return toMinute;
  const phase = Number.isFinite(endsAt) ? endsAt : 0;
  let toSecond = (((phase - now) % 1000) + 1000) % 1000;
  if (toSecond <= 0) toSecond = 1000;
  return Math.min(toSecond, toMinute);
}

// Ozel dakika kutusu: yalniz 1 ile max arasinda tam sayi (rakamdan baska karakter yok); degilse null
export function parseMinutes(text, max = TIMER_MAX_MINUTES) {
  const s = String(text ?? '').trim();
  if (!/^\d{1,4}$/.test(s)) return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= TIMER_MIN_MINUTES && n <= max ? n : null;
}

export function timerLabel(timer) {
  const l = timer && typeof timer.label === 'string' ? timer.label.trim() : '';
  return l || t('Geri sayım', 'Countdown');
}

const minutesEn = (n) => (n === 1 ? '1 minute' : `${n} minutes`);

// Gorunmez metin: dakika duyarliliginda, yonga odaklaninca okunur (canli bolge degildir)
export function clockSrText(nowMs, tzMin, timer, editable) {
  const time = fmtClock(nowMs, tzMin);
  const head = t(`Saat ${time}.`, `Time ${time}.`);
  const st = timerState(timer, nowMs);
  const shown = shownKind(st, editable);
  if (shown === 'none') return head;
  const label = timerLabel(timer);
  if (shown === 'running') {
    const n = Math.max(1, Math.ceil(st.remainingMs / MIN_MS));
    return `${head} ${t(`${label}: ${n} dakika kaldı.`, `${label}: ${minutesEn(n)} left.`)}`;
  }
  return `${head} ${t(`${label}: süre doldu.`, `${label}: time is up.`)}`;
}

// Canli bolgenin uc ani. observe(timer, simdi) duyurulacak metni ya da '' dondurur. Ilk gozlem yalniz durumu kaydeder
// (sayfa acildiginda zaten dolmus ya da calisan geri sayim duyurulmaz). Uzatma duyurulmaz; uzatilip yeniden dolan geri
// sayim (ayni id, yeni bitis) yeniden duyurulur.
export class ClockAnnouncer {
  constructor() {
    this.seen = false;
    this.id = null;
    this.key = '';
    this.running = false;
  }

  observe(timer, nowMs) {
    const st = timerState(timer, nowMs);
    const has = st.kind !== 'none';
    const key = has ? `${timer.id}|${timer.endsAt}` : '';
    let msg = '';
    if (this.seen) {
      if (!has && this.id) msg = t('Geri sayım durduruldu', 'Countdown stopped');
      else if (has && timer.id !== this.id) {
        const from = Number.isFinite(timer.startedAt) ? timer.startedAt : nowMs;
        const n = Math.max(1, Math.round((timer.endsAt - from) / MIN_MS));
        const label = timerLabel(timer);
        msg = t(`Geri sayım başladı: ${label}, ${n} dakika`, `Countdown started: ${label}, ${minutesEn(n)}`);
      } else if (has && key === this.key && this.running && st.kind !== 'running') {
        const label = timerLabel(timer);
        msg = t(`Süre doldu: ${label}`, `Time is up: ${label}`);
      }
    }
    this.seen = true;
    this.id = has ? timer.id : null;
    this.key = key;
    this.running = st.kind === 'running';
    return msg;
  }
}

// ---------------------------------------------------------------- sunucu saati

let anchor = null; // { server, perf, rtt, tz }
let syncing = false;
let lastSyncPerf = -Infinity;

// Capa disaridan da kurulabilir (test); gecersiz deger capayi siler (Date.now() yedegine doner)
export function setClockAnchor(a) {
  anchor = a && Number.isFinite(a.server) && Number.isFinite(a.perf)
    ? { server: a.server, perf: a.perf, rtt: Number.isFinite(a.rtt) ? a.rtt : 0, tz: Number.isFinite(a.tz) ? a.tz : localTz(a.server) }
    : null;
}

export function serverNow() {
  return anchor ? anchor.server + (performance.now() - anchor.perf) : Date.now();
}

function hallTz(nowMs) {
  return anchor ? anchor.tz : localTz(nowMs);
}

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

// Uc ornek (aralarinda 250 ms), en kucuk gecikmeli secilir. Yanit gelmezse (eski sunucu, zaman asimi) onceki capa ya da
// Date.now() kalir; yonganin title metni bunu soyler.
async function syncClock() {
  if (syncing || !store.connected) return;
  syncing = true;
  lastSyncPerf = performance.now();
  const samples = [];
  try {
    for (let i = 0; i < CLOCK_SAMPLES; i++) {
      if (i) await sleep(CLOCK_SAMPLE_GAP_MS);
      try { samples.push(await clockSample()); } catch { break; }
    }
  } finally {
    syncing = false;
  }
  const a = clockOffset(samples);
  if (a) {
    anchor = a;
    runStep();
  }
}

// ---------------------------------------------------------------- durum

let inited = false;
let barView = null; // { host, variant, key, refs }
let floatView = null;
let presentView = null;
let liveNode = null;
let tickTimer = 0;
let lastSig = '';
const announcer = new ClockAnnouncer();

let pop = null;
let popRefs = null;
let popKey = '';
let popOpener = null;
let popReturn = null;
let popPointerAt = 0; // kutunun icine son basilan isaretcinin ani (v14 kapanis Y-1)

function currentTimer() {
  const s = store.raw && store.raw.session;
  return s && validTimer(s.timer) ? s.timer : null;
}

// Kriz Masasi kendi gozuyle bakarken duzenler; taraf gozu ve sunumda yonga salt okunur (oyun tarihi cipiyle ayni kural)
function canEdit() {
  return store.isAdmin() && !store.isViewingAs();
}

function setText(node, text) {
  if (!node || node.zmText === text) return;
  node.textContent = text;
  node.zmText = text;
}

function setTitle(node, text) {
  if (!node || node.zmTitle === text) return;
  node.title = text;
  node.zmTitle = text;
}

function makeView(host, variant) {
  return { host, variant, key: '', refs: {} };
}

function buildView(v, shown, editable, timer) {
  const has = shown !== 'none';
  if (v.variant === 'float') v.host.hidden = !has;
  clear(v.host);
  v.refs = {};
  const cls = `.tb-clock${v.variant === 'float' ? '.is-float' : ''}${v.variant === 'present' ? '.is-present' : ''}${has ? '.has-count' : ''}${shown === 'expired' ? '.expired' : ''}`;
  const chip = editable
    ? el(`button${cls}`, { type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': pop ? 'true' : 'false', onclick: () => togglePanel(chip) })
    : el(`span${cls}`);
  const label = has ? timerLabel(timer) : '';
  if (v.variant === 'float') {
    chip.append(svgIcon(shown === 'expired' ? 'clock' : 'hourglass'));
    v.refs.left = el('span.tb-clock-left', { 'aria-hidden': 'true' });
    chip.append(v.refs.left);
  } else if (v.variant === 'present') {
    v.refs.time = el('span.tb-clock-time', { 'aria-hidden': 'true' });
    chip.append(el('span.tb-clock-row', {}, svgIcon('clock'), v.refs.time));
    if (has) {
      v.refs.left = el('span.tb-clock-left', { 'aria-hidden': 'true' });
      chip.append(el('span.tb-clock-row.tb-clock-count', {}, el('span.tb-clock-label', { 'aria-hidden': 'true' }, label), v.refs.left));
    }
  } else {
    v.refs.time = el('span.tb-clock-time', { 'aria-hidden': 'true' });
    chip.append(svgIcon('clock', 'tb-clock-ico'), v.refs.time);
    if (has) {
      v.refs.left = el('span.tb-clock-left', { 'aria-hidden': 'true' });
      // dar ust cubukta (720 px alti) saat gizlenir, kum saati kalan sureyi isaretler (CSS)
      chip.append(svgIcon('hourglass', 'tb-clock-ico-count'));
      chip.append(el('span.tb-clock-sep', { 'aria-hidden': 'true' }), el('span.tb-clock-label', { 'aria-hidden': 'true' }, label), v.refs.left);
    }
  }
  v.refs.sr = el('span.sr-only');
  chip.append(v.refs.sr);
  v.refs.chip = chip;
  v.refs.label = label;
  v.refs.editable = editable;
  v.host.append(chip);
}

function chipTitle(v, shown) {
  const parts = [v.refs.editable ? t('Oturum saati ve geri sayım', 'Session clock and countdown') : t('Oturum saati (salonun saati)', 'Session clock (room time)')];
  if (shown !== 'none' && v.refs.label) parts.push(v.refs.label);
  if (!anchor) parts.push(t('Saat sunucuyla eşitlenmedi; bu cihazın saati kullanılıyor.', 'The clock is not synced with the server; this device\'s time is used.'));
  return parts.join('\n');
}

function renderView(v, now, tz, timer, st) {
  if (!v || !v.host) return;
  const editable = v.variant !== 'present' && canEdit();
  const shown = shownKind(st, editable);
  const key = `${shown}|${editable ? 1 : 0}|${timer ? timer.id : ''}|${timer ? timer.label : ''}`;
  if (key !== v.key) {
    buildView(v, shown, editable, timer);
    v.key = key;
    if (v === barView) scheduleFit();
  }
  setText(v.refs.time, fmtClock(now, tz));
  if (v.refs.left) setText(v.refs.left, shown === 'running' ? fmtRemaining(st.remainingMs) : t('Süre doldu', 'Time is up'));
  setText(v.refs.sr, clockSrText(now, tz, timer, editable));
  setTitle(v.refs.chip, chipTitle(v, shown));
}

function announce(msg) {
  if (!msg || !liveNode) return;
  if (liveNode.textContent === msg) liveNode.textContent = '';
  liveNode.textContent = msg;
}

// Tek adim: verilen sunucu saatiyle yongalari, acik kutuyu ve canli bolgeyi tazeler. Zamanlayici kurmaz (test dogrudan
// cagirir); dongu runStep'tedir.
export function stepClock(nowMs) {
  const now = Number.isFinite(nowMs) ? nowMs : serverNow();
  const timer = currentTimer();
  const st = timerState(timer, now);
  const tz = hallTz(now);
  renderView(barView, now, tz, timer, st);
  renderView(floatView, now, tz, timer, st);
  renderView(presentView, now, tz, timer, st);
  if (pop) syncPop(timer, st);
  if (inited) announce(announcer.observe(timer, now));
  return st;
}

function runStep() {
  clearTimeout(tickTimer);
  tickTimer = 0;
  if (!inited) return;
  const now = serverNow();
  const st = stepClock(now);
  const timer = currentTimer();
  if (performance.now() - lastSyncPerf > CLOCK_RESYNC_MS) syncClock();
  tickTimer = setTimeout(runStep, nextTickDelay(now, st.kind === 'running', timer ? timer.endsAt : 0) + TICK_SLACK_MS);
  if (tickTimer && typeof tickTimer.unref === 'function') tickTimer.unref(); // Node testinde sureci acik tutmasin
}

// d.meta kosulu kullanilmaz: yalniz geri sayim tasiyan yama meta sayilir (store.js META_SESSION_KEYS) ve o kosul
// guncellemeyi yutardi. Imza: id|endsAt|label|duzenlenebilir (+ profil).
function onChange(d) {
  if (!(!d || d.full || d.session || d.profiles)) return;
  const timer = currentTimer();
  const sig = `${timer ? timer.id : ''}|${timer ? timer.endsAt : ''}|${timer ? timer.label : ''}|${canEdit() ? 1 : 0}|${store.raw.me ? store.raw.me.id : ''}`;
  if (sig === lastSig) return;
  lastSig = sig;
  if (!canEdit()) closeTimerPanel();
  runStep();
}

// ---------------------------------------------------------------- acilir kutu (yalniz Kriz Masasi)

function sendTimer(body) {
  return guard(op('session:timer', body));
}

function writeBtn(text, onclick, extra = '') {
  return markWrite(el(`button.btn.sm${extra}`, { type: 'button', onclick }, text));
}

function labelValue() {
  return popRefs && popRefs.label ? String(popRefs.label.value || '').trim().slice(0, TIMER_LABEL_MAX) : '';
}

function startTimer(minutes) {
  if (!popRefs) return;
  if (popRefs.err) popRefs.err.hidden = true;
  sendTimer({ action: 'start', minutes, label: labelValue() });
}

function startCustom() {
  if (!popRefs || !popRefs.minutes) return;
  const n = parseMinutes(popRefs.minutes.value, TIMER_MAX_MINUTES);
  if (n === null) {
    popRefs.err.hidden = false;
    popRefs.minutes.focus();
    return;
  }
  startTimer(n);
}

function saveLabel() {
  const timer = currentTimer();
  if (!timer) return;
  const next = labelValue();
  if (next === (timer.label || '')) return;
  sendTimer({ action: 'label', label: next });
}

function buildPop(timer, st) {
  const shown = shownKind(st, true);
  const active = document.activeElement;
  const hadFocus = !!active && pop.contains(active);
  const keepLabel = popRefs && popRefs.label && active === popRefs.label ? popRefs.label.value : null;
  clear(pop);
  const close = el('button.icon-btn.tb-clock-x', {
    type: 'button', title: t('Kapat', 'Close'), 'aria-label': t('Kapat', 'Close'), onclick: () => closeTimerPanel(true),
  }, '×');
  const label = markWrite(el('input.input.sm.tb-clock-label-in', {
    type: 'text', maxLength: TIMER_LABEL_MAX, autocomplete: 'off',
    placeholder: t('Kriz güncellemesine', 'Until the crisis update'),
    'aria-label': t('Geri sayım etiketi', 'Countdown label'),
    onkeydown: (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (shown !== 'none') saveLabel();
    },
  }));
  label.setAttribute('maxlength', String(TIMER_LABEL_MAX));
  label.value = keepLabel !== null ? keepLabel : (timer && typeof timer.label === 'string' ? timer.label : '');
  label.zmFrom = timer ? `${timer.id}|${timer.label}` : '';
  popRefs = { label, err: null, big: null, minutes: null, primary: null };
  pop.append(el('div.tb-clock-pop-head', {}, el('span.tb-clock-pop-title', {}, t('Geri sayım', 'Countdown')), close));
  if (shown !== 'none') {
    popRefs.big = el('div.tb-clock-big', { 'aria-hidden': 'true' });
    pop.append(popRefs.big);
  }
  pop.append(
    el('label.tb-clock-field', {}, el('span.tb-clock-flabel', {}, t('Etiket', 'Label')), label),
    el('p.tb-clock-note', {}, t('Herkes görür: delegeler ve sunum ekranı.', 'Everyone sees it: delegates and the presentation screen.')));
  if (shown === 'none') {
    const err = el('div.tb-clock-err', { role: 'alert', hidden: true },
      t(`Süre ${TIMER_MIN_MINUTES} ile ${TIMER_MAX_MINUTES} dakika arasında bir tam sayı olmalı`,
        `The duration must be a whole number between ${TIMER_MIN_MINUTES} and ${TIMER_MAX_MINUTES} minutes`));
    const presets = PRESETS.map((m) => writeBtn(t(`${m} dk`, `${m} min`), () => startTimer(m)));
    const minutes = markWrite(el('input.input.sm.tb-clock-min', {
      type: 'text', inputMode: 'numeric', maxLength: 3, autocomplete: 'off', placeholder: t('dk', 'min'),
      'aria-label': t(`Özel süre (dakika, ${TIMER_MIN_MINUTES}-${TIMER_MAX_MINUTES})`, `Custom duration (minutes, ${TIMER_MIN_MINUTES}-${TIMER_MAX_MINUTES})`),
      oninput: () => { err.hidden = true; },
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); startCustom(); } },
    }));
    popRefs.err = err;
    popRefs.minutes = minutes;
    popRefs.primary = presets[1];
    pop.append(
      el('div.tb-clock-presets', { role: 'group', 'aria-label': t('Hazır süreler', 'Preset durations') }, ...presets),
      el('div.tb-clock-custom', {}, minutes, writeBtn(t('Başlat', 'Start'), startCustom, '.primary')),
      err);
  } else {
    const plus1 = writeBtn(t('+1 dk', '+1 min'), () => sendTimer({ action: 'extend', minutes: 1 }));
    const plus5 = writeBtn(t('+5 dk', '+5 min'), () => sendTimer({ action: 'extend', minutes: 5 }));
    const stop = writeBtn(shown === 'expired' ? t('Kaldır', 'Remove') : t('Durdur', 'Stop'), () => sendTimer({ action: 'stop' }));
    popRefs.primary = plus1;
    pop.append(
      el('div.tb-clock-custom', {}, writeBtn(t('Etiketi kaydet', 'Save the label'), saveLabel)),
      el('div.tb-clock-actions', {}, plus1, plus5, stop));
  }
  syncOfflineControls(pop, store.connected);
  if (keepLabel !== null) label.focus();
  else if (hadFocus && popRefs.primary) popRefs.primary.focus();
}

function syncPop(timer, st) {
  if (!canEdit()) { closeTimerPanel(); return; }
  const shown = shownKind(st, true);
  const key = `${shown}|${timer ? timer.id : ''}`;
  if (key !== popKey) {
    buildPop(timer, st);
    popKey = key;
  }
  if (popRefs.big) setText(popRefs.big, shown === 'running' ? fmtRemaining(st.remainingMs) : t('Süre doldu', 'Time is up'));
  // baska bir Kriz Masasi sekmesinin etiket degisikligi: yazilmakta olan kutuya dokunulmaz
  const from = timer ? `${timer.id}|${timer.label}` : '';
  if (timer && document.activeElement !== popRefs.label && popRefs.label.zmFrom !== from) {
    popRefs.label.value = timer.label || '';
    popRefs.label.zmFrom = from;
  }
}

function visibleChip() {
  for (const v of [barView, floatView]) {
    const c = v && v.refs && v.refs.chip;
    if (!c || c.tagName !== 'BUTTON' || v.host.hidden) continue;
    const r = c.getBoundingClientRect();
    if (r.width > 0) return c;
  }
  return null;
}

function placePop() {
  if (!pop) return;
  const opener = popOpener && popOpener.isConnected ? popOpener : null;
  // telefonda (ya da yonga gorunmezken) kutu CSS ile ust cubugun altinda durur; masaustunde yonganin altinda, saga hizali
  if (!opener || !(window.innerWidth >= 560)) {
    pop.style.left = '';
    pop.style.top = '';
    return;
  }
  const r = opener.getBoundingClientRect();
  const w = Math.min(320, window.innerWidth - 24);
  const left = Math.max(12, Math.min(r.right - w, window.innerWidth - w - 12));
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(r.bottom + 6)}px`;
}

// ---------------------------------------------------------------- ust cubuga sigdirma (v14 duzeltme R3-1)
// Kriz Masasinin ust cubugu (ad, kayit durumu, cevrimici ve kod yongalari, sagdaki dugmeler) saat yongasi olmadan da
// doluydu; yonga hic kuculmedigi icin butun sikisma komite adina dusuyor, durum yongalari saatin altina tasiyordu.
// Duzey duzey sikistirilir, her duzeyde olculur: 1 etiket gizlenir; 2 kayit durumunun yazisi gizlenir (720 px alti
// kurali, simge ve title kalir; "baglanti yok" yazisi gizlenmez); 3 yonga yalniz kalan sureyi (geri sayim yoksa yalniz
// simgeyi) gosterir. Hala sigmazsa #session-info kirpilir: hicbir sey yonganin altina binmez. Kosul: #session-info
// tasmiyor ve komite adi en az TOPBAR_NAME_MIN_PX genis (ya da adin tamami gorunuyor).
// v14 kapanis: yonganin ust cubukta durdugu en dar pencere. SPEC-v14 2.4 esigi 560 px koymustu; 560-720 arasi Kriz Masasi
// ust cubugunda geri sayim yongasi komite adini 18-65 px'e indiriyordu (olculdu, yongasiz 87-147 px). O aralikta da
// telefon duzeni gecerli: yonga ust cubukta yok, geri sayim haritanin ustunde yuzen yongada (shell.css 719.98 px).
export const CLOCK_BAR_MIN_PX = 720;
// SPEC-v18 K4 (K-3, U-2): arayuz yazisi buyutulunce (html[data-ui-scale], textsize.js) dongu 8 duzeye uzamisti; 4-6
// base.css'in 1280 / 1100 / 900 px kurallari, 7 logoyu gizler, 8 geri sayim yongasinin kum saatini gizler (shell.css).
// U-2 6 demisti; 800 px'te geri sayim acikken ad 6'da 99 px kaldi, SPEC kabulu 120 istiyor (uygulama-k4.md). Duzeltme
// I-1: geri sayim bir saati asinca kalan sure saat haneli (1:29:59), yonga 111 px ve 7'de ad 112 px kaliyordu; 8 bunun
// icin. Ikinci dongu yok: textsize.js yalniz requestTopbarFit ister.
// v19 teknik (SPEC-v18 10.5): carpan 1'de merdiven 3'te kaliyordu; geri sayim acikken ad 1280 px'te 132, 1024 px'te 72,
// 800 px'te 100 px'e iniyor ve kirpiliyordu (olculdu, docs/denetim/v19-2026-11-22/uygulama-teknik.md). Artik her
// carpanda ayni 8 basamak ve ad esigi 140 px. TOPBAR_FIT_MAX_SCALED geriye uyum icin ayni degerle duruyor.
export const TOPBAR_FIT_MAX = 8;
export const TOPBAR_NAME_MIN_PX = 140;
export const TOPBAR_FIT_MAX_SCALED = TOPBAR_FIT_MAX;
// v19 teknik: 720 px altinda yonga ust cubukta yok, merdiven de yok; ad sag dugmelerin arasinda 375 px'te 48 px'e
// iniyordu. Ad tek satirda bu esige sigmiyorsa ust cubugun ikinci satirina iner (html[data-name-line], shell.css).
// 720 px ve ustunde ayni kural son care: 8 basamak da adi bu esige cikaramazsa (720-760 px, 1,3, saat haneli geri
// sayim: 98-104 px olculdu) ad ikinci satira iner ve merdiven ad ilk satirda yokken yeniden secilir.
export const TOPBAR_NAME_MIN_PHONE_PX = 110;

function uiScaled() {
  const root = typeof document !== 'undefined' ? document.documentElement : null;
  const v = root && typeof root.getAttribute === 'function' ? root.getAttribute('data-ui-scale') : null;
  return !!v && v !== '1';
}

// Saf: fits(level) dogru donen ilk duzey; hicbiri sigmazsa { level: max, clip: true }
export function pickFitLevel(fits, max = TOPBAR_FIT_MAX) {
  for (let level = 0; level <= max; level++) if (fits(level)) return { level, clip: false };
  return { level: max, clip: true };
}

// Komite adi en az min px genis mi (ya da adin tamami gorunuyor mu); ad yoksa (giris ekrani) sigmis sayilir
function nameFits(info, min) {
  const name = info.querySelector('.session-name');
  if (!name) return true;
  const text = name.querySelector('.session-text') || name;
  return name.getBoundingClientRect().width >= min || text.scrollWidth <= text.clientWidth + 1;
}

function topbarFits(info) {
  if (info.scrollWidth - info.clientWidth > 1) return false;
  return nameFits(info, TOPBAR_NAME_MIN_PX);
}

// v19 teknik: ikinci satir isareti kokte (html[data-name-line]); --topbar-h ile cubuk, izgara satiri ve telefondaki
// geri sayim kutusu birlikte kayar. Oznitelik yalniz gerektiginde konur.
function setNameLine(on) {
  const root = typeof document !== 'undefined' ? document.documentElement : null;
  if (!root || !root.dataset) return;
  if (on) root.dataset.nameLine = '1';
  else delete root.dataset.nameLine;
}

// 720 px alti: once tek satir duzeninde olculur (oznitelik kalkik), ad sigmiyorsa ikinci satir. Ayni karede kalkip
// geri konan oznitelik cubugun son boyunu degistirmez, ResizeObserver yeniden tetiklenmez (salinim yok).
// 1. gecis U-1: kok ozniteligini kaldirip geri koymak butun belgenin stilini gecersizler ve zorunlu yerlesim yaptirir;
// #session-info Kriz Masasinda her yamada degistigi icin telefonda her yama 50-150 ms uzun gorev oluyordu. Karar
// yalniz girdileri degisince yeniden verilir: pencere genisligi, yazi carpani, dil, komite adi ve ust cubuktaki oge
// sayisi. Girdiler ayni ve oznitelik hala son kararla ayniysa hicbir sey olculmez, oznitelige dokunulmaz.
let nameLineMemo = null; // { key, on }
function nameLineKey(info) {
  const name = info.querySelector('.session-name');
  if (!name) return '';
  const root = document.documentElement;
  const scale = root && typeof root.getAttribute === 'function' ? root.getAttribute('data-ui-scale') || '' : '';
  const lang = root && root.lang ? root.lang : '';
  return `${window.innerWidth}|${scale}|${lang}|${info.children.length}|${name.textContent}`;
}
function fitNameLine(info) {
  const key = nameLineKey(info);
  const root = document.documentElement;
  const nowOn = !!(root && root.dataset && root.dataset.nameLine === '1');
  if (key && nameLineMemo && nameLineMemo.key === key && nameLineMemo.on === nowOn) {
    return nowOn ? { level: 0, clip: false, nameLine: true } : null;
  }
  if (nowOn) setNameLine(false);
  const on = !nameFits(info, TOPBAR_NAME_MIN_PHONE_PX);
  if (on) setNameLine(true);
  nameLineMemo = key ? { key, on } : null;
  return on ? { level: 0, clip: false, nameLine: true } : null;
}

let fitQueued = false;
export function fitTopbar() {
  fitQueued = false;
  const bar = document.getElementById('topbar');
  const info = document.getElementById('session-info');
  if (!bar || !info || !bar.dataset) return null;
  // dar pencerede ust cubukta yonga yok (CSS); orada base.css 720/560 px kurallari ve adin ikinci satiri gecerli
  const narrow = !(window.innerWidth >= CLOCK_BAR_MIN_PX);
  if (narrow || !(barView || uiScaled())) {
    delete bar.dataset.clockFit;
    delete bar.dataset.clockClip;
    if (narrow) return fitNameLine(info);
    nameLineMemo = null;
    setNameLine(false);
    return null;
  }
  nameLineMemo = null;
  setNameLine(false);
  const res = fitLadder(bar, info);
  if (!res.clip || nameFits(info, TOPBAR_NAME_MIN_PHONE_PX)) return res;
  setNameLine(true);
  return { ...fitLadder(bar, info), nameLine: true };
}

function fitLadder(bar, info) {
  delete bar.dataset.clockClip;
  const res = pickFitLevel((level) => {
    if (level) bar.dataset.clockFit = String(level); else delete bar.dataset.clockFit;
    return topbarFits(info);
  }, TOPBAR_FIT_MAX);
  if (res.clip) bar.dataset.clockClip = '1';
  return res;
}

function scheduleFit() {
  if (fitQueued || typeof requestAnimationFrame !== 'function') return;
  fitQueued = true;
  requestAnimationFrame(fitTopbar);
}

// SPEC-v18 K4: arayuz carpani degisince textsize.js cagirir; olcum bir sonraki karede, gozlemcilerle ayni kuyrukta
export function requestTopbarFit() {
  scheduleFit();
}

function watchTopbar() {
  const bar = document.getElementById('topbar');
  const info = document.getElementById('session-info');
  if (!bar || !info) return;
  if (typeof ResizeObserver === 'function') new ResizeObserver(scheduleFit).observe(bar);
  // ad, kayit durumu ve yongalar main.js'te yeniden kurulur ya da metni degisir
  if (typeof MutationObserver === 'function') new MutationObserver(scheduleFit).observe(info, { childList: true, subtree: true, characterData: true });
}

function setExpanded(open) {
  for (const v of [barView, floatView]) {
    const c = v && v.refs && v.refs.chip;
    if (c && c.tagName === 'BUTTON') c.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
}

// Hesap menusundeki "Geri sayim..." maddesi (main.js) ve yonga cagirir. Kriz Masasi degilse, taraf gozu ya da sunum
// acikken hicbir sey yapmaz.
export function openTimerPanel(opener = null) {
  if (!inited || pop || !canEdit() || store.isPresenting()) return;
  const active = document.activeElement;
  popOpener = opener && opener.isConnected ? opener : visibleChip();
  popReturn = active && active !== document.body ? active : null;
  // tabindex -1 (v14 kapanis Y-1): kutunun odaklanamayan bir yerine (baslik, not, bosluk) tiklaninca odak govdeye degil
  // kutunun kendisine gider; onFocusOut bunu disari cikis saymaz
  pop = el('div.tb-clock-pop.zm-noprint', { role: 'dialog', 'aria-label': t('Geri sayım', 'Countdown'), tabindex: '-1' });
  pop.classList.toggle('is-anchored', !!popOpener);
  // v14 kapanis Y-2: kutudan klavyeyle acilan pencere (Ctrl+P, ?) kapaninca odak yongaya donebilsin (ui.js focusReturnId)
  const chipNow = popOpener || visibleChip();
  const chipHost = [barView, floatView].find((v) => v && v.host && chipNow && v.host.contains(chipNow));
  if (chipHost && chipHost.host.id) pop.dataset.focusReturn = chipHost.host.id;
  popPointerAt = 0;
  popKey = '';
  popRefs = null;
  document.body.append(pop);
  stepClock(serverNow());
  placePop();
  setExpanded(true);
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKey, true);
  pop.addEventListener('focusout', onFocusOut);
  setTimeout(() => {
    if (!pop || !popRefs) return;
    const first = popRefs.primary && !popRefs.primary.disabled ? popRefs.primary : popRefs.label;
    if (first) first.focus();
  }, 0);
}

export function closeTimerPanel(focusBack = false) {
  if (!pop) return;
  pop.remove();
  pop = null;
  popRefs = null;
  popKey = '';
  document.removeEventListener('pointerdown', onOutside, true);
  document.removeEventListener('keydown', onKey, true);
  setExpanded(false);
  const back = popOpener && popOpener.isConnected ? popOpener : (popReturn && popReturn.isConnected ? popReturn : visibleChip());
  popOpener = null;
  popReturn = null;
  if (focusBack && back && typeof back.focus === 'function') back.focus({ preventScroll: true });
}

function togglePanel(chip) {
  if (pop) closeTimerPanel(true); else openTimerPanel(chip);
}

function onOutside(e) {
  if (!pop) return;
  const target = e.target;
  if (pop.contains(target)) { popPointerAt = Date.now(); return; }
  for (const v of [barView, floatView]) if (v && v.host && v.host.contains(target)) return;
  closeTimerPanel();
}

// v14 duzeltme R3-8 ve R2-2: odak kutudan cikinca (Tab ile ileri, ya da klavyeyle acilan bir pencere odagi alinca) kutu
// kapanir. Odak belgede bir yere gittiyse oraya dokunulmaz; govdeye dustuyse (son dugmeden Tab, belge disina) yongaya
// doner. Tarayici penceresi odagini kaybedince activeElement kutuda kalir: kutu kapanmaz.
// v14 kapanis Y-1: kutunun icine basilan isaretcinin ardindan odak govdeye dustuyse (kutuya odak vermeyen tarayici,
// ya da basilan dugme yeniden cizilirken sayfadan kalkti) bu bir disari cikis degildir; kutu acik kalir.
const POP_POINTER_GRACE_MS = 700;
function onFocusOut() {
  const viaPointer = Date.now() - popPointerAt < POP_POINTER_GRACE_MS;
  setTimeout(() => {
    if (!pop) return;
    const a = document.activeElement;
    if (a && pop.contains(a)) return;
    // yongaya donen odak: yonganin kendi tiklamasi kutuyu ac/kapa yapar
    for (const v of [barView, floatView]) if (a && v && v.host && v.host.contains(a)) return;
    const toBody = !a || a === document.body;
    if (toBody && viaPointer) return;
    closeTimerPanel(toBody);
  }, 0);
}

function onKey(e) {
  // acik bir pencere (yazdirma, kisayollar) varken Esc onundur (sunumun Esc sirasi ile ayni kural, SPEC-v14 3.6)
  if (e.key === 'Escape' && pop && document.querySelector('.modal-backdrop')) return;
  if (e.key === 'Escape' && pop) {
    e.stopPropagation();
    if (typeof e.preventDefault === 'function') e.preventDefault();
    closeTimerPanel(true);
  }
}

// ---------------------------------------------------------------- kurulum

export function initSessionClock() {
  const info = document.getElementById('session-info');
  const wrap = document.getElementById('map-wrap');
  // ikinci cagri eski dugumleri kaldirip yenisini kurar (dinleyiciler bir kez)
  const old = document.getElementById('tb-clock');
  if (old) old.remove();
  if (floatView && floatView.host) floatView.host.remove();
  barView = null;
  floatView = null;
  if (info) {
    const host = el('div#tb-clock');
    info.after(host);
    barView = makeView(host, 'bar');
  }
  if (wrap) {
    const host = el('div#tb-clock-float.tb-clock-float.zm-noprint', { hidden: true });
    wrap.append(host);
    floatView = makeView(host, 'float');
  }
  liveNode = document.getElementById('clock-live');
  if (!liveNode) {
    liveNode = el('span#clock-live.sr-only', { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
    document.body.append(liveNode);
  }
  lastSig = '';
  if (!inited) {
    inited = true;
    store.on('change', onChange);
    store.on('viewAs', () => { lastSig = ''; onChange(); });
    store.on('presenting', () => { lastSig = ''; closeTimerPanel(); onChange(); });
    store.on('connection', (c) => {
      if (c) syncClock();
      if (pop) syncOfflineControls(pop, store.connected);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      runStep();
      syncClock();
    });
    window.addEventListener('resize', placePop);
    watchTopbar();
    registerPresentSlot('clock', {
      mount(slotEl) {
        if (!slotEl) return;
        presentView = makeView(slotEl, 'present');
        runStep();
      },
      unmount() {
        if (presentView && presentView.host) clear(presentView.host);
        presentView = null;
      },
    });
  }
  if (store.connected) syncClock();
  runStep();
}

export const init = initSessionClock;
