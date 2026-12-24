// Zorby Map: kurgusal Model BM kriz haritasi. Hazir kriz guncellemeleri cekirdegi (SPEC-v16 6, kol D). Zararsiz kod.
// Oturum alani `prepared: [paket]` yalniz Kriz Masasinindir (delegeye hicbir yoldan gitmez). Bos liste diske yazilmaz.
// Paket (tasarim raporu 2.1): { id, title, text, media?, visibility, place? | itemId?, pinned?, reveal?, saveRound?,
// roundName?, crises?, createdAt, updatedAt }. Bos ya da false alan hic yazilmaz (media, place, itemId, pinned, reveal,
// saveRound, roundName, crises). crises (SPEC-v42 1.8): yayinla birlikte baslayacak olaylar [{ kind, size, targets }], en cok 5. reveal = { items?: [], layers?: [], countries?: [] }; bos liste yazilmaz, ucu bossa alan yok.
//
// Saf islevler; sunucu (server/prepared.js) ve istemci (panels/prepared.js yayin onayi) ayni sonucu kurar. DOM ve ag yok.
//   normalizePrepared(list, opts)   diskten, yedekten ya da proje dosyasindan gelen liste
//   preparedMediaIds(s)             paketlere bagli gorsel kimlikleri (supurme keep kumesi, silme ucu)
//   widenVisibility(current, target) acilis kurali: kitle yalniz genisler, asla daralmaz
//   revealPlan(state, pkg, target)  yayinda ne acilacak, ne atlanacak, ne zaten acik
import { normalizeVisibility } from './schema.js';
import {
  BULLETIN_TEXT_MAX, bulletinText, bulletinVisibility, normalizeMediaList, bulletinMediaIds, bulletinAnchor, bulletinSource,
} from './bulletins.js';
import { effectiveVisibility } from './visibility.js';
import { linkedClosure, refKey } from './linked.js';
import { normalizeStarts } from './crises.js';

export const PREPARED_MAX = 30;
export const PREPARED_TITLE_MAX = 80;
export const PREPARED_REVEAL_MAX = 200;
export const PREPARED_ROUND_NAME_MAX = 120; // shared/schema.js LIMITS.name ile ayni
export const PREPARED_ID_RE = /^pr_[a-z0-9]{6,24}$/;
export const REVEAL_KINDS = ['items', 'layers', 'countries'];

const ID_RE = /^[a-z]+_[a-z0-9]{6,24}$/;
const COUNTRY_RE = /^[A-Z0-9-]{2,8}$/;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Acilis listesindeki tek kimligin bicimi: oge ve katman kimligi, ulke kodu (buyuk harfe cevrilir). Gecersizse null.
export function revealRef(kind, v) {
  if (typeof v !== 'string') return null;
  if (kind === 'countries') {
    const code = v.trim().toUpperCase();
    return COUNTRY_RE.test(code) ? code : null;
  }
  return ID_RE.test(v) ? v : null;
}

// Diskteki acilis listesi: gecersiz ve tekrarlanan kimlik duser, her liste en cok PREPARED_REVEAL_MAX. Bos liste
// yazilmaz; ucu bossa null.
export function normalizeReveal(raw) {
  if (!isObj(raw)) return null;
  const out = {};
  for (const kind of REVEAL_KINDS) {
    const seen = new Set();
    for (const v of Array.isArray(raw[kind]) ? raw[kind] : []) {
      const ref = revealRef(kind, v);
      if (!ref || seen.has(ref)) continue;
      seen.add(ref);
      if (seen.size > PREPARED_REVEAL_MAX) { seen.delete(ref); break; }
    }
    if (seen.size) out[kind] = [...seen];
  }
  return Object.keys(out).length ? out : null;
}

export const revealCount = (pkg) => {
  const r = isObj(pkg) && isObj(pkg.reveal) ? pkg.reveal : {};
  return REVEAL_KINDS.reduce((n, k) => n + (Array.isArray(r[k]) ? r[k].length : 0), 0);
};

