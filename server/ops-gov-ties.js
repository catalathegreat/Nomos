// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Siyaset ve ulkeler arasi islemler (docs/SPEC-v41.md 5.3, 5.4):
//   gov:tie       yaptirim ve ticaret anlasmasi ekle ya da kaldir (settings.ties, shared/ties.js)
//   gov:politics  secim ya da hukumetin dusmesi: yeni hukumet, olay satiri ve siyasi sarsinti tek islemde
//   mirrorRelations (gov:update), lendSide (gov:loan): iki ulkenin kartini birden tutarli yazan yardimcilar
// Hepsi yalniz Kriz Masasi; her islem tek geri al adimi. Kural: once dogrulama, sonra yazim. Butun rakamlar oyun verisidir.
import { NEUTRAL_SCORE } from '../shared/neutral-relations.js';
import { normalizeGameDate } from '../shared/schema.js';
import { normalizeGov, fitLedger, isGovKey, isStateKey, offMap, GOV_LIMITS, POLITICS_TEXT } from '../shared/gov.js';
import { syncAnchors } from '../shared/econ-link.js';
import { perUsd, cardCurrencyCode } from '../shared/fx.js';
import { addTie, removeTie, tieKey, TIE_KINDS, TIES_MAX } from '../shared/ties.js';
import { addShock, CRISIS_ELECTION, CRISIS_GOV_FELL } from '../shared/shocks.js';
import { foldName } from '../shared/party-country.js';
import { fail, isObj, hasOwn, setTitle, normalizeSettings } from './ops-helpers.js';
import { countryNameOf } from './country-names.js';
import { putGov, govName, stampGov, checkCaps } from './ops-gov.js';

const cardsOf = (s) => (isObj(s.govs) ? s.govs : {});
const cardOf = (s, id) => (hasOwn(cardsOf(s), id) && isObj(s.govs[id]) ? s.govs[id] : null);
const todayOf = (s) => normalizeGameDate(s.settings && s.settings.gameDate);

// Var olan ulke kodu ya da devlet ogesi mi
export function ownerExists(s, id) {
  if (typeof id !== 'string' || !isGovKey(id)) return false;
  if (!isStateKey(id)) return !!countryNameOf(id);
  const it = (s.items || []).find((x) => x.id === id);
  return !!it && it.type === 'polygon' && it.kind === 'state';
}

// ---------------------------------------------------------------- yaptirim ve ticaret anlasmasi

// Iki ulke arasinda istenen baglar eklenmis ya da kaldirilmis liste (null: bos). Celisen bag birlikte kalkar: yaptirim uygulanan ulkeyle
// ticaret anlasmasi, anlasma yapilan ulkeye yaptirim surmez
export function nextTies(ties, { a, b, type, on, both, at }) {
  const pair = (kind, x, y) => ({ a: x, b: y, kind });
  const want = [pair(type, a, b), ...(type === 'sanction' && both ? [pair(type, b, a)] : [])];
  let out = ties;
  if (!on) {
    for (const t of want) out = removeTie(out, t);
    return out;
  }
  const other = type === 'trade' ? [pair('sanction', a, b), pair('sanction', b, a)] : [pair('trade', a, b)];
  for (const t of other) out = removeTie(out, t);
  for (const t of want) out = addTie(out, { ...t, ...(at ? { at } : {}) });
  return out;
}

// ---------------------------------------------------------------- alacakli ulke (gov:loan)

// Istenen alacakli: '' (yok) ya da gecerli sahip; gecersizse hata
export function cleanLender(s, borrower, v) {
  if (v === undefined || v === null || v === '') return '';
  if (!ownerExists(s, v)) fail('Alacaklı ülke bulunamadı', 'The lending country was not found');
  if (v === borrower) fail('Ülke kendine borç veremez', 'A country cannot lend to itself');
  return v;
}
// Borcu iki kasada birden oynayacak alacaklinin karti ya da null: karti yok ya da haritada degil (bu durumda faiz de gecmez,
// shared/world-inputs.js lenderIndex): islem bugunku gibi yalniz borclunun kasasinda. "Savaşın ülkelere etkisi" ayarindan bagimsizdir:
// para el degistirir, kaybolmaz
export function lenderCard(s, lender) {
  return lender && !offMap(s, lender) ? cardOf(s, lender) : null;
}
// Alacaklinin kuru hesaplanabiliyor mu (yoksa islem reddedilir: para tek kasada oynayip kaybolmasin)
export function checkLenderRate(s, lender, card, fx) {
  const n = govName(s, lender);
  const code = cardCurrencyCode(card, fx);
  if (!code) fail(`${n.tr}: önce alacaklının para birimini listeden seçin`, `${n.en}: first choose the currency of the lender from the list`);
  if (perUsd(fx, code) === null) fail(`${code} için kur yok: önce kuru belirleyin`, `There is no rate for ${code}: set the rate first`);
}
// Alacaklinin yeni karti yazilir (kasa ve defter satiri cagirandan gelir)
export function putLender(s, r, lender, old, card) {
  const next = fitLedger(stampGov(old, normalizeGov(card, lender), Date.now()));
  checkCaps(s, old, next);
  putGov(s, lender, next);
  r.changed.govs.add(lender);
}

