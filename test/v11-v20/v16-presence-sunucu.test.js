// SPEC-v16 bolum 5 (kol C): kriz ekibinde "kim duzenliyor", sunucu modulu. Kurgusal Model BM kriz haritasi ve masa
// oyunu; zararsiz sunucu kodu. Burada sinananlar (sahte soketler, gercek createStaff ve windowRate): presence:select
// yalniz taze rolu Kriz Masasi olan soketten (BC-1), kimlik kurali (U-16) ve 50 tavani, uzun dizi reddedilmez (K-3),
// ayni secim yeniden yayilmaz, hiz siniri ve pencere sonunda tek yayin, zamanlayici ateslenirken rol ve atilma yeniden
// denetlenir (K-12), leave idempotent (BC-2), profilesChanged rolu duseni temizler (K-5), ready anlik goruntusu, sunum
// ekrani suzgeci (K-11) ve sunumdan donen sokete anlik goruntu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const { createPresence } = await import('../../server/presence.js');
const { createStaff, windowRate } = await import('../../server/staff.js');
const { isAdmin } = await import('../../shared/visibility.js');
const P = await import('../../shared/presence.js');

function world() {
  const session = {
    id: 's1',
    profiles: [{ id: 'p_a', role: 'admin' }, { id: 'p_b', role: 'admin' }, { id: 'p_d', role: 'delegate' }, { id: 'p_o', role: 'observer' }],
    items: [],
  };
  for (let i = 0; i < 80; i++) session.items.push({ id: `item_${String(i).padStart(6, '0')}` });
  const set = new Set();
  let n = 0;
  const sock = (pid, extra = {}) => {
    const s = {
      id: `sock${++n}`, connected: true, data: { sessionId: 's1', profileId: pid, kicked: false, tab: `tab_${n}_000000000000` },
      handlers: new Map(), got: [],
      on(ev, fn) { this.handlers.set(ev, fn); },
      emit(ev, data) { this.got.push([ev, data]); },
      send(ev, payload, ...rest) { const fn = this.handlers.get(ev); if (fn) fn(payload, ...rest); },
      ...extra,
    };
    return s;
  };
  const db = { get: (sid) => (sid === 's1' ? session : null) };
  const socketsOf = (sid) => (sid === 's1' ? set : new Set());
  let clock = 1000000;
  const timers = [];
  const deps = {
    db, socketsOf, isAdmin, windowRate,
    now: () => clock,
    setTimer: (fn, ms) => { const h = { fn, ms, at: clock + ms, done: false }; timers.push(h); return h; },
    clearTimer: (h) => { if (h) h.done = true; },
  };
  const staff = createStaff({ db, socketsOf, isAdmin, log: () => {} });
  const mod = createPresence(staff, deps);
  staff.register(mod);
  // baglanti + tam durum (realtime.js sirasi: connection, sonra socketsOf'a girer, sonra ready)
  const join = (s) => { staff.connection(s); set.add(s); staff.ready(s); return s; };
  const fire = () => {
    const due = timers.filter((h) => !h.done && h.at <= clock);
    for (const h of due) { h.done = true; h.fn(); }
    return due.length;
  };
  return {
    session, set, staff, mod, sock, join, timers, fire, deps,
    tick: (ms) => { clock += ms; },
    ids: (a, b) => session.items.slice(a, b).map((i) => i.id),
  };
}

const updates = (s) => s.got.filter(([ev]) => ev === 'presence:update').map(([, d]) => d);
const presenceEvents = (s) => s.got.filter(([ev]) => String(ev).startsWith('presence:'));

test('createPresence: modul nesnesi doner; connection presence:select baglar', () => {
  const w = world();
  assert.equal(typeof w.mod, 'object');
  assert.ok(w.mod);
  for (const k of ['connection', 'ready', 'leave', 'profilesChanged']) assert.equal(typeof w.mod[k], 'function', k);
  const a = w.sock('p_a');
  w.staff.connection(a);
  assert.equal(typeof a.handlers.get('presence:select'), 'function');
});

