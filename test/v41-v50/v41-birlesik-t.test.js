// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v41'in uc kolu birlikte
// (docs/denetim/v41-2026-12-16/birlesik-eski-kayit-ve-rastgele.md): butun islemler karisik, iki masa, dort izleyici. Butun sayilar kurgudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HASH, army, delegate, realCivil, unit } from '../yardimcilar/v41-s-ortak.js';
import { addDays, addM, country, facility, legacy } from '../yardimcilar/v41-ortak.js';
import { applyOp, makeProfile, roundContent, upgradeSession } from '../../server/ops.js';
import { sessionFromProject, PROJECT_FORMAT } from '../../server/routes.js';
import { templateFromSession, sessionFromTemplate } from '../../server/template.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { simulateBattle } from '../../shared/combat.js';
import { filterStateFor, inParties } from '../../shared/visibility.js';
import { reinforcePlans } from '../../shared/reinforce.js';
import { unitStamp } from '../../shared/units-split.js';
import { conv } from '../../shared/fx.js';
import { econView } from '../../shared/econ-link.js';
import { worldInputs } from '../../shared/world-inputs.js';
import { CRISIS_KINDS, normalizeCrises } from '../../shared/crises.js';
import { offMap } from '../../shared/gov.js';
import { tallyReports } from '../../shared/casualty.js';
import { autoUnitName } from '../../shared/unit-names.js';
import { agendaRows, agendaOf } from '../../shared/agenda.js';
import { pactsOf, stateSides, PACT_KINDS } from '../../shared/pacts.js';
import { collectChronicle } from '../../server/chronicle.js';
import { trackOf } from '../../server/gov-track.js';
import { partyCountryIndex } from '../../shared/party-country.js';
import { normalizeTies } from '../../shared/ties.js';
import { heldLeft, upkeepIndex, NO_UPKEEP } from '../../shared/upkeep-cost.js';

const { composeRoundState, publicRoundView } = await import('../../public/js/roundplay-core.js');
const J = (x) => JSON.parse(JSON.stringify(x));
const PUB = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const ADM = { mode: 'admin', allowedProfiles: [], allowedGroups: [] };
const pt = (x, y) => ({ type: 'Point', coordinates: [x, y] });
const sq = (x, y, d = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const PLACES = [['Sehir', 37, 37.4, 9e5], ['Liman', 36.3, 36.8, 5e5], ['Kasaba', 36.7, 36.1, 3e5]].map(([name, lat, lng, pop]) => ({ name, nameTr: name, lat, lng, pop }));
const SEEDS = Number(process.env.TOHUM) || 3; // genis kosu: TOHUM=300 ADIM=140
// Genis kosuda dusmus tohumlar, dustukleri adima kadar (docs/denetim/v48-2026-12-19/capraz-r3.md): gizli ulkenin payi yazili taslagi; ulkelere
// islenmeyen catisma (eski kart); birlesmeyle gecen yaptirimin alan sirasi; kasasi bos ulkede takviye; olay surerken bolunmede bantlar
const FOUND = [[9042, 30], [9028, 38], [9006, 120], [9078, 42], [9085, 34]];
const FIRST = Number(process.env.ILK) || 1;
const STEPS = Number(process.env.ADIM) || 70;
const LEAK = /GIZLI|"impact"|"shocks"|"govShare"|"govInto"|"anc"|"w":0\.|unit:reinforce|ülkeye işlendi|"crises"|cr_[a-z0-9]{6}|"prepared"|"plays"|"delegation"|gov:setup|gov:player|gov:crisis|"track"|"siege"|"cover"|"retreat"|"agenda"|ag_[a-z0-9]{6}|"free"|agenda:|pact:/;
const leakOf = (text) => { const m = LEAK.exec(text); return m ? text.slice(Math.max(0, m.index - 80), m.index + 80) : undefined; }; // onundeki metin kalibin icinde olsaydi tarama bes kat yavas
// Anlasmayi goren butun taraflarin adini okur (kol-a1 "Bilinen sinirlar"): sizinti taramasinda o adlar sayilmaz
const plainPacts = (k, v) => (k === 'pacts' && Array.isArray(v) ? v.map((p) => Object.fromEntries(Object.entries(p).map(([f, x]) => [f, f === 'sides' || f === 'targets' ? x.map((y) => (typeof y === 'string' ? y : 'taraf')) : x]))) : v);
const CARDS = ['TUR', 'SYR', 'LBN', 'GRC', 'IRQ'];
// Butun durum, damgalar haric
const content = (s) => {
  const y = J({ govs: s.govs || {}, items: [...s.items].sort((a, b) => (a.id < b.id ? -1 : 1)), countries: s.countries, settings: s.settings, factions: s.factions, relations: s.relations, balance: s.balance || null, battles: s.battles });
  for (const x of [...y.items, ...Object.values(y.govs), ...Object.values(y.countries), ...y.factions]) { delete x.updatedAt; delete x.listOrder; }
  return y;
};
function finite(v, at) {
  if (typeof v === 'number') assert.ok(Number.isFinite(v), `sonsuz ya da tanimsiz sayi: ${at}`);
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) finite(v[k], `${at}.${k}`);
}
// Ilk farklar (uzun dokum yerine)
function diff(a, b, at = '', out = []) {
  if (out.length > 6 || a === b) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object') for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], `${at}.${k}`, out);
  else out.push(`${at}: ${JSON.stringify(a)} | ${JSON.stringify(b)}`.slice(0, 240));
  return out;
}
const same = (a, b, label) => assert.deepEqual(diff(a, b), [], label);
function order(a, b, at) {
  if (!a || typeof a !== 'object') return;
  assert.equal(Object.keys(a).join(), Object.keys(b).join(), at);
  for (const k of Object.keys(a)) order(a[k], b[k], `${at}.${k}`);
}
const people = (s) => Object.values(s.govs || {}).reduce((n, g) => n + ((g.econ && g.econ.population) || 0), 0);
const sizes = (g) => [g && g.econ ? g.econ.population ?? null : null, g && g.econ ? g.econ.budget ?? null : null];
// Ulkeler arasinda para ya da kisi tasiyan adimlar: kartlari ya hep birlikte doner ya hic
const WHOLE = new Set(['gov:crisis', 'gov:loan', 'gov:share', 'gov:join', 'publish:linked', 'battle:apply', 'unit:reinforce', 'country:batch']);

