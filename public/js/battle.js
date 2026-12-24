// Savas simulasyonu istemcisi (docs/SPEC-v5.md 5): ortak yardimcilar, "Catisma baslat" penceresi, rapor penceresi.
// Faction, birlik turu ve raporlar yalniz Kriz Masasina gelir; delege ve "delege gozuyle bak" bu pencereleri acamaz.
// Kullanicinin yazdigi adlar DOM'a yalniz el()/textContent ile girer. Catismanin iki yanina
// "Kuvvet" denir, rapor tarafin (faction) adiyla yazar (v24: ekranda faction sozcugu yok).
import { store } from './store.js';
import { op, staffEmit, staffRequest } from './api.js';
import { el, clear, modal, fmtTime, guard, toast } from './ui.js';
import { itemTitle, fmtKm } from './render.js';
import { t, label, pick } from '/shared/i18n.js';
import { POSTURES, unitCategory, relationOf, combatValue, MIN_ROUNDS, MAX_ROUNDS, DEFAULT_ROUNDS } from '/shared/units.js';
import {
  strikePlan, canStrikeWith, haversineKm, MISSILE_CATEGORIES, BALANCE_LIMITS, STRIKE_SALVOS_DEFAULT, STRIKE_SALVOS_MAX,
} from '/shared/strike.js';
import { NEW_SESSION_BALANCE } from '/shared/schema.js';
import { fxTimeline, fxView } from '/shared/battlefx.js';
import { advanceOutlook, advanceExposure, exposureNotes, nearestOpposingKm, ADVANCE_CONTACT_KM, ADVANCE_MAX_KM, reportGapKm } from '/shared/advance.js';
import { LANDING_STEPS } from '/shared/landing.js';
import { PROFILES } from '/shared/combat-tables.js';
import { outcomeOf, OUTCOMES, OUTCOME_LABELS, RESERVE_ROUND_MIN, RESERVE_TRIGGER, defaultReserveRound } from '/shared/combat.js';
import { expectFxPlay, isFxPlaying, playFx, takeFxPlay } from './battlefx.js';
import { fmtGameDate } from './gamedate.js';
import { carrierWings, sortieKey, pickOf, sortiesParam, clampSorties, deckRows, groundedWarnings } from './panels/airwing-ui.js';
import { markWrite } from './offline.js';
import { joinBilingual } from '/shared/bulletin-text.js';
import { BATTLE_SIDE_MAX, BATTLE_SIDE_ROWS_MAX, BATTLE_ITEMS_LEGACY, STRIKE_SHOOTERS_MAX, sideRows, sideProblem } from '/shared/battle-limits.js';
import { COMMAND_LEVELS, commandIndex, childrenOf, ancestorsOf, isCommand } from '/shared/command.js';
import { computeSides, commandSeed, sideLevels, fitSide, nearestKm, pointOf } from './battle-scope.js';
import { isFacility, isSettlement, isStructureLine, facilityOutcome } from '/shared/facility-damage.js';
import { economyKind } from '/shared/economy.js';
import { impactControl } from './war-impact.js'; // SPEC-v41 2.2
import { upkeepBar } from './upkeep.js'; // SPEC-v44 1.1
import { retreatControl, showRetreats, iconKm } from './retreat.js'; // SPEC-v44 1.2
import { loadSeaPath, seaAhead } from './sea-path.js'; // SPEC-v44 1.4
import { countBox } from './num-echo.js';
import { parseCount } from './gov-model.js';
import { conditionsPicker, conditionsLabel, ownConditionsOf, reasonsBlock, daysBlock, landBlock, replaceBlock, counterText } from './battle-real.js'; // SPEC-v46
import { balanceOf, fmtNum, factionList, factionById, factionName, unitTypeList, unitTypeById, unitTypeName, categoryLabel, relationLabel, forceStats, canFight, typeMap, withTypeMap } from './unit-text.js';

// Birlik ve taraf yazimi unit-text.js'te (delegenin ekrani da kullanir, catisma penceresi ona inmez; SPEC-v44 3.4)
export { balanceOf, fmtNum, factionList, factionById, factionName, unitTypeList, unitTypeById, unitTypeName, categoryLabel, relationLabel, forceStats, canFight };

const RELATION_RANK = { hostile: 3, ceasefire: 2, neutral: 1, ally: 0 };

// Denge ayarlari (docs/SPEC-v6.md 1): sunucu oturum kokunde saklar, yalniz Kriz Masasina gonderir. Varsayilan (shared/schema.js)
// ve sinirlar (shared/strike.js) ortak tablolardan gelir: istemci kopyasi ayrisamaz
// SPEC-v40 3: "varsayilan" yeni komitenin dogdugu degerlerdir (ates gucu payi 1); kayitta olmayan alani balanceOf motorun tablosundan okur
export const BALANCE_DEFAULTS = NEW_SESSION_BALANCE;
export { BALANCE_LIMITS };

// ---------------------------------------------------------------- ortak yardimcilar

export function fullAdmin() {
  return store.isAdmin() && !store.isViewingAs();
}

// SPEC-v25 6.12: pencere cizilirken oge ve tur dizini bir kez kurulur (200 + 200 ikonda her satir diziyi bastan aramasin).
// Yalniz es zamanli cizim boyunca gecerlidir; disinda bugunku arama
let itemMap = null;
let fighterList = null;
function indexed(fn) {
  if (itemMap) return fn();
  itemMap = new Map((store.raw.items || []).map((x) => [x.id, x]));
  try { return withTypeMap(fn); } finally { itemMap = null; fighterList = null; }
}
const rawOf = (id) => (itemMap ? itemMap.get(id) || null : store.rawItem(id));

// SPEC-v36 4: tesis (ekonomisi olan ikon) savasan ikon degilse uzaktan vurusun hedefi olabilir: sunucu motora yapi satiri verir.
// Catismaya taraf olarak girmez. Yok edilmis tesis ve denge facilityDamage 0 iken hedef olamaz (sunucu ayni kurali uygular)
// SPEC-v44 1.3: birliksiz yerlesim ikonu da (kendisi hasar almaz, durumu ve tesis hasari ayari sorulmaz)
export function isStructureTarget(item) {
  return (isFacility(item) || isSettlement(item)) && !canFight(item);
}
export function canBeStruck(item) {
  if (canFight(item)) return true;
  return isStructureTarget(item) && (isSettlement(item) || (item.status !== 'destroyed' && balanceOf().facilityDamage > 0));
}

// Tesisin bagli oldugu ulkenin adi. gov-dialog.js'in ownerName'i ilk vurus penceresinde yuklenir (Natural Earth adlari); yuklenmeden
// once devlet ogesinin basligi, ulke degisikligindeki ad ya da kod
let ownerNameOf = null;
function loadOwnerNames(then) {
  if (ownerNameOf) return;
  import('./gov-dialog.js').then((G) => { if (typeof G.ownerName === 'function') { ownerNameOf = G.ownerName; then(); } }).catch(() => {});
}
export function facilityOwnerText(item) {
  const code = item && item.economy && typeof item.economy.owner === 'string' ? item.economy.owner : '';
  if (!code) return t('Bağlı ülkesi yok', 'Not tied to a country');
  try { if (ownerNameOf) return ownerNameOf(code) || code; } catch { /* ad okunamadi */ }
  const state = store.rawItem(code);
  if (state) return itemTitle(state);
  const ov = ((store.raw && store.raw.countries) || {})[code];
  return (ov && t(ov.name || ov.nameEn || '', ov.nameEn || ov.name || '')) || code;
}
const facilityKindText = (item) => {
  const k = item && item.economy ? economyKind(item.economy.kind) : null;
  return k ? t(k.label, k.labelEn) : t('Tesis', 'Facility');
};

function latLngOf(item) {
  const c = item && item.geometry && item.geometry.coordinates;
  return Array.isArray(c) && typeof c[0] === 'number' ? { lat: c[1], lng: c[0] } : null;
}

function postureLabel(key) {
  return label(POSTURES.find((p) => p.key === key)) || key || '';
}

// Rapordaki faction kaydi ad, kimlik ya da { id, name } olabilir; silinmis faction icin rapordaki ad kalir
function sideFactions(side) {
  const out = [];
  for (const f of (side && side.factions) || []) {
    const id = typeof f === 'string' ? f : (f && (f.id || f.factionId));
    const live = id ? factionById(id) : null;
    const name = (live && live.name) || (f && typeof f === 'object' && f.name) || (typeof f === 'string' ? f : '');
    if (name && !out.some((x) => x.name === name)) out.push({ name, color: (live && live.color) || (f && f.color) || '' });
  }
  return out;
}

function sideName(side) {
  // SPEC-v36 4: tarafi olmayan tesis hedefinin yani motorun yan adiyla (bagli oldugu ulke ya da tesisin adi)
  const facility = !!side && (side.units || []).some((u) => (u.lines || []).some(isStructureLine)) && typeof side.label === 'string' ? pick(side, 'label') : '';
  return sideFactions(side).map((f) => f.name).join(', ') || facility || t('Adsız kuvvet', 'Unnamed force');
}

export function reportTitle(report) {
  const sides = (report && report.sides) || [];
  return sides.map((s) => (report.total && !(s.factions || []).length && s.label ? pick(s, 'label') : sideName(s))).join(report && report.mode === 'strike' ? ' → ' : ' × ');
}

// SPEC-v8 2: sonuc kategorisi. Yeni rapor summary.outcome tasir, eski rapor ayni kuralla (outcomeOf) turetilir. Uzaktan
// vurusta kategori cipi yok (zaten "Uzaktan vurus" cipi var)
export function reportOutcome(report) {
  const saved = report && report.summary && report.summary.outcome;
  return OUTCOMES.includes(saved) ? saved : outcomeOf(report);
}

export function outcomeText(report) {
  const key = reportOutcome(report);
  if (!key || key === 'strike') return '';
  const lbl = OUTCOME_LABELS[key];
  return t(lbl.tr, lbl.en);
}

// SPEC-v8 2: yanin kirilma esigi (yalniz denge cohesion > 0 iken raporda)
export function breakText(side) {
  const n = side && Number(side.breakPct);
  return side && Number.isFinite(side.breakPct) ? t('Kırılma eşiği %{n}', 'Break point {n}%', { n: fmtNum(n) }) : '';
}

// SPEC-v21: uzaktan saldirinin adi. Vuranlarin hepsi kamikaze IHA ise motor report.attack = 'kamikaze', hepsi ucak gemisi hava
// grubu ise 'carrier' yazar
export function strikeKindText(report) {
  if (report && report.attack === 'kamikaze') return t('Kamikaze saldırısı', 'Kamikaze attack');
  if (report && report.attack === 'carrier') return t('Uçak gemisi hava saldırısı', 'Carrier air strike');
  return t('Uzaktan vuruş', 'Ranged strike');
}

export function reportSummary(report) {
  const s = report && report.summary;
  return s ? t(s.text || s.textEn || '', s.textEn || s.text || '') : '';
}

function dot(color) {
  return el('span.war-dot', { 'aria-hidden': 'true', style: color ? { background: color } : undefined });
}

// ---------------------------------------------------------------- catisma baslat penceresi

function liveItems() {
  return (store.raw.items || []).filter((it) => it.type === 'marker' && Array.isArray(it.forces) && it.forces.length);
}

// Savasabilen ikonlar; cizim boyunca bir kez kurulur
function fighterItems() {
  if (fighterList) return fighterList;
  const list = liveItems().filter(canFight);
  if (itemMap) fighterList = list;
  return list;
}

function factionsOf(ids) {
  const out = new Set();
  for (const id of ids) {
    const it = rawOf(id);
    if (it && it.factionId) out.add(it.factionId);
  }
  return [...out];
}

// Karsi kuvvetlerin birbiriyle "Dusman" olmayan cifleri
function relationIssues(idsA, idsB) {
  const out = [];
  const seen = new Set();
  for (const a of factionsOf(idsA)) {
    for (const b of factionsOf(idsB)) {
      const rel = relationOf(store.raw.relations, a, b);
      const key = [a, b].sort().join('|');
      if (rel === 'hostile' || seen.has(key)) continue;
      seen.add(key);
      out.push({ a, b, rel });
    }
  }
  return out;
}

// Faction'in karsi kuvvete en sert iliskisi; karsi kuvvet bossa ya da yalniz kendisiyse null
function relationTo(factionId, others) {
  let best = null;
  for (const o of others) {
    if (o === factionId) continue;
    const rel = relationOf(store.raw.relations, factionId, o);
    if (best === null || RELATION_RANK[rel] > RELATION_RANK[best]) best = rel;
  }
  return best;
}

function inRangeOf(item, targetIds, km = forceStats(item).supportKm, points = null) {
  const from = latLngOf(item);
  if (!km || !from) return false;
  for (const to of points || [...targetIds].map((id) => latLngOf(rawOf(id)))) {
    if (to && haversineKm(from, to) <= km) return true;
  }
  return false;
}

// Ihtiyat kutusu (SPEC-v8 2. asama): yalniz kuvvette secili ikonun altinda. Ihtiyat ikon catismaya sonradan girer
function reserveRow(st, side, item) {
  const res = st.reserve[side];
  const box = el('input', {
    type: 'checkbox', dataset: { key: `${side}:res:${item.id}` },
    'aria-label': t('{name} ihtiyatta', '{name} in reserve', { name: itemTitle(item) }),
    onchange: () => {
      if (box.checked) res.add(item.id); else res.delete(item.id);
      st.repaint(`${side}:res:${item.id}`);
    },
  });
  box.checked = res.has(item.id);
  return el('label.check.bat-item.bat-reserve', {
    style: { paddingLeft: '40px' },
    title: t('İhtiyat çatışmaya baştan girmez: seçilen adımda ya da kuvvetinin kaybı %{n} olunca girer.',
      'A reserve does not join at the start: it comes in at the chosen step or when its force has lost {n}%.', { n: fmtNum(RESERVE_TRIGGER * 100) }),
  }, box, el('span.bat-item-meta', {}, t('İhtiyat', 'Reserve')));
}

// ---- temasa ilerleme onizlemesi (docs/SPEC-v11.md karar 2-3; analiz S-2, S-5)

const FORT_KEYS = new Set(['trench', 'network']);
const ADVANCE_NAMES = 6; // uyarida adi yazilan en cok ikon

// Ikonun plan girdisi: motor girdisindeki birimle ayni bicim (canli satirlar, konum, tahkimat). Konumu yoksa null
// reserve true: ihtiyat ikonu (inceleme M-1: plan onu capa secmez; sunucu da ayni alani verir)
export function advanceUnit(item, reserve = false) {
  const at = latLngOf(item);
  if (!at) return null;
  return {
    itemId: item.id, lat: at.lat, lng: at.lng,
    lines: (item.forces || []).filter((x) => x.count > 0 && unitTypeById(x.typeId)).map((x) => ({ typeId: x.typeId, count: x.count })),
    ...(FORT_KEYS.has(item.fort) ? { fort: item.fort } : {}),
    ...(reserve ? { reserve: true } : {}),
  };
}

// Pencerenin secimi icin onizleme (shared/advance.js advanceOutlook): sunucuyla ayni saf plan, duz hat uzerinden.
// Deniz engelini yalniz sunucu bilir; bu yuzden cip "yaklasik" der.
export function battleOutlook(st) {
  const res = (side) => (st.reserve && st.reserve[side]) || new Set();
  const units = (ids, side) => [...ids].map((id) => advanceUnit(store.rawItem(id), res(side).has(id))).filter(Boolean);
  return advanceOutlook({
    sides: [{ posture: st.postureA, units: units(st.a, 'a') }, { posture: st.postureB, units: units(st.b, 'b') }],
    unitTypes: store.raw.unitTypes || [], advance: st.advance !== false,
  });
}

// Satirdaki mesafe bilgisi: secili ikon icin plandaki deger, secilmemis ikon icin karsi kuvvetin secili ikonlarina uzaklik
function nearestKmOf(st, item, otherSet) {
  const info = st.outlook ? st.outlook.units.get(item.id) : null;
  if (info) return info.nearKm;
  const self = latLngOf(item);
  if (!self || !otherSet.size) return null;
  return nearestOpposingKm(self, pointsOfSet(st, otherSet));
}

// Karsi yanin noktalari bir cizim boyunca bir kez (200 satirin her biri listeyi yeniden kurmasin; st.pts her cizimde bosalir)
function pointsOfSet(st, set) {
  if (!st.pts) st.pts = new Map();
  if (!st.pts.has(set)) st.pts.set(set, [...set].map((id) => latLngOf(rawOf(id))).filter(Boolean));
  return st.pts.get(set);
}

// Secili ikonun ilerleme cipi: ilerleyecek, ilerlemeyecek (neden) ya da hic ates edemeyecek
function advanceChip(st, item) {
  const info = st.outlook ? st.outlook.units.get(item.id) : null;
  if (!info) return null;
  // SPEC-v12 3.1: cepheyi izleyen karargah, ikmal ve elektronik harp ikonu
  if (info.move && info.move.follow) {
    return el('span.war-chip.on.bat-adv-chip', {
      title: t('Karargâh, ikmal ve elektronik harp ikonları ilerleyen birlikleri kapsama alanında tutacak kadar ilerler, cephenin gerisinde kalır.',
        'Headquarters, logistics and electronic warfare icons move up just enough to keep the advancing units inside their coverage, and stay behind the front.'),
    }, t('≈ {km}, cepheyi izler', 'follows the front ≈ {km}', { km: fmtKm(info.move.km) }));
  }
  if (info.move) {
    return el('span.war-chip.on.bat-adv-chip', {
      // SPEC-v12 3.2: deniz artik yolu kesmeyebilir, ikon cevresinden dolasir
      title: t('Yaklaşık: düz hat üzerinden hesaplandı. Yolda deniz varsa ikon kara üzerinden dolaşır (yol uzar); yol bulunamazsa ilerlemez ve rapor nedenini yazar.',
        'Approximate: worked out along a straight line. If there is sea on the way the icon goes around it over land (a longer route); if no way is found it does not move and the report says why.'),
    }, t('≈ {km} ilerler', 'advances ≈ {km}', { km: fmtKm(info.move.km) }));
  }
  if (info.stay && info.stay.reason === 'fort') {
    return el('span.war-chip.bat-adv-chip', {
      title: t('Tahkimatı olan ikon taarruzda da yerinde kalır. İlerlemesi için tahkimatı kaldırın.',
        'A fortified icon holds its position even on the attack. Remove the fortification for it to advance.'),
    }, t('Tahkimatlı, ilerlemez', 'Fortified, stays'));
  }
  if (info.stay && info.stay.reason === 'far') {
    return el('span.war-chip.bat-adv-chip', {
      title: t('Bir ikon tek çatışmada en çok {n} km ilerler. İkonu elle taşıyın.', 'An icon moves at most {n} km in one battle. Move the icon by hand.', { n: ADVANCE_MAX_KM }),
    }, t('{n} km sınırını aşıyor', 'Over the {n} km limit', { n: ADVANCE_MAX_KM }));
  }
  if (info.stay && info.stay.reason === 'ship') {
    return el('span.war-chip.bat-adv-chip', {
      title: t('Gemi taşıyan ikon ilerlemez. Kara birliklerini ayrı bir ikona alın ya da ikonu elle taşıyın.',
        'An icon carrying ships does not advance. Put the ground units on a separate icon or move the icon by hand.'),
    }, t('Gemili, ilerlemez', 'Has ships, stays'));
  }
  if (info.stay && info.stay.reason === 'no_anchor') {
    return el('span.war-chip.bat-adv-chip', {
      title: t('Karşı kuvvette yaklaşılacak kara ikonu yok (yalnız gemi var). İkonu elle taşıyın.',
        'The opposing force has no ground icon to move up to (only ships). Move the icon by hand.'),
    }, t('Yaklaşacak ikon yok', 'Nothing to move up to'));
  }
  if (info.silent) {
    return el('span.war-chip.bat-adv-chip', {
      title: t('Bu mesafeden hiçbir birlik türü ateş edemez.', 'None of its unit types can fire from this distance.'),
    }, t('Ateş edemez', 'Will not fire'));
  }
  return null;
}

// Pencerenin ilerleme ozeti ve uyarilari (cizim icin saf veri; test edilir). Donen { tone: 'warn' | 'info', text }[]
export function advanceAdvice(st) {
  const out = [];
  if (!st.a.size || !st.b.size || !st.outlook) return out;
  const look = st.outlook;
  const named = (ids) => {
    const parts = ids.slice(0, ADVANCE_NAMES).map((id) => {
      const it = store.rawItem(id);
      return `${it ? itemTitle(it) : id} (${fmtKm(look.units.get(id).afterKm)})`;
    });
    const rest = ids.length - parts.length;
    return rest > 0 ? t('{list} ve {n} ikon daha', '{list} and {n} more', { list: parts.join(', '), n: rest }) : parts.join(', ');
  };
  const silent = [...look.units].filter(([, info]) => info.silent).map(([id]) => id);
  if (st.advance === false) {
    if (silent.length) {
      out.push({
        tone: 'warn',
        text: t('Bu ikonlar temas mesafesinin ({km} km) ya da kendi menzilinin dışında, ateş edemeyecek: {names}. İkonları yaklaştırın ya da "Birlikleri temas mesafesine yaklaştır" kutusunu işaretleyin.',
          'These icons are beyond contact distance ({km} km) or their own range and will not fire: {names}. Move the icons closer or tick "Move units into contact".',
          { km: ADVANCE_CONTACT_KM, names: named(silent) }),
      });
    }
    return out;
  }
  if (!look.attacking) {
    out.push({
      tone: 'warn',
      text: t('İlerleme yalnız Taarruz duruşundaki kuvvet için yapılır. Kuvvetlerden birinin duruşunu Taarruz yapın.',
        'Only a force in the Attack posture moves up. Set one of the forces to Attack.'),
    });
  } else if (look.plan.moves.length) {
    const longest = Math.max(...look.plan.moves.map((m) => m.km));
    out.push({
      tone: 'info',
      // Inceleme A-6: deniz engelini yalniz sunucu bilir; ozet bunu acikca soyler (cipin ipucu dokunmatikte gorunmez)
      // SPEC-v12 3.2: yolda deniz varsa ikon once kara uzerinden dolasmayi dener
      text: st.landing && landingOpen(st) ? t('{n} ikon ilerleyecek, en uzun yol yaklaşık {km}. Yolu denizden geçen birlikler karşı kıyıya çıkar.',
        look.plan.moves.length === 1 ? '1 icon will advance, about {km}. A unit whose way crosses the sea comes ashore on the far side.'
          : '{n} icons will advance, the longest route about {km}. Units whose way crosses the sea come ashore on the far side.',
        { n: look.plan.moves.length, km: fmtKm(longest) }) : t('{n} ikon ilerleyecek, en uzun yol yaklaşık {km}. Sonuçlar uygulanınca ikonlar haritada yeni yerlerine taşınır. Yolda deniz varsa ikon kara üzerinden dolaşır; yol bulunamazsa ilerlemez ve rapor nedenini yazar.',
        look.plan.moves.length === 1
          ? '1 icon will advance, about {km}. When the results are applied the icon moves to its new position on the map. If there is sea on the way the icon goes around it over land; if no way is found it does not advance and the report says why.'
          : '{n} icons will advance, the longest route about {km}. When the results are applied the icons move to their new positions on the map. If there is sea on the way an icon goes around it over land; if no way is found it does not advance and the report says why.',
        { n: look.plan.moves.length, km: fmtKm(longest) }),
    });
    // Inceleme GV-2: yuruyen ikonu gorup hedefini goremeyen taraf varsa simule etmeden once uyarilir (sunucu ayni notu
    // rapora da yazar; shared/advance.js advanceExposure)
    const raw = store.raw || {};
    const exposed = advanceExposure(look.plan.moves, { items: raw.items || [], layers: raw.layers || [], profiles: raw.profiles || [] });
    const titleOf = (id) => { const it = store.rawItem(id); return it ? itemTitle(it) : id; };
    const partyOf = (id, lang) => {
      const p = (raw.profiles || []).find((x) => x.id === id);
      if (!p) return id;
      return (lang === 'en' ? (p.displayNameEn || p.displayName) : (p.displayName || p.displayNameEn)) || p.username || id;
    };
    for (const n of exposureNotes(exposed, titleOf, partyOf)) out.push({ tone: 'warn', text: t(n.tr, n.en) });
  }
  if (silent.length) {
    out.push({
      tone: 'warn',
      text: t('Bu ikonlar ilerlemeyecek ve ateş edemeyecek: {names}. Yalnız Taarruzdaki kuvvetin tahkimatsız kara ikonları ilerler; ötekileri elle taşıyın.',
        'These icons will not move up and will not fire: {names}. Only the unfortified ground icons of an attacking force advance; move the others by hand.',
        { names: named(silent) }),
    });
  }
  return out;
}

