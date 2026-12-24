// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v17 B: tur oynaticisinin saf cekirdegi (DOM yok, store yok).
// Node testinde dogrudan sinanir. Icerik:
// - composeRoundState(raw, data): canli durum + turun harita verisi (onizleme gorunumunun tabani). raw degismez.
// - publicRoundView(raw, data): sunumdaki onizleme (K-4). Turda herkese acik VE canlida ayni kimlik varsa canlida da
//   herkese acik olan gosterilir; canlida silinmis olan turdaki haliyle kalir. Suzme filterStateFor + PUBLIC_VIEWER;
//   ek kural yalniz daraltir.
// - stripText(round, { presenting, n, m }): seridin ve ekran okuyucu duyurusunun metni (K-3: sunumda tur adi yok).
// - playlist(list), gotoOptions, keyAction, createRoundCache (LRU, en cok 3), dateText.
import { filterStateFor, canSeeEntity, canSeeLayerItself, fxUsage, fxForViewer, withFx, withTies, withPacts, hideRelationCodes } from '/shared/visibility.js';
import { PUBLIC_VIEWER } from '/shared/public-viewer.js';
import { formatGameDate, TIMES_OF_DAY, WEATHERS, DEFAULT_CONDITIONS } from '/shared/schema.js';
import { manualRounds } from '/shared/rounds.js';
import { t, pick, label } from '/shared/i18n.js';
import { renumberListOrder } from '/shared/list-order.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => isObj(o) && Object.prototype.hasOwnProperty.call(o, k);

export const NOW_KEY = 'now';
export const CACHE_MAX = 3;

// Turun harita verisi: dizi alanlar, nesne alanlar. Turda olmayan (eski bicim) ya da turu bozuk alan canlidan gelir
// (geri yuklemenin kurali: server/ops.js restoreContent, routes.js eski tur temizligi).
const ARRAY_KEYS = ['layers', 'items', 'palette', 'factions', 'unitTypes', 'battles', 'lastSeen']; // lastSeen: v19 son bilinen konum
const OBJECT_KEYS = ['countries', 'relations', 'balance', 'govs']; // govs: SPEC-v35 hukumet kartlari (v35 son inceleme)

// raw: store.raw (canli, Kriz Masasinin tam durumu). data: tur icerigi (sunucudan, temizlenmis, hamda olmayan anahtar
// yok). Profiller, gruplar, bultenler, gunluk, cevrimici ve me canlidan. Oyun tarihi ve kosullar turdan: turda tarih
// anahtari yoksa tarih bos (eski turda canli tarihi gostermek yaniltir; serit "kaydedilmemis" der).
export function composeRoundState(raw, data) {
  const base = isObj(raw) ? raw : {};
  if (!isObj(data)) return base;
  const out = { ...base };
  for (const k of ARRAY_KEYS) if (Array.isArray(data[k])) out[k] = data[k];
  for (const k of OBJECT_KEYS) if (isObj(data[k])) out[k] = data[k];
  if (isObj(base.session)) {
    const settings = { ...(isObj(base.session.settings) ? base.session.settings : {}) };
    settings.gameDate = has(data, 'gameDate') && typeof data.gameDate === 'string' ? data.gameDate : '';
    if (isObj(data.conditions)) settings.conditions = data.conditions;
    else delete settings.conditions;
    // SPEC-v39 Asama 3: bagli degerler ve borc yuku kaydin kendi kuruyla; kuru tasimayan eski kayitta bugunku kur (geri yuklemeyle ayni)
    // SPEC-v40 BR-05: kayit "o gun kur yoktu" diyorsa (null ya da bos tablo) onizlemede de kur yok
    if (isObj(data.fx) && Object.keys(data.fx).length) settings.fx = data.fx;
    else if (has(data, 'fx')) delete settings.fx;
    // SPEC-v41 5.4: kaydin yaptirimlari ve anlasmalari (bos liste: o gun bag yoktu); alani olmayan eski kayitta bugunku
    // SPEC-v42 1: suren olaylar da ayni kuralla
    for (const k of ['ties', 'crises', 'pacts', 'agenda']) if (Array.isArray(data[k])) { if (data[k].length) settings[k] = data[k]; else delete settings[k]; }
    out.session = { ...base.session, settings };
  }
  return out;
}

