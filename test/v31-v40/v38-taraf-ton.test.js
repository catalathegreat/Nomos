// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v38 Kisim 2 (B1 kolu):
//   K2.1  taraf tonlari: 22 ayirt edilebilir ton (normal, protan, deutan); tarafsiz gri hic onerilmez; tonlar bitince en az
//         kullanilan ve var olanlara en uzak ton; eski kayittaki renkler degismez. Sunucu (renksiz party:create) ayni kural.
//   K2.2  toplu Taraf ok, cizgi, alan ve menzile de: style rengi tarafin rengi (factionId yazilmaz); Tarafsiz yalniz taraf
//         rengini tasiyani griye boyar; tek geri al adimi; yalniz metin secimi reddedilir.
//   K2.3  sunucu hata metinleri "renk etiketi" demez, "lejant satiri" der.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PARTY_TONES, toneOf, toneDistance, nextColor, partyCards, bulkRows, NEUTRAL_PARTY_COLOR, partyStyle, takesPartyStyle,
  styleParty,
} from '../../shared/party.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { LIMITS } from '../../shared/schema.js';

const GRAY = '#64748b';
const P = (id, o = {}) => ({ id, username: id.replace('p_', ''), displayName: id, displayNameEn: '', role: 'delegate', groupIds: [], canEdit: false, color: '#2563eb', ...o });
const F = (id, o = {}) => ({ id, name: id, color: '#f97316', description: '', order: 0, ...o });
const links = (...profiles) => ({ profiles, groups: [] });
const hexes = () => PARTY_TONES.map((x) => x.hex);

// ---------------------------------------------------------------- K2.1 tonlar

test('K2.1: 22 ton, gri yok, ayirt edilebilir (normal ve renk korlugunde), durum renklerinden ve griden uzak', () => {
  assert.equal(PARTY_TONES.length, 22);
  assert.equal(hexes().includes(GRAY), false, 'tarafsiz gri ton listesinde yok');
  assert.equal(NEUTRAL_PARTY_COLOR, GRAY);
  for (const k of ['label', 'labelEn']) assert.equal(new Set(PARTY_TONES.map((x) => x[k])).size, 22, k);
  assert.equal(new Set(hexes()).size, 22);
  // ilk 11 ton eski sirasiyla (gri cikti): eski komitelerin onerisi ayni sirada kalir
  assert.deepEqual(hexes().slice(0, 11), ['#2563eb', '#facc15', '#14532d', '#14b8a6', '#312e81', '#f97316', '#e879f9', '#d6c7a1',
    '#155e75', '#4338ca', '#7c2d12']);
  let min = 9;
  for (let i = 0; i < 22; i++) for (let j = i + 1; j < 22; j++) min = Math.min(min, toneDistance(hexes()[i], hexes()[j]));
  assert.ok(min >= 0.05, `en yakin cift ${min}`);
  for (const h of hexes()) assert.ok(toneDistance(h, GRAY) >= 0.06, `${h} griye cok yakin`);
  for (const bad of ['#dc2626', '#b45309', '#15803d']) assert.equal(toneOf(bad), null);
  // eski kayittaki gri taraf adini korur (hex yazilmaz)
  assert.equal(toneOf(GRAY).label, 'Gri');
  assert.equal(toneOf('#a7f3d0').labelEn, 'Mint');
});

test('K2.1: nextColor gri onermez; 22 ton sirayla, bitince en az kullanilan ve var olanlara en uzak ton', () => {
  const st = { profiles: [], factions: [], palette: [] };
  const seq = [];
  for (let i = 0; i < 70; i++) seq.push(nextColor(st, seq));
  assert.equal(seq.includes(GRAY), false, 'gri hic onerilmez');
  assert.deepEqual(seq.slice(0, 22), hexes(), 'once her ton bir kez, sirayla');
  // 23.: hepsi birer kez; komsusu en uzak olan ton
  const room = (h) => Math.min(...hexes().filter((x) => x !== h).map((x) => toneDistance(h, x)));
  const best = hexes().reduce((a, b) => (room(b) > room(a) ? b : a));
  assert.equal(seq[22], best);
  // ikinci kez: hic bir ton uc kez alinmadan once herkes iki kez
  const twice = seq.slice(0, 44);
  for (const h of hexes()) assert.equal(twice.filter((x) => x === h).length, 2, h);
  // yedinci taraf (alti ton alinmis) gri degil fusya
  const six = { profiles: [], palette: [], factions: hexes().slice(0, 6).map((c, i) => F(`f_t0000${i}`, { color: c })) };
  assert.equal(nextColor(six), '#e879f9');
});