// Istege giden ilerleme alani: kutu isaretliyse advance: true; degilse bos nesne (istek bugunkuyle ayni)
export function advanceParams(st) {
  return st && st.advance !== false ? { advance: true, ...(st.landing && landingOpen(st) ? { landing: true } : {}) } : {};
}

// SPEC-v44 1.4: "Denizden çıkarma" kutusu yalniz cikacak yanin yolu sudan gecerken (ikisi de taarruzdaysa A; sunucuyla ayni kural)
export function landingOpen(st) {
  if (st.advance === false || !st.outlook || !st.outlook.attacking) return false;
  const side = st.postureA === 'attack' ? st.a : st.b;
  const both = st.postureA === 'attack' && st.postureB === 'attack'; // ortada bulusurlar: su karsi yanin yarisinda olabilir
  return seaAhead(st.outlook.plan.moves.filter((m) => both || side.has(m.itemId)));
}

// ---- catisma penceresinin satirlari (SPEC-v25 6.12): dugumler anahtariyla saklanir ve yerinde guncellenir; her tikte iki sutun
// bastan kurulmaz. Kapali grubun satirlari DOM'da durmaz.

const statsOf = (st, item) => {
  if (!st.stats) st.stats = new WeakMap();
  if (!st.stats.has(item)) st.stats.set(item, forceStats(item));
  return st.stats.get(item);
};

// Degismeyen metin ve oznitelik DOM'a yazilmaz
const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
const setHidden = (node, on) => { if (node.hidden !== on) node.hidden = on; };

// Cocuklari istenen siraya getirir; yerinde duran dugume dokunmaz (odak ve kaydirma korunur)
function syncChildren(host, nodes) {
  const want = new Set(nodes);
  for (const n of [...host.childNodes]) if (!want.has(n)) host.removeChild(n);
  nodes.forEach((n, i) => { if (host.childNodes[i] !== n) host.insertBefore(n, host.childNodes[i] || null); });
}

// Elle secim (6.9): eklenen kapsamdan bagimsiz kalir, cikarilan kapsam degisse de girmez. Yalniz secilenlerle kurulan yanda tik tohumu da degistirir
function markPick(st, side, id, on) {
  const small = !(levelsOf(st)[side] > 0);
  if (on) {
    st.removed[side].delete(id);
    st.picked[side].add(id);
    if (small) st.seeds[side].add(id);
  } else {
    st.picked[side].delete(id);
    st.removed[side].add(id);
    if (small) st.seeds[side].delete(id);
    st.reserve[side].delete(id);
  }
}

// Ilerleme cipinin imzasi: ayniysa dugum yeniden kurulmaz
function chipKey(st, item) {
  const info = st.outlook ? st.outlook.units.get(item.id) : null;
  if (!info) return '';
  return `${info.move ? `m${info.move.km}${info.move.follow ? 'f' : ''}` : ''}|${info.stay ? info.stay.reason : ''}|${info.silent ? 1 : 0}`;
}

// SPEC-v36 6.6: bir kuvvette secilen birlik otekinde sonuk, secilemez ve hangi kuvvette oldugunu yazar
export function takenText(side) {
  return side === 'a' ? t('Kuvvet B\'de', 'In Force B') : t('Kuvvet A\'da', 'In Force A');
}

// Satirin alt yazisi (SPEC-v36 6.6): ikondaki birlik turu sayisi ve savas degeri ("satir" teknik sozcuk)
export function itemMetaText(lines, value) {
  return t('{n} birlik türü · savaş değeri {v}', lines === 1 ? '{n} unit type · combat value {v}' : '{n} unit types · combat value {v}', {
    n: lines, v: fmtNum(value, 0),
  });
}

function itemRow(st, side, item) {
  const mine = st[side];
  const box = el('input', {
    type: 'checkbox', dataset: { key: `${side}:${item.id}` },
    onchange: () => {
      if (box.checked) mine.add(item.id); else { mine.delete(item.id); st.reserve[side].delete(item.id); }
      markPick(st, side, item.id, box.checked);
      st.repaint(`${side}:${item.id}`);
    },
  });
  const name = el('span.bat-item-name');
  const meta = el('span.bat-item-meta');
  const dist = el('span.bat-item-meta.bat-item-dist', { hidden: true });
  const chips = el('span.bat-chips');
  const row = el('label.check.bat-item', {}, box, el('span.bat-item-text', {}, name, meta, dist), chips);
  const wrap = el('div.bat-item-wrap', {}, row);
  let reserve = null;
  let sig = null;
  let metaKey = '';
  let distKey = null;
  // it: ogenin bugunku hali (pencere acikken yama gelebilir)
  const update = (it, otherSet) => {
    const taken = otherSet.has(it.id);
    const on = mine.has(it.id);
    const stats = statsOf(st, it);
    if (box.checked !== on) box.checked = on;
    if (box.disabled !== taken) box.disabled = taken;
    row.classList.toggle('disabled', taken);
    row.classList.toggle('bat-taken', taken);
    // ekran okuyucu ve fare ipucu: neden secilemiyor
    const why = taken ? t('{where}: bu kuvvette seçilemez', '{where}: cannot be picked here', { where: takenText(side) }) : '';
    if ((row.title || '') !== why) { if (why) row.title = why; else row.removeAttribute('title'); }
    setText(name, itemTitle(it));
    // Metinler yalniz degerleri degisince kurulur (Intl bicimi 400 satirda pahali)
    const mk = `${stats.lines}|${stats.value}`;
    if (mk !== metaKey) {
      metaKey = mk;
      setText(meta, itemMetaText(stats.lines, stats.value));
    }
    // Analiz S-2, S-5: karsi kuvvette secim varken her satir en yakin karsi ikona uzakligini yazar (secmeden once gorulur)
    const nearKm = taken ? null : nearestKmOf(st, it, otherSet);
    const dk = nearKm === null ? null : Math.round(nearKm * 100);
    if (dk !== distKey) {
      distKey = dk;
      setHidden(dist, nearKm === null);
      if (nearKm !== null) setText(dist, t('En yakın karşı ikon {km}', 'Nearest opposing icon {km}', { km: fmtKm(nearKm) }));
    }
    const inRange = !taken && !on && otherSet.size > 0 && stats.supportKm > 0 && inRangeOf(it, otherSet, stats.supportKm, pointsOfSet(st, otherSet));
    const next = `${taken}|${inRange}|${on ? chipKey(st, it) : ''}`;
    if (next !== sig) {
      sig = next;
      clear(chips);
      if (taken) chips.append(el('span.war-chip.bat-taken-chip', {}, takenText(side)));
      if (inRange) chips.append(el('span.war-chip.on', { title: t('Menzilli destek {km} ile karşı kuvvete ulaşıyor', 'Ranged support reaches the other force at {km}', { km: fmtKm(stats.supportKm) }) }, t('Menzil içinde', 'In range')));
      const adv = on ? advanceChip(st, it) : null;
      if (adv) chips.append(adv);
    }
    if (on && !reserve) { reserve = reserveRow(st, side, it); wrap.append(reserve); }
    if (!on && reserve) { reserve.remove(); reserve = null; }
    if (reserve) {
      const rb = reserve.firstChild;
      const want = st.reserve[side].has(it.id);
      if (rb.checked !== want) rb.checked = want;
    }
  };
  return { node: wrap, update };
}

// Ihtiyat secimi gecerli mi: her kuvvette en az bir ikon baslangicta girmeli. Hata metni ya da ''
export function reserveIssue(st) {
  for (const side of ['a', 'b']) {
    const picked = [...st[side]];
    if (picked.length && picked.every((id) => st.reserve[side].has(id))) {
      return t('Her kuvvette en az bir ikon çatışmaya baştan girmeli.', 'Each force needs at least one icon in the battle from the start.');
    }
  }
  return '';
}

// Istege giden ihtiyat alanlari: yalniz secili ikonlar; ihtiyat yoksa bos nesne (istek bugunkuyle ayni)
// Ihtiyat turu: kutuya elle dokunulduysa onun degeri, dokunulmadiysa tur sayisina gore varsayilan min(3, n) (SPEC-v8 6.1, gece
// dogrulamasi D-5: 2 turluk catismada varsayilan 3 reddediliyordu)
export function reserveRoundValue(rounds, value, touched) {
  return touched ? Math.round(Number(value)) : defaultReserveRound(rounds);
}

export function reserveParams(st, reserveRound) {
  const pick = (side) => [...st.reserve[side]].filter((id) => st[side].has(id));
  const reserveA = pick('a');
  const reserveB = pick('b');
  if (!reserveA.length && !reserveB.length) return {};
  return { ...(reserveA.length ? { reserveA } : {}), ...(reserveB.length ? { reserveB } : {}), reserveRound };
}

// Topluca sec / birak (taraf ve komutanlik basligi)
function toggleMany(st, side, ids, on) {
  for (const id of ids) {
    if (on) st[side].add(id); else st[side].delete(id);
    markPick(st, side, id, on);
  }
  st.repaint();
}

const allLabel = (on) => (on ? t('Hiçbiri', 'None') : t('Hepsi', 'All'));

// Komutanligin seviyesi: ozel metin ya da seviyenin adi
export function levelText(command) {
  return (command && command.levelText) || label(COMMAND_LEVELS.find((x) => x.key === (command && command.level))) || '';
}

function factionGroup(st, side, f) {
  const relChip = el('span.war-chip', { hidden: true });
  const nameNode = el('span.bat-group-name');
  let cur = null;
  const all = el('button.btn.ghost.sm.bat-all', {
    type: 'button', dataset: { key: `${side}:f:${f.id}` }, onclick: () => { if (cur) toggleMany(st, side, cur.free, !cur.allOn); },
  });
  const head = el('div.bat-group-head', {}, dot(f.color), nameNode, relChip, all);
  const node = el('div.bat-group', {}, head);
  const update = (fac, items, otherFactions, otherSet, bodies) => {
    const rel = relationTo(fac.id, otherFactions);
    setText(nameNode, factionName(fac));
    setHidden(relChip, !rel);
    relChip.classList.toggle('on', rel === 'hostile');
    if (rel) setText(relChip, relationLabel(rel));
    const free = items.filter((it) => !otherSet.has(it.id)).map((it) => it.id);
    cur = { free, allOn: free.length > 0 && free.every((id) => st[side].has(id)) };
    all.disabled = !free.length;
    setText(all, allLabel(cur.allOn));
    all.setAttribute('aria-label', `${factionName(fac)}: ${allLabel(cur.allOn)}`);
    syncChildren(node, [head, ...bodies]);
  };
  return { node, update };
}

// Komutanlik basligi (6.9): uc durumlu kutu, n/m, Hepsi / Hicbiri, ac / kapa. "Komutanliga bagli olmayanlar" ayni satiri kullanir
function commandGroup(st, side, key) {
  let cur = null;
  const flip = () => { if (cur) toggleMany(st, side, cur.free, !cur.allOn); };
  const box = el('input', { type: 'checkbox', dataset: { key: `${side}:g:${key}` }, onchange: flip });
  const nameNode = el('span.bat-cmd-name');
  const levelNode = el('span.bat-item-meta');
  const countNode = el('span.bat-cmd-count');
  const toggle = el('button.bat-cmd-toggle', {
    type: 'button', dataset: { key: `${side}:o:${key}` },
    onclick: () => {
      if (st.open[side].has(key)) st.open[side].delete(key); else st.open[side].add(key);
      st.repaint(`${side}:o:${key}`);
    },
  }, el('span.bat-cmd-caret', { 'aria-hidden': 'true' }), nameNode, levelNode);
  const all = el('button.btn.ghost.sm.bat-all', { type: 'button', dataset: { key: `${side}:n:${key}` }, onclick: flip });
  const body = el('div.bat-cmd-body');
  const node = el('div.bat-cmd', {}, el('div.bat-cmd-head', {}, box, toggle, countNode, all), body);
  const update = ({ name, level, items, otherSet, bodies }) => {
    const free = items.filter((it) => !otherSet.has(it.id)).map((it) => it.id);
    const n = free.filter((id) => st[side].has(id)).length;
    cur = { free, allOn: free.length > 0 && n === free.length };
    setText(nameNode, name);
    setHidden(levelNode, !level);
    setText(levelNode, level);
    setText(countNode, `${n}/${items.length}`);
    countNode.setAttribute('aria-label', t('{m} birlikten {n} seçili', '{n} of {m} units selected', { n, m: items.length }));
    box.disabled = !free.length;
    box.checked = cur.allOn;
    box.indeterminate = n > 0 && !cur.allOn;
    box.setAttribute('aria-label', t('{name}: bütün birlikleri', '{name}: all its units', { name }));
    all.disabled = !free.length;
    setText(all, allLabel(cur.allOn));
    all.setAttribute('aria-label', `${name}: ${allLabel(cur.allOn)}`);
    const open = st.open[side].has(key);
    toggle.setAttribute('aria-expanded', String(open));
    syncChildren(body, open ? bodies() : []);
  };
  return { node, update };
}

// Faction gruplarinin sirasi pencere acilisinda bir kez kurulur (istemci denetimi D4): bir yanda secim yapinca oteki yanin
// listesi yeniden dizilmez, ayni noktaya ikinci tik baska faction'i secmez. Dusman iliskisi grup basligindaki ciple gorunur.
// Acilista karsi yanda secim varsa (ikondan acilan pencere) dusman factionlar basa alinir; sonradan gelen faction sona eklenir.
export function stableOrder(saved, factions, rank) {
  if (!saved) return [...factions].sort((x, y) => rank(y) - rank(x)).map((f) => f.id);
  const known = new Set(saved);
  return [...saved.filter((id) => factions.some((f) => f.id === id)), ...factions.filter((f) => !known.has(f.id)).map((f) => f.id)];
}

function battleColumn(st, side, heading) {
  const cache = new Map(); // anahtar -> { node, update }
  const entry = (key, make) => {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key);
  };
  const posture = el('select.input.sm', {
    'aria-label': t('{name} duruşu', 'Posture of {name}', { name: heading }),
    dataset: { key: `posture:${side}` },
    // SPEC-v11: yalniz Taarruzdaki kuvvet ilerler; durus degisince ilerleme onizlemesi yeniden kurulur
    onchange: () => { st[side === 'a' ? 'postureA' : 'postureB'] = posture.value; st.repaint(`posture:${side}`); },
  }, ...POSTURES.map((p) => el('option', { value: p.key }, label(p))));
  posture.value = st[side === 'a' ? 'postureA' : 'postureB'];
  const nameNode = el('span.bat-col-name');
  const countNode = el('span.bat-item-meta.bat-col-count', { hidden: true });
  // SPEC-v36 6.6: secilen toplam savas degeri buyuk yazi ve cubukla (iki kuvvet yan yana kiyaslanir; renk anlam tasimaz)
  const valueNum = el('span.bat-col-value-num');
  const barFill = el('span.bat-col-bar-fill');
  const valueNode = el('div.bat-col-value', { hidden: true }, valueNum, el('span.bat-col-bar', { 'aria-hidden': 'true' }, barFill));
  const listNode = el('div.bat-list');
  const node = el('section.bat-col', {},
    el('div.bat-col-head', {},
      el('div.bat-col-title', {}, el('span.bat-col-kicker', {}, heading), nameNode, countNode, valueNode),
      el('div.bat-posture', {}, el('span.muted', {}, t('Duruş', 'Posture')), posture)),
    listNode);
  const itemNode = (it, other) => {
    const row = entry(`i:${it.id}`, () => itemRow(st, side, it));
    row.update(it, other);
    return row.node;
  };
  // Tarafin govdesi: komutanligi olmayan tarafta bugunku duz liste; varsa komutanlik > birlik ve "bagli olmayanlar"
  const bodiesOf = (f, items, other) => {
    const { index } = st;
    const ids = new Set(items.map((it) => it.id));
    const inCommand = (id) => isCommand(index.byId.get(id)) || ancestorsOf(index, id).length > 0;
    if (!items.some((it) => inCommand(it.id))) return focusFirst(items, side === 'a' ? st.focus : null).map((it) => itemNode(it, other));
    const branch = (cmd) => {
      const kids = childrenOf(index, cmd.id);
      const rows = [cmd, ...kids.filter((x) => !isCommand(x))].filter((x) => ids.has(x.id));
      const subs = kids.filter(isCommand).map(branch).filter(Boolean);
      const all = [...rows, ...subs.flatMap((x) => x.items)];
      return all.length ? { cmd, rows, subs, items: all } : null;
    };
    const draw = (b) => {
      const g = entry(`c:${b.cmd.id}`, () => commandGroup(st, side, b.cmd.id));
      g.update({
        name: itemTitle(b.cmd), level: levelText(b.cmd.command), items: b.items, otherSet: other,
        bodies: () => [...b.rows.map((it) => itemNode(it, other)), ...b.subs.map(draw)],
      });
      return g.node;
    };
    const tops = index.commands.filter((c) => c.factionId === f.id && !ancestorsOf(index, c.id).length).map(branch).filter(Boolean);
    // odak birliginin dali ve bagli olmayanlarda odak birlik en ustte (SPEC-v36 6.6)
    const focus = side === 'a' ? st.focus : null;
    const holds = (b) => b.items.some((it) => it.id === focus);
    const out = (focus ? [...tops.filter(holds), ...tops.filter((b) => !holds(b))] : tops).map(draw);
    const loose = focusFirst(items.filter((it) => !inCommand(it.id)), focus);
    if (loose.length) {
      const g = entry(`l:${f.id}`, () => commandGroup(st, side, `loose:${f.id}`));
      g.update({ name: t('Komutanlığa bağlı olmayanlar', 'Not attached to a command'), level: '', items: loose, otherSet: other, bodies: () => loose.map((it) => itemNode(it, other)) });
      out.push(g.node);
    }
    return out;
  };
  // Guc cubugu tek basina da yenilenir: motorun onizlemesi (v50) satirlar cizildikten sonra gelir
  const paintValue = () => {
    const pair = strengthPair(st);
    const v = pair[side];
    const most = Math.max(pair.a, pair.b);
    setHidden(valueNode, !st[side].size);
    setText(valueNum, sideValueText(v));
    barFill.style.width = `${most > 0 ? Math.max(2, Math.round((v / most) * 100)) : 0}%`;
    const tip = strengthTip(st);
    if (valueNode.title !== tip) valueNode.title = tip;
  };
  // groups: taraf kimligi -> savasabilen ogeleri
  const update = (groups) => {
    const mine = st[side];
    const other = side === 'a' ? st.b : st.a;
    const otherFactions = factionsOf(other);
    const rank = (f) => { const r = relationTo(f.id, otherFactions); return r ? RELATION_RANK[r] : 0; };
    const present = factionList().filter((f) => groups.has(f.id));
    const first = st.order[side] === null;
    st.order[side] = stableOrder(st.order[side], present, rank);
    // SPEC-v36 6.6: secili birlikten acilan pencerede o birligin tarafi A sutununda en ustte (yalniz ilk dizilisde)
    if (first && side === 'a' && st.focus) st.order.a = pinFirst(st.order.a, (rawOf(st.focus) || {}).factionId);
    const ordered = st.order[side].map((id) => present.find((f) => f.id === id)).filter(Boolean);
    const names = factionsOf(mine).map((id) => factionName(factionById(id)));
    setText(nameNode, names.length ? names.join(', ') : t('Öğe seçin', 'Select items'));
    setHidden(countNode, !mine.size);
    setText(countNode, sideCountText(mine.size, st.rowsOf(mine)));
    paintValue();
    syncChildren(listNode, ordered.map((f) => {
      const g = entry(`f:${f.id}`, () => factionGroup(st, side, f));
      const items = groups.get(f.id);
      g.update(f, items, otherFactions, other, bodiesOf(f, items, other));
      return g.node;
    }));
  };
  return { node, update, paintValue };
}

// Yanin canli sayaci: birlik; 40'tan cokta birlik turu da (tavan yalniz orada isler, 6.1). SPEC-v36 6.6: "satir" yerine "birlik turu"
export function sideCountText(n, rows) {
  if (!n) return '';
  const units = t('{n} / {max} birlik', '{n} / {max} units', { n: fmtNum(n), max: BATTLE_SIDE_MAX });
  return n > BATTLE_ITEMS_LEGACY ? `${units} · ${t('birlik türü {n} / {max}', 'unit types {n} / {max}', { n: fmtNum(rows), max: BATTLE_SIDE_ROWS_MAX })}` : units;
}

