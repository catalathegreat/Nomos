// v24 duzeltme 1. gecis, arayuz (docs/denetim/v24-2026-11-24/duzeltme.md K1 ile K11, S-2, S-5). Kurgusal Model BM kriz haritasi;
// zararsiz arayuz kodu. Sahte DOM ve soket taraf-dom.mjs'te; islemler gercek sunucu kurallarindan gecer. Tab sirasinin ve
// yerlesimin tarayicidaki hali tools/duman s26 ile denenir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROOT, W, byId, store, sock, sync, world, op } from '../yardimcilar/taraf-dom.mjs';

const ui = await import('../../public/js/ui.js');
const profiles = await import('../../public/js/panels/profiles.js');
const dlg = await import('../../public/js/panels/party-dialog.js');
const del = await import('../../public/js/panels/party-delete.js');
const send = await import('../../public/js/panels/party-send.js');
const undo = await import('../../public/js/undo.js');
const { partyCards, bulkRows, partyMarks } = await import('../../shared/party.js');

const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
// Yaniti gelmeyen istegin 20 sn bekleme sayaci testi acik tutmasin
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => { const h = realTimeout(fn, ms, ...a); if (ms >= 4000) h.unref(); return h; };
const tick = (ms = 0) => new Promise((r) => { setTimeout(r, ms); });
const settle = async (n = 12) => { for (let i = 0; i < n; i++) await tick(); };
let seq = 0;
const party = (name, { user = `u${++seq}`, ...o } = {}) => op('party:create', { name, account: { username: user, password: 'Deneme-1234' }, faction: {}, ...o });
const cards = () => partyCards(store.raw, { lang: 'tr' });
const card = (name) => cards().find((c) => c.name === name);
const created = () => W.calls.filter((c) => c.kind === 'party:create' && !c.peek);
const top = () => { const b = byId('modal-root').lastElementChild; return b ? b.querySelector('.modal') : null; };
const f = (key) => top().querySelector(`[data-field="${key}"]`);
const title = () => (top() ? top().querySelector('h3').textContent : '');
const errText = () => { const e = top().querySelector('.form-error'); return e && !e.hidden ? e.textContent : ''; };
const type = (node, text) => { node.value = text; node.fire('input'); };
const enter = (node) => node.fire('keydown', { key: 'Enter' });
const esc = () => f('np.name').fire('keydown', { key: 'Escape' });
const press = async (key) => { f(key).click(); await settle(); await tick(15); };
const toasts = () => byId('toast-root').children.map((n) => n.textContent).join(' | ');
const toastAct = () => byId('toast-root').querySelector('.party-toast-act');
async function start(opts) {
  const st = { result: null };
  dlg.openPartyDialog(opts).then((r) => { st.result = r; });
  await tick(40);
  return st;
}
// Yanitlari elle birakilan soket: 'slow' istekler siraya girer
function slow() {
  const queue = [];
  const origin = sock.emit;
  W.answer = (p) => (p.peek ? 'ok' : 'slow');
  sock.emit = (ev, payload, cb) => {
    origin(ev, payload, cb);
    if (W.release) { queue.push(W.release); W.release = null; }
  };
  return {
    release: async () => { const r = queue.shift(); if (r) r(); await settle(); },
    stop: () => { sock.emit = origin; W.answer = null; },
  };
}
const shortTimeout = async (fn) => {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (cb, ms, ...a) => real(cb, ms === 20000 ? 5 : ms, ...a);
  try { fn(); } finally { globalThis.setTimeout = real; }
  await tick(30);
  await settle();
};
const connect = (on) => { sock.connected = on; store.setConnected(on); };

const panel = () => byId('panel-profiles');
const byField = (key) => panel().querySelector(`[data-field="${key}"]`);
async function showPanel() {
  if (!panel().listeners.focusout) profiles.init();
  store.emit('change', { full: true });
  await tick(40);
}

// ---------------------------------------------------------------- K1 / G-1

test('K1: odak duraklari summary sayar; kapali details ici, gezgin tabindex ve inert bolum sayilmaz', () => {
  const { el } = ui;
  const det = el('details', {}, el('summary', {}, 'b'), el('div', {}, el('button', {}, 'ic')));
  const root = el('div', {}, el('input', {}), det, el('button', { tabindex: '-1' }, 'x'), el('div', { inert: 'x' }, el('button', {}, 'd')), el('button', {}, 'son'));
  // sahte DOM :not() bilmez: aday listesi elle verilir, suzme gercek
  const tags = (n) => {
    n.querySelectorAll = () => n.all().filter((x) => ['INPUT', 'BUTTON', 'SUMMARY'].includes(x.tagName));
    return ui.focusablesIn(n).map((x) => x.textContent || x.tagName);
  };
  assert.ok(read('public/js/ui.js').includes('[contenteditable="true"], summary'));
  assert.deepEqual(tags(root), ['INPUT', 'b', 'son']);
  det.open = true;
  assert.deepEqual(tags(root), ['INPUT', 'b', 'ic', 'son']);
  // ic ice: disi kapali iken icteki baslik da sayilmaz
  const outer = el('details', {}, el('summary', {}, 'dis'), el('details', { open: true }, el('summary', {}, 'icbas'), el('button', {}, 'y')));
  const root2 = el('div', {}, outer);
  assert.deepEqual(tags(root2), ['dis']);
  outer.open = true;
  assert.deepEqual(tags(root2), ['dis', 'icbas', 'y']);
});

test('K1: listede olmayan odak (kaydirilan govde) belge sirasina gore ilerler; sona gelince basa, basta sona', () => {
  const order = ['a', 'govde', 'b', 'c'];
  const node = (id) => ({ id, compareDocumentPosition: (o) => (order.indexOf(o.id) > order.indexOf(id) ? 4 : 2) });
  const list = ['a', 'b', 'c'].map(node);
  assert.equal(ui.nextTabStop(list, node('govde'), false), 1);
  assert.equal(ui.nextTabStop(list, node('govde'), true), 0);
  order.push('sonda');
  assert.equal(ui.nextTabStop(list, node('sonda'), false), 0);
  order.unshift('basta');
  assert.equal(ui.nextTabStop(list, node('basta'), true), 2);
  assert.equal(ui.nextTabStop(list, {}, false), -1, 'konum bilinmiyorsa eski kural');
});

// ---------------------------------------------------------------- K2

test('K2: yanit gecikince Enter ile girilen adlar karismaz; sirayla gider, sifreler ve adlar dogru', async () => {
  world();
  const net = slow();
  await start();
  for (const n of ['Iraz3', 'Omaz3', 'Peru3']) {
    type(f('np.name'), n);
    enter(f('np.name'));
    assert.equal(f('np.name').value, '', 'Enter basilinca kutu hemen bosalir');
    await settle(3);
  }
  type(f('np.name'), 'Lao');
  assert.equal(created().length, 1);
  assert.match(top().textContent, /Sırada: Omaz3, Peru3/);
  for (let i = 0; i < 3; i++) await net.release();
  net.stop();
  assert.deepEqual(created().map((c) => c.name), ['Iraz3', 'Omaz3', 'Peru3']);
  assert.deepEqual(created().map((c) => c.account.username), ['iraz3', 'omaz3', 'peru3']);
  assert.equal(new Set(created().map((c) => c.color)).size, 3, 'her tarafin kendi rengi');
  assert.equal(new Set(created().map((c) => c.reqId)).size, 3);
  assert.equal(f('np.name').value, 'Lao', 'yazilmakta olan ad kutuda kalir');
  assert.doesNotMatch(top().textContent, /Sırada/);
  type(f('np.name'), '');
  await press('np.add');
  assert.equal(title(), 'Giriş kartları');
  for (const c of created()) assert.ok(top().textContent.includes(c.account.password));
});

