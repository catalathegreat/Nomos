// Kriz bulteni ve tur karsilastirmasi op'lari (docs/SPEC-v9.md 2.1 ve 2.3). Kurgusal Model BM kriz haritasi oyunu.
// ops.js'teki registerTerritoryOps kalibi: handler'lar burada, ops.js yalniz kaydeder.
//
// bulletin:add    { text, visibility }        yalniz Kriz Masasi; tavan BULLETINS_MAX (eskiler silinmez, yenisi reddedilir)
// bulletin:update { id, text?, visibility? }  updatedAt yalniz metin degisince oynar: gorunurlugu degisip bulteni yine
//                                              goren delegenin kopyasi ayni kalir, yama ve "yeni" isareti gitmez
// bulletin:delete { id }                      son bulten silinince alan oturumdan kalkar (bos liste diske yazilmaz)
// bulletin:pin   { id }                       SPEC-v14 4.1: listenin basina sabitler (en cok BULLETIN_PINNED_MAX).
// bulletin:unpin { id }                       updatedAt oynamaz (kimsede "yeni" isareti ya da sayi olusmaz); ayni duruma
//                                              ikinci cagri readOnly. bulletin:update { ...old } ile basladigi icin
//                                              duzenlenen sabit bulten sabit kalir, istekteki pinned yok sayilir.
// snapshot:compare { from, to }               salt okunur (rev, gunluk, yayin yok). from bir tur kimligi; to bir tur
//                                              kimligi ya da 'current' (simdiki durum). Tur icerigi diskteyse realtime.js
//                                              on adimi okur ve ctx.compareRounds'a koyar ({ <turId>: icerik }); ham tur
//                                              istemciye gitmez, yalniz ozet (compareRounds).
// Delege bu op'lari hic calistiramaz (admin bayragi; hata metni kimligin varligini soylemez).
//
// SPEC-v11 karar 11 (gorselli bulten): bulletin:add ve bulletin:update `media` alir: gorsel kimlikleri (ya da { id }
// nesneleri), tam ve sirali liste, en fazla BULLETIN_MEDIA_MAX. Bulten = istege bagli not + gorseller, en az biri dolu.
// Isleyici diske dokunmaz: yeni baglanan kimligin ust bilgisi ctx.media'dan gelir (realtime.js on adimi dosyadan okur;
// istemcinin soyledigi tur, boyut ve ada guvenilmez). Baska bultene bagli kimlik kabul edilmez. Listeden cikan ve
// silinen bultenin kimlikleri sonucta removedMedia ile doner; dosyalari realtime.js siler. updatedAt metin ya da
// gorsel listesi degisince oynar, yalniz gorunurluk degisince oynamaz.
//
// SPEC-v15 6 (haritaya ilistirme): bulletin:add ve bulletin:update `place` ({ lat, lng, zoom? }) ve `itemId` alir.
// Birbirini dislar (ikisi birden dolu: iki dilli hata). update'te undefined korur, null kaldirir, biri yazilinca oteki
// kalkar. Konum dogrulamasi shared/views.js parseView (yakinlik istege bagli). Yeni baglanan oge s.items icinde olmali;
// duzenlenen bultenin zaten tasidigi (silinmis olabilen) kimlik yeniden gonderilirse kabul edilir (duzenleme bagi
// korur). Konum degisikligi updatedAt'i oynatmaz (sabitleme gibi): delegede "Guncellendi" cikmaz.
import { newId } from '../shared/schema.js';
import {
  BULLETINS_MAX, BULLETIN_TEXT_MAX, BULLETIN_MEDIA_MAX, MEDIA_ID_RE, bulletinText, bulletinVisibility, pruneBulletinVisibility,
  normalizeMedia, bulletinMediaIds, BULLETIN_PINNED_MAX, isPinned, bulletinPlace, isBulletinItemId, bulletinSource,
} from '../shared/bulletins.js';
import { countryNameOf } from './country-names.js';
import { sameJson } from './ops-helpers.js';
import { editStamp } from '../shared/edit-stamp.js';
import { dropBulletinReads } from '../shared/bulletin-reads.js';
import { newsCards, newsDiff, newsLines, newsBlock, publicName } from '../shared/gov-news.js';
import { econView } from '../shared/econ-link.js';
import { worldInputs } from '../shared/world-inputs.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const COMPARE_ROWS_MAX = 200;
const TITLE_CHARS = 80;

