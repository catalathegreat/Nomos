// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. Hukumet karti islemleri (docs/SPEC-v35.md 1.6, 3):
// gov:update, gov:reset, gov:settle, gov:fromHere, gov:ledger. Hepsi yalniz Kriz Masasi (delegeler emir veremez; kart ve kasa Kriz Masasinin).
// SPEC-v36 5: kasa kendiliginden islenir. Kart oyun tarihi varken dogarsa o gunden baslar; oyun tarihi ileri alininca (session:update)
// ayni islemde butun kartlar yeni tarihe kadar islenir (planSettleOnDate, commitSettleOnDate). Elle gov:settle yedek olarak kalir.
// Rakamlar komitenin kendi senaryosudur. Kural: ONCE her sey dogrulanir, SONRA yazilir (applyOp geri sarmaz); reddedilen istek
// oturumu bayt bayt ayni birakir. Kart nesnesi yerinde degistirilmez, yenisi konur; s.govs nesnesi ulke kayitlari gibi anahtarla
// yazilir ve son kart silinince alan kalkar (kartsiz komitenin dosyasi eskisiyle ayni).
import { normalizeGameDate } from '../shared/schema.js';
import {
  normalizeGov, govBytes, govsBytes, fitLedger, isGovKey, isStateKey, GOV_BYTES_MAX, GOVS_MAX, GOVS_TOTAL_BYTES, GOV_LIMITS,
  FIELD_SECTIONS, LIST_SECTIONS, TREND_KEYS, govField, trendValue, normalizeFieldValue, offMap, normalizeModel, normalizeLoan, LOAN_KEY_RE, POLICY_KEYS, POLICY_MAX, treasuryMove,
} from '../shared/gov.js';
import { ownerMonthly, settleAmount, daysBetween, SETTLE_DAYS_MAX } from '../shared/economy.js';
import { outOfLimits } from '../shared/gov-units.js';
import { conv, perUsd, cardCurrencyCode, loanRest, markAutoRows } from '../shared/fx.js';
import { modelAnchors, rebaseCard, syncAnchors, syncImport, closeModel, upOpen, PINNABLE, PIN_MAX, econView, keepLoad } from '../shared/econ-link.js';
import { realOpening } from '../shared/gov-real.js';
import { settleTogether, usesEconTime, plainTrack } from '../shared/econ-time.js';
import { landNeighbours } from '../shared/land-neighbours.js';
import { cutTrack } from '../shared/gov-track.js';
import { worldInputs, isAnchored } from '../shared/world-inputs.js';
import { linkCountryNames, partyCountryIndex } from '../shared/party-country.js';
import { armyIndex, armyOfParty } from '../shared/army.js';
import { headMoved, shockPull, upkeepIndex, heldLeft, HEADS, NO_UPKEEP } from '../shared/upkeep-cost.js';
import { redateShocks } from '../shared/shocks.js';
import { ageCrises, retargetCrises } from '../shared/crises.js';
import { linkGovViews, canSeeEntity } from '../shared/visibility.js';
import { PUBLIC_VIEWER } from '../shared/public-viewer.js';
import {
  fail, isObj, hasOwn, setTitle, cleanParties, existingProfileIds, existingGroupIds, sameJson, sameContent,
} from './ops-helpers.js';
import { countryNameOf } from './country-names.js';
import { normalizeTies } from '../shared/ties.js';
import { cleanLender, lenderCard, checkLenderRate, putLender, mirrorRelations } from './ops-gov-ties.js';
import { fxOf, knownCode, seedCodes, writeFx, addCustomCurrency } from './ops-fx.js';

// gov:update'te yazilabilen ust alanlar. Kasa hareketleri (ledger) ve islenmis gun (settledThrough) yalniz gov:settle ve
// gov:ledger ile degisir: kasa ile hareket listesi birbirini tutsun. SPEC-v37 1.1: visibility artik yazilmaz (eski istemcinin
// gorunurluk yamasi sessizce yok sayilir). SPEC-v37 3.4: egilim (prev) yalniz sunucuda yazilir, yamadan okunmaz.
// SPEC-v39 4.7, karar K-F: loans gov:update ile yalniz var olan kalemin faiz, vade, alacakli ve notunu degistirir; kalem burada
// silinemez, para ve tutar degismez (silme gov:loan remove ya da repay ile; para ve tutar gov:loan ile kasa ve defterle birlikte).
// Gecersiz faiz ya da vade sessizce dusmez, hata verir. model yamada yalniz { on: true } olarak gelir (kurulum, 7.1).
export const GOV_PATCH_KEYS = Object.freeze(['delegation', 'secret', 'currency', 'currencyNote', ...FIELD_SECTIONS, 'extra',
  ...LIST_SECTIONS.filter((k) => k !== 'ledger'), 'baseIncome', 'baseExpense', 'policy', 'loans', 'notes']);
// Yalniz Kriz Masasina ait alanlar: yalniz bunlar degisince kartin updatedAt'i korunur (delegenin kopyasi ayni kalir)
const ADMIN_ONLY = new Set(['visibility', 'delegation', 'secret', 'settledThrough', 'settleCarry']);
// Icerik sayilmayan alanlar: yalniz bunlari tasiyan kart bos kart sayilir (gov:update siler)
const BARE_KEYS = new Set(['id', 'updatedAt', 'settledThrough', 'settleCarry', 'track', 'land', 'est']);
const OBJ_KEYS = new Set(['visibility', 'delegation', ...FIELD_SECTIONS, 'extra', 'policy']);
const LIST_KEYS = new Set(['secret', ...LIST_SECTIONS, 'loans']);
const TEXT_KEYS = new Set(['currency', 'currencyNote', 'notes']);
const MONEY_MAX = GOV_LIMITS.money; // SPEC-v39 karar K-C: para |x| < 1e21

const NO_CARD = ['Ülke durumu bulunamadı', 'Country status not found'];

// SPEC-v39 9.1: delege ve gozlemci kopyasinda bagli ekonominin etkin degerleri ve delegasyonun Neden? dokumu (shared/visibility.js
// viewOfGov). Sunucu bag hesabini burada verir; istemci shared/visibility.js'i acilista yukler, econ-link'i yuklemez.
// SPEC-v41: haritadan gelen girdiler (isgal, ordu, baglar) de buradan verilir; taraf adi ile ulke adi eslesmesi icin ulke adlari.
linkGovViews(econView, worldInputs);
linkCountryNames(countryNameOf);

// Kartin sahibi: uc harfli ulke kodu (Natural Earth) ya da var olan devlet ogesi (polygon, kind: 'state'). Doner: iki dilli ad
export function govTarget(s, id) {
  if (typeof id !== 'string' || !isGovKey(id)) {
    fail('Ülke durumunun sahibi geçersiz: üç harfli ülke kodu ya da haritadaki yeni bir ülke olmalı',
      'The country status owner is invalid: it must be a three-letter country code or a new country on the map');
  }
  if (isStateKey(id)) {
    const it = (s.items || []).find((i) => i.id === id);
    if (!it || it.type !== 'polygon' || it.kind !== 'state') fail('Ülke bulunamadı', 'Country not found');
    return { tr: it.title || it.titleEn || 'Ülke', en: it.titleEn || it.title || 'Country' };
  }
  const ne = countryNameOf(id);
  if (!ne) fail(`Ülke bulunamadı: ${id}`, `Country not found: ${id}`);
  return govName(s, id);
}

// Kartin iki dilli adi (gunluk basligi): ulke degisikligindeki ad, yoksa Natural Earth adi; devlette ogenin basligi
export function govName(s, id) {
  if (isStateKey(id)) {
    const it = (s.items || []).find((i) => i.id === id);
    return { tr: (it && (it.title || it.titleEn)) || 'Ülke', en: (it && (it.titleEn || it.title)) || 'Country' };
  }
  const ov = isObj(s.countries) ? s.countries[id] : null;
  if (ov && (ov.name || ov.nameEn)) return { tr: ov.name || ov.nameEn, en: ov.nameEn || ov.name };
  const ne = countryNameOf(id);
  return { tr: (ne && (ne.nameTr || ne.name)) || id, en: (ne && (ne.name || ne.nameTr)) || id };
}

const govsOf = (s) => (isObj(s.govs) ? s.govs : {});

// Degismeyen bolumler, alt bolumler (capalar) ve liste satirlari eski kartla ayni nesne kalir: geri al kaydi yalniz farki tasir
// (server/undo.js pairBytes). Yoksa 200 ulkeli komitede bir aylik tarih adimi tavani asip geri alinamaz olurdu
function keepSame(old, v) {
  if (old === v || !old || !v || typeof old !== 'object' || typeof v !== 'object' || Array.isArray(old) !== Array.isArray(v)) return v;
  const out = Array.isArray(v) ? [] : {};
  const keys = Object.keys(v);
  let moved = keys.length !== Object.keys(old).length;
  for (const k of keys) {
    out[k] = keepSame(old[k], v[k]);
    if (out[k] !== old[k] || !hasOwn(old, k)) moved = true;
  }
  return moved ? out : old;
}

// Karti yazar ya da siler (null); son kart silinince alan kalkar
export function putGov(s, id, card) {
  if (card) {
    if (!isObj(s.govs)) s.govs = {};
    const old = hasOwn(s.govs, id) ? s.govs[id] : null;
    s.govs[id] = isObj(old) && old !== card ? keepSame(old, card) : card;
    return;
  }
  if (!isObj(s.govs)) return;
  delete s.govs[id];
  if (!Object.keys(s.govs).length) delete s.govs;
}

// Degisen ust alanlar (updatedAt sayilmaz)
function changedKeys(a, b) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  keys.delete('updatedAt');
  return [...keys].filter((k) => !sameJson((a || {})[k], (b || {})[k]));
}

// Damgali kart: YENI nesne (kart yerinde degistirilmez; govBytes olcusu nesne basina onbellekte, duzeltme A-6). Anahtar sirasi
// normalizeGov'unkiyle ayni (id, updatedAt, ...): ilk ac-kaydet karti yeniden siralamaz (duzeltme K5). updatedAt yoksa yazilmaz.
function withStamp(card, updatedAt) {
  const { id, updatedAt: _u, ...rest } = card; // eslint-disable-line no-unused-vars
  return Number.isFinite(updatedAt) ? { id, updatedAt, ...rest } : { id, ...rest };
}

