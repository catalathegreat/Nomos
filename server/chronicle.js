// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v17 C: komite kronolojisi (tek HTML dosyasi) ucu.
// GET /sessions/:sid/chronicle?scope=public|all&media=1|0&lang=tr|en&tz=
// - Yalniz o komitenin Kriz Masasi. Rol denetimi her seyden once: delege ve gozlemci her kimlikte (scope=public dahil)
//   ayni 403'u alir; jetonsuz 401. Hata govdesi iki dilli { error, errorEn } (routes.js hata isleyicisi).
// - Herkese acik kip TEK ifadeden: filterStateFor(buildFullState(session), PUBLIC_VIEWER). Bu kipte tur dosyasi hic
//   okunmaz (K-7); session'dan yalniz ad ve oyun tarihi okunur (U-13). Bu modulde gorunurluge bakan baska suzgec yok.
// - Arsiv kipi (scope=all) ham oturumu okur; tur oyun tarihleri deps.loadRound ile (yalniz data.gameDate, K-8).
// - Yanit akisla yazilir: text/html, attachment, no-store, nosniff, yanit CSP'si sandbox. Basliklar gittikten sonra
//   hata ya da sure asimi baglantiyi keser (yarim dosya </html> ile bitmez, istemci "tamam" saymaz). Yuva her durumda
//   birakilir (finally + res 'close').
// - Sinirlar (modulde varsayilan, lim ile kucultulur): chronicleParallel (2), chroniclePerHour (30),
//   chronicleMaxMs (120000), chronicleImageBytes (2 MB), chronicleMediaBytes (40 MB). /export yuvasi KULLANILMAZ.
// deps: { db, tokenOf, lim, HttpError, loadRound, ... }. Bu modul routes.js'i ice aktarmaz (U-10, U-11).
import fsp from 'node:fs/promises';
import { filterStateFor } from '../shared/visibility.js';
import { PUBLIC_VIEWER } from '../shared/public-viewer.js';
import { normalizeGameDate, LIMITS } from '../shared/schema.js';
import { tallyReports } from '../shared/casualty.js';
import { stripMetadata } from '../shared/photometa.js';
import { OUTCOME_LABELS, outcomeOf } from '../shared/combat.js';
import { bulletinVisibility, bulletinPlace, bulletinSource, MEDIA_ID_RE } from '../shared/bulletins.js';
import { pactKind, pactsOf, sideOf } from '../shared/pacts.js';
import { eventPair } from '../shared/gov.js';
import { isItemOwner, isProvinceCode } from '../shared/admin1.js';
import { countryNameOf } from './country-names.js';
import { isAutoRound } from '../shared/rounds.js';
import { buildFullState } from './realtime.js';
import { battleTitle } from './bulletins.js';
import { contentDisposition, sniffImage } from './media.js';
import * as R from './chronicle-render.js';
import { monoNow } from './clock.js';

export const CHRONICLE_DEFAULTS = Object.freeze({
  chronicleParallel: 2,
  chroniclePerHour: 30,
  chronicleMaxMs: 120 * 1000,
  chronicleImageBytes: 2 * 1024 * 1024,
  chronicleMediaBytes: 40 * 1024 * 1024,
});

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : '');
const pick = (o, a, b, lang) => (lang === 'en' ? (str(o[b]) || str(o[a])) : (str(o[a]) || str(o[b])));

// Sorgu: scope zorunlu (public | all), media 1|0 (varsayilan 1), lang tr|en (varsayilan tr), tz gecersizse sunucu saati.
// Doner: { scope, media, lang, tz } ya da null (gecersiz scope ya da media)
export function parseChronicleQuery(q = {}) {
  const one = (v) => (Array.isArray(v) ? undefined : v);
  const scope = one(q.scope);
  if (scope !== 'public' && scope !== 'all') return null;
  const media = one(q.media) === undefined ? '1' : one(q.media);
  if (media !== '1' && media !== '0') return null;
  const lang = one(q.lang) === 'en' ? 'en' : 'tr';
  return { scope, media: media === '1', lang, tz: R.cleanTimeZone(one(q.tz)) };
}

