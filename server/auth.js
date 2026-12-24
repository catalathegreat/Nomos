// Zorby Map kimlik dogrulama: scrypt sifre ozeti, jeton uretimi/dogrulamasi (profil basina sinir, 30 gun omur),
// sifre dogrulama kuyrugu ve rezervasyonlu deneme sinirlayici (yalniz komite acma kullanir).
import crypto from 'node:crypto';
import { LIMITS } from '../shared/schema.js';
import { monoNow } from './clock.js';

const SCRYPT_OPTS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEYLEN = 64;
// Jeton siniri profil basina: bir profilin girisleri yalniz kendi en eski jetonunu dusurur (denetim A-2)
// Bir profil bir tarafi temsil eder: ayni kullanici adiyla istenen sayida delege birden girer (kullanici, 3 Kas 2026;
// 14 Ara 2026: kisi siniri yok, 50-100 delege). 5000 jeton 100 kisinin her birine 50 giris birakir (30 gun gecerli).
// Jeton siniri profil basinadir ki bir taraf baska taraflarin (ve Kriz Masasinin) oturumlarini dusuremesin.
export const MAX_TOKENS_PER_PROFILE = 5000;
export const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MIN_PASSWORD = 4;
// Yeni Kriz Masasi (admin) sifresi en az 8 karakter (gece denetimi O-4 / yayin O-3): komite acma, admin profili olusturma
// ve admin profilinin sifre degisikligi. Taraf sifresi 4 kalir (30-40 delegeye dagitilir). Eski kisa sifreler gecerlidir:
// giris yalniz ozeti karsilastirir, uzunluk sormaz.
export const MIN_ADMIN_PASSWORD = 8;

const b64u = (buf) => Buffer.from(buf).toString('base64url');

export function validPassword(pw) {
  return typeof pw === 'string' && pw.length >= MIN_PASSWORD && pw.length <= LIMITS.password;
}

export function validAdminPassword(pw) {
  return validPassword(pw) && pw.length >= MIN_ADMIN_PASSWORD;
}

export function isValidPassHash(s) {
  return typeof s === 'string' && /^scrypt\$[A-Za-z0-9_-]{8,128}\$[A-Za-z0-9_-]{16,256}$/.test(s);
}

// "scrypt$<salt>$<hash>" (base64url)
export function hashPassword(pw) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(String(pw), salt, KEYLEN, SCRYPT_OPTS, (err, key) => {
      if (err) reject(err);
      else resolve(`scrypt$${b64u(salt)}$${b64u(key)}`);
    });
  });
}

export function hashPasswordSync(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pw), salt, KEYLEN, SCRYPT_OPTS);
  return `scrypt$${b64u(salt)}$${b64u(key)}`;
}

// Kullanici yoksa da ayni sure harcansin diye sahte ozet (ilk kullanimda uretilir)
let dummyHash = null;
function getDummyHash() {
  if (!dummyHash) dummyHash = hashPasswordSync(crypto.randomBytes(12).toString('hex'));
  return dummyHash;
}

// Ayni taraf girisiyle yuz delege ayni anda girer (SPEC-v47 D4): dogrulanan sifre kisa sure bellekte, surecin rastgele anahtariyla
// ozetlenmis durur; ayni dogru sifre yeniden hesaplanmaz. Yanlis sifre her zaman tam dogrulamadan gecer, sayac yoktur. Anahtar kayitli ozettir:
// sifre degisince ya da giris silinince kendiliginden gecersizdir. Diske yazilmaz.
const PROVEN_MS = 10 * 60 * 1000;
const PROVEN_MAX = 2000;
const provenKey = crypto.randomBytes(32);
const proven = new Map(); // passHash -> { mac, until }
const macOf = (pw) => crypto.createHmac('sha256', provenKey).update(pw).digest();

