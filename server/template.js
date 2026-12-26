// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v17 A: komiteyi sablon olarak kopyalama (sunucu tarafi).
// Zararsiz bir egitim ve oyun yazilimi; "birlik", "kayip" sozcukleri masa oyununun kurgusal sayilaridir.
// - registerTemplateRoutes: GET /sessions/:id/template?round=&dates=1 (yalniz o komitenin Kriz Masasi; rol denetimi
//   tur kimligine ve yuvaya bakmadan once; yuva deps.exportSlot ile /export'la ortak; tur icerigi deps.loadRound).
// - templateImport: POST /sessions/import isleyicisinin basinda cagrilir. Govde sablonsa (version 2, template true)
//   yeni komiteyi kurar, 201 + deps.authResponse ile yaniti kendisi yazar ve true doner; degilse false doner ve
//   bugunku ice aktarma devam eder. On adimin sinir ve sayaclari (kurulum anahtari, saatlik sinir, bayt butcesi, tek
//   eszamanli ice aktarma) routes.js'te kancadan ONCE isler ve degismez.
// - scrubTemplate: tek ayiklama islevi, saf. Iki kez calisir: disa aktarmada (dosya temiz ciksin) ve ice aktarmada
//   (elle degistirilmis dosya da temizlensin). Beyaz liste: listede olmayan ust anahtar sablona HIC girmez; ileride
//   oturuma eklenecek yeni bir alan kendiliginden sablona sizmaz.
// deps: { db, tokenOf, lim, HttpError, exportSlot(sid), loadRound(session, roundId, opts), authResponse,
//         guardSessionCap, issueToken, ipOf }. Bu modul routes.js'i ice aktarmaz (U-10, U-11).
import { APP_NAME, LIMITS, newId, normalizeVisibility, validUsername } from '../shared/schema.js';
import { normalizeViews } from '../shared/views.js';
import { trimOrder } from '../shared/row-order.js';
import { normalizePrepared } from '../shared/prepared.js';
import { newSessionData, makeProfile, normalizeSettings, sanitizeContent, pruneWarRefs, stateIdsOf } from './ops.js';
import { armyIndex } from '../shared/army.js';
import { partyCountryIndex } from '../shared/party-country.js';
import { retargetCrises } from '../shared/crises.js';
import { normalizePacts } from '../shared/pacts.js';
import { normalizeAgenda } from '../shared/agenda.js';
import { isItemOwner } from '../shared/admin1.js';
import { isAnchored } from '../shared/world-inputs.js';
import { upOpen } from '../shared/econ-link.js';
import { upkeepIndex, heldLeft, NO_UPKEEP } from '../shared/upkeep-cost.js';
import { normalizeGov, isStateKey } from '../shared/gov.js';
import { hashPassword, validAdminPassword, MIN_ADMIN_PASSWORD } from './auth.js';
import { renumberListOrder } from '../shared/list-order.js';
import { normalizeEra } from '../shared/era.js';

export const PROJECT_FORMAT = 'zorby-map-project';
// Sablon dosyasinin surumu. Tam proje dosyasi 1'de kalir; tam projenin bir sonraki surumu 3 olacaktir, 2 yalniz
// sablondur (K-12). Eski yazilim surum 2'yi "daha yeni surum" diye reddeder.
export const TEMPLATE_VERSION = 2;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const ID_RE = /^[a-z]+_[a-z0-9]{6,24}$/;

