// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v50 kol C: kayda donus (ve oteki masada tarihin geri alinmasi) haberi
// o an bagli olmayana sonraki girisinde bir kez gider; okuyan, ilk kez giren ve islemi yapan okumaz; baska komiteye gecmez.
import { io } from 'socket.io-client';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { lateNotices, noteBack, settleBacks } from '../../server/map-notice.js';
import { sessionFromProject } from '../../server/routes.js';
import { createBackNews, backKey } from '../../public/js/updates.js';
import { ROOT, TAB, SIFRE, ac, bekle, giris, kadar, komite, op, rest, tmp } from '../yardimcilar/v49-e-ortak.js';

// Bir tarayici: yerel deposu kalir, sayfasi yenilenir
function tarayici() {
  const depo = new Map();
  const b = { depo, okunan: [], gizli: false };
  b.sayfa = ({ hazir = true, bozuk = false } = {}) => {
    const n = createBackNews({
      read: (k) => { if (bozuk) throw new Error('kapali'); return depo.has(k) ? depo.get(k) : null; },
      write: (k, v) => { if (bozuk) throw new Error('kapali'); depo.set(k, v); },
      visited: (sid, pid) => depo.has(`nomos.view.${sid}.${pid}`), hidden: () => b.gizli, day: () => b.gun, say: (i) => b.okunan.push(i.message), past() {},
    });
    if (hazir) n.ready();
    return n;
  };
  b.bagla = (n, c) => { c.s.onAny((name, x) => { if (name === 'state') { n.state(x); b.gun = x.session.settings.gameDate; n.flush(); } if (name === 'notice:own') n.own(x); if (name === 'notice' && /mapRestored|dateBack/.test(x.code)) n.notice(x); }); return n; };
  return b;
}
const st = (sid = 's_1', pid = 'p_1') => ({ session: { id: sid }, me: { id: pid } });
const haber = (id, late = true, code = 'mapRestored', ek = {}) => ({ code, id, message: id, messageEn: id, ...(late ? { late } : {}), ...ek });
const geri = (id, day, _onceki, late = false) => haber(id, late, 'dateBack', { day, message: `geri alındı: ${day.split('-').reverse().join('/')} (Masa)`, messageEn: '' });

test('tarayici: sonradan giren bir kez, okuyan ve ilk giren hic; gizli sekme ve acilis katmani bekler', () => {
  const b = tarayici();
  let p = b.sayfa();
  p.state(st());
  p.notice(haber('b_1')); // ilk giris
  p = b.sayfa(); p.state(st()); p.notice(haber('b_1'));
  assert.deepEqual(b.okunan, []);
  p = b.sayfa({ hazir: false }); p.state(st()); p.notice(haber('b_2'));
  assert.deepEqual(b.okunan, [], 'ekran kurulmadan soylenmez');
  p.ready();
  assert.deepEqual(b.okunan, ['b_2']);
  p.state(st()); p.notice(haber('b_2')); // baglanti koptu, geri geldi
  p = b.sayfa(); p.state(st()); p.notice(haber('b_2'));
  assert.deepEqual(b.okunan, ['b_2']);
  p.notice(haber('b_3', false)); // bagliyken
  p.state(st()); p.notice(haber('b_3'));
  assert.deepEqual(b.okunan, ['b_2', 'b_3']);
  // arka sekmede gelen haber one gelince okunur; okunmadan kapanan sekmede sonraki giriste
  b.gizli = true;
  p.notice(haber('b_4', false));
  const q = b.sayfa(); q.state(st()); q.notice(haber('b_4'));
  assert.equal(b.okunan.length, 2);
  b.gizli = false;
  p.flush(); q.flush();
  assert.deepEqual(b.okunan.slice(2), ['b_4'], 'iki sekmede tek satir');
  // ayni tarayicida oteki giris kendi basina sayilir; tarih haberi ayri tutulur
  p.state(st('s_1', 'p_2')); p.notice(haber('b_5'));
  assert.equal(b.okunan.length, 3);
  b.gun = '2027-05-01'; p.state(st()); p.notice(haber('b_4')); p.notice(geri('b_6', '2027-05-01', '2027-06-01', true)); p.notice(haber('b_4'));
  assert.equal(b.okunan.length, 3, 'hic tarih gormeyene tarih haberi yok');
  p.own({ code: 'mapRestored', id: 'b_7' }); p.notice(haber('b_7'));
  assert.equal(b.okunan.length, 3);
});

