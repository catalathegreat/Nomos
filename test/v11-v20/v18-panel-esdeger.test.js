// Nomos: kurgusal Model BM kriz haritasi. SPEC-v18 5 (K3) harita paneli: artimli cizimin tam cizimle ayni DOM'u
// urettigi tohumlu rastgele yama dizisiyle sinanir (gercek store.js ve panels/layers.js, sahte DOM). Zararsiz arayuz
// test kodu. Ayrica: etkilenmeyen satir dugumu ayni nesne, klavye odagi ilgisiz yamada yerinde, silinen odakli satirda
// odak komsuya, arama kutusu yazarken yama, kilit sonradan degisince birakma karari, secili satira kaydirma yalniz
// secim olayinda (K-15), olcum kancasi kayit biriktirmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { installFakeDom, serialize, fire, dataTransfer, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const dom = installFakeDom();
const i18n = await import('../../shared/i18n.js');
const { store } = await import('../../public/js/store.js');
const LP = await import('../../public/js/panels/layers.js');

const tick = () => new Promise((r) => { setTimeout(r, 0); });
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

// ---------------------------------------------------------------- tohumlu rastgele
function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (n) => Math.floor(next() * n),
    pick: (arr) => (arr.length ? arr[Math.floor(next() * arr.length)] : undefined),
    chance: (p) => next() < p,
  };
}

const WORDS = ['Kuzey', 'Güney', 'Köprü', 'Liman', 'Tepe', 'Vadi', 'Ada', 'Kale', 'Nehir', 'Ova', 'Kamp', 'Geçit'];
const TYPES = ['marker', 'polygon', 'line', 'arrow', 'circle', 'label'];
const STATUSES = ['active', 'damaged', 'destroyed', 'unverified', 'planned'];
const PROFILES = [
  { id: 'adm', role: 'admin', username: 'masa', displayName: 'Kriz Masası' },
  { id: 'd1', role: 'delegate', username: 'd1', displayName: 'Alfa', groupIds: ['g1'], canEdit: true },
  { id: 'd2', role: 'delegate', username: 'd2', displayName: 'Beta', groupIds: [] },
  { id: 'o1', role: 'observer', username: 'o1', displayName: 'Gözlemci', groupIds: ['g1'] },
];

function geomFor(type, r) {
  const x = 30 + r.next() * 10;
  const y = 30 + r.next() * 5;
  if (type === 'polygon') return { type: 'Polygon', coordinates: [[[x, y], [x + 1, y], [x + 1, y + 1], [x, y]]] };
  if (type === 'line' || type === 'arrow') return { type: 'LineString', coordinates: [[x, y], [x + 1, y + 1]] };
  return { type: 'Point', coordinates: [x, y] };
}

function randomVis(r) {
  const k = r.int(5);
  if (k === 0) return { mode: 'inherit' };
  if (k === 1) return { mode: 'public' };
  if (k === 2) return { mode: 'admin' };
  if (k === 3) return { mode: 'custom', allowedProfiles: [r.pick(['d1', 'd2', 'o1'])], allowedGroups: [] };
  return undefined;
}

// Bir komite ve rastgele yama dizisi. asAdmin=false: delege gozuyle (duzenleme yetkili, "siz" isareti)
function makeWorld(seed, asAdmin) {
  const r = rng(seed);
  let n = 0;
  const layers = [];
  const items = [];
  for (let i = 0; i < 4; i++) {
    layers.push({ id: `L${i}`, name: `Katman ${i}`, nameEn: i % 2 ? `Layer ${i}` : '', order: i, visibility: r.pick([{ mode: 'public' }, { mode: 'admin' }, { mode: 'custom', allowedProfiles: ['d1'], allowedGroups: ['g1'] }]) });
  }
  const mkItem = (layerId) => {
    const type = r.pick(TYPES);
    n++;
    return {
      id: `it${seed}_${n}`, layerId, type, title: r.chance(0.15) ? '' : `${r.pick(WORDS)} ${n}`, titleEn: r.chance(0.3) ? `En ${n}` : '',
      status: r.pick(STATUSES), geometry: geomFor(type, r), icon: type === 'marker' ? { shape: r.pick(['circle', 'square']), color: r.pick(['#a00', '#0a0', '#00a']) } : undefined,
      style: type !== 'marker' ? { color: r.pick(['#a00', '#0a0']), weight: 2 } : undefined,
      visibility: randomVis(r), mine: !asAdmin && r.chance(0.3), forces: r.int(10),
    };
  };
  for (let i = 0; i < 24; i++) items.push(mkItem(`L${r.int(4)}`));
  const countries = {
    TUR: { code: 'TUR', name: 'Türkiye', layerId: 'L1', visibility: { mode: 'public' } },
    GRC: { code: 'GRC', name: 'Yunanistan', visibility: { mode: 'admin' } },
    CYP: { code: 'CYP', name: 'Kıbrıs', layerId: '', draftOnly: true },
  };
  const me = asAdmin ? PROFILES[0] : PROFILES[1];
  const state = {
    session: { id: `S${seed}`, code: 'AAAAAA', name: 'Deneme' }, me, profiles: PROFILES.map((p) => ({ ...p })),
    groups: [{ id: 'g1', name: 'Kuzey grubu' }], layers, items, countries,
    palette: [{ id: 'p1', name: 'Mavi', color: '#2244aa', order: 0 }],
  };
  return { r, state, mkItem, layerIds: () => store.raw.layers.map((l) => l.id), nextId: () => { n++; return n; } };
}

