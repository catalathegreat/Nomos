// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. Olay surerken birlesme
// (docs/denetim/v50-2026-12-20/kol-d.md): ekranda gorulen toplam yerinde kalir, olay bitince olaysiz iki ulkenin toplami gorunur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, provinceGeom, union, minus, cross, box, borderOf, copy, PUB } from '../yardimcilar/v46-toprak-ortak.js';
import { conv } from '../../shared/fx.js';
import { normalizeGov, redactGov } from '../../shared/gov.js';
import { whySum, whyValue } from '../../shared/econ-link.js';
import { buildFullState } from '../../server/realtime.js';

const POOL = ['TUR', 'LBN', 'SAU', 'DEU', 'FRA', 'SYR', 'IRQ', 'GRC', 'NGA', 'JPN', 'USA', 'BRA'];
const KINDS = ['oil', 'food', 'epidemic', 'recession', 'strike', 'route', 'disaster', 'boom'];
const rng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hide = (code) => ({ kind: 'country:update', code, patch: { hidden: true, visibility: PUB } });
const join = (c, from, into) => c.act('country:batch', { steps: [hide(from), { kind: 'gov:join', from, into }] });
const start = (c, kind, targets = [], size = 3) => { c.act('gov:crisis', { start: [{ kind, size, targets: kind === 'recession' ? [] : targets }] }); return c.s.settings.crises.at(-1).id; };
const end = (c, id) => c.act('gov:crisis', { end: id });
const endAll = (c) => { for (const x of c.s.settings.crises || []) end(c, x.id); };
// Ekrandaki tutarlar, dolarla. Gelir gumrukle birlikte: gumruk payi birlesmede taban gelire katilir
function read(c, id) {
  const v = c.view(id);
  const usd = (x) => conv(x || 0, c.s.govs[id].currency, 'USD', c.s.settings.fx);
  const { parts } = v.money;
  return { people: v.card.econ.population || 0, gdp: usd(v.card.econ.gdp), cash: usd(v.card.econ.budget), debt: usd(v.calc.totalDebt), inc: usd(parts.inc + parts.tar), exp: usd(parts.exp) };
}
const total = (c, ...ids) => ids.map((id) => read(c, id)).reduce((a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + b[k]])));
// Kisi sayilari tam sayidir, para kartta yuvarlanir
const close = (a, b, msg, tol = 2e-6) => { for (const k of Object.keys(b)) assert.ok(Math.abs(a[k] - b[k]) <= Math.max(Math.abs(b[k]) * tol, 2), `${msg}: ${k} ${b[k]} -> ${a[k]} (%${((a[k] / b[k] - 1) * 100).toFixed(5)})`); };

test('olay yalniz birinde, ikisinde ya da her yerde: birlesince gorunen toplam ayni, olay bitince olaysiz toplam; buyuk + kucuk ve kucuk + buyuk', () => {
  for (const [from, into] of [['TUR', 'LBN'], ['LBN', 'TUR'], ['SAU', 'DEU']]) for (const kind of KINDS) for (const targets of kind === 'recession' ? [[]] : [[from], [into], [from, into]]) {
    const c = scene({ countries: [from, into], fill: true });
    const at = `${from} > ${into} ${kind} ${targets.join('+')}`;
    const was = total(c, from, into);
    const cash = was.cash;
    start(c, kind, targets);
    const want = total(c, from, into);
    if (kind !== 'disaster') was.cash = cash; else was.cash = want.cash; // afetin yardimi bir kez kasadan cikar
    const raw = copy(c.s.govs);
    join(c, from, into);
    close(read(c, into), want, at);
    const card = copy(c.s.govs[into]);
    assert.equal(JSON.stringify(normalizeGov(c.s.govs[into], into)), JSON.stringify(c.s.govs[into]), `${at}: acilista ayni`);
    for (const [k, r] of Object.entries(c.view(into).why)) if (k.startsWith('econ.') && typeof r.value === 'number') assert.ok(Math.abs(whySum(r) - whyValue(r)) <= Math.abs(r.value) * 1e-9 + 1e-6, `${at}: ${k} dokumu`);
    // geri al, yeniden birlestir
    c.undo();
    assert.deepEqual(copy(c.s.govs), raw, `${at}: geri al`);
    join(c, from, into);
    assert.deepEqual(copy(c.s.govs[into]).model, card.model, `${at}: yeniden`);
    endAll(c);
    close(read(c, into), was, `${at}: olay bitti`);
  }
});