// Sablona giren harita ayarlari (beyaz liste). Oyun tarihi ve kosullar yalniz istenirse (dates=1).
// 1. gecis G-4: v19 il sinirlari acik ulkeler (admin1, kip 'public' | 'admin'; taraf listesi tasimaz) da gelir
// SPEC-v29 2.2: ulke sinir tabani (borderBase) da gelir; alani olmayan eski sablondan acilan komite eski tabanda kalir
// SPEC-v39 11: kur tablosu (fx: kurlar ve kurgusal paralar) senaryonun parcasidir, gelir; son degisimden onceki kur (was) duser
// SPEC-v41 5.4: yaptirimlar ve ticaret anlasmalari (ties) senaryodur, gelir
// SPEC-v42 1: suren olaylar (crises) tarihli sablonda gelir; tarihsizde kapanir (savas yorgunlugu ve kur soku gibi)
// SPEC-v44: anlasmalar (pacts) gelir; hatirlatmalar (agenda) yalniz tarihli sablonda. Girisler gelmez: gorunurluk scrubVisibility ile
export const TEMPLATE_SETTINGS = ['era', 'center', 'zoom', 'baseLayer', 'labels', 'places', 'admin1', 'borderBase', 'mapSet', 'fx', 'ties', 'crises', 'pacts', 'agenda'];
export const TEMPLATE_DATE_SETTINGS = ['gameDate', 'conditions'];
// Sablon dosyasinin ust anahtarlari, sirasiyla (test bu siraya bakar). govs, views ve prepared bossa yazilmaz.
// SPEC-v35 1.7: hukumet kartlari senaryo kurulumudur, gelir (kasa hareketleri ve islenmis gun sifirlanir).
export const TEMPLATE_KEYS = ['format', 'version', 'template', 'exportedAt', 'app', 'name', 'nameEn', 'source', 'settings',
  'layers', 'items', 'countries', 'palette', 'factions', 'relations', 'unitTypes', 'balance', 'govs', 'views', 'prepared'];
// SPEC-v35 1.7: kartta sablona gelmeyen alanlar (yeni senaryo baslangici; delegasyon giris listesidir, girisler gelmez)
export const TEMPLATE_RESET_GOV_FIELDS = ['ledger', 'settledThrough', 'settleCarry', 'delegation', 'prev', 'track']; // prev: SPEC-v37 3.4 egilim, track: SPEC-v44 gidis; yeni komitede yok
// Ikondaki gecici savas durumu ve istihbarat acilislari: sablonda silinir (sema varsayilani tam cephane, ikmal acik,
// sarsilmamis). factionId, forces, forcesHidden, fort, veterancy ve status Kriz Masasinin senaryo ayaridir, gelir.
export const TEMPLATE_RESET_ITEM_FIELDS = ['ammo', 'cutOff', 'siege', 'toll', 'shaken', 'battles', 'repairs', 'recovering',
  'intel', 'intelNotes', 'intelNotesFor', 'intelInherit', 'intelSeed', 'forcesFor']; // son ikisi SPEC-v25 5.15 (komutanlik ve bag tasarimdir, gelir)
// Tur kaynagi: bu listeler turda yoksa (SPEC-v5/v6 oncesi tur) bugunku halden alinir (U-12)
const ROUND_OPTIONAL = ['palette', 'factions', 'unitTypes', 'relations', 'balance', 'govs'];

export function isTemplateProject(p) {
  return isObj(p) && p.format === PROJECT_FORMAT && p.version === TEMPLATE_VERSION && p.template === true && p.encrypted !== true;
}

// Gorunurluk (K-1): kip ne olursa olsun listeler bosalir; "Secili taraflar" (custom) "Sadece Kriz Masasi" (admin) olur.
// Once normalize edilir: eski bicim (kipsiz, listesi dolu) custom sayilir ve admin'e duser.
function scrubVisibility(v, opts) {
  const n = normalizeVisibility(isObj(v) ? v : null, opts);
  const mode = n.mode === 'custom' ? 'admin' : n.mode;
  return { mode, isPublic: mode === 'public', allowedProfiles: [], allowedGroups: [] };
}

function keepLinked(list, itemIds) {
  if (!Array.isArray(list)) return null;
  const out = list.filter((x) => isObj(x) && (x.kind !== 'item' || itemIds.has(x.id)));
  return out.length ? out : null;
}

