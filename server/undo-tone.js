// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Geri al / ileri al ve tarafin rengi (v50 kol A). Taraf renk degistirince
// cipi onu gosteren her sey izler (shared/party-paint.js partyRecolor). Gecmis bu yuzden rengi degil, rengin NEREDEN geldigini tutar:
//   * Tarafin her renk degisikligi bir SURUMDUR: { c: renk, up: onceki surum, on: uygulanmis mi }. Geri alma surumu kapatir, yineleme acar.
//   * Kayittaki renk ya bir surume baglidir ya da elle secilmistir ('#rrggbb'). Bagli rengin degeri surumden okunur; surum kapaliysa oncekinden.
// Boyama, cizme ve silme adimlari iki ucunun bagini tasir (step.ink), renk adimi actigi surumu (step.vers). Deger her an bagdan ciktigi icin
// masalarin geri ve ileri almalari hangi sirayla gelirse gelsin ayni yere varir; gecmiste hicbir kayit yeniden boyanmaz.
// Baglama kurali: renk adiminin boyadigi o surume baglanir. Cizilen ya da boyanan, o rengi o an TEK bir taraf tasiyorsa onun bugunku surumune;
// iki taraf tasiyorsa kimin oldugu belirsizdir, elle secilmis sayilir. Rengi (ikonda tarafi da) ayni kalan kayit boyanmamistir, bagi
// oynamaz. Ikonun tarafi yazilidir, belirsiz olmaz. Renk geri alinirken baska bir taraf o rengi tasiyorsa arada eklenene dokunulmaz; adimin
// kendi boyadigi yine doner.
import { normalizeHex } from '../shared/schema.js';
import { NEUTRAL_PARTY_COLOR, bareLand, flatStyle, followsColor, takesPartyStyle } from '../shared/party.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const dyes = (step) => step.kind === 'party:update' || step.kind === 'party:link';
export const inked = (e) => e.coll === 'items' || e.coll === 'countries';
// Rengin durabildigi yerler: ikonun rengi, cizimin ve ulkenin stili, ulkenin taslagindaki stil (kendi basina sayilir)
const [ICON, STYLE, DRAFT] = [['icon'], ['style'], ['pending', 'style']];
const SPOTS = { items: [ICON, STYLE], countries: [STYLE, DRAFT] };
const keyOf = (id, p) => (p === DRAFT ? `${id} taslak` : id);
const inkAt = (x, p) => p.reduce((o, k) => (isObj(o) ? o[k] : undefined), x);
const setAt = (x, [k, ...rest], v) => ({ ...x, [k]: rest.length ? setAt(x[k], rest, v) : v });
// Etiketten gelen renk, ikonun ve metnin stili tarafin olamaz; ulke kaydinda tur yoktur
function hexAt(x, p) {
  if (!x || (p === ICON ? x.type !== 'marker' : p === STYLE && x.type && !takesPartyStyle(x))) return '';
  const ink = inkAt(x, p);
  return isObj(ink) && !ink.paletteId ? hexOf(ink.color) : '';
}
// Ayni renk binlerce ogede: bir kez cozulur
const known = new Map();
function hexOf(v) {
  let hex = known.get(v);
  if (hex === undefined) { if (known.size > 2000) known.clear(); known.set(v, hex = normalizeHex(v)); }
  return hex;
}
function recolor(x, p, hex) {
  const ink = inkAt(x, p);
  return setAt(x, p, { ...ink, color: hex, ...(hexOf(ink.border) === hexOf(ink.color) && p !== ICON ? { border: hex } : {}) });
}

// Dosyadan donen ikon satirinda (undo-pack.js) kaydin yalniz renk alanlari bilinir
function stubOf(e, end) {
  if (!e.cut || e.coll !== 'items') return e[end];
  const at = (...p) => (e.cut.cuts.find((c) => c.p.length === p.length && c.p.every((k, i) => k === p[i])) || {})[end === 'before' ? 'b' : 'a'];
  const part = (k) => ({ color: at(k, 'color'), border: at(k, 'border'), paletteId: at(k, 'paletteId') });
  return { type: at('type'), factionId: at('factionId'), icon: part('icon'), style: part('style') };
}