// Yeni kartin damgasi: yalniz Kriz Masasina ait alanlar degistiyse eskisi kalir. Doner: { card (yeni nesne), keys }
function stamp(old, card, now) {
  const keys = changedKeys(old, card);
  const keep = old && keys.every((k) => ADMIN_ONLY.has(k));
  return { card: withStamp(card, keep ? old.updatedAt : now), keys };
}

export const stampGov = (old, card, now) => stamp(old, card, now).card;

// Kart ve komite tavanlari (SPEC-v35 1.1): yalniz buyuten islem reddedilir, kucultme her zaman gecer
export function checkCaps(s, old, card) {
  const govs = govsOf(s);
  if (!old && Object.keys(govs).length >= GOVS_MAX) {
    fail(`Bu komitede en fazla ${GOVS_MAX} ülke durumu olabilir`, `This committee can have at most ${GOVS_MAX} country statuses`);
  }
  const was = old ? govBytes(old) : 0;
  const now = govBytes(card);
  if (now <= was) return;
  if (now > GOV_BYTES_MAX) {
    fail(`Bir ülke durumu en fazla ${GOV_BYTES_MAX / 1024} KB olabilir; uzun listeleri kısaltın`,
      `A country status can be at most ${GOV_BYTES_MAX / 1024} KB; shorten long lists`);
  }
  if (govsBytes(govs) - was + now > GOVS_TOTAL_BYTES) {
    fail(`Bu komitenin ülke durumları toplam en fazla ${GOVS_TOTAL_BYTES / 1024 / 1024} MB olabilir`,
      `The country statuses of this committee can be at most ${GOVS_TOTAL_BYTES / 1024 / 1024} MB in total`);
  }
}

// Yama degerlerinin bicimi (icerik normalizeGov'da kirpilir; yanlis tur sessizce yutulmaz)
function checkPatch(patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) continue;
    const bad = (OBJ_KEYS.has(k) && !isObj(v)) || (LIST_KEYS.has(k) && !Array.isArray(v)) || (TEXT_KEYS.has(k) && typeof v !== 'string')
      || ((k === 'baseIncome' || k === 'baseExpense') && !(typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < MONEY_MAX));
    if (bad) fail(`Ülke durumu alanı geçersiz: ${k}`, `Invalid country status field: ${k}`);
  }
}

// SPEC-v40 E-18: degisen sayi alaninin yeni degeri alan sinirlarinin disindaysa islem reddedilir (Excel ve eski istemci dahil; sinir
// disindaki eski deger oldugu gibi kalir). Tesis ya da bag payi olan alanda yazilan taban ekrandaki degerden farklidir: taban sinir
// disinda ama gorunen deger sinirdaysa gecer.
export function checkLimits(s, id, old, card, fx) {
  let shown = null;
  for (const sec of FIELD_SECTIONS) {
    if (!isObj(card[sec])) continue;
    for (const [key, v] of Object.entries(card[sec])) {
      if (typeof v !== 'number' || (old && isObj(old[sec]) && old[sec][key] === v)) continue;
      const lim = outOfLimits(sec, key, v, card, card.model ? 0.1 : 0);
      if (!lim) continue;
      if (!shown) shown = econView({ ...card, id }, { fx, gameDate: s.settings && s.settings.gameDate, state: s }).card;
      const e = shown[sec] ? shown[sec][key] : v;
      // issiz ve calisan sayisinin ekrandaki degeri is gucunde kirpilir: ust siniri taban belirler
      const jobs = lim.max !== null && v > lim.max && (key === 'unemployed' || key === 'employed');
      if (!jobs && e !== v && !outOfLimits(sec, key, e, shown)) continue;
      const f = govField(sec, key);
      const n = (x, loc) => new Intl.NumberFormat(loc, { maximumFractionDigits: 2 }).format(x);
      const span = (loc, lo, hi, both) => (lim.min === null ? hi.replace('{b}', n(lim.max, loc)) : lim.max === null ? lo.replace('{a}', n(lim.min, loc))
        : both.replace('{a}', n(lim.min, loc)).replace('{b}', n(lim.max, loc)));
      fail(`${f.label}: ${span('tr-TR', 'en az {a} olmalı', 'en çok {b} olmalı', '{a} ile {b} arasında olmalı')}`,
        `${f.labelEn}: ${span('en-GB', 'must be at least {a}', 'must be at most {b}', 'must be between {a} and {b}')}`);
    }
  }
}

// Delegasyon olmayan giris ve gruplara isaret etmez
export function cleanDelegation(s, card) {
  if (!card || !card.delegation) return card;
  const parties = cleanParties(card.delegation, existingProfileIds(s), existingGroupIds(s));
  if (parties) card.delegation = parties; else delete card.delegation;
  return card;
}

// Kasaya tutar ekler (econ.budget metinse ya da yoksa 0'dan baslar) ve hareket satirini yazar. Doner: yeni kart.
// SPEC-v37 3.4: kasa egilimi aylik netten gelir; isleme ve elle hareket prev yazmaz, kasanin eski elle yazim egilimi de duser
// (artik son degisiklik degil).
export function addToTreasury(card, amount, row) {
  const out = treasuryMove(card, amount, row);
  if (!out) fail('Kasa tutarı sınırı aşıyor', 'The treasury amount exceeds the limit');
  return out;
}

// SPEC-v37 3.4: egilim. old -> card arasinda degisen her sayi ve derece alaninin eski degeri prev'e yazilir (yalniz son degisiklik).
// Ilk kez yazilan alanda (eski deger yok) ya da metne donen alanda prev yazilmaz, eskisi duser; silinen alanin prev'i duser.
// quiet (Excel'den toplu alma): prev yazilmaz, degisen alanlarin eski prev'i duser (artik son degisiklik degil). Doner: yeni kart
function withTrend(old, card, id, quiet) {
  const prev = { ...(isObj(card.prev) ? card.prev : {}) };
  let touched = false;
  for (const k of TREND_KEYS) {
    const [sec, key] = k.split('.');
    const a = old && isObj(old[sec]) ? old[sec][key] : undefined;
    const b = isObj(card[sec]) ? card[sec][key] : undefined;
    if (a === b) continue;
    const fd = govField(sec, key);
    if (!quiet && trendValue(fd, a) !== undefined && trendValue(fd, b) !== undefined) prev[k] = a;
    else if (hasOwn(prev, k)) delete prev[k];
    else continue;
    touched = true;
  }
  if (!touched) return card;
  const next = { ...card };
  delete next.prev;
  if (Object.keys(prev).length) next.prev = prev;
  return normalizeGov(next, id);
}