function pickSettings(raw, keepDates) {
  const src = isObj(raw) ? raw : {};
  const keys = [...TEMPLATE_SETTINGS, ...(keepDates ? TEMPLATE_DATE_SETTINGS : [])];
  const input = {};
  for (const k of keys) if (hasOwn(src, k)) input[k] = src[k];
  const norm = normalizeSettings(input);
  const out = {};
  for (const k of keys) if (hasOwn(norm, k)) out[k] = norm[k];
  if (isObj(out.fx) && isObj(out.fx.rates)) {
    const rates = {};
    // SPEC-v40 BR-04: tarihsiz sablonda kur soku kapanir (yalniz perUsd kalir: bugunku kur denge sayilir). Sokun gunu yeni
    // komitenin tarihinden ileride kalirsa hic sonmezdi.
    const keepRef = !!out.gameDate;
    for (const [code, e] of Object.entries(out.fx.rates)) { const { was: _w, ...rest } = e; rates[code] = keepRef ? rest : { perUsd: e.perUsd }; } // eslint-disable-line no-unused-vars
    out.fx = { ...out.fx, rates };
  }
  // tarihsiz sablonda bagin baslangic gunu de gelmez
  if (!out.gameDate) { delete out.crises; delete out.agenda; }
  if (!out.gameDate && out.pacts) out.pacts = out.pacts.map(({ at: _a, end: _e, over, ...p }) => ({ ...p, ...(over ? { over: true } : {}) })); // eslint-disable-line no-unused-vars
  if (!out.gameDate && Array.isArray(out.ties)) out.ties = out.ties.map(({ at: _a, ...t }) => t); // eslint-disable-line no-unused-vars
  return out;
}

