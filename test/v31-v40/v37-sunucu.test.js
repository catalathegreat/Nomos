// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v37 sunucu ve ortak kod:
//   1.1-1.3 ulke durumu herkese acik: rakip delege, gozlemci ve sunum kipi her karti gorur (gorunurluk alani okunmaz); gizli bolum
//           ve kasa hareketleri rakibe gitmez, delegasyon gorur; gizli devletin karti gizli kalir; eski kayit bayt bayt ayni yuklenir;
//           geri al kopyasi ayni kurali kullanir.
//   3.4     egilim (prev): gov:update eski degeri yazar, normalizeGov dogrular, gizli bolumun prev'i suzulur, Excel'den alma ve kasa
//           islemesi yazmaz.
//   2.9     items:bulkUpdate factionId: renk taraftan, tarafsiz notr gri, tek ikondaki kurallar (komutanlik bagi), delege reddi.
//   4.1     komite tavaninda Kriz Masasi payi: delege %90'da durur, Kriz Masasi gecer, silme ve kucultme serbest.
// Rakamlar komitenin kurgusal senaryosudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOp, newSessionData, makeProfile, upgradeSession, SESSION_MAX_ITEMS, SESSION_MAX_TEXT, STAFF_RESERVE_SHARE,
} from '../../server/ops.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { filterStateFor } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';
import { normalizeGov, govBytes, redactGov, TREND_KEYS } from '../../shared/gov.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 25, lat = -22) => ({ type: 'Point', coordinates: [lng, lat] });
const SQ = { type: 'Polygon', coordinates: [[[24, -22], [26, -22], [26, -20], [24, -20], [24, -22]]] };
const ser = (s) => JSON.stringify(s);
const TAB = 'sekmeAnahtari_v37sun01';
const TAB2 = 'sekmeAnahtari_v37sun02';