function listBox() {
  return dom.host.querySelector('.layer-list');
}
function searchBox() {
  return dom.host.querySelector('.layer-search');
}
function freshBox() {
  const b = new FakeEl('div');
  b.className = 'layer-list';
  b.setAttribute('role', 'tree');
  return b;
}
const dump = (box) => box.childNodes.map((c) => serialize(c)).join('\n');

function upsert(it) {
  store.applyPatch({ items: { upsert: [it] } });
}

// Bir adimin islemleri. Her biri store'un gercek yollarindan ya da paneldeki gercek dinleyicilerden gecer.
function makeOps(w, asAdmin) {
  const { r } = w;
  const anyItem = () => r.pick(store.raw.items);
  const anyRow = () => r.pick(listBox().querySelectorAll('.item-row[data-key]'));
  const ops = {
    addItem: () => upsert(w.mkItem(r.chance(0.08) ? 'Lgone' : r.pick(w.layerIds()) || 'L0')),
    removeItem: () => { const it = anyItem(); if (it) store.applyPatch({ items: { remove: [it.id] } }); },
    moveGeom: () => { const it = anyItem(); if (it) upsert({ ...it, geometry: geomFor(it.type, r) }); },
    rename: () => { const it = anyItem(); if (it) upsert({ ...it, title: r.chance(0.2) ? '' : `${r.pick(WORDS)} ${w.nextId()}` }); },
    renameEn: () => { const it = anyItem(); if (it) upsert({ ...it, titleEn: r.chance(0.5) ? '' : `Name ${w.nextId()}` }); },
    changeLayer: () => { const it = anyItem(); if (it) upsert({ ...it, layerId: r.pick(w.layerIds()) || 'L0' }); },
    itemVis: () => { const it = anyItem(); if (it) upsert({ ...it, visibility: randomVis(r) }); },
    status: () => { const it = anyItem(); if (it) upsert({ ...it, status: r.pick(STATUSES) }); },
    style: () => {
      const it = anyItem();
      if (!it) return;
      if (it.type === 'marker') upsert({ ...it, icon: { ...(it.icon || {}), color: r.pick(['#111', '#a00', '#0a0']) } });
      else upsert({ ...it, style: { ...(it.style || {}), color: r.pick(['#111', '#a00']), paletteId: r.chance(0.3) ? 'p1' : undefined } });
    },
    irrelevant: () => { const it = anyItem(); if (it) upsert({ ...it, forces: r.int(100), description: `not ${r.int(9)}` }); },
    mine: () => { const it = anyItem(); if (it) upsert({ ...it, mine: !it.mine }); },
    addLayer: () => {
      const id = `LN${w.nextId()}`;
      store.applyPatch({ layers: { upsert: [{ id, name: `Yeni ${id}`, nameEn: '', order: r.int(10), visibility: { mode: r.pick(['public', 'admin']) } }] } });
    },
    removeLayer: () => {
      const l = r.pick(store.raw.layers);
      if (!l || store.raw.layers.length < 2) return;
      // sunucu gibi: katmanin ogeleri ya tasinir ya silinir (bazen yetim kalir)
      const moved = store.raw.items.filter((i) => i.layerId === l.id);
      const patch = { layers: { remove: [l.id] } };
      if (r.chance(0.5)) patch.items = { remove: moved.map((i) => i.id) };
      store.applyPatch(patch);
    },
    renameLayer: () => { const l = r.pick(store.raw.layers); if (l) store.applyPatch({ layers: { upsert: [{ ...l, name: `${r.pick(WORDS)} katmanı` }] } }); },
    lockLayer: () => { const l = r.pick(store.raw.layers); if (l) store.applyPatch({ layers: { upsert: [{ ...l, locked: !l.locked }] } }); },
    layerVis: () => { const l = r.pick(store.raw.layers); if (l) store.applyPatch({ layers: { upsert: [{ ...l, visibility: r.pick([{ mode: 'public' }, { mode: 'admin' }, { mode: 'custom', allowedProfiles: ['d2'], allowedGroups: [] }]) }] } }); },
    reorder: () => { const l = r.pick(store.raw.layers); if (l) store.applyPatch({ layers: { upsert: [{ ...l, order: r.int(12) - 2 }] } }); },
    collapse: () => {
      const c = r.pick(listBox().querySelectorAll('.caret-btn'));
      if (c) fire(c, 'click');
    },
    hideLocal: () => { const l = r.pick(store.raw.layers); if (l) store.setLayerShown(l.id, !store.isLayerShown(l.id)); },
    // Ctrl+tik ve Ctrl+Enter yalniz Kriz Masasinin kendi gozunde secer; oteki durumda satir haritada odaklar (render.js
    // bu sahte ortamda kurulu degil), o yuzden yalniz secimin acik oldugu durumda denenir
    pickRow: () => { const row = anyRow(); if (row && store.isAdmin() && !store.isViewingAs()) fire(row, 'click', { ctrlKey: true }); },
    pickKeyboard: () => { const row = anyRow(); if (row && store.isAdmin() && !store.isViewingAs()) fire(row, 'keydown', { key: 'Enter', ctrlKey: true }); },
    select: () => {
      const k = r.int(4);
      if (k === 0) store.select(null);
      else if (k === 1) store.select({ kind: 'country', id: r.pick(Object.keys(store.raw.countries)) || 'TUR' });
      else { const it = anyItem(); if (it) store.select({ kind: 'item', id: it.id }); }
    },
    multi: () => { store.selectMany(store.raw.items.filter(() => r.chance(0.3)).map((i) => i.id)); },
    search: () => { searchBox().value = r.pick(['', '', '', 'a', 'kat', 'köprü', 'zzz', 'it', 'türk']); },
    country: () => {
      const code = r.pick(['TUR', 'GRC', 'CYP', 'BGR', 'SYR']);
      if (r.chance(0.25)) { store.applyPatch({ countries: { remove: [code] } }); return; }
      store.applyPatch({ countries: { upsert: [{ code, name: r.chance(0.3) ? '' : `${code} adı`, layerId: r.chance(0.5) ? (r.pick(w.layerIds()) || '') : '', visibility: randomVis(r), draftOnly: r.chance(0.2) }] } });
    },
    palette: () => { store.applyPatch({ palette: { upsert: [{ id: 'p1', name: 'Mavi', color: r.pick(['#2244aa', '#aa2244']), order: 0 }] } }); },
    profile: () => { store.applyPatch({ profiles: { upsert: [{ ...store.raw.profiles.find((p) => p.id === 'd2'), displayName: `Beta ${r.int(9)}` }] } }); },
    war: () => { store.applyPatch({ factions: { upsert: [{ id: 'f1', name: `Taraf ${r.int(9)}` }] } }); },
    connection: () => { store.connected = !store.connected; store.emit('connection', store.connected); },
    showAll: () => { const b = r.pick(listBox().querySelectorAll('.more-row')); if (b) fire(b, 'click'); },
    lang: () => { i18n.setLang(r.chance(0.5) ? 'tr' : 'en', { reload: false }); },
    bulk: () => {
      // tek katmana 160 oge: "+ N oge daha goster" satiri
      const lid = r.pick(w.layerIds()) || 'L0';
      store.applyPatch({ items: { upsert: Array.from({ length: 160 }, () => w.mkItem(lid)) } });
    },
  };
  if (asAdmin) {
    ops.viewAs = () => { store.setViewAs(r.chance(0.4) ? null : r.pick(['d1', 'd2', 'o1'])); };
    // sunum kipi (Ç-8): yalniz herkese acik olanlar; cikista artimli cizim tam cizime esit
    ops.present = () => { store.setPresenting(!store.presenting); };
    ops.preview = () => {
      if (r.chance(0.4)) { store.setPreview(null); return; }
      const items = store.raw.items.filter(() => r.chance(0.7)).map((i) => ({ ...i, title: r.chance(0.2) ? `${i.title} (eski)` : i.title }));
      store.setPreview({ key: `k${w.nextId()}`, data: { items, layers: store.raw.layers.slice(0, 3), countries: {} } });
    };
  }
  return ops;
}