const clampText = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Tek paket (diskten). Gecersizse null. owned: baska bultene ya da onceki pakete bagli gorsel kimlikleri (Set); ayni
// gorselin ikinci sahipligi silinir ve kume bu paketin gorselleriyle buyur.
function normalizeOne(raw, { profileIds, groupIds, owned }) {
  if (!isObj(raw) || typeof raw.id !== 'string' || !PREPARED_ID_RE.test(raw.id)) return null;
  const createdAt = Number.isFinite(raw.createdAt) ? raw.createdAt : 0;
  const updatedAt = Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;
  const text = bulletinText(raw.text);
  let visibility = bulletinVisibility(raw.visibility);
  if (profileIds || groupIds) {
    visibility = {
      ...visibility,
      allowedProfiles: profileIds ? visibility.allowedProfiles.filter((id) => profileIds.has(id)) : visibility.allowedProfiles,
      allowedGroups: groupIds ? visibility.allowedGroups.filter((id) => groupIds.has(id)) : visibility.allowedGroups,
    };
  }
  const out = {
    id: raw.id,
    title: clampText(raw.title, PREPARED_TITLE_MAX),
    text: (text || '').slice(0, BULLETIN_TEXT_MAX),
    visibility,
  };
  const media = normalizeMediaList(raw.media).filter((m) => !owned.has(m.id));
  for (const m of media) owned.add(m.id);
  if (media.length) out.media = media;
  const anchor = bulletinAnchor(raw);
  if (anchor && anchor.kind === 'item') out.itemId = anchor.id;
  else if (anchor) out.place = anchor.place;
  if (bulletinSource(raw.source)) out.source = raw.source;
  if (raw.pinned === true) out.pinned = true;
  const reveal = normalizeReveal(raw.reveal);
  if (reveal) out.reveal = reveal;
  if (raw.saveRound === true) out.saveRound = true;
  const roundName = clampText(raw.roundName, PREPARED_ROUND_NAME_MAX);
  if (roundName) out.roundName = roundName;
  const crises = normalizeStarts(raw.crises);
  if (crises) out.crises = crises;
  out.createdAt = createdAt;
  out.updatedAt = updatedAt;
  return out;
}

// Liste: bozuk satir ve kimlik tekrari duser, en cok PREPARED_MAX (sira korunur, fazlasi sondan kesilir). bulletins
// verilirse onlara bagli gorseller pakette ikinci kez sahiplenilmez. profileIds / groupIds (Set) verilirse gorunurluk
// listeleri temizlenir. Doner: dizi (bos olabilir; alani silmek cagirana kalir).
export function normalizePrepared(list, { profileIds = null, groupIds = null, bulletins = null } = {}) {
  if (!Array.isArray(list)) return [];
  const owned = new Set((Array.isArray(bulletins) ? bulletins : []).flatMap(bulletinMediaIds));
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    if (out.length >= PREPARED_MAX) break;
    const p = normalizeOne(raw, { profileIds, groupIds, owned });
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out;
}

// Paketlere bagli gorsel kimlikleri (dizi). Supurme bunlari korur; silme ucu 409 doner.
export function preparedMediaIds(s) {
  const list = isObj(s) && Array.isArray(s.prepared) ? s.prepared : [];
  return list.flatMap(bulletinMediaIds);
}

// ---------------------------------------------------------------- acilis kurali (tasarim 2.5)

const sortedIds = (a) => [...new Set(a)].sort();
const vis = (mode, allowedProfiles = [], allowedGroups = []) => ({
  mode, isPublic: mode === 'public', allowedProfiles: sortedIds(allowedProfiles), allowedGroups: sortedIds(allowedGroups),
});

// Iki gorunurluk ayni kitle mi (custom'da listelerin sirasi onemsiz)
export function sameAudience(a, b) {
  const x = normalizeVisibility(a, { forLayer: true });
  const y = normalizeVisibility(b, { forLayer: true });
  if (x.mode !== y.mode) return false;
  if (x.mode !== 'custom') return true;
  return sortedIds(x.allowedProfiles).join() === sortedIds(y.allowedProfiles).join()
    && sortedIds(x.allowedGroups).join() === sortedIds(y.allowedGroups).join();
}

// current: varligin ETKIN gorunurlugu (inherit cozulmus). target: bultenin kitlesi. Biri public ise public; target admin
// ise current (hicbir sey acilmaz); current admin ise target; ikisi custom ise listelerin birlesimi. Asla daraltmaz.
export function widenVisibility(current, target) {
  const c = normalizeVisibility(current, { forLayer: true });
  const t = normalizeVisibility(target, { forLayer: true });
  if (c.mode === 'public' || t.mode === 'public') return vis('public');
  if (t.mode === 'admin') return vis(c.mode, c.allowedProfiles, c.allowedGroups);
  if (c.mode === 'admin') return vis('custom', t.allowedProfiles, t.allowedGroups);
  return vis('custom', [...c.allowedProfiles, ...t.allowedProfiles], [...c.allowedGroups, ...t.allowedGroups]);
}

// eff kitlesi target kitlesinin tamamini kapsiyor mu (bagli oge uyarisi K-14)
export function coversAudience(eff, target) {
  const e = normalizeVisibility(eff, { forLayer: true });
  const t = normalizeVisibility(target, { forLayer: true });
  if (t.mode === 'admin' || e.mode === 'public') return true;
  if (t.mode === 'public' || e.mode === 'admin') return false;
  return t.allowedProfiles.every((id) => e.allowedProfiles.includes(id)) && t.allowedGroups.every((id) => e.allowedGroups.includes(id));
}