// SPEC-v49 S-10: birligin kabaca gucu. Kart puani (combatValue) bir tanki iki milis sayar; motorda ise tank 12 piyade atesi ve 14 piyade canidir:
// puan turun guc x can karekokuyle agirlanir. Kart puani her yerde eskisi gibi kalir
export function fightValue(item) {
  let n = 0;
  for (const row of (item && item.forces) || []) {
    for (const x of [row, ...(Array.isArray(row.embarked) ? row.embarked : [])]) {
      const u = x && Number(x.count) > 0 ? unitTypeById(x.typeId) : null;
      const p = u ? PROFILES[(unitCategory(u.category) || {}).key] : null;
      if (p) n += Number(x.count) * combatValue(u) * Math.sqrt(p.power * p.hp);
    }
  }
  return n;
}
// Yanin secilen toplam gucu (kolon basligi) ve metni
export function sideValue(st, ids) {
  let n = 0;
  for (const id of ids) {
    const it = st.index && st.index.byId.get(id);
    if (!it) continue;
    const s = statsOf(st, it);
    if (s.fight === undefined) s.fight = fightValue(it);
    n += s.fight;
  }
  return n;
}
// v50: cubuk ve sayi. st.power sunucunun motoru bu secimle denemesidir { ratio (A / B), silent, terrain, merged }; gelmeden once yalniz
// fightValue. Iki sayinin carpimi ayni kalir, orani motorunki olur: rakam alistigimiz buyuklukte kalir, durus ve arazi iki yana birden isler
const POWER_FAR = 10;
export function strengthPair(st) {
  const a = sideValue(st, st.a);
  const b = sideValue(st, st.b);
  const p = st.power;
  if (!p || p.silent || !(p.ratio > 0) || !st.a.size || !st.b.size) return { a, b };
  const [x, y] = [Math.max(a, 1), Math.max(b, 1)];
  // Ezici farkta motorun orani doyar (kirilan yan hep ayni kayipta cekilir): kaba deger ayni yani daha da ustun gosteriyorsa o kalir
  const far = Math.abs(Math.log(p.ratio));
  if (far > Math.log(POWER_FAR) && (x > y) === (p.ratio > 1) && Math.abs(Math.log(x / y)) > far) return { a, b };
  const mid = Math.sqrt(x * y);
  return { a: mid * Math.sqrt(p.ratio), b: mid / Math.sqrt(p.ratio) };
}
// Cubugun ipucu: neyin sayildigi, neyin sayilmadigi
export function strengthTip(st) {
  const p = st.power;
  const rough = t('Sayı, kart puanı ve türün ateş gücü ile dayanıklılığından hesaplanır.', 'Worked out from numbers, card score and the firepower and toughness of the type.');
  if (!p) return `${rough} ${t('Duruş, arazi ve silah eşleşmesi henüz sayılmadı.', 'Posture, terrain and weapon match-ups are not counted yet.')}`;
  const ground = p.terrain ? '' : p.final ? t('Arazinin bir kısmı alınamadı, orası yaklaşık sayıldı.', 'Part of the terrain could not be loaded and is approximated.') : t('Arazi henüz tam gelmedi, eksiği yaklaşık sayıldı.', 'The terrain has not fully arrived yet; the missing part is approximated.');
  if (p.silent) {
    return [rough, t('Bu duruş ve mesafeyle kimse kimseye ulaşamıyor ya da zarar veremiyor; çubuk bu kaba sayıda kaldı. Duruş, ilerleme ya da seçim değişirse sonuç da değişebilir.',
      'With these postures and distances nobody can reach or hurt anybody, so the bar stays at this rough number. Another posture, advance or selection can change that.'), ground].filter(Boolean).join(' ');
  }
  return [
    t('Savaş motoru bu seçimi birkaç kez dener. Sayı, silah eşleşmesi, menzil, duruş, tahkimat, cephane, ikmal, tecrübe, saat ve hava sayılır.',
      'The combat engine tries this selection a few times. Numbers, weapon match-ups, range, posture, fortification, ammunition, supply, experience, time and weather are counted.'),
    ground || t('Arazi de sayıldı.', 'Terrain is counted too.'),
    p.merged ? t('Büyük seçimde yakın birlikler birlikte denenir.', 'In a large selection nearby units are tried together.') : '',
    t('Şans sayılmaz: yakın güçlerde sonuç dönebilir.', 'Luck is not counted: close forces can go either way.'),
  ].filter(Boolean).join(' ');
}
// Pencerenin onizleme istegi. params(): "Simüle et"in gonderecegi alanlar; paint(): iki cubuk. Yanit gelene kadar eski oran yeni secime uygulanir;
// yanit yoksa (baglanti, gecersiz secim) cubuk kaba degere doner. Arazi gelmediyse secim durulunca bir kez daha, bekleyerek sorulur. Baglanti
// kopup gelince de sorulur: kopukken degisen secim yanitsiz kalmistir. stop: simdilik birak; close: pencere kapandi, artik hic sorma
const POWER_DELAY_MS = 30;
const POWER_TERRAIN_MS = 350;
export function powerProbe(st, params, paint) {
  let timer = null;
  let turn = 0;
  const set = (p) => { st.power = p; paint(); };
  const ask = async (wait) => {
    const mine = ++turn;
    if (!st.a.size || !st.b.size) { if (st.power) set(null); return; }
    let res = null;
    try { res = await staffRequest('battle:preview', { op: params(), ...(wait ? { wait: true } : {}) }, { timeoutMs: 20000 }); } catch { /* baglanti yok ya da yanit gelmedi */ }
    if (mine !== turn || (res && res.stale)) return;
    if (!res || !res.ok || !(res.ratio > 0)) { set(wait && st.power ? { ...st.power, final: true } : null); return; }
    set({ ratio: res.ratio, silent: res.silent === true, terrain: res.terrain === true, merged: res.merged === true, final: wait });
    if (!res.terrain && !wait) timer = setTimeout(() => ask(true), POWER_TERRAIN_MS);
  };
  let off = null;
  let closed = false;
  const soon = () => { clearTimeout(timer); turn += 1; timer = setTimeout(() => ask(false), POWER_DELAY_MS); };
  const stop = () => { clearTimeout(timer); turn += 1; if (off) off(); off = null; staffEmit('battle:preview', { op: null }); };
  return {
    ask() {
      if (closed) return;
      if (!off) off = store.on('connection', (on) => { if (on) soon(); });
      soon();
    },
    stop,
    close() { closed = true; stop(); },
  };
}
export function sideValueText(v) {
  return t('Kabaca güç {v}', 'Rough strength {v}', { v: fmtNum(v, 0) });
}

// Kimligi listenin basina alir (yoksa liste aynen)
export function pinFirst(order, id) {
  if (!id || !Array.isArray(order) || !order.includes(id)) return order;
  return [id, ...order.filter((x) => x !== id)];
}
// Odak ogesi dizinin basinda (yoksa dizi aynen)
export function focusFirst(items, id) {
  if (!id) return items;
  const i = items.findIndex((it) => it.id === id);
  return i > 0 ? [items[i], ...items.slice(0, i), ...items.slice(i + 1)] : items;
}

// Simule et neden kapali (SPEC-v36 6.6): dugmenin yaninda tek cumle; hazirsa ''
export function battleBlocker(st) {
  if (!st.a.size && !st.b.size) return t('Her iki kuvvette en az bir birlik seçin.', 'Select at least one unit in each force.');
  if (!st.a.size) return t('Kuvvet A\'da en az bir birlik seçin.', 'Select at least one unit in Force A.');
  if (!st.b.size) return t('Kuvvet B\'de en az bir birlik seçin.', 'Select at least one unit in Force B.');
  const side = sideIssue(st);
  if (side) return side;
  const reserve = reserveIssue(st);
  if (reserve) return reserve;
  if (!st.force && relationIssues(st.a, st.b).length) return t('Taraflar düşman değil: yukarıdan "Düşman yap" deyin ya da kutuyu işaretleyin.', 'The parties are not hostile: press "Make them hostile" above or tick the box.');
  return '';
}

// Pencerenin alt satirinda Simule et'in solunda neden yazisi (yoksa kurar). box: pencere kutusu
function footReason(box) {
  const foot = box && typeof box.querySelector === 'function' ? box.querySelector('.modal-foot') : null;
  if (!foot) return null;
  let why = foot.querySelector('.bat-sim-why');
  if (!why) {
    why = el('span.bat-sim-why', { role: 'status', hidden: true });
    foot.insertBefore(why, foot.firstChild);
  }
  return why;
}
function paintReason(node, text) {
  if (!node) return;
  setHidden(node, !text);
  setText(node, text || '');
}

// ---- kapsam (SPEC-v25 6.6-6.10)

const BATTLE_SIZES = ['small', 'command', 'front'];

// Boyun yan kademeleri; "Ayri ayarlandi"da pencerenin kendi ayari
function levelsOf(st) {
  if (st.size === 'separate') return st.custom;
  return { a: st.size === 'small' ? 0 : 1, b: st.size === 'front' ? 1 : 0 };
}

const scopeCtx = (st) => ({ index: st.index, types: st.types, canFight });
const hasLevel = (st, side) => sideLevels(st.index, st.seeds[side], st.commands[side]).length > 0;

// Pencerenin baslangic durumu. Tohumlar (6.7): verilen birlikler; yalniz komutanlik verildiyse kendi birligi, yoksa karsi yana en
// yakin bagli birlik. dropped: secimden dusulenler (savasamayan, hedefle ayni tarafta)
export function newBattleState({ itemId = null, sideA = [], sideB = [], commandA = null, commandB = null, size = 'small' } = {}) {
  return indexed(() => {
    const set2 = () => ({ a: new Set(), b: new Set() });
    const index = commandIndex(store.raw.items || []);
    const st = {
      a: new Set(), b: new Set(), postureA: 'attack', postureB: 'defend', rounds: DEFAULT_ROUNDS, force: false, repaint: () => {},
      order: { a: null, b: null }, // faction sirasi pencere acilisinda bir kez (stableOrder)
      reserve: { a: new Set(), b: new Set() }, // SPEC-v8 2. asama: ihtiyat ikonlari
      advance: true, // SPEC-v11 karar 2: "Birlikleri temas mesafesine yaklastir" kutusu isaretli gelir
      outlook: null, // secimin ilerleme onizlemesi (battleOutlook); her cizimde yeniden kurulur
      sorties: new Map(), wings: [], // SPEC-v22 3: ucak gemisinden kalkacak hava araclari (varsayilan hepsi)
      seeds: set2(), picked: set2(), removed: set2(), open: set2(),
      commands: { a: isCommand(index.byId.get(commandA)) ? commandA : null, b: isCommand(index.byId.get(commandB)) ? commandB : null },
      size: 'small', custom: { a: 0, b: 0 }, sides: null, index, types: typeMap, dropped: { unable: 0, same: 0 }, seedNote: null,
      focus: null, // SPEC-v36 6.6: secili birlikten acildiysa o birlik (A'da isaretli ve en ustte)
    };
    const items = (list) => list.map(rawOf).filter(Boolean);
    const points = (list) => items(list).map(pointOf).filter(Boolean);
    const given = { a: items(itemId ? [itemId] : sideA), b: items(sideB) };
    const enemies = new Set(given.b.map((x) => x.factionId));
    if (!enemies.size && st.commands.b) enemies.add(rawOf(st.commands.b).factionId);
    for (const it of given.a) {
      if (!canFight(it)) { if (!isCommand(it)) st.dropped.unable += 1; continue; }
      if (!itemId && enemies.has(it.factionId)) { st.dropped.same += 1; continue; }
      st.seeds.a.add(it.id);
    }
    for (const it of given.b) if (canFight(it) && !st.seeds.a.has(it.id)) st.seeds.b.add(it.id);
    if (itemId && st.seeds.a.has(itemId)) st.focus = itemId;
    else if (given.a.length === 1 && st.seeds.a.has(given.a[0].id)) st.focus = given.a[0].id;
    if (!st.seeds.a.size && st.commands.a) {
      const seed = commandSeed(index, st.commands.a, points(st.seeds.b.size ? [...st.seeds.b] : st.commands.b ? [st.commands.b] : []), canFight);
      if (seed) st.seeds.a.add(seed.id);
    }
    if (!st.seeds.b.size && st.commands.b) {
      const seed = commandSeed(index, st.commands.b, points(st.seeds.a.size ? [...st.seeds.a] : st.commands.a ? [st.commands.a] : []),
        (x) => canFight(x) && !st.seeds.a.has(x.id));
      if (seed) {
        st.seeds.b.add(seed.id);
        if (seed.id !== st.commands.b) st.seedNote = { command: st.commands.b, unit: seed.id };
      }
    }
    if (BATTLE_SIZES.includes(size) && (size === 'small' || hasLevel(st, 'a')) && (size !== 'front' || hasLevel(st, 'b'))) st.size = size;
    rebuildSides(st);
    // Gruplar kapali gelir; secili birligi olan acik
    for (const side of ['a', 'b']) {
      for (const id of st.seeds[side]) {
        if (isCommand(index.byId.get(id))) st.open[side].add(id);
        const ups = ancestorsOf(index, id);
        for (const up of ups) st.open[side].add(up.id);
        if (!ups.length) st.open[side].add(`loose:${index.byId.get(id).factionId}`);
      }
    }
    return st;
  });
}

// Yanlari kapsamdan yeniden kurar (st.a, st.b ayni kumeler kalir: satirlar ve ihtiyat onlari okur). Cikan birlik ihtiyattan da duser
export function rebuildSides(st) {
  st.index = commandIndex(store.raw.items || []);
  st.types = typeMap || new Map((store.raw.unitTypes || []).map((x) => [x.id, x]));
  if ((st.size === 'command' && !hasLevel(st, 'a')) || (st.size === 'front' && !(hasLevel(st, 'a') && hasLevel(st, 'b')))) st.size = 'small';
  st.sides = computeSides(st, levelsOf(st), scopeCtx(st));
  for (const side of ['a', 'b']) {
    st[side].clear();
    for (const id of st.sides[side].ids) st[side].add(id);
    for (const id of [...st.reserve[side]]) if (!st[side].has(id)) st.reserve[side].delete(id);
  }
  st.rowsOf = (ids) => [...ids].reduce((n, id) => n + sideRows(st.index.byId.get(id), st.types), 0);
}

const itemsOfIds = (st, ids) => [...ids].map((id) => st.index.byId.get(id)).filter(Boolean);
const SIDE_NAME = { a: () => t('Kuvvet A', 'Force A'), b: () => t('Kuvvet B', 'Force B') };

// "Kuvvet A: 12 birlik · deger 3.400 · satir 44 / 1.800"
function sideMeta(st, side, ids) {
  const list = itemsOfIds(st, ids);
  const value = list.reduce((n, it) => n + statsOf(st, it).value, 0);
  const rows = list.reduce((n, it) => n + sideRows(it, st.types), 0);
  return t('{side}: {n} birlik · değer {v} · birlik türü {r} / {max}', list.length === 1 ? '{side}: {n} unit · value {v} · unit types {r} / {max}' : '{side}: {n} units · value {v} · unit types {r} / {max}', {
    side: SIDE_NAME[side](), n: fmtNum(list.length), v: fmtNum(value), r: fmtNum(rows), max: fmtNum(BATTLE_SIDE_ROWS_MAX),
  });
}

function nearText(st, a, b) {
  const points = (ids) => itemsOfIds(st, ids).map(pointOf).filter(Boolean);
  const km = nearestKm(points(a), points(b));
  return km === null ? '' : t('en yakın uzaklık {km}', 'nearest distance {km}', { km: fmtKm(km) });
}

// "Catismanin boyu" secenekleri (6.6); hicbir yanda komutanlik yoksa bos dizi (grup cizilmez). { key, label, meta, disabled, why, checked }
export function sizeChoices(st) {
  const has = { a: hasLevel(st, 'a'), b: hasLevel(st, 'b') };
  if (!has.a && !has.b) return [];
  const noA = t('Saldıran bir komutanlığa bağlı değil', 'The attacker is not attached to a command');
  const noB = t('Hedef bir komutanlığa bağlı değil', 'The target is not attached to a command');
  const text = {
    small: (v) => t('Küçük: {n} x {m}, yalnız seçilenler', 'Small: {n} x {m}, only the selected', v),
    command: (v) => t('Komutanlıkla saldırı: {n} x {m}', 'Command attack: {n} x {m}', v),
    front: (v) => t('Cephe savaşı: iki komutanlığın bütün birlikleri, {n} x {m}', 'Front battle: all units of both commands, {n} x {m}', v),
    separate: (v) => t('Ayrı ayarlandı: {n} x {m}', 'Set separately: {n} x {m}', v),
  };
  const choice = (key, a, b, why) => ({
    key, label: text[key]({ n: fmtNum(a.length), m: fmtNum(b.length) }), disabled: !!why, why, checked: st.size === key,
    meta: why ? '' : [sideMeta(st, 'a', a), sideMeta(st, 'b', b), nearText(st, a, b)].filter(Boolean).join(' · '),
  });
  const out = BATTLE_SIZES.map((key) => {
    const why = key !== 'small' && !has.a ? noA : key === 'front' && !has.b ? noB : '';
    const got = computeSides(st, levelsOf({ size: key }), scopeCtx(st)); // komutanligi olmayan yan tohumuyla kalir
    return choice(key, got.a.ids, got.b.ids, why);
  });
  if (st.size === 'separate') out.push(choice('separate', [...st.a], [...st.b], ''));
  return out;
}

// Yanin kendi kapsam secenekleri (6.6 "Kapsami ayri ayarla"): { level, label, meta, checked }
export function scopeChoices(st, side) {
  const levels = sideLevels(st.index, st.seeds[side], st.commands[side]);
  const now = Math.min(levelsOf(st)[side], levels.length);
  const other = side === 'a' ? 'b' : 'a';
  const named = (ids, level) => {
    if (level === 0) return t('Yalnız seçilenler', 'Only the selected');
    if (ids.length > 1) return t('{n} komutanlık: bütün birlikleri', '{n} commands: all their units', { n: ids.length });
    const name = itemTitle(st.index.byId.get(ids[0]));
    return level === 1 ? t('{name}: bütün birlikleri', '{name}: all its units', { name }) : t('Bir üst: {name}', 'One level up: {name}', { name });
  };
  return [[], ...levels].map((ids, level) => {
    const got = computeSides(st, { ...levelsOf(st), [side]: level }, scopeCtx(st));
    return {
      level, label: named(ids, level), checked: level === now,
      meta: [sideMeta(st, side, got[side].ids), nearText(st, got[side].ids, got[other].ids)].filter(Boolean).join(' · '),
    };
  });
}

// Boy ya da yan kapsami secildi. Her secim tohumdan yeniden kurulur, cikarilanlar korunur (rebuildSides)
export function chooseSize(st, key) {
  if (BATTLE_SIZES.includes(key)) st.size = key;
}
export function chooseScope(st, side, level) {
  st.custom = { ...levelsOf(st), [side]: level };
  st.size = 'separate';
}

// Yanin tavan sorunu (Simule et kapali) ya da ''
export function sideIssue(st) {
  for (const side of ['a', 'b']) {
    const p = sideProblem(itemsOfIds(st, st[side]), st.types);
    if (p) return `${SIDE_NAME[side]()}: ${t(p.tr, p.en)}`;
  }
  return '';
}

// Kapsam notlari: kirpma (6.10), katilamayanlar (6.9), secimden dusulenler (6.5), hedef komutanligin tohumu (6.7)
export function scopeNotes(st) {
  const out = [];
  const note = st.seedNote && st.b.has(st.seedNote.unit) ? itemsOfIds(st, [st.seedNote.command, st.seedNote.unit]) : [];
  if (note.length === 2) {
    out.push(t('Hedef komutanlık {command}: savaşacak birlik {unit}.', 'Target command {command}: the fighting unit is {unit}.', { command: itemTitle(note[0]), unit: itemTitle(note[1]) }));
  }
  const { unable, same } = st.dropped;
  if (unable) {
    out.push(t('Seçimden {n} birlik katılamaz: birimi ya da tarafı yok.', unable === 1 ? '1 selected unit cannot take part: no units or no party.' : '{n} selected units cannot take part: no units or no party.', { n: unable }));
  }
  if (same) {
    out.push(t('Seçimden {n} birlik hedefle aynı tarafta, katılmaz.', same === 1 ? '1 selected unit is on the same side as the target and does not take part.' : '{n} selected units are on the same side as the target and do not take part.', { n: same }));
  }
  for (const side of ['a', 'b']) {
    const x = st.sides[side];
    if (x.left > 0) {
      const why = [x.byItems ? t('birlik sınırı', 'unit limit') : '', x.byRows ? t('birlik türü sınırı', 'unit type limit') : ''].filter(Boolean).join(', ');
      out.push(`${SIDE_NAME[side]()}: ${t('Karşı yana en yakın {n} birlik alındı, {k} birlik dışarıda ({why}).', 'The {n} units closest to the other side were taken, {k} left out ({why}).', { n: fmtNum(x.ids.length), k: fmtNum(x.left), why })}`);
    }
    if (x.unable) {
      out.push(`${SIDE_NAME[side]()}: ${t('{n} birlik katılamaz: birimi ya da tarafı yok.', '{n} cannot take part: no units or no party.', { n: fmtNum(x.unable) })}`);
    }
  }
  return out;
}

// 6.11 mesafe ozeti (advanceOutlook); iki yan secili ve ikiden cok birlik varken
export function distanceText(st) {
  if (!st.outlook || !st.a.size || !st.b.size || st.a.size + st.b.size < 3) return '';
  let silent = 0;
  let moves = 0;
  for (const info of st.outlook.units.values()) { if (info.silent) silent += 1; if (info.move) moves += 1; }
  const stay = st.outlook.units.size - moves;
  const parts = [ // sifir olan parca yazilmaz
    silent ? t('{n} birlik bu mesafeden ateş edemez', silent === 1 ? '1 unit cannot fire at this distance' : '{n} units cannot fire at this distance', { n: fmtNum(silent) }) : '',
    moves ? t('{n} birlik ilerleyecek', moves === 1 ? '1 unit will advance' : '{n} units will advance', { n: fmtNum(moves) }) : '',
    stay ? t('{n} birlik yerinde kalır', stay === 1 ? '1 unit stays in place' : '{n} units stay in place', { n: fmtNum(stay) }) : '',
  ].filter(Boolean);
  return parts.length ? `${parts.join(', ')}.` : '';
}

// Istegin cephe alani (6.4): kapsami tek komutanlik olan yan; gonderilen listede o komutanligin en az bir birligi varsa
export function frontsParam(st, idsA, idsB) {
  const fronts = {};
  for (const [side, ids] of [['a', idsA], ['b', idsB]]) {
    const { commands } = st.sides[side];
    if (!(levelsOf(st)[side] > 0) || commands.length !== 1) continue;
    const [id] = commands;
    if (ids.some((x) => x === id || ancestorsOf(st.index, x).some((up) => up.id === id))) fronts[side] = id;
  }
  return Object.keys(fronts).length ? { fronts } : {};
}

