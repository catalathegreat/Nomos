// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). "Il aktar" penceresi ve kaydi (docs/SPEC-v29.md 4).
// Bir ya da birden cok il tek aliciya, tek country:batch ile: her verenin yeni geometrisi (ya da tamami gittiyse
// gizleme), alicinin yeni geometrisi (ya da yeni devlet ogesi), her ilin `owner`'i, baglar. Taslak ve yayin bugunku
// Toprak aktar ile ayni kural (planCountryChange). Geometri saf modulde (province-transfer.js) hesaplanir ve denetlenir;
// denetim duserse kayit yapilmaz, nedeni pencerede yazar. Il kodu, adi ve dosyasi degismez.
// Pencere v28 bolme penceresi kalibinda: saga yaslanir, hafif perde, haritada onizleme; birinci kat il ve alici, ikinci
// kat yalniz yeni devletin adi. Girisler: il paneli "Baska ulkeye ver…", ulke paneli "Il aktar…", sag tik "Bu ili ver".
// Yalniz Kriz Masasi ve yalniz yeni tabanda (settings.borderBase 'il'); eski tabanda girisler sonuk ve nedenli.
import { t, getLang } from '/shared/i18n.js';
import { isProvinceCode, provinceCountry, isIlBase, IL_BASE, baseOwnerOf, isItemOwner, baseExceptionsOf } from '/shared/admin1.js';
import { borderBaseOf, mapSetOf } from '/shared/border-base.js';
import {
  NEW_OVERRIDE_VISIBILITY, ctx, map, store, loaded, provinceOwner, loadedProvinces, ensureAdmin1, provinceFeature,
  allLoadedProvinces, countryAt, scrollInspectorTop, loadedBorderBase,
} from './countries-core.js';
import {
  getCountryName, getCountryNames, isCountryRemoved, isFullAdmin, newPlan, planCountryChange,
  planItemCreate, planItemUpdate, planItemDelete, planLinkAll, sendPlan, defaultCountryLayerId, sideNames, linkedOf, sameRef,
} from './countries-draft.js';
import { territorySides, receiverChoices, awaitsPublish } from './countries-transfer.js';
import { foldText, capitalFor } from './countries-capitals.js';
import { transferProvinces, provinceAtPoint, polygonsOf, sameTransferInput } from './province-transfer.js';
import { transferAsync, prewarmTransfer, closeTransferWorker, isAborted } from './province-transfer-client.js';
import { getPlaces } from './map.js';
import { ensureItemLayerId, registerBorderRows } from './draw.js';
import { yieldToBrowser } from './render.js';
import { markWrite } from './offline.js';
import { sharePanel, planShares, joinField } from './countries-share.js';
import { provinceTypeName } from './admin1.js';
import { baseCountriesAt, isStateItem } from './countries-state.js'; // silme onayini da kaydeder (SPEC-v46 3.7)
import { wrapLng, seamPlacedGeometry, viewFrameOf } from './world-seam.js';

const LIST_MAX = 300; // listede ayni anda en cok bu kadar il (arama daraltir)
const PLACE_MAX = 8; // aramada en cok bu kadar yer adi
const COUNTRY_FILES_MAX = 3; // aramada adi eslesen en cok bu kadar ulkenin il dosyasi yuklenir

// ---------------------------------------------------------------- durum ve adlar

function sessionSettings() {
  const v = store ? store.view() : null;
  return (v && v.session && v.session.settings) || {};
}

// Il aktarma acik mi? '' : acik; degilse nedeni (girislerde sonuk satirin aciklamasi). Saf karar (Node testi):
// fullAdmin, komitenin ayari (settings.borderBase, kol A), ulke dosyasi yuklu mu ve yuklu dosyanin tabani. Gecirmeden
// hemen sonra ayar 'il' olur ama yeni dosya inene kadar ulke geometrileri eski tabanindir; il aktarma denetimi onlarla
// yanlis duserdi, giris o arada sonuk ve nedenlidir (dosya inince countriesLoaded ile acilir).
export function transferBlockReason({ fullAdmin, settings, loaded: isLoaded, loadedBase }) {
  if (!fullAdmin) return t('İl aktarma yalnız Kriz Masası içindir', 'Transferring provinces is for the Crisis Staff only');
  if (!isIlBase(settings)) {
    return t('Bu komite eski sınır verisini kullanıyor; önce Hesap menüsü › Komite › Sınırları illere oturt.',
      'This committee uses the old border data; first use Account menu › Committee › Fit borders to provinces.');
  }
  if (!isLoaded) return t('Ülke sınırları henüz yüklenmedi', 'Country borders have not loaded yet');
  // Yuklenmesi istenen taban: borderBase 'il' veya bir harita seti (carthagerome gibi). Yuklu taban onunla ayniysa izin ver.
  const want = mapSetOf(settings) || borderBaseOf(settings);
  if (loadedBase !== want) {
    return t('Ülke sınırları yeni sınır verisine geçiyor; birazdan yeniden deneyin.',
      'Country borders are switching to the new border data; try again in a moment.');
  }
  return '';
}

export function provinceTransferBlocked() {
  return transferBlockReason({ fullAdmin: !!store && isFullAdmin(), settings: sessionSettings(), loaded, loadedBase: loadedBorderBase() });
}

// Ilin sahibinin gorunen adi (ulke ya da devlet ogesi). Masada olmayan oge silinmistir (v29 dogrulama K-4); delegede
// gorunmeyen oge (ya da sunucunun HIDDEN_OWNER sabiti) "Adsiz bolge" kalir.
export function ownerDisplayName(owner) {
  if (!owner) return t('Hiçbir ülke', 'No country');
  if (isItemOwner(owner)) {
    const it = store.rawItem(owner);
    if (!it && isFullAdmin()) return t('Hiçbir ülke (bölge silinmiş)', 'No country (area deleted)');
    return (it && (getLang() === 'en' ? it.titleEn || it.title : it.title || it.titleEn)) || t('Adsız bölge', 'Untitled area');
  }
  return getCountryName(owner);
}

// Kayitli sahibi silinmis bir devlet ogesi olan iller (masa). Bu iller hicbir tarafin topraginda degildir; aktarma onlari
// aliciya tamamen ekler (province-transfer.js unheld). Il basina (v29 dogrulama K-4, K-A): olagan bir ille birlikte
// secilince yalniz bu iller unheld olur, oburleri verenlerinden alinir.
export function deletedOwnerCodes(codes) {
  if (!store || !isFullAdmin() || !codes || !codes.length) return [];
  return codes.filter((c) => { const o = provinceOwner(c); return isItemOwner(o) && !store.rawItem(o); });
}

// Secili illerin hepsinin kayitli sahibi silinmis mi (eski yardimci; pencere deletedOwnerCodes kullanir)
export function ownersDeleted(codes) {
  return !!codes && codes.length > 0 && deletedOwnerCodes(codes).length === codes.length;
}

