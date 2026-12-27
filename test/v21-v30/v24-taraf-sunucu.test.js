// v24 taraf islemleri (server/ops-party.js, server/undo.js, server/realtime.js). Kurgusal Model BM kriz haritasi; zararsiz
// egitim yazilimi. docs/tasarim-v24/taraf-tasarim.md 5, 6, 8, 9, 11, 12, 13, 15 ve elestiri-kurallar.md E1-E19.
// Canli sunucular gecici klasorde, 127.0.0.1 port 0'da (ya da NOMOS_TEST_PORT), yedek kapali acilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { io as ioc } from 'socket.io-client';
import { applyOp, newSessionData, makeProfile, upgradeSession, OP_KINDS } from '../../server/ops.js';
import { captureState, buildFullState } from '../../server/realtime.js';
import { createHistory, captureHistory, HISTORY_KINDS } from '../../server/undo.js';
import { templateFromSession, sessionFromTemplate } from '../../server/template.js';
import { startServer } from '../../server/index.js';
import { filterStateFor } from '../../shared/visibility.js';
import { joinCounts, groupOpens, recolorCounts, partyCards } from '../../shared/party.js';
import { kosulBekle, bariyer } from '../yardimcilar/bekle.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'tarafSekmesi_0000001';
const TAB2 = 'tarafSekmesi_0000002';
const PW = 'Cok-Gizli-Sifre-9173';
const PARTY_KINDS = ['party:create', 'party:update', 'party:link', 'party:joinVisibility', 'party:legend', 'faction:relations'];
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const ser = (s) => JSON.stringify(s);

// realtime.js'in op akisinin aynisi: op oncesi goruntu, applyOp, siraya yazim
function scene(limits) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const admin2 = makeProfile({ username: 'masa2', displayName: 'İkinci Masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Taraf', admin });
  s.profiles.push(admin2);
  const history = createHistory(limits);
  let clock = 1_000_000;
  const act = (kind, payload = {}, { by = admin, tab = TAB, ctx = {} } = {}) => {
    const before = by.role === 'admin' ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, { passHash: FAKE_HASH, ...ctx });
    const recorded = before ? history.record(s, { profile: by, tab, op: { kind, ...payload }, res, before, now: (clock += 5000) }) : null;
    return { res, recorded, data: res.data };
  };
  const hist = (dir, { by = admin, tab = TAB } = {}) => act(`history:${dir}`, {}, { by, tab, ctx: { history: history.forTab(s, by, tab) } }).data.history;
  const create = (name, o = {}, opts) => act('party:create', {
    name, color: '#2563eb', account: { username: `u${Math.random().toString(36).slice(2, 10)}`, password: PW }, faction: {}, ...o,
  }, opts).data;
  const open = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const closed = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const mk = (extra = {}) => act('item:create', { item: { type: 'marker', layerId: closed.id, geometry: pt(), icon: { color: '#2563eb' }, ...extra } }).data.item;
  return {
    s, admin, admin2, history, act, hist, create, open, closed, mk,
    item: (id) => s.items.find((x) => x.id === id) || null,
    fac: (id) => s.factions.find((x) => x.id === id) || null,
    prof: (id) => s.profiles.find((x) => x.id === id) || null,
    tagOf: (f) => s.palette.find((c) => c.id === (s.factions.find((x) => x.id === f.id) || {}).tagId) || null,
    see: (id) => filterStateFor(buildFullState(s), s.profiles.find((x) => x.id === id)),
    info: (tab = TAB) => history.info(s, admin, tab),
  };
}

// Ret: iki dilli hata, oturum bayt bayt ayni
function rejects(x, kind, payload, tr, en, opts = {}) {
  const before = ser(x.s);
  let err = null;
  try { applyOp(x.s, opts.by || x.admin, { kind, ...payload }, { passHash: FAKE_HASH }); } catch (e) { err = e; }
  assert.ok(err, `${kind} reddedilmeliydi: ${JSON.stringify(payload).slice(0, 160)}`);
  assert.match(err.message, tr);
  assert.match(err.messageEn, en);
  assert.notEqual(err.message, err.messageEn);
  assert.doesNotMatch(err.message, /faction/i, 'yeni metinlerde faction sozcugu yok');
  assert.doesNotMatch(err.messageEn, /faction/i);
  assert.equal(ser(x.s), before, `${kind}: reddedilen istek oturumu degistirdi`);
}

// ---------------------------------------------------------------- 1. yetki, siniflar, gunluk etiketleri

test('yeni islemler yalniz Kriz Masasinin; delege ve gozlemcide durum ayni; siniflar', () => {
  const x = scene();
  const a = x.create('Kuzey');
  const ob = x.create('Gözlemci', { account: { username: 'gozlem', password: PW, role: 'observer' }, faction: null });
  for (const kind of PARTY_KINDS) {
    assert.ok(OP_KINDS.includes(kind), kind);
    for (const id of [a.profile.id, ob.profile.id]) {
      rejects(x, kind, { name: 'X', factionId: a.faction.id, patch: { color: '#111111' }, on: true, from: a.profile.id, to: ob.profile.id,
        links: [{ factionId: a.faction.id, profileIds: [ob.profile.id] }], set: [] }, /Kriz Masası/, /Crisis Staff/, { by: x.prof(id) });
    }
  }
  assert.equal(HISTORY_KINDS['party:create'], 'no');
  for (const k of PARTY_KINDS.slice(1)) assert.equal(HISTORY_KINDS[k], 'undo', k);
});

