// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. Toprak taslagi beklerken ulke
// haritadan kaldirilirsa, eski taslagin ustune ikinci aktarma ve taslaktan sonra konan yaptirim (docs/denetim/v49-2026-12-19/kol-k1.md 1-3, 8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scene, sizes } from '../yardimcilar/v46-toprak-ortak.js';
import { transfer, publish, sums, off, slide, close, desk, cards, hide, HATAY, ANTEP } from '../yardimcilar/v49-k1-ortak.js';

const show = (code) => hide(code, false);
const same = (a, b, msg, tol = 1e-6) => { for (const [k, v] of Object.entries(a)) assert.ok(v === b[k] || Math.abs(b[k] - v) <= Math.abs(v) * tol + 1, `${msg}: ${k} ${v} ${b[k]}`); };

test('alan ulke yayindan once haritadan kalkarsa nufus, GSYIH, kasa ve borc toplami tutar; sonuc once yayinlayip sonra kaldirmakla ayni; donuste ve geri alista da', async () => {
  const c = desk();
  const was = sums(c);
  const into = await transfer(c, [HATAY], 'TUR', 'SYR');
  hide('SYR')(c);
  const raw = cards(c);
  const r = publish(c, into);
  close(sums(c), was, 'yayin', 1e-6);
  assert.ok(r.data.shared.some((x) => x.from === 'TUR' && x.into === 'SYR' && x.population > 1e6));
  const d = desk();
  publish(d, await transfer(d, [HATAY], 'TUR', 'SYR'));
  hide('SYR')(d);
  for (const id of ['TUR', 'SYR']) same(sizes(d, id), sizes(c, id), `once yayin ${id}`);
  assert.deepEqual(c.s.govs.SYR.land, d.s.govs.SYR.land);
  const left = cards(c);
  show('SYR')(c);
  close(sums(c), was, 'donus', 1e-6);
  show('SYR')(d);
  for (const id of ['TUR', 'SYR']) same(sizes(d, id), sizes(c, id), `donus ${id}`);
  c.undo();
  assert.equal(cards(c), left);
  c.undo();
  assert.equal(cards(c), raw);
});

test('veren ulke yayindan once haritadan kalkarsa masanin kaydiricisi ve kapattigi kutu uygulanir; kaydirilmayan pay haritadan', async () => {
  for (const [name, set] of [['kaydirici', slide(60)], ['kutu', off], ['haritadan', null]]) {
    const [c, d] = [desk(), desk()];
    const was = sums(c);
    const people = c.people('SYR');
    const a = await transfer(c, [HATAY], 'TUR', 'SYR', set);
    hide('TUR')(c);
    publish(c, a);
    publish(d, await transfer(d, [HATAY], 'TUR', 'SYR', set));
    hide('TUR')(d);
    for (const id of ['TUR', 'SYR']) same(sizes(d, id), sizes(c, id), `${name} ${id}`);
    if (name === 'kutu') assert.equal(c.people('SYR'), people);
    if (name === 'kaydirici') assert.ok(c.people('SYR') - people > 2e7, `${c.people('SYR') - people}`);
    close(sums(c), was, name, 1e-6);
    for (const x of [c, d]) show('TUR')(x);
    close(sums(c), was, `${name} donus`, 1e-6);
    for (const id of ['TUR', 'SYR']) same(sizes(d, id), sizes(c, id), `${name} donus ${id}`);
  }
});

const oldShare = (share) => (c) => c.act('country:update', { code: 'TUR', patch: { pending: { ...c.s.countries.TUR.pending, govShare: [{ n: 1, from: 'TUR', into: 'SYR', share }] } } });

test('payi yazili eski taslagin ustune ikinci il: ilk il yazili payiyla, ikincisi haritadan gecer; kaydirilan ikinci il de; tek baska duzenleme payi bozmaz', async () => {
  const gain = async (steps) => {
    const c = desk();
    const [was, syr, tur] = [sums(c), c.people('SYR'), c.people('TUR')];
    let into;
    for (const x of steps) { if (typeof x === 'function') x(c); else into = await transfer(c, ...x); }
    const raw = cards(c);
    publish(c, into);
    close(sums(c), was, 'toplam', 1e-6);
    const out = (c.people('SYR') - syr) / tur;
    c.undo();
    assert.equal(cards(c), raw);
    return { c, out };
  };
  const [old, second] = [0.2, (await gain([[[ANTEP], 'TUR', 'SYR']])).out];
  assert.ok(second > 0.015);
  const first = await gain([[[HATAY], 'TUR', 'SYR'], oldShare(old)]);
  assert.ok(Math.abs(first.out - old) < 1e-6, `${first.out}`);
  const both = await gain([[[HATAY], 'TUR', 'SYR'], oldShare(old), [[ANTEP], 'TUR', 'SYR']]);
  assert.ok(Math.abs(both.out - old - second) < 2e-4, `${both.out} ${old + second}`);
  const slid = await gain([[[HATAY], 'TUR', 'SYR'], oldShare(old), [[ANTEP], 'TUR', 'SYR', slide(60)]]);
  const alone = await gain([[[ANTEP], 'TUR', 'SYR', slide(60)]]);
  assert.ok(Math.abs(slid.out - old - alone.out) < 2e-4, `${slid.out} ${old + alone.out}`);
  // ilk taslagi geri alan Ctrl+Z eski payi oldugu gibi getirir; sinira dokunmayan duzenleme payi cevirmez
  const c = desk();
  await transfer(c, [HATAY], 'TUR', 'SYR');
  oldShare(old)(c);
  const kept = JSON.stringify(c.s.countries.TUR.pending);
  c.act('country:update', { code: 'TUR', patch: { note: 'x' } });
  assert.equal(JSON.stringify(c.s.countries.TUR.pending.govShare), JSON.stringify(JSON.parse(kept).govShare));
  await transfer(c, [ANTEP], 'TUR', 'SYR');
  assert.ok(c.s.countries.TUR.pending.govShare.every((x) => x.share === undefined));
  c.undo();
  assert.equal(JSON.stringify(c.s.countries.TUR.pending), kept);
});