// ---------------------------------------------------------------- sayili metinler (EN tekil/cogul; v29 dogrulama K2)

const enN = (n, one, many) => (n === 1 ? one : many);

export function summaryText(n, a, from, to) {
  return t('{n} il, {a} km²: {from} → {to}', enN(n, '{n} province, {a} km²: {from} → {to}', '{n} provinces, {a} km²: {from} → {to}'), { n, a, from, to });
}

export function resultCountText(n) {
  return t('{n} sonuç', enN(n, '{n} result', '{n} results'), { n });
}

export function selectedText(n) {
  return t('{n} il seçili', enN(n, '{n} province selected', '{n} provinces selected'), { n });
}

export function ownCountText(name, n) {
  return t('{name}: {n} il', enN(n, '{name}: {n} province', '{name}: {n} provinces'), { name, n });
}

function ownerNames(owner) {
  if (isItemOwner(owner)) {
    const it = store.rawItem(owner);
    const n = (it && (it.title || it.titleEn)) || 'Bölge';
    return { tr: n, en: (it && (it.titleEn || it.title)) || n };
  }
  return owner ? getCountryNames(owner) : { tr: 'Hiçbir ülke', en: 'No country' };
}

const keyOfOwner = (owner) => (isItemOwner(owner) ? `item:${owner}` : `country:${owner}`);
const ownerOfKey = (key) => key.slice(key.indexOf(':') + 1);

function fmtKm2(m2) {
  const km = m2 / 1e6;
  return Number(km > 0 && km < 0.1 ? 0.1 : km).toLocaleString(t('tr-TR', 'en-GB'), { maximumFractionDigits: km >= 100 ? 0 : 1 });
}

const featureArea = new WeakMap();
function areaOfFeature(f) {
  if (!featureArea.has(f)) {
    let a = 0;
    try { a = turf.area(f); } catch { a = 0; }
    featureArea.set(f, a);
  }
  return featureArea.get(f);
}

// Il dosyasi (kod onegi) ve bugunku sahibi bu ulke olan taban illeri ile aktarilmis iller icin dosyalar; devlette topraginin degdigi ulkeler
async function ensureCountryProvinces(code) {
  const state = isItemOwner(code) ? store.rawItem(code) : null;
  if (!code || (isItemOwner(code) && !isStateItem(state))) return [];
  const files = new Set(state ? baseCountriesAt(state.geometry) : [code]);
  for (const f of allLoadedProvinces()) if (provinceOwner(f.id) === code) files.add(provinceCountry(f.id));
  const v = store.view();
  for (const id of Object.keys(v.countries || {})) if (isProvinceCode(id) && provinceOwner(id) === code) files.add(provinceCountry(id));
  for (const id of baseExceptionsOf(code, sessionSettings())) files.add(provinceCountry(id));
  await Promise.all([...files].map((a) => ensureAdmin1(a)));
  return allLoadedProvinces().filter((f) => provinceOwner(f.id) === code);
}

// Noktadaki il (yuklu dosyalarda). Yoksa noktadaki ulkenin dosyasi yuklenip yeniden bakilir.
export function provinceAt(latlng) {
  if (!latlng) return null;
  return provinceAtPoint(allLoadedProvinces(), wrapLng(latlng.lng), latlng.lat);
}

async function provinceAtLoading(latlng) {
  let code = provinceAt(latlng);
  if (code) return code;
  const c = countryAt(latlng);
  if (!c) return null;
  await ensureCountryProvinces(c);
  code = provinceAt(latlng);
  return code;
}

// ---------------------------------------------------------------- geometri girdisi

function sidesNow() {
  return territorySides().map((s) => ({ key: `${s.kind}:${s.id}`, kind: s.kind, id: s.id, name: s.name, geom: s.geom, item: s.item }));
}

function receiverSide(key, sides) {
  if (key === 'new') return { key: 'new', geom: null };
  const s = sides.find((x) => x.key === key);
  if (s) return { key, geom: s.geom };
  // haritadan kalkmis ulke (butun illeri gitmisti): yalniz verilen illerden olusur
  return { key, geom: null };
}

const WHY_TEXT = {
  empty: () => t('Önce en az bir il seçin.', 'Select at least one province first.'),
  nogiver: () => t('Seçili iller haritada hiçbir ülkenin topraklarında değil.', 'The selected provinces are not in the territory of any country on the map.'),
  self: (v) => t('Seçili iller zaten {to} topraklarında.', 'The selected provinces are already in the territory of {to}.', v),
  area: (v) => t('Denetim: işlem öncesi ve sonrası toplam alan tutmuyor (fark ≈{d} km²). Bu aktarım kaydedilmez.', 'Check: the total area before and after does not match (difference ≈{d} km²). This transfer is not saved.', v),
  crumb: (v) => t('Denetim: aktarım sınırda {n} küçük parça ya da delik bırakırdı (0,05 km² altı). Bu aktarım kaydedilmez.', enN(v.n, 'Check: the transfer would leave {n} small piece or hole on the border (under 0.05 km²). This transfer is not saved.', 'Check: the transfer would leave {n} small pieces or holes on the border (under 0.05 km²). This transfer is not saved.'), v),
  overlap: (v) => t('Denetim: veren ile alan üst üste binerdi (≈{d} km²). Bu aktarım kaydedilmez.', 'Check: the giver and the receiver would overlap (≈{d} km²). This transfer is not saved.', v),
  size: () => t('Sonuç geometrisi çok büyük (en fazla 200.000 nokta). Bu aktarım kaydedilmez.', 'The resulting geometry is too large (at most 200,000 points). This transfer is not saved.'),
  geometry: () => t('Geometri işlemi yapılamadı: sınır geçersiz ya da kendini kesiyor olabilir.', 'The geometry operation failed: the border may be invalid or self-intersecting.'),
};

// Cok ilde hangi ilin neden aktarilamadigi (v29 dogrulama K-A): res.failed [{ code, why }]. vars.nameOf: il kodu -> ad
function failedText(res, vars) {
  const nameOf = vars.nameOf || ((c) => c);
  const list = (why) => res.failed.filter((f) => f.why === why).map((f) => nameOf(f.code));
  const out = [];
  const none = list('nogiver');
  const self = list('self');
  if (none.length) {
    out.push(t('Aktarılamıyor: {list}. Bu il haritada hiçbir ülkenin topraklarında değil.',
      enN(none.length, 'Cannot be transferred: {list}. This province is not in the territory of any country on the map.',
        'Cannot be transferred: {list}. These provinces are not in the territory of any country on the map.'), { list: none.join(', ') }));
  }
  if (self.length) {
    out.push(t('Aktarılamıyor: {list}. Zaten {to} topraklarında.',
      'Cannot be transferred: {list}. Already in the territory of {to}.', { list: self.join(', '), to: vars.to || '' }));
  }
  out.push(t('Hiçbir il aktarılmadı; bu illeri seçimden çıkarın.', 'No province was transferred; remove these provinces from the selection.'));
  return out.join(' ');
}