function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Ülke Durumu', admin });
  const d1 = makeProfile({ username: 'botsvana', displayName: 'Botsvana Heyeti', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const d2 = makeProfile({ username: 'namibya', displayName: 'Namibya Heyeti', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const obs = makeProfile({ username: 'basin', displayName: 'Basın', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d1, d2, obs);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { by = admin, tab = TAB, ctx = {} } = {}) => {
    const before = by.role === 'admin' ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    if (before) history.record(s, { profile: by, tab, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = (tab = TAB) => act('history:undo', {}, { tab, ctx: { history: history.forTab(s, admin, tab) } });
  const pub = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const hid = act('layer:create', { layer: { name: 'Masa', visibility: { mode: 'admin' } } }).data.layer;
  const full = (by) => filterStateFor(buildFullState(s), by);
  return { s, admin, d1, d2, obs, act, undo, pub, hid, full };
}

// Reddedilen islem iki dilli hata atar ve oturumu bayt bayt degistirmez
function rejects(s, fn, re) {
  const before = ser(s);
  let err = null;
  try { fn(); } catch (e) { err = e; }
  assert.ok(err, 'islem reddedilmeliydi');
  assert.ok(err.message && err.messageEn && err.message !== err.messageEn, 'iki dilli hata');
  if (re) assert.match(`${err.message} | ${err.messageEn}`, re);
  assert.equal(ser(s), before, 'reddedilen islem oturumu degistirmez');
  return err;
}

const hasKey = (v, key) => JSON.stringify(v).includes(`"${key}"`);

// ---------------------------------------------------------------- 1.1-1.3 gorunurluk

test('1.1: rakip delege, gozlemci ve sunum kipi her karti gorur; gizli bolum ve kasa hareketleri gitmez; delegasyon tamamini gorur', () => {
  const { s, act, d1, d2, obs, full } = scene();
  act('gov:update', { id: 'BWA', patch: {
    delegation: { profiles: [d1.id] }, secret: ['health'], currency: 'Pula', econ: { budget: 1000, gdp: 5 },
    welfare: { stability: 'low' }, health: { doctors: 3 }, notes: 'Açık not',
  } });
  act('gov:ledger', { id: 'BWA', amount: 50, note: 'Gizli hareket' });
  act('gov:update', { id: 'ZAF', patch: { econ: { budget: 7 } } }); // gorunurluk hic ayarlanmadi (eski varsayilan: yalniz Kriz Masasi)
  for (const viewer of [d2, obs, PUBLIC_VIEWER]) {
    const govs = full(viewer).govs;
    assert.deepEqual(Object.keys(govs).sort(), ['BWA', 'ZAF'], `${viewer.username || 'sunum'} butun kartlari gorur`);
    assert.deepEqual(govs.BWA, { id: 'BWA', currency: 'Pula', econ: { budget: 1100, gdp: 5 }, welfare: { stability: 'low' }, notes: 'Açık not' },
      'kasanin kendisi yaklasik gider (SPEC-v46 O5, iki anlamli basamak: 1.050); gizli bolum, hareketler, updatedAt ve gizlilik alanlari gitmez');
    assert.deepEqual(govs.ZAF, { id: 'ZAF', econ: { budget: 7 } });
    for (const k of ['ledger', 'updatedAt', 'visibility', 'delegation', 'secret', 'settledThrough', 'settleCarry']) assert.equal(hasKey(govs, k), false, k);
    assert.equal(JSON.stringify(govs).includes('Gizli hareket'), false);
  }
  const own = full(d1).govs.BWA;
  assert.equal(own.ledger.at(-1).note, 'Gizli hareket', 'delegasyon hareketleri gorur');
  assert.deepEqual(own.health, { doctors: 3 }, 'delegasyon gizli bolumu gorur');
  assert.ok(Number.isFinite(own.updatedAt));
  assert.deepEqual(full(d1).govs.ZAF, { id: 'ZAF', econ: { budget: 7 } }, 'delegasyonu olmadigi kart: rakip kopyasi');
});

test('1.2: gizli devletin karti ve kimligi gizli kalir; devlet gorununce karti gelir', () => {
  const { act, d2, hid, pub, full } = scene();
  const st = act('item:create', { item: { type: 'polygon', kind: 'state', layerId: hid.id, geometry: SQ, title: 'Gizli Devlet Ardıç' } }).data.item;
  act('gov:update', { id: st.id, patch: { currency: 'Kurgu' } });
  act('gov:update', { id: 'BWA', patch: { relations: [{ name: 'Komşu', code: st.id, score: 3 }] } });
  for (const viewer of [d2, PUBLIC_VIEWER]) {
    const v = full(viewer);
    assert.equal(st.id in v.govs, false, 'gizli devletin karti gitmez');
    assert.equal(JSON.stringify(v.govs).includes(st.id), false, 'kimligi iliski satirinda da yok');
  }
  act('item:update', { id: st.id, patch: { layerId: pub.id } });
  assert.equal(full(d2).govs[st.id].currency, 'Kurgu');
});

test('1.1: eski kayit (gorunurluk yazili ya da yok) bayt bayt ayni yuklenir ama kart herkese gider; ilk yazimda alan duser', () => {
  const { s, act, d1, d2 } = scene();
  act('country:update', { code: 'BWA', patch: { name: 'Botsvana' } });
  const o = JSON.parse(ser(s));
  o.govs = {
    BWA: { id: 'BWA', updatedAt: 5, visibility: { mode: 'custom', isPublic: false, allowedProfiles: [d1.id], allowedGroups: [] }, currency: 'Pula',
      ledger: [{ amount: 3, note: 'Eski hareket' }] },
    NAM: { id: 'NAM', updatedAt: 6, visibility: { mode: 'public', isPublic: true, allowedProfiles: [], allowedGroups: [] }, currency: 'Dolar' },
    ZAF: { id: 'ZAF', updatedAt: 7, currency: 'Rand' }, // eski "yalniz Kriz Masasi" (alan yazilmazdi)
  };
  const text = ser(o);
  const up = upgradeSession(JSON.parse(text), () => {});
  assert.equal(ser(up), text, 'yukleme hicbir sey yazmaz (gorunurluk alani yerinde durur, prev eklenmez)');
  const v2 = filterStateFor(buildFullState(up), d2).govs;
  assert.deepEqual(v2, { BWA: { id: 'BWA', currency: 'Pula' }, NAM: { id: 'NAM', currency: 'Dolar' }, ZAF: { id: 'ZAF', currency: 'Rand' } });
  // ilk gov:update yazimi eski alani dusurur; yalniz gorunurluk tasiyan eski istemci yamasi hicbir sey yazmaz
  Object.assign(s, up);
  const before = ser(s.govs);
  const old = act('gov:update', { id: 'NAM', patch: { visibility: { mode: 'admin' } } });
  assert.equal(old.readOnly, true, 'eski istemci hata almaz');
  assert.equal(ser(s.govs), before);
  act('gov:update', { id: 'NAM', patch: { currency: 'Namibya doları' } });
  assert.equal('visibility' in s.govs.NAM, false);
  assert.equal(s.govs.BWA.visibility.mode, 'custom', 'dokunulmayan kart oldugu gibi');
});

test('1.3: geri al kopyasi ayni kurali kullanir: kasa hareketi delegasyon disina gitmez (eski "herkes" kartinda da)', () => {
  const { s, act, undo, d1 } = scene();
  const g = act('group:create', { group: { name: 'Botsvana heyeti' } }).data.group;
  act('gov:update', { id: 'BWA', patch: { delegation: { profiles: [], groups: [g.id] }, currency: 'Pula', econ: { budget: 10 } } });
  // eski kayittaki "Herkes" isareti: artik okunmaz (eski kural hareketleri herkese acik sayardi)
  s.govs.BWA = { ...s.govs.BWA, visibility: { mode: 'public', isPublic: true, allowedProfiles: [], allowedGroups: [] } };
  act('gov:ledger', { id: 'BWA', amount: 5, note: 'Gizli ödeme' });
  act('gov:ledger', { id: 'BWA', amount: 7, note: 'İkinci ödeme' });
  act('profile:update', { id: d1.id, patch: { groupIds: [g.id] } }, { tab: TAB2 });
  const r = undo();
  assert.deepEqual(r.data.history.skipped.map((x) => `${x.kind}:${x.why}`), ['govs:widened'],
    'geri konacak kartin hareketlerini kayit aninda d1 gormuyordu; simdi delegasyonda: geri al eski hareketleri acamaz');
  assert.equal(s.govs.BWA.econ.budget, 22);
  // gizli bolumu ve hareketi olmayan kart herkese tamamen acik: delegasyona giris geri ali durdurmaz
  {
    const t = scene();
    const g2 = t.act('group:create', { group: { name: 'Namibya heyeti' } }).data.group;
    t.act('gov:update', { id: 'NAM', patch: { delegation: { profiles: [], groups: [g2.id] }, currency: 'Eski' } });
    t.act('gov:update', { id: 'NAM', patch: { currency: 'Yeni' } });
    t.act('profile:update', { id: t.d2.id, patch: { groupIds: [g2.id] } }, { tab: TAB2 });
    assert.deepEqual(t.undo().data.history.skipped, []);
    assert.equal(t.s.govs.NAM.currency, 'Eski');
  }
});

// ---------------------------------------------------------------- 3.4 egilim

test('3.4: gov:update degisen sayi ve derece alaninin eski degerini prev olarak yazar; ilk yazim, metin ve silme yazmaz', () => {
  const { s, act } = scene();
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 100, inflation: 5, ownership: 'Yerli' }, welfare: { stability: 'moderate' } } });
  assert.equal('prev' in s.govs.BWA, false, 'ilk yazimda prev yok');
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 120, inflation: 5, ownership: 'Yabancı' }, welfare: { stability: 'high' } } });
  assert.deepEqual(s.govs.BWA.prev, { 'econ.gdp': 100, 'welfare.stability': 'moderate' }, 'metin alaninin egilimi yok');
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 120, inflation: 7, ownership: 'Yabancı' } } });
  assert.deepEqual(s.govs.BWA.prev, { 'econ.gdp': 100, 'econ.inflation': 5, 'welfare.stability': 'moderate' }, 'yalniz son degisiklik; degismeyen kalir');
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 'bilinmiyor', inflation: 7 } } });
  assert.deepEqual(s.govs.BWA.prev, { 'econ.inflation': 5, 'welfare.stability': 'moderate' }, 'metne donen alanin prev i duser');
  act('gov:update', { id: 'BWA', patch: { welfare: null } });
  assert.deepEqual(s.govs.BWA.prev, { 'econ.inflation': 5 }, 'silinen bolumun prev i duser');
  const keys = Object.keys(s.govs.BWA);
  assert.equal(keys.at(-1), 'prev', 'prev kartin sonunda (anahtar sirasi normalizeGov ile ayni)');
  assert.equal(ser(normalizeGov(s.govs.BWA)), ser(s.govs.BWA), 'yazilan kart normalize kartla ayni');
  // istemci prev yazamaz
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 1, inflation: 7 }, prev: { 'econ.inflation': 99 } } });
  assert.equal(s.govs.BWA.prev['econ.inflation'], 5);
});

