// Zorby Map: kurgusal Model BM kriz haritasi. Etki bildirimi (docs/SPEC-v36.md 6.5): bir ikonun durumu degisince ya da ikon silinince
// bir ulkenin etkin derecesi (istikrar gibi) ya da aylik neti degistiyse kisa bildirim: "Gaborone Universitesi hasar aldi: Botsvana
// istikrari Yuksek -> Orta". Kriz Masasinda ve o ulkenin delegasyonunda; hesap istemcinin kendi gorunumunden yapilir (delegasyon
// yalniz kendi gordugunu karsilastirir, gizlilik kendiliginden korunur). Ilk tam durumda, yeniden baglanmada, kayit noktasi
// onizlemesinde ve "Gozuyle bak"ta bildirim yok (yalniz taban kaydedilir). Ayni anda gelen birden cok degisiklik tek ozet
// bildirimdir; Kriz Masasinda "Haritada goster" eylemi. SPEC-v37 3.2: her ulkenin son bildirimleri ulke durumunun haber bandinda
// da gorunur (ecoNews; yalniz bu sekmenin bellegi, kayda yazilmaz). SPEC-v39 6.2 ve 6.4 (13 Asama 2 U3): oyun tarihi ilerleyince kisa
// ozet (kasa, dis faiz, vadesi gelen borc, derece degisimi; Kriz Masasi butun kartlar, delegasyon kendi karti, oteki izleyici hic) ve
// kur %5'ten fazla oynayinca herkese "ZAR %10 deger kaybetti" (kur soku) ya da "ZAR kuru yeniden belirlendi" (K-B kalibrasyonu), o parada borcu olan kartin delegasyonuna ve Kriz Masasina ayrica
// "dis borc yuku +%11,1". Ikisi de izleyicinin kendi gorunumunden (kasa defteri yalniz delegasyona gider) hesaplanir. Ayni anda gelen
// tarih ya da kur olayi varken nedeni olmayan etki satiri tekrar edilmez. Yalniz okur, hicbir sey yazmaz. Zararsiz arayuz kodu.
import { store } from './store.js';
import { toast, dropToast } from './ui.js';
import { bring } from './late.js';
import { t, pick } from '/shared/i18n.js';
import * as M from './gov-model.js';
import { focusItem } from './render.js';
import { ownerName, govCardOf, isDesk } from './gov-names.js';
import { isLevel, offMap } from '/shared/gov.js';
import { formatGameDate } from '/shared/schema.js';
import { rateOf, rateText, debtImpact, changeBetween, pctText, shortMoney, fxNow } from './fx-text.js';
import { keepState, writeDateNews, draftReady } from './date-news.js';
import { isProvinceCode } from '/shared/admin1.js';

const BURST_MS = 250; // ayni geri al / savas uygulamasi icindeki yamalar tek bildirimde toplanir

// Saf adim: once (taban) ile simdiki goruntu arasindaki bildirimi kurar. quiet: onizleme, gozuyle bak, tam durum (bildirim yok).
// desk: Kriz Masasi yalniz ikonun durumu ya da varligi degisince haber alir (rakamlari kendisi yazar); delegasyon her degisiklikte.
// Doner { base, diffs, text }: base bir sonraki karsilastirmanin tabanidir.
export function ecoNotifyStep(before, state, { desk = false, quiet = false, nameOf = (x) => x, currencyOf = () => '' } = {}) {
  const now = M.ecoSnapshot(state, { desk });
  if (quiet || !before) return { base: now, diffs: [], text: '' };
  const diffs = M.ecoDiff(before, now, { onlyCauses: desk, partial: !desk }); // delegasyon ikonlarin yalniz gordugunu karsilastirir
  return { base: now, diffs, text: M.ecoNotifyText(diffs, { nameOf, currencyOf }) };
}

// ---------------------------------------------------------------- toprak (SPEC-v46 2): isgal ve el degistiren il; cumleleri land-news.js yazar