test('presence:select: Kriz Masasi secimi oteki Kriz Masasi soketlerine gider; gonderen almaz; anahtar soket kimligi degil', () => {
  const w = world();
  const a = w.join(w.sock('p_a'));
  const b = w.join(w.sock('p_b'));
  const a2 = w.join(w.sock('p_a')); // ayni hesabin oteki sekmesi
  const d = w.join(w.sock('p_d'));
  const o = w.join(w.sock('p_o'));
  a.got.length = 0; b.got.length = 0; a2.got.length = 0;
  a.send('presence:select', { ids: w.ids(0, 2) });
  const ub = updates(b);
  assert.equal(ub.length, 1);
  assert.deepEqual(ub[0].ids, w.ids(0, 2));
  assert.equal(ub[0].profileId, 'p_a');
  assert.deepEqual(Object.keys(ub[0]).sort(), ['ids', 'key', 'profileId'], 'ad gonderilmez');
  assert.equal(typeof ub[0].key, 'string');
  assert.ok(ub[0].key.length >= 8);
  assert.notEqual(ub[0].key, a.id);
  assert.notEqual(ub[0].key, a.data.tab);
  assert.deepEqual(updates(a2), ub, 'ayni hesabin oteki sekmesi de alir');
  assert.equal(updates(a).length, 0, 'gonderen kendi yankisini almaz');
  assert.equal(presenceEvents(d).length, 0, 'delege hicbir presence olayi almaz');
  assert.equal(presenceEvents(o).length, 0, 'gozlemci hicbir presence olayi almaz');
  // anahtar soket basina sabit
  a.send('presence:select', { ids: w.ids(3, 4) });
  assert.equal(updates(b)[1].key, ub[0].key);
  assert.notEqual(updates(b)[1].key, updates(a)[0]?.key);
});

test('BC-1: delege, gozlemci, atilmis ve rolu dusen soketin presence:select olayi sessizce yok sayilir', () => {
  const w = world();
  const a = w.join(w.sock('p_a'));
  const b = w.join(w.sock('p_b'));
  const d = w.join(w.sock('p_d'));
  const o = w.join(w.sock('p_o'));
  a.got.length = 0;
  let acked = 0;
  d.send('presence:select', { ids: w.ids(0, 3) }, () => { acked++; });
  o.send('presence:select', { ids: w.ids(0, 3) });
  assert.equal(presenceEvents(a).length, 0);
  assert.equal(acked, 0, 'ack yok, hata metni yok');
  assert.equal(d.data.presence, undefined, 'delege icin durum bile tutulmaz');
  // atilmis soket
  b.data.kicked = true;
  b.send('presence:select', { ids: w.ids(0, 3) });
  assert.equal(presenceEvents(a).length, 0);
  // socketsOf'a henuz girmemis (tam durumunu almamis) soket
  const early = w.sock('p_b');
  w.staff.connection(early);
  early.send('presence:select', { ids: w.ids(0, 3) });
  assert.equal(presenceEvents(a).length, 0);
  // rolu sonradan dusen soket: taze okunur
  const c = w.join(w.sock('p_b'));
  w.session.profiles[1].role = 'delegate';
  c.send('presence:select', { ids: w.ids(0, 3) });
  assert.equal(presenceEvents(a).length, 0);
});