// "Catismanin boyu" ve "Kapsami ayri ayarla" bolumu. Imza degismedikce yeniden kurulmaz; odak data-key ile geri gelir
function scopeBlock(st) {
  const host = el('div.bat-scope-host');
  let sig = null;
  let detailsOpen = false;
  const radio = (name, key, c, onPick) => {
    const box = el('input', { type: 'radio', name, disabled: !!c.disabled, dataset: { key }, onchange: () => { onPick(); st.repaint(key); } });
    box.checked = c.checked;
    return el(`label.check.bat-size-opt${c.disabled ? '.disabled' : ''}`, {}, box, el('span.bat-item-text', {},
      el('span.bat-item-name', {}, c.label), c.why || c.meta ? el('span.bat-item-meta', {}, c.why || c.meta) : null));
  };
  const update = () => {
    const sizes = sizeChoices(st);
    const scopes = sizes.length ? { a: scopeChoices(st, 'a'), b: scopeChoices(st, 'b') } : null;
    const next = JSON.stringify([sizes, scopes]);
    if (next === sig) return;
    sig = next;
    clear(host);
    if (!sizes.length) return;
    const details = el('details.bat-scope', { ontoggle: () => { detailsOpen = details.open; } },
      el('summary', {}, t('Kapsamı ayrı ayarla', 'Set each side separately')),
      ...['a', 'b'].map((side) => el('fieldset.bat-size', {}, el('legend', {}, SIDE_NAME[side]()),
        ...scopes[side].map((c) => radio(`bat-scope-${side}`, `scope:${side}:${c.level}`, c, () => chooseScope(st, side, c.level))))));
    details.open = detailsOpen;
    host.append(el('fieldset.bat-size', {}, el('legend', {}, t('Çatışmanın boyu', 'Battle size')),
      ...sizes.map((c) => radio('bat-size', `size:${c.key}`, c, () => chooseSize(st, c.key)))), details);
  };
  return { node: host, update, sig: () => sig };
}

function warnBlock(st) {
  const issues = relationIssues(st.a, st.b);
  if (!issues.length) { st.force = false; return null; }
  const box = el('input', { type: 'checkbox', onchange: () => { st.force = box.checked; st.repaint(); } });
  box.checked = st.force;
  return el('div.bat-warn', { role: 'status' },
    el('ul', {}, ...issues.map((x) => el('li', {}, t('{a} ile {b}: {rel}', '{a} and {b}: {rel}', {
      a: factionName(factionById(x.a)), b: factionName(factionById(x.b)), rel: relationLabel(x.rel),
    })))),
    markWrite(el('button.btn.sm', { type: 'button', dataset: { field: 'bat.hostile' }, title: t('İlişki değişir, seçiminiz yerinde kalır; Ctrl+Z geri alır', 'The relation changes and your selection stays; Ctrl+Z undoes it'), onclick: () => makeHostile(st, issues) }, t('Düşman yap', 'Make them hostile'))),
    el('label.check', {}, box, el('span', {}, t('Bu ilişkiye rağmen simüle et', 'Simulate despite this relation'))),
    el('p.hint', {}, t('Kuşatma yalnız düşman taraflar arasında sayılır; işgal ateşkeste de sürer.', 'Encirclement only counts between hostile parties; an occupation also goes on in a ceasefire.')));
}

// SPEC-v49 P-10: kutudaki ciftler tek islemle dusman olur; pencere ve secim yerinde kalir
async function makeHostile(st, issues) {
  const r = await guard(op('faction:relations', { set: issues.map(({ a, b }) => ({ a, b, relation: 'hostile' })) }));
  if (r === undefined) return;
  st.repaint();
  const go = document.querySelector('.bat-modal .modal-foot .btn.primary'); // basilan dugme kalkti: klavye pencerede kalsin
  if (go && !go.disabled) go.focus({ preventScroll: true });
}

function unassignedNote() {
  const n = liveItems().filter((it) => !canFight(it)).length;
  if (!n) return null;
  return el('p.muted.small', {}, t('{n} öğenin birlikleri var ama tarafı seçilmemiş; bu listede görünmez.',
    n === 1 ? '1 item has units but no party; it is not listed here.' : '{n} items have units but no party; they are not listed here.', { n }));
}

// SPEC-v7 4: dugme once "Arazi inceleniyor…" der; sunucu araziyi bitirip motoru baslatinca bu sokete 'battle:phase'
// { phase: 'compute' } gonderir (api.js store'a iletir) ve dugme "Hesaplaniyor…" olur. Donen fonksiyon dinlemeyi birakir.
function busyLabel(btn) {
  btn.textContent = t('Arazi inceleniyor…', 'Reading the terrain…');
  return store.on('battle:phase', (p) => {
    if (p && p.phase === 'compute' && btn.disabled) btn.textContent = t('Hesaplanıyor…', 'Calculating…');
  });
}

// Catisma yanitini bekleme suresi: ilk catismada arazi dosemeleri indirilir, buyuk catisma 20 saniyeyi asabilir. Sunucunun en uzun
// yolundan uzun: yol denetimi 6 sn + arazi 15 sn + hesap tavani 120 sn (server/war-runner.js WAR_WORKER_TIMEOUT_MS); kisa olursa
// rapor hazirken pencere "Sunucu yanit vermedi" der
const BATTLE_WAIT_MS = 160000;

async function simulate(params) {
  const km = iconKm(); // SPEC-v44 1.2: cekilme uzakligi ikon boyuna gore
  const res = await op('battle:simulate', { ...params, ...(km ? { retreatKm: km } : {}) }, { timeoutMs: BATTLE_WAIT_MS });
  if (!res || !res.battle) throw new Error(t('Rapor alınamadı', 'The report could not be retrieved'));
  return res.battle;
}

// Bu sayidan cok birlikte ilerleme onizlemesi ve kapsam sayilari tiktan hemen sonra (kisa gecikmeyle) kurulur: tik hizli kalir
const DEFER_FROM = 60;
const DEFER_MS = 90;

// SPEC-v25 6.6: { itemId } bugunku tek ikon; sideA, sideB kimlik listeleri; commandA, commandB komutanlik; size 'small' | 'command' | 'front'
export async function openBattleDialog({ itemId = null, sideA = [], sideB = [], commandA = null, commandB = null, size = 'small' } = {}) {
  if (!fullAdmin()) return;
  const st = newBattleState({ itemId, sideA, sideB, commandA, commandB, size });
  const anyFight = liveItems().some(canFight);
  const colA = battleColumn(st, 'a', SIDE_NAME.a());
  const colB = battleColumn(st, 'b', SIDE_NAME.b());
  const cols = el('div.bat-cols', {}, colA.node, colB.node);
  const scope = scopeBlock(st);
  const distHost = el('p.bat-distance', { role: 'status', hidden: true });
  const scopeNoteHost = el('div');
  // SPEC-v11 karar 2: kutu isaretliyken istek advance: true tasir; isaretsizken alan hic gitmez (bugunku davranis)
  const advanceBox = el('input', {
    type: 'checkbox', dataset: { key: 'advance' },
    onchange: () => { st.advance = advanceBox.checked; st.repaint(); },
  });
  advanceBox.checked = st.advance;
  const advanceRow = el('div.bat-options.bat-advance', {},
    el('label.check', {}, advanceBox, el('span', {}, t('Birlikleri temas mesafesine yaklaştır', 'Move units into contact'))),
    el('span.muted.small', {}, t('Taarruzdaki kara ikonları karşı ikonlara menzil mesafesine kadar ilerler; sonuçlar uygulanınca haritada yeni yerlerinde durur.',
      'Attacking ground icons advance to firing range of the opposing icons; when the results are applied they stay at their new positions on the map.')));
  // SPEC-v44 1.4: yalniz yol sudan geciyorsa gorunur
  const landingBox = el('input', { type: 'checkbox', dataset: { key: 'landing', field: 'battle.landing' }, onchange: () => { st.landing = landingBox.checked; st.repaint(); } });
  const landingRow = el('div.bat-options.bat-advance.bat-landing', { hidden: true },
    el('label.check', {}, landingBox, el('span', {}, t('Denizden çıkarma', 'Landing from the sea'))),
    el('span.muted.small', {}, t('Yol sudan geçiyor: birlikler karşı kıyıya çıkar. İlk {n} adımda ateşleri zayıf, kayıpları fazladır; yakındaki düşman gemisi kaybı artırır, dost gemi azaltır.',
      'The way crosses the sea: units come ashore on the far side. In the first {n} steps they fire less and lose more; enemy ships nearby raise their losses, friendly ships lower them.', { n: LANDING_STEPS })));
  const advanceHost = el('div.bat-advance-notes');
  const sortieHost = el('div');
  const warnHost = el('div');
  const noteHost = el('div');
  const errorBox = el('div.form-error', { role: 'alert', hidden: true });
  const rounds = el('input.input.sm.bat-rounds', { type: 'number', min: String(MIN_ROUNDS), max: String(MAX_ROUNDS), step: '1', 'aria-label': t('Adım sayısı', 'Number of steps') });
  rounds.value = String(st.rounds);
  // Ihtiyatin girecegi tur (SPEC-v8 2. asama): satir yalniz ihtiyat secilince gorunur
  const reserveRound = el('input.input.sm.bat-rounds', {
    type: 'number', min: String(RESERVE_ROUND_MIN), max: String(MAX_ROUNDS), step: '1', dataset: { key: 'reserveRound' },
    'aria-label': t('İhtiyatın gireceği adım', 'Step the reserves join'),
  });
  reserveRound.value = String(defaultReserveRound(st.rounds));
  // Kutuya elle dokunulmadikca tur sayisini izler: min(3, tur sayisi) (gece dogrulamasi D-5)
  let reserveTouched = false;
  reserveRound.addEventListener('input', () => { reserveTouched = true; });
  rounds.addEventListener('input', () => {
    if (!reserveTouched) reserveRound.value = String(reserveRoundValue(rounds.value, reserveRound.value, false));
  });
  const reserveHost = el('div.bat-options', { hidden: true },
    el('span.muted', {}, t('İhtiyatın gireceği adım:', 'Reserves join at step:')), reserveRound,
    el('span.muted.small', {}, t('ya da kuvvetinin kaybı %{n} olunca', 'or when their force has lost {n}%', { n: fmtNum(RESERVE_TRIGGER * 100) })));
  const conditions = conditionsPicker(); // SPEC-v46 SA-18
  conditions.node.addEventListener('change', () => power.ask());
  for (const box of [rounds, reserveRound]) box.addEventListener('input', () => power.ask());
  // "Simüle et"in istegi; guc onizlemesi (v50) ayni alanlari sorar
  const paramsOf = (n, rr) => ({
    sideA: [...st.a], sideB: [...st.b], postureA: st.postureA, postureB: st.postureB, rounds: n,
    ...reserveParams(st, rr),
    ...(st.force ? { force: true } : {}),
    ...advanceParams(st),
    ...sortiesOf(st),
    ...frontsParam(st, [...st.a], [...st.b]),
    ...conditions.params(),
  });
  const power = powerProbe(st, () => {
    const n = Math.min(MAX_ROUNDS, Math.max(MIN_ROUNDS, Math.round(Number(rounds.value)) || DEFAULT_ROUNDS));
    return paramsOf(n, reserveRoundValue(n, reserveRound.value, reserveTouched));
  }, () => indexed(() => { colA.paintValue(); colB.paintValue(); }));
  let simBtn = null;
  let simWhy = null;
  let dialog = null;
  let later = null;
  let wingSig = '';
  let paneScroll = 0;
  let notesSig = '';
  const ready = () => st.a.size > 0 && st.b.size > 0 && (st.force || !relationIssues(st.a, st.b).length) && !reserveIssue(st) && !sideIssue(st);
  const fighters = () => {
    const groups = new Map();
    for (const it of liveItems()) {
      if (!canFight(it)) continue;
      if (!groups.has(it.factionId)) groups.set(it.factionId, []);
      groups.get(it.factionId).push(it);
    }
    return groups;
  };
  const paintColumns = () => {
    const groups = fighters();
    colA.update(groups);
    colB.update(groups);
  };
  // Ilerleme ozeti ve uyarilari (analiz S-2, S-5): uzakta kalan ikon simule etmeden once gorulur
  const paintAdvance = () => {
    const far = distanceText(st);
    distHost.hidden = !far;
    distHost.textContent = far;
    landingRow.hidden = !landingOpen(st);
    clear(advanceHost);
    for (const x of advanceAdvice(st)) {
      advanceHost.append(x.tone === 'warn' ? el('div.bat-warn', { role: 'status' }, x.text) : el('p.muted.small.bat-advance-sum', {}, x.text));
    }
  };
  const focusOn = (focusKey) => {
    if (!focusKey || !dialog || (document.activeElement && document.activeElement.dataset && document.activeElement.dataset.key === focusKey)) return;
    const target = dialog.querySelector(`[data-key="${CSS.escape(focusKey)}"]`);
    if (target) target.focus({ preventScroll: true });
  };
  st.repaint = (focusKey = null) => indexed(() => {
    // SPEC-v25 6.12: satir dugumleri yerinde kaldigi icin listelerin kaydirmasi kendiliginden korunur (okumak her tikte yerlesimi zorlar)
    // telefonda listeler kendi icinde kaymaz (inceleme A-13): pencere govdesinin kaydirmasi da korunur
    const pane = typeof cols.closest === 'function' ? cols.closest('.modal-body') : null;
    // Kaydirma olayla izlenir: her tikte okumak yerlesimi zorlar; yalniz ustteki bolumler boy degistirince geri yazilir
    if (pane && !pane.dataset.batScroll) {
      pane.dataset.batScroll = '1';
      pane.addEventListener('scroll', () => { paneScroll = pane.scrollTop; }, { passive: true });
    }
    const paneTop = paneScroll;
    const headSig = `${scope.sig()}|${notesSig}`;
    rebuildSides(st);
    st.pts = null;
    clearTimeout(later);
    const big = st.a.size + st.b.size > DEFER_FROM;
    if (big) {
      later = setTimeout(() => indexed(() => {
        st.pts = null;
        st.outlook = battleOutlook(st);
        paintColumns();
        paintAdvance();
        scope.update();
        focusOn(document.activeElement === document.body ? focusKey : null);
      }), DEFER_MS);
    } else {
      st.outlook = battleOutlook(st);
      scope.update();
      paintAdvance();
    }
    paintColumns();
    const notes = scopeNotes(st);
    if (notes.join('\n') !== notesSig) {
      notesSig = notes.join('\n');
      clear(scopeNoteHost);
      for (const text of notes) scopeNoteHost.append(el('p.muted.small.bat-scope-note', { role: 'status' }, text));
    }
    // ustteki bolumler (boy secenekleri, notlar) degistiyse pencere govdesinin kaydirmasi geri yazilir
    if (headSig !== `${scope.sig()}|${notesSig}`) {
      if (pane) pane.scrollTop = paneTop;
    }
    // SPEC-v22 3: secili ikonlardaki hava grubu tanimli ucak gemileri; secim (st.sorties) yeniden cizimde korunur
    st.wings = carrierWings(itemsOfIds(st, [...st.a, ...st.b]), store.raw.unitTypes);
    const wings = JSON.stringify(st.wings);
    if (wings !== wingSig) {
      wingSig = wings;
      clear(sortieHost);
      const sorties = sortieBlock(st, st.wings, () => power.ask());
      if (sorties) sortieHost.append(sorties);
    }
    clear(warnHost);
    const warn = warnBlock(st);
    if (warn) warnHost.append(warn);
    for (const issue of [reserveIssue(st), sideIssue(st)]) if (issue) warnHost.append(el('div.bat-warn', { role: 'status' }, issue));
    reserveHost.hidden = !Object.keys(reserveParams(st, 0)).length;
    if (simBtn) simBtn.disabled = !ready();
    paintReason(simWhy, ready() ? '' : battleBlocker(st));
    focusOn(focusKey);
    power.ask();
  });
  const emptyText = el('p.bat-empty', {}, t('Çatışma için önce Savaş sekmesinde taraf ve birlik türü ekleyin, sonra haritadaki ikonlarda taraf seçip birlik ekleyin.',
    'To start a battle, first add parties and unit types in the War tab, then pick a party and add units on the map icons.'));
  const noteNode = unassignedNote();
  if (noteNode) noteHost.append(noteNode);
  const body = anyFight
    ? el('div.bat-dialog', {}, scope.node, distHost, scopeNoteHost, cols, noteHost, warnHost, sortieHost,
      advanceRow, landingRow, advanceHost,
      el('div.bat-options', {}, el('span.muted', {}, t('Adım sayısı', 'Steps')), rounds,
        el('span.muted.small', {}, t('Her adımda iki kuvvet aynı anda ateş eder; bir adım yaklaşık yarım gündür.', 'In each step both forces fire at once; a step is about half a day.'))),
      reserveHost,
      conditions.node,
      errorBox)
    : el('div.bat-dialog', {}, emptyText, noteHost);
  dialog = body;
  const report = await modal({
    title: t('Çatışma başlat', 'Start a battle'),
    body,
    wide: true,
    onOpen: (mctx) => {
      mctx.box.classList.add('bat-modal');
      simBtn = mctx.box.querySelector('.modal-foot .btn.primary');
      simWhy = footReason(mctx.box);
      if (anyFight) loadSeaPath().then(() => { if (body.isConnected) st.repaint(); });
      if (anyFight) st.repaint(); else if (simBtn) { simBtn.disabled = true; paintReason(simWhy, t('Önce birlik ekleyin.', 'Add units first.')); }
    },
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Simüle et', 'Simulate'), kind: 'primary',
        onClick: async () => {
          const n = Math.round(Number(rounds.value));
          if (!Number.isFinite(n) || n < MIN_ROUNDS || n > MAX_ROUNDS) {
            errorBox.textContent = t('Adım sayısı {min} ile {n} arasında olmalı.', 'The number of steps must be between {min} and {n}.', { min: MIN_ROUNDS, n: MAX_ROUNDS });
            errorBox.hidden = false;
            return false;
          }
          const withReserve = Object.keys(reserveParams(st, 0)).length > 0;
          const rr = reserveRoundValue(n, reserveRound.value, reserveTouched);
          if (withReserve && (n < RESERVE_ROUND_MIN || !Number.isFinite(rr) || rr < RESERVE_ROUND_MIN || rr > n)) {
            errorBox.textContent = n < RESERVE_ROUND_MIN
              ? t('İhtiyat için çatışma en az 2 adım sürmeli.', 'Reserves need a battle of at least 2 steps.')
              : t('İhtiyatın gireceği adım 2 ile {n} arasında olmalı.', 'The reserve step must be between 2 and {n}.', { n });
            errorBox.hidden = false;
            return false;
          }
          // 6.9: pencere acikken silinen ya da birligi biten ogeler gonderilmez
          st.repaint();
          if (!ready()) {
            errorBox.textContent = t('Seçim bu arada değişti; iki kuvveti yeniden denetleyin.', 'The selection changed in the meantime; check both forces again.');
            errorBox.hidden = false;
            return false;
          }
          errorBox.hidden = true;
          const text = simBtn.textContent;
          simBtn.disabled = true;
          const stopLabel = busyLabel(simBtn);
          try {
            power.stop();
            return await simulate(paramsOf(n, rr));
          } catch (e) {
            errorBox.textContent = e.message || String(e);
            errorBox.hidden = false;
            simBtn.textContent = text;
            simBtn.disabled = !ready();
            power.ask();
            return false;
          } finally {
            stopLabel();
          }
        },
      },
    ],
  });
  clearTimeout(later);
  power.close();
  if (report && typeof report === 'object') openReport(report);
}

// ---------------------------------------------------------------- uzaktan vurus penceresi (SPEC-v5 7)

export function canStrike(item) {
  return canFight(item) && canStrikeWith(item, store.raw.unitTypes, balanceOf());
}

// SPEC-v22: sorti secimi plani degistirir (gemiden kalkan hava araclarinin menzili, karsilayan savas ucaklari); sunucu ayni kodu kosar
function planOf(shooterIds, targetId, approach, sorties = null) {
  // SPEC-v36 4: birliksiz tesis hedefi savasan ikonlarin listesinde yok; plan onu da gorur (sunucu butun ikonlari verir)
  const items = fighterItems();
  const extra = targetId && !items.some((x) => x.id === targetId) ? rawOf(targetId) : null;
  return strikePlan({
    items: extra ? [...items, extra] : items, unitTypes: store.raw.unitTypes, relations: store.raw.relations, shooterIds, targetId, approach,
    balance: balanceOf(), ...(sorties ? { sorties } : {}),
  });
}

// SPEC-v25 6.13: plan secim imzasina gore bir kez (pencerenin bir cizimi boyunca; st.repaint bosaltir)
function planFor(st, targetId = st.target, approach = undefined) {
  if (!st.memo) st.memo = new Map();
  const key = `${[...st.a].join(',')}|${targetId}|${approach || ''}`;
  if (!st.memo.has(key)) st.memo.set(key, planOf([...st.a], targetId, approach, stSorties(st)));
  return st.memo.get(key);
}

// Vuranlarin hedefe gore menzili: yalniz vuran ve hedef verilen kisa plan (savunma taramasi yok). Donen: Map kimlik -> shooter kaydi
function reachOf(items, target, sorties = null) {
  const all = target && !items.some((x) => x.id === target.id) ? [...items, target] : items;
  const plan = strikePlan({
    items: all, unitTypes: store.raw.unitTypes, relations: store.raw.relations, shooterIds: items.map((x) => x.id), targetId: target ? target.id : null,
    approach: undefined, balance: balanceOf(), ...(sorties ? { sorties } : {}),
  });
  return new Map(plan.shooters.map((x) => [x.item.id, x]));
}

// SPEC-v25 6.13: secimden uzaktan vurus. want: istenen kimlikler. Yalniz vurabilen ve menzildeki birlikler ids'e girer (sinir asilirsa
// hedefe en yakinlar once); kalanlar nedeniyle out'ta: [{ id, why: 'unable' | 'weapon' | 'same' | 'range' | 'limit' }]. Hedef yoksa menzil
// sorulmaz. left: sinir yuzunden disarida kalan
export function strikeSplit(want, targetId, sorties = null) {
  return indexed(() => {
    const target = targetId ? rawOf(targetId) : null;
    const out = [];
    const able = [];
    for (const id of want) {
      const it = rawOf(id);
      if (!it || id === targetId) continue;
      if (!canFight(it)) { if (!isCommand(it)) out.push({ id, why: 'unable' }); } else if (target && it.factionId === target.factionId) out.push({ id, why: 'same' });
      else if (!canStrike(it)) out.push({ id, why: 'weapon' });
      else able.push(it);
    }
    const reach = reachOf(able, target, sorties);
    const near = able.filter((it) => {
      const x = reach.get(it.id);
      const fit = x && x.strikeRows.length > 0;
      if (!fit) out.push({ id: it.id, why: x && x.seaOnly ? 'land' : x && x.outOfRange ? 'range' : 'weapon' });
      return fit;
    });
    const fit = fitSide(near, new Set(), target ? [pointOf(target)].filter(Boolean) : [], { types: typeMap, max: STRIKE_SHOOTERS_MAX });
    const taken = new Set(fit.ids);
    for (const it of near) if (!taken.has(it.id)) out.push({ id: it.id, why: 'limit' });
    return { ids: fit.ids, out, left: fit.left };
  });
}

