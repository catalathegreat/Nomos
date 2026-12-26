// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v24 gorunum kolu, sahte DOM ile davranis:
// gercek store.js, layers.js, forces.js, map.js popupMenu, main-account.js. Delege listesine, denetcisine ve hesap
// menusune fazladan oge girmez; hesap menusunun kapali grubu kayitli satirlari kaybetmez, menuyu kapatmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { installFakeDom, fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const dom = installFakeDom();
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
const userMenu = new FakeEl('div');
userMenu.id = 'user-menu';
dom.body.append(userMenu);

await import('../../shared/i18n.js');
const { store } = await import('../../public/js/store.js');
const LP = await import('../../public/js/panels/layers.js');
const forces = await import('../../public/js/panels/forces.js');
const { popupMenu } = await import('../../public/js/map.js');
const { badgeLetters, onIdColor, partyBadge, deskBadge } = await import('../../public/js/idbadge.js');

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const texts = (root, sel) => root.querySelectorAll(sel).map((n) => n.textContent);

const PROFILES = [
  { id: 'adm', role: 'admin', username: 'masa', displayName: 'Kriz Masası', color: '#dc2626' },
  { id: 'd1', role: 'delegate', username: 'alfa', displayName: 'Alfa Heyeti', color: '#2563eb', groupIds: [] },
];
const world = (me) => ({
  session: { id: 'S1', code: 'AAAAAA', name: 'Deneme' }, me, profiles: me.role === 'admin' ? PROFILES : [me],
  groups: [], layers: [{ id: 'L1', name: 'Birlikler', order: 0, visibility: { mode: 'public' } }],
  items: [{
    id: 'i1', layerId: 'L1', type: 'marker', title: 'Tugay', status: 'active', geometry: { type: 'Point', coordinates: [35, 33] },
    icon: { key: 'zm:armor', color: '#2563eb', echelon: 'brigade' }, visibility: { mode: 'admin' },
  }, {
    id: 'i2', layerId: 'L1', type: 'polygon', title: 'Bolge', status: 'active', style: { color: '#0097a7' }, visibility: { mode: 'inherit' },
    geometry: { type: 'Polygon', coordinates: [[[35, 33], [36, 33], [36, 34], [35, 33]]] },
  }],
  countries: {}, palette: [],
});

let mounted = false;
async function show(me) {
  store.setState(world(me));
  store.connected = true;
  if (!mounted) { LP.init({}); mounted = true; }
  store.emit('change', {});
  await wait(60);
}

test('Harita listesi: masada gorunurluk sozcugu ve ekleme dugmesi var, delegede ikisi de yok; birlik buyuklugu ikonun kendisinden', async () => {
  await show(PROFILES[0]);
  assert.deepEqual(texts(dom.host, '.layer-sub .vis-badge').length, 1, 'masada katmanin gorunurlugu');
  assert.deepEqual(texts(dom.host, '.item-row .vis-ico-text'), ['Sadece siz'], 'yalniz katmandan farkli olan ogede');
  assert.deepEqual(texts(dom.host, '.item-row .ech'), ['Tuğ']);
  assert.equal(dom.host.querySelector('.layers-head button.btn.primary').hidden, false);
  await show(PROFILES[1]);
  assert.equal(dom.host.querySelectorAll('.vis-badge').length, 0, 'delegede katman gorunurlugu yazmaz');
  assert.equal(dom.host.querySelectorAll('.vis-ico, .vis-ico-text').length, 0, 'delegede oge gorunurlugu yazmaz');
  assert.equal(dom.host.querySelectorAll('.more-btn').length, 0);
  assert.equal(dom.host.querySelector('.layers-head button.btn.primary').hidden, true, 'bantta ekleme dugmesi yok');
  assert.deepEqual(texts(dom.host, '.item-row .ech'), ['Tuğ'], 'haritada gorulen rozetle ayni');
  // ikonun kendisi listede rozetsiz cizilir (22 px kutuda kesilmesin)
  assert.ok(!dom.host.querySelectorAll('.item-ico.marker').some((n) => /zm-ic-ech/.test(n.html || '')), 'listede rozetsiz ikon');
});