test('U-16 ve K-3: dize, en cok 64 karakter, oturumda var; ilk 50; uzun dizi reddedilmez, bayat kayit kalmaz', () => {
  const w = world();
  const a = w.join(w.sock('p_a'));
  const b = w.join(w.sock('p_b'));
  b.got.length = 0;
  const id0 = w.ids(0, 1)[0];
  a.send('presence:select', { ids: [id0, id0, 5, null, { id: id0 }, 'x'.repeat(65), 'item_yok000', w.ids(1, 2)[0]] });
  assert.deepEqual(updates(b).pop().ids, [id0, w.ids(1, 2)[0]], 'tekrar, dize olmayan, uzun ve var olmayan atilir');
  // 250 elemanli dizi: ilk 50 gecerli kimlik alinir
  const big = [];
  for (let i = 0; i < 250; i++) big.push(i % 3 === 0 ? `bozuk_${i}` : w.session.items[i % 80].id);
  a.send('presence:select', { ids: big });
  const got = updates(b).pop().ids;
  assert.equal(got.length, P.PRESENCE_IDS_MAX);
  assert.equal(got.length, 50);
  assert.deepEqual(got, P.cleanPresenceIds(big, new Set(w.session.items.map((i) => i.id))));
  // tamamen gecersiz 250 elemanli dizi: kayit bosalir, eski secim kalmaz
  a.send('presence:select', { ids: Array.from({ length: 250 }, (_, i) => `yok_${i}`) });
  assert.deepEqual(updates(b).pop().ids, []);
  // dizi olmayan yuk de bos secim sayilir
  a.send('presence:select', { ids: w.ids(5, 6) });
  a.send('presence:select', 'bozuk');
  assert.deepEqual(updates(b).pop().ids, []);
  a.send('presence:select', { ids: w.ids(5, 6) });
  a.send('presence:select', null);
  assert.deepEqual(updates(b).pop().ids, []);
});

test('ayni secim yeniden yayilmaz; bos -> bos yayilmaz', () => {
  const w = world();
  const a = w.join(w.sock('p_a'));
  const b = w.join(w.sock('p_b'));
  b.got.length = 0;
  a.send('presence:select', { ids: [] });
  assert.equal(updates(b).length, 0, 'hic secmemis soketin bos secimi yayilmaz');
  a.send('presence:select', { ids: w.ids(0, 2) });
  a.send('presence:select', { ids: w.ids(0, 2) });
  assert.equal(updates(b).length, 1);
  a.send('presence:select', { ids: [] });
  a.send('presence:select', { ids: [] });
  assert.equal(updates(b).length, 2);
});

test('hiz siniri: 5 sn\'de 10; asilinca son durum saklanir ve pencere bitince bir kez yayilir', () => {
  const w = world();
  const a = w.join(w.sock('p_a'));
  const b = w.join(w.sock('p_b'));
  b.got.length = 0;
  for (let i = 0; i < 30; i++) { a.send('presence:select', { ids: w.ids(i, i + 1) }); w.tick(10); }
  assert.equal(updates(b).length, P.PRESENCE_RATE_MAX);
  assert.equal(updates(b).length, 10);
  const live = w.timers.filter((h) => !h.done);
  assert.equal(live.length, 1, 'tek zamanlayici');
  assert.ok(live[0].ms > 0 && live[0].ms <= P.PRESENCE_WINDOW_MS, String(live[0].ms));
  w.tick(P.PRESENCE_WINDOW_MS);
  assert.equal(w.fire(), 1);
  assert.equal(updates(b).length, 11);
  assert.deepEqual(updates(b).pop().ids, w.ids(29, 30), 'sondaki secim kaybolmaz');
  // yeni pencere: hemen islenir
  a.send('presence:select', { ids: w.ids(40, 41) });
  assert.deepEqual(updates(b).pop().ids, w.ids(40, 41));
  // ret sayaci ve saat sayaci kullanilmaz
  assert.equal(a.data.rejects, undefined);
  assert.equal(a.data.clock, undefined);
  assert.ok(a.data[P.PRESENCE_RATE_KEY]);
});

test('hiz siniri: pencere dolduktan sonra son durum ilk yayinla aynisiysa zamanlayici bos yayin yapmaz', () => {
  const w = world();
  const a = w.join(w.sock('p_a'));
  const b = w.join(w.sock('p_b'));
  b.got.length = 0;
  for (let i = 0; i < 10; i++) a.send('presence:select', { ids: w.ids(i, i + 1) });
  a.send('presence:select', { ids: w.ids(0, 1) });
  a.send('presence:select', { ids: w.ids(9, 10) }); // en son yayinlanan ile ayni
  w.tick(P.PRESENCE_WINDOW_MS);
  w.fire();
  assert.equal(updates(b).length, 10, 'degismeyen secim yeniden yayilmaz');
});

