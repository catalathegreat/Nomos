// Zorby Map: kurgusal Model BM kriz haritasi. Geri getirme, bolme ve birlestirme
// (v19: public/js/countries.js'ten tasindi). Zararsiz arayuz kodu.
import { withBusy, yieldToBrowser } from './render.js';
import { ensureItemLayerId } from './draw.js';
import { t, pick } from '/shared/i18n.js';
import { effectiveVisibility } from '/shared/visibility.js';
import { isProvinceCode } from '/shared/admin1.js';
import {
  NEW_OVERRIDE_VISIBILITY, ctx, map, store, loaded, countryCodesOf, scrollInspectorTop,
} from './countries-core.js';
import { bboxOf, geoErrorText, checkSize, runGeo } from './countries-geo.js';
import {
  DRAFT_KEYS, hasOwn, draftOf, countryView, isCountryRemoved, visibilityReachesOutside, getCountryNames, getCountryName,
  effectiveCountryGeometry, isFullAdmin, selectedCountryCode, defaultCountryLayerId, layerById,
  outsideViewers, sameRef, linkedOf, needsDraft, newPlan, planCountryChange, planCountryUpdate,
  planItemCreate, planItemUpdate, planItemDelete, planLinkAll, sendPlan, sideNames,
} from './countries-draft.js';
import { joinChoice } from './countries-joingov.js';
import { bboxHit, alignTo, clipOp, awaitsPublish, showTransferPreview, besideMap } from './countries-transfer.js';
import { sharePanel, planShares, redirectShares, offNote, sharedText, govIdOf } from './countries-share.js';

let mergeBusy = false;


// ---------------------------------------------------------------- geri getirme (SPEC-v4 8, dogrulama Y-6)
//
// Gecmis > Kaldirilan ulkeler > "Haritaya geri getir". Ulkenin geri gelen siniri (etkin geometri) baska ulke ya da
// devlet poligonuyla (oge, kind 'state') ortusebilir: birlesmede ilhak eden ulke onu icine almistir. "Topragini da geri
// al" secilirse ortusen alan o taraflardan cikarilir (turf.difference); gorunur ulkeler taslak kuraliyla (SPEC-v4 7),
// geri getirilen ulke ve etkilenenler tek bag kumesi olur. Ortak sinirdaki kayma seritleri sayilmaz (alt sinir).
const RESTORE_MIN_M2 = 5e6; // 5 km2
const RESTORE_MIN_SHARE = 0.002; // geri gelen alanin binde ikisi

function restoreCandidates(code) {
  const out = [];
  const codes = countryCodesOf(store.raw.countries);
  for (const other of codes) {
    if (other === code || isCountryRemoved(other)) continue;
    const geom = effectiveCountryGeometry(other);
    if (geom) out.push({ kind: 'country', id: other, name: getCountryName(other), geom });
  }
  for (const item of store.raw.items || []) {
    if (item.type !== 'polygon' || item.kind !== 'state' || !item.geometry) continue;
    out.push({ kind: 'item', id: item.id, name: pick(item, 'title') || t('Adsız bölge', 'Untitled area'), geom: item.geometry, item });
  }
  return out;
}

// Geri getirilecek ulkenin siniriyla ortusen ulke ve devlet poligonlari: [{ kind, id, name, geom }]
export async function restoreOverlaps(code) {
  if (!store || !loaded || !isFullAdmin()) return [];
  const geom = effectiveCountryGeometry(code);
  if (!geom) return [];
  let total = 0;
  try { total = turf.area(turf.feature(geom)); } catch { total = 0; }
  const min = Math.max(RESTORE_MIN_M2, total * RESTORE_MIN_SHARE);
  const out = [];
  let n = 0;
  for (const s of restoreCandidates(code)) {
    if (++n % 8 === 0) await yieldToBrowser();
    const g = alignTo(geom, s.geom);
    if (!bboxHit(bboxOf(s.geom), turf.bbox(g))) continue;
    let piece = null;
    try { piece = clipOp('intersect', s.geom, g); } catch { piece = null; }
    if (!piece) continue;
    let a = 0;
    try { a = turf.area(turf.feature(piece)); } catch { a = 0; }
    if (a >= min) out.push(s);
  }
  return out;
}

