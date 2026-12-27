// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v36 asama 1A, sunucu: ikon etkisi islemlerle (hasar,
// imha, silme, geri al; SPEC 7.2, 7.3), etki alaninin denetimi, delege kilidi ve birlestirme reddi (SPEC 3, 7.6), kasanin oyun
// tarihiyle kendiliginden islenmesi (SPEC 5, 7.9: geri al, yinele, kayit noktasi), sablon (2.5) ve eski kayit bayt uyumu (7.10).
// Rakamlar komitenin kurgusal senaryosudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { templateFromSession, sessionFromTemplate } from '../../server/template.js';
import { filterStateFor } from '../../shared/visibility.js';
import { mergePlan, MERGE_TEXT } from '../../shared/units-merge.js';
import { unitStamp } from '../../shared/units-split.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 25, lat = -22) => ({ type: 'Point', coordinates: [lng, lat] });
const ser = (s) => JSON.stringify(s);
const TAB = 'sekmeAnahtari_v36etki01';
const W = (key, amount) => ({ section: 'welfare', key, amount });

function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Etki Krizi', admin });
  const d1 = makeProfile({ username: 'botsvana', displayName: 'Botsvana Heyeti', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const d2 = makeProfile({ username: 'namibya', displayName: 'Namibya Heyeti', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(d1, d2);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { by = admin, tab = TAB, ctx = {} } = {}) => {
    const before = by.role === 'admin' ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    if (before) history.record(s, { profile: by, tab, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = () => act('history:undo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  const redo = () => act('history:redo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  const layer = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const setDate = (gameDate) => act('session:update', { patch: { settings: { gameDate } } });
  const facility = (economy, extra = {}) => act('item:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(), title: 'Tesis', economy, ...extra } }).data.item;
  const get = (id) => s.items.find((x) => x.id === id);
  // delegenin gordugu kart (sunucunun tam durum suzgeci)
  const seen = (by) => (filterStateFor(buildFullState(s), by).govs || {}).BWA || null;
  return { s, admin, d1, d2, act, undo, redo, layer, setDate, facility, get, seen };
}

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

// ---------------------------------------------------------------- SPEC 7.2, 7.3

test('7.2: kamu kurumu +1: calisiyor Yuksek, Hasarli Orta, Imha Orta, silinince Orta, Ctrl+Z ile Yuksek; isyan -1 tersi', () => {
  const { s, act, undo, facility, seen, d1, d2 } = scene();
  act('gov:update', { id: 'BWA', patch: { visibility: { mode: 'public' }, delegation: { profiles: [d1.id] }, welfare: { stability: 'moderate' } } });
  const k = facility({ kind: 'institution', owner: 'BWA', effects: [W('stability', 1)] });
  const lvl = () => [seen(d1).welfare.stability, seen(d2).welfare.stability];
  assert.deepEqual(lvl(), ['high', 'high']);
  assert.equal(s.govs.BWA.welfare.stability, 'moderate', 'taban hic ezilmez');
  act('item:update', { id: k.id, patch: { status: 'damaged' } });
  assert.deepEqual(lvl(), ['moderate', 'moderate']);
  assert.equal(seen(d1).eff['welfare.stability'].sum, 0.5, 'delegasyon dokumu yarim basamak');
  act('item:update', { id: k.id, patch: { status: 'destroyed' } });
  assert.deepEqual(lvl(), ['moderate', 'moderate']);
  act('item:update', { id: k.id, patch: { status: 'active' } });
  assert.deepEqual(lvl(), ['high', 'high']);
  act('item:delete', { id: k.id });
  assert.deepEqual(lvl(), ['moderate', 'moderate']);
  undo();
  assert.deepEqual(lvl(), ['high', 'high'], 'Ctrl+Z ikonu ve etkisini getirir');
  // isyan -1 (tersi)
  const r = facility({ kind: 'unrest', owner: 'BWA', effects: [W('stability', -1)] });
  assert.deepEqual(lvl(), ['moderate', 'moderate'], '+1 ve -1');
  act('item:delete', { id: k.id });
  assert.deepEqual(lvl(), ['low', 'low']);
  act('item:update', { id: r.id, patch: { status: 'damaged' } });
  assert.deepEqual(lvl(), ['moderate', 'moderate']);
  act('item:update', { id: r.id, patch: { status: 'destroyed' } });
  assert.deepEqual(lvl(), ['moderate', 'moderate']);
  // sahip degisince etki baska karta gecer
  act('item:update', { id: r.id, patch: { status: 'active', economy: { kind: 'unrest', owner: 'NAM', effects: [W('stability', -1)] } } });
  assert.deepEqual(lvl(), ['moderate', 'moderate']);
});

test('7.3: hasarli tesisin geliri yarim, imha, planlanan ve kapalida gelir ve gider 0 (kasa tarihle islenir)', () => {
  const { s, act, setDate, facility } = scene();
  setDate('2027-01-31');
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 0 } } });
  facility({ kind: 'mine', owner: 'BWA', income: 1000, upkeep: 100 }, { status: 'damaged' });
  facility({ kind: 'mine', owner: 'BWA', income: 1000, upkeep: 100 }, { status: 'destroyed' });
  facility({ kind: 'mine', owner: 'BWA', income: 1000, upkeep: 100 }, { status: 'planned' });
  facility({ kind: 'mine', owner: 'BWA', income: 1000, upkeep: 100, state: 'closed' });
  setDate('2027-02-28');
  assert.equal(s.govs.BWA.econ.budget, 400, 'yalniz hasarli: 500 - 100');
});

// ---------------------------------------------------------------- etki alani denetimi

test('etki alani: Kriz Masasi yolunda dizi ve nesne satir; icerik normalize; delege olusturmada silinir; bos liste alan yazmaz', () => {
  const { s, act, facility, get, d1, layer } = scene();
  const base = { type: 'marker', layerId: layer.id, geometry: pt(), title: 'X' };
  rejects(s, () => act('item:create', { item: { ...base, economy: { kind: 'mine', effects: 'istikrar' } } }), /Etki listesi/);
  rejects(s, () => act('item:create', { item: { ...base, economy: { kind: 'mine', effects: [5] } } }), /effect list/);
  const many = Array.from({ length: 12 }, (_, i) => W(['stability', 'corruption', 'education', 'rail', 'mining', 'water', 'judiciary', 'housing', 'agriculture', 'manufacturing', 'communications', 'portAccess'][i], 1));
  const f = facility({ kind: 'custom', owner: 'BWA', effects: [...many, { section: 'econ', key: 'budget', amount: 5 }] });
  assert.equal(get(f.id).economy.effects.length, 8, 'en cok 8');
  const g = facility({ kind: 'mine', owner: 'BWA', effects: [] });
  assert.deepEqual(get(g.id).economy, { kind: 'mine', owner: 'BWA' });
  const mine = act('item:create', { item: { ...base, economy: { kind: 'unrest', owner: 'BWA', effects: [W('stability', -3)] } } }, { by: d1 }).data.item;
  assert.equal('economy' in get(mine.id), false, 'delegeden etki alani silinir');
  // v36 1A incelemesi: etki gelir gibi yalniz delegasyona giden rakamdir; yalniz etki degisince ortak damga korunur
  const h = facility({ kind: 'institution', owner: 'BWA', income: 5 });
  const stamp = get(h.id).updatedAt;
  act('item:update', { id: h.id, patch: { economy: { kind: 'institution', owner: 'BWA', income: 6 } } });
  assert.equal(get(h.id).updatedAt, stamp, 'yalniz rakam: damga ayni');
  for (const t0 = Date.now(); Date.now() === t0;); // ayni milisaniye olmasin
  act('item:update', { id: h.id, patch: { economy: { kind: 'institution', owner: 'BWA', income: 6, effects: [W('stability', 1)] } } });
  assert.equal(get(h.id).updatedAt, stamp, 'yalniz etki: damga ayni');
  assert.deepEqual(get(h.id).economy.effects, [W('stability', 1)]);
});

// ---------------------------------------------------------------- SPEC 7.6 delege kilidi

test('7.6: delege etkili ikonun durumunu degistiremez, onu tasiyamaz ve silemez; baslik yazabilir; etkisiz ikonunda bugunku gibi', () => {
  const { s, act, get, d1, layer } = scene();
  const own = act('item:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(), title: 'Benim', status: 'active' } }, { by: d1 }).data.item;
  const plain = act('item:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(26, -21), title: 'Sade' } }, { by: d1 }).data.item;
  act('item:update', { id: own.id, patch: { economy: { kind: 'institution', owner: 'BWA', effects: [W('stability', 1)] } } });
  const re = /ülkeye etkisi var.*Kriz Masası değiştirebilir \| This icon has an effect on a country/;
  rejects(s, () => act('item:update', { id: own.id, patch: { status: 'destroyed' } }, { by: d1 }), re);
  rejects(s, () => act('item:update', { id: own.id, patch: { status: 'damaged', title: 'Yeni' } }, { by: d1 }), re);
  rejects(s, () => act('item:update', { id: own.id, patch: { geometry: pt(30, -20) } }, { by: d1 }), re);
  rejects(s, () => act('item:delete', { id: own.id }, { by: d1 }), /ülkeye etkisi var.*silebilir \| .*only the Crisis Staff can delete it/);
  // ayni durum ve konumu yeniden gonderen tam yama gecer
  act('item:update', { id: own.id, patch: { title: 'Yeni ad', status: get(own.id).status, geometry: get(own.id).geometry } }, { by: d1 });
  assert.equal(get(own.id).title, 'Yeni ad');
  // etkisiz ikonda bugunku yetki
  act('item:update', { id: plain.id, patch: { status: 'damaged', geometry: pt(27, -21) } }, { by: d1 });
  assert.equal(get(plain.id).status, 'damaged');
  act('item:delete', { id: plain.id }, { by: d1 });
  assert.equal(get(plain.id), undefined);
  // Kriz Masasi her seyi yapar
  act('item:update', { id: own.id, patch: { status: 'damaged', geometry: pt(28, -21) } });
  act('item:delete', { id: own.id });
  assert.equal(get(own.id), undefined);
});

test('7.6: unit:merge birlesen oteki ikonlardan biri tesisse reddedilir (onizleme ve sunucu); tesis kalacak ikon olabilir', () => {
  const { s, act, layer } = scene();
  const fa = act('faction:create', { faction: { name: 'Kuzey' } }).data.faction;
  const inf = act('unitType:create', { unitType: { name: 'Asker', category: 'infantry' } }).data.unitType;
  const mk = (extra = {}) => act('item:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(), title: 'Birlik', factionId: fa.id, forces: [{ typeId: inf.id, count: 100 }], ...extra } }).data.item;
  const a = mk();
  const b = mk({ economy: { kind: 'security', owner: 'BWA', effects: [W('borderSecurity', 1)] } });
  assert.deepEqual(mergePlan(s, [a.id, b.id], a.id).error, MERGE_TEXT.facility);
  const plan = mergePlan(s, [a.id, b.id], b.id);
  assert.equal(plan.error, undefined, 'tesis kalacak ikonsa birlesir');
  assert.deepEqual(plan.item.economy, s.items.find((x) => x.id === b.id).economy);
  const expect = [a, b].map((x) => { const it = s.items.find((y) => y.id === x.id); return { id: it.id, key: unitStamp(it, s.layers.find((l) => l.id === it.layerId)) }; });
  rejects(s, () => act('unit:merge', { ids: [a.id, b.id], into: a.id, visibility: 'keep', expect }), /ülkeye etkisi olan bir ikon.*\| An icon with an effect on a country/i);
  act('unit:merge', { ids: [a.id, b.id], into: b.id, visibility: 'keep', expect });
  assert.equal(s.items.some((x) => x.id === a.id), false, 'sunucu da tesisi kalacak ikon olarak birlestirir');
  assert.ok(MERGE_TEXT.facility.tr && MERGE_TEXT.facility.en && MERGE_TEXT.facility.tr !== MERGE_TEXT.facility.en);
});

// ---------------------------------------------------------------- SPEC 5, 7.9 kasa tarihle

test('5: kart oyun tarihi varken dogarsa o gunden baslar; tarihsizken baslamaz; bos kart islenmis gunle dogmaz', () => {
  const { s, act, setDate } = scene();
  act('gov:update', { id: 'ZAF', patch: { currency: 'Rand' } });
  assert.equal('settledThrough' in s.govs.ZAF, false);
  setDate('2027-03-01');
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } });
  assert.equal(s.govs.BWA.settledThrough, '2027-03-01');
  assert.deepEqual(Object.keys(s.govs.BWA), ['id', 'updatedAt', 'currency', 'settledThrough'], 'anahtar sirasi normalizeGov ile ayni');
  assert.equal(act('gov:update', { id: 'NAM', patch: { econ: {} } }).readOnly, true, 'bos kart dogmaz');
  assert.equal('NAM' in s.govs, false);
  // var olan kartin islenmis gunu gov:update ile degismez
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula2' } });
  assert.equal(s.govs.BWA.settledThrough, '2027-03-01');
});

test('7.9: oyun tarihi ileri gidince kasalar ayni islemde islenir; tek geri al adimi tarih ve kasayi birlikte geri alir; yinele', () => {
  const { s, act, undo, redo, setDate, facility } = scene();
  setDate('2027-01-31');
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 1000 } } });
  act('gov:update', { id: 'ZAF', patch: { econ: { budget: 5 }, baseExpense: 2800 } });
  facility({ kind: 'mine', owner: 'BWA', income: 3100 });
  const b0 = s.govs.BWA;
  const z0 = s.govs.ZAF;
  const r = setDate('2027-02-28');
  assert.deepEqual(r.data.settle, { through: '2027-02-28', settled: [{ id: 'BWA', amount: 3100, days: 28 }, { id: 'ZAF', amount: -2800, days: 28 }], started: [] });
  assert.deepEqual(r.changed.govs, new Set(['BWA', 'ZAF']), 'kart yamalari gider');
  assert.deepEqual(r.log.fields, ['gameDate']);
  assert.equal(s.govs.BWA.econ.budget, 4100);
  assert.equal(s.govs.ZAF.econ.budget, -2795);
  assert.deepEqual(s.govs.BWA.ledger, [{ date: '2027-02-28', amount: 3100, days: 28 }]);
  const b1 = s.govs.BWA;
  const u = undo();
  assert.equal(u.readOnly, false);
  assert.equal(s.settings.gameDate, '2027-01-31');
  assert.equal(s.govs.BWA, b0, 'kasa ve islenmis gun tarihle birlikte geri');
  assert.equal(s.govs.ZAF, z0);
  redo();
  assert.equal(s.settings.gameDate, '2027-02-28');
  assert.equal(s.govs.BWA, b1);
  // elle isleme ayni gun icin zararsiz (istemcinin "Tarihi ilerlet" penceresi ayni through ile gonderebilir)
  const again = act('gov:settle', { through: '2027-02-28' });
  assert.equal(again.readOnly, true);
  assert.equal(s.govs.BWA.econ.budget, 4100, 'iki kez islenmez');
});