// K-4: sunumda turun gorunumu. Doner filterStateFor(compose, PUBLIC_VIEWER) daraltilmis hali.
export function publicRoundView(raw, data, viewer = PUBLIC_VIEWER) {
  const base = isObj(raw) ? raw : {};
  const composed = composeRoundState(base, data);
  const round = filterStateFor(composed, viewer);
  if (!isObj(data)) return round;
  const live = filterStateFor(base, viewer);
  const liveItemIds = new Set((base.items || []).map((i) => i && i.id));
  const liveShownItems = new Set((live.items || []).map((i) => i && i.id));
  const liveLayerIds = new Set((base.layers || []).map((l) => l && l.id));
  const liveShownLayers = new Set((live.layers || []).map((l) => l && l.id));
  const liveCountries = isObj(base.countries) ? base.countries : {};
  const liveShownCountries = isObj(live.countries) ? live.countries : {};
  // v17 duzeltme R4-5: canlida duran katman, yalniz icinde herkese acik oge kalmadigi icin filterStateFor'da gorunmuyor
  // olabilir. Canlida silinmis (turdaki haliyle gosterilecek) oge ya da ulke degisikligi icin katman kurali katmanin
  // canli ayariyla yeniden sorulur: oge bu canli katmanla da herkese acik olur muydu (canSeeEntity). Katman yine yalniz
  // turun kendi herkese acik suzmesinde varsa gelir; ek kural yalniz daraltir.
  // Katmanin kendisi turda herkese aciktiysa ve canlida degilse katman sonradan gizlenmistir: icindeki silinmis oge de
  // gelmez (K-4 katman kurali). Katmanin kendi ayari degismediyse yalniz oge kurali sorulur.
  const liveLayers = new Map((base.layers || []).filter(Boolean).map((l) => [l.id, l]));
  const roundLayers = new Map((Array.isArray(data.layers) ? data.layers : []).filter(isObj).map((l) => [l.id, l]));
  const rawItems = new Map((Array.isArray(data.items) ? data.items : []).filter(isObj).map((i) => [i.id, i]));
  const rawCountries = isObj(data.countries) ? data.countries : {};
  const layerShown = (id) => !liveLayerIds.has(id) || liveShownLayers.has(id);
  const narrowed = (id) => {
    const was = roundLayers.get(id);
    const now = liveLayers.get(id);
    return !!(was && now && canSeeLayerItself(viewer, was) && !canSeeLayerItself(viewer, now));
  };
  const hostOk = (layerId, rawEntity, liveGone) => !layerId || layerShown(layerId)
    || (liveGone && isObj(rawEntity) && !narrowed(layerId) && canSeeEntity(viewer, rawEntity, liveLayers.get(layerId)));
  const items = (round.items || []).filter((i) => {
    const gone = !liveItemIds.has(i.id);
    if (!gone && !liveShownItems.has(i.id)) return false;
    return hostOk(i.layerId, rawItems.get(i.id), gone);
  });
  const countries = {};
  for (const [code, ov] of Object.entries(round.countries || {})) {
    const gone = !has(liveCountries, code);
    if (!gone && !has(liveShownCountries, code)) continue;
    if (ov && !hostOk(ov.layerId, rawCountries[code], gone)) continue;
    countries[code] = ov;
  }
  const used = new Set(items.map((i) => i.layerId));
  for (const ov of Object.values(countries)) if (ov && ov.layerId) used.add(ov.layerId);
  const layers = (round.layers || []).filter((l) => layerShown(l.id) || used.has(l.id));
  // SPEC-v31 4: daraltma ogeyi dusurduyse panel sirasinda bosluk kalmasin (kalanlar 0..k-1); gorunen sira dizi sirasiyla
  // ayniysa alan hic kalmaz (izleyici kurali, duzeltme 2 B1)
  // v35 son inceleme: turdaki kart yalniz canlida da herkese acik kaldiysa gosterilir (sonradan gizlenen kart sunumda acilmaz)
  const liveGovs = isObj(live.govs) ? live.govs : {};
  const stillOpen = (id) => !liveItemIds.has(id) || liveShownItems.has(id);
  const govs = {};
  for (const [owner, card] of Object.entries(isObj(round.govs) ? round.govs : {})) if (has(liveGovs, owner)) govs[owner] = hideRelationCodes(card, stillOpen); // sonradan gizlenen devletin iliski satiri da gelmez
  // SPEC-v40 5: daraltmada dusen kartin parasi da kur tahtasinda kalmaz (yalniz gosterilen kartlarin ve masanin paralari)
  const use = fxUsage(composed.govs);
  const settings = isObj(composed.session) ? composed.session.settings : null;
  const fx = fxForViewer(settings && settings.fx, { ...use, cards: use.cards.filter((x) => has(govs, x.card.id)) }, viewer, () => true);
  let session = round.session;
  if (isObj(session)) {
    // sonradan gizlenen devletin bagi da gelmez (SPEC-v41 5.4)
    const ties = session.settings && Array.isArray(session.settings.ties) ? session.settings.ties.filter((x) => [x.a, x.b].every(stillOpen)) : [];
    session = { ...session, settings: withPacts(withTies(withFx(session.settings, fx), ties.length ? ties : null), null) }; // sunumda anlasma listesi yok (SPEC-v44)
  }
  return { ...round, session, layers, items: renumberListOrder(items, { onlyMoved: true }), countries, govs };
}

