// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Toprak aktar, Il aktar ve Bol pencerelerindeki "Ulke durumu da
// paylasilsin" bolumu ve kaydi (docs/SPEC-v41.md 4, SPEC-v46.md 2). Payi sunucu haritadan bulur: pencere ayni hesabi sorar (gov:land), tutarlari
// sunucuyla ayni saf islevle gosterir (shared/gov-share.js; para listesini de getirdigi icin yalniz pencere acilinca yuklenir). Kayda payin kendisi
// yazilmaz; yalniz masanin elle degistirdigi (kaydirici, kapali kutu, sarsinti) not olarak gider. Delegelere acik ulkede not ulkenin
// taslagindadir (pending.govShare): durum, sinirla ayni yayinda degisir.
import { t, pick } from '/shared/i18n.js';
import { pendingShares, isShareNote } from '/shared/share-entry.js';
import { ctx, store } from './countries-core.js';
import { planCountryChange, getCountryName, getCountryNames, sideNames, landNews } from './countries-draft.js';
import * as M from './gov-model.js';
import { runHistory, nextUndo } from './undo.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const govState = (id) => !/^[A-Z]{3}$/.test(id); // devlet ogesi
// Resmi toplamlarda hangi ulkede sayildigi yazmayan iller (Kirim, Sivastopol): paylari resmi sayi gibi gosterilmez (SPEC-v46 O7)
const DISPUTED = ['RUS-283', 'RUS-5482'];
const PART_MAX = 99; // haritada kalan ulke en cok bu kadarini verir (shared/share-entry.js SHARE_PART_MAX)
// Kaydirici karesel: bir ilin payi cogunlukla %0,3-5'tir; duz olcekte bir piksel %0,2 atlardi
const toSlider = (share) => Math.round(Math.sqrt(share * 100 / PART_MAX) * 1000) / 10;
const fromSlider = (v) => Math.max(1, Math.round((v / 100) ** 2 * PART_MAX * 10)) / 1000;

// Ulke durumu tasiyabilen taraf: ulke ya da devlet ogesi; degilse ''
export const govIdOf = (side) => (!side ? '' : side.kind === 'country' ? side.id : side.item && side.item.kind === 'state' ? side.id : '');

const raw = () => store.raw || {};
const settings = () => (raw().session && raw().session.settings) || {};
const facilitiesOf = (id) => (raw().items || []).filter((it) => it && it.type === 'marker' && isObj(it.economy) && it.economy.owner === id);

// Verende paylasilacak bir sey var mi: karti, tesisi ya da yayin bekleyen eski bir devirle gelecek karti
export function hasStatus(id) {
  return !!id && ((isObj(raw().govs) && isObj(raw().govs[id])) || facilitiesOf(id).length > 0 || pendingShares(raw().countries).some((x) => x.into === id));
}

// SPEC-v48 B2: haritadan kalkan ulkenin uyguladigi ya da gordugu yaptirim (kalan ulkeyle arasindaki sayilmaz, shared/ties.js joinTies)
const sanctioned = (id, into) => (settings().ties || []).some((x) => x.kind === 'sanction' && [x.a, x.b].includes(id) && !(into && [x.a, x.b].includes(into)));

const pctText = (p) => { const v = p * 100; return new Intl.NumberFormat(M.LOCALE, { maximumFractionDigits: v < 10 ? 1 : 0 }).format(v); };

let modules = null;
const load = () => {
  if (!modules) {
    modules = Promise.all([import('/shared/gov-share.js'), import('/shared/fx.js')]).then(([S, F]) => ({ S, F }));
    modules.catch(() => { modules = null; });
  }
  return modules;
};
const cardFor = (state, id) => (isObj(state.govs) && isObj(state.govs[id]) ? state.govs[id] : null);
const merged = (pieces) => ({ type: 'MultiPolygon', coordinates: pieces.flatMap((g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)) });

