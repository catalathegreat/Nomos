// Zorby Map geri al / ileri al gunlugu (docs/SPEC-v12.md bolum 2). Kurgusal Model BM kriz haritasi oyunu: zararsiz
// bir oyun aracinin "yaptigimi geri al" ozelligi. Saf modul (ag ve disk yok), test edilebilir.
//
// Nasil calisir
//   ops.js varliklari yerinde degistirmez, yenisini koyar (o dosyanin "degismezlik kurali"). Bu yuzden bir islemden
//   once dizilerin sig kopyasi (realtime.js captureState) ile islemden sonraki durum REFERANS karsilastirmasiyla
//   kiyaslanir: dokunulan her varligin onceki ve sonraki nesnesi dogrudan elde edilir, hicbir sey derin kopyalanmaz.
//   Adim = { varlik basina (koleksiyon, kimlik, onceki nesne, sonraki nesne) } + oturum alanlari (iliski, ayar, denge, ad).
//   Profil nesnesi HICBIR adima girmez (sifre ozeti, kullanici adi, rol). party:update'in girislerde degistirdigi ad ve renk
//   alan alan tutulur: signs [{ id, field, before, after, en?, with? }] (shared/party.js signInEntries; v24, kullanici istegi
//   25 Kasim). Kayittaki alan beklenen degilse (arada giris ayarlarindan degismis) yalniz o alan atlanir; zaten hedef haldeyse
//   catisma degildir. rest: o an bagli olup hamlenin dokunmadigi girislerin kimlikleri (sonradan eklenen giris boyle ayrilir).
//   Geri alirken varlik eski nesnesiyle AYNEN (updatedAt dahil) geri konur: delegenin "Haritadaki yenilikler" damgasi
//   ve "Sonuclari haritaya uygula"nin yeniden uygulanabilirligi boyle bozulmaz.
//
// Sira kimin
//   Komite (oturum nesnesi, WeakMap) > Kriz Masasi profili + sekme anahtari. Yalniz Kriz Masasinin, sekme anahtari
//   tasiyan soketten gelen islemleri yazilir; delegenin islemi hicbir siraya girmez.
//
// Kalicilik (v19, kullanici karari 22 Kasim: "ctrl+z icin gecmis korunsun")
//   Siralar komite basina <veri>/history/<id>.json'a yazilir (dosya isi server/db.js'te; bu modul diske dokunmaz).
//   dump(s) oturum dosyasinin yazildigi ayni adimda (db.js doWrite) cagrilir: gecmis degismediyse null, degistiyse metin
//   ('' = bos, dosya kalkar). Gecmis bu oturum nesnesi icin ilk kez istendiginde load(id) ile yuklenir; bozuk ya da
//   yabanci belge komitenin acilmasini engellemez, bos gecmis ve iki dilli bir gunluk satiri verir. Dosya diskBytes
//   ile sinirlidir: her siranin ustten kesintisiz en yeni adimlari yazilir, bellekteki sira oldugu gibi kalir.
//   Yuklenen siralar sahipsizdir: once ayni sekme anahtari, yoksa ayni Kriz Masasi hesabinin ilk gelen yeni sekmesi
//   en son kullanilan sahipsiz sirayi devralir (tarayici da kapandiysa sekme anahtari yenidir). Baska hesap devralmaz.
//
// Cakisma kurali (karar 6)
//   Geri alirken varligin simdiki hali adimdaki "sonraki" hale esit degilse (baskasi ya da baska sekme degistirmis)
//   o varlik atlanir; ileri alirken "onceki" hale esit degilse atlanir. Esitlik once referansla, degilse icerikle
//   bakilir; sunucunun kendiliginden degistirdigi alanlar (ogede ve ulkede updatedAt, raporda animasyon kaydi) sayilmaz.
//   v49: iki ucu da olan kayitta esitlik adimin KENDI alanlarina bakar (server/undo-fields.js): baska alani degismis kayit geri alinir,
//   baskasinin yazdigi alan yerinde kalir. Adimin actigi ya da sildigi kayit arada degistiyse eskisi gibi atlanir.
//   Ayrica: geri konan varlik artik olmayan bir katmana, renk etiketine, faction'a ya da birlik turune isaret
//   ediyorsa, ya da kaldirilacak varligi baska bir sey hala kullaniyorsa o varlik da atlanir (yeni is asla ezilmez).
//   Gizlilik (v12 duzeltme G-1, G-2): geri konan oge, ulke ya da katmani kayit anindakinden FAZLA taraf gorecekse
//   (arada katman herkese acildi, taraf bir gruba eklendi, rolu degisti) o varlik 'widened' ile atlanir; geri alma
//   delegeye o ana kadar gormedigi bir seyi acmaz. Istihbarat acilisi/geri alinisi, faction'in taraflari arada
//   degistiyse ayni nedenle atlanir; yalniz ACAN yon atlanir, gizleyen yon (acilisi geri almak) her zaman uygulanir
//   (son dogrulama Y-1). 'Sonuclari haritaya uygula' bolunmez (M-1): bir parcasi atlanirsa hic uygulanmaz.
//   v50: tarafin renk degisikligi bunun disindadir: geri yazilan yalniz tarafin kendi rengidir (kural: server/undo-tone.js).
//   Birlesen adim bos kalirsa (yazip eski metne donmek) siradan cikar (son dogrulama N-1).
//
// Komutanlik baglari (SPEC-v25 bolum 9)
//   Iki ucu da olan ogede yalniz commandId degistiyse nesneler yazilmaz: step.links [{ id, before, after }] ('' bag yok). Ince
//   kayit arada yapilan baska degisikligi ezmez. Tam oge kaydinda adimin dokunmadigi command ve commandId serbesttir; command:*
//   adiminda dokunmadigi her ust alan. Yazilacak bag planlama sirasinda shared/command.js kuraliyla (linkOk, pruneLinks)
//   denetlenir: uygulama islemi uzlastirmasi (SPEC-v25 1.6) geri alin ardindan hicbir seyi degistirmez.
import crypto from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { normalizeBalance, storedBalance, normalizeVisibility, normalizeHex, normalizeRecovering, PRISONERS_MAX, LIMITS, DEFAULT_CONDITIONS } from '../shared/schema.js';
import { isAdmin, paletteIdsOf, effectiveVisibility, matchesVisibility, intelNotesOf, inParties, ECONOMY_FIGURE_KEYS } from '../shared/visibility.js';
import { countryNameOf } from './country-names.js';
import { nudgeMergeKey, UNDO_STEP_BYTES, undoObjectBytes, undoAfterBytes, undoSignBytes, undoLinkBytes, UNDO_REST_BYTES } from '../shared/move.js';
import { signInEntries, otherArmies, restOf, strandedSignIns, SIGN_COLOR_RE } from '../shared/party.js';
import { LAST_SEEN_MAX, dropLastSeenParties } from '../shared/lastseen.js';
import { COMMANDS_MAX, isCommand, linkOk, pruneLinks } from '../shared/command.js';
import { GOVS_MAX, normalizeGov, offMap } from '../shared/gov.js';
import { budgetOf, joinCash, keepCash, noteCash, oweCash, turnCash, validCash } from './undo-cash.js';
import { handShift, loansMade, mergeCard, partyOnly, openedSince, anchor, sameBorn, lentWith } from './undo-gov.js';
import { cutPair, validCut, graft, completeCut, sectionKeys } from './undo-cut.js';
import { fieldMerge, quietMerge, settingMerge } from './undo-fields.js';
import { hasUnseen, hidBytes, joinHid, layerMarks, validHid } from './undo-layer.js';
import { dyes, inked, newBook, viewOf, noteOp, mergeInk, oldInk, keepTies, rebase, tiesOf, partiesOfDye, dyeStep, packInk, readInk, readVers, packBook, readBook, joinBooks } from './undo-tone.js';
import { PACK_MIN, PACK_COLL, cutItem, completeItem, packRows, unpackRows } from './undo-pack.js';
import { partiesOf, livePlayers, samePlayers, followMembers } from '../shared/gov-players.js';
import { stableJson as stable, sameJson, normalizeSettings, showsType } from './ops-helpers.js'; // anahtar sirasindan bagimsiz metin ve karsilastirma
import { normalizeFx } from '../shared/fx.js';
import { normalizeTies, tieKey } from '../shared/ties.js';
import { normalizeCrises } from '../shared/crises.js';
import { normalizePacts, prunePacts } from '../shared/pacts.js';
import { normalizeAgenda } from '../shared/agenda.js';
import { isItemOwner } from '../shared/admin1.js';

export const HISTORY_MAX_STEPS = 100; // sekme basina adim
export const HISTORY_SESSION_BYTES = 30 * 1024 * 1024; // komite basina tahmini bellek tavani (en eski adimlar duser)
export const HISTORY_STEP_BYTES = UNDO_STEP_BYTES; // tek adim tavani (8 MB; istemci silme onayi ayni sabiti okur) (asan hamle siraya girmez)
export const HISTORY_MAX_TABS = 24; // komite basina sira sayisi (en uzun suredir kullanilmayan duser)
export const HISTORY_MERGE_MS = 1500; // yazarken ardisik guncellemeler bu araliktaysa tek adim (karar 7)
export const HISTORY_SKIPPED_SHOWN = 12; // yanitta adiyla donen atlanan varlik sayisi (toplam ayrica doner)
// v19: komite basina gecmis dosyasinin tavani (UTF-8 bayt). Bellek tavaninin (30 MB tahmini) yaninda kucuk tutulur:
// dosya her kayitta yeniden yazilir; buyuk bir iceri aktarma diski sisirmesin, kaydi yavaslatmasin.
export const HISTORY_DISK_BYTES = 4 * 1024 * 1024;
export const HISTORY_FILE_VERSION = 1;
export const TAB_KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;

export const validTabKey = (v) => typeof v === 'string' && TAB_KEY_RE.test(v);

// Her islemin sinifi TEK yerde (karar 4 ve 5):
//   'undo'  geri alinabilir: gunluge yazilir
//   'no'    geri alinmaz: gunluge girmez
//   'clear' geri alinmaz ve butun siralari temizler (durumun tamami degisir)
// Listede olmayan islem GERI ALINMAZ sayilir (guvenli taraf). test/v12-gerial.test.js bu tablonun ops.js'teki butun
// islemleri (OP_KINDS) sinifladigini dogrular: yeni islem eklenince test duser, sinif bilerek secilir.
export const HISTORY_KINDS = Object.freeze({
  'item:create': 'undo',
  'item:update': 'undo',
  'item:delete': 'undo',
  'items:bulkUpdate': 'undo',
  'layer:create': 'undo',
  'layer:update': 'undo',
  'layer:delete': 'undo',
  'layer:reorder': 'undo',
  'item:reorder': 'undo', // SPEC-v31 3: katman icinde oge sirasi (moveIds ile katman degistirme ayni adimda)
  'layer:applyVisibility': 'undo',
  'country:update': 'undo',
  'country:reset': 'undo',
  'country:batch': 'undo',
  'publish:linked': 'undo',
  'palette:create': 'undo',
  'palette:update': 'undo',
  'palette:delete': 'undo',
  'palette:reorder': 'undo',
  'session:update': 'undo', // oyun tarihi, kosullar, oturum adi
  'session:balance': 'undo',
  'bulk:import': 'undo', // dosyadan iceri alinan katman ve ogeler (cok buyukse tek adim tavani siraya almaz)
  'faction:create': 'undo',
  'faction:update': 'undo',
  'faction:delete': 'undo',
  'faction:prisoners': 'undo',
  'unit:surrender': 'undo', // SPEC-v47 C1: birlik ve esir defteri tek adim
  'faction:relation': 'undo',
  'unitType:create': 'undo',
  'unitType:update': 'undo',
  'unitType:delete': 'undo',
  'battle:apply': 'undo', // kayiplar, ilerleyen ikonlar, esirler ve raporun "uygulandi" isareti tek adim
  'battle:delete': 'undo',
  'item:repair': 'undo',
  'item:recover': 'undo',
  'item:resupply': 'undo',
  'intel:reveal': 'undo',
  'intel:conceal': 'undo',
  'lastSeen:delete': 'undo', // v19 son bilinen konum isaretleri (istihbarat geri alinisiyla ayni sira)
  // taraf ve grup hesaplari (sifre dahil)
  'profile:create': 'no',
  'profile:update': 'no',
  'profile:delete': 'no',
  'group:create': 'no',
  'group:update': 'no',
  'group:delete': 'no',
  // komite arsivleme, silme, kayit durumu
  'session:archive': 'no',
  'session:delete': 'no',
  'session:info': 'no',
  // kriz turlari ve yedekler
  'snapshot:create': 'no',
  'snapshot:update': 'no',
  'snapshot:list': 'no',
  'snapshot:delete': 'no',
  'snapshot:compare': 'no',
  'snapshot:restore': 'clear',
  'backup:list': 'no',
  'backup:restore': 'clear',
  // simulasyon rapor uretir, haritayi degistirmez; raporu silmek ayri hamledir (battle:delete)
  'battle:simulate': 'no',
  'battle:strike': 'no',
  'battle:impact': 'no', // SPEC-v41 2.2: onizleme, hicbir sey yazmaz
  'intel:scan': 'no',
  // bultenler ve gorselleri: delegeler gormus olabilir, dosyalar silinir
  'bulletin:add': 'no',
  'bulletin:update': 'no',
  'bulletin:delete': 'no',
  // SPEC-v14 4.1: sabitleme tek tikla geri cevrilir; bultenler siranin disinda
  'bulletin:pin': 'no',
  'bulletin:unpin': 'no',
  // SPEC-v14 2.2: geri sayim haritanin durumu degil; Ctrl+Z salondaki geri sayimi sifirlamasin
  'session:timer': 'no',
  // SPEC-v15 5: acilis gorunumu (profil hesabi gibi) ve Kriz Masasinin kayitli gorunumleri (sunum yardimcisi);
  // Ctrl+Z bir yer imini silmesin, kamerayi oynatmasin
  'profile:homeView': 'no',
  'view:save': 'no',
  'view:update': 'no',
  'view:delete': 'no',
  // SPEC-v16 3.1: coklu secim islemleri (kol A satirlari capanin ustunde durur)
  'items:move': 'undo',
  'items:delete': 'undo',
  'items:createMany': 'undo', // SPEC-v16 3.3 (kol A3): atomik degil, arada silinen kopya atlanir
  // SPEC-v16 A: coklu secim (items:move, items:delete, items:createMany)
  // ---- SPEC-v16 kol ayraci (A ustune, D altina yazar; bu satir kalir) ----
  // SPEC-v16 D: hazir guncellemeler (prepared:*)
  // Kriz Masasinin hazirlik listesi; yayin bulten de urettigi icin bolunemez ve geri alinamaz (U-25, bulten kurali)
  'prepared:save': 'no',
  'prepared:update': 'no',
  'prepared:move': 'no',
  'prepared:delete': 'no',
  'prepared:publish': 'no',
  // v24 taraf islemleri (server/ops-party.js). Taraf ekleme hesap da acar: geri alinmaz (profile:create gibi)
  'party:create': 'no',
  'party:update': 'undo', // ordu, hala eski rengi tasiyan ikonlar, lejant etiketi ve girislerin adi ile rengi (signs)
  'party:link': 'undo',
  'party:joinVisibility': 'undo',
  'party:legend': 'undo',
  'faction:relations': 'undo',
  // SPEC-v25 9.1 birlik ve komutanlik islemleri (server/ops-units.js)
  'unit:split': 'undo',
  'unit:merge': 'undo',
  'unit:reinforce': 'undo', // SPEC-v41 3.3: sayilar, kasa ve defter satiri birlikte
  'command:create': 'undo',
  'command:assign': 'undo',
  'command:dissolve': 'undo',
  'command:setFaction': 'undo',
  // SPEC-v35 6: hukumet karti, kasa ve gelir/gider isleme (tek adim; kasa ve islenmis gun birlikte geri gelir)
  'gov:update': 'undo',
  'gov:reset': 'undo',
  'gov:settle': 'undo',
  'gov:fromHere': 'undo', // SPEC-v40 BR-02: islenmis gun bugune cekilir
  'gov:join': 'undo', // SPEC-v40 B-01: birlesen ulkenin durumu kalan ulkeye katilir
  'gov:share': 'undo', // SPEC-v41 4: toprakla birlikte ulke durumunun payi
  'gov:land': 'no', // SPEC-v46 2: payin onizlemesi, hicbir sey yazmaz
  'gov:remap': 'undo', // SPEC-v46 2: kart haritadaki topragina gore
  'gov:ledger': 'undo',
  // SPEC-v39 10: kur tablosu, borc kalemleri ve bagli ekonomi (her biri tek adim; kur, kasa, defter ve kalemler birlikte geri gelir)
  'fx:update': 'undo',
  'gov:loan': 'undo',
  'gov:pay': 'undo', // SPEC-v47 B1: iki kasa, defter satirlari ve borc kalemi birlikte (biri donemezse hicbiri)
  'gov:aid': 'undo', // SPEC-v47 B3
  'gov:ease': 'undo', // SPEC-v46 Y9: kalemler, ic borc ve kasa birlikte
  'gov:model': 'undo',
  // SPEC-v41 5.3, 5.4 (server/ops-gov-ties.js): yaptirim ve anlasma; secim ve hukumetin dusmesi (hukumet, olay ve sarsinti birlikte)
  'gov:tie': 'undo',
  'gov:politics': 'undo',
  'gov:crisis': 'undo', // SPEC-v42 1: olaylar, kasa, kur ve goc birlikte
  // SPEC-v44 2.1, 2.2 (server/ops-pacts.js): anlasma, taraf iliskisi ve ulkeler arasi bag birlikte; varan ikon hatirlatmasiyla birlikte
  'pact:sign': 'undo',
  'pact:update': 'undo',
  'pact:end': 'undo',
  'pact:delete': 'undo',
  'agenda:add': 'undo',
  'agenda:remove': 'undo',
  'agenda:move': 'undo',
  // SPEC-v42 2 (server/ops-gov-setup.js): kartlar, iliski satirlari, delegasyon ve eksik kur birlikte
  'gov:setup': 'undo',
  'gov:player': 'undo',
  // siranin kendi islemleri
  'history:undo': 'no',
  'history:redo': 'no',
});

