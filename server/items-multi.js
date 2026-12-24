// Zorby Map: kurgusal Model BM kriz haritasi. Coklu secim islemleri (SPEC-v16 3, kol A): items:move, items:delete
// (kol A1); items:createMany (kol A3). Hepsi yalniz Kriz Masasi (admin: true). Zararsiz kod.
// Kural: once butun girdiler dogrulanir, en sonda yazilir (reddedilen istek yarim degisiklik birakmaz). Varlik yerinde
// degistirilmez, yenisi konur (geri al nesne kimligiyle karsilastirir, server/undo.js chains).
// helpers: server/ops.js'in gecirdigi yardimcilar (liste ops.js registerMultiOps satirinda ve
// docs/denetim/paket3a-2026-11-15/uygulama-iskelet.md'de).
import { remapLinks } from '../shared/command.js';
import {
  MULTI_MAX, CREATE_MANY_MAX, MOVE_MAX_DLNG, MOVE_MAX_DLAT, LNG_LIMIT, shiftGeometry, groupBounds, geometryBounds, worldDelta,
} from '../shared/move.js';
import { CREATE_MANY_MAX_BYTES, createManyBytes } from '../shared/create-many.js';

// Ortak kimlik dogrulamasi. Doner: { list: tekrarsiz kimlikler (istek sirasiyla), byId: Map(id -> [idx, oge]) }
function checkIds(s, op, { fail, layerById }) {
  if (!Array.isArray(op.ids) || !op.ids.length) fail('Öğe listesi boş', 'The item list is empty');
  if (!op.ids.every((x) => typeof x === 'string')) fail('Öğe listesi geçersiz', 'The item list is invalid');
  const list = [...new Set(op.ids)];
  if (list.length > MULTI_MAX) {
    fail(`Bir seferde en fazla ${MULTI_MAX} öğe değiştirilebilir`, `At most ${MULTI_MAX} items can be changed at once`);
  }
  const want = new Set(list);
  const byId = new Map();
  s.items.forEach((it, idx) => { if (want.has(it.id)) byId.set(it.id, [idx, it]); });
  for (const id of list) {
    const hit = byId.get(id);
    if (!hit) fail('Öğe bulunamadı', 'Item not found');
    const layer = layerById(s, hit[1].layerId);
    if (layer && layer.locked) {
      const name = String(hit[1].title || hit[1].titleEn || hit[1].type || '').slice(0, 80);
      const nameEn = String(hit[1].titleEn || hit[1].title || hit[1].type || '').slice(0, 80);
      fail(`"${name}" kilitli katmanda; seçimden çıkarın`, `"${nameEn}" is on a locked layer; remove it from the selection`);
    }
  }
  return { list, byId };
}

function countTitle(r, n, setTitle) {
  setTitle(r, `${n} öğe`, `${n} ${n === 1 ? 'item' : 'items'}`);
}

function inRange(geometry) {
  const b = geometryBounds(geometry);
  return !!b && b[1] >= -90 && b[3] <= 90 && b[0] >= -LNG_LIMIT && b[2] <= LNG_LIMIT;
}

