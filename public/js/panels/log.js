// Sol panel, Gecmis sekmesi (yalniz Kriz Masasi): kriz turlari (elle) + otomatik yedekler + olay gunlugu
// (docs/SPEC-v3.md 5). Tur adi tek kutudur. Sade duzen (docs/denetim/v3-tasarim.md T15): tek satirlik kayit
// durumu + "Nasil calisir?" acilir; turlar ve yedekler sayili, katlanir basliklar; gunluk ilk acilista gorunur.
import { store } from '../store.js';
import { op } from '../api.js';
import { el, clear, toast, confirmBox, guard, fmtTime, fmtWhen, modal, errorMessage, emptyState, helpHint } from '../ui.js';
import { svgIcon, flyToGeometry, promptText, localeCompare, countryChangeRemoved, applyCountryDraft } from '../map.js';
import { mainlandOf } from '../view-copy.js';
import { markWrite, markLocal, syncOfflineControls } from '../offline.js';
import { t, pick, getLang } from '/shared/i18n.js';
import { newsParts } from '/shared/gov-news.js';
import { loggedPair, mapSame, withPointName } from '/shared/given-names.js';
import * as M from '../gov-model.js';
import { conditionsOf, conditionsText, fmtGameDate, isIsoDate } from '../gamedate.js';
import { compareBulletinText } from '../updates.js';
import { roundsHeaderActions, roundRowActions, isRoundWriteLocked, onRoundActionsChange } from '../round-actions.js';
import { nextRoundNumber, roundToDrop, savePointNames } from '../rounds.js';
import { dropText, droppedText } from '../round-text.js';
import { restoredText } from './party-match.js';

const MAX_SHOWN = 300;
const LS_HIST_OPEN = 'zorby.histOpen';
const LS_SETTINGS_TAGS = 'zorby.logSettingsTags';
const SETTINGS_TAGS_MAX = 200;

const ACTION_LABELS = {
  'item:create': ['öğe ekledi', 'added an item'],
  'item:update': ['öğeyi güncelledi', 'updated an item'],
  'item:delete': ['öğeyi sildi', 'deleted an item'],
  'items:bulkUpdate': ['öğeleri toplu güncelledi', 'bulk-updated items'],
  'layer:create': ['katman ekledi', 'added a layer'],
  'layer:update': ['katmanı güncelledi', 'updated a layer'],
  'layer:delete': ['katmanı sildi', 'deleted a layer'],
  'layer:reorder': ['katmanları sıraladı', 'reordered the layers'],
  'item:reorder': ['öğeleri sıraladı', 'reordered items'], // SPEC-v31
  'layer:applyVisibility': ['katman görünürlüğünü atadı', 'assigned layer visibility'],
  'country:update': ['ülkeyi değiştirdi', 'changed a country'],
  'publish:linked': ['değişikliği herkese yayınladı', 'published a change'],
  'country:reset': ['ülke değişikliğini sıfırladı', 'reset a country change'],
  'country:batch': ['toprak işlemi yaptı', 'made a territory change'],
  'profile:create': ['giriş ekledi', 'added a sign-in'],
  'profile:update': ['girişi güncelledi', 'updated a sign-in'],
  'profile:delete': ['girişi sildi', 'deleted a sign-in'],
  'group:create': ['grup ekledi', 'added a group'],
  'group:update': ['grubu güncelledi', 'updated a group'],
  'group:delete': ['grubu sildi', 'deleted a group'],
  // v38: renk etiketi kavrami arayuzden kalkti; eski palette:* kayitlari lejant rengi olarak okunur
  'palette:create': ['lejant rengi ekledi', 'added a legend color'],
  'palette:update': ['lejant rengini güncelledi', 'updated a legend color'],
  'palette:delete': ['lejant rengini sildi', 'deleted a legend color'],
  'palette:reorder': ['lejant renklerini sıraladı', 'reordered the legend colors'],
  'session:create': ['oturumu açtı', 'opened the session'],
  'session:update': ['oturum ayarlarını değiştirdi', 'changed the session settings'],
  'session:import': ['projeyi içe aktardı', 'imported the project'],
  'bulk:import': ['içe aktarma yaptı', 'ran an import'],
  'snapshot:create': ['kayıt noktası aldı', 'took a save point'],
  'snapshot:restore': ['kayıt noktasına geri döndü', 'returned to a save point'],
  'snapshot:update': ['kayıt noktasını yeniden adlandırdı', 'renamed a save point'],
  'snapshot:delete': ['kayıt noktasını sildi', 'deleted a save point'],
  'backup:restore': ['otomatik yedeğe geri döndü', 'restored an automatic backup'],
  'faction:create': ['taraf ordusu ekledi', 'added a party army'],
  'faction:update': ['taraf ordusunu güncelledi', 'updated a party army'],
  'faction:delete': ['taraf ordusunu sildi', 'deleted a party army'],
  'faction:relation': ['taraf ilişkisini değiştirdi', 'changed a party relation'],
  'faction:prisoners': ['esir sayısını güncelledi', 'updated a prisoner count'],
  'unit:surrender': ['birliği teslim aldı', 'took the surrender of a unit'], // SPEC-v47 C1
  'unitType:create': ['birlik türü ekledi', 'added a unit type'],
  'unitType:update': ['birlik türünü güncelledi', 'updated a unit type'],
  'unitType:delete': ['birlik türünü sildi', 'deleted a unit type'],
  'battle:simulate': ['çatışmayı simüle etti', 'simulated a battle'],
  'battle:strike': ['uzaktan vuruş yaptı', 'carried out a ranged strike'],
  'battle:apply': ['sonuçları haritaya uyguladı', 'applied results to the map'],
  'battle:delete': ['çatışma raporunu sildi', 'deleted a battle report'],
  // SPEC-v6 3
  'item:repair': ['araçları onardı', 'repaired vehicles'],
  'item:resupply': ['ikmal yaptı', 'resupplied units'],
  // SPEC-v9 1.4: "Yaralılar birliğe döndü / Wounded returned to the unit", gunlukteki "kim + ne yaptı" bicimine uygun
  'item:recover': ['yaralıları birliğe döndürdü', 'returned the wounded to the unit'],
  'session:balance': ['denge ayarlarını değiştirdi', 'changed the balance settings'],
  'intel:reveal': ['istihbaratı bir tarafın girişlerine açtı', 'revealed intelligence to the sign-ins of a party'],
  'intel:scan': ['istihbarat taraması yaptı', 'ran an intelligence scan'],
  'intel:conceal': ['istihbarat açılışını geri aldı', 'undid an intelligence reveal'],
  'lastSeen:delete': ['son bilinen konum işaretini kaldırdı', 'removed a last known position mark'], // v19
  // SPEC-v9 2.1: kriz bulteni
  'bulletin:add': ['bülten yayınladı', 'published a bulletin'],
  'bulletin:update': ['bülteni güncelledi', 'updated a bulletin'],
  'bulletin:delete': ['bülteni sildi', 'deleted a bulletin'],
  // SPEC-v14 4.1: sabit bulten
  'bulletin:pin': ['bülteni sabitledi', 'pinned a bulletin'],
  'bulletin:unpin': ['bültenin sabitlemesini kaldırdı', 'unpinned a bulletin'],
  // SPEC-v14 2.2: oturum geri sayimi. Kaydin fields[0]'i eylemdir; etiket TIMER_LABELS'tan (timerActionPair)
  'session:timer': ['geri sayımı değiştirdi', 'changed the countdown'],
  // SPEC-v15 5: acilis gorunumu ve kayitli gorunumler
  'profile:homeView': ['açılış görünümünü değiştirdi', 'changed an opening view'],
  'view:save': ['görünüm kaydetti', 'saved a view'],
  'view:update': ['görünümü güncelledi', 'updated a view'],
  'view:delete': ['görünümü sildi', 'deleted a view'],
  // SPEC-v16 3.1: coklu secim islemleri (kol A satirlari capanin ustunde durur)
  'items:move': ['öğeleri taşıdı', 'moved items'],
  'items:delete': ['öğeleri sildi', 'deleted items'],
  'items:createMany': ['öğe ekledi', 'added items'], // SPEC-v16 3.3 (kol A3): coklu Cogalt ve yapistirma
  // SPEC-v16 A: coklu secim (items:move, items:delete, items:createMany)
  // ---- SPEC-v16 kol ayraci (A ustune, D altina yazar; bu satir kalir) ----
  // SPEC-v16 D: hazir guncellemeler (prepared:*)
  'prepared:save': ['hazır güncelleme kaydetti', 'saved a prepared update'],
  'prepared:update': ['hazır güncellemeyi değiştirdi', 'changed a prepared update'],
  'prepared:move': ['hazır güncellemenin sırasını değiştirdi', 'reordered a prepared update'],
  'prepared:delete': ['hazır güncellemeyi sildi', 'deleted a prepared update'],
  'prepared:publish': ['hazır güncellemeyi yayınladı', 'published a prepared update'],
  // v24 taraf islemleri (server/ops-party.js)
  'party:create': ['taraf ekledi', 'added a party'],
  'party:update': ['tarafı güncelledi', 'updated a party'],
  'party:link': ['girişi tarafa bağladı', 'linked a sign-in to a party'],
  'party:joinVisibility': ['eski ikonları girişe açtı', 'opened earlier icons to a sign-in'],
  'party:legend': ['tarafın lejant satırını değiştirdi', 'changed the legend row of a party'],
  'faction:relations': ['taraf ilişkilerini değiştirdi', 'changed party relations'],
  // SPEC-v25 7.7: birlik ve komutanlik islemleri (server/ops-units.js)
  'unit:split': ['birliği böldü', 'split a unit'],
  'unit:merge': ['birlikleri birleştirdi', 'merged units'],
  'unit:reinforce': ['takviye gönderdi', 'sent reinforcements'],
  'command:create': ['komutanlık kurdu', 'created a command'],
  'command:assign': ['birlikleri komutanlığa bağladı', 'attached units to a command'],
  'command:dissolve': ['komutanlığı kaldırdı', 'removed a command'],
  'command:setFaction': ['komutanlığın tarafını değiştirdi', 'changed the party of a command'],
  // SPEC-v35: hukumet karti ve kasa (server/ops-gov.js)
  'gov:update': ['ülke durumunu değiştirdi', 'changed a country status'],
  'gov:reset': ['ülke durumunu sildi', 'deleted a country status'],
  'gov:settle': ['gelir ve giderleri işledi', 'processed income and expenses'],
  'gov:fromHere': ['ülkeleri bugünkü hâlleriyle oyun tarihinden sürdürdü', 'continued the countries from the game date as they are'],
  'gov:join': ['ülke durumlarını birleştirdi', 'joined country statuses'],
  'gov:share': ['ülke durumunu paylaştırdı', 'shared a country status'],
  'gov:remap': ['ülkeyi haritaya göre yeniden hesapladı', 'recalculated a country from the map'],
  'gov:ledger': ['kasaya hareket yazdı', 'recorded a treasury movement'],
  // SPEC-v39 4.7: kur tablosu, borc kalemleri ve bagli ekonomi (server/ops-fx.js, server/ops-gov.js)
  'fx:update': ['kurları değiştirdi', 'changed exchange rates'],
  'gov:loan': ['borç işlemi yaptı', 'recorded a debt operation'],
  'gov:ease': ['borcu yapılandırdı', 'restructured a debt'],
  'gov:pay': ['ülkeden ülkeye para gönderdi', 'moved money between countries'], // SPEC-v47 B1 (server/ops-gov-pay.js)
  'gov:aid': ['dış desteği değiştirdi', 'changed foreign support'],
  'gov:model': ['bağlı ekonomiyi değiştirdi', 'changed the linked economy'],
  // SPEC-v41 5.3, 5.4 (server/ops-gov-ties.js)
  'gov:tie': ['ülkeler arası bağı değiştirdi', 'changed a tie between countries'],
  'gov:politics': ['hükümeti değiştirdi', 'changed a government'],
  'gov:crisis': ['olay başlattı', 'started an event'], // SPEC-v42 1 (server/ops-gov-crises.js)
  // SPEC-v44 2.1, 2.2 (server/ops-pacts.js)
  'pact:sign': ['anlaşma ya da karar yazdı', 'recorded an agreement or decision'],
  'pact:update': ['anlaşmayı değiştirdi', 'changed an agreement'],
  'pact:end': ['anlaşmayı sona erdirdi', 'ended an agreement'],
  'pact:delete': ['anlaşmanın kaydını sildi', 'deleted the record of an agreement'],
  'agenda:add': ['hatırlatma ekledi', 'added a reminder'],
  'agenda:remove': ['hatırlatmayı kaldırdı', 'removed a reminder'],
  'agenda:move': ['varan birliği taşıdı', 'moved a unit that arrived'],
  // SPEC-v42 2 (server/ops-gov-setup.js)
  'gov:setup': ['ülke kurdu', 'set up a country'],
  'gov:player': ['ülkeyi oynayan tarafı değiştirdi', 'changed the party playing a country'],
  // SPEC-v12 2: geri al / ileri al. Satirin devami asil hamlenin etiketidir (kaydin `of` alani, stepPair)
  // v12 duzeltme A7: oteki satirlarla ayni kalip ("Kriz Masası geri aldı: A Ordusu taşındı")
  'history:undo': ['geri aldı:', 'undid:'],
  'history:redo': ['ileri aldı:', 'redid:'],
};