export function historyClass(kind) {
  return typeof kind === 'string' && Object.prototype.hasOwnProperty.call(HISTORY_KINDS, kind) ? HISTORY_KINDS[kind] : 'no';
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Kimlikli diziler. Ulke degisiklikleri koda gore nesnede durur (asagida ayrica).
// SPEC-v35: hukumet kartlari da anahtarli nesnedir (s.govs, ulke kodu ya da devlet kimligi); ulke yolunun genellestirilmesi.
// Kartsiz komitede s.govs hic yoktur: son kart silinince alan kalkar.
const KEYED = ['countries', 'govs'];
const isKeyed = (coll) => coll === 'countries' || coll === 'govs';
const keyedOf = (s, coll) => (isObj(s[coll]) ? s[coll] : {});
// v19: son bilinen konum isaretleri (lastSeen) de: istihbarat geri alinisiyla birlikte yazilir ve geri alinir.
const LISTS = ['layers', 'palette', 'factions', 'unitTypes', 'items', 'battles', 'lastSeen'];
// Tavani olan diziler: geri konan kayit tavani asacaksa atlanir (yuklemede fazlasi kirpilirdi, shared/schema.js LIMITS)
// Duzeltme K2: hukumet kartlari da (anahtarli koleksiyon; iki sekmeyle 600 tavani asilmasin, yuklemede fazlasi duserdi)
const LIST_CAPS = { palette: LIMITS.palette, factions: LIMITS.factions, unitTypes: LIMITS.unitTypes, battles: LIMITS.battles, lastSeen: LAST_SEEN_MAX,
  govs: GOVS_MAX };
// Esitlikte sayilmayan, sunucunun kendiliginden degistirdigi alanlar
const VOLATILE = { items: ['updatedAt'], countries: ['updatedAt'], govs: ['updatedAt'], battles: ['replay'] };

// Islem oncesi hafif goruntu. lists: realtime.js'in ayni adimda aldigi sig kopya (captureState); verilmezse burada alinir.
// Iliski, ayar ve denge nesneleri de yerinde degistirilmez (yenisi atanir): referanslari yeter.
export function captureHistory(s, lists = null) {
  const out = {};
  for (const k of LISTS) out[k] = lists && Array.isArray(lists[k]) ? lists[k] : (Array.isArray(s[k]) ? s[k].slice() : []);
  out.countries = lists && isObj(lists.countries) ? lists.countries : { ...(s.countries || {}) };
  out.govs = lists && isObj(lists.govs) ? lists.govs : { ...keyedOf(s, 'govs') };
  out.profiles = lists && Array.isArray(lists.profiles) ? lists.profiles : (s.profiles || []).slice(); // yalniz signsOf okur, adima girmez
  out.relations = s.relations;
  out.settings = s.settings;
  out.balance = s.balance;
  out.name = s.name;
  out.nameEn = s.nameEn;
  return out;
}

// v24 (E4): taraf kaydinin baska islemlerin de yazdigi baglari (girisleri, lejant etiketi). Adim bunlara dokunmadiysa
// aradaki degisiklik (giris baglandi ya da silindi, etiket kaldirildi) catisma degildir ve yazarken bugunku deger kalir.
const LINK_FIELDS = ['parties', 'tagId'];
// SPEC-v25 9.3: ogede komutanlik ve bag
const ITEM_LINK_FIELDS = ['command', 'commandId'];
const isCommandStep = (step) => step.kind.startsWith('command:');

// Iki ucu da olan kayitta adimin degistirdigi ust alanlar
function changedKeys(e) {
  const keys = new Set([...Object.keys(e.before), ...Object.keys(e.after)]);
  return [...keys].filter((k) => !sameJson(e.before[k], e.after[k]));
}

// Karsilastirmaya girmeyen ve bugunku degeriyle kalan alanlar (iki ucu da olan taraf ve oge kaydi). command:* adiminda adimin
// degistirmedigi her ust alan; damga (updatedAt) arada oynadiysa o da bugunku kalir.
// SPEC-v31 duzeltme 2 B3: panel sirasi (listOrder) yalniz item:reorder adiminin icerigidir. Baska adimda (baslik, olusturma,
// silme...) arada degisen sira catisma sayilmaz ve bugunku haliyle kalir; sirayi geri alan adim item:reorder'in kendisidir.
const ORDER_FIELDS = ['listOrder'];
const orderFree = (step) => step.kind !== 'item:reorder';
// Diskte alan alan duran ikonda (undo-pack.js) ozete girmeyen alanlar: freeFields'in ikon kurali
const looseItem = (step) => [...ITEM_LINK_FIELDS, ...(orderFree(step) ? ORDER_FIELDS : [])];
function looseOrder(step, coll, x) {
  if (!x || coll !== 'items' || !orderFree(step) || !hasOwn(x, 'listOrder')) return x;
  const { listOrder: _drop, ...rest } = x; // eslint-disable-line no-unused-vars
  return rest;
}

function freeFields(step, e, now, A) {
  if (e.coll === 'factions') return LINK_FIELDS.filter((k) => sameJson(e.before[k], e.after[k]));
  if (!isCommandStep(step)) return [...ITEM_LINK_FIELDS, ...(orderFree(step) ? ORDER_FIELDS : [])].filter((k) => sameJson(e.before[k], e.after[k]));
  const changed = new Set(changedKeys(e));
  if (now.updatedAt !== e[A].updatedAt) changed.delete('updatedAt');
  return [...new Set([...Object.keys(e.before), ...Object.keys(e.after), ...Object.keys(now)])].filter((k) => !changed.has(k));
}
function withoutFields(x, keys) {
  const out = { ...x };
  for (const k of keys) delete out[k];
  return out;
}
// x'in baglari now'daki gibi; ayni ise ayni nesne
function withLinksOf(x, now, keys) {
  const diff = x ? keys.filter((k) => !sameJson(x[k], now[k])) : [];
  if (!diff.length) return x;
  const out = { ...x };
  for (const k of diff) if (now[k] !== undefined) out[k] = now[k]; else delete out[k];
  return out;
}

const linkIdOf = (x) => (isObj(x) && typeof x.commandId === 'string' ? x.commandId : '');
// Ogenin bagi yazilmis hali ('' bag kalkar); ayni ise ayni nesne
function withLink(x, commandId) {
  if (linkIdOf(x) === commandId && hasOwn(x, 'commandId') === !!commandId) return x;
  const out = { ...x };
  if (commandId) out.commandId = commandId; else delete out.commandId;
  return out;
}

// SPEC-v25 9.2: kayit iki ucta da duran ogenin yalniz bagini mi degistiriyor? { id, before, after } ya da null
function linkOnly(e) {
  if (e.coll !== 'items' || !e.before || !e.after) return null;
  const l = readLink({ id: e.id, before: linkIdOf(e.before), after: linkIdOf(e.after) });
  return l && changedKeys(e).every((k) => k === 'commandId') ? l : null;
}

function sameEntity(coll, a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const skip = VOLATILE[coll];
  if (!skip) return sameJson(a, b);
  const strip = (x) => { const y = { ...x }; for (const k of skip) delete y[k]; return y; };
  return sameJson(strip(a), strip(b));
}

function diffList(coll, a, b, out) {
  const n = a.length;
  if (n === b.length) {
    // en sik durum: ayni sirada, birkac nesne yenisiyle degismis
    const hits = [];
    let positional = true;
    for (let i = 0; i < n; i++) {
      if (a[i] === b[i]) continue;
      if (!a[i] || !b[i] || a[i].id !== b[i].id) { positional = false; break; }
      hits.push(i);
    }
    if (positional) {
      for (const i of hits) out.push({ coll, id: a[i].id, before: a[i], after: b[i], index: i });
      return;
    }
  }
  const next = new Map();
  for (const y of b) if (y) next.set(y.id, y);
  const seen = new Set();
  for (let i = 0; i < n; i++) {
    const x = a[i];
    if (!x) continue;
    seen.add(x.id);
    const y = next.get(x.id) || null;
    if (x !== y) out.push({ coll, id: x.id, before: x, after: y, index: i });
  }
  for (let i = 0; i < b.length; i++) {
    const y = b[i];
    if (y && !seen.has(y.id)) out.push({ coll, id: y.id, before: null, after: y, index: i });
  }
}

// Islemin dokundugu her sey: { ents: [{ coll, id, before, after, index }], vals: [{ coll, id, before, after }] }
export function diffHistory(before, s) {
  const ents = [];
  const vals = [];
  for (const coll of LISTS) diffList(coll, before[coll] || [], Array.isArray(s[coll]) ? s[coll] : [], ents);
  for (const coll of KEYED) {
    const bc = isObj(before[coll]) ? before[coll] : {};
    const ac = keyedOf(s, coll);
    for (const code of Object.keys(bc)) {
      if (bc[code] !== ac[code]) ents.push({ coll, id: code, before: bc[code], after: ac[code] || null });
    }
    for (const code of Object.keys(ac)) {
      if (!hasOwn(bc, code)) ents.push({ coll, id: code, before: null, after: ac[code] });
    }
  }
  if (before.relations !== s.relations) {
    const b = isObj(before.relations) ? before.relations : {};
    const a = isObj(s.relations) ? s.relations : {};
    for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
      if (b[k] !== a[k]) vals.push({ coll: 'relations', id: k, before: b[k], after: a[k] });
    }
  }
  if (before.settings !== s.settings) {
    const b = isObj(before.settings) ? before.settings : {};
    const a = isObj(s.settings) ? s.settings : {};
    for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
      if (stable(b[k]) !== stable(a[k])) vals.push({ coll: 'settings', id: k, before: b[k], after: a[k] });
    }
  }
  if (before.balance !== s.balance) {
    const b = normalizeBalance(before.balance);
    const a = normalizeBalance(s.balance);
    for (const k of Object.keys(a)) if (b[k] !== a[k]) vals.push({ coll: 'balance', id: k, before: b[k], after: a[k] });
  }
  for (const k of ['name', 'nameEn']) {
    if ((before[k] || '') !== (s[k] || '')) vals.push({ coll: 'meta', id: k, before: before[k] || '', after: s[k] || '' });
  }
  return { ents, vals };
}

// party:update'in girislerde degistirdigi alanlar (baska islem girisin kaydini siraya yazmaz)
function signsOf(before, s, factionId) {
  const old = new Map(before.profiles.map((p) => [p.id, p]));
  return (s.profiles || []).flatMap((p) => {
    const was = old.get(p.id);
    return was && was !== p ? signInEntries(was, p, otherArmies(s, p.id, factionId)) : [];
  });
}

// ---------------------------------------------------------------- kim gorur (G-1)

// Gorunurlugu izlenen koleksiyonlar: delegeye giden varliklar
const SEEN_COLLS = new Set(['items', 'countries', 'layers', 'govs']);

// Varligi yalniz kismen goren izleyicinin isareti: 'p_x~' = varligi goruyor ama gizli parcasini (kartin gizli bolumleri,
// tesis rakamlari) gormuyor. Isaretsiz kimlik tamamini gorur. Profil kimliginde '~' olmaz (ID_RE).
const PARTIAL = '~';

// Varligi Kriz Masasi disinda goren profillerin kimlikleri; herkese aciksa '*' (yalniz herkes tamamini goruyorsa). layerOf(id)
// katman nesnesini verir. ctx { item(id), gov(id) }: ayni andaki devlet ogesi ve hukumet karti (SPEC-v35; kart ve tesis icin).
// shared/visibility.js canSeeEntity / canSeeLayerItself / viewOfGov / economyViewOf ile ayni kural.
function viewersOf(coll, obj, layerOf, profiles, ctx = null) {
  if (!obj) return null;
  // SPEC-v35 1.4 ve SPEC-v37 1.1-1.3 (shared/visibility.js viewOfGov ile ayni kural): kartin gorunurlugu okunmaz, Kriz Masasi
  // disindaki herkes karti gorur; delegasyon tamamini okur. Duzeltme K3: devlet karti devlet ogesini goremeyene gitmez. Gizli
  // bolumlu ya da kasa hareketi olan kartta delegasyon disi izleyici kismen gorur (SPEC-v37 1.2: ledger yalniz delegasyona).
  if (coll === 'govs') {
    let stateSeen = null;
    if (isItemOwner(obj.id)) {
      const it = ctx ? ctx.item(obj.id) : null;
      if (!isStateItem(it)) return [];
      const v = viewersOf('items', it, layerOf, profiles);
      if (v !== '*') stateSeen = new Set(v);
    }
    const partial = (Array.isArray(obj.secret) && obj.secret.length > 0) || (Array.isArray(obj.ledger) && obj.ledger.length > 0);
    if (!partial && !stateSeen) return '*';
    const out = [];
    for (const p of profiles) {
      if (!p || isAdmin(p) || (stateSeen && !stateSeen.has(p.id))) continue;
      out.push(inParties(obj.delegation, p) || !partial ? p.id : `${p.id}${PARTIAL}`);
    }
    return out;
  }
  const vis = coll === 'layers'
    ? normalizeVisibility(obj.visibility, { forLayer: true })
    : effectiveVisibility(obj, layerOf(obj.layerId));
  const figures = coll === 'items' ? econFigureViewers(obj, layerOf, profiles, ctx) : null;
  if (vis.mode === 'public' && !figures) return '*';
  const editors = coll !== 'layers' && Array.isArray(obj.editors) ? obj.editors : [];
  const out = [];
  for (const p of profiles) {
    if (!p || isAdmin(p)) continue;
    const own = coll !== 'layers' && ((obj.createdBy && obj.createdBy === p.id) || editors.includes(p.id));
    if (!own && !matchesVisibility(vis, p)) continue;
    out.push(figures && !figures.has(p.id) ? `${p.id}${PARTIAL}` : p.id);
  }
  return out;
}

// Duzeltme K3 (SPEC-v35 1.5): rakamli tesiste (gelir, gider, not) rakamlari goren profiller: sahibin kartinin delegasyonu; devlet
// sahibinde devleti de goren. Rakamsiz ya da sahipsiz tesis ve tesis olmayan oge: null (tamamini goren ayrimi yok).
// SPEC-v36 3: etkiler (effects) de rakam sayilir (shared/visibility.js ECONOMY_FIGURE_KEYS, economyViewOf ile ayni liste).
function econFigureViewers(obj, layerOf, profiles, ctx) {
  const e = isObj(obj.economy) ? obj.economy : null;
  if (!e || typeof e.owner !== 'string' || !e.owner || !ECONOMY_FIGURE_KEYS.some((k) => e[k] !== undefined)) return null;
  const out = new Set();
  const card = ctx ? ctx.gov(e.owner) : null;
  if (!card) return out;
  let stateSeen = null;
  if (isItemOwner(e.owner)) {
    const st = ctx.item(e.owner);
    const v = st ? viewersOf('items', st, layerOf, profiles) : [];
    if (v !== '*') stateSeen = new Set(v);
  }
  for (const p of profiles) {
    if (p && !isAdmin(p) && inParties(card.delegation, p) && (!stateSeen || stateSeen.has(p.id))) out.add(p.id);
  }
  return out;
}

const layerLookup = (list) => {
  const m = new Map((Array.isArray(list) ? list : []).map((l) => [l.id, l]));
  return (id) => m.get(id) || null;
};

// SPEC-v25 9.3: command:* adiminin iki ucu da olan oge kaydi delegenin gorebilecegi hicbir alani degistirmiyor (gorunurluk, guc
// listesi, ad, ikon aynen bugunku): kimseye bir sey acamaz, 'widened' sorulmaz.
const QUIET_FIELDS = new Set(['command', 'commandId', 'factionId', 'updatedAt']);
const quietEnt = (step, e) => isCommandStep(step) && e.coll === 'items' && !!e.before && !!e.after
  && changedKeys(e).every((k) => QUIET_FIELDS.has(k));

// Geri konacak varligi simdi, kayit aninda gormeyen (ve o anda var olan) bir taraf gorecek mi?
function widened(p, step, dir, fin, s) {
  if (!SEEN_COLLS.has(p.e.coll) || !p.to || !step.pids || quietEnt(step, p.e) || (p.merged && quietMerge(p.e.coll, p.e.before, p.e.after))) return '';
  const was = dir === 'undo' ? p.e.seeB : p.e.seeA;
  if (was === undefined || was === '*') return '';
  const now = viewersOf(p.e.coll, p.to, fin.layer, s.profiles || [], fin);
  if (now === null) return '';
  // Hareket satiri da gizli bolumu de olmayan kart: satiri gormeyen, kartin gerisini zaten goruyordu (son satiri kaldiran adim acilis degildir)
  const plain = (c) => p.e.coll === 'govs' && !!c && !(Array.isArray(c.secret) && c.secret.length);
  const whole = (c, list) => (plain(c) && plain(p.to) && !(Array.isArray(p.to.ledger) && p.to.ledger.length) ? list.map((t) => (t.endsWith(PARTIAL) ? t.slice(0, -PARTIAL.length) : t)) : list);
  const known = new Set([...whole(dir === 'undo' ? p.e.before : p.e.after, was || []), ...(p.live || [])]);
  // SPEC-v42: bugunku kartin ustune yalniz payi donen adim: bugun goren yeni acilmis sayilmaz (delegasyona arada giren giris)
  const seen = (p.share || p.merged) && p.e.coll === 'govs' ? viewersOf('govs', p.now, fin.layer, s.profiles || [], fin) : null;
  if (seen === '*') return '';
  for (const x of whole(p.now, seen || [])) known.add(x);
  const list = now === '*' ? (s.profiles || []).filter((x) => x && !isAdmin(x)).map((x) => x.id) : now;
  // tamamini goren kayit aninda tamamini gormemisse, kismen goren kayit aninda hic gormemisse acilistir (duzeltme K3)
  return list.some((t) => {
    const partial = t.endsWith(PARTIAL);
    const id = partial ? t.slice(0, -PARTIAL.length) : t;
    if (!step.pids.has(id) || known.has(id)) return false;
    return !partial || !known.has(t);
  }) ? 'widened' : '';
}

// Katman kaydinin iki hali arasinda kimler goruyor: { saw: onceden gorenler, gain: yeni gorecekler, lost: artik gormeyecekler }
function layerShift(from, to, profiles) {
  const all = profiles.filter((p) => p && !isAdmin(p)).map((p) => p.id);
  const [a, b] = [from, to].map((l) => { const v = viewersOf('layers', l, null, profiles); return v === '*' ? all : v || []; });
  return { saw: a, gain: b.filter((x) => !a.includes(x)), lost: a.filter((x) => !b.includes(x)) };
}
// v49 X-5: katman yeniden acilirken icinde, gizliyken eklenmis ya da degismis oge varsa katman gizli kalir. hid yoksa (eski dosya) bilinmez
function unseenInside(p, s, fin) {
  if (p.e.coll !== 'layers' || !p.to || !p.now || !p.e.hid) return '';
  return layerShift(p.now, p.to, s.profiles || []).gain.length && hasUnseen(s, p.e.id, p.e.hid.marks, fin) ? 'unseen' : '';
}

// Yazilacak hal, simdikine gore ikonu ya da aciklamasini YENI bir kimlige aciyor mu (son dogrulama Y-1)? Istihbarat
// listesi, aciklamayi gorenler ve ozel gorunurluk listesi kimlik kimlik karsilastirilir. Gizleyen yon (acilisi geri
// almak) hicbir kimlik eklemez: taraflar arada degisse de uygulanir. SPEC-v25 9.4: gizli gucun kesin sayisini gorenler (forcesFor)
// ve istihbarat listesinden cikip kesin gorene donusen kimlik de acilistir.
function intelOpens(to, now) {
  if (!to || !now) return !!to;
  const keys = (x) => {
    const out = new Set();
    const add = (tag, o) => {
      for (const id of (o && Array.isArray(o.profiles) ? o.profiles : [])) out.add(`${tag}p${id}`);
      for (const id of (o && Array.isArray(o.groups) ? o.groups : [])) out.add(`${tag}g${id}`);
    };
    add('i', isObj(x.intel) ? x.intel : null);
    add('n', intelNotesOf(x));
    const v = normalizeVisibility(x.visibility);
    if (v.mode === 'custom') add('v', { profiles: v.allowedProfiles, groups: v.allowedGroups });
    add('f', isObj(x.forcesFor) ? x.forcesFor : null);
    if (v.mode === 'custom') {
      const only = (list, known) => list.filter((id) => !(Array.isArray(known) && known.includes(id)));
      const by = isObj(x.intel) ? x.intel : {};
      add('e', { profiles: only(v.allowedProfiles, by.profiles), groups: only(v.allowedGroups, by.groups) });
    }
    return out;
  };
  const have = keys(now);
  for (const k of keys(to)) if (!have.has(k)) return true;
  return false;
}

// v49: alan alan donen kayit (server/undo-fields.js) iki halden hicbirinden fazla kimlige acilmaz: ne adimin geri yazdigi halden (o gunku
// icerik), ne bugunku halden (arada baskasinin yazdigi icerik). now, old: bugunku ve geri yazilacak hal; wasSeen: o halin kayittaki izleyicileri
function mergeOpens(s, coll, to, now, from, old, wasSeen, fin, blind) {
  if (coll === 'govs') {
    // Geri almayla acilan bolume oteki masa gizliyken yazdiysa (from: adimin biraktigi hal), ya da oteki masanin actigi bolume bu adim
    // gizliyken yazdiysa acilmaz. blind: bolumun arada degisip degismedigi bilinmiyor (undo-cut.js), degismis sayilir
    const hid = (c) => (Array.isArray(c.secret) ? c.secret : []);
    const part = (c, k) => sectionKeys(k).map((x) => c[x] ?? null);
    const open = hid(to);
    return hid(now).some((k) => !open.includes(k) && (blind || !sameJson(part(now, k), part(from, k))))
      || hid(old).some((k) => !open.includes(k) && !sameJson(part(from, k), part(old, k)));
  }
  if (!SEEN_COLLS.has(coll) || quietMerge(coll, from, old)) return false;
  if (coll === 'items') {
    for (const x of [now, old]) if (intelOpens(to, x) || (x.forcesHidden === true && to.forcesHidden !== true)) return true;
  }
  const profiles = s.profiles || [];
  const next = viewersOf(coll, to, fin.layer, profiles, fin);
  const curLayer = layerLookup(s.layers);
  const ctx = { item: fin.curItem, gov: (id) => keyedOf(s, 'govs')[id] || null };
  for (const seen of [viewersOf(coll, now, curLayer, profiles, ctx), wasSeen]) {
    if (seen === undefined || seen === null || seen === '*') continue;
    const known = new Set(seen);
    const list = next === '*' ? profiles.filter((x) => x && !isAdmin(x)).map((x) => x.id) : next;
    if (list.some((t) => !known.has(t) && !known.has(t.endsWith(PARTIAL) ? t.slice(0, -PARTIAL.length) : t))) return true;
  }
  return false;
}

// ---------------------------------------------------------------- tahmini bellek

const sizes = new WeakMap();

// Nesnenin tahmini bellek ayak izi. Nesneler degismez oldugu icin nesne basina bir kez hesaplanir. Cok noktali
// sekilde butun koordinatlari metne cevirmek yerine nokta sayisi carpilir (tek islemin ek maliyeti dusuk kalsin).
// Govde shared/move.js undoObjectBytes'ta: istemcinin silme onayi ayni olcuyu kullanir (v16 duzeltme R1-1).
function bytesOf(obj) {
  if (!obj || typeof obj !== 'object') return 16;
  let n = sizes.get(obj);
  if (n !== undefined) return n;
  n = undoObjectBytes(obj);
  sizes.set(obj, n);
  return n;
}

// Sonraki nesne oncekiyle ayni sekli (ayni geometri nesnesini) paylasiyorsa sekil bir kez sayilir (v12 duzeltme M-2:
// toplu ad degisikligi ya da gorunurluk atamasi buyuk poligonlarin seklini iki kez sayip tek adim tavanini asiyordu)
const thinSizes = new WeakMap();
function bytesOfAfter(before, after) {
  if (!before || !after || typeof after !== 'object' || !after.geometry || after.geometry !== before.geometry) return bytesOf(after);
  const samePending = !isObj(after.pending) || (isObj(before.pending) && after.pending.geometry === before.pending.geometry);
  if (!samePending) return bytesOf(after);
  let n = thinSizes.get(after);
  if (n === undefined) {
    n = undoAfterBytes(before, after);
    thinSizes.set(after, n);
  }
  return n;
}

// Iki halde ayni nesne olan bolum, alt bolum ve liste satiri sayilmaz (putGov degismeyeni ayni nesne birakir): ya bugunku kartta
// yasar ya da onu degistiren sonraki adimda sayilir. Yoksa 200'den cok kartli komitede bir aylik tarih adimi tavani asip geri alinamazdi.
// Tarih adimindaki ikon da boyle olculur (SPEC-v46 O2: 2.000 ikmalsiz birlik); oteki ikon adimlari istemcinin tahminiyle (shared/move.js) ayni olcuyle
const textBytes = (v) => (v === undefined ? 0 : (JSON.stringify(v) || '').length * 2);
function pairBytes(b, v) {
  if (b === v) return 0;
  const lists = Array.isArray(b) && Array.isArray(v);
  if (!lists && !(isObj(b) && isObj(v))) return textBytes(b) + textBytes(v);
  let n = 64;
  for (const k of lists ? Array(Math.max(b.length, v.length)).keys() : new Set([...Object.keys(b), ...Object.keys(v)])) n += (lists ? 16 : k.length * 2 + 16) + pairBytes(b[k], v[k]);
  return n;
}

function stepBytes(step) {
  let n = 256;
  const dated = timeStep(step);
  const seen = new Set();
  for (const e of step.ents) {
    // rapor: onceki ve sonraki nesne tur gunlugunu ve animasyon kaydini paylasir (ops.js { ...report, applied })
    if (e.coll === 'battles' && e.before && e.after) n += Math.max(bytesOf(e.before), bytesOf(e.after)) + 256;
    else if ((e.coll === 'govs' || (dated && e.coll === 'items')) && e.before && e.after) n += 128 + pairBytes(e.before, e.after);
    else n += bytesOf(e.before) + bytesOfAfter(e.before, e.after);
    n += 64;
    n += hidBytes(e.hid);
    for (const see of [e.seeB, e.seeA]) if (Array.isArray(see) && !(e.coll === 'govs' && seen.has(see))) { n += see.length * 40; seen.add(see); } // kartlar listeyi paylasir (record)
  }
  for (const v of step.vals) n += 96 + (stable(v.before).length + stable(v.after).length) * 2;
  for (const g of step.signs || []) n += undoSignBytes(g);
  for (const l of step.links || []) n += undoLinkBytes(l);
  n += (step.rest || []).length * UNDO_REST_BYTES;
  for (const x of step.plays || []) n += 64 + x.members.length * 40;
  return n;
}

