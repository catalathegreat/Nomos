// Zorby Map: kurgusal Model BM kriz haritasi. Hazir kriz guncellemeleri (SPEC-v16 6, kol D): prepared:save,
// prepared:update, prepared:move, prepared:delete, prepared:publish. Hepsi yalniz Kriz Masasi (admin: true), geri al
// sinifi 'no'. Zararsiz kod.
// Liste session.prepared'da durur ve yalniz Kriz Masasina gider (sessionMeta admin dali, filterStateFor siler,
// adminPatch changed.prepared ile yollar; viewerPatch bu bayraga bakmaz, delegeye yama ve sira artisi gitmez). Bos liste
// diske yazilmaz (alan silinir). helpers: server/ops.js registerPreparedOps satirindaki liste.
//
// Kural: once butun degerler dogrulanir, en sonda atanir (reddedilen istek yarim degisiklik birakmaz). Degisen bir sey
// yoksa r.readOnly. Yayin disindaki islemlerin gunluk basligi sabit metindir (U-20): paket basligi gunluge girmez.
//
// prepared:save    { title?, text?, media?, visibility?, place? | itemId?, pinned?, reveal?, saveRound?, roundName?, crises? }
// prepared:update  { id, ifUpdatedAt?, ...ayni alanlar }  undefined dokunmaz; null kaldirir (place, itemId, roundName,
//                  reveal, pinned, saveRound, crises). media tam ve sirali liste; cikan kimlikler r.removedMedia.
// prepared:move    { id, dir: -1 | 1 }  uc noktada readOnly; updatedAt degismez (sira icerik degil)
// prepared:delete  { id }  gorselleri r.removedMedia (dosyalar hemen silinir)
// prepared:publish { id, ifUpdatedAt }  tek adim, ya hep ya hic (tasarim 2.4): dogrula; bulletin:add (kendi icinde once
//                  dogrular); tur basligi (dosya kipinde icerik on adimda op ONCESI durumdan yazildi); acilis yazimlari
//                  (bundan sonra hata firlatilmaz); paket silinir, gorselleri artik bultenindir. crises (SPEC-v42 1.8): olaylar ayni
//                  islemde baslar; artik bulunmayan ya da kartsiz ulke atlanir, yanitta sayilir (yayini durdurmaz).
import { newId } from '../shared/schema.js';
import {
  PREPARED_MAX, PREPARED_TITLE_MAX, PREPARED_REVEAL_MAX, PREPARED_ROUND_NAME_MAX, REVEAL_KINDS, revealRef, revealCount,
  revealPlan,
} from '../shared/prepared.js';
import { BULLETIN_PINNED_MAX, isPinned, bulletinMediaIds } from '../shared/bulletins.js';
import { bulletinChecks } from './bulletins.js';
import { cleanStarts, prepareCrises, commitCrises } from './ops-gov-crises.js';

const PUBLISH_CLOSURE_MAX = 200; // server/ops.js PUBLISH_LINKED_MAX ile ayni

const findPkg = (s, id) => (Array.isArray(s && s.prepared) ? s.prepared : []).find((p) => p && typeof p === 'object' && p.id === id) || null;

// realtime.js on adimi (U-22): istekteki ya da yayinlanacak paketteki gorsel kimlikleri (en cok 8). Bos dizi: okuma yok.
export function preparedStatIds(s, op) {
  if (!op || typeof op !== 'object') return [];
  if (op.kind === 'prepared:publish') {
    const pkg = findPkg(s, op.id);
    return pkg ? bulletinMediaIds(pkg).slice(0, 8) : [];
  }
  if ((op.kind === 'prepared:save' || op.kind === 'prepared:update') && Array.isArray(op.media)) {
    return op.media.slice(0, 8).map((m) => (typeof m === 'string' ? m : (m && typeof m === 'object' && typeof m.id === 'string' ? m.id : '')));
  }
  return [];
}

// realtime.js on adimi (U-23): yayinda tur kaydedilecekse prepareRound'a gidecek istek ({ name }), yoksa null
export function preparedRoundRequest(s, op) {
  if (!op || op.kind !== 'prepared:publish') return null;
  const pkg = findPkg(s, op.id);
  // v16 duzeltme R1-3: bayat ya da eksik ifUpdatedAt'li yayin zaten reddedilir; tur dosyasi bosuna yazilip silinmesin
  if (!pkg || op.ifUpdatedAt !== pkg.updatedAt) return null;
  return pkg.saveRound === true ? { name: typeof pkg.roundName === 'string' ? pkg.roundName : '' } : null;
}

