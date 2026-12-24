// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulkeler arasi baglar (docs/SPEC-v41.md 5.4), komite geneli:
//   settings.ties: [{ a, b, kind: 'sanction' | 'trade', at?, w? }]
// sanction: a, b'ye uygular. trade: iki yonlu (a < b sirasiyla saklanir). at: baslangic tarihi (yalniz gosterim). w: a'nin ekonomik
// buyuklugunun ikisinin toplamindaki payi (0-1); ay baslarinda sunucu yeniler, yoksa kartlardan hesaplanir. w yalniz Kriz Masasina gider.
// via, over (SPEC-v47 A3): ulkesi birlesip haritadan kalkan yaptirimin kalan ulkedeki hali: via birlesen ulkeler, over bu yaptirimin yerine
// gectigi ticaret anlasmasi (baslangic tarihi ya da ''). more (SPEC-v48 B2): ayni yaptirimi getiren oteki birlesmelerin via listeleri; biri geri
// donunce yaptirim otekiyle surer. Ucu de yalniz Kriz Masasina gider. Oranlar oyun verisidir. Saf modul. Izleyiciye giden liste shared/visibility.js tiesForViewer'dan.
import { isOwnerValue } from './admin1.js';

export const TIE_KINDS = Object.freeze(['sanction', 'trade']);
export const TIES_MAX = 600; // komite basina veri tavani
export const SANCTION_ONE = 0.25; // bir ulkenin yaptirimi hedefin ticaretini en cok bu kadar azaltir
export const SANCTION_ALL = 0.6; // hepsi birlikte
export const SANCTION_SELF = 0.06; // uygulayanin kendi kaybi en cok
export const TRADE_GAIN = 0.15; // ticaret anlasmalarinin toplam kazanci en cok

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const VIA_MAX = 20; // birlesme zinciri
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const tieKey = (t) => `${t.kind}|${t.a}|${t.b}`;
const cleanVia = (v) => (Array.isArray(v) ? [...new Set(v.filter(isOwnerValue))].slice(0, VIA_MAX) : []);
// Bagi kalan ulkeye getiren birlesmeler: [[ulke, ...], ...]; ulkenin kendi baginda bos
const pathsOf = (t) => (t.via ? [t.via, ...(t.more || [])] : []);
// Ayni yol ikinci kez yazilmaz; tek yolda more alani olmaz
function withPaths(t, paths) {
  const { via: _v, more: _m, ...rest } = t; // eslint-disable-line no-unused-vars
  const list = [...new Map(paths.map((p) => [p.join(), p])).values()].slice(0, VIA_MAX);
  return { ...rest, via: list[0], ...(list.length > 1 ? { more: list.slice(1) } : {}) };
}

function normalizeTie(raw) {
  if (!isObj(raw) || !TIE_KINDS.includes(raw.kind) || !isOwnerValue(raw.a) || !isOwnerValue(raw.b) || raw.a === raw.b) return null;
  const flip = raw.kind === 'trade' && raw.b < raw.a;
  const out = { a: flip ? raw.b : raw.a, b: flip ? raw.a : raw.b, kind: raw.kind };
  if (typeof raw.at === 'string' && DATE_RE.test(raw.at)) out.at = raw.at;
  if (typeof raw.w === 'number' && raw.w >= 0 && raw.w <= 1) out.w = Math.round((flip ? 1 - raw.w : raw.w) * 1000) / 1000;
  if (raw.kind === 'sanction' && Array.isArray(raw.via)) {
    const via = cleanVia(raw.via);
    if (via.length) {
      Object.assign(out, withPaths({}, [via, ...(Array.isArray(raw.more) ? raw.more : []).map(cleanVia).filter((p) => p.length)]));
      if (typeof raw.over === 'string' && (raw.over === '' || DATE_RE.test(raw.over))) out.over = raw.over;
    }
  }
  return out;
}
// Ayardan okunan liste: gecersiz satir ve ikinci kez gelen bag duser. Bossa null (ayar yazilmaz)
export function normalizeTies(raw) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  const seen = new Set();
  for (const r of raw) {
    if (out.length >= TIES_MAX) break;
    const t = normalizeTie(r);
    if (!t || seen.has(tieKey(t))) continue;
    seen.add(tieKey(t));
    out.push(t);
  }
  return out.length ? out : null;
}
// Bag ekle (varsa ayni liste) ve kaldir. Doner: yeni liste ya da null (bos)
export const addTie = (ties, tie) => normalizeTies([...(Array.isArray(ties) ? ties : []), tie]);
export function removeTie(ties, tie) {
  const t = normalizeTie(tie);
  return t ? normalizeTies((Array.isArray(ties) ? ties : []).filter((x) => tieKey(x) !== tieKey(t))) : normalizeTies(ties);
}

