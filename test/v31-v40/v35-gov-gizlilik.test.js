// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v35 1.4 ve 1.5 gizlilik, soketten olculur: delegeye
// giden tam durumda ve yamada gizli kart, gizli bolum, tesis rakami ve gizlilik alani yok; delegasyon kartin tamamini ve kendi
// tesislerinin rakamlarini gorur; gizli devletin karti ve tesis sahibi sizmaz. SPEC-v37 1.1: kartin gorunurluk alani okunmaz;
// Kriz Masasi disindaki herkes (rakip delege, gozlemci, sunum kipi PUBLIC_VIEWER) her karti gizli bolumler ve kasa hareketleri
// olmadan gorur. Rakamlar komitenin kurgusal senaryosudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withServer } from '../yardimcilar/v17-kronoloji-ortak.js';
import { bariyer, kosulBekle } from '../yardimcilar/bekle.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor, HIDDEN_OWNER } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';

const pt = (lng = 25, lat = -22) => ({ type: 'Point', coordinates: [lng, lat] });
const SQ = { type: 'Polygon', coordinates: [[[24, -22], [26, -22], [26, -20], [24, -20], [24, -22]]] };
const SECRET_NOTE = 'Gizli maden notu Akasya';
const GOV_PRIVATE = ['visibility', 'delegation', 'secret', 'settledThrough'];

// Mesajdaki her nesnede yasak anahtar ya da metin var mi? Doner: bulunan yollar
function leaks(v, keys, texts = [], at = '') {
  const out = [];
  if (typeof v === 'string') { for (const t of texts) if (v.includes(t)) out.push(`${at}="${t}"`); return out; }
  if (Array.isArray(v)) { v.forEach((x, i) => out.push(...leaks(x, keys, texts, `${at}[${i}]`))); return out; }
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (keys.includes(k)) out.push(`${at}.${k}`);
      out.push(...leaks(x, keys, texts, `${at}.${k}`));
    }
  }
  return out;
}