// ---------------------------------------------------------------- surumler ve baglar

// Bag bir yoldur: 'surum', 'surum<bag' ya da '#rrggbb'. Surum kapaliysa yolun gerisine, gerisi yoksa surumun oncekine (up) bakilir. Yol yalniz
// kayit surume oncekinden baska yerden geldiyse yazilir: taraf belirsiz ya da baskasinin rengindeki kaydi boyadi. '#rrggbb<bag': geri
// alinirken belirsiz diye yerinde birakilan; elle secilmis gibi durur, nereden geldigini unutmaz.
// vers: kimlik -> { c, up, on, stay?, own? }. Tarafin ilk rengi kendi kimligiyle, sonrakiler 'taraf:sira' ile durur; head: tarafin bugunku
// surumu. stay: renk degisirken izlemeyip onceki surumde kalan yerler; own: adimin kaydinda olmayip onunla boyanan (yinelemede katilan, arada degisip geri gelen).
// wear: yalniz kuraldan ayrilan baglar, yer -> bag.
export const newBook = () => ({ n: 0, vers: new Map(), head: new Map(), wear: new Map() });
const tag = (set, key) => { (set || (set = new Set())).add(key); return set; };
const cutAt = (t) => { const i = t.indexOf('<'); return i < 0 ? [t, ''] : [t.slice(0, i), t.slice(i + 1)]; };
const topOf = (t) => cutAt(t)[0];
const partyOf = (t) => topOf(t).split(':')[0];
const hand = (t) => !t || (t[0] === '#' && t.length === 7); // elle secilmis: adima ve dosyaya yazilmaz, kaydin renginden bilinir
const below = (book, t) => { const [top, rest] = cutAt(t); return rest || (top[0] !== '#' && (book.vers.get(top) || {}).up) || ''; };
const join = (book, id, t) => (t === book.vers.get(id).up ? id : `${id}<${t}`);
const off = (book, t) => { const v = book.vers.get(topOf(t)); return !!v && !v.on; };

// Taraflarin bir andaki renkleri ve surumleri
export function viewOf(book, factions) {
  const [byId, by] = [new Map(), new Map()];
  for (const f of factions || []) {
    const hex = normalizeHex(f.color);
    const head = book.head.get(f.id) || f.id;
    const v = book.vers.get(head);
    if (v && v.c !== hex) addVersion(book, f.id, hex); // rengi gecmisin gormedigi bir yoldan degismis
    byId.set(f.id, { hex, head: book.head.get(f.id) || f.id });
    if (hex) by.set(hex, [...(by.get(hex) || []), f.id]);
  }
  return { byId, by };
}
function addVersion(book, party, hex, was) {
  const up = book.head.get(party) || party;
  if (up === party && !book.vers.has(party)) book.vers.set(party, { c: was || '', up: '', on: true });
  const id = `${party}:${++book.n}`;
  book.vers.set(id, { c: hex, up, on: true });
  book.head.set(party, id);
  return id;
}
// Bagin bugun dayandigi yer: yoldaki ilk acik surum ya da elle secilmis renk
function restOf(book, t) {
  while (t && off(book, t)) t = below(book, t);
  return t;
}
function valueOf(book, view, t) {
  const top = topOf(restOf(book, t));
  return top[0] === '#' || !top ? top : (book.vers.get(top) || {}).c || (view.byId.get(top) || {}).hex || '';
}
const passes = (book, t, top) => { while (t && topOf(t) !== top) t = below(book, t); return !!t; };
// Iki bag ayni tarafin renk degisiklikleriyle mi ayriliyor? Biri otekinin yolundaysa kaydi arada kimse elle boyamamistir
function kin(book, a, b) {
  const [x, y] = [a, b].map((t) => (t[0] === '#' && below(book, t)) || t); // yerinde birakilan, geldigi bagla sayilir
  return passes(book, x, topOf(restOf(book, y))) || passes(book, y, topOf(restOf(book, x)));
}
// Kuralin verdigi bag (dosya basi)
function tieOf(view, x, p) {
  const hex = hexAt(x, p);
  if (!hex) return '';
  if (p === ICON) { const f = view.byId.get(x.factionId); return f && followsColor(x, x.factionId, f.hex) ? f.head : hex; }
  const worn = view.by.get(hex) || [];
  const ink = inkAt(x, p);
  return worn.length === 1 && flatStyle(ink) && !(x.type && x.kind !== 'state' ? hex === NEUTRAL_PARTY_COLOR : bareLand(ink)) ? view.byId.get(worn[0]).head : hex;
}
const plain = (book, t) => { while (t && !t.includes('<') && off(book, t)) t = book.vers.get(t).up; return t; }; // kapali surumun yolu yoksa bag oncekinindir
// Kaydin bugunku bagi. Yazili bag rengi tutmuyorsa (gecmise girmeyen bir islem boyamis) kural gecerlidir
function tieNow(book, view, x, p, key) {
  const hex = hexAt(x, p);
  const t = hex && plain(book, book.wear.get(key));
  return t && valueOf(book, view, t) === hex && (p !== ICON || t[0] === '#' || partyOf(t) === x.factionId) ? t : tieOf(view, x, p);
}