function play(seed, steps, stat, { rest = 0.18 } = {}) {
  const r = rng(seed);
  const int = (n) => Math.floor(r() * n);
  const one = (l) => l[int(l.length)];
  const c = country('middle');
  const KIND = ['middle', 'fragile', 'middle', 'rich', 'fragile'];
  const CUR = ['TRY', 'SYP', 'LBP', 'EUR', 'IQD'];
  CARDS.slice(1).forEach((id, i) => country(KIND[i + 1], { id, c, cur: CUR[i + 1], perUsd: [40, 100, 1500, 0.9, 1300][i + 1] }));
  const { s, admin } = c;
  const admin2 = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: HASH });
  s.profiles = [...s.profiles, admin2];
  const who = ['tr', 'sy', 'baska'].map((u) => delegate(c, u));
  who.push(delegate(c, 'basin', { role: 'observer' }));
  const live = (p) => s.profiles.find((x) => x.id === p.id);
  const cabinet = c.act('group:create', { group: { name: 'Kabine' } }).data.group.id;
  ['TUR', 'SYR'].forEach((id, i) => c.act('gov:update', { id, patch: { delegation: { profiles: [who[i].id], groups: [] } } }));
  const parties = [['TUR', 'T'], ['SYR', 'S'], ['-', 'M'], ['LBN', 'L'], ['GRC', 'G']].map(([o, n]) => army(c, o, `GIZLITARAF_${n}`));
  for (const [a, b] of [[0, 1], [0, 2], [1, 3]]) c.act('faction:relation', { a: parties[a], b: parties[b], relation: 'hostile' });
  const layerId = s.layers[0].id;
  c.act('unitType:create', { unitType: { id: 'u_tank', name: 'Tank', category: 'tank' } }); // onarilacak arac
  const st = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId, title: 'GIZLIDEVLET', geometry: sq(37, 36.8, 1.2), visibility: ADM } }).data.item.id;
  c.act('gov:update', { id: st, patch: { currency: 'USD', econ: { gdp: 1e10, population: 2e6, budget: 1e9, gdpGrowth: 2 }, welfare: { stability: 'moderate' }, baseIncome: 1e8, baseExpense: 9e7 } });
  const VIS = [PUB, ADM, { mode: 'custom', profiles: [who[0].id], groups: [] }, { mode: 'custom', profiles: [who[1].id], groups: [] }];
  for (let i = 0; i < 8; i++) unit(c, parties[i % 5], 2000 + int(60000), [37 + r() * 0.12, 36.74 + r() * 0.1], { visibility: VIS[i % 4], title: `B${i}` });
  facility(c, 'port', 'TUR', [36.1, 36.6]);
  facility(c, 'oil', 'SYR', [37.05, 36.8], { effects: [{ section: 'welfare', key: 'energyProduction', amount: 1 }] });
  c.act('gov:update', { id: 'TUR', patch: { parties: [{ name: 'A', inGov: true, support: 40 }, { name: 'B', support: 30 }] } });
  const owners = [...CARDS, st];
  for (const id of owners) if (id === st || r() < 0.85) { c.act('gov:model', { id, action: 'on' }); } else c.act('gov:model', { id, action: 'off' });
  for (const id of owners) if (s.govs[id].model) c.act('gov:model', { id, action: 'rebase' });

  // v41 oncesi kayit: ordu capasi ilk tarih ilerlemesinde yazilir
  const old = seed % 4 === 0;
  if (old) for (const id of ['SYR', 'GRC']) if (s.govs[id].model) { const { army: _a, ...anc } = s.govs[id].model.anc; s.govs[id] = { ...s.govs[id], model: { ...s.govs[id].model, anc } }; } // eslint-disable-line no-unused-vars
  // SPEC-v44 1.1, 1.5, 1.6: bakim bekleten ve erime acik denge; kimi tohumda rapor listesi dolu (yeni catisma eskisini toplama cevirir)
  if (seed % 2) c.act('session:balance', { patch: { woundedReturn: 0.6, repairDays: 5, siegeDrain: 1 } });
  if (seed % 3 === 0) {
    const [a, b] = [unit(c, parties[0], 3000, [36.4, 36.7]), unit(c, parties[1], 2000, [36.41, 36.7])];
    const x = applyOp(s, admin, { kind: 'battle:simulate', sideA: [a], sideB: [b], seed: 1, force: true }, { simulate: simulateBattle }).data.battle;
    c.act('battle:apply', { id: x.id });
    const [done] = s.battles;
    s.battles = Array.from({ length: 49 }, (_, i) => ({ ...J(done), id: `b_dolu${String(i).padStart(6, '0')}`, createdAt: done.createdAt - 1000 * (50 - i) }));
  }

  const history = createHistory();
  let clock = 1e6;
  const tabOf = (me) => (me === admin ? 'sekmeAnahtari_v41birA1' : 'sekmeAnahtari_v41birB1');
  const mine = new Map(); // adim -> { me, side }
  const top = (me, side) => history.steps(s).filter((x) => mine.get(x) && mine.get(x).me === me && mine.get(x).side === side).at(-1);
  const full = (p) => filterStateFor(buildFullState(s), p);
  const views = new Map(who.map((p) => [p.id, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]));
  const byId = (l) => Object.fromEntries((Array.isArray(l) ? l : Object.values(l || {})).map((x) => [x.id || x.code, x]));
  const COLLS = ['items', 'govs', 'countries', 'layers'];
  const held = new Map(who.map((p) => { const f = full(p); return [p.id, { ...Object.fromEntries(COLLS.map((k) => [k, byId(f[k])])), session: f.session }]; }));
  const noRev = ({ rev: _r, ...x }) => x; // eslint-disable-line no-unused-vars
  const isState = (id) => s.items.some((x) => x.id === id && x.kind === 'state');
  const checkEvents = (at) => {
    if (s.settings.ties) assert.equal(JSON.stringify(normalizeTies(J(s.settings.ties))), JSON.stringify(s.settings.ties), `${at}: baglar ac-kaydet ayni`);
    for (const [id, g] of Object.entries(s.govs || {})) assert.ok(!g.currency || g.currency === 'USD' || s.settings.fx.rates[g.currency], `${at}: ${id} parasinin kuru yok`);
    const l = s.settings.crises;
    if (l === undefined) return;
    assert.deepEqual(l, normalizeCrises(l), `${at}: olay listesi`);
    for (const x of l) for (const id of x.targets) assert.ok(!id.startsWith('i_') || isState(id), `${at}: silinmis devlet hedefte ${id}`);
  };
  // Bilanco (SPEC-v44 1.6): yalniz uygulama, silme ve geri al degistirir; raporun listeden dusmesi toplami oynatmaz
  const tally = () => { const x = tallyReports(s.battles, { factions: s.factions }); return [x.rows.reduce((q, y) => q + (y.killed || 0) + (y.wounded || 0), 0), x.counted].join(); };
  const checkSums = (kind, at, was) => {
    if (!/^(battle:(apply|delete)|history:|snapshot:restore|faction:delete)/.test(kind)) assert.equal(tally(), was, `${at}: bilanco oynadi`);
    for (const p of pactsOf(s)) for (const id of p.visibility.allowedProfiles || []) assert.ok(s.profiles.some((x) => x.id === id), `${at}: anlasmada olu giris`);
    for (const g of Object.values(s.govs || {})) for (const id of (g.delegation || {}).profiles || []) assert.ok(s.profiles.some((x) => x.id === id), `${at}: delegasyonda olu giris`);
    const rows = agendaRows({ ...s, settings: s.settings });
    assert.equal(new Set(rows.map((x) => x.key)).size, rows.length, `${at}: yaklasan islerde yinelenen satir`);
  };
  // Ayni islem olaysiz ikizde: kurulan ve paylasilan kartlara olayin gecici payi yazilmaz
  const bare = (g) => ({ ...J(g), updatedAt: 0, loans: (g.loans || []).map(({ k: _k, ...l }) => l) }); // eslint-disable-line no-unused-vars
  const calmTwin = (op) => {
    const x = J(s);
    delete x.settings.crises;
    try { applyOp(x, x.profiles.find((p) => p.id === admin.id), op, {}); } catch (e) { assert.ok(e.expose, e.stack); return null; }
    return x;
  };
  // Motorun raporundan sonra cekilme onerisi (server/war-runner.js planRetreats yerine: kaybedenin ikonlari 12 km yana)
  const fight = () => {
    const retreat = { moves: [], stayed: [] };
    return { passHash: HASH, retreat, civil: realCivil(PLACES), simulate: (input) => {
      const rep = simulateBattle(input);
      const lost = rep.sides.find((x) => x.broken) || (input.mode !== 'strike' && rep.sides[1]);
      const moves = !lost ? [] : lost.units.map((u) => s.items.find((x) => x.id === u.itemId)).filter((x) => x && x.type === 'marker' && !x.economy)
        .map((x) => ({ itemId: x.id, from: x.geometry.coordinates, to: [Math.round((x.geometry.coordinates[0] + 0.14) * 1e6) / 1e6, x.geometry.coordinates[1]], km: 12.4 }));
      retreat.moves = moves;
      return rep;
    } };
  };
  const act = (kind, payload = {}, me = admin) => {
    const at = `tohum ${seed} ${kind}`;
    const twin = s.settings.crises && ['gov:setup', 'gov:share'].includes(kind) ? calmTwin({ kind, ...payload }) : null;
    const st0 = captureState(s);
    const before = captureHistory(s, st0);
    const was = JSON.stringify(content(s));
    const sums0 = tally();
    let res;
    try {
      res = applyOp(s, me, { kind, ...payload }, kind.startsWith('history:') ? { history: history.forTab(s, me, tabOf(me)) } : fight());
    } catch (e) {
      assert.ok(e.expose, `${at}: ${e.stack}`);
      assert.equal(JSON.stringify(content(s)), was, `${at}: reddedilen islem bir sey yazmaz`);
      stat.refused = (stat.refused || 0) + 1;
      stat.why[`${kind}: ${e.messageEn || e.message}`] = (stat.why[`${kind}: ${e.messageEn || e.message}`] || 0) + 1;
      return null;
    }
    checkSums(kind, at, sums0);
    if (res.readOnly) { assert.equal(JSON.stringify(content(s)), was, at); return res; }
    history.record(s, { profile: me, tab: tabOf(me), op: { kind, ...payload }, res, before, now: (clock += 5000) });
    for (const x of history.steps(s)) if (!mine.has(x)) mine.set(x, { me, side: 'undo' });
    stat[kind] = (stat[kind] || 0) + 1;
    finite(s.govs, at);
    if (!old) for (const [id, g] of Object.entries(s.govs)) assert.ok(!g.model || Number.isFinite(g.model.anc.army), `${at}: ${id} ordu tabani kayboldu`);
    if (twin) {
      // SPEC-v50: taban hep olaysiz tutarla bolunur ve toplanir: olayin payi (model.mix) disinda kart ikizle ayni, olay bitince iz kalmaz
      for (const id of Object.keys(s.govs)) {
        const [x, y] = [bare(s.govs[id]), bare(twin.govs[id])];
        for (const z of [x, y]) if (z.model) delete z.model.mix;
        same(x, y, `${at}: olaysiz ikiz ${id}`);
      }
      stat.twin = (stat.twin || 0) + 1;
    }
    checkEvents(at);
    const out = res.broad ? who.map(() => null) : computeViewerPatches(s, st0, res, who.map((p) => [live(p), views.get(p.id)]));
    who.forEach((p, i) => {
      const want = full(live(p));
      const [h, patch] = [held.get(p.id), out[i] || {}];
      const next = { session: want.session };
      for (const k of COLLS) next[k] = byId(want[k]);
      held.set(p.id, next);
      const text = JSON.stringify([patch, want], (k, v) => (k === 'remove' ? undefined : plainPacts(k, v)));
      assert.equal(leakOf(text), undefined, `${at} ${p.username}`);
      const seen = new Set(want.items.map((x) => x.id));
      for (const it of s.items) if (!seen.has(it.id)) assert.ok(!text.includes(it.id), `${at} ${p.username}: gormedigi ogenin kimligi ${it.title}`);
      // "Neden?" dokumu, kasa ve sarsinti yalniz ulkenin delegasyonuna (SPEC-v42 1.7)
      for (const g of Object.values(want.govs || {})) if (!inParties((s.govs[g.id] || {}).delegation, live(p))) for (const k of ['why', 'money', 'last', 'eff', 'ledger']) assert.equal(k in g, false, `${at} ${p.username}: ${g.id} ${k}`);
      // SPEC-v43 4.3: gizli bolumun kaynagi gitmez; SPEC-v44: gormedigi devletin ve baskasina yazilan anlasma, rakibin gizli gidisi
      for (const g of Object.values(want.govs || {})) {
        const card = s.govs[g.id] || {};
        if (inParties(card.delegation, live(p))) continue;
        const shut = new Set((card.secret || []).map((k) => (k === 'econ' ? /^(econ\.|[a-zA-Z]+$)/ : new RegExp(`^${k}\\.`))));
        for (const re of shut) for (const k of [...Object.keys((g.real || {}).f || {}), ...((g.real || {}).fill || [])]) assert.ok(!re.test(k), `${at} ${p.username}: ${g.id} gizli kaynak ${k}`);
        const own = trackOf(s, live(p), g.id);
        if (own && (card.secret || []).includes('econ')) for (const row of own.slice(1)) assert.equal(row.split(',').slice(1).join(''), '', `${at} ${p.username}: ${g.id} gizli gidis`);
      }
      for (const x of (want.session.settings.pacts || [])) {
        const raw = pactsOf(s).find((y) => y.id === x.id);
        assert.notEqual(raw.visibility.mode, 'admin', at);
        for (const id of stateSides(s, raw)) assert.ok(seen.has(id), `${at} ${p.username}: gormedigi devletin anlasmasi`);
      }
      if (res.broad || res.changed.profiles.has(p.id)) return; // sunucu tam durum yollar
      for (const k of COLLS) {
        const m = { ...h[k] };
        for (const x of (patch[k] && patch[k].upsert) || []) m[x.id || x.code] = x;
        for (const id of (patch[k] && patch[k].remove) || []) delete m[id];
        if (k !== 'layers' || patch.layers) same(m, next[k], `${at} ${p.username}: ${k}`);
      }
      same(noRev(patch.session && patch.session.settings ? patch.session : h.session), noRev(want.session), `${at} ${p.username}: oturum`);
    });
    return res;
  };
  const go = (dir, me) => {
    const step = top(me, dir);
    const [A, B] = dir === 'undo' ? ['after', 'before'] : ['before', 'after'];
    const cards = step ? step.ents.filter((e) => e.coll === 'govs').map((e) => ({ id: e.id, a: sizes(e[A]), b: sizes(e[B]), now: sizes((s.govs || {})[e.id]) })) : [];
    // kurulum ve gercek veriyi yenileme ulkeler arasinda para tasimaz: her kart kendi basina doner
    const debts = (step && step.kind !== 'gov:setup' ? step.ents : []).filter((e) => e.coll === 'govs').flatMap((e) => [e.before, e.after].flatMap((g) => ((g && g.loans) || []).map((l) => [e.id, l.lender]).filter(([, x]) => x && cards.some((q) => q.id === x))));
    const res = act(`history:${dir}`, {}, me);
    if (!step || !res || res.data.history.empty) return res;
    const h = res.data.history;
    stat.back = (stat.back || 0) + 1;
    if (h.skippedCount) stat.partial = (stat.partial || 0) + 1;
    if (h.dropped) { stat.dropped = (stat.dropped || 0) + 1; mine.delete(step); } else mine.set(step, { me, side: dir === 'undo' ? 'redo' : 'undo' });
    if (cards.length > 1 && (WHOLE.has(step.kind) || debts.length)) {
      // her kart ya adimin payini tam geri aldi ya hicbiri almadi; tarih adiminda birbirine borclu kartlar birlikte
      const pay = cards.map((x) => {
        const now = sizes((s.govs || {})[x.id]);
        return [0, 1].map((i) => (Math.abs((x.b[i] ?? 0) - (x.a[i] ?? 0)) <= 1 ? null : Math.abs((now[i] ?? 0) - (x.now[i] ?? 0) - ((x.b[i] ?? 0) - (x.a[i] ?? 0))) <= 1 + Math.abs(x.b[i] ?? 0) * 1e-9 ? 1 : now[i] === x.now[i] ? 0 : 2)).filter((v) => v !== null);
      });
      const at = (id) => pay[cards.findIndex((q) => q.id === id)];
      for (const did of WHOLE.has(step.kind) ? [pay.flat()] : debts.map(([a, b]) => [...at(a), ...at(b)])) assert.ok(new Set(did).size <= 1 && !did.includes(2), `tohum ${seed} ${dir} ${step.kind}: yarim ${JSON.stringify(cards)} ${JSON.stringify(pay)}`);
      stat.pairs = (stat.pairs || 0) + 1;
    }
    if (step.kind === 'session:update' && h.skippedCount && !h.dropped) stat.halfDate = (stat.halfDate || 0) + 1;
    return res;
  };

  const usd = (id, v) => conv(v, s.govs[id].currency, 'USD', s.settings.fx);
  const money = () => Object.keys(s.govs).reduce((n, id) => n + (usd(id, (s.govs[id].econ && s.govs[id].econ.budget) || 0) ?? 0), 0);
  const item = (id) => s.items.find((x) => x.id === id);
  const has = (id) => (((s.govs || {})[id] || {}).econ || {}).population > 0; // karti olmayan alana giden kisi kimsenin kartinda degildir
  const units = () => s.items.filter((x) => x.factionId && (x.forces || []).some((f) => f.count > 0));
  // n olay: her biri gecerli hedefle (devlet dahil); karti ya da bagli ekonomisi olmayan ulke de gelir
  const events = (n) => Array.from({ length: n }, () => {
    const k = one(CRISIS_KINDS);
    const pool = [...new Set([...Object.keys(s.govs), ...CARDS, ...owners.filter(isState)])];
    const all = k.scope === 'all' || (k.scope === 'any' && r() < 0.5);
    return { kind: k.key, size: 1 + int(3), targets: all ? [] : [...new Set([one(pool), ...(r() < 0.4 ? [one(pool)] : [])])] };
  });
  let n = 0;
  const moves = [
    [5, (me) => { // catisma: onizleme = uygulama, rapor = nufus farki
      const a = one(units()); const b = a && one(units().filter((x) => x.factionId !== a.factionId));
      if (!b) return;
      const sim = r() < 0.3 ? act('battle:strike', { shooters: [a.id], target: b.id, force: true }, me) : act('battle:simulate', { sideA: [a.id], sideB: [b.id], seed: int(1e6), force: true }, me);
      const id = sim && sim.data.battle.id;
      const retreat = one([undefined, true, true, false]);
      const p = id && act('battle:impact', { id, ...(retreat === undefined ? {} : { retreat }) }, me);
      if (!p) return;
      const [g0, off, n0, u0] = [{ ...s.govs }, r() < 0.2, people(s), upkeepIndex(s, partyCountryIndex(s), s.settings.fx)];
      const rep = act('battle:apply', { id, ...(off ? { impact: false } : {}), ...(retreat === undefined ? {} : { retreat }) }, me);
      if (!rep) return;
      if (rep.data.retreated) stat.retreated = (stat.retreated || 0) + 1;
      if (off) { // harita islenir, ulkeler oynamaz. Eski kartta yalniz butcede sayilan ordu kalan birlige iner, yoksa kayip gider kazanc yazardi (SPEC-v46 1, settleBudgeted)
        const u1 = upkeepIndex(s, partyCountryIndex(s), s.settings.fx);
        for (const id of Object.keys({ ...g0, ...s.govs })) {
          const [x, y] = [g0[id], s.govs[id]];
          const [p0, p1] = [u0, u1].map((u) => u.get(id) || NO_UPKEEP);
          if (x === y && p0.army === p1.army && p0.recruits === p1.recruits) continue;
          const [a0, a1] = [x, y].map((g) => (old && g.model && g.model.anc.up ? g.model.anc : {}));
          const bare = (g, anc) => (anc.up ? { ...g, model: { ...g.model, anc: { ...g.model.anc, army: 0, mil: 0 } } } : g);
          assert.deepEqual(bare(y, a1), bare(x, a0), `tohum ${seed}: islenmeyen catisma ${id}`);
          if (!a0.up || !Number.isFinite(a0.army)) continue; // v41 oncesi kart: taban ilk tarih ilerlemesinde yazilir
          assert.equal(a1.army, heldLeft(a0.army, p0.recruits, p1.recruits), `tohum ${seed}: butcede sayilan ordu ${id}`);
          assert.ok(Math.abs((a1.mil || 0) - heldLeft(a0.mil || 0, p0.army, p1.army)) <= 1 + Math.abs(a0.mil || 0) * 1e-9, `tohum ${seed}: butcede sayilan gider ${id}`);
        }
        return;
      }
      assert.deepEqual(rep.data.battle.impact || [], p.data.rows, `tohum ${seed}: onizleme`);
      // nufus, kalan kisiden cogunu kaybedemez
      const lost = (x) => Math.min((x.dead || 0) + (x.civilians || 0), ((g0[x.owner] || {}).econ || {}).population || 0);
      assert.equal(n0 - people(s), (rep.data.battle.impact || []).reduce((t, x) => t + lost(x), 0));
    }],
    [4, (me) => {
      const ids = units().filter(() => r() < 0.4).map((x) => x.id);
      if (!ids.length) return;
      const size = one(['p25', 'p50', 'full']);
      const plan = reinforcePlans(s, ids)[size];
      const g0 = { ...s.govs };
      // kasasi hic girilmemis ulkede bedel borca yazilir (SPEC-v46), kasa bos kalir
      const paid = (g, blank) => (blank ? -(g.model.raised || 0) : g.econ.budget ?? 0);
      if (act('unit:reinforce', { ids, size, stamp: plan.stamp }, me)) for (const p of plan.payers) {
        const [x, y] = [g0[p.owner], s.govs[p.owner]];
        assert.ok(Math.abs(paid(x, p.blank) - paid(y, p.blank) - p.cost) <= 1 + p.cost * 1e-9, `tohum ${seed}: takviye bedeli ${p.owner} ${p.cost}`);
        if (p.blank) assert.equal(y.econ.budget, x.econ.budget, `tohum ${seed}: bos kasa ${p.owner}`);
      }
    }],
    [3, (me) => { // birligi bol, birlestir
      const x = one(units());
      if (!x) return;
      if (r() < 0.6) act('unit:split', { id: x.id, rows: [{ count: 2 + int(2), mode: 'equal', pattern: '{ad} {n}' }], rest: 'main', keep: one(['command', 'first']), command: { level: 'army' }, spreadKm: 5, expect: unitStamp(x, s.layers.find((l) => l.id === x.layerId)) }, me);
    }],
    [8, (me) => { // ulke durumunun paylasimi: hemen ya da taslak
      const from = one(Object.keys(s.govs)); const into = one(owners.filter((x) => x !== from && (x !== st || item(st))));
      const own = s.items.filter((q) => q.economy && q.economy.owner === from && r() < 0.5).map((q) => q.id);
      const x = { from, into, share: one([0.013, 0.07, 0.4, 0.99]), items: own, ...(r() < 0.5 ? { shock: true } : {}) };
      const n0 = people(s);
      if (r() < 0.4) { const z = act('gov:share', x, me); if (z && z.data.shared && z.data.shared.length) assert.ok(!has(from) || !has(into) || Math.abs(people(s) - n0) <= 1, `tohum ${seed}: paylasimda nufus ${from} ${into} ${n0} ${people(s)}`); return; }
      const code = from === st ? into : from;
      const ov = s.countries[code];
      const g0 = JSON.stringify(s.govs);
      act('country:batch', { steps: [{ kind: 'country:update', code, patch: { pending: { geometry: sq(35, 33, 1 + r()), name: 'GIZLIAD', govShare: [...((ov && ov.pending && ov.pending.govShare) || []), { n: ++n, ...x }] }, ...(ov ? {} : { visibility: PUB, draftOnly: true }) } }] }, me);
      assert.equal(JSON.stringify(s.govs), g0, 'taslak karta yazmaz');
    }],
    [5, (me) => {
      const code = Object.keys(s.countries).find((k) => s.countries[k].pending);
      if (!code) return;
      const n0 = people(s);
      const whole = (s.countries[code].pending.govShare || []).every((x) => has(x.from) && has(x.into));
      if (!act('country:update', { code, patch: { pending: { ...s.countries[code].pending, name: 'Acik Ad' } } }, me) || !act('publish:linked', { entityKind: 'country', id: code, visibility: PUB }, me)) return;
      if (whole) assert.ok(Math.abs(people(s) - n0) <= 6, `tohum ${seed}: yayinda nufus ${n0} ${people(s)}`);
    }],
    [2, (me) => { // yeni devlet kendi kartiyla
      const from = one(Object.keys(s.govs));
      const hidden = r() < 0.5;
      const z = act('item:create', { item: { type: 'polygon', kind: 'state', layerId, title: hidden ? 'GIZLIYENI' : 'Yeni', geometry: sq(38, 34), visibility: hidden ? ADM : PUB } }, me);
      const id = z && z.data.item.id;
      const n0 = people(s);
      if (id && act('gov:share', { from, into: id, share: 0.2, born: true }, me)) { owners.push(id); assert.ok(Math.abs(people(s) - n0) <= 1); }
    }],
    [2, (me) => { const from = one(Object.keys(s.govs)); const into = one(Object.keys(s.govs).filter((x) => x !== from)); if (r() < 0.5 && into) act('gov:join', { from, into }, me); }],
    [5, (me) => { const a = one(owners); act('gov:tie', { a, b: one(owners.filter((x) => x !== a)), type: one(['sanction', 'trade']), on: r() < 0.75, both: r() < 0.3 }, me); }],
    [3, (me) => { const id = one(Object.keys(s.govs)); const rows = (s.govs[id].parties || []).map((p, i) => ({ i, name: p.name || '', inGov: r() < 0.5, support: int(50) })); act('gov:politics', { id, event: one(['election', 'fell']), rows }, me); }],
    [9, (me) => { // borc: iki kasanin toplami degismez
      const id = one(Object.keys(s.govs)); const lender = r() < 0.7 ? one(owners.filter((x) => x !== id)) : undefined;
      const loans = s.govs[id].loans || [];
      const k = loans.length && one(loans).k;
      const m0 = money();
      const pick = r();
      if (pick < 0.5 || !k) {
        const z = act('gov:loan', { id, action: r() < 0.8 ? 'take' : 'record', loan: { cur: one(['USD', 'EUR', 'TRY']), amount: 1e6 * (1 + int(5000)), rate: int(20), ...(r() < 0.5 ? { due: addM(s.settings.gameDate, 1 + int(6)) } : {}), ...(lender ? { lender } : { from: 'IMF' }) } }, me);
        if (z && lender && s.govs[lender] && !offMap(s, lender) && (s.balance || {}).economyImpact !== 0) assert.ok(Math.abs(money() - m0) <= 10 + Math.abs(m0) * 1e-9, `tohum ${seed}: borcta para ${m0} ${money()}`);
      } else if (pick < 0.75) act('gov:loan', { id, action: 'repay', k, ...(r() < 0.5 ? { amount: one(loans).amount / 3 } : {}) }, me);
      else if (pick < 0.9) act('gov:loan', { id, action: 'lender', k, lender: lender || null, from: 'Banka' }, me);
      else act('gov:loan', { id, action: 'remove', k }, me);
    }],
    [5, (me) => { // SPEC-v42: hazir olaylar
      const list = s.settings.crises;
      if (list && r() < 0.3) act('gov:crisis', { end: one(list).id }, me);
      else {
        const n0 = people(s);
        const z = act('gov:crisis', { start: events(1 + int(3)) }, me);
        // goc: toplam nufus yalniz yurt disina cikan kadar azalir
        if (z) assert.ok(Math.abs(n0 - people(s) - (z.data.moves || []).reduce((t, x) => t + (x.to ? 0 : x.n), 0)) < 1e-6, `tohum ${seed}: goc ${n0} ${people(s)} ${JSON.stringify(z.data.moves)}`);
      }
    }],
    [3, (me) => act('gov:update', { id: one(Object.keys(s.govs)), patch: { policy: { tax: int(5) - 2, spend: int(5) - 2 } } }, me)],
    [4, (me) => { const id = one(Object.keys(s.govs)); act('gov:update', { id, patch: one([{ notes: `not${int(99)}` }, { secret: one([[], ['econ'], ['ledger', 'relations']]) }, { welfare: { ...s.govs[id].welfare, stability: one(['none', 'low', 'moderate']) } }, { relations: [{ name: '', code: one(owners), score: int(10) }] }, { econ: { ...s.govs[id].econ, budget: int(1e9) } }]) }, me); }],
    [3, (me) => act('fx:update', one([{ shock: { code: one(CUR), pct: one([-40, -10, 20]) } }, { rates: { [one(CUR)]: one([1, 30, 900]) } }]), me)],
    [8, (me) => act('session:update', { patch: { settings: { gameDate: r() < 0.6 ? addDays(s.settings.gameDate, 1 + int(9)) : addM(s.settings.gameDate, 1 + int(2)) } } }, me)],
    [1, (me) => act('session:update', { patch: { settings: { gameDate: addDays(s.settings.gameDate, -int(20)) } }, ...(r() < 0.5 ? { fromHere: true } : {}) }, me)],
    [2, (me) => act('session:balance', { patch: { economyImpact: one([0, 0.5, 1, 1, 2]) } }, me)],
    [3, (me) => act('faction:update', { id: one(s.factions).id, patch: { country: one([null, '-', ...CARDS, st]) } }, me)],
    [2, (me) => { const [a, b] = [one(s.factions).id, one(s.factions).id]; if (a !== b) act('faction:relation', { a, b, relation: one(['hostile', 'ally', 'neutral']) }, me); }],
    [2, (me) => { const id = one(Object.keys(s.govs)); act('gov:model', { id, action: s.govs[id].model ? one(['off', 'rebase', 'rebase']) : 'on' }, me); }],
    [5, (me) => { const it = one(s.items); if (it) act('item:update', { id: it.id, patch: one([{ visibility: String(it.title).startsWith('GIZLI') ? ADM : one(VIS) }, ...(it.type === 'marker' ? [{ geometry: pt(36.05 + r(), 36.6 + r() * 0.3) }] : []), { notes: 'x' }]) }, me); }],
    [2, (me) => facility({ ...c, act: (k, p) => act(k, p, me) || { data: { item: {} } } }, one(['port', 'oil', 'unrest']), one(owners), [36.05 + r(), 36.6 + r() * 0.3], { effects: [{ section: 'welfare', key: 'portAccess', amount: one([-1, 1]) }] })],
    [1, (me) => { const it = one(s.items); if (it) act('item:delete', { id: it.id }, me); }],
    // SPEC-v42 2: toplu kurulum, kim oynuyor ve delegasyonu izleyen taraf girisleri
    [2, (me) => { if (Object.keys(s.govs).length > 4) act('gov:reset', { id: one(Object.keys(s.govs)) }, me); }],
    [4, (me) => { const list = [...owners, 'EGY', 'JOR'].filter((x) => !s.govs[x] && (x !== st || item(st)) && r() < 0.7); if (list.length) act('gov:setup', { list: [...new Set(list)].map((id) => ({ id, kind: one(['rich', 'middle', 'fragile']), size: one(['s', 'm', 'l']), ...(r() < 0.6 ? { party: one([...s.factions, ...who]).id } : {}) })) }, me); }],
    [4, (me) => act('gov:player', { id: one(Object.keys(s.govs)), party: one([null, ...s.factions.map((f) => f.id), ...who.map((p) => p.id)]) }, me)],
    [5, (me) => act('faction:update', { id: one(s.factions).id, patch: { links: { [one(['add', 'add', 'remove'])]: { profiles: [one(who).id] } } } }, me)],
    // uc kolun birbirine degdigi yerler: hazir paketle baslayan olay, kabineyle verilen delegasyon, haritadan kalkan ulke, birlikli ikon, kayit noktasi
    [3, (me) => { const z = (s.prepared || []).length && r() < 0.4 ? { id: one(s.prepared).id } : {}; act(z.id ? 'prepared:update' : 'prepared:save', { ...z, title: 'GIZLIPAKET', text: 'Haber', visibility: one([PUB, VIS[2]]), ...(r() < 0.85 ? { crises: events(1 + int(5)) } : { crises: null }) }, me); }],
    [3, (me) => {
      const p = (s.prepared || []).length && one(s.prepared);
      if (!p) return;
      if (r() < 0.15) { act('prepared:delete', { id: p.id }, me); return; }
      const z = act('prepared:publish', { id: p.id, ifUpdatedAt: r() < 0.9 ? p.updatedAt : 1 }, me);
      if (z && p.crises) assert.equal(z.data.crises.started.length + (z.data.crises.failed || []).length, p.crises.length, 'paketin her olayi ya basladi ya sayildi');
    }],
    [3, (me) => act('gov:update', { id: one(Object.keys(s.govs)), patch: { delegation: { profiles: who.filter(() => r() < 0.3).map((p) => p.id), groups: r() < 0.4 ? [cabinet] : [] } } }, me)],
    [2, (me) => act('profile:update', { id: one(who).id, patch: { groupIds: r() < 0.5 ? [cabinet] : [] } }, me)],
    [3, (me) => { const code = one([...CARDS, 'EGY', 'JOR']); const hidden = !(s.countries[code] && s.countries[code].hidden); act('country:update', { code, patch: { hidden, visibility: PUB } }, me); }],
    [3, (me) => { const hide = r() < 0.5; act('item:create', { item: { type: 'marker', layerId, title: hide ? 'GIZLIIKON' : 'Tank', icon: { key: 'zm:armor' }, geometry: pt(36.9 + r() * 0.3, 36.6 + r() * 0.3), factionId: one(s.factions).id, visibility: hide ? ADM : one(VIS) },
      unitType: { name: hide ? 'GIZLITUR' : 'Tank', category: 'tank', catalogId: hide ? 'k1' : 'k2' }, count: one([10, 30, 0, 100]) }, me); }],
    [1, (me) => { const l = s.items.filter((x) => x.kind === 'state'); if (l.length) act('item:delete', { id: one(l).id }, me); }],
    [1, (me) => { if (s.snapshots && s.snapshots.length && r() < 0.35) act('snapshot:restore', { id: one(s.snapshots).id }, me); else act('snapshot:create', { name: 'GIZLIKAYIT' }, me); }],
    // SPEC-v43: gercek veriyle kurulum, yenileme, bos alanlari doldurma
    [4, (me) => {
      const list = [...new Set([...CARDS, 'EGY', 'JOR', 'DEU'])].filter(() => r() < 0.3);
      if (list.length) act('gov:setup', { list: list.map((id) => ({ id, kind: 'real', ...(s.govs[id] ? one([{ refresh: true }, { fill: true }, { refresh: true, fill: true }, { fill: ['econ.budget', 'econ.gdp'] }]) : { fill: r() < 0.5 }), ...(r() < 0.3 ? { party: one([...s.factions, ...who]).id } : {}) })) }, me);
    }],
    // SPEC-v44 2.1: anlasma; gizli olanin metni kimseye gitmez
    [7, (me) => {
      const k = one(PACT_KINDS);
      const visibility = one([PUB, PUB, ADM, VIS[2], { mode: 'custom', allowedProfiles: [one(who).id], allowedGroups: [cabinet] }]);
      const side = () => (r() < 0.5 && s.factions.length ? one(s.factions).id : r() < 0.2 ? one(who).id : one(owners));
      const sides = [...new Set(Array.from({ length: k.aim ? 1 + int(2) : 2 + int(2) }, side))];
      act('pact:sign', { type: k.key, sides, ...(k.aim ? { targets: [side()] } : {}), visibility, text: visibility === PUB ? 'Metin' : 'GIZLIMETIN'.slice(visibility === ADM ? 0 : 5),
        ...(r() < 0.4 ? { end: addDays(s.settings.gameDate, 1 + int(60)) } : {}), ...(r() < 0.25 ? { apply: false } : {}) }, me);
    }],
    [4, (me) => {
      const p = pactsOf(s).length && one(pactsOf(s));
      if (!p) return;
      const z = r();
      if (z < 0.45) act('pact:end', { id: p.id, ...(r() < 0.2 ? { apply: false } : {}) }, me);
      else if (z < 0.6) act('pact:delete', { id: p.id }, me);
      else act('pact:update', { id: p.id, ...one([{ visibility: ADM, text: 'GIZLIMETIN' }, { visibility: PUB, text: 'Acik' }, { end: addDays(s.settings.gameDate, 1 + int(40)) }, { end: null }]) }, me);
    }],
    // SPEC-v44 2.2: hatirlatma ve varis, yalniz masa
    [6, (me) => {
      const it = one(units());
      const todo = agendaOf(s);
      const z = r();
      if (z < 0.2) act('agenda:add', { date: addDays(s.settings.gameDate, int(30)), text: 'GIZLIIS' }, me);
      else if (z < 0.55 && it) act('agenda:add', { date: addDays(s.settings.gameDate, int(12) - 3), itemId: it.id, to: { lng: 36.2 + r(), lat: 36.6 + r() * 0.3 } }, me);
      else if (todo.length && z < 0.9) { const x = one(todo); if (act('agenda:move', { id: x.id }, me) && x.itemId) assert.deepEqual(item(x.itemId).geometry.coordinates, x.to); }
      else if (todo.length) act('agenda:remove', { id: one(todo).id }, me);
    }],
    // SPEC-v44 1.1, 1.5: toplu bakim, ikmali kesik birlik, denge
    [6, (me) => {
      const ids = s.items.filter((x) => x.type === 'marker' && x.factionId && r() < 0.6).map((x) => x.id);
      if (ids.length) act(one(['item:repair', 'item:recover', 'item:resupply']), { ids }, me);
    }],
    [3, (me) => { const it = one(units()); if (it) act('item:update', { id: it.id, patch: { cutOff: r() < 0.7 } }, me); }],
    [1, (me) => act('session:balance', { patch: one([{ siegeDrain: one([0, 1, 1.5]) }, { repairDays: one([0, 5, 30]) }, { woundedReturn: one([0, 0.5, 1]) }]) }, me)],
    // SPEC-v44 1.7: numarali ad; ordu adi ve numara kaynagi delegeye gitmez
    [3, (me) => {
      const factionId = one(s.factions).id;
      const visibility = one(VIS);
      const auto = autoUnitName(s, { factionId, visibility, layerId, label: 'Zırhlı / Tank' });
      if (auto) act('item:create', { item: { type: 'marker', layerId, ...auto, icon: { key: 'zm:armor' }, geometry: pt(36.9 + r() * 0.3, 36.6 + r() * 0.3), factionId, visibility, forces: [{ typeId: 'u_tank', count: 5 + int(60) }, { typeId: 'u_piyade', count: 500 }] } }, me);
    }],
    // silinen taraf, giris, devlet karti. Giris anlasmanin gorunurlugunde ve delegasyondayken silinir; geri al ve kayit noktasi onu geri getirmez
    [3, (me) => {
      const temp = s.profiles.filter((p) => p.username.startsWith('gecici'));
      const p = temp.length && one(temp);
      if (!p) { act('profile:create', { username: `gecici${++n}`, password: 'Deneme-1234' }, me); return; }
      const z = r();
      if (z < 0.35) act('pact:sign', { type: 'resolution', sides: [], text: 'Metin', visibility: { mode: 'custom', allowedProfiles: [p.id, one(who).id], allowedGroups: [] } }, me);
      else if (z < 0.65) act('gov:update', { id: one(Object.keys(s.govs)), patch: { delegation: { profiles: [p.id, one(who).id], groups: [] } } }, me);
      else act('profile:delete', { id: p.id }, me);
    }],
    [1, (me) => { if (s.factions.length > 3) act('faction:delete', { id: one(s.factions).id }, me); }],
    [1, (me) => { const f = act('faction:create', { faction: { name: `GIZLITARAF_${int(99)}` } }, me); if (f) act('faction:update', { id: f.data.faction.id, patch: { country: one(owners) } }, me); }],
  ];
  const pool = moves.flatMap(([w, fn]) => Array(w).fill(fn));
  for (let i = 0; i < steps; i++) {
    const me = r() < 0.55 ? admin : admin2;
    if (r() < rest) { go(r() < 0.65 ? 'undo' : 'redo', me); continue; }
    const was = content(s);
    const t0 = top(me, 'undo');
    const len = history.steps(s).length;
    one(pool)(me);
    const added = history.steps(s).filter((x) => mine.get(x).me === me && mine.get(x).side === 'undo').length;
    if (top(me, 'undo') === t0 || !added || r() < 0.55) continue;
    // araya islem girmeden: geri al ve ileri al birebir (bir hamlenin birden cok adimi olabilir)
    const list = history.steps(s).filter((x) => mine.get(x).me === me && mine.get(x).side === 'undo');
    const k = t0 ? list.length - 1 - list.indexOf(t0) : list.length;
    if (k < 1 || (t0 && !list.includes(t0)) || len > 90) continue;
    const after = content(s);
    let clean = true;
    const names = list.slice(-k).map((x) => x.kind).join();
    for (let j = 0; j < k; j++) if (go('undo', me).data.history.skippedCount) clean = false;
    if (!clean) { stat.unclean[names] = (stat.unclean[names] || 0) + 1; }
    if (clean && !names.includes('battle:')) same(content(s), was, `tohum ${seed}/${i} ${names}: geri al birebir`);
    for (let j = 0; j < k; j++) go('redo', me);
    if (clean) { same(content(s), after, `tohum ${seed}/${i} ${names}: ileri al birebir`); stat.exact = (stat.exact || 0) + 1; }
  }
  // SPEC-v44 2.4: herkese acik kronoloji gizli metin, taraf adi ve devlet tasimaz
  for (const lang of ['tr', 'en']) {
    const open = JSON.stringify(collectChronicle(s, { scope: 'public', lang }), plainPacts);
    assert.equal(/.{0,80}GIZLI(?!TARAF).{0,40}/.exec(open)?.[0], undefined, `tohum ${seed}: acik kronoloji`);
    collectChronicle(s, { scope: 'all', lang });
  }
  const W = worldInputs(s);
  for (const id of Object.keys(s.govs || {})) {
    const { card, calc, money: m } = econView({ ...s.govs[id], id }, { fx: s.settings.fx, gameDate: s.settings.gameDate, world: W.of(id) });
    finite({ card, calc, m }, `tohum ${seed} ${id}`);
  }
  const file = JSON.stringify(s);
  const back = JSON.stringify(upgradeSession(JSON.parse(file), (m) => assert.fail(m)));
  same(JSON.parse(back), JSON.parse(file), `tohum ${seed}: ac-kaydet ayni`);
  for (const k of ['govs', 'settings']) order(JSON.parse(back)[k], JSON.parse(file)[k], `tohum ${seed}: anahtar sirasi ${k}`);
  return { s, admin, admin2, history, tabOf, st };
}