test('tarayici: v50 oncesinde girmis olan okur; yerel depo kapaliyken sayfa acik kaldikca yinelenmez', () => {
  const b = tarayici();
  b.depo.set('nomos.view.s_1.p_1', '{}');
  let p = b.sayfa(); p.state(st()); p.notice(haber('b_1'));
  assert.deepEqual(b.okunan, ['b_1']);
  p = b.sayfa(); p.state(st()); p.notice(haber('b_1'));
  assert.equal(b.okunan.length, 1);
  const c = tarayici();
  p = c.sayfa({ bozuk: true }); p.state(st());
  p.state(st()); p.notice(haber('b_1')); p.state(st()); p.notice(haber('b_1'));
  assert.deepEqual(c.okunan, ['b_1']);
  b.depo.set(backKey('s_1', 'p_1'), 'bozuk{'); p = b.sayfa(); p.state(st()); p.notice(haber('b_9'));
  assert.equal(b.okunan.at(-1), 'b_9');
});

test('tarayici: arka sekme ve sunum bekletir; baska sekmede okunan, eskiyen ve gorulenin gerisinde kalmayan satir yinelenmez', () => {
  const b = tarayici();
  const ac2 = () => { const p = b.sayfa(); p.state(st()); p.flush(); return p; };
  const gor = (n, gun) => { b.gun = gun; n.flush(); };
  b.gun = '2027-10-01';
  const on = ac2();
  const arka = ac2();
  // bagli iki sekme: ondeki okur, arkadaki one gelince susar
  b.gizli = true; arka.notice(haber('b_1', false)); b.gizli = false;
  on.notice(haber('b_1', false));
  arka.flush();
  assert.deepEqual(b.okunan, ['b_1']);
  // yan yana iki pencere: ikisi de soyler (v49 gibi)
  on.notice(haber('b_2', false)); arka.notice(haber('b_2', false));
  assert.deepEqual(b.okunan, ['b_1', 'b_2', 'b_2']);
  // donduren sekmenin arkadaki esi
  b.gizli = true; arka.notice(haber('b_3', false)); b.gizli = false;
  on.own({ code: 'mapRestored', id: 'b_3' }); arka.flush();
  assert.equal(b.okunan.length, 3);
  // bekleyenden yalniz sonuncusu; kayda donus onceki tarih haberini kapsar
  b.gizli = true;
  for (const [id, kod] of [['b_4', 'dateBack'], ['b_5', 'mapRestored'], ['b_6', 'mapRestored']]) arka.notice(haber(id, false, kod));
  b.gizli = false; arka.flush();
  assert.deepEqual(b.okunan.slice(3), ['b_6']);
  // gizliyken baglanti koptu, geri geldi: ayni satir bir kez
  b.gizli = true; arka.notice(haber('b_7', false)); arka.state(st()); arka.notice(haber('b_7')); b.gizli = false; arka.flush();
  assert.deepEqual(b.okunan.slice(4), ['b_7']);
  // tarih: gorulenden geriye gittiyse soylenir, yerine geldiyse ya da gecildiyse soylenmez
  gor(on, '2027-06-01'); on.notice(geri('b_7b', '2027-06-01', '2027-10-01'));
  const gir = (gun, id) => { const n = b.okunan.length; const p = b.sayfa({ hazir: false }); p.state(st()); b.gun = gun; p.notice(geri(id, gun, '2027-12-01', true)); p.ready(); return b.okunan.slice(n); };
  assert.deepEqual(gir('2027-07-01', 'b_8'), [], 'gorulenden ileride');
  assert.deepEqual(gir('2027-07-01', 'b_9'), [], 'gorulen tarih');
  assert.deepEqual(gir('2027-06-20', 'b_10'), ['geri alındı: 20/06/2027 (Masa)']);
  assert.deepEqual(gir('2027-06-20', 'b_10'), []);
  // gizli sekmede okunmadan kapandi: sonraki giriste gelir
  b.gizli = true; gor(arka, '2027-05-01'); arka.notice(geri('b_11', '2027-05-01', '2027-06-20')); b.gizli = false;
  assert.deepEqual(gir('2027-05-01', 'b_11'), ['geri alındı: 01/05/2027 (Masa)']);
});