test('hic ulke durumu olmayan komite: taslaktan sonra konan yaptirim da yayinda yeni sahibine gecer; kart dogmaz; geri al ikisini dondurur', async () => {
  const codes = (await import('../../public/js/province-transfer-ui.js')) && JSON.parse((await import('node:fs')).readFileSync(new URL('../../public/data/admin1/LBN.json', import.meta.url), 'utf8')).features.map((f) => f.id);
  for (const late of [false, true]) {
    const c = scene({ countries: [] });
    const tie = () => c.act('gov:tie', { a: 'LBN', b: 'IRN', type: 'sanction' });
    if (!late) tie();
    const into = await transfer(c, codes, 'LBN', 'SYR', null, { whole: true });
    if (late) tie();
    const before = JSON.stringify(c.s.settings.ties);
    publish(c, into);
    assert.ok((c.s.settings.ties || []).some((x) => x.kind === 'sanction' && [x.a, x.b].includes('SYR') && [x.a, x.b].includes('IRN')), `${late} ${JSON.stringify(c.s.settings.ties)}`);
    assert.equal(Object.keys(c.s.govs || {}).length, 0);
    c.undo();
    assert.equal(JSON.stringify(c.s.settings.ties), before);
  }
});

const SEEDS = Number(process.env.TOHUM) || 8; // genis kosu: TOHUM=40
const rng = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const prov = { TUR: ['TUR-2289', 'TUR-3016', 'TUR-3017', 'TUR-2265'], SYR: ['SYR-137'], IRQ: [] };
test('rastgele: il aktarma, kaydirici, kapali kutu, gizleme, gosterme, yayin ve geri al karisik; hepsi yayinlanip haritaya donunce nufus, kasa, borc ve gelir toplami tutar', async () => {
  const bad = []; let n = 0, pub = 0, hid = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = rng(seed * 977); const c = desk(); const was = sums(c); const log = [];
    const where = Object.fromEntries(Object.entries(prov).flatMap(([id, l]) => l.map((p) => [p, id])));
    if (r() < 0.4) c.act('gov:update', { id: ['TUR', 'SYR', 'IRQ'][Math.floor(r() * 3)], set: { 'econ.gdp': null } });
    const was2 = sums(c); delete was2.gdp;
    const ids = ['TUR', 'SYR', 'IRQ'];
    try {
      for (let i = 0; i < 8; i++) {
        const k = r();
        if (k < 0.5) {
          const p = Object.keys(where)[Math.floor(r() * 5)]; const from = where[p]; const into = ids.filter((x) => x !== from)[Math.floor(r() * 2)];
          if ([from, into].some((x) => (c.s.countries[x] || {}).hidden)) continue;
          const set = [null, null, slide(40), off][Math.floor(r() * 4)];
          await transfer(c, [p], from, into, set); where[p] = into; n++; log.push(`${p}:${from}>${into}${set ? '*' : ''}`);
        } else if (k < 0.75) { const id = ids[Math.floor(r() * 3)]; const h = !(c.s.countries[id] || {}).hidden; hide(id, h)(c); hid++; log.push((h ? 'gizle ' : 'goster ') + id); }
        else { const id = ids.find((x) => (c.s.countries[x] || {}).pending); if (id) { const raw = cards(c); publish(c, id); pub++; log.push('yayin ' + id); if (r() < 0.2) { c.undo(); assert.equal(cards(c), raw); log.push('geri'); } } }
      }
      for (let i = 0; i < 4; i++) { const id = ids.find((x) => (c.s.countries[x] || {}).pending); if (id) publish(c, id); }
      for (const id of ids) if ((c.s.countries[id] || {}).hidden) hide(id, false)(c);
      const now = sums(c);
      for (const [k, v] of Object.entries(was2)) if (Math.abs(now[k] / v - 1) > 1e-4) throw new Error(`${k} %${((now[k] / v - 1) * 100).toFixed(4)}`);
    } catch (e) { bad.push(`${seed}: ${e.message.slice(0, 200)} | ${log.join(', ')}`); }
  }
  assert.deepEqual(bad, []);
  assert.ok(n > SEEDS && pub > SEEDS / 2 && hid > SEEDS, `${n} ${pub} ${hid}`);
});
