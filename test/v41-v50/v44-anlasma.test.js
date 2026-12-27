// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 2.1 ve 2.2: anlasmalar ve kararlar (pact:*), yaklasan isler
// (agenda:*, shared/agenda.js). Dogrulama, iliski ve bag, sona erme, geri al, iki masa, gizlilik (her islemden sonra yama taze durumla ayni),
// yukleme yollari, varis gunu. Butun rakamlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { country } from '../yardimcilar/v41-ortak.js';
import { applyOp, makeProfile, upgradeSession, roundContent, sessionMeta } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { templateFromSession, sessionFromTemplate } from '../../server/template.js';
import { sessionFromProject, PROJECT_FORMAT } from '../../server/routes.js';
import { filterStateFor } from '../../shared/visibility.js';
import { PUBLIC_VIEWER } from '../../shared/public-viewer.js';
import { relationOf } from '../../shared/units.js';
import { normalizePacts, PACTS_MAX, PACT_KINDS } from '../../shared/pacts.js';
import { pactEffects, pactEndEffects, pactProfiles } from '../../shared/pacts-plan.js';
import { normalizeAgenda, agendaRows, dueBetween, marchPlan } from '../../shared/agenda.js';
import { v45Rules } from '../yardimcilar/eski-denge.js';

const { composeRoundState, publicRoundView } = await import('../../public/js/roundplay-core.js');
const { stepPair } = await import('../../public/js/panels/log.js');

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ser = (x) => JSON.stringify(x);
const SQ = { type: 'Polygon', coordinates: [[[20, -25], [24, -25], [24, -21], [20, -21], [20, -25]]] };

// Uc ulke (TUR, SYR, GRC), uc ordulu taraf (Türkiye ve Suriye adiyla ulkesine bagli; Milis ulkesiz), iki masa, iki delege, gozlemci.
// Her islemden sonra uc izleyicinin yamasi taze durumla ayni olmali
function scene() {
  const c = country('middle');
  const { s } = c;
  country('fragile', { c, id: 'SYR' });
  country('rich', { c, id: 'GRC', cur: 'EUR', perUsd: 0.9 });
  const mk = (username, role = 'delegate') => makeProfile({ username, displayName: username, role, passHash: HASH });
  const [two, tur, syr, obs] = [mk('masa2', 'admin'), mk('turkiye'), mk('suriye'), mk('basin', 'observer')];
  s.profiles.push(two, tur, syr, obs);
  const who = [tur, syr, obs];
  const history = createHistory();
  let clock = 1_000_000;
  const full = (p) => filterStateFor(buildFullState(s), p);
  const views = new Map(who.map((p) => [p.id, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]));
  let held = new Map(who.map((p) => [p.id, full(p)]));
  const sent = [];
  const tab = (p) => `sekme_${p.username}_000001`;
  const run = (by, kind, payload = {}) => {
    const st = captureState(s);
    const before = captureHistory(s, st);
    const res = applyOp(s, by, { kind, ...payload }, kind.startsWith('history:') ? { history: history.forTab(s, by, tab(by)) } : {});
    history.record(s, { profile: by, tab: tab(by), op: { kind, ...payload }, res, before, now: (clock += 5000) });
    if (res.broad) { held = new Map(who.map((p) => [p.id, full(p)])); return res; }
    const out = computeViewerPatches(s, st, res, who.map((p) => [p, views.get(p.id)]));
    who.forEach((p, i) => {
      const h = held.get(p.id);
      if (out[i]) { sent.push([p.username, out[i]]); held.set(p.id, { ...h, session: out[i].session ? { ...h.session, ...out[i].session } : h.session }); }
      assert.deepEqual(held.get(p.id).session.settings, full(p).session.settings, `${p.username} ${kind}: ayarlar`);
    });
    return res;
  };
  const act = (kind, p) => run(c.admin, kind, p);
  const army = (name, profiles = []) => { const { faction } = act('faction:create', { faction: { name } }).data; if (profiles.length) act('faction:update', { id: faction.id, patch: { links: { add: { profiles } } } }); return faction.id; };
  const [fT, fS, fM] = [army('Türkiye', [tur.id]), army('Suriye', [syr.id]), army('Milis')];
  act('faction:update', { id: fT, patch: { country: 'TUR' } });
  act('faction:update', { id: fS, patch: { country: 'SYR' } });
  act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  return { ...c, s, two, tur, syr, obs, fT, fS, fM, full, sent, run, act, rel: (a, b) => relationOf(s.relations, a, b), undo: (by = c.admin) => run(by, 'history:undo'), redo: (by = c.admin) => run(by, 'history:redo'),
    pacts: () => s.settings.pacts || [], seen: (p) => (full(p).session.settings.pacts || []), ties: () => (s.settings.ties || []).map((t) => `${t.kind}:${t.a}:${t.b}`).sort() };
}

