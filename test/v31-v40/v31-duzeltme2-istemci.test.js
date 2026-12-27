// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v31 duzeltme 2 (istemci): bagimsiz arayuz
// dogrulamasinin bulgulari. R1: katman basligina ya da blogun bos yerine birakilan oge katmanin SONUNA gider (siralanmamis
// katmanda da); oge zaten sona dusuyorsa istek govdesi v30 ile ayni (items:bulkUpdate), dusmuyorsa tek item:reorder
// (moveIds). K1: yanit beklenirken basilan Alt+ok yutulmaz (her tus bir adim), art arda adimlarda tek bildirim.
// Gercek store.js ve panels/layers.js, sahte DOM, sahte soket (sunucu gibi once yamayi uygular, sonra yanitlar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { installFakeDom, fire, dataTransfer } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const dom = installFakeDom();
const i18n = await import('../../shared/i18n.js');
const api = await import('../../public/js/api.js');
const { store } = await import('../../public/js/store.js');
const LP = await import('../../public/js/panels/layers.js');
const { sortByListOrder } = await import('../../shared/list-order.js');

const tick = () => new Promise((r) => { setTimeout(r, 0); });
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

// Sahte socket.io: op'lari kaydeder. serve = true iken item:reorder sunucu gibi uygulanir (yama once, yanit sonra; gercek
// sunucuda broadcast yanittan once gider). Yanit gecikmesi ackMs.
const sent = [];
let serve = false;
let ackMs = 0;
function serveReorder(payload) {
  const order = payload.ids;
  const upsert = [];
  for (const it of store.raw.items) {
    const moving = (payload.moveIds || []).includes(it.id);
    if (it.layerId !== payload.layerId && !moving) continue;
    const n = order.indexOf(it.id);
    upsert.push({ ...it, layerId: payload.layerId, listOrder: n });
  }
  store.applyPatch({ items: { upsert } });
}
const sock = {
  connected: true, io: { opts: {} },
  on() {}, removeAllListeners() {}, disconnect() { this.connected = false; },
  emit(ev, payload, ack) {
    if (ev !== 'op') return;
    sent.push(payload);
    if (typeof ack !== 'function') return;
    setTimeout(() => {
      if (serve && payload.kind === 'item:reorder') serveReorder(payload);
      const data = payload.kind === 'items:bulkUpdate' ? { count: payload.ids.length }
        : payload.kind === 'item:reorder' ? { count: payload.ids.length, moved: (payload.moveIds || []).length } : {};
      ack({ ok: true, data });
    }, ackMs);
  },
};
globalThis.io = () => sock;
api.connectSocket('jeton-v31-duzeltme2-012345');

const PROFILES = [{ id: 'adm', role: 'admin', username: 'masa', displayName: 'Kriz Masası' }];
const mk = (id, layerId, extra = {}) => ({ id, layerId, type: 'marker', title: id.toUpperCase(), status: 'active', geometry: { type: 'Point', coordinates: [30, 30] }, ...extra });
function world(items) {
  return {
    session: { id: 'S-v31-d2', code: 'DDDDDD' }, me: PROFILES[0], profiles: PROFILES.map((p) => ({ ...p })), groups: [],
    layers: [{ id: 'LA', name: 'A katmanı', order: 0, visibility: { mode: 'public' } }, { id: 'LB', name: 'B katmanı', order: 1, visibility: { mode: 'public' } }],
    items: items || [
      ...['a0', 'a1', 'a2', 'a3'].map((id) => mk(id, 'LA')),
      ...['b0', 'b1', 'b2', 'b3'].map((id) => mk(id, 'LB')),
    ],
    countries: {}, palette: [],
  };
}

let booted = false;
async function boot(state = world()) {
  store.setViewAs(null);
  i18n.setLang('tr', { reload: false });
  store.setState(state);
  store.connected = true;
  if (!booted) {
    LP.init({});
    booted = true;
    for (let i = 0; i < 20; i++) await tick();
    await wait(30);
  }
  LP.renderLayersNow();
  sent.length = 0;
  serve = false;
  ackMs = 0;
  store.emit('multiSelection', []);
  for (const t of dom.toasts.querySelectorAll('.toast')) t.remove();
}
const listBox = () => dom.host.querySelector('.layer-list');
const rowOf = (key) => listBox().querySelector(`.item-row[data-key="${key}"]`);
const blockOf = (id) => listBox().querySelector(`[data-layer="${id}"]`);
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
const panel = (layerId) => sortByListOrder(store.raw.items.filter((it) => it.layerId === layerId)).map((it) => it.id);

async function dropOn(fromKey, layerId, target) {
  const dt = dataTransfer();
  fire(rowOf(fromKey), 'dragstart', { dataTransfer: dt });
  const t = target || blockOf(layerId).firstChild;
  const r = fire(blockOf(layerId), 'dragover', { dataTransfer: dt, target: t });
  fire(blockOf(layerId), 'drop', { dataTransfer: dt, target: t });
  await settle();
  fire(rowOf(fromKey), 'dragend', { dataTransfer: dt });
  return r;
}