// ---------------------------------------------------------------- birlestirme (karar 7)

const MERGE_KINDS = new Set(['item:update', 'country:update', 'layer:update', 'palette:update', 'faction:update', 'unitType:update',
  'session:update', 'session:balance', 'faction:prisoners', 'items:move', // SPEC-v16 3.1: Kaydir basislari
  'gov:update']); // SPEC-v35 6: kart alanini yazarken ardisik kayitlar (hedef op.id)

// Yamanin alan kumesi, bir duzey derine: { style: { color } } -> 'style.color'. Gorunurluk tek alandir.
function fieldPaths(patch) {
  const out = [];
  for (const k of Object.keys(patch)) {
    const v = patch[k];
    if (isObj(v) && k !== 'visibility' && k !== 'geometry') for (const sub of Object.keys(v)) out.push(`${k}.${sub}`);
    else out.push(k);
  }
  return out.sort();
}

// Ayni varligin ayni alan kumesine giden guncellemeler ayni anahtari alir. Bos anahtar: birlesmez. Sekil ve konum
// (geometry) birlesmez: her surukleme ve her kose duzeltmesi kendi adimidir.
function mergeKeyOf(kind, op) {
  if (!MERGE_KINDS.has(kind) || !isObj(op)) return '';
  // SPEC-v16 3.1 (K-7, U-4): yalniz Kaydir dugmesi (nudge) birlesir; anahtar sirali kimliklerin kisa ozeti, uzun
  // listede de 600 karakteri asmaz. Ayni varlik kumesi ve zincir chains() ile ayrica dogrulanir.
  if (kind === 'items:move') return op.nudge === true ? nudgeMergeKey(op.ids) : '';
  let target = '';
  let paths;
  if (kind === 'faction:prisoners') {
    target = `${String(op.id)}>${String(op.factionId)}`;
    paths = ['count'];
  } else {
    if (!isObj(op.patch) && !isObj(op.set)) return '';
    paths = fieldPaths(isObj(op.patch) ? op.patch : {});
    if (isObj(op.set)) paths = [...paths, ...Object.keys(op.set)].sort(); // SPEC-v40 BR-01: gov:update alan duzeyi yazim
    // SPEC-v40 BR-09: her tarih ilerletme ayri adimdir (bir basis bir aylik ekonomi demek); yalniz kutuya yazarken olusan ara
    // degerler (typing) tek adimda birlesir
    if (kind === 'session:update' && paths.includes('settings.gameDate')) {
      if (op.typing !== true) return '';
      paths = [...paths, 'typing'];
    }
    if (kind === 'country:update') target = String(op.code || '').trim().toUpperCase();
    else if (kind !== 'session:update' && kind !== 'session:balance') target = String(op.id || '');
  }
  if (!paths.length || paths.length > 40 || paths.includes('geometry')) return '';
  const key = `${kind}|${target}|${paths.join(',')}`;
  return key.length > 600 ? '' : key;
}

// Yeni adim oncekinin tam devami mi: ayni varliklar ve her birinin "onceki" hali oncekinin "sonraki" hali
function chains(prev, step) {
  if (prev.ents.length !== step.ents.length || prev.vals.length !== step.vals.length) return false;
  if ((prev.links || []).length !== (step.links || []).length) return false;
  for (const l of step.links || []) {
    const p = prev.links.find((x) => x.id === l.id);
    if (!p || p.after !== l.before) return false;
  }
  for (const e of step.ents) {
    const p = prev.ents.find((x) => x.coll === e.coll && x.id === e.id);
    if (!p || p.after !== e.before) return false;
  }
  for (const v of step.vals) {
    const p = prev.vals.find((x) => x.coll === v.coll && x.id === v.id);
    if (!p || stable(p.after) !== stable(v.before)) return false;
  }
  return true;
}

// Etiket ipucu: yalniz konumu degisen nokta "tasindi", yalniz sekli degisen cizim "sekli degisti" (istemci etiketi kurar)
function hintOf(kind, op, ents) {
  if (kind !== 'item:update' || !isObj(op) || !isObj(op.patch)) return '';
  const keys = Object.keys(op.patch);
  if (!keys.length || !keys.every((k) => k === 'geometry' || k === 'radiusKm')) return '';
  const e = ents.find((x) => x.coll === 'items' && x.id === op.id);
  const g = e && e.after ? e.after.geometry : null;
  return keys.length === 1 && keys[0] === 'geometry' && g && g.type === 'Point' ? 'move' : 'shape';
}

// ---------------------------------------------------------------- adlar (atlanan varlik bildirimi)

const VAL_NAMES = {
  relations: ['Taraf ilişkisi', 'Party relation'],
  balance: ['Denge ayarı', 'Balance setting'],
  meta: ['Oturum adı', 'Session name'],
  settings: ['Oturum ayarı', 'Session setting'],
};
const SETTING_NAMES = { gameDate: ['Oyun tarihi', 'Game date'], conditions: ['Saat ve hava', 'Time and weather'], admin1: ['İl sınırları', 'Province borders'], borderBase: ['Sınır verisi', 'Border data'], fx: ['Kurlar', 'Exchange rates'],
  ties: ['Yaptırım ve anlaşmalar', 'Sanctions and agreements'], crises: ['Süren olaylar', 'Ongoing events'],
  pacts: ['Anlaşmalar ve kararlar', 'Agreements and decisions'], agenda: ['Yaklaşan işler', 'Upcoming tasks'] };
const COLL_NAMES = {
  items: ['Öğe', 'Item'], layers: ['Katman', 'Layer'], palette: ['Renk etiketi', 'Color tag'], factions: ['Taraf ordusu', 'Party army'],
  unitTypes: ['Birlik türü', 'Unit type'], battles: ['Çatışma raporu', 'Battle report'], countries: ['Ülke', 'Country'],
  lastSeen: ['Son bilinen konum', 'Last known position'], govs: ['Ülke durumu', 'Country status'],
};

function nameOf(coll, id, obj) {
  const clip = (x) => String(x || '').slice(0, 80);
  if (hasOwn(VAL_NAMES, coll)) {
    const pair = (coll === 'settings' && SETTING_NAMES[id]) || VAL_NAMES[coll];
    return { name: pair[0], nameEn: pair[1] };
  }
  const base = COLL_NAMES[coll] || ['Kayıt', 'Record'];
  const o = obj || {};
  if (coll === 'profiles') {
    const what = o.field === 'color' ? ['Girişin rengi', 'Sign-in color'] : o.field === 'displayName' ? ['Girişin adı', 'Sign-in name'] : ['Giriş', 'Sign-in'];
    return o.name ? { name: clip(`${what[0]}: ${o.name}`), nameEn: clip(`${what[1]}: ${o.nameEn}`) } : { name: what[0], nameEn: what[1], ...(o.count ? { count: o.count } : {}) };
  }
  if (coll === 'items') {
    const tr = o.title || o.titleEn;
    return tr ? { name: clip(tr), nameEn: clip(o.titleEn || o.title) } : { name: base[0], nameEn: base[1] };
  }
  if (coll === 'countries') {
    if (o.name || o.nameEn) return { name: clip(o.name || o.nameEn), nameEn: clip(o.nameEn || o.name) };
    const ne = countryNameOf(id);
    return { name: clip((ne && (ne.nameTr || ne.name)) || id), nameEn: clip((ne && (ne.name || ne.nameTr)) || id) };
  }
  if (coll === 'battles') return { name: base[0], nameEn: base[1] };
  if (coll === 'govs') {
    if (isItemOwner(id)) return { name: base[0], nameEn: base[1] };
    const ne = countryNameOf(id);
    return { name: clip(`${base[0]}: ${(ne && (ne.nameTr || ne.name)) || id}`), nameEn: clip(`${base[1]}: ${(ne && (ne.name || ne.nameTr)) || id}`) };
  }
  if (coll === 'lastSeen') {
    const v = isObj(o.view) ? o.view : {};
    const tr = v.title || v.titleEn;
    return tr ? { name: clip(`${base[0]}: ${tr}`), nameEn: clip(`${base[1]}: ${v.titleEn || v.title}`) } : { name: base[0], nameEn: base[1] };
  }
  const tr = o.name || o.nameEn;
  return tr ? { name: clip(tr), nameEn: clip(o.nameEn || o.name) } : { name: base[0], nameEn: base[1] };
}

// ---------------------------------------------------------------- uygulama (geri al / ileri al)

function currentOf(s) {
  const maps = new Map();
  return (coll, id) => {
    if (isKeyed(coll)) return keyedOf(s, coll)[id] || null;
    if (!maps.has(coll)) maps.set(coll, new Map((Array.isArray(s[coll]) ? s[coll] : []).map((x) => [x.id, x])));
    return maps.get(coll).get(id) || null;
  };
}

function currentVal(s, coll, id) {
  if (coll === 'relations') return isObj(s.relations) ? s.relations[id] : undefined;
  if (coll === 'settings') return isObj(s.settings) ? s.settings[id] : undefined;
  if (coll === 'balance') return normalizeBalance(s.balance)[id];
  return s[id] || '';
}

// SPEC-v40 E-08: tarih adimi kur tablosunu da oynatir. Tablo tek degerdir; bu arada oteki masa baska bir parayi degistirdiyse (kur
// girdi, yeni para kullanan ulke kurdu) adimin kendi satirlari yine doner. Butun tablo atlansaydi kur kaymis kalir, tarih yeniden
// ilerleyince ayni ay iki kez kayardi. Satir: kur, kurgusal para kaydi ve kartla acildi isareti, para kodu basina.
// Yalniz bu arada degisen satir atlanir (clash). Adimla acilip geri alindiktan sonra bir kartin kullandigi satir silinmez.
// Doner: { plan?: { e (ayni ya da cakisan satirlari cikarilmis adim degeri), to }, clash }
function mergeFx(s, step, now, e, A, B, plan) {
  const parts = (fx) => {
    const m = new Map();
    for (const [c, x] of Object.entries(isObj(fx) && isObj(fx.rates) ? fx.rates : {})) m.set(c, { rate: x });
    for (const x of isObj(fx) && Array.isArray(fx.custom) ? fx.custom : []) m.set(x.code, { ...m.get(x.code), custom: x });
    for (const c of isObj(fx) && Array.isArray(fx.auto) ? fx.auto : []) if (m.has(c)) m.get(c).auto = true;
    return m;
  };
  const build = (m) => {
    const list = [...m].filter(([, x]) => x);
    return normalizeFx({ rates: Object.fromEntries(list.filter(([, x]) => x.rate).map(([c, x]) => [c, x.rate])),
      custom: list.filter(([, x]) => x.custom).map(([, x]) => x.custom), auto: list.filter(([, x]) => x.auto).map(([c]) => c) }) || undefined;
  };
  const [cur, from, to] = [parts(now), parts(e[A]), parts(e[B])];
  const out = new Map(cur);
  let moved = false;
  let clash = false;
  for (const c of new Set([...from.keys(), ...to.keys()])) {
    if (stable(from.get(c)) === stable(to.get(c)) || stable(cur.get(c)) === stable(to.get(c))) continue;
    if (stable(cur.get(c)) !== stable(from.get(c))) {
      clash = true;
      for (const m of [from, to]) if (cur.has(c)) m.set(c, cur.get(c)); else m.delete(c);
      continue;
    }
    // adimin yazdigi kart kendi onceki haline doner; atlanan (arada degisen) ve baska kartlar yerinde kalir, paralarinin kuru da
    const used = !to.has(c) && step.kind !== 'fx:update' && Object.entries(isObj(s.govs) ? s.govs : {}).some(([id, g]) => isObj(g)
      && !plan.some((x) => x.e.coll === 'govs' && x.e.id === id) && (g.currency === c || (Array.isArray(g.loans) && g.loans.some((l) => isObj(l) && l.cur === c))));
    if (used) continue;
    if (to.has(c)) out.set(c, to.get(c)); else out.delete(c);
    moved = true;
  }
  if (!moved) return { clash };
  return { plan: { e: clash ? { ...e, [A]: build(from), [B]: build(to) } : e, to: build(out) }, clash };
}

// SPEC-v41 5.4: yaptirim ve anlasmalar tek ayardir (settings.ties); bu arada oteki masa baska bir bag ekledi ya da tarih ilerleyip
// buyukluk paylari (w) yenilendiyse adimin kendi baglari yine doner. Yalniz adimin koydugu ya da kaldirdigi bag, w sayilmadan.
// SPEC-v42: suren olaylar (settings.crises) da ayni kuralla, olayin kimligiyle; adimin baslattigi olay, bu arada tarih alsa (tarihsiz komite)
// ya da hedefi degisse de kalkar. Doner: mergeFx ile ayni
const BY_ID_LISTS = { crises: normalizeCrises, pacts: normalizePacts, agenda: normalizeAgenda }; // SPEC-v44: anlasma ve hatirlatma da
function mergeTies(now, e, A, B, keyOf = tieKey, clean = normalizeTies) {
  const map = (l) => new Map((Array.isArray(l) ? l : []).map((t) => [keyOf(t), t]));
  const bare = (t) => { if (!t) return ''; const { w: _w, ...x } = t; return stable(x); }; // eslint-disable-line no-unused-vars
  const [cur, from, to] = [map(now), map(e[A]), map(e[B])];
  const out = new Map(cur);
  let moved = false;
  let clash = false;
  for (const k of new Set([...from.keys(), ...to.keys()])) {
    if (bare(from.get(k)) === bare(to.get(k)) || bare(cur.get(k)) === bare(to.get(k))) continue;
    if (bare(cur.get(k)) !== bare(from.get(k)) && (keyOf === tieKey || to.has(k))) { clash = true; continue; }
    if (to.has(k)) out.set(k, to.get(k)); else out.delete(k);
    moved = true;
  }
  return moved ? { plan: { e, to: clean([...out.values()]) || undefined }, clash } : { clash };
}

// SPEC-v48 B1: esir defteri (faction.held) tarafin tek alanidir. Defter bu arada degistiyse (oteki masa baska bir birligi teslim aldi, esir
// yazdi ya da birakti) adimin yalniz kendi payi doner: ekledigi ya da dustugu sayi ve kendi birligi. Sayi eksiye ya da tavana inecekse, adimin
// birligi defterde o haliyle durmuyorsa (birakildi, geri dondu) ya da kalan 0 esir baska birligi defterden dusurecekse null: adim atlanir.
function heldShare(s, now, from, to) {
  const list = (v) => (Array.isArray(v) ? v : []);
  const by = (l, key) => new Map(list(l).map((x) => [x[key], x]));
  const [cur, a, b] = [by(now.held, 'factionId'), by(from.held, 'factionId'), by(to.held, 'factionId')];
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const [x, y] = [a.get(id) || { count: 0 }, b.get(id) || { count: 0 }];
    if (sameJson(x, y)) continue;
    const row = cur.get(id) || { factionId: id, count: 0 };
    const count = row.count + y.count - x.count;
    if (!(count >= 0 && count <= PRISONERS_MAX) || !s.factions.some((f) => f.id === id)) return null;
    const [units, was, next] = [row, x, y].map((r) => by(r.units, 'id'));
    for (const u of new Set([...was.keys(), ...next.keys()])) {
      if (sameJson(was.get(u), next.get(u))) continue;
      if (!sameJson(units.get(u), was.get(u))) return null;
      if (next.has(u)) units.set(u, next.get(u)); else units.delete(u);
    }
    if (!count && units.size) return null;
    const { units: _u, ...bare } = row; // eslint-disable-line no-unused-vars
    if (count) cur.set(id, { ...bare, count, ...(units.size ? { units: [...units.values()] } : {}) }); else cur.delete(id);
  }
  const { held: _h, ...rest } = now; // eslint-disable-line no-unused-vars
  return cur.size ? { ...rest, held: [...cur.values()] } : rest;
}
// Birakilan esirlerin katildigi birlik: iyilesenlerine adimin ekledigi sayi; o satir bu arada azaldiysa null
function recoverShare(now, from, to) {
  if (now.factionId !== from.factionId) return null;
  const keyOf = (x) => `${x.typeId}|${x.readyOn || ''}`;
  const by = (it) => new Map((Array.isArray(it.recovering) ? it.recovering : []).map((x) => [keyOf(x), x]));
  const [cur, a, b] = [by(now), by(from), by(to)];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const n = (m) => (m.has(k) ? m.get(k).count : 0);
    if (n(a) === n(b)) continue;
    const count = n(cur) + n(b) - n(a);
    if (count < 0) return null;
    if (count) cur.set(k, { ...(b.get(k) || a.get(k)), count }); else cur.delete(k);
  }
  const { recovering: _r, ...rest } = now; // eslint-disable-line no-unused-vars
  const rows = normalizeRecovering([...cur.values()]);
  const sum = (l) => l.reduce((n, x) => n + x.count, 0);
  if (sum(rows) !== sum([...cur.values()])) return null; // tavana takilan satir kisi kaybettirirdi
  return rows.length ? { ...rest, recovering: rows } : rest;
}
// Teslim alma ve birakma; catisma sonucunda (battle:apply) tarafin defteri. v49: tarafin adi, rengi, ulkesi arada degisse de kendi payi doner
function prisonerShare(s, step, e, now, A, B) {
  const battle = step.kind === 'battle:apply' && e.coll === 'factions';
  if (!battle && step.kind !== 'unit:surrender' && step.kind !== 'faction:prisoners') return null;
  const keys = changedKeys(e);
  if (e.coll === 'factions') return keys.length && keys.every((k) => k === 'held') ? heldShare(s, now, e[A], e[B]) : null;
  return keys.includes('recovering') && keys.every((k) => k === 'recovering' || k === 'updatedAt') ? recoverShare(now, e[A], e[B]) : null;
}

// Planlanan son durum: hangi kimlikler var olacak, ogeler ve ulkeler hangi nesneyle duracak
function finalView(s, plan, vplan, lplan = []) {
  const repl = { items: new Map(), countries: new Map(), govs: new Map(), factions: new Map(), layers: new Map(), palette: new Map() };
  const delta = new Map(); // coll -> Map(id -> var mi)
  for (const p of plan) {
    if (!delta.has(p.e.coll)) delta.set(p.e.coll, new Map());
    delta.get(p.e.coll).set(p.e.id, !!p.to);
    if (repl[p.e.coll]) repl[p.e.coll].set(p.e.id, p.to);
  }
  for (const p of lplan) repl.items.set(p.e.id, p.to); // ince bag kayitlari
  const idSets = new Map();
  const ids = (coll) => {
    if (!idSets.has(coll)) {
      const set = new Set(isKeyed(coll) ? Object.keys(keyedOf(s, coll)) : (Array.isArray(s[coll]) ? s[coll] : []).map((x) => x.id));
      for (const [id, on] of delta.get(coll) || []) { if (on) set.add(id); else set.delete(id); }
      idSets.set(coll, set);
    }
    return idSets.get(coll);
  };
  const walk = (coll, fn) => {
    const m = repl[coll];
    const cur = isKeyed(coll) ? Object.entries(keyedOf(s, coll)) : (Array.isArray(s[coll]) ? s[coll] : []).map((x) => [x.id, x]);
    const seen = new Set();
    for (const [id, x] of cur) {
      seen.add(id);
      const y = m.has(id) ? m.get(id) : x;
      if (y) fn(y);
    }
    for (const [id, y] of m) if (!seen.has(id) && y) fn(y);
  };
  let used = null;
  const usage = () => {
    if (used) return used;
    used = { layers: new Set(), palette: new Set(), factions: new Set(), unitTypes: new Set() };
    const refs = (x) => {
      if (x.layerId) used.layers.add(x.layerId);
      for (const id of paletteIdsOf(x)) used.palette.add(id);
      if (isObj(x.pending)) for (const id of paletteIdsOf(x.pending)) used.palette.add(id);
    };
    walk('items', (it) => {
      refs(it);
      if (it.factionId) used.factions.add(it.factionId);
      for (const k of ['forces', 'repairs', 'recovering']) for (const row of Array.isArray(it[k]) ? it[k] : []) if (row) used.unitTypes.add(row.typeId);
      // SPEC-v22: ucak gemisinin hava grubundaki turler
      for (const row of Array.isArray(it.forces) ? it.forces : []) for (const e of row && Array.isArray(row.embarked) ? row.embarked : []) if (e) used.unitTypes.add(e.typeId);
    });
    walk('countries', refs);
    // esir defteri: baska faction'in elindeki satir
    // v24: lejant bagi tarafin etiketini kullanir
    walk('factions', (f) => {
      for (const row of Array.isArray(f.held) ? f.held : []) {
        if (!row) continue;
        used.factions.add(row.factionId);
        for (const it of row.units || []) for (const k of ['forces', 'repairs', 'recovering']) for (const x of it[k] || []) { used.unitTypes.add(x.typeId); for (const e of x.embarked || []) used.unitTypes.add(e.typeId); } // SPEC-v47 C1
      }
      if (f.tagId) used.palette.add(f.tagId);
    });
    // iliskiler: planlanan son hal
    const rel = { ...(isObj(s.relations) ? s.relations : {}) };
    for (const v of vplan) {
      if (v.e.coll !== 'relations') continue;
      if (v.to === undefined) delete rel[v.e.id]; else rel[v.e.id] = v.to;
    }
    for (const key of Object.keys(rel)) for (const id of key.split('|')) used.factions.add(id);
    return used;
  };
  // son durumdaki katman nesnesi (gorunurluk denetimi, G-1)
  const curLayer = layerLookup(s.layers);
  const layer = (id) => (repl.layers.has(id) ? repl.layers.get(id) || null : curLayer(id));
  // son durumdaki oge nesnesi (v19 son bilinen konum: isaretin sahibi o an ikonu istihbaratla goruyor mu)
  const now = currentOf(s);
  const curItem = (id) => now('items', id);
  const item = (id) => (repl.items.has(id) ? repl.items.get(id) || null : curItem(id));
  // v24: son durumdaki taraf ve renk etiketi (lejant bagi)
  const curOne = (coll, id) => (repl[coll].has(id) ? repl[coll].get(id) || null : (Array.isArray(s[coll]) ? s[coll].find((x) => x.id === id) : null) || null);
  const faction = (id) => curOne('factions', id);
  const tag = (id) => curOne('palette', id);
  // SPEC-v25: son durumdaki butun ogeler (bugunku sirayla, geri gelenler sonda) ve komutanliga bagli duranlar
  const items = () => { const out = []; walk('items', (x) => out.push(x)); return out; };
  const countries = () => { // [kod, kayit]
    const m = repl.countries;
    return [...new Set([...Object.keys(keyedOf(s, 'countries')), ...m.keys()])].map((c) => [c, m.has(c) ? m.get(c) : keyedOf(s, 'countries')[c]]).filter(([, x]) => x);
  };
  let kids = null;
  const linkedTo = (id) => {
    if (!kids) {
      kids = new Map();
      walk('items', (x) => {
        const to = linkIdOf(x);
        if (!to) return;
        if (!kids.has(to)) kids.set(to, []);
        kids.get(to).push(x);
      });
    }
    return kids.get(id) || [];
  };
  // SPEC-v35: son durumdaki hukumet karti (geri al gizlilik kurali, kart ve tesis rakamlari)
  const gov = (id) => (repl.govs.has(id) ? repl.govs.get(id) || null : (hasOwn(keyedOf(s, 'govs'), id) ? keyedOf(s, 'govs')[id] : null));
  return {
    ids, usage, layer, item, faction, tag, items, countries, linkedTo, curItem, gov,
    linkOk: (x) => linkOk(x, item), // 9.5
    put(id, x) { repl.items.set(id, x); kids = null; }, // plandan cikan ya da bagi dusen kayit (checkLinks)
  };
}

