// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 bolum 4'un bagimsiz sinamasinda bulunanlar ve rastgele
// sahne (docs/denetim/v41-2026-12-16/kol-t-sinama.md). Butun ulke rakamlari, kurlar ve tutarlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { filterStateFor } from '../../shared/visibility.js';
import { econView } from '../../shared/econ-link.js';
import { hasSizes } from '../../shared/gov-share.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const PUB = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const ADM = { mode: 'admin', allowedProfiles: [], allowedGroups: [] };
const clone = (x) => JSON.parse(JSON.stringify(x));
const sq = (x, y, d = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
const pt = (x, y) => ({ type: 'Point', coordinates: [x, y] });
const RATES = { SYP: 100, LBP: 1500, TRY: 40 };
const CUR = { SYR: 'SYP', LBN: 'LBP', TUR: 'TRY' };

// Iki masa (ayri sekme), Suriye ve Lubnan girisleri, rakip ve gozlemci; her islemde izleyicilerin yamasi taze durumla karsilastirilir
function scene() {
  const make = (username, role) => makeProfile({ username, displayName: username, role, passHash: HASH });
  const desk = make('masa', 'admin');
  const desk2 = make('masa2', 'admin');
  const s = newSessionData({ name: 'Sınama', admin: desk });
  const who = [make('suriye', 'delegate'), make('lubnan', 'delegate'), make('rakip', 'delegate'), make('gozlemci', 'observer')];
  s.profiles.push(desk2, ...who);
  const history = createHistory();
  let clock = 1_000_000;
  const tab = (p) => (p === desk ? 'sekmeAnahtari_sinama1' : 'sekmeAnahtari_sinama2');
  const full = (p) => filterStateFor(buildFullState(s), p);
  const views = new Map(who.map((p) => [p.id, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]));
  const held = new Map(who.map((p) => [p.id, full(p)]));
  const keyed = (x) => Object.fromEntries((Array.isArray(x) ? x : Object.values(x || {})).map((y) => [y.id || y.code, y]));
  const act = (kind, payload = {}, by = desk) => {
    const st = captureState(s);
    const before = captureHistory(s, st);
    const res = applyOp(s, by, { kind, ...payload }, kind.startsWith('history:') ? { history: history.forTab(s, by, tab(by)) } : {});
    history.record(s, { profile: by, tab: tab(by), op: { kind, ...payload }, res, before, now: (clock += 5000) });
    const out = res.broad ? [] : computeViewerPatches(s, st, res, who.map((p) => [p, views.get(p.id)]));
    who.forEach((p, i) => {
      const want = full(p);
      const patch = out[i];
      if (res.broad) { held.set(p.id, want); return; }
      const h = held.get(p.id);
      const next = { ...h };
      for (const c of ['items', 'govs', 'countries']) {
        const m = keyed(h[c]);
        for (const x of (patch && patch[c] && patch[c].upsert) || []) m[x.id || x.code] = x;
        for (const id of (patch && patch[c] && patch[c].remove) || []) delete m[id];
        assert.deepEqual(m, keyed(want[c]), `${p.username} ${kind}: ${c}`);
        next[c] = m;
      }
      held.set(p.id, next);
      const sees = JSON.stringify(want) + JSON.stringify(patch || {});
      assert.doesNotMatch(sees, /govShare|govInto|Hayalet|GizliAd/, `${p.username} ${kind}`);
    });
    return res;
  };
  act('session:update', { patch: { settings: { gameDate: '2026-01-01' } } });
  const layer = act('layer:create', { layer: { name: 'Harita', visibility: { mode: 'public' } } }).data.layer.id;
  const gov = (id, n, o = {}) => act('gov:update', { id, patch: { currency: CUR[id], econ: { population: n, gdp: n * 5000 * RATES[CUR[id]], budget: n * 300 * RATES[CUR[id]], debt: n * 900 * RATES[CUR[id]], laborForce: Math.round(n * 0.4) },
    welfare: { stability: 'moderate', portAccess: 'moderate' }, baseIncome: n * 60 * RATES[CUR[id]], baseExpense: n * 55 * RATES[CUR[id]], ...o } });
  gov('SYR', 20e6, { delegation: { profiles: [who[0].id] } });
  gov('LBN', 5e6, { delegation: { profiles: [who[1].id] } });
  gov('TUR', 80e6);
  act('fx:update', { rates: RATES });
  return { s, act, desk, desk2, who, layer, full, pop: (id) => s.govs[id].econ.population };
}
const content = (s) => {
  const y = clone({ govs: s.govs, items: [...s.items].sort((a, b) => (a.id < b.id ? -1 : 1)), countries: s.countries, settings: s.settings });
  for (const x of [...y.items, ...Object.values(y.govs), ...Object.values(y.countries)]) { delete x.updatedAt; delete x.listOrder; }
  return y;
};
const draft = (code, pending) => ({ kind: 'country:update', code, patch: { pending, visibility: PUB, draftOnly: true } });
const refuses = (c, by) => {
  const was = content(c.s);
  const h = c.act('history:undo', {}, by).data.history;
  assert.equal(h.dropped, true);
  assert.ok(h.skippedCount > 0, 'engelleyen yazilir');
  assert.deepEqual(content(c.s), was);
};

test('iki masa: biri devrettikten sonra oteki kartlardan birinin paylasilan sayisina dokunursa geri alma butunuyle durur; nufus ve para iki kez sayilmaz', () => {
  const money = { set: { 'econ.budget': 12345 } };
  // v49: oteki masanin yazdigi alan devredilen sayilardan degilse devir geri doner, yazdigi yerinde kalir
  const g = scene();
  g.act('gov:share', { from: 'SYR', into: 'LBN', share: 0.1 });
  g.act('gov:update', { id: 'LBN', patch: { notes: 'not' } }, g.desk2);
  assert.equal(g.act('history:undo').data.history.skippedCount, 0);
  assert.deepEqual([g.pop('LBN'), g.pop('SYR') + g.pop('LBN'), g.s.govs.LBN.notes], [5e6, 25e6, 'not']);
  const c = scene();
  c.act('gov:share', { from: 'SYR', into: 'LBN', share: 0.1 });
  c.act('gov:update', { id: 'LBN', ...money }, c.desk2);
  refuses(c);
  assert.equal(c.pop('SYR') + c.pop('LBN'), 25e6);
  // yayinla islenen devir: taslak geri gelip kart gelmeseydi yeniden yayin payi bir daha verirdi
  const d = scene();
  d.act('country:batch', { steps: [draft('SYR', { geometry: sq(36, 34, 3), govShare: [{ n: 1, from: 'SYR', into: 'LBN', share: 0.1 }] })] });
  d.act('publish:linked', { entityKind: 'country', id: 'SYR', visibility: PUB });
  d.act('gov:update', { id: 'LBN', ...money }, d.desk2);
  refuses(d);
  assert.equal(d.s.countries.SYR.pending, undefined);
  // durum paylasmayan yayinda eski kural: degisen kayit atlanir, kalani doner
  const e = scene();
  e.act('country:batch', { steps: [draft('SYR', { name: 'Suriye Devleti' })] }); // SPEC-v46 2: sinir degisseydi pay da islenirdi
  e.act('publish:linked', { entityKind: 'country', id: 'SYR', visibility: PUB });
  e.act('gov:update', { id: 'SYR', patch: { notes: 'not' } }, e.desk2);
  assert.equal(e.act('history:undo').data.history.dropped, false);
  // birlesme
  const f = scene();
  f.act('gov:join', { from: 'LBN', into: 'SYR' });
  f.act('gov:update', { id: 'SYR', ...money }, f.desk2);
  refuses(f);
});

test('gizlilik: ulkenin yalniz masada duran yeni adi oteki ulkenin defterine yazilmaz, bilinen adi yazilir; yayinlanan ad yazilir', () => {
  for (const kind of ['gov:share', 'gov:join']) {
    const c = scene();
    c.act('country:update', { code: 'LBN', patch: { name: 'GizliAd Cumhuriyeti', visibility: ADM } });
    c.act(kind, { from: 'LBN', into: 'SYR', share: 0.2 });
    assert.match(c.s.govs.SYR.ledger.at(-1).note, /: Lübnan$/);
    const d = scene();
    d.act('country:update', { code: 'LBN', patch: { name: 'Yeni Lübnan', visibility: PUB } });
    d.act(kind, { from: 'LBN', into: 'SYR', share: 0.2 });
    assert.match(d.s.govs.SYR.ledger.at(-1).note, /: Yeni Lübnan$/);
  }
});

test('elle "abluka altinda" sayilan liman devredilince yeni sahipte ablukasiz baslar (isgaldeki kural)', () => {
  const c = scene();
  const port = c.act('item:create', { item: { type: 'marker', layerId: c.layer, title: 'Liman', geometry: pt(36, 35), economy: { kind: 'port', owner: 'SYR', income: 1e9, state: 'blockaded' } } }).data.item;
  assert.equal(port.economy.state, 'blockaded');
  c.act('gov:share', { from: 'SYR', into: 'LBN', share: 0.05, items: [port.id] });
  assert.deepEqual([c.s.items.at(-1).economy.owner, c.s.items.at(-1).economy.state], ['LBN', undefined]);
});

test('yari dolu eski kart: yalniz derecesi olan kartta paylasilacak sayi yok; metin kasa ve tarihsiz komite bozulmaz', () => {
  assert.deepEqual([{ welfare: { stability: 'low' } }, { econ: { budget: 'bilinmiyor' } }, { econ: { population: 5 } }, { baseIncome: 3 }, null].map(hasSizes), [false, false, true, true, false]);
  const c = scene();
  c.act('session:update', { patch: { settings: { gameDate: '' } } });
  c.act('gov:update', { id: 'IRQ', patch: { welfare: { stability: 'low' } } });
  c.act('gov:update', { id: 'JOR', patch: { econ: { budget: 'bilinmiyor', gdp: 5e9 } } });
  c.act('gov:share', { from: 'IRQ', into: 'JOR', share: 0.3 });
  c.act('gov:share', { from: 'JOR', into: 'IRQ', share: 0.3 });
  assert.equal(c.s.govs.JOR.econ.gdp, 3.5e9);
  assert.equal(c.s.govs.JOR.econ.budget, 'bilinmiyor');
  assert.deepEqual(c.s.govs.IRQ.welfare, { stability: 'low' });
  assert.equal(c.s.govs.JOR.ledger, undefined);
});

test('yayinlanmadan tek tek verilen 81 il: hicbir devir dusmez, hepsi tek yayinda islenir ve tek geri al doner', () => {
  const c = scene();
  for (let n = 1; n <= 81; n++) {
    const ov = c.s.countries.TUR;
    c.act('country:batch', { steps: [draft('TUR', { geometry: sq(30, 37, 3), govShare: [...((ov && ov.pending.govShare) || []), { n, from: 'TUR', into: 'SYR', share: 0.01 }] })] });
  }
  const was = content(c.s);
  c.act('publish:linked', { entityKind: 'country', id: 'TUR', visibility: PUB });
  assert.ok(Math.abs(c.pop('TUR') - 80e6 * 0.99 ** 81) < 100);
  assert.equal(c.pop('TUR') + c.pop('SYR'), 100e6);
  c.act('history:undo');
  assert.deepEqual(content(c.s), was);
});

test('hazir guncelleme yayini da devri isler', () => {
  const c = scene();
  c.act('country:batch', { steps: [draft('SYR', { geometry: sq(36, 34, 3), govShare: [{ n: 1, from: 'SYR', into: 'LBN', share: 0.1 }] })] });
  const pr = c.act('prepared:save', { text: 'Not', visibility: PUB, reveal: { countries: ['SYR'] } }).data.prepared;
  assert.equal(c.pop('SYR'), 20e6);
  c.act('prepared:publish', { id: pr.id, ifUpdatedAt: pr.updatedAt });
  assert.deepEqual([c.pop('SYR'), c.pop('LBN')], [18e6, 7e6]);
});

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

test('rastgele: devir, taslak, yayin, birlesme, gizli devlet ve birlik, iki masa; toplam korunur, tek geri al birebir doner, yama taze durumla ayni', () => {
  const seen = { share: 0, undo: 0 };
  for (let seed = 1; seed <= 12; seed++) {
    const rnd = rng(seed);
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const c = scene();
    const { s, act } = c;
    if (rnd() < 0.7) for (const id of ['SYR', 'LBN']) act('gov:model', { id, action: 'on' });
    const type = act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType.id;
    const [a, b] = ['SYR', 'LBN'].map((code) => { const f = act('faction:create', { faction: { name: `T${code}` } }).data.faction.id; act('faction:update', { id: f, patch: { country: code } }); return f; });
    act('faction:relation', { a, b, relation: 'hostile' });
    const owners = () => ['SYR', 'LBN', 'TUR', ...s.items.filter((i) => i.kind === 'state').map((i) => i.id)];
    const people = () => Object.values(s.govs).reduce((n, g) => n + ((g.econ && g.econ.population) || 0), 0);
    let n = 0;
    for (let i = 0; i < 24; i++) {
      const by = rnd() < 0.7 ? c.desk : c.desk2;
      const was = content(s);
      const total = people();
      const rev = s.rev;
      const r = rnd();
      const from = pick(owners());
      const into = pick(owners().filter((x) => x !== from));
      const x = { from, into, share: pick([0.013, 0.07, 0.4, 0.99]), items: s.items.filter((q) => q.economy && q.economy.owner === from && rnd() < 0.5).map((q) => q.id), ...(rnd() < 0.5 ? { shock: true } : {}), ...(into.startsWith('i_') && !s.govs[into] ? { born: true } : {}) };
      const hidden = rnd() < 0.4;
      if (r < 0.2) act('item:create', { item: { type: 'marker', layerId: c.layer, title: `${hidden ? 'Hayalet' : ''}Tesis`, geometry: pt(36 + rnd(), 34 + rnd()), visibility: hidden ? ADM : PUB, economy: { kind: 'port', owner: from, income: rnd() * 1e9, effects: [{ section: 'welfare', key: 'portAccess', amount: pick([-1, 1]) }] } } }, by);
      else if (r < 0.3) act('item:create', { item: { type: 'marker', layerId: c.layer, title: `${hidden ? 'Hayalet' : ''}Birlik`, geometry: pt(36 + rnd(), 34 + rnd()), visibility: hidden ? ADM : PUB, factionId: pick([a, b]), forces: [{ typeId: type, count: 1000 }] } }, by);
      else if (r < 0.4) act('item:create', { item: { type: 'polygon', kind: 'state', layerId: c.layer, title: `${hidden ? 'Hayalet' : ''}Devlet`, geometry: sq(38, 34), visibility: hidden ? ADM : PUB } }, by);
      else if (r < 0.55) { if (act('gov:share', x, by).data.shared.length && s.govs[from] && s.govs[into]) { seen.share++; assert.ok(Math.abs(people() - total) <= 1, `${seed}/${i}: nufus ${total} -> ${people()}`); } }
      else if (r < 0.75) {
        const code = from.startsWith('i_') ? into : from;
        if (code.startsWith('i_')) continue;
        const ov = s.countries[code];
        act('country:batch', { steps: [{ kind: 'country:update', code, patch: { pending: { geometry: sq(35, 33, 1 + rnd()), name: 'GizliAd', govShare: [...((ov && ov.pending && ov.pending.govShare) || []), { n: ++n, ...x }] }, ...(ov ? {} : { visibility: PUB, draftOnly: true }) } }] }, by);
        assert.deepEqual(content(s).govs, was.govs);
      } else if (r < 0.85) {
        const code = Object.keys(s.countries).find((k) => s.countries[k].pending);
        if (!code) continue;
        act('country:update', { code, patch: { pending: { name: 'Açık Ad' } } }, by);
        act('publish:linked', { entityKind: 'country', id: code, visibility: PUB }, by);
        assert.ok(Math.abs(people() - total) <= 5, `${seed}/${i}: yayinda nufus`);
      } else if (r < 0.92) act('session:update', { patch: { settings: { gameDate: `2026-${String(2 + Math.floor(i / 3)).padStart(2, '0')}-01` } } }, by);
      else act('history:undo', {}, by);
      if (s.rev !== rev + 1 || r >= 0.92 || rnd() < 0.5) continue;
      const after = content(s);
      const h = act('history:undo', {}, by).data.history;
      if (!h || h.skippedCount) continue;
      seen.undo++;
      assert.deepEqual(content(s), was, `${seed}/${i}: geri al birebir`);
      act('history:redo', {}, by);
      assert.deepEqual(content(s), after, `${seed}/${i}: ileri al birebir`);
    }
    for (const id of Object.keys(s.govs)) assert.ok(Number.isFinite(econView({ ...s.govs[id], id }, { fx: s.settings.fx, gameDate: s.settings.gameDate, state: s }).money.monthly ?? 0));
  }
  assert.ok(seen.share > 10 && seen.undo > 40, JSON.stringify(seen));
});