test('K2.1: eski gri taraf ve renksiz giris rengini korur; var olan ozel renge cok yakin ton atlanir', () => {
  const st = { profiles: [P('p_eski01', { color: GRAY })], factions: [F('f_eski01', { color: GRAY, parties: links('p_eski01') })], palette: [] };
  assert.equal(partyCards(st).find((c) => c.factionId === 'f_eski01').color, GRAY, 'eski kayit degismez');
  assert.equal(nextColor(st), '#2563eb');
  // Mavi'ye cok yakin ozel renk kullaniliyor: oneri Mavi'yi atlar
  const near = { profiles: [], palette: [], factions: [F('f_ozel01', { color: '#2563ea' })] };
  assert.equal(nextColor(near), '#facc15');
  // toplu ekleme satirlari da ayni kurali kullanir
  const rows = bulkRows(Array.from({ length: 24 }, (_, i) => `Taraf ${i + 1}`).join('\n'), { profiles: [], factions: [], palette: [] });
  assert.equal(rows.some((r) => r.color === GRAY), false);
  assert.deepEqual(rows.slice(0, 22).map((r) => r.color), hexes());
});

// ---------------------------------------------------------------- sunucu ortak sahnesi

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = () => ({ type: 'Point', coordinates: [25, -22] });
const SQ = { type: 'Polygon', coordinates: [[[24, -22], [26, -22], [26, -20], [24, -20], [24, -22]]] };
const LN = { type: 'LineString', coordinates: [[24, -22], [26, -20]] };
const ser = (v) => JSON.stringify(v);
const TAB = 'sekmeAnahtari_v38ton001';

function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Ton', admin });
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, { passHash: FAKE_HASH });
    history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res.data;
  };
  const undo = () => applyOp(s, admin, { kind: 'history:undo' }, { history: history.forTab(s, admin, TAB) });
  const pub = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer;
  return { s, admin, act, undo, pub };
}
const item = (s, id) => s.items.find((x) => x.id === id);

test('K2.1: renksiz party:create sunucuda ayni kurali kullanir; yedinci taraf gri degil; verilen renk aynen kalir', () => {
  const { s, act } = scene();
  const got = [];
  for (let i = 0; i < 8; i++) got.push(act('party:create', { name: `Taraf ${i + 1}`, account: null, faction: {} }).faction.color);
  assert.deepEqual(got, hexes().slice(0, 8));
  assert.equal(got.includes(GRAY), false);
  const eski = act('party:create', { name: 'Eski gri', color: GRAY, account: null, faction: {} });
  assert.equal(eski.faction.color, GRAY, 'elle verilen renk degismez');
  assert.equal(nextColor(buildFullState(s)), hexes()[8]);
});

// ---------------------------------------------------------------- K2.2 toplu taraf

function warScene() {
  const t = scene();
  const fa = t.act('faction:create', { faction: { name: 'Mavi Ordu', color: '#2563eb' } }).faction;
  const fb = t.act('faction:create', { faction: { name: 'Sarı Ordu', color: '#facc15' } }).faction;
  const mk = (extra) => t.act('item:create', { item: { type: 'marker', layerId: t.pub.id, geometry: pt(), title: 'Birlik', ...extra } }).item;
  const kid = mk({ factionId: fa.id, icon: { key: 'zm:infantry', color: '#2563eb' } });
  const area = t.act('item:create', { item: { type: 'polygon', layerId: t.pub.id, geometry: SQ, title: 'Alan',
    style: { color: '#16a34a', color2: '#ffffff', pattern: 'stripe', fillOpacity: 0.45, weight: 5, opacity: 0.8 } } }).item;
  const arrow = t.act('item:create', { item: { type: 'arrow', layerId: t.pub.id, geometry: LN, title: 'Ok', style: { color: '#2563eb', weight: 7 } } }).item;
  const line = t.act('item:create', { item: { type: 'line', layerId: t.pub.id, geometry: LN, title: 'Hat', style: { color: '#16a34a' } } }).item;
  const ring = t.act('item:create', { item: { type: 'circle', layerId: t.pub.id, geometry: pt(), radiusKm: 50, title: 'Menzil' } }).item;
  const note = t.act('item:create', { item: { type: 'label', layerId: t.pub.id, geometry: pt(), title: 'Not', style: { color: '#ffffff' } } }).item;
  return { ...t, fa, fb, kid, area, arrow, line, ring, note };
}

test('K2.2: shared kurallar: hangi turler, taraf stili, stilin izledigi taraf', () => {
  assert.deepEqual(['marker', 'polygon', 'line', 'arrow', 'circle', 'label'].map((type) => takesPartyStyle({ type })), [false, true, true, true, true, false]);
  assert.deepEqual(partyStyle('#2563eb'), { paletteId: '', color: '#2563eb', color2: '', pattern: 'solid', fg: '', border: '' });
  const fs = [{ id: 'f_a', color: '#2563EB' }];
  assert.equal(styleParty({ type: 'line', style: { color: '#2563eb' } }, fs), 'f_a');
  assert.equal(styleParty({ type: 'line', style: { color: GRAY } }, fs), '', 'notr gri: tarafsiz');
  assert.equal(styleParty({ type: 'line', style: { color: '#2563eb', paletteId: 'c_x' } }, fs), null, 'etikete bagli eski oge');
  assert.equal(styleParty({ type: 'polygon', style: { color: '#2563eb', color2: '#fff', pattern: 'striped' } }, fs), null, 'desenli');
  assert.equal(styleParty({ type: 'line', style: { color: '#16a34a' } }, fs), null, 'ozel renk');
});

