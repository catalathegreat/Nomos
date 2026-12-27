// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 O1-O4: yayin dilimleri ve hata yalitimi, kartin alan alan
// yamasi, geri al havuzu ve alan alan saklanan adim, kayit noktasi sinirinda otomatik kayit. Butun rakamlar kurgudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createFanout, mergeResults } from '../../server/fanout.js';
import { captureState, computeViewerPatches, wirePatch, buildFullState } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { cutPair, graft, completeCut } from '../../server/undo-cut.js';
import { applyOp, newSessionData, makeProfile, emptyChanged, SNAPSHOT_MAX } from '../../server/ops.js';
import { filterStateFor } from '../../shared/visibility.js';
import { relationShift, neutralCodes } from '../../shared/neutral-relations.js';
import { wholeGovs } from '../yardimcilar/gov-tel.js';
import { withServer } from '../yardimcilar/v17-kronoloji-ortak.js';
import { kosulBekle } from '../yardimcilar/bekle.js';
import { loadCountryNames } from '../../server/country-names.js';

loadCountryNames();
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const J = (x) => JSON.parse(JSON.stringify(x));
const seq = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const profile = (username, role = 'admin') => makeProfile({ username, displayName: username, role, passHash: HASH });
const CODES = ['TUR', 'SYR', 'IRQ', 'GRC', 'EGY', 'JOR'];
function scene(codes = CODES) {
  const admin = profile('masa');
  const s = newSessionData({ name: 'K', admin });
  const two = profile('masa2');
  s.profiles.push(two);
  const act = (kind, p = {}, me = admin) => applyOp(s, me, { kind, ...p }, {});
  act('session:update', { patch: { settings: { gameDate: '2026-01-01' } } });
  act('gov:setup', { list: codes.map((id, i) => ({ id, kind: ['rich', 'middle', 'fragile'][i % 3] })) });
  return { s, admin, two, act };
}

// ---------------------------------------------------------------- O3, O4: yayin

test('mergeResults: degisenler birlesir; iki islemden biri dokunduysa oge sessiz degildir', () => {
  const r = (o) => ({ broad: false, changed: { ...emptyChanged(), ...o.changed }, ...(o.quiet ? { quiet: new Set(o.quiet) } : {}), ...(o.broad ? { broad: true } : {}) });
  const m = mergeResults(r({ changed: { items: new Set(['a', 'b']), session: true }, quiet: ['a', 'b'] }), r({ changed: { items: new Set(['b', 'c']), govs: new Set(['TUR']) }, broad: true }));
  assert.deepEqual([[...m.changed.items], [...m.changed.govs], m.changed.session, m.changed.relations, m.broad, [...m.quiet]], [['a', 'b', 'c'], ['TUR'], true, false, true, ['a']]);
});

test('yayin dilimli: Kriz Masasi hemen; sirada bekleyen aradaki islemleri tek seferde, ilk halden son hale alir', () => {
  let clock = 0;
  const jobs = [];
  const got = [];
  const s = { id: 's', rev: 1 };
  const ids = ['m', 'd1', 'd2', 'd3', 'd4'];
  const live = () => new Map(ids.map((id) => [id, { id, role: id === 'm' ? 'admin' : 'delegate' }]));
  const f = createFanout({
    send: (_s, p, before, after, res) => { clock += 60; got.push(`${p.id} ${before.n}>${after.n} ${[...res.changed.items].join('')}`); },
    index: (st) => ({ n: st === s ? s.rev : st.rev }), liveProfiles: live, sessionOf: () => s, first: (p) => p.role === 'admin',
    sliceMs: 100, now: () => clock, later: (fn, ...a) => jobs.push(() => fn(...a)),
  });
  const op = (item) => { const before = { rev: s.rev }; s.rev++; f.publish(s, before, { broad: false, changed: { ...emptyChanged(), items: new Set([item]) } }); };
  op('a');
  assert.deepEqual(got, ['m 1>2 a', 'd1 1>2 a'], 'sure dolunca kalanlar siraya');
  assert.equal(f.waiting('s'), 3);
  got.length = 0;
  op('b');
  assert.deepEqual(got, ['m 2>3 b'], 'geriden gelen varken yalniz Kriz Masasi hemen');
  got.length = 0;
  f.flush('s', { id: 'd2' });
  assert.deepEqual(got, ['d2 1>3 ab'], 'bekleyen izleyici ilk halden son hale, tek seferde');
  ids.splice(ids.indexOf('d4'), 1); // baglantisi koptu
  got.length = 0;
  while (jobs.length) jobs.shift()();
  assert.deepEqual(got, ['d3 1>3 ab', 'd1 2>3 b']);
  assert.equal(f.waiting('s'), 0);
});