const shortText = (text) => (text.length > TITLE_CHARS ? `${text.slice(0, TITLE_CHARS - 1)}…` : text);

// Oturumun profil ve grup kimlikleri (gorunurluk listesi bunlara gore temizlenir)
function idSets(s) {
  return {
    profileIds: new Set((s.profiles || []).map((p) => p.id)),
    groupIds: new Set((s.groups || []).map((g) => g.id)),
  };
}

// Profil ya da grup silindikten sonra (ops.js prunePartiesAfterDelete): degisen bultenler changed'e yazilir
export function pruneBulletinsAfterDelete(s, r) {
  if (!Array.isArray(s.bulletins) || !s.bulletins.length) return;
  const { profileIds, groupIds } = idSets(s);
  let any = false;
  const next = s.bulletins.map((b) => {
    const n = pruneBulletinVisibility(b, profileIds, groupIds);
    if (n !== b) { any = true; r.changed.bulletins.add(b.id); }
    return n;
  });
  if (any) s.bulletins = next;
}

// ---------------------------------------------------------------- tur karsilastirmasi

const itemName = (it) => ({ title: typeof it.title === 'string' ? it.title : '', titleEn: typeof it.titleEn === 'string' ? it.titleEn : '' });
const layerName = (l) => (l ? { name: l.name || '', nameEn: l.nameEn || '' } : { name: '', nameEn: '' });

function countryName(code, ov) {
  if (ov && (ov.name || ov.nameEn)) return { name: ov.name || '', nameEn: ov.nameEn || '' };
  const ne = countryNameOf(code);
  return { name: ne ? ne.nameTr || ne.name || code : code, nameEn: ne ? ne.name || ne.nameTr || code : code };
}

// Iki varlik arasinda degisen alan adlari (updatedAt ve tahmin tohumu sayilmaz, SPEC-v25 7.7), sirali. Esit oge (en sik durum) tek yuruyuste biter.
function changedFields(a, b) {
  const out = [];
  if (a === b) return out;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'updatedAt' || k === 'intelSeed' || k === 'cover') continue;
    if (!sameJson(a[k], b[k])) out.push(k);
  }
  return out.sort();
}

function capped(rows) {
  return { total: rows.length, rows: rows.slice(0, COMPARE_ROWS_MAX) };
}

export function battleTitle(report, factions, lang = 'tr') {
  const byId = new Map((factions || []).map((f) => [f.id, f]));
  const sides = Array.isArray(report.sides) ? report.sides : [];
  const names = sides.map((side) => {
    const list = Array.isArray(side && side.factions) ? side.factions : [];
    const out = [];
    for (const f of list) {
      const id = typeof f === 'string' ? f : (f && f.id);
      const live = id ? byId.get(id) : null;
      const name = (live && live.name) || (isObj(f) && typeof f.name === 'string' ? f.name : '');
      if (name && !out.includes(name)) out.push(name);
    }
    // Tarafi olmayan hedef (sehir, tesis): motorun yan adi; yoksa "Türkiye → " diye biterdi
    return out.join(', ') || (side && ((lang === 'en' && side.labelEn) || (typeof side.label === 'string' && side.label))) || '';
  });
  return names.join(report.mode === 'strike' ? ' → ' : ' × ');
}