test('uc kolun islemleri karisik, iki masa: geri al ve ileri al, toplamlar, yamalar ve gizlilik', () => {
  const stat = { why: {}, unclean: {} };
  const fails = []; // genis kosu ilk hatada durmaz
  const runs = Array.from({ length: SEEDS }, (_, i) => [FIRST + i, STEPS]);
  for (const [seed, steps] of process.env.TOHUM ? runs : [...runs, ...FOUND]) {
    try { play(seed, steps, stat); } catch (e) { if (!process.env.TOHUM) throw e; fails.push(`tohum ${seed}: ${e.stack.slice(0, 900)}`); }
  }
  if (process.env.TOHUM) console.log(JSON.stringify(stat, null, 1));
  assert.deepEqual(fails, []);
  if (SEEDS > 1) assert.ok(stat.exact > 20 && stat.back > 60 && stat.pairs > 3, JSON.stringify(stat));
});

test('v41 kaydi: yedek, kayit noktasi, proje, sablon, oynatici ve gecmis dosyasi yollarindan gecer', () => {
  const stat = { why: {}, unclean: {} };
  for (let seed = 5000 + FIRST; seed < 5000 + FIRST + Math.ceil(SEEDS / 3); seed++) {
    const { s, admin, admin2, history, tabOf } = play(seed, 45, stat);
    const at = `tohum ${seed}`;
    const file = JSON.stringify(s);
    const open = () => upgradeSession(JSON.parse(file), (m) => assert.fail(m));
    const main = (x) => { const y = content(x); for (const b of y.battles) { delete b.roundsLog; delete b.replay; } y.balance = { ...y.balance }; return y; };
    const was = main(open());
    const desk = (x) => x.profiles.find((p) => p.id === admin.id);

    // proje dosyasi
    same(main(sessionFromProject({ ...JSON.parse(file), format: PROJECT_FORMAT, version: 1 })), was, `${at}: proje`);

    // kayit noktasi ve otomatik yedek: arada cok sey degisir
    const data = J(roundContent(s));
    for (const [kind, ctx] of [['snapshot:restore', null], ['backup:restore', { backup: { id: '20261216-101010-000', createdAt: 1, data } }]]) {
      const x = open();
      const act = (k, p, c = {}) => applyOp(x, desk(x), { kind: k, ...p }, c);
      const mess = (k, p) => { try { act(k, p); } catch (e) { assert.ok(e.expose, e.stack); } }; // ulke haritadan kalkmis ya da kartsiz olabilir
      let id = '20261216-101010-000';
      if (!ctx) { act('snapshot:create', { name: 'Once' }); id = x.snapshots.at(-1).id; }
      mess('session:update', { patch: { settings: { gameDate: addM(x.settings.gameDate, 3) } } });
      mess('gov:tie', { a: 'TUR', b: 'IRQ', type: 'sanction', both: true });
      mess('gov:join', { from: 'GRC', into: 'TUR' });
      mess('gov:update', { id: 'SYR', patch: { policy: { tax: 2, spend: -2 } } });
      mess('gov:crisis', { start: [{ kind: 'oil', size: 3, targets: [] }, { kind: 'exodus', size: 2, targets: ['SYR'] }, { kind: 'currency', size: 3, targets: ['TUR'] }] });
      mess('gov:setup', { list: ['EGY', 'JOR'].map((c) => ({ id: c, kind: 'middle', size: 'm' })) });
      mess('gov:player', { id: 'TUR', party: null });
      mess('faction:update', { id: x.factions[0].id, patch: { country: 'IRQ' } });
      act(kind, { id }, ctx || {});
      same(main(x), was, `${at}: ${kind}`);
    }

    // sablon: yeni komite acilir, ac-kaydet ayni, ilk ay islenir ve hicbir sayi bozulmaz
    const { doc } = templateFromSession(s);
    const fresh = sessionFromTemplate(J(doc), { name: 'Yeni', admin: makeProfile({ username: 'yeni', displayName: 'Yeni', role: 'admin', passHash: HASH }) });
    const text = JSON.stringify(fresh);
    for (const x of fresh.settings.crises || []) for (const id of x.targets) assert.ok(!id.startsWith('i') || fresh.items.some((q) => q.id === id), `${at}: sablonda hedef ${id}`);
    same(JSON.parse(JSON.stringify(upgradeSession(JSON.parse(text), (m) => assert.fail(m)))), JSON.parse(text), `${at}: sablon`);
    for (const d of ['2026-01-01', '2026-02-01']) applyOp(fresh, fresh.profiles[0], { kind: 'session:update', patch: { settings: { gameDate: d } } }, {});
    finite(fresh.govs, `${at} sablon`);

    // oynatici ve sunum
    const live = J(buildFullState(s));
    finite(composeRoundState(live, data).govs, `${at} oynatici`);
    const shown = JSON.stringify(publicRoundView(live, data));
    assert.equal(leakOf(shown), undefined, `${at}: sunum`);

    // gecmis dosyasi: sunucu yeniden acilinca ayni adimlar ayni sonucu verir
    const x = open();
    const saved = JSON.parse(history.dump(s).text);
    const loaded = createHistory({ load: () => saved, log: (m) => assert.fail(m) });
    for (let i = 0; i < 60; i++) {
      const [me, kind] = [i % 3 ? admin : admin2, i % 5 === 4 ? 'history:redo' : 'history:undo'];
      const run = (o, h) => applyOp(o, o.profiles.find((p) => p.id === me.id), { kind }, { history: h.forTab(o, me, tabOf(me)) }).data.history;
      const [a, b] = [run(s, history), run(x, loaded)];
      assert.deepEqual([b.empty, b.applied, b.skippedCount], [a.empty, a.applied, a.skippedCount], `${at}/${i}`);
      same(content(x), content(s), `${at}/${i}: dosyadan ${kind}`);
    }
  }
});