test('pact ve agenda: yalniz masa; gecersiz istek iki dilli hata verir, oturum bayt bayt ayni kalir', () => {
  const c = scene();
  const { s, fT, fS } = c;
  const was = ser(s);
  for (const p of [c.tur, c.obs]) for (const kind of ['pact:sign', 'pact:update', 'pact:end', 'pact:delete', 'agenda:add', 'agenda:remove', 'agenda:move']) assert.throws(() => applyOp(s, p, { kind, id: 'x' }, {}));
  const two = { type: 'ceasefire', sides: [fT, fS] };
  const bad = [
    [/türü/, 'pact:sign', {}], [/türü/, 'pact:sign', { ...two, type: 'meteor' }], [/En az iki/, 'pact:sign', { ...two, sides: [fT] }], [/En az iki/, 'pact:sign', { ...two, sides: [fT, fT] }],
    [/listesi/, 'pact:sign', { ...two, sides: 'TUR' }], [/Ülke bul/, 'pact:sign', { ...two, sides: [fT, 'QQQ'] }], [/Taraf bul/, 'pact:sign', { ...two, sides: [fT, 'f_yok000000'] }],
    [/Taraf bul/, 'pact:sign', { ...two, sides: [fT, c.admin.id] }], [/Hedefi/, 'pact:sign', { type: 'sanction', sides: ['TUR'] }], [/hem uygulayan/, 'pact:sign', { type: 'sanction', sides: ['TUR'], targets: ['TUR'] }],
    [/Uygulayanı/, 'pact:sign', { type: 'sanction', sides: [], targets: ['TUR'] }], [/metnini/, 'pact:sign', { type: 'resolution', sides: [] }], [/sonra olmalı/, 'pact:sign', { ...two, end: '2026-03-01' }],
    [/Bitiş tarihi geçersiz/, 'pact:sign', { ...two, end: 'dun' }], [/metin olmalı/, 'pact:sign', { ...two, text: 5 }], [/500/, 'pact:sign', { ...two, text: 'x'.repeat(501) }],
    [/bulunamadı/, 'pact:update', { id: 'pa_yok000000', text: 'x' }], [/geçerli bir gün/, 'agenda:add', { date: 'x', text: 'a' }], [/metnini/, 'agenda:add', { date: '2026-03-05' }], [/metnini/, 'agenda:add', { date: '2026-03-05', text: '  ' }],
    [/Birlik bul/, 'agenda:add', { date: '2026-03-05', itemId: 'i_yok000000', to: { lat: 1, lng: 1 } }]];
  for (const [re, kind, p] of bad) {
    assert.throws(() => applyOp(s, c.admin, { ...p, kind }, {}), (e) => re.test(e.message) && typeof e.messageEn === 'string' && e.message !== e.messageEn, ser([kind, p]));
    assert.equal(ser(s), was, ser([kind, p]));
  }
  assert.throws(() => c.act('session:update', { patch: { settings: { pacts: [] } } }), /Gelişmeler/);
  assert.throws(() => c.act('session:update', { patch: { settings: { agenda: [] } } }), /Gelişmeler/);
});

