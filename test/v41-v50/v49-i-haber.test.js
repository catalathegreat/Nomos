// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol I, Z-4: yaptirim ve ticaret anlasmasi onu goren herkese bir kez
// bildirilir ve Gelismeler sayacina girer; tarafi olan delegeye ikinci bildirim, gormeyene hicbir sey gitmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../yardimcilar/v25-komutanlik-ortak.js';
import { FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { scene, PUB, copy } from '../yardimcilar/v46-toprak-ortak.js';
import { makeProfile } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';

FakeEl.prototype.after = function after(n) { this.parentNode.insertBefore(n, this.nextSibling); };
const P = await import('../../public/js/pacts-panel.js');
const E = await import('../../public/js/eco-notify.js');
const U = await import('../../public/js/updates.js');

const pactsOf = (view) => (view.session.settings || {}).pacts || [];

function setup() {
  const c = scene({ countries: ['TUR', 'SYR', 'GRC'], fill: true });
  const who = {};
  for (const [key, owner] of [['TUR', 'TUR'], ['SYR', 'SYR'], ['GRC', 'GRC'], ['basin', '']]) {
    const p = makeProfile({ username: key.toLowerCase(), displayName: key, role: owner ? 'delegate' : 'observer', passHash: 'x' });
    c.s.profiles.push(p);
    if (owner) c.s.govs[owner] = { ...c.s.govs[owner], delegation: { profiles: [p.id], groups: [] } };
    who[key] = p;
  }
  const views = () => Object.fromEntries(Object.entries(who).map(([k, p]) => [k, copy(filterStateFor(buildFullState(c.s), p))]));
  // Islemden sonra her izleyicinin okuduklari: [anlasma bolumu, ekonomi bildirimi, sayac]
  const after = (fn) => {
    const a = views();
    fn();
    const b = views();
    return Object.fromEntries(Object.keys(who).map((k) => {
      const known = new Map(pactsOf(a[k]).map((p) => [p.id, !!p.over]));
      const pact = P.pactNews(known, pactsOf(b[k]), P.tieTeller(P.tiesSeen(a[k]), P.tiesSeen(b[k])));
      const eco = E.econEventStep(E.econSnapshot(a[k]), E.econSnapshot(b[k])).tieText;
      return [k, { pact, eco, n: U.computeUpdates(b[k], U.snapshotSeen(a[k])).map.filter((x) => x.kind === 'pact').map((x) => x.status) }];
    }));
  };
  return { c, who, after };
}

for (const [kind, o, label] of [['sanction', { sides: ['TUR'], targets: ['SYR'] }, 'Yaptırım'], ['trade', { sides: ['TUR', 'SYR'] }, 'Ticaret anlaşması']]) {
  test(`${label}: tarafi bir kez, gorebilen oteki delege ve gozlemci de bir kez okur; sayac artar; bitisi de oyle`, () => {
    const { c, after } = setup();
    let id = '';
    for (const step of ['sign', 'end']) {
      const r = after(() => { if (step === 'sign') id = c.act('pact:sign', { type: kind, ...o, visibility: PUB }).data.pact.id; else c.act('pact:end', { id }); });
      for (const k of ['TUR', 'SYR']) {
        assert.ok(r[k].eco, `${k} ${step}: kendi bagini eco-notify soyler`);
        assert.deepEqual(r[k].pact, [], `${k} ${step}: ikinci bildirim yok`);
      }
      for (const k of ['GRC', 'basin']) {
        assert.equal(r[k].eco, '');
        assert.equal(r[k].pact.length, 1, `${k} ${step}`);
        assert.match(r[k].pact[0], new RegExp(`^${label}${step === 'end' ? ' sona erdi' : ''}: `));
      }
      for (const k of Object.keys(r)) assert.deepEqual(r[k].n, [step === 'sign' ? 'new' : 'changed'], `${k} ${step}: sayac`);
    }
  });
}

test('gormeyene hicbir sey gitmez; haritadaki bagi degistirmeyen yaptirimi tarafi da bir kez okur', () => {
  const { c, who, after } = setup();
  const only = { mode: 'custom', allowedProfiles: [who.GRC.id], allowedGroups: [] };
  const r = after(() => c.act('pact:sign', { type: 'sanction', sides: ['TUR'], targets: ['SYR'], visibility: only }));
  assert.deepEqual([r.GRC.pact.length, r.GRC.n.length], [1, 1]);
  assert.deepEqual([r.basin.pact, r.basin.n], [[], []]);
  assert.deepEqual([r.TUR.pact, r.TUR.n], [[], []]);
  const free = after(() => c.act('pact:sign', { type: 'sanction', sides: ['GRC'], targets: ['SYR'], visibility: PUB, apply: false }));
  for (const k of ['TUR', 'SYR', 'GRC', 'basin']) assert.deepEqual([free[k].pact.length, free[k].eco], [1, ''], k);
});

test('ekranin acilisi: gorunum degisince tek bildirim (pacts-panel baglantisi)', async () => {
  const { store } = await import('../../public/js/store.js');
  const { c, who } = setup();
  const said = [];
  const view = (k) => ({ ...copy(filterStateFor(buildFullState(c.s), who[k])), me: { id: who[k].id, role: who[k].role } });
  store.setState(view('GRC'));
  P.initPactsPanel({ store });
  const root = document.getElementById('modal-root').parentNode;
  const texts = () => root.querySelectorAll('.toast').map((n) => n.textContent);
  c.act('pact:sign', { type: 'sanction', sides: ['TUR'], targets: ['SYR'], visibility: PUB });
  store.applyPatch({ session: view('GRC').session });
  said.push(...texts());
  assert.equal(said.filter((x) => x.includes('Yaptırım: ')).length, 1, said.join(' | '));
});

test('sayac: kaldirilan kayit susar, okununca duser, eski surumun kaydinda bugunku anlasmalar gorulmus sayilir', () => {
  const p = (id, over) => ({ id, kind: 'sanction', sides: ['TUR'], targets: ['SYR'], ...(over ? { over: true } : {}) });
  const v = (...pacts) => ({ session: { settings: { pacts } } });
  const seen = U.snapshotSeen(v(p('pa_aaaaaa')));
  const now = v(p('pa_aaaaaa'), p('pa_bbbbbb'), p('pa_cccccc', true));
  const u = U.computeUpdates(now, seen);
  assert.deepEqual(u.map.map((x) => [x.key, x.status]), [['p:pa_bbbbbb', 'new']], 'bitmis eski kayit haber degil');
  assert.equal(u.count, 1);
  assert.equal(U.computeUpdates(now, U.markSeen(seen, now, ['p:pa_bbbbbb'])).count, 0);
  assert.equal(U.computeUpdates(v(), seen).count, 0);
  const { p: _p, ...old } = U.snapshotSeen({});
  assert.equal(U.computeUpdates(now, old).count, 0, 'eski kayit: sel yok');
  const adopted = U.adoptPacts(old, now);
  assert.equal(U.computeUpdates(now, adopted).count, 0);
  assert.equal(U.computeUpdates(v(...now.session.settings.pacts, p('pa_dddddd')), adopted).count, 1);
  assert.equal(U.adoptPacts(adopted, now), adopted);
});

const pact = (id, o = {}) => ({ id, kind: 'trade', sides: ['TUR', 'GRC'], ...o });
const withPacts = (...pacts) => ({ session: { settings: { pacts } } });
const rows = (view, seen) => U.computeUpdates(view, seen).map.map((x) => [x.key, x.status]);
test('okunmamis anlasma bitince satiri kalir ve "sona erdi"ye doner; gercekten eski kayit yine susar', () => {
  const P1 = 'p:pa_bbbbbb';
  const empty = U.snapshotSeen(withPacts());
  const live = withPacts(pact('pa_bbbbbb'));
  const over = withPacts(pact('pa_bbbbbb', { over: true }));
  const told = U.notePacts(empty, live);
  assert.deepEqual(rows(live, told), [[P1, 'new']], 'not dusmek okundu saymaz');
  assert.equal(U.notePacts(told, live), told, 'degisen yoksa ayni kayit');
  assert.deepEqual(rows(over, told), [[P1, 'changed']]);
  assert.deepEqual(rows(live, told), [[P1, 'new']], 'bitis geri alindi');
  assert.deepEqual(rows(withPacts(), told), [], 'imza geri alindi');
  assert.deepEqual(rows(over, U.markSeen(told, over, [P1])), []);
  assert.deepEqual(rows(over, U.notePacts(empty, over)), [], 'hic gorulmemis bitmis kayit haber degil');
  // oteki sekmede okunmussa not onu geri acmaz
  const read = U.markSeen(told, live, [P1]);
  assert.deepEqual(rows(live, U.mergeSeen(empty, told, read)), []);
  assert.deepEqual(rows(live, U.mergeSeen(told, read, told)), []);
});

test('once dar acilan yaptirimi herkese acinca hedef ikinci kez okumaz, sayacina girer; oteki delege bir kez okur', () => {
  const { c, who, after } = setup();
  const hid = { mode: 'custom', allowedProfiles: [], allowedGroups: [] };
  for (const [kind, sides, targets] of [['sanction', ['TUR'], ['SYR']], ['trade', ['TUR', 'SYR'], undefined], ['sanction', ['GRC', 'TUR'], ['SYR']]]) {
    const c2 = kind === 'sanction' && sides.length === 1 ? { c, who, after } : setup();
    let id = '';
    const r1 = c2.after(() => { id = c2.c.act('pact:sign', { type: kind, sides, ...(targets ? { targets } : {}), visibility: hid }).data.pact.id; });
    assert.ok(r1.SYR.eco);
    assert.deepEqual([r1.SYR.pact, r1.SYR.n], [[], []]);
    const r2 = c2.after(() => c2.c.act('pact:update', { id, visibility: PUB }));
    assert.deepEqual([r2.SYR.pact, r2.SYR.eco, r2.SYR.n], [[], '', ['new']], kind);
    assert.deepEqual(r2.TUR.pact, []);
    assert.equal(r2.basin.pact.length, 1);
    if (!sides.includes('GRC')) assert.equal(r2.GRC.pact.length, 1, 'tarafi olmayan delege');
  }
});

test('anlasmanin taraflari ad olarak gelse de (ulke kimligi gitmez) tarafi ikinci kez okumaz, ucuncu delege okur', () => {
  const ties = [{ kind: 'trade', a: 'GRC', b: 'TUR' }, { kind: 'trade', a: 'IRN', b: 'SYR' }];
  const list = [pact('pa_bbbbbb', { sides: [{ n: 'Yunanistan', e: 'Greece' }, { n: 'Türkiye', e: 'Turkey' }] })];
  const seen = (own, name) => ({ ties, own: new Set([own]), names: new Set([name]) });
  const read = (v) => P.pactNews(new Map(), list, P.tieTeller(v, v)).length;
  assert.deepEqual([read(seen('TUR', 'Türkiye')), read(seen('GRC', 'Yunanistan')), read(seen('SYR', 'Suriye'))], [0, 0, 1]);
});

test('masanin ilgisiz islemi oteki masanin okunmamis anlasmasini okundu saymaz; kendi imzasini ve bitisini sayar', async () => {
  const { store } = await import('../../public/js/store.js');
  const panel = document.getElementById('panel-updates') || Object.assign(document.createElement('div'), { id: 'panel-updates' });
  if (!panel.parentNode) document.getElementById('modal-root').parentNode.append(panel);
  const me = { id: 'p_masabir', role: 'admin' };
  const session = (pacts, more = {}) => ({ id: 's_masa', settings: { pacts, ...more } });
  store.setState({ session: session([]), me, profiles: [], groups: [], layers: [], items: [], countries: {}, palette: [], factions: [], bulletins: [], govs: {}, log: [] });
  const { init } = await import('../../public/js/panels/updates.js');
  init();
  const wait = () => new Promise((ok) => setTimeout(ok, 70));
  await wait();
  const n = () => U.computeUpdates(store.raw, U.loadSeen(U.seenKey('s_masa', me.id))).map.map((x) => [x.id, x.status]);
  const patch = async (by, s) => {
    store.ownOps = by === me.id ? 1 : 0;
    store.applyPatch({ session: s, log: [{ id: `l_${Math.random()}`, at: 1, by, text: 'x' }] });
    store.ownOps = 0;
    await wait();
  };
  const other = pact('pa_bbbbbb');
  const own = pact('pa_cccccc');
  await patch('p_masaiki', session([other]));
  assert.deepEqual(n(), [['pa_bbbbbb', 'new']]);
  await patch(me.id, session([other], { agenda: [{ id: 'x' }] }));
  assert.deepEqual(n(), [['pa_bbbbbb', 'new']], 'hatirlatma yazmak okundu saymaz');
  await patch(me.id, session([other, own]));
  assert.deepEqual(n(), [['pa_bbbbbb', 'new']], 'kendi imzasi haber degil');
  await patch(me.id, session([other, { ...own, over: true }]));
  assert.deepEqual(n(), [['pa_bbbbbb', 'new']], 'kendi bitirdigi haber degil');
  await patch('p_masaiki', session([{ ...other, over: true }, { ...own, over: true }]));
  assert.deepEqual(n(), [['pa_bbbbbb', 'changed']], 'oteki masanin bitirdigi okunmamis kayit');
});
