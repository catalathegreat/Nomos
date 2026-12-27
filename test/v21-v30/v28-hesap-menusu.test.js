// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v28 4: hesap menusu baslikli gruplarda.
// Gorunum, Dosya, Komite (masa), Yardim; her grup en cok 6 satir; tek duzey alt menu ("Ice / disa aktar", "Arsivle / sil");
// Cikis yap ayri ve en altta. Hicbir satir silinmez: v27'nin butun satirlari yeni grubunda. Delegede "Ben kimim" Yardim'da.
// Sahte DOM: v18-panel-sahte-dom.js; gercek store.js, map.js popupMenu, main-account.js.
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
const account = await import('../../public/js/main-account.js');
const { registerAccountMenuRows } = await import('../../public/js/account-menu.js');
const { textSizeMenuRows } = await import('../../public/js/textsize.js');
const { notifyMenuRows } = await import('../../public/js/notify.js');
const { templateMenuRows } = await import('../../public/js/io/template-menu.js');

// kollarin bugunku kayitli satirlari (yazi boyutu, bildirim; sablon)
registerAccountMenuRows('view', textSizeMenuRows);
registerAccountMenuRows('view', notifyMenuRows);
registerAccountMenuRows('file', (info) => templateMenuRows(info, () => {}));
registerAccountMenuRows('committee', (info) => (info.admin && !info.viewing ? [{ label: 'Kayıtlı komite satırı' }] : []));

const PROFILES = [
  { id: 'adm', role: 'admin', username: 'masa', displayName: 'Kriz Masası' },
  { id: 'd1', role: 'delegate', username: 'alfa', displayName: 'Alfa Heyeti', groupIds: [] },
  { id: 'o1', role: 'observer', username: 'goz', displayName: 'Gözlemci', groupIds: [] },
];
const world = (me) => ({
  session: { id: 'S1', code: 'AAAAAA', name: 'Deneme' }, me, profiles: me.role === 'admin' ? PROFILES : [me],
  groups: [], layers: [{ id: 'L1', name: 'Birlikler', order: 0, visibility: { mode: 'public' } }], items: [], countries: {}, palette: [],
});

// Menuyu acar; doner: gruplar [{ title, rows: [{ label, inMore }] }], kapali alt menuler, en alttaki satir
function open(me, { viewAs = null } = {}) {
  store.setState(world(me));
  store.connected = true;
  if (viewAs) store.setViewAs(viewAs);
  account.renderUserMenu();
  const btn = userMenu.querySelector('.user-btn');
  fire(btn, 'click');
  const menu = dom.body.querySelectorAll('.menu-pop').at(-1);
  const groups = [];
  let cur = { title: '', rows: [] };
  const walk = (node, inMore) => {
    for (const n of node.children) {
      if (n.classList.contains('menu-section')) { groups.push(cur = { title: n.textContent, rows: [] }); continue; }
      if (n.classList.contains('menu-sep')) { groups.push(cur = { title: '-', rows: [] }); continue; }
      if (n.classList.contains('menu-more')) { walk(n, n.getAttribute('aria-label')); continue; }
      if (n.classList.contains('menu-item')) {
        const label = n.querySelector('.menu-label').textContent;
        cur.rows.push({ label, inMore, more: n.classList.contains('menu-more-btn') });
      }
    }
  };
  walk(menu, '');
  const close = () => { fire(btn, 'click'); if (viewAs) store.setViewAs(null); };
  const all = groups.flatMap((g) => g.rows.map((r) => r.label));
  const top = (g) => g.rows.filter((r) => !r.inMore);
  return { groups, all, top, menu, close };
}

// v27 masasinin butun satirlari (genis ekran)
const V27_DESK = ['Sunum kipi (projeksiyon)', 'Yazı boyutu…', 'Bildirimler ve ses…', 'Altlık ayarları…', 'Klavye kısayolları',
  'Proje dosyasını indir (.nomos)…', 'Haritayı yazdır…', 'KML / GeoJSON içe aktar…', 'KML olarak indir', 'GeoJSON olarak indir',
  'Şablon dosyası indir (.nomos)…', 'Görsel yedeğini yükle (.zip)…', 'Tüm ikonları çevrimdışı indir', 'Tarihi ilerlet…', 'Geri sayım…',
  'Kayıtlı komite satırı', 'Komiteyi arşivle…', 'Komiteyi sil…', 'Çıkış yap'];

test('4: masada baslikli dort grup sirayla; her grup en cok 6 ust satir; Cikis yap ayri ve en altta', () => {
  const m = open(PROFILES[0]);
  try {
    const titles = m.groups.map((g) => g.title).filter((x) => x && x !== '-');
    assert.deepEqual(titles, ['Görünüm', 'Dosya · My Maps uyumlu', 'Komite', 'Yardım']);
    for (const g of m.groups) assert.ok(m.top(g).length <= 6, `${g.title}: ${m.top(g).map((r) => r.label).join(', ')}`);
    const last = m.groups.at(-1);
    assert.equal(last.title, '-', 'Cikis yap ayracla ayri');
    assert.deepEqual(last.rows.map((r) => r.label), ['Çıkış yap']);
    const help = m.groups.find((g) => g.title === 'Yardım');
    assert.deepEqual(help.rows.map((r) => r.label), ['Nasıl yapılır?', 'Klavye kısayolları']);
  } finally { m.close(); }
});