test('ateskes, baris, ittifak: iliski ayni islemde degisir, tek geri al; dost bozulmaz, kutu kapaliysa dokunulmaz', () => {
  const c = scene();
  const { fT, fS, fM } = c;
  c.act('faction:relations', { set: [{ a: fT, b: fS, relation: 'hostile' }, { a: fT, b: fM, relation: 'ally' }] });
  const was = ser([c.s.relations, c.s.settings]);
  // ulke ile taraf birlikte: SYR ulkesinin ordusu Suriye
  const r = c.act('pact:sign', { type: 'ceasefire', sides: [fT, 'SYR', fM], text: ' Cenevre ' , end: '2026-06-01' });
  assert.equal(c.rel(fT, fS), 'ceasefire');
  assert.equal(c.rel(fS, fM), 'ceasefire');
  assert.equal(c.rel(fT, fM), 'ally', 'dost iki taraf ateskesle bozulmaz');
  assert.equal(r.data.relations, 2);
  const { id: _id, ...p } = c.pacts()[0];
  assert.deepEqual(p, { kind: 'ceasefire', sides: [fT, 'SYR', fM], text: 'Cenevre', visibility: p.visibility, at: '2026-03-01', end: '2026-06-01' });
  assert.equal(p.visibility.mode, 'admin', 'gorunurluk verilmezse yalniz masa');
  c.undo();
  assert.equal(ser([c.s.relations, c.s.settings]), was);
  c.redo();
  assert.equal(c.rel(fT, fS), 'ceasefire');
  // baris: dusman ve ateskes Tarafsiz olur; ittifak Dost yapar
  c.act('pact:sign', { type: 'peace', sides: [fT, fS] });
  assert.equal(c.rel(fT, fS), 'neutral');
  c.act('pact:sign', { type: 'alliance', sides: [fS, fM] });
  assert.equal(c.rel(fS, fM), 'ally');
  // kutu kapali: yalniz kayit; bitince de dokunmaz
  const free = c.act('pact:sign', { type: 'ceasefire', sides: [fT, fS], apply: false }).data;
  assert.equal(free.relations, 0);
  assert.equal(c.rel(fT, fS), 'neutral');
  c.act('faction:relations', { set: [{ a: fT, b: fS, relation: 'ceasefire' }] });
  c.act('pact:end', { id: free.pact.id });
  assert.equal(c.rel(fT, fS), 'ceasefire');
  assert.equal(c.pacts().find((x) => x.id === free.pact.id).over, '2026-03-01');
});

test('sona erdir: ateskes Dusmana, ittifak Tarafsiza doner; masa arada degistirdiyse ya da baska anlasma kapsiyorsa kalir', () => {
  const c = scene();
  const { fT, fS, fM } = c;
  const a = c.act('pact:sign', { type: 'ceasefire', sides: [fT, fS] }).data.pact;
  const b = c.act('pact:sign', { type: 'ceasefire', sides: [fT, fS, fM] }).data.pact;
  assert.equal(c.act('pact:end', { id: a.id }).data.relations, 0);
  assert.equal(c.rel(fT, fS), 'ceasefire', 'ikinci ateskes suruyor');
  c.act('faction:relations', { set: [{ a: fT, b: fM, relation: 'ally' }] });
  const was = ser([c.s.relations, c.s.settings]);
  assert.equal(c.act('pact:end', { id: b.id }).data.relations, 2);
  assert.deepEqual([c.rel(fT, fS), c.rel(fS, fM), c.rel(fT, fM)], ['hostile', 'hostile', 'ally']);
  assert.equal(c.act('pact:end', { id: b.id }).readOnly, true, 'iki masa birden: ikincisi bir sey degistirmez');
  c.undo();
  assert.equal(ser([c.s.relations, c.s.settings]), was);
  const z = c.act('pact:sign', { type: 'alliance', sides: [fS, fM] }).data.pact;
  c.act('pact:end', { id: z.id, apply: false });
  assert.equal(c.rel(fS, fM), 'ally');
});

