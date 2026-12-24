// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol P: tarih ilerletme ve delege gorunumu hizlandirmasinin esdegerlik
// senaryolari (test/v49-p-esdeger.test.js). Tohumdan uretilen komitede tarih, olay, kur, yaptirim, borc, birlik, geri al ve ileri al islemleri gercek
// sunucu yolundan gecer; her adimdan sonra kayit, islem yaniti ve izleyicilerin yama ile tam durumunun ozeti alinir. Iki surumun ozetleri ayni cikmali.
// base: modullerin koku (baska bir calisma agacini da kosturur). Butun sayilar komitenin kurgusudur.
import { createRequire, syncBuiltinESMExports } from 'node:module';

const crypto = createRequire(import.meta.url)('node:crypto');
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const PUB = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const ADM = { mode: 'admin', allowedProfiles: [], allowedGroups: [] };
const POOL = ['TUR', 'SYR', 'IRQ', 'GRC', 'DEU', 'FRA', 'RUS', 'UKR', 'EGY', 'ISR', 'IRN', 'SAU', 'USA', 'CHN', 'IND', 'PAK', 'JPN', 'KOR', 'PRK', 'BRA', 'ARG', 'ZAF', 'NGA', 'ETH', 'SOM', 'YEM',
  'AFG', 'LBN', 'JOR', 'LBY', 'DZA', 'ITA', 'ESP', 'GBR', 'POL', 'BLR', 'VEN', 'MMR', 'VNM', 'CUB', 'ARM', 'AZE', 'GEO', 'BGR', 'ROU', 'SRB', 'HUN', 'AUT', 'CHE', 'NLD', 'BEL', 'SDN', 'TCD', 'KEN', 'UGA', 'COD', 'AGO', 'MEX', 'CAN', 'AUS'];
const LV = ['none', 'inadequate', 'low', 'moderate', 'high', 'veryHigh'];
export const COUNTS = Object.freeze([1, 2, 3, 6, 12, 25, 60]);

export async function load(base = new URL('../', import.meta.url)) {
  const im = (p) => import(new URL(p, base).href);
  const [ops, realtime, undo, vis, econ, time, names] = await Promise.all(['server/ops.js', 'server/realtime.js', 'server/undo.js', 'shared/visibility.js', 'shared/econ-link.js', 'shared/econ-time.js', 'server/country-names.js'].map(im));
  names.loadCountryNames();
  return { ...ops, ...realtime, ...undo, ...vis, ...econ, ...time };
}