const WEIGHTS = {
  addItem: 8, removeItem: 5, moveGeom: 6, rename: 6, renameEn: 3, changeLayer: 5, itemVis: 4, status: 4, style: 4,
  irrelevant: 5, mine: 2, addLayer: 2, removeLayer: 2, renameLayer: 2, lockLayer: 3, layerVis: 2, reorder: 3,
  collapse: 4, hideLocal: 3, pickRow: 4, pickKeyboard: 2, select: 4, multi: 3, search: 4, country: 4, palette: 1,
  profile: 1, war: 2, connection: 1, showAll: 2, lang: 1, bulk: 0.4, viewAs: 2, preview: 3, present: 2,
};

async function boot(w) {
  if (store.presenting) store.setPresenting(false);
  store.setPreview(null);
  store.setViewAs(null);
  i18n.setLang('tr', { reload: false });
  store.setState(w.state);
  store.connected = true;
  if (!booted) {
    LP.init({});
    booted = true;
    // loadDeps (render.js, icons.js, countries.js) bitsin: genel imza bir kez degisir
    for (let i = 0; i < 20; i++) await tick();
    await wait(30);
  }
  searchBox().value = '';
  LP.renderLayersNow();
}
let booted = false;

async function runSeed(seed, asAdmin, steps = 220) {
  const w = makeWorld(seed, asAdmin);
  await boot(w);
  const ops = makeOps(w, asAdmin);
  const names = Object.keys(ops);
  const total = names.reduce((s, k) => s + (WEIGHTS[k] || 1), 0);
  const counts = {};
  for (let step = 0; step < steps; step++) {
    let x = w.r.next() * total;
    let name = names[0];
    for (const k of names) { x -= WEIGHTS[k] || 1; if (x <= 0) { name = k; break; } }
    ops[name]();
    counts[name] = (counts[name] || 0) + 1;
    LP.renderLayersNow();
    const full = LP.renderLayersInto(freshBox());
    const a = dump(listBox());
    const b = dump(full);
    if (a !== b) {
      const al = a.split('\n');
      const bl = b.split('\n');
      const i = al.findIndex((l, j) => l !== bl[j]);
      assert.fail(`tohum ${seed} adim ${step} (${name}): artimli cizim tam cizimden ayristi\n  artimli: ${al[i]}\n  tam:     ${bl[i]}`);
    }
  }
  return counts;
}

