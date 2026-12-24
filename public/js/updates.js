// "Gelismeler" sekmesinin saf hesabi (docs/SPEC-v9.md 2.2). Kurgusal Model BM kriz haritasi oyunu.
// DOM yok, ag yok: Node testinde dogrudan sinanir (test/aksam-delege.test.js).
//
// Izlenen varliklar gorunumdeki (store.view()) ogeler, ulke degisiklikleri ve bultenlerdir. Anahtar turle birlikte:
// 'i:<oge>', 'c:<ulke kodu>', 'b:<bulten>'. Damga updatedAt'tir (yoksa createdAt, o da yoksa 0).
// 'p:<anlasma>' (v49 Z-4): anlasmanin saati yoktur, damgasi suruyorsa 0, sona erdiyse 1. Kaldirilan kayit soylenmez. Listeye "Yeni" diye
// giren ama okunmayan anlasma NOTED ile not edilir: bitince satiri kaybolmaz, hic gorulmemis eski kayittan ayrilir (notePacts).
//
// Son gorulen kayit (tarayicida, komite + profil basina):
//   { v: 1, at, e: { <anahtar>: [damga, ad] }, floor?, p? }   p: 1 anlasmalar da izleniyor (eski kayitta yok: adoptPacts)
// Ad yalniz "artik gorunmuyor" satiri icin tutulur (varlik gidince adi baska yerden okunamaz). En fazla SEEN_MAX
// anahtar: tasarsa en yeni damgalilar kalir, atilanlarin en buyuk damgasi `floor` olur ve kayitta olmayip damgasi
// floor'u gecmeyen varlik gorulmus sayilir (sonsuza dek "yeni" gorunmesin).
// Ilk giriste kayit yoktur: haritanin o anki hali gorulmus sayilir (sel yok); bultenler Kriz Masasi disindakilere okunmamis
// kalir (SPEC-v40 5, D-08: sonradan giren delege bekleyen bulteni fark etsin). Ekranda okunan bulten kayda islenir.

export const SEEN_MAX = 5000;
const NOTED = -1;
export const GROUP_MIN = 4; // tek islemde bu kadar ya da daha cok ulke degistiyse listede tek satir
export const SEEN_PREFIX = 'zorby.updatesSeen.';
const NAME_MAX = 80;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

export function seenKey(sessionId, profileId) {
  if (!sessionId || !profileId) return '';
  return `${SEEN_PREFIX}${sessionId}.${profileId}`;
}

const stampOf = (x) => (Number.isFinite(x && x.updatedAt) ? x.updatedAt : Number.isFinite(x && x.createdAt) ? x.createdAt : 0);
// Etkin dil belgeden okunur (shared/i18n.js yazar): bu dosya hicbir sey ice aktarmaz
const nameIn = (tr, en) => (globalThis.document && document.documentElement && document.documentElement.lang === 'en' ? en || tr : tr || en) || '';
const clip = (s) => {
  const v = typeof s === 'string' ? s.trim() : '';
  return v.length > NAME_MAX ? `${v.slice(0, NAME_MAX - 1)}…` : v;
};

// Gorunumdeki izlenen varliklar: Map anahtar -> { key, kind, id, stamp, name }
export function trackedOf(view) {
  const out = new Map();
  const v = isObj(view) ? view : {};
  for (const it of Array.isArray(v.items) ? v.items : []) {
    if (!isObj(it) || typeof it.id !== 'string') continue;
    const key = `i:${it.id}`;
    out.set(key, { key, kind: 'item', id: it.id, stamp: stampOf(it), name: clip(nameIn(it.title, it.titleEn)) });
  }
  for (const [code, ov] of Object.entries(isObj(v.countries) ? v.countries : {})) {
    if (!isObj(ov)) continue;
    const key = `c:${code}`;
    out.set(key, { key, kind: 'country', id: code, stamp: stampOf(ov), name: clip(ov.name || ov.nameEn || ''), off: ov.hidden === true });
  }
  for (const b of Array.isArray(v.bulletins) ? v.bulletins : []) {
    if (!isObj(b) || typeof b.id !== 'string') continue;
    const key = `b:${b.id}`;
    out.set(key, { key, kind: 'bulletin', id: b.id, stamp: stampOf(b), name: clip(b.text) });
  }
  const pacts = isObj(v.session) && isObj(v.session.settings) ? v.session.settings.pacts : null;
  for (const p of Array.isArray(pacts) ? pacts : []) {
    if (!isObj(p) || typeof p.id !== 'string') continue;
    const key = `p:${p.id}`;
    out.set(key, { key, kind: 'pact', id: p.id, stamp: p.over ? 1 : 0, name: '' });
  }
  return out;
}