// SPEC-v14 2.2: session:timer kaydinin eylemi (fields[0]); ham start/extend/stop kelimesi hic gorunmez. Bilinmeyen
// eylemde null (genel etiket kalir). Doner: [TR, EN] ya da null
const TIMER_LABELS = {
  start: ['geri sayım kurdu', 'set a countdown'],
  extend: ['geri sayımı uzattı', 'extended the countdown'],
  label: ['geri sayımın etiketini değiştirdi', 'renamed the countdown'],
  stop: ['geri sayımı durdurdu', 'stopped the countdown'],
};
export function timerActionPair(fields) {
  const a = Array.isArray(fields) && typeof fields[0] === 'string' ? fields[0] : '';
  return Object.prototype.hasOwnProperty.call(TIMER_LABELS, a) ? TIMER_LABELS[a] : null;
}

// ---------------------------------------------------------------- hamle etiketi (SPEC-v12 2: geri al / ileri al)
// Geri alinabilir her hamlenin kisa, edilgen etiketi: "A Ordusu taşındı", "Cephe katmanı silindi". {x} hamlenin
// gunluk basligidir (varligin adi). Ust cubuktaki geri/ileri dugmelerinin ipucu, sonuc bildirimi ve gunlukteki
// "Geri alındı: ..." satiri ayni etiketi kullanir (public/js/undo.js). Listede olmayan hamle yukaridaki genel etikete duser.
const STEP_LABELS = {
  'item:create': ['{x} eklendi', '{x} added'],
  'item:update': ['{x} değiştirildi', '{x} changed'],
  'item:delete': ['{x} silindi', '{x} deleted'],
  'items:bulkUpdate': ['{x} toplu güncellendi', '{x} bulk-updated'],
  'layer:create': ['{x} katmanı eklendi', 'Layer {x} added'],
  'layer:update': ['{x} katmanı değiştirildi', 'Layer {x} changed'],
  'layer:delete': ['{x} katmanı silindi', 'Layer {x} deleted'],
  'layer:reorder': ['Katman sırası değiştirildi', 'Layer order changed'],
  'item:reorder': ['Öğe sırası değiştirildi', 'Item order changed'], // SPEC-v31
  'layer:applyVisibility': ['{x} katmanının görünürlüğü atandı', 'Visibility set for layer {x}'],
  'country:update': ['{x} değiştirildi', '{x} changed'],
  'country:reset': ['{x} değişikliği sıfırlandı', 'Change to {x} reset'],
  'country:batch': ['{x}', '{x}'],
  'publish:linked': ['{x} yayınlandı', '{x} published'],
  'palette:create': ['{x} lejant rengi eklendi', 'Legend color {x} added'],
  'palette:update': ['{x} lejant rengi değiştirildi', 'Legend color {x} changed'],
  'palette:delete': ['{x} lejant rengi silindi', 'Legend color {x} deleted'],
  'palette:reorder': ['Lejant rengi sırası değiştirildi', 'Legend color order changed'],
  'session:update': ['Oturum ayarı değiştirildi', 'Session setting changed'],
  'session:balance': ['Denge ayarları değiştirildi', 'Balance settings changed'],
  'bulk:import': ['İçe aktarma: {x}', 'Import: {x}'],
  'faction:create': ['{x} tarafının ordusu eklendi', 'Army of {x} added'],
  'faction:update': ['{x} tarafının ordusu değiştirildi', 'Army of {x} changed'],
  'faction:delete': ['{x} tarafının ordusu silindi', 'Army of {x} deleted'],
  'faction:prisoners': ['{x}', '{x}'],
  'unit:surrender': ['{x}', '{x}'],
  'faction:relation': ['{x} ilişkisi değiştirildi', 'Relation {x} changed'],
  'unitType:create': ['{x} birlik türü eklendi', 'Unit type {x} added'],
  'unitType:update': ['{x} birlik türü değiştirildi', 'Unit type {x} changed'],
  'unitType:delete': ['{x} birlik türü silindi', 'Unit type {x} deleted'],
  'battle:apply': ['Sonuçlar haritaya uygulandı ({x})', 'Results applied to the map ({x})'],
  'battle:delete': ['{x} raporu silindi', 'Report {x} deleted'],
  'item:repair': ['{x}: araçlar onarıldı', '{x}: vehicles repaired'],
  'item:recover': ['{x}: yaralılar birliğe döndü', '{x}: wounded returned to the unit'],
  'item:resupply': ['{x} ikmal edildi', '{x} resupplied'],
  'intel:reveal': ['{x}: istihbarat açıldı', '{x}: intelligence revealed'],
  'intel:conceal': ['{x}: istihbarat açılışı geri alındı', '{x}: intelligence reveal undone'],
  'lastSeen:delete': ['{x} kaldırıldı', '{x} removed'], // v19: baslik "Son bilinen konum işareti" ya da "{n} son bilinen konum işareti"
  // SPEC-v16 3.1 (kol A1): basligi "{n} öğe"
  'items:move': ['{x} taşındı', '{x} moved'],
  'items:delete': ['{x} silindi', '{x} deleted'],
  'items:createMany': ['{x} eklendi', '{x} added'], // SPEC-v16 3.3 (kol A3)
  // v24 taraf islemleri; faction:relations basligi "A / B" ya da "{n} ilişki"
  'party:update': ['{x} tarafı değiştirildi', 'Party {x} changed'],
  'party:link': ['{x}: giriş bağlandı', '{x}: sign-in linked'],
  'party:joinVisibility': ['{x}: eski ikonlar açıldı', '{x}: earlier icons opened'],
  'party:legend': ['{x}: lejant satırı değiştirildi', '{x}: legend row changed'],
  'faction:relations': ['İlişkiler değiştirildi: {x}', 'Relations changed: {x}'],
  // SPEC-v25 7.7; command:assign'in basligi komutanlik ya da (bag kaldirmada, fields ['detach']) "{n} öğe"
  'unit:split': ['{x} bölündü', '{x} split'],
  'unit:merge': ['{x}: birlikler birleştirildi', '{x}: units merged'],
  'unit:reinforce': ['{x}: takviye geldi', '{x}: reinforced'],
  'command:create': ['{x}: komutanlık kuruldu', '{x}: command created'],
  'command:assign': ['{x}: birlikler bağlandı', '{x}: units attached'],
  'command:dissolve': ['{x}: komutanlık kaldırıldı', '{x}: command removed'],
  'command:setFaction': ['{x}: komutanlığın tarafı değiştirildi', '{x}: party of the command changed'],
  // SPEC-v35: basligi ulkenin ya da devletin adi (gov:settle cok kartta "{n} ülke")
  'gov:update': ['{x}: ülke durumu değiştirildi', '{x}: country status changed'],
  'gov:reset': ['{x}: ülke durumu silindi', '{x}: country status deleted'],
  'gov:settle': ['{x}: gelir ve giderler işlendi', '{x}: income and expenses processed'],
  'gov:fromHere': ['{x}: oyun tarihinden sürdürüldü', '{x}: continued from the game date'],
  'gov:join': ['{x}: ülke durumları birleşti', '{x}: country statuses joined'],
  'gov:share': ['{x}: ülke durumu paylaşıldı', '{x}: country status shared'],
  'gov:remap': ['{x}: haritaya göre yeniden hesaplandı', '{x}: recalculated from the map'],
  'gov:ledger': ['{x}: kasa hareketi yazıldı', '{x}: treasury movement recorded'],
  // SPEC-v39: fx:update basligi "Kurlar", oteki ikisi ulkenin adi
  'fx:update': ['{x} değiştirildi', '{x} changed'],
  'gov:loan': ['{x}: borç işlemi', '{x}: debt operation'],
  'gov:ease': ['{x}: borç yapılandırıldı', '{x}: debt restructured'],
  'gov:pay': ['{x}: hibe verildi', '{x}: grant given'], // basligi "A → B"; fields [grant | loan]
  'gov:aid': ['{x}: dış destek değişti', '{x}: foreign support changed'],
  'gov:model': ['{x}: bağlı ekonomi değiştirildi', '{x}: linked economy changed'],
  'gov:tie': ['{x}: ülkeler arası bağ değişti', '{x}: tie between countries changed'], // basligi "A / B"; fields [tur, on | off]
  'gov:politics': ['{x}: hükümet değişti', '{x}: government changed'],
  'gov:crisis': ['{x}: olay başladı', '{x}: event started'], // fields [start | end]
  'gov:setup': ['{x} kuruldu', '{x} set up'],
  'gov:player': ['{x}: oynayan taraf değişti', '{x}: playing party changed'],
  'pact:sign': ['{x} yürürlüğe girdi', '{x} in force'],
  'pact:update': ['{x} değiştirildi', '{x} changed'],
  'pact:end': ['{x} sona erdi', '{x} ended'],
  'pact:delete': ['{x}: kaydı silindi', '{x}: record deleted'],
  'agenda:add': ['{x}: hatırlatma eklendi', '{x}: reminder added'],
  'agenda:remove': ['{x}: hatırlatma kaldırıldı', '{x}: reminder removed'],
  'agenda:move': ['{x} varış yerine taşındı', '{x} moved to its destination'],
};
const TIE_PAIRS = {
  'sanction.on': ['{x}: yaptırım uygulandı', '{x}: sanctions imposed'], 'sanction.off': ['{x}: yaptırım kaldırıldı', '{x}: sanctions lifted'],
  'trade.on': ['{x}: ticaret anlaşması yapıldı', '{x}: trade agreement made'], 'trade.off': ['{x}: ticaret anlaşması bitti', '{x}: trade agreement ended'],
};
// Adsiz ogenin gunluk basligi oge tipidir (server/ops.js setTitle); etikette tip kodu yerine sade bir ad
const STEP_ITEM_TYPES = new Set(['marker', 'polygon', 'line', 'arrow', 'circle', 'label']);

// v12 duzeltme A6: hamle yalniz bu alanlara mi dokundu (ad, aciklama)? Etiket neyin degistigini soyler.
function onlyFields(fields, allowed) {
  const list = Array.isArray(fields) ? fields.map(String) : [];
  return list.length > 0 && list.every((k) => allowed.includes(k));
}

// A6 kapanis: denge ayarlarinin adlari Savas panelinin tablosundadir; panel yuklenince adlandiriciyi buraya kaydeder
// (war.js bu dosyayi ice aktarir, tersi degil). Kayit yoksa genel etiket kalir. fn(anahtar) -> [TR, EN] ya da null
let balanceNamer = null;
export function setBalanceNamer(fn) {
  balanceNamer = typeof fn === 'function' ? fn : null;
}