export function whyText(res, vars = {}) {
  const c = res.check || {};
  if (Array.isArray(res.failed) && res.failed.length && vars.count > 1) return failedText(res, vars);
  const fn = WHY_TEXT[res.why] || WHY_TEXT.geometry;
  return fn({ ...vars, d: fmtKm2(Math.abs(c.areaDiff || c.overlap || 0)), n: (c.newParts || 0) + (c.newHoles || 0) });
}

// Aktarimin hesabi (saf modul) icin girdiler: secili iller, haritadaki taraflar, alici. Sahibi silinmis iller il basina
// unheld (v29 dogrulama K-A). Disa acik: Node testi pencerenin kullandigi yolu dogrudan sinar.
export function transferInput(codes, recvKey) {
  const provinces = codes.map((code) => ({ code, geom: (provinceFeature(code) || {}).geometry })).filter((p) => p.geom);
  const sides = sidesNow();
  const receiver = receiverSide(recvKey, sides);
  return { provinces, sides, receiver, unheld: deletedOwnerCodes(codes) };
}

export function computeFor(codes, recvKey) {
  const input = transferInput(codes, recvKey);
  const res = transferProvinces(input);
  return { res, sides: input.sides, receiver: input.receiver, input };
}

// Alicinin kendiliginden secimi (saf; Node testi). Il secili degilken alici yok. Masa elle secmediyse liste her yeniden
// dizilince ilk satir (sinir komsusu once); elle secilen alici listede (ya da 'new') kaldikca korunur (v29 dogrulama K1).
export function pickReceiver({ recvKey, manual, choices, hasProvinces }) {
  if (!hasProvinces) return '';
  if (manual && recvKey && (recvKey === 'new' || choices.some((c) => c.key === recvKey))) return recvKey;
  return choices.length ? choices[0].key : 'new';
}

// ---------------------------------------------------------------- kayit

// res: transferProvinces sonucu; recvKey: 'country:SYR' | 'item:i_..' | 'new'. Plan kurulur ve gonderilir; basarida
// { recvRef, givers, owner }, degilse null.
async function applyProvinceTransfer(codes, recvKey, res, newName, share) {
  const built = await buildProvincePlan(codes, recvKey, res, newName, share);
  if (!built) return null;
  const ok = await sendPlan(built.plan, built.title, built.titleEn);
  return ok ? { recvRef: built.recvRef, givers: built.givers, owner: built.owner } : null;
}

// Yeni ulkenin adi; degistirilmemis hazir ad iki dilde de yazilir (Ingilizce ekranda Turkce ad kalmasin)
export const newStateTitle = (name) => (!name || ['Yeni ülke', 'New country'].includes(name) ? { title: 'Yeni ülke', titleEn: 'New country' } : { title: name.slice(0, 200), titleEn: '' });

// Tek country:batch plani (gondermez; Node testi adimlari dogrudan sinar)
// share: "Ülke durumu da paylaşılsın" (countries-share.js value(); SPEC-v41 4). Varsa sinirlar da taslaga yazilir: ikisi ayni yayinda
export async function buildProvincePlan(codes, recvKey, res, newName = '', share = null) {
  const opts = share ? { draft: true } : {};
  const plan = newPlan();
  const refs = [];
  const sides = sidesNow();
  const settings = sessionSettings();
  let recvRef;
  let owner;
  let anyDraft = false; // sinir adimlarindan biri taslaga gidiyor mu (v29 dogrulama K-B)
  if (recvKey === 'new') {
    const layerId = defaultCountryLayerId() || await ensureItemLayerId();
    if (!layerId) { ctx.ui.toast(t('Yeni bölge için uygun bir katman yok', 'There is no suitable layer for the new area'), 'error'); return null; }
    const id = planItemCreate(plan, {
      type: 'polygon', kind: 'state', layerId,
      ...newStateTitle(newName),
      geometry: res.receiverGeom,
      style: { paletteId: '', color: '#f59e0b', color2: '', pattern: 'solid', fg: '', border: '', fillOpacity: 0.3, opacity: 1, weight: 1.5, dashArray: '' },
      visibility: { ...NEW_OVERRIDE_VISIBILITY },
    });
    recvRef = { kind: 'item', id };
    owner = id;
  } else if (recvKey.startsWith('country:')) {
    const code = ownerOfKey(recvKey);
    // butun illeri gitmis (haritadan kalkmis) ulke geri doner
    anyDraft = planCountryChange(plan, code, isCountryRemoved(code) ? { geometry: res.receiverGeom, hidden: false } : { geometry: res.receiverGeom }, opts).draft;
    recvRef = { kind: 'country', id: code };
    owner = code;
  } else {
    const id = ownerOfKey(recvKey);
    planItemUpdate(plan, id, { geometry: res.receiverGeom });
    recvRef = { kind: 'item', id };
    owner = id;
  }
  refs.push(recvRef);
  const givers = [];
  for (const g of res.givers) {
    const side = sides.find((s) => s.key === g.key) || sideOfKey(g.key);
    if (!side) continue;
    givers.push({ ...side, whole: g.whole });
    if (side.kind === 'country') {
      if (planCountryChange(plan, side.id, g.geom ? { geometry: g.geom } : { hidden: true, ...joinField(share, side.id, owner) }, opts).draft) anyDraft = true;
      refs.push({ kind: 'country', id: side.id });
    } else if (g.geom) {
      planItemUpdate(plan, side.id, { geometry: g.geom });
      refs.push({ kind: 'item', id: side.id });
    } else {
      const links = linkedOf(store.rawItem(side.id)).filter((r) => !r.hide && !sameRef(r, recvRef));
      planItemDelete(plan, side.id);
      refs.push(...links);
    }
  }
  planShares(plan, share, recvRef);
  // ilin sahibi: alici; taban sahibine donunce alan silinir (null). Kaydi olmayan ve tabaninda kalan ile adim yok. Yalniz
  // gercekten tasinan iller (res.moved; v29 dogrulama K-A). Sinirlardan biri taslaktaysa owner da taslakta: delege yayina
  // kadar ne yeni siniri ne yeni sahibi gorur; taslak atilinca sahiplik de atilir (gizli il kaydinda da; K-B).
  const moved = Array.isArray(res.moved) ? codes.filter((c) => res.moved.includes(c)) : codes;
  for (const code of moved) {
    const base = baseOwnerOf(code, settings);
    if (owner === base && !store.rawCountry(code)) continue;
    planCountryChange(plan, code, { owner: owner === base ? null : owner }, { draft: anyDraft });
    refs.push({ kind: 'country', id: code });
  }
  planLinkAll(plan, refs);
  codes = moved;
  const names = codes.map((c) => getCountryNames(c));
  // veren yoksa (sahibi silinmis il, K-4) "Hiçbir ülke"
  // veren yoksa ya da bazi iller verensizse (sahibi silinmis il, K-4 ve K-A) "Hiçbir ülke" de yazilir
  const from = [...givers.map((g) => sideNames(g)), ...(!givers.length || (res.unheld && res.unheld.length) ? [ownerNames('')] : [])];
  const to = recvKey === 'new' ? { tr: newName || 'Yeni ülke', en: newName || 'New country' } : ownerNames(owner);
  const fromTr = from.map((x) => x.tr).join(', ');
  const fromEn = from.map((x) => x.en).join(', ');
  const listTr = names.slice(0, 5).map((n) => n.tr).join(', ') + (names.length > 5 ? ` +${names.length - 5}` : '');
  const listEn = names.slice(0, 5).map((n) => n.en).join(', ') + (names.length > 5 ? ` +${names.length - 5}` : '');
  // Ad tek basina: 800 kadar ilin adi zaten "ili", "Eyaleti", "Prefecture" gibi biter (v49 Z-8)
  const title = codes.length === 1
    ? `${names[0].tr} el değiştirdi: ${fromTr} → ${to.tr}`
    : `${codes.length} il el değiştirdi (${listTr}): ${fromTr} → ${to.tr}`;
  const titleEn = codes.length === 1
    ? `${names[0].en} changed hands: ${fromEn} → ${to.en}`
    : `${codes.length} provinces changed hands (${listEn}): ${fromEn} → ${to.en}`;
  return { plan, recvRef, givers, owner, title, titleEn };
}

