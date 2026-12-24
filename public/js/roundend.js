// Zorby Map: kurgusal Model BM kriz haritasi. Tur sonu penceresi (SPEC-v15 3, kol A).
// Tek pencerede dort adim: turu kaydet, oyun tarihini ilerlet, gunun saati ve hava, onceki turla karsilastirma ozetini
// bulten kutusuna taslak olarak koy. Yalniz Kriz Masasi; taraf gozuyle bakarken ve sunumda acilmaz. Yeni sunucu islemi
// ve yeni kalici alan yok: var olan snapshot:create, snapshot:compare ve TEK session:update sirayla gider, en son
// store.emit('bulletin:compose', metin). Otomatik yayin yok.
//
// Saf cekirdek (DOM yok, test/v15-tur-sonu.test.js): addDaysIso, parseDays, roundNumberFor, compareChoices, roundToDrop,
// planSteps (formdan sirali is listesi), nextStep / applyResult / clearError (adim durum makinesi), runSteps (sunucu
// cagrilari enjekte edilir), matchSavedRound (zaman asiminda kimlik kumesiyle esleme), roundEndBulletinText.
// Pencere (openRoundEnd) yalniz bu cekirdegi cagirir.
// SPEC-v35 1.6: hukumet karti olan komitede istege bagli besinci adim "Gelir ve giderleri isle (butun ulkeler)": tarih adimindan
// sonra TEK gov:settle { through: yeni tarih } (ids yok = butun kartlar). SPEC-v36 5'ten beri sunucu kasalari tarihle ayni islemde
// isler: pencerede besinci adim bilgi satirina doner ("Kasalar tarihle birlikte kendiliginden guncellenir"); planSteps'in settle
// gorevi saf cekirdekte (eski cagiranlar ve testler icin) kalir, pencere onu gondermez.
import { store } from './store.js';
import { op as realOp } from './api.js';
import { el, modal, toast } from './ui.js';
import { offlineWriteText } from './offline.js';
import { t } from '/shared/i18n.js';
import { mapSame, withPointName } from '/shared/given-names.js';
import { TIMES, WEATHERS, conditionsOf, gameDateOf, noticeSettleSkipped, noticeMoves, noticeSiege, dueBox, shiftGameDate } from './gamedate.js';
import { compareBulletinText } from './updates.js';
import { isAutoRound, manualRounds, nextRoundNumber, previousRound, roundToDrop, savePointNames, ROUNDS_MAX } from './rounds.js';
import { dropText } from './round-text.js';
import { joinBilingual } from '/shared/bulletin-text.js';
import { formatGameDate } from '/shared/civil.js';
import { BULLETIN_TEXT_MAX } from '/shared/bulletins.js';

export const DAYS_MIN = 1;
export const DAYS_MAX = 365;
export const ROUND_NAME_MAX = 120; // shared/schema.js LIMITS.name (sunucu da kirpar)
// Karsilastirmanin "to" alani icin yer tutucu: bu calismada kaydedilen turun kimligi calisirken konur
export const SAVED_ROUND = '\u0000saved';
export const UNKNOWN_TEXT = Object.freeze({
  tr: 'Kayıt noktasının alınıp alınmadığı anlaşılamadı; Geçmiş panelinden bakın.',
  en: 'Could not tell whether the save point was taken; check the History panel.',
});

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (x, w = 2) => String(x).padStart(w, '0');

// ---------------------------------------------------------------- saf yardimcilar