test('K-12: bekleyen yayin zamanlayicisi ateslenirken rol ve atilma yeniden denetlenir; profilesChanged ve leave zamanlayiciyi siler', () => {
  for (const how of ['rol-kanca', 'rol-kancasiz', 'atilma', 'leave']) {
    const w = world();
    const a = w.join(w.sock('p_a'));
    const b = w.join(w.sock('p_b'));
    for (let i = 0; i < 10; i++) a.send('presence:select', { ids: w.ids(i, i + 1) });
    a.send('presence:select', { ids: w.ids(50, 60) }); // bekletilir
    b.got.length = 0;
    if (how === 'rol-kanca') { w.session.profiles[0].role = 'delegate'; w.staff.profilesChanged('s1'); }
    if (how === 'rol-kancasiz') w.session.profiles[0].role = 'observer';
    if (how === 'atilma') a.data.kicked = true;
    if (how === 'leave') { a.data.kicked = true; w.staff.leave(a); }
    if (how === 'rol-kanca' || how === 'leave') {
      assert.deepEqual(updates(b).map((u) => u.ids), [[]], `${how}: oteki sekme bos secim alir`);
      assert.equal(w.timers.filter((h) => !h.done).length, 0, `${how}: zamanlayici silindi`);
    }
    w.tick(P.PRESENCE_WINDOW_MS);
    w.fire();
    for (const u of updates(b)) assert.deepEqual(u.ids, [], `${how}: bekleyen secim yayilmaz`);
  }
});

test('BC-2: leave ayni soket icin iki kez gelebilir; bos secim bir kez yayilir', () => {
  const w = world();
  const a = w.join(w.sock('p_a'));
  const b = w.join(w.sock('p_b'));
  a.send('presence:select', { ids: w.ids(0, 3) });
  b.got.length = 0;
  a.data.kicked = true;
  w.staff.leave(a); // atma
  w.set.delete(a);
  a.connected = false;
  w.staff.leave(a); // kopma
  assert.deepEqual(updates(b).map((u) => u.ids), [[]]);
  // secimi bos soketin ayrilisi yayin yapmaz
  const c = w.join(w.sock('p_a'));
  b.got.length = 0;
  w.staff.leave(c);
  assert.equal(updates(b).length, 0);
  // durumu hic olmayan (delege) soket
  const d = w.join(w.sock('p_d'));
  assert.doesNotThrow(() => w.staff.leave(d));
});

test('K-5: profilesChanged rolu dusen soketin secimini oteki Kriz Masasinda bosaltir; rolu duran dokunulmaz', () => {
  const w = world();
  const a = w.join(w.sock('p_a'));
  const b = w.join(w.sock('p_b'));
  a.send('presence:select', { ids: w.ids(0, 2) });
  b.send('presence:select', { ids: w.ids(2, 4) });
  a.got.length = 0; b.got.length = 0;
  w.session.profiles[1].role = 'delegate';
  w.staff.profilesChanged('s1');
  assert.deepEqual(updates(a).map((u) => [u.profileId, u.ids]), [['p_b', []]]);
  assert.equal(updates(b).length, 0, 'rolu dusen soket artik alici degil');
  // ikinci cagri tekrar yaymaz
  w.staff.profilesChanged('s1');
  assert.equal(updates(a).length, 1);
  // rolu dusen soketin sonraki secimi kimseye gitmez
  b.send('presence:select', { ids: w.ids(5, 6) });
  assert.equal(updates(a).length, 1);
  // profil silindi (bilinmeyen profil)
  const c = w.join(w.sock('p_a'));
  c.send('presence:select', { ids: w.ids(7, 8) });
  a.got.length = 0;
  w.session.profiles = w.session.profiles.filter((p) => p.id !== 'p_a');
  w.staff.profilesChanged('s1');
  assert.equal(updates(a).length, 0, 'a da artik Kriz Masasi degil');
});