test('yaptirim ve ticaret: v41 bagi ayni islemde; celisen bag kalkar, bitince bag kalkar, ulkesiz taraf bildirilir', () => {
  const c = scene();
  const { fT, fM } = c;
  c.act('gov:tie', { a: 'SYR', b: 'TUR', type: 'trade' });
  const was = ser(c.s.settings);
  // taraf verilince ulkesi; Milis ulkesiz: baga giremez
  const p = c.act('pact:sign', { type: 'sanction', sides: [fT, 'GRC', fM], targets: ['SYR'] }).data;
  assert.deepEqual(c.ties(), ['sanction:GRC:SYR', 'sanction:TUR:SYR']);
  assert.equal(p.ties, 2);
  assert.deepEqual(pactEffects(c.s, p.pact).nowhere, [fM]);
  assert.deepEqual([pactEffects(c.s, p.pact).ties, pactEffects(c.s, p.pact).relations], [[], []], 'yururlukteki anlasmada degisecek bir sey kalmaz');
  c.undo();
  assert.equal(ser(c.s.settings), was);
  c.redo();
  c.act('pact:sign', { type: 'trade', sides: ['GRC', 'SYR'] });
  assert.deepEqual(c.ties(), ['sanction:TUR:SYR', 'trade:GRC:SYR']);
  assert.equal(c.act('pact:end', { id: p.pact.id }).data.ties, 1, 'arada kalkan bag sayilmaz');
  assert.deepEqual(c.ties(), ['trade:GRC:SYR']);
  // BM karari hicbir seyi degistirmez, taraf istemez
  c.act('pact:sign', { type: 'resolution', sides: [], text: 'Karar 1', visibility: { mode: 'public' } });
  assert.deepEqual(c.ties(), ['trade:GRC:SYR']);
});

test('geri al: oteki masa arada baska anlasma yazdiysa adimin kendi kaydi doner, digeri kalir', () => {
  const c = scene();
  const { fT, fS } = c;
  const a = c.act('pact:sign', { type: 'resolution', sides: [], text: 'A' }).data.pact;
  const b = c.run(c.two, 'pact:sign', { type: 'ceasefire', sides: [fT, fS] }).data.pact;
  c.run(c.two, 'agenda:add', { date: '2026-03-04', text: 'Toplantı' });
  c.undo();
  assert.deepEqual(c.pacts().map((x) => x.id), [b.id]);
  c.redo();
  assert.deepEqual(new Set(c.pacts().map((x) => x.id)), new Set([a.id, b.id]));
  c.act('pact:update', { id: a.id, text: 'A2', end: '2026-04-01' });
  c.run(c.two, 'pact:delete', { id: b.id });
  c.undo();
  assert.deepEqual(c.pacts(), [a]);
  assert.equal(c.act('pact:delete', { id: b.id }).readOnly, true);
  c.undo(c.two);
  assert.equal(c.pacts().length, 2);
  assert.equal(c.s.settings.agenda.length, 1);
  // gun ve metin ayri degisir; bos karar metni reddedilir
  c.act('pact:update', { id: b.id, end: '2026-05-01' });
  c.act('pact:update', { id: b.id, end: null });
  assert.equal('end' in c.pacts().find((x) => x.id === b.id), false);
  assert.throws(() => c.act('pact:update', { id: a.id, text: '' }), /boş olamaz/);
});

