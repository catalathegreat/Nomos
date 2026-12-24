// Zorby Map: kurgusal Model BM kriz haritasi. Ulke degisikliginin taslagi, gorunurluk, bagli degisiklikler, yayinlama
// ve toprak islemi plani (v19: public/js/countries.js'ten tasindi). Zararsiz arayuz kodu.
import { t, pick } from '/shared/i18n.js';
import { canSeeEntity, effectiveVisibility } from '/shared/visibility.js';
import { newId } from '/shared/schema.js';
import { isProvinceCode } from '/shared/admin1.js';
import { provinceOriginalName } from './admin1.js';
import {
  NEUTRAL_OVERRIDE_STYLE, NEW_OVERRIDE_VISIBILITY, ctx, store, featureOf, trNameOf, getOriginalName,
} from './countries-core.js';

// ---------------------------------------------------------------- taslak (SPEC-v4 7)
//
// Ulke degisikliginin istege bagli `pending` alani ({ geometry?, hidden?, name?, style?, capital? }) yayin bekleyen
// taslaktir: Kriz Masasi (gercek admin, "delege gozuyle bak" kapali) ulkenin etkin halini { ...ov, ...ov.pending }
// olarak gorur; cizim, ad etiketi, baskent kurali, secim ve sinir duzenleme hep bunu kullanir. Delegeye ve view-as
// gorunumune taslak gitmez (sunucu filterStateFor siler), orada ham `ov` kullanilir. `geometry: null` = orijinal sinir.
export const DRAFT_KEYS = ['geometry', 'hidden', 'name', 'nameEn', 'style', 'capital', 'owner']; // v29: ilin sahibi
const draftView = new WeakMap(); // ham degisiklik -> taslak uygulanmis kopya (ayni nesne ayni kopyayi verir)

export function hasOwn(o, k) {
  return Object.prototype.hasOwnProperty.call(o, k);
}

// Degisiklikteki taslak (bos ya da gecersizse null)
export function draftOf(ov) {
  const p = ov && ov.pending;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  return DRAFT_KEYS.some((k) => hasOwn(p, k)) ? p : null;
}

function withDraft(ov) {
  const p = draftOf(ov);
  if (!p) return ov;
  let e = draftView.get(ov);
  if (!e) {
    e = { ...ov };
    for (const k of DRAFT_KEYS) if (hasOwn(p, k)) e[k] = p[k];
    // taslaktaki ad tek kutudur: eski Ingilizce ad etkin halde kalmasin
    if (hasOwn(p, 'name') && !hasOwn(p, 'nameEn')) e.nameEn = '';
    if (p.style && typeof p.style === 'object' && ov.style) e.style = { ...ov.style, ...p.style };
    draftView.set(ov, e);
  }
  return e;
}

// Izleyicinin etkin ulke degisikligi: Kriz Masasinda taslak uygulanmis hal, view-as ve delegede ham (suzulmus) hal
export function countryView(code) {
  if (!store) return null;
  const ov = store.view().countries[code] || null;
  return ov && isFullAdmin() ? withDraft(ov) : ov;
}

// Kaldirilan (etkin halde `hidden`) ulke: cizilmez, secilmez, sag tik menusunde ve aramada yoktur (SPEC-v4 6)
export function isCountryRemoved(code) {
  const ov = countryView(code);
  return !!(ov && ov.hidden);
}

// Ulkenin kendi taslagi var mi (yalniz Kriz Masasi; delegeye taslak gitmez)
export function hasCountryDraft(code) {
  return !!(store && draftOf(store.rawCountry(code)));
}

// Gorunurluk ayari Kriz Masasi disinda birine aciliyor mu? AYARA bakilir, o an var olan delege sayisina degil
// (SPEC-v4 6): 'public' her zaman, 'custom' listede biri ya da bir grup varsa.
export function visibilityReachesOutside(vis) {
  if (!vis) return false;
  if (vis.mode === 'public') return true;
  if (vis.mode === 'custom') return !!((vis.allowedProfiles || []).length || (vis.allowedGroups || []).length);
  return false;
}