// "YYYY-MM-DD" + n gun (n tam sayi 1-365), UTC. Gecersiz tarih ya da 9999 yilini asan sonuc null (sunucu
// normalizeGameDate reddederdi; shared/schema.js addGameDays 9999-12-31'de durur, burada adim hata verir).
export function addDaysIso(iso, n) {
  if (!Number.isInteger(n) || n < DAYS_MIN || n > DAYS_MAX) return null;
  const m = typeof iso === 'string' ? ISO_RE.exec(iso) : null;
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1) return null;
  const dt = new Date(Date.UTC(2000, mo - 1, d));
  dt.setUTCFullYear(y); // iki haneli yil Date.UTC'de 19xx olurdu
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  dt.setUTCDate(dt.getUTCDate() + n);
  const yy = dt.getUTCFullYear();
  if (yy > 9999) return null;
  return `${pad(yy, 4)}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

// Gun sayisi kutusu: 1-365 tam sayi, yoksa null
export function parseDays(text) {
  if (typeof text === 'number') return Number.isInteger(text) && text >= DAYS_MIN && text <= DAYS_MAX ? text : null;
  const s = typeof text === 'string' ? text.trim() : '';
  if (!/^\d{1,3}$/.test(s)) return null;
  const n = Number(s);
  return n >= DAYS_MIN && n <= DAYS_MAX ? n : null;
}

// "Tur {n} sonu" onerisindeki n; liste alinamadiysa null (oneri "Tur sonu" olur)
export function roundNumberFor(list) {
  return Array.isArray(list) ? nextRoundNumber(list) : null;
}

// Karsilastirma secimi: elle kaydedilenler yeniden eskiye, sonra otomatikler; dosyasi olmayan tur listede yok.
// Varsayilan "onceki tur" (rounds.js previousRound); yoksa null ve adim pasif.
export function compareChoices(list) {
  const arr = Array.isArray(list) ? list.filter((x) => isObj(x) && typeof x.id === 'string' && x.missing !== true) : [];
  const byNew = (a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
  const manual = manualRounds(arr).sort(byNew).map((x) => ({ ...x, auto: false }));
  const auto = arr.filter((x) => isAutoRound(x)).sort(byNew).map((x) => ({ ...x, auto: true }));
  const prev = previousRound(arr);
  return { options: [...manual, ...auto], defaultId: prev ? prev.id : null };
}

export { ROUNDS_MAX, roundToDrop };

// Tarih uyarisinin kodu: pencere yalniz bu hatada gordugu tarihi tazeler (dogrulama Y-1)
export const DATE_CHANGED = 'date-changed';
const err = (step, tr, en, vars, code) => ({ step, tr, en, ...(vars ? { vars } : {}), ...(code ? { code } : {}) });

// Durum: done = { adimNo: true }, savedId (bu calismada kaydedilen tur), cmp (alinmis karsilastirma), unknown (tur
// kaydi zaman asiminda belirsiz kaldi), error ({ step, message } ya da null), finished (sunucu adimlari bitti),
// composePending (pencere kapaninca bulten taslagi konacak)
export function initialState() {
  return { done: {}, savedId: null, cmp: null, unknown: false, error: null, finished: false, composePending: false };
}

// form: { save: { on, name }, date: { on, days }, cond: { on, time, weather }, compare: { on, fromId }, settle: { on } }
// ctx: { gameDate (o anki), suggestedName }. Tarih uygulama aninda store'daki o anki degerden hesaplanir.
// -> { tasks: [{ key, steps, kind, payload }], error: null | { step, tr, en } }. Hata varsa hicbir is yok.
export function planSteps(form, ctx = {}, state = initialState()) {
  const f = isObj(form) ? form : {};
  const st = isObj(state) ? state : initialState();
  const done = isObj(st.done) ? st.done : {};
  const tasks = [];
  const on = (k) => !!(isObj(f[k]) && f[k].on);
  const fail = (e) => ({ tasks: [], error: e });

  const saving = on('save') && !done[1];
  if (saving) {
    let name = String(f.save.name == null ? '' : f.save.name).trim();
    if (!name) name = String(ctx.suggestedName || '').trim();
    tasks.push({ key: 'save', steps: [1], kind: 'snapshot:create', payload: savePointNames(Array.from(name).slice(0, ROUND_NAME_MAX).join('')) });
  }

  const comparing = on('compare') && !done[4];
  if (comparing && !st.cmp) {
    const from = f.compare.fromId;
    if (typeof from !== 'string' || !from) {
      return fail(err(4, 'Karşılaştırılacak önceki kayıt yok.', 'There is no previous save point to compare with.'));
    }
    let to = 'current';
    if (saving) to = SAVED_ROUND;
    else if (done[1] && st.savedId) to = st.savedId;
    tasks.push({ key: 'compare', steps: [4], kind: 'snapshot:compare', payload: { from, to } });
  }

  const settings = {};
  const steps = [];
  if (on('date') && !done[2]) {
    const days = parseDays(f.date.days);
    if (days === null) {
      return fail(err(2, 'Gün sayısı 1 ile 365 arasında bir tam sayı olmalı', 'The number of days must be a whole number from 1 to 365'));
    }
    if (!ctx.gameDate) {
      return fail(err(2, 'Oyun tarihi yok. Tarihi üstteki tarih yongasından ekleyin.', 'No game date set. Add one from the date chip at the top.'));
    }
    // Pencere acikken tarih baska yerden (ikinci Kriz Masasi sekmesinin tur sonu) degistiyse hicbir adim calismadan
    // durulur: tarih iki kez ilerlemesin, ayni adla ikinci tur kaydedilmesin (inceleme R2-3)
    if (typeof ctx.expectedDate === 'string' && ctx.expectedDate && ctx.gameDate !== ctx.expectedDate) {
      return fail(err(2, 'Oyun tarihi pencere açıldıktan sonra değişti ({date}). Önizlemeye bakın; yine de ilerletmek için yeniden uygulayın.',
        'The game date changed after this window opened ({date}). Check the preview; apply again to advance it anyway.', { date: formatGameDate(ctx.gameDate) }, DATE_CHANGED));
    }
    const next = addDaysIso(ctx.gameDate, days);
    if (!next) return fail(err(2, 'Yeni tarih geçerli bir gün değil', 'The new date is not a valid day'));
    settings.gameDate = next;
    steps.push(2);
  }
  if (on('cond') && !done[3]) {
    const c = conditionsOf({ time: f.cond.time, weather: f.cond.weather });
    settings.conditions = { time: c.time, weather: c.weather };
    steps.push(3);
  }
  if (steps.length) tasks.push({ key: 'settings', steps, kind: 'session:update', payload: { patch: { settings } } });

  // SPEC-v35 1.6: gelir ve giderler tarihten sonra, yeni tarihe kadar (tarih bu calismada ilerlemiyorsa bugunku tarihe kadar).
  // Sunucu through'un oturumun oyun tarihine esit oldugunu denetler: iki sekme ayni gunleri iki kez islemez.
  if (on('settle') && !done[5]) {
    const through = settings.gameDate || ctx.gameDate;
    if (!through) {
      return fail(err(5, 'Oyun tarihi yok. Tarihi üstteki tarih yongasından ekleyin.', 'No game date set. Add one from the date chip at the top.'));
    }
    tasks.push({ key: 'settle', steps: [5], kind: 'gov:settle', payload: { through } });
  }

  if (comparing) tasks.push({ key: 'compose', steps: [4], kind: 'compose', payload: null });

  if (!tasks.length) return fail(err(0, 'En az bir adım seçin', 'Choose at least one step'));
  return { tasks, error: null };
}

const taskDone = (task, st) => {
  if (task.key === 'compare') return !!st.cmp;
  if (task.key === 'compose') return false;
  return task.steps.every((n) => st.done[n]);
};

// Siradaki sunucu isi; hata varken ya da kalan sunucu isi yoksa null (bulten adimi istemcide, pencere kapaninca)
export function nextStep(tasks, state) {
  if (!state || state.error) return null;
  for (const task of tasks || []) {
    if (task.kind === 'compose') return null;
    if (!taskDone(task, state)) return task;
  }
  return null;
}

// outcome: { ok: true, data } | { ok: false, error } | { unknown: true }. Yeni durum doner, eskisi degismez.
export function applyResult(state, task, outcome) {
  const st = { ...state, done: { ...state.done } };
  const o = isObj(outcome) ? outcome : {};
  if (o.unknown) {
    st.unknown = true;
    st.error = { step: task.steps[0], message: t(UNKNOWN_TEXT.tr, UNKNOWN_TEXT.en) };
    return st;
  }
  if (!o.ok) {
    const e = o.error;
    const message = e && e.message ? String(e.message) : t('İşlem reddedildi', 'The action was rejected');
    st.error = { step: task.steps[0], message };
    return st;
  }
  const data = isObj(o.data) ? o.data : {};
  if (task.key === 'save') {
    st.unknown = false;
    st.savedId = isObj(data.snapshot) && typeof data.snapshot.id === 'string' ? data.snapshot.id : null;
    st.done[1] = true;
  } else if (task.key === 'compare') {
    st.cmp = isObj(data.compare) ? data.compare : {};
  } else {
    for (const n of task.steps) st.done[n] = true;
    // SPEC-v36 5: tarih adiminin yanitinda kasalarin islenme sonucu (islenen, baslayan, atlanan kartlar)
    if (task.key === 'settings' && isObj(data.settle)) st.settle = data.settle;
    if (task.key === 'settings' && isObj(data.siege)) st.siege = data.siege; // SPEC-v44 1.5
  }
  return st;
}

export function clearError(state) {
  return { ...state, done: { ...state.done }, error: null };
}

// Zaman asiminda tur gitti mi: pencere acilirken alinan kimlik kumesinde olmayan ve adi gonderilenle ayni olan tur.
// Saat okunmaz (createdAt sunucu saatidir, pencere acilisi istemci saati; K-6).
export function matchSavedRound(list, knownIds, name) {
  if (!Array.isArray(list) || !(knownIds instanceof Set)) return null;
  const want = Array.from(String(name || '').trim()).slice(0, ROUND_NAME_MAX).join('');
  let best = null;
  for (const x of list) {
    if (!isObj(x) || typeof x.id !== 'string' || knownIds.has(x.id)) continue;
    if (String(x.name || '').trim() !== want) continue;
    if (!best || (Number(x.createdAt) || 0) >= (Number(best.createdAt) || 0)) best = x;
  }
  return best;
}

// Tur kaydinin belirsizligini listeyle cozmeye calisir -> { state, resend }. Kimlik kumesi yoksa (pencere acilirken
// liste alinamadi) karar verilemez: belirsiz.
async function reconcileSave(state, task, deps) {
  let list = null;
  if (deps.knownIds instanceof Set) {
    try { list = await deps.listRounds(); } catch { list = null; }
  }
  if (!Array.isArray(list)) return { state: applyResult(state, task, { unknown: true }), resend: false };
  const hit = matchSavedRound(list, deps.knownIds, task.payload.name);
  if (hit) return { state: applyResult(state, task, { ok: true, data: { snapshot: hit } }), resend: false };
  return { state: { ...state, unknown: false }, resend: true };
}

// Sunucu adimlarini sirayla calistirir, ilk hatada durur. deps: { op(kind, payload) -> Promise<data>,
// listRounds() -> Promise<list>, knownIds: Set | null }. Zaman asimi yalniz e.code === 'timeout' iken listeye bakar
// (offline islemin hic gitmedigini soyler). Belirsiz tur kaydi listeyle cozulmeden yeniden gonderilmez.
export async function runSteps(tasks, state, deps) {
  let st = state.error ? clearError(state) : { ...state, done: { ...state.done } };
  for (;;) {
    const task = nextStep(tasks, st);
    if (!task) break;
    if (task.key === 'save' && st.unknown) {
      const r = await reconcileSave(st, task, deps);
      st = r.state;
      if (st.error) break;
      if (!r.resend) continue;
    }
    const payload = task.key === 'compare' && task.payload.to === SAVED_ROUND ? { ...task.payload, to: st.savedId } : task.payload;
    try {
      const data = await deps.op(task.kind, payload);
      st = applyResult(st, task, { ok: true, data });
    } catch (e) {
      if (task.key === 'save' && e && e.code === 'timeout') {
        const r = await reconcileSave(st, task, deps);
        st = r.state;
        if (r.resend) st = applyResult(st, task, { ok: false, error: e });
      } else {
        st = applyResult(st, task, { ok: false, error: e });
      }
    }
    if (st.error) break;
  }
  if (!st.error) {
    st.finished = true;
    st.composePending = (tasks || []).some((x) => x.kind === 'compose');
  }
  return st;
}

// Birincil dugmenin adi: ilk calismadan sonra "Kalanlari uygula"
export function applyLabel(state) {
  // yalniz yapilmis is sayilir: istemci dogrulama hatasi (hicbir adim calismadi) "Kalanlari uygula" demez (inceleme R3-3)
  const started = !!state && (Object.keys(state.done || {}).length > 0 || !!state.cmp || !!state.unknown);
  return started ? { tr: 'Kalanları uygula', en: 'Apply the rest' } : { tr: 'Uygula', en: 'Apply' };
}

const condLine = (c, en) => {
  const time = TIMES.find((x) => x.key === c.time);
  const weather = WEATHERS.find((x) => x.key === c.weather);
  return [time, weather].filter(Boolean).map((x) => (en ? x.labelEn : x.label)).join(' · ');
};

function splitBase(text) {
  const i = text.indexOf('\n\n');
  return i < 0 ? [text, ''] : [text.slice(0, i), text.slice(i + 2)];
}

// Bulten ozeti: compareBulletinText sayilari; tarih ya da kosullar verildiyse her paragrafin basina tek satir. Iki dil
// tek kutuda (joinBilingual), tarih shared/civil.js formatGameDate ile. Oge, ulke ve taraf adi yok.
export function roundEndBulletinText(cmp, extra = {}) {
  const [trBase, enBase] = splitBase(compareBulletinText(cmp));
  const x = isObj(extra) ? extra : {};
  const date = formatGameDate(x.gameDate);
  const cond = isObj(x.conditions) ? conditionsOf(x.conditions) : null;
  if (!date && !cond) return joinBilingual(trBase, enBase, BULLETIN_TEXT_MAX);
  const head = (en) => {
    const c = cond ? condLine(cond, en) : '';
    if (date) return `${en ? 'Game date' : 'Oyun tarihi'}: ${[date, c].filter(Boolean).join(' · ')}`;
    return `${en ? 'Conditions' : 'Koşullar'}: ${c}`;
  };
  return joinBilingual(`${head(false)}\n${trBase}`, `${head(true)}\n${enBase}`, BULLETIN_TEXT_MAX);
}

// ---------------------------------------------------------------- pencere

let openNow = false;
const canOpen = () => store.isAdmin() && !store.isViewingAs();

function roundLabel(x) {
  const name = (t(x.name || '', x.nameEn || '') || x.name || x.nameEn || '').trim();
  return x.auto ? `${name} ${t('(otomatik)', '(automatic)')}` : name;
}

async function fetchRounds(op) {
  const r = await op('snapshot:list', {});
  return mapSame(r && Array.isArray(r.snapshots) ? r.snapshots : [], withPointName);
}

// deps (test icin): { op, listRounds }. main.js ve log.js argumansiz cagirir. Doner: son durum (ya da acilmadiysa null)
export async function openRoundEnd(deps = {}) {
  if (openNow || !canOpen()) return null;
  openNow = true;
  try {
    return await runWindow(isObj(deps) ? deps : {});
  } finally {
    openNow = false;
  }
}

async function runWindow(deps) {
  const op = typeof deps.op === 'function' ? deps.op : realOp;
  const listRounds = typeof deps.listRounds === 'function' ? deps.listRounds : () => fetchRounds(op);
  let list = null;
  try { list = await listRounds(); } catch { list = null; }
  if (!canOpen()) return null;
  const knownIds = Array.isArray(list) ? new Set(list.filter(isObj).map((x) => x.id)) : null;
  const suggestFor = (l) => {
    const n = roundNumberFor(l);
    return n === null ? t('Kayıt noktası', 'Save point') : t('Kayıt {n}', 'Save point {n}', { n });
  };
  let suggested = suggestFor(list);
  let choices = compareChoices(list);
  const drop = roundToDrop(list);
  let state = initialState();

  // ---- adim kutulari
  let seq = 0;
  const base = `re-${Date.now().toString(36)}`;
  const uid = (p) => `${base}-${p}-${++seq}`;
  const stepBox = (num, titleTr, titleEn, checked, fields) => {
    const id = uid(`s${num}`);
    const box = el('fieldset.re-step', { 'data-step': String(num) });
    const cb = el('input.re-cb', { type: 'checkbox', id: `${id}-cb`, 'aria-controls': `${id}-body` });
    cb.checked = !!checked;
    const doneTag = el('span.re-step-done', { hidden: true }, ` ${t('(Yapıldı)', '(Done)')}`);
    const legend = el('legend.re-legend', {},
      el('label.re-check', { for: `${id}-cb` }, cb, el('span.re-step-title', {}, t(titleTr, titleEn), doneTag)));
    const body = el('div.re-step-body', { id: `${id}-body` }, ...fields);
    const status = el('p.re-status', { role: 'status', id: `${id}-status` });
    box.append(legend, body, status);
    return { num, box, cb, body, status, doneTag };
  };

  // 1. turu kaydet
  const nameInput = el('input.input.re-name', { type: 'text', maxlength: String(ROUND_NAME_MAX), autocomplete: 'off' });
  nameInput.value = suggested;
  const s1Fields = [el('label.field.re-field', {}, el('span', {}, t('Kayıt adı', 'Save point name')), nameInput)];
  if (!Array.isArray(list)) {
    s1Fields.push(el('p.hint.re-note', {}, t('Kayıt noktaları yüklenemedi; ad önerisinde kayıt numarası yok.', 'Save points could not be loaded; the suggested name has no number.')));
  }
  if (drop) {
    s1Fields.push(el('p.hint.re-note', {}, dropText(roundLabel(drop))));
  }
  const s1 = stepBox(1, 'Kayıt noktası al', 'Take a save point', true, s1Fields);

  // 2. oyun tarihini ilerlet
  const daysInput = el('input.input.re-days', { type: 'number', inputmode: 'numeric', min: String(DAYS_MIN), max: String(DAYS_MAX), step: '1' });
  daysInput.value = '1';
  const preview = el('p.re-preview', { 'aria-live': 'polite' });
  // SPEC-v46 AR-17: kutudaki sayi gun kalir; dugmeler oyun tarihinden o adima kac gun oldugunu yazar
  const quick = el('div.re-quick', { role: 'group', 'aria-label': t('Hızlı seçim', 'Quick choice') }, ...[
    [t('+1 gün', '+1 day'), { days: 1 }], [t('+1 hafta', '+1 week'), { days: 7 }], [t('+1 ay', '+1 month'), { months: 1 }], [t('+3 ay', '+3 months'), { months: 3 }],
  ].map(([text, step], i) => el('button.btn.sm.re-q', {
    type: 'button', dataset: { field: `re.quick.${i}` },
    onclick: () => { daysInput.value = String((Date.parse(shiftGameDate(gameDateOf(), step)) - Date.parse(gameDateOf())) / 86400000); edited(); },
  }, text)));
  const daysErr = el('p.re-error', { id: uid('days-err'), hidden: true });
  const due = dueBox(); // SPEC-v44 2.2: o gune kadar gunu gelecek isler
  const noDate = el('p.hint.re-note', { hidden: true }, t('Oyun tarihi yok. Tarihi üstteki tarih yongasından ekleyin.', 'No game date set. Add one from the date chip at the top.'));
  const s2 = stepBox(2, 'Oyun tarihini ilerlet', 'Advance the game date', !!gameDateOf(), [
    quick, el('div.re-days-row', {}, el('label.field.re-field.re-days-field', {}, el('span', {}, t('Gün sayısı', 'Number of days')), daysInput), preview),
    daysErr, due.node, noDate,
  ]);

  // 3. gunun saati ve hava
  const cond0 = conditionsOf();
  const timeSel = el('select.select.re-time', {});
  for (const x of TIMES) timeSel.append(el('option', { value: x.key }, t(x.label, x.labelEn)));
  const weatherSel = el('select.select.re-weather', {});
  for (const x of WEATHERS) weatherSel.append(el('option', { value: x.key }, t(x.label, x.labelEn)));
  timeSel.value = cond0.time;
  weatherSel.value = cond0.weather;
  const s3 = stepBox(3, 'Günün saati ve hava', 'Time of day and weather', false, [
    el('div.re-cond', {},
      el('label.field.re-field', {}, el('span', {}, t('Günün saati', 'Time of day')), timeSel),
      el('label.field.re-field', {}, el('span', {}, t('Hava', 'Weather')), weatherSel)),
  ]);

  // 5. kasalar (SPEC-v36 5): yalniz hukumet karti olan komitede, tarih adiminin hemen altinda bilgi satiri. Sunucu tarih ilerleyince
  // butun kasalari ayni islemde isler; ayri adim ve isaret kutusu yok.
  const govList = isObj(store.raw.govs) ? Object.values(store.raw.govs).filter(isObj) : [];
  const s5 = govList.length ? el('div.re-info', { 'data-step': '5' },
    el('p.re-info-title', {}, t('Kasalar tarihle birlikte kendiliğinden güncellenir', 'Treasuries update by themselves with the date')),
    el('p.hint.re-note', {}, t('Her ülkenin geliri, gideri, ordusu, borç faizi ve tesisleri geçen gün kadar kasasına yazılır; Ctrl+Z tarihi ve kasaları birlikte geri alır.',
      'The income, spending, army, debt interest and facilities of each country go into its treasury for the days that pass; Ctrl+Z undoes the date and the treasuries together.'))) : null;

  // 4. karsilastirma ozeti
  const fromSel = el('select.select.re-from', {});
  const fillFrom = () => {
    fromSel.textContent = '';
    for (const x of choices.options) fromSel.append(el('option', { value: x.id }, roundLabel(x)));
    if (choices.defaultId) fromSel.value = choices.defaultId;
  };
  fillFrom();
  const s4Fields = [];
  if (choices.defaultId) {
    s4Fields.push(el('label.field.re-field', {}, el('span', {}, t('Neyle karşılaştırılsın', 'Compare with')), fromSel));
  } else {
    s4Fields.push(el('p.hint.re-note', {}, Array.isArray(list)
      ? t('Karşılaştırılacak önceki kayıt yok.', 'There is no previous save point to compare with.')
      : t('Kayıt noktaları yüklenemedi; karşılaştırma yapılamaz.', 'Save points could not be loaded; there is nothing to compare.')));
  }
  s4Fields.push(el('p.hint.re-note', {}, t("Metin yayınlanmaz, bülten kutusuna taslak olarak konur. Sayılar gizli öğeleri de içerir; görünürlük 'Sadece Kriz Masası' ile başlar.",
    "The text is not published; it goes into the bulletin box as a draft. The counts include hidden items; visibility starts as 'Crisis Staff only'.")));
  const s4 = stepBox(4, 'Önceki kayıtla karşılaştır, bülten kutusuna koy', 'Compare with the previous save point, put it in the bulletin box', !!choices.defaultId, s4Fields);

  const steps = [s1, s2, s3, s4];
  const reason = el('p.re-reason', { role: 'status', hidden: true });
  const body = el('div.re-body', {}, s1.box, s2.box, s5, s3.box, s4.box, reason); // kasa bilgisi tarihin hemen altinda

  let ctxRef = null;
  let closed = false;
  const applyBtn = () => (ctxRef ? ctxRef.box.querySelector('.btn.primary') : null);

  const dateMissing = () => !gameDateOf();
  // Pasif adim: yapildi, belirsiz tur kaydi (listeyle cozulmeden yeniden gonderilmez), tarih yok, onceki tur yok
  const stepLocked = (s) => !!state.done[s.num] || (s.num === 1 && state.unknown)
    || ((s.num === 2 || s.num === 5) && dateMissing()) || (s.num === 4 && !choices.defaultId);

  const paintPreview = () => {
    const cur = gameDateOf();
    noDate.hidden = !!cur || !!state.done[2];
    const days = parseDays(daysInput.value);
    const bad = !state.done[2] && s2.cb.checked && !!cur && days === null;
    daysInput.setAttribute('aria-invalid', bad ? 'true' : 'false');
    if (bad) {
      daysErr.textContent = t('Gün sayısı 1 ile 365 arasında bir tam sayı olmalı', 'The number of days must be a whole number from 1 to 365');
      daysInput.setAttribute('aria-describedby', daysErr.id);
    } else {
      daysErr.textContent = '';
      daysInput.removeAttribute('aria-describedby');
    }
    daysErr.hidden = !bad;
    if (state.done[2] || !cur) due.show('');
    if (state.done[2]) return;
    if (!cur) { preview.textContent = ''; return; }
    const next = days === null ? null : addDaysIso(cur, days);
    due.show(next);
    preview.textContent = next ? `${formatGameDate(cur)} → ${formatGameDate(next)}` : formatGameDate(cur);
  };

  const formNow = () => ({
    save: { on: s1.cb.checked, name: nameInput.value },
    date: { on: s2.cb.checked && !dateMissing(), days: daysInput.value },
    cond: { on: s3.cb.checked, time: timeSel.value, weather: weatherSel.value },
    compare: { on: s4.cb.checked && !!choices.defaultId, fromId: fromSel.value || choices.defaultId },
    settle: { on: false }, // SPEC-v36 5: kasalar tarihle sunucuda islenir
  });

  const paint = () => {
    if (closed) return;
    for (const s of steps) {
      const done = !!state.done[s.num];
      if (done) s.cb.checked = true;
      else if (((s.num === 2 || s.num === 5) && dateMissing()) || (s.num === 4 && !choices.defaultId)) s.cb.checked = false;
      else if (s.num === 1 && state.unknown) s.cb.checked = true;
      s.cb.disabled = stepLocked(s);
      s.doneTag.hidden = !done;
      const fieldsOff = s.cb.disabled || !s.cb.checked;
      for (const f of s.body.querySelectorAll('input, select, .re-q')) f.disabled = fieldsOff;
      const errHere = state.error && state.error.step === s.num ? state.error.message : '';
      s.box.dataset.state = done ? 'done' : (errHere ? 'error' : (s.cb.checked ? 'on' : 'off'));
      // fieldset odak alamaz: aria-invalid yalniz alanda (gun kutusu), yoksa ui.js refocus odagi body'ye dusururdu (R3-1)
      s.box.removeAttribute('aria-invalid');
      // gun kutusunun kendi hata satiri gorunurken ayni cumle durum satirinda ikinci kez yazilmaz (R3-3)
      const dup = errHere && state.error.local && s.num === 2 && daysErr.textContent === errHere;
      s.status.textContent = done ? t('Bu adım yapıldı.', 'This step is done.') : (dup ? '' : errHere);
      s.status.hidden = !s.status.textContent;
    }
    paintPreview();
    const plan = planSteps(formNow(), { gameDate: gameDateOf(), suggestedName: suggested }, state);
    const nothing = !!(plan.error && plan.error.step === 0);
    let why = '';
    if (!store.connected) why = offlineWriteText();
    else if (!canOpen()) why = t('Taraf gözüyle bakarken uygulanamaz.', 'This cannot be applied while viewing as a party.');
    else if (nothing) why = t(plan.error.tr, plan.error.en);
    reason.textContent = why;
    reason.hidden = !why;
    const b = applyBtn();
    if (b) {
      const lbl = applyLabel(state);
      b.textContent = t(lbl.tr, lbl.en);
      b.disabled = !store.connected || !canOpen() || nothing;
    }
  };

  // Form degisince istemci dogrulamasinin hatasi (state.error.local) kalkar: duzeltilmis degerin yaninda eski hata
  // durmasin (inceleme R3-2). Sunucu hatasi oldugu gibi kalir.
  const edited = () => {
    if (state.error && state.error.local) state = clearError(state);
    paint();
  };
  for (const s of steps) s.cb.addEventListener('change', edited);
  // secim degisince adim 3 kendiliginden isaretlenir
  const autoCheck3 = () => { if (!s3.cb.disabled) s3.cb.checked = true; edited(); };
  timeSel.addEventListener('change', autoCheck3);
  weatherSel.addEventListener('change', autoCheck3);
  daysInput.addEventListener('input', edited);
  nameInput.addEventListener('input', edited);
  fromSel.addEventListener('change', edited);

  const offs = [store.on('change', paint), store.on('connection', paint), store.on('viewAs', paint)];

  // Pencere acilirken gorulen oyun tarihi; baska sekme degistirirse ilk basista uyarilir, ikinci basista yeni tarihle
  // ilerlenir (R2-3)
  let dateSeen = gameDateOf();
  const focusStep = (n) => {
    const bad = steps.find((s) => s.num === n);
    if (!bad) return;
    const target = n === 2 && daysInput.getAttribute('aria-invalid') === 'true' && !daysInput.disabled ? daysInput
      : (bad.cb.disabled ? bad.status : bad.cb);
    setTimeout(() => { try { target.focus(); } catch { /* odak yok */ } }, 0);
  };

  // Tarih uyarisi oteki sekmenin tur sonu uyguladigini soyler: liste yeniden okunur. Kriz Masasinin dokunmadigi ad
  // onerisi ve "onceki tur" secimi tazelenir (ayni adla ikinci tur kaydedilmesin, ozet oteki sekmenin turundan
  // baslasin); elle yazilan ad ve secilen tur oldugu gibi kalir. Onceki tur adimi basta pasifse acilmaz (R2-3 kalani).
  const refreshRounds = async () => {
    let fresh = null;
    try { fresh = await listRounds(); } catch { fresh = null; }
    if (closed || !Array.isArray(fresh)) return;
    if (knownIds) for (const x of fresh) if (isObj(x) && typeof x.id === 'string') knownIds.add(x.id);
    const nextName = suggestFor(fresh);
    if (!state.done[1] && nameInput.value.trim() === suggested) nameInput.value = nextName;
    suggested = nextName;
    const nextChoices = compareChoices(fresh);
    if (!state.done[4] && !state.cmp && choices.defaultId && nextChoices.defaultId && fromSel.value === choices.defaultId) {
      choices = nextChoices;
      fillFrom();
    }
    paint();
  };

  const apply = async () => {
    if (!store.connected || !canOpen()) { paint(); return false; }
    const plan = planSteps(formNow(), { gameDate: gameDateOf(), suggestedName: suggested, expectedDate: dateSeen }, state);
    if (plan.error) {
      state = { ...clearError(state), error: { step: plan.error.step, message: t(plan.error.tr, plan.error.en, plan.error.vars), local: true } };
      paint();
      // odak hatali alana ya da adimin kutusuna (R3-1)
      focusStep(plan.error.step);
      // gorulen tarih yalniz tarih uyarisinda tazelenir: araya giren bir gun hatasi uyariyi yutmasin (dogrulama Y-1)
      if (plan.error.code === DATE_CHANGED) {
        dateSeen = gameDateOf();
        await refreshRounds();
      }
      return false;
    }
    const settleBefore = state.settle;
    const siegeBefore = state.siege;
    state = await runSteps(plan.tasks, state, { op, listRounds, knownIds });
    if (state.settle && state.settle !== settleBefore) { noticeSettleSkipped({ settle: state.settle }); noticeMoves({ settle: state.settle }); }
    if (state.siege && state.siege !== siegeBefore) noticeSiege({ siege: state.siege });
    if (state.unknown) toast(t(UNKNOWN_TEXT.tr, UNKNOWN_TEXT.en), 'error', 8000);
    if (!state.finished) {
      paint();
      const bad = state.error && steps.find((s) => s.num === state.error.step);
      if (bad) setTimeout(() => { try { (bad.cb.disabled ? bad.status : bad.cb).focus(); } catch { /* odak yok */ } }, 0);
      return false;
    }
    return 'done';
  };

  let result;
  try {
    result = await modal({
      title: t('Tarihi ilerlet', 'Advance the date'),
      body,
      autoFocusInput: false,
      extraClass: 're-modal',
      actions: [
        { label: t('Vazgeç', 'Cancel'), value: null },
        { label: t('Uygula', 'Apply'), kind: 'primary', onClick: apply },
      ],
      onOpen: (ctx) => {
        ctxRef = ctx;
        ctx.afterWork = paint;
        paint();
        setTimeout(() => { try { nameInput.focus(); nameInput.select(); } catch { /* odak yok */ } }, 30);
      },
    });
  } finally {
    closed = true;
    for (const off of offs) off();
  }

  if (result !== 'done') {
    if (Object.keys(state.done).length) toast(summaryText(state, suggested, nameInput.value, true), 'info', 6000);
    return state;
  }
  toast(summaryText(state, suggested, nameInput.value, false), 'ok');
  if (state.composePending && state.cmp) {
    const extra = {};
    if (state.done[2] || state.done[3]) {
      const d = gameDateOf();
      if (d) extra.gameDate = d;
      extra.conditions = conditionsOf();
    }
    // compose kurali panels/updates.js'te: duzenleme surerken hicbir sey degismez ve kendi bildirimini verir
    store.emit('bulletin:compose', roundEndBulletinText(state.cmp, extra));
  }
  return state;
}

// Tarih adiminda en az bir kart gercekten islendi mi (islenen ya da tarihle baslayan); yalniz atlanan kart varsa hayir
export function settledAny(settle) {
  if (!isObj(settle)) return false;
  const n = (k) => (Array.isArray(settle[k]) ? settle[k].length : 0);
  return n('settled') + n('started') > 0;
}

// Tek satir: yapilan adimlar. partial: pencere bitmeden kapatildi
function summaryText(state, suggested, typed, partial) {
  const parts = [];
  if (state.done[1]) parts.push(t('"{name}" kayıt noktası alındı', 'save point "{name}" taken', { name: String(typed || '').trim() || suggested }));
  if (state.done[2]) parts.push(t('tarih {date}', 'date {date}', { date: formatGameDate(gameDateOf()) }));
  if (state.done[3]) parts.push(t('koşullar güncellendi', 'conditions updated'));
  if (state.done[5]) parts.push(t('gelir ve giderler işlendi', 'income and expenses processed'));
  else if (state.done[2] && settledAny(state.settle)) parts.push(t('kasalar güncellendi', 'treasuries updated'));
  const list = parts.join(', ');
  // Adimlar istege bagli: metin yalniz yapilani sayar (tarih ilerlemediyse "tarih ilerletildi" demez)
  if (partial) return t('Yarım kaldı: {list}.', 'Left unfinished: {list}.', { list });
  return list ? t('Tamamlandı: {list}.', 'Done: {list}.', { list }) : t('Tamamlandı.', 'Done.');
}