// mulberry32
export function rng(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const sha = (x) => crypto.createHash('sha1').update(x).digest('hex').slice(0, 16);
const addDays = (d, n) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

// Saat, rastgele sayi ve kimlikler tohumdan: iki surum ayni girdiyi alsin. Doner: eski haline getiren islev
function fixed(seed) {
  const was = [Date.now, Math.random, crypto.randomBytes, crypto.randomUUID, crypto.randomInt];
  const r = rng(seed ^ 0x5bd1e995);
  let now = 1_790_000_000_000;
  Date.now = () => (now += 7);
  Math.random = r;
  crypto.randomBytes = (n) => Buffer.from(Array.from({ length: n }, () => Math.floor(r() * 256)));
  crypto.randomUUID = () => { const h = crypto.randomBytes(16).toString('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20)}`; };
  Object.defineProperty(globalThis.crypto, 'getRandomValues', { configurable: true, value: (a) => { for (let i = 0; i < a.length; i++) a[i] = Math.floor(r() * 4294967296); return a; } });
  crypto.randomInt = (lo, hi) => (hi === undefined ? Math.floor(r() * lo) : lo + Math.floor(r() * (hi - lo)));
  syncBuiltinESMExports();
  return () => { [Date.now, Math.random, crypto.randomBytes, crypto.randomUUID, crypto.randomInt] = was; delete globalThis.crypto.getRandomValues; syncBuiltinESMExports(); };
}

// Bir tohumun senaryosu. Doner: { count, steps: [{ kind, sum }], done: basarili islem, refused: reddedilen }. dump(i, kind, text): ayrintili karsilastirma icin
export function play(m, seed, { count = COUNTS[seed % COUNTS.length], length = 14, dump = null } = {}) {
  const restore = fixed(seed);
  try {
    return run(m, seed, count, length, dump);
  } finally { restore(); }
}

function run(m, seed, count, length, dump) {
  const r = rng(seed);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const admin = m.makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  const s = m.newSessionData({ name: 'Esdeger', admin });
  const mk = (username, role = 'delegate') => m.makeProfile({ username, displayName: username, role, passHash: HASH });
  const who = [mk('heyet'), mk('oteki'), mk('basin', 'observer')];
  s.profiles.push(...who);
  const views = who.map(() => ({ rev: 0, palette: null, layers: null, commands: null, listOrder: null }));
  const history = m.createHistory();
  const tab = 'sekmeAnahtari_v49p01';
  let clock = 1_000_000;
  const steps = [];
  let [done, refused] = [0, 0];
  const push = (kind, parts) => {
    const text = JSON.stringify(parts);
    if (dump) dump(steps.length, kind, text);
    steps.push({ kind, sum: sha(text) });
  };
  const act = (kind, payload = {}) => {
    const st = m.captureState(s);
    const before = m.captureHistory(s, st);
    let res;
    try {
      res = m.applyOp(s, admin, { kind, ...payload }, kind.startsWith('history:') ? { history: history.forTab(s, admin, tab) } : {});
    } catch (e) {
      if (typeof e.messageEn !== 'string') throw e;
      refused++;
      push(kind, ['red', e.messageEn]);
      return null;
    }
    done++;
    history.record(s, { profile: admin, tab, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    const out = res.broad ? [] : m.computeViewerPatches(s, st, res, who.map((p, i) => [p, views[i]])).map((p) => [p, p && m.wirePatch(p)]);
    const full = m.buildFullState(s);
    push(kind, [s.govs, s.settings, res.data, [...res.changed.govs], out, who.map((p) => m.filterStateFor(full, p).govs)]);
    return res.data || {};
  };

  // kurulum: gercek ulke verisi, bir kismi doldurulmus; birkaci bozulur (GSYIH'siz, kasasiz, borclu, gizli, seyrek dereceli)
  const near = count > 1 && r() < 0.5; // iki komsu dusman: il isgali, goc, komsu talebi
  const ids = [...(near ? POOL.slice(0, 2) : []), ...POOL.slice(near ? 2 : 0).map((id) => [r(), id]).sort((a, b) => a[0] - b[0]).map((x) => x[1])].slice(0, count);
  const start = addDays('2026-01-01', Math.floor(r() * 400));
  act('session:update', { patch: { settings: { gameDate: start } } });
  act('layer:create', { layer: { name: 'Açık', visibility: PUB } });
  act('gov:setup', { list: ids.map((id) => ({ id, kind: 'real', fill: r() < 0.7 })) });
  const date = () => s.settings.gameDate;
  const cards = () => Object.keys(s.govs || {});
  const gov = (id) => (s.govs && s.govs[id]) || {}; // geri al kurulumu da kaldirabilir
  const loan = (id, lender = null) => act('gov:loan', { id, action: pick(['take', 'record']), loan: { cur: pick(['USD', 'EUR', gov(id).currency]) || 'USD', amount: Math.round(10 ** (6 + r() * 6)),
    rate: Math.round(r() * 150) / 10, ...(r() < 0.6 ? { due: addDays(date(), 1 + Math.floor(r() * 1500)) } : {}), ...(lender ? { lender } : {}) } });
  const tweak = (id) => {
    const g = gov(id);
    const econ = (o) => act('gov:update', { id, patch: { econ: { ...g.econ, ...o } } });
    return pick([
      () => act('gov:update', { id, set: { 'econ.gdp': null } }),
      () => act('gov:update', { id, set: { 'econ.budget': null } }),
      () => econ({ budget: -Math.round(r() * 5e11) }),
      () => econ({ inflation: Math.round(r() * 900) / 10 - 5, interestRate: Math.round(r() * 600) / 10 }),
      () => econ({ debt: Math.round(10 ** (9 + r() * 4)), debtLimit: Math.round(10 ** (9 + r() * 4)) }),
      () => econ({ popGrowth: Math.round(r() * 80) / 10 - 3, minWage: 1000, avgWage: 5000 }),
      () => act('gov:update', { id, patch: { welfare: { ...g.welfare, stability: pick(LV), corruption: pick(LV), literacy: Math.round(r() * 100), portAccess: pick(LV) } } }),
      () => act('gov:update', { id, patch: { health: { ...g.health, famineRisk: pick(LV), epidemicRisk: pick(LV), sanitation: pick(LV) } } }),
      () => act('gov:update', { id, patch: { secret: pick([['econ'], ['welfare'], ['ledger'], ['econ', 'ledger'], ['loans']]) } }),
      () => act('gov:update', { id, patch: { delegation: { profiles: [who[0].id], groups: [] } } }),
      () => act('gov:update', { id, patch: { policy: { tax: Math.floor(r() * 5) - 2, spend: Math.floor(r() * 5) - 2 } } }),
      () => act('gov:model', { id, action: pick(['rebase', 'off', 'on']) }),
    ])();
  };
  const party = new Map();
  const unit = (id) => {
    if (!s.unitTypes.length) {
      act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } });
    }
    if (!party.has(id)) {
      const f = act('faction:create', { faction: { name: `Taraf ${id}` } });
      party.set(id, f.faction.id);
      act('faction:update', { id: f.faction.id, patch: { country: id } });
    }
    const at = pick([[36.17, 36.2], [37.38, 37.06], [35.32, 37], [36.8, 35.1], [30.5, 50.4], [44.4, 33.3], [10, 50], [-60, -30]]);
    return act('item:create', { item: { type: 'marker', layerId: s.layers.at(-1).id, title: 'Birlik', geometry: { type: 'Point', coordinates: at }, factionId: party.get(id),
      forces: [{ typeId: s.unitTypes[0].id, count: Math.round(10 ** (3 + r() * 3)) }], visibility: pick([PUB, ADM]) } });
  };
  const facility = (id) => act('item:create', { item: { type: 'marker', layerId: s.layers[0].id, title: 'Tesis', geometry: { type: 'Point', coordinates: [35, 39] },
    economy: { kind: pick(['port', 'oil', 'factory', 'power']), owner: id, income: Math.round(10 ** (6 + r() * 5)), upkeep: 1e6 }, visibility: pick([PUB, ADM]) } });
  for (const id of ids) if (r() < 0.5) tweak(id);
  for (const id of ids) { const n = r() < 0.4 ? 1 + Math.floor(r() * 5) : 0; for (let i = 0; i < n; i++) loan(id, ids.length > 1 && r() < 0.4 ? pick(ids.filter((x) => x !== id)) : null); }
  if (ids.length > 1 && (near || r() < 0.4)) {
    const [a, b] = ids;
    unit(a);
    unit(b);
    if (party.size > 1) act('faction:relation', { a: party.get(a), b: party.get(b), relation: 'hostile' });
  }

  const go = (n) => act('session:update', { patch: { settings: { gameDate: addDays(date(), n) } } });
  const crisis = () => act('gov:crisis', { start: [pick([
    { kind: 'oil', size: 1 + Math.floor(r() * 3), targets: [] }, { kind: 'recession', size: 1 + Math.floor(r() * 3), targets: [] },
    ...['strike', 'coup', 'disaster', 'epidemic', 'currency', 'aid', 'drought'].map((kind) => ({ kind, size: 1 + Math.floor(r() * 3), targets: [pick(ids)] })),
  ])] });
  const moves = [
    [5, () => go(pick([1, 1, 9, 30, 31, 45, 92, 180]))],
    [2, () => go(pick([366, 800, 1830, 3660]))],
    [1, () => go(-Math.floor(r() * 90) - 1)],
    [1, () => act('session:update', { patch: { settings: { gameDate: addDays(date(), -20) } }, fromHere: true })],
    [2, crisis],
    [1, () => (s.settings.crises || []).length && act('gov:crisis', { end: pick(s.settings.crises).id })],
    [2, () => act('fx:update', { shock: { code: pick(cards().map((id) => gov(id).currency).filter((x) => x && x !== 'USD').concat('EUR')), pct: pick([-60, -35, -20, -5, 15]) } })],
    [1, () => act('fx:update', { rates: { [pick(['TRY', 'EUR', 'RUB'])]: Math.round(r() * 1e4) / 100 + 0.1 } })],
    [2, () => ids.length > 1 && act('gov:tie', { a: ids[0], b: pick(ids.slice(1)), type: pick(['sanction', 'trade']), on: r() < 0.8, both: r() < 0.5 })],
    [1, () => loan(pick(ids), ids.length > 1 && r() < 0.5 ? pick(ids.slice(1)) : null)],
    [1, () => tweak(pick(ids))],
    [1, () => unit(pick(ids))],
    [1, () => facility(pick(ids))],
    [1, () => act('gov:ease', { id: pick(ids) })],
    [2, () => act('history:undo')],
    [1, () => act('history:redo')],
  ];
  const bag = moves.flatMap(([n, fn]) => Array(n).fill(fn));
  for (let i = 0; i < length; i++) pick(bag)();
  go(pick([31, 400])); // her senaryo en az bir ay basi gecer
  act('history:undo');
  // tek karti sabit kurla isleyen yol (onizleme ve sinama): ayni kartlar, tek basina
  push('settleCard', cards().slice(0, 12).map((id) => m.settleCard(s.govs[id], { to: addDays(date(), 500), fx: s.settings.fx || null, state: s })));
  return { count, steps, done, refused };
}
