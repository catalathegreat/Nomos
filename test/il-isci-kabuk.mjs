// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Test kabugu (test dosyasi degil): tarayicidaki modul
// iscisini (public/js/province-transfer-worker.js) Node worker_threads icinde DEGISTIRMEDEN kosturur. Tarayicida '/vendor/turf/'
// sunucunun node_modules/@turf/turf klasorudur; burada ayni dosyaya cozulur ve ES modul olarak yuklenir (tarayicidaki gibi:
// UMD globalThis.turf kurar). self.postMessage / self.onmessage parentPort'a baglanir. Kullanan: test/v34-il-isci.test.js.
import { parentPort } from 'node:worker_threads';
import { registerHooks } from 'node:module';

const ROOT = new URL('../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/vendor/turf/')) return next(new URL(`node_modules/@turf/turf/${specifier.slice('/vendor/turf/'.length)}`, ROOT).href, context);
    return next(specifier, context);
  },
});

globalThis.self = {
  postMessage: (m) => parentPort.postMessage(m),
  set onmessage(fn) { parentPort.on('message', (data) => fn({ data })); },
};

await import(new URL('public/js/province-transfer-worker.js', ROOT).href);