// Oynatilacak adimlar: elle kaydedilmis, dosyasi duran turlar eskiden yeniye (esit zamanda liste sirasi), sonda "Simdi".
// skipped: dosyasi olmadigi icin atlanan elle kaydedilmis tur sayisi.
export function playlist(list) {
  const manual = manualRounds(list);
  const ok = manual.filter((x) => x.missing !== true);
  const at = (x) => (Number.isFinite(x.createdAt) ? x.createdAt : 0);
  const sorted = ok.map((x, i) => [x, i]).sort((a, b) => (at(a[0]) - at(b[0])) || (a[1] - b[1])).map((p) => p[0]);
  return {
    steps: [...sorted.map((round) => ({ key: round.id, round })), { key: NOW_KEY, round: null }],
    rounds: sorted.length,
    skipped: manual.length - ok.length,
  };
}

const roundName = (round) => (round ? (pick(round, 'name') || t('(adsız kayıt)', '(untitled save point)')) : '');

// Seridin baslik metni; ekran okuyucu duyurusu ayni metindir. n: 1'den baslayan tur sirasi, m: tur sayisi.
// round null ise "Simdi" adimi. Sunumda tur adi hic gecmez (K-3).
export function stripText(round, { presenting = false, n = 0, m = 0 } = {}) {
  if (!round) {
    return presenting ? t('Şimdi', 'Now') : t('Şimdi (canlı harita), salt okunur', 'Now (live map), read-only');
  }
  if (presenting) return t('Kayıt {n} / {m}', 'Save point {n} of {m}', { n, m });
  return t('{name} ({n}/{m}), salt okunur önizleme', '{name} ({n}/{m}), read-only preview', { name: roundName(round), n, m });
}

// Seridin durum eki (v17 duzeltme R3-4): yuklenirken "Yukleniyor"; yuklenemeyince harita o turu gostermez, metin
// bunu soyler (baslik ve duyuru yeni adimin adini tasir ama harita onceki gosterimde kalir).
export function stripStatusText(text, { loading = false, failed = false } = {}) {
  if (failed) return t('{text}: yüklenemedi, harita değişmedi', '{text}: not loaded, the map has not changed', { text });
  if (loading) return `${text} · ${t('Yükleniyor…', 'Loading…')}`;
  return text;
}