// Tek ayiklama islevi (SPEC-v17 3). src: { settings, layers, items, countries, palette, factions, relations, unitTypes,
// balance, views, prepared, profiles? } (oturum, tur icerigiyle birlesmis kaynak ya da sablon dosyasi). Baska anahtar okunmaz;
// profiles (yalniz disa aktarma) ciktiya gitmez, taraflarin kendiliginden bulunan ulkesi icindir.
// partyIds: Kriz Masasi olmayan hesaplarin kimlikleri (Set); bunlarin cizdigi ogeler gelmez. adminIds (v17 duzeltme
// R4-3, disa aktarma): verilirse kural tersine doner; createdBy bos ya da bugunku bir Kriz Masasi hesabi olan oge gelir,
// geri kalan her createdBy (silinmis taraf hesabi dahil) taraf cizimi sayilir. keepDates: oyun tarihi
// ve kosullar settings'te kalir. Girdi degismez. Doner: { settings, layers, items, countries, palette, factions,
// relations, unitTypes, balance, views?, prepared?, dropped: { partyItems } }
export function scrubTemplate(src, { partyIds = new Set(), adminIds = null, keepDates = false } = {}) {
  const s = isObj(src) ? src : {};
  const content = sanitizeContent(structuredClone({
    layers: s.layers, items: s.items, countries: s.countries, palette: s.palette, factions: s.factions,
    relations: s.relations, unitTypes: s.unitTypes, balance: s.balance, ...(isObj(s.govs) ? { govs: s.govs } : {}),
  }), { checkLayers: true, keepTimes: true });
  const ids = partyIds instanceof Set ? partyIds : new Set(Array.isArray(partyIds) ? partyIds : []);
  const admins = adminIds instanceof Set ? adminIds : (Array.isArray(adminIds) ? new Set(adminIds) : null);
  const isParty = (by) => !!by && (admins ? !admins.has(by) : ids.has(by));

  let partyItems = 0;
  const kept = content.items.filter((it) => {
    if (isParty(it.createdBy)) { partyItems++; return false; }
    return true;
  });
  const itemIds = new Set(kept.map((it) => it.id));
  const items = kept.map((it) => {
    const next = { ...it, visibility: scrubVisibility(it.visibility), editors: [], createdBy: '' };
    for (const k of TEMPLATE_RESET_ITEM_FIELDS) delete next[k];
    // SPEC-v35 1.7: tesisin durumu (hasarli, kapali) gecici; tur, sahip ve rakamlar senaryodur, gelir. SPEC-v36 2.5: etkiler (effects)
    // de senaryo yapisidir, gelir (test/v36-etki-sunucu.test.js baglar)
    if (isObj(next.economy) && next.economy.state) { const { state: _s, ...econ } = next.economy; next.economy = econ; } // eslint-disable-line no-unused-vars
    // SPEC-v27 1.7: sira kaydi tasarimin (forces, hava grubu) parcasi olarak gelir; silinen onarim ve iyilesen dizileri duser
    if (next.rowOrder) {
      const { repairs: _r, recovering: _c, ...design } = next.rowOrder; // eslint-disable-line no-unused-vars
      const order = trimOrder(next, design);
      if (order) next.rowOrder = order; else delete next.rowOrder;
    }
    const linked = keepLinked(it.linked, itemIds);
    if (linked) next.linked = linked; else delete next.linked;
    return next;
  });
  const layers = content.layers.map((l) => ({ ...l, visibility: scrubVisibility(l.visibility, { forLayer: true }) }));
  const countries = {};
  for (const [code, ov] of Object.entries(content.countries)) {
    const next = { ...ov, visibility: scrubVisibility(ov.visibility) };
    const linked = keepLinked(ov.linked, itemIds);
    if (linked) next.linked = linked; else delete next.linked;
    countries[code] = next;
  }
  const factions = content.factions.map((f) => {
    const { parties, held, ...rest } = f; // eslint-disable-line no-unused-vars
    return rest;
  });
  // olmayan faction ve birlik turune baglar (ops.js pruneWarRefs; profil yok, istihbarat zaten silindi)
  // v24: lejant baglari renk etiketleriyle birlikte denetlenir (pruneTags)
  const war = { items, factions, unitTypes: content.unitTypes, relations: content.relations, balance: content.balance,
    battles: [], profiles: [], groups: [], palette: content.palette, countries };
  pruneWarRefs(war);

  // SPEC-v35 1.7: hukumet kartlari; secili taraflar (custom) Sadece Kriz Masasi olur, delegasyon, kasa hareketleri ve islenmis gun
  // sifirlanir. Gelmeyen (taraf cizimi) devlet ogesinin karti gelmez.
  const states = stateIdsOf(war.items);
  const settings = pickSettings(s.settings, keepDates);
  // SPEC-v46 1: giderini gelmeyen (taraf cizimi) devlet odeyen birlik tarafinin ulkesine doner; o devletin kimligi dosyada kalmaz
  war.items = war.items.map((it) => { if (!isStateKey(it.payer) || states.has(it.payer)) return it; const { payer: _p, ...rest } = it; return rest; }); // eslint-disable-line no-unused-vars
  // SPEC-v41 5.4: gelmeyen (taraf cizimi) devlete bakan bag gelmez
  if (Array.isArray(settings.ties)) {
    settings.ties = settings.ties.filter((t) => [t.a, t.b].every((id) => !isStateKey(id) || states.has(id)));
    if (!settings.ties.length) delete settings.ties;
  }
  const comes = (id) => (!isStateKey(id) || states.has(id) ? id : null);
  // SPEC-v44: gelmeyen taraf (ordusuz giris) ve devlet anlasmadan duser, tarafi kalmayan anlasma gelmez; gelmeyen ikonun varisi da
  if (settings.pacts) {
    const here = new Set([...content.factions.map((f) => f.id), ...states]);
    const keep = (ids) => ids.filter((id) => !isItemOwner(id) || here.has(id));
    const pacts = normalizePacts(settings.pacts.filter((p) => !p.sides.length || keep(p.sides).length)
      .map((p) => ({ ...p, sides: keep(p.sides), ...(p.targets ? { targets: keep(p.targets) } : {}), visibility: scrubVisibility(p.visibility, { forLayer: true }) })));
    if (pacts) settings.pacts = pacts; else delete settings.pacts;
  }
  if (settings.agenda) { const agenda = normalizeAgenda(settings.agenda.filter((x) => !x.itemId || itemIds.has(x.itemId))); if (agenda) settings.agenda = agenda; else delete settings.agenda; }
  if (settings.crises) { const crises = retargetCrises(settings.crises, comes); if (crises) settings.crises = crises; else delete settings.crises; }
  const govs = {};
  for (const [key, card] of Object.entries(isObj(content.govs) ? content.govs : {})) {
    if (isStateKey(key) && !states.has(key)) continue;
    const raw = { ...card, visibility: scrubVisibility(card.visibility) };
    for (const k of TEMPLATE_RESET_GOV_FIELDS) delete raw[k];
    // SPEC-v39 11: bagli ekonominin son tarih ozeti (model.last) yeni komitede yok; capalar, fiyat endeksi, kaymalar ve borc
    // kalemleri senaryonun parcasi olarak gelir
    if (isObj(raw.model) && hasOwn(raw.model, 'last')) { const { last: _l, ...model } = raw.model; raw.model = model; } // eslint-disable-line no-unused-vars
    // SPEC-v40 BR-04: tarihsiz sablonda borc vadeleri bosalir (baska donemde acilan komitede hepsi ilk gunde odenirdi)
    if (!settings.gameDate && Array.isArray(raw.loans)) raw.loans = raw.loans.map((l) => { const { due: _d, eased: _e, ...rest } = l; return rest; }); // eslint-disable-line no-unused-vars
    // SPEC-v41: tarihsiz sablonda savas yorgunlugu ve siyasi sarsinti kapanir (kur soku gibi); gelmeyen devlet alacakli kalmaz
    if (!settings.gameDate) delete raw.shocks;
    if (!settings.gameDate && isObj(raw.real)) { const { at: _a, ...real } = raw.real; raw.real = real; } // eslint-disable-line no-unused-vars
    if (Array.isArray(raw.loans)) raw.loans = raw.loans.map((l) => { if (!isStateKey(l.lender) || states.has(l.lender)) return l; const { lender: _l, ...rest } = l; return rest; }); // eslint-disable-line no-unused-vars
    const next = normalizeGov(raw, key);
    if (next) govs[key] = next;
  }
  // SPEC-v41 3.1: girisler ve taraf cizimleri gelmeyince ulkenin ordusu degisebilir: capa ayni sayida kayar, baglamak ya da ayiklamak
  // sablonda gider ya da kazanc dogurmaz (SPEC-v46 1: yeni kurallari acik kartta gider haritadan hesaplanir; acilista butcede sayilan pay
  // kalan ordudan buyuk olamaz)
  if (Array.isArray(s.profiles) && Object.values(govs).some(isAnchored)) {
    const was = armyIndex({ ...content, profiles: s.profiles });
    const now = armyIndex({ ...war, govs });
    for (const [key, card] of Object.entries(govs)) {
      const n = (now.get(key) || 0) - (was.get(key) || 0);
      if (n && isAnchored(card) && !upOpen(card.model)) govs[key] = { ...card, model: { ...card.model, anc: { ...card.model.anc, army: Math.max(0, card.model.anc.army + n) } } };
    }
    const held = Object.keys(govs).filter((key) => upOpen(govs[key].model) && govs[key].model.anc.mil);
    if (held.length) {
      const [a, b] = [{ ...content, profiles: s.profiles }, { ...war, govs }].map((x) => upkeepIndex(x, partyCountryIndex(x), settings.fx));
      for (const key of held) {
        const [x, y] = [a, b].map((m) => m.get(key) || NO_UPKEEP);
        const { anc } = govs[key].model;
        govs[key] = normalizeGov({ ...govs[key], model: { ...govs[key].model, anc: { ...anc, mil: heldLeft(anc.mil, x.army, y.army), army: heldLeft(anc.army, x.recruits, y.recruits) } } }, key);
      }
    }
  }

  const out = {
    settings,
    layers,
    // SPEC-v31 4: suzulen (taraf cizimi) ogenin yeri panel sirasindaki bosluktan anlasilmasin: kalanlar 0..k-1
    items: renumberListOrder(war.items),
    countries,
    palette: content.palette,
    factions: war.factions,
    relations: content.relations,
    unitTypes: content.unitTypes,
    balance: content.balance,
  };
  if (Object.keys(govs).length) out.govs = govs;
  const views = normalizeViews(s.views);
  if (views.length) out.views = views;
  // Hazir guncellemeler: gorselsiz; listeler bos (profil kumesi bos verilir), custom -> admin; gelmeyen ogeye isaret
  // eden kimlik acilis listesinden ve itemId'den silinir. Katman ve ulke kimlikleri hep gelir.
  const prepared = normalizePrepared(Array.isArray(s.prepared)
    ? s.prepared.map((p) => { if (!isObj(p)) return p; const { media, ...rest } = p; return rest; }) // eslint-disable-line no-unused-vars
    : [], { profileIds: new Set(), groupIds: new Set() }).map((p) => {
    const next = { ...p, visibility: scrubVisibility(p.visibility, { forLayer: true }) };
    delete next.media;
    if (next.itemId && !itemIds.has(next.itemId)) delete next.itemId;
    if (next.reveal && Array.isArray(next.reveal.items)) {
      const left = next.reveal.items.filter((id) => itemIds.has(id));
      const reveal = { ...next.reveal };
      if (left.length) reveal.items = left; else delete reveal.items;
      if (Object.keys(reveal).length) next.reveal = reveal; else delete next.reveal;
    }
    if (next.crises) { const crises = retargetCrises(next.crises, comes); if (crises) next.crises = crises; else delete next.crises; }
    return next;
  });
  if (prepared.length) out.prepared = prepared;
  out.dropped = { partyItems };
  return out;
}