export function registerGovOps(H) {
  // { id, set: { 'econ.inflation': 21, 'loans.ab12.rate': 5, notes: '...' } } (SPEC-v40 BR-01): yalniz verilen alanlar yazilir, null
  // siler; otekiler sunucudaki guncel halinde kalir (iki masa ayni anda yazinca ikisi de kalir). Ayrintisi patchFromSet'te.
  // { id, patch, import?, imported? }: bolum duzeyinde birlesme. Verilen bolum yenisiyle degisir (alan nesneleri, extra ve listeler butun
  // olarak); null bolumu siler. Bos kalan kart silinir. Kart yoksa ilk yama dogurur. SPEC-v37 3.4: degisen sayi ve derece
  // alanlarinin eski degeri prev'e yazilir; import: true (Excel'den toplu alma) prev yazmaz;
  // bagli ekonomide gelen degerler sok degil yeni dengedir (imported: dosyadan alinan alanlar, syncAnchors).
  // SPEC-v39 7.1, 7.5 (Asama 3): customCurrency { code, name, nameEn?, symbol?, perUsd? } islem duzeyindedir, karta yazilmaz: yamada
  // secilen kurgusal parayi ayni islemde kur tablosuna ekler (fx:update custom.add ile ayni dogrulama); olustur ve sec tek geri al.
  H['gov:update'] = { admin: true, fn(s, P, op, r) {
    const name = govTarget(s, op.id);
    const id = op.id;
    if (!isObj(op.patch) && !isObj(op.set)) fail('Değişiklik bilgisi eksik', 'Change data is missing');
    const old = govsOf(s)[id] || null;
    // SPEC-v40 BR-01: alan duzeyi yazim (set) burada bolum yamasina cevrilir; sonrasi iki bicimde ayni yol
    op = { ...op, patch: isObj(op.set) ? patchFromSet(old, op.set, isObj(op.patch) ? op.patch : {}) : op.patch };
    const patch = {};
    for (const k of GOV_PATCH_KEYS) if (hasOwn(op.patch, k)) patch[k] = op.patch[k];
    // SPEC-v39 7.1: kurulum tek islemde bagli ekonomiyi de acar ({ model: { on: true } }); baska bicim reddedilir
    const modelOn = hasOwn(op.patch, 'model') && op.patch.model !== undefined;
    if (modelOn && !(isObj(op.patch.model) && op.patch.model.on === true && Object.keys(op.patch.model).length === 1)) {
      fail('Bağlı ekonomi yalnız açılabilir; kapatmak için ayrı düğmeyi kullanın', 'The linked economy can only be switched on here; use the separate button to switch it off');
    }
    if (!Object.keys(patch).length && modelOn) {
      if (!old) fail(...NO_CARD);
    } else if (!Object.keys(patch).length) {
      // SPEC-v37 1.1: eski istemcinin yalniz gorunurluk tasiyan yamasi hata vermez, hicbir sey yazmaz
      if (hasOwn(op.patch, 'visibility')) {
        r.target = id;
        setTitle(r, name.tr, name.en);
        r.readOnly = true;
        r.data = { gov: old };
        return;
      }
      fail('Ülke durumunda değiştirilebilir alan yok', 'The country status change contains no editable field');
    }
    checkPatch(patch);
    const today = normalizeGameDate(s.settings && s.settings.gameDate);
    const fx0 = fxOf(s);
    let fx = fx0;
    if (op.customCurrency !== undefined && op.customCurrency !== null) {
      const added = addCustomCurrency(fx0, op.customCurrency, today);
      if (patch.currency !== added.code) {
        fail('Oluşturulan kurgusal para aynı işlemde ülkenin parası olarak seçilmeli', 'The fictional currency must be chosen as the country currency in the same step');
      }
      fx = markAutoRows(added.fx, [added.code]); // SPEC-v40 5: parayi kart acti
    }
    // K-F: kalemler yamadan silinmez; var olan kalemlerin yalniz faiz, vade, alacakli ve notu degisir (kalem sirasi korunur)
    if (hasOwn(patch, 'loans')) {
      const merged = loansFromPatch(old, patch.loans);
      if (merged) patch.loans = merged; else delete patch.loans;
      if (!Object.keys(patch).length && !modelOn) { r.target = id; setTitle(r, name.tr, name.en); r.readOnly = true; r.data = { gov: old }; return; }
    }
    const next = { ...(old || {}) };
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete next[k]; else next[k] = v;
    }
    // SPEC-v37 1.1: kartin gorunurlugu artik okunmaz; eski kayittaki alan ilk yazimda duser (yukleme yolu dokunmaz)
    delete next.visibility;
    let card = cleanDelegation(s, normalizeGov(next, id));
    if (card) card = withTrend(old, card, id, op.import === true);
    if (card && card.real && old) card = dropFilled(old, card, id);
    if (card && card.est && old && isObj(old.econ) && card.econ.gdp !== old.econ.gdp) { const { est: _est, ...rest } = card; card = rest; } // eslint-disable-line no-unused-vars
    if (card) checkLimits(s, id, old, card, fx);
    // v36 1A incelemesi: yalniz islenmis gun (ve yuvarlama artigi) kalan kart bostur ve silinir. Tarihle dogan ya da tarihle
    // baslayan kartta islenmis gun hep vardir; yoksa "Bos kalan kart silinir" kurali yalniz tarihsiz komitede isliyordu ve
    // hayalet kart her tarih ilerletmede yeniden islenirdi. normalizeGov degismez (eski kayit dosyasi bayt bayt ayni yuklenir).
    if (card && Object.keys(card).every((k) => BARE_KEYS.has(k))) card = null;
    // SPEC-v36 5: oyun tarihi varken dogan kart o gunden islenmis baslar (ilk "Bugunden baslat" adimi kalkar). Bos kart dogmaz:
    // islenmis gun ancak kartin kendisi bos degilse eklenir.
    if (card && !old && today && !card.settledThrough) card = normalizeGov({ ...card, settledThrough: today }, id);
    // SPEC-v39 2.3.2, karar K-A: kartin parasi yeni bir koda degisince (eski serbest ad koda cevrilince de) kodun kuru yoksa gomulu
    // baslangic kuru ayni islemde yazilir (tek geri al adimi); kodu baska kartin kullanip kullanmadigina bakilmaz
    if (card && card.currency && card.currency !== (old && old.currency)) fx = seedMissing(fx, [card.currency]);
    if (card && modelOn && !card.model) fx = seedMissing(fx, cardCodes(card));
    // SPEC-v42: kart yerindeyken acilir: ada gore baglanan tarafin ordusu da tabana girer (yoksa kurulum ordu gideriyle dogardi)
    if (card && modelOn && !card.model) card = normalizeGov({ ...card, model: openModel({ ...s, govs: { ...govsOf(s), [id]: card } }, id, card, fx, today) }, id);
    // SPEC-v39 4.2: bagli ekonomi acikken ilk kez dolan alan ve listeye eklenen ya da silinen satir sok degildir: o deger denge sayilir
    else if (card && old && old.model && card.model && !sameContent(old, card)) {
      const ctx = { fx, gameDate: today, state: s };
      card = normalizeGov(op.import === true ? syncImport({ ...old, id }, { ...card, id }, ctx, importedFields(old, card, op.imported)) : syncAnchors({ ...old, id }, { ...card, id }, ctx), id);
    }
    r.target = id;
    setTitle(r, name.tr, name.en);
    if (!card) {
      if (!old) { r.readOnly = true; r.data = { gov: null }; return; }
      putGov(s, id, null);
      r.changed.govs.add(id);
      r.fields = Object.keys(patch).slice(0, 40);
      r.data = { gov: null };
      return;
    }
    if (old && sameContent(old, card)) {
      // kart ayni kaldi; yeni kurgusal para ise (ayni yazi eski serbest ad olarak duruyordu) kur tablosu yine yazilir
      if (fx !== fx0) { writeFx(s, fx); r.changed.session = true; r.fields = ['currency']; r.data = { gov: old, fx }; return; }
      r.readOnly = true;
      r.data = { gov: old };
      return;
    }
    const { card: stamped, keys } = stamp(old, card, Date.now());
    checkCaps(s, old, stamped); // damgali kart olculur (yazilacak olan)
    putGov(s, id, stamped);
    r.changed.govs.add(id);
    r.fields = keys.slice(0, 40);
    r.data = { gov: stamped };
    if (hasOwn(patch, 'relations')) mirrorRelations(s, r, id, old, stamped, { fx, gameDate: today }); // SPEC-v41 5.4: iki yonlu puan
    if (fx !== fx0) { writeFx(s, fx); r.changed.session = true; r.data.fx = fx; }
  } };

  // { id }: kart silinir. Kart yoksa (iki sekme ayni anda) hicbir sey degismez.
  H['gov:reset'] = { admin: true, fn(s, P, op, r) {
    if (typeof op.id !== 'string' || !isGovKey(op.id)) fail(...NO_CARD);
    const old = govsOf(s)[op.id] || null;
    r.target = op.id;
    const name = govName(s, op.id);
    setTitle(r, name.tr, name.en);
    r.data = {};
    if (!old) { r.readOnly = true; return; }
    putGov(s, op.id, null);
    r.changed.govs.add(op.id);
  } };

  // { ids?: [sahip], through: 'YYYY-MM-DD' } (SPEC-v35 1.6). through oturumun bugunku oyun tarihi olmali (iki sekme iki kez
  // islemesin). islenmis gun yoksa yalniz baslatilir (tutar yok); varsa [islenmis+1 .. through] gunlerinin tutari kasaya eklenir
  // ve hareket satiri yazilir. Tarih geride ise iade yok (kart atlanir). Bir kart 3660 gunu asarsa hicbir sey yazilmaz.
  H['gov:settle'] = { admin: true, fn(s, P, op, r) {
    const today = normalizeGameDate(s.settings && s.settings.gameDate);
    if (!today) fail('Oyun tarihi yok: önce oyun tarihini girin', 'There is no game date: set the game date first');
    const through = normalizeGameDate(op.through);
    if (!through) fail('İşlenecek tarih geçersiz', 'The date to process is invalid');
    if (through !== today) {
      fail('Oyun tarihi bu arada değişti; pencereyi yenileyip yeniden deneyin', 'The game date changed in the meantime; refresh and try again');
    }
    const govs = govsOf(s);
    let ids;
    if (op.ids === undefined || op.ids === null) {
      ids = Object.keys(govs);
    } else {
      if (!Array.isArray(op.ids) || op.ids.length > GOVS_MAX || !op.ids.every((x) => typeof x === 'string')) {
        fail('Ülke listesi geçersiz', 'The country list is invalid');
      }
      ids = [...new Set(op.ids)];
      // duzeltme A-2: yalniz kendi anahtari (__proto__, constructor gibi kalitilan ad kart sayilmaz)
      for (const id of ids) if (!isGovKey(id) || !hasOwn(govs, id) || !isObj(govs[id])) fail(...NO_CARD);
    }
    ids = ids.filter((id) => !offMap(s, id)); // SPEC-v40 B-01: haritada gizli ulke islenmez
    // once plan (dogrulama), sonra yazim
    const { out } = settlePlan(s, ids, through, { strict: true });
    const now = Date.now();
    if (!out.length) {
      r.readOnly = true;
      r.target = '';
      setTitle(r, 'Gelir ve giderler', 'Income and expenses');
      r.data = { through, settled: [], started: [] };
      return;
    }
    for (const { p, card } of out) {
      putGov(s, p.id, fitLedger(stamp(p.card, card, now).card)); // damgali kart olculur (A-6)
      r.changed.govs.add(p.id);
    }
    if (out.length === 1) {
      const n = govName(s, out[0].p.id);
      r.target = out[0].p.id;
      setTitle(r, n.tr, n.en);
    } else {
      r.target = '';
      setTitle(r, `${out.length} ülke`, `${out.length} countries`);
    }
    const loans = skippedLoansOf(out);
    r.data = {
      through,
      settled: out.filter(({ p }) => !p.start && !p.side).map(({ p }) => ({ id: p.id, amount: p.amount, days: p.days })),
      started: out.filter(({ p }) => p.start).map(({ p }) => p.id),
      ...(loans.length ? { skippedLoans: loans } : {}),
    };
  } };

  // { ids? } (SPEC-v40 BR-02): "Bugunku halleriyle buradan devam et". Islenmis gunu oyun tarihinin ilerisinde kalan ulkelerin gunu
  // bugune cekilir; kasa, defter ve oteki degerler degismez. Tarihle ayni anda: session:update { fromHere: true }.
  H['gov:fromHere'] = { admin: true, fn(s, P, op, r) {
    const today = normalizeGameDate(s.settings && s.settings.gameDate);
    if (!today) fail('Oyun tarihi yok: önce oyun tarihini girin', 'There is no game date: set the game date first');
    if (op.ids !== undefined && op.ids !== null && (!Array.isArray(op.ids) || op.ids.length > GOVS_MAX || !op.ids.every((x) => isGovKey(x)))) {
      fail('Ülke listesi geçersiz', 'The country list is invalid');
    }
    const ids = pullToDate(s, r, today, Array.isArray(op.ids) ? op.ids : null);
    const n = ids.length === 1 ? govName(s, ids[0]) : null;
    r.target = n ? ids[0] : '';
    setTitle(r, n ? n.tr : `${ids.length} ülke`, n ? n.en : `${ids.length} countries`);
    r.data = { through: today, fromHere: ids };
    if (!ids.length) r.readOnly = true;
  } };

  // { id, amount, note? }: kasaya elle ekle / cikar. Kasa degisir, hareket satiri (oyun tarihiyle, varsa) yazilir.
  H['gov:ledger'] = { admin: true, fn(s, P, op, r) {
    if (typeof op.id !== 'string' || !isGovKey(op.id)) fail(...NO_CARD);
    const old = govsOf(s)[op.id] || null;
    if (!old) fail(...NO_CARD);
    const amount = op.amount;
    if (!(typeof amount === 'number' && Number.isFinite(amount) && amount !== 0 && Math.abs(amount) < MONEY_MAX)) {
      fail('Tutar sıfırdan farklı bir sayı olmalı', 'The amount must be a non-zero number');
    }
    if (op.note !== undefined && op.note !== null && typeof op.note !== 'string') fail('Not metin olmalı', 'The note must be text');
    const note = typeof op.note === 'string' ? op.note.trim().slice(0, GOV_LIMITS.ledgerNote) : '';
    const date = normalizeGameDate(s.settings && s.settings.gameDate);
    const row = { ...(date ? { date } : {}), amount, ...(note ? { note } : {}) };
    const card = fitLedger(withStamp(normalizeGov(addToTreasury(old, amount, row), op.id), Date.now()));
    putGov(s, op.id, card);
    r.changed.govs.add(op.id);
    r.target = op.id;
    const name = govName(s, op.id);
    setTitle(r, name.tr, name.en);
    r.data = { gov: card };
  } };

  // SPEC-v41 5.4: loan.lender alacakli ulkedir (ad metni from yerine). take ve repay'de para onun kasasinda da ayni islemde, ayni kurla
  // oynar (iki kasanin toplami degismez); karti yoksa ya da haritada degilse yalniz borclununki. action 'lender' { k, lender | null, from? (kurum adi) }:
  // var olan kalemin alacaklisi (kasalara dokunmaz; faiz ve anapara bundan sonra ona gider).
  // SPEC-v39 4.7: borc kalemleri. { id, action: 'take' | 'record' | 'repay' | 'remove', loan?: { cur, amount, rate?, due?, from?,
  // note? }, k?, amount? }. take: kalem + kasaya kurla yerel karsilik + defter satiri (iki kur da gerekir). record: yalniz kalem
  // (senaryo kurulumu). repay: kismi ya da tam, o anki kurla kasadan; kasa yetmezse uyarir, engellemez. Karar K-F: remove ("Kaydi
  // sil: kasaya dokunmaz") yalniz kalemi siler; kasa ve defter degismez. { id, remove: k } bicimi de kabul edilir. Karar K-A: kartin ve
  // kalemin parasinin kuru yoksa baslangic kuru ayni islemde yazilir (Asama 3: v38'den kodu yazili gelen kart da). Tek islem, tek geri
  // al adimi. Kismi odemede kalan, paranin ondaligina yuvarlanir (shared/fx.js loanRest).
  H['gov:loan'] = { admin: true, fn(s, P, op, r) {
    if (typeof op.id !== 'string' || !isGovKey(op.id)) fail(...NO_CARD);
    const old = govsOf(s)[op.id] || null;
    if (!old) fail(...NO_CARD);
    const short = op.action === undefined && typeof op.remove === 'string';
    const action = short ? 'remove' : op.action;
    const key = short ? op.remove : op.k;
    if (!['take', 'record', 'repay', 'remove', 'lender'].includes(action)) fail('Borç işlemi geçersiz', 'Invalid debt operation');
    const fx0 = fxOf(s);
    let fx = fx0;
    const date = normalizeGameDate(s.settings && s.settings.gameDate);
    const loans = Array.isArray(old.loans) ? old.loans : [];
    let card;
    let side = null; // alacaklinin kasasi: { id, old, card }
    const lendTo = (who, loanKind, loan, amt, sign) => {
      const there = lenderCard(s, who);
      if (!there) return;
      fx = seedMissing(fx, [there.currency]);
      checkLenderRate(s, who, there, fx);
      const local = sign * localOf(fx, there, loan.cur, amt);
      const rate = localOf(fx, there, loan.cur, 1, false);
      side = { id: who, old: there, card: addToTreasury(there, local, ledgerRow(date, local, { k: loan.k, kind: loanKind, cur: loan.cur, amt, perUsd: rate })) };
    };
    if (action === 'take' || action === 'record') {
      const raw = op.loan;
      if (!isObj(raw)) fail('Borç bilgisi eksik', 'Debt data is missing');
      const lender = cleanLender(s, op.id, raw.lender);
      if (!knownCode(fx, raw.cur)) fail('Borcun para birimi listede yok', 'The debt currency is not in the list');
      if (!(typeof raw.amount === 'number' && Number.isFinite(raw.amount) && raw.amount > 0 && raw.amount < GOV_LIMITS.money)) {
        fail('Borç tutarı sıfırdan büyük bir sayı olmalı', 'The debt amount must be a number greater than zero');
      }
      if (raw.rate !== undefined && raw.rate !== null
        && !(typeof raw.rate === 'number' && Number.isFinite(raw.rate) && raw.rate >= 0 && raw.rate <= GOV_LIMITS.loanRate)) {
        fail('Faiz yüzde 0 ile 100 arasında olmalı', 'The interest must be between 0 and 100 percent');
      }
      if (raw.due !== undefined && raw.due !== null && raw.due !== '' && !normalizeGameDate(raw.due)) fail('Vade tarihi geçersiz', 'The due date is invalid');
      for (const k of ['from', 'note']) {
        if (raw[k] !== undefined && raw[k] !== null && typeof raw[k] !== 'string') fail('Borç bilgisi geçersiz', 'Debt data is invalid');
      }
      if (loans.length >= GOV_LIMITS.loans) {
        fail(`Bir ülkede en çok ${GOV_LIMITS.loans} borç kalemi olabilir`, `A country can have at most ${GOV_LIMITS.loans} debt items`);
      }
      fx = seedMissing(fx, [old.currency, raw.cur]);
      const loan = normalizeLoan({ ...raw, k: newLoanKey(loans), lender: lender || undefined, ...(lender ? { from: undefined } : {}) });
      if (!loan) fail('Borç bilgisi geçersiz', 'Debt data is invalid');
      card = { ...old, loans: [...loans, loan] };
      if (action === 'take') {
        const local = localOf(fx, old, loan.cur, loan.amount);
        const rate = localOf(fx, old, loan.cur, 1, false);
        card = addToTreasury(card, local, ledgerRow(date, local, { k: loan.k, kind: 'take', cur: loan.cur, amt: loan.amount, perUsd: rate }));
        lendTo(lender, 'lend', loan, loan.amount, -1);
      }
      r.data = { k: loan.k };
    } else if (action === 'remove') {
      const loan = loans.find((l) => isObj(l) && l.k === key);
      if (typeof key !== 'string' || !LOAN_KEY_RE.test(key) || !loan) fail('Borç kalemi bulunamadı', 'Debt item not found');
      card = { ...old, loans: loans.filter((l) => l !== loan) };
      if (!card.loans.length) delete card.loans;
      r.data = { k: loan.k };
    } else if (action === 'lender') {
      const loan = loans.find((l) => isObj(l) && l.k === key);
      if (typeof key !== 'string' || !LOAN_KEY_RE.test(key) || !loan) fail('Borç kalemi bulunamadı', 'Debt item not found');
      const lender = cleanLender(s, op.id, op.lender);
      r.data = { k: loan.k };
      const { lender: _l, from: _f, ...rest } = loan; // eslint-disable-line no-unused-vars
      const from = typeof op.from === 'string' ? op.from.trim() : loan.from || '';
      card = { ...old, loans: loans.map((l) => (l !== loan ? l : lender ? { ...rest, lender } : { ...rest, ...(from ? { from } : {}) })) };
      if ((loan.lender || '') === lender && (lender || from === (loan.from || ''))) { r.target = op.id; setTitle(r, govName(s, op.id).tr, govName(s, op.id).en); r.readOnly = true; r.data.gov = old; return; }
    } else {
      const loan = loans.find((l) => isObj(l) && l.k === key);
      if (typeof key !== 'string' || !LOAN_KEY_RE.test(key) || !loan) fail('Borç kalemi bulunamadı', 'Debt item not found');
      const amt = op.amount === undefined || op.amount === null ? loan.amount : op.amount;
      if (!(typeof amt === 'number' && Number.isFinite(amt) && amt > 0)) fail('Ödenecek tutar sıfırdan büyük olmalı', 'The amount to repay must be greater than zero');
      if (amt > loan.amount * (1 + 1e-9)) fail('Ödenecek tutar kalan borçtan büyük', 'The amount to repay is greater than the remaining debt');
      fx = seedMissing(fx, [old.currency, loan.cur]);
      const local = localOf(fx, old, loan.cur, amt);
      const rate = localOf(fx, old, loan.cur, 1, false);
      const rest = loanRest(loan.amount, amt, loan.cur);
      const left = rest > 0 ? loans.map((l) => (l === loan ? { ...l, amount: rest } : l)) : loans.filter((l) => l !== loan);
      card = { ...old, loans: left };
      if (!left.length) delete card.loans;
      card = addToTreasury(card, -local, ledgerRow(date, -local, { k: loan.k, kind: 'repay', cur: loan.cur, amt: Math.min(amt, loan.amount), perUsd: rate }));
      lendTo(loan.lender, 'back', loan, Math.min(amt, loan.amount), 1);
      const budget = card.econ && card.econ.budget;
      r.data = { k: loan.k, ...(typeof budget === 'number' && budget < 0 ? { warn: 'treasury' } : {}) };
    }
    // SPEC-v47 B2: "Var olan borcu kaydet" bastan beri olan borctur: alisilmis borca girer, istikrari dusurmez; kaydi silinince oradan cikar
    if (action === 'record' || (action === 'remove' && !(Array.isArray(old.ledger) && old.ledger.some((x) => x.loan && x.loan.k === key && x.loan.kind === 'take')))) card = keepLoad(card, ...[old, card].map((c) => econView({ ...c, id: op.id }, { fx, gameDate: date, state: s })));
    const next = fitLedger(withStamp(normalizeGov(card, op.id), Date.now()));
    checkCaps(s, old, next);
    if (side) putLender(s, r, side.id, side.old, side.card); // sinirlari asarsa burada reddeder: henuz hicbir sey yazilmadi
    putGov(s, op.id, next);
    r.changed.govs.add(op.id);
    if (fx !== fx0) { writeFx(s, fx); r.changed.session = true; r.data.fx = fx; }
    r.target = op.id;
    const name = govName(s, op.id);
    setTitle(r, name.tr, name.en);
    r.fields = ['loans'];
    r.data.gov = next;
  } };

  // SPEC-v39 4.2, 4.7: bagli ekonomi. { id, action: 'on' | 'off' | 'rebase' | 'pin' | 'unpin', key? }. on: capalar o anki etkin
  // degerler, price 1. off: model silinir, tutarlar bugunun fiyatinda kalir (geri alinca aynen doner). rebase: "Yeni denge". pin/unpin: alana bag payi uygulanmaz.
  H['gov:model'] = { admin: true, fn(s, P, op, r) {
    if (typeof op.id !== 'string' || !isGovKey(op.id)) fail(...NO_CARD);
    const old = govsOf(s)[op.id] || null;
    if (!old) fail(...NO_CARD);
    const action = op.action;
    if (!['on', 'off', 'rebase', 'pin', 'unpin', 'army'].includes(action)) fail('Bağlı ekonomi işlemi geçersiz', 'Invalid linked economy operation');
    const today = normalizeGameDate(s.settings && s.settings.gameDate);
    const fx0 = fxOf(s);
    let fx = fx0;
    r.target = op.id;
    const name = govName(s, op.id);
    setTitle(r, name.tr, name.en);
    let card = null;
    if (action === 'on') {
      if (!old.model) {
        fx = seedMissing(fx, cardCodes(old)); // eksik kur ayni islemde: capalar ve dis faiz kurla hesaplansin
        card = { ...old, model: openModel(s, op.id, old, fx, today) };
      }
    } else if (action === 'off') {
      if (old.model) card = closeModel(old);
    } else {
      if (!old.model) fail('Bağlı ekonomi kapalı: önce açın', 'The linked economy is off: switch it on first');
      if (action === 'rebase') card = rebaseModel(s, op.id, old, fx, today);
      else if (action === 'army') { // SPEC-v46 1: "Tamamını gidere yaz": acilista butcede sayilan ordu da gider yazar
        if (upOpen(old.model)) { const { mil: _m, ...anc } = old.model.anc; card = { ...old, model: { ...old.model, anc: { ...anc, army: 0 } } }; } // eslint-disable-line no-unused-vars
      } else {
        if (typeof op.key !== 'string' || !PINNABLE.includes(op.key)) fail('Bu alan sabitlenemez', 'This field cannot be pinned');
        const pin = Array.isArray(old.model.pin) ? old.model.pin : [];
        if (action === 'pin' && !pin.includes(op.key)) {
          if (pin.length >= PIN_MAX) fail(`En çok ${PIN_MAX} alan sabitlenebilir`, `At most ${PIN_MAX} fields can be pinned`);
          card = { ...old, model: { ...old.model, pin: [...pin, op.key] } };
        }
        if (action === 'unpin' && pin.includes(op.key)) card = { ...old, model: { ...old.model, pin: pin.filter((k) => k !== op.key) } };
      }
    }
    if (!card) { r.readOnly = true; r.data = { gov: old }; return; }
    const norm = normalizeGov(card, op.id);
    if (!norm || sameContent(old, norm)) { r.readOnly = true; r.data = { gov: old }; return; }
    const next = stamp(old, norm, Date.now()).card;
    checkCaps(s, old, next);
    putGov(s, op.id, next);
    r.changed.govs.add(op.id);
    r.fields = ['model'];
    r.data = { gov: next };
    if (fx !== fx0) { writeFx(s, fx); r.changed.session = true; r.data.fx = fx; }
  } };
}