// ---------------------------------------------------------------- anlik goruntu (senkron)

function visModel(v, profiles, groups, lang) {
  const vis = bulletinVisibility(v);
  if (vis.mode !== 'custom') return { mode: vis.mode === 'public' ? 'public' : 'admin', names: [], deleted: 0 };
  const names = [];
  let deleted = 0;
  for (const id of arr(vis.allowedProfiles)) {
    const p = profiles.get(id);
    if (p) names.push(pick(p, 'displayName', 'displayNameEn', lang) || str(p.username)); else deleted++;
  }
  for (const id of arr(vis.allowedGroups)) {
    const g = groups.get(id);
    if (g) names.push(pick(g, 'name', 'nameEn', lang)); else deleted++;
  }
  return { mode: 'custom', names: names.filter(Boolean), deleted };
}

function mediaList(b) {
  return arr(b.media).filter((m) => isObj(m) && typeof m.id === 'string' && MEDIA_ID_RE.test(m.id))
    .map((m) => ({ id: m.id, name: str(m.name) }));
}

function bulletinModel(b, { itemsById, vis, archive, lang }) {
  let link = null;
  const linked = typeof b.itemId === 'string' && b.itemId;
  if (linked) {
    const it = itemsById.get(b.itemId);
    if (it) link = { title: pick(it, 'title', 'titleEn', lang) };
    else if (archive) link = { gone: true };
  }
  return {
    id: b.id, text: str(b.text), createdAt: b.createdAt, updatedAt: b.updatedAt, pinned: b.pinned === true, vis,
    place: linked ? null : bulletinPlace(b.place), link, media: mediaList(b), source: bulletinSource(b.source),
  };
}

// ---------------------------------------------------------------- olaylar (SPEC-v44 2.4): toprak, anlasma, secim, hazir olay

