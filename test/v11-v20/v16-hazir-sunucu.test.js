// SPEC-v16 6 (kol D): hazir kriz guncellemeleri, sunucu islemleri (applyOp ile saf testler). Kurgusal Model BM kriz
// haritasi ve masa oyunu; zararsiz bir egitim ve oyun yazilimi. Bes islemin yetkisi, iki dilli hatalar, reddedilen
// istegin oturumu degistirmemesi, yayinin ya hep ya hic olmasi, acilis kurali, tur kaydi, kalicilik yollari.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOp, newSessionData, makeProfile, upgradeSession, OP_KINDS, sessionMeta,
} from '../../server/ops.js';
import { historyClass } from '../../server/undo.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { filterStateFor } from '../../shared/visibility.js';
import { PREPARED_MAX } from '../../shared/prepared.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ADMIN_ERR = 'Bu işlem yalnız Kriz Masası (admin) içindir';
const KINDS = ['prepared:save', 'prepared:update', 'prepared:move', 'prepared:delete', 'prepared:publish'];
const NOT_FOUND = 'Hazır güncelleme bulunamadı; yayınlanmış ya da silinmiş olabilir';
const NOT_FOUND_EN = 'Prepared update not found; it may have been published or deleted';
const STALE = 'Bu hazır güncelleme başka bir sekmede değişti; yeniden açıp bakın';
const STALE_EN = 'This prepared update was changed in another tab; open it again and check';
const V = (mode, allowedProfiles = [], allowedGroups = []) => ({ mode, allowedProfiles, allowedGroups });
const MD = (n) => `md_${String(n).padStart(12, 'a')}`;
const meta = (id) => ({ id, mime: 'image/png', bytes: 100, name: 'foto.png', w: 8, h: 6 });
const ctxMedia = (...ids) => ({ media: Object.fromEntries(ids.map((id) => [id, meta(id)])) });