function sideOfKey(key) {
  const id = ownerOfKey(key);
  if (key.startsWith('country:')) return { key, kind: 'country', id, name: getCountryName(id) };
  const item = store.rawItem(id);
  return item ? { key, kind: 'item', id, name: ownerDisplayName(id), item } : null;
}

// "Geri al" dugmeli bildirim (v28 undoToast; arada baska hamle yapildiysa dugme onu geri almaz)
function undoToast(text, ms) {
  const sig = JSON.stringify([store.history && store.history.undo, store.history && store.history.undoStep]);
  return ctx.ui.toast(text, 'ok', ms, {
    action: {
      label: t('Geri al', 'Undo'),
      onClick: () => {
        if (JSON.stringify([store.history && store.history.undo, store.history && store.history.undoStep]) !== sig) {
          ctx.ui.toast(t('Bu arada başka bir hamle yapıldı; üst çubuktaki Geri al düğmesini kullanın.', 'Something else was done in the meantime; use Undo in the top bar.'), 'warn');
          return;
        }
        import('./undo.js').then((m) => m.runHistory('undo')).catch((e) => console.error('[il aktar geri al]', e));
      },
    },
  });
}

// ---------------------------------------------------------------- haritada onizleme

function previewLayer(codes) {
  const polys = [];
  for (const code of codes) {
    const f = provinceFeature(code);
    if (f) polys.push(...polygonsOf(f.geometry));
  }
  if (!polys.length) return null;
  try {
    // SPEC-v30: onizleme de gorunum kopyasinda ve 180'de dikissiz (Cukotka)
    return L.geoJSON(seamPlacedGeometry({ type: 'MultiPolygon', coordinates: polys }, viewFrameOf(map)), {
      pane: 'zMeasure', interactive: false, pmIgnore: true, snapIgnore: true,
      style: () => ({ className: 'zm-tr-preview zm-pt-preview', weight: 2.5, opacity: 1, fillOpacity: 0.35, dashArray: '6 4' }),
    }).addTo(map);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- pencere

let opened = false;
let seq = 0;

// opts: { province } (il paneli, sag tik), { country } (ulke ya da devlet paneli), { latlng } (sag tik, il verisi yuklu degil),
// { fresh: true } ("Yeni ülke kur": alici yeni bir ulke), { to: 'SYR' } (hazir alici: isgal eden ya da catismayi kazanan ulke)
export async function openProvinceTransfer(opts = {}) {
  const why = provinceTransferBlocked();
  if (why) { ctx.ui.toast(why, 'error', 6000); return false; }
  if (opened) return false;
  opened = true;
  try {
    return await provinceDialog(opts);
  } finally {
    opened = false;
  }
}

// SPEC-v46 Y4: noktadaki ili bu ulkeye verme onerisi (catisma raporu: kazananin birligi nerede, ulkesi kim). Verilecek il yoksa (aktarma kapali,
// denizde, il zaten onun) null. Doner: { code, name, owner, label, open() }; open il aktar penceresini hazir aliciyla acar, kendiliginden bir
// sey degismez
export async function provinceOffer(latlng, to) {
  if (!to || provinceTransferBlocked()) return null;
  const code = await provinceAtLoading(latlng);
  const owner = code ? provinceOwner(code) : '';
  if (!owner || owner === to) return null;
  const name = getCountryName(code);
  return { code, name, owner, label: t('Ver: {name} → {to}', 'Give {name} to {to}', { name, to: ownerDisplayName(to) }), open: () => openProvinceTransfer({ province: code, to }) };
}

async function provinceDialog(opts) {
  const el = ctx.ui.el;
  const uid = `zm-pt-${++seq}`;
  const selected = new Set();
  let listCountry = '';
  if (opts.latlng) {
    const code = await provinceAtLoading(opts.latlng);
    if (code) opts = { ...opts, province: code };
    else listCountry = countryAt(opts.latlng) || '';
  }
  if (opts.province && isProvinceCode(opts.province)) {
    await ensureAdmin1(provinceCountry(opts.province));
    selected.add(opts.province);
    listCountry = provinceOwner(opts.province);
  } else if (opts.country) listCountry = opts.country;
  if (listCountry) await ensureCountryProvinces(listCountry);

  let recvKey = opts.fresh ? 'new' : opts.to ? keyOfOwner(opts.to) : '';
  let recvManual = !!recvKey; // alici masanin elle sectigi mi (degilse liste her yeniden dizilince ilk satir; v29 dogrulama K1)
  let choices = [];
  let res = null;
  let resInput = null; // res hangi girdiyle hesaplandi (v34: "Ver" ayni girdide hesabi yinelemez)
  let picking = false;
  let preview = null;
  let box = null;
  let primary = null;
  let placeRows = null;
  let calcSeq = 0; // ozet hesabi
  let recvSeq = 0; // alici listesi (ayri sayac: hesap zamanlayicisi bekleyen listeyi iptal etmesin)

  // ---- birinci kat: hangi iller
  const search = el('input.input.zm-pt-search', {
    type: 'search', autocomplete: 'off', placeholder: t('İl ya da yer ara…', 'Search provinces or places…'),
    'aria-label': t('İl ya da yer ara', 'Search provinces or places'), 'aria-controls': `${uid}-list`,
  });
  const pickBtn = el('button.btn.sm.zm-pt-pick', { type: 'button', 'aria-pressed': 'false' }, t('Haritadan seç', 'Pick on the map'));
  const pickHint = el('p.zm-pt-pickhint', { hidden: true, role: 'status' },
    t('Haritada illere tıklayın: tıklanan il eklenir ya da çıkar. Bitirmek için Esc ya da yeniden "Haritadan seç".',
      'Click provinces on the map: a clicked province is added or removed. Press Esc or "Pick on the map" again to finish.'));
  const list = el('div.zm-pt-list', { id: `${uid}-list`, role: 'list', 'aria-label': t('İller', 'Provinces') });
  const count = el('p.zm-pt-count.muted');
  // ---- birinci kat: kime
  const rsearch = el('input.input.zm-pt-rsearch', {
    type: 'search', autocomplete: 'off', placeholder: t('Ülke ara…', 'Search countries…'),
    'aria-label': t('Alıcıyı ara', 'Search the receiver'),
  });
  const recvList = el('div.zm-pt-recv', { role: 'radiogroup', 'aria-label': t('Kime verilsin?', 'Give to whom?') });
  // ---- ozet ve uyarilar
  const summary = el('p.zm-pt-summary');
  const warn = el('ul.zm-pt-warn');
  const error = el('p.zm-pt-error', { role: 'alert', hidden: true });
  const share = sharePanel({ ui: ctx.ui }); // SPEC-v41 4: ulke durumu da paylasilsin
  // ---- ikinci kat: yeni devletin adi (yalniz gerekiyorsa)
  const nameIn = el('input.input.zm-pt-newname', { type: 'text', maxlength: '200', value: t('Yeni ülke', 'New country'), 'aria-label': t('Yeni ülkenin adı', 'Name of the new country') });
  const second = el('details.zm-pt-more', { hidden: true, open: true },
    el('summary', {}, t('Yeni ülke', 'New country')),
    el('label.zm-pt-field', {}, el('span', {}, t('Adı', 'Name')), nameIn));

  // "Yeni ulke kur"da alici bellidir: iki yuz ulkelik "Kime verilsin?" listesi yerine adi sorulur
  const toWhom = opts.fresh ? second : el('section.zm-pt-to', { 'aria-label': t('Kime verilsin?', 'Give to whom?') },
    el('h4.zm-pt-q', {}, t('Kime verilsin?', 'Give to whom?')), rsearch, recvList);
  const body = el('div.zm-pt', {},
    el('section.zm-pt-which', { 'aria-label': t('Hangi iller?', 'Which provinces?') },
      el('h4.zm-pt-q', {}, t('Hangi iller?', 'Which provinces?')),
      el('div.zm-pt-searchrow', {}, search, pickBtn), pickHint, list, count),
    toWhom,
    el('section.zm-pt-sum', { 'aria-live': 'polite' }, summary, warn, error),
    share.node, opts.fresh ? null : second);

  // ---- il listesi
  const nameOf = (f) => getCountryName(f.id);
  const altOf = (f) => {
    const p = f.properties || {};
    const other = getLang() === 'en' ? (p.nameTr || p.name) : (p.nameEn || p.name);
    return other && other !== nameOf(f) ? other : '';
  };
  const rowFor = (f, extra = '') => {
    const owner = provinceOwner(f.id);
    const box1 = el('input', { type: 'checkbox', checked: selected.has(f.id), dataset: { code: f.id } });
    box1.addEventListener('change', () => { toggle(f.id, box1.checked); });
    const meta = [provinceTypeName(f, getLang()) || t('İl', 'Province'), owner !== listCountry || extra ? ownerDisplayName(owner) : '', `≈${fmtKm2(areaOfFeature(f))} km²`]
      .filter(Boolean).join(' · ');
    return el('label.zm-pt-row', { role: 'listitem', dataset: { code: f.id } }, box1,
      el('span.zm-pt-name', {}, nameOf(f)),
      el('span.zm-pt-alt', {}, [extra, altOf(f)].filter(Boolean).join(' · ')),
      el('span.zm-pt-meta', {}, meta));
  };

  const matches = (f, q) => {
    const p = f.properties || {};
    return [nameOf(f), p.nameTr, p.nameEn, p.name].some((s) => s && foldText(s).includes(q));
  };

  let searchSeq = 0;
  async function drawList() {
    const q = foldText(search.value.trim());
    const mine = ++searchSeq;
    const rows = [];
    const seen = new Set();
    const push = (f, extra) => { if (f && !seen.has(f.id) && rows.length < LIST_MAX) { seen.add(f.id); rows.push(rowFor(f, extra)); } };
    // secili iller her zaman ustte
    for (const code of selected) push(provinceFeature(code));
    if (!q) {
      const own = listCountry ? allLoadedProvinces().filter((f) => provinceOwner(f.id) === listCountry) : [];
      own.sort((a, b) => nameOf(a).localeCompare(nameOf(b), t('tr', 'en')));
      for (const f of own) push(f);
      count.textContent = listCountry
        ? ownCountText(ownerDisplayName(listCountry), own.length)
        : t('Bir il ya da yer arayın, ya da haritadan seçin.', 'Search for a province or a place, or pick on the map.');
    } else if (q.length >= 2) {
      // adi eslesen ulkelerin illeri (dosyasi yuklenir)
      const cmatch = sidesNow().filter((s) => s.kind === 'country' && foldText(s.name).includes(q)).slice(0, COUNTRY_FILES_MAX);
      const need = cmatch.filter((s) => !loadedProvinces(s.id));
      if (need.length) Promise.all(need.map((s) => ensureCountryProvinces(s.id))).then(() => { if (mine === searchSeq) drawList(); });
      for (const f of allLoadedProvinces().filter((x) => matches(x, q)).sort((a, b) => nameOf(a).localeCompare(nameOf(b), t('tr', 'en')))) push(f, '');
      for (const s of cmatch) for (const f of allLoadedProvinces().filter((x) => provinceOwner(x.id) === s.id)) push(f, '');
      // yer adlari: yerin icinde oldugu il
      if (!placeRows) placeRows = await getPlaces().catch(() => null);
      if (mine !== searchSeq) return;
      const places = (placeRows || []).filter((p) => foldText(p.nameTr).includes(q) || foldText(p.nameEn).includes(q))
        .sort((a, b) => (b.pop || 0) - (a.pop || 0)).slice(0, PLACE_MAX);
      const wait = [];
      for (const p of places) {
        const code = provinceAt({ lat: p.lat, lng: p.lng });
        if (code) push(provinceFeature(code), t('Yer: {name}', 'Place: {name}', { name: p.name }));
        else if (p.country && !loadedProvinces(p.country)) wait.push(p.country);
      }
      if (wait.length) Promise.all([...new Set(wait)].slice(0, COUNTRY_FILES_MAX).map((c) => ensureAdmin1(c))).then(() => { if (mine === searchSeq) drawList(); });
      count.textContent = rows.length ? resultCountText(rows.length) : t('Eşleşen il ya da yer yok', 'No matching province or place');
    } else {
      count.textContent = t('Aramak için en az iki harf yazın.', 'Type at least two letters to search.');
    }
    if (mine !== searchSeq) return;
    list.replaceChildren(...rows);
  }

  function toggle(code, on) {
    if (on) selected.add(code); else selected.delete(code);
    for (const n of list.querySelectorAll('input[type=checkbox]')) if (n.dataset.code === code) n.checked = on;
    refreshPreview(on && !picking);
    refreshReceivers();
  }

  function refreshPreview(fit = false) {
    if (preview) { preview.remove(); preview = null; }
    preview = previewLayer([...selected]);
    if (fit && preview) showOnMap(preview);
  }

  const viewKey = () => { try { const c = map.getCenter(); return `${c.lat},${c.lng},${map.getZoom()}`; } catch { return ''; } };

  // Secilen iller pencerenin altinda kaldiysa harita onlari gorunen alana getirir (genis ekranda pencerenin solu)
  function showOnMap(layer) {
    try {
      const b = layer.getBounds();
      if (!b.isValid()) return;
      const wide = (globalThis.innerWidth || 0) >= 720 && box && typeof box.getBoundingClientRect === 'function';
      const right = wide ? Math.max(24, map.getContainer().getBoundingClientRect().right - box.getBoundingClientRect().left + 24) : 24;
      const frame = map.getContainer().getBoundingClientRect();
      const tl = map.latLngToContainerPoint(b.getNorthWest());
      const br = map.latLngToContainerPoint(b.getSouthEast());
      if (tl.x >= 24 && tl.y >= 24 && br.x <= frame.width - right && br.y <= frame.height - 24) return;
      map.flyToBounds(b, { paddingTopLeft: [24, 24], paddingBottomRight: [right, 24], maxZoom: 8, duration: 0.6 });
    } catch { /* harita hazir degil */ }
  }

  // ---- alici listesi
  async function refreshReceivers() {
    const mine = ++recvSeq;
    const codes = [...selected];
    const sides = sidesNow();
    let list2 = [];
    if (codes.length) {
      const polys = [];
      for (const c of codes) { const f = provinceFeature(c); if (f) polys.push(...polygonsOf(f.geometry)); }
      const piece = { type: 'MultiPolygon', coordinates: polys };
      const owners = new Set(codes.map((c) => keyOfOwner(provinceOwner(c))));
      const giver = sides.find((s) => owners.has(s.key)) || { kind: '', id: '' };
      try { list2 = await receiverChoices(giver, piece); } catch { list2 = sides; }
      if (mine !== recvSeq) return;
      // illerin bugunku sahipleri (verenler) alici olamaz
      list2 = list2.filter((s) => !owners.has(`${s.kind}:${s.id}`));
    } else {
      list2 = sides.slice().sort((a, b) => a.name.localeCompare(b.name, t('tr', 'en')));
    }
    // illerin haritadan kalkmis taban sahibi (geri verme)
    for (const c of codes) {
      const b = baseOwnerOf(c, sessionSettings());
      if (b && !isItemOwner(b) && isCountryRemoved(b) && !list2.some((s) => s.kind === 'country' && s.id === b)) {
        list2.push({ kind: 'country', id: b, name: getCountryName(b), removed: true });
      }
    }
    choices = list2.map((s) => ({ ...s, key: `${s.kind}:${s.id}` }));
    recvKey = pickReceiver({ recvKey, manual: recvManual, choices, hasProvinces: codes.length > 0 });
    if (!recvKey) { if (opts.fresh && !codes.length) recvKey = 'new'; else recvManual = false; }
    else if (recvManual && recvKey !== 'new' && !choices.some((c) => c.key === recvKey)) recvManual = false;
    drawReceivers(true);
    recompute();
  }

  function drawReceivers(reveal = false) {
    const q = foldText(rsearch.value.trim());
    const name = `${uid}-recv`;
    const opt = (key, text, tag) => {
      const input = el('input', { type: 'radio', name, value: key, checked: !!recvKey && key === recvKey });
      input.addEventListener('change', () => { if (input.checked) { recvKey = key; recvManual = true; second.hidden = key !== 'new'; recompute(); } });
      return el('label.zm-pt-opt', { dataset: { key } }, input, el('span.zm-pt-optname', {}, text), tag ? el('small.zm-pt-tag.muted', {}, tag) : null);
    };
    // ilk satir (SPEC-v46 3.5): iki yuz satirlik listenin sonunda bulunmuyordu
    const rows = [opt('new', t('Yeni bir ülke kur', 'Set up a new country'), t('toprağının nüfusu ve ekonomisiyle doğar', 'starts with the people and economy of its land'))];
    rows[0].classList.add('zm-pt-opt-new');
    for (const c of choices) {
      if (q && !foldText(c.name).includes(q) && c.key !== recvKey) continue;
      const tag = c.removed ? t('Haritadan kalkmış', 'Removed from the map')
        : c.contact > 0 ? t('Sınır komşusu', 'Neighbour')
          : Number.isFinite(c.dist) ? t('≈{d} km', '≈{d} km', { d: Math.round(c.dist).toLocaleString(t('tr-TR', 'en-GB')) })
            : '';
      rows.push(opt(c.key, c.name, tag));
      if (rows.length >= LIST_MAX) break;
    }
    recvList.replaceChildren(...rows);
    second.hidden = recvKey !== 'new';
    // secili satir listede gorunur (liste yeniden dizilince secim kutunun disinda kalmasin)
    if (reveal) revealReceiver();
  }

  function revealReceiver() {
    if (!recvKey) return;
    const row = [...recvList.querySelectorAll('.zm-pt-opt')].find((n) => n.dataset && n.dataset.key === recvKey);
    if (row && typeof row.scrollIntoView === 'function') {
      try { row.scrollIntoView({ block: 'nearest' }); } catch { /* eski tarayici */ }
    }
  }

  // ---- hesap ve ozet
  let calcTimer = 0;
  function recompute() {
    clearTimeout(calcTimer);
    const mine = ++calcSeq; // suren hesabin sonucu eski secime aittir: yazilmaz
    res = null;
    resInput = null;
    paintSummary(null, true);
    calcTimer = setTimeout(async () => {
      await yieldToBrowser();
      if (mine !== calcSeq) return;
      const codes = [...selected];
      if (!codes.length || !recvKey) { res = { ok: false, why: 'empty' }; paintSummary(res, false); return; }
      // v34: hesap iscide (province-transfer-client.js); sayfa bu sirada tepki verir. Yeni hesap suren hesabi keser.
      const input = transferInput(codes, recvKey);
      let r;
      try { r = await transferAsync(input); } catch (e) { if (isAborted(e)) return; throw e; }
      if (mine !== calcSeq) return;
      res = r;
      resInput = input;
      paintSummary(res, false);
    }, 120);
  }

  // Pay ozetle birlikte: her verenin kendi illeri (iscinin sonucundan; geometri burada yeniden hesaplanmaz). Ayni sonuc ve ad icin bir kez
  let shareFor = null; // { r, name }
  const pieces = new Map(); // il listesi -> parca: ayni parcada masanin kaydirdigi pay yerinde kalir
  async function refreshShare(r) {
    const codes = [...selected];
    if (!r || !r.ok) { if (!codes.length) { shareFor = null; share.set(null); } return; }
    const name = recvKey === 'new' ? nameIn.value.trim() : '';
    if (shareFor && shareFor.r === r && shareFor.name === name) return;
    shareFor = { r, name };
    const sides = sidesNow();
    const id = ownerOfKey(recvKey);
    const into = recvKey === 'new' ? null : sides.find((s) => s.key === recvKey) || { kind: recvKey.startsWith('item:') ? 'item' : 'country', id, name: ownerDisplayName(id) };
    const pieceOf = (list) => {
      const k = list.join();
      if (!pieces.has(k)) pieces.set(k, { type: 'MultiPolygon', coordinates: list.flatMap((c) => polygonsOf((provinceFeature(c) || {}).geometry)) });
      return pieces.get(k);
    };
    const givers = r.givers.map((g) => {
      const side = sides.find((s) => s.key === g.key);
      const mine = codes.filter((c) => keyOfOwner(provinceOwner(c)) === g.key);
      const piece = pieceOf(mine.length ? mine : codes);
      return side && piece.coordinates.length ? { side, piece, provinces: mine.length ? mine : codes, whole: !!g.whole } : null;
    }).filter(Boolean);
    await share.set({ givers, into, newName: name });
    paintPrimary();
  }

  const recvName = () => (recvKey === 'new' ? (nameIn.value.trim() || t('Yeni ülke', 'New country')) : recvKey ? ownerDisplayName(ownerOfKey(recvKey)) : '');

  function paintSummary(r, busy) {
    const codes = [...selected];
    warn.replaceChildren();
    error.hidden = true;
    if (!codes.length) {
      // il secilmeden alici ve birincil dugme yok; neden ozet satirinda (v29 dogrulama K1)
      summary.textContent = WHY_TEXT.empty();
    } else if (busy) {
      summary.textContent = t('Hesaplanıyor…', 'Calculating…');
    } else if (r && r.ok) {
      const from = [...r.givers.map((g) => ownerDisplayName(ownerOfKey(g.key))), ...(!r.givers.length || (r.unheld && r.unheld.length) ? [ownerDisplayName('')] : [])].join(', ');
      summary.textContent = summaryText(codes.length, fmtKm2(r.area), from, recvName());
      for (const g of r.givers) {
        const id = ownerOfKey(g.key);
        if (g.whole) {
          warn.append(el('li', {}, g.key.startsWith('item:')
            ? t('"{name}" bölgesi silinir (bütün toprağı gidiyor).', 'The area "{name}" is deleted (all of its territory goes).', { name: ownerDisplayName(id) })
            : t('{name} bütün topraklarını kaybeder ve haritadan kalkar.', '{name} loses all of its territory and is removed from the map.', { name: getCountryName(id) })));
        } else if (g.key.startsWith('country:')) {
          const caps = (capitalFor(id).capitals || []).filter((c) => codes.some((code) => {
            const f = provinceFeature(code);
            return f && provinceAtPoint([f], c.lng, c.lat) === code;
          }));
          for (const c of caps) {
            const v = { name: getCountryName(id), city: c.name };
            warn.append(el('li', {}, codes.length === 1
              ? t('{name} başkenti {city} bu ille birlikte gider; başkent yıldızı kalkar.', 'The capital of {name}, {city}, goes with this province; the capital star is removed.', v)
              : t('{name} başkenti {city} bu illerle birlikte gider; başkent yıldızı kalkar.', 'The capital of {name}, {city}, goes with these provinces; the capital star is removed.', v)));
          }
        }
      }
    } else if (r) {
      summary.textContent = codes.length ? selectedText(codes.length) : '';
      error.textContent = whyText(r, { to: recvName(), count: codes.length, nameOf: (c) => getCountryName(c) });
      error.hidden = false;
    } else summary.textContent = '';
    if (!busy) refreshShare(r);
    paintPrimary();
  }

  function paintPrimary() {
    if (!primary) return;
    const codes = [...selected];
    const to = recvName();
    primary.textContent = opts.fresh ? (codes.length ? t('Kur: {n} il → {to}', codes.length === 1 ? 'Set up {to} with 1 province' : 'Set up {to} with {n} provinces', { n: codes.length, to }) : t('Ülkeyi kur', 'Set up the country')) : codes.length === 1 && to
      ? t('Ver: {name} → {to}', 'Give {name} to {to}', { name: getCountryName(codes[0]), to })
      : codes.length && to ? t('Ver: {n} il → {to}', 'Give {n} provinces to {to}', { n: codes.length, to }) : t('Ver', 'Give');
    primary.disabled = !(res && res.ok && codes.length && recvKey) || share.busy();
    // kapali dugmenin nedeni (ipucu; ozet satiri da ayni nedeni yazar)
    primary.title = !codes.length ? WHY_TEXT.empty() : !recvKey ? t('Önce alıcıyı seçin.', 'Choose the receiver first.') : '';
  }

  // ---- haritadan sec
  const mapBox = map.getContainer();
  const onMapClick = async (e) => {
    if (!picking || e.button !== 0) return;
    if (e.target && e.target.closest && e.target.closest('.leaflet-control, .modal')) return;
    if ((map.dragging && map.dragging.moved && map.dragging.moved())) return;
    e.stopPropagation();
    e.preventDefault();
    const code = await provinceAtLoading(map.mouseEventToLatLng(e));
    if (!code) { ctx.ui.toast(t('Burada il yok', 'There is no province here'), 'warn', 2500); return; }
    toggle(code, !selected.has(code));
    drawList();
  };
  const onKey = (e) => {
    if (!picking || e.key !== 'Escape') return;
    e.stopPropagation();
    e.preventDefault();
    setPicking(false);
  };
  function setPicking(on) {
    picking = on;
    pickBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    pickBtn.classList.toggle('active', on);
    pickHint.hidden = !on;
    if (box) {
      box.classList.toggle('zm-pt-picking', on);
      if (box.parentNode && box.parentNode.classList) box.parentNode.classList.toggle('zm-pt-picking', on);
    }
    mapBox.classList.toggle('zm-pt-mapping', on);
    if (on) {
      mapBox.addEventListener('click', onMapClick, true);
      document.addEventListener('keydown', onKey, true);
    } else {
      mapBox.removeEventListener('click', onMapClick, true);
      document.removeEventListener('keydown', onKey, true);
    }
  }
  pickBtn.addEventListener('click', () => setPicking(!picking));

  search.addEventListener('input', () => drawList());
  search.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const first = list.querySelector('.zm-pt-row:not(:has(input:checked)) input');
    if (first) { first.checked = true; toggle(first.dataset.code, true); }
  });
  rsearch.addEventListener('input', () => drawReceivers());
  // yeni devletin adi ozet ve birincil dugmede birlikte (v29 dogrulama K2)
  nameIn.addEventListener('input', () => { if (res && res.ok) paintSummary(res, false); else paintPrimary(); });

  const offLoaded = store.on('admin1Loaded', () => { if (!search.value.trim()) drawList(); });
  await drawList();
  refreshPreview();
  refreshReceivers();

  let result = null;
  prewarmTransfer(); // v34: isci ilk ozet hesabindan once acilsin
  try {
    result = await ctx.ui.modal({
      title: recvKey === 'new' ? t('Yeni ülke kur', 'Set up a new country') : t('İl aktar', 'Transfer provinces'),
      body, wide: true, extraClass: 'zm-pt-modal', outsideCloses: false, autoFocusInput: false,
      onDismiss: () => { if (picking) { setPicking(false); return false; } return true; },
      actions: [
        { label: t('Vazgeç', 'Cancel'), value: null },
        { label: t('Ver', 'Give'), kind: 'primary', onClick: async () => {
          const codes = [...selected];
          if (!codes.length || !recvKey || share.busy()) return false;
          // pencere acikken taban degismis olabilir (Geri al, ikinci masa, yeni dosya henuz inmedi): karar son anda
          const blocked = provinceTransferBlocked();
          if (blocked) { error.textContent = blocked; error.hidden = false; return false; }
          // en son durumla hesap (arada harita degismis olabilir); denetim duserse kayit yok. v34: girdi ozetteki hesabinkiyle
          // ayniysa (ayni iller, alici, taraf geometrileri) o sonuc kullanilir, hesap yinelenmez; degilse hesap iscide
          const recvAtClick = recvKey;
          let input = transferInput(codes, recvKey);
          let r = res && resInput && sameTransferInput(input, resInput) ? res : null;
          if (!r) {
            try { r = await transferAsync(input); } catch (e) { if (isAborted(e)) return false; throw e; }
            // beklerken secim ya da alici degistiyse kayit yok (pencere govdesi kilitli degil): ozet yeniden hesaplanir
            if ([...selected].join('|') !== codes.join('|') || recvKey !== recvAtClick) { recompute(); return false; }
            // beklerken harita degistiyse (uzak op, Geri al) son durumla dogrudan hesap; karar da son anda yeniden
            if (!sameTransferInput(transferInput(codes, recvKey), input)) {
              const c = computeFor(codes, recvKey);
              r = c.res;
              input = c.input;
            }
            const late = provinceTransferBlocked();
            if (late) { error.textContent = late; error.hidden = false; return false; }
          }
          res = r;
          resInput = input;
          if (!r.ok) { paintSummary(r, false); return false; }
          setPicking(false);
          await refreshShare(r); // sonuc son anda degistiyse (ikinci masa) pay da ona gore
          const done = await applyProvinceTransfer(codes, recvKey, r, recvKey === 'new' ? nameIn.value.trim() : '', share.value());
          if (!done) return false;
          return { codes, r, done };
        } },
      ],
      onOpen: (m) => {
        box = m.box;
        // v34: "Ver" iscide beklerken ozet yeniden hesaplanirsa (il ya da alici degisti) Ver kesilir; modal islem bitince
        // dugmeyi tiklama anindaki (acik) haline dondurur. Dugme ozetin durumuna gore yeniden boyanir: ozetsiz Ver olmaz.
        m.afterWork = paintPrimary;
        if (box.parentNode && box.parentNode.classList) box.parentNode.classList.add('zm-side-backdrop');
        primary = box.querySelector('.modal-foot .btn.primary');
        if (primary) markWrite(primary);
        paintPrimary();
        // acilista secili il gorunmuyorsa ona uc; arada harita oynatildiysa (kullanici kaydirdi) onun yerini bozma
        const openedAt = viewKey();
        if (preview) setTimeout(() => { if (preview && viewKey() === openedAt) showOnMap(preview); }, 60);
        setTimeout(() => { try { search.focus(); } catch { /* odak verilemedi */ } }, 30);
      },
    });
  } finally {
    setPicking(false);
    offLoaded();
    clearTimeout(calcTimer);
    calcSeq++;
    closeTransferWorker(); // suren hesap kesilir, isci kapanir (v34)
    recvSeq++;
    if (preview) { preview.remove(); preview = null; }
  }
  if (!result || !result.done) return false;
  announce(result);
  return true;
}