export function registerPreparedOps(H, helpers) {
  const { fail, setTitle, isObj, hasOwn, applyPending, keepRound, writtenHeader, pushSnapshot, keepsStamp, keepsCountryStamp } = helpers;
  const B = bulletinChecks(fail);
  const given = (op, k) => hasOwn(op, k) && op[k] !== undefined;
  const listOf = (s) => (Array.isArray(s.prepared) ? s.prepared : []);
  const setList = (s, list) => { if (list.length) s.prepared = list; else delete s.prepared; };
  const notFound = () => fail('Hazır güncelleme bulunamadı; yayınlanmış ya da silinmiş olabilir',
    'Prepared update not found; it may have been published or deleted');
  const stale = () => fail('Bu hazır güncelleme başka bir sekmede değişti; yeniden açıp bakın',
    'This prepared update was changed in another tab; open it again and check');
  const findIdx = (s, id) => {
    const idx = typeof id === 'string' ? listOf(s).findIndex((p) => isObj(p) && p.id === id) : -1;
    if (idx < 0) notFound();
    return idx;
  };
  // Yayin disindaki islemlerin gunluk basligi sabit (U-20)
  const fixedTitle = (r, id) => { r.target = id; setTitle(r, 'Hazır güncelleme', 'Prepared update'); };
  // updatedAt her icerik degisiminde kesin artar (ayni milisaniyede iki kayit da): ifUpdatedAt eslesmesi tek anlamli
  const stamp = (old) => Math.max(Date.now(), (old && Number.isFinite(old.updatedAt) ? old.updatedAt : 0) + 1);

  const titleOf = (v) => {
    if (typeof v !== 'string') fail('Başlık yazı olmalı', 'The title must be text');
    const t = v.trim();
    if (t.length > PREPARED_TITLE_MAX) {
      fail(`Başlık en fazla ${PREPARED_TITLE_MAX} karakter olabilir`, `The title can be at most ${PREPARED_TITLE_MAX} characters`);
    }
    return t;
  };
  const roundNameOf = (v) => {
    if (typeof v !== 'string') fail('Kayıt adı yazı olmalı', 'The save point name must be text');
    const t = v.trim();
    if (t.length > PREPARED_ROUND_NAME_MAX) {
      fail(`Kayıt adı en fazla ${PREPARED_ROUND_NAME_MAX} karakter olabilir`, `The save point name can be at most ${PREPARED_ROUND_NAME_MAX} characters`);
    }
    return t;
  };
  const flagOf = (v, tr, en) => {
    if (v !== true && v !== false && v !== null) fail(tr, en);
    return v === true;
  };
  const REVEAL_TEXT = {
    items: ['Açılacak öğe bulunamadı', 'The item to reveal was not found', 'öğe', 'items'],
    layers: ['Açılacak katman bulunamadı', 'The layer to reveal was not found', 'katman', 'layers'],
    countries: ['Açılacak ülke değişikliği bulunamadı', 'The country change to reveal was not found', 'ülke değişikliği', 'country changes'],
  };
  const badReveal = () => fail('Geçersiz açılış listesi', 'Invalid reveal list');
  const exists = (s, kind, ref) => {
    if (kind === 'items') return (Array.isArray(s.items) ? s.items : []).some((i) => i.id === ref);
    if (kind === 'layers') return (Array.isArray(s.layers) ? s.layers : []).some((l) => l.id === ref);
    return isObj(s.countries) && isObj(s.countries[ref]);
  };
  // Acilis listesi: yeni eklenen kimlik bulunmali; pakette zaten duran (sonradan silinmis) kimlik kabul edilir (yayinda
  // atlanir). Verilmeyen tur eski haliyle kalir. Doner: bos listeleri yazilmamis nesne ya da null.
  const revealOf = (s, v, old) => {
    if (v === null) return null;
    if (!isObj(v)) badReveal();
    const prev = isObj(old) ? old : {};
    const out = {};
    for (const kind of REVEAL_KINDS) {
      const raw = v[kind];
      if (raw === undefined) { if (Array.isArray(prev[kind]) && prev[kind].length) out[kind] = prev[kind]; continue; }
      if (raw === null) continue;
      if (!Array.isArray(raw)) badReveal();
      const [, , tr, en] = REVEAL_TEXT[kind];
      if (raw.length > PREPARED_REVEAL_MAX) {
        fail(`En fazla ${PREPARED_REVEAL_MAX} ${tr} açılabilir`, `At most ${PREPARED_REVEAL_MAX} ${en} can be revealed`);
      }
      const kept = new Set(Array.isArray(prev[kind]) ? prev[kind] : []);
      const seen = new Set();
      for (const x of raw) {
        const ref = revealRef(kind, x);
        if (!ref) badReveal();
        if (seen.has(ref)) continue;
        if (!kept.has(ref) && !exists(s, kind, ref)) fail(REVEAL_TEXT[kind][0], REVEAL_TEXT[kind][1]);
        seen.add(ref);
      }
      if (seen.size) out[kind] = [...seen];
    }
    return Object.keys(out).length ? out : null;
  };

  // Istekteki alanlari dogrular ve yeni paketi kurar (old: guncellenen paket ya da null). Hicbir sey yazmaz.
  const build = (s, op, ctx, old) => {
    const next = old ? { ...old } : { id: '', title: '', text: '', visibility: B.visOf(s, undefined) };
    if (given(op, 'title')) next.title = op.title === null ? '' : titleOf(op.title);
    if (given(op, 'text')) next.text = op.text === null ? '' : B.textOf(op.text, true);
    if (given(op, 'visibility')) next.visibility = B.visOf(s, op.visibility);
    B.applyAnchor(next, B.anchorOf(s, op, old && typeof old.itemId === 'string' ? old.itemId : ''));
    B.applySource(next, B.sourceOf(op));
    let removed = [];
    if (given(op, 'media') && op.media !== null) {
      const oldMedia = old && Array.isArray(old.media) ? old.media : [];
      const media = B.mediaOf(s, B.mediaIdsOf(op.media), ctx, new Map(oldMedia.map((m) => [m.id, m])));
      if (media.length) next.media = media; else delete next.media;
      const keep = new Set(media.map((m) => m.id));
      removed = oldMedia.map((m) => m.id).filter((id) => !keep.has(id));
    }
    if (given(op, 'pinned')) {
      if (flagOf(op.pinned, 'Geçersiz sabitleme seçimi', 'Invalid pin choice')) next.pinned = true; else delete next.pinned;
    }
    if (given(op, 'saveRound')) {
      if (flagOf(op.saveRound, 'Geçersiz kayıt noktası seçimi', 'Invalid save point choice')) next.saveRound = true; else delete next.saveRound;
    }
    if (given(op, 'roundName')) {
      const name = op.roundName === null ? '' : roundNameOf(op.roundName);
      if (name) next.roundName = name; else delete next.roundName;
    }
    if (given(op, 'reveal')) {
      const reveal = revealOf(s, op.reveal, old && old.reveal);
      if (reveal) next.reveal = reveal; else delete next.reveal;
    }
    if (given(op, 'crises')) {
      const kept = new Set((old && Array.isArray(old.crises) ? old.crises : []).flatMap((c) => c.targets));
      if (op.crises === null || (Array.isArray(op.crises) && !op.crises.length)) delete next.crises; else next.crises = cleanStarts(s, op.crises, kept);
    }
    return { next, removed };
  };
  // Anahtar sirasi sabit (diskteki bicim normalizePrepared ile ayni)
  const ORDER = ['id', 'title', 'text', 'visibility', 'media', 'itemId', 'place', 'source', 'pinned', 'reveal', 'saveRound', 'roundName', 'crises', 'createdAt', 'updatedAt'];
  const tidy = (p) => Object.fromEntries(ORDER.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]));
  const sameJson = (a, b) => JSON.stringify(tidy(a)) === JSON.stringify(tidy(b));

  H['prepared:save'] = { admin: true, fn(s, P, op, r, ctx) {
    const list = listOf(s);
    if (list.length >= PREPARED_MAX) {
      fail(`En fazla ${PREPARED_MAX} hazır güncelleme saklanabilir; önce birini silin`,
        `At most ${PREPARED_MAX} prepared updates can be kept; delete one first`);
    }
    const { next } = build(s, op, ctx, null);
    const ids = new Set(list.map((p) => p && p.id));
    let id = newId('pr');
    while (ids.has(id)) id = newId('pr');
    const now = Date.now();
    const pkg = tidy({ ...next, id, createdAt: now, updatedAt: now });
    setList(s, [...list, pkg]);
    r.changed.prepared = true;
    fixedTitle(r, id);
    r.data = { prepared: pkg };
  } };

  H['prepared:update'] = { admin: true, fn(s, P, op, r, ctx) {
    const idx = findIdx(s, op.id);
    const old = s.prepared[idx];
    if (op.ifUpdatedAt !== undefined && op.ifUpdatedAt !== old.updatedAt) stale();
    const { next, removed } = build(s, op, ctx, old);
    fixedTitle(r, old.id);
    if (sameJson(next, old)) { r.readOnly = true; r.data = { prepared: old }; return; }
    const pkg = tidy({ ...next, updatedAt: stamp(old) });
    s.prepared = s.prepared.map((p, i) => (i === idx ? pkg : p));
    r.changed.prepared = true;
    if (removed.length) r.removedMedia = removed;
    r.data = { prepared: pkg };
  } };

  H['prepared:move'] = { admin: true, fn(s, P, op, r) {
    const idx = findIdx(s, op.id);
    if (op.dir !== -1 && op.dir !== 1) fail('Geçersiz yön', 'Invalid direction');
    fixedTitle(r, s.prepared[idx].id);
    const to = idx + op.dir;
    if (to < 0 || to >= s.prepared.length) { r.readOnly = true; r.data = {}; return; }
    const list = [...s.prepared];
    [list[idx], list[to]] = [list[to], list[idx]];
    s.prepared = list;
    r.changed.prepared = true;
    r.data = {};
  } };

  H['prepared:delete'] = { admin: true, fn(s, P, op, r) {
    const idx = findIdx(s, op.id);
    const old = s.prepared[idx];
    setList(s, s.prepared.filter((p, i) => i !== idx));
    r.changed.prepared = true;
    fixedTitle(r, old.id);
    const removed = bulletinMediaIds(old);
    if (removed.length) r.removedMedia = removed;
    r.data = {};
  } };

  H['prepared:publish'] = { admin: true, fn(s, P, op, r, ctx) {
    // 1. Dogrulama: hicbir sey yazilmaz
    const idx = findIdx(s, op.id);
    const pkg = s.prepared[idx];
    // Onay penceresinde gosterilen hal yayinlanir. updatedAt kesin arttigi icin on adimin okudugu paketle bunun ayni
    // oldugu da bununla kesinlesir (U-23: ayri "tur secimi degisti" hatasi yok).
    if (op.ifUpdatedAt !== pkg.updatedAt) stale();
    const mediaIds = bulletinMediaIds(pkg);
    if (!pkg.text && !mediaIds.length) B.emptyBulletin();
    const vis = B.visOf(s, isObj(pkg.visibility) ? pkg.visibility : undefined);
    const raw = isObj(pkg.visibility) ? pkg.visibility : {};
    const had = raw.mode === 'custom' && ((Array.isArray(raw.allowedProfiles) ? raw.allowedProfiles.length : 0)
      + (Array.isArray(raw.allowedGroups) ? raw.allowedGroups.length : 0)) > 0;
    const nobody = vis.mode === 'admin' || (vis.mode === 'custom' && !vis.allowedProfiles.length && !vis.allowedGroups.length);
    if (vis.mode === 'custom' && nobody && had) {
      fail('Bu güncellemenin kitlesindeki taraflar artık yok; görünürlüğü seçin',
        'The parties this update was meant for no longer exist; choose who can see it');
    }
    if (revealCount(pkg) && nobody) {
      fail('Yalnız Kriz Masasına görünen bir güncelleme haritada bir şey açamaz; görünürlüğü seçin',
        'An update visible only to the Crisis Staff cannot reveal anything on the map; choose who can see it');
    }
    if (pkg.pinned === true && (Array.isArray(s.bulletins) ? s.bulletins : []).filter(isPinned).length >= BULLETIN_PINNED_MAX) {
      fail(`En fazla ${BULLETIN_PINNED_MAX} bülten sabitlenebilir; önce birinin sabitlemesini kaldırın`,
        `At most ${BULLETIN_PINNED_MAX} bulletins can be pinned; unpin one first`);
    }
    // Tur: dosya kipinde on adim (realtime.js) basligi ctx.round'a koydu. Paket tur istemiyor ama on adim yazdiysa
    // paket arada degismistir (ifUpdatedAt bunu zaten yakalar; bu satir son bekcidir, metin ayni).
    let header = null;
    if (ctx.rounds && pkg.saveRound === true) header = writtenHeader(ctx.round);
    else if (ctx.round && pkg.saveRound !== true) stale();
    const plan = revealPlan(s, pkg, vis, { closureMax: PUBLISH_CLOSURE_MAX });
    if (plan.tooMany) {
      fail(`Bağlı küme çok büyük: en fazla ${PUBLISH_CLOSURE_MAX} varlık birlikte yayınlanabilir`,
        `The linked set is too large: at most ${PUBLISH_CLOSURE_MAX} entities can be published together`);
    }
    const crises = Array.isArray(pkg.crises) ? prepareCrises(s, pkg.crises, { strict: false }) : null;
    // 2. Bulten: isleyici kendi icinde once dogrular, sonra yazar. Silinmis ogeye bag cagridan once duser (raporlanir).
    const add = { text: pkg.text || '', visibility: vis };
    if (mediaIds.length) add.media = mediaIds;
    if (typeof pkg.itemId === 'string' && pkg.itemId) { if (!plan.skipped.anchor) add.itemId = pkg.itemId; } else if (isObj(pkg.place)) add.place = pkg.place;
    if (pkg.source) add.source = pkg.source;
    H['bulletin:add'].fn(s, P, add, r, { ...ctx, exceptPrepared: pkg.id });
    // Bu noktadan sonra hicbir sey hata firlatmaz
    let bulletin = r.data.bulletin;
    if (pkg.pinned === true) {
      bulletin = { ...bulletin, pinned: true };
      s.bulletins = s.bulletins.map((b) => (b.id === bulletin.id ? bulletin : b));
    }
    // 3. Tur basligi (icerik acilistan once: eski kipte simdi, dosya kipinde on adimda yazildi)
    let round = null;
    let dropped = {};
    if (header) {
      dropped = keepRound(s, r, header);
      round = header;
    } else if (pkg.saveRound === true && !ctx.rounds) {
      round = pushSnapshot(s, pkg.roundName || '', '', P.id);
    }
    // 4. Acilis yazimlari: once katmanlar, sonra ogeler ve ulkeler (plan yeni katman haline gore kuruldu)
    const now = Date.now();
    const copyVis = (v) => ({ ...v, allowedProfiles: [...v.allowedProfiles], allowedGroups: [...v.allowedGroups] });
    const layersWere = new Map(s.layers.map((l) => [l.id, l]));
    const before = (x) => layersWere.get(x.layerId) || null;
    for (const x of plan.layers) {
      const i = s.layers.findIndex((l) => l.id === x.id);
      s.layers[i] = { ...s.layers[i], visibility: copyVis(x.visibility) };
      r.changed.layers.add(x.id);
      r.broad = true; // layer:update ile ayni: gorunurluk degisti, tam durum yeniden gider
    }
    for (const x of plan.items) {
      const i = s.items.findIndex((it) => it.id === x.id);
      const old = s.items[i];
      const next = { ...old, visibility: copyVis(x.visibility), updatedAt: now };
      s.items[i] = keepsStamp(s, old, next, before(old)) ? { ...next, updatedAt: old.updatedAt } : next;
      r.changed.items.add(x.id);
    }
    const applied = [];
    for (const x of plan.countries) {
      const old = s.countries[x.code];
      const base = x.applyPending ? applyPending(old) : old;
      if (x.applyPending) applied.push(x.code);
      const next = { ...base, visibility: copyVis(x.visibility), updatedAt: now };
      if (x.hide) next.hidden = true;
      if (keepsCountryStamp(s, old, next, before(old))) next.updatedAt = old.updatedAt;
      s.countries[x.code] = next;
      r.changed.countries.add(x.code);
    }
    const events = crises ? commitCrises(s, r, crises) : null; // SPEC-v42 1.8
    // 5. Paket silinir; gorselleri artik bultenindir (removedMedia'ya girmez)
    setList(s, s.prepared.filter((p, i) => i !== idx));
    r.changed.prepared = true;
    r.target = bulletin.id;
    r.data = {
      bulletin,
      revealed: { items: plan.items.length, layers: plan.layers.length, countries: plan.countries.length },
      unchanged: plan.unchanged.items + plan.unchanged.layers + plan.unchanged.countries,
      skipped: plan.skipped,
      applied,
      ...(events ? { crises: events } : {}),
      ...(round ? { round: { id: round.id, name: round.name, nameEn: round.nameEn } } : {}),
      ...dropped,
    };
  } };
}