export function verifyPassword(pw, stored) {
  const hit = typeof pw === 'string' && pw.length <= LIMITS.password ? proven.get(stored) : null;
  if (hit && hit.until > monoNow() && crypto.timingSafeEqual(hit.mac, macOf(pw))) return Promise.resolve(true);
  const target = isValidPassHash(stored) ? stored : getDummyHash();
  const [, saltB64, hashB64] = target.split('$');
  const salt = Buffer.from(saltB64, 'base64url');
  const expected = Buffer.from(hashB64, 'base64url');
  return new Promise((resolve) => {
    if (typeof pw !== 'string' || pw.length > LIMITS.password) { resolve(false); return; }
    crypto.scrypt(pw, salt, expected.length, SCRYPT_OPTS, (err, key) => {
      if (err) { resolve(false); return; }
      const ok = key.length === expected.length && crypto.timingSafeEqual(key, expected) && target === stored;
      if (ok) {
        proven.delete(stored);
        if (proven.size >= PROVEN_MAX) proven.delete(proven.keys().next().value);
        proven.set(stored, { mac: macOf(pw), until: monoNow() + PROVEN_MS });
      }
      resolve(ok);
    });
  });
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

const tokenAlive = (tk, now) => !!tk && Number.isFinite(tk.createdAt) && tk.createdAt + TOKEN_TTL_MS > now;

// Suresi dolmus jetonlari oturumdan siler; silinen var mi?
export function pruneExpiredTokens(session, now = Date.now()) {
  const list = Array.isArray(session.tokens) ? session.tokens : [];
  const keep = list.filter((tk) => tokenAlive(tk, now));
  session.tokens = keep;
  return keep.length !== list.length;
}

// Yeni jeton: istemciye token gider, oturum dosyasina yalniz sha256 ozeti yazilir.
// Profil basina en fazla MAX_TOKENS_PER_PROFILE jeton; tasarsa o profilin en eskisi duser.
export function issueToken(session, profileId, now = Date.now()) {
  const token = b64u(crypto.randomBytes(32));
  pruneExpiredTokens(session, now);
  session.tokens.push({ hash: hashToken(token), profileId, createdAt: now });
  const mine = session.tokens.filter((tk) => tk.profileId === profileId);
  if (mine.length > MAX_TOKENS_PER_PROFILE) {
    const drop = new Set(mine.slice(0, mine.length - MAX_TOKENS_PER_PROFILE));
    session.tokens = session.tokens.filter((tk) => !drop.has(tk));
  }
  return token;
}

export function revokeTokenHash(session, hash) {
  const before = (session.tokens || []).length;
  session.tokens = (session.tokens || []).filter((tk) => tk.hash !== hash);
  return before !== session.tokens.length;
}

export function revokeProfileTokens(session, profileId) {
  session.tokens = (session.tokens || []).filter((tk) => tk.profileId !== profileId);
}

// Oturumun jeton dizisi -> { len, byHash: Map(ozet -> jeton) } (gece denetimi D-8). Her soket el sikismasi ve REST
// cagrisi eskiden butun oturumlarin butun jetonlarini tek tek karsilastiriyordu. Jeton dizisi yalniz bu dosyada degisir:
// issueToken sona ekler (boy degisir), silenler yeni dizi kurar (anahtar degisir); ikisi de tabloyu yeniden kurdurur.
const tokenTables = new WeakMap();
function tokenTable(list) {
  let t = tokenTables.get(list);
  if (!t || t.len !== list.length) {
    t = { len: list.length, byHash: new Map() };
    for (const tk of list) if (tk && typeof tk.hash === 'string') t.byHash.set(tk.hash, tk);
    tokenTables.set(list, t);
  }
  return t;
}

// sessions: oturum nesneleri dizisi/yineleyicisi. Bulunursa { session, profile, hash }.
// Suresi dolmus jeton gecersizdir (TOKEN_TTL_MS).
export function resolveToken(sessions, token, now = Date.now()) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
  const hash = hashToken(token);
  for (const session of sessions) {
    const list = Array.isArray(session.tokens) ? session.tokens : [];
    const tok = tokenTable(list).byHash.get(hash);
    if (!tok || tok.hash !== hash) continue;
    if (!tokenAlive(tok, now)) return null;
    const profile = (session.profiles || []).find((p) => p.id === tok.profileId);
    if (!profile) return null;
    return { session, profile, hash };
  }
  return null;
}