function announce({ codes, r, done }) {
  const to = ownerDisplayName(done.owner);
  const from = [...done.givers.map((g) => (g.kind === 'country' ? getCountryName(g.id) : g.name)), ...(!done.givers.length || (r.unheld && r.unheld.length) ? [ownerDisplayName('')] : [])].join(', ');
  const names = codes.map((c) => getCountryName(c));
  const vars = { names: names.slice(0, 5).join(', ') + (names.length > 5 ? ` +${names.length - 5}` : ''), from, to, a: fmtKm2(r.area), n: codes.length };
  const parts = [codes.length === 1
    ? t('İl aktarıldı: {names}, {from} → {to} (≈{a} km²).', 'Province transferred: {names}, {from} → {to} (≈{a} km²).', vars)
    : t('{n} il aktarıldı: {from} → {to} (≈{a} km²).', '{n} provinces transferred: {from} → {to} (≈{a} km²).', vars)];
  for (const g of done.givers) {
    if (!g.whole) continue;
    parts.push(g.kind === 'country'
      ? t('{name} haritadan kalktı.', '{name} was removed from the map.', { name: getCountryName(g.id) })
      : t('"{name}" bölgesi silindi.', 'The area "{name}" was deleted.', { name: g.name }));
  }
  const waiting = awaitsPublish(done.recvRef);
  if (waiting) parts.push(t('Değişiklik şu an yalnız Kriz Masasında görünür; panelden yayınlayın.', 'The change is visible only to the Crisis Staff for now; publish it from the panel.'));
  undoToast(parts.join(' '), 9000);
  store.select(codes.length === 1 ? { kind: 'country', id: codes[0] } : done.recvRef);
  scrollInspectorTop();
}

// "Sınırlar" menusunun son iki satiri: il secerek toprak verme ve yeni ulke kurma
registerBorderRows(() => {
  const why = provinceTransferBlocked();
  const s = store && store.selection;
  const from = s && (s.kind === 'country' ? (isProvinceCode(s.id) ? { province: s.id } : { country: s.id }) : isStateItem(store.rawItem(s.id)) ? { country: s.id } : {});
  return [
    { icon: 'transfer', label: t('İl aktar', 'Transfer provinces'), desc: why || t('İlleri seçip başka bir ülkeye ver', 'Pick provinces and give them to another country'), disabled: !!why, onClick: () => openProvinceTransfer(from || {}) },
    { icon: 'polygon', label: t('Yeni ülke kur', 'Set up a new country'), desc: why || t('Seçilen illerden nüfusu ve ekonomisiyle yeni bir ülke', 'A new country from chosen provinces, with their people and economy'), disabled: !!why, onClick: () => openProvinceTransfer({ ...(from || {}), fresh: true }) },
  ];
});
