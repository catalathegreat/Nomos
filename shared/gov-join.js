// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birlestirilen iki ulkenin durumunun katilmasi (docs/SPEC-v40.md
// 4, B-01). Saf modul: sunucu (server/gov-join.js) hesabi, istemci (birlestirme penceresi) ayni kuralla "ne katilir" bilgisini kurar.
// Butun tutarlar komitenin kurgusudur.
import { conv, cardCurrencyCode } from './fx.js';
import { effectField } from './effects.js';
import { ECONOMY_AMOUNT_MAX } from './economy.js';
import { partyCountryIndex } from './party-country.js';

// Toplanan alanlar. Oranlar, ucretler ve dereceler kalan ulkeninki kalir.
export const JOIN_MONEY = Object.freeze(['gdp', 'budget', 'exports', 'imports', 'debt', 'debtDue', 'debtLimit']);
export const JOIN_PEOPLE = Object.freeze(['population', 'laborForce', 'employed', 'subsistence', 'unemployed', 'dependents']);
export const JOIN_FLOWS = Object.freeze(['baseIncome', 'baseExpense']);

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// Katilan ulkenin 1 birim parasi kalan ulkenin parasiyla kac eder. Ayni para (ikisi de bos ya da ayni eski ad dahil) 1; kodlardan biri
// ya da kuru yoksa null: para katilmaz.
export function joinFactor(from, into, fx) {
  const cur = (c) => (isObj(c) && typeof c.currency === 'string' ? c.currency.trim() : '');
  if (cur(from) === cur(into)) return 1;
  const a = cardCurrencyCode(from, fx);
  const b = cardCurrencyCode(into, fx);
  if (!a || !b) return null;
  const f = conv(1, a, b, fx);
  return num(f) && f > 0 ? f : null;
}

// Kartta toplanacak para var mi (kasa, GSYIH, borc, taban gelir ve gider)
export function hasMoney(card) {
  if (!isObj(card)) return false;
  const e = isObj(card.econ) ? card.econ : {};
  return JOIN_MONEY.some((k) => num(e[k]) && e[k] !== 0) || JOIN_FLOWS.some((k) => num(card[k]) && card[k] !== 0);
}

// Birlestirme penceresinin bilgisi. state: { govs, items }, fx: kur tablosu. Doner:
// { any: katilacak bir sey var, cards: iki tarafin da karti var, facilities: gecen tesis sayisi, money: para katilir,
//   noRate: para oldugu halde kur yok, secret: katilan ulkenin gizli ekonomisi kalan ulkede acikti }
export function joinInfo(state, from, into, fx) {
  const govs = state && isObj(state.govs) ? state.govs : {};
  const a = isObj(govs[from]) ? govs[from] : null;
  const b = isObj(govs[into]) ? govs[into] : null;
  const items = state && Array.isArray(state.items) ? state.items : [];
  const facilities = items.filter((it) => it && isObj(it.economy) && it.economy.owner === from).length;
  const cards = !!(a && b);
  const rate = cards ? joinFactor(a, b, fx) : null;
  const hid = (c) => Array.isArray(c.secret) && c.secret.includes('econ');
  // SPEC-v49: GSYIH'si girilmemis tarafin payi gelirinden (o da yoksa giderinden) hesaplanir; ikisi de yoksa toplam yalniz oteki taraftandir
  const lone = cards && rate !== null ? [a, b].filter((c) => !(isObj(c.econ) && num(c.econ.gdp))) : [];
  const gdp = lone.length !== 1 ? '' : [lone[0].baseIncome, lone[0].baseExpense].some((v) => num(v) && v > 0) ? 'est' : 'part';
  return {
    any: cards || facilities > 0, cards, facilities, money: cards && rate !== null,
    noRate: cards && rate === null && hasMoney(a), secret: cards && hid(a) && !hid(b), ...(gdp ? { gdp, blank: lone[0] === a ? 'from' : 'into' } : {}),
  };
}

const tidy = (v) => (Math.abs(v) >= 1000 ? Math.round(v) : Math.round(v * 100) / 100);
// Tesisin yeni sahibi: rakamlari sahibinin parasiyladir, kur varsa cevrilir (yoksa sayi oldugu gibi kalir)
export function moveFacility(it, into, factor) {
  const economy = { ...it.economy, owner: into };
  if (factor !== null && factor !== 1) {
    const cap = (v) => Math.min(ECONOMY_AMOUNT_MAX * 0.999, tidy(v * factor));
    for (const k of ['income', 'upkeep']) if (num(economy[k])) economy[k] = cap(economy[k]);
    if (Array.isArray(economy.effects)) {
      economy.effects = economy.effects.map((e) => {
        const f = effectField(e.section, e.key);
        return f && f.type === 'money' ? { ...e, amount: Math.sign(e.amount) * cap(Math.abs(e.amount)) } : e;
      });
    }
  }
  return { ...it, economy };
}

// Kalkan ulkenin yerine gecen ulkeye tasinan baglar (yazmaz): { factions (yeni liste), parties (degisen taraflar), govs: Map(ucuncu
// ulke -> alacaklisi degisen kart) }. Birlesmede ve butun toprak yeni devlete gecince
export function joinLinks(state, from, into) {
  const factions = Array.isArray(state.factions) ? state.factions : [];
  const parties = partyCountryIndex(state, { keep: from }).partiesOf(from);
  const mine = new Set(parties);
  const govs = new Map();
  for (const [id, card] of Object.entries(isObj(state.govs) ? state.govs : {})) {
    if (id === from || id === into || !isObj(card) || !Array.isArray(card.loans) || !card.loans.some((l) => l && l.lender === from)) continue;
    govs.set(id, { ...card, loans: card.loans.map((l) => (l && l.lender === from ? { ...l, lender: into } : l)) });
  }
  return { factions: mine.size ? factions.map((f) => (mine.has(f.id) ? { ...f, country: into } : f)) : factions, parties, govs };
}