// Delegenin gordugu: haritada kurulan ulkeler, illerin yeni sahipleri ve kendi ulkesinin isgal listesi (card.held yalniz delegasyonda)
export function landSnapshot(state) {
  const pairs = (m) => Object.entries(isObj(m) ? m : {});
  const owners = new Map(pairs(state && state.countries).filter(([code, ov]) => isProvinceCode(code) && isObj(ov) && ov.owner).map(([code, ov]) => [code, ov.owner]));
  const lost = new Map();
  const held = new Map();
  const by = new Map(); // il -> tutanin adi (gordugu ikonun renk etiketinden)
  const tags = new Map((state && Array.isArray(state.palette) ? state.palette : []).map((c) => [c.id, c]));
  for (const [id, card] of pairs(state && state.govs)) {
    if (!isObj(card) || !isObj(card.held)) continue;
    for (const c of card.held.lost || []) lost.set(c, id);
    for (const c of card.held.held || []) held.set(c, id);
    for (const [c, tag] of pairs(card.held.by)) if (tags.has(tag)) by.set(c, pick(tags.get(tag), 'name'));
  }
  const areas = (state && Array.isArray(state.items) ? state.items : []).filter((it) => it && it.kind === 'state' && it.type === 'polygon');
  const states = new Map(areas.filter((it) => isObj(state.govs) && isObj(state.govs[it.id])).map((it) => [it.id, pick(it, 'title')]));
  return { owners, lost, held, by, states, areas: new Set(areas.map((it) => it.id)) };
}
// Iki goruntunun farki ya da null. lost, freed: [il, sahibi, tutan?] (adi gorunmuyorsa yazilmaz). El degistiren ilin isgali onunla biter: "isgal bitti" ayrica yazilmaz
export function landDiff(a, b) {
  if (!a || !b) return null;
  const fresh = (k) => [...b[k]].filter(([c, id]) => a[k].get(c) !== id);
  const moved = [...fresh('owners'), ...[...a.owners.keys()].filter((c) => !b.owners.has(c)).map((c) => [c, c.slice(0, 3)])];
  const by = (s, c) => (s.by.has(c) ? [s.by.get(c)] : []);
  const freed = [...new Set([...a.lost.keys(), ...a.held.keys()])].filter((c) => !b.lost.has(c) && !b.held.has(c) && !moved.some(([m]) => m === c)).map((c) => [c, a.lost.get(c) || '', ...(a.held.has(c) ? [ownerName(a.held.get(c))] : by(a, c))]);
  const born = [...b.states.keys()].filter((id) => !a.states.has(id));
  const gone = [...a.states].filter(([id, name]) => name && !b.areas.has(id)).map(([, name]) => name); // silinen ya da birlesen yeni ulke
  const out = { born, moved, lost: fresh('lost').map(([c, id]) => [c, id, ...by(b, c)]), held: fresh('held'), freed, ...(gone.length ? { gone } : {}) };
  return Object.values(out).some((x) => x.length) ? out : null;
}

// ---------------------------------------------------------------- tarih ozeti ve kur bildirimi (SPEC-v39 6.2, 6.4)

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const FX_NOTIFY_PCT = 5; // bundan fazla oynayan para bildirilir
const DATE_LINES = 2; // tarih ozetinde en cok bu kadar ulke satiri
const FX_HITS = 3;
const FX_DRIFTS = 4; // kayan paralardan en cok bu kadari adiyla yazilir

