// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz sunucu kodu). SPEC-v44 3.4: surum damgali dosya adresleri.
// Sayfa kod, stil ve veriyi /v/<damga>/js/..., /v/<damga>/data/... adresinden ister; damga yapi kimligidir (index.js
// makeBuildId: dosyalarin icerik ozeti). Boyle bir adres hic degismez: tarayici bir yil saklar ve bir daha sormaz. Guncellemede damga, onunla butun
// adresler degisir. index.html hic saklanmaz, o yuzden eski damga acilista kalmaz.
// Guvenceler: sunucu acikken degisen dosya ve baska (eski) damgayla gelen istek yine verilir ama SAKLANMAZ.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ASSET = /^\/v\/([\w.-]+)(\/(?:js|css|img|data|shared|vendor)\/.*)$/;
const YEAR = 'public, max-age=31536000, immutable';
const ASK = 'public, max-age=0'; // her acilista ETag ile denetlenir
export const fileMark = (st) => `${st.size}-${st.mtimeMs}`;

// files: tam yol -> fileMark, damga hesaplanirken okunan halleri
export function createStamp({ buildId, files, indexFile, csp = '' }) {
  const id = String(buildId || '');
  const stamp = /^[\w.-]+$/.test(id) ? id : '';
  let page = null; // { mark, html, gz, csp }

  // /v/<damga>/js/x.js -> /js/x.js; damga bizimkiyse ve dosya o gunden beri degismediyse yanit uzun sure saklanir
  function rewrite(req, res, next) {
    const m = ASSET.exec(req.url);
    if (m) {
      req.url = m[2];
      res.locals.stamped = !!stamp && m[1] === stamp;
    }
    next();
  }
  const cacheHeader = (res, file, st) => (res.locals.stamped && files.get(file) === fileMark(st) ? YEAR : ASK);

  function build() {
    const st = fs.statSync(indexFile);
    if (page && page.mark === fileMark(st)) return page;
    let html = fs.readFileSync(indexFile, 'utf8');
    let policy = csp;
    if (stamp) {
      const at = `/v/${stamp}`;
      // '/shared/x.js' diye yazilan ice aktarmalar da damgali adrese gider. Tarayici haritayi bilmiyorsa (Safari 16.4 oncesi)
      // o dosyalar damgasiz adresten gelir ve bugunku gibi her acilista denetlenir.
      const map = JSON.stringify({ imports: { '/shared/': `${at}/shared/`, '/js/': `${at}/js/` } });
      html = html.replace(/((?:src|href)=")(\/(?:js|css|img|vendor)\/)/g, `$1${at}$2`)
        .replace('</head>', `  <script type="importmap">${map}</script>\n</head>`);
      const hash = crypto.createHash('sha256').update(map).digest('base64');
      policy = csp.replace("script-src 'self'", `script-src 'self' 'sha256-${hash}'`);
    }
    page = { mark: fileMark(st), html, gz: zlib.gzipSync(html), csp: policy };
    return page;
  }

  // Giris sayfasi: damgali adresler. Saklanmaz: sekmesini geri acan tarayici da guncel sayfayi ister.
  function indexPage(req, res, next) {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || (req.path !== '/' && req.path !== '/index.html')) { next(); return; }
    let p;
    try { p = build(); } catch (e) { next(e); return; }
    res.set('Cache-Control', 'no-store');
    if (p.csp) res.set('Content-Security-Policy', p.csp);
    res.vary('Accept-Encoding');
    res.type('html');
    if (/\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))) res.set('Content-Encoding', 'gzip').send(p.gz);
    else res.send(p.html);
  }

  return { stamp, rewrite, cacheHeader, indexPage, setHeaders: (res, file, st) => res.set('Cache-Control', cacheHeader(res, path.resolve(file), st)) };
}