test('gercek sunucu: bir izleyicinin hatasi otekileri durdurmaz, masaya basari doner; hata kalkinca o izleyici tam durum alir', async () => {
  await withServer({}, async (api) => {
    const created = (await api.http('POST', '/api/sessions', { name: 'Y', adminUsername: 'masa', adminPassword: 'gizli-sifre-46' })).data;
    const A = await api.connect(created.token);
    const layerId = (await A.opOk('layer:create', { layer: { name: 'A', visibility: { mode: 'public' } } })).layer.id;
    const D = {};
    for (const u of ['bir', 'iki', 'uc']) {
      await A.opOk('profile:create', { username: u, password: 'pw-delege-46', role: 'delegate' });
      D[u] = await api.connect((await api.http('POST', '/api/login', { code: created.code, username: u, password: 'pw-delege-46' })).data.token);
    }
    const s = api.srv.db.get(created.sessionId);
    const iki = s.profiles.find((p) => p.username === 'iki');
    const add = (title) => A.opOk('item:create', { item: { type: 'marker', layerId, geometry: { type: 'Point', coordinates: [1, 1] }, title } });
    const titles = (c) => { let l = []; for (const m of c.msgs) { if (m.event === 'state') l = m.data.items.map((x) => x.title); if (m.event === 'patch' && m.data.items) l = [...l, ...m.data.items.upsert.map((x) => x.title)]; } return l; };
    const err = console.error;
    console.error = () => {};
    try {
      iki.groupIds = 5; // bilerek bozuk
      await add('X');
      await kosulBekle(() => titles(D.uc).includes('X') && titles(D.bir).includes('X'), { ne: 'oteki izleyiciler' });
      assert.ok(!titles(D.iki).includes('X'));
    } finally { console.error = err; iki.groupIds = []; }
    await add('Y');
    await kosulBekle(() => titles(D.iki).includes('Y'), { ne: 'duzelen izleyici' });
    assert.deepEqual(titles(D.iki), ['X', 'Y'], 'kacan oge de gelir');
  });
});

// ---------------------------------------------------------------- O1: kartin alan alan yamasi

test('kart yamasi yalniz degisen ust alanlari tasir; biriken kopya her adimda taze durumla ayni (masa, delegasyon, rakip)', () => {
  const { s, admin, two, act } = scene();
  const [own, rival] = [profile('tr', 'delegate'), profile('basin', 'observer')];
  s.profiles.push(own, rival);
  act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [own.id], groups: [] }, secret: ['welfare'] } });
  const full = (p) => J(filterStateFor(buildFullState(s), p));
  const who = [own, rival].map((p) => { const read = wholeGovs(); read('state', full(p)); return { p, read, govs: full(p).govs, view: { rev: 0, palette: null, layers: null, commands: null, listOrder: null } }; });
  const r = seq(7);
  let parts = 0;
  for (let n = 0; n < 60; n++) {
    const id = CODES[Math.floor(r() * CODES.length)];
    const kind = Math.floor(r() * 6);
    const before = captureState(s);
    const res = kind === 0 ? act('session:update', { patch: { settings: { gameDate: `20${26 + Math.floor(n / 12)}-${String(1 + (n % 12)).padStart(2, '0')}-15` } } })
      : kind === 1 ? act('gov:update', { id, patch: { notes: n % 4 ? `not ${n}` : null } })
      : kind === 2 ? act('gov:update', { id, patch: { secret: r() < 0.5 ? [] : ['econ', 'relations'] } })
      : kind === 3 ? act('gov:update', { id, patch: { relations: r() < 0.3 ? null : [{ name: '', code: CODES[n % 6] === id ? 'DEU' : CODES[n % 6], score: Math.floor(r() * 11) }] } }, two)
      : kind === 4 ? act('gov:update', { id, set: { 'econ.inflation': Math.floor(r() * 40) } })
      : act('gov:update', { id, patch: { parties: r() < 0.3 ? null : [{ name: 'P', support: Math.floor(r() * 100), inGov: true }] } });
    if (res.readOnly) continue;
    const out = computeViewerPatches(s, before, res, who.map((x) => [x.p, x.view]));
    who.forEach((x, i) => {
      const wire = out[i] && J(wirePatch(out[i]));
      if (wire && wire.govs) {
        for (const row of wire.govs.set || []) { parts++; assert.ok(!('real' in row.set) && !('currency' in row.set), 'degismeyen alan gitmez'); }
        const got = x.read('patch', wire).govs;
        for (const g of got.upsert) x.govs[g.id] = g;
        for (const gone of got.remove) delete x.govs[gone];
      }
      assert.deepEqual(x.govs, full(x.p).govs, `${n} ${kind} ${x.p.username}`);
    });
  }
  assert.ok(parts > 40, `${parts}`);
  assert.ok(admin);
});