// ---------------------------------------------------------------- bulunanlar

// Iki masa; undo(me) o masanin son adimini geri alir
function desks(c) {
  const admin2 = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: HASH });
  c.s.profiles = [...c.s.profiles, admin2];
  const history = createHistory();
  let clock = 1e6;
  const tab = (me) => (me === admin2 ? 'sekmeAnahtari_v41birB2' : 'sekmeAnahtari_v41birA2');
  const act = (kind, payload = {}, me = c.admin) => {
    const before = captureHistory(c.s, captureState(c.s));
    const op = { kind, ...payload };
    const res = applyOp(c.s, me, op, { history: history.forTab(c.s, me, tab(me)) });
    history.record(c.s, { profile: me, tab: tab(me), op, res, before, now: (clock += 5000) });
    return res;
  };
  c.act = act;
  return { act, other: admin2, undo: (me) => act('history:undo', {}, me).data.history, redo: (me) => act('history:redo', {}, me).data.history };
}

test('alacakli ulkenin delege kopyasi, borcun parasinin kuru degisince ayni yamada yenilenir (bagli ekonomisi kapali alacakli da)', () => {
  const c = country('middle');
  country('middle', { id: 'SYR', c, cur: 'SYP', perUsd: 100 });
  c.act('gov:model', { id: 'SYR', action: 'off' });
  c.act('fx:update', { rates: { EUR: 0.8 } });
  c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'EUR', amount: 1e9, rate: 12, lender: 'SYR' } });
  const sy = delegate(c, 'sy');
  c.act('gov:update', { id: 'SYR', patch: { delegation: { profiles: [sy.id], groups: [] } } });
  for (const op of [{ shock: { code: 'EUR', pct: -20 } }, { rates: { SYP: 130 } }]) {
    const was = filterStateFor(buildFullState(c.s), sy).govs.SYR;
    const st = captureState(c.s);
    const res = applyOp(c.s, c.admin, { kind: 'fx:update', ...op }, {});
    const [p] = computeViewerPatches(c.s, st, res, [[sy, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]]);
    const now = filterStateFor(buildFullState(c.s), sy).govs.SYR;
    assert.notDeepEqual(J(now), J(was));
    same(J(p.govs.upsert.find((x) => x.id === 'SYR')), J(now), 'yama = taze durum');
  }
});