test('gizlilik: bulten kurali, taraf kimligi ve gorunurluk gitmez; gizli devletli anlasma ve yaklasan isler hic gitmez', () => {
  const c = scene();
  const { fT, fS, s } = c;
  const layer = c.act('layer:create', { layer: { name: 'H', visibility: { mode: 'public' } } }).data.layer.id;
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer, title: 'GIZLIDEVLET', geometry: SQ, visibility: { mode: 'admin' } } }).data.item.id;
  const n = () => c.sent.length;
  // hazir secim: ilgili girisler
  assert.deepEqual(pactProfiles(s, { sides: [fT, 'SYR'] }).sort(), [c.tur.id, c.syr.id].sort());
  assert.deepEqual(pactProfiles(s, { sides: ['GRC'] }), []);
  let was = n();
  c.act('pact:sign', { type: 'ceasefire', sides: [fT, 'SYR'], text: 'GIZLIMETIN' });
  c.act('agenda:add', { date: '2026-03-05', text: 'GIZLIIS' });
  assert.equal(n(), was, 'yalniz masanin gordugu kayit yama dogurmaz');
  const mine = { mode: 'custom', allowedProfiles: [c.tur.id, 'p_yok000000'], allowedGroups: ['g_yok000000'] };
  const p = c.act('pact:sign', { type: 'peace', sides: [fT, fS, 'GRC'], text: 'Barış metni', visibility: mine }).data.pact;
  assert.deepEqual(p.visibility.allowedProfiles, [c.tur.id], 'olmayan giris saklanmaz');
  assert.deepEqual(c.seen(c.tur), [{ id: p.id, kind: 'peace', sides: [{ n: 'Türkiye', e: 'Türkiye' }, { n: 'Suriye', e: 'Suriye' }, 'GRC'], text: 'Barış metni', at: '2026-03-01' }]);
  assert.deepEqual([c.seen(c.syr), c.seen(c.obs)], [[], []]);
  assert.deepEqual(c.sent.slice(was).map(([u]) => u), ['turkiye']);
  // taraf adi degisince kopya yenilenir, gormeyen yama almaz
  was = n();
  c.act('faction:update', { id: fT, patch: { name: 'Türkiye Cumhuriyeti' } });
  assert.equal(c.seen(c.tur)[0].sides[0].n, 'Türkiye Cumhuriyeti');
  assert.ok(!c.sent.slice(was).some(([u, x]) => u !== 'turkiye' && x.session));
  // gizli devletle anlasma herkese acik olsa da yalniz devleti gorene gider
  was = n();
  const d = c.act('pact:sign', { type: 'resolution', sides: [st], text: 'Tanınma', visibility: { mode: 'public' } }).data.pact;
  assert.equal(n(), was);
  c.act('item:update', { id: st, patch: { visibility: { mode: 'public' } } });
  for (const x of [c.tur, c.syr, c.obs]) assert.ok(c.seen(x).some((z) => z.id === d.id));
  c.act('item:update', { id: st, patch: { visibility: { mode: 'admin' } } });
  assert.ok(!c.seen(c.obs).length);
  for (const x of [c.tur, c.syr, c.obs, PUBLIC_VIEWER]) assert.doesNotMatch(ser(c.full(x)), /GIZLI|"agenda"|"allowedProfiles"|"free"/);
  assert.doesNotMatch(ser(c.sent.filter(([u]) => u !== 'masa2')), /GIZLIMETIN|GIZLIIS|"agenda"/);
  assert.equal('pacts' in sessionMeta(s).settings || 'agenda' in sessionMeta(s).settings, false, 'guvenli varsayilan');
  // silinen taraf: kayit kalir, ad bos gider; silinen giris gorunurlukten duser
  c.act('faction:delete', { id: fS });
  assert.deepEqual(c.seen(c.tur)[0].sides[1], { n: '', e: '' });
  c.act('profile:delete', { id: c.tur.id });
  assert.deepEqual(c.pacts().find((x) => x.id === p.id).visibility.allowedProfiles, []);
});