test('K2: siradaki ad duserse kutuya doner, gerisi ve yazilan bekler; duzeltilince sira surer', async () => {
  world();
  const net = slow();
  await start();
  type(f('np.name'), 'Bir');
  enter(f('np.name'));
  await settle(3);
  for (const n of ['Iki', 'Uc']) { type(f('np.name'), n); enter(f('np.name')); }
  type(f('np.name'), 'Dort');
  W.answer = (p) => (p.name === 'Iki' ? 'refuse' : 'ok');
  await net.release();
  await settle();
  assert.equal(errText(), 'koptu');
  assert.equal(f('np.name').value, 'Iki');
  assert.match(top().textContent, /Sırada: Uc, Dort/);
  esc();
  assert.match(errText(), /Yazdıklarınız eklenmedi/);
  net.stop();
  type(f('np.name'), 'Iki B');
  enter(f('np.name'));
  await settle();
  assert.deepEqual(W.s.factions.map((x) => x.name), ['Bir', 'Iki B', 'Uc']);
  assert.equal(f('np.name').value, 'Dort', 'Enter basilmamis ad eklenmez, kutuya doner');
});

test('K2: istek surerken bos Enter bitirir; ayar dugmeleri o sirada kapali', async () => {
  world();
  const net = slow();
  await start();
  type(f('np.name'), 'Bir');
  enter(f('np.name'));
  await settle(3);
  assert.equal(top().querySelector('.party-switches').inert, true);
  enter(f('np.name'));
  await net.release();
  await tick(20);
  net.stop();
  assert.equal(title(), 'Giriş kartı · Bir');
});

test('K2: Giris ekle penceresinde de gecikmede ad ve sira kaybolmaz', async () => {
  world();
  party('Kuzey', { user: 'kuzey' });
  const net = slow();
  dlg.openSignInDialog(card('Kuzey').id);
  await tick(40);
  for (const n of ['Savunma', 'Maliye']) { type(f('na.name'), n); enter(f('na.name')); await settle(3); }
  await net.release();
  await net.release();
  net.stop();
  assert.deepEqual(created().map((c) => c.account.displayName), ['Savunma', 'Maliye']);
  assert.equal(card('Kuzey').accounts.length, 3);
});

// ---------------------------------------------------------------- K3

test('K3: zaman asimindan sonra Esc "sonuc bilinmiyor" der; kapaninca eklenen tarafin karti sifresiyle acilir', async () => {
  world();
  await start();
  type(f('np.name'), 'Kuzey');
  W.answer = (p) => (p.peek ? 'ok' : 'silent');
  await shortTimeout(() => f('np.add').click());
  assert.match(errText(), /sonuç bilinmiyor/);
  connect(false);
  assert.match(errText(), /bağlantı koptu, sonuç bilinmiyor/);
  assert.doesNotMatch(errText(), /hiçbir şey eklenmedi/);
  connect(true);
  esc();
  assert.match(errText(), /sonucu bilinmiyor; eklendiyse giriş kartı açılır/);
  assert.doesNotMatch(errText(), /eklenmedi/);
  esc();
  await settle();
  await tick(20);
  assert.equal(title(), 'Giriş kartı · Kuzey');
  assert.ok(top().textContent.includes(created()[0].account.password));
  assert.equal(W.s.factions.length, 1, 'sormak ikinci taraf dogurmaz');
});

test('K3: sunucu istegi islemediyse kapatinca taraf dogmaz', async () => {
  world();
  await start();
  type(f('np.name'), 'Kuzey');
  const origin = sock.emit;
  sock.emit = (ev, p, cb) => (p.peek ? origin(ev, p, cb) : W.calls.push(structuredClone(p))); // istek yolda kayboldu
  await shortTimeout(() => f('np.add').click());
  sock.emit = origin;
  esc();
  esc();
  await settle();
  assert.equal(top(), null);
  assert.equal(W.s.factions.length, 0);
});

test('K3: istek gittikten sonra kopunca pencere beklemez; "hicbir sey eklenmedi" yazmaz; baglanti gelince ayni istek', async () => {
  world();
  await start();
  type(f('np.name'), 'Kuzey');
  W.answer = () => 'silent';
  f('np.add').click();
  await settle();
  assert.ok(top().classList.contains('busy'));
  connect(false);
  await settle();
  assert.ok(!top().classList.contains('busy'), 'kilit hemen kalkar');
  assert.equal(f('np.cancel').disabled, false);
  assert.match(errText(), /Yanıt gelmeden bağlantı koptu, sonuç bilinmiyor/);
  assert.doesNotMatch(errText(), /hiçbir şey eklenmedi/);
  assert.equal(f('np.name').value, 'Kuzey');
  connect(true);
  assert.match(errText(), /sonuç bilinmiyor/, 'baglanti gelince yazi silinmez');
  W.answer = null;
  await press('np.add');
  assert.equal(W.s.factions.length, 1);
  assert.equal(title(), 'Giriş kartı · Kuzey');
  assert.ok(top().textContent.includes(created()[0].account.password));
});

test('K3: bilinmezken ad degistirilirse onceki taraf sifresiyle birikir, yeni ad da eklenir', async () => {
  world();
  await start();
  type(f('np.name'), 'Aşım Üç');
  W.answer = (p) => (p.peek ? 'ok' : 'silent');
  await shortTimeout(() => f('np.add').click());
  W.answer = null;
  type(f('np.name'), 'Bambaşka');
  await press('np.add');
  assert.deepEqual(W.s.factions.map((x) => x.name), ['Aşım Üç', 'Bambaşka']);
  assert.equal(title(), 'Giriş kartları');
  for (const c of created()) assert.ok(top().textContent.includes(c.account.password), c.name);
  assert.doesNotMatch(top().textContent, /bilinmiyor/);
});

test('K3: kopukken kapatilirsa baglanti gelince sorulur; bulunan taraf bildirimle gelir, sifresi hatirlanir', async () => {
  world();
  await start();
  type(f('np.name'), 'Kuzey');
  W.answer = (p) => (p.peek ? 'ok' : 'silent');
  f('np.add').click();
  await settle();
  connect(false);
  await settle();
  esc();
  esc();
  await settle();
  assert.equal(top(), null);
  W.answer = null;
  connect(true);
  await settle();
  assert.match(toasts(), /Kuzey eklenmiş/);
  toastAct().click();
  await tick(40);
  assert.equal(title(), 'Giriş kartı · Kuzey');
  assert.ok(top().textContent.includes(created()[0].account.password));
});

test('K3: rescueCreate yalniz o taraf listede gorununce yeniden sorar; birakilinca sormaz', async () => {
  world();
  let n = 0;
  const stop = send.rescueCreate({ reqId: 'x', name: 'A', account: null }, () => {}, { send: async () => { n++; return { known: false }; } });
  await settle();
  assert.equal(n, 1);
  store.emit('change', { profiles: true });
  await settle();
  assert.equal(n, 1, 'liste o tarafi gostermeden yeniden sorulmaz');
  party('A');
  store.emit('change', { full: true });
  await settle();
  assert.ok(n >= 2);
  const at = n;
  stop();
  store.emit('connection');
  await settle();
  assert.equal(n, at);
});