// Kayit girdileri SEEN_MAX'i asarsa en yeniler kalir; floor atilanlarin en buyuk damgasidir. Anlasma (en cok PACTS_MAX) hic atilmaz
function capped(entries, floor = null) {
  let list = entries;
  let f = Number.isFinite(floor) ? floor : null;
  if (list.length > SEEN_MAX) {
    const rank = ([key, [stamp]]) => (key.startsWith('p:') ? Number.MAX_VALUE : stamp);
    list = [...list].sort((a, b) => rank(b) - rank(a));
    for (const [, [stamp]] of list.slice(SEEN_MAX)) f = f === null ? stamp : Math.max(f, stamp);
    list = list.slice(0, SEEN_MAX);
  }
  const rec = { v: 1, e: Object.fromEntries(list), p: 1 };
  if (f !== null) rec.floor = f;
  return rec;
}

// Gelismeler panelinin okudugu kume (v17 duzeltme R4-2). Tur onizlemesinde store.view() turun haritasidir; Kriz Masasi
// onizlemede kendi gozuyle bakar ve okundu kaydi canli durumdan (store.raw) yazilir; catisma oynarken de (harita ikonlarin eski halini tutar,
// SPEC-v46 O17). Taraf gozu ve sunumda store.view().
export function updatesView(store) {
  return store.isOtherEye() ? store.view() : store.raw;
}

// Gorunumun tamami gorulmus: yeni kayit.
// skipPinned (SPEC-v14 4.1): ilk giriste Kriz Masasi olmayan profil sabit bultenleri gorulmus saymaz; sonradan katilan
// delege temel metni "Yeni" yongasiyla bulur. "Tumunu okundu say" ve markSeen bu secenegi kullanmaz.
// skipBulletins (SPEC-v40 5, D-08): ayni kural butun bultenlere; panel ilk giriste bunu kullanir.
export function snapshotSeen(view, now = Date.now(), { skipPinned = false, skipBulletins = false } = {}) {
  const skip = new Set();
  if ((skipPinned || skipBulletins) && isObj(view) && Array.isArray(view.bulletins)) {
    for (const b of view.bulletins) if (isObj(b) && (skipBulletins || b.pinned === true) && typeof b.id === 'string') skip.add(`b:${b.id}`);
  }
  const entries = [...trackedOf(view).values()].filter((x) => !skip.has(x.key)).map((x) => [x.key, [x.stamp, x.name]]);
  return { ...capped(entries), at: now };
}

// Kaydin bicimi bozuksa null (ilk giris gibi davranilir)
export function validSeen(rec) {
  if (!isObj(rec) || rec.v !== 1 || !isObj(rec.e)) return null;
  return rec;
}

// Anlasmalari izlemeyen surumun kaydi: bugunku anlasmalar gorulmus sayilir (guncellemeden sonra hepsi birden "Yeni" olmasin)
export function adoptPacts(seen, view) {
  const rec = validSeen(seen);
  if (!rec || rec.p) return seen;
  const e = { ...rec.e };
  for (const x of trackedOf(view).values()) if (x.kind === 'pact') e[x.key] = [x.stamp, x.name];
  return { ...rec, e, p: 1 };
}

// Okunmamis yeni anlasmalar kayda "okunmadi" notuyla girer. Degisen yoksa ayni kayit doner
export function notePacts(seen, view) {
  const rec = validSeen(seen);
  if (!rec || !rec.p) return seen;
  const fresh = [...trackedOf(view).values()].filter((x) => x.kind === 'pact' && !x.stamp && !Array.isArray(rec.e[x.key]));
  return fresh.length ? { ...rec, e: { ...rec.e, ...Object.fromEntries(fresh.map((x) => [x.key, [NOTED, '']])) } } : seen;
}
// Iki liste arasinda eklenen ya da durumu degisen anlasmalarin anahtarlari (masanin kendi islemi ona haber degildir)
export function pactChanges(before, now) {
  const was = new Map(before.map((p) => [p.id, !!p.over]));
  return now.filter((p) => was.get(p.id) !== !!p.over).map((p) => `p:${p.id}`);
}

