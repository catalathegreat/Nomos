// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v47 A2: isgal baslayinca ve bitince tek bildirim: il, ulke, tutan.
// Delege tutanin adini yalniz gordugu ikonun renk etiketinden bilir. Gercek sunucu kurali ve gercek istemci modulleri, sahte DOM.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { ctx, setWorld, store, map, ui, dom, wait } from '../yardimcilar/v25-komutanlik-ortak.js';
import { scene, PUB, ADM } from '../yardimcilar/v46-toprak-ortak.js';
import { buildFullState } from '../../server/realtime.js';
import { heldList } from '../../server/land-occupied.js';
import { filterStateFor } from '../../shared/visibility.js';
import { makeProfile } from '../../server/ops.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const [HATAY, ANTEP] = ['TUR-2289', 'TUR-3016'];
const AT = { [HATAY]: [36.17, 36.2], [ANTEP]: [37.38, 37.06] };
let NOTE;
let LAND;
let HELD;
before(async () => {
  globalThis.turf = createRequire(import.meta.url)('@turf/turf');
  const core = await import('../../public/js/countries-core.js');
  try { core.initCountries({ ...ctx(), ui, map }); } catch { /* L.canvas sahnede yok */ }
  NOTE = await import('../../public/js/eco-notify.js');
  LAND = await import('../../public/js/land-news.js');
  HELD = await import('../../public/js/held-watch.js');
});

function war() {
  const c = scene({ countries: ['TUR', 'SYR', 'GRC'], fill: true });
  const type = c.act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType.id;
  const party = (name, country) => { const f = c.act('faction:create', { faction: { name } }).data.faction; c.act('faction:update', { id: f.id, patch: { country } }); return c.s.factions.find((x) => x.id === f.id); };
  const [T, S] = [party('Kuzey', 'TUR'), party('Gizli örgüt', 'SYR')];
  c.act('faction:relations', { set: [{ a: T.id, b: S.id, relation: 'hostile' }] });
  c.act('party:legend', { factionId: S.id, on: true });
  const tag = c.s.factions.find((x) => x.id === S.id).tagId;
  const { color } = c.s.palette.find((x) => x.id === tag);
  const tur = makeProfile({ username: 'turkiye', displayName: 'Türkiye', role: 'delegate', passHash: HASH });
  const grc = makeProfile({ username: 'yunan', displayName: 'Yunanistan', role: 'delegate', passHash: HASH });
  c.s.profiles.push(tur, grc);
  c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [tur.id] } } });
  c.act('gov:update', { id: 'GRC', patch: { delegation: { profiles: [grc.id] } } });
  const unit = (at, o = {}) => c.act('item:create', { item: { type: 'marker', layerId: c.layer, title: 'Birlik', geometry: { type: 'Point', coordinates: AT[at] }, factionId: S.id, forces: [{ typeId: type, count: 9000 }], visibility: PUB, ...o } }).data.item.id;
  const see = (p) => filterStateFor(buildFullState(c.s), p);
  return { ...c, T, S, tag, color, tur, grc, unit, see };
}