test('esdegerlik: uc tohum, 220 adimlik rastgele yama dizisi; artimli DOM = tam cizim DOM (Kriz Masasi)', async () => {
  for (const seed of [11, 2024, 777]) {
    const counts = await runSeed(seed, true);
    // dizi gercekten her islemi denedi
    for (const k of ['addItem', 'removeItem', 'rename', 'changeLayer', 'lockLayer', 'collapse', 'pickRow', 'search', 'viewAs', 'preview', 'present', 'country']) {
      assert.ok(counts[k] > 0, `tohum ${seed}: ${k} hic denenmedi`);
    }
  }
  store.setPreview(null);
  store.setViewAs(null);
  store.setPresenting(false);
});

test('esdegerlik: delege gozuyle (duzenleme yetkili, "siz" isareti), 220 adim', async () => {
  await runSeed(4242, false);
  i18n.setLang('tr', { reload: false });
});

// Rastgele dizide bir islemin belli bir kipte (taraf gozu, onizleme) denenmesi sansa kalir; burada her islem her kipte
// dort kez denenir (ornegin taraf gozunde kilit: aday katman kumesi bos oldugu icin kilit yalniz kilit isaretini degistirir)
test('esdegerlik: her islem her kipte (Kriz Masasi, taraf gozu, onizleme, arama acik, sunum)', async () => {
  const w = makeWorld(99, true);
  await boot(w);
  const ops = makeOps(w, true);
  const modes = {
    masa: () => { store.setPreview(null); store.setViewAs(null); searchBox().value = ''; },
    tarafGozu: () => { store.setPreview(null); store.setViewAs('d1'); searchBox().value = ''; },
    onizleme: () => { store.setViewAs(null); store.setPreview({ key: `m${w.nextId()}`, data: { items: store.raw.items.slice(0, 20), layers: store.raw.layers, countries: store.raw.countries } }); searchBox().value = ''; },
    arama: () => { store.setPreview(null); store.setViewAs(null); searchBox().value = 'a'; },
    sunum: () => { store.setPreview(null); store.setViewAs(null); searchBox().value = ''; if (!store.presenting) store.setPresenting(true); },
  };
  for (const [mode, enter] of Object.entries(modes)) {
    if (mode !== 'sunum' && store.presenting) store.setPresenting(false);
    for (const [name, fn] of Object.entries(ops)) {
      if (name === 'viewAs' || name === 'preview' || name === 'bulk' || name === 'search' || name === 'present') continue;
      for (let k = 0; k < 4; k++) {
        enter();
        LP.renderLayersNow();
        fn();
        LP.renderLayersNow();
        const a = dump(listBox());
        const b = dump(LP.renderLayersInto(freshBox()));
        if (a !== b) {
          const al = a.split('\n');
          const bl = b.split('\n');
          const i = al.findIndex((l, j) => l !== bl[j]);
          assert.fail(`kip ${mode}, islem ${name}: ayristi\n  artimli: ${al[i]}\n  tam:     ${bl[i]}`);
        }
      }
    }
  }
  store.setPresenting(false);
  store.setPreview(null);
  store.setViewAs(null);
  searchBox().value = '';
  i18n.setLang('tr', { reload: false });
});