// Izleyicinin gordugu oyun tarihi, kur tablosu ve kartlari (Kriz Masasi butun kartlar; digerinde yalniz delegasyonu oldugu kartlar,
// redactGov updatedAt'i yalniz delegasyona birakir). Kart: { cur, budget, gdp, rows (kasa defteri satirlari, JSON), loans, levels }.
export function econSnapshot(state, { desk = false } = {}) {
  const st = state && isObj(state.session) && isObj(state.session.settings) ? state.session.settings : {};
  const cards = new Map();
  const govs = state && isObj(state.govs) ? state.govs : {};
  const stateOf = M.ownerStates(state);
  for (const [owner, raw] of Object.entries(govs)) {
    if (!isObj(raw) || offMap(state, owner)) continue; // SPEC-v40 B-01: haritada gizli ulke bildirilmez
    if (!desk && !num(raw.updatedAt)) continue;
    let card = raw;
    try { card = M.shownCard(raw, { state: stateOf(owner), owner, desk }) || raw; } catch { /* etkisiz kart */ }
    const levels = {};
    for (const sec of ['welfare', 'health']) {
      const o = isObj(card[sec]) ? card[sec] : {};
      for (const [k, v] of Object.entries(o)) if (isLevel(v)) levels[`${sec}.${k}`] = v;
    }
    const econ = isObj(card.econ) ? card.econ : {};
    cards.set(owner, {
      cur: typeof raw.currency === 'string' ? raw.currency.trim() : '',
      budget: num(econ.budget) ? econ.budget : null,
      gdp: num(econ.gdp) ? econ.gdp : null,
      growth: num(econ.gdpGrowth) ? econ.gdpGrowth : null,
      rows: Array.isArray(raw.ledger) ? raw.ledger.map((r) => JSON.stringify(r)) : [],
      loans: Array.isArray(raw.loans) ? raw.loans : [],
      broke: [raw.model, raw.calc].some((x) => isObj(x) && x.unpaid > 0), // SPEC-v46 Y9: dis borcunu odeyemiyor (masada model, delegasyonda calc)
      levels,
    });
  }
  return { gameDate: typeof st.gameDate === 'string' ? st.gameDate : '', fx: isObj(st.fx) ? st.fx : null, ties: Array.isArray(st.ties) ? st.ties : [], cards };
}

const levelName = (field) => {
  if (field === 'welfare.stability') return t('İstikrar', 'Stability');
  const [sec, key] = field.split('.');
  return M.effectFieldLabel(sec, key);
};

// Bir kartin tarih ilerleme satiri: { text, weight } ya da null (degisiklik yok). weight: 3 borcunu odeyemez oldu, 2 kasasi tukendi ya da borc vadesi geldi, 1 derece degisti, 0 olagan
function dateLine(name, was, now, fx) {
  const parts = [];
  const spent = num(was.budget) && num(now.budget) && ((was.budget >= 0 && now.budget < 0) || (was.budget >= 1 && now.budget < 1)); // SPEC-v47 B2: biten kasa eksiye inmez, acik borca yazilir
  if (now.broke && !was.broke) parts.push(t('artık dış borcunu ödeyemiyor', 'can no longer pay its foreign debt'));
  else if (was.broke && !now.broke) parts.push(t('dış borcunu yeniden ödüyor', 'is paying its foreign debt again'));
  if (spent) parts.push(t('kasası tükendi', 'ran out of money'));
  const seen = new Set(was.rows);
  const fresh = now.rows.filter((r) => !seen.has(r)).map((r) => { try { return JSON.parse(r); } catch { return null; } }).filter(isObj);
  const fxi = fresh.reduce((a, r) => a + (isObj(r.src) && num(r.src.fxi) ? r.src.fxi : 0), 0);
  if (num(was.budget) && num(now.budget) && Math.round(was.budget) !== Math.round(now.budget) && !M.faint(now.budget - was.budget, was.budget)) {
    const d = now.budget - was.budget;
    // Ay icindeki degisim: "kasa -67 Mr" eksideki bakiye gibi okunurdu
    const v = shortMoney(Math.abs(d), now.cur, fx);
    const head = d > 0 ? t('kasa {v} arttı', 'treasury up {v}', { v }) : t('kasa {v} azaldı', 'treasury down {v}', { v });
    parts.push(fxi ? `${head} ${t('({v} dış faiz ödendi)', '(after {v} of external interest)', { v: shortMoney(fxi, now.cur, fx) })}` : head);
  } else if (fxi) parts.push(t('dış faiz {v}', 'external interest {v}', { v: shortMoney(fxi, now.cur, fx) }));
  for (const r of fresh) {
    if (!isObj(r.loan) || r.loan.kind !== 'due') continue;
    parts.push(t('vadesi gelen borç ödendi: {v}', 'debt due was paid: {v}', { v: shortMoney(r.loan.amt, r.loan.cur, fx) }));
  }
  const keys = Object.keys(now.levels).filter((k) => isLevel(was.levels[k]) && was.levels[k] !== now.levels[k]);
  keys.sort((a, b) => (a === 'welfare.stability' ? -1 : b === 'welfare.stability' ? 1 : 0));
  for (const k of keys.slice(0, 2)) parts.push(`${levelName(k)} ${M.levelLabel(was.levels[k])} \u2192 ${M.levelLabel(now.levels[k])}`);
  if (!keys.length && num(was.gdp) && num(now.gdp) && was.gdp > 0 && now.gdp !== was.gdp) { // derece oynadiysa buyume satiri uzatmaz
    const g = (now.gdp / was.gdp - 1) * 100;
    // Yuksek enflasyonda GSYIH para olarak buyur ama ekonomi kuculur: "GSYIH +%25,8" ekrandaki "buyume -%2,2" ile celisirdi
    if (g >= 1 && num(now.growth) && now.growth >= 0.05) parts.push(t('ekonomi büyüyor (yıllık {b})', 'economy growing ({b} a year)', { b: pctText(now.growth) })); // bir ayda "GSYIH +%2,9": enflasyon, buyume degil
    else if (g >= 0.05 && num(now.growth) && now.growth <= -0.05) parts.push(t('ekonomi küçülüyor (yıllık {b})', 'economy shrinking ({b} a year)', { b: pctText(now.growth) }));
    else if (Math.abs(g) >= 0.05) parts.push(t('GSYİH {v}', 'GDP {v}', { v: pctText(g, { signed: true }) }));
  }
  if (!parts.length) return null;
  const weight = now.broke && !was.broke ? 3 : spent || fresh.some((x) => isObj(x.loan) && x.loan.kind === 'due') ? 2 : keys.length ? 1 : 0;
  return { text: `${name} ${parts.join(', ')}`, weight };
}