// Iki dilli ad cifti { tr, en }: degisiklikteki ad, yoksa Natural Earth adi
// base: yalniz haritanin kendi adi. Gorunum kurulurken (store.view suzgeci) gorunumu okumadan sorulur: yoksa sonsuz dongu
export function getCountryNames(code, { base = false } = {}) {
  const prov = isProvinceCode(code);
  const f = featureOf(code);
  const p = (f && f.properties) || {};
  const ov = store && !base ? countryView(code) : null;
  const baseTr = (prov ? provinceOriginalName(f, 'tr') : trNameOf(code, p)) || code;
  const baseEn = (prov ? provinceOriginalName(f, 'en') : p.name || p.nameTr) || code;
  return {
    tr: (ov && (ov.name || ov.nameEn)) || baseTr,
    en: (ov && (ov.nameEn || ov.name)) || baseEn,
  };
}

// Gorunen ad: izleyicinin gordugu degisiklikteki ad (etkin dil), yoksa Natural Earth adi
export function getCountryName(code) {
  const ov = store ? countryView(code) : null;
  return pick(ov, 'name') || getOriginalName(code);
}

export function effectiveCountryGeometry(code) {
  const ov = store ? countryView(code) : null;
  if (ov && ov.geometry) return ov.geometry;
  const f = featureOf(code);
  return f ? f.geometry : null;
}

export function isFullAdmin() {
  return store.isAdmin() && !store.isViewingAs();
}

export function selectedCountryCode() {
  const s = store.selection;
  return s && s.kind === 'country' ? s.id : null;
}

// Haritada etkin olan degisiklik (yerel gizli katmandaki degisiklik yok sayilir)
export function activeOverride(code) {
  const ov = countryView(code);
  if (!ov) return null;
  if (ov.layerId && !store.isLayerShown(ov.layerId)) return null;
  return ov;
}

// Yeni ulke degisikligi icin katman (SPEC-v3 2): katman istege bagli. Eski oturumlardaki "Siyasi Sinirlar"
// katmani varsa o kullanilir; yoksa '' (katmansiz, sol paneldeki "Ulkeler" bolumunde listelenir).
// Etkin katman kullanilmaz (C D2): ulke degisikligi baska bir cizim katmanina karismasin.
// Inspector'daki "Diger ayarlar > Katman" listesinden sonradan degistirilebilir.
// Katman once kimlikle bulunur (genel denetim D8): var olan ulke degisikliklerinin en cok kullandigi katman. Boylece
// katman yeniden adlandirilsa ya da baska dilde yazilsa da yeni degisiklik ayni katmana gider. Hic ulke degisikligi
// yoksa eski oturum uyumu icin ada bakilir (TR/EN, buyuk-kucuk harf ve bosluk farki yok sayilir).
export function pickCountryLayerId(layers, countries) {
  const ids = new Set((layers || []).map((l) => l.id));
  const counts = new Map();
  for (const ov of Object.values(countries || {})) {
    if (ov && ov.layerId && ids.has(ov.layerId)) counts.set(ov.layerId, (counts.get(ov.layerId) || 0) + 1);
  }
  let best = '';
  let bestN = 0;
  for (const [id, n] of counts) if (n > bestN) { best = id; bestN = n; }
  if (best) return best;
  const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ');
  const pol = (layers || []).find((l) => norm(l.name).toLocaleLowerCase('tr') === 'siyasi sınırlar'
    || norm(l.nameEn).toLowerCase() === 'political borders' || norm(l.name).toLowerCase() === 'political borders');
  return pol ? pol.id : '';
}

export function defaultCountryLayerId() {
  const v = store.view();
  return pickCountryLayerId(v.layers, store.raw.countries);
}

// country:update; degisiklik yoksa katman + notr stil + "yalniz Kriz Masasi" gorunurlugu ile olusturur
export async function updateCountry(code, patch, okMessage) {
  const full = fullCountryPatch(patch, !!store.rawCountry(code));
  const r = await ctx.ui.guard(ctx.op('country:update', { code, patch: full }), okMessage);
  return r !== undefined;
}

// Hata bildirmeyen ham yol (bekleyen yazim kuyrugu, gece 9 Kas Y1): hata cagirana Promise reddi olarak gider.
// Yama gonderim aninda tamamlanir: yeniden denemede ulkenin degisikligi bu arada acilmis olabilir.
export function countryUpdateOp(code, patch) {
  return ctx.op('country:update', { code, patch: fullCountryPatch(patch, !!store.rawCountry(code)) });
}