// Pencere bolumu. Doner: { node, set(view), value(), busy() }
//   set({ givers: [{ side: { kind, id, name, geom, item }, piece, provinces?, whole }], into: { kind, id, name } | null (yeni devlet), newName })
//     null: hesap suruyor ya da secim eksik. provinces: parca bu illerin butunu (geometri gitmez)
//   busy(): pay hesaplaniyor (set'in sozu bitene kadar)
//   value(): null (paylasilacak sey yok) | { entries: [{ from, join: true } | { from, was, want, keep?, shock? }], gone: [kimlik] }: katilacak
//     ulkeler ve masanin notlari (bos liste: hepsi haritadan); gone: butunuyle verilen kartsiz devletler
export function sharePanel({ ui }) {
  const { el } = ui;
  const box = el('input', { type: 'checkbox', dataset: { field: 'share.on' } });
  box.checked = true;
  const shock = el('input', { type: 'checkbox', dataset: { field: 'share.shock' } });
  let shockSet = false; // masa isareti kendisi degistirdi mi
  shock.addEventListener('change', () => { shockSet = true; });
  const rowsBox = el('div.shr-rows');
  const notes = el('div.shr-notes');
  const shockRow = el('label.zm-check.shr-shock', { title: t('Veren ülkede istikrar ve büyüme bir süre düşer; 6 ayda yarıya iner.', 'Stability and growth of the giving country drop for a while; it halves in 6 months.') },
    shock, el('span', {}, t('Halkı sarssın', 'Shake the public'), el('small', {}, t('istikrar ve büyüme bir süre düşer', 'stability and growth drop for a while'))));
  const body = el('div.shr-body', {}, rowsBox, notes, shockRow);
  const boxRow = el('label.zm-check.shr-on', {}, box, t('Ülke durumu da paylaşılsın', 'Share the country status too'));
  const node = el('section.shr', { hidden: true, 'aria-label': t('Ülke durumu', 'Country status') }, boxRow, body);
  box.addEventListener('change', () => { body.hidden = !box.checked; });

  let cards = []; // [{ from, name, born, whole, join, auto: [kisi, para], share, money, home, moved, items, paint }]
  let view = null;
  let token = 0;
  let waiting = false; // pay hesaplaniyor: pencere bu sirada onaylamasin, yoksa masa gormedigi payi onaylardi
  let asked = { key: '', shares: null }; // sunucunun son cevabi: ad degisince yeniden sorulmaz
  let gone = []; // butunuyle verilen, karti olmayan devletler: yayin bekleyen notlari da alana gecer
  let bare = []; // karti olmayan verenler: paylari resmi verilerinden
  let empty = []; // alanin kartinda bos olan nufus ya da GSYIH: toprakla dolmaz
  let tied = []; // butunuyle verilen, durumu olmayan ama yaptirimi olan verenler: yaptirim alana gecer (SPEC-v48 B2)
  let bound = []; // butunuyle verilip yaptirimi alanda surecek olanlarin adlari (durumu olanlar dahil)

  function row(m, c, state, into, intoName) {
    const unit = M.currencyUnit((cardFor(state, c.from) || {}).currency || '', settings().fx);
    const line = el('p.shr-line', { 'aria-live': 'polite' });
    const chips = el('ul.shr-chips');
    const slider = el('input.shr-range', { type: 'range', min: '0', max: '100', step: '0.5', dataset: { field: 'share.part' },
      'aria-label': t('{name} ülkesinden geçen pay', 'Share that goes over from {name}', { name: c.name }) });
    slider.value = String(toSlider(c.share));
    const out = { plan: null };
    const sized = m.S.hasSizes(cardFor(state, c.from));
    const paint = () => {
      const entry = { n: 1, from: c.from, into: into || 'i_yeni00000', share: c.share, money: c.money, items: c.items, ...(c.home ? { home: c.home.map((v, i) => (c.auto[i] > 0 ? (v * (i ? c.money : c.share)) / c.auto[i] : 0)) } : {}),
        ...(c.whole ? { whole: true } : {}), ...(c.born ? { born: true } : {}) };
      const n = c.items.length;
      const vars = { name: c.name, p: pctText(c.share), g: pctText(c.money) };
      const people = !sized && !c.whole ? t('{name}: paylaşılacak sayı yok', '{name}: no figures to share', vars) : c.whole ? t('{name}: ülke durumunun tamamı', '{name}: the whole country status', vars)
        : !c.moved && c.small ? t('{name}: pay binde yarımdan az, ülke durumu değişmez', '{name}: the share is under 0.05%, the country status does not change', vars)
          : t('{name}: nüfusun %{p}, GSYİH\'nin %{g} kadarı', '{name}: {p}% of the population, {g}% of the GDP', vars);
      line.textContent = `${people}${n ? `, ${t('{n} tesis', n === 1 ? '1 facility' : '{n} facilities', { n })}` : ''} → ${intoName}`;
      slider.setAttribute('aria-valuetext', `%${pctText(c.share)}`);
      let plan = null;
      try { plan = m.S.sharePlan(state, entry); } catch (e) { console.error('[pay]', e); }
      out.plan = plan;
      const v = plan ? plan.moved : {};
      const chip = (label, text) => el('li.shr-chip', {}, el('small', {}, label), el('b', {}, text));
      chips.replaceChildren(...[
        num(v.population) ? chip(t('Nüfus', 'Population'), M.amountText(v.population)) : null,
        num(v.gdp) ? chip(t('GSYİH', 'GDP'), M.moneyText(v.gdp, unit)) : null,
        num(v.budget) ? chip(t('Kasa', 'Treasury'), M.moneyText(v.budget, unit)) : null,
        plan && plan.owed > 0 ? chip(t('Borç', 'Debt'), M.moneyText(plan.owed, unit)) : null,
      ].filter(Boolean));
      paintNotes();
    };
    let raf = 0;
    slider.addEventListener('input', () => {
      c.share = fromSlider(Number(slider.value));
      c.money = c.auto[0] > 0 ? Math.min(PART_MAX / 100, (c.auto[1] * c.share) / c.auto[0]) : c.share; // para payi da ayni oranda
      c.moved = true;
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; paint(); });
    });
    c.out = out;
    c.paint = paint;
    return el('div.shr-row', { dataset: { from: c.from } }, line, sized && !c.whole ? slider : null, chips);
  }

  function paintNotes() {
    const lines = [];
    const into = view && view.into ? view.into.name : '';
    const plans = cards.map((c) => c.out && c.out.plan).filter(Boolean);
    const add = (s) => { if (s && !lines.includes(s)) lines.push(s); };
    if (plans.some((p) => p.noRate)) {
      add(t('İki para arasında kur yok: para paylaşılmaz, yalnız nüfus ve tesisler geçer. Para da geçsin diye önce Kurlar sekmesinden kuru girin.',
        'There is no rate between the two currencies: money is not shared, only people and facilities go over. To share the money too, set the rate in the Exchange rates tab first.'));
    }
    if (plans.some((p) => p.card && !p.receiver)) add(t('{b} için ülke durumu yok: yalnız veren azalır, tesisler geçer.', 'There is no country status for {b}: only the giver shrinks, facilities go over.', { b: into }));
    const names = { population: t('nüfus', 'population'), gdp: t('GSYİH', 'GDP') };
    // Butunuyle katilan ulkenin karti toplanir (server/gov-join.js): alanda bos olan sayi yalniz onunkiyle dolar; paylasilan toprakta bos kalir
    const joins = cards.filter((c) => c.join && c.out && c.out.plan);
    const gauged = joins.some((c) => c.out.plan.joined);
    const taken = Object.keys(names).filter((k) => joins.some((c) => c.out.plan.blanks.includes(k)) && !(k === 'gdp' && gauged));
    if (gauged || plans.some((p) => p.est)) {
      add(t('GSYİH\'si girilmemiş ülkenin payı gelirinden hesaplanır: {b} kartında "oyun hesabı" yazar.', 'Where GDP is not entered, its part is worked out from income: the card of {b} says "game estimate".', { b: into }));
    }
    if (taken.length) {
      add(t('{b} kartında boş olan {list} yalnız gelen ülkenin sayısıyla dolar: {a}. Sonra düzeltin.', 'Blank on the card of {b}, so it only takes the figure of the country that joins ({a}): {list}. Correct it afterwards.', { b: into, a: joins.map((c) => c.name).join(', '), list: taken.map((k) => names[k]).join(', ') }));
    }
    const still = empty.filter((k) => !taken.includes(k) && !(k === 'gdp' && gauged));
    const blank = [...new Set([...cards.filter((c) => !c.join).flatMap((c) => (c.out && c.out.plan ? c.out.plan.blanks : [])), ...(bare.length ? still : [])])].filter((k) => !taken.includes(k));
    if (blank.length) {
      add(t('{b} kartında boş olan {list} boş kalır.', 'Blank on the card of {b}, so it stays blank: {list}.', { b: into, list: blank.map((k) => names[k] || k).join(', ') }));
    }
    if (bare.length && !(view && view.into)) {
      add(t('{a} için ülke durumu yok: yeni ülke bu toprağın resmi verisindeki nüfus ve GSYİH ile doğar.', 'There is no country status for {a}: the new country starts with the population and GDP this land has in the official data.', { a: bare.join(', ') }));
    } else if (bare.length && still.length < 2) {
      const list = Object.keys(names).filter((k) => !still.includes(k)).map((k) => names[k]).join(t(' ve ', ' and '));
      add(t('{a} için ülke durumu yok: {b} bu toprağın resmi verisindeki {list} ile büyür.', 'There is no country status for {a}: {b} grows by the {list} this land has in the official data.', { a: bare.join(', '), b: into, list }));
    }
    if (view && view.givers.some((g) => (g.provinces || []).some((c) => DISPUTED.includes(c)))) add(t('Kırım ve Sivastopol\'un payı oyun hesabıdır: resmi toplamlar hangi ülkede sayıldıklarını yazmaz.', 'The share of Crimea and Sevastopol is a game estimate: the official totals do not say which country counts them.'));
    if (plans.some((p) => p.secret)) add(t('Verenin ekonomisi gizli olduğu için {b} ekonomisi de gizlenir.', 'Because the giver\'s economy is hidden, the economy of {b} becomes hidden too.', { b: into }));
    if (bound.length) {
      const b = into || (view && view.newName) || t('Yeni ülke', 'New country');
      add(bound.length === 1 ? t('{a} ülkesinin uyguladığı ve gördüğü yaptırımlar {b} ülkesinde sürer.', 'The sanctions {a} imposes and is under go on with {b}.', { a: bound[0], b })
        : t('{a} ülkelerinin uyguladığı ve gördüğü yaptırımlar {b} ülkesinde sürer.', 'The sanctions {a} impose and are under go on with {b}.', { a: bound.join(', '), b }));
    }
    if (cards.some((c) => !govState(c.from)) || tied.some((id) => !govState(id)) || (view && view.into && view.into.kind === 'country')) {
      add(t('Ülke durumu, toprak yayınlanınca değişir.', 'The country status changes when the territory is published.'));
    }
    notes.replaceChildren(...lines.map((s) => el('p.shr-note', {}, s)));
    const linked = cards.some((c) => c.out && c.out.plan && !c.whole && c.linked);
    shockRow.hidden = !linked;
  }

  // Sunucunun payi: [{ from, share: [kisi, para], home, items }]. Ayni parcalar ve alan icin bir kez sorulur
  async function ask(parts, into) {
    if (!parts.length) return [];
    const codes = parts.every((g) => Array.isArray(g.provinces)) ? parts.flatMap((g) => g.provinces) : null;
    const key = JSON.stringify([into, codes || parts.map((g) => [g.from, g.piece.coordinates]), store.raw && store.raw.session && store.raw.session.rev]);
    if (asked.key === key) return asked.shares;
    const r = await ctx.op('gov:land', { into, ...(codes ? { provinces: codes } : { piece: merged(parts.map((g) => g.piece)) }) });
    asked = { key, shares: (r && r.shares) || [] };
    return asked.shares;
  }

  async function set(v) {
    const mine = ++token;
    view = v;
    const givers = v ? v.givers.map((g) => ({ ...g, from: govIdOf(g.side) })) : [];
    const into = v && v.into ? govIdOf(v.into) : '';
    const off = () => { cards = []; bare = []; tied = []; bound = []; node.hidden = true; waiting = false; };
    if (!v || !givers.length || !givers.some((g) => g.from) || (v.into && !into) || (v.into && !(Object.keys(raw().govs || {}).length || givers.some((g) => hasStatus(g.from) || (g.whole && sanctioned(g.from, into)))))) { off(); return; }
    waiting = true;
    const joins = givers.filter((g) => g.whole && into && hasStatus(g.from));
    let m;
    let shares;
    try { [m, shares] = await Promise.all([load(), ask(givers.filter((g) => !joins.includes(g)), into)]); } catch (e) {
      console.error('[pay]', e);
      if (mine !== token) return;
      off();
      rowsBox.replaceChildren();
      notes.replaceChildren(el('p.shr-note', {}, t('Ülke durumunun payı şu an gösterilemiyor; toprakla birlikte yine haritaya göre değişir.', 'The share of the country status cannot be shown right now; it still changes with the territory, based on the map.')));
      shockRow.hidden = true;
      node.hidden = false;
      return;
    }
    if (mine !== token) return;
    waiting = false;
    // payi yazili eski taslaklar islenmis say: onizleme o devirden sonra kalani gosterir
    const state = m.S.afterShares({ ...raw(), settings: settings() }, pendingShares(raw().countries));
    const was = new Map(cards.map((c) => [c.from, c]));
    const born = !v.into;
    const facs = (id) => state.items.filter((it) => it && isObj(it.economy) && it.economy.owner === id).map((it) => it.id);
    const nameOf = (id) => { const g = givers.find((x) => x.from === id); if (g) return g.side.name; const it = govState(id) ? store.rawItem(id) : null; return it ? pick(it, 'title') : getCountryName(id); };
    const known = shares.filter((x) => cardFor(state, x.from) || x.items.length);
    gone = givers.filter((g) => g.whole && !joins.includes(g) && govState(g.from) && g.from).map((g) => g.from);
    bare = !into || cardFor(state, into) ? shares.filter((x) => !known.includes(x) && x.from.length === 3).map((x) => nameOf(x.from)) : [];
    empty = into && cardFor(state, into) ? ['population', 'gdp'].filter((k) => !num((cardFor(state, into).econ || {})[k])) : [];
    const leaving = givers.filter((g) => g.whole && g.from && sanctioned(g.from, into));
    tied = leaving.filter((g) => !hasStatus(g.from)).map((g) => g.from);
    bound = leaving.map((g) => g.side.name);
    cards = [
      ...joins.map((g) => ({ from: g.from, name: g.side.name, whole: true, join: true, auto: [1, 1], share: 1, money: 1, items: facs(g.from) })),
      ...known.map((x) => {
        const whole = born && givers.some((g) => g.from === x.from && g.whole);
        const auto = x.share.map((p) => Math.min(whole ? 1 : PART_MAX / 100, p));
        const old = was.get(x.from);
        const key = JSON.stringify(auto); // masanin kaydirdigi pay alan taraf degisince yerinde kalir; parca degisince haritadan yeniden
        const kept = !!old && old.moved && old.key === key && !whole;
        return { from: x.from, name: nameOf(x.from), key, whole, born, auto, home: x.home, moved: kept, share: kept ? old.share : auto[0], money: kept ? old.money : auto[1],
          small: x.small, items: whole ? facs(x.from) : x.items };
      }),
    ].map((c) => ({ ...c, linked: isObj((cardFor(state, c.from) || {}).model) }));
    if (!cards.length && !bare.length && !tied.length) { off(); return; }
    if (!shockSet) {
      try { shock.checked = cards.some((c) => c.linked && m.S.warRelated(state, c.from, into)); } catch { shock.checked = false; }
    }
    const name = v.into ? v.into.name : v.newName || t('Yeni ülke', 'New country');
    rowsBox.replaceChildren(...cards.map((c) => row(m, c, state, into, name)));
    boxRow.hidden = !cards.length && !tied.length; // karti olmayan veren: yeni ulke her durumda kartiyla dogar, secilecek bir sey yok
    node.hidden = false;
    for (const c of cards) c.paint();
    if (!cards.length) paintNotes();
  }

  return {
    node,
    set,
    busy: () => waiting,
    value() {
      if (waiting || node.hidden || !(cards.length || tied.length)) return null;
      const on = box.checked;
      const entries = cards.map((c) => {
        if (c.join && on) return { from: c.from, join: true };
        const note = {
          ...(!on ? { was: c.auto, want: [0, 0], ...(c.items.length ? { keep: c.items } : {}) } : c.moved ? { was: c.auto, want: [c.share, c.money] } : {}),
          ...(on && shockSet && c.linked && !c.whole ? { shock: shock.checked } : {}),
        };
        return Object.keys(note).length ? { from: c.from, ...note } : null;
      }).filter(Boolean);
      for (const from of tied) entries.push(on ? { from, join: true } : { from, was: [1, 1], want: [0, 0] });
      return { entries, gone };
    },
  };
}