// SPEC-v43 4.1: elle ya da dosyadan degisen alan artik "oyun degeri" degildir. Resmi kaynagi baslangic degeri olarak kalir
function dropFilled(old, card, id) {
  const at = (c, k) => { const [a, b] = k.split('.'); return b ? (isObj(c[a]) ? c[a][b] : undefined) : c[a]; };
  const fill = (card.real.fill || []).filter((k) => JSON.stringify(at(old, k)) === JSON.stringify(at(card, k)));
  return fill.length === (card.real.fill || []).length ? card : normalizeGov({ ...card, real: { ...card.real, fill } }, id);
}

// Excel'den gelen alanlar: istemcinin bildirdikleri (dosyadaki deger karttaki ham degerle ayni olsa da) ve degisenler
function importedFields(old, card, listed) {
  const out = new Set(Array.isArray(listed) ? listed.filter((k) => typeof k === 'string').slice(0, 200) : []);
  for (const sec of FIELD_SECTIONS) {
    for (const [k, v] of Object.entries(isObj(card[sec]) ? card[sec] : {})) if (!isObj(old[sec]) || old[sec][k] !== v) out.add(`${sec}.${k}`);
  }
  return [...out];
}

// ---------------------------------------------------------------- SPEC-v40 BR-01: alan duzeyi yazim