// ---------------------------------------------------------------- dis iliski puani iki yonlu (5.4)

// id kartinda puani degisen ya da yeni eklenen, haritada bagli her ulkenin karti da ayni puani alir (karti varsa). Karsi kartta satir yoksa
// dogar: adi bos, kimligi dolu (ad ekranda haritadan okunur; gizli devletin adi izleyiciye gitmez, shared/visibility.js). Iliskiler bolumu
// gizli olan ulkenin puani, gizlemeyen ulkenin kartina yazilmaz. Silinen satir karsi karti degistirmez. Cagri: gov:update, kart yazildiktan sonra
export function mirrorRelations(s, r, id, old, card, { fx, gameDate }) {
  if (offMap(s, id)) return;
  const rowsOf = (c) => (c && Array.isArray(c.relations) ? c.relations.filter((x) => isObj(x) && x.code) : []);
  const was = new Map(rowsOf(old).map((x) => [x.code, x.score]));
  const now = new Map(rowsOf(card).map((x) => [x.code, x.score]));
  const closed = (c) => Array.isArray(c.secret) && c.secret.includes('relations');
  for (const [code, score] of now) {
    if (code === id || was.get(code) === score || offMap(s, code)) continue;
    const there = cardOf(s, code);
    if (!there || (closed(card) && !closed(there))) continue;
    const rows = Array.isArray(there.relations) ? there.relations : [];
    const n = govName(s, id);
    const names = new Set([foldName(n.tr), foldName(n.en)]);
    let at = rows.findIndex((x) => x.code === id);
    if (at < 0) at = rows.findIndex((x) => !x.code && names.has(foldName(x.name))); // serbest adla yazilmis ayni ulke
    if (at < 0 && score === NEUTRAL_SCORE) continue; // yazilmayan iliski zaten notr (SPEC-v46 O1)
    if (at >= 0 ? rows[at].score === score && rows[at].code === id : rows.length >= GOV_LIMITS.relations) continue;
    const relations = at >= 0 ? rows.map((x, i) => (i === at ? { ...x, code: id, score } : x)) : [...rows, { name: '', code: id, score }];
    let next = normalizeGov({ ...there, relations }, code);
    if (there.model) next = normalizeGov(syncAnchors({ ...there, id: code }, next, { fx, gameDate, state: s }), code);
    next = stampGov(there, next, Date.now());
    try { checkCaps(s, there, next); } catch { continue; } // karsi kart dolu: bu ulkenin yazimi yuzunden dusmez
    putGov(s, code, next);
    r.changed.govs.add(code);
  }
}

// ---------------------------------------------------------------- islemler

const EVENTS = Object.freeze({
  election: { shock: CRISIS_ELECTION, ...POLITICS_TEXT.election },
  fell: { shock: CRISIS_GOV_FELL, ...POLITICS_TEXT.fell },
});

// Olay satirinin metni iki dilde (text, textEn): herkes kendi dilinde okur. Partiler gizli, olaylar aciksa ad yazilmaz
function eventTexts(card, event, names) {
  const secret = Array.isArray(card.secret) ? card.secret : [];
  const open = names.length && !(secret.includes('parties') && !secret.includes('events'));
  const e = EVENTS[event];
  const p = names.join(', ');
  const full = open ? [e.tr[0].replace('{p}', () => p), e.en[0].replace('{p}', () => p)] : null;
  return full && full.every((x) => x.length <= GOV_LIMITS.eventText) ? full : [e.tr[1], e.en[1]];
}