const LAND_JOIN_MS = 30 * 60 * 1000; // ayni ulkelerin art arda sinir degisikligi tek satir
// view: kimin gozunden (herkese acik kipte suzulmus durum, arsivde oturumun kendisi); pub: herkese acik kip. Kayitlarin zamani gunlukten
// (server/chronicle-log.js), icerik ve gorunurluk bugunku durumdan: bugun herkese acik olmayan ulkenin siniri, kapali secim ve anlasma herkese
// acik dosyaya girmez. Hazir olaylar yalniz arsivde. Doner: [{ id, at, kind, text, lines, vis }]
function eventModels(session, view, { pub, lang, visOf }) {
  const en = lang === 'en';
  const items = new Map(arr(view.items).map((it) => [it.id, it]));
  const countries = isObj(view.countries) ? view.countries : {};
  const open = (id) => (isItemOwner(id) ? items.has(id) : !isObj((session.countries || {})[id]) || isObj(countries[id]));
  const nameOf = (id) => {
    const own = isItemOwner(id) ? items.get(id) : null;
    if (isItemOwner(id)) return own ? pick(own, 'title', 'titleEn', lang) : '';
    const ne = countryNameOf(id) || {};
    return (isObj(countries[id]) && pick(countries[id], 'name', 'nameEn', lang)) || (en ? ne.name || ne.nameTr : ne.nameTr || ne.name) || id;
  };
  const names = (ids) => { const l = [...new Set(ids.map(nameOf).filter(Boolean))]; return l.slice(0, 5).join(', ') + (l.length > 5 ? ` +${l.length - 5}` : ''); };
  const out = [];
  let land = null;
  const signed = new Map();
  const ended = new Map();
  for (const e of arr(session.log)) {
    if (!isObj(e)) continue;
    if (e.action === 'pact:sign') signed.set(e.target, e.t);
    if (e.action === 'pact:end') ended.set(e.target, e.t);
    const m = isObj(e.mark) && !e.mark.off ? e.mark : null;
    if (!m) continue;
    const lines = m.d ? [['gameDate', m.d]] : [];
    if (m.land && (!pub || m.land.every(open))) {
      const text = names(m.land.filter((id) => !isProvinceCode(id))) || names(m.land);
      if (text && land && land.text === text && e.t - land.at < LAND_JOIN_MS) land.at = e.t;
      else if (text) out.push(land = { id: `ev${out.length}`, at: e.t, kind: 'land', text, lines, vis: null });
    }
    if (!m.tr) continue;
    if (!m.gov) { if (!pub) out.push({ id: `ev${out.length}`, at: e.t, kind: 'crisis', text: en ? m.en : m.tr, lines, vis: null }); continue; }
    const card = isObj(view.govs) ? view.govs[m.gov] : null;
    if (pub && !(open(m.gov) && card && arr(card.events).some((x) => { const [tr, en] = eventPair(x); return tr === m.tr && en === m.en; }))) continue;
    out.push({ id: `ev${out.length}`, at: e.t, kind: 'politics', text: `${nameOf(m.gov) || '-'}: ${en ? m.en : m.tr}`, lines, vis: null });
  }
  const side = (x) => {
    if (isObj(x)) return en ? x.e || x.n : x.n || x.e; // suzulmus kopyada tarafin adi hazir gelir
    const s = sideOf(session, x);
    return !s ? '' : s.owner ? nameOf(x) : en ? s.nameEn || s.name : s.name;
  };
  const many = (l) => { const n = arr(l).map(side).filter(Boolean); return n.slice(0, 8).join(', ') + (n.length > 8 ? ` +${n.length - 8}` : ''); };
  for (const p of pactsOf(view)) {
    const k = pactKind(p.kind);
    const who = [many(p.sides), many(p.targets)].filter(Boolean).join(' → ');
    const text = `${en ? k.labelEn : k.label}${who ? `: ${who}` : ''}`;
    const vis = visOf ? visOf(p.visibility) : null;
    out.push({ id: p.id, at: signed.get(p.id), kind: 'pact', text, note: str(p.text), lines: [...(p.at ? [['gameDate', p.at]] : []), ...(p.end ? [['pactUntil', p.end]] : [])], vis });
    if (p.over) out.push({ id: `${p.id}-son`, at: ended.get(p.id), kind: 'pactEnd', text, lines: p.over === true ? [] : [['gameDate', p.over]], vis });
  }
  return out;
}

// U-13: oturumdan yalniz ad ve oyun tarihi okunur (katilim kodu, kimlik, rev dosyaya girmez)
const metaOf = (sess, lang) => {
  const s = isObj(sess) ? sess : {};
  return { name: pick(s, 'name', 'nameEn', lang), gameDate: isObj(s.settings) ? normalizeGameDate(s.settings.gameDate) : null };
};

