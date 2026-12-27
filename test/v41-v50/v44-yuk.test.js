// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 3.4: ilk giris yuku ve tarayici onbellegi. Surum damgali
// adresler, guncellemeden sonra eski dosya kalmamasi, yorumsuz gonderim, kisa sinir verisi. GERCEK sunucuyla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { netFetch, withServer } from '../yardimcilar/v17-kronoloji-ortak.js';
import { CSP_POLICY } from '../../server/index.js';
import { createStamp, fileMark } from '../../server/static-stamp.js';
import { stripJs, stripCss } from '../../server/strip-comments.js';
import { packCollection, unpackCollection } from '../../shared/ring-pack.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
const YEAR = 'public, max-age=31536000, immutable';
const ASK = 'public, max-age=0';
const get = async (api, url, headers = {}) => { const res = await netFetch(api.base + url, { headers }); return { status: res.status, cc: res.headers.get('cache-control'), etag: res.headers.get('etag'), csp: res.headers.get('content-security-policy'), text: await res.text() }; };

test('3.4: sayfa hic saklanmaz ve damgali adresler verir; damgali dosya bir yil saklanir, damgasiz ve yabanci damgali adres her acilista sorulur', async () => {
  await withServer({ csp: true }, async (api) => {
    const at = `/v/${api.srv.buildId}`;
    for (const url of ['/', '/index.html', '/?kod=ABC123']) {
      for (const enc of ['gzip', 'identity']) assert.equal((await get(api, url, { 'Accept-Encoding': enc })).cc, 'no-store', url);
    }
    const page = await get(api, '/');
    const own = [...page.text.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith('/socket.io/'));
    assert.ok(own.length > 35);
    for (const u of own) {
      assert.ok(u.startsWith(`${at}/`), u);
      for (const enc of ['gzip', 'identity']) {
        const r = await get(api, u, { 'Accept-Encoding': enc });
        assert.equal(r.status, 200, u);
        assert.equal(r.cc, YEAR, `${u} ${enc}`);
      }
    }
    // ice aktarma haritasi: satir ici tek betik, ozeti guvenlik politikasinda
    const inline = [...page.text.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([^<]*)<\/script>/g)];
    assert.equal(inline.length, 1);
    assert.equal(inline[0][1].trim(), 'type="importmap"');
    const hash = crypto.createHash('sha256').update(inline[0][2]).digest('base64');
    assert.equal(page.csp, CSP_POLICY.replace("script-src 'self'", `script-src 'self' 'sha256-${hash}'`));
    const map = JSON.parse(inline[0][2]).imports;
    assert.deepEqual(map, { '/shared/': `${at}/shared/`, '/js/': `${at}/js/` });
    assert.equal((await get(api, `${map['/shared/']}i18n.js`)).cc, YEAR);
    assert.equal((await get(api, '/js/theme.js')).csp, CSP_POLICY);

    for (const u of ['/js/main.js', '/shared/i18n.js', '/data/places.json', '/v/1.0.0-000000000000/js/main.js', '/v/1.0.0-000000000000/img/favicon.svg']) {
      for (const enc of ['gzip', 'identity']) {
        const r = await get(api, u, { 'Accept-Encoding': enc });
        assert.equal(r.status, 200, u);
        assert.equal(r.cc, ASK, `${u} ${enc}`);
        assert.equal((await netFetch(api.base + u, { headers: { 'Accept-Encoding': enc, 'If-None-Match': r.etag, 'Cache-Control': 'max-age=0' } })).status, 304, u);
      }
    }
    for (const u of [`${at}/js/yok.js`, `${at}/server/index.js`, `${at}/../server/index.js`, `${at}/js/..%2f..%2fserver/index.js`, `${at}/api/info`]) {
      const r = await get(api, u);
      assert.notEqual(r.status, 200, u);
      assert.notEqual(r.cc, YEAR, u);
    }
  });
});