test('7.9: tarih geri giderse ya da silinirse kasaya dokunulmaz; sonra ileri gidince yalniz islenmemis gunler; 3660 gunu asan kart atlanir', () => {
  const { s, act, setDate, facility } = scene();
  setDate('2027-01-31');
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 0 } } });
  facility({ kind: 'mine', owner: 'BWA', income: 2800 });
  setDate('2027-02-28');
  const after = s.govs.BWA;
  const back = setDate('2027-02-10');
  assert.equal(s.govs.BWA, after, 'geri giden tarih kasaya dokunmaz');
  assert.equal('settle' in back.data, false);
  assert.equal(back.changed.govs.size, 0);
  setDate('2027-02-20');
  assert.equal(s.govs.BWA, after, 'islenmis gunun gerisinde hala');
  setDate('');
  assert.equal(s.govs.BWA, after, 'tarih silinince dokunulmaz');
  setDate('2027-03-31');
  assert.equal(s.govs.BWA.econ.budget, 2800 + 2800, 'yalniz mart');
  assert.equal(s.govs.BWA.ledger.length, 2);
  const far = setDate('2037-04-30'); // 3683 gun
  assert.deepEqual(far.data.settle.skipped, ['BWA']);
  assert.equal(s.govs.BWA.settledThrough, '2027-03-31', 'yazim hatasi korumasi: kasa sisirilmez');
  // ad degisikligi tarih yazmaz, isleme yok
  const named = act('session:update', { patch: { name: 'Yeni ad' } });
  assert.equal('settle' in named.data, false);
});

