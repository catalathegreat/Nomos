// SPEC-v25 geri al istemci testinin sahte tarayicisi (kurgusal Model BM kriz haritasi; zararsiz kod). Test dosyasi degildir. Yalniz
// public/js/undo.js'in ice aktarilabilmesi icin gereken en az nesneler.
export async function clientEnv() {
  const { registerHooks } = await import('node:module');
  const ROOT = new URL('../../', import.meta.url);
  registerHooks({
    resolve(specifier, context, next) {
      return next(specifier.startsWith('/shared/') ? new URL(`.${specifier}`, ROOT).href : specifier, context);
    },
  });
  const store = () => {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  };
  globalThis.localStorage = store();
  globalThis.sessionStorage = store();
  globalThis.window = globalThis;
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  class FakeNode {}
  const el = () => Object.assign(new FakeNode(), { style: {}, dataset: {}, classList: { add() {}, remove() {}, contains: () => false, toggle() {} }, setAttribute() {}, append() {}, addEventListener() {} });
  globalThis.Node = FakeNode;
  globalThis.document = {
    documentElement: el(), body: el(), activeElement: null, createElement: el, createTextNode: el, getElementById: () => null,
    querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {}, removeEventListener: () => {},
  };
  const i18n = await import('../../shared/i18n.js');
  const undo = await import('../../public/js/undo.js');
  return { undo, i18n };
}
