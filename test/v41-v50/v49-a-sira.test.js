// v49 kol A, D-2: gizlenip acilan ya da silinip geri gelen oge acik ekranlarda da eski yerine girer (cizim ve liste sirasi). Yamadaki
// komsu kimligi yalniz izleyicinin gordugu ogelerdendir; gorunmeyen oge ele verilmez. Kurgusal kriz haritasi, zararsiz yazilim.
import '../yardimcilar/taraf-dom.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { captureState, buildFullState, computeViewerPatches, computeAdminPatch } = await import('../../server/realtime.js');
const { createHistory, captureHistory } = await import('../../server/undo.js');
const { filterStateFor } = await import('../../shared/visibility.js');
const { store } = await import('../../public/js/store.js');

const admin = makeProfile({ username: 'masa', displayName: 'Masa', role: 'admin', passHash: 'x' });
const dele = makeProfile({ username: 'dele', displayName: 'Delege', role: 'delegate', passHash: 'x' });
function world() {
  const s = newSessionData({ name: 'K', admin });
  s.profiles.push(dele);
  const history = createHistory();
  let clock = 1e6;
  const tab = 'sekmeAnahtari_0000171';
  const seen = { rev: 0, palette: null, layers: null, commands: null, listOrder: null };
  // islem -> { admin yamasi, delege yamasi }
  const act = (kind, p = {}) => {
    const before = captureState(s);
    const hb = captureHistory(s, before);
    const op = { kind, ...p };
    const res = applyOp(s, admin, op, { history: history.forTab(s, admin, tab) });
    history.record(s, { profile: admin, tab, op, res, before: hb, now: clock += 5000 });
    const v = computeViewerPatches(s, before, res, [[dele, seen]])[0];
    return { res, patches: new Map([[admin.id, computeAdminPatch(s, before, res)], ...(v ? [[dele.id, v]] : [])]) };
  };
  return { s, act };
}
const view = (s, p) => structuredClone(filterStateFor(buildFullState(s), p));
const titles = () => store.raw.items.map((i) => i.title).join('');
const fresh = (s, p) => view(s, p).items.map((i) => i.title).join('');

for (const who of [dele, admin]) {
  test(`${who.role}: gizle ve ac, sil ve geri al, toplu ac: acik ekranin sirasi yeni acilan sayfaninkiyle ayni`, () => {
    const { s, act } = world();
    const layerId = act('layer:create', { layer: { name: 'A', visibility: { mode: 'public' } } }).res.data.layer.id;
    const ids = {};
    for (const x of 'abcdef') ids[x] = act('item:create', { item: { layerId, type: 'marker', title: x, geometry: { type: 'Point', coordinates: [1, 1] }, visibility: { mode: x === 'c' ? 'admin' : 'public' } } }).res.data.item.id;
    store.setState(view(s, who));
    const step = (kind, p) => {
      const r = act(kind, p);
      const patch = r.patches.get(who.id);
      if (patch) store.applyPatch(JSON.parse(JSON.stringify(patch)));
      assert.equal(titles(), fresh(s, who), `${kind} ${JSON.stringify(p || {}).slice(0, 60)}`);
      return patch;
    };
    const vis = (x, mode) => step('item:update', { id: ids[x], patch: { visibility: { mode } } });
    vis('a', 'admin'); vis('a', 'public');
    vis('b', 'admin'); vis('d', 'admin');
    const back = vis('d', 'public');
    if (who === dele) {
      assert.deepEqual(back.items.after, { [ids.d]: ids.a }, 'komsu: gorulen a; gizli b ve c anilmaz');
      assert.ok(!JSON.stringify(back).includes(ids.c) && !JSON.stringify(back).includes(ids.b));
    }
    step('item:delete', { id: ids.e }); step('history:undo');
    step('items:delete', { ids: [ids.a, ids.d, ids.f] }); step('history:undo');
    step('items:bulkUpdate', { ids: Object.values(ids), patch: { visibility: { mode: 'admin' } } });
    step('items:bulkUpdate', { ids: Object.values(ids).reverse(), patch: { visibility: { mode: 'public' } } });
  });
}

test('gizlilik: sona giren oge ipucu tasimaz; ardinda yalniz gizli oge varsa da', () => {
  const { s, act } = world();
  const layerId = act('layer:create', { layer: { name: 'A', visibility: { mode: 'public' } } }).res.data.layer.id;
  const mk = (title, mode) => act('item:create', { item: { layerId, type: 'marker', title, geometry: { type: 'Point', coordinates: [1, 1] }, visibility: { mode } } });
  const b = mk('b', 'admin').res.data.item.id;
  mk('gizli', 'admin');
  assert.equal(mk('z', 'admin').patches.get(dele.id), undefined);
  const p = act('item:update', { id: b, patch: { visibility: { mode: 'public' } } }).patches.get(dele.id);
  assert.equal('after' in p.items, false);
  assert.equal('after' in mk('y', 'public').patches.get(dele.id).items, false, 'siradan ekleme eskisi gibi');
});