// Kronolojinin icerigi. scope 'public': yalniz suzulmus tam durum (tur, catisma, bilanco, profil yok).
// roundDates: Map(turId -> 'YYYY-MM-DD' | null), yalniz arsivde kullanilir.
export function collectChronicle(session, { scope, lang = 'tr', roundDates = new Map() } = {}) {
  if (scope !== 'all') {
    const pub = filterStateFor(buildFullState(session), PUBLIC_VIEWER);
    const itemsById = new Map(arr(pub.items).map((it) => [it.id, it]));
    return {
      meta: metaOf(pub.session, lang),
      bulletins: arr(pub.bulletins).map((b) => bulletinModel(b, { itemsById, vis: null, archive: false, lang })),
      rounds: [],
      battles: [],
      events: eventModels(session, pub, { pub: true, lang, visOf: null }),
      tally: null,
      battleCount: 0,
      totalCount: 0,
    };
  }
  const s = session;
  const itemsById = new Map(arr(s.items).filter(isObj).map((it) => [it.id, it]));
  const profiles = new Map(arr(s.profiles).filter(isObj).map((p) => [p.id, p]));
  const groups = new Map(arr(s.groups).filter(isObj).map((g) => [g.id, g]));
  const factions = arr(s.factions);
  const reports = arr(s.battles).filter(isObj);
  const tallyOpts = { factions, itemFactions: new Map([...itemsById.values()].map((it) => [it.id, it.factionId])), locale: lang };
  const lossesOf = (r) => { const losses = tallyReports([r], tallyOpts).rows.filter((x) => x.personnel > 0 || x.vehicles > 0); return losses.length ? { losses } : {}; };
  return {
    meta: metaOf(s, lang),
    bulletins: arr(s.bulletins).filter(isObj)
      .map((b) => bulletinModel(b, { itemsById, vis: visModel(b.visibility, profiles, groups, lang), archive: true, lang })),
    rounds: arr(s.snapshots).filter(isObj).map((h) => ({
      id: h.id, name: str(h.name), nameEn: str(h.nameEn), createdAt: h.createdAt, auto: isAutoRound(h),
      itemCount: Number.isInteger(h.itemCount) ? h.itemCount : null, gameDate: roundDates.get(h.id) || null,
    })),
    battles: reports.filter((r) => r.applied === true).map((r) => ({
      ...lossesOf(r),
      id: r.id, title: battleTitle(r, factions, lang), mode: r.mode === 'strike' ? 'strike' : 'battle',
      outcome: (isObj(r.summary) && typeof r.summary.outcome === 'string' && r.summary.outcome) || outcomeOf(r),
      gameDate: r.gameDate, at: Number.isFinite(r.appliedAt) && r.appliedAt > 0 ? r.appliedAt : r.createdAt,
      // SPEC-v44 1.6: 50 rapor disina dusen catisma toplam satiriyla
      civilians: (isObj(r.total) ? [...arr(r.total.rows), ...arr(r.total.joint)].map((x) => x.civilians) : arr(r.civilians).map((c) => (isObj(c) ? c.casualties : 0)))
        .reduce((n, c) => n + (Number(c) > 0 ? Math.floor(Number(c)) : 0), 0),
    })),
    events: eventModels(s, s, { pub: false, lang, visOf: (v) => visModel(v, profiles, groups, lang) }),
    tally: tallyReports(reports, tallyOpts),
    battleCount: reports.filter((r) => !isObj(r.total)).length,
    totalCount: reports.filter((r) => isObj(r.total)).length,
  };
}

// Arsiv: tur oyun tarihleri (await). Icerigi olmayan (missing, tooLarge) tur tarihsiz kalir.
// check(): her turdan once cagrilir; istemci gittiyse hata firlatir (v17 duzeltme R1-2: okuma bosuna surmez).
export async function roundGameDates(session, loadRound, check = () => {}) {
  const out = new Map();
  for (const h of arr(session.snapshots)) {
    if (!isObj(h) || typeof h.id !== 'string') continue;
    check();
    let date = null;
    try {
      const got = await loadRound(session, h.id);
      if (got && isObj(got.data)) date = normalizeGameDate(got.data.gameDate);
    } catch { date = null; }
    out.set(h.id, date);
  }
  return out;
}

// ---------------------------------------------------------------- gorsel gomme

