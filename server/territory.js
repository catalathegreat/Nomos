// Cok adimli ulke islemleri tek op (docs/SPEC-v7.md 3): toprak aktar, birlestir, bol. Adimlar mevcut ulke op'lariyla ayni
// kurallardan gecer; biri dusen islemde hicbir sey degismez, gunlukte tek satir olur.
//
// country:batch { steps: [{ kind, ...payload }], title?, titleEn? } (yalniz Kriz Masasi)
//   steps : istemcinin toprak aktar, birlestir ve bolde gonderdigi op turleri (BATCH_STEP_KINDS), sirayla mevcut
//           handler'larla uygulanir. Taslak (pending), gorunurluk, bag ve renk etiketi kurallari aynen o handler'larda.
//   title : gunluk basligi (TR; titleEn yoksa iki dilde de o). Yoksa adimlarin dokundugu varliklarin adlarindan
//           iki dilli ozet kurulur.
// Atomiklik: op basinda oturumun ust alanlari (s.countries, s.items ve adimlarin dokunabilecegi baska her dizi/nesne)
// sig kopyalanir. Varliklar yerinde degistirilmez (ops.js degismezlik kurali), bu yuzden sig kopya yeter: bir adim
// duserse her alan op basindaki icerige ve ayni nesne kimligine doner, rev ve gunluk artmaz (applyOp hata gorur).
// Basarida applyOp tek rev, tek gunluk satiri yazar; realtime.js tek yayin yapar (degisen kume adimlarin birlesimi).
// item:create adiminda istemci yeni ogenin kimligini kendisi verir (sonraki adimlar o kimlige bag yazar); kimlik
// gecersizse ya da kullanimdaysa islem duser (sessizce baska kimlik verilseydi sonraki adimlar bosa giderdi).
import { isAdmin } from '../shared/visibility.js';
import { countryNameOf } from './country-names.js';
import { oneCountryStamp } from './ops-helpers.js';

export const BATCH_STEP_KINDS = ['country:update', 'country:reset', 'item:create', 'item:update', 'item:delete',
  'items:delete', 'layer:delete', // SPEC-v47 A1: secimle ya da katmaniyla silinen ulkelerin topragi ayni islemde doner
  'gov:join', // SPEC-v40 B-01: birlesen ulkenin durumu ayni islemde katilir (taslak degilse)
  'gov:share']; // SPEC-v41 4: toprakla birlikte ulke durumunun payi (taslak degilse)