test('eski komitedeki notr satirlar dosyada kalir, izleyiciye gitmez; kaydirici etkisi butun ulkelere bolunur', () => {
  const { s, act } = scene();
  const p = profile('tr', 'delegate');
  s.profiles.push(p);
  act('gov:update', { id: 'TUR', patch: { relations: [...CODES.slice(1).map((code) => ({ name: '', code, score: 5 })), { name: 'Ada', score: 5 }] } });
  assert.equal(s.govs.TUR.relations.length, 6);
  assert.deepEqual(filterStateFor(buildFullState(s), p).govs.TUR.relations, [{ name: 'Ada', score: 5 }]);
  assert.deepEqual(neutralCodes(s, 'TUR', [{ code: 'SYR', score: 7 }]), ['IRQ', 'GRC', 'EGY', 'JOR']);
  const c = (relations) => ({ id: 'TUR', relations });
  assert.equal(relationShift(c([]), c([{ code: 'SYR', score: 10 }]), s), 1, '5 ulkenin birinde +5');
  assert.equal(relationShift(c([{ code: 'SYR', score: 10 }]), c(undefined), s), -1, 'silinen satir notre doner');
  assert.equal(relationShift(c([{ name: 'Ada', score: 2 }]), c([{ name: 'Ada', score: 2 }, { name: 'Yeni', score: 9 }]), s), 0, 'serbest ad eklemek sarsinti degil');
});

// ---------------------------------------------------------------- O2: geri al

test('kesik: kart degisen alanlarla saklanir, o gunku karttan birebir tamamlanir; arada degisen kart taninir', () => {
  const { s, act } = scene();
  const before = s.govs.TUR;
  act('session:update', { patch: { settings: { gameDate: '2026-03-10' } } });
  const after = s.govs.TUR;
  const cut = J(cutPair(before, after));
  assert.ok(JSON.stringify(cut).length < JSON.stringify([before, after]).length / 2);
  assert.deepEqual(graft(J(after), cut.cuts, 'b'), J(before));
  const e = { cut: J(cut) };
  assert.equal(completeCut(e, J(after)), false);
  assert.deepEqual([e.before, e.after], [J(before), J(after)]);
  assert.equal(completeCut({ cut: J(cut) }, { ...J(after), notes: 'arada' }), true);
  assert.equal(completeCut({ cut: J(cut) }, { ...J(after), updatedAt: 1 }), false, 'damga degisiklik degildir');
});