test('ready: Kriz Masasi soketine anlik goruntu (you + dolu kayitlar); delegeye hicbir sey', () => {
  const w = world();
  const a = w.join(w.sock('p_a'));
  const b = w.join(w.sock('p_b'));
  const snapA = a.got.find(([ev]) => ev === 'presence:snapshot')[1];
  assert.deepEqual(snapA.entries, []);
  assert.equal(typeof snapA.you, 'string');
  a.send('presence:select', { ids: w.ids(0, 2) });
  b.send('presence:select', { ids: [] });
  const c = w.join(w.sock('p_b'));
  const snaps = c.got.filter(([ev]) => ev === 'presence:snapshot');
  assert.equal(snaps.length, 1);
  const snap = snaps[0][1];
  assert.notEqual(snap.you, snapA.you);
  assert.deepEqual(snap.entries, [{ key: snapA.you, profileId: 'p_a', ids: w.ids(0, 2) }], 'yalniz dolu kayitlar');
  // anlik goruntude silinmis oge yer almaz
  w.session.items = w.session.items.filter((i) => i.id !== w.ids(0, 1)[0]);
  const e = w.join(w.sock('p_b'));
  assert.deepEqual(e.got.find(([ev]) => ev === 'presence:snapshot')[1].entries[0].ids, [a.data.presence.ids[1]]);
  const d = w.join(w.sock('p_d'));
  const o = w.join(w.sock('p_o'));
  assert.equal(presenceEvents(d).length + presenceEvents(o).length, 0);
  // anlik goruntu yalniz su an Kriz Masasi olan soketlerin secimini tasir (rol taze okunur)
  w.session.profiles[0].role = 'delegate';
  w.session.profiles.push({ id: 'p_c', role: 'admin' });
  const f = w.join(w.sock('p_c'));
  assert.deepEqual(f.got.find(([ev]) => ev === 'presence:snapshot')[1].entries, []);
});

test('ilk presence:select olayina bir kez anlik goruntu (istemci modulu ready anindaki goruntuyu kacirmis olabilir)', () => {
  const w = world();
  const a = w.join(w.sock('p_a'));
  a.send('presence:select', { ids: w.ids(0, 1) });
  const b = w.join(w.sock('p_b'));
  b.got.length = 0;
  b.send('presence:select', { ids: [] });
  const snaps = b.got.filter(([ev]) => ev === 'presence:snapshot');
  assert.equal(snaps.length, 1);
  assert.deepEqual(snaps[0][1].entries.map((e) => e.ids), [w.ids(0, 1)]);
  b.send('presence:select', { ids: w.ids(2, 3) });
  b.send('presence:select', { ids: [] });
  assert.equal(b.got.filter(([ev]) => ev === 'presence:snapshot').length, 1, 'yalniz ilk olayda');
});

test('K-11: sunum ekrani (data.presenting) presence:update almaz; sunumdan donunce ilk seciminde anlik goruntu alir', () => {
  const w = world();
  const a = w.join(w.sock('p_a'));
  const scr = w.join(w.sock('p_b'));
  scr.data.presenting = true;
  scr.got.length = 0;
  a.send('presence:select', { ids: w.ids(0, 2) });
  assert.equal(updates(scr).length, 0);
  // sunumdaki soketin secimi yayilmaz
  a.got.length = 0;
  scr.send('presence:select', { ids: w.ids(3, 4) });
  assert.equal(updates(a).length, 0);
  // sunumdan cikti: ilk olayinda once anlik goruntu
  scr.data.presenting = false;
  scr.send('presence:select', { ids: [] });
  const snaps = scr.got.filter(([ev]) => ev === 'presence:snapshot');
  assert.equal(snaps.length, 1);
  assert.deepEqual(snaps[0][1].entries.map((e) => e.ids), [w.ids(0, 2)]);
  scr.send('presence:select', { ids: [] });
  assert.equal(scr.got.filter(([ev]) => ev === 'presence:snapshot').length, 1, 'yalniz bir kez');
});