// a: eski icerik, b: yeni icerik ({ layers, items, countries, factions, battles }; tur icerigi ya da oturumun kendisi).
// Doner: { items: { added, removed, changed }, countries: { added, removed, changed }, battles } her biri
// { total, rows } (en fazla COMPARE_ROWS_MAX satir). Girdiler degistirilmez. SPEC-v44 3.2 (B-03): iki yandan birinde ulke durumu varsa
// govs (masanin gordugu degerler) ve news (bultene girebilecek, herkese acik satirlar) da doner. people: { profiles, groups } (kayitta yok).
export function compareRounds(a, b, people = {}) {
  const A = isObj(a) ? a : {};
  const B = isObj(b) ? b : {};
  const layersA = new Map((Array.isArray(A.layers) ? A.layers : []).map((l) => [l.id, l]));
  const layersB = new Map((Array.isArray(B.layers) ? B.layers : []).map((l) => [l.id, l]));
  const itemsA = new Map((Array.isArray(A.items) ? A.items : []).filter(isObj).map((i) => [i.id, i]));
  const itemsB = new Map((Array.isArray(B.items) ? B.items : []).filter(isObj).map((i) => [i.id, i]));
  const itemRow = (it, layers, fields) => ({
    id: it.id, ...itemName(it), type: it.type || '', layer: layerName(layers.get(it.layerId)), ...(fields ? { fields } : {}),
  });
  const added = [];
  const removed = [];
  const changed = [];
  for (const [id, it] of itemsB) {
    const old = itemsA.get(id);
    if (!old) added.push(itemRow(it, layersB));
    else {
      const fields = changedFields(old, it);
      if (fields.length) changed.push(itemRow(it, layersB, fields));
    }
  }
  for (const [id, it] of itemsA) if (!itemsB.has(id)) removed.push(itemRow(it, layersA));

  const cA = isObj(A.countries) ? A.countries : {};
  const cB = isObj(B.countries) ? B.countries : {};
  const cAdded = [];
  const cRemoved = [];
  const cChanged = [];
  for (const code of Object.keys(cB).sort()) {
    const ov = cB[code];
    if (!isObj(ov)) continue;
    if (!isObj(cA[code])) cAdded.push({ code, ...countryName(code, ov) });
    else {
      const fields = changedFields(cA[code], ov);
      if (fields.length) cChanged.push({ code, ...countryName(code, ov), fields });
    }
  }
  for (const code of Object.keys(cA).sort()) {
    if (isObj(cA[code]) && !isObj(cB[code])) cRemoved.push({ code, ...countryName(code, cA[code]) });
  }

  // Iki tur arasinda uygulanan catismalar: yeni durumda uygulanmis, eski durumda yok ya da uygulanmamis
  const wasApplied = new Set((Array.isArray(A.battles) ? A.battles : []).filter((x) => isObj(x) && x.applied === true).map((x) => x.id));
  const battles = (Array.isArray(B.battles) ? B.battles : [])
    .filter((x) => isObj(x) && x.applied === true && !wasApplied.has(x.id))
    .map((x) => ({
      id: x.id,
      title: battleTitle(x, B.factions),
      ...(battleTitle(x, B.factions, 'en') !== battleTitle(x, B.factions) ? { titleEn: battleTitle(x, B.factions, 'en') } : {}),
      mode: x.mode === 'strike' ? 'strike' : 'battle',
      appliedAt: Number.isFinite(x.appliedAt) ? x.appliedAt : 0,
      ...(typeof x.gameDate === 'string' && x.gameDate ? { gameDate: x.gameDate } : {}),
    }))
    .sort((x, y) => x.appliedAt - y.appliedAt);

  return {
    items: { added: capped(added), removed: capped(removed), changed: capped(changed) },
    countries: { added: capped(cAdded), removed: capped(cRemoved), changed: capped(cChanged) },
    battles: capped(battles),
    ...compareGovs(A, B, people),
  };
}

// Kayit icerigi kur, tarih, bag ve olaylari ust alanlarda tutar (server/ops-helpers.js roundContent); oturum settings'te
const asState = (x, people) => ({ ...people, ...x, settings: isObj(x.settings) ? x.settings : { gameDate: x.gameDate || '', fx: x.fx, ties: x.ties, crises: x.crises } });
const baseName = (code) => { const n = countryName(code, null); return { tr: n.name, en: n.nameEn }; };
function compareGovs(A, B, people) {
  if (![A, B].some((x) => isObj(x.govs) && Object.keys(x.govs).length)) return {};
  const [a, b] = [A, B].map((x) => asState(x, people));
  const desk = (st) => {
    const world = worldInputs(st);
    return newsCards(st, (card) => econView(card, { fx: st.settings.fx, gameDate: st.settings.gameDate, world: world.of(card.id) }).card);
  };
  const named = (st, id) => {
    if (id.length === 3) return countryName(id, isObj(st.countries) ? st.countries[id] : null);
    const it = (Array.isArray(st.items) ? st.items : []).find((x) => isObj(x) && x.id === id) || {};
    return { name: it.title || it.titleEn || 'Ülke', nameEn: it.titleEn || it.title || 'Country' };
  };
  const rows = newsDiff(desk(a), desk(b)).map(({ weight: _w, ...x }) => ({ ...x, ...named(x.gone ? a : b, x.id) })); // eslint-disable-line no-unused-vars
  return { govs: capped(rows), news: newsBlock(newsLines(newsCards(a), newsCards(b), (id) => publicName(b, id, baseName))) };
}

