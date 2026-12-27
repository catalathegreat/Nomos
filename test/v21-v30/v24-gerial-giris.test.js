// v24 geri al, giris ucu (kullanici istegi 25 Kasim 2026: "Rengi ya da adı geri alınca delegenin girişi de otomatik dönsün").
// Kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Islemler gercek kurallardan (server/ops.js, server/undo.js) gecer;
// canli testler gecici veri klasoruyle 127.0.0.1 port 0'da acilir. Sozlesme docs/SPEC-v24.md bolum 2, kapanis
// docs/denetim/v24-2026-11-24/gerial-giris.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { io as ioc } from 'socket.io-client';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';
import { captureState, buildFullState } from '../../server/realtime.js';
import { createHistory, captureHistory, HISTORY_KINDS } from '../../server/undo.js';
import { startServer } from '../../server/index.js';
import { filterStateFor } from '../../shared/visibility.js';
import { partyCards, recolorCounts, recolorStepBytes } from '../../shared/party.js';
import { undoSignBytes } from '../../shared/move.js';
import { publicProfile } from '../../shared/schema.js';
import { bariyer } from '../yardimcilar/bekle.js';

const ROOT = new URL('..', import.meta.url);
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'girisSekmesi_000000001';
const TAB2 = 'girisSekmesi_000000002';
const PW = 'Cok-Gizli-Sifre-9173';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const ser = (v) => JSON.stringify(v);

// realtime.js op akisinin aynisi; reload(): sunucunun kapanip acilmasi (oturum ve gecmis diskten)
function scene({ limits = {} } = {}) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  const admin2 = makeProfile({ username: 'masa2', displayName: 'İkinci Masa', role: 'admin', passHash: HASH });
  let s = newSessionData({ name: 'Taraf', admin });
  s.profiles.push(admin2);
  let history = createHistory(limits);
  let clock = 1_000_000;
  let n = 0;
  const tabOf = (by) => (by.id === admin2.id ? TAB2 : TAB);
  const act = (kind, payload = {}, { by = admin, ctx = {}, wait = 5000 } = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, by, { kind, ...payload }, { passHash: HASH, ...ctx });
    const recorded = history.record(s, { profile: by, tab: tabOf(by), op: { kind, ...payload }, res, before, now: (clock += wait) });
    return { res, recorded, data: res.data };
  };
  const hist = (dir, { by = admin } = {}) => {
    const out = act(`history:${dir}`, {}, { by, ctx: { history: history.forTab(s, by, tabOf(by)) } });
    return { ...out.data.history, changed: out.res.changed, kick: out.res.kick, log: out.res.log };
  };
  const create = (name, o = {}) => act('party:create', {
    name, color: '#2563eb', account: { username: `gizlikullanici${++n}`, password: PW }, faction: {}, ...o,
  }).data;
  const x = {
    get s() { return s; },
    get history() { return history; },
    admin, admin2, desk2: { by: admin2 }, act, hist, create,
    closed: null,
    mk: (extra = {}) => act('item:create', { item: { type: 'marker', layerId: x.closed.id, geometry: pt(), icon: { color: '#2563eb' }, ...extra } }).data.item,
    fac: (id) => s.factions.find((f) => f.id === id) || null,
    prof: (id) => s.profiles.find((p) => p.id === id) || null,
    // girisin gorunen hali: [ad, Ingilizce ad, renk]
    pair: (id) => { const p = s.profiles.find((q) => q.id === id); return p ? [p.displayName, p.displayNameEn, p.color] : null; },
    see: (id) => filterStateFor(buildFullState(s), s.profiles.find((p) => p.id === id)),
    info: () => history.info(s, admin, TAB),
    text: () => history.dump(s).text,
    reload(edit = (d) => d, log = () => {}) {
      const doc = edit(JSON.parse(history.dump(s).text));
      const next = JSON.parse(ser(s));
      upgradeSession(next, () => {});
      s = next;
      history = createHistory({ ...limits, load: () => doc, log });
    },
  };
  x.closed = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  return x;
}
const second = (x, f, name = 'İstihbarat', username = 'ist') => x.act('party:create', {
  name: '', account: { username, password: PW, displayName: name }, faction: { id: f.id },
}).data.profile;
const whys = (h) => h.skipped.map((k) => `${k.kind}|${k.name}|${k.why}`);

// ---------------------------------------------------------------- 1. donus

test('renk: geri al ordu, ikon ve girisi birlikte dondurur, ileri al yeniden uygular; "geri donmedi" yazmaz', () => {
  const x = scene();
  const a = x.create('Kuzey');
  const b = second(x, a.faction);
  const far = x.create('Güney', { color: '#f97316' });
  x.mk({ factionId: a.faction.id });
  const was = ser(x.s.profiles);
  x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
  const now = ser(x.s.profiles);
  const u = x.hist('undo');
  assert.equal(ser(x.s.profiles), was, 'girisler bayt bayt eski hali');
  assert.deepEqual([x.fac(a.faction.id).color, x.s.items[0].icon.color], ['#2563eb', '#2563eb']);
  assert.deepEqual([u.left, u.skippedCount, u.kick.length], [undefined, 0, 0]);
  assert.deepEqual([...u.changed.profiles].sort(), [a.profile.id, b.id].sort(), 'yama yalniz degisen girisleri tasir');
  assert.equal(partyCards(x.s)[0].accounts.some((y) => y.colorDiffers), false, 'Esitle satiri cikmaz');
  const r = x.hist('redo');
  assert.equal(ser(x.s.profiles), now);
  assert.deepEqual([r.left, r.skippedCount, r.changed.profiles.size], [undefined, 0, 2]);
  x.hist('undo');
  assert.equal(ser(x.s.profiles), was);
  assert.equal(x.pair(far.profile.id)[2], '#f97316');
});

test('ad: geri al girisin adini iki dilde dondurur; adi zaten farkli olan giris hic degismez', () => {
  const x = scene();
  const a = x.create('Kuzey', { account: { username: 'kuzey', password: PW, displayNameEn: 'North' } });
  const b = second(x, a.faction);
  const was = ser(x.s.profiles);
  x.act('party:update', { factionId: a.faction.id, patch: { name: 'Kuzey Federasyonu' }, profileIds: [a.profile.id] });
  assert.deepEqual(x.pair(a.profile.id).slice(0, 2), ['Kuzey Federasyonu', '']);
  const u = x.hist('undo');
  assert.deepEqual(x.pair(a.profile.id).slice(0, 2), ['Kuzey', 'North']);
  assert.equal(ser(x.s.profiles), was);
  assert.deepEqual([u.left, [...u.changed.profiles]], [undefined, [a.profile.id]]);
  x.hist('redo');
  assert.deepEqual(x.pair(a.profile.id).slice(0, 2), ['Kuzey Federasyonu', '']);
  assert.equal(x.pair(b.id)[0], 'İstihbarat');
});