// v49: eski satir ogenin o gunku tek dilli adini iki alanda da ayni tasir. Adi uygulama verdiyse gorunuste iki dillidir, kayda dokunulmaz;
// kullanicinin yazdigi ad oldugu gibi kalir (shared/given-names.js loggedPair)
function namePair(action, tr, en, target = '') {
  if (!tr || (en && en !== tr)) return null;
  const item = /^i_/.test(target) ? store.view().itemsById.get(target) || null : null;
  const type = action.startsWith('unitType:') ? (store.raw.unitTypes || []).find((x) => x.id === target) || null : null;
  return loggedPair(action, tr, { item, type });
}

// meta: { action, title, titleEn, fields?, hint?, was?, wasEn? } (sunucunun adim ust bilgisi ya da gunluk kaydinin of + basligi).
// Doner: [TR, EN]
export function stepPair(meta) {
  const m = meta && typeof meta === 'object' ? meta : {};
  const action = String(m.action || '');
  let tr = String(m.title || m.titleEn || '').trim();
  let en = String(m.titleEn || m.title || '').trim();
  const own = namePair(action, tr, en, m.target);
  if (own) [tr, en] = own;
  if (action.startsWith('item:') && (!tr || STEP_ITEM_TYPES.has(tr))) { tr = 'Adsız öğe'; en = 'Untitled item'; }
  let pair = Object.prototype.hasOwnProperty.call(STEP_LABELS, action) ? STEP_LABELS[action] : null;
  if (action === 'item:update' && m.hint === 'move') pair = ['{x} taşındı', '{x} moved'];
  else if (action === 'item:update' && m.hint === 'shape') pair = ['{x}: şekli değiştirildi', '{x}: shape changed'];
  else if (action === 'item:update' && onlyFields(m.fields, ['title', 'titleEn'])) {
    // A6 kapanis: sunucu eski adi verdiyse etiket onu da soyler (geri alininca oge o ada doner)
    const was = String(m.was || '').trim();
    const wasEn = String(m.wasEn || m.was || '').trim();
    const old = namePair(action, was, wasEn, m.target) || [was, wasEn];
    // yalniz oteki dildeki ad degistiyse bu dilde eski ad yenisiyle aynidir: yinelenmez
    pair = [
      old[0] && old[0] !== tr ? `{x}: adı değiştirildi (önceki ad: ${old[0]})` : '{x}: adı değiştirildi',
      old[1] && old[1] !== en ? `{x}: name changed (was: ${old[1]})` : '{x}: name changed',
    ];
  }
  else if (action === 'item:update' && onlyFields(m.fields, ['description', 'descriptionEn'])) pair = ['{x}: açıklaması değiştirildi', '{x}: description changed'];
  // SPEC-v35 4.3: ikon panelindeki "Ekonomi" bolumu (tesis yap, rakam, durum, kaldir) yalniz economy alanini yazar
  else if (action === 'item:update' && onlyFields(m.fields, ['economy'])) pair = ['{x}: ekonomik tesis değiştirildi', '{x}: economic facility changed'];
  else if (action === 'session:update') {
    const list = Array.isArray(m.fields) ? m.fields.map(String) : [];
    const name = list.includes('name') || list.includes('nameEn');
    const date = list.includes('gameDate');
    const cond = list.includes('conditions');
    if (list.length && list.every((f) => f === 'admin1')) pair = ['İl sınırları değiştirildi', 'Province borders changed'];
    // SPEC-v29 2.3: Hesap menusu > Komite > "Sinirlari illere oturt" (settings.borderBase)
    else if (list.length && list.every((f) => f === 'borderBase')) pair = ['Sınırlar illere oturtuldu', 'Borders fitted to provinces'];
    else if (name && !date && !cond) pair = ['Oturum adı değiştirildi', 'Session name changed'];
    else if (date && cond) pair = ['Oyun tarihi ve koşullar değiştirildi', 'Game date and conditions changed'];
    else if (date) pair = ['Oyun tarihi değiştirildi', 'Game date changed'];
    else if (cond) pair = ['Saat ve hava değiştirildi', 'Time of day and weather changed'];
  } else if (action === 'party:update' && onlyFields(m.fields, ['color'])) pair = ['{x}: rengi değiştirildi', '{x}: color changed'];
  else if (action === 'party:update' && onlyFields(m.fields, ['name'])) pair = ['{x}: adı değiştirildi', '{x}: name changed'];
  // yalniz giris ("Eşitle", server/ops-party.js fields: ['signIn', ...])
  else if (action === 'party:update' && Array.isArray(m.fields) && m.fields[0] === 'signIn') {
    const name = m.fields.includes('name');
    pair = name && m.fields.includes('color') ? ['{x}: girişin adı ve rengi eşitlendi', '{x}: sign-in name and color matched']
      : name ? ['{x}: girişin adı eşitlendi', '{x}: sign-in name matched'] : ['{x}: girişin rengi eşitlendi', '{x}: sign-in color matched'];
  }
  else if (action === 'gov:tie' && Array.isArray(m.fields) && TIE_PAIRS[m.fields.join('.')]) pair = TIE_PAIRS[m.fields.join('.')];
  else if (action === 'gov:pay' && onlyFields(m.fields, ['loan'])) pair = ['{x}: borç verildi', '{x}: loan given'];
  else if (action === 'gov:aid' && onlyFields(m.fields, ['off'])) pair = ['{x}: dış destek kapatıldı', '{x}: foreign support switched off'];
  else if (action === 'gov:crisis' && onlyFields(m.fields, ['end'])) pair = ['{x}: olay bitti', '{x}: event ended'];
  else if (action === 'gov:setup' && onlyFields(m.fields, ['refresh'])) pair = ['{x}: gerçek veriler yüklendi', '{x}: real data loaded'];
  else if (action === 'gov:setup' && onlyFields(m.fields, ['fill'])) pair = ['{x}: oyun değeriyle dolduruldu', '{x}: filled with game values'];
  else if (action === 'gov:politics' && Array.isArray(m.fields) && m.fields[0] === 'election') pair = ['{x}: seçim yapıldı', '{x}: election held'];
  else if (action === 'gov:politics' && Array.isArray(m.fields) && m.fields[0] === 'fell') pair = ['{x}: hükümet düştü', '{x}: the government fell'];
  else if (action === 'command:assign' && onlyFields(m.fields, ['detach'])) pair = ['{x}: komutanlık bağı kaldırıldı', '{x}: detached from its command'];
  else if (action === 'session:balance' && balanceNamer && Array.isArray(m.fields) && m.fields.length === 1) {
    const name = balanceNamer(String(m.fields[0]));
    if (Array.isArray(name) && name[0]) pair = [`Denge ayarı değiştirildi: ${name[0]}`, `Balance setting changed: ${name[1] || name[0]}`];
  }
  if (!pair) {
    const base = (action === 'session:timer' && timerActionPair(m.fields)) || ACTION_LABELS[action];
    if (!base) return [tr || action, en || action];
    return [tr ? `${tr}: ${base[0]}` : base[0], en ? `${en}: ${base[1]}` : base[1]];
  }
  const fill = (tpl, x) => (tpl.includes('{x}') ? tpl.replace('{x}', x || '?') : tpl);
  return [fill(pair[0], tr), fill(pair[1], en)];
}

export function stepText(meta) {
  const pair = stepPair(meta);
  return t(pair[0], pair[1]);
}

const isHistoryEntry = (e) => !!e && (e.action === 'history:undo' || e.action === 'history:redo');
// Geri/ileri alma kaydi asil hamlenin kategorisinde listelenir (suzgec: "Ogeler" secilince geri alinan oge de gelir)
const logAction = (e) => (isHistoryEntry(e) && e.of && typeof e.of.action === 'string' ? e.of.action : e.action);

// "item:" ya da "session:" ile baslasa da Savas filtresine girenler (SPEC-v6 4)
const WAR_ACTIONS = new Set(['item:repair', 'item:recover', 'item:resupply', 'session:balance']);

const CATEGORIES = [
  ['', 'Tüm eylemler', 'All actions'],
  ['item', 'Öğeler', 'Items'],
  ['layer', 'Katmanlar', 'Layers'],
  ['country', 'Ülkeler', 'Countries'],
  ['profile', 'Taraflar ve gruplar', 'Parties and groups'],
  ['snapshot', 'Kayıt noktaları ve yedekler', 'Save points and backups'],
  ['war', 'Savaş', 'War'],
  ['bulletin', 'Bülten', 'Bulletin'],
  ['other', 'Oturum ve içe aktarma', 'Session and import'],
];

// Gunluk satirindaki kategori simgesi (BM-14, G-18): renkli kenar yerine sessiz simge + ipucu; renk anlam tasimaz
const CATEGORY_ICON = {
  item: 'marker', layer: 'layers', country: 'globe', profile: 'users',
  snapshot: 'history', war: 'target', bulletin: 'bell', other: 'settings',
};
const categoryText = (key) => {
  const c = CATEGORIES.find(([k]) => k === key);
  return c ? t(c[1], c[2]) : key;
};

// Sunucunun otomatik "geri yukleme oncesi" goruntusu (tur numarasi sayilirken atlanir). Sayim shared/rounds.js'tedir; iki kuralin ayni
// kaldigini testler buradan okur (v15-iskelet, v17-iskelet)
const AUTO_SNAPSHOT_RE = /^(Geri yükleme öncesi|Before restore)/i;

// ---------------------------------------------------------------- oturum ayari kaydinin etiketi (v6-arayuz bulgu 8)
// Sunucunun session:update kaydi neyin degistigini tasimaz; "oturum ayarlarini degistirdi" oyun tarihi icin anlasilmiyordu.
// Bu sekme degisikligi canli gorurken (ayni yamada ayar ve kayit gelir) once/sonra ayari karsilastirip kaydi isaretler.
// Isaret bu tarayicida saklanir; sayfa acilmadan once yapilan degisiklik genel etiketle kalir.

function dateOf(settings) {
  return settings && isIsoDate(settings.gameDate) ? settings.gameDate : '';
}

// before/after: { gameDate, conditions }. Tarih ya da kosul degismediyse null
export function settingsChange(before, after) {
  const db = dateOf(before);
  const da = dateOf(after);
  const cb = conditionsOf((before && before.conditions) || null);
  const ca = conditionsOf((after && after.conditions) || null);
  const date = db === da ? '' : (da ? 'set' : 'removed');
  const cond = cb.time !== ca.time || cb.weather !== ca.weather;
  if (!date && !cond) return null;
  return { date, cond, gameDate: da, conditions: ca };
}

export function settingsChangePair(change) {
  if (!change || (!change.date && !change.cond)) return null;
  if (change.date === 'removed') {
    return change.cond
      ? ['oyun tarihini kaldırdı ve koşulları değiştirdi', 'removed the game date and changed the conditions']
      : ['oyun tarihini kaldırdı', 'removed the game date'];
  }
  if (change.date) {
    return change.cond
      ? ['oyun tarihini ve koşulları değiştirdi', 'changed the game date and conditions']
      : ['oyun tarihini değiştirdi', 'changed the game date'];
  }
  return ['saat ve hava koşullarını değiştirdi', 'changed the time of day and weather'];
}

// Kaydin yanina yeni deger, orta noktayla ayrilir: "15/01/2027, Gece, Yagmurlu" (etkin dilde)
export function settingsChangeDetail(change) {
  if (!change) return '';
  const parts = [];
  if (change.date === 'set' && fmtGameDate(change.gameDate)) parts.push(fmtGameDate(change.gameDate));
  if (change.cond) parts.push(conditionsText(change.conditions, { all: true }));
  return parts.join(' · ');
}

const entryKey = (e) => `${e.t}|${e.by}|${e.action}`;
let settingsTags = null;

function tagsMap() {
  if (settingsTags) return settingsTags;
  settingsTags = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem(LS_SETTINGS_TAGS) || '[]');
    if (Array.isArray(raw)) {
      for (const pair of raw) {
        if (Array.isArray(pair) && typeof pair[0] === 'string' && pair[1] && typeof pair[1] === 'object') settingsTags.set(pair[0], pair[1]);
      }
    }
  } catch { /* depo kapali ya da bozuk */ }
  return settingsTags;
}

function tagKey(e) {
  const sid = (store.raw.session && store.raw.session.id) || '';
  return `${sid}|${entryKey(e)}`;
}

function entryChange(e) {
  if (!e || e.action !== 'session:update') return null;
  return tagsMap().get(tagKey(e)) || null;
}