// ---------------------------------------------------------------- plana yazim (countries-draft.js toprak plani)

// Butun topragi giden ve var olan bir tarafa katilan ulkenin gizleme taslagina eklenecek alan (SPEC-v40 B-01 ile ayni yol)
export function joinField(share, from, into) {
  return share && share.entries.some((e) => e.join && e.from === from) ? { govInto: into } : {};
}

const planned = (plan, code) => (plan.countries.has(code) ? plan.countries.get(code) : (raw().countries || {})[code]) || null;

// Karti henuz dogmamis (yayin bekleyen) devlet butunuyle baska tarafa gidiyor (toprak aktar, birlestir): onu doguracak devirler dogrudan
// yeni sahibine. into bos ya da durum tasiyamayan bolgeyse dokunulmaz. fresh: pencere ayni topragi yeniden sordu, eski notlar duser
export function redirectShares(plan, from, into, { fresh = false } = {}) {
  if (!into) return;
  for (const c of new Set([...Object.keys(raw().countries || {}), ...plan.countries.keys()])) {
    const ov = planned(plan, c);
    const list = (ov && ov.pending && Array.isArray(ov.pending.govShare) && ov.pending.govShare) || [];
    if (list.some((x) => x.into === from)) planCountryChange(plan, c, { govShare: list.filter((x) => (x.from !== into || x.into !== from) && !(fresh && x.into === from && isShareNote(x))).map((x) => (x.into === from ? { ...x, into } : x)) }, { draft: true });
  }
}