// ---------------------------------------------------------------- artimlilik ve odak

function smallWorld() {
  const items = [];
  for (let i = 0; i < 6; i++) items.push({ id: `a${i}`, layerId: 'LA', type: 'marker', title: `A ${i}`, status: 'active', geometry: { type: 'Point', coordinates: [30, 30] } });
  for (let i = 0; i < 4; i++) items.push({ id: `b${i}`, layerId: 'LB', type: 'line', title: `B ${i}`, status: 'active', geometry: { type: 'LineString', coordinates: [[30, 30], [31, 31]] } });
  return {
    session: { id: 'S-small', code: 'BBBBBB' }, me: PROFILES[0], profiles: PROFILES.map((p) => ({ ...p })), groups: [],
    layers: [{ id: 'LA', name: 'A katmanı', order: 0, visibility: { mode: 'public' } }, { id: 'LB', name: 'B katmanı', order: 1, visibility: { mode: 'public' } }],
    items, countries: {}, palette: [],
  };
}
const rowOf = (key) => listBox().querySelector(`.item-row[data-key="${key}"]`);

test('artimli: ilgisiz yama etkilenmeyen satir dugumlerini ve baslik dugumunu yeniden kullanir', async () => {
  await boot({ state: smallWorld() });
  const before = rowOf('i:a2');
  const headA = listBox().querySelector('[data-layer="LA"]').firstChild;
  const s0 = LP.layersRenderStats();
  store.applyPatch({ items: { upsert: [{ id: 'b9', layerId: 'LB', type: 'line', title: 'B 9', status: 'active', geometry: { type: 'LineString', coordinates: [[30, 30], [31, 31]] } }] } });
  LP.renderLayersNow();
  assert.equal(rowOf('i:a2'), before, 'A katmanindaki satir ayni nesne');
  assert.equal(listBox().querySelector('[data-layer="LA"]').firstChild, headA, 'A katmaninin basligi ayni nesne');
  const s1 = LP.layersRenderStats();
  // yeni satir + B basligi (sayac degisti) kuruldu; geri kalan yeniden kullanildi
  assert.ok(s1.built - s0.built <= 3, `kurulan dugum ${s1.built - s0.built}`);
  assert.ok(s1.reused - s0.reused >= 10, `yeniden kullanilan ${s1.reused - s0.reused}`);
  // geometri degisimi satiri degistirmez: dugum ayni
  const a3 = rowOf('i:a3');
  store.applyPatch({ items: { upsert: [{ ...store.raw.items.find((i) => i.id === 'a3'), geometry: { type: 'Point', coordinates: [33, 33] } }] } });
  LP.renderLayersNow();
  assert.equal(rowOf('i:a3'), a3);
  // basligi degisen satir yeniden kurulur ve yeni basligi gosterir
  store.applyPatch({ items: { upsert: [{ ...store.raw.items.find((i) => i.id === 'a3'), title: 'A uc' }] } });
  LP.renderLayersNow();
  assert.notEqual(rowOf('i:a3'), a3);
  assert.equal(rowOf('i:a3').querySelector('.item-title').textContent, 'A uc');
});

test('savas yamasi ve meta yama paneli cizdirmez (kisayol)', async () => {
  await boot({ state: smallWorld() });
  await wait(30);
  const c0 = LP.layersRenderStats().count;
  store.applyPatch({ factions: { upsert: [{ id: 'f1', name: 'Taraf' }] } });
  store.applyPatch({ session: { savedAt: 5 } });
  await wait(40);
  assert.equal(LP.layersRenderStats().count, c0, 'cizim planlanmadi');
  store.applyPatch({ items: { upsert: [{ ...store.raw.items[0], title: 'yeni ad' }] } });
  await wait(40);
  assert.equal(LP.layersRenderStats().count, c0 + 1, 'oge yamasi cizdirir');
});

test('odak: klavyeyle odaklanilan satir ilgisiz yamada, katman sirasi degisince ve kendi basligi degisince yerinde kalir', async () => {
  await boot({ state: smallWorld() });
  const row = rowOf('i:a1');
  row.focus();
  store.applyPatch({ items: { upsert: [{ id: 'b8', layerId: 'LB', type: 'line', title: 'B 8', status: 'active', geometry: { type: 'LineString', coordinates: [[30, 30], [31, 31]] } }] } });
  LP.renderLayersNow();
  assert.equal(document.activeElement, row, 'ilgisiz yama: ayni dugum odakli');
  // katman sirasi degisir: A blogu tasinir (tarayicida tasinan dugum odagini kaybeder), odak geri gelir
  store.applyPatch({ layers: { upsert: [{ ...store.raw.layers.find((l) => l.id === 'LA'), order: 5 }] } });
  LP.renderLayersNow();
  assert.equal(listBox().children[0].dataset.layer, 'LB', 'A blogu alta indi');
  assert.equal(document.activeElement, rowOf('i:a1'), 'tasinan satir odakli');
  // satirin kendi basligi degisir: dugum yeniden kurulur, odak yeni dugume gecer
  store.applyPatch({ items: { upsert: [{ ...store.raw.items.find((i) => i.id === 'a1'), title: 'A bir' }] } });
  LP.renderLayersNow();
  assert.notEqual(rowOf('i:a1'), row);
  assert.equal(document.activeElement, rowOf('i:a1'));
});

