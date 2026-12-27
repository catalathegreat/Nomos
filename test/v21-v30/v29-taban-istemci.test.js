// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v29 2.2 ve 2.3 (kol A), istemci tarafi:
// countries-core.js komitenin tabanina gore TEK ulke dosyasini yukler ve taban degisince (gecirme, geri al) yeni dosyaya
// gecer; Hesap menusu > Komite "Sinirlari illere oturt..." yalniz masada ve yalniz eski tabanda; durduran kayit varken
// sonuk ve nedeni yazili; onay penceresi ne degisecegini soyler, tek istek (session:update borderBase 'il') yollar,
// bildirimde Geri al. Sahte DOM: v18-panel-sahte-dom.js; gercek store.js, ui.js, map.js popupMenu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { installFakeDom, fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');
const STUB = {
  './api.js': 'export const op = (...a) => globalThis.__op(...a);',
  '../undo.js': 'export const runHistory = (...a) => globalThis.__history(...a);',
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    const parent = context.parentURL || '';
    if (STUB[specifier] && /(border-fit|party-ui)\.js$/.test(parent)) return { url: `data:text/javascript,${encodeURIComponent(STUB[specifier])}`, shortCircuit: true };
    return next(specifier, context);
  },
});
const wait = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });
const { body, toasts } = installFakeDom();
document.addEventListener = () => {};
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
FakeEl.prototype.click = function click() { if (!this.disabled) fire(this, 'click'); };
const modalRoot = new FakeEl('div');
modalRoot.id = 'modal-root';
body.append(modalRoot);
const userMenu = new FakeEl('div');
userMenu.id = 'user-menu';
body.append(userMenu);

const { store } = await import('../../public/js/store.js');
const BF = await import('../../public/js/border-fit.js');
const account = await import('../../public/js/main-account.js');
const { setLang } = await import('../../shared/i18n.js');

const SQ = { type: 'Polygon', coordinates: [[[35, 36], [36, 36], [36, 37], [35, 37], [35, 36]]] };
const PROFILES = [
  { id: 'adm', role: 'admin', username: 'masa', displayName: 'Kriz Masası' },
  { id: 'd1', role: 'delegate', username: 'alfa', displayName: 'Alfa Heyeti', groupIds: [] },
];
const world = (me, { settings = {}, countries = {}, items = [] } = {}) => ({
  session: { id: 'S1', code: 'AAAAAA', name: 'Deneme', settings }, me, profiles: me.role === 'admin' ? PROFILES : [me],
  groups: [], layers: [{ id: 'L1', name: 'K', order: 0, visibility: { mode: 'public' } }], items, countries, palette: [],
});
const INFO = { admin: true, viewing: false, presenting: false, connected: true };
const NAMES = { SYR: 'Suriye', GRC: 'Yunanistan' };
const nameOf = (c) => NAMES[c] || c;

// ---------------------------------------------------------------- taban yukleme (countries-core.js)

test('2.2 countries-core: tek dosya, taban ayardan; sabit 50m adresi yok; taban degisince yeni dosyaya gecer', () => {
  const core = read('public/js/countries-core.js');
  assert.match(core, /^import \{[^}]*\bborderBaseOf\b[^}]*\} from '\/shared\/border-base\.js';$/m);
  for (const f of fs.readdirSync(new URL('public/js/', ROOT), { recursive: true }).filter((x) => String(x).endsWith('.js'))) {
    const src = read(`public/js/${String(f).replace(/\\/g, '/')}`).replace(/^\s*\/\/.*$/gm, '');
    assert.equal(/\/data\/countries-(50m|il)\.geojson/.test(src), false, `${f}: ulke dosyasinin adi yalniz shared/border-base.js'te`);
  }
  const load = core.slice(core.indexOf('// ---------------------------------------------------------------- acilis'), core.indexOf('export function initCountries'));
  assert.match(load, /fetchBorderBase\(base\)/);
  assert.match(load, /BORDER_BASE_FILES\[base\]/);
  assert.equal((load.match(/fetch\(/g) || []).length, 1, 'tek fetch: iki dosya ayni anda yuklenmez');
  assert.match(load, /async function switchBorderBase\(base\)/);
  const init = core.slice(core.indexOf('export function initCountries'), core.indexOf('export const init = initCountries;'));
  assert.match(init, /store\.on\('change', onBorderBaseChange\)/);
  assert.match(core, /export function borderBaseDebug\(\)/);
  // countries.js giris dosyasi 68 adda kalir (test/v19-countries-bolme.test.js); hata ayiklama islevi ondan gecmez
  assert.equal(read('public/js/countries.js').includes('borderBaseDebug'), false);
});