async function setup(api) {
  const created = (await api.http('POST', '/api/sessions', { name: 'Ekonomi Gizlilik', adminUsername: 'masa', adminPassword: 'gizli-sifre-35g' })).data;
  const sid = created.sessionId;
  const A = await api.connect(created.token);
  const mk = async (username, role, displayName) => (await A.opOk('profile:create', { username, password: `pw-${username}-35`, role, displayName, canEdit: true })).profile;
  const d1 = await mk('botsvana', 'delegate', 'Botsvana Heyeti');
  const d2 = await mk('namibya', 'delegate', 'Namibya Heyeti');
  await mk('basin', 'observer', 'Basın');
  const login = async (u) => (await api.http('POST', '/api/login', { code: created.code, username: u, password: `pw-${u}-35` })).data.token;
  const pub = (await A.opOk('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
  const hid = (await A.opOk('layer:create', { layer: { name: 'Masa', visibility: { mode: 'admin' } } })).layer;
  const state = (await A.opOk('item:create', { item: { type: 'polygon', kind: 'state', layerId: hid.id, geometry: SQ, title: 'Gizli Devlet Ardıç' } })).item;
  await A.opOk('gov:update', { id: 'BWA', patch: {
    visibility: { mode: 'public' }, secret: ['econ', 'ledger'], delegation: { profiles: [d1.id] }, currency: 'Pula',
    econ: { budget: 1000, gdp: 5 }, welfare: { stability: 'low' }, baseIncome: 100, cabinet: [{ role: 'Maliye', name: 'Ada' }],
    extra: { econ: [{ label: 'Gizli satır', value: '1' }] },
  } });
  await A.opOk('gov:update', { id: 'ZAF', patch: { econ: { budget: 7 } } }); // eskiden yalniz Kriz Masasi; SPEC-v37: herkese
  // eski istemcinin gorunurluk yamasi yok sayilir (alan yazilmaz, kart yine herkese)
  await A.opOk('gov:update', { id: 'NAM', patch: { currency: 'Dolar', visibility: { mode: 'custom', allowedProfiles: [d2.id] } } });
  await A.opOk('gov:update', { id: state.id, patch: { currency: 'Kurgu', visibility: { mode: 'public' } } });
  const mine = (await A.opOk('item:create', { item: { type: 'marker', layerId: pub.id, geometry: pt(), title: 'Jwaneng',
    economy: { kind: 'mine', owner: 'BWA', income: 5000, upkeep: 1000, note: SECRET_NOTE } } })).item;
  const hiddenOwned = (await A.opOk('item:create', { item: { type: 'marker', layerId: pub.id, geometry: pt(26, -21), title: 'Kurgu limanı',
    economy: { kind: 'port', owner: state.id, income: 70 } } })).item;
  const D1 = await api.connect(await login('botsvana'));
  const D2 = await api.connect(await login('namibya'));
  const O = await api.connect(await login('basin'));
  return { sid, A, D1, D2, O, d1, d2, pub, hid, state, mine, hiddenOwned };
}

test('tam durum: delegasyon disi kart gizli bolumsuz, delegasyon tam; gizli devletin karti ve tesis rakami gitmez (SPEC-v37 1.1)', async () => {
  await withServer({}, async (api) => {
    const { D1, D2, O, state, mine, hiddenOwned, sid } = await setup(api);
    const s2 = D2.state();
    assert.deepEqual(Object.keys(s2.govs).sort(), ['BWA', 'NAM', 'ZAF'], 'butun kartlar (gizli devletinki yok)');
    assert.deepEqual(s2.govs.BWA, { id: 'BWA', currency: 'Pula', welfare: { stability: 'low' }, cabinet: [{ role: 'Maliye', name: 'Ada' }] });
    assert.deepEqual(s2.govs.NAM, { id: 'NAM', currency: 'Dolar' }, 'gorunurluk yamasi yok sayildi: kart gider, gizlilik alani gitmez');
    assert.deepEqual(s2.govs.ZAF, { id: 'ZAF', econ: { budget: 7 } }, 'rakip kasanin kendisini gorur');
    const it2 = s2.items.find((x) => x.id === mine.id);
    assert.equal('economy' in it2, false);
    assert.deepEqual(it2.economyView, { kind: 'mine', owner: 'BWA' }, 'tur ve sahip; rakam yok');
    assert.deepEqual(s2.items.find((x) => x.id === hiddenOwned.id).economyView, { kind: 'port', owner: HIDDEN_OWNER }, 'gizli devlet sahibi');
    const { ZAF: _open, ...closed } = s2.govs; // eslint-disable-line no-unused-vars
    assert.deepEqual(leaks(closed, ['budget', 'ledger', 'baseIncome', 'updatedAt', ...GOV_PRIVATE], [SECRET_NOTE, 'Gizli satır', state.id]), []);
    assert.deepEqual(leaks(s2.govs, ['ledger', 'updatedAt', ...GOV_PRIVATE], []), [], 'hicbir kartta hareket ve gizlilik alani yok');
    assert.deepEqual(leaks(s2, ['economy', 'income', 'upkeep'], [SECRET_NOTE, 'Gizli satır', state.id, 'Gizli Devlet Ardıç']), []);
    const s1 = D1.state();
    assert.deepEqual(Object.keys(s1.govs).sort(), ['BWA', 'NAM', 'ZAF']);
    const g1 = s1.govs.BWA;
    assert.deepEqual(g1.econ, { budget: 1000, gdp: 5 });
    assert.equal(g1.baseIncome, 100);
    assert.deepEqual(g1.extra, { econ: [{ label: 'Gizli satır', value: '1' }] });
    assert.ok(Number.isFinite(g1.updatedAt));
    for (const k of GOV_PRIVATE) assert.equal(k in g1, false, k);
    assert.deepEqual(s1.items.find((x) => x.id === mine.id).economyView, { kind: 'mine', owner: 'BWA', income: 5000, upkeep: 1000, note: SECRET_NOTE });
    assert.deepEqual(O.state().govs, s2.govs, 'gozlemci rakip delegeyle ayni kopyayi alir');
    // sunum kipi: butun kartlar (gizli devletinki haric), gizli bolum yok
    const pv = filterStateFor(buildFullState(api.srv.db.get(sid)), PUBLIC_VIEWER);
    assert.deepEqual(pv.govs, s2.govs);
    assert.equal(pv.items.find((x) => x.id === mine.id).economyView.income, undefined);
  });
});

test('yama: gizli bolum degisince delegasyon disina hicbir sey gitmez; delegasyona eklenen delege karti ve tesis rakamini yamayla alir', async () => {
  await withServer({}, async (api) => {
    const { A, D1, D2, d1, d2, mine } = await setup(api);
    const n2 = D2.msgs.length;
    const n1 = D1.msgs.length;
    await A.opOk('gov:update', { id: 'BWA', patch: { econ: { budget: 2000, gdp: 5 } } });
    await A.opOk('gov:ledger', { id: 'BWA', amount: 50, note: 'Gizli hareket' });
    await A.opOk('item:update', { id: mine.id, patch: { economy: { kind: 'mine', owner: 'BWA', income: 9000, upkeep: 1000, note: SECRET_NOTE } } });
    await kosulBekle(() => D1.msgs.slice(n1).some((m) => m.event === 'patch' && m.data.items), { ne: 'delegasyona tesis yamasi' });
    await bariyer(D2);
    const d1Patches = D1.msgs.slice(n1).filter((m) => m.event === 'patch').map((m) => m.data);
    assert.ok(d1Patches.some((p) => p.govs && p.govs.upsert.some((g) => g.econ && g.econ.budget === 2050)), 'delegasyon kasayi gorur');
    assert.ok(d1Patches.some((p) => p.items && p.items.upsert.some((x) => x.economyView && x.economyView.income === 9000)));
    assert.deepEqual(D2.msgs.slice(n2).filter((m) => m.event === 'patch'), [], 'delegasyon disina yama gitmez (zamani da sizmaz)');
    // gorunen bolum degisince yama gider, gizli bolumsuz
    await A.opOk('gov:update', { id: 'BWA', patch: { welfare: { stability: 'high' } } });
    await kosulBekle(() => D2.msgs.slice(n2).some((m) => m.event === 'patch' && m.data.govs), { ne: 'acik bolum yamasi' });
    const open = D2.msgs.slice(n2).find((m) => m.event === 'patch' && m.data.govs).data.govs.upsert[0];
    // SPEC-v37 3.4: acik bolumun egilimi (prev) da gider
    assert.deepEqual(open, { id: 'BWA', currency: 'Pula', welfare: { stability: 'high' }, cabinet: [{ role: 'Maliye', name: 'Ada' }],
      prev: { 'welfare.stability': 'low' } });
    assert.deepEqual(leaks(D2.msgs.slice(n2).map((m) => m.data), ['economy', 'income', 'budget', 'ledger', 'delegation', 'secret', 'settledThrough'],
      [SECRET_NOTE, 'Gizli hareket']), []);
    // delegasyona eklenince: kart tamami ve tesis rakami ayni yamada
    const m2 = D2.msgs.length;
    await A.opOk('gov:update', { id: 'BWA', patch: { delegation: { profiles: [d1.id, d2.id] } } });
    await kosulBekle(() => D2.msgs.slice(m2).some((m) => m.event === 'patch' && m.data.govs), { ne: 'delegasyon yamasi' });
    const p = D2.msgs.slice(m2).find((m) => m.event === 'patch' && m.data.govs).data;
    assert.equal(p.govs.upsert[0].econ.budget, 2050);
    assert.equal(p.govs.upsert[0].ledger.at(-1).note, 'Gizli hareket');
    assert.equal(p.items.upsert.find((x) => x.id === mine.id).economyView.income, 9000);
    // delegasyondan cikinca gizli bolumler ve rakam geri cekilir
    const m3 = D2.msgs.length;
    await A.opOk('gov:update', { id: 'BWA', patch: { delegation: { profiles: [d1.id] } } });
    await kosulBekle(() => D2.msgs.slice(m3).some((m) => m.event === 'patch' && m.data.govs), { ne: 'cikis yamasi' });
    const q = D2.msgs.slice(m3).find((m) => m.event === 'patch' && m.data.govs).data;
    assert.equal('econ' in q.govs.upsert[0], false);
    assert.deepEqual(q.items.upsert.find((x) => x.id === mine.id).economyView, { kind: 'mine', owner: 'BWA' });
  });
});

test('yama: eski istemcinin gorunurluk yamasi karti kaldirmaz (SPEC-v37 1.1); gizli devlet gorunur olunca karti ve tesisin sahibi gelir; devlet silinince kart da kalkar', async () => {
  await withServer({}, async (api) => {
    const { A, D2, pub, state, hiddenOwned, sid } = await setup(api);
    const n = D2.msgs.length;
    const before = JSON.stringify(api.srv.db.get(sid).govs);
    for (const visibility of [null, { mode: 'admin' }]) {
      const res = await A.op('gov:update', { id: 'BWA', patch: { visibility } });
      assert.equal(res.ok, true, 'eski istemci hata almaz');
    }
    await bariyer(D2);
    assert.deepEqual(D2.msgs.slice(n).filter((m) => m.event === 'patch' && m.data.govs), [], 'kart kalkmaz, yama gitmez');
    assert.equal(JSON.stringify(api.srv.db.get(sid).govs), before, 'hicbir sey yazilmadi');
    assert.equal(lastGov(D2, 'BWA').currency, 'Pula');
    const m = D2.msgs.length;
    await A.opOk('item:update', { id: state.id, patch: { layerId: pub.id } });
    await kosulBekle(() => D2.msgs.slice(m).some((x) => x.event === 'patch' && x.data.govs), { ne: 'devlet karti yamasi' });
    const p = D2.msgs.slice(m).filter((x) => x.event === 'patch').map((x) => x.data);
    assert.ok(p.some((x) => x.govs && x.govs.upsert.some((g) => g.id === state.id && g.currency === 'Kurgu')));
    assert.ok(p.some((x) => x.items && x.items.upsert.some((it) => it.id === hiddenOwned.id && it.economyView.owner === state.id)), 'sahip artik gorunur');
    const k = D2.msgs.length;
    await A.opOk('item:delete', { id: state.id });
    await kosulBekle(() => D2.msgs.slice(k).some((x) => x.event === 'patch' && x.data.govs), { ne: 'silme yamasi' });
    const del = D2.msgs.slice(k).find((x) => x.event === 'patch' && x.data.govs).data;
    assert.deepEqual(del.govs.remove, [state.id]);
    assert.deepEqual(del.items.remove, [state.id]);
  });
});

// ---------------------------------------------------------------- asama 1 duzeltmeleri (inceleme A-3, A-4)

// Istemcinin son bildigi kart: son tam durum, ardindan gelen yamalar sirasiyla
function lastGov(C, id) {
  let card = null;
  for (const m of C.msgs) {
    if (m.event === 'state') card = (m.data.govs || {})[id] || null;
    if (m.event !== 'patch' || !m.data.govs) continue;
    const up = m.data.govs.upsert.find((g) => g.id === id);
    if (up) card = up;
    if (m.data.govs.remove.includes(id)) card = null;
  }
  return card;
}

test('A-3: dis iliski satirindaki gizli devlet kimligi gitmez (delegasyona da); devlet gorunur olunca yamayla acilir', async () => {
  await withServer({}, async (api) => {
    const { A, D1, D2, pub, state } = await setup(api);
    await A.opOk('gov:update', { id: 'BWA', patch: { relations: [{ name: 'Komşu', code: state.id, score: 3 }, { name: 'Güney', code: 'ZAF', score: 8 }] } });
    await kosulBekle(() => [D1, D2].every((C) => (lastGov(C, 'BWA') || {}).relations), { ne: 'iliski yamasi' });
    // SPEC-v41 5.4: satirda yazili ad da devletin adidir (ekran adi secince baglar); kimlikle birlikte gider
    const hidden = [{ name: '', score: 3, code: HIDDEN_OWNER }, { name: 'Güney', score: 8, code: 'ZAF' }];
    for (const C of [D1, D2]) {
      assert.deepEqual(lastGov(C, 'BWA').relations, hidden);
      assert.deepEqual(leaks(C.msgs, [], [state.id]), [], 'gizli devlet kimligi hicbir mesajda yok');
    }
    await A.opOk('item:update', { id: state.id, patch: { layerId: pub.id } });
    await kosulBekle(() => lastGov(D2, 'BWA').relations[0].code === state.id, { ne: 'devlet acilinca iliski yamasi' });
    assert.deepEqual(lastGov(D2, 'BWA').relations[1], { name: 'Güney', score: 8, code: 'ZAF' });
  });
});

test('A-4: ekonomi gizliyken kasa hareketleri de delegasyon disina gitmez', async () => {
  await withServer({}, async (api) => {
    const { A, D1, D2, pub } = await setup(api);
    await A.opOk('gov:update', { id: 'BWA', patch: { secret: ['econ'] } });
    await A.opOk('item:create', { item: { type: 'marker', layerId: pub.id, geometry: pt(), title: 'Gece', economy: { kind: 'mine', owner: 'BWA', income: 7 } } });
    await A.opOk('session:update', { patch: { settings: { gameDate: '2027-01-31' } } });
    await A.opOk('gov:settle', { through: '2027-01-31' });
    await A.opOk('session:update', { patch: { settings: { gameDate: '2027-03-10' } } });
    await A.opOk('gov:settle', { through: '2027-03-10' });
    await A.opOk('gov:ledger', { id: 'BWA', amount: 25, note: 'Yardım' });
    await kosulBekle(() => ((lastGov(D1, 'BWA') || {}).ledger || []).length === 2, { ne: 'delegasyon hareketleri' });
    const g2 = lastGov(D2, 'BWA');
    assert.equal('ledger' in g2, false);
    assert.equal('econ' in g2, false);
    // SPEC-v37 1.1: ZAF (gizli bolumsuz) kartinin kasasi rakibe gider; BWA'nin ekonomisi ve hareketleri gitmez
    const noZaf = JSON.parse(JSON.stringify(D2.msgs, (k, v) => (k === 'ZAF' ? undefined : v)));
    assert.deepEqual(leaks(noZaf, ['ledger', 'budget', 'baseIncome', 'settleCarry'], ['Yardım']), []);
    assert.deepEqual(leaks(D2.msgs, ['ledger', 'settleCarry'], ['Yardım']), [], 'hicbir kartin hareketi rakibe gitmez');
    assert.deepEqual(leaks(D1.msgs, ['settleCarry', 'settledThrough'], []), [], 'artik ve islenmis gun hicbir delegeye gitmez');
  });
});