// ---------------------------------------------------------------- komutanlik baglari (SPEC-v25 9.5, 9.6, 9.7)

// 9.6: komutanlik olmaktan cikacak, silinecek ya da tarafi degisecek kayda son halde bagli kalan ogeler (baglari kopardi): null ya
// da atlama nedeni. Adim disindakiler sonradan baglanmistir (linked: sayisi). Yalniz adimin kendi atlanan ogesi kaldiysa kayit
// onun yuzunden atlanir ve ayrica bildirilmez (dep).
function strandedBy(p, step, fin) {
  if (p.e.coll !== 'items' || !isCommand(p.now)) return null;
  if (isCommand(p.to) && p.to.factionId === p.now.factionId) return null;
  const kids = fin.linkedTo(p.e.id).filter((x) => !isCommand(p.to) || !x.factionId || x.factionId !== p.to.factionId);
  if (!kids.length) return null;
  const own = new Set([...step.ents, ...(step.links || [])].map((e) => e.id));
  const linked = kids.filter((x) => !own.has(x.id)).length;
  return linked ? { why: 'inUse', linked } : { why: 'inUse', dep: true };
}

// 9.7: kuran ya da kaldiran adimin komutanlik kaydi (komutanlik olma hali degisen oge)
const COMMAND_ROOT_KINDS = new Set(['command:create', 'command:dissolve']);
function commandRootSkip(step, skipped) {
  if (!COMMAND_ROOT_KINDS.has(step.kind)) return null;
  return skipped.find(({ e, link }) => !link && e.coll === 'items' && isCommand(e.before) !== isCommand(e.after)) || null;
}

// Planlanan yazimin baglari son halde gecerli mi (9.5)? Gecersizse: ince kayit ve yalniz bagi degistiren command:* kaydi 'changed'
// ile atlanir, bugunku bag kalir; baska masanin sonradan verdigi bagi bozacak tam kayit da atlanir. Oteki tam kayitta bag
// dusurulup yazilir (p.lost). Plan disi ogenin bagi bozulacaksa (alti uzamis komutanlik) sorumlu kayit bulunur.
// out: plandan cikan kayitlar. Doner: plan degisti mi.
function checkLinks(step, A, plan, lplan, fin, skipped, out) {
  let dropped = false;
  const skipThin = (p) => {
    skipped.push({ e: { coll: 'items', id: p.e.id, [A]: p.now }, why: 'changed', link: true });
    out.add(p);
    fin.put(p.e.id, p.now);
    dropped = true;
  };
  const skipFull = (p, why, linked) => {
    skipped.push({ e: p.e, why, ...(linked ? { linked } : {}) });
    out.add(p);
    fin.put(p.e.id, p.now);
    dropped = true;
  };
  const cut = (p) => {
    const keys = p.e.before && p.e.after ? changedKeys(p.e) : [];
    const alone = isCommandStep(step) && keys.includes('commandId') && keys.every((k) => k === 'commandId' || k === 'updatedAt');
    const later = p.free && p.free.includes('commandId') && linkIdOf(p.now) !== linkIdOf(p.e[A]);
    if (alone || later) { skipFull(p, 'changed'); return; }
    p.to = withLink(p.to, '');
    p.lost = true;
    fin.put(p.e.id, p.to);
    dropped = true;
  };
  const rows = plan.filter((p) => p.e.coll === 'items');
  if (!rows.length && !lplan.length) return false;
  for (const p of lplan) if (p.to !== p.now && !fin.linkOk(p.to)) skipThin(p);
  for (const p of rows) if (p.to && linkIdOf(p.to) && !fin.linkOk(p.to)) cut(p);
  if (dropped) return true;
  const final = fin.items();
  const next = pruneLinks(final);
  if (next === final) return false;
  const thin = new Map(lplan.map((p) => [p.e.id, p]));
  const full = new Map(rows.map((p) => [p.e.id, p]));
  final.forEach((it, i) => {
    if (next[i] === it || dropped) return;
    const was = fin.curItem(it.id);
    if (was && linkIdOf(was) === linkIdOf(it) && !linkOk(was, fin.curItem)) return; // bugun de gecersiz: bu adimin isi degil
    const seen = new Set();
    const line = []; // ogeden koke
    for (let x = it; x && !seen.has(x.id); x = fin.item(linkIdOf(x))) { seen.add(x.id); line.push(x.id, linkIdOf(x)); }
    for (const id of line) {
      const p = thin.get(id);
      if (p && p.to !== p.now) { skipThin(p); return; }
      const f = full.get(id);
      if (f && f.to && linkIdOf(f.to) && linkIdOf(f.to) !== linkIdOf(f.now)) { cut(f); return; }
    }
    for (const id of line) if (full.has(id)) { skipFull(full.get(id), 'changed'); return; }
    for (const p of rows) skipFull(p, 'changed');
    for (const p of lplan) skipThin(p);
  });
  return dropped;
}

// v24 (E3): adim bir tarafin etiketini herkese acik yapiyorsa (geri getiriyor ya da yeniden aciyor) sahibi de o etiketle
// duruyor olmali; silinmis tarafin adi geri almayla lejanta donmez.
function ownerlessTag(p, step, dir, fin) {
  if (p.e.coll !== 'palette' || !p.to || p.to.public !== true || (p.now && p.now.public === true)) return '';
  const B = dir === 'undo' ? 'before' : 'after';
  const owners = step.ents.filter((e) => e.coll === 'factions' && e[B] && e[B].tagId === p.e.id);
  if (!owners.length) return '';
  return owners.some((e) => { const f = fin.faction(e.id); return f && f.tagId === p.e.id; }) ? '' : 'missing';
}

// v24 duzeltme S-1: yazilan ordunun bugunku lejant etiketinde degisecek alanlar { tag, name?, color? } ya da null. Etiketin
// alani ordunun SIMDIKI degerini tasiyorsa izler; Renkler'de elle verilmis ad ya da renk yeni istir, ezilmez.
function tagFollow(p, fin) {
  if (p.e.coll !== 'factions' || !p.to || !p.now || !p.to.tagId) return null;
  const tag = fin.tag(p.to.tagId);
  if (!tag || tag.public !== true) return null;
  const out = { tag };
  if (p.to.name !== p.now.name && tag.name === p.now.name) out.name = p.to.name;
  if (p.to.color !== p.now.color && tag.color === p.now.color) out.color = p.to.color;
  return out.name !== undefined || out.color !== undefined ? out : null;
}

// v24 duzeltme S-1: geri konan ad, hic lejanta yazilmamissa (lejant hamleden SONRA acildi) geri alma onu butun delegelere
// acardi: taraf kaydi 'widened' ile atlanir (G-1 ile ayni kural). Adim o adi tasiyan herkese acik etiketi biliyorsa ad
// zaten lejanttaydi.
function tagWidens(p, step, dir, fin) {
  const f = tagFollow(p, fin);
  if (!f || f.name === undefined) return '';
  const B = dir === 'undo' ? 'before' : 'after';
  const known = step.ents.some((e) => e.coll === 'palette' && e[B] && e[B].public === true && e[B].name === f.name);
  return known ? '' : 'widened';
}

// Yazimdan sonra etiketi ordusuyla esitler. Adimin etiket kaydi yazilmadiysa (etiket arada kapanip yeniden acilmis) yenisi
// adima eklenir: sonraki ileri/geri alma da onu tasir. Doner: adima eklenecek kayitlar
function syncStepTags(s, plan, dir, fin, r) {
  const A = dir === 'undo' ? 'after' : 'before';
  const B = dir === 'undo' ? 'before' : 'after';
  const added = [];
  for (const p of plan) {
    const f = tagFollow(p, fin);
    if (!f) continue;
    const next = { ...f.tag };
    if (f.name !== undefined) { next.name = f.name; next.nameEn = ''; }
    if (f.color !== undefined) next.color = f.color;
    const index = s.palette.findIndex((c) => c.id === f.tag.id);
    s.palette = s.palette.map((c, i) => (i === index ? next : c));
    r.changed.palette.add(next.id);
    added.push({ coll: 'palette', id: next.id, [A]: f.tag, [B]: next, index });
  }
  return added;
}

// v24 duzeltme S-3, S-2: ikon ve ondan kalan son bilinen konum isareti birlikte geri/ileri alinir: biri atlanirsa oteki de.
// Otekiler etkilenmez (cok ikonlu adimda tek ikon butun adimi kilitlemesin).
// SPEC-v25 9.4: "kendi tarafina goster" yazabilen dort islem
const REVEAL_KINDS = new Set(['command:create', 'command:assign', 'unit:split', 'unit:merge']);
const MARK_BOUND_KINDS = new Set(['party:joinVisibility', 'intel:conceal', 'items:bulkUpdate', ...REVEAL_KINDS]);
function markPartner(p, step, skipped) {
  if (!MARK_BOUND_KINDS.has(step.kind)) return '';
  const itemOf = (e) => (e.coll === 'items' ? e.id : e.coll === 'lastSeen' ? (e.before || e.after || {}).itemId : '');
  const mine = itemOf(p.e);
  const hit = mine ? skipped.find(({ e, link }) => !link && e.coll !== p.e.coll && itemOf(e) === mine) : null;
  return hit ? hit.why : '';
}

// SPEC-v25 9.4: acilisin hesaplandigi taraflar [{ id, parties }] ya da null. Gosterilen kayit: reveal isteginde gorunurlugu, guc
// listesi ya da istihbarat listesi degisen (ya da o istekle dogan) oge. Yeni dogan komutanligin ozel gorunurlugu de taraf
// girislerinden kurulur (5.6): ileri al onu baska tarafa gecmis girise dogurmasin.
const REVEAL_FIELDS = ['visibility', 'forcesFor', 'intel', 'intelInherit'];
function revealDeps(kind, op, ents, s) {
  if (!REVEAL_KINDS.has(kind) && !(kind === 'items:bulkUpdate' && isObj(op) && isObj(op.reveal))) return null;
  const asked = isObj(op) && isObj(op.reveal);
  const ids = new Set();
  for (const e of ents) {
    if (e.coll !== 'items') continue;
    const x = e.after || e.before;
    const opens = e.before && e.after ? asked && REVEAL_FIELDS.some((k) => !sameJson(e.before[k], e.after[k]))
      : asked || (kind === 'command:create' && !e.before && normalizeVisibility(x.visibility).mode === 'custom');
    if (opens && x.factionId) ids.add(x.factionId);
  }
  const deps = (Array.isArray(s.factions) ? s.factions : []).filter((f) => ids.has(f.id)).map((f) => ({ id: f.id, parties: stable(f.parties ?? null) }));
  return deps.length ? deps : null;
}

// v19: geri konan son bilinen konum isaretinin sahiplerinden o an (planlanan son halde) ikonu istihbaratla goren kimlikler
// cikar; isareti yeniden acilis kendiliginden kaldirirdi. Kimse kalmazsa isaret geri konmaz ('changed').
function lastSeenOwners(to, fin) {
  const it = to && to.itemId ? fin.item(to.itemId) : null;
  const intel = it && isObj(it.intel) ? it.intel : null;
  if (!intel) return to;
  const out = dropLastSeenParties([to], intel);
  return out.length ? out[0] : null;
}

// SPEC-v35 1.1: devlet karti ancak son halde devlet olarak duran ogeye ait olabilir
const isStateItem = (x) => !!x && x.type === 'polygon' && x.kind === 'state';

// Kaldirilacak ya da devlet olmaktan cikacak ogenin hukumet karti son halde duruyor mu? (karti olmayan devlet olmaz; kart ve
// devlet ayni adimda gelir ve gider)
function govOrphan(p, fin) {
  if (p.e.coll !== 'items' || !isStateItem(p.now) || isStateItem(p.to)) return '';
  return fin.ids('govs').has(p.e.id) ? 'inUse' : '';
}

// Duzeltme K1: devlet silen (ya da kind'ini degistiren) adimin kart kaydi devletle birlikte uygulanir. Adimin ayni kimlikli oge
// kaydi atlandiysa ve oge son halde hala devletse kart da kaldirilmaz (ters yon: missingRef). gov:reset adiminda oge kaydi yoktur.
// Devleti yalniz aciga cikaran adim (bolmenin yayini: kart yayinla dogar, SPEC-v41 4.3) ogeyi devlet olarak birakir: kart tek basina kalkar.
function govBound(p, step, fin, skipped, dir) {
  if (p.e.coll !== 'govs' || p.to || !isItemOwner(p.e.id)) return '';
  const own = step.ents.find((e) => e.coll === 'items' && e.id === p.e.id);
  if (!own || isStateItem(own[dir === 'undo' ? 'before' : 'after']) || !isStateItem(fin.item(p.e.id))) return '';
  const hit = skipped.find(({ e }) => e.coll === 'items' && e.id === p.e.id);
  return hit ? hit.why : 'inUse';
}

// Geri konacak varlik artik olmayan bir seye isaret ediyor mu?
function missingRef(p, fin) {
  const { coll } = p.e;
  const x = p.to;
  if (coll === 'govs') return isItemOwner(p.e.id) && !isStateItem(fin.item(p.e.id)) ? 'missing' : '';
  if (coll !== 'items' && coll !== 'countries') return '';
  if (x.layerId && !fin.ids('layers').has(x.layerId)) return 'missing';
  const pal = [...paletteIdsOf(x), ...(isObj(x.pending) ? paletteIdsOf(x.pending) : [])];
  if (pal.some((id) => !fin.ids('palette').has(id))) return 'missing';
  if (coll === 'items') {
    if (x.factionId && !fin.ids('factions').has(x.factionId)) return 'missing';
    for (const k of ['forces', 'repairs', 'recovering']) {
      for (const row of Array.isArray(x[k]) ? x[k] : []) if (!row || !fin.ids('unitTypes').has(row.typeId)) return 'missing';
    }
    // SPEC-v22: gemideki hava grubunun turleri
    for (const row of Array.isArray(x.forces) ? x.forces : []) {
      for (const e of row && Array.isArray(row.embarked) ? row.embarked : []) if (!e || !fin.ids('unitTypes').has(e.typeId)) return 'missing';
    }
  }
  return '';
}

// Kaldirilacak varligi baska bir sey hala kullaniyor mu?
function inUse(p, fin) {
  const { coll, id } = p.e;
  if (coll === 'layers' || coll === 'palette' || coll === 'factions' || coll === 'unitTypes') return fin.usage()[coll].has(id) ? 'inUse' : '';
  return '';
}

// Yazmadan once yumusak baglar ayiklanir (ops.js pruneWarRefs ile ayni kural): istihbarat ve taraf listeleri artik
// olmayan profile ya da gruba, esir defteri artik olmayan faction'a isaret etmez. Rapor: simdiki kayit animasyon
// kaydini yitirdiyse (eski raporlarda atilir) geri konan da tasimaz. Degisiklik yoksa ayni nesne doner.
function fit(coll, to, now, s, fin) {
  if (coll === 'battles') {
    if (now && !now.replay && to.replay) { const { replay, ...rest } = to; return rest; }
    return to;
  }
  if (coll === 'lastSeen') {
    // isaret artik olmayan profile ya da gruba ait olmaz; o an ikonu istihbaratla goren sahip de cikar (lastSeenOwners)
    const pids = new Set((s.profiles || []).map((x) => x.id));
    const gids = new Set((s.groups || []).map((x) => x.id));
    const gone = { profiles: to.for.profiles.filter((x) => !pids.has(x)), groups: to.for.groups.filter((x) => !gids.has(x)) };
    const kept = dropLastSeenParties([to], gone);
    // sahipsiz kalan isaret yazilmaz: eklemede hicbir sey olmaz, degisiklikte simdiki isaret aynen kalir
    return (kept.length ? lastSeenOwners(kept[0], fin) : null) || now;
  }
  if (coll !== 'items' && coll !== 'factions' && coll !== 'govs') return to;
  const pids = new Set((s.profiles || []).map((x) => x.id));
  const gids = new Set((s.groups || []).map((x) => x.id));
  const prune = (v) => {
    if (!isObj(v)) return v;
    const profiles = (Array.isArray(v.profiles) ? v.profiles : []).filter((x) => pids.has(x));
    const groups = (Array.isArray(v.groups) ? v.groups : []).filter((x) => gids.has(x));
    if (profiles.length === (v.profiles || []).length && groups.length === (v.groups || []).length) return v;
    return profiles.length || groups.length ? { ...v, profiles, groups } : null;
  };
  if (coll === 'govs') {
    const delegation = prune(to.delegation); // arada silinen giris ve kabine delegasyona donmez
    if (delegation === to.delegation) return to;
    return normalizeGov({ ...withoutFields(to, ['delegation']), ...(delegation ? { delegation } : {}) }, to.id);
  }
  if (coll === 'items') {
    const intel = prune(to.intel);
    const exact = prune(to.forcesFor); // SPEC-v25 1.5: gizli gucun kesin sayisini gorenler, intel ile ayni yerde
    if (intel === to.intel && exact === to.forcesFor) return to;
    const next = { ...to };
    if (intel) next.intel = intel;
    else if (intel !== to.intel) { delete next.intel; delete next.intelNotes; delete next.intelInherit; }
    if (exact) next.forcesFor = exact; else delete next.forcesFor;
    return next;
  }
  let next = to;
  // v24 duzeltme S-4 (E17): arada Kriz Masasi yapilan kimlik geri almayla yeniden tarafin girisi olmaz. Simdiki kayitta zaten
  // duran (v23) kimlige dokunulmaz: ilgisiz bir geri alma onu silmesin
  const held = new Set(now && isObj(now.parties) && Array.isArray(now.parties.profiles) ? now.parties.profiles : []);
  for (const x of s.profiles || []) if (isAdmin(x) && !held.has(x.id)) pids.delete(x.id);
  // v24: lejant bagi olmayan ya da herkese acik olmayan etikete isaret etmez; ordu yine de geri gelir
  const tag = to.tagId ? fin.tag(to.tagId) : null;
  if (to.tagId && !(tag && tag.public === true)) next = withoutFields(next, ['tagId']);
  if (isObj(to.parties)) {
    const parties = prune(to.parties);
    if (parties !== to.parties) {
      next = { ...next };
      if (parties) next.parties = parties; else delete next.parties;
    }
  }
  if (Array.isArray(to.held)) {
    const fids = fin.ids('factions');
    const held = to.held.filter((x) => x && fids.has(x.factionId));
    if (held.length !== to.held.length) {
      next = { ...next };
      if (held.length) next.held = held; else delete next.held;
    }
  }
  return next;
}