export const BATCH_MAX_STEPS = 1000; // topragi donen ulkenin her ili bir adimdir

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isPlain = (v) => isObj(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

// Oturumun ust alanlarinin sig kopyasi: dizi ve duz nesnelerin icerigi, digerlerinin degeri
function captureTop(s) {
  const saved = new Map();
  for (const k of Object.keys(s)) {
    const v = s[k];
    saved.set(k, { v, copy: Array.isArray(v) ? v.slice() : isPlain(v) ? { ...v } : undefined });
  }
  return saved;
}

// Ust alanlari kopyadaki icerige ve nesne kimligine geri dondur; op sirasinda eklenen alanlar silinir
function restoreTop(s, saved) {
  for (const k of Object.keys(s)) if (!saved.has(k)) delete s[k];
  for (const [k, { v, copy }] of saved) {
    if (Array.isArray(v)) {
      v.length = 0;
      for (const x of copy) v.push(x);
    } else if (copy) {
      for (const key of Object.keys(v)) delete v[key];
      Object.assign(v, copy);
    }
    s[k] = v;
  }
}

// Adimin dokundugu varligin iki dilli adi (gunluk ozeti icin)
function countryNames(s, code, before) {
  const ov = s.countries[code] || before[code];
  if (ov && (ov.name || ov.nameEn)) return { tr: ov.name || ov.nameEn, en: ov.nameEn || ov.name };
  const ne = countryNameOf(code);
  return { tr: (ne && (ne.nameTr || ne.name)) || code, en: (ne && (ne.name || ne.nameTr)) || code };
}

function itemNames(it, id) {
  if (!it) return { tr: id, en: id };
  return { tr: it.title || it.titleEn || id, en: it.titleEn || it.title || id };
}

const endDot = (m) => (/[.!?]$/.test(m) ? m : `${m}.`);

function summaryTitle(list) {
  const shown = list.slice(0, 4);
  const more = list.length - shown.length;
  const tr = shown.map((x) => x.tr).join(', ') + (more > 0 ? ` +${more}` : '');
  const en = shown.map((x) => x.en).join(', ') + (more > 0 ? ` +${more}` : '');
  return { tr: `Toprak değişikliği: ${tr}`, en: `Territory change: ${en}` };
}

export function registerTerritoryOps(H, helpers) {
  const { fail, setTitle } = helpers;

  H['country:batch'] = { admin: true, fn(s, P, op, r, ctx) {
    const steps = op.steps;
    if (!Array.isArray(steps) || !steps.length) fail('Toprak işleminde adım yok', 'The territory operation has no steps');
    if (steps.length > BATCH_MAX_STEPS) {
      fail(`Bir toprak işleminde en fazla ${BATCH_MAX_STEPS} adım olabilir`, `A territory operation can have at most ${BATCH_MAX_STEPS} steps`);
    }
    for (const key of ['title', 'titleEn']) {
      const v = op[key];
      if (v !== undefined && v !== null && typeof v !== 'string') fail('İşlem başlığı metin olmalı', 'The operation title must be text');
    }
    // Once butun adimlarin bicimi: izinsiz tur varsa hicbir adim calismaz
    for (const step of steps) {
      if (!isObj(step) || typeof step.kind !== 'string') fail('Toprak işleminde geçersiz adım', 'The territory operation has an invalid step');
      if (!BATCH_STEP_KINDS.includes(step.kind)) {
        const k = step.kind.slice(0, 40);
        fail(`Toprak işleminde izin verilmeyen adım: ${k}`, `Step not allowed in a territory operation: ${k}`);
      }
    }
    const saved = captureTop(s);
    const beforeCountries = { ...s.countries };
    const touched = new Map(); // 'country:KOD' | 'item:ID' -> iki dilli ad (gunluk ozeti)
    const created = [];
    const joined = [];
    const shared = [];
    let target = '';
    let n = 0;
    try {
      for (const step of steps) {
        n++;
        const h = H[step.kind];
        if (h.admin && !isAdmin(P)) fail('Bu işlem yalnız Kriz Masası (admin) içindir', 'This operation is for the Crisis Staff (admin) only');
        const sub = {
          changed: r.changed, broad: false, data: {}, log: null, kick: [], readOnly: false, target: '', title: '', titleEn: '', land: r.land,
        };
        const wanted = step.kind === 'item:create' && isObj(step.item) ? step.item.id : undefined;
        const prevItem = step.kind === 'item:delete' ? s.items.find((i) => i.id === step.id) : null;
        h.fn(s, P, { ...step }, sub, ctx);
        if (step.kind === 'item:create') {
          const id = sub.data && sub.data.item ? sub.data.item.id : '';
          if (wanted !== undefined && id !== wanted) fail('Yeni öğenin kimliği kullanılamadı', 'The new item\'s id could not be used');
          created.push(id);
        }
        if (step.kind === 'gov:join' && sub.data.joined.length) joined.push(...sub.data.joined);
        if (step.kind === 'gov:share') shared.push(...sub.data.shared);
        if (sub.broad) r.broad = true;
        if (sub.kick.length) r.kick.push(...sub.kick);
        if (!target && sub.target) target = sub.target;
        if (step.kind.startsWith('country:')) {
          const code = sub.target;
          if (code && !touched.has(`country:${code}`)) touched.set(`country:${code}`, code);
        } else if (step.kind === 'layer:delete') {
          touched.set(`layer:${sub.target}`, { tr: sub.title, en: sub.titleEn });
        } else if (!step.kind.startsWith('gov:') && sub.target && !touched.has(`item:${sub.target}`)) {
          touched.set(`item:${sub.target}`, itemNames(prevItem || s.items.find((i) => i.id === sub.target), sub.target));
        }
      }
    } catch (e) {
      restoreTop(s, saved);
      const shown = e && (e.expose || (e.constructor === Error && typeof e.messageEn === 'string'));
      if (!shown) throw e;
      fail(`Toprak işlemi yapılamadı (${n}. adım): ${endDot(e.message)} Harita değişmedi.`,
        `The territory operation failed (step ${n}): ${endDot(e.messageEn || e.message)} The map did not change.`);
    }
    oneCountryStamp(s, beforeCountries);
    r.target = target;
    const tr = typeof op.title === 'string' ? op.title.trim() : '';
    const en = typeof op.titleEn === 'string' ? op.titleEn.trim() : '';
    if (tr || en) {
      setTitle(r, tr, en);
    } else {
      const names = [...touched.entries()].map(([k, v]) => (k.startsWith('country:') ? countryNames(s, v, beforeCountries) : v));
      const sum = summaryTitle(names);
      setTitle(r, sum.tr, sum.en);
    }
    r.data = { steps: steps.length, created, ...(joined.length ? { joined } : {}), ...(shared.length ? { shared } : {}) };
  } };
}
