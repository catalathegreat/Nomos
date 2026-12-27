// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 3.1 olcumu: 250 ulkeli komitede gidisin boyu, geri al adimi,
// yama ve sure. Markdown tablosu yazar; track bilmeyen bir surumde de calisir (onceki surumle karsilastirmak icin).
//   node test/v44-olcum.js [ulke sayisi]
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { loadCountryNames, COUNTRIES_GEOJSON } from '../../server/country-names.js';
import { viewOfGov, econContextFor } from '../../shared/visibility.js';

loadCountryNames();
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const addM = (d, n) => { const [y, m] = d.split('-').map(Number); const t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`; };
const D = '2026-01-01';
const data = Object.keys(JSON.parse(fs.readFileSync(new URL('../../public/data/ulke-verisi.json', import.meta.url), 'utf8')).ulkeler).filter((id) => id !== 'CHI' && id !== 'GIB');
const want = Number(process.argv[2]) || 250;

function build() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  const rival = makeProfile({ username: 'rakip', displayName: 'Rakip', role: 'delegate', passHash: HASH });
  const s = newSessionData({ name: 'Olcum', admin });
  s.profiles.push(rival);
  const history = createHistory({ log: (m) => console.log(m) });
  let clock = 1e6;
  const act = (kind, payload = {}) => {
    const before = captureHistory(s, captureState(s));
    const t0 = performance.now();
    const res = applyOp(s, admin, { kind, ...payload }, {});
    const ms = performance.now() - t0;
    const rec = history.record(s, { profile: admin, tab: 'olcumSekmesi_v44', op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return { ms, rec, bytes: (history.steps(s).at(-1) || {}).bytes || 0 };
  };
  const setDate = (d) => act('session:update', { patch: { settings: { gameDate: d } } });
  setDate(D);
  const extra = JSON.parse(fs.readFileSync(COUNTRIES_GEOJSON, 'utf8')).features.map((f) => f.id).filter((id) => /^[A-Z]{3}$/.test(id));
  const ids = [...data, ...extra.filter((x) => !data.includes(x))];
  for (let i = 0; i < Math.min(want, ids.length); i += 50) {
    for (const part of [ids.slice(i, Math.min(i + 50, want))]) {
      try { act('gov:setup', { list: part.map((id) => (data.includes(id) ? { id, kind: 'real' } : { id, kind: 'middle', size: 's' })) }); } catch (e) { console.log('kurulum', part[0], e.message); }
    }
  }
  return { s, admin, rival, act, setDate, history };
}
const sizeOf = (s) => {
  let track = 0;
  let cards = 0;
  for (const g of Object.values(s.govs)) { track += g.track ? Buffer.byteLength(JSON.stringify(g.track)) : 0; cards += Buffer.byteLength(JSON.stringify(g)); }
  return { track, cards, max: Math.max(...Object.values(s.govs).map((g) => Buffer.byteLength(JSON.stringify(g)))) };
};
const views = (s, who) => { const ctx = econContextFor(s, who); return Object.values(s.govs).reduce((n, g) => n + Buffer.byteLength(JSON.stringify(viewOfGov(who, g, ctx))), 0); };

const a = build();
console.log(`${Object.keys(a.s.govs).length} ülke`);
console.log('| Ay | Kartlar | Gidiş | En büyük kart | Adım süresi | Geri al adımı | Delegenin gördüğü kartlar |\n| --- | --- | --- | --- | --- | --- | --- |');
for (let m = 1; m <= 73; m++) {
  const r = a.setDate(addM(D, m));
  if (![1, 12, 59, 60, 70, 71, 72, 73].includes(m)) continue;
  const z = sizeOf(a.s);
  console.log(`| ${m} | ${kb(z.cards)} | ${kb(z.track)} | ${(z.max / 1024).toFixed(1)} KB | ${r.ms.toFixed(0)} ms | ${r.rec && r.rec.tooBig ? 'SIĞMADI' : kb(r.bytes)} | ${kb(views(a.s, a.rival))} |`);
}
for (const n of [1, 12, 60, 120]) {
  const b = build();
  const r = b.setDate(addM(D, n));
  const z = sizeOf(b.s);
  console.log(`tek adımda ${n} ay: ${r.ms.toFixed(0)} ms, geri al adımı ${r.rec && r.rec.tooBig ? 'SIĞMADI' : kb(r.bytes)}, gidiş ${kb(z.track)}`);
}