// set -> bolum yamasi. Anahtarlar: 'bolum.alan' (econ, welfare, health, people), 'extra.bolum' (satir listesi), 'loans.kalem.alan'
// (faiz, vade, alacakli, not; para ve tutar degismez) ve duz ust alanlar (para birimi, notlar, taban gelir ve gider). Deger null ya da
// '' ise alan silinir. Degismeyen alanlar kartin O ANKI halinden gelir. Bilinmeyen anahtar ya da turu tutmayan deger hata verir:
// yanlis deger alani sessizce silmez. patch de geldiyse set onun ustune yazilir. Doner: yeni yama
const SET_TOP = new Set([...TEXT_KEYS, 'baseIncome', 'baseExpense']);
const LOAN_SET = new Set(['rate', 'due', 'from', 'note']);
function patchFromSet(old, set, patch) {
  const out = { ...patch };
  const bad = (k) => fail(`Ülke durumu alanı geçersiz: ${String(k).slice(0, 40)}`, `Invalid country status field: ${String(k).slice(0, 40)}`);
  const partOf = (k) => (hasOwn(out, k) ? out[k] : old && old[k]);
  for (const [path, raw] of Object.entries(set)) {
    const v = raw === '' || raw === undefined ? null : raw;
    if (SET_TOP.has(path)) { out[path] = v; continue; }
    const [a, b, c, more] = path.split('.');
    if (more !== undefined) bad(path);
    if (a === 'loans') {
      if (!LOAN_SET.has(c)) bad(path);
      const list = Array.isArray(partOf('loans')) ? partOf('loans') : [];
      if (!list.some((l) => isObj(l) && l.k === b)) fail('Borç kalemi bulunamadı', 'Debt item not found');
      out.loans = list.map((l) => {
        if (l.k !== b) return l;
        const next = { ...l };
        if (v === null) delete next[c]; else next[c] = v;
        return next;
      });
      continue;
    }
    if (b === undefined || c !== undefined) bad(path);
    if (a === 'policy') { // SPEC-v41 5.1: vergi ve harcama basamagi
      if (!POLICY_KEYS.includes(b) || (v !== null && !(Number.isInteger(v) && Math.abs(v) <= POLICY_MAX))) bad(path);
    } else if (a === 'extra') {
      if (!FIELD_SECTIONS.includes(b) || (v !== null && !Array.isArray(v))) bad(path);
    } else {
      const fd = FIELD_SECTIONS.includes(a) ? govField(a, b) : null;
      if (!fd || (v !== null && ((typeof v !== 'number' && typeof v !== 'string') || normalizeFieldValue(fd.type, v) === undefined))) bad(path);
    }
    const section = { ...(isObj(partOf(a)) ? partOf(a) : {}) };
    if (v === null) delete section[b]; else section[b] = v;
    out[a] = Object.keys(section).length ? section : null;
  }
  return out;
}

// ---------------------------------------------------------------- SPEC-v39 yardimcilari

// gov:update'teki loans yamasi (karar K-F). Yalniz var olan kalemler (kimlikle) ve hepsi: kalem burada silinmez, yenisi eklenmez,
// para ve tutar degismez. Faiz 0-100, vade gecerli oyun tarihi; gecersizse hata (sessizce dusmez). Doner: yeni kalem listesi
// (kartin sirasiyla) ya da null (kartta kalem yok ve yama null).
function loansFromPatch(old, list) {
  const was = old && Array.isArray(old.loans) ? old.loans.filter(isObj) : [];
  const noDelete = () => fail('Borç kalemi burada silinemez: kaydı silmek ya da borcu ödemek için borç panosunu kullanın',
    'A debt item cannot be deleted here: use the debt board to delete the record or to repay the debt');
  if (list === null) {
    if (was.length) noDelete();
    return null;
  }
  const byK = new Map();
  for (const l of list) {
    if (!isObj(l)) fail('Borç kalemi geçersiz', 'Invalid debt item');
    const o = typeof l.k === 'string' ? was.find((x) => x.k === l.k) : null;
    if (!o) fail('Yeni borç kalemi yalnız "Borç al" ya da "Var olan borcu kaydet" ile eklenir', 'A new debt item is added only with "Take a loan" or "Record an existing debt"');
    if (byK.has(l.k)) fail('Aynı borç kalemi iki kez geçiyor', 'The same debt item appears twice');
    if (l.cur !== o.cur || l.amount !== o.amount) {
      fail('Borcun parası ve tutarı yalnız borç alma ve ödeme ile değişir', 'The currency and amount of a debt change only by borrowing and repaying');
    }
    if (l.rate !== undefined && l.rate !== null
      && !(typeof l.rate === 'number' && Number.isFinite(l.rate) && l.rate >= 0 && l.rate <= GOV_LIMITS.loanRate)) {
      fail('Faiz yüzde 0 ile 100 arasında olmalı', 'The interest must be between 0 and 100 percent');
    }
    if (l.due !== undefined && l.due !== null && l.due !== '' && !normalizeGameDate(l.due)) fail('Vade tarihi geçersiz', 'The due date is invalid');
    for (const k of ['from', 'note']) {
      if (l[k] !== undefined && l[k] !== null && typeof l[k] !== 'string') fail('Borç bilgisi geçersiz', 'Debt data is invalid');
    }
    byK.set(l.k, l);
  }
  if (was.some((o) => !byK.has(o.k))) noDelete();
  if (!was.length) return null;
  // SPEC-v41 5.4: alacakli ulke (lender) da burada degismez: parasi iki kasada birden oynar, yalniz gov:loan yazar
  return was.map((o) => {
    // alacaklisi ulke olan kalemde alacakli metni (from) yazilmaz: ekranda baska bir ad durup faiz ulkeye gitmesin
    const { lender: _l, from, ...l } = byK.get(o.k); // eslint-disable-line no-unused-vars
    return { ...l, ...(from && !o.lender ? { from } : {}), k: o.k, cur: o.cur, amount: o.amount, ...(o.lender ? { lender: o.lender } : {}) };
  });
}