// Bolunmez adimlar: ya tumu geri/ileri alinir ya hicbiri (M-1)
const ATOMIC_KINDS = new Set(['battle:apply']);
// v19: istihbarat acilisi ve geri alinisi son bilinen konum isaretleriyle birlikte bolunmez (ikon atlanirsa isaret de)
ATOMIC_KINDS.add('intel:reveal');
ATOMIC_KINDS.add('intel:conceal');
// SPEC-v41: ulke karti bu arada degisse de yalniz kendi payi donen adimlar (server/undo-gov.js): savas, takviye, oyun tarihi
// ve elle isleme (kartlar birbirine faiz, anapara ve goc gecirir: biri atlansa para iki kez sayilirdi), tarafin bagi (ordu tabani, delegasyon)
const timeStep = (step) => step.kind === 'gov:settle' || step.vals.some((v) => v.coll === 'settings' && v.id === 'gameDate');
// SPEC-v42: kurulumun oteki kartlara yazdigi iliski satirlari ve tarafin girisleriyle degisen delegasyon da yalniz kendi payiyla doner
// v49: elle yazilan kasa hareketi ve borc kalemi de (gov:ledger, gov:loan): odeme gibi kasaya tutar ekler, arada oteki masanin yazdigi tutar kalir
const SHARE_KINDS = new Set(['battle:apply', 'unit:reinforce', 'gov:pay', 'gov:aid', 'gov:setup', 'gov:crisis', 'gov:ledger', 'gov:loan']);
const takesShare = (step, e) => SHARE_KINDS.has(step.kind) || timeStep(step) || partyOnly(e.before, e.after);
// v50 kol D: katilan ulkenin karti katilim adiminda yoktur (degismez); birlesik kart onun o gunku halini tasir. Adim kartin katilimdan onceki
// ozetini tutar (step.joins: [{ id, h }]; kalan ulke adimda yoksa o da). Ileri alirken kart bu arada degistiyse ya da haritadaki bir ulke ona
// yeni borclandiysa adim atlanir: birlesik kart o parayi bilmez, para dogar ya da yok olurdu, kalan ulke kendine borclu kalirdi (SPEC-v41 5.4)
const JOIN_LOOSE = ['updatedAt', 'delegation', 'track', 'settledThrough']; // geri alinca haritaya donen kartin gunu bugune cekilir (startCard)
export function joinMark(card) {
  if (!isObj(card)) return '-';
  const rest = withoutFields(card, JOIN_LOOSE);
  if (isObj(rest.model) && 'since' in rest.model) rest.model = withoutFields(rest.model, ['since']);
  return crypto.createHash('sha1').update(stable(rest)).digest('base64').slice(0, 12);
}
const owedTo = (list, id) => list.flatMap(([gid, c]) => (isObj(c) && Array.isArray(c.loans) ? c.loans.filter((l) => isObj(l) && l.lender === id).map((l) => `${gid} ${l.k}`) : []));
function joinStale(s, step, cur) {
  const out = [];
  for (const x of step.joins || []) {
    const now = cur('govs', x.id);
    const had = new Set(owedTo(step.ents.filter((e) => e.coll === 'govs').map((e) => [e.id, e.before]), x.id));
    const lent = owedTo(Object.entries(keyedOf(s, 'govs')).filter(([id]) => id !== x.id && !offMap(s, id)), x.id).some((k) => !had.has(k));
    if (joinMark(now) !== x.h || lent) out.push({ e: { coll: 'govs', id: x.id, before: now, after: now }, why: 'changed' });
  }
  return out;
}
// Ulkeler arasi ya da takviye icin odenen para: iki uc da haritada olan ulkedir. Biri bu arada birlesip kalktiysa kasasi artik kalan ulkededir, donmus
// karta yazilan geri odeme haritada para cogaltir ya da yok ederdi
const PAID_KINDS = new Set(['gov:pay', 'gov:loan', 'unit:reinforce']);
const paidGone = (s, step, e) => e.coll === 'govs' && PAID_KINDS.has(step.kind) && step.ents.length > 1 && offMap(s, e.id);
// SPEC-v42 2.4: delegasyon, geri alinmayan islemlerle de degisir (taraf ekleme, giris silme). Adim ona dokunmadiysa arada degisen delegasyon
// catisma degildir ve bugunku haliyle kalir; kartin dogusunu geri almak da ona takilmaz
const delegationFree = (e) => e.coll === 'govs' && (!e.before || (!!e.after && sameJson(e.before.delegation, e.after.delegation)));
// v24 duzeltme S-2: tarafin butun acilislarini kapatan adim ikon ikon bagimsizdir (eskiden ayri adimlardi)
const isAtomic = (step) => (ATOMIC_KINDS.has(step.kind)
  && !(step.kind === 'intel:conceal' && step.ents.filter((e) => e.coll === 'items').length > 1))
  // SPEC-v41 4.3: yayin ulke durumu da paylastirdiysa: yalniz bir kart donseydi nufus ve para iki kez sayilir, yeniden yayin payi bir daha alirdi
  || (step.kind === 'publish:linked' && step.ents.some((e) => e.coll === 'govs'))
  // SPEC-v46 2: topragi oynatan her adim (elle sinir, devlet cizme ve silme, sifirlama, katmani acma): kartlar haritayla birlikte doner
  || step.ents.some((e) => e.coll === 'govs' && !sameJson(e.before && e.before.land, e.after && e.after.land));
ATOMIC_KINDS.add('items:move'); // SPEC-v16 3.1: coklu tasimada grup sekli bolunmez
// SPEC-v25 9.1: birlik sayisi bolunmez (bir parcasi geri alinamayan bolme birim cogaltirdi); ince bag kayitlari ayrica atlanir
for (const k of ['unit:split', 'unit:merge', 'unit:reinforce', 'command:setFaction']) ATOMIC_KINDS.add(k);
ATOMIC_KINDS.add('party:legend'); // v24: etiket ve lejant bagi birlikte (etiket kullanimdaysa bag da dusmez)
// SPEC-v29 4.1: toprak islemi (Toprak aktar, Bol, Birlestir, Il aktar) bolunmez: veren ve alan ayri ayri atlanirsa toprak
// ust uste biner ya da bosta kalirdi, il sahibi eski sinirla kalirdi
ATOMIC_KINDS.add('country:batch');
for (const k of ['unit:surrender', 'faction:prisoners']) ATOMIC_KINDS.add(k); // SPEC-v47 C1: birlik ve esir sayisi birlikte doner
for (const k of ['gov:share', 'gov:join']) ATOMIC_KINDS.add(k); // SPEC-v41 4: iki kartin toplami korunur
ATOMIC_KINDS.add('agenda:move'); // SPEC-v44 2.2: ikon eski yerine donemiyorsa hatirlatma da geri gelmez
ATOMIC_KINDS.add('gov:crisis'); // SPEC-v42 1: goc dalgasinda kisi iki kez sayilmasin ya da kaybolmasin

// v24 (E4): kok taraf kaydidir. Tek tuk elle boyanmis ikon atlanabilir; taraf kaydi atlanirsa onun ikonlari ve lejant etiketi
// de atlanir ("ordu yeni renkte, ikonlar eski renkte" hali dogmaz).
// v49 F-6: tarafla birlikte boyanan ulkede taraf yazmaz, baglari renktir.
const dyedWith = (x, f) => !(x.before || x.after || {}).factionId && ['before', 'after'].every((k) => f[k] && x[k]
  && [x[k].style, (x[k].pending || {}).style].some((s) => s && normalizeHex(s.color) === normalizeHex(f[k].color)));
const ROOTED_KINDS = new Set(['party:update', 'party:link', 'faction:update']);
function rootSkipped(p, step, skipped) {
  if (p.e.coll === 'govs' && skipped.length) {
    // ordu tabani bagla birlikte doner; tarih adiminda borclu ve alacakli birlikte (biri kalirsa faiz ve anapara iki kez sayilirdi)
    const hit = partyOnly(p.e.before, p.e.after) ? skipped[0]
      : timeStep(step) ? skipped.find(({ e }) => e.coll === 'govs' && lentWith(p.e, e)) : null;
    if (hit) return hit.why;
  }
  if (!ROOTED_KINDS.has(step.kind) || !['items', 'palette', 'countries'].includes(p.e.coll)) return '';
  const hit = skipped.find(({ e }) => e.coll === 'factions' && (p.e.coll !== 'palette'
    ? [p.e.before, p.e.after].some((x) => x && x.factionId === e.id) || dyedWith(p.e, e)
    : [e.before, e.after].some((x) => x && x.tagId === p.e.id)));
  return hit ? hit.why : '';
}

const sameColor = (a, b) => a === b || (!!normalizeHex(a) && normalizeHex(a) === normalizeHex(b));
const enAt = (e, end) => (e.en || ['', ''])[end === 'before' ? 0 : 1]; // ad kaydinin Ingilizce ucu

// Adimin girisleri: { plan: [{ e, p, done }], skipped: [{ e, why }] }. Giris Kriz Masasi yapilmis, taraftan ayrilmis ya da arada
// baska orduya baglanmissa girise hic dokunulmaz (giris basina tek bildirim; silinenler tek satirda sayiyla). Alani beklenen
// degilse yalniz o alan atlanir (ad ve renk ayri); zaten hedef haldeyse (done) yazilmaz, bildirilmez, adimda kalir. Yazilan
// yalniz ad ve renktir: kimseye yetki ya da yeni bilgi acmaz.
function planSigns(s, step, A, B) {
  const plan = [];
  const skipped = [];
  const away = new Set();
  const army = (s.factions || []).find((f) => f.id === step.target);
  const linked = new Set(army && isObj(army.parties) && Array.isArray(army.parties.profiles) ? army.parties.profiles : []);
  const by = new Map((s.profiles || []).map((p) => [p.id, p]));
  const gone = new Set();
  for (const e of step.signs || []) {
    const p = by.get(e.id);
    if (!p) {
      gone.add(e.id);
      continue;
    }
    const [tr, en] = [p.displayName || '', p.displayNameEn || ''];
    const skip = (why, field) => skipped.push({ e: { coll: 'profiles', id: e.id, [A]: { name: tr || en, nameEn: en || tr, field } }, why });
    const why = isAdmin(p) ? 'signInStaff' : !linked.has(p.id) ? 'signInLeft'
      : otherArmies(s, p.id, step.target).some((id) => !(e.with || []).includes(id)) ? 'signInMoved' : '';
    if (why) {
      if (!away.has(e.id)) skip(why, '');
      away.add(e.id);
      continue;
    }
    const at = (end) => (e.field === 'color' ? sameColor(p.color || '', e[end]) : tr === e[end] && en === enAt(e, end));
    if (at(A)) plan.push({ e, p });
    else if (at(B)) plan.push({ e, p, done: true });
    else skip('changed', e.field);
  }
  if (gone.size) skipped.push({ e: { coll: 'profiles', id: '', [A]: { count: gone.size } }, why: 'signInGone' });
  return { plan, skipped };
}

// Planlanan alanlari yazar: profil yenisiyle degisir, oteki alanlari (sifre ozeti, rol, kabine) bugunku haliyle kalir
function writeSigns(s, plan, B, r) {
  const next = new Map();
  for (const { e, p, done } of plan) {
    if (done) continue;
    const to = next.get(e.id) || { ...p };
    if (e.field === 'color') {
      if (e[B]) to.color = e[B]; else delete to.color;
    } else {
      to.displayName = e[B];
      to.displayNameEn = enAt(e, B);
    }
    next.set(e.id, to);
  }
  if (!next.size) return;
  s.profiles = s.profiles.map((p) => next.get(p.id) || p);
  for (const id of next.keys()) r.changed.profiles.add(id);
}

// Taraflarin girislerini degistiren adim
const movesPeople = (step) => !step.kind.startsWith('gov:') && step.ents.some((e) => e.coll === 'factions' && e.before && e.after);
// SPEC-v42 2.4: kurulumun ve "kim oynuyor" adiminin dokundugu delegasyonlardaki taraflar ve girisleri (kayit ve her geri/ileri alma aninda)
function notePlays(s, step) {
  if (step.kind !== 'gov:setup' && step.kind !== 'gov:player') return;
  const held = new Set(step.ents.filter((e) => e.coll === 'govs').flatMap((e) => [e.before, e.after]).flatMap((c) => (c && c.delegation ? c.delegation.profiles : [])));
  const plays = held.size ? partiesOf(s).filter((x) => x.faction && x.members.length && x.members.every((id) => held.has(id))).map((x) => ({ id: x.id, members: x.members })) : [];
  if (plays.length) step.plays = plays; else delete step.plays;
}

// v49: lejant satirini acan adimin etiketi ordunun adini ve rengini kendiliginden izler (server/ops-party.js): arada ordunun adi ya da rengi
// degistiyse etiket o yuzden degismistir, elle degil. Ad ve renk ordununkiyse satir yine kalkar
function legendTag(s, step, e, now, A, B) {
  if (step.kind !== 'party:legend' || e.coll !== 'palette' || !e[A] || e[B]) return false;
  const f = (s.factions || []).find((x) => x.tagId === e.id);
  const own = ['name', 'nameEn', 'color'];
  return !!f && now.name === f.name && now.color === f.color && !sameJson(now, e[A]) && sameJson(withoutFields(now, own), withoutFields(e[A], own));
}