test('3.4: Excel den alma (import: true) prev yazmaz; kasa islemesi ve elle hareket kasanin prev ini yazmaz', () => {
  const { s, act, setDate = (d) => act('session:update', { patch: { settings: { gameDate: d } } }) } = scene();
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 100, budget: 1000 } } });
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 110, budget: 900 } } });
  assert.deepEqual(s.govs.BWA.prev, { 'econ.gdp': 100, 'econ.budget': 1000 });
  act('gov:update', { id: 'BWA', import: true, patch: { econ: { gdp: 150, budget: 900, inflation: 3 } } });
  assert.deepEqual(s.govs.BWA.prev, { 'econ.budget': 1000 }, 'toplu alma prev yazmaz; degisen alanin eski prev i duser');
  act('gov:ledger', { id: 'BWA', amount: 25 });
  assert.equal(s.govs.BWA.econ.budget, 925);
  assert.equal('prev' in s.govs.BWA, false, 'elle hareket kasa egilimini yazmaz, eskisi duser');
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 160, budget: 925, inflation: 3 } } });
  setDate('2027-01-01');
  act('gov:settle', { through: '2027-01-01' });
  setDate('2027-02-01');
  act('gov:settle', { through: '2027-02-01' });
  assert.deepEqual(s.govs.BWA.prev, { 'econ.gdp': 150 }, 'isleme kasa icin prev yazmaz');
});