// Renklerinden biri bu renklerden olan ya da yazili bagi olan her yer: fn(coll, id, kayit, yer, anahtar)
function eachSpot(book, s, hexes, also, fn) {
  const hot = (ink) => isObj(ink) && hexes.has(hexOf(ink.color));
  const { wear } = book;
  for (const x of s.items || []) {
    const p = x.type === 'marker' ? ICON : STYLE;
    if ((hot(x[p[0]]) || wear.has(x.id) || also.has(x.id)) && hexAt(x, p)) fn('items', x.id, x, p, x.id);
  }
  for (const [id, x] of Object.entries(s.countries || {})) for (const p of SPOTS.countries) {
    const ink = inkAt(x, p);
    if (ink && (hot(ink) || wear.has(keyOf(id, p)) || also.has(id)) && hexAt(x, p)) fn('countries', id, x, p, keyOf(id, p));
  }
}

function wearTie(book, view, key, tie, x, p) {
  const t = plain(book, tie);
  if (!x || !t || t === tieOf(view, x, p)) book.wear.delete(key); else book.wear.set(key, t);
}
// Taraflar degisince (renk, ekleme, silme) bir rengi tasiyan taraflar oynar ve kural baska sonuc verir: dokunulmayan kayit bagini korur. Yalniz
// kuraldan ayrilan yazilir. ties: adimin verdigi baglar, anahtar -> { x, p, t }; seen: zaten gezilmis renkler; fresh: yeni surumler
export function keepTies(book, was, view, s, ties, { seen = new Set(), fresh = [] } = {}) {
  for (const [key, { x, p, t }] of ties) wearTie(book, view, key, t, x, p);
  if (was === view) return;
  const moved = new Set([...was.by.keys(), ...view.by.keys()].filter((h) => !seen.has(h) && `${was.by.get(h)}` !== `${view.by.get(h)}`));
  if (moved.size) eachSpot(book, s, moved, new Set(), (coll, id, x, p, key) => {
    if (ties.has(key)) return;
    const t = tieNow(book, was, x, p, key);
    const top = topOf(restOf(book, t));
    for (const v of fresh) if (top === v.up) v.stay = tag(v.stay, key);
    wearTie(book, view, key, t, x, p);
  });
}

// ---------------------------------------------------------------- yeni hamle