test('3.4 guncelleme: icerik degisince damga degisir; sunucu acikken degisen dosya damgali adreste bile saklanmaz', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v44-yuk-'));
  try {
    const file = path.join(dir, 'a.js');
    const indexFile = path.join(dir, 'index.html');
    fs.writeFileSync(file, 'a');
    fs.writeFileSync(indexFile, '<head></head><script src="/js/a.js"></script>');
    const files = new Map([[file, fileMark(fs.statSync(file))]]);
    const S = createStamp({ buildId: 'x-1', files, indexFile });
    const ask = (url) => { const req = { url }; const res = { locals: {} }; S.rewrite(req, res, () => {}); return { url: req.url, cc: S.cacheHeader(res, file, fs.statSync(file)) }; };
    assert.deepEqual(ask('/v/x-1/js/a.js'), { url: '/js/a.js', cc: YEAR });
    assert.deepEqual(ask('/v/x-0/js/a.js'), { url: '/js/a.js', cc: ASK });
    assert.deepEqual(ask('/js/a.js'), { url: '/js/a.js', cc: ASK });
    fs.writeFileSync(file, 'yeni surum'); // zip, sunucu acikken uzerine acildi
    assert.equal(ask('/v/x-1/js/a.js').cc, ASK, 'eski damga altinda yeni icerik saklanmaz');
    const page = (stamp) => { let html = ''; const res = { locals: {}, set: () => res, vary: () => res, type: () => res, send: (x) => { html = x; } }; stamp.indexPage({ method: 'GET', path: '/', headers: {} }, res, assert.fail); return html; };
    assert.match(page(S), /src="\/v\/x-1\/js\/a\.js"/);
    assert.match(page(createStamp({ buildId: 'x-2', files, indexFile })), /src="\/v\/x-2\/js\/a\.js"/);
    // adrese yazilamayan kimlik: damgasiz, bugunku gibi denetlenen adresler
    assert.equal(page(createStamp({ buildId: 'x/"1', files, indexFile })), fs.readFileSync(indexFile, 'utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('3.4: yorumsuz gonderilen kod ayni kod; satir sayisi ayni, dize, sablon ve duzenli ifade bozulmaz', () => {
  const src = "const a = 'http://x'; // yorum\n/* iki\nsatir */ const b = `c // ${ '}' + `// ${1}` } /* d */`;\n   const r = /[/'\"]\\/\\/* x/g.test(a) ? 6 / 2 / 1 : `\n  // kalir`;\n";
  assert.equal(stripJs(src), "const a = 'http://x'; \n\n const b = `c // ${ '}' + `// ${1}` } /* d */`;\nconst r = /[/'\"]\\/\\/* x/g.test(a) ? 6 / 2 / 1 : `\n  // kalir`;\n");
  for (const bad of ["x = 'kapanmadi", 'x = `kapanmadi', '/* kapanmadi']) assert.equal(stripJs(bad), bad);
  assert.equal(stripCss('a{/* x */content:"/* y */"}\n  b{ }'), 'a{ content:"/* y */"}\nb{ }');
  const files = [...walk('public/js'), ...walk('shared')].filter((f) => f.endsWith('.js'));
  for (const f of files) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const out = stripJs(s);
    assert.notEqual(out, s, `${f}: ayirici dosyayi taniyamadi`);
    assert.equal(out.split('\n').length, s.split('\n').length, f);
  }
  // butun dosyalar ayristirilabiliyor (modul sozdizimi ancak bu bayrakla denetlenir)
  const code = `import fs from 'node:fs'; import vm from 'node:vm'; import { stripJs } from ${JSON.stringify(new URL('../../server/strip-comments.js', import.meta.url).href)};
    for (const f of JSON.parse(fs.readFileSync(0, 'utf8'))) new vm.SourceTextModule(stripJs(fs.readFileSync(f, 'utf8')), { identifier: f });`;
  const r = spawnSync(process.execPath, ['--experimental-vm-modules', '--input-type=module', '-e', code], { cwd: ROOT, input: JSON.stringify(files), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('3.4: ulke sinirlarinin kisa hali kayipsiz ve yari boyutta', async () => {
  await withServer({}, async (api) => {
    for (const f of ['countries-il', 'countries-50m']) {
      const raw = fs.readFileSync(path.join(ROOT, `public/data/${f}.geojson`), 'utf8');
      const r = await get(api, `/v/${api.srv.buildId}/data/${f}.pack.json`);
      assert.equal(r.cc, YEAR);
      assert.deepEqual(unpackCollection(JSON.parse(r.text)), JSON.parse(raw));
      assert.equal((await get(api, `/data/${f}.geojson`)).text, raw, 'dosyanin kendisi de duruyor');
    }
    const boy = async (u) => Number((await netFetch(api.base + u, { method: 'HEAD', headers: { 'Accept-Encoding': 'gzip' } })).headers.get('content-length'));
    assert.ok(await boy('/data/countries-il.pack.json') < 0.55 * await boy('/data/countries-il.geojson'));
    assert.equal((await get(api, '/data/places.pack.json')).status, 404);
  });
  const odd = { type: 'FeatureCollection', features: [{ id: 'X', geometry: { type: 'MultiPolygon', coordinates: [[[[1.5, -2], [0.1 + 0.2, 1e-9], [-180, 90]]]] } }, { id: 'Y', geometry: null }] };
  assert.deepEqual(unpackCollection(JSON.parse(JSON.stringify(packCollection(odd)))), odd);
});

test('3.4: br arka planda hazirlanir, ilk isteyen gzip alir; br almayan istemci hep gzip', async () => {
  await withServer({}, async (api) => {
    const { brReady } = await import('../../server/static-gzip.js');
    const u = '/shared/gov-news.js';
    const ask = async (enc) => { const r = await netFetch(api.base + u, { headers: { 'Accept-Encoding': enc } }); return { enc: r.headers.get('content-encoding'), vary: r.headers.get('vary'), text: await r.text() }; };
    const first = await ask('gzip, deflate, br');
    assert.equal(first.enc, 'gzip');
    await brReady();
    const later = await ask('gzip, deflate, br, zstd');
    assert.equal(later.enc, 'br');
    assert.equal(later.text, first.text);
    assert.equal((await ask('gzip')).enc, 'gzip');
    assert.match(later.vary, /Accept-Encoding/i);
  });
});

test('3.4: sonradan inen parca: sunucuya ulasilmadan modul istenmez (tarayici inemeyen modulu bir daha istemez); inemezse yenileme onerilir', async () => {
  const { dom, store, wait } = await import('../yardimcilar/v25-komutanlik-ortak.js');
  const L = await import('../../public/js/late.js');
  const { fetch: was } = globalThis;
  let up = false;
  let asked = 0;
  let loads = 0;
  globalThis.fetch = async () => { asked++; if (!up) throw new TypeError('Failed to fetch'); return { status: 200 }; };
  try {
    const got = L.bring(async () => { loads++; return 'parca'; });
    await wait(20);
    assert.deepEqual([asked, loads], [1, 0], 'baglanti yokken modul istenmez');
    assert.match(dom.toasts.textContent, /bağlantı gelince açılacak/);
    up = true;
    store.emit('connection', true);
    assert.equal(await got, 'parca');
    assert.deepEqual([asked, loads], [2, 1]);
    assert.doesNotMatch(dom.toasts.textContent, /bağlantı gelince açılacak/);
    await assert.rejects(L.bring(async () => { throw new TypeError('yok'); }));
    assert.match(dom.toasts.textContent, /yüklenemedi.*Sayfayı yenile/);
  } finally { globalThis.fetch = was; }
  const app = fs.readFileSync(path.join(ROOT, 'public/js/main-app.js'), 'utf8');
  assert.match(app, /await reach\(\);\s+await loadModules\(list\);\s+await import\('\.\/shortcut-keys\.js'\)/, 'delegenin ilk hareketi');
  assert.match(app, /atMap && e\.key\.startsWith\('Arrow'\)/, 'ok tuslari haritayi gezdirir');
});

test('3.4: delegenin girisinde masa kodu inmez (duragan ice aktarma zinciri); listelerdeki adlar modul tablosunda var', () => {
  const table = fs.readFileSync(path.join(ROOT, 'public/js/main-panels.js'), 'utf8');
  const mods = [...table.matchAll(/\{ key: '([^']+)', path: '([^']+)'/g)].map((m) => ({ key: m[1], path: m[2] }));
  const listOf = (name) => [...table.match(new RegExp(`${name} = new Set\\(\\[([^\\]]*)\\]`))[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const late = [...listOf('DESK_ONLY'), ...listOf('ON_NEED')];
  for (const k of late) assert.ok(mods.some((m) => m.key === k), k);
  const seen = new Set();
  const open = ['/js/main.js', '/js/world-panel.js', '/js/pacts-panel.js', ...mods.filter((m) => !late.includes(m.key)).map((m) => path.posix.join('/js', m.path))];
  while (open.length) {
    const u = open.pop();
    if (seen.has(u)) continue;
    seen.add(u);
    const src = stripJs(fs.readFileSync(path.join(ROOT, u.startsWith('/shared/') ? `.${u}` : `public${u}`), 'utf8'));
    for (const m of src.matchAll(/^\s*(?:import\s*'([^']+)'|(?:import|export)\b[^;'"=]*?from\s*'([^']+)')/gm)) {
      const x = m[1] || m[2];
      open.push(x.startsWith('/') ? x : path.posix.join(path.posix.dirname(u), x));
    }
  }
  for (const u of ['/js/gov-dialog.js', '/js/fx-panel.js', '/js/battle.js', '/js/draw.js', '/js/split-dialog.js', '/js/countries-splitmerge.js', '/js/countries-transfer.js', '/js/panels/war.js',
    '/js/panels/log.js', '/js/panels/profiles.js', '/js/panels/inspector.js', '/shared/combat.js', '/shared/econ-link.js']) assert.equal(seen.has(u), false, u);
  assert.ok(seen.has('/js/render.js') && seen.has('/js/panels/updates.js') && seen.size < 140, `${seen.size} dosya`);
});