function tagEntry(e, change) {
  const map = tagsMap();
  map.set(tagKey(e), change);
  while (map.size > SETTINGS_TAGS_MAX) map.delete(map.keys().next().value);
  try { localStorage.setItem(LS_SETTINGS_TAGS, JSON.stringify([...map])); } catch { /* gizli pencere */ }
}

function settingsSnap() {
  const s = store.raw.session;
  if (!s) return null;
  const st = s.settings || {};
  return { id: s.id || '', gameDate: st.gameDate, conditions: st.conditions };
}

// Yeni kayitlar arasinda tek bir session:update varsa ve ayni oturumda tarih ya da kosul degistiyse isaretler. Birden cok
// session:update ayni anda geldiyse (yeniden baglanma) hangisinin neyi degistirdigi bilinmez, isaret konmaz.
export function tagSettingsEntries(fresh, before, after, tag) {
  if (!before || !after || before.id !== after.id) return 0;
  const updates = (fresh || []).filter((e) => e && e.action === 'session:update');
  if (updates.length !== 1) return 0;
  const change = settingsChange(before, after);
  if (!change) return 0;
  tag(updates[0], change);
  return 1;
}

// ---------------------------------------------------------------- oturum ayari kaydinin `fields` alani (genel denetim 2026-11-08)
// Sunucu artik session:update kaydina neyin degistigini yazar: fields = ['name', 'gameDate', 'conditions', ...] (ya da
// degerleriyle { gameDate: '2027-01-15', ... }). Etiket buradan kurulur; yukaridaki tarayici isareti yalniz `fields`
// tasimayan eski kayitlar icin kalir.

function fieldList(fields) {
  if (Array.isArray(fields)) return fields.map(String);
  if (fields && typeof fields === 'object') return Object.keys(fields);
  return [];
}

// Degerleriyle gelen fields'tan settingsChange bicimi (degersiz listede null)
export function fieldsChange(fields) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return null;
  const has = (k) => Object.prototype.hasOwnProperty.call(fields, k);
  const date = has('gameDate') ? (isIsoDate(fields.gameDate) ? 'set' : 'removed') : '';
  const cond = has('conditions');
  if (!date && !cond) return null;
  return { date, cond, gameDate: date === 'set' ? fields.gameDate : '', conditions: conditionsOf(cond ? fields.conditions : null) };
}

export function fieldsChangePair(fields) {
  const list = fieldList(fields);
  if (!list.length) return null;
  if (list.every((k) => k === 'borderBase')) return ['sınırları illere oturttu', 'fitted the borders to provinces']; // SPEC-v29 2.3
  const valued = fieldsChange(fields);
  if (valued && !list.some((k) => k === 'name' || k === 'nameEn')) return settingsChangePair(valued);
  const date = list.includes('gameDate');
  const cond = list.includes('conditions');
  const name = list.includes('name') || list.includes('nameEn');
  if (name && (date || cond)) return ['oturum adını ve oyun ayarlarını değiştirdi', 'changed the session name and game settings'];
  if (name) return list.every((k) => k === 'name' || k === 'nameEn') ? ['oturumu yeniden adlandırdı', 'renamed the session'] : null;
  if (date && cond) return ['oyun tarihini ve koşulları değiştirdi', 'changed the game date and conditions'];
  if (date) return ['oyun tarihini değiştirdi', 'changed the game date'];
  if (cond) return ['saat ve hava koşullarını değiştirdi', 'changed the time of day and weather'];
  return null;
}

// Satirin gorunen hali: eski tek dilli ad uygulamanin verdigiyse iki dilli (kopya; kayit degismez)
export function shownEntry(e) {
  const own = e && namePair(logAction(e), e.title, e.titleEn, e.target);
  return own ? { ...e, title: own[0], titleEn: own[1] } : e;
}

// Kaydin yanindaki metin: yeni deger (biliniyorsa), ad degistiyse yeni ad; yalniz tarih/kosul degistiyse oturum adi yazilmaz
function entryDetail(e) {
  // SPEC-v12 2: "Geri alındı: A Ordusu taşındı". Eski ya da ice aktarilmis kayitta `of` yoksa yalniz baslik
  if (isHistoryEntry(e)) {
    if (!e.of || typeof e.of.action !== 'string') return pick(e, 'title');
    return stepText({ action: e.of.action, target: e.target, title: e.title, titleEn: e.titleEn, fields: e.of.fields, hint: e.of.hint });
  }
  if (e && e.action === 'session:update' && fieldList(e.fields).length) {
    const valued = fieldsChange(e.fields);
    if (valued) return settingsChangeDetail(valued);
    const list = fieldList(e.fields);
    if (list.includes('name') || list.includes('nameEn')) return pick(e, 'title');
    const tag = entryChange(e);
    return tag ? settingsChangeDetail(tag) : /^\d\d\/\d\d\/\d{4}$/.test(e.title) ? e.title : ''; // v47: sunucu yeni tarihi baslikta yazar; eski kayitta oturum adi durur
  }
  const change = entryChange(e);
  return change ? settingsChangeDetail(change) : pick(e, 'title');
}

function labelPair(action, entry) {
  if (entry && action === 'session:update' && fieldList(entry.fields).length) {
    const pair = fieldsChangePair(entry.fields);
    if (pair) return pair;
  }
  if (action === 'session:timer') return timerActionPair(entry && entry.fields) || ACTION_LABELS[action];
  if (action === 'gov:crisis' && entry && onlyFields(entry.fields, ['end'])) return ['olayı bitirdi', 'ended the event'];
  if (action === 'gov:pay' && entry) return onlyFields(entry.fields, ['loan']) ? ['bir ülkeden ötekine borç verdi', 'lent money from one country to another'] : ['bir ülkeden ötekine hibe verdi', 'gave a grant from one country to another'];
  if (action === 'gov:setup' && entry && onlyFields(entry.fields, ['refresh'])) return ['gerçek verileri yükledi', 'loaded the real data'];
  if (action === 'gov:setup' && entry && onlyFields(entry.fields, ['fill'])) return ['boş alanları oyun değeriyle doldurdu', 'filled empty fields with game values'];
  // v24: var olan tarafa giris eklemek (server/ops-party.js fields: ['signIn'])
  if (action === 'party:create' && fieldList(entry && entry.fields).includes('signIn')) return ['giriş ekledi', 'added a sign-in'];
  if (action === 'command:assign' && fieldList(entry && entry.fields).includes('detach')) return ['birliklerin komutanlık bağını kaldırdı', 'detached units from their command'];
  if (action === 'party:update' && fieldList(entry && entry.fields).includes('signIn')) return ['girişi tarafıyla eşitledi', 'matched a sign-in to its party'];
  const change = entry ? entryChange(entry) : null;
  return settingsChangePair(change) || ACTION_LABELS[action] || null;
}

export function actionLabel(action, entry) {
  const pair = labelPair(action, entry);
  return pair ? t(pair[0], pair[1]) : (action || '');
}

// v24: faction:* (ordu) ve party:* (taraf karti) tek suzgecte, Taraflar'da; savas yalniz birlik turu, catisma ve istihbarat
export function categoryOf(action) {
  const a = String(action || '');
  if (WAR_ACTIONS.has(a) || a.startsWith('intel')) return 'war';
  if (a.startsWith('item') || a.startsWith('unit:') || a.startsWith('command:')) return 'item';
  if (a.startsWith('layer')) return 'layer';
  if (a.startsWith('country')) return 'country';
  if (a.startsWith('profile') || a.startsWith('group') || a.startsWith('party') || a.startsWith('faction')) return 'profile';
  // v38: renk etiketi suzgeci kalkti; eski palette:* kayitlari "Oturum ve ice aktarma" altinda listelenir
  if (a.startsWith('snapshot') || a.startsWith('backup')) return 'snapshot';
  if (a.startsWith('unitType') || a.startsWith('battle')) return 'war';
  if (a.startsWith('bulletin')) return 'bulletin';
  return 'other';
}

const locale = () => t('tr-TR', 'en-GB');

let root = null;
let snapBox = null;
// SPEC-v17 2.2: "Kriz turlari" basligi (kayitli dugmeler buraya eklenir) ve iki yazma dugmesi (kilitte pasif)
let snapHead = null;
let headSum = null; // v24: bandin ozeti (kayit noktasi sayisi)
let snapHeadExtra = [];
let snapSaveBtn = null;
let snapEndBtn = null;
let backupBox = null;
let backups = null;
let backupsLoading = false;
let backupsError = '';
let backupsAll = false;
let logBox = null;
let whoSel = null;
let catSel = null;
let searchInput = null;
let snapshots = null;
let snapLoading = false;
let renderPending = false;
let lastSeenT = 0;
let deps = { render: null, countries: null };
let removedBox = null;
let removedCount = null;
let removedPending = false;
let snapCount = null;
let backupCount = null;
let introStatus = null; // "Otomatik yedekler" basligindaki ozet ("son 17:28"; eskiden yesil serit, BM-13)
let snapSum = null;
let removedSection = null;

const nItems = (n) => t('{n} öğe', n === 1 ? '{n} item' : '{n} items', { n });