const recolored = (view, factions) => (factions || []).map((f) => ({ id: f.id, from: (view.byId.get(f.id) || {}).hex, to: normalizeHex(f.color) })).filter((m) => m.from && m.to && m.from !== m.to);
const sameInk = (a, b, p) => hexAt(a, p) === hexAt(b, p) && (p !== ICON || (a.factionId || '') === (b.factionId || ''));
// Islemden sonra cagrilir (geri alinmayan islemde de, taraflar degistiyse). before: islem oncesi { items, countries, factions }; ents: degisen
// kayitlar. Boyama, rengin gercekten degismesidir: panel her ayarda (kalinlik, opaklik, boyut) rengi de gonderir. Doner: adima yazilacak { ink, vers? }
export function noteOp(book, before, s, ents) {
  const was = viewOf(book, before.factions);
  const spots = ents.filter(inked).flatMap((e) => SPOTS[e.coll].filter((p) => hexAt(e.before, p) || hexAt(e.after, p))
    .map((p) => ({ e, p, key: keyOf(e.id, p), t: tieNow(book, was, e.before, p, keyOf(e.id, p)) })));
  const moved = before.factions === s.factions ? [] : recolored(was, s.factions).map((m) => ({ ...m, ver: addVersion(book, m.id, m.to, m.from) }));
  for (const [id, f] of was.byId) if (!book.vers.has(id) && !(s.factions || []).some((x) => x.id === id)) book.vers.set(id, { c: f.hex, up: '', on: true }); // silinen taraf
  const view = before.factions === s.factions ? was : viewOf(book, s.factions);
  const fresh = moved.map((m) => book.vers.get(m.ver));
  const ink = new Map();
  const ties = new Map();
  for (const { e, p, key, t } of spots) {
    const [a, b] = [e.before, e.after];
    const by = moved.filter((m) => a && b && hexAt(a, p) === m.from && hexAt(b, p) === m.to && (p !== ICON || b.factionId === m.id));
    const m = by.find((x) => partyOf(t) === x.id) || by[0];
    const next = m ? join(book, m.ver, t) : a && b && sameInk(a, b, p) ? t : tieOf(view, b, p); // rengi oynamayan boyanmis sayilmaz
    ties.set(key, { x: b, p, t: next });
    const touched = !a || !b || SPOTS[e.coll].some((q) => a[q[0]] !== b[q[0]]) || a.factionId !== b.factionId;
    if (!m && touched && !(hand(t) && hand(next))) ink.set(key, [t, next]);
  }
  keepTies(book, was, view, s, ties, { fresh });
  return { ink, ...(moved.length ? { vers: moved.map((m) => [m.ver, 0]) } : {}) };
}
// Birlesen adim (yazarken ardisik guncelleme; kayitlari birlesmis gelir): onceki uc prev'in, sonraki step'in. Basladigi renge donen
// boyanmamistir. Bir ucu iki adimdan yalniz biri yazmis olabilir: yazilmayan uc elle secilmis renktir, kaydin kendisinden okunur; bitisik
// ucu surume bagliysa o adim bu yere hic dokunmamistir, bag surer
const colored = (e, key) => SPOTS[e.coll].some((p) => keyOf(e.id, p) === key && (hexAt(e.before, p) || hexAt(e.after, p)));
export function mergeInk(book, s, prev, step) {
  const view = viewOf(book, s.factions);
  for (const e of prev.ents.filter(inked)) for (const p of SPOTS[e.coll]) {
    const key = keyOf(e.id, p);
    const [one, two] = [prev.ink.get(key), step.ink.get(key)];
    const [was, now] = [hexAt(e.before, p), hexAt(e.after, p)];
    if (!one && !two) continue;
    if (!was && !now) { // iki ucunda da renk yok (etiket, olmayan taslak): aradaki bag adimda kalmaz; ikonun ve stilin anahtari ayni
      if (!colored(e, key)) prev.ink.delete(key);
      continue;
    }
    const first = one ? one[0] : hand(two[0]) ? was : two[0];
    let last = two ? two[1] : hand(one[1]) ? now : one[1];
    if (was && now && sameInk(e.before, e.after, p)) wearTie(book, view, key, last = first, e.after, p);
    if (hand(first) && hand(last)) prev.ink.delete(key); else prev.ink.set(key, [first, last]);
  }
  if (step.vers) prev.vers = [...(prev.vers || []), ...step.vers];
}
// Eski surumun yazdigi adim baglarini bilmez: bugunku taraflara gore
export function oldInk(step, factions) {
  step.ink = new Map();
  if (!step.ents.some(inked)) return;
  const view = viewOf(newBook(), factions);
  for (const e of dyes(step) ? [] : step.ents.filter(inked)) for (const p of SPOTS[e.coll]) {
    const two = ['before', 'after'].map((end) => { const x = stubOf(e, end); return x ? tieOf(view, x, p) : ''; });
    if (!two.every(hand)) step.ink.set(keyOf(e.id, p), two);
  }
}

