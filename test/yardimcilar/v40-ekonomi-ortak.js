// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v40 bolum 2 senaryolari: uc hazir profil (orta buyukluk),
// her degisiklik gercek applyOp ile. Testler (v40-ekonomi.test.js) ve dokum betigi ayni kurulumu kullanir:
//   node test/v40-ekonomi-ortak.js        butun olcutlerin tablosu (once / sonra karsilastirmasi icin)
// Butun rakamlar komitenin kurgusudur.
import './v25-komutanlik-ortak.js'; // sahte DOM (hazir profiller public/js/gov-model.js'te)
import { pathToFileURL } from 'node:url';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { econView } from '../../shared/econ-link.js';

export const M = await import('../../public/js/gov-model.js');
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
export const D = '2026-03-01';
export const KINDS = ['fragile', 'middle', 'rich'];
export const LV = ['none', 'inadequate', 'low', 'moderate', 'high', 'veryHigh'];
export const addM = (d, n) => { const [y, m, g] = d.split('-').map(Number); const t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-${String(g).padStart(2, '0')}`; };
export const addDays = (d, n) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

// Bos komite (oyun tarihi D). act: kriz masasi islemi.
export function scene(date = D) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  const s = newSessionData({ name: 'Ekonomi', admin });
  const act = (kind, payload = {}) => applyOp(s, admin, { kind, ...payload }, {});
  const setDate = (d) => act('session:update', { patch: { settings: { gameDate: d } } });
  setDate(date);
  const c = { s, admin, act, setDate,
    ctx: () => ({ fx: s.settings.fx, gameDate: s.settings.gameDate, state: s }),
    view: (id = 'TUR') => econView({ ...s.govs[id], id }, { fx: s.settings.fx, gameDate: s.settings.gameDate, state: s }),
    skip: (n) => setDate(addM(s.settings.gameDate, n)),
    put: (sec, o, id = 'TUR') => act('gov:update', { id, patch: { [sec]: { ...s.govs[id][sec], ...o } } }),
    top: (o, id = 'TUR') => act('gov:update', { id, patch: o }),
  };
  return c;
}
// Hazir profilden kurulan ulke (kurulum penceresinin yamasi): TRY, 1 $ = 40
export function country(kind, { tune = null, date = D, cur = 'TRY', perUsd = 40, id = 'TUR', c = scene(date) } = {}) {
  const patch = M.setupPatch({ kind, size: 'm', currency: cur, perUsd, tune });
  c.act('gov:update', { id, patch });
  if (cur !== 'USD' && c.s.settings.fx.rates[cur].perUsd !== perUsd) c.act('fx:update', { rates: { [cur]: perUsd } });
  return c;
}
// Okunan olculer
export function read(c, id = 'TUR') {
  const v = c.view(id);
  const e = v.card.econ;
  const price = c.s.govs[id].model ? c.s.govs[id].model.price : 1;
  return {
    g: e.gdpGrowth, pi: e.inflation, un: v.calc.unemploymentRate, net: (v.money.monthly / v.money.parts.inc) * 100, netAbs: v.money.monthly, inc: v.money.parts.inc,
    exp: v.money.parts.exp, int: v.money.parts.int, stab: LV.indexOf(v.card.welfare.stability), soc: LV.indexOf(v.card.welfare.socialServices), edu: LV.indexOf(v.card.welfare.education),
    debt: v.calc.debtRatio, total: v.calc.totalDebt, gdp: e.gdp, real: e.gdp / price, pop: e.population, lf: e.laborForce, budget: e.budget, months: e.budget / v.money.parts.inc,
    usd: v.calc.gdpPerCapitaUsd, realPc: e.gdp / price / e.population, due: v.calc.dueThisYear, fx: c.s.settings.fx && c.s.settings.fx.rates.TRY ? c.s.settings.fx.rates.TRY.perUsd : 1, exports: e.exports, imports: e.imports,
  };
}
// Kurulum -> degisiklik -> aylar. Doner: [0. ay, sonraki olcumler...]
export function course(kind, change, months, opts = {}) {
  const c = country(kind, opts);
  if (change) change(c);
  const out = [read(c)];
  let at = 0;
  for (const m of months) { c.skip(m - at); at = m; out.push(read(c)); }
  return out;
}
const econ = (c) => c.s.govs.TUR.econ;
export const SHOCKS = Object.freeze({
  sakin: null,
  'ithalat 0': (c) => c.put('econ', { imports: 0 }),
  'ihracat 0': (c) => c.put('econ', { exports: 0 }),
  'ikisi 0': (c) => c.put('econ', { imports: 0, exports: 0 }),
  abluka: (c) => { c.put('welfare', { portAccess: 'none' }); c.put('econ', { imports: econ(c).imports / 2, exports: econ(c).exports / 2 }); },
  'nufus -%50': (c) => c.put('econ', { population: 15e6 }),
  'nufus -%20': (c) => c.put('econ', { population: 24e6 }),
  'nufus -%5': (c) => c.put('econ', { population: 28.5e6 }),
  'nufus +%10': (c) => c.put('econ', { population: 33e6 }),
  'faiz 0': (c) => c.put('econ', { interestRate: 0 }),
  'faiz +20': (c) => c.put('econ', { interestRate: econ(c).interestRate + 20 }),
  'gumruk 100': (c) => c.put('econ', { tariff: 100 }),
  'gider yari': (c) => c.top({ baseExpense: c.s.govs.TUR.baseExpense / 2 }),
  'ucu birden': (c) => { c.put('econ', { interestRate: 0, tariff: 100 }); c.top({ baseExpense: c.s.govs.TUR.baseExpense / 2 }); },
  'kasa -100 ay': (c) => c.put('econ', { budget: -100 * c.s.govs.TUR.baseIncome }),
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '-');
  const short = (r) => `${f1(r.g)}/${f1(r.pi)}/${f1(r.un)} net ${f1(r.net)} ist ${r.stab} borc ${f1(r.debt)} kasa ${f1(r.months)}`;
  const only = process.argv[2] || '';
  if (!only || only === 'sok') for (const kind of KINDS) {
    console.log(`\n== ${kind} == (buyume/enflasyon/issizlik, net: gelirin %'si, ist: istikrar 0-5, kasa: aylik gelir)`);
    for (const [name, ch] of Object.entries(SHOCKS)) {
      const rows = course(kind, ch, [1, 6, 12, 24]);
      console.log(name.padEnd(13), ['0', '1', '6', '12', '24'].map((m, i) => `[${m}] ${short(rows[i])}`).join(' | '));
    }
  }
  if (!only || only === 'kur') {
    console.log('\n== kirilgan, kurulum enflasyonu == ($ kisi basi, gercek kisi basi yillik %, $ yillik %)');
    for (const pi of [25, 60, 150]) {
      const rows = course('fragile', null, [1, 6, 12, 24, 36, 60], { tune: { inflation: pi } });
      console.log(`%${pi}`.padEnd(6), rows.map((r, i) => { const y = [0, 1, 6, 12, 24, 36, 60][i] / 12; const per = (a, b) => (y ? f1(((a / b) ** (1 / y) - 1) * 100) : '-');
        return `[${y * 12}] $${Math.round(r.usd)} g${per(r.realPc, rows[0].realPc)} $${per(r.usd, rows[0].usd)} kur ${f1(r.fx)} net ${f1(r.net)} ist ${r.stab} borc ${f1(r.debt)} kasa ${f1(r.months)}`; }).join(' | '));
    }
  }
  if (!only || only === 'tavan') {
    console.log('\n== orta, yuksek enflasyon: gercek GSYIH (Mr) ve ekrandaki buyume ==');
    for (const pi of [100, 190, 250, 400]) {
      const rows = course('middle', (c) => { c.put('econ', { inflation: pi }); c.act('gov:model', { id: 'TUR', action: 'rebase' }); }, [12, 24]);
      console.log(`%${pi}`, rows.map((r) => `${f1(r.real / 1e9)} (g ${f1(r.g)})`).join(' -> '));
    }
  }
  if (!only || only === 'vade') {
    console.log('\n== orta, 60 Mr $ ==');
    for (const due of [addM(D, 6), undefined]) {
      const rows = course('middle', (c) => c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 60e9, rate: 5, ...(due ? { due } : {}) } }), [5, 6, 7, 12, 24, 36]);
      console.log(due || 'vadesiz', rows.map((r, i) => `[${[0, 5, 6, 7, 12, 24, 36][i]}] borc ${f1(r.debt)} net ${f1(r.net)} kasa ${f1(r.months)} ist ${r.stab} odenecek ${(r.due / 1e12).toFixed(2)} Tn`).join(' | '));
    }
  }
}
