// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v38 Kisim 2 (B1 kolu), K2.4: "Kriz Masası hesabı
// ekle" penceresinde ve hesabin ayrintisinda "Renk" kutusu yok; renk otomatik (taraf tonlari kurali, notr gri degil); eski
// hesabin rengi degismez. Sahte DOM ve soket taraf-dom.mjs'te; islemler gercek sunucu kurallarindan gecer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROOT, W, body, byId, store, world, op } from '../yardimcilar/taraf-dom.mjs';

const profiles = await import('../../public/js/panels/profiles.js');
const { nextColor, PARTY_TONES } = await import('../../shared/party.js');

const tick = (ms = 0) => new Promise((r) => { setTimeout(r, ms); });
const settle = async (n = 8) => { for (let i = 0; i < n; i++) await tick(); };
const top = () => { const b = byId('modal-root').lastElementChild; return b ? b.querySelector('.modal') : null; };
const panel = () => byId('panel-profiles');
const byField = (key) => panel().querySelector(`[data-field="${key}"]`);
async function showPanel() {
  if (!panel().listeners.focusout) profiles.init();
  store.emit('change', { full: true });
  await tick(40);
}
const colorInputs = (root) => root.querySelectorAll('input').filter((n) => n.getAttribute('type') === 'color');
const type = (node, text) => { node.value = text; node.fire('input'); };

test('K2.4: Kriz Masasi hesabi ekle: Renk kutusu yok; hesap otomatik bir taraf tonu alir (notr gri degil)', async () => {
  world();
  op('party:create', { name: 'Kuzey', color: '#2563eb', account: null, faction: {} });
  const want = nextColor(store.raw);
  assert.equal(want, '#facc15', 'on kosul: ikinci ton');
  const done = profiles.openNewProfile('admin');
  await tick(40);
  assert.equal(top().querySelector('h3').textContent, 'Kriz Masası hesabı ekle');
  assert.equal(colorInputs(top()).length, 0, 'renk girdisi yok');
  assert.equal(top().querySelectorAll('.field-label, span, label').some((n) => /^Renk$/.test(n.textContent.trim())), false, '"Renk" yazisi yok');
  const byHolder = (re) => top().querySelectorAll('input').find((n) => re.test(n.getAttribute('placeholder') || n.placeholder || ''));
  type(byHolder(/savunma_bakanligi/), 'yardimci_masa');
  type(byHolder(/Savunma Bakanlığı/), 'Yardımcı Masa');
  top().querySelector('.btn.primary').click();
  await settle();
  // Kriz Masasi rolu onayi
  const ok = top() && top().querySelector('.btn.primary');
  if (ok) { ok.click(); await settle(); }
  done.catch(() => {}); // ardindan giris karti acilir; beklenmez
  await settle();
  const sent = W.calls.find((c) => c.kind === 'profile:create');
  assert.ok(sent, 'hesap gonderildi');
  assert.equal(sent.color, want, 'renk kurala gore otomatik');
  assert.ok(PARTY_TONES.some((x) => x.hex === sent.color));
  assert.notEqual(sent.color, '#64748b');
  assert.equal(sent.role, 'admin');
  // acik kalan pencereler (giris karti) kapanir
  for (let i = 0; i < 4 && top(); i++) { top().querySelector('.modal-head').querySelector('button').click(); await settle(); }
});

test('K2.4: Kriz Masasi hesabinin ayrintisinda Renk satiri yok; eski hesabin rengi degismez', async () => {
  world();
  const eski = op('profile:create', { username: 'eski_masa', displayName: 'Eski Masa', role: 'admin', password: 'Deneme-1234', color: '#abcdef' }).profile;
  await showPanel();
  byField(`card.${eski.id}`).click();
  await tick(40);
  const card = panel().querySelectorAll('.party-card').find((n) => n.dataset.id === eski.id);
  const detail = card.querySelector('.prof-detail');
  assert.ok(detail, 'ayrinti acik');
  assert.equal(colorInputs(detail).length, 0, 'renk girdisi yok');
  assert.equal(detail.querySelectorAll('.prof-detail-label').some((n) => n.textContent === 'Renk'), false);
  assert.equal(W.s.profiles.find((p) => p.id === eski.id).color, '#abcdef', 'eski renk aynen');
  assert.equal(W.calls.filter((c) => c.kind === 'profile:update').length, 0);
});