test('v46 oncesi kart: devletin adi degisince ya da devlet silinince baglanan taraf ordu gideri dogurmaz', () => {
  const c = country('middle');
  const f = army(c, '', 'Yeni Cumhuriyet');
  c.act('faction:update', { id: f, patch: { country: null } });
  unit(c, f, 300000);
  const layerId = c.s.layers[0].id;
  const id = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId, title: 'Ad', geometry: sq(37, 36.8) } }).data.item.id;
  country('middle', { c, id });
  for (const x of ['TUR', id]) legacy(c, x);
  const cost = (x) => c.view(x).money.parts.army || 0;
  assert.equal(cost(id), 0);
  c.act('item:update', { id, patch: { title: 'Yeni Cumhuriyet' } });
  assert.equal(c.s.govs[id].model.anc.army, 300000, 'ad eslesti: ordu tabana yazildi');
  assert.equal(cost(id), 0);
  // elle secilen devlet silinince ad eslesmesiyle ulkeye doner
  c.act('faction:update', { id: f, patch: { name: 'Türkiye', country: id } });
  c.act('item:delete', { id });
  assert.equal(c.s.govs.TUR.model.anc.army, 300000);
  assert.equal(cost('TUR'), 0);
  assert.equal('country' in c.s.factions[0], false);
});