// SPEC-v41 5.4: delegasyonun ulkesine dokunan yeni ya da kalkan yaptirim ve anlasma (izleyicinin gordugu baglardan): [{ owner, text }]
function tieLines(before, now, nameOf) {
  const key = (x) => (x.kind === 'trade' ? `trade:${[x.a, x.b].sort().join(':')}` : `sanction:${x.a}:${x.b}`);
  const sides = (a, b) => [a.filter((x) => !b.some((y) => key(y) === key(x))), b.filter((x) => !a.some((y) => key(y) === key(x)))];
  const [gone, fresh] = sides(before.ties || [], now.ties || []);
  const out = [];
  for (const owner of now.cards.keys()) {
    const say = (list, on) => {
      for (const other of new Set(list.filter((x) => x.a === owner || x.b === owner).map((x) => (x.a === owner ? x.b : x.a)))) {
        const of = list.filter((x) => [x.a, x.b].includes(owner) && [x.a, x.b].includes(other));
        const v = { a: nameOf(owner), b: nameOf(other) };
        if (of.some((x) => x.kind === 'trade')) out.push({ owner, text: on ? t('Ticaret anlaşması: {a} ve {b}', 'Trade agreement: {a} and {b}', v) : t('Ticaret anlaşması bitti: {a} ve {b}', 'Trade agreement ended: {a} and {b}', v) });
        const by = of.filter((x) => x.kind !== 'trade');
        if (!by.length) continue;
        const w = { a: nameOf(by[0].a), b: nameOf(by[0].b) };
        const both = by.length > 1;
        out.push({ owner, text: on ? (both ? t('Karşılıklı yaptırım: {a} ve {b}', 'Mutual sanctions: {a} and {b}', v) : t('{a}, {b} ülkesine yaptırım uyguluyor', '{a} imposes sanctions on {b}', w))
          : both ? t('Karşılıklı yaptırım kalktı: {a} ve {b}', 'Mutual sanctions lifted: {a} and {b}', v) : t('Yaptırım kalktı: {a} ve {b}', 'Sanctions lifted: {a} and {b}', v) });
      }
    };
    say(fresh, true);
    say(gone, false);
  }
  return out;
}

const wentBack = (before, now) => !!(before && now && before.gameDate && now.gameDate && now.gameDate < before.gameDate);