// Yayin plani. target: bultenin (budanmis) kitlesi. Once katmanlar planlanir; ogelerin ve ulkelerin etkin gorunurlugu
// yeni katman haline gore hesaplanir (katmani acilan inherit oge ayrica yazilmaz). Oge ve ulkelerin `linked` baglari
// publish:linked gibi gecisli izlenir (shared/linked.js). Doner:
//   { layers: [{ id, visibility }], items: [{ id, visibility }], countries: [{ code, visibility, applyPending, hide }],
//     skipped: { items, layers, countries, anchor }, unchanged: { items, layers, countries }, missingLinks, stayHidden,
//     anchorHidden, tooMany }
// skipped.*: pakette olup artik bulunmayan kimlikler. unchanged: zaten bu kitleye acik olanlarin sayisi. stayHidden:
// acilan katmanlarda kendi gorunurlugu yuzunden kitleye gizli kalacak oge sayisi. anchorHidden: bulten bir ogeye bagli,
// oge var ama yayindan sonra da kitlenin tamamina gorunmeyecek.
export function revealPlan(state, pkg, target, { closureMax = PREPARED_REVEAL_MAX } = {}) {
  const s = isObj(state) ? state : {};
  const items = Array.isArray(s.items) ? s.items : [];
  const layers = Array.isArray(s.layers) ? s.layers : [];
  const countries = isObj(s.countries) ? s.countries : {};
  const reveal = isObj(pkg) && isObj(pkg.reveal) ? pkg.reveal : {};
  const tgt = normalizeVisibility(target, { forLayer: true });
  const plan = {
    layers: [], items: [], countries: [],
    skipped: { items: [], layers: [], countries: [], anchor: false },
    unchanged: { items: 0, layers: 0, countries: 0 },
    missingLinks: 0, stayHidden: 0, anchorHidden: false, tooMany: false,
  };
  const layerById = new Map(layers.filter(isObj).map((l) => [l.id, l]));
  const after = new Map(); // katman kimligi -> planlanan yeni katman
  for (const id of Array.isArray(reveal.layers) ? reveal.layers : []) {
    const layer = layerById.get(id);
    if (!layer) { plan.skipped.layers.push(id); continue; }
    const cur = normalizeVisibility(layer.visibility, { forLayer: true });
    const next = widenVisibility(cur, tgt);
    if (sameAudience(cur, next)) { plan.unchanged.layers++; continue; }
    plan.layers.push({ id, visibility: next });
    after.set(id, { ...layer, visibility: next });
  }
  const layerOf = (e) => (e && after.has(e.layerId) ? after.get(e.layerId) : layerById.get(e && e.layerId));
  // Hedefler: listedeki her oge ve ulke ile bag kapanislari; ayni varlik bir kez
  const targets = [];
  const seen = new Set();
  const hideCodes = new Set();
  const missing = new Set();
  const walk = (kind, id, list) => {
    const closure = linkedClosure(s, kind, id, closureMax);
    if (!closure) { list.push(kind === 'country' ? String(id).trim().toUpperCase() : id); return; }
    if (closure.tooMany) { plan.tooMany = true; return; }
    for (const k of closure.hideCodes) hideCodes.add(k);
    for (const k of closure.missing) missing.add(k);
    for (const tg of closure.targets) {
      const k = refKey(tg.kind, tg.id);
      if (seen.has(k)) continue;
      seen.add(k);
      targets.push(tg);
    }
  };
  for (const id of Array.isArray(reveal.items) ? reveal.items : []) walk('item', id, plan.skipped.items);
  for (const code of Array.isArray(reveal.countries) ? reveal.countries : []) walk('country', code, plan.skipped.countries);
  plan.missingLinks = [...missing].filter((k) => !seen.has(k)).length;
  for (const tg of targets) {
    const e = tg.entity;
    const cur = effectiveVisibility(e, layerOf(e));
    const next = widenVisibility(cur, tgt);
    if (tg.kind === 'item') {
      if (sameAudience(cur, next)) { plan.unchanged.items++; continue; }
      plan.items.push({ id: tg.id, visibility: next });
      continue;
    }
    // Ulke: taslak (pending) varsa once ana alanlara uygulanir; hide: true bagi ulkeyi gizler (publish:linked kurali)
    const draft = isObj(e.pending);
    const hide = hideCodes.has(refKey('country', tg.id)) && e.hidden !== true;
    if (!draft && !hide && sameAudience(cur, next)) { plan.unchanged.countries++; continue; }
    plan.countries.push({ code: tg.id, visibility: next, applyPending: draft, hide });
  }
  // Acilan katmanlarda kitleye gizli kalan ogeler (kendi gorunurlugu var, listede degil)
  const planned = new Set(plan.items.map((x) => x.id));
  for (const it of items) {
    if (!isObj(it) || !after.has(it.layerId) || planned.has(it.id)) continue;
    if (!coversAudience(effectiveVisibility(it, after.get(it.layerId)), tgt)) plan.stayHidden++;
  }
  // Bagli oge (K-14): yayindan sonraki etkin gorunurluk
  if (isObj(pkg) && typeof pkg.itemId === 'string' && pkg.itemId) {
    const it = items.find((x) => isObj(x) && x.id === pkg.itemId);
    if (!it) plan.skipped.anchor = true;
    else {
      const p = plan.items.find((x) => x.id === it.id);
      const eff = p ? p.visibility : effectiveVisibility(it, layerOf(it));
      plan.anchorHidden = tgt.mode !== 'admin' && !coversAudience(eff, tgt);
    }
  }
  return plan;
}
