// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v17 B: tur oynaticisinin salt okunur tur okuma ucu.
// GET /sessions/:sid/rounds/:rid -> 200 { round: { id, name, nameEn, createdAt, auto?, itemCount, data } }; by yok.
// - Rol denetimi tur kimligine, hiz ve eszamanlilik sinirina bakmadan once: jetonsuz 401, delege, gozlemci ve baska
//   komitenin Kriz Masasi her kimlikte ayni 403 govdesini alir (var olan ya da olmayan tur ayirt edilemez).
// - Icerik deps.loadRound(session, rid, { sanitize: true, maxBytes }) ile okunur (geri yuklemedeki temizlik); rawKeys'te
//   olmayan ust anahtarlar yanittan silinir (U-1): eski bicimli turda palet, faction, birlik turu, iliski, denge ve oyun
//   tarihi yoksa yanitta da yoktur, istemci canli degeri kullanir.
// - Boyut siniri dosya ACILMADAN tur basligindaki bytes ile (K-6, U-6): varsayilan lim.importBytes. .bak geri donusu
//   loadRound icindedir (U-5).
// - Cache-Control: no-store; ETag ve 304 yok (K-5). Govde gzip (node:zlib), istemci gzip kabul ediyorsa.
// - Sinirlar (modulde varsayilan, startServer({ limits }) ile kucultulur): roundReadBytes (lim.importBytes),
//   roundReadParallel (2, sunucu geneli), roundReadPerMin (60, profil basina). Asimda iki dilli 413, 429, 503.
// - Hicbir sey yazmaz: oturum, rev, gunluk, geri alma sirasi ve tur dosyasi degismez; delegeye hicbir ileti gitmez.
// deps: { db, tokenOf, lim, HttpError, ... }. Bu modul routes.js'i ice aktarmaz (U-10, U-11).
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { withCatalogName } from '../shared/given-names.js';
import { monoNow } from './clock.js';

const gzip = promisify(zlib.gzip);
const ROUND_ID_MAX = 64;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

export const ROUND_READ_DEFAULTS = Object.freeze({ roundReadParallel: 2, roundReadPerMin: 60 });

// Express 4: async isleyicinin hatasi yakalayiciya gitsin (h deps'te yok)
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// U-1: ham turda olmayan ust anahtar yanitta da olmaz. data bir kopyadir (sanitize: true), yerinde degistirilir.
export function trimToRawKeys(data, rawKeys) {
  if (!isObj(data)) return data;
  const keep = new Set(Array.isArray(rawKeys) ? rawKeys : []);
  for (const k of Object.keys(data)) if (!keep.has(k)) delete data[k];
  return data;
}

// Yanit govdesindeki tur: baslik alanlari + temizlenmis icerik. by (kaydeden profil) bilerek yok.
export function roundBody(head, data) {
  const round = {
    id: head.id,
    name: typeof head.name === 'string' ? head.name : '',
    nameEn: typeof head.nameEn === 'string' ? head.nameEn : '',
    createdAt: Number.isFinite(head.createdAt) ? head.createdAt : 0,
  };
  if (head.auto === true) round.auto = true;
  round.itemCount = Array.isArray(data && data.items) ? data.items.length : (Number.isFinite(head.itemCount) ? head.itemCount : 0);
  round.data = data;
  return { round };
}

export function registerRoundReadRoutes(router, deps) {
  const { tokenOf, lim, HttpError } = deps;
  const limit = (k) => {
    const v = lim && lim[k];
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  let running = 0;
  const hits = new Map(); // `${sid}:${pid}` -> zaman damgalari (son 60 sn)

  // Dakikada en cok perMin istek. Doner: bekleme saniyesi (0: gecti). Kayit sayisi tavanli.
  function takeRate(key, perMin) {
    const now = monoNow();
    const list = (hits.get(key) || []).filter((at) => now - at < 60000);
    if (list.length >= perMin) {
      hits.set(key, list);
      return Math.max(1, Math.ceil((60000 - (now - list[0])) / 1000));
    }
    list.push(now);
    hits.delete(key);
    hits.set(key, list);
    if (hits.size > 5000) hits.delete(hits.keys().next().value);
    return 0;
  }

  router.get('/sessions/:sid/rounds/:rid', h(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const found = tokenOf(req);
    if (!found) throw new HttpError(401, 'Giriş gerekli', 'Sign-in required');
    if (found.session.id !== req.params.sid || !found.profile || found.profile.role !== 'admin') {
      throw new HttpError(403, 'Kayıt noktalarını yalnız bu komitenin Kriz Masası açabilir',
        'Only the Crisis Staff of this committee can open save points');
    }
    const perMin = limit('roundReadPerMin') ?? ROUND_READ_DEFAULTS.roundReadPerMin;
    const wait = takeRate(`${found.session.id}:${found.profile.id}`, perMin);
    if (wait) {
      throw new HttpError(429, 'Çok sık istek; birkaç saniye bekleyin', 'Too many requests; wait a few seconds',
        { 'Retry-After': String(wait) });
    }
    const session = found.session;
    const rid = String(req.params.rid || '');
    const head = rid.length <= ROUND_ID_MAX && Array.isArray(session.snapshots)
      ? session.snapshots.find((n) => isObj(n) && n.id === rid) : null;
    if (!head) throw new HttpError(404, 'Kayıt noktası bulunamadı', 'Save point not found');
    const parallel = limit('roundReadParallel') ?? ROUND_READ_DEFAULTS.roundReadParallel;
    if (running >= parallel) {
      throw new HttpError(503, 'Sunucu başka kayıt noktalarını hazırlıyor. Biraz sonra yeniden deneyin.',
        'The server is preparing other save points. Try again shortly.', { 'Retry-After': '2' });
    }
    running += 1;
    try {
      const maxBytes = limit('roundReadBytes') ?? limit('importBytes') ?? undefined;
      const got = await deps.loadRound(session, rid, { sanitize: true, maxBytes });
      if (got.tooLarge) {
        throw new HttpError(413, 'Bu kayıt noktası oynatıcı için çok büyük. Karşılaştır ya da geri yükleme kullanılabilir.',
          'This save point is too large for the player. Compare or restore can still be used.');
      }
      if (got.missing) {
        throw new HttpError(404, 'Bu kayıt noktasının dosyası yok ya da bozuk; oynatılamaz',
          "This save point's file is missing or damaged; it cannot be played");
      }
      const data = trimToRawKeys(got.data, got.rawKeys);
      if (Array.isArray(data.unitTypes)) data.unitTypes = data.unitTypes.map(withCatalogName); // SPEC-v48 A2
      const body = Buffer.from(JSON.stringify(roundBody(got.head, data)));
      res.status(200);
      res.set('Content-Type', 'application/json; charset=utf-8');
      res.set('Vary', 'Accept-Encoding');
      // res.end: Express'in res.send'i gibi ETag uretmez (K-5)
      if (/\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))) {
        const zipped = await gzip(body, { level: 6 });
        res.set('Content-Encoding', 'gzip');
        res.set('Content-Length', String(zipped.length));
        res.end(zipped);
      } else {
        res.set('Content-Length', String(body.length));
        res.end(body);
      }
    } finally {
      running -= 1;
    }
  }));
}