// Enflasyon farkiyla kayan paralar tek cumlede: izleyicinin kendi parasi once, sonra cok oynayan; en cok FX_DRIFTS para
function driftTexts(drifts, own) {
  const sorted = [...drifts].sort((a, b) => (own.has(b.code) - own.has(a.code)) || Math.abs(b.chg) - Math.abs(a.chg));
  const list = (xs) => {
    const n = xs.length - FX_DRIFTS;
    const more = n <= 0 ? '' : n === 1 ? t(' ve 1 para daha', ' and 1 more currency') : t(' ve {n} para daha', ' and {n} more currencies', { n });
    return xs.slice(0, FX_DRIFTS).map((x) => `${x.code} (${pctText(Math.abs(x.chg))})`).join(', ') + more;
  };
  const lost = sorted.filter((x) => x.chg < 0);
  const won = sorted.filter((x) => x.chg > 0);
  const out = [];
  if (lost.length === 1) out.push(lost[0].text);
  else if (lost.length) out.push(t('Kendiliğinden değer kaybedenler: {l}', 'Lost value by themselves: {l}', { l: list(lost) }));
  if (won.length === 1) out.push(won[0].text);
  else if (won.length) out.push(t('Kendiliğinden değer kazananlar: {l}', 'Gained value by themselves: {l}', { l: list(won) }));
  return out;
}

// Tarih ilerlemeden kasaya giren ya da cikan tutar (verilen borc, takviye, afet, bagis): delegasyon yalniz aylik neti okuyordu
const CASH_PART = 0.001; // kasanin binde birinden kucugu soylenmez
// Nedeni kasa defterinin yeni satirindan, delegenin kendi defterinde okudugu sozle ("Hibe alindi: Turkiye", "Afet yardimi"); satir yoksa ''.
// Toprak devrini ayni bildirimin toprak cumlesi zaten soyler
function cashWhy(was, now, fx, nameOf) {
  const seen = new Set(was.rows);
  const rows = now.rows.filter((r) => !seen.has(r)).map((r) => { try { return JSON.parse(r); } catch { return null; } }).filter((r) => isObj(r) && !r.days && (r.note || r.loan || r.src) && !/^Toprak devri/.test(r.note || ''));
  const texts = [...new Set(rows.map((r) => M.ledgerText(isObj(r.loan) && r.loan.who ? { ...r, loan: { ...r.loan, amt: undefined, perUsd: undefined } } : r,
    { currency: now.cur, symOf: (c) => M.currencyUnit(c, fx), nameOf }).replace(/, $/, '')))];
  return texts.length <= 2 ? texts.join(', ') : '';
}
function cashLines(before, now, nameOf) {
  const out = [];
  for (const [owner, c] of now.cards) {
    const was = before.cards.get(owner);
    if (!was || was.cur !== c.cur || !num(was.budget) || !num(c.budget)) continue;
    const d = c.budget - was.budget;
    if (Math.abs(d) < 1 || Math.abs(d) < CASH_PART * Math.abs(was.budget)) continue;
    const v = { c: nameOf(owner), v: shortMoney(Math.abs(d), c.cur, now.fx) };
    const why = cashWhy(was, c, now.fx, nameOf);
    out.push({ owner, text: (d > 0 ? t('{c} kasasına {v} girdi', '{v} came into the treasury of {c}', v) : t('{c} kasasından {v} çıktı', '{v} left the treasury of {c}', v)) + (why ? ` (${why})` : '') });
  }
  return out;
}