test('denetci: dort sayi ve "Savas durumu" yalniz Kriz Masasina, yalniz birligi olan isarete', () => {
  const item = { id: 'i1', type: 'marker', title: 'Tugay', forces: [{ typeId: 'x', count: 3 }] };
  const h = { fieldRow: (...a) => new FakeEl('div'), readRow: () => new FakeEl('div'), selectControl: () => new FakeEl('select'), numberControl: () => new FakeEl('input'), checkControl: () => new FakeEl('label'), section: () => new FakeEl('div') };
  assert.equal(forces.forceStatsBar({ item, fullAdmin: false }), null, 'delege');
  assert.equal(forces.forcesStateSection({ item, fullAdmin: false }, h), null, 'delege');
  assert.equal(forces.forceStatsBar({ item: { ...item, forces: [] }, fullAdmin: true }), null, 'birligi yok');
  assert.equal(forces.forceStatsBar({ item: { ...item, type: 'polygon' }, fullAdmin: true }), null, 'isaret degil');
  const bar = forces.forceStatsBar({ item, fullAdmin: true });
  assert.deepEqual(texts(bar, 'dt'), ['birim', 'değer', 'menzil', 'cephane']);
  // "Birlik koy" ile konan ikon: birligi yokken de Birlikler acik gelir; tarafsiz ve birliksiz ikonda kapali
  const opens = (x) => forces.forcesSection({ item: { ...item, forces: [], ...x }, fullAdmin: true }, h).open;
  assert.deepEqual([opens({}), opens({ factionId: 'f1' }), opens({ forces: item.forces })], [false, true, true]);
});

test('acilir menude kapali grup: satirlar gizli gelir, dugme acip kapatir, menu acik kalir; ok tuslari gizli satiri gezmez', async () => {
  const keys = [];
  const add = document.addEventListener;
  document.addEventListener = (ev, fn) => { if (ev === 'keydown') keys.push(fn); };
  const anchor = new FakeEl('button');
  dom.body.append(anchor);
  const seen = [];
  let closedBy = 0;
  const handle = popupMenu(anchor, [
    { label: 'Bir', onClick: () => { closedBy++; } },
    { more: 'Ötekiler', items: [{ label: 'İki', onClick: () => seen.push('iki') }, null, { label: 'Üç' }], open: false, onToggle: (on) => seen.push(on) },
  ]);
  const menu = handle.node;
  const group = menu.querySelector('.menu-more');
  const btn = menu.querySelector('.menu-more-btn');
  await wait(5); // menu dinleyicileri bir sonraki adimda eklenir
  document.addEventListener = add;
  const walk = (n) => {
    const out = [];
    document.activeElement = menu;
    for (let i = 0; i < n; i++) {
      for (const fn of keys) fn({ key: 'ArrowDown', target: menu, preventDefault() {}, stopPropagation() {} });
      out.push(document.activeElement.querySelector('.menu-label').textContent);
    }
    return out;
  };
  assert.deepEqual(walk(3), ['Bir', 'Ötekiler', 'Bir'], 'kapali grup gezilmez');
  assert.equal(group.hidden, true);
  assert.equal(btn.getAttribute('aria-expanded'), 'false');
  assert.equal(btn.querySelector('.menu-hint').textContent, ', 2', 'sayi yalniz gercek satirlar');
  assert.deepEqual(texts(group, '.menu-label'), ['İki', 'Üç']);
  fire(btn, 'click');
  assert.equal(group.hidden, false);
  assert.equal(btn.getAttribute('aria-expanded'), 'true');
  assert.ok(menu.parentNode, 'menu kapanmadi');
  assert.deepEqual(walk(4), ['Bir', 'Ötekiler', 'İki', 'Üç'], 'acik grup gezilir');
  fire(btn, 'click');
  assert.equal(group.hidden, true);
  assert.deepEqual(seen, [true, false]);
  assert.equal(closedBy, 0);
  handle.close();
  anchor.remove();
});