test('K2.2: toplu taraf ikonu baglar; ok, cizgi, alan ve menzilin rengini boyar (factionId yazilmaz); metin atlanir; tek geri al', () => {
  const { s, act, undo, fb, kid, area, arrow, line, ring, note } = warScene();
  const before = ser(s.items);
  const r = act('items:bulkUpdate', { ids: [kid.id, area.id, arrow.id, line.id, ring.id, note.id], patch: { factionId: fb.id } });
  assert.equal(r.count, 5, 'ikon + dort stil ogesi; metin yok');
  assert.equal(item(s, kid.id).factionId, fb.id);
  assert.equal(item(s, kid.id).icon.color, '#facc15');
  for (const it of [area, arrow, line, ring]) {
    const now = item(s, it.id);
    assert.equal('factionId' in now, false, `${it.type}: factionId yok`);
    assert.deepEqual([now.style.paletteId, now.style.color, now.style.color2, now.style.pattern], ['', '#facc15', '', 'solid'], it.type);
  }
  const a = item(s, area.id).style;
  assert.deepEqual([a.fillOpacity, a.weight, a.opacity], [0.45, 5, 0.8], 'opaklik ve kalinlik korunur');
  assert.equal(item(s, arrow.id).style.weight, 7);
  assert.equal(ser(item(s, note.id)), ser(JSON.parse(before).find((x) => x.id === note.id)), 'metin degismez');
  undo();
  assert.equal(ser(s.items), before, 'tek adimda geri alinir');
});

test('K2.2: toplu Tarafsiz: yalniz taraf rengini tasiyan stil griye doner; ozel renk kalir; ikonlar bugunku gibi', () => {
  const { s, act, kid, area, arrow, line } = warScene();
  act('items:bulkUpdate', { ids: [kid.id, area.id, arrow.id, line.id], patch: { factionId: '' } });
  assert.equal('factionId' in item(s, kid.id), false);
  assert.equal(item(s, kid.id).icon.color, GRAY, 'tarafin rengindeki ikon gri');
  assert.equal(item(s, arrow.id).style.color, GRAY, 'Mavi Ordu renkli ok gri');
  assert.equal(item(s, arrow.id).style.weight, 7);
  assert.equal(item(s, line.id).style.color, '#16a34a', 'ozel renkli cizgi kalir');
  assert.equal(item(s, area.id).style.pattern, 'stripe', 'desenli alan kalir');
});

test('K2.2: yalniz ok ya da alan secimi artik reddedilmez; yalniz metin secimi iki dilli reddedilir', () => {
  const { s, admin, act, fa, area, note } = warScene();
  assert.equal(act('items:bulkUpdate', { ids: [area.id], patch: { factionId: fa.id } }).count, 1);
  assert.equal(item(s, area.id).style.color, '#2563eb');
  const before = ser(s);
  let err = null;
  try { applyOp(s, admin, { kind: 'items:bulkUpdate', ids: [note.id], patch: { factionId: fa.id } }); } catch (e) { err = e; }
  assert.ok(err && err.messageEn && err.message !== err.messageEn);
  assert.match(err.message, /ikon, ok, çizgi ve alan/);
  assert.match(err.messageEn, /icons, arrows, lines and areas/);
  assert.equal(ser(s), before);
});

// ---------------------------------------------------------------- K2.3 hata metinleri

test('K2.3: sunucu hata metinleri "renk etiketi" demez, "lejant satiri" der', () => {
  const { s, admin, act } = scene();
  const fail = (op) => { try { applyOp(s, admin, op); } catch (e) { return `${e.message} | ${e.messageEn}`; } return ''; };
  assert.match(fail({ kind: 'palette:update', id: 'c_yokyokyok01', patch: {} }), /^Lejant satırı bulunamadı \| Legend row not found$/);
  const pub = act('layer:create', { layer: { name: 'B', visibility: { mode: 'public' } } }).layer;
  const it = act('item:create', { item: { type: 'line', layerId: pub.id, geometry: LN, title: 'Hat' } }).item;
  assert.match(fail({ kind: 'items:bulkUpdate', ids: [it.id], patch: { style: { paletteId: 'c_yokyokyok01' } } }), /Lejant satırı bulunamadı/);
  const B = { name: 'x', nameEn: '', color: '#2563eb', color2: '', pattern: 'solid', fg: '', public: true, order: 0 };
  while (s.palette.length < LIMITS.palette) s.palette.push({ ...B, id: `c_dolgu${String(s.palette.length).padStart(6, '0')}` });
  const cap = `En fazla ${LIMITS.palette} lejant satırı olabilir | At most ${LIMITS.palette} legend rows are allowed`;
  assert.equal(fail({ kind: 'palette:create', entry: { name: 'fazla' } }), cap);
  assert.equal(fail({ kind: 'party:create', name: 'Lejantlı', legend: true, account: null, faction: {} }), cap);
  for (const m of [fail({ kind: 'palette:update', id: 'c_yok', patch: {} }), cap]) assert.doesNotMatch(m, /renk etiketi|color tag/i);
});