const STRIKE_WHY = {
  unable: () => t('birimi ya da tarafı yok', 'no units or no party'),
  weapon: () => t('uzaktan vurabilen birliği yok', 'no units that can strike from afar'),
  same: () => t('hedefle aynı tarafta', 'on the same side as the target'),
  range: () => t('menzil dışı', 'out of range'),
  land: () => t('denizaltı karadaki birliği vuramaz', 'a submarine cannot strike units on land'), // SPEC-v46 O9
  limit: () => t('sınır dışında', 'over the limit'),
};
const STRIKE_OUT_MAX = 60; // "Katilmayanlar"da cizilen en cok satir

// "Katilmayanlar" (6.13): yalniz secimden acilan pencerede
function strikeOutBlock(st) {
  const { out, left, ids } = st.split || { out: [], left: 0, ids: [] };
  if (!out.length) return null;
  const rows = out.slice(0, STRIKE_OUT_MAX).map((x) => el('li', {}, t('{name}: {why}', '{name}: {why}', { name: itemTitle(rawOf(x.id) || { title: x.id }), why: STRIKE_WHY[x.why]() })));
  return el('section.bat-out', {},
    left ? el('p.muted.small', { role: 'status' }, t('{n} vuran alındı, {k} dışarıda (sınır {max}).', '{n} shooters taken, {k} left out (limit {max}).', { n: ids.length, k: left, max: STRIKE_SHOOTERS_MAX })) : null,
    el('details', { open: out.length <= 6 }, el('summary', {}, t('Katılmayanlar ({n})', 'Not taking part ({n})', { n: out.length })),
      el('ul.bat-forecast', {}, ...rows, out.length > STRIKE_OUT_MAX ? el('li', {}, t('{n} birlik daha', '{n} more', { n: out.length - STRIKE_OUT_MAX })) : null)));
}

// ---------------------------------------------------------------- sorti secimi (SPEC-v22 3)

// Istegin sorti alani: yalniz gemidekinden az secilen turler; secim yoksa alan hic gitmez (istek bugunkuyle ayni)
export function sortiesOf(st) {
  const sorties = sortiesParam(st.wings || [], st.sorties);
  return sorties ? { sorties } : {};
}

const stSorties = (st) => sortiesOf(st).sorties || null;

// "Ucak gemisinden kalkacak hava araclari": her gemi icin tur tur sayi kutusu (0 ile gemideki arasi, varsayilan hepsi). Karsilayan
// gemi (uzaktan vurusun savunmasi) yalniz savas ucagi kaldirir. onChange(): pencere plani yeniden kurar (bolum yerinde kalir)
function sortieBlock(st, wings, onChange = null) {
  if (!wings.length) return null;
  const head = (w) => {
    const item = store.rawItem(w.itemId);
    const name = `${item ? itemTitle(item) : w.itemId} / ${w.shipName}`;
    return w.screen ? t('{name} (karşılama: yalnız savaş uçağı)', '{name} (interception: fighters only)', { name }) : name;
  };
  // Duzeltme U-4: butun turleri 0 secilen (karsilayan olmayan) gemi saldirmaz; pencere bunu secim degisince soyler
  const grounded = el('div.bat-warn.bat-sortie-grounded', { role: 'status' });
  const showGrounded = () => {
    const list = groundedWarnings(wings.filter((w) => !w.screen), st.sorties, (id) => {
      const item = store.rawItem(id);
      return item ? itemTitle(item) : id;
    });
    clear(grounded);
    for (const x of list) grounded.append(el('div', {}, t(x.tr, x.en)));
    grounded.hidden = !list.length;
  };
  showGrounded();
  return el('section.bat-sorties', { 'aria-label': t('Uçak gemisinden kalkacak hava araçları', 'Aircraft taking off from carriers') },
    el('h4.bat-sorties-title', {}, t('Uçak gemisinden kalkacak hava araçları', 'Aircraft taking off from carriers')),
    el('p.muted.small', {}, t('Her tür için kaç hava aracının kalkacağını seçin; varsayılan hepsi. 0 seçilen tür gemide kalır ve çatışmaya girmez.',
      'Choose how many of each type take off; the default is all. A type set to 0 stays aboard and does not take part.')),
    ...wings.map((w) => el('fieldset.bat-sortie', {},
      el('legend', {}, head(w)),
      ...w.entries.map((e) => {
        const key = sortieKey(w.itemId, w.shipTypeId, e.typeId);
        const box = countBox('input.input.sm.bat-sortie-n', {
          min: '0', max: String(e.aboard), dataset: { key: `s:${key}` },
          'aria-label': t('{name}: kalkacak sayı (gemide {n})', '{name}: number taking off ({n} aboard)', { name: e.name, n: fmtNum(e.aboard) }),
        });
        const shown = () => String(pickOf(st.sorties, w.itemId, w.shipTypeId, e));
        box.value = shown();
        const take = () => {
          const n = parseCount(box.value);
          if (n === null) return false;
          st.sorties.set(key, Math.min(e.aboard, Math.max(0, Math.round(n))));
          return true;
        };
        box.addEventListener('input', take);
        box.addEventListener('change', () => {
          take();
          box.value = shown();
          showGrounded();
          if (onChange) onChange();
        });
        return el('label.bat-sortie-row', {},
          el('span.bat-sortie-name', {}, el('span', {}, e.name), el('span.muted.small', {}, categoryLabel(e.category))),
          box,
          el('span.muted.small.bat-sortie-of', { 'aria-hidden': 'true' }, `/ ${fmtNum(e.aboard)}`));
      }))),
    grounded);
}

// SPEC-v21 2: ucak gemisinin hava grubu da ucaktir (yaklasma secimi ona da isler)
function hasAircraft(ids) {
  return [...ids].some((id) => ((store.rawItem(id) || {}).forces || []).some((x) => {
    const fire = x.count > 0 ? unitCategory((unitTypeById(x.typeId) || {}).category)?.fire : null;
    return fire === 'air' || fire === 'carrier';
  }));
}

// Bu hedefe menzili yeten, hedefle dusman factionlarin vurucu ikonlari
export function strikersInRange(targetId) {
  const target = store.rawItem(targetId);
  if (!target) return [];
  // SPEC-v36 4: tarafi olmayan tesis herkesin hedefi olabilir (Kriz Masasinin karari)
  const foe = (it) => (isStructureTarget(target) && !factionById(target.factionId)) || (it.factionId !== target.factionId && relationOf(store.raw.relations, it.factionId, target.factionId) === 'hostile');
  const ids = liveItems().filter((it) => canStrike(it) && it.id !== targetId && foe(it)).map((it) => it.id);
  return planOf(ids, targetId).shooters.filter((x) => x.strikeRows.length).map((x) => x.item.id);
}

function hostileShooters(ids) {
  const list = factionsOf(ids);
  return list.some((x) => list.some((y) => x !== y && relationOf(store.raw.relations, x, y) === 'hostile'));
}

// Simule et neden kapali: pencere tek cumleyle soyler (SPEC-v36 6.6: dugmenin yaninda, footReason)
function strikeBlocker(st) {
  if (!st.a.size) return t('Vuracak birlik seçin.', 'Select the striking units.');
  if (!st.target) return t('Hedef seçin.', 'Select a target.');
  if (hostileShooters(st.a)) return t('Birbirine düşman taraflar aynı vuruşta yer alamaz.', 'Parties hostile to each other cannot strike together.');
  if (st.a.size > STRIKE_SHOOTERS_MAX) return t('Bir vuruşta en fazla {n} birlik olabilir.', 'A strike can have at most {n} units.', { n: STRIKE_SHOOTERS_MAX });
  const tooBig = sideProblem([...st.a].map(rawOf).filter(Boolean), store.raw.unitTypes);
  if (tooBig) return t(tooBig.tr, tooBig.en);
  const shooters = planFor(st).shooters.filter((x) => !x.strikeRows.length);
  // SPEC-v22: hava grubunun hepsi gemide kalan ucak gemisi vuramaz
  const ashore = shooters.filter((x) => x.seaOnly).map((x) => itemTitle(x.item));
  if (ashore.length) return t('Denizaltı karadaki birliği vuramaz: {names}', 'A submarine cannot strike units on land: {names}', { names: ashore.join(', ') });
  const idle = shooters.filter((x) => !x.outOfRange).map((x) => itemTitle(x.item));
  if (idle.length) return t('Kalkacak hava aracı ya da vurabilen birlik yok: {names}', 'No aircraft taking off and no unit that can strike: {names}', { names: idle.join(', ') });
  const out = shooters.map((x) => itemTitle(x.item));
  if (out.length) return t('Menzil dışında: {names}', 'Out of range: {names}', { names: out.join(', ') });
  return null;
}

function factionGroups(items) {
  const groups = new Map();
  for (const it of items) {
    if (!groups.has(it.factionId)) groups.set(it.factionId, []);
    groups.get(it.factionId).push(it);
  }
  return groups;
}

function strikerRow(st, item, reachMap) {
  const entry = reachMap.get(item.id);
  const reach = entry ? entry.reachKm : 0;
  const out = !!st.target && !!entry && entry.outOfRange;
  const box = el('input', {
    type: 'checkbox', disabled: item.id === st.target, dataset: { key: `a:${item.id}` },
    onchange: () => {
      if (box.checked) st.a.add(item.id); else st.a.delete(item.id);
      if (st.want) { if (box.checked) st.want.add(item.id); else st.want.delete(item.id); }
      st.repaint(`a:${item.id}`);
    },
  });
  box.checked = st.a.has(item.id);
  return el('label.check.bat-item', {},
    box,
    el('span.bat-item-text', {},
      el('span.bat-item-name', {}, itemTitle(item)),
      el('span.bat-item-meta', {}, entry && entry.seaOnly ? t('Denizaltı yalnız gemiyi, birliksiz tesisi ve şehri vurur', 'A submarine only strikes ships, facilities without units and cities')
        : t('En uzun menzil {km}', 'Longest range {km}', { km: fmtKm(reach) }))),
    out ? el('span.war-chip', {}, t('Menzil dışı', 'Out of range')) : null);
}

// waiting: vuran secilmedi (gelistirme plani 13). Hangi tarafin "kendi taraf" oldugu henuz bilinmez; satirlar soluk
// cizilir ve listenin ustundeki not vuranla ayni faction'in bu listeden cikacagini soyler. Satir yine secilebilir
// (hedeften baslayan akis, sag tik "Bunu vur").
function targetRow(st, item, plan, waiting = false) {
  // Secili hedefin planda duran kaydi; otekilerde yalniz vuranlarin o hedefe menzili (savunma taramasi yok)
  const reached = st.a.size > 0 && (item.id === st.target ? plan.shooters : [...reachOf([...st.a].map(rawOf).filter(canFight), item, stSorties(st)).values()]).some((x) => x.strikeRows.length);
  const box = el('input', {
    type: 'radio', name: 'strike-target', disabled: st.a.has(item.id), dataset: { key: `b:${item.id}` },
    onchange: () => {
      st.target = item.id;
      st.b = new Set([item.id]);
      st.repaint(`b:${item.id}`);
    },
  });
  box.checked = st.target === item.id;
  const dim = waiting && !box.checked;
  const facility = isStructureTarget(item); // SPEC-v36 4: tesis satiri turu ve bagli oldugu ulkeyi yazar
  return el(`label.check.bat-item${dim ? '.bat-dim' : ''}`, {},
    box,
    el('span.bat-item-text', {}, el('span.bat-item-name', {}, itemTitle(item)),
      facility && !isSettlement(item) ? el('span.bat-item-meta', {}, t('{kind} · {owner}', '{kind} · {owner}', { kind: facilityKindText(item), owner: facilityOwnerText(item) })) : null),
    reached ? el('span.war-chip.on', {}, t('Menzil içinde', 'In range')) : null);
}

function strikeColumns(st) {
  const plan = planFor(st);
  const mine = factionsOf(st.a);
  const striking = liveItems().filter(canStrike);
  const strikers = factionGroups(striking);
  const reachMap = reachOf(striking, st.target ? rawOf(st.target) : null, stSorties(st));
  const targets = factionGroups(liveItems().filter((it) => canFight(it) && !mine.includes(it.factionId)));
  // SPEC-v36 4: birliksiz tesisler ayri "Tesisler" grubunda; vuranla ayni taraftaki tesis hedef olamaz
  const structures = (store.raw.items || []).filter((it) => isStructureTarget(it) && canBeStruck(it) && !(it.factionId && mine.includes(it.factionId)));
  const facilities = structures.filter(isFacility);
  const towns = structures.filter(isSettlement); // SPEC-v44 1.3
  const rank = (f) => { const r = relationTo(f.id, mine); return r ? RELATION_RANK[r] : -1; };
  const groupHead = (f) => el('div.bat-group-head', {}, dot(f.color), el('span.bat-group-name', {}, factionName(f)));
  const posture = el('select.input.sm', {
    'aria-label': t('Hedefin duruşu', 'Posture of the target'),
    onchange: () => { st.posture = posture.value; },
  }, ...POSTURES.map((p) => el('option', { value: p.key }, label(p))));
  posture.value = st.posture;
  const target = st.target ? store.rawItem(st.target) : null;
  const waiting = !st.a.size;
  const waitNote = waiting
    // "soldan" denmez: telefonda iki liste alt alta durur
    ? el('p.bat-wait', { role: 'note' }, t('Önce Vuranlar listesinden vuracak birliği seçin. Seçince bu liste daralır: vuranla aynı taraftaki ikonlar hedef olamaz ve listeden çıkar.',
      'First pick the striking unit in the Striking units list. This list then narrows: icons of the striker\'s own party cannot be targets and leave the list.'))
    : null;
  const townGroup = towns.length ? el('div.bat-group.bat-facilities', {},
    el('div.bat-group-head', {}, el('span.bat-group-name', {}, t('Yerleşimler', 'Settlements'))),
    el('p.muted.small', {}, t('Birliği olmayan şehir vurulunca yalnız sivil kayıp ve çevredeki tesislerin hasarı hesaplanır.',
      'When a city without units is struck, only civilian casualties and damage to nearby facilities are worked out.')),
    ...towns.map((it) => targetRow(st, it, plan, waiting))) : null;
  return [
    el('section.bat-col', {},
      el('div.bat-col-head', {},
        el('div.bat-col-title', {},
          el('span.bat-col-kicker', {}, t('Vuranlar', 'Striking units')),
          el('span.bat-col-name', {}, mine.length ? mine.map((id) => factionName(factionById(id))).join(', ') : t('Öğe seçin', 'Select items')))),
      el('div.bat-list', {}, ...factionList().filter((f) => strikers.has(f.id)).map((f) => el('div.bat-group', {},
        groupHead(f), ...strikers.get(f.id).map((it) => strikerRow(st, it, reachMap)))))),
    el('section.bat-col', {},
      el('div.bat-col-head', {},
        el('div.bat-col-title', {},
          el('span.bat-col-kicker', {}, t('Hedef', 'Target')),
          el('span.bat-col-name', {}, target ? itemTitle(target) : t('Hedef seçin', 'Select a target'))),
        el('div.bat-posture', {}, el('span.muted', {}, t('Duruş', 'Posture')), posture)),
      el(`div.bat-list${waiting ? '.waiting' : ''}`, {}, waitNote, st.town ? townGroup : null, ...factionList().filter((f) => targets.has(f.id)).sort((x, y) => rank(y) - rank(x)).map((f) => el('div.bat-group', {},
        groupHead(f), ...targets.get(f.id).map((it) => targetRow(st, it, plan, waiting)))),
      facilities.length ? el('div.bat-group.bat-facilities', {},
        el('div.bat-group-head', {}, el('span.bat-group-name', {}, t('Tesisler', 'Facilities'))),
        el('p.muted.small', {}, t('Tesis savaşmaz; vurulunca hasar alır, ülkeye etkisi ve geliri azalır ya da kalkar.',
          'A facility does not fight; when struck it is damaged and its effect on the country and its income drop or stop.')),
        ...facilities.map((it) => targetRow(st, it, plan, waiting))) : null,
      st.town ? null : townGroup)),
  ];
}

// Ucus yolunda ates acacak hava savunmasi ve hedefe bakan gozcular: Kriz Masasi simule etmeden gorur
function strikeForecast(st) {
  if (!st.target || !st.a.size) return null;
  const plan = planFor(st, st.target, st.approach);
  const names = (list) => list.map((x) => itemTitle(x.item)).join(', ');
  const lines = [];
  // Plan motorun cephane kuralini uygular: cephanesiz ikonun onleme ucagi kalkmaz, SAM'i ve gemisi gorur ama ates etmez
  const dryShooters = plan.shooters.filter((x) => x.dry);
  const fighters = plan.defenders.filter((x) => x.fighters);
  const dry = plan.defenders.filter((x) => !x.fighters && x.dry);
  const guns = plan.defenders.filter((x) => !x.fighters && !x.dry && !x.counterOnly);
  // SPEC-v21: kamikaze muhimmati hedefe kadar uçar; kisa menzilli hava savunmasi da onler, her biri bir kez saldirir
  if (plan.shooters.some((x) => x.strikeRows.some((r) => (unitCategory((unitTypeById(r.typeId) || {}).category) || {}).fire === 'kamikaze'))) {
    lines.push(t("Kamikaze saldırısı: İHA'lar hedefe kadar uçar, uçaksavar ve MANPADS de önler; her biri bir kez saldırır ve harcanır.",
      'Kamikaze attack: the drones fly all the way to the target, anti-aircraft guns and MANPADS can stop them too; each attacks once and is spent.'));
  }
  // SPEC-v21 2: ucak gemisinin hava grubu ucak gibi ucar; dusen ucak gemiyi batirmaz
  if (plan.shooters.some((x) => x.strikeRows.some((r) => (unitCategory((unitTypeById(r.typeId) || {}).category) || {}).fire === 'carrier'))) {
    lines.push(t('Uçak gemisi hava saldırısı: hava grubu uçak gibi uçar, uçuş yolundaki hava savunması onu önler; düşen uçak gemiyi batırmaz.',
      'Carrier air strike: the air wing flies like aircraft and air defense along the route can stop it; aircraft lost do not sink the carrier.'));
  }
  // SPEC-v40 3: roket ve fuzeyi hedefi ya da yolu koruyan hava savunmasi onler (denge 0 iken onlemez)
  if (balanceOf().missileDefense > 0 && plan.shooters.some((x) => x.strikeRows.some((r) => MISSILE_CATEGORIES.has((unitTypeById(r.typeId) || {}).category)))) {
    lines.push(t('Roket ve füze: hedefi ya da yolu koruyan SAM, uçaksavar ve gemi bir kısmını önler; top mermisi önlenmez.',
      'Rockets and missiles: SAMs, anti-aircraft guns and ships covering the target or the route intercept some of them; artillery shells are not intercepted.'));
  }
  if (counterText(plan)) lines.push(counterText(plan));
  if (dryShooters.length) {
    lines.push(t('Cephanesi bitmiş, ateş edemez: {names}. Önce ikmal edin.', 'Out of ammunition, cannot fire: {names}. Resupply first.', { names: names(dryShooters) }));
  }
  if (guns.length) lines.push(t('Uçuş yolunda hava savunması: {names}', 'Air defense along the route: {names}', { names: names(guns) }));
  // SPEC-v49 S-11: hedefin kendi hava savunmasi; secilen yaklasimda ulasamayanlar planda yoktur
  if (plan.guard) {
    const by = new Map();
    for (const r of plan.guard) { const k = (unitTypeById(r.typeId) || {}).category; by.set(k, (by.get(k) || 0) + r.count); }
    lines.push(t('Hedefin kendi hava savunması: {list}', 'The target\'s own air defense: {list}', { list: [...by].map(([k, n]) => `${categoryLabel(k)} ${fmtNum(n)}`).join(', ') }));
  }
  if (dry.length) {
    lines.push(t('Uçuş yolunda cephanesiz hava savunması (görür, ateş edemez): {names}', 'Air defense along the route without ammunition (can see, cannot fire): {names}', { names: names(dry) }));
  }
  if (fighters.length) lines.push(t('Karşılamaya çıkacak uçaklar: {names}', 'Aircraft that will scramble: {names}', { names: names(fighters) }));
  if (plan.observers.length) lines.push(t('Hedefe bakan dost birlikler: {names}', 'Friendly units observing the target: {names}', { names: names(plan.observers) }));
  return lines.length ? el('ul.bat-forecast', {}, ...lines.map((x) => el('li', {}, x))) : null;
}

async function strike(params) {
  const res = await op('battle:strike', params, { timeoutMs: BATTLE_WAIT_MS });
  if (!res || !res.battle) throw new Error(t('Rapor alınamadı', 'The report could not be retrieved'));
  return res.battle;
}