// ---------------------------------------------------------------- geri ve ileri alma

// Renk disindaki adim: kaydi taraflari arada boyadiysa adimin bekledigi hal (e[A]) ve yazacagi hal (e[B]) bugunku renge gelir
const endsOf = (step, key, e, p, A) => {
  const own = step.ink && step.ink.get(key);
  return A === 'after' ? [own ? own[1] : hexAt(e.after, p), own ? own[0] : hexAt(e.before, p)] : [own ? own[0] : hexAt(e.before, p), own ? own[1] : hexAt(e.after, p)];
};
export function rebase(book, view, step, e, A, B, now) {
  for (const p of SPOTS[e.coll]) {
    const key = keyOf(e.id, p);
    const [a, b] = [hexAt(e[A], p), hexAt(e[B], p)];
    if (!a && !b) continue;
    const [from, to] = endsOf(step, key, e, p, A);
    const today = now ? hexAt(now, p) : '';
    const same = a && today && from && kin(book, tieNow(book, view, now, p, key), from);
    const tied = a && b && from === to && sameInk(e[A], e[B], p); // adim rengi yazmamis
    if (same && a !== today) (step.ink || (step.ink = new Map())).set(key, A === 'after' ? [to, from] : [from, to]); // kaydin rengi artik bagi soylemez
    if (same && a !== today) e[A] = recolor(e[A], p, today);
    if (tied) { if (same && b !== today) e[B] = recolor(e[B], p, today); continue; }
    const next = b && !hand(to) ? valueOf(book, view, to) : '';
    if (next && next !== b) e[B] = recolor(e[B], p, next);
  }
}
// Yazilan kaydin yeni baglari; adim iki ucunda duranlari bilir. Doner: keepTies'in ties'i
export function tiesOf(book, view, step, plan, A) {
  const out = new Map();
  const at = A === 'after' ? 1 : 0;
  for (const { e, now, to: x } of plan) for (const p of inked(e) ? SPOTS[e.coll] : []) {
    const key = keyOf(e.id, p);
    const hex = hexAt(x, p);
    if (!hex && !hexAt(now, p)) continue;
    const [from, to] = endsOf(step, key, e, p, A);
    const today = now ? tieNow(book, view, now, p, key) : '';
    if (now && x && from === to && sameInk(now, x, p)) { out.set(key, { x, p, t: today }); continue; } // adim rengi yazmamis
    const ends = [];
    ends[at] = today;
    ends[1 - at] = hex && valueOf(book, view, to) === hex ? to : hex;
    out.set(key, { x, p, t: ends[1 - at] });
    if (!ends.every(hand)) step.ink = (step.ink || new Map()).set(key, ends); else if (step.ink) step.ink.delete(key);
  }
  return out;
}

// Adimin rengini degistirdigi taraflar, A ucundan B ucuna: [{ id, from, to }]
export const partiesOfDye = (step, A, B) => step.ents.filter((e) => e.coll === 'factions' && e[A] && e[B])
  .map((e) => ({ id: e.id, from: normalizeHex(e[A].color), to: normalizeHex(e[B].color) })).filter((m) => m.from && m.to && m.from !== m.to);