test('tarayici: soylenmese de ekranda duran tarih gorulmustur; bekleyen haber soylendigi gunun tarihini yazar', () => {
  const b = tarayici();
  const metin = (g) => `geri alındı: ${g}/2027 (Masa)`;
  let p = b.sayfa(); p.state(st());
  const gun = (g, id) => { const once = b.gun; b.gun = `2027-${g}`; p.flush(); if (id) p.notice(geri(id, b.gun, once)); };
  // gizli: sunum acik ya da sekme arkada. Adimlar gecer, sonra ekran one gelir
  const gizli = (...adim) => { const n = b.okunan.length; b.gizli = true; for (const a of adim) gun(...[].concat(a)); b.gizli = false; p.flush(); p.flush(); return b.okunan.slice(n); };
  gun('10-01');
  assert.deepEqual(gizli('12-01', ['11-01', 'b_1']), [metin('01/11')], 'sunumda ileri gidip geri alindi');
  assert.deepEqual(gizli(['06-01', 'b_2'], '09-01'), [metin('01/09')], 'bekleyen haber bugunku tarihle');
  assert.deepEqual(gizli(['06-01', 'b_3'], '09-01'), [], 'gorulen tarihe geri geldi');
  assert.deepEqual(gizli(['06-01', 'b_4'], '10-01'), [], 'gorulenden ileri gecti');
  assert.deepEqual(gizli(['09-15', 'b_5'], '11-01', ['10-20', 'b_6']), [metin('20/10')], 'iki geri almadan tek satir');
  // sunumda gorup cikti; yokken geri alindi; sunumla yeniden acildi
  assert.deepEqual(gizli('12-05'), []);
  b.gizli = true; b.gun = '2027-11-05';
  p = b.sayfa({ hazir: false }); p.state(st()); p.flush(); p.notice(geri('b_7', '2027-11-05', '2027-12-05', true)); p.ready();
  p.state(st()); p.flush(); p.notice(geri('b_7', '2027-11-05', '2027-12-05', true)); // baglanti koptu
  assert.deepEqual(gizli(), [metin('05/11')]);
  // ekran kurulurken kapanan sayfa da tarihi gostermisti
  b.gun = '2027-12-20'; p = b.sayfa({ hazir: false }); p.state(st()); p.flush();
  b.gun = '2027-11-10'; p = b.sayfa(); p.state(st()); p.flush(); p.notice(geri('b_7a', '2027-11-10', '2027-12-20', true));
  assert.equal(b.okunan.at(-1), metin('10/11'));
  // kayda donusten sonra tarih: kaydin tarihi okunmus sayilir
  assert.deepEqual(gizli('11-20'), []);
  const don = (id, g) => { b.gun = `2027-${g}`; p.flush(); p.notice(haber(id, false, 'mapRestored', { day: b.gun })); };
  b.gizli = true; don('b_8', '04-01'); assert.deepEqual(gizli('06-01', ['05-01', 'b_9']), ['b_8', metin('01/05')], 'donusten sonra ilerleyip geri alindi');
  b.gizli = true; don('b_10', '04-01'); assert.deepEqual(gizli(['03-01', 'b_11']), ['b_10', metin('01/03')], 'kaydin tarihinden de geride');
  // donduren kendi tarihini okumaz, sonra baskasi geri alinca okur
  gun('08-01'); b.gun = '2027-07-01'; p.flush(); p.own({ code: 'dateBack', id: 'b_12', day: '2027-07-01' });
  const n = b.okunan.length;
  p = b.sayfa(); p.state(st()); p.notice(geri('b_12', '2027-07-01', '2027-08-01', true));
  assert.equal(b.okunan.length, n);
  b.gun = '2027-07-15'; p = b.sayfa(); p.state(st()); p.notice(geri('b_13', '2027-07-15', '2027-08-01', true));
  assert.equal(b.okunan.length, n, 'kendi geri aldigi gunden ileride');
  // tarih kaldirildiysa geri alma haberi dusmustur
  b.gizli = true; gun('06-01', 'b_14'); b.gun = ''; b.gizli = false; p.flush();
  assert.equal(b.okunan.length, n);
  b.gun = '2027-05-01'; p.flush(); p.state(st()); p.notice(geri('b_14', b.gun, '', true));
  assert.equal(b.okunan.length, n, 'ekran ondeyken bir kez karar verilir, sonra ayni haber cikmaz');
});