// ---------------------------------------------------------------- K4

test('K4: kopyalanmamis sifre varken sayfa kapatilirken sorulur; kopyalaninca ya da giris silinince sorulmaz', async () => {
  world();
  profiles.forgetAllPasswords();
  assert.equal(profiles.unsavedPasswords(), 0);
  await start();
  type(f('np.name'), 'Kuzey');
  enter(f('np.name'));
  await settle();
  assert.equal(profiles.unsavedPasswords(), 1, 'birikirken, kart henuz acilmadan');
  type(f('np.name'), 'Güney');
  await press('np.add');
  assert.equal(profiles.unsavedPasswords(), 2);
  Object.defineProperty(globalThis.navigator, 'clipboard', { value: { writeText: async () => {} }, configurable: true });
  globalThis.isSecureContext = true;
  await press('kart.kopyala');
  assert.equal(profiles.unsavedPasswords(), 0);
  await press('kart.kapat');
  await start();
  type(f('np.name'), 'Doğu');
  await press('np.add');
  await press('kart.kapat');
  assert.equal(profiles.unsavedPasswords(), 1);
  op('profile:delete', { id: card('Doğu').accounts[0].id });
  assert.equal(profiles.unsavedPasswords(), 0, 'silinmis girisin sifresi sorulmaz');
  assert.match(read('public/js/main-app.js'), /unsavedPasswords\(\) > 0/);
});

test('K4: sifresi bilinmeyen kartta "Yeni sifre uret"; Giris bilgilerinde bilinmeyenler tek onayla yenilenir', async () => {
  world();
  profiles.forgetAllPasswords();
  party('Kuzey', { user: 'kuzey' });
  party('Güney', { user: 'guney' });
  const p = store.raw.profiles.find((x) => x.username === 'kuzey');
  profiles.openPartyCard(p, null);
  await tick(40);
  await press('kart.sifre');
  assert.equal(title(), 'Şifre değiştir');
  top().querySelector('.modal-head').querySelector('button').click();
  await settle();
  profiles.openCredentials();
  await tick(40);
  const btn = f('cred.renew');
  assert.match(btn.textContent, /2 girişin şifresini yenile/);
  btn.click();
  await tick(40);
  assert.equal(title(), 'Onay');
  assert.match(top().textContent, /açık oturumları hemen kapanır/);
  top().querySelectorAll('.btn').find((b) => /Yenile/.test(b.textContent)).click();
  await settle(30);
  assert.deepEqual(W.calls.filter((c) => c.kind === 'profile:update').map((c) => Object.keys(c.patch)), [['password'], ['password']]);
  assert.equal(W.calls.some((c) => c.id === W.admin.id), false, 'Kriz Masasi hesabina dokunulmaz');
  assert.equal(f('cred.renew').hidden, true);
  const cells = top().querySelectorAll('td').map((n) => n.textContent);
  assert.equal(cells.filter((x) => x === 'bilinmiyor').length, 0);
  top().querySelector('.modal-head').querySelector('button').click();
});

// ---------------------------------------------------------------- K5

test('K5: radyo, anahtar ve dugme girdisi yazi alani sayilmaz; metin, sifre ve sayi kutusu sayilir', () => {
  const inp = (kind) => ui.el('input', kind ? { type: kind } : {});
  for (const k of ['radio', 'checkbox', 'color', 'range', 'button']) assert.equal(undo.isTyping(inp(k)), false, k);
  for (const k of ['', 'text', 'password', 'number', 'search', 'date']) assert.equal(undo.isTyping(inp(k)), true, k);
  assert.equal(undo.isTyping(ui.el('textarea')), true);
  assert.equal(undo.isTyping(ui.el('select')), true);
});

// ---------------------------------------------------------------- K6, K7

test('K6: ad geri alininca kartta "Girisin adi farkli, Esitle"; cok girisli tarafta cikmaz', async () => {
  world();
  party('Kuzey', { user: 'kuzey' });
  op('party:update', { factionId: card('Kuzey').factionId, profileIds: [], patch: { name: 'Kuzey B' } });
  await showPanel();
  const c = card('Kuzey B');
  byField(`card.${c.id}`).click();
  await tick(40);
  assert.match(panel().textContent, /Girişin adı farklı: delege Kuzey görür/);
  byField(`eqn.${c.accounts[0].id}`).click();
  await settle();
  assert.deepEqual(W.calls.map((x) => [x.kind, x.patch.name]), [['party:update', 'Kuzey B']]);
  assert.equal(card('Kuzey B').accounts[0].name, 'Kuzey B');
  op('party:create', { name: '', account: { username: 'iki', password: 'Deneme-1234', displayName: 'Savunma' }, faction: { id: c.factionId } });
  await showPanel();
  assert.doesNotMatch(panel().textContent, /Girişin adı farklı/);
  byField(`card.${c.id}`).click();
  await tick(40);
});

test('K7: kart kapaninca "eklendi, Ctrl+Z geri almaz, Kaldir"; coksa hepsini tek onayla kaldirir; var olan orduya eklemede yok', async () => {
  world();
  await start();
  type(f('np.name'), 'Kuzey');
  await press('np.add');
  assert.equal(toastAct(), null, 'kart acikken yok');
  await press('kart.kapat');
  assert.match(toasts(), /Kuzey eklendi\. Ctrl\+Z eklemeyi geri almaz\./);
  byId('toast-root').childNodes = [];
  await start();
  type(f('np.name'), 'Doğu');
  enter(f('np.name'));
  await settle();
  type(f('np.name'), 'Batı');
  await press('np.add');
  await press('kart.kapat');
  assert.match(toasts(), /2 taraf eklendi/);
  toastAct().click();
  await tick(40);
  assert.equal(title(), '2 taraf silinsin mi?');
  assert.equal(document.activeElement, f('del.no'));
  assert.match(top().textContent, /Doğu, Batı/);
  await press('del.go');
  assert.deepEqual(cards().map((c) => c.name), ['Kuzey']);
  byId('toast-root').childNodes = [];
  await start();
  type(f('np.name'), 'Kuzey iki');
  f('np.bind').value = card('Kuzey').factionId;
  f('np.bind').fire('change');
  await press('np.add');
  await press('kart.kapat');
  assert.equal(toastAct(), null, 'Kaldir var olan tarafi silmez');
});

// ---------------------------------------------------------------- K8, K9, K10, K11

test('K8: toplu ekleme penceresi dis tikla kapanmaz; yazi varken Esc bir kez sorar', async () => {
  world();
  profiles.openBulkAdd();
  await tick(40);
  const ta = f('pb.text');
  type(ta, 'Irak\nMısır');
  const win = top();
  win.parentNode.fire('mousedown');
  assert.equal(top(), win);
  ta.fire('keydown', { key: 'Escape' });
  await settle();
  assert.equal(top(), win);
  assert.match(errText(), /Yazdıklarınız eklenmedi/);
  ta.fire('keydown', { key: 'Escape' });
  await settle();
  assert.equal(top(), null);
});