// SPEC-v25 6.13: shooterIds (secimden vurus) verilince menzildeki baska vuranlar eklenmez; vuramayan ve menzil disi olanlar
// "Katilmayanlar"da nedeniyle durur, istege girmez
export async function openStrikeDialog({ shooterId = null, targetId = null, shooterIds = null } = {}) {
  if (!fullAdmin()) return;
  const st = {
    a: new Set(), b: new Set(), target: null, posture: 'defend', approach: 'standoff', force: false, repaint: () => {},
    sorties: new Map(), wings: [], // SPEC-v22 3: vuran ve karsilayan ucak gemilerinden kalkacak hava araclari
    want: Array.isArray(shooterIds) ? new Set(shooterIds) : null, split: null, memo: null,
  };
  loadOwnerNames(() => st.repaint()); // SPEC-v36 4: tesis satirlarindaki ulke adlari; ilk acilista "TUR" kodu kalmasin
  if (canStrike(store.rawItem(shooterId))) st.a.add(shooterId);
  if (targetId && canBeStruck(store.rawItem(targetId))) {
    st.target = targetId;
    st.b.add(targetId);
    st.town = isSettlement(store.rawItem(targetId)); // sehirden acildiysa yerlesimler listenin basinda
  }
  if (st.target && !st.want) {
    // Birden cok faction menzilde olabilir: ilk faction'in ikonlari secili gelir, dusman factionlar karismaz
    const near = strikersInRange(targetId);
    const first = near.length ? store.rawItem(near[0]).factionId : null;
    for (const id of near) if (store.rawItem(id).factionId === first) st.a.add(id);
  }
  const any = liveItems().some(canStrike);
  const cols = el('div.bat-cols');
  const warnHost = el('div');
  const forecastHost = el('div');
  const outHost = el('div');
  const sortieHost = el('div');
  const errorBox = el('div.form-error', { role: 'alert', hidden: true });
  const salvos = el('input.input.sm.bat-rounds', { type: 'number', min: '1', max: String(STRIKE_SALVOS_MAX), step: '1', 'aria-label': t('Salvo sayısı', 'Number of salvos') });
  salvos.value = String(STRIKE_SALVOS_DEFAULT);
  const approach = el('select.input.sm', {
    'aria-label': t('Uçak saldırısı', 'Aircraft attack'),
    onchange: () => { st.approach = approach.value; st.repaint(); },
  },
  el('option', { value: 'standoff' }, t('Uzaktan', 'Stand-off')),
  el('option', { value: 'close' }, t('Yakından', 'Close')),
  el('option', { value: 'sead' }, t('Radar avı', 'Radar hunt')));
  const conditions = conditionsPicker(); // SPEC-v46 SA-18
  const approachHelp = el('span.muted.small');
  const approachRow = el('div.bat-options', { hidden: true }, el('span.muted', {}, t('Uçak saldırısı', 'Aircraft attack')), approach, approachHelp);
  let simBtn = null;
  let simWhy = null;
  const ready = () => !strikeBlocker(st) && (st.force || !relationIssues(st.a, st.b).length);
  // keepSorties: sorti kutusu degisti; bolum yeniden cizilmez (Tab ile odak sonraki kutuya gecer), plan ve onizleme tazelenir
  st.repaint = (focusKey = null, keepSorties = false) => indexed(() => {
    st.memo = new Map();
    // 6.13: istenenlerden yalniz vurabilen ve menzildekiler; hedef ya da sorti degisince yeniden ayrilir
    if (st.want) {
      st.split = strikeSplit(st.want, st.target, stSorties(st));
      st.a.clear();
      for (const id of st.split.ids) st.a.add(id);
    }
    // Hedef kendi yani olamaz: secili vuranla ayni faction'a gecen hedef birakilir
    const chosen = st.target ? store.rawItem(st.target) : null;
    if (chosen && factionsOf(st.a).includes(chosen.factionId)) {
      st.target = null;
      st.b = new Set();
    }
    const scrolls = [...cols.querySelectorAll('.bat-list')].map((n) => n.scrollTop);
    clear(cols);
    cols.append(...strikeColumns(st));
    [...cols.querySelectorAll('.bat-list')].forEach((n, i) => { n.scrollTop = scrolls[i] || 0; });
    clear(outHost);
    const outs = strikeOutBlock(st);
    if (outs) outHost.append(outs);
    clear(warnHost);
    const warn = warnBlock(st);
    if (warn) warnHost.append(warn);
    // SPEC-v22 3: vuranlarin ucak gemileri ve ucusu karsilayabilecek gemiler (secimsiz plana gore: savas ucaklari 0 secilen
    // karsilayan listede kalir, secim geri alinabilir). Karsilayan gemi yalniz savas ucagi kaldirir
    const screens = st.target && st.a.size ? planOf([...st.a], st.target, st.approach).defenders.filter((x) => x.fighters).map((x) => x.item) : [];
    st.wings = [
      ...carrierWings([...st.a].map((id) => store.rawItem(id)).filter(Boolean), store.raw.unitTypes),
      ...carrierWings(screens, store.raw.unitTypes, { fightersOnly: true }).map((w) => ({ ...w, screen: true })),
    ];
    if (!keepSorties) {
      clear(sortieHost);
      const sorties = sortieBlock(st, st.wings, () => st.repaint(null, true));
      if (sorties) sortieHost.append(sorties);
    }
    clear(forecastHost);
    const forecast = strikeForecast(st);
    if (forecast) forecastHost.append(forecast);
    approachRow.hidden = !hasAircraft(st.a);
    approachHelp.textContent = st.approach === 'close'
      ? t('Hedefin üstüne gelir: tam isabet, MANPADS ve uçaksavar da ateş eder.', 'Flies over the target: full accuracy, MANPADS and anti-aircraft guns also fire.')
      : st.approach === 'sead'
        ? t('{km} km kala atar, ateş önce radara sonra SAM\'a gider: radar düşerse hava savunması yalnız kendi keşfiyle görür. Radar ve SAM olmayan hedefe etkisi yarıya iner.',
          'Fires {km} km out, going for radars first and then SAMs: lose the radar and the air defense sees only with its own detection. Against targets with no radar or SAM it is half as effective.', { km: fmtNum(balanceOf().seadKm) })
        : t('{km} km kala füze ve güdümlü bomba bırakır: etkisi uçağın isabet puanına bağlıdır, MANPADS ve uçaksavar ulaşamaz, uzun menzilli SAM ulaşır.',
        'Releases missiles and guided bombs {km} km out: the effect depends on the accuracy score, MANPADS and anti-aircraft guns cannot reach, long-range SAMs can.', { km: fmtNum(balanceOf().standoffKm) });
    if (simBtn) simBtn.disabled = !ready();
    paintReason(simWhy, ready() ? '' : (strikeBlocker(st) || t('Taraflar düşman değil: yukarıdan "Düşman yap" deyin ya da kutuyu işaretleyin.', 'The parties are not hostile: press "Make them hostile" above or tick the box.')));
    if (focusKey) {
      const node = cols.querySelector(`[data-key="${CSS.escape(focusKey)}"]`);
      if (node) node.focus({ preventScroll: true });
    }
  });
  const body = any
    ? el('div.bat-dialog', {}, cols, outHost, sortieHost, forecastHost, warnHost, approachRow,
      el('div.bat-options', {}, el('span.muted', {}, t('Salvo sayısı', 'Salvos')), salvos,
        el('span.muted.small', {}, balanceOf().realWar
          ? t('Menzili yeten topçu, roketatar ve gemi yerden ve denizden vuranlara cevap verir; uçaklar menzilindeki hava savunmasından ateş yer.', 'Artillery, rockets and ships in range answer units that fire from land or sea; aircraft take fire from air defense within range.')
          : t('Hedefteki kara birlikleri karşılık veremez; uçaklar menzilindeki hava savunmasından ateş yer.',
            'Ground units at the target cannot answer; aircraft take fire from air defense within range.'))),
      conditions.node,
      errorBox)
    : el('div.bat-dialog', {}, el('p.bat-empty', {}, t('Uzaktan vurmak için bir ikona taraf seçin ve obüs, roketatar, savaş ya da füze gemisi, savaş uçağı, bombardıman uçağı, kamikaze İHA veya uçak gemisi ekleyin.',
      'To strike from afar, pick a party for an icon and add a howitzer, rocket artillery, a warship or missile ship, a fighter, a bomber, kamikaze drones or an aircraft carrier.')));
  const report = await modal({
    title: t('Uzaktan vur', 'Ranged strike'),
    body,
    wide: true,
    onOpen: (mctx) => {
      mctx.box.classList.add('bat-modal');
      simBtn = mctx.box.querySelector('.modal-foot .btn.primary');
      simWhy = footReason(mctx.box);
      if (any) st.repaint(); else if (simBtn) { simBtn.disabled = true; paintReason(simWhy, t('Önce birlik ekleyin.', 'Add units first.')); }
    },
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Simüle et', 'Simulate'), kind: 'primary',
        onClick: async () => {
          const n = Math.round(Number(salvos.value));
          if (!Number.isFinite(n) || n < 1 || n > STRIKE_SALVOS_MAX) {
            errorBox.textContent = t('Salvo sayısı 1 ile {n} arasında olmalı.', 'The number of salvos must be between 1 and {n}.', { n: STRIKE_SALVOS_MAX });
            errorBox.hidden = false;
            return false;
          }
          if (st.want) {
            st.repaint();
            if (!ready()) return false;
          }
          errorBox.hidden = true;
          const text = simBtn.textContent;
          simBtn.disabled = true;
          const stopLabel = busyLabel(simBtn);
          try {
            return await strike({
              shooters: [...st.a], target: st.target, posture: st.posture, salvos: n, approach: st.approach,
              ...(st.force ? { force: true } : {}),
              ...sortiesOf(st),
              ...conditions.params(),
            });
          } catch (e) {
            errorBox.textContent = e.message || String(e);
            errorBox.hidden = false;
            simBtn.textContent = text;
            simBtn.disabled = !ready();
            return false;
          } finally {
            stopLabel();
          }
        },
      },
    ],
  });
  if (report && typeof report === 'object') openReport(report);
}

// ---------------------------------------------------------------- rapor penceresi

// SPEC-v21: harcanan kamikaze muhimmati (line.spent) tabloda kayip sutununda gorunur ama ozetin kaybina ve oranina girmez
function totals(side) {
  let before = 0;
  let after = 0;
  let spent = 0;
  for (const u of side.units || []) {
    if (u.role) continue; // ucus yolundaki savunma ve onleme ayri tabloda, hedefin toplamina girmez
    for (const l of u.lines || []) {
      if (isStructureLine(l)) continue; // SPEC-v36 4: tesis yapisi "Tesis hasarı" bolumunde
      before += Number(l.before) || 0;
      after += Number(l.after) || 0;
      spent += Math.max(0, Math.round(Number(l.spent) || 0));
    }
  }
  const lost = Math.max(0, before - after);
  return { before, after, lost, spent: Math.min(spent, lost) };
}

const percent = (n, digits = 0) => t('%{n}', '{n}%', { n: fmtNum(n, digits) });

// Iki oran iki ayri sey soyler: tablodaki kayip birlik sayisidir; motorun lossPct'i (ozet metnindeki oran, kirilma esigi)
// birligin canina gore tartilir, 100 piyade ile 100 tank ayni sayilmaz
function lossText(side, sum, striking = false) {
  const spent = sum.spent || 0;
  const lost = sum.lost - spent;
  const base = sum.before - spent;
  let counted = t('{posture} · kayıp {lost} ({pct})', '{posture} · lost {lost} ({pct})', {
    posture: striking ? t('Vuran', 'Striking') : postureLabel(side.posture), lost: fmtNum(lost), pct: percent(base > 0 ? (lost / base) * 100 : 0, 1),
  });
  if (spent) counted += ` · ${t('{n} kamikaze İHA harcandı', '{n} kamikaze drones spent', { n: fmtNum(spent) })}`;
  if (!Number.isFinite(side.lossPct)) return counted;
  return `${counted} · ${t('ağırlıklı kayıp {pct}', 'weighted loss {pct}', { pct: percent(side.lossPct) })}`;
}

// Eski raporlarin Turkce notlarinda ondalik nokta kalmis olabilir: "1.8 km". Uc haneli kume ("1.000 km") ondalik degildir
const trDecimals = (text) => text.replace(/(\d)\.(\d{1,2})(?= km)/g, '$1,$2');

const reportText = (x) => t(trDecimals(x.tr || x.en || ''), x.en || x.tr || '');

// Ikonun cephane degisimi (SPEC-v6 1, unit.ammoAfter). Onceki deger rapordaysa ondan; uygulanmamis raporda ikonun bugunku
// cephanesinden (alan yoksa 100); uygulanmissa ikon zaten yeni degerdedir, yalniz yeni deger yazilir. Harcama bu catismanin
// atesini azaltmaz (SPEC-v6 2), sonraki catismada gecerlidir: ipucu bunu soyler
function ammoHint() {
  if (balanceOf().realWar) {
    return t('Bu çatışmada harcanan cephane. Uzun çatışmada cephane azaldıkça ateş de azalır; yeni değer sonuç uygulanınca ikona yazılır.',
      'Ammunition spent in this battle. In a long battle fire weakens as ammunition runs down; the new value is written to the icon when the result is applied.');
  }
  return t('Bu çatışmada harcanan cephane. Ateş çatışma başındaki cephaneyle hesaplandı; yeni değer sonuç uygulanınca ikona yazılır ve sonraki çatışmayı etkiler.',
    'Ammunition spent in this battle. Fire was worked out from the ammunition at the start; the new value is written to the icon when the result is applied and affects the next battle.');
}

function ammoText(report, u) {
  const num = (v) => (v === undefined || v === null || v === '' ? NaN : Number(v));
  const after = num(u.ammoAfter);
  if (!Number.isFinite(after)) return '';
  let before = [num(u.ammoBefore), num(u.ammo)].find(Number.isFinite);
  if (before === undefined && !report.applied) {
    const live = store.rawItem(u.itemId);
    if (live) before = Number.isFinite(num(live.ammo)) ? num(live.ammo) : 100;
  }
  if (before !== undefined && Math.round(before) !== Math.round(after)) {
    return t('Cephane {a} → {b}', 'Ammo {a} → {b}', { a: percent(before), b: percent(after) });
  }
  return t('Cephane {b}', 'Ammo {b}', { b: percent(after) });
}

function unitHead(report, u) {
  const ammo = ammoText(report, u);
  return el('tr.rep-unit', {}, el('td', { colSpan: 4 },
    el('span.rep-unit-title', {}, pick(u, 'title') || t('Adsız öğe', 'Untitled item')),
    ammo ? el('span.rep-unit-meta', { title: ammoHint() }, ammo) : null,
    u.veteranGain ? el('span.rep-unit-meta', { title: t('Ateş edip sağ çıktı: çatışma sayısı bir artar', 'Fired and survived: the battle count goes up by one') }, t('+1 çatışma', '+1 battle')) : null,
    shakenMeta(u),
    reserveText(u) ? el('span.rep-unit-meta', {}, reserveText(u)) : null));
}

// SPEC-v8 2. asama: ihtiyatin girdigi tur (joinedRound; 0 girmedi). Alan yoksa ihtiyat degildir
export function reserveText(u) {
  if (!u || !Number.isInteger(u.joinedRound)) return '';
  return u.joinedRound > 0
    ? t('İhtiyat: {n}. adımda girdi', 'Reserve: joined at step {n}', { n: u.joinedRound })
    : t('İhtiyat: girmedi', 'Reserve: not committed');
}

// SPEC-v8 2. asama: kayip turleri. Piyadede "36 olu · 54 yarali · 30 esir", arac, ucak ve gemide ele gecen. Sifir parca yazilmaz
const peopleText = (x) => {
  const n = (k) => Math.max(0, Math.round(Number(x && x[k]) || 0));
  return [n('killed') ? t('{n} ölü', '{n} killed', { n: fmtNum(n('killed')) }) : '', n('wounded') ? t('{n} yaralı', '{n} wounded', { n: fmtNum(n('wounded')) }) : '',
    n('captured') ? t('{n} esir', '{n} captured', { n: fmtNum(n('captured')) }) : ''].filter(Boolean).join(' · ');
};
export function casualtyText(l) {
  const cat = unitCategory(l && l.category);
  if (cat && cat.targetClass === 'infantry') return peopleText(l);
  const n = Math.max(0, Math.round(Number(l && l.captured) || 0));
  return n ? t('{n} ele geçirildi', '{n} captured', { n: fmtNum(n) }) : '';
}
// SPEC-v46 Y1: yitirilen aracin, ucagin, geminin icindekiler
export function crewText(l) {
  const x = peopleText(l && l.crew);
  return x ? t('mürettebat: {x}', 'crew: {x}', { x }) : '';
}

// SPEC-v8 2: kirilan yanin cekilen birimi sonuc uygulaninca sarsilmis olur; sarsilmis birim yani kirilmadan catistiysa toparlanir
export function shakenMeta(u) {
  if (u && u.withdrew === true) {
    return el('span.rep-unit-meta', { title: t('Sonuç uygulanınca ikon sarsılmış olur: sonraki çatışmada ateşi %10 azalır. Kriz Masası inspector\'dan kaldırabilir.',
      'When the result is applied the icon becomes shaken: its fire drops by 10% in the next battle. Crisis Staff can clear it in the inspector.') }, t('Çekildi, sarsılır', 'Withdrew, shaken'));
  }
  if (u && u.recovered === true) {
    return el('span.rep-unit-meta', { title: t('Yanı kırılmadan çatıştı: sonuç uygulanınca sarsılmışlık kalkar.', 'Fought without its side breaking: the shaken status is cleared when the result is applied.') }, t('Toparlandı', 'Recovered'));
  }
  return null;
}

// Kayip hucresi: onarilabilir kisim (line.damaged) kaybin icindedir, altina yazilir
function lostCell(l) {
  const lost = Number(l.lost) || 0;
  const damaged = Math.min(lost, Math.max(0, Math.round(Number(l.damaged) || 0)));
  const kinds = casualtyText(l);
  const spent = Math.min(lost, Math.max(0, Math.round(Number(l.spent) || 0))); // SPEC-v21: harcanan kamikaze muhimmati
  return el(`td.num${lost ? '.rep-lost' : ''}`, {}, fmtNum(lost),
    spent ? el('span.rep-repairable.rep-spent', {}, t('{n} harcandı', '{n} spent', { n: fmtNum(spent) })) : null,
    damaged ? el('span.rep-repairable', {}, t('{n} onarılabilir', '{n} repairable', { n: fmtNum(damaged) })) : null,
    kinds ? el('span.rep-repairable.rep-kinds', {}, kinds) : null,
    crewText(l) ? el('span.rep-repairable.rep-kinds.rep-crew', {}, crewText(l)) : null);
}

// SPEC-v36 4: tesis yapisi satiri birlik degildir: tabloda yok, "Tesis hasarı" bolumunde. Yalniz yapisi olan ikon tabloya girmez
const unitLines = (u) => (u.lines || []).filter((l) => !isStructureLine(l));
const townOnly = (side) => (side.units || []).length > 0 && side.units.every((u) => (u.lines || []).length > 0 && u.lines.every((l) => l.place === true)); // SPEC-v44 1.3
const structureOnly = (u) => (u.lines || []).some(isStructureLine) && !unitLines(u).length;
const unitRows = (report, units) => units.filter((u) => !structureOnly(u)).flatMap((u) => [
  unitHead(report, u),
  ...unitLines(u).map((l) => el('tr', {},
    el('td', {}, el('span.rep-line-name', {}, pick(l, 'name')), categoryLabel(l.category) === pick(l, 'name') ? null : el('span.rep-line-cat', {}, categoryLabel(l.category))),
    el('td.num', {}, fmtNum(l.before)),
    el('td.num', {}, fmtNum(l.after)),
    lostCell(l))),
]);

const repHead = () => el('thead', {}, el('tr', {},
  el('th', {}, t('Birlik', 'Unit')), el('th.num', {}, t('Önce', 'Before')),
  el('th.num', {}, t('Sonra', 'After')), el('th.num', {}, t('Kayıp', 'Lost'))));

function repFoot(side) {
  const sum = totals(side);
  return el('tfoot', {}, el('tr', {},
    el('td', {}, t('Toplam', 'Total')), el('td.num', {}, fmtNum(sum.before)),
    el('td.num', {}, fmtNum(sum.after)), el('td.num', {}, fmtNum(sum.lost))));
}

// SPEC-v25 6.14: raporun cephe alani olan yanin ikon gruplari: komutanlik komutanlik, sonda komutanligi olmayanlar.
// [{ name, units, before, lost, open }]; open: kayipli grup. Cephe yoksa null
export function frontGroups(report, side) {
  const front = report && report.front && report.front[side.key === 'B' ? 'b' : 'a'];
  if (!front || !Array.isArray(front.groups)) return null;
  const rest = new Map((side.units || []).filter((u) => !u.role).map((u) => [u.itemId, u]));
  const out = [];
  const push = (name, units) => {
    if (!units.length) return;
    const sum = totals({ units });
    out.push({ name, units, before: sum.before, lost: sum.lost, open: sum.lost > 0 });
  };
  for (const g of front.groups) {
    const units = (Array.isArray(g.itemIds) ? g.itemIds : []).map((id) => rest.get(id)).filter(Boolean);
    for (const u of units) rest.delete(u.itemId);
    push(pick(g, 'name') || t('Adsız komutanlık', 'Unnamed command'), units);
  }
  push(t('Komutanlığa bağlı olmayanlar', 'Not attached to a command'), [...rest.values()]);
  return out;
}

// SPEC-v25 6.14: cephe raporunun basligi "{A} ile {B}: {n} x {m} birlik"; front yoksa ''
export function frontTitle(report) {
  const front = report && report.front;
  if (!front || (!front.a && !front.b)) return '';
  const sides = (report && report.sides) || [];
  const n = (x) => ((x && x.units) || []).filter((u) => !u.role).length;
  const name = (key, side) => pick(front[key], 'name') || sideName(side);
  return t('{A} ile {B}: {n} x {m} birlik', '{A} against {B}: {n} x {m} units', { A: name('a', sides[0]), B: name('b', sides[1]), n: n(sides[0]), m: n(sides[1]) });
}

function groupTable(report, g) {
  const table = el('table.rep-table', {});
  const fill = () => { if (!table.firstChild) table.append(repHead(), el('tbody', {}, ...unitRows(report, g.units))); };
  const node = el('details.rep-group', { open: g.open, ontoggle: () => { if (node.open) fill(); } },
    el('summary', {}, el('span.rep-group-name', {}, g.name),
      el('span.rep-unit-meta', {}, t('{n} birlik · önce {b} · kayıp {l}', g.units.length === 1 ? '{n} unit · before {b} · lost {l}' : '{n} units · before {b} · lost {l}', { n: fmtNum(g.units.length), b: fmtNum(g.before), l: fmtNum(g.lost) }))),
    table);
  if (g.open) fill(); // kapali grubun satirlari acilinca kurulur
  return node;
}

function sideTable(report, side) {
  const support = (side.units || []).filter((u) => u.role);
  // SPEC-v36 4: hedef birliksiz tesisse tablo yerine tek satir
  const own = (side.units || []).filter((u) => !u.role);
  if (own.length && own.every(structureOnly) && !support.length) {
    // SPEC-v44 1.3: yerlesimin kendisi hasar almaz
    if (townOnly(side)) return el('p.muted.small.rep-fac-note', {}, t('Hedef birliği olmayan bir yerleşim: yalnız sivil kayıp ve çevredeki tesisler hesaplanır.', 'The target is a settlement without units: only civilian casualties and nearby facilities are worked out.'));
    return el('p.muted.small.rep-fac-note', {}, t('Hedef bir tesis: hasarı aşağıdaki "Tesis hasarı" bölümünde.', 'The target is a facility: its damage is in the "Facility damage" section below.'));
  }
  const groups = frontGroups(report, side);
  const main = groups
    ? el('div.rep-front', {}, ...groups.map((g) => groupTable(report, g)), el('table.rep-table.rep-front-total', {}, repHead(), repFoot(side)))
    : el('table.rep-table', {}, repHead(), el('tbody', {}, ...unitRows(report, (side.units || []).filter((x) => !x.role))), repFoot(side));
  if (!support.length) return main;
  // Ucus yolundaki hava savunmasi ve onleme ucaklari ayri tabloda: hedefin toplamina girmez, kaybi yine gorunur
  return el('div', {}, main,
    el('table.rep-table.rep-support', {},
      el('caption', {}, (report.notes || []).some((n) => n && typeof n.tr === 'string' && n.tr.startsWith('Karşı ateş: '))
        ? t('Uçuş yolunda, karşılamada ve karşı ateşte', 'Along the route, intercepting and counter-fire') : t('Uçuş yolunda ve karşılamaya çıkanlar', 'Along the route and intercepting')),
      repHead(),
      el('tbody', {}, ...unitRows(report, support))));
}