// Karar K-A: kuru olmayan bilinen kodlar icin gomulu baslangic kuru (seed; yoksa hicbir sey yazilmaz). Doner: tablo.
export function seedMissing(fx, codes) {
  const fresh = codes.filter((c) => typeof c === 'string' && knownCode(fx, c));
  return fresh.length ? seedCodes(fx, fresh).fx : fx;
}

// Kartin kullandigi para kodlari: kartin parasi ve borc kalemlerinin parasi
function cardCodes(card) {
  return [card.currency, ...(Array.isArray(card.loans) ? card.loans.map((l) => l && l.cur) : [])];
}

// Kalem kimligi: 4 karakter [a-z0-9], kartta benzersiz
export function newLoanKey(loans) {
  const taken = new Set(loans.map((l) => l && l.k));
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 1000; i++) {
    let k = '';
    for (let j = 0; j < 4; j++) k += abc[Math.floor(Math.random() * abc.length)];
    if (!taken.has(k)) return k;
  }
  fail('Borç kalemi kimliği üretilemedi', 'Could not create a debt item key');
  return '';
}

// a birim kalem parasi -> kartin parasi (kurla). round: kasa tutari kurus duzeyinde (2 basamak) yuvarlanir. Kur yoksa hata.
function localOf(fx, card, cur, a, round = true) {
  const code = cardCurrencyCode(card, fx);
  if (!code) fail('Önce ülkenin para birimini listeden seçin', 'First choose the country currency from the list');
  for (const c of [code, cur]) if (perUsd(fx, c) === null) fail(`${c} için kur yok: önce kuru belirleyin`, `There is no rate for ${c}: set the rate first`);
  const v = conv(a, cur, code, fx);
  if (v === null || !Number.isFinite(v) || Math.abs(v) >= GOV_LIMITS.money) fail('Tutar sınırı aşıyor', 'The amount exceeds the limit');
  if (!round) return Number(v.toPrecision(12));
  const out = Math.round(v * 100) / 100;
  if (!out) fail('Tutar çok küçük', 'The amount is too small');
  return out;
}

function ledgerRow(date, amount, loan) {
  return { ...(date ? { date } : {}), amount, loan };
}

// Acilis (4.2): capalar o anki etkin degerler (shared/econ-link.js modelAnchors; bantlar ve esikler tek yerde), price 1, since oyun
// tarihi. Tesis etkileri ve tesis netleri oturumun ikonlarindan okunur.
function openModel(s, id, card, fx, today) {
  return normalizeModel(modelAnchors({ ...card, id }, { fx, gameDate: today, state: s }, realOpening(card)));
}

// "Yeni denge" (4.2): ekrandaki bag paylari ve kaymalar tabana yazilir, taban gelir ve gider ekrandaki tutara gelir, capalar guncellenir
// (shared/econ-link.js rebaseCard). Doner: yeni kart (normalize edilmemis).
function rebaseModel(s, id, card, fx, today) {
  const next = rebaseCard(card, { fx, gameDate: today, state: s });
  if (['baseIncome', 'baseExpense'].some((k) => typeof next[k] === 'number' && !(next[k] < GOV_LIMITS.money))) fail('Tutar sınırı aşıyor', 'The amount exceeds the limit');
  return next;
}

// Islemenin plani (yazmaz). strict (gov:settle): 3660 gunu asan ya da kasa sinirini asan kart butun islemi reddeder. strict degilse
// (SPEC-v36 5, tarihle birlikte isleme) o kart atlanir ve skipped'e yazilir: tarih degisikligi kasa yuzunden reddedilmez, kasa da
// yazim hatasi gibi uzak bir tarihle sisirilmez.
// SPEC-v39 4.6: bagli ekonomisi acik ya da borc kalemi olan kart shared/econ-time.js settleCard'dan gecer (kasa, kalem faizi ve
// vadesi, GSYIH, fiyat endeksi, nufus, dereceler ayni islemde); oteki kartlar bugunku yoldan (kabul 8: ayni tutar, satir, artik).
// Etki dizini ve tesis netleri islem basina bir kez kurulur (600 kartta kart basina tarama yok).
// SPEC-v40 E-08: tarih yolunda (strict degil) bagli kartlar ay ay birlikte islenir ve kur ay baslarinda enflasyon farkiyla kayar; elle
// gov:settle geride kalan karti bugunku kurla isler, kuru oynatmaz (tarih ilerlerken kur zaten kaydi).
// SPEC-v41: haritanin girdileri (tesis, isgal, ordu, bag, alacak) islem basina bir kez (shared/world-inputs.js). Baska ulkeye borc vermis
// ulke de zaman yolundan gecer; listede olmayan alacakli ve komsu ulkeye gecen para ve kisi joint.side'dan yazilir (p.side).
// Doner: { out: [{ p, card }], skipped: [id], fx? (kayan tablo), codes?, ties?, moves? }; p.skippedLoans: kuru eksik oldugu icin
// islenmeyen kalemlerin k'leri
function settlePlan(s, ids, through, { strict }) {
  const govs = govsOf(s);
  const out = [];
  const skipped = [];
  const started = ids.filter((id) => isObj(govs[id]) && govs[id].settledThrough);
  const cardOf = (id) => (hasOwn(govs, id) && isObj(govs[id]) && !offMap(s, id) ? govs[id] : null);
  let world = null;
  const worldOf = (id) => {
    if (!world) world = worldInputs(s, { watch: started.filter((x) => isObj(govs[x].model)) });
    return world.of(id);
  };
  const lendsTo = Object.values(govs).some((c) => isObj(c) && Array.isArray(c.loans) && c.loans.some((l) => isObj(l) && l.lender));
  let fx = null;
  // SPEC-v44 3.1: herkese acik olmayan devletin o aylari gidiste de kapali yazilir
  const hiddenOf = (id) => {
    const it = isStateKey(id) ? s.items.find((x) => x.id === id) : null;
    return !!it && !canSeeEntity(PUBLIC_VIEWER, it, s.layers.find((l) => l.id === it.layerId));
  };
  const inTime = (id) => usesEconTime(govs[id]) || (lendsTo && worldOf(id).lends.length > 0);
  const tooLong = (id) => {
    const n = govName(s, id);
    fail(`${n.tr}: en fazla ${SETTLE_DAYS_MAX} gün birlikte işlenebilir; oyun tarihini denetleyin`,
      `${n.en}: at most ${SETTLE_DAYS_MAX} days can be processed at once; check the game date`);
  };
  const list = started.filter(inTime);
  // birlikte islenen kartlarin sonucu: { results, fx, codes, ties, side, moves }
  const joint = list.length ? settleTogether(list.map((id) => ({ id, card: govs[id], world: worldOf(id), hidden: hiddenOf(id) })), {
    to: through, fx: fxOf(s), ties: (s.settings && s.settings.ties) || null, impact: worldOf(list[0]).impact, cardOf, still: strict, near: landNeighbours(s), held: world.held,
  }) : null;
  for (const id of ids) {
    const card = govs[id];
    if (!isObj(card)) continue;
    let p;
    if (!card.settledThrough) p = { id, card, start: true };
    else {
      const days = daysBetween(card.settledThrough, through);
      if (!(days > 0)) continue;
      if (days > SETTLE_DAYS_MAX) {
        if (!strict) { skipped.push(id); continue; }
        tooLong(id);
      }
      if (inTime(id)) {
        const res = joint.results.get(id);
        if (!res) continue;
        if (res.skip) {
          if (!strict) { skipped.push(id); continue; }
          if (res.skip === 'days') tooLong(id);
          fail('Kasa tutarı sınırı aşıyor', 'The treasury amount exceeds the limit');
        }
        const done = normalizeGov(res.card, id);
        if (!done) fail(...NO_CARD);
        p = { id, card, days, amount: res.amount, carry: res.carry, ...(res.skippedLoans.length ? { skippedLoans: res.skippedLoans } : {}) };
        out.push({ p, card: done });
        continue;
      }
      // duzeltme A-1: yuvarlama artigi kartta tasinir (gun gun isleme tek islemle ayni toplami verir)
      const monthly = ownerMonthly(s, id);
      const { amount, carry } = settleAmount(monthly, card.settledThrough, through, card.settleCarry);
      p = { id, card, days, amount, carry, track: plainTrack(card, through, monthly, card.settleCarry, { fx: fx || (fx = fxOf(s)), gameDate: card.settledThrough, world: worldOf(id), hidden: hiddenOf(id) }) };
    }
    let next = p.start ? startCard(p.card, through) : { ...p.card, settledThrough: through };
    delete next.settleCarry;
    if (p.track) next.track = p.track;
    if (!p.start && p.carry) next.settleCarry = p.carry;
    if (!p.start && p.amount) {
      try {
        next = addToTreasury(next, p.amount, { date: through, amount: p.amount, days: p.days });
      } catch (e) {
        if (strict) throw e;
        skipped.push(id);
        continue;
      }
    }
    const done = normalizeGov(next, p.id);
    if (!done) fail(...NO_CARD); // islenmis gun yazildigi icin olmaz; yine de yazim dongusune bos kart girmez
    out.push({ p, card: done });
  }
  if (!joint) return { out, skipped };
  for (const [id, got] of joint.side) {
    const at = out.find((x) => x.p.id === id);
    const was = at ? at.card : cardOf(id);
    let next = null;
    try { next = was ? normalizeGov(sideCard(was, got, fxOf(s), through), id) : null; } catch { if (!skipped.includes(id)) skipped.push(id); } // kasa siniri
    if (!next) continue;
    if (at) at.card = next; else out.push({ p: { id, card: was, side: true }, card: next });
  }
  return {
    out, skipped,
    ...(joint.codes.length ? { fx: joint.fx, codes: joint.codes } : {}),
    ...(joint.ties !== ((s.settings && s.settings.ties) || null) ? { ties: joint.ties } : {}),
    ...(joint.moves.length ? { moves: joint.moves } : {}),
    ...(joint.tolls.length ? { tolls: joint.tolls } : {}),
  };
}