function world() {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Hazır', admin });
  const d1 = makeProfile({ username: 'lubnan', role: 'delegate', passHash: FAKE_HASH });
  const d2 = makeProfile({ username: 'israil', role: 'delegate', passHash: FAKE_HASH });
  const obs = makeProfile({ username: 'basin', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d1, d2, obs);
  const run = (kind, payload = {}, ctx = {}) => applyOp(s, admin, { kind, ...payload }, ctx);
  const hid = run('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const mk = (layerId, x = {}) => run('item:create', { item: { type: 'marker', layerId, geometry: { type: 'Point', coordinates: [35.5, 33.8] }, ...x } }).data.item;
  const a = mk(hid.id, { title: 'Gizli birlik', visibility: { mode: 'admin' } });
  const b = mk(hid.id, { title: 'Katmanla gelen' });
  const c = mk(open.id, { title: 'Açık birlik' });
  return { s, admin, d1, d2, obs, run, hid, open, a, b, c };
}
const errorOf = (fn) => { try { fn(); } catch (e) { return e; } return null; };
function rejects(s, by, op, tr, en, ctx = {}) {
  const before = JSON.stringify(s);
  const e = errorOf(() => applyOp(s, by, op, ctx));
  assert.ok(e && e.message && e.messageEn && e.message !== e.messageEn, `${op.kind}: iki dilli hata (${e && e.message})`);
  if (tr) assert.equal(e.message, tr, op.kind);
  if (en) assert.equal(e.messageEn, en, op.kind);
  assert.equal(JSON.stringify(s), before, `${op.kind}: reddedilen istek oturumu degistirmedi`);
  return e;
}

test('bes islem kayitli, admin, geri al sinifi no; delege ve gozlemci yonetici hatasi alir', () => {
  const { s, d1, obs } = world();
  for (const k of KINDS) {
    assert.ok(OP_KINDS.includes(k), k);
    assert.equal(historyClass(k), 'no', k);
    rejects(s, d1, { kind: k, id: 'pr_aaaaaaaa' }, ADMIN_ERR);
    rejects(s, obs, { kind: k, id: 'pr_aaaaaaaa' }, ADMIN_ERR);
  }
});

test('prepared:save: bos paket, varsayilan gorunurluk, sabit gunluk basligi, tavan 30', () => {
  const { s, run } = world();
  assert.equal('prepared' in s, false, 'yeni komitede alan yok');
  const rev = s.rev;
  const r = run('prepared:save', {});
  const p = r.data.prepared;
  assert.match(p.id, /^pr_/);
  assert.equal(p.visibility.mode, 'admin');
  assert.equal(p.text, '');
  assert.equal(p.title, '');
  assert.equal(r.changed.prepared, true);
  assert.equal(s.rev, rev + 1);
  assert.equal(r.log.action, 'prepared:save');
  assert.equal(r.log.title, 'Hazır güncelleme');
  assert.equal(r.log.titleEn, 'Prepared update');
  const r2 = run('prepared:save', { title: 'Gizli başlık', text: 'Gizli not' });
  assert.equal(r2.log.title, 'Hazır güncelleme', 'baslik gunluge girmez (U-20)');
  assert.equal(r2.changed.items.size + r2.changed.bulletins.size + r2.changed.layers.size, 0);
  rejects(s, s.profiles[0], { kind: 'prepared:save', title: 'x'.repeat(81) }, 'Başlık en fazla 80 karakter olabilir', 'The title can be at most 80 characters');
  rejects(s, s.profiles[0], { kind: 'prepared:save', text: 'x'.repeat(2001) });
  rejects(s, s.profiles[0], { kind: 'prepared:save', text: 5 });
  rejects(s, s.profiles[0], { kind: 'prepared:save', visibility: 'herkes' });
  rejects(s, s.profiles[0], { kind: 'prepared:save', place: { lat: 1, lng: 2 }, itemId: 'itm_abcdefgh' });
  rejects(s, s.profiles[0], { kind: 'prepared:save', roundName: 'x'.repeat(121) });
  while (s.prepared.length < PREPARED_MAX) run('prepared:save', {});
  rejects(s, s.profiles[0], { kind: 'prepared:save' }, 'En fazla 30 hazır güncelleme saklanabilir; önce birini silin',
    'At most 30 prepared updates can be kept; delete one first');
});

test('prepared:save / update: acilis listesi dogrulamasi; pakette duran silinmis kimlik kabul edilir', () => {
  const { s, run, a, hid } = world();
  const admin = s.profiles[0];
  rejects(s, admin, { kind: 'prepared:save', reveal: { items: ['itm_yok12345'] } }, 'Açılacak öğe bulunamadı', 'The item to reveal was not found');
  rejects(s, admin, { kind: 'prepared:save', reveal: { layers: ['ly_yok12345'] } }, 'Açılacak katman bulunamadı', 'The layer to reveal was not found');
  rejects(s, admin, { kind: 'prepared:save', reveal: { countries: ['JO'] } }, 'Açılacak ülke değişikliği bulunamadı', 'The country change to reveal was not found');
  rejects(s, admin, { kind: 'prepared:save', reveal: { items: 'x' } });
  rejects(s, admin, { kind: 'prepared:save', reveal: { items: Array.from({ length: 201 }, () => a.id) } }, 'En fazla 200 öğe açılabilir', 'At most 200 items can be revealed');
  const p = run('prepared:save', { reveal: { items: [a.id], layers: [hid.id] } }).data.prepared;
  assert.deepEqual(p.reveal, { items: [a.id], layers: [hid.id] });
  run('item:delete', { id: a.id });
  const r = run('prepared:update', { id: p.id, ifUpdatedAt: p.updatedAt, reveal: { items: [a.id], layers: [] } });
  assert.deepEqual(r.data.prepared.reveal, { items: [a.id] }, 'silinmis ama pakette duran kimlik kalir; bos liste yazilmaz');
});

test('prepared:update: ifUpdatedAt, null kaldirir, degismeyen readOnly, updatedAt hep artar', () => {
  const { s, run, a } = world();
  const admin = s.profiles[0];
  const p = run('prepared:save', { text: 'Not', itemId: a.id, roundName: 'Tur', saveRound: true, pinned: true }).data.prepared;
  rejects(s, admin, { kind: 'prepared:update', id: 'pr_yokyokyok', text: 'x' }, NOT_FOUND, NOT_FOUND_EN);
  rejects(s, admin, { kind: 'prepared:update', id: p.id, ifUpdatedAt: p.updatedAt - 1, text: 'x' }, STALE, STALE_EN);
  const same = run('prepared:update', { id: p.id, ifUpdatedAt: p.updatedAt, text: 'Not' });
  assert.equal(same.readOnly, true);
  const r = run('prepared:update', { id: p.id, ifUpdatedAt: p.updatedAt, text: 'Yeni', itemId: null, roundName: null, saveRound: false, pinned: false });
  const q = r.data.prepared;
  assert.equal(q.text, 'Yeni');
  for (const k of ['itemId', 'roundName', 'saveRound', 'pinned']) assert.equal(k in q, false, k);
  assert.ok(q.updatedAt > p.updatedAt);
  const q2 = run('prepared:update', { id: p.id, ifUpdatedAt: q.updatedAt, title: 'B' }).data.prepared;
  assert.ok(q2.updatedAt > q.updatedAt, 'ayni milisaniyede de artar');
  assert.equal(r.log.title, 'Hazır güncelleme');
});

test('gorseller: pakete baglanir, cikan dosya removedMedia, baska bultene / pakete bagli gorsel reddedilir', () => {
  const { s, run } = world();
  const admin = s.profiles[0];
  rejects(s, admin, { kind: 'prepared:save', media: [MD(1)] }, 'Görsel bulunamadı; yeniden yükleyin');
  const p = run('prepared:save', { media: [MD(1), MD(2)] }, ctxMedia(MD(1), MD(2))).data.prepared;
  assert.deepEqual(p.media.map((m) => m.id), [MD(1), MD(2)]);
  // baska paket ve bulten ayni gorseli alamaz
  rejects(s, admin, { kind: 'prepared:save', media: [MD(1)] }, 'Bu görsel başka bir bültene ya da hazır güncellemeye bağlı',
    'This image is already attached to another bulletin or prepared update', ctxMedia(MD(1)));
  rejects(s, admin, { kind: 'bulletin:add', text: 'x', media: [MD(2)] }, 'Bu görsel başka bir bültene ya da hazır güncellemeye bağlı', null, ctxMedia(MD(2)));
  const b = run('bulletin:add', { text: 'B', media: [MD(3)] }, ctxMedia(MD(3))).data.bulletin;
  rejects(s, admin, { kind: 'prepared:update', id: p.id, media: [MD(1), MD(3)] }, 'Bu görsel başka bir bültene bağlı', null, ctxMedia(MD(3)));
  rejects(s, admin, { kind: 'bulletin:update', id: b.id, media: [MD(3), MD(1)] }, 'Bu görsel başka bir bültene ya da hazır güncellemeye bağlı', null, ctxMedia(MD(1)));
  // kendi gorselleri ctx.media olmadan da kalir; cikan kimlik removedMedia
  const r = run('prepared:update', { id: p.id, media: [MD(2)] });
  assert.deepEqual(r.removedMedia, [MD(1)]);
  const d = run('prepared:delete', { id: p.id });
  assert.deepEqual(d.removedMedia, [MD(2)]);
  assert.equal('prepared' in s, false, 'son paket silinince alan kalkar');
});

test('prepared:move: yukari, asagi, uc readOnly; updatedAt degismez', () => {
  const { s, run } = world();
  const ids = [1, 2, 3].map((n) => run('prepared:save', { title: `P${n}` }).data.prepared.id);
  const at = s.prepared[2].updatedAt;
  run('prepared:move', { id: ids[2], dir: -1 });
  assert.deepEqual(s.prepared.map((p) => p.id), [ids[0], ids[2], ids[1]]);
  assert.equal(s.prepared[1].updatedAt, at);
  assert.equal(run('prepared:move', { id: ids[0], dir: -1 }).readOnly, true);
  assert.equal(run('prepared:move', { id: ids[1], dir: 1 }).readOnly, true);
  rejects(s, s.profiles[0], { kind: 'prepared:move', id: ids[0], dir: 2 });
  rejects(s, s.profiles[0], { kind: 'prepared:move', id: 'pr_yokyokyok', dir: 1 }, NOT_FOUND);
});

test('prepared:publish: bulten, acilis, paket silinir; gorsel bultene gecer; tek rev, tek gunluk satiri', () => {
  const { s, run, a, b, c, hid, d1 } = world();
  run('country:update', { code: 'LB', patch: { name: 'Lübnan', layerId: hid.id, visibility: { mode: 'inherit' } } });
  const p = run('prepared:save', {
    title: 'Sabah', text: 'Limanda patlama', visibility: V('public'), media: [MD(1)], itemId: a.id,
    reveal: { items: [a.id, c.id], layers: [hid.id], countries: ['LB'] },
  }, ctxMedia(MD(1))).data.prepared;
  run('item:delete', { id: b.id });
  const rev = s.rev;
  const logs = s.log.length;
  const r = run('prepared:publish', { id: p.id, ifUpdatedAt: p.updatedAt }, ctxMedia(MD(1)));
  assert.equal(s.rev, rev + 1);
  assert.equal(s.log.length, logs + 1);
  assert.equal(r.log.action, 'prepared:publish');
  assert.equal(r.log.title, 'Limanda patlama', 'yayinin gunluk basligi notun basi');
  const bn = s.bulletins.at(-1);
  assert.equal(bn.text, 'Limanda patlama');
  assert.equal(bn.visibility.mode, 'public');
  assert.deepEqual(bn.media.map((m) => m.id), [MD(1)]);
  assert.equal(bn.itemId, a.id);
  assert.equal(r.removedMedia, undefined, 'gorsel silinmez, bultene gecti');
  assert.equal('prepared' in s, false, 'paket listeden kalkti');
  assert.equal(r.changed.prepared, true);
  assert.ok(r.changed.bulletins.has(bn.id));
  assert.equal(r.broad, true, 'katman acildi: tam durum');
  assert.equal(s.layers.find((l) => l.id === hid.id).visibility.mode, 'public');
  assert.equal(s.items.find((i) => i.id === a.id).visibility.mode, 'public');
  assert.equal(s.items.find((i) => i.id === c.id).visibility.mode, 'inherit', 'zaten acik (katmandan), yazilmadi');
  assert.deepEqual(r.data.revealed, { items: 1, layers: 1, countries: 0 });
  assert.equal(r.data.unchanged, 2, 'acik oge ve katmanla acilan ulke');
  assert.equal(r.data.bulletin.id, bn.id);
  // delege ayni durumda bulteni ve ogeyi gorur
  const view = filterStateFor({ ...s, session: sessionMeta(s) }, d1);
  assert.ok(view.bulletins.some((x) => x.id === bn.id && x.itemId === a.id));
  assert.ok(view.items.some((x) => x.id === a.id));
  // ikinci yayin: bulunamadi, hicbir sey iki kez olmaz
  rejects(s, s.profiles[0], { kind: 'prepared:publish', id: p.id, ifUpdatedAt: p.updatedAt }, NOT_FOUND, NOT_FOUND_EN, ctxMedia(MD(1)));
  assert.equal(s.bulletins.length, 1);
});

test('prepared:publish: artik olmayanlar atlanir ve raporlanir; bag silinmisse bulten bagsiz cikar', () => {
  const { s, run, a, b, hid, open } = world();
  const p = run('prepared:save', { text: 'X', visibility: V('public'), itemId: b.id, reveal: { items: [a.id, b.id], layers: [hid.id, open.id] } }).data.prepared;
  run('item:delete', { id: b.id });
  run('layer:delete', { id: hid.id, moveItemsTo: open.id });
  const r = run('prepared:publish', { id: p.id, ifUpdatedAt: p.updatedAt });
  assert.deepEqual(r.data.skipped.items, [b.id]);
  assert.deepEqual(r.data.skipped.layers, [hid.id]);
  assert.equal(r.data.skipped.anchor, true);
  assert.equal('itemId' in s.bulletins[0], false);
  assert.equal(r.data.revealed.items, 0, 'a acik katmana tasindi (inherit), zaten acik');
});

test('prepared:publish: ya hep ya hic, her ret oturumu bayt bayt ayni birakir', () => {
  const { s, run, a, d1, d2 } = world();
  const admin = s.profiles[0];
  const pub = (p, ctx = {}) => ({ kind: 'prepared:publish', id: p.id, ifUpdatedAt: p.updatedAt });
  // bos paket
  const empty = run('prepared:save', { title: 'Bos' }).data.prepared;
  rejects(s, admin, pub(empty), 'Bülten boş olamaz: bir not yazın ya da görsel ekleyin');
  // yalniz Kriz Masasi kitlesi + acilis listesi
  const adm = run('prepared:save', { text: 'X', reveal: { items: [a.id] } }).data.prepared;
  rejects(s, admin, pub(adm), 'Yalnız Kriz Masasına görünen bir güncelleme haritada bir şey açamaz; görünürlüğü seçin',
    'An update visible only to the Crisis Staff cannot reveal anything on the map; choose who can see it');
  // custom kitlenin taraflari silinmis
  const cust = run('prepared:save', { text: 'X', visibility: V('custom', [d1.id, d2.id]) }).data.prepared;
  run('profile:delete', { id: d1.id });
  run('profile:delete', { id: d2.id });
  rejects(s, admin, pub(s.prepared.find((p) => p.id === cust.id)), 'Bu güncellemenin kitlesindeki taraflar artık yok; görünürlüğü seçin',
    'The parties this update was meant for no longer exist; choose who can see it');
  // ifUpdatedAt eksik ya da tutmuyor
  const ok = run('prepared:save', { text: 'Tamam', visibility: V('public'), pinned: true }).data.prepared;
  rejects(s, admin, { kind: 'prepared:publish', id: ok.id }, STALE);
  rejects(s, admin, { kind: 'prepared:publish', id: ok.id, ifUpdatedAt: ok.updatedAt + 5 }, STALE, STALE_EN);
  // sabit bulten tavani dolu
  for (let i = 0; i < 3; i++) {
    const bn = run('bulletin:add', { text: `S${i}` }).data.bulletin;
    run('bulletin:pin', { id: bn.id });
  }
  rejects(s, admin, pub(ok), 'En fazla 3 bülten sabitlenebilir; önce birinin sabitlemesini kaldırın');
  // gorsel dosyasi diskte yok (ctx.media bos)
  const img = run('prepared:save', { text: 'G', visibility: V('public'), media: [MD(7)] }, ctxMedia(MD(7))).data.prepared;
  rejects(s, admin, pub(img), 'Görsel bulunamadı; yeniden yükleyin');
  // bag kapanisi 200'u asar
  const chain = [];
  for (let i = 0; i <= 200; i++) chain.push(run('item:create', { item: { type: 'marker', layerId: a.layerId, geometry: { type: 'Point', coordinates: [35, 33] } } }).data.item.id);
  for (let i = 0; i < chain.length - 1; i++) s.items.find((x) => x.id === chain[i]).linked = [{ kind: 'item', id: chain[i + 1] }];
  const big = run('prepared:save', { text: 'B', visibility: V('public'), reveal: { items: [chain[0]] } }).data.prepared;
  rejects(s, admin, pub(big), 'Bağlı küme çok büyük: en fazla 200 varlık birlikte yayınlanabilir');
  // bulten tavani dolu
  s.bulletins = [...s.bulletins, ...Array.from({ length: 497 }, (_, i) => ({ id: `bn_${String(i).padStart(8, '0')}`, text: 'x', createdAt: 1, updatedAt: 1, visibility: V('admin') }))];
  const unp = run('prepared:save', { text: 'Son', visibility: V('public') }).data.prepared;
  rejects(s, admin, pub(unp), 'Bu komitede en fazla 500 bülten olabilir; yeni bülten için eskilerden birini silin');
});

test('prepared:publish: acilis kitleyi daraltmaz; custom pakette herkese acik oge herkese acik kalir', () => {
  const { s, run, c, a, d1 } = world();
  const p = run('prepared:save', { text: 'Iki taraf', visibility: V('custom', [d1.id]), reveal: { items: [c.id, a.id] } }).data.prepared;
  run('prepared:publish', { id: p.id, ifUpdatedAt: p.updatedAt });
  assert.equal(s.items.find((i) => i.id === c.id).visibility.mode, 'inherit', 'herkese acik katmandan, dokunulmadi');
  const av = s.items.find((i) => i.id === a.id).visibility;
  assert.equal(av.mode, 'custom');
  assert.deepEqual(av.allowedProfiles, [d1.id]);
});

test('prepared:publish: ulke taslagi once uygulanir', () => {
  const { s, run, hid } = world();
  run('country:update', { code: 'SY', patch: { name: 'Eski', layerId: hid.id, visibility: { mode: 'admin' }, pending: { name: 'Yeni ad' } } });
  const p = run('prepared:save', { text: 'Toprak', visibility: V('public'), reveal: { countries: ['sy'] } }).data.prepared;
  assert.deepEqual(p.reveal.countries, ['SY']);
  const r = run('prepared:publish', { id: p.id, ifUpdatedAt: p.updatedAt });
  const sy = s.countries.SY;
  assert.equal(sy.name, 'Yeni ad');
  assert.equal('pending' in sy, false);
  assert.equal(sy.visibility.mode, 'public');
  assert.deepEqual(r.data.applied, ['SY']);
});

test('prepared:publish: tur kaydi; eski kipte icerik acilistan once, dosya kipinde ctx.round basligi', () => {
  const { s, run, a } = world();
  const p = run('prepared:save', { text: 'Tur', visibility: V('public'), saveRound: true, roundName: 'Sabah turu', reveal: { items: [a.id] } }).data.prepared;
  const r = run('prepared:publish', { id: p.id, ifUpdatedAt: p.updatedAt });
  const snap = s.snapshots.at(-1);
  assert.equal(snap.name, 'Sabah turu');
  assert.equal(snap.data.items.find((i) => i.id === a.id).visibility.mode, 'admin', 'tur yayindan onceki durum');
  assert.equal(r.data.round.name, 'Sabah turu');
  // dosya kipi
  const w = world();
  const q = w.run('prepared:save', { text: 'Tur', visibility: V('public'), saveRound: true }).data.prepared;
  const admin = w.s.profiles[0];
  rejects(w.s, admin, { kind: 'prepared:publish', id: q.id, ifUpdatedAt: q.updatedAt }, 'Kayıt noktası diske yazılamadı', null, { rounds: true });
  const header = { id: 'n_abcdefgh', name: 'Dosya turu', nameEn: '', createdAt: 1, by: admin.id };
  const r2 = w.run('prepared:publish', { id: q.id, ifUpdatedAt: q.updatedAt }, { rounds: true, round: header });
  assert.equal(w.s.snapshots.at(-1).id, 'n_abcdefgh');
  assert.equal('data' in w.s.snapshots.at(-1), false);
  assert.ok(Array.isArray(r2.removedRounds));
  // on adim tur yazdi ama paket artik tur istemiyor: ret (yazilan dosya realtime.js catch'inde silinir)
  const z = w.run('prepared:save', { text: 'Tursuz', visibility: V('public') }).data.prepared;
  rejects(w.s, admin, { kind: 'prepared:publish', id: z.id, ifUpdatedAt: z.updatedAt }, STALE, null, { rounds: true, round: header });
});

test('kalicilik: eski kayit alan kazanmaz; upgradeSession bozugu temizler; proje ice aktarimi gorseli dusurur; tur geri yuklemesi paketlere dokunmaz', () => {
  const { s, run, a } = world();
  const plain = JSON.parse(JSON.stringify(s));
  upgradeSession(plain, () => {});
  assert.equal('prepared' in plain, false);
  const junk = JSON.parse(JSON.stringify(s));
  junk.prepared = [null, { id: 'bozuk' }];
  upgradeSession(junk, () => {});
  assert.equal('prepared' in junk, false, 'bos kalan liste alanla birlikte kalkar');
  run('snapshot:create', { name: 'T1' });
  const p = run('prepared:save', { title: 'Paket', text: 'Not', media: [MD(1)], reveal: { items: [a.id] } }, ctxMedia(MD(1))).data.prepared;
  const kept = JSON.parse(JSON.stringify(s));
  upgradeSession(kept, () => {});
  assert.deepEqual(kept.prepared, s.prepared);
  run('snapshot:restore', { id: s.snapshots[0].id });
  assert.deepEqual(s.prepared.map((x) => x.id), [p.id], 'tur geri yuklemesi paketlere dokunmaz');
  const project = { ...JSON.parse(JSON.stringify(s)), format: PROJECT_FORMAT, version: PROJECT_VERSION };
  const imported = sessionFromProject(project);
  assert.equal(imported.prepared.length, 1);
  assert.equal(imported.prepared[0].id, p.id);
  assert.equal(imported.prepared[0].title, 'Paket');
  assert.equal('media' in imported.prepared[0], false, 'gorsel baytlari proje dosyasinda yok');
  const old = sessionFromProject({ ...project, prepared: undefined });
  assert.equal('prepared' in old, false);
});
