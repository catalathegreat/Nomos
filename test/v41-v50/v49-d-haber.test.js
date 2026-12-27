// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol D, D-1: gorunurlugu, duzenleme izni ya da bagi degisen oge onu
// zaten gorene "Degisti" haberi vermez (ileti hic gitmez), yeni gorene "Yeni" diye gelir; acik ekran ile yeniden baglanan ekran ayni kalir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, PUB, ADM, copy } from '../yardimcilar/v46-toprak-ortak.js';
import { makeProfile } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';
import { computeUpdates, snapshotSeen } from '../../public/js/updates.js';

const wait = (ms = 4) => new Promise((ok) => setTimeout(ok, ms));
const only = (...p) => ({ mode: 'custom', allowedProfiles: p.map((x) => x.id), allowedGroups: [] });

function setup() {
  const c = scene({ countries: ['TUR', 'SYR'] });
  const add = (username, role = 'delegate') => { const p = makeProfile({ username, displayName: username, role, passHash: 'x' }); c.s.profiles.push(p); return p; };
  const who = { own: add('sahip'), other: add('oteki'), obs: add('basin', 'observer') };
  const type = c.act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType.id;
  const side = (name, p) => c.act('faction:create', { faction: { name, parties: { profiles: [p.id], groups: [] } } }).data.faction.id;
  const [fA, fB] = [side('A', who.own), side('B', who.other)];
  const icon = (o = {}) => c.act('item:create', { item: { type: 'marker', layerId: c.layer, title: 'Tümen', geometry: { type: 'Point', coordinates: [36, 36] }, visibility: PUB, factionId: fA, forces: [{ typeId: type, count: 500 }], ...o } }).data.item.id;
  const fresh = (p) => copy(filterStateFor(buildFullState(c.s), p));
  // Delegelerin acik ekrani: yamalar ust uste islenir; "Haritadaki yenilikler" kaydi basta tam gorulmus
  const open = () => Object.fromEntries(Object.entries(who).map(([k, p]) => { const view = fresh(p); return [k, { view, seen: snapshotSeen(view), got: 0 }]; }));
  const mapOf = (l) => new Map((l || []).map((x) => [x.id, JSON.stringify(x)]));
  const memo = Object.fromEntries(Object.entries(who).map(([k]) => [k, null]));
  const act = async (screens, kind, payload) => {
    await wait();
    const keys = Object.keys(who);
    for (const k of keys) memo[k] = memo[k] || { rev: 0, palette: mapOf(screens[k].view.palette), layers: mapOf(screens[k].view.layers), commands: mapOf(screens[k].view.commands), listOrder: new Map() };
    const before = captureState(c.s);
    const res = c.act(kind, payload);
    const patches = res.broad ? null : computeViewerPatches(c.s, before, res, keys.map((k) => [who[k], memo[k]]));
    keys.forEach((k, i) => {
      const scr = screens[k];
      const now = fresh(who[k]);
      if (res.broad) { scr.got += JSON.stringify(scr.view.items) !== JSON.stringify(now.items) ? 1 : 0; scr.view = now; return; }
      const p = copy(patches[i] || null);
      if (p) {
        scr.got++;
        for (const it of (p.items && p.items.upsert) || []) { const at = scr.view.items.findIndex((x) => x.id === it.id); if (at < 0) scr.view.items.push(it); else scr.view.items[at] = it; }
        for (const id of (p.items && p.items.remove) || []) scr.view.items = scr.view.items.filter((x) => x.id !== id);
        for (const ov of (p.countries && p.countries.upsert) || []) scr.view.countries[ov.code] = ov;
        for (const id of (p.countries && p.countries.remove) || []) delete scr.view.countries[id];
      }
      // yeniden baglanan ekran ayni ogeleri ayni damgayla gorur (sira bu sinamanin konusu degil)
      const sorted = (l) => [...l].sort((a, b) => (a.id < b.id ? -1 : 1));
      assert.deepEqual(sorted(scr.view.items), sorted(now.items), `${kind}: ${k} ogeler`);
      assert.deepEqual(scr.view.countries, now.countries, `${kind}: ${k} ulkeler`);
    });
    return res;
  };
  const news = (scr) => computeUpdates(scr.view, scr.seen).map.map((x) => `${x.key}:${x.status}`);
  return { c, who, icon, open, act, news, fA, fB, type };
}