// v49 F-10: tek islemde degisen (damgasi ayni: server/ops-helpers.js oneCountryStamp) ulkeler ve iller tek satira iner; iki ulkelik toprak
// aktarma ayri kalir. Toplu satir: { key (ilkinin), keys, kind: 'countries', ids, id, name: '', status: 'changed', stamp }
function groupCountries(rows) {
  const same = new Map();
  for (const r of rows) if (r.kind === 'country' && r.status === 'changed') same.set(r.stamp, [...(same.get(r.stamp) || []), r]);
  const out = [];
  for (const r of rows) {
    const g = r.kind === 'country' && r.status === 'changed' ? same.get(r.stamp) : null;
    if (!g || g.length < GROUP_MIN) out.push(r);
    else if (g[0] === r) out.push({ ...r, kind: 'countries', name: '', keys: g.map((x) => x.key), ids: g.map((x) => x.id) });
  }
  return out;
}

// Okunmamislar. opts.gone false ise "artik gorunmuyor" satiri kurulmaz (taraf gozuyle bakarken kayit Kriz Masasinindir;
// o tarafin gormedigi her sey "gitti" gorunurdu).
// Doner: { first, bulletins: [{ id, status, stamp }], map: [{ key, kind, id, name, status, stamp }], count }; map satiri toplu olabilir
// (groupCountries) ve sayida bir sayilir
//   status: 'new' | 'changed' | 'gone'. map siralamasi: yeni ve degisenler damgaya gore yeniden eskiye, sonra gidenler.
export function computeUpdates(view, seen, { gone = true } = {}) {
  const rec = validSeen(seen);
  if (!rec) return { first: true, bulletins: [], map: [], count: 0 };
  const floor = Number.isFinite(rec.floor) ? rec.floor : null;
  const cur = trackedOf(view);
  const bulletins = [];
  const live = [];
  const pacts = [];
  for (const x of cur.values()) {
    const old = rec.e[x.key];
    let status = null;
    if (x.kind === 'pact') { // ilk kez gorulen eski (bitmis) kayit haber degildir
      const read = Array.isArray(old) && Number(old[0]) !== NOTED;
      if (read) status = x.stamp !== Number(old[0]) ? 'changed' : null;
      else if (rec.p) status = !x.stamp ? 'new' : old ? 'changed' : null;
      if (status) pacts.push({ key: x.key, kind: x.kind, id: x.id, name: '', status, stamp: 0 });
      continue;
    }
    if (!Array.isArray(old)) {
      // Aksam duzeltme (ISTEMCI-7, bilincli kabul): tavandan dusen bir oge sonradan degisirse kayitta yoktur ve
      // 'Degisti' yerine 'Yeni' der. Kayit "gormustu" ile "hic gormemisti"yi ayiramaz (yalniz floor kalir); createdAt
      // ipucu da yanlis yone kayar (eskiden gizli olup simdi gorunen oge kullanici icin gercekten yenidir). Satir yine
      // listelenir ve sayilir; tavan ancak 5000'i asan izlenen varlikta devreye girer.
      if (floor === null || x.stamp > floor) status = 'new';
    } else if (x.stamp !== (Number(old[0]) || 0)) {
      // Aksam duzeltme (ISTEMCI-1): damga geriye de gidebilir (tur ya da yedek geri yuklemesi eski updatedAt'i geri
      // koyar, server/ops.js restoreContent keepTimes); farkli damga = degisti
      status = 'changed';
    }
    if (!status) continue;
    // Ulkenin kaydi ilk degisiklikte dogar: ulke haritada zaten vardi, "Yeni" degil "Degisti". Birlesen ya da gizlenen ulke haritada yok.
    if (x.kind === 'country') status = x.off ? 'gone' : 'changed';
    if (x.kind === 'bulletin') bulletins.push({ id: x.id, status, stamp: x.stamp });
    else live.push({ key: x.key, kind: x.kind, id: x.id, name: x.name, status, stamp: x.stamp });
  }
  live.sort((a, b) => b.stamp - a.stamp);
  const lost = [];
  if (gone) {
    for (const [key, old] of Object.entries(rec.e)) {
      if (cur.has(key) || key.startsWith('b:') || !Array.isArray(old)) continue;
      const kind = key.startsWith('c:') ? 'country' : key.startsWith('i:') ? 'item' : null;
      if (!kind) continue;
      lost.push({ key, kind, id: key.slice(2), name: typeof old[1] === 'string' ? old[1] : '', status: 'gone', stamp: Number(old[0]) || 0 });
    }
    lost.sort((a, b) => b.stamp - a.stamp);
  }
  const map = [...pacts.reverse(), ...groupCountries(live), ...lost]; // son imzalanan ustte
  return { first: false, bulletins, map, count: bulletins.length + map.length };
}

