// SPEC-v12 istihbarat2 kolu (docs/SPEC-v12.md bolum 3 madde 4, 5, 6):
//   4. "Aciklamayi ve gorseli de goster" ayari acilan taraf basina tutulur (intelNotesFor); eski kayit bugunku gibi okunur.
//   5. Tarama raporundaki sensorlerin menzil halkalari (yalniz Kriz Masasinin ekraninda, gecici).
//   6. "Acik ama artik gorulmuyor": istihbaratla acilmis ama bu taramada o faction'in gormedigi ikonlar ve geri alma kisayolu.
//   Ayrica onceki turdan kalan M-8 C kenari (herkese acik ikon acilip sonra elle ozel yapilirsa geri alma).
// Kurgusal Model BM kriz oyunu: puanlar kullanicinin kendi yazdigi oyun degerleridir, gercek dunya silah verisi yoktur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as intel from '../../shared/intel.js';
import { haversineKm } from '../../shared/combat.js';
import { defaultScores } from '../../shared/units.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import * as vis from '../../shared/visibility.js';
import { normalizeItem } from '../../shared/schema.js';

const { filterStateFor, viewOfItem } = vis;
const src = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
// Yorum ve arayuz metninde uzun tire kullanilmaz (proje kurali); karakter kaynakta yazilmasin diye koddan kurulur
const EM_DASH = new RegExp(String.fromCharCode(0x2014));

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const itemOf = (s, id) => s.items.find((i) => i.id === id);
const viewOf = (s, p) => filterStateFor(buildFullState(s), p);
const seenBy = (s, p, id) => viewOf(s, p).items.find((i) => i.id === id) || null;
const opError = (fn, re) => assert.throws(fn, (e) => re.test(e.message) && typeof e.messageEn === 'string' && e.messageEn.length > 0);
const NOTE = 'KM notu: gece taarruza gececek';
const IMG = 'https://example.org/us.png';