// Geri getirme yamasi. viaDraft: ulke delegelere aciksa geri gelis taslaga yazilir (Kriz Masasi hemen gorur,
// delegeler topragi geri veren ulkeyle ayni yayinda). Aksi halde ana alandaki gizleme kalkar; taslaktaki gizleme
// taslak icinde geri alinir (taslakta baska degisiklik yoksa taslak silinir).
function restorePatchOf(ov, viaDraft) {
  if (ov.hidden && viaDraft) return { pending: { hidden: false } };
  const patch = {};
  if (ov.hidden) patch.hidden = false;
  const p = draftOf(ov);
  if (p && hasOwn(p, 'hidden')) {
    const others = DRAFT_KEYS.filter((k) => k !== 'hidden' && hasOwn(p, k));
    patch.pending = others.length ? { hidden: false } : null;
  }
  return patch;
}

// Ulkeyi haritaya geri getir; reclaim: ortusen alani diger ulke ve devletlerden cikar. Hepsi tek country:batch: tek Ctrl+Z, ve geri gelen topragin
// payi oteki ulkenin durumundan ayni islemde (ya da ayni yayinda) duser (SPEC-v46 2, TO-05). Donen deger: { ok, taken: [ad], drafted } (drafted:
// sonuc yayin bekliyor)
export async function restoreCountry(code, { reclaim = true } = {}) {
  if (!isFullAdmin()) return { ok: false, taken: [], drafted: false };
  const ov = store.rawCountry(code);
  if (!ov) return { ok: false, taken: [], drafted: false };
  const refs = [];
  const taken = [];
  let drafted = false;
  let sent;
  try {
    await withBusy(t('Geri getiriliyor…', 'Bringing back…'), async () => {
      const sides = reclaim ? await restoreOverlaps(code) : [];
      const geom = effectiveCountryGeometry(code);
      const rest = [];
      for (const s of sides) {
        await yieldToBrowser();
        const g = clipOp('difference', s.geom, alignTo(geom, s.geom));
        rest.push({ side: s, geom: g ? checkSize(g, s.name) : null });
      }
      const plan = newPlan();
      for (const { side: s, geom: left } of rest) {
        if (s.kind === 'country') {
          drafted = planCountryChange(plan, s.id, left ? { geometry: left } : { hidden: true }).draft || drafted;
          refs.push({ kind: 'country', id: s.id });
        } else if (left) {
          planItemUpdate(plan, s.id, { geometry: left });
          refs.push({ kind: 'item', id: s.id });
        } else planItemDelete(plan, s.id);
        taken.push(s.name);
      }
      // toprak taslakla geri veriliyorsa (delegeler eski haritayi goruyor) delegelere acik ulke de taslakla doner:
      // yoksa yayina kadar iki ulke delegenin haritasinda ust uste binerdi
      const viaDraft = drafted && visibilityReachesOutside(effectiveVisibility(ov, layerById(ov.layerId)));
      const patch = restorePatchOf(ov, viaDraft);
      if (Object.keys(patch).length) planCountryUpdate(plan, code, patch);
      if (refs.length) planLinkAll(plan, [{ kind: 'country', id: code }, ...refs]);
      const n = getCountryNames(code);
      sent = await sendPlan(plan, `Haritaya geri getirdi: ${n.tr}`, `Brought back to the map: ${n.en}`);
    });
  } catch (e) {
    ctx.ui.toast(geoErrorText(e), 'error', 7000);
    return { ok: false, taken: [], drafted: false };
  }
  if (!sent) return { ok: false, taken: [], drafted: false };
  if (drafted) {
    store.select({ kind: 'country', id: code });
    scrollInspectorTop();
  }
  return { ok: true, taken, drafted, economy: sharedText(sent) };
}

// ---------------------------------------------------------------- bolme