test('yukleme yollari: disk, kayit noktasi, sablon, proje dosyasi, oynatici; eski kayit degismez', () => {
  const c = scene();
  const { fT, fS, s } = c;
  const unit = c.act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType.id;
  const layer = c.act('layer:create', { layer: { name: 'H', visibility: { mode: 'public' } } }).data.layer.id;
  const it = c.act('item:create', { item: { type: 'marker', layerId: layer, title: 'Tugay', icon: { key: 'zm:infantry' }, geometry: { type: 'Point', coordinates: [30, 40] }, factionId: fT, forces: [{ typeId: unit, count: 10 }] } }).data.item.id;
  const empty = structuredClone(s);
  assert.equal('pacts' in empty.settings || 'agenda' in empty.settings, false);
  const old = roundContent(s);
  assert.deepEqual([old.pacts, old.agenda], [[], []]);
  upgradeSession(empty);
  assert.equal('pacts' in empty.settings || 'agenda' in empty.settings, false, 'ac kaydet alan dogurmaz');
  c.act('pact:sign', { type: 'ceasefire', sides: [fT, fS, c.obs.id], end: '2026-06-01', visibility: { mode: 'custom', allowedProfiles: [c.tur.id], allowedGroups: [] } });
  c.act('agenda:add', { date: '2026-03-09', text: 'BM toplantısı' });
  c.act('agenda:add', { date: '2026-03-12', itemId: it, to: { lat: 41, lng: 31 } });
  const now = structuredClone([s.settings.pacts, s.settings.agenda]);
  const again = structuredClone(s);
  upgradeSession(again);
  assert.deepEqual([again.settings.pacts, again.settings.agenda], now);
  const round = roundContent(s);
  assert.deepEqual([round.pacts, round.agenda], now);
  // oynatici: kaydin listesi; kayit "yoktu" diyorsa bos; alani olmayan kayitta bugunku; sunumda hic yok
  const raw = buildFullState(s);
  assert.equal('pacts' in composeRoundState(raw, old).session.settings, false);
  assert.deepEqual(composeRoundState(raw, round).session.settings.pacts, now[0]);
  const { pacts: _p, agenda: _a, ...before } = round;
  assert.deepEqual(composeRoundState(raw, before).session.settings.pacts, now[0]);
  assert.equal('pacts' in publicRoundView(raw, round).session.settings, false);
  // sablon: tarihli sablonda hatirlatma ve gunler, tarihsizde yalniz anlasma; giris tarafi ve secili girisler gelmez
  const dated = templateFromSession(s, { withDates: true }).doc.settings;
  assert.deepEqual(dated.pacts[0].sides, [fT, fS]);
  assert.deepEqual([dated.pacts[0].visibility.mode, dated.pacts[0].visibility.allowedProfiles, dated.pacts[0].end], ['admin', [], '2026-06-01']);
  assert.equal(dated.agenda.length, 2);
  const plain = templateFromSession(s, {}).doc.settings;
  assert.equal('agenda' in plain || 'end' in plain.pacts[0] || 'at' in plain.pacts[0], false);
  assert.ok(sessionFromTemplate);
  // proje dosyasi
  const project = { format: PROJECT_FORMAT, version: 1, name: 'P', settings: s.settings, profiles: s.profiles, groups: s.groups, layers: s.layers, items: s.items, countries: s.countries, palette: s.palette, factions: s.factions, relations: s.relations, unitTypes: s.unitTypes, balance: s.balance, govs: s.govs };
  const back = sessionFromProject(JSON.parse(ser(project)));
  assert.deepEqual([back.settings.pacts, back.settings.agenda], now);
  // bozuk kayit: gecersiz satir duser, tavan tutar
  assert.equal(normalizePacts([{ id: 'pa_aaaaaa', kind: 'peace', sides: [] }, { id: 'x', kind: 'peace', sides: ['TUR', 'SYR'] }, null, 5]), null);
  assert.equal(normalizePacts(Array.from({ length: PACTS_MAX + 5 }, (_, i) => ({ id: `pa_${String(i).padStart(6, '0')}`, kind: 'resolution', sides: ['TUR'] }))).length, PACTS_MAX);
  assert.equal(normalizeAgenda([{ id: 'ag_aaaaaa', date: '2026-01-01' }, { id: 'ag_bbbbbb', date: '2026-01-01', itemId: 'i_aaaaaa', to: [0, 95] }]), null);
});

test('kayit noktasina donunce anlasmalar ve hatirlatmalar da o gune doner; tek geri al', () => {
  const c = scene();
  c.act('agenda:add', { date: '2026-03-09', text: 'Bir' });
  const snap = c.act('snapshot:create', { name: 'K' });
  const data = roundContent(c.s);
  c.act('pact:sign', { type: 'resolution', sides: [], text: 'Sonradan' });
  c.act('agenda:remove', { id: c.s.settings.agenda[0].id });
  assert.ok(snap);
  const s2 = structuredClone(c.s);
  const id = s2.snapshots.at(-1).id;
applyOp(s2, c.admin, { kind: 'snapshot:restore', id }, { round: { id, data } });
  assert.equal('pacts' in s2.settings, false);
  assert.equal(s2.settings.agenda[0].text, 'Bir');
});