test('K2.4: kaynak: profiles.js hesap penceresinde ve ayrintida renk girdisi kurmaz; CRLF korunur', () => {
  const raw = fs.readFileSync(new URL('public/js/panels/profiles.js', ROOT), 'utf8');
  assert.ok(raw.includes('\r\n'), 'CRLF');
  assert.equal(/\r(?!\n)/.test(raw) || /[^\r]\n/.test(raw), false, 'karisik satir sonu yok');
  const src = raw.replace(/\r\n/g, '\n');
  assert.equal(src.includes("t('Hesabın rengi', 'Account color')"), false);
  assert.equal(src.includes("fieldBox(t('Renk', 'Color'), color)"), false);
  for (const n of body.querySelectorAll('.menu-pop')) n.remove();
});

// ---------------------------------------------------------------- v38 T2: kabine (grup) rozet rengi

test('v38 T2: kabine kartinda renk on yuzde sorulmaz; rozet rengi yalniz gorunur nokta, degistirmek katli "Gelişmiş: renk" icinde', async () => {
  world();
  const g = op('group:create', { group: { name: 'Kabine A', color: '#0f766e' } }).group;
  await showPanel();
  const row = panel().querySelectorAll('.group-card').find((n) => n.textContent.includes('Kabine A'));
  assert.ok(row, 'kabine karti');
  const sum = row.querySelector(`[data-field="grp.color.${g.id}"]`);
  assert.ok(sum, 'Gelismis renk ozeti');
  const adv = sum.parentNode;
  assert.equal(adv.tagName.toLowerCase(), 'details');
  assert.equal(adv.open, false, 'kapali gelir');
  assert.match(sum.textContent, /^Gelişmiş: renk/);
  const inputs = colorInputs(row);
  assert.equal(inputs.length, 1);
  assert.ok(adv.contains(inputs[0]), 'renk girdisi yalniz Gelismis icinde');
  assert.ok(row.querySelector('.group-top').querySelector('.swatch-dot'), 'ustte yalniz rozet rengi noktasi');
  assert.doesNotMatch(row.querySelector('.group-top').textContent, /#[0-9a-f]{6}/i, 'hex yazilmaz');
  inputs[0].value = '#7c3aed';
  inputs[0].fire('change');
  await settle();
  const up = W.calls.find((c) => c.kind === 'group:update');
  assert.deepEqual([up.id, up.patch], [g.id, { color: '#7c3aed' }]);
});

test('v38 T2: yeni kabine rengi sorulmaz; art arda eklenen kabineler ayri ton alir (var olan kabineler sayilir)', async () => {
  world();
  op('party:create', { name: 'Kuzey', color: '#2563eb', account: null, faction: {} });
  await showPanel();
  const add = async (name) => {
    byField('act.addGroup').click();
    await tick(40);
    assert.equal(colorInputs(top()).length, 0, 'pencerede renk girdisi yok');
    const input = top().querySelector('input');
    type(input, name);
    top().querySelector('.btn.primary').click();
    await settle();
    await tick(20);
  };
  await add('Kabine A');
  await add('Kabine B');
  const made = W.calls.filter((c) => c.kind === 'group:create').map((c) => c.group.color);
  assert.equal(made.length, 2);
  assert.ok(made.every((c) => PARTY_TONES.some((x) => x.hex === c)), 'taraf tonlarindan');
  assert.notEqual(made[0], made[1], 'iki kabine ayni rengi almaz');
  assert.ok(!made.includes('#2563eb'), 'tarafin rengi verilmez');
});