// from birlesip haritadan kalkti (SPEC-v47 A3): uyguladigi ve gordugu yaptirimlar into'da surer. Kendi baglari listede kalir (haritada olmayan
// ulkenin bagi sayilmaz), ulke geri gelince yeniden isler: leaveTies. Ayni yaptirim into'da varsa tek kalir ve buyukluk payi (w) birlesmis
// ulkeden yeniden bulunur. Yaptirimla ticaret anlasmasi birlikte surmez (gov:tie kurali): anlasma durur, donuste geri gelir
export function joinTies(ties, from, into) {
  let out = Array.isArray(ties) ? ties : [];
  const of = (list, kind, a, b) => list.find((t) => t.kind === kind && (tieKey(t) === tieKey({ kind, a, b }) || (kind === 'trade' && t.a === b && t.b === a)));
  for (const t of out) {
    if (t.kind !== 'sanction' || (t.a !== from && t.b !== from)) continue;
    const [a, b] = [t.a, t.b].map((id) => (id === from ? into : id));
    if (a === b) continue;
    const same = of(out, 'sanction', a, b);
    const paths = (t.via ? pathsOf(t) : [[]]).map((p) => [...p, from]);
    if (same) { out = out.map((x) => { if (x !== same) return x; const { w: _w, ...rest } = x; return x.via ? withPaths(rest, [...pathsOf(x), ...paths]) : rest; }); continue; } // eslint-disable-line no-unused-vars
    const deal = of(out, 'trade', a, b);
    const { w: _w, over: _o, ...rest } = t; // eslint-disable-line no-unused-vars
    out = [...out.filter((x) => x !== deal), { ...withPaths(rest, paths), a, b, ...(deal ? { over: deal.at || '' } : {}) }];
  }
  return normalizeTies(out);
}
// Birlesmis ulke haritaya dondu: yalniz onunla gelen yaptirimlar kalan ulkeden kalkar, yerine gectikleri anlasmalar geri gelir
export function leaveTies(ties, id) {
  const list = Array.isArray(ties) ? ties : [];
  const came = (t) => pathsOf(t).some((p) => p.includes(id));
  if (!list.some(came)) return ties;
  return normalizeTies(list.map((t) => {
    if (!came(t)) return t;
    const left = pathsOf(t).filter((p) => !p.includes(id));
    if (left.length) { const { w: _w, ...rest } = t; return withPaths(rest, left); } // eslint-disable-line no-unused-vars
    return 'over' in t ? { a: t.a, b: t.b, kind: 'trade', ...(t.over ? { at: t.over } : {}) } : null;
  }));
}

// Bir ulkenin ticaretine etkisi: { cut (0-0,6 kayip), gain (0-0,15 kazanc) } ya da null (bagi yok). weigh(tie) -> w ya da null (buyukluk
// bilinmiyor: o bag sayilmaz). impact: "Savaşın ülkelere etkisi"
export function tradeShift(owner, ties, weigh, impact = 1) {
  if (!Array.isArray(ties) || !(impact > 0)) return null;
  let cut = 0;
  let gain = 0;
  let any = false;
  for (const t of ties) {
    if (t.a !== owner && t.b !== owner) continue;
    const w = weigh(t);
    if (w === null || w === undefined) continue;
    any = true;
    const other = t.a === owner ? 1 - w : w; // karsi tarafin payi
    if (t.kind === 'trade') gain += TRADE_GAIN * other;
    else if (t.b === owner) cut += SANCTION_ONE * other;
    else cut += SANCTION_SELF * other;
  }
  if (!any) return null;
  const q = (x) => Math.round(x * 1e6) / 1e6;
  return { cut: q(Math.min(SANCTION_ALL, Math.min(SANCTION_ALL, cut) * impact)), gain: q(Math.min(TRADE_GAIN, Math.min(TRADE_GAIN, gain) * impact)) };
}