// SPEC-v8 2. asama: kirilan yanin esirlerini alan faction (side.captor). Silinmis faction icin cip yok
export function captorText(side) {
  const f = side && typeof side.captor === 'string' ? factionById(side.captor) : null;
  return f ? t('Esirleri alan: {name}', 'Prisoners taken by: {name}', { name: factionName(f) }) : '';
}

function sideBlock(report, side) {
  const sum = totals(side);
  const won = report.summary && report.summary.winner === side.key;
  const names = sideFactions(side); // tarafi olmayan hedef (tesis, yerlesim) kendi adiyla
  return el('section.rep-side', {},
    el('div.rep-side-head', {},
      el('div.rep-side-names', {}, ...names.map((f) => el('span.rep-faction', {}, dot(f.color), f.name)), !names.length && side.label ? el('span.rep-faction', {}, pick(side, 'label')) : null),
      won ? el('span.war-chip.on', {}, t('Kazanan', 'Winner')) : null,
      side.broken || side.wiped ? el('span.war-chip', {}, side.wiped ? t('Yok edildi', 'Destroyed') : t('Çekildi', 'Withdrew')) : null,
      breakText(side) ? el('span.war-chip', { title: t('Bu yanın kırılma eşiği (denge ayarı: moral ve dayanıklılık etkisi).', 'This side\'s break point (balance setting: morale and cohesion effect).') }, breakText(side)) : null,
      captorText(side) ? el('span.war-chip', { title: t('Sonuç uygulanınca bu yanın esirleri, burada adı yazan tarafın esir defterine yazılır (Savaş sekmesi, Taraflar ve ilişkileri).',
        'When the result is applied, this side\'s prisoners are written to the prisoner list of the party named here (War tab, Parties and relations).') }, captorText(side)) : null),
    townOnly(side) ? null : el('div.rep-side-meta', {}, lossText(side, sum, report.mode === 'strike' && side.key === 'A')),
    sideTable(report, side));
}

// Rapordaki ikon adi: once rapordaki baslik (silinmis ikon da okunur), yoksa haritadaki
function unitTitleOf(report, itemId) {
  for (const side of report.sides || []) {
    const u = (side.units || []).find((x) => x.itemId === itemId);
    if (u && u.title) return pick(u, 'title');
  }
  const live = store.rawItem(itemId);
  return live ? itemTitle(live) : '';
}

// Sivil satirini kimin atesi dogurdu (v6 duzeltme): motor satira vuran yanin anahtarini yazar (civilians[].by, shared/civil.js).
// Alan yoksa (eski rapor) hedefin karsi yani okunur, uzaktan vurusta vuran hep A yanidir. Bulunamazsa bos: satir yalniz
// hedefle yazilir.
export function civilianShooter(report, row) {
  const sides = Array.isArray(report && report.sides) ? report.sides.filter(Boolean) : [];
  if (!row || typeof row !== 'object') return '';
  const marked = typeof row.by === 'string' && row.by ? sides.find((s) => s.key === row.by) : null;
  if (marked) return sideName(marked);
  if (!sides.length || !row.itemId) return '';
  const i = sides.findIndex((s) => (s.units || []).some((u) => u && u.itemId === row.itemId));
  if (i < 0) return '';
  if (report.mode === 'strike') return i === 0 ? '' : sideName(sides[0]);
  const other = sides.length === 2 ? sides[1 - i] : null;
  return other ? sideName(other) : '';
}

// Tahmini sivil kayip yokken notr cumle: "yerlesim yakininda vurus olmadi" demek yanlis olabilir (yerlesim menzildeydi,
// tahmin yuvarlamada sifira indi; v6-arayuz bulgu 4)
export function civiliansNoneText() {
  return t('Tahmini sivil kayıp yok.', 'No estimated civilian casualties.');
}

// Sivil kayiplar (SPEC-v6 1, report.civilians): sunucu yazar, sayi tahminidir
function civiliansBlock(report) {
  if (!Array.isArray(report.civilians)) return null;
  const list = report.civilians.filter((c) => c && Number(c.casualties) > 0);
  const total = list.reduce((sum, c) => sum + Math.round(Number(c.casualties) || 0), 0);
  return el('section.rep-civ', {},
    el('h4', {}, t('Sivil kayıplar', 'Civilian casualties')),
    list.length
      ? el('ul', {}, ...list.map((c) => {
        const place = t(c.place || c.placeEn || '', c.placeEn || c.place || '') || t('Adsız yerleşim', 'Unnamed settlement');
        const target = unitTitleOf(report, c.itemId);
        const shooter = civilianShooter(report, c);
        return el('li', {},
          el('span.rep-civ-place', {}, place),
          el('span.rep-civ-num', {}, t('~{n} sivil', Math.round(Number(c.casualties)) === 1 ? '~{n} civilian' : '~{n} civilians', { n: fmtNum(c.casualties) })),
          shooter ? el('span.rep-civ-by', {}, t('ateş: {name}', 'fire from: {name}', { name: shooter })) : null,
          target ? el('span.rep-civ-target', {}, t('hedef: {name}', 'target: {name}', { name: target })) : null);
      }))
      : el('p.muted.small', {}, civiliansNoneText()),
    list.length > 1 ? el('p.rep-civ-total', {}, t('Toplam tahmini sivil kayıp: ~{n}', 'Estimated civilian casualties in total: ~{n}', { n: fmtNum(total) })) : null,
    list.length ? el('p.rep-foot', {}, t('Sayılar tahminidir: atışın gücü, yerleşimin nüfusu ve uzaklığı ile isabete göre hesaplanır.',
      'The figures are estimates, based on the firepower, the population and distance of the settlement, and accuracy.')) : null);
}

// SPEC-v36 4: tesis hasari (report.facilities). Satir: ad, tur, eklenen hasar puani (dogrudan vurus ya da yan hasar), uygulaninca
// durum. Uygulanmamis raporda durum haritadaki ikonla tahmin edilir (sunucu ayni kurali uygular: shared/facility-damage.js).
// Duzeltme 1B-3: sunucu (server/ops-war.js applyFacilityDamage) konumu rapordan farkli tesisi atlar; pencere de "uygulanmaz" der.
// Konumu tasimayan satirda (eski bicim) karsilastirma yapilmaz
const facilityMoved = (live, row) => {
  const c = live && live.geometry && live.geometry.coordinates;
  return Number.isFinite(row.lat) && Number.isFinite(row.lng) && Array.isArray(c) && (c[0] !== row.lng || c[1] !== row.lat);
};
export function facilityRowText(report, row) {
  const live = store.rawItem(row.itemId);
  const name = live ? itemTitle(live) : unitTitleOf(report, row.itemId) || t('Silinmiş tesis', 'Deleted facility');
  const kind = live ? facilityKindText(live) : t('Tesis', 'Facility');
  const how = row.direct ? t('doğrudan vuruş', 'direct hit') : t('yan hasar', 'collateral damage');
  const damage = t('+{n} hasar puanı ({how})', row.damage === 1 ? '+1 damage point ({how})' : '+{n} damage points ({how})', { n: fmtNum(row.damage), how });
  let outcome;
  if (report.applied) outcome = live ? statusWord(live.status) : t('silindi', 'deleted');
  else if (!live) outcome = t('uygulanmaz: tesis silinmiş', 'not applied: the facility was deleted');
  else if (!isFacility(live)) outcome = t('uygulanmaz: ikon artık tesis değil', 'not applied: the icon is no longer a facility');
  else if (facilityMoved(live, row)) outcome = t('uygulanmaz: tesis taşındı', 'not applied: the facility was moved');
  else {
    const next = facilityOutcome(live, row.damage);
    if (next) outcome = t('uygulanınca: {s}', 'when applied: {s}', { s: statusWord(next) });
    else if (live.status === 'planned' || live.status === 'unverified') outcome = t('uygulanmaz: planlanan ya da doğrulanmamış ikon', 'not applied: planned or unverified icon');
    else outcome = t('durumu değişmez ({s})', 'status unchanged ({s})', { s: statusWord(live.status) });
  }
  return { name, kind, damage, outcome };
}
function statusWord(status) {
  if (status === 'destroyed') return t('Yok edildi', 'Destroyed');
  if (status === 'damaged') return t('Hasarlı', 'Damaged');
  if (status === 'planned') return t('Planlanan', 'Planned');
  if (status === 'unverified') return t('Doğrulanmamış', 'Unverified');
  return t('Çalışıyor', 'Working');
}
function facilitiesBlock(report) {
  const list = (Array.isArray(report.facilities) ? report.facilities : []).filter((x) => x && Number(x.damage) >= 1);
  if (!list.length) return null;
  return el('section.rep-civ.rep-fac', { dataset: { field: 'battle.facilities' } },
    el('h4', {}, t('Tesis hasarı', 'Facility damage')),
    el('ul', {}, ...list.map((row) => {
      const x = facilityRowText(report, row);
      return el('li', {},
        el('span.rep-civ-place', {}, x.name),
        el('span.rep-civ-by', {}, x.kind),
        el('span.rep-civ-num', {}, x.damage),
        el('span.rep-civ-target', {}, x.outcome));
    })),
    el('p.rep-foot', {}, t('30 puan ve üstü tesisi hasarlı, 100 puan ya da hasarlı tesiste 60 puan yok eder. Hasarlı tesisin geliri ve ülkeye etkisi yarıya iner, yok edilende kalkar.',
      'At 30 points or more a facility is damaged; 100 points, or 60 on an already damaged facility, destroys it. A damaged facility gives half its income and effect on the country; a destroyed one gives none.')));
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* izin yok: eski yola dus */ }
  const area = el('textarea', { readOnly: true, style: { position: 'fixed', top: '0', left: '0', opacity: '0' } });
  area.value = text;
  document.body.append(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  area.remove();
  return ok;
}

// Haber bulteni (SPEC-v6 1, report.news): Kriz Masasi komiteye okumak ya da yapistirmak icin kopyalar. apply: rapor uygulanmadiysa sonucu
// haritaya yazan islev; bultene gonderince pencere kapanir, bildirim bunu dugme olarak tasir (SPEC-v44 1.7, D-10). Ekranda masanin dili
// durur; bulten kutusuna oteki taslaklar gibi iki dil gider (v49 Z-7), taraf adlari ikisinde de oldugu gibi (SPEC-v15 2.2)
function newsBlock(report, apply) {
  const news = report.news;
  if (!news || typeof news !== 'object') return null;
  // SPEC-v44 2.3: yeri herkese acik olmayan catismada yer adi metne girmez; Kriz Masasi isterse kendisi ekler (masanin gordugu rapor)
  const near = news.near && typeof news.near === 'object' ? t(news.near.tr || '', news.near.en || '') : '';
  let placed = false;
  const said = (lang) => {
    const s = String(news[lang] || '').trim();
    if (!s || !placed) return s;
    const p = news.near[lang] || near;
    return `${s} ${lang === 'tr' ? `Yer: ${p} yakınları.` : `Location: near ${p}.`}`;
  };
  const shown = () => t(said('tr') || said('en'), said('en') || said('tr'));
  if (!shown()) return null;
  const body = el('p.rep-news-text', {}, shown());
  const label = () => (placed ? t('Yeri çıkar', 'Remove the place') : t('Yeri ekle: {p}', 'Add the place: {p}', { p: near }));
  const add = !near ? null : news.near.said ? el('p.cr-note.warn', { dataset: { part: 'news.said' } }, t('Savunan birliğin yeri herkese açık değil; metin sivil kaybın olduğu yeri yazıyor. Göndermeden önce bakın.', 'The place of the defending unit is not public; the text names where the civilian losses were. Check it before you post.')) : el('button.btn.sm', {
    type: 'button', 'aria-pressed': 'false', dataset: { field: 'news.place' }, title: t('Birliklerin yeri herkese açık değil; metne siz eklemezseniz yer adı yazılmaz.', 'The location of the units is not public; the place name is left out unless you add it.'),
    onclick: () => {
      placed = !placed;
      body.textContent = shown();
      add.setAttribute('aria-pressed', String(placed));
      add.textContent = label();
    },
  }, label());
  return el('section.rep-news', {},
    el('div.rep-news-head', {},
      el('h4', {}, t('Haber bülteni', 'News bulletin')),
      el('button.btn.sm', {
        type: 'button',
        onclick: async () => {
          if (await copyText(shown())) toast(t('Bülten kopyalandı', 'Bulletin copied'), 'ok');
          else toast(t('Kopyalanamadı; metni seçip kopyalayın.', 'Could not copy; select the text and copy it.'), 'error');
        },
      }, t('Kopyala', 'Copy')),
      // SPEC-v9 2.2: metin Gelismeler sekmesindeki yazma kutusuna gider; gorunurluk secilip "Yayinla" ile yayinlanir
      // (tek tikla yayinlanmaz). Rapor penceresi kapanir ki yazma kutusu gorunsun.
      store.isAdmin() ? el('button.btn.sm', {
        type: 'button',
        title: t('Metni bülten kutusuna koy; yayınlamadan önce görünürlüğü seçersiniz', 'Put the text in the bulletin box; you choose who can see it before publishing'),
        onclick: (ev) => {
          const box = ev.currentTarget && ev.currentTarget.closest ? ev.currentTarget.closest('.modal') : null;
          const close = box ? box.querySelector('.modal-head .icon-btn') : null;
          if (close) close.click();
          const [tr, en] = [said('tr'), said('en')];
          store.emit('bulletin:compose', joinBilingual(tr, en));
          // Yeni rapor iki dile sigacak bicimde yazilir (shared/civil.js newsText); bu yalniz eski kaydin uzun haberinde olur
          if (joinBilingual(tr, en).length < tr.length + en.length) toast(t('Haber iki dilde kutuya sığmadı, sonu kesildi; göndermeden önce tamamlayın.', 'The news did not fit the box in two languages and its end was cut; complete it before you post.'), 'warn', 12000);
          if (apply && !report.applied) {
            toast(t('Bu çatışmanın sonuçları henüz haritaya uygulanmadı.', 'The results of this battle are not applied to the map yet.'), 'warn', 15000,
              { slot: 'battle-apply', action: { label: t('Sonuçları uygula', 'Apply results'), onClick: apply } });
          }
        },
      }, t('Bültene gönder', 'Post to bulletin')) : null),
    body, add);
}

// Raporun iki zamani etiketli: gercek saat ile oyun tarihi ikisi de GG/AA bicimindedir, etiketsiz yan yana karisir
// (v6-arayuz bulgu 6). Ornek: "Simulasyon 08/11 02:17 (orta nokta) Oyun tarihi 15/01/2027"
export function reportStamp(report) {
  const parts = [];
  if (report && report.createdAt) parts.push(t('Simülasyon {time}', 'Simulated {time}', { time: fmtTime(report.createdAt) }));
  const game = fmtGameDate(report && report.gameDate);
  if (game) parts.push(t('Oyun tarihi {date}', 'Game date {date}', { date: game }));
  return parts.join(' · ');
}

// SPEC-v11: raporun "Ilerleme" bolumunun satirlari (cizim icin saf veri; test edilir). Rapor advance tasimiyorsa null.
// moves: [{ name, km, target, gap, detour?, follow? }], stayed: [{ name, reason }] (reason hazir metin).
// SPEC-v12: detour denizin cevresinden dolasan yuruyus (moves[].via), follow cepheyi izleyen destek ikonu (target izledigi
// dost ikon); ikisi de yalniz varsa yazilir
export function advanceRows(report) {
  if (!report || report.advance !== true) return null;
  const name = (id) => unitTitleOf(report, id) || t('Adsız öğe', 'Untitled item');
  // SPEC-v13 M-1: arasi son konumlara gore (hedef sonradan yer degistirdiyse eski raporun gapKm'si yanlisti)
  const moves = (Array.isArray(report.moves) ? report.moves : []).map((m) => {
    const gap = reportGapKm(report, m);
    return {
      name: name(m.itemId), km: fmtKm(m.km), target: m.targetId ? name(m.targetId) : '', gap: Number.isFinite(gap) ? fmtKm(gap) : '',
      ...(Array.isArray(m.via) && m.via.length ? { detour: true } : {}), ...(m.follow === true ? { follow: true } : {}),
      ...(m.landing === true ? { landing: true } : {}), // SPEC-v44 1.4
    };
  });
  const why = (x) => {
    if (x.reason === 'fort') return t('tahkimatlı, yerinde kaldı', 'fortified, held its position');
    if (x.reason === 'ship') return t('gemi satırı taşıyor, gemili ikon ilerlemez', 'carries ship lines, an icon with ships does not advance');
    if (x.reason === 'no_anchor') return t('karşı kuvvette yaklaşılacak kara ikonu yok', 'the opposing force has no ground icon to move up to');
    if (x.reason === 'edge') return t('varış noktası haritanın dışına düşüyor', 'its destination falls off the map');
    if (x.reason === 'far') return t('temas için {km} ilerlemeliydi; sınır {n} km', 'needed to move {km} to make contact; the limit is {n} km', { km: fmtKm(x.km), n: ADVANCE_MAX_KM });
    // SPEC-v13 M-1: karsi ikon ona ilerledi; yuruseydi o ikon menzil disinda kalirdi
    if (x.reason === 'engaged') return t('{name} ona ilerledi; yürüseydi o ikon menzil dışında kalırdı', '{name} advanced on it; moving away would have left that icon out of range',{ name: x.targetId ? name(x.targetId) : t('karşı ikon', 'the opposing icon') });
    if (x.reason === 'water') {
      const sea = Number.isFinite(x.waterKm) && x.waterKm > 0
        ? t('arada deniz var (yolda {km} su)', 'sea in the way ({km} of water on the route)', { km: fmtKm(x.waterKm) })
        : t('arada deniz var', 'sea in the way');
      // SPEC-v12 3.2: dolasma yolu arandi ama bulunamadi
      return x.noRoute === true ? t('{sea}, kara üzerinden dolaşan yol da bulunamadı', '{sea}, and no way around over land was found', { sea }) : sea;
    }
    return t('yolda deniz olup olmadığı denetlenemedi', 'the route could not be checked for sea');
  };
  const stayed = (Array.isArray(report.stayed) ? report.stayed : []).map((x) => ({ name: name(x.itemId), reason: why(x) }));
  return { moves, stayed };
}

// Yuruyus satirinin eylem metni (test edilir): duz ilerleme, denizin cevresinden dolasma, cepheyi izleme
export function advanceVerb(m) {
  if (m.landing) return t('denizden çıktı, {km}', 'came ashore from the sea, {km}', { km: m.km });
  if (m.follow) {
    return m.detour
      ? t('cepheyi izledi, denizin çevresinden {km} dolaşarak ilerledi', 'followed the front, going {km} around the sea', { km: m.km })
      : t('cepheyi izledi, {km} ilerledi', 'followed the front, advanced {km}', { km: m.km });
  }
  return m.detour
    ? t('denizin çevresinden {km} dolaşarak ilerledi', 'went {km} around the sea', { km: m.km })
    : t('{km} ilerledi', 'advanced {km}', { km: m.km });
}

// again(extra): raporu ek secimle yeniden kosar (SPEC-v44 1.4: denizde kalan birlik icin cikarma)
function advanceBlock(report, again = null) {
  const rows = advanceRows(report);
  if (!rows) return null;
  const wet = again && !report.applied && report.landing !== true && (report.stayed || []).some((x) => x.reason === 'water');
  return el('section.rep-civ.rep-advance', {},
    el('h4', {}, t('İlerleme', 'Advance')),
    rows.moves.length || rows.stayed.length ? el('ul', {},
      ...rows.moves.map((m) => el(`li.rep-advance-move${m.follow ? '.rep-advance-follow' : ''}`, {},
        el('span.rep-civ-place', {}, m.name),
        el('span', {}, advanceVerb(m)),
        m.target ? el('span.rep-civ-target', {}, m.follow
          ? t('izlediği {name} ile arası {km}', '{km} behind {name}, the icon it follows', { name: m.target, km: m.gap })
          : t('{name} ile arası {km}', '{km} from {name}', { name: m.target, km: m.gap })) : null)),
      ...rows.stayed.map((x) => el('li.rep-advance-stayed', {},
        el('span.rep-civ-place', {}, x.name),
        el('span.rep-civ-by', {}, t('ilerlemedi: {why}', 'did not advance: {why}', { why: x.reason }))))) : null,
    !rows.moves.length && !rows.stayed.length ? el('p.muted.small', {}, t('Hiçbir ikon ilerlemedi.', 'No icon advanced.')) : null,
    wet ? el('button.btn.sm', { type: 'button', dataset: { field: 'rep.landing' }, onclick: () => again({ landing: true }) }, t('Denizden çıkarma ile yeniden simüle et', 'Simulate again with a landing')) : null,
    rows.moves.length ? el('p.rep-foot', {}, report.applied
      ? t('İkonlar haritada yeni yerlerinde.', 'The icons are at their new positions on the map.')
      : t('Sonuçlar haritaya uygulanınca ikonlar yeni yerlerine taşınır. "Haritada izle" yürüyüşü ve atışları gösterir.',
        'When the results are applied to the map the icons move to their new positions. "Watch on the map" shows the march and the fire.')) : null);
}

// SPEC-v21: kamikaze satirlari (report.kamikaze): gonderilen, hava savunmasinca dusurulen, karistirilan, isabet eden, verdirilen
// kayip (yaklasik). Rapor yalniz Kriz Masasinda acilir; delegeye gitmez
export function kamikazeRows(report) {
  const list = report && Array.isArray(report.kamikaze) ? report.kamikaze : [];
  const n = (v) => Math.max(0, Math.round(Number(v) || 0));
  return list.filter((x) => x && typeof x === 'object').map((x) => ({
    name: `${unitTitleOf(report, x.itemId)} / ${pick(x, 'name')}`,
    sent: n(x.sent), downed: n(x.downed), jammed: n(x.jammed), hit: n(x.hit), inflicted: n(x.inflicted),
  }));
}