test('yaklasan isler: onarim, yarali, borc, anlasma, hatirlatma tarih sirasiyla; tarih araligi; kendiliginden hareket yok', () => {
  const c = scene();
  const { fT, fS, s } = c;
  v45Rules(s); // sure ayari 0 ile baslar
  const unit = c.act('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).data.unitType.id;
  const layer = c.act('layer:create', { layer: { name: 'H', visibility: { mode: 'public' } } }).data.layer.id;
  const it = c.act('item:create', { item: { type: 'marker', layerId: layer, title: 'Tugay', icon: { key: 'zm:armor' }, geometry: { type: 'Point', coordinates: [30, 40] }, factionId: fT, forces: [{ typeId: unit, count: 10 }], visibility: { mode: 'public' } } }).data.item.id;
  s.items = s.items.map((x) => (x.id === it ? { ...x, repairs: [{ typeId: unit, count: 4, readyOn: '2026-03-06' }, { typeId: unit, count: 1, readyOn: '2026-02-20' }], recovering: [{ typeId: unit, count: 7, readyOn: '2026-03-20' }] } : x));
  const kinds = () => agendaRows(buildFullState(s)).map((x) => `${x.date} ${x.kind}${x.due ? ' !' : ''}`);
  assert.deepEqual(kinds(), [], 'sure ayari 0 iken onarim beklemez, listede satir dogmaz');
  c.act('session:balance', { patch: { repairDays: 10 } });
  c.act('pact:sign', { type: 'ceasefire', sides: [fT, fS], end: '2026-03-10' });
  c.act('agenda:add', { date: '2026-03-04', text: 'Basın' });
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 1e9, rate: 6, due: '2026-03-15' } });
  c.act('agenda:add', { date: '2026-03-03', itemId: it, to: { lat: 41, lng: 31 } });
  assert.deepEqual(kinds(), ['2026-02-20 repair !', '2026-03-03 move', '2026-03-04 note', '2026-03-06 repair', '2026-03-10 pact', '2026-03-15 loan', '2026-03-20 recover']);
  assert.deepEqual(dueBetween(agendaRows(buildFullState(s)), '2026-03-03', '2026-03-10').map((x) => x.kind), ['note', 'repair', 'pact']);
  const entry = s.settings.agenda.find((x) => x.itemId);
  assert.equal(entry.km, 140);
  assert.throws(() => c.act('agenda:move', { id: entry.id }), /03\/03\/2026/);
  c.act('session:update', { patch: { settings: { gameDate: '2026-03-10' } } });
  const at = () => s.items.find((x) => x.id === it).geometry.coordinates;
  assert.deepEqual(at(), [30, 40], 'tarih ilerleyince birlik kendiliginden gitmez');
  assert.equal(s.settings.pacts[0].over, undefined, 'suresi dolan anlasma kendiliginden bitmez');
  assert.ok(agendaRows(buildFullState(s)).find((x) => x.kind === 'pact').due);
  const was = ser(s.settings);
  c.act('agenda:move', { id: entry.id });
  assert.deepEqual(at(), [31, 41]);
  assert.deepEqual(s.settings.agenda.map((x) => x.text), ['Basın']);
  assert.equal(c.act('agenda:move', { id: entry.id }).readOnly, true);
  c.undo();
  assert.deepEqual(at(), [30, 40]);
  assert.equal(ser(s.settings), was);
  // silinen birlik: satir durur, tasima reddedilir, kaldirilabilir
  c.act('item:delete', { id: it });
  assert.throws(() => c.act('agenda:move', { id: entry.id }), /bulunamadı/);
  c.act('agenda:remove', { id: entry.id });
  assert.equal(s.settings.agenda.length, 1);
});

test('kac gunde varir: en yavas birlik belirler, gemi varsa gemi; en az 1 gun', () => {
  const types = new Map([['a', { category: 'infantry' }], ['b', { category: 'tank' }], ['c', { category: 'warship' }], ['d', { category: 'fighter' }], ['e', { category: 'yok' }]]);
  const item = (...ids) => ({ geometry: { type: 'Point', coordinates: [30, 40] }, forces: ids.map((typeId) => ({ typeId, count: 3 })) });
  const to = { lat: 40, lng: 35 }; // ~426 km
  const plan = (...ids) => { const { km, ...x } = marchPlan(item(...ids), to, types); return x; };
  assert.equal(Math.round(marchPlan(item('a'), to, types).km), 426);
  assert.deepEqual(plan('a', 'b'), { pace: 30, days: 15, category: 'infantry' });
  assert.deepEqual(plan('b', 'd'), { pace: 60, days: 8, category: 'tank' });
  assert.deepEqual(plan('a', 'c'), { pace: 600, days: 1, category: 'warship' });
  assert.deepEqual(plan('d'), { pace: 3000, days: 1, category: 'fighter' });
  assert.deepEqual(plan('e'), { pace: 50, days: 9, category: '' });
  assert.equal(marchPlan({ ...item('a'), forces: undefined }, { lat: 40, lng: 30 }, types).days, 1);
});