// SPEC-v41 5.4: zaman yolundan gecmeyen ulkeye (gelir ve gideri islenmemis alacakli, bagsiz komsu) gelen para ve kisi
function sideCard(card, got, fx, date) {
  let next = card;
  if (got.people && isObj(card.econ) && typeof card.econ.population === 'number') {
    next = { ...next, econ: { ...next.econ, population: next.econ.population + got.people } };
    if (isObj(card.prev)) { const { 'econ.population': _p, ...prev } = card.prev; if (Object.keys(prev).length) next.prev = prev; else delete next.prev; } // eslint-disable-line no-unused-vars
  }
  const C = cardCurrencyCode(card, fx);
  let interest = 0;
  for (const row of got.rows) {
    const k = C ? conv(1, row.cur, C, row.fx) : null;
    if (k === null) continue;
    interest += row.interest * k;
    const back = Math.round(row.back * k);
    if (back) next = addToTreasury(next, back, ledgerRow(row.date, back, { k: row.k, kind: 'in', cur: row.cur, amt: row.back, perUsd: Number(k.toPrecision(12)) }));
  }
  const lend = Math.round(interest);
  return lend ? addToTreasury(next, lend, { date, amount: lend, src: { lend } }) : next;
}

// Ekonomisi verilen gunden baslayan (ilk kez islenen) ya da surdurulen (gunu cekilen) kart. Bagli ekonominin gunu (model.since) de o
// gundur: kur kaymasina (SPEC-v40 E-08, shared/econ-time.js pull) yalniz o gunden sonraki gunlerle katilir. Eski gunde kalsaydi,
// sablondan ya da tarihi geriye alinan komiteden gelen kart tarih o gune varana kadar kuru hic kaydirmazdi.
// SPEC-v41 2: tarihsiz ya da ileride kalan sarsinti da o gunden soner. SPEC-v44 3.1: gidisin o gunden sonrasi duser.
export function startCard(card0, date) {
  const card = { ...redateShocks(card0, date) };
  const track = cutTrack(card.track, date);
  if (track) card.track = track; else delete card.track; // yerinde: anahtar sirasi normalizeGov ile ayni kalir
  if (!isObj(card.model)) return { ...card, settledThrough: date };
  const { v, since: _s, ...rest } = card.model; // eslint-disable-line no-unused-vars
  return { ...card, settledThrough: date, model: { v, since: date, ...rest } };
}

// Kuru eksik kalemler (SPEC-v39 4.6 adim 3): [{ id, k: [kalem] }] ya da bos
const skippedLoansOf = (out) => out.filter(({ p }) => p.skippedLoans).map(({ p }) => ({ id: p.id, k: p.skippedLoans }));

// SPEC-v36 5: oyun tarihi ileri alininca (session:update) butun kartlar yeni tarihe kadar islenir; baslamamis kart onceki tarihten, o da yoksa o gunden baslar.
// Tarih geri gider ya da silinirse kasaya dokunulmaz. Ayni islemin parcasidir: geri al tarihi ve kasalari birlikte geri alir
// (server/undo.js butun durumu karsilastirir). plan(s, from, to) once cagrilir (yazmaz), commit(s, r, plan) tarih yazildiktan sonra.
// Doner (plan): null ya da { through, out, skipped, fx?, codes? }
export function planSettleOnDate(s, from, to) {
  const through = normalizeGameDate(to);
  if (!through || !isObj(s.govs)) return null;
  const was = normalizeGameDate(from);
  if (was && !(daysBetween(was, through) > 0)) return null;
  const ids = Object.keys(s.govs).filter((id) => !offMap(s, id)); // SPEC-v40 B-01: haritada gizli ulke islenmez
  // SPEC-v49: islenmis gunu olmayan ama oyun tarihi varken orada duran kart (tarihli sablondan acilmis komite) o tarihten islenir, ilk ay atlanmaz
  const late = was && daysBetween(was, through) <= SETTLE_DAYS_MAX ? ids.filter((id) => isObj(s.govs[id]) && !s.govs[id].settledThrough) : [];
  const at = late.length ? { ...s, govs: { ...s.govs, ...Object.fromEntries(late.map((id) => [id, startCard(s.govs[id], was)])) } } : s;
  const plan = settlePlan(at, ids, through, { strict: false });
  return plan.out.length || plan.skipped.length ? { through, ...plan } : null;
}
export function commitSettleOnDate(s, r, plan) {
  if (!plan) return null;
  const now = Date.now();
  for (const { p, card } of plan.out) {
    putGov(s, p.id, fitLedger(stamp(p.card, card, now).card));
    r.changed.govs.add(p.id);
  }
  if (plan.fx) writeFx(s, plan.fx); // ay baslarinda kayan kurlar ayni islemde (tek geri al adimi)
  if (plan.ties) s.settings = { ...s.settings, ties: normalizeTies(plan.ties) }; // SPEC-v41 5.4: baglarin buyukluk paylari; alan sirasi sabit
  const loans = skippedLoansOf(plan.out);
  return {
    through: plan.through,
    settled: plan.out.filter(({ p }) => !p.start && !p.side).map(({ p }) => ({ id: p.id, amount: p.amount, days: p.days })),
    started: plan.out.filter(({ p }) => p.start).map(({ p }) => p.id),
    ...(plan.skipped.length ? { skipped: plan.skipped } : {}),
    ...(loans.length ? { skippedLoans: loans } : {}),
    ...(plan.codes ? { fx: plan.codes } : {}),
    ...(plan.moves ? { moves: plan.moves } : {}),
    ...(plan.tolls ? { tolls: plan.tolls } : {}), // kitlik ve salgin olumleri (SPEC-v46 O16)
  };
}

// SPEC-v41 3.1: tarafin ulkesi degisince (elle secim, delegasyon, ad, silinen taraf) o tarafin haritadaki ordusu yeni ulkede denge sayilir
// ve eskisinin tabanindan cikar: baglamak tek basina gider dogurmaz. applyOp her degisen islemden sonra cagirir (geri al ve kayit donusu
// haric: capalar kartla birlikte gelir). SPEC-v46 0: yeni kurallari acik kartta (anc.up) capa kaymaz, birlik gideriyle gelir ve gider. before: { items, factions, profiles, govs, countries } islemden onceki diziler ve sig kopyalar
export function settlePartyArmies(s, r, before) {
  const c = r.changed;
  if (!isObj(s.govs)) return;
  // devlet ogesinin adi ya da silinmesi de bagi degistirir (ad eslesmesi, elle secimin bosa dusmesi)
  const states = () => [before.items, s.items].some((l) => l.some((it) => it.kind === 'state' && c.items.has(it.id)));
  if (!(c.factions.size || c.profiles.size || c.groups.size || c.govs.size || c.countries.size || (c.items.size && s.factions.length && states()))) return;
  if (!Object.values(s.govs).some(isAnchored) || !(before.factions.length || s.factions.length)) return;
  const a = partyCountryIndex(before);
  const b = partyCountryIndex(s);
  const shift = new Map();
  for (const id of new Set([...a.all.keys(), ...b.all.keys()])) {
    const from = a.of(id).owner;
    const to = b.of(id).owner;
    if (from === to) continue;
    const add = (owner, n) => { if (owner && n) shift.set(owner, (shift.get(owner) || 0) + n); };
    add(from, -armyOfParty(before, id, a));
    add(to, armyOfParty(s, id, b));
  }
  for (const [id, n] of shift) {
    // bu islemde acilan (capasi yeni hali zaten iceren) ya da yeniden dengelenen karta dokunulmaz
    const card = s.govs[id];
    const was = before.govs[id];
    if (!isAnchored(card) || !isAnchored(was) || upOpen(card.model) || card.model.anc.army !== was.model.anc.army) continue;
    const army = Math.max(0, card.model.anc.army + n);
    if (army === card.model.anc.army) continue;
    putGov(s, id, { ...card, model: { ...card.model, anc: { ...card.model.anc, army } } });
    c.govs.add(id);
  }
}

// SPEC-v46 0: eski kartta baglanan taraf, kart yeni kurallara acildiktan sonra geri alininca (server/undo.js openedSince): giden ve gelen ordu
// acilista butcede sayilan paydan (anc.mil, anc.army) duser ya da ona eklenir; bag kalkinca gider ya da kazanc dogmaz. list: { id, shift, done }; shift:
// adimin v41 tabanini kaydirdigi asker; ordunun bunu asan kismi adimdan once de gider yaziyordu, butcede sayilmaz
export function settleOpened(s, r, before, list) {
  const [[was, men0], [now, men1]] = [before, s].map((x) => { const ix = partyCountryIndex(x); return [upkeepIndex(x, ix, fxOf(s)), armyIndex(x, ix)]; });
  for (const { id, shift, done } of list) {
    const card = s.govs[id];
    if (!isObj(card) || !upOpen(card.model)) continue;
    const by = (k) => (now.get(id) || NO_UPKEEP)[k] - (was.get(id) || NO_UPKEEP)[k];
    const { anc } = card.model;
    const paid = (men1.get(id) || 0) - (men0.get(id) || 0) - shift;
    putGov(s, id, normalizeGov({ ...card, model: { ...card.model, anc: { ...anc, army: anc.army + by('recruits') - paid, mil: (anc.mil || 0) + by('army') - paid * HEADS } } }, id));
    done(s.govs[id]);
    r.changed.govs.add(id);
  }
}