// Saf adim: once ile simdi arasindaki tarih ozeti, kur ve (masa disinda) bag bildirimi. Doner { dateText, fxText, tieText, cashText, lines: [{ owner, text }] }.
// Tarih geri gidince (geri al, son ilerlemeyi geri al) kur ve kasa eski haline doner; bu bir ekonomi olayi degildir, kur satiri yazilmaz:
// Kriz Masasi geri al bildirimini zaten gorur, digerleri tek satirla tarihi ogrenir.
export function econEventStep(before, now, { nameOf = (x) => x, desk = false } = {}) {
  const out = { dateText: '', fxText: '', tieText: '', cashText: '', lines: [] };
  if (!before || !now) return out;
  if (!desk) { // masa islemi kendisi yapti, sonucunu zaten okur
    const ties = tieLines(before, now, nameOf);
    out.tieText = [...new Set(ties.map((l) => l.text))].join('; ');
    out.lines.push(...ties);
    if (before.gameDate === now.gameDate) {
      const cash = cashLines(before, now, nameOf);
      out.cashText = cash.map((l) => l.text).join('; ');
      out.lines.push(...cash);
    }
  }
  if (wentBack(before, now)) {
    if (!desk) out.dateText = t('Oyun tarihi geri alındı: {d}', 'The game date was moved back: {d}', { d: formatGameDate(now.gameDate) || now.gameDate });
    return out;
  }
  // tarih ozeti: yalniz ileri
  if (before.gameDate && now.gameDate && now.gameDate > before.gameDate) {
    const lines = [];
    for (const [owner, c] of now.cards) {
      const was = before.cards.get(owner);
      if (!was) continue;
      const line = dateLine(nameOf(owner), was, c, now.fx);
      if (line) lines.push({ owner, text: line.text, weight: line.weight });
    }
    if (lines.length) {
      // yalniz ilk satirlar sigar: borcu vadesi gelen ve derecesi degisen ulke once ("ve 5 ulke daha"nin arkasinda kalmasin)
      lines.sort((a, b) => b.weight - a.weight);
      const shown = lines.slice(0, DATE_LINES).map((l) => l.text).join('; ');
      const n = lines.length - DATE_LINES;
      const more = n <= 0 ? '' : n === 1 ? t(' ve 1 ülke daha', ' and 1 more country') : t(' ve {n} ülke daha', ' and {n} more countries', { n });
      out.dateText = `${formatGameDate(now.gameDate) || now.gameDate}: ${shown}${more}`;
      out.lines.push(...lines.map(({ owner, text }) => ({ owner, text })));
    }
  }
  // kur bildirimi: %5'ten fazla oynayan para
  const codes = new Set([...Object.keys(isObj(before.fx) && isObj(before.fx.rates) ? before.fx.rates : {}), ...Object.keys(isObj(now.fx) && isObj(now.fx.rates) ? now.fx.rates : {})]);
  const moved = [];
  const drifts = [];
  const said = {}; // kod -> o paranin kendi cumlesi (haber bandi)
  for (const code of [...codes].sort()) {
    const b = rateOf(before.fx, code);
    const a = rateOf(now.fx, code);
    if (b === null || a === null || a === b) continue;
    const chg = changeBetween(b, a);
    if (Math.abs(chg) <= FX_NOTIFY_PCT) continue;
    // K-B: "Kuru belirle" (kalibrasyon) sok referansini da yeni kura ceker; sok degildir, baska sozle soylenir
    const e = isObj(now.fx) && isObj(now.fx.rates) ? now.fx.rates[code] : null;
    const calibrated = !isObj(e) || !num(e.ref) || e.ref === a;
    // SPEC-v40 E-08: ay baslarinda enflasyon farkiyla kendiliginden kaydi
    const e0 = isObj(before.fx) && isObj(before.fx.rates) ? before.fx.rates[code] : null;
    const d1 = isObj(e) ? e.drift || '' : '';
    const d0 = isObj(e0) ? e0.drift || '' : '';
    if (d1 > d0) {
      said[code] = chg < 0 ? t('{c} kendiliğinden {v} değer kaybetti', '{c} lost {v} of its value by itself', { c: code, v: pctText(Math.abs(chg)) })
        : t('{c} kendiliğinden {v} değer kazandı', '{c} gained {v} in value by itself', { c: code, v: pctText(chg) });
      drifts.push({ code, chg, text: said[code] });
    } else {
      said[code] = calibrated ? t('{c} kuru yeniden belirlendi: {r}', 'The {c} rate was set again: {r}', { c: code, r: rateText(code, now.fx, a) })
        : chg < 0 ? t('{c} {v} değer kaybetti', '{c} lost {v} of its value', { c: code, v: pctText(Math.abs(chg)) })
          : t('{c} {v} değer kazandı', '{c} gained {v} in value', { c: code, v: pctText(chg) });
      moved.push(said[code]);
    }
  }
  if (drifts.length) moved.push(...driftTexts(drifts, new Set(desk ? [] : [...now.cards.values()].map((c) => c.cur))));
  if (moved.length) {
    const govs = {};
    for (const [owner, c] of now.cards) govs[owner] = { currency: c.cur, loans: c.loans };
    const hits = debtImpact(govs, before.fx, now.fx);
    const hitText = hits.slice(0, FX_HITS).map((x) => {
      const text = t('{c} dış borç yükü {v}', '{c} external debt burden {v}', { c: nameOf(x.owner), v: pctText(x.pct, { signed: true }) });
      const c = now.cards.get(x.owner);
      const own = [...new Set([c.cur, ...c.loans.map((l) => (isObj(l) ? l.cur : ''))])].map((k) => said[k]).filter(Boolean);
      out.lines.push({ owner: x.owner, text: `${(own.length ? own : moved).join('; ')}: ${text}` });
      return text;
    });
    const rest = hits.length - FX_HITS;
    const more = rest <= 0 ? [] : [rest === 1 ? t('1 ülke daha', '1 more country') : t('{n} ülke daha', '{n} more countries', { n: rest })];
    out.fxText = [...moved, ...hitText, ...more].join('; ');
  }
  return out;
}

