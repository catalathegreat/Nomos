// SPEC-v15 4, kol B: Savas sekmesindeki "Bilanco / Tally" bolumu (public/js/panels/war-tally.js). Kurgusal Model BM kriz
// haritasi masa oyunu; zararsiz arayuz kodu. Bolum kucuk bir sahte DOM ile kurulur (v14-saat-istemci.test.js kalibi):
// gercek tablo (caption, th scope, tfoot), yalniz uygulanmis raporlar, durum satiri, kayit dolu uyarisi, kalici
// gizlilik notu, "Bultene gonder" iki dilli taslak, "Buyut" penceresi ve aralik secimi. Gercek tiklama tarayicida
// sinandi (docs/denetim/paket2-2026-11-15/uygulama-b.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const wait = (ms = 0) => new Promise((r) => { setTimeout(r, ms); });

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}
const local = memoryStorage();
local.setItem('nomos.lang', 'tr');
globalThis.localStorage = local;
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;

// ---------------------------------------------------------------- kucuk sahte DOM
class FakeNode {}
class FakeText extends FakeNode {
  constructor(text) { super(); this.data = String(text); this.parentNode = null; }
  get textContent() { return this.data; }
}
function matchOne(n, sel) {
  const re = /([a-zA-Z][\w-]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g;
  let m;
  let any = false;
  while ((m = re.exec(sel))) {
    any = true;
    if (m[1] && n.tagName !== m[1].toUpperCase()) return false;
    if (m[2] && !n.classList.contains(m[2])) return false;
    if (m[3] && n.id !== m[3]) return false;
    if (m[4]) {
      const v = n.getAttribute(m[4]);
      if (v === null) return false;
      if (m[5] !== undefined && v !== m[5]) return false;
    }
  }
  return any;
}
class FakeEl extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.childNodes = [];
    this.parentNode = null;
    this.attrs = {};
    this.dataset = {};
    this.style = { setProperty() {} };
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.selected = false;
    this.open = false;
    this.id = '';
    this.value = '';
    const cls = new Set();
    this.classList = {
      add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)),
      contains: (c) => cls.has(c) || String(this.className || '').split(' ').includes(c),
      toggle: (c, on) => { const want = on === undefined ? !cls.has(c) : !!on; if (want) cls.add(c); else cls.delete(c); return want; },
    };
    this.className = '';
  }
  get isConnected() { let x = this; while (x.parentNode) x = x.parentNode; return x === globalThis.document.body; }
  get children() { return this.childNodes.filter((n) => n instanceof FakeEl); }
  get firstChild() { return this.childNodes[0] || null; }
  get lastElementChild() { const c = this.children; return c[c.length - 1] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(new FakeText(v)); }
  set innerHTML(v) { this.childNodes = []; const s = String(v).replace(/<[^>]*>/g, ''); if (s) this.append(new FakeText(s)); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); }
  getAttribute(k) {
    if (k in this.attrs) return this.attrs[k];
    if (k.startsWith('data-')) { const d = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()); return d in this.dataset ? String(this.dataset[d]) : null; }
    return null;
  }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); }
  removeEventListener(ev, fn) { this.listeners[ev] = (this.listeners[ev] || []).filter((x) => x !== fn); }
  dispatch(ev, extra = {}) { for (const fn of this.listeners[ev] || []) fn({ target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...extra }); }
  append(...nodes) { for (const n of nodes) { if (n === null || n === undefined) throw new Error('append(null): tarayici ekrana "null" yazar'); const c = n instanceof FakeNode ? n : new FakeText(n); if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.childNodes.push(c); } }
  after(n) { const p = this.parentNode; if (!p) return; if (n.parentNode) n.parentNode.removeChild(n); const i = p.childNodes.indexOf(this); n.parentNode = p; p.childNodes.splice(i + 1, 0, n); }
  removeChild(n) { this.childNodes = this.childNodes.filter((x) => x !== n); n.parentNode = null; return n; }
  replaceChild(next, old) { const i = this.childNodes.indexOf(old); if (i < 0) return old; if (next.parentNode) next.parentNode.removeChild(next); this.childNodes[i] = next; next.parentNode = this; old.parentNode = null; return old; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  closest(sel) { for (let x = this; x instanceof FakeEl; x = x.parentNode) if (matchOne(x, sel)) return x; return null; }
  focus() { globalThis.document.activeElement = this; }
  all() { const out = []; const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } }; walk(this); return out; }
  querySelectorAll(sel) { const parts = sel.split(',').map((s) => s.trim()); return this.all().filter((n) => parts.some((p) => p.split(/\s+/).length === 1 ? matchOne(n, p) : desc(n, p, this))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
// "a b" alt secici: yalniz iki parca yeter
function desc(n, sel, scope) {
  const [up, me] = sel.split(/\s+/);
  if (!matchOne(n, me)) return false;
  for (let x = n.parentNode; x && x !== scope.parentNode; x = x.parentNode) if (x instanceof FakeEl && matchOne(x, up)) return true;
  return false;
}
globalThis.Node = FakeNode;
globalThis.Element = FakeEl;
const body = new FakeEl('body');
globalThis.document = {
  documentElement: new FakeEl('html'),
  body,
  activeElement: null,
  createElement: (tag) => new FakeEl(tag),
  createTextNode: (text) => new FakeText(text),
  getElementById: (id) => body.all().find((n) => n.id === id) || null,
  querySelector: (sel) => body.querySelector(sel),
  addEventListener: () => {},
  removeEventListener: () => {},
};
document.activeElement = body;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
const modalRoot = new FakeEl('div'); modalRoot.id = 'modal-root';
const toastRoot = new FakeEl('div'); toastRoot.id = 'toast-root';
const panel = new FakeEl('div'); panel.id = 'panel-war';
body.append(modalRoot, toastRoot, panel);

const { store } = await import('../../public/js/store.js');
const T = await import('../../public/js/panels/war-tally.js');
const { tallyReports, tallyText } = await import('../../shared/casualty.js');
const { LIMITS } = await import('../../shared/schema.js');

// war.js sectionBox'in yalin kopyasi (baslik, rozet, ozet, govde)
const sectionBox = (key, { title, count = null, sum = '', help = '' }, ...kids) => {
  const det = new FakeEl('details');
  det.classList.add('war-sec');
  det.dataset.sec = key;
  const head = new FakeEl('summary');
  head.append(title);
  if (count !== null) { const c = new FakeEl('span'); c.classList.add('colors-count'); c.append(String(count)); head.append(c); }
  if (sum) { const s = new FakeEl('span'); s.classList.add('war-sec-sum'); s.append(sum); head.append(s); }
  det.helpText = help;
  const b = new FakeEl('div'); b.classList.add('war-sec-body'); b.append(...kids.filter(Boolean));
  det.append(head, b);
  return det;
};
const emptyState = (icon, title, text) => { const d = new FakeEl('div'); d.classList.add('empty-state'); d.append(title, ' ', text); return d; };
const svgIcon = () => null;
const deps = { sectionBox, helpHint: () => ({}), emptyState, svgIcon };

const FA = { id: 'f_aaaaaa', name: 'Lübnan Ordusu', order: 0 };
const FB = { id: 'f_bbbbbb', name: 'Kuzey Milisleri', order: 1 };
const FC = { id: 'f_cccccc', name: 'Deniz Kuvveti', order: 2 };
const admin = { id: 'p_admin1', role: 'admin', displayName: 'Kriz Masası' };
const inf = (lost, extra = {}) => ({ typeId: 't_inf001', name: 'Piyade', category: 'infantry', before: 100, after: 100 - lost, lost, ...extra });
const tank = (lost, damaged = 0) => ({ typeId: 't_tank01', name: 'Tank', category: 'tank', before: 20, after: 20 - lost, lost, ...(damaged ? { damaged } : {}) });
function battle(id, { applied = true, appliedAt = 1000, gameDate, civ = [], aUnits, bUnits, aF = [FA], uf } = {}) {
  const a = aUnits || [{ itemId: 'i_aaaaa1', lines: [inf(10, { killed: 4, wounded: 5, captured: 1 }), tank(3, 1)] }];
  const b = bUnits || [{ itemId: 'i_bbbbb1', lines: [inf(7, { wounded: 2, captured: 3 })] }];
  return {
    id, createdAt: appliedAt - 10, applied, ...(applied ? { appliedAt } : {}), ...(gameDate ? { gameDate } : {}),
    conditions: {}, notes: [], roundsLog: [],
    sides: [{ key: 'A', factions: aF, units: a }, { key: 'B', factions: [FB], units: b }],
    basis: [...a, ...b].map((u) => ({ itemId: u.itemId, lat: 0, lng: 0, lines: [] })),
    ...(uf ? { unitFactions: uf } : {}), civilians: civ,
  };
}
function setBattles(battles, extra = {}) {
  store.setState({
    session: { id: 's_test01', name: 'Komite', settings: {} },
    me: admin, profiles: [admin], layers: [], items: [], groups: [], bulletins: [], log: [], online: [],
    factions: [FA, FB, FC], relations: {}, unitTypes: [], battles, ...extra,
  });
}
function mount() {
  for (const c of [...panel.childNodes]) panel.removeChild(c);
  const det = T.tallySection(deps);
  panel.append(det);
  return det;
}
const text = (n) => (n ? n.textContent : '');
const cells = (tr) => tr.children.map((c) => text(c));

test('uygulanmis rapor yoksa bos durum; tablo, aralik ve dugmeler yok', () => {
  T.resetTallyState();
  setBattles([battle('b_000001', { applied: false })]);
  const det = mount();
  assert.match(text(det.querySelector('.empty-state')), /Henüz uygulanmış çatışma yok/);
  assert.equal(det.querySelector('table'), null);
  assert.equal(det.querySelector('[data-field="act.tallyPost"]'), null);
  assert.equal(det.dataset.sec, 'tally');
});

test('gercek tablo: caption, th scope=col, th scope=row, tfoot Toplam; yalniz uygulananlar; sayilar hesapla birebir', () => {
  T.resetTallyState();
  const list = [
    battle('b_000001', { civ: [{ itemId: 'i_bbbbb1', casualties: 6, by: 'A' }] }),
    battle('b_000002', { appliedAt: 2000 }),
    battle('b_000003', { applied: false }),
  ];
  setBattles(list);
  const det = mount();
  const table = det.querySelector('table');
  assert.ok(table && table.classList.contains('war-tally') && table.classList.contains('rep-table'));
  const cap = table.querySelector('caption');
  assert.match(text(cap), /^Taraf başına bilanço, tüm oturum$/);
  const scroll = det.querySelector('.war-tally-scroll');
  assert.equal(scroll.getAttribute('role'), 'region');
  assert.equal(scroll.getAttribute('tabindex'), '0');
  assert.equal(scroll.getAttribute('aria-labelledby'), cap.id);
  const cols = table.querySelectorAll('th[scope="col"]');
  assert.equal(cols.length, 7);
  assert.match(cols[1].getAttribute('title'), /Kayıp \(ölü, yaralı, esir\)/);
  assert.match(text(cols[5]), /Araç kaybı \(uçak ve gemi dahil\)/, 'uzun ad gorunmez metinde');
  const rows = table.querySelector('tbody').children;
  const expect = tallyReports(list, { factions: [FA, FB, FC] });
  assert.equal(expect.counted, 2);
  assert.deepEqual(rows.map((r) => text(r.children[0])), ['Lübnan Ordusu', 'Kuzey Milisleri']);
  assert.deepEqual(cells(rows[0]).slice(1), ['20', '8', '10', '2', '4', '6']);
  assert.deepEqual(cells(rows[1]).slice(1), ['14', '4', '4', '6', '0', '0']);
  for (const r of rows) assert.equal(r.children[0].getAttribute('scope'), 'row');
  const foot = table.querySelector('tfoot').children[0];
  assert.deepEqual(cells(foot), ['Toplam', '34', '12', '14', '8', '4', '6']);
  assert.match(text(det.querySelector('.war-tally-status')), /^2 uygulanmış çatışma sayıldı\. 1 uygulanmamış rapor sayılmadı\.$/);
  assert.equal(det.querySelector('.war-tally-status').getAttribute('aria-live'), 'polite');
  assert.match(text(det), /Ayrıca 2 araç onarıma alındı\./);
  assert.equal(text(det.querySelector('.colors-count')), '2');
  assert.equal(text(det.querySelector('.war-sec-sum')), '2 tarafın kayıpları: 34 kişi, 4 araç · 2 çatışma'); // SPEC-v36 6.6, SPEC-v40 3 (D-03)
  assert.equal(det.querySelector('.war-tally-full'), null);
});

test('ortak satiri: yalniz Sivil hucresi dolu, digerleri bos (0 yazilmaz)', () => {
  T.resetTallyState();
  setBattles([battle('b_000001', {
    aF: [FA, FC], aUnits: [{ itemId: 'i_aaaaa1', lines: [inf(1, { killed: 1 })] }, { itemId: 'i_ccccc1', lines: [] }],
    uf: { i_aaaaa1: FA.id, i_ccccc1: FC.id, i_bbbbb1: FB.id }, civ: [{ itemId: 'i_bbbbb1', casualties: 5, by: 'A' }],
  })]);
  const joint = mount().querySelector('tr.war-tally-joint');
  // SPEC-v40 3 (D-03): Arac bastan sona sifir, sutunu yok
  assert.deepEqual(cells(joint), ['Lübnan Ordusu ve Deniz Kuvveti (ortak)', '', '', '', '', '5']);
});

test('kalici gizlilik notu SPEC metniyle; kayit dolu uyarisi 50 raporda', () => {
  T.resetTallyState();
  const many = Array.from({ length: LIMITS.battles }, (_, i) => battle(`b_${String(i).padStart(6, '0')}`, { applied: i === 0 }));
  setBattles(many);
  const det = mount();
  assert.match(text(det.querySelector('.war-tally-privacy')), /Sayılar gizli birliklerin kayıplarını, adlar delegelerin görmediği tarafları da içerebilir; yayınlamadan önce kimlerin göreceğini seçin\./);
  assert.match(text(det.querySelector('.war-tally-full')), /^Kayıt dolu \(50 rapor\)/);
});

test('"Bultene gonder" bulletin:compose ile iki dilli taslagi yayar; aralikta catisma yokken pasif', async () => {
  T.resetTallyState();
  const list = [battle('b_000001', { gameDate: '2026-03-12' }), battle('b_000002', { applied: false })];
  setBattles(list);
  const got = [];
  store.on('bulletin:compose', (x) => got.push(x));
  const det = mount();
  const btn = det.querySelector('[data-field="act.tallyPost"]');
  assert.equal(btn.disabled, false);
  btn.dispatch('click');
  assert.equal(got.length, 1);
  assert.equal(got[0], tallyText(tallyReports(list, { factions: [FA, FB, FC] })));
  assert.match(got[0], /^Çatışma bilançosu \(12\/03\/2026, 1 çatışma\)\n[\s\S]*\n\nCasualty tally \(12\/03\/2026, 1 battle\)/);
  assert.equal(T.tallyTextNow(), got[0]);
  // oyun tarihi araligi bos kalan aralik: dugme pasif, tablo yerine not
  const mode = det.querySelector('[data-field="tally.mode"]');
  mode.value = 'gameDate';
  mode.dispatch('change');
  const det2 = panel.querySelector('details');
  assert.notEqual(det2, det, 'bolum yerinde yeniden kuruldu');
  const from = det2.querySelector('[data-field="tally.fromDate"]');
  from.value = '13/03/2026';
  from.dispatch('change');
  await wait(); // tarih kutusu Tab ile cikinca odak gecsin diye yenileme bir tur sonra
  const det3 = panel.querySelector('details');
  assert.equal(det3.querySelector('[data-field="act.tallyPost"]').disabled, true);
  assert.match(text(det3.querySelector('.war-tally-none')), /Bu aralıkta uygulanmış çatışma yok\./);
  assert.match(text(det3.querySelector('.war-tally-status')), /^0 uygulanmış çatışma sayıldı\./);
  assert.equal(JSON.parse(local.getItem('nomos.warTally')).mode, 'gameDate', 'yalniz kip saklanir');
  assert.equal(local.getItem('nomos.warTally').includes('2026'), false, 'tarih saklanmaz');
  // gecersiz tarih: kutu aria-invalid, uyari metni
  const bad = det3.querySelector('[data-field="tally.fromDate"]');
  bad.value = '45/99';
  bad.dispatch('change');
  await wait();
  const det4 = panel.querySelector('details');
  assert.equal(det4.querySelector('[data-field="tally.fromDate"]').getAttribute('aria-invalid'), 'true');
  assert.match(text(det4.querySelector('.war-tally-wait')), /Geçerli bir tarih yazın/);
  assert.equal(det4.querySelector('table'), null);
  await wait();
});

test('tur kipleri: baglanti yokken not; kayitli kip yeniden yuklemede okunur; depo kapaliyken cokmez', () => {
  local.setItem('nomos.warTally', JSON.stringify({ mode: 'sinceRound' }));
  T.resetTallyState();
  setBattles([battle('b_000001')]);
  const det = mount();
  assert.equal(det.querySelector('[data-field="tally.mode"]').value, 'sinceRound');
  assert.match(text(det.querySelector('.war-tally-wait')), /Kayıt noktaları bağlantı gelince yüklenir\./);
  local.setItem('nomos.warTally', '{bozuk');
  assert.equal(T.loadMode(), 'all');
  const saved = globalThis.localStorage;
  globalThis.localStorage = { getItem() { throw new Error('kapali'); }, setItem() { throw new Error('kapali'); } };
  try {
    assert.equal(T.loadMode(), 'all');
    T.resetTallyState();
    const d = mount();
    const mode = d.querySelector('[data-field="tally.mode"]');
    mode.value = 'all';
    assert.doesNotThrow(() => mode.dispatch('change'));
  } finally { globalThis.localStorage = saved; }
});

test('rangeFor: son kriz turundan beri previousRound ile (otomatik ve dosyasi eksik tur atlanir); iki tur arasi; ters sira', () => {
  const rounds = [
    { id: 'r_000001', name: 'Tur 1 sonu', createdAt: 100 },
    { id: 'r_000002', name: 'Tur 2 sonu', createdAt: 200 },
    { id: 'r_000003', name: 'Geri yükleme öncesi', createdAt: 300, auto: true },
    { id: 'r_000004', name: 'Tur 3', createdAt: 400, missing: true },
  ];
  const base = { mode: 'sinceRound', fromRound: '', toRound: '', fromDate: '', toDate: '', rounds, roundsState: 'ready' };
  const since = T.rangeFor(base);
  assert.deepEqual(since.range, { kind: 'time', from: 200, to: null });
  assert.equal(since.round.id, 'r_000002');
  assert.deepEqual(T.rangeFor({ ...base, rounds: [] }), { wait: 'noRound' });
  assert.deepEqual(T.rangeFor({ ...base, rounds: null, roundsState: 'error' }), { wait: 'rounds' });
  assert.deepEqual(T.rangeFor({ ...base, roundsState: 'loading' }).range, since.range, 'tazelenirken eski liste');
  const between = { ...base, mode: 'rounds' };
  assert.deepEqual(T.rangeFor(between).range, { kind: 'time', from: null, to: null }, 'oturumun basi ile simdi');
  assert.deepEqual(T.rangeFor({ ...between, toRound: 'r_000001' }).range, { kind: 'time', from: null, to: 100 });
  assert.deepEqual(T.rangeFor({ ...between, fromRound: 'r_000001', toRound: 'r_000002' }).range, { kind: 'time', from: 100, to: 200 });
  assert.deepEqual(T.rangeFor({ ...between, fromRound: 'r_000002', toRound: 'r_000001' }), { wait: 'order' });
  const dates = { ...base, mode: 'gameDate' };
  assert.deepEqual(T.rangeFor({ ...dates, fromDate: '12/03/2026', toDate: '' }).range, { kind: 'gameDate', from: '2026-03-12', to: null });
  assert.deepEqual(T.rangeFor({ ...dates, fromDate: '14/03/2026', toDate: '12/03/2026' }), { wait: 'dateOrder' });
  assert.deepEqual(T.rangeFor({ ...dates, fromDate: 'x' }), { wait: 'date' });
  assert.deepEqual(T.rangeFor({ ...base, mode: 'all' }).range, { kind: 'all' });
});

test('"Buyut" penceresi ayni tabloyu gosterir; penceredeki "Bultene gonder" once kapatir sonra yayar', async () => {
  local.setItem('nomos.warTally', JSON.stringify({ mode: 'all' }));
  T.resetTallyState();
  const list = [battle('b_000001'), battle('b_000002', { appliedAt: 3000 })];
  setBattles(list);
  const det = mount();
  const got = [];
  store.on('bulletin:compose', (x) => got.push(x));
  det.querySelector('[data-field="act.tallyWide"]').dispatch('click');
  const box = modalRoot.querySelector('.modal');
  assert.ok(box && box.classList.contains('wide') && box.classList.contains('war-tally-modal'));
  const wideRows = box.querySelector('tbody').children.map(cells);
  const panelRows = det.querySelector('tbody').children.map(cells);
  assert.deepEqual(wideRows, panelRows);
  assert.notEqual(box.querySelector('caption').id, det.querySelector('caption').id, 'kimlik cakismaz');
  const before = got.length;
  const postBtn = box.querySelectorAll('button').find((b) => text(b) === 'Bültene gönder');
  postBtn.dispatch('click');
  await wait();
  assert.equal(modalRoot.querySelector('.modal'), null, 'pencere kapandi');
  assert.equal(got.length, before + 1);
  assert.match(got[got.length - 1], /\n\nCasualty tally/);
});

test('tallySignature aralik ve damgasiz raporun ikon tarafi degisince degisir', () => {
  T.resetTallyState();
  setBattles([battle('b_000001')], { items: [{ id: 'i_aaaaa1', factionId: FA.id }] });
  const a = T.tallySignature();
  setBattles([battle('b_000001')], { items: [{ id: 'i_aaaaa1', factionId: FC.id }] });
  assert.notEqual(T.tallySignature(), a);
  // damgali raporda ikonun bugunku tarafi bilancoyu degistirmez; imza da ona bakmaz
  setBattles([battle('b_000001', { uf: { i_aaaaa1: FA.id, i_bbbbb1: FB.id } })], { items: [{ id: 'i_aaaaa1', factionId: FA.id }] });
  const b = T.tallySignature();
  setBattles([battle('b_000001', { uf: { i_aaaaa1: FA.id, i_bbbbb1: FB.id } })], { items: [{ id: 'i_aaaaa1', factionId: FC.id }] });
  assert.equal(T.tallySignature(), b);
});

test('war.js kancalari: import, bolum varsayilan kapali, imza, catismalarin altinda ve kurulumda yok, silme onayi', () => {
  const war = read('public/js/panels/war.js');
  assert.match(war, /import \{ tallySection, tallySignature \} from '\.\/war-tally\.js';/);
  assert.match(war, /SECTION_DEFAULTS\.tally = false;/);
  assert.match(war, /tallySignature\(\), \/\/ SPEC-v15 4/);
  assert.match(war, /if \(!setupStage\(\)\) battles\.after\(tallySection\(\{ sectionBox, helpHint, emptyState, svgIcon \}\)\);/);
  assert.match(war, /rapor bilançodan çıkar\.', 'Delete this report\? Results already applied to the map are not undone; the report leaves the tally\.'/);
  // render bolumu yalniz tam yetkide kurar (taraf gozu ve sunum fullAdmin'i kapatir)
  assert.match(war, /if \(!fullAdmin\(\)\) \{\n    if \(root\.firstChild\) clear\(root\);/);
  const css = read('public/css/war.css');
  assert.match(css, /\.modal \.war-tally th\[scope="row"\], \.modal \.war-tally thead th:first-child \{ background: var\(--surface\);/);
  assert.match(css, /position: sticky; left: 0; background: var\(--surface-panel\);/);
  // war-tally.js icindeki her t( cagrisi iki dilli
  const src = read('public/js/panels/war-tally.js');
  for (const m of src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'\s*(\)|,)/g)) assert.equal(m[2], ',', `tek dilli: ${m[1]}`);
  assert.ok(!src.includes('—') && !read('shared/casualty.js').includes('—'), 'em dash yok');
});

test('taraf gozu ve sunumda bolum yerinde yeniden kurulmaz (fullAdmin)', () => {
  T.resetTallyState();
  setBattles([battle('b_000001')]);
  const det = mount();
  store.presenting = true;
  try {
    assert.equal(store.isViewingAs(), true);
    const mode = det.querySelector('[data-field="tally.mode"]');
    mode.value = 'gameDate';
    mode.dispatch('change');
    assert.equal(panel.querySelector('details'), det, 'sunumda bolum yenilenmez');
  } finally { store.presenting = false; }
  local.setItem('nomos.warTally', JSON.stringify({ mode: 'all' }));
});

// ================================================================ inceleme duzeltmeleri (v15-duzeltme.md)

test('inceleme R2-1: yeni tur kaydedilince (gunluk kaydi snapshot:create) "son kriz turundan beri" yeni turu kullanir', async () => {
  local.setItem('nomos.warTally', JSON.stringify({ mode: 'sinceRound' }));
  T.resetTallyState();
  const R1 = { id: 'r_000001', name: 'Tur 1', createdAt: 1500 };
  const R2 = { id: 'r_000002', name: 'Tur 2 sonu', createdAt: 2500 };
  let rounds = [R1];
  let calls = 0;
  T.setRoundsLoader(async () => { calls += 1; return { snapshots: rounds.slice() }; });
  try {
    setBattles([battle('b_000001', { appliedAt: 1000 }), battle('b_000002', { appliedAt: 2000 })], { log: [{ t: 10, action: 'item:create' }] });
    store.connected = true;
    let det = mount();
    const mode = det.querySelector('[data-field="tally.mode"]');
    mode.value = 'sinceRound';
    mode.dispatch('change');
    await wait(10);
    det = panel.querySelector('details');
    assert.equal(T.rangeFor().round.id, 'r_000001');
    assert.match(text(det.querySelector('.war-tally-status')), /^1 uygulanmış çatışma sayıldı\./);
    assert.match(T.tallyTextNow(), /1 çatışma/);
    // tur sonu penceresi (ya da Gecmis "Turu kaydet", baska sekme) yeni turu kaydetti: gunluk yamasi gelir
    rounds = [R1, R2];
    const before = calls;
    store.raw.log.push({ t: 20, action: 'snapshot:create' });
    store.emit('change', { log: true });
    await wait(10);
    assert.equal(calls, before + 1, 'tur listesi bir kez tazelendi');
    assert.equal(T.rangeFor().round.id, 'r_000002', 'aralik yeni turdan');
    det = panel.querySelector('details');
    assert.match(text(det.querySelector('.war-tally-status')), /^0 uygulanmış çatışma sayıldı\./);
    assert.equal(T.tallyTextNow().includes('1 çatışma'), false, 'bultene eski aralik gitmez');
    // tur disi gunluk kaydi listeyi yeniden istemez
    store.raw.log.push({ t: 30, action: 'item:update' });
    store.emit('change', { log: true });
    await wait(10);
    assert.equal(calls, before + 1);
    // tur silinince de tazelenir
    rounds = [R1];
    store.raw.log.push({ t: 40, action: 'snapshot:delete' });
    store.emit('change', { log: true });
    await wait(10);
    assert.equal(T.rangeFor().round.id, 'r_000001');
    // tam durum (yeniden baglanma) da listeyi bayat sayar: kopukken kaydedilen tur gorulur (dogrulama Y-3, F7b)
    rounds = [R1, R2];
    const beforeFull = calls;
    store.emit('change', { full: true });
    await wait(10);
    assert.equal(calls, beforeFull + 1, 'tam durumda liste yeniden istendi');
    assert.equal(T.rangeFor().round.id, 'r_000002');
    // yaris: yavas bir liste istegi surerken tur kaydedilirse eski yanit yeni listeyi ezmez
    let release;
    let slow = true;
    T.setRoundsLoader(() => {
      if (slow) { slow = false; return new Promise((res) => { release = () => res({ snapshots: [R1] }); }); }
      return Promise.resolve({ snapshots: [R1, R2] });
    });
    store.emit('change', { full: true });
    await wait(10);
    assert.equal(typeof release, 'function', 'yavas istek yolda');
    store.raw.log.push({ t: 50, action: 'snapshot:create' });
    store.emit('change', { log: true });
    await wait(10);
    release();
    await wait(10);
    assert.equal(T.rangeFor().round.id, 'r_000002', 'gec gelen eski liste yok sayildi');
  } finally {
    T.setRoundsLoader(null);
    store.connected = false;
    local.setItem('nomos.warTally', JSON.stringify({ mode: 'all' }));
    T.resetTallyState();
  }
});

test('inceleme R3-12: gecersiz tarih kutusu hata metnine aria-describedby ile bagli', async () => {
  local.setItem('nomos.warTally', JSON.stringify({ mode: 'gameDate' }));
  T.resetTallyState();
  setBattles([battle('b_000001', { gameDate: '2026-03-12' })]);
  const det = mount();
  const from = det.querySelector('[data-field="tally.fromDate"]');
  from.value = '31/02/2026';
  from.dispatch('change');
  await wait();
  const det2 = panel.querySelector('details');
  const box = det2.querySelector('[data-field="tally.fromDate"]');
  const err = det2.querySelector('.war-tally-wait');
  assert.equal(box.getAttribute('aria-invalid'), 'true');
  assert.equal(err.getAttribute('role'), 'alert');
  assert.ok(err.id, 'hata satirinin kimligi var');
  assert.equal(box.getAttribute('aria-describedby'), err.id);
  // gecerli kutu bagli degil
  const to = det2.querySelector('[data-field="tally.toDate"]');
  assert.equal(to.getAttribute('aria-describedby'), null);
  local.setItem('nomos.warTally', JSON.stringify({ mode: 'all' }));
  T.resetTallyState();
});

test('inceleme R4-3 M39: ayni anda kaydedilmis iki tur secilince bos tablo degil "ters sira" uyarisi', () => {
  const rounds = [{ id: 'r_000001', name: 'Tur 1', createdAt: 100 }, { id: 'r_000002', name: 'Tur 2', createdAt: 100 }];
  const s = { mode: 'rounds', fromRound: 'r_000001', toRound: 'r_000002', fromDate: '', toDate: '', rounds, roundsState: 'ready' };
  assert.deepEqual(T.rangeFor(s), { wait: 'order' });
});

test('SPEC-v22 2.10: tanimli hava grubunun kaybi Arac sutununda, altinda iki dilli not; hava grubu yoksa not yok', () => {
  T.resetTallyState();
  const ship = { itemId: 'i_ship01', lines: [{ typeId: 't_cv0001', name: 'Gemi', category: 'carrier', before: 1, after: 1, lost: 0 }] };
  const b = battle('b_000001', { aUnits: [ship] });
  b.carrier = [{
    itemId: 'i_ship01', typeId: 't_cv0001', name: 'Gemi', side: 'A', aircraft: 8, flown: 2, lost: 3, withShip: 1, inflicted: 4,
    embarked: [{ typeId: 't_f35001', name: 'F-35C', category: 'fighter', aboard: 20, launched: 8, lost: 3, withShip: 1, inflicted: 4 }],
  }];
  setBattles([b]);
  const det = mount();
  const rows = det.querySelector('table').querySelector('tbody').children;
  assert.deepEqual(cells(rows[0]), ['Lübnan Ordusu', '0', '0', '0', '0', '4'], 'Sivil bastan sona sifir, sutunu yok (SPEC-v40 3, D-03)');
  assert.equal(text(det.querySelector('.war-tally-airwing')),
    'Araç kaybına uçak gemisi hava gruplarından düşürülen ya da batan gemiyle giden 4 hava aracı dahildir. Hava grubu seçilmemiş gemilerin soyut hava grubu kalıcı olmadığından sayılmaz.');
  T.resetTallyState();
  setBattles([battle('b_000001')]);
  assert.equal(mount().querySelector('.war-tally-airwing'), null);
});