// Masa "ulke durumu ayri kalsin" dedi: butun topragi giden tarafin notu
export const offNote = (from) => (from ? { entries: [{ from, was: [1, 1], want: [0, 0], keep: facilitiesOf(from).map((it) => it.id) }] } : null);

// Toprakla birlikte ulke durumu degistiyse kisa cumle: "Irak → Suriye: 12,4 Mn kişi, 1 tesis", "Güney kuruldu: 15,6 Mn kişi". r: islemin cevabi
// (r.shared, r.born, server/land.js). names: islemde silinen devletin adi
export function sharedText(r, names = {}) {
  const name = (id) => { if (names[id]) return names[id]; if (!id) return t('sahipsiz', 'unclaimed'); const it = govState(id) ? store.rawItem(id) : null; return it ? pick(it, 'title') : govState(id) ? t('Ülke', 'Country') : getCountryName(id); };
  const born = ((r && Array.isArray(r.born) && r.born) || []).map((x) => t('{name} kuruldu: {n} kişi', '{name} was set up: {n} people', { name: name(x.id), n: M.amountText(x.population) }));
  return ((r && Array.isArray(r.shared) && r.shared) || []).map((x) => {
    const bits = [x.population ? t('{n} kişi', '{n} people', { n: M.amountText(x.population) }) : '', x.facilities ? t('{n} tesis', x.facilities === 1 ? '1 facility' : '{n} facilities', { n: x.facilities }) : ''].filter(Boolean);
    return bits.length ? `${name(x.from)} → ${name(x.into)}: ${bits.join(', ')}` : '';
  }).filter(Boolean).concat(born, r && Array.isArray(r.shareFailed) && r.shareFailed.some((x) => !x.from && !x.into) ? t('Ülke durumları paylaşılamadı: sunucuda beklenmedik bir hata oldu', 'The country statuses could not be shared: an unexpected server error') : []).join('. ');
}