test('devlet silinince tarafin elle secilen ulkesi ayni adimda kalkar; sunucu yeniden acilsa da geri al ikisini birlikte getirir', () => {
  const c = country('middle');
  const layerId = c.act('layer:create', { layer: { name: 'H' } }).data.layer.id;
  const id = c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId, title: 'Ad', geometry: sq(37, 36.8) } }).data.item.id;
  country('middle', { c, id });
  const f = army(c, id, 'Kol');
  const d = desks(c);
  const was = content(c.s);
  d.act('item:delete', { id });
  c.s.factions = upgradeSession(J(c.s), (m) => assert.fail(m)).factions;
  assert.equal(c.s.factions.find((x) => x.id === f).country, undefined);
  assert.equal(d.undo().skippedCount, 0);
  same(content(c.s), was);
});

const cash = (c) => Object.values(c.s.govs).reduce((n, g) => n + conv(g.econ.budget, g.currency, 'USD', c.s.settings.fx), 0);
function lending() {
  const c = country('middle');
  country('middle', { id: 'SYR', c, cur: 'USD' });
  c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 5e9, rate: 12, due: addM(c.s.settings.gameDate, 1), lender: 'SYR' } });
  return { c, d: desks(c) };
}

test('tarih geri alinirken alacaklinin karti bu arada degistiyse faiz ve anapara yarim donmez; oteki masanin yazdigi kalir', () => {
  const { c, d } = lending();
  const was = J(c.s.govs);
  const usd = cash(c);
  const date = c.s.settings.gameDate;
  d.act('session:update', { patch: { settings: { gameDate: addM(date, 2) } } });
  const after = J(c.s.govs);
  assert.equal(c.s.govs.TUR.loans, undefined, 'vadesi geldi');
  d.act('gov:update', { id: 'SYR', patch: { notes: 'oteki masa' } }, d.other);
  const h = d.undo();
  assert.deepEqual([h.dropped, h.skippedCount, c.s.settings.gameDate], [false, 0, date]);
  assert.ok(Math.abs(cash(c) - usd) < 10, `${usd} ${cash(c)}`);
  assert.equal(c.s.govs.SYR.notes, 'oteki masa');
  same({ ...J(c.s.govs.SYR), notes: undefined, updatedAt: 0 }, { ...was.SYR, updatedAt: 0 }, 'alacakli eski hali ve not');
  assert.deepEqual(J(c.s.govs.TUR), was.TUR);
  d.redo();
  same({ ...J(c.s.govs.SYR), notes: undefined, updatedAt: 0 }, { ...after.SYR, updatedAt: 0 });
  assert.equal(c.s.govs.SYR.notes, 'oteki masa');
});

