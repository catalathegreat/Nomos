// Nomos: kurgusal Model BM kriz haritasi (zararsiz masa oyunu). SPEC-v48 D: sunucu yeni acilmisken 110 ayri giris. Izleyici basina is
// azalir (kopya, kart ve tel baytlari paylasilir), izleyicinin gordugu degismez; hazirlik baglanti kabul edilmeden once yapilir.
// Sure olculmez: sayilan is ve sonucun ayniligi sinanir (olcumler docs/denetim/v48-2026-12-19/kol-d.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io } from 'socket.io-client';
import { filterStateFor, linkGovViews, HIDDEN_OWNER } from '../../shared/visibility.js';
import { econView } from '../../shared/econ-link.js';
import { worldInputs } from '../../shared/world-inputs.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';
import { wireContext, wireParser, stateText, stateWarmer } from '../../server/state-wire.js';
import { landWarmer } from '../../server/land-occupied.js';
import { buildFullState } from '../../server/realtime.js';
import { makeProfile } from '../../server/ops.js';
import { hashPassword } from '../../server/auth.js';
import { startServer } from '../../server/index.js';
import { scene, box, PUB } from '../yardimcilar/v46-toprak-ortak.js';

const plain = (v) => JSON.parse(JSON.stringify(v));
const only = (...p) => ({ mode: 'custom', allowedProfiles: p.map((x) => x.id), allowedGroups: [] });
const point = (x, y) => ({ type: 'Point', coordinates: [x, y] });

// Iki dusman taraf, Suriye'nin tesisleri (biri isgalde), kendiliginden adli birlikler, gizli bir devlet
function committee({ people = 0 } = {}) {
  const c = scene({ countries: ['TUR', 'SYR', 'IRQ', 'GRC'], fill: true });
  const add = (username) => { const p = makeProfile({ username, displayName: username, role: 'delegate', passHash: 'x' }); c.s.profiles.push(p); return p; };
  const [foe, other, ally] = [add('rakip'), add('ucuncu'), add('yandas')]; // yandas: Suriye'nin tarafinda, delegasyonunda degil
  const crowd = Array.from({ length: people }, (_, i) => add(`kisi${i}`));
  const type = c.act('unitType:create', { unitType: { name: 'P', category: 'infantry' } }).data.unitType.id;
  const party = (name, country, who) => {
    const { id } = c.act('faction:create', { faction: { name, parties: { profiles: who.map((p) => p.id), groups: [] } } }).data.faction;
    c.act('faction:update', { id, patch: { country } });
    return id;
  };
  const [a, b] = [party('Suriye', 'SYR', [c.syr, ally]), party('Rakip', 'TUR', [foe])];
  c.act('faction:relations', { set: [{ a, b, relation: 'hostile' }] });
  const marker = (title, at, o = {}) => c.act('item:create', { item: { type: 'marker', layerId: c.layer, title, geometry: at, visibility: PUB, ...o } }).data.item.id;
  const unit = (f, count, at, o = {}) => marker('Birlik', at, { factionId: f, forces: [{ typeId: type, count }], ...o });
  const plant = (owner, at) => marker('Tesis', at, { economy: { kind: 'factory', owner, income: 500, upkeep: 20, note: 'gizli rakam' } });
  return { ...c, foe, other, ally, crowd, a, b, marker, unit, plant };
}

test('izleyici sayisi artinca oge kopyasi yeniden kurulmaz: tesis ve kendiliginden adli birlik de paylasilir', () => {
  const c = committee({ people: 40 });
  for (let i = 0; i < 10; i++) {
    c.plant('SYR', point(38 + i / 10, 35));
    const id = c.unit(c.a, 900, point(37 + i / 10, 34.5));
    const it = c.s.items.find((x) => x.id === id);
    Object.assign(it, { title: `Suriye ${i + 1}. Tugay`, cover: { party: 'Suriye', f: c.a, name: 'Tugay' } });
  }
  const st = buildFullState(c.s);
  let built = 0;
  const ctx = { ...wireContext(st), twinOf: (_, v) => { built++; return v; } };
  const people = [c.syr, c.foe, c.other, ...c.crowd];
  const views = people.map((p) => filterStateFor(st, p, ctx));
  views.forEach((v, i) => assert.deepEqual(plain(v), plain(filterStateFor(st, people[i])), people[i].username));
  assert.ok(built <= st.items.length * 2, `${people.length} izleyici, ${st.items.length} oge: ${built} kopya kuruldu (sahibi ve otekiler)`);
  // sahibi rakamlari ve numarali adi okur, oteki okumaz
  const [own, rival] = views;
  assert.ok(own.items.some((x) => x.economyView && x.economyView.income === 500) && own.items.some((x) => x.title === '1. Tugay'));
  assert.ok(!JSON.stringify(rival.items).includes('gizli rakam') && rival.items.some((x) => x.title === 'Tugay') && !rival.items.some((x) => x.title === '1. Tugay'));
});

