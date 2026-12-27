// SPEC-v16 6 (kol D): publish:linked BFS'inin shared/linked.js'e tasinmasi davranisi degistirmez. Kurgusal Model BM
// kriz haritasi ve masa oyunu; zararsiz bir egitim ve oyun yazilimi. Tasimadan once ops.js'te duran kapanis burada
// referans olarak birebir durur; rastgele bag grafiklerinde iki sonuc karsilastirilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkedClosure, linkedTarget, refKey } from '../../shared/linked.js';
import { applyOp, newSessionData, makeProfile, PUBLISH_LINKED_MAX } from '../../server/ops.js';

const FAKE = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

// Tasimadan onceki ops.js kodu (degistirilmeden)
function oldTarget(s, kind, id) {
  if (kind === 'item') {
    const idx = typeof id === 'string' ? s.items.findIndex((i) => i.id === id) : -1;
    return idx < 0 ? null : { kind, id, entity: s.items[idx], idx };
  }
  const code = typeof id === 'string' ? id.trim().toUpperCase() : '';
  const ov = /^[A-Z0-9-]{2,8}$/.test(code) ? s.countries[code] : null;
  return ov ? { kind, id: code, entity: ov } : null;
}
function oldClosure(s, kind, id, max) {
  const main = oldTarget(s, kind, id);
  if (!main) return null;
  const rk = (kd, x) => `${kd}:${kd === 'country' ? String(x).trim().toUpperCase() : x}`;
  const targets = [main];
  const seen = new Set([rk(main.kind, main.id)]);
  const missing = new Set();
  const hideCodes = new Set();
  for (let i = 0; i < targets.length; i++) {
    for (const ref of Array.isArray(targets[i].entity.linked) ? targets[i].entity.linked : []) {
      if (!ref || typeof ref.id !== 'string') continue;
      const k = rk(ref.kind, ref.id);
      if (ref.kind === 'country' && ref.hide === true) hideCodes.add(k);
      if (seen.has(k) || missing.has(k)) continue;
      const tg = oldTarget(s, ref.kind, ref.id);
      if (!tg) { missing.add(k); continue; }
      seen.add(k);
      targets.push(tg);
      if (targets.length > max) return { tooMany: true };
    }
  }
  return { targets, missing, hideCodes, tooMany: false };
}

function rng(seed) {
  let x = seed >>> 0;
  const R = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; };
  R.pick = (a) => a[Math.floor(R() * a.length)];
  return R;
}

function graph(R) {
  const items = [];
  const countries = {};
  const codes = ['LB', 'SY', 'IL', 'JO', 'CY'];
  for (let i = 0; i < 12; i++) items.push({ id: `itm_${String(i).padStart(6, '0')}` });
  for (const c of codes.slice(0, 3)) countries[c] = { code: c };
  const refs = [...items.map((it) => ({ kind: 'item', id: it.id })), ...codes.map((c) => ({ kind: 'country', id: R() < 0.3 ? c.toLowerCase() : c })),
    { kind: 'item', id: 'itm_yok999999' }, { kind: 'layer', id: 'LB' }, { kind: 'country', id: 5 }, null];
  const link = (e) => {
    const n = Math.floor(R() * 4);
    e.linked = [];
    for (let k = 0; k < n; k++) {
      const ref = R.pick(refs);
      e.linked.push(ref && ref.kind === 'country' && R() < 0.3 ? { ...ref, hide: true } : ref);
    }
  };
  items.forEach(link);
  for (const c of Object.keys(countries)) link(countries[c]);
  return { items, countries };
}

const shape = (c) => (c ? { tooMany: c.tooMany, targets: c.tooMany ? null : c.targets.map((t) => `${t.kind}:${t.id}:${t.idx ?? ''}`), missing: c.tooMany ? null : [...c.missing], hide: c.tooMany ? null : [...c.hideCodes] } : null);

test('linkedClosure: rastgele bag grafiklerinde tasimadan onceki BFS ile ayni sonuc', () => {
  let compared = 0;
  for (const seed of [1, 7, 99, 2024, 31337]) {
    const R = rng(seed);
    for (let n = 0; n < 60; n++) {
      const s = graph(R);
      const max = R.pick([2, 5, 200]);
      const kind = R.pick(['item', 'country']);
      const id = kind === 'item' ? R.pick([...s.items.map((i) => i.id), 'itm_yok999999']) : R.pick(['LB', 'sy', 'JO', '!!']);
      const a = oldClosure(s, kind, id, max);
      const b = linkedClosure(s, kind, id, max);
      assert.deepEqual(shape(b), shape(a), `tohum ${seed} adim ${n}`);
      compared++;
    }
  }
  assert.equal(compared, 300);
  assert.equal(refKey('country', ' lb '), 'country:LB');
  assert.equal(linkedTarget({ items: [], countries: {} }, 'item', 'x'), null);
});

test('publish:linked: tasimadan sonra hata metinleri ve tavan ayni', () => {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE });
  const s = newSessionData({ name: 'Bag', admin });
  const run = (kind, payload) => applyOp(s, admin, { kind, ...payload });
  const layer = run('layer:create', { layer: { name: 'L', visibility: { mode: 'admin' } } }).data.layer;
  const mk = () => run('item:create', { item: { type: 'marker', layerId: layer.id, geometry: { type: 'Point', coordinates: [35, 33] } } }).data.item;
  assert.throws(() => run('publish:linked', { entityKind: 'item', id: 'itm_yok999999', visibility: { mode: 'public' } }), /Öğe bulunamadı/);
  assert.throws(() => run('publish:linked', { entityKind: 'country', id: 'LB', visibility: { mode: 'public' } }), /Ülke değişikliği bulunamadı/);
  const chain = [];
  for (let i = 0; i <= PUBLISH_LINKED_MAX; i++) chain.push(mk());
  for (let i = 0; i < chain.length - 1; i++) s.items.find((x) => x.id === chain[i].id).linked = [{ kind: 'item', id: chain[i + 1].id }];
  const rev = s.rev;
  assert.throws(() => run('publish:linked', { entityKind: 'item', id: chain[0].id, visibility: { mode: 'public' } }), /Bağlı küme çok büyük: en fazla 200/);
  assert.equal(s.rev, rev, 'hicbir sey yazilmadi');
  s.items.find((x) => x.id === chain[1].id).linked = [{ kind: 'item', id: 'itm_yok999999' }, { kind: 'item', id: 'itm_yok999999' }];
  const r = run('publish:linked', { entityKind: 'item', id: chain[0].id, visibility: { mode: 'public' } });
  assert.equal(r.data.count, 2);
  assert.equal(r.data.skipped, 1);
});