// ---------------------------------------------------------------- kayit

// Bulten alanlarinin dogrulamasi (SPEC-v16 6: hazir guncelleme islemleri server/prepared.js ayni kurallari ve ayni
// iki dilli metinleri kullanir). Isleyiciler yalniz okur; yazim cagirana kalir.
export function bulletinChecks(fail) {
  const emptyBulletin =() => fail('Bülten boş olamaz: bir not yazın ya da görsel ekleyin', 'The bulletin cannot be empty: write a note or add an image');
  // Istekteki metin: dize, kirpilmis, 1-2000 karakter. allowEmpty: gorseli olan bultende not bos kalabilir.
  const textOf = (v, allowEmpty = false) => {
    const text = bulletinText(v);
    if (text === null) fail('Bülten metni yazı olmalı', 'The bulletin text must be text');
    if (!text && !allowEmpty) emptyBulletin();
    if (text.length > BULLETIN_TEXT_MAX) {
      fail(`Bülten metni en fazla ${BULLETIN_TEXT_MAX} karakter olabilir`, `The bulletin text can be at most ${BULLETIN_TEXT_MAX} characters`);
    }
    return text;
  };
  // Istekteki gorsel listesi: kimlik dizisi ya da { id } nesneleri. Doner: sirali kimlik dizisi
  const mediaIdsOf = (v) => {
    const bad = () => fail('Geçersiz görsel listesi', 'Invalid image list');
    if (!Array.isArray(v)) bad();
    if (v.length > BULLETIN_MEDIA_MAX) {
      fail(`Bir bültene en fazla ${BULLETIN_MEDIA_MAX} görsel eklenebilir`, `A bulletin can have at most ${BULLETIN_MEDIA_MAX} images`);
    }
    const ids = v.map((m) => (typeof m === 'string' ? m : (isObj(m) && typeof m.id === 'string' ? m.id : '')));
    if (ids.some((id) => !MEDIA_ID_RE.test(id)) || new Set(ids).size !== ids.length) bad();
    return ids;
  };
  // Kimliklerin ust bilgisi. own: bu bultenin bugunku gorselleri (Map kimlik -> kayit; oldugu gibi kalir).
  // Yeni baglanan kimlik baska bultende olamaz ve dosyasi diskte olmali (ctx.media).
  // SPEC-v16 6 (U-21): hazir guncellemeler de sahip sayilir; yayin kendi paketinin gorsellerini exceptPrepared ile
  // bultene gecirir (paket ayni adimin sonunda silinir).
  const mediaOf = (s, ids, ctx, own = null, { exceptPrepared = '' } = {}) => ids.map((id) => {
    if (own && own.has(id)) return own.get(id);
    if ((Array.isArray(s.bulletins) ? s.bulletins : []).some((b) => bulletinMediaIds(b).includes(id))) {
      fail('Bu görsel başka bir bültene bağlı', 'This image is already attached to another bulletin');
    }
    if ((Array.isArray(s.prepared) ? s.prepared : []).some((p) => isObj(p) && p.id !== exceptPrepared && bulletinMediaIds(p).includes(id))) {
      fail('Bu görsel başka bir bültene ya da hazır güncellemeye bağlı', 'This image is already attached to another bulletin or prepared update');
    }
    const m = normalizeMedia(isObj(ctx) && isObj(ctx.media) ? ctx.media[id] : null);
    if (!m || m.id !== id) fail('Görsel bulunamadı; yeniden yükleyin', 'Image not found; upload it again');
    return m;
  });
  const visOf = (s, v) => {
    if (v !== undefined && v !== null && !isObj(v)) fail('Geçersiz görünürlük', 'Invalid visibility');
    const { profileIds, groupIds } = idSets(s);
    return pruneBulletinVisibility({ visibility: bulletinVisibility(v) }, profileIds, groupIds).visibility;
  };
  // SPEC-v15 6: istekteki konum ve oge bagi. Doner: { place, itemId }; her biri undefined (istekte yok: degismez),
  // null (kaldir) ya da gecerli deger. keepItemId: duzenlenen bultenin zaten tasidigi kimlik (sarkan da olsa kabul).
  const given = (v) => v !== undefined && v !== null;
  const placeOf = (v) => {
    const p = bulletinPlace(v);
    if (!p) fail('Geçersiz konum', 'Invalid location');
    return p;
  };
  const itemLinkOf = (s, v, keepItemId) => {
    if (!isBulletinItemId(v)) fail('Geçersiz öğe bağı', 'Invalid item link');
    if (v !== keepItemId && !(Array.isArray(s.items) ? s.items : []).some((it) => it.id === v)) {
      fail('Bağlanacak öğe bulunamadı', 'The item to link was not found');
    }
    return v;
  };
  const anchorOf = (s, op, keepItemId = '') => {
    if (given(op.place) && given(op.itemId)) {
      fail('Bülten ya bir yere ya da bir öğeye bağlanır, ikisine birden değil', 'A bulletin can be linked to a place or to an item, not both');
    }
    return {
      place: given(op.place) ? placeOf(op.place) : op.place === null ? null : undefined,
      itemId: given(op.itemId) ? itemLinkOf(s, op.itemId, keepItemId) : op.itemId === null ? null : undefined,
    };
  };
  // Bultene uygular (yerinde): biri yazilinca oteki kalkar; null kaldirir; undefined dokunmaz
  const applyAnchor = (b, { place, itemId }) => {
    if (place) { b.place = place; delete b.itemId; } else if (place === null) delete b.place;
    if (itemId) { b.itemId = itemId; delete b.place; } else if (itemId === null) delete b.itemId;
  };
  // SPEC-v44 2.3: haberin kaynagi. undefined dokunmaz, null ya da '' kaldirir
  const sourceOf = (op) => {
    if (op.source === undefined) return undefined;
    if (op.source === null || op.source === '') return null;
    if (!bulletinSource(op.source)) fail('Geçersiz haber kaynağı', 'Invalid news source');
    return op.source;
  };
  const applySource = (b, src) => { if (src) b.source = src; else if (src === null) delete b.source; };
  return { emptyBulletin, textOf, mediaIdsOf, mediaOf, visOf, given, anchorOf, applyAnchor, sourceOf, applySource };
}