let base = null;
let baseDesk = null;
let evBase = null;
let landBase = null;
let timer = null;
const NEWS_MAX = 40;
let news = []; // [{ owner, text, date }], en yenisi sonda; date: haberin oyun tarihi

// Haber bandi icin bir ulkenin son bildirimleri (en yenisi once). Bildirim gelmediyse bos.
export function ecoNews(owner, max = 2) {
  const out = [];
  for (let i = news.length - 1; i >= 0 && out.length < max; i--) if (news[i].owner === owner) out.push(news[i].text);
  return out;
}

// Farklarin ulke basina tek satiri: haber bandi ayni manset dilini kullanir
function remember(diffs) {
  const owners = [];
  for (const d of diffs) {
    const text = M.ecoNotifyText([d], { nameOf: ownerName, currencyOf });
    if (!text) continue;
    news.push({ owner: d.owner, text, date: evBase ? evBase.gameDate : '' });
    owners.push(d.owner);
  }
  if (news.length > NEWS_MAX) news = news.slice(-NEWS_MAX);
  if (owners.length) store.emit('ecoNews', owners);
}

const otherEye = () => (typeof store.isOtherEye === 'function' ? !!store.isOtherEye() : false);
const previewing = () => (typeof store.isPreviewing === 'function' ? !!store.isPreviewing() : false);
const currencyOf = (owner) => { const c = govCardOf(owner); return c && typeof c.currency === 'string' ? M.currencyUnit(c.currency.trim(), fxNow()) : ''; };

function stateNow(desk) {
  return desk ? store.raw : store.view();
}

// Tarih geri gidince o tarihten sonranin haberleri de duser (olmamis sayilan gelecek haber bandinda kalmaz)
function dropFuture(before, now) {
  if (!wentBack(before, now)) return;
  const gone = news.filter((n) => n.date && n.date > now.gameDate);
  if (!gone.length) return;
  news = news.filter((n) => !gone.includes(n));
  store.emit('ecoNews', [...new Set(gone.map((n) => n.owner))]);
}

// Tabani sessizce yeniler (bildirim yok)
function rebase() {
  clearTimeout(timer);
  timer = null;
  const desk = isDesk();
  baseDesk = desk;
  const off = otherEye() || previewing();
  base = off ? null : M.ecoSnapshot(stateNow(desk), { desk });
  const was = evBase;
  evBase = off ? null : econSnapshot(stateNow(desk), { desk });
  landBase = off || desk ? null : landSnapshot(stateNow(desk));
  dropFuture(was, evBase);
  if (desk) keepState(store.raw);
}