test('3.4: normalizeGov prev i dogrular (bilinen anahtar, gecerli deger, alan dolu); kart boyuna girer', () => {
  const raw = {
    id: 'BWA', econ: { gdp: 5, budget: 'çok', ownership: 'Yerli' }, welfare: { stability: 'low' },
    prev: { 'econ.gdp': 4, 'econ.budget': 3, 'econ.ownership': 'x', 'welfare.stability': 'yok', 'econ.debt': 2, 'foo.bar': 1, 'econ.inflation': '5' },
  };
  assert.equal(normalizeGov(raw).prev['econ.gdp'], 4);
  assert.deepEqual(normalizeGov(raw).prev, { 'econ.gdp': 4 }, 'metin degerli alan, bos alan, metin alani, gecersiz derece, bilinmeyen anahtar duser');
  assert.deepEqual(normalizeGov({ ...raw, prev: { 'welfare.stability': 'high' } }).prev, { 'welfare.stability': 'high' });
  assert.equal('prev' in normalizeGov({ ...raw, prev: [1] }), false);
  assert.equal(normalizeGov({ id: 'BWA', prev: { 'econ.gdp': 1 } }), null, 'prev tek basina kart dogurmaz');
  const card = normalizeGov({ ...raw, prev: { 'econ.gdp': 4 } });
  const bare = normalizeGov({ ...raw, prev: undefined });
  assert.ok(govBytes(card) > govBytes(bare), 'kart boyu prev i sayar');
  assert.ok(TREND_KEYS.includes('econ.gdp') && TREND_KEYS.includes('welfare.stability') && !TREND_KEYS.includes('econ.ownership'));
});

