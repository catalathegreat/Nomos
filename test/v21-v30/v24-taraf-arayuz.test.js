// v24 taraf arayuzu (public/js/panels/party-*.js, profiles.js): "Taraf ekle" ve "Giriş ekle" pencereleri, giris kartlari, kart
// listesi ve ayrintisi, renk, ad, silme, ayirma. Kurgusal Model BM kriz haritasi; zararsiz arayuz kodu.
// docs/tasarim-v24/taraf-tasarim.md 3, 4, 5, 6, 9, 13.6, 15. Sahte DOM ve soket taraf-dom.mjs'te; islemler gercek sunucu
// kurallarindan gecer. Tarayicidaki hali tools/duman s02 ve s24.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROOT, W, body, byId, store, sock, sync, world, op, apply } from '../yardimcilar/taraf-dom.mjs';

const i18n = await import('../../shared/i18n.js');
const ui = await import('../../public/js/ui.js');
const profiles = await import('../../public/js/panels/profiles.js');
const dlg = await import('../../public/js/panels/party-dialog.js');
const del = await import('../../public/js/panels/party-delete.js');
const { partySender } = await import('../../public/js/panels/party-send.js');
const undo = await import('../../public/js/undo.js');
const { partyCards, PARTY_TONES } = await import('../../shared/party.js');

const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const tick = (ms = 0) => new Promise((r) => { setTimeout(r, ms); });
const settle = async (n = 8) => { for (let i = 0; i < n; i++) await tick(); };
const inLang = (lang, fn) => { const prev = i18n.getLang(); i18n.setLang(lang, { reload: false }); try { return fn(); } finally { i18n.setLang(prev, { reload: false }); } };

