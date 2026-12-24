// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v18 bolum 4 (K2): olay sikligi sinirinin cekirdegi, sahte saat ve
// sahte engine baglantisiyla (soket yok). Zararsiz sunucu kodu; "sel" ve "kesme" sunucunun kendini korumasidir.
// Kayan pencere, esik secimi, tembel rol bakisi, etkisizlestirme bicimleri, jeton toplami, tekrar bekletmesi, tablo
// tavani, ortam degiskeni, gunluk tavani, profil satiri ve iki dilli metinler.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import {
  createEventLimiter, resolveEventLimits, eventLimitScaleFromEnv, EVENT_LIMIT_DEFAULTS, LIMIT_TEXTS, MB, _ring,
} from '../server/event-limit.js';

const TOKEN_A = 'a'.repeat(40);
const TOKEN_B = 'b'.repeat(40);
const tokenHashOf = (tok) => crypto.createHash('sha256').update(String(tok)).digest('hex');

// Sahte engine.io baglantisi: 'packet' ve 'close' olaylari, ham soket ve ws duraklatma kaydi
function fakeConn(token = TOKEN_A) {
  const conn = new EventEmitter();
  const raw = { paused: 0, destroyed: 0, pause() { this.paused++; }, destroy() { this.destroyed++; } };
  const ws = { paused: 0, _socket: raw, pause() { this.paused++; } };
  conn.request = { url: token ? `/socket.io/?EIO=4&transport=websocket&zt=${token}` : '/socket.io/?EIO=4', socket: raw, headers: {} };
  conn.transport = { socket: ws };
  conn.closed = 0;
  conn.close = () => { conn.closed++; };
  conn.raw = raw;
  conn.ws = ws;
  return conn;
}
function fakeSocket() {
  return {
    connected: true, emitted: [], disconnects: 0,
    emit(ev, p) { this.emitted.push({ ev, p }); },
    disconnect() { this.disconnects++; this.connected = false; },
  };
}
// p: engine paketi; donus: paketin limitten sonraki data alani
function send(conn, data, type = 'message') {
  const p = { type, data };
  conn.emit('packet', p);
  return p.data;
}

function limiter(extra = {}) {
  let t = 1_000_000;
  const lines = [];
  const staff = new Set();
  let lookups = 0;
  const lim = createEventLimiter({
    ...EVENT_LIMIT_DEFAULTS,
    soft: 10, hard: 20, softBytes: 1000, hardBytes: 2000,
    adminSoft: 100, adminHard: 200, adminSoftBytes: 10000, adminHardBytes: 20000,
    destroyMs: 5,
    ...extra,
    now: () => t,
    log: (line) => lines.push(line),
    isStaff: (sid, pid) => { lookups++; return staff.has(`${sid}|${pid}`); },
    lookup: (tok) => (tok === TOKEN_A ? { sessionId: 's_bilinen', profileId: 'p_katilmadan' } : null),
  });
  return {
    lim, lines, staff,
    lookups: () => lookups,
    tick: (ms) => { t += ms; },
    now: () => t,
  };
}

// ---------------------------------------------------------------- kayan pencere

test('halka: 10 kova kayar, sinirda iki kat patlama yok, saat geri gidince sifirlanir', () => {
  const r = _ring.makeRing(10, 10000);
  for (let i = 0; i < 5; i++) _ring.ringAdd(r, 100_000 + i * 100, 10);
  assert.equal(r.events, 5);
  assert.equal(r.bytes, 50);
  // 9,9 sn sonra hala pencerede
  _ring.ringAdd(r, 109_900, 1);
  assert.equal(r.events, 6, '10 sn dolmadan eski olaylar dusmez');
  // 10 sn sonra ilk kova duser
  _ring.ringAdd(r, 110_000, 1);
  assert.equal(r.events, 2, 'ilk kova pencereden cikti');
  // sabit pencere olsaydi sinirda iki kat birikebilirdi: kayan pencerede 19,9 sn'deki olaylar 10,0 sn'dekilerle birlikte sayilir
  const k = _ring.makeRing(10, 10000);
  for (let i = 0; i < 10; i++) _ring.ringAdd(k, 9_950, 1);
  for (let i = 0; i < 10; i++) _ring.ringAdd(k, 10_050, 1);
  assert.equal(k.events, 20, 'pencere sinirinda sayac sifirlanmaz');
  // saat geri gider
  _ring.ringAdd(r, 50_000, 3);
  assert.equal(r.events, 1, 'saat geri gidince halka sifirlanir');
  assert.equal(r.bytes, 3);
  // uzun sessizlik halkayi bosaltir
  _ring.ringAdd(r, 500_000, 1);
  assert.equal(r.events, 1);
});

// ---------------------------------------------------------------- kademeler