// Verilen anahtarlari okundu say (kaydi kopyalar): gorunumde olan anahtar bugunku damga ve adla yazilir, olmayan
// (giden) kayittan silinir. Kayit yoksa tam gorunum yazilir.
export function markSeen(seen, view, keys, now = Date.now()) {
  const rec = validSeen(seen);
  if (!rec) return snapshotSeen(view, now);
  const cur = trackedOf(view);
  const e = { ...rec.e };
  for (const key of keys || []) {
    const x = cur.get(key);
    if (x) e[key] = [x.stamp, x.name];
    else delete e[key];
  }
  return { ...capped(Object.entries(e), rec.floor), at: now };
}

// ---------------------------------------------------------------- tur karsilastirmasindan bulten metni (SPEC-v9 2.3)
// Ozetten iki dilli kisa metin: yalniz sayilar ve tur adlari. Oge, ulke ve faction adlari bilerek yok (Kriz Masasi
// gorunurlugu secip yayinlamadan once metni duzenler; gizli bir birligin adi kendiliginden bultene girmesin).

const total = (x) => (x && Number.isFinite(x.total) ? x.total : 0);

function sideName(side, en) {
  if (!side || side.current) return en ? 'current state' : 'şimdiki durum';
  const tr = side.name || side.nameEn || '';
  const e = side.nameEn || side.name || '';
  return `"${en ? e : tr}"`;
}

export function compareBulletinText(cmp) {
  const c = isObj(cmp) ? cmp : {};
  const it = isObj(c.items) ? c.items : {};
  const co = isObj(c.countries) ? c.countries : {};
  const n = {
    a: total(it.added), r: total(it.removed), c: total(it.changed),
    k: total(co.added) + total(co.removed) + total(co.changed), b: total(c.battles),
  };
  const items = (one, many) => (x) => `${x} ${x === 1 ? one : many}`;
  const tr = `Kayıt karşılaştırması (${sideName(c.from, false)} → ${sideName(c.to, false)}): haritada ${n.a} yeni, ${n.r} kaldırılan, `
    + `${n.c} değişen öğe; ${n.k} ülke değişikliği; ${n.b} uygulanan çatışma.`;
  const en = `Save point comparison (${sideName(c.from, true)} → ${sideName(c.to, true)}): on the map ${n.a} new, ${n.r} removed, `
    + `${items('changed item', 'changed items')(n.c)}; ${items('country change', 'country changes')(n.k)}; `
    + `${items('battle applied', 'battles applied')(n.b)}.`;
  // SPEC-v44 3.2: ulkelerde herkesin gorebildigi degisiklikler (satirlari sunucu herkese acik gozle kurar)
  const news = isObj(c.news) && c.news.tr && c.news.en ? c.news : null;
  return news ? `${tr}\n${news.tr}\n\n${en}\n${news.en}` : `${tr}\n\n${en}`;
}

// ---------------------------------------------------------------- depolama (shell.js "Ben kimim" duzeni)
// localStorage, olmazsa sessionStorage, o da olmazsa sayfa bellegi. Okuma ve yazma try/catch icinde.

const memory = new Map();

function defaultStores() {
  let local = null;
  let session = null;
  try { local = globalThis.localStorage || null; } catch { local = null; }
  try { session = globalThis.sessionStorage || null; } catch { session = null; }
  return { local, session };
}

function readFrom(storage, key) {
  try {
    const raw = storage ? storage.getItem(key) : null;
    return raw ? validSeen(JSON.parse(raw)) : null;
  } catch { return null; }
}

// Aksam duzeltme (ISTEMCI-3): localStorage dolunca yeni kayit sessionStorage'a gider, eskisi localStorage'da kalir.
// Ilk bulunan degil en yeni `at` damgali kayit secilir (esitlikte sira: local, session, sayfa bellegi).
const atOf = (rec) => (Number.isFinite(rec && rec.at) ? rec.at : -Infinity);

export function loadSeen(key, stores = defaultStores()) {
  if (!key) return null;
  let best = null;
  for (const rec of [readFrom(stores.local, key), readFrom(stores.session, key), validSeen(memory.get(key))]) {
    if (rec && (!best || atOf(rec) > atOf(best))) best = rec;
  }
  return best;
}