// Kaynak: bugunku hal ya da bir kriz turu. round: { data, rawKeys, name, nameEn } (deps.loadRound sanitize sonucu).
// Turda harita icerigi (katman, oge, ulke) turdan; palet, faction, birlik turu, iliski ve denge turda varsa turdan,
// yoksa bugunku halden (U-12; rawKeys temizlikten onceki anahtarlardir). Harita ayarlari, gorunumler ve hazir
// guncellemeler her zaman bugunku halden. withDates: oyun tarihi ve kosullar; tur seciliyse turunku (turda tarih kaydi
// yoksa tarih gelmez: oynatici da "Oyun tarihi kaydedilmemis" der, v17 duzeltme R1-6), tur yoksa bugunku ayarlardaki.
export function templateSource(s, { round = null, withDates = false } = {}) {
  const settings = isObj(s.settings) ? s.settings : {};
  const src = {
    settings: { ...settings },
    layers: s.layers, items: s.items, countries: s.countries, palette: s.palette, factions: s.factions,
    relations: s.relations, unitTypes: s.unitTypes, balance: s.balance, govs: s.govs, views: s.views, prepared: s.prepared, profiles: s.profiles,
  };
  if (round && isObj(round.data)) {
    const data = round.data;
    const raw = Array.isArray(round.rawKeys) ? round.rawKeys : Object.keys(data);
    for (const k of ['layers', 'items', 'countries']) src[k] = data[k];
    for (const k of ROUND_OPTIONAL) if (raw.includes(k)) src[k] = data[k];
    if (raw.includes('gameDate') && data.gameDate) src.settings.gameDate = data.gameDate; else delete src.settings.gameDate;
    if (raw.includes('conditions') && isObj(data.conditions)) src.settings.conditions = data.conditions; else delete src.settings.conditions;
    // SPEC-v39 Asama 3: kartlar o kaydin kuruyla (eski kayitta bugunku). SPEC-v40 BR-05: kayitta tablo bossa sablonda da kur yok
    if (raw.includes('fx')) { if (isObj(data.fx)) src.settings.fx = data.fx; else if (hasOwn(data, 'fx')) delete src.settings.fx; }
    if (raw.includes('ties') && Array.isArray(data.ties)) src.settings.ties = data.ties; // SPEC-v41 5.4: ayni kural
    if (raw.includes('crises') && Array.isArray(data.crises)) src.settings.crises = data.crises; // SPEC-v42: ayni kural
    for (const k of ['pacts', 'agenda']) if (raw.includes(k) && Array.isArray(data[k])) src.settings[k] = data[k]; // SPEC-v44: ayni kural
  }
  if (!withDates) { delete src.settings.gameDate; delete src.settings.conditions; }
  return src;
}