function flush() {
  timer = null;
  const desk = isDesk();
  const quiet = otherEye() || previewing() || baseDesk !== desk;
  const r = ecoNotifyStep(base, stateNow(desk), { desk, quiet, nameOf: ownerName, currencyOf });
  base = quiet ? null : r.base;
  baseDesk = desk;
  if (quiet) { rebase(); return; }
  const evNow = econSnapshot(stateNow(desk), { desk });
  const ev = econEventStep(evBase, evNow, { nameOf: ownerName, desk });
  const back = wentBack(evBase, evNow);
  dropFuture(evBase, evNow);
  evBase = evNow;
  const landNow = desk ? null : landSnapshot(stateNow(desk)); // masanin isgal listesi sunucudan gelir: held-watch.js
  const land = landDiff(landBase, landNow);
  landBase = landNow;
  if (desk) keepState(store.raw);
  // tarih ya da kur olayi bu toplamada varsa nedeni (ikonu) olmayan etki satiri ozette zaten var: tekrar edilmez
  const event = !!(ev.dateText || ev.fxText || ev.tieText);
  const diffs = event ? r.diffs.filter((d) => d.itemId) : r.diffs;
  const text = [ev.cashText, diffs.length === r.diffs.length ? r.text : M.ecoNotifyText(diffs, { nameOf: ownerName, currencyOf })].filter(Boolean).join('; ');
  if (!event) rememberLines(ev.lines);
  if (land) {
    remember(diffs);
    bring(() => import('./land-news.js')).then((m) => m.tellLand(land, { extra: text, remember: rememberLines })).catch((e) => { console.error('[toprak haberi]', e); if (text) toast(text, 'info'); });
  } else if (text) {
    remember(diffs);
    const first = diffs.find((d) => d.itemId && d.cause !== 'removed');
    const action = desk && first && store.rawItem && store.rawItem(first.itemId)
      ? { label: t('Haritada göster', 'Show on map'), onClick: () => focusItem(first.itemId) } : null;
    // geri alinip ileri alinan ayni olay (ayni ulkeler, ayni ikon) ust uste yigilmaz: son hali kalir
    toast(text, 'info', undefined, { action, slot: `eco:${diffs.map((d) => `${d.owner}/${d.itemId}`).sort().join()}` });
  }
  if (back) { dropToast('date'); dropToast('moves'); dropToast('fx'); } // geri alinan ilerlemenin ozeti ekranda kalmaz
  if (!event) return;
  rememberLines(ev.lines);
  if (ev.tieText) toast(ev.tieText, 'info', undefined, { slot: 'ties' });
  if (ev.fxText) toast(ev.fxText, 'info', undefined, { slot: 'fx' });
  // SPEC-v44 3.2: masada ayin haberlerinden bulten taslagi
  const write = desk && draftReady() ? { label: t('Bültene yaz', 'Write a bulletin'), onClick: writeDateNews } : null;
  if (ev.dateText) toast(ev.dateText, 'info', undefined, { slot: 'date', action: write });
}

// Tarih ve kur satirlari ulke basina haber bandina (ecoNews)
function rememberLines(lines) {
  const owners = [];
  const fresh = new Set(lines.map((l) => `${l.owner}|${l.text}`)); // geri alinip yinelenen olay ust uste yigilmaz: son hali kalir
  news = news.filter((n) => !fresh.has(`${n.owner}|${n.text}`));
  for (const l of lines) { news.push({ owner: l.owner, text: l.text, date: evBase ? evBase.gameDate : '' }); owners.push(l.owner); }
  if (news.length > NEWS_MAX) news = news.slice(-NEWS_MAX);
  if (owners.length) store.emit('ecoNews', [...new Set(owners)]);
}

// Toplama penceresi (BURST_MS) acik mi: yalniz okur. Duman senaryosu sabit bekleme yerine bunu yoklar (test/v18-duman statik bekcisi).
export function ecoNotifyBusy() { return !!timer; }

// Testler: toplama penceresini beklemeden isler
export function flushEcoNotify() { if (timer) { clearTimeout(timer); flush(); } }

// Baglamsiz cagri hicbir sey kurmaz (test ve modul kaydi)
export function initEcoNotify(c) {
  if (!c || !c.store) return;
  store.on('change', (d) => {
    if (!d || d.meta) return;
    if (d.full || d.preview) { rebase(); return; } // ilk tam durum, yeniden baglanma, onizleme: yalniz taban
    if (!base) { rebase(); return; }
    if (!timer) timer = setTimeout(flush, BURST_MS);
  });
  M.onLinkSwap((apply) => { flushEcoNotify(); apply(); if (base) rebase(); });
  store.on('siegeLoad', () => { if (base) rebase(); });
  store.on('viewAs', rebase);
  store.on('preview', rebase);
  rebase();
}
export const init = initEcoNotify;