export function registerBulletinOps(H, helpers) {
  const { fail, setTitle } = helpers;
  const { emptyBulletin, textOf, mediaIdsOf, mediaOf, visOf, anchorOf, applyAnchor, sourceOf, applySource } = bulletinChecks(fail);
  // Gunluk basligi: not varsa notun basi; yalniz gorselden olusan bultende "2 görsel" / "2 images"
  const titleOf = (r, b) => {
    const n = bulletinMediaIds(b).length;
    if (b.text || !n) { setTitle(r, shortText(b.text), shortText(b.text)); return; }
    setTitle(r, `${n} görsel`, n === 1 ? '1 image' : `${n} images`);
  };
  const indexOf = (s, id) => (Array.isArray(s.bulletins) ? s.bulletins.findIndex((b) => b.id === id) : -1);
  const notFound = () => fail('Bülten bulunamadı', 'Bulletin not found');

  H['bulletin:add'] = { admin: true, fn(s, P, op, r, ctx) {
    const mediaIds = op.media === undefined || op.media === null ? [] : mediaIdsOf(op.media);
    const text = textOf(op.text === undefined && mediaIds.length ? '' : op.text, mediaIds.length > 0);
    const list = Array.isArray(s.bulletins) ? s.bulletins : [];
    if (list.length >= BULLETINS_MAX) {
      fail(`Bu komitede en fazla ${BULLETINS_MAX} bülten olabilir; yeni bülten için eskilerden birini silin`,
        `This committee can have at most ${BULLETINS_MAX} bulletins; delete an old one to post a new one`);
    }
    const visibility = visOf(s, op.visibility);
    const anchor = anchorOf(s, op);
    const src = sourceOf(op);
    // SPEC-v16 6: ctx.exceptPrepared yalniz sunucunun kendi prepared:publish cagrisinda dolu (istemci ctx yazamaz)
    const media = mediaOf(s, mediaIds, ctx, null, { exceptPrepared: isObj(ctx) && typeof ctx.exceptPrepared === 'string' ? ctx.exceptPrepared : '' });
    const ids = new Set(list.map((b) => b.id));
    let id = newId('bn');
    while (ids.has(id)) id = newId('bn');
    const now = Date.now();
    const b = { id, text, createdAt: now, updatedAt: now, visibility };
    // gorselsiz bultende alan hic yazilmaz (diskteki ve teldeki bicim SPEC-v9'daki ile ayni)
    if (media.length) b.media = media;
    // SPEC-v15 6: konum ya da oge bagi yalniz doluyken (konumsuz bulten bugunkuyle ayni anahtarlar)
    applyAnchor(b, anchor);
    applySource(b, src);
    s.bulletins = [...list, b];
    r.changed.bulletins.add(id);
    r.target = id;
    titleOf(r, b);
    r.data = { bulletin: b };
  } };

  H['bulletin:update'] = { admin: true, fn(s, P, op, r, ctx) {
    const idx = indexOf(s, op.id);
    if (idx < 0) notFound();
    const old = s.bulletins[idx];
    // SPEC-v46 Y7: ifStamp kutunun acildigi andaki kaydin ozeti (shared/edit-stamp.js)
    if (op.ifStamp !== undefined && op.ifStamp !== editStamp(old)) {
      fail('Bu bülten öteki masada değişti; kutu güncel görünürlüğüyle açık kaldı, bakıp yeniden kaydedin', 'This bulletin changed at the other desk; the box stays open with the current visibility, check it and save again');
    }
    const next = { ...old };
    // SPEC-v15 6: once dogrula (hata oturumu degistirmez), metin ve gorsel kurallarindan bagimsiz; updatedAt oynamaz
    applyAnchor(next, anchorOf(s, op, typeof old.itemId === 'string' ? old.itemId : ''));
    applySource(next, sourceOf(op));
    const oldMedia = Array.isArray(old.media) ? old.media : [];
    let media = oldMedia;
    if (op.media !== undefined && op.media !== null) {
      media = mediaOf(s, mediaIdsOf(op.media), ctx, new Map(oldMedia.map((m) => [m.id, m])));
    }
    if (op.text !== undefined) {
      const text = textOf(op.text, media.length > 0);
      if (text !== old.text) { next.text = text; next.updatedAt = Date.now(); }
    } else if (!old.text && !media.length) {
      emptyBulletin();
    }
    let removed = [];
    if (media.map((m) => m.id).join() !== oldMedia.map((m) => m.id).join()) {
      if (media.length) next.media = media; else delete next.media;
      next.updatedAt = Date.now();
      const kept = new Set(media.map((m) => m.id));
      removed = oldMedia.map((m) => m.id).filter((id) => !kept.has(id));
    }
    if (op.visibility !== undefined) next.visibility = visOf(s, op.visibility);
    r.target = old.id;
    titleOf(r, next);
    if (sameJson(next, old)) { r.readOnly = true; r.data = { bulletin: old }; return; }
    s.bulletins = s.bulletins.map((b, i) => (i === idx ? next : b));
    r.changed.bulletins.add(old.id);
    if (removed.length) r.removedMedia = removed;
    r.data = { bulletin: next };
  } };

  H['bulletin:delete'] = { admin: true, fn(s, P, op, r) {
    const idx = indexOf(s, op.id);
    if (idx < 0) notFound();
    const old = s.bulletins[idx];
    const rest = s.bulletins.filter((b, i) => i !== idx);
    if (rest.length) s.bulletins = rest;
    else delete s.bulletins;
    // v19 okundu bilgisi: silinen bultenin okuma kaydi da gider (bulten islemleri geri alinamaz, server/undo.js)
    dropBulletinReads(s, old.id);
    r.changed.bulletins.add(old.id);
    r.target = old.id;
    titleOf(r, old);
    const removed = bulletinMediaIds(old);
    if (removed.length) r.removedMedia = removed;
    r.data = {};
  } };

  // SPEC-v14 4.1: sabitle / sabitlemeyi kaldir. Gorunurluk degismez; delegenin kopyasi yalniz bulteni zaten goruyorsa
  // degisir (realtime.js genel bulten yolu), gormedigi bultende yama ve rev artisi olmaz.
  const setPinned = (s, op, r, on) => {
    const idx = indexOf(s, op.id);
    if (idx < 0) notFound();
    const old = s.bulletins[idx];
    r.target = old.id;
    titleOf(r, old);
    if (isPinned(old) === on) { r.readOnly = true; r.data = { bulletin: old }; return; }
    if (on && s.bulletins.filter(isPinned).length >= BULLETIN_PINNED_MAX) {
      fail(`En fazla ${BULLETIN_PINNED_MAX} bülten sabitlenebilir; önce birinin sabitlemesini kaldırın`,
        `At most ${BULLETIN_PINNED_MAX} bulletins can be pinned; unpin one first`);
    }
    const next = { ...old };
    if (on) next.pinned = true; else delete next.pinned;
    s.bulletins = s.bulletins.map((b, i) => (i === idx ? next : b));
    r.changed.bulletins.add(old.id);
    r.data = { bulletin: next };
  };
  H['bulletin:pin'] = { admin: true, fn(s, P, op, r) { setPinned(s, op, r, true); } };
  H['bulletin:unpin'] = { admin: true, fn(s, P, op, r) { setPinned(s, op, r, false); } };

  // Iki tur ya da bir tur ile simdiki durum. Eski olan her zaman "from": istemci sirayi dert etmez.
  H['snapshot:compare'] = { admin: true, fn(s, P, op, r, ctx) {
    r.readOnly = true;
    const { fromId, toId } = compareIds(op);
    if (!fromId || !toId) fail('Karşılaştırılacak iki kayıt seçin', 'Choose two save points to compare');
    if (fromId === toId) fail('Aynı kayıt kendisiyle karşılaştırılamaz', 'A save point cannot be compared with itself');
    const files = isObj(ctx.compareRounds) ? ctx.compareRounds : {};
    const cached = cachedCompare(s, op);
    const side = (id) => {
      if (id === 'current') {
        return { meta: { current: true }, data: s, at: Infinity, ord: Infinity };
      }
      const list = Array.isArray(s.snapshots) ? s.snapshots : [];
      const ord = list.findIndex((n) => isObj(n) && n.id === id);
      const head = ord >= 0 ? list[ord] : null;
      if (!head) fail('Kayıt noktası bulunamadı', 'Save point not found');
      const data = isObj(head.data) ? head.data : (isObj(files[id]) ? files[id] : null);
      if (!data && !cached) {
        fail('Bu kayıt noktasının dosyası yok ya da bozuk; karşılaştırılamaz',
          'This save point\'s file is missing or damaged; it cannot be compared');
      }
      const at = Number.isFinite(head.createdAt) ? head.createdAt : 0;
      return { meta: { id: head.id, name: head.name || '', nameEn: head.nameEn || '', createdAt: at }, data, at, ord };
    };
    let a = side(fromId);
    let b = side(toId);
    // ayni milisaniyede alinan turlarda listedeki sira karar verir
    if (a.at > b.at || (a.at === b.at && a.ord > b.ord)) [a, b] = [b, a];
    const result = cached || compareRounds(a.data, b.data, { profiles: s.profiles, groups: s.groups });
    if (!cached) compareCache.set(s, { key: compareKey(s, fromId, toId), result });
    r.data = { compare: { from: a.meta, to: b.meta, ...result } };
  } };
}