// ---------------------------------------------------------------- menu satiri

test('2.3 menu: satir yalniz masada ve yalniz eski tabanda; il tabaninda, delegede, taraf gozunde yok', () => {
  store.setState(world(PROFILES[0]));
  const rows = BF.borderFitMenuRows(INFO, { nameOf });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].label, 'Sınırları illere oturt…');
  assert.equal(rows[0].disabled, false);
  assert.equal(typeof rows[0].onClick, 'function');
  store.setState(world(PROFILES[0], { settings: { borderBase: 'il' } }));
  assert.deepEqual(BF.borderFitMenuRows(INFO, { nameOf }), [], 'il tabaninda satir yok');
  store.setState(world(PROFILES[0]));
  assert.deepEqual(BF.borderFitMenuRows({ ...INFO, viewing: true }, { nameOf }), [], 'taraf gozuyle bakarken yok');
  assert.deepEqual(BF.borderFitMenuRows({ ...INFO, admin: false }, { nameOf }), [], 'delegede yok');
  assert.equal(BF.borderFitMenuRows({ ...INFO, connected: false }, { nameOf })[0].disabled, true, 'baglanti yokken sonuk');
  setLang('en', { reload: false });
  try {
    assert.equal(BF.borderFitMenuRows(INFO, { nameOf })[0].label, 'Fit borders to provinces…');
  } finally { setLang('tr', { reload: false }); }
});

test('2.3 menu: elle degismis sinir ya da devlet ogesi varken satir sonuk, nedeni ve listesi yazili', () => {
  store.setState(world(PROFILES[0], {
    countries: { SYR: { code: 'SYR', geometry: SQ }, GRC: { code: 'GRC', geometry: null, pending: { geometry: SQ } }, TUR: { code: 'TUR', geometry: null, name: 'Boyalı' } },
    items: [{ id: 'i_devlet1', type: 'polygon', kind: 'state', title: 'Kuzey Devleti', geometry: SQ }],
  }));
  const rows = BF.borderFitMenuRows(INFO, { nameOf });
  assert.equal(rows[0].disabled, true);
  const why = 'Sınırı elle değiştirilmiş ülke var: Yunanistan, Suriye, Kuzey Devleti. Bu komite eski sınır verisinde kalır.';
  assert.equal(rows[0].title, why);
  assert.deepEqual(rows[1], { note: why });
  // cok uzun liste kisaltilir
  const many = {};
  for (let i = 0; i < 12; i++) many[`X${String.fromCharCode(65 + i)}A`] = { code: `X${i}`, geometry: SQ };
  store.setState(world(PROFILES[0], { countries: many }));
  assert.match(BF.borderFitMenuRows(INFO, { nameOf })[1].note, /XHA \(\+4\)\. Bu komite/);
});

test('2.3 hesap menusu: satir Komite grubunda; grup 6 satiri gecmez', async () => {
  BF.initBorderFit({});
  store.setState(world(PROFILES[0]));
  store.connected = true;
  account.renderUserMenu();
  const btn = userMenu.querySelector('.user-btn');
  fire(btn, 'click');
  const menu = body.querySelectorAll('.menu-pop').at(-1);
  const labels = [];
  let group = '';
  const walk = (node) => {
    for (const n of node.children) {
      if (n.classList.contains('menu-section')) { group = n.textContent; continue; }
      if (n.classList.contains('menu-more')) { walk(n); continue; }
      if (n.classList.contains('menu-item')) labels.push([group, n.querySelector('.menu-label').textContent]);
    }
  };
  walk(menu);
  fire(btn, 'click');
  const com = labels.filter(([g]) => g === 'Komite').map(([, l]) => l);
  assert.ok(com.includes('Sınırları illere oturt…'), com.join(', '));
  assert.ok(com.length <= 6);
  assert.match(read('public/js/main-panels.js'), /\{ key: 'border-fit', path: '\.\/border-fit\.js', fn: 'initBorderFit', label: \['Sınır verisi', 'Border data'\] \},/);
});

// ---------------------------------------------------------------- onay penceresi ve istek