// Rengi donen taraflar (moved): surumleri kapanir ya da acilir, onlara bagli her sey birlikte yazilir. view: adimdan onceki taraflar. Doner:
// { plan (join: adimin kendi kaydi degil), lost: adimin boyayip arada baskasinin degistirdigi, ties, seen: gezilen renkler }
export function dyeStep(book, view, s, step, dir, moved, ents) {
  const [A, B] = dir === 'undo' ? ['after', 'before'] : ['before', 'after'];
  const own = new Map(ents.map((e) => [e.id, e]));
  const others = (hex) => (view.by.get(hex) || []).some((id) => !moved.some((m) => m.id === id));
  const seen = new Set(moved.flatMap((m) => [m.from, m.to]));
  const turns = moved.map((m) => {
    const list = (step.vers || []).filter(([id]) => partyOf(id) === m.id);
    const ids = list.map(([id]) => id);
    const vs = ids.map((id) => book.vers.get(id));
    const on = (dir === 'redo') !== !!(list[0] && list[0][1]);
    const { head } = view.byId.get(m.id);
    for (const v of vs) if (v) seen.add(v.c);
    return { m, ids, vs, on, head, clean: !!vs.length && vs.every((v) => v && v.on !== on) && (on ? vs[0].up : ids.at(-1)) === head };
  });
  for (const u of turns) if (!u.clean) u.ver = addVersion(book, u.m.id, u.m.to, u.m.from); // masalar rengi arada ust uste degistirmis (ya da eski surumun adimi)
  const spots = [];
  eachSpot(book, s, seen, own, (coll, id, x, p, key) => {
    let t = tieNow(book, view, x, p, key);
    const rest = topOf(restOf(book, t));
    for (const { ids, vs, on, clean, ver, head, m } of turns) {
      if (!clean) {
        const mine = step.vers ? rest === head : own.has(id) && hexAt(x, p) === m.from && (p !== ICON || x.factionId === m.id);
        const v = book.vers.get(ver);
        if (mine) { t = join(book, ver, t); v.own = tag(v.own, key); } else if (rest === head) v.stay = tag(v.stay, key);
      } else if (on) {
        vs.forEach((v, i) => {
          if (t[0] === '#' && topOf(below(book, t)) === ids[i]) { t = below(book, t); return; }
          if (passes(book, t, ids[i])) return;
          if ((t !== v.up && topOf(restOf(book, t)) !== v.up) || (v.stay && v.stay.has(key))) return;
          t = join(book, ids[i], t);
          if (!own.has(id)) v.own = tag(v.own, key);
        });
      } else {
        vs.forEach((v, i) => { if (rest === v.up) v.stay = tag(v.stay, key); else if (v.stay && passes(book, t, ids[i])) v.stay.delete(key); }); // yinelemede kim katilmayacak
        if (p !== ICON && ids.includes(rest) && !own.has(id) && !vs.some((v) => v.own && v.own.has(key)) && others(m.from)) t = `${book.vers.get(rest).c}<${restOf(book, t)}`;
      }
    }
    spots.push({ coll, id, x, p, key, t });
  });
  for (const { m, ids, vs, on, clean, ver } of turns) {
    if (clean) {
      for (const v of vs) v.on = on;
      book.head.set(m.id, on ? ids.at(-1) : vs[0].up);
    } else step.vers = [...(step.vers || []).filter(([id]) => partyOf(id) !== m.id), [ver, dir === 'undo' ? 1 : 0]];
  }
  const next = viewOf(book, (s.factions || []).map((f) => { const m = moved.find((x) => x.id === f.id); return m ? { ...f, color: m.to } : f; }));
  const out = new Map();
  const ties = new Map();
  for (const { coll, id, x, p, key, t } of spots) {
    const hex = valueOf(book, next, t);
    const e = own.get(id);
    const at = out.get(id);
    let to = at ? at.to : x;
    if (hex && hex !== hexAt(x, p)) {
      to = recolor(to, p, hex);
      const [a, b] = e ? [inkAt(stubOf(e, A), p), inkAt(stubOf(e, B), p)] : []; // kenar rengi adimdan onceki gibi
      if (a && b && b.border !== undefined && hexOf(b.color) === hex && hexOf(a.border) === hexOf(inkAt(x, p).border)) to = setAt(to, p, { ...inkAt(to, p), border: b.border });
      out.set(id, { e: e || { coll, id, [A]: x, [B]: to }, now: x, to, tint: true, ...(e ? {} : { join: true }) });
    }
    ties.set(key, { id, x, p, t });
  }
  for (const v of ties.values()) if (out.has(v.id)) v.x = out.get(v.id).to;
  const lost = ents.filter((e) => !out.has(e.id));
  for (const e of lost) for (const u of turns) for (const v of u.clean ? u.vs : [book.vers.get(u.ver)]) for (const p of SPOTS[e.coll]) v.own = tag(v.own, keyOf(e.id, p));
  return { plan: [...out.values()], lost, ties, seen };
}

