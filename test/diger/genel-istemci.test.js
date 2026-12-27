// Genel denetim 2026-11-08 istemci duzeltmeleri (docs/denetim/genel-2026-11-08/istemci.md, deneyim.md;
// rapor docs/build/genel-duzeltme-istemci.md). Kurgusal Model BM kriz haritasi oyunu; savas mekanigi oyun dengesidir.
// Istemci modulleri tarayici icin yazilmis: '/shared/...' yolunu proje klasorune ceviren bir cozumleme kancasi,
// localStorage taslagi ve modal/dosya secimi icin kucuk bir sahte DOM ile Node'da yuklenir. Leaflet isteyen cizim
// (render.js) burada sinanmaz; tarayicida olculdu (rapor).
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

const memory = new Map();
memory.set('nomos.lang', 'tr');
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => { memory.set(k, String(v)); },
  removeItem: (k) => { memory.delete(k); },
};
globalThis.window = globalThis;
const winListeners = new Map();
globalThis.addEventListener = (ev, fn) => { if (!winListeners.has(ev)) winListeners.set(ev, new Set()); winListeners.get(ev).add(fn); };
globalThis.removeEventListener = (ev, fn) => { winListeners.get(ev)?.delete(fn); };
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });

// ---------------------------------------------------------------- kucuk sahte DOM (yalniz ui.js modal/pickFile icin)

