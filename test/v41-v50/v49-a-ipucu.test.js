// v49 kol A, T-1: "Son bilinen konum" ipucu ikon adini HTML olarak basmaz. Leaflet 1.9.4 bindTooltip ve bindPopup'a verilen
// duz metni innerHTML ile yazar; kullanici metni yalniz dugum olarak verilir. Ikinci test butun istemciye bekcidir.
// Kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi.
import '../yardimcilar/taraf-dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const bound = [];
const chain = () => new Proxy({}, { get: (_, k) => (k === 'then' ? undefined : (...a) => { if (k === 'bindTooltip' || k === 'bindPopup') bound.push([k, a[0]]); return chain(); }) });
globalThis.L = { layerGroup: chain, marker: chain, divIcon: (o) => o };
const { store } = await import('../../public/js/store.js');
const { initLastSeen } = await import('../../public/js/lastseen.js');

test('T-1: adinda HTML olan son konum isaretinin ipucu dugumdur, metni aynen yazar', () => {
  const name = '<img src=x onerror="window.__zx=1">';
  const me = { id: 'p_masa000001', role: 'admin', username: 'masa', displayName: 'Masa', groupIds: [] };
  const geometry = { type: 'Point', coordinates: [35, 33] };
  store.setState({
    session: { id: 's_test000001', rev: 1, settings: {} }, me, profiles: [me], groups: [], layers: [], items: [], countries: {}, palette: [],
    factions: [], relations: {}, unitTypes: [], battles: [], bulletins: [], log: [], online: [],
    lastSeen: [{ id: 'ls_aaaaaaaa01', itemId: 'i_hedef00001', for: { profiles: [], groups: [] }, at: 1, view: { geometry, icon: { key: 'zm:infantry', color: '#64748b' }, title: name, titleEn: '', status: 'active' } }],
  });
  const pane = { style: {} };
  initLastSeen({ store, ui: {}, map: { getPane: () => pane, createPane: () => pane, on() {}, getCenter: () => ({ lat: 0, lng: 0 }) } });
  const tips = bound.filter(([k]) => k === 'bindTooltip');
  assert.ok(tips.length >= 1);
  for (const [, v] of tips) {
    assert.notEqual(typeof v, 'string', 'Leaflet metni HTML sayar');
    assert.ok(v.textContent.includes(name));
  }
});

// Ilk bagimsiz degisken: parantez ve tirnak sayarak ilk virgule ya da kapanisa kadar
function firstArg(src, from) {
  let depth = 0;
  for (let i = from; i < src.length; i++) {
    const c = src[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { if (!depth) return src.slice(from, i); depth--; } else if (c === ',' && !depth) return src.slice(from, i);
  }
  return src.slice(from);
}
const NODE_ARG = /^\s*(\(\w*\)\s*=>\s*)?(el|\w*Node)\(/;
const files = (dir) => readdirSync(new URL(dir, import.meta.url), { withFileTypes: true, recursive: true })
  .filter((e) => e.isFile() && e.name.endsWith('.js')).map((e) => `${e.parentPath || e.path}/${e.name}`);
function stringContents(src) {
  const out = [];
  for (const m of src.matchAll(/\.(bindTooltip|bindPopup|setTooltipContent|setPopupContent|openTooltip|openPopup|setContent)\(/g)) {
    const arg = firstArg(src, m.index + m[0].length).trim();
    if (!arg && /^open/.test(m[1])) continue;
    if (/^open/.test(m[1]) && src.slice(m.index - 5, m.index) === 'proto') continue;
    if (!NODE_ARG.test(arg)) out.push(`${m[1]}(${arg.slice(0, 60)})`);
  }
  return out;
}

test('bekci: ipucu ve baloncuga metin degil dugum verilir (bindTooltip, bindPopup ve icerik degistirenler)', () => {
  assert.deepEqual(stringContents('a.bindTooltip(tooltipText(m), {}); b.bindPopup(`<b>${x}</b>`); c.bindPopup(() => popupNode(m)); d.bindTooltip(el("i"), {}); e.openPopup()'),
    ['bindTooltip(tooltipText(m))', 'bindPopup(`<b>${x}</b>`)']);
  const bad = files('../../public/js').flatMap((f) => stringContents(readFileSync(f, 'utf8')).map((x) => `${f}: ${x}`));
  assert.deepEqual(bad, [], 'el(...) ya da ...Node(...) verin; Leaflet duz metni HTML olarak basar');
});