// Sablon dosyasi nesnesi (anahtar sirasi TEMPLATE_KEYS). Doner: { doc, dropped }
export function templateFromSession(s, { round = null, withDates = false, now = Date.now() } = {}) {
  const adminIds = new Set((Array.isArray(s.profiles) ? s.profiles : []).filter((p) => isObj(p) && p.role === 'admin').map((p) => p.id));
  const t = scrubTemplate(templateSource(s, { round, withDates }), { adminIds, keepDates: withDates });
  const doc = {
    format: PROJECT_FORMAT,
    version: TEMPLATE_VERSION,
    template: true,
    exportedAt: now,
    app: APP_NAME,
    name: str(s.name, LIMITS.name),
    nameEn: str(s.nameEn, LIMITS.name),
    source: { round: round ? (str(round.name, LIMITS.name) || str(round.nameEn, LIMITS.name) || null) : null, withDates: !!withDates },
    settings: t.settings,
    layers: t.layers,
    items: t.items,
    countries: t.countries,
    palette: t.palette,
    factions: t.factions,
    relations: t.relations,
    unitTypes: t.unitTypes,
    balance: t.balance,
  };
  if (t.govs) doc.govs = t.govs;
  if (t.views) doc.views = t.views;
  if (t.prepared) doc.prepared = t.prepared;
  return { doc, dropped: t.dropped };
}