// Yeni acilacak degisikligin yamasi varsayilanlarla tamamlanir (exists: ulkenin degisikligi zaten var)
function fullCountryPatch(patch, exists) {
  const full = { ...patch };
  if (!exists) {
    if (full.layerId === undefined) full.layerId = defaultCountryLayerId();
    // stil her zaman tam gider: eksik renk sunucuda kirmizi varsayilana (#dc2626) dusmesin (T5)
    full.style = { ...NEUTRAL_OVERRIDE_STYLE, ...(full.style || {}) };
    if (!full.visibility) full.visibility = { ...NEW_OVERRIDE_VISIBILITY };
  }
  return full;
}

// ---------------------------------------------------------------- gorunurluk ve yayinlama

export function layerById(id) {
  return store.view().layersById.get(id) || null;
}

// Kriz Masasi disinda bu varligi goren profiller (ulke degisikligi ya da oge)
export function outsideViewers(entity, layer) {
  if (!entity) return [];
  return store.raw.profiles.filter((p) => p.role !== 'admin' && canSeeEntity(p, entity, layer));
}

// Bolme, birlestirme ve Toprak aktarda birlikte degisen ulke ve ogeler "birlikte yayinlanir" (D V-3).
// Bag sunucuda tutulur: ulke degisikliginin ve ogenin istege bagli `linked` alani [{ kind: 'country'|'item', id }]
// (en fazla 50, yalniz Kriz Masasi yazar ve gorur; delegeye giden durumda alan yoktur). Sayfa yenilense de serit
// bagli degisiklikleri listeler. "Herkese yayinla" tek `publish:linked` islemiyle varligi ve bagli olanlari ayni anda
// acar (tek rev, yarim yayin olmaz). Islem zarfinin `kind` alani islem adi oldugu icin varlik turu `entityKind` ile gider.
// Bag kumesi gecislidir (son kabul Y-1): Toprak aktar, Bol ve Birlestir yeni varligi zincirdeki butun varliklarin
// listesine ekler; serit ve yayin zincirin tamamini (BFS) izler.
// Taslak (SPEC-v4 7): bolme/birlestirme/Toprak aktarda etkilenen ulke Kriz Masasi disinda birine aciksa degisiklik
// o ulkenin `pending`'ine yazilir (Kriz Masasi hemen gorur, delege yayinda gorur); `publish:linked` kumedeki her
// taslagi ana alanlara uygular. Eski oturumlardaki ertelenmis gizleme kayitlari ({ kind/entityKind: 'country', id,
// hide: true }) okunmaya ve yayinda uygulanmaya devam eder; yeni islem bu kaydi yazmaz.
const MAX_LINKED = 50;
const PUBLIC_VIS = Object.freeze({ mode: 'public', allowedProfiles: [], allowedGroups: [] });

export function entityOf(ref) {
  return ref.kind === 'item' ? store.rawItem(ref.id) : store.rawCountry(ref.id);
}

export function sameRef(a, b) {
  return a.kind === b.kind && a.id === b.id;
}

function refKey(r) {
  return `${r.kind}:${r.id}`;
}

// Bag kaydinin varlik turu: `kind` (S sozlesmesi) ya da gizleme kaydindaki `entityKind`
function refKindOf(r) {
  const k = r && (r.kind || r.entityKind);
  return k === 'item' || k === 'country' ? k : '';
}

export function linkedOf(ent) {
  if (!ent || !Array.isArray(ent.linked)) return [];
  const out = [];
  for (const r of ent.linked) {
    const kind = refKindOf(r);
    if (!kind || typeof r.id !== 'string' || !r.id) continue;
    out.push(r.hide === true ? { kind, id: r.id, hide: true } : { kind, id: r.id });
  }
  return out;
}

// Sunucuya giden bag kaydi: gizleme kaydi her iki adi da tasir (sozlesme `entityKind`, sema `kind`)
function wireRef(r) {
  return r.hide ? { kind: r.kind, entityKind: r.kind, id: r.id, hide: true } : { kind: r.kind, id: r.id };
}

async function writeLinked(ref, list) {
  const linked = list.slice(-MAX_LINKED).map(wireRef);
  if (ref.kind === 'item') return (await ctx.ui.guard(ctx.op('item:update', { id: ref.id, patch: { linked } }))) !== undefined;
  return updateCountry(ref.id, { linked });
}