// Aksam incelemesi DELEGE-1: buyuk turda iki tur dosyasinin ayristirilmasi (her biri ~1 sn) art arda tiklamada tekrar
// etmesin diye komite basina SON karsilastirmanin ozeti tutulur (kucuk: listeler 200 satirla sinirli). Tur icerigi
// yazildiktan sonra degismez; simdiki durum isin icindeyse anahtar rev'i de tasir. Komite bellekten cikip geri yuklenince
// nesne degisir, WeakMap kaydi kendiliginden duser.
const compareCache = new WeakMap(); // oturum -> { key, result }

function compareIds(op) {
  const fromId = typeof op.from === 'string' ? op.from : '';
  const toId = op.to === undefined || op.to === null || op.to === '' || op.to === 'current' ? 'current' : (typeof op.to === 'string' ? op.to : '');
  return { fromId, toId };
}

function compareKey(s, fromId, toId) {
  const pair = [fromId, toId].sort().join('|');
  return fromId === 'current' || toId === 'current' ? `${pair}|${s.rev}` : pair;
}

// Ayni iki tur (ve simdiki durumda ayni rev) icin onceki ozet; yoksa null. realtime.js on adimi bunu gorurse tur
// dosyalarini okumaz.
export function cachedCompare(s, op) {
  if (!s || !op) return null;
  const { fromId, toId } = compareIds(op);
  if (!fromId || !toId || fromId === toId) return null;
  const hit = compareCache.get(s);
  return hit && hit.key === compareKey(s, fromId, toId) ? hit.result : null;
}