// Bolme icin hedef: secili ulke ya da secili poligon ogesi
function splitTarget() {
  const s = store.selection;
  if (!s) return null;
  if (s.kind === 'country') {
    if (isProvinceCode(s.id)) return null;
    const ov = countryView(s.id);
    if (ov && ov.hidden) return null;
    const geom = effectiveCountryGeometry(s.id);
    return geom ? { kind: 'country', id: s.id, geom, name: getCountryName(s.id), names: getCountryNames(s.id) } : null;
  }
  if (s.kind === 'item') {
    const item = store.rawItem(s.id);
    if (item && item.type === 'polygon') return { kind: 'item', id: s.id, geom: item.geometry, name: pick(item, 'title') || t('Bölge', 'Area'), item };
  }
  return null;
}

export function canSplit() {
  if (!isFullAdmin()) { ctx.ui.toast(t('Bölme yalnız Kriz Masası içindir', 'Splitting is for the Crisis Staff only'), 'error'); return false; }
  if (selectedCountryCode() && isProvinceCode(selectedCountryCode())) { ctx.ui.toast(t('İlin sınırı değiştirilemez (bölme, birleştirme, toprak aktarma ve sınır düzenleme ülkeler içindir)', 'A province border cannot be changed (splitting, merging, territory transfer and border editing are for countries)'), 'error'); return false; }
  if (!splitTarget()) { ctx.ui.toast(t('Önce bölünecek ülkeyi ya da poligon bölgeyi seçin', 'First select the country or polygon area to split'), 'error'); return false; }
  return true;
}

// SPEC-v41 4.2: ulke durumu olan (karti ya da tesisi) ulke ya da devlet bolunurken pencere yeni devletin adini ve payini sorar.
// Doner: { name, share } ya da null (vazgecildi)
async function askSplit(tg, leave, name) {
  const { el } = ctx.ui;
  const input = el('input.input', { type: 'text', maxLength: 200, value: name, dataset: { field: 'split.name' }, 'aria-label': t('Yeni ülkenin adı', 'Name of the new country') });
  const share = sharePanel({ ui: ctx.ui });
  let primary = null;
  const ready = () => { if (primary) primary.disabled = share.busy(); };
  const show = () => { share.set({ givers: [{ side: tg, piece: leave, whole: false }], into: null, newName: input.value.trim() || name }).then(ready); ready(); };
  input.addEventListener('input', show);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && primary) { e.preventDefault(); primary.click(); } });
  const preview = showTransferPreview(leave);
  try {
    const v = ctx.ui.modal({
      title: t('Böl: {name}', 'Split: {name}', { name: tg.name }),
      body: el('div.zm-tr', {}, el('p.zm-tr-lead', {}, t('Haritada işaretli parça yeni bir ülke olur.', 'The marked part becomes a new country.')),
        el('label.field.zm-tr-newname', {}, el('span', {}, t('Yeni ülkenin adı', 'Name of the new country')), input), share.node),
      wide: true,
      extraClass: 'zm-beside-map',
      onOpen: (m) => { besideMap(m); primary = (m && m.box && m.box.querySelector('.modal-foot .btn.primary')) || null; show(); },
      actions: [{ label: t('Vazgeç', 'Cancel'), value: null },
        { label: t('Böl', 'Split'), kind: 'primary', onClick: () => (share.busy() ? false : { name: input.value.trim() || name, share: share.value() }) }],
    });
    return (await v) || null;
  } finally {
    if (preview) preview.remove();
  }
}

// Yeni devletin adi: kutudaki oneri degismediyse iki dilli, yazildiysa tek (SPEC-v48 A2)
const splitNames = (names) => ({ title: `${names.tr} (ayrılan bölge)`.slice(0, 200), titleEn: `${names.en} (separated region)`.slice(0, 200) });