// Ayni kayitlar (sira onemsiz), ayni gizleme isaretleriyle
function sameSet(a, b) {
  return a.length === b.length && a.every((r) => b.some((o) => sameRef(o, r) && !!o.hide === !!r.hide));
}

// Verilen varliklardan baglar boyunca ulasilan butun var olan varliklar (gecisli kapanis, BFS).
// get: varligi okuyan islev (toprak islemi plani kendi ara durumunu verir, asagida)
function linkChain(refs, get = entityOf) {
  const seen = new Map();
  const queue = [];
  for (const r of refs) {
    if (seen.has(refKey(r))) continue;
    seen.set(refKey(r), { kind: r.kind, id: r.id });
    queue.push(r);
  }
  while (queue.length) {
    const r = queue.shift();
    for (const o of linkedOf(get(r))) {
      const k = refKey(o);
      if (seen.has(k) || !get(o)) continue;
      seen.set(k, { kind: o.kind, id: o.id });
      queue.push(o);
    }
  }
  return [...seen.values()].filter((r) => get(r));
}

// Birlikte degisen varliklari karsilikli bagla: zincirin (gecisli) her uyesinin `linked` alanina digerleri eklenir.
// Eski baglar ve gizleme isaretleri korunur; sinira gelinirse en yeniler kalir. Degismeyen varliga islem gitmez.
// Doner: [[varlik, yeni bag listesi]] (yalniz bag listesi degisen varliklar). get: varligi okuyan islev
function chainLinks(refs, get = entityOf) {
  const chain = linkChain(refs, get);
  const out = [];
  for (const ref of chain) {
    const ent = get(ref);
    if (!ent) continue;
    const before = linkedOf(ent);
    const next = before.filter((r) => !sameRef(r, ref));
    for (const o of chain) if (!sameRef(o, ref) && !next.some((r) => sameRef(r, o))) next.push({ kind: o.kind, id: o.id });
    if (sameSet(next, before)) continue;
    out.push([ref, next]);
  }
  return out;
}

// Bolme / birlestirme / Toprak aktarda bu ulkenin degisikligi taslaga mi yazilir (SPEC-v4 7)? Ulke o an Kriz Masasi
// disinda birine aciksa evet. Gorunurluk AYARINA bakilir (SPEC-v4 6): degisikligi olmayan ulke herkesin gordugu
// Natural Earth ulkesidir; kendi gorunurlugu "yalniz Kriz Masasi" olan degisiklige dogrudan yazilir (zaten gizli).
// Taslagi olan ulkenin sonraki sinir degisiklikleri de taslaga gider: yoksa etkin halde taslak onlari ezerdi.
export function needsDraft(code, ov = store.rawCountry(code)) {
  if (!ov) return true;
  if (draftOf(ov)) return true;
  if (ov.hidden) return false;
  return visibilityReachesOutside(effectiveVisibility(ov, layerById(ov.layerId)));
}

// ---- toprak islemi plani (SPEC-v7 3)
//
// Toprak aktar, birlestir ve bol adimlarini yerelde sirayla kurar ve tek `country:batch` op'uyla gonderir. Sunucu
// adimlari mevcut handler'larla uygular; biri duserse hicbir sey degismez (tek rev, gunlukte tek satir, tek yayin).
// Adim kurallari tek tek gonderilen op'larla aynidir. Sonraki adim oncekinin sonucunu gorsun diye plan kendi ara durumunu tutar: acilan ulke kaydi, yeni/silinen oge, yazilan baglar.
// Yeni ogenin kimligini istemci verir (sonraki adimlar o kimlige bag yazar); sunucu kimligi aynen kullanamazsa islem duser.
export function newPlan() {
  return { steps: [], countries: new Map(), items: new Map() };
}

function planCountry(plan, code) {
  return plan.countries.has(code) ? plan.countries.get(code) : store.rawCountry(code) || null;
}

function planItem(plan, id) {
  return plan.items.has(id) ? plan.items.get(id) : store.rawItem(id) || null;
}

function planEntity(plan, ref) {
  return ref.kind === 'item' ? planItem(plan, ref.id) : planCountry(plan, ref.id);
}