test('7.9: kayit noktasina donus tarihi ve kasalari birlikte getirir; yeniden ileri alinca ikinci kez dogru islenir', () => {
  const { s, act, setDate, facility } = scene();
  setDate('2027-01-31');
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 100 } } });
  facility({ kind: 'mine', owner: 'BWA', income: 2800 });
  act('snapshot:create', { name: 'Ocak sonu' });
  const snap = s.snapshots.at(-1);
  setDate('2027-02-28');
  assert.equal(s.govs.BWA.econ.budget, 2900);
  act('snapshot:restore', { id: snap.id });
  assert.equal(s.settings.gameDate, '2027-01-31');
  assert.equal(s.govs.BWA.econ.budget, 100);
  assert.equal(s.govs.BWA.settledThrough, '2027-01-31');
  setDate('2027-02-28');
  assert.equal(s.govs.BWA.econ.budget, 2900, 'bir kez islenir');
});

test('5: tesis sonradan yok edilince gecmis gunlerin geliri geriye donuk kaybolmaz', () => {
  const { s, act, setDate, facility } = scene();
  setDate('2027-01-31');
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 0 } } });
  const m = facility({ kind: 'mine', owner: 'BWA', income: 2800 });
  setDate('2027-02-28');
  act('item:update', { id: m.id, patch: { status: 'destroyed' } });
  setDate('2027-03-31');
  assert.equal(s.govs.BWA.econ.budget, 2800, 'subat geliri kalir, mart yok');
});

