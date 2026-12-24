// Zorby Map gercek zamanli katman: socket kimlik dogrulama, op isleme, profil bazli yama yayini.
// Delegeye giden her mesaj shared/visibility.js ile o profile gore suzulur; gizli veri asla yola cikmaz.
import fs from 'node:fs';
import v8 from 'node:v8';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicProfile, normalizeBalance } from '../shared/schema.js';
import {
  isAdmin, filterStateFor, paletteIdsOf, markPartyRows, viewOfItem, viewOfCountry, viewOfLayer, canSeeEntity, renumberOrder,
  viewOfBulletin, seesOnlyByIntel, viewOfGov, copyKey, fxUsage, fxForViewer, withFx, tiesForViewer, withTies, viewerPacts, withPacts, econContextFor, govRelationRefs, effectsLookup, ownsLookup, govLinkContext,
} from '../shared/visibility.js';
import { isLinkedCard } from '../shared/economy.js';
import { sideLookup } from '../shared/pacts.js';
import { applyOp, OpError, errorBody, sessionMeta, intelSaltOf, emptyChanged } from './ops.js';
import { roundContent, prepareRound, prepareAutoRound } from './ops.js';
import { roundHeader } from './snapshots.js';
import { cachedCompare } from './bulletins.js';
import { viewOfLastSeen } from '../shared/lastseen.js';
import { isItemOwner } from '../shared/admin1.js';
import { commandParts, commandView } from '../shared/command.js';
import { listOrderRanks, onlyListOrderDiffers, hasListOrder } from '../shared/list-order.js';
import { preparedStatIds, preparedRoundRequest } from './prepared.js';
import { createFanout } from './fanout.js';
import { stateDigest, stateWarmer, wireContext } from './state-wire.js';
import { landWarmer } from './land-occupied.js';
import { createWarRunner } from './war-runner.js';
import { terrainForBattle, TERRAIN_WAIT_MS } from './battle-terrain.js';
import { createBattlePreview } from './battle-preview.js';
import { fxView } from '../shared/battlefx.js';
import { resolveToken, hashToken, hashPassword, validPassword, ipGroup } from './auth.js';
import { createHistory, captureHistory, validTabKey } from './undo.js';
import { createStaff, windowRate } from './staff.js';
import { STAFF_MODULES } from './staff-modules.js';
import { createEventLimiter } from './event-limit.js';
import { createBulletinReads } from './bulletin-reads.js';
import { mapSame, withCatalogName } from '../shared/given-names.js';
import { monoNow } from './clock.js';
import { lateNotices, noteBack } from './map-notice.js';

export { terrainForBattle, TERRAIN_WAIT_MS }; // SPEC-v25 12: govde server/battle-terrain.js'te
export const LOG_IN_STATE = 300;
const KICK_DELAY = 150;
const WARM_SLICE_MS = 25;

// SPEC-v14 2.3: sunucu saati (soket olayi 'clock'). Istemci geri sayimi sunucu saatine gore akitir; saati yanlis telefon
// da dogru sayar. Soket basina CLOCK_WINDOW_MS'de en cok CLOCK_MAX istek, fazlasi yanitsiz kalir. Op butcesine ve ret
// sayacina karismaz (ayri sayac socket.data.clock). Atilmis sokete yanit yok. Yanit yalniz { now, tz }; tz dakika
// cinsinden sunucunun saat dilimi farki (salonun saati). Doner: yanit ya da null (yanit verilmez).
export const CLOCK_WINDOW_MS = 10000;
export const CLOCK_MAX = 6;
export function clockReply(data, now = Date.now()) {
  if (!data || typeof data !== 'object' || data.kicked) return null;
  let w = data.clock;
  if (!w || now < w.start || now - w.start >= CLOCK_WINDOW_MS) {
    w = { start: now, count: 0 };
    data.clock = w;
  }
  if (w.count >= CLOCK_MAX) return null;
  w.count++;
  return { now, tz: -new Date(now).getTimezoneOffset() };
}

// Tel bicimindeki tam durum (admin icin); delegeler icin filterStateFor ile suzulur (savedAt orada silinir)
export function buildFullState(session, online = []) {
  return {
    session: sessionMeta(session, { admin: true }),
    me: null,
    profiles: session.profiles.map(publicProfile),
    groups: session.groups,
    layers: session.layers,
    items: session.items,
    countries: session.countries,
    palette: session.palette || [],
    // Savas verisi (SPEC-v5 1): filterStateFor delege kopyasina bunlari hic almaz
    factions: session.factions || [],
    relations: session.relations || {},
    unitTypes: mapSame(session.unitTypes || [], withCatalogName),
    battles: session.battles || [],
    balance: normalizeBalance(session.balance), // SPEC-v6: denge ayarlari, delege kopyasina hic girmez
    bulletins: session.bulletins || [], // SPEC-v9 2.1: delegeye filterStateFor suzer (visibility gitmez)
    // v19 son bilinen konum: delegeye filterStateFor yalniz kendi isaretlerini verir; bossa alan yok (bugunku bicim)
    ...(Array.isArray(session.lastSeen) && session.lastSeen.length ? { lastSeen: session.lastSeen } : {}),
    // SPEC-v35: hukumet kartlari; delegeye filterStateFor suzer (viewOfGov). Kartsiz komitede alan yok (bugunku bicim)
    ...(isPlainObj(session.govs) && Object.keys(session.govs).length ? { govs: deskGovs(session.govs) } : {}),
    log: session.log.slice(-LOG_IN_STATE),
    online,
  };
}

// SPEC-v44 3.1: ulkenin gidisi (card.track) durumla ve yamayla gitmez; pencere acilinca istenir (GET /sessions/:sid/gov-track/:owner)
const bareGovs = new WeakMap();
function deskGov(card) {
  if (!card.track) return card;
  if (!bareGovs.has(card)) { const { track: _t, ...rest } = card; bareGovs.set(card, rest); } // eslint-disable-line no-unused-vars
  return bareGovs.get(card);
}
const deskGovs = (govs) => (Object.values(govs).some((g) => g && g.track) ? Object.fromEntries(Object.entries(govs).map(([id, g]) => [id, deskGov(g)])) : govs);

// Op oncesi sig kopya (ops.js varliklari yerinde degistirmez, yenisini koyar)
export function captureState(session) {
  return {
    layers: session.layers.slice(),
    items: session.items.slice(),
    countries: { ...session.countries },
    profiles: session.profiles.slice(),
    groups: session.groups.slice(),
    palette: (session.palette || []).slice(),
    factions: (session.factions || []).slice(),
    unitTypes: (session.unitTypes || []).slice(),
    battles: (session.battles || []).slice(),
    bulletins: (session.bulletins || []).slice(),
    lastSeen: (Array.isArray(session.lastSeen) ? session.lastSeen : []).slice(), // v19 son bilinen konum
    govs: { ...(isPlainObj(session.govs) ? session.govs : {}) }, // SPEC-v35 hukumet kartlari
    // SPEC-v39 9.3: oturum ayarlari (kur tablosu ve oyun tarihi). Ayarlar hep yeni nesneyle yazilir (server/undo.js de referansla
    // karsilastirir); viewerPatch kur ya da tarih degisince bagli kartlarin delege kopyasini yeniden uretir.
    settings: session.settings,
    // SPEC-v41: haritanin ulke girdileri (isgal, ordu) iliskilere ve denge ayarina da bakar; ikisi de hep yeni nesneyle yazilir
    relations: session.relations,
    balance: session.balance,
    // 1. gecis G-1: delegenin gordugu oturum bilgisi (suzulmus ayar dahil, sira haric). viewerPatch onceki ve sonraki
    // hali karsilastirir; yalniz Kriz Masasina ait bir ayar degistiyse delegeye oturum yamasi gitmez. Kur tablosu burada yoktur
    // (izleyiciye gore degisir): viewerPatch onu makeIndex fxFor ile karsilastirir (SPEC-v40 5).
    viewerMeta: viewerMetaKey(session),
    // SPEC-v40 5 (S-2): genis islemden onceki suzulmus durumu kurabilmek icin (emitState digestBefore)
    rev: session.rev,
    meta: sessionMeta(session, { admin: true }),
  };
}

// Delege oturum bilgisinin sira sayaci disindaki metni (sessionMeta admin:false)
function viewerMetaKey(session) {
  return JSON.stringify({ ...sessionMeta(session), rev: 0 });
}

// SPEC-v6 3: yerlesim listesi (public/data/places.json) sivil kayip hesabi icin bir kez okunur. Satirlar shared/civil.js'in
// bekledigi nesnelere cevrilir: { name (Ingilizce ad), nameTr (bos olabilir), lat, lng, pop, country, capital }.
// Okunamazsa bos liste (sivil kayip 0).
export const PLACES_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'places.json');