test('tarayici: bekleyen haber ayni oturumdaki tam durumda silinmez; giris degisince silinir', () => {
  const b = tarayici();
  const p = b.sayfa(); p.state(st());
  const gizli = (f) => { const n = b.okunan.length; b.gizli = true; f(); b.gizli = false; p.flush(); p.flush(); return b.okunan.slice(n); };
  const gor = (g) => { b.gun = g; p.flush(); };
  // katman gorunurlugu ya da kendi girisi degisti: bagli sokete tam durum gider, "late" satiri gitmez
  assert.deepEqual(gizli(() => { p.notice(haber('b_1', false)); p.state(st()); p.flush(); }), ['b_1']);
  gor('2027-06-01');
  assert.deepEqual(gizli(() => { gor('2027-05-01'); p.notice(geri('b_2', '2027-05-01')); p.state(st()); p.state(st()); }), ['geri alındı: 01/05/2027 (Masa)']);
  assert.deepEqual(gizli(() => { p.notice(haber('b_3', false)); p.state(st()); p.state(st()); p.notice(haber('b_3')); }), ['b_3'], 'baglanti da koptu: tek satir');
  assert.deepEqual(gizli(() => { p.notice(haber('b_4', false)); p.state(st('s_1', 'p_2')); }), [], 'baska giris');
});

test('tarayici: iki sekme ayni anda yazinca okundu isareti kaybolmaz (yerel depo sekmeler arasinda gec esitlenir)', () => {
  const depo = new Map();
  const okunan = [];
  const sekme = (gizli) => {
    const x = { gor: new Map(depo), yaz: [], gizli };
    x.n = createBackNews({ read: (k) => x.gor.get(k) ?? null, write: (k, v) => { x.gor.set(k, v); x.yaz.push([k, v]); }, visited: () => true, hidden: () => x.gizli, day: () => '2027-04-01', say: (i) => okunan.push(i.id), past() {} });
    x.n.state(st()); x.n.ready();
    return x;
  };
  const esitle = (...hep) => { for (const x of hep) for (const [k, v] of x.yaz.splice(0)) depo.set(k, v); for (const x of hep) x.gor = new Map(depo); };
  for (const sira of [0, 1]) {
    const on = sekme(false); const arka = sekme(true);
    esitle(on, arka);
    arka.n.notice(haber(`b_${sira}`, false)); on.n.own({ code: 'mapRestored', id: `b_${sira}` });
    if (sira) esitle(on, arka); else esitle(arka, on);
    arka.gizli = false; arka.n.flush();
  }
  assert.deepEqual(okunan, [], 'donduren kendi donusunu arka sekmesinde okumaz');
});

test('tarayici: tarih haberi yalniz gorulen tarihe bakar (tarihsiz komite, kayda donusten sonrasi)', () => {
  const b = tarayici();
  const gir = (gun, ...hab) => { const n = b.okunan.length; const p = b.sayfa({ hazir: false }); p.state(st()); b.gun = gun; p.flush(); for (const h of hab) p.notice(h); p.ready(); p.flush(); return [p, b.okunan.slice(n)]; };
  const metin = (g) => `geri alındı: ${g}/2027 (Masa)`;
  gir('');
  assert.deepEqual(gir('2027-10-01', geri('b_1', '2027-10-01', '', true))[1], [], 'tarihsiz komitede bulunmustu');
  // sunumda kayda donus, ileri, geri; sonra sayfa yenilenir: sunucu iki satiri "late" yollar
  let [p] = gir('2027-06-01');
  const adim = (g, h) => { b.gun = g; p.flush(); if (h) p.notice(h); };
  const don = (late) => haber('b_2', late);
  b.gizli = true; adim('2027-04-01', don(false)); adim('2027-12-01'); adim('2027-11-01', geri('b_3', '2027-11-01'));
  p = b.sayfa(); p.state(st()); p.flush(); p.notice(don(true)); p.notice(geri('b_3', '2027-11-01', '', true));
  assert.deepEqual(b.okunan, []);
  b.gizli = false; p.flush();
  assert.deepEqual(b.okunan, ['b_2', metin('01/11')]);
  assert.deepEqual(gir('2027-11-01', don(true), geri('b_3', '2027-11-01', '', true))[1], [], 'ikinci kez yok');
  // okunmus donusten sonra gorulen tarih olcudur; gorulmeyen ileri tarih degildir
  assert.deepEqual(gir('2027-11-20', don(true))[1], []);
  assert.deepEqual(gir('2027-11-10', don(true), geri('b_4', '2027-11-10', '', true))[1], [metin('10/11')]);
  assert.deepEqual(gir('2027-05-01', haber('b_5', true), geri('b_6', '2027-05-01', '', true))[1], ['b_5'], 'yokken: donus, ileri, geri');
  // delegenin donus satiri bugunku oyun tarihini yazar; masaninki kaydin tarihini (haberde day yok)
  const delege = haber('b_5a', true, 'mapRestored', { day: '2027-04-01', message: 'döndürüldü, oyun tarihi 01/04/2027' });
  assert.deepEqual(gir('2027-05-01', delege)[1], ['döndürüldü, oyun tarihi 01/05/2027']);
  // donusten onceki tarih haberi donusle duser; donusten sonraki dusmez
  b.gizli = true; [p] = gir('2027-08-01');
  adim('2027-07-01', geri('b_7', '2027-07-01')); adim('2027-04-01', haber('b_8', false)); adim('2027-03-01', geri('b_9', '2027-03-01'));
  b.gizli = false; p.flush();
  assert.deepEqual(b.okunan.slice(-2), ['b_8', metin('01/03')]);
  b.gizli = true; adim('2027-02-01', geri('b_10', '2027-02-01')); adim('2027-01-01', haber('b_11', false)); adim('2027-01-15');
  b.gizli = false; p.flush();
  assert.equal(b.okunan.at(-1), 'b_11');
});