test('odak: odakli satirin ogesi silinince ayni katmanda sonraki, yoksa onceki satira, yoksa katman basligina gider', async () => {
  await boot({ state: smallWorld() });
  rowOf('i:a2').focus();
  store.applyPatch({ items: { remove: ['a2'] } });
  LP.renderLayersNow();
  assert.equal(document.activeElement, rowOf('i:a3'), 'sonraki satir');
  rowOf('i:a5').focus();
  store.applyPatch({ items: { remove: ['a5'] } });
  LP.renderLayersNow();
  assert.equal(document.activeElement, rowOf('i:a4'), 'son satir silinince onceki');
  // katmanin butun ogeleri silinir: katman basligindaki ac/daralt dugmesi
  rowOf('i:a0').focus();
  store.applyPatch({ items: { remove: ['a0', 'a1', 'a3', 'a4'] } });
  LP.renderLayersNow();
  assert.equal(document.activeElement, listBox().querySelector('[data-layer="LA"] .caret-btn'));
  // katman silinir: sonraki blogun basligi
  store.applyPatch({ layers: { remove: ['LA'] } });
  LP.renderLayersNow();
  assert.equal(document.activeElement, listBox().querySelector('[data-layer="LB"] .caret-btn'));
});

test('odak: ac/daralt dugmesi odakliyken katlama baslik yeniden kurulsa da dugmede kalir', async () => {
  await boot({ state: smallWorld() });
  const caret = listBox().querySelector('[data-layer="LA"] .caret-btn');
  caret.focus();
  fire(caret, 'click');
  LP.renderLayersNow();
  const now = listBox().querySelector('[data-layer="LA"] .caret-btn');
  assert.notEqual(now, caret, 'baslik yeniden kuruldu (katlama imzada)');
  assert.equal(document.activeElement, now);
  assert.equal(listBox().querySelector('[data-layer="LA"]').getAttribute('aria-expanded'), 'false');
  fire(now, 'click');
  LP.renderLayersNow();
});

test('arama kutusunda yazarken yama: kutu ve metin yerinde, liste suzulu kalir', async () => {
  await boot({ state: smallWorld() });
  const s = searchBox();
  s.focus();
  s.value = 'B 1';
  LP.renderLayersNow();
  store.applyPatch({ items: { upsert: [{ id: 'a7', layerId: 'LA', type: 'marker', title: 'A 7', status: 'active', geometry: { type: 'Point', coordinates: [30, 30] } }] } });
  LP.renderLayersNow();
  assert.equal(document.activeElement, s);
  assert.equal(s.value, 'B 1');
  assert.deepEqual(listBox().querySelectorAll('.item-row').map((n) => n.dataset.key), ['i:b1']);
  s.value = '';
  LP.renderLayersNow();
});

test('surukle-birak: katman kilidi blok yeniden kullanildiktan sonra degisirse birakma karari canli okunur', async () => {
  await boot({ state: smallWorld() });
  const block = listBox().querySelector('[data-layer="LB"]');
  const dt = dataTransfer();
  fire(rowOf('i:a0'), 'dragstart', { dataTransfer: dt });
  let r = fire(block, 'dragover', { dataTransfer: dt });
  assert.equal(r.prevented, true, 'kilitsiz: birakilabilir');
  assert.ok(block.classList.contains('drop-ok'));
  store.applyPatch({ layers: { upsert: [{ ...store.raw.layers.find((l) => l.id === 'LB'), locked: true }] } });
  LP.renderLayersNow();
  assert.equal(listBox().querySelector('[data-layer="LB"]'), block, 'blok ayni dugum');
  r = fire(block, 'dragover', { dataTransfer: dt });
  assert.equal(r.prevented, false, 'kilitli: birakilamaz');
  assert.ok(block.classList.contains('drop-no'));
  assert.match(block.dataset.dropMsg, /Kilitli katman/);
  store.applyPatch({ layers: { upsert: [{ ...store.raw.layers.find((l) => l.id === 'LB'), locked: false }] } });
  LP.renderLayersNow();
  r = fire(block, 'dragover', { dataTransfer: dt });
  assert.equal(r.prevented, true, 'kilit acildi: yine birakilabilir');
  fire(rowOf('i:a0'), 'dragend', { dataTransfer: dt });
  assert.equal(block.classList.contains('drop-ok'), false);
});