test('gorunurlugu daralan, genisleyen ikon: goren hic ileti almaz, yeni goren "Yeni" der', async () => {
  const { who, icon, open, act, news } = setup();
  const id = icon();
  const s = open();
  await act(s, 'item:update', { id, patch: { visibility: only(who.own, who.obs) } });
  assert.deepEqual([s.own.got, news(s.own), news(s.obs)], [0, [], []]);
  assert.deepEqual(news(s.other), [`i:${id}:gone`]);
  const late = open();
  await act(late, 'item:update', { id, patch: { visibility: PUB } });
  assert.deepEqual([late.own.got, news(late.own), news(late.obs)], [0, [], []]);
  assert.deepEqual(news(late.other), [`i:${id}:new`]);
  // icerik de degistiyse haber kalir
  await act(late, 'item:update', { id, patch: { visibility: only(who.own), title: 'Yeni ad' } });
  assert.deepEqual(news(late.own), [`i:${id}:changed`]);
});

test('duzenleme izni ve bag: yalniz izni degisen giris yama alir, kimseye haber cikmaz', async () => {
  const { who, icon, open, act, news } = setup();
  const [a, b] = [icon(), icon()];
  const s = open();
  await act(s, 'item:update', { id: a, patch: { editors: [who.other.id] } });
  assert.deepEqual([s.own.got, s.other.got, s.obs.got], [0, 1, 0]);
  assert.equal(s.other.view.items.find((x) => x.id === a).canEdit, true);
  await act(s, 'item:update', { id: a, patch: { linked: [{ kind: 'item', id: b }] } });
  assert.deepEqual([news(s.own), news(s.other), news(s.obs)], [[], [], []]);
  assert.deepEqual([s.own.got, s.other.got], [0, 1]);
});

test('toplu gorunurluk, katmana uygula, birlikte yayin ve ulke kaydi ayni kurali izler', async () => {
  const { c, who, icon, open, act, news } = setup();
  const [a, b] = [icon(), icon()];
  c.act('country:update', { code: 'SYR', patch: { name: 'Suriye Cumhuriyeti', visibility: PUB, layerId: c.layer } });
  const all = only(who.own, who.other, who.obs);
  const s = open();
  await act(s, 'items:bulkUpdate', { ids: [a, b], patch: { visibility: all } });
  await act(s, 'country:update', { code: 'SYR', patch: { visibility: all } });
  await act(s, 'publish:linked', { entityKind: 'item', id: a, visibility: PUB });
  await act(s, 'publish:linked', { entityKind: 'country', id: 'SYR', visibility: PUB });
  await act(s, 'layer:applyVisibility', { id: c.layer, visibility: all, resetItems: true });
  assert.deepEqual([s.own.got, s.other.got, s.obs.got], [0, 0, 0]);
  assert.deepEqual([news(s.own), news(s.other), news(s.obs)], [[], [], []]);
});

test('hicbir delege gormuyorken acilan oge: "Yeni", damgasi acilis ani (hazirlik zamani gitmez)', async () => {
  const { c, icon, open, act, news } = setup();
  const id = icon({ visibility: ADM });
  const made = c.s.items.find((x) => x.id === id).updatedAt;
  const s = open();
  await act(s, 'item:update', { id, patch: { visibility: PUB } });
  assert.deepEqual(news(s.own), [`i:${id}:new`]);
  assert.ok(s.own.view.items.find((x) => x.id === id).updatedAt > made);
});

test('istihbarat acilisi ve geri alinmasi: ikonu zaten goren taraf bunu ogrenmez; sayisi kesinlesen taraf haber alir', async () => {
  const { who, icon, open, act, news, fB } = setup();
  const id = icon({ visibility: only(who.own) });
  const s = open();
  await act(s, 'intel:reveal', { itemId: id, factionId: fB });
  assert.deepEqual([s.own.got, news(s.own), news(s.other)], [0, [], [`i:${id}:new`]]);
  s.other.seen = snapshotSeen(s.other.view);
  await act(s, 'item:update', { id, patch: { visibility: PUB } });
  assert.deepEqual(news(s.other), [`i:${id}:changed`], 'tahmini sayi kesinlesti');
  const two = icon({ visibility: only(who.own) });
  const y = open();
  await act(y, 'intel:reveal', { itemId: two, factionId: fB });
  await act(y, 'intel:conceal', { itemId: two });
  assert.deepEqual([y.own.got, news(y.own)], [0, []]);
});