// Aksam duzeltme (ISTEMCI-6): ayni profil iki sekmede acikken kayitlar birbirini ezmesin. Uc yollu birlestirme:
//   base   = bu sekmenin son okudugu/yazdigi kayit, next = bu sekmenin yazmak istedigi, stored = depoda simdi olan.
// Bu sekmenin degistirdigi (eklenen, damgasi ya da adi degisen, silinen) anahtarda next kazanir; dokunmadigi
// anahtarda depodaki (oteki sekmenin) deger kalir. Duz "buyuk damga" kurali yerine bu: geri yuklemeden sonra damga
// geriye gider (ISTEMCI-1) ve okundu sayilan kucuk damga buyuk eski damgaya yenilmemeli. floor ve at buyuk olan.
const sameEntry = (a, b) => Array.isArray(a) && Array.isArray(b) && Number(a[0]) === Number(b[0]) && a[1] === b[1];

export function mergeSeen(base, next, stored) {
  const n = validSeen(next);
  if (!n) return null;
  const s = validSeen(stored);
  if (!s) return n;
  const b = validSeen(base) || { e: {} };
  const has = (rec, k) => Object.prototype.hasOwnProperty.call(rec.e, k) && Array.isArray(rec.e[k]);
  const e = new Map();
  for (const k of new Set([...Object.keys(n.e), ...Object.keys(s.e)])) {
    let ours = has(b, k) ? (has(n, k) ? !sameEntry(b.e[k], n.e[k]) : true) : has(n, k);
    if (ours && has(n, k) && Number(n.e[k][0]) === NOTED && has(s, k)) ours = false; // oteki sekme okumus olabilir, not onu geri acmaz
    const src = ours ? n : s;
    if (has(src, k)) e.set(k, src.e[k]);
  }
  const floors = [n.floor, s.floor].filter(Number.isFinite);
  const rec = capped([...e], floors.length ? Math.max(...floors) : null);
  if (!n.p) delete rec.p;
  return { ...rec, at: Math.max(atOf(n), atOf(s), 0) };
}

// Depodaki kaydi yeniden okuyup birlestirerek yazar. Doner: yazilan (birlesmis) kayit
export function saveSeenMerged(key, base, next, stores = defaultStores()) {
  const merged = mergeSeen(base, next, loadSeen(key, stores));
  if (!merged) return null;
  saveSeen(key, merged, stores);
  return merged;
}

// Doner: true = kalici bir depoya yazildi (sayfa bellegine her zaman yazilir)
export function saveSeen(key, rec, stores = defaultStores()) {
  if (!key || !validSeen(rec)) return false;
  memory.set(key, rec);
  let json;
  try { json = JSON.stringify(rec); } catch { return false; }
  let ok = false;
  for (const storage of [stores.local, stores.session]) {
    try {
      if (storage) { storage.setItem(key, json); ok = true; }
    } catch { /* dolu ya da kapali depo */ }
  }
  return ok;
}

// Yalniz testler icin
export function resetSeenMemory() {
  memory.clear();
}

// ---------------------------------------------------------------- donus haberi (v50)
// Harita bir kayda dondu ya da oyun tarihi geri alindi (server/map-notice.js). Bagli olan o an okur; bagli olmayan sonraki girisinde ayni
// satiri bir kez okur (sunucu her giriste "late" isaretiyle yollar). Okundu bilgisi giris basina bu tarayicidadir: ayni girisi cok kisi
// kullanir, sunucuda sayac yok. Ilk kez giren okumaz: onun icin harita hep boyleydi.
export const backKey = (sid, pid) => (sid && pid ? `zorby.back.${sid}.${pid}` : '');