// "Tura git" secenekleri: sunumda numara, degilse tur adi. value: adim anahtari.
export function gotoOptions(steps, { presenting = false } = {}) {
  const list = Array.isArray(steps) ? steps : [];
  let n = 0;
  return list.map((s) => {
    if (!s.round) return { value: s.key, label: t('Şimdi', 'Now') };
    n += 1;
    return { value: s.key, label: presenting ? t('Kayıt {n}', 'Save point {n}', { n }) : `${n}. ${roundName(s.round)}` };
  });
}

// Turun oyun tarihi ve kosullari: "15/01/2027 · Gece · Yağmurlu". Tarih yoksa "Oyun tarihi kaydedilmemiş".
// data null ("Simdi") ise session.settings okunur.
export function dateText(data, session = null) {
  let iso = '';
  let cond = null;
  if (isObj(data)) {
    iso = typeof data.gameDate === 'string' ? data.gameDate : '';
    cond = isObj(data.conditions) ? data.conditions : null;
  } else if (isObj(session) && isObj(session.settings)) {
    iso = typeof session.settings.gameDate === 'string' ? session.settings.gameDate : '';
    cond = isObj(session.settings.conditions) ? session.settings.conditions : null;
  }
  const date = formatGameDate(iso);
  if (!date) return t('Oyun tarihi kaydedilmemiş', 'No game date recorded');
  const c = cond || {};
  const parts = [date];
  const time = TIMES_OF_DAY.find((x) => x.key === c.time);
  const weather = WEATHERS.find((x) => x.key === c.weather);
  if (time && time.key !== DEFAULT_CONDITIONS.time) parts.push(label(time));
  if (weather && weather.key !== DEFAULT_CONDITIONS.weather) parts.push(label(weather));
  return parts.join(' · ');
}

// Klavye: sol ok / PageUp onceki, sag ok / PageDown sonraki (sunum kumandasi), Home ilk, End "Simdi", Esc cikis.
// Yazi kutusunda, secim kutusunda ya da Ctrl/Alt/Meta ile null. v17 duzeltme R3-3: gezinme tuslari kendi tusunu kullanan
// denetimde (sekme listesi, radyo grubu, menu, liste kutusu) ve kaydirilan panellerde (sol panel, ozellikler paneli)
// onlarindir; Esc oralarda da oynaticidan cikar.
export const OWN_KEYS_SELECTOR = '[role="tab"], [role="tablist"], [role="radio"], [role="radiogroup"], [role="menu"], '
  + '[role="menuitem"], [role="option"], [role="listbox"], [role="slider"], #left-panel, #right-panel';
export function keyAction(e) {
  if (!e || e.ctrlKey || e.altKey || e.metaKey) return null;
  const tg = e.target;
  const tag = tg && typeof tg.tagName === 'string' ? tg.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (tg && tg.isContentEditable)) return null;
  let act = null;
  switch (e.key) {
    case 'ArrowLeft': case 'PageUp': act = 'prev'; break;
    case 'ArrowRight': case 'PageDown': act = 'next'; break;
    case 'Home': act = 'first'; break;
    case 'End': act = 'last'; break;
    case 'Escape': return 'exit';
    default: return null;
  }
  let owned = false;
  try { owned = !!(tg && typeof tg.closest === 'function' && tg.closest(OWN_KEYS_SELECTOR)); } catch { owned = false; }
  return owned ? null : act;
}

// Bellek ici tur onbellegi: en cok max kayit, en son kullanilan kalir (LRU). Cikista clear().
export function createRoundCache(max = CACHE_MAX) {
  const m = new Map();
  const cap = Number.isInteger(max) && max > 0 ? max : CACHE_MAX;
  return {
    get(key) {
      if (!m.has(key)) return undefined;
      const v = m.get(key);
      m.delete(key);
      m.set(key, v);
      return v;
    },
    set(key, value) {
      if (m.has(key)) m.delete(key);
      m.set(key, value);
      while (m.size > cap) m.delete(m.keys().next().value);
    },
    has: (key) => m.has(key),
    delete: (key) => m.delete(key),
    clear: () => m.clear(),
    keys: () => [...m.keys()],
    get size() { return m.size; },
  };
}