// SPEC-v46 1: masa kuru degistirince (fx:update) o parayi kullanan ulkelerin kisi basi GSYIH capasi (anc.usd) da kur kadar oynar
export function settleHeads(s, r, before) {
  const [fx0, fx1] = [fxOf(before), fxOf(s)];
  for (const [id, card] of Object.entries(govsOf(s))) {
    if (!isObj(card) || !upOpen(card.model)) continue;
    const usd = headMoved(card, fx0, fx1);
    if (usd === null || Math.abs(usd - (card.model.anc.usd || 0)) <= 1e-9 * usd) continue;
    putGov(s, id, normalizeGov({ ...card, model: { ...card.model, anc: { ...card.model.anc, usd } } }, id));
    r.changed.govs.add(id);
  }
}

// Islem bir ulkenin ordusunu ya da kisi basi GSYIH'sini degistirmis olabilir mi (ikon tasimak, ad degistirmek degistirmez)
const ARMY_FIELDS = ['type', 'status', 'factionId', 'payer', 'forces', 'repairs', 'recovering'];
function armyTouched(c, before, s) {
  if (c.session || ['govs', 'factions', 'profiles', 'groups', 'countries', 'unitTypes'].some((k) => c[k].size)) return true;
  const [a, b] = [before.items, s.items].map((l) => new Map(l.filter((it) => c.items.has(it.id)).map((it) => [it.id, it])));
  const of = (it) => JSON.stringify(ARMY_FIELDS.map((k) => (it ? it[k] : null)));
  return [...c.items].some((id) => { const [x, y] = [a.get(id), b.get(id)]; return of(x) !== of(y) || [x, y].some((it) => it && it.kind === 'state'); });
}

// SPEC-v46 1: acilista butcede sayilan ordu (anc.mil, anc.army; yalniz eski kart) islemden sonra yerine oturur: giden birligin payi duser
// (heldLeft), kisi basi GSYIH'nin capasi degisince (yeni denge, toprak, birlesme, gercek veri, tarih) pay ayni birliklerin yeni gideriyle
// olceklenir, satir oynamaz. Kur sokunda (elle ya da olayla) olceklenmez: dolarla odenen bakim pahalanir. applyOp her degisen islemden sonra cagirir (geri al
// ve kayit donusu haric). before.settings: islemden onceki ayarlar
export function settleBudgeted(s, r, before) {
  const was = (id) => (isObj(before.govs[id]) ? before.govs[id].model : null);
  const ids = Object.keys(govsOf(s)).filter((id) => { const { model } = s.govs[id]; return upOpen(model) && (model.anc.mil || model.anc.army) && was(id); });
  if (!ids.length || !armyTouched(r.changed, before, s)) return;
  const [ix0, ix1] = [partyCountryIndex(before), partyCountryIndex(s)];
  const [fx0, fx1] = [fxOf(before), fxOf(s)];
  const shocked = (card) => Math.abs(shockPull(card, fx1) / shockPull(card, fx0) - 1) > 1e-4; // enflasyon kaymasinin yuvarlamasi sok degil
  const U0 = upkeepIndex(before, ix0, fx0);
  const mid = upkeepIndex({ ...s, govs: before.govs }, ix1, fx0); // yeni harita, eski kisi basi GSYIH
  const U1 = upkeepIndex(s, ix1, fx1);
  const at = (m, id) => m.get(id) || NO_UPKEEP;
  for (const id of ids) {
    const { model } = s.govs[id];
    const { anc } = model;
    const joined = ((r.data && Array.isArray(r.data.joined) && r.data.joined) || []).filter((x) => x.into === id).map((x) => x.from);
    const from = [id, ...joined].reduce((n, k) => ({ army: n.army + at(U0, k).army, recruits: n.recruits + at(U0, k).recruits }), NO_UPKEEP);
    const now = joined.length ? from : at(mid, id); // birlesmede birlik gitmez, yalniz odeyeni degisir
    // bu islemde acilan kartin payi yeni haritadan yazildi: yalniz olceklenir
    const left = (v, k) => (upOpen(was(id)) ? heldLeft(v || 0, from[k], now[k]) : v || 0);
    const held = left(anc.mil, 'army');
    const mil = now.army > 0 ? (shocked(before.govs[id]) ? heldLeft(held, now.army, at(U1, id).army) : held * (at(U1, id).army / now.army)) : held;
    const army = left(anc.army, 'recruits');
    if (Math.abs(mil - (anc.mil || 0)) <= 1e-9 * Math.abs(mil) && army === anc.army) continue;
    const { mil: _m, ...rest } = anc; // eslint-disable-line no-unused-vars
    putGov(s, id, normalizeGov({ ...s.govs[id], model: { ...model, anc: { ...rest, army, ...(mil ? { mil } : {}) } } }, id));
    r.changed.govs.add(id);
  }
}

// SPEC-v40 BR-02: ekonomisi donmus kart: islenmis gunu tarihin ilerisinde (tarih geri yazildi) ya da bir seferde islenemeyecek kadar
// gerisinde (10 yildan uzun atlayista atlandi). Gunleri date'e cekilir, baska hicbir sey degismez. Kur sokunun gunu de ileride
// kalmissa cekilir: yoksa sok tarih ona yetisene kadar sonmezdi; o gunku deger ayni kalir. Haritada gizli ulkeye dokunulmaz (geri
// gelince zaten cekilir). Doner: cekilen sahipler
export function pullToDate(s, r, date, only = null) {
  const ids = Object.keys(govsOf(s)).filter((id) => {
    const card = s.govs[id];
    if ((only && !only.includes(id)) || !isObj(card) || !card.settledThrough || offMap(s, id)) return false;
    const days = daysBetween(card.settledThrough, date);
    return days < 0 || days > SETTLE_DAYS_MAX;
  });
  for (const id of ids) {
    putGov(s, id, startCard(s.govs[id], date));
    r.changed.govs.add(id);
  }
  const fx = ids.length ? fxOf(s) : null;
  const ahead = (d) => !!d && daysBetween(d, date) < 0;
  if (fx && fx.rates && Object.values(fx.rates).some((e) => ahead(e.refAt) || ahead(e.drift))) {
    const rates = {};
    for (const [k, e] of Object.entries(fx.rates)) rates[k] = { ...e, ...(ahead(e.refAt) ? { refAt: date } : {}), ...(ahead(e.drift) ? { drift: date } : {}) };
    writeFx(s, { ...fx, rates });
    r.changed.session = true;
  }
  const { crises } = isObj(s.settings) ? s.settings : {}; // SPEC-v42: ileride kalan olay da o gunden soner
  if (ids.length && crises) putCrises(s, r, ageCrises(crises, date, { pull: true }));
  return ids;
}

// Olay listesini yazar (degismediyse dokunmaz; bos liste alani kaldirir)
function putCrises(s, r, next) {
  const { crises, ...rest } = s.settings;
  if (next === crises) return;
  s.settings = next ? { ...s.settings, crises: next } : rest;
  r.changed.session = true;
}

// SPEC-v35 1.1: devlet ogesi silinince (item:delete, items:delete, country:batch icindeki silme, katman silme) ya da kind 'state'
// disina cekilince karti ayni islemde silinir; geri al ikisini birlikte getirir. applyOp her degisen islemden sonra cagirir.
// SPEC-v41 5.4: o devletin yaptirim ve anlasmalari da (settings.ties) ve taraflarin ona elle baglari ayni islemde kalkar; ona olan borclar
// alacaklisiz kalir (borclu odemeyi surdurur, komite disindaki bir alacakliya oder gibi).
export function settleGovs(s, r) {
  if (!r.changed.items.size) return;
  const ties = isObj(s.settings) && Array.isArray(s.settings.ties) ? s.settings.ties : [];
  const isState = (id) => s.items.some((x) => x.id === id && x.type === 'polygon' && x.kind === 'state');
  const loansOf = (id) => (isObj(s.govs[id]) && Array.isArray(s.govs[id].loans) ? s.govs[id].loans : []);
  const owing = isObj(s.govs) ? Object.keys(s.govs).filter((id) => loansOf(id).some((l) => r.changed.items.has(l.lender))) : [];
  const gone = new Set([...ties.flatMap((t) => [t.a, t.b]), ...owing.flatMap((id) => loansOf(id).map((l) => l.lender))]
    .filter((id) => r.changed.items.has(id) && !isState(id)));
  if (ties.some((t) => gone.has(t.a) || gone.has(t.b))) {
    const { ties: _t, ...rest } = s.settings; // eslint-disable-line no-unused-vars
    const left = ties.filter((t) => !gone.has(t.a) && !gone.has(t.b));
    s.settings = left.length ? { ...s.settings, ties: left } : rest; // anahtar sirasi kalir
    r.changed.session = true;
  }
  // SPEC-v42 1.1: silinen devlet olaylarin hedefinden cikar; baska hedefi kalmayan olay biter
  if (isObj(s.settings) && s.settings.crises) putCrises(s, r, retargetCrises(s.settings.crises, (id) => (isStateKey(id) && r.changed.items.has(id) && !isState(id) ? null : id)));
  // silinen devlete elle baglanmis taraf "kendiliginden"e doner (acilista zaten duserdi; burada dusunce geri al birlikte getirir)
  const orphan = (f) => isStateKey(f.country) && r.changed.items.has(f.country) && !isState(f.country);
  if (s.factions.some(orphan)) {
    s.factions = s.factions.map((f) => {
      if (!orphan(f)) return f;
      r.changed.factions.add(f.id);
      const { country: _c, ...rest } = f; // eslint-disable-line no-unused-vars
      return rest;
    });
  }
  for (const id of gone.size ? owing : []) {
    const loans = loansOf(id).map((l) => { if (!gone.has(l.lender)) return l; const { lender: _l, ...rest } = l; return rest; }); // eslint-disable-line no-unused-vars
    putGov(s, id, { ...s.govs[id], loans });
    r.changed.govs.add(id);
  }
  if (!isObj(s.govs)) return;
  for (const id of r.changed.items) {
    if (!hasOwn(s.govs, id) || !isStateKey(id)) continue;
    const it = s.items.find((x) => x.id === id);
    if (it && it.type === 'polygon' && it.kind === 'state') continue;
    putGov(s, id, null);
    r.changed.govs.add(id);
    if (!isObj(s.govs)) return;
  }
}