test('secim: satir isareti ve coklu secim boyamasi; secili satira kaydirma yalniz secim olayinda (K-15)', async () => {
  await boot({ state: smallWorld() });
  store.select({ kind: 'item', id: 'b2' });
  const row = rowOf('i:b2');
  assert.ok(row.classList.contains('selected'));
  // sahte DOM'da satir kutusu kap kutusuyla ayni (0): gorunur sayilir; kaydirma sayaci ayri sinanir
  const sc0 = row.scrolledIntoView;
  store.applyPatch({ items: { upsert: [{ id: 'a8', layerId: 'LA', type: 'marker', title: 'A 8', status: 'active', geometry: { type: 'Point', coordinates: [30, 30] } }] } });
  LP.renderLayersNow();
  assert.equal(rowOf('i:b2'), row);
  assert.ok(row.classList.contains('selected'));
  assert.equal(row.scrolledIntoView, sc0, 'ilgisiz yama kaydirmaz');
  // coklu secim: haritadaki kume panele yansir, yalniz degisen satirlar boyanir
  store.selectMany(['a1', 'a3']);
  assert.deepEqual(listBox().querySelectorAll('.item-row.picked').map((n) => n.dataset.key).sort(), ['i:a1', 'i:a3']);
  assert.equal(rowOf('i:a1').getAttribute('aria-selected'), 'true');
  store.select(null);
  assert.equal(listBox().querySelectorAll('.item-row.selected').length, 0);
});

test('secim: kaydirma secim olayinda; satir henuz yoksa satir ilk cizildiginde bir kez', async () => {
  await boot({ state: smallWorld() });
  // satirin kutusu kabin disinda: kaydirma gerekir
  const scroller = dom.pane;
  scroller.getBoundingClientRect = () => ({ top: 0, bottom: 100, left: 0, right: 300, width: 300, height: 100 });
  const far = (n) => { n.getBoundingClientRect = () => ({ top: 500, bottom: 532, left: 0, right: 300, width: 300, height: 32 }); return n; };
  const proto = FakeEl.prototype.getBoundingClientRect;
  FakeEl.prototype.getBoundingClientRect = function () { return this.classList.contains('item-row') ? { top: 500, bottom: 532, left: 0, right: 300, width: 300, height: 32 } : proto.call(this); };
  try {
    store.select({ kind: 'item', id: 'b3' });
    assert.equal(rowOf('i:b3').scrolledIntoView, 1, 'secim olayi kaydirir');
    store.applyPatch({ items: { upsert: [{ id: 'a9', layerId: 'LA', type: 'marker', title: 'A 9', status: 'active', geometry: { type: 'Point', coordinates: [30, 30] } }] } });
    LP.renderLayersNow();
    assert.equal(rowOf('i:b3').scrolledIntoView, 1, 'ilgisiz yama kaydirmaz');
    // yeni oge secilir, yamasi sonra gelir
    store.select({ kind: 'item', id: 'yeni1' });
    upsert({ id: 'yeni1', layerId: 'LB', type: 'line', title: 'Yeni', status: 'active', geometry: { type: 'LineString', coordinates: [[30, 30], [31, 31]] } });
    LP.renderLayersNow();
    assert.equal(far(rowOf('i:yeni1')).scrolledIntoView, 1, 'satir gorununce bir kez');
    LP.renderLayersNow();
    assert.equal(rowOf('i:yeni1').scrolledIntoView, 1, 'bir daha degil');
  } finally {
    FakeEl.prototype.getBoundingClientRect = proto;
    delete scroller.getBoundingClientRect;
    store.select(null);
  }
});

// Satir kutusunu ve kap kutusunu elle veren yardimci: rowRect(n) satirin { top, bottom }'u
function withRects(rowRect, fn) {
  const scroller = dom.pane;
  const zero = { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }; // gizli panelde tarayici da sifir verir
  scroller.getBoundingClientRect = () => (scroller.hidden ? zero : { top: 0, bottom: 100, left: 0, right: 300, width: 300, height: 100 });
  const proto = FakeEl.prototype.getBoundingClientRect;
  FakeEl.prototype.getBoundingClientRect = function () {
    if (!this.classList.contains('item-row')) return proto.call(this);
    if (scroller.hidden) return zero;
    const r = rowRect(this);
    return { top: r.top, bottom: r.bottom, left: 0, right: 300, width: 300, height: r.bottom - r.top };
  };
  return Promise.resolve().then(fn).finally(() => {
    FakeEl.prototype.getBoundingClientRect = proto;
    delete scroller.getBoundingClientRect;
    scroller.hidden = false;
    store.select(null);
  });
}