function histOpen() {
  try { const v = JSON.parse(localStorage.getItem(LS_HIST_OPEN) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function setHistOpen(key, on) {
  const v = histOpen();
  v[key] = !!on;
  try { localStorage.setItem(LS_HIST_OPEN, JSON.stringify(v)); } catch { /* gizli pencere */ }
}

// Katlanir bolum basligi: sayi rozeti, altinda son durumu soyleyen tek satir ozet (BM-13) + sagda istege bagli
// dugmeler. Varsayilan kapali: gunluk ilk acilista gorunur.
// v24: solda bolum simgesi, ok sagda (siralamayi stil yapar)
const HIST_ICONS = { rounds: 'save', backups: 'sync', removed: 'flag' };
function collapsible(key, title, countEl, extra, body, sumEl = null) {
  let open = !!histOpen()[key];
  const caret = el('span.hist-caret');
  const toggle = el('button.hist-toggle', { type: 'button', 'aria-expanded': 'false' }, caret,
    HIST_ICONS[key] ? svgIcon(HIST_ICONS[key], 'hist-ico') : null,
    el('span.hist-toggle-main', {},
      el('span.hist-toggle-line', {}, el('span.pane-title', {}, title), countEl),
      sumEl));
  const sync = () => {
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    clear(caret);
    caret.append(svgIcon(open ? 'caretDown' : 'caretRight'));
    body.hidden = !open;
  };
  toggle.addEventListener('click', () => { open = !open; setHistOpen(key, open); sync(); });
  sync();
  return el('section.hist-section.hist-card', {}, el('div.hist-head', {}, toggle, extra), body);
}

function paintCount(node, n) {
  if (!node) return;
  node.textContent = n === null ? '' : String(n);
  node.hidden = n === null;
}

// Bugunse yalniz saat ("17:28"), degilse gun ve saat: ozetlerin ortak kisa bicimi ui.js fmtWhen (G2-13)
const shortWhen = (ts) => fmtWhen(ts);

function paintSum(node, text) {
  if (!node) return;
  node.textContent = text || '';
  node.hidden = !text;
}

// Son yedek "Otomatik yedekler" basliginda (BM-13): ayni bilgiyi tasiyan yesil serit kalkti
function paintIntro() {
  if (!introStatus) return;
  const newest = (backups || []).reduce((m, b) => Math.max(m, Number(b.createdAt) || 0), 0);
  const time = shortWhen(newest);
  paintSum(introStatus, time ? t('son: {time}', 'last: {time}', { time }) : '');
}

function newestT() {
  return (store.raw.log || []).reduce((m, e) => Math.max(m, Number(e.t) || 0), 0);
}

function panelVisible() {
  return root && !root.hidden;
}

// Gecmis yalniz Kriz Masasinin kendi gorunumunde yazilir ve okunur: "taraf gozuyle bak" kipinde sekme gizlidir, yazan
// islevler de calismaz (SPEC-v11 karar 8, YT-1). Sekme gizli olsa da baska bir yoldan tetiklenmesin.
const canWriteHistory = () => store.isAdmin() && !store.isViewingAs();
// SPEC-v17 K-2: okuma ile yazma ayrilir. Tur onizlemesinde (isViewingAs dogru, isOtherEye yanlis) tur listesi
// yuklenmeye devam eder; yazma dugmeleri round-actions.js kilidiyle pasiftir.
const canReadHistory = () => store.isAdmin() && !(typeof store.isOtherEye === 'function' ? store.isOtherEye() : store.isViewingAs());

// ---------------------------------------------------------------- kriz turlari

async function loadSnapshots() {
  if (!canReadHistory() || snapLoading) return;
  snapLoading = true;
  try {
    const r = await op('snapshot:list', {});
    snapshots = mapSame((r && r.snapshots) || [], withPointName);
  } catch (e) {
    if (snapshots === null) snapshots = [];
    if (store.connected) toast(t('Kayıt noktaları yüklenemedi: {m}', 'Save points could not be loaded: {m}', { m: errorMessage(e) }), 'error');
  } finally {
    snapLoading = false;
    renderSnapshots();
  }
}

const snapName = (s) => pick(s, 'name') || t('(adsız kayıt)', '(untitled save point)');

// Ortak bos durum kalibi (BM-17): ui.js emptyState; sessiz ikon, tek satir baslik, tek satir aciklama
function emptyBox(icon, title, text) {
  return emptyState(svgIcon(icon), title, text);
}

// v17 duzeltme R3-6: kilitli yazma dugmelerinin nedeni (title ve listenin ustunde gorunur not; pasif dugme odak almaz)
const lockReason = () => t('Kayıt önizlemesi açıkken kayıt noktaları değiştirilemez; önce oynatıcıdan çıkın.',
  'Save points cannot be changed while the save point preview is open; leave the player first.');

// SPEC-v17 2.2: baslik satirindaki kayitli dugmeler ve kilit. Kayit yokken ve kilit kapaliyken baslik bugunku gibidir.
function renderSnapHead() {
  if (!snapHead) return;
  for (const n of snapHeadExtra) n.remove();
  snapHeadExtra = roundsHeaderActions();
  snapHead.append(...snapHeadExtra);
  const lock = isRoundWriteLocked();
  for (const b of [snapSaveBtn, snapEndBtn]) {
    if (!b) continue;
    if (b.dataset && b.dataset.zmTitle === undefined) b.dataset.zmTitle = b.title || '';
    b.title = lock ? lockReason() : (b.dataset ? b.dataset.zmTitle : b.title);
    if (lock) b.disabled = true;
    else if (!(b.dataset && b.dataset.zmOffline)) b.disabled = false;
  }
  if (root) syncOffline();
}

function renderSnapshots() {
  renderSnapHead();
  if (!snapBox) return;
  clear(snapBox);
  paintCount(snapCount, snapshots === null ? null : snapshots.length);
  if (headSum) {
    const n = snapshots === null ? 0 : snapshots.length;
    headSum.textContent = n
      ? ` ${t('{n} kayıt noktası', n === 1 ? '{n} save point' : '{n} save points', { n })}`
      : ` ${t('Anında kaydedilir', 'Saved at once')}`;
  }
  const newest = (snapshots || []).reduce((m, x) => (!m || (x.createdAt || 0) > (m.createdAt || 0) ? x : m), null);
  paintSum(snapSum, newest ? t('son: {name} · {time}', 'last: {name} · {time}', { name: snapName(newest), time: shortWhen(newest.createdAt) }) : '');
  if (snapshots === null) {
    snapBox.append(el('div.empty.small', {}, snapLoading ? t('Yükleniyor…', 'Loading…') : t('Liste için sekmeyi açın.', 'Open the tab to load the list.')));
    return;
  }
  if (!snapshots.length) {
    snapBox.append(emptyBox('flag', t('Kayıt noktası yok', 'No save points'),
      t('Önemli anlarda "Kayıt noktası al" ile haritanın o anki hâlini adıyla saklayın.',
        'At key moments, store the map as it is under a name with "Take a save point".')));
    return;
  }
  const list = [...snapshots].sort((a, b) => b.createdAt - a.createdAt);
  const lock = isRoundWriteLocked(); // SPEC-v17 2.2: tur oynaticisi onizlemesinde yazma dugmeleri pasif
  if (lock) snapBox.append(el('p.muted.small.zm-snap-locknote', {}, lockReason()));
  for (const s of list) {
    const name = snapName(s);
    // SPEC-v7 1.3: turun dosyasi yoksa (yedekten kurulan oturum) baslik gorunur ama geri yuklenemez
    const missing = s.missing === true;
    const noFile = t('Bu kaydın dosyası sunucuda yok; geri yüklenemez', 'This save point\'s file is not on the server; it cannot be restored');
    const row = el(`div.snap-row${missing ? '.snap-missing' : ''}`, {},
      el('span.snap-ico', { 'aria-hidden': 'true' }, svgIcon('flag')),
      el('div.snap-main', {},
        el('div.snap-name', { title: name }, name),
        el('div.snap-meta', {}, `${fmtTime(s.createdAt)}${Number.isFinite(s.itemCount) ? ` · ${nItems(s.itemCount)}` : ''}`,
          missing ? el('span.snap-nofile', { title: noFile }, t('dosyası yok', 'file missing')) : null)),
      ...roundRowActions(s), // SPEC-v17 2.2: kayitli satir dugmeleri (round-actions.js)
      // SPEC-v9 2.3: tur karsilastirmasi. Yazmaz ama sunucuda hesaplanir: baglanti yokken calisamaz, o yuzden isaretli
      markWrite(el('button.icon-btn', {
        type: 'button', disabled: missing,
        title: missing ? noFile : t('Karşılaştır', 'Compare'),
        'aria-label': missing ? noFile : t('Karşılaştır', 'Compare'),
        onclick: () => { if (!missing) compareSnapshot(s); },
      }, svgIcon('shuffle'))),
      markWrite(el('button.icon-btn', { type: 'button', disabled: lock, title: t('Kaydı yeniden adlandır', 'Rename the save point'), 'aria-label': t('Kaydı yeniden adlandır', 'Rename the save point'), onclick: () => renameSnapshot(s) }, svgIcon('edit'))),
      markWrite(el('button.icon-btn', {
        type: 'button', disabled: missing || lock,
        title: missing ? noFile : t('Bu kayda geri dön', 'Return to this save point'),
        'aria-label': missing ? noFile : t('Bu kayda geri dön', 'Return to this save point'),
        onclick: () => { if (!missing) restoreSnapshot(s); },
      }, svgIcon('restore'))),
      markWrite(el('button.icon-btn.danger', { type: 'button', title: t('Sil', 'Delete'), disabled: lock, 'aria-label': t('Sil', 'Delete'), onclick: () => deleteSnapshot(s) }, svgIcon('trash'))));
    // v17 duzeltme R3-6: kilidin pasiflestirdigi dugmenin title'i nedeni soyler (ad aria-label'da kalir)
    if (lock) for (const b of row.querySelectorAll('button.icon-btn')) if (b.disabled && b.title !== noFile) b.title = lockReason();
    snapBox.append(row);
  }
  syncOffline();
}

// ---------------------------------------------------------------- tur karsilastirmasi (SPEC-v9 2.3)
// Iki tur ya da bir tur ile simdiki durum. Ozet sunucuda kurulur (ham tur istemciye gelmez); her liste en fazla 200 satir
// + toplam. Pencerenin altindaki "Bultene gonder" ozetten iki dilli kisa metni Gelismeler sekmesindeki kutuya koyar.

const CMP_FIELDS = {
  title: ['Ad', 'Name'], titleEn: ['Ad (EN)', 'Name (EN)'], name: ['Ad', 'Name'], nameEn: ['Ad (EN)', 'Name (EN)'],
  description: ['Açıklama', 'Description'], descriptionEn: ['Açıklama (EN)', 'Description (EN)'],
  geometry: ['Konum ya da şekil', 'Position or shape'], style: ['Görünüm', 'Style'], icon: ['İkon', 'Icon'],
  visibility: ['Görünürlük', 'Visibility'], layerId: ['Katman', 'Layer'], status: ['Durum', 'Status'],
  hidden: ['Gizleme', 'Hiding'], capital: ['Başkent', 'Capital'], forces: ['Birlikler', 'Units'], owner: ['İlin ülkesi', 'Province owner'],
  radiusKm: ['Yarıçap', 'Radius'], imageUrl: ['Görsel', 'Image'],
  // Aksam duzeltme (ISTEMCI-5): sunucu ogenin butun ust duzey anahtarlarini karsilastirir (server/bulletins.js
  // changedFields); savas ve kayit alanlari da iki dilli
  type: ['Öğe tipi', 'Item type'], kind: ['Bölge türü', 'Area kind'], arrowHead: ['Ok başı', 'Arrowhead'],
  linked: ['Bağlı değişiklikler', 'Linked changes'], editors: ['Düzenleyebilenler', 'Editors'],
  createdBy: ['Oluşturan', 'Created by'], createdAt: ['Oluşturma', 'Created'], code: ['Ülke kodu', 'Country code'],
  pending: ['Taslak', 'Draft'], draftOnly: ['Yalnız taslak', 'Draft only'],
  factionId: ['Taraf', 'Party'], forcesHidden: ['Birlik listesi gizli', 'Unit list hidden'],
  ammo: ['Cephane', 'Ammo'], veterancy: ['Deneyim', 'Experience'], battles: ['Çatışma sayısı', 'Battle count'],
  repairs: ['Onarımlar', 'Repairs'], recovering: ['İyileşen yaralılar', 'Recovering wounded'],
  shaken: ['Sarsılmış', 'Shaken'], fort: ['Tahkimat', 'Fortification'], cutOff: ['İkmal hattı kesik', 'Supply line cut'], siege: ['Kuşatma', 'Siege'],
  intel: ['İstihbarat', 'Intelligence'],
  // SPEC-v25 7.7 (intelSeed karsilastirmaya girmez)
  command: ['Komutanlık', 'Command'], commandId: ['Bağlı olduğu komutanlık', 'Attached to'],
  forcesFor: ['Gücü gören girişler', 'Sign-ins that see the strength'],
  payer: ['Giderini ödeyen', 'Who pays for it'], toll: ['Son kaybın tutarı', 'Cost of the last losses'],
};
// Bilinmeyen anahtar (yeni surum alani) genel iki dilli bicimle; ham anahtar tek basina basilmaz
export const cmpField = (k) => (Object.prototype.hasOwnProperty.call(CMP_FIELDS, k)
  ? t(CMP_FIELDS[k][0], CMP_FIELDS[k][1])
  : t('alan "{k}"', 'field "{k}"', { k: String(k) }));

function cmpSideText(side) {
  if (!side || side.current) return t('Şimdiki durum', 'Current state');
  return `${pick(withPointName(side), 'name') || t('(adsız kayıt)', '(untitled save point)')} · ${fmtTime(side.createdAt)}`;
}

function cmpList(title, block, line) {
  const total = block && Number.isFinite(block.total) ? block.total : 0;
  const rows = block && Array.isArray(block.rows) ? block.rows : [];
  const sec = el('section.cmp-sec', {}, el('h4', {}, `${title} (${total})`));
  if (!total) return sec;
  sec.append(el('ul', {}, ...rows.map((r) => el('li', {}, ...line(r)))));
  if (total > rows.length) sec.append(el('div.cmp-more', {}, t('ve {n} satır daha', 'and {n} more rows', { n: total - rows.length })));
  return sec;
}

function cmpItemLine(r) {
  const name = pick(r, 'title') || t('Adsız öğe', 'Untitled item');
  const layer = r.layer ? pick(r.layer, 'name') : '';
  return [name, layer ? ` · ${layer}` : '',
    Array.isArray(r.fields) && r.fields.length ? el('span.cmp-fields', {}, ` (${r.fields.map(cmpField).join(', ')})`) : ''];
}

function cmpCountryLine(r) {
  return [pick(r, 'name') || r.code, ` (${r.code})`,
    Array.isArray(r.fields) && r.fields.length ? el('span.cmp-fields', {}, ` · ${r.fields.map(cmpField).join(', ')}`) : ''];
}

function cmpBattleLine(r) {
  const parts = [pick(r, 'title') || (r.mode === 'strike' ? t('Uzaktan vuruş', 'Ranged strike') : t('Çatışma', 'Battle'))];
  if (r.appliedAt) parts.push(` · ${t('uygulandı {time}', 'applied {time}', { time: fmtTime(r.appliedAt) })}`);
  const game = fmtGameDate(r.gameDate);
  if (game) parts.push(` · ${t('oyun tarihi {date}', 'game date {date}', { date: game })}`);
  return parts;
}

// SPEC-v44 3.2 (B-03): ulke durumu satiri; masanin gordugu degerler, degisenler ve yalniz onlar
function cmpGovLine(r) {
  const name = el('b', {}, pick(r, 'name') || r.id);
  if (r.born) return [name, `: ${t('ülke durumu kuruldu', 'country status set up')}`];
  if (r.gone) return [name, `: ${t('ülke durumu kalktı', 'country status removed')}`];
  const { from: a, to: b } = r;
  const money = (x) => M.moneyText(x.budget, M.currencyUnit(x.cur, ((store.raw.session || {}).settings || {}).fx)) || t('yok', 'none');
  const pct = (v) => (v === null ? t('yok', 'none') : M.percentText(v));
  const en = getLang() === 'en';
  const say = {
    stability: () => newsParts({ from: a, to: b, keys: ['stability'] }, en)[0],
    budget: () => `${t('kasa', 'treasury')} ${money(a)} → ${money(b)}`,
    gdp: () => (a.gdp > 0 && b.gdp !== null ? t('GSYİH {v}', 'GDP {v}', { v: signedPct((b.gdp / a.gdp - 1) * 100) }) : t('GSYİH değişti', 'GDP changed')),
    inflation: () => `${t('enflasyon', 'inflation')} ${pct(a.inflation)} → ${pct(b.inflation)}`,
    growth: () => `${t('büyüme', 'growth')} ${pct(a.growth)} → ${pct(b.growth)}`,
    rate: () => (a.rate > 0 && b.rate > 0 ? t('para birimi {v}', 'currency {v}', { v: signedPct((a.rate / b.rate - 1) * 100) }) : t('kuru değişti', 'exchange rate changed')),
  };
  return [name, `: ${r.keys.map((k) => say[k]()).join(' · ')}`];
}
const signedPct = (v) => `${v > 0 ? '+' : ''}${M.percentText(v)}`;

async function showCompare(cmp) {
  const body = el('div.cmp-body', {},
    el('p', {}, el('strong', {}, cmpSideText(cmp.from)), ' → ', el('strong', {}, cmpSideText(cmp.to))),
    cmpList(t('Eklenen öğeler', 'Added items'), cmp.items && cmp.items.added, cmpItemLine),
    cmpList(t('Kaldırılan öğeler', 'Removed items'), cmp.items && cmp.items.removed, cmpItemLine),
    cmpList(t('Değişen öğeler', 'Changed items'), cmp.items && cmp.items.changed, cmpItemLine),
    cmpList(t('Yeni ülke değişiklikleri', 'New country changes'), cmp.countries && cmp.countries.added, cmpCountryLine),
    cmpList(t('Kaldırılan ülke değişiklikleri', 'Removed country changes'), cmp.countries && cmp.countries.removed, cmpCountryLine),
    cmpList(t('Değişen ülkeler', 'Changed countries'), cmp.countries && cmp.countries.changed, cmpCountryLine),
    cmpList(t('Uygulanan çatışmalar', 'Applied battles'), cmp.battles, cmpBattleLine),
    cmp.govs ? cmpList(t('Ülkelerin durumu', 'Country statuses'), cmp.govs, cmpGovLine) : null);
  const v = await modal({
    title: t('Kayıt karşılaştırması', 'Save point comparison'),
    body,
    wide: true,
    actions: [
      { label: t('Kapat', 'Close'), value: null },
      { label: t('Bültene gönder', 'Post to bulletin'), kind: 'primary', value: 'post' },
    ],
  });
  if (v === 'post') store.emit('bulletin:compose', compareBulletinText(cmp));
}

async function compareSnapshot(s) {
  const others = (snapshots || []).filter((x) => x.id !== s.id && x.missing !== true).sort((a, b) => b.createdAt - a.createdAt);
  const sel = el('select.input', { 'aria-label': t('Karşılaştırılacak kayıt', 'Save point to compare with') });
  sel.append(el('option', { value: 'current' }, t('Şimdiki durum', 'Current state')));
  for (const x of others) sel.append(el('option', { value: x.id }, `${snapName(x)} · ${fmtTime(x.createdAt)}`));
  const cmp = await modal({
    title: t('Kaydı karşılaştır', 'Compare the save point'),
    body: el('label.cmp-pick', {}, el('span', {}, t('"{name}" neyle karşılaştırılsın?', 'Compare "{name}" with:', { name: snapName(s) })), sel),
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Karşılaştır', 'Compare'),
        kind: 'primary',
        onClick: async () => {
          const r = await op('snapshot:compare', { from: s.id, to: sel.value });
          return r && r.compare ? r.compare : false;
        },
      },
    ],
  });
  if (cmp && typeof cmp === 'object') await showCompare(cmp);
}

// Baglanti yokken yazan dugmeler pasif (ogle turu; gece 9 Kas O4 kalibi). Listeyi yenile, suzgecler ve arama acik.
function syncOffline() {
  syncOfflineControls(root, store.connected);
  // SPEC-v17 2.2: baglanti donunce cevrimdisi isareti kalkar ve dugme acilir; tur yazma kilidi suruyorsa baslik
  // dugmeleri ("Turu kaydet", "Tur sonu") pasif kalir (satir dugmeleri kilitte zaten isaretsiz pasif cizilir)
  if (isRoundWriteLocked()) for (const b of [snapSaveBtn, snapEndBtn]) if (b) b.disabled = true;
}

// Liste doluyken yeni kayit (geri donusun otomatik kaydi da) elle alinmis bir kaydi dusurecekse onceden soylenir
function dropNote() {
  const drop = roundToDrop(snapshots);
  return drop && drop.auto !== true ? ` ${dropText(snapName(drop))}` : '';
}

async function createSnapshot() {
  if (!canWriteHistory()) return;
  // v17 adlandirma: "Kayıt N"; eski "Tur N sonu" adlarinin numarasi da sayilir (rounds.js nextRoundNumber)
  const n = nextRoundNumber(snapshots || []);
  const fallback = t('Kayıt {n}', 'Save point {n}', { n });
  const v = await promptText(t('Kayıt noktası al', 'Take a save point'), {
    label: t('Kayıt adı', 'Save point name'), value: fallback, required: false, okLabel: t('Kaydet', 'Save'),
    note: t('Haritanın şimdiki hâli adıyla saklanır; istediğiniz zaman bu kayda geri dönebilirsiniz.',
      'The current map is stored under this name; you can return to this save point at any time.') + dropNote(),
  });
  if (v === null) return;
  const r = await guard(op('snapshot:create', savePointNames(v || fallback)));
  if (r === undefined) return;
  toast(t('Kayıt noktası alındı', 'Save point taken') + droppedText(r), 'ok');
  loadSnapshots();
}

// Kriz turu adini sonradan duzenle (docs/denetim/B.md O-3): snapshot:update { id, patch: { name, nameEn } }
async function renameSnapshot(s) {
  if (!canWriteHistory()) return;
  const cur = pick(s, 'name');
  const v = await promptText(t('Kayıt noktasını yeniden adlandır', 'Rename the save point'), { label: t('Kayıt adı', 'Save point name'), value: cur });
  if (v === null || v === cur) return;
  const r = await guard(op('snapshot:update', { id: s.id, patch: savePointNames(v) }), t('Kayıt noktası yeniden adlandırıldı', 'Save point renamed'));
  if (r !== undefined) loadSnapshots();
}

async function restoreSnapshot(s) {
  if (!canWriteHistory()) return;
  const name = snapName(s);
  const ok = await confirmBox(
    t('"{name}" kaydına geri dönülsün mü? Şimdiki durum önce otomatik olarak "Geri yükleme öncesi" adıyla kaydedilir. Tüm katılımcıların haritası bu kayda döner. Oyun tarihi, gün saati ve hava da o kayıttaki hâline döner (eski kayıtlarda değişmez). Bu dönüş Ctrl+Z ile geri alınamaz ve geri alma geçmişi silinir; gerekirse "Geri yükleme öncesi" kaydına dönebilirsiniz.',
      'Return to the "{name}" save point? The current state is first saved automatically as "Before restore". Every participant\'s map returns to this save point. The game date, time of day and weather also return to how they were then (older save points leave them as they are). This cannot be undone with Ctrl+Z and the undo history is cleared; if needed, you can return to the "Before restore" save point.', { name }) + dropNote(),
    { okLabel: t('Geri yükle', 'Restore'), danger: true });
  if (!ok) return;
  const r = await guard(op('snapshot:restore', { id: s.id }));
  if (r === undefined) return;
  // v24 (E10): bagi dusen girisler bildirimde yazar
  toast(t('"{name}" geri yüklendi.', '"{name}" restored.', { name }) + restoredText(r) + droppedText(r), 'ok');
  loadSnapshots();
}

// ---------------------------------------------------------------- otomatik yedekler
// Sunucu degisiklik olan oturumu 10 dakikada bir yedekler; son 24 saat 10 dakikalik, oncesi saatlik, en fazla 7 gun; en yeni 10 yedek hep,
// bir gunden uzun aradan onceki son yedek aradan sonra 30 gun (server/backup.js).

const BACKUPS_SHOWN = 12;

async function loadBackups() {
  if (!canWriteHistory() || backupsLoading) return;
  backupsLoading = true;
  renderBackups();
  try {
    const r = await op('backup:list', {});
    const list = Array.isArray(r) ? r : (r && Array.isArray(r.backups) ? r.backups : []);
    backups = list.filter((b) => b && b.id);
    backupsError = '';
  } catch (e) {
    if (backups === null) backups = [];
    backupsError = errorMessage(e);
  } finally {
    backupsLoading = false;
    renderBackups();
  }
}

function backupWhen(b) {
  const at = Number(b.createdAt);
  if (!Number.isFinite(at)) return String(b.id);
  return new Date(at).toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function renderBackups() {
  if (!backupBox) return;
  clear(backupBox);
  paintCount(backupCount, backups && backups.length ? backups.length : null); // v24: sifirken sayac cizilmez
  paintIntro();
  if (backups === null) {
    backupBox.append(el('div.empty.small', {}, backupsLoading ? t('Yükleniyor…', 'Loading…') : t('Liste için sekmeyi açın.', 'Open the tab to load the list.')));
    return;
  }
  if (backupsError && !backups.length) {
    backupBox.append(el('div.empty.small', {}, t('Otomatik yedekler alınamadı: {m}', 'Automatic backups could not be loaded: {m}', { m: backupsError })));
    return;
  }
  if (!backups.length) {
    backupBox.append(emptyBox('cloudCheck', t('Henüz otomatik yedek yok', 'No automatic backups yet'),
      t('Haritada değişiklik oldukça 10 dakikada bir yedek alınır.', 'While the map changes, a backup is taken every 10 minutes.')));
    return;
  }
  const list = [...backups].sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  const shown = backupsAll ? list : list.slice(0, BACKUPS_SHOWN);
  for (const b of shown) {
    const when = backupWhen(b);
    backupBox.append(el('div.snap-row.backup-row', {},
      el('span.snap-ico', { 'aria-hidden': 'true' }, svgIcon('cloudCheck')),
      el('div.snap-main', {},
        el('div.snap-name', {}, when),
        Number.isFinite(b.itemCount) ? el('div.snap-meta', {}, nItems(b.itemCount)) : null),
      markWrite(el('button.btn.sm.ghost', {
        type: 'button', title: t('Haritayı bu yedeğe döndür', 'Return the map to this backup'), onclick: () => restoreBackup(b, when),
      }, svgIcon('restore'), ` ${t('Geri dön', 'Restore')}`))));
  }
  syncOffline();
  if (list.length > shown.length) {
    backupBox.append(el('button.more-row', { type: 'button', onclick: () => { backupsAll = true; renderBackups(); } },
      t('+ {n} eski yedek daha', list.length - shown.length === 1 ? '+ 1 older backup' : '+ {n} older backups', { n: list.length - shown.length })));
  }
}

async function restoreBackup(b, when) {
  if (!canWriteHistory()) return;
  const ok = await confirmBox(
    t('Harita {when} anındaki hâline dönsün mü? Şimdiki durum önce "Geri yükleme öncesi" adıyla kayıt noktası olarak saklanır. Tüm katılımcıların haritası, oyun tarihi, gün saati ve hava o güne döner. Bu dönüş Ctrl+Z ile geri alınamaz ve geri alma geçmişi silinir; gerekirse "Geri yükleme öncesi" kaydına dönebilirsiniz.',
      'Return the map to how it was at {when}? The current state is first stored as a save point named "Before restore". Every participant\'s map, the game date, time of day and weather return to that moment. This cannot be undone with Ctrl+Z and the undo history is cleared; if needed, you can return to the "Before restore" save point.', { when }) + dropNote(),
    { okLabel: t('Geri dön', 'Restore'), danger: true });
  if (!ok) return;
  const r = await guard(op('backup:restore', { id: b.id }));
  if (r === undefined) return;
  toast(t('Yedek geri yüklendi ({when}).', 'Backup restored ({when}).', { when }) + restoredText(r) + droppedText(r), 'ok');
  loadSnapshots();
  loadBackups();
}


async function deleteSnapshot(s) {
  if (!canWriteHistory()) return;
  const name = snapName(s);
  if (!await confirmBox(t('"{name}" kayıt noktası kalıcı olarak silinsin mi?', 'Permanently delete the "{name}" save point?', { name }), { okLabel: t('Sil', 'Delete'), danger: true })) return;
  const r = await guard(op('snapshot:delete', { id: s.id }), t('Kayıt noktası silindi', 'Save point deleted'));
  if (r !== undefined) loadSnapshots();
}

// ---------------------------------------------------------------- kaldirilan ulkeler (SPEC-v4 6)
//
// Kaldirilan ulke haritada, sol paneldeki listede ve aramada yoktur; tek geri donus kapisi burasidir.
// Kriz Masasinin gercegi: taslak (pending) da sayilir, view-as kipinden bagimsiz.

function countryName(code, ov) {
  let name = pick(ov, 'name');
  const c = deps.countries;
  if (!name && c && typeof c.getOriginalName === 'function') {
    try { name = c.getOriginalName(code); } catch { name = ''; }
  }
  return name || code;
}

function removedCountries() {
  const out = [];
  for (const [code, ov] of Object.entries(store.raw.countries || {})) {
    const e = applyCountryDraft(ov);
    if (e && e.hidden) out.push({ code, ov, name: countryName(code, e) });
  }
  return out.sort((a, b) => localeCompare(a.name, b.name));
}

// Geri getirme yamasi (ulke modulu yuklenemezse yedek yol): ana alandaki gizleme kalkar; taslaktaki gizleme
// taslak icinde geri alinir (taslakta baska degisiklik yoksa taslak silinir)
function restorePatch(ov) {
  const patch = {};
  if (ov.hidden) patch.hidden = false;
  const p = ov.pending && typeof ov.pending === 'object' ? ov.pending : null;
  if (p && Object.prototype.hasOwnProperty.call(p, 'hidden')) {
    const others = Object.keys(p).filter((k) => k !== 'hidden' && k !== 'govInto' && k !== 'govShare');
    if (others.length) patch.pending = { hidden: false };
    else patch.pending = null;
  }
  return patch;
}

// Geri getirme onayi (SPEC-v4 8, dogrulama Y-6). Geri gelen sinir baska bir ulke ya da devlet poligonuyla ortusuyorsa
// adiyla soylenir; "Topragini da geri al" kutusu (varsayilan isaretli) ortusen alani onlardan cikarir. Kutu
// isaretsizse eski davranis: yalniz gizleme kalkar. Doner: { reclaim } ya da null (vazgecildi).
async function askRestore(name, overlaps) {
  const title = t('Haritaya geri getir', 'Bring back to the map');
  const okLabel = t('Geri getir', 'Bring back');
  const body = el('div.restore-ask', {}, el('p', {}, t('{name} haritaya geri getirilsin mi?', 'Bring {name} back to the map?', { name })));
  if (!overlaps.length) {
    const v = await modal({ title, body, actions: [{ label: t('Vazgeç', 'Cancel'), value: null }, { label: okLabel, kind: 'primary', value: true }] });
    return v === true ? { reclaim: false } : null;
  }
  const names = overlaps.map((o) => o.name).join(', ');
  const box = el('input', { type: 'checkbox' });
  box.checked = true;
  const note = el('p.restore-note', {}, t('Kutu işaretsizken iki sınır üst üste kalır.', 'If unticked, the two borders stay on top of each other.'));
  const sync = () => { note.hidden = box.checked; };
  box.addEventListener('change', sync);
  sync();
  body.append(
    el('p', {}, t('Geri gelen sınırı {names} ile örtüşüyor.', 'Its returning border overlaps {names}.', { names })),
    el('label.zm-tr-land.restore-land', {}, box, el('span', {},
      t('Toprağını da geri al: örtüşen alan {names} topraklarından çıkarılır.', 'Take its territory back too: the overlapping area is removed from {names}.', { names }))),
    note);
  return modal({
    title,
    body,
    actions: [{ label: t('Vazgeç', 'Cancel'), value: null }, { label: okLabel, kind: 'primary', onClick: () => ({ reclaim: box.checked }) }],
  });
}

async function restoreCountry(code, name) {
  if (!canWriteHistory()) return;
  const ov = store.rawCountry(code);
  if (!ov) return;
  const c = await import('../countries-splitmerge.js').catch(() => null);
  if (!c || typeof c.restoreCountry !== 'function' || typeof c.restoreOverlaps !== 'function') {
    const patch = restorePatch(ov);
    if (!Object.keys(patch).length) return;
    await guard(op('country:update', { code, patch }), t('{name} haritaya geri getirildi', '{name} is back on the map', { name }));
    return;
  }
  let overlaps = [];
  try {
    const busy = deps.render && typeof deps.render.withBusy === 'function' ? deps.render.withBusy : (text, fn) => fn();
    overlaps = await busy(t('Örtüşen ülkeler aranıyor…', 'Finding overlapping countries…'), () => c.restoreOverlaps(code));
  } catch (e) {
    console.error('[log] geri getirme ortusmesi', e);
    overlaps = [];
  }
  const answer = await askRestore(name, overlaps);
  if (!answer) return;
  const r = await c.restoreCountry(code, { reclaim: answer.reclaim });
  if (!r || !r.ok) return;
  if (r.economy) toast(r.economy, 'ok', 9000); // SPEC-v46 2: toprakla birlikte değişen ülke durumları
  if (r.taken.length) {
    const names = r.taken.join(', ');
    toast(r.drafted
      ? t('{name} haritaya geri getirildi, toprağı {names} topraklarından geri alındı. Değişiklik şu an yalnız Kriz Masasında görünür; panelden yayınlayın.',
        '{name} is back on the map and its territory was taken back from {names}. The change is visible only to the Crisis Staff for now; publish it from the panel.', { name, names })
      : t('{name} haritaya geri getirildi, toprağı {names} topraklarından geri alındı.', '{name} is back on the map and its territory was taken back from {names}.', { name, names }),
    'ok', r.drafted ? 8000 : 5000);
  } else if (overlaps.length && !answer.reclaim) {
    toast(t('{name} haritaya geri getirildi; sınırı {names} ile üst üste.', '{name} is back on the map; its border overlaps {names}.', { name, names: overlaps.map((o) => o.name).join(', ') }), 'ok', 6000);
  } else {
    toast(t('{name} haritaya geri getirildi', '{name} is back on the map', { name }), 'ok');
  }
}

function scheduleRemoved() {
  if (removedPending) return;
  removedPending = true;
  setTimeout(() => { removedPending = false; renderRemoved(); }, 16);
}

function renderRemoved() {
  if (!removedBox || !store.isAdmin()) return;
  const list = removedCountries();
  // bos bolum soluk ve sayacsiz (BM-13): "0" buyuk bir baslik gibi durmasin
  paintCount(removedCount, list.length || null);
  if (removedSection) removedSection.classList.toggle('is-empty', !list.length);
  clear(removedBox);
  if (!list.length) {
    removedBox.append(emptyBox('globe', t('Haritadan kaldırılmış ülke yok', 'No country has been removed from the map'),
      t('Birleştirilen ya da "Haritadan kaldır" ile gizlenen ülkeler burada listelenir.',
        'Countries that are merged or hidden with "Remove from map" are listed here.')));
    return;
  }
  const readOnly = store.isViewingAs();
  for (const { code, name } of list) {
    const label = t('Haritaya geri getir', 'Bring back to the map');
    removedBox.append(el('div.snap-row.removed-row', { dataset: { country: code } },
      el('span.snap-ico', { 'aria-hidden': 'true' }, svgIcon('flag')),
      el('div.snap-main', {}, el('div.snap-name', { title: name }, name)),
      markWrite(el('button.btn.sm', {
        type: 'button', disabled: readOnly,
        title: readOnly ? t('Taraf gözüyle bakarken değiştirilemez', 'Cannot be changed while viewing as a party') : label,
        onclick: () => restoreCountry(code, name),
      }, svgIcon('restore'), ` ${label}`))));
  }
  syncOffline();
}

// ---------------------------------------------------------------- gunluk

// Gecmis sekmesi kapaliyken gunluk cizilmez (SPEC-v11 G-5): her islem gunluge satir ekler, gizli panelde 300 satiri
// bastan kurmak bos istir. Kirli isareti kalir, sekme acilinca bir kez cizilir (layers.js paneHidden kalibi).
let logDirty = false;

function scheduleRender() {
  if (renderPending) return;
  renderPending = true;
  setTimeout(() => { renderPending = false; renderLog(); }, 16);
}

function whoName(entry, profilesById) {
  const p = profilesById.get(entry.by);
  if (p) return pick(p, 'displayName');
  return pick(entry, 'byName') || t('Sistem', 'System');
}

function refreshWhoOptions(log, profilesById) {
  const current = whoSel.value;
  const actors = new Map();
  for (const e of log) if (e.by && !actors.has(e.by)) actors.set(e.by, whoName(e, profilesById));
  clear(whoSel);
  whoSel.append(el('option', { value: '' }, t('Herkes', 'Everyone')));
  [...actors.entries()]
    .sort((a, b) => localeCompare(a[1], b[1]))
    .forEach(([id, name]) => whoSel.append(el('option', { value: id }, name)));
  whoSel.value = actors.has(current) ? current : '';
}

function targetExists(target) {
  if (!target) return null;
  const view = store.view();
  if (view.itemsById.has(target)) return 'item';
  if (/^[A-Z0-9-]{2,8}$/.test(target)) return 'country';
  return null;
}

function focusTarget(entry) {
  const kind = targetExists(entry.target);
  if (kind === 'item') {
    const r = deps.render;
    if (r && typeof r.focusItem === 'function') {
      try { r.focusItem(entry.target); } catch (e) { console.error(e); }
    } else {
      const it = store.view().itemsById.get(entry.target);
      if (it) flyToGeometry(it.geometry);
      store.select({ kind: 'item', id: entry.target });
    }
  } else if (kind === 'country') {
    // kaldirilan ulke secilemez (SPEC-v4 6): geri getirme yukaridaki bolumden
    if (countryChangeRemoved(store.view().countries[entry.target])) {
      toast(t('Bu ülke haritadan kaldırıldı. "Kaldırılan ülkeler" bölümünden geri getirebilirsiniz.',
        'This country was removed from the map. You can bring it back from the "Removed countries" section.'), 'info');
      return;
    }
    store.select({ kind: 'country', id: entry.target });
    const c = deps.countries;
    if (c && typeof c.effectiveCountryGeometry === 'function') {
      try { const g = c.effectiveCountryGeometry(entry.target); if (g) flyToGeometry(mainlandOf(g), { maxZoom: 7 }); } catch { /* ulke bulunamadi */ }
    }
  }
  if (window.matchMedia('(max-width: 720px)').matches) document.body.classList.add('left-collapsed');
}

function renderLog() {
  if (!logBox || !store.isAdmin()) return;
  if (!panelVisible()) { logDirty = true; return; }
  logDirty = false;
  const log = store.raw.log || [];
  const profilesById = new Map(store.raw.profiles.map((p) => [p.id, p]));
  refreshWhoOptions(log, profilesById);
  const who = whoSel.value;
  const cat = catSel.value;
  const q = searchInput.value.trim().toLocaleLowerCase('tr');
  const filtered = [];
  for (let i = log.length - 1; i >= 0 && filtered.length < MAX_SHOWN; i--) {
    const raw = log[i];
    if (who && raw.by !== who) continue;
    if (cat && categoryOf(logAction(raw)) !== cat) continue;
    const e = shownEntry(raw);
    if (q) {
      const pair = labelPair(e.action, e) || [e.action, e.action];
      const hay = [whoName(e, profilesById), e.byName, e.title, e.titleEn, pair[0], pair[1], entryDetail(e)].filter(Boolean).join(' ').toLocaleLowerCase('tr');
      if (!hay.includes(q)) continue;
    }
    filtered.push(e);
  }
  clear(logBox);
  if (!filtered.length) {
    logBox.append(log.length
      ? emptyBox('search', t('Filtreyle eşleşen kayıt yok', 'No entries match the filter'), t('Süzgeçleri ya da aramayı değiştirin.', 'Change the filters or the search.'))
      : emptyBox('log', t('Henüz kayıt yok', 'No entries yet'), t('Haritadaki her değişiklik burada saatiyle listelenir.', 'Every change on the map is listed here with its time.')));
    return;
  }
  let lastDay = '';
  let lastWho = null;
  for (const e of filtered) {
    const d = new Date(e.t);
    const day = d.toLocaleDateString(locale(), { day: '2-digit', month: 'long', weekday: 'short' });
    if (day !== lastDay) { logBox.append(el('div.log-day', {}, day)); lastDay = day; lastWho = null; }
    const kind = targetExists(e.target);
    const p = profilesById.get(e.by);
    // oyun tarihi ya da kosul degisikliginde oturum adi yerine yeni deger yazilir
    const title = entryDetail(e);
    const cat = categoryOf(logAction(e));
    const who = whoName(e, profilesById);
    // ard arda ayni aktor: ad yalniz ilk satirda gorunur, sonrakilerde ekran okuyucuya kalir (BM-14)
    const whoKey = `${e.by || ''}|${who}`;
    const same = whoKey === lastWho;
    lastWho = whoKey;
    const row = el(`div.log-entry.cat-${cat}${kind ? '.clickable' : ''}${e.target && !kind && String(e.target).startsWith('i_') ? '.gone' : ''}${same ? '.same-actor' : ''}`, {
      tabindex: kind ? '0' : undefined,
      title: kind ? t('Haritada göster', 'Show on map') : undefined,
      onclick: kind ? () => focusTarget(e) : undefined,
      onkeydown: kind ? (ev) => { if (ev.key === 'Enter') focusTarget(e); } : undefined,
    },
    // saat dakikayla; saniye ipucunda (BM-14)
    el('span.log-time.mono', { title: d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }) },
      d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })),
    el('span.log-cat', { title: categoryText(cat), role: 'img', 'aria-label': categoryText(cat) }, svgIcon(CATEGORY_ICON[cat] || 'settings')),
    el('div.log-body', {},
      // taraf rengi ad metnine degil kucuk noktaya: kirmizi ad hata gibi okunmasin (T5)
      p && p.color && !same ? el(`span.log-dot${p.role === 'admin' ? '.is-desk' : ''}`, { style: p.role === 'admin' ? undefined : { background: p.color }, 'aria-hidden': 'true' }) : null,
      el(`span.log-who${same ? '.pnl-sr' : ''}`, {}, who),
      ' ',
      el('span.log-act', {}, actionLabel(e.action, e)),
      title ? el('span.log-title', {}, title) : null));
    logBox.append(row);
  }
  if (log.length > MAX_SHOWN && filtered.length >= MAX_SHOWN) {
    logBox.append(el('div.empty.small', {}, t('Son {n} kayıt gösteriliyor.', 'Showing the last {n} entries.', { n: MAX_SHOWN })));
  }
}