test('3.4: prev bolumle ayni kuralla suzulur; etkin degerle ayni olcekte gider; Kriz Masasi ham prev', () => {
  const { act, d1, d2, pub, full, s, admin } = scene();
  act('gov:update', { id: 'BWA', patch: { delegation: { profiles: [d1.id] }, secret: ['econ'], econ: { gdp: 1 }, welfare: { stability: 'low' } } });
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 2 }, welfare: { stability: 'moderate' } } });
  assert.deepEqual(full(d2).govs.BWA.prev, { 'welfare.stability': 'low' }, 'gizli bolumun prev i rakibe gitmez');
  assert.deepEqual(full(d1).govs.BWA.prev, { 'econ.gdp': 1, 'welfare.stability': 'low' }, 'delegasyon hepsini gorur');
  assert.deepEqual(redactGov({ id: 'X', secret: ['econ'], econ: { gdp: 2 }, prev: { 'econ.gdp': 1 } }), { id: 'X' }, 'bos kalan prev duser');
  // gorunen ikonun etkisi: istikrar +1. Rakip etkin degeri ve prev i ayni etkiyle gorur
  act('item:create', { item: { type: 'marker', layerId: pub.id, geometry: pt(), title: 'Kurum', economy: { kind: 'institution', owner: 'BWA',
    effects: [{ section: 'welfare', key: 'stability', amount: 1 }] } } });
  const other = full(d2).govs.BWA;
  assert.equal(other.welfare.stability, 'high');
  assert.deepEqual(other.prev, { 'welfare.stability': 'moderate' }, 'prev de etkin degere cevrilir');
  assert.deepEqual(full(admin).govs.BWA.prev, s.govs.BWA.prev, 'Kriz Masasi ham prev');
  assert.equal(s.govs.BWA.prev['welfare.stability'], 'low');
});

// ---------------------------------------------------------------- 2.9 toplu taraf

function warScene() {
  const t = scene();
  const fa = t.act('faction:create', { faction: { name: 'Mavi Ordu', color: '#2563eb' } }).data.faction;
  const fb = t.act('faction:create', { faction: { name: 'Kızıl Ordu', color: '#dc2626' } }).data.faction;
  const mk = (extra) => t.act('item:create', { item: { type: 'marker', layerId: t.pub.id, geometry: pt(), title: 'Birlik', ...extra } }).data.item;
  const hq = mk({ factionId: fa.id, command: { level: 'division' }, title: 'Karargâh', icon: { key: 'zm:infantry', color: '#2563eb', paletteId: '' } });
  const kid = mk({ factionId: fa.id, icon: { key: 'zm:infantry', color: '#2563eb', color2: '#ffffff', pattern: 'striped', fg: '#000000' } });
  t.act('command:assign', { ids: [kid.id], commandId: hq.id });
  const area = t.act('item:create', { item: { type: 'polygon', layerId: t.pub.id, geometry: SQ, title: 'Alan' } }).data.item;
  return { ...t, fa, fb, hq, kid, area };
}
const item = (s, id) => s.items.find((x) => x.id === id);
const strip = (it) => { const { updatedAt, ...rest } = it; return rest; }; // eslint-disable-line no-unused-vars