test('delege: tutanın adı yalnız gördüğü ikonun etiketinden; etiketsiz birlikte ad yok; öteki ülkeye hiçbir şey gitmez', () => {
  const c = war();
  const was = [c.see(c.tur), c.see(c.grc)].map((s) => NOTE.landSnapshot(s));
  const other = JSON.stringify(c.see(c.grc).govs);
  const ids = [c.unit(HATAY, { icon: { color: c.color } }), c.unit(ANTEP, { icon: { color: c.color } })];
  const name = c.s.palette.find((x) => x.id === c.tag).name;
  const mine = c.see(c.tur);
  const d = NOTE.landDiff(was[0], NOTE.landSnapshot(mine));
  assert.deepEqual(d.lost.sort(), [[HATAY, 'TUR', name], [ANTEP, 'TUR', name]]);
  assert.equal(LAND.landLines(d).length, 1, 'aynı işlemdeki iller tek cümle');
  assert.match(LAND.landLines(d)[0].text, new RegExp(`işgal altında, tutan ${name}: `));
  assert.equal(NOTE.landDiff(was[1], NOTE.landSnapshot(c.see(c.grc))), null);
  assert.equal(JSON.stringify(c.see(c.grc).govs), other);
  assert.ok(!JSON.stringify(mine.govs).includes(c.S.id), 'taraf kimliği gitmez');
  // bitince: il, ülke, tutan
  c.act('items:delete', { ids });
  const end = NOTE.landDiff(NOTE.landSnapshot(mine), NOTE.landSnapshot(c.see(c.tur)));
  assert.deepEqual(end.freed.sort(), [[HATAY, 'TUR', name], [ANTEP, 'TUR', name]]);
  assert.match(LAND.landLines(end)[0].text, new RegExp(`: ${name} işgali bitti$`));
  // tutanin kendi delegesi: biten isgalde kendi adini okur
  const mineS = NOTE.landSnapshot({ govs: { SYR: { held: { lost: [], held: [HATAY], gain: 0 } } } });
  assert.match(LAND.landLines(NOTE.landDiff(mineS, NOTE.landSnapshot({ govs: {} })))[0].text, /^\S+ \(\S+\): (Suriye|Syria|SYR) işgali bitti$/);
  // etiketi olmayan ikon: delege yalnız işgali okur
  c.unit(HATAY, { icon: { color: '#123456' } });
  const bare = NOTE.landDiff(was[0], NOTE.landSnapshot(c.see(c.tur)));
  assert.deepEqual(bare.lost, [[HATAY, 'TUR']]);
  const text = LAND.landLines(bare)[0].text;
  assert.ok(!text.includes('tutan') && !text.includes(name));
  // görmediği birlik: işgal de yok
  const h = war();
  const before = NOTE.landSnapshot(h.see(h.tur));
  h.unit(HATAY, { visibility: ADM, icon: { color: h.color } });
  assert.equal(NOTE.landDiff(before, NOTE.landSnapshot(h.see(h.tur))), null);
  assert.equal(heldList(h.s)[0].tag, undefined);
});

test('masa: başlayan, delegasyonun görmediği ve biten işgal tek bildirimle; il, ülke, tutan', async () => {
  const card = (id) => ({ id, currency: 'TRY', econ: { gdp: 1200 }, baseIncome: 1e9, model: { v: 1, on: true, price: 1, anc: { up: 1, army: 0, gdp: 1200 } } });
  const row = (code, o = {}) => ({ code, owner: 'TUR', holder: 'SYR', party: 'f_guney', units: [], share: 0.02, lost: true, gain: ['SYR'], ...o });
  setWorld({ items: [] });
  const put = async (rows) => {
    store.raw.govs = { TUR: card('TUR'), SYR: card('SYR') };
    store.raw.factions = [{ id: 'f_guney', name: 'Güney Milisi' }];
    store.raw.relations = { 'f_guney|f_kuzey': 'hostile' };
    globalThis.fetch = async (url) => {
      const file = /admin1\/[A-Z]{3}\.json/.exec(String(url)); // il adlari gercek dosyadan
      const body = file ? fs.readFileSync(new URL(`../public/data/${file[0]}`, import.meta.url), 'utf8') : JSON.stringify({ held: rows });
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => JSON.parse(body), text: async () => body };
    };
    dom.toasts.replaceChildren();
    await HELD.flushHeld();
    await wait(60);
    return dom.toasts.querySelectorAll('.toast-text').map((n) => n.textContent);
  };
  assert.deepEqual(await put([]), []);
  const on = await put([row(HATAY), row(ANTEP)]);
  assert.equal(on.length, 1);
  assert.match(on[0], /Hatay, Gaziantep işgal altında, tutan \S+: \S+ buradan vergi alamıyor/);
  const hid = await put([row(HATAY), row(ANTEP), row('TUR-3018', { holder: '', lost: false, gain: [] })]);
  assert.match(hid[0], /^Adana işgal altında, tutan Güney Milisi: \S+ delegasyonu birliği görmediği için kayıp işlenmiyor$/);
  store.raw.countries = { ...store.raw.countries, [HATAY]: { owner: 'TUR' }, [ANTEP]: { owner: 'IRQ' } }; // kaydi sahibinin kendisi; digeri el degistirdi
  const given = await put([row('TUR-3018', { holder: '', lost: false, gain: [] })]);
  assert.match(given[0], /^Hatay \(\S+\): \S+ işgali bitti$/, 'el değiştiren ilde ayrıca yazmaz');
  store.raw.countries = {};
  await put([row(HATAY), row(ANTEP), row('TUR-3018', { holder: '', lost: false, gain: [] })]);
  const off = await put([]);
  assert.equal(off.length, 1);
  assert.match(off[0], /Hatay, Gaziantep \(\S+\): \S+ işgali bitti/);
  assert.match(off[0], /Adana \(\S+\): Güney Milisi işgali bitti/);
});