test('paylasilan tesis kopyasi sizdirmaz: isgali belirleyen birligi ve sahibi olan gizli devleti gormeyen okumaz, sira ne olursa olsun', () => {
  const c = committee();
  const plant = c.plant('SYR', point(38, 35));
  c.unit(c.b, 9000, point(38.02, 35), { visibility: only(c.syr, c.foe) });
  const land = c.state(box(20, 30, 22, 32), { visibility: only(c.foe) });
  const hidden = c.plant(land, point(21, 31));
  const worn = c.unit(c.a, 900, point(36.5, 34.5));
  c.s.items.find((x) => x.id === worn).toll = { f: c.a, o: 'SYR', cost: 777, code: 'SYP' }; // yerine koyma tutari: yalniz delegasyon
  const st = buildFullState(c.s);
  const people = [c.syr, c.foe, c.other, c.ally, PUBLIC_VIEWER];
  for (const order of [people, [...people].reverse()]) {
    const ctx = wireContext(st);
    for (const p of order) {
      const view = filterStateFor(st, p, ctx);
      const of = (id) => view.items.find((x) => x.id === id).economyView;
      assert.equal(of(plant).state, [c.syr, c.foe].includes(p) ? 'occupied' : undefined, p.username);
      assert.equal(of(plant).income, p === c.syr ? 500 : undefined, p.username);
      assert.equal((view.items.find((x) => x.id === worn).tollView || {}).cost, p === c.syr ? 777 : undefined, p.username);
      assert.equal(of(hidden).owner, p === c.foe ? land : HIDDEN_OWNER, p.username);
      assert.deepEqual(plain(view), plain(filterStateFor(st, p)), p.username);
    }
  }
});

test('ulke karti oteki izleyicilerde tek nesnedir; delegasyonun kopyasi ve gizli kimlik tasiyan kart ayri kurulur', () => {
  const c = committee();
  const land = c.state(box(20, 30, 22, 32), { visibility: only(c.foe) });
  c.act('gov:update', { id: 'IRQ', patch: { relations: [{ name: 'Gizli Ülke', code: land, score: 2 }] } });
  const st = buildFullState(c.s);
  for (const order of [[c.foe, c.other, c.syr], [c.syr, c.other, c.foe]]) {
    const ctx = wireContext(st);
    const v = new Map(order.map((p) => [p, filterStateFor(st, p, ctx).govs]));
    for (const p of order) assert.deepEqual(plain(v.get(p)), plain(filterStateFor(st, p).govs), p.username);
    assert.equal(v.get(c.foe).TUR, v.get(c.other).TUR, 'ayni kart bir kez kurulur');
    assert.notEqual(v.get(c.syr).SYR, v.get(c.other).SYR);
    assert.ok(v.get(c.syr).SYR.money && !v.get(c.other).SYR.money, 'aylik dokum yalniz delegasyona');
    assert.ok(JSON.stringify(v.get(c.foe).IRQ).includes(land) && !JSON.stringify(v.get(c.other).IRQ).includes(land));
  }
});

test('masa birlik tasiyinca ulke kartlari yeniden hesaplanmaz; girdisi degisen kart degisir', () => {
  const c = committee();
  c.plant('SYR', point(38, 35));
  const tank = c.unit(c.b, 9000, point(30, 39));
  c.s.settings = { ...c.s.settings, fx: { ...c.s.settings.fx, rates: { ...(c.s.settings.fx || {}).rates, SYP: 100 } } };
  let n = 0;
  linkGovViews((card, o) => { if (o.brief) n++; return econView(card, o); }, worldInputs);
  try {
    const see = () => {
      n = 0;
      const st = buildFullState(c.s);
      const shared = plain(filterStateFor(st, c.other, wireContext(st)));
      const built = n;
      assert.deepEqual(shared, plain(filterStateFor(st, c.other)));
      return { built, govs: JSON.stringify(shared.govs) };
    };
    const move = (x, y) => c.act('item:update', { id: tank, patch: { geometry: point(x, y) } });
    const was = see();
    assert.ok(was.built >= 4);
    move(31, 39);
    assert.equal(see().built, 0, 'kartlarin girdisi ayni');
    move(38.02, 35); // tesis isgal altinda: yalniz sahibinin karti
    assert.equal(see().built, 1);
    c.s.settings = { ...c.s.settings, gameDate: '2026-03-01' }; // kartlar ayni, yalniz tarih
    assert.ok(see().built >= 4);
    const budget = { ...c.s.govs.SYR.econ, budget: 5_000_000_000 };
    for (const [ad, act] of [
      ['kart', () => c.act('gov:update', { id: 'SYR', patch: { econ: budget } })],
      ['gizli bolum', () => c.act('gov:update', { id: 'SYR', patch: { secret: ['econ'] } })],
      ['kur', () => c.act('fx:update', { rates: { SYP: 250 } })],
      ['tarih', () => c.act('session:update', { patch: { settings: { gameDate: '2026-05-01' } } })],
    ]) {
      const before = see().govs;
      act();
      const now = see();
      assert.ok(now.built > 0, ad);
      if (ad !== 'kur') assert.notEqual(now.govs, before, ad);
    }
  } finally { linkGovViews(econView, worldInputs); }
});