// ---------------------------------------------------------------- 2.5 sablon, 7.10 eski kayit

test('2.5: sablon etkileri korur, tesisin economy.state durumunu sifirlar; ikonun status alani bugunku gibi kalir', () => {
  const { s, admin, act, facility } = scene();
  const f = facility({ kind: 'institution', owner: 'BWA', upkeep: 5, state: 'closed', effects: [W('stability', 1)] }, { status: 'damaged' });
  const { doc } = templateFromSession(s);
  const it = doc.items.find((x) => x.id === f.id);
  assert.deepEqual(it.economy, { kind: 'institution', owner: 'BWA', upkeep: 5, effects: [W('stability', 1)] });
  assert.equal(it.status, 'damaged');
  const fresh = sessionFromTemplate(JSON.parse(JSON.stringify(doc)), { name: 'Yeni', admin });
  assert.deepEqual(fresh.items.find((x) => x.id === f.id).economy.effects, [W('stability', 1)]);
  act('item:update', { id: f.id, patch: { economy: null } });
});

test('7.10: eski komite dosyasi (etkisiz tesis, kart) acilip kaydedilince bayt bayt ayni; etkili kayit da ac-kaydet ayni', () => {
  const { s, act, facility } = scene();
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 5 }, welfare: { stability: 'low' } } });
  facility({ kind: 'mine', owner: 'BWA', income: 10, state: 'damaged', note: 'n' });
  facility({ kind: 'port', owner: 'BWA', income: 10 }, { status: 'destroyed' });
  const text = ser(s);
  assert.equal(text.includes('effects'), false);
  assert.equal(ser(upgradeSession(JSON.parse(text), () => {})), text, 'v35 dosyasi ac-kaydet bayt bayt ayni');
  facility({ kind: 'unrest', owner: 'BWA', effects: [W('stability', -1), { section: 'econ', key: 'unemployed', amount: 2000 }] });
  const t2 = ser(s);
  assert.equal(ser(upgradeSession(JSON.parse(t2), () => {})), t2, 'etkili kayit da ayni');
  assert.equal(s.govs.BWA.welfare.stability, 'low', 'kart dosyasina etkin deger yazilmaz');
});