// Kuyruk grup yolu: istemci adresinin ust gruptan en ince adrese dogru duzeyleri. IPv4 (ve IPv4-esli IPv6) tek duzey,
// adresin kendisi. IPv6 uc duzey (duzeltme 3. gecis, D-3): /48 > /56 > /64. Bir ev baglantisina genelde /56, tunel ve
// barindirma hesabina /48, tek bir aga /64 verilir; ust grup /48 oldugu icin tek bir musteri blogu, icindeki her /64'u
// ayri adres gibi kullansa da kuyrukta tek pay alir. /56 ara duzeyi ayni /48'i paylasan komsu musterileri (bircok
// saglayici /56'lari ortak bir /48'den dagitir) birbirinden ayirir, /64 ayni /56 icindeki aglari. Bos ya da okunamayan
// adres ['?'] olur. Bir grup adi hep ayni derinlikte gelir (IPv4 adlari ':' tasimaz, IPv6 adlari '/' tasir).
export function ipGroupPath(ip) {
  let s = String(ip == null ? '' : ip).trim().toLowerCase();
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (mapped) return [mapped[1]];
  if (!s.includes(':')) return [s || '?'];
  const halves = s.split('::');
  if (halves.length > 2) return [s];
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const parts = halves.length === 2 ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  const h = parts.slice(0, 4).map((p) => p.replace(/^0+(?=.)/, '') || '0');
  const h4 = parseInt(parts[3], 16);
  const p48 = h.slice(0, 3).join(':');
  const p56 = `${p48}:${Number.isFinite(h4) ? (h4 & 0xff00).toString(16) : '0'}`;
  return [`${p48}::/48`, `${p56}::/56`, `${h.join(':')}::/64`];
}

// En ince adres grubu: IPv4 adresi ya da IPv6 /64 onegi (ipGroupPath'in son duzeyi)
export function ipGroup(ip) {
  const p = ipGroupPath(ip);
  return p[p.length - 1];
}