// Uc faction: Mavi (A; taraflari "Mavi Kabine" grubu ve da2), Kizil (B; tarafi db), Sari (hedef ikonun sahibi; tarafi dc).
// da gruba uyedir. Hedef ikon ("Sarı Üs") gizli katmanda, aciklamasi ve gorseli var.
function setup() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'İstihbarat v12', admin });
  const mk = (username, displayName, role = 'delegate') => makeProfile({ username, displayName, role, passHash: FAKE_HASH });
  const da = mk('mavi', 'Mavi Delege');
  const da2 = mk('mavi2', 'Mavi Delege 2');
  const db = mk('kizil', 'Kızıl Delege');
  const dc = mk('sari', 'Sarı Delege');
  const obs = mk('izle', 'Gözlemci', 'observer');
  s.profiles.push(da, da2, db, dc, obs);
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const runAs = (p, kind, payload = {}, ctx) => applyOp(s, p, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const hidden = run('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const group = run('group:create', { group: { name: 'Mavi Kabine' } }).data.group;
  run('profile:update', { id: da.id, patch: { groupIds: [group.id] } });
  const fa = run('faction:create', { faction: { name: 'Mavi Ordu' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl Ordu' } }).data.faction;
  const fc = run('faction:create', { faction: { name: 'Sarı Ordu' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fc.id, relation: 'hostile' });
  run('faction:relation', { a: fb.id, b: fc.id, relation: 'hostile' });
  run('faction:update', { id: fa.id, patch: { parties: { profiles: [da2.id], groups: [group.id] } } });
  run('faction:update', { id: fb.id, patch: { parties: { profiles: [db.id], groups: [] } } });
  run('faction:update', { id: fc.id, patch: { parties: { profiles: [dc.id], groups: [] } } });
  const tank = run('unitType:create', { unitType: { name: 'Tank Modeli', category: 'tank' } }).data.unitType;
  const inf = run('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const radar = run('unitType:create', { unitType: { name: 'Arama Radarı', category: 'radar', scores: { detection: 80 } } }).data.unitType;
  const item = (extra) => run('item:create', { item: { type: 'marker', layerId: hidden.id, geometry: pt(), ...extra } }).data.item;
  const base = item({
    title: 'Sarı Üs', factionId: fc.id, forces: [{ typeId: tank.id, count: 213 }, { typeId: inf.id, count: 300 }], geometry: pt(35.5, 33.89),
    description: NOTE, descriptionEn: 'Staff note: attacks at night', imageUrl: IMG,
  });
  const profiles = () => ({ da: s.profiles.find((p) => p.id === da.id), da2, db, dc, obs });
  const notesOf = (p) => { const v = seenBy(s, p, base.id); return v ? [v.description, v.descriptionEn, v.imageUrl] : null; };
  const SHOWN = [NOTE, 'Staff note: attacks at night', IMG];
  const BLANK = ['', '', ''];
  return { s, admin, run, runAs, open, hidden, group, fa, fb, fc, tank, inf, radar, item, base, profiles, notesOf, SHOWN, BLANK };
}

// ================================================================ madde 4: aciklama ayari taraf basina

test('madde 4: A tarafina aciklamali, B tarafina aciklamasiz acilis; sonra B ye aciklamali acilis A yi etkilemez', () => {
  const { s, run, group, fa, fb, base, profiles, notesOf, SHOWN, BLANK } = setup();
  const { da, da2, db, dc, obs } = profiles();
  run('intel:reveal', { itemId: base.id, factionId: fa.id, notes: true });
  for (const p of [da, da2]) assert.deepEqual(notesOf(p), SHOWN, 'A aciklamayi gorur');
  assert.equal('intelNotes' in itemOf(s, base.id), false, 'herkes goruyor: bugunku bicim (alan yok)');
  assert.equal('intelNotesFor' in itemOf(s, base.id), false);
  // B ye aciklamasiz (kutu bos: istemci notes gondermez)
  // updatedAt disinda A nin gordugu her alan (yeni tarafa acilis zaman damgasini oynatir: eski davranis)
  const viewA = () => JSON.stringify([da, da2].map((p) => ({ ...seenBy(s, p, base.id), updatedAt: 0 })));
  const snapA = viewA();
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  assert.deepEqual(notesOf(db), BLANK, 'B aciklamayi gormez');
  for (const p of [da, da2]) assert.deepEqual(notesOf(p), SHOWN, 'A gormeye devam eder (GV-3 kapandi)');
  assert.equal(viewA(), snapA, 'A nin kopyasi ayni');
  const mid = itemOf(s, base.id);
  assert.deepEqual(mid.intel, { profiles: [da2.id, db.id], groups: [group.id] });
  assert.deepEqual(mid.intelNotesFor, { profiles: [da2.id], groups: [group.id] }, 'aciklamayi goren kimlikler ayri tutulur');
  assert.equal(mid.intelNotes, false, 'kismi listede eski bayrak guvenli tarafta: yeni alan kaybolursa kimse gormez');
  assert.equal(seenBy(s, db, base.id).forcesView.every((x) => x.approx === true), true, 'B yine tahmini sayi gorur');
  // sonra B ye aciklamali: A etkilenmez
  const exactA = JSON.stringify([seenBy(s, da, base.id), seenBy(s, da2, base.id)]);
  run('intel:reveal', { itemId: base.id, factionId: fb.id, notes: true });
  assert.deepEqual(notesOf(db), SHOWN);
  assert.equal(JSON.stringify([seenBy(s, da, base.id), seenBy(s, da2, base.id)]), exactA, 'A etkilenmez: kopyasi zaman damgasiyla birlikte birebir ayni');
  assert.equal('intelNotesFor' in itemOf(s, base.id), false, 'herkes goruyor: alanlar sadelesir');
  assert.equal('intelNotes' in itemOf(s, base.id), false);
  // A ya acikca aciklamasiz: yalniz A gizlenir, B gormeye devam eder
  run('intel:reveal', { itemId: base.id, factionId: fa.id, notes: false });
  for (const p of [da, da2]) assert.deepEqual(notesOf(p), BLANK);
  assert.deepEqual(notesOf(db), SHOWN, 'B etkilenmez');
  assert.deepEqual(itemOf(s, base.id).intelNotesFor, { profiles: [db.id], groups: [] });
  // B ye de aciklamasiz: kimse gormez, bugunku bicim (intelNotes: false)
  run('intel:reveal', { itemId: base.id, factionId: fb.id, notes: false });
  assert.deepEqual(notesOf(db), BLANK);
  assert.equal(itemOf(s, base.id).intelNotes, false);
  assert.equal('intelNotesFor' in itemOf(s, base.id), false);
  // ayni acilis yeniden: degisiklik yok
  assert.equal(run('intel:reveal', { itemId: base.id, factionId: fb.id }).readOnly, true);
  assert.equal(run('intel:reveal', { itemId: base.id, factionId: fb.id, notes: false }).readOnly, true);
  // listede olmayanlar hic gormez; Kriz Masasi her seyi gorur
  for (const p of [dc, obs]) assert.equal(seenBy(s, p, base.id), null);
  assert.equal(viewOf(s, s.profiles[0]).items.find((i) => i.id === base.id).description, NOTE);
});

test('madde 4: ters sira (once B aciklamasiz, sonra A aciklamali) ve grup uzerinden gelen taraf', () => {
  const { s, run, hidden, group, fa, fb, base, profiles, notesOf, SHOWN, BLANK } = setup();
  const { da, da2, db } = profiles();
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  assert.deepEqual(notesOf(db), BLANK);
  assert.equal(itemOf(s, base.id).intelNotes, false);
  run('intel:reveal', { itemId: base.id, factionId: fa.id, notes: true });
  assert.deepEqual(notesOf(db), BLANK, 'B hala gormez (eski kuralda o da gorurdu)');
  assert.deepEqual(notesOf(da), SHOWN, 'grup uyesi aciklamayi grubu uzerinden gorur');
  assert.deepEqual(notesOf(da2), SHOWN);
  assert.deepEqual(itemOf(s, base.id).intelNotesFor, { profiles: [da2.id], groups: [group.id] });
  // tek ogelik gorunum (yama yolu) da ayni kurali kullanir
  const it = itemOf(s, base.id);
  assert.equal(viewOfItem(db, it, hidden, s.unitTypes, s.intelSalt).description, '');
  assert.equal(viewOfItem(da, it, hidden, s.unitTypes, s.intelSalt).description, NOTE);
  // yardimci: aciklamayi goren kimlikler
  assert.deepEqual(vis.intelNotesOf(it), { profiles: [da2.id], groups: [group.id] });
});

test('madde 4: eski kayit okumasi (alan yok = hepsi, false = hicbiri, true = hepsi, yeni alan varsa o gecerli)', () => {
  const { s, run, group, fa, fb, base, profiles, notesOf, SHOWN, BLANK } = setup();
  const { da, da2, db } = profiles();
  const idx = () => s.items.findIndex((i) => i.id === base.id);
  const put = (extra) => {
    const { intelNotes, intelNotesFor, ...rest } = itemOf(s, base.id);
    s.items[idx()] = { ...rest, ...extra };
  };
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  const all = [da, da2, db];
  put({});
  for (const p of all) assert.deepEqual(notesOf(p), SHOWN, 'intelNotes yok: listedeki herkes gorur');
  assert.deepEqual(vis.intelNotesOf(itemOf(s, base.id)), { profiles: [da2.id, db.id], groups: [group.id] });
  put({ intelNotes: false });
  for (const p of all) assert.deepEqual(notesOf(p), BLANK, 'intelNotes false: hicbiri');
  assert.deepEqual(vis.intelNotesOf(itemOf(s, base.id)), { profiles: [], groups: [] });
  put({ intelNotes: true });
  for (const p of all) assert.deepEqual(notesOf(p), SHOWN, 'intelNotes true: hepsi');
  for (const flag of [{}, { intelNotes: true }, { intelNotes: false }]) {
    put({ ...flag, intelNotesFor: { profiles: [db.id], groups: [] } });
    assert.deepEqual(notesOf(db), SHOWN, `yeni alan gecerli ${JSON.stringify(flag)}`);
    for (const p of [da, da2]) assert.deepEqual(notesOf(p), BLANK, `yeni alan gecerli ${JSON.stringify(flag)}`);
  }
  // yeni alan intel listesinde olmayan kimligi tasirsa o kimlik sayilmaz
  put({ intelNotesFor: { profiles: ['p_yokyokyok'], groups: ['g_yokyokyok'] } });
  for (const p of all) assert.deepEqual(notesOf(p), BLANK, 'listede olmayan kimlik kimseye acmaz');
  // bozuk alan yok sayilir: eski bayrak okunur
  for (const bad of [null, 'x', 7, [], { profiles: 'x' }, { profiles: [], groups: [] }]) {
    put({ intelNotesFor: bad });
    for (const p of all) assert.deepEqual(notesOf(p), SHOWN, `bozuk alan ${JSON.stringify(bad)}`);
    put({ intelNotesFor: bad, intelNotes: false });
    for (const p of all) assert.deepEqual(notesOf(p), BLANK, `bozuk alan + false ${JSON.stringify(bad)}`);
  }
  for (const bad of [null, undefined, {}, { intel: 'x' }]) assert.deepEqual(vis.intelNotesOf(bad), { profiles: [], groups: [] });
});

test('madde 4: eski kayda yeni acilis oncekileri degistirmez (iki yonde de)', () => {
  // bayraksiz eski kayit (herkes goruyor) + yeni faction'a aciklamasiz acilis: eskiler gormeye devam eder
  {
    const { s, run, group, fa, fb, base, profiles, notesOf, SHOWN, BLANK } = setup();
    const { da, da2, db } = profiles();
    run('intel:reveal', { itemId: base.id, factionId: fa.id });
    const i = s.items.findIndex((x) => x.id === base.id);
    const { intelNotes, ...legacy } = s.items[i];
    assert.equal(intelNotes, false);
    s.items[i] = legacy;
    assert.equal(run('intel:reveal', { itemId: base.id, factionId: fa.id }).readOnly, true, 'parametresiz yeniden acilis eski kaydi degistirmez');
    run('intel:reveal', { itemId: base.id, factionId: fb.id });
    for (const p of [da, da2]) assert.deepEqual(notesOf(p), SHOWN);
    assert.deepEqual(notesOf(db), BLANK);
    assert.deepEqual(itemOf(s, base.id).intelNotesFor, { profiles: [da2.id], groups: [group.id] });
  }
  // aciklamasiz eski kayit (intelNotes false) + yeni faction'a aciklamali acilis: eskiler yine gormez
  {
    const { s, run, fa, fb, base, profiles, notesOf, SHOWN, BLANK } = setup();
    const { da, da2, db } = profiles();
    run('intel:reveal', { itemId: base.id, factionId: fa.id });
    assert.equal(itemOf(s, base.id).intelNotes, false);
    run('intel:reveal', { itemId: base.id, factionId: fb.id, notes: true });
    for (const p of [da, da2]) assert.deepEqual(notesOf(p), BLANK, 'eski kuralda A da gorurdu');
    assert.deepEqual(notesOf(db), SHOWN);
    assert.deepEqual(itemOf(s, base.id).intelNotesFor, { profiles: [db.id], groups: [] });
  }
});

test('madde 4: intel:conceal ilgili kimlikleri aciklama listesinden de cikarir', () => {
  const { s, run, group, fa, fb, base, profiles, notesOf, SHOWN, BLANK } = setup();
  const { da, da2, db } = profiles();
  run('intel:reveal', { itemId: base.id, factionId: fa.id, notes: true });
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  assert.deepEqual(itemOf(s, base.id).intelNotesFor, { profiles: [da2.id], groups: [group.id] });
  // B geri alinir: kalan herkes (A) goruyor, alanlar sadelesir
  run('intel:conceal', { itemId: base.id, factionId: fb.id });
  assert.equal(seenBy(s, db, base.id), null);
  for (const p of [da, da2]) assert.deepEqual(notesOf(p), SHOWN);
  assert.equal('intelNotesFor' in itemOf(s, base.id), false);
  assert.equal('intelNotes' in itemOf(s, base.id), false);
  // yeniden B (aciklamasiz), sonra A geri alinir: kalan B gormuyor, liste bosalir ve bayrak false kalir
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  run('intel:conceal', { itemId: base.id, factionId: fa.id });
  for (const p of [da, da2]) assert.equal(seenBy(s, p, base.id), null);
  assert.deepEqual(notesOf(db), BLANK, 'A nin aciklama izni B ye gecmez');
  assert.equal('intelNotesFor' in itemOf(s, base.id), false);
  assert.equal(itemOf(s, base.id).intelNotes, false);
  assert.deepEqual(itemOf(s, base.id).intel, { profiles: [db.id], groups: [] });
  // A yeniden aciklamasiz acilir: geri alinan izin geri gelmez
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  for (const p of [da, da2]) assert.deepEqual(notesOf(p), BLANK, 'geri alinan aciklama izni yeniden acilista kendiliginden donmez');
  // B aciklamali, sonra hepsi geri alinir: alanlarin hicbiri kalmaz
  run('intel:reveal', { itemId: base.id, factionId: fb.id, notes: true });
  assert.deepEqual(itemOf(s, base.id).intelNotesFor, { profiles: [db.id], groups: [] });
  run('intel:conceal', { itemId: base.id });
  const after = itemOf(s, base.id);
  for (const k of ['intel', 'intelNotes', 'intelNotesFor', 'intelInherit']) assert.equal(k in after, false, k);
  for (const p of [da, da2, db]) assert.equal(seenBy(s, p, base.id), null);
});

test('madde 4: sema (normalizeWarExtras) alanlari tek bicime indirir; delege alani yazamaz ve hic almaz', () => {
  const raw = { type: 'marker', layerId: 'l_aaaaaaaa', geometry: pt() };
  const A = 'p_aaaaaaaa';
  const B = 'p_bbbbbbbb';
  const G = 'g_cccccccc';
  const intelAll = { profiles: [A, B], groups: [G] };
  const norm = (extra) => normalizeItem({ ...raw, ...extra });
  // kismi liste: alan saklanir, eski bayrak guvenli tarafta
  const part = norm({ intel: intelAll, intelNotesFor: { profiles: [A], groups: [] } });
  assert.deepEqual(part.intelNotesFor, { profiles: [A], groups: [] });
  assert.equal(part.intelNotes, false);
  assert.deepEqual({ ...normalizeItem(part), updatedAt: 0 }, { ...part, updatedAt: 0 }, 'normalize kararli');
  // herkesi kapsayan liste: alan yazilmaz (bugunku "herkes gorur" bicimi)
  const full = norm({ intel: intelAll, intelNotesFor: { profiles: [B, A], groups: [G] }, intelNotes: false });
  assert.equal('intelNotesFor' in full, false);
  assert.equal('intelNotes' in full, false);
  // intel listesinde olmayan kimlik atilir; hic kimse kalmazsa "hicbiri"
  const stray = norm({ intel: intelAll, intelNotesFor: { profiles: [A, 'p_zzzzzzzz'], groups: ['g_zzzzzzzz'] } });
  assert.deepEqual(stray.intelNotesFor, { profiles: [A], groups: [] });
  const none = norm({ intel: intelAll, intelNotesFor: { profiles: ['p_zzzzzzzz'], groups: [] } });
  assert.equal('intelNotesFor' in none, false);
  assert.equal(none.intelNotes, false, 'yeni alan gecerli: listedeki kimse izinli degilse kimse gormez');
  // intel listesi yoksa ya da ikon degilse alan yazilmaz
  assert.equal('intelNotesFor' in norm({ intelNotesFor: { profiles: [A], groups: [] } }), false);
  assert.equal('intelNotesFor' in norm({ type: 'label', intel: intelAll, intelNotesFor: { profiles: [A], groups: [] } }), false);
  // bozuk alan yok sayilir: eski bayrak kurali
  for (const bad of [null, 'x', 7, [], { profiles: [], groups: [] }]) {
    assert.equal('intelNotesFor' in norm({ intel: intelAll, intelNotesFor: bad }), false);
    assert.equal('intelNotes' in norm({ intel: intelAll, intelNotesFor: bad }), false);
    assert.equal(norm({ intel: intelAll, intelNotesFor: bad, intelNotes: false }).intelNotes, false);
  }
  // eski kayitlar birebir bugunku gibi
  assert.equal(norm({ intel: intelAll, intelNotes: false }).intelNotes, false);
  assert.equal('intelNotes' in norm({ intel: intelAll, intelNotes: true }), false);
  assert.equal('intelNotes' in norm({ intel: intelAll }), false);
  // delege (duzenleyici olsa bile) alani yazamaz, gorunumunde alan yok
  const { s, run, fa, fb, base, profiles } = setup();
  const { da, da2, db, dc, obs } = profiles();
  run('intel:reveal', { itemId: base.id, factionId: fa.id, notes: true });
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  const before = JSON.stringify(itemOf(s, base.id).intelNotesFor);
  const ed = makeProfile({ username: 'cizer', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(ed);
  run('item:update', { id: base.id, patch: { editors: [ed.id] } });
  applyOp(s, ed, { kind: 'item:update', id: base.id, patch: { title: 'Yeni ad', intelNotesFor: { profiles: [db.id], groups: [] } } });
  assert.equal(JSON.stringify(itemOf(s, base.id).intelNotesFor), before, 'delege alani degistiremez');
  for (const p of [da, da2, db, dc, obs, ed]) {
    const text = JSON.stringify(viewOf(s, p));
    for (const leak of ['intelNotesFor', 'intelNotes', '"intel"']) assert.equal(text.includes(leak), false, `${p.username} ${leak}`);
  }
  assert.equal(JSON.stringify(viewOf(s, db)).includes('KM notu'), false, 'B nin kopyasinda aciklama hic yok');
  assert.equal(JSON.stringify(viewOf(s, obs)).includes('Sarı Üs'), false, 'gozlemci ikonu hic gormez');
  // Kriz Masasi alani elle de yazabilir (item:update), sema ayni kurala indirir
  run('item:update', { id: base.id, patch: { intelNotesFor: { profiles: [db.id, 'p_yokyokyok'], groups: [] } } });
  assert.deepEqual(itemOf(s, base.id).intelNotesFor, { profiles: [db.id], groups: [] });
  assert.equal(seenBy(s, db, base.id).description, NOTE);
  assert.equal(seenBy(s, da, base.id).description, '');
});

test('madde 4: ikonu zaten goren taraf etkilenmez; kopya ("Cogalt") aciklama listesini tasimaz', async () => {
  const { s, run, fa, fb, base, profiles, notesOf, SHOWN, BLANK } = setup();
  const { da, db } = profiles();
  // db ikonu ozel gorunurlukle zaten goruyor: acilis onu intel listesine eklemez, aciklamayi korur
  run('item:update', { id: base.id, patch: { visibility: { mode: 'custom', allowedProfiles: [db.id] } } });
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:reveal', { itemId: base.id, factionId: fb.id, notes: false });
  assert.deepEqual(notesOf(db), SHOWN, 'acilistan once goren kesin sayi ve aciklamayla gorur');
  assert.deepEqual(seenBy(s, db, base.id).forcesView.map((x) => x.count), [213, 300]);
  assert.deepEqual(notesOf(da), BLANK);
  // sunucunun savas alani listesi ile istemcinin kopya listesi (gece-istemci korumasi) yeni alani da tasir
  const { cleanItemCopy, WAR_HISTORY_FIELDS } = await import('../../public/js/itemcopy.js');
  assert.ok(WAR_HISTORY_FIELDS.includes('intelNotesFor'));
  assert.match(['server/ops.js', 'server/ops-helpers.js', 'server/ops-war.js', 'server/ops-war-depth.js'].map(src).join('\n'), /const WAR_ITEM_FIELDS = \[[^\]]*'intelNotesFor'[^\]]*\]/);
  assert.match(src('shared/visibility.js'), /const WAR_SECRET_FIELDS = \[[^\]]*'intelNotesFor'[^\]]*\]/);
  run('intel:reveal', { itemId: base.id, factionId: fa.id, notes: true });
  const copy = cleanItemCopy({ ...itemOf(s, base.id), intelNotesFor: { profiles: [db.id], groups: [] } }, { keepSharing: true });
  for (const k of ['intel', 'intelNotes', 'intelNotesFor']) assert.equal(k in copy, false, k);
});

// ================================================================ madde 6: acik ama artik gorulmuyor

const KM = 111.19; // ekvatorda bir boylam derecesi
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const icon = (id, factionId, km, spec, extra = {}) => ({
  id, type: 'marker', factionId, geometry: { type: 'Point', coordinates: [km / KM, 0] },
  forces: Object.entries(spec).map(([typeId, count]) => ({ typeId, count })), ...extra,
});
const TYPES = [card('rad', 'radar', { detection: 50 }, { rangeKm: 100 }), card('tank', 'tank'), card('inf', 'infantry'), card('jet', 'fighter', { stealth: 90 })];

test('madde 6 staleReveals: acik ama bu taramada o faction in gormedigi ikonlar, nedenle; gorulen ve acilmamis ikon listede yok', () => {
  const factions = [
    { id: 'f1', parties: { profiles: ['p_1'], groups: [] } },
    { id: 'f2', parties: { profiles: ['p_2'], groups: ['g_2'] } },
    { id: 'f3', parties: { profiles: ['p_3'], groups: [] } },
    { id: 'f4' }, // tarafi yok
  ];
  const relations = { 'f1|f2': 'hostile', 'f1|f3': 'neutral', 'f2|f3': 'hostile' };
  const items = [
    icon('r1', 'f1', 0, { rad: 1 }),
    icon('near', 'f2', 50, { tank: 10 }, { intel: { profiles: ['p_1'], groups: [] } }), // goruluyor
    icon('far', 'f2', 400, { tank: 10 }, { intel: { profiles: ['p_1'], groups: [] } }), // menzil disi
    icon('ghost', 'f2', 60, { jet: 4 }, { intel: { profiles: ['p_1'], groups: [] } }), // gizli
    icon('plain', 'f2', 500, { tank: 10 }), // acilmamis
    icon('neut', 'f3', 30, { tank: 5 }, { intel: { profiles: ['p_1'], groups: [] } }), // iliskisi taranmiyor
    icon('empty', 'f2', 20, {}, { intel: { profiles: ['p_1'], groups: [] } }), // tarama disi (birlik satiri yok)
    icon('own', 'f1', 10, { tank: 5 }, { intel: { profiles: ['p_1'], groups: [] } }), // kendi faction'i: sayilmaz
    icon('grp', 'f1', 900, { tank: 5 }, { intel: { profiles: [], groups: ['g_2'] } }), // f2 nin grubuna acik; f2 nin sensoru yok
    { id: 'line', type: 'line', intel: { profiles: ['p_1'], groups: [] } },
  ];
  const input = { items, unitTypes: TYPES, factions, relations };
  const rep = intel.scanReport({ ...input, options: {} });
  const stale = intel.staleReveals({ items, factions, ...rep });
  const row = (itemId, factionId) => stale.find((x) => x.itemId === itemId && x.factionId === factionId);
  assert.equal(row('near', 'f1'), undefined, 'gorulen ikon listede yok');
  assert.equal(row('plain', 'f1'), undefined, 'acilmamis ikon listede yok');
  assert.equal(row('own', 'f1'), undefined, 'ikonun kendi faction i sayilmaz');
  assert.equal(stale.some((x) => x.itemId === 'line'), false, 'yalniz ikonlar');
  assert.equal(row('far', 'f1').reason, 'out_of_range');
  assert.deepEqual([row('far', 'f1').miss.km > 390, row('far', 'f1').miss.rangeKm], [true, 100], 'neden satiri rapordaki gorulmeyen kaydini tasir');
  assert.equal(row('ghost', 'f1').reason, 'stealth');
  assert.equal(row('neut', 'f1').reason, 'not_scanned');
  assert.equal(row('neut', 'f1').relation, 'neutral');
  assert.equal(row('empty', 'f1').reason, 'no_forces');
  assert.equal(row('grp', 'f2').reason, 'no_look', 'grup uzerinden acilis da sayilir; faction in bakan sensoru yok');
  assert.equal(stale.length, 5, JSON.stringify(stale));
  // her neden kodu tablolardan birinde, iki dilde
  for (const x of stale) {
    const label = intel.MISS_REASONS[x.reason] || intel.SKIP_REASONS[x.reason] || intel.STALE_REASONS[x.reason];
    assert.ok(label && label.label && label.labelEn && label.label !== label.labelEn, x.reason);
  }
  // iliski taranirsa (tarafsiz dahil) ve ikon menzildeyse listeden cikar
  const wide = intel.scanReport({ ...input, options: { relations: ['hostile', 'neutral'] } });
  assert.equal(intel.staleReveals({ items, factions, ...wide }).some((x) => x.itemId === 'neut'), false);
  // acilis geri alininca (intel listesi bosalinca) satir kalmaz; girdi degismez
  const frozen = JSON.stringify([items, factions, rep]);
  const less = items.map((it) => (it.id === 'far' ? { ...it, intel: undefined } : it));
  assert.equal(intel.staleReveals({ items: less, factions, ...rep }).some((x) => x.itemId === 'far'), false);
  assert.equal(JSON.stringify([items, factions, rep]), frozen);
  // bozuk ve bos girdi
  assert.deepEqual(intel.staleReveals(), []);
  assert.deepEqual(intel.staleReveals({ items: [null, 7, { id: 'x', type: 'marker', intel: 'x' }], factions: [null, { id: 'f1', parties: 'x' }] }), []);
});

test('madde 6: sunucu taramasi + geri alma kisayolu (intel:conceal factionId ile) listeyi bosaltir, oteki acilis kalir', async () => {
  const { s, run, fa, fb, fc, tank, radar, item, base, profiles } = setup();
  const { da, db } = profiles();
  const mod = await import('../../shared/intel.js');
  const ctx = { scanReport: mod.scanReport, detections: mod.detections };
  // Mavi radari Sari ussu gorur (yakin); Kizil birligi cok uzakta
  item({ title: 'Mavi Radar', factionId: fa.id, forces: [{ typeId: radar.id, count: 1 }], geometry: pt(35.6, 33.9) });
  item({ title: 'Kızıl Kol', factionId: fb.id, forces: [{ typeId: tank.id, count: 30 }], geometry: pt(39.5, 33.9) });
  run('intel:reveal', { itemId: base.id, factionId: fa.id });
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  const rep = run('intel:scan', { options: { contact: true, visual: true, strict: true, jamming: true } }, ctx).data;
  assert.ok(rep.detections.some((x) => x.factionId === fa.id && x.itemId === base.id), 'Mavi goruyor');
  const stale = intel.staleReveals({ items: s.items, factions: s.factions, ...rep });
  assert.deepEqual(stale.map((x) => [x.itemId, x.factionId, x.reason]), [[base.id, fb.id, 'out_of_range']]);
  // satirdaki kisayol: yalniz o faction in acilisi geri alinir
  const res = run('intel:conceal', { itemId: stale[0].itemId, factionId: stale[0].factionId });
  assert.equal(res.data.changed, true);
  assert.equal(seenBy(s, db, base.id), null, 'Kizil artik gormez');
  assert.ok(seenBy(s, da, base.id), 'Mavi nin acilisi yerinde');
  assert.deepEqual(intel.staleReveals({ items: s.items, factions: s.factions, ...rep }), [], 'ayni rapor, guncel ikonlar: satir kalmaz');
  // tarama salt okunur kaldi: yanit yeni alan tasimaz (liste istemcide rapordan turetilir)
  assert.equal('stale' in rep, false);
});

// ================================================================ madde 5: sensor menzil halkalari

test('madde 5 rangeRings: sensor satirlari halkaya cevrilir (ayni ikon ve menzil tek halka), bozuk satir atilir, tavan', () => {
  const items = [
    icon('a', 'f1', 0, { rad: 1 }), icon('b', 'f2', 100, { tank: 1 }),
    { id: 'nopoint', type: 'marker', factionId: 'f1', geometry: null },
  ];
  const sensors = [
    { factionId: 'f1', itemId: 'a', typeId: 'rad', kind: 'network', rangeKm: 100, detection: 50 },
    { factionId: 'f1', itemId: 'a', typeId: 'sam', kind: 'network', rangeKm: 100, detection: 40, jam: 30 },
    { factionId: 'f1', itemId: 'a', typeId: null, kind: 'contact', rangeKm: 15 },
    { factionId: 'f2', itemId: 'b', typeId: null, kind: 'contact', rangeKm: 15 },
    { factionId: 'f2', itemId: 'b', typeId: 'rad', kind: 'network', rangeKm: 60, off: 'sensor_down' },
    { factionId: 'f1', itemId: 'nopoint', typeId: 'rad', kind: 'network', rangeKm: 100 },
    { factionId: 'f1', itemId: 'yok', typeId: 'rad', kind: 'network', rangeKm: 100 },
    { factionId: 'f1', itemId: 'a', typeId: 'rad', kind: 'network', rangeKm: 0 },
    { factionId: 'f1', itemId: 'a', typeId: 'rad', kind: 'network', rangeKm: NaN },
    null, 'x',
  ];
  const frozen = JSON.stringify([items, sensors]);
  const { rings, total } = intel.rangeRings({ sensors, items });
  assert.equal(total, 4);
  assert.deepEqual(rings.map((r) => [r.itemId, r.rangeKm]), [['a', 100], ['b', 60], ['a', 15], ['b', 15]], 'buyuk halka once (kucuk uste cizilir)');
  const big = rings[0];
  assert.deepEqual([big.factionId, big.lat, big.off], ['f1', 0, false]);
  assert.ok(Math.abs(big.lng - 0) < 1e-9);
  assert.deepEqual(big.rows, [{ typeId: 'rad', kind: 'network' }, { typeId: 'sam', kind: 'network', jam: 30 }], 'ayni menzildeki satirlar tek halkada');
  assert.equal(rings[1].off, true, 'butun satirlari calismayan halka isaretlenir');
  assert.deepEqual(rings[1].rows, [{ typeId: 'rad', kind: 'network', off: 'sensor_down' }]);
  assert.ok(Math.abs(rings[1].lng - 100 / KM) < 1e-9);
  assert.equal(JSON.stringify([items, sensors]), frozen, 'girdi degismez');
  // tavan: fazlasi cizilmez, toplam bildirilir
  const many = Array.from({ length: intel.RANGE_RINGS_MAX + 25 }, (_, i) => ({ factionId: 'f1', itemId: 'a', typeId: 'rad', kind: 'network', rangeKm: i + 1 }));
  const capped = intel.rangeRings({ sensors: many, items });
  assert.equal(capped.rings.length, intel.RANGE_RINGS_MAX);
  assert.equal(capped.total, intel.RANGE_RINGS_MAX + 25);
  assert.deepEqual(intel.rangeRings(), { rings: [], total: 0 });
  // tarama raporuyla uctan uca: halka yaricapi sensorun menzili, merkez ikonun yeri
  const rep = intel.scanReport({ items, unitTypes: TYPES, factions: [{ id: 'f1' }, { id: 'f2' }], relations: { 'f1|f2': 'hostile' }, options: { contact: true } });
  const live = intel.rangeRings({ sensors: rep.sensors, items }).rings;
  assert.deepEqual(live.map((r) => [r.itemId, r.rangeKm]), [['a', 100], ['a', 15], ['b', 15]]);
});

test('madde 5 ringNear: imlece en yakin halka (cizgiye tolerans icinde), merkezdeyken ya da uzaktayken yok', () => {
  const rings = intel.rangeRings({
    items: [icon('a', 'f1', 0, { rad: 1 })],
    sensors: [
      { factionId: 'f1', itemId: 'a', typeId: 'rad', kind: 'network', rangeKm: 100 },
      { factionId: 'f1', itemId: 'a', typeId: null, kind: 'contact', rangeKm: 15 },
    ],
  }).rings;
  const at = (km) => ({ lat: 0, lng: km / KM });
  assert.equal(haversineKm(at(100), { lat: 0, lng: 0 }) > 99.9, true);
  assert.equal(intel.ringNear(rings, at(100.5), 2).rangeKm, 100);
  assert.equal(intel.ringNear(rings, at(98.5), 2).rangeKm, 100);
  assert.equal(intel.ringNear(rings, at(14), 2).rangeKm, 15);
  assert.equal(intel.ringNear(rings, at(0), 2), null, 'merkezde halka yok');
  assert.equal(intel.ringNear(rings, at(50), 2), null);
  assert.equal(intel.ringNear(rings, at(103), 2), null);
  assert.equal(intel.ringNear(rings, at(50), 60).rangeKm, 15, 'iki halka da toleransta: cizgisi daha yakin olan');
  assert.equal(intel.ringNear([], at(1), 5), null);
  assert.equal(intel.ringNear(rings, null, 5), null);
  assert.equal(intel.ringNear(rings, at(100), NaN), null);
});

// ================================================================ onceki turdan kalan: M-8 C kenari

test('M-8 C: herkese acik ikon acilip sonra elle ozel yapilirsa geri alma o tarafi da cikarir (guvenli taraf), onay bunu adiyla soyler', () => {
  const { s, run, open, fa, fb, base, profiles } = setup();
  const { da, da2, db, dc } = profiles();
  // ikon herkese acik katmanda, birlik listesi gizli: acilis yalniz tahmini sayi listesi yazar, gorunurluk degismez
  run('item:update', { id: base.id, patch: { layerId: open.id, visibility: { mode: 'public' }, forcesHidden: true } });
  run('intel:reveal', { itemId: base.id, factionId: fb.id });
  assert.equal(itemOf(s, base.id).visibility.mode, 'public');
  assert.deepEqual(itemOf(s, base.id).intel, { profiles: [db.id], groups: [] });
  // herkese acikken geri almanin etkisi: kimse ikonu kaybetmez
  assert.deepEqual(intel.concealEffect(itemOf(s, base.id)), { lose: { profiles: [], groups: [] }, stays: true });
  // Kriz Masasi ikonu elle ozel yapar: [db (B nin tarafi), dc]
  run('item:update', { id: base.id, patch: { visibility: { mode: 'custom', allowedProfiles: [db.id, dc.id] } } });
  const vB = seenBy(s, db, base.id);
  assert.ok(vB, 'B ikonu goruyor');
  assert.equal(vB.forcesView.every((x) => x.approx === true), true, 'intel listesindeki taraf tahmini sayi gorur (kesin sayi degil)');
  assert.equal(vB.description, '', 'aciklamasiz acilis: elle ozel yapilinca da aciklama gitmez');
  // onay penceresinin kullandigi saf yardimci: kim ikonu kaybedecek
  assert.deepEqual(intel.concealEffect(itemOf(s, base.id)), { lose: { profiles: [db.id], groups: [] }, stays: false });
  assert.deepEqual(intel.concealEffect(itemOf(s, base.id), s.factions.find((f) => f.id === fa.id).parties), { lose: { profiles: [], groups: [] }, stays: false },
    'baska faction in acilisi yok: kimse kaybetmez');
  // geri al: B hem listeden hem ozel gorunurlukten cikar; elle eklenen oteki taraf kalir
  run('intel:conceal', { itemId: base.id, factionId: fb.id });
  const after = itemOf(s, base.id);
  assert.equal('intel' in after, false);
  assert.deepEqual([after.visibility.mode, after.visibility.allowedProfiles, after.visibility.allowedGroups], ['custom', [dc.id], []]);
  assert.equal(seenBy(s, db, base.id), null, 'geri almadan sonra B ikonu hic gormez');
  assert.ok(seenBy(s, dc, base.id), 'oteki taraf etkilenmez');
  for (const p of [da, da2]) assert.equal(seenBy(s, p, base.id), null);
  // hicbir adimda B kesin sayiyi ya da aciklamayi almadi (ikon geri almayla daha gorunur olmaz)
  assert.equal(JSON.stringify(viewOf(s, db)).includes('KM notu'), false);
  // yardimci: ozel gorunurlukte olmayan ya da faction a ait olmayan kimlik "kaybedecek" sayilmaz; bozuk girdi
  const it = { visibility: { mode: 'custom', allowedProfiles: ['p_1'], allowedGroups: ['g_1'] }, intel: { profiles: ['p_1', 'p_2'], groups: ['g_1'] } };
  assert.deepEqual(intel.concealEffect(it), { lose: { profiles: ['p_1'], groups: ['g_1'] }, stays: false });
  assert.deepEqual(intel.concealEffect(it, { profiles: ['p_2'], groups: ['g_1'] }), { lose: { profiles: [], groups: ['g_1'] }, stays: false });
  assert.deepEqual(intel.concealEffect({ ...it, visibility: { mode: 'inherit' } }), { lose: { profiles: [], groups: [] }, stays: true });
  for (const bad of [null, {}, { intel: 'x' }]) assert.deepEqual(intel.concealEffect(bad), { lose: { profiles: [], groups: [] }, stays: true });
});

// ================================================================ arayuz (kaynak ve metin)

test('arayuz kaynagi: onay penceresi sade (ikon basina uyarilari yok), halka dugmesi, bayat acilis listesi, Ozellikler ozeti', () => {
  const panel = src('public/js/panels/war.js');
  const sec = panel.slice(panel.indexOf('// ---------------------------------------------------------------- istihbarat'), panel.indexOf('// ---------------------------------------------------------------- denge ayarlari'));
  assert.ok(sec.length > 1000);
  // GV-3 uyarilari artik gereksiz: ayar taraf basina
  for (const gone of ['revealNotesEffect', 'warnWiden', 'ikon başına tektir', 'one per icon', 'onlar da açıklamayı ve görseli görür', 'onlar da artık açıklamayı ve görseli görmez']) {
    assert.equal(panel.includes(gone), false, gone);
  }
  assert.equal('revealNotesEffect' in intel, false);
  // kutu kapali gelir; isaretlenmezse istemci notes gondermez (onceki taraflara dokunulmaz), isaretlenirse true gider
  assert.match(sec, /const box = el\('input', \{ type: 'checkbox', dataset: \{ field: 'intel\.notes' \} \}\);/);
  assert.match(sec, /const notes = choice\.notes === true \? true : undefined;/);
  assert.match(sec, /op\('intel:reveal', \{ itemId: item\.id, factionId: f\.id, notes \}\)/);
  for (const [tr, en] of [
    ['Açıklamayı ve görseli de göster', 'Also show the description and image'],
    ['Menzilleri haritada göster', 'Show ranges on the map'],
    ['Açık ama artık görülmüyor', 'Revealed but no longer seen'],
    ['Açılışı geri al', 'Undo the reveal'],
  ]) assert.ok(sec.includes(`t('${tr}', '${en}'`), tr);
  // halkalar yalniz bu istemcide: rapordaki sensorlerden, op gondermeden; taraf gozuyle bakarken ve sunumda gizli
  const ring = sec.slice(sec.indexOf('// ---- menzil halkalari'), sec.indexOf('// ---- menzil halkalari sonu'));
  assert.ok(ring.length > 400, 'halka bolumu isaretli');
  assert.equal(/\bop\(/.test(ring), false, 'halka bolumu sunucuya islem gondermez');
  assert.equal(/localStorage|sessionStorage/.test(ring), false, 'halka durumu saklanmaz');
  assert.match(ring, /rangeRings\(\{ sensors: scan\.report\.sensors, items: store\.raw\.items \}\)/);
  assert.match(ring, /fullAdmin\(\)/);
  assert.match(ring, /scanIsStale\(\)/);
  assert.match(ring, /sections\.intel/);
  assert.match(ring, /interactive: false/);
  // bayat acilis listesi rapordan ve guncel ikonlardan turetilir; satir intel:conceal i o faction icin cagirir
  assert.match(sec, /staleReveals\(\{ items: store\.raw\.items, factions: store\.raw\.factions, detections: scan\.list, \.\.\.rep \}\)/);
  assert.match(sec, /op\('intel:conceal', \{ itemId: item\.id, factionId: f\.id \}\)/);
  assert.equal(EM_DASH.test(sec), false);
  // Ozellikler: taraf basina ozet ve adli onay
  const forces = src('public/js/panels/forces.js');
  assert.match(forces, /intelNotesOf\(item\)/);
  assert.match(forces, /concealConfirmText\(/);
  assert.ok(forces.includes("t('İstihbarat açılışını geri al', 'Undo the intelligence reveal')"));
  assert.match(forces, /op\('intel:conceal', \{ itemId: item\.id \}\)/);
  assert.equal(forces.includes('item.intelNotes === false'), false, 'ikon basina tek bayrak okunmaz');
  // yeni dosya ve bolgelerde uzun tire yok
  for (const f of ['shared/intel.js', 'test/v12-istihbarat2.test.js', 'public/js/panels/forces.js']) assert.equal(EM_DASH.test(src(f)), false, f);
});

// Istemci modulu tarayici icin yazilmis: '/shared/...' yolunu proje klasorune ceviren kanca ve localStorage taslagiyla
// Node'da yuklenir (test/v11-istihbarat.test.js kalibi). Cizim yerine cizimin kullandigi saf metin yardimcilari sinanir.
test('arayuz metinleri: bayat acilis nedeni, geri alma onayi, aciklama ozeti ve halka etiketi iki dilde', async () => {
  const { registerHooks } = await import('node:module');
  const ROOT = new URL('../../', import.meta.url);
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
      return next(specifier, context);
    },
  });
  const memory = new Map([['nomos.lang', 'tr']]);
  globalThis.localStorage = {
    getItem: (k) => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => { memory.set(k, String(v)); },
    removeItem: (k) => { memory.delete(k); },
  };
  const realFetch = globalThis.fetch;
  globalThis.window = globalThis;
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const i18n = await import('../../shared/i18n.js');
  const war = await import('../../public/js/panels/war.js').finally(() => {
    globalThis.fetch = realFetch;
    delete globalThis.window;
  });
  const both = (fn) => {
    const prev = i18n.getLang();
    const out = [];
    for (const lang of ['tr', 'en']) { i18n.setLang(lang, { reload: false }); out.push(fn()); }
    i18n.setLang(prev, { reload: false });
    return out;
  };
  const clean = (tr, en, what) => {
    assert.ok(tr && en && tr !== en, what);
    assert.equal(/undefined|NaN|\{/.test(tr + en) || EM_DASH.test(tr + en), false, tr + en);
  };
  // bayat acilis satirinin nedeni
  const rows = [
    { reason: 'out_of_range', miss: { reason: 'out_of_range', how: 'network', km: 400, rangeKm: 100 } },
    { reason: 'stealth', miss: { reason: 'stealth', how: 'network', stealth: 90, detection: 50 } },
    { reason: 'not_scanned', relation: 'neutral' }, { reason: 'not_scanned' }, { reason: 'no_look' }, { reason: 'no_forces' }, { reason: 'destroyed' },
    { reason: 'uydurma' },
  ];
  const seen = new Set();
  for (const r of rows) {
    const [tr, en] = both(() => war.staleReasonText(r));
    clean(tr, en, JSON.stringify(r));
    seen.add(tr);
  }
  assert.ok(seen.size >= 6);
  assert.deepEqual(both(() => war.staleReasonText(rows[0])), ['menzil dışında: 400 km uzakta, menzil 100 km', 'out of range: 400 km away, range 100 km']);
  assert.match(both(() => war.staleReasonText(rows[2]))[0], /Tarafsız/);
  assert.equal(typeof war.staleReasonText(null), 'string');
  // geri alma onayi: kim kaybedecek adiyla; herkese acik ikonda kimse kaybetmez
  const named = both(() => war.concealConfirmText({ name: 'Sarı Üs', faction: 'Kızıl Ordu', lose: ['Kızıl Delege', 'Mavi Kabine (grup)'], stays: false }));
  clean(...named, 'adli onay');
  assert.match(named[0], /Sarı Üs/);
  assert.match(named[0], /Kızıl Ordu/);
  assert.match(named[0], /Kızıl Delege, Mavi Kabine \(grup\)/);
  const whole = both(() => war.concealConfirmText({ name: 'Sarı Üs', lose: ['Kızıl Delege'], stays: false }));
  clean(...whole, 'tum acilis');
  assert.equal(whole[0].includes('Kızıl Ordu'), false);
  const pub = both(() => war.concealConfirmText({ name: 'Sarı Üs', faction: 'Kızıl Ordu', lose: [], stays: true }));
  clean(...pub, 'herkese acik');
  assert.notEqual(pub[0], named[0]);
  const nobody = both(() => war.concealConfirmText({ name: 'Sarı Üs', lose: [], stays: false }));
  clean(...nobody, 'kimse kaybetmez');
  // aciklama ozeti (Ozellikler): hepsi, hicbiri, bazilari adlariyla
  const all = both(() => war.notesSummaryText({ state: 'all' }));
  const none = both(() => war.notesSummaryText({ state: 'none' }));
  const some = both(() => war.notesSummaryText({ state: 'some', names: ['Mavi Kabine', 'Mavi Delege 2'] }));
  clean(...all, 'hepsi');
  clean(...none, 'hicbiri');
  clean(...some, 'bazilari');
  assert.equal(new Set([all[0], none[0], some[0]]).size, 3);
  assert.match(some[0], /Mavi Kabine, Mavi Delege 2/);
  // halka etiketi: ikon, faction ve sensor satirlari (calismayan ve karistirilan belirtilir)
  const tip = both(() => war.ringTipLines({
    title: 'Mavi Radar', faction: 'Mavi Ordu', rangeKm: 100,
    rows: [{ name: 'Arama Radarı', kind: 'network' }, { name: '', kind: 'contact' }, { name: 'SAM', kind: 'network', off: 'sensor_down' }, { name: 'Gemi', kind: 'network', jam: 30 }],
  }).join(' | '));
  clean(...tip, 'halka etiketi');
  assert.match(tip[0], /^Mavi Radar · Mavi Ordu \| /);
  assert.match(tip[0], /Arama Radarı, menzil 100 km/);
  assert.match(tip[0], /temas keşfi, menzil 100 km/);
  assert.match(tip[0], /sensör yarımdan az kaldı/);
  assert.match(tip[0], /karıştırma altında/);
  // halka sayisi satiri
  clean(...both(() => war.ringCountText({ shown: 3, total: 3 })), 'sayi');
  clean(...both(() => war.ringCountText({ shown: 400, total: 425 })), 'tavan');
  assert.notEqual(war.ringCountText({ shown: 400, total: 425 }), war.ringCountText({ shown: 400, total: 400 }));
});

// ================================================================ canli (gercek sunucu, soket)

test('canli: A ya aciklamali, B ye aciklamasiz acilis; B ye aciklamali acilis A ya yama gondermez; delegeye yeni alan sizmaz', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { io: ioc } = await import('socket.io-client');
  const { startServer } = await import('../../server/index.js');
  const { bariyer } = await import('../yardimcilar/bekle.js');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v12-ist-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0 });
  const url = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (p, body) => {
    const res = await fetch(url + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    assert.ok(res.ok, `${p}: ${data.error}`);
    return data;
  };
  const connect = (token) => new Promise((resolve, reject) => {
    const sock = ioc(url, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    c.ok = async (kind, payload) => {
      const r = await c.op(kind, payload);
      assert.equal(r.ok, true, `${kind}: ${r.error}`);
      return r.data;
    };
    c.upserts = (from, id) => c.msgs.slice(from).filter((m) => m.event === 'patch').flatMap((m) => (m.data.items && m.data.items.upsert) || []).filter((x) => x.id === id);
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
    socks.push(sock);
  });
  try {
    const created = await post('/api/sessions', { name: 'Canlı v12 istihbarat', adminUsername: 'masa', adminPassword: 'v12-sifre-123' });
    const admin = await connect(created.token);
    const layer = (await admin.ok('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    const pa = (await admin.ok('profile:create', { username: 'mavi', password: 'v12-sifre-456', role: 'delegate' })).profile;
    const pb = (await admin.ok('profile:create', { username: 'kizil', password: 'v12-sifre-789', role: 'delegate' })).profile;
    await admin.ok('profile:create', { username: 'izle', password: 'v12-sifre-000', role: 'observer' });
    const A = await connect((await post('/api/login', { code: created.code, username: 'mavi', password: 'v12-sifre-456' })).token);
    const B = await connect((await post('/api/login', { code: created.code, username: 'kizil', password: 'v12-sifre-789' })).token);
    const O = await connect((await post('/api/login', { code: created.code, username: 'izle', password: 'v12-sifre-000' })).token);
    const fa = (await admin.ok('faction:create', { faction: { name: 'Mavi Ordu' } })).faction;
    const fb = (await admin.ok('faction:create', { faction: { name: 'Kızıl Ordu' } })).faction;
    const fc = (await admin.ok('faction:create', { faction: { name: 'Sarı Ordu' } })).faction;
    await admin.ok('faction:update', { id: fa.id, patch: { parties: { profiles: [pa.id] } } });
    await admin.ok('faction:update', { id: fb.id, patch: { parties: { profiles: [pb.id] } } });
    const tank = (await admin.ok('unitType:create', { unitType: { name: 'Tank Modeli', category: 'tank' } })).unitType;
    const target = (await admin.ok('item:create', { item: {
      type: 'marker', layerId: layer.id, title: 'Sarı Üs', factionId: fc.id, geometry: pt(35.5, 33.9), forces: [{ typeId: tank.id, count: 120 }],
      description: 'KM notu: yarin cekilecek', imageUrl: 'https://example.org/gizli.png',
    } })).item;
    // A ya aciklamali
    let ma = A.msgs.length;
    let mb = B.msgs.length;
    await admin.ok('intel:reveal', { itemId: target.id, factionId: fa.id, notes: true });
    await bariyer(A);
    assert.equal(A.upserts(ma, target.id).at(-1).description, 'KM notu: yarin cekilecek');
    // B ye aciklamasiz (istemci kutu bosken notes gondermez)
    ma = A.msgs.length;
    await admin.ok('intel:reveal', { itemId: target.id, factionId: fb.id });
    await bariyer(B);
    await bariyer(A);
    const gotB = B.upserts(mb, target.id).at(-1);
    assert.deepEqual([gotB.title, gotB.description, gotB.imageUrl], ['Sarı Üs', '', '']);
    // yeni tarafa acilis ikonun zaman damgasini oynatir (eski davranis): A yama alabilir ama aciklamasi yerindedir
    for (const x of A.upserts(ma, target.id)) assert.equal(x.description, 'KM notu: yarin cekilecek', 'B nin acilisi A nin aciklamasini silmez');
    // B ye aciklamali: A yine yama almaz
    ma = A.msgs.length;
    mb = B.msgs.length;
    await admin.ok('intel:reveal', { itemId: target.id, factionId: fb.id, notes: true });
    await bariyer(B);
    await bariyer(A);
    assert.equal(B.upserts(mb, target.id).at(-1).description, 'KM notu: yarin cekilecek');
    assert.deepEqual(A.upserts(ma, target.id), [], 'A etkilenmez');
    // A ya aciklamasiz: A nin kopyasindan aciklama cikar, B etkilenmez
    ma = A.msgs.length;
    mb = B.msgs.length;
    await admin.ok('intel:reveal', { itemId: target.id, factionId: fa.id, notes: false });
    await bariyer(A);
    await bariyer(B);
    assert.deepEqual([A.upserts(ma, target.id).at(-1).description, A.upserts(ma, target.id).at(-1).imageUrl], ['', '']);
    assert.deepEqual(B.upserts(mb, target.id), []);
    // Kriz Masasi tam kaydi gorur; delegelere ve gozlemciye alan adlari hic gitmez, gozlemci ikonu hic almaz
    const full = (await admin.ok('intel:reveal', { itemId: target.id, factionId: fa.id })).item;
    assert.deepEqual(full.intelNotesFor, { profiles: [pb.id], groups: [] });
    await bariyer(O);
    for (const c of [A, B, O]) {
      const raw = JSON.stringify(c.msgs);
      for (const leak of ['intelNotesFor', '"intelNotes"', '"intel"', '"factionId"']) assert.equal(raw.includes(leak), false, leak);
    }
    assert.equal(JSON.stringify(O.msgs).includes('Sarı Üs'), false);
    // delege ve gozlemci acilis ve geri alma cagiramaz
    for (const c of [A, O]) {
      for (const [kind, payload] of [['intel:reveal', { itemId: target.id, factionId: fa.id, notes: true }], ['intel:conceal', { itemId: target.id }]]) {
        const r = await c.op(kind, payload);
        assert.equal(r.ok, false, kind);
        assert.ok(r.error && r.errorEn, kind);
      }
    }
  } finally {
    for (const sock of socks) sock.disconnect();
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