export function parsePlaces(json) {
  if (!json || !Array.isArray(json.fields) || !Array.isArray(json.rows)) return [];
  const ix = (n) => json.fields.indexOf(n);
  const [iName, iTr, iLat, iLng, iPop, iCountry, iCap] = ['name', 'nameTr', 'lat', 'lng', 'pop', 'country', 'capital'].map(ix);
  const out = [];
  for (const row of json.rows) {
    if (!Array.isArray(row)) continue;
    const en = String(row[iName] || '');
    const tr = String((iTr >= 0 && row[iTr]) || '');
    const lat = Number(row[iLat]);
    const lng = Number(row[iLng]);
    if (!(en || tr) || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    out.push({
      name: en || tr,
      nameTr: tr,
      lat,
      lng,
      pop: Number(row[iPop]) || 0,
      country: iCountry >= 0 ? String(row[iCountry] || '') : '',
      capital: iCap >= 0 && !!row[iCap],
    });
  }
  return out;
}

let placesCache = null;
function loadPlaces(file = PLACES_FILE) {
  if (placesCache) return placesCache;
  try {
    placesCache = parsePlaces(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (e) {
    console.warn(`[savas] yerleşim listesi okunamadı (${file}): ${e.message}`);
    placesCache = [];
  }
  return placesCache;
}

// Saf yardimci moduller (shared/civil.js, shared/intel.js) ilk kullanimda yuklenir. Yuklenemezse haritanin geri kalani
// calisir: catisma sivil kayipsiz saklanir, tarama iki dilli hatayla doner. Basarisiz yukleme onbellege alinmaz.
function lazyModule(spec) {
  let loading = null;
  return () => {
    if (!loading) {
      loading = import(spec);
      loading.catch((e) => {
        console.warn(`[savas] ${spec} yüklenemedi: ${e.message}`);
        loading = null;
      });
    }
    return loading.catch(() => null);
  };
}
const loadCivil = lazyModule('../shared/civil.js');
const loadIntel = lazyModule('../shared/intel.js');

// Durum anlik goruntusu uzerinde hizli arama yapilari (tembel kurulur)
function makeIndex(st) {
  let itemsById = null;
  let byLayer = null;
  let layersById = null;
  let groupsById = null;
  let paletteCache = null;
  let tagUses = null; // herkese acik olmayan renk etiketi -> onu kullanan ogeler ve ulkeler
  let bulletinsByItemMap = null;
  let bulletinsById = null;
  let commandPartsCache;
  let ownedByItem = null;
  let sortedLayers = null; // duzeltme 2 B2: en az bir ogesinde listOrder olan katmanlar (yama basina bir kez)
  let itemPos = null; // oge -> dizideki yeri (panel sirasinda esitlik ve izleyici kurali dizi sirasina bakar)
  let econOwners = null; // SPEC-v35: tesis sahibi -> tesis ikonlarinin kimlikleri
  let econCache = null; // SPEC-v35: profil -> { govs, canSeeItem, effectsOf }
  let effectsOf = null; // SPEC-v36 3: sahip -> etki katkilari (anlik goruntu basina bir kez; profiller paylasir)
  let relRefs = null; // SPEC-v35 duzeltme A-3: devlet kimligi -> dis iliskilerinde onu anan kartlar
  let fxUse = null; // SPEC-v40 5: kur tablosunun kullanim dizini (anlik goruntu basina bir kez)
  let fxCache = null; // SPEC-v40 5: profil -> izleyiciye giden kur tablosu ya da null
  let tiesCache = null; // SPEC-v41 5.4: profil -> izleyiciye giden ulkeler arasi baglar
  let pactCache = null; // SPEC-v44 2.1: profil -> izleyiciye giden anlasmalar
  let pactSides = null; // anlasmalarin taraflari (anlik goruntu basina bir kez; profiller paylasir)
  let govLink = null; // SPEC-v39 9: kur, oyun tarihi, tesis netleri ve kart gorunum onbellegi (anlik goruntu basina bir kez)
  const byId = (list, id) => (list || []).find((x) => x.id === id) || null;
  const idx = {
    st,
    layer(id) {
      if (!layersById) layersById = new Map(st.layers.map((l) => [l.id, l]));
      return layersById.get(id) || null;
    },
    item(id) {
      if (!itemsById) itemsById = new Map(st.items.map((i) => [i.id, i]));
      return itemsById.get(id) || null;
    },
    country(code) { return st.countries[code] || null; },
    gov(id) { return isPlainObj(st.govs) && Object.prototype.hasOwnProperty.call(st.govs, id) ? st.govs[id] : null; }, // SPEC-v35
    govIds() { return isPlainObj(st.govs) ? Object.keys(st.govs) : []; },
    govsRelating(id) {
      if (!relRefs) relRefs = govRelationRefs(st.govs);
      return relRefs.get(id) || [];
    },
    // SPEC-v35 1.5: sahibi bu ulke ya da devlet olan tesis ikonlari (kartin delegasyonu ya da devletin gorunurlugu degisince
    // tesisin delege kopyasi degisir). Map yama basina bir kez kurulur.
    econOwnedBy(owner) {
      if (!econOwners) {
        econOwners = new Map();
        for (const it of st.items) {
          for (const o of it ? [it.economy && it.economy.owner, it.toll && it.toll.o] : []) { // SPEC-v47 C5: kayip tutarini da o delegasyon okur
            if (typeof o !== 'string' || !o) continue;
            if (!econOwners.has(o)) econOwners.set(o, []);
            econOwners.get(o).push(it.id);
          }
        }
      }
      return econOwners.get(owner) || [];
    },
    // SPEC-v35 1.5: viewOfItem'in tesis baglami (profil basina bir kez). SPEC-v36 3: viewOfGov'un etki dizini (goruntu basina bir kez)
    econFor(profile) {
      if (!econCache) econCache = new Map();
      if (!effectsOf) effectsOf = effectsLookup(st);
      if (!govLink) govLink = govLinkContext(st.settings, st.items, st);
      if (!econCache.has(profile.id)) {
        econCache.set(profile.id, { govs: isPlainObj(st.govs) ? st.govs : {}, canSeeItem: (iid) => idx.canSeeItem(profile, iid), owns: ownsLookup(st, profile), effectsOf, oneCopy: true, ...govLink });
      }
      return econCache.get(profile.id);
    },
    // SPEC-v41: haritanin ulke girdileri (goruntu basina bir kez) ve bu profile giden ulkeler arasi baglar
    world() {
      if (!govLink) govLink = govLinkContext(st.settings, st.items, st);
      return govLink.world();
    },
    tiesFor(profile) {
      const ties = isPlainObj(st.settings) ? st.settings.ties : null;
      if (!Array.isArray(ties)) return { ties: null, key: '' };
      if (!tiesCache) tiesCache = new Map();
      if (!tiesCache.has(profile.id)) {
        const out = tiesForViewer(ties, (iid) => idx.canSeeItem(profile, iid));
        tiesCache.set(profile.id, { ties: out, key: out ? JSON.stringify(out) : '' });
      }
      return tiesCache.get(profile.id);
    },
    // SPEC-v44 2.1: ayni kalip; taraf adi ve devletin gorunurlugu degisince de kopya degisir
    pactsFor(profile) {
      const pacts = isPlainObj(st.settings) ? st.settings.pacts : null;
      if (!Array.isArray(pacts)) return { pacts: null, key: '' };
      if (!pactCache) pactCache = new Map();
      if (!pactCache.has(profile.id)) {
        const out = viewerPacts(st, pacts, profile, (iid) => idx.canSeeItem(profile, iid), pactSides ||= sideLookup(st));
        pactCache.set(profile.id, { pacts: out, key: out ? JSON.stringify(out) : '' });
      }
      return pactCache.get(profile.id);
    },
    // SPEC-v39 9.3: kur tablosu ve oyun tarihi (bagli kartlarin delege kopyasi bunlara baglidir)
    fxTable() { return isPlainObj(st.settings) && isPlainObj(st.settings.fx) ? st.settings.fx : null; },
    // SPEC-v40 5: bu profile giden kur satirlari (filterStateFor ile ayni kural). Ayni sonucu alan profiller ayni metni paylasir.
    fxFor(profile) {
      const fx = idx.fxTable();
      if (!fx) return { fx: null, key: '' };
      if (!fxUse) { fxUse = fxUsage(st.govs); fxCache = new Map(); }
      if (!fxCache.has(profile.id)) {
        const out = fxForViewer(fx, fxUse, profile, (iid) => idx.canSeeItem(profile, iid));
        fxCache.set(profile.id, { fx: out, key: out ? JSON.stringify(out) : '' });
      }
      return fxCache.get(profile.id);
    },
    gameDate() { return isPlainObj(st.settings) && typeof st.settings.gameDate === 'string' ? st.settings.gameDate : ''; },
    paletteEntry(id) { return (st.palette || []).find((c) => c.id === id) || null; },
    faction(id) { return byId(st.factions, id); },
    unitType(id) { return byId(st.unitTypes, id); },
    battle(id) { return byId(st.battles, id); },
    lastSeen(id) { return byId(st.lastSeen, id); }, // v19 son bilinen konum isareti
    // SPEC-v15 6: bagli bulten adaylari changed.items'tan gelebildigi icin dogrusal arama yerine tembel Map
    bulletin(id) {
      if (!bulletinsById) bulletinsById = new Map((Array.isArray(st.bulletins) ? st.bulletins : []).map((b) => [b.id, b]));
      return bulletinsById.get(id) || null;
    },
    // SPEC-v15 6 (elestiri K8): bu ogeye bagli bultenler. Map(itemId -> bulten listesi) yama basina bir kez kurulur
    // (profil basina tekrar edilmez); viewerPatch bulten adaylarini changed.items uzerinden buradan alir.
    bulletinsByItem(itemId) {
      if (!bulletinsByItemMap) {
        bulletinsByItemMap = new Map();
        for (const b of Array.isArray(st.bulletins) ? st.bulletins : []) {
          if (!b || typeof b.itemId !== 'string' || !b.itemId) continue;
          if (!bulletinsByItemMap.has(b.itemId)) bulletinsByItemMap.set(b.itemId, []);
          bulletinsByItemMap.get(b.itemId).push(b);
        }
      }
      return bulletinsByItemMap.get(itemId) || [];
    },
    // v29 (dogrulama K-3): sahibi bu oge olan iller (owner, yayinlanmis hali). Oge gorunur/gizli olunca il kaydinin delege
    // kopyasi (sahip kimligi ya da HIDDEN_OWNER) degisir; Map yama basina bir kez kurulur.
    provincesOwnedBy(itemId) {
      if (!ownedByItem) {
        ownedByItem = new Map();
        for (const [code, ov] of Object.entries(st.countries || {})) {
          if (!ov || !isItemOwner(ov.owner)) continue;
          if (!ownedByItem.has(ov.owner)) ownedByItem.set(ov.owner, []);
          ownedByItem.get(ov.owner).push(code);
        }
      }
      return ownedByItem.get(itemId) || [];
    },
    // Bu profilin o an bu ogeyi gorup gormedigi (bulten oge bagi suzmesi; canSeeEntity tek kaynak)
    canSeeItem(profile, id) {
      const it = idx.item(id);
      return !!it && canSeeEntity(profile, it, idx.layer(it.layerId));
    },
    // Bu profilin gorebildigi varliklarin kullandigi + herkese acik renk etiketleri (profil basina onbellekli). SPEC-v38: taraf
    // satiri party: true tasir (filterStateFor ile ayni kural, markPartyRows); bayrak degisince paletteDiff satiri yeniden gonderir
    paletteFor(profile) {
      if (!paletteCache) paletteCache = new Map();
      if (paletteCache.has(profile.id)) return paletteCache.get(profile.id);
      // herkese acik olmayan etiketin kullanildigi yerler goruntu basina bir kez toplanir; izleyici basina yalniz onlara bakilir (filterPalette ile ayni kural)
      if (!tagUses) {
        tagUses = new Map((st.palette || []).filter((c) => !c.public).map((c) => [c.id, []]));
        if (tagUses.size) for (const e of [...st.items, ...Object.values(st.countries)]) for (const id of paletteIdsOf(e)) if (tagUses.has(id)) tagUses.get(id).push(e);
      }
      const out = markPartyRows((st.palette || []).filter((c) => c.public || tagUses.get(c.id).some((e) => canSeeEntity(profile, e, idx.layer(e.layerId)))), st.factions);
      paletteCache.set(profile.id, out);
      return out;
    },
    // SPEC-v25 5.4e: delege agacinin profilden bagimsiz parcalari (yama basina bir kez; komutanlik yoksa null)
    commandParts() {
      if (commandPartsCache === undefined) commandPartsCache = commandParts(st);
      return commandPartsCache;
    },
    group(id) {
      if (!groupsById) groupsById = new Map(st.groups.map((g) => [g.id, g]));
      return groupsById.get(id) || null;
    },
    content(layerId) {
      if (!byLayer) {
        byLayer = new Map();
        const get = (lid) => {
          if (!byLayer.has(lid)) byLayer.set(lid, { items: [], countries: [] });
          return byLayer.get(lid);
        };
        for (const it of st.items) get(it.layerId).items.push(it);
        for (const ov of Object.values(st.countries)) get(ov.layerId).countries.push(ov);
      }
      return byLayer.get(layerId) || { items: [], countries: [] };
    },
    // SPEC-v31 4: bu profilin bu katmanda gordugu ogelerin panel sirasi (Map id -> 0..k-1) ya da null (gorunenlerin
    // hicbirinde listOrder yok). Yama basina profil ve katman icin bir kez hesaplanir (viewerPatch onbellegi).
    // Duzeltme 2: hic alani olmayan katman profil basina suzulmez (B2); gorunen sira dizi sirasiyla ayniysa alan gitmez (B1,
    // filterStateFor ile ayni kural)
    listRanks(profile, layerId) {
      if (!idx.sortedLayer(layerId)) return null;
      const layer = idx.layer(layerId);
      const seen = idx.content(layerId).items.filter((it) => canSeeEntity(profile, it, layer));
      const ranks = listOrderRanks(seen, { onlyMoved: true });
      return ranks.size ? ranks : null;
    },
    sortedLayer(layerId) {
      if (!sortedLayers) {
        sortedLayers = new Set();
        for (const it of st.items) if (hasListOrder(it)) sortedLayers.add(it.layerId);
      }
      return sortedLayers.has(layerId);
    },
    pos(id) {
      if (!itemPos) itemPos = new Map(st.items.map((it, i) => [it.id, i]));
      return itemPos.get(id);
    },
    // Bu profil katmani nasil gorur? null = hic
    layerView(profile, layerId) {
      const layer = idx.layer(layerId);
      if (!layer) return null;
      if (isAdmin(profile)) return layer;
      const c = idx.content(layerId);
      const has = c.items.some((it) => canSeeEntity(profile, it, layer))
        || c.countries.some((ov) => canSeeEntity(profile, ov, layer));
      return viewOfLayer(profile, layer, has);
    },
  };
  return idx;
}

function emptyPatch(rev) { return { rev }; }

// Veri klasorunun kilidi baska bir sunucuya gecince Kriz Masasina giden uyari (S son tur). Istemci bunu
// session.lockLost olarak gorur: tam durumda ve { session: { lockLost } } yamasinda (rev'siz, savedAt gibi).
// lost: server/lock.js lostInfo() ({ at, pid, host, port, addr })
export function lockLostWarning(lost = {}) {
  const port = Number.isInteger(lost.port) && lost.port > 0 ? lost.port : 0;
  const host = typeof lost.host === 'string' ? lost.host.slice(0, 120) : '';
  const where = host && port ? `${host}, port ${port}` : host || (port ? `port ${port}` : '');
  return {
    at: Number.isFinite(lost.at) ? lost.at : Date.now(),
    host,
    port,
    message: 'Bu sunucu artık veri klasörünün sahibi değil: aynı klasörü başka bir Zorby Map sunucusu açtı. '
      + 'Bu pencerede yapılan değişiklikler artık diske kaydedilmiyor. Diğer sunucuyu kullanın ya da bu sunucuyu kapatıp yeniden başlatın.'
      + (where ? ` Diğer sunucu: ${where}.` : ''),
    messageEn: 'This server no longer owns the data folder: another Zorby Map server opened the same folder. '
      + 'Changes made in this window are no longer saved to disk. Use the other server, or close this server and start it again.'
      + (where ? ` Other server: ${where}.` : ''),
  };
}

// Delegeye giden sira numarasi: oturum rev'i yerine profilin kendi sayaci (view.rev). Yalniz o profile giden
// yamalarda artar; gormedigi Kriz Masasi islemlerinin sayisi ve zamani boylece sizmaz (denetim A-4). Ayni profilin
// soketleri ayni seyi gorur ve ayni paketi alir (genel denetim O-5), sayac da bu yuzden profil basinadir.
function nextViewerRev(view) {
  view.rev = (Number.isFinite(view.rev) ? view.rev : 0) + 1;
  return view.rev;
}

// Duzenleme izinli delegenin op sikligi (genel denetim O-1): giris (jeton) basina OP_RATE_WINDOW_MS'de en fazla OP_RATE_MAX op.
// Kriz Masasina gevsek sinir ADMIN_OP_RATE_MAX (gece denetimi Y-1: giris istemeyen komite acmada acan kisi Kriz Masasi);
// elle calisan bir masa bunun cok altinda kalir. Kriz Masasi siniri oturum basina, butun admin profilleri toplam.
export const OP_RATE_WINDOW_MS = 10000;
export const OP_RATE_MAX = 50;
export const ADMIN_OP_RATE_MAX = 600;

// Soket el sikismasi (gece denetimi 6 / yayin O-2): engine.io baglantisi acilmadan once jeton denetlenir; jetonsuz ya
// da gecersiz jetonlu istek tek bir cerceve bile gonderemez (eskiden 25 MB'lik paket jeton denetiminden once
// ayristiriliyordu). Istemci jetonu baglanti sorgusunda SOCKET_TOKEN_PARAM ('zt') ile gonderir (auth.token'a ek; io.use
// yine denetler). Gece dogrulamasi D-1: ad once 't' idi, ama engine.io istemcisi polling isteklerinde 't'yi kendi zaman
// damgasina yazar ve jetonu ezer (polling her zaman 403). 't' artik jeton sayilmaz.
// enabled false: yalniz gelistirme denemesi icin (ZORBY_SOCKET_AUTH=0), sorgu jetonu istenmez.
export const SOCKET_TOKEN_PARAM = 'zt';
// Ogle turu D-4: jeton basina el sikisma sikligi. Her el sikismada sunucu tam durum gonderir; ayni jetonla art arda
// baglanan istemci (ya da betik) bunu dakikada en fazla SOCKET_CONNECT_MAX kez alir. Sayac jeton ozetiyle (sha256)
// tutulur, yalniz gecerli jetonun kabul edilen el sikismasi sayilir (rastgele jetonlar tabloyu doldurmaz). Engine.io
// allowRequest'i yalniz yeni baglantida cagirir (sid'li polling istegi ve websocket yukseltmesi sayilmaz). Sinir
// asilinca istek 403 alir; istemci (public/js/api.js) bunu ag hatasi gibi gorur, /api/auth/check 200 doner ve
// socket.io kendi geri cekilmeli dongusuyle yeniden dener: pencere bitince baglanir. Ret metninde "auth" GECMEZ
// (istemci connect_error'da /auth/i gorurse oturumu kapatir).
export const SOCKET_CONNECT_MAX = 30;
export const SOCKET_CONNECT_WINDOW_MS = 60 * 1000;
const SOCKET_CONNECT_KEYS_MAX = 20000;
export const SOCKET_CONNECT_LIMITED = 'Çok sık yeniden bağlanıldı; bağlantı biraz sonra kendiliğinden yeniden denenecek / Reconnecting too often; the connection will be retried shortly';
// SPEC-v9 3: db.resolveToken bellekten cikarilmis komitenin jetonunu da cozer (komite yeniden yuklenir)
const lookupToken = (db, token) => (typeof db.resolveToken === 'function' ? db.resolveToken(token) : resolveToken(db.all(), token));
// blocked(jetonOzeti): SPEC-v18 4 tekrar bekletmesi (server/event-limit.js isBlocked); ayni ret metni
export function socketAllowRequest(db, {
  enabled = true, max = SOCKET_CONNECT_MAX, windowMs = SOCKET_CONNECT_WINDOW_MS, now = monoNow, blocked = null,
} = {}) {
  const windows = new Map(); // jeton ozeti -> { start, count }
  const tidy = (t) => {
    for (const [k, w] of windows) if (t - w.start >= windowMs) windows.delete(k);
    // Hepsi taze ise en eskisi duser (tablo yalniz gecerli jetonlarla dolabilir; sinir bellek icin)
    while (windows.size >= SOCKET_CONNECT_KEYS_MAX) windows.delete(windows.keys().next().value);
  };
  return (req, callback) => {
    if (!enabled) { callback(null, true); return; }
    let token = null;
    try {
      const q = new URL(req.url || '/', 'http://x').searchParams;
      token = q.get(SOCKET_TOKEN_PARAM);
    } catch { token = null; }
    const key = typeof token === 'string' && token.length >= 20 && token.length <= 200 ? hashToken(token) : '';
    const t = now();
    let w = key ? windows.get(key) : null;
    if (w && t - w.start >= windowMs) { windows.delete(key); w = null; }
    if (w && w.count >= max) { callback(SOCKET_CONNECT_LIMITED, false); return; }
    if (key && typeof blocked === 'function' && blocked(key)) { callback(SOCKET_CONNECT_LIMITED, false); return; }
    if (key && lookupToken(db, token)) {
      if (!w) {
        if (windows.size >= SOCKET_CONNECT_KEYS_MAX) tidy(t);
        w = { start: t, count: 0 };
        windows.set(key, w);
      }
      w.count++;
      callback(null, true);
      return;
    }
    callback('auth: Oturum geçersiz ya da süresi dolmuş, lütfen yeniden giriş yapın / The session is invalid or has expired, please sign in again', false);
  };
}
const opWindows = new Map(); // "<oturum>:<profil>" ya da "<oturum>:*admin" -> { start, count }
const OP_WINDOWS_MAX = 5000;
// SPEC-v13 G-4: reddedilen op'lar profilin ortak butcesini tuketmez; soket basina ayri sayilir (OP_RATE_WINDOW_MS'de
// SOCKET_REJECT_MAX). Asan soketin op'lari pencere bitene kadar reddedilir; takim arkadasinin soketi etkilenmez.
export const SOCKET_REJECT_MAX = 30;
// v13 duzeltme RS-4: ayni jetonun butun soketlerinde islenen ret toplami da sayilir (yeni soket ya da yeniden baglanma
// sayaci sifirlamaz). Tavan soket tavaninin iki kati: bir sekmesi tavana dayanan kisinin ikinci sekmesi calismaya devam
// eder (G-4), ama alti sekmeyle alti kat butce acilamaz. Sayac reddinin kendisi bu toplama eklenmez.
export const TOKEN_REJECT_MAX = 2 * SOCKET_REJECT_MAX;
const tokenRejects = new Map(); // "<oturum>:<jeton ozeti>" -> { start, count }

// SPEC-v13 G-1 / I-3: eszamanli soket tavani. Jeton basina 6 (bir kisinin birkac sekmesi), profil basina 120 (bir tarafin
// hesabini paylasan 30-40 delege, kisi basina telefon ve bilgisayar; v13 kapanis: 60 bu ekibe yetmiyordu), komite ve ag
// cifti basina 300 (ayni okul agindan ya da tunelin ortak cikisindan bu komiteye giren 30-40 delege ve sekmeleri). Uc
// deger de ortam degiskeniyle ayarlanir (README "Ortam degiskenleri"; ZORBY_SOCKETS_PER_IP adi korunur).
// 22 Kasim 2026 karari (G-3): ag tavani eskiden butun komitelere ortakti (anahtar i:<ip>); kendi komitesini acan biri
// ayni agdaki baska komitelerin delegelerini haritadan disarida birakabiliyordu. Anahtar artik i:<komite>|<ip>.
// Duzeltme 1. gecis (S-1): ayni adresin (IPv4 adresi ya da IPv6 /64) butun komitelerdeki toplamina yigin butcesinden
// turetilen yuksek bir tavan (anahtar a:<ag>). Sunucu geneline ortak tavan YOK (onu herkes doldurabilirdi); bu tavan
// yalniz o adresi durdurur. Varsayilan: eski nesil yigin tavaninin dortte biri / soket basina 15 KB (olculen 14,2 KB):
// Fly (512 MB) 8.738, Docker (768 MB) 13.107. Mesru en buyuk okul kullanimi (saatte acilabilen 20 komite x 300 = 6.000)
// sigar; tek adres bu tavana ulasmak icin 29'dan fazla komite acmali (yayinda kurulum anahtariyla) ve iki adres
// birlikte bile yiginin yarisini doldurmaz. Olcum ve gerekce: docs/denetim/kod-soket-2026-11-22/duzeltme.md
// 14 Aralik 2026 karari (kullanici): bir tarafa girebilecek kisi sayisinda sinir YOK; 50 ya da 100 delege ayni taraf
// girisini kullanir. Profil tavani varsayilan olarak kapali (Infinity; ZORBY_SOCKETS_PER_PROFILE yazilirsa o gecerli).
// Komite + ag tavani da varsayilan olarak ag toplamina esit (ipTotalCapFor): bir salondaki butun delegeler tek ortak
// adresten gelir, 300 ust uste bir komitede birkac kalabalik tarafi disarida birakiyordu. Bellek sigortasi ag toplami
// (a:<ag>) olarak kalir. SOCKETS_PER_IP ag toplaminin alt siniri.
export const SOCKETS_PER_TOKEN = 6;
export const SOCKETS_PER_PROFILE = Infinity;
export const SOCKETS_PER_IP = 300;
export const SOCKET_BYTES_ESTIMATE = 15 * 1024;
// Yigin butcesi (bayt): NODE_OPTIONS ya da komut satirindaki --max-old-space-size (Dockerfile ve deploy/fly.toml boyle
// verir); yoksa V8'in yigin tavani. V8 tavanindan buyuk olamaz.
export function heapBudgetBytes({
  execArgv = process.execArgv, nodeOptions = process.env.NODE_OPTIONS || '', heapLimit = v8.getHeapStatistics().heap_size_limit,
} = {}) {
  let mb = 0;
  for (const a of [...String(nodeOptions).split(/\s+/), ...(execArgv || [])]) {
    const m = /^--max[-_]old[-_]space[-_]size=(\d+)$/.exec(String(a));
    if (m) mb = Number(m[1]);
  }
  const flag = mb > 0 ? mb * 1024 * 1024 : Infinity;
  return Math.min(flag, Number(heapLimit) > 0 ? Number(heapLimit) : flag);
}
export function ipTotalCapFor(budgetBytes) {
  return Math.max(SOCKETS_PER_IP, Math.floor(Number(budgetBytes) / 4 / SOCKET_BYTES_ESTIMATE) || 0);
}
// Tavana takilan istemci bu kadar bekleyip yeniden dener (public/js/api.js her denemede bekleme suresini buyutur)
export const SOCKET_LIMIT_RETRY_MS = 15000;
export function socketCapsFromEnv(env = process.env) {
  const num = (v, d) => {
    const raw = String(v ?? '').trim();
    const n = Number(raw);
    return raw && Number.isInteger(n) && n >= 1 ? n : d;
  };
  const netCap = ipTotalCapFor(heapBudgetBytes());
  return {
    perToken: num(env.ZORBY_SOCKETS_PER_TOKEN, SOCKETS_PER_TOKEN),
    perProfile: num(env.ZORBY_SOCKETS_PER_PROFILE, SOCKETS_PER_PROFILE),
    perIp: num(env.ZORBY_SOCKETS_PER_IP, netCap),
    perIpTotal: num(env.ZORBY_SOCKETS_PER_IP_TOTAL, netCap),
  };
}
// Ret metni "auth" kelimesini TASIMAZ: istemci connect_error'da /auth/i gorurse oturumu kapatir. Istemci data.code
// 'socketLimit' gorunce bildirimi gosterir, oturumu kapatmaz ve beklemeyle yeniden dener.
export function socketLimitError(scope, max) {
  const texts = {
    token: [`Bu girişle çok fazla pencere açık (en fazla ${max}). Fazla sekmeleri kapatın; bağlantı biraz sonra kendiliğinden yeniden denenecek.`,
      `Too many windows are open with this sign-in (at most ${max}). Close extra tabs; the connection will be retried shortly by itself.`],
    profile: [`Bu hesapla aynı anda çok fazla bağlantı açık (en fazla ${max}). Bağlantı biraz sonra kendiliğinden yeniden denenecek.`,
      `Too many connections are open with this account at once (at most ${max}). The connection will be retried shortly by itself.`],
    ip: [`Bu komitede bu ağdan aynı anda çok fazla bağlantı açık (en fazla ${max}). Bağlantı biraz sonra kendiliğinden yeniden denenecek.`,
      `Too many connections are open in this committee from this network at once (at most ${max}). The connection will be retried shortly by itself.`],
    ipTotal: [`Bu ağdan sunucudaki bütün komitelere aynı anda çok fazla bağlantı açık (en fazla ${max}). Bağlantı biraz sonra kendiliğinden yeniden denenecek.`,
      `Too many connections are open from this network to all committees on this server at once (at most ${max}). The connection will be retried shortly by itself.`],
  };
  const [tr, en] = texts[scope] || texts.token;
  const err = new Error(`${tr} / ${en}`);
  err.data = { code: 'socketLimit', scope, max, error: tr, errorEn: en, retryMs: SOCKET_LIMIT_RETRY_MS };
  return err;
}
// Suzulmus tam durum onbellegi (SPEC-v13 G-1 / I-3): komite basina en cok bu kadar profil kaydi
export const STATE_CACHE_MAX = 8;

// Profilin yayin odasi: profil kimligi ice aktarilan iki oturumda ayni olabilir, oda adi oturumu da tasir
const roomOf = (sid, profileId) => `p:${sid}:${profileId}`;

// Kriz turu dosyalari (SPEC-v7 1): on adimi olan op'lar ve icerik yazimi icin deneme sayisi (yazim sirasinda harita
// degisirse icerik taze durumla yeniden yazilir)
// SPEC-v16 6: prepared:publish istege bagli tur kaydi icin (on adim yalniz paket saveRound iken dosya yazar)
const ROUND_KINDS = new Set(['snapshot:create', 'snapshot:restore', 'snapshot:list', 'backup:restore', 'snapshot:compare', 'prepared:publish']);
const ROUND_WRITE_TRIES = 4;

// Arsivlenen ya da silinen komitenin soketlerine giden iki dilli neden (SPEC-v7 2)
export const SESSION_CLOSED = {
  archive: {
    reason: 'Komite Kriz Masası tarafından arşivlendi. Kriz Masası giriş ekranındaki "Arşivdeki komiteyi aç" ile geri getirebilir.',
    reasonEn: 'The committee was archived by the Crisis Staff. The Crisis Staff can bring it back with "Open an archived committee" on the start screen.',
  },
  delete: {
    reason: 'Komite Kriz Masası tarafından silindi.',
    reasonEn: 'The committee was deleted by the Crisis Staff.',
  },
};
// Ayni jetonla baska bir sekmede (ya da ayni cihazda) cikis yapilinca bagli soketlere giden neden
export const SIGNED_OUT = {
  reason: 'Bu girişten çıkış yapıldı (başka bir sekmede ya da pencerede).',
  reasonEn: 'This sign-in was signed out (in another tab or window).',
};
const isPlainObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function addUpsert(patch, key, value) {
  if (!patch[key]) patch[key] = { upsert: [], remove: [] };
  patch[key].upsert.push(value);
}
function addRemove(patch, key, id) {
  if (!patch[key]) patch[key] = { upsert: [], remove: [] };
  patch[key].remove.push(id);
}

// v49 D-2: listenin ortasina giren oge (gizlenip acilan, silinip geri gelen) acik ekranlarda da eski yerine konur. Cizim sirasi ve panel
// dizi sirasindan gelir; istemci yeni ogeyi sona eklerdi. items.after: { oge: kendinden onceki GORUNEN oge | '' (en basta) }. Sona
// giren oge icin hicbir sey yazilmaz (ardinda yalniz gizli oge varsa da: varligi anlasilmasin). idx: islemden sonraki dizin;
// fresh: izleyicinin yeni gordukleri; sees(oge): izleyici goruyor mu. Liste bastan sona taranmaz: sondan ilk eski gorunen, sonra her yeni
// ogeden geriye ilk gorunen aranir
function placeFresh(p, idx, fresh, sees) {
  if (!fresh.size) return;
  const list = idx.st.items;
  let last = list.length - 1;
  while (last >= 0 && (fresh.has(list[last].id) || !sees(list[last]))) last--;
  const after = {};
  for (const id of fresh) {
    let i = idx.pos(id);
    if (i > last) continue;
    do i--; while (i >= 0 && !fresh.has(list[i].id) && !sees(list[i]));
    after[id] = i < 0 ? '' : list[i].id;
  }
  if (Object.keys(after).length) p.items.after = after;
  // yeni girenler dizi sirasiyla gider: komsusu kendinden once yerlesir, sona girenler dogru dizilir
  const at = (x) => (fresh.has(x.id) ? idx.pos(x.id) : -1);
  if (fresh.size > 1) p.items.upsert.sort((a, b) => at(a) - at(b));
}

// Admin yamasi: degisen her sey ham haliyle
function adminPatch(session, before, after, res) {
  const p = emptyPatch(session.rev);
  const { changed } = res;
  for (const id of changed.items) {
    const it = after.item(id);
    if (it) addUpsert(p, 'items', it); else if (before.item(id)) addRemove(p, 'items', id);
  }
  placeFresh(p, after, new Set([...changed.items].filter((id) => after.item(id) && !before.item(id))), () => true);
  for (const id of changed.layers) {
    const l = after.layer(id);
    if (l) addUpsert(p, 'layers', l); else if (before.layer(id)) addRemove(p, 'layers', id);
  }
  for (const code of changed.countries) {
    const ov = after.country(code);
    if (ov) addUpsert(p, 'countries', ov); else if (before.country(code)) addRemove(p, 'countries', code);
  }
  if (changed.profiles.size) {
    const byId = new Map(session.profiles.map((x) => [x.id, x]));
    for (const id of changed.profiles) {
      const pr = byId.get(id);
      if (pr) addUpsert(p, 'profiles', publicProfile(pr)); else addRemove(p, 'profiles', id);
    }
  }
  for (const id of changed.groups) {
    const g = after.group(id);
    if (g) addUpsert(p, 'groups', g); else addRemove(p, 'groups', id);
  }
  for (const id of changed.palette) {
    const c = after.paletteEntry(id);
    if (c) addUpsert(p, 'palette', c); else if (before.paletteEntry(id)) addRemove(p, 'palette', id);
  }
  for (const id of changed.factions) {
    const f = after.faction(id);
    if (f) addUpsert(p, 'factions', f); else if (before.faction(id)) addRemove(p, 'factions', id);
  }
  for (const id of changed.unitTypes) {
    const u = after.unitType(id);
    if (u) addUpsert(p, 'unitTypes', withCatalogName(u)); else if (before.unitType(id)) addRemove(p, 'unitTypes', id);
  }
  for (const id of changed.battles) {
    const b = after.battle(id);
    if (b) addUpsert(p, 'battles', b); else if (before.battle(id)) addRemove(p, 'battles', id);
  }
  for (const id of changed.bulletins || []) {
    const b = after.bulletin(id);
    if (b) addUpsert(p, 'bulletins', b); else if (before.bulletin(id)) addRemove(p, 'bulletins', id);
  }
  for (const id of changed.lastSeen || []) {
    const m = after.lastSeen(id);
    if (m) addUpsert(p, 'lastSeen', m); else if (before.lastSeen(id)) addRemove(p, 'lastSeen', id);
  }
  for (const id of changed.govs || []) {
    const g = after.gov(id);
    if (g) addGov(p, before.gov(id) && deskGov(before.gov(id)), deskGov(g)); else if (before.gov(id)) addRemove(p, 'govs', id);
  }
  if (changed.relations) p.relations = session.relations;
  if (changed.balance) p.balance = normalizeBalance(session.balance);
  if (changed.session) p.session = sessionMeta(session, { admin: true });
  // SPEC-v14 2.2: yalniz geri sayim degisti; istemci bu yamayi meta sayar (harita ve paneller yeniden cizilmez)
  else if (changed.timer) p.session = { timer: session.timer || null };
  // SPEC-v15 5: kayitli gorunumler yalniz Kriz Masasina gider (viewerPatch bu bayraga hic bakmaz); istemci meta sayar
  if (changed.views) p.session = { ...(p.session || {}), views: Array.isArray(session.views) ? session.views : [] };
  // SPEC-v16 6: hazir guncellemeler ayni kalipla, yalniz Kriz Masasina (viewerPatch bu bayraga hic bakmaz)
  if (changed.prepared) p.session = { ...(p.session || {}), prepared: Array.isArray(session.prepared) ? session.prepared : [] };
  if (res.log) p.log = [res.log];
  return p;
}

// SPEC-v31 4: profilin tam durumda aldigi panel sirasi (zaten 0..k-1): katman -> Map(id -> sira)
function listOrderMemo(items) {
  const out = new Map();
  for (const it of items) {
    if (!Number.isFinite(it.listOrder)) continue;
    if (!out.has(it.layerId)) out.set(it.layerId, new Map());
    out.get(it.layerId).set(it.id, it.listOrder);
  }
  return out;
}

// Soketin son aldigi kume (renk etiketi ya da katman): id -> JSON
function jsonMemo(list) {
  return new Map(list.map((c) => [c.id, JSON.stringify(c)]));
}

// Delegeye gidecek renk etiketi farki. Oge gorunurlugu degisince de kume degisebilir; bu yuzden
// sonraki kume her yamada hesaplanir ve profilin onceki aldigiyla (view.palette) karsilastirilir.
function paletteDiff(p, profile, after, view) {
  const prev = view.palette || new Map();
  const st = after.st;
  if (!(st.palette && st.palette.length) && !prev.size) return false;
  // order delegenin gordugu kumeye gore yeniden numaralanir (filterStateFor ile ayni kural, denetim A-5)
  const next = renumberOrder(after.paletteFor(profile));
  const memo = jsonMemo(next);
  let any = false;
  for (const c of next) {
    if (prev.get(c.id) !== memo.get(c.id)) { addUpsert(p, 'palette', c); any = true; }
  }
  for (const id of prev.keys()) {
    if (!memo.has(id)) { addRemove(p, 'palette', id); any = true; }
  }
  view.palette = memo;
  return any;
}

// Delegeye gidecek katman farki. Gorunen katman kumesi ve sirasi (0..n-1, renumberOrder) her seferinde
// yeniden kurulur ve profilin son aldigiyla karsilastirilir: yalniz gercekten degisen katman gider, gizli
// bir katmanin eklenmesi/siralanmasi gorunenlerin order'ini oynatmaz.
function layerDiff(p, profile, after, view) {
  const prev = view.layers || new Map();
  const visible = [];
  for (const l of after.st.layers) {
    const v = after.layerView(profile, l.id);
    if (v) visible.push(v);
  }
  const next = renumberOrder(visible);
  const memo = jsonMemo(next);
  let any = false;
  for (const l of next) {
    if (prev.get(l.id) !== memo.get(l.id)) { addUpsert(p, 'layers', l); any = true; }
  }
  for (const id of prev.keys()) {
    if (!memo.has(id)) { addRemove(p, 'layers', id); any = true; }
  }
  view.layers = memo;
  return any;
}

// SPEC-v25 5.4e: delegenin komutanlik agaci farki. Agac ogelerden ayri bir listedir; taraf girisi, kabine, gorunurluk ya da
// gizli bir ara komutanlik degisince de yalniz SONUC degistiyse gider. Oturumda hic komutanlik yoksa ve hatirlanan kume bossa
// hesap atlanir.
function commandsDiff(p, profile, after, view) {
  const prev = view.commands || new Map();
  const parts = after.commandParts();
  if (!parts && !prev.size) return false;
  const next = parts ? commandView(after.st, profile, parts) : [];
  const memo = jsonMemo(next);
  let any = false;
  for (const c of next) {
    if (prev.get(c.id) !== memo.get(c.id)) { addUpsert(p, 'commands', c); any = true; }
  }
  for (const id of prev.keys()) {
    if (!memo.has(id)) { addRemove(p, 'commands', id); any = true; }
  }
  view.commands = memo;
  return any;
}

// Delege/gozlemci yamasi: her varlik icin onceki ve sonraki gorunurluk karsilastirilir.
// view: profilin son aldigi katman/renk etiketi kumesi ve sira sayaci (attachRealtime viewOf)
function viewerPatch(session, profile, before, after, res, view) {
  const p = {};
  const { changed } = res;
  let any = false;
  const layerCandidates = new Set(changed.layers);
  // Istihbarat sirri op boyunca degismez: once ve sonra ayni tahmini sayi kurulur (SPEC-v6 3)
  const salt = intelSaltOf(session);

  // SPEC-v31 4: panel sirasi (listOrder) profilin gordugu ogeler arasinda 0..k-1. Ham deger kopyada yok (redactEntity); once
  // gorunen ya da sonra gorunen degisen ogelerin katmanlari icin numaralar yeniden kurulur ve profilin son aldigiyla
  // (view.listOrder: katman -> Map(id -> sira)) karsilastirilir. Gizli ogenin eklenmesi, siralanmasi ya da silinmesi
  // gorunenlerin numarasini degistirmez: o katman hic hesaplanmaz ya da sonuc aynidir, yama gitmez.
  // Duzeltme 2 B2: numaralar yalniz gorunen kumeyi ya da sirayi degistirebilecek ogenin katmaninda yeniden kurulur. Gorunur
  // kalip katmani, listOrder'i ve dizideki yeri ayni kalan oge (or. baslik degisikligi) sirayi degistiremez: o katmanin
  // numarasi profilin son aldigidir. Iki ucta da hic alani olmayan katman zaten profil basina suzulmez (listRanks).
  // SPEC-v35 1.5: tesisin delege kopyasi sahibin kartina (delegasyon) ve devlet sahibinin gorunurlugune bagli: kart ya da devlet
  // ogesi degisince o sahibin tesisleri de aday olur
  const itemIds = new Set(changed.items);
  // SPEC-v44 1.5: kusatmada eriyen ikonun delege kopyasi ayni kalir; yuz profil ve yuzlerce ikonda bosuna kurulmasin
  if (res.quiet) for (const id of res.quiet) itemIds.delete(id);
  for (const owner of [...(changed.govs || []), ...changed.items]) {
    for (const iid of before.econOwnedBy(owner)) itemIds.add(iid);
    for (const iid of after.econOwnedBy(owner)) itemIds.add(iid);
  }
  // SPEC-v41 4.5: isgal ya da abluka altindaki (ya da oyle olan) tesislerin durumu birliklerle degisir
  const shift = worldShift(before, after, res);
  for (const iid of shift.items) itemIds.add(iid);
  // SPEC-v44 1.7: tarafin girisleri degisince numarali birlik adlarinin delege kopyasi da degisir
  for (const fid of changed.factions) {
    const [o, n] = [before.faction(fid), after.faction(fid)];
    if (o && n && o.parties !== n.parties) for (const it of after.st.items) if (it.cover && it.factionId === fid) itemIds.add(it.id);
  }
  const econB = before.econFor(profile);
  const econA = after.econFor(profile);
  // SPEC-v44 2.5: giris bir tarafa baglanir ya da ayrilirsa o tarafin gordugu ikonlarinda "sizin" isareti degisir
  for (const fid of changed.factions || []) {
    if (econB.ours(profile, fid) !== econA.ours(profile, fid)) for (const it of after.st.items) if (it.factionId === fid) itemIds.add(it.id);
  }
  const seen = new Map();
  const orderLayers = new Set();
  const sorted = (lid) => before.sortedLayer(lid) || after.sortedLayer(lid);
  const sameSpot = (o, n) => o.layerId === n.layerId && (!sorted(o.layerId) || (hasListOrder(o) === hasListOrder(n)
    && (!hasListOrder(o) || o.listOrder === n.listOrder) && before.pos(o.id) === after.pos(n.id)));
  for (const id of itemIds) {
    const o = before.item(id);
    const n = after.item(id);
    const so = !!o && canSeeEntity(profile, o, before.layer(o.layerId));
    const sn = !!n && canSeeEntity(profile, n, after.layer(n.layerId));
    seen.set(id, [o, n, so, sn]);
    if (so && sn && sameSpot(o, n)) continue;
    if (so && sorted(o.layerId)) orderLayers.add(o.layerId);
    if (sn && sorted(n.layerId)) orderLayers.add(n.layerId);
  }
  const sentCache = new Map();
  const sentOrder = (layerId) => {
    if (view.listOrder) return view.listOrder.get(layerId) || null;
    if (!sentCache.has(layerId)) sentCache.set(layerId, before.listRanks(profile, layerId));
    return sentCache.get(layerId);
  };
  const nextOrder = new Map();
  for (const lid of orderLayers) nextOrder.set(lid, after.listRanks(profile, lid));
  const nextOf = (lid) => (orderLayers.has(lid) ? nextOrder.get(lid) : sentOrder(lid));
  const withRank = (v, ranks) => (v && ranks && ranks.has(v.id) ? { ...v, listOrder: ranks.get(v.id) } : v);

  const fresh = new Set();
  for (const id of itemIds) {
    const [o, n, so, sn] = seen.get(id);
    if (sn && !so) fresh.add(id);
    // Yalniz panel sirasi degisti (item:reorder): kopya karsilastirmasi yerine numaraya bakilir (2.000 ogede 40 profil)
    // (ayni nesne ya da ayni numara: oge disindaki bir sey, or. birlik turu, kopyayi degistirmis olabilir; tam yoldan gecer)
    if (so && sn && o !== n && o.listOrder !== n.listOrder && onlyListOrderDiffers(o, n)) {
      const next = nextOf(n.layerId);
      const was = sentOrder(o.layerId);
      if ((was ? was.get(id) : undefined) === (next ? next.get(id) : undefined)) continue;
      addUpsert(p, 'items', withRank(viewOfItem(profile, n, after.layer(n.layerId), after.st.unitTypes, salt, econA), next));
      any = true;
      continue;
    }
    const ov = so ? withRank(viewOfItem(profile, o, before.layer(o.layerId), before.st.unitTypes, salt, econB), sentOrder(o.layerId)) : null;
    const nv = sn ? withRank(viewOfItem(profile, n, after.layer(n.layerId), after.st.unitTypes, salt, econA), nextOf(n.layerId)) : null;
    // Yalniz Kriz Masasinin alanlari (faction, gizli birlik listesi) degistiyse delegenin kopyasi birebir aynidir:
    // yama (ve rev artisi) gitmez, "masada bir sey hazirlaniyor" bilgisi sizmaz
    if (ov && nv && JSON.stringify(ov) === JSON.stringify(nv)) continue;
    // Inceleme GV-8: ikonu yalniz istihbarat acilisiyla goren taraf aciklamayi ve gorseli almaz; Kriz Masasi o gizli
    // alanlari duzenleyince bu tarafin kopyasinda degisen tek sey updatedAt olur. O yama da gitmez: "Kriz Masasi bu
    // ikonda su an bir sey yazdi" bilgisi ve zamani sizmasin (taze baglanti zaten o anki updatedAt'i alir).
    if (ov && nv && seesOnlyByIntel(profile, n, after.layer(n.layerId))
      && JSON.stringify({ ...ov, updatedAt: 0 }) === JSON.stringify({ ...nv, updatedAt: 0 })) continue;
    if (nv) { addUpsert(p, 'items', nv); any = true; } else if (ov) { addRemove(p, 'items', id); any = true; }
    if (ov || nv) {
      if (o) layerCandidates.add(o.layerId);
      if (n) layerCandidates.add(n.layerId);
    }
  }
  // SPEC-v31 4: katmanda numarasi degisen ama kendisi degismeyen gorunen ogeler (or. ustundeki oge gizlendi) tam kopyasiyla
  // gider; numarasi ayni kalan gitmez. Profilin hatirlanan sirasi bu katmanlar icin tazelenir.
  for (const lid of orderLayers) {
    const prev = sentOrder(lid);
    const next = nextOrder.get(lid);
    const ids = new Set([...(prev ? prev.keys() : []), ...(next ? next.keys() : [])]);
    for (const iid of ids) {
      if (itemIds.has(iid)) continue;
      const was = prev ? prev.get(iid) : undefined;
      const now = next ? next.get(iid) : undefined;
      if (was === now) continue;
      const it = after.item(iid);
      if (!it || it.layerId !== lid) continue;
      const v = viewOfItem(profile, it, after.layer(lid), after.st.unitTypes, salt, econA);
      if (!v) continue;
      addUpsert(p, 'items', withRank(v, next));
      any = true;
    }
    // hatirlanan sira tam durumla kurulur (emitState); kurulmamissa (yalniz olcum) her seferinde onceki durumdan hesaplanir
    if (view.listOrder) { if (next) view.listOrder.set(lid, next); else view.listOrder.delete(lid); }
  }
  placeFresh(p, after, fresh, (it) => canSeeEntity(profile, it, after.layer(it.layerId)));
  // v29: sahibi degisen ogeye ait iller de aday (ogenin gorunurlugu ilin delege kopyasindaki sahip degerini belirler)
  const countryCandidates = new Set(changed.countries);
  for (const iid of changed.items) {
    for (const code of before.provincesOwnedBy(iid)) countryCandidates.add(code);
    for (const code of after.provincesOwnedBy(iid)) countryCandidates.add(code);
  }
  const seeItemBefore = { canSeeItem: (iid) => before.canSeeItem(profile, iid) };
  const seeItemAfter = { canSeeItem: (iid) => after.canSeeItem(profile, iid) };
  for (const code of countryCandidates) {
    const o = before.country(code);
    const n = after.country(code);
    const ov = o ? viewOfCountry(profile, o, before.layer(o.layerId), seeItemBefore) : null;
    const nv = n ? viewOfCountry(profile, n, after.layer(n.layerId), seeItemAfter) : null;
    // Yalniz Kriz Masasinin taslagi (pending, SPEC-v4 7) degistiyse delegenin kopyasi birebir aynidir:
    // yama (ve rev artisi) gitmez, "masada bir sey hazirlaniyor" bilgisi sizmaz
    if (ov && nv && JSON.stringify(ov) === JSON.stringify(nv)) continue;
    if (nv) { addUpsert(p, 'countries', nv); any = true; } else if (ov) { addRemove(p, 'countries', code); any = true; }
    if (ov || nv) {
      if (o) layerCandidates.add(o.layerId);
      if (n) layerCandidates.add(n.layerId);
    }
  }
  // Kriz bulteni (SPEC-v9 2.1): ogelerle ayni kural. Gorunur kaldi ve kopyasi ayni (yalniz gorunurluk listesi
  // degisti): hicbir sey gitmez; gorunur oldu ya da degisti: upsert; gorunmez oldu ya da silindi: remove.
  // SPEC-v15 6: aday kumesi changed.bulletins ile itemId'si changed.items icinde olan bultenlerin birlesimi (oge
  // gorunur ya da gizli olunca, silinince ya da geri gelince bulten ayni yamada yeniden hesaplanir). Oge bagi her
  // kopyada o anki gorunurlukle suzulur; kopya degismediyse yama gitmez (gizli ogeyi tasimak delegeye ileti yollamaz).
  const bulletinCandidates = new Set(changed.bulletins || []);
  if (changed.items && (changed.items.size || changed.items.length)) {
    for (const iid of changed.items) {
      for (const b of before.bulletinsByItem(iid)) bulletinCandidates.add(b.id);
      for (const b of after.bulletinsByItem(iid)) bulletinCandidates.add(b.id);
    }
  }
  const seeBefore = { canSeeItem: (iid) => before.canSeeItem(profile, iid) };
  const seeAfter = { canSeeItem: (iid) => after.canSeeItem(profile, iid) };
  for (const id of bulletinCandidates) {
    const o = before.bulletin(id);
    const n = after.bulletin(id);
    const ov = o ? viewOfBulletin(profile, o, seeBefore) : null;
    const nv = n ? viewOfBulletin(profile, n, seeAfter) : null;
    if (ov && nv && JSON.stringify(ov) === JSON.stringify(nv)) continue;
    if (nv) { addUpsert(p, 'bulletins', nv); any = true; } else if (ov) { addRemove(p, 'bulletins', id); any = true; }
  }
  // SPEC-v35 1.4: hukumet kartlari. Aday: degisen kartlar ve devlet karti olan degisen ogeler (devletin gorunurlugu kartin
  // gidip gitmedigini belirler). Kopya ayniysa (or. yalniz gizli bolum degisti) yama gitmez.
  const govCandidates = new Set(changed.govs || []);
  for (const iid of changed.items) {
    if (before.gov(iid) || after.gov(iid)) govCandidates.add(iid);
    // SPEC-v36 3: degisen ya da silinen ikonun onceki ve sonraki bagli ulkesi (etki ve gelir carpani karti degistirebilir). Etkisiz
    // degisiklikte (konum) kopya ayni kalir, yama gitmez.
    for (const it of [before.item(iid), after.item(iid)]) {
      const owner = it && it.economy && typeof it.economy.owner === 'string' ? it.economy.owner : '';
      if (owner) govCandidates.add(owner);
    }
    // duzeltme A-3: dis iliskisinde bu devleti anan kart (devlet gorunur ya da gizli olunca kimlik acilir ya da gizlenir)
    for (const key of before.govsRelating(iid)) govCandidates.add(key);
    for (const key of after.govsRelating(iid)) govCandidates.add(key);
  }
  // SPEC-v39 9.3: kur ya da oyun tarihi degisince (fx:update, tohumlama, geri al, tarih) bagli kartlarin delege kopyasi yeniden uretilir
  for (const id of fxGovCandidates(before, after, res)) govCandidates.add(id);
  // SPEC-v41: isgal, ordu, yaptirim, anlasma ya da alacagi degisen ulkeler (kart ve ikon degismese de etkin deger degisir)
  for (const id of shift.govs) govCandidates.add(id);
  for (const id of govCandidates) {
    const o = before.gov(id);
    const n = after.gov(id);
    const ov = o ? viewOfGov(profile, o, econB) : null;
    const nv = n ? viewOfGov(profile, n, econA) : null;
    if (ov && nv && !econMoved(ov, nv) && govText(ov) === govText(nv)) continue;
    if (nv) { addGov(p, ov, nv); any = true; } else if (ov) { addRemove(p, 'govs', id); any = true; }
  }
  // v19 son bilinen konum: yalniz sahibi olunan isaret gider. Sahiplik ya da icerik degismediyse yama yok; sahipligi
  // biten (kimlik isaretten cikti) ya da silinen isaret remove.
  for (const id of changed.lastSeen || []) {
    const o = before.lastSeen(id);
    const n = after.lastSeen(id);
    const ov = o ? viewOfLastSeen(profile, o) : null;
    const nv = n ? viewOfLastSeen(profile, n) : null;
    if (ov && nv && JSON.stringify(ov) === JSON.stringify(nv)) continue;
    if (nv) { addUpsert(p, 'lastSeen', nv); any = true; } else if (ov) { addRemove(p, 'lastSeen', id); any = true; }
  }
  // Katman kumesi ancak bir katman ya da gorunen/gorunmez olan bir varlik degisince degisebilir
  if (layerCandidates.size && layerDiff(p, profile, after, view)) any = true;
  const mine = new Set(profile.groupIds || []);
  for (const gid of changed.groups) {
    if (!mine.has(gid)) continue;
    const g = after.group(gid);
    if (g) addUpsert(p, 'groups', g); else addRemove(p, 'groups', gid);
    any = true;
  }
  // 1. gecis G-1: oturum degisti ama delegenin suzulmus kopyasi ayni (or. yalniz admin kipli il ayari): yama yok
  const sessionSame = changed.session && typeof before.st.viewerMeta === 'string' && before.st.viewerMeta === viewerMetaKey(session);
  // SPEC-v40 5: kur satirlari izleyicinin gordugu kartlara baglidir: gizli devlet ya da gizli borc acilinca (oturum degismese de)
  // satir ayni yamada gelir, gizlenince ayni yamada duser; yalniz gizli yerde kullanilan satir degisince ileti yok.
  // Yalniz ikon degistiyse ve hicbiri devlet degilse uc liste de aynidir (SPEC-v46 O3)
  const still = onlyItems(changed) && ![...changed.items].some((id) => [before.item(id), after.item(id)].some((it) => it && it.kind === 'state'));
  const fxNow = still ? null : after.fxFor(profile);
  const tiesNow = still ? null : after.tiesFor(profile); // SPEC-v41 5.4: ayni kural
  const pactsNow = still ? null : after.pactsFor(profile);
  const fxSame = still || before.fxFor(profile).key === fxNow.key && before.tiesFor(profile).key === tiesNow.key && before.pactsFor(profile).key === pactsNow.key;
  if ((changed.session && !sessionSame) || !fxSame) {
    const meta = sessionMeta(session);
    p.session = { ...meta, settings: withPacts(withTies(withFx(meta.settings, fxNow.fx), tiesNow.ties), pactsNow.pacts) };
    any = true;
  }
  // SPEC-v14 2.2: geri sayim herkese acik; yalniz o degistiyse yama { rev, session: { timer, rev } }
  else if (changed.timer) { p.session = { timer: session.timer || null }; any = true; }
  if (paletteDiff(p, profile, after, view)) any = true;
  if (commandsDiff(p, profile, after, view)) any = true;
  if (!any) return null;
  p.rev = nextViewerRev(view);
  if (p.session) p.session.rev = p.rev;
  return p;
}

// SPEC-v39 9.3: kur tablosu ya da oyun tarihi degisince delege kopyasi degisebilecek bagli kartlar (bagli ekonomi acik ya da borc
// kalemli). Kur degisiminde yalniz kuru degisen parayi kullananlar (kartin parasi ya da kalem parasi; kurgusal para silinince de),
// tarih degisiminde hepsi (kur sokunun sonumu ve bu yil odenecekler tarihe baglidir). Kartlara yazilmaz; sonuc yama basina bir kez.
// Kart kopyasinin metni (bagli kartta oteki izleyicilerin kopyalari ayni iceriktedir, copyKey: yuzlerce kart izleyici basina yeniden yazilmasin)
const govTexts = new WeakMap();
function govText(v) {
  const key = copyKey(v);
  let x = govTexts.get(key);
  if (x === undefined) { x = JSON.stringify(v); govTexts.set(key, x); }
  return x;
}
// Ekonominin bir sayisi farkliysa metinler de farklidir: kur ya da tarih oynayinca yuzlerce kartin metni hic yazilmaz
function econMoved(a, b) {
  if (!isPlainObj(a.econ) || !isPlainObj(b.econ)) return false;
  for (const k of Object.keys(a.econ)) if (Number.isFinite(a.econ[k]) && Number.isFinite(b.econ[k]) && a.econ[k] !== b.econ[k]) return true;
  return false;
}

// SPEC-v41: haritanin girdileri degisen bagli kartlar ve isgal ya da abluka durumu izleyiciye gore degisebilecek tesisler. Yalniz ilgili
// bir kume degistiyse ve bagli ekonomisi acik bir kart varsa hesaplanir; yama basina bir kez (profiller paylasir).
const worldMemo = new WeakMap();
const NO_SHIFT = Object.freeze({ govs: [], items: [] });
function worldShift(before, after, res) {
  if (res && typeof res === 'object' && worldMemo.has(res)) return worldMemo.get(res);
  const c = res.changed;
  let out = NO_SHIFT;
  const touched = ['items', 'factions', 'profiles', 'groups', 'layers', 'govs', 'countries', 'unitTypes'].some((k) => c[k] && c[k].size)
    || c.relations || c.balance || c.session;
  const ids = touched && !(onlyItems(c) && [...c.items].every((id) => worldMark(before.item(id)) === worldMark(after.item(id)))) ? [...new Set([...before.govIds(), ...after.govIds()])].filter((id) => isLinkedCard(after.gov(id)) || isLinkedCard(before.gov(id))
    || lendsAny(after.gov(id)) || lendsAny(before.gov(id))) : []; // ordu capasi yazilmamis (v41 oncesi) kart da: olay, bag ve savas yorgunlugu ona da isler
  if (ids.length) {
    const wb = before.world();
    const wa = after.world();
    if (wb && wa) {
      // alacakli ulke bagsiz da olabilir: borclulardan bulunur
      const all = new Set(ids);
      for (const idx of [before, after]) for (const id of ids) for (const l of (idx.gov(id) && idx.gov(id).loans) || []) if (l && l.lender) all.add(l.lender);
      out = { govs: [...all].filter((id) => wb.key(id) !== wa.key(id)), items: [...new Set([...wb.siege.map.keys(), ...wa.siege.map.keys()])] };
    }
  }
  if (res && typeof res === 'object') worldMemo.set(res, out);
  return out;
}
// Yalniz ikonlar degistiyse: haritanin ulke girdilerine giren alanlari ayni kalan islem (baslik, not, renk) hic hesaplanmaz
const onlyItems = (c) => !c.relations && !c.balance && !c.session && ['factions', 'profiles', 'groups', 'layers', 'govs', 'countries', 'unitTypes'].every((k) => !c[k] || !c[k].size);
const worldMark = (it) => (!it ? '' : it.kind === 'state' ? JSON.stringify([it.type, it.title, it.titleEn, it.status, it.geometry, it.layerId, it.visibility]) : !it.economy && !(it.forces && (it.factionId || it.payer)) ? ''
  : JSON.stringify([it.type, it.status, it.layerId, it.visibility, it.editors, it.createdBy, it.intel, it.geometry, it.factionId, it.forces, it.economy, it.payer, it.repairs, it.recovering]));
const lendsAny = (card) => !!card && Array.isArray(card.loans) && card.loans.some((l) => l && l.lender);

const fxCandidateMemo = new WeakMap();
function fxGovCandidates(before, after, res) {
  if (res && typeof res === 'object' && fxCandidateMemo.has(res)) return fxCandidateMemo.get(res);
  const out = new Set();
  const fa = before.fxTable();
  const fb = after.fxTable();
  const dateMoved = before.gameDate() !== after.gameDate();
  let codes = null;
  if (fa !== fb && JSON.stringify(fa) !== JSON.stringify(fb)) {
    codes = new Set();
    const ra = fa && isPlainObj(fa.rates) ? fa.rates : {};
    const rb = fb && isPlainObj(fb.rates) ? fb.rates : {};
    for (const k of new Set([...Object.keys(ra), ...Object.keys(rb)])) if (JSON.stringify(ra[k]) !== JSON.stringify(rb[k])) codes.add(k);
    const ca = new Map((fa && Array.isArray(fa.custom) ? fa.custom : []).map((c) => [c.code, JSON.stringify(c)]));
    const cb = new Map((fb && Array.isArray(fb.custom) ? fb.custom : []).map((c) => [c.code, JSON.stringify(c)]));
    for (const k of new Set([...ca.keys(), ...cb.keys()])) if (ca.get(k) !== cb.get(k)) codes.add(k);
  }
  if (dateMoved || (codes && codes.size)) {
    for (const idx of [before, after]) {
      const linked = new Map(); // bagli kart -> kullandigi paralar; alacakli ulke de baglidir (faizi borcun parasiyla gelir)
      const use = (id, code) => { if (!linked.has(id)) linked.set(id, new Set()); linked.get(id).add(code); };
      for (const id of idx.govIds()) {
        const card = idx.gov(id);
        if (isLinkedCard(card)) use(id, card.currency);
        for (const l of Array.isArray(card.loans) ? card.loans : []) {
          if (!l) continue;
          use(id, l.cur);
          const to = l.lender && idx.gov(l.lender);
          if (to) { use(l.lender, l.cur); use(l.lender, to.currency); }
        }
      }
      for (const [id, used] of linked) if (dateMoved || [...used].some((k) => codes.has(k))) out.add(id);
    }
  }
  if (res && typeof res === 'object') fxCandidateMemo.set(res, out);
  return out;
}

// Olcum ve test icin (SPEC-v31 6.8): profillerin yamalari, broadcast ile ayni yoldan (dizinler bir kez kurulur, profiller
// paylasir). beforeState: captureState(session) (islemden once); pairs: [[profil, hatirlanan kume { rev, palette, layers,
// commands, listOrder }]]. Doner: profil sirasiyla yama ya da null.
export function computeViewerPatches(session, beforeState, res, pairs) {
  const before = makeIndex(beforeState);
  const after = makeIndex(session);
  return pairs.map(([profile, view]) => viewerPatch(session, profile, before, after, res, view));
}

export function computeAdminPatch(session, beforeState, res) {
  return adminPatch(session, makeIndex(beforeState), makeIndex(session), res);
}

// SPEC-v46 O1: hukumet karti yamada yalniz degisen ust alanlariyla gider: govs.set [{ id, set: { alan: deger }, unset?: [alan] }]. Ay ilerleyince
// her kart degisir ama kaynak kaydi, iliskiler, partiler aynidir. Izleyicinin elindeki onceki kopya (govWas) yoksa kart butunuyle (upsert) gider.
// Istemci public/js/store.js applyPatch icinde birlestirir. viewerPatch ve adminPatch butun karti uretir, kisaltma tele cikarken yapilir.
const govWas = new WeakMap(); // yama -> Map(kart kimligi -> izleyicinin elindeki kopya)
const govRows = new WeakMap(); // ayni icerikli kopyalar (copyKey) satiri da paylasir
function addGov(p, was, now) {
  addUpsert(p, 'govs', now);
  if (!was) return;
  if (!govWas.has(p)) govWas.set(p, new Map());
  govWas.get(p).set(now.id, was);
}
function govRow(was, now) {
  const [a, b] = [copyKey(was), copyKey(now)];
  const hit = govRows.get(b);
  if (hit && hit.was === a) return hit.row;
  const set = {};
  for (const k of Object.keys(now)) if (was[k] !== now[k] && now[k] !== undefined && (was[k] === undefined || JSON.stringify(was[k]) !== JSON.stringify(now[k]))) set[k] = now[k];
  const unset = Object.keys(was).filter((k) => now[k] === undefined);
  const row = { id: now.id, set, ...(unset.length ? { unset } : {}) };
  govRows.set(b, { was: a, row });
  return row;
}
export function wirePatch(p) {
  const was = govWas.get(p);
  if (!was) return p;
  const { upsert, remove } = p.govs;
  return { ...p, govs: { upsert: upsert.filter((g) => !was.has(g.id)), remove, set: upsert.filter((g) => was.has(g.id)).map((g) => govRow(was.get(g.id), g)) } };
}

// Hata -> { error, errorEn }; beklenmeyen hatanin ayrintisi istemciye gitmez
function publicError(e) {
  const body = errorBody(e);
  if (body.unexpected) {
    console.error('[op] beklenmeyen hata:', e);
    return { error: body.error, errorEn: body.errorEn };
  }
  return body;
}

// war: () => Promise<{ simulateBattle, pairTerrain }> ya da bu nesnenin kendisi. Sunucu ilk catismada yukler (index.js),
// testler sahtesini verir.
// buildId: yapi kimligi; tam durumun ust duzeyinde gider (gece sozlesmesi: istemci yeniden baglaninca farkliysa
// "guncellendi" bandi gosterir). Gizli bilgi degildir, delegeye de gider.
// caps: eszamanli soket tavani ({ perToken, perProfile, perIp, perIpTotal }, socketCapsFromEnv; perIpTotal verilmezse
// yigin butcesinden). clientIp(req): el sikisma isteginin
// gercek ziyaretci IP'si (index.js Express'in TRUST_PROXY kuraliyla verir; yoksa baglantinin adresi).
// eventLimits: SPEC-v18 4 olay sikligi siniri (server/event-limit.js resolveEventLimits; null kapali, bugunku davranis)
export function attachRealtime(io, {
  db, backups = null, war = null, buildId = '', caps = socketCapsFromEnv(), clientIp = null, eventLimits = null,
}) {
  const bySession = new Map(); // sessionId -> Set<socket>
  // SPEC-v13 I-3: ilk tam durumunu bekleyen soketler. Odaya ve bySession'a durum gidince girerler (oncesinde yama
  // almasinlar); bu arada atilma, cikis ve komite kapanisi onlari da kapsar.
  const waiting = new Map(); // sessionId -> Set<socket>
  const pendingState = []; // sirada bekleyen soketler (gelis sirasi)
  let draining = false;
  const liveCount = new Map(); // "t:<jeton ozeti>" | "p:<oturum>|<profil>" | "i:<oturum>|<ip>" | "a:<ag>" -> bagli soket sayisi
  const perIpTotal = Number.isInteger(caps.perIpTotal) && caps.perIpTotal >= 1 ? caps.perIpTotal : ipTotalCapFor(heapBudgetBytes());
  const stateCache = new WeakMap(); // oturum nesnesi -> Map(profil kimligi -> { rev, sig, st, digest })
  let stateBuilds = 0; // onbellek kacirmasi (suzulmus durum kuruldu) sayisi: olcum ve testler icin
  const lastOnline = new Map(); // sessionId -> JSON
  const views = new Map(); // "<oturum>|<profil>" -> { rev, palette, layers, commands }: delege profilinin son aldigi (bagli soketi varken)
  let lockWarning = null; // kilit kaybedildiyse lockLostWarning(); yeni baglanan Kriz Masasi da gorur
  const rounds = db && db.snapshots ? db.snapshots : null; // kriz turu dosyalari (server/snapshots.js)
  const media = db && db.media ? db.media : null; // bulten gorselleri (server/media.js; SPEC-v11 karar 11)
  const closing = new Set(); // arsive/cope tasinan oturumlar: bu sirada yeni op kabul edilmez
  // Catisma motoru ayri is parcaciginda (SPEC-v7 4): oturum basina tek hesap, zaman asimi ve cokme iki dilli hata
  const warRunner = createWarRunner();
  const battlePreview = createBattlePreview(); // v50: catisma penceresindeki "Kabaca güç"; hicbir sey saklamaz
  // Geri al / ileri al gunlugu (SPEC-v12 2, server/undo.js): komite + Kriz Masasi profili + sekme anahtari basina sira.
  // v19: sira oturum dosyasiyla ayni kayitta <veri>/history/<id>.json'a yazilir (db.onHistoryDump) ve komite bellege
  // ilk geldiginde (sunucu acilisi, bostaki komitenin yeniden yuklenmesi, arsivden donus) okunur (db.readHistory).
  const persistHistory = !!db && typeof db.readHistory === 'function' && typeof db.onHistoryDump === 'function';
  const history = createHistory(persistHistory ? {
    load: (sid, tries) => db.readHistory(sid, tries),
    alive: (s) => db.isActive(s.id, s),
    // v49 F-8: kilitli gecmis sonradan okundu: dugmeler kendiliginden acilir, birlesen gecmis dosyaya yazilir
    onLate: (s) => { notifyHistory(s.id); db.save(s.id); },
  } : {});
  const toldShort = new WeakSet(); // SPEC-v46 O2: gecmisi dosyaya sigmayan komitenin masalari bir kez duyar
  if (persistHistory) {
    db.onHistoryDump((s) => {
      const d = history.dump(s);
      if (d && d.left > 0 && !toldShort.has(s)) {
        toldShort.add(s);
        const notice = { code: 'historyShort', steps: d.steps,
          message: `Geri alma geçmişi dosya sınırına ulaştı: hepsi şimdi çalışır, ama sunucu yeniden başlarsa yalnız en yeni ${d.steps} adım geri alınabilir.`,
          messageEn: `The undo history reached its file limit: everything works now, but after a server restart only the newest ${d.steps} steps can be undone.` };
        for (const sock of staff.adminSockets(s.id)) sock.emit('notice', notice);
      }
      return d;
    });
  }
  // SPEC-v18 4 (U-1): sayac motor duzeyinde, ad alanina katilmadan once; rol tembel okunur
  const eventLimiter = eventLimits ? createEventLimiter({
    ...eventLimits,
    isStaff: (sid, pid) => { const s = db.get(sid); const p = s && s.profiles.find((x) => x.id === pid); return !!p && isAdmin(p); },
    lookup: (token) => { const f = lookupToken(db, token); return f ? { sessionId: f.session.id, profileId: f.profile.id } : null; },
    ipOf: (req) => (typeof clientIp === 'function' ? clientIp(req) : (req && req.socket && req.socket.remoteAddress) || ''),
  }) : null;
  if (eventLimiter && io.engine) io.engine.on('connection', (conn) => eventLimiter.attach(conn));

  const socketsOf = (sid) => bySession.get(sid) || new Set();
  const waitingOf = (sid) => waiting.get(sid) || new Set();
  // Hazir (durumunu almis) ve sirada bekleyen soketler: atma, cikis ve komite kapanisi icin
  const everySocketOf = (sid) => [...socketsOf(sid), ...waitingOf(sid)];
  // Siranin durumu ({ undo, redo, undoStep, redoStep }) yalniz Kriz Masasinin sekme anahtari tasiyan soketlerine gider;
  // her soket kendi sekmesinin sirasini alir. Kriz turuna donus butun siralari temizleyince ya da bellek tavani baska
  // sekmenin adimini dusurunce cagrilir (dugmeler kendiliginden solar). except: yaniti zaten tasiyan soket.
  function notifyHistory(sid, except = null) {
    const session = db.get(sid);
    if (!session) return;
    const profiles = new Map(session.profiles.map((p) => [p.id, p]));
    for (const s of socketsOf(sid)) {
      const profile = profiles.get(s.data.profileId);
      if (s === except || s.data.kicked || !s.data.tab || !profile || !isAdmin(profile)) continue;
      s.emit('history', history.info(session, profile, s.data.tab));
    }
  }
  // v49 Z-3: kayda donus herkese, tarihin geri alinmasi oteki masaya tek satir; except: islemi yapan soket (kendi bildirimini gorur)
  function notifyMap(session, notice, except) {
    if (!notice) return;
    const admins = new Set(session.profiles.filter(isAdmin).map((p) => p.id));
    for (const s of socketsOf(session.id)) {
      const body = admins.has(s.data.profileId) ? notice.staff : notice.others;
      if (s !== except && !s.data.kicked && body) s.emit('notice', body);
    }
    except.emit('notice:own', { code: notice.staff.code, id: notice.staff.id }); // yeniden girince kendi donusunu okumasin
  }
  // SPEC-v16 2.2: Kriz Masasina ozel gecici olaylar (server/staff.js). Moduller server/staff-modules.js'ten kurulur;
  // kurulumda hata veren modul atlanir, oteki moduller ve uygulama calisir.
  const staff = createStaff({ db, socketsOf, isAdmin });
  for (const make of STAFF_MODULES) {
    try {
      const mod = make(staff, { db, io, socketsOf, isAdmin, windowRate });
      if (mod) staff.register(mod);
    } catch (e) {
      console.error('[personel] modül kurulamadı / a staff module could not be set up:', e);
    }
  }
  // v19 okundu bilgisi (server/bulletin-reads.js): delegenin 'bulletin:seen' olayi; fark yalniz Kriz Masasi soketlerine
  const bulletinReads = createBulletinReads({ db, adminSockets: (sid) => staff.adminSockets(sid), closing });
  // SPEC-v9 3: bagli soketi, suren catisma hesabi ya da kapanisi olan komite bellekten cikarilmaz
  if (typeof db.setUnloadGuard === 'function') db.setUnloadGuard((sid) => socketsOf(sid).size > 0 || waitingOf(sid).size > 0 || warRunner.isBusy(sid) || closing.has(sid));

  // Turun icerigini (cagri anindaki durum) dosyaya yazar, basligini doner. written: bu istekte yazilan kimlikler
  // (op duserse silinir). Icerik ve rev ayni senkron adimda alinir; cagiran await sonrasi rev'i karsilastirir.
  async function writeRound(s, meta, written) {
    if (!written.includes(meta.id)) written.push(meta.id);
    const round = { ...meta, data: roundContent(s) };
    try {
      const { bytes } = await rounds.write(s.id, round);
      return roundHeader(round, bytes);
    } catch (e) {
      console.error(`[kayıt] ${s.id}/${meta.id} yazılamadı / could not be written: ${e.message}`);
      throw new OpError('Kayıt noktası diske yazılamadı; hiçbir şey değişmedi', 'The save point could not be written to disk; nothing changed');
    }
  }

  // Komite arsivlendi ya da silindi: butun soketlere iki dilli neden, sonra baglanti kapanir
  function closeSession(sid, reason) {
    for (const s of everySocketOf(sid)) {
      if (s.data.kicked) continue;
      s.data.kicked = true;
      detach(s);
      s.emit('kicked', { reason: reason.reason, reasonEn: reason.reasonEn });
      setTimeout(() => s.disconnect(true), KICK_DELAY);
    }
    bySession.delete(sid);
    waiting.delete(sid);
    lastOnline.delete(sid);
    fxRuns.delete(sid);
    fanout.drop(sid);
    for (const k of [...views.keys()]) if (k.startsWith(`${sid}|`)) views.delete(k);
  }
  const viewKey = (sid, profileId) => `${sid}|${profileId}`;
  function viewOf(sid, profileId) {
    const key = viewKey(sid, profileId);
    if (!views.has(key)) views.set(key, { rev: 0, palette: null, layers: null, commands: null, listOrder: null });
    return views.get(key);
  }

  function onlineList(sid) {
    const ids = new Set();
    for (const s of socketsOf(sid)) if (!s.data.kicked) ids.add(s.data.profileId);
    return [...ids];
  }

  function notifyOnline(sid, force = false) {
    const session = db.get(sid);
    if (!session) return;
    const online = onlineList(sid);
    const key = JSON.stringify([...online].sort());
    if (!force && lastOnline.get(sid) === key) return;
    lastOnline.set(sid, key);
    const admins = new Set(session.profiles.filter((p) => p.role === 'admin').map((p) => p.id));
    for (const s of socketsOf(sid)) {
      if (!s.data.kicked && admins.has(s.data.profileId)) s.emit('patch', { online });
    }
  }

  // Diske her basarili yazimda Kriz Masasina kayit zamani gider (SPEC-v3 5: "Kaydedildi 14:32").
  // Yama rev tasimaz: oturum rev'i degismedi. Delegeye gitmez.
  function notifySaved(sid, savedAt) {
    const session = db.get(sid);
    if (!session) return;
    const admins = new Set(session.profiles.filter((p) => p.role === 'admin').map((p) => p.id));
    for (const s of socketsOf(sid)) {
      if (!s.data.kicked && admins.has(s.data.profileId)) s.emit('patch', { session: { savedAt } });
    }
  }
  if (typeof db.onSaved === 'function') db.onSaved(notifySaved);

  // SPEC-v13 I-1: diske yazim dustu ({ since, lastSavedAt }) ya da yeniden calisti (null). Yalniz Kriz Masasi soketlerine
  // { session: { saveError } } yamasi (rev'siz, savedAt gibi). Alan oturum dosyasina yazilmaz; hata surerken baglanan
  // Kriz Masasi tam durumda alir (emitState). Delege ve gozlemci almaz: kayit durumu sunucu ayrintisidir.
  function notifySaveError(sid, info) {
    const session = db.get(sid);
    if (!session) return;
    const admins = new Set(session.profiles.filter((p) => p.role === 'admin').map((p) => p.id));
    const saveError = info ? { since: info.since, lastSavedAt: info.lastSavedAt } : null;
    for (const s of socketsOf(sid)) {
      if (!s.data.kicked && admins.has(s.data.profileId)) s.emit('patch', { session: { saveError } });
    }
  }
  if (typeof db.onSaveError === 'function') db.onSaveError(notifySaveError);
  const saveErrorOf = (sid) => (typeof db.saveError === 'function' ? db.saveError(sid) : null);

  // SPEC-v23: sunucu bilgisayarindaki ikinci yedek alinamadi. Kriz Masasina (profil basina) bir kez iki dilli 'notice';
  // hata surerken sonradan baglanan Kriz Masasi da bir kez alir. Yedek yeniden calisinca sayac sifirlanir. Delegeye
  // gitmez; metin klasor yolu ve komite adi tasimaz (local-backup.js failureNotice).
  let backupNotice = null;
  const backupNoticeSent = new Set(); // "<oturum>|<profil>"
  function sendBackupNotice(sid, profile, sockets) {
    if (!backupNotice || !isAdmin(profile)) return;
    const key = `${sid}|${profile.id}`;
    if (backupNoticeSent.has(key)) return;
    backupNoticeSent.add(key);
    for (const s of sockets) s.emit('notice', backupNotice);
  }
  function notifyLocalBackup(notice) {
    backupNotice = notice || null;
    if (!backupNotice) { backupNoticeSent.clear(); return; }
    for (const [sid, sockets] of bySession) {
      const session = db.get(sid);
      if (!session) continue;
      for (const profile of session.profiles) {
        const mine = [...sockets].filter((s) => !s.data.kicked && s.data.profileId === profile.id);
        if (mine.length) sendBackupNotice(sid, profile, mine);
      }
    }
  }

  // Kilit kaybi: butun oturumlardaki bagli Kriz Masasi soketlerine bir kez; sonradan baglanana tam durumla gider.
  // Delegeye gitmez (sunucu ayrintisi ve kayit durumu yalniz Kriz Masasinin).
  function notifyLockLost(lost) {
    lockWarning = lockLostWarning(lost);
    for (const [sid, sockets] of bySession) {
      const session = db.get(sid);
      if (!session) continue;
      const admins = new Set(session.profiles.filter((p) => p.role === 'admin').map((p) => p.id));
      for (const s of sockets) {
        if (!s.data.kicked && admins.has(s.data.profileId)) s.emit('patch', { session: { lockLost: lockWarning } });
      }
    }
    return lockWarning;
  }

  // Tam durumu profil icin bir kez suzer ve hedefe (tek soket ya da profilin odasi) gonderir; delegenin aldigi katman
  // ve renk etiketlerini hatirlar (sonraki yamalarin farki icin). Delegenin durumundaki rev profilin sayacidir.
  // before: genis islemden onceki anlik goruntu (captureState). Verilirse delegeye yalniz suzulmus durumu islemle degistiyse
  // gider (gece denetimi D-2: Kriz Masasinin gizli katmandaki genis islemi delegeye "masada bir sey yapildi" bilgisini ve
  // zamanini sizdirmasin). SPEC-v40 5 (S-2): karsilastirma son gonderilen durumla degil islemden ONCEKI suzulmus durumla
  // yapilir ve sira numarasi (rev) katilmaz; aradaki yamalar sonucu degistirmez. Doner: gitti mi
  //
  // SPEC-v13 G-1 / I-3: suzulmus durum (oturum nesnesi, profil, rev) anahtariyla onbellekte durur; ayni profilin ikinci
  // soketi durumu yeniden kurmaz ve suzmez. Rev degisince, profil (rol, grup, izin) degisince ve komite bellekten cikinca
  // (oturum nesnesi birakilir, WeakMap) kayit duser. Suzme profil basina aynen kalir: anahtar profil kimligidir, "taraf
  // gozuyle bak" istemcidedir ve Kriz Masasinin kendi kaydini kullanir. Sokete ya da ana ozgu alanlar onbellege girmez,
  // gonderimde eklenir: Kriz Masasinin cevrimici listesi, kayit saati (savedAt rev'siz ilerler), kilit uyarisi ve kayit
  // hatasi; delegenin sira numarasi (profil sayaci view.rev). buildId sabittir.
  function cachedState(session, profile) {
    let m = stateCache.get(session);
    if (!m) { m = new Map(); stateCache.set(session, m); }
    const sig = JSON.stringify(publicProfile(profile));
    const hit = m.get(profile.id);
    if (hit && hit.rev === session.rev && hit.sig === sig) return hit;
    const full = fullOf(session);
    const entry = { rev: session.rev, sig, st: filterStateFor(full.st, profile, full.ctx), digest: '' };
    stateBuilds++;
    for (const [k, e] of m) if (e.rev !== session.rev || k === profile.id) m.delete(k);
    while (m.size >= STATE_CACHE_MAX) m.delete(m.keys().next().value);
    m.set(profile.id, entry);
    return entry;
  }

  // Suzmenin izleyiciden bagimsiz girdisi: ayni rev'de cok izleyici paylasir (SPEC-v46 O3; 215 ulkede kart gorunumleri izleyici basina
  // yeniden hesaplanmaz). prior: islemden onceki anlik goruntu icin ayni sey
  const fulls = new WeakMap(); // oturum -> { rev, st, ctx }
  function fullOf(session) {
    let f = fulls.get(session);
    if (!f || f.rev !== session.rev) {
      const st = buildFullState(session, []);
      f = { rev: session.rev, st, ctx: wireContext(st) };
      fulls.set(session, f);
    }
    return f;
  }
  const priors = new WeakMap(); // captureState -> { st, ctx }
  function priorOf(before) {
    if (!priors.has(before)) {
      const { meta, ...rest } = before;
      const st = { ...rest, session: meta, me: null, log: [], online: [] };
      priors.set(before, { st, ctx: wireContext(st) });
    }
    return priors.get(before);
  }

  // Suzulmus durumun ozeti. Sira numarasi katilmaz: filterStateFor oturumun rev'ini tasir, o her islemde artar.
  function viewDigest(st) {
    const bare = st.session ? { ...st, session: { ...st.session, rev: 0 } } : st;
    return stateDigest(bare);
  }
  function entryDigest(entry) {
    if (!entry.digest) entry.digest = viewDigest(entry.st);
    return entry.digest;
  }
  // Islemden onceki durumun ozeti: o rev'in kaydi hala onbellekteyse (art arda genis islem) oradan, yoksa anlik goruntuden kurulur.
  function digestBefore(session, before, profile) {
    const old = before.profiles.find((p) => p.id === profile.id) || profile;
    const m = stateCache.get(session);
    const hit = m ? m.get(profile.id) : null;
    if (hit && hit.rev === before.rev && hit.sig === JSON.stringify(publicProfile(old))) return entryDigest(hit);
    const prior = priorOf(before);
    return viewDigest(filterStateFor(prior.st, old, prior.ctx));
  }

  function emitState(target, session, profile, { before = null } = {}) {
    const sid = session.id;
    // cachedState bu profilin eski kaydini dusurur: onceki ozet once alinir
    const was = before && !isAdmin(profile) ? digestBefore(session, before, profile) : '';
    const entry = cachedState(session, profile);
    if (was && was === entryDigest(entry)) return false;
    let st = entry.st;
    if (isAdmin(profile)) {
      const meta = { ...st.session, savedAt: Number.isFinite(session.savedAt) ? session.savedAt : 0 };
      if (lockWarning) meta.lockLost = lockWarning;
      const saveError = saveErrorOf(sid);
      if (saveError) meta.saveError = saveError;
      // v19 okundu bilgisi: okuma rev'i oynatmaz, onbellekteki durum eskiyebilir; kayit gonderimde taze eklenir
      st = { ...st, session: meta, online: onlineList(sid), ...bulletinReads.stateFor(session) };
    } else {
      const view = viewOf(sid, profile.id);
      st = { ...st, session: { ...st.session, rev: view.rev } };
      view.palette = jsonMemo(st.palette || []);
      view.layers = jsonMemo(st.layers || []);
      view.commands = jsonMemo(st.commands || []);
      view.listOrder = listOrderMemo(st.items || []);
    }
    target.emit('state', buildId ? { ...st, buildId: String(buildId) } : st);
    return true;
  }

  // SPEC-v13 I-3: yeni baglanan soketlerin ilk tam durumu sirayla gider; her gonderimden sonra olay dongusune nefes
  // verilir (setImmediate) ve araya op'lar girebilir. Sirada ayni profilin bekleyen soketleri tek seferde alir: paket
  // bir kez kodlanir (io.to([soket kimlikleri])). Soket odaya ve bySession'a durumla birlikte girer.
  function queueState(socket) {
    const sid = socket.data.sessionId;
    if (!waiting.has(sid)) waiting.set(sid, new Set());
    waiting.get(sid).add(socket);
    pendingState.push(socket);
    if (!draining) {
      draining = true;
      setImmediate(drainStates);
    }
  }

  function unwait(socket) {
    const set = waiting.get(socket.data.sessionId);
    if (!set) return false;
    const had = set.delete(socket);
    if (!set.size) waiting.delete(socket.data.sessionId);
    return had;
  }

  // SPEC-v47 D4: komitenin ilk durumundan once harita hesabi dilimlerle hazirlanir; o arada giris ve islemler surer
  const warmers = new WeakMap(); // oturum -> landWarmer islevi ya da true (bitti)
  function warmLand(session) {
    if (!session || warmers.get(session) === true) return true;
    // once il dosyalari, sonra ilk izleyicinin gorecegi kopyalar ve metinleri (SPEC-v48 D); ikisi de yalniz onbellek doldurur
    if (!warmers.has(session)) warmers.set(session, [landWarmer(session), stateWarmer(() => fullOf(session))]);
    let done = true;
    try {
      const steps = warmers.get(session);
      if (steps[0](WARM_SLICE_MS)) steps.shift();
      done = !steps.length;
    } catch (e) { console.error('[soket] harita hazırlığı atlandı / map preparation skipped:', e); }
    if (done) warmers.set(session, true);
    return done;
  }
  // Sunucu acilir acilmaz en son kullanilan komite icin, kimse baglanmadan; il dosyalari oteki komitelere de yarar. Doner: durdurma islevi
  const newest = () => [...db.all()].sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))[0];
  function warmNewest() {
    const session = newest();
    let timer = null;
    const step = () => { timer = warmLand(session) ? null : setTimeout(step, 5).unref(); };
    if (session) timer = setTimeout(step, 0).unref();
    return () => clearTimeout(timer);
  }
  // SPEC-v48 D: ayni hazirlik sunucu baglanti kabul etmeden once, en cok ms: bos makinede 0,3-0,6 sn suren is giris akinina kalinca sifre
  // hesaplariyla yarisip iki uc kat suruyordu. Yetismezse kalani warmNewest surdurur
  async function warmBeforeOpen(ms) {
    const session = newest();
    const end = performance.now() + ms;
    while (session && performance.now() < end && !warmLand(session)) await new Promise((ok) => { setImmediate(ok); });
  }

  function drainStates() {
    while (pendingState.length && (!pendingState[0].connected || pendingState[0].data.kicked || !waitingOf(pendingState[0].data.sessionId).has(pendingState[0]))) {
      unwait(pendingState.shift());
    }
    if (!pendingState.length) { draining = false; return; }
    const head = pendingState[0];
    if (!warmLand(db.get(head.data.sessionId))) { setImmediate(drainStates); return; }
    const key = `${head.data.sessionId}|${head.data.profileId}`;
    const group = [];
    const rest = [];
    for (const s of pendingState) {
      if (`${s.data.sessionId}|${s.data.profileId}` !== key) rest.push(s);
      else if (s.connected && !s.data.kicked && waitingOf(s.data.sessionId).has(s)) group.push(s);
      else unwait(s);
    }
    pendingState.length = 0;
    pendingState.push(...rest);
    try {
      deliverState(group);
    } catch (e) {
      console.error('[soket] tam durum gönderilemedi / the full state could not be sent:', e);
      for (const s of group) { unwait(s); s.disconnect(true); }
    }
    if (pendingState.length) setImmediate(drainStates); else draining = false;
  }

  function deliverState(group) {
    if (!group.length) return;
    const sid = group[0].data.sessionId;
    for (const s of group) unwait(s);
    const session = db.get(sid);
    const profile = session && session.profiles.find((p) => p.id === group[0].data.profileId);
    if (!session || !profile) {
      for (const s of group) {
        s.data.kicked = true;
        s.emit('kicked', { reason: 'Giriş bulunamadı', reasonEn: 'Sign-in not found' });
        s.disconnect(true);
      }
      return;
    }
    fanout.flush(sid, profile);
    if (!bySession.has(sid)) bySession.set(sid, new Set());
    for (const s of group) {
      s.join(roomOf(sid, profile.id));
      bySession.get(sid).add(s);
    }
    emitState(group.length === 1 ? group[0] : io.to(group.map((s) => s.id)), session, profile);
    // Oturum bu acilista bozuk dosyadan yedekle kurulduysa Kriz Masasina iki dilli uyari (genel denetim O-3).
    // { code: 'sessionRecovered', at, backupAt, lostMinutes, file, message, messageEn }; delegeye gitmez.
    const recovered = isAdmin(profile) && typeof db.recovery === 'function' ? db.recovery(sid) : null;
    const late = lateNotices(session, isAdmin(profile)); // v50: donuste bagli olmayan da okusun
    for (const s of group) {
      if (recovered) s.emit('notice', recovered);
      for (const x of late) s.emit('notice', x);
      // SPEC-v12 2: yeniden baglanan Kriz Masasi sekmesi sirasinin durumunu alir (sunucu yeniden basladiysa bos)
      if (isAdmin(profile) && s.data.tab) s.emit('history', history.info(session, profile, s.data.tab));
    }
    sendBackupNotice(sid, profile, group);
    notifyOnline(sid);
    // SPEC-v16 2.2: soket artik socketsOf icinde ve tam durumunu aldi
    for (const s of group) staff.ready(s);
  }

  // Soket oturum listesinden ve profil odasindan cikar; profilin bagli soketi kalmadiysa sayaci da silinir
  // (yeniden baglanan profil eskisi gibi 0'dan baslar)
  function detach(socket) {
    staff.leave(socket);
    const sid = socket.data.sessionId;
    const pid = socket.data.profileId;
    socket.leave(roomOf(sid, pid));
    unwait(socket);
    const set = bySession.get(sid);
    if (set) {
      set.delete(socket);
      if (!set.size) bySession.delete(sid);
    }
    const still = [...socketsOf(sid)].some((s) => s.data.profileId === pid && !s.data.kicked);
    if (!still) { views.delete(viewKey(sid, pid)); fanout.forget(sid, pid); }
  }

  // reason: { reason, reasonEn } (iki dilli)
  function kickProfile(sid, profileId, reason) {
    for (const s of everySocketOf(sid)) {
      if (s.data.profileId !== profileId || s.data.kicked) continue;
      s.data.kicked = true;
      detach(s);
      s.emit('kicked', { reason: reason.reason, reasonEn: reason.reasonEn });
      setTimeout(() => s.disconnect(true), KICK_DELAY);
    }
  }

  // REST cikisinda: o jetonla bagli soketler kopar. Once iki dilli 'kicked' gider (gece tarayici dogrulamasi O-1):
  // ayni jetonu paylasan ikinci sekme sunucunun kapattigi baglantiyi kendiliginden yeniden kurmaz, olaysiz kalinca
  // sonsuza kadar "yeniden deneniyor" diyordu; 'kicked' ile giris ekranina doner.
  function disconnectToken(sid, hash) {
    for (const s of everySocketOf(sid)) {
      if (s.data.tokenHash !== hash || s.data.kicked) continue;
      s.data.kicked = true;
      detach(s);
      s.emit('kicked', { reason: SIGNED_OUT.reason, reasonEn: SIGNED_OUT.reasonEn });
      setTimeout(() => s.disconnect(true), KICK_DELAY);
    }
    notifyOnline(sid);
  }

  // oturum -> { until, reportId, watchers }: son oynatilan catisma. Hicbir islemi bekletmez (sonuc zaten yazili, SPEC-v46 O17); yalniz
  // sonucu geri alininca animasyonu izleyenlerde durdurur
  const fxRuns = new Map();
  // Bagli profiller: her biri icin suzme ve serilestirme bir kez, paket profilin odasina tek seferde gider (genel denetim O-5; Socket.io
  // odaya giden paketi bir kez kodlar). Atilan soket odadan cikmistir.
  function liveProfiles(session) {
    const byId = new Map(session.profiles.map((p) => [p.id, p]));
    const live = new Map();
    for (const sock of socketsOf(session.id)) {
      const profile = sock.data.kicked ? null : byId.get(sock.data.profileId);
      if (profile) live.set(profile.id, profile);
    }
    return live;
  }
  // Islemden once ve sonra gordugu oge ya da ulke kumesi farkliysa durum kesin degisti: pahali ozet karsilastirmasi atlanir
  function seesDiffer(profile, before, after, changed) {
    const differs = (id) => before.canSeeItem(profile, id) !== after.canSeeItem(profile, id);
    if ([...changed.items].some(differs)) return true;
    const sees = (idx, ov) => !!ov && canSeeEntity(profile, ov, idx.layer(ov.layerId));
    return [...changed.layers].some((lid) => [before, after].some((idx) => {
      const c = idx.content(lid);
      return c.items.some((it) => differs(it.id)) || c.countries.some((ov) => sees(before, before.country(ov.code)) !== sees(after, after.country(ov.code)));
    }));
  }
  const adminPatches = new WeakMap(); // islem sonucu -> Kriz Masasinin yamasi (masalar paylasir)
  // Tek izleyiciye: genis islemde ya da girisin kendisi degisince tam durum, yoksa yama. SPEC-v46 O4: hata otekileri durdurmaz; bu izleyiciye
  // tam durum denenir, o da olmazsa bir sonraki islemde yeniden (view.stale)
  function sendTo(session, profile, before, after, res) {
    const room = io.to(roomOf(session.id, profile.id));
    const view = viewOf(session.id, profile.id);
    try {
      if (res.broad || view.stale || res.changed.profiles.has(profile.id)) {
        const sure = view.stale || res.force || res.changed.profiles.has(profile.id) || seesDiffer(profile, before, after, res.changed);
        emitState(room, session, profile, { before: sure ? null : before.st });
      } else if (isAdmin(profile)) {
        if (!adminPatches.has(res)) adminPatches.set(res, wirePatch(adminPatch(session, before, after, res)));
        room.emit('patch', adminPatches.get(res));
      } else {
        const vp = viewerPatch(session, profile, before, after, res, view);
        if (vp) room.emit('patch', wirePatch(vp));
      }
      view.stale = false;
    } catch (e) {
      console.error(`[yama] ${session.id}/${profile.id} hesaplanamadı, tam durum deneniyor / could not be computed, trying the full state:`, e);
      try { emitState(room, session, profile); view.stale = false; } catch (e2) {
        view.stale = true;
        console.error(`[yama] ${session.id}/${profile.id} tam durum da gönderilemedi / the full state could not be sent either: ${e2.message}`);
      }
    }
  }
  const fanout = createFanout({ send: sendTo, index: makeIndex, liveProfiles, sessionOf: (sid) => db.get(sid), first: (p, res) => isAdmin(p) || (!!res.log && res.log.by === p.id) });
  const broadcast = (session, beforeState, res) => { if (socketsOf(session.id).size) fanout.publish(session, beforeState, res); };

  // Catisma animasyonu (SPEC-v5 8): her profil yalniz gorebildigi ikonlardaki atislari alir. Delege gorunumunde kimlik yok.
  function broadcastFx(session, fx) {
    const watchers = new Set(); // animasyonu alan profiller: durdurma yalniz onlara gider, yeniden baglanan soket de alir
    const items = new Map(session.items.map((it) => [it.id, it]));
    const layers = new Map(session.layers.map((l) => [l.id, l]));
    const profiles = new Map(session.profiles.map((p) => [p.id, p]));
    const views = new Map();
    const viewFor = (profile) => {
      if (!views.has(profile.id)) {
        const canSee = (id) => {
          const it = items.get(id);
          return !!it && canSeeEntity(profile, it, layers.get(it.layerId));
        };
        views.set(profile.id, fxView(fx, canSee, { keepIds: isAdmin(profile) }));
      }
      return views.get(profile.id);
    };
    for (const sock of socketsOf(session.id)) {
      const profile = profiles.get(sock.data.profileId);
      if (sock.data.kicked || !profile) continue;
      const view = viewFor(profile);
      if (!view) continue;
      sock.emit('battlefx', view);
      watchers.add(profile.id);
    }
    return watchers;
  }

  // Butun oturuma tam durum (REST tarafi ihtiyac duyarsa). before: degisiklikten onceki captureState (emitState ile ayni kural:
  // suzulmus durumu degismeyen izleyiciye ileti gitmez)
  function broadcastState(sid, before = null) {
    const session = db.get(sid);
    if (!session) return;
    broadcast(session, before || captureState(session), { changed: emptyChanged(), broad: true, force: !before });
  }

  io.use((socket, next) => {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    const found = lookupToken(db, token);
    if (!found) {
      const tr = 'Oturum geçersiz ya da süresi dolmuş, lütfen yeniden giriş yapın';
      const en = 'The session is invalid or has expired, please sign in again';
      const err = new Error(`auth: ${tr} / ${en}`);
      err.data = { error: tr, errorEn: en };
      next(err);
      return;
    }
    // SPEC-v13 G-1 / I-3: eszamanli soket tavani (jeton, profil, komite + IP, ag toplami). Sayac el sikisma aninda ayrilir (ayni anda
    // gelen el sikismalar tavani asamaz) ve soket ya da alttaki baglanti kapaninca birakilir. Ag tavani komiteye bagli
    // (22 Kasim 2026, G-3): baska bir komitenin soketleri bu komitenin tavanina sayilmaz.
    let ip = '';
    try { ip = String((typeof clientIp === 'function' ? clientIp(socket.request) : '') || socket.handshake.address || ''); } catch { ip = String(socket.handshake.address || ''); }
    const slots = [
      [`t:${found.hash}`, caps.perToken, 'token'],
      [`p:${found.session.id}|${found.profile.id}`, caps.perProfile, 'profile'],
      [`i:${found.session.id}|${ip.replace(/^::ffff:/, '')}`, caps.perIp, 'ip'],
      // Duzeltme 1. gecis (S-1): ayni agin (IPv4 adresi ya da IPv6 /64) butun komitelerdeki toplami; yalniz o agi durdurur
      [`a:${ipGroup(ip)}`, perIpTotal, 'ipTotal'],
    ];
    // v13 duzeltme RS-3: tavan doluysa ve ayni jeton + ayni sekme anahtariyla eski bir soket hala sayiliyorsa o soket
    // ag kesintisinden kalan kopuk (zombi) baglantidir (bir sekmenin tek soketi olur; cogaltilan sekme api.js'te yeni
    // anahtar alir). Eski soket kapatilir, yeri yeni el sikismaya verilir. Tavan dolu degilse hicbir sey kapatilmaz.
    const tabKey = socket.handshake.auth && socket.handshake.auth.tab;
    if (validTabKey(tabKey) && slots.some(([k, max]) => (liveCount.get(k) || 0) >= max)) {
      for (const old of [...io.of('/').sockets.values()]) {
        if (old.data && old.data.tokenHash === found.hash && old.data.tab === tabKey && typeof old.data.releaseSlots === 'function') {
          old.data.releaseSlots();
          old.disconnect(true);
        }
      }
    }
    for (const [k, max, scope] of slots) {
      if ((liveCount.get(k) || 0) >= max) { next(socketLimitError(scope, max)); return; }
    }
    for (const [k] of slots) liveCount.set(k, (liveCount.get(k) || 0) + 1);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      for (const [k] of slots) {
        const n = (liveCount.get(k) || 1) - 1;
        if (n > 0) liveCount.set(k, n); else liveCount.delete(k);
      }
    };
    socket.on('disconnect', release);
    if (socket.conn && typeof socket.conn.once === 'function') socket.conn.once('close', release);
    socket.data.releaseSlots = release;
    socket.data.sessionId = found.session.id;
    socket.data.profileId = found.profile.id;
    socket.data.tokenHash = found.hash;
    socket.data.kicked = false;
    // SPEC-v12 2: sekme anahtari (istemci uretir, sessionStorage). Geri alma sirasi buna gore tutulur; eksik ya da
    // bicimsizse bu soketin hamleleri siraya girmez. Anahtar yetki vermez: sira ayrica komiteye ve profile baglidir.
    const tab = socket.handshake.auth && socket.handshake.auth.tab;
    socket.data.tab = validTabKey(tab) ? tab : '';
    next();
  });

  io.on('connection', (socket) => {
    const sid = socket.data.sessionId;
    const session = db.get(sid);
    const profile = session && session.profiles.find((p) => p.id === socket.data.profileId);
    if (!session || !profile) {
      socket.emit('kicked', { reason: 'Giriş bulunamadı', reasonEn: 'Sign-in not found' });
      socket.disconnect(true);
      return;
    }
    // SPEC-v18 4: sayac kaydina soket ve profil baglanir; etkisizlestirilen paket zm:limit olur. Ack yalniz islevse
    // cagrilir (K-1): ack'siz ya da bozuk bicimli paket sunucuyu dusurmez.
    if (eventLimiter) {
      eventLimiter.bind(socket.conn, { socket, sessionId: sid, profileId: profile.id });
      socket.on('zm:limit', (...args) => {
        const ack = args[args.length - 1];
        if (typeof ack === 'function') ack(eventLimiter.rejection(socket.conn));
      });
    }
    // SPEC-v13 I-3: ilk tam durum sirayla gider (queueState); kurtarma bildirimi, geri alma sirasi ve cevrimici
    // listesi durumdan hemen sonra (deliverState)
    queueState(socket);
    staff.connection(socket);
    bulletinReads.connection(socket);

    socket.on('disconnect', () => {
      const wasActive = !socket.data.kicked;
      detach(socket);
      if (wasActive) notifyOnline(sid);
    });

    // SPEC-v14 2.3: sunucu saati. Oturuma, diske ve suzmeye dokunmaz; yalniz el sikismada dogrulanmis soket buraya gelir.
    socket.on('clock', (ack) => {
      if (typeof ack !== 'function') return;
      const reply = clockReply(socket.data, Date.now());
      if (reply) ack(reply);
    });

    // v50: catisma penceresinin guc onizlemesi. Op degildir: oturuma, gunluge ve geri almaya dokunmaz; yalniz Kriz Masasi. Soket basina
    // en son istek gecerlidir, eskisi { stale } ile doner. op null: pencere kapandi, suren hesap birakilir
    socket.on('battle:preview', async (msg, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const turn = (socket.data.previewTurn || 0) + 1;
      socket.data.previewTurn = turn;
      const s = db.get(sid);
      const by = s && s.profiles.find((p) => p.id === socket.data.profileId);
      if (!by || !isAdmin(by) || socket.data.kicked || closing.has(sid) || !isPlainObj(msg) || !isPlainObj(msg.op)) { reply({ ok: false }); return; }
      const isStale = () => socket.data.previewTurn !== turn || !socket.connected;
      try {
        reply({ ok: true, ...(await battlePreview.run({ s, op: msg.op, wait: msg.wait === true, war, terrainForBattle, isStale })) });
      } catch (e) {
        if (!(e instanceof OpError)) console.warn(`[savas] güç önizlemesi yapılamadı: ${e && e.message}`);
        reply({ ok: false });
      }
    });

    socket.on('op', async (op, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const written = []; // bu istekte yazilan kriz turu dosyalari: op uygulanmadan duserse silinir
      let applied = false;
      let reserved = null; // profil penceresinden ayrilan hak: op reddedilirse geri verilir (SPEC-v13 G-4)
      let throttled = false; // ret sayaci reddetti: jeton toplamina eklenmez (RS-4)
      const tokenKey = `${sid}:${socket.data.tokenHash}`;
      try {
        // SPEC-v13 G-4: bu soketin reddedilen op'lari pencerede tavani astiysa pencere bitene kadar reddedilir
        const rj = socket.data.rejects;
        const tr = tokenRejects.get(tokenKey);
        if ((rj && monoNow() - rj.start < OP_RATE_WINDOW_MS && rj.count >= SOCKET_REJECT_MAX)
          || (tr && monoNow() - tr.start < OP_RATE_WINDOW_MS && tr.count >= TOKEN_REJECT_MAX)) {
          throttled = true;
          throw new OpError('Bu pencereden çok fazla geçersiz işlem geldi. Birkaç saniye bekleyip yeniden deneyin.',
            'Too many invalid actions came from this window. Wait a few seconds and try again.');
        }
        if (socket.data.kicked) throw new OpError('Oturumunuz kapatıldı', 'Your session was closed');
        if (closing.has(sid)) throw new OpError('Komite kapatılıyor', 'The committee is being closed');
        const s = db.get(sid);
        if (!s) throw new OpError('Oturum bulunamadı', 'Session not found');
        // Op sikligi (genel denetim O-1, gece Y-1): profil basina kabul edilen op'lar; Kriz Masasina gevsek sinir
        const sender = s.profiles.find((p) => p.id === socket.data.profileId);
        if (sender) {
          const now = monoNow();
          const max = isAdmin(sender) ? ADMIN_OP_RATE_MAX : OP_RATE_MAX;
          // Delege siniri giris (jeton) basina: ikinci soket ya da yeniden baglanma sayaci sifirlamaz (dogrulama G-4;
          // ayni girisin soketleri ayni jetonu tasir). 14 Aralik 2026: eskiden profil basinaydi; bir tarafin girisini
          // kullanan 50-100 delege tek butceyi paylasip birbirini "cok hizli" reddine dusuruyordu. Kriz Masasi
          // profilleri tek sayacta (gece dogrulamasi D-2): Kriz Masasi yeni admin profili acarak siniri katlayamaz.
          // Hak op'tan once ayrilir (ayni anda gelen op'lar siniri asamaz); op reddedilirse catch geri verir.
          const key = isAdmin(sender) ? `${sid}:*admin` : `${sid}:${sender.id}:${socket.data.tokenHash || ''}`;
          let w = opWindows.get(key);
          if (!w || now - w.start >= OP_RATE_WINDOW_MS) {
            w = { start: now, count: 0 };
            opWindows.set(key, w);
            // Dolunca once suresi gecmis pencereler atilir; etkin bir pencere (baskasinin sayaci) ancak hepsi etkinse
            if (opWindows.size > OP_WINDOWS_MAX) {
              for (const [k, v] of opWindows) if (now - v.start >= OP_RATE_WINDOW_MS) opWindows.delete(k);
              if (opWindows.size > OP_WINDOWS_MAX) opWindows.delete(opWindows.keys().next().value);
            }
          }
          if (w.count >= max) {
            throw new OpError('Çok hızlı işlem yapıyorsunuz. Birkaç saniye bekleyip yeniden deneyin.',
              'You are making changes too fast. Wait a few seconds and try again.');
          }
          w.count++;
          reserved = w;
        }
        if (!op || typeof op !== 'object' || Array.isArray(op) || typeof op.kind !== 'string') {
          throw new OpError('Geçersiz işlem', 'Invalid operation');
        }
        const ctx = {};
        // v24: party:create sifresi account icindedir; unutulursa ozet isleyicide hashPasswordSync ile ana is parcacigini tutar
        const pw = op.kind === 'profile:create' ? op.password
          : op.kind === 'party:create' ? (isPlainObj(op.account) ? op.account.password : undefined)
          : (op.kind === 'profile:update' && op.patch && typeof op.patch === 'object') ? op.patch.password : undefined;
        if (pw !== undefined && pw !== null && pw !== '') {
          const pre = s.profiles.find((p) => p.id === socket.data.profileId);
          // Yetkisiz kisinin sifre ozeti icin CPU harcatmasini onle; asil kontrol applyOp'ta
          if (pre && isAdmin(pre) && validPassword(pw)) ctx.passHash = await hashPassword(pw);
        }
        // SPEC-v11 karar 11: bultene baglanacak gorsellerin ust bilgisi (tur, boyut, ad, kucuk gorunum) dosyalardan
        // okunur ve ctx.media'ya konur: { <gorselId>: ust bilgi }. Yalniz Kriz Masasi icin (delege disk okutamasin);
        // isleyici (server/bulletins.js) diske dokunmaz ve istemcinin soyledigi ture, boyuta guvenmez.
        if ((op.kind === 'bulletin:add' || op.kind === 'bulletin:update') && media && Array.isArray(op.media)) {
          const pre = s.profiles.find((p) => p.id === socket.data.profileId);
          if (pre && isAdmin(pre)) {
            const ids = op.media.slice(0, 8).map((m) => (typeof m === 'string' ? m : (m && typeof m === 'object' && typeof m.id === 'string' ? m.id : '')));
            ctx.media = await media.stat(sid, ids).catch(() => ({}));
          }
        }
        // SPEC-v16 6 (U-22): hazir guncelleme gorselleri ayni kuralla. Kaydet ve guncelle istekteki listeyi, yayin paketin
        // listesini (await'ten once s.prepared'dan) okutur; yalniz Kriz Masasi, en cok 8.
        if (media && (op.kind === 'prepared:save' || op.kind === 'prepared:update' || op.kind === 'prepared:publish')) {
          const pre = s.profiles.find((p) => p.id === socket.data.profileId);
          const ids = pre && isAdmin(pre) ? preparedStatIds(s, op) : [];
          if (ids.length) ctx.media = await media.stat(sid, ids).catch(() => ({}));
        }
        // Otomatik yedekler diskte: yalniz Kriz Masasi icin okunur (delege disk okutamasin), sonuc ctx'te
        if (op.kind === 'backup:list' || op.kind === 'backup:restore') {
          const pre = s.profiles.find((p) => p.id === socket.data.profileId);
          if (pre && isAdmin(pre) && backups) {
            if (op.kind === 'backup:list') {
              ctx.backups = await backups.list(sid).catch(() => null);
            } else {
              ctx.backup = await backups.read(sid, typeof op.id === 'string' ? op.id : '');
            }
          }
        }
        // Catisma: motor ve arazi verisi ctx'te (yalniz Kriz Masasi ag isi yaptirabilir). Gecersiz istek battleSides'ta
        // iki dilli hatayla doner, arazi beklenmez. Gercek motor ayri is parcaciginda hesaplar (server/war-runner.js);
        // handler girdiyi taze durumla yeniden kurar, harita degistiyse iki dilli "Harita degisti" ile reddeder.
        // Tohum prepare icinde op.seed'e yazilir: ayni op nesnesi applyOp'a gider.
        if (op.kind === 'battle:simulate' || op.kind === 'battle:strike') {
          const pre = s.profiles.find((p) => p.id === socket.data.profileId);
          if (pre && isAdmin(pre)) {
            // Sivil kayip ve haber bulteni (SPEC-v6 3): modul ve yerlesim listesi. SPEC-v27 2.7: hesaptan once yuklenir (ilk
            // catismada yerlesim listesinin okunmasi raporu yazan adimin olay dongusu suresine eklenmesin); prepare ctx.civil'i okumaz
            const civil = await loadCivil();
            if (civil && typeof civil.civilianEstimate === 'function') {
              ctx.civil = { civilianEstimate: civil.civilianEstimate, newsText: civil.newsText, nearestPlace: civil.nearestPlace, places: loadPlaces() };
            }
            await warRunner.prepare({
              s, sid, op, ctx, war, terrainForBattle,
              onPhase: (phase) => socket.emit('battle:phase', { phase }),
            });
          }
        }
        if (op.kind === 'intel:scan') {
          const pre = s.profiles.find((p) => p.id === socket.data.profileId);
          if (pre && isAdmin(pre)) {
            const intel = await loadIntel();
            if (intel && typeof intel.detections === 'function') ctx.detections = intel.detections;
            // SPEC-v11 karar 5-6: secenekli tarama ve rapor (gormeyenler, tarama disi ikonlar, taranmayan ciftler)
            if (intel && typeof intel.scanReport === 'function') ctx.scanReport = intel.scanReport;
          }
        }
        // Kriz turlari ayri dosyada (SPEC-v7 1): yalniz Kriz Masasi icin icerik op'tan once diske yazilir ya da diskten
        // okunur. Bu adim SON await'tir: yazilan icerik applyOp'un gordugu durumla ayni olsun diye rev karsilastirilir.
        if (ROUND_KINDS.has(op.kind) && rounds) {
          const pre = s.profiles.find((p) => p.id === socket.data.profileId);
          if (pre && isAdmin(pre)) {
            ctx.rounds = true;
            let meta = null; // yazilacak turun ust bilgisi
            if (op.kind === 'snapshot:list') {
              ctx.roundFiles = await rounds.existing(sid).catch(() => new Set());
            } else if (op.kind === 'snapshot:compare') {
              // SPEC-v9 2.3: iki turun icerigi okunur, ozet handler'da kurulur; okunamayan tur iki dilli hatayla doner
              ctx.compareRounds = {};
              // ayni karsilastirmanin ozeti hazirsa dosyalar yeniden okunup ayristirilmaz (aksam incelemesi DELEGE-1)
              for (const id of cachedCompare(s, op) ? [] : [op.from, op.to]) {
                const head = typeof id === 'string' ? (s.snapshots || []).find((n) => n && n.id === id) : null;
                if (!head || isPlainObj(head.data) || ctx.compareRounds[id]) continue;
                const doc = await rounds.read(sid, head.id).catch(() => null);
                if (doc && isPlainObj(doc.data)) ctx.compareRounds[id] = doc.data;
              }
            } else if (op.kind === 'snapshot:create') {
              meta = prepareRound(op, pre);
            } else if (op.kind === 'prepared:publish') {
              // SPEC-v16 6 (U-23): paket tur istiyorsa icerik op ONCESI durumdan yazilir; istemiyorsa dosya yazilmaz
              const req = preparedRoundRequest(s, op);
              if (req) meta = prepareRound(req, pre);
            } else {
              let ok;
              if (op.kind === 'snapshot:restore') {
                const head = (s.snapshots || []).find((n) => n && n.id === op.id);
                if (head && !isPlainObj(head.data)) ctx.round = await rounds.read(sid, head.id);
                ok = !!head && (isPlainObj(head.data) || !!ctx.round);
              } else {
                ok = isPlainObj(ctx.backup) && ctx.backup.id === op.id;
              }
              // Geri yukleme oncesi otomatik tur: hedef okunabildiyse (yoksa handler iki dilli hatayla duser)
              if (ok) meta = prepareAutoRound(pre);
            }
            // Icerik yazilirken baska op geldiyse (rev degisti) taze durumla yeniden yazilir. Karsilastirma await'in
            // hemen ardinda, applyOp ile ayni senkron adimdadir.
            for (let tries = 0; meta; tries++) {
              if (tries >= ROUND_WRITE_TRIES) {
                throw new OpError('Harita sürekli değişiyor; kayıt noktası alınamadı, yeniden deneyin',
                  'The map keeps changing; the save point could not be taken, try again');
              }
              const rev = s.rev;
              const header = await writeRound(s, meta, written);
              if (s.rev !== rev) continue;
              if (op.kind === 'snapshot:create' || op.kind === 'prepared:publish') ctx.round = header; else ctx.autoRound = header;
              meta = null;
            }
          }
        }
        // Inceleme GV-6: on adim ust bilgiyi okuduktan sonra gorsel "Kaldir" ile silinmis (ya da silinmek uzere) olabilir.
        // applyOp ile ayni senkron adimda yeniden bakilir: silinen kimlik ctx.media'dan duser, isleyici "Gorsel
        // bulunamadi" ile reddeder; bulten silinmis dosyaya baglanamaz.
        if (ctx.media && media) {
          for (const id of Object.keys(ctx.media)) if (media.removedRecently(sid, id)) delete ctx.media[id];
        }
        // await sonrasi profil silinmis/degismis olabilir: taze oku
        const me = s.profiles.find((p) => p.id === socket.data.profileId);
        if (!me || socket.data.kicked) throw new OpError('Giriş bulunamadı', 'Sign-in not found');
        if (closing.has(sid) || db.get(sid) !== s) throw new OpError('Komite kapatılıyor', 'The committee is being closed');
        const beforeState = captureState(s);
        // SPEC-v12 2: geri al / ileri al yalniz bu sekmenin sirasinda calisir (ctx.history; istemci veremez)
        const historyOp = op.kind === 'history:undo' || op.kind === 'history:redo';
        if (historyOp && isAdmin(me)) ctx.history = history.forTab(s, me, socket.data.tab);
        const historyBefore = isAdmin(me) ? captureHistory(s, beforeState) : null;
        const dateBefore = s.settings && s.settings.gameDate;
        const res = applyOp(s, me, op, ctx);
        applied = true;
        // Geri alinabilir hamle bu sekmenin sirasina yazilir; kriz turuna ve yedege donus butun siralari temizler
        const recorded = historyBefore ? history.record(s, { profile: me, tab: socket.data.tab, op, res, before: historyBefore }) : null;
        // Arsivleme ve silme (SPEC-v7 2): dosyalar tasinir, sonra butun soketler iki dilli bildirimle kapanir
        if (res.sessionAction) {
          closing.add(sid);
          let moved;
          try {
            moved = res.sessionAction === 'archive' ? await db.archive(sid) : await db.trash(sid);
          } catch (e) {
            closing.delete(sid);
            throw e;
          }
          reply({ ok: true, data: res.sessionAction === 'archive' ? { archived: true } : { deleted: true, dir: moved && moved.dir } });
          closeSession(sid, SESSION_CLOSED[res.sessionAction]);
          closing.delete(sid);
          return;
        }
        if (res.fx) {
          // yamadan once gider: ekranlar ikonlarin eski halini bu iletiyle tutar
          fxRuns.set(sid, { until: monoNow() + res.fx.durationMs, reportId: res.fx.reportId, watchers: broadcastFx(s, res.fx) });
        }
        delete res.fx;
        const notice = isAdmin(me) ? noteBack(s, me, res, dateBefore) : null; // kayittan once: donus oturumda da durur (v50)
        const run = historyOp ? fxRuns.get(sid) : null;
        if (run && !(s.battles || []).some((b) => b.id === run.reportId && b.applied)) {
          fxRuns.delete(sid);
          if (monoNow() < run.until) for (const sock of socketsOf(sid)) if (run.watchers.has(sock.data.profileId)) sock.emit('battlefx:stop');
        }
        if (!res.readOnly) db.save(sid);
        for (const k of res.kick) kickProfile(sid, k.profileId, k);
        if (!res.readOnly) broadcast(s, beforeState, res);
        notifyMap(s, notice, socket);
        if (res.kick.length) notifyOnline(sid);
        // SPEC-v16 2.2: rol ya da profil degisti; personel modulleri alici kumesini yeniden hesaplar
        if (!res.readOnly && res.changed.profiles.size) staff.profilesChanged(sid);
        // Silinen ya da sinir yuzunden dusen kriz turlarinin dosyalari; ad degisimi dosyada da (SPEC-v7 1.2)
        if (rounds && Array.isArray(res.removedRounds)) {
          for (const id of res.removedRounds) await rounds.remove(sid, id);
        }
        if (rounds && res.renamedRound) {
          const rn = res.renamedRound;
          await rounds.rename(sid, rn.id, rn.name, rn.nameEn).catch((e) => {
            console.error(`[kayıt] ${sid}/${rn.id} adı dosyada değişmedi / name not changed in the file: ${e.message}`);
          });
        }
        delete res.removedRounds;
        delete res.renamedRound;
        // SPEC-v11 karar 11: bultenden cikarilan ve silinen bultenin gorsel dosyalari (yama gittikten sonra)
        if (media && Array.isArray(res.removedMedia) && res.removedMedia.length) {
          await media.remove(sid, res.removedMedia).catch((e) => {
            console.error(`[gorsel] ${sid}: dosyalar silinemedi / files could not be deleted: ${e.message}`);
          });
        }
        delete res.removedMedia;
        // Ack verisi: delege icin ops zaten redakte eder; yine de yalniz bilinen alanlar gider
        let data = res.data || {};
        if (!isAdmin(me)) {
          data = data.item ? { item: data.item } : {};
          if (data.item) {
            const raw = s.items.find((i) => i.id === data.item.id);
            data.item = raw ? viewOfItem(me, raw, s.layers.find((l) => l.id === raw.layerId), s.unitTypes, intelSaltOf(s), econContextFor(s, me)) : null;
            if (!data.item) data = {};
          }
        }
        // SPEC-v12 2: sirasi degisen Kriz Masasi sekmesi yeni durumu yanitla alir (history; tooBig: hamle tek adim
        // tavanini astigi icin siraya girmedi). Baska sekmelerin sirasi da degistiyse onlara olay gider.
        if ((recorded || historyOp) && isAdmin(me) && socket.data.tab) {
          const state = history.info(s, me, socket.data.tab);
          if (recorded && recorded.tooBig) state.tooBig = true;
          if (recorded && (recorded.cleared || recorded.evicted)) notifyHistory(sid, socket);
          reply({ ok: true, data, history: state });
          return;
        }
        if (recorded && (recorded.cleared || recorded.evicted)) notifyHistory(sid);
        reply({ ok: true, data });
      } catch (e) {
        // Op uygulanmadiysa on adimda yazilan tur dosyalari kalmasin (baslik eklenmedi)
        if (!applied && rounds) for (const id of written) rounds.remove(sid, id).catch(() => {});
        // SPEC-v13 G-4: reddedilen op profilin ortak butcesinden dusmez, bu soketin ret sayacina yazilir
        if (!applied) {
          if (reserved && reserved.count > 0) reserved.count--;
          const now = monoNow();
          const rj = socket.data.rejects;
          if (!rj || now - rj.start >= OP_RATE_WINDOW_MS) socket.data.rejects = { start: now, count: 1 };
          else rj.count++;
          if (!throttled) {
            const tr = tokenRejects.get(tokenKey);
            if (!tr || now - tr.start >= OP_RATE_WINDOW_MS) {
              tokenRejects.set(tokenKey, { start: now, count: 1 });
              if (tokenRejects.size > OP_WINDOWS_MAX) {
                for (const [k, v] of tokenRejects) if (now - v.start >= OP_RATE_WINDOW_MS) tokenRejects.delete(k);
                if (tokenRejects.size > OP_WINDOWS_MAX) tokenRejects.delete(tokenRejects.keys().next().value);
              }
            } else tr.count++;
          }
        }
        reply({ ok: false, ...publicError(e) });
      }
    });
  });

  return {
    kickProfile, disconnectToken, broadcastState, onlineList, notifyLockLost, notifyLocalBackup, lockWarning: () => lockWarning,
    // SPEC-v13 G-1 / I-3: suzulmus durumun kac kez kuruldugu ve bagli soket sayaclari (olcum ve testler)
    stateBuilds: () => stateBuilds,
    socketCounts: () => Object.fromEntries(liveCount),
    // Kapanista suren catisma hesaplari durdurulur (bekleyen op iki dilli hatayla doner)
    closeWar: () => { warRunner.close(); battlePreview.close(); },
    warmNewest, // SPEC-v47 D4
    warmBeforeOpen,
    eventLimiter, // SPEC-v18 4: sayaclar ve tekrar bekletmesi (index.js el sikismaya baglar)
  };
}