test('2.9: items:bulkUpdate factionId ikonu tarafin rengine boyar; tarafsiz notr gri; alan rengi taraftan (v38 Kisim 2); tek geri al adimi', () => {
  const { s, act, undo, fb, hq, kid, area } = warScene();
  const before = ser(s.items);
  const r = act('items:bulkUpdate', { ids: [kid.id, area.id], patch: { factionId: fb.id } });
  assert.equal(r.data.count, 2, 'ikon ve alan (alan yalniz rengi alir)');
  assert.equal(item(s, area.id).style.color, '#dc2626');
  const k = item(s, kid.id);
  assert.equal(k.factionId, fb.id);
  assert.deepEqual([k.icon.color, k.icon.paletteId, k.icon.color2, k.icon.pattern, k.icon.fg], ['#dc2626', '', '', 'solid', '']);
  assert.equal('commandId' in k, false, 'baska tarafin komutanligina bag kalkar (tek ikondaki kural)');
  assert.equal('factionId' in item(s, area.id), false);
  act('items:bulkUpdate', { ids: [kid.id, hq.id], patch: { factionId: '' } });
  for (const id of [kid.id, hq.id]) {
    assert.equal('factionId' in item(s, id), false, 'tarafsiz');
    assert.equal(item(s, id).icon.color, '#64748b');
  }
  undo();
  undo();
  assert.equal(ser(s.items.map(strip)), ser(JSON.parse(before).map(strip)), 'iki toplu islem iki adimda geri alinir (bag dahil)');
});

test('2.9: toplu taraf tek ikondaki item:update ile ayni sonucu verir (komutanlik ve bag kurallari)', () => {
  const a = warScene();
  const b = structuredClone(a.s); // ayni oturumun kopyasi: tek ikon yolu
  const iconOf = (f) => ({ paletteId: '', color: f.color, color2: '', pattern: 'solid', fg: '' });
  // komutanlik tek basina baska tarafa: bagli birligin bagi kalkar
  a.act('items:bulkUpdate', { ids: [a.hq.id], patch: { factionId: a.fb.id } });
  applyOp(b, a.admin, { kind: 'item:update', id: a.hq.id, patch: { factionId: a.fb.id, icon: { ...item(b, a.hq.id).icon, ...iconOf(a.fb) } } });
  assert.equal(ser(a.s.items.map(strip)), ser(b.items.map(strip)));
  assert.equal('commandId' in item(a.s, a.kid.id), false);
  // tarafsiz: tek ikonda factionId '' ile ayni
  const c0 = warScene();
  const c1 = structuredClone(c0.s);
  c0.act('items:bulkUpdate', { ids: [c0.kid.id], patch: { factionId: '' } });
  applyOp(c1, c0.admin, { kind: 'item:update', id: c0.kid.id, patch: { factionId: '', icon: { ...item(c1, c0.kid.id).icon, ...iconOf({ color: '#64748b' }) } } });
  assert.equal(ser(c0.s.items.map(strip)), ser(c1.items.map(strip)));
  // komutanlik ve birligi birlikte: bag kalir
  const c = warScene();
  c.act('items:bulkUpdate', { ids: [c.hq.id, c.kid.id], patch: { factionId: c.fb.id } });
  assert.equal(item(c.s, c.kid.id).commandId, c.hq.id);
  assert.equal(item(c.s, c.hq.id).command.level, 'division', 'komutanlik kalir');
});