// v17 duzeltme R1-1: WebP ve GIF (kucuk gorunum) stripMetadata'dan gecmez; ust bilgi tasiyorsa gomulmez. Okunamayan
// yapi da kirli sayilir (guvenli yon). WebP: RIFF parcalarinda EXIF ya da XMP. GIF: yorum ve duz metin uzantisi, ya da
// canlandirma disindaki uygulama uzantisi (XMP, renk profili ve benzerleri).
export function hasForeignMeta(bytes, mime) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || []);
  if (mime === 'image/webp') {
    if (b.length < 12 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') return true;
    let at = 12;
    while (at + 8 <= b.length) {
      const id = b.toString('latin1', at, at + 4);
      const size = b.readUInt32LE(at + 4);
      if (id === 'EXIF' || id === 'XMP ') return true;
      at += 8 + size + (size % 2);
      if (at > b.length) return true;
    }
    return at !== b.length;
  }
  if (mime === 'image/gif') {
    if (b.length < 13) return true;
    let at = 13;
    if (b[10] & 0x80) at += 3 * (2 ** ((b[10] & 0x07) + 1));
    const skipSubBlocks = () => {
      for (;;) {
        if (at >= b.length) return false;
        const n = b[at];
        at += 1 + n;
        if (n === 0) return true;
      }
    };
    while (at < b.length) {
      const tag = b[at];
      if (tag === 0x3b) return false;
      if (tag === 0x21) {
        const label = b[at + 1];
        at += 2;
        if (label === 0xfe || label === 0x01) return true;
        if (label === 0xff) {
          const id = at + 12 <= b.length && b[at] === 11 ? b.toString('latin1', at + 1, at + 12) : '';
          if (id !== 'NETSCAPE2.0' && id !== 'ANIMEXTS1.0') return true;
        }
        if (!skipSubBlocks()) return true;
        continue;
      }
      if (tag === 0x2c) {
        if (at + 10 > b.length) return true;
        const packed = b[at + 9];
        at += 10;
        if (packed & 0x80) at += 3 * (2 ** ((packed & 0x07) + 1));
        at += 1; // LZW en kucuk kod boyu
        if (!skipSubBlocks()) return true;
        continue;
      }
      return true;
    }
    return true;
  }
  return false;
}

// Once kucuk gorunum, yoksa en cok imageBytes orijinal. JPEG ve PNG stripMetadata'dan gecer; tur her zaman diskteki
// baytlardan (sniffImage). Kucuk gorunumu olmayan WebP ve GIF orijinali gomulmez (U-16).
// Doner: { ok: true, mime, b64, orient } ya da { ok: false, reason }. budget: { used, full }
export async function embedImage(store, sid, m, budget, { imageBytes, mediaBytes }) {
  if (budget.full) return { ok: false, reason: 'cap' };
  if (!store || typeof store.open !== 'function') return { ok: false, reason: 'missing' };
  let file = await store.open(sid, m.id, { preview: true });
  if (file && file.bytes > imageBytes) file = null;
  if (!file) {
    file = await store.open(sid, m.id);
    if (!file) return { ok: false, reason: 'missing' };
    if (file.mime === 'image/webp' || file.mime === 'image/gif') return { ok: false, reason: 'type' };
    if (file.bytes > imageBytes) return { ok: false, reason: 'tooBig' };
  }
  let bytes;
  try { bytes = await fsp.readFile(file.file); } catch { return { ok: false, reason: 'missing' }; }
  if (bytes.length > imageBytes) return { ok: false, reason: 'tooBig' };
  let mime = sniffImage(bytes);
  if (!mime) return { ok: false, reason: 'missing' };
  let orient = 0;
  if (mime === 'image/jpeg' || mime === 'image/png') {
    const r = stripMetadata(bytes);
    if (!r.ok) return { ok: false, reason: 'dirty' };
    bytes = Buffer.from(r.bytes);
    orient = r.orientation || 0;
    mime = sniffImage(bytes);
    if (!mime) return { ok: false, reason: 'dirty' };
  } else if (hasForeignMeta(bytes, mime)) {
    return { ok: false, reason: 'dirty' };
  }
  const b64 = bytes.toString('base64');
  if (budget.used + b64.length > mediaBytes) {
    budget.full = true;
    return { ok: false, reason: 'cap' };
  }
  budget.used += b64.length;
  return { ok: true, mime, b64, orient };
}

// ---------------------------------------------------------------- akisla yazim

class Aborted extends Error {}