export function planCountryUpdate(plan, code, patch) {
  const prev = planCountry(plan, code);
  const full = fullCountryPatch(patch, !!prev);
  plan.steps.push({ kind: 'country:update', code, patch: full });
  const next = { ...(prev || { code }), ...full, code };
  // taslak sunucuda anahtar anahtar birlesir (pending: null siler)
  if (hasOwn(full, 'pending')) next.pending = full.pending ? { ...((prev && prev.pending) || {}), ...full.pending } : null;
  plan.countries.set(code, next);
}

// Taslak mi dogrudan mi: needsDraft, op basindaki kayda gore. Degisikligi olmayan ulkede notr stilli bir degisiklik acilir ve taslak ona
// konur; gorunurlugu "Herkes"tir (SPEC-v4 8, Y-7): delege ulkenin taban halini zaten goruyor, notr stil haritasini degistirmez.
// opts.draft true: kayit kendi basina taslak gerektirmese de (or. gizli il kaydi) taslaga yazilir; il aktarmada ilin
// sahibi planin sinir adimlarinin taslak kararini izler (v29 dogrulama K-B).
export function planCountryChange(plan, code, fields, opts = {}) {
  const ov = planCountry(plan, code);
  if (opts.draft === true || needsDraft(code, ov)) {
    const patch = { pending: { ...fields } };
    if (!ov) { patch.visibility = { ...PUBLIC_VIS }; patch.draftOnly = true; }
    planCountryUpdate(plan, code, patch);
    return { draft: true };
  }
  planCountryUpdate(plan, code, { ...fields });
  return { draft: false };
}

export function planItemCreate(plan, item) {
  const id = newId('i');
  const full = { ...item, id };
  plan.steps.push({ kind: 'item:create', item: full });
  plan.items.set(id, full);
  return id;
}

export function planItemUpdate(plan, id, patch) {
  plan.steps.push({ kind: 'item:update', id, patch });
  plan.items.set(id, { ...(planItem(plan, id) || {}), ...patch, id });
}

export function planItemDelete(plan, id) {
  plan.steps.push({ kind: 'item:delete', id });
  plan.items.set(id, null);
}

// Birlikte degisen varliklari karsilikli baglar (zincirin her uyesinin `linked` alanina digerleri eklenir): zincir planin ara durumundan okunur (yeni oge, silinen oge, yeni ulke kaydi)
export function planLinkAll(plan, refs) {
  for (const [ref, next] of chainLinks(refs, (r) => planEntity(plan, r))) {
    const linked = next.slice(-MAX_LINKED).map(wireRef);
    if (ref.kind === 'item') planItemUpdate(plan, ref.id, { linked });
    else planCountryUpdate(plan, ref.id, { linked });
  }
}

// Plani tek op olarak gonder; hata iki dilli bildirilir (sunucu "harita degismedi" der). Basari: sunucunun cevabi (adim yoksa {}); degilse false
export async function sendPlan(plan, title, titleEn) {
  if (!plan.steps.length) return {};
  const r = await ctx.ui.guard(ctx.op('country:batch', { steps: plan.steps, title, titleEn }, { timeoutMs: 60000 }));
  return r === undefined ? false : r || {};
}

// Gunluk basligi iki dilde ayni anda kurulur (etkin dilden bagimsiz): TR metinde Turkce, EN metinde Ingilizce adlar
export function sideNames(side) {
  if (side.kind === 'country') return getCountryNames(side.id);
  const it = side.item || store.rawItem(side.id);
  const n = (it && (it.title || it.titleEn)) || side.name || '';
  return { tr: n, en: (it && (it.titleEn || it.title)) || n };
}

function refName(r, ent) {
  return r.kind === 'item' ? (pick(ent, 'title') || t('Adsız bölge', 'Untitled area')) : getCountryName(r.id);
}