test('2.9: toplu taraf yalniz Kriz Masasi; olmayan taraf, bozuk deger ve yalniz metin secimi iki dilli reddedilir', () => {
  const { s, d1, fb, kid, admin, act, pub } = warScene();
  const note = act('item:create', { item: { type: 'label', layerId: pub.id, geometry: pt(), title: 'Not' } }).data.item;
  rejects(s, () => applyOp(s, d1, { kind: 'items:bulkUpdate', ids: [kid.id], patch: { factionId: fb.id } }), /Kriz Masası/);
  rejects(s, () => applyOp(s, admin, { kind: 'items:bulkUpdate', ids: [kid.id], patch: { factionId: 'f_yokyok0001' } }), /Taraf bulunamadı/);
  rejects(s, () => applyOp(s, admin, { kind: 'items:bulkUpdate', ids: [kid.id], patch: { factionId: 5 } }), /metin/);
  rejects(s, () => applyOp(s, admin, { kind: 'items:bulkUpdate', ids: [note.id], patch: { factionId: fb.id } }), /ikon, ok, çizgi ve alan/);
});

// ---------------------------------------------------------------- 4.1 Kriz Masasi payi

function fill(s, n, base) {
  const start = s.items.length;
  for (let i = start; i < n; i++) s.items.push({ ...base, id: `i_dolgu${String(i).padStart(6, '0')}` });
}

test('4.1: delege komite tavaninin %90 inda durur; Kriz Masasi gecer; silme ve kucultme serbest', () => {
  const { s, act, d1, admin, pub } = scene();
  const share = Math.floor(SESSION_MAX_ITEMS * STAFF_RESERVE_SHARE);
  assert.equal(share, 18000);
  const mine = applyOp(s, d1, { kind: 'item:create', item: { type: 'marker', layerId: pub.id, geometry: pt(), title: 'Benim uzun başlığım' } }).data.item;
  const base = item(s, mine.id);
  fill(s, share - 1, { ...base, createdBy: admin.id, title: '' });
  applyOp(s, d1, { kind: 'item:create', item: { type: 'marker', layerId: pub.id, geometry: pt() } });
  assert.equal(s.items.length, share, 'payin sinirina kadar gecer');
  const err = rejects(s, () => applyOp(s, d1, { kind: 'item:create', item: { type: 'marker', layerId: pub.id, geometry: pt() } }), /Kriz Masası/);
  assert.match(err.message, /neredeyse dolu/);
  assert.match(err.messageEn, /almost full/);
  act('item:create', { item: { type: 'marker', layerId: pub.id, geometry: pt() } });
  assert.equal(s.items.length, share + 1, 'Kriz Masasi payin ustunde ekler');
  applyOp(s, d1, { kind: 'item:update', id: mine.id, patch: { title: 'Kısa' } });
  assert.equal(item(s, mine.id).title, 'Kısa', 'kucultme serbest');
  applyOp(s, d1, { kind: 'item:delete', id: mine.id });
  assert.equal(s.items.length, share, 'silme serbest');
  rejects(s, () => applyOp(s, d1, { kind: 'item:create', item: { type: 'marker', layerId: pub.id, geometry: pt() } }), /neredeyse dolu/);
});

test('4.1: metin payi da komite genelinde; delegenin buyuten duzenlemesi reddedilir, Kriz Masasininki gecer', () => {
  const { s, act, d1, admin, pub } = scene();
  const mine = applyOp(s, d1, { kind: 'item:create', item: { type: 'marker', layerId: pub.id, geometry: pt(), title: 'Kısa' } }).data.item;
  const share = Math.floor(SESSION_MAX_TEXT * STAFF_RESERVE_SHARE);
  // tek dev metinli oge (baska bir delegenin degil, Kriz Masasinin): taraf kotasi degil, komite geneli
  s.items.push({ ...item(s, mine.id), id: 'i_dev0000001', createdBy: admin.id, title: '', description: 'x'.repeat(share - 4 - 1) });
  applyOp(s, d1, { kind: 'item:update', id: mine.id, patch: { title: 'Kısa1' } }); // payin tam sinirina
  rejects(s, () => applyOp(s, d1, { kind: 'item:update', id: mine.id, patch: { title: 'Kısa12' } }), /metin sınırı/);
  act('item:update', { id: mine.id, patch: { title: 'Kriz Masası yazar' } });
  assert.equal(item(s, mine.id).title, 'Kriz Masası yazar');
});