test('4: tek duzey alt menu: Ice / disa aktar ve Arsivle / sil; seyrek satirlar icinde, kapali gelir', () => {
  const m = open(PROFILES[0]);
  try {
    const file = m.groups.find((g) => g.title === 'Dosya · My Maps uyumlu');
    assert.deepEqual(m.top(file).map((r) => r.label), ['Proje dosyasını indir (.nomos)…', 'Haritayı yazdır…', 'İçe / dışa aktar']);
    assert.deepEqual(file.rows.filter((r) => r.inMore).map((r) => r.label),
      ['KML / GeoJSON içe aktar…', 'KML olarak indir', 'GeoJSON olarak indir', 'Şablon dosyası indir (.nomos)…', 'Görsel yedeğini yükle (.zip)…', 'Tüm ikonları çevrimdışı indir']);
    const com = m.groups.find((g) => g.title === 'Komite');
    assert.deepEqual(m.top(com).map((r) => r.label), ['Tarihi ilerlet…', 'Geri sayım…', 'Kayıtlı komite satırı', 'Arşivle / sil']);
    assert.deepEqual(com.rows.filter((r) => r.inMore).map((r) => [r.label, r.inMore]), [['Komiteyi arşivle…', 'Arşivle / sil'], ['Komiteyi sil…', 'Arşivle / sil']]);
    for (const g of m.menu.querySelectorAll('.menu-more')) {
      assert.equal(g.hidden, true, 'kapali gelir');
      assert.equal(g.querySelectorAll('.menu-more').length, 0, 'ic ice alt menu yok');
    }
  } finally { m.close(); }
});

test('4: hicbir satir silinmez: v27 masasinin her satiri menude', () => {
  const m = open(PROFILES[0]);
  try {
    assert.deepEqual(V27_DESK.filter((x) => !m.all.includes(x)), []);
    const view = m.groups.find((g) => g.title === 'Görünüm');
    assert.deepEqual(view.rows.map((r) => r.label), ['Sunum kipi (projeksiyon)', 'Yazı boyutu…', 'Bildirimler ve ses…', 'Altlık ayarları…']);
  } finally { m.close(); }
});

test('4: telefonda ileri al, tema ve dil Gorunum grubunda', () => {
  globalThis.innerWidth = 380;
  const mm = globalThis.matchMedia;
  globalThis.matchMedia = (q) => ({ matches: /max-width: 560px/.test(q), addEventListener() {}, removeEventListener() {} });
  const m = open(PROFILES[0]);
  globalThis.matchMedia = mm;
  try {
    const view = m.groups.find((g) => g.title === 'Görünüm');
    const labels = view.rows.map((r) => r.label);
    for (const x of ['İleri al', 'English', 'Sunum kipi (projeksiyon)', 'Altlık ayarları…']) assert.ok(labels.includes(x), `${x}: ${labels.join(', ')}`);
    assert.ok(labels.some((x) => /^(Koyu|Açık) tema$/.test(x)), labels.join(', '));
  } finally {
    m.close();
    globalThis.innerWidth = 1440;
  }
});

test('8.14: delege ve gozlemci: "Ben kimim" Yardim grubunda; Komite yok; dosya satirlari gruplanmaz', () => {
  for (const me of [PROFILES[1], PROFILES[2]]) {
    const m = open(me);
    try {
      const titles = m.groups.map((g) => g.title).filter((x) => x && x !== '-');
      assert.deepEqual(titles, ['Görünüm', 'Dosya · My Maps uyumlu', 'Yardım'], me.role);
      const help = m.groups.find((g) => g.title === 'Yardım');
      assert.deepEqual(help.rows.map((r) => r.label), ['Nasıl yapılır?', 'Klavye kısayolları', 'Ben kimim, ne görüyorum?'], me.role);
      assert.equal(m.menu.querySelectorAll('.menu-more').length, 0, `${me.role}: grup yok`);
      assert.ok(!m.all.some((x) => /Komite|nomos\)|Proje dosyası/.test(x)), m.all.join(', '));
      assert.equal(m.all.at(-1), 'Çıkış yap');
    } finally { m.close(); }
  }
});

test('8.14: masa gozuyle bakarken arsivle / sil ve komite satirlari yok (bugunku kapi)', () => {
  const m = open(PROFILES[0], { viewAs: 'd1' });
  try {
    assert.ok(!m.all.some((x) => /Komiteyi|Tarihi ilerlet|Arşivle/.test(x)), m.all.join(', '));
    assert.ok(m.all.includes('Klavye kısayolları') && m.all.at(-1) === 'Çıkış yap');
  } finally { m.close(); }
});