test('gunluk ve geri al etiketleri iki dilde', () => {
  const c = scene();
  const r = c.act('pact:sign', { type: 'ceasefire', sides: [c.fT, 'GRC'] });
  const { title, titleEn } = c.s.log.at(-1);
  assert.equal(stepPair({ action: 'pact:sign', title, titleEn })[0], 'Ateşkes (Türkiye, Yunanistan) yürürlüğe girdi');
  assert.match(stepPair({ action: 'pact:sign', title, titleEn })[1], /^Ceasefire \(Türkiye, Greece\) in force$/);
  for (const k of PACT_KINDS) assert.ok(k.label && k.labelEn && k.label !== k.labelEn && k.desc && k.descEn, k.key);
  assert.deepEqual(pactEndEffects(buildFullState(c.s), r.data.pact), { relations: [], ties: [] }, 'ulkesiz (ordusu olmayan) tarafta degisecek iliski yok');
});

test('gizli devlet silinince anlasmasi kimseye acilmaz; masa gorur, geri al eskisi gibi', () => {
  const c = scene();
  const layer = c.act('layer:create', { layer: { name: 'H', visibility: { mode: 'public' } } }).data.layer.id;
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer, title: 'GIZLIDEVLET', geometry: SQ, visibility: { mode: 'admin' } } }).data.item.id;
  c.act('pact:sign', { type: 'sanction', sides: ['TUR'], targets: [st], text: 'GIZLIDEVLET icin', visibility: { mode: 'public' }, apply: false });
  const was = c.sent.length;
  const none = (ne) => { for (const x of [c.tur, c.syr, c.obs, PUBLIC_VIEWER]) assert.doesNotMatch(ser(c.full(x)), /GIZLI|pa_/, ne); assert.doesNotMatch(ser(c.sent.slice(was)), /GIZLI|pa_/, ne); };
  none('gizliyken');
  c.act('item:delete', { id: st });
  none('silinince');
  assert.equal(c.pacts().length, 1, 'masada kayit durur');
  c.undo();
  none('geri gelince');
  c.act('item:update', { id: st, patch: { visibility: { mode: 'public' } } });
  assert.equal(c.seen(c.obs).length, 1);
});

// 100 delegede 40 devletler arasi anlasma, 2000 ogeli komitede bir ikonun tasinmasini 1,8 saniyeye cikariyordu: her izleyici her taraf icin butun
// ogeleri bastan ariyordu. Artik taraflar anlik goruntu basina bir kez aranir
test('yama: anlasmalarin taraflari izleyici sayisindan bagimsiz, anlik goruntu basina bir kez aranir', () => {
  const c = scene();
  const { s } = c;
  const layerId = c.act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer.id;
  const states = [0, 4, 8].map((dx) => c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId, title: `D${dx}`, visibility: { mode: 'public' },
    geometry: { type: 'Polygon', coordinates: [SQ.coordinates[0].map(([x, y]) => [x + dx, y])] } } }).data.item.id);
  const scans = () => {
    const st = captureState(s);
    const res = applyOp(s, c.admin, { kind: 'item:update', id: states[0], patch: { notes: `n${s.rev}` } }, {});
    let n = 0;
    for (const items of [s.items, st.items]) items.filter = function (...a) { n++; return Array.prototype.filter.apply(this, a); };
    const who = [c.tur, c.syr, c.obs, c.tur, c.syr, c.obs];
    computeViewerPatches(s, st, res, who.map((p) => [p, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]));
    for (const items of [s.items, st.items]) delete items.filter;
    return n;
  };
  const bare = scans();
  for (const [a, b] of [[0, 1], [1, 2], [0, 2]]) for (let i = 0; i < 4; i++) c.act('pact:sign', { type: 'alliance', sides: [states[a], states[b]], visibility: { mode: 'public' } });
  assert.equal(c.seen(c.obs).length, 12, 'anlasmalar izleyiciye gider');
  assert.ok(scans() - bare <= 2, `iki goruntude en cok birer tarama (${scans() - bare})`);
});