// SPEC-v21 2: ucak gemisi hava grubu satirlari (report.carrier): ucak, dusen, verdirilen kayip (yaklasik). Rapor yalniz Kriz
// Masasinda acilir; delegeye gitmez. SPEC-v22: hava grubu tanimli geminin satiri (embarked) tur tur tabloda (wingBlock)
export function carrierRows(report) {
  const list = report && Array.isArray(report.carrier) ? report.carrier : [];
  const n = (v) => Math.max(0, Math.round(Number(v) || 0));
  return list.filter((x) => x && typeof x === 'object' && !Array.isArray(x.embarked)).map((x) => ({
    name: `${unitTitleOf(report, x.itemId)} / ${pick(x, 'name')}`, aircraft: n(x.aircraft), lost: n(x.lost), inflicted: n(x.inflicted),
  }));
}

function carrierBlock(report) {
  const rows = carrierRows(report);
  if (!rows.length) return null;
  const head = [t('Uçak gemisi', 'Aircraft carrier'), t('Hava grubu (uçak)', 'Air wing (aircraft)'), t('Düşen uçak', 'Aircraft lost'),
    t('Verdirilen kayıp (yaklaşık)', 'Losses caused (approx.)')];
  return el('section.rep-carrier', {},
    el('h4', {}, t('Uçak gemisi hava saldırısı', 'Carrier air strike')),
    el('table.rep-table.rep-cards', {},
      el('thead', {}, el('tr', {}, ...head.map((h, i) => el(i ? 'th.num' : 'th', {}, h)))),
      el('tbody', {}, ...rows.map((r) => el('tr', {},
        el('td.rep-card-name', {}, r.name),
        ...[r.aircraft, r.lost, r.inflicted].map((v, i) => el('td.num', { 'data-label': head[i + 1] }, fmtNum(v))))))),
    el('p.muted.small', {}, t('Hava grubu uçak gibi saldırır: hava savunması ve karşılama onu önler. Düşen uçak geminin bu çatışmadaki gücünü azaltır; gemi harcanmaz, tablodaki gemi sayısı ve kayıp oranı hava grubunun kaybını saymaz.',
      'The air wing attacks like aircraft: air defense and interceptors can stop it. Aircraft lost weaken the carrier during this battle; the ship is not spent, and the ship count and loss rate in the table do not include air wing losses.')));
}

// SPEC-v22 2.6: hava grubu tanimli ucak gemisi tur tur: gemideki, kalkan, dusurulen, batan gemiyle giden, verdirilen kayip
// (yaklasik). Karsilayan geminin satiri "(karşılama)" der; kayiplari da rapor uygulaninca gemiden duser
function wingBlock(report) {
  const rows = deckRows(report, (id) => unitTitleOf(report, id));
  if (!rows.length) return null;
  const head = [t('Hava aracı', 'Aircraft'), t('Gemide', 'Aboard'), t('Uçan', 'Took off'), t('Düşürülen', 'Shot down'),
    t('Gemiyle giden', 'Lost with the ship'), t('Verdirilen kayıp (yaklaşık)', 'Losses caused (approx.)')];
  return el('section.rep-wing', {},
    el('h4', {}, t('Uçak gemisi hava grubu', 'Carrier air wing')),
    el('table.rep-table.rep-cards', {},
      el('thead', {}, el('tr', {}, ...head.map((h, i) => el(i ? 'th.num' : 'th', {}, h)))),
      el('tbody', {}, ...rows.map((r) => el('tr', {},
        el('td.rep-card-name', {}, r.screen ? t('{name} (karşılama)', '{name} (interception)', { name: r.name }) : r.name),
        ...[r.aboard, r.launched, r.lost, r.withShip, r.inflicted].map((v, i) => el('td.num', { 'data-label': head[i + 1] }, fmtNum(v))))))),
    el('p.muted.small', {}, t('Her hava aracı kendi türüyle saldırır. Kalkmayanlar gemide kalır ve çatışmaya girmez. Düşürülenler ve batan gemiyle gidenler rapor uygulanınca gemideki hava grubundan düşer; tablodaki gemi sayısı ve kayıp oranı hava araçlarını saymaz.',
      'Each aircraft attacks with its own type. Those that did not take off stay aboard and take no part. Aircraft shot down or lost with a sunk ship are removed from the air wing of the carrier when the report is applied; the ship count and loss rate in the table do not include aircraft.')));
}

// SPEC-v40 3: hava savunmasinin ates actigi roket ve fuze satirlari (report.missiles): atilan, onlenen, isabet eden. Eski raporda ve
// savunmasiz hedefte alan yok. Rapor yalniz Kriz Masasinda acilir; delegeye gitmez
export function missileRows(report) {
  const list = report && Array.isArray(report.missiles) ? report.missiles : [];
  const n = (v) => Math.max(0, Math.round(Number(v) || 0));
  return list.filter((x) => x && typeof x === 'object').map((x) => ({
    name: `${unitTitleOf(report, x.itemId)} / ${pick(x, 'name')}`, fired: n(x.fired), downed: n(x.downed), hit: n(x.hit),
  }));
}

function missileBlock(report) {
  const rows = missileRows(report);
  if (!rows.length) return null;
  const head = [t('Roket ve füze', 'Rockets and missiles'), t('Atılan', 'Fired'), t('Önlenen', 'Intercepted'), t('İsabet eden', 'Hit')];
  return el('section.rep-missiles', {},
    el('h4', {}, t('Roket ve füze önleme', 'Rocket and missile interception')),
    el('table.rep-table.rep-cards', {},
      el('thead', {}, el('tr', {}, ...head.map((h, i) => el(i ? 'th.num' : 'th', {}, h)))),
      el('tbody', {}, ...rows.map((r) => el('tr', {},
        el('td.rep-card-name', {}, r.name),
        ...[r.fired, r.downed, r.hit].map((v, i) => el('td.num', { 'data-label': head[i + 1] }, fmtNum(v))))))),
    el('p.muted.small', {}, t('Her adımda ya da salvoda bir roketatar bir, bir füze gemisi dört atış sayılır. Hedefi ya da yolu koruyan SAM, uçaksavar ve gemi atışların bir kısmını önler; atış çoğaldıkça savunma doyar.',
      'In each step or salvo a rocket launcher counts as one shot and a missile ship as four. SAMs, anti-aircraft guns and ships covering the target or the route intercept some of them; the more that are fired, the more the defense is saturated.')));
}

function kamikazeBlock(report) {
  const rows = kamikazeRows(report);
  if (!rows.length) return null;
  const head = [t('Kamikaze İHA', 'Kamikaze drone'), t('Gönderilen', 'Sent'), t('Düşürülen', 'Shot down'), t('Karıştırılan', 'Jammed'),
    t('İsabet eden', 'Hit'), t('Verdirilen kayıp (yaklaşık)', 'Losses caused (approx.)')];
  return el('section.rep-kamikaze', {},
    el('h4', {}, t('Kamikaze saldırısı', 'Kamikaze attack')),
    el('table.rep-table.rep-cards', {},
      el('thead', {}, el('tr', {}, ...head.map((h, i) => el(i ? 'th.num' : 'th', {}, h)))),
      el('tbody', {}, ...rows.map((r) => el('tr', {},
        el('td.rep-card-name', {}, r.name),
        ...[r.sent, r.downed, r.jammed, r.hit, r.inflicted].map((v, i) => el('td.num', { 'data-label': head[i + 1] }, fmtNum(v))))))),
    el('p.muted.small', {}, t('Her kamikaze İHA bir kez saldırır ve harcanır: düşürülen ve karıştırılan da sayıdan düşer. Hava savunması (en çok uçaksavar, sonra MANPADS ve gemi yakın savunması, daha az SAM) ve elektronik harp ulaşan sayıyı azaltır; karşı tedbir puanı karıştırmaya direnir.',
      'Each kamikaze drone attacks once and is spent: those shot down or jammed are lost too. Air defense (anti-aircraft guns most, then MANPADS and ships\' close-in defense, SAMs less) and electronic warfare cut how many get through; the countermeasures score resists jamming.')));
}

// Sunucunun uyari notlari (warn: true; ilerlemeyen ikon, arada deniz, karadaki gemi): "Etkenler" listesinde kaybolmasin
// diye raporun basinda ayri kutuda (analiz S-6, S-9)
function warningsBlock(report) {
  const list = (report.notes || []).filter((n) => n && n.warn === true).map(reportText).filter(Boolean);
  if (!list.length) return null;
  return el('div.bat-warn.rep-warn', { role: 'note' }, el('ul', {}, ...list.map((x) => el('li', {}, x))));
}

function reportBody(report, apply = null, again = null) {
  const notes = (report.notes || []).filter((n) => !(n && n.warn === true)).map(reportText).filter(Boolean);
  const log = report.roundsLog || [];
  const stamp = reportStamp(report);
  const box = el('div.rep', {},
    el('div.rep-summary', {},
      el('div.rep-summary-title', {}, frontTitle(report) || reportTitle(report)),
      el('p', {}, reportSummary(report)),
      el('div.rep-summary-meta', {},
        stamp ? el('span.rep-stamp', {}, stamp) : null,
        report.conditions ? el('span.rep-cond', {}, conditionsLabel(report)) : null,
        report.mode === 'strike' ? el('span.war-chip.rep-kind', {}, strikeKindText(report)) : null,
        outcomeText(report) ? el('span.war-chip.rep-outcome', { title: t('Sonuç kategorisi', 'Outcome category') }, outcomeText(report)) : null,
        report.applied ? el('span.war-chip.on', {}, t('Haritaya uygulandı', 'Applied to the map')) : null,
        daysBlock(report)),
      reasonsBlock(report)),
    warningsBlock(report),
    advanceBlock(report, again),
    upkeepBlock(report),
    newsBlock(report, apply),
    el('div.rep-sides', {}, ...(report.sides || []).map((s) => sideBlock(report, s))),
    replaceBlock(report, sideName),
    missileBlock(report),
    kamikazeBlock(report),
    carrierBlock(report),
    wingBlock(report),
    civiliansBlock(report),
    facilitiesBlock(report),
    (report.sides || []).some((s) => Number.isFinite(s.lossPct))
      ? el('p.rep-foot', {}, t('Tablo birlik sayısını gösterir. Ağırlıklı kayıp ve özetteki oranlar birliğin canına göre tartılır: dayanıklı birliğin kaybı daha çok sayılır.',
        'The table shows unit counts. Weighted loss and the rates in the summary are weighted by unit health: losing a sturdy unit counts for more.'))
      : null);
  if (notes.length) {
    box.append(el('section.rep-notes', {},
      el('h4', {}, t('Etkenler', 'Factors')),
      el('ul', {}, ...notes.map((n) => el('li', {}, n)))));
  }
  if (log.length) {
    box.append(el('details.rep-log', {},
      el('summary', {}, report.mode === 'strike'
        ? t('Salvo günlüğü ({n} salvo)', log.length === 1 ? 'Salvo log (1 salvo)' : 'Salvo log ({n} salvos)', { n: log.length })
        : t('Adım günlüğü ({n} adım)', log.length === 1 ? 'Step log (1 step)' : 'Step log ({n} steps)', { n: log.length })),
      ...log.map((r) => el('div.rep-round', {},
        el('h5', {}, report.mode === 'strike' ? t('Salvo {n}', 'Salvo {n}', { n: r.round }) : t('Adım {n}', 'Step {n}', { n: r.round })),
        r.events && r.events.length
          ? el('ul', {}, ...r.events.map((e) => el('li', {}, reportText(e))))
          : el('p.muted.small', {}, t('Bu adımda kayıp yok.', 'No losses in this step.'))))));
  } else {
    // kriz turu raporu gunluksuz saklar: rapor silinip tur geri yuklenirse gunluk donmez
    box.append(el('p.rep-foot', {}, t('Bu raporun adım günlüğü yok: kayıt noktaları günlüğü saklamaz.', 'This report has no step log: save points do not store it.')));
  }
  // SPEC-v10 karar 8: zorunlu beyan raporun altinda tek satir (Savas > Denge ayarlari basinda da durur, panels/war.js)
  box.append(el('p.rep-foot.rep-balance-note', {}, t('Ölü, yaralı ve esir oranları ile ihtiyat ve karargâh etkileri oyun dengesidir, gerçek istatistik değildir.',
    'The killed, wounded and captured shares and the reserve and headquarters effects are game balance, not real statistics.')));
  return box;
}

// SPEC-v44 1.1: uygulanmis raporda yan basina toplu bakim (haritaya yazilan ikonlar)
function upkeepBlock(report) {
  if (report.applied !== true) return null;
  const basis = new Set((report.basis || []).map((x) => x.itemId));
  return el('section.rep-upkeep', {}, ...(report.sides || []).map((side) => {
    const ids = (side.units || []).map((u) => u.itemId).filter((id) => basis.has(id));
    return upkeepBar(() => ids, { title: sideName(side) }).el;
  }));
}

// Rapordaki istegi yeniden kosar. Catisma bir kez kararlastirildi; iliski sonradan degistiyse sunucu bunu rapora not duser
// SPEC-v22 3: sorti secimi korunur, canli hava grubuna sigdirilir (uygulamadan sonra sayilar dusmus olabilir)
function rerun(report, extra = {}) {
  const plan = report.strike;
  if (report.mode !== 'strike' || !plan) return simulate({ ...paramsOf(report), ...extra });
  const force = relationIssues(plan.shooters, [plan.target]).length > 0;
  const { sorties: picked, ...rest } = plan;
  const sorties = clampSorties(picked, liveItems(), store.raw.unitTypes);
  return strike({ ...rest, ...(force ? { force: true } : {}), ...(sorties ? { sorties } : {}), ...ownConditionsOf(report) });
}

export function paramsOf(report) {
  const side = (key, i) => (report.sides || []).find((s) => s.key === key) || (report.sides || [])[i] || { units: [] };
  const a = side('A', 0);
  const b = side('B', 1);
  const sideA = (a.units || []).map((u) => u.itemId);
  const sideB = (b.units || []).map((u) => u.itemId);
  const params = { sideA, sideB, postureA: a.posture, postureB: b.posture, rounds: report.rounds };
  // SPEC-v8 2. asama: ihtiyat secimi korunur (joinedRound tasiyan birimler ve raporun reserveRound'u)
  const res = (side) => (side.units || []).filter((u) => Number.isInteger(u.joinedRound)).map((u) => u.itemId);
  const reserveA = res(a);
  const reserveB = res(b);
  if (reserveA.length || reserveB.length) {
    if (reserveA.length) params.reserveA = reserveA;
    if (reserveB.length) params.reserveB = reserveB;
    if (Number.isInteger(report.reserveRound)) params.reserveRound = report.reserveRound;
  }
  if (relationIssues(sideA, sideB).length) params.force = true;
  // SPEC-v11: "Yeniden simule et" ilerleme secimini korur (alani tasimayan eski rapor bugunku gibi kosar)
  if (report.advance === true) params.advance = true;
  if (report.landing === true) params.landing = true; // SPEC-v44 1.4
  // SPEC-v25 6.14: cephe alani ayni yanlarla korunur; komutanlik silindiyse ya da yanda birligi kalmadiysa dusurulur
  if (report.front) {
    const index = commandIndex(store.raw.items || []);
    const fronts = {};
    for (const [key, list] of [['a', sideA], ['b', sideB]]) {
      const id = report.front[key] && report.front[key].commandId;
      if (id && isCommand(index.byId.get(id)) && list.some((x) => x === id || ancestorsOf(index, x).some((up) => up.id === id))) fronts[key] = id;
    }
    if (Object.keys(fronts).length) params.fronts = fronts;
  }
  // SPEC-v22 3: sorti secimi (alani tasimayan rapor bugunku gibi kosar: hepsi kalkar)
  const sorties = clampSorties(report.sorties, liveItems(), store.raw.unitTypes);
  if (sorties) params.sorties = sorties;
  return { ...params, ...ownConditionsOf(report) };
}

// Yalniz bu ekranda oynar, kimseye gitmez: Kriz Masasi sonucu uygulamadan izler
async function watchHere(report) {
  if (isFxPlaying()) {
    toast(t('Bir çatışma oynatılıyor, bitmesini bekleyin', 'A battle is playing, wait for it to finish'), 'warn');
    return;
  }
  const fx = fxTimeline(report, store.raw.items);
  await playFx(fxView(fx, () => true, { keepIds: true }), { focus: true, skippable: true, local: true });
}

// SPEC-v46 O17: sonuc yazildi, animasyon herkeste oynuyor; bitince rapora donulur. Masa bu arada baska bir pencere actiysa ustune acilmaz
async function afterPlay(id, durationMs) {
  const timeout = new Promise((resolve) => { setTimeout(resolve, durationMs + 2500); }); // yayin bu sekmeye gelmediyse
  await Promise.race([takeFxPlay() || timeout, timeout]);
  await new Promise((resolve) => { setTimeout(resolve, 1200); }); // son patlamanin dumani gorunsun
  if (!document.querySelector('.modal-backdrop')) openReport(id);
}

// keep: kutularin hali { impact, retreat } (haritadan rapora donunce korunur)
export async function openReport(reportOrId, keep = {}) {
  if (!fullAdmin()) return;
  let report = typeof reportOrId === 'string'
    ? (store.raw.battles || []).find((b) => b.id === reportOrId)
    : reportOrId;
  if (!report || report.total) return; // SPEC-v44 1.6: yalniz toplami kalan catisma acilmaz
  const host = el('div');
  let shut = null;
  const retreat = retreatControl({ titleOf: unitTitleOf, onShow: (x) => shut({ retreats: x }), onChange: () => impact.refresh(), on: keep.retreat }); // SPEC-v44 1.2
  const impact = impactControl({ on: keep.impact, extra: (x) => retreat.params(x) }); // SPEC-v41 2.2: "Ülkelere etkisi" ve kutusu
  const params = () => ({ ...impact.params(), ...retreat.params(report) });
  const held = () => ({ impact: impact.params().impact !== false, retreat: retreat.params({ retreat: true }).retreat });
  const errorBox = el('div.form-error', { role: 'alert', hidden: true });
  let applyBtn = null;
  let againBtn = null;
  const applyLabel = t('Sonuçları haritaya uygula', 'Apply results to the map');
  // iki etiket ust uste durur, dugme hep uzun olanin genisliginde kalir: yandaki dugmeler kaymaz
  const applyOn = el('span', {}, applyLabel);
  const applyDone = el('span', {}, t('Uygulandı', 'Applied'));
  let watchBtn = null;
  // v13 duzeltme RA-1: dugmeler o anki rapordan boyanir; ui.modal islem bitince (setWorking geri yuklemesinden sonra)
  // afterWork ile yeniden cagirir: yeniden simulasyon ve dogrudan uygulama sonrasi dugmeler eskiye donmez
  const paintButtons = () => {
    if (watchBtn) watchBtn.disabled = !canPlay(report);
    if (applyBtn) {
      applyBtn.disabled = !!report.applied;
      applyOn.classList.toggle('off', !!report.applied);
      applyDone.classList.toggle('off', !report.applied);
    }
  };
  const applyFromToast = async () => {
    const live = (store.raw.battles || []).find((b) => b.id === report.id);
    if (live && live.applied) return;
    await guard(op('battle:apply', { id: report.id, ...params() }), t('Sonuçlar haritaya uygulandı', 'The results were applied to the map'));
  };
  const paint = () => {
    clear(host);
    const body = reportBody(report, applyFromToast, again);
    (body.querySelector('.rep-summary') || body).append(...[landBlock(report, () => shut(null)), retreat.node(report), impact.node(report)].filter(Boolean)); // ozetin altinda: karar vermeden once okunur
    host.append(body);
    paintButtons();
  };
  const fail = (e) => {
    errorBox.textContent = e.message || String(e);
    errorBox.hidden = false;
    errorBox.scrollIntoView({ block: 'nearest' });
  };
  async function again(extra = {}) {
    errorBox.hidden = true;
    againBtn.disabled = true;
    try {
      report = await rerun(report, extra);
      paint();
      host.closest('.modal-body')?.scrollTo({ top: 0 });
    } catch (e) { fail(e); }
    againBtn.disabled = false;
  }
  // SPEC-v11: atis kaydi olmayan ama yuruyus tasiyan rapor da izlenir (yalniz yuruyus)
  const canPlay = (x) => !!(x.replay && Array.isArray(x.replay.rounds) && x.replay.rounds.length) || (Array.isArray(x.moves) && x.moves.length > 0);
  const next = await modal({
    title: report.mode === 'strike' ? t('Vuruş raporu', 'Strike report') : t('Çatışma raporu', 'Battle report'),
    body: el('div', {}, host, errorBox),
    wide: true,
    onOpen: (mctx) => {
      mctx.box.classList.add('rep-modal');
      shut = mctx.close;
      const btns = mctx.box.querySelectorAll('.modal-foot .btn');
      watchBtn = btns[1];
      againBtn = btns[2];
      mctx.afterWork = paintButtons;
      applyBtn = btns[3];
      applyBtn.classList.add('rep-apply');
      clear(applyBtn);
      applyBtn.append(applyOn, applyDone);
      paint();
    },
    actions: [
      { label: t('Kapat', 'Close'), value: null },
      { label: t('Haritada izle', 'Watch on the map'), onClick: () => ({ watch: report }) },
      {
        label: t('Yeniden simüle et', 'Simulate again'),
        onClick: async () => { await again(); return false; },
      },
      {
        label: applyLabel, kind: 'primary',
        onClick: async () => {
          errorBox.hidden = true;
          applyBtn.disabled = true;
          try {
            expectFxPlay(report.id); // harita yalniz bu oturumda catismaya gider
            const res = await op('battle:apply', { id: report.id, ...params(), play: true });
            if (res && res.durationMs > 0) { // eski raporda animasyon kaydi yok: pencere acik kalir
              toast(t('Sonuçlar haritaya uygulandı', 'The results were applied to the map'), 'ok');
              return { played: report.id, durationMs: res.durationMs };
            }
            expectFxPlay(null);
            report = (store.raw.battles || []).find((b) => b.id === report.id) || report;
            report = { ...report, applied: true };
            paint();
          } catch (e) { expectFxPlay(null); fail(e); applyBtn.disabled = false; }
          return false;
        },
      },
    ],
  });
  if (next && next.watch) {
    await watchHere(next.watch);
    openReport(next.watch, held());
  } else if (next && next.retreats) {
    await showRetreats(next.retreats);
    openReport(next.retreats, held());
  } else if (next && next.played) {
    await afterPlay(next.played, next.durationMs);
  }
}

export function deleteReport(id) {
  return guard(op('battle:delete', { id }), t('Rapor silindi', 'Report deleted'));
}