test('2.3 pencere: ne degisecegini soyler, Vazgec istek yollamaz; onayla tek session:update, bildirimde Geri al', async () => {
  const sent = [];
  globalThis.__op = async (kind, payload) => { sent.push({ kind, payload }); return { session: {} }; };
  const hist = [];
  globalThis.__history = (dir) => { hist.push(dir); };
  store.setState(world(PROFILES[0]));
  store.history = { undo: 1, undoStep: 'a' };
  // Vazgec
  BF.openBorderFit({ nameOf });
  await wait();
  let dlg = modalRoot.querySelector('[role=dialog]');
  assert.ok(dlg, 'pencere acildi');
  const text = dlg.textContent;
  assert.match(text, /Sınırları illere oturt/);
  assert.match(text, /iller ülke sınırına tam oturur/);
  assert.match(text, /1:10m/);
  assert.match(text, /Geri al/);
  assert.match(text, /İçerik farkları/);
  for (const w of ['Fas', 'Cezayir', 'Demçok', 'Septe', 'Melilla', 'Kudüs', 'Kenya', 'Ilemi', 'Baykonur']) assert.ok(text.includes(w), w);
  assert.match(text, /Kudüs ili: ilin tamamı İsrail'de; Doğu Kudüs/, 'Kudus istisnasi kalkti (duzeltme 3)');
  assert.ok(!/Kudüs ili: ilin tamamı Filistin/.test(text));
  assert.ok(dlg.querySelector('details'), 'icerik farklari ikinci katta (details)');
  const btns = () => modalRoot.querySelectorAll('.modal-foot button').map((b) => b.textContent);
  assert.deepEqual(btns(), ['Vazgeç', 'Sınırları illere oturt'], 'Vazgec once, birincil sonra');
  modalRoot.querySelectorAll('.modal-foot button')[0].click();
  await wait();
  assert.equal(sent.length, 0);
  assert.equal(modalRoot.querySelector('[role=dialog]'), null);
  // Onayla
  BF.openBorderFit({ nameOf });
  await wait();
  modalRoot.querySelectorAll('.modal-foot button')[1].click();
  await wait(20);
  assert.deepEqual(sent, [{ kind: 'session:update', payload: { patch: { settings: { borderBase: 'il' } } } }]);
  assert.equal(modalRoot.querySelector('[role=dialog]'), null, 'pencere kapandi');
  const t = toasts.children.at(-1);
  assert.match(t.textContent, /Sınırlar illere oturtuldu/);
  const undoBtn = t.querySelector('button.party-toast-act');
  assert.equal(undoBtn.textContent, 'Geri al');
  undoBtn.click();
  assert.deepEqual(hist, ['undo']);
});

test('2.3 pencere: sunucu reddederse pencere acik kalir, hata yazilir; il tabaninda ya da durduran kayit varken acilmaz', async () => {
  const sent = [];
  globalThis.__op = async (kind, payload) => { sent.push({ kind, payload }); throw Object.assign(new Error('Sınırı elle değiştirilmiş ülke var: Suriye. Bu komite eski sınır verisinde kalır.'), {}); };
  store.setState(world(PROFILES[0]));
  BF.openBorderFit({ nameOf });
  await wait();
  modalRoot.querySelectorAll('.modal-foot button')[1].click();
  await wait(20);
  assert.equal(sent.length, 1);
  assert.ok(modalRoot.querySelector('[role=dialog]'), 'pencere acik kaldi');
  assert.match(toasts.children.at(-1).textContent, /Sınırı elle değiştirilmiş ülke var: Suriye/);
  modalRoot.querySelectorAll('.modal-foot button')[0].click();
  await wait();
  // il tabaninda ve durduran kayit varken pencere acilmaz (yalniz bilgi)
  store.setState(world(PROFILES[0], { settings: { borderBase: 'il' } }));
  assert.equal(BF.openBorderFit({ nameOf }), false);
  store.setState(world(PROFILES[0], { countries: { SYR: { code: 'SYR', geometry: SQ } } }));
  assert.equal(BF.openBorderFit({ nameOf }), false);
  await wait();
  assert.equal(modalRoot.querySelector('[role=dialog]'), null);
});

// ---------------------------------------------------------------- gunluk ve geri al etiketi

test('2.3 gunluk: gecirme kaydi ve geri al adimi kendi etiketini alir (TR ve EN)', async () => {
  const log = await import('../../public/js/panels/log.js');
  const e = { action: 'session:update', fields: ['borderBase'], title: 'Deneme', titleEn: 'Test' };
  assert.equal(log.actionLabel(e.action, e), 'sınırları illere oturttu');
  assert.deepEqual(log.stepPair(e), ['Sınırlar illere oturtuldu', 'Borders fitted to provinces']);
  setLang('en', { reload: false });
  try {
    assert.equal(log.actionLabel(e.action, e), 'fitted the borders to provinces');
  } finally { setLang('tr', { reload: false }); }
});