test('gunluk: her yeni islemin iki dilli etiketi, geri al etiketi ve "Taraflar" suzgeci var', () => {
  const src = fs.readFileSync(new URL('../../public/js/panels/log.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const block = (name) => src.slice(src.indexOf(`const ${name} = {`), src.indexOf('\n};', src.indexOf(`const ${name} = {`)));
  for (const k of PARTY_KINDS) assert.match(block('ACTION_LABELS'), new RegExp(`'${k}': \\['[^']+', '[^']+'\\]`), k);
  for (const k of PARTY_KINDS.slice(1)) assert.match(block('STEP_LABELS'), new RegExp(`'${k}': \\['[^']+', '[^']+'\\]`), k);
  const cat = new Function(`${src.slice(src.indexOf('const WAR_ACTIONS'), src.indexOf('\n', src.indexOf('const WAR_ACTIONS')))}\n${src.slice(src.indexOf('function categoryOf'), src.indexOf('\n}', src.indexOf('function categoryOf')) + 2)}\nreturn categoryOf;`)();
  for (const k of [...PARTY_KINDS, 'faction:create', 'faction:relation', 'profile:create', 'group:create']) assert.equal(cat(k), 'profile', k);
  for (const k of ['unitType:create', 'battle:simulate', 'intel:reveal']) assert.equal(cat(k), 'war', k);
  assert.ok(fs.readFileSync(new URL('../../public/js/panels/log.js', import.meta.url)).includes('\r\n'), 'log.js CRLF kalir');
});

// ---------------------------------------------------------------- 2. party:create

test('party:create: giris, ordu, renk, iliski, kabine ve lejant tek istekte; tek gunluk satiri; sifre hicbir yerde', () => {
  const x = scene();
  const guney = x.create('Güney', { color: '#FACC15' });
  const rev = x.s.rev;
  const rows = x.s.log.length;
  const { res, recorded, data } = x.act('party:create', {
    reqId: 'istek-0001', name: '  Kuzey Cumhuriyeti ', color: '#14b8a6',
    account: { username: 'kuzey', password: PW, canEdit: true, groupIds: ['g_yok0001'], displayNameEn: 'Northern Republic' },
    group: { name: 'Kabine A' }, faction: {}, relations: { [guney.faction.id]: 'hostile' }, legend: true,
  });
  assert.equal(x.s.rev, rev + 1);
  assert.equal(x.s.log.length, rows + 1);
  assert.deepEqual([res.log.action, res.log.title], ['party:create', 'Kuzey Cumhuriyeti']);
  assert.equal(recorded, null, 'taraf ekleme geri alma sirasina girmez');
  assert.equal(data.profile.displayName, 'Kuzey Cumhuriyeti');
  assert.equal(data.profile.displayNameEn, 'Northern Republic');
  assert.deepEqual([data.profile.role, data.profile.canEdit, data.profile.color], ['delegate', true, '#14b8a6']);
  assert.equal('passHash' in data.profile, false);
  assert.deepEqual(data.profile.groupIds, [data.group.id]);
  const f = x.fac(data.faction.id);
  assert.deepEqual([f.name, f.color, f.parties], ['Kuzey Cumhuriyeti', '#14b8a6', { profiles: [data.profile.id], groups: [] }]);
  assert.deepEqual(Object.values(x.s.relations), ['hostile']);
  const tag = x.tagOf(f);
  assert.deepEqual([tag.name, tag.color, tag.public], ['Kuzey Cumhuriyeti', '#14b8a6', true]);
  assert.equal(x.s.items.some((i) => JSON.stringify(i).includes(tag.id)), false, 'hicbir ikon etikete baglanmaz');
  assert.equal(ser({ s: x.s, data, res: [...res.changed.profiles] }).includes(PW), false);
  assert.deepEqual(['profiles', 'groups', 'factions', 'palette'].map((k) => res.changed[k].size), [1, 1, 1, 1]);
  assert.equal(res.changed.relations, true);
});

test('party:create: yalniz giris, yalniz ordu, renk verilmemis, tarafsiz iliski saklanmaz', () => {
  const x = scene();
  const basin = x.create('Basın', { color: undefined, faction: null });
  assert.equal(basin.faction, undefined);
  assert.equal(basin.profile.color, '#2563eb', 'renk yoksa en az kullanilan ilk ton');
  const milis = x.create('Milis', { color: '', account: null });
  assert.equal(milis.profile, undefined);
  assert.equal(milis.faction.color, '#facc15');
  assert.equal('parties' in milis.faction, false);
  x.create('Ada', { relations: { [milis.faction.id]: 'neutral' } });
  assert.deepEqual(x.s.relations, {});
  assert.equal(x.s.factions.every((f) => !('tagId' in f)), true, 'lejant kapali gelir');
  assert.equal(x.s.palette.length, 0);
});

test('party:create: her ret noktasinda oturum bayt bayt ayni; sira tasarimdaki gibi', () => {
  const x = scene();
  const g = x.create('Güney', { account: { username: 'guney', password: PW } });
  const ok = { name: 'Kuzey', color: '#14b8a6', account: { username: 'kuzey', password: PW }, group: null, faction: {}, relations: {}, legend: false };
  const bad = (o, tr, en) => rejects(x, 'party:create', { ...ok, ...o }, tr, en);
  for (const name of ['', '   ', '\u200b\u200d', '\u3164', null, 5, { toString: 1 }]) bad({ name }, /Tarafın adını/, /name of the party/);
  bad({ name: 'x'.repeat(121) }, /en fazla 120/, /at most 120/);
  for (const color of ['mavi', '#12', 5, '#abcde']) bad({ color }, /Geçersiz renk/, /Invalid color/);
  bad({ account: null, faction: null }, /En az biri/, /At least one/);
  bad({ account: 'x' }, /Taraf bilgisi geçersiz/, /party data is invalid/);
  bad({ account: { username: 'k2', password: PW, role: 'admin' } }, /Kriz Masası rolü/, /Crisis Staff role/);
  bad({ account: { username: 'k2', password: PW, role: 'kral' } }, /Geçersiz rol/, /Invalid role/);
  bad({ account: { username: 'k2', password: PW, displayName: 5 } }, /metin olmalı/, /must be text/);
  bad({ account: { username: 'x y', password: PW } }, /Kullanıcı adı/, /Username/);
  bad({ account: { username: 'GUNEY', password: PW } }, /zaten var/, /already exists/);
  bad({ account: { username: 'k2', password: 'abc' } }, /Şifre/, /Password/);
  bad({ account: { username: 'k2' } }, /Şifre/, /Password/);
  bad({ group: { name: ' ' } }, /Kabinenin adını/, /name of the cabinet/);
  bad({ group: { name: 'x'.repeat(121) } }, /en fazla 120/, /at most 120/);
  bad({ account: null, group: { name: 'Kabine' } }, /Kabine yalnız girişle/, /only together with a sign-in/);
  bad({ faction: { id: 'f_yok000001' } }, /Taraf bulunamadı/, /Party not found/);
  bad({ faction: { id: 5 } }, /Taraf bulunamadı/, /Party not found/);
  bad({ faction: { id: g.faction.id }, account: null }, /giriş bilgisi eksik/, /sign-in to add/);
  bad({ relations: { f_yok000001: 'hostile' } }, /Taraf bulunamadı/, /Party not found/);
  bad({ relations: JSON.parse('{"__proto__":"hostile"}') }, /Taraf bulunamadı/, /Party not found/);
  bad({ relations: { [g.faction.id]: 'kanka' } }, /Geçersiz ilişki/, /Invalid relation/);
  bad({ relations: [1] }, /Taraf bilgisi geçersiz/, /party data is invalid/);
  bad({ faction: null, relations: { [g.faction.id]: 'ally' } }, /yalnız yeni bir orduyla/, /only with a new army/);
  bad({ faction: null, legend: true }, /yalnız yeni bir orduyla/, /only with a new army/);
  bad({ faction: { id: g.faction.id }, legend: true }, /yalnız yeni bir orduyla/, /only with a new army/);
  bad({ reqId: 'kisa' }, /İstek kimliği/, /request id/);
  bad({ reqId: 5 }, /İstek kimliği/, /request id/);
  // sira: ad renkten, renk hesaptan, hesap iliskiden once
  bad({ name: '', color: 'x', account: null, faction: null }, /Tarafın adını/, /name of the party/);
  bad({ color: 'x', account: { role: 'admin' } }, /Geçersiz renk/, /Invalid color/);
  bad({ account: { role: 'admin', username: 'x y' } }, /Kriz Masası rolü/, /Crisis Staff role/);
  bad({ account: { username: 'k2', password: 'a' }, relations: { yok: 'x' } }, /Şifre/, /Password/);
  // sonra ayni istek gecer: ret hicbir sey ayirmadi
  x.act('party:create', ok);
});

test('party:create: tavanlar (hesap 1000, grup 1000, ordu 100, etiket 300, taraf basina 200 giris) hicbir sey yazmadan reddeder', () => {
  const base = { name: 'Kuzey', color: '#14b8a6', account: { username: 'kuzey', password: PW }, faction: {}, legend: true };
  let x = scene();
  while (x.s.profiles.length < 1000) x.s.profiles.push({ ...x.admin, id: `p_dolgu${x.s.profiles.length}`, username: `d${x.s.profiles.length}`, role: 'delegate' });
  rejects(x, 'party:create', base, /en fazla 1000 giriş/, /at most 1000 sign-ins/);
  x = scene();
  while (x.s.groups.length < 1000) x.s.groups.push({ id: `g_dolgu${x.s.groups.length}`, name: 'G', nameEn: '', color: '#111111' });
  rejects(x, 'party:create', { ...base, group: { name: 'Kabine' } }, /en fazla 1000 grup/, /at most 1000 groups/);
  x = scene();
  x.s.factions = Array.from({ length: 100 }, (_, i) => ({ id: `f_dolgu${String(i).padStart(3, '0')}`, name: 'F', color: '#111111', description: '', order: i }));
  rejects(x, 'party:create', base, /100 taraf ordusu/, /100 party armies/);
  x.act('party:create', { ...base, faction: null, legend: false }); // ordusuz taraf ordu tavanina takilmaz
  x = scene();
  x.s.palette = Array.from({ length: 300 }, (_, i) => ({ id: `c_dolgu${String(i).padStart(3, '0')}`, name: 'C', nameEn: '', color: '#111111', public: false, order: i }));
  rejects(x, 'party:create', base, /300 lejant satırı/, /300 legend rows/);
  x = scene();
  const g = x.create('Güney');
  const many = Array.from({ length: 200 }, (_, i) => `p_dolgu${String(i).padStart(4, '0')}`);
  x.s.profiles.push(...many.map((id) => ({ ...x.admin, id, username: id, role: 'delegate' })));
  x.s.factions = x.s.factions.map((f) => ({ ...f, parties: { profiles: many, groups: [] } }));
  rejects(x, 'party:create', { ...base, legend: false, faction: { id: g.faction.id } }, /en çok 200/, /At most 200/);
});

test('party:create: var olan orduya giris; renk ve ad ordunun kalir, kabine kopyalanmaz', () => {
  const x = scene();
  const kabine = x.act('group:create', { group: { name: 'Kabine A' } }).data.group;
  const a = x.create('Kuzey', { account: { username: 'kuzey', password: PW, groupIds: [kabine.id] } });
  const { data } = x.act('party:create', { name: '', color: '#e879f9', account: { username: 'kuzey_ist', password: PW }, faction: { id: a.faction.id } });
  assert.deepEqual([data.profile.displayName, data.profile.color, data.profile.groupIds], ['Kuzey', '#2563eb', []]);
  assert.deepEqual(x.fac(a.faction.id).parties.profiles, [a.profile.id, data.profile.id]);
  assert.equal(x.fac(a.faction.id).color, '#2563eb');
  const { data: d2 } = x.act('party:create', { name: 'Savunma Bakanlığı', account: { username: 'kuzey_sav', password: PW, role: 'observer', canEdit: true }, faction: { id: a.faction.id } });
  assert.deepEqual([d2.profile.displayName, d2.profile.role, d2.profile.canEdit], ['Savunma Bakanlığı', 'observer', false]);
  const [card] = partyCards(x.s);
  assert.equal(card.accounts.length, 3);
});

test('party:create reqId: ayni istek ikinci tarafi dogurmaz; icerik degistiyse soyler; baska masa baskasininkini almaz', () => {
  const x = scene();
  const op = { reqId: 'istek-abc-123', name: 'Kuzey', color: '#14b8a6', account: { username: 'kuzey', password: PW }, faction: {}, relations: {} };
  const first = x.act('party:create', op).data;
  const before = ser(x.s);
  const again = applyOp(x.s, x.admin, { kind: 'party:create', ...op }, { passHash: FAKE_HASH });
  assert.equal(again.readOnly, true);
  assert.equal(again.log, null);
  assert.deepEqual([again.data.replay, again.data.sameRequest], [true, true]);
  assert.equal(again.data.profile.id, first.profile.id);
  assert.equal(again.data.faction.id, first.faction.id);
  const other = applyOp(x.s, x.admin, { kind: 'party:create', ...op, account: { username: 'kuzey', password: `${PW}x` } }, { passHash: FAKE_HASH });
  assert.deepEqual([other.data.replay, other.data.sameRequest, other.data.profile.id], [true, false, first.profile.id], 'baska sifre: kart sifresiz acilmali');
  assert.equal(ser(x.s), before);
  // iki masa ayni adla yarisir: ikincisi kullanici adi hatasi alir, birincinin sonucunu almaz
  rejects(x, 'party:create', op, /zaten var/, /already exists/, { by: x.admin2 });
  // reddedilen istek reqId'yi tuketmez
  rejects(x, 'party:create', { ...op, reqId: 'istek-ret-001' }, /zaten var/, /already exists/);
  const fixed = x.act('party:create', { ...op, reqId: 'istek-ret-001', account: { username: 'kuzey2', password: PW } }).data;
  assert.equal(fixed.replay, undefined);
  // reqId'siz eski yol: iki istek iki taraf
  x.act('party:create', { ...op, reqId: undefined, account: { username: 'kuzey3', password: PW } });
  assert.equal(x.s.factions.length, 3);
});

// ---------------------------------------------------------------- 3. party:update

test('party:update: ordu, eski rengi tasiyan ikonlar, eski ad ve rengi tasiyan girisler; elle boyanan kalir; updatedAt oynamaz', () => {
  const x = scene();
  const a = x.create('Kuzey', { account: { username: 'kuzey', password: PW, displayNameEn: 'North' } });
  const b = x.act('party:create', { name: 'İstihbarat', account: { username: 'ist', password: PW }, faction: { id: a.faction.id } }).data;
  x.act('profile:update', { id: b.profile.id, patch: { color: '#abc' } });
  const tagE = x.act('palette:create', { entry: { name: 'Etiket', color: '#2563eb' } }).data.entry;
  const i1 = x.mk({ factionId: a.faction.id, icon: { color: '#2563EB' } });
  const i2 = x.mk({ factionId: a.faction.id, icon: { color: '#000000' } });
  const i3 = x.mk({ factionId: a.faction.id, icon: { color: '#2563eb', paletteId: tagE.id } });
  const i4 = x.mk({ icon: { color: '#2563eb' } });
  x.s.items = x.s.items.map((it) => ({ ...it, updatedAt: 1234 }));
  assert.deepEqual(recolorCounts(x.s, a.faction.id), { follow: 1, manual: 2, tooBig: false });
  const { data, res, recorded } = x.act('party:update', { factionId: a.faction.id, patch: { name: 'Kuzey Federasyonu', color: '#14B8A6' } });
  assert.deepEqual([data.painted, data.profiles, recorded.queued], [1, 1, true]);
  assert.deepEqual([x.fac(a.faction.id).name, x.fac(a.faction.id).color], ['Kuzey Federasyonu', '#14b8a6']);
  assert.deepEqual([i1, i2, i3, i4].map((i) => x.item(i.id).icon.color), ['#14b8a6', '#000000', '#2563eb', '#2563eb']);
  assert.equal(x.s.items.every((it) => it.updatedAt === 1234), true, 'yalniz renk "Haritadaki yenilikler" sayilmaz');
  const pa = x.prof(a.profile.id);
  assert.deepEqual([pa.displayName, pa.displayNameEn, pa.color], ['Kuzey Federasyonu', '', '#14b8a6']);
  const pb = x.prof(b.profile.id);
  assert.deepEqual([pb.displayName, pb.color], ['İstihbarat', '#abc'], 'farkli ad ve renk kendiliginden degismez');
  assert.deepEqual([...res.changed.items], [i1.id]);
  assert.equal(x.info().undoStep.action, 'party:update');
  assert.deepEqual(x.info().undoStep.fields, ['name', 'color']);
});

test('party:update profileIds: tam o girisler yazilir (bos liste: hicbiri); Esitle; koalisyon girisi yalniz evinin rengini izler', () => {
  const x = scene();
  const a = x.create('Kuzey');
  const b = x.create('Güney', { color: '#2563eb' });
  x.act('faction:update', { id: b.faction.id, patch: { parties: { profiles: [b.profile.id, a.profile.id], groups: [] } } });
  // a'nin evi Kuzey (order kucuk); Guney'in rengi degisince a'nin rengi degismez
  x.act('party:update', { factionId: b.faction.id, patch: { color: '#14b8a6' } });
  assert.equal(x.prof(a.profile.id).color, '#2563eb');
  assert.equal(x.prof(b.profile.id).color, '#14b8a6');
  x.act('party:update', { factionId: a.faction.id, profileIds: [], patch: { name: 'Gizli Darbe Grubu' } });
  assert.equal(x.prof(a.profile.id).displayName, 'Kuzey', 'ordu adi delege ekranina kendiliginden tasinmaz');
  x.act('party:update', { factionId: a.faction.id, profileIds: [a.profile.id], patch: { name: 'Kuzey 2' } });
  assert.equal(x.prof(a.profile.id).displayName, 'Kuzey 2', 'kutu isaretliyse eski adi farkli olsa da degisir');
  // Esitle: ordunun rengi ayni, yalniz giris yazilir
  x.act('profile:update', { id: a.profile.id, patch: { color: '#000000' } });
  const eq = x.act('party:update', { factionId: a.faction.id, profileIds: [a.profile.id], patch: { color: x.fac(a.faction.id).color } });
  // 25 Kasim istegi: Esitle de geri alinabilir bir adimdir (yalniz ad ve renk; profil nesnesi girmez, v24-gerial-giris)
  assert.deepEqual([eq.data.painted, eq.data.profiles, eq.recorded.queued], [0, 1, true]);
  assert.equal(x.prof(a.profile.id).color, '#2563eb');
  // hicbir sey degismiyorsa rev ve gunluk yok
  const before = ser(x.s);
  assert.equal(x.act('party:update', { factionId: a.faction.id, patch: { color: '#2563EB' } }).res.readOnly, true);
  assert.equal(ser(x.s), before);
  const c = x.create('Ada');
  const bad = (o, tr, en) => rejects(x, 'party:update', { factionId: a.faction.id, patch: { color: '#111111' }, ...o }, tr, en);
  bad({ factionId: 'f_yok000001' }, /Taraf bulunamadı/, /Party not found/);
  bad({ factionId: undefined }, /Taraf bulunamadı/, /Party not found/);
  bad({ patch: null }, /Değişiklik/, /Change/);
  bad({ patch: { description: 'x' } }, /Değişiklik/, /Change/);
  bad({ patch: { name: '\u200b' } }, /Tarafın adını/, /name of the party/);
  bad({ patch: { color: 'x' } }, /Geçersiz renk/, /Invalid color/);
  bad({ patch: { name: 'Yeni', color: null } }, /Geçersiz renk/, /Invalid color/);
  bad({ profileIds: [c.profile.id] }, /bağlı değil/, /not linked/);
  bad({ profileIds: [x.admin.id] }, /Kriz Masası hesabı/, /Crisis Staff account/);
  bad({ profileIds: ['p_yok000001'] }, /Giriş bulunamadı/, /Sign-in not found/);
  bad({ profileIds: 'x' }, /Giriş bulunamadı/, /Sign-in not found/);
});

test('party:update E6: rengi baska bicimde yazilmis giris (buyuk harf, kisa, saydamlikli) eski rengi tasiyor sayilir', () => {
  for (const raw of ['#2563EB', '#2563eb80']) {
    const x = scene();
    const a = x.create('Kuzey');
    x.s.profiles = x.s.profiles.map((p) => (p.id === a.profile.id ? { ...p, color: raw } : p));
    assert.equal(partyCards(x.s)[0].accounts[0].colorDiffers, false, raw);
    x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
    assert.equal(x.prof(a.profile.id).color, '#14b8a6', raw);
  }
});

for (const N of [600, 1500]) {
  test(`party:update: ${N} ikon tek adim; elle boyanan atlanir; geri al ve ileri al`, () => {
    const x = scene();
    const a = x.create('Kuzey');
    const proto = x.mk({ factionId: a.faction.id });
    x.s.items = Array.from({ length: N }, (_, i) => ({ ...proto, id: `i_toplu${String(i).padStart(5, '0')}`, icon: { ...proto.icon } }));
    const steps = x.info().undo;
    const { recorded, data } = x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
    assert.equal(recorded.tooBig, undefined);
    assert.equal(data.painted, N);
    assert.equal(x.info().undo, steps + 1);
    assert.equal(x.s.items.every((it) => it.icon.color === '#14b8a6'), true);
    x.act('item:update', { id: 'i_toplu00003', patch: { icon: { color: '#000000' } } }, { tab: TAB2 });
    const u = x.hist('undo');
    assert.equal(u.skippedCount, 1, 'elle boyanan tek ikon atlanir, otekiler geri gelir');
    assert.equal(x.fac(a.faction.id).color, '#2563eb');
    assert.equal(x.s.items.filter((it) => it.icon.color === '#2563eb').length, N - 1);
    assert.equal(x.item('i_toplu00003').icon.color, '#000000');
    x.hist('redo');
    assert.equal(x.fac(a.faction.id).color, '#14b8a6');
    assert.equal(x.s.items.filter((it) => it.icon.color === '#14b8a6').length, N - 1);
  });
}

// ---------------------------------------------------------------- 4. E4: renk geri alma

const colors = (x, f) => [x.fac(f).color, ...new Set(x.s.items.map((i) => i.icon.color))];

test('E4: arada giris baglanir ya da silinirse renk geri alma ve ileri alma: ordu ve ikon rengi hep ayni, bugunku girisler kalir', () => {
  const x = scene();
  const a = x.create('Kuzey');
  for (let i = 0; i < 3; i++) x.mk({ factionId: a.faction.id });
  x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
  const b = x.act('party:create', { name: 'İst', account: { username: 'ist', password: PW }, faction: { id: a.faction.id } }).data;
  const u = x.hist('undo');
  assert.equal(u.skippedCount, 0);
  assert.deepEqual(colors(x, a.faction.id), ['#2563eb', '#2563eb']);
  assert.deepEqual(x.fac(a.faction.id).parties.profiles, [a.profile.id, b.profile.id], 'arada baglanan giris kalir');
  x.act('profile:delete', { id: a.profile.id });
  // 25 Kasim istegi: adim girisin rengini de tasir; silinen giris bildirimde yazar, ordu ve ikonlar yine doner
  assert.deepEqual(x.hist('redo').skipped.map((k) => [k.kind, k.why]), [['profiles', 'signInGone']]);
  assert.deepEqual(colors(x, a.faction.id), ['#14b8a6', '#14b8a6']);
  assert.deepEqual(x.fac(a.faction.id).parties.profiles, [b.profile.id], 'silinen giris geri gelmez');
  x.act('profile:delete', { id: b.profile.id });
  assert.equal(x.hist('undo').skippedCount, 0);
  assert.deepEqual(colors(x, a.faction.id), ['#2563eb', '#2563eb']);
  assert.equal('parties' in x.fac(a.faction.id), false);
  assert.equal(x.hist('redo').skippedCount, 0);
  assert.deepEqual(colors(x, a.faction.id), ['#14b8a6', '#14b8a6']);
  // sonraki renk degisikligi ikonlara ulasir
  assert.equal(x.act('party:update', { factionId: a.faction.id, patch: { color: '#facc15' } }).data.painted, 3);
});

test('E4: ordu kaydi atlanirsa ikonlar ve lejant etiketi de atlanir; baska taraf etkilenmez', () => {
  const x = scene();
  const a = x.create('Kuzey', { legend: true });
  for (let i = 0; i < 3; i++) x.mk({ factionId: a.faction.id });
  x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
  // baska sekme ordunun rengini degistirdi: kok catisir
  x.act('faction:update', { id: a.faction.id, patch: { color: '#facc15' } }, { tab: TAB2 });
  const before = ser({ f: x.s.factions, i: x.s.items, p: x.s.palette });
  const u = x.hist('undo');
  assert.equal(u.dropped, true);
  assert.equal(u.skippedCount, 5, 'ordu, uc ikon ve etiket');
  assert.equal(ser({ f: x.s.factions, i: x.s.items, p: x.s.palette }), before);
  // ordu silinmisse de
  const y = scene();
  const c = y.create('Kuzey');
  y.mk({ factionId: c.faction.id });
  y.act('party:update', { factionId: c.faction.id, patch: { color: '#14b8a6' } });
  y.act('faction:delete', { id: c.faction.id }, { tab: TAB2 });
  assert.equal(y.hist('undo').dropped, true);
  assert.equal(y.s.items[0].icon.color, '#14b8a6');
});

test('E4: faction:update adimi da baglardan etkilenmez; baglari degistiren adim bugunku gibi catisir', () => {
  const x = scene();
  const a = x.create('Kuzey');
  x.act('faction:update', { id: a.faction.id, patch: { name: 'Kuzey 2' } });
  const b = x.create('Ada', { faction: null });
  x.act('party:link', { links: [{ factionId: a.faction.id, profileIds: [b.profile.id] }] }, { tab: TAB2 });
  assert.equal(x.hist('undo').skippedCount, 0);
  assert.equal(x.fac(a.faction.id).name, 'Kuzey');
  assert.equal(x.fac(a.faction.id).parties.profiles.length, 2);
  // party:link geri alinirken arada baska giris baglandiysa catisma
  x.act('party:create', { name: 'C', account: { username: 'cc', password: PW }, faction: { id: a.faction.id } });
  const u = x.hist('undo', { tab: TAB2 });
  assert.equal(u.dropped, true);
  assert.equal(u.skipped[0].why, 'changed');
  assert.equal(x.fac(a.faction.id).parties.profiles.length, 3);
});

test('E4 kalici: renk adimi dosyadan yuklenince de arada baglanan giris korunur; sifre dosyada yok', () => {
  const x = scene();
  const a = x.create('Kuzey', { account: { username: 'kuzey', password: PW }, legend: true });
  x.mk({ factionId: a.faction.id });
  x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
  const b = x.act('party:create', { name: 'İst', account: { username: 'ist', password: PW }, faction: { id: a.faction.id } }).data;
  const { text } = x.history.dump(x.s);
  assert.ok(text.includes('party:update'));
  assert.equal(text.includes(PW), false);
  assert.equal(text.includes('party:create'), false);
  const h2 = createHistory({ load: () => JSON.parse(text) });
  const r = applyOp(x.s, x.admin, { kind: 'history:undo' }, { history: h2.forTab(x.s, x.admin, TAB) });
  assert.equal(r.data.history.skippedCount, 0);
  assert.deepEqual(colors(x, a.faction.id), ['#2563eb', '#2563eb']);
  assert.equal(x.tagOf(a.faction).color, '#2563eb');
  assert.deepEqual(x.fac(a.faction.id).parties.profiles, [a.profile.id, b.profile.id]);
});

// ---------------------------------------------------------------- 5. party:link, faction:relations

test('party:link: ekler (kabine ve eski girisler kalir), take profile ikonlari ve etiketi de izletir; tek adim geri al / ileri al', () => {
  const x = scene();
  const kabine = x.act('group:create', { group: { name: 'Kabine A' } }).data.group;
  const f1 = x.act('faction:create', { faction: { name: 'Kuzey Ordusu', color: '#2563eb', parties: { profiles: [], groups: [kabine.id] } } }).data.faction;
  const f2 = x.act('faction:create', { faction: { name: 'Güney Ordusu', color: '#f97316' } }).data.faction;
  x.act('party:legend', { factionId: f1.id, on: true });
  const p1 = x.act('profile:create', { username: 'kuzey', password: PW, displayName: 'Kuzey', color: '#ABC' }).data.profile;
  const p2 = x.act('profile:create', { username: 'guney', password: PW, displayName: 'Güney', color: '#facc15' }).data.profile;
  const i1 = x.mk({ factionId: f1.id });
  x.mk({ factionId: f2.id, icon: { color: '#f97316' } });
  const profs = ser(x.s.profiles);
  const steps = x.info().undo;
  const { data } = x.act('party:link', { links: [{ factionId: f1.id, profileIds: [p1.id], take: 'profile' }, { factionId: f2.id, profileIds: [p2.id], take: 'faction' }] });
  assert.deepEqual(data, { linked: 2, painted: 1 });
  assert.equal(x.info().undo, steps + 1);
  assert.deepEqual([x.fac(f1.id).name, x.fac(f1.id).color, x.fac(f1.id).parties], ['Kuzey', '#aabbcc', { profiles: [p1.id], groups: [kabine.id] }]);
  assert.deepEqual([x.fac(f2.id).name, x.fac(f2.id).color, x.fac(f2.id).parties.profiles], ['Güney Ordusu', '#f97316', [p2.id]]);
  assert.equal(x.item(i1.id).icon.color, '#aabbcc');
  assert.deepEqual([x.tagOf(f1).name, x.tagOf(f1).color], ['Kuzey', '#aabbcc']);
  assert.equal(ser(x.s.profiles), profs, 'girisin kaydina dokunulmaz');
  assert.equal(x.see(p2.id).items.length, 0, 'bag kurmak hicbir ikonu acmaz');
  x.hist('undo');
  assert.deepEqual([x.fac(f1.id).name, x.fac(f1.id).parties, x.fac(f2.id).parties, x.item(i1.id).icon.color, x.tagOf(f1).name],
    ['Kuzey Ordusu', { profiles: [], groups: [kabine.id] }, undefined, '#2563eb', 'Kuzey Ordusu']);
  x.hist('redo');
  assert.deepEqual([x.fac(f1.id).name, x.tagOf(f1).name, x.item(i1.id).icon.color], ['Kuzey', 'Kuzey', '#aabbcc']);
  // E10: ordunun baska girisi varken de baglanir; take profile cok girişte reddedilir
  const p3 = x.act('profile:create', { username: 'ist', password: PW, displayName: 'İst' }).data.profile;
  x.act('party:link', { links: [{ factionId: f1.id, profileIds: [p3.id, p3.id] }] });
  assert.deepEqual(x.fac(f1.id).parties.profiles, [p1.id, p3.id]);
  const before = ser(x.s);
  assert.equal(x.act('party:link', { links: [{ factionId: f1.id, profileIds: [p3.id] }] }).res.readOnly, true);
  assert.equal(ser(x.s), before);
  const bad = (links, tr, en) => rejects(x, 'party:link', { links }, tr, en);
  bad(null, /Eşleştirme listesi/, /matching list/);
  bad([], /Eşleştirme listesi/, /matching list/);
  bad([5], /Eşleştirme listesi/, /matching list/);
  bad([{ factionId: 'f_yok000001', profileIds: [p1.id] }], /Taraf bulunamadı/, /Party not found/);
  bad([{ factionId: f1.id, profileIds: [] }], /Giriş bulunamadı/, /Sign-in not found/);
  bad([{ factionId: f2.id, profileIds: [p3.id] }, { factionId: f1.id, profileIds: ['p_yok000001'] }], /Giriş bulunamadı/, /Sign-in not found/);
  bad([{ factionId: f2.id, profileIds: [x.admin.id] }], /Kriz Masası hesabı/, /Crisis Staff account/);
  bad([{ factionId: f2.id, profileIds: [p3.id], take: 'profile' }], /tek girişli/, /single sign-in/);
  bad([{ factionId: f2.id, profileIds: [p3.id], take: 'x' }], /Eşleştirme listesi/, /matching list/);
  bad([{ factionId: f1.id, profileIds: [p2.id] }, { factionId: f1.id, profileIds: [p2.id] }], /iki kez/, /twice/);
  const many = Array.from({ length: 199 }, (_, i) => `p_dolgu${String(i).padStart(4, '0')}`);
  x.s.profiles = [...x.s.profiles, ...many.map((id) => ({ ...x.prof(p3.id), id, username: id }))];
  bad([{ factionId: f2.id, profileIds: [p3.id] }, { factionId: f1.id, profileIds: many }], /en çok 200/, /At most 200/);
});

test('faction:relations: 4950 cifte kadar tek adim, tarafsiz saklanmaz, geri al', () => {
  const x = scene();
  const f = ['A', 'B', 'C'].map((n) => x.create(n).faction.id);
  x.act('faction:relation', { a: f[0], b: f[1], relation: 'ally' });
  const was = ser(x.s.relations);
  const set = [{ a: f[0], b: f[1], relation: 'neutral' }, { a: f[2], b: f[1], relation: 'hostile' }, { a: f[0], b: f[2], relation: 'ally' }, { a: f[2], b: f[0], relation: 'hostile' }];
  const { data, res } = x.act('faction:relations', { set });
  assert.equal(data.changed, 3);
  assert.deepEqual(Object.values(x.s.relations), ['hostile', 'hostile']);
  assert.deepEqual([res.log.title, res.log.titleEn], ['3 ilişki', '3 relations']);
  x.hist('undo');
  assert.equal(ser(x.s.relations), was);
  x.hist('redo');
  assert.equal(Object.keys(x.s.relations).length, 2);
  const before = ser(x.s);
  assert.equal(x.act('faction:relations', { set: [set[1]] }).res.readOnly, true);
  assert.equal(ser(x.s), before);
  const bad = (v, tr, en) => rejects(x, 'faction:relations', { set: v }, tr, en);
  bad([], /İlişki listesi/, /relation list/);
  bad({}, /İlişki listesi/, /relation list/);
  bad(Array.from({ length: 4951 }, () => set[0]), /İlişki listesi/, /relation list/);
  bad([set[1], { a: f[0], b: f[0], relation: 'ally' }], /kendisiyle/, /with itself/);
  bad([set[0], { a: f[0], b: 'f_yok000001', relation: 'ally' }], /Taraf bulunamadı/, /Party not found/);
  bad([set[0], { a: f[0], b: f[1], relation: 'x' }], /Geçersiz ilişki/, /Invalid relation/);
});

// ---------------------------------------------------------------- 6. gorunurluk: E1, E18

function intelScene() {
  const x = scene();
  const kuzey = x.create('Kuzey');
  const guney = x.create('Güney', { color: '#f97316' });
  const u = x.act('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).data.unitType;
  const unit = (o = {}) => x.mk({ title: 'Birlik', description: 'GIZLI NOT', factionId: kuzey.faction.id, forces: [{ typeId: u.id, count: 137 }], visibility: { mode: 'admin' }, ...o });
  return { ...x, kuzey, guney, unit };
}

test('E1: ikinci girise acilan istihbaratli ikonda sayi tahmini, aciklama bos (tam durum); sayilar pencereyle ayni; geri al', () => {
  const x = intelScene();
  const hidden = x.unit();
  const noted = x.unit({ title: 'Notlu' });
  const plainI = x.unit({ title: 'Açık verilmiş', visibility: { mode: 'custom', allowedProfiles: [x.guney.profile.id], allowedGroups: [] } });
  const other = x.unit({ title: 'Başkasının', visibility: { mode: 'custom', allowedProfiles: [x.kuzey.profile.id], allowedGroups: [] } });
  x.act('intel:reveal', { itemId: hidden.id, factionId: x.guney.faction.id });
  x.act('intel:reveal', { itemId: noted.id, factionId: x.guney.faction.id, notes: true });
  const b = x.act('party:create', { name: 'İst', account: { username: 'ist', password: PW }, faction: { id: x.guney.faction.id } }).data.profile;
  assert.equal(x.see(b.id).items.length, 0, 'giris eklemek geriye donuk bir sey acmaz');
  x.s.items = x.s.items.map((it) => ({ ...it, updatedAt: 777 }));
  const want = joinCounts(x.s, x.guney.profile.id, b.id);
  const { data, recorded } = x.act('party:joinVisibility', { from: x.guney.profile.id, to: b.id });
  assert.deepEqual(data, { plain: 1, intel: 2, notes: 1 });
  assert.deepEqual(data, want, 'pencerenin yazdigi sayi');
  assert.equal(recorded.queued, true);
  const seen = (id) => x.see(id).items.map((it) => [it.id, it.forcesView, it.description]).sort();
  assert.deepEqual(seen(b.id), seen(x.guney.profile.id), 'iki giris birebir ayni seyi gorur');
  const v = x.see(b.id).items.find((i) => i.id === hidden.id);
  assert.equal(v.forcesView[0].approx, true);
  assert.notEqual(v.forcesView[0].count, 137);
  assert.equal(v.description, '');
  assert.equal(x.see(b.id).items.find((i) => i.id === plainI.id).forcesView[0].count, 137);
  assert.equal(x.item(other.id).visibility.allowedProfiles.includes(b.id), false);
  assert.equal(x.s.items.every((it) => it.updatedAt === 777), true, 'oteki delegelere yenilik gitmez');
  // ikinci kez: yapacak is yok
  const before = ser(x.s);
  assert.equal(x.act('party:joinVisibility', { from: x.guney.profile.id, to: b.id }).res.readOnly, true);
  assert.equal(ser(x.s), before);
  // acilis geri alinca iki giris de kaybeder
  x.act('intel:conceal', { itemId: hidden.id, factionId: x.guney.faction.id }, { tab: TAB2 });
  assert.equal(x.see(b.id).items.some((i) => i.id === hidden.id), false);
  x.hist('undo', { tab: TAB2 });
  // tek adim
  assert.equal(x.hist('undo').skippedCount, 0);
  assert.equal(x.see(b.id).items.length, 0);
  assert.equal(x.see(x.guney.profile.id).items.length, 3);
  assert.equal(x.hist('redo').skippedCount, 0);
  assert.deepEqual(seen(b.id), seen(x.guney.profile.id));
});

test('party:joinVisibility: to zaten goruyorsa dokunulmaz; herkese acik gizli listeli ikonda tahmin kopyalanir; ret noktalari; 200 kimlik', () => {
  const x = intelScene();
  const b = x.create('Ada', { faction: null }).profile;
  // b ikonu kesin goruyor: kopyalama onu tahminiye dusurmez
  const it = x.unit({ visibility: { mode: 'custom', allowedProfiles: [b.id], allowedGroups: [] } });
  x.act('intel:reveal', { itemId: it.id, factionId: x.guney.faction.id });
  const pub = x.unit({ visibility: { mode: 'public' }, forcesHidden: true });
  x.act('intel:reveal', { itemId: pub.id, factionId: x.guney.faction.id });
  assert.equal(x.see(b.id).items.find((i) => i.id === pub.id).forcesView, undefined);
  assert.deepEqual(x.act('party:joinVisibility', { from: x.guney.profile.id, to: b.id }).data, { plain: 0, intel: 1, notes: 0 });
  assert.equal(x.see(b.id).items.find((i) => i.id === it.id).forcesView[0].count, 137);
  const vb = x.see(b.id).items.find((i) => i.id === pub.id);
  assert.deepEqual(vb.forcesView, x.see(x.guney.profile.id).items.find((i) => i.id === pub.id).forcesView);
  assert.equal(vb.forcesView[0].approx, true);
  assert.equal(x.item(pub.id).visibility.mode, 'public');
  const bad = (o, tr, en) => rejects(x, 'party:joinVisibility', { from: x.guney.profile.id, to: b.id, ...o }, tr, en);
  bad({ from: 'p_yok000001' }, /Giriş bulunamadı/, /Sign-in not found/);
  bad({ to: undefined }, /Giriş bulunamadı/, /Sign-in not found/);
  bad({ from: x.admin.id }, /Kriz Masası hesabı/, /Crisis Staff account/);
  bad({ to: x.admin.id }, /Kriz Masası hesabı/, /Crisis Staff account/);
  bad({ to: x.guney.profile.id }, /aynı giriş/, /same sign-in/);
  // acilis listesi doluysa (200) kimlik kirpilip kesin sayiya dusmez: istek tumuyle reddedilir
  const full = [x.guney.profile.id, ...Array.from({ length: 199 }, (_, i) => `p_dolgu${String(i).padStart(4, '0')}`)];
  const c = x.create('Deniz', { faction: null }).profile;
  x.s.items = x.s.items.map((i) => (i.id === it.id ? { ...i, intel: { profiles: full, groups: [] }, visibility: { ...i.visibility, allowedProfiles: full } } : i));
  rejects(x, 'party:joinVisibility', { from: x.guney.profile.id, to: c.id }, /en çok 200/, /At most 200/);
});

test('E18: kabineyle eklenen girisin hemen gordugu sayi pencerede yazanla ayni; kabinesiz giris hicbir sey gormez', () => {
  const x = scene();
  const kabine = x.act('group:create', { group: { name: 'Kabine A' } }).data.group;
  const custom = { mode: 'custom', allowedProfiles: [], allowedGroups: [kabine.id] };
  for (let i = 0; i < 4; i++) x.mk({ visibility: custom });
  const lay = x.act('layer:create', { layer: { name: 'K', visibility: custom } }).data.layer;
  x.mk({ layerId: lay.id, visibility: { mode: 'inherit' } });
  x.mk({ visibility: { mode: 'public' } });
  x.mk({ visibility: { mode: 'admin' } });
  x.act('country:update', { code: 'LB', patch: { name: 'Lübnan', visibility: custom } });
  const n = groupOpens(x.s, [kabine.id]);
  const bare = x.create('Kabinesiz').profile;
  const member = x.create('Üye', { account: { username: 'uye', password: PW, groupIds: [kabine.id] } }).profile;
  const diff = (k) => Object.keys(x.see(member.id)[k]).length - Object.keys(x.see(bare.id)[k]).length;
  assert.deepEqual([n.items, n.countries], [5, 1]);
  assert.deepEqual([diff('items'), diff('countries')], [n.items, n.countries]);
  // yeni acilan kabine bos: hicbir sey acmaz
  const fresh = x.act('party:create', { name: 'Yeni', account: { username: 'yeni', password: PW }, group: { name: 'Kabine B' }, faction: {} }).data.profile;
  assert.equal(x.see(fresh.id).items.length, x.see(bare.id).items.length);
});

// ---------------------------------------------------------------- 7. lejant (E3)

const legendOf = (x, id) => x.see(id).palette.map((c) => c.name);

test('E3: lejant acilir, ad ve renk izler, kapanir; her yolda etiket ve tagId tutarli; silinen tarafin adi delegede kalmaz', () => {
  const x = scene();
  const k = x.create('Kuzey');
  const g = x.create('Güney').profile;
  const on = x.act('party:legend', { factionId: k.faction.id, on: true });
  assert.equal(on.recorded.queued, true);
  assert.deepEqual(legendOf(x, g.id), ['Kuzey']);
  assert.equal(x.act('party:legend', { factionId: k.faction.id, on: true }).res.readOnly, true);
  x.act('party:update', { factionId: k.faction.id, patch: { name: 'Kuzey 2', color: '#14b8a6' } });
  assert.deepEqual(x.see(g.id).palette.map((c) => [c.name, c.color]), [['Kuzey 2', '#14b8a6']]);
  x.act('faction:update', { id: k.faction.id, patch: { name: 'Kuzey 3' } }); // eski sekme
  assert.deepEqual(legendOf(x, g.id), ['Kuzey 3']);
  x.hist('undo');
  x.hist('undo');
  assert.deepEqual(x.see(g.id).palette.map((c) => [c.name, c.color]), [['Kuzey', '#2563eb']]);
  x.hist('undo');
  assert.deepEqual([legendOf(x, g.id), 'tagId' in x.fac(k.faction.id)], [[], false]);
  x.hist('redo');
  assert.deepEqual([legendOf(x, g.id), !!x.tagOf(k.faction)], [['Kuzey'], true]);
  // kapat / geri al
  x.act('party:legend', { factionId: k.faction.id, on: false });
  assert.deepEqual([legendOf(x, g.id), 'tagId' in x.fac(k.faction.id)], [[], false]);
  x.hist('undo');
  assert.deepEqual([legendOf(x, g.id), !!x.tagOf(k.faction)], [['Kuzey'], true]);
  // ordu silinince etiket ayni adimda gider; geri alinca ikisi birlikte doner
  x.act('faction:delete', { id: k.faction.id });
  assert.deepEqual([legendOf(x, g.id), x.s.palette.length], [[], 0]);
  x.hist('undo');
  assert.deepEqual([legendOf(x, g.id), !!x.tagOf(k.faction)], [['Kuzey'], true]);
  x.hist('redo');
  assert.deepEqual([legendOf(x, g.id), x.s.factions.length], [[], 1]);
  rejects(x, 'party:legend', { factionId: k.faction.id, on: true }, /Taraf bulunamadı/, /Party not found/);
  const a = x.create('Ada', { account: null });
  rejects(x, 'party:legend', { factionId: a.faction.id }, /Değişiklik/, /Change/);
  rejects(x, 'party:legend', { factionId: a.faction.id, on: 'evet' }, /Değişiklik/, /Change/);
  x.s.palette = Array.from({ length: 300 }, (_, i) => ({ id: `c_dolgu${String(i).padStart(3, '0')}`, name: 'C', nameEn: '', color: '#111111', public: false, order: i }));
  rejects(x, 'party:legend', { factionId: a.faction.id, on: true }, /300 lejant satırı/, /300 legend rows/);
});

test('E3: Renkler\'de silinen ya da gizlenen etiket bagi dusurur; geri al etiketi ve bagi birlikte getirir; sahibi silinmisse getirmez', () => {
  for (const how of ['delete', 'hide']) {
    const x = scene();
    const k = x.create('Kuzey', { legend: true });
    const g = x.create('Güney').profile;
    const tag = x.tagOf(k.faction);
    const drop = () => (how === 'delete' ? x.act('palette:delete', { id: tag.id }) : x.act('palette:update', { id: tag.id, patch: { public: false } }));
    drop();
    assert.equal('tagId' in x.fac(k.faction.id), false, how);
    assert.deepEqual(legendOf(x, g.id), []);
    assert.equal(partyCards(x.s)[0].legend, false);
    x.hist('undo');
    assert.equal(x.fac(k.faction.id).tagId, tag.id, how);
    assert.deepEqual(legendOf(x, g.id), ['Kuzey']);
    x.hist('redo');
    // sahibi baska sekmede silindi: geri alma silinen tarafin adini lejanta getirmez
    x.hist('undo');
    drop();
    x.act('faction:delete', { id: k.faction.id }, { tab: TAB2 });
    const u = x.hist('undo');
    assert.deepEqual(legendOf(x, g.id), [], how);
    assert.ok(u.skippedCount >= 2);
    // etiketi yalniz yeniden adlandirmak bagi dusurmez
    const y = scene();
    const z = y.create('Kuzey', { legend: true });
    y.act('palette:update', { id: y.tagOf(z.faction).id, patch: { description: 'not' } });
    assert.ok(y.tagOf(z.faction));
  }
});

test('E3: etiketi silme ileri alinirken ordunun baska alani degismisse etiket ve bag birlikte kalkar; sarkan bag dogmaz', () => {
  const x = scene();
  const k = x.create('Kuzey', { legend: true });
  const tag = x.tagOf(k.faction);
  x.act('palette:delete', { id: tag.id });
  x.hist('undo');
  x.act('faction:update', { id: k.faction.id, patch: { description: 'not' } }, { tab: TAB2 });
  const u = x.hist('redo');
  assert.equal(u.skippedCount, 0);
  assert.equal('tagId' in x.fac(k.faction.id), false);
  assert.equal(x.fac(k.faction.id).description, 'not');
  assert.equal(x.s.palette.some((p) => p.id === tag.id), false);
});

test('E3: renk adimi geri alinirken arada lejant kapandiysa ordu ve ikonlar yine doner, bag bugunku haliyle kalir', () => {
  const x = scene();
  const k = x.create('Kuzey', { legend: true });
  x.mk({ factionId: k.faction.id });
  x.act('party:update', { factionId: k.faction.id, patch: { color: '#14b8a6' } });
  x.act('party:legend', { factionId: k.faction.id, on: false }, { tab: TAB2 });
  const u = x.hist('undo');
  assert.equal(u.skippedCount, 1, 'yalniz etiket atlanir');
  assert.deepEqual(colors(x, k.faction.id), ['#2563eb', '#2563eb']);
  assert.equal('tagId' in x.fac(k.faction.id), false);
  assert.equal(x.s.palette.length, 0);
});

test('E3: etiket geri gelemezse (tavan) ordu yine gelir, sarkan bag kalmaz; elle ikona baglanan etiket lejant geri alinirken yarim kalmaz', () => {
  const x = scene();
  const k = x.create('Kuzey', { legend: true });
  x.act('faction:delete', { id: k.faction.id });
  x.s.palette = Array.from({ length: 300 }, (_, i) => ({ id: `c_dolgu${String(i).padStart(3, '0')}`, name: 'C', nameEn: '', color: '#111111', public: false, order: i }));
  x.hist('undo');
  assert.ok(x.fac(k.faction.id));
  assert.equal('tagId' in x.fac(k.faction.id), false);
  const y = scene();
  const z = y.create('Kuzey');
  y.act('party:legend', { factionId: z.faction.id, on: true });
  const it = y.mk();
  y.act('item:update', { id: it.id, patch: { icon: { paletteId: y.tagOf(z.faction).id } } }, { tab: TAB2 });
  y.hist('undo'); // ikon ekleme
  const u = y.act('item:create', { item: { type: 'marker', layerId: y.closed.id, geometry: pt(), icon: { paletteId: y.tagOf(z.faction).id } } }, { tab: TAB2 });
  assert.ok(u.data.item);
  assert.equal(y.hist('undo').dropped, true, 'etiket kullanimda: bag da dusmez');
  assert.ok(y.tagOf(z.faction));
  // kapatinca bagli ikon rengini korur, etiket kalkar
  y.act('party:legend', { factionId: z.faction.id, on: false });
  assert.equal(y.s.palette.length, 0);
  assert.equal(y.s.items.every((i) => !i.icon.paletteId), true);
});

test('E3: kayit noktasina donus, sablon, diskten okuma ve elle yazilmis faction:create sarkan bag ya da yetim etiket birakmaz', () => {
  const x = scene();
  const g = x.create('Güney').profile;
  x.act('snapshot:create', { name: 'once' });
  const k = x.create('Kuzey', { legend: true });
  x.act('snapshot:create', { name: 'sonra' });
  assert.deepEqual(legendOf(x, g.id), ['Kuzey']);
  x.act('snapshot:restore', { id: x.s.snapshots[0].id });
  assert.deepEqual([legendOf(x, g.id), x.s.factions.length], [[], 1], 'once: ne ordu ne etiket');
  x.act('snapshot:restore', { id: x.s.snapshots[1].id });
  assert.deepEqual([legendOf(x, g.id), !!x.tagOf(k.faction)], [['Kuzey'], true]);
  // paletsiz (eski) kayit: bugunku palet korunur ama sahipsiz taraf etiketi lejantta kalmaz
  const old = structuredClone(x.s.snapshots[0]);
  delete old.data.palette;
  old.id = 'n_eski00001';
  x.s.snapshots.push(old);
  x.act('palette:create', { entry: { name: 'Su', public: true } });
  x.act('snapshot:restore', { id: old.id });
  assert.deepEqual(legendOf(x, g.id), ['Su']);
  // sablon: bag ve etiket birlikte gider, sarkan bag duser
  x.act('snapshot:restore', { id: x.s.snapshots[1].id });
  const { doc } = templateFromSession(x.s, {});
  const admin = makeProfile({ username: 'm', displayName: 'M', role: 'admin', passHash: FAKE_HASH });
  const t = sessionFromTemplate(doc, { name: 'Yeni', admin });
  const tf = t.factions.find((f) => f.name === 'Kuzey');
  assert.equal(t.palette.find((c) => c.id === tf.tagId).name, 'Kuzey');
  const bad = sessionFromTemplate({ ...doc, palette: [] }, { name: 'Yeni', admin });
  assert.equal(bad.factions.some((f) => 'tagId' in f), false);
  // diskten okuma: olmayan, gizli ve ikinci kez kullanilan etikete bag duser
  const disk = structuredClone(x.s);
  disk.factions = ['c_yok000001', tf.tagId, tf.tagId].map((tagId, i) => ({ id: `f_disk0000${i}`, name: `D${i}`, color: '#111111', description: '', order: i, tagId }));
  upgradeSession(disk, () => {});
  assert.deepEqual(disk.factions.map((f) => f.tagId), [undefined, tf.tagId, undefined]);
  // istemci faction:create ile tagId veremez; faction:update var olani korur
  const f = x.act('faction:create', { faction: { name: 'E', tagId: tf.tagId } }).data.faction;
  assert.equal('tagId' in f, false);
  const kk = x.s.factions.find((y) => y.name === 'Kuzey');
  x.act('faction:update', { id: kk.id, patch: { description: 'd', tagId: 'c_baska0001' } });
  assert.equal(x.fac(kk.id).tagId, kk.tagId);
});

// ---------------------------------------------------------------- 8. E13, E17, eski komiteler

test('E13 ve E17: faction:update 200 ustunu kirpmaz reddeder; Kriz Masasi yapilan giris taraftan cikar', () => {
  const x = scene();
  const a = x.create('Kuzey');
  const b = x.create('Güney');
  x.act('party:link', { links: [{ factionId: b.faction.id, profileIds: [a.profile.id] }] });
  const many = Array.from({ length: 201 }, (_, i) => `p_dolgu${String(i).padStart(4, '0')}`);
  x.s.profiles.push(...many.map((id) => ({ ...x.prof(a.profile.id), id, username: id })));
  rejects(x, 'faction:update', { id: a.faction.id, patch: { parties: { profiles: many, groups: [] } } }, /en çok 200/, /At most 200/);
  rejects(x, 'faction:create', { faction: { name: 'Büyük', parties: { profiles: many, groups: [] } } }, /en çok 200/, /At most 200/);
  x.act('faction:update', { id: a.faction.id, patch: { parties: { profiles: [a.profile.id, ...many.slice(0, 199)], groups: [] } } });
  assert.equal(x.fac(a.faction.id).parties.profiles.length, 200);
  const { res } = x.act('profile:update', { id: a.profile.id, patch: { role: 'admin' } });
  assert.equal(x.fac(a.faction.id).parties.profiles.includes(a.profile.id), false);
  assert.deepEqual(x.fac(b.faction.id).parties.profiles, [b.profile.id]);
  assert.deepEqual([...res.changed.factions].sort(), [a.faction.id, b.faction.id].sort());
});

test('eski komite: acilista hicbir sey yazilmaz (upgradeSession bayt bayt ayni), tagId eklenmez, kartlar turetilir', () => {
  const x = scene();
  const p = x.act('profile:create', { username: 'kuzey', password: PW, displayName: 'Kuzey', color: '#ABC' }).data.profile;
  const ob = x.act('profile:create', { username: 'ob', password: PW, role: 'observer' }).data.profile;
  const kabine = x.act('group:create', { group: { name: 'Kabine A' } }).data.group;
  const f1 = x.act('faction:create', { faction: { name: 'Kuzey Ordusu', parties: { profiles: [ob.id], groups: [kabine.id] } } }).data.faction;
  const f2 = x.act('faction:create', { faction: { name: 'Güney', color: '#f97316' } }).data.faction;
  x.act('faction:relation', { a: f1.id, b: f2.id, relation: 'hostile' });
  x.act('faction:prisoners', { id: f1.id, factionId: f2.id, count: 40 });
  x.act('palette:create', { entry: { name: 'Su', public: true } });
  x.mk({ factionId: f1.id, visibility: { mode: 'custom', allowedProfiles: [p.id], allowedGroups: [kabine.id] } });
  const before = ser(x.s);
  const s2 = upgradeSession(JSON.parse(before), () => {});
  assert.equal(ser(s2), before);
  assert.equal(before.includes('tagId'), false);
  assert.deepEqual(partyCards(s2).map((c) => [c.name, c.status]), [['Kuzey Ordusu', 'signins'], ['Güney', 'none'], ['Kuzey', 'signins']]);
});

// ---------------------------------------------------------------- 9. canli sunucu: gizlilik, sifre, eszamansiz ozet

async function live(fn, { dataDir = fs.mkdtempSync(path.join(process.env.NOMOS_TEST_TMP || os.tmpdir(), 'nomos-v24-taraf-')), keep = false } = {}) {
  const srv = await startServer({ port: Number(process.env.NOMOS_TEST_PORT) || 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, mediaSweepMs: 0 });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, body) => (await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const connect = (token, tab = TAB) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token, tab }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, msgs: [] };
    sock.onAny((event, ...data) => c.msgs.push({ event, data }));
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    c.ok = async (kind, payload) => { const r = await c.op(kind, payload); assert.equal(r.ok, true, `${kind}: ${r.error}`); return r.data; };
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
  });
  try {
    return await fn({ srv, base, post, connect, dataDir });
  } finally {
    for (const s of socks) s.disconnect();
    await srv.close();
    if (!keep) fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('canli gizlilik: delege ve gozlemci soketine giden her bayt; party:* islemleri baska taraf hakkinda hicbir sey gondermez', async () => {
  await live(async ({ srv, post, connect }) => {
    const c = await post('/api/sessions', { name: 'Taraf', adminUsername: 'masa', adminPassword: 'gizli1234' });
    const A = await connect(c.token);
    const guney = await A.ok('party:create', { name: 'Güney', color: '#f97316', account: { username: 'guney', password: PW }, faction: {} });
    await A.ok('party:create', { name: 'Gözlem', color: '#64748b', account: { username: 'gozlem', password: PW, role: 'observer' }, faction: null });
    const lay = (await A.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const D = await connect((await post('/api/login', { code: c.code, username: 'guney', password: PW })).token);
    const O = await connect((await post('/api/login', { code: c.code, username: 'gozlem', password: PW })).token);
    const clear = () => { D.msgs.length = 0; O.msgs.length = 0; };
    const barrier = async () => { await bariyer(A); await bariyer(D); await bariyer(O); };
    const raw = (x) => JSON.stringify(x.msgs.filter((m) => m.event !== 'clock'));
    await barrier();
    clear();
    const SECRET = ['Zümrüt Örgütü', 'zumrut_orgutu', 'Yakut Kabinesi', 'Sedef İstihbarat', 'zumrut_ist', PW, '#e879f9'];
    const k = await A.ok('party:create', { reqId: 'canli-istek-1', name: 'Zümrüt Örgütü', color: '#e879f9', account: { username: 'zumrut_orgutu', password: PW },
      group: { name: 'Yakut Kabinesi' }, faction: {}, relations: { [guney.faction.id]: 'hostile' } });
    const k2 = await A.ok('party:create', { name: 'Sedef İstihbarat', account: { username: 'zumrut_ist', password: PW }, faction: { id: k.faction.id } });
    const hid = (await A.ok('item:create', { item: { type: 'marker', layerId: lay.id, geometry: pt(), title: 'Gizli ikon', factionId: k.faction.id, icon: { color: '#e879f9' },
      visibility: { mode: 'custom', allowedProfiles: [k.profile.id], allowedGroups: [] } } })).item;
    await A.ok('party:joinVisibility', { from: k.profile.id, to: k2.profile.id });
    await A.ok('faction:relations', { set: [{ a: k.faction.id, b: guney.faction.id, relation: 'ceasefire' }] });
    const solo = await A.ok('party:create', { name: 'Yalnız', account: { username: 'yalniz', password: PW }, faction: null });
    await A.ok('party:link', { links: [{ factionId: k.faction.id, profileIds: [solo.profile.id] }] });
    await A.ok('party:update', { factionId: k.faction.id, patch: { name: 'Zümrüt Örgütü 2', color: '#155e75' } });
    await A.op('history:undo');
    await A.op('history:redo');
    await barrier();
    for (const v of [D, O]) {
      assert.equal(v.msgs.filter((m) => m.event === 'patch' || m.event === 'state').length, 0, `hicbir yama gitmemeli: ${raw(v).slice(0, 300)}`);
      for (const word of [...SECRET, '#155e75', k.faction.id, k.profile.id, k2.profile.id, hid.id, k.group.id]) assert.equal(raw(v).includes(word), false, word);
    }
    // gordugu ikonun yeni rengi gider; ordunun adi, kimligi ve elle boyanan sayisi gitmez
    const seen = (await A.ok('item:create', { item: { type: 'marker', layerId: lay.id, geometry: pt(36, 34), title: 'Görünen', factionId: k.faction.id, icon: { color: '#155e75' }, visibility: { mode: 'public' } } })).item;
    await barrier();
    clear();
    await A.ok('party:update', { factionId: k.faction.id, patch: { color: '#4338ca' } });
    await barrier();
    for (const v of [D, O]) {
      const patches = v.msgs.filter((m) => m.event === 'patch');
      assert.equal(patches.length, 1);
      assert.deepEqual(Object.keys(patches[0].data[0]).sort(), ['items', 'rev']);
      assert.deepEqual(patches[0].data[0].items.upsert.map((i) => [i.id, i.icon.color, i.updatedAt]), [[seen.id, '#4338ca', seen.updatedAt]]);
      for (const word of ['factionId', 'visibility', 'Zümrüt', k.faction.id]) assert.equal(raw(v).includes(word), false, word);
    }
    // kendi tarafinin renk ve ad degisikligi: delege yalniz kendi profilini alir
    clear();
    await A.ok('party:update', { factionId: guney.faction.id, patch: { name: 'Güney 2', color: '#14b8a6' } });
    await barrier();
    const st = D.msgs.filter((m) => m.event === 'state');
    assert.equal(st.length, 1);
    assert.deepEqual([st[0].data[0].me.displayName, st[0].data[0].me.color, st[0].data[0].profiles.length], ['Güney 2', '#14b8a6', 1]);
    for (const key of ['factions', 'relations', 'unitTypes', 'battles', 'balance']) assert.equal(key in st[0].data[0], false, key);
    assert.equal(O.msgs.filter((m) => m.event === 'patch' || m.event === 'state').length, 0);
    assert.equal(raw(D).includes('Zümrüt'), false);
    // lejant acikca istenince yalniz ad ve renk gider; kapaninca kalkar
    clear();
    await A.ok('party:legend', { factionId: k.faction.id, on: true });
    await A.ok('party:legend', { factionId: k.faction.id, on: false });
    await barrier();
    for (const v of [D, O]) {
      const p = v.msgs.filter((m) => m.event === 'patch').map((m) => m.data[0]);
      assert.deepEqual(p.map((y) => Object.keys(y).sort()), [['palette', 'rev'], ['palette', 'rev']]);
      assert.deepEqual([p[0].palette.upsert.map((e) => e.name), p[1].palette.remove.length], [['Zümrüt Örgütü 2'], 1]);
      assert.equal(raw(v).includes(k.faction.id), false);
      assert.equal(raw(v).includes('tagId'), false);
    }
    // delegenin ve gozlemcinin islemi reddedilir
    for (const v of [D, O]) {
      for (const kind of PARTY_KINDS) {
        const r = await v.op(kind, { name: 'X', account: { username: 'x1', password: PW }, faction: {}, factionId: guney.faction.id, patch: { color: '#111111' } });
        assert.equal(r.ok, false);
        assert.match(r.error, /Kriz Masası/);
      }
    }
    // Kriz Masasina giden yama ve gunluk: tek yama, sifre yok
    assert.equal(JSON.stringify(A.msgs).includes(PW), false);
    assert.equal(JSON.stringify(srv.db.get(c.sessionId)).includes(PW), false);
  });
});

test('E10: kayit noktasina ve yedege donus tarafindan ayrilan giris sayisini dondurur; ayrilan yoksa yanit bugunku gibi bos', () => {
  const x = scene();
  const a = x.create('Kuzey');
  x.act('snapshot:create', { name: 'once' });
  const b = x.act('party:create', { name: 'İst', account: { username: 'ist', password: PW }, faction: { id: a.faction.id } }).data.profile;
  x.create('Güney');
  x.create('Basın', { faction: null });
  assert.deepEqual(x.act('snapshot:restore', { id: x.s.snapshots[0].id }).data, { unlinked: 2 }, 'ist ve guney');
  assert.ok(x.prof(b.id), 'giris durur, bag duser');
  assert.deepEqual(x.act('snapshot:restore', { id: x.s.snapshots[0].id }).data, {});
  const data = structuredClone({ ...x.s.snapshots[0].data, factions: [] });
  const r = x.act('backup:restore', { id: '20261124-101010-001' }, { ctx: { backup: { id: '20261124-101010-001', createdAt: 1, data } } });
  assert.deepEqual(r.data, { unlinked: 1 });
});

test('gunluk: var olan tarafa giris eklemek "giris ekledi" diye yazar (fields: signIn); yeni tarafta alan yok', () => {
  const x = scene();
  const { res, data } = x.act('party:create', { name: 'Kuzey', account: { username: 'kuzey', password: PW }, faction: {} });
  assert.equal('fields' in res.log, false);
  const j = x.act('party:create', { name: 'İst', account: { username: 'ist', password: PW }, faction: { id: data.faction.id } }).res;
  assert.deepEqual([j.log.fields, j.log.title], [['signIn'], 'Kuzey: İst']);
  const src = fs.readFileSync(new URL('../../public/js/panels/log.js', import.meta.url), 'utf8');
  assert.match(src, /action === 'party:create' && [^\n]*includes\('signIn'\)\) return \['giriş ekledi', 'added a sign-in'\]/);
});

test('canli E1: ikinci girisin soketine giden yamada sayi tahmini, aciklama bos; kaynak giris ve ucuncu taraf hicbir sey almaz', async () => {
  await live(async ({ post, connect }) => {
    const c = await post('/api/sessions', { name: 'Taraf', adminUsername: 'masa', adminPassword: 'gizli1234' });
    const A = await connect(c.token);
    const kuzey = await A.ok('party:create', { name: 'Kuzey', account: { username: 'kuzey', password: PW }, faction: {} });
    const guney = await A.ok('party:create', { name: 'Güney', account: { username: 'guney', password: PW }, faction: {} });
    const lay = (await A.ok('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } })).layer;
    const u = (await A.ok('unitType:create', { unitType: { name: 'Tank', category: 'tank' } })).unitType;
    const it = (await A.ok('item:create', { item: { type: 'marker', layerId: lay.id, geometry: pt(), title: 'Birlik', description: 'GIZLI NOT', factionId: kuzey.faction.id,
      forces: [{ typeId: u.id, count: 137 }], visibility: { mode: 'admin' } } })).item;
    await A.ok('intel:reveal', { itemId: it.id, factionId: guney.faction.id });
    const b = await A.ok('party:create', { name: 'İst', account: { username: 'ist', password: PW }, faction: { id: guney.faction.id } });
    const sock = {};
    for (const n of ['kuzey', 'guney', 'ist']) sock[n] = await connect((await post('/api/login', { code: c.code, username: n, password: PW })).token);
    await bariyer(A);
    for (const n of Object.keys(sock)) { await bariyer(sock[n]); sock[n].msgs.length = 0; }
    assert.deepEqual(await A.ok('party:joinVisibility', { from: guney.profile.id, to: b.profile.id }), { plain: 0, intel: 1, notes: 0 });
    await bariyer(A);
    for (const n of Object.keys(sock)) await bariyer(sock[n]);
    const sent = (n) => sock[n].msgs.filter((m) => m.event === 'patch' || m.event === 'state');
    assert.equal(sent('kuzey').length + sent('guney').length, 0);
    const raw = JSON.stringify(sent('ist'));
    const got = sent('ist').flatMap((m) => (m.event === 'patch' ? (m.data[0].items ? m.data[0].items.upsert : []) : m.data[0].items));
    assert.deepEqual(got.map((i) => [i.id, i.description, i.forcesView[0].approx]), [[it.id, '', true]]);
    assert.notEqual(got[0].forcesView[0].count, 137);
    for (const word of ['GIZLI NOT', guney.profile.id, kuzey.profile.id, kuzey.faction.id, 'allowedProfiles', 'intel']) assert.equal(raw.includes(word), false, word);
    // v26 kapanis: gercek sayi tek basina bir sayi olarak gorunur; zaman damgasi ya da rastgele kimlik icindeki "137" sayilmaz
    // (tam kosuda bir kez boyle dustu, 40 tekrarda yeniden uretilemedi)
    assert.equal(/(?<![\w.])137(?![\w.])/.test(raw), false, '137');
  });
});

test('canli: yeni girisin ozeti eszamansiz yolda uretilir; delege hesabi olan taraf hemen girer; ayni reqId ayni anda iki kez gelse tek taraf', async () => {
  const real = crypto.scryptSync;
  let sync = 0;
  crypto.scryptSync = (...a) => { sync++; return real(...a); };
  try {
    await live(async ({ srv, post, connect }) => {
      const c = await post('/api/sessions', { name: 'Taraf', adminUsername: 'masa', adminPassword: 'gizli1234' });
      const A = await connect(c.token);
      A.msgs.length = 0;
      sync = 0;
      const op = { reqId: 'ayni-anda-001', name: 'Kuzey', color: '#2563eb', account: { username: 'kuzey', password: PW }, faction: {} };
      const [r1, r2] = await Promise.all([A.op('party:create', op), A.op('party:create', op)]);
      assert.equal(sync, 0, 'hashPasswordSync ana is parcacigini tutmamali');
      assert.deepEqual([r1.ok, r2.ok], [true, true]);
      assert.equal(r1.data.profile.id, r2.data.profile.id);
      assert.equal([r1, r2].filter((r) => r.data.replay).length, 1);
      const s = srv.db.get(c.sessionId);
      assert.deepEqual([s.factions.length, s.profiles.length], [1, 2]);
      await bariyer(A);
      assert.equal(A.msgs.filter((m) => m.event === 'patch' && m.data[0].log && m.data[0].log[0].action === 'party:create').length, 1, 'tek yama, tek gunluk satiri');
      const login = await post('/api/login', { code: c.code, username: 'kuzey', password: PW });
      assert.ok(login.token);
      const D = await connect(login.token);
      assert.equal(D.msgs[0].data[0].me.displayName, 'Kuzey');
    });
  } finally {
    crypto.scryptSync = real;
  }
});

test('canli disk: sifre oturum dosyasinda, gecmis dosyasinda ve gunlukte yok; kapanip acilinca dosya bayt bayt ayni', async () => {
  const dataDir = fs.mkdtempSync(path.join(process.env.NOMOS_TEST_TMP || os.tmpdir(), 'nomos-v24-taraf-disk-'));
  const files = () => {
    const out = {};
    const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out[path.relative(dataDir, p)] = fs.readFileSync(p, 'utf8'); } };
    walk(dataDir);
    return out;
  };
  let sid = '';
  let code = '';
  try {
    await live(async ({ post, connect }) => {
      const c = await post('/api/sessions', { name: 'Taraf', adminUsername: 'masa', adminPassword: 'gizli1234' });
      sid = c.sessionId;
      code = c.code;
      const A = await connect(c.token);
      const k = await A.ok('party:create', { reqId: 'disk-istek-01', name: 'Kuzey', color: '#2563eb', account: { username: 'kuzey', password: PW }, faction: {} });
      await A.ok('party:update', { factionId: k.faction.id, patch: { color: '#14b8a6' } });
    }, { dataDir, keep: true });
    const first = files();
    const session = Object.keys(first).find((f) => f.includes(sid) && !f.includes('history'));
    assert.ok(session, Object.keys(first).join(', '));
    for (const [name, text] of Object.entries(first)) {
      assert.equal(text.includes(PW), false, `${name} sifre tasiyor`);
      assert.equal(text.includes('disk-istek-01'), false, `${name} istek kimligi tasiyor`);
    }
    // ikinci acilis: komite yuklenir (kod sorgusu), hicbir islem yapilmaz, kapanir
    await live(async ({ srv, base }) => {
      await fetch(`${base}/api/sessions/lookup?code=${code}`).catch(() => null);
      assert.ok(await kosulBekle(() => !!srv.db.get(sid)));
      assert.equal(srv.db.get(sid).factions[0].color, '#14b8a6');
    }, { dataDir, keep: true });
    const second = files();
    assert.equal(second[session], first[session], 'acilista hicbir sey yazilmaz');
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