// SPEC-v46 2: ayni sinir, ulke durumlari oynamadan. Kayit geri alinir ve sinir tek adimda yeniden yazilir (yine tek Ctrl+Z)
async function borderOnly(be, geometry, saved) {
  const entity = () => (be.kind === 'country' ? store.rawCountry(be.id) : store.rawItem(be.id));
  const mine = () => { const x = entity(); return !!x && JSON.stringify(x.geometry) === JSON.stringify(geometry); };
  const now = entity();
  if (!mine() || nextUndo() !== saved) { // arada baska bir hamle yapildi: geri alma ona giderdi
    ctx.ui.toast(t('Bu arada başka bir değişiklik yapıldı; üst çubuktaki Geri al düğmesini kullanın.', 'Something else changed in the meantime; use Undo in the top bar.'), 'warn');
    return;
  }
  const step = be.kind === 'country' ? { kind: 'country:update', code: be.id, patch: { geometry } } : { kind: 'item:update', id: be.id, patch: { geometry } };
  const n = be.kind === 'country' ? getCountryNames(be.id) : sideNames({ kind: 'item', id: be.id, item: now });
  await runHistory('undo');
  for (let i = 0; i < 30 && mine(); i++) await new Promise((ok) => { setTimeout(ok, 100); }); // geri alinan sinir yamayla gelir
  if (mine()) return; // geri alinamadi: nedeni bildirildi
  const r = await ctx.ui.guard(ctx.op('country:batch', { steps: [step, { kind: 'gov:share', hold: true }], title: `Sınırı düzenledi: ${n.tr}`, titleEn: `Edited the border: ${n.en}` }));
  if (r !== undefined) ctx.ui.toast(t('Sınır yeni hâliyle kaldı, ülke durumları eskisi gibi', 'The new border stays, the country statuses are as before'), 'ok');
}