// v17 son dogrulama Y-1: seridin ortecegi alt kose denetimlerinin yeni yeri (R3-1 layoutLift'in karari). Dikdortgenler
// { left, top, right, bottom } (getBoundingClientRect, kaydirmasiz ve satir kipsiz olculmus).
//   wrap: harita kabi; strip: serit; targets: [{ key, rect, rowRect? }] (rowRect: grubun denetimleri yan yana dizilince);
//   obstacles: kaydirilmayan ust denetimler (altlik dugmesi, oyun tarihi yongasi); gap: aralik (px).
// Seridin ortmedigi denetim yerinde kalir (sonraki adaylar icin engel olur). Orttugu denetim icin adaylar sirayla denenir,
// gorunur alanda kalan ve hicbir engelle (ust denetimler, yerlesmis oteki denetimler) kesismeyen ilki secilir:
//   1. R3-1 kurali: serit yuksekligi + alt bosluk + gap kadar (genis ve uzun ekranlarda bugunku yerlesim aynen kalir)
//   2. en kucuk kaydirma: denetimin alti seridin ustunden gap kadar yukarida
//   3-4. ayni ikisi satir kipinde (kisa ekran: dikey grup sigmazsa denetimler yan yana)
// Hicbiri sigmazsa seridi ortmeyen ve en az tasan aday secilir (fits: false). Doner: { [key]: { shift, row, fits } }.
export function planLift(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  const { wrap, strip, obstacles = [], gap = 8 } = input;
  const targets = Array.isArray(input.targets) ? input.targets : [];
  const size = (r) => !!r && r.right - r.left > 0 && r.bottom - r.top > 0;
  const cross = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const up = (r, s) => ({ left: r.left, top: r.top - s, right: r.right, bottom: r.bottom - s });
  const placed = (Array.isArray(obstacles) ? obstacles : []).filter(size);
  const covered = (r) => size(strip) && size(r) && r.left < strip.right && r.right > strip.left && r.bottom > strip.top && r.top < strip.bottom;
  const todo = [];
  for (const t of targets) {
    if (!t || !t.key) continue;
    if (covered(t.rect)) { todo.push(t); continue; }
    out[t.key] = { shift: 0, row: false, fits: true };
    if (size(t.rect)) placed.push(t.rect);
  }
  if (!todo.length) return out;
  const amount = Math.round((strip.bottom - strip.top) + Math.max(0, (wrap ? wrap.bottom : strip.bottom) - strip.bottom) + gap);
  const limit = strip.top - gap;
  const top = wrap ? wrap.top : -Infinity;
  for (const t of todo) {
    const shapes = [{ row: false, rect: t.rect }];
    if (size(t.rowRect)) shapes.push({ row: true, rect: t.rowRect });
    const cands = [];
    for (const s of shapes) {
      for (const want of [amount, Math.ceil(s.rect.bottom - limit)]) {
        const shift = Math.max(0, want);
        if (cands.some((c) => c.row === s.row && c.shift === shift)) continue;
        cands.push({ row: s.row, shift, rect: up(s.rect, shift) });
      }
    }
    const clean = cands.filter((c) => !covered(c.rect));
    const ok = clean.find((c) => c.rect.top >= top && !placed.some((p) => cross(c.rect, p)));
    let pick = ok;
    if (!pick) {
      // sigmadi: seridi ortmeyen, gorunur alandan ve engellerden en az tasan aday
      const cost = (c) => Math.max(0, top - c.rect.top) + placed.filter((p) => cross(c.rect, p)).length * 1000;
      pick = [...(clean.length ? clean : cands)].sort((a, b) => cost(a) - cost(b))[0];
    }
    out[t.key] = { shift: pick.shift, row: pick.row, fits: !!ok };
    placed.push(pick.rect);
  }
  return out;
}

// Atlanacak adim yonunde bir sonraki gecerli adim. bad: atlanacak anahtarlar kumesi. Yoksa -1.
export function nextIndex(steps, from, dir, bad = new Set()) {
  const list = Array.isArray(steps) ? steps : [];
  for (let i = from + dir; i >= 0 && i < list.length; i += dir) {
    if (!bad.has(list[i].key)) return i;
  }
  return -1;
}