test('hesap menusu: masada kapaliyken 13 satir, kayitli dosya satirlari grupta; delegede grup yok', async () => {
  const account = await import('../../public/js/main-account.js');
  const { registerAccountMenuRows, accountMenuRows } = await import('../../public/js/account-menu.js');
  registerAccountMenuRows('file', (info) => (info.admin ? [{ label: 'Kayıtlı satır' }] : []));
  const open = (me) => {
    store.setState(world(me));
    store.connected = true;
    account.renderUserMenu();
    const btn = userMenu.querySelector('.user-btn');
    fire(btn, 'click');
    const menu = dom.body.querySelector('.menu-pop');
    const group = menu.querySelector('.menu-more');
    const inside = group ? group.querySelectorAll('.menu-item') : [];
    const visible = menu.querySelectorAll('.menu-item').filter((n) => !(group && group.hidden && inside.includes(n)));
    const out = { visible: visible.map((n) => n.querySelector('.menu-label').textContent), inside: inside.map((n) => n.querySelector('.menu-label').textContent), group, btn, menu };
    return out;
  };
  const admin = open(PROFILES[0]);
  assert.ok(admin.group && admin.group.hidden, 'grup kapali gelir');
  assert.ok(admin.visible.length <= 13, `gorunen satir ${admin.visible.length}: ${admin.visible.join(', ')}`);
  assert.ok(admin.visible.includes('Proje dosyasını indir (.nomos)…') && admin.visible.includes('Haritayı yazdır…'), 'sik iki dosya satiri gorunur');
  assert.ok(admin.inside.includes('Kayıtlı satır'), 'kollarin kayitli satiri grupta');
  assert.ok(admin.inside.includes('KML olarak indir') && admin.inside.includes('Tüm ikonları çevrimdışı indir'));
  assert.equal(accountMenuRows('file', { admin: true }).length, 1);
  assert.equal(admin.menu.querySelector('.menu-who .party-badge').textContent, 'KM', 'masa rozeti notr KM');
  assert.ok(admin.menu.querySelector('.menu-who .party-badge').classList.contains('is-desk'));
  fire(admin.btn, 'click');
  const delegate = open(PROFILES[1]);
  assert.equal(delegate.group, null, 'delegede uc dosya satiri gruplanmaz');
  assert.ok(!delegate.visible.some((x) => /nomos\)|Kayıtlı|çevrimdışı|Komite|yedeğini/.test(x)), delegate.visible.join(', '));
  assert.equal(delegate.menu.querySelector('.menu-who .party-badge').textContent, 'AH', 'yalniz kendi adindan');
  fire(delegate.btn, 'click');
});

test('kimlik rozeti: harfler yalniz addan, dile gore buyuk; yazi her renkte en az 4,5; Kriz Masasi notr KM / CS', () => {
  assert.equal(badgeLetters('Kuzey Cumhuriyeti', 'tr'), 'KC');
  assert.equal(badgeLetters('israil', 'tr'), 'İS');
  assert.equal(badgeLetters('israil', 'en'), 'IS');
  assert.equal(badgeLetters('', 'tr'), '?');
  assert.equal(badgeLetters('  (2) ', 'tr'), '2');
  const lin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = (h) => { const n = parseInt(h.slice(1), 16); return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (let r = 0; r <= 255; r += 15) {
    for (let g = 0; g <= 255; g += 15) {
      for (let b = 0; b <= 255; b += 15) {
        const id = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
        assert.ok(ratio(onIdColor(id), id) >= 4.5, `${id} ${ratio(onIdColor(id), id).toFixed(2)}`);
      }
    }
  }
  const b = partyBadge('Alfa', '#2563eb');
  assert.equal(b.getAttribute('aria-hidden'), 'true', 'ad yaninda yazar, rozet okunmaz');
  assert.equal(b.style.getPropertyValue('--id'), '#2563eb');
  assert.equal(partyBadge('Alfa', 'javascript:alert(1)').style.getPropertyValue('--id'), '#64748b', 'gecersiz renk yazilmaz');
  assert.equal(deskBadge().style.getPropertyValue('--id'), '', 'masanin kimlik rengi yok');
});