export async function splitWithLine(lineGeom) {
  const tg = splitTarget();
  if (!tg) { ctx.ui.toast(t('Bölünecek alan seçili değil', 'No area to split is selected'), 'error'); return false; }
  let res;
  try {
    res = await withBusy(t('Bölünüyor…', 'Splitting…'), () => runGeo('split', [tg.geom, lineGeom]));
  } catch (e) {
    ctx.ui.toast(geoErrorText(e), 'error', 6000);
    return false;
  }
  const offer = splitNames(tg.kind === 'country' ? tg.names : sideNames({ kind: 'item', id: tg.item.id, item: tg.item, name: tg.name }));
  let title = t(offer.title, offer.titleEn);
  let share = null;
  if (govIdOf(tg)) { // ulkenin karti olmasa da: yeni ulke adi ve nufusuyla dogar (SPEC-v46 3.1)
    const answer = await askSplit(tg, res.leave, title);
    if (!answer) return false;
    title = answer.name.slice(0, 200);
    share = answer.share;
  }
  const named = title === t(offer.title, offer.titleEn) ? offer : { title, titleEn: '' };
  // ayrilan parca, kalan sinir ve baglar tek country:batch'te gider: biri duserse hicbir sey degismez (SPEC-v7 3)
  const plan = newPlan();
  let createdId = '';
  let waiting = false;
  if (tg.kind === 'country') {
    const rawOv = store.rawCountry(tg.id);
    // ayrilan bolge bir ogedir, oge katman ister: ulkenin katmani, yoksa cizim katmani (gerekirse olusturulur)
    const layerId = (rawOv && rawOv.layerId) || defaultCountryLayerId() || await ensureItemLayerId();
    if (!layerId) { ctx.ui.toast(t('Ayrılan bölge için uygun bir katman yok', 'There is no suitable layer for the separated area'), 'error'); return false; }
    const item = {
      type: 'polygon', kind: 'state',
      layerId,
      ...named,
      geometry: res.leave,
      style: { paletteId: '', color: '#f59e0b', color2: '', pattern: 'solid', fg: '', border: '', fillOpacity: 0.25, opacity: 1, weight: 1.5, dashArray: '' },
      // ayrilan bolge yalniz Kriz Masasinda baslar: ulkenin kalan siniri delegelere aciksa taslaktadir (SPEC-v4 7),
      // ikisi ayni yayinla acilir. Bolge herkese acik baslasaydi delege yayindan once butun ulkenin ustunde onu gorurdu.
      visibility: { ...NEW_OVERRIDE_VISIBILITY },
    };
    createdId = planItemCreate(plan, item);
    planCountryChange(plan, tg.id, { geometry: res.keep }, share ? { draft: true } : {}); // durum sinirla ayni yayinda
    planShares(plan, share, { kind: 'item', id: createdId });
    planLinkAll(plan, [{ kind: 'country', id: tg.id }, { kind: 'item', id: createdId }]);
    if (!(await sendPlan(plan, `Böldü: ${tg.names.tr}`, `Split: ${tg.names.en}`))) return false;
    waiting = awaitsPublish({ kind: 'country', id: tg.id });
  } else {
    const src = tg.item;
    const copy = JSON.parse(JSON.stringify(src));
    delete copy.id; delete copy.createdAt; delete copy.updatedAt; delete copy.createdBy;
    delete copy.linked; // bag kopyalanmaz (karsi taraf bu parcayi tanimaz)
    Object.assign(copy, named);
    copy.geometry = res.leave;
    createdId = planItemCreate(plan, copy);
    planItemUpdate(plan, src.id, { geometry: res.keep });
    planShares(plan, share, { kind: 'item', id: createdId });
    // bagli bir zincirdeki bolge (or. Toprak aktarla olusan yeni devlet) bolunurse yeni parca da zincire girer (Y-1)
    if (linkedOf(src).length || src.kind === 'state') planLinkAll(plan, [{ kind: 'item', id: src.id }, { kind: 'item', id: createdId }]);
    const nm = sideNames({ kind: 'item', id: src.id, item: src, name: tg.name });
    if (!(await sendPlan(plan, `Böldü: ${nm.tr}`, `Split: ${nm.en}`))) return false;
  }
  ctx.ui.toast(waiting
    ? t('{name} ikiye bölündü. Değişiklik şu an yalnız Kriz Masasında görünür; ülke panelinden yayınlayın.', '{name} was split in two. The change is visible only to the Crisis Staff for now; publish it from the country panel.', { name: tg.name })
    : t('{name} ikiye bölündü', '{name} was split in two', { name: tg.name }), 'ok', waiting ? 6000 : 3500);
  if (store.tool === 'split') store.setTool('select');
  // degisiklik yayin bekliyorsa ulke secili kalir: yayinla seridi hemen gorunsun
  if (tg.kind === 'country' && waiting) store.select({ kind: 'country', id: tg.id });
  else if (createdId && store.rawItem(createdId)) store.select({ kind: 'item', id: createdId });
  scrollInspectorTop();
  return true;
}