export function registerGovTieOps(H) {
  // { a, b, type: 'sanction' | 'trade', on?: false, both?: true }: yaptirimi a uygular (both: karsilikli), anlasma iki yonludur
  H['gov:tie'] = { admin: true, fn(s, P, op, r) {
    const { a, b, type } = op;
    const on = op.on !== false;
    if (!TIE_KINDS.includes(type)) fail('Geçersiz bağ: yaptırım ya da ticaret anlaşması olmalı', 'Invalid tie: it must be a sanction or a trade agreement');
    if (a === b) fail('Bir ülke kendisiyle bağ kuramaz', 'A country cannot have a tie with itself');
    for (const id of [a, b]) {
      if (!isGovKey(id) || (on && !ownerExists(s, id))) fail('Ülke bulunamadı', 'Country not found');
      if (on && offMap(s, id)) { const n = govName(s, id); fail(`${n.tr} haritada yok`, `${n.en} is not on the map`); }
    }
    const st = isObj(s.settings) ? s.settings : {};
    const ties = Array.isArray(st.ties) ? st.ties : null;
    const next = nextTies(ties, { a, b, type, on, both: op.both === true, at: todayOf(s) });
    const keys = (l) => (l || []).map(tieKey).sort().join();
    const na = govName(s, a);
    const nb = govName(s, b);
    r.target = a;
    setTitle(r, `${na.tr} / ${nb.tr}`, `${na.en} / ${nb.en}`);
    r.fields = [type, on ? 'on' : 'off'];
    if (keys(ties) === keys(next)) {
      if (on && (ties || []).length >= TIES_MAX) fail(`En çok ${TIES_MAX} yaptırım ve anlaşma olabilir`, `There can be at most ${TIES_MAX} sanctions and agreements`);
      r.readOnly = true;
      r.data = { ties: ties || [] };
      return;
    }
    s.settings = normalizeSettings({ ties: next }, st); // anahtar sirasi sabit
    r.changed.session = true;
    r.data = { ties: next || [] };
  } };

  // { id, event: 'election' | 'fell', rows: [{ i, name, inGov, support? }] }: rows kartin parti satirlarini sirasi ve adiyla gosterir
  // (arada baska masa degistirdiyse reddedilir). Verilmeyen satir oldugu gibi kalir; support null: oran silinir.
  H['gov:politics'] = { admin: true, fn(s, P, op, r) {
    const old = typeof op.id === 'string' && isGovKey(op.id) ? cardOf(s, op.id) : null;
    if (!old) fail('Ülke durumu bulunamadı', 'Country status not found');
    if (!hasOwn(EVENTS, op.event)) fail('Geçersiz siyaset işlemi', 'Invalid politics operation');
    if (op.rows !== undefined && op.rows !== null && !Array.isArray(op.rows)) fail('Parti bilgisi geçersiz', 'Invalid party data');
    const parties = (Array.isArray(old.parties) ? old.parties : []).map((p) => ({ ...p }));
    for (const x of op.rows || []) {
      const p = isObj(x) && Number.isInteger(x.i) ? parties[x.i] : null;
      if (!p || (p.name || '') !== x.name) fail('Parti listesi bu arada değişti; pencereyi yenileyip yeniden deneyin', 'The party list changed in the meantime; refresh and try again');
      if (x.inGov === true) p.inGov = true; else delete p.inGov;
      if (x.support === null) delete p.support;
      else if (x.support !== undefined) {
        if (!(typeof x.support === 'number' && x.support >= 0 && x.support <= 100)) fail('Destek 0 ile 100 arasında olmalı', 'Support must be between 0 and 100');
        p.support = x.support;
      }
    }
    const events = Array.isArray(old.events) ? old.events : [];
    if (events.length >= GOV_LIMITS.events) fail(`Olay listesi dolu (${GOV_LIMITS.events}): önce eski bir olayı silin`, `The event list is full (${GOV_LIMITS.events}): delete an old event first`);
    const today = todayOf(s);
    const fx = isObj(s.settings) ? s.settings.fx || null : null;
    const [textTr, textEn] = eventTexts(old, op.event, parties.filter((p) => p.inGov && p.name).map((p) => p.name));
    let card = normalizeGov({ ...old, ...(parties.length ? { parties } : {}), events: [...events, { ...(today ? { date: today } : {}), text: textTr, textEn }] }, op.id);
    if (old.model) card = normalizeGov(syncAnchors({ ...old, id: op.id }, card, { fx, gameDate: today, state: s }), op.id);
    // sarsinti yalniz bagli ekonomide yazilir (savas yorgunluguyla ayni kural, shared/army.js applyLosses)
    if (old.model) card = normalizeGov(addShock(card, 'crisis', EVENTS[op.event].shock, today, op.event), op.id);
    const next = stampGov(old, card, Date.now());
    checkCaps(s, old, next);
    putGov(s, op.id, next);
    r.changed.govs.add(op.id);
    r.target = op.id;
    const name = govName(s, op.id);
    setTitle(r, name.tr, name.en);
    r.fields = [op.event];
    r.mark = { tr: textTr, en: textEn, gov: op.id }; // SPEC-v44 2.4: kronoloji
    r.data = { gov: next };
  } };
}