class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.textContent = String(text); this.parentNode = null; }
}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.disabled = false;
    this.id = '';
    this.className = '';
    this.files = null;
    const cls = new Set();
    this.classList = {
      add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  dispatch(ev, extra = {}) { for (const fn of [...(this.listeners[ev] || [])]) fn({ target: this, currentTarget: this, ...extra }); }
  append(...nodes) {
    for (const n of nodes) {
      n.parentNode = this;
      this.childNodes.push(n);
      if (n instanceof FakeEl) this.children.push(n);
    }
  }
  remove() {
    const p = this.parentNode;
    if (!p) return;
    p.childNodes = p.childNodes.filter((x) => x !== this);
    p.children = p.children.filter((x) => x !== this);
    this.parentNode = null;
  }
  get lastElementChild() { return this.children[this.children.length - 1] || null; }
  querySelectorAll(sel) {
    const tags = sel.split(',').map((s) => s.trim().toUpperCase());
    const out = [];
    const walk = (n) => { for (const c of n.children) { if (tags.includes(c.tagName)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  click() { if (!this.disabled) this.dispatch('click'); }
  focus() {}
}
globalThis.Node = FakeNode;
const modalRoot = new FakeEl('div');
const toastRoot = new FakeEl('div');
const docListeners = new Map();
globalThis.document = {
  documentElement: new FakeEl('html'),
  body: new FakeEl('body'),
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => (id === 'modal-root' ? modalRoot : id === 'toast-root' ? toastRoot : null),
  addEventListener: (ev, fn) => { if (!docListeners.has(ev)) docListeners.set(ev, []); docListeners.get(ev).push(fn); },
  removeEventListener: (ev, fn) => { docListeners.set(ev, (docListeners.get(ev) || []).filter((x) => x !== fn)); },
};
function pressEscape() {
  const e = { key: 'Escape', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  for (const fn of [...(docListeners.get('keydown') || [])]) fn(e);
  return e;
}
const tick = () => new Promise((r) => setTimeout(r, 0));

const i18n = await import('../../shared/i18n.js');
const ui = await import('../../public/js/ui.js');
const api = await import('../../public/js/api.js');
const storeMod = await import('../../public/js/store.js');
const { store, isMetaPatch, diffViews } = storeMod;
const log = await import('../../public/js/panels/log.js');
const countries = await import('../../public/js/countries.js');
const inspector = await import('../../public/js/panels/inspector.js');

function inLang(lang, fn) {
  const prev = i18n.getLang();
  i18n.setLang(lang, { reload: false });
  try { return fn(); } finally { i18n.setLang(prev, { reload: false }); }
}

// ---------------------------------------------------------------- 1. meta yama (Y1, O7)

test('meta yama: yalniz kayit saati, kilit, cevrimici ve gunluk meta sayilir', () => {
  assert.equal(isMetaPatch({ rev: 5, session: { savedAt: 1 } }), true);
  assert.equal(isMetaPatch({ online: ['p1'] }), true);
  assert.equal(isMetaPatch({ log: [{ t: 1, action: 'item:update' }], session: { savedAt: 2, lockLost: false } }), true);
  assert.equal(isMetaPatch({ session: { name: 'Yeni ad' } }), false, 'oturum adi veri');
  assert.equal(isMetaPatch({ session: { savedAt: 1, settings: {} } }), false, 'ayar veri');
  assert.equal(isMetaPatch({ items: { upsert: [{ id: 'i1' }] }, session: { savedAt: 1 } }), false);
  for (const key of ['layers', 'countries', 'profiles', 'groups', 'palette', 'factions', 'unitTypes', 'battles', 'relations', 'balance']) {
    assert.equal(isMetaPatch({ [key]: {} }), false, key);
  }
});

// Kriz Masasi + iki taraf, acik ve gizli katman
const ADMIN = { id: 'p_admin', role: 'admin', username: 'km', displayName: 'Kriz Masası', groupIds: [] };
const DEL = { id: 'p_del', role: 'delegate', username: 'disisleri', displayName: 'Dışişleri', displayNameEn: '', groupIds: [] };
const OBS = { id: 'p_obs', role: 'observer', username: 'basin', displayName: 'Basın', groupIds: [] };
const point = (x, y) => ({ type: 'Point', coordinates: [x, y] });
function baseState() {
  return {
    session: { id: 's1', rev: 1, name: 'Deneme' },
    me: ADMIN,
    profiles: [ADMIN, DEL, OBS],
    groups: [],
    layers: [
      { id: 'l_pub', name: 'Açık', order: 0, visibility: { mode: 'public' } },
      { id: 'l_adm', name: 'Gizli', order: 1, visibility: { mode: 'admin' } },
    ],
    items: [
      { id: 'i_pub', layerId: 'l_pub', type: 'marker', title: 'Açık işaret', geometry: point(1, 1), visibility: { mode: 'inherit' } },
      { id: 'i_adm', layerId: 'l_adm', type: 'marker', title: 'Gizli işaret', geometry: point(2, 2), visibility: { mode: 'inherit' } },
    ],
    countries: {},
    palette: [],
  };
}
function captureChanges() {
  const seen = [];
  const off = store.on('change', (d) => seen.push(d));
  return { seen, off };
}

test('store: normal kipte kayit saati yamasi meta bayragiyla gelir, tam cizim istemez', () => {
  store.setState(baseState());
  const { seen, off } = captureChanges();
  store.applyPatch({ rev: 2, session: { savedAt: 123 } });
  off();
  assert.equal(seen.length, 1);
  assert.equal(seen[0].full, false);
  assert.equal(seen[0].meta, true);
  assert.equal(seen[0].session, true);
  assert.equal(store.raw.session.savedAt, 123);
});

test('store: view-as kipinde yama tam cizim yerine suzulmus fark olarak gelir (Y1)', () => {
  store.setState(baseState());
  store.setViewAs(DEL.id);
  assert.equal(store.isViewingAs(), true);
  assert.deepEqual(store.view().items.map((i) => i.id), ['i_pub'], 'delege gizli ogeyi gormez');

  const { seen, off } = captureChanges();
  // kayit saati ve cevrimici: meta, fark hesaplanmaz
  store.applyPatch({ session: { savedAt: 5 } });
  store.applyPatch({ online: [DEL.id] });
  // gizli ogenin degisikligi delegenin gorunumunu degistirmez
  store.applyPatch({ items: { upsert: [{ ...baseState().items[1], title: 'Gizli 2' }] } });
  // acik ogenin degisikligi tek upsert
  store.applyPatch({ items: { upsert: [{ ...baseState().items[0], title: 'Açık 2' }] } });
  // gizli oge acik katmana tasindi: delege icin yeni oge
  store.applyPatch({ items: { upsert: [{ ...baseState().items[1], layerId: 'l_pub' }] } });
  off();
  assert.equal(seen.length, 5);
  assert.ok(seen.every((d) => d.full === false), 'hicbiri tam cizim degil');
  assert.equal(seen[0].meta, true);
  assert.equal(seen[1].meta, true);
  assert.deepEqual(seen[2].items, { upsert: [], remove: [] });
  assert.deepEqual(seen[3].items.upsert, ['i_pub']);
  assert.deepEqual(seen[4].items.upsert, ['i_adm']);
  store.setViewAs(null);
});

test('store: view-as kipinde katman yamasi butun ogeleri karsilastirir, yalniz degisenleri bildirir', () => {
  store.setState(baseState());
  store.setViewAs(DEL.id);
  const { seen, off } = captureChanges();
  // gizli katman herkese acildi: delege icin i_adm gelir, i_pub ayni kalir
  store.applyPatch({ layers: { upsert: [{ ...baseState().layers[1], visibility: { mode: 'public' } }] } });
  // katman yeniden adlandirildi: oge degismez, katman listesi degisir
  store.applyPatch({ layers: { upsert: [{ ...baseState().layers[0], name: 'Açık (yeni)' }] } });
  off();
  assert.deepEqual(seen[0].items.upsert, ['i_adm']);
  assert.deepEqual(seen[0].items.remove, []);
  assert.equal(seen[0].layers, true);
  assert.deepEqual(seen[1].items.upsert, []);
  assert.equal(seen[1].layers, true);
  store.setViewAs(null);
});

test('diffViews: dar yamada yalniz dokunulan kimlikler, ayni icerik genis yamada atlanir', () => {
  const g = point(0, 0);
  const prev = { items: [{ id: 'a', geometry: g, forcesView: { n: 1 } }, { id: 'b', geometry: g }], countries: { TR: { code: 'TR', geometry: null } }, layers: [], palette: [] };
  const next = { items: [{ id: 'a', geometry: g, forcesView: { n: 1 } }, { id: 'c', geometry: g }], countries: {}, layers: [], palette: [] };
  const narrow = diffViews(prev, next, { items: { upsert: ['c'], remove: ['b'] }, countries: { upsert: [], remove: ['TR'] } });
  assert.deepEqual(narrow.items, { upsert: ['c'], remove: ['b'] });
  assert.deepEqual(narrow.countries, { upsert: [], remove: ['TR'] });
  const broad = diffViews(prev, next, { profiles: true, items: { upsert: [], remove: [] }, countries: { upsert: [], remove: [] } });
  assert.deepEqual(broad.items, { upsert: ['c'], remove: ['b'] }, 'yeniden kurulan forcesView ayni JSON: a degismedi');
  assert.equal(broad.layers, false);
});

test('store: goruntulenen taraf silinince view-as kapanir ve iki dilli bildirim icin olay yayilir (O5)', () => {
  store.setState(baseState());
  store.setViewAs(DEL.id);
  const lost = [];
  const off = store.on('viewAsLost', (info) => lost.push(info));
  const { seen, off: off2 } = captureChanges();
  store.applyPatch({ profiles: { remove: [DEL.id] } });
  off(); off2();
  assert.equal(store.viewAsId, null);
  assert.equal(store.isViewingAs(), false);
  assert.equal(lost.length, 1);
  assert.equal(lost[0].name, 'Dışişleri');
  assert.equal(seen.at(-1).full, true, 'kendi gorunumune tam cizimle doner');
  assert.equal(store.view().items.length, 2, 'Kriz Masasi gorunumu');
});

// ---------------------------------------------------------------- 2. modal: cift gonderim, Esc, ic ice (O1-O3)

function footButtons(backdrop) {
  return backdrop.querySelectorAll('button').filter((b) => b.className.includes('btn') && !b.className.includes('icon-btn'));
}

test('modal: birincil dugme is surerken kilitli; uc hizli tik tek is (O1)', async () => {
  let calls = 0;
  let finish;
  const p = ui.modal({
    title: 'x',
    actions: [{ label: 'Vazgeç', value: null }, { label: 'Kaydet', kind: 'primary', onClick: () => { calls++; return new Promise((r) => { finish = r; }); } }],
  });
  const backdrop = modalRoot.lastElementChild;
  const [cancel, save] = footButtons(backdrop);
  save.click(); save.click(); save.click();
  await tick();
  assert.equal(calls, 1);
  assert.equal(save.disabled, true);
  assert.equal(cancel.disabled, true, 'is surerken Vazgec de kilitli');
  finish('sonuc');
  assert.equal(await p, 'sonuc');
  assert.equal(modalRoot.children.length, 0);
});

test('modal: is surerken Esc ve disari tik kapatmaz, sonuc kaybolmaz (O2)', async () => {
  let finish;
  const p = ui.modal({ title: 'x', actions: [{ label: 'Oluştur', kind: 'primary', onClick: () => new Promise((r) => { finish = r; }) }] });
  const backdrop = modalRoot.lastElementChild;
  footButtons(backdrop)[0].click();
  await tick();
  pressEscape();
  backdrop.dispatch('mousedown', { target: backdrop });
  assert.equal(modalRoot.children.length, 1, 'modal acik');
  finish({ code: 'K7P2QX' });
  assert.deepEqual(await p, { code: 'K7P2QX' }, 'yeni katilim kodu sonucu doner');
});

test('modal: is false donerse dugmeler yeniden acilir, modal acik kalir', async () => {
  let n = 0;
  const p = ui.modal({ title: 'x', actions: [{ label: 'Dene', kind: 'primary', onClick: async () => { n++; return n >= 2 ? 'ok' : false; } }] });
  const btn = footButtons(modalRoot.lastElementChild)[0];
  btn.click();
  await tick(); await tick();
  assert.equal(btn.disabled, false);
  assert.equal(modalRoot.children.length, 1);
  btn.click();
  assert.equal(await p, 'ok');
});

test('modal: ic ice modalda Esc yalniz ustteki modali kapatir (O3)', async () => {
  const outer = ui.modal({ title: 'dis' });
  const inner = ui.modal({ title: 'ic' });
  assert.equal(modalRoot.children.length, 2);
  const e = pressEscape();
  assert.equal(e.defaultPrevented, true);
  assert.equal(await inner, null);
  assert.equal(modalRoot.children.length, 1, 'distaki acik');
  pressEscape();
  assert.equal(await outer, null);
  assert.equal(modalRoot.children.length, 0);
});

test('pickFile: dosya penceresi iptal edilince null doner, gizli girdi kalkar (D2)', async () => {
  const p = ui.pickFile('.json');
  const input = document.body.lastElementChild;
  assert.equal(input.tagName, 'INPUT');
  input.dispatch('cancel');
  assert.equal(await p, null);
  assert.equal(document.body.children.includes(input), false);
});

// ---------------------------------------------------------------- 3. iki dilli hata metni (D9)

test('errorMessage: programlama hatasi iki dilli genel metne, sunucu metni oldugu gibi', () => {
  const origErr = console.error;
  console.error = () => {};
  try {
    const typeErr = new TypeError("Cannot read properties of undefined (reading 'x')");
    assert.match(inLang('tr', () => ui.errorMessage(typeErr)), /Beklenmeyen bir hata/);
    assert.match(inLang('en', () => ui.errorMessage(typeErr)), /An unexpected error/);
    assert.match(inLang('tr', () => ui.errorMessage(new RangeError('x'))), /Beklenmeyen/);
    assert.match(inLang('tr', () => ui.errorMessage(new Error(''))), /Beklenmeyen/);
    assert.match(inLang('tr', () => ui.errorMessage(null)), /Beklenmeyen/);
    assert.match(inLang('tr', () => ui.errorMessage(new TypeError('Failed to fetch'))), /Sunucuya ulaşılamadı/);
    assert.equal(ui.errorMessage(new Error('Katman bulunamadı')), 'Katman bulunamadı');
    assert.equal(ui.errorMessage('Düz metin'), 'Düz metin');
  } finally {
    console.error = origErr;
  }
});

// ---------------------------------------------------------------- 4. cikista pano (O6)

test('clearAuth: Kriz Masasinin panosu cikista silinir', () => {
  localStorage.setItem('nomos.auth', '{"token":"x"}');
  localStorage.setItem('nomos.clipboard', '{"v":1,"items":[{"forces":[]}]}');
  localStorage.setItem('nomos.lang', 'tr');
  api.clearAuth();
  assert.equal(localStorage.getItem('nomos.auth'), null);
  assert.equal(localStorage.getItem('nomos.clipboard'), null);
  assert.equal(localStorage.getItem('nomos.lang'), 'tr', 'tarayici tercihi kalir');
});

// ---------------------------------------------------------------- 5. toprak aktar / birlestirme telafisi (Y2)

// SPEC-v7 3: istemci tarafi geri alma kalkti; toprak aktar, birlestir ve bol tek country:batch op'u gonderir ve sunucuda
// atomiktir. Ayrintili davranis testleri test/v7-toprak.test.js'te.
test('SPEC-v7 3: istemci tarafi geri alma (undoPlan, undoWrite) kalkti', () => {
  assert.equal(countries.undoPlan, undefined);
  assert.equal(countries.undoWrite, undefined);
});

// ---------------------------------------------------------------- 6. ulke katmani kimlikle (D8) ve ad duzeltmesi

test('pickCountryLayerId: once var olan ulke degisikliklerinin katmani, yoksa ad', () => {
  const layers = [{ id: 'l1', name: 'Sınırlar (yeni ad)' }, { id: 'l2', name: 'Siyasi  Sınırlar ' }, { id: 'l3', name: 'Ordu' }];
  assert.equal(countries.pickCountryLayerId(layers, { SYR: { layerId: 'l1' }, LBN: { layerId: 'l1' }, ISR: { layerId: 'l3' } }), 'l1');
  assert.equal(countries.pickCountryLayerId(layers, { SYR: { layerId: 'silinmis' } }), 'l2', 'bosluk farki yok sayilir');
  assert.equal(countries.pickCountryLayerId([{ id: 'x', name: '', nameEn: 'Political Borders' }], {}), 'x');
  assert.equal(countries.pickCountryLayerId([{ id: 'x', name: 'Political borders' }], {}), 'x', 'Ingilizce yazilmis ad');
  assert.equal(countries.pickCountryLayerId(layers.slice(2), {}), '');
});

test('trNameOf: veri dosyasinda Turkcesi eksik adlar duzeltilir (deneyim D-14)', () => {
  assert.equal(countries.trNameOf('IOA', { name: 'Indian Ocean Ter.', nameTr: 'Australian Indian Ocean Territories' }), 'Avustralya Hint Okyanusu Toprakları');
  assert.equal(countries.trNameOf('ALD', { name: 'Åland', nameTr: 'Åland' }), 'Åland Adaları');
  assert.equal(countries.trNameOf('TUR', { name: 'Turkey', nameTr: 'Türkiye' }), 'Türkiye');
});

// ---------------------------------------------------------------- 7. durum dugmeleri (deneyim D-7)

test('statusKeysFor: ok, cizgi ve metinde yalniz anlamli durumlar; eski durum kaybolmaz', () => {
  const all = ['active', 'damaged', 'disorganized', 'destroyed', 'unverified', 'planned'];
  assert.deepEqual(inspector.statusKeysFor('marker', 'active'), all);
  assert.deepEqual(inspector.statusKeysFor('polygon', 'active'), all);
  assert.deepEqual(inspector.statusKeysFor('arrow', 'active'), ['active', 'unverified', 'planned']);
  assert.deepEqual(inspector.statusKeysFor('line', undefined), ['active', 'unverified', 'planned']);
  assert.deepEqual(inspector.statusKeysFor('label', 'planned'), ['active', 'unverified', 'planned']);
  assert.deepEqual(inspector.statusKeysFor('arrow', 'damaged'), ['active', 'damaged', 'unverified', 'planned'], 'eski kayit');
});

// ---------------------------------------------------------------- 8. gunluk: oturum ayari kaydinin fields alani (madde 11)

test('gunluk: session:update kaydi fields alanindan etiketlenir', () => {
  const pair = (fields) => log.fieldsChangePair(fields);
  assert.deepEqual(pair(['gameDate']), ['oyun tarihini değiştirdi', 'changed the game date']);
  assert.deepEqual(pair(['conditions']), ['saat ve hava koşullarını değiştirdi', 'changed the time of day and weather']);
  assert.deepEqual(pair(['gameDate', 'conditions']), ['oyun tarihini ve koşulları değiştirdi', 'changed the game date and conditions']);
  assert.deepEqual(pair(['name']), ['oturumu yeniden adlandırdı', 'renamed the session']);
  assert.deepEqual(pair(['name', 'nameEn']), ['oturumu yeniden adlandırdı', 'renamed the session']);
  assert.deepEqual(pair(['name', 'gameDate']), ['oturum adını ve oyun ayarlarını değiştirdi', 'changed the session name and game settings']);
  assert.equal(pair(['baseLayer']), null, 'bilinmeyen alan: genel etiket');
  assert.equal(pair([]), null);
  assert.equal(pair(undefined), null);
  // degerleriyle gelirse tarihin kaldirildigi da bilinir
  assert.deepEqual(pair({ gameDate: '' }), ['oyun tarihini kaldırdı', 'removed the game date']);
  assert.deepEqual(pair({ gameDate: '2027-01-15' }), ['oyun tarihini değiştirdi', 'changed the game date']);

  store.raw.session = { id: 's9', settings: {} };
  const e = { t: 77, by: 'p_admin', action: 'session:update', title: 'Deneme', fields: ['gameDate'] };
  assert.equal(inLang('tr', () => log.actionLabel(e.action, e)), 'oyun tarihini değiştirdi');
  assert.equal(inLang('en', () => log.actionLabel(e.action, e)), 'changed the game date');
  assert.equal(inLang('tr', () => log.actionLabel(e.action, { ...e, fields: ['baseLayer'] })), 'oturum ayarlarını değiştirdi');
  assert.equal(inLang('tr', () => log.actionLabel(e.action, { ...e, fields: undefined })), 'oturum ayarlarını değiştirdi', 'eski kayit, isaret yok');
});

test('v19 1. gecis A-2: degisikligi olmayan ilin panel notu ili adlandirir, ulkeninki ulkeyi (iki dil)', () => {
  assert.match(inLang('tr', () => inspector.firstChangeNote('TUR-2229')), /^Bu ilde yapacağınız ilk değişiklik/);
  assert.match(inLang('en', () => inspector.firstChangeNote('LBN-2875')), /^The first change you make to this province/);
  assert.match(inLang('tr', () => inspector.firstChangeNote('TUR')), /^Bu ülkede yapacağınız ilk değişiklik/);
  assert.match(inLang('en', () => inspector.firstChangeNote('TUR')), /^The first change you make to this country/);
});