test('rastgele: farkli siddette, ust uste ve biri erken biten olaylar, zincir birlesme, farkli para ve para krizi', () => {
  for (let seed = 1; seed <= (Number(process.env.TOHUM) || 12); seed++) {
    const r = rng(seed);
    const one = (l) => l[Math.floor(r() * l.length)];
    const ids = [...POOL].sort(() => r() - 0.5).slice(0, 2 + Math.floor(r() * 2));
    const c = scene({ countries: ids, fill: true });
    if (r() < 0.4) c.act('gov:crisis', { start: [{ kind: 'currency', size: 1 + Math.floor(r() * 3), targets: [ids[0]].filter((x) => x !== 'USA') }].filter((x) => x.targets.length).concat(r() < 0.5 || ids[0] === 'USA' ? [{ kind: 'aid', size: 2, targets: [ids[1]] }] : []) });
    const calm = total(c, ...ids);
    for (let i = 0, n = 1 + Math.floor(r() * 4); i < n; i++) start(c, one(KINDS.filter((k) => k !== 'disaster')), ids.filter(() => r() < 0.5).concat(one(ids)).filter((x, j, l) => l.indexOf(x) === j), 1 + Math.floor(r() * 3));
    const what = `tohum ${seed} ${ids} ${c.s.settings.crises.map((x) => `${x.kind}${x.size}:${x.targets}`).join(' ')}`;
    const want = total(c, ...ids);
    const into = ids[0];
    for (const from of ids.slice(1)) { join(c, from, into); }
    close(read(c, into), want, what);
    // biri erken biterse kalan olayin payi yerinde: iki ulke ayri dursaydi gorulecek toplamdan en cok binde uc
    const gone = c.s.settings.crises[0].id;
    end(c, gone);
    const twin = scene({ countries: ids, fill: true });
    twin.s.settings = { ...copy(c.s.settings) };
    const apart = total(twin, ...ids);
    const now = read(c, into);
    for (const k of ['gdp', 'inc', 'exp']) assert.ok(Math.abs(now[k] / apart[k] - 1) < 3e-3, `${what}: biri bitti ${k} ${now[k] / apart[k]}`);
    endAll(c);
    close(read(c, into), calm, `${what}: hepsi bitti`);
  }
});

test('taslak birlesme yayinda ayni toplami verir; tarih ilerleyince pay olayla birlikte soner, kayit karttan duser; ay ay ile toplu islem ayni', () => {
  for (const kind of ['strike', 'epidemic', 'oil']) {
    const run = (dates) => {
      const c = scene({ countries: ['TUR', 'LBN'], fill: true });
      start(c, kind, ['LBN']);
      const want = total(c, 'TUR', 'LBN');
      c.act('country:update', { code: 'TUR', patch: { pending: { hidden: true, govInto: 'LBN' }, visibility: PUB } });
      assert.equal(c.s.govs.LBN.model.mix, undefined);
      c.act('publish:linked', { entityKind: 'country', id: 'TUR', visibility: PUB });
      close(read(c, 'LBN'), want, `${kind} yayin`);
      const at = (c.s.govs.LBN.model.mix || []).length;
      assert.ok(at, kind);
      for (const gameDate of dates) c.act('session:update', { patch: { settings: { gameDate } } });
      return c;
    };
    const a = run(['2026-03-01']);
    const b = run(['2026-01-20', '2026-02-01', '2026-02-11', '2026-03-01']);
    close(read(b, 'LBN'), read(a, 'LBN'), `${kind} adim adim`, 1e-6);
    assert.ok(a.s.govs.LBN.model.mix.length);
    a.undo();
    b.act('session:update', { patch: { settings: { gameDate: '2030-03-01' } } });
    assert.equal(b.s.settings.crises, undefined);
    assert.equal(b.s.govs.LBN.model.mix, undefined, 'biten olayin kaydi durmaz');
  }
});