test('tarayici: donus ulasinca onceki tarihin ozeti kalkar; bekleyip soylenen satir, donusten sonra gelen ozeti silmez', () => {
  const ekran = new Map(); // yuva -> metin (ui.js toast: ayni yuvada yenisi eskisinin yerine gecer)
  let gizli = false;
  const depo = new Map();
  const sekme = () => {
    const n = createBackNews({ read: (k) => depo.get(k) ?? null, write: (k, v) => depo.set(k, v), visited: () => true, hidden: () => gizli, day: () => '2027-05-01',
      past: () => ekran.delete('date'), say: (i) => ekran.set(i.code, i.id) });
    n.state(st()); n.ready();
    return n;
  };
  const p = sekme();
  const oku = () => [...ekran.values()];
  for (const arka of [false, true]) {
    ekran.clear(); ekran.set('date', 'eski'); gizli = arka;
    p.notice(haber(`b_${arka}`, false));
    assert.deepEqual(oku(), arka ? [] : ['b_false'], 'eski ozet donus ulasinca kalkar');
    ekran.set('date', 'yeni ay'); gizli = false; p.flush();
    assert.deepEqual(oku().sort(), [`b_${arka}`, 'yeni ay']);
  }
  // baglanti koptu, geri geldi: ayni donus yeni ozeti kaldirmaz
  p.state(st()); p.notice(haber('b_true'));
  assert.equal(ekran.get('date'), 'yeni ay');
  // yokken donuldu (kopuk sekmenin ekranindaki ozet eskidi); donus oteki sekmede once ulasti; donduren sekme
  for (const ulas of [(n, id) => n.notice(haber(id)), (n, id) => { depo.set(`${backKey('s_1', 'p_1')}.since`, id); n.notice(haber(id, false)); }, (n, id) => n.own({ code: 'mapRestored', id })]) {
    ekran.set('date', 'eski'); ulas(p, `b_${String(ulas).length}`);
    assert.ok(!ekran.has('date'), String(ulas));
  }
  ekran.set('date', 'ozet'); p.notice(geri('b_t', '2027-04-01')); // geri alinan tarihte ozeti eco-notify.js kaldirir
  assert.ok(ekran.has('date'));
});

test('ekran: sunumda soylenmez, sunum bitince soylenir; v50 oncesi iz haritayi oynatmamis girisi de tanir', () => {
  const s = fs.readFileSync(path.join(ROOT, 'public/js/main-app.js'), 'utf8');
  const blok = s.slice(s.indexOf('const backNews ='), s.indexOf('function watchServerNotices'));
  assert.match(blok, /hidden: \(\) => document\.hidden \|\| store\.isPresenting\(\)/);
  assert.match(blok, /visited: [^\n]*viewStorageKey\(sid, pid\)[^\n]*\|\|[^\n]*seenKey\(sid, pid\)/);
  assert.match(blok, /'change', 'viewAs'.*backNews\.flush\(\)/);
  assert.match(blok, /past: [^\n]*'date'[^\n]*dropToast/);
  assert.match(blok, /say: [^\n]*slot: info\.code \}/, 'ay ozetinin yuvasi (date) degil: ikisi de okunur');
});