// ---------------------------------------------------------------- iskelet

function buildShell() {
  clear(root);
  if (!store.isAdmin()) return;
  snapBox = el('div.snap-list');
  backupBox = el('div.snap-list');
  whoSel = el('select.select.sm', { 'aria-label': t('Girişe göre süz', 'Filter by sign-in') });
  catSel = el('select.select.sm', { 'aria-label': t('Eyleme göre süz', 'Filter by action') });
  for (const [value, trText, enText] of CATEGORIES) catSel.append(el('option', { value }, t(trText, enText)));
  searchInput = el('input.input.sm', { type: 'search', placeholder: t('Günlükte ara…', 'Search the log…'), 'aria-label': t('Günlükte ara', 'Search the log') });
  logBox = el('div.log-list');
  whoSel.addEventListener('change', scheduleRender);
  catSel.addEventListener('change', scheduleRender);
  searchInput.addEventListener('input', scheduleRender);
  headSum = el('span.hist-head-sum');
  introStatus = el('span.hist-sum.zm-sec-sum.hist-status-text', { hidden: true });
  snapSum = el('span.hist-sum.zm-sec-sum', { hidden: true });
  snapCount = el('span.hist-count', { hidden: true });
  backupCount = el('span.hist-count', { hidden: true });
  removedCount = el('span.hist-count', { hidden: true });
  removedBox = el('div.snap-list.removed-list');
  // "Nasil calisir?" panel basligindaki "?" ipucu (asama 2 duzeltme G2-3): Savas ve Ozellikler'le ayni kalip
  const howTo = helpHint('hist:how', t('Geçmiş', 'History'), [
    t('Her değişiklik anında sunucuya kaydedilir; oturumu kapatıp günler sonra aynı yerden sürdürebilirsiniz.',
      'Every change is saved on the server at once; you can close the session and continue days later.'),
    t('Kayıt noktası: önemli anlarda haritayı elle adıyla saklarsınız; istediğiniz zaman o kayda dönersiniz.',
      'Save point: at key moments you store the map by hand under a name; you can return to it at any time.'),
    t('Otomatik yedek: değişiklik oldukça 10 dakikada bir alınır; son 24 saat 10 dakikalık, öncesi saatlik, 7 gün saklanır. En yeni 10 yedek hep kalır; bir günden uzun aradan önceki son yedek, yeniden başlayınca 30 gün daha durur.',
      'Automatic backup: taken every 10 minutes while the map changes; the last 24 hours in 10-minute steps, older ones hourly, kept for 7 days. The newest 10 always stay; the last one before a break of over a day stays for 30 days after work resumes.'),
  ], { boxClass: 'hist-how' });
  markLocal(howTo.button);
  paintIntro();
  removedSection = collapsible('removed', t('Kaldırılan ülkeler', 'Removed countries'), removedCount, null, removedBox);
  snapSaveBtn = markWrite(el('button.btn.sm', { type: 'button', onclick: createSnapshot, title: t('Şimdiki durumu kaydet: haritanın şimdiki hâlini adıyla saklar', 'Save current state: stores the current map under a name') },
    svgIcon('save'), ` ${t('Kayıt noktası al', 'Take a save point')}`));
  // SPEC-v15 3: tur sonu penceresi (turu kaydet, tarihi ilerlet, ozeti bulten kutusuna koy); modul tembel yuklenir
  snapEndBtn = markWrite(el('button.btn.sm.re-open', {
    type: 'button',
    title: t('Tarihi ilerlet: kayıt noktası al, oyun tarihini ilerlet, özeti bülten kutusuna koy', 'Advance the date: take a save point, advance the game date, put the summary in the bulletin box'),
    onclick: () => { import('../roundend.js').then((m) => m.openRoundEnd && m.openRoundEnd()).catch(() => {}); },
  }, svgIcon('roundEnd'), ` ${t('Tarihi ilerlet…', 'Advance the date…')}`));
  snapHead = el('span.re-head-actions', {}, snapEndBtn);
  snapHeadExtra = [];
  // iki basamak (BM-8): panel basligi ve ozet satiri, altinda bolum etiketleri
  root.append(
    el('div.pane-head.zm-pane-head.hist-pane-head', {},
      el('h3.pane-title', {}, t('Geçmiş', 'History')),
      // v24: bandin eylemi kayit noktasi almak; "Tarihi ilerlet" ve "Kayitlari oynat" kendi bolumunde
      el('div.zm-pane-actions', {}, howTo.button, el('span.re-head-actions', {}, snapSaveBtn)),
      el('p.zm-pane-sub', { title: t('Her değişiklik anında kaydediliyor', 'Every change is saved at once') }, svgIcon('cloudCheck'), headSum)),
    howTo.box,
    collapsible('rounds', t('Kayıt noktaları', 'Save points'), snapCount, snapHead, snapBox, snapSum),
    collapsible('backups', t('Otomatik yedekler', 'Automatic backups'), backupCount,
      el('button.icon-btn', {
        type: 'button', title: t('Listeyi yenile', 'Refresh the list'), 'aria-label': t('Listeyi yenile', 'Refresh the list'),
        onclick: () => { loadSnapshots(); loadBackups(); },
      }, svgIcon('sync')),
      backupBox, introStatus),
    removedSection,
    el('section.hist-section', {},
      el('div.pane-head.col.log-head', {},
        el('h4.pane-title.zm-sec-label', {}, t('Olay günlüğü', 'Event log')),
        el('div.row', {}, whoSel, catSel),
        searchInput),
      logBox));
  renderSnapshots();
  renderBackups();
  renderRemoved();
  renderLog();
  syncOffline();
}