test('K9: eslestirme metni yalniz bundan sonra acilacak ikonlari soyler (iki dil)', () => {
  const src = read('public/js/panels/party-match.js');
  assert.match(src, /Bundan sonra bu tarafa istihbaratla açacağınız ikonları bağlanan giriş de görür/);
  assert.match(src, /From now on, the linked sign-in also sees the icons you reveal to this party by intelligence/);
  assert.doesNotMatch(src, /istihbaratla açılan ikonu bu giriş de görür/);
});

test('K11: tek sozcuk kullanici adi kucuk harf; EN rozette "NO" yok', () => {
  world();
  assert.deepEqual(bulkRows('Irak\nsavunma.A:gizli123\nEgypt', store.raw).map((r) => [r.name, r.username]), [['Irak', 'irak'], ['savunma.A', 'savunma.A'], ['Egypt', 'egypt']]);
  const list = [{ id: 'a', name: 'Northland', nameEn: 'Northland' }, { id: 'b', name: 'Norveç', nameEn: 'Norway' }];
  assert.ok(![...partyMarks(list, { lang: 'en' }).values()].includes('NO'));
  assert.equal(partyMarks(list, { lang: 'tr' }).get('a'), 'NO', 'Turkcede anlami yok');
});

test('K11: kart menusunde "Rengi degistir" renk secicisini acar; girissiz kartta bos "Girisler" basligi yok; ozet girisi sayar', async () => {
  world();
  const a = party('Kuzey', { user: 'kuzey' });
  op('party:create', { name: 'Yalnız Ordu', account: null, faction: {} });
  await showPanel();
  assert.match(panel().textContent, /2 taraf · 0\/1 giriş çevrimiçi/);
  byField(`card.${card('Yalnız Ordu').id}`).click();
  await tick(40);
  assert.doesNotMatch(panel().textContent, /Girişler/);
  byField(`more.${a.faction.id}`).click();
  await tick(5);
  document.body.querySelectorAll('.menu-item').find((n) => /Rengi değiştir/.test(n.textContent)).click();
  await tick(60);
  assert.ok(byField(`sw.${a.faction.id}.#2563eb`), 'ton secici acik');
  byField(`card.${a.faction.id}`).click();
  await tick(40);
});

test('K11: tarafi silince odak "Taraf ekle" dugmesine gider', async () => {
  world();
  party('Kuzey', { user: 'kuzey' });
  await showPanel();
  del.openDeleteParty(card('Kuzey'));
  await tick(40);
  f('del.go').click();
  await settle();
  await tick(100);
  assert.equal(document.activeElement.dataset.field, 'act.addProfile');
});

test('K11: toplu sonuc penceresinde Kopyala, Yazdir ve uyari; odak Kopyala dugmesinde', async () => {
  world();
  profiles.openBulkAdd();
  await tick(40);
  type(f('pb.text'), 'Irak\nMısır');
  top().querySelectorAll('.btn').slice(-1)[0].click();
  await settle(20);
  await tick(40);
  assert.match(title(), /Toplu ekleme: 2 eklendi/);
  assert.equal(document.activeElement, f('kart.kopyala'));
  assert.ok(f('kart.yazdir'));
  assert.match(top().textContent, /sayfa yenilenince kaybolur/);
});

test('toplu ekleme: kopunca beklemez; sonucu bilinmeyen satir pencere kapanirken sorulur, sifresi kaybolmaz', async () => {
  world();
  profiles.forgetAllPasswords();
  profiles.openBulkAdd();
  await tick(40);
  type(f('pb.text'), 'Irak\nMısır');
  W.answer = (p) => (p.peek ? 'ok' : 'silent');
  top().querySelectorAll('.btn').slice(-1)[0].click();
  await settle();
  connect(false);
  connect(true);
  await settle();
  assert.match(top().textContent, /Sonuç bilinmiyor/);
  assert.equal(created().length, 1, 'kopunca gerisi gonderilmez, baglanti hemen gelse de');
  W.answer = null;
  f('pb.text').fire('keydown', { key: 'Escape' });
  f('pb.text').fire('keydown', { key: 'Escape' });
  await settle(20);
  await tick(40);
  assert.match(title(), /Toplu ekleme: 1 eklendi/);
  assert.ok(top().textContent.includes(created()[0].account.password));
  assert.equal(W.s.factions.length, 1, 'gonderilmeyen satir eklenmez');
});