test('tarih geri alinirken alacakli bu arada yeniden dengelendiyse hicbir ulke ve tarih donmez (SPEC-v44 BR-07); ikisi de soylenir', () => {
  const { c, d } = lending();
  country('middle', { id: 'GRC', c });
  d.act('session:update', { patch: { settings: { gameDate: addM(c.s.settings.gameDate, 2) } } });
  d.act('gov:model', { id: 'SYR', action: 'rebase' }, d.other);
  const date = c.s.settings.gameDate;
  const usd = J(c.s.govs);
  const h = d.undo();
  assert.deepEqual(h.skipped.map((x) => x.kind), ['govs', 'govs']);
  assert.deepEqual([J(c.s.govs.SYR), J(c.s.govs.TUR), J(c.s.govs.GRC)], [usd.SYR, usd.TUR, usd.GRC], 'yarim donmez');
  assert.equal(c.s.settings.gameDate, date);
});

test('v46 oncesi kart: tarafin ulkesi geri alinirken kart bu arada degistiyse (yeni kurallara acilsa da) ordu tabani yine kayar: bag kalkinca gider dogmaz', () => {
  const c = country('middle');
  const f = army(c, 'TUR', 'Kol');
  unit(c, f, 400000);
  country('middle', { id: 'SYR', c });
  for (const x of ['TUR', 'SYR']) legacy(c, x);
  const d = desks(c);
  const cost = (id) => c.view(id).money.parts.army || 0;
  d.act('faction:update', { id: f, patch: { country: 'SYR' } });
  assert.deepEqual([cost('TUR'), cost('SYR')], [0, 0]);
  d.act('session:update', { patch: { settings: { gameDate: addDays(c.s.settings.gameDate, 3) } } }, d.other);
  d.undo();
  assert.equal(c.s.factions.find((x) => x.id === f).country, 'TUR');
  assert.deepEqual(['TUR', 'SYR'].map((id) => c.s.govs[id].model.anc.army), [400000, 0]);
  assert.deepEqual([cost('TUR'), cost('SYR')], [0, 0]);
  // bag geri alinamiyorsa taban da kaymaz
  for (const x of ['TUR', 'SYR']) legacy(c, x);
  d.act('faction:update', { id: f, patch: { country: 'SYR' } });
  d.act('faction:update', { id: f, patch: { country: '-' } }, d.other);
  d.undo();
  assert.deepEqual([c.s.factions.find((x) => x.id === f).country, cost('TUR'), cost('SYR')], ['-', 0, 0]);
});

test('elle islenen ulkenin odedigi faiz geri alinirken alacaklida kalmaz', () => {
  const { c, d } = lending();
  c.s.govs = { ...c.s.govs, TUR: { ...c.s.govs.TUR, settledThrough: addDays(c.s.settings.gameDate, -20) } }; // geride kalmis kart
  const was = J(c.s.govs);
  d.act('gov:settle', { ids: ['TUR'], through: c.s.settings.gameDate });
  assert.ok(c.s.govs.SYR.econ.budget > was.SYR.econ.budget);
  d.act('gov:update', { id: 'SYR', patch: { notes: 'not' } }, d.other);
  assert.equal(d.undo().skippedCount, 0);
  assert.deepEqual([c.s.govs.SYR.econ.budget, c.s.govs.TUR.econ.budget, c.s.govs.SYR.notes], [was.SYR.econ.budget, was.TUR.econ.budget, 'not']);
});