test('ilk izleyicinin isi onceden ve dilimle yapilir; sonucu degistirmez', () => {
  const c = committee();
  c.plant('SYR', point(38, 35));
  const st = buildFullState(c.s);
  const ctx = wireContext(st);
  const step = stateWarmer(() => ({ st, ctx }));
  assert.equal(step(0), false, 'sure yok: sonraki dilime kalir');
  while (!step(25));
  assert.equal(ctx.linkCache.size, Object.keys(st.govs).length, 'butun ulke kartlari hazir');
  for (const p of [c.syr, c.other]) assert.equal(stateText(filterStateFor(st, p, ctx)), JSON.stringify(filterStateFor(st, p)), p.username);
});

const save = (root, s) => {
  fs.mkdirSync(path.join(root, 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(root, 'sessions', `${s.id}.json`), JSON.stringify(s));
};
const open = (root, o = {}) => startServer({ port: 0, host: '127.0.0.1', quiet: true, dataDir: root, backupIntervalMs: 0, mediaSweepMs: 0, idleSweepMs: 0, localBackup: false, ...o });

test('sunucu baglanti kabul ettiginde haritanin il dosyalari okunmustur', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v48d-'));
  const c = committee();
  c.unit(c.a, 9, point(175.5, -38.5)); // Yeni Zelanda: baska sinamanin okumadigi dosya
  save(root, c.s);
  const real = fs.readFileSync;
  let srv = null;
  let late = 0;
  try {
    srv = await open(root, { warmMs: 60000 }); // sinama yavas makinede de kesin bitsin; urunde en cok 1 sn
    fs.readFileSync = (f, ...a) => { if (String(f).endsWith('NZL.json')) late++; return real(f, ...a); };
    assert.equal(landWarmer(srv.db.get(c.s.id))(60000), true);
    assert.equal(late, 0, 'il dosyasi giris akinina kalmaz');
  } finally {
    fs.readFileSync = real;
    if (srv) await srv.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('WebSocket hazir cerceveyi, yoklama baglantisi ayni metni alir; ayni girisin iki sekmesi de', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v48d-'));
  const c = committee();
  c.plant('SYR', point(38, 35));
  c.marker('Şırnak "ğüşiöç" \\ \u{1F6A2}', point(42, 37.5));
  c.s.code = 'KRZ482';
  c.other.passHash = await hashPassword('deneme-48');
  save(root, c.s);
  let srv = null;
  const socks = [];
  try {
    srv = await open(root, { warmMs: 60000 });
    let cards = 0;
    linkGovViews((...a) => { cards++; return econView(...a); }, worldInputs);
    const frames = [];
    srv.io.engine.on('connection', (conn) => conn.on('packetCreate', (p) => { if (p.options && p.options.wsPreEncodedFrame && String(p.data).startsWith('2["state"')) frames.push(conn); }));
    const url = `http://127.0.0.1:${srv.port}`;
    const login = async () => {
      const r = await fetch(`${url}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: c.s.code, username: 'ucuncu', password: 'deneme-48' }) });
      assert.equal(r.status, 200);
      return (await r.json()).token;
    };
    const join = (token, transport) => new Promise((ok, no) => {
      const s = io(url, { auth: { token }, query: { zt: token }, transports: [transport], forceNew: true, reconnection: false });
      socks.push(s);
      s.once('state', ok);
      s.once('connect_error', no);
      s.once('disconnect', (why) => no(new Error(why))); // okunamayan ileti: asili kalmasin
    });
    const tokens = [await login(), await login(), await login()];
    const got = await Promise.all([join(tokens[0], 'websocket'), join(tokens[1], 'websocket'), join(tokens[2], 'polling')]);
    assert.equal(cards, 0, 'ulke kartlari kimse baglanmadan hazirdi');
    const want = plain(filterStateFor(buildFullState(srv.db.get(c.s.id)), c.other));
    for (const st of got) {
      const { buildId, session, ...rest } = st;
      const { session: was, ...expected } = want;
      assert.deepEqual(rest, expected);
      assert.deepEqual({ ...session, rev: 0 }, { ...was, rev: 0 });
      assert.ok(buildId);
    }
    assert.equal(frames.filter((x) => x.transport.name === 'websocket').length, 2, 'metin soket basina yeniden kodlanmaz');
  } finally {
    linkGovViews(econView, worldInputs);
    for (const s of socks) s.close();
    if (srv) await srv.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('hazir cerceve kullanilamazsa (sikistirmali baglanti) ileti duz metin olarak okunur', () => {
  const [packet] = new wireParser.Encoder().encode({ type: 2, nsp: '/', data: ['state', { items: [], govs: {}, yok: undefined, ad: 'ğ' }] });
  assert.equal(`${packet}`, '2["state",{"items":[],"govs":{},"ad":"ğ"}]');
});