test('birlesmis ulkeden toprak ayrilinca, yeni devlet dogunca ve katilan ulke geri gelince toplam yerinde; olay bitince olaysiz toplam', () => {
  const east = cross(borderOf('TUR'), box(35.6, 34, 46, 43));
  const D = 'i_dogu00000001';
  for (const [from, into] of [['SYR', 'TUR'], ['TUR', 'SYR']]) for (const targets of [['TUR'], ['SYR'], ['TUR', 'SYR']]) for (const kind of ['strike', 'epidemic', 'route']) {
    const at = `${from} > ${into} ${kind} ${targets}`;
    const c = scene({ countries: ['TUR', 'SYR', 'GRC'], fill: true });
    const calm = total(c, 'TUR', 'SYR', 'GRC');
    const id = start(c, kind, targets);
    const was = [read(c, 'TUR'), read(c, 'SYR')];
    const want = total(c, 'TUR', 'SYR', 'GRC');
    const whole = union(borderOf('TUR'), borderOf('SYR'));
    c.act('country:batch', { steps: [{ kind: 'country:update', code: into, patch: { geometry: whole, visibility: PUB } }, hide(from), { kind: 'gov:join', from, into }] });
    close(total(c, into, 'GRC'), want, at);
    const merged = copy(c.s.govs);
    // il aktarma
    c.give(into, 'GRC', provinceGeom('TUR-2265'));
    close(total(c, into, 'GRC'), want, `${at}: il`, 1e-5);
    c.undo();
    // bolunme
    c.act('country:batch', { steps: [{ kind: 'item:create', item: { type: 'polygon', kind: 'state', layerId: c.layer, title: 'Dogu', geometry: east, visibility: PUB, id: D } }, { kind: 'country:update', code: into, patch: { geometry: minus(whole, east), visibility: PUB } }] });
    close(total(c, into, 'GRC', D), want, `${at}: devlet`, 1e-5);
    end(c, id);
    close(total(c, into, 'GRC', D), calm, `${at}: devlet, olay bitti`, 1e-5);
    c.undo();
    c.undo();
    assert.deepEqual(copy(c.s.govs), merged, `${at}: geri al`);
    // katilan ulke haritaya doner
    c.act('country:batch', { steps: [{ kind: 'country:update', code: into, patch: { geometry: borderOf(into), visibility: PUB } }, { kind: 'country:update', code: from, patch: { hidden: false } }] });
    const back = [read(c, 'TUR'), read(c, 'SYR')];
    for (const i of [0, 1]) for (const k of ['gdp', 'inc', 'exp', 'people']) assert.ok(Math.abs(back[i][k] / was[i][k] - 1) < 2e-3, `${at}: geri donen ${i} ${k} ${back[i][k] / was[i][k]}`);
    end(c, id);
    close(total(c, 'TUR', 'SYR', 'GRC'), calm, `${at}: geri dondu, olay bitti`, 1e-5);
  }
});