// ---------------------------------------------------------------- dosya

// Ayni bagi tasiyanlar birlikte yazilir: { bag: [anahtar] }
function grouped(pairs) {
  const out = {};
  for (const [key, t] of pairs) if (t) (Object.hasOwn(out, t) ? out[t] : (out[t] = [])).push(key);
  return out;
}
const ungroup = (o, fn) => { for (const [t, keys] of Object.entries(isObj(o) ? o : {})) for (const k of Array.isArray(keys) ? keys : []) if (typeof k === 'string') fn(k, t); };
export const packInk = (ink) => (ink ? { b: grouped([...ink].map(([k, v]) => [k, v[0]])), a: grouped([...ink].map(([k, v]) => [k, v[1]])) } : undefined);
export function readInk(o) {
  const ink = new Map();
  ['b', 'a'].forEach((end, i) => ungroup(o[end], (k, t) => { if (!ink.has(k)) ink.set(k, ['', '']); ink.get(k)[i] = t; }));
  return ink;
}
export const readVers = (v) => (Array.isArray(v) && v.length && v.every((x) => Array.isArray(x) && typeof x[0] === 'string') ? v.map(([id, inv]) => [id, inv ? 1 : 0]) : null);
const SETS = ['stay', 'own'];
export function packBook(book) {
  if (!book.vers.size && !book.wear.size) return undefined;
  return {
    n: book.n, head: Object.fromEntries(book.head), wear: grouped(book.wear),
    vers: Object.fromEntries([...book.vers].map(([id, v]) => [id, { c: v.c, up: v.up, ...(v.on ? {} : { off: 1 }),
      ...Object.fromEntries(SETS.filter((k) => v[k] && v[k].size).map((k) => [k, [...v[k]]])) }])),
  };
}
export function readBook(raw) {
  const book = newBook();
  if (!isObj(raw) || !Number.isInteger(raw.n) || !isObj(raw.vers)) return book;
  book.n = raw.n;
  for (const [id, v] of Object.entries(raw.vers)) {
    if (!isObj(v) || typeof v.c !== 'string' || typeof v.up !== 'string') return newBook();
    const o = { c: v.c, up: v.up, on: !v.off };
    for (const k of SETS) if (Array.isArray(v[k])) o[k] = new Set(v[k]);
    book.vers.set(id, o);
  }
  for (const [id, t] of Object.entries(isObj(raw.head) ? raw.head : {})) if (book.vers.has(t)) book.head.set(id, t);
  ungroup(raw.wear, (k, t) => book.wear.set(k, t));
  return book;
}
// Dosya gec okundu (kilitliydi): o ana kadarki adimlar (steps) sifirdan saymisti, kayitli surumlerin ustune biner
export function joinBooks(saved, live, steps) {
  const one = (t) => (t[0] === '#' ? t : !t.includes(':') ? saved.head.get(t) || t : `${partyOf(t)}:${Number(t.split(':')[1]) + saved.n}`);
  const as = (t) => (t ? t.split('<').map(one).join('<') : t);
  for (const [id, v] of live.vers) if (id.includes(':') || !saved.vers.has(id)) saved.vers.set(as(id), { ...v, up: as(v.up) });
  for (const [id, t] of live.head) saved.head.set(id, as(t));
  for (const [k, t] of live.wear) saved.wear.set(k, as(t));
  for (const st of steps) {
    if (st.ink) st.ink = new Map([...st.ink].map(([k, two]) => [k, two.map(as)]));
    if (st.vers) st.vers = st.vers.map(([id, inv]) => [as(id), inv]);
  }
  saved.n += live.n;
  return saved;
}