// Gorulen gun de oradadir: son kayda donusten ya da soylenen tarih haberinden beri ekranda duran en ileri tarih (sunumda ve arka sekmede de
// sayilir). "Tarih geri alindi" yalniz bugunku tarih ondan gerideyse, bugunku tarihle soylenir. Hic tarih gormeyene soylenmez.
// deps: { read(anahtar) -> metin | null, write(anahtar, metin), visited(oturum, giris) -> bu tarayici buraya girmis mi (v50'den onceki iz),
// hidden() -> simdi soylenmesin (sekme arkada ya da sunum acik), day() -> bugunku oyun tarihi, say(haber),
// past() -> donusten onceki tarihin ozetleri ekrandan kalksin: donus ulasinca, bir kez (satir beklese de; sonra gelen ozet yenidir, kalir) }
// haber: { code, id, day?, message, messageEn, late? }   day: metindeki oyun tarihi; bekleyen haberde soylendigi gunun tarihiyle degisir
export function createBackNews(deps) {
  const mem = new Map(); // yerel depo kapaliysa bu sekmede gecerli
  let key = '';
  let fresh = false; // bu giris bu tarayicida ilk kez acildi
  let open = false; // ekran kuruldu
  let shown = ''; // bu sekmenin gorulen gune isledigi son tarih
  let last = ''; // bu sekmeye ulasan son donus
  let wait = {}; // soylenmeyi bekleyen: turunun yalniz en son donusu

  // Her isaret kendi anahtarinda: iki sekme ayni anda yazinca birbirininkini silmez. Alansiz anahtar: bu tarayici buraya girdi
  function get(f = '') {
    const k = key + f;
    let v = null;
    try { v = deps.read(k); } catch { /* yerel depo kapali */ }
    return (v === null || v === undefined ? mem.get(k) : v) || '';
  }
  function keep(v) {
    if (!key) return;
    for (const [f, x] of Object.entries(v)) {
      mem.set(key + f, x);
      try { deps.write(key + f, x); } catch { /* yerel depo kapali */ }
    }
  }
  const today = () => deps.day() || '';
  function restart(v) { // gorulen gun bugunden yeniden sayilir
    shown = today();
    keep({ ...v, '.day': shown });
  }
  function came(info) { // kayda donus ulasti (soylenmese de): ondan onceki tarihler artik olcu degil
    if (info.code !== 'mapRestored') return;
    if (info.id !== last) deps.past();
    last = info.id;
    if (get('.since') === info.id) return; // oteki sekme isledi
    restart({ '.since': info.id });
    delete wait.dateBack;
  }
  function told(info) { // okundu
    if (info.code === 'dateBack') restart({ '.dateBack': info.id }); else keep({ [`.${info.code}`]: info.id });
  }
  function tell(info) { told(info); deps.say(info); }
  const dmy = (iso) => iso.split('-').reverse().join('/');
  const dated = (info, day) => (!info.day || !day ? info : { ...info, day, message: info.message.replace(dmy(info.day), dmy(day)), messageEn: info.messageEn.replace(dmy(info.day), dmy(day)) });

  // Acilis katmaninin altinda, arka sekmede ya da sunumda soylenen satir okunmadan gecerdi (sunumda salon da okurdu): ekran kurulunca, sekme
  // one gelince, sunum bitince soylenir. O arada baska sekmede okunan satir duser
  function flush() {
    const day = today();
    if (open && !deps.hidden()) {
      const list = [wait.mapRestored, wait.dateBack].filter(Boolean);
      wait = {};
      for (const info of list) {
        if (get(`.${info.code}`) === info.id) continue;
        if (info.code === 'dateBack' && !(day && day < get('.day'))) keep({ '.dateBack': info.id }); // geride degil (ya da tarih kaldirildi): soylenmeden kapanir
        else tell(dated(info, day));
      }
    }
    if (day === shown) return;
    shown = day;
    if (day > get('.day')) keep({ '.day': day });
  }

  return {
    // Her tam durumdan once (haber ondan sonra gelir)
    state(st) {
      const sid = st && st.session && st.session.id;
      const pid = st && st.me && st.me.id;
      const next = backKey(sid, pid);
      if (next !== key) { // ayni giriste bekleyen kalir: tam durum yalniz baglanirken gelmez (katman gorunurlugu, kendi girisi degisince)
        wait = {};
        shown = '';
      }
      key = next;
      if (!key) return;
      let before = false;
      try { before = !!deps.visited(sid, pid); } catch { /* yerel depo kapali */ }
      fresh = !get() && !before;
      keep({ '': '1' });
    },
    notice(info) {
      came(info);
      if (info.late && fresh) { keep({ [`.${info.code}`]: info.id }); return; }
      if (!info.late && open && !deps.hidden()) { tell(info); return; } // yan yana iki pencere de soyler
      wait[info.code] = info;
      flush();
    },
    own(info) { if (info && info.id) { came(info); told(info); } }, // islemi yapan sekme: kendi bildirimini gordu
    ready() { open = true; flush(); },
    flush,
  };
}