// ---------------------------------------------------------------- birlestirme

// Birlestirmede ana taraf: secili ulke ya da secili poligon ogesi (D-04: iki "yeni devlet" de birlesebilir)
function mergeSource() {
  const s = store.selection;
  if (!s) return null;
  if (s.kind === 'country') {
    if (isProvinceCode(s.id)) return { kind: 'country', id: s.id, province: true };
    const ov = countryView(s.id);
    if (ov && ov.hidden) return { kind: 'country', id: s.id, hidden: true };
    return { kind: 'country', id: s.id };
  }
  if (s.kind === 'item') {
    const item = store.rawItem(s.id);
    if (item && item.type === 'polygon') return { kind: 'item', id: s.id, item };
  }
  return null;
}

export function canMerge() {
  if (!isFullAdmin()) { ctx.ui.toast(t('Birleştirme yalnız Kriz Masası içindir', 'Merging is for the Crisis Staff only'), 'error'); return false; }
  const src = mergeSource();
  if (!src) { ctx.ui.toast(t('Önce birleştirilecek ilk ülkeyi ya da poligon bölgeyi seçin', 'First select the first country or polygon area to merge'), 'error'); return false; }
  if (src.province) { ctx.ui.toast(t('İlin sınırı değiştirilemez (bölme, birleştirme, toprak aktarma ve sınır düzenleme ülkeler içindir)', 'A province border cannot be changed (splitting, merging, territory transfer and border editing are for countries)'), 'error'); return false; }
  if (src.hidden) { ctx.ui.toast(t('Gizlenmiş ülke birleştirmede ana ülke olamaz', 'A hidden country cannot be the main country in a merge'), 'error'); return false; }
  return true;
}

// Birlestirme taraflarinin bilgisi: ad, geometri ve gorunurluk icin varlik + katman
function mergeSide(ref) {
  if (ref.kind === 'country') {
    const ov = store.rawCountry(ref.id);
    return {
      kind: 'country', id: ref.id, name: getCountryName(ref.id), geom: effectiveCountryGeometry(ref.id),
      // degisikligi olmayan ya da siniri degismemis ulkenin sekli herkesin gordugu Natural Earth sekli
      entity: ov && ov.geometry ? ov : null, ov, layer: ov ? layerById(ov.layerId) : null,
    };
  }
  const item = store.rawItem(ref.id);
  if (!item || item.type !== 'polygon') return null;
  return { kind: 'item', id: ref.id, name: pick(item, 'title') || t('Adsız bölge', 'Untitled area'), geom: item.geometry, entity: item, item, layer: layerById(item.layerId) };
}

// Ana tarafi goren ama hedefin seklini goremeyen profiller (D-03)
function narrowerAudience(src, tgt) {
  if (!tgt.entity) return { leak: [], laterLeak: false };
  const srcEntity = src.kind === 'country' ? src.ov : src.entity;
  const srcViewers = srcEntity ? outsideViewers(srcEntity, src.layer) : [];
  const tgtViewers = new Set(outsideViewers(tgt.entity, tgt.layer).map((p) => p.id));
  const leak = srcViewers.filter((p) => !tgtViewers.has(p.id));
  // ana taraf henuz yalniz Kriz Masasinda: sonra yayinlanirsa hedefin sekli de acilir
  const nonAdmin = store.raw.profiles.filter((p) => p.role !== 'admin');
  const sameVis = !!srcEntity && JSON.stringify(effectiveVisibility(srcEntity, src.layer)) === JSON.stringify(effectiveVisibility(tgt.entity, tgt.layer));
  const laterLeak = !leak.length && !sameVis && tgtViewers.size < nonAdmin.length;
  return { leak, laterLeak };
}