// Birlesmeden sonra ayni turden yeni olay: ikisi birlikte en cok 1 eder (crisisForces), katilan ulkeden kalan pay ustune binmez
test('birlesmeden sonra ayni turden yeni olay etkiyi iki kez islemez; hafif olay yalniz kalan yer kadar ekler; bitince onceki pay doner', () => {
  const near = (a, b, at, tol) => { for (const k of ['gdp', 'inc', 'exp']) assert.ok(Math.abs(a[k] / b[k] - 1) < tol, `${at}: ${k} ${a[k] / b[k]}`); };
  for (const [from, into] of [['TUR', 'LBN'], ['SAU', 'TUR'], ['TUR', 'SYR']]) for (const kind of ['oil', 'epidemic', 'strike', 'route', 'recession']) {
    const at = `${from} > ${into} ${kind}`;
    const [c, d] = [0, 1].map(() => scene({ countries: [from, into], fill: true }));
    start(c, kind, [from]);
    join(c, from, into);
    const one = read(c, into);
    join(d, from, into);
    const id = start(c, kind, [into]);
    start(d, kind, [into]);
    near(read(c, into), read(d, into), `${at}: agir olay tek basina ne yapiyorsa o`, 1e-6);
    end(c, id);
    near(read(c, into), one, `${at}: ikincisi bitti`, 1e-9);
  }
  // ikisi de ayni tepkiyi veren turde: hafif ikinci olay, ayri duran iki ulkedeki kadar ekler
  for (const kind of ['strike', 'oil']) {
    const [c, d] = [0, 1].map(() => scene({ countries: ['TUR', 'LBN'], fill: true }));
    for (const x of [c, d]) start(x, kind, ['TUR'], 2);
    join(c, 'TUR', 'LBN');
    start(c, kind, ['LBN'], 1);
    start(d, kind, ['TUR', 'LBN'], 1);
    near(read(c, 'LBN'), total(d, 'TUR', 'LBN'), `${kind}: hafif`, 1e-3);
  }
});

test('ayni turden dort olay ust uste: biri, sonra otekiler erken bitince de toplam ayri duran iki ulkeninki', () => {
  for (const kind of ['oil', 'route', 'epidemic', 'strike']) {
    const [c, d] = [0, 1].map(() => scene({ countries: ['TUR', 'LBN'], fill: true }));
    const ids = [c, d].map((x) => [['TUR'], ['TUR', 'LBN'], ['LBN'], ['TUR']].map((to, i) => start(x, kind, to, [3, 1, 2, 2][i])));
    join(c, 'TUR', 'LBN');
    for (const i of [0, 2, 1, 3]) {
      [c, d].forEach((x, n) => end(x, ids[n][i]));
      close(read(c, 'LBN'), total(d, 'TUR', 'LBN'), `${kind} ${i} bitti`, 1e-3);
    }
  }
});

test('olay surerken dogan devlet baska ulkeye katilinca olay bitmedigi surece pay onunla gider; butunuyle devlete katilan ulkeninki de', () => {
  const D = 'i_dogu00000001';
  const west = cross(borderOf('TUR'), box(25, 34, 35, 43));
  const born = { kind: 'item:create', item: { type: 'polygon', kind: 'state', title: 'Bati', geometry: west, visibility: PUB, id: D } };
  for (const kind of ['route', 'oil', 'epidemic']) for (const via of ['join', 'land', 'chain']) {
    const at = `${kind} ${via}`;
    const c = scene({ countries: ['TUR', 'SYR'], fill: true });
    const left = minus(borderOf('TUR'), west);
    const calm = total(c, 'TUR', 'SYR');
    const id = start(c, kind, ['TUR']);
    const want = total(c, 'TUR', 'SYR');
    c.act('country:batch', { steps: [{ ...born, item: { ...born.item, layerId: c.layer } }, { kind: 'country:update', code: 'TUR', patch: { geometry: left, visibility: PUB } }] });
    let live = ['TUR', 'SYR'];
    let land = west;
    if (via === 'chain') {
      land = borderOf('TUR');
      c.act('country:batch', { steps: [{ kind: 'item:update', id: D, patch: { geometry: land } }, hide('TUR'), { kind: 'gov:join', from: 'TUR', into: D }] });
      live = ['SYR'];
      close(total(c, D, 'SYR'), want, `${at}: ulke devlete`, 1e-5);
    }
    c.act('country:batch', { steps: [{ kind: 'country:update', code: 'SYR', patch: { geometry: union(borderOf('SYR'), land), visibility: PUB } }, ...(via === 'land' ? [] : [{ kind: 'gov:join', from: D, into: 'SYR' }]), { kind: 'item:delete', id: D }] });
    close(total(c, ...live), want, at, 1e-5);
    end(c, id);
    close(total(c, ...live), calm, `${at}: olay bitti`, 1e-5);
  }
});