// Adimi oturuma uygular; r: applyOp'un sonuc nesnesi (changed, broad). Doner: { applied, skipped: [{ e, why }] }.
// dir 'undo': beklenen simdiki hal "after", yazilan "before"; 'redo': tersi.
// hand: ulke -> kasasina bugune dek elle yazilan toplam (createHistory note). cash: ulke -> kasaya yazan duran islemler
// (SPEC-v50, server/undo-cash.js). gone: yaratan adimi geri alinmis borc kalemleri ("ulke kalem")
// book: komitenin renk baglari, view: taraflarin adimdan onceki renkleri (undo-tone.js)
function applyStep(s, step, dir, r, hand = new Map(), cash = new Map(), gone = new Set(), book = newBook(), view = viewOf(book, s.factions)) {
  const turned = new Map(); // kart kaydi -> adimdan sonraki liste
  const A = dir === 'undo' ? 'after' : 'before';
  const B = dir === 'undo' ? 'before' : 'after';
  let skipped = [];
  const cur = currentOf(s);
  const was = { ...s };
  let plan = [];
  // G-2: istihbarat adimi faction'in o anki taraflarina gore kuruldu; taraflar arada degistiyse ikon kimseye acilmaz.
  // Y-1: yalniz acan yon atlanir (intelOpens); acilisi geri almak ikonu gizler, kimseye bir sey acmaz.
  const partiesMoved = (step.deps || []).some((d) => {
    const f = cur('factions', d.id);
    return !f || stable(f.parties ?? null) !== d.parties;
  });
  const whole = isAtomic(step) || step.kind === 'gov:join' || step.ents.filter((e) => e.coll === 'govs').length > 1; // devir, birlesme
  const stale = dir === 'redo' ? joinStale(s, step, cur) : [];
  skipped.push(...stale);
  const torn = new Set(); // dosyadan donen adimda (undo-cut.js) kartin adimin dokunmadigi kismi bu arada degismis
  const lost = new Set(); // dosyadan donen ikonda adimin kendi alanlari da degismis (undo-pack.js)
  // v49: kaydin baska alani degismisse yalniz adimin alanlari doner; cakisma varsa atlanir. base: bugunku kayit
  const mergeOrSkip = (e, now) => {
    const to = now && e[A] && e[B] && !lost.has(e) ? fieldMerge(e.coll, now, e[A], e[B]) : null;
    const card = to && e.coll === 'govs' ? normalizeGov(to, e.id) : to;
    // free: oteki masanin sonradan verdigi bagi bozacak yazim dusurulmez, adim atlanir (checkLinks "later")
    if (card) plan.push({ e, to: card, now, merged: true, ...(e.coll === 'items' ? { free: freeFields(step, e, now, A) } : {}) }); else skipped.push({ e, why: 'changed' });
  };
  const dyed = []; // tarafla birlikte boyananlar: asagida, tarafin kendisi yazilacaksa (undo-tone.js dyeStep)
  for (const e of step.ents) {
    if (dyes(step) && inked(e)) { dyed.push(e); continue; }
    const now = cur(e.coll, e.id);
    if (e.cut && now && e.coll === 'items') {
      const t = completeItem(e, now, looseItem(step), dir === 'undo');
      if (t) torn.add(e);
      if (t === 'own') lost.add(e);
    } else if (e.cut && now) {
      if (completeCut(e, now)) torn.add(e);
      for (const k of ['before', 'after']) e[k] = normalizeGov(e[k], e.id); // alan sirasi kayittaki gibi
    }
    if (inked(e) && (now || !e[A])) rebase(book, view, step, e, A, B, now);
    const { paid } = e; // yalniz dosyadan donen adimda
    delete e.paid;
    if (e.coll === 'govs') turned.set(e, turnCash(cash, e, dir === 'undo', now, whole && !takesShare(step, e)));
    // 1. gecis G-3: hedefi "isaret yok" olan son bilinen konum kaydi, isaret baska sekmede zaten silinmisse catisma
    // degildir (hedef hal saglanmis); yazilacak bir sey yok, bolunmez adimin geri kalani uygulanir
    if (e.coll === 'lastSeen' && !now && !e[B]) continue;
    // SPEC-v13 M-4: rapor listeden cikmissa (50 rapor siniri) neden "missing": kimse degistirmedi, kayit artik yok
    // SPEC-v44 1.6: yalniz toplami kalan rapor da listeden cikmistir
    if (now && paidGone(s, step, e)) skipped.push({ e, why: 'changed' });
    else if (e[A] && e.coll === 'battles' && (!now || (now.total && !e[A].total))) skipped.push({ e, why: 'missing' });
    else if ((e.coll === 'factions' || e.coll === 'items') && now && e[A] && e[B]) {
      // v24 (E4): bu adimin dokunmadigi baglar karsilastirmaya girmez ve bugunku haliyle kalir (SPEC-v25 9.3: ogede de)
      const free = freeFields(step, e, now, A);
      const to = withLinksOf(e[B], now, free);
      if (torn.has(e) || (now !== e[A] && !sameEntity(e.coll, withoutFields(now, free), withoutFields(e[A], free)))) {
        const own = torn.has(e) ? null : prisonerShare(s, step, e, now, A, B);
        if (own) plan.push({ e, to: own, now, share: true }); else mergeOrSkip(e, now);
      } else if (partiesMoved && e.coll === 'items' && intelOpens(to, now)) skipped.push({ e, why: 'widened' });
      else plan.push({ e, to, now, free });
    } else if (now && e[A] && !torn.has(e) && delegationFree(e) && !sameEntity('govs', now, e[A]) // icerikle: dosyadan donen adimin nesnesi ayri
      && (sameEntity('govs', withoutFields(now, ['delegation']), withoutFields(e[A], ['delegation'])) || (step.kind === 'gov:setup' && !e[B] && sameBorn(now, e[A])))) {
      plan.push({ e, to: e[B] && normalizeGov(withLinksOf(e[B], now, ['delegation']), e.id), now, share: true });
    } else if (now && legendTag(s, step, e, now, A, B)) {
      plan.push({ e, to: null, now, share: true });
    } else if (torn.has(e) || !sameEntity(e.coll, looseOrder(step, e.coll, now), looseOrder(step, e.coll, e[A]))) {
      // SPEC-v41: kart bu arada degistiyse (tarih, oteki masa) savasin ve takviyenin yalniz kendi payi doner
      const to = e.coll === 'govs' && takesShare(step, e) ? normalizeGov(mergeCard(now, e[A], e[B], { keep: timeStep(step), hand: e.hand ? (hand.get(e.id) || 0) - e.hand[A[0]] : null, own: step.kind === 'gov:loan', redo: dir === 'redo', paid, gone: (k) => gone.has(`${e.id} ${k}`) }), e.id) : null;
      if (to && partyOnly(e.before, e.after) && openedSince(now, e[A], e[B])) r.opened = [...(r.opened || []), { id: e.id, shift: (anchor(e[B]) || 0) - (anchor(e[A]) || 0), done: (card) => { e[B] = card; } }]; // ters yon yazilan karti bekler
      if (to) plan.push({ e, to, now, share: true }); else if (e.coll === 'govs' && takesShare(step, e)) skipped.push({ e, why: 'changed' }); else mergeOrSkip(e, now);
    // SPEC-v25 9.4: birlestirmenin geri getirdigi yutulmus birligi "goster" yazmadi (acan yon ileri almadir)
    } else if (partiesMoved && e.coll === 'items' && !(REVEAL_KINDS.has(step.kind) && dir === 'undo') && intelOpens(e[B], now)) skipped.push({ e, why: 'widened' });
    else plan.push({ e, to: e[B], now });
  }
  // SPEC-v42 2.4: delegasyonu geri yazilan kart. Kurulum ve "kim oynuyor" adiminda tarafin bugunku girisleri; tarafin girislerini degistiren
  // adimda kart arada degistiyse bugunku delegasyon kalir; giris oteki ulkelerde oldugu gibi izler (followBut: kaydiyla donen kartlar haric)
  const moves = movesPeople(step);
  const at = (c) => (c && c.delegation ? c.delegation.profiles : []);
  for (const p of plan) {
    if (p.e.coll !== 'govs' || !p.to) continue;
    const d = p.to.delegation;
    if (moves && p.share) {
      p.to = normalizeGov(withLinksOf(p.to, p.now, ['delegation']), p.e.id);
    } else if (p.share && step.kind === 'gov:player' && !samePlayers(s, p.e.id, at(p.e[A]), step.plays || [])) {
      skipped.push({ e: p.e, why: 'changed' }); // oteki masa arada baska taraf secti
      p.drop = true;
    } else if (step.plays && p.e[B] && !sameJson(d, (p.now || {}).delegation)) {
      const plays = p.share ? step.plays : step.plays.filter((x) => partiesOf(s).some((y) => y.id === x.id && !sameJson(y.members, x.members)));
      const profiles = livePlayers(s, { now: at(p.now), from: at(p.e[A]), to: at(p.e[B]), out: at(p.to), plays });
      if (sameJson(profiles, at(p.to))) continue;
      p.live = profiles;
      const { delegation: _d, ...rest } = p.to; // eslint-disable-line no-unused-vars
      const groups = d ? d.groups : [];
      p.to = normalizeGov({ ...rest, ...(profiles.length || groups.length ? { delegation: { profiles, groups } } : {}) }, p.e.id);
      p.share = !!p.now;
    }
  }
  if (plan.some((p) => p.drop)) plan = []; // tarafin ulke bagi da kalir
  if (moves) r.followBut = [...plan.filter((p) => p.e.coll === 'govs' && !p.share).map((p) => p.e.id), ...(step.quiet || [])];
  // SPEC-v25 9.2: ince bag kayitlari. Bag beklenen degilse yalniz o kayit atlanir; zaten hedef haldeyse (to === now) yazilmaz,
  // bildirilmez, adimda kalir. Yazilan ogenin bugunku halidir, yalniz bagi degisir.
  let lplan = [];
  for (const e of step.links || []) {
    const now = cur('items', e.id);
    const has = linkIdOf(now);
    if (!now || (has !== e[A] && has !== e[B])) skipped.push({ e: { coll: 'items', id: e.id, [A]: now }, why: now ? 'changed' : 'missing', link: true });
    else lplan.push({ e, now, to: withLink(now, e[B]) });
  }
  let vplan = [];
  for (const e of step.vals) {
    if (e.coll === 'settings' && e.id === 'pacts') { // arada silinen giris ve kabine anlasmanin gorunurlugune donmez, catisma da saymaz
      const [pids, gids] = [s.profiles, s.groups].map((l) => new Set((l || []).map((x) => x.id)));
      for (const k of [A, B]) e[k] = prunePacts(e[k], pids, gids);
    }
    const now = currentVal(s, e.coll, e.id);
    if (e.coll === 'settings' && e.id === 'fx') { // tablo degismemis olsa da: atlanan kartin parasi tabloda kalir
      const m = mergeFx(s, step, now, e, A, B, plan);
      if (m.plan) vplan.push(m.plan);
      if (!m.clash) continue;
    } else if (stable(now) === stable(e[A])) { vplan.push({ e, to: e[B] }); continue; }
    if (e.coll === 'settings' && (e.id === 'ties' || Object.hasOwn(BY_ID_LISTS, e.id))) {
      const m = e.id === 'ties' ? mergeTies(now, e, A, B) : mergeTies(now, e, A, B, (c) => c.id, BY_ID_LISTS[e.id]);
      if (m.plan) vplan.push(m.plan);
      if (!m.clash) continue;
    }
    if (e.coll === 'settings' && e.id === 'conditions') { // v49: bir masa saati, oteki havayi degistirdi
      const to = settingMerge(...[now, e[A], e[B]].map((x) => x || DEFAULT_CONDITIONS));
      if (to) { vplan.push({ e, to }); continue; }
    }
    skipped.push({ e, why: 'changed' });
  }
  // Bagimlilik ve tavan denetimi: bir varlik atlaninca ona bagli baskasi da atlanabilir; degisiklik kalmayana kadar
  // Her gecis en az bir kaydi ya da bagi dusurur: plan boyu kadar gecis yeter
  let fin = finalView(s, plan, vplan, lplan);
  for (let guard = Math.max(64, plan.length * 2 + vplan.length + lplan.length + 2); guard > 0; guard--) {
    // SPEC-v25 9.7: komutanlik kaydi atlandiysa ona baglanan ya da ondan cozulen hicbir kayit yazilmaz; neden komutanligindir
    // (ya da onu tutan ogenindir), otekiler ayrica bildirilmez
    const root = commandRootSkip(step, skipped);
    if (root) {
      plan = [];
      vplan = [];
      lplan = [];
      if (!root.dep) skipped = [root];
      fin = finalView(s, plan, vplan);
      break;
    }
    let dropped = false;
    const keep = [];
    for (const p of plan) {
      const stuck = strandedBy(p, step, fin);
      if (stuck) {
        skipped.push({ e: p.e, ...stuck });
        dropped = true;
        continue;
      }
      const why = rootSkipped(p, step, skipped) || markPartner(p, step, skipped) || (p.to
        ? (missingRef(p, fin) || govOrphan(p, fin) || ownerlessTag(p, step, dir, fin) || tagWidens(p, step, dir, fin)
          || (p.merged && mergeOpens(s, p.e.coll, p.to, p.now, p.e[A], p.e[B], dir === 'undo' ? p.e.seeB : p.e.seeA, fin, p.e.blind) ? 'widened' : '') || widened(p, step, dir, fin, s) || unseenInside(p, s, fin) || (p.e.coll === 'lastSeen' && !lastSeenOwners(p.to, fin) ? 'changed' : ''))
        : (p.now ? inUse(p, fin) || govOrphan(p, fin) || govBound(p, step, fin, skipped, dir) : ''));
      if (why) { skipped.push({ e: p.e, why }); dropped = true; } else keep.push(p);
    }
    plan = keep;
    const vkeep = [];
    for (const v of vplan) {
      const gone = v.e.coll === 'relations' && v.to !== undefined && v.e.id.split('|').some((id) => !fin.ids('factions').has(id));
      if (gone) { skipped.push({ e: v.e, why: 'missing' }); dropped = true; } else vkeep.push(v);
    }
    vplan = vkeep;
    if (!dropped) {
      for (const [coll, cap] of Object.entries(LIST_CAPS)) {
        // SPEC-v44 1.6: dusmus raporlarin toplam satirlari 50 rapor sinirina girmez
        const sums = coll === 'battles' ? (s.battles || []).filter((b) => b.total).length + plan.filter((p) => p.e.coll === coll && !p.now && p.to && p.to.total).length : 0;
        let over = fin.ids(coll).size - sums - cap;
        if (over <= 0) continue;
        for (let i = plan.length - 1; i >= 0 && over > 0; i--) {
          const p = plan[i];
          if (p.e.coll !== coll || !p.to || p.now) continue;
          skipped.push({ e: p.e, why: 'limit' });
          plan.splice(i, 1);
          over--;
          dropped = true;
        }
      }
      // SPEC-v25 1.4: komite basina komutanlik siniri (dosyadan gelen fazlasi kesilmez, yalniz yenisi)
      const born = plan.filter((p) => p.e.coll === 'items' && isCommand(p.to) && !isCommand(p.now));
      if (born.length) {
        let over = fin.items().filter(isCommand).length - Math.max(COMMANDS_MAX, (s.items || []).filter(isCommand).length);
        const gone = new Set();
        for (let i = born.length - 1; i >= 0 && over > 0; i--, over--) {
          skipped.push({ e: born[i].e, why: 'limit' });
          gone.add(born[i]);
          dropped = true;
        }
        plan = plan.filter((p) => !gone.has(p));
      }
    }
    if (!dropped) {
      const out = new Set();
      dropped = checkLinks(step, A, plan, lplan, fin, skipped, out);
      if (out.size) {
        plan = plan.filter((p) => !out.has(p));
        lplan = lplan.filter((p) => !out.has(p));
      }
    }
    if (!dropped) break;
    fin = finalView(s, plan, vplan, lplan);
  }
  // M-1: "Sonuclari haritaya uygula" bolunmez. Bir parcasi (ikon, esir defteri, rapor) atlanirsa hicbiri yazilmaz:
  // yarim geri alinan rapor "uygulanmadi" gorunup yeniden uygulanabilir olur, esirler ve kayiplar ikinci kez yazilirdi.
  // SPEC-v25 9.1: yalniz cekirdek kayitlara bakilir; ince bag kaydi atlaninca adim dusmez. Dusen adimda yalniz engelleyenler bildirilir.
  const core = skipped.filter((x) => !x.link);
  // SPEC-v41 5.4: alacaklisi ulke olan borc iki kasada birden doner: biri atlanirsa oteki de kalir (para kaybolmasin, cogalmasin)
  const pair = (step.kind === 'gov:loan' || step.kind === 'gov:pay') && step.ents.length > 1 && core.some(({ e }) => e.coll === 'govs');
  // SPEC-v44 3.5 (BR-07): tarih adimi butun ya da hic doner. Duran bir ulkenin karti donemiyorsa (arada yeniden dengelendi) tarih de kalir;
  // silinmis kart engel degildir. Kur satiri (fx) kendi basina atlanabilir: oteki masanin kuru ezilmez
  const halfTime = timeStep(step) && core.some(({ e }) => (e.coll === 'govs' && cur('govs', e.id)) || (e.coll === 'settings' && e.id === 'gameDate'));
  if ((isAtomic(step) || pair || halfTime || stale.length) && core.length) {
    plan = [];
    vplan = [];
    lplan = [];
    skipped = core;
  }
  if (skipped.some((x) => !x.dep)) skipped = skipped.filter((x) => !x.dep);
  // v50: tarafin rengiyle birlikte donenler. Taraf yazilamadiysa boyadiklari da ayni nedenle atlanir
  const moved = partiesOfDye(step, A, B).filter((m) => plan.some((p) => p.e.coll === 'factions' && p.e.id === m.id));
  const rooted = skipped.find(({ e }) => e.coll === 'factions');
  const tone = moved.length ? dyeStep(book, view, s, step, dir, moved, dyed) : { plan: [], lost: dyed, ties: new Map() };
  plan.push(...tone.plan);
  skipped.push(...tone.lost.map((e) => ({ e, why: rooted ? rooted.why : 'changed' })));
  // v24: girisler ordusunu izler. Ordu kaydi atlandiysa giris de kalir ve ayrica bildirilmez (neden ordununkidir).
  const signs = rooted ? { plan: [], skipped: [] } : planSigns(s, step, A, B);
  skipped.push(...signs.skipped);

  // Yalniz payi ya da alanlari donen kaydin iki hali yeni nesnedir: kimlerin gordugu bugunku duruma gore yazilir (sonraki ileri/geri alma
  // arada delegasyona giren girisi "yeni acildi" sanip takilmasin)
  for (const p of plan) {
    if (!(p.share || p.merged) || !p.to || !p.now || !SEEN_COLLS.has(p.e.coll)) continue;
    const [was, next] = dir === 'undo' ? ['seeA', 'seeB'] : ['seeB', 'seeA'];
    p.e[was] = viewersOf(p.e.coll, p.now, layerLookup(s.layers), s.profiles || [], { item: fin.curItem, gov: (id) => keyedOf(s, 'govs')[id] || null });
    p.e[next] = viewersOf(p.e.coll, p.to, fin.layer, s.profiles || [], fin);
  }

  // Yazim. Diziler yenisiyle degisir (realtime.js'in op oncesi sig kopyasi eski haliyle kalir).
  const byColl = new Map();
  for (const p of plan) {
    const to = p.to ? (p.tint ? p.to : fit(p.e.coll, p.to, p.now, s, fin)) : null;
    if (p.e.coll === 'govs' && p.e.before && p.e.after) for (const k of loansMade(p.e.before, p.e.after)) gone[dir === 'undo' ? 'add' : 'delete'](`${p.e.id} ${k}`);
    if (to !== p.e[B]) { p.to = to; p.e[B] = to; } // sonraki ileri/geri alma yazilan nesneyi bekler
    // v24: dokunulmayan baglar iki uctu da ayni kalir (sonraki ileri/geri alma da onlari saymaz)
    if (p.free && p.free.length) p.e[A] = withLinksOf(p.e[A], to, p.free);
    if (p.tint) delete p.e.cut; // dosyadan donen satir artik butun
    if (p.share || p.merged || p.tint) p.e[A] = p.now; // ileri alma oteki masanin kaydini ezmez
    if (p.e.hand) { // adim kasaya elle yazdiysa tutari da doner; kasa yerinde kaldiysa kalir
      const at = hand.get(p.e.id) || 0;
      const next = at + (budgetOf(p.now) === budgetOf(to) ? 0 : p.e.hand[B[0]] - p.e.hand[A[0]]);
      p.e.hand = { [A[0]]: at, [B[0]]: next };
      hand.set(p.e.id, next);
    }
    if (turned.get(p.e)) p.to = oweCash(cash, p.e.id, turned.get(p.e), p.to); // adimin kaydina girmez: ters yonu liste bilir
    if (p.e.coll === 'govs') keepCash(cash, p.e.id, turned.get(p.e), p.to);
    if (p.to === p.now) continue;
    if (!byColl.has(p.e.coll)) byColl.set(p.e.coll, []);
    byColl.get(p.e.coll).push(p);
  }
  for (const p of lplan) {
    if (p.to === p.now) continue;
    if (!byColl.has('items')) byColl.set('items', []);
    byColl.get('items').push(p);
  }
  for (const [coll, list] of byColl) {
    if (isKeyed(coll)) {
      if (!isObj(s[coll])) s[coll] = {};
      for (const p of list) {
        if (p.to) s[coll][p.e.id] = p.to; else delete s[coll][p.e.id];
        r.changed[coll].add(p.e.id);
      }
      if (coll === 'govs' && !Object.keys(s.govs).length) delete s.govs; // kartsiz komitede alan yok
      continue;
    }
    let arr = (Array.isArray(s[coll]) ? s[coll] : []).slice();
    const pos = new Map();
    arr.forEach((x, i) => pos.set(x.id, i));
    const gone = new Set();
    const adds = [];
    for (const p of list) {
      if (p.to && p.now) arr[pos.get(p.e.id)] = p.to;
      else if (p.now) gone.add(p.e.id);
      else adds.push(p);
      r.changed[coll].add(p.e.id);
    }
    if (gone.size) arr = arr.filter((x) => !gone.has(x.id));
    // geri gelen kayit eski sirasina yakin yere girer (kayit dosyasindaki sira korunur)
    adds.sort((x, y) => (Number.isInteger(x.e.index) ? x.e.index : Infinity) - (Number.isInteger(y.e.index) ? y.e.index : Infinity));
    for (const p of adds) arr.splice(Number.isInteger(p.e.index) ? Math.min(p.e.index, arr.length) : arr.length, 0, p.to);
    s[coll] = arr;
  }
  // v24 duzeltme S-1: fin planin son hali; etiket ordudan sonra esitlenir
  const tags = syncStepTags(s, plan, dir, finalView(s, plan, vplan, lplan), r);
  // Delegenin ozeti (ad, kategori) birlik turuyle degisir (unitType:update ile ayni)
  if (byColl.has('unitTypes')) {
    const touched = new Set(byColl.get('unitTypes').map((p) => p.e.id));
    for (const it of s.items || []) {
      if ([...touched].some((id) => showsType(it, id))) r.changed.items.add(it.id);
    }
  }
  for (const v of vplan) {
    const { coll, id } = v.e;
    if (coll === 'relations') {
      const rel = { ...(isObj(s.relations) ? s.relations : {}) };
      if (v.to === undefined) delete rel[id]; else rel[id] = v.to;
      s.relations = rel;
      r.changed.relations = true;
    } else if (coll === 'settings') {
      const st = { ...(isObj(s.settings) ? s.settings : {}) };
      if (v.to === undefined) delete st[id]; else st[id] = v.to;
      s.settings = normalizeSettings(st); // anahtar sirasi sabit kalsin (dosya ac-kaydet ayni)
      r.changed.session = true;
    } else if (coll === 'balance') {
      s.balance = storedBalance({ ...normalizeBalance(s.balance), [id]: v.to });
      r.changed.balance = true;
    } else {
      s[id] = v.to || '';
      r.changed.session = true;
    }
  }
  writeSigns(s, signs.plan, B, r);
  const applied = plan.length + vplan.length + signs.plan.length + lplan.length;
  if (applied && step.broad) r.broad = true;
  if (skipped.length || moved.length) {
    step.ents = plan.filter((p) => !p.join).map((p) => p.e);
    step.vals = vplan.map((v) => v.e);
    if (step.signs) step.signs = signs.plan.map((g) => g.e);
    if (step.links) step.links = lplan.map((p) => p.e);
    if (step.links && !step.links.length) delete step.links;
  }
  // v49: taraf bu arada baska ulkeye gectiyse ters yon girisi o ulkeye yazmasin (yalniz bu adimin simdi izletecegi kartlar izlenir)
  if (moves && plan.some((p) => p.merged && p.e.coll === 'factions')) {
    const follows = followMembers(was, s);
    step.quiet = [...new Set([...(step.quiet || []), ...Object.keys(keyedOf(s, 'govs')).filter((id) => !follows.has(id) && !step.ents.some((e) => e.coll === 'govs' && e.id === id))])];
  }
  notePlays(s, step);
  for (const t of tags) {
    const own = step.ents.find((e) => e.coll === 'palette' && e.id === t.id);
    if (own) Object.assign(own, t); else step.ents.push(t);
  }
  if (applied) for (const [key, v] of tiesOf(book, view, step, plan.filter((p) => !p.tint), A)) tone.ties.set(key, v);
  return { applied, skipped, lostLinks: plan.filter((p) => p.lost).length, tone };
}

// ---------------------------------------------------------------- kalicilik (v19)

const ENT_COLLS = new Set([...LISTS, ...KEYED]);
const VAL_COLLS = new Set(['relations', 'settings', 'balance', 'meta']);
// Adimin diske giden metni (adim basina bir kez kurulur). Adim degisince (birlesme, geri/ileri alma) silinir.
const serCache = new WeakMap();
const forgetSer = (step) => { serCache.delete(step); };

// Adimin dosyadaki hali. Onceki ve sonraki halde ayni olan nesne degerli ust alanlar (sekil, rapor kaydi; ayni nesne ya
// da ayni icerik: ad degisikligi sekli kopyalar) sonraki halde tekrar yazilmaz, 'same' listesine girer; yuklenince
// onceki halin degeri paylasilir (degerler degismez, bytesOfAfter ile ayni mantik). Disk ve yazim suresi yari yariya.
const sameValue = (a, b) => a === b || (a !== null && b !== null && typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));
// Buyuk adim sikistirilmis durur (SPEC-v47 D5): butun dunya kurulu komitede 2.000 birlikli tarih adimi 3,2 MB'tan 0,15 MB'a indi. Eski surum
// boyle adimi okuyamaz, gecmisi bos sayar
const SQUEEZE_FROM = 64 * 1024;
const GONE_MAX = 2000; // dosyaya yazilan, alinisi geri alinmis borc kalemi
const SQUEEZE_MAX = 64 * 1024 * 1024; // acilinca en cok
const squeeze = (step, json) => (json.length < SQUEEZE_FROM ? json : JSON.stringify({ kind: step.kind, t: step.t, z: deflateRawSync(json, { level: 3 }).toString('base64') }));
function unsqueeze(x) {
  if (!isObj(x) || typeof x.z !== 'string') return x;
  try { return JSON.parse(inflateRawSync(Buffer.from(x.z, 'base64'), { maxOutputLength: SQUEEZE_MAX }).toString('utf8')); } catch { return null; }
}
function serializeStep(step, packMin = PACK_MIN) {
  let c = serCache.get(step);
  if (c) return c;
  const sees = new Map(); // kesik kartlarda izleyici listesi bir kez yazilir (ents'te sirasi); kartsiz adimin bicimi eskisidir (eski surum de okur)
  const seeRef = (see, cut) => { if (!cut || !Array.isArray(see)) return see; const k = see.join(); if (!sees.has(k)) sees.set(k, { i: sees.size, see }); return sees.get(k).i; };
  // SPEC-v47 D5: cok ikonlu adimda ikonlar tablo olur; komutanlik adiminda dokunulmayan her alan serbesttir, o butun kalir
  const both = isCommandStep(step) ? [] : step.ents.filter((e) => e.coll === 'items' && isObj(e.before) && isObj(e.after) && (e.cut || (e.before.kind !== 'state' && sameJson(e.before.command, e.after.command))));
  const packed = new Set(both.length >= packMin || both.some((e) => e.cut) ? both : []);
  const table = step.ents.flatMap((e, at) => (packed.has(e) ? [{ at, id: e.id, cut: e.cut || cutItem(e.before, e.after, looseItem(step)),
    seeB: seeRef(e.seeB, true), seeA: seeRef(e.seeA, true), index: Number.isInteger(e.index) ? e.index : undefined }] : []));
  const ents = step.ents.filter((e) => !packed.has(e)).map((e) => {
    const cut = e.cut || (e.coll === 'govs' && isObj(e.before) && isObj(e.after) ? cutPair(e.before, e.after, { rows: !timeStep(step) }) : null); // SPEC-v46 O2: alan alan
    const o = { coll: e.coll, id: e.id, ...(cut ? { cut } : { before: e.before || null }) };
    let after = e.after || null;
    if (!cut && isObj(e.before) && isObj(after)) {
      const same = Object.keys(after).filter((k) => after[k] !== null && typeof after[k] === 'object' && hasOwn(e.before, k) && sameValue(after[k], e.before[k]));
      if (same.length) {
        after = { ...after };
        for (const k of same) delete after[k];
        o.same = same;
      }
    }
    if (!cut) o.after = after;
    if (Number.isInteger(e.index)) o.index = e.index;
    if (e.seeB !== undefined) o.seeB = seeRef(e.seeB, cut);
    if (e.seeA !== undefined) o.seeA = seeRef(e.seeA, cut);
    if (e.hid) o.hid = e.hid;
    if (e.hand) o.hand = e.hand;
    if (e.cash) o.cash = e.cash;
    return o;
  });
  if (table.length) ents.push(...packRows(table));
  // Yalniz giris tasiyan adim: 25 Kasim oncesi surum bos adim gorunce butun gecmisi bozuk sayardi. Yer tutucu hicbir orduya
  // esit degildir: o surum adimi "geri alinamadi" diye dusurur, hicbir sey yazmaz. Bu surum yer tutucuyu okurken atar.
  if (step.signs && step.signs.length && !ents.length && !step.vals.length) {
    ents.push({ coll: 'factions', id: step.target, before: { id: step.target }, after: { id: step.target }, stand: true });
  }
  const json = squeeze(step, JSON.stringify({
    kind: step.kind,
    target: step.target,
    title: step.title,
    titleEn: step.titleEn,
    fields: step.fields,
    hint: step.hint,
    was: step.was,
    wasEn: step.wasEn,
    broad: step.broad,
    t: step.t,
    mergeKey: step.mergeKey,
    ents,
    vals: step.vals.map((v) => ({ coll: v.coll, id: v.id, before: v.before, after: v.after })),
    signs: step.signs,
    rest: step.rest,
    links: step.links,
    pids: step.pids ? [...step.pids] : undefined,
    deps: step.deps,
    plays: step.plays,
    quiet: step.quiet,
    ink: packInk(step.ink),
    vers: step.vers,
    joins: step.joins,
    sees: sees.size ? [...sees.values()].map((x) => x.see) : undefined,
  }));
  c = { json, n: Buffer.byteLength(json, 'utf8') };
  serCache.set(step, c);
  return c;
}

const optStr = (v) => v === undefined || typeof v === 'string';
const strList = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const validSee = (v) => v === undefined || v === null || v === '*' || strList(v);
const validId = (v) => (typeof v === 'string' && v.length > 0) || Number.isFinite(v);

// Bir giris kaydi; bicim tutmazsa null. Yalniz bilinen alanlar alinir (dosyaya elle eklenen alan profile ulasmaz). Yazan (record)
// ayni kuraldan gecirir: okunamayacak kayit yazilmaz.
const signName = (v) => typeof v === 'string' && v.length <= LIMITS.name;
function readSign(x) {
  if (!isObj(x) || typeof x.id !== 'string' || !x.id || (x.with !== undefined && !strList(x.with))) return null;
  const o = { id: x.id, field: x.field, before: x.before, after: x.after };
  if (x.field === 'color') {
    if (![x.before, x.after].every((v) => v === '' || (typeof v === 'string' && SIGN_COLOR_RE.test(v)))) return null;
  } else if (x.field === 'displayName') {
    const en = x.en === undefined ? ['', ''] : x.en;
    if (!Array.isArray(en) || en.length !== 2 || ![x.before, x.after, ...en].every(signName)) return null;
    if (!(x.before || en[0]) || !(x.after || en[1])) return null; // adsiz giris olmaz
    if (x.en !== undefined) o.en = [...en];
  } else return null;
  if (x.with !== undefined) o.with = [...x.with];
  return o;
}
// SPEC-v25 9.2: bir ince bag kaydi; bicim tutmazsa null (yazan linkOnly de ayni kuraldan gecirir)
const LINK_ID_MAX = 64;
const linkText = (v) => typeof v === 'string' && v.length <= LINK_ID_MAX;
function readLink(x) {
  if (!isObj(x) || !linkText(x.id) || !x.id || !linkText(x.before) || !linkText(x.after) || x.before === x.after) return null;
  return { id: x.id, before: x.before, after: x.after };
}
function restoreLinks(list) {
  const out = Array.isArray(list) && list.length ? list.map(readLink) : [null];
  return out.includes(null) ? null : out;
}
function restoreSigns(list) {
  const out = Array.isArray(list) ? list.map(readSign) : [null];
  return out.includes(null) ? null : out;
}