// Bagli zincirde yayin bekleyenler: herkese acik olmayan ya da taslagi olan bagli degisiklikler ({ draft: true }) ve
// yayinla haritadan kalkacak ulkeler ({ hide: true }: taslagi `hidden` olan ya da eski oturumdan gizleme kaydi
// tasiyan, `viaLink: true`). Zincir gecislidir: dogrudan bag olmasa da ayni kumedeki her varlik listelenir (Y-1).
export function pendingOf(ref) {
  const chain = linkChain([ref]);
  const hides = new Map();
  for (const m of chain) {
    if (m.kind !== 'country' || sameRef(m, ref)) continue;
    const d = draftOf(store.rawCountry(m.id));
    if (d && d.hidden === true) hides.set(m.id, { kind: 'country', id: m.id, hide: true, draft: true, name: getCountryName(m.id) });
  }
  for (const m of chain) {
    for (const r of linkedOf(entityOf(m))) {
      if (!r.hide || r.kind !== 'country' || sameRef(r, ref) || hides.has(r.id)) continue;
      const ov = store.rawCountry(r.id);
      if (ov && ov.hidden) continue; // zaten gizli
      hides.set(r.id, { kind: 'country', id: r.id, hide: true, viaLink: true, name: getCountryName(r.id) });
    }
  }
  const out = [];
  for (const r of chain) {
    if (sameRef(r, ref) || (r.kind === 'country' && hides.has(r.id))) continue;
    const ent = entityOf(r);
    if (!ent) continue; // silinmis oge / sifirlanmis ulke: bag kendiliginden duser
    const draft = r.kind === 'country' && !!draftOf(ent);
    if (!draft && effectiveVisibility(ent, layerById(ent.layerId)).mode === 'public') continue;
    out.push(draft ? { kind: r.kind, id: r.id, name: refName(r, ent), draft: true } : { kind: r.kind, id: r.id, name: refName(r, ent) });
  }
  return [...out, ...hides.values()];
}

// Varligin bag kumesinde (kendisi dahil) taslak var mi? Yayin seridi bu durumda da gorunur (SPEC-v4 7).
export function chainHasDraft(ref) {
  if (!store || !isFullAdmin()) return false;
  return linkChain([ref]).some((r) => r.kind === 'country' && !!draftOf(store.rawCountry(r.id)));
}

// Stil yeni degisikligin notr stili mi (gorunumu degistirmez)?
export function isNeutralStyle(s) {
  if (!s) return true;
  return Object.keys(NEUTRAL_OVERRIDE_STYLE).every((k) => s[k] === undefined || String(s[k]) === String(NEUTRAL_OVERRIDE_STYLE[k]));
}

// "Taslagi at": kumedeki her ulkenin taslagi silinir; yalniz taslak icin acilmis degisiklikler sifirlanir. Bagli
// bolgeler (oge) taslak tasimaz, olduklari gibi kalir. Donen deger: atilan taslak sayisi (hata: -1).
export async function discardDrafts(ref) {
  if (!isFullAdmin()) return -1;
  const codes = linkChain([ref]).filter((r) => r.kind === 'country' && draftOf(store.rawCountry(r.id))).map((r) => r.id);
  let n = 0;
  for (const code of codes) {
    const ov = store.rawCountry(code);
    if (!ov || !draftOf(ov)) continue;
    // yalniz taslak icin acilmis kayit silinir; onceden var olan kayit (taban haliyle ayni olsa bile) yalniz taslagini atar (Y-11)
    const ok = ov.draftOnly
      ? (await ctx.ui.guard(ctx.op('country:reset', { code }))) !== undefined
      : await updateCountry(code, { pending: null });
    if (!ok) return -1;
    n++;
  }
  return n;
}

// Taslak atilinca olduklari gibi kalan bagli bolgeler (onay metni icin)
export function draftKeptItems(ref) {
  if (!store) return [];
  return linkChain([ref]).filter((r) => r.kind === 'item').map((r) => refName(r, entityOf(r)));
}

// Oge icin bagli degisiklikler (inspector oge seridi)
export function pendingRelatedItem(id) {
  return pendingOf({ kind: 'item', id });
}

// Ulke icin bagli degisiklikler (inspector ulke seridi)
export function pendingRelated(code) {
  return pendingOf({ kind: 'country', id: code });
}

// Yayinlanan varligin kendi listesi zincirin tamamini (gizleme isaretleriyle) tasisin: sunucu yalniz dogrudan
// listeyi izlese de yarim yayin olmasin. Eski oturumlardaki tek yonlu zincirler de boylece tamamlanir.
async function completeOwnLinks(ref, extra) {
  const ent = entityOf(ref);
  if (!ent) return false;
  const before = linkedOf(ent);
  const next = before.filter((r) => !extra.some((e) => sameRef(e, r)));
  // taslakla kalkan ulke duz bag olarak girer (taslak yayinda uygulanir); eski gizleme kaydi korunur
  for (const e of extra) next.push(e.hide && e.viaLink ? { kind: e.kind, id: e.id, hide: true } : { kind: e.kind, id: e.id });
  if (sameSet(next, before)) return true;
  return writeLinked(ref, next);
}