test('olay bitirilir, tarih ilerler, bitis geri alinir: birlesik ulkenin payi doner; kayit olayin kendiliginden sonecegi gune dek durur', () => {
  const c = scene({ countries: ['TUR', 'LBN'], fill: true });
  const id = start(c, 'strike', ['TUR']);
  join(c, 'TUR', 'LBN');
  const { mix } = c.s.govs.LBN.model;
  const { crises } = c.s.settings;
  end(c, id);
  const date = (gameDate) => c.act('session:update', { patch: { settings: { gameDate } } });
  date('2026-01-20');
  assert.deepEqual(c.s.govs.LBN.model.mix, mix);
  const calm = read(c, 'LBN');
  c.s.settings = { ...c.s.settings, crises };
  const on = read(c, 'LBN');
  assert.ok(on.inc / calm.inc < 0.975, `pay islemiyor ${on.inc / calm.inc}`);
  delete c.s.settings.crises;
  date('2026-07-10');
  assert.ok(c.s.govs.LBN.model.mix);
  date(mix[0].till);
  assert.equal(c.s.govs.LBN.model.mix, undefined);
});

test('kalan ulkede masanin sabitledigi GSYIH olayla oynamaz: iki ulkenin olaysiz toplami olur; gelir, gider, kasa ve borc yerinde', () => {
  const c = scene({ countries: ['TUR', 'LBN'], fill: true });
  const calm = total(c, 'TUR', 'LBN');
  c.act('gov:model', { id: 'LBN', action: 'pin', key: 'econ.gdp' });
  start(c, 'route', ['TUR']);
  const want = total(c, 'TUR', 'LBN');
  join(c, 'TUR', 'LBN');
  close(read(c, 'LBN'), { ...want, gdp: calm.gdp }, 'sabit');
});

test('olay payi yalniz masada durur; bozuk kayit duser; olaysiz birlesmede alan hic yazilmaz', () => {
  const c = scene({ countries: ['TUR', 'SYR'], fill: true });
  const id = start(c, 'strike', ['TUR']);
  join(c, 'TUR', 'SYR');
  const card = c.s.govs.SYR;
  assert.equal(redactGov(card).model, undefined);
  const { mix } = card.model;
  assert.deepEqual(Object.keys(mix[0].on), [id]);
  const bad = normalizeGov({ ...card, model: { ...card.model, mix: [{ on: {}, inc: 1.1 }, { on: { [id]: 0 }, inc: 1.1 }, { on: { [id]: 1 }, inc: 99 }, { on: { '<b>': 1 }, inc: 1.1 }, null, 'x', ...mix] } }, 'SYR');
  assert.deepEqual(bad.model.mix, mix);
  assert.ok(!JSON.stringify(normalizeGov({ ...card, model: { ...card.model, mix: { a: 1 } } }, 'SYR')).includes('"mix"'));
  assert.equal(normalizeGov({ ...card, model: { ...card.model, mix: [{ on: { [id]: 1 } }] } }, 'SYR').model.mix, undefined, 'carpansiz kayit tek basina durmaz');
  assert.equal(normalizeGov({ ...card, model: { ...card.model, mix: [{ ...mix[0], till: 'x' }] } }, 'SYR').model.mix[0].till, undefined);
  const d = scene({ countries: ['TUR', 'SYR'], fill: true });
  join(d, 'TUR', 'SYR');
  assert.ok(!JSON.stringify(d.s.govs).includes('"mix"'));
  assert.ok(buildFullState(c.s).govs.SYR);
});