test('yumusak kademe: esigi asan EVENT ayristirilmadan zm:limit olur, ack kimligi korunur; uyari pencerede bir kez, gunlukte tek satir', () => {
  const L = limiter();
  const conn = fakeConn();
  L.lim.attach(conn);
  const sock = fakeSocket();
  L.lim.bind(conn, { socket: sock, sessionId: 's_1', profileId: 'p_del' });
  for (let i = 0; i < 10; i++) assert.equal(send(conn, '2["presence:select",{"ids":[]}]'), '2["presence:select",{"ids":[]}]');
  assert.equal(send(conn, '2["presence:select",{"ids":[]}]'), '2["zm:limit"]', '11. paket etkisizlestirilir');
  assert.equal(send(conn, '217["op",{"kind":"item:update"}]'), '217["zm:limit"]', 'ack kimligi korunur');
  assert.equal(send(conn, '2["clock"]'), '2["zm:limit"]');
  assert.equal(sock.disconnects, 0, 'yumusakta baglanti acik');
  const notices = sock.emitted.filter((e) => e.ev === 'limit:notice');
  assert.equal(notices.length, 1, 'uyari pencere basina bir kez');
  assert.equal(notices[0].p.level, 'soft');
  assert.deepEqual(Object.keys(notices[0].p).sort(), ['error', 'errorEn', 'level', 'retryMs']);
  assert.ok(notices[0].p.retryMs >= 1000 && notices[0].p.retryMs <= 10000, `retryMs ${notices[0].p.retryMs}`);
  assert.equal(L.lines.length, 1, 'gunlukte tek satir');
  assert.match(L.lines[0], /^\[sınır\] komite s_1 profil p_del ip \? *: yumuşak kademe/);
  assert.match(L.lines[0], /\[limit\] committee s_1 profile p_del/);
  assert.match(L.lines[0], / 10 sn'de 11 olay /, 'pencere suresi ayardan');
  const L4 = limiter({ windowMs: 4000 });
  const c4 = fakeConn();
  L4.lim.attach(c4);
  for (let i = 0; i < 11; i++) send(c4, '2["x"]');
  assert.match(L4.lines[0], / 4 sn'de 11 olay .* in 4 s;/);
  // pencere kayinca yeniden islenir ve uyari yeniden gidebilir
  L.tick(10_000);
  assert.equal(send(conn, '2["clock"]'), '2["clock"]', 'pencere bitince paket islenir');
  // ping / pong / noop yumusakta etkisizlestirilmez (mesru kalp atisi), ama sayilir
  for (let i = 0; i < 10; i++) send(conn, '2["x"]');
  assert.equal(send(conn, '', 'pong'), '', 'kucuk pong gecer');
  assert.equal(L.lim._recOf(conn).ring.events, 12, 'pong da sayildi');
});

test('sert kademe: tetikleyen paket etkisizlesir, ws duraklar, uyari gider, baglanti kesilir, ham soket destroyMs sonra yok edilir', async () => {
  const L = limiter();
  const conn = fakeConn();
  L.lim.attach(conn);
  const sock = fakeSocket();
  L.lim.bind(conn, { socket: sock, sessionId: 's_1', profileId: 'p_del' });
  for (let i = 0; i < 20; i++) send(conn, '2["zzz"]');
  assert.equal(sock.disconnects, 0);
  assert.equal(send(conn, '2["zzz:bilinmeyen",{"a":1}]'), '2["zm:limit"]', '21. paket etkisizlesti');
  assert.equal(sock.disconnects, 1, 'kesildi');
  assert.equal(conn.ws.paused, 1, 'ws.pause cagrildi (alici bosalinca soket yeniden akmaz)');
  const hard = sock.emitted.filter((e) => e.ev === 'limit:notice' && e.p.level === 'hard');
  assert.equal(hard.length, 1, 'sert uyari kesmeden once gitti');
  assert.equal(conn.raw.destroyed, 0, 'hemen yok edilmez (uyari yazilsin)');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(conn.raw.destroyed, 1, 'destroyMs sonra ham soket yok edildi');
  // kesilen kayda sonradan gelen (tamponda kalmis) paketler de etkisizlesir
  assert.equal(send(conn, '2["op",{"kind":"x"}]'), '2["zm:limit"]');
  assert.equal(send(conn, 'buyuk-govde', 'pong'), '');
  assert.equal(sock.disconnects, 1, 'ikinci kez kesilmez');
  assert.ok(L.lines.some((l) => /sert kademe \(olay\).*bağlantı kesildi/.test(l)), L.lines.join('\n'));
  assert.equal(L.lim.counts().hard, 1);
});

test('bayt: yumusak bayt esigi rateLimited, sert bayt esigi keser; tek buyuk paket de sayilir; pong ve noop govdesi de sayilir (K-2)', () => {
  const L = limiter();
  const a = fakeConn();
  L.lim.attach(a);
  const sa = fakeSocket();
  L.lim.bind(a, { socket: sa, sessionId: 's_1', profileId: 'p_del' });
  assert.equal(send(a, `21["op",${'x'.repeat(600)}]`).startsWith('21["op"'), true);
  assert.equal(send(a, `22["op",${'x'.repeat(600)}]`), '22["zm:limit"]', 'yumusak bayt: etkisizlesti, ack korunur');
  assert.equal(sa.disconnects, 0);
  // tek basina sert esigi asan paket
  const b = fakeConn(TOKEN_B);
  L.lim.attach(b);
  const sb = fakeSocket();
  L.lim.bind(b, { socket: sb, sessionId: 's_1', profileId: 'p_del2' });
  assert.equal(send(b, `2["op",${'y'.repeat(2500)}]`), '2["zm:limit"]');
  assert.equal(sb.disconnects, 1, 'tek buyuk paket keser');
  assert.ok(L.lines.some((l) => /sert kademe \(bayt\)/.test(l)));
  // pong govdesi: tur ne olursa olsun sayilir, sert esikte kesilir
  for (const type of ['pong', 'noop']) {
    const c = fakeConn(type === 'pong' ? 'c'.repeat(40) : 'd'.repeat(40));
    L.lim.attach(c);
    const sc = fakeSocket();
    L.lim.bind(c, { socket: sc, sessionId: 's_1', profileId: `p_${type}` });
    let cut = -1;
    for (let i = 0; i < 10 && cut < 0; i++) {
      const out = send(c, 'z'.repeat(500), type);
      if (sc.disconnects) { cut = i; assert.equal(out, '', `${type} govdesi etkisizlesti`); }
    }
    assert.equal(cut, 3, `${type}: 4. paket (2004 bayt) keser`);
  }
});

test('ikili paket, baska ad alani ya da CONNECT yumusak kademede dogrudan sert kademeye gider', () => {
  for (const bad of ['51-["op",{"_placeholder":true,"num":0}]', '2/admin,["op"]', '0/zz1,{"x":1}', Buffer.from('ikili')]) {
    const L = limiter();
    const conn = fakeConn();
    L.lim.attach(conn);
    const sock = fakeSocket();
    L.lim.bind(conn, { socket: sock, sessionId: 's_1', profileId: 'p_del' });
    for (let i = 0; i < 10; i++) send(conn, '2["x"]');
    assert.equal(sock.disconnects, 0);
    send(conn, bad);
    assert.equal(sock.disconnects, 1, `yumusakta ${String(bad).slice(0, 12)} keser`);
  }
});

test('ad alanina katilmamis baglanti delege esikleriyle sayilir; CONNECT seli kesilir (soket yok: conn.close); gunlukte jetonun profili', () => {
  const L = limiter();
  const conn = fakeConn();
  L.lim.attach(conn);
  for (let i = 0; i < 10; i++) send(conn, `0/zz${i},{"p":"${'x'.repeat(20)}"}`);
  assert.equal(conn.closed, 0);
  send(conn, '0/zz10,{}');
  assert.equal(conn.closed, 1, 'soketsiz baglanti conn.close ile kesilir');
  assert.equal(conn.ws.paused, 1);
  // S-1: katilmamis baglantinin rolu jetondan okunur (en sik saniyede bir); jeton delege oldugu icin delege esigi kaldi
  assert.equal(L.lookups(), 1, 'katilmamis baglantida rol jetondan bir kez okunur');
  assert.ok(L.lines.some((l) => l.includes('komite s_bilinen profil p_katilmadan')), L.lines.join('\n'));
});

test('tembel rol bakisi: esik altinda profil aranmaz; asinca bir kez (saniyede en cok bir) aranir, Kriz Masasi esikleri gecerli', () => {
  const L = limiter();
  L.staff.add('s_1|p_adm');
  const conn = fakeConn();
  L.lim.attach(conn);
  const sock = fakeSocket();
  L.lim.bind(conn, { socket: sock, sessionId: 's_1', profileId: 'p_adm' });
  for (let i = 0; i < 10; i++) send(conn, '2["op",{}]');
  assert.equal(L.lookups(), 0, 'delege esiginin altinda arama yok');
  for (let i = 0; i < 60; i++) assert.equal(send(conn, '2["op",{}]'), '2["op",{}]', 'Kriz Masasi 100 olaya kadar islenir');
  assert.equal(L.lookups(), 1, 'ayni saniyede tek arama');
  L.tick(1000);
  send(conn, '2["op",{}]');
  assert.equal(L.lookups(), 2, 'saniye sonra yeniden bakilir (rol degisikligi gorulur)');
  // rol dusurulurse bir sonraki bakista delege esigi
  L.staff.delete('s_1|p_adm');
  L.tick(1000);
  // pencerede 72 olay var: delege sert esigini (20) asar, dusurulen Kriz Masasi bir sonraki pakette kesilir
  assert.equal(send(conn, '2["op",{}]'), '2["zm:limit"]', 'dusurulen Kriz Masasi delege esigine iner');
  assert.equal(sock.disconnects, 1, 'delege sert esigi uygulandi');
});

test('Kriz Masasi bayt esigi: delege sert bayt esigini asan tek paket (buyuk ice aktarma) kesilmez', () => {
  const L = limiter();
  L.staff.add('s_1|p_adm');
  const conn = fakeConn();
  L.lim.attach(conn);
  const sock = fakeSocket();
  L.lim.bind(conn, { socket: sock, sessionId: 's_1', profileId: 'p_adm' });
  const big = `21["op",{"kind":"bulk:import","d":"${'q'.repeat(8000)}"}]`;
  assert.equal(send(conn, big), big, 'islenir');
  assert.equal(sock.disconnects, 0);
  assert.equal(L.lookups(), 1);
});

test('jeton toplami: ayni jetonun iki baglantisi tek tek esik altinda ama toplam 2 x sert esigi asinca ikisi de kesilir, tek vurus', () => {
  const L = limiter();
  const c = [fakeConn(), fakeConn(), fakeConn()];
  const s = c.map(() => fakeSocket());
  c.forEach((conn, i) => { L.lim.attach(conn); L.lim.bind(conn, { socket: s[i], sessionId: 's_1', profileId: 'p_del' }); });
  // her biri 14 olay (sert 20'nin altinda); toplam 42 > 40
  for (let i = 0; i < 14; i++) for (const conn of c) send(conn, '2["x"]');
  assert.deepEqual(s.map((x) => x.disconnects), [1, 1, 1], 'jetonun butun baglantilari kesildi');
  assert.ok(L.lines.some((l) => l.includes('jeton toplamı')));
  assert.equal(L.lim.counts().tokenHard, 1);
  // baska jetonun baglantisi etkilenmez
  const other = fakeConn(TOKEN_B);
  L.lim.attach(other);
  const so = fakeSocket();
  L.lim.bind(other, { socket: so, sessionId: 's_1', profileId: 'p_del' });
  for (let i = 0; i < 9; i++) send(other, '2["x"]');
  assert.equal(so.disconnects, 0);
});

test('jeton toplami yumusak: toplam 2 x yumusak esigi asinca paket etkisizlesir, baglantilar acik', () => {
  const L = limiter();
  const a = fakeConn();
  const b = fakeConn();
  const sa = fakeSocket();
  const sb = fakeSocket();
  L.lim.attach(a); L.lim.bind(a, { socket: sa, sessionId: 's_1', profileId: 'p_del' });
  L.lim.attach(b); L.lim.bind(b, { socket: sb, sessionId: 's_1', profileId: 'p_del' });
  for (let i = 0; i < 10; i++) { send(a, '2["x"]'); send(b, '2["x"]'); }
  assert.equal(send(a, '2["x"]'), '2["zm:limit"]', 'toplam 21 > 20: etkisizlesti (baglanti tek basina 11)');
  assert.equal(sa.disconnects + sb.disconnects, 0);
});

test('jeton toplami (S-3): kesilen baglantinin payi pencere boyunca toplamda kalir; canli baglantilar acik ama yumusak kademede', () => {
  const L = limiter();
  const [a, b, c, d] = [fakeConn(), fakeConn(), fakeConn(), fakeConn()];
  const s = [a, b, c, d].map((conn) => { L.lim.attach(conn); const x = fakeSocket(); L.lim.bind(conn, { socket: x, sessionId: 's_1', profileId: 'p_del' }); return x; });
  for (let i = 0; i < 6; i++) for (const conn of [b, c, d]) send(conn, '2["x"]');
  // a tek basina sert esige gider; jeton toplami 18 + 21 = 39 (40'in altinda)
  for (let i = 0; i < 21; i++) send(a, '2["x"]');
  assert.equal(s[0].disconnects, 1);
  assert.equal(L.lim._recOf(a).token.ring.events, 39, 'a\'nin payi toplamda kaldi (geri verilseydi sonraki baglanti tam butceyle baslardi)');
  // b tek basina yumusak esigin (10) altinda; toplam 40 > 20: jeton yumusak esigi, baglantilar acik
  assert.equal(send(b, '2["x"]'), '2["zm:limit"]');
  assert.deepEqual(s.slice(1).map((x) => x.disconnects), [0, 0, 0]);
  // pencere kayinca toplam bosalir, canli baglantilar yeniden islenir
  L.tick(10_000);
  assert.equal(send(c, '2["x"]'), '2["x"]');
  // kayan pencere yerine payi geri verilseydi: toplam 18 + 1, sonraki iki paket islenirdi; burada toplam 41 > 40 keser
  const L2 = limiter();
  const [e, f] = [fakeConn(TOKEN_B), fakeConn(TOKEN_B)];
  const sf = [e, f].map((conn) => { L2.lim.attach(conn); const x = fakeSocket(); L2.lim.bind(conn, { socket: x, sessionId: 's_1', profileId: 'p_del' }); return x; });
  for (let i = 0; i < 9; i++) send(f, '2["x"]');
  for (let i = 0; i < 21; i++) send(e, '2["x"]');
  for (let i = 0; i < 11 && !sf[1].disconnects; i++) send(f, '2["x"]'); // f tek basina 20 (sert esik 20'yi asmaz)
  assert.equal(sf[1].disconnects, 1, 'kesilenin payi toplamda: canli sekme sel surdurunce jeton toplami keser');
});

test('S-3: onceden acilmis alti soket sirayla sel yapsa da jeton basina islenen paket 2 x yumusak esigi gecmez', () => {
  const L = limiter();
  const conns = Array.from({ length: 6 }, () => fakeConn());
  const socks = conns.map((conn) => { L.lim.attach(conn); const x = fakeSocket(); L.lim.bind(conn, { socket: x, sessionId: 's_1', profileId: 'p_del' }); return x; });
  let processed = 0;
  conns.forEach((conn, i) => {
    for (let k = 0; k < 50 && !socks[i].disconnects; k++) if (send(conn, '21["op",{}]') !== '21["zm:limit"]') processed++;
  });
  assert.ok(processed <= 2 * 10, `islenen ${processed} (tek baglanti yumusak esigi 10, jeton tavani 20)`);
  assert.deepEqual(socks.map((x) => x.disconnects), [1, 1, 1, 1, 1, 1], 'butun soketler kesildi');
  assert.ok(L.lim.counts().tokenHard >= 1, 'jeton toplami kesmesi tetiklendi');
});

test('S-1 / U-1: Kriz Masasinin yeni sekmesi buyuk ice aktarmadan sonra baglanir; rol jetondan, CONNECT gecer, calisan sekme kesilmez', () => {
  for (const total of [2500, 4500]) { // delege jeton yumusak (2000) ile sert (4000) arasi ve sert ustu
    const L = limiter();
    L.staff.add('s_bilinen|p_katilmadan'); // TOKEN_A'nin profili Kriz Masasi
    const a = fakeConn();
    L.lim.attach(a);
    const sa = fakeSocket();
    L.lim.bind(a, { socket: sa, sessionId: 's_bilinen', profileId: 'p_katilmadan' });
    const big = `21["op",{"kind":"bulk:import","d":"${'q'.repeat(total)}"}]`;
    assert.equal(send(a, big), big, 'ice aktarma islendi');
    // ayni jetonla yeni sekme ya da sayfa yenileme: ad alanina katilmamis baglantinin ilk paketi CONNECT
    const b = fakeConn();
    L.lim.attach(b);
    // CONNECT'ten once gelen kalp atisi jeton toplamina girer: rol jetondan okunmasaydi delege esigiyle olculurdu
    send(b, 'probe', 'pong');
    assert.equal(b.closed + sa.disconnects, 0, `${total}: CONNECT oncesi paket delege esigine takilmadi`);
    assert.equal(send(b, '0{"token":"x"}'), '0{"token":"x"}', `${total}: CONNECT etkisizlesmedi`);
    assert.equal(b.closed, 0, `${total}: yeni sekme kesilmedi`);
    assert.equal(sa.disconnects, 0, `${total}: calisan sekme kesilmedi`);
    const sb = fakeSocket();
    L.lim.bind(b, { socket: sb, sessionId: 's_bilinen', profileId: 'p_katilmadan' });
    assert.equal(send(b, '22["op",{}]'), '22["op",{}]', 'yeni sekmenin islemi Kriz Masasi esigiyle islenir');
    assert.equal(L.lines.length, 0, L.lines.join('\n'));
  }
});

test('S-1: delege jetonunun yeni baglantisi CONNECT ile baglanir ama jeton toplami yumusak kademedeyse islemi etkisizlesir', () => {
  const L = limiter();
  const [a, b] = [fakeConn(TOKEN_B), fakeConn(TOKEN_B)];
  for (const conn of [a, b]) { L.lim.attach(conn); L.lim.bind(conn, { socket: fakeSocket(), sessionId: 's_1', profileId: 'p_del' }); }
  send(a, `2["op","${'x'.repeat(1100)}"]`);
  send(b, `2["op","${'x'.repeat(1100)}"]`);
  const c = fakeConn(TOKEN_B);
  L.lim.attach(c);
  assert.equal(send(c, '0'), '0', 'CONNECT gecer');
  assert.equal(c.closed, 0);
  const sc = fakeSocket();
  L.lim.bind(c, { socket: sc, sessionId: 's_1', profileId: 'p_del' });
  assert.equal(send(c, '23["op",{}]'), '23["zm:limit"]', 'delege jeton toplami (2200 > 2000) yumusak');
  // ayni baglantida ikinci CONNECT yumusak kademede yine keser (istisna yalniz ilk CONNECT)
  send(c, '0');
  assert.equal(sc.disconnects, 1, 'ikinci CONNECT keser');
});

test('S-4: yoklama (polling) baglantisi kesilirken el sikisma isteginin HTTP soketi duraklatilmaz ve yok edilmez', async () => {
  const L = limiter();
  const conn = fakeConn();
  conn.transport = { name: 'polling' }; // ws yok; request.socket keep-alive soketi
  conn.request.url = `/socket.io/?EIO=4&transport=polling&zt=${TOKEN_A}`;
  L.lim.attach(conn);
  const sock = fakeSocket();
  L.lim.bind(conn, { socket: sock, sessionId: 's_1', profileId: 'p_del' });
  for (let i = 0; i < 21; i++) send(conn, '2["x"]');
  assert.equal(sock.disconnects, 1, 'baglanti kesildi');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(conn.raw.paused, 0, 'HTTP soketi duraklatilmadi');
  assert.equal(conn.raw.destroyed, 0, 'HTTP soketi yok edilmedi');
});

test('S-2: yoklama govdesindeki paket sayisi cozulmeden sayilir; esigi asan govde cozulmez, baglanti kesilir', () => {
  const L = limiter();
  const mk = () => {
    const conn = fakeConn();
    conn.request.url = `/socket.io/?EIO=4&transport=polling&zt=${TOKEN_A}`;
    const tr = { name: 'polling', decoded: 0, onData(data) { this.decoded += String(data).split('\x1e').length; } };
    conn.transport = tr;
    L.lim.attach(conn);
    const sock = fakeSocket();
    L.lim.bind(conn, { socket: sock, sessionId: 's_1', profileId: 'p_del' });
    return { conn, tr, sock };
  };
  const ok = mk();
  ok.tr.onData(Array(5).fill('42["x"]').join('\x1e'));
  assert.equal(ok.tr.decoded, 5, 'kucuk govde olagan yoldan cozuldu');
  assert.equal(ok.sock.disconnects, 0);
  const bad = mk();
  bad.tr.onData(Array(100_000).fill('6').join('\x1e'));
  assert.equal(bad.tr.decoded, 0, 'sel govdesi cozulmedi');
  assert.equal(bad.sock.disconnects, 1, 'baglanti kesildi');
  assert.ok(L.lines.some((l) => /yoklama gövdesinde çok paket.*too many packets in one polling body/.test(l)), L.lines.join('\n'));
  // Kriz Masasi esigi: delege sert esigini asan ama Kriz Masasi esiginin altindaki govde cozulur
  L.staff.add('s_1|p_adm');
  const adm = mk();
  L.lim.bind(adm.conn, { socket: adm.sock, sessionId: 's_1', profileId: 'p_adm' });
  adm.tr.onData(Array(50).fill('42["x"]').join('\x1e'));
  assert.equal(adm.tr.decoded, 50);
  assert.equal(adm.sock.disconnects, 0);
});

test('V-1: kesilen yoklama baglantisina ayni tasiyicidan gelen sonraki govdeler hic cozulmez (buyuk ya da kucuk)', () => {
  const L = limiter();
  const conn = fakeConn();
  conn.request.url = `/socket.io/?EIO=4&transport=polling&zt=${TOKEN_A}`;
  const tr = { name: 'polling', decoded: 0, onData(data) { this.decoded += String(data).split('\x1e').length; } };
  conn.transport = tr;
  L.lim.attach(conn);
  const sock = fakeSocket();
  L.lim.bind(conn, { socket: sock, sessionId: 's_1', profileId: 'p_del' });
  const flood = Array(100_000).fill('6').join('\x1e');
  tr.onData(flood);
  assert.equal(sock.disconnects, 1, 'ilk govde baglantiyi kesti');
  // engine.io kapanisi bekleyen GET yoksa 30 sn erteler; bu surede ayni sid'e POST gelmeye devam eder
  tr.onData(flood);
  tr.onData(flood);
  tr.onData(Buffer.from(flood));
  tr.onData('6\x1e6');
  assert.equal(tr.decoded, 0, `kesmeden sonra hicbir govde cozulmedi (cozulen ${tr.decoded})`);
  assert.equal(L.lines.filter((l) => l.includes('yoklama gövdesinde çok paket')).length, 1, 'tek kesme satiri');
});

test('jeton toplami: dort baglantili selde toplam 2 x sert esigi asinca dordu birden kesilir, tek vurus; olagan ikinci sekme kesilmez', () => {
  const L = limiter();
  const [a, b, c, d] = [fakeConn(), fakeConn(), fakeConn(), fakeConn()];
  const s = [a, b, c, d].map((conn) => { L.lim.attach(conn); const x = fakeSocket(); L.lim.bind(conn, { socket: x, sessionId: 's_1', profileId: 'p_del' }); return x; });
  for (let i = 0; i < 7; i++) for (const conn of [b, c, d]) send(conn, '2["x"]');
  for (let i = 0; i < 21; i++) send(a, '2["x"]');
  assert.deepEqual(s.map((x) => x.disconnects), [1, 1, 1, 1], 'toplam 41 > 40: hepsi kesildi');
  const k = L.lim._recOf(a).token;
  assert.equal(k.strikes.length, 1, 'tek vurus');
  // olagan ikinci sekme: 3 olay, birinci sekme sel yapip kesilir, ikinci acik kalir
  const L2 = limiter();
  const x = fakeConn(TOKEN_B);
  const y = fakeConn(TOKEN_B);
  const sx = fakeSocket();
  const sy = fakeSocket();
  L2.lim.attach(x); L2.lim.bind(x, { socket: sx, sessionId: 's_1', profileId: 'p_del' });
  L2.lim.attach(y); L2.lim.bind(y, { socket: sy, sessionId: 's_1', profileId: 'p_del' });
  for (let i = 0; i < 3; i++) send(y, '2["x"]');
  for (let i = 0; i < 21; i++) send(x, '2["x"]');
  assert.equal(sx.disconnects, 1);
  assert.equal(sy.disconnects, 0, 'olagan ikinci sekme kesilmedi');
});

test('tekrar bekletmesi: 10 dakikada 3 kesmede jeton 60 sn bekletilir, sonra serbest; yeniden baglanan soket kesilmez', () => {
  const L = limiter();
  const cutOnce = () => {
    const conn = fakeConn();
    L.lim.attach(conn);
    const sock = fakeSocket();
    L.lim.bind(conn, { socket: sock, sessionId: 's_1', profileId: 'p_del' });
    for (let i = 0; i < 21; i++) send(conn, '2["x"]');
    assert.equal(sock.disconnects, 1);
    conn.emit('close');
    // yeni baglanti hemen kesilmez: ilk CONNECT gecer, islemi pencere bosalana kadar yumusak kademede (S-3)
    const fresh = fakeConn();
    L.lim.attach(fresh);
    assert.equal(send(fresh, '0'), '0', 'CONNECT gecer');
    const fs = fakeSocket();
    L.lim.bind(fresh, { socket: fs, sessionId: 's_1', profileId: 'p_del' });
    send(fresh, '2["x"]');
    assert.equal(fs.disconnects, 0, 'yeniden baglanan soket hemen kesilmez');
    fresh.emit('close');
  };
  cutOnce();
  L.tick(60_000);
  cutOnce();
  assert.equal(L.lim.isBlocked(tokenHashOf(TOKEN_A)), false, 'iki kesme: bekletme yok');
  L.tick(60_000);
  cutOnce();
  assert.equal(L.lim.isBlocked(tokenHashOf(TOKEN_A)), true, 'ucuncu kesme: bekletildi');
  assert.equal(L.lim.isBlocked(tokenHashOf(TOKEN_B)), false, 'baska jeton etkilenmez');
  assert.ok(L.lines.some((l) => /3 kesme, yeni bağlantı 60 sn bekletiliyor/.test(l)));
  L.tick(59_000);
  assert.equal(L.lim.isBlocked(tokenHashOf(TOKEN_A)), true);
  L.tick(1_001);
  assert.equal(L.lim.isBlocked(tokenHashOf(TOKEN_A)), false, '60 sn sonra serbest');
  // 10 dakika gecince eski vuruslar unutulur: tek kesme bekletmez
  L.tick(11 * 60_000);
  cutOnce();
  assert.equal(L.lim.isBlocked(tokenHashOf(TOKEN_A)), false);
});

test('jeton tablosu tavani: keysMax dolunca baglantisi olmayan eski kayitlar duser', () => {
  const L = limiter({ keysMax: 5 });
  for (let i = 0; i < 12; i++) {
    const conn = fakeConn(String(i).padStart(30, 'k'));
    L.lim.attach(conn);
    conn.emit('close');
  }
  assert.ok(L.lim.counts().tokens <= 5, `tablo ${L.lim.counts().tokens}`);
  // bagli jetonlar tavan yuzunden atilmaz
  const live = [];
  for (let i = 0; i < 5; i++) { const conn = fakeConn(String(i).padStart(30, 'L')); L.lim.attach(conn); live.push(conn); }
  const extra = fakeConn('e'.repeat(30));
  L.lim.attach(extra);
  assert.ok(L.lim.counts().tokens <= 6);
});

test('rejection: rateLimited kodu, iki dilli metin, retryMs 1-10 sn', () => {
  const L = limiter();
  const conn = fakeConn();
  L.lim.attach(conn);
  L.lim.bind(conn, { socket: fakeSocket(), sessionId: 's_1', profileId: 'p_del' });
  for (let i = 0; i < 15; i++) send(conn, '2["x"]');
  const r = L.lim.rejection(conn);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'rateLimited');
  assert.equal(r.error, LIMIT_TEXTS.rateLimited[0]);
  assert.equal(r.errorEn, LIMIT_TEXTS.rateLimited[1]);
  assert.ok(r.retryMs >= 1000 && r.retryMs <= 10000);
  // butun olaylar ayni saniyede: pencere 10 sn sonra bosalir
  assert.equal(r.retryMs, 10000);
  // bilinmeyen baglanti
  assert.equal(L.lim.rejection(fakeConn()).retryMs, 1000);
});

// ---------------------------------------------------------------- ayar

test('ZORBY_EVENT_LIMIT_SCALE: bos 1, 0 kapali, 1-20 carpan, aralik disi kirpilir, gecersiz 1 (uyari icin isaretli)', () => {
  assert.deepEqual(eventLimitScaleFromEnv({}), { scale: 1, raw: '', invalid: false, clamped: false });
  assert.equal(eventLimitScaleFromEnv({ ZORBY_EVENT_LIMIT_SCALE: '0' }).scale, 0);
  assert.equal(eventLimitScaleFromEnv({ ZORBY_EVENT_LIMIT_SCALE: '1' }).scale, 1);
  assert.equal(eventLimitScaleFromEnv({ ZORBY_EVENT_LIMIT_SCALE: '20' }).scale, 20);
  assert.equal(eventLimitScaleFromEnv({ ZORBY_EVENT_LIMIT_SCALE: '2.5' }).scale, 2.5);
  assert.deepEqual(eventLimitScaleFromEnv({ ZORBY_EVENT_LIMIT_SCALE: '50' }), { scale: 20, raw: '50', invalid: false, clamped: true });
  assert.deepEqual(eventLimitScaleFromEnv({ ZORBY_EVENT_LIMIT_SCALE: '0.5' }), { scale: 1, raw: '0.5', invalid: false, clamped: true });
  assert.deepEqual(eventLimitScaleFromEnv({ ZORBY_EVENT_LIMIT_SCALE: 'abc' }), { scale: 1, raw: 'abc', invalid: true, clamped: false });
  assert.equal(eventLimitScaleFromEnv({ ZORBY_EVENT_LIMIT_SCALE: '-3' }).invalid, true);
  // resolve: varsayilanlar SPEC tablosu
  const d = resolveEventLimits(undefined, { env: {} });
  assert.deepEqual([d.soft, d.hard, d.softBytes, d.hardBytes], [250, 500, 8 * MB, 16 * MB]);
  assert.deepEqual([d.adminSoft, d.adminHard, d.adminSoftBytes, d.adminHardBytes], [3000, 6000, 64 * MB, 96 * MB]);
  assert.equal(d.windowMs, 10000);
  assert.equal(d.tokenFactor, 2);
  assert.equal(resolveEventLimits(undefined, { env: { ZORBY_EVENT_LIMIT_SCALE: '0' } }), null, '0 kapatir');
  assert.equal(resolveEventLimits(false, { env: {} }), null);
  assert.equal(resolveEventLimits(0, { env: {} }), null);
  const s = resolveEventLimits(undefined, { env: { ZORBY_EVENT_LIMIT_SCALE: '20' } });
  assert.deepEqual([s.soft, s.hard, s.softBytes, s.adminHardBytes], [5000, 10000, 160 * MB, 1920 * MB]);
  assert.equal(s.windowMs, 10000, 'pencere carpilmaz');
  // nesne verilirse ortam okunmaz
  const o = resolveEventLimits({ soft: 3, hard: 6 }, { env: { ZORBY_EVENT_LIMIT_SCALE: '0' } });
  assert.deepEqual([o.soft, o.hard, o.softBytes], [3, 6, 8 * MB]);
  // paket tavani buyutulmusse Kriz Masasi bayt esigi buyur (tek ice aktarma kesilmez)
  const big = resolveEventLimits(undefined, { env: {}, socketMaxBytes: 200 * MB });
  assert.equal(big.adminSoftBytes, 500 * MB);
  assert.equal(big.adminHardBytes, 750 * MB);
  assert.equal(big.softBytes, 8 * MB, 'delege bayt esigi paket tavanindan bagimsiz');
});

// ---------------------------------------------------------------- gunluk

test('gunluk tavani: butun sunucuda dakikada en cok 30 satir, fazlasi dakika sonunda tek ozet satiri', () => {
  const L = limiter({ logPerMin: 30 });
  for (let i = 0; i < 45; i++) {
    const conn = fakeConn(String(i).padStart(30, 'g'));
    L.lim.attach(conn);
    L.lim.bind(conn, { socket: fakeSocket(), sessionId: 's_1', profileId: `p_${i}` });
    for (let k = 0; k < 11; k++) send(conn, '2["x"]');
  }
  assert.equal(L.lines.length, 30, 'dakikada 30 satir');
  assert.equal(L.lim.counts().suppressed, 15);
  L.tick(60_000);
  const conn = fakeConn('h'.repeat(30));
  L.lim.attach(conn);
  L.lim.bind(conn, { socket: fakeSocket(), sessionId: 's_1', profileId: 'p_yeni' });
  for (let k = 0; k < 11; k++) send(conn, '2["x"]');
  assert.equal(L.lines[30], '[sınır] son dakikada 15 satır bastırıldı / [limit] 15 lines suppressed in the last minute');
  assert.match(L.lines[31], /p_yeni/);
});

test('profil satiri (K-22): ayni profil 10 dakikada 10 kez kesilince ayri tek satir', () => {
  const L = limiter({ logPerMin: 1000 });
  for (let i = 0; i < 10; i++) {
    const conn = fakeConn(String(i).padStart(30, 'p'));
    L.lim.attach(conn);
    L.lim.bind(conn, { socket: fakeSocket(), sessionId: 's_1', profileId: 'p_ortak' });
    for (let k = 0; k < 21; k++) send(conn, '2["x"]');
    L.tick(30_000);
  }
  const prof = L.lines.filter((l) => l.includes('10 dakikada 10 kesme'));
  assert.equal(prof.length, 1, L.lines.join('\n'));
  assert.match(prof[0], /komite s_1 profil p_ortak: 10 dakikada 10 kesme/);
  assert.match(prof[0], /10 cuts in 10 minutes/);
});

// ---------------------------------------------------------------- metinler

const TR_TUR = /(^|[^\p{L}])[Tt]ur(lar)?(ı|u|ın|un|a|da|dan|daki|la|ıyla|uyla|ının|unun|ına|una|ında|unda|ından|undan|ını|unu|lu|suz)?(?![\p{L}])/u;
const EN_ROUND = /\bround(s)?\b/i;

test('metinler iki dilli, em dash yok, "tur" / "round" yok, Turkce harfler dogru', () => {
  for (const [k, [tr, en]] of Object.entries(LIMIT_TEXTS)) {
    assert.ok(tr && en && tr !== en, k);
    for (const s of [tr, en]) {
      assert.doesNotMatch(s, /—/, `${k}: em dash`);
      assert.doesNotMatch(s, TR_TUR, k);
      assert.doesNotMatch(s, EN_ROUND, k);
    }
    assert.match(tr, /[çğıöşü]/, `${k}: Turkce harf`);
    assert.doesNotMatch(tr, /auth/i, 'istemci /auth/i gorurse oturumu kapatir');
  }
});