test('sunucu: sonradan giren delege, gozlemci ve oteki masa ayni satiri okur; yeniden acilista, yedekte, dosyada ve gizlilikte dogru', async (t) => {
  const dir = tmp(t, 'nomos-v50c-');
  let { srv, base } = await ac(t, dir);
  const k = await komite(base);
  const B = Object.fromEntries(['masa', 'masa2', 'kuzey', 'kuzeyB', 'basin', 'yeni'].map((n) => [n, tarayici()]));
  const ham = {};
  let tab = 0;
  const oturum = () => [...srv.db.all()][0];
  const girdi = async (kim, username = kim) => {
    const token = (await giris(base, k.code, username)).j.token;
    const n = B[kim].sayfa();
    const s = io(base, { auth: { token, tab: `${TAB}${tab++}` }, query: { zt: token }, transports: ['websocket'], forceNew: true, reconnection: false });
    const c = { s, n };
    s.onAny((...a) => { ham[kim] = (ham[kim] || '') + JSON.stringify(a); });
    B[kim].bagla(n, c);
    t.after(() => s.close());
    c.state = await new Promise((ok, no) => { s.once('state', ok); s.once('connect_error', no); });
    await bekle(60); // durumdan hemen sonra gelen haberler
    return c;
  };
  const tarih = (c, gameDate) => op(c, 'session:update', { patch: { settings: { gameDate } } });
  let masa = await girdi('masa');
  for (const [username, role] of [['masa2', 'admin'], ['kuzey', 'delegate'], ['basin', 'observer'], ['yeni', 'delegate']]) {
    assert.ok((await op(masa, 'profile:create', { username, displayName: username === 'masa2' ? 'İkinci Masa' : username, displayNameEn: username === 'masa2' ? 'Second Desk' : username, role, password: SIFRE })).ok);
  }
  await tarih(masa, '2027-04-15');
  const kayit = await op(masa, 'snapshot:create', { name: 'GIZLIAD', nameEn: 'SECRETNAME' });
  await tarih(masa, '2028-04-14');
  // herkes bir kez girdi; kuzey ve gozlemci ile ikinci masa cikti, kuzeyin girisini kullanan ikinci kisi bagli
  for (const [kim, ad] of [['masa2'], ['kuzey'], ['basin']]) (await girdi(kim, ad)).s.close();
  const bagli = await girdi('kuzeyB', 'kuzey');
  await bekle(100);
  assert.equal(oturum().backs, undefined, 'donus yokken alan yok');
  assert.ok((await op(masa, 'snapshot:restore', { id: kayit.data.snapshot.id })).ok);
  await kadar(() => B.kuzeyB.okunan.length, 5000, 'bagli delege');
  const satir = 'Harita bir kayda döndürüldü, oyun tarihi 15/04/2027';
  assert.deepEqual(B.kuzeyB.okunan, [satir]);
  bagli.s.close();
  masa.s.close();
  // sunucu yeniden acilir
  await srv.close();
  ({ srv, base } = await ac(t, dir));
  for (const kim of ['kuzey', 'basin']) {
    for (let i = 0; i < 2; i++) (await girdi(kim)).s.close();
    assert.deepEqual(B[kim].okunan, [satir], `${kim}: bir kez`);
  }
  (await girdi('kuzeyB', 'kuzey')).s.close();
  assert.equal(B.kuzeyB.okunan.length, 1, 'bagliyken okuyan yinelemez');
  (await girdi('yeni')).s.close();
  (await girdi('yeni')).s.close();
  assert.deepEqual(B.yeni.okunan, [], 'ilk kez giren');
  const iki = await girdi('masa2');
  const adi = iki.state.profiles.find((p) => p.username === 'masa').displayName;
  assert.deepEqual(B.masa2.okunan, [`${adi} haritayı "GIZLIAD" kaydına döndürdü (15/04/2027). Geri alma geçmişi silindi.`]);
  masa = await girdi('masa');
  assert.deepEqual(B.masa.okunan, [], 'donduren kendi donusunu okumaz');
  for (const kim of ['kuzey', 'kuzeyB', 'basin', 'yeni']) assert.doesNotMatch(ham[kim], /GIZLIAD|SECRETNAME|"backs"|"byEn"/, kim);

  // tarihin geri alinmasi: cikmis masa okur, delege hicbir sey almaz; tarih yeniden ilerleyince haber duser
  iki.s.close();
  await tarih(masa, '2027-06-01');
  (await girdi('masa2')).s.close();
  await tarih(masa, '2027-05-01');
  const once = ham.kuzey.length;
  (await girdi('kuzey')).s.close();
  assert.doesNotMatch(ham.kuzey.slice(once), /dateBack/);
  const masa2 = await girdi('masa2');
  assert.deepEqual(B.masa2.okunan.slice(1), [`Oyun tarihi geri alındı: 01/05/2027 (${adi})`]);
  masa2.s.close();
  await tarih(masa, '2027-04-30');
  await tarih(masa, '2027-06-02');
  (await girdi('masa2')).s.close();
  assert.equal(B.masa2.okunan.length, 2);

  // ust uste geri alip az ilerletince de gorulenden geridedir: bir kez, bugunku tarihle. Gorulen tarihe donulduyse haber yok
  const yokken = async (...gunler) => { const n = B.masa2.okunan.length; for (const g of gunler) await tarih(masa, g); (await girdi('masa2')).s.close(); return B.masa2.okunan.slice(n); };
  assert.deepEqual(await yokken('2027-10-01'), []);
  assert.deepEqual(await yokken('2027-06-01', '2027-05-01', '2027-06-01'), [`Oyun tarihi geri alındı: 01/06/2027 (${adi})`]);
  assert.deepEqual(await yokken('2027-12-01'), []);
  assert.deepEqual(await yokken('2027-05-01', '2027-09-01'), [`Oyun tarihi geri alındı: 01/09/2027 (${adi})`]);
  assert.deepEqual(await yokken('2027-08-31', '2027-09-01'), [], 'gordugu tarihte');

  // proje dosyasi ve ondan acilan komite haber tasimaz; yedek dosyasi yalniz oturum kisminda tasir
  const token = (await giris(base, k.code)).j.token;
  const dosya = await rest(base, `/api/sessions/${oturum().id}/export`, { token });
  assert.equal(dosya.status, 200);
  assert.ok(oturum().backs.map, 'oturumda duruyor');
  assert.ok(!('backs' in dosya.j));
  assert.ok(!('backs' in sessionFromProject({ ...dosya.j, backs: oturum().backs })));
});