export function registerMultiOps(H, helpers) {
  const { fail, setTitle } = helpers;

  // { ids, dLng, dLat, nudge? }: her koordinata ayni fark (derece, 6 ondalik); grup dunya sarmasiyla birlikte kayar.
  // nudge yalniz geri al birlesme anahtarinda okunur (server/undo.js mergeKeyOf).
  H['items:move'] = { admin: true, fn(s, P, op, r) {
    const { list, byId } = checkIds(s, op, helpers);
    const { dLng, dLat } = op;
    const okNum = (v, max) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max;
    if (!okNum(dLng, MOVE_MAX_DLNG) || !okNum(dLat, MOVE_MAX_DLAT)) fail('Taşıma miktarı geçersiz', 'The move distance is invalid');
    if (dLng === 0 && dLat === 0) fail('Taşıma miktarı sıfır', 'The move distance is zero');
    const olds = list.map((id) => byId.get(id));
    const dl = worldDelta(groupBounds(olds.map(([, it]) => it)), dLng);
    const now = Date.now();
    const next = [];
    for (const [idx, old] of olds) {
      const geometry = shiftGeometry(old.geometry, dl, dLat);
      if (!inRange(geometry)) {
        fail('Öğeler haritanın kuzey ya da güney sınırının dışına çıkıyor', 'The items would move past the northern or southern edge of the map');
      }
      next.push([idx, { ...old, geometry, updatedAt: now }]);
    }
    for (const [idx, item] of next) { s.items[idx] = item; r.changed.items.add(item.id); }
    r.target = '';
    countTitle(r, next.length, setTitle);
    r.data = { count: next.length };
  } };

  // { ids }: hepsi tek suzmeyle silinir (dizi yerinde kisalir). Baglar (bulten konumu, catisma raporu) tekli item:delete
  // ile ayni: oge silinir, bulten gorunurlugu realtime.js viewerPatch icinde yeniden hesaplanir.
  H['items:delete'] = { admin: true, fn(s, P, op, r) {
    const { list } = checkIds(s, op, helpers);
    const gone = new Set(list);
    let w = 0;
    for (const it of s.items) if (!gone.has(it.id)) s.items[w++] = it;
    s.items.length = w;
    for (const id of list) r.changed.items.add(id);
    r.target = '';
    countTitle(r, list.length, setTitle);
    r.data = { count: list.length };
  } };

  // SPEC-v16 3.3 (kol A3): { items } coklu Cogalt ve Kriz Masasinin cok ogeli yapistirmasi tek islem. Her oge tekli
  // item:create isleyicisinden gecer (ayni dogrulama, temizlik, oturum tavani, gorunurluk kurali; govde kopyalanmaz).
  // item:create yalniz s.items.push yapar: biri duserse eklenenler geri kesilir, hata oldugu gibi yeniden atilir
  // (hicbiri eklenmez, oturum degismez). Yanit yeni kimlikleri istek sirasiyla doner. Geri al 'undo', atomik degil.
  // SPEC-v25 5.15: copyOf (kaynak kimlikleri) ve copySid bu komiteyse komutanlik bagi kopyalara tasinir; ustu de kopyalanan oge
  // kopyaya, kopyalanmayan eski uste baglanir. Gecersiz bag sessizce duser (applyOp uzlastirmasi).
  H['items:createMany'] = { admin: true, fn(s, P, op, r, ctx) {
    const list = op.items;
    if (!Array.isArray(list) || !list.length) fail('Öğe listesi boş', 'The item list is empty');
    if (list.length > CREATE_MANY_MAX) {
      fail(`Bir seferde en fazla ${CREATE_MANY_MAX} öğe eklenebilir`, `At most ${CREATE_MANY_MAX} items can be added at once`);
    }
    if (createManyBytes(list) > CREATE_MANY_MAX_BYTES) fail('Öğeler tek seferde eklenemeyecek kadar büyük (sınır 4 MB)', 'The items are too large to add at once (the limit is 4 MB)');
    const sources = helpers.copySources(s, op, list.length);
    const create = H['item:create'].fn;
    const start = s.items.length;
    const ids = [];
    try {
      for (const [i, item] of list.entries()) {
        const one = { changed: { items: new Set() }, data: {}, target: '', title: '', titleEn: '', many: true };
        create(s, P, { kind: 'item:create', item, ...(sources ? { copyOf: [sources[i]], copySid: s.id } : {}) }, one, ctx);
        ids.push(s.items[s.items.length - 1].id);
      }
      if (sources) {
        const fresh = remapLinks(sources.map((from, i) => ({ from, to: ids[i] })), s.items.slice(start));
        fresh.forEach((it, i) => { s.items[start + i] = it; });
      }
    } catch (e) {
      s.items.length = start;
      throw e;
    }
    for (const id of ids) r.changed.items.add(id);
    r.target = '';
    countTitle(r, ids.length, setTitle);
    r.data = { ids };
  } };
}
