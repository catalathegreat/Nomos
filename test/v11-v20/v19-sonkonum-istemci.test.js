// v19 sonkonum kolu, istemci: store'un son bilinen konum yamasi, "taraf gozuyle bak" suzmesi ve isaret metinleri
// (public/js/store.js, public/js/lastseen.js). Kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi. Tarayici yerine
// kucuk sahte ortam (test/v16-iskelet.test.js kalibi); ag yok.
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
function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = memStore();
globalThis.localStorage.setItem('nomos.lang', 'tr');
globalThis.sessionStorage = memStore();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
class FakeNode {}
class FakeEl extends FakeNode {
  constructor(tag) { super(); this.tagName = String(tag).toUpperCase(); this.childNodes = []; this.attrs = {}; this.dataset = {}; this.style = {}; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  append(...n) { this.childNodes.push(...n); }
  addEventListener() {}
  removeEventListener() {}
}
globalThis.Node = FakeNode;
globalThis.document = {
  documentElement: new FakeEl('html'), body: new FakeEl('body'), activeElement: null,
  createElement: (t) => new FakeEl(t), createTextNode: (t) => ({ textContent: String(t) }),
  getElementById: () => null, querySelector: () => null, addEventListener() {}, removeEventListener() {},
};

const { store, isMetaPatch } = await import('../../public/js/store.js');
const ls = await import('../../public/js/lastseen.js');
const { composeRoundState, publicRoundView } = await import('../../public/js/roundplay-core.js');

const view = { geometry: { type: 'Point', coordinates: [35.5, 33.9] }, icon: { key: 'zm:infantry', color: '#64748b' }, title: 'Sarı Üs', titleEn: 'Yellow Base', status: 'active' };
const admin = { id: 'p_masa000001', role: 'admin', username: 'masa', displayName: 'Kriz Masası', groupIds: [] };
const dela = { id: 'p_dela000001', role: 'delegate', username: 'dela', displayName: 'Mavi Delege', groupIds: ['g_mavi000001'] };
const delb = { id: 'p_delb000001', role: 'delegate', username: 'delb', displayName: 'Kızıl Delege', groupIds: [] };
const markA = { id: 'ls_aaaaaaaa01', itemId: 'i_hedef00001', factionId: 'f_mavi000001', for: { profiles: [], groups: ['g_mavi000001'] }, at: Date.UTC(2026, 10, 22, 11, 5), gameDate: '2031-05-04', view };
const markB = { id: 'ls_bbbbbbbb01', itemId: 'i_hedef00001', for: { profiles: [delb.id], groups: [] }, at: Date.UTC(2026, 10, 22, 11, 6), view: { ...view, title: 'Kızıl görüş' } };

function adminState(lastSeen) {
  return {
    session: { id: 's_test000001', rev: 1, settings: {} }, me: admin, profiles: [admin, dela, delb],
    groups: [{ id: 'g_mavi000001', name: 'Mavi Kabine', nameEn: '' }], layers: [], items: [], countries: {}, palette: [],
    factions: [{ id: 'f_mavi000001', name: 'Mavi Ordu' }], relations: {}, unitTypes: [], battles: [], bulletins: [],
    ...(lastSeen ? { lastSeen } : {}), log: [], online: [],
  };
}

test('store: lastSeen yamasi veri yamasidir; upsert ve remove; tam durum alansizsa bos liste', () => {
  store.setState(adminState(null));
  assert.deepEqual(store.raw.lastSeen, []);
  assert.equal(isMetaPatch({ lastSeen: { upsert: [markA], remove: [] } }), false);
  const seen = [];
  const off = store.on('change', (d) => seen.push(d));
  store.applyPatch({ rev: 2, lastSeen: { upsert: [markA, markB], remove: [] } });
  assert.deepEqual(store.raw.lastSeen.map((m) => m.id), [markA.id, markB.id]);
  assert.equal(seen.at(-1).lastSeen, true);
  assert.equal(seen.at(-1).meta, false);
  store.applyPatch({ rev: 3, lastSeen: { upsert: [], remove: [markA.id] } });
  assert.deepEqual(store.raw.lastSeen.map((m) => m.id), [markB.id]);
  if (typeof off === 'function') off();
});

test('taraf gozuyle bak: yalniz o tarafin isareti, kimin icin bilgisi yok; sunumda hic isaret yok', () => {
  store.setState(adminState([markA, markB]));
  assert.equal(store.view().lastSeen.length, 2, 'Kriz Masasi hepsini gorur');
  store.setViewAs(dela.id);
  const v = store.view();
  assert.deepEqual(v.lastSeen.map((m) => m.id), [markA.id]);
  assert.equal('for' in v.lastSeen[0], false);
  assert.equal('itemId' in v.lastSeen[0], false);
  assert.equal('factionId' in v.lastSeen[0], false);
  store.setViewAs(null);
  if (typeof store.setPresenting === 'function') {
    store.setPresenting(true);
    assert.equal((store.view().lastSeen || []).length, 0, 'sunum herkese acik gorunum: isaret yok');
    store.setPresenting(false);
  }
});

test('metinler: son goruldu oyun tarihi ve gercek saatle; kimin icin adlari; adsiz isaret', () => {
  store.setState(adminState([markA, markB]));
  ls.initLastSeen({ store }); // haritasiz cagri cizim kurmaz, yalniz baglami alir
  const txt = ls.seenText(markA);
  assert.match(txt, /^Son görüldü: oyun tarihi 04\/05\/2031 · gerçek saat /);
  assert.equal(ls.seenText({}), 'Son görüldü');
  assert.deepEqual(ls.ownerNames(markA), ['Mavi Kabine (grup)']);
  assert.deepEqual(ls.ownerNames(markB), ['Kızıl Delege']);
  assert.deepEqual(ls.ownerNames({ id: 'x', view }), [], 'delege kopyasinda for yok: ad listesi bos');
  assert.equal(ls.markTitle(markA), 'Sarı Üs');
  assert.equal(ls.markTitle({ view: {} }), 'Adsız ikon');
});

test('kayit oynatici: turun isaretleri canlinin yerine gecer; isaret tasimayan eski turda canli kalir; sunum onizlemesinde isaret yok', () => {
  const raw = adminState([markA]);
  assert.deepEqual(composeRoundState(raw, { items: [], lastSeen: [markB] }).lastSeen.map((m) => m.id), [markB.id]);
  assert.deepEqual(composeRoundState(raw, { items: [], lastSeen: [] }).lastSeen, [], 'bos liste: o an isaret yoktu');
  assert.deepEqual(composeRoundState(raw, { items: [] }).lastSeen.map((m) => m.id), [markA.id], 'eski tur: canli');
  assert.equal((publicRoundView(raw, { items: [], lastSeen: [markA, markB] }).lastSeen || []).length, 0);
});

test('onay kutusu yalniz ikonu kaybeden taraf varsa ve oge noktaysa sunulur (cizgi ve alan isaret birakmaz)', () => {
  const point = { geometry: { type: 'Point', coordinates: [35.5, 33.9] } };
  const line = { geometry: { type: 'LineString', coordinates: [[35.5, 33.9], [35.6, 34]] } };
  assert.equal(ls.offersLastSeen(point, { stays: false }, 1), true);
  assert.equal(ls.offersLastSeen(point, { stays: true }, 1), false, 'herkese acik ikon: kimse kaybetmez');
  assert.equal(ls.offersLastSeen(point, { stays: false }, 0), false);
  assert.equal(ls.offersLastSeen(line, { stays: false }, 2), false);
  assert.equal(ls.offersLastSeen({}, { stays: false }, 1), false);
});