test('yeniden acilis: dosyadan donen gecmis, bellekteki gecmisle ayni sonucu verir (iki masa, rastgele islem, geri al, yinele)', () => {
  const strip = (s) => JSON.stringify([s.govs, s.settings], (k, v) => (k === 'updatedAt' ? undefined : v));
  for (const seed of [1, 2, 3, 4, 5, 6, 15]) { // 15: kasa arada sifira indi (v49)
    const base = scene(CODES.slice(0, 4));
    const worlds = [base.s, J(base.s)].map((s) => ({ s, h: createHistory(), log: [] }));
    const r = seq(seed * 977);
    let clock = 1e6;
    let month = 1;
    const both = (kind, payload, i) => {
      clock += 5000;
      for (const w of worlds) {
        const me = w.s.profiles[i];
        const tab = `sekme_masa_${i}_00000001`;
        const hist = kind.startsWith('history:');
        const before = captureHistory(w.s, captureState(w.s));
        const op = { kind, ...J(payload) };
        let res = null;
        try { res = applyOp(w.s, me, op, hist ? { history: { run: (dir, x) => w.h.forTab(w.s, me, tab).run(dir, x, clock) } } : {}); } catch (e) { assert.ok(e.expose, e.stack); w.log.push(`hata ${e.message}`); continue; }
        if (!hist) w.h.record(w.s, { profile: me, tab, op, res, before, now: clock });
        else w.log.push(JSON.stringify([res.data.history.applied, res.data.history.skippedCount, res.data.history.empty]));
      }
      assert.deepEqual(worlds[1].log, worlds[0].log, `tohum ${seed} ${kind}`);
      assert.equal(strip(worlds[1].s), strip(worlds[0].s), `tohum ${seed} ${kind} ${JSON.stringify(payload).slice(0, 120)}`);
    };
    const restart = () => {
      const w = worlds[1];
      const d = w.h.dump(w.s);
      if (!d) return;
      assert.equal(d.left, 0);
      w.s = J(w.s);
      w.h = createHistory({ load: () => JSON.parse(d.text || 'null'), log: (m) => assert.fail(m) });
    };
    for (let n = 0; n < 60; n++) {
      const i = r() < 0.6 ? 0 : 1;
      const id = CODES[Math.floor(r() * 4)];
      const k = r();
      if (k < 0.2) both('session:update', { patch: { settings: { gameDate: `2026-${String(month = 1 + (month % 11)).padStart(2, '0')}-20` } } }, i);
      else if (k < 0.3) both('gov:update', { id, set: { 'econ.inflation': Math.floor(r() * 30) } }, i);
      else if (k < 0.4) both('gov:update', { id, patch: { relations: [{ name: '', code: CODES[(CODES.indexOf(id) + 1) % 4], score: Math.floor(r() * 11) }] } }, i);
      else if (k < 0.45) both('gov:update', { id, patch: { notes: `n${n}` } }, i);
      else if (k < 0.55) both('gov:ledger', { id, amount: Math.round(r() * 1e9), note: `k${n}` }, i);
      else if (k < 0.6) both('gov:model', { id, action: 'rebase' }, i);
      else if (k < 0.85) both('history:undo', {}, i);
      else both('history:redo', {}, i);
      if (r() < 0.35) restart();
    }
  }
});

test('havuz dolunca en cok yer tutan siranin eskisi duser: bir masanin tarih adimlari oteki masanin kucuk adimlarini silmez', () => {
  const { s, admin, two } = scene();
  const h = createHistory({ sessionBytes: 400 * 1024 });
  let now = 1e6;
  const act = (me, tab, kind, p) => { const before = captureHistory(s, captureState(s)); const op = { kind, ...p }; const res = applyOp(s, me, op, {}); return h.record(s, { profile: me, tab, op, res, before, now: (now += 5000) }); };
  const [ta, tb] = ['sekme_aaaaaaaaaaaaaaaa', 'sekme_bbbbbbbbbbbbbbbb'];
  for (let i = 0; i < 8; i++) act(two, tb, 'gov:update', { id: 'TUR', patch: { notes: `b${i}` } });
  let evicted = false;
  for (let m = 2; m < 40; m++) evicted = act(admin, ta, 'session:update', { patch: { settings: { gameDate: `20${26 + Math.floor(m / 12)}-${String(1 + (m % 12)).padStart(2, '0')}-01` } } }).evicted || evicted;
  assert.ok(evicted);
  assert.ok(h.stats(s).bytes <= 400 * 1024);
  assert.equal(h.info(s, two, tb).undo, 8);
  assert.ok(h.info(s, admin, ta).undo >= 3);
});