test('ad ve renk ayni adimda; kutusu isaretsiz giris (profileIds bos) hic yazilmaz ve "geri donmedi" de yazmaz', () => {
  const x = scene();
  const a = x.create('Kuzey');
  const was = ser(x.s.profiles);
  x.act('party:update', { factionId: a.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
  assert.deepEqual(x.pair(a.profile.id), ['Yeni', '', '#14b8a6']);
  x.hist('undo');
  assert.equal(ser(x.s.profiles), was);
  x.hist('redo');
  assert.deepEqual(x.pair(a.profile.id), ['Yeni', '', '#14b8a6']);
  x.hist('undo');
  // ordunun yeni adi girisin hep tasidigi ad: bu adim girise dokunmadi, geride kalan da yok
  x.act('faction:update', { id: a.faction.id, patch: { name: 'Baska' } });
  x.act('party:update', { factionId: a.faction.id, profileIds: [], patch: { name: 'Kuzey' } });
  const u = x.hist('undo');
  assert.equal(x.fac(a.faction.id).name, 'Baska');
  assert.equal(u.left, undefined, 'bu adimin yazmadigi giris geride kalmis sayilmaz');
  assert.equal(x.pair(a.profile.id)[0], 'Kuzey');
});

test('rengi baska bicimde yazilmis giris (buyuk harf, saydamlikli) geri alinca yazildigi gibi doner', () => {
  for (const raw of ['#2563EB', '#2563eb80']) {
    const x = scene();
    const a = x.create('Kuzey');
    x.act('profile:update', { id: a.profile.id, patch: { color: raw } });
    x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
    x.reload();
    assert.equal(x.hist('undo').skippedCount, 0, raw);
    assert.equal(x.pair(a.profile.id)[2], raw);
    assert.equal(x.hist('redo').skippedCount, 0, raw);
    assert.equal(x.pair(a.profile.id)[2], '#14b8a6');
  }
  // renk alani hic olmayan (elle yazilmis) giris: Esitle geri alininca alan yine yok
  const z = scene();
  const c = z.create('Kuzey');
  z.s.profiles = z.s.profiles.map((p) => { if (p.id !== c.profile.id) return p; const { color, ...rest } = p; return rest; });
  const was = ser(z.s.profiles);
  z.act('party:update', { factionId: c.faction.id, profileIds: [c.profile.id], patch: { color: '#2563eb' } });
  z.reload();
  z.hist('undo');
  assert.equal(ser(z.s.profiles), was);
  // ayni renk baska bicimde yeniden yazildiysa degismis sayilmaz
  const y = scene();
  const b = y.create('Kuzey');
  y.act('party:update', { factionId: b.faction.id, patch: { color: '#14b8a6' } });
  y.act('profile:update', { id: b.profile.id, patch: { color: '#14B8A6' } });
  assert.equal(y.hist('undo').skippedCount, 0);
  assert.equal(y.pair(b.profile.id)[2], '#2563eb');
});

// ---------------------------------------------------------------- 2. cakisma

test('cakisma: arada ayarlardan degisen alan atlanir ve bildirimde yazar; oteki alan ve adimin kalani doner', () => {
  const x = scene();
  const a = x.create('Kuzey');
  x.mk({ factionId: a.faction.id });
  x.act('party:update', { factionId: a.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
  x.act('profile:update', { id: a.profile.id, patch: { displayName: 'Elle Ad' } }, x.desk2);
  let u = x.hist('undo');
  assert.deepEqual(x.pair(a.profile.id), ['Elle Ad', '', '#2563eb'], 'renk doner, elle verilen ad kalir');
  assert.deepEqual([x.fac(a.faction.id).name, x.fac(a.faction.id).color, x.s.items[0].icon.color], ['Kuzey', '#2563eb', '#2563eb']);
  assert.deepEqual([u.skippedCount, whys(u), u.left], [1, ['profiles|Girişin adı: Elle Ad|changed'], undefined]);
  assert.equal(u.skipped[0].nameEn, 'Sign-in name: Elle Ad');
  const r = x.hist('redo');
  assert.deepEqual(x.pair(a.profile.id), ['Elle Ad', '', '#14b8a6'], 'atlanan alan ileri almada da yok');
  assert.equal(r.skippedCount, 0);

  const y = scene();
  const b = y.create('Kuzey');
  y.act('party:update', { factionId: b.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
  y.act('profile:update', { id: b.profile.id, patch: { color: '#111111' } }, y.desk2);
  u = y.hist('undo');
  assert.deepEqual(y.pair(b.profile.id), ['Kuzey', '', '#111111']);
  assert.deepEqual(whys(u), ['profiles|Girişin rengi: Yeni|changed']);
  // Ingilizce ad da adin parcasidir: arada yazildiysa ad tumuyle kalir
  const z = scene();
  const c = z.create('Kuzey');
  z.act('party:update', { factionId: c.faction.id, patch: { name: 'Yeni' } });
  z.act('profile:update', { id: c.profile.id, patch: { displayNameEn: 'New' } }, z.desk2);
  u = z.hist('undo');
  assert.deepEqual([z.pair(c.profile.id).slice(0, 2), z.fac(c.faction.id).name, u.skippedCount], [['Yeni', 'New'], 'Kuzey', 1]);
  // ileri alma ayni kural
  const w = scene();
  const d = w.create('Kuzey');
  w.act('party:update', { factionId: d.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
  w.hist('undo');
  w.act('profile:update', { id: d.profile.id, patch: { displayName: 'Arada' } }, w.desk2);
  const rr = w.hist('redo');
  assert.deepEqual([w.pair(d.profile.id), whys(rr)], [['Arada', '', '#14b8a6'], ['profiles|Girişin adı: Arada|changed']]);
});

test('giris silinmis, ayrilmis, baska orduya baglanmis ya da Kriz Masasi yapilmissa o girise dokunulmaz; otekiler doner', () => {
  const unlink = (x, f, p) => x.act('faction:update', { id: f.id, patch: { links: { remove: { profiles: [p.id] } } } }, x.desk2);
  const link = (x, g, p) => x.act('party:link', { links: [{ factionId: g.id, profileIds: [p.id] }] }, x.desk2);
  const cases = {
    silindi: [(x, f, p) => x.act('profile:delete', { id: p.id }, x.desk2), 'signInGone'],
    ayrildi: [unlink, 'signInLeft'],
    tasindi: [(x, f, p, g) => { unlink(x, f, p); link(x, g, p); }, 'signInLeft'],
    ortak: [(x, f, p, g) => link(x, g, p), 'signInMoved'],
    masa: [(x, f, p) => x.act('profile:update', { id: p.id, patch: { role: 'admin' } }, x.desk2), 'signInStaff'],
  };
  for (const [name, [change, why]] of Object.entries(cases)) {
    for (const dir of ['undo', 'redo']) {
      const at = `${name} ${dir}`;
      const x = scene();
      const a = x.create('Kuzey');
      const twin = second(x, a.faction, 'Kuzey', 'ikiz');
      const g = x.create('Güney', { color: '#f97316' });
      x.act('party:update', { factionId: a.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
      if (dir === 'redo') x.hist('undo');
      change(x, a.faction, a.profile, g.faction);
      const was = ser(x.prof(a.profile.id));
      const h = x.hist(dir);
      const want = dir === 'undo' ? ['Kuzey', '', '#2563eb'] : ['Yeni', '', '#14b8a6'];
      assert.equal(ser(x.prof(a.profile.id)), was, `${at}: dokunulmaz`);
      assert.deepEqual(x.pair(twin.id), want, `${at}: oteki giris`);
      assert.deepEqual([x.fac(a.faction.id).name, x.fac(a.faction.id).color], [want[0], want[2]], `${at}: ordu`);
      const who = why === 'signInGone' ? 'Giriş' : `Giriş: ${dir === 'undo' ? 'Yeni' : 'Kuzey'}`;
      assert.deepEqual([h.skippedCount, whys(h)], [1, [`profiles|${who}|${why}`]], at);
      assert.deepEqual([...h.changed.profiles], [twin.id], at);
      // atlanan giris adimdan duser: ters yon de ona dokunmaz
      assert.equal(x.hist(dir === 'undo' ? 'redo' : 'undo').skippedCount, 0, at);
      assert.equal(ser(x.prof(a.profile.id)), was, `${at} donus`);
    }
  }
});

test('koalisyon girisi: hamle sirasinda zaten ortak olan giris doner', () => {
  const x = scene();
  const a = x.create('Kuzey');
  const b = x.create('Güney', { color: '#f97316' });
  x.act('party:link', { links: [{ factionId: b.faction.id, profileIds: [a.profile.id] }] });
  x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
  x.reload();
  const u = x.hist('undo');
  assert.deepEqual([u.skippedCount, x.pair(a.profile.id)[2]], [0, '#2563eb']);
});

test('ordu kaydi atlanirsa girisler de oldugu gibi kalir; tek neden bildirilir', () => {
  const x = scene();
  const a = x.create('Kuzey');
  x.act('party:update', { factionId: a.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
  x.act('faction:update', { id: a.faction.id, patch: { color: '#facc15' } }, x.desk2);
  const was = ser(x.s);
  const u = x.hist('undo');
  assert.equal(ser(x.s), was);
  assert.deepEqual([u.dropped, u.skippedCount, u.skipped[0].kind], [true, 1, 'factions']);
  // girisin kendisi de arada degisse ya da silinse bildirim yine tektir
  for (const change of [
    (z, p) => z.act('profile:update', { id: p.id, patch: { color: '#111111' } }, z.desk2),
    (z, p) => z.act('profile:delete', { id: p.id }, z.desk2),
  ]) {
    const z = scene();
    const c = z.create('Kuzey');
    z.act('party:update', { factionId: c.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
    change(z, c.profile);
    z.act('faction:update', { id: c.faction.id, patch: { color: '#facc15' } }, z.desk2);
    const h = z.hist('undo');
    assert.deepEqual([h.dropped, h.skippedCount, h.skipped[0].kind], [true, 1, 'factions']);
  }
  // lejanta hic yazilmamis ad (S-1 D3): ordu kalir, giris de kalir
  const y = scene();
  const b = y.create('Gizli Ad');
  y.act('party:update', { factionId: b.faction.id, patch: { name: 'Acik Ad' } });
  y.act('party:legend', { factionId: b.faction.id, on: true }, y.desk2);
  assert.equal(y.hist('undo').skipped[0].why, 'widened');
  assert.equal(y.pair(b.profile.id)[0], 'Acik Ad');
});

// S-1, KUL-1: hamleden sonra eklenen ya da baglanan giris adimda yoktur; geride kaldiysa bildirim bugunku cumleyi yazar
test('hamleden sonra eklenen giris geri almada kalir ve bildirimde yazar; her geri almada ve yeniden acilista da', () => {
  const x = scene();
  const a = x.create('Kuzey');
  x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
  const n = second(x, a.faction, 'Ek', 'ek');
  second(x, a.faction, '', 'adas'); // adi ordunun adi: ad degismedi, bildirim yalniz rengi soyler
  for (const again of [false, true]) {
    if (again) x.reload();
    const u = x.hist('undo');
    assert.deepEqual([u.left, u.skippedCount, u.dropped], [{ color: 2 }, 0, false], String(again));
    assert.deepEqual([x.pair(a.profile.id)[2], x.pair(n.id)[2]], ['#2563eb', '#14b8a6']);
    assert.equal(partyCards(x.s)[0].accounts.filter((y) => y.colorDiffers).length, 2, 'bildirim ve Esitle satiri birlikte');
    if (again) x.reload();
    assert.equal(x.hist('redo').left, undefined, 'ileri alinca geride kalan yok');
  }
  // kutuda olmayan ad: girissiz ordunun ilk girisi hamleden sonra aciliyor
  const y = scene();
  const b = y.create('Bati', { account: null });
  y.act('party:update', { factionId: b.faction.id, patch: { name: 'Garp', color: '#9333ea' } });
  const only = y.act('party:create', { name: '', account: { username: 'garp', password: PW, displayNameEn: 'West' }, faction: { id: b.faction.id } }).data.profile;
  assert.deepEqual(y.pair(only.id), ['Garp', 'West', '#9333ea']);
  assert.deepEqual(y.hist('undo').left, { name: 'Garp', nameEn: 'West', color: 1 });
  assert.deepEqual(y.pair(only.id), ['Garp', 'West', '#9333ea'], 'girise dokunulmaz');
  // kartta birden cok giris: ad satirinin Esitle'si yoktur, bildirim ayarlari soyler
  const z = scene();
  const c = z.create('Kuzey');
  z.act('party:update', { factionId: c.faction.id, patch: { name: 'Yeni' } });
  second(z, c.faction, '', 'ek');
  assert.deepEqual(z.hist('undo').left, { name: 'Yeni', byHand: true });
  assert.equal(z.pair(c.profile.id)[0], 'Kuzey');
  // ileri almada geride kalan: geri alindiktan sonra eklenen giris
  const w = scene();
  const d = w.create('Kuzey');
  w.act('party:update', { factionId: d.faction.id, patch: { color: '#14b8a6' } });
  w.hist('undo');
  second(w, d.faction, 'Ek', 'ek');
  assert.deepEqual(w.hist('redo').left, { color: 1, ahead: true });
});

test('hamlede yer almamis giris elle ayni ada ya da renge getirilmisse, atlanan ya da karti baska ordu olan giris "geri donmedi" sayilmaz', () => {
  const x = scene();
  const g = x.create('Güney', { color: '#f97316' });
  const a = x.create('Kuzey');
  const odd = second(x, a.faction, 'Elle', 'elle');
  x.act('profile:update', { id: odd.id, patch: { color: '#111111' } });
  const solo = x.create('Yalniz', { faction: null });
  x.act('party:update', { factionId: a.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
  x.act('profile:update', { id: odd.id, patch: { displayName: 'Yeni', color: '#14b8a6' } }, x.desk2);
  // karti Güney olan, sonradan baglanan giris
  x.act('profile:update', { id: g.profile.id, patch: { displayName: 'Yeni', color: '#14b8a6' } }, x.desk2);
  x.act('party:link', { links: [{ factionId: a.faction.id, profileIds: [g.profile.id] }] }, x.desk2);
  for (const again of [false, true]) {
    if (again) x.reload();
    assert.equal(x.hist('undo').left, undefined, String(again));
    assert.deepEqual([x.pair(odd.id), x.pair(a.profile.id)], [['Yeni', '', '#14b8a6'], ['Kuzey', '', '#2563eb']]);
    assert.equal(x.hist('redo').left, undefined);
  }
  // sonradan baglanan giris ayni renkteyse sayilir, farkli renkteyse sayilmaz
  x.act('party:link', { links: [{ factionId: a.faction.id, profileIds: [solo.profile.id] }] }, x.desk2);
  assert.equal(x.hist('undo').left, undefined);
  x.hist('redo');
  x.act('profile:update', { id: solo.profile.id, patch: { color: '#14B8A6' } }, x.desk2);
  assert.deepEqual(x.hist('undo').left, { color: 1 });

  // bu hamlede atlanan giris yalniz atlananlarda yazar
  const y = scene();
  const b = y.create('Kuzey');
  const h = y.create('Güney', { color: '#f97316' });
  y.act('party:update', { factionId: b.faction.id, patch: { color: '#14b8a6' } });
  y.act('party:link', { links: [{ factionId: h.faction.id, profileIds: [b.profile.id] }] }, y.desk2);
  const u = y.hist('undo');
  assert.deepEqual([u.left, whys(u)], [undefined, ['profiles|Giriş: Kuzey|signInMoved']]);
});

// KUL-2: giris zaten geri alinacak hale getirilmisse catisma degildir; adimda kalir, ileri alma da onu tasir
test('giris arada elle hedef hale getirilmisse atlanmaz ve bildirilmez; ileri al girisi de tasir', () => {
  for (const patch of [{ color: '#2563EB' }, { displayName: 'Kuzey' }, { displayName: 'Kuzey', color: '#2563eb' }]) {
    const x = scene();
    const a = x.create('Kuzey');
    x.act('party:update', { factionId: a.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
    x.act('profile:update', { id: a.profile.id, patch }, x.desk2);
    const u = x.hist('undo');
    assert.deepEqual([u.skippedCount, u.left], [0, undefined], ser(patch));
    assert.deepEqual(x.pair(a.profile.id), ['Kuzey', '', patch.color || '#2563eb'], 'elle yazilan bicim kalir');
    if (patch.displayName && patch.color) assert.equal(u.changed.profiles.size, 0, 'yazilmayan girise yama yok');
    const r = x.hist('redo');
    assert.deepEqual([r.skippedCount, r.left, x.pair(a.profile.id)], [0, undefined, ['Yeni', '', '#14b8a6']]);
    assert.equal(partyCards(x.s)[0].accounts.some((y) => y.colorDiffers), false);
  }
  // ileri almada da
  const y = scene();
  const b = y.create('Kuzey');
  y.act('party:update', { factionId: b.faction.id, patch: { color: '#14b8a6' } });
  y.hist('undo');
  y.act('profile:update', { id: b.profile.id, patch: { color: '#14b8a6' } }, y.desk2);
  assert.equal(y.hist('redo').skippedCount, 0);
  y.hist('undo');
  assert.equal(y.pair(b.profile.id)[2], '#2563eb');
  // yalniz giris adimi dusmez: istenen hal zaten var
  const z = scene();
  const c = z.create('Kuzey');
  z.act('profile:update', { id: c.profile.id, patch: { color: '#000000' } });
  z.act('party:update', { factionId: c.faction.id, profileIds: [c.profile.id], patch: { color: '#2563eb' } });
  z.act('profile:update', { id: c.profile.id, patch: { color: '#000000' } }, z.desk2);
  const e = z.hist('undo');
  assert.deepEqual([e.dropped, e.skippedCount, e.changed.profiles.size], [false, 0, 0]);
  z.hist('redo');
  assert.equal(z.pair(c.profile.id)[2], '#2563eb');
  // Ingilizce ad da hedefte olmali; degilse catisma
  const w = scene();
  const d = w.create('Kuzey', { account: { username: 'kuzey', password: PW, displayNameEn: 'North' } });
  w.act('party:update', { factionId: d.faction.id, patch: { name: 'Yeni' } });
  w.act('profile:update', { id: d.profile.id, patch: { displayName: 'Kuzey' } }, w.desk2);
  assert.equal(w.hist('undo').skippedCount, 1);
});

// KUL-3, KUL-4: silinen girisler tek satirda sayiyla; atlanan girisin adi iki dilde
test('bildirim: silinen girisler tek satirda toplanir; atlanan girisin adi kartta gorunen iki dilli addir', () => {
  for (const [n, patch, want] of [
    [3, { color: '#14b8a6' }, { name: 'Giriş', nameEn: 'Sign-in', why: 'signInGone', count: 3 }],
    [1, { color: '#14b8a6' }, { name: 'Giriş', nameEn: 'Sign-in', why: 'signInGone', count: 1 }],
    [1, { name: 'Yeni' }, { name: 'Giriş', nameEn: 'Sign-in', why: 'signInGone', count: 1 }],
    [3, { name: 'Yeni' }, { name: 'Giriş', nameEn: 'Sign-in', why: 'signInGone', count: 3 }],
    // ad ve renk ayri kayittir, sayi giris basina birdir
    [3, { name: 'Yeni', color: '#14b8a6' }, { name: 'Giriş', nameEn: 'Sign-in', why: 'signInGone', count: 3 }],
  ]) {
    const x = scene();
    const a = x.create('Kuzey');
    const gone = [a.profile, second(x, a.faction, 'Kuzey', 'iki'), second(x, a.faction, 'Kuzey', 'uc')].slice(0, n);
    x.act('party:update', { factionId: a.faction.id, patch });
    for (const p of gone) x.act('profile:delete', { id: p.id }, x.desk2);
    const u = x.hist('undo');
    assert.deepEqual([u.skippedCount, u.skipped], [1, [{ kind: 'profiles', ...want }]]);
  }
  const x = scene();
  const a = x.create('Kuzey', { account: { username: 'kuzey', password: PW, displayNameEn: 'North' } });
  const only = second(x, a.faction, 'Yalniz Turkce', 'tr');
  const en = second(x, a.faction, 'Gecici', 'en');
  x.act('profile:update', { id: en.id, patch: { displayName: '', displayNameEn: 'English Only' } });
  x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
  for (const p of [a.profile, only, en]) x.act('profile:update', { id: p.id, patch: { color: '#111111' } }, x.desk2);
  const u = x.hist('undo');
  assert.deepEqual(u.skipped.map((k) => [k.name, k.nameEn, 'count' in k]), [
    ['Girişin rengi: Kuzey', 'Sign-in color: North', false],
    ['Girişin rengi: Yalniz Turkce', 'Sign-in color: Yalniz Turkce', false],
    ['Girişin rengi: English Only', 'Sign-in color: English Only', false],
  ]);
});

// ---------------------------------------------------------------- 3. yalniz giris (Esitle)

test('Esitle (profileIds) geri alinir ve ileri alinir; adimin alanlari giris oldugunu soyler', () => {
  const x = scene();
  const a = x.create('Kuzey');
  const b = second(x, a.faction);
  x.act('profile:update', { id: a.profile.id, patch: { color: '#000000' } });
  x.act('profile:update', { id: b.id, patch: { color: '#111111' } });
  const steps = x.info().undo;
  const eq = x.act('party:update', { factionId: a.faction.id, profileIds: [a.profile.id], patch: { color: '#2563eb' } });
  assert.equal(eq.recorded.queued, true);
  assert.deepEqual([x.info().undo, x.info().undoStep.fields, x.info().undoStep.title], [steps + 1, ['signIn', 'color'], 'Kuzey']);
  assert.deepEqual(eq.res.log.fields, ['signIn', 'color'], 'gunluk satiri da');
  const u = x.hist('undo');
  assert.deepEqual([x.pair(a.profile.id)[2], u.applied, u.dropped, u.skippedCount, u.left], ['#000000', 1, false, 0, undefined]);
  assert.deepEqual(u.log.of.fields, ['signIn', 'color']);
  assert.deepEqual([[...u.changed.profiles], u.changed.factions.size], [[a.profile.id], 0]);
  x.hist('redo');
  assert.equal(x.pair(a.profile.id)[2], '#2563eb');
  // iki giris birden; alanlar gercekten degisen
  const was = ser(x.s.profiles);
  x.act('party:update', { factionId: a.faction.id, profileIds: [a.profile.id, b.id], patch: { name: 'Kuzey', color: '#2563eb' } });
  assert.deepEqual([x.pair(b.id), x.info().undoStep.fields], [['Kuzey', '', '#2563eb'], ['signIn', 'name', 'color']]);
  x.hist('undo');
  assert.equal(ser(x.s.profiles), was);
  x.act('party:update', { factionId: a.faction.id, profileIds: [a.profile.id, b.id], patch: { name: 'Kuzey' } });
  assert.deepEqual(x.info().undoStep.fields, ['signIn', 'name']);
  // ordu da degisiyorsa etiket tarafin etiketidir
  x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
  assert.deepEqual(x.info().undoStep.fields, ['color']);
  // hicbir sey degismiyorsa adim da yok
  const n = x.info().undo;
  assert.equal(x.act('party:update', { factionId: a.faction.id, profileIds: [a.profile.id], patch: { color: '#14b8a6' } }).recorded, null);
  assert.equal(x.info().undo, n);
});

test('Esitle adimi: giris arada degistiyse adim duser ve oturum degismez', () => {
  const x = scene();
  const a = x.create('Kuzey');
  x.act('profile:update', { id: a.profile.id, patch: { displayName: 'Elle' } });
  x.act('party:update', { factionId: a.faction.id, profileIds: [a.profile.id], patch: { name: 'Kuzey' } });
  x.act('profile:update', { id: a.profile.id, patch: { displayName: 'Sonra' } }, x.desk2);
  const was = ser(x.s);
  const u = x.hist('undo');
  assert.equal(ser(x.s), was);
  assert.deepEqual([u.dropped, u.applied, whys(u)], [true, 0, ['profiles|Girişin adı: Sonra|changed']]);
});

test('profil islemleri ve baglama geri alma sinifini korur', () => {
  for (const k of ['profile:create', 'profile:update', 'profile:delete', 'party:create']) assert.equal(HISTORY_KINDS[k], 'no', k);
  const x = scene();
  const a = x.create('Kuzey');
  const b = x.create('Ada', { faction: null });
  const n = x.info().undo;
  x.act('profile:update', { id: a.profile.id, patch: { displayName: 'X', color: '#111111' } });
  assert.equal(x.info().undo, n);
  const was = ser(x.s.profiles);
  x.act('party:link', { links: [{ factionId: a.faction.id, profileIds: [b.profile.id] }] });
  x.act('faction:update', { id: a.faction.id, patch: { description: 'not' } });
  x.act('party:update', { factionId: a.faction.id, patch: { name: 'Kuzey 2' } });
  assert.deepEqual(x.history.steps(x.s).filter((st) => 'signs' in st).map((st) => st.kind), ['party:update'], 'giris alani yalniz bu islemde');
  x.hist('undo');
  x.hist('undo');
  x.hist('undo');
  assert.equal(ser(x.s.profiles), was);
});

// ---------------------------------------------------------------- 4. sir ve yetki

// Nesne agacindaki butun anahtarlar, metinler ve nesneler
function walk(v, out = { keys: new Set(), texts: [], objs: new Set() }) {
  if (typeof v === 'string') out.texts.push(v);
  if (v && typeof v === 'object' && !out.objs.has(v)) {
    out.objs.add(v);
    if (v instanceof Set || v instanceof Map) for (const y of v) walk(y, out);
    else for (const k of Object.keys(v)) { out.keys.add(k); walk(v[k], out); }
  }
  return out;
}

test('sir: sifre ozeti, kullanici adi, rol, yetki, kabine ve profil nesnesi adima, dosyaya, yanita ve yamaya girmez', () => {
  const x = scene();
  const kabine = x.act('group:create', { group: { name: 'Yakut Kabinesi' } }).data.group;
  const a = x.create('Kuzey', { account: { username: 'gizlikullanici_kuzey', password: PW, canEdit: true, groupIds: [kabine.id] } });
  const seen = [];
  const note = () => seen.push(...x.s.profiles);
  note();
  x.act('party:update', { factionId: a.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
  note();
  x.act('profile:update', { id: a.profile.id, patch: { color: '#000000' } });
  x.act('party:update', { factionId: a.faction.id, profileIds: [a.profile.id], patch: { color: '#14b8a6' } });
  note();
  const answers = [x.hist('undo')];
  note();
  let doc = x.text();
  const check = (where) => {
    const steps = x.history.steps(x.s).filter((st) => st.kind === 'party:update');
    assert.equal(steps.length, 2, where);
    const mem = walk(steps);
    for (const p of [...seen, ...x.s.profiles]) assert.equal(mem.objs.has(p), false, `${where}: profil nesnesi bellekte`);
    for (const k of ['passHash', 'username', 'role', 'canEdit', 'groupIds', 'homeView']) assert.equal(mem.keys.has(k), false, `${where}: ${k}`);
    for (const word of [HASH, PW, 'gizlikullanici_kuzey', kabine.id, 'passHash', 'username', 'canEdit', 'groupIds', '"role"']) {
      assert.equal(doc.includes(word), false, `${where}: dosyada ${word}`);
      assert.equal(mem.texts.some((v) => v.includes(word)), false, `${where}: bellekte ${word}`);
      assert.equal(ser(answers.map((h) => ({ ...h, changed: 0 }))).includes(word), false, `${where}: yanitta ${word}`);
    }
    for (const st of steps) {
      assert.ok(st.signs.length, where);
      for (const e of st.signs) {
        assert.ok(['displayName', 'color'].includes(e.field), e.field);
        assert.deepEqual(Object.keys(e).filter((k) => !['id', 'field', 'before', 'after', 'en', 'with'].includes(k)), [], where);
      }
    }
  };
  check('geri');
  answers.push(x.hist('redo'));
  doc = x.text();
  check('ileri');
  x.reload();
  x.info();
  check('yeniden acilis');
});

test('yetki: geri al rolu, yetkiyi, kabineyi, sifreyi, kullanici adini geri getirmez; oteki delege hicbir sey ogrenmez', () => {
  const x = scene();
  const kabine = x.act('group:create', { group: { name: 'K' } }).data.group;
  const a = x.create('Kuzey', { account: { username: 'kuzey', password: PW, canEdit: true, groupIds: [kabine.id] } });
  const g = x.create('Güney', { color: '#f97316' });
  x.mk({ visibility: { mode: 'custom', allowedProfiles: [], allowedGroups: [kabine.id] } });
  x.act('party:update', { factionId: a.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
  x.act('profile:update', { id: a.profile.id, patch: { role: 'observer', canEdit: false, groupIds: [], username: 'kuzey2', password: 'Baska-Sifre-11' } }, { ctx: { passHash: 'scrypt$yeni' } });
  const look = () => { const { session, ...rest } = x.see(g.profile.id); return ser(rest); };
  const other = look();
  const was = x.prof(a.profile.id);
  assert.equal(x.hist('undo').skippedCount, 0);
  assert.deepEqual(x.prof(a.profile.id), { ...was, displayName: 'Kuzey', color: '#2563eb' });
  assert.equal(x.see(a.profile.id).items.length, 0);
  assert.equal(look(), other);
  assert.equal(look().includes('Kuzey'), false);
});

// ---------------------------------------------------------------- 5. sira, birlesme, kalicilik

test('birlesen adimlar ve oteki masanin adimi: girisli adim yutulmaz, sira bozulmaz', () => {
  const x = scene();
  const a = x.create('Kuzey');
  const g = x.create('Güney', { color: '#f97316' });
  const n = x.info().undo;
  const quick = { wait: 100 };
  x.act('faction:update', { id: a.faction.id, patch: { description: 'a' } });
  x.act('faction:update', { id: a.faction.id, patch: { description: 'ab' } }, quick);
  x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } }, quick);
  x.act('party:update', { factionId: a.faction.id, patch: { color: '#facc15' } }, quick);
  x.act('faction:update', { id: a.faction.id, patch: { description: 'abc' } }, quick);
  x.act('faction:update', { id: a.faction.id, patch: { description: 'abcd' } }, quick);
  assert.equal(x.info().undo, n + 4);
  x.act('party:update', { factionId: g.faction.id, patch: { name: 'Güney 2', color: '#111111' } }, x.desk2);
  x.hist('undo');
  x.hist('undo');
  assert.deepEqual([x.pair(a.profile.id)[2], x.fac(a.faction.id).description], ['#14b8a6', 'ab']);
  x.hist('undo');
  assert.equal(x.pair(a.profile.id)[2], '#2563eb');
  assert.deepEqual(x.pair(g.profile.id), ['Güney 2', '', '#111111'], 'oteki masanin adimi durur');
  x.hist('undo', x.desk2);
  assert.deepEqual(x.pair(g.profile.id), ['Güney', '', '#f97316']);
  for (let i = 0; i < 3; i++) x.hist('redo');
  assert.equal(x.pair(a.profile.id)[2], '#facc15');
  // oteki masa ayni tarafi boyadi: kok catisir, hicbir sey ezilmez
  x.act('party:update', { factionId: a.faction.id, patch: { color: '#abcdef' } }, x.desk2);
  x.hist('undo');
  const u = x.hist('undo');
  assert.deepEqual([u.dropped, x.pair(a.profile.id)[2]], [true, '#abcdef']);
});

test('kalici: sunucu kapanip acilinca geri al ve ileri al girisi de dondurur; yalniz giris adimi da', () => {
  const x = scene();
  const a = x.create('Kuzey', { account: { username: 'kuzey', password: PW, displayNameEn: 'North' } });
  const was = ser(x.s.profiles);
  x.act('party:update', { factionId: a.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
  const mid = ser(x.s.profiles);
  x.act('profile:update', { id: a.profile.id, patch: { color: '#000000' } });
  const dark = ser(x.s.profiles);
  x.act('party:update', { factionId: a.faction.id, profileIds: [a.profile.id], patch: { color: '#14b8a6' } });
  assert.equal(ser(x.s.profiles), mid);
  // yalniz giris adimi dosyada hicbir orduya esit olmayan yer tutucu tasir (eski surum bos adimda gecmisi bozuk sayardi)
  const stand = JSON.parse(x.text()).queues.flatMap((q) => [...q.undo, ...q.redo]).flatMap((st) => st.ents).filter((e) => e.stand);
  const bare0 = { id: a.faction.id };
  assert.deepEqual(stand, [{ coll: 'factions', id: a.faction.id, before: bare0, after: bare0, stand: true }]);
  x.reload();
  assert.equal(x.info().undoStep.fields.join(), 'signIn,color');
  x.hist('undo');
  assert.equal(ser(x.s.profiles), dark);
  x.reload();
  x.hist('redo');
  assert.equal(ser(x.s.profiles), mid);
  x.hist('undo');
  x.act('profile:update', { id: a.profile.id, patch: { color: '#14b8a6' } });
  const u = x.hist('undo');
  assert.equal(u.skippedCount, 0);
  assert.equal(ser(x.s.profiles), was);
  x.reload();
  x.hist('redo');
  assert.equal(ser(x.s.profiles), mid);
});

test('kayit noktasina ve yedege donus siralari temizler; girisin bugunku adi kalir', () => {
  const x = scene();
  const a = x.create('Kuzey');
  x.act('snapshot:create', { name: 'once' });
  x.act('party:update', { factionId: a.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
  x.act('snapshot:restore', { id: x.s.snapshots[0].id });
  assert.equal(x.info().undo, 0);
  assert.equal(x.pair(a.profile.id)[0], 'Yeni');
  x.act('party:update', { factionId: a.faction.id, profileIds: [a.profile.id], patch: { name: 'Kuzey' } });
  assert.equal(x.info().undo, 1);
  const data = structuredClone(x.s.snapshots[0].data);
  x.act('backup:restore', { id: '20261124-101010-001' }, { ctx: { backup: { id: '20261124-101010-001', createdAt: 1, data } } });
  assert.equal(x.info().undo, 0);
});

test('kurcalanmis gecmis: giris alani yalniz ad ve renk olabilir; bozuk bicim gecmisi reddeder, profile hicbir sey yazilmaz', () => {
  const build = () => {
    const x = scene();
    const a = x.create('Kuzey');
    x.act('party:update', { factionId: a.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
    return [x, a];
  };
  const bad = [
    ([e]) => { e.field = 'passHash'; },
    ([e]) => { e.field = 'role'; },
    ([e]) => { e.before = { role: 'admin' }; },
    ([e]) => { e.before = 'x'.repeat(121); },
    ([e]) => { e.before = ''; },
    ([e]) => { e.id = 5; },
    ([e]) => { e.en = ['a']; },
    ([e]) => { e.with = [5]; },
    ([, c]) => { c.before = 'kirmizi'; },
    (list) => { list.push(null); },
    (list, st) => { st.signs = {}; },
  ];
  for (const change of bad) {
    const [x] = build();
    const was = ser(x.s);
    let line = '';
    x.reload((doc) => { const st = doc.queues[0].undo.at(-1); change(st.signs, st); return doc; }, (m) => { line = m; });
    assert.equal(x.info().undo, 0, String(change));
    assert.match(line, /geri alma geçmişi okunamadı/);
    assert.equal(ser(x.s), was);
  }
  // bilinmeyen alan atilir: profile hic ulasmaz
  const [y, b] = build();
  y.reload((doc) => { Object.assign(doc.queues[0].undo.at(-1).signs[0], { passHash: 'kotu', role: 'admin' }); return doc; });
  y.hist('undo');
  assert.deepEqual([y.pair(b.profile.id), y.prof(b.profile.id).role, y.prof(b.profile.id).passHash], [['Kuzey', '', '#2563eb'], 'delegate', HASH]);
  assert.equal(walk(y.history.steps(y.s)).keys.has('passHash'), false);
  // giris alani yalniz party:update adiminda okunur
  const [z, c] = build();
  z.act('faction:update', { id: c.faction.id, patch: { description: 'not' } });
  z.reload((doc) => { const list = doc.queues[0].undo; list.at(-1).signs = [{ id: c.profile.id, field: 'displayName', before: 'Kotu', after: 'Yeni' }]; return doc; });
  z.hist('undo');
  assert.equal(z.pair(c.profile.id)[0], 'Yeni');
});

// S-3: yazilan her giris kaydi okunabilir; bicimi bozuk (elle duzenlenmis) renk adima bos girer
test('kayitli girisin rengi bozuk bicimdeyse Esitle adimi gecmisi bozmaz; geri alinca renk alani bosalir', () => {
  for (const raw of ['red', 'rgb(1,2,3)', '#12', ' #2563eb ', '#123456789', 7, null]) {
    const x = scene();
    const a = x.create('Kuzey');
    x.act('layer:create', { layer: { name: 'Once', visibility: { mode: 'public' } } });
    x.s.profiles = x.s.profiles.map((p) => (p.id === a.profile.id ? { ...p, color: raw } : p));
    x.act('party:update', { factionId: a.faction.id, profileIds: [a.profile.id], patch: { color: '#2563eb' } });
    const n = x.info().undo;
    x.reload(undefined, assert.fail);
    assert.equal(x.info().undo, n, String(raw));
    assert.equal(x.hist('undo').skippedCount, 0);
    assert.equal('color' in x.prof(a.profile.id), false);
    x.reload(undefined, assert.fail);
    assert.equal(x.hist('redo').skippedCount, 0);
    assert.equal(x.pair(a.profile.id)[2], '#2563eb');
  }
  // okuma kuralina uymayan kayit hic yazilmaz (okunamayan kullanici adi uzunlugunda ad): gecmis saglam, giris geride kalir
  const y = scene();
  const b = y.create('Kuzey');
  const long = 'u'.repeat(200);
  y.s.profiles = y.s.profiles.map((p) => (p.id === b.profile.id ? { ...p, displayName: long } : p));
  y.act('party:update', { factionId: b.faction.id, profileIds: [b.profile.id], patch: { name: 'Yeni', color: '#14b8a6' } });
  assert.deepEqual(y.history.steps(y.s).at(-1).signs.map((e) => e.field), ['color']);
  y.reload(undefined, assert.fail);
  y.hist('undo');
  assert.deepEqual(y.pair(b.profile.id), ['Yeni', '', '#2563eb']);
  y.s.profiles = y.s.profiles.map((p) => (p.id === b.profile.id ? { ...p, displayName: long } : p));
  y.act('party:update', { factionId: b.faction.id, profileIds: [b.profile.id], patch: { name: 'Son' } });
  y.reload(undefined, assert.fail);
  assert.deepEqual(y.hist('undo').left, { name: 'Son' }, 'yazilamayan kayit geride kalan olarak bildirilir');
});

test('hamlede yer almayan girislerin listesi (rest) yalniz kimlik tasir, dosyada dogrulanir', () => {
  const build = () => {
    const x = scene();
    const a = x.create('Kuzey');
    const odd = second(x, a.faction, 'Elle', 'elle');
    x.act('profile:update', { id: odd.id, patch: { color: '#111111' } });
    x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
    return [x, odd];
  };
  const [x, odd] = build();
  assert.deepEqual(x.history.steps(x.s).at(-1).rest, [odd.id]);
  x.act('party:update', { factionId: x.s.factions[0].id, profileIds: [odd.id], patch: { color: '#14b8a6' } });
  assert.equal('rest' in x.history.steps(x.s).at(-1), false, 'yalniz giris adiminda gerekmez');
  for (const bad of ['x', [5], {}]) {
    const [y] = build();
    let line = '';
    y.reload((doc) => { doc.queues[0].undo.at(-1).rest = bad; return doc; }, (m) => { line = m; });
    assert.equal(y.info().undo, 0);
    assert.match(line, /geri alma geçmişi okunamadı/);
  }
});

// ---------------------------------------------------------------- 6. surumler

const bare = (doc) => { for (const q of doc.queues) for (const l of [q.undo, q.redo]) for (const st of l) delete st.signs; return doc; };

test('eski surumun yazdigi adim (giris alani yok): giris donmez, bugunku "geri donmedi, Esitle" bildirimi aynen kalir', () => {
  const x = scene();
  const a = x.create('Kuzey Cumhuriyeti');
  x.act('party:update', { factionId: a.faction.id, patch: { name: 'Kuzey Federasyonu' } });
  x.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
  x.reload(bare);
  assert.deepEqual(x.hist('undo').left, { color: 1 });
  assert.deepEqual(x.hist('undo').left, { name: 'Kuzey Federasyonu' });
  assert.deepEqual(x.pair(a.profile.id), ['Kuzey Federasyonu', '', '#14b8a6']);
  assert.equal(x.hist('redo').left, undefined);
  // ordusu geri gelen ama girisi silinen taraf: bugunku bildirim
  x.act('faction:delete', { id: a.faction.id });
  x.act('profile:delete', { id: a.profile.id });
  assert.deepEqual(x.hist('undo').left, { signIns: 1 });
});

// d3eb2f8'in undo.js'i oldugu gibi, gecici bir modulde (paketten kosulurken git yoksa atlanir)
async function oldUndo(t) {
  let src;
  try {
    src = execFileSync('git', ['show', 'd3eb2f8:server/undo.js'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    t.skip('git gecmisi yok');
    return null;
  }
  const dir = fs.mkdtempSync(path.join(process.env.NOMOS_TEST_TMP || os.tmpdir(), 'nomos-v24-undo-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'undo-eski.mjs');
  fs.writeFileSync(file, src.replaceAll("from '../../shared/", `from '${new URL('shared/', ROOT).href}`).replaceAll("from '../yardimcilar/", `from '${new URL('server/', ROOT).href}`));
  return import(pathToFileURL(file).href);
}
const runOn = (s, h, tab) => (dir) => {
  const admin = s.profiles[0];
  return applyOp(s, admin, { kind: `history:${dir}` }, { history: h.forTab(s, admin, tab) }).data.history;
};

test('eski surum (d3eb2f8) yeni gecmis dosyasini acar: komite ve oteki adimlar saglam, yalniz giris donmez', async (t) => {
  const old = await oldUndo(t);
  if (!old) return;
  const x = scene();
  const a = x.create('Kuzey');
  const odd = second(x, a.faction, 'Elle', 'elle');
  x.act('profile:update', { id: odd.id, patch: { color: '#111111' } });
  x.act('party:update', { factionId: a.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
  x.act('profile:update', { id: a.profile.id, patch: { color: '#000000' } });
  x.act('party:update', { factionId: a.faction.id, profileIds: [a.profile.id], patch: { color: '#14b8a6' } });
  assert.equal(x.text().includes(`"rest":["${odd.id}"]`), true, 'eski surumun bilmedigi iki alan da dosyada');
  x.act('layer:create', { layer: { name: 'Son', visibility: { mode: 'public' } } });
  const doc = JSON.parse(x.text());
  const s = JSON.parse(ser(x.s));
  const logs = [];
  const log = (m) => logs.push(m);
  const h = old.createHistory({ load: () => structuredClone(doc), log });
  const run = runOn(s, h, TAB);
  assert.equal(h.info(s, s.profiles[0], TAB).undo, x.info().undo, 'hicbir adim dusmez, gecmis bozuk sayilmaz');
  assert.equal(run('undo').applied, 1);
  // yalniz giris tasiyan adim: eski surum "geri alinamadi" der, hicbir sey yazmaz ve adimi siradan cikarir
  const was = ser(s);
  const eq = run('undo');
  assert.deepEqual([eq.dropped, eq.applied, eq.skippedCount], [true, 0, 1]);
  assert.equal(ser(s), was, 'eski surum yer tutucuyu oturuma yazmaz');
  // ordulu adim: ordu doner, giris kalir, eski bildirim cikar
  const u = run('undo');
  assert.deepEqual([u.applied, u.left], [1, { name: 'Yeni', color: 1 }]);
  assert.deepEqual([s.factions[0].name, s.factions[0].color, s.profiles.find((p) => p.id === a.profile.id).color], ['Kuzey', '#2563eb', '#14b8a6']);
  // eski surumun yeniden yazdigi dosyayi yeni surum acar
  const back = JSON.parse(h.dump(s).text);
  const n = createHistory({ load: () => structuredClone(back), log });
  assert.equal(n.info(s, s.profiles[0], TAB).redo, 2);
  assert.equal(runOn(s, n, TAB)('redo').applied, 1);
  assert.deepEqual([s.factions[0].name, s.factions[0].color], ['Yeni', '#14b8a6']);
  assert.deepEqual(logs, []);
});

test('eski surum yalniz giris adimini kullanmadan yeniden yazarsa yeni surum onu zararsiz dusurur; siranin kalani calisir', async (t) => {
  const old = await oldUndo(t);
  if (!old) return;
  const x = scene();
  const a = x.create('Kuzey');
  x.act('faction:update', { id: a.faction.id, patch: { description: 'not' } });
  x.act('profile:update', { id: a.profile.id, patch: { color: '#000000' } });
  x.act('party:update', { factionId: a.faction.id, profileIds: [a.profile.id], patch: { color: '#2563eb' } });
  const doc = JSON.parse(x.text());
  const s = JSON.parse(ser(x.s));
  const tab = 'baskaSekme_00000000001';
  const h = old.createHistory({ load: () => structuredClone(doc), log: assert.fail });
  h.info(s, s.profiles[0], tab); // sekme degisti: sira devralinir, dosya yeniden yazilir
  const back = JSON.parse(h.dump(s).text);
  assert.equal(ser(back).includes('"signs"') || ser(back).includes('"rest"'), false);
  const n = createHistory({ load: () => structuredClone(back), log: assert.fail });
  assert.equal(n.info(s, s.profiles[0], tab).undo, x.info().undo);
  const was = ser(s);
  const one = runOn(s, n, tab)('undo');
  assert.deepEqual([one.dropped, one.applied], [true, 0]);
  assert.equal(ser(s), was);
  assert.equal(runOn(s, n, tab)('undo').applied, 1);
  assert.equal(s.factions[0].description || '', '');
});

// ---------------------------------------------------------------- 7. bayt tavani

test('bayt: giris kaydinin boyu iki adi, Ingilizce adin iki ucunu ve oteki ordularin kimliklerini sayar', () => {
  const e = { id: 'abcd', field: 'displayName', before: 'Kuzey', after: 'Yeni' };
  const base = undoSignBytes(e);
  assert.equal(base, 160 + (4 + 9) * 2);
  assert.equal(undoSignBytes({ ...e, en: ['North', ''] }), base + 10);
  assert.equal(undoSignBytes({ ...e, en: ['', 'New'] }), base + 6);
  assert.equal(undoSignBytes({ ...e, with: ['x', 'y'] }), base + 80);
  assert.equal(undoSignBytes({ id: 'abcd', field: 'color', before: '#2563eb', after: '#14b8a6' }), 160 + 8);
});

test('bayt: renk adiminin tahmini girisleri de sayar ve sunucuyla birebir; uyari yalniz gercekten sigmayacaksa', () => {
  for (const [signs, tone] of [[0, '#2563eb'], [1, '#2563eb'], [3, '#2563eb'], [40, '#2563eb'], [3, '#000000'], [3, '#64748b'], [3, '#ffffff']]) {
    for (const legend of [false, true]) {
      const x = scene();
      const a = x.create('Kuzey', { legend, color: tone, ...(signs ? {} : { account: null }) });
      for (let i = 1; i < signs; i++) second(x, a.faction, i % 3 ? `Giriş ${i}` : 'Kuzey', `es${i}`);
      const odd = second(x, a.faction, 'Boyalı', 'boyali');
      x.act('profile:update', { id: odd.id, patch: { color: '#123456' } });
      const upper = second(x, a.faction, 'Büyük', 'buyuk');
      x.act('profile:update', { id: upper.id, patch: { color: tone.toUpperCase() } });
      // renk alani olmayan ya da bozuk eski kayit gri gorunur: gri ordunun rengini izler, otekini izlemez
      const bare = [second(x, a.faction, 'Renksiz', 'renksiz'), second(x, a.faction, 'Bozuk', 'bozuk')];
      x.s.profiles = x.s.profiles.map((p) => { const { color, ...rest } = p; return p.id === bare[0].id ? rest : p.id === bare[1].id ? { ...rest, color: 'red' } : p; });
      const g = x.create('Güney', { color: '#f97316' });
      const coal = second(x, g.faction, 'Ortak', 'ortak');
      x.act('profile:update', { id: coal.id, patch: { color: tone } });
      const away = x.create('Batı', { color: tone });
      const nomad = second(x, a.faction, 'Gezgin', 'gezgin');
      x.act('profile:update', { id: nomad.id, patch: { color: '#f97316' } });
      x.act('party:link', { links: [{ factionId: a.faction.id, profileIds: [coal.id] }, { factionId: g.faction.id, profileIds: [upper.id, nomad.id] }] });
      for (let i = 0; i < 3; i++) x.mk({ factionId: a.faction.id });
      // istemci masa durumunu gorur: acik profiller
      const seen = { ...buildFullState(x.s), profiles: x.s.profiles.map(publicProfile) };
      const est = recolorStepBytes(seen, a.faction.id);
      assert.equal(est, recolorStepBytes(x.s, a.faction.id));
      for (const [cap, key] of [[est, 'queued'], [est - 1, 'tooBig']]) {
        const y = scene({ limits: { stepMaxBytes: cap } });
        Object.assign(y.s, structuredClone(x.s));
        const out = y.act('party:update', { factionId: a.faction.id, patch: { color: '#14b8a6' } });
        assert.equal(out.recorded[key], true, `${signs} ${tone} ${legend} ${key}`);
        assert.equal(y.pair(away.profile.id)[2], tone);
        for (const p of bare) assert.equal(y.pair(p.id)[2] === '#14b8a6', tone === '#64748b');
        if (key === 'queued') assert.equal(y.history.steps(y.s).at(-1).bytes, est);
      }
      // evi baska ordu olan giris bu ordunun rengini izlemez, tahmine de girmez
      const est3 = recolorStepBytes(x.s, g.faction.id);
      for (const [cap, key] of [[est3, 'queued'], [est3 - 1, 'tooBig']]) {
        const y = scene({ limits: { stepMaxBytes: cap } });
        Object.assign(y.s, structuredClone(x.s));
        assert.equal(y.act('party:update', { factionId: g.faction.id, patch: { color: '#14b8a6' } }).recorded[key], true, `Güney ${key}`);
      }
    }
  }
  const x = scene();
  const a = x.create('Kuzey');
  const est = recolorStepBytes(x.s, a.faction.id);
  const two = second(x, a.faction, 'İki', 'iki');
  const est2 = recolorStepBytes(x.s, a.faction.id);
  assert.ok(est2 > est + 100, 'giris basina gercek bir pay');
  x.act('profile:update', { id: two.id, patch: { color: '#000000' } });
  assert.ok(recolorStepBytes(x.s, a.faction.id) < est2 - 100, 'izlemeyen giris yalniz kimligiyle sayilir');
  assert.equal(recolorCounts(x.s, a.faction.id).tooBig, false);
});

test('bayt: girisli adim geri, ileri ve yeniden yuklemede ayni boyu tutar; atlanan alan adimdan da duser', () => {
  const x = scene();
  const a = x.create('Kuzey', { account: { username: 'kuzey', password: PW, displayNameEn: 'North' } });
  const base = x.history.stats(x.s).bytes;
  x.act('party:update', { factionId: a.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
  const one = x.history.stats(x.s).bytes;
  assert.ok(one > base);
  x.hist('undo');
  x.hist('redo');
  assert.equal(x.history.stats(x.s).bytes, one);
  x.reload();
  x.info();
  assert.equal(x.history.stats(x.s).bytes, one);
  x.act('profile:update', { id: a.profile.id, patch: { displayName: 'Elle' } });
  x.hist('undo');
  assert.ok(x.history.stats(x.s).bytes < one);
});

// ---------------------------------------------------------------- 8. canli

async function live(fn, { dataDir = fs.mkdtempSync(path.join(process.env.NOMOS_TEST_TMP || os.tmpdir(), 'nomos-v24-giris-')), keep = false } = {}) {
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, mediaSweepMs: 0 });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, body) => (await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ser(body) })).json();
  const connect = (token, tab = TAB) => new Promise((resolve, reject) => {
    const sock = ioc(base, { auth: { token, tab }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    socks.push(sock);
    const c = { sock, msgs: [], gone: false };
    sock.onAny((event, ...data) => c.msgs.push({ event, data }));
    sock.on('disconnect', () => { c.gone = true; });
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    c.ok = async (kind, payload) => { const r = await c.op(kind, payload); assert.equal(r.ok, true, `${kind}: ${r.error}`); return r.data; };
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
  });
  try {
    return await fn({ srv, base, post, connect, dataDir });
  } finally {
    for (const k of socks) k.disconnect();
    await srv.close();
    if (!keep) fs.rmSync(dataDir, { recursive: true, force: true });
  }
}
// Diske kayit ve cevrimici bilgisi sunucunun kendi zamanlayicisiyla gelir ({ session: { savedAt } }, { online }); geri alma
// isleminin yayini degildir, sayima girmez (aksam-delege 2.3, v14-bulten-sabit ile ayni kural). Yukte onceki islemin
// gecikmeli kaydi bariyerden sonra Kriz Masasina dusebiliyordu (v28 birlesimi, tam npm test: 2 !== 1).
const zamanlayici = (d) => d && typeof d === 'object' && Object.keys(d).every((k) => k === 'online'
  || (k === 'session' && d.session && Object.keys(d.session).every((x) => x === 'savedAt' || x === 'saveError')));
const sent = (c) => c.msgs.filter((m) => m.event === 'state' || (m.event === 'patch' && !zamanlayici(m.data[0])));

test('canli: geri al delegenin ekranina eski adi ve rengi yollar, oturumu dusmez; oteki masa public profili alir, oteki delege hicbir sey', async () => {
  await live(async ({ srv, post, connect }) => {
    const c = await post('/api/sessions', { name: 'Taraf', adminUsername: 'masa', adminPassword: 'gizli1234' });
    const A = await connect(c.token);
    await A.ok('profile:create', { username: 'masa2', password: 'gizli12345', role: 'admin', displayName: 'Masa 2' });
    const k = await A.ok('party:create', { name: 'Zümrüt', color: '#2563eb', account: { username: 'zumrut', password: PW }, faction: {} });
    await A.ok('party:create', { name: 'Güney', color: '#f97316', account: { username: 'guney', password: PW }, faction: {} });
    await A.ok('party:create', { name: 'Gözlem', color: '#64748b', account: { username: 'gozlem', password: PW, role: 'observer' }, faction: null });
    const login = async (username, password = PW) => connect((await post('/api/login', { code: c.code, username, password })).token, TAB2);
    const B = await login('masa2', 'gizli12345');
    const D = await login('zumrut');
    const E = await login('guney');
    const O = await login('gozlem');
    const all = [A, B, D, E, O];
    const settle = async () => { for (const v of all) await bariyer(v); };
    await A.ok('party:update', { factionId: k.faction.id, patch: { name: 'Yakut', color: '#14b8a6' } });
    await settle();
    for (const [dir, name, color] of [['undo', 'Zümrüt', '#2563eb'], ['redo', 'Yakut', '#14b8a6'], ['undo', 'Zümrüt', '#2563eb']]) {
      for (const v of all) v.msgs.length = 0;
      const h = (await A.ok(`history:${dir}`)).history;
      assert.deepEqual([h.left, h.skippedCount], [undefined, 0]);
      await settle();
      const st = sent(D);
      assert.deepEqual(st.map((m) => m.event), ['state']);
      assert.deepEqual([st[0].data[0].me.displayName, st[0].data[0].me.color, st[0].data[0].profiles.length], [name, color, 1]);
      for (const key of ['factions', 'relations', 'unitTypes', 'battles', 'balance']) assert.equal(key in st[0].data[0], false, key);
      for (const v of [E, O]) assert.equal(sent(v).length, 0, 'baska delege ve gozlemci hicbir sey almaz');
      const p = sent(B);
      assert.equal(p.length, 1);
      const raw = srv.db.get(c.sessionId).profiles.find((y) => y.id === k.profile.id);
      assert.deepEqual(p[0].data[0].profiles.upsert, [publicProfile(raw)]);
      assert.deepEqual([raw.displayName, raw.color], [name, color]);
      assert.equal(ser([A.msgs, B.msgs, D.msgs, h]).includes(raw.passHash), false);
      assert.equal(ser([D.msgs, E.msgs, O.msgs]).includes(k.faction.id), false);
    }
    assert.equal(all.some((v) => v.gone), false, 'kimsenin oturumu dusmez');
    assert.equal((await D.op('history:undo')).ok, false);
  });
});

test('canli disk: kapanip acilan sunucuda Ctrl+Z girisi de dondurur; gecmis dosyasi sifre, ozet ve kullanici adi tasimaz', async () => {
  const dataDir = fs.mkdtempSync(path.join(process.env.NOMOS_TEST_TMP || os.tmpdir(), 'nomos-v24-giris-disk-'));
  let c;
  let k;
  try {
    await live(async ({ post, connect }) => {
      c = await post('/api/sessions', { name: 'Taraf', adminUsername: 'masa', adminPassword: 'gizli1234' });
      const A = await connect(c.token);
      k = await A.ok('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'gizlikuzey', password: PW }, faction: {} });
      await A.ok('party:update', { factionId: k.faction.id, patch: { name: 'Yeni', color: '#14b8a6' } });
      await A.ok('profile:update', { id: k.profile.id, patch: { color: '#000000' } });
      await A.ok('party:update', { factionId: k.faction.id, profileIds: [k.profile.id], patch: { color: '#14b8a6' } });
    }, { dataDir, keep: true });
    const text = fs.readFileSync(path.join(dataDir, 'history', `${c.sessionId}.json`), 'utf8');
    assert.ok(text.includes('"signs":['));
    for (const word of [PW, 'scrypt', 'gizlikuzey', 'passHash']) assert.equal(text.includes(word), false, word);
    await live(async ({ srv, post, connect }) => {
      const login = async (username, password) => connect((await post('/api/login', { code: c.code, username, password })).token);
      const A = await login('masa', 'gizli1234');
      const D = await login('gizlikuzey', PW);
      const prof = () => srv.db.get(c.sessionId).profiles.find((p) => p.id === k.profile.id);
      await A.ok('history:undo');
      assert.equal(prof().color, '#000000');
      await A.ok('history:redo');
      await A.ok('history:undo');
      await A.ok('profile:update', { id: k.profile.id, patch: { color: '#14b8a6' } });
      const h = (await A.ok('history:undo')).history;
      assert.deepEqual([h.skippedCount, prof().displayName, prof().color], [0, 'Kuzey', '#2563eb']);
      await bariyer(A);
      await bariyer(D);
      assert.equal(sent(D).at(-1).data[0].me.displayName, 'Kuzey');
    }, { dataDir, keep: true });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