// Varligi (ve bagli degisiklikleri) herkese ac. Bagli degisiklik ve taslak yoksa siradan guncelleme yeter; taslak
// varsa tek `publish:linked` onu ana alanlara uygular (tek rev, tek yayin).
async function publishRef(ref) {
  const extra = pendingOf(ref);
  const ownDraft = ref.kind === 'country' && !!draftOf(store.rawCountry(ref.id));
  if (extra.length || ownDraft) {
    if (!(await completeOwnLinks(ref, extra))) return null;
    const r = await ctx.ui.guard(ctx.op('publish:linked', { entityKind: ref.kind, id: ref.id, visibility: { ...PUBLIC_VIS } }));
    // SPEC-v40 B-01: yayinla birlesen ulkelerin durumu ayni islemde katilir (pending.govInto); katilamadiysa soylenir
    if (r && Array.isArray(r.joinFailed) && r.joinFailed.length) {
      ctx.ui.toast(t('Yayınlandı, ama {list} ülke durumu katılamadı.', 'Published, but the country status of {list} could not be joined.', { list: r.joinFailed.map(getCountryName).join(', ') }), 'warn', 9000);
    }
    // SPEC-v41 4.3: yayinla islenemeyen devir (alan devlet bu arada silinmis) soylenir
    if (r && Array.isArray(r.shareFailed) && r.shareFailed.some((x) => x.into)) {
      ctx.ui.toast(t('Yayınlandı, ama ülke durumu paylaşılamadı: alan taraf artık yok.', 'Published, but the country status could not be shared: the receiver no longer exists.'), 'warn', 9000);
    }
    return r === undefined ? null : { extra, economy: landNews.text(r) };
  }
  const patch = { visibility: { ...PUBLIC_VIS } };
  const r = await ctx.ui.guard(ref.kind === 'country' ? countryUpdateOp(ref.id, patch) : ctx.op('item:update', { id: ref.id, patch }));
  return r === undefined ? null : { extra, economy: landNews.text(r) };
}
// SPEC-v46 2: toprakla birlikte ulke durumu da degistiyse bildirimi. Islevleri yalniz masaya inen countries-share.js verir
export const landNews = { text: () => '', borderOnly: null, step: () => '' };
const withEconomy = (text, economy) => (economy ? `${text}. ${economy}` : text);

// Yayin metinlerindeki "bagli N degisiklik": Turkcede sayidan sonra ad tekil kalir, Ingilizcede tekil/cogul (D-7)
export function linkedChangesEn(n) {
  return n === 1 ? '1 linked change' : `${n} linked changes`;
}

// Inspector seridi: ulke degisikligini (ve bagli degisiklikleri) herkese ac
export async function publishCountry(code) {
  const done = await publishRef({ kind: 'country', id: code });
  if (!done) return false;
  const { extra, economy } = done;
  ctx.ui.toast(withEconomy(extra.length
    ? t('Bu değişiklik ve bağlı {n} değişiklik herkese yayınlandı', 'This change and {en} were published to everyone', { n: extra.length, en: linkedChangesEn(extra.length) })
    : t('Değişiklik herkese yayınlandı', 'The change was published to everyone'), economy), 'ok', economy ? 9000 : undefined);
  return true;
}

// Yayin metinlerinde bolgenin adi; adsizsa "bu bölge"
export function areaName(id) {
  const it = store.rawItem(id);
  return (it && pick(it, 'title')) || t('Bu bölge', 'This area');
}

// Oge seridi (D Y-3): bolgeyi ve bagli ulke degisikliklerini herkese ac
export async function publishItem(id) {
  const done = await publishRef({ kind: 'item', id });
  if (!done) return false;
  const { extra, economy } = done;
  const name = areaName(id);
  ctx.ui.toast(withEconomy(extra.length
    ? t('{name} ve bağlı {n} değişiklik herkese yayınlandı', '{name} and {en} were published to everyone', { name, n: extra.length, en: linkedChangesEn(extra.length) })
    : t('{name} herkese yayınlandı', '{name} was published to everyone', { name }), economy), 'ok', economy ? 9000 : undefined);
  return true;
}