function writer(res) {
  return (chunk) => new Promise((resolve, reject) => {
    if (res.destroyed || res.writableEnded) { reject(new Aborted('kapandi')); return; }
    if (res.write(chunk)) { resolve(); return; }
    const done = (err) => {
      res.off('drain', onDrain);
      res.off('close', onClose);
      if (err) reject(err); else resolve();
    };
    const onDrain = () => done();
    const onClose = () => done(new Aborted('kapandi'));
    res.on('drain', onDrain);
    res.on('close', onClose);
  });
}

// Uretim. check() her girdiden once cagrilir (sure ve baglanti denetimi; hata firlatir)
export async function writeChronicle(res, model, { scope, lang, tz, media, now, sid, store, limits, check = () => {} }) {
  const write = writer(res);
  const ctx = { lang, tz, scope };
  const timeline = R.buildTimeline({ bulletins: model.bulletins, rounds: model.rounds, battles: model.battles, events: model.events });
  const days = R.groupByDay(timeline, tz);
  const capMb = Math.max(1, Math.round(limits.mediaBytes / (1024 * 1024)));
  await write(R.renderHead({
    name: model.meta.name, gameDate: model.meta.gameDate, now, tz, tzLabel: tz || '', scope, lang,
    counts: { bulletins: model.bulletins.length, rounds: model.rounds.length, battles: model.battles.length, events: model.events.length },
    days: days.map((d) => d.key),
    pinned: model.bulletins.filter((b) => b.pinned).map((b) => ({ id: b.id, text: b.text })),
  }));
  if (!timeline.length) await write(R.renderEmpty(scope, lang));
  const budget = { used: 0, full: false };
  let index = 0;
  for (const day of days) {
    check();
    await write(R.renderDayOpen(day.key, ctx));
    for (const e of day.entries) {
      check();
      index++;
      if (e.kind === 'round') { await write(R.renderRound(e.data, { ...ctx, index })); continue; }
      if (e.kind === 'battle') { await write(R.renderBattle(e.data, { ...ctx, index, outcomeLabels: OUTCOME_LABELS })); continue; }
      if (e.kind === 'event') { await write(R.renderEvent(e.data, { ...ctx, index })); continue; }
      const b = e.data;
      await write(R.renderBulletinStart(b, { ...ctx, index }));
      if (b.media.length && !media) await write(R.renderMediaOff(b.media.length, ctx));
      else {
        for (let i = 0; i < b.media.length; i++) {
          check();
          const m = b.media[i];
          const got = await embedImage(store, sid, m, budget, limits);
          await write(got.ok
            ? R.renderFigure({ mime: got.mime, b64: got.b64, orient: got.orient, index: i + 1, count: b.media.length, name: m.name }, ctx)
            : R.renderMediaNote(got.reason, { ...ctx, capMb }));
        }
      }
      await write(R.renderBulletinEnd());
    }
    await write(R.renderDayClose());
  }
  if (scope === 'all') {
    check();
    await write(R.renderTally(model.tally, { lang, capNote: model.battleCount >= LIMITS.battles ? LIMITS.battles : 0, kept: model.totalCount }));
  }
  await write(R.renderFoot({ lang }));
}

// ---------------------------------------------------------------- rota