test('K10: ilk Birlik koy bildirimi birligin o tarafa da acik oldugunu soyler; baglam yoksa ya da katman gibi ise eski metin', async () => {
  const PL = await import('../../public/js/panels/party-place.js');
  world();
  party('Kuzey', { user: 'kuzey' });
  op('party:create', { name: 'Girissiz', account: null, faction: {} });
  PL.bindPlacing({ requestTool: (k) => { store.setTool(k); return true; } });
  assert.equal(PL.newLayerHint('eski'), 'eski');
  PL.startPlacing(card('Kuzey'));
  assert.match(PL.newLayerHint('eski'), /koyduğunuz birliği bu taraf da görür: Kuzey/);
  PL.startPlacing(card('Girissiz'));
  assert.equal(PL.newLayerHint('eski'), 'eski', 'girissiz tarafta birlik katman gibi');
  PL.stopPlacing();
  for (const rel of ['public/js/draw.js', 'public/js/panels/layers.js']) assert.match(read(rel), /newLayerHint\(t\('Bu katman şu an yalnız size görünür/, rel);
});

test('K11: giris ekraninda oturumun neden kapandigi bir kez yazilir; kapanirken "yeniden deneniyor" bandi cikmaz', async () => {
  const shell = await import('../../public/js/shell.js');
  shell.keepClosedReason({ reason: 'Girişiniz silindi.', reasonEn: 'Your sign-in was deleted.' });
  assert.match(shell.kickedText(shell.takeClosedReason()), /Girişiniz silindi/);
  assert.equal(shell.takeClosedReason(), null);
  assert.match(read('public/js/main-app.js'), /if \(!offline \|\| sessionClosing\)/);
  assert.match(read('public/js/main-landing.js'), /takeClosedReason\(\)/);
  assert.match(read('public/js/main-landing.js'), /ctx\.partiesFirst = true; startConnection/);
  assert.doesNotMatch(read('public/js/main-landing.js'), /bir kullanıcı adı ve şifre oluşturursunuz/);
});

test('G: yerlesim ve okunurluk kurallari kaynakta (olcumler tarayicida: duman s26 ve duzeltme.md)', () => {
  const css = ['sections', 'party', 'party-tools', 'war', 'map', 'base'].map((n) => read(`public/css/${n}.css`)).join(' ');
  const has = (text, why) => assert.ok(css.includes(text), `${why}: ${text}`);
  has('#left-panel :is(.party-plate, .vis-badge)[data-zm-offline] { opacity: 1; }', 'G-6');
  has('.war-party { flex: none; min-height: 28px;', 'G-8');
  has('#left-panel .layer-sub > *:not(:last-child)::after', 'G-10 ayrac onceki parcanin sonunda');
  assert.ok(!css.includes('.layer-sub > * + *::before'), 'G-10 yetim nokta');
  has('body.zm-sf-menu #toast-root { z-index: 2990; }', 'G-11'); // SPEC-v33 3.1: :has yerine sinif
  has('.party-body .chip { height: auto; min-height: 24px;', 'G-4');
  has('.party-body .chip-add { max-width: 100%;', 'G-4');
  has('.pb-table .swatch-input { width: 40px; height: 40px; }', 'G-14');
  has('.kat-main:not(:has(> .kat-rank))', 'G-15 katalog');
  assert.match(css, /#left-panel \.zm-pane-head > \.zm-pane-sub \{[^}]*white-space: normal/, 'G-5');
  assert.match(read('public/js/map.js'), /menu\.style\.left = `\$\{Math\.max\(8, Math\.min\(want/, 'G-2');
  assert.doesNotMatch(read('public/js/panels/war.js'), /parts\.push\(t\('son simülasyon/, 'G-5 son simulasyon bantta degil');
  assert.match(read('public/js/panels/log.js'), /log-dot\$\{p\.role === 'admin' \? '\.is-desk' : ''\}/, 'G-15 Kriz Masasi noktasi notr');
});

test('G-9, G-15: kartta acilir ok var; kapali kart olmayan kimligi gostermez, acik kart gosterir', async () => {
  world();
  party('Kuzey', { user: 'kuzey' });
  await showPanel();
  const c = card('Kuzey');
  assert.ok(panel().querySelector('.party-caret'));
  assert.equal(byField(`card.${c.id}`).getAttribute('aria-controls'), null);
  byField(`card.${c.id}`).click();
  await tick(40);
  assert.ok(byId(byField(`card.${c.id}`).getAttribute('aria-controls')));
  byField(`card.${c.id}`).click();
  await tick(40);
});

// ---------------------------------------------------------------- dogrulama 1. gecis: V-1, V-2

const tone = (hex) => { const n = f(`sw.new.${hex}`); n.checked = true; n.fire('change'); };
const passes = () => created().map((c) => c.account.password);
const colors = () => W.s.factions.map((x) => x.color);
// Sonucu bilinmeyen istek: 20 sn zaman asimi ya da istek gittikten sonra kopma
const LOSE = {
  'zaman asimi': async (key) => { W.answer = (p) => (p.peek ? 'ok' : 'silent'); await shortTimeout(() => f(key).click()); W.answer = null; },
  kopma: async (key) => {
    W.answer = (p) => (p.peek ? 'ok' : 'silent');
    f(key).click();
    await settle();
    connect(false);
    await settle();
    connect(true);
    W.answer = null;
  },
};
// Istek yolda kaybolur: sunucu onu bilmez
async function dropRequest(key) {
  const origin = sock.emit;
  sock.emit = (ev, p, cb) => (p.peek ? origin(ev, p, cb) : W.calls.push(structuredClone(p)));
  await shortTimeout(() => f(key).click());
  sock.emit = origin;
}

for (const [how, lose] of Object.entries(LOSE)) {
  test(`V-1: sonuc bilinmezken (${how}) yeni ad yazilinca iki taraf ayri sifre ve ayri renk alir`, async () => {
    world();
    await start();
    type(f('np.name'), 'Kuzey');
    await lose('np.add');
    assert.match(errText(), /sonuç bilinmiyor/);
    type(f('np.name'), 'Güney');
    await press('np.add');
    assert.deepEqual(W.s.factions.map((x) => x.name), ['Kuzey', 'Güney']);
    assert.notEqual(passes()[0], passes()[1], 'iki tarafin sifresi ayri');
    assert.notEqual(colors()[0], colors()[1], 'oneri renk yenilenir');
    assert.equal(title(), 'Giriş kartları');
    for (const pw of passes()) assert.ok(top().textContent.includes(pw));
  });

  test(`V-1: Giris ekle penceresinde de (${how}) iki giris ayri sifre alir`, async () => {
    world();
    party('Kuzey', { user: 'kuzey' });
    dlg.openSignInDialog(card('Kuzey').id);
    await tick(40);
    type(f('na.name'), 'Savunma');
    await lose('na.add');
    type(f('na.name'), 'Meclis');
    await press('na.add');
    assert.deepEqual(created().map((c) => c.account.displayName), ['Savunma', 'Meclis']);
    assert.notEqual(passes()[0], passes()[1]);
    for (const pw of passes()) assert.ok(top().textContent.includes(pw));
  });
}

test('V-1: elle yazilan sifre de bulunan istekten sonra ikinci tarafa gitmez; sonradan yazilan kalir', async () => {
  for (const [second, kept] of [['', false], ['ikinci-9876', true]]) {
    world();
    await start();
    type(f('np.name'), 'Kuzey');
    type(f('np.pass'), 'elle-12345');
    await LOSE['zaman asimi']('np.add');
    type(f('np.name'), 'Güney');
    if (second) type(f('np.pass'), second);
    await press('np.add');
    assert.equal(passes()[0], 'elle-12345');
    assert.notEqual(passes()[1], 'elle-12345');
    assert.equal(passes()[1] === second, kept);
  }
});

test('V-1: istek sunucuya hic ulasmamissa da uretilen sifre yeni ada tasinmaz (gec gelirse ayni kalirdi); elle yazilan kalir', async () => {
  world();
  await start();
  type(f('np.name'), 'Kuzey');
  await dropRequest('np.add');
  type(f('np.name'), 'Güney');
  await press('np.add');
  assert.deepEqual(W.s.factions.map((x) => x.name), ['Güney']);
  assert.notEqual(passes()[0], passes()[1]);

  world();
  await start();
  type(f('np.name'), 'Kuzey');
  type(f('np.pass'), 'elle-12345');
  await dropRequest('np.add');
  type(f('np.name'), 'Kuzey B');
  await press('np.add');
  assert.equal(passes()[1], 'elle-12345', 'kimseye gitmemis sifre yerinde');
});

test('V-1: elle secilen renk sonradan secildiyse kalir; onceki taraf icin secilmisse yenilenir; iliskide yeni ordu da var', async () => {
  world();
  await start();
  type(f('np.name'), 'Kuzey');
  tone('#e879f9');
  await LOSE['zaman asimi']('np.add');
  type(f('np.name'), 'Güney');
  await press('np.add');
  assert.equal(colors()[0], '#e879f9');
  assert.notEqual(colors()[1], '#e879f9');

  world();
  await start();
  type(f('np.name'), 'Kuzey');
  await LOSE['zaman asimi']('np.add');
  tone('#e879f9');
  type(f('np.name'), 'Güney');
  W.answer = (p) => (p.name === 'Güney' ? 'refuse' : 'ok');
  await press('np.add');
  W.answer = null;
  assert.equal(created()[1].color, '#e879f9');
  const box = f('np.rels').parentNode;
  box.open = true;
  box.fire('toggle');
  assert.ok(f(`np.rel.${W.s.factions[0].id}.hostile`), 'az once bulunan taraf iliski satirlarinda');
  assert.ok(f('np.bind').childNodes.some((n) => n.getAttribute('value') === W.s.factions[0].id), 'ordu listesinde de');
});

test('V-1: onceki taraf icin secilen kabine, rol, lejant ve iliski sessizce tasinmaz; pencere bir kez durup soyler', async () => {
  world();
  party('Batı', { user: 'bati' });
  const bati = W.s.factions[0].id;
  op('group:create', { group: { name: 'Gizli Kabine', nameEn: '', color: '#111111' } });
  await start();
  type(f('np.name'), 'Kuzey');
  type(f('np.group'), 'Gizli Kabine');
  f('np.legend').checked = true;
  const box = f('np.rels').parentNode;
  box.open = true;
  box.fire('toggle');
  f(`np.rel.${bati}.hostile`).click();
  await LOSE['zaman asimi']('np.add');
  type(f('np.name'), 'Güney');
  await press('np.add');
  assert.deepEqual(W.s.factions.map((x) => x.name), ['Batı', 'Kuzey'], 'ikincisi gonderilmedi');
  assert.match(errText(), /Kuzey eklendi/);
  assert.match(errText(), /yeniden/);
  assert.equal(f('np.name').value, 'Güney');
  assert.equal(f('np.group').value, '');
  assert.equal(f('np.legend').checked, false);
  await press('np.add');
  const last = created().at(-1);
  assert.equal(last.name, 'Güney');
  assert.deepEqual(last.account.groupIds, []);
  assert.equal(last.group, null);
  assert.equal(last.legend, false);
  assert.deepEqual(last.relations, {});
  assert.equal(title(), 'Giriş kartları');
});

test('V-1: bilinmezken degistirilen ayarlar yeni tarafindir, durmadan gider', async () => {
  world();
  op('group:create', { group: { name: 'Kabine A', nameEn: '', color: '#111111' } });
  await start();
  type(f('np.name'), 'Kuzey');
  await LOSE['zaman asimi']('np.add');
  type(f('np.name'), 'Basın');
  f('np.army').checked = false;
  f('np.army').fire('change');
  type(f('np.group'), 'Kabine A');
  type(f('np.user'), 'gazete');
  await press('np.add');
  const last = created().at(-1);
  assert.equal(last.name, 'Basın');
  assert.equal(last.faction, null);
  assert.deepEqual(last.account.groupIds, [W.s.groups[0].id]);
  assert.equal(last.account.username, 'gazete');
  assert.notEqual(passes()[0], passes()[1]);
});

test('V-1: anahtarlar cift olarak ele alinir; ikisi birden kapanmaz', async () => {
  world();
  await start({ army: false });
  type(f('np.name'), 'Kuzey');
  f('np.army').checked = true;
  f('np.army').fire('change');
  await LOSE['zaman asimi']('np.add');
  f('np.signin').checked = false;
  f('np.signin').fire('change');
  type(f('np.name'), 'Güney');
  await press('np.add');
  const last = created().at(-1);
  assert.equal(last.name, 'Güney');
  assert.equal(last.account, null);
  assert.deepEqual(last.faction, {});
});

test('V-1: Giris ekle: onceki giris icin isaretlenen "daha once acilanlar" ve rol yeni girise tasinmaz', async () => {
  world();
  const made = party('Kuzey', { user: 'kuzey' });
  const layer = op('layer:create', { layer: { name: 'L', visibility: { mode: 'admin' } } }).layer.id;
  op('item:create', { item: { type: 'marker', layerId: layer, geometry: { type: 'Point', coordinates: [35, 33] }, visibility: { mode: 'custom', allowedProfiles: [made.profile.id], allowedGroups: [] } } });
  dlg.openSignInDialog(card('Kuzey').id);
  await tick(40);
  type(f('na.name'), 'Savunma');
  assert.equal(top().querySelector('[data-field="na.join"]').closest('label').hidden, false);
  f('na.join').checked = true;
  f('na.role').value = 'observer';
  f('na.role').fire('change');
  await LOSE['zaman asimi']('na.add');
  type(f('na.name'), 'Meclis');
  await press('na.add');
  assert.deepEqual(created().map((c) => c.account.displayName), ['Savunma']);
  assert.match(errText(), /eklendi/);
  assert.equal(f('na.join').checked, false);
  assert.equal(f('na.role').value, 'delegate');
  assert.ok(!top().querySelector('.party-join').inert && !f('na.adv').parentNode.inert, 'durunca ayarlar acik');
  await press('na.add');
  assert.deepEqual(created().map((c) => c.account.displayName), ['Savunma', 'Meclis']);
  assert.equal(W.calls.filter((c) => c.kind === 'party:joinVisibility').length, 1, 'yalniz ilk giris icin');
  assert.notEqual(passes()[0], passes()[1]);
});

test('V-2: "Ekle ve bitir" surerken Enter ile siraya giren ad eklenir; pencere sira bitmeden kapanmaz', async () => {
  world();
  const net = slow();
  await start();
  type(f('np.name'), 'Alfa');
  f('np.add').click();
  await settle(3);
  assert.equal(f('np.name').value, '', 'gonderilen ad kutudan cikar, yazilan onunla karismaz');
  type(f('np.name'), 'Beta');
  enter(f('np.name'));
  assert.match(top().textContent, /Sırada: Beta/);
  await net.release();
  await net.release();
  net.stop();
  assert.deepEqual(W.s.factions.map((x) => x.name), ['Alfa', 'Beta']);
  assert.notEqual(colors()[0], colors()[1]);
  assert.notEqual(passes()[0], passes()[1]);
  assert.equal(title(), 'Taraf ekle', 'son basis Enter: siradakini bekler');
  await press('np.add');
  assert.equal(title(), 'Giriş kartları');
});

test('V-2: "Ekle ve bitir" surerken yazilmakta olan ad kutuda kalir, pencere acik kalir; bos Enter bitirir', async () => {
  world();
  const net = slow();
  await start();
  type(f('np.name'), 'Alfa');
  f('np.add').click();
  await settle(3);
  type(f('np.name'), 'Bet');
  await net.release();
  assert.equal(title(), 'Taraf ekle');
  assert.equal(f('np.name').value, 'Bet');
  assert.deepEqual(W.s.factions.map((x) => x.name), ['Alfa']);
  type(f('np.name'), 'Beta');
  f('np.add').click();
  await settle(3);
  type(f('np.name'), 'Gama');
  enter(f('np.name'));
  enter(f('np.name'));
  await net.release();
  await net.release();
  await tick(20);
  net.stop();
  assert.equal(title(), 'Giriş kartları', 'siradaki de eklenince bitti');
  assert.deepEqual(W.s.factions.map((x) => x.name), ['Alfa', 'Beta', 'Gama']);
});

test('V-2: "Ekle ve bitir" duserse ad kutuya doner, siradaki ve yazilan bekler', async () => {
  world();
  await start();
  const net = slow();
  type(f('np.name'), 'Alfa');
  f('np.add').click();
  await settle(3);
  assert.equal(f('np.name').value, '');
  net.stop();
  connect(false);
  await settle();
  assert.equal(f('np.name').value, 'Alfa');
  connect(true);
});

test('V-2: Giris ekle penceresinde de "Ekle ve bitir" surerken siraya giren ad eklenir', async () => {
  world();
  party('Kuzey', { user: 'kuzey' });
  const net = slow();
  dlg.openSignInDialog(card('Kuzey').id);
  await tick(40);
  type(f('na.name'), 'Savunma');
  f('na.add').click();
  await settle(3);
  type(f('na.name'), 'Maliye');
  enter(f('na.name'));
  enter(f('na.name'));
  await net.release();
  await net.release();
  await tick(20);
  net.stop();
  assert.deepEqual(created().map((c) => c.account.displayName), ['Savunma', 'Maliye']);
  assert.equal(new Set(passes()).size, 2);
  assert.equal(title(), 'Giriş kartları');
});

test('V-2: dusen ad silinip Bitti denirse bekleyen yazi kaybolmaz, kutuya doner', async () => {
  world();
  const net = slow();
  await start();
  type(f('np.name'), 'Bir');
  enter(f('np.name'));
  await settle(3);
  type(f('np.name'), 'Iki');
  enter(f('np.name'));
  type(f('np.name'), 'Uc');
  W.answer = (p) => (p.name === 'Iki' ? 'refuse' : 'ok');
  await net.release();
  await settle();
  net.stop();
  assert.equal(f('np.name').value, 'Iki');
  type(f('np.name'), '');
  await press('np.add');
  assert.equal(title(), 'Taraf ekle');
  assert.equal(f('np.name').value, 'Uc');
});

test('V-1: bilinmezken yalniz renk degisip ayni ad yeniden basilirsa ikinci taraf sorulmadan eklenmez', async () => {
  world();
  await start();
  type(f('np.name'), 'Kuzey');
  await LOSE['zaman asimi']('np.add');
  tone('#e879f9');
  await press('np.add');
  assert.equal(W.s.factions.length, 1);
  assert.match(errText(), /"Kuzey" adında bir taraf zaten var/);
  type(f('np.name'), '');
  await press('np.add');
  assert.equal(title(), 'Giriş kartı · Kuzey');

  world();
  party('Kuzey', { user: 'kuzey' });
  dlg.openSignInDialog(card('Kuzey').id);
  await tick(40);
  type(f('na.name'), 'Savunma');
  await LOSE['zaman asimi']('na.add');
  f('na.role').value = 'observer';
  f('na.role').fire('change');
  await press('na.add');
  assert.equal(card('Kuzey').accounts.length, 2);
  assert.match(errText(), /Savunma eklendi/);
});

test('V-1: bilinmezken ad silinip basilirsa bulunan taraf ya da giris birikir, yenisi dogmaz', async () => {
  world();
  await start();
  type(f('np.name'), 'Kuzey');
  await LOSE.kopma('np.add');
  type(f('np.name'), '');
  await press('np.add');
  assert.equal(title(), 'Giriş kartı · Kuzey');
  assert.ok(top().textContent.includes(passes()[0]));

  world();
  party('Kuzey', { user: 'kuzey' });
  dlg.openSignInDialog(card('Kuzey').id);
  await tick(40);
  type(f('na.name'), 'Savunma');
  await LOSE.kopma('na.add');
  type(f('na.name'), '');
  await press('na.add');
  assert.equal(card('Kuzey').accounts.length, 2);
  assert.match(title(), /Giriş kartı/);
});

test('V-2: bilinmezken ad silinip basilirsa sira kaybolmaz; yazilmakta olan iki kez duserse de kaybolmaz', async () => {
  world();
  const net = slow();
  await start();
  type(f('np.name'), 'Alfa');
  enter(f('np.name'));
  await settle(3);
  type(f('np.name'), 'Beta');
  enter(f('np.name'));
  net.stop();
  connect(false);
  await settle();
  connect(true);
  assert.equal(f('np.name').value, 'Alfa');
  assert.match(top().textContent, /Sırada: Beta/);
  type(f('np.name'), '');
  await press('np.add');
  assert.equal(title(), 'Giriş kartları');
  assert.deepEqual(W.s.factions.map((x) => x.name), ['Alfa', 'Beta']);
  assert.equal(new Set(passes()).size, 2);

  world();
  await start();
  for (const next of ['Iki', 'Uc']) {
    const lost = slow();
    type(f('np.name'), 'Bir');
    f('np.add').click();
    await settle(3);
    type(f('np.name'), next);
    connect(false);
    await settle();
    connect(true);
    lost.stop();
  }
  assert.equal(f('np.name').value, 'Bir');
  assert.match(top().textContent, /Sırada: Iki, Uc/);
});

test('V-1: bulunan tarafin kullanici adi, yetkisi ve bagli ordusu tasinmaz; sonradan secilen lejant ve iliski kalir', async () => {
  world();
  party('Batı', { user: 'bati' });
  const bati = W.s.factions[0].id;
  await start();
  type(f('np.name'), 'Kuzey');
  type(f('np.user'), 'ozelad');
  await LOSE['zaman asimi']('np.add');
  type(f('np.name'), 'Güney');
  f('np.legend').checked = true;
  const box = f('np.rels').parentNode;
  box.open = true;
  box.fire('toggle');
  f(`np.rel.${bati}.hostile`).click();
  await press('np.add');
  assert.deepEqual(created().map((c) => c.account.username), ['ozelad', 'guney']);
  assert.equal(created()[1].legend, true);
  assert.deepEqual(created()[1].relations, { [bati]: 'hostile' });

  world();
  party('Batı', { user: 'bati' });
  await start();
  type(f('np.name'), 'Savunma');
  f('np.bind').value = W.s.factions[0].id;
  f('np.bind').fire('change');
  f('np.canEdit').checked = true;
  await LOSE['zaman asimi']('np.add');
  type(f('np.name'), 'Güney');
  await press('np.add');
  assert.equal(created().length, 1);
  assert.match(errText(), /Savunma eklendi/);
  assert.equal(f('np.bind').value, '');
  assert.equal(f('np.canEdit').checked, false);
  await press('np.add');
  assert.deepEqual(created()[1].faction, {});
  assert.equal(created()[1].account.canEdit, false);
});

test('V-2: gonderilen ad, sonuc sorulurken ve "Ekle ve bitir" surerken de kutudan cikar (iki pencere)', async () => {
  for (const [p, names] of [['np', ['Kuzey', 'Güney', 'Gama']], ['na', ['Savunma', 'Meclis', 'Gama']]]) {
    world();
    if (p === 'np') await start();
    else {
      party('Batı', { user: 'bati' });
      dlg.openSignInDialog(card('Batı').id);
      await tick(40);
    }
    type(f(`${p}.name`), names[0]);
    await LOSE['zaman asimi'](`${p}.add`);
    W.answer = (x) => (x.peek ? 'slow' : 'ok');
    type(f(`${p}.name`), names[1]);
    f(`${p}.add`).click();
    await settle(3);
    assert.equal(f(`${p}.name`).value, '', 'sonuc sorulurken');
    type(f(`${p}.name`), names[2]);
    enter(f(`${p}.name`));
    W.answer = null;
    W.release();
    await settle(30);
    assert.deepEqual(created().map((c) => c.name || c.account.displayName), names);
    assert.equal(new Set(passes()).size, 3);

    const net = slow();
    type(f(`${p}.name`), 'Son');
    f(`${p}.add`).click();
    await settle(3);
    assert.equal(f(`${p}.name`).value, '', 'gonderilirken');
    await net.release();
    await tick(20);
    net.stop();
    assert.match(title(), /Giriş kartları/);
  }
});

test('V-2: Giris ekle: dusen ad silinince bekleyen yazi kutuya doner, adsiz giris gonderilmez', async () => {
  world();
  party('Batı', { user: 'bati' });
  dlg.openSignInDialog(card('Batı').id);
  await tick(40);
  W.answer = () => 'refuse';
  type(f('na.name'), 'Savunma');
  f('na.add').click();
  type(f('na.name'), 'Mecl'); // yanit daha gelmedi
  await settle();
  assert.equal(errText(), 'koptu');
  assert.equal(f('na.name').value, 'Savunma');
  W.answer = null;
  const before = created().length;
  type(f('na.name'), '');
  await press('na.add');
  assert.equal(created().length, before);
  assert.equal(f('na.name').value, 'Mecl');
});

// ---------------------------------------------------------------- kuyruk: dogrulamada yasayan mutasyonlar ve ekler

test('u22: toplu eklemede ilk sonuctan farkli sifre ya da arada silinen giris icin sifre yazilmaz', async () => {
  const B = await import('../../public/js/panels/party-bulk.js');
  const row = (o = {}) => ({ key: 'k', name: 'Kuzey', username: 'kuzey', password: 'ilk-1234', color: '#2563eb', groups: [], signIn: true, army: true, ...o });
  const sendRow = async (o) => (await B.sendBulk([row(o)], { reqIdOf: () => 'toplu-istek-01' })).results[0];
  world();
  const first = await sendRow();
  assert.deepEqual([first.ok, first.password], [true, 'ilk-1234']);
  const same = await sendRow();
  assert.deepEqual([same.profile.id, same.password], [first.profile.id, 'ilk-1234'], 'ayni yuk: sifre gecerli');
  const other = await sendRow({ password: 'baska-5678' });
  assert.deepEqual([other.ok, other.profile.id, other.password], [true, first.profile.id, ''], 'yazilan sifre gecerli degil');
  assert.equal(W.s.factions.length, 1);
  op('profile:delete', { id: first.profile.id });
  const gone = await sendRow();
  assert.deepEqual([gone.ok, gone.profile, gone.password], [true, null, ''], 'giris artik yok');
});

test('d23: duzeltilen ad "Ekle ve bitir" ile eklenince kutuya donmeyi bekleyen yazi varken pencere kapanmaz (iki pencere)', async () => {
  for (const p of ['np', 'na']) {
    world();
    party('Batı', { user: 'bati' });
    if (p === 'np') await start();
    else { dlg.openSignInDialog(card('Batı').id); await tick(40); }
    const name = () => f(`${p}.name`);
    const names = () => created().map((c) => c.name || c.account.displayName);
    W.answer = () => 'refuse';
    type(name(), 'Bir');
    f(`${p}.add`).click();
    type(name(), 'Iki'); // yanit daha gelmedi
    await settle();
    W.answer = null;
    assert.equal(name().value, 'Bir');
    assert.match(top().textContent, /Sırada: Iki/);
    type(name(), 'Bir B');
    await press(`${p}.add`);
    assert.deepEqual(names(), ['Bir', 'Bir B']);
    assert.doesNotMatch(title(), /Giriş kart/, 'pencere acik');
    assert.equal(name().value, 'Iki');
    await press(`${p}.add`);
    assert.deepEqual(names(), ['Bir', 'Bir B', 'Iki']);
    assert.match(title(), /Giriş kartları/);
  }
});

test('d29, d30: onceki istegin sonucu sorulurken ayarlar kilitlidir, yanit gelince de soru duserse de acilir (iki pencere)', async () => {
  for (const p of ['np', 'na']) {
    const areas = () => [...(p === 'np' ? ['.party-color', '.party-switches', '.party-rels'] : ['.party-join']).map((sel) => top().querySelector(sel)), f(`${p}.adv`).parentNode];
    const locked = () => areas().map((n) => !!n.inert);
    for (const [found, after] of [[true, /koptu/], [false, /sonuç bilinmiyor/]]) {
      world();
      party('Batı', { user: 'bati' });
      if (p === 'np') await start();
      else { dlg.openSignInDialog(card('Batı').id); await tick(40); }
      type(f(`${p}.name`), 'Bir');
      await LOSE['zaman asimi'](`${p}.add`);
      assert.ok(locked().every((x) => !x), `${p}: bilinmezken acik`);
      // sonuc sorusunun yaniti elde tutulur; ardindan giden ekleme reddedilir
      W.answer = (x) => (x.peek ? 'slow' : 'refuse');
      const origin = sock.emit;
      sock.emit = (ev, x, cb) => origin(ev, x, x.peek && !found ? () => cb({ ok: false, error: 'koptu', errorEn: 'cut' }) : cb);
      type(f(`${p}.name`), 'Iki');
      f(`${p}.add`).click();
      await settle(3);
      sock.emit = origin;
      assert.ok(W.release, 'sonuc soruluyor');
      assert.ok(locked().every((x) => x), `${p}: sorulurken kilitli`);
      W.release();
      await settle();
      assert.ok(locked().every((x) => !x), `${p}: sonra acik`);
      assert.match(errText(), after);
      W.answer = null;
    }
  }
});

test('d38: bulunan taraf icin kapatilan ya da acilan anahtar yenisine tasinmaz; pencere bir kez durup soyler', async () => {
  for (const [opts, key] of [[{}, 'np.army'], [{}, 'np.signin'], [{ army: false }, 'np.army']]) {
    world();
    await start(opts);
    const begin = f(key).checked;
    f(key).checked = !begin;
    f(key).fire('change');
    type(f('np.name'), 'Basın');
    await LOSE['zaman asimi']('np.add');
    type(f('np.name'), 'Güney');
    await press('np.add');
    assert.equal(created().length, 1, 'ikincisi gonderilmedi');
    assert.match(errText(), /Basın eklendi/);
    assert.equal(f(key).checked, begin, `${key} pencerenin baslangicina doner`);
    assert.equal(f('np.signin').checked, true);
    assert.equal(f('np.army').checked, opts.army !== false);
    assert.ok(!top().querySelector('.party-color').inert && !top().querySelector('.party-switches').inert, 'durunca ayarlar acik');
    await press('np.add');
    const last = created().at(-1);
    assert.equal(last.name, 'Güney');
    assert.deepEqual([!!last.account, last.faction], [true, opts.army === false ? null : {}]);
  }
});

test('ada bitisen ek: renk satiri, "ayrica goren" satiri ve silme uyarisi ek gerektirmez (TR, EN)', async () => {
  const PU = await import('../../public/js/panels/party-ui.js');
  const PC = await import('../../public/js/panels/party-cards.js');
  const i18n = await import('../../shared/i18n.js');
  world();
  party('Irak', { color: '#2563eb' });
  party('Mısır', { color: '#2563eb' });
  sync();
  const line = () => PU.toneField({ color: '#2563eb', key: 'ek', labelledBy: 'x', onPick: () => {} }).text();
  const shared = { accounts: [], alsoSees: [{ id: 'p1', name: 'Irak' }, { id: 'p2', name: 'Mısır' }], status: 'shared', groups: [] };
  try {
    assert.match(line(), /ayrıca Irak, Mısır kullanıyor$/);
    assert.equal(PC.cardSub(shared, new Set()), 'Ayrıca Irak, Mısır görür');
    i18n.setLang('en', { reload: false });
    assert.match(line(), /also used by Irak, Mısır$/);
    assert.equal(PC.cardSub(shared, new Set()), 'Irak, Mısır also sees this');
  } finally { i18n.setLang('tr', { reload: false }); }
  assert.match(read('public/js/panels/party-delete.js'), /'Kapatınca \{p\} tarafı da kaybeder\.', 'Concealing also takes it from \{p\}\.'/);
});