// Sifre dogrulama kuyrugu (giris siniri kaldirildi, 21 Kasim 2026). Sayac tutmaz, kimseyi cezalandirmaz; yalniz scrypt'in
// CPU'sunu ve bellegi sinirlar:
//   - ayni anda en cok `parallel` is calisir;
//   - bekleyenler bir agacta durur: kok > ust gruplar > (IPv6'da alt aglar) > en ince adres > anahtarlar (KOD|kullanici).
//     Siradaki is her duzeyde adil halkayla secilir (duzeltme 1. gecis G-1/G-2, 3. gecis D-3): once ust gruplar (IPv4
//     adresi ya da IPv6 /48) arasinda, sonra grubun alt aglari (/56, sonra /64) arasinda, en sonda adresin anahtarlari
//     arasinda. Bir adresten ya da bir IPv6 blogundan gelen sel, ister tek hesaba ister binlerce uydurma ada olsun,
//     baska grubun isini en cok birkac dogrulama geciktirir. Map ekleme sirasi halkadir; is alan dal bekleyeni kaldiysa
//     sona doner;
//   - bir (en ince adres, anahtar) ciftinde `perKey` bekleyen olabilir; asan istek hemen { code: 'busy', scope: 'key' }
//     alir. Bir ust grupta `perGroup` bekleyen olabilir; dolunca yuk grubun en buyuk alt agina biner (D-3): yeni isin
//     alt agi (/56, esitse /64) kardeslerinin en buyugunden az bekleyen tutuyorsa o en buyuk dalin en yeni bekleyeni
//     { code: 'busy', scope: 'group' } ile duser ve yeni is girer; yoksa (IPv4'te hep) yeni is ayni hatayla reddedilir;
//   - butun sunucuda en cok `total` bekleyen (bellek sigortasi). Tavan doluyken ayni kural kok duzeyinde calisir
//     (duzeltme 2. gecis, D-1): yeni isin ust grubu en cok bekleyeni olan ust gruptan az tutuyorsa o grubun en buyuk
//     dalinin en yeni bekleyeni { code: 'busy', scope: 'total' } ile dusurulur; esitse yeni isin kendi grubunda alt
//     aglara bakilir; yoksa yeni is reddedilir. Boylece cok adresli ya da cok bloklu bir sel tavani doldursa da bekleyeni
//     olmayan bir grup hep yer bulur. En buyuk dal her duzeyde sayi kovalariyla (bekleyen -> dallar) sabit surede
//     bulunur; en ince adresin en yeni bekleyeni seritlerin son islerinden secilir (en cok `perGroup` serit). Bekleme
//     penceresi yoktur: sel durdugu an herkes girer;
//   - signal iptal edilirse (istemci baglantiyi kapatti) bekleyen is kuyruktan cikar ve { code: 'aborted' } ile reddedilir.
// run(key, fn, { signal, group }) -> fn()'in sonucu. group: grup yolu (ipGroupPath) ya da tek duzeyli grup adi (verilmezse
// tek ortak grup).
// stats() -> { running, waiting, groups (ust grup), keys (serit), peak, started, evicted } (olcum ve testler).
export function createVerifyQueue({ parallel = 1, perKey = 64, perGroup = 256, total = 5000 } = {}) {
  // Dugum: { name, parent, leaf, kids: Map(ad -> dugum | serit [is]), pending, buckets: Map(pending -> Set(cocuk)), top }.
  // leaf: en ince adres dugumu, cocuklari anahtar seritleri. Bir dugum halkada (ebeveyninin kids'inde) ancak bekleyeni
  // varsa durur.
  const mkNode = (name, parent, leaf) => ({ name, parent, leaf, kids: new Map(), pending: 0, buckets: new Map(), top: 0 });
  const root = mkNode('', null, false);
  let running = 0;
  let waiting = 0;
  let lanes = 0;
  let peak = 0;
  let started = 0;
  let evicted = 0;
  let seq = 0;
  const fail = (code, scope) => Object.assign(new Error(code), { code, scope });

  // Yapragin ve butun atalarinin pending'ini d kadar degistirir; her ebeveynin kovalarini ve top'unu gunceller
  function adjust(leaf, d) {
    for (let c = leaf; c.parent; c = c.parent) {
      const p = c.parent;
      if (c.pending > 0) {
        const b = p.buckets.get(c.pending);
        b.delete(c);
        if (!b.size) p.buckets.delete(c.pending);
      }
      c.pending += d;
      if (c.pending > 0) {
        let b = p.buckets.get(c.pending);
        if (!b) { b = new Set(); p.buckets.set(c.pending, b); }
        b.add(c);
      }
      if (c.pending > p.top) p.top = c.pending;
      while (p.top > 0 && !p.buckets.has(p.top)) p.top--;
    }
    waiting += d;
  }

  // Bekleyen isi kuyruktan cikarir (iptal ya da dusurme); bosalan dallari halkadan siler
  function remove(job) {
    const leaf = job.leaf;
    const list = leaf ? leaf.kids.get(job.key) : null;
    const i = list ? list.indexOf(job) : -1;
    if (i < 0) return false;
    list.splice(i, 1);
    if (!list.length) { leaf.kids.delete(job.key); lanes--; }
    adjust(leaf, -1);
    for (let c = leaf; c.parent && !c.kids.size; c = c.parent) {
      if (c.parent.kids.get(c.name) === c) c.parent.kids.delete(c.name);
    }
    return true;
  }

  function start(job) {
    running++;
    started++;
    if (running > peak) peak = running;
    if (job.signal) job.signal.removeEventListener('abort', job.onAbort);
    Promise.resolve().then(job.fn).then(job.resolve, job.reject).finally(() => {
      running--;
      pump();
    });
  }

  // Halkanin basindaki dali alir, icinden is secer; dalin bekleyeni kaldiysa onu halkanin sonuna koyar
  function take(n) {
    const [name, kid] = n.kids.entries().next().value;
    n.kids.delete(name);
    let job;
    if (n.leaf) {
      job = kid.shift();
      if (kid.length) n.kids.set(name, kid);
      else lanes--;
    } else {
      job = take(kid);
      if (kid.kids.size) n.kids.set(name, kid);
    }
    return job;
  }

  function pump() {
    while (running < parallel && root.kids.size) {
      const job = take(root);
      adjust(job.leaf, -1);
      start(job);
    }
  }

  // Dalin en yeni bekleyeni (seritlerin son isleri; bir ust grubun altinda en cok perGroup is)
  function newestIn(n) {
    let newest = null;
    for (const kid of n.kids.values()) {
      const last = n.leaf ? kid[kid.length - 1] : newestIn(kid);
      if (last && (!newest || last.seq > newest.seq)) newest = last;
    }
    return newest;
  }

  // Dugumun her duzeyde en buyuk dalina inip (esitlikte en yeni isi tutan dal) en ince adresin en yeni bekleyenini dusurur
  function evictFrom(n, scope) {
    while (!n.leaf) {
      const tied = n.buckets.get(n.top);
      let pick = null;
      let pickSeq = -1;
      if (tied.size === 1) pick = tied.values().next().value;
      else {
        for (const c of tied) {
          const j = newestIn(c);
          if (j && j.seq > pickSeq) { pick = c; pickSeq = j.seq; }
        }
      }
      n = pick;
    }
    const newest = newestIn(n);
    if (!newest || !remove(newest)) return false;
    if (newest.signal) newest.signal.removeEventListener('abort', newest.onAbort);
    evicted++;
    newest.reject(fail('busy', scope));
    return true;
  }

  // Tavan dolu dugum chain[d]: yeni isin yolu boyunca iner; bir duzeyde yeni isin dalindan cok bekleyeni olan kardes
  // varsa yuk ona biner. Yeni isin dali en buyukse onun icine bakilir; anahtar seritleri karsilastirilmaz.
  function evictFor(chain, d, scope) {
    for (let i = d; i < chain.length - 1; i++) {
      const n = chain[i];
      if (!n || n.leaf) return false;
      const mine = chain[i + 1] ? chain[i + 1].pending : 0;
      if (n.top > mine) {
        // kok duzeyinde (binlerce ust grup olabilir) esitlik kovadaki ilk grupla, sabit surede bozulur
        return evictFrom(n === root ? n.buckets.get(n.top).values().next().value : n, scope);
      }
      if (!chain[i + 1]) return false;
    }
    return false;
  }

  return {
    run(key, fn, { signal, group = '' } = {}) {
      return new Promise((resolve, reject) => {
        if (signal && signal.aborted) { reject(fail('aborted')); return; }
        const job = { fn, resolve, reject, signal, key, leaf: null, seq: ++seq };
        if (running < parallel && !root.kids.size) { start(job); return; }
        const path = (Array.isArray(group) ? group : [group]).map((g) => String(g));
        if (!path.length) path.push('');
        // var olan dugumler (olmayan duzey null); yeni dugum yalniz is kabul edilince acilir
        const chain = [root];
        for (const name of path) {
          const up = chain[chain.length - 1];
          chain.push(up ? up.kids.get(name) || null : null);
        }
        const leaf0 = chain[chain.length - 1];
        const lane0 = leaf0 ? leaf0.kids.get(key) : null;
        if ((lane0 ? lane0.length : 0) >= perKey) { reject(fail('busy', 'key')); return; }
        if (chain[1] && chain[1].pending >= perGroup && !evictFor(chain, 1, 'group')) { reject(fail('busy', 'group')); return; }
        if (waiting >= total && !evictFor(chain, 0, 'total')) { reject(fail('busy', 'total')); return; }
        // dusurme dallari silmis olabilir: yolu bastan kur
        let n = root;
        for (let i = 0; i < path.length; i++) {
          let kid = n.kids.get(path[i]);
          if (!kid) { kid = mkNode(path[i], n, i === path.length - 1); n.kids.set(path[i], kid); }
          n = kid;
        }
        job.leaf = n;
        const lane = n.kids.get(key);
        if (lane) lane.push(job);
        else { n.kids.set(key, [job]); lanes++; }
        adjust(n, 1);
        if (signal) {
          job.onAbort = () => { if (remove(job)) reject(fail('aborted')); };
          signal.addEventListener('abort', job.onAbort, { once: true });
        }
      });
    },
    stats() {
      return { running, waiting, groups: root.kids.size, keys: lanes, peak, started, evicted };
    },
  };
}