test('I-2: Harita sekmesi kapaliyken yapilan secimde satira sekmeye donunce kaydirilir (yama gelse de gelmese de)', async () => {
  await boot({ state: smallWorld() });
  await withRects(() => ({ top: 500, bottom: 532 }), async () => {
    for (const patch of [false, true]) {
      dom.pane.hidden = true; // sol panelde baska sekme acik
      const id = patch ? 'b3' : 'b2';
      const sc0 = rowOf(`i:${id}`).scrolledIntoView;
      store.select({ kind: 'item', id });
      assert.equal(rowOf(`i:${id}`).scrolledIntoView, sc0, 'gizli panelde kaydirma yok');
      await wait(40); // kullanici bir sure baska sekmede kalir
      assert.equal(rowOf(`i:${id}`).scrolledIntoView, sc0, 'gizli panelde sonraki karelerde de kaydirma yok');
      if (patch) store.applyPatch({ items: { upsert: [{ id: 'a8', layerId: 'LA', type: 'marker', title: 'A 8', status: 'active', geometry: { type: 'Point', coordinates: [30, 30] } }] } });
      dom.pane.hidden = false;
      store.emit('leftTab', 'layers');
      await wait(40);
      assert.ok(rowOf(`i:${id}`).scrolledIntoView > sc0, `${patch ? 'yamali' : 'yamasiz'}: sekmeye donunce secili satira kaydirildi`);
      store.select(null);
    }
  });
});

test('U-2: secili satir kaydirmadan sonra ustteki satirlar cizilip onu asagi iterse birkac kare icinde yeniden kaydirilir; kullanici kaydirinca birakilir', async () => {
  await boot({ state: smallWorld() });
  let top = 50; // ilk denetimde gorunur; sonra ustteki satirlar gercek boyuna gelince itilir
  await withRects((n) => (n.dataset.key === 'i:b3' ? { top, bottom: top + 32 } : { top: 0, bottom: 32 }), async () => {
    const row = rowOf('i:b3');
    let fixes = 0;
    row.scrollIntoView = () => { fixes++; top = 50; }; // kaydirma satiri gorunur alana getirir
    store.select({ kind: 'item', id: 'b3' });
    assert.equal(fixes, 0, 'ilk anda gorunur');
    top = 90; // ustteki satirlar cizildi: satirin alti kabin altinda (122 > 100)
    await wait(80);
    assert.equal(fixes, 1, 'itilen satira bir kez yeniden kaydirildi');
    assert.equal(top, 50);
    // kullanici paneli kaydirir: duzeltme durur, satir gorunmese de geri cekilmez (K-15)
    dom.pane.scrollTop += 400;
    top = 400;
    await wait(80);
    assert.equal(fixes, 1, 'kullanici kaydirdiktan sonra kaydirma yok');
    delete row.scrollIntoView;
    dom.pane.scrollTop = 0;
  });
});

test('olcum kancasi: her cizimde zm-layers-render olcusu birakir ve tamponda biriktirmez (K-15)', async () => {
  await boot({ state: smallWorld() });
  await wait(40); // onceki kurulumun planli cizimi bitsin
  const seen = [];
  const { PerformanceObserver, performance } = await import('node:perf_hooks');
  const obs = new PerformanceObserver((list) => { for (const e of list.getEntries()) if (e.name === 'zm-layers-render') seen.push(e.duration); });
  obs.observe({ entryTypes: ['measure'] });
  for (let i = 0; i < 5; i++) LP.renderLayersNow();
  await wait(20);
  obs.disconnect();
  assert.equal(seen.length, 5, 'gozlemci her cizimi gordu');
  assert.equal(performance.getEntriesByName('zm-layers-render').length, 0, 'tampon bos');
  assert.ok(LP.layersRenderStats().lastMs >= 0);
});

test('bos durum, Ulkeler blogu, arama eslesmezse ileti; delege gorunumunde rozet ve surukleme yok', async () => {
  const st = smallWorld();
  await boot({ state: { ...st, layers: [], items: [], countries: { GRC: { code: 'GRC', name: 'Yunanistan' } } } });
  assert.ok(listBox().querySelector('.empty-state'), 'bos durum');
  assert.ok(listBox().querySelector('.countries-block'), 'katmansiz ulke blogu');
  searchBox().value = 'zzz';
  LP.renderLayersNow();
  assert.ok(listBox().querySelector('.empty'), 'eslesme yok iletisi');
  searchBox().value = '';
  await boot({ state: { ...st, me: PROFILES[2], items: st.items.map((i, k) => ({ ...i, mine: k === 0 })) } });
  assert.equal(listBox().querySelectorAll('.vis-badge').length, 0, 'delegede rozet yok');
  assert.equal(listBox().querySelectorAll('.more-btn').length, 0, 'delegede katman menusu yok');
  assert.equal(rowOf('i:a0').getAttribute('draggable'), null, 'delegede surukleme yok');
  assert.equal(listBox().querySelectorAll('.mine-mark').length, 1, '"siz" isareti');
});