let seq = 0;
const party = (name, { user = `u${++seq}`, role = 'delegate', shown = '', ...o } = {}) => op('party:create', {
  name, account: { username: user, password: 'Deneme-1234', role, displayName: shown }, faction: {}, ...o,
});
const cards = () => partyCards(store.raw, { lang: 'tr' });
const card = (name) => cards().find((c) => c.name === name);
const created = () => W.calls.filter((c) => c.kind === 'party:create');
const kinds = () => W.calls.map((c) => c.kind);
const marker = (extra = {}) => {
  const layer = W.s.layers.find((l) => l.name === 'Gizli') || op('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).layer;
  return op('item:create', { item: { type: 'marker', layerId: layer.id, geometry: { type: 'Point', coordinates: [35, 33] }, ...extra } }).item;
};
const itemNow = (id) => W.s.items.find((x) => x.id === id);

// pencere
const top = () => { const b = byId('modal-root').lastElementChild; return b ? b.querySelector('.modal') : null; };
const f = (key) => top().querySelector(`[data-field="${key}"]`);
const title = () => (top() ? top().querySelector('h3').textContent : '');
const errText = () => { const e = top().querySelector('.form-error'); return e && !e.hidden ? e.textContent : ''; };
const closeX = () => top().querySelector('.modal-head').querySelector('button').click();
const type = (node, text) => { node.value = text; node.fire('input'); };
const enter = (node, extra = {}) => node.fire('keydown', { key: 'Enter', ...extra });
const toggle = (node, on) => { node.checked = on; node.fire('change'); };
const choose = (node, value) => { node.value = value; node.fire('change'); };
const press = async (key) => { f(key).click(); await settle(); await tick(15); };
async function start(opts) {
  const state = { result: null };
  dlg.openPartyDialog(opts).then((r) => { state.result = r; });
  await tick(40);
  return state;
}
const open = async (p) => { p.catch?.(() => {}); await tick(40); };

// panel
const panel = () => byId('panel-profiles');
const byField = (key) => panel().querySelector(`[data-field="${key}"]`);
const cardNode = (id) => panel().querySelectorAll('.party-card').find((n) => n.dataset.id === id);
async function showPanel() {
  if (!panel().listeners.focusout) profiles.init();
  store.emit('change', { full: true });
  await tick(40);
}
const tap = async (key) => { byField(key).click(); await tick(40); };

// ================================================================ Taraf ekle

test('pencere: ad bos ve odakli, iki anahtar acik, en az kullanilan ton secili, Gelismis kapali', async () => {
  world();
  party('Kuzey', { color: '#2563eb' });
  await start();
  assert.equal(title(), 'Taraf ekle');
  assert.equal(document.activeElement, f('np.name'));
  assert.equal(f('np.name').value, '');
  for (const k of ['np.signin', 'np.army']) {
    assert.equal(f(k).checked, true);
    assert.equal(f(k).getAttribute('role'), 'switch');
    assert.ok(byId(f(k).getAttribute('aria-describedby')), 'alt satirina bagli');
  }
  const radios = top().querySelectorAll('input').filter((n) => n.getAttribute('type') === 'radio');
  assert.equal(radios.length, PARTY_TONES.length, 'tonlar gercek radyo girdileri');
  assert.deepEqual(radios.filter((n) => n.checked).map((n) => n.value), ['#facc15'], 'ikinci tarafa ikinci ton');
  assert.equal(radios[0].getAttribute('aria-label'), 'Mavi, Kuzey kullanıyor');
  assert.ok(top().querySelectorAll('details').every((d) => !d.open));
  assert.match(top().textContent, /@taraf1 · şifre hazır/);
  type(f('np.name'), 'Doğu Birliği');
  assert.match(top().textContent, /@dogu_birligi · şifre hazır/);
  assert.equal(top().querySelector('.party-plate').textContent, 'DB', 'baslikta canli plaka');
  assert.deepEqual(top().querySelectorAll('.btn').slice(-3).map((b) => b.textContent), ['Vazgeç', 'Ekle ve yenisi', 'Ekle ve bitir']);
  await press('np.cancel');
  assert.equal(W.calls.length, 0);
  assert.equal(top(), null);
});

test('v38 T2: yeni tarafta renk on yuzde sorulmaz; ton izgarasi ve "Başka renk…" kapali "Gelişmiş: renk" icinde, ozet onerilen tonun adini yazar', async () => {
  world();
  party('Kuzey', { color: '#2563eb' });
  await start();
  const sum = f('np.color');
  assert.ok(sum, '"Gelişmiş: renk" ozeti var');
  const box = sum.parentNode;
  assert.equal(box.tagName.toLowerCase(), 'details');
  assert.equal(box.open, false, 'kapali gelir');
  assert.match(sum.textContent, /^Gelişmiş: renk/);
  assert.match(sum.textContent, /Sarı · öneri/, 'otomatik onerilen ton adiyla; hex yazilmaz');
  assert.doesNotMatch(sum.textContent, /#[0-9a-f]{6}/i);
  const radios = top().querySelectorAll('input').filter((n) => n.getAttribute('type') === 'radio');
  assert.equal(radios.length, PARTY_TONES.length);
  assert.ok(radios.every((n) => box.contains(n)), 'tonlar yalniz Gelismis icinde');
  assert.ok(box.contains(f('sw.new.other')), '"Başka renk…" Gelismis icinde');
  // on yuzde "Renk" yazisi yok
  const labels = top().querySelectorAll('span, b, label').filter((n) => /^Renk$/.test(n.textContent.trim()) && !box.contains(n));
  assert.equal(labels.length, 0, 'on yuzde Renk etiketi yok');
  // degistirmek isteyen icin ton secimi yine gider
  type(f('np.name'), 'Doğu');
  toggle(f('sw.new.#14b8a6'), true);
  assert.match(f('np.color').textContent, /Turkuaz/);
  await press('np.add');
  assert.equal(created()[0].color, '#14b8a6');
});

test('v38 T2: var olan orduya baglanan yeni giriste Gelismis renk gizli, renk o taraftan gelir', async () => {
  world();
  const k = party('Kuzey', { color: '#2563eb' });
  await start();
  choose(f('np.bind'), k.faction.id);
  const wrap = top().querySelector('.party-color');
  assert.equal(f('np.color').parentNode.hidden, true, 'Gelismis renk gizli');
  assert.match(wrap.textContent, /Renk Kuzey tarafından gelir\./);
  await press('np.cancel');
  assert.equal(top(), null);
});

test('Ekle ve bitir: tek party:create; giris, ordu ve renk birlikte dogar; kart sifreyle acilir, ilk odak Kopyala', async () => {
  world();
  const st = await start();
  type(f('np.name'), 'Kuzey Cumhuriyeti');
  await press('np.add');
  assert.equal(W.calls.length, 1);
  const [c] = W.calls;
  assert.match(c.reqId, /^[A-Za-z0-9_-]{8,64}$/);
  assert.equal(c.account.username, 'kuzey_cumhuriyeti');
  assert.equal(c.account.password.length, 10);
  assert.deepEqual([c.color, c.faction, c.group, c.relations, c.legend], ['#2563eb', {}, null, {}, false]);
  const k = card('Kuzey Cumhuriyeti');
  assert.ok(k.army && k.accounts.length === 1 && !k.accounts[0].colorDiffers);
  assert.equal(title(), 'Giriş kartı · Kuzey Cumhuriyeti');
  assert.ok(top().textContent.includes(c.account.password));
  assert.match(top().textContent, /Aynı kartla birden çok delege girebilir/);
  assert.equal(document.activeElement, f('kart.kopyala'));
  // hizli ve basili tutulan Enter sayilmaz, 500 ms sonra calisir
  assert.equal(enter(f('kart.kopyala')).defaultPrevented, true);
  await tick(520);
  assert.equal(enter(f('kart.kopyala'), { repeat: true }).defaultPrevented, true);
  assert.equal(enter(f('kart.kopyala')).defaultPrevented, false);
  await press('kart.kapat');
  assert.equal(top(), null);
  assert.equal(st.result.faction.name, 'Kuzey Cumhuriyeti');
});

test('Enter ekler ve siradakine gecer (renkteyken de); bos Enter bitirir, biriken kartlar tek tabloda', async () => {
  world();
  await start();
  type(f('np.name'), 'Kuzey');
  enter(f('np.name'));
  await settle();
  assert.equal(f('np.name').value, '');
  assert.equal(document.activeElement, f('np.name'));
  assert.equal(top().querySelector('.party-dlg-sub').textContent, '1 taraf eklendi');
  assert.equal(f('np.add').textContent, 'Bitti');
  type(f('np.name'), 'Güney');
  assert.equal(f('np.add').textContent, 'Ekle ve bitir');
  enter(top().querySelectorAll('input').find((n) => n.getAttribute('type') === 'radio' && n.checked));
  await settle();
  enter(f('np.name'));
  await settle();
  await tick(15);
  assert.equal(title(), 'Giriş kartları');
  assert.equal(created().length, 2);
  for (const c of created()) assert.ok(top().textContent.includes(c.account.password));
  assert.deepEqual(created().map((c) => c.color), ['#2563eb', '#facc15']);
});

test('istek surerken basilan Enter kaybolmaz, basili tutulan sayilmaz; o arada yazilan siradaki addir', async () => {
  world();
  W.answer = () => 'slow';
  await start();
  type(f('np.name'), 'Kuzey');
  enter(f('np.name'));
  await settle();
  assert.equal(f('np.name').value, '', 'yanit beklenirken kutu bos');
  type(f('np.name'), 'Güney');
  W.answer = null;
  enter(f('np.name'), { repeat: true });
  W.release();
  await settle(12);
  assert.equal(created().length, 1, 'basili tutulan Enter ekletmez');
  assert.equal(f('np.name').value, 'Güney');
  W.answer = () => 'slow';
  enter(f('np.name'));
  await settle();
  type(f('np.name'), 'Doğu');
  enter(f('np.name'));
  W.answer = null;
  W.release();
  await settle(12);
  assert.deepEqual(created().map((c) => c.name), ['Kuzey', 'Güney', 'Doğu']);
});

test('ret gelince yazilan ad kutuda kalir; eklenmis sayilmaz', async () => {
  world();
  W.answer = () => 'refuse';
  await start();
  type(f('np.name'), 'Kuzey');
  await press('np.again');
  assert.equal(errText(), 'koptu');
  assert.equal(f('np.name').value, 'Kuzey');
  W.answer = null;
  await press('np.add');
  assert.equal(card('Kuzey').accounts.length, 1);
});

test('Esc, × ve Vazgec biriken kartlari acar; ad doluyken Esc ve × bir kez sorar; dis tik kapatmaz', async () => {
  for (const how of ['esc', 'x', 'cancel']) {
    world();
    await start();
    type(f('np.name'), 'Kuzey');
    await press('np.again');
    type(f('np.name'), 'Yarım');
    const win = top();
    const ev = win.parentNode.fire('mousedown');
    assert.equal(ev.defaultPrevented, true, 'odak bozulmaz');
    assert.equal(top(), win);
    const go = () => { if (how === 'esc') f('np.name').fire('keydown', { key: 'Escape' }); else if (how === 'x') closeX(); else f('np.cancel').click(); };
    go();
    if (how !== 'cancel') {
      assert.match(errText(), /Yazdıklarınız eklenmedi/);
      assert.equal(top(), win, 'ilk basis sorar');
      go();
    }
    await settle();
    await tick(15);
    assert.equal(title(), 'Giriş kartı · Kuzey', how);
    assert.equal(created().length, 1);
  }
});

test('iki anahtar birden kapanmaz; girissiz tarafta kart yok, bildirimde Kaldir silme penceresini acar; ordusuz taraf', async () => {
  world();
  await start();
  toggle(f('np.signin'), false);
  assert.match(top().textContent, /Giriş açılmaz, Kriz Masası oynatır/);
  toggle(f('np.army'), false);
  assert.equal(f('np.army').checked, true, 'son acik olan acik kalir');
  assert.match(top().textContent, /En az biri açık kalır: giriş ya da ordu/);
  type(f('np.name'), 'Sahil Milisleri');
  await press('np.add');
  assert.deepEqual([created()[0].account, created()[0].faction], [null, {}]);
  assert.equal(top(), null, 'giris karti acilmaz');
  const act = byId('toast-root').querySelector('.party-toast-act');
  assert.equal(act.textContent, 'Kaldır');
  act.click();
  await tick(40);
  assert.equal(title(), '"Sahil Milisleri" tarafı silinsin mi?');
  await press('del.no');
  await start();
  toggle(f('np.army'), false);
  type(f('np.name'), 'Basın');
  await press('np.add');
  assert.equal(created()[1].faction, null);
  assert.equal(card('Basın').army, false);
});

test('rol Gozlemci secilince ordu kapanir; ordu anahtarina dokunulduysa dokunulmaz', async () => {
  world();
  await start();
  choose(f('np.role'), 'observer');
  assert.equal(f('np.army').checked, false);
  choose(f('np.role'), 'delegate');
  assert.equal(f('np.army').checked, true);
  toggle(f('np.army'), true);
  choose(f('np.role'), 'observer');
  assert.equal(f('np.army').checked, true);
  await press('np.cancel');
});

test('dogrulama: bos ve gorunmez ad, ayni ad iki Enter, kisa sifre, dolu kullanici adi; odak hatali alanda, Gelismis acilir', async () => {
  world();
  party('Kuzey', { user: 'kuzey' });
  await start();
  await press('np.add');
  assert.equal(errText(), 'Tarafın adını yazın.');
  assert.equal(document.activeElement, f('np.name'));
  assert.equal(f('np.name').getAttribute('aria-invalid'), 'true');
  type(f('np.name'), '​⁠');
  await press('np.add');
  assert.equal(errText(), 'Tarafın adını yazın.');
  type(f('np.name'), 'KUZEY');
  enter(f('np.name'));
  await settle();
  assert.equal(errText(), `"Kuzey" adında bir taraf zaten var. Yine de eklemek için yeniden Ekle'ye ya da Enter'a basın.`);
  assert.equal(W.calls.length, 0);
  enter(f('np.name'));
  await settle();
  assert.equal(created().length, 1, 'ikinci Enter ekler');
  assert.equal(created()[0].account.username, 'kuzey2');
  const adv = f('np.adv').parentNode;
  type(f('np.name'), 'Doğu');
  f('np.pass').value = 'abc';
  await press('np.again');
  assert.match(errText(), /Şifre en az 4 karakter/);
  assert.equal(adv.open, true);
  assert.equal(document.activeElement, f('np.pass'));
  f('np.pass').value = 'abcd1234';
  type(f('np.user'), 'kuzey');
  await press('np.again');
  assert.match(errText(), /"kuzey" kullanıcı adı zaten var/);
  assert.equal(document.activeElement, f('np.user'));
  assert.equal(created().length, 1);
});

test('baska masa adi az once aldiysa yeni oneri yazilir, kendiliginden eklenmez; ikinci basista eklenir', async () => {
  world();
  await start();
  type(f('np.name'), 'Kuzey');
  let raced = false;
  W.answer = () => {
    if (!raced) { raced = true; apply({ kind: 'profile:create', username: 'kuzey', password: 'abcd1234', displayName: 'Öteki', role: 'delegate' }); sync(); }
    return 'ok';
  };
  await press('np.add');
  assert.equal(errText(), 'Bu ad az önce alındı; kuzey2 önerildi.');
  assert.equal(f('np.user').value, 'kuzey2');
  assert.equal(card('Kuzey'), undefined);
  await press('np.add');
  assert.equal(card('Kuzey').accounts[0].username, 'kuzey2');
});

test('zaman asimi: ayni reqId ve birebir ayni yuk yeniden gider, ikinci taraf dogmaz, kart dogru sifreyle acilir', async () => {
  world();
  await start();
  type(f('np.name'), 'Kuzey');
  W.answer = () => 'silent'; // sunucu yazdi, yanit kayboldu
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...a) => real(fn, ms === 20000 ? 5 : ms, ...a);
  f('np.add').click();
  globalThis.setTimeout = real;
  await tick(30);
  await settle();
  assert.match(errText(), /sonuç bilinmiyor/);
  assert.equal(W.s.profiles.length, 2, 'sunucuda yazildi');
  W.answer = null;
  await press('np.add');
  const [a, b] = created();
  assert.deepEqual(a, b);
  assert.equal(W.s.profiles.length, 2, 'ikinci giris dogmadi');
  assert.equal(W.s.factions.length, 1);
  assert.equal(title(), 'Giriş kartı · Kuzey');
  assert.ok(top().textContent.includes(a.account.password));
});

test('zaman asimindan sonra kutular degistiyse ya da sunucu istegi bilmiyorsa kart sifresiz; asimsiz ret olagan rettir', async () => {
  world();
  const lost = () => Promise.reject(Object.assign(new Error('x'), { code: 'timeout' }));
  let n = 0;
  const s1 = partySender({ send: (k, p) => (n++ ? Promise.resolve({ profile: { id: 'p1' }, replay: true, sameRequest: p.name === 'Kuzey' }) : lost()) });
  await assert.rejects(s1.send('1', () => ({ name: 'Kuzey' })), { code: 'timeout' });
  assert.equal(s1.unknown(), true);
  const r1 = await s1.send('2', () => ({ name: 'Güney' }));
  assert.deepEqual([r1.known, r1.payload.name, s1.unknown()], [false, 'Güney', false]);
  // "zaten var": sunucu reqId'yi bilmiyor
  const got = party('Doğu', { user: 'dogu' });
  let k = 0;
  const build = () => ({ name: 'Doğu', account: { username: 'DOGU', password: 'gizli-99' } });
  const s2 = partySender({ send: () => (k++ ? Promise.reject(new Error('zaten var')) : lost()) });
  await assert.rejects(s2.send('1', build));
  const r2 = await s2.send('1', build);
  assert.deepEqual([r2.data.profile.id, r2.known], [got.profile.id, false]);
  const s3 = partySender({ send: () => Promise.reject(new Error('zaten var')) });
  await assert.rejects(s3.send('1', build), /zaten var/);
  // her deneme kendi reqId'siyle: basaridan sonra yenisi
  const ids = [];
  const s4 = partySender({ send: (kk, p) => { ids.push(p.reqId); return Promise.resolve({}); } });
  await s4.send('1', build);
  await s4.send('1', build);
  assert.notEqual(ids[0], ids[1]);
});

test('baglanti yokken pencere acik kalir ve soyler; Ekle pasif, baglanti gelince yeniden etkin', async () => {
  world();
  await start();
  type(f('np.name'), 'Kuzey');
  sock.connected = false;
  await press('np.add');
  assert.equal(errText(), 'Bağlantı yok; hiçbir şey eklenmedi.');
  assert.equal(f('np.name').value, 'Kuzey');
  store.setConnected(false);
  assert.deepEqual(['np.add', 'np.again', 'np.cancel'].map((k) => f(k).disabled), [true, true, false]);
  sock.connected = true;
  store.setConnected(true);
  assert.equal(f('np.add').disabled, false);
  assert.equal(errText(), '');
  await press('np.add');
  assert.equal(created().length, 1);
});

test('iliskiler: kapali gelir, dort yazili dugme, Tarafsiz gonderilmez; baska ordu yoksa yazar', async () => {
  world();
  await start();
  assert.match(top().textContent, /İlişkilerbaşka ordu yok/);
  type(f('np.name'), 'Kuzey');
  await press('np.again');
  const box = f('np.rels').parentNode;
  assert.match(box.textContent, /herkesle Tarafsız/);
  box.open = true;
  box.fire('toggle');
  const fid = W.s.factions[0].id;
  const btn = (k) => f(`np.rel.${fid}.${k}`);
  assert.deepEqual(['ally', 'neutral', 'ceasefire', 'hostile'].map((k) => btn(k).textContent), ['Dost', 'Tarafsız', 'Ateşkes', 'Düşman']);
  btn('hostile').click();
  assert.equal(btn('hostile').getAttribute('aria-checked'), 'true');
  assert.equal(document.activeElement, btn('hostile'));
  assert.match(box.textContent, /Kuzey: Düşman/);
  type(f('np.name'), 'Güney');
  await press('np.add');
  assert.deepEqual(created().map((c) => c.relations), [{}, { [fid]: 'hostile' }]);
  assert.deepEqual(Object.values(W.s.relations), ['hostile']);
  assert.equal(W.calls.length, 2, 'iliski ayri istek degil');
});

test('Gelismis: kabine (var olan, yeni), yetki, lejant, var olan orduya baglama; kabinenin actigi oge sayisi yazar', async () => {
  world();
  const g = op('group:create', { group: { name: 'Kabine A', color: '#0f766e' } }).group;
  marker({ visibility: { mode: 'custom', allowedGroups: [g.id] } });
  const kuzey = party('Kuzey', { user: 'kuzey' });
  await start();
  type(f('np.name'), 'Güney');
  type(f('np.group'), 'kabine a');
  assert.match(top().textContent, /Kabine A kabinesine açık 1 öğeyi hemen görür\./);
  f('np.canEdit').checked = true;
  f('np.legend').checked = true;
  await press('np.again');
  let c = created()[0];
  assert.deepEqual([c.account.groupIds, c.group, c.account.canEdit, c.legend], [[g.id], null, true, true]);
  assert.equal(card('Güney').legend, true);
  type(f('np.name'), 'Doğu');
  assert.deepEqual([f('np.canEdit').checked, f('np.legend').checked], [false, false], 'ayarlar siradakine tasinmaz');
  type(f('np.group'), 'Muhalefet');
  assert.match(top().textContent, /"Muhalefet" kabinesi girişle birlikte açılır\./);
  await press('np.again');
  c = created()[1];
  assert.deepEqual([c.account.groupIds, c.group], [[], { name: 'Muhalefet' }]);
  type(f('np.name'), 'İstihbarat');
  choose(f('np.bind'), kuzey.faction.id);
  assert.match(top().textContent, /Kuzey ordusuna bağlanır/);
  await press('np.add');
  c = created()[2];
  assert.deepEqual([c.faction, c.account.displayName, c.relations, c.legend], [{ id: kuzey.faction.id }, 'İstihbarat', {}, false]);
  assert.deepEqual(card('Kuzey').accounts.map((a) => a.name), ['Kuzey', 'İstihbarat']);
});

// ================================================================ Giris ekle

test('Giris ekle: rengi ve ordusu taraftan; kutu isaretlenmedikce eski oge acilmaz, isaretlenince party:joinVisibility', async () => {
  world();
  const kuzey = party('Kuzey', { user: 'kuzey', color: '#14b8a6' });
  marker({ visibility: { mode: 'custom', allowedProfiles: [kuzey.profile.id] } });
  const gizli = marker({ visibility: { mode: 'admin' } });
  op('intel:reveal', { itemId: gizli.id, factionId: kuzey.faction.id });
  await open(dlg.openSignInDialog(kuzey.faction.id));
  assert.equal(title(), 'Kuzey için giriş ekle');
  assert.equal(f('na.join').checked, false);
  assert.match(top().textContent, /Kuzey tarafına daha önce açılmış 2 öğeyi de görsün/);
  assert.match(top().textContent, /1 öğe olduğu gibi\. İstihbaratla açılmış 1 ikon yine tahmini sayıyla\. Açıklamaları görünmez\./);
  type(f('na.name'), 'Savunma Bakanlığı');
  enter(f('na.name'));
  await settle();
  assert.deepEqual(kinds(), ['party:create']);
  assert.deepEqual([W.calls[0].faction, W.calls[0].account.displayName, W.calls[0].account.username, W.calls[0].account.groupIds],
    [{ id: kuzey.faction.id }, 'Savunma Bakanlığı', 'savunma_bakanligi', []]);
  type(f('na.name'), 'İstihbarat');
  f('na.join').checked = true;
  await press('na.add');
  const made = card('Kuzey').accounts;
  assert.deepEqual(made.map((a) => [a.name, a.color]), [['Kuzey', '#14b8a6'], ['Savunma Bakanlığı', '#14b8a6'], ['İstihbarat', '#14b8a6']]);
  assert.deepEqual(W.calls.filter((c) => c.kind === 'party:joinVisibility').map((c) => [c.from, c.to]), [[kuzey.profile.id, made[2].id]]);
  assert.deepEqual(itemNow(gizli.id).intel.profiles, [kuzey.profile.id, made[2].id], 'istihbaratli ikon tahmini sayiyla');
  assert.equal(title(), 'Giriş kartları');
  assert.match(top().textContent, /Kuzey · Savunma Bakanlığı/);
});

test('ordusuz tarafa Giris ekle penceresi acilmaz (kart bolunurdu); once ordu acilir', async () => {
  world();
  const p = party('Basın', { faction: null });
  await dlg.openSignInDialog(p.profile.id);
  assert.equal(top(), null);
  const id = await del.openArmyFor(card('Basın'));
  const c = card('Basın');
  assert.deepEqual([c.army, c.id, c.accounts.map((a) => a.id)], [true, id, [p.profile.id]]);
});

// ================================================================ kart listesi

test('kart listesi: her durumun alt satiri; olagan kartta dugme yok, girissizde "Giriş ekle"; ozet taraf ve girisi ayirir', async () => {
  world();
  const g = op('group:create', { group: { name: 'Kabine A', color: '#0f766e' } }).group;
  const kuzey = party('Kuzey', { user: 'kuzey' });
  party('', { user: 'kuzey_ist', faction: { id: kuzey.faction.id } });
  const guney = party('Güney', { user: 'guney' });
  const sahil = party('Sahil', { account: null });
  const ada = op('faction:create', { faction: { name: 'Ada', color: '#155e75', parties: { profiles: [], groups: [g.id] } } }).faction;
  const koal = op('faction:create', { faction: { name: 'Koalisyon', color: '#4338ca', parties: { profiles: [guney.profile.id], groups: [] } } }).faction;
  const basin = party('Basın', { user: 'basin', faction: null, role: 'observer' });
  W.online = [kuzey.profile.id];
  sync();
  await showPanel();
  const sub = (id) => cardNode(id).querySelector('.party-text').textContent;
  assert.equal(sub(kuzey.faction.id), 'Kuzey2 giriş · 1/2 çevrimiçi');
  assert.equal(sub(guney.faction.id), 'Güney@guney · 0/1 çevrimiçi');
  assert.equal(sub(sahil.faction.id), 'Sahil Giriş ekle');
  assert.equal(sub(ada.id), 'AdaKabine A üyeleri girer');
  assert.equal(sub(koal.id), 'KoalisyonAyrıca Güney görür');
  assert.equal(sub(basin.profile.id), 'BasınGözlemci · 0/1 çevrimiçi');
  assert.ok(byField(`add.${sahil.faction.id}`));
  assert.equal(byField(`add.${guney.faction.id}`), null);
  assert.equal(panel().querySelector('.prof-summary').textContent, '6 taraf · 1/4 giriş çevrimiçi');
  const first = panel().querySelector('.party-card');
  assert.ok(first.classList.contains('is-desk'), 'Kriz Masasi en ustte');
  assert.equal(first.querySelector('.party-plate').textContent, 'KM');
  assert.equal(first.style['--id'], undefined, 'notr plaka');
  assert.equal(byField(`plk.${kuzey.faction.id}`).style['--id'], card('Kuzey').color);
  const marks = panel().querySelectorAll('.party-plate').map((n) => n.textContent);
  assert.equal(new Set(marks).size, marks.length, 'harfler benzersiz');
});

test('satira basinca ayrinti; renkler YALNIZ plakaya basinca acilir; giris ayarlari giris satirinda', async () => {
  world();
  const kuzey = party('Kuzey', { user: 'kuzey' });
  const guney = party('Güney', { user: 'guney' });
  op('faction:relation', { a: kuzey.faction.id, b: guney.faction.id, relation: 'hostile' });
  await showPanel();
  const id = kuzey.faction.id;
  const tones = () => cardNode(id).querySelectorAll('.party-tone').length;
  await tap(`card.${id}`);
  assert.equal(byField(`card.${id}`).getAttribute('aria-expanded'), 'true');
  assert.equal(tones(), 0, 'renkler kapali');
  assert.match(cardNode(id).textContent, /Ordusu var/);
  assert.match(cardNode(id).textContent, /Aynı kartla birden çok delege girebilir/);
  assert.match(cardNode(id).textContent, /İlişkilerGüney: Düşman/);
  await tap(`plk.${id}`);
  assert.equal(tones(), PARTY_TONES.length);
  assert.equal(byField(`plk.${id}`).getAttribute('aria-expanded'), 'true');
  assert.equal(cardNode(id).querySelector('.prof-detail'), null);
  await tap(`login.${kuzey.profile.id}`);
  assert.ok(cardNode(id).querySelector('.prof-detail'));
  await tap(`card.${id}`);
  assert.equal(cardNode(id).querySelector('.party-body'), null);
});

test('v38 T2: kart ayrintisinda renk on yuzde yok; katli "Gelişmiş: renk" ozetinde ton adi, acilinca tonlar; plaka ve menu onu acik getirir', async () => {
  world();
  const kuzey = party('Kuzey', { user: 'kuzey', color: '#14b8a6' });
  const id = kuzey.faction.id;
  await showPanel();
  await tap(`card.${id}`);
  const sum = byField(`clr.${id}`);
  assert.ok(sum, 'Gelismis renk ozeti');
  const box = sum.parentNode;
  assert.equal(box.tagName.toLowerCase(), 'details');
  assert.equal(box.open, false);
  assert.match(sum.textContent, /^Gelişmiş: renkTurkuaz$/);
  assert.equal(cardNode(id).querySelectorAll('.party-tone').length, 0, 'tonlar kapaliyken kurulmaz');
  const front = cardNode(id).querySelectorAll('span, b, label').filter((n) => /^Renk$/.test(n.textContent.trim()) && !box.contains(n));
  assert.equal(front.length, 0, 'on yuzde Renk satiri yok');
  box.open = true;
  box.fire('toggle');
  assert.equal(cardNode(id).querySelectorAll('.party-tone').length, PARTY_TONES.length, 'acilinca tonlar');
  assert.ok(box.contains(byField(`sw.${id}.other`)), '"Başka renk…" Gelismis icinde');
  toggle(byField(`sw.${id}.#f97316`), true);
  await settle();
  assert.deepEqual(W.calls.map((c) => [c.kind, c.patch]), [['party:update', { color: '#f97316' }]]);
  await tick(40);
  assert.equal(byField(`clr.${id}`).parentNode.open, true, 'yeniden cizimde acik kalir');
  // kapatinca kapali kalir; plaka yeniden acik getirir
  const again = byField(`clr.${id}`).parentNode;
  again.open = false;
  again.fire('toggle');
  await tap(`card.${id}`);
  await tap(`card.${id}`);
  assert.equal(byField(`clr.${id}`).parentNode.open, false);
  await tap(`plk.${id}`);
  assert.equal(byField(`clr.${id}`).parentNode.open, true, 'plaka Gelismis renk acik getirir');
  await tap(`card.${id}`);
});

test('kart ayrintisinda iliski degisince faction:relation gider; ok tuslari yazmaz', async () => {
  world();
  const a = party('Kuzey', { user: 'kuzey' });
  const b = party('Güney', { user: 'guney' });
  await showPanel();
  await tap(`card.${a.faction.id}`);
  const box = byField(`rels.${a.faction.id}`).parentNode;
  box.open = true;
  box.fire('toggle');
  const btn = (k) => byField(`rel.${a.faction.id}.${b.faction.id}.${k}`);
  btn('neutral').fire('keydown', { key: 'ArrowRight' });
  assert.equal(document.activeElement, btn('ceasefire'));
  assert.equal(W.calls.length, 0);
  btn('hostile').click();
  await settle();
  assert.deepEqual(W.calls.map((c) => [c.kind, c.a, c.b, c.relation]), [['faction:relation', a.faction.id, b.faction.id, 'hostile']]);
  await tick(40);
  assert.equal(btn('hostile').getAttribute('aria-checked'), 'true', 'liste yeniden cizimde acik kalir');
  await tap(`card.${a.faction.id}`);
});

test('kartta renk: ordu, izleyen ikon ve giris boyanir, elle boyanan kalir; ordusuzda profile:update', async () => {
  world();
  const kuzey = party('Kuzey', { user: 'kuzey' });
  const id = kuzey.faction.id;
  const a = marker({ factionId: id, icon: { color: kuzey.faction.color } });
  const b = marker({ factionId: id, icon: { color: '#64748b' } });
  const basin = party('Basın', { faction: null, user: 'basin' });
  await showPanel();
  await tap(`plk.${id}`);
  assert.match(cardNode(id).textContent, /Değişince 1 ikon, giriş ve ordu birlikte boyanır; elle boyanan 1 ikon olduğu gibi kalır\./);
  toggle(byField(`sw.${id}.#14b8a6`), true);
  await settle();
  assert.deepEqual(W.calls.map((c) => [c.kind, c.factionId, c.patch]), [['party:update', id, { color: '#14b8a6' }]]);
  assert.deepEqual([itemNow(a.id).icon.color, itemNow(b.id).icon.color], ['#14b8a6', '#64748b']);
  assert.match(byId('toast-root').textContent, /Kuzey: Turkuaz · 1 ikon boyandı/);
  await tick(40);
  await tap(`plk.${basin.profile.id}`);
  toggle(byField(`sw.${basin.profile.id}.#f97316`), true);
  await settle();
  assert.deepEqual([W.calls[1].kind, W.calls[1].id, W.calls[1].patch], ['profile:update', basin.profile.id, { color: '#f97316' }]);
  await tick(40);
  await tap(`card.${basin.profile.id}`);
});

test('girisin rengi farkliysa Esitle yalniz o girisi yazar; iki orduya bagli giris uyarisi', async () => {
  world();
  const kuzey = party('Kuzey', { user: 'kuzey' });
  op('profile:update', { id: kuzey.profile.id, patch: { color: '#f97316' } });
  op('faction:create', { faction: { name: 'Koalisyon', color: '#4338ca', parties: { profiles: [kuzey.profile.id], groups: [] } } });
  await showPanel();
  await tap(`card.${kuzey.faction.id}`);
  assert.match(cardNode(kuzey.faction.id).textContent, /Koalisyon tarafının girişi de bu\./);
  byField(`eq.${kuzey.profile.id}`).click();
  await settle();
  assert.deepEqual(W.calls[0].profileIds, [kuzey.profile.id]);
  assert.equal(W.s.profiles.find((p) => p.id === kuzey.profile.id).color, kuzey.faction.color);
  await tick(40);
  assert.equal(byField(`eq.${kuzey.profile.id}`), null);
  await tap(`card.${kuzey.faction.id}`);
});

test('ikon sayisi: acik kartin sayilari ikon yamasinda guncellenir; kapali kartta panel yeniden kurulmaz', async () => {
  world();
  const kuzey = party('Kuzey', { user: 'kuzey' });
  await showPanel();
  const id = kuzey.faction.id;
  const before = cardNode(id);
  const it = apply({ kind: 'layer:create', layer: { name: 'Gizli', visibility: { mode: 'admin' } } }) && apply({ kind: 'item:create', item: { type: 'marker', layerId: W.s.layers[0].id, geometry: { type: 'Point', coordinates: [35, 33] }, factionId: id, icon: { color: kuzey.faction.color } } }).data.item;
  store.applyPatch({ items: { upsert: [itemNow(it.id)] } });
  await tick(40);
  assert.equal(cardNode(id), before, 'kapali kart: cizim yok');
  await tap(`card.${id}`);
  assert.match(cardNode(id).textContent, /Ordusu var, 1 ikon/);
  const it2 = apply({ kind: 'item:create', item: { type: 'marker', layerId: W.s.layers[0].id, geometry: { type: 'Point', coordinates: [35, 33] }, factionId: id, icon: { color: kuzey.faction.color } } }).data.item;
  store.applyPatch({ items: { upsert: [itemNow(it2.id)] } });
  await tick(40);
  assert.match(cardNode(id).textContent, /Ordusu var, 2 ikon/);
  await tap(`card.${id}`);
});

test('bos durum: bir cumle, iki dugme; ⋯ menusunde Kriz Masasi hesabi ayri pencere; ordusuz kartta "Ordu aç"', async () => {
  world();
  await showPanel();
  assert.match(panel().textContent, /İlk tarafı ekleyin/);
  for (const k of ['act.addFirst', 'act.bulkFirst', 'act.addProfile']) assert.ok(byField(k), k);
  assert.equal(panel().querySelector('.prof-summary').textContent, 'Henüz yok');
  byField('act.partyMenu').click();
  assert.deepEqual(body.querySelectorAll('.menu-label').map((n) => n.textContent), ['Toplu taraf ekle…', 'Orduları ve girişleri eşleştir…', 'Giriş bilgileri…', 'Kabineler', 'Kriz Masası hesabı ekle…']);
  body.querySelectorAll('.menu-item').pop().click();
  await tick(40);
  assert.equal(title(), 'Kriz Masası hesabı ekle');
  assert.equal(top().querySelector('select').value, 'admin');
  closeX();
  await settle();
  const basin = party('Basın', { faction: null, user: 'basin' });
  await showPanel();
  await tap(`card.${basin.profile.id}`);
  assert.equal(byField(`add.${basin.profile.id}`), null);
  await tap(`army.${basin.profile.id}`);
  assert.equal(card('Basın').army, true);
  await tick(40);
  await tap(`card.${card('Basın').id}`);
});

test('Gözüyle bak: tek giris dogrudan, cok giriste menu sorar', async () => {
  world();
  const kuzey = party('Kuzey', { user: 'kuzey' });
  await showPanel();
  await tap(`card.${kuzey.faction.id}`);
  byField(`va.${kuzey.faction.id}`).click();
  assert.equal(store.viewAsId, kuzey.profile.id);
  store.setViewAs(null);
  const ist = party('', { user: 'kuzey_ist', faction: { id: kuzey.faction.id } });
  await tick(40);
  byField(`va.${kuzey.faction.id}`).click();
  assert.equal(store.viewAsId, null);
  const items = body.querySelectorAll('.menu-item');
  assert.equal(items.length, 2);
  items[1].click();
  await settle();
  assert.equal(store.viewAsId, ist.profile.id);
  store.setViewAs(null);
  await tick(40);
  await tap(`card.${kuzey.faction.id}`);
});

// ================================================================ ad, silme, ayirma

test('ad degistir: yalniz gorunen adi ordu adiyla ayni olan giris sorulur; kutu kapaliysa hicbir giris yazilmaz', async () => {
  world();
  const kuzey = party('Kuzey', { user: 'kuzey' });
  const ist = party('', { user: 'kuzey_ist', faction: { id: kuzey.faction.id }, shown: 'İstihbarat' });
  const shown = (id) => W.s.profiles.find((p) => p.id === id).displayName;
  await open(del.openRenameParty(card('Kuzey')));
  assert.equal(f('rn.name').value, 'Kuzey');
  assert.equal(f(`rn.${kuzey.profile.id}`).checked, true);
  assert.equal(f(`rn.${ist.profile.id}`), null);
  type(f('rn.name'), 'Yeni Kuzey');
  await press('rn.go');
  assert.deepEqual(W.calls[0].profileIds, [kuzey.profile.id]);
  assert.deepEqual([shown(kuzey.profile.id), shown(ist.profile.id)], ['Yeni Kuzey', 'İstihbarat']);
  await open(del.openRenameParty(card('Yeni Kuzey')));
  f(`rn.${kuzey.profile.id}`).checked = false;
  type(f('rn.name'), 'Gizli Darbe Grubu');
  await press('rn.go');
  assert.deepEqual(W.calls[1].profileIds, []);
  assert.equal(shown(kuzey.profile.id), 'Yeni Kuzey', 'ordu adi delege ekranina tasinmaz');
  const basin = party('Basın', { faction: null, user: 'basin' });
  await open(del.openRenameParty(card('Basın')));
  type(f('rn.name'), '  ');
  await press('rn.go');
  assert.equal(errText(), 'Tarafın adını yazın.');
  type(f('rn.name'), 'Ajans');
  await press('rn.go');
  assert.equal(shown(basin.profile.id), 'Ajans');
  assert.match(byId('toast-root').textContent, /Ordusuz tarafta ad geri alınmaz/);
});

function intelScene() {
  world();
  const kuzey = party('Kuzey', { user: 'kuzey', legend: true });
  const ist = party('', { user: 'kuzey_ist', faction: { id: kuzey.faction.id } });
  const items = [0, 1].map(() => marker({ visibility: { mode: 'admin' } }));
  for (const it of items) op('intel:reveal', { itemId: it.id, factionId: kuzey.faction.id });
  marker({ factionId: kuzey.faction.id });
  W.online = [ist.profile.id];
  sync();
  return { kuzey, ist, items };
}

test('tarafi sil: sayilar, ilk odak Vazgec, sira conceal, faction:delete, profile:delete; ikon silinmez, acilis kapanir', async () => {
  const { items } = intelScene();
  await open(del.openDeleteParty(card('Kuzey')));
  assert.equal(document.activeElement, f('del.no'));
  assert.equal(f('del.conceal').checked, true);
  const text = top().textContent;
  assert.match(text, /2 giriş silinir\. 1 açık oturum hemen kapanır\. Girişler geri alınamaz\./);
  assert.match(text, /1 ikon haritada kalır/);
  assert.match(text, /Ctrl\+Z orduyu ve ilişkileri getirir; girişler geri gelmez/);
  assert.doesNotMatch(text, /Geri alınabilir/);
  assert.match(text, /Lejanttaki adı da kalkar/);
  assert.match(text, /Önce bu tarafa istihbaratla açılan 2 ikonu kapat/);
  await press('del.go');
  assert.deepEqual(kinds(), ['intel:conceal', 'faction:delete', 'profile:delete', 'profile:delete'], 'butun acilislar tek islemle kapanir');
  assert.equal(W.s.items.length, 3);
  for (const it of items) assert.equal(itemNow(it.id).intel, undefined, 'acilis kapandi');
  assert.equal(cards().length, 0, 'taraf listede yarim kalmaz');
});

test('tarafi sil: kutu bosaltilinca conceal yok; yarida koparsa pencere acik kalir, yeniden basis kaldigi yerden surer', async () => {
  intelScene();
  await open(del.openDeleteParty(card('Kuzey')));
  f('del.conceal').checked = false;
  W.answer = (p) => (p.kind === 'profile:delete' ? 'refuse' : 'ok');
  await press('del.go');
  assert.equal(errText(), 'koptu');
  assert.deepEqual([W.s.factions.length, cards().length], [0, 2], 'ordu gitti, girisler duruyor');
  W.answer = null;
  await press('del.go');
  assert.deepEqual(kinds(), ['faction:delete', 'profile:delete', 'profile:delete', 'profile:delete']);
  assert.equal(cards().length, 0);
});

test('girisi sil ve ayir: sayilar, "Yalnız şifreyi değiştir" kisayolu; ayirmada kabine ve oteki girisler kalir', async () => {
  const { kuzey, ist } = intelScene();
  const g = op('group:create', { group: { name: 'Kabine A', color: '#0f766e' } }).group;
  op('faction:update', { id: kuzey.faction.id, patch: { parties: { profiles: [kuzey.profile.id, ist.profile.id], groups: [g.id] } } });
  const acc = (id) => card('Kuzey').accounts.find((a) => a.id === id);
  await open(del.openDeleteSignIn(card('Kuzey'), acc(ist.profile.id)));
  assert.equal(title(), '@kuzey_ist girişi silinsin mi?');
  assert.equal(document.activeElement, f('del.no'));
  assert.match(top().textContent, /Açık oturumu hemen kapanır\. Geri alınamaz\./);
  assert.match(top().textContent, /Bu girişe açılmış 2 öğe, aynı adla açacağınız yeni girişe geçmez/);
  await press('del.extra');
  assert.equal(title(), 'Şifre değiştir');
  closeX();
  await settle();
  assert.equal(W.calls.length, 0);
  await open(del.openUnlinkSignIn(kuzey.faction.id, acc(ist.profile.id)));
  assert.match(top().textContent, /İstihbaratla açılmış 2 ikon bu girişe açık kalır\./);
  await press('del.go');
  assert.deepEqual(W.s.factions[0].parties, { profiles: [kuzey.profile.id], groups: [g.id] });
  assert.equal(cards().length, 2, 'ayrilan giris kendi kartinda');
  await open(del.openDeleteSignIn(card('Kuzey'), acc(kuzey.profile.id)));
  assert.match(top().textContent, /Tarafın son girişi: kart ve ordusu kalır/);
  await press('del.go');
  assert.equal(card('Kuzey').accounts.length, 0);
});

// ================================================================ kapilar, kaynak, dil

test('13.6: taraf gozuyle bakarken pencere acilmaz, hicbir islem gitmez', async () => {
  world();
  const kuzey = party('Kuzey', { user: 'kuzey' });
  const c = card('Kuzey');
  store.setViewAs(kuzey.profile.id);
  assert.deepEqual(await dlg.openPartyDialog(), { added: [], faction: null });
  await dlg.openSignInDialog(kuzey.faction.id);
  for (const fn of [del.openDeleteParty, del.openRenameParty, del.openArmyFor]) await fn(c);
  await del.openDeleteSignIn(c, c.accounts[0]);
  await del.openUnlinkSignIn(c.factionId, c.accounts[0]);
  await del.recolorParty(c, '#14b8a6');
  await del.matchSignInColor(c, c.accounts[0]);
  await del.matchSignInName(c, c.accounts[0]);
  await del.openDeleteParties([c, c]);
  await del.setRelation(c, c, 'hostile', 'x');
  assert.equal(top(), null);
  assert.equal(W.calls.length, 0);
  store.setViewAs(null);
  let n = 0;
  for (const rel of ['party-dialog.js', 'party-delete.js']) {
    for (const m of read(`public/js/panels/${rel}`).matchAll(/^export async function (open\w+|recolorParty|matchSignIn\w+|setRelation)\([^\n]*\) \{\n([^\n]*)\n/gm)) {
      n++;
      assert.match(m[2], /^ {2}if \(!atDesk\(\)/, `${rel} ${m[1]}`);
    }
  }
  assert.equal(n, 12);
});

test('ui.modal: onDismiss false donerse Esc kapatmaz; outsideCloses false iken dis tik kapatmaz; varsayilan degismedi', async () => {
  world();
  let ask = 0;
  let closed = false;
  ui.modal({ title: 'x', body: null, outsideCloses: false, onDismiss: () => { ask++; return ask > 1; } }).then(() => { closed = true; });
  top().parentNode.fire('mousedown');
  assert.equal(ask, 0);
  top().fire('keydown', { key: 'Escape' });
  await settle();
  assert.equal(closed, false);
  top().fire('keydown', { key: 'Escape' });
  await settle();
  assert.equal(closed, true);
  let plain = 'acik';
  ui.modal({ title: 'y', body: null }).then((v) => { plain = v; });
  top().parentNode.fire('mousedown');
  await settle();
  assert.equal(plain, null);
});

test('geri al bildirimi: geri donmeyen giris adi, rengi ve silinen giris yazilir; geride kalan yoksa yazilmaz', () => {
  const h = (left) => undo.resultText({ dir: 'undo', left, step: { action: 'party:update', title: 'Kuzey', titleEn: 'Kuzey', fields: ['name'] } }).text;
  assert.match(h({ name: 'Yeni' }), /^Geri alındı: .*\. Girişin adı geri dönmedi: delege hâlâ Yeni görür; kartta Eşitle ile düzelir$/);
  assert.match(h({ color: 1 }), /Girişin rengi geri dönmedi; kartta Eşitle ile düzelir$/);
  assert.match(h({ signIns: 2 }), /Silinen 2 giriş geri gelmedi$/);
  assert.doesNotMatch(h(undefined), /Giriş|giriş/);
  assert.match(inLang('en', () => h({ name: 'New' })), /The sign-in name did not go back: delegates still see New; use Match on the card$/);
});

// 25 Kasim istegi (girisin adi ve rengi geri almayla doner): atlanan giris ve yalniz giris adimi
test('geri al bildirimi: atlanan girisin alani ve nedeni iki dilde; yalniz giris adiminin etiketi girisi soyler', () => {
  const step = { action: 'party:update', title: 'Kuzey', titleEn: 'Kuzey', fields: ['name', 'color'] };
  const row = (why, name = 'Girişin adı: Elle', nameEn = 'Sign-in name: Elle') => ({ kind: 'profiles', name, nameEn, why });
  const one = (why, x = {}) => undo.resultText({ dir: 'undo', applied: 1, skippedCount: 1, skipped: [row(why)], step, ...x });
  assert.deepEqual([one('changed').kind, one('changed').text],
    ['warn', 'Geri alındı: Kuzey tarafı değiştirildi. Dokunulmayanlar: Girişin adı: Elle (sonradan değişti).']);
  const want = {
    signInLeft: ['giriş artık bu tarafta değil', 'the sign-in is no longer in this party'],
    signInMoved: ['giriş bu arada başka bir tarafa da bağlandı', 'the sign-in was also linked to another party'],
    signInStaff: ['giriş artık Kriz Masası', 'the sign-in is now Crisis Staff'],
  };
  for (const [why, [tr, en]] of Object.entries(want)) {
    assert.ok(one(why).text.endsWith(`(${tr}).`), why);
    assert.ok(inLang('en', () => one(why).text).endsWith(`Sign-in name: Elle (${en}).`), why);
    // adimin tek kaydi atlaninca bildirim nedenini ayrica soyler
    const alone = () => one(why, { applied: 0, dropped: true }).text;
    assert.match(alone(), /^Geri alınamadı: Kuzey tarafı değiştirildi\. Giriş /, why);
    assert.match(inLang('en', alone), /^Could not undo: Party Kuzey changed\. The sign-in /, why);
  }
  const label = (fields, o = {}) => undo.resultText({ dir: 'undo', applied: 1, skippedCount: 0, skipped: [], step: { ...step, fields }, ...o }).text;
  assert.equal(label(['signIn', 'color']), 'Geri alındı: Kuzey: girişin rengi eşitlendi');
  assert.equal(label(['signIn', 'name']), 'Geri alındı: Kuzey: girişin adı eşitlendi');
  assert.equal(label(['signIn', 'name', 'color'], { dir: 'redo' }), 'İleri alındı: Kuzey: girişin adı ve rengi eşitlendi');
  assert.equal(inLang('en', () => label(['signIn', 'color'])), 'Undone: Kuzey: sign-in color matched');
  assert.equal(inLang('en', () => label(['signIn', 'name'])), 'Undone: Kuzey: sign-in name matched');
  assert.equal(inLang('en', () => label(['signIn', 'name', 'color'])), 'Undone: Kuzey: sign-in name and color matched');
  assert.equal(label(['color']), 'Geri alındı: Kuzey: rengi değiştirildi');
  assert.match(undo.buttonTip('undo', { undo: 1, undoStep: { ...step, fields: ['signIn', 'color'] } }), /^Geri al: Kuzey: girişin rengi eşitlendi \(/);
  // gunluk satiri
  assert.match(read('public/js/panels/log.js'), /action === 'party:update' && [^\n]*includes\('signIn'\)\) return \['girişi tarafıyla eşitledi', 'matched a sign-in to its party'\]/);
});

// duzeltme 1: geride kalan yeni giris, silinen girislerin sayisi, iki dilli ad
test('geri al bildirimi: sonradan eklenen giris, silinen girislerin sayisi ve iki dilli ad', () => {
  const step = { action: 'party:update', title: 'Kuzey', titleEn: 'Kuzey', fields: ['name'] };
  const h = (left, x = {}) => undo.resultText({ dir: 'undo', applied: 1, skippedCount: 0, skipped: [], left, step, ...x }).text;
  const both = (fn) => [inLang('tr', fn), inLang('en', fn)];
  assert.deepEqual(both(() => h({ name: 'Garp', nameEn: 'West' })), [
    'Geri alındı: Kuzey: adı değiştirildi. Girişin adı geri dönmedi: delege hâlâ Garp görür; kartta Eşitle ile düzelir',
    'Undone: Kuzey: name changed. The sign-in name did not go back: delegates still see West; use Match on the card']);
  assert.deepEqual(both(() => h({ name: 'Garp', byHand: true })), [
    'Geri alındı: Kuzey: adı değiştirildi. Girişin adı geri dönmedi: delege hâlâ Garp görür; giriş ayarlarından düzelir',
    'Undone: Kuzey: name changed. The sign-in name did not go back: delegates still see Garp; change it in the sign-in settings']);
  assert.deepEqual(both(() => h({ name: 'Garp', color: 1, ahead: true }, { dir: 'redo' })), [
    'İleri alındı: Kuzey: adı değiştirildi. Girişin adı değişmedi: delege hâlâ Garp görür; kartta Eşitle ile düzelir. Girişin rengi değişmedi; kartta Eşitle ile düzelir',
    'Redone: Kuzey: name changed. The sign-in name did not change: delegates still see Garp; use Match on the card. The sign-in color did not change; use Match on the card']);
  const gone = (count, x = {}) => undo.resultText({ dir: 'undo', applied: 1, skippedCount: 1, step, skipped: [{ kind: 'profiles', name: 'Giriş', nameEn: 'Sign-in', why: 'signInGone', count }], ...x }).text;
  assert.deepEqual(both(() => gone(3)), ['Geri alındı: Kuzey: adı değiştirildi. Dokunulmayanlar: 3 giriş silinmiş.', 'Undone: Kuzey: name changed. Left as they are: 3 sign-ins were deleted.']);
  assert.deepEqual(both(() => gone(1)), ['Geri alındı: Kuzey: adı değiştirildi. Dokunulmayanlar: 1 giriş silinmiş.', 'Undone: Kuzey: name changed. Left as they are: 1 sign-in was deleted.']);
  assert.deepEqual(both(() => gone(3, { applied: 0, dropped: true })), ['Geri alınamadı: Kuzey: adı değiştirildi. 3 giriş silinmiş.', 'Could not undo: Kuzey: name changed. 3 sign-ins were deleted.']);
  assert.deepEqual(both(() => gone(1, { applied: 0, dropped: true })), ['Geri alınamadı: Kuzey: adı değiştirildi. 1 giriş silinmiş.', 'Could not undo: Kuzey: name changed. 1 sign-in was deleted.']);
});

// KUL-5: telefonda siradaki Esitle satirini ortmesin diye bu bildirim oteki dugmeli bildirimlerden kisa durur
test('Esitle bildirimi 5 saniyede kapanir; oteki geri al bildirimleri 9 saniye', async () => {
  world();
  const kuzey = party('Kuzey', { user: 'kuzey' });
  op('profile:update', { id: kuzey.profile.id, patch: { color: '#f97316', displayName: 'Baska' } });
  const keep = store.history;
  const real = globalThis.setTimeout;
  const waits = [];
  store.history = { undo: 1, redo: 0, undoStep: { action: 'party:update', title: 'Kuzey', fields: ['color'] }, redoStep: null };
  try {
    globalThis.setTimeout = (fn, ms, ...r) => { waits.push(ms); return real(fn, ms, ...r); };
    for (const [fn, ms] of [[() => del.matchSignInColor(card('Kuzey'), card('Kuzey').accounts[0]), 5000],
      [() => del.matchSignInName(card('Kuzey'), card('Kuzey').accounts[0]), 5000], [() => del.recolorParty(card('Kuzey'), '#14b8a6'), 9000]]) {
      waits.length = 0;
      await fn();
      await settle();
      assert.ok(waits.includes(ms), `${ms}: ${waits}`);
      assert.equal(waits.includes(14000 - ms), false);
    }
  } finally {
    globalThis.setTimeout = real;
    store.history = keep;
    byId('toast-root').childNodes = [];
  }
});

test('Esitle bildirimi "Geri al" dugmesi tasir (geri alinabilir adim)', async () => {
  world();
  const kuzey = party('Kuzey', { user: 'kuzey' });
  op('profile:update', { id: kuzey.profile.id, patch: { color: '#f97316', displayName: 'Baska' } });
  const keep = store.history;
  store.history = { undo: 1, redo: 0, undoStep: { action: 'party:update', title: 'Kuzey', fields: ['signIn', 'color'] }, redoStep: null };
  try {
    for (const [fn, text] of [[del.matchSignInColor, 'Giriş rengi eşitlendi'], [del.matchSignInName, 'Girişin adı eşitlendi']]) {
      byId('toast-root').childNodes = [];
      await fn(card('Kuzey'), card('Kuzey').accounts[0]);
      await settle();
      assert.ok(byId('toast-root').textContent.includes(text));
      assert.equal(byId('toast-root').querySelector('.party-toast-act').textContent, 'Geri al');
    }
  } finally {
    store.history = keep;
    byId('toast-root').childNodes = [];
  }
  assert.deepEqual([card('Kuzey').accounts[0].name, card('Kuzey').accounts[0].colorDiffers], ['Kuzey', false]);
});

test('baslangic karti: ilk is taraf eklemek; ayni pencereyi acar (SPEC-v46 AR-13: isler start-card.js icinde)', () => {
  const src = read('public/js/panels/start-card.js');
  assert.match(src, /key: 'parties'[\s\S]{0,200}t\('Tarafları ekleyin'/);
  assert.match(src, /Adını yazmanız yeter; girişi ve ordusu birlikte hazırlanır/);
  assert.match(src, /import\('\.\/party-dialog\.js'\)/);
  assert.match(read('public/js/main-app.js'), /START\.startTasks\(START\.startTaskState\(store\.raw\)\)/);
});

test('Savas sekmesi de ayni pencereyi acar: ikinci bir "Taraf ekle" formu yok', () => {
  const war = read('public/js/panels/war.js');
  const at = war.indexOf('async function addFaction()');
  const fn = war.slice(at, war.indexOf('\n}\n', at));
  assert.match(fn, /openPartyDialog\(\)/);
  assert.doesNotMatch(fn, /promptText|faction:create/);
});

test('metinler iki dilli, em dash ve kivrik tirnak yok; sifre depoya ve konsola yazilmaz; party.css sabit renksiz', () => {
  const files = ['party-ui.js', 'party-dialog.js', 'party-form.js', 'party-send.js', 'party-cards.js', 'party-delete.js', 'profiles.js'];
  for (const rel of files) {
    const src = read(`public/js/panels/${rel}`);
    assert.deepEqual(src.match(/\bt\((['`])[^'`]*\1\s*\)/g) || [], [], `${rel}: tek dilli t()`);
    assert.equal(/[—‘’“”]/.test(src), false, `${rel}: em dash ya da kivrik tirnak`);
    assert.equal(/localStorage|sessionStorage|console\.(log|info)/.test(src), false, rel);
  }
  const css = read('public/css/party.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(/#[0-9a-f]{3,8}\s*[;,)]|\b(rgb|hsl|oklch)a?\(/i.test(css), false);
  const html = read('public/index.html');
  const at = (x) => html.indexOf(`/css/${x}`);
  assert.ok(at('sections.css') < at('party.css') && at('party.css') < at('print.css'));
});