test('darbe girisimi, "Yeni denge" ve silinen devlet: darbede de toplam ayni; yeni denge olay payini tabana yazmaz; devletin yalniz kendi olayi onunla biter', () => {
  for (const [from, into] of [['TUR', 'LBN'], ['SAU', 'TUR']]) for (const targets of [[from], [into], [from, into]]) {
    const c = scene({ countries: [from, into], fill: true });
    c.act('gov:crisis', { start: [{ kind: 'coup', size: 3, targets }] });
    if (targets.length === 2) start(c, 'strike', [from]);
    const want = total(c, from, into);
    join(c, from, into);
    close(read(c, into), want, `darbe ${from} > ${into} ${targets}`);
  }
  const c = scene({ countries: ['TUR', 'SYR'], fill: true });
  const calm = total(c, 'TUR', 'SYR');
  start(c, 'strike', ['TUR']);
  start(c, 'oil', ['SYR'], 2);
  const want = total(c, 'TUR', 'SYR');
  join(c, 'TUR', 'SYR');
  c.act('gov:model', { id: 'SYR', action: 'rebase' });
  close(read(c, 'SYR'), want, 'yeni denge');
  endAll(c);
  close(read(c, 'SYR'), calm, 'yeni denge, olaylar bitti');
  // devlet: ikisine birden dokunan olayin payi kalir, yalniz devletinki onunla biter
  const D = 'i_dogu00000001';
  const east = cross(borderOf('TUR'), box(35.6, 34, 46, 43));
  for (const both of [true, false]) {
    const d = scene({ countries: ['TUR', 'SYR'], fill: true });
    d.act('country:batch', { steps: [{ kind: 'item:create', item: { type: 'polygon', kind: 'state', layerId: d.layer, title: 'Dogu', geometry: east, visibility: PUB, id: D } }, { kind: 'country:update', code: 'TUR', patch: { geometry: minus(borderOf('TUR'), east), visibility: PUB } }] });
    const still = total(d, 'SYR', D);
    start(d, 'strike', both ? [D, 'SYR'] : [D]);
    const now = total(d, 'SYR', D);
    d.act('country:batch', { steps: [{ kind: 'country:update', code: 'SYR', patch: { geometry: union(borderOf('SYR'), east), visibility: PUB } }, { kind: 'gov:join', from: D, into: 'SYR' }, { kind: 'item:delete', id: D }] });
    close(read(d, 'SYR'), both ? now : still, `devlet ${both}`, 1e-5);
  }
});

test('birlestirme penceresi suren olayi yazar; ulke penceresi katilan ulkeden kalan olayi da gosterir', async () => {
  const { setWorld, ui } = await import('../yardimcilar/v25-komutanlik-ortak.js');
  const { joinChoice } = await import('../../public/js/countries-joingov.js');
  const { crisisStrip } = await import('../../public/js/crisis-ui.js');
  const c = scene({ countries: ['TUR', 'LBN'], fill: true });
  const show = () => { const st = copy(buildFullState(c.s)); setWorld({ session: st.session, countries: st.countries, govs: st.govs, items: st.items, layers: st.layers }); return st; };
  const side = (id, name) => ({ kind: 'country', id, name });
  const ask = async () => (await joinChoice(side('TUR', 'Türkiye'), side('LBN', 'Lübnan'), { ui, state: show() })).node.textContent;
  const line = /Süren olayların etkisi Türkiye ülkesinde kendi payı kadar sürer, olay bitince kalkar\./;
  assert.doesNotMatch(await ask(), line);
  const id = start(c, 'strike', ['LBN']);
  assert.match(await ask(), line);
  assert.equal(crisisStrip('TUR'), null);
  join(c, 'LBN', 'TUR');
  show();
  assert.match(crisisStrip('TUR').textContent, /Büyük grev/);
  end(c, id);
  show();
  assert.equal(crisisStrip('TUR'), null);
});