// Dosyadaki adimdan bellekteki adim; bicim tutmazsa null (cagiran butun belgeyi gecersiz sayar)
function restoreStep(raw) {
  const x = unsqueeze(raw);
  if (!isObj(x) || historyClass(x.kind) !== 'undo' || !Number.isFinite(x.t) || !Array.isArray(x.ents) || !Array.isArray(x.vals)) return null;
  if (![x.target, x.title, x.titleEn, x.hint, x.was, x.wasEn, x.mergeKey].every(optStr)) return null;
  if (x.fields !== undefined && !strList(x.fields)) return null;
  if (![x.pids, x.quiet].every((v) => v === undefined || strList(v))) return null;
  if (x.deps !== undefined && !(Array.isArray(x.deps) && x.deps.every((d) => isObj(d) && validId(d.id) && typeof d.parties === 'string'))) return null;
  if (x.plays !== undefined && !(Array.isArray(x.plays) && x.plays.every((d) => isObj(d) && validId(d.id) && strList(d.members)))) return null;
  // eski surumun adiminda alan yoktur (undefined kalir: leftBehind bugunku bildirimi yazar)
  const signs = x.kind === 'party:update' && x.signs !== undefined ? restoreSigns(x.signs) : undefined;
  if (signs === null || (signs && x.rest !== undefined && !strList(x.rest))) return null;
  const links = x.links !== undefined ? restoreLinks(x.links) : undefined;
  if (links === null) return null;
  if (x.sees !== undefined && !(Array.isArray(x.sees) && x.sees.every(strList))) return null;
  const seeOf = (v) => (Number.isInteger(v) ? (x.sees || [])[v] ?? NaN : v); // olmayan sira: gecersiz
  const ents = [];
  const rows = []; // tablodaki ikonlar (undo-pack.js), adimdaki siralariyla
  for (const t of x.ents) {
    if (!isObj(t) || t.coll !== PACK_COLL) continue;
    const list = unpackRows(t);
    if (!list) return null;
    for (const r of list) {
      for (const k of ['seeB', 'seeA']) if (r[k] !== undefined) { r[k] = seeOf(r[k]); if (!validSee(r[k])) return null; }
      if (!Number.isInteger(r.at) || (r.index !== undefined && !(Number.isInteger(r.index) && r.index >= 0))) return null;
    }
    rows.push(...list);
  }
  for (const e of x.ents) {
    if (isObj(e) && e.coll === PACK_COLL) continue;
    if (signs && isObj(e) && e.stand === true) continue;
    if (!isObj(e) || !ENT_COLLS.has(e.coll) || !validId(e.id)) return null;
    if (e.cut !== undefined && (e.coll !== 'govs' || !validCut(e.cut))) return null;
    const before = e.cut ? graft({ id: e.id }, e.cut.cuts, 'b') : e.before === null || e.before === undefined ? null : e.before;
    let after = e.cut ? graft({ id: e.id }, e.cut.cuts, 'a') : e.after === null || e.after === undefined ? null : e.after;
    if ((before !== null && !isObj(before)) || (after !== null && !isObj(after)) || (!before && !after)) return null;
    const [seeB, seeA] = [seeOf(e.seeB), seeOf(e.seeA)];
    if (!validSee(seeB) || !validSee(seeA)) return null;
    if (e.index !== undefined && !(Number.isInteger(e.index) && e.index >= 0)) return null;
    if (e.same !== undefined) {
      if (!strList(e.same) || !before || !after) return null;
      after = { ...after };
      for (const k of e.same) if (hasOwn(before, k)) after[k] = before[k];
    }
    const o = { coll: e.coll, id: e.id, before, after, ...(e.cut ? { cut: e.cut } : {}) };
    if (e.index !== undefined) o.index = e.index;
    if (seeB !== undefined) o.seeB = seeB;
    if (seeA !== undefined) o.seeA = seeA;
    if (e.hid !== undefined) { if (!validHid(e.hid)) return null; o.hid = e.hid; }
    if (e.hand !== undefined) { if (!isObj(e.hand) || !Number.isFinite(e.hand.b) || !Number.isFinite(e.hand.a)) return null; o.hand = { b: e.hand.b, a: e.hand.a }; }
    if (e.cash !== undefined) { if (!validCash(e.cash)) return null; o.cash = e.cash; }
    ents.push(o);
  }
  for (const { at, ...e } of rows.sort((m, n) => m.at - n.at)) ents.splice(at, 0, e);
  const vals = [];
  for (const v of x.vals) {
    if (!isObj(v) || !VAL_COLLS.has(v.coll) || typeof v.id !== 'string') return null;
    vals.push({ coll: v.coll, id: v.id, before: v.before, after: v.after });
  }
  if (!ents.length && !vals.length && !(signs && signs.length) && !links) return null;
  const step = {
    kind: x.kind,
    target: x.target || '',
    title: x.title || '',
    titleEn: x.titleEn || x.title || '',
    fields: x.fields ? x.fields.slice(0, 40) : [],
    hint: x.hint || '',
    broad: x.broad === true,
    t: x.t,
    ents,
    vals,
    mergeKey: x.mergeKey || '',
    bytes: 0,
  };
  if (x.was) { step.was = x.was; step.wasEn = x.wasEn || x.was; }
  if (signs) step.signs = signs;
  if (signs && x.rest) step.rest = x.rest;
  if (links) step.links = links;
  if (x.pids) step.pids = new Set(x.pids);
  if (x.deps) step.deps = x.deps.map((d) => ({ id: d.id, parties: d.parties }));
  if (x.quiet) step.quiet = x.quiet;
  if (isObj(x.ink)) step.ink = readInk(x.ink);
  const vers = readVers(x.vers);
  if (vers) step.vers = vers;
  if (x.joins !== undefined) {
    if (!Array.isArray(x.joins) || !x.joins.every((y) => isObj(y) && validId(y.id) && typeof y.h === 'string')) return null;
    step.joins = x.joins.map((y) => ({ id: y.id, h: y.h }));
  }
  if (x.plays) step.plays = x.plays.map((d) => ({ id: d.id, members: d.members }));
  step.bytes = stepBytes(step);
  return step;
}

// Belgeden siralar: [{ pid, tab, used, undo, redo }] ya da null (bicim tutmuyor). Tavanlar cagiranda uygulanir.
function restoreQueues(doc, sid) {
  if (!isObj(doc) || doc.v !== HISTORY_FILE_VERSION || doc.sid !== sid || !Array.isArray(doc.queues)) return null;
  const out = [];
  const keys = new Set();
  for (const q of doc.queues) {
    if (!isObj(q) || typeof q.profileId !== 'string' || !q.profileId || !validTabKey(q.tab)) return null;
    if (!Array.isArray(q.undo) || !Array.isArray(q.redo)) return null;
    const key = `${q.profileId}\n${q.tab}`;
    if (keys.has(key)) return null;
    keys.add(key);
    const undo = [];
    const redo = [];
    for (const [from, to] of [[q.undo, undo], [q.redo, redo]]) {
      for (const raw of from) {
        const st = restoreStep(raw);
        if (!st) return null;
        to.push(st);
      }
    }
    out.push({ pid: q.profileId, tab: q.tab, used: Number.isFinite(q.used) ? q.used : 0, undo, redo });
  }
  return out;
}

const lastCash = (steps) => steps.reduce((n, st) => st.ents.reduce((m, e) => Math.max(m, e.cash ? e.cash[0] : 0), n), 0);

const HISTORY_BAD = (sid, why) => `[geri al] ${sid}: geri alma geçmişi okunamadı, komite boş geçmişle açıldı / `
  + `the undo history could not be read, the committee opened with an empty history (${why})`;
// v49 F-8: dosya var ama o an okunamiyor (kilitli)
const HISTORY_WAIT = (sid, why) => `[geri al] ${sid}: geri alma geçmişi şu an okunamadı; dosyaya dokunulmadı, arka planda yeniden deneniyor / `
  + `the undo history could not be read right now; the file was not touched and is being retried in the background (${why})`;
export const HISTORY_RETRY_MS = [250, 500, 1000, 2000, 5000, 15000];

// ---------------------------------------------------------------- gunluk

const stepMeta = (step) => (step ? {
  action: step.kind,
  ...(step.target && /^(i_|u_)/.test(step.target) ? { target: step.target } : {}), // v49: istemci eski tek dilli adi ogenin ikonuyla taniyor
  title: step.title,
  titleEn: step.titleEn,
  ...(step.fields && step.fields.length ? { fields: step.fields } : {}),
  ...(step.hint ? { hint: step.hint } : {}),
  ...(step.was ? { was: step.was, wasEn: step.wasEn || step.was } : {}),
  ...dateMoveOf(step),
} : null);
// SPEC-v40 BR-02: oyun tarihini degistiren adim { gameDate: { from, to } }: pencere "Son ilerlemeyi geri al" yolunu bununla sunar
function dateMoveOf(step) {
  const v = (step.vals || []).find((x) => x.coll === 'settings' && x.id === 'gameDate');
  return v ? { gameDate: { from: v.before || '', to: v.after || '' } } : {};
}

const EMPTY_INFO = Object.freeze({ undo: 0, redo: 0, undoStep: null, redoStep: null });