// Sablondan yeni oturum (db.add'e hazir). Dosyadaki profiller, gruplar, gunluk, bultenler, turlar, catisma raporlari,
// geri sayim, jetonlar ve kimlikler OKUNMAZ: yalniz scrubTemplate'in beyaz listesi. admin: makeProfile ile kurulmus
// Kriz Masasi profili. Yeni oturum kimligi, yeni intelSalt (newSessionData); katilim kodu db.add'de uretilir.
export function sessionFromTemplate(template, { name, nameEn, admin }) {
  const t = scrubTemplate(template, { keepDates: true });
  const s = newSessionData({ name, nameEn, admin, era: t.settings.era });
  s.settings = normalizeSettings(t.settings, s.settings);
  s.layers = t.layers;
  s.items = t.items;
  s.countries = t.countries;
  s.palette = t.palette;
  s.factions = t.factions;
  s.relations = t.relations;
  s.unitTypes = t.unitTypes;
  s.balance = t.balance;
  s.battles = [];
  pruneWarRefs(s);
  if (t.govs) s.govs = t.govs;
  if (t.views) s.views = t.views;
  if (t.prepared) s.prepared = t.prepared;
  return s;
}

// 65536 -> "64 KB", 1329413 -> "1,3 MB" (routes.js sizeText ile ayni bicim)
function sizeText(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? String(Math.round(mb * 10) / 10).replace('.', ',') : Math.round(mb)} MB`;
}

// Sablon dosyasinin metni. Ice aktarma siniri asilirsa basa iki dilli uyari (istemci gosterir; ice aktarma okumaz).
export function templateJson(doc, importBytes) {
  const json = JSON.stringify(doc);
  const bytes = Buffer.byteLength(json);
  if (!Number.isFinite(importBytes) || bytes + 1024 <= importBytes) return json;
  const max = sizeText(importBytes);
  const warning = {
    bytes,
    limit: importBytes,
    message: `Bu şablon dosyası ${sizeText(bytes)}; sunucu en fazla ${max} içe aktarabilir, bu yüzden dosya bu hâliyle açılamaz.`,
    messageEn: `This template file is ${sizeText(bytes)}; the server can import at most ${max}, so the file cannot be opened as it is.`,
  };
  return `{"tooLargeToImport":${JSON.stringify(warning)},${json.slice(1)}`;
}

export function registerTemplateRoutes(router, deps) {
  const { HttpError } = deps;
  const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  router.get('/sessions/:id/template', h(async (req, res) => {
    // rol denetimi tur kimligine ve yuvaya bakmadan ONCE: delege her kimlikte ayni 403'u alir, yuvanin dolu oldugunu
    // ya da turun varligini ogrenmez. Hata yanitlari da no-store (v17 duzeltme R1-4)
    res.set('Cache-Control', 'no-store');
    const found = deps.tokenOf(req);
    if (!found) throw new HttpError(401, 'Giriş gerekli', 'Sign-in required');
    if (found.session.id !== req.params.id || found.profile.role !== 'admin') {
      throw new HttpError(403, 'Şablon dosyasını yalnız bu oturumun Kriz Masası indirebilir',
        'Only the Crisis Staff of this session can download the template file');
    }
    const s = found.session;
    // v17 duzeltme R1-5: dizi ya da nesne olarak gelen parametre sessizce yok sayilmaz (yanlis kaynaktan dosya inmesin)
    for (const k of ['round', 'dates']) {
      if (req.query[k] !== undefined && typeof req.query[k] !== 'string') {
        throw new HttpError(400, 'Şablon seçeneği geçersiz', 'Invalid template option');
      }
    }
    const roundId = typeof req.query.round === 'string' ? req.query.round : '';
    const withDates = req.query.dates === '1';
    if (roundId && !ID_RE.test(roundId)) throw new HttpError(400, 'Kayıt noktası kimliği geçersiz', 'The save point id is invalid');
    const release = deps.exportSlot(s.id, { what: 'template' }); // v17 R1-3: sablonun kendi 503 metni
    try {
      let round = null;
      if (roundId) {
        const head = (Array.isArray(s.snapshots) ? s.snapshots : []).find((n) => isObj(n) && n.id === roundId);
        if (!head) throw new HttpError(404, 'Bu kayıt noktası bulunamadı', 'This save point was not found');
        const got = await deps.loadRound(s, roundId, { sanitize: true, maxBytes: deps.lim.importBytes });
        if (got.tooLarge) {
          throw new HttpError(413, 'Bu kayıt noktası şablon için çok büyük', 'This save point is too large for a template');
        }
        if (got.missing || !isObj(got.data)) {
          throw new HttpError(404, 'Bu kayıt noktasının içeriği okunamadı', 'The content of this save point could not be read');
        }
        round = { data: got.data, rawKeys: got.rawKeys, name: head.name, nameEn: head.nameEn };
      }
      const { doc } = templateFromSession(s, { round, withDates });
      const json = templateJson(doc, deps.lim.importBytes);
      res.set('Cache-Control', 'no-store');
      res.set('Content-Disposition', 'attachment; filename="zorby-map-sablon.zorby"');
      res.type('application/json');
      res.end(json); // res.send ETag ekler; bu yanit onbellege girmez (R1-4)
    } finally {
      release();
    }
  }));
}

const USERNAME_ERR = ['Kullanıcı adı 2-64 karakter olmalı; harf, rakam, _ . - kullanılabilir',
  'Username must be 2-64 characters; letters, digits, _ . - are allowed'];

// Doner: Promise<boolean>. true: yaniti bu islev yazdi. Sablon olmayan govdeye dokunmaz (bugunku ice aktarma).
export async function templateImport(req, res, deps) {
  const b = isObj(req.body) ? req.body : {};
  if (!isTemplateProject(b.project)) return false;
  const { HttpError } = deps;
  const project = b.project;
  if (isObj(project.settings) && hasOwn(project.settings, 'era') && !normalizeEra(project.settings.era)) {
    throw new HttpError(400, 'Era geçersiz', 'The era is invalid');
  }
  const form = isObj(b.template) ? b.template : null;
  if (!form) {
    throw new HttpError(400, 'Şablondan komite açmak için Kriz Masası hesabı gerekli',
      'A Crisis Staff account is needed to open a committee from a template');
  }
  let name = str(form.name, LIMITS.name).trim();
  let nameEn = str(form.nameEn, LIMITS.name).trim();
  if (!name && !nameEn) {
    name = str(project.name, LIMITS.name).trim();
    nameEn = str(project.nameEn, LIMITS.name).trim();
  }
  if (!name && !nameEn) throw new HttpError(400, 'Komite adı gerekli', 'A committee name is required');
  const username = str(form.adminUsername, LIMITS.username).trim();
  if (!validUsername(username)) throw new HttpError(400, ...USERNAME_ERR);
  if (!validAdminPassword(form.adminPassword)) {
    throw new HttpError(400, `Kriz Masası şifresi ${MIN_ADMIN_PASSWORD} ile ${LIMITS.password} karakter arasında olmalı`,
      `The Crisis Staff password must be between ${MIN_ADMIN_PASSWORD} and ${LIMITS.password} characters`);
  }
  let displayName = str(form.adminDisplayName, LIMITS.name).trim();
  let displayNameEn = str(form.adminDisplayNameEn, LIMITS.name).trim();
  if (!displayName && !displayNameEn) { displayName = 'Kriz Masası'; displayNameEn = 'Crisis Staff'; }
  const admin = makeProfile({
    username,
    displayName,
    displayNameEn,
    role: 'admin',
    passHash: await hashPassword(form.adminPassword),
    canEdit: true,
    color: '#dc2626',
  });
  const session = sessionFromTemplate(project, { name, nameEn, admin });
  deps.guardSessionCap();
  while (deps.db.get(session.id)) session.id = newId('s');
  // POST /sessions ile ayni gunluk kaydi (panels/log.js'e yeni eylem metni gerekmez)
  session.log.push({
    t: Date.now(),
    by: admin.id,
    byName: admin.displayName,
    byNameEn: admin.displayNameEn,
    action: 'session:create',
    target: session.id,
    title: session.name || session.nameEn,
    titleEn: session.nameEn || session.name,
  });
  deps.db.add(session);
  const token = deps.issueToken(session, admin.id);
  deps.db.save(session.id);
  res.status(201).json({ ...deps.authResponse(session, admin, token), kind: 'template' });
  return true;
}