async function loadDeps() {
  const [render, countries] = await Promise.allSettled([import('../render.js'), import('../countries.js')]);
  deps = {
    render: render.status === 'fulfilled' ? render.value : null,
    countries: countries.status === 'fulfilled' ? countries.value : null,
  };
  scheduleRemoved();
}

export function init() {
  root = document.getElementById('panel-log');
  if (!root) return;
  buildShell();
  lastSeenT = newestT();
  let prevSettings = settingsSnap();
  store.on('change', (d) => {
    const before = prevSettings;
    prevSettings = settingsSnap();
    if (!store.isAdmin()) return;
    if (!logBox) buildShell();
    if (d && d.log) {
      const fresh = (store.raw.log || []).filter((e) => e.t > lastSeenT);
      // ayar ve kayit ayni yamada gelir; tam durum (ilk yukleme, yeniden baglanma) isaret koymaz. `fields` tasiyan
      // (yeni sunucu) kayit isaretlenmez: etiketi kendi alanindan kurulur
      if (!d.full && d.session) tagSettingsEntries(fresh.filter((e) => !fieldList(e.fields).length), before, prevSettings, tagEntry);
      if (fresh.some((e) => categoryOf(e.action) === 'snapshot') && panelVisible()) loadSnapshots();
    }
    if (!d || d.full || d.log || d.profiles) scheduleRender();
    if (!d || d.full || d.countries) scheduleRemoved();
    lastSeenT = newestT();
  });
  store.on('leftTab', (key) => {
    if (key !== 'log') return;
    if (logDirty) renderLog();
    loadSnapshots();
    loadBackups();
  });
  store.on('viewAs', scheduleRemoved);
  store.on('countriesLoaded', scheduleRemoved);
  // SPEC-v17 2.2: kayitli tur dugmesi eklenince ya da yazma kilidi degisince "Kriz turlari" yeniden cizilir
  onRoundActionsChange(() => { renderSnapshots(); });
  store.on('connection', (c) => {
    syncOffline();
    if (c && panelVisible()) { loadSnapshots(); loadBackups(); }
  });
  loadDeps();
  if (panelVisible()) { loadSnapshots(); loadBackups(); }
}

export { init as initLogPanel };