landNews.text = sharedText;
landNews.borderOnly = borderOnly;
landNews.step = nextUndo;

// Katilan ulkeleri ve masanin notlarini plana ekler. into: alan tarafin baglantisi ({ kind, id }). Not, sinir hangi islemde degisiyorsa ona gider:
// veren ulkeyse onun taslagina; veren devlet ogesiyse (taslagi olmaz, haritasi hemen degisir) ayni islemin adimina
export function planShares(plan, share, into) {
  if (!share) return;
  const all = { ...(raw().countries || {}), ...Object.fromEntries(plan.countries) };
  const codes = Object.keys(all);
  const pendingOf = (code) => { const ov = planned(plan, code); return (ov && ov.pending && Array.isArray(ov.pending.govShare) && ov.pending.govShare) || []; };
  const isCountry = (id) => /^[A-Z]{3}$/.test(id);
  let n = Math.max(0, ...codes.flatMap((c) => pendingOf(c).map((x) => x.n)));
  const before = (step, id) => { // silinecek ogenin karti ogeyle gider: devir silmeden once
    const i = plan.steps.findIndex((x) => x.kind === 'item:delete' && x.id === id);
    if (i < 0) plan.steps.push(step); else plan.steps.splice(i, 0, step);
  };
  for (const id of share.gone || []) redirectShares(plan, id, into.id, { fresh: true });
  for (const { join, ...e } of share.entries) {
    if (join) {
      if (isCountry(e.from)) continue; // joinField
      redirectShares(plan, e.from, into.id);
      before({ kind: 'gov:join', from: e.from, into: into.id }, e.from);
      continue;
    }
    if (isCountry(e.from)) planCountryChange(plan, e.from, { govShare: [...pendingOf(e.from), { n: ++n, ...e, into: into.id }] }, { draft: true });
    else before({ kind: 'gov:share', ...e, into: into.kind === 'country' ? '' : into.id }, e.from); // ulkenin siniri yayinla: toprak arada sahipsiz
  }
}