export async function onPick(target) {
  if (store.tool !== 'merge' || mergeBusy) return;
  const srcRef = mergeSource();
  if (!srcRef || srcRef.hidden || srcRef.province) { ctx.ui.toast(t('Ana ülke ya da bölge seçili değil', 'No main country or area is selected'), 'error'); store.setTool('select'); return; }
  if (target.kind === 'country' && isProvinceCode(target.id)) { ctx.ui.toast(t('İlin sınırı değiştirilemez (bölme, birleştirme, toprak aktarma ve sınır düzenleme ülkeler içindir)', 'A province border cannot be changed (splitting, merging, territory transfer and border editing are for countries)'), 'error'); return; }
  if (target.kind === srcRef.kind && target.id === srcRef.id) { ctx.ui.toast(t('Başka bir ülke ya da poligon bölge seçin', 'Select another country or polygon area')); return; }
  const src = mergeSide(srcRef);
  const tgt = mergeSide(target);
  if (!tgt) { ctx.ui.toast(t('Yalnız poligon bölgeler birleştirilebilir', 'Only polygon areas can be merged'), 'error'); return; }
  if (!tgt.geom || !src || !src.geom) { ctx.ui.toast(t('Geometri bulunamadı', 'Geometry not found'), 'error'); return; }
  // hedef delegelere aciksa taslakla kalkar: Kriz Masasinin ekranindan hemen, delegelerinkinden yayinda (SPEC-v4 7)
  const willDraft = tgt.kind === 'country' && needsDraft(tgt.id);
  let tail;
  if (willDraft) {
    tail = t('{name} sizin haritanızdan hemen kalkar; delegeler birleşme yayınlanana kadar eski haritayı görür.',
      '{name} is removed from your map right away; delegates see the current map until the merge is published.', { name: tgt.name });
  } else if (tgt.kind === 'country') {
    tail = t('{name} haritadan kaldırılacak (gizlenir).', '{name} will be removed from the map (hidden).', { name: tgt.name });
  } else {
    tail = t('"{name}" bölgesi silinecek.', 'The area "{name}" will be deleted.', { name: tgt.name });
  }
  const { leak, laterLeak } = narrowerAudience(src, tgt);
  let warn = '';
  if (leak.length) {
    const names = leak.slice(0, 6).map((p) => pick(p, 'displayName') || p.username).join(', ');
    const more = leak.length > 6 ? t(' ve {n} giriş daha', ' and {n} more', { n: leak.length - 6 }) : '';
    warn = t('Uyarı: "{b}" bölgesini göremeyen {n} giriş birleşik sınırı görecek; gizli bölgenin şekli onlara açılır ({names}{more}).',
      leak.length === 1
        ? 'Warning: 1 sign-in that cannot see "{b}" will see the merged border; the hidden area\'s shape is revealed to it ({names}{more}).'
        : 'Warning: {n} sign-ins that cannot see "{b}" will see the merged border; the hidden area\'s shape is revealed to them ({names}{more}).',
      { b: tgt.name, n: leak.length, names, more });
  } else if (laterLeak) {
    warn = t('Not: "{b}" herkese açık değil. Birleşik sınırı sonra yayınlarsanız bu bölgenin şekli de görünür olur.',
      'Note: "{b}" is not public. If you publish the merged border later, this area\'s shape becomes visible too.', { b: tgt.name });
  }
  mergeBusy = true;
  try {
    const join = await joinChoice(src, tgt, { ui: ctx.ui, state: store.raw });
    const ok = await ctx.ui.confirmBox(
      [t('"{a}", "{b}" ile birleştirilsin mi?', 'Merge "{a}" into "{b}"?', { a: tgt.name, b: src.name }), tail, warn].filter(Boolean).join(' '),
      { okLabel: t('Birleştir', 'Merge'), danger: leak.length > 0, ...(join ? { extra: join.node } : {}) });
    if (!ok) return;
    const joining = !!join && join.box.checked && !join.auto;
    const apart = !!join && !join.box.checked; // masa ulke durumlarini ayri tuttu
    let geom;
    try {
      geom = await withBusy(t('Birleştiriliyor…', 'Merging…'), () => runGeo('merge', [src.geom, tgt.geom]));
    } catch (e) {
      ctx.ui.toast(geoErrorText(e), 'error', 6000);
      return;
    }
    const srcRefNow = { kind: src.kind, id: src.id };
    // Ana taraf birlesik geometriyi alir, hedef kalkar, baglar yazilir: hepsi tek country:batch (SPEC-v7 3). Sunucuda
    // bir adim duserse hicbir sey degismez; hata iki dilli bildirilir ("harita degismedi").
    const plan = newPlan();
    if (src.kind === 'country') planCountryChange(plan, src.id, { geometry: geom });
    else planItemUpdate(plan, src.id, { geometry: geom });
    let drafted = false;
    if (joining && !join.later) plan.steps.push({ kind: 'gov:join', from: tgt.id, into: src.id });
    if (tgt.kind === 'country') {
      // Hedef ulke: delegelere aciksa `pending.hidden`, yalniz Kriz Masasina aciksa dogrudan gizlenir. Ikisi de ana
      // tarafla ayni kumede yayinlanir (tek rev); delegenin haritasi yayindan once degismez.
      // Ulke durumu katilacaksa gizleme de ana taraf gibi taslaga yazilir (govInto): ikisi ayni yayinda olur ya da birlikte atilir
      drafted = joining ? planCountryChange(plan, tgt.id, { hidden: true, govInto: src.id }, { draft: true }).draft : planCountryChange(plan, tgt.id, { hidden: true }).draft;
      if (apart) planShares(plan, offNote(tgt.id), srcRefNow);
      planLinkAll(plan, [srcRefNow, { kind: 'country', id: tgt.id }]);
    } else {
      // silinen bolgenin zinciri ana tarafa gecer: bagli degisiklikler kumeden kopmasin (Y-1)
      const tgtLinks = linkedOf(tgt.item).filter((r) => !r.hide && !sameRef(r, srcRefNow));
      if (!join || joining) redirectShares(plan, tgt.id, govIdOf(src)); // SPEC-v41 4.3: yayin bekleyen payi ana tarafa gider
      planItemDelete(plan, tgt.id);
      if (apart) planShares(plan, offNote(govIdOf(tgt)), srcRefNow);
      if (tgtLinks.length) planLinkAll(plan, [srcRefNow, ...tgtLinks]);
    }
    const na = sideNames(tgt);
    const nb = sideNames(src);
    const saved = await withBusy(t('Kaydediliyor…', 'Saving…'),
      () => sendPlan(plan, `Birleştirdi: ${na.tr} → ${nb.tr}`, `Merged: ${na.en} into ${nb.en}`));
    if (!saved) return;
    const waiting = awaitsPublish(srcRefNow);
    let msg;
    if (drafted) {
      msg = t('{a}, {b} ile birleştirildi. Sonuç şu an yalnız Kriz Masasında görünür; delegeler için {a} birleşme yayınlanınca haritadan kalkacak.',
        '{a} was merged into {b}. The result is visible only to the Crisis Staff for now; for delegates {a} will be removed from the map once the merge is published.', { a: tgt.name, b: src.name });
    } else if (waiting) {
      msg = t('{a}, {b} ile birleştirildi. Sonuç şu an yalnız Kriz Masasında görünür.', '{a} was merged into {b}. The result is visible only to the Crisis Staff for now.', { a: tgt.name, b: src.name });
    } else {
      msg = t('{a}, {b} ile birleştirildi', '{a} was merged into {b}', { a: tgt.name, b: src.name });
    }
    ctx.ui.toast(msg, 'ok', drafted ? 8000 : waiting ? 6000 : 3500);
    if (store.tool === 'merge') store.setTool('select');
    store.select({ kind: src.kind, id: src.id });
    scrollInspectorTop();
  } finally {
    mergeBusy = false;
  }
}