// ---------------------------------------------------------------- R1

test('R1: siralanmamis katmanin basligina birakilan oge (dizide hedefin ogelerinden once) katmanin sonuna gider: tek item:reorder', async () => {
  await boot();
  const r = await dropOn('i:a0', 'LB');
  assert.equal(r.prevented, true);
  assert.deepEqual(sent, [{ kind: 'item:reorder', layerId: 'LB', ids: ['b0', 'b1', 'b2', 'b3', 'a0'], moveIds: ['a0'] }]);
  const toast = dom.toasts.querySelector('.toast');
  assert.ok(toast && /katmanına taşındı/.test(toast.textContent), 'bugunku tasima bildirimi');
});

test('R1: blogun bos yerine (satir disi) birakmak da sona tasir', async () => {
  await boot();
  await dropOn('i:a1', 'LB', blockOf('LB'));
  assert.deepEqual(sent, [{ kind: 'item:reorder', layerId: 'LB', ids: ['b0', 'b1', 'b2', 'b3', 'a1'], moveIds: ['a1'] }]);
});

test('R1: oge zaten sona dusuyorsa (dizide hedefin ogelerinden sonra) istek govdesi v30 ile ayni (items:bulkUpdate)', async () => {
  await boot();
  await dropOn('i:b3', 'LA');
  assert.deepEqual(sent, [{ kind: 'items:bulkUpdate', ids: ['b3'], patch: { layerId: 'LA' } }]);
});

test('R1: siralanmis hedef katmanda govde v30 ile ayni (sunucu max+1 verir, sona gelir)', async () => {
  const items = [...['a0', 'a1', 'a2'].map((id, i) => mk(id, 'LA')), ...['b0', 'b1'].map((id, i) => mk(id, 'LB', { listOrder: 1 - i }))];
  await boot(world(items));
  await dropOn('i:a0', 'LB');
  assert.deepEqual(sent, [{ kind: 'items:bulkUpdate', ids: ['a0'], patch: { layerId: 'LB' } }]);
});

test('R1: coklu secim basliga: hepsi sonda, panel sirasiyla; tek istek', async () => {
  await boot();
  fire(rowOf('i:a3'), 'click', { ctrlKey: true });
  fire(rowOf('i:a1'), 'click', { ctrlKey: true });
  await dropOn('i:a1', 'LB');
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { kind: 'item:reorder', layerId: 'LB', ids: ['b0', 'b1', 'b2', 'b3', 'a1', 'a3'], moveIds: ['a1', 'a3'] });
});

test('R1: sunucu gibi uygulaninca panel sirasi hedef katmanin sonunda', async () => {
  await boot();
  serve = true;
  await dropOn('i:a0', 'LB');
  assert.deepEqual(panel('LB'), ['b0', 'b1', 'b2', 'b3', 'a0']);
});

// ---------------------------------------------------------------- K1

test('K1: yanit beklenirken basilan Alt+Asagi yutulmaz: uc tus uc adim, sirayla; tek bildirim; odak satirda', async () => {
  const items = ['a0', 'a1', 'a2', 'a3', 'a4'].map((id, i) => mk(id, 'LA', { listOrder: i }));
  await boot(world(items));
  serve = true;
  ackMs = 25;
  const row = rowOf('i:a0');
  row.focus();
  for (let k = 0; k < 3; k++) fire(rowOf('i:a0'), 'keydown', { key: 'ArrowDown', altKey: true, target: rowOf('i:a0') });
  await wait(200);
  await settle();
  const reorders = sent.filter((x) => x.kind === 'item:reorder');
  assert.equal(reorders.length, 3, `uc istek: ${JSON.stringify(reorders.map((x) => x.ids))}`);
  assert.deepEqual(reorders.map((x) => x.ids.indexOf('a0')), [1, 2, 3], 'her istek bir onceki yanittan sonraki siradan bir adim');
  assert.deepEqual(panel('LA'), ['a1', 'a2', 'a3', 'a0', 'a4']);
  LP.renderLayersNow();
  const live = dom.toasts.querySelectorAll('.toast').filter((t) => !t.classList.contains('leaving'));
  assert.equal(live.length, 1, `tek bildirim (${live.length})`);
  assert.equal(document.activeElement, rowOf('i:a0'), 'odak satirda');
});

test('K1: Alt+Yukari iki kez hizli: iki adim; uca gelince fazlasi sessizce durur', async () => {
  const items = ['a0', 'a1', 'a2'].map((id, i) => mk(id, 'LA', { listOrder: i }));
  await boot(world(items));
  serve = true;
  ackMs = 20;
  for (let k = 0; k < 4; k++) fire(rowOf('i:a2'), 'keydown', { key: 'ArrowUp', altKey: true, target: rowOf('i:a2') });
  await wait(200);
  await settle();
  assert.equal(sent.filter((x) => x.kind === 'item:reorder').length, 2, 'ucta duran adimlar istek gondermez');
  assert.deepEqual(panel('LA'), ['a2', 'a0', 'a1']);
});