test('kayit: eski oturum ayni kalir, bozuk satir duser, donus tarih haberini kapsar', () => {
  const s = { settings: { gameDate: '2027-01-01' } };
  settleBacks(s);
  assert.ok(!('backs' in s));
  assert.deepEqual(lateNotices(s, true), []);
  const me = { username: 'm', displayName: 'Masa' };
  assert.ok(noteBack(s, me, { log: { action: 'session:update' } }, '2027-02-01').staff);
  assert.equal(noteBack(s, me, { log: { action: 'session:update' } }, '2026-12-31'), null);
  assert.deepEqual([lateNotices(s, true).length, lateNotices(s, false).length], [1, 0]);
  const kopya = JSON.parse(JSON.stringify(s));
  settleBacks(kopya);
  assert.deepEqual(kopya, s, 'diske gidip gelince ayni');
  noteBack(s, me, { log: { action: 'backup:restore', title: 'Ad', titleEn: 'Name' } }, '2027-02-01');
  assert.deepEqual(lateNotices(s, true).map((x) => [x.code, x.late]), [['mapRestored', true]]);
  assert.deepEqual(Object.keys(s.backs), ['map']);
  for (const bad of [null, 'x', [], { map: { id: '<b>' } }, { date: { id: 'b_abcdef123456', day: 'x' } }]) {
    const x = { backs: bad };
    settleBacks(x);
    assert.ok(!('backs' in x), JSON.stringify(bad));
  }
  const backup = fs.readFileSync(path.join(ROOT, 'server/backup.js'), 'utf8');
  assert.ok(backup.indexOf('backs: s.backs') < backup.indexOf('      data: {'), 'harita kisminda degil: yedege donus onu ezmez');
});