test('tarih adimi: ikmalsiz birliklerin yalniz degisen alanlari sayilir', () => {
  const { s, admin, act } = scene(['TUR']);
  const layerId = act('layer:create', { layer: { name: 'L' } }).data.layer.id;
  const typeId = act('unitType:create', { unitType: { name: 'P', category: 'infantry' } }).data.unitType.id;
  act('session:balance', { patch: { siegeDrain: 1 } });
  for (let i = 0; i < 40; i++) act('item:create', { item: { type: 'marker', layerId, geometry: { type: 'Point', coordinates: [i, 1] }, title: 'B', description: 'x'.repeat(3000), forces: [{ typeId, count: 10 }] } });
  s.items = s.items.map((it) => ({ ...it, cutOff: true, siege: { days: 1, through: '2026-01-01' } }));
  const h = createHistory();
  const before = captureHistory(s, captureState(s));
  const op = { kind: 'session:update', patch: { settings: { gameDate: '2026-02-01' } } };
  const res = applyOp(s, admin, op, {});
  h.record(s, { profile: admin, tab: 'sekme_aaaaaaaaaaaaaaaa', op, res, before });
  assert.equal(h.steps(s)[0].ents.filter((e) => e.coll === 'items').length, 40);
  assert.ok(h.stats(s).bytes < 60 * 1024, `${h.stats(s).bytes}`);
});

// ---------------------------------------------------------------- O4: kayit noktasi siniri

test('kayit noktasi siniri: once en eski otomatik kayit duser; otomatik yoksa elle alinanin adi yanitta', async () => {
  const { roundToDrop } = await import('../../public/js/rounds.js');
  const { act, s } = scene(['TUR']);
  act('snapshot:create', { name: 'ELLE 1' });
  act('snapshot:create', { name: 'ELLE 2' });
  for (let i = 0; i < SNAPSHOT_MAX + 5; i++) {
    const want = roundToDrop(s.snapshots);
    act('snapshot:restore', { id: s.snapshots[1].id });
    if (want) assert.ok(!s.snapshots.some((x) => x.id === want.id), 'istemcinin dedigi kayit duser');
  }
  assert.deepEqual([s.snapshots.length, s.snapshots.slice(0, 2).map((x) => x.name)], [SNAPSHOT_MAX, ['ELLE 1', 'ELLE 2']]);
  for (let i = 3; i <= SNAPSHOT_MAX; i++) act('snapshot:create', { name: `ELLE ${i}` });
  assert.equal(s.snapshots.filter((x) => x.auto).length, 0);
  // dosya kipi: baslik onceden yazilir, dusen dosya ve adi bildirilir
  const header = { id: 'n_yenikayit1', name: 'YENI', nameEn: 'NEW', createdAt: 1, by: '', itemCount: 0 };
  const r = applyOp(s, s.profiles[0], { kind: 'snapshot:create', name: 'YENI' }, { rounds: true, round: header });
  assert.deepEqual(r.data.dropped, { name: 'ELLE 1', nameEn: '' });
  assert.equal(r.removedRounds.length, 1);
  assert.equal(s.snapshots.at(-1).id, header.id, 'yeni kayit hic dusmez');
});

// ---------------------------------------------------------------- AL-10

test('bozuk dosya: yedegi olmayan komitede giris nedenini soyler; atlanan kayit masaya ve ice aktarma yanitina yazilir', async () => {
  const { createDb } = await import('../../server/db.js');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v46d1-'));
  const warn = console.warn;
  const err = console.error;
  console.warn = () => {};
  console.error = () => {};
  try {
    let db = createDb(dir, {});
    db.load();
    const s = db.add(newSessionData({ name: 'A', admin: profile('masa') }));
    const t = db.add(newSessionData({ name: 'B', admin: profile('masa') }));
    applyOp(t, t.profiles[0], { kind: 'layer:create', layer: { name: 'L' } }, {});
    t.items.push({ id: 'i_bozuk1234', type: 'marker', layerId: t.layers[0].id, geometry: { type: 'Point', coordinates: ['x'] } });
    db.save(t.id);
    await db.flush();
    const codes = [s.code, t.code];
    if (typeof db.close === 'function') await db.close();
    const file = path.join(dir, 'sessions', `${s.id}.json`);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').slice(0, 600));
    for (let i = 0; i < 2; i++) { // ikinci acilista da
      db = createDb(dir, {});
      db.load();
      assert.equal(db.isDamaged(codes[0].toLowerCase()), true);
      assert.equal(db.isDamaged(codes[1]), false);
      if (!i) assert.deepEqual([db.recovery(t.id).code, db.recovery(t.id).count], ['entriesSkipped', 1]);
    }
  } finally { console.warn = warn; console.error = err; fs.rmSync(dir, { recursive: true, force: true }); }
});