export function registerChronicleRoutes(router, deps) {
  const { tokenOf, HttpError } = deps;
  const lim = () => ({
    ...CHRONICLE_DEFAULTS,
    ...Object.fromEntries(Object.keys(CHRONICLE_DEFAULTS).filter((k) => deps.lim && Number.isFinite(deps.lim[k])).map((k) => [k, deps.lim[k]])),
  });
  const slots = { running: 0, sessions: new Set() };
  const hits = new Map(); // sid -> [zaman] (son bir saat)
  const HOUR = 60 * 60 * 1000;
  const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  function takeSlot(sid, parallel) {
    if (slots.sessions.has(sid)) {
      throw new HttpError(503, 'Bu komitenin kronolojisi şu anda hazırlanıyor. Bitince yeniden deneyin.',
        "This committee's chronicle is being prepared right now. Try again when it finishes.", { 'Retry-After': '10' });
    }
    if (slots.running >= parallel) {
      throw new HttpError(503, 'Sunucu başka kronolojiler hazırlıyor. Biraz sonra yeniden deneyin.',
        'The server is preparing other chronicles. Try again shortly.', { 'Retry-After': '10' });
    }
    slots.sessions.add(sid);
    slots.running++;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      slots.sessions.delete(sid);
      slots.running = Math.max(0, slots.running - 1);
    };
  }

  function checkRate(sid, perHour, now) {
    const list = (hits.get(sid) || []).filter((t) => now - t < HOUR);
    if (list.length) hits.set(sid, list); else hits.delete(sid);
    if (list.length >= perHour) {
      const sec = Math.max(1, Math.ceil((list[0] + HOUR - now) / 1000));
      const min = Math.ceil(sec / 60);
      throw new HttpError(429, `Kronoloji çok sık istendi. ${min} dakika sonra yeniden deneyin.`,
        `The chronicle was requested too often. Try again in ${min} minutes.`, { 'Retry-After': String(sec) });
    }
    return list;
  }

  router.get('/sessions/:sid/chronicle', h(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const found = tokenOf(req);
    if (!found) throw new HttpError(401, 'Giriş gerekli', 'Sign-in required');
    if (found.session.id !== req.params.sid || !found.profile || found.profile.role !== 'admin') {
      throw new HttpError(403, 'Kronolojiyi yalnız bu komitenin Kriz Masası indirebilir',
        'Only the Crisis Staff of this committee can download the chronicle');
    }
    const q = parseChronicleQuery(req.query);
    if (!q) throw new HttpError(400, 'Geçersiz kronoloji seçeneği', 'Invalid chronicle option');
    const L = lim();
    const session = found.session;
    const sid = session.id;
    const now = monoNow();
    const list = checkRate(sid, L.chroniclePerHour, now);
    const release = takeSlot(sid, L.chronicleParallel);
    list.push(now);
    hits.set(sid, list);
    res.once('close', release);
    const start = monoNow();
    let timer = null;
    const gone = () => { if (res.destroyed) throw new Aborted('kapandi'); };
    try {
      // Arsivde tur oyun tarihleri once okunur (await); herkese acik kipte tur dosyasina hic dokunulmaz (K-7)
      const roundDates = q.scope === 'all' ? await roundGameDates(session, deps.loadRound, gone) : new Map();
      const model = collectChronicle(session, { scope: q.scope, lang: q.lang, roundDates });
      const at = Date.now();
      res.status(200).set({
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': contentDisposition(R.chronicleFileName({ name: model.meta.name, scope: q.scope, lang: q.lang, at, tz: q.tz }), true),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': R.CHRONICLE_RESPONSE_CSP,
        'Referrer-Policy': 'no-referrer',
      });
      timer = setTimeout(() => { if (!res.destroyed) res.destroy(); }, L.chronicleMaxMs);
      if (typeof timer.unref === 'function') timer.unref();
      await writeChronicle(res, model, {
        scope: q.scope, lang: q.lang, tz: q.tz, media: q.media, now: at, sid,
        store: deps.db && deps.db.media ? deps.db.media : null,
        limits: { imageBytes: L.chronicleImageBytes, mediaBytes: L.chronicleMediaBytes },
        check: () => {
          if (res.destroyed) throw new Aborted('kapandi');
          if (monoNow() - start > L.chronicleMaxMs) throw new Aborted('sure');
        },
      });
      res.end();
    } catch (e) {
      // v17 duzeltme R1-2: istemci ilk bayttan once vazgectiyse (basliklar gitmemis olsa da) sessizce kapanir
      if (e instanceof Aborted) { if (!res.destroyed) res.destroy(); return; }
      if (!res.headersSent) throw e;
      if (!(e instanceof Aborted)) console.error('[kronoloji] uretim yarida kesildi / chronicle cut off:', e && e.message);
      if (!res.destroyed) res.destroy();
    } finally {
      if (timer) clearTimeout(timer);
      release();
    }
  }));
}