// Anahtar basina basarisiz deneme sayaci (sabit pencere). Bugun yalniz komite acma ve ice aktarma kullanir
// (blocked/hit). Giris artik bu sayaci kullanmaz (21 Kasim 2026 karari: yanlis deneme kimseyi kilitlemez).
//
// acquire()/finish() eski giris siniri icindi (denetim A-1) ve birim testiyle duruyor: sifre dogrulamasi baslamadan once izin alinir ve
// "basarisiz + suren dogrulama" toplami en fazla `max` olur. Boylece eszamanli 100 yanlis sifreden en cok
// `max` tanesi degerlendirilir. Basarili dogrulama sayaca yazilmaz. Yer yoksa istek hemen reddedilmez,
// kuyrukta bekler: bir sinifin ayni NAT arkasindan ayni anda girmesi 429 yemesin. Ayni anahtarda ayni anda
// en fazla `maxInflight` dogrulama calisir (scrypt CPU'su da sinirli). Sayac doluysa ya da bekleme
// `waitMs`'yi asarsa acquire false doner.
export function createRateLimiter({
  windowMs = 10 * 60 * 1000, max = 30, maxInflight = 8, waitMs = 15000,
} = {}) {
  const hits = new Map(); // anahtar -> { count, resetAt }  (count: sayilmis basarisiz deneme)
  const live = new Map(); // anahtar -> { inflight, queue: [bekleyen] }
  const timer = setInterval(() => {
    const now = monoNow();
    for (const [key, h] of hits) if (h.resetAt <= now) hits.delete(key);
  }, Math.min(windowMs, 60 * 1000));
  timer.unref();
  const entry = (key) => {
    const now = monoNow();
    let h = hits.get(key);
    if (!h || h.resetAt <= now) { h = { count: 0, resetAt: now + windowMs }; hits.set(key, h); }
    return h;
  };
  const tidy = (key, l) => { if (!l.inflight && !l.queue.length) live.delete(key); };

  // Kuyruktakilere sirayla izin ver ya da (sayac doluysa) hepsini reddet
  function pump(key) {
    const l = live.get(key);
    if (!l) return;
    while (l.queue.length) {
      const h = entry(key);
      if (h.count >= max) {
        for (const w of l.queue.splice(0)) w.done(false);
        break;
      }
      if (h.count + l.inflight >= max || l.inflight >= maxInflight) break;
      const w = l.queue.shift();
      l.inflight++;
      w.done(true);
    }
    tidy(key, l);
  }

  return {
    max,
    blocked(key) { return entry(key).count >= max; },
    hit(key) { entry(key).count++; },
    // Dogrulama izni: true ise is bitince finish(key, basarisizMi) MUTLAKA cagrilmali
    acquire(key) {
      return new Promise((resolve) => {
        if (entry(key).count >= max) { resolve(false); return; }
        let l = live.get(key);
        if (!l) { l = { inflight: 0, queue: [] }; live.set(key, l); }
        const w = {};
        const wait = setTimeout(() => {
          const i = l.queue.indexOf(w);
          if (i < 0) return;
          l.queue.splice(i, 1);
          tidy(key, l);
          resolve(false);
        }, waitMs);
        w.done = (ok) => { clearTimeout(wait); resolve(ok); };
        l.queue.push(w);
        pump(key);
      });
    },
    finish(key, failed) {
      const l = live.get(key);
      if (l && l.inflight > 0) l.inflight--;
      if (failed) entry(key).count++;
      pump(key);
    },
    reset(key) { hits.delete(key); },
    retryAfterSec(key) { return Math.max(1, Math.ceil((entry(key).resetAt - monoNow()) / 1000)); },
    stop() { clearInterval(timer); },
  };
}