// limits: testler kucuk tavanlarla dener
// load(id, tries): v19 kalicilik; komitenin kayitli gecmis belgesi (ayristirilmis) ya da null. Verilmezse gecmis yalniz bellekte.
// Firlatirsa (dosya o an kilitli) komite bos gecmisle acilir, gecmis arka planda yeniden okunur ve o ana kadarki yeni adimlarin altina
// girer; okunana kadar dump hicbir sey yazmaz, dosyadaki gecmis ezilmez (v49 F-8). onLate(s): gecmis sonradan okundu. alive(s): oturum
// nesnesi hala acik mi (kapanan icin denenmez). retryMs: deneme araliklari.
// diskBytes: dump metninin tavani. log: bozuk belge satiri (varsayilan console.warn)
export function createHistory({
  maxSteps = HISTORY_MAX_STEPS, sessionBytes = HISTORY_SESSION_BYTES, stepMaxBytes = HISTORY_STEP_BYTES,
  maxTabs = HISTORY_MAX_TABS, mergeMs = HISTORY_MERGE_MS,
  load = null, diskBytes = HISTORY_DISK_BYTES, log = (msg) => console.warn(msg), packMin = PACK_MIN,
  onLate = null, alive = () => true, retryMs = HISTORY_RETRY_MS,
} = {}) {
  // oturum nesnesi -> { queues: Map, bytes, ver, saved, hand, cash, gone, seq, book }. ver her degisiklikte artar; saved: diske giden son ver; hand: note,
  // cash, gone: applyStep, seq: son kasa yaziminin sirasi, book: renk baglari (undo-tone.js)
  const journals = new WeakMap();
  const tried = new WeakSet(); // kayitli gecmisi okunmaya calisilmis oturum nesneleri (bir kez)
  const bump = (j) => { j.ver++; };
  const emptyJournal = () => ({ queues: new Map(), bytes: 0, ver: 0, saved: 0, held: false, hand: new Map(), cash: new Map(), gone: new Set(), seq: 0, book: newBook() });

  // Kayitli gecmis: siralar sahipsiz (restored) gelir. Tavanlar yuklemede de uygulanir. Bozuk belge: bos gecmis,
  // iki dilli satir, ver=1 (bir sonraki kayit bozuk dosyanin yerine yenisini yazar).
  function hydrate(s) {
    const j = emptyJournal();
    let doc;
    try {
      doc = load(s.id);
    } catch (e) {
      log(HISTORY_WAIT(s.id, e && e.message ? e.message : String(e)));
      j.held = true;
      retry(s, j, 0);
      return j;
    }
    if (doc === null || doc === undefined) return null;
    fill(s, j, doc);
    return j;
  }

  // Belgedeki siralari gunluge koyar. Gunlukte sira varsa (dosya kilitliyken gelen yeni adimlar) ayni sekmenin, yoksa ayni hesabin en son
  // kullanilan kayitli sirasi onun ALTINA girer; yeni adimi olan sirada kayitli ileri alma duser (yeni hamledeki gibi).
  function fill(s, j, doc) {
    const list = restoreQueues(doc, s.id);
    if (!list) {
      log(HISTORY_BAD(s.id, 'biçim tutmuyor / unexpected format'));
      bump(j);
      return;
    }
    // dosya gec okunduysa yeni adimlar sifirdan saymisti: kayitli toplamin ustune biner
    for (const [id, v] of Object.entries(isObj(doc.hand) ? doc.hand : {})) {
      if (!Number.isFinite(v)) continue;
      j.hand.set(id, (j.hand.get(id) || 0) + v);
      for (const q of j.queues.values()) for (const st of [...q.undo, ...q.redo]) for (const e of st.ents) if (e.hand && e.id === id) { e.hand = { b: e.hand.b + v, a: e.hand.a + v }; forgetSer(st); }
    }
    for (const x of Array.isArray(doc.gone) ? doc.gone : []) if (typeof x === 'string') j.gone.add(x);
    const cash = Object.entries(isObj(doc.cash) ? doc.cash : {}).filter(([, l]) => Array.isArray(l) && l.length && l.every(validCash));
    const last = Math.max(0, ...cash.map(([, l]) => l.at(-1)[0]), ...list.map((x) => lastCash([...x.undo, ...x.redo])));
    for (const [id, l] of j.cash) j.cash.set(id, l.map(([q, ...x]) => [q + last, ...x]));
    for (const q of j.queues.values()) for (const st of [...q.undo, ...q.redo]) for (const e of st.ents) if (e.cash) { e.cash = [e.cash[0] + last, ...e.cash.slice(1)]; forgetSer(st); }
    for (const [id, l] of cash) if (!j.cash.has(id)) j.cash.set(id, l);
    j.seq += last;
    list.sort((a, b) => b.used - a.used);
    const saved = list.slice(0, maxTabs).map((x) => {
      const q = { undo: [], redo: [], used: x.used, pid: x.pid, tab: x.tab, restored: true };
      for (const name of ['undo', 'redo']) q[name] = x[name].slice(-maxSteps).filter((st) => st.bytes <= stepMaxBytes);
      return q;
    });
    const live = [...j.queues.values()];
    // renk baglari; eski surumun adimi tasimaz
    const steps = live.flatMap((q) => [...q.undo, ...q.redo]);
    const book = readBook(doc.ink);
    j.book = steps.length ? joinBooks(book, j.book, steps) : book;
    steps.forEach(forgetSer);
    for (const st of saved.flatMap((q) => [...q.undo, ...q.redo])) if (!st.ink) oldInk(st, s.factions);
    const take = (q, x) => {
      if (!x) return;
      saved.splice(saved.indexOf(x), 1);
      const fresh = q.undo.length > 0 || q.redo.length > 0;
      q.undo = [...x.undo, ...q.undo].slice(-maxSteps);
      if (!fresh) q.redo = x.redo;
      q.from = true;
    };
    for (const q of live) take(q, saved.find((x) => x.pid === q.pid && x.tab === q.tab));
    for (const q of live) if (!q.from) take(q, saved.find((x) => x.pid === q.pid));
    for (const q of live) delete q.from;
    for (const q of saved) if (j.queues.size < maxTabs) j.queues.set(`${q.pid}\n${q.tab}`, q);
    j.bytes = [...j.queues.values()].reduce((n, q) => n + weight(q), 0);
    if (trim(j) || live.length) bump(j);
  }

  // Kilitli dosyayi bir kez daha dener (beklemeden). Doner: artik yazilabilir mi (okundu, dosya kalkmis ya da bozuk)
  function settle(s, j) {
    if (!j.held) return true;
    let doc;
    try { doc = load(s.id, 1); } catch { return false; }
    j.held = false;
    if (doc !== null && doc !== undefined) fill(s, j, doc);
    if (onLate) setImmediate(() => { if (alive(s)) onLate(s); });
    return true;
  }
  function retry(s, j, i) {
    const tm = setTimeout(() => { if (j.held && alive(s) && !settle(s, j)) retry(s, j, i + 1); }, retryMs[Math.min(i, retryMs.length - 1)]);
    if (tm.unref) tm.unref();
  }

  const journalOf = (s, make = true) => {
    let j = journals.get(s);
    if (!j && load && s && s.id && !tried.has(s)) {
      tried.add(s);
      j = hydrate(s);
      if (j) journals.set(s, j);
    }
    if (!j && make) { j = emptyJournal(); journals.set(s, j); }
    return j || null;
  };
  const queueKey = (profile, tab) => `${profile.id}\n${tab}`;

  function queueOf(s, profile, tab, now, make = true) {
    if (!s || !profile || !isAdmin(profile) || !validTabKey(tab)) return null;
    const j = journalOf(s, make);
    if (!j) return null;
    const key = queueKey(profile, tab);
    let q = j.queues.get(key);
    if (!q) {
      // v19: yeniden acilista sahipsiz kalan sira ayni hesabin yeni sekmesine gecer (en son kullanilan)
      let best = null;
      for (const [k, x] of j.queues) if (x.restored && x.pid === profile.id && (!best || x.used > best[1].used)) best = [k, x];
      if (best) {
        j.queues.delete(best[0]);
        q = best[1];
        q.tab = tab;
        j.queues.set(key, q);
        bump(j);
      }
    }
    if (!q && make) {
      while (j.queues.size >= maxTabs) {
        let oldest = null;
        for (const [k, x] of j.queues) if (!oldest || x.used < oldest[1].used) oldest = [k, x];
        for (const st of [...oldest[1].undo, ...oldest[1].redo]) j.bytes -= st.bytes;
        j.queues.delete(oldest[0]);
      }
      q = { undo: [], redo: [], used: now, pid: profile.id, tab };
      j.queues.set(key, q);
      bump(j);
    }
    if (q) {
      q.used = now;
      q.restored = false;
    }
    return q || null;
  }

  function dropRedo(j, q) {
    for (const st of q.redo) j.bytes -= st.bytes;
    q.redo = [];
  }

  // Komite tavani asilinca havuzu en cok dolduran siranin en eski adimi duser (SPEC-v46 O2: bir masanin tarih adimlari oteki masanin
  // kucuk adimlarini silmesin); once geri alma, o bitince ileri alma sirasi
  const weight = (q) => [...q.undo, ...q.redo].reduce((n, st) => n + st.bytes, 0);
  function trim(j) {
    let evicted = false;
    while (j.bytes > sessionBytes) {
      const q = [...j.queues.values()].filter((x) => x.undo.length || x.redo.length).sort((a, b) => weight(b) - weight(a))[0];
      if (!q) break;
      j.bytes -= (q.undo.length ? q.undo : q.redo).shift().bytes;
      evicted = true;
    }
    return evicted;
  }

  // v49 X-5: adim katmani birine kapattiysa o gun icinde ne gorundugu adima yazilir (server/undo-layer.js); end: adimin yeni yazdigi uc.
  // Ayni katmani daha once kapatan adimlarda da: o girisler bu kapanisa kadar gordugu icin son ozet onlarinkinin yerine gecer
  function noteHidden(j, s, step, end) {
    for (const e of step.ents) {
      if (e.coll !== 'layers' || !e.before || !e.after) continue;
      const { saw, lost } = layerShift(e[end === 'after' ? 'before' : 'after'], e[end], s.profiles || []);
      delete e.hid;
      if (!lost.length) continue;
      const marks = layerMarks(s, e.id);
      e.hid = { who: lost, marks };
      for (const q of j.queues.values()) for (const st of [...q.undo, ...q.redo]) {
        const old = st === step ? null : st.ents.find((x) => x.coll === 'layers' && x.id === e.id && x.hid);
        if (!old || !old.hid.who.every((x) => saw.includes(x))) continue;
        old.hid = { who: old.hid.who, marks };
        forgetSer(st);
        j.bytes -= st.bytes;
        st.bytes = stepBytes(st);
        j.bytes += st.bytes;
      }
    }
  }

  // v49 X-1: kasaya elle (defterde satiri olmadan) yazilan tutarlarin ulke basina toplami, sirasi olmayan sekmenin yazdigi da. Adim iki ucundaki
  // toplami tasir: geri alirken masanin bu arada kasayi elle yazip yazmadigi buradan bilinir (server/undo-gov.js cashBack). Doner: onceki toplamlar
  // SPEC-v50: kasaya yazan islemin kendisi de tutulur (server/undo-cash.js). Doner: { was: onceki toplamlar, rows: ulke -> yazim }
  function note(j, s, before, kind) {
    const was = new Map();
    const rows = new Map();
    const seq = j.seq + 1;
    const time = kind === 'gov:settle' || (before.settings || {}).gameDate !== (s.settings || {}).gameDate;
    const govs = keyedOf(s, 'govs');
    let marks = null; // ulke -> siralardaki adimlarin kasa yazimlari (yalniz liste uzayinca gerekir)
    const queued = (id) => (marks = marks || cashSteps(j)).get(id) || [];
    for (const id of new Set([...Object.keys(before.govs), ...Object.keys(govs)])) {
      if (before.govs[id] === govs[id]) continue;
      const v = handShift(before.govs[id], govs[id]);
      const row = noteCash(j.cash, id, before.govs[id], govs[id], { seq, kind, time, hand: v, queued: () => queued(id) });
      if (row) { rows.set(id, row); j.seq = seq; bump(j); }
      if (!v) continue;
      was.set(id, j.hand.get(id) || 0);
      j.hand.set(id, (j.hand.get(id) || 0) + v);
      bump(j);
    }
    return { was, rows };
  }
  const cashSteps = (j) => {
    const out = new Map();
    for (const q of j.queues.values()) for (const st of [...q.undo, ...q.redo]) for (const e of st.ents) if (e.cash) { if (!out.has(e.id)) out.set(e.id, []); out.get(e.id).push(e.cash[0]); }
    return out;
  };

  // Islem uygulandiktan sonra cagrilir. Doner: null (siraya dokunulmadi) ya da
  //   { queued } | { merged } | { tooBig } | { cleared }, hepsinde evicted (baska adimlar dustu mu)
  // before: captureHistory'nin islemden once aldigi goruntu; res: applyOp sonucu (log: gunluk kaydi)
  function record(s, { profile, tab, op, res, before, now = Date.now() } = {}) {
    if (!s || !res || res.readOnly || !res.log) return null;
    const kind = res.log.action;
    const cls = historyClass(kind);
    if (cls === 'clear') { clearAll(s); return { cleared: true, evicted: false }; }
    if (!before || (cls !== 'undo' && (before.factions === s.factions || kind.startsWith('history:')))) return null; // geri alma baglarini kendisi yazdi (run)
    const j = journalOf(s, cls === 'undo');
    if (!j) return null;
    if (![...j.queues.values()].some((x) => x.undo.length || x.redo.length)) j.book = newBook(); // bagi soran adim kalmadi
    const { ents: all, vals } = diffHistory(before, s);
    const tone = noteOp(j.book, before, s, all);
    if (cls !== 'undo') { bump(j); return null; }
    const { was, rows } = note(j, s, before, kind);
    const q = queueOf(s, profile, tab, now);
    if (!q) return null;
    // SPEC-v25 9.2: yalniz bagi degisen ogeler ince kayit olur
    const ents = [];
    const links = [];
    for (const e of all) {
      const l = linkOnly(e);
      if (l) links.push(l); else ents.push(e);
    }
    const touched = kind === 'party:update' ? signsOf(before, s, res.log.target) : null;
    const signs = touched && touched.filter(readSign);
    if (!ents.length && !vals.length && !links.length && !(signs && signs.length)) return null;
    const continues = q.redo.length === 0;
    dropRedo(j, q); // yeni hamle ileri alma sirasini siler
    bump(j);
    const step = {
      kind,
      target: res.log.target || '',
      title: res.log.title || '',
      titleEn: res.log.titleEn || res.log.title || '',
      fields: Array.isArray(res.log.fields) ? res.log.fields.slice(0, 40)
        : (kind.endsWith(':update') && isObj(op) && isObj(op.patch) ? Object.keys(op.patch).slice(0, 40).map(String) : []),
      hint: hintOf(kind, op, ents),
      broad: !!res.broad,
      t: now,
      ents,
      vals,
      ...tone,
      mergeKey: mergeKeyOf(kind, op),
      bytes: 0,
    };
    if (links.length) step.links = links;
    if (signs) step.signs = signs; // bos da yazilir: adim girisleri bilir (eski surumun adimindan ayrilir)
    if (signs && ents.length) {
      const rest = restOf(s, step.target, new Set(touched.map((e) => e.id)));
      if (rest.length) step.rest = rest;
    }
    // A6: etiket neyin degistigini soylesin. Denge adimi degisen ayarlarin anahtarlarini, ad degisikligi eski adi tasir.
    if (kind === 'session:balance') step.fields = vals.filter((v) => v.coll === 'balance').map((v) => v.id).slice(0, 40);
    if (kind === 'item:update' && isObj(op)) {
      const e = ents.find((x) => x.coll === 'items' && x.id === op.id);
      const b = e && e.before;
      const a = e && e.after;
      if (b && a && ((b.title || '') !== (a.title || '') || (b.titleEn || '') !== (a.titleEn || ''))) {
        const was = String(b.title || b.titleEn || '').slice(0, 80);
        if (was) { step.was = was; step.wasEn = String(b.titleEn || b.title || '').slice(0, 80); }
      }
    }
    // G-1: varlik kayit aninda kimlere gorunuyordu (onceki hal islem oncesi katmanlarla, sonraki hal sonrakiyle)
    const profiles = Array.isArray(s.profiles) ? s.profiles : [];
    step.pids = new Set(profiles.filter((p) => p && !isAdmin(p)).map((p) => p.id));
    const layerBefore = layerLookup(before.layers);
    const layerAfter = layerLookup(s.layers);
    // SPEC-v35 (duzeltme K3): kart ve tesis icin ayni andaki devlet ogesi ve kart (tembel: yalniz gerektiginde kurulur)
    const ctxOf = (items, govs) => {
      let byId = null;
      return {
        item(id) { if (!byId) byId = layerLookup(items); return byId(id); },
        gov(id) { return isObj(govs) && hasOwn(govs, id) ? govs[id] : null; },
      };
    };
    const ctxBefore = ctxOf(before.items, before.govs);
    const ctxAfter = ctxOf(s.items, s.govs);
    const lists = new Map(); // ayni izleyici listesi tek nesne (200 kartta ayni 50 giris)
    const shared = (see) => { if (!Array.isArray(see)) return see; const k = see.join(); if (!lists.has(k)) lists.set(k, see); return lists.get(k); };
    for (const e of ents) {
      if (!SEEN_COLLS.has(e.coll)) continue;
      e.seeB = shared(viewersOf(e.coll, e.before, layerBefore, profiles, ctxBefore));
      e.seeA = shared(viewersOf(e.coll, e.after, layerAfter, profiles, ctxAfter));
    }
    // G-2: istihbarat acilisi faction'in taraflarina gore yazilir; geri/ileri alirken taraflar ayni olmali
    if ((kind === 'intel:reveal' || kind === 'intel:conceal') && isObj(op) && op.factionId) {
      const f = (Array.isArray(s.factions) ? s.factions : []).find((x) => x.id === op.factionId);
      if (f) step.deps = [{ id: f.id, parties: stable(f.parties ?? null) }];
    }
    const deps = revealDeps(kind, op, ents, s); // SPEC-v25 9.4
    if (deps) step.deps = deps;
    notePlays(s, step);
    // geri donuste girisleri izlemeyecek kartlar: adim delegasyonlarina dokunmadi (elle secilmis giris; yalniz ordu tabani kaymis olabilir),
    // tersi dokunurdu
    const quiet = movesPeople(step) ? [...followMembers(s, before).keys()].filter((id) => !ents.some((e) => e.coll === 'govs' && e.id === id && !delegationFree(e))) : [];
    if (quiet.length) step.quiet = quiet;
    const joins = isObj(res.data) && Array.isArray(res.data.joined) ? res.data.joined.filter((x) => isObj(x) && validId(x.from)) : [];
    const marks = [...new Set(joins.flatMap((x) => [x.from, ...(validId(x.into) && !ents.some((e) => e.coll === 'govs' && e.id === x.into) ? [x.into] : [])]))];
    if (marks.length) step.joins = marks.map((id) => ({ id, h: joinMark(before.govs[id]) }));
    noteHidden(j, s, step, 'after');
    for (const e of ents) if (e.coll === 'govs' && rows.has(e.id)) e.cash = rows.get(e.id);
    for (const e of ents) if (e.coll === 'govs') e.hand = { b: was.get(e.id) ?? (j.hand.get(e.id) || 0), a: j.hand.get(e.id) || 0 };
    // yeni adim kalemi yeniden yaratti (or. geri alinan katilim yeniden yapildi): eski "alinisi geri alindi" izi gecmez
    for (const e of ents) if (e.coll === 'govs' && e.after) for (const k of loansMade(e.before || {}, e.after)) if (j.gone.delete(`${e.id} ${k}`)) bump(j);
    step.bytes = stepBytes(step);
    if (step.bytes > stepMaxBytes) return { tooBig: true, evicted: false };
    const prev = q.undo[q.undo.length - 1];
    if (continues && prev && step.mergeKey && prev.mergeKey === step.mergeKey && now - prev.t <= mergeMs && chains(prev, step)) {
      for (const e of step.ents) {
        const pe = prev.ents.find((x) => x.coll === e.coll && x.id === e.id);
        pe.after = e.after;
        if (e.seeA !== undefined) pe.seeA = e.seeA;
        if (e.hid) pe.hid = joinHid(pe.hid, e.hid);
        if (e.hand) pe.hand = { b: pe.hand ? pe.hand.b : e.hand.b, a: e.hand.a };
        if (e.cash) pe.cash = joinCash(j.cash, e.id, pe.cash, e.cash);
      }
      for (const v of step.vals) prev.vals.find((x) => x.coll === v.coll && x.id === v.id).after = v.after;
      for (const l of step.links || []) prev.links.find((x) => x.id === l.id).after = l.after;
      if (step.quiet) prev.quiet = [...new Set([...(prev.quiet || []), ...step.quiet])];
      if (step.joins) prev.joins = [...(prev.joins || []), ...step.joins.filter((x) => !(prev.joins || []).some((y) => y.id === x.id))];
      forgetSer(prev);
      prev.t = now;
      mergeInk(j.book, s, prev, step);
      prev.title = step.title;
      prev.titleEn = step.titleEn;
      prev.broad = prev.broad || step.broad;
      if (!prev.was && step.was) { prev.was = step.was; prev.wasEn = step.wasEn; }
      j.bytes -= prev.bytes;
      // N-1: birlesen adimin her varligi basladigi hale donduyse (yazip eski metne donmek) adim bostur; sirada kalsaydi
      // sonraki Ctrl+Z "geri alindi" deyip ekranda hicbir seyi degistirmezdi
      if (prev.ents.every((e) => sameEntity(e.coll, e.before, e.after)) && prev.vals.every((v) => stable(v.before) === stable(v.after))
        && (prev.links || []).every((l) => l.before === l.after)) {
        q.undo.pop();
        for (const e of prev.ents) if (e.cash) joinCash(j.cash, e.id, e.cash, null);
        return { merged: true, vanished: true, evicted: false };
      }
      prev.bytes = stepBytes(prev);
      j.bytes += prev.bytes;
      return { merged: true, evicted: trim(j) };
    }
    q.undo.push(step);
    j.bytes += step.bytes;
    while (q.undo.length > maxSteps) j.bytes -= q.undo.shift().bytes;
    return { queued: true, evicted: trim(j) };
  }

  // v24 duzeltme K6: hamle geri donerken geride kalan girisler: { name?: gorunen ad, color?: n, signIns?: n } ya da null.
  // Yalniz Kriz Masasina giden yanitta durur. Yeni adimda yalniz hamleden sonra eklenen ya da baglanan giris (known: adimin bu
  // hamleden onceki girisleri ve rest); tasinip atlanani atlananlar soyler. Eski surumun adimi (signs yok) girisleri tasimaz.
  // Girisin silinmesi siraya girmez (signIns).
  function leftBehind(s, step, A, B, wanted, signInCount, known) {
    const out = {};
    const e = step.kind === 'party:update' ? step.ents.find((x) => x.coll === 'factions' && x[A] && x[B]) : null;
    if (e && step.signs) {
      Object.assign(out, strandedSignIns(s, e[A], e[B], known));
      if (A === 'before' && (out.name || out.color)) out.ahead = true; // ileri alma: "geri donmedi" degil "degismedi"
    } else if (e) {
      const f = (s.factions || []).find((x) => x.id === e.id);
      const ids = new Set(f && signInCount(f) ? f.parties.profiles : []);
      const linked = (s.profiles || []).filter((p) => p && !isAdmin(p) && ids.has(p.id));
      const named = e[A].name !== e[B].name ? linked.find((p) => String(p.displayName || '').trim() === e[A].name.trim()) : null;
      const colored = e[A].color !== e[B].color ? linked.filter((p) => String(p.color || '').toLowerCase() === e[A].color).length : 0;
      if (named) out.name = named.displayName;
      if (colored) out.color = colored;
    }
    let lost = 0;
    for (const e of step.ents) if (e.coll === 'factions' && wanted.has(e.id)) lost += Math.max(0, wanted.get(e.id) - signInCount(e[B]));
    if (lost) out.signIns = lost;
    return Object.keys(out).length ? out : null;
  }

  // history:undo / history:redo isleyicisinin cagirdigi adim. Doner:
  //   { empty: true } | { step (ust bilgi), applied, skipped: [{ kind, name, nameEn, why }], skippedCount, dropped }
  function run(s, profile, tab, dir, r, now = Date.now()) {
    const q = queueOf(s, profile, tab, now, false);
    const from = q ? (dir === 'undo' ? q.undo : q.redo) : null;
    const step = from && from[from.length - 1];
    if (!step) return { empty: true };
    const j = journalOf(s);
    const meta = stepMeta(step);
    const A = dir === 'undo' ? 'after' : 'before';
    const B = dir === 'undo' ? 'before' : 'after';
    const signInCount = (f) => (f && isObj(f.parties) && Array.isArray(f.parties.profiles) ? f.parties.profiles.length : 0);
    const wanted = new Map(step.ents.filter((e) => e.coll === 'factions' && !e[A] && e[B]).map((e) => [e.id, signInCount(e[B])]));
    const known = new Set([...(step.signs || []).map((e) => e.id), ...(step.rest || [])]);
    const view = viewOf(j.book, s.factions);
    const { factions } = s;
    const out = applyStep(s, step, dir, r, j.hand, j.cash, j.gone, j.book, view);
    const left = out.applied ? leftBehind(s, step, A, B, wanted, signInCount, known) : null;
    from.pop();
    j.bytes -= step.bytes;
    forgetSer(step);
    bump(j);
    if (out.applied) {
      keepTies(j.book, view, s.factions === factions ? view : viewOf(j.book, s.factions), s, out.tone.ties, out.tone);
      noteHidden(j, s, step, B);
      step.bytes = stepBytes(step);
      step.t = now;
      const to = dir === 'undo' ? q.redo : q.undo;
      to.push(step);
      j.bytes += step.bytes;
      while (to.length > maxSteps) j.bytes -= to.shift().bytes;
    }
    return {
      step: meta,
      ...(left ? { left } : {}),
      ...(out.lostLinks ? { lostLinks: out.lostLinks } : {}),
      target: step.target,
      applied: out.applied,
      skipped: out.skipped.slice(0, HISTORY_SKIPPED_SHOWN).map(({ e, why, link, linked }) => ({
        kind: e.coll, ...nameOf(e.coll, e.id, e[A] || e[B]), why, ...(link ? { link } : {}), ...(linked ? { linked } : {}),
      })),
      skippedCount: out.skipped.length,
      dropped: !out.applied,
    };
  }

  function info(s, profile, tab) {
    const q = queueOf(s, profile, tab, Date.now(), false);
    if (!q) return { ...EMPTY_INFO };
    return {
      undo: q.undo.length,
      redo: q.redo.length,
      undoStep: stepMeta(q.undo[q.undo.length - 1]),
      redoStep: stepMeta(q.redo[q.redo.length - 1]),
    };
  }

  // Butun siralar (kriz turuna ya da yedege donus). Doner: bir sey silindi mi
  // v19: kayitli gecmis henuz yuklenmemisse once yuklenir; temizlenen gecmis bir sonraki kayitta dosyadan da kalkar
  function clearAll(s) {
    const j = journalOf(s, false);
    if (!j) return false;
    const had = j.queues.size > 0 || !!j.held;
    j.held = false; // gecmis bilerek silindi: kilitli dosyadaki eski siralar da geri gelmez
    j.queues.clear();
    j.cash.clear();
    j.gone.clear();
    j.bytes = 0;
    if (had) bump(j);
    return had;
  }

  // v19: oturum dosyasiyla ayni adimda yazilacak gecmis metni. Doner: null (gecmis hic yuklenmedi ya da son yazimdan
  // beri degismedi) | { text, steps, bytes, done }. text '' ise gecmis bos (dosya kalkar). done() yazim basarili olunca
  // cagrilir; yazim dustuyse cagrilmaz ve bir sonraki kayit yeniden yazar. Her siranin ustten (en yeni) kesintisiz
  // adimlari diskBytes'a sigdigi kadar yazilir; en yeniler once (butun siralar arasinda zamana gore).
  function dump(s) {
    const j = s ? journals.get(s) : null;
    if (!j || j.ver === j.saved || !settle(s, j)) return null;
    const ver = j.ver;
    const lists = [];
    // silinen ya da Kriz Masasi olmaktan cikan hesabin sirasi diske gitmez (bellekte zaten kullanilamaz)
    const admins = new Set((Array.isArray(s.profiles) ? s.profiles : []).filter((p) => p && isAdmin(p)).map((p) => p.id));
    for (const q of j.queues.values()) {
      if (!admins.has(q.pid)) continue;
      for (const name of ['undo', 'redo']) {
        const arr = q[name];
        if (arr.length) lists.push({ q, name, arr, i: arr.length - 1, keep: 0 });
      }
    }
    const head = (q) => `{"profileId":${JSON.stringify(q.pid)},"tab":${JSON.stringify(q.tab)},"used":${Number.isFinite(q.used) ? q.used : 0},`;
    const sums = [...j.hand].filter(([, v]) => v);
    const hand = (sums.length ? `,"hand":${JSON.stringify(Object.fromEntries(sums))}` : '') + (j.cash.size ? `,"cash":${JSON.stringify(Object.fromEntries(j.cash))}` : '')
      + (j.gone.size ? `,"gone":${JSON.stringify([...j.gone].slice(-GONE_MAX))}` : '');
    const book = packBook(j.book);
    const ink = book ? `,"ink":${JSON.stringify(book)}` : '';
    const envelope = `{"v":${HISTORY_FILE_VERSION},"sid":${JSON.stringify(s.id)},"queues":[]${hand}${ink}}`;
    let room = diskBytes - Buffer.byteLength(envelope, 'utf8');
    let steps = 0;
    const charged = new Set(); // basligi butceden dusulmus siralar
    const open = new Set(lists);
    while (open.size) {
      let pick = null;
      for (const L of open) if (!pick || L.arr[L.i].t > pick.arr[pick.i].t) pick = L;
      const c = serializeStep(pick.arr[pick.i], packMin);
      // adim + ayirici virgul; siranin ilk adiminda siranin basligi ve iki bos dizi de
      const cost = c.n + 1 + (charged.has(pick.q) ? 0 : Buffer.byteLength(head(pick.q), 'utf8') + 24);
      if (cost > room) { open.delete(pick); continue; }
      charged.add(pick.q);
      room -= cost;
      pick.keep++;
      steps++;
      pick.i--;
      if (pick.i < 0) open.delete(pick);
    }
    const kept = new Map();
    for (const L of lists) {
      if (!L.keep) continue;
      if (!kept.has(L.q)) kept.set(L.q, { undo: [], redo: [] });
      kept.get(L.q)[L.name] = L.arr.slice(L.arr.length - L.keep).map((st) => serializeStep(st, packMin).json);
    }
    let text = '';
    if (steps) {
      const parts = [];
      for (const [q, k] of kept) {
        parts.push(`${head(q)}"undo":[${k.undo.join(',')}],"redo":[${k.redo.join(',')}]}`);
      }
      text = `{"v":${HISTORY_FILE_VERSION},"sid":${JSON.stringify(s.id)},"queues":[${parts.join(',')}]${hand}${ink}}`;
    }
    return {
      text,
      steps,
      left: lists.reduce((n, L) => n + L.arr.length, 0) - steps, // dosyaya sigmayan adim
      bytes: text ? Buffer.byteLength(text, 'utf8') : 0,
      done() { if (j.saved < ver) j.saved = ver; },
    };
  }

  return {
    record,
    info,
    clearAll,
    dump,
    // Sekmenin sirasi (applyOp'a ctx.history olarak verilir). Sekme anahtari yoksa ya da profil Kriz Masasi degilse null.
    forTab(s, profile, tab) {
      if (!s || !profile || !isAdmin(profile) || !validTabKey(tab)) return null;
      return {
        run: (dir, r, now) => run(s, profile, tab, dir, r, now),
        info: () => info(s, profile, tab),
      };
    },
    // testler ve olcum icin
    steps(s) {
      const j = journalOf(s, false);
      return j ? [...j.queues.values()].flatMap((q) => [...q.undo, ...q.redo]) : [];
    },
    stats(s) {
      const j = journalOf(s, false);
      if (!j) return { bytes: 0, tabs: 0, steps: 0 };
      let steps = 0;
      for (const q of j.queues.values()) steps += q.undo.length + q.redo.length;
      return { bytes: j.bytes, tabs: j.queues.size, steps };
    },
  };
}

// ---------------------------------------------------------------- islemler (ops.js H tablosuna eklenir)

// history:undo / history:redo: bu sekmenin sirasindaki son adimi geri ya da ileri alir. Sira ctx.history'de gelir
// (realtime.js verir; istemci veremez). Yapilacak adim yoksa ya da hicbir varlik geri alinamadiysa oturum degismez
// (rev ve gunluk yok); yanit durumu soyler. Gunluk kaydi asil hamlenin basligini ve turunu tasir (of).
export function registerHistoryOps(H, { fail }) {
  const NOT_HERE = ['Geri alma bu bağlantıda kullanılamıyor; sayfayı yenileyip yeniden deneyin',
    'Undo is not available on this connection; reload the page and try again'];
  const handler = (dir) => ({ admin: true, fn(s, P, op, r, ctx) {
    const h = ctx && ctx.history;
    if (!h || typeof h.run !== 'function') fail(NOT_HERE[0], NOT_HERE[1]);
    const out = h.run(dir, r);
    if (out.empty) {
      r.readOnly = true;
      r.data = { history: { dir, empty: true } };
      return;
    }
    r.target = out.target || '';
    r.title = out.step.title || '';
    r.titleEn = out.step.titleEn || out.step.title || '';
    r.of = {
      action: out.step.action,
      ...(out.step.fields ? { fields: out.step.fields } : {}),
      ...(out.step.hint ? { hint: out.step.hint } : {}),
      ...(out.step.was ? { was: out.step.was, wasEn: out.step.wasEn } : {}),
    };
    if (!out.applied) r.readOnly = true;
    r.data = {
      history: { dir, step: out.step, ...(out.left ? { left: out.left } : {}), ...(out.lostLinks ? { lostLinks: out.lostLinks } : {}), applied: out.applied, skipped: out.skipped, skippedCount: out.skippedCount, dropped: out.dropped },
    };
  } });
  H['history:undo'] = handler('undo');
  H['history:redo'] = handler('redo');
}
