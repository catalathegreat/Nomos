// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. v49 kol k1 sinamalarinin ortak sahnesi:
// il aktarma penceresinin bolumu, planin kendisi ve gercek sunucu islemleri birlikte (v48-r3-taslak ile ayni yol).
import { before } from 'node:test';
import assert from 'node:assert/strict';
import { ctx, field, setWorld, map, ui } from './v25-komutanlik-ortak.js';
import { fire } from './v18-panel-sahte-dom.js';
import { scene, provinceGeom, union, minus, copy, PUB } from './v46-toprak-ortak.js';
import { buildFullState } from '../../server/realtime.js';
import { conv } from '../../shared/fx.js';

const PT = await import('../../public/js/province-transfer-ui.js');
const CS = await import('../../public/js/countries-share.js');
globalThis.requestAnimationFrame ??= (fn) => { fn(); return 0; };
let core;
before(async () => {
  setWorld();
  (await import('../../public/js/render.js')).initRender(ctx());
  (await import('../../public/js/draw.js')).initDraw(ctx());
  core = await import('../../public/js/countries-core.js');
  try { core.initCountries({ ...ctx(), map }); } catch { /* L.canvas sahnede yok */ }
});

export const [HATAY, ANTEP, URFA] = ['TUR-2289', 'TUR-3016', 'TUR-3017'];
export const drawn = (c, id) => { const p = (c.s.countries[id] || {}).pending; return (p && p.geometry) || c.border(id); };
// Masanin il aktarma penceresindeki adimi. set(bolum): kaydirici ya da kutu; whole: ulkenin butun illeri
export async function transfer(c, codes, from, into, set = null, { whole = false } = {}) {
  const st = copy(buildFullState(c.s));
  setWorld({ session: st.session, countries: st.countries, govs: st.govs, items: st.items, layers: st.layers });
  core.ctx.op = async (kind, payload) => c.act(kind, payload).data;
  const piece = whole ? c.border(from) : codes.map(provinceGeom).reduce((a, b) => union(a, b));
  const p = CS.sharePanel({ ui });
  const side = (id) => ({ kind: 'country', id, name: id, geom: drawn(c, id) });
  await p.set({ givers: [{ side: side(from), piece, provinces: codes, whole }], into: side(into), newName: '' });
  if (set) set(p);
  const res = { ok: true, area: 1, receiverGeom: union(drawn(c, into), piece), moved: codes, givers: [{ key: `country:${from}`, geom: whole ? null : minus(drawn(c, from), piece), whole, area: 1 }] };
  const b = await PT.buildProvincePlan(codes, `country:${into}`, res, '', p.value());
  c.act('country:batch', { steps: copy(b.plan.steps), title: b.title, titleEn: b.titleEn });
  return into;
}
export const publish = (c, id) => c.act('publish:linked', { entityKind: 'country', id, visibility: PUB });
export const usd = (c, id, v) => conv(v || 0, c.s.govs[id].currency, 'USD', c.s.settings.fx);
// Butun kartlarin toplami, dolarla (ekrandaki degerler)
export function sums(c) {
  const out = { people: 0, gdp: 0, cash: 0, debt: 0, inc: 0 };
  for (const id of Object.keys(c.s.govs)) {
    const v = c.view(id);
    out.people += v.card.econ.population || 0;
    out.gdp += usd(c, id, v.card.econ.gdp);
    out.cash += usd(c, id, v.card.econ.budget);
    out.debt += usd(c, id, v.calc.totalDebt);
    out.inc += usd(c, id, v.money.parts.inc);
  }
  return out;
}
export const off = (p) => { const x = field(p.node, 'share.on'); x.checked = false; fire(x, 'change'); };
export const slide = (v) => (p) => { const x = field(p.node, 'share.part'); x.value = String(v); fire(x, 'input'); };
export const close = (now, was, msg, tol = 1e-9) => { for (const [k, v] of Object.entries(was)) assert.ok(Math.abs(now[k] - v) <= Math.abs(v) * tol, `${msg}: ${k} ${v} ${now[k]} (${((now[k] / v - 1) * 100).toFixed(4)}%)`); };
// Kasasi ve borcu dolu uc ulke; Turkiye'nin bir borcu disariya, biri Irak'a
export function desk(o = {}) {
  const c = scene({ fill: true, ...o });
  c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 4e9, rate: 6, from: 'IMF' } });
  c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 2e9, rate: 6, lender: 'IRQ' } });
  return c;
}
export const cards = (c) => JSON.stringify(c.s.govs);
export const hide = (code, hidden = true) => (c) => c.act('country:update', { code, patch: { hidden, visibility: PUB } });
